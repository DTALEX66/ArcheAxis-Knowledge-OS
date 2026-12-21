#!/usr/bin/env python3
"""把批次回验结果落成 Markdown + CSV。

用法:
  python emit_verification_report.py --evidence batch-row-verification.json --out-dir artifacts
"""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
from typing import List

BT = chr(96)


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="批次回验报告导出")
    ap.add_argument("--evidence", required=True)
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args(argv)
    report = json.loads(Path(args.evidence).read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    csv_path = out_dir / "batch-row-verification.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["批次", "抽查项", "key", "level", "引用", "判定", "文件", "说明"])
        for batch in report["detail"]:
            for check in batch["checks"]:
                for ref in check["refs"]:
                    w.writerow([
                        batch["batch"], check["pick"], check["key"], check.get("level", ""),
                        ref["ref"], ref["status"], ref.get("path") or "",
                        ref.get("detail", ""),
                    ])

    counts = report["status_counts"]
    md: List[str] = []
    md.append("# 批次结果回验报告")
    md.append("")
    md.append("本报告回答提示词的要求：" + BT + "每批抽查首、尾及风险最高一项，纠正定位错误" + BT + "。")
    md.append("")
    md.append("做法：把结果行 evidence / negative / gap 三个字段里的每个 "
              + BT + "文件:行号" + BT + " 引用重新对到当前工作树的源文件，逐个判定。")
    md.append("")
    md.append("判定口径：")
    md.append("")
    md.append("- **OK** — 文件存在、行号在范围内，且该行确实含有引用所指的符号或片段。")
    md.append("- **STALE** — 文件存在但行号超出范围（引用漂移）。")
    md.append("- **MISSING** — 文件不存在（引用失效）。")
    md.append("- **UNCHECKED** — 文件与行号都有效，但该行不含可静态判定的符号，不算错。")
    md.append("")
    md.append("## 结果")
    md.append("")
    md.append("- 批次：" + str(report["batches"]) + " 个")
    md.append("- 抽查行：" + str(report["picks_checked"]) + " 行（共 " + str(report["rows_checked"]) + " 行）")
    md.append("- 复核引用：" + str(report["refs_checked"]) + " 处")
    md.append("")
    md.append("| 判定 | 处数 |")
    md.append("| --- | --- |")
    for key in sorted(counts):
        md.append("| " + key + " | " + str(counts[key]) + " |")
    md.append("")
    if report["problems"]:
        md.append("## 发现的问题（需纠正）")
        md.append("")
        for p in report["problems"]:
            md.append("- " + p["batch"] + " / " + p["key"] + " / " + p["field"]
                      + " → " + p["ref"] + "（" + p["status"] + "）")
    else:
        md.append("## 发现的问题")
        md.append("")
        md.append("无。所有被复核的引用都能在当前工作树里对到有效位置。")
    md.append("")
    md.append("## 口径说明")
    md.append("")
    md.append("- 本报告只读不改：没有修改任何已交付的结果 CSV。")
    md.append("- 判据是静态的：能证明" + BT + "引用没有指错" + BT + "，不能证明该行的结论在运行中成立。")
    md.append("- 只复核 evidence / negative / gap 三个字段里的文件行号引用；"
              + "expected / readback / owner 是叙述性字段，不做机械判定。")
    md_path = out_dir / "batch-row-verification.md"
    md_path.write_text("\n".join(md), encoding="utf-8")
    print(json.dumps({"csv": str(csv_path), "md": str(md_path),
                      "problems": len(report["problems"])}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
