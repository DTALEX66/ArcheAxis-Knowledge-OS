"""Historical only: compare table 03 with its rendered Tide-Liquid entry index.

Checks indexed identities, matrix directions, static paths and V1 candidates.
A matching index is not evidence of a functioning business integration.
This frozen table is bound to SUP-042, not the current Sideglass placement.
Use the isolated historical c367 checkout described in
docs/history/20261225-sideglass-supersession/README.md.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
from pathlib import Path
from urllib.parse import unquote

from ..verify_ui_authority import ROOT, verify
from .output import write_json

from .audit_operations import (
    FileIndex, BIDI_CONTROLS, read_table, v1_operations, ts_core_operations,
)

UI_ROOT = ".project-local/archives/frontend-ui"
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
    if not path.is_file() or path.resolve() != path:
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


def tide_index(root: Path) -> tuple[dict, dict]:
    """Use the historical emitted IDs, including generated NEW-01…20."""
    if root.resolve() != ROOT:
        raise ValueError("Run the historical audit in its own SUP-042 checkout")
    registry = ROOT / "docs/current/AAOS-UI-AUTHORITY.json"
    if not registry.is_file() or registry.resolve() != registry:
        raise ValueError("Missing or linked UI authority registry")
    authority = json.loads(registry.read_text(encoding="utf-8"))
    if (not isinstance(authority, dict)
            or authority.get("schema") != "aaos.ui-authority/v1"
            or authority.get("supersession") != "SUP-042"
            or authority.get("version") != "20261221-tide-liquid-r6"):
        raise ValueError(
            "Historical Tide-Liquid table 03 only: use the exact c367 SUP-042 "
            "checkout via docs/history/20261225-sideglass-supersession/README.md; "
            "the current Sideglass discovery placement is a different contract."
        )
    info = verify()
    if info["version"] != "20261221-tide-liquid-r6":
        raise ValueError("Historical Tide-Liquid identity changed during verification")
    records = ROOT / UI_ROOT / "records"
    folder = records / info["version"]
    path = folder / "能力与方向索引.csv"
    if path.resolve() != path or folder.parent != records:
        raise ValueError("Invalid UI index location")
    rows = read_table(path)
    mapping = {row[COL_ID]: row for row in rows}
    if not rows or len(mapping) != len(rows) or "" in mapping:
        raise ValueError("Missing or duplicate UI IDs")
    return info, mapping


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


def audit_entries(rows, index, mapping, matrix) -> list:
    v1 = v1_operations(index.corpus)
    ts_ops = ts_core_operations(index.corpus)
    known = v1 & ts_ops
    # The independent preview IPC is never a V1 CoreOperation.
    preview = "workspace_restore_preview"
    preview_available = (
        'invoke("workspace_restore_preview"' in index.corpus.get("frontend/src/api/workspaceRestore.ts", "")
        and '"/api/v2/workspace/restore/preview"' in index.corpus.get("src-tauri/src/core_bridge.rs", "")
        and preview not in (v1 | ts_ops)
    )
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

        baseline = mapping.get(identifier)
        if baseline is None:
            issues.append("ENTRY_NOT_IN_UI_INDEX")
        else:
            for src, dest in [(COL_TITLE, COL_TITLE), (COL_SOURCE, COL_SOURCE),
                              (COL_ANCHOR, "当前页片段"), ("新版所属环节", "所属环节"),
                              ("画面行为", "具体内容")]:
                if row.get(src) != baseline.get(dest):
                    issues.append("INDEX_MISMATCH_" + src)
            if source == "调研补充" and row.get(COL_SOURCE_REF) != baseline.get("原锚点或版本"):
                issues.append("ROOM_MISMATCH")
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
        separate = [preview] if preview_available and preview in candidates else []
        unknown = [name for name in candidates if name not in known and name not in separate]
        if unknown:
            issues.append("UNKNOWN_CANDIDATE_COMMAND")
        present = [name for name in candidates if formal_text and re.search(r"\b" + re.escape(name) + r"\b", formal_text)]

        refs, anchors = parse_source_refs(row.get(COL_SOURCE_REF, ""))
        ref_findings = []
        for path, line in refs:
            if path == MATRIX and line is None and source == "兼容方向":
                # The matrix was loaded separately and checked by platform and direction.
                continue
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
            "index_match": baseline,
            "matrix_result": matrix_result,
            "formal_file": formal,
            "formal_status": formal_status,
            "candidates": candidates,
            "v2_preview_only": separate,
            "unknown_candidates": unknown,
            "candidates_present_in_formal_file": present,
            "source_refs": ref_findings,
            "source_anchors": anchors,
            "title_occurrences": len(titles.get((row.get(COL_TITLE) or "").strip(), [])),
        })
    return records


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--table", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--strict", action="store_true")
    args = parser.parse_args(argv)

    # Reject the retired audit before enumerating current sources or reading table/CSV.
    try:
        info, mapping = tide_index(args.root)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(2, f"UNVERIFIED: {exc}\n")
    index = FileIndex(args.root)
    matrix = load_matrix(args.root.resolve())
    rows = read_table(args.table)
    records = audit_entries(rows, index, mapping, matrix)
    missing = sorted(set(mapping) - {r["id"] for r in records})
    report = {
        "kind": "entries",
        "rows": len(rows),
        "authority": info,
        "missing": missing,
        "platforms": len(matrix.get("platforms") or []),
        "records": records,
    }
    write_json(args.out, report)
    flagged = sum(1 for record in records if record["issues"])
    print(f"rows {len(rows)} platforms {report['platforms']} missing {len(missing)} flagged {flagged}")
    return int(bool(missing or not rows or (args.strict and flagged)))


if __name__ == "__main__":
    raise SystemExit(main())
