#!/usr/bin/env python3
"""把横向杂务扫描结果落成 CSV + Markdown 清单。

只做格式转换与人工分级标注，不新增事实判定。
用法:
  python emit_crosscutting_report.py --evidence crosscutting.json --out-dir artifacts
"""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
from typing import Dict, List

BT = chr(96)

# 人工分级：每条给出处置类型与建议接手文件
# 直接上屏  = 原文未经脱敏就渲染给用户
# 内部传递  = 错误在模块间传递，未直接渲染
# 待确认    = 静态模式命中但需要读代码判断
DISPOSITION = {
    "frontend/src/adapters/openmaicCourseV2.ts": ("内部传递", "frontend/src/adapters/openmaicCourseV2.ts"),
    "frontend/src/companion/CompanionSession.ts": ("内部传递", "frontend/src/companion/CompanionSession.ts"),
    "frontend/src/components/AiAssetPacketPanel.tsx": ("待确认", "frontend/src/components/AiAssetPacketPanel.tsx"),
    "frontend/src/components/CanvasDocumentPanel.tsx": ("直接上屏", "frontend/src/components/CanvasDocumentPanel.tsx"),
    "frontend/src/components/CollectionPanel.tsx": ("待确认", "frontend/src/components/CollectionPanel.tsx"),
    "frontend/src/components/DeepTutorLearningPanel.tsx": ("直接上屏", "frontend/src/components/DeepTutorLearningPanel.tsx"),
    "frontend/src/components/FileUpload.tsx": ("直接上屏", "frontend/src/components/FileUpload.tsx"),
    "frontend/src/components/H5pContinuationPanel.tsx": ("直接上屏", "frontend/src/components/H5pContinuationPanel.tsx"),
    "frontend/src/components/H5pObservationImport.tsx": ("直接上屏", "frontend/src/components/H5pObservationImport.tsx"),
    "frontend/src/components/JobContent.tsx": ("待确认", "frontend/src/components/JobContent.tsx"),
    "frontend/src/components/ModelConfigurationPanel.tsx": ("待确认", "frontend/src/components/ModelConfigurationPanel.tsx"),
    "frontend/src/components/ProjectHandoffReader.tsx": ("直接上屏", "frontend/src/components/ProjectHandoffReader.tsx"),
    "frontend/src/presentation/importedCourseStorage.ts": ("待确认", "frontend/src/presentation/importedCourseStorage.tsx"),
    "frontend/src/presentation/useRetainedGrant.ts": ("待确认", "frontend/src/presentation/useRetainedGrant.ts"),
    "frontend/src/spaces/CanonicalAiAssetsSpace.tsx": ("待确认", "frontend/src/spaces/CanonicalAiAssetsSpace.tsx"),
    "frontend/src/spaces/CanonicalContextSpace.tsx": ("待确认", "frontend/src/spaces/CanonicalContextSpace.tsx"),
    "frontend/src/spaces/CanonicalExpressionSpace.tsx": ("直接上屏", "frontend/src/spaces/CanonicalExpressionSpace.tsx"),
    "frontend/src/spaces/CanonicalLibrarySpace.tsx": ("直接上屏", "frontend/src/spaces/CanonicalLibrarySpace.tsx"),
    "frontend/src/spaces/CanonicalRelationSpace.tsx": ("直接上屏", "frontend/src/spaces/CanonicalRelationSpace.tsx"),
    "frontend/src/spaces/CanonicalResearchSpace.tsx": ("直接上屏", "frontend/src/spaces/CanonicalResearchSpace.tsx"),
    "frontend/src/spaces/VaultSpace.tsx": ("待确认", "frontend/src/spaces/VaultSpace.tsx"),
    "frontend/src/workspace/WorkspaceController.ts": ("内部传递", "frontend/src/workspace/WorkspaceController.ts"),
}

RULE_LABEL = {
    "dead-link": "死链",
    "external-run-ref": "仓外引用",
    "duplicate-dom-id": "重复 DOM id",
    "empty-title": "空标题",
    "missing-accessible-name": "无障碍名称缺失",
    "missing-ui-state": "缺少加载/错误态",
    "error-leak-risk": "错误原文上屏风险",
    "inconsistent-date-format": "日期单位格式不一致",
    "focus-return-missing": "焦点去向未定义",
    "test-name-mismatch": "测试名与断言不符",
}

CSV_HEADER = ["规则", "路径", "行号", "严重级", "处置类型", "说明", "片段", "建议接手文件"]


def safe_cell(value: str) -> str:
    """防公式注入：= + - @ 开头的值加单引号前缀。"""
    if not value:
        return value
    if value[0] in "=+-@\t\r":
        return "'" + value
    return value


def build_rows(report: Dict) -> List[List[str]]:
    rows: List[List[str]] = []
    for f in report.get("findings", []):
        path = f.get("path", "")
        kind, owner = DISPOSITION.get(path, ("待确认", path))
        rows.append([
            RULE_LABEL.get(f.get("rule", ""), f.get("rule", "")),
            path,
            str(f.get("line", "")),
            f.get("severity", ""),
            kind,
            f.get("detail", ""),
            (f.get("snippet", "") or "").replace("\r", " ").replace("\n", " ")[:300],
            owner,
        ])
    return rows


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="横向杂务清单导出")
    ap.add_argument("--evidence", required=True)
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args(argv)
    report = json.loads(Path(args.evidence).read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    rows = build_rows(report)
    csv_path = out_dir / "crosscutting.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(CSV_HEADER)
        for row in rows:
            w.writerow([safe_cell(str(x)) for x in row])

    counts: Dict[str, int] = {}
    for row in rows:
        counts[row[0]] = counts.get(row[0], 0) + 1

    keep = [r for r in rows if r[0] != "仓外引用"]
    md: List[str] = []
    md.append("# 横向杂务清单（离线静态批查）")
    md.append("")
    md.append("范围：" + BT + "frontend/src" + BT + "、" + BT + "src-tauri/src" + BT + "、" + BT + "scripts" + BT
              + "、" + BT + "docs/current" + BT + "、" + BT + "docs/truth" + BT
              + " 等现行产品代码；历史归档、第三方 upstream 与只读输入归档已排除。")
    md.append("")
    md.append("本清单只做静态模式命中；每条是否成立需读代码确认，未在正式宿主运行。")
    md.append("")
    md.append("## 计数")
    md.append("")
    md.append("| 规则 | 条数 |")
    md.append("| --- | --- |")
    for k in sorted(counts):
        md.append("| " + k + " | " + str(counts[k]) + " |")
    md.append("")
    md.append("## 明细")
    md.append("")
    for r in keep:
        md.append("- **" + r[0] + "** " + BT + r[1] + ":" + r[2] + BT + "（" + r[3] + "，" + r[4] + "）" + r[5])
    md.append("")
    md.append("仓外引用（指向 " + BT + ".project-local" + BT + " 归档或运行产物，本树不可解析）共 "
              + str(counts.get("仓外引用", 0)) + " 条，不计入死链。")
    md_path = out_dir / "crosscutting.md"
    md_path.write_text("\n".join(md), encoding="utf-8")
    print(json.dumps({"csv": str(csv_path), "md": str(md_path), "rows": len(rows), "kept": len(keep)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
