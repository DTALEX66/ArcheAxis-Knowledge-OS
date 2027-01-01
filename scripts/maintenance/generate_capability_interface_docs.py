#!/usr/bin/env python3
"""Generate the AAOS capability/interface, future-slot, component-adoption and gap docs.

The 535 positions come from the existing placement manifest. This module never
adds a capability ID, menu or route: it projects the existing status boundaries
and joins them to source files, the capability registry, the supply-chain ledger
and the dated research archive. ``--check`` verifies the generated files are in
sync with their inputs. It proves document generation only, never runtime
qualification.

Run:
    python -B scripts/maintenance/generate_capability_interface_docs.py --check
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import posixpath
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import yaml

# Direct CLI execution starts in scripts/maintenance; tests load this file
# by its path from the repository root.
if __name__ == "__main__" and not __package__:
    from capability_business_positions import POSITIONS, STATUS_LABELS, position_for
else:
    from scripts.maintenance.capability_business_positions import POSITIONS, STATUS_LABELS, position_for

ROOT = Path(__file__).resolve().parents[2]

PLACEMENT = "docs/current/AAOS-CAPABILITY-INTERFACE-PLACEMENT.json"
RESEARCH03 = "reports/history/aaos-research-20261225/03-原535能力与证据边界.json"
RESEARCH_DIR = "reports/history/aaos-research-20261225"
RESEARCH_FUTURE_CSV = "reports/history/aaos-research-20261225/02-未来26项能力逐项对标.csv"
RESEARCH_BLUEPRINT = "reports/history/aaos-research-20261225/05-当前业务与扩展规划/02-未来能力与前端扩展接入蓝图.md"
ATLAS = "docs/truth/CAPABILITY_ATLAS_V2.yaml"
CAPABILITY_MAP = "config/capability-map.v1.json"
SUPPLY = "docs/truth/SUPPLY_CHAIN_LEDGER.json"
ABSORPTION = "docs/current/AAOS-LEARNING-ABSORPTION.json"
COMPAT = "docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json"
UI_PAGES = "frontend/src/presentation/uiPages.ts"
VISUAL_INDEX = "docs/current/AAOS-VISUAL-SOURCE-INDEX.json"

CAP_MD = "docs/current/AAOS-CAPABILITY-INTERFACE-MAP.md"
CAP_CSV = "docs/current/AAOS-CAPABILITY-INTERFACE-MAP.csv"
FUTURE_MD = "docs/current/AAOS-FUTURE-EXTENSION-SLOTS.md"
FUTURE_JSON = "docs/current/AAOS-FUTURE-EXTENSION-SLOTS.json"
COMP_MD = "docs/current/AAOS-COMPONENT-ADOPTION.md"
COMP_CSV = "docs/current/AAOS-COMPONENT-ADOPTION.csv"
UPSTREAM_MD = "docs/current/AAOS-UPSTREAM-FUSION-GAPS.md"
OPEN_GAPS_MD = "docs/current/AAOS-OPEN-GAPS-20261227.md"
RESEARCH_CSV = "docs/current/AAOS-RESEARCH-132-MAPPING.csv"

AS_OF = "2026-12-27"
CANDIDATE = "88593db3d84934e68e2ca112923f530370e81031"
RECEIPT_ANCHOR = "AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227"

# 2026-12-27 local final-verification receipt. These are dated facts, not a
# release qualification; every value is quoted from the receipt named above.
RECEIPT = {
    "as_of": AS_OF,
    "candidate": CANDIDATE,
    "gates": {
        "1 唯一工作区": "PASS",
        "2 历史原字节及恢复": "PASS",
        "3 现行目录与权威": "PASS（现行门）",
        "4 CI、业务、原生与视觉": "FAIL",
        "5 云端身份": "PASS",
        "6 本地清理分类": "PASS（限定范围）",
    },
    "native_views": {"passed": 264, "total": 264,
                     "scope": "已退役的历史验收范围为 1280×800 / 1600×900 / 1920×1080 × 白/黑 × 玻璃/扁平 × 22 页；活动页面、布局、可见提醒、底部可达性自动条件。现行桌面验收仅限 1280×800 默认窗口和 1920×1080 全屏",
                     "state": "原生限定 PASS；非最终视觉签收"},
    "browser_views": {"passed": 264, "total": 264,
                      "scope": "正式 React 模拟桥路由视图；44 个滚动区域通过",
                      "state": "8 个页面出现读取异常；不等同原生或最终验收"},
    "python": {"passed": 536, "failed": 3, "skipped": 2,
               "scope": "旧 63 项与首轮 501 项的并集共 541 项，最近分项记录；含隔离诊断，不是一次全量通过"},
    "action_center_hits": {"hit": 1420, "total": 1432},
    "p19_center_hits_at_1920": {"hit": 11, "total": 14},
    "leaf_execution_qualified": 0,
    "seven_role": "合成后端场景 169 步、28 个重启探针通过；无七类真人回执",
    "model": "仅本机嵌入路径（text-embedding-qwen3-embedding-0.6b，1024 维）有实际运行；P19 预览探针因能力默认开、模型未授权/未绑定而保留 FAIL",
}

FOUR_STATE = {
    "RUNTIME_VERIFIED": "已真实实现（限声明范围）",
    "AUTOMATED_FLOW_VERIFIED": "已真实实现（自动化流程）",
    "UI_ENTRY_ONLY": "部分实现（仅入口/族声明）",
    "PARTIAL": "部分实现",
    "NOT_IMPLEMENTED": "尚未实现",
    "NOT_EXECUTED": "尚未实现（未执行）",
    "REFERENCE_ONLY": "尚未实现（仅参考）",
    "DESIGN_INTENT_ONLY": "尚未实现（仅设计意图）",
    "PLANNED": "未来规划",
}

ALLOWED_STATUSES = tuple(FOUR_STATE)
PAGE_GROUPS = {
    "日常知识": "个人知识工作者（资料、阅读、研究工作台）",
    "人类学习": "学习者与教学者",
    "AI 知识与学习": "AI 知识资产维护者、评测者与任务操作者",
    "资源与完整能力": "高级用户、维护者与资源管理员",
    "系统与可靠性": "全体用户、备份/恢复操作者与维护者",
}
DEFAULT_TARGET = "协作参与者与审阅者"

LEDGER_PACKAGES = [
    ("@floating-ui/", "C061"),
    ("@radix-ui/", "C058"),
    ("@tiptap/", "C057"),
    ("lucide-react", "A054"),
    ("pdfjs-dist", "C001"),
    ("dockview", "C056"),
    ("react-colorful", "C059"),
    ("framer-motion", "C062"),
    ("motion", "C062"),
]

SHARED_COMMANDS = {
    "system_version", "knowledge_ledger_list", "operation_failure_log_append",
    "operation_failure_log_clear", "operation_failure_log_read", "ui_state_read",
}

# ---------------------------------------------------------------------------
# Per-entry page knowledge (static, source-derived presentation metadata).
# ---------------------------------------------------------------------------

FUTURE_DIFF: dict[str, dict[str, str]] = {
    "F01": {
        "slot": "research.sourceProvider", "kind": "Provider/Adapter（拟）",
        "container": "P05 文献与证据 · 公开检索结果区",
        "toolbar": "P05 文献检索区「来源连接器」；未接时不渲染按钮，仅在空态/说明显示未接",
        "objects": "检索协议、来源资格、DOI/摘录、全文可用性、引用与缓存",
        "version": "来源 API 与适配器版本锁定；OpenAlex/Crossref/Zotero 等以实际官方版本为准",
        "permission": "联网检索与来源访问按用途/目的地授权；未授权不发请求；摘要与全文资格分开",
        "fallback": "断网/付费墙/限流/来源不合法：保留已缓存来源与原文链接，明确显示未取得及原因，不伪造结果",
        "uninstall": "移除连接器与缓存索引；保留已存来源、引用与历史回执",
        "migration": "旧引用与已存快照保留；适配器升级不覆盖旧引用；DOI 去重迁移须损失报告",
        "reject_extra": "DESTINATION_NOT_ALLOWED, SOURCE_NOT_LICENSED, RATE_LIMITED, FULLTEXT_UNAVAILABLE, STALE_CITATION",
    },
    "F02": {
        "slot": "research.methodRecord", "kind": "Worker/Adapter（拟）",
        "container": "P05 研究方案与方法 · 方法与数据分析 / 计算笔记和复现，P10/P16 仅引用证据包",
        "toolbar": "P05 研究方案与方法 · 方法与数据分析中的方法记录，未接时不渲染",
        "objects": "方法、变量、单位、算法/环境版本、初始条件、结果、人工 Rubric、版本线",
        "version": "RO-Crate/FAIR 与外部宿主版本锁定；算法与单位版本随记录固定",
        "permission": "本地记录；调用专业宿主/外部执行需单独授权与隔离",
        "fallback": "无引擎时仅登记计划与外部交接；不可复算时明确标注，不冒结果",
        "uninstall": "移除适配器；保留方法/结果记录与固定版本",
        "migration": "V2 不覆盖 V1；证据包版本化，未知字段保留；迁移失败回滚",
        "reject_extra": "UNSUPPORTED_UNIT, ALGORITHM_VERSION_MISSING, ARTIFACT_HASH_MISMATCH",
    },
    "F03": {
        "slot": "research.citationBridge", "kind": "Adapter（拟）",
        "container": "P05 文献与证据 · 文献与批注 / 引用，P03 固定 PDF 阅读",
        "toolbar": "P05 文献条目「在 Zotero/固定 PDF 中核对」；P03 批注工具条（拟）",
        "objects": "书目/BibTeX、附件、批注锚、固定 PDF 版本",
        "version": "Zotero API/客户端版本与本地库版本单独核对；PDF 固定版本",
        "permission": "读取本地 Zotero 数据需用户授权；默认不写回真实库",
        "fallback": "无 Zotero 时保留本地书目与 PDF；缺全文显示缺失，不用摘要冒充全文",
        "uninstall": "移除桥接；保留本地导入的书目、批注副本与固定 PDF",
        "migration": "批注/书目映射版本化；同名与缺全文冲突保留，不覆盖",
        "reject_extra": "SOURCE_VERSION_MISMATCH, ATTACHMENT_MISSING, WRITE_TO_EXTERNAL_LIBRARY_FORBIDDEN",
    },
    "F04": {
        "slot": "research.agentTask", "kind": "Worker/Tool（拟）",
        "container": "P05 文献与证据 · 研究对话 / 待核结果，P22 任务回执",
        "toolbar": "P05 文献与证据 · 研究对话中的外部任务引用，P22 仅引用同一任务回执",
        "objects": "问题、步骤、来源、预算、任务范围、回执、失败/停止",
        "version": "Agent/模型/工具版本锁定；外部服务按官方接口版本",
        "permission": "模型调用与外部执行需逐用途授权；预算/范围明确；撤权迟回拒绝",
        "fallback": "无授权/无模型/超预算：不发起，保留计划与失败原因；不显示成功",
        "uninstall": "移除适配器，保留历史任务与回执只读",
        "migration": "旧任务与来源保留；新版本不回写旧回执",
        "reject_extra": "MODEL_NOT_AUTHORIZED, BUDGET_EXCEEDED, TASK_CANCELLED, LATE_RESULT_REJECTED",
    },
    "F05": {
        "slot": "research.benchmarkSuite", "kind": "Worker/Tool（拟）",
        "container": "P05 文献与证据 · 研究对话 / 评测报告，P14 独立复测",
        "toolbar": "P05 文献与证据 · 研究对话中的基准评测报告，P14 独立复测另行核验",
        "objects": "冻结题集/题源、模型、时限、预算、隔离、评分与引用回查",
        "version": "基准集/题源/模型/评分器版本冻结",
        "permission": "模型/测试集/外部服务授权；测试隔离；不得以排行榜代替本产品验收",
        "fallback": "缺模型/缺题集/超时：报告 NOT_RUN 与原因，不伪造分数",
        "uninstall": "移除评测运行器；保留历史评测记录",
        "migration": "新基准版本不改写旧结果；题集冻结、评分器版本可回查",
        "reject_extra": "BENCHMARK_NOT_FROZEN, MODEL_NOT_AUTHORIZED, TEST_ISOLATION_BROKEN",
    },
    "F06": {
        "slot": "research.reviewProtocol", "kind": "Plugin/Worker（拟）",
        "container": "P05 文献与证据 · 文献与批注 / 综述证据表（research.evidence）",
        "toolbar": "固定文献的综述与筛选协议，双审只约束所选协议，不限制普通入库；未接时不渲染",
        "objects": "专题固定文献、引用锚、检索式、筛选理由、证据快照、分歧、排除原因与可选复核",
        "version": "检索式/协议版本冻结；来源快照 hash；外部工具版本核对",
        "permission": "文献访问与模型调用授权；人工签收独立；不外发未授权全文",
        "fallback": "缺全文/二审/模型时只显示已有证据与未完成状态，不自动签收",
        "uninstall": "移除工作流适配器；保留证据表、排除理由与签收记录",
        "migration": "协议版本化，旧筛选记录只读；新增来源保留旧快照",
        "reject_extra": "PROTOCOL_NOT_FROZEN, SECOND_REVIEW_MISSING, EVIDENCE_SNAPSHOT_MISSING",
    },
    "F07": {
        "slot": "graph.relationInspector", "kind": "Worker/Adapter（拟）",
        "container": "P05 文献与证据 · 研究对话 / 证据关系，P04 关系引用",
        "toolbar": "P05 研究对话中的实体和证据关系，P04 仅关联引用，推断默认候选",
        "objects": "实体别名、边、方向、来源、版本、时间、候选/互斥/撤回",
        "version": "图索引版本与来源版本绑定；抽取器/模型版本固定",
        "permission": "推断关系默认候选，不得自动成为事实；撤回即拒",
        "fallback": "无图/无模型：表格与列表回退；未知/互斥边显式标注",
        "uninstall": "移除图投影与推断索引；保留来源与人工确认关系",
        "migration": "图索引可重建；旧版本边的来源/时间保留；不覆盖人工决定",
        "reject_extra": "UNSUPPORTED_RELATION, ALIAS_AMBIGUOUS, SOURCE_REVOKED, STALE_GRAPH_VERSION",
    },
    "F08": {
        "slot": "graph.incrementalIndex", "kind": "Worker/Tool（拟）",
        "container": "P05 文献与证据 · 研究对话 / 图索引，P04/P21 图引用",
        "toolbar": "P05 研究对话中的图索引状态，P04/P21 仅关联引用，未接时不显示",
        "objects": "事件水位、增量索引、渐进布局、取消、缓存限额、表格回退",
        "version": "索引 schema 与图算法版本锁定；可重建",
        "permission": "本地派生索引；资源预算、取消与限额",
        "fallback": "大图超限：降级为局部图/列表；显示滞后/截断；不静默丢节点",
        "uninstall": "移除派生索引与缓存；源数据不动",
        "migration": "全量重建前保留旧索引只读；水位迁移失败回滚",
        "reject_extra": "INDEX_SCHEMA_MISMATCH, GRAPH_TOO_LARGE, RESOURCE_LIMIT_EXCEEDED",
    },
    "F09": {
        "slot": "research.simulationAdapter", "kind": "Worker/Tool（拟）",
        "container": "P05 实验与仿真 · 实验记录与仿真结果（research.notes，experiments 与 references）",
        "toolbar": "固定实验记录的参数、单位与外部结果引用；P07/P21 仅引用结果，未接时不渲染执行控件",
        "objects": "实验记录、数据摘要、参数、单位、算法版本、初始条件、仿真结果、误差和工程产物引用",
        "version": "引擎/算法/单位版本锁定；Manim/Jupyter/WASM 按实际版本",
        "permission": "沙箱/隔离执行；资源配额；专业 CAD/CAE 留外部宿主",
        "fallback": "无引擎或单位不支持时保留实验记录和历史结果引用，不生成本次结果",
        "uninstall": "移除执行适配器；保留参数、来源与输出 hash 记录",
        "migration": "结果与参数版本化；不覆盖旧版；模型代码版本可回查",
        "reject_extra": "UNIT_UNSUPPORTED, ENGINE_UNAVAILABLE, SANDBOX_DENIED, OUTPUT_HASH_MISMATCH",
    },
    "F10": {
        "slot": "library.snapshotReader", "kind": "Renderer/Adapter（拟）",
        "container": "P02 原件与转换 · 全部原件 / 离线快照，P03 阅读，P16 导入",
        "toolbar": "P02/P16「离线快照/静态回放」；未接时不显示",
        "objects": "ZIM/WACZ、URL、时刻、快照 hash、静态净化、离线读取",
        "version": "ZIM/WACZ/回放器版本锁定；快照 hash 固定",
        "permission": "网页捕获/公网搜索另获授权；隐私/版权独立审查；禁用任意脚本",
        "fallback": "断网/外链/未知结构：只读静态快照或原件；显示不可用，不发起网络",
        "uninstall": "移除回放器；保留已存快照原件/索引",
        "migration": "快照格式版本化；旧锚保留；迁移失败保留旧快照",
        "reject_extra": "SNAPSHOT_HASH_MISMATCH, NETWORK_NOT_AUTHORIZED, UNSUPPORTED_SNAPSHOT",
    },
    "F11": {
        "slot": "ai.memoryAdapter", "kind": "Adapter/Worker（拟）",
        "container": "P13 知识与记忆 · AI 资产候选 / 规则与技能，P14 纠正，P22 回执",
        "toolbar": "P13 资产区「提炼候选/记忆适配器」；未接时不显示",
        "objects": "来源、模型、规则/经验/技能、适用范围、候选、授权、撤回",
        "version": "上游 memory/adapter 版本锁定；规则/技能版本化",
        "permission": "人工审核后才采用；模型调用独立授权；不得自动写入知识事实",
        "fallback": "无模型/无授权：只显示候选依据与未接状态；不生成伪候选",
        "uninstall": "移除适配器与派生记忆索引；保留来源与已采用资产",
        "migration": "候选/已采用版本分离；旧资产不自动迁移；失效规则保留历史",
        "reject_extra": "ADOPTION_REQUIRES_REVIEW, MODEL_NOT_AUTHORIZED, SCOPE_MISMATCH",
    },
    "F12": {
        "slot": "ai.scopeConflictInspector", "kind": "Tool/Adapter（拟）",
        "container": "P13 知识与记忆 · AI 资产候选 / 冲突、适用范围与撤回，P14 盲测，P20 历史",
        "toolbar": "P13 范围/冲突检视器；未接时不渲染",
        "objects": "项目、角色、资产、版本、用途、对象、期限、授权、冲突/过期/撤回",
        "version": "授权/资产/模型版本固定；旧审计只读",
        "permission": "以 Core grant 为准；撤权拒绝新用；旧审计保留",
        "fallback": "缺范围/冲突未知：默认拒绝新调用；显示历史与原因",
        "uninstall": "移除检视器；授权记录与审计保留",
        "migration": "授权维度迁移需版本化与回滚；旧审计不改写",
        "reject_extra": "GRANT_EXPIRED_OR_REVOKED, SCOPE_CONFLICT, PURPOSE_MISMATCH",
    },
    "F13": {
        "slot": "settings.trainingExperiment", "kind": "Worker/Plugin（拟）",
        "container": "P19 设置 · 模型与匹配 / 参数训练实验与回滚（预留）",
        "toolbar": "模型配置面板内预留参数训练实验，默认关闭，未接时不显示",
        "objects": "授权训练数据、冻结基础权重、样本 hash、预算、留出盲题、回滚",
        "version": "基础模型/训练器/数据版本固定",
        "permission": "显式同意、逐用途授权；默认不训练；资源与回滚条件先行",
        "fallback": "无资源/未同意：默认关闭；不下载/不训练；保留计划",
        "uninstall": "回滚权重与产物；保留训练记录与授权；不删基础模型",
        "migration": "训练产物版本化；失败回滚；不覆盖旧权重",
        "reject_extra": "TRAINING_NOT_CONSENTED, BASE_MODEL_UNPINNED, RESOURCE_BUDGET_EXCEEDED",
    },
    "F14": {
        "slot": "settings.providerBudget", "kind": "Provider/Adapter（拟）",
        "container": "P19 设置 · 模型与匹配 / 模型、用途与调用预算（预留），P22 仅关联任务回执",
        "toolbar": "模型配置面板内预留服务商与调用预算，未接时不显示",
        "objects": "Provider、模型身份、能力、隐私、额度、并发、预算、取消、用量回执",
        "version": "Provider/SDK 版本锁定；模型身份核对",
        "permission": "密钥由 Owner 持有；不读取/不记录凭据；云调用另授权",
        "fallback": "错模型/限额/内存不足/额度未知：显示真实不可用；不假报成功",
        "uninstall": "移除 Provider 配置；保留用量回执；不删外部账",
        "migration": "配置版本化；不自动换模型/端点；回滚保留旧配置",
        "reject_extra": "PROVIDER_UNAVAILABLE, MODEL_IDENTITY_MISMATCH, QUOTA_EXCEEDED, CREDENTIAL_UNREADABLE",
    },
    "F15": {
        "slot": "settings.egressPolicy", "kind": "Core policy/Plugin（拟）",
        "container": "P19 设置 · 隐私与权限；P13/P22 调用预览",
        "toolbar": "P19 隐私区「联网与数据出境策略」；默认拒绝",
        "objects": "目的地、字段、用途、期限、凭据引用、日志脱敏、重放/过期",
        "version": "策略 schema 版本化；目的地/字段变更需重审",
        "permission": "默认拒绝；允许目的地/最少片段；凭据由 OS 提供引用",
        "fallback": "策略不可读/未知目的地：fail-closed，不发请求",
        "uninstall": "撤销策略与凭据引用；保留审计；不泄露旧值",
        "migration": "策略版本化；旧授权按期限拒绝；变更需重新授权",
        "reject_extra": "EGRESS_NOT_AUTHORIZED, DESTINATION_NOT_ALLOWED, CREDENTIAL_LEAK_RISK, POLICY_UNREADABLE",
    },
    "F16": {
        "slot": "exchange.syncAdapter", "kind": "Adapter/Protocol（拟）",
        "container": "协作 · 共享交接 / 交接版本与差异（handoff.fixedReference）",
        "toolbar": "协作交接中的固定引用只读预览，跨设备同步与三方冲突处理未接入时不显示执行控件",
        "objects": "本地 Core 主权、端身份、离线队列、三方差异、密钥、恢复、固定读位",
        "version": "同步协议版本化；端版本/密钥版本核对",
        "permission": "端授权与密钥恢复独立；不建第二主库/云业务服务器",
        "fallback": "离线/冲突/密钥不可用：本地只读、显式冲突，不静默覆盖",
        "uninstall": "停止同步并撤销端；保留本地数据与冲突记录",
        "migration": "同步状态版本化；冲突保留双方版本；失败回滚",
        "reject_extra": "SYNC_PROTOCOL_MISMATCH, KEY_UNAVAILABLE, THREE_WAY_CONFLICT, STALE_READ_POSITION",
    },
    "F17": {
        "slot": "job.receiptView", "kind": "Worker/Runner（拟）",
        "container": "P22 任务与记录 · AI 任务记录 / 已核历史回执（ai.taskInspector）",
        "toolbar": "P22 历史回执详情，关联未来受限任务执行器，查看回执不触发任务",
        "objects": "不可变计划、主体/对象、预算、检查点、幂等、停止/取消、回执、runner",
        "version": "现有历史回执记录输入、知识和模型版本，回执自身版本未读取。未来执行器按工具版本与计划摘要绑定",
        "permission": "读取历史不授予执行权限。Core 校验主体、对象、预算和授权，网络默认关，撤权迟回拒绝",
        "fallback": "超预算/失败/取消/重启：保留检查点与失败回执；不冒成功",
        "uninstall": "停止 runner；保留任务/回执；派生缓存按规则清理",
        "migration": "计划/检查点版本化；重启恢复；旧回执只读",
        "reject_extra": "PLAN_HASH_MISMATCH, BUDGET_EXCEEDED, RUNNER_NOT_QUALIFIED, LATE_RESULT_REJECTED",
    },
    "F18": {
        "slot": "settings.extensionRegistry", "kind": "Registry/Plugin（拟）",
        "container": "P15 资源与扩展 · 插件目录；P17/P18 详情；P19 配置",
        "toolbar": "P15 扩展目录「安装/启停/版本」；未接时不显示可执行控件",
        "objects": "扩展身份、kind、semver、许可/依赖、宿主、槽/对象、权限、回执",
        "version": "semver/apiRange/宿主 OS/arch；重复/坏签名/错宿主/冲突槽拒绝",
        "permission": "安装权限、业务授权、外发权限独立；仅可信编译组件/隔离进程",
        "fallback": "未知 schema/缺依赖/签名失败：禁用并解释；不影响已有业务",
        "uninstall": "卸载停止新任务、撤销注册；历史可读；不删业务数据",
        "migration": "升级先权限差异与回滚迁移；旧版本 manifest 保留",
        "reject_extra": "DUPLICATE_EXTENSION, SIGNATURE_INVALID, HOST_MISMATCH, SLOT_CONFLICT, UNKNOWN_SCHEMA",
    },
    "F19": {
        "slot": "content.staticRenderer", "kind": "Renderer（拟）",
        "container": "协作 · 共享交接 / 外部成果只读审阅，P03/P07/P10/P16 引用",
        "toolbar": "内容检视器「静态内容」；未接时不显示",
        "objects": "静态 HTML/Notebook/Quarto/WACZ 输出、生产者、原件、版本、审阅",
        "version": "渲染器/内容格式版本锁定；固定源与 hash",
        "permission": "禁止任意脚本/外链/权限提升；只读；未知结构安全降级",
        "fallback": "脚本/外链/未知结构：静态只读或原件；不执行；显示降级原因",
        "uninstall": "移除渲染器；保留原件/审阅记录",
        "migration": "内容版本化；渲染器升级不改变已审阅版本",
        "reject_extra": "UNSAFE_ACTIVE_CONTENT, EXTERNAL_FETCH_BLOCKED, UNKNOWN_CONTENT_SCHEMA",
    },
    "F20": {
        "slot": "settings.apiAdapter", "kind": "API Adapter（拟）",
        "container": "P15 资源与扩展 · 接口资格；P13 工具；P05/P22 结果",
        "toolbar": "P15 接口目录「API 适配器」；操作处（拟）",
        "objects": "OpenAPI/JSON Schema、方向、对象、字段、权限、速率、读回",
        "version": "OpenAPI/接口版本锁定；实际官方版本核对",
        "permission": "按方向/对象/字段/用途授权；限流/预算；不外发未授权数据",
        "fallback": "版本错/429/越权/未知字段：拒绝并保留错误；不无限重试",
        "uninstall": "移除适配器；保留已导入结果/回执",
        "migration": "接口版本迁移与损失报告；旧回执保留",
        "reject_extra": "API_VERSION_MISMATCH, RATE_LIMITED, OBJECT_SCOPE_MISMATCH, UNKNOWN_FIELD_POLICY",
    },
    "F21": {
        "slot": "settings.cliAdapter", "kind": "CLI Adapter（拟）",
        "container": "P15 接口资格；P05/P10 专业任务；P22 停止",
        "toolbar": "P15 接口目录「CLI 适配器」；任务停止（拟）",
        "objects": "固定程序/版本/参数 schema/工作区、输入输出、退出码、取消、产物 hash",
        "version": "程序/版本/参数 schema 锁定；不任意 shell",
        "permission": "限定输入输出与工作区；子进程身份；资源配额",
        "fallback": "错版本/退出非零/超时：保留日志与失败；不显示成功",
        "uninstall": "移除 CLI 注册与临时工作区；保留产物/回执",
        "migration": "参数/输出 schema 版本化；旧记录保留",
        "reject_extra": "CLI_NOT_ALLOWED, VERSION_MISMATCH, EXIT_NONZERO, ARTIFACT_TAMPERED",
    },
    "F22": {
        "slot": "settings.sdkAdapter", "kind": "SDK Adapter（拟）",
        "container": "P15 接口资格/详情；P13/P22 调用",
        "toolbar": "P15 接口目录「SDK 适配器」；详情（拟）",
        "objects": "SDK/宿主 API/ABI、依赖、版本匹配、隔离 worker、输出 hash",
        "version": "SDK 与宿主 API/ABI 精确匹配；编译期 adapter/隔离 worker",
        "permission": "不自动下载执行代码；依赖/许可审查；调用授权",
        "fallback": "缺依赖/宿主不匹配：拒绝加载并解释；不降级为任意代码",
        "uninstall": "卸载 SDK 适配器；保留历史回执；不影响其他业务",
        "migration": "SDK/宿主升级需独立数据副本演练与回退",
        "reject_extra": "SDK_ABI_MISMATCH, DEPENDENCY_MISSING, HOST_UNSUPPORTED",
    },
    "F23": {
        "slot": "settings.mcpAdapter", "kind": "MCP Adapter（拟）",
        "container": "P15 接口资格；P13 工具；P22 回执",
        "toolbar": "P15「MCP 工具」；调用授权面板（拟）",
        "objects": "server/tool/schema/object/授权/目的地、token scope、注入/参数漂移/超时",
        "version": "MCP 规范版本与 server/tool schema 固定；工具描述不赋权",
        "permission": "每工具独立对象/目的地/写入/外发审批；Core Grant 不可绕",
        "fallback": "注入/参数漂移/撤权/超时：拒绝新调用；旧史保留",
        "uninstall": "撤销 MCP server 授权；保留历史回执；不删旧史",
        "migration": "工具 schema 版本化；参数变更需重审",
        "reject_extra": "TOOL_DESCRIPTION_NOT_AUTHORITY, SCHEMA_DRIFT, GRANT_REVOKED, INJECTION_SUSPECTED",
    },
    "F24": {
        "slot": "exchange.orchestrationHandoff", "kind": "Adapter/Handoff（拟）",
        "container": "协作 · 共享交接 / 协作任务与结果引用（handoff.fixedReference），P22 关联回执，P05 关联成果",
        "toolbar": "协作交接中的固定引用只读预览，外部编排未接时不显示执行控件",
        "objects": "授权固定知识引用、外部执行计划、成果回收、证据包、验收",
        "version": "外部编排版本/流程定义固定；引用版本/哈希固定",
        "permission": "复杂编排只走外部；不外发未授权知识；成果回流需验收",
        "fallback": "外部不可用/权限拒绝：保留交接记录与原件；不建第二 Agent 平台",
        "uninstall": "撤销外部连接；保留已回收成果与交接回执",
        "migration": "交接包版本化；未回收任务不回写主库",
        "reject_extra": "EXTERNAL_HANDOFF_UNAUTHORIZED, REFERENCE_VERSION_MISMATCH, RESULT_NOT_ACCEPTED",
    },
    "F25": {
        "slot": "exchange.lossReport", "kind": "Adapter/Contract（拟）",
        "container": "P16 交换互通 · 平台×方向×版本×样本；P20 历史",
        "toolbar": "P16 互通面板「损失预检/冲突」；未接时不显示",
        "objects": "稳定 ID、单位、公式/时间、媒体附件 hash、未知字段、损失报告、三方冲突",
        "version": "平台/格式版本逐项固定；往返/增量/双端读回",
        "permission": "原件/媒体权限、来源 license；不伪造全兼容",
        "fallback": "未知字段/媒体缺失：显式损失报告；保留原件；不静默丢弃",
        "uninstall": "移除导出适配器；保留报告与原件",
        "migration": "格式迁移版本化；旧版保留；冲突不覆盖",
        "reject_extra": "LOSSY_ROUNDTRIP, UNKNOWN_FIELD_DROPPED, MEDIA_HASH_MISMATCH, THREE_WAY_CONFLICT",
    },
    "F26": {
        "slot": "settings.installLifecycle", "kind": "Registry/Installer（拟）",
        "container": "P15 安装资格；P19 维护/回滚",
        "toolbar": "P15 安装管理「来源/下载/校验/升级」；未接时不显示可执行控件",
        "objects": "SPDX/CycloneDX、版本/签名/hash、依赖隔离、迁移/回滚、卸载",
        "version": "许可/来源/版本/hash 固定；依赖锁定",
        "permission": "安装/启用/授权/运行分离；外部下载需授权",
        "fallback": "坏散列/无网/权限变更：失败保旧，不覆盖；回滚",
        "uninstall": "卸载停新任务；保留历史；按规则回收派生缓存",
        "migration": "升级前备份/预检；失败回滚；旧数据保留",
        "reject_extra": "LICENSE_UNVERIFIED, DOWNLOAD_HASH_MISMATCH, SIGNATURE_INVALID, ROLLBACK_REQUIRED",
    },
}

FUTURE_CONTRACT_TEMPLATE = {
    "registration": (
        "Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、"
        "source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、"
        "objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、"
        "fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。"
    ),
    "entry": (
        "仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；"
        "未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。"
        "不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。"
    ),
    "enable_disable": (
        "默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；"
        "启用不等于授权，不等于已安装，不等于真实执行。"
    ),
    "core_reject": (
        "拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。"
        "拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。"
    ),
    "not_claimed": [
        "F01–F26 全部仍为 PLANNED_NOT_INTEGRATED；没有安装、启用、授权、真实执行或验收声明。",
        "本文件中的槽名、工具栏位置、容器与错误类均为待实现合同，不是现有 slot registry 或可点击控件。",
        "研究、候选、参考与许可比较不等于采用。按 SUP-054 确认执行范围，真实接入须在唯一执行记录逐项取证。",
    ],
}

# Supply-chain adoption levels (2026-12-27 projection of the dated ledger).
# Level semantics are deliberately strict: 'actual run' only where the ledger
# contains an explicit runtime/test/CI statement; 'complete fusion' is reserved
# for evidence that does not exist for any of the 83 entries.
ACTUAL_RUN_IDS = ("C003", "C004", "A005", "C010", "C012", "C048", "A010", "A025", "A049", "A050", "A015", "A024")
PARTIAL_REUSE_IDS = ("C001", "C002", "C009", "C011", "C013", "C055", "C056", "C057", "C058", "C059", "C060", "C061", "C062", "A051", "A052", "A053", "A054")
TRIAL_IDS = ("C005", "C006", "C007", "C008", "A012", "A008", "A013", "A014", "A016", "A018", "A019", "A020", "A021", "A022", "A023", "A001", "A002", "A003", "A004", "A006", "A007", "A009", "A011", "A017", "A055", "A056", "A057")
# Everything else is 参考 (REFERENCE/DEFER/REVIEW-BLOCK/REJECT-CORE).

ACTUAL_RUN_SUMMARY = {
    "C003": "Core 导入/任务/执行/输出路由实际运行 Trafilatura 2.1.0，保存文章正文并在重开后读回；范围限隔离 Windows Core+Python，打包/安装未验。",
    "C004": "真实图像 gate 调用 pytesseract+Tesseract；缺 Tesseract 时如实不可用；中文质量/表格公式结构未验。",
    "A005": "worker_transcribe 真实 import/WhisperModel；2026-11-04 wav/mp3/mp4 本机运行仅沿用记录候选；转写准确率未测。",
    "C010": "账本记录日志路径 active 且带 installed 资格；本轮未重跑。",
    "C012": "账本记录调度在用（Scheduling in use）；app/core/scheduler.py 可核到 APScheduler 导入；未提供同版运行回执。",
    "C048": "xlrd 2.0.2 在声明 worker 环境安装，经已提交测试读取 golden .xls 并转换；fixture 自撰，FMT-21 真 Excel 样本 NOT_RUN，无发布物。",
    "A010": "Tika 4.1.0 在本机安装并实际演练；真实引擎用例在解析器存在时运行；仅 legacy/rare 格式 .ppt 救援 sidecar。",
    "A025": "antiword 已绑定声明；端到端用例以真实 Word 文件调用 _doc_text；未捆绑/未安装进仓库；通用 prober 失败不掩盖。",
    "A049": "Chromium 1228 用于 F03 渲染 lane；账本记载真实浏览器测试与 20 passed 回执。",
    "A050": "Zulu JRE 21.0.12.1 在声明外部工具根；java -version 退出 0；worker 使用前询问版本；仅 Tika .ppt sidecar 所需。",
    "A015": "正式 worker 导入 py-fsrs 6.3.2 返回排期，Core 持久化学习事件/状态；历史记录限定；非掌握度证明。",
    "A024": "Gitleaks 8.30.1 作为 CI 工具，2026-10-06 起 enforcing；未打包进产品；本轮未重跑 CI。",
}

LEVEL_DEFINITIONS = [
    ("参考", "保留参考、候选评估、延期、许可阻断或拒绝；无产品采用路径，不计入运行。"),
    ("试验", "已评估/已决定/在 CI 或适配器测试中出现，但未证明产品运行或未接入；不得称已运行。"),
    ("局部复用", "当前源码/锁定依赖/有限模块或适配器存在；账本无同版运行回执，不得称实际运行或完整融合。"),
    ("实际运行", "账本 evidence 明确记载实际运行、测试/CI 或安装态调用；仅限该证据范围，仍不等于完整融合或发布。"),
    ("完整融合", "完整上游能力/产品在 AAOS 内完成融合并有同版端到端回执；本轮 0 项。"),
]

# 132 research records: the archive's own four domain matrices + supplements.
RESEARCH_DOMAINS = [
    {"key": "PKM", "label": "资料与知识管理", "expected": 22,
     "path": "reports/history/aaos-research-20261225/01-竞品分域/01-PKM-知识与资料/AAOS-PKM-22竞品矩阵-20261225.csv",
     "name": "产品", "version": "上游版本（官方）", "license": "许可边界", "url": "官方发布URL",
     "mapping": ["AAOS平台键", "能力族", "实际页面"]},
    {"key": "TEACH", "label": "教学与人的学习", "expected": 40,
     "path": "reports/history/aaos-research-20261225/01-竞品分域/02-教学与人的学习/01-竞品矩阵.csv",
     "name": "对象", "version": "核得版本或官方观察日", "license": "许可与免费边界", "url": "官方来源",
     "mapping": ["主类别", "AAOS当前与差距"]},
    {"key": "AI", "label": "AI 双向学习", "expected": 24,
     "path": "reports/history/aaos-research-20261225/01-竞品分域/03-AI双向学习/AAOS-24对标项目矩阵.csv",
     "name": "候选", "version": "已观察版本/日期（截至2026-12-25）", "license": "许可证及范围", "url": "官方版本/源码/文档",
     "mapping": ["领域", "对应原能力ID"]},
    {"key": "REPRO", "label": "科研工程复现实践", "expected": 24,
     "path": "reports/history/aaos-research-20261225/01-竞品分域/04-科研工程复现实践/AAOS-科研工程可复现竞品矩阵.csv",
     "name": "项目/标准", "version": "版本与核查结果", "license": "许可边界", "url": "官方URL",
     "mapping": ["建议条目", "AAOS原ID/界面落点"]},
    {"key": "SUPP", "label": "一般 AI 学习/证据检索/标准官方补充", "expected": 14,
     "path": "reports/history/aaos-research-20261225/04-补充官方基准.csv",
     "name": "产品或标准", "version": "当期版本/核验口径", "license": "", "url": "官方来源",
     "mapping": ["差距与验收方向"]},
    {"key": "MUSE", "label": "MUSE R11 独立复核补充（去重后）", "expected": 8,
     "path": "reports/history/aaos-research-20261225/01-竞品分域/05-MUSE独立复核补充/AAOS-MUSE-R11非重复补充8项.csv",
     "name": "产品", "version": "官方版本与日期", "license": "许可/适用限制", "url": "官方链接",
     "mapping": ["建议ID", "现有AAOS接口及原ID"]},
]

# Upstream verification as-of 2026-12-27, fetched from official GitHub API/URLs.
UPSTREAM = {
    "OpenMAIC": {
        "repository": "THU-MAIC/OpenMAIC",
        "retained": "v1.3.0",
        "release": "v1.7.1",
        "release_date": "2026-12-22",
        "commit": "5452b1bd5e4ad4c6488da237aaccaca23882ab82",
        "release_url": "https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.7.1",
        "release_notes_url": "https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.7.0",
        "license": "MIT",
        "retained_manifest": "services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0-SOURCE-MANIFEST.json",
        "upstream_files": 4712,
        "retained_files": 3830,
        "tag_object": "commit",
    },
    "DeepTutor": {
        "repository": "HKUDS/DeepTutor",
        "retained": "v1.7.1",
        "release": "v1.7.7",
        "release_date": "2026-12-12/13",
        "commit": "1961fbe95a16f03c9e0b79834c4b9344454e42a0",
        "release_url": "https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.7",
        "release_notes_url": "https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.7",
        "license": "Apache-2.0",
        "retained_manifest": "services/learning-providers/deeptutor/upstream/DeepTutor-1.7.1-SOURCE-MANIFEST.json",
        "upstream_files": 6068,
        "retained_files": 4471,
        "tag_object": "tag",
    },
}

OPENMAIC_MODULES = [
    ("1.3.0 源码快照清单", "services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0-SOURCE-MANIFEST.json",
     "历史清单列出 3,830 个文件。当前仓库在 `upstream/OpenMAIC-1.3.0/` 保留 11 个原路径文件，含许可和选用模块。清单标记 runtime_integration=NOT_WIRED_BY_THIS_SNAPSHOT。",
     "非运行；未完整接 1.7.1", "MAJOR（1.3.0 → 1.7.1）"),
    ("@openmaic/dsl 0.12.0 actions", "services/learning-providers/openmaic/vendor/dsl-0.12.0-actions; slide/quiz actions replay workers",
     "局部选取 actions 源码与 replay worker，供课堂动作校验/回放；离线、无模型。", "局部融合；未升级到 1.7.0 的 @openmaic/dsl 0.14.0", "MINOR/MODERATE"),
    ("generation 0.3.28 (outline/quiz/slide actions)", "services/learning-providers/openmaic/vendor/generation-0.3.28*; outline/quiz/slide workers",
     "局部保留 0.3.28 生成/回放模块与 prompts；模型不可用时可离线重放既有结果。", "局部融合；1.7.0 的 generation 0.3.38 未全量迁入", "MODERATE"),
    ("scene-content 0.3.28-original", "services/learning-providers/openmaic/vendor/scene-content-0.3.28-original; scene/interactive workers",
     "局部保留场景内容与交互生成/改写 worker；声明式优先，未知 HTML 不执行。", "局部融合；新版本渲染/交互规则未全量对照", "MODERATE"),
    ("@openmaic/editor 0.0.12 / pptx-dom 25.0.1 / pptx-importer 0.3.1", "services/learning-providers/openmaic/vendor/editor-0.0.12, pptx-dom-25.0.1, pptx-importer-0.3.1",
     "保留编辑器/PPTX DOM/导入依赖，供 PPTX 导入与场景结构；不启动完整编辑器 UI。", "局部融合；1.7.0 升级 editor 0.0.16/importer 0.3.3，本地 PPTX 提取未全量接入", "MODERATE"),
    ("prompts 1.3.0 interactive outline", "services/learning-providers/openmaic/vendor/prompts-1.3.0-interactive-outline; interactive-outline worker",
     "局部保留交互大纲提示与 replay worker；真实模型调用需单独授权。", "局部复用/提示来源；不声明模型已运行", "LOW/MODERATE"),
    ("classroom 1.7.1 选择件", "services/learning-providers/openmaic/vendor/classroom-1.7.1; frontend/src/presentation/openMaicCourseReview.ts; frontend/src/components/OpenMaicMoreBelow.tsx",
     "从 v1.7.1 精确提交只取 course-end-actions 与 visible-client-rect；课程结束动作优先级、交互页提示，不引入完整 1.7.1 课堂/后端。", "局部融合；模块级新于保留基线 1.3.0，但不是完整 1.7.1", "NARROW"),
    ("13 个 OpenMAIC replay/build workers", "services/learning-providers/openmaic/RUNTIME-CLOSURE.json",
     "载明 vendors/workers 闭包；存在离线重放/构建路径。", "有限能力；本轮未重跑；不能由清单宣称全课堂通过", "N/A"),
    ("四阶段 PBL v3、可运行编程项目与离线沙箱", "v1.7.0 release notes（官方）；AAOS 未见对应接入",
     "未接入；AAOS 仅见 course-end 动作等窄件。", "缺口", "MAJOR"),
    ("用户模型/Provider 传输上限与安全修复", "v1.7.1 release notes / GHSA-3qc9-r3w9-wqhp（官方）",
     "未迁入；1.7.0 还含旧 provider 字段/配置破坏性变更。", "缺口/安全需评估", "PATCH/SECURITY"),
    ("本地 PPTX 提取、ElevenLabs 声音克隆、@openmaic/exporter、新模型目录", "v1.7.0 release notes（官方）",
     "未接入；本地已有独立 PPTX 工具链，不能冒称同一模块。", "缺口", "MODERATE"),
    ("完整 Next.js 课堂 UI、PostgreSQL/存储迁移与 render service", "v1.3.0/1.7.0 release notes；AAOS 界面权威",
     "不导入完整独立 UI、不嵌入网页；AAOS 只用正式 React/Tauri 壳与既有路由。", "明确不采用完整 UI/服务", "N/A"),
]

DEEPTUTOR_MODULES = [
    ("1.7.1 源码快照清单", "services/learning-providers/deeptutor/upstream/DeepTutor-1.7.1-SOURCE-MANIFEST.json",
     "历史清单列出 4,471 个文件。当前仓库在 `upstream/` 保留 9 个代码或提示文件及 `THIRD_PARTY_NOTICES.md`，没有整棵旧版本源码树。清单标记 runtime_integration=NOT_WIRED_BY_THIS_SNAPSHOT。",
     "非运行；未完整接 1.7.7", "MAJOR（1.7.1 → 1.7.7）"),
    ("客观题评分 answers.py + grade_worker.py", "services/learning-providers/deeptutor/upstream/answers.py; grade_worker.py; tests",
     "保留 1.7.1 原始评分函数并做有界 adapter；不启动 DeepTutor、不调模型；Core/UI 资格另行取证。", "局部融合；仅客观评分窄路径；开放题/真实模型未验", "LOW"),
    ("问题规范与 question turn", "services/learning-providers/deeptutor/question_normalizer.py; question_turn_worker.py; frontend/src/api/core.ts learning_deeptutor_question_*",
     "离线 question-step replay/规范化与 Core 操作/前端合同存在；模型生成仍需独立授权。", "局部融合；课堂全链路/真实模型效能未验", "MODERATE"),
    ("练习导入 practice_import / importing.py", "services/learning-providers/deeptutor/practice_import.py; PRACTICE_IMPORT_UPSTREAM.md; frontend/src/api/core.ts learning_deeptutor_practice_import",
     "1.7.1 importing 原件 + 有界导入适配，产出 Core Document 候选；不直写库。", "局部融合；跨学科题库/格式全覆盖未验", "MODERATE"),
    ("教学反馈 teaching_feedback_worker.py", "services/learning-providers/deeptutor/teaching_feedback_worker.py; TEACHING_FEEDBACK_UPSTREAM.md",
     "隔离、有限执行 1.7.1 反馈规则并更新调用方 profile；不启动产品/模型。", "局部融合；反馈闭环/长期效果未验", "LOW/MODERATE"),
    ("响应恢复 response_recovery.py", "services/learning-providers/deeptutor/response_recovery.py; RESPONSE_RECOVERY_UPSTREAM.md",
     "未注册的离线 adapter；不改 question-turn worker；不连 Core/模型/DB。", "试验/候选；未注册为正式运行", "LOW"),
    ("候选 Document/读回 helpers", "services/learning-providers/deeptutor/candidate_document.py; candidate_readback.py; practice_candidate_document.py; practice_candidate_readback.py",
     "私有离线准备与对比 helper；不发送请求、不读凭据、不授权。", "试验/候选；非产品运行", "LOW"),
    ("Mastery Path / 诊断 / 复习 / 错因", "v1.7.2–v1.7.6 release notes（官方）；AAOS 未见对应新版模块",
     "未接入；AAOS 只有既有学习/练习/复习独立实现，不能冒称 DeepTutor 完整能力。", "缺口", "MAJOR"),
    ("聊天内 PDF 预览/EPUB 附件/Notebook 导入/队列追问", "v1.7.6–v1.7.7 release notes（官方）",
     "未接入；AAOS 阅读器/预览是独立实现，不嵌入 DeepTutor UI。", "缺口", "MODERATE/MAJOR"),
    ("EduHub skills、LiteLLM/WebRouter/PaddleOCR/MinerU 等 Provider 扩展", "v1.7.5–v1.7.7 release notes（官方）",
     "未全量接入；已有模型/provider 资格与许可独立核对，不从 release 直推采用。", "缺口/候选", "MODERATE"),
    ("桌面打包、PocketBase 会话迁移、运行时签名钥轮换", "v1.7.4–v1.7.7 release notes（官方）",
     "不导入其完整桌面壳/账号/存储；AAOS 不建第二产品/第二数据库。", "明确不采用完整 UI/服务；安全公告需关注", "N/A"),
]

# Open gaps register. Categories: MUST = 2026-12-27 receipt gate 4 / 继续条件 1–2;
# ENH = receipt 继续条件 3 (stage 7 BLOCKED) / later enhancement.
GAPS = [
    {
        "id": "G01", "category": "MUST",
        "title": "同版验证的 Python 标准集仍有 3 失败 / 2 跳过，且不是一次全量通过",
        "evidence": "收据测试矩阵：并集 541 项最近分项记录 536 通过、3 失败、2 跳过；失败为 tests/test_desktop_routes_v1.py（旧 Avalonia 合同禁止 F09 实验路由）与 tests/test_raw_asset_deep_path.py、tests/test_workspace_service_deep_path.py（标准宿主可写/可开 SQLite，无法复现旧负例）；2 skipped 为环境不能创建文件/目录符号链接。",
        "follow_up": "UF13（统一验证）", "cannot_claim": "不能称 Python 全量通过、所有旧合同已兼容或符号链接路径已验证。",
    },
    {
        "id": "G02", "category": "MUST",
        "title": "H01 历史三件原输出严格检查仍失败",
        "evidence": "收据：结构检查通过；严格 `check_h01_source_trace.py --require-historical-outputs` 退出 1；缺失输出单列 UNVERIFIED 0/3，未重算冒充。本轮（2026-12-27）复跑：结构模式退出 0（local_structure=PASS），strict 退出 1（missing 三件，verified 0、unverified 3）。",
        "follow_up": "H01（独立细项基线与历史覆盖差距）", "cannot_claim": "不能称 H01 严格通过或历史评估输出已补齐。",
    },
    {
        "id": "G03", "category": "MUST",
        "title": "旧桌面路由合同与 F09 有效接口冲突未裁决；长路径负例与符号链接环境未定",
        "evidence": "截至基线 88593db3：3 失败与 2 skipped；收据要求保留原断言、保留长路径旧宿主对照并确定标准 Windows 负例适用条件、取得可创建符号链接的合规环境。本文件不改写这些测试断言；后续修复由唯一执行记录承接。",
        "follow_up": "UF13（统一验证）", "cannot_claim": "不能关闭或跳过这三项失败/两项跳过后再称绿。",
    },
    {
        "id": "G04", "category": "MUST",
        "title": "P19 原生预览与存储未过/未完成，根因未证明",
        "evidence": "收据：P19 预览显示 6 供应商/10 模型；探针原判据要求开关关闭但实际能力默认开、模型未授权未绑定，保留 FAIL；第二次存储核验为 INCOMPLETE（未获首屏、工作区未确认、无正常关闭回执）。",
        "follow_up": "UF04（系统可靠性/版本/恢复）", "cannot_claim": "不能称 P19 原生模型预览、授权开关或存储路径已通过。",
    },
    {
        "id": "G05", "category": "MUST",
        "title": "真实模型授权调用仍不足；仅本机嵌入路径有运行证据",
        "evidence": "收据：本机 text-embedding-qwen3-embedding-0.6b 实际运行、1024 维；模型未授权/未绑定、未接入执行；P19 预览保留 FAIL。真实模型跨任务效能、预算/取消/计费未验。",
        "follow_up": "UF09（AI 记忆/纠正评测/受限回执）", "cannot_claim": "不能把模型目录/开关/嵌入路径当模型授权调用或闭环通过。",
    },
    {
        "id": "G06", "category": "MUST",
        "title": "安装器、真机安装/升级/回退未验",
        "evidence": "收据第 4 门 FAIL；未通过安装器、云端候选 CI 未运行。原生证据来自正式无安装包宿主；未做安装/卸载/升级/回滚或真机资格。",
        "follow_up": "M01（原生/安装/人工试学与长期效果资格）", "cannot_claim": "不能称已安装版、升级/回退或真机通过。",
    },
    {
        "id": "G07", "category": "MUST",
        "title": "七类真人完整业务未验收；仅合成后端场景通过",
        "evidence": "收据：seven-role 合成后端 169 步、28 重启探针通过（学生/从业者/专家/学者/工程师/设计师 + 科学家驱动层）；科学家缺产品内模拟/单位/种子/复算引擎；没有七类真人回执。",
        "follow_up": "M01（原生/安装/人工试学与长期效果资格）", "cannot_claim": "不能将合成 actor/演示答案当真人用户验收或长期学习效果。",
    },
    {
        "id": "G08", "category": "MUST",
        "title": "真实跨平台互通未通过；185 方向不能宣称全部完成",
        "evidence": "收据/兼容矩阵：37 平台 × 5 方向 = 185，104 PARTIAL、81 NOT_EXECUTED、0 个五方向全 PASS；166 个本机外部回执在登记处未见（document authority 检查输出）；P16 只是历史资格目录，不是 185 项已运行。真实双端往返、增量、三方冲突、损失恢复未验。",
        "follow_up": "UF11（导入导出、多格式与平台互通）", "cannot_claim": "不能称 185 互通全部完成、真实跨平台互通已通过或历史部分回执为当前版本。",
    },
    {
        "id": "G09", "category": "MUST",
        "title": "最终视觉与原生可达性未签收；限定自动检查只证明部分条件",
        "evidence": "收据：原生限定 PASS 264/264 视图（活动页面/布局/可见提醒/底部可达自动条件）；动作中心点 1,420/1,432 命中需人工复查；P19 在 1920×1080 四种风格每次 11/14；白玻璃专项默认背景/纯色/渐变按钮中心低于内滚区底部约 11.5 px；1280 顶部一级入口最大横移 10 px、部分顶部控件尺寸差 5 px；未给 99/满分。",
        "follow_up": "UF13（统一验证）", "cannot_claim": "不能称最终视觉签收、商业级 99/100 或 30/30 或所有动作命中可达。",
    },
    {
        "id": "G10", "category": "MUST",
        "title": "正向权限授予/撤回端到端未验",
        "evidence": "收据：P13 只验证未具备有效版本授权被阻止，未代替人工评审或执行正向授予、撤回；gate 4 列正向授权未通过；伪造/撤权迟回/预算等需同版。",
        "follow_up": "UF09（AI 记忆/纠正评测/受限回执）", "cannot_claim": "不能只凭拒绝负例或历史记录称授权授撤全流程通过。",
    },
    {
        "id": "G11", "category": "MUST",
        "title": "云端候选 CI 与完整门禁未跑；合并资格 BLOCKED",
        "evidence": "收据：GatePlan 12 门、本机 quick 21 项 LOCAL_PASS；远端候选 CI 回读 0 次、未完成云端验收；6 门中第 4 门 FAIL，合并资格 BLOCKED；不自动合并/发布。",
        "follow_up": "D02（当前候选 exact-SHA CI 与安装链资格）", "cannot_claim": "不能用本机 quick 预检替代 exact-SHA 云端 CI 或发布资格。",
    },
    {
        "id": "G12", "category": "ENH",
        "title": "535 位置没有叶级运行资格；仅页面级与能力族声明",
        "evidence": "535 全部 actualLeafExecutionQualified=false；placement leafExecutionQualifiedHere=0。本映射：RUNTIME_VERIFIED 22（全部 UI-01..UI-22 页面职责的页面级限定回执）、AUTOMATED_FLOW_VERIFIED 0、UI_ENTRY_ONLY 117、PARTIAL 104、NOT_IMPLEMENTED 69、NOT_EXECUTED 81、PLANNED 26、REFERENCE_ONLY 72、DESIGN_INTENT_ONLY 44。",
        "follow_up": "H01（独立细项基线与历史覆盖差距）", "cannot_claim": "不能把 535 位置映射写成 535 全通过，也不能把 22 个页面级回执写成 22 个叶能力已验。",
    },
    {
        "id": "G13", "category": "ENH",
        "title": "83 项供应链无一项达到完整融合；采用等级不等于运行",
        "evidence": "本组件登记：实际运行 12（仅账本证据范围）、局部复用 17、试验 27、参考 27、完整融合 0；多项 2026-12-25 审计明确 source/lock only、未运行测试；许可/Notice 缺口仍在（如 Motion 缺 tracked MIT notice）。",
        "follow_up": "O01（开源池、模板供体及依赖维护核对）", "cannot_claim": "不能把登记、装包、源码存在或候选评估写作已运行/完整融合。",
    },
    {
        "id": "G14", "category": "ENH",
        "title": "OpenMAIC / DeepTutor 最新版能力未完整融合",
        "evidence": "保留 OpenMAIC v1.3.0 对官方 v1.7.1（2026-12-22）；DeepTutor v1.7.1 对官方 v1.7.7（2026-12-12/13）。AAOS 只有局部模块/适配器（含 OpenMAIC 个别 1.7.1 选择件）；四阶段 PBL、可运行编程项目、Mastery Path、队列追问、Notebook 导入、Provider/安全修复等未接入；132 研究记录含重复不可当集成数。",
        "follow_up": "UF05（学习路径与课程主旅程）", "cannot_claim": "不能称已融合最新 OpenMAIC/DeepTutor 全部能力，不导入完整独立 UI或嵌入网页。",
    },
    {
        "id": "G15", "category": "ENH",
        "title": "F01–F26 仍为未来规划；无任何已接入/可点击执行声明",
        "evidence": "本槽位合同：26 项全部 PLANNED_NOT_INTEGRATED；仅静态页面落点、拟槽名与合同；未新增第二套壳或 535 个菜单/按钮。",
        "follow_up": "UF10（资源、开源吸收与模板入口）", "cannot_claim": "不能把 F 项、槽位或待接工具栏当已实现能力或可执行动作。",
    },
    {
        "id": "G16", "category": "ENH",
        "title": "132 研究记录含重复，不能当 132 个独立应用/集成",
        "evidence": "档案与收据身份：110 分域（22+40+24+24）+14 官方补充+8 MUSE 独立复核 = 132 条含交叉；本文件生成 132 行映射清单（重复组单列）。",
        "follow_up": "O01（开源池、模板供体及依赖维护核对）", "cannot_claim": "不能称 132 个已集成产品/独立项目或 132 项通过。",
    },
    {
        "id": "G17", "category": "ENH",
        "title": "手机/跨端与旧权威冲突仍需真机验证",
        "evidence": "2026-12-25 研究审计指出 mobile/server.mjs 仍校验旧 SUP-042/退役路径；本轮未真机复验，状态 UNVERIFIED。收据把真实跨平台互通列入 gate 4 未过。",
        "follow_up": "UF11（导入导出、多格式与平台互通）", "cannot_claim": "不能称手机端真机、离线冲突、密钥恢复或跨端续读已通过。",
    },
    {
        "id": "G18", "category": "ENH",
        "title": "P15 通用插件/扩展运行平台与真实安装生命周期未接入",
        "evidence": "研究/执行记录：P15 为真实资源目录与有限内置开关/T3 模板窄接入；普通能力开关关闭不保证停止已启动 Job；通用动态挂载、插件安装/启停/卸载/权限/升级尚未完整接入。",
        "follow_up": "UF10（资源、开源吸收与模板入口）", "cannot_claim": "不能称 P15 已是第三方插件运行平台或 F18/F26 已接入。",
    },
]


def load_json(relative: str) -> Any:
    return json.loads((ROOT / relative).read_text(encoding="utf-8"))


def load_text(relative: str) -> str:
    return (ROOT / relative).read_text(encoding="utf-8")


def sha256_file(relative: str) -> str:
    return hashlib.sha256((ROOT / relative).read_bytes()).hexdigest()


def short_version(value: str) -> str:
    text = value.strip()
    if text.startswith("dialog") or " / " in text or "(" in text:
        text = re.split(r"\s*\(", text, 1)[0].strip()
    return text or "UNKNOWN"


def md_escape(value: Any) -> str:
    return str(value).replace("|", "\\|").replace("\n", " ").strip()


def format_source_refs(value: str) -> str:
    """Render a compact list of evidence locators without claiming one long path."""
    parts = [part.strip() for part in value.split(";") if part.strip()]
    if not parts:
        return "未登记"
    rendered = []
    for part in parts:
        if "（" in part or part.startswith("v1.") or (" " in part and "/" not in part):
            rendered.append(part)
        else:
            rendered.append("`" + part + "`")
    return "、".join(rendered)


def first_sentence(value: str, limit: int = 160) -> str:
    text = re.sub(r"\s+", " ", str(value)).strip()
    if len(text) <= limit:
        return text
    cut = text[:limit]
    for stop in ("。", "；", ";", "。"):
        idx = cut.rfind(stop)
        if idx > limit // 2:
            return cut[: idx + 1]
    return cut.rstrip() + "…"


# ---------------------------------------------------------------------------
# Source-derived helpers
# ---------------------------------------------------------------------------

CORE_COMMAND_RE = re.compile(r"\bcoreCommand(?:<[^;()\n]+>)?\(\s*[\"'`]([A-Za-z0-9_.:-]+)")
IMPORT_RE = re.compile(r"from\s+[\"']([^\"']+)[\"']")
SOURCE_MODULE_SUFFIXES = frozenset({".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"})

def _page_text(relative: str) -> str:
    path = (ROOT / relative).resolve(strict=True)
    if not path.is_relative_to(ROOT):
        raise ValueError(f"Page evidence outside this source tree: {relative}")
    return path.read_text(encoding="utf-8")


def _resolve_import(module_relative: str, specifier: str) -> str | None:
    """Use the same source files in a full clone, shallow CI checkout or source ZIP."""
    joined = posixpath.normpath(posixpath.join(posixpath.dirname(module_relative), specifier))
    for suffix in ("", ".ts", ".tsx", "/index.ts", "/index.tsx"):
        candidate = joined + suffix
        target = ROOT / candidate
        if target.resolve().is_relative_to(ROOT) and target.is_file():
            # Static asset imports (such as preview PNGs) are not executable
            # source modules. Keep strict UTF-8 reads for actual code, rather
            # than interpreting arbitrary asset bytes as command evidence.
            return candidate if target.suffix.lower() in SOURCE_MODULE_SUFFIXES else None
    return None


def _local_imports(module_relative: str) -> list[str]:
    text = _page_text(module_relative)
    result: list[str] = []
    for specifier in IMPORT_RE.findall(text):
        if not specifier.startswith("."):
            continue
        resolved = _resolve_import(module_relative, specifier)
        if resolved is not None:
            result.append(resolved)
    return result


def read_ui_pages() -> dict[str, dict[str, str]]:
    text = load_text(UI_PAGES)
    pages: dict[str, dict[str, str]] = {}
    for match in re.finditer(
            r'page\("(\d\d)",\s*"([^"]+)",\s*"([^"]+)",\s*"([^"]+)",\s*(true|false),\s*"([^"]+)"\)', text):
        number, label, group, space, implemented, task = match.groups()
        if "P" + number in pages:
            raise ValueError(f"Duplicate formal UI page P{number}")
        pages["P" + number] = {"label": label, "group": group, "space": space,
                               "implemented": implemented, "task": task}
    # The frozen references and their dated receipts cover the original 22.
    # P23 is a registered destination, without an extra placement or qualification.
    frozen = {f"P{index:02d}" for index in range(1, 23)}
    increment = load_json("docs/current/AAOS-UI-AUTHORITY.json")["navigation_increment"]
    extra = increment["page"]
    if set(read_visual_pages()) != frozen or set(pages) != frozen | {"P23"}:
        raise ValueError("Expected frozen P01–P22 and the single P23 increment")
    if (increment["decision"] != "SUP-048" or extra["id"] != "P23"
            or any(pages["P23"][key] != extra[key] for key in ("label", "space"))):
        raise ValueError("P23 identity does not match the live UI register")
    return pages


def read_visual_pages() -> dict[str, str]:
    data = load_json(VISUAL_INDEX)
    return {p["id"]: p["label"] for p in data["navigation"]["page_responsibilities"]}


# These are the mounted branches under one shared shell, not a recursive
# import graph. Children retained for a different page do not belong to this
# page. Bindings are checked against their JSX use before scanning commands.
AI_MOUNTS = {
    "P13": {
        "CanonicalControlledAiSpace": ("CanonicalAiAssetsSpace", "CanonicalContextSpace"),
        "CanonicalAiAssetsSpace": ("AiAssetPacketPanel",),
    },
    "P14": {
        "CanonicalControlledAiSpace": ("CanonicalAiJourneySpace", "CharacterMemoryPanel"),
        "CanonicalAiJourneySpace": ("MachineAnswerPanel", "MachineEvaluationPanel", "AssetMachineSlots"),
    },
    "P22": {
        "CanonicalControlledAiSpace": ("CanonicalMachineReceiptsSpace",),
        "CanonicalMachineReceiptsSpace": ("BoundedJobPanel", "FolderBatchTasks"),
    },
}


def ai_modules(page: str, root: str) -> list[str]:
    modules = {Path(root).stem: root}
    for parent, children in AI_MOUNTS[page].items():
        path = modules[parent]
        imports = {Path(f).stem: f for f in _local_imports(path)}
        for child in children:
            if child not in imports or not re.search(rf"<{child}\b", _page_text(path)):
                raise ValueError(f"Missing mounted AI component: {page} {parent} → {child}")
            modules[child] = imports[child]
    if page == "P13":
        # Only the asset editor receives this function. The parser imports
        # in the shared shell do not make packet preparation a P14/P22 call.
        if "packetCommand={prepareAssetPacket}" not in _page_text(root):
            raise ValueError("P13 asset packet binding changed")
        modules["packet"] = "frontend/src/api/aiAssets.ts"
    if page == "P14":
        modules["memory"] = "frontend/src/api/characterMemory.ts"
    return list(modules.values())


def ai_command_names(module: str, text: str) -> set[str]:
    """Include nested Record<T,U> calls and only the dynamic forms used here."""
    calls = set(CORE_COMMAND_RE.findall(text))
    name = Path(module).stem
    if name == "BoundedJobPanel":
        # CanonicalMachineReceiptsSpace passes its Core command wrapper.
        calls.update(re.findall(r'\bcommand\(\s*"(\w+)"', text))
        if re.search(r'\bcommand\(initial\s*\?\s*"jobs_get"\s*:\s*"job_execution_status"', text):
            calls.update(("jobs_get", "job_execution_status"))
    if name == "MachineEvaluationPanel":
        if re.search(r'coreCommand<MachineDocumentsPageDto>\(kind==="rubric"\s*\?\s*"machine_rubrics_list"\s*:\s*"machine_evaluations_list"', text):
            calls.update(("machine_rubrics_list", "machine_evaluations_list"))
    if name in {"CanonicalContextSpace", "CanonicalAiAssetsSpace", "AiAssetPacketPanel", "MachineEvaluationPanel"}:
        if re.search(r'coreCommand<DocumentDto>\(\w+\.op(?:eration)?,', text):
            calls.update(re.findall(r'\bop(?:eration)?:\s*"(document_create|document_draft|machine_rubric_create|machine_evaluation_create)"', text))
    return calls


def load_page_evidence() -> dict[str, dict[str, Any]]:
    """Static per-landing-page evidence: source commands, components, mature UI imports.

    The live component projection follows the same checkout as the placement
    manifest. Dated execution counts and evidence remain on their original SHA.
    """
    placements = load_json(PLACEMENT)["entries"]
    pages = {row["landingPage"]: row["sourcePlacementEvidence"] for row in placements}
    if any(pages[row["landingPage"]] != row["sourcePlacementEvidence"] for row in placements):
        raise ValueError("Review multiple entry components for the same page")
    result: dict[str, dict[str, Any]] = {}
    for page, relative in sorted(pages.items()):
        if page in AI_MOUNTS:
            modules = ai_modules(page, relative)
        else:
            modules = list(dict.fromkeys([relative, *_local_imports(relative)]))
            if page == "P19":
                parent = "frontend/src/components/ModelConfigurationPanel.tsx"
                probe = "frontend/src/components/ModelConnectionProbe.tsx"
                # Only a verified mounted child of the real model panel, not
                # a recursive import or a leaf capability qualification.
                if (parent not in modules or probe not in _local_imports(parent)
                        or not re.search(r"<ModelConnectionProbe\b", _page_text(parent))):
                    raise ValueError("Missing mounted P19 ModelConnectionProbe")
                modules.append(probe)
        commands: set[str] = set()
        component_commands: dict[str, set[str]] = {}
        local_components: set[str] = set()
        package_names: set[str] = set()
        ledger_ids: set[str] = set()
        for module in modules:
            text = _page_text(module)
            # The shared index API also exports preview/organize. Importing a
            # scope helper does not make those operations P16 commands. The
            # backend reconciliation follows each consuming hook separately.
            module_commands = ai_command_names(module, text) if page in AI_MOUNTS else set(CORE_COMMAND_RE.findall(text))
            if module == "frontend/src/api/personalResources.ts":
                module_commands.clear()
            if page == "P19" and module.endswith("/OrbitReading.tsx"):
                # Settings imports WORKBENCH_ENTRIES for a preview, not the
                # reading workspace that runs sources_list.
                module_commands.clear()
            if relative == "frontend/src/spaces/CanonicalExchangeSpace.tsx":
                # P16 passes readOnly to JobContent. The embedded teaching
                # exchange has no authoring form or course/assessment editor.
                if module.endswith("/JobContent.tsx"):
                    module_commands &= {
                        "capabilities_list", "job_execution_status", "jobs_get", "job_output",
                        "job_quality", "source_job_transform", "source_jobs",
                    }
                if module.endswith("/CanonicalTeachingSpace.tsx"):
                    module_commands &= {
                        "teaching_list", "teaching_get", "teaching_export", "teaching_withdraw",
                        "teaching_import", "teaching_import_preview", "document_version",
                    }
            commands.update(module_commands)
            if page in AI_MOUNTS:
                component_commands[module] = module_commands - SHARED_COMMANDS
            for specifier in IMPORT_RE.findall(text):
                package_names.add(specifier)
            if module != relative:
                if module.startswith("frontend/src/"):
                    rel = module[len("frontend/src/"):]
                    if rel.startswith(("components/", "spaces/")):
                        local_components.add(Path(module).stem)
                    if "vendor/react-colorful" in rel:
                        ledger_ids.add("C059")
                    if "design-system/GlassControls" in rel:
                        ledger_ids.add("C060")
        for specifier in package_names:
            if "vendor/react-colorful" in specifier:
                ledger_ids.add("C059")
            for prefix, cid in LEDGER_PACKAGES:
                if specifier == prefix or specifier.startswith(prefix):
                    ledger_ids.add(cid)
        # GlassSegmentedControl / GlassRangeControl are local imports from GlassControls.tsx.
        if any(Path(module).stem == "GlassControls" for module in modules):
            ledger_ids.add("C060")
        result[page] = {
            "file": relative,
            "mounted_files": modules if page in AI_MOUNTS else [relative],
            "commands": sorted(commands - SHARED_COMMANDS),
            "component_commands": component_commands,
            "local_components": sorted(local_components - {"NavTrail", "spaces", "related"}),
            "ledger_ids": sorted(ledger_ids),
            "module_count": len(modules),
        }
    return result


def load_ledger() -> dict[str, dict[str, Any]]:
    ledger = load_json(SUPPLY)
    return {component["id"]: component for component in ledger["components"]}


def mature_ui_text(entry: dict[str, Any], page_evidence: dict[str, dict[str, Any]],
                   ledger: dict[str, dict[str, Any]], prefix: str = "") -> str:
    evidence = page_evidence[entry["landingPage"]]
    parts: list[str] = []
    for cid in evidence["ledger_ids"]:
        component = ledger[cid]
        parts.append(f"{component['name']} {short_version(component['version'])} [{component['code_license']}] ({cid})")
    if not parts:
        return "未核到（落点页未直接引入已登记的成熟 UI 组件）"
    return prefix + "；".join(parts)


def functional_components_text(entry: dict[str, Any], page_evidence: dict[str, dict[str, Any]],
                               prefix: str = "") -> str:
    components = page_evidence[entry["landingPage"]]["local_components"]
    if not components:
        return "无（落点组件本身承载）"
    shown = ", ".join(components[:18])
    if len(components) > 18:
        shown += f" 等 {len(components)} 个"
    return prefix + shown


def host_evidence(entry: dict[str, Any], evidence: dict[str, Any]) -> list[str]:
    """Visible host chain, including retained panes and lazy learning tabs."""
    page, key = entry["landingPage"], entry["id"]
    modules = evidence["mounted_files"]
    if page in AI_MOUNTS and entry["source"] != "页面职责":
        if page == "P13":
            context = position_for(entry).host.startswith("授权上下文")
            return [f for f in modules if f == evidence["file"] or f.endswith("/CanonicalContextSpace.tsx") == context]
        if page == "P22":
            # Historical tasks have no processing commands. Folder batches
            # sit in their own tab and are only included for UI-22.
            processing = position_for(entry).host.startswith("资料处理任务")
            return [f for f in modules if not f.endswith("/FolderBatchTasks.tsx")
                    and (processing or not f.endswith("/BoundedJobPanel.tsx"))]
        if page == "P14":
            return [f for f in modules if Path(f).stem not in {"CharacterMemoryPanel", "characterMemory"}]
    if key == "F10":
        # The compact inspector and the full directory are alternative views.
        return [evidence["file"], "frontend/src/spaces/FullOriginalDirectory.tsx"]
    if page == "P19" or key in {"UI-15", "CAP-0130#8"}:
        # Native restore and credential calls use invoke, outside the Core
        # command list. Link to their actual panels and wrapper separately.
        if key == "CAP-0130#8":
            paths = ["spaces/futurePlanningPresentation.ts"]
        elif key == "UI-15":
            paths = ["templates/TemplateWorkspace.tsx", "templates/T3LifecycleControls.tsx",
                     "templates/templateLifecycle.ts", "api/capabilitySettings.ts"]
        elif key == "UI-19":
            paths = ["components/BackupPanel.tsx", "api/workspaceRestore.ts",
                     "components/ModelConfigurationPanel.tsx", "components/ModelConnectionProbe.tsx",
                     "components/WorkspaceStorage.tsx"]
        else:
            paths = {
                "模型与匹配": ["components/ModelConfigurationPanel.tsx", "components/ModelConnectionProbe.tsx"],
                "数据与备份": ["components/BackupPanel.tsx", "api/workspaceRestore.ts"],
                "通用与外观": ["components/ThemePicker.tsx", "components/AppearanceEditor.tsx",
                           "components/SurfaceAppearanceEditor.tsx", "design-system/ThemeProvider.tsx",
                           "design-system/theme.ts"],
                "系统与诊断": ["components/DiagnosticConsole.tsx"],
                "隐私与权限": [],  # The guidance and shortcut live in the settings shell.
            }[position_for(entry).secondary]
        files = [evidence["file"], *("frontend/src/" + path for path in paths)]
        if not all((ROOT / f).is_file() for f in files):
            raise ValueError(f"Settings host missing: {key}")
        return files
    if page in {"P06", "P07", "P11", "P12"}:
        spaces = "frontend/src/spaces/"
        children = "frontend/src/components/"
        tabs = spaces + "LearningLibraryTabs.tsx"
        files = [spaces + "SpaceView.tsx", tabs, evidence["file"]]
        if key == "NEW-04":
            files.append(spaces + "LearningKnowledge.tsx")
        elif page == "P07":
            if key == "UI-07":
                files.extend([spaces + "useLearningStart.ts", children + "ImportedCoursePanel.tsx"])
            if position_for(entry).secondary == "互动课件":
                files.append(spaces + "LearningInteractiveCatalog.tsx")
            files.extend([children + "OpenMaicScenePanel.tsx", children + "DeepTutorLearningPanel.tsx"])
        else:
            files.append(spaces + "CanonicalLearningSpace.tsx")
        if not all((ROOT / f).is_file() for f in files):
            raise ValueError(f"Learning host missing: {key}")
        return files
    return modules


def page_commands_text(entry: dict[str, Any], page_evidence: dict[str, dict[str, Any]]) -> str:
    if entry["source"] == "兼容方向" or entry["id"] == "F25" or (
        entry.get("familyId") == "CAP-0100" and entry["id"] not in {"CAP-0100#8", "CAP-0100#9"}
    ):
        # CompatibilityDirectionDirectory is read-only. The three other
        # tabs are not implementations of any migration family or adapter.
        return ""
    if entry["id"] == "CAP-0130#8":
        # P15 shows four read-only adapter plans. Workspace settings and
        # built-in template writes do not install or run those adapters.
        return ""
    evidence = page_evidence[entry["landingPage"]]
    commands = evidence["commands"]
    if evidence["component_commands"]:
        hosts = host_evidence(entry, evidence)
        if entry["landingPage"] == "P22" and entry["source"] != "页面职责":
            # The parent can display both tabs, but its machine task calls
            # belong only to history. Processing uses the bound child.
            if any(file.endswith("/BoundedJobPanel.tsx") for file in hosts):
                hosts = [file for file in hosts if file.endswith("/BoundedJobPanel.tsx")]
        commands = sorted({name for file in hosts for name in evidence["component_commands"][file]})
    if entry["id"] in {"CAP-0100#8", "CAP-0100#9"}:
        commands = [item for item in commands if item.startswith("teaching_")]
    if entry["landingPage"] == "P19" and entry["id"] != "UI-19":
        # Project the mounted panel only. Local preferences, shared diagnostics
        # and guidance have no panel-specific Core calls. Native invoke and
        # global failure logging are outside this page command list.
        hosts = host_evidence(entry, evidence)
        calls = {op for file in hosts for op in CORE_COMMAND_RE.findall(_page_text(file))}
        return ", ".join(sorted(calls.intersection(commands)))
    return ", ".join(commands) if commands else "未核到页面级 Core 命令（可能经本地存储或 API 模块）"


# ---------------------------------------------------------------------------
# 535 capability/interface rows
# ---------------------------------------------------------------------------

def derive_status(entry: dict[str, Any]) -> str:
    source = entry["source"]
    if source == "页面职责":
        return "RUNTIME_VERIFIED"
    if source == "未来扩展":
        return "PLANNED"
    if source == "兼容方向":
        return "PARTIAL" if entry["entryState"] == "PARTIAL" else "NOT_EXECUTED"
    if source == "平台特色":
        return "REFERENCE_ONLY"
    if source in {"调研补充", "蓝图交叉项", "教学情境"}:
        return "DESIGN_INTENT_ONLY"
    if source == "原始能力":
        declaration = entry.get("familyImplementationDeclaration")
        if declaration == "not_implemented":
            return "NOT_IMPLEMENTED"
        if declaration in {"core_native", "worker_backed"}:
            return "UI_ENTRY_ONLY"
        if entry["entryState"] == "NOT_EXECUTED":
            return "NOT_EXECUTED"
        if entry["entryState"] == "PARTIAL":
            return "PARTIAL"
    raise ValueError(f"Unmapped status for {entry['id']}: {source} / {entry.get('evidenceBoundary')}")


def carrier_for(entry: dict[str, Any]) -> str:
    source = entry["source"]
    page = entry["landingPage"]
    if source == "未来扩展":
        return "扩展槽（规划；未接入）"
    if source == "兼容方向":
        return "主业务面（P16 互通资格目录）"
    if source == "平台特色":
        return "扩展槽（目录参考；未接入）"
    if source in {"调研补充", "蓝图交叉项", "教学情境"}:
        return "扩展槽（设计意图；未接入）"
    if source == "页面职责":
        return "主业务面（正式路由）"
    if source == "原始能力":
        if page == "P03":
            return "阅读器/编辑器"
        if page == "P04":
            return "图谱"
        if page == "P21":
            return "专业画布"
        if page == "GLOBAL-COLLAB":
            return "弹窗（只读检视）"
        if page == "P17":
            return "主业务面（能力目录）"
        if page == "P18":
            return "主业务面（能力详情）"
        if page == "P19":
            return "主业务面（设置）"
        if entry.get("discoveryMethod") == "CONTEXT_OPERATION_IF_QUALIFIED":
            return "主业务面（对象上下文操作）"
        return "主业务面"
    return "主业务面"


def target_user_for(page: str, pages: dict[str, dict[str, str]]) -> str:
    if page not in pages:
        return DEFAULT_TARGET
    return PAGE_GROUPS.get(pages[page]["group"], "未登记目标用户")


def mobile_capture_evidence(exchange: dict[str, Any]) -> dict[str, str]:
    """Keep the historical collaboration ID separate from the actual file transfer."""
    app, protocol = "mobile/app.js", "mobile/exchange.js"
    inbox = "frontend/src/components/MobileMaterials.tsx"
    files = [app, protocol, exchange["file"], inbox]
    if (not all((ROOT / path).is_file() for path in files)
            or "MobileMaterials" not in exchange["local_components"]
            or "mobile_materials" not in exchange["commands"]
            or "mobile_materials" not in CORE_COMMAND_RE.findall(_page_text(inbox))):
        raise ValueError("Missing PWA or P16 mobile inbox evidence")
    return {
        "target_user": "手机本机阅读者与桌面收件人",
        "carrier": "手机 PWA 本机操作，桌面 P16 手动收件",
        "placement_evidence_file": app,
        "frontend_component": f"{app} → {protocol}（手动传递文件） → {inbox}",
        "host_evidence_files": ";".join(files),
        "functional_components": "手机本机收集、资源检索和阅读，桌面收件由 MobileMaterials 承载",
        "mature_ui_components": "手机沿用本机 PWA，桌面收件沿用 P16 组件。协作预览组件不承担收件",
        "page_core_commands": "mobile_materials",
        "backend_interface_evidence": "手机本机操作不调用桌面 Core。仅 P16 手动收件使用 mobile_materials，叶级资格未核",
        "acceptance_case": "分别核对本机搜索和固定位置续读、桌面手动收件与批准入库。手机复习、真机和自动同步未核",
    }


def build_capability_rows() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    placement = load_json(PLACEMENT)
    entries = placement["entries"]
    research = {row["id"]: row for row in load_json(RESEARCH03)["entries"]}
    atlas = {row["capability_id"]: row for row in yaml.safe_load(load_text(ATLAS))["capabilities"]}
    cap_map = {row["capability_id"]: row for row in load_json(CAPABILITY_MAP)["capabilities"]}
    compat = load_json(COMPAT)
    compat_lookup = {(p["platform_key"], direction): (p, result)
                     for p in compat["platforms"]
                     for direction, result in p["direction_results"].items()}
    ui_pages = read_ui_pages()
    visual_pages = read_visual_pages()
    page_evidence = load_page_evidence()
    ledger = load_ledger()
    future_items = build_future_items()
    future_by_id = {item["id"]: item for item in future_items["items"]}

    rows: list[dict[str, Any]] = []
    if set(POSITIONS) != {e["id"] for e in entries if e["source"] != "兼容方向"}:
        raise ValueError("Business positions must partition the 350 existing non-direction IDs")
    for entry in entries:
        status = derive_status(entry)
        position = position_for(entry)
        owner = entry["navigationPrimary"].replace("AI 库", "AI库").replace("协作（全局弹窗）", "协作")
        status_label = "调研登记，未接入" if entry["source"] == "调研补充" else STATUS_LABELS[status]
        source = entry["source"]
        registered_page = entry["landingPage"]
        page = position.page
        # A corrected business host changes neither the historical page
        # nor the underlying registration and its qualification boundary.
        if page != registered_page:
            if status != "NOT_IMPLEMENTED":
                raise ValueError(f"Do not relocate qualified evidence for {entry['id']}")
            owner = next(e["navigationPrimary"] for e in entries if e["landingPage"] == page and e["source"] == "页面职责")
            entry = {**entry, "landingPage": page, "sourcePlacementEvidence": page_evidence[page]["file"]}
        page_label = visual_pages.get(page, entry.get("landingPageTitle", "协作（全局只读）"))
        research_entry = research[entry["id"]]
        family = entry.get("familyId")
        declaration = entry.get("familyImplementationDeclaration")
        landing_file = entry["sourcePlacementEvidence"]

        # --- status-specific evidence -------------------------------------
        if status == "RUNTIME_VERIFIED":
            basis_short = "截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收"
            basis_full = (
                "placement: entryState=SOURCE_REGISTERED, evidenceBoundary=FORMAL_ROUTE_ONLY, actualLeafExecutionQualified=false；"
                "AAOS-最终验收收据.md（2026-12-27，基线 88593db3）：原生限定 PASS 264/264 视图（22 页×3 视口×白黑×玻璃扁平，活动页面/布局/可见提醒/底部可达自动条件）；"
                "UI-01..UI-22 为页面职责，页面级回执不提升叶能力；本轮重建宿主的新矩阵以唯一执行记录为准。"
            )
            acceptance = "原生限定自动条件：264/264 视图的活动页面、布局、可见提醒、底部可达性；最终视觉签收未完成。"
        elif status == "UI_ENTRY_ONLY":
            cap = cap_map.get(family, {})
            runtime_caps = ", ".join(cap.get("runtime_capabilities", [])) or "无 worker runtime capability"
            basis_short = f"placement FAMILY_DECLARATION_ONLY；族 {family} {declaration}（atlas/map）；叶级未验"
            basis_full = (
                f"placement: entryState={entry['entryState']}, evidenceBoundary=FAMILY_DECLARATION_ONLY, actualLeafExecutionQualified=false；"
                f"CAPABILITY_ATLAS_V2.yaml：{family} authority_status={atlas.get(family, {}).get('authority_status', 'UNKNOWN')}, "
                f"technical_state={atlas.get(family, {}).get('technical_state', 'UNKNOWN')}；"
                f"config/capability-map.v1.json：state={cap.get('state', declaration)}, runtime_capabilities=[{runtime_caps}]；"
                "叶级调用/权限/状态未独立验证。"
            )
            exit_evidence = atlas.get(family, {}).get("exit_evidence") or []
            acceptance = ("能力族退出证据（atlas）：" + ("、".join(exit_evidence) if exit_evidence else "未登记")
                          + "；当前仅族级声明，叶级验收未执行。")
        elif status in {"PARTIAL", "NOT_EXECUTED"}:
            platform_id = entry.get("compatibilityPlatformId")
            direction = entry.get("compatibilityDirection")
            platform, result = compat_lookup.get((platform_id, direction), ({}, {}))
            state = result.get("state", "UNKNOWN")
            proofs = len(result.get("evidence", []))
            losses = first_sentence(result.get("losses", ""), 140)
            basis_short = f"placement {entry['entryState']}；{platform.get('name', platform_id)}/{direction}={state}（兼容矩阵）；历史回执仅登记版本"
            basis_full = (
                f"placement: entryState={entry['entryState']}, evidenceBoundary={entry['evidenceBoundary']}, actualLeafExecutionQualified=false；"
                f"AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json：{platform.get('name', platform_id)}/{direction} state={state}, "
                f"registered_proofs={proofs}；历史回执仅限登记版本/任务，非当前同版复验；"
                "research03 standaloneExecutionEvidence=HISTORICAL_ONLY_CURRENT_UNVERIFIED。"
            )
            acceptance = (f"按兼容矩阵 {platform.get('name', platform_id)}/{direction} 复核双端版本、权限、损失、冲突、恢复与回读；"
                          f"当前 losses={losses or '未登记'}；当前无同版通过回执。")
        elif status == "NOT_IMPLEMENTED":
            cap = cap_map.get(family, {})
            basis_short = f"placement PLANNED_NO_EXECUTION；族 {family} not_implemented（atlas/map）；未实现"
            basis_full = (
                f"placement: entryState=SOURCE_REGISTERED, evidenceBoundary=PLANNED_NO_EXECUTION, actualLeafExecutionQualified=false；"
                f"CAPABILITY_ATLAS_V2.yaml：{family} technical_state={atlas.get(family, {}).get('technical_state', 'UNKNOWN')}；"
                f"config/capability-map.v1.json：state={cap.get('state', declaration)}；"
                "research03 standaloneExecutionEvidence=UNKNOWN；家族未实现，无叶级实现或回执。"
            )
            exit_evidence = atlas.get(family, {}).get("exit_evidence") or []
            acceptance = ("未实现；按 atlas 退出门（" + ("、".join(exit_evidence) if exit_evidence else "未登记")
                          + "）补齐后才能进入验证；当前无同版验收。")
        elif status == "PLANNED":
            item = future_by_id.get(entry["id"], {})
            basis_short = "placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入"
            basis_full = (
                "placement: entryState=SOURCE_REGISTERED, evidenceBoundary=PLANNED_NO_EXECUTION, actualLeafExecutionQualified=false；"
                "reports/history/aaos-research-20261225/02-未来26项能力逐项对标.csv；"
                f"AAOS-FUTURE-EXTENSION-SLOTS.json current_state={item.get('current_state', 'PLANNED_NOT_INTEGRATED')}；"
                "research03 standaloneExecutionEvidence=UNKNOWN；未接入、未注册、未启用、未授权、未执行。"
            )
            acceptance = item.get("acceptance", "未定义；需先完成槽位/注册/权限/回执合同后逐项验。")
        elif status == "REFERENCE_ONLY":
            basis_short = "placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行"
            basis_full = (
                "placement: entryState=SOURCE_REGISTERED, evidenceBoundary=REFERENCE_ONLY, actualLeafExecutionQualified=false；"
                "source=平台特色；推荐显示=参考方向·当前资格待核；research03 standaloneExecutionEvidence=UNKNOWN；"
                "无独立入口/验收，不新增菜单按钮。"
            )
            acceptance = "仅参考方向；需原平台版本、真实样本与 P16 方向资格；本条无同版验收。"
        elif status == "DESIGN_INTENT_ONLY":
            basis_short = f"placement DESIGN_INTENT_ONLY（{source}）；设计/调研参考；未验"
            basis_full = (
                f"placement: entryState=SOURCE_REGISTERED, evidenceBoundary=DESIGN_INTENT_ONLY, actualLeafExecutionQualified=false；source={source}；"
                "research03 standaloneExecutionEvidence=UNKNOWN；无专属入口/组件/验收；不得以参考资料作实现。"
            )
            acceptance = "设计意图/调研登记；需先定义入口、对象与验收；当前无同版验收。"
        else:
            raise ValueError(status)

        # --- components / commands ---------------------------------------
        pass_through = status in {"RUNTIME_VERIFIED", "UI_ENTRY_ONLY", "PARTIAL", "NOT_EXECUTED"}
        if status in {"PLANNED", "REFERENCE_ONLY", "DESIGN_INTENT_ONLY"}:
            prefix = "未接入；落点页仅参考："
        elif status == "NOT_IMPLEMENTED":
            prefix = "未实现；落点页现有（非本条）："
        else:
            prefix = ""
        mature = mature_ui_text(entry, page_evidence, ledger, prefix)
        functional = functional_components_text(entry, page_evidence, prefix)
        page_commands = page_commands_text(entry, page_evidence)

        # --- backend interface evidence (leaf-level only) ----------------
        if status == "RUNTIME_VERIFIED":
            backend = "页面路由/前端入口已核；页面级 Core 命令见 page_core_commands（静态扫描，非叶级调用回执）"
        elif status == "UI_ENTRY_ONLY":
            cap = cap_map.get(family, {})
            runtime_caps = ", ".join(cap.get("runtime_capabilities", [])) or "无声明 worker runtime capability"
            backend = f"能力族 {family} 声明 {cap.get('state', declaration)}；runtime_capabilities=[{runtime_caps}]；叶级调用未核"
        elif status in {"PARTIAL", "NOT_EXECUTED"}:
            backend = "P16 CompatibilityDirectionDirectory 只读历史目录；历史回执见兼容矩阵；无本条同版执行接口证据"
        elif status == "NOT_IMPLEMENTED":
            backend = "无（族声明 not_implemented；未核到后端实现）"
        elif status == "PLANNED":
            backend = "无（未来扩展；未接入；不得发起执行）"
        elif status == "REFERENCE_ONLY":
            backend = "无（平台特色参考；仅 P16/P17 登记）"
        else:
            backend = "无（设计/调研参考；未核到接口）"

        if page == "P19" and status == "UI_ENTRY_ONLY":
            if position.secondary == "通用与外观":
                backend += "；外观偏好在本地保存，无此面板专属 Core 命令"
            elif position.secondary == "系统与诊断":
                backend += "；打开共享诊断中心，日志由全局管理，无此面板专属 Core 命令"

        # --- data structure ----------------------------------------------
        if family and family in atlas:
            data_structure = "能力族对象（atlas）：" + "、".join(atlas[family].get("objects", []))
            if position.subject:
                data_structure += "；业务对象：" + position.subject
        elif status == "PLANNED":
            data_structure = "未来扩展对象（拟）：" + future_by_id.get(entry["id"], {}).get("objects", entry.get("objectContext", ""))
        else:
            data_structure = "业务对象：" + position.subject
            if status in {"PARTIAL", "NOT_EXECUTED"}:
                data_structure += "；平台方向/样本/损失报告（P16 登记）"

        # --- permission ----------------------------------------------------
        permission = position.permission + "；" + position.fallback
        if family and family in atlas:
            gate = atlas[family].get("entry_gate") or []
            permission += "；族门（atlas）：" + ("、".join(gate) if gate else "未登记")
        if status == "PLANNED":
            permission += "；未接时不渲染可执行按钮；授权/联网/模型/外部执行按用途独立"
        elif status in {"REFERENCE_ONLY", "DESIGN_INTENT_ONLY"}:
            permission += "；仅登记/参考，无运行权限"
        elif status in {"PARTIAL", "NOT_EXECUTED"}:
            permission += "；历史回执不授予当前外发/执行权限"

        # --- page-level receipt / maturity context -------------------------
        if status in {"RUNTIME_VERIFIED", "UI_ENTRY_ONLY", "PARTIAL", "NOT_EXECUTED"}:
            source_version = (
                f"业务组件：ArcheAxis 仓库自有（候选 {CANDIDATE}；无第三方许可声明）；"
                "成熟 UI 组件的来源/版本/许可证见 mature_ui_components（页面级，非叶级专属）"
            )
        elif status in {"PLANNED", "REFERENCE_ONLY", "DESIGN_INTENT_ONLY"}:
            source_version = "未接入；候选上游版本/许可仅见研究 02/研究档案，不计为本项目依赖"
        elif status == "NOT_IMPLEMENTED":
            source_version = "未实现；无本条组件来源与许可证据"
        else:
            source_version = "未核到"

        base = {
            "id": entry["id"], "label": entry["label"], "source": source,
            "entry_state": entry["entryState"], "evidence_boundary": entry["evidenceBoundary"],
            "family_id": family or "", "family_declaration": declaration or "",
            "business_owner": f"{owner} / {position.secondary} / {page} {position.host}",
            "target_user": target_user_for(page, ui_pages),
            "usage_scenario": f"{position.host} · {entry['label']}",
            "object_context": position.subject,
            "l1": owner, "l2": position.secondary, "l3_position": position.host,
            "source_version": position.version,
            "interface_input": position.request,
            "interface_output": position.result,
            "permission": position.permission,
            "failure_fallback": position.fallback,
            "display_status": status_label,
            "registered_page": registered_page, "landing_page": page, "landing_page_title": page_label,
            "carrier": carrier_for(entry),
            "frontend_component": " → ".join([landing_file, entry["sourcePlacementDispatch"]]),
            "host_evidence_files": ";".join(host_evidence(entry, page_evidence[page])),
            "mature_ui_components": mature,
            "functional_components": functional,
            "component_scope": "未接入" if status in {"PLANNED", "REFERENCE_ONLY", "DESIGN_INTENT_ONLY", "NOT_IMPLEMENTED"} else "落点页级（非叶级专属）",
            "backend_interface_evidence": backend,
            "page_core_commands": page_commands,
            "data_structure": data_structure,
            "permission_boundary": permission,
            "acceptance_case": acceptance,
            "state": status,
            "four_state": FOUR_STATE[status],
            "status_basis": basis_full,
            "status_basis_short": basis_short,
            "leaf_runtime_qualified": "false",
            "research_standalone_evidence": str(research_entry.get("standaloneExecutionEvidence", "UNKNOWN")),
            "placement_evidence_file": landing_file,
            "source_version_license": source_version,
            "notes": "placement 投影 + 代码/台账派生；不新增菜单/按钮/能力ID；不做叶级运行提升。",
        }
        if entry["id"] == "CAP-0120#8":
            base.update(mobile_capture_evidence(page_evidence["P16"]))
        rows.append(base)

    # Cross-check the projection never changes the baseline counts or IDs.
    if len(rows) != 535 or len({row["id"] for row in rows}) != 535:
        raise ValueError("Capability projection must cover exactly 535 unique IDs")
    if Counter(row["entry_state"] for row in rows) != Counter({"SOURCE_REGISTERED": 350, "PARTIAL": 104, "NOT_EXECUTED": 81}):
        raise ValueError("Capability projection changed the source status distribution")
    if {row["id"] for row in rows if row["id"].startswith("F")} != {f"F{n:02d}" for n in range(1, 27)}:
        raise ValueError("Future IDs must be exactly F01-F26")
    return rows, {"placement": placement, "future": future_items}


# ---------------------------------------------------------------------------
# Future extension slots
# ---------------------------------------------------------------------------

def build_future_items() -> dict[str, Any]:
    placements = {row["id"]: row for row in load_json(PLACEMENT)["entries"]}
    bindings = {
        slot: (anchor, json.loads(accepts))
        for slot, anchor, accepts in re.findall(
            r'"([^"]+)":\s*\{\s*anchor:\s*"([^"]+)",\s*accepts:\s*(\[[^]]+])',
            load_text("frontend/src/presentation/futureHostSlot.ts"),
        )
    }
    if len(bindings) != 26 or set(bindings) != {item["slot"] for item in FUTURE_DIFF.values()}:
        raise ValueError("Future planning contracts and frontend host slots must match")
    research_rows: dict[str, dict[str, str]] = {}
    with (ROOT / RESEARCH_FUTURE_CSV).open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            research_rows[row["正式原能力ID"]] = row
    visual_pages = read_visual_pages()
    items: list[dict[str, Any]] = []
    for number in range(1, 27):
        fid = f"F{number:02d}"
        if fid not in placements or fid not in research_rows or fid not in FUTURE_DIFF:
            raise ValueError(f"Missing future-extension data for {fid}")
        placement = placements[fid]
        research = research_rows[fid]
        diff = FUTURE_DIFF[fid]
        page = placement["landingPage"]
        position = position_for(placement)
        page_title = visual_pages.get(page, "协作（全局只读）")
        slot = diff["slot"]
        item = {
            "id": fid,
            "label": placement["label"],
            "original_boundary": research.get("原声明／证据边界", ""),
            "priority": research.get("优先级", ""),
            "landing_page": page,
            "landing_page_title": page_title,
            "host_component": {
                "ai.assetInspector": "frontend/src/spaces/CanonicalAiAssetsSpace.tsx",
                "ai.taskInspector": "frontend/src/spaces/CanonicalMachineReceiptsSpace.tsx",
                "settings.models": "frontend/src/components/ModelConfigurationPanel.tsx",
            }.get(bindings[slot][0], placement["sourcePlacementEvidence"]),
            "dispatch": placement["sourcePlacementDispatch"],
            "display_context": f"{position.secondary} / {position.host}",
            "object_context": position.subject,
            "source_version": position.version,
            "interface_input": position.request,
            "interface_output": position.result,
            "cross_entry_points": [name.replace("小栖", "知知") for name in placement.get("crossEntryPoints", [])],
            "slot": slot,
            "host_anchor": bindings[slot][0],
            "accepted_objects": bindings[slot][1],
            "carrier": "扩展槽（规划；未接入）",
            "kind": diff["kind"],
            "container": diff["container"],
            "toolbar": diff["toolbar"],
            "objects": diff["objects"],
            "existing_refs": [fid],
            "registration": (
                FUTURE_CONTRACT_TEMPLATE["registration"]
                + f" 本项：kind={diff['kind']}; allowedSlots=[{slot}]; objectTypes=[{diff['objects']}]; "
                  f"refs=[{fid}]; 许可/来源须逐项核验。"
            ),
            "entry": FUTURE_CONTRACT_TEMPLATE["entry"] + f" 本项入口：{diff['toolbar']}。",
            "version_compat": diff["version"] + "；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。",
            "permission": diff["permission"] + "；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。",
            "enable_disable": FUTURE_CONTRACT_TEMPLATE["enable_disable"] + f" 本项：{diff['toolbar']} 默认不渲染。",
            "failure_fallback": diff["fallback"] + "；无静默成功、无假数据占位。",
            "uninstall": diff["uninstall"] + "；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。",
            "data_migration": diff["migration"] + "；版本化、先备份/预检、未知字段保留、失败回滚。",
            "core_reject": (
                FUTURE_CONTRACT_TEMPLATE["core_reject"]
                + f" 本项重点拒绝类：[{diff['reject_extra']}]；实际错误码以接入时既有 Core 合同为准。"
            ),
            "acceptance": research.get("真实验收条件（建议）", ""),
            "candidates": research.get("对标或复用候选（不等已接）", ""),
            "current_state": "PLANNED_NOT_INTEGRATED",
            "integrated": False,
            "installed": False,
            "enabled": False,
            "authorized": False,
            "ui_action_allowed": False,
            "not_claimed": "无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。",
        }
        items.append(item)
    return {
        "schema": "aaos.future-extension-slots/v1",
        "as_of": AS_OF,
        "candidate": CANDIDATE,
        "authority": "docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-ui-placement-20261229",
        "business_projection": "SUP-053 2026-12-29，as_of 与 candidate 只标记历史证据",
        "source": "docs/current/AAOS-CAPABILITY-INTERFACE-PLACEMENT.json + reports/history/aaos-research-20261225/02-未来26项能力逐项对标.csv",
        "status": "PLANNED_NOT_INTEGRATED",
        "summary": {
            "total": 26,
            "ids": [item["id"] for item in items],
            "by_landing_page": dict(sorted(Counter(item["landing_page"] for item in items).items())),
            "integrated": 0,
            "installed": 0,
            "enabled": 0,
            "authorized": 0,
        },
        "rules": [
            "26 项全部是既有 535 内的正式未来能力（F01–F26）；本文件不新增能力ID、页面、菜单或第二套桌面壳。",
            "未接时不显示虚假可用按钮；未安装/未知/未许可不冒执行；业务区不预留空占位墙。",
            "F01–F26 全部 current_state=PLANNED_NOT_INTEGRATED；研究/候选/许可比较不等于采用或集成。",
            "typed slot、工具栏位置与错误类均为待实现合同，不是现有 slot registry、已存在按钮或已实现 HTTP 码。",
            "业务位置沿用 SUP-053，执行范围只认 SUP-054。SUP-045/046/047 保留历史证据，不恢复分线任务。本文件只做规划合同与差异登记。",
        ],
        "contract_template": FUTURE_CONTRACT_TEMPLATE,
        "items": items,
    }


# ---------------------------------------------------------------------------
# Research 132 mapping
# ---------------------------------------------------------------------------

def load_research_mapping() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    counts: dict[str, int] = {}
    for domain in RESEARCH_DOMAINS:
        path = ROOT / domain["path"]
        with path.open(encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            header = reader.fieldnames or []
            data = list(reader)
        if len(data) != domain["expected"]:
            raise ValueError(f"Research archive {domain['path']} changed shape: {len(data)} != {domain['expected']}")
        counts[domain["key"]] = len(data)
        for index, raw in enumerate(data, start=2):
            name = (raw.get(domain["name"]) or "").strip()
            mapping_parts = []
            for column in domain["mapping"]:
                if column and column in header and raw.get(column):
                    mapping_parts.append(f"{column}={raw[column]}")
            rows.append({
                "record_key": f"{domain['key']}-{index - 1:02d}",
                "domain": domain["label"],
                "record_name": name,
                "version_scope": (raw.get(domain["version"]) or "").strip() if domain["version"] else "",
                "license_or_terms": (raw.get(domain["license"]) or "").strip() if domain["license"] else "",
                "official_url": (raw.get(domain["url"]) or "").strip() if domain["url"] else "",
                "aaos_mapping": "；".join(mapping_parts),
                "archive_path": domain["path"],
                "source_row": str(index),
            })
    if len(rows) != 132:
        raise ValueError(f"Expected 132 research records, found {len(rows)}")
    # Duplicate groups by normalized display name only; this is a cross-reference,
    # not a claim that these are 132 independent projects.
    groups: dict[str, list[str]] = defaultdict(list)
    for row in rows:
        key = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", row["record_name"].lower())
        groups[key].append(row["record_key"])
    duplicate_groups = {key: keys for key, keys in groups.items() if len(keys) > 1}
    for row in rows:
        key = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", row["record_name"].lower())
        row["duplicate_group"] = key if len(groups[key]) > 1 else ""
        row["duplicate_count"] = str(len(groups[key]))
    summary = {
        "total_with_overlap": len(rows),
        "domain_counts": counts,
        "domains": [d["label"] for d in RESEARCH_DOMAINS],
        "distinct_normalized_names": len(groups),
        "duplicate_groups": len(duplicate_groups),
        "overlap_records": sum(len(v) for v in duplicate_groups.values()),
        "top_duplicates": sorted(
            [(key, len(keys), keys) for key, keys in duplicate_groups.items()],
            key=lambda item: (-item[1], item[0]),
        )[:20],
    }
    return rows, summary


def render_research_csv(rows: list[dict[str, Any]]) -> str:
    columns = ["record_key", "domain", "record_name", "version_scope", "license_or_terms",
               "official_url", "aaos_mapping", "archive_path", "source_row", "duplicate_group", "duplicate_count"]
    buffer = io.StringIO(newline="")
    writer = csv.DictWriter(buffer, fieldnames=columns, lineterminator="\n")
    writer.writeheader()
    for row in rows:
        writer.writerow({key: row.get(key, "") for key in columns})
    return buffer.getvalue()


# ---------------------------------------------------------------------------
# Component adoption
# ---------------------------------------------------------------------------

def component_paths(product_path: str | None) -> list[str]:
    if not product_path:
        return []
    paths: list[str] = []
    for token in product_path.split(";"):
        token = re.sub(r"\s*\([^)]*\)$", "", token.strip()).strip()
        if not token or "/" not in token or " " in token or ":" in token:
            continue
        paths.append(token)
    return paths


def build_component_rows() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    ledger = load_json(SUPPLY)
    components = ledger["components"]
    if len(components) != 83 or len({c["id"] for c in components}) != 83:
        raise ValueError("Supply-chain ledger must contain 83 unique components")
    actual, partial, trial = set(ACTUAL_RUN_IDS), set(PARTIAL_REUSE_IDS), set(TRIAL_IDS)
    if actual & partial or actual & trial or partial & trial:
        raise ValueError("Adoption-level overrides must be disjoint")
    rows: list[dict[str, Any]] = []
    for component in components:
        cid = component["id"]
        disposition = component.get("disposition", "")
        if cid in actual:
            level = "实际运行"
        elif cid in partial:
            level = "局部复用"
        elif cid in trial:
            level = "试验"
        elif disposition in {"CURRENT"}:
            level = "局部复用"
        else:
            level = "参考"
        evidence = component.get("evidence")
        evidence_text = evidence if isinstance(evidence, str) else json.dumps(evidence, ensure_ascii=False)
        paths = component_paths(component.get("product_path"))
        missing = [path for path in paths if not (ROOT / path).exists()]
        declared = len(paths)
        check = ("未声明仓内产品路径（候选/参考）" if declared == 0
                 else f"声明 {declared} 项，存在 {declared - len(missing)} 项" + (f"，缺失 {missing}" if missing else ""))
        upstream_note = str(component.get("upstream_note") or "")
        if level == "实际运行":
            runtime_summary = ACTUAL_RUN_SUMMARY.get(cid, first_sentence(evidence_text, 180))
            gap = "仅限账本记载范围；未达完整融合。" + ((" " + first_sentence(upstream_note, 120)) if upstream_note else " 未核到发布/安装资格。")
        elif level == "局部复用":
            runtime_summary = "UNVERIFIED：账本未提供同版运行回执；仅有源码/锁定/有限模块证据。" + (
                " " + first_sentence(evidence_text, 110) if evidence_text else "")
            gap = "未达实际运行或完整融合；须补同版调用/拒绝/回执证据。"
        elif level == "试验":
            runtime_summary = "UNVERIFIED：账本仅为候选/决定/试验/CI 接入；未证明产品运行。" + (
                " " + first_sentence(evidence_text, 110) if evidence_text else "")
            gap = "未接入产品运行或未获运行资格；候选评估不等于采用/运行。"
        else:
            runtime_summary = "不适用：账本为参考/延期/许可阻断/拒绝；无运行声明。"
            gap = "未采用；不得计入运行或集成。"
        if upstream_note and level != "实际运行":
            gap += " 上游注记：" + first_sentence(upstream_note, 110)
        row = {
            "id": cid,
            "name": component["name"],
            "version": component.get("version") or component.get("adopted_revision") or "UNKNOWN",
            "code_license": component.get("code_license") or "UNKNOWN",
            "model_license": component.get("model_license") or "",
            "canonical_url": component.get("canonical_url") or "",
            "ledger_disposition": disposition,
            "qualification": ", ".join(component.get("qualification") or []),
            "adoption_level": level,
            "adoption_reason": {
                "实际运行": "账本 evidence 明确记载实际运行/测试/CI/安装态调用；仅按该范围。",
                "局部复用": "账本为 CURRENT，但仅源码/锁定依赖/有限模块/适配器，无同版运行回执。",
                "试验": "账本为候选评估、ADOPT/SIDECAR 决定或 CI 接入；未证明产品运行。",
                "参考": "账本为参考/延期/许可阻断/拒绝；未采用。",
                "完整融合": "无证据支持完整融合。",
            }[level],
            "adoption_path": (component.get("product_path") or component.get("adopted_wired_at") or "无产品路径（候选/参考）"),
            "runtime_status": component.get("runtime_status") or "",
            "runtime_evidence": runtime_summary,
            "actual_evidence_raw": evidence_text,
            "declared_boundary": str(component.get("decision") or ""),
            "upstream_note": upstream_note,
            "current_gap": gap,
            "this_round_path_check": f"2026-12-27 路径存在性核对：{check}；未重跑组件运行/测试",
            "ledger_updated": ledger.get("updated", ""),
        }
        rows.append(row)

    summary = {
        "total": len(rows),
        "levels": dict(Counter(row["adoption_level"] for row in rows)),
        "dispositions": dict(Counter(row["ledger_disposition"] for row in rows)),
        "path_checked": sum(1 for row in rows if row["this_round_path_check"].startswith("2026-12-27 路径存在性核对：声明")),
        "path_declared_components": sum(1 for row in rows if row["this_round_path_check"].startswith("2026-12-27 路径存在性核对：声明")),
    }
    return rows, summary


# ---------------------------------------------------------------------------
# Markdown renderers
# ---------------------------------------------------------------------------

def source_fingerprints() -> list[tuple[str, str]]:
    paths = [PLACEMENT, RESEARCH03, ATLAS, CAPABILITY_MAP, SUPPLY, ABSORPTION, COMPAT, UI_PAGES, VISUAL_INDEX]
    return [(path, sha256_file(path)) for path in paths]


def render_capability_md(rows: list[dict[str, Any]], meta: dict[str, Any]) -> str:
    counts = Counter(row["state"] for row in rows)
    four = Counter(row["four_state"] for row in rows)
    by_page = dict(sorted(Counter(row["landing_page"] for row in rows).items()))
    source_counts = Counter(row["source"] for row in rows)
    entry_counts = Counter(row["entry_state"] for row in rows)
    registered = Counter(row["registered_page"] for row in rows)
    if registered != load_json(PLACEMENT)["coverage"]["byLandingPage"]:
        raise ValueError("Historical landing pages must retain the original coverage")
    moved = [row for row in rows if row["registered_page"] != row["landing_page"]]
    lines: list[str] = []
    lines += [
        "# AAOS 能力与界面注册映射（535 条，真实实现状态矩阵）",
        "",
        f"**as-of {AS_OF} · 证据截至基线 `{CANDIDATE}` 与 2026-12-27 本机最终验收收据 · 派生投影，不是运行验收收据。**",
        "",
        "**基线边界：** 截至基线 `88593db3`；本轮修复（Python 测试、前端/P19、重建宿主等）结果见[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227)，"
        "本文件不把后续修复回填为已验证，也不代替新回执。若新同版回执关闭了本文件中的失败项，以唯一执行记录为准并由 Lead 重新生成/注明；"
        "`RUNTIME_VERIFIED` 的 22 条来自该基线 2026-12-27 收据的页面级原生限定 264/264，不是新宿主回执。",
        "页面组件、组件许可和静态 Core 命令按本次检出的前端源码生成。完整 Git、浅检出与源码包使用同一组文件。"
        "这些静态字段不改变原有验收状态。",
        "",
        "本文件回答“每个既有能力/职责/方向/未来项登记在哪里、当前到底做到哪一步、依据是什么”，不新增能力 ID、"
        "菜单、按钮或第二套界面。唯一执行记录见[当前实施进度](AAOS-UI-FIRST-EXECUTION-20261009.md#ui-placement-20261229)。"
        "12 月 27 日的[开放缺口](AAOS-OPEN-GAPS-20261227.md)仅供追溯，当前任务由活动指针所选决定界定。",
        "",
        "## 1. 口径与边界",
        "",
        "- 基线为[能力与界面位置投影](AAOS-CAPABILITY-INTERFACE-PLACEMENT.json)的 **535 条唯一 ID**："
        "350 SOURCE_REGISTERED / 104 PARTIAL / 81 NOT_EXECUTED，含 26 个未来扩展（F01–F26）与 22 个页面职责（UI-01–UI-22）。",
        "- 来源计数：" + "、".join(f"{key} {value}" for key, value in sorted(source_counts.items())) + "。",
        "- **535 位置映射不等于 535 全通过**。placement 的 `leafExecutionQualifiedHere=0`，且 535 条 "
        "`actualLeafExecutionQualified` 全部为 `false`；research03 的 `standaloneExecutionEvidence` 为 UNKNOWN（350）或 "
        "HISTORICAL_ONLY_CURRENT_UNVERIFIED（185）。",
        "- 本文件中的 `RUNTIME_VERIFIED` 仅 22 条，且全部是 UI-01–UI-22 **页面职责的页面级限定回执**："
        "2026-12-27 收据的原生限定 264/264 视图（活动页面、布局、可见提醒、底部可达性自动条件），"
        "不是叶能力执行、不是最终视觉签收。`AUTOMATED_FLOW_VERIFIED` 当前 0 条。",
        "- [SUP-053](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-ui-placement-20261229) 修订业务归属和接口。"
        "原 placement 冻结 ID、历史登记页与证据。现行业务页、二级业务、子抽屉或对象容器由[逐项规则](../../scripts/maintenance/capability_business_positions.py)派生。"
        "未接入项描述将来的容器，不能据此显示执行按钮。P23 仅聚合四库引用，无新增能力 ID。"
        "P02、P16、P22 借用原件查询，P23 的查询、预览、整理和共享调用链见[接线记录](AAOS-BACKEND-A-WIRING-HANDOFF.md)。"
        "P16 互通资格仅查历史，185 行的命令列留空。原件只读检查与人工教学交换不计其他页面的编辑命令。",
        "- **目标用户**按落点页面组（日常知识/人类学习/AI 知识与学习/资源与完整能力/系统与可靠性）归纳，"
        "**使用场景**由对象宿主及原登记名称组成；二者是工程分类与登记上下文，不是独立用户研究或真人验收证据。",
        "- 组件列只写能从当前落点页源码直接导入语句核到的模块/组件：`mature_ui_components` 来自账本已登记 UI 依赖，"
        "`functional_components` 来自落点页直接导入的仓库业务组件；它们都是**页面级**证据，不代表本条叶能力专属或已接入。"
        "未接/参考/未来项只写“落点页仅参考”，不得读成已实现。",
        "",
        "## 2. 真实实现状态矩阵",
        "",
        "| 真实状态 | 四态 | 条数 | 含义与判定依据 |",
        "| --- | --- | ---: | --- |",
    ]
    status_notes = {
        "RUNTIME_VERIFIED": "同版原生限定回执；仅 UI-01..UI-22 页面级（264/264 视图），不含叶级业务。",
        "AUTOMATED_FLOW_VERIFIED": "有同版自动化流程回执并映射到该条；当前 0。",
        "UI_ENTRY_ONLY": "有正式页面/对象上下文与能力族声明；族声明 core_native/worker_backed；叶级运行未独立验证。",
        "PARTIAL": "兼容方向历史有部分回执（104 条）；仅登记版本，当前未复验。",
        "NOT_IMPLEMENTED": "原始能力所属能力族声明 not_implemented（6 族）；无叶级实现。",
        "NOT_EXECUTED": "兼容方向历史未执行（81 条）；不是已实现。",
        "PLANNED": "F01–F26 未来扩展；未注册/未启用/未授权/未执行。",
        "REFERENCE_ONLY": "平台特色仅参考；无独立入口/验收/执行。",
        "DESIGN_INTENT_ONLY": "调研补充/蓝图交叉/教学情境，仅设计意图；未验。",
    }
    for status in ALLOWED_STATUSES:
        lines.append(f"| `{status}` | {FOUR_STATE[status]} | {counts.get(status, 0)} | {status_notes[status]} |")
    lines += ["", "**四态汇总：** " + "；".join(f"{key} {value}" for key, value in four.items()) + "。",
              "",
              "> 注意：`UI_ENTRY_ONLY` 的 117 条只是“有入口/族声明”，不是已实现；`PARTIAL` 的 104 条是历史互通方向的部分回执，"
              "不是本候选已通过。`RUNTIME_VERIFIED` 的 22 条是页面级，不可外推为叶能力。",
              "",
              "### 2.1 正式业务页与原登记页",
              "",
              "| 页面 | 现行业务位置 | 历史登记 |", "| --- | ---: | ---: |"]
    for page, count in by_page.items():
        lines.append(f"| {page} | {count} | {registered[page]} |")
    lines += ["", f"历史登记与 placement `coverage.byLandingPage` 一致。{len(moved)} 项未实现能力按业务语义调整当前落点，原页证据不迁移。", "",
              *[f"- `{row['id']}` {row['registered_page']} → {row['landing_page']} · {row['l3_position']}" for row in moved],
              "",
              "### 2.2 页面级运行回执（不提升叶级）",
              "",
              "| 范围 | 实际结果（2026-12-27 收据） | 不证明 |",
              "| --- | --- | --- |",
              f"| 原生限定 | {RECEIPT['native_views']['passed']}/{RECEIPT['native_views']['total']} 视图通过；{RECEIPT['native_views']['scope']}；{RECEIPT['native_views']['state']} | 叶级业务、安装版、最终视觉签收 |",
              f"| 浏览器 | {RECEIPT['browser_views']['passed']}/{RECEIPT['browser_views']['total']} 路由视图与 44 滚动区域通过；{RECEIPT['browser_views']['state']} | 原生或最终验收 |",
              f"| 动作中心点 | {RECEIPT['action_center_hits']['hit']}/{RECEIPT['action_center_hits']['total']} 命中；P19 在 1920×1080 四种风格每次 {RECEIPT['p19_center_hits_at_1920']['hit']}/{RECEIPT['p19_center_hits_at_1920']['total']} | 人工可达性与视觉签收 |",
              f"| 测试分项 | 最近分项记录 {RECEIPT['python']['passed']} 通过 / {RECEIPT['python']['failed']} 失败 / {RECEIPT['python']['skipped']} 跳过（非一次全量通过） | 全量 pytest 绿 |",
              "",
              "完整说明、失败归因与未验项见[开放缺口](AAOS-OPEN-GAPS-20261227.md)及[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227)。"
              " 上述数字绑定基线 `88593db3` 与 2026-12-27 收据；本轮重建宿主/修复的新结果以唯一执行记录为准。",
              "",
              "## 3. 535 条全量清单",
              "",
              "下表覆盖全部 535 条，可按 ID 或名称检索；`依据`列为压缩摘要，完整依据在 CSV `status_basis`。",
              "",
              "**CSV 字段索引（每行 535 条同一结构）：** `id`（唯一能力/职责/方向 ID）、`label`、`source`（原始能力/兼容方向/平台特色/未来扩展/页面职责/调研补充/蓝图交叉项/教学情境）、"
              "`entry_state`（350/104/81 原口径）、`evidence_boundary`、`family_id` / `family_declaration`（16 族声明）、"
              "`business_owner`（一级/二级/落点业务归属）、`target_user`（按页面组归纳）、`usage_scenario`、`object_context`、"
              "`l1` / `l2` / `l3_position`（一级工作区/二级菜单/三级页面或操作位置）、`registered_page`（原登记）、"
              "`landing_page`（现行业务页）、`landing_page_title`（该页冻结职责名，现行入口见 `l1`、`l2`、`l3_position`）、`host_evidence_files`（宿主及 AI 页面按实际子组件区分的证据文件）、"
              "`source_version`（固定版本与来源）、`interface_input` / `interface_output`（输入与输出）、"
              "`permission` / `failure_fallback`（授权和失败降级）、`display_status`（对用户的登记状态）、"
              "`carrier`（主业务面/图谱/阅读器·编辑器/专业画布/弹窗/扩展槽等）、`frontend_component`（落点源组件与分发器）、"
              "`mature_ui_components`（页面级成熟 UI 组件、版本、许可证、账本 ID）、`functional_components`（落点页直接导入的业务组件）、"
              "`component_scope`、`backend_interface_evidence`（叶级或族级接口证据）、`page_core_commands`（页面命令上下文，AI 页区分实际挂载分支，互通方向无命令，不代表叶级接入）、"
              "`data_structure`、`permission_boundary`、`acceptance_case`、`state`（真实状态）、`four_state`（四态）、`status_basis`（完整依据）、"
              "`status_basis_short`、`leaf_runtime_qualified`（全部 false）、`research_standalone_evidence`、`placement_evidence_file`、"
              "`source_version_license`、`notes`。",
              "",
              "| ID | 能力/职责/方向 | 来源 | 落点 | 承载方式 | 四态 | 真实状态 | 依据（摘要） |",
              "| --- | --- | --- | --- | --- | --- | --- | --- |"]
    for row in rows:
        lines.append(
            "| `{id}` | {label} | {source} | {page} {title} | {carrier} | {four} | `{state}` | {basis} |".format(
                id=row["id"], label=md_escape(row["label"]), source=md_escape(row["source"]),
                page=row["landing_page"], title=md_escape(f"{row['l1']} › {row['l2']} › {row['l3_position']}"),
                carrier=md_escape(row["carrier"]), four=md_escape(row["four_state"]),
                state=row["state"], basis=md_escape(row["status_basis_short"]),
            ))
    lines += ["", "## 4. 派生来源与同步校验", "",
              "本文件与同名 CSV 由 `scripts/maintenance/generate_capability_interface_docs.py` 从下列输入派生；"
              "`--check` 验证字节级同步。来源指纹（SHA-256）：", "",
              "| 输入 | SHA-256 |", "| --- | --- |"]
    for path, digest in source_fingerprints():
        lines.append(f"| `{path}` | `{digest}` |")
    lines += ["", "复生成/校验：`python -B scripts/maintenance/generate_capability_interface_docs.py --check`。"
              "生成物变化意味着输入或代码注册表变化，需重跑测试并更新唯一执行记录中的真实进度。"
              "后续新同版回执（如本轮重建宿主/新矩阵）由 Lead 在生成器的 `RECEIPT` 常量与 `RUNTIME_VERIFIED` 依据中更新后重生成；"
              "不要手改本文件，否则 `--check` 会失败。", ""]
    return "\n".join(lines)


def render_capability_csv(rows: list[dict[str, Any]]) -> str:
    columns = [
        "id", "label", "source", "entry_state", "evidence_boundary", "family_id", "family_declaration",
        "business_owner", "target_user", "usage_scenario", "object_context", "l1", "l2", "l3_position",
        "source_version", "interface_input", "interface_output", "permission", "failure_fallback", "display_status",
        "registered_page", "landing_page", "landing_page_title", "carrier", "frontend_component",
        "host_evidence_files", "mature_ui_components",
        "functional_components", "component_scope", "backend_interface_evidence", "page_core_commands",
        "data_structure", "permission_boundary", "acceptance_case", "state", "four_state", "status_basis",
        "status_basis_short", "leaf_runtime_qualified", "research_standalone_evidence",
        "placement_evidence_file", "source_version_license", "notes",
    ]
    buffer = io.StringIO(newline="")
    writer = csv.DictWriter(buffer, fieldnames=columns, lineterminator="\n")
    writer.writeheader()
    for row in rows:
        writer.writerow({column: row.get(column, "") for column in columns})
    return buffer.getvalue()


def render_future_md(future: dict[str, Any]) -> str:
    items = future["items"]
    lines: list[str] = [
        "# AAOS 未来扩展 26 项：页面容器、扩展槽与接入合同",
        "",
        f"**SUP-053 业务归位 · 历史证据截至 {AS_OF} 候选 `{CANDIDATE}` · 26 项全部 PLANNED_NOT_INTEGRATED。**",
        "",
        "本文件是既有 535 条中 26 个未来能力（F01–F26）的**规划合同**，不是已接入、已安装、已授权或已验收声明。"
        "不新增能力 ID、不新增一级导航、不新建第二套桌面壳、不在业务区堆放空占位或虚假可用按钮。"
        "执行范围见[SUP-054](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-final-integration-20261230)，业务归位见[SUP-053](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-ui-placement-20261229)，历史依据见[SUP-045 §40.3](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-two-lane-delivery-20261225)、"
        "[SUP-047](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-native-learning-20261226) 与"
        "[当前能力映射](AAOS-CAPABILITY-INTERFACE-MAP.md)；研究来源见[2026-12-25 未来蓝图](../../reports/history/aaos-research-20261225/05-当前业务与扩展规划/02-未来能力与前端扩展接入蓝图.md)。",
        "",
        "## 1. 总则（26 项共同遵守）",
        "",
        "- **定位**：F01–F26 是既有登记，只是尚未接入；不是新发现，也不是可执行能力。"
        f"当前 `integrated/installed/enabled/authorized` 全部为 `false`，`ui_action_allowed=false`。",
        "- **页面与容器**：沿用既有业务归属，在 23 页与协作的真实业务上下文、对象级工具栏、右侧检视器或受控扩展槽出现；"
        "未接时不渲染可执行按钮/空占位，仅在 P17 能力目录与 P15 资源扩展显示登记名称、来源、未接原因。",
        "- **不导入完整独立 UI、不嵌入网页冒充**：OpenMAIC/DeepTutor/外部产品仍只按模块/合同适配；不复制其整站壳、账号、数据库或自动联网。"
        "详见[上游融合缺口](AAOS-UPSTREAM-FUSION-GAPS.md)。",
        "- **注册/启用/授权/执行分离**：安装≠启用≠授权≠真实执行≠已验收；所有写入仅由 Rust Core 执行，"
        "worker/adapter 只产出候选，校验后原子提交。",
        "- **默认关闭与失败降级**：无授权/无模型/无网络/版本不匹配/超预算均 fail-closed，清晰显示原因；旧历史与原件保留。",
        "- **合同模板**（下方 JSON `contract_template` 为机器可读版本）：",
        "",
        f"  - 注册：{FUTURE_CONTRACT_TEMPLATE['registration']}",
        f"  - 入口：{FUTURE_CONTRACT_TEMPLATE['entry']}",
        f"  - 启停：{FUTURE_CONTRACT_TEMPLATE['enable_disable']}",
        f"  - Core 拒错：{FUTURE_CONTRACT_TEMPLATE['core_reject']}",
        "",
        "## 2. 26 项摘要",
        "",
        "| ID | 既有标签 | 优先级 | 落点/容器 | 拟槽位 | 工具栏/入口（拟） | 状态 |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for item in items:
        lines.append(
            "| `{id}` | {label} | {priority} | {container} | `{slot}` | {toolbar} | `{state}` |".format(
                id=item["id"], label=md_escape(item["label"]), priority=md_escape(item["priority"]),
                container=md_escape(item["container"]), slot=item["slot"],
                toolbar=md_escape(item["toolbar"]), state=item["current_state"],
            ))
    lines += ["", "## 3. 逐项接入合同（通用模板 + 每项差异）", "",
              "以下每项均包含注册、入口、版本兼容、权限、启停、失败降级、卸载、数据迁移、Core 拒错与建议验收。"
              "槽名/工具栏/错误类都是待实现合同；**未接入前不得显示虚假可用按钮**。", ""]
    for item in items:
        lines += [
            f"### {item['id']} · {item['label']}",
            "",
            f"- **优先级 / 状态**：{item['priority']}；`{item['current_state']}`（未接入、未安装、未启用、未授权、不可执行）。",
            f"- **落点/容器**：{item['container']}（{item['landing_page']} · {item['display_context']}）。"
            f"落点宿主组件：`{item['host_component']}` → `{item['dispatch']}`；本项尚未接入该容器。",
            f"- **工具栏/入口（拟）**：{item['toolbar']}；对象上下文：{item['object_context']}。",
            f"- **扩展槽 / 承载**：`{item['slot']}`（{item['carrier']}；kind={item['kind']}）。",
            f"- 当前技术宿主 `{item['host_anchor']}` 接受 {'、'.join(item['accepted_objects'])}，仅描述对象边界。",
            f"- **数据对象**：{item['objects']}。",
            f"- 以{item['source_version']}定位。输入为{item['interface_input']}，输出为{item['interface_output']}。",
            f"- **注册**：{item['registration']}",
            f"- **入口合同**：{item['entry']}",
            f"- **版本兼容**：{item['version_compat']}",
            f"- **权限**：{item['permission']}",
            f"- **启停**：{item['enable_disable']}",
            f"- **失败降级**：{item['failure_fallback']}",
            f"- **卸载**：{item['uninstall']}",
            f"- **数据迁移**：{item['data_migration']}",
            f"- **Core 拒错协议**：{item['core_reject']}",
            f"- **对照候选（不等已接）**：{item['candidates']}。",
            f"- **建议验收（未执行）**：{item['acceptance']}。",
            f"- **交叉入口（登记）**：{'；'.join(item['cross_entry_points']) or '无'}。",
            "",
        ]
    lines += ["## 4. 机器可读数据与校验", "",
              "- 机器可读合同：[AAOS-FUTURE-EXTENSION-SLOTS.json](AAOS-FUTURE-EXTENSION-SLOTS.json)（含 26 项完整字段与 `contract_template`）。",
              "- 修订/生成：`python -B scripts/maintenance/generate_capability_interface_docs.py --check`；"
              "全部 26 项由 placement 与 2026-12-25 研究档案派生。",
              "- 未实现项全部保留未验状态；任何接入动作必须先更新 Supersession/授权与唯一执行记录，而不是只改本文件。", ""]
    return "\n".join(lines)


def render_component_md(rows: list[dict[str, Any]], summary: dict[str, Any], ledger: dict[str, Any]) -> str:
    lines: list[str] = [
        "# AAOS 组件采用与供应链登记（83 项）",
        "",
        f"**as-of {AS_OF} · 供应链账本更新 {ledger.get('updated', '')} · 派生投影，不是运行验收。**",
        "",
        "本文件把[供应链账本](../truth/SUPPLY_CHAIN_LEDGER.json)的 83 项逐条映射到五级采用口径："
        "参考 / 试验 / 局部复用 / 实际运行 / 完整融合。**登记、源码存在、装包、候选评估都不是已运行**；"
        "“完整融合”本轮为 **0 项**，没有任何上游被证明完整融合。",
        "",
        "## 1. 五级口径与计数",
        "",
        "| 等级 | 条数 | 判定标准 |",
        "| --- | ---: | --- |",
    ]
    for level, definition in LEVEL_DEFINITIONS:
        lines.append(f"| {level} | {summary['levels'].get(level, 0)} | {definition} |")
    lines += ["", f"合计 **{summary['total']}** 项；原始处置计数：" + "、".join(
        f"{key} {value}" for key, value in sorted(summary["dispositions"].items())) + "。",
        "",
        "**三层证据口径（避免混淆）：**",
        "",
        "1. **历史登记**：账本（updated 2026-12-25；审计快照 2026-11-12）与 2026-10-08 等历史回执中的采用/候选/参考决定。",
        "2. **本轮核验（2026-12-27）**：仅核对账本 83 项身份/版本/许可/URL/采用路径字段，并对声明的仓内产品路径做存在性检查；"
        f"声明产品路径的 {summary['path_declared_components']} 项均已逐项检查（见 CSV `this_round_path_check`）；**未重跑任何组件运行测试**。",
        "3. **实际运行**：只有账本 evidence 明确记载实际运行/测试/CI/安装态调用才标为“实际运行”，且仅限该证据范围；"
        "本轮未新增运行回执。",
        "",
        f"**警告：** `实际运行` {summary['levels'].get('实际运行', 0)} 项不是“完整融合”；`参考` {summary['levels'].get('参考', 0)} 项包含候选评估、延期、许可阻断与拒绝；"
        "`局部复用` 的源码/锁定依赖存在不等于已在本候选运行；`试验` 不进入产品运行声明。",
        "",
    ]
    sections = [
        ("实际运行（13，仅账本证据范围）", "实际运行"),
        ("局部复用（16，源码/锁定/有限模块；无同版运行回执）", "局部复用"),
        ("试验（27，候选评估/ADOPT/SIDECAR 决定/CI 接入；未证明产品运行）", "试验"),
        ("参考 / 延期 / 许可阻断 / 拒绝（27）", "参考"),
    ]
    sections = [(title.replace("13", str(summary["levels"].get("实际运行", 0))).replace("16", str(summary["levels"].get("局部复用", 0))), level)
                for title, level in sections]
    for title, level in sections:
        lines += [f"## {title}", "",
                  "| ID | 组件 | 版本 | 许可证 | 官方/源码 URL | 采用路径（产品落点） | 运行/调用证据 | 当前缺口 |",
                  "| --- | --- | --- | --- | --- | --- | --- | --- |"]
        for row in rows:
            if row["adoption_level"] != level:
                continue
            url = row["canonical_url"] or ""
            url_cell = f"[source]({url})" if url.startswith(("http://", "https://")) else "-"
            lines.append(
                "| `{id}` | {name} | {version} | {license} | {url} | {path} | {evidence} | {gap} |".format(
                    id=row["id"], name=md_escape(row["name"]), version=md_escape(row["version"]),
                    license=md_escape(row["code_license"]), url=url_cell,
                    path=md_escape(row["adoption_path"]),
                    evidence=md_escape(first_sentence(row["runtime_evidence"], 170)),
                    gap=md_escape(first_sentence(row["current_gap"], 130)),
                ))
        lines.append("")
    lines += ["## 完整融合（0）", "",
              "**0 项。** 账本与现有源码没有一项显示“完整上游能力/产品已在 AAOS 内融合并同版端到端验证”。"
              "OpenMAIC 与 DeepTutor 仅局部融合，逐模块差距见[上游融合缺口](AAOS-UPSTREAM-FUSION-GAPS.md)。",
              "",
              "## 许可证与来源提示", "",
              "- 逐项版本/许可/URL/采用路径/账本原文证据/决策边界/上游注记/本轮路径核对，见[同名 CSV](AAOS-COMPONENT-ADOPTION.csv)。",
              "- 已记录的许可缺口示例：Motion 的 MIT 文本仅在未跟踪 node_modules，缺 tracked notice（账本 2026-12-25 指出）；"
              "`@floating-ui/react-dom` 在 node_modules 缺失（MODULE_NOT_FOUND）；Radix Select 路径包在 node_modules 缺失；"
              "这些属于源码/安装资格缺口，不等于运行通过。",
              "- 许可未知、复核阻断或拒绝的条目不得以“参考”名义混入运行；模型/权重/素材许可与代码许可分开记录。",
              "",
              "## 来源与同步", "",
              f"来源：`docs/truth/SUPPLY_CHAIN_LEDGER.json`（SHA-256 `{sha256_file(SUPPLY)}`）。"
              "由 `scripts/maintenance/generate_capability_interface_docs.py` 生成；`--check` 校验同步。", ""]
    return "\n".join(lines)


def render_component_csv(rows: list[dict[str, Any]]) -> str:
    columns = [
        "id", "name", "version", "code_license", "model_license", "canonical_url",
        "ledger_disposition", "qualification", "adoption_level", "adoption_reason",
        "adoption_path", "runtime_status", "runtime_evidence", "actual_evidence_raw",
        "declared_boundary", "upstream_note", "current_gap", "this_round_path_check", "ledger_updated",
    ]
    buffer = io.StringIO(newline="")
    writer = csv.DictWriter(buffer, fieldnames=columns, lineterminator="\n")
    writer.writeheader()
    for row in rows:
        writer.writerow({column: row.get(column, "") for column in columns})
    return buffer.getvalue()


def render_upstream_md(research_summary: dict[str, Any]) -> str:
    openmaic = UPSTREAM["OpenMAIC"]
    deeptutor = UPSTREAM["DeepTutor"]
    lines: list[str] = [
        "# OpenMAIC / DeepTutor 上游融合差距与 132 条研究记录对应",
        "",
        f"**as-of {AS_OF} · 候选 `{CANDIDATE}` · 本轮只读取官方发布/标签与本仓保留件，未执行上游或新集成。**",
        "",
        "本文件对比当前可核验官方最新版本与 AAOS 保留/已用版本，逐模块列出真实接入、局部融合、缺口、许可与来源；"
        "并说明 132 条研究记录（含重复）与归档的对应关系。**不是集成宣告，不导入完整独立 UI，不嵌入网页冒充。**",
        "现行决定见[SUP-047](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-native-learning-20261226) 与"
        "[学习吸收登记](AAOS-LEARNING-ABSORPTION.json)；完整 535 映射见[能力接口映射](AAOS-CAPABILITY-INTERFACE-MAP.md)。",
        "",
        "## 1. 当前版本对比（官方 release/tag，as-of 2026-12-27）",
        "",
        "| 项目 | 仓库 | AAOS 保留 | AAOS 实际使用 | 官方最新 | 发布日期 | 最新 commit | 许可 | 官方 URL |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
        f"| OpenMAIC | {openmaic['repository']} | {openmaic['retained']}（历史清单 3,830 项，原路径选件 11 项） | 固定 1.3.0 模块 + 个别 1.7.1 选择件（局部） | **{openmaic['release']}** | {openmaic['release_date']} | `{openmaic['commit']}` | {openmaic['license']} | [release]({openmaic['release_url']}) |",
        f"| DeepTutor | {deeptutor['repository']} | {deeptutor['retained']}（历史清单 4,471 项，选件 9 项及第三方声明） | 1.7.1 评分/问题/练习/反馈等窄模块（局部） | **{deeptutor['release']}** | {deeptutor['release_date']} | `{deeptutor['commit']}` | {deeptutor['license']} | [release]({deeptutor['release_url']}) |",
        "",
        f"- 核验来源：GitHub API `repos/THU-MAIC/OpenMAIC/git/ref/tags/v1.7.1`（commit `5452b1bd...`）与 "
        "`releases/tags/v1.7.1`、`releases/tags/v1.7.0`；`repos/HKUDS/DeepTutor/git/ref/tags/v1.7.7`（tag 对象 `01e9f16c...` → commit `1961fbe9...`）"
        "与 `releases/tags/v1.7.7`/`v1.7.6`/`v1.7.4` 及官方 changelog；均为 2026-12-27 读取。",
        f"- 历史快照清单见 `{openmaic['retained_manifest']}`（3,830 文件，archive SHA-256 `7cea2a58...`，LICENSE MIT `ba252563...`）；"
        f"`{deeptutor['retained_manifest']}`（4,471 文件，archive SHA-256 `9614f50c...`，LICENSE Apache-2.0 `cd2f54e1...`）。"
        "两份清单均标记 `runtime_integration=NOT_WIRED_BY_THIS_SNAPSHOT`。吸收登记与收据中的 `upstream_files`"
        "（OpenMAIC 4,712、DeepTutor 6,068）对应所列新版上游的文件数。当前仓库仅保留经筛选的内容，各项实际运行证据另核。",
        "- 发布说明中的功能为上游官方声明，不构成本项目已接或已验证；候选评估/许可/资源仍需逐项核验。",
        "",
        "## 2. OpenMAIC：1.3.0 保留 vs 1.7.1 官方（逐模块）",
        "",
        "| 模块 | 本仓真实落点/来源 | 实际接入/局部融合 | 缺口/未接 | 差距级别 |",
        "| --- | --- | --- | --- | --- |",
    ]
    for name, source, actual, gap, severity in OPENMAIC_MODULES:
        lines.append(f"| {md_escape(name)} | {format_source_refs(source)} | {md_escape(actual)} | {md_escape(gap)} | {severity} |")
    lines += [
        "",
        "**OpenMAIC 1.3.0 → 1.7.1 功能差异摘要（来自官方 release/CHANGELOG，未逐 PR 审计）：**",
        "",
        "- 1.4.0：资产迁移 v4（保留文档资产）、存储/数据库迁移与旧版并行禁忌；模型/语音配置变更；新版首页等（见官方 CHANGELOG）。",
        "- 1.5.0：新首页与通用发布；渲染/导出队列位置字段变更（见官方 CHANGELOG）。",
        "- 1.6.0：PBL 导师陪伴/解释板、耐用视频导出、包化渲染（`@openmaic/renderer` 0.2.5、`@openmaic/editor` 0.0.14）、"
        "Provider 配置迁移、ChatGPT 登录预览等（[v1.6.0 release](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.6.0)）。",
        "- 1.7.0：四阶段 PBL 课堂、可运行编程项目与离线沙箱、本地 PPTX 提取、ElevenLabs 声音克隆、"
        "MiniMax-M4/小米 MiMo Token Plan、模型图片/视频尺寸本地校验、`@openmaic/exporter`、provider 破坏性迁移、"
        "agent runner schema v5、媒体代理大小/超时安全（[v1.7.0 release](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.7.0)）。",
        "- 1.7.1：仅 provider transport 解压后大小上限修复（8/32/64/200/256 MiB 分级、超大模型列表 502 不重试）与安全公告 "
        "GHSA-3qc9-r3w9-wqhp；无配置/数据库/API 变更（[v1.7.1 release](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.7.1)）。",
        "- **AAOS 当前只接窄模块**：1.3.0 DSL/生成/replay/PPTX 导入等与 v1.7.1 的 `course-end`/`visible-client-rect` 两个选择件；"
        "未接四阶段 PBL 全流程、可运行编程项目、声音克隆、exporter、完整新 UI/服务/存储迁移。",
        "",
        "## 3. DeepTutor：1.7.1 保留 vs 1.7.7 官方（逐模块）",
        "",
        "| 模块 | 本仓真实落点/来源 | 实际接入/局部融合 | 缺口/未接 | 差距级别 |",
        "| --- | --- | --- | --- | --- |",
    ]
    for name, source, actual, gap, severity in DEEPTUTOR_MODULES:
        lines.append(f"| {md_escape(name)} | {format_source_refs(source)} | {md_escape(actual)} | {md_escape(gap)} | {severity} |")
    lines += [
        "",
        "**DeepTutor 1.7.1 → 1.7.7 功能差异摘要（官方 release notes/changelog）：**",
        "",
        "- 1.7.2（2026-11-06）：Apple Silicon/Intel 与 Windows 安装包；选中文字朗读；模型配置/精通之路/检索/更新可靠性；"
        "设置发现模型与批量导入、命令面板、文档按需加载、BM25 点号标识、Notebook/收藏只读工具。",
        "- 1.7.3（2026-11-16）：阅读连续缩放与更稳批注；书籍编辑 diff 前审；搜索增加 DeepSeek/SpecStream/SearchApi；"
        "配置 ACP 进程作为本地子 agent；练习/精通路径保留上下文；桌面升级试用与回滚。",
        "- 1.7.4（2026-11-20）：桌面安全更新，替换运行时签名密钥（凭证暴露后轮换）；新公钥验证、旧运行时备份与回退。",
        "- 1.7.5（2026-12-03）：Linux x64 桌面包；macOS 原生标题栏；LiteLLM/WebRouter/WorkBuddy Provider；中文繁体/波斯语等。",
        "- 1.7.6（2026-12-10）：聊天内显示知识库图；Mastery Path 保留原写作答案、可编辑主题材料；EduHub 技能 PR；"
        "PDF 超链接、移动拍照输入、DeepSeek TTS/Atlas/Volcengine/Doubao/PaddleOCR/WebRouter；独立 Manim 环境。",
        "- 1.7.7（2026-12-12/13）：流式时排队追问；聊天内引用 PDF 预览；EPUB 附件；Notebook 导入 Word/Markdown/PDF 文字；"
        "OCR 前置扫描；删页子页上移；流空闲超时、Math Animator 超时、MinerU 设置、GLM-5.3/5.4、Fake-IP 代理；EduHub 浏览与 PocketBase 会话迁移。",
        "- **AAOS 当前只接 1.7.1 的窄模块**：客观评分、问题规范/turn、练习导入、教学反馈、响应恢复候选、候选文档/读回 helper；"
        "1.7.2–1.7.7 的 Mastery Path、聊天 PDF/EPUB/Notebook、队列追问、Provider 扩展、桌面/数据库迁移均未接入。"
        "（[v1.7.7 release](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.7)、[v1.7.6](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.6)、[v1.7.4](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.4)）",
        "",
        "## 4. 许可、来源与边界",
        "",
        "- **OpenMAIC：MIT**（LICENSE 1065 B，SHA-256 `ba252563743227138231604c9138dd400faca5a10c3cf206b466e5466c565a19`）；"
        "子包 `@openmaic/*` 各自 package/许可证随 vendor ORIGINALS 核验；模型、媒体、部署资源与云额度另计。",
        "- **DeepTutor：Apache-2.0**（LICENSE 11,408 B，SHA-256 `cd2f54e1e5066644023203dcbd956776a9f4ef6eb8b6225afe1ffa2d380fede4`）；"
        "选件与第三方声明保留在 `upstream/`，模块适配保留版权与 NOTICE。模型、服务商及技能的许可另核。",
        "- **不导入完整独立 UI、不嵌入网页冒充**：两项目均保留来源/模块级适配，不运行其完整产品壳、账号、PocketBase 或第二数据库；"
        "SSO/移动端/完整课堂 UI 不进入正式产品。",
        "- 上游版本每天可能变化；本文件 as-of 2026-12-27，后续实施前须重新核对官方 release/tag、commit、子包许可与 NOTICE，"
        "不得把本页版本当永久最新。未查到/未运行的均保持 UNVERIFIED。",
        "",
        "## 5. 132 条研究记录含重复的对应关系（110 + 14 + 8）",
        "",
        "研究归档为[2026-12-25 公开档案](../../reports/history/aaos-research-20261225/README.md)；"
        "132 条 = 四份分域 22+40+24+24=110，另 14 条官方补充，另 8 条 MUSE R11 独立复核去重补充；**含交叉重复，不是 132 个独立应用，更不是 132 项集成**。",
        "",
        "| 域 | 记录数 | 归档文件 |",
        "| --- | ---: | --- |",
        f"| 资料与知识管理（PKM） | 22 | `{RESEARCH_DOMAINS[0]['path']}` |",
        f"| 教学与人的学习 | 40 | `{RESEARCH_DOMAINS[1]['path']}` |",
        f"| AI 双向学习 | 24 | `{RESEARCH_DOMAINS[2]['path']}` |",
        f"| 科研工程复现实践 | 24 | `{RESEARCH_DOMAINS[3]['path']}` |",
        f"| 官方补充 | 14 | `{RESEARCH_DOMAINS[4]['path']}` |",
        f"| MUSE 独立复核补充 | 8 | `{RESEARCH_DOMAINS[5]['path']}` |",
        f"| **合计（含重复）** | **{research_summary['total_with_overlap']}** | 见下 CSV |",
        "",
        f"- 按名称规范化后的去重口径：{research_summary['distinct_normalized_names']} 个不同名称、"
        f"{research_summary['duplicate_groups']} 个重复组、覆盖 {research_summary['overlap_records']} 条记录；"
        "重复是同一产品/标准在多个分域/补充中被重复研究，不代表多个集成。",
        "- 逐条 132 行映射（域名、记录名、版本/日期、许可/条款、官方 URL、AAOS 原对应列、归档路径、原表行号、重复组）"
        "见[AAOS-RESEARCH-132-MAPPING.csv](AAOS-RESEARCH-132-MAPPING.csv)。该 CSV 仅抄录原表对应列，不新增能力 ID；"
        "能力/页面唯一正本仍为[535 映射](AAOS-CAPABILITY-INTERFACE-MAP.md)与 placement。",
        "- **证据分层**：本轮（2026-12-27）只做归档清点/映射与上游 release/tag 核验；132 条研究记录本身是 2026-12-25 的"
        "历史研究来源（A0/A1 官方资料与源码观察），不是本轮运行、集成或验收证据；未逐条重新联网核对 132 个上游的当日最新版本。"
        "供应链 83 项采用等级见[组件采用](AAOS-COMPONENT-ADOPTION.md)，与本研究记录不互相替代。",
        "- 重复最多的名称（规范化分组，前 20）：" + "；".join(
            f"{name}×{count}" for name, count, _ in research_summary["top_duplicates"][:20]) + "。",
        "",
        "## 6. 与学习吸收登记的对应",
        "",
        f"[AAOS-LEARNING-ABSORPTION.json](AAOS-LEARNING-ABSORPTION.json) 按 9 组能力（涉及 41 个既有 ID 条目）登记"
        "固定原件伴读、诊断/路径、教材/大纲、课件/课堂、互动演示、练习/评分/复测、复习、课堂迁出、模型传输；"
        "本文件逐模块差距与 9 组重叠但不新增编号。各组 owner 当前文件、对象与剩余验证项以该 JSON 为准；"
        "其中每组的 `remaining` 仍为待验，不能因本文件写入而改为通过。",
        "",
        "## 7. 本轮未验与后续",
        "",
        "- 未运行 OpenMAIC/DeepTutor 产物或新版服务；未下载/安装最新上游；未调用模型；未将任何新模块接入产品。",
        "- 未逐 PR 审计 1.3.0→1.7.1、1.7.1→1.7.7 的全部提交；仅核对官方 release/tag/CHANGELOG 与本仓保留源码。",
        "- 自签日期 2026-12-27；如上游发布更新，需重新核验。后续逐项接入仍归唯一执行记录与[开放缺口](AAOS-OPEN-GAPS-20261227.md)的 UF05/H01 等入口。",
        "",
        "复生成/校验：`python -B scripts/maintenance/generate_capability_interface_docs.py --check`。", ""]
    return "\n".join(lines)


def render_open_gaps_md(rows: list[dict[str, Any]], components: dict[str, Any],
                        future: dict[str, Any], research_summary: dict[str, Any]) -> str:
    counts = Counter(row["state"] for row in rows)
    lines: list[str] = [
        "# AAOS 开放缺口与未通过项（2026-12-27）",
        "",
        f"**截至基线 `{CANDIDATE}`（2026-12-27 最终验收收据） · 本文件只登记未实现/未通过/未验，不是发布许可。**",
        "",
        "**基线边界：** 截至基线 `88593db3`；本轮修复结果见唯一执行记录。本文件是基线收据的缺口快照，"
        "不把后续修复回填为已验；若本轮 Python 测试、前端/P19、重建宿主/新同版矩阵已由唯一执行记录关闭某项，"
        "则以新回执为准并在执行记录更新，不将本文件仍记为当前失败。",
        "",
        "依据：2026-12-27 本机最终验收收据（外部验证目录 `_AAOS-Final-Verify-20261226/AAOS-最终验收收据.md`，非仓内文件）与"
        "[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227)。收据结论：**六道交付门中第 4 门 FAIL**，"
        "候选保留、主线不动；没有打分、发布、合并、增加付费额度或批量清理。",
        "",
        "## 1. 收据总览（不平均、不掩盖）",
        "",
        "| 交付门 | 结果 | 可复核结论 |",
        "| --- | --- | --- |",
    ]
    for gate, result in RECEIPT["gates"].items():
        detail = {
            "1 唯一工作区": "单一工作树，6,458 文件；现行树对象完整，工作树干净。",
            "2 历史原字节及恢复": "原始清单 226/226；远端独立对象库及实际恢复一致；完整私有历史异地灾备/全量可运行恢复未验。",
            "3 现行目录与权威": "现行目录/权威/依赖/路由/架构通过；旧 M0 专用检查仍 FAIL（历史指针层）。",
            "4 CI、业务、原生与视觉": "标准 Python 有失败与跳过；云端候选 CI 未运行；安装器、正向授权、真实跨平台互通、七类真人完整业务、最终视觉签收未通过。",
            "5 云端身份": "候选由 Git/GitHub API 双向核验；合并资格仍 BLOCKED。",
            "6 本地清理分类": "按路径/来源/大小/保护理由登记；可删 0、实际清理 0（限定范围）。",
        }[gate]
        lines.append(f"| {gate} | **{result}** | {detail} |")
    lines += [
        "",
        "**已有限通过（不能外推）：**",
        "",
        f"- 原生限定 PASS：{RECEIPT['native_views']['passed']}/{RECEIPT['native_views']['total']} 视图（活动页面、布局、可见提醒、底部可达自动条件）；"
        f"浏览器 {RECEIPT['browser_views']['passed']}/{RECEIPT['browser_views']['total']} 路由视图；"
        f"动作中心点 {RECEIPT['action_center_hits']['hit']}/{RECEIPT['action_center_hits']['total']}。",
        f"- 最近 Python 分项记录 {RECEIPT['python']['passed']} 通过 / {RECEIPT['python']['failed']} 失败 / {RECEIPT['python']['skipped']} 跳过；"
        "前端 327 文件 / 4,154 项通过、Rust/Tauri 定向集通过（收据）；均不等于全量/云端/安装态通过。",
        f"- 七类角色：{RECEIPT['seven_role']}；模型：{RECEIPT['model']}。",
        "",
        "## 2. 发布必须项 vs 后续增强项",
        "",
        "- **MUST（当前发布/合并必须）**：收据第 4 门 FAIL 原因与收据“继续条件”1–2。"
        "包括：旧桌面路由/长路径/符号链接环境、H01 严格、P19 原生预览与存储、真实模型授权调用、正向授权/撤回、"
        "安装器/真机、七类真人业务、真实跨平台互通、最终视觉签收、云端 exact-SHA CI。"
        "在全部硬门满足前不得合并主线、发布或以“已验收”宣传。",
        "- **ENH（后续增强 / 第 7 阶段 BLOCKED）**：535 全量叶级资格、185 全量方向、83 项供应链分级、132 研究映射、"
        "26 未来扩展、OpenMAIC/DeepTutor 最新版完整融合、手机/跨端、通用插件平台。"
        "这些是收据“继续条件”3 的后续工作；不进入本次发布必须项，但也**不得**在发布说明中冒称已完成。",
        "- 任务入口仅为现有任务 ID/收据/唯一执行记录的导航，不新建第二执行队列或第二进度账本；"
        "任务包/待办中的 NOT_EXECUTED 原样保留，完成状态只写唯一执行记录。",
        "",
        "## 3. 逐条开放缺口与唯一后续入口",
        "",
        "| ID | 类别 | 未实现/未通过 | 当前真实状态（截至基线 88593db3；2026-12-27 收据） | 唯一后续任务入口 | 不得声称 |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for gap in GAPS:
        lines.append(
            "| {id} | {cat} | {title} | {evidence} | {entry} | {claim} |".format(
                id=gap["id"], cat=gap["category"], title=md_escape(gap["title"]),
                evidence=md_escape(gap["evidence"]), entry=md_escape(gap["follow_up"]),
                claim=md_escape(gap["cannot_claim"]),
            ))
    lines += [
        "",
        "## 4. 与四份现行文档的对应",
        "",
        f"- 535 条状态矩阵：RUNTIME_VERIFIED 22（仅页面职责页面级）、AUTOMATED_FLOW_VERIFIED 0、UI_ENTRY_ONLY 117、"
        f"PARTIAL 104、NOT_IMPLEMENTED 69、NOT_EXECUTED 81、PLANNED 26、REFERENCE_ONLY 72、DESIGN_INTENT_ONLY 44；"
        "`leafExecutionQualifiedHere=0`。逐条见[能力接口映射](AAOS-CAPABILITY-INTERFACE-MAP.md)。",
        f"- 83 项供应链：实际运行 {components['levels'].get('实际运行', 0)}、局部复用 {components['levels'].get('局部复用', 0)}、"
        f"试验 {components['levels'].get('试验', 0)}、参考 {components['levels'].get('参考', 0)}、完整融合 {components['levels'].get('完整融合', 0)}；"
        "见[组件采用](AAOS-COMPONENT-ADOPTION.md)。",
        f"- 26 项未来扩展：全部 PLANNED_NOT_INTEGRATED；见[未来扩展槽合同](AAOS-FUTURE-EXTENSION-SLOTS.md)。",
        f"- 上游：OpenMAIC v1.3.0→v1.7.1、DeepTutor v1.7.1→v1.7.7 仅局部融合；132 研究记录含重复；"
        "见[上游融合缺口](AAOS-UPSTREAM-FUSION-GAPS.md)。",
        "",
        "## 5. 收据原文中的继续条件（摘要，全文以收据为准）",
        "",
        "1. 先解决旧桌面路由禁令与 F09 有效接口的正式适用范围；保留长路径旧宿主对照并确定标准 Windows 负例正式适用条件；"
        "修复批量测试夹具污染，取得可创建符号链接的合规环境；H01 三件原输出未找回，按原始身份补证、不重算冒充；"
        "当前与退役指针检查保持分层。",
        "2. 在同候选上补必要完整门禁、云端当前身份检查、Windows 安装与回退验证；校正实际顶部控件偏差；"
        "补权限授撤、模型标准接入、真实互通、长资料与用户视觉签收。全部硬门满足后才可普通合并；当前不动主线或权威标签。",
        "3. 第 7 阶段 BLOCKED：132 研究/83 供应链/535 位置/185 互通/9 组学习与七类真实业务、独立审查、Owner 验收分别推进；"
        "没有把历史分级改为新的采用决定，也未把本轮实测回写成已完全部署。",
        "",
        "本文件不修改执行记录正文、不授权合并/发布/安装/模型调用/实库写入；实际进度只写唯一执行记录。",
        "",
        "复生成/校验：`python -B scripts/maintenance/generate_capability_interface_docs.py --check`。", ""]
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def render_outputs() -> dict[str, str]:
    rows, meta = build_capability_rows()
    future = build_future_items()
    component_rows, component_summary = build_component_rows()
    research_rows, research_summary = load_research_mapping()
    ledger = load_json(SUPPLY)
    outputs = {
        CAP_MD: render_capability_md(rows, meta),
        CAP_CSV: render_capability_csv(rows),
        FUTURE_MD: render_future_md(future),
        FUTURE_JSON: json.dumps(future, ensure_ascii=False, indent=2) + "\n",
        COMP_MD: render_component_md(component_rows, component_summary, ledger),
        COMP_CSV: render_component_csv(component_rows),
        UPSTREAM_MD: render_upstream_md(research_summary),
        OPEN_GAPS_MD: render_open_gaps_md(rows, component_summary, future, research_summary),
        RESEARCH_CSV: render_research_csv(research_rows),
    }
    return outputs


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="verify generated docs are byte-synchronised; never writes")
    arguments = parser.parse_args()
    outputs = render_outputs()
    stale: list[str] = []
    for relative, text in outputs.items():
        target = ROOT / relative
        if target.is_file() and target.read_text(encoding="utf-8") == text:
            continue
        stale.append(relative)
        if not arguments.check:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8", newline="\n")
    if arguments.check:
        if stale:
            print("Generated capability/interface docs are stale:", file=sys.stderr)
            for relative in stale:
                print("  " + relative, file=sys.stderr)
            return 1
        print("capability/interface docs: 9 generated files synchronized (projection only; not runtime qualification)")
        return 0
    print("wrote: " + ", ".join(outputs))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
