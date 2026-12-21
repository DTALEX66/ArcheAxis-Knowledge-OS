#!/usr/bin/env python3
"""把 A-G 覆盖定位结果落成 CSV + Markdown。

只做格式转换；CANDIDATE 一律标注"需人工确认"，不声称已覆盖。
用法:
  python emit_coverage_report.py --evidence domain-coverage.json --out-dir artifacts
"""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
from typing import Dict, List

BT = chr(96)

STATUS_LABEL = {
    "CANDIDATE": "候选已有覆盖（需人工确认）",
    "GAP": "未见相关测试",
    "NEEDS_REVIEW": "判据锚点不在产品源码，无法静态判定",
}


def safe_cell(value: str) -> str:
    if not value:
        return value
    if value[0] in "=+-@\t\r":
        return "'" + value
    return value


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="A-G 覆盖清单导出")
    ap.add_argument("--evidence", required=True)
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args(argv)
    report = json.loads(Path(args.evidence).read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    csv_path = out_dir / "domain-coverage.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["领域", "缺口 ID", "缺口描述", "状态", "命中数", "产品源码内锚点", "现有测试位置", "用例名"])
        for gap in report["gaps"]:
            locations = " | ".join(
                h["file"] + ":" + str(h["line"]) + " [" + h["matched_by"] + "]"
                for h in gap["existing_tests"])
            titles = " | ".join(h["title"] for h in gap["existing_tests"])
            w.writerow([
                gap["domain"], gap["gap_id"], gap["description"],
                STATUS_LABEL.get(gap["status"], gap["status"]),
                gap["hit_count"],
                ", ".join(gap["anchors_in_product_source"]),
                locations, titles,
            ])

    counts: Dict[str, int] = {}
    by_domain: Dict[str, Dict[str, int]] = {}
    for gap in report["gaps"]:
        counts[gap["status"]] = counts.get(gap["status"], 0) + 1
        d = by_domain.setdefault(gap["domain"], {})
        d[gap["status"]] = d.get(gap["status"], 0) + 1

    md: List[str] = []
    md.append("# A-G 领域缺口与已有覆盖定位")
    md.append("")
    md.append("本清单回答提示词的要求：" + BT + "若已有完全相同覆盖，写出测试位置并跳过" + BT + "。")
    md.append("")
    md.append("重要限制：本工具只做**静态候选定位**。命中只说明测试语料里出现了该主题的符号或关键词，"
              "不等于该测试真的覆盖了这个缺口——是否" + BT + "完全相同覆盖" + BT + "必须由人读代码确认。"
              "因此 CANDIDATE 一律标为" + BT + "需人工确认" + BT + "，不声称已覆盖。")
    md.append("")
    md.append("计数：")
    md.append("")
    for key in sorted(counts):
        md.append("- " + STATUS_LABEL.get(key, key) + "：" + str(counts[key]) + " 条")
    md.append("")
    md.append("| 领域 | " + " | ".join(STATUS_LABEL.get(k, k) for k in sorted(counts)) + " |")
    md.append("| --- |" + " --- |" * len(counts))
    for domain in sorted(by_domain):
        md.append("| " + domain + " | "
                  + " | ".join(str(by_domain[domain].get(k, 0)) for k in sorted(counts)) + " |")
    md.append("")
    md.append("## 未见相关测试（GAP）")
    md.append("")
    for gap in report["gaps"]:
        if gap["status"] != "GAP":
            continue
        md.append("- **" + gap["domain"] + " / " + gap["gap_id"] + "** " + gap["description"])
        md.append("  - 产品源码内可用锚点：" + (", ".join(gap["anchors_in_product_source"]) or "无"))
        md.append("  - 样本侧对应项：" + gap["gap_id"])
    md.append("")
    md.append("## 无法静态判定（NEEDS_REVIEW）")
    md.append("")
    for gap in report["gaps"]:
        if gap["status"] != "NEEDS_REVIEW":
            continue
        md.append("- **" + gap["domain"] + " / " + gap["gap_id"] + "** " + gap["description"]
                  + "（判据锚点未在产品源码中出现，需人工确认缺口是否真实存在）")
    md.append("")
    md.append("## 候选已有覆盖（CANDIDATE，需人工确认）")
    md.append("")
    for gap in report["gaps"]:
        if gap["status"] != "CANDIDATE":
            continue
        md.append("- **" + gap["domain"] + " / " + gap["gap_id"] + "** " + gap["description"]
                  + "（命中 " + str(gap["hit_count"]) + " 处）")
        for h in gap["existing_tests"][:3]:
            md.append("  - " + BT + h["file"] + ":" + str(h["line"]) + BT
                      + " [" + h["matched_by"] + "] " + h["title"])
    md_path = out_dir / "domain-coverage.md"
    md_path.write_text("\n".join(md), encoding="utf-8")
    print(json.dumps({"csv": str(csv_path), "md": str(md_path), "gaps": len(report["gaps"])}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
