"""Trace the formal client command table into the real source tree.

Inputs are explicit: a CSV table and a source root. Output is a JSON evidence
file with one record per table row, holding real file/line positions plus the
defects the row itself contains.

The checks below are the ones the review needs to be able to catch, and each of
them is exercised by tests/minimax_flash/test_audit_operations.py:

  normal row        -> full trace across schema / TypeScript / Tauri / Rust
  missing item      -> an operation that exists nowhere in the tree
  duplicate id      -> the same operation listed twice
  wrong direction   -> a V1/V2 direction mismatch, or a cited position that does
                       not contain the operation it claims to
  abnormal unicode  -> non-ASCII, control or bidi-override identifiers
  path escape       -> a cited path that leaves the reviewed root

No network, no model call, no write into the reviewed tree.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from pathlib import Path

# Directories that are searched for real positions.
SCHEMA_ROOTS = (
    "packages/contracts",
    "frontend/src",
    "src-tauri/src",
    "crates",
    "scripts/probes",
)

SKIP_DIRS = {
    ".git", "node_modules", "target", "dist", "build", "__pycache__",
    ".pytest_cache", ".venv", "venv", ".project-local", ".next", "coverage",
}

TEXT_SUFFIXES = {".ts", ".tsx", ".rs", ".py", ".json", ".md", ".yaml", ".yml"}

# Ordered: the first matching prefix wins, so the specific roots come first.
LAYER_RULES = (
    ("ts_generated", ("frontend/src/api/generated/",)),
    ("ts_api", ("frontend/src/api/",)),
    ("ts_test", ("frontend/src/__tests__/",)),
    ("ts_source", ("frontend/src/",)),
    ("tauri", ("src-tauri/src/",)),
    ("rust_api", ("crates/archeaxis-api/src/",)),
    ("rust_domain", ("crates/archeaxis-domain/src/",)),
    ("rust_contract", ("crates/archeaxis-contracts/src/",)),
    ("rust_application", ("crates/archeaxis-application/src/",)),
    ("rust_test", ("crates/",)),
    ("schema", ("packages/contracts/",)),
    ("probe", ("scripts/probes/",)),
)

OPERATION_ID_RE = re.compile(r"^[a-z][a-z0-9_]*$")
BIDI_CONTROLS = "\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069"
CITATION_RE = re.compile(r"^(?P<path>[^:]+?)(?::(?P<line>\d+))?$")

V1_SCHEMA = "packages/contracts/v1/core-command.schema.json"
V2_UI_HOST_SCHEMA = "packages/contracts/v2/ui-host.schema.json"
TS_CORE_CONTRACT = "frontend/src/api/generated/core-contract.ts"
TS_API_CORE = "frontend/src/api/core.ts"
TAURI_CORE_BRIDGE = "src-tauri/src/core_bridge.rs"
TS_UI_HOST_CONTRACT = "frontend/src/api/generated/ui-host-contract.ts"


def layer_of(rel: str) -> str:
    for layer, prefixes in LAYER_RULES:
        for prefix in prefixes:
            if rel.startswith(prefix):
                return layer
    return "other"


class FileIndex:
    """A read-only view of one source root."""

    def __init__(self, root: Path, roots=SCHEMA_ROOTS):
        self.root = Path(root).resolve()
        self.roots = tuple(roots)
        self.corpus: dict[str, str] = {}
        self._load()

    def _load(self) -> None:
        for top in self.roots:
            base = self.root / top
            if not base.is_dir():
                continue
            for path in sorted(base.rglob("*")):
                if not path.is_file():
                    continue
                if any(part in SKIP_DIRS for part in path.relative_to(self.root).parts):
                    continue
                if path.suffix.lower() not in TEXT_SUFFIXES:
                    continue
                text = self._read_text(path)
                if text is None:
                    continue
                self.corpus[path.relative_to(self.root).as_posix()] = text

    def _read_text(self, path: Path):
        try:
            return path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            return None

    def resolve(self, rel: str):
        """Return (text, reason). reason is None on success."""
        if not rel:
            return None, "EMPTY_PATH"
        candidate = rel.replace("\\", "/")
        if candidate.startswith("/") or re.match(r"^[A-Za-z]:", candidate):
            return None, "ABSOLUTE_PATH"
        parts = [p for p in candidate.split("/") if p not in ("", ".")]
        if any(p == ".." for p in parts):
            return None, "PATH_ESCAPE"
        target = (self.root / Path(*parts)).resolve()
        try:
            target.relative_to(self.root)
        except ValueError:
            return None, "PATH_ESCAPE"
        if not target.is_file():
            return None, "MISSING_FILE"
        text = self._read_text(target)
        if text is None:
            return None, "UNREADABLE"
        return text, None


class MemoryIndex:
    """The same surface, backed by an in-memory mapping (used by the tests)."""

    def __init__(self, files, root="/repo"):
        self.root = root
        self.corpus = dict(files)

    def resolve(self, rel: str):
        if not rel:
            return None, "EMPTY_PATH"
        candidate = rel.replace("\\", "/")
        if candidate.startswith("/") or re.match(r"^[A-Za-z]:", candidate):
            return None, "ABSOLUTE_PATH"
        parts = [p for p in candidate.split("/") if p not in ("", ".")]
        if any(p == ".." for p in parts):
            return None, "PATH_ESCAPE"
        text = self.corpus.get("/".join(parts))
        if text is None:
            return None, "MISSING_FILE"
        return text, None


def read_table(path: Path):
    with Path(path).open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def v1_operations(corpus) -> set:
    text = corpus.get(V1_SCHEMA)
    if not text:
        return set()
    try:
        document = json.loads(text)
    except ValueError:
        return set()
    found = set()
    for name, spec in (document.get("properties") or {}).items():
        if name != "operation":
            continue
        for value in (spec or {}).get("enum") or []:
            if isinstance(value, str):
                found.add(value)
    return found


def ts_core_operations(corpus) -> set:
    text = corpus.get(TS_CORE_CONTRACT) or ""
    match = re.search(r"export type CoreOperation\s*=\s*(.*?);", text, re.S)
    if not match:
        return set()
    return set(re.findall(r'"([^"]+)"', match.group(1)))


def ts_response_types(corpus) -> dict:
    text = corpus.get(TS_API_CORE) or ""
    found = {}
    for op, name in re.findall(r'([a-z][a-z0-9_]*)\s*:\s*"([A-Za-z0-9_]+)"', text):
        found.setdefault(op, name)
    return found


def rust_enum_variants(corpus) -> dict:
    text = corpus.get(TAURI_CORE_BRIDGE) or ""
    found = {}
    lines = text.splitlines()
    for number, line in enumerate(lines, 1):
        stripped = line.strip()
        if not stripped.endswith(","):
            continue
        name = stripped[:-1].strip()
        if not re.fullmatch(r"[A-Z][A-Za-z0-9]*", name):
            continue
        found.setdefault(name, number)
    return found


def ui_host_mapping(corpus) -> dict:
    """V2 host operation -> V1 core operation."""
    mapping = {}
    text = corpus.get(V2_UI_HOST_SCHEMA) or ""
    try:
        document = json.loads(text)
    except ValueError:
        document = {}
    def walk(node):
        if isinstance(node, dict):
            for key, value in node.items():
                if isinstance(value, str) and re.fullmatch(r"[a-z][a-z0-9_]*", value):
                    mapping.setdefault(value, []).append(key)
                walk(value)
        elif isinstance(node, list):
            for item in node:
                walk(item)
    walk(document)
    contract = corpus.get(TS_UI_HOST_CONTRACT) or ""
    for key, value in re.findall(r'"([a-zA-Z0-9._]+)"\s*:\s*(?:"([a-z][a-z0-9_]*)"|null)', contract):
        if value:
            mapping.setdefault(value, []).append(key)
    return mapping


def find_hits(corpus, tokens) -> dict:
    """One pass over the corpus, one entry per token."""
    tokens = [t for t in tokens if t]
    if not tokens:
        return {}
    pattern = re.compile(
        r"(?<![A-Za-z0-9_])(" + "|".join(re.escape(t) for t in tokens) + r")(?![A-Za-z0-9_])"
    )
    hits = {t: [] for t in tokens}
    for rel, text in corpus.items():
        layer = layer_of(rel)
        for number, line in enumerate(text.splitlines(), 1):
            for match in pattern.finditer(line):
                hits[match.group(1)].append(
                    {"path": rel, "line": number, "layer": layer, "text": line.strip()[:220]}
                )
    return hits


def unicode_issues(value: str) -> list:
    issues = []
    if not value:
        return ["EMPTY_VALUE"]
    if any(ch in BIDI_CONTROLS for ch in value):
        issues.append("BIDI_CONTROL")
    if any(ord(ch) < 0x20 and ch not in "\t" for ch in value):
        issues.append("CONTROL_CHAR")
    if any(ord(ch) == 0x7F for ch in value):
        issues.append("CONTROL_CHAR")
    return issues


def identifier_issues(value: str) -> list:
    issues = unicode_issues(value)
    if value and not value.isascii():
        issues.append("NON_ASCII")
    if value and not OPERATION_ID_RE.match(value):
        issues.append("ID_FORMAT")
    return issues


def parse_citations(cell: str) -> list:
    out = []
    for part in (cell or "").split("|"):
        part = part.strip()
        if not part:
            continue
        match = CITATION_RE.match(part)
        if not match:
            out.append((part, None))
            continue
        line = match.group("line")
        out.append((match.group("path"), int(line) if line else None))
    return out


def symbol_forms(operation: str) -> list:
    """The spellings a consumer file may use for one operation."""
    forms = {operation}
    if operation:
        parts = operation.split("_")
        forms.add(parts[0] + "".join(p.capitalize() for p in parts[1:]))
        forms.add("".join(p.capitalize() for p in parts))
    return sorted(form for form in forms if form)


def check_citations(index, citations, tokens, file_tokens=None, strict=True) -> list:
    """Every cited position must exist and must mention the operation.

    strict=True asks the cited line itself to name the operation. strict=False
    accepts a consumer file that names it anywhere, and only reports the line
    as unconfirmed, because a consumer usually calls an adapter function whose
    own name carries the operation.
    """
    findings = []
    file_tokens = file_tokens or tokens
    for path, line in citations:
        text, reason = index.resolve(path)
        if reason is not None:
            findings.append({"citation": f"{path}:{line}" if line else path, "issue": reason})
            continue
        lines = text.splitlines()
        if line is None:
            if not any(token in text for token in file_tokens):
                findings.append({"citation": path, "issue": "LINE_MISMATCH"})
            continue
        if line < 1 or line > len(lines):
            findings.append({"citation": f"{path}:{line}", "issue": "LINE_OUT_OF_RANGE"})
            continue
        window = "\n".join(lines[max(0, line - 3):line + 2])
        if any(token in window for token in tokens):
            continue
        if strict:
            findings.append({"citation": f"{path}:{line}", "issue": "LINE_MISMATCH"})
            continue
        if any(token in text for token in file_tokens):
            findings.append({"citation": f"{path}:{line}", "issue": "LINE_UNCONFIRMED"})
        else:
            findings.append({"citation": f"{path}:{line}", "issue": "LINE_MISMATCH"})
    return findings


GENERIC_NAMES = {
    "coreCommand", "executeCoreCommand", "invoke", "core", "default", "useCallback",
    "useState", "useMemo", "useEffect", "useRef", "async", "await",
    "return", "const", "let", "var", "function", "export", "import", "from", "as",
    "new", "throw", "catch", "try", "finally", "if", "else", "for", "while", "switch",
    "case", "break", "continue", "class", "extends", "this", "null", "true", "false",
    "type", "interface", "record", "string", "number", "boolean", "unknown", "any",
    "operation", "payload", "result", "results", "data", "response", "value", "values",
    "params", "args", "options", "body", "error", "errors", "state", "props", "item",
    "items", "name", "id", "key", "request", "Error", "responseSchemas", "teachingResponses",
    "UI_HOST_MAPPING", "coreOperations", "Promise", "Partial", "Record",
}

# A name in object-literal key position or call position, not a parameter.
KEY_POSITION_RE = re.compile(r"(?:[{,]\s*|^|\s)(?:async\s+)?([A-Za-z_$][\w$]*)\s*[:(]", re.M)
LOCAL_DECL_RE = re.compile(r"^\s*(?!export\b)(?:async\s+)?(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)", re.M)
EXPORT_DECL_RE = re.compile(r"^\s*export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)", re.M)
EXPORT_OBJECT_RE = re.compile(r"^\s*export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*\{", re.M)
METHOD_LINE_RE = re.compile(r"^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{")
IMPORT_RE = re.compile(r"""from\s+["']([^"']+)["']""")


def exported_object_ranges(text):
    """(name, first line, last line) for every exported object literal."""
    lines = text.splitlines()
    ranges = []
    for match in EXPORT_OBJECT_RE.finditer(text):
        depth = 0
        started = False
        end = text.count("\n", 0, match.start())
        for index in range(match.end() - 1, len(text)):
            char = text[index]
            if char == "{":
                depth += 1
                started = True
            elif char == "}":
                depth -= 1
                if started and depth == 0:
                    end = text.count("\n", 0, index)
                    break
        ranges.append((match.group(1), text.count("\n", 0, match.start()) + 1, end + 1))
    return ranges


def enclosing_exports(lines, number):
    """The exported symbol that owns a given line."""
    for index in range(number - 1, max(-1, number - 18), -1):
        line = lines[index]
        match = re.match(r"\s*export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)", line)
        if match:
            return [match.group(1)]
        match = re.match(r"\s*export\s+const\s+([A-Za-z_$][\w$]*)", line)
        if match:
            return [match.group(1)]
        match = METHOD_LINE_RE.match(line)
        if match and match.group(1) not in GENERIC_NAMES:
            return [match.group(1)]
    return []


def adapter_symbols(text, token):
    """Exported names in one adapter file that carry the operation."""
    lines = text.splitlines()
    local = set(LOCAL_DECL_RE.findall(text))
    exported = set(EXPORT_DECL_RE.findall(text))
    ranges = exported_object_ranges(text)
    found = []
    for number, line in enumerate(lines, 1):
        if token not in line:
            continue
        containers = [name for name, start, end in ranges if start <= number <= end]
        for candidate in KEY_POSITION_RE.findall(line):
            if candidate in GENERIC_NAMES or candidate in local:
                continue
            if candidate in exported or containers:
                if candidate not in found:
                    found.append(candidate)
        for name in enclosing_exports(lines, number):
            if name not in found:
                found.append(name)
        for name in containers:
            if name not in found:
                found.append(name)
    return found


def symbol_consumers(corpus, symbols, adapter_files=()):
    """Files that import an adapter module and use one of its symbols."""
    if not symbols:
        return []
    pattern = re.compile(
        r"(?<![A-Za-z0-9_$])(" + "|".join(re.escape(s) for s in symbols) + r")(?![A-Za-z0-9_$])"
    )
    out = []
    for rel, text in corpus.items():
        if rel in adapter_files:
            continue
        layer = layer_of(rel)
        if layer not in ("ts_source", "ts_test"):
            continue
        imported = False
        for module in IMPORT_RE.findall(text):
            if module.rstrip("/").split("/")[-1] in {
                path.rsplit("/", 1)[-1].rsplit(".", 1)[0] for path in adapter_files
            }:
                imported = True
                break
        if not imported:
            continue
        for number, line in enumerate(text.splitlines(), 1):
            match = pattern.search(line)
            if match:
                out.append({
                    "path": rel, "line": number, "layer": layer,
                    "symbol": match.group(1), "text": line.strip()[:220],
                })
    return out


def literal_hits(corpus, literal, limit=40):
    """Every place that mentions a literal string."""
    out = []
    if not literal:
        return out
    for rel, text in corpus.items():
        if literal not in text:
            continue
        for number, line in enumerate(text.splitlines(), 1):
            if literal in line:
                out.append({
                    "path": rel, "line": number, "layer": layer_of(rel),
                    "text": line.strip()[:200],
                })
                if len(out) >= limit:
                    return out
    return out


UI_HOST_ADAPTER = "frontend/src/api/uiHost.ts"


def ui_host_route(index, operation, mapping):
    """The v2 host route that reaches this v1 operation, and who uses it."""
    keys = sorted(set(mapping.get(operation, [])))
    if not keys:
        return {}
    adapter_text = index.corpus.get(UI_HOST_ADAPTER, "")
    adapter_lines = adapter_text.splitlines()
    wrappers = []
    for key in keys:
        for number, line in enumerate(adapter_lines, 1):
            if key in line:
                for name in enclosing_exports(adapter_lines, number):
                    if name not in wrappers:
                        wrappers.append(name)
    call_sites = []
    for key in keys:
        for hit in literal_hits(index.corpus, key):
            call_sites.append(hit)
    consumers = []
    if wrappers:
        consumers = symbol_consumers(index.corpus, wrappers, adapter_files={UI_HOST_ADAPTER})
    priority = {"ts_source": 0, "ts_test": 1}
    consumers.sort(key=lambda hit: (priority.get(hit["layer"], 2), hit["path"], hit["line"]))
    return {
        "keys": keys,
        "wrappers": wrappers,
        "call_sites": call_sites[:16],
        "consumers": consumers[:16],
    }


def group_hits(hits, limit=6):
    grouped = {}
    for hit in hits:
        bucket = grouped.setdefault(hit["layer"], [])
        if len(bucket) < limit:
            bucket.append({"path": hit["path"], "line": hit["line"], "text": hit["text"]})
    return grouped


def audit_command_row(row, index, hits, context) -> dict:
    operation = (row.get("操作名") or "").strip()
    variant = (row.get("Rust Operation") or "").strip()
    ts_flag = (row.get("TS CoreOperation") or "").strip()
    issues = []

    issues.extend(identifier_issues(operation))
    if variant:
        issues.extend(unicode_issues(variant))

    tokens = [t for t in (operation, variant) if t]
    row_hits = hits.get(operation, []) if hits else []
    variant_hits = hits.get(variant, []) if (hits and variant) else []

    v1 = context["v1_operations"]
    ts_ops = context["ts_operations"]
    if ts_flag == "是":
        if operation not in v1:
            issues.append("NOT_IN_V1_SCHEMA")
        if operation not in ts_ops:
            issues.append("NOT_IN_TS_CORE_OPERATION")
    elif ts_flag == "否":
        if operation in v1:
            issues.append("V2_OPERATION_PRESENT_IN_V1")
        if operation in ts_ops:
            issues.append("V2_OPERATION_PRESENT_IN_TS_UNION")
    else:
        issues.append("TS_CORE_OPERATION_FLAG_MISSING")

    variants = context["rust_variants"]
    if variant and variant not in variants:
        issues.append("RUST_VARIANT_MISSING")

    if not row_hits:
        issues.append("OPERATION_NOT_FOUND_IN_TREE")

    file_tokens = sorted(set(tokens) | set(symbol_forms(operation)))
    citations = []
    for column, strict in (
        ("前端非 api 文件静态字符串命中（不代表调用已到达）", False),
        ("api 适配层字符串命中", True),
    ):
        for path, line in parse_citations(row.get(column, "")):
            citations.append((path, line, strict))
    citation_findings = []
    for path, line, strict in citations:
        citation_findings.extend(
            check_citations(index, [(path, line)], tokens, file_tokens, strict)
        )
    for finding in citation_findings:
        issues.append("CITATION_" + finding["issue"])

    adapter_files = sorted({h["path"] for h in row_hits if h["layer"] == "ts_api"})
    symbols_by_file = {}
    for path in adapter_files:
        text = index.corpus.get(path)
        if not text:
            continue
        names = adapter_symbols(text, operation)
        if not names and variant:
            names = adapter_symbols(text, variant)
        if names:
            symbols_by_file[path] = names
    all_symbols = sorted({n for names in symbols_by_file.values() for n in names})
    consumer_calls = symbol_consumers(index.corpus, all_symbols, adapter_files=set(adapter_files))
    priority = {"ts_source": 0, "ts_test": 1}
    consumer_calls.sort(key=lambda hit: (priority.get(hit["layer"], 2), hit["path"], hit["line"]))
    per_layer = {}
    trimmed = []
    for hit in consumer_calls:
        if per_layer.get(hit["layer"], 0) >= 8:
            continue
        per_layer[hit["layer"]] = per_layer.get(hit["layer"], 0) + 1
        trimmed.append(hit)
    handler_files = sorted({hit["path"] for hit in consumer_calls if hit["layer"] == "ts_source"})

    grouped = group_hits(row_hits)
    variant_grouped = group_hits(variant_hits)
    return {
        "operation": operation,
        "rust_variant": variant,
        "issues": sorted(set(issues)),
        "citation_findings": citation_findings,
        "hits": grouped,
        "variant_hits": variant_grouped,
        "ts_response_type": context["ts_response_types"].get(operation, ""),
        "ui_host_keys": context["ui_host_mapping"].get(operation, []),
        "ui_host_route": ui_host_route(index, operation, context["ui_host_mapping"]),
        "adapter_files": adapter_files,
        "adapter_symbols": symbols_by_file,
        "consumer_calls": trimmed,
        "consumer_files": handler_files,
        "static_consumer_files": sorted({h["path"] for h in row_hits if h["layer"] == "ts_source"}),
        "test_files": sorted({h["path"] for h in row_hits if h["layer"] in ("ts_test", "rust_test")}),
        "probe_files": sorted({h["path"] for h in row_hits if h["layer"] == "probe"}),
        "rust_dispatch_files": sorted({h["path"] for h in variant_hits if h["layer"] in ("rust_api", "tauri")}),
    }


def duplicate_ids(rows, key_column) -> dict:
    seen = {}
    duplicates = {}
    for number, row in enumerate(rows, 1):
        value = (row.get(key_column) or "").strip()
        if not value:
            continue
        if value in seen:
            duplicates.setdefault(value, [seen[value]]).append(number)
        else:
            seen[value] = number
    return duplicates


def audit_commands(rows, index) -> dict:
    operations = [(r.get("操作名") or "").strip() for r in rows]
    variants = [(r.get("Rust Operation") or "").strip() for r in rows]
    tokens = sorted({t for t in operations + variants if t})
    hits = find_hits(index.corpus, tokens)
    context = {
        "v1_operations": v1_operations(index.corpus),
        "ts_operations": ts_core_operations(index.corpus),
        "ts_response_types": ts_response_types(index.corpus),
        "rust_variants": rust_enum_variants(index.corpus),
        "ui_host_mapping": ui_host_mapping(index.corpus),
    }
    duplicates = duplicate_ids(rows, "操作名")
    records = []
    for number, row in enumerate(rows, 1):
        record = audit_command_row(row, index, hits, context)
        record["row"] = number
        if record["operation"] in duplicates:
            record["issues"].append("DUPLICATE_ID")
            record["duplicate_rows"] = duplicates[record["operation"]]
        records.append(record)
    return {
        "kind": "commands",
        "rows": len(rows),
        "duplicates": {k: v for k, v in duplicates.items()},
        "records": records,
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--table", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)
    if not args.root.is_dir():
        print(f"root is not a directory: {args.root}", file=sys.stderr)
        return 2
    rows = read_table(args.table)
    index = FileIndex(args.root)
    report = audit_commands(rows, index)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    flagged = sum(1 for r in report["records"] if r["issues"])
    print(f"rows {report['rows']} files {len(index.corpus)} flagged {flagged} out {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
