"""Audit the 03 entry table against the real tree and the one UI baseline.

Every row of 03 claims an entry or a direction, points at a formal frontend
file, names candidate commands and cites where the row came from. This tool
checks each of those claims against files that exist in the tree:

  normal row       -> anchor, formal file, candidate commands and source
                      references all resolve
  missing item     -> an entry that the Tide-Liquid baseline does not contain
  duplicate id     -> the same 编号 twice
  wrong direction  -> a candidate command that is not a V1 core operation, or
                      an anchor whose direction contradicts its 来源
  abnormal unicode -> bidi or control characters in an identifier
  path escape      -> a cited path that leaves the reviewed root

Nothing is written into the reviewed tree and nothing is executed.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from pathlib import Path
from urllib.parse import unquote

sys.path.insert(0, str(Path(__file__).resolve().parent))

from audit_operations import (  # noqa: E402
    FileIndex, BIDI_CONTROLS, read_table, v1_operations, ts_core_operations,
)

TIDE_SRC = ".project-local/archives/frontend-ui/current/src"
MATRIX = "docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json"

COL_ID = "编号"
COL_SOURCE = "来源"
COL_TITLE = "标题"
COL_ANCHOR = "锚点"
COL_GROUP = "接入分组"
COL_FORMAL = "该环节应先查的正式前端文件"
COL_CANDIDATES = "该环节候选命令或相邻基础，非逐项已接"
COL_SOURCE_REF = "来源定位"
COL_PROTOTYPE = "原型标记非实装"
COL_OLD_PAGE = "旧页"

REF_RE = re.compile(r"(?P<path>[^|]+?)(?::(?P<line>\d+))?$")


def text_issues(value: str) -> list:
    issues = []
    if not value:
        return ["EMPTY_VALUE"]
    if any(ch in BIDI_CONTROLS for ch in value):
        issues.append("BIDI_CONTROL")
    if any(ord(ch) < 0x20 and ch not in "\t" for ch in value):
        issues.append("CONTROL_CHAR")
    return issues


def load_matrix(root):
    path = Path(root) / MATRIX
    if not path.is_file():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def matrix_directions(matrix):
    """platform_key -> {direction: result}"""
    out = {}
    for platform in matrix.get("platforms") or []:
        key = platform.get("platform_key")
        if not key:
            continue
        results = {}
        raw = platform.get("direction_results") or {}
        if isinstance(raw, dict):
            results.update(raw)
        else:
            for item in raw:
                if isinstance(item, dict):
                    name = item.get("direction") or item.get("name")
                    if name:
                        results[name] = item
                elif isinstance(item, str):
                    results[item] = {}
        out[key] = results
    return out


def tide_index(root):
    """The 21 Tide-Liquid fragments, as path -> lines."""
    base = Path(root) / TIDE_SRC
    fragments = {}
    if not base.is_dir():
        return fragments
    for path in sorted(base.rglob("*")):
        if not path.is_file():
            continue
        if path.suffix not in (".js", ".css", ".part", ".html"):
            continue
        try:
            fragments[path.relative_to(root).as_posix()] = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
    return fragments


def find_in_fragments(fragments, token):
    out = []
    for rel, text in fragments.items():
        for number, line in enumerate(text.splitlines(), 1):
            if token and token in line:
                out.append({"path": rel, "line": number, "text": line.strip()[:160]})
                if len(out) >= 4:
                    return out
    return out


PATH_LIKE = re.compile(r"^[\w./\\-]+\.[A-Za-z0-9]{1,6}$")


def parse_source_refs(cell: str):
    """Split '来源定位' into path citations and plain baseline anchors."""
    paths = []
    anchors = []
    for part in (cell or "").split("|"):
        part = part.strip()
        if not part:
            continue
        head = part.split("→")[0].split("->")[0].strip()
        head = re.sub(r"（[^）]*）$", "", head).strip()
        match = REF_RE.match(head)
        looks_like_path = ("/" in head or "\\" in head or PATH_LIKE.match(head.split(":")[0]))
        if match and match.group("path") and looks_like_path:
            path = match.group("path").strip()
            line = match.group("line")
            paths.append((path, int(line) if line else None))
            continue
        for token in head.split():
            if token and not PATH_LIKE.match(token):
                anchors.append(token)
    return paths, anchors


def audit_entries(rows, index, fragments, matrix) -> list:
    v1 = v1_operations(index.corpus)
    ts_ops = ts_core_operations(index.corpus)
    known = v1 | ts_ops
    bridge_text = index.corpus.get("src-tauri/src/core_bridge.rs", "")
    directions = matrix_directions(matrix)
    seen = {}
    duplicates = {}
    for number, row in enumerate(rows, 1):
        value = (row.get(COL_ID) or "").strip()
        if value:
            if value in seen:
                duplicates.setdefault(value, [seen[value]]).append(number)
            else:
                seen[value] = number

    titles = {}
    for number, row in enumerate(rows, 1):
        title = (row.get(COL_TITLE) or "").strip()
        titles.setdefault(title, []).append(number)

    records = []
    for number, row in enumerate(rows, 1):
        identifier = (row.get(COL_ID) or "").strip()
        source = (row.get(COL_SOURCE) or "").strip()
        anchor = (row.get(COL_ANCHOR) or "").strip()
        issues = []

        issues.extend(text_issues(identifier))
        issues.extend(text_issues(anchor))
        if identifier in duplicates:
            issues.append("DUPLICATE_ID")

        expected_prefix = "#direction=" if source == "兼容方向" else "#entry="
        if not anchor.startswith(expected_prefix):
            issues.append("ANCHOR_DIRECTION_MISMATCH")
        elif unquote(anchor[len(expected_prefix):]) != identifier:
            issues.append("ANCHOR_TARGET_MISMATCH")

        baseline = []
        matrix_result = None
        if source == "兼容方向":
            platform, _, direction = identifier.partition("/")
            results = directions.get(platform)
            if not results:
                issues.append("PLATFORM_NOT_IN_COMPATIBILITY_MATRIX")
            elif direction not in results:
                issues.append("DIRECTION_NOT_IN_COMPATIBILITY_MATRIX")
            else:
                matrix_result = results[direction]
        else:
            baseline = find_in_fragments(fragments, identifier)
            if not baseline:
                issues.append("ENTRY_NOT_IN_UI_BASELINE")

        formal = (row.get(COL_FORMAL) or "").strip()
        formal_status = "EMPTY"
        formal_text = None
        if formal:
            text, reason = index.resolve(formal)
            if reason is not None:
                formal_status = reason
                issues.append("FORMAL_FILE_" + reason)
            else:
                formal_status = "OK"
                formal_text = text

        candidates = (row.get(COL_CANDIDATES) or "").split()
        unknown = [name for name in candidates
                   if name not in known and name not in bridge_text]
        if unknown:
            issues.append("UNKNOWN_CANDIDATE_COMMAND")
        present = [name for name in candidates if formal_text and name in formal_text]

        refs, anchors = parse_source_refs(row.get(COL_SOURCE_REF, ""))
        ref_findings = []
        for path, line in refs:
            text, reason = index.resolve(path)
            if reason is not None:
                issue = ("SOURCE_REF_FILE_NOT_PRESENT" if reason == "MISSING_FILE"
                         else "SOURCE_REF_" + reason)
                ref_findings.append({"citation": f"{path}:{line}" if line else path, "issue": issue})
                issues.append(issue)
                continue
            if line is not None:
                lines = text.splitlines()
                if line < 1 or line > len(lines):
                    ref_findings.append({"citation": f"{path}:{line}", "issue": "LINE_OUT_OF_RANGE"})
                    issues.append("SOURCE_REF_LINE_OUT_OF_RANGE")
        anchor_findings = []
        for anchor_token in anchors:
            hits = find_in_fragments(fragments, anchor_token)
            anchor_findings.append({"anchor": anchor_token, "found_in_ui_baseline": bool(hits),
                                    "hits": hits[:2]})

        records.append({
            "row": number,
            "id": identifier,
            "source": source,
            "title": (row.get(COL_TITLE) or "").strip(),
            "group": (row.get(COL_GROUP) or "").strip(),
            "prototype_mark": (row.get(COL_PROTOTYPE) or "").strip(),
            "old_page": (row.get(COL_OLD_PAGE) or "").strip(),
            "anchor": anchor,
            "issues": sorted(set(issues)),
            "baseline_hits": baseline,
            "matrix_result": matrix_result,
            "formal_file": formal,
            "formal_status": formal_status,
            "candidates": candidates,
            "unknown_candidates": unknown,
            "candidates_present_in_formal_file": present,
            "source_refs": ref_findings,
            "source_anchors": anchor_findings,
            "title_occurrences": len(titles.get((row.get(COL_TITLE) or "").strip(), [])),
        })
    return records


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--table", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)

    index = FileIndex(args.root)
    fragments = tide_index(args.root)
    matrix = load_matrix(args.root)
    rows = read_table(args.table)
    records = audit_entries(rows, index, fragments, matrix)
    report = {
        "kind": "entries",
        "rows": len(rows),
        "fragments": sorted(fragments),
        "platforms": len(matrix.get("platforms") or []),
        "records": records,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    flagged = sum(1 for record in records if record["issues"])
    print(f"rows {len(rows)} fragments {len(fragments)} platforms {report['platforms']} flagged {flagged}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
