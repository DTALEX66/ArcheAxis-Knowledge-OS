#!/usr/bin/env python3
"""把 G 领域扩展归属结果落成 Markdown + CSV。

只登记仓内现有依据，不给法律结论。
用法:
  python emit_extensions_report.py --evidence extensions.json --out-dir artifacts
"""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
from typing import List

BT = chr(96)


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="扩展归属清单导出")
    ap.add_argument("--evidence", required=True)
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args(argv)
    report = json.loads(Path(args.evidence).read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    csv_path = out_dir / "extensions.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["扩展", "路径", "存在", "清单文件数", "清单版本", "许可文件数", "许可标识", "入口数", "入口位置"])
        for e in report["extensions"]:
            versions = ";".join(
                m["manifest"] + "=" + m["version"] for m in e["manifest"][:4])
            w.writerow([
                e["extension"], e["path"], "是" if e["present"] else "否",
                len(e["manifest"]), versions, len(e["license_files"]),
                ", ".join(e["license_ids"]), len(e["entry_points"]),
                ";".join(e["entry_points"][:8]),
            ])

    md: List[str] = []
    md.append("# G 领域：扩展归属、入口与许可依据可定位性")
    md.append("")
    md.append("本清单只登记**仓内现有依据**，不给法律结论，不访问其他项目，也不以文档代替授权。")
    md.append("")
    md.append("仓根许可依据：")
    for path in report["repo_license_files"][:8]:
        md.append("- " + BT + path + BT)
    md.append("")
    md.append("仓内出现的许可标识（按文件内容识别）：" + "、".join(report["repo_license_ids"]))
    md.append("")
    md.append("## 各扩展状态")
    md.append("")
    md.append("| 扩展 | 路径 | 清单 | 许可文件 | 许可标识 | 入口数 |")
    md.append("| --- | --- | --- | --- | --- | --- |")
    for e in report["extensions"]:
        md.append("| " + e["extension"] + " | " + BT + e["path"] + BT + " | "
                  + str(len(e["manifest"])) + " | " + str(len(e["license_files"])) + " | "
                  + (", ".join(e["license_ids"]) or "无") + " | " + str(len(e["entry_points"])) + " |")
    md.append("")
    md.append("## 明细")
    md.append("")
    for e in report["extensions"]:
        md.append("### " + e["extension"] + "（" + e["path"] + "）")
        md.append("")
        if not e["present"]:
            md.append("- 目录不存在，无法核对。")
            md.append("")
            continue
        if e["manifest"]:
            md.append("- 清单文件（版本）：")
            for m in e["manifest"][:6]:
                md.append("  - " + BT + m["manifest"] + BT + " = " + m["version"])
        else:
            md.append("- 未找到任何清单文件（package.json / Cargo.toml / pyproject.toml / requirements.txt）。")
        if e["license_files"]:
            md.append("- 许可文件：")
            for p in e["license_files"][:6]:
                md.append("  - " + BT + p + BT)
            md.append("- 识别到的许可标识：" + "、".join(e["license_ids"]))
        else:
            md.append("- **未找到该扩展目录下的许可文件**。")
        if e["readme"]:
            md.append("- 说明文档：" + "、".join(BT + p + BT for p in e["readme"][:3]))
        else:
            md.append("- 未找到该扩展目录下的 README。")
        if e["entry_points"]:
            md.append("- 可定位入口（" + str(len(e["entry_points"])) + " 处）：")
            for p in e["entry_points"][:8]:
                md.append("  - " + BT + p + BT)
        else:
            md.append("- 未找到仓内引用该扩展路径的入口。")
        md.append("")
    md_path = out_dir / "extensions.md"
    md_path.write_text("\n".join(md), encoding="utf-8")
    print(json.dumps({"csv": str(csv_path), "md": str(md_path)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
