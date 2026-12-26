"""Read back every cited position in a table and show what is actually there.

The 04 table cites file positions for each command. This tool prints, for every
citation, the cited line as it reads now and the lines in that file that really
mention the operation, so a stale line number can be told apart from a wrong
file.

Usage:
  python -B -I -S -X utf8 scripts/maintenance/minimax_flash/inspect_citations.py \
      --root <repo> --table <04 csv> [--operations op1 op2]
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from audit_operations import FileIndex, read_table, parse_citations  # noqa: E402

COLUMNS = (
    "前端非 api 文件静态字符串命中（不代表调用已到达）",
    "api 适配层字符串命中",
)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--table", required=True, type=Path)
    parser.add_argument("--operations", nargs="*")
    parser.add_argument("--stale-only", action="store_true")
    args = parser.parse_args(argv)

    index = FileIndex(args.root)
    rows = read_table(args.table)
    wanted = set(args.operations or [])
    report = []
    for number, row in enumerate(rows, 1):
        operation = (row.get("操作名") or "").strip()
        if wanted and operation not in wanted:
            continue
        for column in COLUMNS:
            for path, line in parse_citations(row.get(column, "")):
                text, reason = index.resolve(path)
                entry = {
                    "row": number, "operation": operation, "column": column,
                    "citation": f"{path}:{line}" if line else path, "status": reason or "OK",
                }
                if reason is None and line:
                    lines = text.splitlines()
                    entry["cited_text"] = lines[line - 1].strip()[:160] if line <= len(lines) else ""
                    entry["actual_lines"] = [
                        f"{number_}:{value.strip()[:110]}"
                        for number_, value in enumerate(lines, 1)
                        if operation and operation in value
                    ][:6]
                report.append(entry)
    if args.stale_only:
        stale = []
        for entry in report:
            if entry.get("status") != "OK":
                stale.append(entry)
                continue
            cited = entry.get("cited_text", "")
            if entry["operation"] in cited:
                continue
            stale.append(entry)
        report = stale
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
