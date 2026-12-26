#!/usr/bin/env python3
"""把工程杂务扫描结果落成 CSV + Markdown 清单。

只做格式转换，不新增事实判定。
用法:
  python emit_engineering_report.py --evidence engineering.json --samples <domain_samples.py> --out-dir artifacts
"""
from __future__ import annotations

import argparse
import csv
import importlib.util
import json
import sys
from pathlib import Path
from typing import Dict, List

BT = chr(96)

REPRO_STEPS = [
    ("复现全部横向杂务", "python scripts/maintenance/minimax_flash/audit_crosscutting.py --root <repo> --out artifacts/evidence/crosscutting.json"),
    ("导出横向杂务清单", "python scripts/maintenance/minimax_flash/emit_crosscutting_report.py --evidence artifacts/evidence/crosscutting.json --out-dir artifacts"),
    ("复现工程杂务", "python scripts/maintenance/minimax_flash/audit_engineering.py --root <repo> --baseline <H>/baseline.json --out artifacts/evidence/engineering.json"),
    ("复现孤立命令", "python scripts/maintenance/minimax_flash/audit_operations.py --root <repo> --table <H>/inputs/04-正式客户端命令核对.csv --out artifacts/evidence/04-commands.json"),
    ("复现入口审计", "python scripts/maintenance/minimax_flash/audit_entries.py --root <repo> --table <H>/inputs/03-新界面535入口与接入分工.csv --out artifacts/evidence/03-entries.json"),
    ("跑本人自测", "python -m pytest tests/minimax_flash -q -p no:cacheprovider"),
    ("校验批次结构", "python <H>/queue.py --check <artifacts 绝对路径>"),
]

REGRESSION_GROUPS = [
    ("frontend/src/api/core.ts", "coreCommand 的 DTO 断言与 responseSchemas 登记",
     "改动会影响所有 coreCommand 调用方；至少跑 frontend/src/__tests__/AiAssetContract.test.ts 与 core-contract 相关用例"),
    ("frontend/src/api/uiHost.ts", "V2 宿主只读通道",
     "改动会绕过 workspace/restore_epoch 核对；跑 frontend/src/__tests__/UiHost.test.ts"),
    ("frontend/src/api/characterMemory.ts", "记忆档案读写与核对",
     "改动影响记忆撤回/纠正；跑 frontend/src/__tests__/CharacterMemoryBridge.test.ts"),
    ("frontend/src/spaces/CanonicalLibrarySpace.tsx", "资料库与导出",
     "改动涉及原件保留与导出确认；跑 frontend/src/__tests__/CanonicalLibrarySpace.test.tsx"),
    ("frontend/src/spaces/CanonicalLearningJourneySpace.tsx", "学习旅程与课程",
     "改动影响断点续学与切课；跑 frontend/src/__tests__/CanonicalLearningJourney.test.tsx"),
    ("frontend/src/spaces/CanonicalResearchSpace.tsx", "研究与引文",
     "改动影响来源与依据回读；跑 frontend/src/__tests__/CanonicalResearchSpace.test.tsx"),
    ("frontend/src/components/ModelConfigurationPanel.tsx", "模型发现与凭据",
     "改动影响预算/限额/超时/取消；跑 frontend/src/__tests__/ModelConfiguration*.test.tsx"),
    ("frontend/src/app/App.tsx", "应用外壳与恢复流程",
     "改动影响工作台恢复与焦点；跑 frontend/src/__tests__/App.test.tsx 与 AppDockNavigation.test.tsx"),
]


def safe_cell(value: str) -> str:
    if not value:
        return value
    if value[0] in "=+-@\t\r":
        return "'" + value
    return value


def load_samples(path: str) -> Dict:
    if not path:
        return {}
    spec = importlib.util.spec_from_file_location("mf31_domain_samples", path)
    if spec is None or spec.loader is None:
        return {}
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module.all_samples()


def build_orphan_rows(report: Dict) -> List[List[str]]:
    rows: List[List[str]] = []
    for op in report.get("orphans", []):
        kind = "宿主已接线" if op["reachable_via_host"] else "前端无调用点"
        rows.append([
            "孤立命令",
            op["operation"],
            kind,
            op["host_entry"],
            ";".join(op["direct_callers"]) or "（无）",
        ])
    return rows


def build_host_rows(report: Dict) -> List[List[str]]:
    rows: List[List[str]] = []
    for entry in report.get("indirect_entries", []):
        rows.append([
            "间接入口",
            entry["host_operation"],
            entry["maps_to_core"] or "（合同映射为 null，未接核心操作）",
            ";".join(sorted(set(entry["files"]))),
        ])
    for op in report.get("host_operations_without_frontend_call", []):
        rows.append([
            "宿主命令未接前端",
            op,
            "（合同已声明，前端无调用）",
            "",
        ])
    return rows


def build_duplicate_rows(report: Dict) -> List[List[str]]:
    rows: List[List[str]] = []
    for title, locs in report.get("test_index", {}).get("duplicate_titles", {}).items():
        rows.append(["重复用例名", title, str(len(locs)), ";".join(locs)])
    return rows


def build_evidence_rows(report: Dict) -> List[List[str]]:
    rows: List[List[str]] = []
    for e in report.get("invalid_evidence", []):
        rows.append(["无效证据", e["file"] + ":" + str(e["line"]), e["target"], e["reason"]])
    return rows


def build_version_rows(report: Dict) -> List[List[str]]:
    rows: List[List[str]] = []
    for d in report.get("version_diff", []):
        rows.append([
            "继承文件差异",
            d["path"],
            d["status"],
            d.get("expected_sha256", "")[:16],
            d.get("actual_sha256", "")[:16],
        ])
    for f in report.get("own_new_files", []):
        rows.append(["本人新增文件", f["path"], "NEW", "", f["sha256"][:16]])
    return rows


DATA_DICTIONARY = [
    ("A_workbench_states", "工作台状态文案：每条给出 title/body/action_label/action_target/focus_after_action 与 empty/error/retryable 三个布尔位"),
    ("A_text_cases", "短标题、长中文、emoji、双向文本、空值、全空白、零宽字符、组合字符八类文本样本"),
    ("A_date_boundaries", "纪元、上界、闰日、非闰年 2 月 29 日（非法）、带时区偏移五个日期边界"),
    ("B_formats", "SRT/VTT/Markdown/HTML/JSON Canvas/ODS/PDF 七种格式，各自标注 BOM、换行与位置基准（字符或字节）"),
    ("B_counterexamples", "同名异件、同字节异来源、重试、BOM、代理对、ODS 多表、ODS 重复单元格、PDF 页行、HTML 惰性文本、目录混合失败十条反例"),
    ("C_object_chain", "knowledge→course→lesson→exercise→review→source 六级对象映射"),
    ("C_scenarios", "教学情境：指令要求 11 种，另补 1 条覆盖 lesson 的课内精讲"),
    ("C_failures", "课堂版本落后、缺页、陈旧草稿、断点、迟到回包、切课、撤权七种失败条件"),
    ("D_counterexamples", "同域镜像、不同域同源、相同标题、错单位、V1/V2、同引文不同位置、署名丢失、引用丢失八条反例"),
    ("D_series", "ODS Beta!C14、海湾 SRT、PDF 页码页行、压力课、天平实验五个互相独立的样本系列"),
    ("E_permission_states", "提案/候选/采纳/纠正/独立复测/退役/过期/撤回/重用/迟到/缓存/草稿已保存十二种权限状态"),
    ("E_companion_checks", "迁移题与原题身份、失败统计不得混入成功、不得自签独立盲评三条小栖检查"),
    ("F_sections", "七个设置区名称"),
    ("F_purposes", "演示用途与正式六用途，及 fast/deep 对应关系"),
    ("F_addresses", "本地地址、IPv4、IPv6、HTTPS、无端口、同名模型不同凭据六种地址样本"),
    ("F_model_config", "同名配置、凭据引用、预算、限额、超时、取消、乱序、空目录、配置修订、不触发真实查找十种条件"),
    ("G_proposal_fields", "交接提案字段清单，含 metadata 与 body 分离项"),
    ("G_counterexamples", "元数据正文混装、过期、工作区错配、版本错配、权限不可继承、未知字段六条反例"),
    ("G_extension_checks", "归属、入口、退路、依赖版本、许可五项扩展检查，全部留为待核"),
]


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="工程杂务清单导出")
    ap.add_argument("--evidence", required=True)
    ap.add_argument("--samples", default="")
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args(argv)
    report = json.loads(Path(args.evidence).read_text(encoding="utf-8"))
    samples = load_samples(args.samples)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    rows: List[List[str]] = []
    rows.extend(build_orphan_rows(report))
    rows.extend(build_host_rows(report))
    rows.extend(build_duplicate_rows(report))
    rows.extend(build_evidence_rows(report))
    rows.extend(build_version_rows(report))

    csv_path = out_dir / "engineering.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["类别", "条目", "状态/映射", "位置或期望摘要", "实际摘要"])
        for row in rows:
            w.writerow([safe_cell(str(x)) for x in row])

    md: List[str] = []
    md.append("# 工程杂务清单（离线静态分析）")
    md.append("")
    md.append("核心操作总数 " + str(report["core_operations"]) + "，其中前端有直调 "
              + str(report["core_operations"] - report["orphan_count"]) + "，"
              + str(report["orphan_count"]) + " 条在前端没有直接调用点。")
    md.append("")
    md.append("## 1. 孤立命令与间接入口")
    md.append("")
    md.append("| 命令 | 状态 | 宿主入口 | 直调方 |")
    md.append("| --- | --- | --- | --- |")
    for op in report["orphans"]:
        md.append("| " + BT + op["operation"] + BT + " | "
                  + ("宿主已接线" if op["reachable_via_host"] else "前端无调用点") + " | "
                  + (op["host_entry"] or "-") + " | "
                  + (";".join(op["direct_callers"]) or "（无）") + " |")
    md.append("")
    md.append("## 2. 去重测试用例索引")
    md.append("")
    md.append("现行产品范围共 " + str(report["test_index"]["total_cases"]) + " 条用例，"
              + str(report["test_index"]["files"]) + " 个测试文件；同名用例 "
              + str(len(report["test_index"]["duplicate_titles"])) + " 组。")
    md.append("")
    for title, locs in report["test_index"]["duplicate_titles"].items():
        md.append("- " + title)
        for loc in locs:
            md.append("  - " + BT + loc + BT)
    md.append("")
    md.append("## 3. 失败可复现步骤")
    md.append("")
    for name, cmd in REPRO_STEPS:
        md.append("- **" + name + "**：" + BT + cmd + BT)
    md.append("")
    md.append("## 4. 按源码路径分组的最小回归建议")
    md.append("")
    for path, what, advice in REGRESSION_GROUPS:
        md.append("- " + BT + path + BT + " — " + what)
        md.append("  - " + advice)
    md.append("")
    md.append("## 5. 样本数据字典")
    md.append("")
    md.append("| 样本集 | 说明 |")
    md.append("| --- | --- |")
    for key, desc in DATA_DICTIONARY:
        md.append("| " + BT + key + BT + " | " + desc + " |")
    if samples:
        md.append("")
        md.append("样本集实际条目数：" + "、".join(
            key + "=" + str(len(value)) for key, value in samples.items()
            if isinstance(value, list)))
    md.append("")
    md.append("## 6. 无效证据清单")
    md.append("")
    for e in report["invalid_evidence"]:
        md.append("- " + BT + e["file"] + ":" + str(e["line"]) + BT + " → " + e["target"] + "（" + e["reason"] + "）")
    md.append("")
    md.append("## 7. 新旧版本差异")
    md.append("")
    diffs = report["version_diff"]
    md.append("继承输入 " + str(len(diffs)) + " 份与 baseline.json 登记摘要的差异："
              + ("全部一致" if not diffs else "存在差异，见 CSV") + "。")
    md.append("")
    md.append("本人新增文件 " + str(len(report["own_new_files"])) + " 个，全部在 "
              + BT + "scripts/maintenance/minimax_flash/" + BT + " 与 " + BT + "tests/minimax_flash/" + BT + " 内。")
    md_path = out_dir / "engineering.md"
    md_path.write_text("\n".join(md), encoding="utf-8")
    print(json.dumps({"csv": str(csv_path), "md": str(md_path), "rows": len(rows)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
