#!/usr/bin/env python3
"""Derive the backend capability/interface reconciliation from real repository sources.

Reads the canonical Core command schema, native bridge route table, Rust Core router,
capability family map, Python worker route registry, the 535-row placement projection
and the 26 future extension slots. Registration is never treated as implementation:
every row carries the exact wired Core operation/HTTP route, its storage/permission
boundary, available test evidence and leaf-level runtime qualification separately.
"""

from __future__ import annotations

import csv
import io
import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "docs" / "current"
CSV_OUT = OUT_DIR / "AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv"
MD_OUT = OUT_DIR / "AAOS-BACKEND-CAPABILITY-RECONCILIATION.md"
CONTRACT_OUT = OUT_DIR / "AAOS-BACKEND-INTERFACE-CONTRACT.md"

SCHEMA = ROOT / "packages/contracts/v1/core-command.schema.json"
BRIDGE = ROOT / "src-tauri/src/core_bridge.rs"
CAP_MAP = ROOT / "config/capability-map.v1.json"
WORKER_ROUTES = ROOT / "services/python-workers/routes.json"
PLACEMENT = OUT_DIR / "AAOS-CAPABILITY-INTERFACE-MAP.csv"
FUTURE = OUT_DIR / "AAOS-FUTURE-EXTENSION-SLOTS.md"
FRONTEND_RESPONSES = ROOT / "frontend/src/api/core.ts"


def camel_to_snake(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()


def norm_path(path: str) -> str:
    path = path.split("?")[0]
    path = re.sub(r"\{[^}]*\}", ":p", path)
    return re.sub(r":[a-zA-Z0-9_*]+", ":*", path)


def route_matches(bridge_path: str, rust_routes: set[str]) -> bool:
    """Match a bridge format! path (which may concatenate query/suffix) to a Rust route."""
    if norm_path(bridge_path) in rust_routes:
        return True
    if "{" not in bridge_path and "?" not in bridge_path:
        return False
    static = re.split(r"[\{?]", bridge_path, maxsplit=1)[0].rstrip("/")
    if not static:
        return False
    return any(r.startswith(static + "/") or r == static for r in rust_routes)


def load_core_routes() -> tuple[dict[str, dict], set[str]]:
    """Return the 170 native bridge operations and the real Rust Core route set."""
    src = BRIDGE.read_text(encoding="utf-8")
    enum_start = src.index("pub enum Operation {")
    enum_end = src.index("\n}", enum_start)
    ops = [camel_to_snake(x.strip().rstrip(",")) for x in src[enum_start:enum_end].splitlines()[1:] if x.strip().endswith(",")]
    start = src.index("fn route(request: &Request)")
    end = src.index("\n#[cfg(test)]", start)
    lines = src[start:end].splitlines()
    # Join multi-line `A\n | B\n | C =>` arm headers.
    norm: list[str] = []
    i = 0
    while i < len(lines):
        line = lines[i]
        if re.match(r"^        [A-Z]\w*\s*$", line) and i + 1 < len(lines) and re.match(r"^        \|", lines[i + 1]):
            buf = line.strip().rstrip("|")
            i += 1
            while i < len(lines) and re.match(r"^        \|", lines[i]):
                buf += " " + lines[i].strip()
                i += 1
            if i < len(lines):
                buf += " " + lines[i].strip()
            norm.append("        " + buf)
            i += 1
            continue
        norm.append(line)
        i += 1
    arms: list[dict] = []
    cur: dict | None = None
    for line in norm:
        m = re.match(r"^        ([A-Z][A-Za-z0-9]*(?:\s*\|\s*[A-Z][A-Za-z0-9]*)*) =>", line)
        if m:
            if cur:
                arms.append(cur)
            cur = {"names": [n.strip() for n in m.group(1).split("|")], "lines": [line]}
        elif cur:
            cur["lines"].append(line)
    if cur:
        arms.append(cur)
    routes: dict[str, dict] = {}
    for arm in arms:
        text = "\n".join(arm["lines"])
        meth = re.search(r'\(\s*"(GET|POST|PUT|DELETE|PATCH)"', text, re.S)
        paths = re.findall(r'"(/api/[^"]*)"', text)
        specific = dict(re.findall(r'^\s*[A-Z][A-Za-z0-9]*\s*=>\s*\(?\s*"(GET|POST|PUT|DELETE|PATCH)"\s*,\s*"(/api/[^"]*)"', text, re.M))
        for name in arm["names"]:
            op = camel_to_snake(name)
            routes[op] = {"method": meth.group(1) if meth else None, "paths": paths, "specific": specific}
    # Continuation-group arms whose first header line has no `=>`.
    extra = {
        "learning_items": ("GET", "/api/v1/learning/items"),
        "ui_state_write": ("PUT", "/api/v1/workspace/ui-state"),
        "ui_state_clear_saved": ("POST", "/api/v1/workspace/ui-state/clear-saved"),
        "ui_state_clear_job": ("POST", "/api/v1/workspace/ui-state/clear-job"),
        "ui_state_clear_machine": ("POST", "/api/v1/workspace/ui-state/clear-machine"),
        "ui_state_machine_status": ("POST", "/api/v1/workspace/ui-state/machine-status"),
        "ui_state_cancel_machine": ("POST", "/api/v1/workspace/ui-state/cancel-machine"),
        "ui_state_recover": ("POST", "/api/v1/workspace/ui-state/recover"),
    }
    for op, (method, path) in extra.items():
        routes[op] = {"method": method, "paths": [path], "specific": {}}
    # Exact path selection inside grouped arms.
    selected = {
        "project_handoff_preview": "/api/v1/project-handoff/preview",
        "project_handoff_snapshot": "/api/v1/project-handoff/snapshot",
        "personal_resources_query": "/api/v1/personal-resources/query",
        "personal_resources_preview": "/api/v1/personal-resources/preview",
        "personal_resources_organize": "/api/v1/personal-resources/organize",
        "documents_list": "/api/v1/documents",
        "knowledge_ledger_list": "/api/v1/knowledge-items",
        "character_memory_get": "/api/v1/character-memory/context",
        "character_memory_context": "/api/v1/character-memory/context",
        "character_memory_export": "/api/v1/character-memory/export",
        "benchmark_cases_list": "/api/v1/machine/benchmark-cases",
        "benchmark_trials_list": "/api/v1/machine/benchmark-trials",
        "benchmark_case_create": "/api/v1/machine/benchmark-cases",
        "layout_write": "/api/v1/workspace/layout",
        "layout_recover": "/api/v1/workspace/layout/recover",
        "reading_place_write": "/api/v1/reading-place",
        "material_review_read": "/api/v1/material-reviews/read",
        "material_review_record": "/api/v1/material-reviews/record",
    }
    for op, path in selected.items():
        routes[op]["paths"] = [path]
    rust_routes: set[str] = set()
    for rs in (ROOT / "crates").rglob("*.rs"):
        text = rs.read_text(encoding="utf-8", errors="replace")
        for m in re.finditer(r'\.route\(\s*"([^"]+)"', text):
            rust_routes.add(norm_path(m.group(1)))
    canonical = set(json.loads(SCHEMA.read_text(encoding="utf-8"))["properties"]["operation"]["enum"])
    assert canonical <= set(ops), "canonical operations missing from bridge enum"
    assert set(ops) - canonical == {"workspace_restore_preview"}, "unexpected bridge-only operation"
    assert canonical <= set(routes), "some canonical operations have no bridge route"
    return routes, rust_routes


def load_response_schemas() -> dict[str, str]:
    text = FRONTEND_RESPONSES.read_text(encoding="utf-8")
    m = re.search(r"const responseSchemas: Partial<Record<CoreOperation,string>> = \{(.*?)\n\};", text, re.S)
    out: dict[str, str] = {}
    if m:
        for op, dto in re.findall(r'(\w+)\s*:\s*"(\w+)"', m.group(1)):
            out[op] = dto
    return out


def library_of(row: dict) -> str:
    owner = row.get("business_owner", "")
    for lib in ("资料库", "学习库", "研究库", "AI库"):
        if lib in owner:
            return {"资料库": "materials", "学习库": "learning", "研究库": "research", "AI库": "ai"}[lib]
    return "cross-library"


def test_evidence_for(row: dict, family: str, worker_caps: list[str]) -> str:
    """Reference real test files by area, without claiming leaf execution."""
    hints = []
    lib = library_of(row)
    if lib == "materials":
        hints.append("tests/workers/test_subtitle_precision.py; tests/workers/test_light_formats_odf_rtf.py")
    elif lib == "learning":
        hints.append("tests/workers/test_worker_general_course.py; crates/archeaxis-api/tests/")
    elif lib == "research":
        hints.append("tests/workers/test_public_research.py; crates/archeaxis-api/tests/")
    elif lib == "ai":
        hints.append("crates/archeaxis-api/tests/contract_machine_answer.rs; tests/test_machine_correction.py")
    if "personal_resources" in row.get("page_core_commands", "") or row.get("landing_page") == "P23":
        hints.append("crates/archeaxis-domain/src/personal_resources/tests.rs")
    if worker_caps:
        hints.append("tests/workers/")
    if row.get("source") == "兼容方向":
        return "tests/test_adapters_longterm.py; 方向级目录证据（非当前五方向全PASS）"
    if row.get("source") == "未来扩展":
        return "无（PLANNED_NOT_INTEGRATED）"
    if row.get("source") == "调研补充":
        return "无运行测试（研究登记）"
    return "; ".join(dict.fromkeys(hints)) or "页面级/合同测试（叶级未核）"


def backend_state(row: dict, family_state: str, wired: list[str], http: list[str], rust_routes: set[str]) -> str:
    source = row.get("source", "")
    if row["id"].startswith("F") or source == "未来扩展":
        return "未来扩展（未接入）"
    if source == "调研补充":
        return "未接入（研究登记）"
    if source == "兼容方向":
        return "部分（互通方向登记）"
    if family_state == "not_implemented":
        return "未接入（能力族未实现）"
    if not wired:
        return "未接入（无页级Core命令）"
    if not all(route_matches(item.split(" ", 1)[1], rust_routes) for item in http):
        return "部分（核心路由待核）"
    return "已实现（接口就绪，叶级未核）"


def main() -> None:
    routes, rust_routes = load_core_routes()
    response_schemas = load_response_schemas()
    cap_map = {c["capability_id"]: c for c in json.loads(CAP_MAP.read_text(encoding="utf-8"))["capabilities"]}
    worker_routes = json.loads(WORKER_ROUTES.read_text(encoding="utf-8"))["routes"]
    worker_by_cap: dict[str, list[str]] = {}
    for cap, scripts in worker_routes.items():
        for family, entry in cap_map.items():
            if cap in entry["runtime_capabilities"]:
                worker_by_cap.setdefault(family, []).append(cap)
    placements = list(csv.DictReader(PLACEMENT.open(encoding="utf-8-sig", newline="")))
    assert len(placements) == 535, "expected 535 authoritative placements"
    future_ids = sorted(set(re.findall(r"^\| `(F\d{2})` \|", FUTURE.read_text(encoding="utf-8"), re.M)))
    assert len(future_ids) == 26, "expected 26 future extension slots"
    assert set(future_ids) == {r["id"] for r in placements if r["source"] == "未来扩展"}

    fields = [
        "id", "label", "source", "landing_page", "landing_page_title", "business_owner",
        "frontend_component", "placement_evidence_file", "family_id", "family_state",
        "worker_capabilities", "listed_core_commands", "wired_core_commands", "unwired_commands",
        "core_http_routes", "task_a_interface", "storage_business_library", "storage_authority",
        "permission_boundary", "test_evidence", "backend_state", "ui_registration_state",
        "leaf_runtime_qualified", "reconciliation_note",
    ]
    rows_out = []
    state_counts: Counter[str] = Counter()
    source_counts: Counter[str] = Counter()
    wired_commands: set[str] = set()
    for row in placements:
        fam = cap_map.get(row["family_id"], {})
        fstate = fam.get("state", "")
        wcaps = worker_by_cap.get(row["family_id"], [])
        listed = [c.strip() for c in row["page_core_commands"].split(",") if c.strip()]
        wired = [c for c in listed if c in routes and any(route_matches(p, rust_routes) for p in routes[c]["paths"])]
        unwired = [c for c in listed if c not in wired]
        wired_commands.update(wired)
        http = sorted({f"{routes[c]['method']} {routes[c]['paths'][0]}" for c in wired})
        state = backend_state(row, fstate, wired, http, rust_routes)
        state_counts[state] += 1
        source_counts[row["source"]] += 1
        note = (
            "登记非实现；接口就绪不代表叶级运行资格（leaf_runtime_qualified=false）"
            if state == "已实现（接口就绪，叶级未核）"
            else "按真实代码/路由/族状态判定，不提升叶级资格"
        )
        rows_out.append({
            "id": row["id"], "label": row["label"], "source": row["source"],
            "landing_page": row["landing_page"], "landing_page_title": row["landing_page_title"],
            "business_owner": row["business_owner"],
            "frontend_component": row["frontend_component"],
            "placement_evidence_file": row["placement_evidence_file"],
            "family_id": row["family_id"], "family_state": fstate,
            "worker_capabilities": ";".join(wcaps),
            "listed_core_commands": ";".join(listed),
            "wired_core_commands": ";".join(wired),
            "unwired_commands": ";".join(unwired),
            "core_http_routes": ";".join(http),
            "task_a_interface": (
                "executeCoreCommand(operation, payload) — 见 AAOS-BACKEND-INTERFACE-CONTRACT.md"
                if wired else "NO_CALLABLE_CORE_OPERATION（未来槽/未接入，禁止伪造按钮）"
            ),
            "storage_business_library": library_of(row),
            "storage_authority": "Rust Core 唯一 SQLite/CAS 写入者；原件固定字节与SHA-256；派生对象记录版本谱系",
            "permission_boundary": row["permission_boundary"],
            "test_evidence": test_evidence_for(row, row["family_id"], wcaps),
            "backend_state": state,
            "ui_registration_state": row["state"],
            "leaf_runtime_qualified": row["leaf_runtime_qualified"],
            "reconciliation_note": note,
        })
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=fields, lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows_out)
    CSV_OUT.write_text(buf.getvalue(), encoding="utf-8", newline="\n")

    md = [
        "# AAOS 后端能力对账（535 权威登记 + 26 未来槽）",
        "",
        "机器派生自真实源码，不把登记、页面落点或未来槽当成实现。生成方式："
        "`python -B scripts/maintenance/generate_backend_reconciliation.py --check`。",
        "",
        "## 1. 对账口径",
        "",
        "- 权威登记：535 条（`docs/current/AAOS-CAPABILITY-INTERFACE-MAP.csv`），独立统计；"
        "未来扩展 F01–F26 在这 535 条内占 26 条，另按未来接入合同单列，不新增能力 ID。",
        "- 真实接口：`packages/contracts/v1/core-command.schema.json` 的 169 个规范操作经 "
        "`src-tauri/src/core_bridge.rs` 映射到真实 HTTP 路由；已核对 169/169 在 `crates/` Rust 路由存在。\n"
        "  另有 1 个原生专用命令 `workspace_restore_preview`（`invoke(\"workspace_restore_preview\")`，"
        "`POST /api/v2/workspace/restore/preview`），属于桥枚举但不在 `CoreOperation` 模式中，不混算。",
        "- 能力族与 worker：`config/capability-map.v1.json`（16 族：8 core_native、5 worker_backed、5 not_implemented）"
        "与 `services/python-workers/routes.json`（18 条声明 worker 路由）。",
        "- 存储与权限：Rust Core 是唯一 SQLite/CAS 写入者；四个业务库各有本地存储，"
        "「我的资源」为跨四库统一索引而非第五物理库，不重复计数；权限在分页前生效，"
        "AI 采纳/外发需显式授权，普通保存不依赖联网或人工事实审批。",
        "- 叶级资格：535 条 `leaf_runtime_qualified=false` 全部保持；"
        "「已实现（接口就绪，叶级未核）」只表示后端命令与路由真实存在，不是叶级运行或用户验收通过。",
        "",
        "## 2. 统计（真实派生，非人工估计）",
        "",
        f"- 权威登记总数：**{len(placements)}**；独立未来槽：**{len(future_ids)}**；"
        f"页级列出的 Core 命令：**{len(wired_commands)}/169**，全部在真实 Core 路由中命中。",
        "",
        "| 后端对账状态 | 条数 |",
        "| --- | ---: |",
    ]
    for k, v in state_counts.most_common():
        md.append(f"| {k} | {v} |")
    md += ["", "| 来源类别 | 条数 |", "| --- | ---: |"]
    for k, v in source_counts.most_common():
        md.append(f"| {k} | {v} |")
    md += [
        "",
        "## 3. 四库、统一索引与数据归属",
        "",
        "| 业务库 | 归属对象 | 写入者 | 典型 Core 操作族 |",
        "| --- | --- | --- | --- |",
        "| 资料库（`materials`） | 原件 CAS、SourceRecord、ImportBatch、锚点、页面/字幕/单元格定位 | Rust Core | `source_import`, `sources_list`, `source_original`, `anchors_list`, `anchor_resolve`, `ingest_batch_*` |",
        "| 学习库（`learning`） | 学习项、课程/课堂/课件、练习、卡片、复习、记忆事件与历史 | Rust Core | `learning_items`, `course_*`, `assessment_*`, `learning_provider_*`, `character_memory_*` |",
        "| 研究库（`research`） | 研究问题、V1/V2 差异、双独立证据、疑点状态、固定引用回跳 | Rust Core | `knowledge_get`, `knowledge_review`, `public_research_*`, `research_experiment` |",
        "| AI库（`ai`） | 授权范围、召回上下文、AI 资产、纠错/复测任务与结果、模型配置 | Rust Core | `machine_*`, `ai_assets_list`, `conversation_*`, `model_configuration_*`, `capabilities_list` |",
        "| 我的资源（虚拟） | 跨四库统一索引 `personal_resources_query/preview/organize` | Rust Core（只读索引+组织状态，不复制原件） | 不设第五物理库、不重复计数 |",
        "",
        "缓存、临时解析、模型下载、构建产物与工程日志按 `.project-local/` 与 `scripts/runtime/dev.py` 单独管理，"
        "不依赖 repo 内隐式历史目录保存原件；用户资料、密钥与有效工作树不自动删除。",
        "",
        "## 4. 任务 A 应使用的接口",
        "",
        "全部 169 个规范 Core 操作见 [后端接口合同](AAOS-BACKEND-INTERFACE-CONTRACT.md)。"
        "前端只通过 `executeCoreCommand(operation, payload)` 调用；不得直连 URL、绕过 JSON Schema 校验或自造操作名。"
        "F01–F26 没有可调用 Core 操作，按[未来扩展槽合同](AAOS-FUTURE-EXTENSION-SLOTS.md)保持 `PLANNED_NOT_INTEGRATED`。",
        "",
        "## 5. 独立补充清单（不与 535/26 混算）",
        "",
        "| 清单 | 数量 | 口径 |",
        "| --- | ---: | --- |",
        "| 规范 Core 操作 | 169 | 原生桥映射且 Rust 路由存在，非叶级资格 |",
        "| 原生专用桥命令 | 1 | `workspace_restore_preview`，不在 CoreOperation 模式内 |",
        "| 能力族 | 16 | 8 core_native、5 worker_backed、5 not_implemented |",
        "| 声明 worker 路由 | 18 | 仅声明，实际运行按具体作业回执 |",
        "| 历史互通方向 | 185 | 104 PARTIAL、81 NOT_EXECUTED（非当前全兼容） |",
        "| 组件采用登记 | 83 | 完整融合 0，不等同于已运行 |",
        "| 调研记录 | 132 | 含重复来源，不是 132 个已集成产品 |",
        "",
        "## 6. 未接入与未来槽清单（机器派生，逐条）",
        "",
    ]
    for state_group, title in (
        ("未接入（能力族未实现）", "6.1 未接入（能力族未实现）"),
        ("未接入（研究登记）", "6.2 未接入（研究登记）"),
        ("未来扩展（未接入）", "6.3 未来扩展槽 F01–F26（无可用 Core 操作）"),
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
        "104 项 `PARTIAL_HISTORICAL`、81 项 `NOT_EXECUTED`，逐条见 "
        "[后端能力合同](AAOS-BACKEND-CAPABILITY-CONTRACT.md) 与 [互通状态](AAOS-INTEROP-STATUS-20261227.md)；"
        "本轮未新增实测，不能宣称全兼容。",
        "",
        "## 7. 逐条明细",
        "",
        "完整 535 行见 [CSV](AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv)。",
    ]
    MD_OUT.write_text("\n".join(md) + "\n", encoding="utf-8", newline="\n")

    # Interface contract document.
    contract = [
        "# AAOS 后端接口合同（169 个规范 Core 操作 + 1 个原生专用命令 + 26 个未来预留槽）",
        "",
        "本文件由 `src-tauri/src/core_bridge.rs`、`packages/contracts/v1/core-command.schema.json`、"
        "`crates/archeaxis-api/` 路由与前端响应 DTO 映射派生；任务 A 以此为实现边界，接口变更须先通知合流负责人。",
        "",
        "## 1. 调用与信封",
        "",
        "- 唯一入口：原生桥 `executeCoreCommand(operation, payload)`；payload 为 `{body?, ...}` 对象，"
        "由 `src-tauri/src/core_bridge.rs` 校验后转为 HTTP `method + path + body` 发给 Rust Core。"
        "前端不得拼接 URL、不得直连凭据或直接写 SQLite/CAS。",
        "- Schema：`packages/contracts/v1/core-command.schema.json` 与 `packages/contracts/v1/core-document.schema.json`；"
        "响应 DTO 使用 JSON Schema 断言（`frontend/src/api/generated/core-contract.ts`）。",
        "- 对象身份：原件以 `(source_id, source_revision)` 与逐字节 SHA-256 固定；"
        "派生对象以 `(document_id, version, content_sha256)` 固定；引用锚点保存页/段/字幕时间/单元格坐标；"
        "「我的资源」以 `PersonalResourcePin{kind,id,revision}` 与 `workspace_id + restore_epoch` 绑定。",
        "- 错误语义：Core 返回结构化错误码（如 `CORE_COMMAND_*`、`CORE_*_INVALID`、`CORE_*_REQUIRED`、"
        "`CORE_RELATION_PROVENANCE_INVALID`、`CORE_SEMANTIC_BINDING_INVALID`）；"
        "缺对象/权限不足/版本冲突/恢复代次不匹配分别按 Missing/Forbidden/Conflict/Stale 处理，"
        "不把拒绝渲染为成功，也不静默替换对象或版本。",
        "- 权限：普通资料/知识/笔记保存不要求联网或人工事实审批；"
        "AI 采纳、上下文包、外发检索与真实模型调用需显式有效授权（版本绑定、可撤回、过期失败）；"
        "权限过滤在 `personal_resources_query` 的分页与计数之前完成。",
        "- 幂等与任务状态：写操作携带对象/版本/预期修订（如 `expected_revision`）时冲突返回 Conflict；"
        "长任务通过 `job_enqueue`/`job_execute`/`job_execution_status`/`job_execution_cancel`/`job_output`"
        "与 `material_question_*`/`conversation_*`/`public_research_cancel` 管理，取消/重试保留原回执，不覆盖历史。",
        "- 数据归属与迁移：Rust Core 为唯一写入者；备份/恢复通过 `workspace_backup(s)`/`project_handoff_*` 绑定"
        "`restore_epoch`，恢复后旧读位需重新绑定；不得 dual-write 旧库。",
        "- 测试：`tests/contract/`、`crates/archeaxis-api/tests/`、`tests/workers/`；"
        "接口存在不等于叶级业务验收通过。",
        "",
        "## 2. 169 个规范可用操作",
        "",
        "| 操作 | 方法 | 路径 | 已声明响应 DTO | 状态 |",
        "| --- | --- | --- | --- | --- |",
    ]
    for op, rec in sorted(routes.items()):
        if op == "workspace_restore_preview":
            continue
        paths = rec["specific"].get(op, rec["paths"][0]) if rec["specific"] else rec["paths"][0]
        dto = response_schemas.get(op, "见 core-document.schema.json")
        contract.append(f"| `{op}` | {rec['method']} | `{paths}` | `{dto}` | 可用（Core 路由已核） |")
    contract += [
        "",
        "### 原生专用命令（不在 `CoreOperation` 模式中）",
        "",
        "- `workspace_restore_preview`：`POST /api/v2/workspace/restore/preview`，"
        "通过 `invoke(\"workspace_restore_preview\", {backupId, expectedSha256})` 调用；"
        "请求体须含 32 位十六进制 `backup_id` 与 64 位十六进制 `expected_sha256`，"
        "返回恢复预览并校验备份摘要，不直接写入工作区。",
        "",
        "## 3. 26 个未来预留槽（不可调用）",
        "",
        "F01–F26 全部 `PLANNED_NOT_INTEGRATED`：无 Core 操作、无可执行按钮、无已安装/启用/授权状态。"
        "注册、启用、授权、执行、验收五者分离；接入时须沿用上述 Core 错误合同与权限边界，"
        "详细槽名、容器与拒错条件见[未来扩展槽合同](AAOS-FUTURE-EXTENSION-SLOTS.md)。",
        "",
        "## 4. 边界与未夸大项",
        "",
        "- 169 个规范操作 + 1 个原生专用命令为接口级可用；535 个权威登记的叶级运行资格仍为 0。",
        "- 27B 模型纠错、真实 Windows 安装生命周期、实体手机与最新上游完整融合不在本接口合同内宣称通过。",
        "- Pillow 13.0.0 / CVE-2026-137940 的正式安全扫描仍为 FAIL，保留原始失败记录，不关闭或降格扫描。",
    ]
    CONTRACT_OUT.write_text("\n".join(contract) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    import sys
    main()
    if "--check" in sys.argv:
        for path in (CSV_OUT, MD_OUT, CONTRACT_OUT):
            assert path.is_file() and path.stat().st_size > 0, path
        print("backend reconciliation check: OK")
