#!/usr/bin/env python3
"""Generate the AAOS backend capability and future-extension contracts.

Inputs are tracked repository files only:
  * docs/current/AAOS-CAPABILITY-INTERFACE-PLACEMENT.json  (535 unique capability IDs)
  * docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json  (historical direction states)
  * docs/current/AAOS-FUTURE-EXTENSION-SLOTS.json is NOT read: it lives on the frontend handoff branch.
    The 26 F-item backend inputs are transcribed into FUTURE_ITEMS below from that file and the
    current backend source.  No untracked/local evidence file is required to regenerate.

Outputs:
  * docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.md
  * docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.json
  * docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.csv
  * docs/current/AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.md
  * docs/current/AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.json

Usage:
  python -B scripts/maintenance/generate_backend_capability_contract.py
  python -B scripts/maintenance/generate_backend_capability_contract.py --check
  python -B scripts/maintenance/generate_backend_capability_contract.py --check --root <clean-tree-copy>

The contract describes what the current Rust Core source registers and what the named real-Core
runs actually exercised.  It is not a new execution grant and does not turn synthetic fixtures,
family declarations or historical compatibility evidence into leaf-level acceptance.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

AS_OF = "2026-12-27"
CONTRACT_SCHEMA = "aaos.backend-capability-contract/v1"
FUTURE_SCHEMA = "aaos.future-extension-backend-contract/v1"
CANDIDATE = "31defbdfc5ca9230dd176f73a05ed413f3c31380"
BASE_COMMIT = "88593db3d84934e68e2ca112923f530370e81031"
FRONTEND_HANDOFF = "318643c01a62a98ff72f5db02df3b80849f4a5b8"

PLACEMENT_REL = "docs/current/AAOS-CAPABILITY-INTERFACE-PLACEMENT.json"
MATRIX_REL = "docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json"
CAP_MD_REL = "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.md"
CAP_JSON_REL = "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.json"
CAP_CSV_REL = "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.csv"
FUTURE_MD_REL = "docs/current/AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.md"
FUTURE_JSON_REL = "docs/current/AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.json"
HTTP_CONTRACT_REL = "docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md"
HTTP_CONTRACT_ANCHOR = HTTP_CONTRACT_REL + "#3"

STATUS_DEFINITIONS = {
    "REAL_CORE_FLOW_VERIFIED": "当前分支线真实 Core 进程 HTTP 端到端（合成夹具）覆盖了该条目的核心路径；叶子项按 LEAF 范围计，族/页/平台聚合项只按 FAMILY_AGGREGATE/PAGE_LEVEL/PLATFORM_LEVEL 计，不等于该叶独立验收。",
    "PARTIAL_CORE_FLOW_VERIFIED": "端到端证据只覆盖该条目的一部分子路径、平台或形态；其余部分仅有代码注册或没有证据，不能外推为整个条目通过。",
    "ROUTE_REGISTERED_BACKEND_UNVERIFIED": "当前源码确实注册了 route/handler、Core 命令、worker 或持久化表；本次证据集没有跑通该条目的端到端流程，运行资格未验证（不等于不可调用，须按登录令牌、actor、能力开关和对象状态调用）。",
    "PARTIAL_HISTORICAL": "只有 AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json 记录的历史兼容证据（方向状态 PARTIAL，绑定各自历史候选/日期），当前候选未复验；适配器脚本存在。",
    "NOT_EXECUTED": "放置表 entryState=NOT_EXECUTED（兼容方向）或明确无执行证据；现有适配器/路由不证明本方向已实现或已验收，不得显示为可用。",
    "FAMILY_DECLARATION_ONLY": "能力族目录声明 core_native 或 worker_backed，但本叶未找到专属后端 route/worker/持久化证据；只能读作目录声明，不是运行证明。",
    "NOT_IMPLEMENTED": "能力族声明 not_implemented，或当前源码未找到对应后端面；不得调用、不得渲染成功或占位空按钮。",
    "DESIGN_REFERENCE_ONLY": "蓝图交叉项/教学情境等设计参考，无后端实现，不是可执行能力。",
    "FUTURE_PLANNED": "F01–F26 规划项。integrated/installed/enabled/authorized 与 ui_action_allowed 全部 false；后端见 AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT。",
    "PAGE_ROUTE_ONLY": "页面职责项（UI-xx）；只列该页实际承载的页级后端接口与页级证据，不等于该页每条叶能力已独立验收。",
}

SURFACE_DEFINITIONS = {
    "CURRENT_E2E_VERIFIED": "有本轮真实 Core 端到端证据覆盖（LEAF 或明确标注的聚合范围）。",
    "CODE_REGISTERED": "当前源码/契约中存在真实 route、worker、脚本或表；运行未验证。",
    "HISTORICAL_EVIDENCE_ONLY": "只有兼容矩阵中的历史证据；当前候选未复验。",
    "NOT_PROVEN": "没有足够证据证明该条目的可调用后端面；不得推断存在接口。",
}

SOURCE_ORDER = ["原始能力", "兼容方向", "平台特色", "未来扩展", "页面职责", "调研补充", "蓝图交叉项", "教学情境"]
SOURCE_MAP = {
    "原始能力": "原始能力",
    "兼容方向": "兼容方向",
    "平台特色": "平台特色",
    "未来扩展": "未来扩展",
    "页面职责": "页面职责",
    "调研补充": "调研补充",
    "蓝图交叉项": "蓝图交叉项",
    "教学情境": "教学情境",
}

PAGE_TITLES = {
    "P01": "今日工作台",
    "P02": "知识库",
    "P03": "阅读与编辑",
    "P04": "双链与知识图谱",
    "P05": "研究空间",
    "P06": "学习路径",
    "P07": "课程与视觉教学",
    "P08": "教学需求",
    "P09": "表达方案审阅",
    "P10": "交付登记与版本",
    "P11": "练习与 Teach-back",
    "P12": "反馈与修订",
    "P13": "AI 知识与项目记忆",
    "P14": "纠正、评测与复测",
    "P15": "资源与扩展",
    "P16": "导入、导出与互通",
    "P17": "全部能力与未来蓝图",
    "P18": "能力详情",
    "P19": "系统与可靠性",
    "P20": "版本、来源与历史",
    "P21": "画布与视觉表达",
    "P22": "受限任务与回执",
    "GLOBAL-COLLAB": "协作与跨端（规划）",
}

# ---------------------------------------------------------------------------
# Evidence registry (local retained runs; paths are documentation only and are
# never read by this generator, so --check works in a clean checkout).
# ---------------------------------------------------------------------------

EVIDENCE = {
    "E1": {
        "run_id": "backend-e2e-seven-1227",
        "title": "七角色后端旅程（sythetic fixtures）",
        "path": ".project-local/runs/be268a2d33/backend-e2e-seven-1227",
        "receipt": ".project-local/runs/be268a2d33/backend-e2e-seven-1227/artifacts/seven-role-receipt.json",
        "script": "scripts/ci/seven_role_backend_journey.py",
        "source_commit": CANDIDATE,
        "status": "PASS_BACKEND_SYNTHETIC_WITH_GAPS",
        "evidence_level": "REAL_CORE_PROCESS_HTTP_SYNTHETIC_FIXTURES",
        "boundary": "真实 Rust Core release 进程 + 真实 HTTP + 合成夹具；machine answer/review 为确定性夹具，不是真实模型或真人；不是 Tauri 宿主、不是安装候选、不是 Owner 验收。科学家角色 PASS_BACKEND_SYNTHETIC_WITH_GAPS。",
        "proves": [
            "POST /api/v1/imports + POST /api/v1/jobs + POST /jobs/{id}/executions + GET job/transform 的 text/CSV/canvas 转换与读回",
            "knowledge from-transform / from-research-transform / review-decisions / review/versioned 与 machine 403 拒绝",
            "documents create/draft/versions/restore/export?format=canvas 与 stale 409、未知版本 404",
            "learning references/assessment/reviews（FSRS、重放、冲突）/state/events",
            "machine answers/corrections/retests、rubrics/evaluations、ai/assets 与 context packets、context grant 撤销后 403",
            "anchors create/resolve、CSV 独立复算（驱动侧）、重启后 28 个探针等值",
        ],
        "limitations": [
            "model answer 与 review 是合成夹具；无真实模型调用或真人判断",
            "未覆盖 PDF/OCR/Office/HTML/ASR/media 等 worker 路由，未覆盖 OpenMAIC 课程生成、公共研究 worker、benchmark、extensions 读回",
            "不是逐叶能力验收：多数条目为族级聚合映射",
        ],
    },
    "E2": {
        "run_id": "backend-e2e-reading-1227",
        "title": "固定阅读与格式/模型提供方旅程",
        "path": ".project-local/runs/be268a2d33/backend-e2e-reading-1227",
        "receipt": ".project-local/runs/be268a2d33/backend-e2e-reading-1227/artifacts/fixed-reading.json",
        "script": "scripts/ci/real_core_fixed_reading_journey.py",
        "source_commit": CANDIDATE,
        "status": "LOCAL_PASS / ok True / steps 70",
        "evidence_level": "REAL_CORE_PROCESS_HTTP_SYNTHETIC_FIXTURES",
        "boundary": "真实 Core + Python worker；合成数据；无原生 UI、无外发调用；DOT 审计夹具。",
        "proves": [
            "GET /model-providers、POST /model-providers/resolve（purpose answer/embedding/speech × lane fast/deep；未初始化 503 MODEL_CONFIGURATION_UNAVAILABLE，初始化后 200；authorization NOT_GRANTED、execution NOT_WIRED、real_calls 0）",
            "ODS 与 SRT 真实 text-worker 转换、loss_report 读回、原始原件读回、锚点创建/解析（含格式位置与时间定位）",
            "GET/PUT /reading-place（human 可用，machine 403；422/409 拒绝与恢复）",
            "documents create/draft/versions（stale 409、未知版本 404、历史 V1 保留）",
            "重启读回；fresh registry zero commits（无工作区副作用）",
        ],
        "limitations": [
            "未调用真实模型/未验证外部 provider 执行（resolve 只是 plan-only）",
            "ODS 只代表 ODF 一个小切片；未覆盖旧 Office/MHTML、PDF、OCR、ASR、视频",
            "不产生逐叶能力验收",
        ],
    },
    "E3": {
        "run_id": "backend-e2e-grading-1227",
        "title": "练习导入、评分纪律与备份恢复旅程",
        "path": ".project-local/runs/be268a2d33/backend-e2e-grading-1227",
        "receipt": ".project-local/runs/be268a2d33/backend-e2e-grading-1227/artifacts/journey.json",
        "script": "scripts/ci/real_core_grading_journey.py",
        "source_commit": CANDIDATE,
        "status": "LOCAL_PASS（journey exit 0）",
        "evidence_level": "REAL_CORE_PROCESS_HTTP_SYNTHETIC_FIXTURES（本地 upstream worker 观测）",
        "boundary": "真实 Core + 本地合成 upstream 评分夹具；非真实 DeepTutor 上游/模型；不是真人学习或独立掌握验收。",
        "proves": [
            "deeptutor practice import（200）、version-bound provider material grants（201）、activity/attempt（201/201）、practice-grade（201，provider_correct true，local_upstream_worker_observation）",
            "machine 凭据在评分路由 403、未知 activity 404、超限 body 413",
            "activity 读回 disposition=COMPLETED；重启后读回；同事件重放 duplicate=true；stale DISPATCHED 启动期清算为 UNKNOWN；显式 reconcile",
            "live workspace backup 201、重启后 backups list 200、restore preview 200、maintenance restore 到独立库 exit 0、恢复后 Core 读回 material document 200",
        ],
        "limitations": [
            "upstream 评分为本地合成夹具，不是真实模型/老师/掌握证据",
            "未覆盖 OpenMAIC 课程生成/渲染；未覆盖真实模型练习生成",
        ],
    },
    "E4": {
        "run_id": "b05-obsidian-01",
        "title": "Obsidian Vault 真实往返 / 外部改写 / 增量同步",
        "path": "_AAOS-Final-Verify-20261226/e2e-20261227/b05-obsidian-01（外部验证根，仓库同级 _AAOS-Final-Verify-20261226）",
        "receipt": "_AAOS-Final-Verify-20261226/e2e-20261227/b05-obsidian-01/result.json",
        "script": "scripts/ingest/obsidian_vault.py + scripts/ingest/obsidian_sync.py（CLI，跑在 88593db 的 release Core 上）",
        "source_commit": BASE_COMMIT,
        "status": "ok true / checks_passed 219 / check_count 219",
        "evidence_level": "REAL_CORE_PROCESS_AND_REAL_FILES; Obsidian application NOT launched; synthetic real files",
        "boundary": "真实 release Core + 真实文件 + 外部改写模拟；Obsidian 应用未启动；方向列表 external_aaos_external、aaos_external_aaos、incremental_sync；import/export receipts 也在该 run 中产生。候选绑定 88593db3（当前分支 HEAD 31defbdf 相对它仅改 tests/ 5 个文件）。",
        "proves": [
            "Vault 导入：9 成员→8 note documents + excludes .obsidian；相对路径/同名目录/附件、Wikilink 解析与未解决引用、Obsidian 属性类型保留",
            "外部改写（A/同名.md、B/同名.md、研究/中文数学.md 等）后回读/冲突/重命名移动见证；AAOS 轮次修改后导出",
            "增量同步 cursor、幂等重复、重命名保留文档 ID、冲突记录 last common bytes；workerless Core 无 job 路由时 first/second sync unchanged",
            "导出重建属性类型注册表；fresh import 后文档/链接/属性再次解析；219/219 checks",
        ],
        "limitations": [
            "方向列表只列 external_aaos_external/aaos_external_aaos/incremental_sync；import/export 作为该往返的一部分被实际执行，但 direction 数组未单列，仍为 PARTIAL_HISTORICAL，不升格当前方向 REAL",
            "Obsidian 应用未启动；不是安装候选/Owner 验收；候选为 88593db 而非当前 HEAD（仅测试差异）",
            "Bases/标签视图/embed 等平台特色未逐项覆盖；仅作为平台级/特性级引用",
        ],
    },
}

# Historical compatibility receipts are cited from the compatibility matrix; no local file read.
# Source: docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md sections listed per platform.

# ---------------------------------------------------------------------------
# Platform (compatibility direction) profiles.
# adapter scripts are tracked; sections point at the maintained HTTP contract.
# ---------------------------------------------------------------------------

PLATFORMS = {
    "markdown": {"name": "Markdown Folder", "adapters": [], "section": "§31 / §3", "tests": [], "observations": ["commonmark_0312_folder_return", "commonmark_reference_image_research"],
                 "note": "无专属 scripts/ingest/*_exchange.py；由 text.extract（markdown-it-py）+ Core 文档/导出路由承载；历史矩阵 observation 已记录。"},
    "obsidian": {"name": "Obsidian", "adapters": ["scripts/ingest/obsidian_vault.py", "scripts/ingest/obsidian_sync.py"], "section": "§29 / §30", "tests": ["tests/test_obsidian_vault_exchange.py", "tests/test_obsidian_vault_sync.py", "tests/test_b05_obsidian_real_roundtrip.py"], "observations": ["obsidian_1_13_7_canvas_native_external_roundtrip"]},
    "notion": {"name": "Notion", "adapters": ["scripts/ingest/notion_exchange.py"], "section": "§33", "tests": ["tests/test_notion_exchange.py"], "observations": ["notion_zip_csv_page_return"]},
    "siyuan": {"name": "SiYuan 思源", "adapters": ["scripts/ingest/siyuan_exchange.py"], "section": "§38", "tests": ["tests/test_siyuan_exchange.py"], "observations": ["siyuan_native_document_core_reopen"]},
    "joplin": {"name": "Joplin", "adapters": ["scripts/ingest/joplin_exchange.py"], "section": "§24", "tests": ["tests/test_joplin_exchange_tags.py"], "observations": ["public_joplin_desktop_welcome"]},
    "logseq": {"name": "Logseq", "adapters": ["scripts/ingest/logseq_exchange.py"], "section": "§35", "tests": ["tests/test_logseq_exchange.py"], "observations": []},
    "zotero": {"name": "Zotero", "adapters": ["scripts/ingest/zotero_exchange.py", "scripts/ingest/zotero_public.py"], "section": "§28", "tests": ["tests/test_zotero_public_annotations.py"], "observations": ["zotero_csl_ris_citations_and_native_return"]},
    "anki": {"name": "Anki", "adapters": ["scripts/ingest/anki_exchange.py"], "section": "§27", "tests": ["tests/test_anki_apkg_fixture_is_genuine.py", "tests/test_anki_apkg_readback.py"], "observations": ["anki_native_guid_update_and_backup_restore"]},
    "affine": {"name": "AFFiNE", "adapters": ["scripts/ingest/affine_exchange.py"], "section": "§53", "tests": ["tests/test_affine_exchange.py"], "observations": ["affine_official_workspace_snapshot_core_return"]},
    "appflowy": {"name": "AppFlowy", "adapters": ["scripts/ingest/appflowy_exchange.py"], "section": "§41", "tests": ["tests/test_appflowy_exchange.py"], "observations": ["appflowy_legacy_folder_core_import"]},
    "outline": {"name": "Outline", "adapters": ["scripts/ingest/outline_exchange.py"], "section": "§48", "tests": ["tests/test_outline_exchange.py"], "observations": ["outline_official_zip_core_roundtrip"]},
    "docmost": {"name": "Docmost", "adapters": ["scripts/ingest/docmost_exchange.py"], "section": "§61", "tests": ["tests/test_docmost_exchange.py"], "observations": []},
    "wikijs": {"name": "Wiki.js", "adapters": ["scripts/ingest/wikijs_exchange.py"], "section": "§52", "tests": ["tests/test_wikijs_exchange.py"], "observations": []},
    "bookstack": {"name": "BookStack", "adapters": ["scripts/ingest/bookstack_exchange.py"], "section": "§51", "tests": ["tests/test_bookstack_exchange.py"], "observations": []},
    "anytype": {"name": "Anytype", "adapters": ["scripts/ingest/anytype_exchange.py"], "section": "§43", "tests": ["tests/test_anytype_exchange.py"], "observations": []},
    "trilium": {"name": "Trilium", "adapters": ["scripts/ingest/trilium_exchange.py"], "section": "§40", "tests": ["tests/test_trilium_exchange.py"], "observations": []},
    "evernote": {"name": "Evernote", "adapters": ["scripts/ingest/evernote_exchange.py"], "section": "§32", "tests": ["tests/test_evernote_exchange.py"], "observations": []},
    "onenote": {"name": "OneNote", "adapters": ["scripts/ingest/onenote_exchange.py"], "section": "§42", "tests": ["tests/test_onenote_exchange.py"], "observations": []},
    "yuque": {"name": "语雀", "adapters": ["scripts/ingest/yuque_exchange.py"], "section": "§64", "tests": ["tests/test_yuque_exchange.py"], "observations": []},
    "feishu": {"name": "飞书文档/知识库", "adapters": ["scripts/ingest/feishu_exchange.py"], "section": "§62", "tests": ["tests/test_feishu_exchange.py"], "observations": []},
    "confluence": {"name": "Confluence", "adapters": ["scripts/ingest/confluence_exchange.py"], "section": "§54", "tests": ["tests/test_confluence_exchange.py"], "observations": []},
    "ragflow": {"name": "RAGFlow", "adapters": ["scripts/ingest/ragflow_exchange.py"], "section": "§55", "tests": ["tests/test_ragflow_exchange.py"], "observations": []},
    "fastgpt": {"name": "FastGPT", "adapters": ["scripts/ingest/fastgpt_exchange.py"], "section": "§59", "tests": ["tests/test_fastgpt_exchange.py"], "observations": []},
    "maxkb": {"name": "MaxKB", "adapters": ["scripts/ingest/maxkb_exchange.py"], "section": "§56", "tests": ["tests/test_maxkb_exchange.py"], "observations": []},
    "dify": {"name": "Dify", "adapters": ["scripts/ingest/dify_exchange.py"], "section": "§58", "tests": [], "observations": []},
    "weknora": {"name": "WeKnora", "adapters": ["scripts/ingest/weknora_exchange.py"], "section": "§57", "tests": ["tests/test_weknora_exchange.py"], "observations": []},
    "git": {"name": "Git Repository", "adapters": ["scripts/ingest/git_snapshot.py"], "section": "§37", "tests": ["tests/test_git_snapshot_exchange.py"], "observations": []},
    "apple_notes": {"name": "Apple Notes", "adapters": ["scripts/ingest/apple_notes_exchange.py"], "section": "§63", "tests": [], "observations": ["apple_notes_public_native_link_unicode_research"]},
    "bear": {"name": "Bear", "adapters": ["scripts/ingest/bear_exchange.py"], "section": "§45", "tests": ["tests/test_bear_exchange.py"], "observations": []},
    "craft": {"name": "Craft", "adapters": ["scripts/ingest/craft_exchange.py"], "section": "§66", "tests": [], "observations": ["craft_public_books_collection_core_research_cold"]},
    "heptabase": {"name": "Heptabase", "adapters": ["scripts/ingest/heptabase_exchange.py"], "section": "§67", "tests": [], "observations": ["heptabase_published_board_native_research"]},
    "tana": {"name": "Tana", "adapters": ["scripts/ingest/tana_exchange.py"], "section": "§47", "tests": ["tests/test_tana_exchange.py"], "observations": []},
    "capacities": {"name": "Capacities", "adapters": ["scripts/ingest/capacities_exchange.py"], "section": "§60", "tests": ["tests/test_capacities_exchange.py"], "observations": []},
    "remnote": {"name": "RemNote", "adapters": ["scripts/ingest/remnote_exchange.py"], "section": "§46 / §65", "tests": ["tests/test_remnote_exchange.py"], "observations": []},
    "roam": {"name": "Roam Research", "adapters": ["scripts/ingest/roam_exchange.py"], "section": "§44", "tests": ["tests/test_roam_exchange.py"], "observations": []},
    "json_canvas": {"name": "JSON Canvas", "adapters": ["services/python-workers/document/worker_canvas.py", "shared/json_canvas.py"], "section": "§3 / §30", "tests": ["tests/test_json_canvas.py", "crates/archeaxis-api/tests/document_canvas_export.rs"], "observations": ["official_json_canvas_1_0_exchange", "obsidian_1_13_7_canvas_native_external_roundtrip"],
                    "note": "无专属 scripts/ingest/json_canvas_exchange.py；由 canvas.structure worker + Core 文档/导出 + Obsidian Canvas 往返脚本承载；矩阵有 official + Obsidian 1.13.7 Canvas 往返历史证据。"},
    "logseq_db": {"name": "Logseq DB", "adapters": ["scripts/ingest/logseq_db_exchange.py"], "section": "§49", "tests": ["tests/test_logseq_db_exchange.py"], "observations": []},
}

# H-entry id -> platform key (derived from the entry label prefix).
H_PLATFORM = {
    "H01": "markdown", "H02": "markdown",
    "H03": "obsidian", "H04": "obsidian", "H05": "obsidian", "H06": "obsidian", "H07": "obsidian",
    "H08": "obsidian", "H09": "obsidian", "H10": "obsidian", "H11": "obsidian", "H12": "obsidian", "H13": "obsidian",
    "H14": "notion", "H15": "notion", "H16": "notion", "H17": "notion",
    "H18": "siyuan", "H19": "siyuan", "H20": "joplin", "H21": "joplin",
    "H22": "logseq", "H23": "logseq", "H24": "logseq", "H25": "logseq",
    "H26": "zotero", "H27": "zotero", "H28": "zotero", "H29": "zotero",
    "H30": "anki", "H31": "anki", "H32": "anki", "H33": "anki", "H34": "anki",
    "H35": "affine", "H36": "appflowy", "H37": "appflowy", "H38": "appflowy",
    "H39": "outline", "H40": "docmost", "H41": "wikijs", "H42": "bookstack", "H43": "bookstack",
    "H44": "anytype", "H45": "anytype", "H46": "trilium", "H47": "evernote", "H48": "evernote",
    "H49": "onenote", "H50": "yuque", "H51": "feishu", "H52": "feishu",
    "H53": "confluence", "H54": "confluence", "H55": "ragflow", "H56": "fastgpt",
    "H57": "maxkb", "H58": "dify", "H59": "weknora", "H60": "git", "H61": "apple_notes",
    "H62": "bear", "H63": "craft", "H64": "heptabase", "H65": "tana", "H66": "capacities",
    "H67": "remnote", "H68": "roam", "H69": "json_canvas", "H70": "json_canvas",
    "H71": "logseq_db", "H72": "logseq_db",
}

# Obsidian H-entries whose named behaviour is directly exercised by b05 (E4). Only these
# Obsidian platform-feature rows are promoted from PARTIAL_HISTORICAL to REAL_CORE_FLOW_VERIFIED.
H_OBSIDIAN_E4 = {
    "H06": "b05 检查 typed properties（checkbox/date）、中文 frontmatter tags 作为属性、属性类型注册表导出/重建；平台级真实证据。",
    "H08": "b05 的嵌套目录/同名笔记/重命名移动与导出回读覆盖相对路径绑定；平台级真实证据（具体 UI 路径语义未单测）。",
    "H09": "b05 的 Wikilink 解析、Index→笔记回链、未解决链接保留与外部往返覆盖双链；平台级真实证据。",
    "H13": "b05 的 incremental_sync 方向（cursor、幂等重复、重命名保留文档 ID、冲突 last common bytes、workerless 行为）覆盖增量同步；平台级真实证据。",
}

# ---------------------------------------------------------------------------
# Page-level backend surfaces for the 22 UI page responsibilities (UI-xx).
# These are page-level mappings: a page is not itself a callable capability and
# page evidence is never leaf acceptance.
# ---------------------------------------------------------------------------

TOKEN_AUTH = (
    "每个请求（除 /api/v1/system/version 外）必须带恰好一个 x-archeaxis-launch-token；"
    "匹配 launch_token 时服务端派生 human，匹配 machine_token 时派生 machine；客户端 x-archeaxis-actor "
    "被 Core 覆盖；任何 Origin 头 403；生产绑定仅 127.0.0.1 loopback。"
)

REJECTION_COMMON = [
    "401 AAK-AUTH-001（JSON {\"code\",\"message\",\"retryable\":false}）：缺/重复/不匹配 launch 凭据",
    "403 AAK-AUTH-002（JSON）：携带任何 Origin 头",
    "403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human）",
    "404：对象不存在或该 launch 形态未注册该路由；422：字段/大小/版本校验失败（旧路由多为纯文本）；409：冲突/幂等/stale 版本",
]

PAGE_PROFILES = {
    "P01": {
        "routes": ["GET /api/v1/reading-place", "PUT /api/v1/reading-place", "GET /api/v1/workspace/layout", "POST /api/v1/workspace/layout/recover", "GET /api/v1/workspace/ui-state", "POST /api/v1/workspace/ui-state/recover", "POST /api/v1/workspace/ui-state/clear-saved"],
        "commands": ["reading_place_read", "reading_place_write", "layout_read", "layout_write", "layout_recover", "ui_state_read", "ui_state_write", "ui_state_clear_saved", "ui_state_recover"],
        "workers": [], "tables": ["workspace_meta"], "sourceRefs": ["crates/archeaxis-api/src/lib.rs:116", "crates/archeaxis-api/src/lib.rs:158", "crates/archeaxis-api/src/lib.rs:163"],
        "request": "reading-place PUT {workspace_id,restore_epoch,expected_revision,place}（source 或 document 位置，最多 4096 字节）；layout/ui-state 按设备/会话读写。",
        "response": "reading-place: status empty/no_place/resumable/fixed_only + place/revision；layout/ui-state: 工作区 UI 偏好与机器任务日志投影。",
        "schemaRefs": [HTTP_CONTRACT_ANCHOR, "docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#21"],
        "actor": "reading-place human-only；workspace layout/ui-state 为 any token（host 维护）",
        "persistence": "workspace_meta：reading place、layout、ui-state、恢复 epoch/identity；非知识真值表。",
        "runs": ["E2"], "tests": ["crates/archeaxis-api/tests/layout_preferences_api.rs", "crates/archeaxis-api/tests/ui_working_state_api.rs"],
        "flow": "E2E",
        "note": "E2 实际验证 reading-place GET/PUT/422/409 与恢复读回；布局/UI 状态为代码注册，无本证据集 e2e。",
    },
    "P02": {
        "routes": ["POST /api/v1/imports", "POST /api/v1/jobs", "POST /api/v1/jobs/:job_id/executions", "GET /api/v1/sources", "GET /api/v1/sources/:source_id", "GET /api/v1/sources/:source_id/original", "GET /api/v1/documents", "GET /api/v1/documents/:document_id", "PUT /api/v1/documents/:document_id/draft", "GET /api/v1/search", "POST /api/v1/search/semantic", "POST /api/v1/knowledge-items/from-transform", "POST /api/v1/knowledge-items/:id/review-decisions"],
        "commands": ["source_import", "source_get", "sources_list", "source_original", "documents_list", "document_get", "document_draft", "search", "semantic_search", "knowledge_from_transform", "knowledge_review"],
        "workers": ["text.extract", "pdf.extract", "image.ocr", "office.structure", "html.structure", "canvas.structure", "archive.inventory"], "tables": ["sources", "source_origins", "transforms", "documents", "document_versions", "knowledge", "knowledge_v3_metadata"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:260", "crates/archeaxis-api/src/lib.rs:270", "crates/archeaxis-api/src/lib.rs:319", "crates/archeaxis-api/src/lib.rs:409"],
        "request": "POST /imports {name,content_base64,...}；POST /jobs {job_id,kind,input_ref}；POST /search/semantic {q}；POST /knowledge-items/from-transform 带 source/job/transform/选区。",
        "response": "Source/Document 列表与 version 固定读；search: {count,items[],transforms[]}；semantic: archeaxis.semantic-search/v1；knowledge candidate + anchor。",
        "schemaRefs": [HTTP_CONTRACT_ANCHOR, "packages/contracts/v1/core-document.schema.json", "packages/contracts/v1/semantic-search-classifier.schema.json"],
        "actor": "导入/转换/job/读取 any token；文档新建/草稿 human-only；知识评审 human-only",
        "persistence": "sources/source_origins/transforms/documents/document_versions/knowledge/knowledge_v3_metadata；原件 CAS 在 workspace.sqlite.objects。",
        "runs": ["E1", "E2", "E4"], "tests": ["crates/archeaxis-api/tests/document_draft_loop.rs", "crates/archeaxis-api/tests/document_pagination.rs", "crates/archeaxis-api/tests/contract_semantic_search.rs"],
        "flow": "E2E",
        "note": "页级：导入、文档读取/草稿/版本/导出、知识候选与评审有 e2e；search/semantic 与部分格式路由为代码注册。",
    },
    "P03": {
        "routes": ["GET /api/v1/sources/:source_id/original", "GET /api/v1/sources/:source_id/anchors", "GET /api/v1/sources/:source_id/anchors/:anchor_id/resolve", "GET /api/v1/documents/:document_id", "POST /api/v1/documents", "PUT /api/v1/documents/:document_id/draft", "GET /api/v1/documents/:document_id/versions/:version", "POST /api/v1/documents/:document_id/restore", "GET /api/v1/documents/:document_id/export", "GET /api/v1/documents/:document_id/package", "POST /api/v1/document-packages/import", "GET/PUT /api/v1/reading-place"],
        "commands": ["source_original", "anchors_list", "anchor_resolve", "document_get", "document_create", "document_draft", "document_version", "document_restore", "document_export", "document_package_export", "document_package_import", "reading_place_read", "reading_place_write"],
        "workers": ["text.extract", "pdf.extract", "image.ocr", "office.structure"], "tables": ["sources", "anchors", "documents", "document_versions", "document_blocks", "workspace_meta"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:285", "crates/archeaxis-api/src/lib.rs:301", "crates/archeaxis-api/src/lib.rs:302", "crates/archeaxis-api/src/lib.rs:306"],
        "request": "PUT draft {expected_version,editor_json}；POST restore {expected_version,restore_version}；新建 {title,editor_json,source_id?,source_revision?}；export?format=markdown|obsidian|canvas。",
        "response": "DocumentDto（稳定 block ID、版本、文本投影）；历史 version 固定读；export 返回 document.md/canvas + manifest.json（声明损失/伴生依赖）；stale 409。",
        "schemaRefs": ["packages/contracts/v1/core-document.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "读取/export/版本 any token；新建/草稿/restore human-only；机器 actor 403",
        "persistence": "documents/document_versions/document_blocks/sources/anchors；保存先落草稿，不改写历史版本；CAS 原件独立保存。",
        "runs": ["E1", "E2"], "tests": ["crates/archeaxis-api/tests/document_draft_loop.rs", "crates/archeaxis-api/tests/state_identity_restart.rs", "crates/archeaxis-api/tests/protected_document_restore.rs"],
        "flow": "E2E",
        "note": "页级：阅读位置、锚点、草稿/版本/历史、CSV/ODS/SRT 转换读回、canvas 导出均有 e2e；PDF/OCR/Office 等未在本证据集运行。",
    },
    "P04": {
        "routes": ["POST /api/v1/vault/links", "POST /api/v1/vault/links/record", "GET /api/v1/documents/:document_id/relations", "GET /api/v1/documents/:document_id/collection", "POST /api/v1/ingest-batches/:batch_id/members/:ordinal/relations", "PUT /api/v1/ingest-batches/:batch_id/documents/:document_id/vault-relations"],
        "commands": ["document_graph", "collection_query", "ingest_member_relations_apply", "vault_links", "vault_links_record"],
        "workers": [], "tables": ["vault_links", "document_blocks", "ingest_batch_members"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:640", "crates/archeaxis-api/src/runtime/mod.rs:643", "crates/archeaxis-api/src/lib.rs:285"],
        "request": "vault/links {markdown}|{knowledge_id}；vault/links/record {knowledge_id,markdown?,resolutions?}；vault-relations 随 batch 成员/文档身份提交。",
        "response": "解析出的 links/embeds（resolved 当前恒 false，除非持久化投影）；未解决目标保留；relations 带版本/游标分页；`not_done_here` 说明不遍历目录。",
        "schemaRefs": [HTTP_CONTRACT_ANCHOR, "packages/contracts/v1/relation-projection-currentness.schema.json"],
        "actor": "vault links 解析/关系读取 any token；ingest relation 写入 human-only",
        "persistence": "vault_links 表；关系投影按 fixed document version 读取；原始 Markdown/解释文本保留。",
        "runs": ["E4"], "tests": ["crates/archeaxis-api/tests/contract_vault_links.rs", "crates/archeaxis-api/tests/ingest_relations.rs", "crates/archeaxis-api/tests/contract_vault_members.rs"],
        "flow": "E2E",
        "note": "E4 用 Core vault 投影验证 Obsidian Wikilink/反链/未解决引用；图算法/别名消歧/GraphRAG 未实现。",
    },
    "P05": {
        "routes": ["POST /api/v1/research/public/search", "POST /api/v1/research/public/read", "POST /api/v1/research/public/list", "POST /api/v1/research/public/cancel", "POST /api/v1/research/public/materialize", "POST /api/v1/research/public/egress-grants", "POST /api/v1/research/public/egress-grants/revoke", "POST /api/v1/research/experiments", "POST /api/v1/research/experiments/run", "POST /api/v1/research/experiments/read", "POST /api/v1/research/experiments/list", "POST /api/v1/documents", "POST /api/v1/knowledge-items/from-research-transform", "POST /api/v1/machine/rubrics", "POST /api/v1/machine/evaluations"],
        "commands": ["public_research_search", "public_research_read", "public_research_list", "public_research_cancel", "public_research_materialize", "public_research_egress_grant", "public_research_egress_revoke", "knowledge_from_research_transform", "document_create", "machine_rubric_create", "machine_evaluation_create"],
        "workers": ["research.public", "machine.answer"], "tables": ["documents", "document_versions", "knowledge", "anchors", "public_research_runs", "machine_tasks", "research_experiment* (lazy)"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:364", "crates/archeaxis-api/src/lib.rs:340", "crates/archeaxis-api/src/research_experiment.rs:30"],
        "request": "research public: {request_id,workspace_id,restore_epoch,query,families,limit,purpose,egress_grant}；experiments: archeaxis.experiment/v1（数量/单位/初始条件/算法）；from-research-transform 需 research_origin（document/version/sha/conclusion_id）。",
        "response": "public research receipt（channels/state/reason_code）；experiment definition/result/evidence pack（hash/trajectory）；research knowledge candidate+anchor；rubric/evaluation。",
        "schemaRefs": ["packages/contracts/v1/public-research-p05.schema.json", "packages/contracts/v1/public-research-egress.schema.json", "packages/contracts/v1/reproducible-experiment.schema.json", "packages/contracts/v1/benchmark.schema.json"],
        "actor": "public research/experiments/from-research-transform/rubrics/evaluations 写入 human-only；documents/anchors 读取 any token",
        "persistence": "documents/knowledge/anchors/public_research_runs/machine_tasks；experiments 使用 research_experiment* 懒建表（未列入 37 个基础表，未进 JSONL archive）；原件/结论仍由 Core 绑定。",
        "runs": ["E1"], "tests": ["crates/archeaxis-api/tests/public_research_api.rs", "crates/archeaxis-api/tests/public_research_egress.rs", "crates/archeaxis-api/tests/reproducible_experiment_api.rs", "crates/archeaxis-api/tests/research_state_api.rs", "crates/archeaxis-api/tests/source_bound_knowledge_api.rs"],
        "flow": "E2E",
        "note": "E1 scholar/expert 覆盖研究文档 V1/V2、固定 research_origin、反证/评审、rubric；公共研究 worker 与 experiments 仅代码注册/单测，未被本轮 e2e 运行。",
    },
    "P06": {
        "routes": ["GET /api/v1/learning/items", "GET /api/v1/learning/items/:item_key/state", "POST /api/v1/learning/items/:item_key/references", "POST /api/v1/learning/items/:item_key/assessment", "POST /api/v1/learning/reviews", "POST /api/v1/learning/events", "POST /api/v1/learning/deeptutor/question-view", "POST /api/v1/learning/deeptutor/teaching-feedback", "GET /api/v2/teaching/records", "POST /api/v2/teaching/records"],
        "commands": ["learning_items", "learning_state", "learning_history", "learning_reference", "assessment_create", "assessment_get", "learning_review", "learning_deeptutor_question_view", "learning_deeptutor_teaching_feedback", "teaching_list", "teaching_get", "teaching_create"],
        "workers": ["services/python-workers/learning/worker_schedule.py", "services/learning-providers/deeptutor (private one-shot worker)"], "tables": ["learning_events", "learning_assessments", "card_references", "learning_provider_activities", "learning_provider_attempts", "teaching_records", "documents"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:361", "crates/archeaxis-api/src/lib.rs:393", "crates/archeaxis-api/src/runtime/mod.rs:550"],
        "request": "reviews {item_key,client_event_id,assessment_id,knowledge_version,answer,correct,rating?,now?}；events {item_key,kind,correct,schedule_state?}；question-view 指定 Document snapshot；teaching record 为 archeaxis.teaching-record/v2 字符串。",
        "response": "review receipt（duplicate/replay、schedule_authority、next_review、mastery_projection）；state（learner + 固定 machine 块）；assessment/知识状态视图；teaching record。",
        "schemaRefs": ["packages/contracts/v1/learning-feedback.schema.json", "packages/contracts/v2/teaching.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "reviews/events/teaching/deeptutor 写入 human-only；items/state/history/references/assessment 读取为 any token（无独立 actor guard 的路由需按既有合同）",
        "persistence": "learning_events（FSRS schedule.state 存于 outcome JSON）/learning_event_keys/learning_assessments/card_references/teaching_records；mastery 恒为 open projection。",
        "runs": ["E1", "E3"], "tests": ["crates/archeaxis-api/tests/learning_schedule_api.rs", "crates/archeaxis-api/tests/learning_state_api.rs", "crates/archeaxis-api/tests/learning_events_api.rs", "crates/archeaxis-api/tests/provider_learning_api.rs", "crates/archeaxis-api/tests/deeptutor_learning_journey.rs"],
        "flow": "E2E",
        "note": "页级：E1 验证 learning references/assessment/FSRS review/重放/冲突/state/events；E3 验证 practice import/activity/grade。诊断、先修、认知负荷等 AI 教学能力未找到独立后端面。",
    },
    "P07": {
        "routes": ["GET /api/v1/courses", "POST /api/v1/courses", "POST /api/v1/courses/from-knowledge", "GET /api/v1/courses/:id", "POST /api/v1/courses/:id/render", "POST /api/v1/courses/:id/lesson-snapshot", "POST /api/v1/courses/:id/lesson-snapshot/read", "POST /api/v1/courses/openmaic/scenes", "POST /api/v1/courses/openmaic/scenes/generate", "POST /api/v1/courses/openmaic/outlines", "POST /api/v1/courses/openmaic/outlines/generate", "POST /api/v1/courses/openmaic/outlines/generate-interactive", "POST /api/v1/courses/openmaic/package-projection", "POST /api/v1/courses/openmaic/pptx-visual-import"],
        "commands": ["course_list", "course_get", "course_render", "course_from_knowledge", "course_lesson_snapshot_save", "course_lesson_snapshot_read", "course_openmaic_scene_create", "course_openmaic_scene_generate", "course_openmaic_outline_generate", "course_openmaic_interactive_outline_generate", "course_openmaic_package_projection", "course_openmaic_pptx_visual_import"],
        "workers": ["course.general", "course.openmaic.outline-model", "services/learning-providers/openmaic/*"], "tables": ["general_courses", "general_course_bindings", "general_course_artifacts", "documents", "learning_provider_activities", "teaching_records"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:523", "crates/archeaxis-api/src/runtime/mod.rs:577", "crates/archeaxis-api/src/runtime/mod.rs:628"],
        "request": "courses/from-knowledge 仅取 active accepted 且有 anchor 的知识；OpenMAIC outline/scene/generate 请求带 create_request_id、固定 source snapshot、模型/大纲引用；pptx-visual-import {create_request_id,source:{source_id,sha256}}。",
        "response": "course DTO/bindings（knowledge_state 报告 stale/ successor）；CANDIDATE Document；scene/outline/package projection 明确 model_call/INVOKED、response_origin=LOCAL_MODEL_UNVERIFIED、human_review_required=true、rendering_authorized=false。",
        "schemaRefs": ["packages/contracts/v1/courseware-artifact.schema.json", "packages/contracts/v2/expression.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "创建/生成/课件捕获 human-only；course read/render any token；模型能力被禁或未注册返回 503",
        "persistence": "general_courses/general_course_bindings/general_course_artifacts、documents（候选文档）、teaching_records；worker 结果只作候选。",
        "runs": [], "tests": ["crates/archeaxis-api/tests/openmaic_scene_runtime.rs", "crates/archeaxis-api/tests/openmaic_outline_runtime.rs", "crates/archeaxis-api/tests/openmaic_package_projection.rs", "crates/archeaxis-api/tests/contract_general_course.rs", "crates/archeaxis-api/tests/contract_course_unavailable.rs"],
        "flow": "CODE",
        "note": "页级：OpenMAIC/course 路由在源码与合同/单测中登记；本轮 E1/E2/E3 没有跑真实课程生成、渲染或 OpenMAIC worker。",
    },
    "P08": {
        "routes": ["POST /api/v1/courses/openmaic/outlines", "POST /api/v1/courses/openmaic/outlines/generate", "POST /api/v1/courses/openmaic/outlines/generate-interactive", "POST /api/v2/teaching/records", "GET /api/v2/teaching/records"],
        "commands": ["course_openmaic_outline_generate", "course_openmaic_interactive_outline_generate", "teaching_create", "teaching_list"],
        "workers": ["course.openmaic.outline-model", "services/learning-providers/openmaic (outline workers)"], "tables": ["general_courses", "general_course_artifacts", "documents", "teaching_records"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:593", "crates/archeaxis-api/src/runtime/mod.rs:601", "crates/archeaxis-api/src/runtime/mod.rs:608"],
        "request": "requirement/source_text/model?/source?（固定 {document_id,version,content_sha256}）；outline replay 只接受 caller-declared snapshot。",
        "response": "CANDIDATE 大纲 Document（slide/quiz/interactive 白名单）；model_call 标注；未获模型资格 503；不可解析输出 422；重复 create_request_id 回放。",
        "schemaRefs": ["packages/contracts/v1/courseware-artifact.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "human-only；模型能力需已注册/启用；不得在未授权时调用",
        "persistence": "documents（CANDIDATE）+ general_course_artifacts/teaching_records；无自动采用/渲染授权。",
        "runs": [], "tests": ["crates/archeaxis-api/tests/openmaic_outline_runtime.rs", "crates/archeaxis-api/tests/openmaic_interactive_outline_generate_runtime.rs", "crates/archeaxis-api/tests/openmaic_outline_generate_runtime.rs"],
        "flow": "CODE",
        "note": "页级：大纲生成路由与单测存在；本轮 e2e 未执行课程生成，无真实模型调用。",
    },
    "P09": {
        "routes": ["POST /api/v1/courses/openmaic/outlines/generate-interactive", "POST /api/v1/courses/openmaic/package-projection", "POST /api/v1/courses/openmaic/scenes", "POST /api/v2/teaching/imports/preview", "POST /api/v2/teaching/imports"],
        "commands": ["course_openmaic_interactive_outline_generate", "course_openmaic_package_projection", "course_openmaic_scene_create", "teaching_import_preview", "teaching_import"],
        "workers": ["course.openmaic.outline-model", "services/learning-providers/openmaic/*"], "tables": ["documents", "general_course_artifacts", "teaching_records", "teaching_withdrawals"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:608", "crates/archeaxis-api/src/runtime/mod.rs:615", "crates/archeaxis-api/src/runtime/mod.rs:170"],
        "request": "表达方案/大纲/场景打开或导入：固定候选 Document + 版本；package-projection 只读已持久化 scene candidates；teaching imports 接受 archeaxis 教学记录快照。",
        "response": "方案投影、可播放计数、loss/omitted 计数；server_validation=NONE、renderer_executed=false；采用仍需人工；大纲/场景候选不改真值。",
        "schemaRefs": ["packages/contracts/v1/courseware-artifact.schema.json", "packages/contracts/v2/teaching.schema.json"],
        "actor": "生成/导入/捕获 human-only；投影读取按既有 handler guard",
        "persistence": "documents/general_course_artifacts/teaching_records/teaching_withdrawals；不改写既有知识。",
        "runs": [], "tests": ["crates/archeaxis-api/tests/openmaic_package_projection.rs", "crates/archeaxis-api/tests/openmaic_scene_runtime.rs", "crates/archeaxis-api/tests/teaching_state_api.rs"],
        "flow": "CODE",
        "note": "页级：表达方案审阅相关路由存在；本轮未运行真实方案生成/审阅 e2e。",
    },
    "P10": {
        "routes": ["POST /api/v1/courses/:id/render", "POST /api/v1/courses/:id/lesson-snapshot", "POST /api/v1/courses/:id/lesson-snapshot/read", "GET /api/v2/teaching/records", "GET /api/v2/teaching/records/:id/export", "GET /api/v1/documents/:document_id/export", "GET /api/v1/documents/:document_id/package", "POST /api/v1/document-packages/import"],
        "commands": ["course_render", "course_lesson_snapshot_save", "course_lesson_snapshot_read", "teaching_list", "teaching_export", "document_export", "document_package_export", "document_package_import"],
        "workers": ["course.general"], "tables": ["general_courses", "general_course_artifacts", "teaching_records", "documents", "document_versions"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:628", "crates/archeaxis-api/src/runtime/mod.rs:174", "crates/archeaxis-api/src/lib.rs:297"],
        "request": "lesson snapshot 只接受 {workspace_id,restore_epoch,artifact_id,knowledge_id,source_id,source_revision}；export 以固定 document version；teaching export 按记录 ID。",
        "response": "saved/summary_only + snapshot_sha256 + stale；render 结果仍要求人工审阅；teaching export 不改写原记录。",
        "schemaRefs": ["packages/contracts/v1/courseware-artifact.schema.json", "packages/contracts/v2/teaching.schema.json"],
        "actor": "snapshot 捕获/读取 human-only；render/export 按既有 guard（human 捕获，读取 any token）",
        "persistence": "general_course_artifacts/document versions/teaching_records；版本绑定不可变，采用/迁出均保留旧版。",
        "runs": [], "tests": ["crates/archeaxis-api/tests/contract_general_course.rs", "crates/archeaxis-api/tests/teaching_state_api.rs", "crates/archeaxis-api/tests/document_package_api.rs"],
        "flow": "CODE",
        "note": "页级：课程渲染/快照/交付登记路由存在；本轮未执行课程渲染；文档导出在 E1 部分验证。",
    },
    "P11": {
        "routes": ["POST /api/v1/learning/reviews", "POST /api/v1/learning/events", "POST /api/v1/learning/deeptutor/question-view", "POST /api/v1/learning/deeptutor/practice-import", "POST /api/v1/learning/deeptutor/practice-grade", "POST /api/v1/learning/deeptutor/practice-grade/reconcile", "POST /api/v1/learning/provider-activities", "GET /api/v1/learning/provider-activities/:activity_id", "POST /api/v1/learning/provider-activities/:activity_id/attempts", "POST /api/v1/learning/provider-activities/:activity_id/attempts/:attempt_id/submit", "POST /api/v1/learning/provider-activities/:activity_id/attempts/:attempt_id/cancel", "GET/PUT /api/v1/learning/provider-activities/:activity_id/attempts/:attempt_id/answer-draft"],
        "commands": ["learning_review", "learning_deeptutor_question_view", "learning_deeptutor_practice_import", "learning_deeptutor_practice_grade", "learning_provider_activity_create", "learning_provider_activity_get", "learning_provider_attempt_start", "learning_provider_attempt_submit", "learning_provider_attempt_cancel", "learning_provider_answer_draft_read", "learning_provider_answer_draft_write"],
        "workers": ["services/python-workers/learning/worker_schedule.py", "services/learning-providers/deeptutor/grade_worker.py", "services/learning-providers/deeptutor/practice_171.py"], "tables": ["learning_events", "learning_event_keys", "learning_assessments", "learning_provider_activities", "learning_provider_attempts", "documents", "machine_tasks"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:362", "crates/archeaxis-api/src/runtime/mod.rs:524", "crates/archeaxis-api/src/runtime/mod.rs:566"],
        "request": "practice-import 文本 worker 启动；practice-grade 绑定 attempt/event/material grant；provider activities 创建绑 fixed material + provider/version + question；ordinary submit 记录 caller-declared answer/self-report，不触发 provider 独立评分。",
        "response": "practice-grade 201 observed result（provider_correct 可 null=unscored；disposition COMPLETED/UNKNOWN）；duplicate/replay；UNKNOWN 不自动重试；activity 读回 grade_disposition；mastery 仅 open projection。",
        "schemaRefs": ["packages/contracts/v1/learning-feedback.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "全部 human-only（machine 403）；text-worker launch 才可 practice-import/grade",
        "persistence": "learning_provider_activities/attempts/learning_events/learning_event_keys/machine_tasks；启动时对超时 DISPATCHED 终态清算；同事件重放回执不重跑。",
        "runs": ["E1", "E3"], "tests": ["crates/archeaxis-api/tests/deeptutor_practice_import.rs", "crates/archeaxis-api/tests/deeptutor_grade_contract.rs", "crates/archeaxis-api/tests/grade_dispatch_reconcile.rs", "crates/archeaxis-api/tests/provider_learning_api.rs", "crates/archeaxis-api/tests/provider_learning_retake.rs"],
        "flow": "E2E",
        "note": "页级：E3 验证 practice import/grade/disposition/replay/restart/backup；E1 验证 FSRS review；E3 的评分上游为本地合成夹具，不是真实 DeepTutor/模型。",
    },
    "P12": {
        "routes": ["POST /api/v1/learning/deeptutor/teaching-feedback", "POST /api/v1/learning/deeptutor/question-candidates/accept", "POST /api/v1/knowledge/:id/review/versioned", "POST /api/v1/knowledge-items/:id/review-decisions", "PUT /api/v1/documents/:document_id/draft", "POST /api/v1/learning/provider-activities/:activity_id/attempts/:attempt_id/submit"],
        "commands": ["learning_deeptutor_teaching_feedback", "learning_deeptutor_question_accept", "knowledge_review", "document_draft", "learning_provider_attempt_submit"],
        "workers": ["services/learning-providers/deeptutor (teaching-feedback worker)", "services/learning-providers/deeptutor/grade_worker.py"], "tables": ["learning_provider_activities", "learning_provider_attempts", "documents", "document_versions", "knowledge", "review_events"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:550", "crates/archeaxis-api/src/lib.rs:349", "crates/archeaxis-api/src/lib.rs:357"],
        "request": "teaching-feedback 带 create_request_id、session/turn、可选固定 profile Document、current_message/objectives/updates；question-candidates/accept 必须由人给出 correct_answer，不接受模型自答为答案键；knowledge review 带 expected_version。",
        "response": "teaching feedback 仅作候选 Document（DONOR_RULES_UNVERIFIED、independent_mastery=not_established）；accept 生成普通 graded-question Document；知识修订成新版本、旧版本保留。",
        "schemaRefs": ["packages/contracts/v1/learning-feedback.schema.json", "packages/contracts/v1/knowledge-ledger.schema.json"],
        "actor": "human-only；模型/worker 不得充当人工审阅",
        "persistence": "documents/document_versions/knowledge/review_events/learning_provider_*；失败不留候选；接受/修订版本化。",
        "runs": ["E1", "E3"], "tests": ["crates/archeaxis-api/tests/deeptutor_teaching_feedback_runtime.rs", "crates/archeaxis-api/tests/deeptutor_question_accept_runtime.rs", "crates/archeaxis-api/tests/knowledge_ledger.rs"],
        "flow": "E2E",
        "note": "页级：E1 验证知识修订/版本化与纠正晋升；E3 验证评分/attempt；teaching-feedback 与 question-candidates/accept 未见本轮 e2e。",
    },
    "P13": {
        "routes": ["GET /api/v1/ai/assets", "POST /api/v1/ai/context-packets", "GET /api/v1/machine/contexts", "GET /api/v1/machine/tasks/:task_id", "POST /api/v1/ai/context-packets", "POST /api/v1/knowledge-items/:id/review-decisions", "POST /api/v1/conversation/sessions", "POST /api/v1/conversation/history", "POST /api/v1/conversation/requests", "POST /api/v1/conversation/cancel", "POST /api/v1/conversation/status", "GET /api/v1/character-memory", "GET /api/v1/character-memory/context", "GET /api/v1/character-memory/export"],
        "commands": ["ai_assets_list", "ai_asset_packet", "machine_task_get", "knowledge_review", "conversation_session_create", "conversation_history", "conversation_request", "conversation_cancel", "conversation_status", "character_memory_get", "character_memory_context", "character_memory_export"],
        "workers": ["machine.answer"], "tables": ["documents", "knowledge", "knowledge_v3_metadata", "review_events", "machine_tasks", "workspace_meta"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:243", "crates/archeaxis-api/src/lib.rs:244", "crates/archeaxis-api/src/runtime/mod.rs:386"],
        "request": "context packet 以 adopted AI asset 文档 + version-bound grant 为输入（scope/provenance/reference_states）；conversation 是交互入口，不是 AI 知识真值；character memory 读取/导出受既有 guard。",
        "response": "context packet 返回参考状态/审计 packet，不表示已发送/已调用；撤销 grant 后 403；asset adoption 是文档 v2；conversation/character-memory 按各自 schema。",
        "schemaRefs": [HTTP_CONTRACT_ANCHOR, "packages/contracts/v1/knowledge-ledger.schema.json"],
        "actor": "adoption/review human-only；assets/context packets 按既有 handler guard + context grant；conversation/character-memory 属独立子系统",
        "persistence": "documents/knowledge/review_events/machine_tasks/workspace_meta；会话原文不自动成为知识；审计回执不可变。",
        "runs": ["E1"], "tests": ["crates/archeaxis-api/tests/ai_assets_api.rs", "crates/archeaxis-api/tests/machine_asset_context_api.rs", "crates/archeaxis-api/tests/context_grant_api.rs", "crates/archeaxis-api/tests/conversation_api.rs", "crates/archeaxis-api/tests/character_memory_api.rs"],
        "flow": "E2E",
        "note": "页级：E1 验证 AI asset adoption、context packet prepare/exact retry/audit、grant revoke 后 403；conversation/character-memory 未见本轮 e2e。",
    },
    "P14": {
        "routes": ["POST /api/v1/machine/corrections", "POST /api/v1/machine/retests", "POST /api/v1/machine/answers", "POST /api/v1/machine/rubrics", "GET /api/v1/machine/rubrics", "POST /api/v1/machine/evaluations", "GET /api/v1/machine/evaluations", "GET /api/v1/machine/tasks/:task_id", "GET /api/v1/machine/answers/:task_id/snapshot", "GET /api/v1/machine/benchmark-cases", "GET /api/v1/machine/benchmark-cases/:case_id", "GET /api/v1/machine/benchmark-trials", "GET /api/v1/machine/benchmark-trials/:trial_id"],
        "commands": ["machine_answer", "machine_correction", "machine_retest", "machine_task_get", "machine_rubric_create", "machine_evaluation_create", "machine_answer_snapshot", "benchmark_cases_list", "benchmark_case_get", "benchmark_trials_list", "benchmark_trial_get"],
        "workers": ["machine.answer"], "tables": ["machine_tasks", "knowledge", "review_events", "documents"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:442", "crates/archeaxis-api/src/runtime/mod.rs:500", "crates/archeaxis-api/src/runtime/mod.rs:503", "crates/archeaxis-api/src/runtime/mod.rs:507"],
        "request": "corrections human-only {knowledge_id,question,machine_answer,corrected_answer,error_note,answer_id?}；retests 每次需当前 context grant 且绑定原 failed_task；benchmark 读接口只读（B04 人工结果写不在生产 surface）。",
        "response": "corrections: 原子创建 OBSERVATION candidate + review event + failed evaluation（answer_id/failed_task_id/correction_candidate_id）；retests: 新 machine task，outcome=unmeasured，重放不重推；benchmark 只读 trial/case。",
        "schemaRefs": ["packages/contracts/v1/machine-feedback.schema.json", "packages/contracts/v1/benchmark.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "corrections human-only；machine tasks/answers/retests 需恰当的 human/machine token + current context grant；machine 不得做人工评审",
        "persistence": "machine_tasks、knowledge、review_events、documents；失败/未测结果不可变；retest 不自动晋升知识。",
        "runs": ["E1"], "tests": ["crates/archeaxis-api/tests/machine_correction_loop.rs", "crates/archeaxis-api/tests/contract_machine_correction.rs", "crates/archeaxis-api/tests/contract_machine_retest.rs", "crates/archeaxis-api/tests/blind_benchmark_api.rs"],
        "flow": "E2E",
        "note": "页级：E1 engineer 验证受控 machine answer→human correction→accepted successor→retest；rubric/evaluation 创建；benchmark 读接口未在本轮 e2e。",
    },
    "P15": {
        "routes": ["GET /api/v1/capabilities", "GET /api/v1/capabilities/:capability", "PUT /api/v1/capabilities/:capability/enabled", "PUT /api/v1/capabilities/template.T3/definition", "GET /api/v1/extensions", "GET /api/v1/extensions/:extension_id", "GET /api/v1/model-providers", "POST /api/v1/model-providers/resolve", "GET /api/v1/model-configuration", "POST /api/v1/model-configuration/resolve", "GET /api/v1/configuration-plans", "POST /api/v1/operation-readiness"],
        "commands": ["capabilities_list", "capability_set_enabled", "capability_template_change", "capability_template_read", "model_providers_list", "model_provider_resolve", "model_configuration_get", "model_configuration_put", "model_configuration_resolve", "configuration_plans_read", "operation_readiness"],
        "workers": [], "tables": ["capability_settings", "workspace_meta"], "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:425", "crates/archeaxis-api/src/runtime/mod.rs:437", "crates/archeaxis-api/src/runtime/mod.rs:474"],
        "request": "PUT capability enabled 必须 {enabled:boolean}（未知字段 422）；extensions 只读，无 HTTP 注册/启停；model-providers/resolve 严格 {purpose,lane,model?,fallback_mode?,fallback?}。",
        "response": "capabilities 列表记录 provider/health/enabled/health_basis；extensions: archeaxis.extensions/v1（admitted typed worker manifests + rejected EXT_*）；model-providers: 只读注册表/计划解析（execution NOT_WIRED、authorization NOT_GRANTED）。",
        "schemaRefs": ["packages/contracts/v1/extension-manifest.schema.json", "packages/contracts/v1/model-provider.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "read any token；capability enabled 为 any token（合同）；extensions 只读 any token；未注册 capability 404；未准入 extension detail 409",
        "persistence": "capability_settings 表；extensions 每次读取从 launch 注册路由/实际 worker 字节/清单派生，不缓存不写库；无安装/授权/执行回执。",
        "runs": ["E2"], "tests": ["crates/archeaxis-api/tests/extensions_api.rs", "crates/archeaxis-api/tests/contract_capability_registry.rs", "crates/archeaxis-api/tests/capability_fail_closed.rs", "crates/archeaxis-api/tests/model_provider_api.rs", "tests/contract/test_extension_manifest_contract.py"],
        "flow": "CODE",
        "note": "页级：E2 验证 model-providers 读取/计划解析；capabilities/extensions 读回为代码注册/单测，未在本轮 e2e 运行；F18 未来扩展身份不等于当前已有 plugin/skill/provider/tool 注册表。",
    },
    "P16": {
        "routes": ["POST /api/v1/imports", "POST /api/v1/jobs", "POST /api/v1/jobs/:job_id/executions", "GET /api/v1/sources/:source_id/jobs/:job_id/transform", "GET /api/v1/documents/:document_id/export", "GET /api/v1/documents/:document_id/package", "POST /api/v1/document-packages/import", "GET/POST /api/v1/ingest-batches", "GET /api/v1/ingest-batches/:batch_id", "POST /api/v1/ingest-batches/:batch_id/imports", "POST /api/v1/ingest-batches/:batch_id/jobs", "PUT /api/v1/ingest-batches/:batch_id/members/:ordinal/relations", "PUT /api/v1/ingest-batches/:batch_id/documents/:document_id/vault-relations", "POST /api/v1/vault/members", "POST /api/v1/vault/links", "POST /api/v1/vault/links/record", "POST /api/v1/mobile/materials"],
        "commands": ["source_import", "job_enqueue", "job_execute", "source_job_transform", "document_export", "document_package_export", "document_package_import", "ingest_batch_register", "ingest_batches_list", "ingest_batch_get", "ingest_member_import", "ingest_member_enqueue", "ingest_member_relations_apply", "mobile_materials"],
        "workers": ["text.extract", "document.detect", "archive.inventory", "canvas.structure"], "tables": ["sources", "source_origins", "transforms", "documents", "document_versions", "ingest_batches", "ingest_batch_members", "vault_links", "jobs", "p0_material_channel_v1", "p0_material_inbox_v1"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:189", "crates/archeaxis-api/src/lib.rs:199", "crates/archeaxis-api/src/lib.rs:226", "crates/archeaxis-api/src/runtime/mod.rs:640", "crates/archeaxis-api/src/lib.rs:112", "crates/archeaxis-api/src/mobile_material.rs:425", "crates/archeaxis-store-sqlite/src/mobile_material.rs:64"],
        "request": "格式适配 CLI + Core 通用导入/转换/文档/导出/批量路由；batch register 严格 {workspace_id,restore_epoch,batch_id,folder_label,expected_members,members}；vault 路径必须相对、无绝对/驱动器/UNC/.. 控制字符。手机仅手动传资料。status 查询，issue 与 revoke 管理目标，receive 与 reconcile 收原字节，receipt 与 admit 绑定操作 ID 和原包摘要。",
        "response": "source/job/transform/loss；archeaxis.vault-exchange/v1、archeaxis.vault-sync-export/v1、archeaxis.ingest-batch/v1、document package；明确 omitted/loss/unresolved，不静默丢字段。手机收件返回分页记录和指定回件。收件不入库，明确批准后返回原件与固定摘要。",
        "schemaRefs": ["packages/contracts/v1/loss-receipt.schema.json", HTTP_CONTRACT_ANCHOR, "packages/contracts/v1/core-document.schema.json"],
        "actor": "导入/批量/读取 any token；vault relations 与文档写入 human-only；所有请求需 launch token；无浏览器 origin。手机交接全链限本人，未开放直连、阅读进度或 AI 授权。",
        "persistence": "sources/source_origins/transforms/ingest_batches/ingest_batch_members/vault_links/documents/document_versions；原件 CAS 与历史版本保留；方向/平台/版本随 receipt 固定。手机私有队列随整库备份保留，恢复或撤销后旧条目只读。通用导出排除待收原包和交接目标。",
        "runs": ["E1", "E2", "E4"], "tests": ["crates/archeaxis-api/tests/ingest_batches_api.rs", "crates/archeaxis-api/tests/ingest_relations.rs", "crates/archeaxis-api/tests/document_package_api.rs", "tests/test_obsidian_vault_exchange.py", "tests/test_b05_obsidian_real_roundtrip.py", "crates/archeaxis-api/tests/mobile_material.rs", "frontend/src/__tests__/MobileMaterials.test.tsx"],
        "flow": "E2E",
        "note": "页级：E4 真实验证 Obsidian 往返/增量/import/export；E1/E2 验证通用导入、文本/ODS/SRT 转换与 canvas 导出；37 平台 × 5 方向逐项状态见兼容表。手机材料入口沿用 CAP-0010#2，E1/E2/E4 不涵盖该补充入口，须单独核验。",
    },
    "P17": {
        "routes": ["GET /api/v1/capabilities", "GET /api/v1/capabilities/:capability", "PUT /api/v1/capabilities/:capability/enabled", "PUT /api/v1/capabilities/template.T3/definition", "GET /api/v1/extensions", "GET /api/v1/extensions/:extension_id"],
        "commands": ["capabilities_list", "capability_set_enabled", "capability_template_read", "capability_template_change"],
        "workers": [], "tables": ["capability_settings"], "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:425", "crates/archeaxis-api/src/runtime/mod.rs:437"],
        "request": "能力查找/详情只读 capabilities/:capability（精确 dot 名称）；仅在具名能力已注册且可管理时可 PUT enabled。",
        "response": "能力记录（provider/health/enabled/health_basis/is_default/fallback）；近名 404；enabled 状态来自 capability_settings，缺省行=启用；unknown 为 enabled_known=false。",
        "schemaRefs": [HTTP_CONTRACT_ANCHOR, "packages/contracts/v1/extension-manifest.schema.json"],
        "actor": "read any token；enabled 管理在 runtime router（text_worker launch）挂载；无 text_worker launch 不提供",
        "persistence": "capability_settings（决定行）；能力登记来自 launch 声明的 routes；非安装/发布/授权状态。",
        "runs": [], "tests": ["crates/archeaxis-api/tests/contract_capability_registry.rs", "crates/archeaxis-api/tests/extensions_api.rs"],
        "flow": "CODE",
        "note": "页级：能力目录/详情是只读登记投影，不是运行通过证明；本轮 e2e 未调用 capabilities/extensions。",
    },
    "P18": {
        "routes": ["GET /api/v1/capabilities/:capability", "GET /api/v1/extensions/:extension_id", "GET /api/v1/extensions"],
        "commands": ["capabilities_list", "capability_template_read"],
        "workers": [], "tables": ["capability_settings"], "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:426", "crates/archeaxis-api/src/runtime/mod.rs:438"],
        "request": "能力详情按精确 capability 名称读取；typed worker 扩展按 worker.<capability> extension_id 读取（只读）。",
        "response": "能力记录或 extension manifest；能力不存在 404（纯文本）；扩展未准入 409 archeaxis.extension-refusal/v1；读取不启动 worker。",
        "schemaRefs": ["packages/contracts/v1/extension-manifest.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "read any token；无 writing/detail 操作",
        "persistence": "不写库；manifest 由 launch 注册 + 实际文件在读取时派生；read_only=true, execution_verified=false。",
        "runs": [], "tests": ["crates/archeaxis-api/tests/extensions_api.rs", "crates/archeaxis-api/tests/contract_capability_registry.rs"],
        "flow": "CODE",
        "note": "页级：能力详情页对应只读 registry 投影；不是逐条能力执行按钮或验收。",
    },
    "P19": {
        "routes": ["GET /api/v1/workspace/backups", "POST /api/v1/workspace/backups", "POST /api/v2/workspace/restore/preview", "GET /api/v1/system/version", "POST /api/v1/system/shutdown", "GET /api/v1/workspace/operation-failures/read", "POST /api/v1/workspace/operation-failures/append", "POST /api/v1/workspace/operation-failures/clear", "GET/PUT /api/v1/workspace/layout", "GET /api/v1/workspace/ui-state"],
        "commands": ["workspace_backup", "workspace_backups", "system_version", "operation_failure_log_read", "operation_failure_log_append", "operation_failure_log_clear", "layout_read", "layout_write", "ui_state_read"],
        "workers": [], "tables": ["workspace_meta"], "sourceRefs": ["crates/archeaxis-api/src/lib.rs:311", "crates/archeaxis-api/src/lib.rs:315", "crates/archeaxis-api/src/workspace_backup.rs:168"],
        "request": "backup create 无 caller path（产品自有目录）；restore preview 以 {backup_id?} 等固定 body；故障日志 read/append/clear；无通用 HTTP 覆盖还原路由。",
        "response": "BackupsListDto + manifest（SHA/bytes/schema/SQLite version/原件 hash）；restore preview 验证后返回；实际操作 restore 由 maintenance/owner 路径执行（E3 用独立副本维护恢复）。",
        "schemaRefs": [HTTP_CONTRACT_ANCHOR, "packages/contracts/v2/workspace-restore.schema.json"],
        "actor": "backups 读取/restore preview any token；backup 创建 human-only；维护恢复不是 HTTP 通用能力",
        "persistence": "在线 SQLite Backup API；workspace_meta / restore epoch；备份保留 CAS 原件；恢复创建新副本并保留 pre-restore 备份。",
        "runs": ["E2", "E3"], "tests": ["crates/archeaxis-api/tests/workspace_backup_publish.rs", "crates/archeaxis-api/tests/benchmark_backup_restore.rs", "crates/archeaxis-api/tests/maintenance_cli.rs"],
        "flow": "E2E",
        "note": "页级：E3 验证 live backup、重启后 list、restore preview、maintenance restore 到独立 DB 并读回；未验证发布/安装/升级。",
    },
    "P20": {
        "routes": ["GET /api/v1/sources", "GET /api/v1/sources/:source_id", "GET /api/v1/sources/:source_id/original", "GET /api/v1/sources/:source_id/jobs", "GET /api/v1/evidence/anchors", "GET /api/v1/documents/:document_id/versions/:version", "GET /api/v1/knowledge-items/:id/v3", "GET /api/v1/knowledge-items/:id/qualification", "POST /api/v1/knowledge/:id/review/versioned", "GET /api/v1/knowledge-items/:id/v3"],
        "commands": ["sources_list", "source_get", "source_original", "source_jobs", "anchors_list", "document_version", "knowledge_get", "knowledge_qualification", "knowledge_review"],
        "workers": [], "tables": ["sources", "source_origins", "transforms", "anchors", "documents", "document_versions", "knowledge", "knowledge_supersedes", "knowledge_v3_metadata", "review_events"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:260", "crates/archeaxis-api/src/lib.rs:302", "crates/archeaxis-api/src/lib.rs:348", "crates/archeaxis-api/src/lib.rs:353"],
        "request": "按固定 source revision/document version/knowledge id 读取；历史版本不可变；知识 currentness 与 successor 单独报告；分页用 opaque cursor。",
        "response": "source/anchor/document version/knowledge v3/qualification；`currentness` current|superseded|not_current|unavailable，`superseded_by` 不静默替换；stale 409；未知 404。",
        "schemaRefs": ["packages/contracts/v1/knowledge-ledger.schema.json", "packages/contracts/v1/core-document.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "读取 any token；审阅/修订 human-only",
        "persistence": "不可变 source revision/document version/CAS 原件；knowledge_supersedes 关系；历史保留可读，不重写旧行。",
        "runs": ["E1", "E2"], "tests": ["crates/archeaxis-api/tests/state_identity_restart.rs", "crates/archeaxis-api/tests/knowledge_ledger.rs", "crates/archeaxis-api/tests/knowledge_v3_projection.rs", "crates/archeaxis-api/tests/source_jobs_api.rs"],
        "flow": "E2E",
        "note": "页级：E1/E2 验证 source/原件/历史版本/知识 v3/版本化评审与 stale 拒绝；知识 ledger 分页、qualification 投影为代码注册/单测。",
    },
    "P21": {
        "routes": ["POST /api/v1/imports", "POST /api/v1/documents", "PUT /api/v1/documents/:document_id/draft", "GET /api/v1/documents/:document_id/export", "GET /api/v1/documents/:document_id/relations", "GET /api/v1/workspace/layout", "POST /api/v1/courses/openmaic/outlines/generate-interactive", "POST /api/v1/courses/openmaic/scenes", "POST /api/v1/documents/:document_id/export?format=canvas"],
        "commands": ["document_create", "document_draft", "document_export", "document_graph", "layout_read", "course_openmaic_interactive_outline_generate", "course_openmaic_scene_create"],
        "workers": ["canvas.structure", "course.openmaic.outline-model", "services/learning-providers/openmaic/*"], "tables": ["documents", "document_versions", "canvas_projections", "canvas_projection_nodes", "canvas_projection_edges", "general_courses", "workspace_meta"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:297", "crates/archeaxis-api/src/runtime/mod.rs:608", "crates/archeaxis-api/src/lib.rs:158"],
        "request": "canvas source import + 固定版本文档草稿 + export?format=canvas；canvas 投影基于原结构，不伪造节点；interactive/3D 需声明式候选与独立审阅。",
        "response": "document.canvas/document.md + manifest（保留未知节点/声明损失）；canvas V1/V2 历史不变；后续 3D/XR 无后端面。",
        "schemaRefs": ["packages/contracts/v1/core-document.schema.json", "packages/contracts/v1/courseware-artifact.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "文档写入 human-only；export/relations any token；layout any token；3D/XR 不适用",
        "persistence": "documents/document_versions/canvas_projections/canvas_projection_nodes/canvas_projection_edges/general_courses；历史版本与原件保留。",
        "runs": ["E1"], "tests": ["crates/archeaxis-api/tests/document_canvas_export.rs", "crates/archeaxis-api/tests/collection_state_api.rs", "crates/archeaxis-api/tests/expression_state_api.rs"],
        "flow": "E2E",
        "note": "页级：E1 designer 验证 canvas 源绑定 V1/V2、导出合并编辑并保留未知字段、stale 拒绝；空间/3D/动画未实现。",
    },
    "P22": {
        "routes": ["POST /api/v1/jobs", "POST /api/v1/jobs/:job_id/executions", "GET /api/v1/jobs/:job_id", "GET /api/v1/jobs/:job_id/execution-status", "POST /api/v1/jobs/:job_id/executions/:request_id/cancel", "GET /api/v1/jobs/:job_id/outputs/:kind", "GET /api/v1/jobs/:job_id/quality", "GET /api/v1/machine/benchmark-cases", "GET /api/v1/machine/benchmark-trials", "GET /api/v1/machine/tasks/:task_id"],
        "commands": ["job_enqueue", "job_execute", "job_get", "job_execution_status", "job_execution_cancel", "job_output", "job_quality", "machine_task_get", "benchmark_cases_list", "benchmark_trials_list"],
        "workers": ["declared launch worker routes (text.extract, pdf.extract, ...)"], "tables": ["jobs", "job_attempts", "job_outputs", "machine_tasks", "capability_settings"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:407", "crates/archeaxis-api/src/runtime/mod.rs:411", "crates/archeaxis-api/src/runtime/mod.rs:416", "crates/archeaxis-api/src/runtime/mod.rs:507"],
        "request": "job 幂等执行需 idempotency-key + deadline_ms(1..300000)；output kind 固定；取消是请求不是已取消；limited job 的预算/步骤/runner 目前无独立路由。",
        "response": "job state/execution-status/output/quality；outputs 404 AAK-VAL-004 区分未知 job 与未完成；取消后须重读；benchmark 只读；无预算/额度/受限 runner 回执。",
        "schemaRefs": ["packages/contracts/v1/job-status.schema.json", "packages/contracts/v1/quality-report.schema.json", "packages/contracts/v1/benchmark.schema.json"],
        "actor": "job/benchmark/task 读取 any token；执行/取消按执行器既有 guard；预算/runner 未来项未授权",
        "persistence": "jobs/job_attempts/job_outputs/machine_tasks/capability_settings；写入由 Core 单写者；失败/未知状态保留。",
        "runs": ["E1"], "tests": ["crates/archeaxis-api/tests/contract_job_outputs.rs", "crates/archeaxis-api/tests/contract_conflict_rules.rs", "crates/archeaxis-api/tests/job_rejections.rs", "crates/archeaxis-api/tests/blind_benchmark_api.rs"],
        "flow": "E2E",
        "note": "页级：E1 验证 job 入队/执行/状态/输出与冲突；预算、额度、受限 runner、benchmark 写回均未实现或未验证（F17）。",
    },
}

# ---------------------------------------------------------------------------
# The 16 original capability families (186 leaves). Shared family surface is
# stated once; every leaf still gets its own status/evidence scope/note.
# ---------------------------------------------------------------------------

FAMILY_PROFILES = {
    "CAP-0010": {
        "title": "原件资产与来源接入",
        "domain": "01 收集与接入 / 08 本地记录与恢复",
        "routes": ["POST /api/v1/imports", "POST /api/v1/jobs", "POST /api/v1/jobs/:job_id/executions", "GET /api/v1/jobs/:job_id", "GET /api/v1/sources", "GET /api/v1/sources/:source_id", "GET /api/v1/sources/:source_id/original", "POST /api/v1/knowledge-items/from-transform", "GET /api/v1/documents", "POST /api/v1/documents", "GET /api/v1/documents/:document_id", "PUT /api/v1/documents/:document_id/draft", "GET /api/v1/documents/:document_id/versions/:version", "POST /api/v1/documents/:document_id/restore"],
        "commands": ["source_import", "sources_list", "source_get", "source_original", "job_enqueue", "job_execute", "job_get", "source_job_transform", "knowledge_from_transform", "documents_list", "document_create", "document_get", "document_draft", "document_version", "document_restore"],
        "workers": ["text.extract", "document.detect"], "tables": ["sources", "source_origins", "transforms", "jobs", "job_attempts", "documents", "document_versions", "workspace_meta"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:319", "crates/archeaxis-api/src/lib.rs:260", "crates/archeaxis-api/src/lib.rs:270", "crates/archeaxis-api/src/lib.rs:274", "crates/archeaxis-api/src/lib.rs:301"],
        "request": "POST /imports {name,content_base64,origin_kind?,origin_ref?,origin_name?,received_at?}（202 接收=受理，不等于转换）；POST /documents {title,editor_json,source_id?,source_revision?}；PUT draft {expected_version,editor_json}。",
        "response": "Source/source_id + 原始 SHA；DocumentDto（稳定 block ID/版本/逻辑文本）；GET original 返回 bounded base64 + sha；200/201/202 之外：stale 409、未知版本 404、缺字段 422。",
        "schemaRefs": [HTTP_CONTRACT_ANCHOR, "packages/contracts/v1/core-document.schema.json"],
        "actor": "导入/读取/source original any token；documents 新建/draft/restore human-only；机器 actor 写入 403",
        "persistence": "sources/source_origins/transforms/documents/document_versions；原件 CAS 在 workspace.sqlite.objects；不可变历史版本与草稿分离。",
        "runs": ["E1", "E2", "E4"], "tests": ["crates/archeaxis-api/tests/document_draft_loop.rs", "crates/archeaxis-api/tests/document_pagination.rs", "crates/archeaxis-api/tests/state_identity_restart.rs"],
        "leafScope": "LEAF",
        "leaves": {
            "CAP-0010#1": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1/E2/E4 import→source original/SHA 读回；原件与指纹存储在本证据集有真实 Core 流程。"),
            "CAP-0010#2": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1/E2/E4 POST /imports→jobs；真实文件/Synthetic 夹具文本、ODS、SRT、Markdown 路径。P16 手机材料交接单独核验，不能从这里推定已验。"),
            "CAP-0010#3": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1/E2 source_id 在 transform/anchor/document 链路绑定并重启读回。"),
            "CAP-0010#4": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "文档/版本/知识 ID 由 Core 生成并在 Seven/Restart 后稳定读回（E1/E2）。"),
            "CAP-0010#5": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1/E2 验证 document v1/v2 不可变、stale 409、未知版本 404、restore 造新版本。"),
            "CAP-0010#6": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1/E2 原件（source original）与解释/文本（transform/document）分别读取，互不覆盖。"),
            "CAP-0010#7": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1/E2 PUT draft 200、stale 409；普通保存不依赖审阅或外部证据。"),
            "CAP-0010#8": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "来源谱系没有独立 lineage API；由 source/document/job 链路与 GET 读回承载。本轮 e2e 未对谱系图作专门断言。"),
        },
    },
    "CAP-0020": {
        "title": "多格式转换",
        "domain": "02 阅读与内容加工 / 09 桌面与工作台",
        "routes": ["POST /api/v1/imports", "POST /api/v1/jobs", "POST /api/v1/jobs/:job_id/executions", "GET /api/v1/jobs/:job_id", "GET /api/v1/jobs/:job_id/outputs/:kind", "GET /api/v1/sources/:source_id/jobs/:job_id/transform", "GET /api/v1/sources/:source_id/jobs/:job_id/format-qualification", "POST /api/v1/sources/:source_id/anchors", "GET /api/v1/jobs/:job_id/quality"],
        "commands": ["job_enqueue", "job_execute", "job_get", "job_output", "job_execution_status", "job_execution_cancel", "source_job_transform", "source_job_format_qualification", "anchor_create", "job_quality"],
        "workers": ["text.extract（内建）", "document.detect", "pdf.extract", "image.ocr", "office.structure", "html.structure", "canvas.structure", "archive.inventory", "media.transcribe", "media.video", "media.probe", "subtitles.structure", "services/python-workers/document/worker_office.py", "worker_light_formats.py"],
        "tables": ["sources", "source_origins", "jobs", "job_attempts", "job_outputs", "transforms", "anchors"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:323", "crates/archeaxis-api/src/runtime/mod.rs:407", "crates/archeaxis-api/src/lib.rs:332", "services/python-workers/routes.json:1", "crates/archeaxis-api/src/lib.rs:262"],
        "request": "POST /jobs {job_id,kind,input_ref}；POST /jobs/:id/executions 需 idempotency-key + deadline_ms(1..300000)；输出读取 kind=text/document_structure/loss_report。",
        "response": "job state queued/running/succeeded/failed/cancelled；outputs {content,metadata}（authority_effect=candidate_or_measurement_only）；loss_report 声明损失；transform 读回已存投影；格式资格记录逐源/逐 job。",
        "schemaRefs": ["packages/contracts/v1/loss-receipt.schema.json", "packages/contracts/v1/format-execution-receipt.schema.json", "packages/contracts/v1/file-format-qualification.schema.json", "packages/contracts/v1/job-status.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "any token；执行仍受 capability enabled/注册路由/worker/拦截器约束；无 text_worker launch 时非内建 worker 路由不存在",
        "persistence": "sources/source_origins/jobs/job_attempts/job_outputs/transforms/anchors；worker 只写 staging，不持有主库句柄；失败 job 保留。",
        "runs": ["E1", "E2"], "tests": ["crates/archeaxis-api/tests/file_format_qualification.rs", "crates/archeaxis-api/tests/source_transform_readback.rs", "crates/archeaxis-api/tests/contract_job_outputs.rs", "crates/archeaxis-application/tests/pdf_job_end_to_end.rs", "crates/archeaxis-application/tests/office_job_end_to_end.rs", "crates/archeaxis-application/tests/ocr_job_end_to_end.rs", "crates/archeaxis-application/tests/html_job_end_to_end.rs", "crates/archeaxis-application/tests/canvas_subtitles_job_end_to_end.rs"],
        "leafScope": "LEAF",
        "leaves": {
            "CAP-0020#1": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1/E2 文本、CSV、ODS、SRT、Markdown 通过真实 text.extract；Markdown 另见 E4。"),
            "CAP-0020#2": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "pdf.extract（document/worker_pdf.py）与定位器单测存在；本轮 e2e 未跑 PDF。"),
            "CAP-0020#3": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "image.ocr → vision/worker_ocr.py；解码/锚点单测见 ocr_locator_api.rs；本轮未跑。"),
            "CAP-0020#4": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "office.structure → document/worker_office.py（DOCX/PPTX/XLSX）；单测存在，本轮未跑。"),
            "CAP-0020#5": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "html.structure → web/worker_html.py；网页 fetch 不在生产 surface；本轮未跑。"),
            "CAP-0020#6": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1 scientist 角色通过真实 text-worker 转换 CSV 数据集并读回；CSV 文本提取路径。"),
            "CAP-0020#7": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "JSON/JSONL/YAML/TOML/XML 经 text.extract 路由；单测/格式资格存在；本轮未单独跑。"),
            "CAP-0020#8": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1 designer 角色：canvas 源 import→文档 V1/V2→canvas 导出往返，保留未知字段。"),
            "CAP-0020#9": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "media.transcribe → media/worker_transcribe.py；dependency 声明存在；本轮未跑 ASR。"),
            "CAP-0020#10": ("PARTIAL_CORE_FLOW_VERIFIED", "LEAF", "E2 验证字幕 SRT 结构转换与时间锚点；视频解码/抽帧（media.video）仅代码注册，未验。"),
            "CAP-0020#11": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E2 真实 SRT 转换、loss_report 读回、时间定位/锚点解析 CURRENT。"),
            "CAP-0020#12": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "EPUB/EML 解析经文本/工件路径；单测在 application 测试中；本轮未跑。"),
            "CAP-0020#13": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "archive.inventory → document/worker_archive.py；ZIP/TAR 清点/嵌套预算单测存在；本轮未跑。"),
            "CAP-0020#14": ("PARTIAL_CORE_FLOW_VERIFIED", "LEAF", "E2 验证 ODS（ODF 轻格式）转换；旧 Office/MHTML 仅代码与单测，未验。"),
            "CAP-0020#15": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1/E2 真实结构转换 + 锚点创建/解析（text/时间/格式位置等）；E1 另验证 structure anchor 代码级。"),
            "CAP-0020#16": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E2 outputs/loss_report 200 读回；E1 job 失败/成功状态与未完成 404；损失不静默。"),
            "CAP-0020#17": ("PARTIAL_CORE_FLOW_VERIFIED", "LEAF", "E1 真实进程冷启/重启读回成立；安装态/发布态未验证，不能等同。"),
        },
    },
    "CAP-0030": {
        "title": "证据锚定与交叉核验",
        "domain": "02 识别 / 04 研究与核验",
        "routes": ["POST /api/v1/sources/:source_id/anchors", "GET /api/v1/sources/:source_id/anchors", "GET /api/v1/sources/:source_id/anchors/:anchor_id/resolve", "GET /api/v1/evidence/anchors", "POST /api/v1/knowledge-items/from-transform", "POST /api/v1/knowledge-items/from-research-transform", "POST /api/v1/documents/:document_id/checks", "POST /api/v1/documents/:document_id/checks/execute", "GET /api/v1/documents/:document_id/checks", "POST /api/v1/knowledge-items/:id/review-decisions", "POST /api/v1/knowledge/:id/review/versioned", "GET /api/v1/knowledge-items/:id/qualification"],
        "commands": ["anchor_create", "anchors_list", "anchor_resolve", "knowledge_from_transform", "knowledge_from_research_transform", "document_checks", "document_check_record", "document_check_execute", "knowledge_review", "knowledge_qualification"],
        "workers": ["（文档检查按配置的 document-check 执行路径；非 routes.json 常规 worker）"], "tables": ["anchors", "knowledge", "knowledge_v3_metadata", "knowledge_supersedes", "review_events", "document_checks", "source_origins", "transforms"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:324", "crates/archeaxis-api/src/lib.rs:328", "crates/archeaxis-api/src/lib.rs:196", "crates/archeaxis-api/src/lib.rs:293", "crates/archeaxis-api/src/lib.rs:357"],
        "request": "AnchorBody {revision,position,checksum?}；position 支持 text/time/epub/worker_structure/format_location 定位；from-transform 带 source/job/transform/UTF-16 选区/quote；review-decisions {action,reviewer,new_body?,note?}。",
        "response": "anchor_id + located/unverified/revision_mismatch 分列；anchor resolve 返回 CURRENT/STALE/UNSUPPORTED/MISSING；review 返回评审结果/新版本；checks 返回版本+hash 绑定的识别忠实度/专业依据记录（云执行 pending/not_executed，除非具名配置）。",
        "schemaRefs": ["packages/contracts/v1/anchor-coordinate.schema.json", "packages/contracts/v1/knowledge-ledger.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "anchors/create/read & from-transform any token；from-research-transform human-only；review-decisions/versioned human-only（machine 403）；错误 hash/位置 400/422",
        "persistence": "anchors/knowledge/review_events/knowledge_v3_metadata/knowledge_supersedes/document_checks；定位无 checksum 可存但标 unverified；不伪造定位。",
        "runs": ["E1", "E2"], "tests": ["crates/archeaxis-api/tests/anchor_resolution_api.rs", "crates/archeaxis-api/tests/evidence_anchors_api.rs", "crates/archeaxis-api/tests/structure_anchor_api.rs", "crates/archeaxis-api/tests/qualification_api.rs", "crates/archeaxis-api/tests/knowledge_actor_guard.rs", "crates/archeaxis-api/tests/document_cloud_loop.rs", "crates/archeaxis-api/tests/ocr_locator_api.rs", "crates/archeaxis-api/tests/pdf_locator_api.rs"],
        "leafScope": "LEAF",
        "leaves": {
            "CAP-0030#1": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1/E2 锚点创建/解析/列表；位置绑定源 revision 与 checksum；CURRENT 读回。"),
            "CAP-0030#2": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "document checks 路由/单测存在（document_cloud_loop.rs）；本轮 e2e 未创建或执行检查。"),
            "CAP-0030#3": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "professional_basis 检查路由/单测存在；真实配置的云执行未建立；本轮未跑。"),
            "CAP-0030#4": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1 expert 用两份对立合成证据分别接受/拒绝，形成支持与反证记录；非真实验证。"),
            "CAP-0030#5": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "候选/评审状态可承载分歧；未找到专门的争议/不确定度投影或 e2e。"),
            "CAP-0030#6": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "知识 V3 有 valid_from/valid_to 字段（schema/路由）；本轮 e2e 未专门断言时间范围。"),
            "CAP-0030#7": ("FAMILY_DECLARATION_ONLY", "NONE", "来源独立性无独立后端字段/校验路由；族声明 worker_backed 不等于实现。"),
            "CAP-0030#8": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1 验证 machine token 评审 403、human 接受/拒绝、知识接受后 V3 读回；采用决定由人做出。"),
        },
    },
    "CAP-0040": {
        "title": "人类深度学习系统",
        "domain": "05 人的学习 / 06 AI 知识复用",
        "routes": ["GET /api/v1/learning/items", "GET /api/v1/learning/items/:item_key/state", "POST /api/v1/learning/items/:item_key/references", "POST /api/v1/learning/items/:item_key/assessment", "GET /api/v1/learning/items/:item_key/assessment", "POST /api/v1/learning/reviews", "POST /api/v1/learning/events", "GET /api/v1/learning/events/:item_key", "POST /api/v1/learning/deeptutor/question-view", "POST /api/v1/learning/deeptutor/question-turn", "POST /api/v1/learning/deeptutor/teaching-feedback", "POST /api/v1/learning/deeptutor/practice-import", "POST /api/v1/learning/deeptutor/practice-grade", "POST /api/v1/learning/provider-activities", "POST /api/v1/learning/provider-activities/:activity_id/attempts", "POST /api/v1/learning/provider-activities/:activity_id/attempts/:attempt_id/submit", "POST /api/v2/teaching/records", "GET /api/v2/teaching/records"],
        "commands": ["learning_items", "learning_state", "learning_history", "learning_reference", "assessment_create", "assessment_get", "learning_review", "learning_deeptutor_question_view", "learning_deeptutor_question_turn", "learning_deeptutor_question_turn_status", "learning_deeptutor_question_turn_cancel", "learning_deeptutor_question_accept", "learning_deeptutor_teaching_feedback", "learning_deeptutor_practice_import", "learning_deeptutor_practice_grade", "learning_provider_activity_create", "learning_provider_activity_get", "learning_provider_attempt_start", "learning_provider_attempt_submit", "learning_provider_attempt_cancel", "learning_provider_answer_draft_read", "learning_provider_answer_draft_write", "teaching_list", "teaching_get", "teaching_create", "teaching_export"],
        "workers": ["services/python-workers/learning/worker_schedule.py（FSRS）", "services/learning-providers/deeptutor/grade_worker.py", "services/learning-providers/deeptutor/practice_171.py", "services/learning-providers/deeptutor (one-shot workers)"], "tables": ["learning_events", "learning_event_keys", "learning_assessments", "card_references", "learning_provider_activities", "learning_provider_attempts", "teaching_records", "documents", "machine_tasks"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:361", "crates/archeaxis-api/src/lib.rs:362", "crates/archeaxis-api/src/lib.rs:393", "crates/archeaxis-api/src/lib.rs:395", "crates/archeaxis-api/src/runtime/mod.rs:532", "crates/archeaxis-api/src/runtime/mod.rs:566"],
        "request": "reviews {item_key,client_event_id,assessment_id,knowledge_version,answer,correct,rating?,now?}；events {item_key,kind,correct,schedule_state?}；practice-import 由 text-worker 从既有 source/material 准备；question-turn 固定 grant + material snapshot；teaching-feedback 固定 profile/objective/updates。",
        "response": "review receipt 含 schedule_authority（fsrs/unavailable/placeholder_ladder）、next_review、mastery_projection（open，closed=false）；state 返回 learner + 固定 machine 块；practice-grade 返回 observed provider_correct；teaching/profile 结果为 CANDIDATE + 明确 unverified。",
        "schemaRefs": ["packages/contracts/v1/learning-feedback.schema.json", "packages/contracts/v1/assessment-vocabulary.schema.json", "packages/contracts/v2/teaching.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "reviews/events/deeptutor/practice/provider/teaching 写入 human-only；machine 403；items/state/history/references/assessment 读取 any token（部分无 actor guard）",
        "persistence": "learning_events（FSRS state 在 outcome JSON.schedule.state）、learning_event_keys（幂等）、learning_assessments、card_references、learning_provider_activities/attempts、teaching_records、machine_tasks；不产生独立 mastery 真值。",
        "runs": ["E1", "E3"], "tests": ["crates/archeaxis-api/tests/learning_schedule_api.rs", "crates/archeaxis-api/tests/learning_state_api.rs", "crates/archeaxis-api/tests/learning_events_api.rs", "crates/archeaxis-api/tests/deeptutor_learning_journey.rs", "crates/archeaxis-api/tests/deeptutor_practice_import.rs", "crates/archeaxis-api/tests/deeptutor_grade_contract.rs", "crates/archeaxis-api/tests/provider_learning_api.rs", "crates/archeaxis-api/tests/card_reference_api.rs"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0040#1": ("FAMILY_DECLARATION_ONLY", "NONE", "诊断无独立诊断 API/评测协议；deeptutor question-view/teaching-feedback 不是诊断结果；仅族声明。"),
            "CAP-0040#2": ("FAMILY_DECLARATION_ONLY", "NONE", "先修/误区无独立后端模型或路由；仅族声明。"),
            "CAP-0040#3": ("FAMILY_DECLARATION_ONLY", "NONE", "可解释学习路线无独立路由/投影；仅族声明。"),
            "CAP-0040#4": ("FAMILY_DECLARATION_ONLY", "NONE", "认知负荷无后端度量/路由；仅族声明。"),
            "CAP-0040#5": ("FAMILY_DECLARATION_ONLY", "NONE", "记忆编码无独立后端能力；仅族声明。"),
            "CAP-0040#6": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1 student 调用 POST /learning/reviews 得到 FSRS schedule，重放 duplicate、冲突 409、重启读回；E3 重启后 FSRS/grade disposition 保留。"),
            "CAP-0040#7": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 验证 assessment→review answer/correct 字段与事件读回；没有独立主动提取题目引擎的本轮 e2e。"),
            "CAP-0040#8": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E3 验证 practice import→activity→attempt→practice-grade（本地合成 upstream）；question-turn/模型生成未在本轮 e2e；主动训练形态未全覆盖。"),
            "CAP-0040#9": ("FAMILY_DECLARATION_ONLY", "NONE", "技能实战无独立后端路由/回执；仅族声明。"),
            "CAP-0040#10": ("FAMILY_DECLARATION_ONLY", "NONE", "Teach-back 无独立 API；不可把 provider attempt submit/self-report 当 Teach-back 验收。"),
            "CAP-0040#11": ("FAMILY_DECLARATION_ONLY", "NONE", "元认知无独立后端能力；仅族声明。"),
            "CAP-0040#12": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 engineer 验证 machine correction→human 接受 successor→retest；E3 评分失败/UNKNOWN 回执；不等同一般错误反馈教学闭环。"),
            "CAP-0040#13": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "学习画像可由 learner state/teaching records 投影承载；无独立画像模型或专门 e2e。"),
            "CAP-0040#14": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 验证 FSRS schedule 与重启读回；长期巩固/跨设备真实回访未验。"),
            "CAP-0040#15": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 验证学习事件/assessment/review/state；训练方案与画像本体无独立路由；合成夹具非真实学习者。"),
            "CAP-0040#16": ("FAMILY_DECLARATION_ONLY", "NONE", "未找到把真实学习与模拟分开的后端字段/路由；E1/E3 全部明确为合成夹具，不能据此宣称已实现该区分。"),
        },
    },
    "CAP-0050": {
        "title": "AI 学习资产与受控调用",
        "domain": "06 AI 知识复用 / 07 模型与权限",
        "routes": ["GET /api/v1/ai/assets", "POST /api/v1/ai/context-packets", "GET /api/v1/machine/contexts", "GET /api/v1/machine/tasks/:task_id", "POST /api/v1/machine/answers", "POST /api/v1/machine/corrections", "POST /api/v1/machine/retests", "POST /api/v1/machine/rubrics", "GET /api/v1/machine/rubrics", "POST /api/v1/machine/evaluations", "GET /api/v1/machine/evaluations", "GET /api/v1/machine/answers/:task_id/snapshot", "POST /api/v1/knowledge-items/:id/review-decisions", "POST /api/v1/knowledge/:id/review/versioned", "GET /api/v1/knowledge-items/:id/v3"],
        "commands": ["ai_assets_list", "ai_asset_packet", "machine_answer", "machine_correction", "machine_retest", "machine_task_get", "machine_rubric_create", "machine_evaluation_create", "machine_answer_snapshot", "knowledge_review"],
        "workers": ["machine.answer"], "tables": ["machine_tasks", "knowledge", "knowledge_v3_metadata", "knowledge_supersedes", "review_events", "documents", "workspace_meta"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:243", "crates/archeaxis-api/src/lib.rs:244", "crates/archeaxis-api/src/lib.rs:352", "crates/archeaxis-api/src/lib.rs:357", "crates/archeaxis-api/src/runtime/mod.rs:442"],
        "request": "POST /machine/answers {knowledge_id,question,context_grant,max_tokens?,timeout_s?,model?,client_request_id?}；POST /machine/corrections {knowledge_id,question,machine_answer,corrected_answer,error_note,answer_id?}；POST /ai/context-packets 以 adopted asset + version-bound grant 准备 packet。",
        "response": "answer 持久化为 runtime.answer machine receipt（outcome=unmeasured）；correction 原子生成 OBSERVATION candidate+review+failed evaluation；context packet 返回审计 packet 与参考状态、不表示已发送；grant 撤销后 403。",
        "schemaRefs": ["packages/contracts/v1/machine-feedback.schema.json", "packages/contracts/v1/knowledge-ledger.schema.json", "packages/contracts/v2/ai-asset.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "corrections human-only；answers/retests 需要 current context grant 与正确 token；machine 不得做人工评审；context packet 依 handler guard + grant",
        "persistence": "machine_tasks（不可变 receipt）、knowledge/review_events/knowledge_supersedes、documents（asset/context/grant 文档）、workspace_meta；无自动知识晋升。",
        "runs": ["E1"], "tests": ["crates/archeaxis-api/tests/ai_assets_api.rs", "crates/archeaxis-api/tests/machine_asset_context_api.rs", "crates/archeaxis-api/tests/context_grant_api.rs", "crates/archeaxis-api/tests/machine_correction_loop.rs", "crates/archeaxis-api/tests/contract_machine_answer.rs", "crates/archeaxis-api/tests/contract_machine_correction.rs", "crates/archeaxis-api/tests/contract_machine_retest.rs", "crates/archeaxis-api/tests/machine_task_api.rs"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0050#1": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 expert 验证 adopted asset→context packet prepare/retry/audit；项目记忆无独立存储/路由，不等同项目记忆产品能力。"),
            "CAP-0050#2": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 上下文 packet 的准备、精确重放去重与审计读回；知识包不等同于上下文 packet 全部语义。"),
            "CAP-0050#3": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "存在 conversation/sessions/history/requests 与 machine/contexts 路由（原会话外置边界），但本轮 e2e 未跑跨会话/客户端上下文。"),
            "CAP-0050#4": ("FAMILY_DECLARATION_ONLY", "NONE", "规则与技能无独立后端注册/路由；不得把 capability 或 extension manifest 当技能库。"),
            "CAP-0050#5": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 corrections 创建 OBSERVATION candidate 并进入评审；observation/experience 一般候选路径未全覆盖。"),
            "CAP-0050#6": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 验证 version-bound context grant、revoke 后 403、旧审计不变；来源与用途权限仅限该受控路径。"),
            "CAP-0050#7": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 创建 rubric/evaluation 并读取；benchmark 未在本轮 e2e；评测非独立掌握结论。"),
            "CAP-0050#8": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1 engineer：受控 machine answer→human correction→接受 successor→retest；原失败/重测身份可读回。"),
            "CAP-0050#9": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 在授权范围内准备/重放 context packet 并对撤销授权拒绝；有范围复用未覆盖全部消费端。"),
            "CAP-0050#10": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 记录 context packet audit task、machine answer/correction/retest receipts；使用记录不等同完整审计日志。"),
            "CAP-0050#11": ("FAMILY_DECLARATION_ONLY", "NONE", "冲突与退化无独立后端字段/算法路由；仅族声明。"),
            "CAP-0050#12": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 验证知识修订版本化、接受 successor、grant 撤销；撤回/降级全生命周期未覆盖。"),
            "CAP-0050#13": ("NOT_IMPLEMENTED", "NONE", "可选参数训练实验未实现（F13）；当前无训练/资源/回滚路由。"),
        },
    },
    "CAP-0060": {
        "title": "LER 视觉教学与课件",
        "domain": "05 人的学习",
        "routes": ["GET /api/v1/courses", "POST /api/v1/courses", "POST /api/v1/courses/from-knowledge", "GET /api/v1/courses/:id", "POST /api/v1/courses/:id/render", "POST /api/v1/courses/:id/lesson-snapshot", "POST /api/v1/courses/:id/lesson-snapshot/read", "POST /api/v1/courses/openmaic/scenes", "POST /api/v1/courses/openmaic/scenes/generate", "POST /api/v1/courses/openmaic/outlines", "POST /api/v1/courses/openmaic/outlines/generate", "POST /api/v1/courses/openmaic/outlines/generate-interactive", "POST /api/v1/courses/openmaic/package-projection", "POST /api/v1/courses/openmaic/pptx-visual-import", "POST /api/v1/learning/deeptutor/question-view", "POST /api/v1/learning/deeptutor/practice-import", "POST /api/v2/teaching/records", "GET /api/v2/teaching/records"],
        "commands": ["course_list", "course_get", "course_render", "course_from_knowledge", "course_lesson_snapshot_save", "course_lesson_snapshot_read", "course_openmaic_scene_create", "course_openmaic_scene_generate", "course_openmaic_outline_generate", "course_openmaic_interactive_outline_generate", "course_openmaic_package_projection", "course_openmaic_pptx_visual_import", "learning_deeptutor_question_view", "teaching_list", "teaching_get", "teaching_create"],
        "workers": ["course.general", "course.openmaic.outline-model", "services/learning-providers/openmaic/*", "services/learning-providers/deeptutor/*"], "tables": ["general_courses", "general_course_bindings", "general_course_artifacts", "documents", "teaching_records", "learning_provider_activities", "learning_provider_attempts"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:523", "crates/archeaxis-api/src/runtime/mod.rs:577", "crates/archeaxis-api/src/runtime/mod.rs:615", "crates/archeaxis-api/src/lib.rs:177"],
        "request": "课程/大纲/场景生成按固定 create_request_id + 固定 material/outline/source snapshot；课件从 active accepted 带 anchor 知识构建（from-knowledge）；lesson-snapshot 仅接受六个固定 pin 字段。",
        "response": "课程 DTO/binding knowledge_state；OpenMAIC 候选 Document（model_call、response_origin、human_review_required=true、rendering_authorized=false）；render/snapshot/integrity/loss 报告；评分回执与 disposition。",
        "schemaRefs": ["packages/contracts/v1/courseware-artifact.schema.json", "packages/contracts/v2/expression.schema.json", "packages/contracts/v2/teaching.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "创建/生成/评分/capture human-only；course read/render any token；模型能力未注册/禁用 503；stale/binding mismatch 409",
        "persistence": "general_courses/general_course_bindings/general_course_artifacts/documents/teaching_records/learning_provider_*；候选不自动采用、不改写原知识。",
        "runs": ["E1", "E3"], "tests": ["crates/archeaxis-api/tests/contract_general_course.rs", "crates/archeaxis-api/tests/contract_course_unavailable.rs", "crates/archeaxis-api/tests/openmaic_outline_runtime.rs", "crates/archeaxis-api/tests/openmaic_scene_runtime.rs", "crates/archeaxis-api/tests/openmaic_package_projection.rs", "crates/archeaxis-api/tests/openmaic_visual_pptx.rs", "crates/archeaxis-api/tests/deeptutor_learning_journey.rs", "crates/archeaxis-api/tests/deeptutor_practice_import.rs"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0060#1": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "OpenMAIC outline/scene/generate 与课程路由已登记，有单测；本轮 e2e 未生成课程/调用真实模型。"),
            "CAP-0060#2": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "课程目标/先修无独立模型字段；outline generate 与 teaching records 可承载；本轮未跑。"),
            "CAP-0060#3": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "courses/from-knowledge 绑定 active accepted + anchor 知识（单测）；本轮 e2e 未调用课程生成；E1 research/knowledge 链仅间接。"),
            "CAP-0060#4": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "openmaic scenes/pptx-visual-import 路由处理图文结构化场景；本轮未跑 OpenMAIC/PPTX。"),
            "CAP-0060#5": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "outlines/generate 接收 requirement/source_text；本轮未跑。"),
            "CAP-0060#6": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "interactive outlines/generate 与 package projection 路由；本轮未跑。"),
            "CAP-0060#7": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "teaching records / lesson-snapshot 承载交付登记；本轮未跑课程交付。"),
            "CAP-0060#8": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "course render、lesson-snapshot、openmaic scene 路由；本轮未跑课程渲染。"),
            "CAP-0060#9": ("PARTIAL_CORE_FLOW_VERIFIED", "LEAF", "E3 验证 practice import→activity/attempt→synth practice-grade 与重放/重启；E1 rubric/evaluation；课程内 rubric/全部形态未验。"),
            "CAP-0060#10": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "无独立进度/依赖投影 API；teaching records/course binding 可承载，本轮未跑。"),
            "CAP-0060#11": ("NOT_IMPLEMENTED", "NONE", "离线降级无独立后端路由/回执；未实现。"),
            "CAP-0060#12": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "document export/package 与 teaching export 路由存在；E1 验证 document canvas export，但课程迁出未验。"),
            "CAP-0060#13": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "teaching-feedback 路由、knowledge versioned review、provider attempt submit 存在；本轮未跑 teaching feedback；E1 验证知识修订。"),
            "CAP-0060#14": ("NOT_IMPLEMENTED", "NONE", "音视频/PBL/coding 等形态的独立验收无对应后端面；当前无这些形态的课程执行/回执。"),
        },
    },
    "CAP-0070": {
        "title": "动态解释与仿真",
        "domain": "12 视觉表达 / 13 科研与实验",
        "routes": ["POST /api/v1/research/experiments", "POST /api/v1/research/experiments/run", "POST /api/v1/research/experiments/read", "POST /api/v1/research/experiments/list", "POST /api/v1/learning/events", "POST /api/v1/learning/reviews", "GET /api/v1/learning/items/:item_key/state", "POST /api/v1/courses/openmaic/outlines/generate-interactive"],
        "commands": ["learning_review", "learning_state", "course_openmaic_interactive_outline_generate"],
        "workers": ["services/python-workers/learning/worker_schedule.py"], "tables": ["learning_events", "learning_event_keys", "learning_assessments", "research_experiment* (lazy)"],
        "sourceRefs": ["crates/archeaxis-api/src/research_experiment.rs:30", "crates/archeaxis-api/src/lib.rs:361", "crates/archeaxis-api/src/runtime/mod.rs:608"],
        "request": "experiments: 严格 archeaxis.experiment/v1（quantities/units/initial conditions/algorithm/scope）；不提供任意 Manim/浏览器/Python 执行；learning events/reviews 为标准学习流。",
        "response": "experiment definition（201）、run/result version（1..64，output_sha256/trajectory_sha256）、read 重算 verification；learning review/state 回执。",
        "schemaRefs": ["packages/contracts/v1/reproducible-experiment.schema.json", "packages/contracts/v1/learning-feedback.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "experiments human-only（machine 403）；learning reviews/events human-only；unknown/unauthorized 422/403/409",
        "persistence": "research_experiment* 懒建表（仅 pendulum.rk4 v1；未列入 JSONL archive）；learning_events/assessments；无动画/仿真引擎产物表。",
        "runs": ["E1"], "tests": ["crates/archeaxis-api/tests/reproducible_experiment_api.rs", "crates/archeaxis-domain/tests/reproducible_experiment.rs", "crates/archeaxis-api/tests/learning_events_api.rs"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0070#1": ("NOT_IMPLEMENTED", "NONE", "动态解释无专用后端路由；interactive outline 只是候选大纲，不等同动态解释。"),
            "CAP-0070#2": ("NOT_IMPLEMENTED", "NONE", "动画产物无后端渲染/产物路由；未实现。"),
            "CAP-0070#3": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "仅合成教学切片：research/experiments/run 跑固定 pendulum.rk4 v1 本地复算；无通用参数仿真；本轮未跑该路由。"),
            "CAP-0070#4": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "experiments 冻结单位（SI 归一）与算法/版本；仅 pendulum；本轮未跑。"),
            "CAP-0070#5": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "experiments 冻结 initial conditions；仅 pendulum；本轮未跑。"),
            "CAP-0070#6": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "experiment records/read/list 路由存在（append-only 版本）；本轮未跑。"),
            "CAP-0070#7": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1 验证 learning references/assessment/reviews/state/events；本条目为学习事件，与动态解释族声明不同，按实际后端证据计。"),
            "CAP-0070#8": ("NOT_IMPLEMENTED", "NONE", "Manim/浏览器计算/Python/WASM 候选执行未实现，无沙箱/runner 路由。"),
            "CAP-0070#9": ("NOT_IMPLEMENTED", "NONE", "各形态独立安全验收未实现。"),
        },
    },
    "CAP-0080": {
        "title": "空间记忆与沉浸学习",
        "domain": "14 空间记忆与沉浸",
        "routes": [], "commands": [], "workers": [], "tables": [], "sourceRefs": ["docs/current/AAOS-CAPABILITY-BLUEPRINT.md:30"],
        "request": "无后端实现；不得调用。世界/房间/位置/路线/3D/XR 仅为长期保留规划。",
        "response": "无。",
        "schemaRefs": ["docs/current/AAOS-CAPABILITY-BLUEPRINT.md#增强与扩展池"],
        "actor": "不适用",
        "persistence": "无空间/布局/设备状态表；既有 workspace layout/ui-state 是普通 UI 偏好，不是空间记忆。",
        "runs": [], "tests": [],
        "leafScope": "NONE",
        "leaves": {f"CAP-0080#{n}": ("NOT_IMPLEMENTED", "NONE", "空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。") for n in range(1, 13)},
    },
    "CAP-0090": {
        "title": "研究、课程与项目工作空间",
        "domain": "04 研究与核验 / 13 科研与实验",
        "routes": ["POST /api/v1/documents", "PUT /api/v1/documents/:document_id/draft", "GET /api/v1/documents/:document_id/versions/:version", "POST /api/v1/knowledge-items/from-research-transform", "POST /api/v1/knowledge-items/:id/review-decisions", "GET /api/v1/knowledge-items/:id/v3", "POST /api/v1/research/public/search", "POST /api/v1/research/public/read", "POST /api/v1/research/public/list", "POST /api/v1/research/public/cancel", "POST /api/v1/research/public/materialize", "POST /api/v1/research/experiments", "POST /api/v1/research/experiments/run", "POST /api/v1/machine/rubrics", "POST /api/v1/machine/evaluations"],
        "commands": ["document_create", "document_draft", "knowledge_from_research_transform", "knowledge_review", "public_research_search", "public_research_read", "public_research_list", "public_research_cancel", "public_research_materialize", "machine_rubric_create", "machine_evaluation_create"],
        "workers": ["research.public", "machine.answer"], "tables": ["documents", "document_versions", "knowledge", "knowledge_v3_metadata", "anchors", "sources", "public_research_runs", "machine_tasks", "research_experiment* (lazy)"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:340", "crates/archeaxis-api/src/lib.rs:357", "crates/archeaxis-api/src/runtime/mod.rs:364", "crates/archeaxis-api/src/research_experiment.rs:30"],
        "request": "研究文档作为普通 Document（带 archeaxis_research 属性）；from-research-transform 需 research_origin（Document ID/version/content SHA-256/conclusion ID）与固定选区；public research 需 purpose+one-time egress grant；experiments 严格定义。",
        "response": "research Document V1/V2 不可变；固定版本知识 candidate+anchor；wrong revision 400/409；rubric/evaluation；public research receipt（channels/state/reason_code）；experiment pack。",
        "schemaRefs": ["packages/contracts/v2/research.schema.json", "packages/contracts/v1/public-research-p05.schema.json", "packages/contracts/v1/reproducible-experiment.schema.json", "packages/contracts/v1/benchmark.schema.json"],
        "actor": "from-research-transform/public research/experiments/rubric/evaluation human-only；documents 读取 any token、写入 human-only；machine 403",
        "persistence": "documents/document_versions/knowledge/anchors/public_research_runs/machine_tasks/research_experiment*；研究结论固定到文档版本与锚点，不覆盖旧版。",
        "runs": ["E1"], "tests": ["crates/archeaxis-api/tests/source_bound_knowledge_api.rs", "crates/archeaxis-api/tests/research_state_api.rs", "crates/archeaxis-api/tests/public_research_api.rs", "crates/archeaxis-api/tests/public_research_egress.rs", "crates/archeaxis-api/tests/reproducible_experiment_api.rs", "crates/archeaxis-api/tests/machine_task_api.rs"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0090#1": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 scholar 创建 research Document V1/V2 并保留版本；无独立研究问题/范围实体或 API。"),
            "CAP-0090#2": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "source original/transform 与 public research materialize 路由存在；本轮 e2e 未跑公共文献检索/摘要；历史 Zotero 另计。"),
            "CAP-0090#3": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 expert 验证对立证据 accepted/rejected 与反证保留；无独立假设/反证实体或自动核验。"),
            "CAP-0090#4": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "方法与实验仅 research_experiment* 的固定 pendulum.rk4 切片；无通用方法/实验记录全流程；本轮未跑。"),
            "CAP-0090#5": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 创建 rubric/evaluation 并读回；结果/未决的专门研究记录未实现。"),
            "CAP-0090#6": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 研究文档 V1/V2 版本与固定 origin 校验；研发项目/项目版本线无独立后端实体。"),
            "CAP-0090#7": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "public research worker（Crossref/OpenAlex/Wikipedia/StackExchange 等固定通道）与 egress grant 路由；本轮未跑网络检索。"),
            "CAP-0090#8": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "Zotero/PaperQA2 仅有历史兼容适配（PARTIAL）与脚本，当前证据集未复验；PaperQA2 无集成。"),
            "CAP-0090#9": ("NOT_IMPLEMENTED", "NONE", "Asta/科研 Agent/Intern-S2/端砚 未集成（F04 规划）。"),
            "CAP-0090#10": ("NOT_IMPLEMENTED", "NONE", "AstaBench/OpenScholar 研究线索资格未集成（F05 规划）；benchmark 读接口不等同这些外部基准。"),
        },
    },
    "CAP-0100": {
        "title": "开放互操作与生态适配器",
        "domain": "10 迁移与互通",
        "routes": ["POST /api/v1/imports", "POST /api/v1/jobs", "POST /api/v1/jobs/:job_id/executions", "GET /api/v1/sources/:source_id/jobs/:job_id/transform", "GET /api/v1/documents/:document_id/export", "GET /api/v1/documents/:document_id/package", "POST /api/v1/document-packages/import", "GET/POST /api/v1/ingest-batches", "POST /api/v1/ingest-batches/:batch_id/imports", "POST /api/v1/ingest-batches/:batch_id/jobs", "PUT /api/v1/ingest-batches/:batch_id/members/:ordinal/relations", "POST /api/v1/vault/links", "POST /api/v1/vault/links/record", "POST /api/v1/vault/members"],
        "commands": ["source_import", "job_enqueue", "job_execute", "source_job_transform", "document_export", "document_package_export", "document_package_import", "ingest_batch_register", "ingest_batch_get", "ingest_member_import", "ingest_member_enqueue", "ingest_member_relations_apply", "vault_members"],
        "workers": ["text.extract", "document.detect", "archive.inventory", "canvas.structure", "media.transcribe", "subtitles.structure"], "tables": ["sources", "source_origins", "transforms", "documents", "document_versions", "ingest_batches", "ingest_batch_members", "vault_links", "jobs", "knowledge"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:189", "crates/archeaxis-api/src/lib.rs:199", "crates/archeaxis-api/src/lib.rs:226", "crates/archeaxis-api/src/lib.rs:297", "crates/archeaxis-api/src/runtime/mod.rs:640"],
        "request": "每平台由 scripts/ingest/*_exchange.py + Core 通用导入/转换/文档/导出/批量路由承载；batch register 严格 manifest；vault 路径相对且禁绝对/驱动器/UNC/../控制符；方向与平台版本随 receipt 固定。",
        "response": "源/转换/文档/导出文件 + manifest/loss/unresolved/conflicts；vault-exchange/v1、vault-sync-export/v1、ingest-batch/v1；未实现/未验方向不得显示为成功。",
        "schemaRefs": ["packages/contracts/v1/loss-receipt.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "imports/batches/读取 any token；vault relations、文档写入 human-only；不得自动外发",
        "persistence": "sources/source_origins/transforms/documents/document_versions/ingest_batches/ingest_batch_members/vault_links/jobs/knowledge；平台原字节与历史版本保留。",
        "runs": ["E1", "E2", "E4"], "tests": ["crates/archeaxis-api/tests/ingest_batches_api.rs", "crates/archeaxis-api/tests/ingest_relations.rs", "crates/archeaxis-api/tests/document_package_api.rs", "tests/test_obsidian_vault_exchange.py", "tests/test_obsidian_vault_sync.py", "tests/test_b05_obsidian_real_roundtrip.py", "tests/test_notion_exchange.py", "tests/test_siyuan_exchange.py", "tests/test_joplin_exchange_tags.py"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0100#1": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "功能等价仅在历史矩阵各平台 PARTIAL 证据中逐项记录；当前候选未复验，不等于全平台/全功能等价。"),
            "CAP-0100#2": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "数据兼容按历史矩阵平台×功能分层；当前证据集未复验。"),
            "CAP-0100#3": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "双向往返历史证据见矩阵（多数平台 external/aaos 方向 PARTIAL 或 NOT_EXECUTED）；当前未复验。"),
            "CAP-0100#4": ("PARTIAL_CORE_FLOW_VERIFIED", "PLATFORM_LEVEL", "E4 真实验证 Obsidian incremental_sync（cursor/幂等/重命名/冲突）；其它 36 平台 incremental_sync 均 NOT_EXECUTED，不得外推。"),
            "CAP-0100#5": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "平台×版本×功能×方向×样本的矩阵登记为历史验收库存；本轮不新增全矩阵复验。"),
            "CAP-0100#6": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "基准/三方差异/tombstone 仅在历史矩阵与部分适配器中有记录；E4 仅验证两方冲突/last common bytes，不等于三方差异。"),
            "CAP-0100#7": ("PARTIAL_CORE_FLOW_VERIFIED", "PLATFORM_LEVEL", "E4 验证 Obsidian 两方冲突记录、未知冲突解决拒绝、重命名/删除恢复；三方冲突与通用恢复未验。"),
            "CAP-0100#8": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "document package export/import、H5P external activity 脚本存在；本轮 e2e 未跑人工课程包交换。"),
            "CAP-0100#9": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "内容交换由 imports/vault/markdown/package/handoff 等路由承载；五类方式未在本轮 e2e 全部运行。"),
            "CAP-0100#10": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "无损/等价/保全/有损/阻塞/未验证 分类见历史矩阵 loss_report 与 receipt；当前仅 E4/E1 部分覆盖，未逐平台复验。"),
            "CAP-0100#11": ("PARTIAL_CORE_FLOW_VERIFIED", "PLATFORM_LEVEL", "E4 验证 Obsidian/Markdown 路径；E1 验证 JSON Canvas 文档导出；Markdown Folder 本身为历史矩阵证据。"),
            "CAP-0100#12": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "Notion/思源/Joplin/Logseq 适配器与历史矩阵 PARTIAL；本轮未复验。"),
            "CAP-0100#13": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "Zotero/Anki 历史适配器与矩阵 PARTIAL；本轮未复验（E3 的 Anki 无关评分夹具不算 Anki 交换）。"),
            "CAP-0100#14": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "AFFiNE/AppFlowy/Outline/Docmost/Wiki.js/BookStack 历史矩阵部分方向 PARTIAL、其余 NOT_EXECUTED；未复验。"),
            "CAP-0100#15": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "Anytype/Trilium 历史矩阵 import/export PARTIAL、其余多数 NOT_EXECUTED；未复验。"),
            "CAP-0100#16": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "Evernote/OneNote/语雀/飞书/Confluence 历史矩阵部分 PARTIAL、多数方向 NOT_EXECUTED；未复验。"),
            "CAP-0100#17": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "RAGFlow/FastGPT/MaxKB/Dify/WeKnora/Git 历史矩阵 import/export PARTIAL；Git 另有提交快照脚本；未复验。"),
            "CAP-0100#18": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "Apple Notes/Bear/Craft/Heptabase 历史矩阵 import/export PARTIAL、其余 NOT_EXECUTED；未复验。"),
            "CAP-0100#19": ("PARTIAL_HISTORICAL", "PLATFORM_LEVEL", "Tana/Capacities/RemNote/Roam 历史矩阵 import/export PARTIAL、其余 NOT_EXECUTED；未复验。"),
        },
    },
    "CAP-0110": {
        "title": "搜索、图谱与索引",
        "domain": "03 组织与查找 / 04 研究与核验",
        "routes": ["GET /api/v1/search", "POST /api/v1/search/semantic", "POST /api/v1/vault/links", "POST /api/v1/vault/links/record", "POST /api/v1/vault/members", "GET /api/v1/documents/:document_id/relations", "GET /api/v1/documents/:document_id/collection", "POST /api/v1/ingest-batches/:batch_id/members/:ordinal/relations", "PUT /api/v1/ingest-batches/:batch_id/documents/:document_id/vault-relations", "GET /api/v1/evidence/anchors"],
        "commands": ["search", "semantic_search", "document_graph", "collection_query", "ingest_member_relations_apply", "anchors_list", "vault_members"],
        "workers": ["search.semantic"], "tables": ["knowledge", "vault_links", "document_blocks", "anchors", "ingest_batch_members", "documents"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:409", "crates/archeaxis-api/src/runtime/mod.rs:496", "crates/archeaxis-api/src/runtime/mod.rs:640", "crates/archeaxis-api/src/lib.rs:285"],
        "request": "GET /search?q=&active_only=（仅 q/active_only；无 limit/offset/sort/page）；POST /search/semantic {q}；POST /vault/links {markdown}|{knowledge_id}；POST /vault/links/record {knowledge_id,markdown?,resolutions?}；relations 以 version+cursor 读取。",
        "response": "search {count,items[],transforms[]}（FTS5，count=0 是成功空结果；active/currentness/superseded_by 分开）；semantic archeaxis.semantic-search/v1（AVVAILABLE/EMPTY/PARTIAL；无持久向量索引）；vault links（解析/持久化/未解决）；不能把 lexical 标为语义/混合。",
        "schemaRefs": ["packages/contracts/v1/semantic-search-classifier.schema.json", "packages/contracts/v1/relation-projection-currentness.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "search/semantic/vault links any token；vault relations 写入 human-only；无 actor 的读取按既有 guard",
        "persistence": "knowledge FTS 触发器、vault_links、document_blocks、anchors、ingest_batch_members；语义检索不持久化索引（index_persisted=false）；版本迁移不重写旧 revision。",
        "runs": ["E1", "E4"], "tests": ["crates/archeaxis-api/tests/contract_semantic_search.rs", "crates/archeaxis-api/tests/contract_vault_links.rs", "crates/archeaxis-api/tests/contract_vault_members.rs", "crates/archeaxis-api/tests/ingest_relations.rs", "crates/archeaxis-api/tests/evidence_anchors_api.rs"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0110#1": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "GET /search FTS5 与单测/契约存在；本轮 e2e 未调用搜索。"),
            "CAP-0110#2": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "中文子串/词项排序在 HTTP 合同 §5 与源码中；本轮未跑搜索 e2e。"),
            "CAP-0110#3": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "search.semantic worker + /search/semantic（固定本地 embedding 身份、无持久索引）；本轮未调用/无真实 embedding。"),
            "CAP-0110#4": ("NOT_IMPLEMENTED", "NONE", "混合检索+rerank 无对应路由；semantic 只是查询时两腿排序，不等于混合索引/重排产品能力。"),
            "CAP-0110#5": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "页面/块引用由 documents/relations、vault links 与块投影承载；本轮未对块级引用做专门 e2e。"),
            "CAP-0110#6": ("PARTIAL_CORE_FLOW_VERIFIED", "PLATFORM_LEVEL", "E4 验证 Obsidian Wikilink/反链/未解决链接与持久化投影；一般双链 UI/图 API 未在本轮 e2e。"),
            "CAP-0110#7": ("NOT_IMPLEMENTED", "NONE", "别名/消歧/类型关系无实体/关系推断 API；未实现（F07 规划）。"),
            "CAP-0110#8": ("PARTIAL_CORE_FLOW_VERIFIED", "PLATFORM_LEVEL", "E4 验证未解决 Wikilink 保留、缓存缺失链接提示，不静默丢弃。"),
            "CAP-0110#9": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "vault_links/relation provenance 路由与参数（?provenance=true）存在；本轮未验证完整来源区分。"),
            "CAP-0110#10": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "局部图谱无独立 graph API；可由 relations/vault links 查询组合；本轮未做图布局/多跳验证。"),
            "CAP-0110#11": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 knowledge review/successor 读回与 currentness；版本依赖影响（如引用关系传播）未完整验证。"),
            "CAP-0110#12": ("NOT_IMPLEMENTED", "NONE", "多跳 GraphRAG 研究无后端实现（F07/F08 规划）。"),
        },
    },
    "CAP-0120": {
        "title": "桌面、平台与可选协作",
        "domain": "09 桌面与工作台 / 15 移动、同步与协作",
        "routes": ["GET /api/v1/system/version", "POST /api/v1/system/shutdown", "GET /api/v1/workspace/layout", "POST /api/v1/workspace/layout/recover", "GET /api/v1/workspace/ui-state", "POST /api/v1/workspace/ui-state/clear-saved", "POST /api/v1/workspace/ui-state/recover", "GET /api/v1/reading-place", "PUT /api/v1/reading-place", "GET /api/v1/capabilities", "GET /api/v1/capabilities/:capability"],
        "commands": ["system_version", "layout_read", "layout_write", "layout_recover", "ui_state_read", "ui_state_write", "ui_state_clear_saved", "ui_state_recover", "reading_place_read", "reading_place_write", "capabilities_list"],
        "workers": [], "tables": ["workspace_meta", "capability_settings"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:310", "crates/archeaxis-api/src/session_shutdown.rs:36", "crates/archeaxis-api/src/lib.rs:158", "crates/archeaxis-api/src/lib.rs:163", "crates/archeaxis-api/src/lib.rs:116"],
        "request": "system/version 读会话身份；layout/ui-state 以 device_id/会话键读写；reading-place {workspace_id,restore_epoch,expected_revision,place}；桌面宿主与 Tauri/前端不在本后端合同。",
        "response": "system/version {runtime,contract,schema_version,session_id,workspace_db,launch_protocol,actor}；layout/ui-state/reading-place 投影；无移动/同步/协作 API。",
        "schemaRefs": ["packages/contracts/v2/layout.schema.json", "packages/contracts/v2/ui-working-state.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "system/version 认证后 any token；reading-place human-only；layout/ui-state 按 host guard；无移动/协作授权面",
        "persistence": "workspace_meta（会话/布局/UI 状态/恢复 epoch）、capability_settings；无桌面/移动/同步专属表。",
        "runs": ["E2"], "tests": ["crates/archeaxis-api/tests/layout_preferences_api.rs", "crates/archeaxis-api/tests/ui_working_state_api.rs", "crates/archeaxis-api/tests/session_shutdown_process.rs"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0120#1": ("FAMILY_DECLARATION_ONLY", "NONE", "正式桌面应用由 Tauri/React 宿主承担，不在后端合同；Core 只提供 loopback HTTP + system/version/shutdown。"),
            "CAP-0120#2": ("FAMILY_DECLARATION_ONLY", "NONE", "统一产品界面属前端/UI 范围；后端无对应路由。"),
            "CAP-0120#3": ("FAMILY_DECLARATION_ONLY", "NONE", "桌面接入适配在 src-tauri 前端宿主；后端仅 launch/token/version 握手（见 HTTP 合同 §1/§2），不在本族叶验收。"),
            "CAP-0120#4": ("FAMILY_DECLARATION_ONLY", "NONE", "Windows 显示缩放属 UI/宿主；后端无对应路由。"),
            "CAP-0120#5": ("NOT_IMPLEMENTED", "NONE", "快捷键/深链接无后端面；未实现/不适用。"),
            "CAP-0120#6": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "capabilities 列表/精确读取路由存在（编译期登记 + capability_settings）；本轮 e2e 未调用。"),
            "CAP-0120#7": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "layout/ui-state 路由可保存主题/阅读偏好（读回投影）；本轮 e2e 未验证主题外观；外观实现属 UI。"),
            "CAP-0120#8": ("NOT_IMPLEMENTED", "NONE", "移动捕获/阅读/搜索/复习无移动后端或同步路由；未实现。"),
            "CAP-0120#9": ("NOT_IMPLEMENTED", "NONE", "可选协作/平台适配无协作路由；未实现（F16 规划）。"),
        },
    },
    "CAP-0130": {
        "title": "受限受控执行探索",
        "domain": "11 扩展与执行边界 / 09 桌面与工作台",
        "routes": ["POST /api/v1/jobs", "POST /api/v1/jobs/:job_id/executions", "GET /api/v1/jobs/:job_id", "GET /api/v1/jobs/:job_id/execution-status", "POST /api/v1/jobs/:job_id/executions/:request_id/cancel", "GET /api/v1/jobs/:job_id/outputs/:kind", "GET /api/v1/capabilities", "GET /api/v1/capabilities/:capability", "PUT /api/v1/capabilities/:capability/enabled", "GET /api/v1/extensions", "GET /api/v1/extensions/:extension_id", "POST /api/v1/machine/tasks", "GET /api/v1/machine/tasks/:task_id"],
        "commands": ["job_enqueue", "job_execute", "job_get", "job_execution_status", "job_execution_cancel", "job_output", "capabilities_list", "capability_set_enabled", "machine_task_get"],
        "workers": ["launch-declared worker routes（受 capability_settings 门控）"], "tables": ["capability_settings", "jobs", "job_attempts", "job_outputs", "machine_tasks"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:407", "crates/archeaxis-api/src/runtime/mod.rs:425", "crates/archeaxis-api/src/runtime/mod.rs:437", "crates/archeaxis-api/src/capabilities.rs:493", "crates/archeaxis-api/src/extensions.rs:840"],
        "request": "job 执行需 idempotency-key+deadline；capability enabled {enabled:boolean}；extensions 只读（无 HTTP 注册/启停）；尚无受限 job 的 budget/steps/checkpoint/runner 字段。",
        "response": "job state/output；capabilities provider/health/enabled/health_basis/is_default/fallback；extensions archeaxis.extensions/v1（admitted worker manifests + rejected EXT_*）；disabled 409 AAK-CAP-001、未知状态 503 AAK-CAP-002。",
        "schemaRefs": ["packages/contracts/v1/extension-manifest.schema.json", "packages/contracts/v1/job-status.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "any token；执行仍受 enabled/注册路由/worker 约束；extensions 读回仅注册 manifest，不执行；无插件/技能/provider/tool kind",
        "persistence": "capability_settings/jobs/job_attempts/job_outputs/machine_tasks；extensions 不缓存不写库；无安装/发布/预算表。",
        "runs": ["E1"], "tests": ["crates/archeaxis-api/tests/capability_fail_closed.rs", "crates/archeaxis-api/tests/capability_settings_process.rs", "crates/archeaxis-api/tests/capability_withdrawal_jobs.rs", "crates/archeaxis-api/tests/contract_capability_registry.rs", "crates/archeaxis-api/tests/extensions_api.rs", "crates/archeaxis-api/tests/job_journal_api.rs"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0130#1": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "通用 jobs/job_attempts/job_outputs 路由存在；无受限任务主体/预算字段；本轮 E1 只验证普通 worker job。"),
            "CAP-0130#2": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "对象范围仅间接由 input_ref/source/context grant 限制；无 '主体与对象范围' 独立字段；本轮未验。"),
            "CAP-0130#3": ("NOT_IMPLEMENTED", "NONE", "步骤/预算无后端字段/路由（F17 规划）；不得显示预算成功。"),
            "CAP-0130#4": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "job execution-status/cancel 与 job journal 路由存在；本轮 e2e 未专门验证取消/恢复点；无 checkpoint。"),
            "CAP-0130#5": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1/E2 普通 text worker job 在 capability 门控下执行；无受限 runner/预算；不是完全受限任务执行能力。"),
            "CAP-0130#6": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "扩展身份仅 /extensions 只读的 kind=worker manifest（worker.<capability>）；plugin/skill/provider/tool 被 REFUSE（EXT_UNKNOWN_KIND）；无 HTTP 注册。"),
            "CAP-0130#7": ("NOT_IMPLEMENTED", "NONE", "外部内容静态可信呈现未实现（F19）。"),
            "CAP-0130#8": ("NOT_IMPLEMENTED", "NONE", "API/CLI/SDK/MCP 专用适配未集成（F20–F23 规划）；现有 Core loopback HTTP 不等于这些适配。"),
            "CAP-0130#9": ("FAMILY_DECLARATION_ONLY", "NONE", "外部生产者与 human guard：现有 human-only 路由的 403 有验证，但外部生产者/审阅守门无独立实现；不可据此称该叶已实现。"),
            "CAP-0130#10": ("NOT_IMPLEMENTED", "NONE", "复杂编排归外部工具，AAOS 不提供编排后端；未实现（F24 规划）。"),
        },
    },
    "CAP-0140": {
        "title": "备份、同步与发布",
        "domain": "08 本地记录与恢复 / 15 移动、同步与协作",
        "routes": ["GET /api/v1/workspace/backups", "POST /api/v1/workspace/backups", "POST /api/v2/workspace/restore/preview", "GET /api/v1/documents/:document_id/export", "GET /api/v1/documents/:document_id/package", "POST /api/v1/document-packages/import", "GET /api/v1/system/version", "POST /api/v1/system/shutdown"],
        "commands": ["workspace_backups", "workspace_backup", "document_export", "document_package_export", "document_package_import", "system_version"],
        "workers": [], "tables": ["workspace_meta", "（备份覆盖全部 37 表 + CAS；恢复 pre-restore 副本）"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:311", "crates/archeaxis-api/src/lib.rs:315", "crates/archeaxis-api/src/workspace_backup.rs:168", "crates/archeaxis-api/src/lib.rs:297", "crates/archeaxis-domain/src/backup.rs:1"],
        "request": "backup 创建无 caller path（产品自有目录）；restore preview 验证选定备份/对象；文档 export format=markdown|obsidian|canvas；package export/import；实际恢复走维护命令/owner 路径，不是任意 HTTP 还原。",
        "response": "备份 manifest（SHA/bytes/schema/SQLite version/原件 hash）；restore preview 校验结果；export 文件+manifest；维护恢复写入独立库并保留 pre-restore 副本；无发布/升级 HTTP。",
        "schemaRefs": ["packages/contracts/v2/workspace-restore.schema.json", "packages/contracts/v1/loss-receipt.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "backups 列表/restore preview any token；backup 创建 human-only；维护恢复需 owner/维护授权；发布/升级未授权",
        "persistence": "在线 SQLite Backup API 覆盖工作区+原件；workspace_meta/restore epoch；document export/package；无同步/密钥/发布表。",
        "runs": ["E1", "E3", "E4"], "tests": ["crates/archeaxis-api/tests/workspace_backup_publish.rs", "crates/archeaxis-api/tests/benchmark_backup_restore.rs", "crates/archeaxis-api/tests/document_package_api.rs", "crates/archeaxis-api/tests/document_canvas_export.rs", "crates/archeaxis-api/tests/maintenance_cli.rs"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0140#1": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 验证 document export canvas + manifest 损失/未知保留；E4 验证 Vault 导出；document package 迁出仅代码/单测。"),
            "CAP-0140#2": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E3 验证 live workspace backup 201、重启后 backups list 200、manifest/SHA 可读回。"),
            "CAP-0140#3": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E3 验证 restore preview 200 + maintenance restore 到独立库 exit 0 + 恢复后 Core 读回 material document；旧库保留 pre-restore 副本。"),
            "CAP-0140#4": ("NOT_IMPLEMENTED", "NONE", "文件同步/对象同步无后端 API/同步表；未实现（F16 规划）。"),
            "CAP-0140#5": ("NOT_IMPLEMENTED", "NONE", "三方冲突与撤回无后端实现；E4 仅两方冲突。"),
            "CAP-0140#6": ("NOT_IMPLEMENTED", "NONE", "历史迁移暂停/未执行；archive/backup/restore 不等同 legacy 数据迁移，旧 M0 27 阶段仅临时副本历史。"),
            "CAP-0140#7": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "只有 system/version 只读身份；无发布/安装/升级 API；E2 读过 system/version（200）。"),
            "CAP-0140#8": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1/E2/E3/E4 均在 loopback 本地运行、无外发；未做断网/多端同步验证，不等同完整离线产品验收。"),
            "CAP-0140#9": ("NOT_IMPLEMENTED", "NONE", "无 Yjs 协作路由/权限模型集成；未实现。"),
            "CAP-0140#10": ("NOT_IMPLEMENTED", "NONE", "加密密钥恢复无后端实现/密钥表；未实现。"),
        },
    },
    "CAP-0150": {
        "title": "模型、Provider 与数据出境治理",
        "domain": "07 模型与权限 / 06 AI 知识复用",
        "routes": ["GET /api/v1/model-providers", "POST /api/v1/model-providers/resolve", "GET /api/v1/model-configuration", "POST /api/v1/model-configuration/resolve", "GET /api/v1/configuration-plans", "GET /api/v1/capabilities", "PUT /api/v1/capabilities/:capability/enabled", "POST /api/v1/research/public/egress-grants", "POST /api/v1/research/public/egress-grants/revoke", "POST /api/v1/ai/context-packets", "POST /api/v1/machine/answers", "POST /api/v1/machine/retests", "GET /api/v1/machine/configuration", "POST /api/v1/machine/inventory", "POST /api/v1/operation-readiness"],
        "commands": ["model_providers_list", "model_provider_resolve", "model_configuration_get", "model_configuration_put", "model_configuration_resolve", "configuration_plans_read", "capabilities_list", "capability_set_enabled", "public_research_egress_grant", "public_research_egress_revoke", "machine_configuration", "machine_inventory", "operation_readiness"],
        "workers": ["machine.answer", "search.semantic", "research.public"], "tables": ["workspace_meta", "capability_settings", "machine_tasks", "public_research_runs"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:463", "crates/archeaxis-api/src/runtime/mod.rs:474", "crates/archeaxis-api/src/runtime/mod.rs:368", "crates/archeaxis-api/src/capabilities.rs:493", "crates/archeaxis-api/src/runtime/public_research.rs:6"],
        "request": "model-providers/resolve 严格 {purpose,lane,model?,fallback_mode?,fallback?}（ModelId 正则/≤160、fallback≤8）；egress grants 严格 {workspace_id,restore_epoch,query,families,limit,purpose,destination,ttl_seconds}；context grant 用于 answer/retest。",
        "response": "archeaxis.model-provider-registry/v1（只读注册表，无凭据/价格/端点）；archeaxis.model-provider-resolution/v1（execution NOT_WIRED/EXISTING_CHANNEL_NOT_WIRED、invoked false、real_calls 0、authorization NOT_GRANTED）；egress grant/refusal {reason_code,knowledge_admission}；capability enabled 来自 capability_settings。",
        "schemaRefs": ["packages/contracts/v1/model-provider.schema.json", "packages/contracts/v1/public-research-egress.schema.json", "packages/contracts/v2/model-configuration.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "model-providers 读取/解析 any token；egress grants/public research human-only；capabilities enabled any token；machine answer/retest 需 current context grant；实际模型调用未授权",
        "persistence": "workspace_meta（v1 model configuration/identity）、capability_settings、machine_tasks、public_research_runs；resolver 对 fresh DB fail-closed 且零写；不持久化真实调用/价格/额度。",
        "runs": ["E1", "E2"], "tests": ["crates/archeaxis-api/tests/model_provider_api.rs", "crates/archeaxis-api/tests/model_configuration_api.rs", "crates/archeaxis-api/tests/configuration_plans_api.rs", "crates/archeaxis-api/tests/context_grant_api.rs", "crates/archeaxis-api/tests/public_research_egress.rs", "crates/archeaxis-api/tests/contract_constant_fields.rs"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0150#1": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E2 GET /model-providers 返回 providers/models；resolve 返回只读计划（NOT_WIRED、real_calls 0）；不是真实 provider 调用。"),
            "CAP-0150#2": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E2 以 lane=fast 与 lane=deep 调 resolve（answer/embedding/speech）；规划层验证，不表示模型已执行。"),
            "CAP-0150#3": ("NOT_IMPLEMENTED", "NONE", "本地 8GB 按需排队无后端调度/队列实现；未实现。"),
            "CAP-0150#4": ("NOT_IMPLEMENTED", "NONE", "预算/额度/未知态无真实计费/额度 API；resolver 明确 authorization NOT_GRANTED，但这不是额度治理实现。"),
            "CAP-0150#5": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 验证 version-bound context grant 与撤销后 403；E2 验证 purpose 解析；用途范围权限未覆盖全部模型/工具。"),
            "CAP-0150#6": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "public research egress grant/revoke + 固定 destination=public_research 路由存在；本轮 e2e 未运行外发。"),
            "CAP-0150#7": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "model configuration 仅报告 credential_bound 布尔/不返回 key；凭据引用无独立安全存储 API；本轮未跑配置写。"),
            "CAP-0150#8": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E1 拒绝撤销/缺失 grant 的答案请求；E2 capability 状态/解析路由存在；调用资格未覆盖全部模型/工具。"),
            "CAP-0150#9": ("PARTIAL_CORE_FLOW_VERIFIED", "FAMILY_AGGREGATE", "E2 在 model-provider resolve 503 的未初始化状态下仍可普通文档保存/阅读；E1 离线保存；无额度系统本身。"),
            "CAP-0150#10": ("NOT_IMPLEMENTED", "NONE", "参数训练实验资源与回滚未实现（F13）。"),
        },
    },
    "CAP-0160": {
        "title": "可视化与空间学习表征",
        "domain": "12 视觉表达 / 14 空间记忆与沉浸",
        "routes": ["POST /api/v1/imports", "POST /api/v1/documents", "PUT /api/v1/documents/:document_id/draft", "GET /api/v1/documents/:document_id/export", "GET /api/v1/documents/:document_id/relations", "GET /api/v1/documents/:document_id/collection", "GET /api/v1/workspace/layout", "POST /api/v1/courses/openmaic/outlines/generate-interactive", "POST /api/v1/courses/openmaic/scenes"],
        "commands": ["document_create", "document_draft", "document_export", "document_graph", "collection_query", "layout_read", "course_openmaic_interactive_outline_generate", "course_openmaic_scene_create"],
        "workers": ["canvas.structure", "course.openmaic.outline-model", "services/learning-providers/openmaic/*"], "tables": ["documents", "document_versions", "canvas_projections", "canvas_projection_nodes", "canvas_projection_edges", "general_courses", "workspace_meta"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:297", "crates/archeaxis-api/src/runtime/mod.rs:608", "crates/archeaxis-api/src/runtime/mod.rs:615", "crates/archeaxis-api/src/lib.rs:158"],
        "request": "画布由 canvas 源 + 固定版本文档 + export?format=canvas 承载；关系图/分步/对照可由 document relations/collection 承载；空间/3D/XR/动画无后端面。",
        "response": "document export（canvas + manifest/损失/保留未知字段）；relations/collection 版本化投影；OpenMAIC interactive 候选；空间投影无。",
        "schemaRefs": ["packages/contracts/v1/core-document.schema.json", "packages/contracts/v1/courseware-artifact.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "文档写入 human-only；export/relations/collection/layout any token；空间/3D 不适用",
        "persistence": "documents/document_versions/canvas_projections/nodes/edges/general_courses/workspace_meta；布局不写知识真值；无空间/设备表。",
        "runs": ["E1"], "tests": ["crates/archeaxis-api/tests/document_canvas_export.rs", "crates/archeaxis-api/tests/collection_state_api.rs", "crates/archeaxis-api/tests/expression_state_api.rs", "crates/archeaxis-api/tests/layout_preferences_api.rs"],
        "leafScope": "FAMILY_AGGREGATE",
        "leaves": {
            "CAP-0160#1": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "可视化无独立后端面；仅文档导出/canvas/interactive 候选路由；不等同可视化产品能力。"),
            "CAP-0160#2": ("REAL_CORE_FLOW_VERIFIED", "LEAF", "E1 designer 的 canvas source→文档 V1/V2→canvas 导出往返，保留未知字段、拒绝 stale。"),
            "CAP-0160#3": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "关系图/分步/对照无独立图布局 API；由 document relations/collection 承载；本轮未做图/对照 e2e。"),
            "CAP-0160#4": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "教学表达由 courses render/OpenMAIC 候选承载；本轮未跑课程渲染/真实模型。"),
            "CAP-0160#5": ("NOT_IMPLEMENTED", "NONE", "记忆地图未实现（CAP-0080 空间族未实现）。"),
            "CAP-0160#6": ("NOT_IMPLEMENTED", "NONE", "空间投影未实现（CAP-0080 空间族未实现）。"),
            "CAP-0160#7": ("ROUTE_REGISTERED_BACKEND_UNVERIFIED", "FAMILY_AGGREGATE", "workspace layout/ui-state 与知识/文档版本分表分路由，布局不是知识真值；本轮未专门验证该分离语义。"),
            "CAP-0160#8": ("NOT_IMPLEMENTED", "NONE", "可信本地呈现（外部内容静态受限呈现）未实现（F19）。"),
            "CAP-0160#9": ("NOT_IMPLEMENTED", "NONE", "离线文本降级未实现；不得称已支持。"),
        },
    },
}

# ---------------------------------------------------------------------------
# Compatibility direction helpers (185 entries: 37 platforms x 5 directions).
# ---------------------------------------------------------------------------

COMPAT_DIRECTIONS = ["import", "export", "external_aaos_external", "aaos_external_aaos", "incremental_sync"]
COMPAT_LABELS = {
    "import": "导入",
    "export": "导出",
    "external_aaos_external": "带进星环修改，再送回原软件",
    "aaos_external_aaos": "带到其他软件修改，再送回星环",
    "incremental_sync": "只同步变化的部分",
}
COMPAT_ROUTES = {
    "import": ["POST /api/v1/imports", "POST /api/v1/jobs", "POST /api/v1/jobs/:job_id/executions", "GET /api/v1/jobs/:job_id", "GET /api/v1/sources/:source_id/jobs/:job_id/transform", "POST /api/v1/knowledge-items/from-transform", "GET /api/v1/sources/:source_id/original"],
    "export": ["GET /api/v1/documents/:document_id", "GET /api/v1/documents/:document_id/export", "GET /api/v1/documents/:document_id/package"],
    "external_aaos_external": ["POST /api/v1/imports", "POST /api/v1/jobs", "POST /api/v1/jobs/:job_id/executions", "GET /api/v1/sources/:source_id/jobs/:job_id/transform", "PUT /api/v1/documents/:document_id/draft", "GET /api/v1/documents/:document_id/export"],
    "aaos_external_aaos": ["GET /api/v1/documents/:document_id/export", "POST /api/v1/imports", "POST /api/v1/jobs", "POST /api/v1/jobs/:job_id/executions", "GET /api/v1/sources/:source_id/jobs/:job_id/transform"],
    "incremental_sync": ["GET/POST /api/v1/ingest-batches", "POST /api/v1/ingest-batches/:batch_id/imports", "PUT /api/v1/ingest-batches/:batch_id/members/:ordinal/relations", "PUT /api/v1/ingest-batches/:batch_id/documents/:document_id/vault-relations", "GET /api/v1/documents/:document_id/export"],
}
COMPAT_REQUEST = {
    "import": "平台导出原件→Core 导入（每平台适配器/CLI + 通用 imports/jobs）；原件字节、格式/版本与来源写入 source origin；无外部写回。",
    "export": "选择固定 Document version/对象→平台格式文件（+manifest/loss）；导出产物只从已保存版本投影，不改写原件。",
    "external_aaos_external": "平台原件 → AAOS 固定 version 文档修改 → 导出/外部软件读回/改动 → 回读对照；需基线与差异/冲突回执。",
    "aaos_external_aaos": "AAOS 导出 → 外部工具修改 → 新原件回导为独立 source/version；旧版本保留，映射/冲突显式记录。",
    "incremental_sync": "基线 cursor + 成员清单 + 变化/重命名/删除/tombstone + 冲突解决；当前只有 Obsidian 有真实增量执行，其余方向 NOT_EXECUTED。",
}
COMPAT_RESPONSE = {
    "import": "202 接收≠转换；job 结果+loss_report+transform；文档以 source revision 固定；错误可区分。",
    "export": "导出文件+manifest（成员/哈希/损失/未解决引用）；往返差异应显式报告。",
    "external_aaos_external": "回读对照/冲突/损失回执；外部软件未启动或仅离线读取时必须注明。",
    "aaos_external_aaos": "返回文件成为新 source revision/新文档版本；旧版与原件保持可读。",
    "incremental_sync": "cursor、变更集合、冲突回执；workerless/无 job 路由时不得假成功。",
}
COMPAT_ACTOR = {
    "import": "导入/job/读取 any token；文档写入 human-only；不得绕过 launch token/Origin 拒绝。",
    "export": "导出/读取 any token（按既有文档/作业路由 guard）；无外部网络调用。",
    "external_aaos_external": "导入 any token；文档写入 human-only；外部程序执行不在 Core 内。",
    "aaos_external_aaos": "导出/读取 any token；回导写入 human-only；外部改动需独立原件。",
    "incremental_sync": "批量/导入 any token；vault relations human-only；无自动后台同步守护。",
}

PLATFORM_SECTION_DOC = HTTP_CONTRACT_REL


def compat_observation(platform_key: str, direction: str, matrix: dict) -> str:
    """Return a bounded historical observation id for documentation only."""
    platform = matrix["platforms_by_key"][platform_key]
    results = platform.get("direction_results") or {}
    evidence = (results.get(direction) or {}).get("evidence") or []
    for item in evidence:
        if isinstance(item, dict) and item.get("observation_id"):
            return str(item["observation_id"])
    return ""


# ---------------------------------------------------------------------------
# NEW-xx supplements: only those with a concrete existing backend surface get a
# code-registered/e2e surface; the rest are NOT_IMPLEMENTED, never callable.
# ---------------------------------------------------------------------------

NEW_OVERRIDES = {
    "NEW-01": {"status": "NOT_IMPLEMENTED", "note": "“我的视图”无独立保存/查询视图的后端实体或路由（collection 的 view_id 查询不等于已保存视图管理）；仅调研补充。"},
    "NEW-02": {"status": "NOT_IMPLEMENTED", "note": "合并重复项无后端合并路由/损失报告实现；导入只按字节/源身份去重，不等于合并重复知识。"},
    "NEW-03": {
        "status": "REAL_CORE_FLOW_VERIFIED", "scope": "LEAF",
        "routes": ["POST /api/v1/sources/:source_id/anchors", "GET /api/v1/sources/:source_id/anchors/:anchor_id/resolve", "GET /api/v1/evidence/anchors"],
        "commands": ["anchor_create", "anchor_resolve", "anchors_list"],
        "workers": [], "tables": ["anchors", "sources", "source_origins"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:324", "crates/archeaxis-api/src/lib.rs:328"],
        "request": "按 source revision + 位置 + checksum 创建/解析锚点；格式/时间/结构定位按既有 locator 合同。",
        "response": "anchor resolve 返回 CURRENT/STALE/UNSUPPORTED/MISSING，并保留 source/attempt 身份；round-trip 位置可按 revision 失效。",
        "schemaRefs": ["packages/contracts/v1/anchor-coordinate.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "any token；定位校验失败 400/422，未知锚点/源 404；不伪造定位。",
        "persistence": "anchors/sources/source_origins；定位与 checksum 版本绑定，不重写旧 revision。",
        "runs": ["E1", "E2"],
        "tests": ["crates/archeaxis-api/tests/anchor_resolution_api.rs", "crates/archeaxis-api/tests/evidence_anchors_api.rs", "crates/archeaxis-api/tests/structure_anchor_api.rs"],
        "note": "批注重定位：E1/E2 验证锚点创建/解析 CURRENT 与位置校验（E2 格式位置与时间定位）；跨格式非文本重定位未全覆盖。",
    },
    "NEW-04": {
        "status": "ROUTE_REGISTERED_BACKEND_UNVERIFIED", "scope": "FAMILY_AGGREGATE",
        "routes": ["POST /api/v1/material/questions", "POST /api/v1/material/questions/submissions", "POST /api/v1/material/context", "POST /api/v1/material/questions/cancel", "POST /api/v1/material/questions/status"],
        "commands": ["material_question", "material_question_submit", "material_context_prepare", "material_question_cancel", "material_question_status"],
        "workers": [], "tables": ["documents", "workspace_meta"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:443", "crates/archeaxis-api/src/runtime/mod.rs:451"],
        "request": "material questions 绑定固定 Document snapshot/选区；context 以 material 授权准备；不自动调用模型。",
        "response": "问题/提交/状态/取消回执；未授权/未固定材料拒绝；E1/E2 未调用这些路由。",
        "schemaRefs": ["packages/contracts/v2/material-question.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "handler guard（human/角色按路由）；模型调用需另授权。",
        "persistence": "documents（材料快照）/workspace_meta；问题为交互上下文，不自动成为知识。",
        "runs": [], "tests": ["crates/archeaxis-api/tests/material_question_api.rs"],
        "note": "辅助阅读有 material question 路由与单测；本轮 e2e 未运行，且不等同完整阅读辅导/跨格式连续恢复。",
    },
    "NEW-05": {"status": "NOT_IMPLEMENTED", "note": "迁移挑战/迁移演练无独立后端路由；legacy migration 暂停，不由 archive/backup 替代。"},
    "NEW-06": {
        "status": "ROUTE_REGISTERED_BACKEND_UNVERIFIED", "scope": "FAMILY_AGGREGATE",
        "routes": ["GET /api/v1/learning/items", "GET /api/v1/learning/items/:item_key/state", "POST /api/v1/learning/reviews", "GET /api/v1/learning/events/:item_key"],
        "commands": ["learning_items", "learning_state", "learning_review", "learning_history"],
        "workers": ["services/python-workers/learning/worker_schedule.py"], "tables": ["learning_events", "learning_events"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:393", "crates/archeaxis-api/src/lib.rs:362"],
        "request": "复习负荷来自 due queue/state 读取；无独立负荷模型或容量规划 body。",
        "response": "items 队列/state（next_review、schedule_authority）；E1 验证 FSRS 调度与 state，但没有负载曲线/上限。",
        "schemaRefs": ["packages/contracts/v1/learning-feedback.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "items/state 读取 any token；reviews human-only。",
        "persistence": "learning_events/learning_event_keys/learning_assessments；无复习负荷规划表。",
        "runs": [], "tests": ["crates/archeaxis-api/tests/learning_schedule_api.rs", "crates/archeaxis-api/tests/learning_state_api.rs"],
        "note": "复习负荷：只有既有学习队列/FSRS 调度；无负荷计算/上限产品能力；本轮未做专门负荷断言。",
    },
    "NEW-07": {"status": "NOT_IMPLEMENTED", "note": "文献筛选/排序/去重工作流无独立后端面；只有公共研究检索与 mat erialize 路由，不是文献筛选产品能力。"},
    "NEW-08": {"status": "NOT_IMPLEMENTED", "note": "更正与撤稿无后端登记/传播模型；知识 supersede 是本地修订，不等同文献更正/撤稿。"},
    "NEW-09": {
        "status": "ROUTE_REGISTERED_BACKEND_UNVERIFIED", "scope": "FAMILY_AGGREGATE",
        "routes": ["POST /api/v1/research/experiments", "POST /api/v1/research/experiments/run", "POST /api/v1/research/experiments/read", "POST /api/v1/research/experiments/list"],
        "commands": [],
        "workers": [], "tables": ["research_experiment* (lazy)"],
        "sourceRefs": ["crates/archeaxis-api/src/research_experiment.rs:30", "crates/archeaxis-domain/src/experiment.rs:1"],
        "request": "严格 archeaxis.experiment/v1（量/单位/初始条件/scope/算法 pendulum.rk4 v1）；无任意脚本/WASM/外部求解器。",
        "response": "definition_sha256、result version、output_sha256/trajectory_sha256、重算 verification；仅合成教学切片。",
        "schemaRefs": ["packages/contracts/v1/reproducible-experiment.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "human-only；machine 403；stale scope/错误 hash 409/422，不写成功。",
        "persistence": "research_experiment* 懒建表（append-only 1..64），未列入 JSONL archive；在线备份覆盖。",
        "runs": [], "tests": ["crates/archeaxis-api/tests/reproducible_experiment_api.rs", "crates/archeaxis-domain/tests/reproducible_experiment.rs"],
        "note": "复现实验：有可复算的固定 pendulum 切片与单测；本轮 e2e 未调用；不是通用科研实验/仿真平台。",
    },
    "NEW-10": {"status": "NOT_IMPLEMENTED", "note": "检索诊断无独立后端分析/投影路由；search 返回命中与计数，不提供诊断。"},
    "NEW-11": {
        "status": "ROUTE_REGISTERED_BACKEND_UNVERIFIED", "scope": "FAMILY_AGGREGATE",
        "routes": ["GET /api/v1/machine/benchmark-cases", "GET /api/v1/machine/benchmark-cases/:case_id", "GET /api/v1/machine/benchmark-trials", "GET /api/v1/machine/benchmark-trials/:trial_id"],
        "commands": ["benchmark_cases_list", "benchmark_case_get", "benchmark_trials_list", "benchmark_trial_get"],
        "workers": [], "tables": ["machine_tasks", "benchmark* (B04 懒建/专用存储)"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:507", "crates/archeaxis-api/src/runtime/mod.rs:515"],
        "request": "B04 blind benchmark 只读 cases/trials 路由；人工结果写不在生产 surface（manual receipts 需 manual_receipts=true，shipped binary=false）。",
        "response": "cases/trials 读回与游标；无自动评分/样本生成；人工/盲评需在受控外部流程。",
        "schemaRefs": ["packages/contracts/v1/benchmark.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "按既有 handler guard；manual receipts 不挂生产；不可冒结果写回。",
        "persistence": "benchmark 相关表/存储与 machine_tasks；无新写入授权。",
        "runs": [], "tests": ["crates/archeaxis-api/tests/blind_benchmark_api.rs", "crates/archeaxis-api/tests/benchmark_backup_restore.rs"],
        "note": "盲评与样本：B04 只读 benchmark 路由存在，人工写回不在生产 surface；本轮未跑。",
    },
    "NEW-12": {
        "status": "ROUTE_REGISTERED_BACKEND_UNVERIFIED", "scope": "FAMILY_AGGREGATE",
        "routes": ["POST /api/v1/research/public/egress-grants", "POST /api/v1/research/public/egress-grants/revoke", "POST /api/v1/machine/answers", "POST /api/v1/machine/retests"],
        "commands": ["public_research_egress_grant", "public_research_egress_revoke", "machine_answer", "machine_retest"],
        "workers": ["research.public", "machine.answer"], "tables": ["public_research_runs", "machine_tasks", "workspace_meta"],
        "sourceRefs": ["crates/archeaxis-api/src/runtime/mod.rs:368", "crates/archeaxis-api/src/runtime/mod.rs:442"],
        "request": "一次 egress grant（绑定 query/families/limit/purpose/destination/ttl）或 context grant（绑定知识/用途/答案/重测）。",
        "response": "grant 消耗/撤销/过期拒绝与单调撤销；E1 验证 context grant 撤销后 403，公共研究 egress grant 本轮未跑。",
        "schemaRefs": ["packages/contracts/v1/public-research-egress.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "egress grants human-only；answers/retests 需 current grant；未授权 403。",
        "persistence": "public_research_runs/machine_tasks/workspace_meta；grant 状态不可复活。",
        "runs": [], "tests": ["crates/archeaxis-api/tests/public_research_egress.rs", "crates/archeaxis-api/tests/context_grant_api.rs"],
        "note": "单次工具许可：已有一次性 context/egress grant 机制但不是通用工具权限系统；公共研究 grant 未在 e2e 跑；不能称已集成 MCP/工具。",
    },
    "NEW-13": {"status": "NOT_IMPLEMENTED", "note": "过期审阅/审阅时效无后端实体、TTL 或通知路由；未实现。"},
    "NEW-14": {
        "status": "PARTIAL_CORE_FLOW_VERIFIED", "scope": "FAMILY_AGGREGATE",
        "routes": ["GET /api/v1/workspace/backups", "POST /api/v1/workspace/backups", "POST /api/v2/workspace/restore/preview"],
        "commands": ["workspace_backups", "workspace_backup"],
        "workers": [], "tables": ["workspace_meta", "（备份覆盖全部 37 表 + CAS）"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:311", "crates/archeaxis-api/src/lib.rs:315", "crates/archeaxis-api/src/workspace_backup.rs:168"],
        "request": "创建产品自有备份→重启→读 backups→restore preview→独立库维护恢复；无“演练计划/定时演练/结果报告”实体。",
        "response": "E3 实证 backup 201、list 200、preview 200、独立库 restore exit 0 + 读回；没有演练调度/通过率报告。",
        "schemaRefs": ["packages/contracts/v2/workspace-restore.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "create human-only；list/preview any token；独立库维护恢复需 owner/运维授权。",
        "persistence": "SQLite Online Backup API；pre-restore 副本；workspace_meta restore epoch。",
        "runs": ["E3"], "tests": ["crates/archeaxis-api/tests/workspace_backup_publish.rs", "crates/archeaxis-api/tests/maintenance_cli.rs"],
        "note": "恢复演练：E3 有一次真实备份/恢复演练等价证据；无演练调度/报告/历史基线；不等同正式灾备能力验收。",
    },
    "NEW-15": {"status": "NOT_IMPLEMENTED", "note": "交接前脱敏无后端裁剪/脱敏/审阅路由；handoff preview/snapshot 不是脱敏实现。"},
    "NEW-16": {"status": "NOT_IMPLEMENTED", "note": "音画对读/同步对齐无后端实现；无音视频对齐表/路由。"},
    "NEW-17": {
        "status": "PARTIAL_CORE_FLOW_VERIFIED", "scope": "FAMILY_AGGREGATE",
        "routes": ["POST /api/v1/ai/context-packets", "POST /api/v1/machine/answers", "POST /api/v1/machine/retests", "POST /api/v1/research/public/egress-grants"],
        "commands": ["ai_asset_packet", "machine_answer", "machine_retest", "public_research_egress_grant"],
        "workers": ["machine.answer", "research.public"], "tables": ["machine_tasks", "workspace_meta", "public_research_runs"],
        "sourceRefs": ["crates/archeaxis-api/src/lib.rs:244", "crates/archeaxis-api/src/runtime/mod.rs:368"],
        "request": "再利用要求版本/对象/用途/期限绑定；context grant 绑定知识+answer/retest；egress grant 绑定 query plan+destination+TTL。",
        "response": "E1 验证 context grant 撤销/版本绑定后 403、审计不变；公共研究 egress 未跑；无通用“再利用条件”编目路由。",
        "schemaRefs": ["packages/contracts/v1/public-research-egress.schema.json", HTTP_CONTRACT_ANCHOR],
        "actor": "资源所有者/人类授予；缺少/撤销即 403；不得自动续期。",
        "persistence": "workspace_meta/machine_tasks/public_research_runs；grant 有界、可撤销、不可复活。",
        "runs": ["E1"], "tests": ["crates/archeaxis-api/tests/context_grant_api.rs", "crates/archeaxis-api/tests/public_research_egress.rs"],
        "note": "再利用条件：E1 实证受控 context grant 生命周期；不是跨全部资产的通用授权条件编目。",
    },
    "NEW-18": {"status": "NOT_IMPLEMENTED", "note": "无障碍课件无后端无障碍投影/校验路由；未实现。"},
    "NEW-19": {"status": "NOT_IMPLEMENTED", "note": "时空对比无后端时空对齐/对比路由；未实现。"},
    "NEW-20": {"status": "NOT_IMPLEMENTED", "note": "用量与预算无后端计费/用量/额度表或路由；model provider registry 不含价格/额度；不得显示预算成功。"},
}


# ---------------------------------------------------------------------------
# F01-F26 backend inputs transcribed from
# handoff/aaos-frontend-20261227:docs/current/AAOS-FUTURE-EXTENSION-SLOTS.json
# (read-only reference; not available in the backend branch tree) and the
# current backend source.  Everything here is PLANNED_NOT_INTEGRATED.
# ---------------------------------------------------------------------------

FUTURE_ITEMS = [
    {"id": "F01", "slot": "research.sourceProvider", "kind": "Provider/Adapter（拟）", "priority": "P1–P2",
     "focus": ["DESTINATION_NOT_ALLOWED", "SOURCE_NOT_LICENSED", "RATE_LIMITED", "FULLTEXT_UNAVAILABLE", "STALE_CITATION"],
     "actions": ["search-source", "resolve-metadata", "check-fulltext"],
     "candidates": "Elicit / OpenAlex / Semantic Scholar / Scite",
     "permission": "联网检索与来源访问按用途/目的地授权；未授权不发请求；摘要与全文资格分开；授权范围含对象/用途/目的地/期限。",
     "failure": "断网/付费墙/限流/来源不合法：保留已缓存来源与原文链接，明确显示未取得及原因，不伪造结果；无静默成功、无假数据占位。",
     "acceptance": "版本锁检索、匹配 DOI、全文资格/摘要/不可访问分开，旧引用可回落；未授权不外发。"},
    {"id": "F02", "slot": "research.methodRecord", "kind": "Worker/Adapter（拟）", "priority": "P2",
     "focus": ["UNSUPPORTED_UNIT", "ALGORITHM_VERSION_MISSING", "ARTIFACT_HASH_MISMATCH"],
     "actions": ["record-method", "attach-or-run-experiment", "record-rubric"],
     "candidates": "RSpace / eLabFTW / OSF / RO-Crate",
     "permission": "本地记录；调用专业宿主/外部执行需单独授权与隔离；授权范围含对象/用途/目的地/期限。",
     "failure": "无引擎时仅登记计划与外部交接；不可复算时明确标注，不冒结果；无静默成功、无假数据占位。",
     "acceptance": "两次同题实验固定参数、单位、版本、原始数据、人工 rubric、复现实验结果。"},
    {"id": "F03", "slot": "research.citationBridge", "kind": "Adapter（拟）", "priority": "P1–P2",
     "focus": ["SOURCE_VERSION_MISMATCH", "ATTACHMENT_MISSING", "WRITE_TO_EXTERNAL_LIBRARY_FORBIDDEN"],
     "actions": ["read-citation", "open-fixed-pdf", "propose-return"],
     "candidates": "Zotero / PaperQA2 / Semantic Scholar",
     "permission": "读取本地 Zotero 数据需用户授权；默认不写回真实库；授权范围含对象/用途/目的地/期限。",
     "failure": "无 Zotero 时保留本地书目与 PDF；缺全文显示缺失，不用摘要冒充全文；无静默成功、无假数据占位。",
     "acceptance": "固定引用双向回读、来源断裂、旧 PDF 注释与新版本不串。"},
    {"id": "F04", "slot": "research.agentTask", "kind": "Worker/Tool（拟）", "priority": "P3",
     "focus": ["MODEL_NOT_AUTHORIZED", "BUDGET_EXCEEDED", "TASK_CANCELLED", "LATE_RESULT_REJECTED"],
     "actions": ["plan-agent-task", "run-agent-task", "cancel-task"],
     "candidates": "Asta / Intern-S2 / Elicit Research Agent",
     "permission": "模型调用与外部执行需逐用途授权；预算/范围明确；撤权迟回拒绝；授权范围含对象/用途/目的地/期限。",
     "failure": "无授权/无模型/超预算：不发起，保留计划与失败原因；不显示成功；无静默成功、无假数据占位。",
     "acceptance": "受控公开问题，逐来源任务记录、等待、真实回执/失败/停止；不冒已接。"},
    {"id": "F05", "slot": "research.benchmarkSuite", "kind": "Worker/Tool（拟）", "priority": "P2",
     "focus": ["BENCHMARK_NOT_FROZEN", "MODEL_NOT_AUTHORIZED", "TEST_ISOLATION_BROKEN"],
     "actions": ["freeze-benchmark", "run-evaluation", "read-report"],
     "candidates": "AstaBench / OpenScholar",
     "permission": "基准/模型/样本与预算按用途授权；测试隔离；未授权不发起；授权范围含对象/用途/目的地/期限。",
     "failure": "未冻结基准/隔离失败/无授权：拒绝执行并保留原因，不冒评测结果；无静默成功、无假数据占位。",
     "acceptance": "冻结基准与数据隔离；真实任务记录；同输入可复算；不混同已有 B04 只读 benchmark 路由。"},
    {"id": "F06", "slot": "research.reviewProtocol", "kind": "Plugin/Worker（拟）", "priority": "P2",
     "focus": ["PROTOCOL_NOT_FROZEN", "SECOND_REVIEW_MISSING", "EVIDENCE_SNAPSHOT_MISSING"],
     "actions": ["freeze-review-protocol", "request-second-review", "record-human-acceptance"],
     "candidates": "人工研究验收流程 / 多审阅人协议（待选型）",
     "permission": "真人审阅与最终接受只能由人；协议需冻结；外部审阅需单独授权；授权范围含对象/用途/期限。",
     "failure": "缺第二审阅/证据快照/协议冻结：不产生已验收结论，保留未决；无静默成功、无假数据占位。",
     "acceptance": "协议冻结、独立第二审阅、证据快照与真人接受；不得由模型或 Reviewer=agent 代签。"},
    {"id": "F07", "slot": "graph.relationInspector", "kind": "Worker/Adapter（拟）", "priority": "P2",
     "focus": ["UNSUPPORTED_RELATION", "ALIAS_AMBIGUOUS", "SOURCE_REVOKED", "STALE_GRAPH_VERSION"],
     "actions": ["inspect-relation", "disambiguate-alias", "propose-relation"],
     "candidates": "GraphRAG / LightRAG / PageIndex（候选）",
     "permission": "关系推断只作候选；来源/版本/用途授权；不得自动改写知识真值；范围含对象/用途/期限。",
     "failure": "歧义/来源撤销/图版本过期：不产出确定关系，保留不确定；无静默成功、无假数据占位。",
     "acceptance": "多跳关系、别名消歧、关系来源与版本固定；推断关系与人工/导入来源分列。"},
    {"id": "F08", "slot": "graph.incrementalIndex", "kind": "Worker/Tool（拟）", "priority": "P2",
     "focus": ["INDEX_SCHEMA_MISMATCH", "GRAPH_TOO_LARGE", "RESOURCE_LIMIT_EXCEEDED"],
     "actions": ["plan-incremental-index", "rebuild-index", "read-graph-status"],
     "candidates": "LightRAG / PageIndex（候选可重建索引）",
     "permission": "索引仅为派生可重建数据，不写知识真值；资源预算/隔离授权；范围含对象/用途/资源上限。",
     "failure": "schema 不匹配/超限：停止并保留旧索引，不破坏既有读取；无静默成功、无假数据占位。",
     "acceptance": "增量索引/大图布局在资源上限内；旧索引可读；可重建；失败不污染 Canonical。"},
    {"id": "F09", "slot": "research.simulationAdapter", "kind": "Worker/Tool（拟）", "priority": "P2",
     "focus": ["UNIT_UNSUPPORTED", "ENGINE_UNAVAILABLE", "SANDBOX_DENIED", "OUTPUT_HASH_MISMATCH"],
     "actions": ["freeze-simulation", "run-simulation", "read-result"],
     "candidates": "Manim / 浏览器计算 / Python / WASM（待分别审查隔离）",
     "permission": "执行引擎/计算需隔离与资源配额授权；结果先候选；范围含对象/用途/资源上限/期限。",
     "failure": "引擎缺失/沙箱拒绝/输出哈希不符：拒绝并保留原因，不冒结果；无静默成功、无假数据占位。",
     "acceptance": "参数仿真、单位/算法版本、初始条件与结果记录可复算；各形态独立安全验收。"},
    {"id": "F10", "slot": "library.snapshotReader", "kind": "Renderer/Adapter（拟）", "priority": "P1",
     "focus": ["SNAPSHOT_HASH_MISMATCH", "NETWORK_NOT_AUTHORIZED", "UNSUPPORTED_SNAPSHOT"],
     "actions": ["read-snapshot", "resolve-citation", "store-snapshot"],
     "candidates": "Kiwix / Webrecorder / ReplayWeb.page / SearXNG / Wikidata（仅线索）",
     "permission": "离线检索/网页快照读取需来源许可；联网抓取必须逐目的地授权；Wikidata 仅线索；范围含对象/目的地/期限。",
     "failure": "快照哈希不符/不支持/未授权联网：只读既有来源并说明缺失，不伪造；无静默成功、无假数据占位。",
     "acceptance": "离线检索与网页快照可回查、哈希固定；网络未授权不外发；未核原文不冒独立依据。"},
    {"id": "F11", "slot": "ai.memoryAdapter", "kind": "Adapter/Worker（拟）", "priority": "P0–P1",
     "focus": ["ADOPTION_REQUIRES_REVIEW", "MODEL_NOT_AUTHORIZED", "SCOPE_MISMATCH"],
     "actions": ["propose-experience", "extract-rules", "review-rule-candidate"],
     "candidates": "外部模型/软件经验归纳适配（待选型与许可核验）",
     "permission": "外部模型/软件调用需按用途/目的地授权；经验/规则只作候选，须人工审阅采用；范围含对象/用途/期限。",
     "failure": "未授权/越界：不调用、不落候选；保留来源与失败原因；无静默成功、无假数据占位。",
     "acceptance": "外部经验/规则/技能提炼为候选，跨会话/客户端范围明确；审查采用与真实使用分开。"},
    {"id": "F12", "slot": "ai.scopeConflictInspector", "kind": "Tool/Adapter（拟）", "priority": "P0–P1",
     "focus": ["GRANT_EXPIRED_OR_REVOKED", "SCOPE_CONFLICT", "PURPOSE_MISMATCH"],
     "actions": ["inspect-scope", "detect-conflict", "record-adoption-impact"],
     "candidates": "现有 context grant / 知识版本与采用链（扩展）",
     "permission": "只读检查授权/范围/用途与版本冲突；不得扩权；授权需 current；范围含对象/用途/期限。",
     "failure": "grant 过期/撤销/用途不符：拒绝读到越界内容，显示冲突；无静默成功、无假数据占位。",
     "acceptance": "跨项目范围、冲突/变化/失效线索与授权后真实采用影响可读回；撤权迟回拒绝。"},
    {"id": "F13", "slot": "settings.trainingExperiment", "kind": "Worker/Plugin（拟）", "priority": "P4",
     "focus": ["TRAINING_NOT_CONSENTED", "BASE_MODEL_UNPINNED", "RESOURCE_BUDGET_EXCEEDED"],
     "actions": ["declare-training-experiment", "run-training-experiment", "rollback-experiment"],
     "candidates": "本地参数训练实验（候选；需显式同意与资源预算）",
     "permission": "训练需显式同意、资源预算与回滚；默认关闭；模型/数据/用途授权；范围含对象/用途/资源/期限。",
     "failure": "未同意/基座模型未固定/超预算：不发起训练，保留计划；无静默成功、无假数据占位。",
     "acceptance": "可选参数训练实验有同意、资源、回滚与结果记录；当前无训练端点/表/runner。"},
    {"id": "F14", "slot": "settings.providerBudget", "kind": "Provider/Adapter（拟）", "priority": "P0–P1",
     "focus": ["PROVIDER_UNAVAILABLE", "MODEL_IDENTITY_MISMATCH", "QUOTA_EXCEEDED", "CREDENTIAL_UNREADABLE"],
     "actions": ["inspect-provider", "inspect-budget", "resolve-call-qualification"],
     "candidates": "更多 Provider / FAST-DEEP / 本地 8GB 排队 / 预算与额度（按项取证）",
     "permission": "调用资格按 provider/model/用途/预算/凭据状态；无额度不阻塞普通保存；范围含对象/用途/目的地/期限。",
     "failure": "provider 不可用/身份不符/超额度/凭据不可读：不调用并显示原因；无静默成功、无假数据占位。",
     "acceptance": "更多 provider、FAST/DEEP、8GB 排队、真实预算/额度与调用资格逐项取证；当前只有只读 registry/plan resolve。"},
    {"id": "F15", "slot": "settings.egressPolicy", "kind": "Core policy/Plugin（拟）", "priority": "P0",
     "focus": ["EGRESS_NOT_AUTHORIZED", "DESTINATION_NOT_ALLOWED", "CREDENTIAL_LEAK_RISK", "POLICY_UNREADABLE"],
     "actions": ["read-egress-policy", "propose-destination-grant", "revoke-grant"],
     "candidates": "现有 public research egress grant + 凭据引用（扩展为全局策略）",
     "permission": "全局联网/外发/日志/出境策略；当前 egress grant 仅固定 public_research 目的地；凭据不返回明文；范围含用途/目的地/期限。",
     "failure": "策略不可读/目的地不允许/凭据风险：fail closed，不发起外发；无静默成功、无假数据占位。",
     "acceptance": "全局策略、数据出境/目的地、受控凭据引用与撤销可读回；当前只有公共研究目的地的 grant/revoke。"},
    {"id": "F16", "slot": "exchange.syncAdapter", "kind": "Adapter/Protocol（拟）", "priority": "P1",
     "focus": ["SYNC_PROTOCOL_MISMATCH", "KEY_UNAVAILABLE", "THREE_WAY_CONFLICT", "STALE_READ_POSITION"],
     "actions": ["plan-sync", "resolve-three-way-conflict", "recover-key"],
     "candidates": "跨设备同步/协作/密钥恢复（未来；无当前集成）",
     "permission": "跨端同步/协作/密钥恢复需设备/用户/加密授权；本地备份不等于同步；范围含对象/设备/期限。",
     "failure": "协议不匹配/密钥不可用/三方冲突：保留本地副本与冲突，不覆盖；无静默成功、无假数据占位。",
     "acceptance": "跨设备同步、协作、三方冲突、密钥恢复与移动适配；当前无同步/密钥后端面。"},
    {"id": "F17", "slot": "job.receiptView", "kind": "Worker/Runner（拟）", "priority": "P2",
     "focus": ["PLAN_HASH_MISMATCH", "BUDGET_EXCEEDED", "RUNNER_NOT_QUALIFIED", "LATE_RESULT_REJECTED"],
     "actions": ["plan-limited-job", "run-limited-job", "cancel-limited-job", "read-receipt"],
     "candidates": "受限 Job / Runner（在既有 jobs 上扩展）",
     "permission": "主体/对象/步骤/预算/runner 资格逐项授权；无授权不执行；范围含对象/用途/资源/期限。",
     "failure": "计划哈希不符/超预算/runner 未资格/迟到结果：拒绝且不产生成功回执；无静默成功、无假数据占位。",
     "acceptance": "新增受限 Job 的主体/对象、预算、状态/检查点/回执与受限 runner；当前 jobs 无这些字段。"},
    {"id": "F18", "slot": "settings.extensionRegistry", "kind": "Registry/Plugin（拟）", "priority": "P1",
     "focus": ["DUPLICATE_EXTENSION", "SIGNATURE_INVALID", "HOST_MISMATCH", "SLOT_CONFLICT", "UNKNOWN_SCHEMA"],
     "actions": ["register-extension", "inspect-extension", "disable-extension"],
     "candidates": "现有 B08 read-only typed worker registry（扩展为 F 身份/安装资格）",
     "permission": "独立身份/版本/签名/许可/宿主/槽/对象/动作/权限与实测证据；当前只有只读 worker manifest；范围含对象/用途/期限。",
     "failure": "重复/签名/宿主/版本/未知 schema/冲突槽：拒绝；不启动 worker；无静默成功、无假数据占位。",
     "acceptance": "Worker/Plugin/Skill/Provider/Tool 独立身份、版本与接入资格；当前仅 worker kind 只读；无 HTTP 注册/启停/卸载。"},
    {"id": "F19", "slot": "content.staticRenderer", "kind": "Renderer（拟）", "priority": "P1–P2",
     "focus": ["UNSAFE_ACTIVE_CONTENT", "EXTERNAL_FETCH_BLOCKED", "UNKNOWN_CONTENT_SCHEMA"],
     "actions": ["render-static-content", "review-external-producer"],
     "candidates": "外部内容静态受限呈现（声明式、无脚本；未来）",
     "permission": "仅静态/受限内容；不运行脚本、不抓网页；外部生产者内容需人工审阅；范围含对象/用途。",
     "failure": "活动内容/未知 schema/外链抓取：阻止呈现并说明原因；无静默成功、无假数据占位。",
     "acceptance": "外部内容静态受限呈现、外部生产者与审阅守门；当前 OpenMAIC 候选仍 inert，无外部 HTML 执行。"},
    {"id": "F20", "slot": "settings.apiAdapter", "kind": "API Adapter（拟）", "priority": "P1–P2",
     "focus": ["API_VERSION_MISMATCH", "RATE_LIMITED", "OBJECT_SCOPE_MISMATCH", "UNKNOWN_FIELD_POLICY"],
     "actions": ["register-api-adapter", "invoke-api-adapter", "read-receipt"],
     "candidates": "外部 API 专用适配器（待逐项选择）",
     "permission": "按目的/目的地/对象/版本授权；未授权不发起；未知字段策略显式；范围含对象/用途/目的地/期限。",
     "failure": "版本/限流/对象范围不符/未知字段：拒绝或明确降级，不丢字段；无静默成功、无假数据占位。",
     "acceptance": "API 专用适配登记方向/版本/对象/权限/拒绝/读回；当前只有通用 loopback Core API，不是外部 API 适配。"},
    {"id": "F21", "slot": "settings.cliAdapter", "kind": "CLI Adapter（拟）", "priority": "P2",
     "focus": ["CLI_NOT_ALLOWED", "VERSION_MISMATCH", "EXIT_NONZERO", "ARTIFACT_TAMPERED"],
     "actions": ["declare-cli-adapter", "invoke-cli-adapter", "read-receipt"],
     "candidates": "外部 CLI 专用适配（待逐项选择）",
     "permission": "允许的 CLI/参数/工作目录/对象与版本；沙箱/隔离；未授权不执行；范围含对象/用途/期限。",
     "failure": "CLI 不允许/版本不符/非零退出/产物被改：保留 stderr/退出码，不冒成功；无静默成功、无假数据占位。",
     "acceptance": "CLI 专用适配范围、输入输出/错误/停止回执与产物哈希；当前无 CLI 适配器路由。"},
    {"id": "F22", "slot": "settings.sdkAdapter", "kind": "SDK Adapter（拟）", "priority": "P1–P2",
     "focus": ["SDK_ABI_MISMATCH", "DEPENDENCY_MISSING", "HOST_UNSUPPORTED"],
     "actions": ["declare-sdk-adapter", "invoke-sdk-adapter", "read-receipt"],
     "candidates": "外部 SDK 专用适配（待版本/许可核验）",
     "permission": "SDK 版本/宿主/依赖/许可与调用授权；未授权不加载/不调用；范围含对象/用途/期限。",
     "failure": "ABI/依赖/宿主不匹配：拒绝且隔离，不加载不兼容 SDK；无静默成功、无假数据占位。",
     "acceptance": "SDK 专用适配、版本与宿主匹配资格；当前无 SDK 适配面。"},
    {"id": "F23", "slot": "settings.mcpAdapter", "kind": "MCP Adapter（拟）", "priority": "P2",
     "focus": ["TOOL_DESCRIPTION_NOT_AUTHORITY", "SCHEMA_DRIFT", "GRANT_REVOKED", "INJECTION_SUSPECTED"],
     "actions": ["declare-mcp-adapter", "invoke-mcp-tool", "revoke-grant"],
     "candidates": "MCP 工具适配（未来；无当前 MCP 安装/运行时）",
     "permission": "MCP 工具描述不是授权；用户逐工具/对象/目的授权；外发与注入防护；撤权立即拒绝；范围含对象/用途/目的地/期限。",
     "failure": "schema 漂移/授权撤销/疑似注入：拒绝且保留回执；工具描述不得当权威；无静默成功、无假数据占位。",
     "acceptance": "MCP 实际对象边界、用户授权、外发与失败回执；当前无 MCP 适配器/transport 集成声明。"},
    {"id": "F24", "slot": "exchange.orchestrationHandoff", "kind": "Adapter/Handoff（拟）", "priority": "P3",
     "focus": ["EXTERNAL_HANDOFF_UNAUTHORIZED", "REFERENCE_VERSION_MISMATCH", "RESULT_NOT_ACCEPTED"],
     "actions": ["handoff-external-orchestration", "read-handoff-receipt"],
     "candidates": "WORK-LAB 等外部编排（项目边界外）",
     "permission": "复杂编排在外部；交接需对象/版本/目的地/用途授权；外部结果仅候选，不等于 AAOS 接受；范围含对象/用途/期限。",
     "failure": "未授权交接/版本不符/结果未被接受：保留 handoff 与失败原因，不冒已采用；无静默成功、无假数据占位。",
     "acceptance": "复杂自动编排走独立外部执行/协作路径，交接与回流有版本/授权/回执；AAOS 不建第二编排平台。"},
    {"id": "F25", "slot": "exchange.lossReport", "kind": "Adapter/Contract（拟）", "priority": "P1",
     "focus": ["LOSSY_ROUNDTRIP", "UNKNOWN_FIELD_DROPPED", "MEDIA_HASH_MISMATCH", "THREE_WAY_CONFLICT"],
     "actions": ["compare-roundtrip", "record-loss-report", "resolve-conflict"],
     "candidates": "现有 exchange adapters / loss-receipt（扩展：语义等价/三方/媒体）",
     "permission": "交换只处理已授权对象/版本；不丢未知字段；媒体/外部工具执行另授权；范围含对象/平台/版本/用途。",
     "failure": "有损往返/字段丢失/媒体哈希不符/三方冲突：报告并保留原件，不冒无损成功；无静默成功、无假数据占位。",
     "acceptance": "外部工具双向/增量/三方语义等价、跨平台公式、时间单位、完整媒体交换包；当前仅部分历史方向与两方冲突。"},
    {"id": "F26", "slot": "settings.installLifecycle", "kind": "Registry/Installer（拟）", "priority": "P1–P2",
     "focus": ["LICENSE_UNVERIFIED", "DOWNLOAD_HASH_MISMATCH", "SIGNATURE_INVALID", "ROLLBACK_REQUIRED"],
     "actions": ["verify-license", "download-extension", "install-extension", "rollback-extension"],
     "candidates": "远端服务/许可来源下载/校验/安装/维护/升级（未来）",
     "permission": "安装/升级需显式同意、许可核验、签名/哈希校验、维护窗口与回滚；当前无安装/升级/远程下载端点；范围含对象/来源/期限。",
     "failure": "许可未验/下载哈希不符/签名无效：拒绝安装并保留原因，不替换旧版；无静默成功、无假数据占位。",
     "acceptance": "远端服务连通、许可来源下载、校验、安装、维护与升级；当前无安装生命周期实现。"},
]

# ---------------------------------------------------------------------------
# Builder helpers.
# ---------------------------------------------------------------------------

FUTURE_BY_ID = {item["id"]: item for item in FUTURE_ITEMS}
FUTURE_IDS = [f"F{i:02d}" for i in range(1, 27)]

SURFACE_BY_STATUS = {
    "REAL_CORE_FLOW_VERIFIED": "CURRENT_E2E_VERIFIED",
    "PARTIAL_CORE_FLOW_VERIFIED": "CURRENT_E2E_VERIFIED",
    "ROUTE_REGISTERED_BACKEND_UNVERIFIED": "CODE_REGISTERED",
    "PARTIAL_HISTORICAL": "HISTORICAL_EVIDENCE_ONLY",
    "NOT_EXECUTED": "NOT_PROVEN",
    "FAMILY_DECLARATION_ONLY": "NOT_PROVEN",
    "NOT_IMPLEMENTED": "NOT_PROVEN",
    "DESIGN_REFERENCE_ONLY": "NOT_PROVEN",
    "FUTURE_PLANNED": "NOT_PROVEN",
}

STATUS_ORDER = [
    "REAL_CORE_FLOW_VERIFIED",
    "PARTIAL_CORE_FLOW_VERIFIED",
    "ROUTE_REGISTERED_BACKEND_UNVERIFIED",
    "PARTIAL_HISTORICAL",
    "NOT_EXECUTED",
    "FAMILY_DECLARATION_ONLY",
    "NOT_IMPLEMENTED",
    "DESIGN_REFERENCE_ONLY",
    "FUTURE_PLANNED",
    "PAGE_ROUTE_ONLY",
]
SURFACE_ORDER = ["CURRENT_E2E_VERIFIED", "CODE_REGISTERED", "HISTORICAL_EVIDENCE_ONLY", "NOT_PROVEN"]
EVIDENCE_SCOPE_MEANING = {
    "LEAF": "该条目的核心路径由点名 e2e 直接覆盖（仍为合成夹具，不等于真人/真实模型/安装验收）。",
    "FAMILY_AGGREGATE": "借同族共享后端面的族级证据映射；不是该叶独立验收。",
    "PAGE_LEVEL": "页面职责项；页级接口与页级证据，不是该页每条叶能力独立验收。",
    "PLATFORM_LEVEL": "平台特色/兼容方向；平台级历史或平台级 e2e 证据，不是具体特性独立验收。",
    "DIRECTION_LEVEL": "兼容方向级历史证据；不是叶级或当前候选验收。",
    "NONE": "无后端验收证据；仅声明/设计/未实现。",
    "PLANNED": "F01–F26 规划；无当前执行。",
    "DESIGN_REFERENCE": "仅设计参考，无后端验收。",
}

AUTH_REFS = [
    "crates/archeaxis-api/src/launch.rs:548-603",
    HTTP_CONTRACT_REL + "#2",
    HTTP_CONTRACT_REL + "#5",
]
NO_BACKEND_AUTH = {
    "authentication": "不适用：没有可调用的后端入口；不得发起调用。",
    "actor": "不适用（无后端实现）",
    "rejections": ["不适用（无调用入口；不存在可冒充的既有 HTTP 码）"],
    "refs": [HTTP_CONTRACT_REL + "#5", HTTP_CONTRACT_REL + "#8"],
}
NO_BACKEND_DATA = {
    "request": "无（未实现；不声明 request schema）。",
    "response": "无（未实现；不声明 response schema）。",
    "schemaRefs": [HTTP_CONTRACT_REL + "#8"],
}


def _norm_entry_state(value):
    return value


def _source_bucket(entry):
    return entry.get("source") or "未分类"


def _page_title(page):
    return PAGE_TITLES.get(page, page)


def _backend_obj(surface_status, routes, commands, workers, scripts, tables, source_refs, not_proven):
    return {
        "surfaceStatus": surface_status,
        "httpRoutes": list(routes),
        "coreCommands": list(commands),
        "workers": list(workers),
        "scripts": list(scripts),
        "tables": list(tables),
        "sourceRefs": list(source_refs),
        "notProven": list(not_proven),
    }


def _actual_surface(surface_status, routes, commands, workers, scripts, tables):
    if surface_status == "NOT_PROVEN":
        return "NOT_PROVEN"
    parts = []
    if routes:
        parts.append("HTTP: " + "; ".join(routes))
    if commands:
        parts.append("Core命令: " + ", ".join(commands))
    if workers:
        parts.append("worker/脚本: " + ", ".join(workers))
    if scripts:
        parts.append("scripts: " + ", ".join(scripts))
    if tables:
        parts.append("表: " + ", ".join(tables))
    return " | ".join(parts) if parts else "NOT_PROVEN"


def _auth(actor, rejections=None, refs=None):
    return {
        "authentication": TOKEN_AUTH,
        "actor": actor,
        "rejections": list(rejections) if rejections is not None else list(REJECTION_COMMON),
        "refs": list(refs) if refs is not None else list(AUTH_REFS),
    }


def _data(request, response, schema_refs):
    return {"request": request, "response": response, "schemaRefs": list(schema_refs)}


def _acceptance(runs, tests, caveat):
    return {
        "evidenceRuns": list(runs),
        "tests": list(tests),
        "caveat": caveat,
    }


def _runs_from_note(note, fallback):
    found = [e for e in ("E1", "E2", "E3", "E4") if e in note]
    return found if found else list(fallback)


def _entry(entry, *, business_family, status, evidence_scope, actual_surface, backend,
           data, authorization, persistence, acceptance, notes):
    return {
        "id": entry["id"],
        "label": entry["label"],
        "source": _source_bucket(entry),
        "entryState": _norm_entry_state(entry.get("entryState")),
        "businessFamily": business_family,
        "familyId": entry.get("familyId"),
        "familyDeclaration": entry.get("familyImplementationDeclaration"),
        "originalIndexArea": entry.get("originalIndexArea"),
        "originalIndexStep": entry.get("originalIndexStep"),
        "landingPage": entry.get("landingPage"),
        "landingPageTitle": _page_title(entry.get("landingPage")),
        "status": status,
        "statusMeaning": STATUS_DEFINITIONS[status],
        "evidenceScope": evidence_scope,
        "independentlyAccepted": False,
        "actualBackendSurface": actual_surface,
        "backendSurface": backend,
        "dataContract": data,
        "authorization": authorization,
        "persistence": persistence,
        "acceptance": acceptance,
        "notes": notes,
    }


def _future_slot_block(item):
    return {
        "slot": item["slot"],
        "carrier": "extension slot (PLANNED; no slot registry exists in current Core)",
        "kindPlanned": item["kind"],
        "priority": item["priority"],
        "objectTypesPlanned": item.get("object_types", []),
        "actionSchemasPlanned": [
            {
                "action": action,
                "schemaIdPlanned": f"archeaxis.future-action/{item['id']}/{action}/v1",
                "status": "PROPOSED_NOT_IMPLEMENTED",
            }
            for action in item["actions"]
        ],
        "currentUiActionAllowed": False,
    }


def _future_entry(item, placement_entry):
    return _entry(
        placement_entry,
        business_family=f"未来扩展 / {item['id']}（PLANNED_NOT_INTEGRATED）",
        status="FUTURE_PLANNED",
        evidence_scope="PLANNED",
        actual_surface="NOT_PROVEN",
        backend=_backend_obj("NOT_PROVEN", [], [], [], [], [], ["crates/archeaxis-api/src/extensions.rs:840-915", HTTP_CONTRACT_REL + "#72"],
                             ["F01 规划项没有当前可调用后端面；不得调用或渲染为已接入。"]),
        data=_data(
            "规划项；无当前 request contract。拟入口/动作/对象见 AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.json。",
            "规划项；无当前 response contract；不得声明成功/已安装/已授权。",
            [HTTP_CONTRACT_REL + "#72", "packages/contracts/v1/extension-manifest.schema.json"],
        ),
        authorization={
            "authentication": "未实现：无 F 专用端点；任何调用只会落到不存在的路由（404）。",
            "actor": "不适用（当前无入口）；拟为 human 授权 + 显式 Core grant",
            "rejections": ["当前无 F 端点可拒绝；不得假称已有 HTTP 码；拟拒绝类见 future 合同（PLANNED_NOT_IMPLEMENTED）"],
            "refs": [HTTP_CONTRACT_REL + "#72", "crates/archeaxis-api/src/extensions.rs:892-914"],
        },
        persistence="无（未实现）；不得写 SQLite/CAS 或产生成功回执。",
        acceptance=_acceptance([], [], "F 规划项：无当前验收；测试要求与拒绝合同见 AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT；integrated/installed/enabled/authorized/ui_action_allowed 全为 false。"),
        notes=f"{item['id']}：{item['kind']}；slot={item['slot']}；候选={item['candidates']}；重点拒绝类（拟）={', '.join(item['focus'])}。仅规划，不接入、不安装、不启用、不授权。",
    )


def _family_entry(entry, profile):
    fam = entry["familyId"]
    status, scope, note = profile["leaves"][entry["id"]]
    surface_status = SURFACE_BY_STATUS[status]
    routes = list(profile["routes"])
    commands = list(profile["commands"])
    workers = list(profile["workers"])
    scripts = []
    tables = list(profile["tables"])
    source_refs = list(profile["sourceRefs"])
    not_proven = []

    # Leaves whose status is not backed by the family's shared route surface.
    if status in ("FAMILY_DECLARATION_ONLY", "NOT_IMPLEMENTED", "DESIGN_REFERENCE_ONLY", "FUTURE_PLANNED"):
        routes, commands, workers, scripts, tables = [], [], [], [], []
        surface_refs = [HTTP_CONTRACT_REL + "#8"]
        surface_status = "NOT_PROVEN"
        not_proven = ["该叶没有专属或共享后端面可证明；仅族目录声明或未实现声明。"]
        data = _data(
            "无该叶专属 request；不得推断存在接口/字段。",
            "无该叶专属 response；不得声明执行成功。",
            [HTTP_CONTRACT_REL + "#8"],
        )
        auth = NO_BACKEND_AUTH
        persistence = "无该叶专属持久化证据；不得写 SQLite/CAS。"
        runs, tests = [], []
        actual = "NOT_PROVEN"
    elif status == "PARTIAL_HISTORICAL":
        # Only CAP-0090#8 currently uses this branch (Zotero/PaperQA2 historical).
        platform = "zotero"
        pp = PLATFORMS[platform]
        routes, commands, workers, tables = [], [], [], []
        scripts = list(pp["adapters"])
        surface_refs = [HTTP_CONTRACT_REL, "docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json"]
        surface_status = "HISTORICAL_EVIDENCE_ONLY"
        not_proven = ["仅历史兼容矩阵 PARTIAL；当前候选未复验。"]
        data = _data(COMPAT_REQUEST["import"], COMPAT_RESPONSE["import"], [HTTP_CONTRACT_REL])
        auth = _auth("历史证据；导入/导出 any token，文档写入 human-only")
        persistence = "历史适配器依赖 sources/transforms/documents 等既有表；当前未复验。"
        runs, tests = [], list(pp["tests"])
        actual = _actual_surface(surface_status, [], [], [], scripts, [])
    else:
        surface_status = SURFACE_BY_STATUS[status]
        if status == "ROUTE_REGISTERED_BACKEND_UNVERIFIED":
            not_proven = ["route/handler/worker/表在源码注册，但本轮 e2e 未覆盖该叶；运行未验证。"]
            runs = []
        else:
            not_proven = []
            runs = _runs_from_note(note, profile["runs"])
        surface_refs = source_refs
        data = _data(profile["request"], profile["response"], profile["schemaRefs"])
        auth = _auth(profile["actor"])
        persistence = profile["persistence"]
        tests = list(profile["tests"])
        actual = _actual_surface(surface_status, routes, commands, workers, scripts, tables)

    caveat = f"证据范围={scope}：{note}"
    if tests:
        caveat += " 测试引用为族级/相关测试文件，不代表逐叶独立验收。"
    elif status in ("NOT_IMPLEMENTED", "FAMILY_DECLARATION_ONLY", "PARTIAL_HISTORICAL"):
        caveat += " 无对应后端验收。"
    return _entry(
        entry,
        business_family=f"{fam} {profile['title']}（目录声明：{entry.get('familyImplementationDeclaration')}）",
        status=status,
        evidence_scope=scope,
        actual_surface=actual,
        backend=_backend_obj(surface_status, routes, commands, workers, scripts, tables, surface_refs, not_proven),
        data=data,
        authorization=auth,
        persistence=persistence,
        acceptance=_acceptance(runs, tests, caveat),
        notes=note,
    )


def _compat_entry(entry, platform_key, direction, matrix_ctx):
    pp = PLATFORMS[platform_key]
    matrix_platform = matrix_ctx["platforms_by_key"][platform_key]
    matrix_state = ((matrix_platform.get("direction_results") or {}).get(direction) or {}).get("state", "UNKNOWN")
    obs = compat_observation(platform_key, direction, matrix_ctx)
    is_obsidian_e4 = platform_key == "obsidian" and direction in ("external_aaos_external", "aaos_external_aaos", "incremental_sync")
    if is_obsidian_e4:
        status = "REAL_CORE_FLOW_VERIFIED"
        surface_status = "CURRENT_E2E_VERIFIED"
        scope = "DIRECTION_LEVEL"
        routes = list(COMPAT_ROUTES[direction])
        scripts = list(pp["adapters"])
        workers = []
        tables = ["sources", "source_origins", "transforms", "documents", "document_versions", "ingest_batches", "ingest_batch_members", "vault_links", "jobs", "knowledge"]
        runs = ["E4"]
        tests = list(pp["tests"])
        actual = _actual_surface(surface_status, routes, [], [], scripts, tables)
        caveat = (
            "E4 b05-obsidian-01（候选 88593db；真实 Core+文件，Obsidian 应用未启动；219/219 checks）；"
            "该 run 的 direction 数组列 external_aaos_external、aaos_external_aaos、incremental_sync；"
            "import/export 由该往返中的 import-receipt/export-receipt/fresh-import 实际执行。"
        )
        not_proven = []
        if direction in ("import", "export"):
            not_proven.append("该方向未出现在 run 的 direction 数组；仅由 receipts/步骤证明被实际执行，非独立方向验收。")
    elif matrix_state == "PARTIAL":
        status = "PARTIAL_HISTORICAL"
        surface_status = "HISTORICAL_EVIDENCE_ONLY"
        scope = "DIRECTION_LEVEL"
        routes = list(COMPAT_ROUTES[direction])
        scripts = list(pp["adapters"])
        workers = []
        tables = ["sources", "source_origins", "transforms", "documents", "document_versions", "jobs"]
        runs = []
        tests = list(pp["tests"])
        actual = _actual_surface(surface_status, routes, [], [], scripts, tables)
        if platform_key == "obsidian" and direction in ("import", "export"):
            caveat = (
                "历史矩阵状态 PARTIAL；b05-obsidian-01 的 import-receipt/export-receipt/fresh-import 实际执行了导入/导出，"
                "但该 run 的 direction 数组只声明 external_aaos_external、aaos_external_aaos、incremental_sync，"
                "故 import/export 仍保持 PARTIAL_HISTORICAL，不升格为当前方向 REAL。"
            )
            not_proven = ["import/export 未列入 E4 direction 数组；当前候选不作方向级复验。"]
        else:
            caveat = f"历史矩阵状态 PARTIAL（observation: {obs or '未记 observation_id'}）；当前候选未复验；不得当作当前候选通过。"
            not_proven = ["当前候选没有该方向的复验 e2e。"]
    elif matrix_state == "NOT_EXECUTED":
        status = "NOT_EXECUTED"
        surface_status = "NOT_PROVEN"
        scope = "NONE"
        routes, scripts, workers, tables = [], [], [], []
        runs, tests = [], []
        actual = "NOT_PROVEN"
        caveat = f"矩阵状态 NOT_EXECUTED；无执行证据；适配器脚本的子命令不证明该方向（见平台节）；不得调用或显示成功。"
        not_proven = ["该方向没有执行/验收证据；现有脚本只覆盖 import/export 或没有该方向入口。"]
    else:
        raise AssertionError(f"unexpected matrix state {matrix_state} for {platform_key}/{direction}")

    if status == "NOT_EXECUTED":
        data = _data("无；该方向未执行，不声明 request contract。", "无；该方向未执行，不声明 response contract。", [HTTP_CONTRACT_REL])
        auth = NO_BACKEND_AUTH
        persistence = "无该方向持久化证明；不得写 SQLite/CAS。"
    else:
        data = _data(COMPAT_REQUEST[direction], COMPAT_RESPONSE[direction], [HTTP_CONTRACT_REL, "packages/contracts/v1/loss-receipt.schema.json"])
        actor = COMPAT_ACTOR[direction]
        if is_obsidian_e4:
            actor += "；E4 使用 CLI + 真实 Core，不启动 Obsidian 应用。"
        auth = _auth(actor)
        persistence = (
            "sources/source_origins/transforms/documents/document_versions/jobs（按方向相关子集）；"
            "原件字节与历史版本保留；原件在 workspace.sqlite.objects。"
        )
        if direction == "incremental_sync":
            persistence = "ingest_batches/ingest_batch_members/vault_links/documents/workspace_meta；cursor 与冲突回执；E4 另验证 workerless 无 job 路由行为。"
            if not is_obsidian_e4:
                persistence = "无该方向持久化证明。"
    return _entry(
        entry,
        business_family=f"兼容方向 / {pp['name']} · {COMPAT_LABELS[direction]}（历史矩阵 {matrix_state}）",
        status=status,
        evidence_scope=scope,
        actual_surface=actual,
        backend=_backend_obj(surface_status, routes, [], workers, scripts, tables, [HTTP_CONTRACT_REL], not_proven),
        data=data,
        authorization=auth,
        persistence=persistence,
        acceptance=_acceptance(runs, tests, caveat),
        notes=(
            f"历史矩阵状态 {matrix_state}；HTTP 合同 {pp['section']}；适配器={', '.join(pp['adapters']) or '无专属 exchange 脚本'}；"
            f"{pp.get('note', '')} E4 仅覆盖 Obsidian（如适用）。"
        ),
    )


def _h_entry(entry, platform_key, matrix_ctx):
    pp = PLATFORMS[platform_key]
    matrix_platform = matrix_ctx["platforms_by_key"][platform_key]
    direction_states = {
        d: ((matrix_platform.get("direction_results") or {}).get(d) or {}).get("state")
        for d in ("import", "export")
    }
    is_e4 = entry["id"] in H_OBSIDIAN_E4
    if is_e4:
        status = "REAL_CORE_FLOW_VERIFIED"
        surface_status = "CURRENT_E2E_VERIFIED"
        runs = ["E4"]
        caveat = f"E4 平台级真实证据（b05-obsidian-01）；{H_OBSIDIAN_E4[entry['id']]} 该特色没有单列独立验收。"
        not_proven = ["平台级证据不证明该特色作为独立叶能力的完整验收。"]
    else:
        status = "PARTIAL_HISTORICAL"
        surface_status = "HISTORICAL_EVIDENCE_ONLY"
        runs = []
        caveat = (
            f"平台级历史证据（矩阵 import={direction_states.get('import')} / export={direction_states.get('export')}）；"
            "当前候选未复验；不是该平台特色的独立验收。"
        )
        not_proven = ["当前候选未复验该平台特色；仅平台级历史兼容记录。"]
    routes = list(COMPAT_ROUTES["import"]) + list(COMPAT_ROUTES["export"])
    scripts = list(pp["adapters"])
    tables = ["sources", "source_origins", "transforms", "documents", "document_versions", "jobs"]
    return _entry(
        entry,
        business_family=f"平台特色 / {pp['name']}（平台级参考，非独立叶能力）",
        status=status,
        evidence_scope="PLATFORM_LEVEL",
        actual_surface=_actual_surface(surface_status, routes, [], [], scripts, tables),
        backend=_backend_obj(surface_status, routes, [], [], scripts, tables, [HTTP_CONTRACT_REL], not_proven),
        data=_data(
            f"平台级导入/导出路径；该特色在 {pp['name']} 的适配器/格式范围（合同 {pp['section']}）。",
            "对应平台交换 receipt/文件；不证明该特色独立验收。",
            [HTTP_CONTRACT_REL, "packages/contracts/v1/loss-receipt.schema.json"],
        ),
        authorization=_auth("按平台 import/export 方向（any token 读取/导入；文档写入/relations human-only）"),
        persistence="与平台兼容方向共用 sources/transforms/documents/document_versions 等表；平台原字节保留。",
        acceptance=_acceptance(runs, list(pp["tests"]), caveat),
        notes=f"平台特色参考；矩阵 observation: {', '.join(pp['observations']) or '无'}；{pp.get('note', '')}",
    )


def _page_entry(entry, profile):
    flow = profile["flow"]
    surface_status = "CURRENT_E2E_VERIFIED" if flow == "E2E" else "CODE_REGISTERED"
    runs = list(profile["runs"])
    tests = list(profile["tests"])
    return _entry(
        entry,
        business_family=f"页面职责 / {entry.get('landingPage')} {_page_title(entry.get('landingPage'))}",
        status="PAGE_ROUTE_ONLY",
        evidence_scope="PAGE_LEVEL",
        actual_surface="页级后端面（非该页所有叶能力独立验收）：" + _actual_surface(surface_status, profile["routes"], profile["commands"], profile["workers"], [], profile["tables"]),
        backend=_backend_obj(surface_status, profile["routes"], profile["commands"], profile["workers"], [], profile["tables"], profile["sourceRefs"],
                             ["页面职责不等于叶能力验收；具体叶能力状态见同页其他条目。"]),
        data=_data(profile["request"], profile["response"], profile["schemaRefs"]),
        authorization=_auth(profile["actor"]),
        persistence=profile["persistence"],
        acceptance=_acceptance(runs, tests, f"页级证据/测试；不是叶能力独立验收。{profile['note']}"),
        notes=profile["note"],
    )


def _new_entry(entry, override):
    status = override["status"]
    scope = override.get("scope", "NONE")
    page = entry.get("landingPage")
    business = f"调研补充 / {page} {_page_title(page)}"
    if status in ("NOT_IMPLEMENTED", "DESIGN_REFERENCE_ONLY"):
        return _entry(
            entry, business_family=business, status=status, evidence_scope="NONE",
            actual_surface="NOT_PROVEN",
            backend=_backend_obj("NOT_PROVEN", [], [], [], [], [], [HTTP_CONTRACT_REL], [override["note"]]),
            data=NO_BACKEND_DATA, authorization=NO_BACKEND_AUTH,
            persistence="无该能力后端持久化；不得写入 SQLite/CAS。",
            acceptance=_acceptance([], [], f"无后端验收：{override['note']}"),
            notes=override["note"],
        )
    routes = list(override.get("routes", []))
    commands = list(override.get("commands", []))
    workers = list(override.get("workers", []))
    tables = list(override.get("tables", []))
    source_refs = list(override.get("sourceRefs", []))
    surface_status = SURFACE_BY_STATUS.get(status, "CODE_REGISTERED")
    if status in ("REAL_CORE_FLOW_VERIFIED", "PARTIAL_CORE_FLOW_VERIFIED"):
        runs = _runs_from_note(override["note"], override.get("runs", []))
        if override.get("runs"):
            # explicit runs are only additive when the note also names them;
            # keep the authored run list authoritative.
            runs = list(override["runs"])
    else:
        runs = []
    return _entry(
        entry, business_family=business, status=status, evidence_scope=scope,
        actual_surface=_actual_surface(surface_status, routes, commands, workers, [], tables),
        backend=_backend_obj(surface_status, routes, commands, workers, [], tables, source_refs,
                             [] if status != "ROUTE_REGISTERED_BACKEND_UNVERIFIED" else ["代码登记；本轮 e2e 未覆盖该补充项。"]),
        data=_data(override.get("request", "见对应后端路由；无独立补充项 schema。"),
                   override.get("response", "见对应后端路由/回执。"),
                   override.get("schemaRefs", [HTTP_CONTRACT_REL])),
        authorization=_auth(override.get("actor", "按对应既有路由 guard；不得夸大授权范围。")),
        persistence=override.get("persistence", "见对应既有后端表；本轮未新增表。"),
        acceptance=_acceptance(runs, list(override.get("tests", [])), override["note"]),
        notes=override["note"],
    )


def _design_entry(entry):
    page = entry.get("landingPage")
    src = entry.get("source")
    return _entry(
        entry,
        business_family=f"{src} / {page} {_page_title(page)}（设计参考；无后端实现）",
        status="DESIGN_REFERENCE_ONLY",
        evidence_scope="DESIGN_REFERENCE",
        actual_surface="NOT_PROVEN",
        backend=_backend_obj("NOT_PROVEN", [], [], [], [], [], [HTTP_CONTRACT_REL], ["设计参考/教学情境；无后端 route/worker/表。"]),
        data=NO_BACKEND_DATA,
        authorization=NO_BACKEND_AUTH,
        persistence="无；不得写 SQLite/CAS。",
        acceptance=_acceptance([], [], "仅设计参考/教学情境，无后端实现与验收；不得渲染为可执行能力。"),
        notes=f"{src}；{entry['label']}；仅作设计/情境参考，不是当前可执行能力。",
    )


def build_capability_contract(root: Path):
    placement = json.loads((root / PLACEMENT_REL).read_text(encoding="utf-8"))
    raw_matrix = json.loads((root / MATRIX_REL).read_text(encoding="utf-8"))
    matrix_ctx = {
        "platforms_by_key": {p["platform_key"]: p for p in raw_matrix["platforms"]},
    }
    entries = placement["entries"]
    built = []
    for entry in entries:
        eid = entry["id"]
        if eid in FUTURE_BY_ID:
            built.append(_future_entry(FUTURE_BY_ID[eid], entry))
        elif entry.get("source") == "兼容方向" and "/" in eid:
            platform_key, direction = eid.split("/", 1)
            built.append(_compat_entry(entry, platform_key, direction, matrix_ctx))
        elif entry.get("familyId"):
            built.append(_family_entry(entry, FAMILY_PROFILES[entry["familyId"]]))
        elif entry.get("source") == "平台特色":
            built.append(_h_entry(entry, H_PLATFORM[eid], matrix_ctx))
        elif entry.get("source") == "页面职责":
            built.append(_page_entry(entry, PAGE_PROFILES[entry["landingPage"]]))
        elif entry.get("source") == "调研补充":
            built.append(_new_entry(entry, NEW_OVERRIDES[eid]))
        elif entry.get("source") in ("蓝图交叉项", "教学情境"):
            built.append(_design_entry(entry))
        else:
            raise AssertionError(f"unmapped placement entry {eid} source={entry.get('source')}")

    # --- coverage -----------------------------------------------------------
    by_source = {}
    by_page = {}
    by_family = {}
    for e in built:
        src = e["source"]
        by_source[src] = by_source.get(src, 0) + 1
        page = e["landingPage"]
        bucket = by_page.setdefault(page, {"title": _page_title(page), "total": 0, "statusCounts": {}})
        bucket["total"] += 1
        bucket["statusCounts"][e["status"]] = bucket["statusCounts"].get(e["status"], 0) + 1
        fid = e["familyId"]
        if fid:
            fb = by_family.setdefault(fid, {
                "title": FAMILY_PROFILES[fid]["title"],
                "declaration": FAMILY_PROFILES[fid]["leaves"] and e["familyDeclaration"],
                "total": 0, "statusCounts": {},
            })
            fb["total"] += 1
            fb["statusCounts"][e["status"]] = fb["statusCounts"].get(e["status"], 0) + 1
    status_counts = {s: 0 for s in STATUS_ORDER}
    for e in built:
        if e["status"] not in status_counts:
            raise AssertionError(f"unknown status {e['status']} for {e['id']}")
        status_counts[e["status"]] += 1
    surface_counts = {s: 0 for s in SURFACE_ORDER}
    scope_counts = {}
    for e in built:
        surface_counts[e["backendSurface"]["surfaceStatus"]] = surface_counts.get(e["backendSurface"]["surfaceStatus"], 0) + 1
        scope_counts[e["evidenceScope"]] = scope_counts.get(e["evidenceScope"], 0) + 1
    not_proven_surface = surface_counts["NOT_PROVEN"]
    status_counts = {k: v for k, v in status_counts.items() if v}
    coverage = {
        "totalEntries": len(built),
        "uniqueIds": len({e["id"] for e in built}),
        "sourceCounts": by_source,
        "landingPageCounts": {k: v["total"] for k, v in by_page.items()},
        "familyCounts": {k: v["total"] for k, v in by_family.items()},
        "statusCounts": status_counts,
        "surfaceStatusCounts": surface_counts,
        "evidenceScopeCounts": scope_counts,
        "realCoreFlowVerified": status_counts.get("REAL_CORE_FLOW_VERIFIED", 0),
        "partialCoreFlowVerified": status_counts.get("PARTIAL_CORE_FLOW_VERIFIED", 0),
        "realOrPartialCoreFlowVerified": status_counts.get("REAL_CORE_FLOW_VERIFIED", 0) + status_counts.get("PARTIAL_CORE_FLOW_VERIFIED", 0),
        "routeRegisteredBackendUnverified": status_counts.get("ROUTE_REGISTERED_BACKEND_UNVERIFIED", 0),
        "partialHistorical": status_counts.get("PARTIAL_HISTORICAL", 0),
        "notExecuted": status_counts.get("NOT_EXECUTED", 0),
        "familyDeclarationOnly": status_counts.get("FAMILY_DECLARATION_ONLY", 0),
        "notImplemented": status_counts.get("NOT_IMPLEMENTED", 0),
        "designReferenceOnly": status_counts.get("DESIGN_REFERENCE_ONLY", 0),
        "futurePlanned": status_counts.get("FUTURE_PLANNED", 0),
        "pageRouteOnly": status_counts.get("PAGE_ROUTE_ONLY", 0),
        "notProvenSurface": not_proven_surface,
        "codeRegisteredSurface": surface_counts.get("CODE_REGISTERED", 0),
        "currentE2eSurface": surface_counts.get("CURRENT_E2E_VERIFIED", 0),
        "historicalSurface": surface_counts.get("HISTORICAL_EVIDENCE_ONLY", 0),
        "callableStatusPresent": False,
        "independentlyAcceptedLeaves": 0,
        "futureItems": len(FUTURE_IDS),
        "futureFlags": {"integrated": False, "installed": False, "enabled": False, "authorized": False, "ui_action_allowed": False},
        "e2eRuns": ["E1", "E2", "E3", "E4"],
    }

    # --- family / page / compatibility overviews ----------------------------
    family_overview = []
    for fid in sorted(FAMILY_PROFILES):
        members = [e for e in built if e["familyId"] == fid]
        family_overview.append({
            "familyId": fid,
            "title": FAMILY_PROFILES[fid]["title"],
            "declaration": FAMILY_PROFILES[fid]["leaves"] and members[0]["familyDeclaration"],
            "domain": FAMILY_PROFILES[fid]["domain"],
            "leafCount": len(members),
            "statusCounts": {s: sum(1 for e in members if e["status"] == s) for s in STATUS_ORDER if any(e["status"] == s for e in members)},
            "leafIds": [e["id"] for e in members],
        })
    page_overview = []
    for page in sorted(by_page, key=lambda x: (x == "GLOBAL-COLLAB", x)):
        members = [e for e in built if e["landingPage"] == page]
        page_overview.append({
            "landingPage": page,
            "title": _page_title(page),
            "entryCount": len(members),
            "statusCounts": {s: sum(1 for e in members if e["status"] == s) for s in STATUS_ORDER if any(e["status"] == s for e in members)},
            "entryIds": [e["id"] for e in members],
        })
    compat_overview = []
    for platform_key, pp in PLATFORMS.items():
        results = matrix_ctx["platforms_by_key"][platform_key].get("direction_results") or {}
        directions = {}
        for d in COMPAT_DIRECTIONS:
            cid = f"{platform_key}/{d}"
            ce = next((e for e in built if e["id"] == cid), None)
            if ce is None:
                raise AssertionError(f"missing compat entry {cid}")
            directions[d] = {
                "matrixState": ((results.get(d) or {}).get("state")),
                "status": ce["status"],
                "surfaceStatus": ce["backendSurface"]["surfaceStatus"],
                "evidenceRuns": ce["acceptance"]["evidenceRuns"],
                "observations": [o for o in pp.get("observations", [])],
            }
        compat_overview.append({
            "platformKey": platform_key,
            "name": pp["name"],
            "adapters": pp["adapters"],
            "httpContractSection": pp["section"],
            "directions": directions,
            "note": pp.get("note", ""),
        })

    contract = {
        "schema": CONTRACT_SCHEMA,
        "as_of": AS_OF,
        "candidate": CANDIDATE,
        "base_commit": BASE_COMMIT,
        "frontend_handoff_commit": FRONTEND_HANDOFF,
        "authority": [
            PLACEMENT_REL,
            MATRIX_REL,
            HTTP_CONTRACT_REL,
            "docs/current/AAOS-LEARNING-ABSORPTION.json",
            "crates/archeaxis-api/src/**",
            "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.md",
        ],
        "scope": "535 个能力 ID 的后端能力/接口映射与证据诚实分级；DOT 与非界面后续开发据此接入。不新增能力 ID、UI 路由、权限或执行授权。",
        "statusOrder": STATUS_ORDER,
        "statusDefinitions": STATUS_DEFINITIONS,
        "surfaceStatusOrder": SURFACE_ORDER,
        "surfaceStatusDefinitions": SURFACE_DEFINITIONS,
        "evidenceScopeMeaning": EVIDENCE_SCOPE_MEANING,
        "standardAuthentication": TOKEN_AUTH,
        "commonRejections": REJECTION_COMMON,
        "errorEnvelopeSummary": {
            "legacySplit": "认证中间件与 job 路由 JSON；其余旧路由多为纯文本（HTTP 合同 §5）；不能假设所有错误都有 JSON code。",
            "knownJsonEnvelopes": [
                "认证：{code,message,retryable:false}（crates/archeaxis-api/src/launch.rs:548-603）",
                "job/runtime：{code,message,retryable}（crates/archeaxis-api/src/runtime/mod.rs:963-975）",
                "能力禁用 admission：archeaxis.job-admission-refusal/v1 或 {code,message,retryable:false}（runtime/mod.rs:1416-1428）",
                "能力设置不可读：archeaxis.capability-refusal/v1 AAK-CAP-002（capabilities.rs:493-504）",
                "扩展准入：archeaxis.extension-refusal/v1 EXTENSION_NOT_ADMITTED + admission_code（extensions.rs:892-914）",
                "公共研究拒绝：{reason_code,knowledge_admission:'not_executed'}（runtime/public_research.rs:6-9）",
                "可复现实验拒绝：AAK-EXP-00x + {code,error,message,written:false}（research_experiment.rs:37-52）",
            ],
            "ref": HTTP_CONTRACT_REL + "#5",
        },
        "evidence": {
            k: {kk: vv for kk, vv in v.items() if kk != "proves" and kk != "limitations"}
            for k, v in EVIDENCE.items()
        },
        "evidenceRuns": EVIDENCE,
        "boundaries": [
            "不把页级/族级/平台级证据写成叶能力独立验收：每条有 evidenceScope 与 independentlyAccepted=false。",
            "不把 ROUTE_REGISTERED_BACKEND_UNVERIFIED 写成 CALLABLE：当前 535 条没有任何 CALLABLE 状态；无 F 已接入声明。",
            "E1/E2/E3 使用合成夹具（E3 为本地合成 upstream 评分）；E4 为真实文件+release Core、Obsidian 应用未启动；均非真实模型/真人/安装候选/Owner 验收。",
            "E4 候选为 88593db（当前分支 HEAD 31defbdf 相对其仅改 5 个 tests/ 文件）；其余 E1–E3 绑定 31defbdf。",
            "F01–F26 全部 integrated/installed/enabled/authorized=false、ui_action_allowed=false；未来项不是当前集成。",
            "兼容方向 185 条状态与 AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json 的 direction_results.state 一一对应（PARTIAL=104, NOT_EXECUTED=81）；仅 Obsidian external_aaos_external/aaos_external_aaos/incremental_sync 3 条另有 E4 当前复验，import/export 保持 PARTIAL_HISTORICAL。",
        ],
        "coverage": coverage,
        "familyOverview": family_overview,
        "pageOverview": page_overview,
        "compatibilityOverview": compat_overview,
        "futureOverview": [
            {
                "id": item["id"], "label": next(e["label"] for e in entries if e["id"] == item["id"]),
                "slot": item["slot"], "kind": item["kind"], "status": "FUTURE_PLANNED",
                "integrated": False, "installed": False, "enabled": False, "authorized": False,
                "ui_action_allowed": False,
            }
            for item in FUTURE_ITEMS
        ],
        "unresolved": [
            "F01–F26 全部未接入；见 AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT。",
            "104 条兼容方向为历史矩阵 PARTIAL（其中仅 Obsidian 3 条由 E4 当前复验；import/export 等 101 条仅历史，不升格）；81 条 NOT_EXECUTED。",
            "ROUTE_REGISTERED_BACKEND_UNVERIFIED 条目需按具体 route 的启动形态/能力开关/对象状态做运行取证；本轮未验。",
            "真实模型/云 provider 调用、OpenMAIC 真实生成、benchmark 写回、ASR/PDF/OCR/Office/媒体转换、公共研究外发均未在本轮 e2e 覆盖。",
            "文档 checks 云执行、跨端同步/协作/密钥恢复、3D/XR、模型预算/额度、安装/升级/卸载均未实现或未验。",
        ],
        "entries": built,
    }
    return contract, raw_matrix


# ---------------------------------------------------------------------------
# Future extension backend contract.
# ---------------------------------------------------------------------------

FUTURE_MANIFEST_FIELDS = [
    "extensionId", "kind", "semver", "publisher", "source{repo,commit,digest}", "SPDX/license",
    "apiRange", "host{os,arch}", "depends", "refs", "allowedSlots", "objectTypes",
    "actionSchemas", "permissions", "networkDestinations", "resourceLimits", "audit/testEvidence",
    "fallbackRenderer", "migrationRollback",
]

FUTURE_REJECTION_PROTOCOL = {
    "currentEnvelopeRefs": [
        {"name": "launch auth JSON envelope", "ref": "crates/archeaxis-api/src/launch.rs:548-603", "http": [401, 403], "codes": ["AAK-AUTH-001", "AAK-AUTH-002"], "shape": "{\"code\",\"message\",\"retryable\":false}"},
        {"name": "runtime job error helper", "ref": "crates/archeaxis-api/src/runtime/mod.rs:963-975", "http": [409, 503], "codes": ["AAK-CON-002", "AAK-CON-003", "AAK-WORKER-001"], "shape": "{\"code\",\"message\",\"retryable\":(status==503)}"},
        {"name": "capability disabled admission refusal", "ref": "crates/archeaxis-api/src/runtime/mod.rs:1416-1428", "http": [409], "codes": ["AAK-CAP-001"], "shape": "archeaxis.job-admission-refusal/v1 或 {\"code\",\"message\",\"retryable\":false}"},
        {"name": "capability settings unreadable", "ref": "crates/archeaxis-api/src/capabilities.rs:493-504", "http": [503], "codes": ["AAK-CAP-002"], "shape": "archeaxis.capability-refusal/v1"},
        {"name": "extension admission refusal", "ref": "crates/archeaxis-api/src/extensions.rs:892-914", "http": [409, 404], "codes": ["EXTENSION_NOT_ADMITTED", "EXT_*"], "shape": "archeaxis.extension-refusal/v1（admission_code）；unknown id 为 404 纯文本"},
        {"name": "public research egress refusal", "ref": "crates/archeaxis-api/src/runtime/public_research.rs:6-9", "http": [403, 409, 422, 503], "codes": ["public_query_egress_required", "public_query_egress_revoked", "public_query_egress_expired", "public_query_bounds"], "shape": "{\"reason_code\",\"knowledge_admission\":\"not_executed\"}"},
        {"name": "reproducible experiment refusal", "ref": "crates/archeaxis-api/src/research_experiment.rs:37-52", "http": [403, 409, 422, 404], "codes": ["AAK-EXP-001", "AAK-EXP-002", "AAK-EXP-003", "AAK-EXP-004", "AAK-EXP-006"], "shape": "{\"code\",\"error\",\"message\",\"written\":false}"},
        {"name": "legacy error content-type split", "ref": HTTP_CONTRACT_REL + "#5", "http": [401, 403, 404, 409, 422, 503], "codes": ["AAK-AUTH-001", "AAK-AUTH-002", "AAK-VAL-004", "AAK-CON-002", "AAK-CON-003"], "shape": "认证与 job 路由 JSON；其余旧路由多为 text/plain；不得假设所有错误都有 JSON code"},
    ],
    "plannedRejectClassRule": "F01–F26 的焦点拒绝类（如 DESTINATION_NOT_ALLOWED / LICENSED...）是拟合同语义类，当前没有任何对应 HTTP 端点或已实现 HTTP 码；接入时必须映射到上述既有结构化错误信封（或新增信封并同步合同/测试），并保持拒绝不写 SQLite/CAS、不产生成功回执。",
    "plannedRejectImplementationStatus": "PLANNED_NOT_IMPLEMENTED",
    "existingReusableStatusMapping": [
        "未认证/坏令牌/重复头：401 AAK-AUTH-001（现有）",
        "Origin 头：403 AAK-AUTH-002（现有）",
        "能力被禁用：409 AAK-CAP-001（现有执行 admission 路径；F 端点未实现，拟复用）",
        "能力状态不可读：503 AAK-CAP-002（现有）",
        "幂等冲突/非法状态转移：409 AAK-CON-002 / AAK-CON-003（现有，仅 job 路由 JSON）",
        "扩展准入失败：409 EXTENSION_NOT_ADMITTED + EXT_* admission_code（现有 /extensions 只读 detail）",
        "worker 不可用：503 AAK-WORKER-001（现有 job 执行路径）",
        "请求字段非法：422（旧路由纯文本；新路由 JSON 形状各异；F 未实现，接入时冻结）",
        "未知对象：404（部分 JSON AAK-VAL-004，部分纯文本）",
    ],
}

FUTURE_CURRENT_FACTS = [
    "当前 Core 没有 F01–F26 的专用 HTTP route；未注册的 /plugins、/models 等家族历史上为 404（HTTP 合同 §8）。",
    "当前扩展登记面是只读 GET /api/v1/extensions 与 GET /api/v1/extensions/{id}：仅 kind=worker，extension_id 形如 worker.<capability>；manifest 每次读取从 launch 注册的 worker 路由、实际 worker 文件字节、routes.json、capability-map、worker-protocol 与 uv.lock 派生；无缓存/不写库/不启动 worker；execution_verified=false、grants_execution=false、grants_knowledge_acceptance=false（extensions.rs:840-915；extension-manifest.schema.json）。",
    "当前没有任何 HTTP 登记、安装、启用、授权、升级或卸载扩展的端点。PUT /api/v1/capabilities/{capability}/enabled 只作用于已注册 capability；不用于 F 扩展。",
    "当前 allow-list 的 manifest 字段：extension_id / kind / publisher / version / version_basis / source / route / host / compatibility / refs / dependencies / allowed_actions（仅 health.observe）/ io / permissions / resource_budget / lifecycle / fallback / migration / license / evidence；权限与执行证据字段均为常量 false；license.review=UNVERIFIED。",
    "当前 F 编号不是合法 extension_id（schema pattern ^worker\\.[a-z0-9][a-z0-9._-]*$），kind 也不是 worker；因此 F01–F26 既不能被当前 registry 派生，也不存在注册入口。",
    "当前 Core 没有 allowedSlots / objectTypes / actionSchemas 的槽注册表（源码与 v1 contracts 中检索 allowedSlots/object_types 无命中）；F 的槽/对象/动作全部是待实现合同。",
    "当前存在通用 Agent 能力/上下文 packet、受控 machine answer/retest、只读 model-provider registry/resolve plan、固定 destination=public_research 的 egress grant；它们都不是 F 的安装/启用/授权集成。",
]


def _future_object_types(item):
    return [
        f"{item['slot']} 绑定的对象（{item['id']} {item['candidates']} 候选域）",
        "固定对象版本/内容哈希",
        "来源/证据引用与锚点",
        "动作回执/审计记录",
    ]


def _future_network(item):
    net = {"F01", "F04", "F10", "F11", "F14", "F15", "F20", "F23", "F24", "F26"}
    return (
        "拟仅经 Core 逐目的地授权（当前无 F 网络实现；默认无）；凭据不返回明文。"
        if item["id"] in net else
        "拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。"
    )


def build_future_contract(root: Path):
    placement = json.loads((root / PLACEMENT_REL).read_text(encoding="utf-8"))
    labels = {e["id"]: e for e in placement["entries"]}
    items = []
    for spec in FUTURE_ITEMS:
        fid = spec["id"]
        pe = labels[fid]
        actions = [
            {"action": a, "schemaIdPlanned": f"archeaxis.future-action/{fid}/{a}/v1", "status": "PROPOSED_NOT_IMPLEMENTED"}
            for a in spec["actions"]
        ]
        manifest = {
            "registrationStatus": "NOT_REGISTERED",
            "currentSchemaCanAdmit": False,
            "currentAdmissionLimit": "当前 registry 只派生 launch 的 worker.<capability> manifests；F 编号/kind/schema 均不被接受；无注册 API。",
            "extensionIdPlanned": fid,
            "kindPlanned": spec["kind"],
            "semverPlanned": "待实现时冻结（当前不声明版本）",
            "publisherPlanned": "待接入时冻结；当前不声明 publisher（许可/来源 UNVERIFIED）",
            "sourcePlanned": {"repo": None, "commit": None, "digest": None, "status": "UNVERIFIED"},
            "licensePlanned": {"spdx": None, "review": "UNVERIFIED"},
            "apiRangePlanned": {"minimum": "0.1.0", "maximum_exclusive": "0.2.0",
                                "basis": "当前 Host::current() 从 CARGO_PKG_VERSION=0.1.0 派生（crates/archeaxis-api/src/extensions.rs:149-160）；接入时须重新核对；不兼容即拒绝，不静默升级"},
            "hostPlanned": {"host_id": "archeaxis-core", "os": "current target", "arch": "current target", "platform": "current target", "worker_protocol": "archeaxis.worker-hello/v1"},
            "fields": FUTURE_MANIFEST_FIELDS,
            "refsPlanned": {"capabilityIds": [fid], "futureIds": [fid]},
            "dependsPlanned": ["本项 capability 合同", "Core launch identity + capability_settings", "若触及存储对象则复用现有 source/document version 身份"],
            "allowedSlotsPlanned": [spec["slot"]],
            "objectTypesPlanned": _future_object_types(spec),
            "actionSchemasPlanned": actions,
            "fallbackRendererPlanned": spec["failure"],
            "migrationRollbackPlanned": "版本化；先备份/预检；未知字段保留；失败回滚；不覆盖旧版；当前不执行迁移。",
        }
        permissions = {
            "actorPlanned": "human-only 授权；机器/外部生产者不得代签（具体按接入路由再冻结）",
            "authorizationObjectsPlanned": ["对象 + 固定版本", "slot", "purpose", "destination", "ttl/expiry"],
            "grantRequiredBeforeExecution": True,
            "existingEnforcementToReuse": [TOKEN_AUTH, "capability_settings enabled gate", "context grant / egress grant where applicable"],
            "networkDestinationsPlanned": _future_network(spec),
            "credentialHandlingPlanned": "凭据只经受控宿主引用，不返回明文；当前不声明实现。",
            "grantsExecution": False,
            "grantsKnowledgeAcceptance": False,
            "basis": spec["permission"],
        }
        core_reject = {
            "existingEnvelopeRefs": FUTURE_REJECTION_PROTOCOL["currentEnvelopeRefs"],
            "existingReusableStatusMapping": FUTURE_REJECTION_PROTOCOL["existingReusableStatusMapping"],
            "plannedRejectClasses": list(spec["focus"]),
            "plannedRejectImplementationStatus": "PLANNED_NOT_IMPLEMENTED",
            "noSpecificHttpCodeClaimed": True,
            "noWriteOnRefusal": True,
            "note": "拟拒绝类不是现有 HTTP 码；当前没有 F 端点可返回它们。接入时必须映射到既有 Core 拒绝信封/码，或新增并同步 schema+测试+Runbook。",
        }
        test_requirements = [
            "manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。",
            "授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。",
            "幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。",
            "启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。",
            "迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。",
            f"本项验收（来自前端规划，后端须独立取证）：{spec['acceptance']}",
            "证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。",
        ]
        items.append({
            "id": fid,
            "label": pe["label"],
            "status": "FUTURE_PLANNED",
            "current_state": "PLANNED_NOT_INTEGRATED",
            "original_boundary": "SOURCE_REGISTERED / PLANNED_NO_EXECUTION",
            "priority": spec["priority"],
            "landing_page": pe.get("landingPage"),
            "landing_page_title": _page_title(pe.get("landingPage")),
            "slot": spec["slot"],
            "kindPlanned": spec["kind"],
            "candidates": spec["candidates"],
            "integrated": False,
            "installed": False,
            "enabled": False,
            "authorized": False,
            "ui_action_allowed": False,
            "manifestPlanned": manifest,
            "permissionsPlanned": permissions,
            "slotObjectActionPlanned": {
                "slot": spec["slot"],
                "landingPage": pe.get("landingPage"),
                "carrier": "extension slot (PLANNED; no current slot registry)",
                "objectTypesPlanned": _future_object_types(spec),
                "actionSchemasPlanned": actions,
                "currentSlotRegistry": False,
                "currentUiActionAllowed": False,
            },
            "entryPlanned": {
                "renderCondition": "仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）",
                "current": "NOT_RENDERED / NOT_REGISTERED",
                "ui_action_allowed": False,
                "note": "不新增一级导航或第二桌面壳；后端合同不设计按钮/布局。",
            },
            "enableDisablePlanned": {
                "default": "disabled",
                "current": "无 F 启停端点；现有 capability enabled 仅作用于已注册 capability",
                "planned": "由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行",
                "plannedEndpointStatus": "NOT_IMPLEMENTED",
            },
            "failureFallback": spec["failure"],
            "uninstallPlanned": "移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。",
            "dataMigrationRollbackPlanned": "版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。",
            "coreReject": core_reject,
            "acceptance": {
                "handoffAcceptance": spec["acceptance"],
                "testRequirements": test_requirements,
                "requiredEvidenceLevel": "真实 Core e2e + 负向/失败/回滚；不得用 mock 代替；无授权不得真实联网/模型调用",
                "currentStatus": "NOT_EXECUTED",
            },
            "notClaimed": [
                "无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。",
                "槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。",
                "候选/研究/许可比较不等于采用；真实接入须逐项取证。",
            ],
        })
    contract = {
        "schema": FUTURE_SCHEMA,
        "as_of": AS_OF,
        "candidate": CANDIDATE,
        "frontend_handoff_commit": FRONTEND_HANDOFF,
        "authority": [
            "handoff/aaos-frontend-20261227:docs/current/AAOS-FUTURE-EXTENSION-SLOTS.json（只读参考，不在后端分支树）",
            HTTP_CONTRACT_REL,
            "packages/contracts/v1/extension-manifest.schema.json",
            "crates/archeaxis-api/src/extensions.rs",
            "crates/archeaxis-api/src/capabilities.rs",
            "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.json",
        ],
        "status": "PLANNED_NOT_INTEGRATED",
        "nonClaims": [
            "F01–F26 全部 PLANNED_NOT_INTEGRATED；integrated/installed/enabled/authorized/ui_action_allowed 全部 false。",
            "不新增能力 ID、UI 按钮、页面、菜单或第二桌面壳；DOT 只可显示登记名称/未接状态与原因，不得渲染可执行动作。",
            "没有 F 专用 HTTP 端点；本文中的动作/错误类/槽/对象 schema 均为 PROPOSED_NOT_IMPLEMENTED。",
            "不得把既有通用能力（jobs、model-providers、context packets、public research egress grants、extensions 只读 worker manifests）当作 F 已接入。",
            "接入前仍须按 SUP-045/046/047 与唯一执行记录逐项取证。",
        ],
        "summary": {
            "total": 26,
            "ids": [i["id"] for i in items],
            "byStatus": {"FUTURE_PLANNED": 26, "PLANNED_NOT_INTEGRATED": 26},
            "integrated": 0, "installed": 0, "enabled": 0, "authorized": 0,
            "ui_action_allowed": 0,
            "by_landing_page": {
                page: sum(1 for i in items if i["landing_page"] == page)
                for page in sorted({i["landing_page"] for i in items})
            },
        },
        "currentBackendFacts": FUTURE_CURRENT_FACTS,
        "currentExtensionManifestContract": {
            "schemaRef": "packages/contracts/v1/extension-manifest.schema.json",
            "readOnlyRoutes": ["GET /api/v1/extensions", "GET /api/v1/extensions/:extension_id"],
            "handlersRef": "crates/archeaxis-api/src/extensions.rs:840-915",
            "kindEnum": ["worker"],
            "extensionIdPattern": "^worker\\.[a-z0-9][a-z0-9._-]*$",
            "manifestVersion": 1,
            "publisherConst": "archeaxis-first-party",
            "versionPattern": "^0\\.0\\.0\\+sha256\\.[0-9a-f]{12}$",
            "apiRange": {"minimum": "0.1.0", "maximum_exclusive": "0.2.0", "basis": "Host::current(): env!(\"CARGO_PKG_VERSION\")=0.1.0; major+1"},
            "permissionsConsts": {"grants_execution": False, "grants_knowledge_acceptance": False, "canonical_writer": "rust_core_only", "network": "NOT_DECLARED_PER_ROUTE", "destinations": "NOT_DECLARED_PER_ROUTE", "cost": "NOT_DECLARED_PER_ROUTE"},
            "evidenceConsts": {"execution_verified": False, "health_observed": False},
            "licenseReview": "UNVERIFIED",
            "registrationEndpoint": None,
            "installEnableUninstallEndpoints": [],
            "slotRegistry": False,
            "existingAdmissionCodes": ["EXT_CAPABILITY_INVALID", "EXT_WORKER_MISSING", "EXT_WORKER_TOO_LARGE", "EXT_READ_FAILED", "EXT_ROUTE_REGISTRY_MISSING", "EXT_ROUTE_REGISTRY_INVALID", "EXT_ROUTE_UNDECLARED", "EXT_ROUTE_DECLARATION_MISMATCH", "EXT_DEPENDENCY_MISSING", "EXT_DEPENDENCY_HASH_MISMATCH", "EXT_HASH_MISMATCH", "EXT_VERSION_MISMATCH", "EXT_UNKNOWN_SCHEMA", "EXT_UNKNOWN_KIND", "EXT_UNKNOWN_EXTENSION", "EXT_UNEXPECTED_FIELD", "EXT_HOST_MISMATCH", "EXT_CAPABILITY_REF_MISMATCH", "EXT_AUTHORITY_CLAIM", "EXT_DUPLICATE"],
        },
        "rejectionProtocol": FUTURE_REJECTION_PROTOCOL,
        "plannedManifestContract": {
            "fields": FUTURE_MANIFEST_FIELDS,
            "admissionRulesPlanned": ["重复/未登记 extensionId 拒绝", "签名/许可不明拒绝", "版本或宿主/API range 不匹配拒绝", "未知 schema/kind 拒绝", "槽/对象/动作冲突拒绝", "权限越权/未授权外发声明拒绝", "无有效审计/测试证据拒绝"],
            "currentCanAdmitF": False,
            "plannedStatus": "PROPOSED_NOT_IMPLEMENTED",
            "identityRule": "复用既有 F 编号作为 extensionId；不新增能力 ID；当前 worker.* 正则需扩展 schema 并重新冻结，不得伪造通过。",
        },
        "plannedLifecycle": {
            "enableDisable": "默认关闭；由 P15 维护启停；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；启用≠授权≠安装≠执行。",
            "uninstall": "移除适配器与派生缓存；保留 Core 业务数据/引用/历史回执；不删除业务数据。",
            "failureFallback": "无授权/引擎缺失/限流/校验失败：明确失败与原因，保留既有数据/旧版本；不伪造结果、不静默降级、不自动重试未知态。",
            "migrationRollback": "先备份/预检；版本化迁移；未知字段保留；失败回滚；旧引用/旧版本保留；当前不执行迁移。",
            "currentEndpoints": "none for F；现有 capability enabled 只作用于已注册 capability；现有 backups 不等同扩展回滚。",
        },
        "slotObjectActionContract": {
            "currentSlotRegistry": False,
            "note": "以下 slot/object/action schema 均为 PROPOSED_NOT_IMPLEMENTED；不是现有 slot registry、按钮或 HTTP 端点。",
            "slots": [{"id": item["slot"], "landingPage": item["landing_page"], "actions": [a["action"] for a in item["slotObjectActionPlanned"]["actionSchemasPlanned"]]} for item in items],
        },
        "testRequirements": [
            "新增或扩展现有 Rust 集成测试，参照 crates/archeaxis-api/tests/extensions_api.rs、capability_fail_closed.rs、contract_auth_boundaries.rs、contract_conflict_rules.rs、contract_machine_*.rs。",
            "新增或扩展 Python 合同测试，参照 tests/contract/test_extension_manifest_contract.py / test_model_provider_contract.py / test_reproducible_experiment_contract.py。",
            "每项必须覆盖：正路径、未授权/撤权拒绝、版本/宿主/API range 不匹配、禁用/卸载、失败降级、幂等/冲突、未知态不重试、迁移/回滚、审计读回。",
            "测试不得调用真实模型/外网（除非另有明确授权与隔离）；不得以 mock 代替真实 Core e2e 就宣称接入。",
        ],
        "items": items,
        "globalNotClaimed": [
            "F01–F26 全部 integrated/installed/enabled/authorized=false、ui_action_allowed=false。",
            "不存在 F 专用端点/安装器/槽注册表/已实现新错误码；不要向用户显示成功或已接入。",
        ],
    }
    return contract


# ---------------------------------------------------------------------------
# Markdown rendering.
# ---------------------------------------------------------------------------

def md_cell(value) -> str:
    return str(value).replace("|", "\\|").replace("\n", " ").strip()


def md_table(headers, rows) -> str:
    out = ["| " + " | ".join(headers) + " |", "| " + " | ".join(["---"] * len(headers)) + " |"]
    for row in rows:
        out.append("| " + " | ".join(md_cell(c) for c in row) + " |")
    return "\n".join(out)


def render_capability_md(c: dict) -> str:
    cov = c["coverage"]
    lines = []
    a = lines.append
    a("# AAOS 后端能力与接口合同（535 条）")
    a("")
    a(f"> 生成文件（`scripts/maintenance/generate_backend_capability_contract.py`）；as_of: {c['as_of']}；"
      f"candidate: `{c['candidate']}`；前端交接: `{c['frontend_handoff_commit']}`；schema: `{c['schema']}`。")
    a("> 同目录 JSON 为逐条机器可读合同；本文件是所有条目的人类可读索引与族/页共享合同。**不要手改**；修改生成器后重跑。")
    a("")
    a("## 0. 结论与非声明")
    a("")
    a(f"- 覆盖 **{cov['totalEntries']}** 个唯一能力 ID（{cov['uniqueIds']} unique）。状态计数："
      + "；".join(f"`{k}`={v}" for k, v in cov["statusCounts"].items()) + "。")
    a(f"- **没有任何条目标记为 `CALLABLE`**；本文件不把 535 条全部写成可调用。`REAL_CORE_FLOW_VERIFIED={cov['realCoreFlowVerified']}`、"
      f"`PARTIAL_CORE_FLOW_VERIFIED={cov['partialCoreFlowVerified']}`、`ROUTE_REGISTERED_BACKEND_UNVERIFIED={cov['routeRegisteredBackendUnverified']}`、"
      f"`NOT_PROVEN` 面={cov['notProvenSurface']}、`FUTURE_PLANNED={cov['futurePlanned']}`。")
    a(f"- **F01–F26 全部 `FUTURE_PLANNED`**；`integrated/installed/enabled/authorized` 与 `ui_action_allowed` 全部为 false；详见 "
      "[AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT](AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.md)。")
    a("- 每条都有 `evidenceScope` 且 `independentlyAccepted=false`：**族级/页级/平台级/方向级证据不等于叶能力独立验收**。")
    a("- E1/E2/E3 是真实 Core 进程 HTTP + **合成夹具**（E3 上游评分为本地合成夹具）；E4 是真实文件 + release Core，**Obsidian 应用未启动**；均非真实模型/真人/安装候选/Owner 验收。")
    a("- E4 候选绑定 `88593db`；当前分支 HEAD `31defbdf` 相对其仅修改 `tests/` 5 个文件；E1–E3 绑定 `31defbdf`。")
    a("- 本文档不新增任务权限、不改鉴权、不实现端点、不调用真实模型/网络外发。")
    a("")
    a("## 1. 真实证据登记（E1–E4）")
    a("")
    for eid, ev in c["evidenceRuns"].items():
        a(f"### {eid} · {ev['run_id']}")
        a("")
        a(f"- 标题：{ev['title']}；状态：`{ev['status']}`；证据级别：`{ev['evidence_level']}`")
        a(f"- 路径（本地保留，非生成输入）：`{ev['path']}`；receipt：`{ev['receipt']}`")
        a(f"- 脚本：`{ev['script']}`；源提交：`{ev['source_commit']}`")
        a(f"- 边界：{ev['boundary']}")
        a("- 证明：")
        for p in ev["proves"]:
            a(f"  - {p}")
        a("- 限制：")
        for p in ev["limitations"]:
            a(f"  - {p}")
        a("")
    a("## 2. 状态、证据范围与后端面状态")
    a("")
    a(md_table(["状态", "含义", "条数"], [[f"`{s}`", c["statusDefinitions"][s], cov["statusCounts"].get(s, 0)] for s in c["statusOrder"]]))
    a("")
    a(md_table(["后端面状态", "含义", "条数"], [[f"`{s}`", c["surfaceStatusDefinitions"][s], cov["surfaceStatusCounts"].get(s, 0)] for s in c["surfaceStatusOrder"]]))
    a("")
    a(md_table(["evidenceScope", "含义", "条数"], [[f"`{s}`", m, cov["evidenceScopeCounts"].get(s, 0)] for s, m in c["evidenceScopeMeaning"].items() if cov["evidenceScopeCounts"].get(s, 0)]))
    a("")
    a("`actualBackendSurface` 若为 `NOT_PROVEN` 表示没有足够证据证明该条目的可调用后端面；不得推断接口存在。`ROUTE_REGISTERED_BACKEND_UNVERIFIED` 表示源码已注册 route/handler/worker/表，但本轮 e2e 未跑通，不等于不可调用，也不等于已验收。")
    a("")
    a("## 3. 认证、错误与持久化的共同语义")
    a("")
    a(f"- {c['standardAuthentication']}")
    a(f"- 错误体：{c['errorEnvelopeSummary']['legacySplit']}")
    for x in c["errorEnvelopeSummary"]["knownJsonEnvelopes"]:
        a(f"  - {x}")
    a("- 常见拒绝：" + "；".join(c["commonRejections"]))
    a("- 持久化：Rust Core 是唯一 canonical SQLite/CAS 写者；存储声明 `SCHEMA_VERSION = 15`（`crates/archeaxis-store-sqlite/src/lib.rs`）；原件在 `workspace.sqlite.objects`；37 个基础表（另有 `research_experiment*` 等懒建表未列入 JSONL archive）。")
    a("- 所有 P0/P1 新路由的响应不应把候选/测量值当知识真值；`authority_effect=candidate_or_measurement_only`（job outputs）与 `model_call`/`response_origin`/`human_review_required` 标注必须保留。")
    a("")
    a("## 4. 覆盖统计")
    a("")
    a(md_table(["source", "条数"], sorted(c["coverage"]["sourceCounts"].items())))
    a("")
    a(md_table(["落点页", "标题", "条数"], [[p, PAGE_TITLES.get(p, p), v] for p, v in sorted(c["coverage"]["landingPageCounts"].items(), key=lambda kv: PAGE_TITLES.get(kv[0], kv[0]))]))
    a("")
    fam_rows = []
    for f in c["familyOverview"]:
        fam_rows.append([f["familyId"], f["title"], f["declaration"], f["leafCount"],
                         "；".join(f"{k}={v}" for k, v in f["statusCounts"].items())])
    a(md_table(["能力族", "名称", "目录声明", "叶数", "状态分布"], fam_rows))
    a("")
    a("## 5. 16 个原始能力族合同（186 条）")
    a("")
    a("每族先列共享后端面；叶表逐条给出状态/证据范围。共享面映射不是叶级验收。")
    a("")
    by_id = {e["id"]: e for e in c["entries"]}
    for f in c["familyOverview"]:
        fid = f["familyId"]
        prof = FAMILY_PROFILES[fid]
        a(f"### {fid} {f['title']}（声明：`{f['declaration']}`；{f['domain']}；{f['leafCount']} 叶）")
        a("")
        a(md_table(["共享面", "内容"], [
            ["HTTP route", "；".join(prof["routes"]) or "无"],
            ["Core 命令", "；".join(prof["commands"]) or "无"],
            ["worker/脚本", "；".join(prof["workers"]) or "无"],
            ["持久化表", "；".join(prof["tables"]) or "无"],
            ["请求", prof["request"]],
            ["响应/数据结构", prof["response"]],
            ["授权/拒绝", prof["actor"] + "；" + "；".join(REJECTION_COMMON[:3])],
            ["schema/合同引用", "；".join(prof["schemaRefs"])],
            ["验收/测试", (("；".join(prof["runs"]) if prof["runs"] else "无本轮 e2e") + "；" + "；".join(prof["tests"]))],
        ]))
        a("")
        a(md_table(["ID", "能力", "落点", "状态", "证据范围", "说明"], [
            [e["id"], e["label"], e["landingPage"], f"`{e['status']}`", e["evidenceScope"], e["notes"]]
            for e in c["entries"] if e["familyId"] == fid
        ]))
        a("")
    a("## 6. 22 个页面职责的页级后端面（UI-xx）")
    a("")
    a("页面职责项状态固定为 `PAGE_ROUTE_ONLY`；列出该页真实承载的页级接口与页级证据，**不是该页叶能力独立验收**。页级 e2e 仅表示该页部分路径被 E1–E4 覆盖。")
    a("")
    for p in c["pageOverview"]:
        page = p["landingPage"]
        prof = PAGE_PROFILES.get(page)
        if not prof:
            continue
        a(f"### {page} {p['title']}（{p['entryCount']} 条）")
        a("")
        a(f"- 页级 HTTP：" + ("；".join(prof["routes"]) or "无"))
        a(f"- 页级 Core 命令：" + ("；".join(prof["commands"]) or "无"))
        a(f"- 页级 e2e/测试：{('、'.join(prof['runs']) or '无本轮 e2e')}；{('；'.join(prof['tests']) or '无')}")
        a(f"- 页级边界：{prof['note']}")
        a("")
        a(md_table(["ID", "职责", "状态", "说明"], [
            [e["id"], e["label"], f"`{e['status']}`", e["notes"]]
            for e in c["entries"] if e["landingPage"] == page and e["source"] == "页面职责"
        ]))
        a("")
    a("## 7. 兼容方向：37 平台 × 5 方向（185 条）")
    a("")
    a("状态严格取自 `AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json` 的 `direction_results.state`（PARTIAL=104 / NOT_EXECUTED=81）；另 Obsidian 3 个方向有 E4 当前复验（import/export 仍为历史）。`PARTIAL` 记为 `PARTIAL_HISTORICAL`（仅 Obsidian 3 个方向由 E4 当前复验为 `REAL_CORE_FLOW_VERIFIED`；import/export 保持历史），`NOT_EXECUTED` 记为 `NOT_EXECUTED` 且 `actualBackendSurface=NOT_PROVEN`。")
    a("")
    a(md_table(["平台", "适配器脚本", "HTTP 合同节", "方向状态（import/export/external/aaos/incremental）"], [
        [f"{x['name']} (`{x['platformKey']}`)", "；".join(x["adapters"]) or "无专属脚本", x["httpContractSection"],
         " / ".join(f"{d}:{x['directions'][d]['matrixState']}→{x['directions'][d]['status']}" for d in COMPAT_DIRECTIONS)]
        for x in c["compatibilityOverview"]
    ]))
    a("")
    a("### 7.1 逐平台说明")
    a("")
    for x in c["compatibilityOverview"]:
        a(f"- **{x['name']}**：{x['note'] or '无额外说明'}")
    a("")
    a("## 8. 平台特色参考（72 条 Hxx）")
    a("")
    a("平台特色是**平台级参考**，不是 72 个独立可调用能力。除 H06/H08/H09/H13（E4 直接覆盖的 Obsidian 特性：属性、相对路径、双链、增量）为 `REAL_CORE_FLOW_VERIFIED` 外，其余 68 条为 `PARTIAL_HISTORICAL`（平台级历史矩阵 import/export PARTIAL，当前候选未复验）。")
    a("")
    a(md_table(["ID", "平台特色", "落点", "状态", "说明"], [
        [e["id"], e["label"], e["landingPage"], f"`{e['status']}`", e["notes"]]
        for e in c["entries"] if e["source"] == "平台特色"
    ]))
    a("")
    a("## 9. 调研补充（20）、蓝图交叉项（13）与教学情境（11）")
    a("")
    a("### 9.1 调研补充 NEW-xx")
    a("")
    a(md_table(["ID", "条目", "落点", "状态", "actualBackendSurface", "说明"], [
        [e["id"], e["label"], e["landingPage"], f"`{e['status']}`", e["actualBackendSurface"] if len(e["actualBackendSurface"]) < 160 else e["actualBackendSurface"][:157] + "…", e["notes"]]
        for e in c["entries"] if e["source"] == "调研补充"
    ]))
    a("")
    a("### 9.2 蓝图交叉项 / 教学情境（仅设计参考，无后端实现）")
    a("")
    a(md_table(["ID", "条目", "落点", "状态"], [
        [e["id"], e["label"], e["landingPage"], f"`{e['status']}`"]
        for e in c["entries"] if e["source"] in ("蓝图交叉项", "教学情境")
    ]))
    a("")
    a("## 10. 未来扩展 F01–F26（主合同入口）")
    a("")
    a("**全部 `FUTURE_PLANNED`，全部 false。** 后端逐项合同见 [AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.md](AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.md) / `.json`；当前没有任何 F 专用端点。")
    a("")
    a(md_table(["ID", "能力", "落点", "槽（拟）", "类型（拟）", "状态"], [
        [e["id"], e["label"], e["landingPage"], FUTURE_BY_ID[e["id"]]["slot"], FUTURE_BY_ID[e["id"]]["kind"], f"`{e['status']}`"]
        for e in c["entries"] if e["source"] == "未来扩展"
    ]))
    a("")
    a("## 11. 不能据此做的声明")
    a("")
    for b in c["boundaries"]:
        a(f"- {b}")
    a("")
    a("## 12. 未解决 / 需 DOT 或后续开发接入")
    a("")
    for u in c["unresolved"]:
        a(f"- {u}")
    a("- 本文件没有修改共享的 `AAOS-AUTHORITY-ROUTES.json` 或 `PROJECT_CURRENT.md`；建议由 Lead 统一登记本合同与 future 合同，避免与前端交接冲突。")
    a("- DOT 只可按本合同状态呈现：`REAL/PARTIAL` 仅指合成/限定范围证据；`ROUTE_REGISTERED_BACKEND_UNVERIFIED` 不得显示为已通过；`NOT_EXECUTED`/`NOT_IMPLEMENTED`/`DESIGN_REFERENCE_ONLY`/`FUTURE_PLANNED` 不得显示为可执行或已接入。")
    a("")
    a("## 附录 A：535 条逐项索引")
    a("")
    a("完整字段（requests/responses/schema/auth/persistence/tests）在 JSON；本表保证 535 条全部可见。")
    a("")
    a(md_table(["ID", "能力", "落点", "source", "状态", "后端面状态", "证据范围"], [
        [e["id"], e["label"], e["landingPage"], e["source"], f"`{e['status']}`", f"`{e['backendSurface']['surfaceStatus']}`", e["evidenceScope"]]
        for e in c["entries"]
    ]))
    a("")
    return "\n".join(lines)


def render_future_md(f: dict) -> str:
    lines = []
    a = lines.append
    a("# AAOS 未来扩展（F01–F26）后端接入合同")
    a("")
    a(f"> 生成文件（`scripts/maintenance/generate_backend_capability_contract.py`）；as_of: {f['as_of']}；candidate: `{f['candidate']}`；"
      f"前端交接: `{f['frontend_handoff_commit']}`；schema: `{f['schema']}`。**不要手改。**")
    a("")
    a("## 0. 结论")
    a("")
    for n in f["nonClaims"]:
        a(f"- {n}")
    a(f"- 合计 {f['summary']['total']} 项；状态 `FUTURE_PLANNED`；integrated/installed/enabled/authorized/ui_action_allowed 全为 false。")
    a("- 逐项字段与测试要求见同目录 JSON；本文档给出人类可读摘要。")
    a("")
    a("## 1. 当前后端真实能力（存在什么、不存在什么）")
    a("")
    for x in f["currentBackendFacts"]:
        a(f"- {x}")
    a("")
    a("## 2. Core 拒绝协议（基于现有真实 envelope/码）")
    a("")
    a(f"> {f['rejectionProtocol']['plannedRejectClassRule']}")
    a("")
    a(md_table(["现有合同", "文件/行", "HTTP", "真实码", "形状"], [
        [x["name"], x["ref"], "/".join(map(str, x["http"])), "、".join(x["codes"]), x["shape"]]
        for x in f["rejectionProtocol"]["currentEnvelopeRefs"]
    ]))
    a("")
    a("现有可复用状态映射：")
    for x in f["rejectionProtocol"]["existingReusableStatusMapping"]:
        a(f"- {x}")
    a("")
    a(f"**F 具体拒绝码：全部拟/待实现（`{f['rejectionProtocol']['plannedRejectImplementationStatus']}`）**；当前没有 F 端点，不声明任何新 HTTP 码已存在。拒绝时不得写 SQLite/CAS、不得产生成功回执。")
    a("")
    a("## 3. 未来 extension manifest 字段合同（拟）")
    a("")
    a("### 3.1 当前只读 manifest 的真实约束（不是 F 的准入）")
    a("")
    m = f["currentExtensionManifestContract"]
    a(f"- 只读路由：{'、'.join(m['readOnlyRoutes'])}；handler：`{m['handlersRef']}`；schema：`{m['schemaRef']}`。")
    a(f"- `kind` 仅 `{m['kindEnum']}`；`extension_id` 正则 `{m['extensionIdPattern']}`；`manifest_version={m['manifestVersion']}`；publisher 常量 `{m['publisherConst']}`；version 模式 `{m['versionPattern']}`。")
    a(f"- `apiRange`：`{m['apiRange']['minimum']}` ≤ api < `{m['apiRange']['maximum_exclusive']}`（依据：{m['apiRange']['basis']}）。")
    a(f"- 权限常量：`grants_execution=false`、`grants_knowledge_acceptance=false`、`canonical_writer=rust_core_only`、network/destinations/cost=`NOT_DECLARED_PER_ROUTE`；`execution_verified=false`、`health_observed=false`；`license.review=UNVERIFIED`。")
    a(f"- 登记端点：**无**；安装/启停/卸载/升级端点：**无**；槽注册表：**无**（`slotRegistry={m['slotRegistry']}`）。")
    a(f"- 现有拒绝码（`admission_code`）：{', '.join(m['existingAdmissionCodes'])}；detail 未准入为 409 `EXTENSION_NOT_ADMITTED`，未知 id 为 404 纯文本。")
    a("")
    a("### 3.2 F01–F26 拟 manifest 字段（全部 `PROPOSED_NOT_IMPLEMENTED`）")
    a("")
    a("字段清单：" + "、".join(f"`{x}`" for x in f["plannedManifestContract"]["fields"]))
    a("")
    a("- " + f["plannedManifestContract"]["identityRule"])
    a("- 准入规则（拟）：" + "；".join(f["plannedManifestContract"]["admissionRulesPlanned"]))
    a("- 当前 `currentCanAdmitF=false`；每个 item 的 `manifestPlanned` 给出 extensionId(F 编号)、kind、semver/publisher/source/license（待冻结/UNVERIFIED）、apiRange（当前 host 0.1.0–0.2.0，接入时复核）、host、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。")
    a("")
    a("## 4. 启停、卸载、失败降级、迁移/回滚")
    a("")
    a(f"- 启停：{f['plannedLifecycle']['enableDisable']}")
    a(f"- 卸载：{f['plannedLifecycle']['uninstall']}")
    a(f"- 失败降级：{f['plannedLifecycle']['failureFallback']}")
    a(f"- 迁移/回滚：{f['plannedLifecycle']['migrationRollback']}")
    a(f"- 当前端点：{f['plannedLifecycle']['currentEndpoints']}")
    a("")
    a("## 5. 槽/对象/动作 schema（拟；当前无 slot registry）")
    a("")
    a(md_table(["槽", "落点页", "拟动作（PROPOSED）"], [
        [s["id"], s["landingPage"], "、".join(s["actions"])] for s in f["slotObjectActionContract"]["slots"]
    ]))
    a("")
    a("每个动作的拟 schema id 为 `archeaxis.future-action/<Fxx>/<action>/v1`，状态 `PROPOSED_NOT_IMPLEMENTED`。对象类型在该项 `slotObjectActionPlanned.objectTypesPlanned` 中列为拟对象+固定版本+来源/证据引用+回执。**这些不是现有 slot registry 或可点击按钮。**")
    a("")
    a("## 6. 测试要求")
    a("")
    for x in f["testRequirements"]:
        a(f"- {x}")
    a("")
    a("## 7. F01–F26 逐项后端合同")
    a("")
    for it in f["items"]:
        a(f"### {it['id']} {it['label']}")
        a("")
        a(f"- 状态：`{it['status']}` / `{it['current_state']}`；原边界 `{it['original_boundary']}`；优先级 `{it['priority']}`；落点 {it['landing_page']} {it['landing_page_title']}。")
        a(f"- 标志：integrated={'false' if not it['integrated'] else 'TRUE'}；installed={'false' if not it['installed'] else 'TRUE'}；enabled={'false' if not it['enabled'] else 'TRUE'}；authorized={'false' if not it['authorized'] else 'TRUE'}；ui_action_allowed={'false' if not it['ui_action_allowed'] else 'TRUE'}。")
        a(f"- 槽（拟）：`{it['slot']}`；拟类型：{it['kindPlanned']}；候选：{it['candidates']}。")
        a(f"- 拟入口：{it['entryPlanned']['renderCondition']}；当前 `{it['entryPlanned']['current']}`。")
        a(f"- 权限/授权对象：{it['permissionsPlanned']['basis']} 授权对象={('、'.join(it['permissionsPlanned']['authorizationObjectsPlanned']))}；网络目的地={it['permissionsPlanned']['networkDestinationsPlanned']}；`grants_execution=false`、`grants_knowledge_acceptance=false`。")
        a(f"- 启停：{it['enableDisablePlanned']['planned']}（当前：{it['enableDisablePlanned']['current']}；拟端点状态 {it['enableDisablePlanned']['plannedEndpointStatus']}）。")
        a(f"- 失败降级：{it['failureFallback']}")
        a(f"- 卸载：{it['uninstallPlanned']}")
        a(f"- 迁移/回滚：{it['dataMigrationRollbackPlanned']}")
        a(f"- 拟 manifest：extensionId=`{it['manifestPlanned']['extensionIdPlanned']}`、kind=`{it['manifestPlanned']['kindPlanned']}`、apiRange={it['manifestPlanned']['apiRangePlanned']['minimum']}–{it['manifestPlanned']['apiRangePlanned']['maximum_exclusive']}（currentSchemaCanAdmit={it['manifestPlanned']['currentSchemaCanAdmit']}）；objectTypes（拟）={'；'.join(it['manifestPlanned']['objectTypesPlanned'])}；动作（拟）={'；'.join(a['action'] + '→' + a['schemaIdPlanned'] for a in it['manifestPlanned']['actionSchemasPlanned'])}。")
        a(f"- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：{', '.join(it['coreReject']['plannedRejectClasses'])}；拒绝不写库、不产生成功回执。")
        a(f"- 验收：{it['acceptance']['handoffAcceptance']}；当前 `{it['acceptance']['currentStatus']}`。")
        a("- 测试要求：")
        for x in it["acceptance"]["testRequirements"]:
            a(f"  - {x}")
        a("- 不声明：" + "；".join(it["notClaimed"]))
        a("")
    a("## 8. 接入前清单（前置条件；当前未满足）")
    a("")
    a("1. 明确 F 项的 final manifest schema（扩展当前 worker-only schema）与版本/宿主/API range；冻结 extensionId=F 编号规则。")
    a("2. 设计并实现受限登记/准入入口（当前没有 HTTP 注册端点），复用 EXT_* 准入拒绝与审计；不得伪造 manifest。")
    a("3. 设计 slot/object/action schema 与现有页面对象级集成边界；不新增一级导航或第二桌面壳。")
    a("4. 设计启停/卸载/权限/外发/预算/回滚合同，映射到现有 Core 信封与错误码；所有未实现新码标拟。")
    a("5. 逐项补齐真实 Core e2e、负向拒绝、失败降级、迁移回滚与审计回执；不以 mock 或候选比较代替。")
    a("6. 按 SUP-045/046/047 与唯一执行记录逐项取证；在完成前保持所有 false。")
    a("")
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Validation, CLI.
# ---------------------------------------------------------------------------

def _ref_path(ref: str) -> str:
    ref = ref.strip()
    ref = ref.split("#", 1)[0]
    ref = re.sub(r":\d+(?:-\d+)?$", "", ref)
    return ref


def _check_refs(root: Path, contract: dict, future: dict) -> list[str]:
    errors = []
    checked = 0

    def chk(ref: str, where: str):
        nonlocal checked
        rel = _ref_path(ref)
        if not rel:
            return
        if rel in {CAP_MD_REL, CAP_JSON_REL, CAP_CSV_REL, FUTURE_MD_REL, FUTURE_JSON_REL}:
            return  # generated sibling outputs are checked by --check itself
        checked += 1
        # Validate source/test/schema refs against the generator's checkout.  A `--root`
        # clean-tree copy in tests contains only tracked inputs + generated outputs, so it
        # intentionally has no crates/tests/scripts tree; a real clean checkout does.
        if not (REPO_ROOT / rel).exists():
            errors.append(f"{where}: referenced path not found: {rel} (from {ref!r})")

    for e in contract["entries"]:
        for t in e["acceptance"]["tests"]:
            chk(t, f"entry {e['id']} tests")
        for r in e["backendSurface"]["sourceRefs"]:
            chk(r, f"entry {e['id']} sourceRefs")
        for r in e["backendSurface"]["scripts"]:
            chk(r, f"entry {e['id']} scripts")
        for r in e["dataContract"]["schemaRefs"]:
            chk(r, f"entry {e['id']} schemaRefs")
    for p in contract["compatibilityOverview"]:
        for a in p["adapters"]:
            chk(a, f"platform {p['platformKey']} adapters")
    return errors


def validate_contract(contract: dict, future: dict, root: Path) -> None:
    errors = []
    entries = contract["entries"]
    if len(entries) != 535:
        errors.append(f"expected 535 entries, got {len(entries)}")
    ids = [e["id"] for e in entries]
    if len(set(ids)) != len(ids):
        errors.append("duplicate entry ids")
    required_str = ["id", "label", "source", "businessFamily", "landingPage", "landingPageTitle", "status", "statusMeaning", "evidenceScope", "actualBackendSurface", "persistence", "notes"]
    for e in entries:
        for k in required_str:
            if not isinstance(e.get(k), str) or not e[k].strip():
                errors.append(f"{e.get('id')}: missing/empty {k}")
        for k in ["backendSurface", "dataContract", "authorization", "acceptance"]:
            if not isinstance(e.get(k), dict) or not e[k]:
                errors.append(f"{e.get('id')}: missing {k}")
        for k in ["request", "response"]:
            if not e["dataContract"].get(k, "").strip():
                errors.append(f"{e.get('id')}: empty dataContract.{k}")
        if not e["dataContract"].get("schemaRefs"):
            errors.append(f"{e.get('id')}: empty schemaRefs")
        if not e["authorization"].get("authentication", "").strip() or not e["authorization"].get("rejections"):
            errors.append(f"{e.get('id')}: incomplete authorization")
        if not e["acceptance"].get("caveat", "").strip():
            errors.append(f"{e.get('id')}: empty acceptance caveat")
        if e["status"] not in STATUS_DEFINITIONS:
            errors.append(f"{e.get('id')}: bad status {e['status']}")
        if e["status"] == "CALLABLE":
            errors.append(f"{e.get('id')}: CALLABLE status is forbidden")
        if e.get("independentlyAccepted") is not False:
            errors.append(f"{e.get('id')}: independentlyAccepted must be false")
        bs = e["backendSurface"]
        if bs.get("surfaceStatus") not in SURFACE_DEFINITIONS:
            errors.append(f"{e.get('id')}: bad surfaceStatus")
        if bs["surfaceStatus"] == "NOT_PROVEN":
            if e["actualBackendSurface"] != "NOT_PROVEN":
                errors.append(f"{e.get('id')}: NOT_PROVEN surface must use actualBackendSurface=NOT_PROVEN")
        else:
            if e["actualBackendSurface"] == "NOT_PROVEN":
                errors.append(f"{e.get('id')}: non-NOT_PROVEN surface has NOT_PROVEN actualBackendSurface")
        expected = SURFACE_BY_STATUS.get(e["status"])
        if expected and bs["surfaceStatus"] != expected:
            errors.append(f"{e.get('id')}: surfaceStatus {bs['surfaceStatus']} != {expected} for {e['status']}")

    # coverage arithmetic
    cov = contract["coverage"]
    actual_status = {}
    actual_surface = {}
    for e in entries:
        actual_status[e["status"]] = actual_status.get(e["status"], 0) + 1
        actual_surface[e["backendSurface"]["surfaceStatus"]] = actual_surface.get(e["backendSurface"]["surfaceStatus"], 0) + 1
    if actual_status != cov["statusCounts"]:
        errors.append(f"statusCounts drift: declared={cov['statusCounts']} actual={actual_status}")
    if sum(cov["statusCounts"].values()) != 535:
        errors.append("statusCounts do not sum to 535")
    if actual_surface != {k: v for k, v in cov["surfaceStatusCounts"].items() if v}:
        errors.append(f"surfaceStatusCounts drift: declared={cov['surfaceStatusCounts']} actual={actual_surface}")
    if cov["callableStatusPresent"] is not False or cov["independentlyAcceptedLeaves"] != 0:
        errors.append("callable/independent acceptance flags must be false/0")
    if cov["realCoreFlowVerified"] + cov["partialCoreFlowVerified"] >= 535:
        errors.append("real/partial flow cannot cover all 535")
    if cov["notProvenSurface"] <= 0:
        errors.append("notProvenSurface must be > 0")
    if cov["futurePlanned"] != 26:
        errors.append("futurePlanned must be 26")

    # future coverage / honesty
    fitems = future["items"]
    if [i["id"] for i in fitems] != FUTURE_IDS:
        errors.append("future items must be exactly F01..F26 in order")
    for it in fitems:
        for k in ("integrated", "installed", "enabled", "authorized", "ui_action_allowed"):
            if it.get(k) is not False:
                errors.append(f"{it['id']}: {k} must be false")
        if it.get("current_state") != "PLANNED_NOT_INTEGRATED":
            errors.append(f"{it['id']}: current_state must be PLANNED_NOT_INTEGRATED")
        if it.get("status") != "FUTURE_PLANNED":
            errors.append(f"{it['id']}: status must be FUTURE_PLANNED")
        if not it.get("manifestPlanned") or not it.get("permissionsPlanned") or not it.get("coreReject") or not it.get("acceptance"):
            errors.append(f"{it['id']}: missing backend contract block")
        if it["coreReject"].get("noSpecificHttpCodeClaimed") is not True:
            errors.append(f"{it['id']}: must not claim specific unimplemented HTTP codes")
        if it["coreReject"].get("plannedRejectImplementationStatus") != "PLANNED_NOT_IMPLEMENTED":
            errors.append(f"{it['id']}: planned rejects must be PLANNED_NOT_IMPLEMENTED")
    # no true integration flags anywhere in either JSON document
    def walk(obj, path=""):
        if isinstance(obj, dict):
            for k, v in obj.items():
                if k in ("integrated", "installed", "enabled", "authorized", "ui_action_allowed") and v is True:
                    errors.append(f"forbidden true flag {path}.{k}")
                if k in ("grants_execution", "grants_knowledge_acceptance") and v is True:
                    errors.append(f"forbidden true grant {path}.{k}")
                walk(v, f"{path}.{k}")
        elif isinstance(obj, list):
            for i, v in enumerate(obj):
                walk(v, f"{path}[{i}]")
    walk(contract, "contract")
    walk(future, "future")

    # reference existence
    errors.extend(_check_refs(root, contract, future))

    if errors:
        raise SystemExit("validation failed:\n" + "\n".join(errors[:80]))


def _json_text(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=False) + "\n"


def _csv_text(contract: dict) -> str:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["id", "label", "source", "family_id", "family_declaration", "landing_page", "status", "evidence_scope", "surface_status", "actual_backend_surface", "evidence_runs", "tests", "notes"])
    for e in contract["entries"]:
        w.writerow([
            e["id"], e["label"], e["source"], e["familyId"] or "", e["familyDeclaration"] or "",
            e["landingPage"], e["status"], e["evidenceScope"], e["backendSurface"]["surfaceStatus"],
            e["actualBackendSurface"],
            ";".join(e["acceptance"]["evidenceRuns"]),
            ";".join(e["acceptance"]["tests"]),
            e["notes"],
        ])
    return buf.getvalue()


def render_outputs(root: Path):
    contract, _raw_matrix = build_capability_contract(root)
    future = build_future_contract(root)
    validate_contract(contract, future, root)
    files = {
        CAP_JSON_REL: _json_text(contract),
        CAP_MD_REL: render_capability_md(contract) + "\n",
        CAP_CSV_REL: _csv_text(contract),
        FUTURE_JSON_REL: _json_text(future),
        FUTURE_MD_REL: render_future_md(future) + "\n",
    }
    return contract, future, files


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Generate/check AAOS backend capability + future extension contracts.")
    parser.add_argument("--check", action="store_true", help="fail if generated outputs differ from tracked files")
    parser.add_argument("--generate", action="store_true", help="write outputs (default when --check is absent)")
    parser.add_argument("--root", default=str(REPO_ROOT), help="repository/clean-tree root (default: repo root)")
    args = parser.parse_args(argv)
    root = Path(args.root).resolve()
    try:
        contract, future, files = render_outputs(root)
    except SystemExit as exc:
        print(str(exc), file=sys.stderr)
        return 1
    if args.check:
        stale = []
        for rel, content in files.items():
            path = root / rel
            if not path.exists():
                stale.append(f"MISSING {rel}")
            elif path.read_text(encoding="utf-8") != content:
                stale.append(f"STALE {rel}")
        if stale:
            print("backend contract check: FAIL")
            for s in stale:
                print("  " + s)
            print("run: python -B scripts/maintenance/generate_backend_capability_contract.py")
            return 1
        cov = contract["coverage"]
        print("backend contract check: PASS")
        print(f"  entries={cov['totalEntries']} unique={cov['uniqueIds']} future={cov['futureItems']}")
        print("  statusCounts=" + json.dumps(cov["statusCounts"], ensure_ascii=False))
        print("  surfaceStatusCounts=" + json.dumps(cov["surfaceStatusCounts"], ensure_ascii=False))
        return 0
    for rel, content in files.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")
        print(f"wrote {rel} ({len(content.encode('utf-8'))} bytes)")
    cov = contract["coverage"]
    print(f"entries={cov['totalEntries']} unique={cov['uniqueIds']} future={cov['futureItems']}")
    print("statusCounts=" + json.dumps(cov["statusCounts"], ensure_ascii=False))
    print("surfaceStatusCounts=" + json.dumps(cov["surfaceStatusCounts"], ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
