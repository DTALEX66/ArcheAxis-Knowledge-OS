#!/usr/bin/env python3
"""Derive backend capability/interface reconciliation and task-A wiring handoff from sources.

Reads the canonical Core command schema, the native bridge `route` / budget functions,
`crates/` Axum `.route(...)` registrations, the capability family map, the worker route
registry, the 535-row placement projection, the 26 future slots, the interop evidence
overlay and `frontend/src/api/core.ts`.

Registration is never treated as implementation. `--check` builds every artifact in
memory and compares raw UTF-8 bytes against the repository without writing any file.
"""

from __future__ import annotations

import csv
import io
import json
import re
import sys
from collections import Counter
from pathlib import Path

import jsonschema

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "docs" / "current"
CSV_OUT = OUT_DIR / "AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv"
MD_OUT = OUT_DIR / "AAOS-BACKEND-CAPABILITY-RECONCILIATION.md"
CONTRACT_OUT = OUT_DIR / "AAOS-BACKEND-INTERFACE-CONTRACT.md"
HANDOFF_JSON_OUT = OUT_DIR / "AAOS-BACKEND-A-WIRING-HANDOFF.json"
HANDOFF_MD_OUT = OUT_DIR / "AAOS-BACKEND-A-WIRING-HANDOFF.md"

SCHEMA = ROOT / "packages/contracts/v1/core-command.schema.json"
CORE_DOC_SCHEMA = ROOT / "packages/contracts/v1/core-document.schema.json"
MODEL_CONFIG_SCHEMA = ROOT / "packages/contracts/v2/model-configuration.schema.json"
BRIDGE = ROOT / "src-tauri/src/core_bridge.rs"
PROVIDERS_RS = ROOT / "src-tauri/src/core_bridge/providers.rs"
MAIN_RS = ROOT / "src-tauri/src/main.rs"
CAP_MAP = ROOT / "config/capability-map.v1.json"
WORKER_ROUTES = ROOT / "services/python-workers/routes.json"
PLACEMENT = OUT_DIR / "AAOS-CAPABILITY-INTERFACE-MAP.csv"
HISTORICAL_CONTRACT = OUT_DIR / "AAOS-BACKEND-CAPABILITY-CONTRACT.csv"
POSITION_FIELDS = (
    "l1", "l2", "l3_position", "object_context", "source_version", "interface_input",
    "interface_output", "permission", "failure_fallback", "display_status",
)
INTEROP_OVERLAY = OUT_DIR / "AAOS-INTEROP-STATUS-20261227.csv"
FUTURE = OUT_DIR / "AAOS-FUTURE-EXTENSION-SLOTS.md"
FRONTEND_RESPONSES = ROOT / "frontend/src/api/core.ts"
UI_PAGES_TS = ROOT / "frontend/src/presentation/uiPages.ts"
WORKSPACE_RAIL = ROOT / "frontend/src/components/FusionWorkspaceRail.tsx"
HANDOFF_READER = ROOT / "frontend/src/components/ProjectHandoffReader.tsx"
UI_AUTHORITY = ROOT / "docs/current/AAOS-UI-AUTHORITY.json"

WIRE_READY = "已实现（接口就绪，叶级未核）"
INTEROP_STATE = "部分（互通方向登记）"
FAMILY_UNIMPL = "未接入（能力族未实现）"
FUTURE_STATE = "未来扩展（未接入）"
RESEARCH_STATE = "未接入（研究登记）"
NO_CMD_STATE = "未接入（无页级Core命令）"

BUCKET_READY = "真实后端已接通（接口就绪，叶级未核）"
BUCKET_WIRE = "需接线（历史互通方向，非自有 Core 能力实现）"
BUCKET_RESERVED = "仅预留（能力族未实现/未来槽/调研登记）"

# Explicit special response assertions observed in frontend/src/api/core.ts.
SPECIAL_RESPONSE_ASSERTIONS = {
    "layout_read": 'assertLayoutDto("Snapshot", response.body)',
    "layout_write": 'assertLayoutDto("Snapshot", response.body)',
    "layout_recover": 'assertLayoutDto("Snapshot", response.body)',
    "project_handoff_preview": 'assertHandoffDto("Preview", response.body)',
    "project_handoff_snapshot": 'assertHandoffDto("Snapshot", response.body)',
    "material_question_submit": 'HTTP 202: assertMaterialQuestionDto("MaterialQuestionAdmissionDto")',
    "semantic_search": "checkSemanticReadback(response.body, payload.body)",
    "document_graph": "payload.provenance===true 时 checkRelationProvenance(response.body)",
    "ui_state_read": 'assertUiWorkingState("Read", response.body)',
    "ui_state_write": 'assertUiWorkingState("Read", response.body)',
    "ui_state_clear_saved": 'assertUiWorkingState("Read", response.body)',
    "ui_state_clear_job": 'assertUiWorkingState("Read", response.body)',
    "ui_state_clear_machine": 'assertUiWorkingState("Read", response.body)',
    "ui_state_recover": 'assertUiWorkingState("Read", response.body)',
    "ai_assets_list": 'assertAiAssetDto("AiAssetsPage")',
    "ai_asset_packet": 'assertAiAssetDto("AssetPacketResponse")',
    "collection_query": 'assertCollectionDto("CollectionQueryDto")',
    "model_configuration_probe": 'assertModelConfigurationDto("ModelProbeReceipt", response.body)',
    "model_configuration_probe_cancel": 'assertModelConfigurationDto("ModelProbeCancelReceipt", response.body)',
}


# ---------------------------------------------------------------------------
# Rust source helpers and bridge expression resolver
# ---------------------------------------------------------------------------


def camel_to_snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


def skip_string(t: str, i: int) -> int:
    assert t[i] == '"'
    i += 1
    while i < len(t):
        if t[i] == "\\":
            i += 2
            continue
        if t[i] == '"':
            return i + 1
        i += 1
    raise ValueError("unterminated Rust string literal")


def find_matching(t: str, i: int, open_c: str = "{", close_c: str = "}") -> int:
    assert t[i] == open_c
    depth = 0
    j = i
    while j < len(t):
        ch = t[j]
        if ch == '"':
            j = skip_string(t, j)
            continue
        if t[j : j + 2] == "//":
            nl = t.find("\n", j)
            j = len(t) if nl == -1 else nl
            continue
        if ch == open_c:
            depth += 1
        elif ch == close_c:
            depth -= 1
            if depth == 0:
                return j
        j += 1
    raise ValueError(f"unbalanced {open_c} at {i}")


def split_top(s: str, sep: str = ",", *, rust_types: bool = False) -> list[str]:
    parts, start, d = [], 0, 0
    i = 0
    while i < len(s):
        ch = s[i]
        if ch == '"':
            i = skip_string(s, i)
            continue
        if ch in "([{" or (rust_types and ch == "<"):
            d += 1
        elif ch in ")]}" or (rust_types and ch == ">"):
            d -= 1
        elif ch == sep and d == 0:
            parts.append(s[start:i].strip())
            start = i + 1
        i += 1
    tail = s[start:].strip()
    if tail:
        parts.append(tail)
    return parts


def split_statements(block: str) -> list[str]:
    stmts, start, d = [], 0, 0
    i = 0
    while i < len(block):
        ch = block[i]
        if ch == '"':
            i = skip_string(block, i)
            continue
        if block[i : i + 2] == "//":
            nl = block.find("\n", i)
            i = len(block) if nl == -1 else nl
            continue
        if ch in "([{":
            d += 1
        elif ch in ")]}":
            d -= 1
        if d == 0 and ch == ";":
            stmts.append(block[start:i].strip())
            start = i + 1
        elif d == 0 and ch == "}":
            rest = block[i + 1 :].lstrip()
            if rest and not rest.startswith(("else", ",", ";", ")", "]", "}")):
                stmts.append(block[start:i].strip())
                start = i + 1
        i += 1
    tail = block[start:].strip()
    if tail:
        stmts.append(tail)
    out = []
    for st in stmts:
        cleaned = re.sub(r"(?m)^\s*//[^\n]*$", "", st).strip()
        if cleaned:
            out.append(cleaned)
    return out


def strip_wrap(s: str) -> str:
    s = s.strip().rstrip(",").strip()
    changed = True
    while changed:
        changed = False
        for suffix in (".into()", ".to_owned()", ".to_string()"):
            if s.endswith(suffix):
                s = s[: -len(suffix)].strip()
                changed = True
        if (
            s.startswith("(")
            and find_matching(s, 0, "(", ")") == len(s) - 1
            and len(split_top(s[1:-1])) <= 1
        ):
            s = s[1:-1].strip()
            changed = True
    return s


def unquote(lit: str) -> str:
    end = skip_string(lit, 0)
    return lit[1 : end - 1].replace('\\"', '"').replace("\\\\", "\\")


def mask_code(sub: str) -> str:
    out = list(sub)
    i = 0
    in_s = False
    while i < len(sub):
        if in_s:
            if sub[i] == "\\":
                out[i] = out[i + 1] = " "
                i += 2
                continue
            if sub[i] == '"':
                in_s = False
                i += 1
                continue
            out[i] = "\n" if sub[i] == "\n" else " "
            i += 1
        else:
            if sub[i] == '"':
                in_s = True
                i += 1
            elif sub[i : i + 2] == "//":
                while i < len(sub) and sub[i] != "\n":
                    out[i] = " "
                    i += 1
            else:
                i += 1
    return "".join(out)


def strip_guards(text: str) -> str:
    out, last, i = [], 0, 0
    while i < len(text):
        ch = text[i]
        if ch == '"':
            i = skip_string(text, i)
            continue
        if text[i : i + 2] == "//":
            nl = text.find("\n", i)
            i = len(text) if nl == -1 else nl
            continue
        if (
            text[i : i + 2] == "if"
            and (i == 0 or not (text[i - 1].isalnum() or text[i - 1] == "_"))
            and (i + 2 >= len(text) or not text[i + 2].isalnum())
        ):
            k, dd = i + 2, 0
            while k < len(text):
                if text[k] == '"':
                    k = skip_string(text, k)
                    continue
                if text[k] in "([":
                    dd += 1
                elif text[k] in ")]":
                    dd -= 1
                elif text[k] == "{" and dd == 0:
                    break
                k += 1
            close = find_matching(text, k)
            block = text[i : close + 1]
            tail = text[close + 1 : close + 20]
            if "return Err" in block and not tail.lstrip().startswith(("else", ",", ")")):
                out.append(text[last:i])
                i = close + 1
                last = i
                continue
            i = close + 1
            continue
        i += 1
    out.append(text[last:])
    return "".join(out)


def strip_outer_braces(text: str) -> str:
    t = text.strip().rstrip(",").strip()
    while t.startswith("{") and find_matching(t, 0) == len(t) - 1:
        t = t[1:-1].strip()
    return t


def unwrap_block(text: str) -> str:
    return strip_guards(strip_outer_braces(text))


def eval_bool(expr: str, target: str, env: dict) -> bool:
    e = strip_wrap(expr)
    if e.startswith("!"):
        return not eval_bool(e[1:], target, env)
    if "&&" in e:
        return all(eval_bool(p, target, env) for p in re.split(r"\s*&&\s*", e))
    m = re.fullmatch(r"matches!\(\s*request\.operation\s*,\s*(\w+)\s*\)", e)
    if m:
        return m.group(1) == target
    if e in ("true", "false"):
        return e == "true"
    if e in env and isinstance(env[e], bool):
        return env[e]
    if e.endswith(".is_empty()"):
        var = e[: -len(".is_empty()")]
        if var in env and isinstance(env[var], (list, str, tuple)):
            return len(env[var]) == 0
    raise ValueError(f"unsupported bool expr: {e!r}")


def eval_branch(txt: str, target: str, env: dict):
    t = txt.strip()
    if not t.startswith("{"):
        t = "{" + t + "}"
    return eval_expr(t, target, env)


def eval_expr(expr: str, target: str, env: dict):
    e = strip_wrap(expr)
    if not e:
        return ""
    if e.startswith("{") and find_matching(e, 0) == len(e) - 1:
        inner = e[1:-1]
        env2 = dict(env)
        env2.update(parse_lets(inner, target, env2))
        inner_clean = unwrap_block(inner)
        stmts = [
            x
            for x in split_statements(inner_clean)
            if not x.startswith(("let ", "return ", "if let ", "for ", "while "))
            and ".push" not in x
        ]
        return eval_expr(stmts[-1], target, env2) if stmts else ""
    if e.startswith("if "):
        d, i = 0, 3
        while i < len(e):
            ch = e[i]
            if ch == '"':
                i = skip_string(e, i)
                continue
            if ch == "(":
                d += 1
            elif ch == ")":
                d -= 1
            elif ch == "{" and d == 0:
                break
            i += 1
        cond = e[3:i].strip()
        close = find_matching(e, i)
        then_body = e[i + 1 : close]
        rest = e[close + 1 :].strip()
        has_else = rest.startswith("else")
        try:
            cond_val = eval_bool(cond, target, env)
        except ValueError:
            cond_val = None
        if cond_val is True:
            return eval_branch(then_body, target, env)
        if cond_val is False:
            if not has_else:
                return ""
            r2 = rest[4:].strip()
            return eval_expr(r2, target, env) if r2.startswith("if ") else eval_branch(r2, target, env)
        tv = eval_branch(then_body, target, env)
        if not has_else:
            ev = ""
        else:
            r2 = rest[4:].strip()
            ev = eval_expr(r2, target, env) if r2.startswith("if ") else eval_branch(r2, target, env)
        if isinstance(tv, tuple) and isinstance(ev, tuple):
            assert tv[0] == ev[0], f"divergent methods {tv[0]} vs {ev[0]} for {target}"
            pb1, pb2 = str(tv[1]).split("?")[0], str(ev[1]).split("?")[0]
            assert pb1 == pb2, f"divergent paths {pb1} vs {pb2} for {target}"
            body_flag = tv[2] if tv[2] == ev[2] else "$body"
            return (tv[0], pb1, body_flag)
        b1, b2 = str(tv).split("?")[0], str(ev).split("?")[0]
        if b1 == b2:
            if str(tv).startswith("?") and not str(ev).startswith("?"):
                return ev
            return tv
        if not b2:
            return tv
        if not b1:
            return ev
        raise ValueError(f"divergent string branches for {target}: {tv!r} vs {ev!r}")
    if e.startswith("match "):
        brace = e.index("{")
        close = find_matching(e, brace)
        inner = e[brace + 1 : close]
        default_val = None
        for a in split_top(inner):
            m = re.match(r"^(.+?)\s*=>\s*(.+)$", a, re.S)
            if not m:
                continue
            pats = [p.strip() for p in m.group(1).strip().split("|")]
            val = m.group(2)
            if target in pats:
                return eval_expr(val, target, env)
            if "_" in pats:
                default_val = val
        if default_val is not None:
            return eval_expr(default_val, target, env)
        raise ValueError(f"no match arm for {target}")
    if e.startswith("format!"):
        close = find_matching(e, e.index("("), "(", ")")
        args = split_top(e[e.index("(") + 1 : close])
        fmt = unquote(strip_wrap(args[0]))
        vals = [eval_expr(a, target, env) for a in args[1:]]
        out, vi, i = [], 0, 0
        while i < len(fmt):
            if fmt[i : i + 2] == "{{":
                out.append("{")
                i += 2
            elif fmt[i : i + 2] == "}}":
                out.append("}")
                i += 2
            elif fmt[i] == "{":
                endb = fmt.index("}", i)
                key = fmt[i + 1 : endb]
                if key == "":
                    out.append(str(vals[vi]))
                    vi += 1
                else:
                    out.append(str(env.get(key, "{" + key + "}")))
                i = endb + 1
            else:
                out.append(fmt[i])
                i += 1
        return "".join(out)
    if e.startswith("vec!["):
        close = find_matching(e, e.index("["), "[", "]")
        return [unquote(strip_wrap(x)) for x in split_top(e[e.index("[") + 1 : close])]
    if e.startswith("&[") or e.startswith("["):
        lb = e.index("[")
        close = find_matching(e, lb, "[", "]")
        return [unquote(strip_wrap(x)) for x in split_top(e[lb + 1 : close])]
    if e.startswith('"'):
        return unquote(e[: skip_string(e, 0)])
    if e.startswith("(") and e.endswith(")"):
        parts = split_top(e[1:-1])
        if len(parts) >= 3 and (
            re.fullmatch(r'"(GET|POST|PUT|DELETE|PATCH)"', parts[0].strip())
            or parts[0].strip() in ("method", "m")
        ):
            mval = eval_expr(parts[0], target, env)
            pval = eval_expr(parts[1], target, env)
            bval = None if parts[2].strip() == "None" else "$body"
            return (mval, pval, bval)
        return tuple(eval_expr(p, target, env) for p in parts) if parts else tuple()
    m = re.fullmatch(r'(?:\w+::)*\w+\(\s*p\s*,\s*"([^"]+)"\s*\)\?', e)
    if m:
        return "{" + m.group(1) + "}"
    m = re.fullmatch(r"(?:\w+::)*(\w+)\(\s*p\s*\)\?", e)
    if m:
        fn = m.group(1)
        return "{item_key}" if fn == "learning_item_key" else "{" + fn.removesuffix("_key") + "}"
    if e in ("None", "String::new()", "Vec::new()"):
        return None if e == "None" else ""
    if e == "$body":
        return "$body"
    if e in env:
        return env[e]
    if ".join(" in e:
        return ""
    raise ValueError(f"cannot eval expr {e!r} for {target}")


def parse_lets(arm_body: str, target: str, base_env: dict | None = None) -> dict:
    arm_body = unwrap_block(arm_body)
    env = dict(base_env) if base_env else {}
    for st in split_statements(arm_body):
        m = re.match(r"^let\s+(?:mut\s+)?(\w+)(?:\s*:\s*[^=]+)?\s*=\s*(.*)$", st, re.S)
        if m:
            var, rhs = m.group(1), m.group(2)
            try:
                env[var] = eval_expr(rhs, target, env)
            except Exception:
                try:
                    env[var] = eval_bool(rhs, target, env)
                except Exception:
                    if re.search(r'p\.get\("[^"]+"\)', rhs):
                        env[var] = "{" + var + "}"
            continue
        mt = re.match(r"^let\s*\(([^)]+)\)\s*=\s*(.*)$", st, re.S)
        if mt:
            try:
                val = eval_expr(mt.group(2), target, env)
                if isinstance(val, tuple):
                    for v, x in zip([v.strip() for v in mt.group(1).split(",")], val):
                        env[v] = x
            except Exception:
                pass
    return env


def provider_endpoints() -> dict[str, dict]:
    text = PROVIDERS_RS.read_text(encoding="utf-8")
    out = {}
    for m in re.finditer(
        r'(\w+)\s*=>\s*(?:\{\s*)?post\(\s*"([^"]+)"\s*,\s*(\d[\d_]*)\s*,\s*(\d+)\s*,?\s*\)',
        text,
        re.S,
    ):
        snake = camel_to_snake(m.group(1))
        out[snake] = {
            "method": "POST",
            "path": m.group(2),
            "max_request_bytes": int(m.group(3).replace("_", "")),
            "timeout_seconds": int(m.group(4)),
        }
    assert len(out) == 14, f"expected 14 provider endpoints, got {len(out)}"
    return out


def safe_int_expr(text: str) -> int:
    s = text.replace("_", "").strip()
    assert re.fullmatch(r"[0-9+*()\s]+", s), f"unsafe arithmetic literal: {text!r}"
    return int(eval(s, {"__builtins__": {}}, {}))


def load_all_budgets(src: str) -> tuple[dict[str, int], dict[str, int], dict[str, int]]:
    prov = provider_endpoints()
    ts = src.index("fn transport_timeout(")
    te = src.index("\n}\n", ts)
    tblock = src[ts:te]
    timeouts: dict[str, int] = {}
    for m in re.finditer(r"((?:Operation::\w+\s*\|\s*)*Operation::\w+)\s*=>\s*(\d+)", tblock):
        for v in m.group(1).split("|"):
            timeouts[camel_to_snake(v.strip().split("::")[1])] = int(m.group(2))
    tdef_m = re.search(r"_\s*=>\s*(\d+)", tblock)
    tdefault = int(tdef_m.group(1)) if tdef_m else 30
    for op, info in prov.items():
        timeouts[op] = info["timeout_seconds"]
    full_timeouts = {op: timeouts.get(op, tdefault) for op in _bridge_enum_ops(src)}

    rs = src.index("fn request_byte_limit(")
    re_end = src.index("fn response_byte_limit(", rs)
    rblock = src[rs:re_end]
    req_bytes: dict[str, int] = {}
    # Each branch condition precedes a `{ <int expr> }` body inside the chain.
    chain_part = rblock[rblock.index(") -> usize {") + len(") -> usize {") :]
    chain_part = re.sub(r"//[^\n]*", "", chain_part[: chain_part.rindex("}")])
    for m in re.finditer(r"matches!\(\s*operation\s*,\s*(.*?)\)\s*\{\s*([^{}]+?)\s*\}", chain_part, re.S):
        val = safe_int_expr(m.group(2))
        for v in re.findall(r"Operation::(\w+)", m.group(1)):
            req_bytes[camel_to_snake(v)] = val
    last_else = list(re.finditer(r"\belse\s*\{\s*([^{}]+?)\s*\}", chain_part))
    default_req = safe_int_expr(last_else[-1].group(1)) if last_else else 8 * 1024 * 1024
    full_req = {op: req_bytes.get(op, default_req) for op in _bridge_enum_ops(src)}

    bs = re_end
    be = src.index("\n}\n", bs)
    bblock = src[bs:be]
    bchain = bblock[bblock.index(") -> usize {") + len(") -> usize {") :]
    bchain = re.sub(r"//[^\n]*", "", bchain[: bchain.rindex("}")])
    resp_bytes: dict[str, int] = {}
    for m in re.finditer(r"matches!\(\s*operation\s*,\s*(.*?)\)\s*\{\s*([^{}]+?)\s*\}", bchain, re.S):
        val = safe_int_expr(m.group(2))
        for v in re.findall(r"Operation::(\w+)", m.group(1)):
            resp_bytes[camel_to_snake(v)] = val
    blast = list(re.finditer(r"\belse\s*\{\s*([^{}]+?)\s*\}", bchain))
    default_resp = safe_int_expr(blast[-1].group(1)) if blast else 24 * 1024 * 1024
    full_resp = {op: resp_bytes.get(op, default_resp) for op in _bridge_enum_ops(src)}
    return full_timeouts, full_req, full_resp


def _bridge_enum_ops(src: str) -> list[str]:
    enum_start = src.index("pub enum Operation {")
    enum_end = src.index("\n}", enum_start)
    return [
        camel_to_snake(x.strip().rstrip(","))
        for x in src[enum_start:enum_end].splitlines()[1:]
        if x.strip().endswith(",")
    ]


def select_op_branches(text: str, target: str) -> str:
    """Resolve `if matches!(request.operation, X) { A } else { B }` to source for `target`."""
    pat = re.compile(
        r"if\s+matches!\(\s*request\.operation\s*,\s*([A-Z][A-Za-z0-9|\s]*?)\s*\)\s*\{"
    )
    s = text
    for _ in range(50):
        candidates = list(pat.finditer(s))
        if not candidates:
            return s
        replaced = False
        for m in reversed(candidates):
            brace = m.end() - 1
            close = find_matching(s, brace)
            span = s[m.start() : close + 1]
            if pat.search(s[brace + 1 : close]):
                continue
            tail = s[close + 1 :]
            em = re.match(r"\s*else\s*\{", tail)
            else_end = None
            else_body = ""
            if em:
                eopen = close + 1 + em.end() - 1
                eclose = find_matching(s, eopen)
                else_end = eclose + 1
                else_body = s[eopen + 1 : eclose]
            names = {n.strip() for n in m.group(1).split("|")}
            body_a = s[brace + 1 : close]
            chosen = body_a if target in names else else_body
            end_pos = else_end if else_end is not None else close + 1
            s = s[: m.start()] + chosen + s[end_pos:]
            replaced = True
            break
        if not replaced:
            return s
    raise ValueError("select_op_branches did not converge")


def body_only_helper_names(src: str) -> set[str]:
    """Find helper fns that require payload to be an object with only key 'body'."""
    fns: dict[str, str] = {}
    for m in re.finditer(r"fn (\w+)\s*\(\s*(?:payload|p)\s*:\s*&Value\s*\)", src):
        brace = src.index("{", m.end())
        close = find_matching(src, brace)
        fns[m.group(1)] = src[brace + 1 : close]
    strict: set[str] = set()
    for name, body in fns.items():
        if name == "public_research_body" or (
            '"body"' in body
            and re.search(r"(?:fields|values|object)\s*\.\s*len\(\)\s*!=\s*1", body)
        ):
            strict.add(name)
    changed = True
    while changed:
        changed = False
        for name, body in fns.items():
            if name not in strict and any(f"{h}(" in body for h in strict):
                strict.add(name)
                changed = True
    return strict


def strict_root_body_chain(source: str) -> bool:
    """Recognize a single-key outer payload followed by a nested body object."""
    return re.search(
        r"\b(?:p|request\s*\.\s*payload)\s*\.as_object\(\)"
        r'\s*\.filter\(\s*\|(\w+)\|\s*\1\.len\(\)\s*==\s*1\s*\)'
        r'\s*\.and_then\(\s*\|(\w+)\|\s*\2\.get\(\s*"body"\s*\)\s*\)'
        r'\s*\.and_then\(Value::as_object\)',
        source,
    ) is not None


def parse_payload_length_routes(expr: str, target: str, env: dict) -> tuple[tuple, list[list[str]]]:
    """Resolve only explicit object-length match arms with one shared HTTP route."""
    e = strip_wrap(expr)
    m = re.match(r"match\s+p\.as_object\(\)\.map\(\|v\|\s*v\.len\(\)\)\s*\{", e)
    assert m, f"{target}: unsupported payload dispatch"
    brace = m.end() - 1
    close = find_matching(e, brace)
    assert close == len(e) - 1, f"{target}: trailing payload dispatch syntax"
    inner = e[brace + 1:close]
    pos, lengths, key_sets, contracts = 0, set(), [], []
    rejected = False
    while pos < len(inner):
        ws = re.match(r"\s*", inner[pos:])
        pos += ws.end()
        if pos == len(inner):
            break
        arm = re.match(r"(Some\((\d+)\)|_)\s*=>\s*", inner[pos:])
        assert arm and not rejected, f"{target}: unsupported payload length arm"
        pos += arm.end()
        if arm.group(1) == "_":
            reject = re.match(r'return\s+Err\(("[^"]+"\.into\(\))\)', inner[pos:])
            assert reject, f"{target}: payload fallback is not an explicit rejection"
            pos += reject.end()
            rejected = True
        else:
            count = int(arm.group(2))
            assert count not in lengths, f"{target}: duplicate payload length"
            lengths.add(count)
            opening = inner[pos]
            assert opening in "({", f"{target}: unsupported successful payload arm"
            end = find_matching(inner, pos, opening, ")" if opening == "(" else "}")
            value = inner[pos:end + 1]
            pos = end + 1
            out = eval_expr(value, target, env)
            assert isinstance(out, tuple) and len(out) == 3, f"{target}: invalid route arm"
            contracts.append((out[0], str(out[1]).split("?")[0], out[2]))
            keys = set(re.findall(r'\b(?:id|\w+_id)\(\s*p\s*,\s*"([^"]+)"\s*\)', value))
            keys.update(re.findall(r'\bp\s*\.\s*get\(\s*"([^"]+)"\s*\)', value))
            assert len(keys) == count, f"{target}: payload length does not match required keys"
            key_sets.append(sorted(keys))
        ws = re.match(r"\s*", inner[pos:])
        pos += ws.end()
        if pos < len(inner) and inner[pos] == ",":
            pos += 1
    assert rejected and contracts and len(set(contracts)) == 1, f"{target}: divergent routes or missing rejection"
    return contracts[0], sorted(key_sets, key=lambda keys: (len(keys), keys))


def parse_bridge_routes(src: str) -> dict[str, dict]:
    start = src.index("fn route(request: &Request)")
    end = src.index("\n#[cfg(test)]", start)
    b = src[start:end]
    ms = b.index("match request.operation {") + len("match request.operation {")
    match_close = find_matching(b, ms - 1)
    sub = b[ms:match_close]
    masked = mask_code(sub)
    cands = [ms + m.start() for m in re.finditer(r"(?m)^        (?=[A-Z]\w*)", sub)]

    def find_arrow(pos: int, limit: int) -> int:
        d, i = 0, pos
        while i < limit:
            ch = masked[i - ms]
            if ch in "([{":
                d += 1
            elif ch in ")]}":
                if d == 0:
                    return -1
                d -= 1
            elif d == 0 and b[i : i + 2] == "=>":
                return i
            i += 1
        return -1

    groups = []
    i = 0
    while i < len(cands):
        j = i
        while True:
            limit = cands[j + 1] if j + 1 < len(cands) else match_close
            arr = find_arrow(cands[j], limit)
            if arr != -1:
                break
            j += 1
        groups.append((i, j, arr))
        i = j + 1

    prov = provider_endpoints()
    body_helpers = body_only_helper_names(src)
    timeouts, req_bytes, resp_bytes = load_all_budgets(src)
    routes: dict[str, dict] = {}
    for a, bidx, arr in groups:
        seg_end = cands[bidx + 1] if bidx + 1 < len(cands) else match_close
        names = [x.strip() for x in b[cands[a] : arr].split("|")]
        expr = b[arr + 2 : seg_end]
        for n in names:
            snake = camel_to_snake(n)
            body_clean = unwrap_block(expr)
            env = parse_lets(expr, n)
            raw_body = strip_outer_braces(expr)
            stmts = [
                x
                for x in split_statements(body_clean)
                if not x.startswith(("let ", "return ", "if let ", "for ", "while "))
                and ".push" not in x
            ]
            tail_expr = stmts[-1]
            provider_family = None
            accepted_payload_key_sets = None
            if re.match(r"match\s+p\.as_object\(\)\.map\(\|v\|\s*v\.len\(\)\)", tail_expr):
                (method, path, body_flag), accepted_payload_key_sets = parse_payload_length_routes(tail_expr, n, env)
            elif "providers::route(request)?" in tail_expr:
                info = prov[snake]
                method, path, body_flag = info["method"], info["path"], "$body"
                provider_family = "openmaic" if snake.startswith("course_openmaic_") else "deeptutor"
            else:
                res = eval_expr(tail_expr, n, env)
                assert isinstance(res, tuple) and len(res) == 3, f"{n}: {res!r}"
                method, path, body_flag = res
            path = str(path).split("?")[0]
            body_required = body_flag is not None

            # Top-level payload keys (outer wrapper, distinct from inner body fields).
            scoped = select_op_branches(raw_body, n)
            keys_var = env.get("keys") or env.get("allowed")
            # Root payload object variable aliases (e.g. fields = p.as_object(), object = request.payload.as_object()).
            root_vars = {"p"}
            for m in re.finditer(
                r"let\s+(\w+)\s*=\s*(?:p|request\s*\.\s*payload)\s*\.as_object\(\)", scoped
            ):
                root_vars.add(m.group(1))
            explicit_whitelist: list[str] | None = None
            if isinstance(keys_var, list) and keys_var:
                explicit_whitelist = sorted(set(keys_var))
            for rv in root_vars:
                inline_arr = re.search(
                    rf"!\[((?:\s*\"[^\"]+\"\s*,?\s*)+)\]\.contains\(\s*&key\.as_str\(\)\s*\)", scoped
                )
                if inline_arr and rv in ("fields", "p", "object", "values"):
                    # only treat as payload whitelist if the receiver precedes keys().any
                    prefix_m = re.search(
                        rf"{re.escape(rv)}\s*\.\s*keys\(\)\s*\.\s*any\(\s*\|key\|\s*"
                        rf"{re.escape(inline_arr.group(0))}",
                        scoped,
                    )
                    if prefix_m:
                        explicit_whitelist = sorted(re.findall(r'"([^"]+)"', inline_arr.group(1)))
            # A nested body alias may read DTO fields: those are not outer payload keys.
            strict_nested_body = body_required and strict_root_body_chain(scoped)
            if strict_nested_body:
                top_keys = ["body"]
            elif explicit_whitelist is not None:
                top_keys = explicit_whitelist
            else:
                top = set(re.findall(r'\b(?:id|\w+_id)\(\s*p\s*,\s*"([^"]+)"\s*\)', scoped))
                for rv in sorted(root_vars):
                    top.update(
                        re.findall(rf"\b{re.escape(rv)}\s*\.\s*get\(\s*\"([^\"]+)\"\s*\)", scoped)
                    )
                    top.update(re.findall(rf"\b{re.escape(rv)}\s*\[\s*\"([^\"]+)\"\s*\]", scoped))
                top.update(re.findall(r'request\s*\.\s*payload\s*\.\s*get\(\s*"([^"]+)"\s*\)', scoped))
                if re.search(r"learning_item_key\(\s*p\s*\)", scoped):
                    top.add("item_key")
                if "execution_request_id(p)" in scoped:
                    top.add("request_id")
                if "validate_export_binding(p)" in scoped:
                    top.update({"document_id", "format", "expected_version", "expected_content_sha256"})
                for rv in root_vars:
                    m_neq = re.search(
                        rf"\b{re.escape(rv)}\s*\.\s*keys\(\)\.any\(\|key\|\s*key\s*!=\s*\"([^\"]+)\"",
                        scoped,
                    )
                    if m_neq:
                        top = {m_neq.group(1)}
                top.discard("body")
                top_keys = sorted(top)
            if body_required and "body" not in top_keys:
                top_keys = sorted(set(top_keys) | {"body"})

            len_one = bool(re.search(r"\blen\(\)\s*==\s*1\b", scoped))
            whitelist_guard = any(
                re.search(
                    rf"{re.escape(rv)}\s*\.\s*keys\(\)\.any\(\|key\|\s*!(?:keys|\[)",
                    scoped,
                )
                for rv in root_vars
            )
            via_helper = any(f"{h}(" in scoped for h in body_helpers)
            body_only_strict = body_required and len(top_keys) == 1 and (
                strict_nested_body
                or (len_one and ("contains_key(\"body\")" in scoped or '["body"]' in scoped or '.get("body")' in scoped or "body()" in raw_body))
                or provider_family is not None
                or via_helper
                or whitelist_guard
            )
            if accepted_payload_key_sets is not None:
                assert set(top_keys) == {key for keys in accepted_payload_key_sets for key in keys}, f"{n}: payload key-set drift"
            non_body_keys = [k for k in top_keys if k != "body"]
            path_params = re.findall(r"\{([^}]+)\}", path)
            routes[snake] = {
                "method": method,
                "path": path,
                "paths": [path],
                "body_required": body_required,
                "body_only_strict": bool(body_only_strict),
                "top_level_keys": top_keys,
                "non_body_top_keys": non_body_keys,
                "path_params": path_params,
                "transport_timeout_seconds": timeouts[snake],
                "request_byte_limit": req_bytes[snake],
                "response_byte_limit": resp_bytes[snake],
                "provider_family": provider_family,
            }
            if accepted_payload_key_sets is not None:
                routes[snake]["accepted_payload_key_sets"] = accepted_payload_key_sets
    return routes


def rust_routes_list() -> list[tuple[str, str]]:
    rr: list[tuple[str, str]] = []
    for f in (ROOT / "crates").rglob("*.rs"):
        t = f.read_text(encoding="utf-8", errors="replace")
        for m in re.finditer(r'\.route\(\s*"([^"]+)"\s*,', t):
            p = m.group(1)
            open_paren = t.rindex("(", m.start(), m.end())
            close = find_matching(t, open_paren, "(", ")")
            arg = t[m.end() : close]
            for meth in re.findall(r"\b(get|post|put|delete|patch)\s*\(", arg):
                rr.append((meth.upper(), p))
    return rr


def segs_match(bridge_p: str, rust_p: str) -> bool:
    bsegs = bridge_p.split("?")[0].strip("/").split("/")
    rsegs = rust_p.strip("/").split("/")
    if len(bsegs) != len(rsegs):
        return False
    for b, r in zip(bsegs, rsegs):
        bparam = b.startswith("{") and b.endswith("}")
        rparam = r.startswith(":") or r.startswith("*")
        if not bparam and not rparam and b != r:
            return False
    return True


def norm_path(path: str) -> str:
    path = path.split("?")[0]
    path = re.sub(r"\{[^}]*\}", ":p", path)
    return re.sub(r":[a-zA-Z0-9_*]+", ":*", path)


def route_matches(bridge_path: str, rust_routes: set[str]) -> bool:
    """Match a bridge path template to normalized Rust route paths (back-compat helper)."""
    if norm_path(bridge_path) in rust_routes:
        return True
    if "{" not in bridge_path:
        return False
    static = bridge_path.split("{", 1)[0].rstrip("/")
    return bool(static) and any(r.startswith(static + "/") or r == static for r in rust_routes)


def load_native_tauri_commands() -> tuple[list[str], dict[str, dict]]:
    main_text = MAIN_RS.read_text(encoding="utf-8")
    m = re.search(r"generate_handler!\[(.*?)\]", main_text, re.S)
    assert m, "tauri::generate_handler! not found in main.rs"
    names = [x.strip() for x in m.group(1).split(",") if x.strip()]
    resolved = [n.split("::")[-1] for n in names]
    assert len(set(resolved)) == len(resolved), "Duplicate Tauri command registration"
    # main.rs owns the Windows invoke registry. A separately-registered Mac
    # command with the same public name is not this registry's implementation.
    owners: dict[Path, set[str]] = {}
    for registered in names:
        parts = registered.split("::")
        assert len(parts) <= 2 and all(re.fullmatch(r"\w+", part) for part in parts), (
            f"Unsupported registered Tauri path: {registered}"
        )
        source = MAIN_RS if len(parts) == 1 else MAIN_RS.parent / (parts[0] + ".rs")
        owners.setdefault(source, set()).add(parts[-1])
    details: dict[str, dict] = {}
    for f, owner_commands in owners.items():
        t = f.read_text(encoding="utf-8")
        for cm in re.finditer(
            r"#\[tauri::command\]\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)\s*\(",
            t,
        ):
            command = cm.group(1)
            if command not in owner_commands:
                continue
            assert command not in details, f"Ambiguous Tauri command: {command}"
            open_paren = t.index("(", cm.end() - 1)
            close = find_matching(t, open_paren, "(", ")")
            raw_args = t[open_paren + 1 : close]
            args = []
            # State<'_, DesktopBackend> is one injected argument, not two parameters.
            for part in split_top(raw_args, rust_types=True):
                if not part:
                    continue
                assert ":" in part, f"Unknown parameter in {command}: {part}"
                aname, atype = part.split(":", 1)
                if re.match(r"^(?:tauri::)?(?:State|AppHandle|Window|WebviewWindow)\b", atype.strip()):
                    continue
                args.append((aname.strip(), atype.strip()))
            details[command] = {
                "rust_arg_names": [name for name, _ in args],
                "signature_args": [f"{name}: {kind}" for name, kind in args],
                "source_file": f.relative_to(ROOT).as_posix(),
            }
    assert set(resolved) == set(details), f"Unresolved Tauri commands: {sorted(set(resolved) - set(details))}"
    return resolved, details


def load_core_routes() -> tuple[dict[str, dict], set[str]]:
    """Return all source-declared bridge operation contracts and normalized Rust route paths."""
    src = BRIDGE.read_text(encoding="utf-8")
    routes = parse_bridge_routes(src)
    rr_list = rust_routes_list()
    rust_paths = {norm_path(p) for _, p in rr_list}
    ops = _bridge_enum_ops(src)
    canonical_enum = json.loads(SCHEMA.read_text(encoding="utf-8"))["properties"]["operation"]["enum"]
    canonical = set(canonical_enum)
    assert canonical and len(canonical_enum) == len(canonical), "duplicate canonical Core operation"
    assert len(ops) == len(set(ops)), "duplicate bridge operation"
    assert set(ops) == canonical | {"workspace_restore_preview"}, (
        f"bridge/schema disagreement: missing={canonical - set(ops)}, "
        f"unexpected={set(ops) - canonical - {'workspace_restore_preview'}}"
    )
    assert "workspace_restore_preview" not in canonical, "dedicated preview is not a canonical operation"
    assert set(routes) == set(ops), f"unresolved bridge routes: {set(ops) ^ set(routes)}"
    for op, rec in routes.items():
        matches = sorted(
            rp for (m, rp) in rr_list if m == rec["method"] and segs_match(rec["path"], rp)
        )
        assert matches, f"{op}: no Rust route for {rec['method']} {rec['path']}"
        assert "{}" not in rec["path"], f"{op}: unnamed placeholder in {rec['path']}"
        missing_pp = set(rec["path_params"]) - set(rec["top_level_keys"])
        assert not missing_pp, f"{op}: path params {missing_pp} absent from top_level_keys"
        rec["matched_rust_routes"] = matches
        rec["in_core_operation_schema"] = op in canonical
    return routes, rust_paths


def load_response_schemas() -> dict[str, str]:
    text = FRONTEND_RESPONSES.read_text(encoding="utf-8")
    out: dict[str, str] = {}
    for varname in ("responseSchemas", "teachingResponses"):
        m = re.search(
            rf"const {varname}: Partial<Record<CoreOperation,\s*string>> = \{{(.*?)\n\}};",
            text,
            re.S,
        )
        assert m, f"{varname} map not found in core.ts"
        for op, dto in re.findall(r'(\w+)\s*:\s*"(\w+)"', m.group(1)):
            out[op] = dto
    return out


def load_input_dtos() -> dict[str, str]:
    text = FRONTEND_RESPONSES.read_text(encoding="utf-8")
    out = {
        "personal_resources_query": "PersonalResourceQuery",
        "personal_resources_preview": "PersonalResourcePreview",
        "personal_resources_organize": "PersonalResourceOrganize",
        "mobile_materials": "MobileMaterialRequest",
        "semantic_search": "SemanticSearchInput",
        "model_configuration_probe": "ModelProbeRequest",
        "model_configuration_probe_cancel": "ModelProbeCancel",
    }
    for op, dto in out.items():
        assert dto in text and op in text, (op, dto)
    m = re.search(r"const teachingInput:[^=]+= \{(.*?)\};", text, re.S)
    assert m, "teachingInput map not found"
    for op, dto in re.findall(r'(\w+)\s*:\s*"(\w+Dto)"', m.group(1)):
        out[op] = dto
    return out


# ---------------------------------------------------------------------------
# Reconciliation classification helpers
# ---------------------------------------------------------------------------


def library_of(row: dict) -> str:
    """Classify the owner only. A cross-reference in the object title is not ownership."""
    heading = row.get("l1") or row.get("business_owner", "").partition("/")[0]
    owner = "".join(heading.split())
    return {"资料库": "materials", "学习库": "learning", "研究库": "research", "AI库": "ai"}.get(
        owner, "cross-library"
    )


def learning_document_readers(spaces: Path) -> dict:
    """Trace the three read-only branches, not every export of the course helpers."""
    host = spaces / "SpaceView.tsx"
    dialog = spaces / "LearningDocumentDialog.tsx"
    practice = spaces.parent / "presentation/pblPracticeHandoff.ts"
    outline = spaces.parent / "presentation/openMaicGeneration.ts"
    if not re.search(r"<LearningDocumentDialog\b", host.read_text(encoding="utf-8")):
        raise ValueError("Learning document reader is no longer mounted")

    def functions(path: Path) -> dict[str, str]:
        # The modules also export grading and generation. Only follow calls
        # between the named, top-level functions used by this reader.
        return {match[1]: match.group() for match in re.finditer(
            r"^(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(.*?^}",
            path.read_text(encoding="utf-8"), re.M | re.S,
        )}

    dispatch = functions(dialog)["readDetail"]
    readers = {}
    for category, page, helper, entry, expected, result in (
        ("question", "06", dialog, "readQuestion", {"learning_deeptutor_question_view"},
         "仅显示题干、选项和来源版本状态，不读取答案或发起评阅"),
        ("plan", "06", practice, "readPracticeDocument", {"document_version"},
         "按准备文档、课件和资料的固定版本核对里程碑，只展示准备内容"),
        ("outline", "07", outline, "readOutlineSummary",
         {"document_version", "document_get"},
         "核对固定提纲身份后只读展示章节标题，当前版本仅用于核对。离线回放不证明本地生成或执行授权"),
    ):
        branch = re.search(
            rf'page\s*===\s*"{page}"\s*&&\s*category\s*===\s*"{category}"(.*?)(?=if\s*\(page|$)',
            dispatch, re.S,
        )
        if not branch or not re.search(rf"\b{entry}\s*\(", branch.group()):
            raise ValueError(f"Missing P{page} reader for {category}")
        local = functions(helper)
        pending, visited = {entry}, set()
        called = set()
        while pending:
            name = pending.pop()
            visited.add(name)
            source = local[name]
            called.update(re.findall(r'coreCommand(?:<[^>]+>)?\(\s*"(\w+)"', source))
            pending.update((set(re.findall(r"\b(\w+)\s*\(", source)) & local.keys()) - visited)
        if called != expected:
            raise ValueError(f"Read operations changed for {category}: {called}")
        readers[category] = {
            "page": page,
            "reader": entry,
            "files": [file.relative_to(ROOT).as_posix() for file in dict.fromkeys([host, dialog, helper])],
            "operations": sorted(called),
            "fixed_document": ["document_id", "version", "content_sha256"],
            "result": result,
        }
    return readers


def cross_library_objects(primary: list[dict]) -> tuple[list[dict], list[str]]:
    """Compare the resource producers with the page owners, including dynamic page selectors."""
    owners = {pid: library_of({"l1": entry["label"]}) for entry in primary for pid in entry["page_ids"]}
    root = ROOT / "crates/archeaxis-domain/src/personal_resources"
    sources = [root / "objects.rs", root / "catalogue.rs"]
    if not re.search(r"equals\(&self\.library,\s*&r\.library\)", sources[1].read_text(encoding="utf-8")):
        raise ValueError("Review the resource library filter")
    # Source and constructor distinguish an editable document from a converted
    # projection that has the same category, library and page.
    known = {
        ("documents", "set_kind", "research", "canvas", "21"):
            ("document", "archeaxis_expression 表达画布", "fixed-document"),
        ("documents", "set_kind", "research", "canvas", "03"):
            ("document", "archeaxis_canvas_document 导入画布", "fixed-document"),
        ("documents", "set_kind", "research", "graph", "04"):
            ("document", "archeaxis_relations 且正文为空的关系图谱", "fixed-document"),
        ("documents", "resource", "research", "check", "03"):
            ("check", "核对记录", "related-document"),
        ("materials", "resource", "research", "canvas", "21"):
            ("canvas", "转换画布投影", "page-only"),
    }
    objects = []
    for source in sorted((root / "objects").glob("*.rs")):
        if source.name == "tests.rs":
            continue
        text = source.read_text(encoding="utf-8")
        calls = list(re.finditer(r"(?<!fn )\b(resource|set_kind)\(", text))
        if not calls:
            continue
        sources.append(source)
        for call in calls:
            end = find_matching(text, call.end() - 1, "(", ")")
            args = split_top(text[call.end():end])
            lib, category, page = args[1:4]
            if lib == "library" and source.stem == "materials":
                # Knowledge branches assign library, category and page together.
                choices = re.findall(r'\("(\w+)",\s*"(\w+)",\s*"(\d\d)"\)', text)
            elif page == "page" and lib == '"learning"' and source.stem in {"documents", "learning"}:
                # Learning documents and teaching records choose among learning pages.
                pattern = r'"archeaxis_\w+",\s*"\w+",\s*"(\d\d)"' if source.stem == "documents" else r'=>\s*"(\d\d)"'
                choices = [("learning", category, pid) for pid in re.findall(pattern, text)]
            else:
                choices = [(lib.strip('"'), category.strip('"'), page.strip('"'))]
            if not choices:
                raise ValueError(f"Review resource page selector in {source.name}")
            for library, cat, pid in choices:
                owner = owners.get(pid, "cross-library")
                if owner == "cross-library":
                    raise ValueError(f"Missing business owner for resource destination {pid}")
                if library == owner:
                    continue
                key = (source.stem, call[1], library, cat, pid)
                if key not in known:
                    raise ValueError(f"Review cross-library resource: {key}")
                kind, selector, access = known.pop(key)
                objects.append({
                    "pin_kind": kind, "category": cat, "selector": selector, "library": library,
                    "page": pid, "page_business_library": owner, "access": access,
                    "source": source.relative_to(ROOT).as_posix(),
                })
    if known:
        raise ValueError(f"Stale cross-library resources: {list(known)}")
    return objects, [path.relative_to(ROOT).as_posix() for path in sources]


def resource_index_contract(routes: dict, rust_routes: set[str], primary: list[dict]) -> dict:
    """Trace actual consumers instead of assigning all exports to each importer."""
    spaces = ROOT / "frontend/src/spaces"
    api = ROOT / "frontend/src/api/personalResources.ts"
    wrappers = dict(re.findall(
        r'export async function (\w+)\([^{}]*?\)\s*:[^{]+\{[^}]*?coreCommand<[^>]+>\("([^"]+)"',
        api.read_text(encoding="utf-8"),
    ))
    expected = {
        "readResourceScope": "ui_state_read",
        "queryResources": "personal_resources_query",
        "previewResource": "personal_resources_preview",
        "organizeResource": "personal_resources_organize",
    }
    if wrappers != expected:
        raise ValueError(f"Review resource API changes: {wrappers}")
    documents = learning_document_readers(spaces)
    for name in set(wrappers.values()) | {op for doc in documents.values() for op in doc["operations"]}:
        if (name not in routes or not routes[name]["in_core_operation_schema"]
                or not any(route_matches(p, rust_routes) for p in routes[name]["paths"])):
            raise ValueError(f"Missing resource operation route: {name}")

    def consumer(chain: list[str], required: set[str]) -> dict:
        files = [spaces / file if "/" not in file else spaces.parent / file for file in chain]
        for file, imported in zip(files, files[1:]):
            content = file.read_text(encoding="utf-8")
            if not re.search(rf'(?:<{imported.stem}\b|\b{imported.stem}\s*\()', content):
                raise ValueError(f"Missing resource consumer: {file.name} -> {imported.name}")
        hook = files[-1].read_text(encoding="utf-8")
        called = {op for fn, op in wrappers.items() if re.search(rf"\b{fn}\s*\(", hook)}
        if called != required or "../api/personalResources" not in hook:
            raise ValueError(f"Resource calls changed in {files[-1].name}: {called}")
        return {
            "files": [path.relative_to(ROOT).as_posix() for path in [*files, api]],
            "operations": sorted(called),
        }

    read_only = {"ui_state_read", "personal_resources_query"}
    summary = consumer(["SpaceView.tsx", "FixedRecordSummary.tsx"], {"personal_resources_preview"})
    landing = spaces.parent / "presentation/personalAssetVisit.ts"
    summary["files"].append(landing.relative_to(ROOT).as_posix())
    record_types = dict(re.findall(r'page:\s*"(\d\d)";\s*category:\s*"(\w+)"', landing.read_text(encoding="utf-8")))
    if record_types != {"05": "experiment", "06": "activity", "13": "authorization"}:
        raise ValueError(f"Review fixed record destinations: {record_types}")
    objects, sources = cross_library_objects(primary)
    return {
        "primary_page": "23",
        "primary_consumer": consumer(["PersonalAssetsSpace.tsx", "useResourceDirectory.ts"], set(expected.values())),
        "shared_original_directory": {
            "02": consumer(["CanonicalLibrarySpace.tsx", "FullOriginalDirectory.tsx", "useOriginalDirectory.ts"], read_only),
            "16": consumer(["CanonicalExchangeSpace.tsx", "useOriginalDirectory.ts"], read_only),
            "22": consumer(["CanonicalControlledAiSpace.tsx", "CanonicalMachineReceiptsSpace.tsx",
                            "components/BoundedJobPanel.tsx", "useOriginalDirectory.ts"], read_only),
        },
        "shared_record_summaries": {
            page: {**summary, "category": record_types[page], "result": text} for page, text in (
                ("05", "实验定义或结果的已存摘要与备注，不执行实验"),
                ("06", "练习提交次数和固定材料版本，不显示答案"),
                ("13", "授权类型、核对时状态、用途与关联对象，不授予权限或调用模型"),
            )
        },
        "learning_documents": documents,
        "reader_boundary": "在 P23 重新核对选定资源后，原业务页只读展示。固定版本或工作区核对失败时停止，不跳转到最新版本。页面读取不新增能力 ID 或叶级运行资格。",
        "source_libraries": ["materials", "learning", "research", "ai"],
        "ownership_rule": "CSV storage_business_library 与 JSON business_library 标识能力主责。P23 按 PersonalResourceItem.library 筛选，page 指关联页面，不改变索引归属，也不复制对象。",
        "cross_library_objects": objects,
        "access_modes": {
            "fixed-document": "核对文档 ID、版本与摘要后可在关联页打开该版。",
            "related-document": "由核对记录中的固定引用回看原文，不把记录当成可直接打开的文档。",
            "page-only": "仅前往关联页面，不能据此定位投影或替换为其他画布。",
        },
        "index_sources": sources,
        "business_views": ["全部资源", "最近使用", "我的收藏", "我的集合", "智能视图"],
        "scope": ["workspace_id", "restore_epoch"],
        "fixed_pin": ["kind", "id", "revision"],
        "query": "PersonalResourceQuery → PersonalResourcePage。按筛选、排序和 next_cursor 分页至末页。",
        "preview": "PersonalResourcePreview → PersonalResourceDetail。定位所选版本，缺失时不替换。",
        "organize": "PersonalResourceOrganize → PersonalResourceReceipt。expected_revision 校验后更新组织状态，集合只存引用。",
        "permission": "仅人类会话，按资源 read 和 organize 权限分别检查。",
        "failure_fallback": "403 拒绝操作，404 保留失效引用，409 重新读取范围和修订，不自动覆盖或跳转。",
        "evidence": [
            "frontend/src/__tests__/PersonalAssetsSpace.test.tsx",
            "frontend/src/__tests__/OriginalDirectory.test.ts",
            "frontend/src/__tests__/PersonalResourceLanding.test.ts",
            "frontend/src/__tests__/FixedRecordSummary.test.tsx",
            "frontend/src/__tests__/DeepTutorLearningPanel.test.tsx",
            "frontend/src/__tests__/CanonicalTeachingSpace.test.tsx",
            "frontend/src/__tests__/OpenMaicLocalGeneration.test.tsx",
            "crates/archeaxis-api/tests/personal_resources.rs",
        ],
    }


def test_evidence_for(row: dict, prior: dict) -> str:
    """Point to matching historical records. A file path does not attest a run."""
    if row["source"] == "兼容方向":
        return "AAOS-INTEROP-STATUS-20261227.csv · " + row["id"] + "（方向登记，非当前 PASS）"
    if row["source"] == "未来扩展":
        return "AAOS-FUTURE-EXTENSION-SLOTS.json · " + row["id"] + "（规划，未接入）"
    if row["source"] == "调研补充":
        return "调研登记，无运行测试"
    refs = [path for path in prior["tests"].split(";") if path]
    for path in refs:
        if not (ROOT / path).is_file():
            raise ValueError(f"Missing test reference: {path}")
    if not refs:
        return "同 ID 历史合同无测试引用"
    return "历史测试来源，非本轮复验：" + ";".join(refs)


def backend_state(row: dict, family_state: str, wired: list[str], http: list[str], rust_routes: set[str]) -> str:
    source = row.get("source", "")
    if row["id"].startswith("F") or source == "未来扩展":
        return FUTURE_STATE
    if source == "调研补充":
        return RESEARCH_STATE
    if source == "兼容方向":
        return INTEROP_STATE
    if family_state == "not_implemented":
        return FAMILY_UNIMPL
    if not wired:
        return NO_CMD_STATE
    if not all(route_matches(item.split(" ", 1)[1], rust_routes) for item in http):
        return "部分（核心路由待核）"
    return WIRE_READY


def a_wiring_bucket(state: str) -> str:
    if state == WIRE_READY:
        return BUCKET_READY
    if state == INTEROP_STATE:
        return BUCKET_WIRE
    return BUCKET_RESERVED


def ui_entry_points() -> tuple[list[dict], list[dict], list[dict]]:
    text = UI_PAGES_TS.read_text(encoding="utf-8")
    pages = [
        {"page_id": pid, "label": label, "group": group, "space": space, "implemented": impl == "true"}
        for pid, label, group, space, impl in re.findall(
            r'page\("(\d+)",\s*"([^"]+)",\s*"([^"]+)",\s*"([^"]+)",\s*(true|false),', text
        )
    ]
    assert len(pages) == 23, f"expected 23 UI pages, got {len(pages)}"

    def entries(var: str) -> list[dict]:
        m = re.search(rf"export const {var}[^=]+= \[(.*?)\];", text, re.S)
        assert m, var
        return [
            {"label": label, "page_id": pid, "page_ids": re.findall(r'"(\d+)"', ids)}
            for label, pid, ids in re.findall(
                r'\{\s*label:\s*"([^"]+)",\s*pageId:\s*"(\d+)",\s*pageIds:\s*\[([^\]]*)\]\s*\}', m.group(1)
            )
        ]

    primary = entries("UI_DAILY_ENTRY_POINTS")
    fixed = entries("UI_FIXED_ENTRY_POINTS")
    assert len(primary) == 6 and [n["page_id"] for n in fixed] == ["19"]
    grouped = [pid for entry in primary + fixed for pid in entry["page_ids"]]
    assert sorted(grouped) == sorted(p["page_id"] for p in pages)
    # The last control on the rail opens a dialog. It has no page to navigate to.
    rail = WORKSPACE_RAIL.read_text(encoding="utf-8")
    reader = HANDOFF_READER.read_text(encoding="utf-8")
    assert re.search(r'pageId\s*===\s*"19"\s*\?\s*"settings"\s*:\s*"primary"', rail)
    assert re.search(r'kind\s*===\s*"primary"\)\.map\(entry\)\}\s*<ProjectHandoffReader\s*/>', rail)
    nav = json.loads(UI_AUTHORITY.read_text(encoding="utf-8"))["navigation_increment"]
    assert [n["page_id"] for n in primary] + ["GLOBAL-COLLAB"] == nav["desktop_page_ids"]
    assert [n["label"] for n in primary] + ["协作"] == nav["desktop"]
    assert "<span>协作</span>" in reader and 'page="GLOBAL-COLLAB"' in reader
    primary.append({"label": nav["desktop"][-1], "page_id": None, "page_ids": [], "global_tool": "GLOBAL-COLLAB"})
    return pages, primary, fixed


# ---------------------------------------------------------------------------
# Fixed-version schema-valid fixtures and curated workflow examples
# ---------------------------------------------------------------------------


def build_fixtures_and_examples(routes: dict[str, dict], input_dtos: dict[str, str], defs: dict) -> tuple[dict, dict]:
    ws = "a" * 32
    epoch = "b" * 32
    sha_v1 = "1" * 64
    sha_v2 = "2" * 64
    pin_v1 = {"kind": "document", "id": "doc_fixture_0001", "revision": f"1:{sha_v1}"}
    item_v2 = {
        "pin": {"kind": "document", "id": "doc_fixture_0001", "revision": f"2:{sha_v2}"},
        "title": "固定版本示例文档（合同夹具，非真实用户数据）",
        "category": "资料",
        "library": "materials",
        "version": 2,
        "page": "03",
        "summary": "示例摘要",
        "format": "text/markdown",
        "tags": ["示例"],
        "status": "active",
        "created_at": "2026-12-29T00:00:00Z",
        "updated_at": "2026-12-29T00:00:00Z",
        "source_id": "src_fixture_0001",
        "source_revision": "1",
        "preview": "version-two",
        "ai_status": "none",
        "ai_scope": None,
        "relations": [],
        "detail": None,
        "locator": None,
        "current": True,
        "permissions": {"read": True, "organize": True},
        "favorite": True,
        "collections": ["研究参考"],
        "viewed_at": None,
    }
    # Ensure required fields of PersonalResourceItem are all present.
    req_item = defs["PersonalResourceItem"].get("required", [])
    for k in req_item:
        assert k in item_v2, f"missing fixture key {k}"

    query_body = {
        "workspace_id": ws,
        "restore_epoch": epoch,
        "view": "all",
        "sort": "updated_desc",
        "limit": 40,
    }
    preview_body = {"workspace_id": ws, "restore_epoch": epoch, "pin": pin_v1}
    organize_body = {
        "workspace_id": ws,
        "restore_epoch": epoch,
        "expected_revision": 0,
        "action": "favorite_add",
        "pin": pin_v1,
    }
    scope_example = {"workspace_id": ws, "restore_epoch": epoch}
    page_response = {
        "schema": "archeaxis.personal-resources/v1",
        "workspace_id": ws,
        "restore_epoch": epoch,
        "revision": 0,
        "total": 0,
        "items": [],
        "next_cursor": None,
        "collections": [],
        "views": [],
        "facets": {"categories": [], "formats": [], "tags": [], "statuses": [], "ai_statuses": []},
    }
    # Non-empty variant using schema-valid item_v2 (adjust pin/detail consistently).
    page_response_nonempty = dict(page_response, total=1, items=[item_v2])
    detail_response = {
        "schema": "archeaxis.personal-resources/v1",
        "workspace_id": ws,
        "restore_epoch": epoch,
        "revision": 0,
        "item": dict(item_v2, pin=pin_v1, current=False, detail="version-one"),
        "related": [],
    }
    receipt_response = {
        "schema": "archeaxis.personal-resources/v1",
        "workspace_id": ws,
        "restore_epoch": epoch,
        "revision": 1,
    }

    root_schema = defs_root_schema(defs)

    def validate_def(name: str, instance: dict) -> None:
        sub_schema = dict(root_schema)
        sub_schema["$ref"] = f"#/$defs/{name}"
        jsonschema.Draft202012Validator(sub_schema).validate(instance)

    validate_def("PersonalResourceQuery", query_body)
    validate_def("PersonalResourcePreview", preview_body)
    validate_def("PersonalResourceOrganize", organize_body)
    validate_def("PersonalResourcePage", page_response)
    validate_def("PersonalResourcePage", page_response_nonempty)
    validate_def("PersonalResourceDetail", detail_response)
    validate_def("PersonalResourceReceipt", receipt_response)
    sem_body = {"q": "固定版本锚点"}
    validate_def("SemanticSearchInput", sem_body)

    fixtures = {
        "notice": "全部为确定性合同测试夹具（非真实用户数据、非线上执行回执）；键名与类型经 core-document.schema.json 校验。",
        "scope": scope_example,
        "pin_v1_historical": pin_v1,
        "pin_v2_current": {"kind": "document", "id": "doc_fixture_0001", "revision": f"2:{sha_v2}"},
        "queries": {
            "personal_resources_query_request_body": query_body,
            "personal_resources_preview_request_body": preview_body,
            "personal_resources_organize_request_body": organize_body,
            "semantic_search_request_body": sem_body,
        },
        "valid_responses": {
            "personal_resources_query_empty": page_response,
            "personal_resources_query_one": page_response_nonempty,
            "personal_resources_preview_historical_pin": detail_response,
            "personal_resources_organize_ok": receipt_response,
            "documents_list_empty": {"documents": [], "next_cursor": None, "snapshot_count": 0},
            "sources_list_empty": {"sources": []},
        },
        "real_backend_test_suites": [
            "crates/archeaxis-api/tests/personal_resources.rs",
            "crates/archeaxis-domain/src/personal_resources/tests.rs",
            "crates/archeaxis-api/tests/template_lifecycle.rs",
            "crates/archeaxis-api/tests/contract_machine_answer.rs",
        ],
    }
    examples = {
        "ui_state_read": {"operation": "ui_state_read", "payload": {}},
        "personal_resources_query": {
            "operation": "personal_resources_query",
            "payload": {"body": query_body},
        },
        "personal_resources_preview": {
            "operation": "personal_resources_preview",
            "payload": {"body": preview_body},
        },
        "personal_resources_organize": {
            "operation": "personal_resources_organize",
            "payload": {"body": organize_body},
        },
        "documents_list": {"operation": "documents_list", "payload": {}},
        "document_get": {
            "operation": "document_get",
            "payload": {"document_id": "doc_fixture_0001"},
        },
        "document_create": {
            "operation": "document_create",
            "payload": {
                "body": {
                    "title": "固定版本示例文档",
                    "editor_json": {
                        "type": "doc",
                        "content": [
                            {
                                "type": "paragraph",
                                "attrs": {"block_id": "p"},
                                "content": [{"type": "text", "text": "version-one"}],
                            }
                        ],
                    },
                }
            },
        },
        "semantic_search": {"operation": "semantic_search", "payload": {"body": sem_body}},
        "job_execute": {
            "operation": "job_execute",
            "payload": {
                "job_id": "job_fixture_0001",
                "body": {"deadline_ms": 60000, "split": True, "words": True},
            },
        },
        "model_provider_resolve": {
            "operation": "model_provider_resolve",
            "payload": {"body": {"purpose": "answer", "lane": "fast"}},
        },
    }
    # Synthetic schema-only examples; these do not perform inventory/inference.
    examples.update({
        "model_configuration_probe": {
            "operation": "model_configuration_probe",
            "payload": {"body": {
                "workspace_id": "0" * 32, "restore_epoch": "initial", "revision": 1,
                "profile_id": "local", "operation": "inventory", "request_id": "probe_fixture",
                "external_confirmed": False, "usage_confirmed": False,
            }},
        },
        "model_configuration_probe_cancel": {
            "operation": "model_configuration_probe_cancel",
            "payload": {"body": {"request_id": "probe_fixture"}},
        },
    })
    model_schema = json.loads(MODEL_CONFIG_SCHEMA.read_text(encoding="utf-8"))
    for op in ("model_configuration_probe", "model_configuration_probe_cancel"):
        schema = dict(model_schema)
        schema["$ref"] = "#/$defs/" + input_dtos[op]
        jsonschema.Draft202012Validator(schema).validate(examples[op]["payload"]["body"])
    # Verify model_provider_resolve body against bridge guard vocabulary.
    assert examples["model_provider_resolve"]["payload"]["body"]["lane"] in ("fast", "deep")
    for op, ex in examples.items():
        rec = routes[op]
        top_keys = set(ex["payload"])
        allowed = set(rec["top_level_keys"])
        assert top_keys <= allowed, f"{op} example keys {top_keys} outside {allowed}"
        if rec["body_required"]:
            assert "body" in top_keys
        for pk in rec["path_params"]:
            assert pk in ex["payload"], f"{op} example missing path param {pk}"
    return fixtures, examples


def defs_root_schema(defs: dict) -> dict:
    doc = json.loads(CORE_DOC_SCHEMA.read_text(encoding="utf-8"))
    out = dict(doc)
    out["$defs"] = defs
    return out


def generic_shape_example(op: str, rec: dict) -> dict:
    payload: dict = {}
    if rec.get("accepted_payload_key_sets") and [] in rec["accepted_payload_key_sets"]:
        return {"operation": op, "payload_shape": {}}
    for pk in rec["path_params"]:
        payload[pk] = f"<{pk}>"
    for k in rec["non_body_top_keys"]:
        if k not in payload and k not in ("cursor", "limit", "view_id"):
            payload[k] = f"<{k}>"
    if rec["body_required"]:
        payload["body"] = "<object: 见 input_dto 或 Rust Core DTO>"
    return {"operation": op, "payload_shape": payload}


# ---------------------------------------------------------------------------
# Build all artifacts in memory
# ---------------------------------------------------------------------------


def build_outputs() -> dict[Path, str]:
    routes, rust_routes = load_core_routes()
    canonical_count = sum(rec["in_core_operation_schema"] for rec in routes.values())
    response_schemas = load_response_schemas()
    input_dtos = load_input_dtos()
    core_doc = json.loads(CORE_DOC_SCHEMA.read_text(encoding="utf-8"))
    defs = core_doc["$defs"]
    native_cmd_names, native_cmd_details = load_native_tauri_commands()
    pages_meta, primary_nav, fixed_tools = ui_entry_points()

    cap_list = json.loads(CAP_MAP.read_text(encoding="utf-8"))["capabilities"]
    fam_counts = Counter(c["state"] for c in cap_list)
    assert sum(fam_counts.values()) == len(cap_list)
    cap_map = {c["capability_id"]: c for c in cap_list}
    fam_total = len(cap_list)
    fam_dist_text = "、".join(f"{k} {v}" for k, v in sorted(fam_counts.items()))
    fam_dist_short = " / ".join(
        f"{fam_counts.get(k, 0)} {k}" for k in ("core_native", "worker_backed", "not_implemented")
    )

    worker_routes = json.loads(WORKER_ROUTES.read_text(encoding="utf-8"))["routes"]
    worker_by_cap: dict[str, list[str]] = {}
    for cap in worker_routes:
        for family, entry in cap_map.items():
            if cap in entry.get("runtime_capabilities", []):
                worker_by_cap.setdefault(family, []).append(cap)

    placements = list(csv.DictReader(PLACEMENT.open(encoding="utf-8-sig", newline="")))
    assert len(placements) == 535
    ids = [r["id"] for r in placements]
    assert len(set(ids)) == 535, "placement IDs must be 535 unique values"
    future_ids = sorted(set(re.findall(r"^\| `(F\d{2})` \|", FUTURE.read_text(encoding="utf-8"), re.M)))
    assert len(future_ids) == 26
    assert set(future_ids) == {r["id"] for r in placements if r["source"] == "未来扩展"}

    with HISTORICAL_CONTRACT.open(encoding="utf-8-sig", newline="") as stream:
        prior_rows = list(csv.DictReader(stream))
    historical = {row["id"]: row for row in prior_rows}
    assert len(prior_rows) == len(historical) == 535 and set(ids) == set(historical)
    resources = resource_index_contract(routes, rust_routes, primary_nav)
    overlay_rows = list(csv.DictReader(INTEROP_OVERLAY.open(encoding="utf-8-sig", newline="")))
    overlay_by_id = {f"{r['platform']}/{r['direction']}": r for r in overlay_rows}
    assert len(overlay_by_id) == len(overlay_rows) == 185
    interop_baseline = Counter(r["baseline_status"] for r in overlay_rows)
    assert interop_baseline == {"PARTIAL": 104, "NOT_EXECUTED": 81}

    fields = [
        "id", "label", "source", "registered_page", "landing_page", "landing_page_title", "business_owner",
        *POSITION_FIELDS, "historical_status", "historical_scope", "historical_runs",
        "frontend_component", "placement_evidence_file", "host_evidence_files", "family_id", "family_state",
        "worker_capabilities", "listed_core_commands", "wired_core_commands", "unwired_commands",
        "core_http_routes", "task_a_interface", "storage_business_library", "storage_authority",
        "permission_boundary", "test_evidence", "backend_state", "ui_registration_state",
        "leaf_runtime_qualified", "reconciliation_note",
    ]
    rows_out: list[dict] = []
    state_counts: Counter[str] = Counter()
    source_counts: Counter[str] = Counter()
    family_row_state_counts: Counter[str] = Counter()
    wired_commands: set[str] = set()
    page_wired: dict[str, set[str]] = {p["page_id"]: set() for p in pages_meta}

    page_wired[resources["primary_page"]].update(resources["primary_consumer"]["operations"])
    wired_commands.update(resources["primary_consumer"]["operations"])
    # Learning readers call their own page operations. Shared previews remain
    # with the P23 index and never become commands for any of the 535 rows.
    for reader in resources["learning_documents"].values():
        page_wired[reader["page"]].update(reader["operations"])
        wired_commands.update(reader["operations"])

    def page_calls(row: dict) -> tuple[list[str], list[str], list[str]]:
        listed = [c.strip() for c in row["page_core_commands"].split(",") if c.strip()]
        wired = [
            c for c in listed
            if c in routes and routes[c]["in_core_operation_schema"]
            and any(route_matches(p, rust_routes) for p in routes[c]["paths"])
        ]
        return listed, wired, sorted({f"{routes[c]['method']} {routes[c]['path']}" for c in wired})

    # Readiness belongs to the page. Do not copy another panel's commands or
    # HTTP routes onto a local setting or a global diagnostic trigger.
    _, settings_wired, settings_http = page_calls(next(r for r in placements if r["id"] == "UI-19"))
    shared_panels = {
        "通用与外观": ("local-preferences", "本地外观偏好，由主题组件读取和保存"),
        "系统与诊断": ("shared-diagnostics", "打开全局诊断中心，日志由共享诊断服务管理"),
    }
    panel_bindings = {}
    for row in placements:
        prior = historical[row["id"]]
        assert row["registered_page"] == prior["landing_page"]
        if row["landing_page"] != row["registered_page"]:
            assert row["state"] == "NOT_IMPLEMENTED"
        assert all(row[field].strip() for field in POSITION_FIELDS)
        fam = cap_map.get(row["family_id"], {})
        fstate = fam.get("state", "")
        wcaps = sorted(worker_by_cap.get(row["family_id"], []))
        listed, wired, http = page_calls(row)
        unwired = [c for c in listed if c not in wired]
        wired_commands.update(wired)
        lp = row["landing_page"]
        if lp.startswith("P") and lp[1:].isdigit() and lp[1:] in page_wired:
            page_wired[lp[1:]].update(wired)
        panel = shared_panels.get(row["l2"]) if lp == "P19" and row["id"] != "UI-19" else None
        if panel:
            if listed or not settings_wired:
                raise ValueError(f"Review settings page vs. panel command scope: {row['id']}")
            panel_bindings[row["id"]] = {
                "mode": panel[0], "description": panel[1], "panel_core_commands": [],
                "page_context_id": "UI-19", "files": row["host_evidence_files"].split(";"),
            }
            state = backend_state(row, fstate, settings_wired, settings_http, rust_routes)
        else:
            state = backend_state(row, fstate, wired, http, rust_routes)
        state_counts[state] += 1
        source_counts[row["source"]] += 1
        if fstate:
            family_row_state_counts[fstate] += 1

        overlay_info = None
        if row["source"] == "兼容方向":
            ov = overlay_by_id.get(row["id"])
            assert ov is not None, f"missing interop overlay row for {row['id']}"
            assert row["state"] == ov["baseline_status"]
            overlay_info = {
                "baseline_status": ov["baseline_status"],
                "current_evidence_level": ov["current_evidence_level"],
                "evidence_boundary": ov["evidence_boundary"],
            }
            note = (
                f"互通方向：基线 {ov['baseline_status']}；overlay 当前证据 {ov['current_evidence_level']}"
                "（非 PASS）。只读历史目录未分配页面执行命令"
            )
        elif panel:
            note = "仅 UI-19 页面有已核路由。该面板无专属 Core 命令，不调用模型配置或备份，叶级未核。"
        elif state == WIRE_READY:
            note = "页级命令接口就绪且命中 Rust 路由；叶级资格 leaf_runtime_qualified=false，未提升"
        else:
            note = "按真实代码/路由/族状态判定，不提升叶级资格；页级命令不代表本能力已实现"

        rows_out.append({
            "id": row["id"], "label": row["label"], "source": row["source"],
            "registered_page": row["registered_page"], "host_evidence_files": row["host_evidence_files"],
            "landing_page": row["landing_page"], "landing_page_title": row["landing_page_title"],
            "business_owner": row["business_owner"],
            **{field: row[field] for field in POSITION_FIELDS},
            "historical_status": prior["status"],
            "historical_scope": prior["evidence_scope"],
            "historical_runs": prior["evidence_runs"],
            "frontend_component": row["frontend_component"],
            "placement_evidence_file": row["placement_evidence_file"],
            "family_id": row["family_id"], "family_state": fstate,
            "worker_capabilities": ";".join(wcaps),
            "listed_core_commands": ";".join(listed),
            "wired_core_commands": ";".join(wired),
            "unwired_commands": ";".join(unwired),
            "core_http_routes": ";".join(http),
            "task_a_interface": panel[1] if panel else (
                "coreCommand(operation, payload)（内部调用 executeCoreCommand；A 规范亦称该接口）— "
                "见 AAOS-BACKEND-A-WIRING-HANDOFF.md"
                if state == WIRE_READY and row["state"] in {"RUNTIME_VERIFIED", "UI_ENTRY_ONLY"}
                else "仅登记接口及证据边界，不从页级命令推定可执行"
            ),
            "storage_business_library": library_of(row),
            "storage_authority": "Rust Core 唯一 SQLite/CAS 写入者；原件固定字节与SHA-256；派生对象记录版本谱系",
            "permission_boundary": row["permission_boundary"],
            "test_evidence": test_evidence_for(row, prior),
            "backend_state": state,
            "ui_registration_state": row["state"],
            "leaf_runtime_qualified": row["leaf_runtime_qualified"],
            "reconciliation_note": note,
        })

    leaf_false = sum(1 for r in rows_out if r["leaf_runtime_qualified"] == "false")
    placement_false = sum(1 for r in placements if r["leaf_runtime_qualified"] == "false")
    assert leaf_false == placement_false == 535
    state_order = [WIRE_READY, INTEROP_STATE, FAMILY_UNIMPL, FUTURE_STATE, RESEARCH_STATE]
    expected_states = {k: state_counts.get(k, 0) for k in state_order}
    assert sum(expected_states.values()) == 535

    bucket_order = [BUCKET_READY, BUCKET_WIRE, BUCKET_RESERVED]
    bucket_counts = Counter(a_wiring_bucket(r["backend_state"]) for r in rows_out)
    assert sum(bucket_counts[b] for b in bucket_order) == 535
    interop_overlay_counts = Counter(
        overlay_by_id[r["id"]]["current_evidence_level"] for r in rows_out if r["source"] == "兼容方向"
    )
    assert sum(interop_overlay_counts.values()) == 185
    settings_note = (
        f"{bucket_counts[BUCKET_READY]} 项的接口就绪只指页级背景。"
        + "，".join(
            f"{label}（{'、'.join(sorted(k for k, binding in panel_bindings.items() if binding['mode'] == mode))}）{detail}"
            for label, (mode, detail) in shared_panels.items()
        )
        + "。这些条目仅引用 UI-19 的页级状态，面板不调用模型配置或备份。实际入口见 JSON 的 `panel_binding`，其他条目同样未获叶级资格。"
    )

    # CSV in memory
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=fields, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows_out)
    csv_text = buf.getvalue()

    # Summary markdown
    md = [
        "# AAOS 后端能力对账（535 个唯一权威 ID，内含 26 个未来槽）",
        "",
        "机器派生自真实源码，不把登记、页面落点或未来槽当成实现。生成方式："
        "`python -B scripts/maintenance/generate_backend_reconciliation.py`；"
        "门禁校验（不写文件）：`python -B scripts/maintenance/generate_backend_reconciliation.py --check`。",
        "",
        "## 1. 对账口径",
        "",
        f"- 权威登记：**{len(placements)} 个唯一 ID**（`AAOS-CAPABILITY-INTERFACE-MAP.csv`），"
        "`backend_state` 互斥计数合计 = **"
        + " + ".join(str(state_counts[k]) for k in expected_states)
        + " = 535**。",
        f"- 未来扩展 F01–F26 **已包含在这 535 个 ID 内**（占 26 条），绝不与 535 再相加；"
        "外部并列口径「535+26」只是强调另附未来槽合同，ID 总数仍是 535。",
        f"- 真实接口：`packages/contracts/v1/core-command.schema.json` 的 {canonical_count} 个规范操作经 "
        "`src-tauri/src/core_bridge.rs` 逐操作解析（含组臂内 `match`/`if matches!` 分支与 `providers.rs` 分派），"
        f"全部 {canonical_count} 个 method+path 在 `crates/` Axum 路由中命中。",
        f"- 原生桥枚举共 **{len(routes)}** 个变体：{canonical_count} 规范 Core 操作 + 1 个桥内附加项 "
        "`workspace_restore_preview`（`POST /api/v2/workspace/restore/preview`）。"
        f"Tauri `generate_handler!` 共注册 **{len(native_cmd_names)}** 个原生命令："
        f"`core_command` 统一桥 + **{len(native_cmd_names) - 1}** 个原生专用命令"
        "（其中 `workspace_restore_preview` 同时存在专用 `invoke(\"workspace_restore_preview\")` 与桥内路由）。",
        f"- 能力族与 worker：`config/capability-map.v1.json` 实算 **{fam_total} 族**（{fam_dist_short}），"
        f"即 {fam_dist_text}；`services/python-workers/routes.json` 声明 **{len(worker_routes)}** 条 worker 路由。"
        "族状态修正自旧文档误写的 8/5/5，不提升任何能力状态。",
        "- 页级覆盖 vs 能力资格：185 互通方向、69 未实现族、26 未来槽、20 调研行中，"
        "落点页 `page_core_commands` 只提供宿主上下文，185 个互通方向只读且未分配执行命令。"
        "P23 承担资源查询、预览和整理。P02、P16、P22 仅借用原件查询。"
        "P05、P06、P13 的记录摘要只借用固定资源预览。P06、P07 的学习文档在原页面核对固定版本。"
        "这些 `wired_core_commands` **只表示落点页有可调用的 Core 命令**，不表示该行能力本身已实现或已接通。",
        "- 叶级资格：535 条 `leaf_runtime_qualified=false` 全部保持，须逐项凭真实证据更新，不批量标绿。",
        f"- {settings_note}",
        f"- {resources['ownership_rule']} 逐项对照见交接 JSON 的 `resource_index_contract.cross_library_objects`。",
        "- SUP-053 业务位置与接口见[逐条对账 CSV](AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv)。"
        "每个 ID 保留具体容器、业务对象、来源版本、输入输出、权限、降级与显示状态。"
        "`registered_page` 指历史登记页，`landing_page` 指当前业务页。P13、P14、P22 分别按实际挂载的子组件记录命令与文件。"
        "历史证据列 `historical_status`、`historical_scope`、`historical_runs` 按相同 ID 引用"
        "[既有后端合同](AAOS-BACKEND-CAPABILITY-CONTRACT.json)，以其候选、范围及样本为限。"
        "235 个接口就绪的页面上下文包含平台参考与设计条目，不能据此把某项登记改成可运行。",
        "",
        "## 2. 统计（真实派生，非人工估计）",
        "",
        f"- 唯一权威 ID：**{len(placements)}**（26 个未来槽内含其中）；"
        f"页级列出的 Core 命令中命中真实 Core 路由的去重操作：**{len(wired_commands)}/{canonical_count}**。",
        f"- 能力族行归属分布（`family_state` 列，349 行无单一族归属）："
        + "、".join(f"{k or '空'} {v}" for k, v in sorted(family_row_state_counts.items())) + "。",
        "",
        "| 后端对账状态（互斥） | 条数 | 前端接线分类 |",
        "| --- | ---: | --- |",
    ]
    for k in expected_states:
        md.append(f"| {k} | {state_counts[k]} | {a_wiring_bucket(k)} |")
    md += ["", "| 前端接线分类（互斥，合计 535） | 条数 |", "| --- | ---: |"]
    for b in bucket_order:
        md.append(f"| {b} | {bucket_counts[b]} |")
    md += ["", "| 来源类别 | 条数 |", "| --- | ---: |"]
    for k, v in source_counts.most_common():
        md.append(f"| {k} | {v} |")
    md += [
        "",
        "### 185 条互通方向的两层口径（不混淆）",
        "",
        f"- 基线矩阵（placement CSV `state` 列）：**104 PARTIAL + 81 NOT_EXECUTED = 185**，0 PASS。",
        f"- 2026-12-27 证据 overlay（`AAOS-INTEROP-STATUS-20261227.csv`，本生成器逐行 join 校验）："
        + "、".join(f"{k} {v}" for k, v in sorted(interop_overlay_counts.items()))
        + "。3 条 `CURRENT_REAL_CORE_ROUNDTRIP` 仅表示在候选 `31defbdf` 有合成 Vault+真实 Core 收据，"
        "外部应用未启动，**不是 PASS**；101 条 `PARTIAL_HISTORICAL` 未在本轮复验。",
        "",
        "## 3. 四库、统一索引与数据归属",
        "",
        "| 业务库 | 归属对象 | 写入者 | 典型 Core 操作族 |",
        "| --- | --- | --- | --- |",
        "| 资料库（`materials`） | 原件 CAS、SourceRecord、ImportBatch、锚点、页面/字幕/单元格定位 | Rust Core | `source_import`, `sources_list`, `source_original`, `anchors_list`, `anchor_resolve`, `ingest_batch_*` |",
        "| 学习库（`learning`） | 学习项、课程/课堂/课件、练习、卡片、复习、记忆事件与历史 | Rust Core | `learning_items`, `course_*`, `learning_provider_*`, `character_memory_*` |",
        "| 研究库（`research`） | 研究问题、V1/V2/V3 差异、双独立证据、疑点状态、固定引用回跳、转 AI 知识 | Rust Core | `knowledge_get`, `knowledge_review`, `knowledge_from_research_transform`, `public_research_*` |",
        "| AI库（`ai`） | 授权范围、召回上下文、AI 资产、纠错/复测任务与结果、模型配置 | Rust Core | `machine_*`, `ai_assets_list`, `conversation_*`, `model_configuration_*`, `capabilities_list` |",
        "| 我的资源（虚拟统一索引） | 跨四库统一索引 `personal_resources_query/preview/organize` | Rust Core（只读索引+组织状态，不复制原件） | 不是第五物理库；返回项 `page` 为 01–22 原落点页 |",
        "",
        "缓存、临时解析、模型下载、构建产物与工程日志按 `.project-local/` 与 `scripts/runtime/dev.py` 单独管理，"
        "不计入业务四库数据。",
        "",
        "## 4. 合流后的接口与接线入口",
        "",
        f"全部 {canonical_count} 个规范操作见 [后端接口合同](AAOS-BACKEND-INTERFACE-CONTRACT.md)；"
        "P01–P23、535 项与 26 未来槽的三桶映射、payload/body 规则、示例与固定夹具见 "
        "[接线说明](AAOS-BACKEND-A-WIRING-HANDOFF.md) 与 [机器可读 JSON](AAOS-BACKEND-A-WIRING-HANDOFF.json)。"
        "A/B 名称和字段仅保留历史对应关系，执行按 [SUP-054](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-final-integration-20261230)。",
        "",
        "- 前端真实导出符号：`frontend/src/api/core.ts` 导出 `coreCommand<T>(operation, payload)`，"
        "内部调用（同模块未导出）`executeCoreCommand<T>`。历史任务 A 中的 `executeCoreCommand(operation, payload)` "
        "指这条语义通道，代码调用请用已导出的 `coreCommand` 或既有 API 包装函数。",
        "- F01–F26 没有可调用 Core 操作，按[未来扩展槽合同](AAOS-FUTURE-EXTENSION-SLOTS.md)保持 `PLANNED_NOT_INTEGRATED`。",
        "",
        "## 5. 独立补充清单（互不混算）",
        "",
        "| 清单 | 数量 | 口径 |",
        "| --- | ---: | --- |",
        f"| 规范 Core 操作 | {canonical_count} | 原生桥映射且 Rust method+路由命中，非叶级资格 |",
        "| 桥枚举附加项 | 1 | `workspace_restore_preview`，不在 `CoreOperation` schema 内 |",
        "| Tauri 注册原生命令 | " + str(len(native_cmd_names)) + " | `core_command` 统一桥 + " + str(len(native_cmd_names) - 1) + " 个原生专用命令 |",
        f"| 能力族 | {fam_total} | {fam_dist_short}（自动派生） |",
        f"| 声明 worker 路由 | {len(worker_routes)} | 仅声明，实际运行按具体作业回执 |",
        "| 历史互通方向 | 185 | 基线 104 PARTIAL / 81 NOT_EXECUTED；overlay 3 roundtrip / 101 historical / 81 not_executed，均非 PASS |",
        "",
        "## 6. 未接入与未来槽清单（机器派生，逐条）",
        "",
    ]
    for state_group, title in (
        (FAMILY_UNIMPL, "6.1 未接入（能力族未实现）"),
        (RESEARCH_STATE, "6.2 未接入（研究登记）"),
        (FUTURE_STATE, "6.3 未来扩展槽 F01–F26（无可用 Core 操作）"),
    ):
        selected = [r for r in rows_out if r["backend_state"] == state_group]
        md += [f"### {title}（{len(selected)} 项）", "", "| ID | 标签 | 落点 | 前端组件 |", "| --- | --- | --- | --- |"]
        for r in selected:
            label = r["label"].replace("|", "/")
            md.append(f"| `{r['id']}` | {label} | {r['landing_page']} | `{r['frontend_component']}` |")
        md.append("")
    md += [
        "### 6.4 历史互通方向（185）",
        "",
        "基线 104 `PARTIAL`、81 `NOT_EXECUTED`；逐条证据等级与边界见 "
        "[互通状态 overlay](AAOS-INTEROP-STATUS-20261227.md) 与 `AAOS-BACKEND-A-WIRING-HANDOFF.json` 中"
        "`capability_mapping` 的 `interop_evidence` 字段。",
        "",
        "## 7. 逐条明细",
        "",
        "完整 535 行见 [CSV](AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv)。",
    ]
    md_text = "\n".join(md) + "\n"

    # Interface contract markdown (all canonical ops with exact per-op method/path)
    def response_desc(op: str) -> str:
        if op in SPECIAL_RESPONSE_ASSERTIONS:
            return f"专用断言 `{SPECIAL_RESPONSE_ASSERTIONS[op]}`"
        dto = response_schemas.get(op)
        return f"`{dto}`（assertCoreDto）" if dto else "无前端 DTO 断言（直返 response.body，A 需按 Core schema 校验）"

    contract = [
        f"# AAOS 后端接口合同（{canonical_count} 个规范 Core 操作 + 1 个桥附加项 + 26 个未来预留槽）",
        "",
        "本文件由 `src-tauri/src/core_bridge.rs`（逐操作符号求值 `route` 分支，含 `providers.rs`）、"
        "`packages/contracts/v1/core-command.schema.json`、`crates/` Axum 路由与 `frontend/src/api/core.ts` "
        "派生。前端不得凭同组其他命令猜测 method/path。以下每行 method/path 均已在 Rust 路由核验。",
        "",
        "## 1. 调用与信封",
        "",
        "- 前端代码入口：`import { coreCommand } from \"./api/core\"` → "
        "`coreCommand<T>(operation, payload = {})`。该导出函数内部调用同模块未导出的 `executeCoreCommand`，"
        "再执行 `window.__TAURI__.core.invoke(\"core_command\", { request: { operation, payload } })`。",
        f"- 前端响应断言覆盖：{canonical_count} 个规范操作中 **{sum(1 for op, rec in routes.items() if rec['in_core_operation_schema'] and (op in response_schemas or op in SPECIAL_RESPONSE_ASSERTIONS))}** 个在 `core.ts` 有 DTO/专用回读断言；"
        f"其余 **{sum(1 for op, rec in routes.items() if rec['in_core_operation_schema'] and not (op in response_schemas or op in SPECIAL_RESPONSE_ASSERTIONS))}** 个由 `core.ts` 直返 `response.body`（无前端 DTO 断言），A 消费这些命令时必须按 Core schema/类型自行防御式读取（清单见接线交付 JSON `canonical_operations_without_frontend_response_assertion`）。",
        "- `payload` 必须是 JSON object（否则桥拒绝 `CORE_COMMAND_PAYLOAD_OBJECT_REQUIRED`）。"
        "顶层放路径/查询参数；当桥要求 `body()` 时须携带唯一或要求的 `\"body\"` 对象键。"
        "部分命令严格要求 `payload` 只有 `{\"body\": ...}` 一个键（下表「仅 body」列标 `是`），"
        "多放顶层字段会在桥层被 `CORE_*_PAYLOAD_INVALID` 拒绝。",
        "- 对象身份：原件以 `(source_id, source_revision)` 与逐字节 SHA-256 固定；"
        "派生对象以 `(document_id, version, content_sha256)` 固定；锚点保存页/段/字幕时间/单元格坐标；"
        "「我的资源」以 `PersonalResourcePin{kind,id,revision}`（`revision = \"<version>:<content_sha256>\"`）"
        "与 `workspace_id + restore_epoch` 绑定。",
        "- 错误与拒绝：`core_command` Tauri 层字符串拒绝（如 `CORE_COMMAND_BODY_REQUIRED`、"
        "`CORE_*_PAYLOAD_INVALID`、`CORE_COMMAND_BODY_TOO_LARGE`）被 `core.ts` 捕获并映射为 "
        "`ApiError(502, ..., \"unavailable\")`（除模型预览与公开检索前缀特例映射 422 `\"incompatible\"`）；"
        "Core HTTP 非 2xx 返回 `Reply{status, body}`，一般映射 `401/403 → code=\"unauthorized\"`、其余 `\"unavailable\"`，"
        "409 提示版本冲突，`job_execute` 409 满足 `jobAdmissionRefusal` 时附带 `jobAdmission` 回执。详见接线说明第 5 节。",
        "- 预算：下表「超时s / 请求B / 响应B」来自 `core_bridge.rs` 的 `transport_timeout`、`request_byte_limit`、"
        "`response_byte_limit`（作用在内部 JSON body 序列化字节上）。",
        "",
        f"## 2. {canonical_count} 个规范可用操作（逐一 method + path 核验）",
        "",
        "| 操作 | 方法 | 路径模板 | 顶层 payload 键（粗体=必填 body） | 仅 body | 响应校验 / DTO | 超时s | 请求B | 响应B |",
        "| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: |",
    ]
    for op, rec in sorted(routes.items()):
        if not rec["in_core_operation_schema"]:
            continue
        keys_disp = []
        for k in rec["top_level_keys"]:
            keys_disp.append(f"**{k}**" if k == "body" and rec["body_required"] else k)
        key_str = ", ".join(f"`{k}`" if not k.startswith("**") else k for k in keys_disp)
        # cleaner formatting without nested backtick issues:
        key_parts = []
        for k in rec["top_level_keys"]:
            key_parts.append(f"**`{k}`**" if k == "body" and rec["body_required"] else f"`{k}`")
        key_str = "、".join(key_parts) if key_parts else "`{}`（空对象）"
        if "accepted_payload_key_sets" in rec:
            key_str = " 或 ".join("、".join(f"`{key}`" for key in keys) if keys else "`{}`（空对象）" for keys in rec["accepted_payload_key_sets"])
        contract.append(
            f"| `{op}` | {rec['method']} | `{rec['path']}` | {key_str} | "
            f"{'是' if rec['body_only_strict'] else '否'} | {response_desc(op)} | "
            f"{rec['transport_timeout_seconds']} | {rec['request_byte_limit']} | {rec['response_byte_limit']} |"
        )
    contract += [
        "",
        "### 2.1 原生专用命令与桥附加项（与 `core_command` 区分）",
        "",
        f"Windows Host `main.rs` 的 Tauri `generate_handler!` 共注册 {len(native_cmd_names)} 个命令（Mac Host 有独立注册与实现，不在此表认定）：`core_command`（承载上表 {canonical_count} 个 `CoreOperation`）"
        f"以及 {len(native_cmd_names) - 1} 个原生专用命令。调用原生专用命令使用 "
        "`invoke(command_name, camelCaseArgs)`（Tauri 默认将 Rust `snake_case` 参数名转为 camelCase），"
        "其返回/错误不走 `coreCommand` 的 `Reply{status, body}` HTTP 信封。",
        "",
        "`workspace_restore_preview` 特殊在：桥枚举与 `route()` 也含它"
        "（`POST /api/v2/workspace/restore/preview`），但它不在 `CoreOperation` schema 内，"
        "`core.ts` 的类型 `CoreOperation` 不含该值。前端应使用现有包装 `frontend/src/api/workspaceRestore.ts` "
        "的专用 `invoke(\"workspace_restore_preview\", { backupId, expectedSha256 })`。",
        "",
        "| 原生专用命令（不含 core_command） | 调用方参数（Rust 命名，不含宿主注入项） | 源码文件 |",
        "| --- | --- | --- |",
    ]
    for name in sorted(n for n in native_cmd_names if n != "core_command"):
        det = native_cmd_details[name]
        sig = ", ".join(det["signature_args"]) or "无调用方参数"
        sfile = det["source_file"]
        contract.append(f"| `{name}` | `{sig}` | `{sfile}` |")
    contract += [
        "",
        "## 3. 26 个未来预留槽（不可调用）",
        "",
        "F01–F26 全部 `PLANNED_NOT_INTEGRATED`（已含于 535 个权威 ID 内，不重复相加）："
        "无自有 Core 操作、无可执行按钮、无已安装/启用/授权状态。"
        "注册、启用、授权、执行、验收五者分离；槽名、容器与拒错条件见"
        "[未来扩展槽合同](AAOS-FUTURE-EXTENSION-SLOTS.md)。",
        "",
        "## 4. 边界与未夸大项",
        "",
        f"- {canonical_count} 个规范操作 + 原生专用命令为接口级可用；535 个权威登记的 `leaf_runtime_qualified` 全为 `false`（0 叶级验收通过）。",
        "- Windows 内测包已验证安装、重启、同版覆盖、卸载保留与重装读回。禁用拒绝、启用不自动执行和同一请求显式重试已验证。模型提炼、纠错与独立复测未在这段实装流程中执行。",
        "- 27B 模型纠错真实通过率、真实外部软件互通全 PASS 不在本接口合同内宣称。",
        "- Pillow 13.0.0 的 `pip-audit` 失败保留。仅限可信材料、隔离内测。公开发布安全门未通过。",
    ]
    contract_text = "\n".join(contract) + "\n"

    # Handoff JSON
    fixtures, curated_examples = build_fixtures_and_examples(routes, input_dtos, defs)

    ops_json: dict[str, dict] = {}
    for op in sorted(routes):
        rec = routes[op]
        dto = response_schemas.get(op)
        ops_json[op] = {
            "in_core_operation_schema": rec["in_core_operation_schema"],
            "method": rec["method"],
            "path": rec["path"],
            "matched_rust_routes": rec["matched_rust_routes"],
            "top_level_keys": rec["top_level_keys"],
            "non_body_top_keys": rec["non_body_top_keys"],
            "path_params": rec["path_params"],
            "body_required": rec["body_required"],
            "body_only_strict": rec["body_only_strict"],
            "input_dto_precheck": input_dtos.get(op),
            "response_dto": dto,
            "response_dto_in_core_document_schema": bool(dto and dto in defs),
            "special_response_assertion": SPECIAL_RESPONSE_ASSERTIONS.get(op),
            "response_validated_on_frontend": bool(dto or op in SPECIAL_RESPONSE_ASSERTIONS),
            "transport_timeout_seconds": rec["transport_timeout_seconds"],
            "request_byte_limit": rec["request_byte_limit"],
            "response_byte_limit": rec["response_byte_limit"],
            "provider_family": rec["provider_family"],
            "call_example": curated_examples.get(op) or generic_shape_example(op, rec),
        }
        if "accepted_payload_key_sets" in rec:
            ops_json[op]["accepted_payload_key_sets"] = rec["accepted_payload_key_sets"]

    pages_json = []
    for p in pages_meta:
        pid = p["page_id"]
        cap_rows = [r for r in rows_out if r["landing_page"] == f"P{pid}"]
        summaries = resources["shared_record_summaries"].get(pid, {})
        shared = resources["shared_original_directory"].get(pid, {})
        files = {path for r in cap_rows for path in r["host_evidence_files"].split(";")}
        files.update(summaries.get("files", []))
        for reader in resources["learning_documents"].values():
            if reader["page"] == pid:
                files.update(reader["files"])
        pages_json.append({
            **p,
            "is_primary_nav_target": pid in {n["page_id"] for n in primary_nav},
            "primary_nav_label": next(
                (n["label"] for n in primary_nav if pid in n["page_ids"]), None
            ),
            "landing_capability_count": len(cap_rows),
            "host_evidence_files": resources["primary_consumer"]["files"] if pid == "23" else sorted(files),
            "landing_backend_state_counts": dict(Counter(r["backend_state"] for r in cap_rows)),
            "page_wired_core_operations": sorted(page_wired[pid]),
            "page_wired_operation_count": len(page_wired[pid]),
            "shared_context_operations": sorted(set(shared.get("operations", [])) | set(summaries.get("operations", []))),
            "note": "页级命令覆盖仅表示页面挂载的 Core 命令已接线路由，不等于落点能力叶级合格；P23 在 placement CSV 中 landing_page 计数为 0，实际前端页面 ID 为 '23'。",
        })
    # Check placement P16 personal_resources context rows count for explicit note.
    p16_pr_count = sum(
        1 for r in placements if r["landing_page"] == "P16" and "personal_resources" in r["page_core_commands"]
    )

    assert p16_pr_count == 0, "P16 cannot own resource-index commands"
    cap_mapping_json = []
    for r in rows_out:
        lp = r["landing_page"]
        pid = lp[1:] if lp.startswith("P") and lp[1:].isdigit() else None
        ov_row = overlay_by_id.get(r["id"]) if r["source"] == "兼容方向" else None
        cap_mapping_json.append({
            "id": r["id"],
            "label": r["label"],
            "source": r["source"],
            "backend_state": r["backend_state"],
            "a_wiring_class": a_wiring_bucket(r["backend_state"]),
            "registered_page": r["registered_page"],
            "landing_page": lp,
            "frontend_page_id": pid,
            "business_library": r["storage_business_library"],
            "business_contract": {key: r[key] for key in POSITION_FIELDS},
            "historical_evidence": {
                "status": r["historical_status"], "scope": r["historical_scope"],
                "runs": r["historical_runs"].split(";") if r["historical_runs"] else [],
            },
            "family_id": r["family_id"] or None,
            "family_state": r["family_state"] or None,
            "ui_registration_state": r["ui_registration_state"],
            "leaf_runtime_qualified": False,
            "landing_page_wired_commands": r["wired_core_commands"].split(";") if r["wired_core_commands"] else [],
            **({"panel_binding": panel_bindings[r["id"]]} if r["id"] in panel_bindings else {}),
            "commands_are_capability_qualified": False,
            "page_interface_ready": a_wiring_bucket(r["backend_state"]) == BUCKET_READY,
            "callable_as_capability": False,
            "interop_evidence": (
                {
                    "baseline_status": ov_row["baseline_status"],
                    "current_evidence_level": ov_row["current_evidence_level"],
                    "evidence_boundary": ov_row["evidence_boundary"],
                }
                if ov_row
                else None
            ),
        })

    native_dedicated = []
    for name in sorted(n for n in native_cmd_names if n != "core_command"):
        det = native_cmd_details[name]
        rust_args = det["rust_arg_names"]
        camel_args = [
            re.sub(r"_(.)", lambda m: m.group(1).upper(), a) for a in rust_args
        ]
        native_dedicated.append({
            "command": name,
            "invoke_args_camel_case": camel_args,
            "signature_args": det["signature_args"],
            "source_file": det["source_file"],
            "note": (
                "Windows Host 注册实现；已有专用前端包装，优先复用；不经 coreCommand 的 Reply HTTP 信封。Mac Host 独立认定。"
            ),
        })

    handoff = {
        "schema": "archeaxis.backend-a-wiring-handoff/v1",
        "generated_by": "scripts/maintenance/generate_backend_reconciliation.py",
        "source_binding": {
            "note": "本文件为确定性生成物，不含生成时间戳；精确源码身份以合流提交 SHA/tree 绑定。",
            "inputs": [
                "src-tauri/src/core_bridge.rs",
                "src-tauri/src/core_bridge/providers.rs",
                *sorted({info["source_file"] for info in native_cmd_details.values()}),
                "packages/contracts/v1/core-command.schema.json",
                "packages/contracts/v1/core-document.schema.json",
                "packages/contracts/v2/model-configuration.schema.json",
                "config/capability-map.v1.json",
                "services/python-workers/routes.json",
                "docs/current/AAOS-CAPABILITY-INTERFACE-MAP.csv",
                "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.csv",
                "docs/current/AAOS-INTEROP-STATUS-20261227.csv",
                *resources["index_sources"],
                *sorted({path for chain in [resources["primary_consumer"], *resources["shared_original_directory"].values(),
                                             *resources["shared_record_summaries"].values(), *resources["learning_documents"].values()]
                         for path in chain["files"]}),
                "frontend/src/api/core.ts",
                "frontend/src/components/ModelConfigurationPanel.tsx",
                "frontend/src/components/ModelConnectionProbe.tsx",
                "frontend/src/presentation/uiPages.ts",
                "frontend/src/components/FusionWorkspaceRail.tsx",
                "frontend/src/components/ProjectHandoffReader.tsx",
                "docs/current/AAOS-UI-AUTHORITY.json",
            ],
        },
        "bridge_contract": {
            "frontend_module": "frontend/src/api/core.ts",
            "exported_symbol": "coreCommand",
            "internal_function_symbol": "executeCoreCommand",
            "symbol_relationship": "coreCommand(operation, payload) 包装 beginDiagnosticObservation/recordDiagnosticFailure 后调用同模块未导出的 executeCoreCommand(operation, payload)；A 任务书中 executeCoreCommand(operation, payload) 即指此通道，代码中调用 coreCommand 或现有 API 模块包装。",
            "tauri_invoke": "window.__TAURI__.core.invoke(\"core_command\", { request: { operation, payload } })",
            "payload_rule": "payload 必须为 JSON object。路径/查询参数放顶层；body_required=true 时须提供对象键 'body'；body_only_strict=true 时 payload 只能含 'body' 一个键（额外键触发 CORE_*_PAYLOAD_INVALID）。",
            "forbidden_patterns": [
                "绕过 coreCommand 直接 fetch URL 或读写 SQLite/CAS",
                "把落点页 page_core_commands 当作未实现/互通/未来槽能力的已接通证据",
                "对 body_only_strict=true 的命令在 body 旁附加顶层字段",
                "对 leaf_runtime_qualified=false 的能力宣称叶级已验收",
            ],
            "existing_typed_wrappers_preferred": {
                "我的资源(P23, page '23')": "frontend/src/api/personalResources.ts 的 readResourceScope/queryResources/previewResource/organizeResource（内部即调 coreCommand）",
                "工作区身份与恢复代次": "readResourceScope() 或 coreCommand('ui_state_read') → 取 workspace_id/restore_epoch",
                "备份恢复预览": "frontend/src/api/workspaceRestore.ts（专用 invoke('workspace_restore_preview')）",
                "UI 宿主命令": "frontend/src/api/uiHost.ts（invoke('ui_host_command')，非 Core 数据面）",
            },
        },
        "counts": {
            "canonical_core_operations": canonical_count,
            "bridge_enum_operations": len(routes),
            "bridge_extra_outside_core_schema": ["workspace_restore_preview"],
            "tauri_registered_commands_total": len(native_cmd_names),
            "tauri_native_dedicated_commands_excluding_core_command": len(native_cmd_names) - 1,
            "capability_families_total": fam_total,
            "capability_families_by_state": dict(sorted(fam_counts.items())),
            "authoritative_unique_ids": 535,
            "future_slots_included_in_535_not_added": 26,
            "future_slots_external_addition_allowed": False,
            "leaf_runtime_qualified_false_count": leaf_false,
            "backend_state_counts_mutually_exclusive": dict(expected_states),
            "a_wiring_bucket_counts_mutually_exclusive": {b: bucket_counts[b] for b in bucket_order},
            "interop_baseline_104_partial_81_not_executed": dict(interop_baseline),
            "interop_overlay_20261227_levels": dict(sorted(interop_overlay_counts.items())),
            "landing_P16_rows_with_personal_resources_page_commands": p16_pr_count,
            "placement_rows_with_landing_P23": sum(1 for r in placements if r["landing_page"] == "P23"),
            "operations_with_frontend_response_assertion": sum(
                1 for v in ops_json.values() if v["in_core_operation_schema"] and v["response_validated_on_frontend"]
            ),
            "canonical_operations_without_frontend_response_assertion": [
                op for op in sorted(ops_json)
                if ops_json[op]["in_core_operation_schema"] and not ops_json[op]["response_validated_on_frontend"]
            ],
        },
        "primary_navigation_seven_entries": primary_nav,
        "independent_tool_entries": fixed_tools,
        "ui_constraints_for_a": {
            "note": "合流后按 SUP-054 执行，按 SUP-053 核对正式组件的业务、布局和交互。A/B 标识仅保留历史字段兼容，不再分线执行。",
            "themes": ["薄边毛玻璃（默认白）", "扁平卡片（共享结构）"],
            "primary_nav_rule": "七项左栏纵列（SUP-055 候选）。协作打开全局交接面板，设置独立且展开态同排右侧折叠。",
            "viewports": {
                "primary_acceptance": ["1280x800", "1920x1080"],
                "secondary_recheck": [],
                "cancelled": ["960 窄窗验收已取消"],
                "mobile": "由桌面反推并移除桌面不可用项（移动端不可冒充桌面全能力）",
            },
        },
        "ui_pages_p01_to_p23": pages_json,
        "resource_index_contract": resources,
        "historical_evidence_source": "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.json",
        "operations": ops_json,
        "native_dedicated_tauri_commands": native_dedicated,
        "error_permission_recovery_cancel_contract": {
            "api_error_mapping_in_core_ts": [
                {"condition": "前端 payload 预校验失败（personal_resources/mobile/teaching/reading_place/model_configuration_probe(_cancel)/semantic_search）", "api_error": "ApiError(422, ..., code='incompatible')"},
                {"condition": "无 window.__TAURI__.core.invoke", "api_error": "ApiError(0, '请在本地桌面应用打开此内容。', 'offline')"},
                {"condition": "Tauri core_command reject 字符串（CORE_COMMAND_BODY_REQUIRED 等桥预检错误）", "api_error": "ApiError(502, ..., 'unavailable')；特例 model_provider_* 指定码、public_research_ 前缀为 422 'incompatible'"},
                {"condition": "Core HTTP 401/403（非特例 schema）", "api_error": "ApiError(status, ..., 'unauthorized')"},
                {"condition": "Core HTTP 409（一般）", "api_error": "ApiError(409, '版本已变化，请保留当前草稿并重新读取。', 'unavailable')"},
                {"condition": "Core HTTP 404", "api_error": "ApiError(404, ...) ；document_get code=AAK-DOC-002 抛 MissingDocument；learning_provider_activity_get reason=practice_object_not_found 抛 MissingCourseActivity"},
                {"condition": "Core HTTP 429 / >=500", "api_error": "ApiError(status, ..., 'unavailable')"},
                {"condition": "响应 DTO 断言失败（或返回非整数 status）", "api_error": "ApiError(502, ..., 'incompatible')（不把结构错误吞成空成功）"},
            ],
            "p23_personal_resources_verified_semantics": {
                "source_test": "crates/archeaxis-api/tests/personal_resources.rs",
                "verified_cases": {
                    "401": "缺失 launch token（Actor::Missing）对 query/preview/organize 均 401",
                    "403": "机器角色 token（Actor::Machine）对三个 personal_resources 路由均 403（人类会话操作）",
                    "405": "错误 HTTP 方法 405（桥层固定 POST，前端经 coreCommand 不会触发）",
                    "413": "请求体超过 65,536 B（64 KiB）返回 413；桥层超 request_byte_limit 返回 CORE_COMMAND_BODY_TOO_LARGE",
                    "422": "body 内多未知键 unexpected 返回 422（前端预检同样在发送前以 422 'incompatible' 拦截）",
                    "409": "restore_epoch 陈旧或与当前不符 → 409；expected_revision 与当前组织版本不符 → 409；restore 后旧 scope 全部 409",
                    "404_vs_historical_pin": "preview 的 pin.revision 不存在 → 404；历史 pin 真实存在时返回 200 且 item.current=false、item.detail 为历史正文（不会静默替换成新版本）",
                    "preview_no_side_effect": "preview 不写 viewed_at；只有 organize action='viewed' 才记录阅读时间",
                    "receipt_revision": "organize 成功后 receipt.revision == 原 expected_revision + 1",
                },
            },
            "job_admission_refusal": {
                "operation": "job_execute",
                "http_status": 409,
                "required_fields": {
                    "schema": "archeaxis.job-admission-refusal/v1",
                    "code": "AAK-CAP-001",
                    "admission_state": "NOT_ADMITTED",
                    "request_consumed": False,
                    "active_execution": False,
                    "enabled": False,
                    "same_request_retry_allowed": True,
                    "budget": "{deadline_ms, split, words}",
                    "job_id_and_request_id": "必须与请求 payload 匹配",
                },
                "ui_and_retry_rule": "能力禁用未受理：不创建活动执行、不消费请求；诊断回执经 RawReceiptButton（data-diagnostic-label='未受理请求与能力记录'）查看；重启后按 request_id/job_id/deadline_ms 恢复『上次处理请求详情』；启用后仅由用户显式重试同一 request_id，严禁自动执行或伪造已运行。",
            },
            "recovery_and_epoch_rules": {
                "restore_epoch": "工作区备份恢复/恢复围栏后 restore_epoch 改变；所有绑定旧 scope 的读/写返回 409，A 必须重新调用 ui_state_read 获取新 scope 并提示用户刷新，不得自动改写后重放。",
                "expected_revision": "文档正文 document_draft 与资源整理 personal_resources_organize 均按预期修订做乐观并发；409 时保留草稿、提示重新读取，不覆盖服务端新版本。",
            },
            "cancel_and_retry_operations": {
                "job_execution_cancel": "取消执行中任务；保留原任务/执行记录",
                "conversation_cancel": "取消会话生成请求；绑定 request_id",
                "material_question_cancel": "取消材料提问异步任务；保留受理回执",
                "public_research_cancel": "取消公开检索任务；保留检索日志（public_research_list）",
                "learning_provider_attempt_cancel": "取消学习活动作答 attempt",
                "learning_deeptutor_question_turn_cancel": "DeepTutor 出题取消；409 prior_execution=UNVERIFIED 时返回 deeptutorReason（不自动重生成）",
                "ui_state_cancel_machine": "取消本机任务（须 body 对象，仅 body 键）",
                "model_configuration_probe_cancel": "取消同一 request_id 的模型连接检测；仅 body 对象；取消回执与实际第三方服务停止/模型能力资格分开。",
                "retry_rule": "除能力未受理回执允许 same_request_retry_allowed 的同 request_id 显式重试外，超时/UNVERIFIED 状态一律先查询状态与回执（job_execution_status / material_question_status / conversation_status / learning_deeptutor_question_turn_status），不得盲目重发产生重复执行。",
            },
            "openmaic_and_deeptutor_adapters": {
                "openmaic_operations": sorted(op for op in ops_json if ops_json[op]["provider_family"] == "openmaic"),
                "deeptutor_operations": sorted(op for op in ops_json if ops_json[op]["provider_family"] == "deeptutor"),
                "transport": "两类均为桥内 providers::route 分派的真实 HTTP POST（路径见 operations 表），body 严格为唯一键；OpenMAIC 有 409 MATERIAL_REVIEW_REQUIRED、model_selection 缺失、slide_reply QUARANTINED 等专用 openMaicReason 映射；DeepTutor 有 409 question_turn_capability_disabled / UNVERIFIED 与 503 practice import 拒绝等专用映射。它们是本仓适配器合同，不等于上游全部功能已融合验收。",
            },
        },
        "capability_mapping": cap_mapping_json,
        "future_slots": {
            "ids": future_ids,
            "count": 26,
            "included_in_535": True,
            "status": "PLANNED_NOT_INTEGRATED",
            "call_rule": "无 Core 命令可调用。前端不得绑定页面级 wired_core_commands 冒充未来能力，不得显示可执行/已安装/已授权状态。",
        },
        "fixtures": fixtures,
        "curated_call_examples": curated_examples,
    }

    # Handoff markdown for A (readable companion to JSON)
    hmd = [
        "# AAOS 合流后的前后端接口接线说明（正式冻结合同 v1）",
        "",
        "执行范围和阶段顺序按 [SUP-054](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-final-integration-20261230)，"
        "界面业务沿用 [SUP-053](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-ui-placement-20261229)。"
        "文件名及字段中的 A/B 仅为兼容历史记录，原分线任务和授权已作废。",
        "",
        "配套机器可读文件：[AAOS-BACKEND-A-WIRING-HANDOFF.json](AAOS-BACKEND-A-WIRING-HANDOFF.json)；"
        f"完整 {canonical_count} 操作逐行表见 [后端接口合同](AAOS-BACKEND-INTERFACE-CONTRACT.md)。"
        "本交付只冻结后端接口、状态与错误合同，**不代表视觉验收通过**。",
        "",
        "## 1. 调用入口与符号核对（重要）",
        "",
        "- 历史任务 A 中的统一入口 `executeCoreCommand(operation, payload)`，在当前 `frontend/src/api/core.ts` 中"
        "对应的真实导出函数名为 **`coreCommand<T>(operation, payload = {})`**（`core.ts:145`）。"
        "`executeCoreCommand`（`core.ts:154`）是**同模块未导出**的内部函数，`coreCommand` 在其外层只做诊断观察记录后转调它。",
        "- 前端可用 `import { coreCommand } from \"../api/core\"`（相对路径按所在目录调整），"
        "或优先使用现有封装模块：`personalResources.ts`（P23）、`uiHost.ts`（宿主）、`workspaceRestore.ts`（恢复预览）。",
        "- 底层调用为 `invoke(\"core_command\", { request: { operation, payload } })`；返回 `Reply{status, body}`，"
        "非 2xx 或桥字符串拒绝由 `core.ts` 统一转成 `ApiError`（见第 5 节），调用方用 `try/catch` 捕获 `ApiError`，"
        "不要把 reject 当普通业务返回值渲染成成功。",
        "",
        "## 2. 数量与登记口径（逐项核实，不重复相加）",
        "",
        f"- 能力族：**{fam_total} 族** = **{fam_dist_short}**（旧报告误写 8/5/5，已改为从 `config/capability-map.v1.json` 自动计算）。",
        "- 权威登记 **535 个唯一 ID**，互斥状态合计：`235 + 185 + 69 + 26 + 20 = 535`。"
        "**26 个未来槽 F01–F26 就在 535 内，不能再加一次得到 561。**",
        "- `leaf_runtime_qualified`：**535/535 全为 `false`**。接口已接通 ≠ 叶级运行合格。",
        f"- {canonical_count} 个规范 `CoreOperation` + 1 个桥附加项（`workspace_restore_preview`）= {len(routes)} 个桥变体，"
        f"每个的 `method`/`path` 均逐一从桥 Rust 源码求值并与 `crates/` Axum 路由核对（{canonical_count}/{canonical_count} 命中）。",
        f"- Tauri `generate_handler!` 共 {len(native_cmd_names)} 个原生命令：`core_command` + {len(native_cmd_names) - 1} 个专用命令。",
        "",
        "## 3. 535 项三桶映射与 26 未来槽",
        "",
        "| 接线分类 | 数量 | 包含的真实 `backend_state` | 前端接线要求 |",
        "| --- | ---: | --- | --- |",
        f"| 1. 真实后端已接通（接口就绪，叶级未核） | {bucket_counts[BUCKET_READY]} | {WIRE_READY} | 按具体面板和对象核对操作与授权，不把页面背景命令绑定给叶项。逐条见 JSON `capability_mapping` |",
        f"| 2. 需接线（历史互通方向） | {bucket_counts[BUCKET_WIRE]} | {INTEROP_STATE} | 37 平台×5 方向登记：基线 104 PARTIAL / 81 NOT_EXECUTED；overlay 3 `CURRENT_REAL_CORE_ROUNDTRIP`（受限非 PASS）/ 101 `PARTIAL_HISTORICAL` / 81 `NOT_EXECUTED`。只读目录未分配执行命令，不能当互通能力已实现 |",
        f"| 3. 仅预留 | {bucket_counts[BUCKET_RESERVED]} | 69 族未实现 + 26 未来槽 + 20 调研登记 | 显示真实未接入/预留/研究状态，不伪造可执行按钮，不绑定页面级命令冒充该能力 |",
        "",
        settings_note,
        "",
        "### P23「我的资源」与 535 `landing_page` 的关系",
        "",
        "- P23（`my-assets`）聚合资料库、学习库、研究库和 AI库的本地索引，保留原件、派生和版本归属，不增加第五种业务存储。",
        f"- {resources['ownership_rule']} 研究库索引下的纯关系图谱和表达画布可打开学习库 P04、P21 的固定文档，"
        "导入画布可打开资料库 P03 的固定文档。核对记录沿引用回看 P03 原文，转换画布投影只到 P21 页面。"
        "按 pin 类型、类别和页面区分，详见 `resource_index_contract.cross_library_objects`。",
        "- `FusionWorkspaceRail` 在六个 `UI_DAILY_ENTRY_POINTS` 之后挂载协作工具 `ProjectHandoffReader`"
        "（`GLOBAL-COLLAB`，仅本机固定引用预览）。设置 P19 和子页沿用独立分组 `independent_tool_entries`。",
        "- P23 由 `PersonalAssetsSpace → useResourceDirectory → personalResources` 调用 "
        "`ui_state_read` 与 `personal_resources_query / preview / organize`。"
        "按工作区和恢复代次分页，预览或返回原业务时固定类型、ID 和版本。集合只存引用。",
        f"- P23 没有新增 ID。P16 被分配资源索引命令的条目为 **{p16_pr_count}**。"
        "P02、P16 和 P22 资料处理任务的 `useOriginalDirectory` 只借用范围读取和查询，单列在 `shared_context_operations`。"
        "完整调用链、版本、权限和失败处理见 JSON `resource_index_contract`。",
        "- 从 P23 返回原业务后，P05 实验、P06 练习和 P13 授权的 `FixedRecordSummary` 只借用 "
        "`personal_resources_preview` 核对固定记录。摘要不会重新计算、显示答案或授予权限。",
        "- `LearningDocumentDialog` 在 P06 用 `learning_deeptutor_question_view` 读取题面，"
        "用 `document_version` 核对实践准备、课件和材料。P07 读取固定提纲并核对章节摘要，"
        "`document_get` 仅核对当前版本。离线回放不证明本地生成或执行授权。核对失败不替换版本。",
        "",
        "### P01–P23 页级命令覆盖摘要（页级覆盖 ≠ 叶级能力合格）",
        "",
        "| 前端页 ID | 页面名称（`uiPages.ts`） | 归属一级入口 | placement 落点行数 | 页级已接线路由命令数 |",
        "| --- | --- | --- | ---: | ---: |",
    ]
    for p in pages_json:
        hmd.append(
            f"| `{p['page_id']}` | {p['label']} | {p['primary_nav_label'] or '子页/非一级'} | "
            f"{p['landing_capability_count']} | {p['page_wired_operation_count']} |"
        )
    hmd += [
        "",
        "26 个未来槽 ID：`" + "`, `".join(future_ids) + "`，全部 `PLANNED_NOT_INTEGRATED`，不可调用。",
        "",
        "## 4. payload / body 规则与调用样例",
        "",
        "- `payload` 一律为 JSON object。路径参数如 `document_id`、`source_id` 放**顶层**（如 "
        "`coreCommand('document_get', { document_id })`）；`body_required=true` 的操作把业务体放在 `payload.body`；"
        "`body_only_strict=true` 的操作 `payload` **只能**有 `body` 一个键。",
        f"- 下表只列核心工作流；全部 {canonical_count} 个操作的精确 `method`、`path`（含 `{{param}}` 模板）、`top_level_keys`、"
        "`body_only_strict`、`timeout`、请求/响应字节上限与 `call_example` 均在 JSON `operations` 中。",
        "",
        "| 操作 | HTTP（Core 侧） | 合法调用 payload |",
        "| --- | --- | --- |",
    ]
    for key in (
        "ui_state_read", "personal_resources_query", "personal_resources_preview",
        "personal_resources_organize", "documents_list", "document_get", "document_create",
        "semantic_search", "job_execute", "model_provider_resolve",
        "model_configuration_probe", "model_configuration_probe_cancel",
    ):
        ex = curated_examples[key]
        op_rec = ops_json[key]
        hmd.append(
            f"| `{key}` | `{op_rec['method']} {op_rec['path']}` | `{json.dumps(ex['payload'], ensure_ascii=False)}` |"
        )
    hmd += [
        "",
        "模型连接检测示例仅验证 v2 model-configuration schema，不执行模型。真实 P19 的 ModelConnectionProbe 由保存配置及当前权限约束，取消只绑定同 request_id；外部凭据、推理、费用或生产资格不由登记推定。",
        "",
        "P23 推荐直接用现有 `personalResources.ts` 包装函数：`readResourceScope()`（内部 `coreCommand('ui_state_read')`）"
        "取 `{workspace_id, restore_epoch}`，再调 `queryResources` / `previewResource` / `organizeResource`。"
        "这些包装已内置 DTO 校验与 `sameScope`/版本一致性检查。",
        "",
        "### 固定版本夹具与合法响应",
        "",
        f"JSON `fixtures` 提供固定 `{fixtures['scope']}`、历史 pin（`1:<sha>`）与当前 pin（`2:<sha>`），"
        "以及空态 `items=[]`、`total=0`、非空列表、历史 pin 预览（`current=false`）与 organize 回执，"
        "全部经 `core-document.schema.json` Draft 2020-12 `jsonschema` 校验通过（并在回归测试中强制复验）。",
        "",
        "## 5. 空态、错误、权限、恢复代次、取消与重试",
        "",
        "- **空态**：`personal_resources_query` 空结果为 `total=0, items=[], next_cursor=null`（附 `collections/views/facets`），"
        "`documents_list` 空结果为 `{documents: [], next_cursor: null, snapshot_count: 0}`。前端应渲染真实空态，不报错或伪造示例卡。",
        "- **权限**：P23 三命令要求人类 launch token：缺失 401、机器角色 403（已在 `personal_resources.rs` 测试断言）；"
        "普通资料/笔记保存不要求联网或人工事实审批；AI 上下文包/采纳/外发需显式授权、版本绑定、可撤回。",
        "- **错误码映射**：`ApiError.status` 保留 Core HTTP 状态；`code` 为 `'offline'`（无 Tauri，status 0）、"
        "`'incompatible'`（422 前端预检失败、502 DTO 回读失败等）、`'unauthorized'`（401/403）或 `'unavailable'`（其余含 409/500）。"
        "`document_get` 404 `AAK-DOC-002` 抛 `MissingDocument`（A 可用 `instanceof MissingDocument` 判断缺失对象）。",
        "- **能力禁用未受理（P15/P22 链）**：`job_execute` 在能力禁用且请求未受理时返回 409 "
        "`archeaxis.job-admission-refusal/v1`（`code='AAK-CAP-001'`, `admission_state='NOT_ADMITTED'`，"
        "`request_consumed/active_execution/enabled=false`，`same_request_retry_allowed=true`），"
        "`core.ts` 抛出携带 `jobAdmission` 的 `ApiError(409, ..., 'unavailable')`。"
        "UI 诊断按钮按当前前端真实组件为 `RawReceiptButton`（`data-diagnostic-label='未受理请求与能力记录'` 与恢复后的 "
        "`'上次处理请求详情'`，可见文字为「查看诊断」），不使用已移除的旧 `<details>`。",
        "- **恢复代次与固定版本**：恢复备份后 `restore_epoch` 变化，旧 scope 全部 409 → 重新 `ui_state_read` 刷新 scope；"
        "历史 pin 预览返回 `current=false` 与历史正文，不静默替换新版本。",
        "- **取消与重试**：取消命令见 JSON `cancel_and_retry_operations`；`UNVERIFIED` 或超时不盲目重发，先查状态；"
        "仅 `jobAdmission` 未受理回执允许同 `request_id` 由用户显式重试。",
        "",
        "## 6. OpenMAIC / DeepTutor 等外部组件真实边界",
        "",
        f"- OpenMAIC 适配操作 **{len(handoff['error_permission_recovery_cancel_contract']['openmaic_and_deeptutor_adapters']['openmaic_operations'])}** 个、"
        f"DeepTutor 适配操作 **{len(handoff['error_permission_recovery_cancel_contract']['openmaic_and_deeptutor_adapters']['deeptutor_operations'])}** 个，"
        "经桥 `providers.rs` 映射到真实 Core `/api/v1/courses/openmaic/*` 与 `/api/v1/learning/deeptutor/*` 路由"
        "（Core 内部再按受限 sidecar/worker 调用外部运行时）。桥层 `body` 严格唯一键，超时 30–830s 不等（见 `operations`）。",
        "- 这些是已实现的适配器调用路径与拒绝合同，**不等于**上游产品整包融合、全场景 PASS 或外部应用已启动验收；"
        "WeKnora 等未接入组件保持各自登记状态，不在本合同中冒充已集成。",
        "",
        "## 7. 主题、导航与视口边界",
        "",
        "- 两套主题（薄边毛玻璃 / 扁平卡片）共享同一 DOM/结构语义；默认白偏好，保留显式黑/白/系统选择。",
        f"- 一级导航左栏纵列（{'、'.join(item['label'] for item in primary_nav)}）。设置独立且展开态同排右侧折叠（SUP-055 候选）。",
        "- 桌面仅验 `1280×800` 与 `1920×1080`。移动端继承可用子集。"
        "按 SUP-053 使用 Codex 和 Open Design 辅助复核，接口登记不证明视觉验收。",
        "",
        "## 8. 既有证据与剩余门禁",
        "",
        "1. P15 禁用后 P23 返回标签与恢复沿用 CI `52349534494`。Windows 内测验证了禁用拒绝、重启保留、启用不自动触发、"
        "同一请求显式重试与转换。该段没有实际执行模型提炼、纠错和复测。",
        "2. `personal_resources_*`、文档/锚点、学习、研究 V1/V2/V3、AI 授权撤回等后端路由与测试存在，"
        "但 535 条全部 `leaf_runtime_qualified=false`。验收以具体交互与同版证据为准，不再按原分线安排接线。",
        "3. 历史交接时，后端 Rust `crates/` 改动后的同源码二进制重建受本机沙箱限制（禁止 `reg.exe`），"
        "不能把预编译旧 Core 二进制的回执当作最新源码候选的回执。",
        "4. 旧原生首启失败保留。后续 Windows 内测已验证全新安装、重启、同版覆盖和卸载保留。"
        "Pillow 13.0.0 正式 `pip-audit` 失败保留，限可信材料隔离内测。"
        "实际进度见[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#final-integration-20261230)。",
    ]
    handoff_md_text = "\n".join(hmd) + "\n"

    return {
        CSV_OUT: csv_text,
        MD_OUT: md_text,
        CONTRACT_OUT: contract_text,
        HANDOFF_JSON_OUT: json.dumps(handoff, ensure_ascii=False, indent=2) + "\n",
        HANDOFF_MD_OUT: handoff_md_text,
    }


def main() -> int:
    outputs = build_outputs()
    check = "--check" in sys.argv[1:]
    if check:
        mismatches: list[str] = []
        for path, text in outputs.items():
            expected = text.encode("utf-8")
            actual = path.read_bytes() if path.is_file() else None
            if actual != expected:
                rel = path.relative_to(ROOT).as_posix() if path.is_relative_to(ROOT) else str(path)
                mismatches.append(rel)
        if mismatches:
            print("backend reconciliation check: MISMATCH (not overwritten):", file=sys.stderr)
            for m in mismatches:
                print(f"  - {m}", file=sys.stderr)
            return 1
        print("backend reconciliation check: OK (byte-identical, not overwritten)")
        return 0
    for path, text in outputs.items():
        if path.is_symlink():
            raise ValueError(f"refusing to write through symlink: {path}")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode("utf-8"))
    print("backend reconciliation written:", ", ".join(p.name for p in outputs))
    return 0


if __name__ == "__main__":
    sys.exit(main())
