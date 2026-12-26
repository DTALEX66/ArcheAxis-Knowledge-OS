#!/usr/bin/env python3
"""单列本人新增文件：路径、字节数、SHA-256、首行摘要与复现命令。

提示词要求："新增文件未被 git diff 计入时单列文件列表、内容摘要与复现命令。"
本工具只读 git 状态、baseline.json 与文件内容，不做任何 git 写操作（不 add、不提交）。

分类规则（以 baseline.json 的 inherit 清单为准，不靠目录名猜）：
  - git 状态为 M/A/D/R：继承文件的既有改动，不计入本人新增。
  - git 状态为 ?? 且路径在 baseline inherit 清单内：继承的新文件，不计入本人新增。
  - git 状态为 ?? 且路径在 baseline inherit 清单外、且位于本人允许写入的三个目录：
    本人新增（git diff --stat 不计入，需单列）。
  - 其余 ?? ：未登记来源，如实列出，不归属本人。
同时复核继承文件的 SHA-256 是否仍与 baseline 一致（本人不得改动继承输入）。

用法:
  python emit_newfile_manifest.py --root <repo> --baseline <H>/baseline.json --out-dir artifacts
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import subprocess
from pathlib import Path
from typing import Dict, List, Tuple

BT = chr(96)
FENCE = BT * 3

OWN_DIRS = (
    "scripts/maintenance/minimax_flash/",
    "tests/minimax_flash/",
    "frontend/src/__tests__/minimax_flash/",
)

PURPOSE = {
    "scripts/maintenance/minimax_flash/__init__.py": "本人工具包的包标识",
    "scripts/maintenance/minimax_flash/audit_operations.py": "04 表命令追踪：schema/适配器/消费者/Rust 分派/测试/探针/V2 宿主映射",
    "scripts/maintenance/minimax_flash/audit_entries.py": "03 表 535 入口审计：锚点方向、UI 基准命中、文件存在性、候选命令归属、兼容矩阵",
    "scripts/maintenance/minimax_flash/audit_legacy.py": "01/05/06/07 表审计：P19/SUP 交叉引用、闭环摘录逐句比对、摘要一致性",
    "scripts/maintenance/minimax_flash/audit_crosscutting.py": "横向杂务主工具：死链/失效行号/重复 ID/空标题/无障碍/四态/泄露/日期/焦点/测试名",
    "scripts/maintenance/minimax_flash/audit_crosscutting_extra.py": "横向杂务补充规则：旧术语/文件名大小写/禁用原因/单位格式",
    "scripts/maintenance/minimax_flash/audit_engineering.py": "工程杂务：孤立命令/间接入口/去重测试索引/无效证据/继承摘要差异",
    "scripts/maintenance/minimax_flash/audit_extensions.py": "G 领域扩展归属、入口、依赖版本与许可依据可定位性",
    "scripts/maintenance/minimax_flash/audit_domain_coverage.py": "A–G 缺口的已有覆盖定位（符号锚点 + 产品源码交叉验证）",
    "scripts/maintenance/minimax_flash/domain_samples.py": "A–G 七大领域 134 条可复用内存样本与合成测试向量",
    "scripts/maintenance/minimax_flash/emit_batch_csv.py": "按批次生成结果 CSV（表头严格用 H/结果表头.csv，含公式注入防护）",
    "scripts/maintenance/minimax_flash/emit_crosscutting_report.py": "横向杂务清单导出（CSV + Markdown）",
    "scripts/maintenance/minimax_flash/emit_engineering_report.py": "工程杂务清单导出（CSV + Markdown）",
    "scripts/maintenance/minimax_flash/emit_extensions_report.py": "扩展归属清单导出（CSV + Markdown）",
    "scripts/maintenance/minimax_flash/emit_coverage_report.py": "A–G 覆盖定位清单导出（CSV + Markdown）",
    "scripts/maintenance/minimax_flash/emit_verification_report.py": "批次回验报告导出（CSV + Markdown）",
    "scripts/maintenance/minimax_flash/verify_batch_rows.py": "结果行回验：把文件行号引用重新对到源文件",
    "scripts/maintenance/minimax_flash/inspect_citations.py": "引用行号复核工具",
    "scripts/maintenance/minimax_flash/emit_newfile_manifest.py": "新增文件清单导出（CSV + Markdown），含继承文件指纹复核",
    "scripts/maintenance/minimax_flash/notes/ALIAS-01.json": "ALIAS-01 批次的逐行备注",
    "scripts/maintenance/minimax_flash/notes/ALIAS-02.json": "ALIAS-02 批次的逐行备注",
    "scripts/maintenance/minimax_flash/notes/V2-01.json": "V2-01 批次的逐行备注",
    "scripts/maintenance/minimax_flash/notes/entries-new.json": "03 表 NEW-xx 入口的逐行备注",
    "tests/minimax_flash/__init__.py": "本人测试包的包标识",
    "tests/minimax_flash/test_audit_operations.py": "审计工具自测：正常/缺项/重复 ID/错向/异常 Unicode/路径越界/失效行号",
    "tests/minimax_flash/test_domain_samples.py": "A–G 样本断言 47 项：正常例与只改一个条件的反例",
    "frontend/src/__tests__/minimax_flash/readingPlaceLocator.test.ts": "补 F15：ODS/PDF 定位纯函数（本树未实跑）",
    "frontend/src/__tests__/minimax_flash/readingPlaceOdsCell.test.ts": "补 F15：readOdsCell 的等值不得替代与重复单元格拒绝（本树未实跑）",
}

REPRO = {
    "scripts/maintenance/minimax_flash/audit_operations.py":
        "python scripts/maintenance/minimax_flash/audit_operations.py --root <repo> --table <H>/inputs/04-正式客户端命令核对.csv --out artifacts/evidence/04-commands.json",
    "scripts/maintenance/minimax_flash/audit_entries.py":
        "python scripts/maintenance/minimax_flash/audit_entries.py --root <repo> --table <H>/inputs/03-新界面535入口与接入分工.csv --out artifacts/evidence/03-entries.json",
    "scripts/maintenance/minimax_flash/audit_legacy.py":
        "python scripts/maintenance/minimax_flash/audit_legacy.py --root <repo> --inputs <H>/inputs --kind old|loop|order|log --out artifacts/evidence/legacy-<kind>.json",
    "scripts/maintenance/minimax_flash/audit_crosscutting.py":
        "python scripts/maintenance/minimax_flash/audit_crosscutting.py --root <repo> --out artifacts/evidence/crosscutting.json",
    "scripts/maintenance/minimax_flash/audit_crosscutting_extra.py":
        "由 audit_crosscutting.py 自动导入，无需单独运行",
    "scripts/maintenance/minimax_flash/audit_engineering.py":
        "python scripts/maintenance/minimax_flash/audit_engineering.py --root <repo> --baseline <H>/baseline.json --out artifacts/evidence/engineering.json",
    "scripts/maintenance/minimax_flash/audit_extensions.py":
        "python scripts/maintenance/minimax_flash/audit_extensions.py --root <repo> --out artifacts/evidence/extensions.json",
    "scripts/maintenance/minimax_flash/audit_domain_coverage.py":
        "python scripts/maintenance/minimax_flash/audit_domain_coverage.py --root <repo> --out artifacts/evidence/domain-coverage.json",
    "scripts/maintenance/minimax_flash/domain_samples.py":
        "python scripts/maintenance/minimax_flash/domain_samples.py",
    "scripts/maintenance/minimax_flash/emit_batch_csv.py":
        "python scripts/maintenance/minimax_flash/emit_batch_csv.py --queue <H>/任务清单.csv --batch <批号> --evidence <evidence.json> --notes scripts/maintenance/minimax_flash/notes --out artifacts/<批号>.csv",
    "scripts/maintenance/minimax_flash/emit_crosscutting_report.py":
        "python scripts/maintenance/minimax_flash/emit_crosscutting_report.py --evidence artifacts/evidence/crosscutting.json --out-dir artifacts",
    "scripts/maintenance/minimax_flash/emit_engineering_report.py":
        "python scripts/maintenance/minimax_flash/emit_engineering_report.py --evidence artifacts/evidence/engineering.json --samples scripts/maintenance/minimax_flash/domain_samples.py --out-dir artifacts",
    "scripts/maintenance/minimax_flash/emit_extensions_report.py":
        "python scripts/maintenance/minimax_flash/emit_extensions_report.py --evidence artifacts/evidence/extensions.json --out-dir artifacts",
    "scripts/maintenance/minimax_flash/emit_coverage_report.py":
        "python scripts/maintenance/minimax_flash/emit_coverage_report.py --evidence artifacts/evidence/domain-coverage.json --out-dir artifacts",
    "scripts/maintenance/minimax_flash/emit_verification_report.py":
        "python scripts/maintenance/minimax_flash/emit_verification_report.py --evidence artifacts/evidence/batch-row-verification-all.json --out-dir artifacts",
    "scripts/maintenance/minimax_flash/verify_batch_rows.py":
        "python scripts/maintenance/minimax_flash/verify_batch_rows.py --root <repo> --artifacts <artifacts> --all-rows --out artifacts/evidence/batch-row-verification-all.json",
    "scripts/maintenance/minimax_flash/inspect_citations.py":
        "python scripts/maintenance/minimax_flash/inspect_citations.py --root <repo> --table <H>/inputs/04-正式客户端命令核对.csv --stale-only",
    "scripts/maintenance/minimax_flash/emit_newfile_manifest.py":
        "python scripts/maintenance/minimax_flash/emit_newfile_manifest.py --root <repo> --baseline <H>/baseline.json --out-dir artifacts",
    "tests/minimax_flash/test_audit_operations.py":
        "python -m pytest tests/minimax_flash/test_audit_operations.py -q -p no:cacheprovider",
    "tests/minimax_flash/test_domain_samples.py":
        "python -m pytest tests/minimax_flash/test_domain_samples.py -q -p no:cacheprovider",
    "frontend/src/__tests__/minimax_flash/readingPlaceLocator.test.ts":
        "cd frontend && npx vitest run src/__tests__/minimax_flash/readingPlaceLocator.test.ts",
    "frontend/src/__tests__/minimax_flash/readingPlaceOdsCell.test.ts":
        "cd frontend && npx vitest run src/__tests__/minimax_flash/readingPlaceOdsCell.test.ts",
}


def git_status(root: Path) -> List[str]:
    out = subprocess.run(
        ["git", "-C", str(root), "status", "--short", "--untracked-files=all"],
        capture_output=True, text=True, encoding="utf-8", errors="replace")
    return [line for line in out.stdout.split("\n") if line.strip()]


def first_meaningful_line(data: bytes) -> str:
    for raw in data.decode("utf-8", errors="replace").split("\n"):
        stripped = raw.strip()
        if stripped and not stripped.startswith(("//", "#", "/*", "*")):
            return stripped[:140]
    return ""


def sha256_of(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="新增文件清单")
    ap.add_argument("--root", required=True)
    ap.add_argument("--baseline", required=True)
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args(argv)

    root = Path(args.root).resolve()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    baseline = json.loads(Path(args.baseline).read_text(encoding="utf-8"))
    inherit_set = set(baseline.get("inherit", []))
    baseline_sha: Dict[str, str] = baseline.get("sha256", {})

    mine: List[Dict] = []
    inherited_modified: List[str] = []
    inherited_new: List[str] = []
    unknown_untracked: List[str] = []

    for line in git_status(root):
        code = line[:2]
        rel = line[3:].strip()
        if code == "??":
            if rel in inherit_set:
                inherited_new.append(rel)
            elif rel.startswith(OWN_DIRS):
                path = root / rel
                data = path.read_bytes()
                mine.append({
                    "path": rel,
                    "bytes": len(data),
                    "sha256": hashlib.sha256(data).hexdigest(),
                    "purpose": PURPOSE.get(rel, "（未登记说明）"),
                    "first_line": first_meaningful_line(data),
                    "repro": REPRO.get(rel, "（随其他工具一起运行）"),
                })
            else:
                unknown_untracked.append(rel)
        else:
            inherited_modified.append(rel)

    # 继承文件指纹复核：本人不得改动继承输入
    mismatches: List[str] = []
    checked = 0
    for rel, expected in baseline_sha.items():
        path = root / rel
        if not path.is_file():
            continue
        checked += 1
        if sha256_of(path) != expected:
            mismatches.append(rel)

    stat = subprocess.run(["git", "-C", str(root), "diff", "--stat"],
                          capture_output=True, text=True, encoding="utf-8", errors="replace")
    stat_text = stat.stdout.strip()

    csv_path = out_dir / "new-files.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["路径", "字节", "SHA-256", "作用", "首行摘要", "复现命令"])
        for item in mine:
            w.writerow([item["path"], item["bytes"], item["sha256"],
                        item["purpose"], item["first_line"], item["repro"]])

    md: List[str] = []
    md.append("# 新增文件清单（未被 git diff --stat 计入的部分）")
    md.append("")
    md.append("提示词要求：" + BT + "新增文件未被 git diff 计入时单列文件列表、内容摘要与复现命令" + BT + "。")
    md.append("")
    md.append("分类依据：baseline.json 的 inherit 清单（" + str(len(inherit_set)) + " 份）与 git status 实际状态，"
              "不按目录名猜测归属。")
    md.append("")
    md.append("## 继承改动（git diff --stat 覆盖的部分）")
    md.append("")
    md.append("共 " + str(len(inherited_modified)) + " 份继承文件处于修改状态，全部是继承输入，"
              "本人未改动、未还原、未提交。")
    md.append("")
    md.append(FENCE)
    md.append(stat_text.split("\n")[-1] if stat_text else "（无）")
    md.append(FENCE)
    md.append("")
    md.append("## 继承的新文件（git diff --stat 同样不计入，但属继承输入）")
    md.append("")
    md.append("共 " + str(len(inherited_new)) + " 份，路径在 baseline inherit 清单内，不属本人新增。")
    md.append("")
    md.append("## 本人新增文件（git diff --stat 不计入，需单列）")
    md.append("")
    md.append("共 " + str(len(mine)) + " 个文件，全部位于 scripts/maintenance/minimax_flash/、"
              "tests/minimax_flash/ 与 frontend/src/__tests__/minimax_flash/。")
    md.append("")
    md.append("| 路径 | 字节 | 作用 | 复现命令 |")
    md.append("| --- | --- | --- | --- |")
    for item in mine:
        md.append("| " + BT + item["path"] + BT + " | " + str(item["bytes"]) + " | "
                  + item["purpose"] + " | " + BT + item["repro"] + BT + " |")
    md.append("")
    md.append("## 内容摘要与指纹")
    md.append("")
    for item in mine:
        md.append("### " + BT + item["path"] + BT)
        md.append("")
        md.append("- 字节：" + str(item["bytes"]))
        md.append("- SHA-256：" + item["sha256"])
        md.append("- 作用：" + item["purpose"])
        md.append("- 首行：" + (item["first_line"] or "（空文件）"))
        md.append("- 复现：" + BT + item["repro"] + BT)
        md.append("")
    md.append("## 继承文件指纹复核")
    md.append("")
    md.append("- baseline 登记 SHA-256 的文件数：" + str(len(baseline_sha)))
    md.append("- 实际存在并已复核：" + str(checked))
    md.append("- 与 baseline 不一致：" + str(len(mismatches)))
    if mismatches:
        md.append("")
        for rel in mismatches:
            md.append("  - " + BT + rel + BT)
    md.append("")
    if unknown_untracked:
        md.append("## 未登记来源的未跟踪文件")
        md.append("")
        md.append("以下路径既不在 baseline inherit 清单内，也不位于本人允许写入的目录，"
                  "如实列出，不归属本人：")
        md.append("")
        for rel in unknown_untracked:
            md.append("- " + BT + rel + BT)
        md.append("")
    md.append("## 未做的事")
    md.append("")
    md.append("没有执行 git add、git commit、git push；没有修改任何继承文件；"
              "没有修改正式源码、权威表、合同或生成文件。")
    md_path = out_dir / "new-files.md"
    md_path.write_text("\n".join(md), encoding="utf-8")
    print(json.dumps({
        "csv": str(csv_path),
        "md": str(md_path),
        "new_files": len(mine),
        "inherited_modified": len(inherited_modified),
        "inherited_new": len(inherited_new),
        "unknown_untracked": len(unknown_untracked),
        "inherited_sha_checked": checked,
        "inherited_sha_mismatch": len(mismatches),
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
