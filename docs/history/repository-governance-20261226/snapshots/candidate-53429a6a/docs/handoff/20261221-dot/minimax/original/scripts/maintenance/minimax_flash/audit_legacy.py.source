"""Audit the four legacy tables (01 OLD, 05 LOG, 06 LOOP, 07 ORDER).

These tables are summaries of earlier rounds. The rule for them is different
from the command table: a summary is not an execution receipt. So this tool
checks what can be checked honestly - the table's own internal consistency, its
cross references to the other tables and to the decision ledger, and whether
the quoted norm text really exists in the authoritative document - and it
never opens the original receipts of another worktree.

Usage:
  python -B -I -S -X utf8 scripts/maintenance/minimax_flash/audit_legacy.py \
      --root <repo> --inputs <H/inputs> --kind old|loop|order|log \
      --out <evidence.json>
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from audit_operations import FileIndex, read_table  # noqa: E402
from audit_entries import text_issues  # noqa: E402

LOOP_DOC = "docs/truth/CLOSED_LOOP_DEFINITION.md"
LEDGER = "DECISION_SUPERSESSION_LEDGER.yaml"

P19_RE = re.compile(r"P19-(\d+)(?:\s*[～~\-–]\s*(\d+))?")
SUP_RE = re.compile(r"SUP-(\d+)")
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
CLONE_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

FROZEN_WORDS = ("冻结", "人工", "外部", "版本", "回退", "不执行")


def find_tables(inputs: Path):
    tables = {}
    for path in sorted(inputs.glob("*.csv")):
        tables[path.name[:2]] = path
    return tables


def read_by_prefix(inputs: Path, prefix: str):
    for path in sorted(inputs.glob(prefix + "-*.csv")):
        return read_table(path)
    return []


def p19_known(value: int, log_ids) -> bool:
    return f"P19-{value}" in log_ids or f"P19-{value:03d}" in log_ids


def sup_known(value: int, ledger_text: str) -> bool:
    return f"SUP-{value:03d}" in ledger_text or f"SUP-{value}" in ledger_text


def expand_groups(text: str) -> list:
    """'A～G' or 'B、C' into the letters it covers."""
    letters = []
    for match in re.finditer(r"([A-G])\s*[～~\-–]\s*([A-G])", text or ""):
        start, end = ord(match.group(1)), ord(match.group(2))
        if end >= start:
            letters.extend(chr(value) for value in range(start, end + 1))
    rest = re.sub(r"[A-G]\s*[～~\-–]\s*[A-G]", "", text or "")
    letters.extend(re.findall(r"[A-G]", rest))
    return sorted(set(letters))


def cross_ids(text: str) -> dict:
    p19 = []
    for match in P19_RE.finditer(text or ""):
        start = int(match.group(1))
        end = int(match.group(2)) if match.group(2) else start
        p19.append((start, end))
    sup = sorted({int(value) for value in SUP_RE.findall(text or "")})
    return {"p19": p19, "sup": sup}


def audit_old(rows, log_ids, ledger_text) -> list:
    records = []
    seen = {}
    for number, row in enumerate(rows, 1):
        identifier = (row.get("组号与职责") or "").strip()
        group = identifier.split()[0] if identifier else ""
        basis = (row.get("更新依据") or "")
        refs = cross_ids(basis)
        issues = []
        issues.extend(text_issues(identifier))
        if identifier in seen:
            issues.append("DUPLICATE_ID")
        else:
            seen[identifier] = number
        missing_p19 = []
        for start, end in refs["p19"]:
            for value in range(start, end + 1):
                if not p19_known(value, log_ids):
                    missing_p19.append(f"P19-{value}")
        missing_sup = []
        for value in refs["sup"]:
            if not sup_known(value, ledger_text):
                missing_sup.append(f"SUP-{value:03d}")
        if missing_p19:
            issues.append("UPDATE_BASIS_P19_NOT_IN_LOG_TABLE")
        if missing_sup:
            issues.append("UPDATE_BASIS_SUP_NOT_IN_LEDGER")
        flags = [word for word in FROZEN_WORDS if word in (identifier + (row.get("本轮判断与下一项验收") or ""))]
        records.append({
            "row": number,
            "id": group or identifier,
            "group": group,
            "title": identifier,
            "timing": (row.get("处理时机建议") or "").strip(),
            "ownership": (row.get("归属") or "").strip(),
            "basis": basis.strip(),
            "decision": (row.get("本轮判断与下一项验收") or "").strip(),
            "history_scope": (row.get("历史已验范围（原文）") or "").strip(),
            "pending": (row.get("当时待核（原文，先看更新）") or "").strip(),
            "p19_refs": [f"P19-{a}" if a == b else f"P19-{a}..P19-{b}" for a, b in refs["p19"]],
            "sup_refs": [f"SUP-{value:03d}" for value in refs["sup"]],
            "missing_p19": missing_p19,
            "missing_sup": missing_sup,
            "flags": flags,
            "issues": sorted(set(issues)),
        })
    return records


def audit_loop(rows, loop_text, entries_rows, command_rows) -> list:
    records = []
    seen = {}
    for number, row in enumerate(rows, 1):
        identifier = (row.get("编号") or "").strip()
        quote = (row.get("规范定位摘录，按主合同全文执行") or "").strip()
        issues = []
        issues.extend(text_issues(identifier))
        if identifier in seen:
            issues.append("DUPLICATE_ID")
        else:
            seen[identifier] = number
        clauses = [part.strip() for part in re.split(r"[，；／/、]", quote) if len(part.strip()) >= 6]
        matched = [part for part in clauses if loop_text and part in loop_text]
        if not loop_text:
            issues.append("CLOSED_LOOP_DOC_NOT_IN_THIS_TREE")
        elif not matched:
            issues.append("QUOTED_NORM_TEXT_NOT_FOUND")
        mentions = []
        for entry in entries_rows:
            blob = " ".join(str(value) for value in entry.values())
            if identifier and identifier in blob:
                mentions.append(entry.get("编号", ""))
        groups = expand_groups((row.get("接入分工") or ""))
        entry_ids = []
        for group in groups:
            entry_ids.extend(entry.get("编号", "") for entry in entries_rows
                             if (entry.get("接入分组") or "") == group)
        commands = sorted({(entry.get("操作名") or "") for entry in command_rows
                           if (entry.get("操作名") or "") in (quote + (row.get("原验收动作") or "")
                                                           + (row.get("新界面需补证") or ""))})
        records.append({
            "row": number,
            "id": identifier,
            "group": (row.get("原分组") or "").strip(),
            "assignment": (row.get("接入分工") or "").strip(),
            "new_evidence": (row.get("新界面需补证") or "").strip(),
            "original_action": (row.get("原验收动作") or "").strip(),
            "quote_clauses": len(clauses),
            "quote_matched": len(matched),
            "quote_sample": matched[:2],
            "entry_cross_ids": mentions[:12],
            "entry_cross_count": len(mentions),
            "assignment_groups": groups,
            "assignment_entry_ids": entry_ids[:12],
            "assignment_entry_count": len(entry_ids),
            "command_cross_ids": commands[:12],
            "issues": sorted(set(issues)),
        })
    return records


def audit_order(rows, log_ids) -> list:
    records = []
    seen = {}
    for number, row in enumerate(rows, 1):
        identifier = (row.get("回合ID") or "").strip()
        order = (row.get("顺序") or "").strip()
        basis = (row.get("后继依据与限制") or "") + " " + (row.get("当时任务与结果") or "")
        refs = cross_ids(basis)
        issues = []
        if identifier in seen:
            issues.append("DUPLICATE_ID")
        else:
            seen[identifier] = number
        if identifier and not CLONE_RE.match(identifier):
            issues.append("TURN_ID_FORMAT")
        if not order.isdigit():
            issues.append("ORDER_NOT_NUMERIC")
        missing = []
        for start, end in refs["p19"]:
            for value in range(start, end + 1):
                if not p19_known(value, log_ids):
                    missing.append(f"P19-{value}")
        if missing:
            issues.append("SUCCESSOR_P19_NOT_IN_LOG_TABLE")
        records.append({
            "row": number,
            "id": identifier,
            "order": order,
            "started": (row.get("开始时间 UTC+8") or "").strip(),
            "status": (row.get("会话回合状态") or "").strip(),
            "task": (row.get("当时任务与结果") or "").strip(),
            "basis": (row.get("后继依据与限制") or "").strip(),
            "p19_refs": [f"P19-{a}" if a == b else f"P19-{a}..P19-{b}" for a, b in refs["p19"]],
            "missing_p19": missing,
            "issues": sorted(set(issues)),
        })
    return records


def audit_log(rows) -> list:
    records = []
    counts = {}
    seen = {}
    for number, row in enumerate(rows, 1):
        stage = (row.get("阶段") or "").strip()
        identifier = (row.get("编号") or "").strip()
        path = (row.get("仓库相对路径") or "").strip()
        old = (row.get("旧登记摘要") or "").strip()
        recomputed = (row.get("本机重算") or "").strip()
        verdict = (row.get("身份核对，非业务通过") or "").strip()
        issues = []
        counts[stage] = counts.get(stage, 0) + 1
        key = f"{stage}/{identifier}"
        if key in seen:
            issues.append("DUPLICATE_ID")
        else:
            seen[key] = number
        if not SHA_RE.match(old) or not SHA_RE.match(recomputed):
            issues.append("DIGEST_FORMAT")
        if old and recomputed and old != recomputed:
            issues.append("DIGEST_MISMATCH")
        if verdict and verdict != "相符":
            issues.append("IDENTITY_VERDICT_" + verdict)
        if path and not path.startswith(".project-local/runs/"):
            issues.append("RECEIPT_PATH_OUTSIDE_RUN_ROOT")
        records.append({
            "row": number,
            "id": identifier,
            "stage": stage,
            "key": key,
            "receipt": path,
            "old_digest": old,
            "recomputed_digest": recomputed,
            "identity_verdict": verdict,
            "issues": sorted(set(issues)),
        })
    return {"records": records, "stage_counts": counts}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--inputs", required=True, type=Path)
    parser.add_argument("--kind", required=True, choices=["old", "loop", "order", "log"])
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)

    index = FileIndex(args.root)
    log_rows = read_by_prefix(args.inputs, "05")
    log_ids = {(row.get("编号") or "").strip() for row in log_rows}
    entries_rows = read_by_prefix(args.inputs, "03")

    if args.kind == "log":
        result = audit_log(log_rows)
        report = {"kind": "log", **result}
    elif args.kind == "old":
        rows = read_by_prefix(args.inputs, "01")
        ledger = ""
        if (Path(args.root) / LEDGER).is_file():
            ledger = (Path(args.root) / LEDGER).read_text(encoding="utf-8")
        report = {"kind": "old", "records": audit_old(rows, log_ids, ledger),
                  "ledger_present": bool(ledger)}
    elif args.kind == "loop":
        rows = read_by_prefix(args.inputs, "06")
        loop_text = ""
        if (Path(args.root) / LOOP_DOC).is_file():
            loop_text = (Path(args.root) / LOOP_DOC).read_text(encoding="utf-8")
        report = {"kind": "loop", "records": audit_loop(rows, loop_text, entries_rows, read_by_prefix(args.inputs, "04")),
                  "loop_doc_present": bool(loop_text)}
    else:
        rows = read_by_prefix(args.inputs, "07")
        report = {"kind": "order", "records": audit_order(rows, log_ids)}

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    records = report["records"]
    flagged = sum(1 for record in records if record["issues"])
    print(f"kind {args.kind} rows {len(records)} flagged {flagged}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
