#!/usr/bin/env python3
"""A-G 七大领域缺口的已有覆盖定位。

提示词要求："若已有完全相同覆盖，写出测试位置并跳过；每个缺口给最小正常例和只改变一个条件的反例。"

本工具只做静态定位：在前端测试语料里按关键词查找与每个缺口主题相关的测试文件与行，
据此把缺口分为 COVERED（已有覆盖，写出位置）、PARTIAL（有相关但未见断言该条件）、GAP（未见覆盖）。

不运行前端测试，不判断测试是否通过。
用法:
  python audit_domain_coverage.py --root <repo> --out artifacts/evidence/domain-coverage.json
"""
from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path
from typing import Dict, List

TEST_DIR = "frontend/src/__tests__"

# gap_id -> (领域, 缺口描述, 关键词组)
# 关键词组里每一项都是一个独立候选词；命中任一即记为相关。
GAPS: Dict[str, Dict[str, object]] = {
    # ---- A 工作台
    "A-EMPTY-LIBRARY": ("A", "空库状态文案", ["空", "尚未导入", "没有原件", "empty"]),
    "A-LIBRARY-NOT-LOCATED": ("A", "有资料未定位", ["定位", "未定位", "核对哪一份"]),
    "A-RESUMABLE": ("A", "可续读位置", ["续读", "继续阅读", "断点", "resume"]),
    "A-CITATION-STALE": ("A", "引用失效", ["引用", "引文", "失效", "stale", "anchor"]),
    "A-SAME-TEXT-DIFFERENT-TIME": ("A", "同名同文异时", ["同名", "同文", "sha256", "不同来源"]),
    "A-EXPIRED-RESTORE-GENERATION": ("A", "过期恢复代次", ["restore_epoch", "恢复代次", "过期", "expired"]),
    "A-FOCUS-RETURN": ("A", "返回后焦点", ["focus", "焦点", "onCloseAutoFocus"]),
    "A-TEXT-UNICODE": ("A", "短标题/长中文/emoji/双向/空值文本", ["emoji", "🌒", "😀", "非 BMP", "non-BMP", "代理对", "surrogate", "组合字符"]),
    "A-DATE-BOUNDARY": ("A", "日期边界", ["日期边界", "闰日", "leap", "纪元", "epoch 时间", "9999"]),
    # ---- B 资料
    "B-SAME-NAME-DIFFERENT-FILE": ("B", "同名异件", ["同名", "original_name"]),
    "B-SAME-BYTES-DIFFERENT-SOURCE": ("B", "同字节异来源", ["sha256", "同一份", "重复"]),
    "B-RETRY-DUPLICATE": ("B", "重试不重复导入", ["重试", "retry", "幂等", "create_request_id"]),
    "B-SRT-TIMECODE": ("B", "SRT/VTT 时码与换行", ["srt", "vtt", "00:00:01", "时码"]),
    "B-UTF8-BOM": ("B", "UTF-8 BOM", ["BOM", "bom", "\\ufeff", "\\uFEFF"]),
    "B-SUPPLEMENT-PAIR": ("B", "代理对与组合字符", ["代理对", "surrogate", "组合字符", "normalize"]),
    "B-POSITION-THREE": ("B", "bytes/字符/UTF-16 三位置", ["UTF-16", "utf16", "utf-16", "charOffset", "char_offset", "字节偏移", "字符偏移"]),
    "B-ODS-MULTI-SHEET": ("B", "ODS 多表", ["ods", "ODS", "sheet", "工作表"]),
    "B-ODS-DUPLICATE-CELL": ("B", "ODS 重复单元格", ["cell", "单元格", "Beta!C14", "odsCellFromPosition"]),
    "B-PDF-PAGE-LINE": ("B", "PDF 页码与页行", ["pdf", "PDF", "页码", "page"]),
    "B-MARKDOWN": ("B", "Markdown 解析", ["markdown", "Markdown", "md"]),
    "B-HTML-LAZY-TEXT": ("B", "HTML 惰性文本", ["html", "HTML", "惰性", "lazy"]),
    "B-JSON-CANVAS": ("B", "JSON Canvas", ["canvas", "Canvas"]),
    "B-MIXED-FAILURE": ("B", "目录混合失败", ["目录", "混合", "部分失败", "vault"]),
    # ---- C 学习
    "C-OBJECT-MAPPING": ("C", "知识→课程→课时→练习→复盘→原课映射", ["course_from_knowledge", "course_list", "learning_items", "复盘", "lesson"]),
    "C-CLASSROOM-VERSION": ("C", "课堂版本差异", ["版本", "version", "陈旧", "stale"]),
    "C-MISSING-PAGE": ("C", "缺失页", ["缺页", "missing", "页码"]),
    "C-STALE-DRAFT": ("C", "陈旧草稿", ["草稿", "draft", "陈旧"]),
    "C-BREAKPOINT": ("C", "断点续学", ["断点", "breakpoint", "续学"]),
    "C-LATE-REPLY": ("C", "延迟回包", ["迟到", "late", "epoch", "过期回包"]),
    "C-SWITCH-COURSE": ("C", "切课", ["切课", "switch", "未保存"]),
    "C-REVOKED": ("C", "撤权", ["撤权", "revoked", "撤回", "revoke"]),
    "C-ELEVEN-SCENARIOS": ("C", "11 种教学情境与 F01-F26 交集", ["教学情境", "教学场景", "F01", "情境"]),
    # ---- D 研究
    "D-QUESTION-HYPOTHESIS": ("D", "问题/假设/方法/支持/反证/分歧/未决/来源/依据", ["hypothes", "假设", "counterevidence", "反证", "unresolved", "未决"]),
    "D-HISTORY-VERSION": ("D", "历史版本", ["历史", "historical", "版本"]),
    "D-SAME-DOMAIN-MIRROR": ("D", "同域镜像", ["镜像", "mirror"]),
    "D-CROSS-DOMAIN-SAME-SOURCE": ("D", "不同域同源", ["跨域", "同源"]),
    "D-SAME-TITLE": ("D", "相同标题", ["相同标题", "同名不同", "标题相同"]),
    "D-WRONG-UNIT": ("D", "错单位", ["错单位", "单位不一致", "wrong unit", "单位错误"]),
    "D-V1-V2": ("D", "V1/V2 版本", ["V1 与 V2", "V1/V2", "V1 和 V2", "两个版本"]),
    "D-SAME-CITATION-DIFF-POSITION": ("D", "相同引文不同位置", ["引文", "citation", "位置"]),
    "D-AUTHOR-LOSS": ("D", "署名丢失", ["署名丢失", "署名缺失", "作者丢失", "缺失署名"]),
    "D-CITATION-LOSS": ("D", "引用丢失", ["引用丢失", "引用缺失", "丢失引用"]),
    "D-ODS-BETA-C14": ("D", "ODS Beta!C14 独立样本系列", ["Beta!C14", "odsCellFromPosition", "readOdsCell"]),
    "D-BAY-SRT": ("D", "海湾 SRT 独立样本系列", ["srt", "vtt", "00:00:01"]),
    "D-PDF-SERIES": ("D", "PDF 独立样本系列", ["pdfPageFromPosition", "PdfPage", "pdf"]),
    "D-PRESSURE-LESSON": ("D", "压力课独立样本系列", ["压力", "深压", "复习"]),
    "D-BALANCE-EXPERIMENT": ("D", "天平实验独立样本系列", ["天平", "实验", "experiment"]),
    # ---- E AI 与小栖
    "E-PERMISSION-STATES": ("E", "身份/权限/用途/过期/撤回/重用/迟到/缓存/草稿状态表", ["revoked", "expired", "granted", "grant", "授权", "撤回"]),
    "E-ADOPT-CORRECT": ("E", "提案/候选/采纳/纠正", ["采纳", "adopt", "纠正", "correct"]),
    "E-INDEPENDENT-RETEST": ("E", "独立复测", ["独立复测", "retest", "复测"]),
    "E-RETIRE": ("E", "退役", ["退役", "retire"]),
    "E-CURRENTNESS": ("E", "四处当前性", ["当前性", "currentness", "current"]),
    "E-MIGRATED-QUESTION": ("E", "原题与迁移题身份", ["迁移", "migrat"]),
    "E-FAILURE-NOT-MIXED": ("E", "失败统计不混入成功", ["失败统计", "不混入", "统计不"]),
    # ---- F 设置
    "F-SEVEN-SECTIONS": ("F", "7 个设置区", ["设置", "Settings"]),
    "F-DEMO-PRODUCT-PURPOSE": ("F", "演示用途与正式六用途、fast/deep", ["演示", "demo", "fast", "deep", "用途"]),
    "F-ADDRESS-NORMALIZE": ("F", "本地地址标准化/协议/IPv4/IPv6", ["127.0.0.1", "localhost", "::1", "ipv6", "地址"]),
    "F-SAME-NAME-DIFF-CREDENTIAL": ("F", "同名模型不同凭据", ["同名", "credential", "凭据"]),
    "F-BUDGET-LIMIT": ("F", "预算与限额", ["预算", "budget", "限额", "max_tokens"]),
    "F-TIMEOUT-CANCEL": ("F", "超时与取消", ["超时", "timeout", "取消", "cancel"]),
    "F-OUT-OF-ORDER": ("F", "乱序回包", ["乱序", "out of order", "epoch", "迟到"]),
    "F-EMPTY-DIR": ("F", "空目录", ["空目录", "目录为空", "没有找到模型", "no models found", "未找到任何模型"]),
    "F-CONFIG-REVISION": ("F", "配置修订", ["修订", "revision"]),
    "F-BACKUP-RESTORE": ("F", "备份/恢复与隐私文案", ["备份", "backup", "恢复", "restore", "隐私"]),
    # ---- G 交接与扩展
    "G-PROPOSAL-FIELDS": ("G", "提案字段与元数据正文分离", ["proposal", "提案", "metadata"]),
    "G-EXPIRED": ("G", "过期", ["过期", "expired"]),
    "G-WORKSPACE-MISMATCH": ("G", "工作区错配", ["workspace", "工作区", "mismatch"]),
    "G-VERSION-MISMATCH": ("G", "版本错配", ["版本", "version"]),
    "G-PERMISSION-NOT-INHERITED": ("G", "权限不能继承", ["权限", "授权", "继承"]),
    "G-EXTENSION-OWNERSHIP": ("G", "扩展归属/入口/退路/依赖版本/许可文件可定位", ["扩展", "extension", "许可", "LICENSE"]),
}


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def collect_tests(root: Path) -> List[Path]:
    base = root / TEST_DIR
    if not base.is_dir():
        return []
    out: List[Path] = []
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = [d for d in dirnames if d not in {"node_modules", "__pycache__"}]
        for name in filenames:
            if ".test." in name and name.endswith((".ts", ".tsx")):
                out.append(Path(dirpath) / name)
    return sorted(out)


# 强标识符：出现在源码里的真实符号名/API 名/常量。
# 用它们做锚点比自然语言词可靠得多——自然语言词在测试语料里极易误命中。
SYMBOL_ANCHORS: Dict[str, List[str]] = {
    "A-EMPTY-LIBRARY": ["sources_list", "source_import", "原件目录", "尚未导入"],
    "A-LIBRARY-NOT-LOCATED": ["未定位", "待确认原件", "chooseSource", "selectSource"],
    "A-RESUMABLE": ["ui_state_read", "reading_place_read", "resume", "续读位置"],
    "A-CITATION-STALE": ["anchor_resolve", "AnchorResolutionDto", "location_status", "STALE", "MISSING"],
    "A-SAME-TEXT-DIFFERENT-TIME": ["sha256", "source_revision"],
    "A-EXPIRED-RESTORE-GENERATION": ["restore_epoch", "workspace_restore_preview", "WORKSPACE_CHANGED"],
    "A-FOCUS-RETURN": ["onCloseAutoFocus", "focus()", "returnFocus", "AaosDialogFocus"],
    "A-TEXT-UNICODE": ["non-BMP", "代理对", "surrogate", "codePointAt", "TextEncoder", "utf-16"],
    "A-DATE-BOUNDARY": ["toLocaleDateString", "toLocaleTimeString", "Intl.DateTimeFormat"],
    "B-SAME-NAME-DIFFERENT-FILE": ["original_name", "source_revision"],
    "B-SAME-BYTES-DIFFERENT-SOURCE": ["sha256", "content_sha256"],
    "B-RETRY-DUPLICATE": ["create_request_id", "idempot", "幂等"],
    "B-SRT-TIMECODE": ["\\.srt", "\\.vtt", "00:00:", "-->", "timecode", "时码", "subtitleLocation"],
    "B-UTF8-BOM": ["BOM", "\\\\ufeff", "\\\\uFEFF", "bom"],
    "B-SUPPLEMENT-PAIR": ["代理对", "surrogate", "组合字符", "normalize", "TextEncoder", "utf-16"],
    "B-POSITION-THREE": ["utf-16", "utf16", "UTF-16", "charOffset", "byteOffset", "codePointAt", "TextEncoder"],
    "B-ODS-MULTI-SHEET": ["odsCellFromPosition", "readOdsCell", "odf_table_cell", "工作表"],
    "B-ODS-DUPLICATE-CELL": ["odsCellFromPosition", "readOdsCell", "odf_table_cell"],
    "B-PDF-PAGE-LINE": ["pdfPageFromPosition", "page_count", "recognised", "页码"],
    "B-MARKDOWN": ["Markdown", "markdown", "text_projection"],
    "B-HTML-LAZY-TEXT": ["HTML", "html", "text_projection", "lazy"],
    "B-JSON-CANVAS": ["canvas", "Canvas", "editor_json"],
    "B-MIXED-FAILURE": ["source_members", "SourceMembersDto", "readable", "refuse", "拒绝"],
    "C-OBJECT-MAPPING": ["course_from_knowledge", "course_list", "course_get", "learning_items", "learning_review"],
    "C-CLASSROOM-VERSION": ["classroom", "课堂", "version", "stale"],
    "C-MISSING-PAGE": ["missing", "缺页", "page"],
    "C-STALE-DRAFT": ["draft", "草稿", "stale"],
    "C-BREAKPOINT": ["breakpoint", "断点", "snapshot", "resume"],
    "C-LATE-REPLY": ["epoch", "stale", "迟到", "late", "serial"],
    "C-SWITCH-COURSE": ["course_id", "切课", "switch"],
    "C-REVOKED": ["revoked", "撤权", "withdraw", "撤回"],
    "C-ELEVEN-SCENARIOS": ["teaching_scenario", "教学场景", "场景 F", "scenario F", "课堂情境"],
    "D-QUESTION-HYPOTHESIS": ["hypothes", "假设", "counterevidence", "反证", "unresolved", "未决", "archeaxis_research"],
    "D-HISTORY-VERSION": ["historical", "历史", "version"],
    "D-SAME-DOMAIN-MIRROR": ["mirror", "镜像"],
    "D-CROSS-DOMAIN-SAME-SOURCE": ["same source", "同源", "cross-domain", "跨域"],
    "D-SAME-TITLE": ["相同标题", "同名不同", "标题相同", "same title"],
    "D-WRONG-UNIT": ["错单位", "单位不一致", "wrong unit", "单位错误", "换算"],
    "D-V1-V2": ["V1 与 V2", "V1/V2", "V1 和 V2", "两个版本", "v1", "v2"],
    "D-SAME-CITATION-DIFF-POSITION": ["citation", "引文", "position", "位置"],
    "D-AUTHOR-LOSS": ["署名丢失", "署名缺失", "作者丢失", "缺失署名", "author"],
    "D-CITATION-LOSS": ["引用丢失", "引用缺失", "丢失引用", "citation_lost", "无引用"],
    "D-ODS-BETA-C14": ["odsCellFromPosition", "readOdsCell", "odf_table_cell"],
    "D-BAY-SRT": ["\\.srt", "00:00:", "subtitleLocation"],
    "D-PDF-SERIES": ["pdfPageFromPosition", "pdf_line"],
    "D-PRESSURE-LESSON": ["压力课", "压力场景", "深压"],
    "D-BALANCE-EXPERIMENT": ["天平实验", "天平", "balance"],
    "E-PERMISSION-STATES": ["revoked", "expired", "granted", "grant", "授权", "撤回", "AssetMachineGrantPanel"],
    "E-ADOPT-CORRECT": ["adopt", "采纳", "correct", "纠正", "correction"],
    "E-INDEPENDENT-RETEST": ["独立复测", "retest", "复测", "machine_retest"],
    "E-RETIRE": ["退役", "retire"],
    "E-CURRENTNESS": ["currentness", "当前性", "stale"],
    "E-MIGRATED-QUESTION": ["迁移", "migrat"],
    "E-FAILURE-NOT-MIXED": ["失败统计", "不混入", "统计不", "mixed", "混"],
    "F-SEVEN-SECTIONS": ["SettingsSpace", "StitchSettingsSpace", "设置"],
    "F-DEMO-PRODUCT-PURPOSE": ["fast", "deep", "演示", "demo", "用途"],
    "F-ADDRESS-NORMALIZE": ["127.0.0.1", "localhost", "::1", "ipv6", "normaliz"],
    "F-SAME-NAME-DIFF-CREDENTIAL": ["credential", "凭据", "model_id", "同名"],
    "F-BUDGET-LIMIT": ["budget", "预算", "max_tokens", "限额"],
    "F-TIMEOUT-CANCEL": ["timeout", "超时", "cancel", "取消", "abort"],
    "F-OUT-OF-ORDER": ["乱序", "out of order", "epoch", "迟到", "stale"],
    "F-EMPTY-DIR": ["空目录", "目录为空", "未找到任何模型", "no models", "models.length"],
    "F-CONFIG-REVISION": ["revision", "修订", "expected_revision"],
    "F-BACKUP-RESTORE": ["backup", "备份", "restore", "恢复", "privacy", "隐私"],
    "G-PROPOSAL-FIELDS": ["proposal", "提案", "metadata", "handoff"],
    "G-EXPIRED": ["expires_at", "过期", "expired"],
    "G-WORKSPACE-MISMATCH": ["workspace_id", "mismatch", "错配", "WORKSPACE_CHANGED"],
    "G-VERSION-MISMATCH": ["version", "版本", "mismatch"],
    "G-PERMISSION-NOT-INHERITED": ["不随", "继承", "inherit", "grant"],
    "G-EXTENSION-OWNERSHIP": ["extension", "扩展", "LICENSE", "许可", "ownership", "归属"],
}


def is_generic(keyword: str) -> bool:
    """过宽的词（如"版本"、"位置"）不能作为覆盖判据，否则会产生大量假阳性。"""
    return len(keyword) <= 2 or keyword in {
        "空", "位置", "版本", "统计", "标题", "署名", "作者", "引用", "引文",
        "错误", "扩展", "许可", "单位", "取消", "目录", "历史", "定位", "重试",
        "草稿", "页码", "markdown", "html", "pdf", "canvas", "demo", "focus",
        "same", "value", "test",
    }


def locate(root: Path, gap_id: str, keywords: List[str]) -> List[Dict]:
    """只在用例名或断言行上判定命中。

    邻近正文容易造成误判（同一文件里 import 段或别的用例都可能出现关键词），
    因此判据收紧为：用例标题命中，或该用例块内出现 expect(...).to*(...) 且同行含关键词。
    """
    hits: List[Dict] = []
    for f in collect_tests(root):
        text = read(f)
        rel = f.relative_to(root).as_posix()
        lines = text.split("\n")
        positions = [m.start() for m in re.finditer(
            r"\b(?:it|test)\s*\(\s*[\"'\x60]", text)]
        titles = list(re.finditer(
            r"\b(?:it|test)\s*\(\s*[\"'\x60]([^\"'\x60]{3,200})[\"'\x60]", text))
        for idx, m in enumerate(titles):
            title = m.group(1)
            start = m.start()
            end = positions[idx + 1] if idx + 1 < len(positions) else len(text)
            block = text[start:end]
            title_hit = any(kw in title for kw in keywords if not is_generic(kw))
            assert_hit = False
            if not title_hit:
                # 断言行匹配极易假阳性（一个通用 expect 行能命中多个不相关缺口），
                # 因此只接受"锚点紧邻 expect"且锚点长度 >= 4 的强匹配。
                for raw in block.split("\\n"):
                    if "expect(" not in raw:
                        continue
                    for kw in keywords:
                        if is_generic(kw) or len(kw) < 4:
                            continue
                        if kw in raw:
                            assert_hit = True
                            break
                    if assert_hit:
                        break
            if not (title_hit or assert_hit):
                continue
            hits.append({
                "file": rel,
                "line": text.count("\\n", 0, start) + 1,
                "title": title,
                "matched_by": "title" if title_hit else "assertion",
            })
    return hits


def scan(root: Path) -> Dict:
    result: List[Dict] = []
    # 现行产品源码语料：用于确认锚点符号真实存在于产品代码里
    source_corpus = ""
    for rel_dir in ("frontend/src", "src-tauri/src"):
        base = root / rel_dir
        if not base.is_dir():
            continue
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = [d for d in dirnames if d != "__tests__"]
            for name in filenames:
                if name.endswith((".ts", ".tsx", ".rs")):
                    source_corpus += read(Path(dirpath) / name) + "\\n"

    for gap_id, (domain, desc, keywords) in GAPS.items():
        anchors = SYMBOL_ANCHORS.get(gap_id, [])
        # 只保留在产品源码里真实存在的锚点，避免"测试里写了字面量"式假阳性
        real_anchors = [a for a in anchors if a in source_corpus]
        hits = locate(root, gap_id, anchors)
        if not real_anchors:
            status = "NEEDS_REVIEW"
        elif hits:
            # 只作候选定位，最终是否"完全相同覆盖"由人工读代码判定
            status = "CANDIDATE"
        else:
            status = "GAP"
        result.append({
            "gap_id": gap_id,
            "domain": domain,
            "description": desc,
            "keywords": keywords,
            "anchors": anchors,
            "anchors_in_product_source": real_anchors,
            "status": status,
            "hit_count": len(hits),
            "existing_tests": hits[:8],
        })
    counts: Dict[str, int] = {}
    for row in result:
        counts[row["status"]] = counts.get(row["status"], 0) + 1
    by_domain: Dict[str, Dict[str, int]] = {}
    for row in result:
        d = by_domain.setdefault(row["domain"], {})
        d[row["status"]] = d.get(row["status"], 0) + 1
    for row in result:
        row["note"] = (
            "CANDIDATE=找到主题相关的现有测试位置，需人工读代码确认是否完全覆盖该缺口；"
            "GAP=未见相关测试；NEEDS_REVIEW=判据锚点在产品源码中不存在，无法静态判定"
        )
    return {
        "schema": "archeaxis.mf31.domain-coverage/v1",
        "root": str(root),
        "total_gaps": len(result),
        "counts": counts,
        "by_domain": by_domain,
        "gaps": result,
    }


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="A-G 缺口已有覆盖定位")
    ap.add_argument("--root", required=True)
    ap.add_argument("--out")
    args = ap.parse_args(argv)
    root = Path(args.root).resolve()
    report = scan(root)
    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"total": report["total_gaps"], "counts": report["counts"],
                      "by_domain": report["by_domain"]}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
