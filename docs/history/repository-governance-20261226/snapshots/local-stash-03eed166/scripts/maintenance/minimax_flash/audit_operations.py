"""Compare the 04 command inventory with current, local source references.

Use python -m scripts.maintenance.minimax_flash.audit_operations. Results are
static evidence only. A source hit cannot demonstrate a successful invocation.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import posixpath
import re
import stat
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
# These four catalog citations in 03 are outside the source roots. They
# may be read by exact path only. Never treat them as operation hits.
CATALOG_REFERENCES = frozenset({
    "docs/current/AAOS-CAPABILITY-REORGANIZATION-20261213.md",
    "reports/AAOS-AUDIT-20261112-COVERAGE.csv",
    "workspace/intake/20261030-r6-external-practice-boundary-review/BINDING-186-6d556c48.csv",
    "workspace/intake/20261029-stitch-zcode-handoff/ZCODE-仅本地/05-22职责归并-冻结输入.csv",
})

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


def _safe_path(path: Path) -> bool:
    """Reject symlinks and Windows junctions before walking or reading."""
    info = path.lstat()
    return not (stat.S_ISLNK(info.st_mode)
                or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def _citation_path(rel: str):
    if not rel:
        return None, "EMPTY_PATH"
    candidate = rel.replace("\\", "/")
    if candidate.startswith("/") or ":" in candidate:
        return None, "ABSOLUTE_PATH"
    parts = [p for p in candidate.split("/") if p not in ("", ".")]
    if not parts or ".." in parts:
        return None, "PATH_ESCAPE"
    return "/".join(parts), None


class FileIndex:
    """A read-only view of one source root."""

    def __init__(self, root: Path, roots=SCHEMA_ROOTS):
        self.root = Path(root).resolve()
        self.roots = tuple(roots)
        if not self.root.is_dir() or not set(self.roots).issubset(SCHEMA_ROOTS):
            raise ValueError("Expected a source tree and registered source roots")
        self.corpus: dict[str, str] = {}
        self._references: dict[str, str] = {}
        self.unreadable: list[str] = []
        self._load()

    def _load(self) -> None:
        for top in self.roots:
            base = self.root / top
            if not base.is_dir() or base.resolve() != base or not _safe_path(base):
                continue
            for folder, dirs, files in os.walk(base):
                parent = Path(folder)
                dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS
                                 and not d.startswith(".") and _safe_path(parent / d))
                for name in sorted(files):
                    path = parent / name
                    if name.startswith(".") or path.suffix.lower() not in TEXT_SUFFIXES:
                        continue
                    self._index(path, self.corpus)
        for rel in sorted(CATALOG_REFERENCES):
            if (self.root / rel).is_file():
                self._index(self.root / rel, self._references)

    def _index(self, path, target):
        rel = path.relative_to(self.root).as_posix()
        try:
            if not _safe_path(path) or path.resolve() != path or not path.is_file():
                self.unreadable.append(rel)
                return
            target[rel] = path.read_text(encoding="utf-8-sig")
        except (OSError, UnicodeDecodeError):
            self.unreadable.append(rel)

    def resolve(self, rel: str):
        """Return (text, reason). reason is None on success."""
        key, reason = _citation_path(rel)
        if reason:
            return None, reason
        if key in self.unreadable:
            return None, "UNREADABLE"
        if key in self._references:
            return self._references[key], None
        if key in self.corpus:
            return self.corpus[key], None
        return None, "MISSING_FILE"


class MemoryIndex:
    """The same surface, backed by an in-memory mapping (used by the tests)."""

    def __init__(self, files, root="/repo"):
        self.root = root
        self.corpus = dict(files)

    def resolve(self, rel: str):
        key, reason = _citation_path(rel)
        if reason:
            return None, reason
        text = self.corpus.get(key)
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
    """Only named lookup tables. A missing entry may have a custom decoder."""
    text = corpus.get(TS_API_CORE) or ""
    tables = re.findall(
        r"\bconst\s+(?:responseSchemas|teachingResponses)\b[^=]*=\s*\{([^{}]*)\}",
        text,
    )
    return dict(re.findall(r'([a-z][a-z0-9_]*)\s*:\s*"([A-Za-z0-9_]+)"', "\n".join(tables)))


def _rust_variants(corpus):
    """Read only Operation and its serde exclusions in the native bridge."""
    text = corpus.get(TAURI_CORE_BRIDGE) or ""
    block = re.search(r"(?m)^(?:pub\s+)?enum\s+Operation\s*\{([^{}]+)\}", text)
    variants, skipped = {}, set()
    if block:
        first = text.count("\n", 0, block.start(1)) + 1
        skip = False
        for number, line in enumerate(block[1].splitlines(), first):
            line = line.split("//", 1)[0].strip()
            if not line:
                continue
            if line == "#[serde(skip)]":
                skip = True
                continue
            match = re.fullmatch(r"([A-Z][A-Za-z0-9]*),", line)
            if match:
                variants[match[1]] = number
                if skip:
                    skipped.add(match[1])
            skip = False
    return variants, skipped


def rust_enum_variants(corpus) -> dict:
    return _rust_variants(corpus)[0]


def _route_variants(corpus):
    text = corpus.get(TAURI_CORE_BRIDGE) or ""
    route = re.search(r"(?ms)^fn route\(.*?^\}", text)
    if not route:
        return set()
    arms = re.findall(r"(?m)^\s*([A-Z][\w]*(?:\s*\|\s*[A-Z][\w]*)*)\s*=>", route[0])
    return {name.strip() for arm in arms for name in arm.split("|")}


def _host_mappings(corpus):
    # V2 null entries have no port and must never imply a V1 call.
    try:
        ops = json.loads(corpus.get(V2_UI_HOST_SCHEMA, "{}")).get("x-operations", {})
    except (ValueError, AttributeError):
        ops = {}
    generated = re.search(
        r"export const UI_HOST_MAPPING\s*=\s*(\{[^{}]*\})",
        corpus.get(TS_UI_HOST_CONTRACT, ""),
    )
    try:
        ts = json.loads(generated[1]) if generated else {}
    except ValueError:
        ts = {}
    return ops if isinstance(ops, dict) else {}, ts


def ui_host_mapping(corpus) -> dict:
    """Only schema-declared host keys, grouped by V1 operation."""
    schema, generated = _host_mappings(corpus)
    mapping = {}
    for key, value in sorted(schema.items()):
        if isinstance(value, str) and generated.get(key) == value:
            mapping.setdefault(value, []).append(key)
    return mapping


def _token_pattern(tokens):
    return re.compile(
        r"(?<![A-Za-z0-9_$])(?:" + "|".join(re.escape(t) for t in tokens if t)
        + r")(?![A-Za-z0-9_$])"
    ) if any(tokens) else re.compile(r"(?!)")


def find_hits(corpus, tokens) -> dict:
    """One pass over the corpus, one entry per token."""
    tokens = [t for t in tokens if t]
    if not tokens:
        return {}
    # Lookup parsed identifiers in a set instead of trying hundreds of
    # alternatives at every character of every source file.
    pattern = re.compile(r"[A-Za-z0-9_$]+")
    hits = {t: [] for t in tokens}
    for rel, text in corpus.items():
        layer = layer_of(rel)
        for number, line in enumerate(text.splitlines(), 1):
            for token in pattern.findall(line):
                if token in hits:
                    hits[token].append({"path": rel, "line": number, "layer": layer})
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
    file_pattern = _token_pattern(file_tokens or tokens)
    pattern = _token_pattern(tokens)
    for path, line in citations:
        text, reason = index.resolve(path)
        if reason is not None:
            findings.append({"citation": f"{path}:{line}" if line else path, "issue": reason})
            continue
        lines = text.splitlines()
        if line is None:
            if not file_pattern.search(text):
                findings.append({"citation": path, "issue": "LINE_MISMATCH"})
            continue
        if line < 1 or line > len(lines):
            findings.append({"citation": f"{path}:{line}", "issue": "LINE_OUT_OF_RANGE"})
            continue
        if pattern.search(lines[line - 1]):
            continue
        if strict:
            findings.append({"citation": f"{path}:{line}", "issue": "LINE_MISMATCH"})
            continue
        if file_pattern.search(text):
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



def exported_object_ranges(text):
    """(name, first line, last line) for every exported object literal."""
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
    pattern = _token_pattern([token])
    local = set(LOCAL_DECL_RE.findall(text))
    exported = set(EXPORT_DECL_RE.findall(text))
    ranges = exported_object_ranges(text)
    found = []
    for number, line in enumerate(lines, 1):
        if not pattern.search(line):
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
    """Find named imports followed by call syntax. Never count the import itself.

    Intentionally conservative: dynamic dispatch, re-exports and object methods
    require manual inspection. These are static candidates only.
    """
    if not symbols:
        return []
    adapters = {posixpath.splitext(path)[0] for path in adapter_files}
    out = []
    for rel, text in corpus.items():
        layer = layer_of(rel)
        if layer not in ("ts_source", "ts_test") or not any(sym in text for sym in symbols):
            continue
        imports = {}
        for match in re.finditer(r"""import\s*\{([^{}]+)\}\s*from\s*["']([^"']+)["']""", text):
            if not match[2].startswith("."):
                continue
            path = posixpath.normpath(posixpath.join(posixpath.dirname(rel), match[2]))
            if path not in adapters:
                continue
            for binding in match[1].split(","):
                names = binding.strip().split(" as ")
                if names[0] in symbols:
                    imports[names[-1]] = names[0]
        if not imports:
            continue
        pattern = re.compile(
            r"(?<![\w$.])(" + "|".join(map(re.escape, imports)) + r")\s*(?:<[^;()]+>)?\s*\("
        )
        for number, line in enumerate(text.splitlines(), 1):
            code = line.partition("//")[0].strip()
            if code.startswith(("/*", "*", "import ")):
                continue
            match = pattern.search(code)
            if match:
                out.append({"path": rel, "line": number, "layer": layer, "symbol": imports[match[1]]})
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
            if _token_pattern([key]).search(line):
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
            bucket.append({"path": hit["path"], "line": hit["line"]})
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
    if not variant or variant not in variants:
        issues.append("RUST_VARIANT_MISSING")
    else:
        if _snake_case(variant) != operation:
            issues.append("RUST_OPERATION_MISMATCH")
        if str(variants[variant]) != (row.get("core_bridge.rs 枚举行") or "").strip():
            issues.append("RUST_ENUM_LINE_MISMATCH")
        if variant not in context["routes"]:
            issues.append("RUST_ROUTE_UNCONFIRMED")
        if (variant in context["rust_skipped"]) != (ts_flag == "否"):
            issues.append("RUST_SERDE_DIRECTION_MISMATCH")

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
    consumer_calls = [
        hit for path, symbols in symbols_by_file.items()
        for hit in symbol_consumers(index.corpus, symbols, adapter_files={path})
    ]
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
        "rust_enum_line": variants.get(variant),
        "rust_dispatch_files": [TAURI_CORE_BRIDGE] if variant in context["routes"] else [],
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


def _snake_case(name: str) -> str:
    # serde rename_all = "snake_case" splits before each uppercase letter.
    return re.sub(r"(?<!^)([A-Z])", r"_\1", name).lower()


def audit_commands(rows, index) -> dict:
    operations = [(r.get("操作名") or "").strip() for r in rows]
    variants = [(r.get("Rust Operation") or "").strip() for r in rows]
    tokens = sorted({t for t in operations + variants if t})
    hits = find_hits(index.corpus, tokens)
    rust_variants, rust_skipped = _rust_variants(index.corpus)
    schema, generated = _host_mappings(index.corpus)
    context = {
        "v1_operations": v1_operations(index.corpus),
        "ts_operations": ts_core_operations(index.corpus),
        "ts_response_types": ts_response_types(index.corpus),
        "rust_variants": rust_variants,
        "rust_skipped": rust_skipped,
        "routes": _route_variants(index.corpus),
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
    declared = context["v1_operations"] | context["ts_operations"] | {_snake_case(v) for v in rust_variants}
    unverified = [
        name for name, value in (
            (V1_SCHEMA, context["v1_operations"]), (TS_CORE_CONTRACT, context["ts_operations"]),
            (TAURI_CORE_BRIDGE, rust_variants), (V2_UI_HOST_SCHEMA, schema), (TS_UI_HOST_CONTRACT, generated),
        ) if not value
    ]
    return {
        "kind": "commands",
        "scope": "STATIC_ONLY",
        "unverified": sorted(set(unverified) | set(getattr(index, "unreadable", ()))),
        "missing_operations": sorted(declared - set(operations)),
        "host_mismatches": sorted(key for key in schema.keys() | generated.keys()
                                  if key not in schema or key not in generated or schema[key] != generated[key]),
        "rows": len(rows),
        "duplicates": {k: v for k, v in duplicates.items()},
        "records": records,
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--table", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--strict", action="store_true", help="exit nonzero for flagged or missing rows")
    args = parser.parse_args(argv)
    if not args.root.is_dir():
        print(f"root is not a directory: {args.root}", file=sys.stderr)
        return 2
    from .output import write_json

    rows = read_table(args.table)
    if not rows or not {"操作名", "TS CoreOperation", "Rust Operation", "core_bridge.rs 枚举行"} <= rows[0].keys():
        parser.error("expected the non-empty 04 formal command inventory")
    index = FileIndex(args.root)
    report = audit_commands(rows, index)
    write_json(args.out, report)
    flagged = sum(1 for r in report["records"] if r["issues"])
    missing = len(report["missing_operations"])
    unavailable = len(report["unverified"])
    drift = len(report["host_mismatches"])
    print(f"STATIC_ONLY rows {report['rows']} files {len(index.corpus)} flagged {flagged} "
          f"missing {missing} unverified {unavailable} host_mismatches {drift} out {args.out}")
    return int(args.strict and bool(flagged or missing or unavailable or drift))


if __name__ == "__main__":
    raise SystemExit(main())
