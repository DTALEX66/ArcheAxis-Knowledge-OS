#!/usr/bin/env python3
"""AAOS A-G 七大领域的可复用内存样本与合成测试向量。

全部为合成数据，不含任何真实个人资料；不读真实资料、不联网、不装转换器。
每个领域给出：
  - 正常例（minimal happy path）
  - 只改变一个条件的反例（single-condition counterexample）
样本以纯 Python 结构给出，可被 tests/minimax_flash 直接消费。

领域：
  A 工作台状态文案
  B 资料格式与位置三表示
  C 学习对象映射与 11 种教学情境
  D 研究反例与独立样本系列
  E AI 与小栖权限状态表
  F 设置与模型发现
  G 交接与扩展离线反例
"""
from __future__ import annotations

import hashlib
import unicodedata
from typing import Any, Dict, List, Tuple

SCHEMA = "archeaxis.mf31.domain-samples/v1"


# --------------------------------------------------------------------- 通用工具
def utf8_bytes(text: str) -> int:
    return len(text.encode("utf-8"))


def utf16_units(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


def char_count(text: str) -> int:
    return len(text)


def fingerprint(text: str) -> str:
    return "sha256:" + hashlib.sha256(text.encode("utf-8")).hexdigest()


def nfkc(text: str) -> str:
    return unicodedata.normalize("NFKC", text)


# --------------------------------------------------------------- A 工作台状态文案
WORKBENCH_STATES: List[Dict[str, Any]] = [
    {
        "id": "A-EMPTY-LIBRARY",
        "state": "empty_library",
        "title": "资料库还是空的",
        "body": "先导入一份原件，再从这里继续读。",
        "action_label": "导入第一份原件",
        "action_target": "space:intake",
        "focus_after_action": "import_button",
        "empty": True,
        "error": False,
        "retryable": False,
    },
    {
        "id": "A-LIBRARY-NOT-LOCATED",
        "state": "library_not_located",
        "title": "有资料，但还没定位",
        "body": "本机找到 3 份原件，还没确定哪份是你要的。",
        "action_label": "逐份确认",
        "action_target": "space:library",
        "focus_after_action": "first_source_row",
        "empty": False,
        "error": False,
        "retryable": False,
    },
    {
        "id": "A-RESUMABLE",
        "state": "resumable",
        "title": "上次读到第 12 页",
        "body": "《海湾》还剩 8 页没读完，位置已保存。",
        "action_label": "继续阅读",
        "action_target": "reader:current",
        "focus_after_action": "reader_body",
        "empty": False,
        "error": False,
        "retryable": False,
    },
    {
        "id": "A-CITATION-STALE",
        "state": "citation_stale",
        "title": "这条引文的位置已经变了",
        "body": "原文第 4 版之后改过页码，这处引文还指着旧位置。",
        "action_label": "重新定位",
        "action_target": "anchor:resolve",
        "focus_after_action": "anchor_status",
        "empty": False,
        "error": True,
        "retryable": True,
    },
    {
        "id": "A-SAME-TEXT-DIFFERENT-TIME",
        "state": "same_text_different_time",
        "title": "同名同文，但不是同一份",
        "body": "两份文件文字相同，导入时间不同，来源也不同。",
        "action_label": "分别查看来源",
        "action_target": "source_compare",
        "focus_after_action": "source_table",
        "empty": False,
        "error": False,
        "retryable": False,
    },
    {
        "id": "A-EXPIRED-RESTORE-GENERATION",
        "state": "expired_restore_generation",
        "title": "这次恢复已经过期",
        "body": "工作区恢复代次已变，旧视图不再作数。",
        "action_label": "按当前工作区重读",
        "action_target": "workspace:reload",
        "focus_after_action": "workspace_notice",
        "empty": False,
        "error": True,
        "retryable": True,
    },
    {
        "id": "A-FOCUS-RETURN",
        "state": "focus_return",
        "title": "返回后焦点回到原来的位置",
        "body": "关闭面板后焦点回到触发它的按钮，不会跳到页面顶部。",
        "action_label": "",
        "action_target": "",
        "focus_after_action": "trigger_button",
        "empty": False,
        "error": False,
        "retryable": False,
    },
]

WORKBENCH_TEXT_CASES: List[Dict[str, Any]] = [
    {"id": "TXT-SHORT", "value": "海湾", "note": "短标题"},
    {"id": "TXT-LONG-CN", "value": "一个非常长的中文标题" * 12, "note": "长中文，超出常见标题栏宽度"},
    {"id": "TXT-EMOJI", "value": "🧭 海湾 🧭", "note": "含 emoji，代理对"},
    {"id": "TXT-BIDI", "value": "مرحبا 海湾 שלום", "note": "双向文本混排"},
    {"id": "TXT-EMPTY", "value": "", "note": "空值"},
    {"id": "TXT-BLANK", "value": "   ", "note": "全空白（应等同空值处理）"},
    {"id": "TXT-ZERO-WIDTH", "value": "海\u200b湾", "note": "零宽字符，可能让去重与搜索失配"},
    {"id": "TXT-COMBINING", "value": "e\u0301clair", "note": "组合字符，NFC/NFKC 归一化前后不同"},
]

WORKBENCH_DATE_BOUNDARIES = [
    {"id": "DATE-EPOCH", "iso": "1970-01-01T00:00:00Z", "note": "Unix 纪元边界"},
    {"id": "DATE-9999", "iso": "9999-12-31T23:59:59Z", "note": "上界"},
    {"id": "DATE-LEAP", "iso": "2024-02-29T12:00:00Z", "note": "闰日"},
    {"id": "DATE-NONLEAP", "iso": "2023-02-29T12:00:00Z", "note": "非闰年的 2 月 29 日，应被判为无效日期"},
    {"id": "DATE-ZONE", "iso": "2026-03-01T00:00:00+08:00", "note": "带时区偏移"},
]


# --------------------------------------------- B 资料：格式样本与位置三表示
MATERIAL_FORMATS: List[Dict[str, Any]] = [
    {"id": "FMT-SRT", "name": "SubRip", "extension": ".srt", "byte_order_mark": False, "newline": "CRLF",
     "position_basis": "字符", "notes": "时码 00:00:01,000；换行为 CRLF"},
    {"id": "FMT-VTT", "name": "WebVTT", "extension": ".vtt", "byte_order_mark": True, "newline": "LF",
     "position_basis": "字符", "notes": "开头 WEBVTT，UTF-8 BOM"},
    {"id": "FMT-MD", "name": "Markdown", "extension": ".md", "byte_order_mark": False, "newline": "LF",
     "position_basis": "字符", "notes": "标题层级与列表"},
    {"id": "FMT-HTML", "name": "HTML", "extension": ".html", "byte_order_mark": False, "newline": "LF",
     "position_basis": "字节", "notes": "惰性文本：标签不计入文本位置"},
    {"id": "FMT-JSON", "name": "JSON Canvas", "extension": ".canvas", "byte_order_mark": False, "newline": "LF",
     "position_basis": "字符", "notes": "节点数组，位置指节点内字符"},
    {"id": "FMT-ODS", "name": "OpenDocument Spreadsheet", "extension": ".ods", "byte_order_mark": False,
     "newline": "n/a", "position_basis": "字节", "notes": "多表；位置指单元格地址，不适用字符偏移"},
    {"id": "FMT-PDF", "name": "PDF", "extension": ".pdf", "byte_order_mark": False, "newline": "n/a",
     "position_basis": "字节", "notes": "位置指页码与页内行号，不适用字符偏移"},
]


class Position:
    """bytes / 字符 / UTF-16 三种位置表示，彼此不可互换。"""

    def __init__(self, text: str, byte_offset: int = 0, char_offset: int = 0, utf16_offset: int = 0) -> None:
        self.text = text
        self.byte_offset = byte_offset
        self.char_offset = char_offset
        self.utf16_offset = utf16_offset

    def as_dict(self) -> Dict[str, int]:
        return {
            "bytes": self.byte_offset,
            "characters": self.char_offset,
            "utf16_units": self.utf16_offset,
        }

    def same_place(self, other: "Position") -> bool:
        return (self.byte_offset == other.byte_offset
                and self.char_offset == other.char_offset
                and self.utf16_offset == other.utf16_offset)


def position_of(text: str, index: int) -> Position:
    prefix = text[:index]
    return Position(text, utf8_bytes(prefix), char_count(prefix), utf16_units(prefix))


MATERIAL_COUNTEREXAMPLES: List[Dict[str, Any]] = [
    {
        "id": "B-SAME-NAME-DIFFERENT-FILE",
        "kind": "同名异件",
        "condition": "两个文件 original_name 相同，sha256 不同",
        "expect": "按 sha256 视为两份不同原件；不得按名称合并",
        "fingerprint": fingerprint("海湾"),
    },
    {
        "id": "B-SAME-BYTES-DIFFERENT-SOURCE",
        "kind": "同字节异来源",
        "condition": "sha256 相同，source_id 与 imported_at 不同",
        "expect": "内容相同但来源不同；不得因内容相同而覆盖来源记录",
        "fingerprint": fingerprint("identical bytes"),
    },
    {
        "id": "B-RETRY-DUPLICATE",
        "kind": "重试",
        "condition": "同一导入请求重放两次",
        "expect": "第二次不得产生第二份原件；按 create_request_id 幂等",
        "fingerprint": fingerprint("retry"),
    },
    {
        "id": "B-BOM-SRT",
        "kind": "UTF-8 BOM",
        "condition": "SRT 首字节为 EF BB BF",
        "expect": "BOM 不计入正文位置偏移，也不进入首条字幕文本",
        "fingerprint": fingerprint("\ufeff1\n00:00:01,000 --> 00:00:02,000\n你好\n"),
    },
    {
        "id": "B-SUPPLEMENT-PAIR",
        "kind": "代理对与组合字符",
        "condition": "含 emoji（代理对）与 e+组合尖音符",
        "expect": "UTF-16 偏移与字符偏移不相等；三种位置必须分别记录",
        "fingerprint": fingerprint("🧭 e\u0301clair"),
    },
    {
        "id": "B-ODS-MULTI-SHEET",
        "kind": "ODS 多表",
        "condition": "含 Beta 与 Gamma 两个表",
        "expect": "位置按表名+单元格地址记录，不能跨表共用一个线性偏移",
        "fingerprint": fingerprint("Beta!C14"),
    },
    {
        "id": "B-ODS-DUPLICATE-CELL",
        "kind": "ODS 重复单元格",
        "condition": "同一地址被重复写入",
        "expect": "取最后一次写入；重复必须被记录而不是静默丢弃",
        "fingerprint": fingerprint("Beta!C14"),
    },
    {
        "id": "B-PDF-PAGE-LINE",
        "kind": "PDF 页码与页行",
        "condition": "第 3 页第 12 行",
        "expect": "位置为页码+页内行号，不是全文字符偏移",
        "fingerprint": fingerprint("pdf page 3 line 12"),
    },
    {
        "id": "B-HTML-LAZY-TEXT",
        "kind": "HTML 惰性文本",
        "condition": "标签与实体不计入可见文本",
        "expect": "文本投影不含标签；字节位置与字符位置分别保留",
        "fingerprint": fingerprint("<p>海湾</p>"),
    },
    {
        "id": "B-MIXED-FAILURE",
        "kind": "目录混合失败",
        "condition": "一个目录里 3 个成员成功、1 个拒绝",
        "expect": "每个成员单独报告成功或拒绝原因，不因部分失败而整体报错",
        "fingerprint": fingerprint("mixed directory"),
    },
]


# --------------------------------------- C 学习：对象映射与 11 种教学情境
LEARNING_OBJECT_CHAIN = ["knowledge", "course", "lesson", "exercise", "review", "source"]

LEARNING_SCENARIOS: List[Dict[str, Any]] = [
    {"id": "T01", "name": "首次讲解", "needs": ["knowledge"], "readback": "学习目标出现在课程开头"},
    {"id": "T02", "name": "概念澄清", "needs": ["knowledge"], "readback": "同一概念给出两种解释"},
    {"id": "T03", "name": "分层递进", "needs": ["knowledge", "course"], "readback": "难度逐层上升"},
    {"id": "T04", "name": "例题示范", "needs": ["exercise"], "readback": "示范步骤可回读"},
    {"id": "T05", "name": "刻意练习", "needs": ["exercise"], "readback": "练习失败不扣已掌握"},
    {"id": "T06", "name": "错题订正", "needs": ["review"], "readback": "订正后旧记录保留"},
    {"id": "T07", "name": "间隔复习", "needs": ["review"], "readback": "复习间隔按事件推进"},
    {"id": "T08", "name": "记忆巩固", "needs": ["knowledge", "review"], "readback": "记忆项可被撤回"},
    {"id": "T09", "name": "迁移应用", "needs": ["course"], "readback": "迁移题保留来源"},
    {"id": "T10", "name": "项目式学习", "needs": ["course", "source"], "readback": "项目证据可回读原件"},
    {"id": "T11", "name": "同伴互评", "needs": ["review"], "readback": "互评记录与人可区分"},
    {"id": "T12", "name": "课内精讲", "needs": ["course", "lesson"], "readback": "课时正文与页码可回读"},
]

LEARNING_FAILURES: List[Dict[str, Any]] = [
    {"id": "C-CLASSROOM-VERSION", "condition": "课堂版本比本机新", "expect": "显示版本落后，不静默采用任一方"},
    {"id": "C-MISSING-PAGE", "condition": "课时缺第 3 页", "expect": "标记缺页并给出阅读退路"},
    {"id": "C-STALE-DRAFT", "condition": "草稿基于旧版本", "expect": "保留草稿并要求显式采用"},
    {"id": "C-BREAKPOINT", "condition": "从中断点续学", "expect": "断点指向课时与块，不是页面顶部"},
    {"id": "C-LATE-REPLY", "condition": "迟到回包", "expect": "迟到回包按 epoch 丢弃"},
    {"id": "C-SWITCH-COURSE", "condition": "切课未保存", "expect": "先提示再切换，不丢草稿"},
    {"id": "C-REVOKED", "condition": "权限被撤回", "expect": "撤权后不再显示受限内容"},
]


# ------------------------------------------- D 研究：反例与独立样本系列
RESEARCH_COUNTEREXAMPLES: List[Dict[str, Any]] = [
    {"id": "R-SAME-DOMAIN-MIRROR", "kind": "同域镜像", "expect": "镜像来源单独登记，不与原站合并"},
    {"id": "R-CROSS-DOMAIN-SAME-SOURCE", "kind": "不同域同源", "expect": "跨域同源需人工判断，默认分开"},
    {"id": "R-SAME-TITLE", "kind": "相同标题", "expect": "标题不构成同一对象，必须靠标识与指纹"},
    {"id": "R-WRONG-UNIT", "kind": "错单位", "expect": "单位错误按不匹配处理，不静默换算"},
    {"id": "R-V1-V2", "kind": "V1/V2 版本", "expect": "两个版本是两条记录，不是覆盖"},
    {"id": "R-SAME-CITATION-DIFF-POSITION", "kind": "相同引文不同位置", "expect": "同引文不同位置分别登记"},
    {"id": "R-AUTHOR-LOSS", "kind": "署名丢失", "expect": "署名缺失显式标记，不用标题顶替"},
    {"id": "R-CITATION-LOSS", "kind": "引用丢失", "expect": "引用缺失显式标记，不静默丢弃"},
]

# 五个独立样本系列：每个系列自成一体，不合并成一次通过
RESEARCH_SERIES: List[Dict[str, Any]] = [
    {"id": "ODS-BETA-C14", "name": "ODS Beta!C14", "independent": True, "note": "Beta 表 C14 单元格，位置按表名+地址"},
    {"id": "BAY-SRT", "name": "海湾 SRT", "independent": True, "note": "字幕时码与换行，BOM 与 CRLF 变体各自成例"},
    {"id": "PDF-PAGES", "name": "PDF 页码页行", "independent": True, "note": "位置为页码+页内行号"},
    {"id": "PRESSURE-LESSON", "name": "压力课", "independent": True, "note": "课堂版本与断点续学"},
    {"id": "BALANCE-EXPERIMENT", "name": "天平实验", "independent": True, "note": "假设-方法-反证链"},
]


# ------------------------------------------ E AI 与小栖：权限状态表与身份
AI_PERMISSION_STATES: List[Dict[str, Any]] = [
    {"id": "AI-PROPOSED", "state": "proposed", "human_decision_required": True, "usable": False,
     "note": "提案，仅候选"},
    {"id": "AI-CANDIDATE", "state": "candidate", "human_decision_required": True, "usable": False,
     "note": "候选，未采纳"},
    {"id": "AI-ADOPTED", "state": "adopted", "human_decision_required": False, "usable": True,
     "note": "人工采纳后方可使用"},
    {"id": "AI-CORRECTED", "state": "corrected", "human_decision_required": False, "usable": True,
     "note": "纠正后保留原记录"},
    {"id": "AI-INDEPENDENT-RETEST", "state": "independent_retest", "human_decision_required": True,
     "usable": False, "note": "独立复测，不得由原答案自证"},
    {"id": "AI-RETIRED", "state": "retired", "human_decision_required": False, "usable": False,
     "note": "退役，历史仍可回读"},
    {"id": "AI-EXPIRED", "state": "expired", "human_decision_required": False, "usable": False,
     "note": "过期授权不可再用"},
    {"id": "AI-REVOKED", "state": "revoked", "human_decision_required": False, "usable": False,
     "note": "撤回，已发出的包不被远程删除"},
    {"id": "AI-REUSED", "state": "reused", "human_decision_required": False, "usable": True,
     "note": "重用同一授权，不等于新建"},
    {"id": "AI-LATE", "state": "late", "human_decision_required": False, "usable": False,
     "note": "迟到回包，按 epoch 丢弃"},
    {"id": "AI-CACHED", "state": "cached", "human_decision_required": False, "usable": True,
     "note": "缓存命中需标注来自缓存"},
    {"id": "AI-DRAFT-SAVED", "state": "draft_saved", "human_decision_required": False, "usable": False,
     "note": "草稿已保存但未提交"},
]

COMPANION_IDENTITY_CHECKS: List[Dict[str, Any]] = [
    {"id": "XIAOQI-ORIGINAL-VS-MIGRATED", "condition": "迁移题与原题内容相同但编号不同",
     "expect": "视为两道题；统计不合并"},
    {"id": "XIAOQI-FAILURE-NOT-MIXED", "condition": "失败统计与成功统计同表",
     "expect": "失败不得混入成功计数"},
    {"id": "XIAOQI-NO-SELF-SIGN", "condition": "自己给自己的输出评分",
     "expect": "不得代签独立盲评"},
]


# ----------------------------------------------------- F 设置与模型发现
SETTINGS_SECTIONS: List[str] = ["模型与凭据", "能力开关", "界面与显示", "资料与导入", "同步与导出",
                                "隐私与本地数据", "高级与诊断"]

SETTINGS_PURPOSES: List[Dict[str, Any]] = [
    {"id": "demo", "label": "演示用途", "fast": "fast", "deep": "deep", "product": False},
    {"id": "product", "label": "正式用途", "fast": "fast", "deep": "deep", "product": True},
]

ADDRESS_CASES: List[Dict[str, Any]] = [
    {"id": "ADDR-LOCAL", "raw": "localhost:11434", "expect_protocol": "http", "expect_host": "localhost",
     "expect_port": 11434},
    {"id": "ADDR-IPV4", "raw": "127.0.0.1:8080", "expect_protocol": "http", "expect_host": "127.0.0.1",
     "expect_port": 8080},
    {"id": "ADDR-IPV6", "raw": "[::1]:8080", "expect_protocol": "http", "expect_host": "::1",
     "expect_port": 8080},
    {"id": "ADDR-HTTPS", "raw": "https://api.example.com/v1", "expect_protocol": "https",
     "expect_host": "api.example.com", "expect_port": None},
    {"id": "ADDR-NO-PORT", "raw": "http://localhost", "expect_protocol": "http", "expect_host": "localhost",
     "expect_port": None},
    {"id": "ADDR-SAME-NAME-DIFF-CREDENTIAL", "raw": "http://localhost:8080", "note": "同名模型但凭据引用不同，不能只按地址合并"},
]

MODEL_CONFIG_CASES: List[Dict[str, Any]] = [
    {"id": "CFG-SAME-NAME", "condition": "两个配置同名", "expect": "按 id 区分，不按显示名合并"},
    {"id": "CFG-CRED-REF", "condition": "同一凭据被两个配置引用", "expect": "引用共享，撤回一个不影响另一个"},
    {"id": "CFG-BUDGET", "condition": "预算为 0", "expect": "拒绝发送，不静默按无限处理"},
    {"id": "CFG-LIMIT", "condition": "超过限额", "expect": "拒绝并给出限额说明"},
    {"id": "CFG-TIMEOUT", "condition": "超时", "expect": "标注未确认，原请求保留，不自动重试"},
    {"id": "CFG-CANCEL", "condition": "取消", "expect": "取消态与失败态分开记录"},
    {"id": "CFG-OUT-OF-ORDER", "condition": "回包乱序", "expect": "按 epoch 丢弃迟到回包"},
    {"id": "CFG-EMPTY-DIR", "condition": "模型目录为空", "expect": "提示目录为空，不报成扫描失败"},
    {"id": "CFG-REVISION", "condition": "配置被修订", "expect": "旧修订号写入被拒绝"},
    {"id": "CFG-NO-REAL-FIND", "condition": "点查找", "expect": "只做内存 transport，不触发真实查找"},
]


# ----------------------------------------------- G 交接与扩展离线反例
HANDOFF_PROPOSAL_FIELDS: List[str] = ["proposal_id", "source_scope", "metadata", "body", "created_at",
                                       "expires_at", "workspace_id", "restore_epoch"]

HANDOFF_COUNTEREXAMPLES: List[Dict[str, Any]] = [
    {"id": "H-META-BODY-SPLIT", "condition": "元数据里塞了正文", "expect": "元数据与正文分离，正文不得进元数据"},
    {"id": "H-EXPIRED", "condition": "提案已过期", "expect": "拒绝并说明过期，不静默采用"},
    {"id": "H-WORKSPACE-MISMATCH", "condition": "工作区不匹配", "expect": "拒绝，指出期望与实际"},
    {"id": "H-VERSION-MISMATCH", "condition": "版本不匹配", "expect": "拒绝，列出差异版本"},
    {"id": "H-NO-PERMISSION-INHERIT", "condition": "试图继承授权", "expect": "授权不随交接继承，需重新授予"},
    {"id": "H-UNKNOWN-FIELD", "condition": "含未知字段", "expect": "按未知字段拒绝，不忽略"},
]

EXTENSION_CHECKS: List[Dict[str, Any]] = [
    {"id": "X-OWNERSHIP", "check": "归属可定位", "state": "待核"},
    {"id": "X-ENTRY", "check": "现有入口可定位", "state": "待核"},
    {"id": "X-FALLBACK", "check": "退路可定位", "state": "待核"},
    {"id": "X-DEP-VERSION", "check": "依赖版本可定位", "state": "待核"},
    {"id": "X-LICENSE", "check": "许可文件在仓内可定位", "state": "待核"},
]


def all_samples() -> Dict[str, Any]:
    return {
        "schema": SCHEMA,
        "A_workbench_states": WORKBENCH_STATES,
        "A_text_cases": WORKBENCH_TEXT_CASES,
        "A_date_boundaries": WORKBENCH_DATE_BOUNDARIES,
        "B_formats": MATERIAL_FORMATS,
        "B_counterexamples": MATERIAL_COUNTEREXAMPLES,
        "C_object_chain": LEARNING_OBJECT_CHAIN,
        "C_scenarios": LEARNING_SCENARIOS,
        "C_failures": LEARNING_FAILURES,
        "D_counterexamples": RESEARCH_COUNTEREXAMPLES,
        "D_series": RESEARCH_SERIES,
        "E_permission_states": AI_PERMISSION_STATES,
        "E_companion_checks": COMPANION_IDENTITY_CHECKS,
        "F_sections": SETTINGS_SECTIONS,
        "F_purposes": SETTINGS_PURPOSES,
        "F_addresses": ADDRESS_CASES,
        "F_model_config": MODEL_CONFIG_CASES,
        "G_proposal_fields": HANDOFF_PROPOSAL_FIELDS,
        "G_counterexamples": HANDOFF_COUNTEREXAMPLES,
        "G_extension_checks": EXTENSION_CHECKS,
    }


def main() -> int:
    import json
    print(json.dumps(all_samples(), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
