# AAOS 后端能力与接口合同（535 条）

> 生成文件（`scripts/maintenance/generate_backend_capability_contract.py`）；as_of: 2026-12-27；candidate: `31defbdfc5ca9230dd176f73a05ed413f3c31380`；前端交接: `318643c01a62a98ff72f5db02df3b80849f4a5b8`；schema: `aaos.backend-capability-contract/v1`。
> 同目录 JSON 为逐条机器可读合同；本文件是所有条目的人类可读索引与族/页共享合同。**不要手改**；修改生成器后重跑。

## 0. 结论与非声明

- 覆盖 **535** 个唯一能力 ID（535 unique）。状态计数：`REAL_CORE_FLOW_VERIFIED`=32；`PARTIAL_CORE_FLOW_VERIFIED`=35；`ROUTE_REGISTERED_BACKEND_UNVERIFIED`=59；`PARTIAL_HISTORICAL`=184；`NOT_EXECUTED`=81；`FAMILY_DECLARATION_ONLY`=17；`NOT_IMPLEMENTED`=55；`DESIGN_REFERENCE_ONLY`=24；`FUTURE_PLANNED`=26；`PAGE_ROUTE_ONLY`=22。
- **没有任何条目标记为 `CALLABLE`**；本文件不把 535 条全部写成可调用。`REAL_CORE_FLOW_VERIFIED=32`、`PARTIAL_CORE_FLOW_VERIFIED=35`、`ROUTE_REGISTERED_BACKEND_UNVERIFIED=59`、`NOT_PROVEN` 面=203、`FUTURE_PLANNED=26`。
- **F01–F26 全部 `FUTURE_PLANNED`**；`integrated/installed/enabled/authorized` 与 `ui_action_allowed` 全部为 false；详见 [AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT](AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.md)。
- 每条都有 `evidenceScope` 且 `independentlyAccepted=false`：**族级/页级/平台级/方向级证据不等于叶能力独立验收**。
- E1/E2/E3 是真实 Core 进程 HTTP + **合成夹具**（E3 上游评分为本地合成夹具）；E4 是真实文件 + release Core，**Obsidian 应用未启动**；均非真实模型/真人/安装候选/Owner 验收。
- E4 候选绑定 `88593db`；当前分支 HEAD `31defbdf` 相对其仅修改 `tests/` 5 个文件；E1–E3 绑定 `31defbdf`。
- 本文档不新增任务权限、不改鉴权、不实现端点、不调用真实模型/网络外发。

## 1. 真实证据登记（E1–E4）

### E1 · backend-e2e-seven-1227

- 标题：七角色后端旅程（sythetic fixtures）；状态：`PASS_BACKEND_SYNTHETIC_WITH_GAPS`；证据级别：`REAL_CORE_PROCESS_HTTP_SYNTHETIC_FIXTURES`
- 路径（本地保留，非生成输入）：`.project-local/runs/be268a2d33/backend-e2e-seven-1227`；receipt：`.project-local/runs/be268a2d33/backend-e2e-seven-1227/artifacts/seven-role-receipt.json`
- 脚本：`scripts/ci/seven_role_backend_journey.py`；源提交：`31defbdfc5ca9230dd176f73a05ed413f3c31380`
- 边界：真实 Rust Core release 进程 + 真实 HTTP + 合成夹具；machine answer/review 为确定性夹具，不是真实模型或真人；不是 Tauri 宿主、不是安装候选、不是 Owner 验收。科学家角色 PASS_BACKEND_SYNTHETIC_WITH_GAPS。
- 证明：
  - POST /api/v1/imports + POST /api/v1/jobs + POST /jobs/{id}/executions + GET job/transform 的 text/CSV/canvas 转换与读回
  - knowledge from-transform / from-research-transform / review-decisions / review/versioned 与 machine 403 拒绝
  - documents create/draft/versions/restore/export?format=canvas 与 stale 409、未知版本 404
  - learning references/assessment/reviews（FSRS、重放、冲突）/state/events
  - machine answers/corrections/retests、rubrics/evaluations、ai/assets 与 context packets、context grant 撤销后 403
  - anchors create/resolve、CSV 独立复算（驱动侧）、重启后 28 个探针等值
- 限制：
  - model answer 与 review 是合成夹具；无真实模型调用或真人判断
  - 未覆盖 PDF/OCR/Office/HTML/ASR/media 等 worker 路由，未覆盖 OpenMAIC 课程生成、公共研究 worker、benchmark、extensions 读回
  - 不是逐叶能力验收：多数条目为族级聚合映射

### E2 · backend-e2e-reading-1227

- 标题：固定阅读与格式/模型提供方旅程；状态：`LOCAL_PASS / ok True / steps 70`；证据级别：`REAL_CORE_PROCESS_HTTP_SYNTHETIC_FIXTURES`
- 路径（本地保留，非生成输入）：`.project-local/runs/be268a2d33/backend-e2e-reading-1227`；receipt：`.project-local/runs/be268a2d33/backend-e2e-reading-1227/artifacts/fixed-reading.json`
- 脚本：`scripts/ci/real_core_fixed_reading_journey.py`；源提交：`31defbdfc5ca9230dd176f73a05ed413f3c31380`
- 边界：真实 Core + Python worker；合成数据；无原生 UI、无外发调用；DOT 审计夹具。
- 证明：
  - GET /model-providers、POST /model-providers/resolve（purpose answer/embedding/speech × lane fast/deep；未初始化 503 MODEL_CONFIGURATION_UNAVAILABLE，初始化后 200；authorization NOT_GRANTED、execution NOT_WIRED、real_calls 0）
  - ODS 与 SRT 真实 text-worker 转换、loss_report 读回、原始原件读回、锚点创建/解析（含格式位置与时间定位）
  - GET/PUT /reading-place（human 可用，machine 403；422/409 拒绝与恢复）
  - documents create/draft/versions（stale 409、未知版本 404、历史 V1 保留）
  - 重启读回；fresh registry zero commits（无工作区副作用）
- 限制：
  - 未调用真实模型/未验证外部 provider 执行（resolve 只是 plan-only）
  - ODS 只代表 ODF 一个小切片；未覆盖旧 Office/MHTML、PDF、OCR、ASR、视频
  - 不产生逐叶能力验收

### E3 · backend-e2e-grading-1227

- 标题：练习导入、评分纪律与备份恢复旅程；状态：`LOCAL_PASS（journey exit 0）`；证据级别：`REAL_CORE_PROCESS_HTTP_SYNTHETIC_FIXTURES（本地 upstream worker 观测）`
- 路径（本地保留，非生成输入）：`.project-local/runs/be268a2d33/backend-e2e-grading-1227`；receipt：`.project-local/runs/be268a2d33/backend-e2e-grading-1227/artifacts/journey.json`
- 脚本：`scripts/ci/real_core_grading_journey.py`；源提交：`31defbdfc5ca9230dd176f73a05ed413f3c31380`
- 边界：真实 Core + 本地合成 upstream 评分夹具；非真实 DeepTutor 上游/模型；不是真人学习或独立掌握验收。
- 证明：
  - deeptutor practice import（200）、version-bound provider material grants（201）、activity/attempt（201/201）、practice-grade（201，provider_correct true，local_upstream_worker_observation）
  - machine 凭据在评分路由 403、未知 activity 404、超限 body 413
  - activity 读回 disposition=COMPLETED；重启后读回；同事件重放 duplicate=true；stale DISPATCHED 启动期清算为 UNKNOWN；显式 reconcile
  - live workspace backup 201、重启后 backups list 200、restore preview 200、maintenance restore 到独立库 exit 0、恢复后 Core 读回 material document 200
- 限制：
  - upstream 评分为本地合成夹具，不是真实模型/老师/掌握证据
  - 未覆盖 OpenMAIC 课程生成/渲染；未覆盖真实模型练习生成

### E4 · b05-obsidian-01

- 标题：Obsidian Vault 真实往返 / 外部改写 / 增量同步；状态：`ok true / checks_passed 219 / check_count 219`；证据级别：`REAL_CORE_PROCESS_AND_REAL_FILES; Obsidian application NOT launched; synthetic real files`
- 路径（本地保留，非生成输入）：`_AAOS-Final-Verify-20261226/e2e-20261227/b05-obsidian-01（外部验证根，仓库同级 _AAOS-Final-Verify-20261226）`；receipt：`_AAOS-Final-Verify-20261226/e2e-20261227/b05-obsidian-01/result.json`
- 脚本：`scripts/ingest/obsidian_vault.py + scripts/ingest/obsidian_sync.py（CLI，跑在 88593db 的 release Core 上）`；源提交：`88593db3d84934e68e2ca112923f530370e81031`
- 边界：真实 release Core + 真实文件 + 外部改写模拟；Obsidian 应用未启动；方向列表 external_aaos_external、aaos_external_aaos、incremental_sync；import/export receipts 也在该 run 中产生。候选绑定 88593db3（当前分支 HEAD 31defbdf 相对它仅改 tests/ 5 个文件）。
- 证明：
  - Vault 导入：9 成员→8 note documents + excludes .obsidian；相对路径/同名目录/附件、Wikilink 解析与未解决引用、Obsidian 属性类型保留
  - 外部改写（A/同名.md、B/同名.md、研究/中文数学.md 等）后回读/冲突/重命名移动见证；AAOS 轮次修改后导出
  - 增量同步 cursor、幂等重复、重命名保留文档 ID、冲突记录 last common bytes；workerless Core 无 job 路由时 first/second sync unchanged
  - 导出重建属性类型注册表；fresh import 后文档/链接/属性再次解析；219/219 checks
- 限制：
  - 方向列表只列 external_aaos_external/aaos_external_aaos/incremental_sync；import/export 作为该往返的一部分被实际执行，但 direction 数组未单列，仍为 PARTIAL_HISTORICAL，不升格当前方向 REAL
  - Obsidian 应用未启动；不是安装候选/Owner 验收；候选为 88593db 而非当前 HEAD（仅测试差异）
  - Bases/标签视图/embed 等平台特色未逐项覆盖；仅作为平台级/特性级引用

## 2. 状态、证据范围与后端面状态

| 状态 | 含义 | 条数 |
| --- | --- | --- |
| `REAL_CORE_FLOW_VERIFIED` | 当前分支线真实 Core 进程 HTTP 端到端（合成夹具）覆盖了该条目的核心路径；叶子项按 LEAF 范围计，族/页/平台聚合项只按 FAMILY_AGGREGATE/PAGE_LEVEL/PLATFORM_LEVEL 计，不等于该叶独立验收。 | 32 |
| `PARTIAL_CORE_FLOW_VERIFIED` | 端到端证据只覆盖该条目的一部分子路径、平台或形态；其余部分仅有代码注册或没有证据，不能外推为整个条目通过。 | 35 |
| `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | 当前源码确实注册了 route/handler、Core 命令、worker 或持久化表；本次证据集没有跑通该条目的端到端流程，运行资格未验证（不等于不可调用，须按登录令牌、actor、能力开关和对象状态调用）。 | 59 |
| `PARTIAL_HISTORICAL` | 只有 AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json 记录的历史兼容证据（方向状态 PARTIAL，绑定各自历史候选/日期），当前候选未复验；适配器脚本存在。 | 184 |
| `NOT_EXECUTED` | 放置表 entryState=NOT_EXECUTED（兼容方向）或明确无执行证据；现有适配器/路由不证明本方向已实现或已验收，不得显示为可用。 | 81 |
| `FAMILY_DECLARATION_ONLY` | 能力族目录声明 core_native 或 worker_backed，但本叶未找到专属后端 route/worker/持久化证据；只能读作目录声明，不是运行证明。 | 17 |
| `NOT_IMPLEMENTED` | 能力族声明 not_implemented，或当前源码未找到对应后端面；不得调用、不得渲染成功或占位空按钮。 | 55 |
| `DESIGN_REFERENCE_ONLY` | 蓝图交叉项/教学情境等设计参考，无后端实现，不是可执行能力。 | 24 |
| `FUTURE_PLANNED` | F01–F26 规划项。integrated/installed/enabled/authorized 与 ui_action_allowed 全部 false；后端见 AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT。 | 26 |
| `PAGE_ROUTE_ONLY` | 页面职责项（UI-xx）；只列该页实际承载的页级后端接口与页级证据，不等于该页每条叶能力已独立验收。 | 22 |

| 后端面状态 | 含义 | 条数 |
| --- | --- | --- |
| `CURRENT_E2E_VERIFIED` | 有本轮真实 Core 端到端证据覆盖（LEAF 或明确标注的聚合范围）。 | 82 |
| `CODE_REGISTERED` | 当前源码/契约中存在真实 route、worker、脚本或表；运行未验证。 | 66 |
| `HISTORICAL_EVIDENCE_ONLY` | 只有兼容矩阵中的历史证据；当前候选未复验。 | 184 |
| `NOT_PROVEN` | 没有足够证据证明该条目的可调用后端面；不得推断存在接口。 | 203 |

| evidenceScope | 含义 | 条数 |
| --- | --- | --- |
| `LEAF` | 该条目的核心路径由点名 e2e 直接覆盖（仍为合成夹具，不等于真人/真实模型/安装验收）。 | 29 |
| `FAMILY_AGGREGATE` | 借同族共享后端面的族级证据映射；不是该叶独立验收。 | 85 |
| `PAGE_LEVEL` | 页面职责项；页级接口与页级证据，不是该页每条叶能力独立验收。 | 22 |
| `PLATFORM_LEVEL` | 平台特色/兼容方向；平台级历史或平台级 e2e 证据，不是具体特性独立验收。 | 92 |
| `DIRECTION_LEVEL` | 兼容方向级历史证据；不是叶级或当前候选验收。 | 104 |
| `NONE` | 无后端验收证据；仅声明/设计/未实现。 | 153 |
| `PLANNED` | F01–F26 规划；无当前执行。 | 26 |
| `DESIGN_REFERENCE` | 仅设计参考，无后端验收。 | 24 |

`actualBackendSurface` 若为 `NOT_PROVEN` 表示没有足够证据证明该条目的可调用后端面；不得推断接口存在。`ROUTE_REGISTERED_BACKEND_UNVERIFIED` 表示源码已注册 route/handler/worker/表，但本轮 e2e 未跑通，不等于不可调用，也不等于已验收。

## 3. 认证、错误与持久化的共同语义

- 每个请求（除 /api/v1/system/version 外）必须带恰好一个 x-archeaxis-launch-token；匹配 launch_token 时服务端派生 human，匹配 machine_token 时派生 machine；客户端 x-archeaxis-actor 被 Core 覆盖；任何 Origin 头 403；生产绑定仅 127.0.0.1 loopback。
- 错误体：认证中间件与 job 路由 JSON；其余旧路由多为纯文本（HTTP 合同 §5）；不能假设所有错误都有 JSON code。
  - 认证：{code,message,retryable:false}（crates/archeaxis-api/src/launch.rs:548-603）
  - job/runtime：{code,message,retryable}（crates/archeaxis-api/src/runtime/mod.rs:963-975）
  - 能力禁用 admission：archeaxis.job-admission-refusal/v1 或 {code,message,retryable:false}（runtime/mod.rs:1416-1428）
  - 能力设置不可读：archeaxis.capability-refusal/v1 AAK-CAP-002（capabilities.rs:493-504）
  - 扩展准入：archeaxis.extension-refusal/v1 EXTENSION_NOT_ADMITTED + admission_code（extensions.rs:892-914）
  - 公共研究拒绝：{reason_code,knowledge_admission:'not_executed'}（runtime/public_research.rs:6-9）
  - 可复现实验拒绝：AAK-EXP-00x + {code,error,message,written:false}（research_experiment.rs:37-52）
- 常见拒绝：401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human）；404：对象不存在或该 launch 形态未注册该路由；422：字段/大小/版本校验失败（旧路由多为纯文本）；409：冲突/幂等/stale 版本
- 持久化：Rust Core 是唯一 canonical SQLite/CAS 写者；存储声明 `SCHEMA_VERSION = 15`（`crates/archeaxis-store-sqlite/src/lib.rs`）；原件在 `workspace.sqlite.objects`；37 个基础表（另有 `research_experiment*` 等懒建表未列入 JSONL archive）。
- 所有 P0/P1 新路由的响应不应把候选/测量值当知识真值；`authority_effect=candidate_or_measurement_only`（job outputs）与 `model_call`/`response_origin`/`human_review_required` 标注必须保留。

## 4. 覆盖统计

| source | 条数 |
| --- | --- |
| 兼容方向 | 185 |
| 原始能力 | 186 |
| 平台特色 | 72 |
| 教学情境 | 11 |
| 未来扩展 | 26 |
| 蓝图交叉项 | 13 |
| 调研补充 | 20 |
| 页面职责 | 22 |

| 落点页 | 标题 | 条数 |
| --- | --- | --- |
| P13 | AI 知识与项目记忆 | 22 |
| P10 | 交付登记与版本 | 4 |
| P01 | 今日工作台 | 1 |
| P17 | 全部能力与未来蓝图 | 2 |
| GLOBAL-COLLAB | 协作与跨端（规划） | 12 |
| P04 | 双链与知识图谱 | 10 |
| P12 | 反馈与修订 | 4 |
| P22 | 受限任务与回执 | 8 |
| P06 | 学习路径 | 12 |
| P16 | 导入、导出与互通 | 231 |
| P08 | 教学需求 | 3 |
| P20 | 版本、来源与历史 | 6 |
| P21 | 画布与视觉表达 | 29 |
| P02 | 知识库 | 39 |
| P05 | 研究空间 | 44 |
| P19 | 系统与可靠性 | 25 |
| P14 | 纠正、评测与复测 | 7 |
| P11 | 练习与 Teach-back | 15 |
| P18 | 能力详情 | 1 |
| P09 | 表达方案审阅 | 3 |
| P07 | 课程与视觉教学 | 23 |
| P15 | 资源与扩展 | 10 |
| P03 | 阅读与编辑 | 24 |

| 能力族 | 名称 | 目录声明 | 叶数 | 状态分布 |
| --- | --- | --- | --- | --- |
| CAP-0010 | 原件资产与来源接入 | core_native | 8 | REAL_CORE_FLOW_VERIFIED=7；ROUTE_REGISTERED_BACKEND_UNVERIFIED=1 |
| CAP-0020 | 多格式转换 | worker_backed | 17 | REAL_CORE_FLOW_VERIFIED=6；PARTIAL_CORE_FLOW_VERIFIED=3；ROUTE_REGISTERED_BACKEND_UNVERIFIED=8 |
| CAP-0030 | 证据锚定与交叉核验 | worker_backed | 8 | REAL_CORE_FLOW_VERIFIED=3；ROUTE_REGISTERED_BACKEND_UNVERIFIED=4；FAMILY_DECLARATION_ONLY=1 |
| CAP-0040 | 人类深度学习系统 | core_native | 16 | REAL_CORE_FLOW_VERIFIED=1；PARTIAL_CORE_FLOW_VERIFIED=5；ROUTE_REGISTERED_BACKEND_UNVERIFIED=1；FAMILY_DECLARATION_ONLY=9 |
| CAP-0050 | AI 学习资产与受控调用 | worker_backed | 13 | REAL_CORE_FLOW_VERIFIED=1；PARTIAL_CORE_FLOW_VERIFIED=8；ROUTE_REGISTERED_BACKEND_UNVERIFIED=1；FAMILY_DECLARATION_ONLY=2；NOT_IMPLEMENTED=1 |
| CAP-0060 | LER 视觉教学与课件 | worker_backed | 14 | PARTIAL_CORE_FLOW_VERIFIED=1；ROUTE_REGISTERED_BACKEND_UNVERIFIED=11；NOT_IMPLEMENTED=2 |
| CAP-0070 | 动态解释与仿真 | not_implemented | 9 | REAL_CORE_FLOW_VERIFIED=1；ROUTE_REGISTERED_BACKEND_UNVERIFIED=4；NOT_IMPLEMENTED=4 |
| CAP-0080 | 空间记忆与沉浸学习 | not_implemented | 12 | NOT_IMPLEMENTED=12 |
| CAP-0090 | 研究、课程与项目工作空间 | core_native | 10 | PARTIAL_CORE_FLOW_VERIFIED=4；ROUTE_REGISTERED_BACKEND_UNVERIFIED=3；PARTIAL_HISTORICAL=1；NOT_IMPLEMENTED=2 |
| CAP-0100 | 开放互操作与生态适配器 | not_implemented | 19 | PARTIAL_CORE_FLOW_VERIFIED=3；ROUTE_REGISTERED_BACKEND_UNVERIFIED=2；PARTIAL_HISTORICAL=14 |
| CAP-0110 | 搜索、图谱与索引 | worker_backed | 12 | PARTIAL_CORE_FLOW_VERIFIED=3；ROUTE_REGISTERED_BACKEND_UNVERIFIED=6；NOT_IMPLEMENTED=3 |
| CAP-0120 | 桌面、平台与可选协作 | core_native | 9 | ROUTE_REGISTERED_BACKEND_UNVERIFIED=2；FAMILY_DECLARATION_ONLY=4；NOT_IMPLEMENTED=3 |
| CAP-0130 | 受限受控执行探索 | not_implemented | 10 | PARTIAL_CORE_FLOW_VERIFIED=1；ROUTE_REGISTERED_BACKEND_UNVERIFIED=4；FAMILY_DECLARATION_ONLY=1；NOT_IMPLEMENTED=4 |
| CAP-0140 | 备份、同步与发布 | core_native | 10 | REAL_CORE_FLOW_VERIFIED=2；PARTIAL_CORE_FLOW_VERIFIED=2；ROUTE_REGISTERED_BACKEND_UNVERIFIED=1；NOT_IMPLEMENTED=5 |
| CAP-0150 | 模型、Provider 与数据出境治理 | not_implemented | 10 | REAL_CORE_FLOW_VERIFIED=2；PARTIAL_CORE_FLOW_VERIFIED=3；ROUTE_REGISTERED_BACKEND_UNVERIFIED=2；NOT_IMPLEMENTED=3 |
| CAP-0160 | 可视化与空间学习表征 | not_implemented | 9 | REAL_CORE_FLOW_VERIFIED=1；ROUTE_REGISTERED_BACKEND_UNVERIFIED=4；NOT_IMPLEMENTED=4 |

## 5. 16 个原始能力族合同（186 条）

每族先列共享后端面；叶表逐条给出状态/证据范围。共享面映射不是叶级验收。

### CAP-0010 原件资产与来源接入（声明：`core_native`；01 收集与接入 / 08 本地记录与恢复；8 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | POST /api/v1/imports；POST /api/v1/jobs；POST /api/v1/jobs/:job_id/executions；GET /api/v1/jobs/:job_id；GET /api/v1/sources；GET /api/v1/sources/:source_id；GET /api/v1/sources/:source_id/original；POST /api/v1/knowledge-items/from-transform；GET /api/v1/documents；POST /api/v1/documents；GET /api/v1/documents/:document_id；PUT /api/v1/documents/:document_id/draft；GET /api/v1/documents/:document_id/versions/:version；POST /api/v1/documents/:document_id/restore |
| Core 命令 | source_import；sources_list；source_get；source_original；job_enqueue；job_execute；job_get；source_job_transform；knowledge_from_transform；documents_list；document_create；document_get；document_draft；document_version；document_restore |
| worker/脚本 | text.extract；document.detect |
| 持久化表 | sources；source_origins；transforms；jobs；job_attempts；documents；document_versions；workspace_meta |
| 请求 | POST /imports {name,content_base64,origin_kind?,origin_ref?,origin_name?,received_at?}（202 接收=受理，不等于转换）；POST /documents {title,editor_json,source_id?,source_revision?}；PUT draft {expected_version,editor_json}。 |
| 响应/数据结构 | Source/source_id + 原始 SHA；DocumentDto（稳定 block ID/版本/逻辑文本）；GET original 返回 bounded base64 + sha；200/201/202 之外：stale 409、未知版本 404、缺字段 422。 |
| 授权/拒绝 | 导入/读取/source original any token；documents 新建/draft/restore human-only；机器 actor 写入 403；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3；packages/contracts/v1/core-document.schema.json |
| 验收/测试 | E1；E2；E4；crates/archeaxis-api/tests/document_draft_loop.rs；crates/archeaxis-api/tests/document_pagination.rs；crates/archeaxis-api/tests/state_identity_restart.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0010#1 | 原件与指纹存储 | P16 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1/E2/E4 import→source original/SHA 读回；原件与指纹存储在本证据集有真实 Core 流程。 |
| CAP-0010#2 | 捕获与导入 | P16 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1/E2/E4 POST /imports→jobs；真实文件/Synthetic 夹具文本、ODS、SRT、Markdown 路径。P16 手机材料交接单独核验，不能从这里推定已验。 |
| CAP-0010#8 | 来源谱系 | P20 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 来源谱系没有独立 lineage API；由 source/document/job 链路与 GET 读回承载。本轮 e2e 未对谱系图作专门断言。 |
| CAP-0010#5 | 不可变版本 | P20 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1/E2 验证 document v1/v2 不可变、stale 409、未知版本 404、restore 造新版本。 |
| CAP-0010#6 | 原件与解释分开 | P03 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1/E2 原件（source original）与解释/文本（transform/document）分别读取，互不覆盖。 |
| CAP-0010#7 | 普通草稿先保存 | P03 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1/E2 PUT draft 200、stale 409；普通保存不依赖审阅或外部证据。 |
| CAP-0010#3 | 来源身份 | P20 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1/E2 source_id 在 transform/anchor/document 链路绑定并重启读回。 |
| CAP-0010#4 | 稳定对象编号 | P03 | `REAL_CORE_FLOW_VERIFIED` | LEAF | 文档/版本/知识 ID 由 Core 生成并在 Seven/Restart 后稳定读回（E1/E2）。 |

### CAP-0020 多格式转换（声明：`worker_backed`；02 阅读与内容加工 / 09 桌面与工作台；17 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | POST /api/v1/imports；POST /api/v1/jobs；POST /api/v1/jobs/:job_id/executions；GET /api/v1/jobs/:job_id；GET /api/v1/jobs/:job_id/outputs/:kind；GET /api/v1/sources/:source_id/jobs/:job_id/transform；GET /api/v1/sources/:source_id/jobs/:job_id/format-qualification；POST /api/v1/sources/:source_id/anchors；GET /api/v1/jobs/:job_id/quality |
| Core 命令 | job_enqueue；job_execute；job_get；job_output；job_execution_status；job_execution_cancel；source_job_transform；source_job_format_qualification；anchor_create；job_quality |
| worker/脚本 | text.extract（内建）；document.detect；pdf.extract；image.ocr；office.structure；html.structure；canvas.structure；archive.inventory；media.transcribe；media.video；media.probe；subtitles.structure；services/python-workers/document/worker_office.py；worker_light_formats.py |
| 持久化表 | sources；source_origins；jobs；job_attempts；job_outputs；transforms；anchors |
| 请求 | POST /jobs {job_id,kind,input_ref}；POST /jobs/:id/executions 需 idempotency-key + deadline_ms(1..300000)；输出读取 kind=text/document_structure/loss_report。 |
| 响应/数据结构 | job state queued/running/succeeded/failed/cancelled；outputs {content,metadata}（authority_effect=candidate_or_measurement_only）；loss_report 声明损失；transform 读回已存投影；格式资格记录逐源/逐 job。 |
| 授权/拒绝 | any token；执行仍受 capability enabled/注册路由/worker/拦截器约束；无 text_worker launch 时非内建 worker 路由不存在；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v1/loss-receipt.schema.json；packages/contracts/v1/format-execution-receipt.schema.json；packages/contracts/v1/file-format-qualification.schema.json；packages/contracts/v1/job-status.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；E2；crates/archeaxis-api/tests/file_format_qualification.rs；crates/archeaxis-api/tests/source_transform_readback.rs；crates/archeaxis-api/tests/contract_job_outputs.rs；crates/archeaxis-application/tests/pdf_job_end_to_end.rs；crates/archeaxis-application/tests/office_job_end_to_end.rs；crates/archeaxis-application/tests/ocr_job_end_to_end.rs；crates/archeaxis-application/tests/html_job_end_to_end.rs；crates/archeaxis-application/tests/canvas_subtitles_job_end_to_end.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0020#1 | TXT / Markdown | P16 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1/E2 文本、CSV、ODS、SRT、Markdown 通过真实 text.extract；Markdown 另见 E4。 |
| CAP-0020#2 | 文本PDF / 扫描PDF | P16 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | pdf.extract（document/worker_pdf.py）与定位器单测存在；本轮 e2e 未跑 PDF。 |
| CAP-0020#3 | 图片 / OCR | P16 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | image.ocr → vision/worker_ocr.py；解码/锚点单测见 ocr_locator_api.rs；本轮未跑。 |
| CAP-0020#4 | DOCX / PPTX / XLSX | P16 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | office.structure → document/worker_office.py（DOCX/PPTX/XLSX）；单测存在，本轮未跑。 |
| CAP-0020#5 | HTML / 网页 | P16 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | html.structure → web/worker_html.py；网页 fetch 不在生产 surface；本轮未跑。 |
| CAP-0020#6 | CSV / TSV | P16 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1 scientist 角色通过真实 text-worker 转换 CSV 数据集并读回；CSV 文本提取路径。 |
| CAP-0020#7 | JSON / JSONL / YAML / TOML / XML | P16 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | JSON/JSONL/YAML/TOML/XML 经 text.extract 路由；单测/格式资格存在；本轮未单独跑。 |
| CAP-0020#8 | JSON Canvas | P16 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1 designer 角色：canvas 源 import→文档 V1/V2→canvas 导出往返，保留未知字段。 |
| CAP-0020#9 | 音频 / ASR | P16 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | media.transcribe → media/worker_transcribe.py；dependency 声明存在；本轮未跑 ASR。 |
| CAP-0020#10 | 视频 / 字幕 / 抽帧 | P16 | `PARTIAL_CORE_FLOW_VERIFIED` | LEAF | E2 验证字幕 SRT 结构转换与时间锚点；视频解码/抽帧（media.video）仅代码注册，未验。 |
| CAP-0020#12 | EPUB / EML | P16 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | EPUB/EML 解析经文本/工件路径；单测在 application 测试中；本轮未跑。 |
| CAP-0020#13 | ZIP / TAR清点 | P16 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | archive.inventory → document/worker_archive.py；ZIP/TAR 清点/嵌套预算单测存在；本轮未跑。 |
| CAP-0020#14 | 旧Office / ODF / MHTML可选引擎 | P16 | `PARTIAL_CORE_FLOW_VERIFIED` | LEAF | E2 验证 ODS（ODF 轻格式）转换；旧 Office/MHTML 仅代码与单测，未验。 |
| CAP-0020#15 | 结构转换与锚点 | P16 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1/E2 真实结构转换 + 锚点创建/解析（text/时间/格式位置等）；E1 另验证 structure anchor 代码级。 |
| CAP-0020#16 | 转换损失与失败详情 | P16 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E2 outputs/loss_report 200 读回；E1 job 失败/成功状态与未完成 404；损失不静默。 |
| CAP-0020#11 | SRT / VTT | P03 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E2 真实 SRT 转换、loss_report 读回、时间定位/锚点解析 CURRENT。 |
| CAP-0020#17 | 冷启动与安装态 | P19 | `PARTIAL_CORE_FLOW_VERIFIED` | LEAF | E1 真实进程冷启/重启读回成立；安装态/发布态未验证，不能等同。 |

### CAP-0030 证据锚定与交叉核验（声明：`worker_backed`；02 识别 / 04 研究与核验；8 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | POST /api/v1/sources/:source_id/anchors；GET /api/v1/sources/:source_id/anchors；GET /api/v1/sources/:source_id/anchors/:anchor_id/resolve；GET /api/v1/evidence/anchors；POST /api/v1/knowledge-items/from-transform；POST /api/v1/knowledge-items/from-research-transform；POST /api/v1/documents/:document_id/checks；POST /api/v1/documents/:document_id/checks/execute；GET /api/v1/documents/:document_id/checks；POST /api/v1/knowledge-items/:id/review-decisions；POST /api/v1/knowledge/:id/review/versioned；GET /api/v1/knowledge-items/:id/qualification |
| Core 命令 | anchor_create；anchors_list；anchor_resolve；knowledge_from_transform；knowledge_from_research_transform；document_checks；document_check_record；document_check_execute；knowledge_review；knowledge_qualification |
| worker/脚本 | （文档检查按配置的 document-check 执行路径；非 routes.json 常规 worker） |
| 持久化表 | anchors；knowledge；knowledge_v3_metadata；knowledge_supersedes；review_events；document_checks；source_origins；transforms |
| 请求 | AnchorBody {revision,position,checksum?}；position 支持 text/time/epub/worker_structure/format_location 定位；from-transform 带 source/job/transform/UTF-16 选区/quote；review-decisions {action,reviewer,new_body?,note?}。 |
| 响应/数据结构 | anchor_id + located/unverified/revision_mismatch 分列；anchor resolve 返回 CURRENT/STALE/UNSUPPORTED/MISSING；review 返回评审结果/新版本；checks 返回版本+hash 绑定的识别忠实度/专业依据记录（云执行 pending/not_executed，除非具名配置）。 |
| 授权/拒绝 | anchors/create/read & from-transform any token；from-research-transform human-only；review-decisions/versioned human-only（machine 403）；错误 hash/位置 400/422；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v1/anchor-coordinate.schema.json；packages/contracts/v1/knowledge-ledger.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；E2；crates/archeaxis-api/tests/anchor_resolution_api.rs；crates/archeaxis-api/tests/evidence_anchors_api.rs；crates/archeaxis-api/tests/structure_anchor_api.rs；crates/archeaxis-api/tests/qualification_api.rs；crates/archeaxis-api/tests/knowledge_actor_guard.rs；crates/archeaxis-api/tests/document_cloud_loop.rs；crates/archeaxis-api/tests/ocr_locator_api.rs；crates/archeaxis-api/tests/pdf_locator_api.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0030#2 | 识别忠实度 | P03 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | document checks 路由/单测存在（document_cloud_loop.rs）；本轮 e2e 未创建或执行检查。 |
| CAP-0030#3 | 专业依据 | P03 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | professional_basis 检查路由/单测存在；真实配置的云执行未建立；本轮未跑。 |
| CAP-0030#6 | 适用时间与范围 | P03 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 知识 V3 有 valid_from/valid_to 字段（schema/路由）；本轮 e2e 未专门断言时间范围。 |
| CAP-0030#1 | 来源锚点 | P05 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1/E2 锚点创建/解析/列表；位置绑定源 revision 与 checksum；CURRENT 读回。 |
| CAP-0030#4 | 支持与反证 | P05 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1 expert 用两份对立合成证据分别接受/拒绝，形成支持与反证记录；非真实验证。 |
| CAP-0030#5 | 争议与不确定 | P05 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 候选/评审状态可承载分歧；未找到专门的争议/不确定度投影或 e2e。 |
| CAP-0030#7 | 来源独立性 | P05 | `FAMILY_DECLARATION_ONLY` | NONE | 来源独立性无独立后端字段/校验路由；族声明 worker_backed 不等于实现。 |
| CAP-0030#8 | 用户采用独立判断 | P05 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1 验证 machine token 评审 403、human 接受/拒绝、知识接受后 V3 读回；采用决定由人做出。 |

### CAP-0040 人类深度学习系统（声明：`core_native`；05 人的学习 / 06 AI 知识复用；16 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | GET /api/v1/learning/items；GET /api/v1/learning/items/:item_key/state；POST /api/v1/learning/items/:item_key/references；POST /api/v1/learning/items/:item_key/assessment；GET /api/v1/learning/items/:item_key/assessment；POST /api/v1/learning/reviews；POST /api/v1/learning/events；GET /api/v1/learning/events/:item_key；POST /api/v1/learning/deeptutor/question-view；POST /api/v1/learning/deeptutor/question-turn；POST /api/v1/learning/deeptutor/teaching-feedback；POST /api/v1/learning/deeptutor/practice-import；POST /api/v1/learning/deeptutor/practice-grade；POST /api/v1/learning/provider-activities；POST /api/v1/learning/provider-activities/:activity_id/attempts；POST /api/v1/learning/provider-activities/:activity_id/attempts/:attempt_id/submit；POST /api/v2/teaching/records；GET /api/v2/teaching/records |
| Core 命令 | learning_items；learning_state；learning_history；learning_reference；assessment_create；assessment_get；learning_review；learning_deeptutor_question_view；learning_deeptutor_question_turn；learning_deeptutor_question_turn_status；learning_deeptutor_question_turn_cancel；learning_deeptutor_question_accept；learning_deeptutor_teaching_feedback；learning_deeptutor_practice_import；learning_deeptutor_practice_grade；learning_provider_activity_create；learning_provider_activity_get；learning_provider_attempt_start；learning_provider_attempt_submit；learning_provider_attempt_cancel；learning_provider_answer_draft_read；learning_provider_answer_draft_write；teaching_list；teaching_get；teaching_create；teaching_export |
| worker/脚本 | services/python-workers/learning/worker_schedule.py（FSRS）；services/learning-providers/deeptutor/grade_worker.py；services/learning-providers/deeptutor/practice_171.py；services/learning-providers/deeptutor (one-shot workers) |
| 持久化表 | learning_events；learning_event_keys；learning_assessments；card_references；learning_provider_activities；learning_provider_attempts；teaching_records；documents；machine_tasks |
| 请求 | reviews {item_key,client_event_id,assessment_id,knowledge_version,answer,correct,rating?,now?}；events {item_key,kind,correct,schedule_state?}；practice-import 由 text-worker 从既有 source/material 准备；question-turn 固定 grant + material snapshot；teaching-feedback 固定 profile/objective/updates。 |
| 响应/数据结构 | review receipt 含 schedule_authority（fsrs/unavailable/placeholder_ladder）、next_review、mastery_projection（open，closed=false）；state 返回 learner + 固定 machine 块；practice-grade 返回 observed provider_correct；teaching/profile 结果为 CANDIDATE + 明确 unverified。 |
| 授权/拒绝 | reviews/events/deeptutor/practice/provider/teaching 写入 human-only；machine 403；items/state/history/references/assessment 读取 any token（部分无 actor guard）；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v1/learning-feedback.schema.json；packages/contracts/v1/assessment-vocabulary.schema.json；packages/contracts/v2/teaching.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；E3；crates/archeaxis-api/tests/learning_schedule_api.rs；crates/archeaxis-api/tests/learning_state_api.rs；crates/archeaxis-api/tests/learning_events_api.rs；crates/archeaxis-api/tests/deeptutor_learning_journey.rs；crates/archeaxis-api/tests/deeptutor_practice_import.rs；crates/archeaxis-api/tests/deeptutor_grade_contract.rs；crates/archeaxis-api/tests/provider_learning_api.rs；crates/archeaxis-api/tests/card_reference_api.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0040#1 | 诊断 | P06 | `FAMILY_DECLARATION_ONLY` | NONE | 诊断无独立诊断 API/评测协议；deeptutor question-view/teaching-feedback 不是诊断结果；仅族声明。 |
| CAP-0040#2 | 先修与误区 | P06 | `FAMILY_DECLARATION_ONLY` | NONE | 先修/误区无独立后端模型或路由；仅族声明。 |
| CAP-0040#3 | 可解释路线 | P06 | `FAMILY_DECLARATION_ONLY` | NONE | 可解释学习路线无独立路由/投影；仅族声明。 |
| CAP-0040#4 | 认知负荷 | P06 | `FAMILY_DECLARATION_ONLY` | NONE | 认知负荷无后端度量/路由；仅族声明。 |
| CAP-0040#11 | 元认知 | P06 | `FAMILY_DECLARATION_ONLY` | NONE | 元认知无独立后端能力；仅族声明。 |
| CAP-0040#13 | 学习画像 | P06 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 学习画像可由 learner state/teaching records 投影承载；无独立画像模型或专门 e2e。 |
| CAP-0040#14 | 长期巩固 | P06 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 验证 FSRS schedule 与重启读回；长期巩固/跨设备真实回访未验。 |
| CAP-0040#15 | 学习画像、训练方案与学习事件 | P06 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 验证学习事件/assessment/review/state；训练方案与画像本体无独立路由；合成夹具非真实学习者。 |
| CAP-0040#16 | 真实学习与模拟分开 | P06 | `FAMILY_DECLARATION_ONLY` | NONE | 未找到把真实学习与模拟分开的后端字段/路由；E1/E3 全部明确为合成夹具，不能据此宣称已实现该区分。 |
| CAP-0040#8 | 主动训练 | P11 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E3 验证 practice import→activity→attempt→practice-grade（本地合成 upstream）；question-turn/模型生成未在本轮 e2e；主动训练形态未全覆盖。 |
| CAP-0040#10 | Teach-back | P11 | `FAMILY_DECLARATION_ONLY` | NONE | Teach-back 无独立 API；不可把 provider attempt submit/self-report 当 Teach-back 验收。 |
| CAP-0040#12 | 错误反馈 | P12 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 engineer 验证 machine correction→human 接受 successor→retest；E3 评分失败/UNKNOWN 回执；不等同一般错误反馈教学闭环。 |
| CAP-0040#6 | 间隔复习 | P11 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1 student 调用 POST /learning/reviews 得到 FSRS schedule，重放 duplicate、冲突 409、重启读回；E3 重启后 FSRS/grade disposition 保留。 |
| CAP-0040#7 | 主动提取 | P11 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 验证 assessment→review answer/correct 字段与事件读回；没有独立主动提取题目引擎的本轮 e2e。 |
| CAP-0040#9 | 技能实战 | P11 | `FAMILY_DECLARATION_ONLY` | NONE | 技能实战无独立后端路由/回执；仅族声明。 |
| CAP-0040#5 | 记忆编码 | P21 | `FAMILY_DECLARATION_ONLY` | NONE | 记忆编码无独立后端能力；仅族声明。 |

### CAP-0050 AI 学习资产与受控调用（声明：`worker_backed`；06 AI 知识复用 / 07 模型与权限；13 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | GET /api/v1/ai/assets；POST /api/v1/ai/context-packets；GET /api/v1/machine/contexts；GET /api/v1/machine/tasks/:task_id；POST /api/v1/machine/answers；POST /api/v1/machine/corrections；POST /api/v1/machine/retests；POST /api/v1/machine/rubrics；GET /api/v1/machine/rubrics；POST /api/v1/machine/evaluations；GET /api/v1/machine/evaluations；GET /api/v1/machine/answers/:task_id/snapshot；POST /api/v1/knowledge-items/:id/review-decisions；POST /api/v1/knowledge/:id/review/versioned；GET /api/v1/knowledge-items/:id/v3 |
| Core 命令 | ai_assets_list；ai_asset_packet；machine_answer；machine_correction；machine_retest；machine_task_get；machine_rubric_create；machine_evaluation_create；machine_answer_snapshot；knowledge_review |
| worker/脚本 | machine.answer |
| 持久化表 | machine_tasks；knowledge；knowledge_v3_metadata；knowledge_supersedes；review_events；documents；workspace_meta |
| 请求 | POST /machine/answers {knowledge_id,question,context_grant,max_tokens?,timeout_s?,model?,client_request_id?}；POST /machine/corrections {knowledge_id,question,machine_answer,corrected_answer,error_note,answer_id?}；POST /ai/context-packets 以 adopted asset + version-bound grant 准备 packet。 |
| 响应/数据结构 | answer 持久化为 runtime.answer machine receipt（outcome=unmeasured）；correction 原子生成 OBSERVATION candidate+review+failed evaluation；context packet 返回审计 packet 与参考状态、不表示已发送；grant 撤销后 403。 |
| 授权/拒绝 | corrections human-only；answers/retests 需要 current context grant 与正确 token；machine 不得做人工评审；context packet 依 handler guard + grant；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v1/machine-feedback.schema.json；packages/contracts/v1/knowledge-ledger.schema.json；packages/contracts/v2/ai-asset.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；crates/archeaxis-api/tests/ai_assets_api.rs；crates/archeaxis-api/tests/machine_asset_context_api.rs；crates/archeaxis-api/tests/context_grant_api.rs；crates/archeaxis-api/tests/machine_correction_loop.rs；crates/archeaxis-api/tests/contract_machine_answer.rs；crates/archeaxis-api/tests/contract_machine_correction.rs；crates/archeaxis-api/tests/contract_machine_retest.rs；crates/archeaxis-api/tests/machine_task_api.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0050#1 | 项目记忆 | P13 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 expert 验证 adopted asset→context packet prepare/retry/audit；项目记忆无独立存储/路由，不等同项目记忆产品能力。 |
| CAP-0050#2 | 知识包 | P13 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 上下文 packet 的准备、精确重放去重与审计读回；知识包不等同于上下文 packet 全部语义。 |
| CAP-0050#3 | 跨会话 / 客户端上下文 | P13 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 存在 conversation/sessions/history/requests 与 machine/contexts 路由（原会话外置边界），但本轮 e2e 未跑跨会话/客户端上下文。 |
| CAP-0050#4 | 规则与技能 | P13 | `FAMILY_DECLARATION_ONLY` | NONE | 规则与技能无独立后端注册/路由；不得把 capability 或 extension manifest 当技能库。 |
| CAP-0050#5 | 观察与经验候选 | P13 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 corrections 创建 OBSERVATION candidate 并进入评审；observation/experience 一般候选路径未全覆盖。 |
| CAP-0050#11 | 冲突与退化 | P13 | `FAMILY_DECLARATION_ONLY` | NONE | 冲突与退化无独立后端字段/算法路由；仅族声明。 |
| CAP-0050#6 | 来源与用途权限 | P13 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 验证 version-bound context grant、revoke 后 403、旧审计不变；来源与用途权限仅限该受控路径。 |
| CAP-0050#9 | 有范围复用 | P13 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 在授权范围内准备/重放 context packet 并对撤销授权拒绝；有范围复用未覆盖全部消费端。 |
| CAP-0050#10 | 使用记录 | P13 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 记录 context packet audit task、machine answer/correction/retest receipts；使用记录不等同完整审计日志。 |
| CAP-0050#12 | 修订与撤回 | P13 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 验证知识修订版本化、接受 successor、grant 撤销；撤回/降级全生命周期未覆盖。 |
| CAP-0050#7 | 独立评测 | P14 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 创建 rubric/evaluation 并读取；benchmark 未在本轮 e2e；评测非独立掌握结论。 |
| CAP-0050#8 | 纠正与复测 | P14 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1 engineer：受控 machine answer→human correction→接受 successor→retest；原失败/重测身份可读回。 |
| CAP-0050#13 | 可选参数训练实验 | P19 | `NOT_IMPLEMENTED` | NONE | 可选参数训练实验未实现（F13）；当前无训练/资源/回滚路由。 |

### CAP-0060 LER 视觉教学与课件（声明：`worker_backed`；05 人的学习；14 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | GET /api/v1/courses；POST /api/v1/courses；POST /api/v1/courses/from-knowledge；GET /api/v1/courses/:id；POST /api/v1/courses/:id/render；POST /api/v1/courses/:id/lesson-snapshot；POST /api/v1/courses/:id/lesson-snapshot/read；POST /api/v1/courses/openmaic/scenes；POST /api/v1/courses/openmaic/scenes/generate；POST /api/v1/courses/openmaic/outlines；POST /api/v1/courses/openmaic/outlines/generate；POST /api/v1/courses/openmaic/outlines/generate-interactive；POST /api/v1/courses/openmaic/package-projection；POST /api/v1/courses/openmaic/pptx-visual-import；POST /api/v1/learning/deeptutor/question-view；POST /api/v1/learning/deeptutor/practice-import；POST /api/v2/teaching/records；GET /api/v2/teaching/records |
| Core 命令 | course_list；course_get；course_render；course_from_knowledge；course_lesson_snapshot_save；course_lesson_snapshot_read；course_openmaic_scene_create；course_openmaic_scene_generate；course_openmaic_outline_generate；course_openmaic_interactive_outline_generate；course_openmaic_package_projection；course_openmaic_pptx_visual_import；learning_deeptutor_question_view；teaching_list；teaching_get；teaching_create |
| worker/脚本 | course.general；course.openmaic.outline-model；services/learning-providers/openmaic/*；services/learning-providers/deeptutor/* |
| 持久化表 | general_courses；general_course_bindings；general_course_artifacts；documents；teaching_records；learning_provider_activities；learning_provider_attempts |
| 请求 | 课程/大纲/场景生成按固定 create_request_id + 固定 material/outline/source snapshot；课件从 active accepted 带 anchor 知识构建（from-knowledge）；lesson-snapshot 仅接受六个固定 pin 字段。 |
| 响应/数据结构 | 课程 DTO/binding knowledge_state；OpenMAIC 候选 Document（model_call、response_origin、human_review_required=true、rendering_authorized=false）；render/snapshot/integrity/loss 报告；评分回执与 disposition。 |
| 授权/拒绝 | 创建/生成/评分/capture human-only；course read/render any token；模型能力未注册/禁用 503；stale/binding mismatch 409；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v1/courseware-artifact.schema.json；packages/contracts/v2/expression.schema.json；packages/contracts/v2/teaching.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；E3；crates/archeaxis-api/tests/contract_general_course.rs；crates/archeaxis-api/tests/contract_course_unavailable.rs；crates/archeaxis-api/tests/openmaic_outline_runtime.rs；crates/archeaxis-api/tests/openmaic_scene_runtime.rs；crates/archeaxis-api/tests/openmaic_package_projection.rs；crates/archeaxis-api/tests/openmaic_visual_pptx.rs；crates/archeaxis-api/tests/deeptutor_learning_journey.rs；crates/archeaxis-api/tests/deeptutor_practice_import.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0060#1 | 学习内容编排与教学生成 | P07 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | OpenMAIC outline/scene/generate 与课程路由已登记，有单测；本轮 e2e 未生成课程/调用真实模型。 |
| CAP-0060#2 | 课程目标与先修 | P08 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 课程目标/先修无独立模型字段；outline generate 与 teaching records 可承载；本轮未跑。 |
| CAP-0060#3 | 固定知识与来源引用 | P07 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | courses/from-knowledge 绑定 active accepted + anchor 知识（单测）；本轮 e2e 未调用课程生成；E1 research/knowledge 链仅间接。 |
| CAP-0060#5 | 教学需求 | P08 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | outlines/generate 接收 requirement/source_text；本轮未跑。 |
| CAP-0060#6 | 表达方案 | P09 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | interactive outlines/generate 与 package projection 路由；本轮未跑。 |
| CAP-0060#4 | 图文与结构化场景 | P07 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | openmaic scenes/pptx-visual-import 路由处理图文结构化场景；本轮未跑 OpenMAIC/PPTX。 |
| CAP-0060#8 | 讲解与对照 | P07 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | course render、lesson-snapshot、openmaic scene 路由；本轮未跑课程渲染。 |
| CAP-0060#10 | 进度与依赖 | P07 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 无独立进度/依赖投影 API；teaching records/course binding 可承载，本轮未跑。 |
| CAP-0060#13 | 反馈分责与版本修订 | P12 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | teaching-feedback 路由、knowledge versioned review、provider attempt submit 存在；本轮未跑 teaching feedback；E1 验证知识修订。 |
| CAP-0060#11 | 离线降级 | P07 | `NOT_IMPLEMENTED` | NONE | 离线降级无独立后端路由/回执；未实现。 |
| CAP-0060#14 | 音视频 / PBL / coding 等形态分别验收 | P07 | `NOT_IMPLEMENTED` | NONE | 音视频/PBL/coding 等形态的独立验收无对应后端面；当前无这些形态的课程执行/回执。 |
| CAP-0060#9 | 练习 / 评分 / rubric | P11 | `PARTIAL_CORE_FLOW_VERIFIED` | LEAF | E3 验证 practice import→activity/attempt→synth practice-grade 与重放/重启；E1 rubric/evaluation；课程内 rubric/全部形态未验。 |
| CAP-0060#7 | 交付登记与用途采用 | P10 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | teaching records / lesson-snapshot 承载交付登记；本轮未跑课程交付。 |
| CAP-0060#12 | 保存与迁出 | P10 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | document export/package 与 teaching export 路由存在；E1 验证 document canvas export，但课程迁出未验。 |

### CAP-0070 动态解释与仿真（声明：`not_implemented`；12 视觉表达 / 13 科研与实验；9 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | POST /api/v1/research/experiments；POST /api/v1/research/experiments/run；POST /api/v1/research/experiments/read；POST /api/v1/research/experiments/list；POST /api/v1/learning/events；POST /api/v1/learning/reviews；GET /api/v1/learning/items/:item_key/state；POST /api/v1/courses/openmaic/outlines/generate-interactive |
| Core 命令 | learning_review；learning_state；course_openmaic_interactive_outline_generate |
| worker/脚本 | services/python-workers/learning/worker_schedule.py |
| 持久化表 | learning_events；learning_event_keys；learning_assessments；research_experiment* (lazy) |
| 请求 | experiments: 严格 archeaxis.experiment/v1（quantities/units/initial conditions/algorithm/scope）；不提供任意 Manim/浏览器/Python 执行；learning events/reviews 为标准学习流。 |
| 响应/数据结构 | experiment definition（201）、run/result version（1..64，output_sha256/trajectory_sha256）、read 重算 verification；learning review/state 回执。 |
| 授权/拒绝 | experiments human-only（machine 403）；learning reviews/events human-only；unknown/unauthorized 422/403/409；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v1/reproducible-experiment.schema.json；packages/contracts/v1/learning-feedback.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；crates/archeaxis-api/tests/reproducible_experiment_api.rs；crates/archeaxis-domain/tests/reproducible_experiment.rs；crates/archeaxis-api/tests/learning_events_api.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0070#7 | 学习事件 | P12 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1 验证 learning references/assessment/reviews/state/events；本条目为学习事件，与动态解释族声明不同，按实际后端证据计。 |
| CAP-0070#1 | 动态解释 | P07 | `NOT_IMPLEMENTED` | NONE | 动态解释无专用后端路由；interactive outline 只是候选大纲，不等同动态解释。 |
| CAP-0070#6 | 结果与实验记录 | P05 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | experiment records/read/list 路由存在（append-only 版本）；本轮未跑。 |
| CAP-0070#2 | 动画产物 | P05 | `NOT_IMPLEMENTED` | NONE | 动画产物无后端渲染/产物路由；未实现。 |
| CAP-0070#3 | 参数仿真 | P05 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 仅合成教学切片：research/experiments/run 跑固定 pendulum.rk4 v1 本地复算；无通用参数仿真；本轮未跑该路由。 |
| CAP-0070#4 | 单位与算法版本 | P05 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | experiments 冻结单位（SI 归一）与算法/版本；仅 pendulum；本轮未跑。 |
| CAP-0070#5 | 初始条件 | P05 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | experiments 冻结 initial conditions；仅 pendulum；本轮未跑。 |
| CAP-0070#8 | Manim / 浏览器计算 / Python / WASM候选 | P05 | `NOT_IMPLEMENTED` | NONE | Manim/浏览器计算/Python/WASM 候选执行未实现，无沙箱/runner 路由。 |
| CAP-0070#9 | 各形态独立安全验收 | P14 | `NOT_IMPLEMENTED` | NONE | 各形态独立安全验收未实现。 |

### CAP-0080 空间记忆与沉浸学习（声明：`not_implemented`；14 空间记忆与沉浸；12 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | 无 |
| Core 命令 | 无 |
| worker/脚本 | 无 |
| 持久化表 | 无 |
| 请求 | 无后端实现；不得调用。世界/房间/位置/路线/3D/XR 仅为长期保留规划。 |
| 响应/数据结构 | 无。 |
| 授权/拒绝 | 不适用；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | docs/current/AAOS-CAPABILITY-BLUEPRINT.md#增强与扩展池 |
| 验收/测试 | 无本轮 e2e； |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0080#1 | 场景、房间、位置与路线 | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |
| CAP-0080#2 | 知识宫殿 | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |
| CAP-0080#3 | 2D / 文本降级 | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |
| CAP-0080#4 | 2.5D / 3D布局 | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |
| CAP-0080#5 | 知识编号与位置 | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |
| CAP-0080#6 | 布局版本 | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |
| CAP-0080#7 | 资源许可 | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |
| CAP-0080#8 | 设备输入 | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |
| CAP-0080#9 | 学习事件与重启保存 | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |
| CAP-0080#10 | VR / AR / XR | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |
| CAP-0080#11 | Three.js / R3F候选 | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |
| CAP-0080#12 | Godot / OpenXR候选 | P21 | `NOT_IMPLEMENTED` | NONE | 空间记忆与沉浸学习未实现（族声明 not_implemented）；无后端路由/表/worker，不得调用或显示成功。 |

### CAP-0090 研究、课程与项目工作空间（声明：`core_native`；04 研究与核验 / 13 科研与实验；10 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | POST /api/v1/documents；PUT /api/v1/documents/:document_id/draft；GET /api/v1/documents/:document_id/versions/:version；POST /api/v1/knowledge-items/from-research-transform；POST /api/v1/knowledge-items/:id/review-decisions；GET /api/v1/knowledge-items/:id/v3；POST /api/v1/research/public/search；POST /api/v1/research/public/read；POST /api/v1/research/public/list；POST /api/v1/research/public/cancel；POST /api/v1/research/public/materialize；POST /api/v1/research/experiments；POST /api/v1/research/experiments/run；POST /api/v1/machine/rubrics；POST /api/v1/machine/evaluations |
| Core 命令 | document_create；document_draft；knowledge_from_research_transform；knowledge_review；public_research_search；public_research_read；public_research_list；public_research_cancel；public_research_materialize；machine_rubric_create；machine_evaluation_create |
| worker/脚本 | research.public；machine.answer |
| 持久化表 | documents；document_versions；knowledge；knowledge_v3_metadata；anchors；sources；public_research_runs；machine_tasks；research_experiment* (lazy) |
| 请求 | 研究文档作为普通 Document（带 archeaxis_research 属性）；from-research-transform 需 research_origin（Document ID/version/content SHA-256/conclusion ID）与固定选区；public research 需 purpose+one-time egress grant；experiments 严格定义。 |
| 响应/数据结构 | research Document V1/V2 不可变；固定版本知识 candidate+anchor；wrong revision 400/409；rubric/evaluation；public research receipt（channels/state/reason_code）；experiment pack。 |
| 授权/拒绝 | from-research-transform/public research/experiments/rubric/evaluation human-only；documents 读取 any token、写入 human-only；machine 403；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v2/research.schema.json；packages/contracts/v1/public-research-p05.schema.json；packages/contracts/v1/reproducible-experiment.schema.json；packages/contracts/v1/benchmark.schema.json |
| 验收/测试 | E1；crates/archeaxis-api/tests/source_bound_knowledge_api.rs；crates/archeaxis-api/tests/research_state_api.rs；crates/archeaxis-api/tests/public_research_api.rs；crates/archeaxis-api/tests/public_research_egress.rs；crates/archeaxis-api/tests/reproducible_experiment_api.rs；crates/archeaxis-api/tests/machine_task_api.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0090#1 | 研究问题与范围 | P05 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 scholar 创建 research Document V1/V2 并保留版本；无独立研究问题/范围实体或 API。 |
| CAP-0090#3 | 假设与反证 | P05 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 expert 验证对立证据 accepted/rejected 与反证保留；无独立假设/反证实体或自动核验。 |
| CAP-0090#7 | Crossref / OpenAlex | P05 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | public research worker（Crossref/OpenAlex/Wikipedia/StackExchange 等固定通道）与 egress grant 路由；本轮未跑网络检索。 |
| CAP-0090#8 | Zotero / PaperQA2 | P05 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | Zotero/PaperQA2 仅有历史兼容适配（PARTIAL）与脚本，当前证据集未复验；PaperQA2 无集成。 |
| CAP-0090#4 | 方法与实验 | P05 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 方法与实验仅 research_experiment* 的固定 pendulum.rk4 切片；无通用方法/实验记录全流程；本轮未跑。 |
| CAP-0090#5 | 结果 / Rubric / 未决 | P05 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 创建 rubric/evaluation 并读回；结果/未决的专门研究记录未实现。 |
| CAP-0090#6 | 版本与研发项目 | P05 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 研究文档 V1/V2 版本与固定 origin 校验；研发项目/项目版本线无独立后端实体。 |
| CAP-0090#9 | Asta / 科研Agent / Intern-S2 / 端砚 | P05 | `NOT_IMPLEMENTED` | NONE | Asta/科研 Agent/Intern-S2/端砚 未集成（F04 规划）。 |
| CAP-0090#10 | AstaBench / OpenScholar研究线索 | P05 | `NOT_IMPLEMENTED` | NONE | AstaBench/OpenScholar 研究线索资格未集成（F05 规划）；benchmark 读接口不等同这些外部基准。 |
| CAP-0090#2 | 文献原文与摘要 | P05 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | source original/transform 与 public research materialize 路由存在；本轮 e2e 未跑公共文献检索/摘要；历史 Zotero 另计。 |

### CAP-0100 开放互操作与生态适配器（声明：`not_implemented`；10 迁移与互通；19 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | POST /api/v1/imports；POST /api/v1/jobs；POST /api/v1/jobs/:job_id/executions；GET /api/v1/sources/:source_id/jobs/:job_id/transform；GET /api/v1/documents/:document_id/export；GET /api/v1/documents/:document_id/package；POST /api/v1/document-packages/import；GET/POST /api/v1/ingest-batches；POST /api/v1/ingest-batches/:batch_id/imports；POST /api/v1/ingest-batches/:batch_id/jobs；PUT /api/v1/ingest-batches/:batch_id/members/:ordinal/relations；POST /api/v1/vault/links；POST /api/v1/vault/links/record；POST /api/v1/vault/members |
| Core 命令 | source_import；job_enqueue；job_execute；source_job_transform；document_export；document_package_export；document_package_import；ingest_batch_register；ingest_batch_get；ingest_member_import；ingest_member_enqueue；ingest_member_relations_apply；vault_members |
| worker/脚本 | text.extract；document.detect；archive.inventory；canvas.structure；media.transcribe；subtitles.structure |
| 持久化表 | sources；source_origins；transforms；documents；document_versions；ingest_batches；ingest_batch_members；vault_links；jobs；knowledge |
| 请求 | 每平台由 scripts/ingest/*_exchange.py + Core 通用导入/转换/文档/导出/批量路由承载；batch register 严格 manifest；vault 路径相对且禁绝对/驱动器/UNC/../控制符；方向与平台版本随 receipt 固定。 |
| 响应/数据结构 | 源/转换/文档/导出文件 + manifest/loss/unresolved/conflicts；vault-exchange/v1、vault-sync-export/v1、ingest-batch/v1；未实现/未验方向不得显示为成功。 |
| 授权/拒绝 | imports/batches/读取 any token；vault relations、文档写入 human-only；不得自动外发；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v1/loss-receipt.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；E2；E4；crates/archeaxis-api/tests/ingest_batches_api.rs；crates/archeaxis-api/tests/ingest_relations.rs；crates/archeaxis-api/tests/document_package_api.rs；tests/test_obsidian_vault_exchange.py；tests/test_obsidian_vault_sync.py；tests/test_b05_obsidian_real_roundtrip.py；tests/test_notion_exchange.py；tests/test_siyuan_exchange.py；tests/test_joplin_exchange_tags.py |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0100#14 | AFFiNE / AppFlowy / Outline / Docmost / Wiki.js / BookStack | P16 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | AFFiNE/AppFlowy/Outline/Docmost/Wiki.js/BookStack 历史矩阵部分方向 PARTIAL、其余 NOT_EXECUTED；未复验。 |
| CAP-0100#16 | Evernote / OneNote / 语雀 / 飞书 / Confluence | P16 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | Evernote/OneNote/语雀/飞书/Confluence 历史矩阵部分 PARTIAL、多数方向 NOT_EXECUTED；未复验。 |
| CAP-0100#11 | Markdown / Obsidian / JSON Canvas | P03 | `PARTIAL_CORE_FLOW_VERIFIED` | PLATFORM_LEVEL | E4 验证 Obsidian/Markdown 路径；E1 验证 JSON Canvas 文档导出；Markdown Folder 本身为历史矩阵证据。 |
| CAP-0100#15 | Anytype / Trilium | P03 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | Anytype/Trilium 历史矩阵 import/export PARTIAL、其余多数 NOT_EXECUTED；未复验。 |
| CAP-0100#18 | Apple Notes / Bear / Craft / Heptabase | P03 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | Apple Notes/Bear/Craft/Heptabase 历史矩阵 import/export PARTIAL、其余 NOT_EXECUTED；未复验。 |
| CAP-0100#12 | Notion / 思源 / Joplin / Logseq | P02 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | Notion/思源/Joplin/Logseq 适配器与历史矩阵 PARTIAL；本轮未复验。 |
| CAP-0100#19 | Tana / Capacities / RemNote / Roam持续发现 | P02 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | Tana/Capacities/RemNote/Roam 历史矩阵 import/export PARTIAL、其余 NOT_EXECUTED；未复验。 |
| CAP-0100#17 | RAGFlow / FastGPT / MaxKB / Dify / WeKnora / Git研发资料 | P21 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | RAGFlow/FastGPT/MaxKB/Dify/WeKnora/Git 历史矩阵 import/export PARTIAL；Git 另有提交快照脚本；未复验。 |
| CAP-0100#1 | 功能等价 | P16 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | 功能等价仅在历史矩阵各平台 PARTIAL 证据中逐项记录；当前候选未复验，不等于全平台/全功能等价。 |
| CAP-0100#2 | 数据兼容 | P16 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | 数据兼容按历史矩阵平台×功能分层；当前证据集未复验。 |
| CAP-0100#6 | 基准 / 三方差异 / tombstone | P16 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | 基准/三方差异/tombstone 仅在历史矩阵与部分适配器中有记录；E4 仅验证两方冲突/last common bytes，不等于三方差异。 |
| CAP-0100#7 | 冲突与恢复 | P16 | `PARTIAL_CORE_FLOW_VERIFIED` | PLATFORM_LEVEL | E4 验证 Obsidian 两方冲突记录、未知冲突解决拒绝、重命名/删除恢复；三方冲突与通用恢复未验。 |
| CAP-0100#10 | 无损 / 等价 / 保全 / 有损 / 阻塞 / 未验证 | P16 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | 无损/等价/保全/有损/阻塞/未验证 分类见历史矩阵 loss_report 与 receipt；当前仅 E4/E1 部分覆盖，未逐平台复验。 |
| CAP-0100#8 | 人工课程包交换 | P16 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | document package export/import、H5P external activity 脚本存在；本轮 e2e 未跑人工课程包交换。 |
| CAP-0100#9 | 五类内容交换方式 | P16 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 内容交换由 imports/vault/markdown/package/handoff 等路由承载；五类方式未在本轮 e2e 全部运行。 |
| CAP-0100#13 | Zotero / Anki | P05 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | Zotero/Anki 历史适配器与矩阵 PARTIAL；本轮未复验（E3 的 Anki 无关评分夹具不算 Anki 交换）。 |
| CAP-0100#3 | 双向往返 | P16 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | 双向往返历史证据见矩阵（多数平台 external/aaos 方向 PARTIAL 或 NOT_EXECUTED）；当前未复验。 |
| CAP-0100#4 | 持续增量互通 | P16 | `PARTIAL_CORE_FLOW_VERIFIED` | PLATFORM_LEVEL | E4 真实验证 Obsidian incremental_sync（cursor/幂等/重命名/冲突）；其它 36 平台 incremental_sync 均 NOT_EXECUTED，不得外推。 |
| CAP-0100#5 | 平台×版本×功能×方向×样本 | P16 | `PARTIAL_HISTORICAL` | PLATFORM_LEVEL | 平台×版本×功能×方向×样本的矩阵登记为历史验收库存；本轮不新增全矩阵复验。 |

### CAP-0110 搜索、图谱与索引（声明：`worker_backed`；03 组织与查找 / 04 研究与核验；12 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | GET /api/v1/search；POST /api/v1/search/semantic；POST /api/v1/vault/links；POST /api/v1/vault/links/record；POST /api/v1/vault/members；GET /api/v1/documents/:document_id/relations；GET /api/v1/documents/:document_id/collection；POST /api/v1/ingest-batches/:batch_id/members/:ordinal/relations；PUT /api/v1/ingest-batches/:batch_id/documents/:document_id/vault-relations；GET /api/v1/evidence/anchors |
| Core 命令 | search；semantic_search；document_graph；collection_query；ingest_member_relations_apply；anchors_list；vault_members |
| worker/脚本 | search.semantic |
| 持久化表 | knowledge；vault_links；document_blocks；anchors；ingest_batch_members；documents |
| 请求 | GET /search?q=&active_only=（仅 q/active_only；无 limit/offset/sort/page）；POST /search/semantic {q}；POST /vault/links {markdown}\|{knowledge_id}；POST /vault/links/record {knowledge_id,markdown?,resolutions?}；relations 以 version+cursor 读取。 |
| 响应/数据结构 | search {count,items[],transforms[]}（FTS5，count=0 是成功空结果；active/currentness/superseded_by 分开）；semantic archeaxis.semantic-search/v1（AVVAILABLE/EMPTY/PARTIAL；无持久向量索引）；vault links（解析/持久化/未解决）；不能把 lexical 标为语义/混合。 |
| 授权/拒绝 | search/semantic/vault links any token；vault relations 写入 human-only；无 actor 的读取按既有 guard；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v1/semantic-search-classifier.schema.json；packages/contracts/v1/relation-projection-currentness.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；E4；crates/archeaxis-api/tests/contract_semantic_search.rs；crates/archeaxis-api/tests/contract_vault_links.rs；crates/archeaxis-api/tests/contract_vault_members.rs；crates/archeaxis-api/tests/ingest_relations.rs；crates/archeaxis-api/tests/evidence_anchors_api.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0110#1 | 独立全文检索 | P02 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | GET /search FTS5 与单测/契约存在；本轮 e2e 未调用搜索。 |
| CAP-0110#2 | 中文检索策略 | P02 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 中文子串/词项排序在 HTTP 合同 §5 与源码中；本轮未跑搜索 e2e。 |
| CAP-0110#3 | 语义检索模型与内容分段 | P02 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | search.semantic worker + /search/semantic（固定本地 embedding 身份、无持久索引）；本轮未调用/无真实 embedding。 |
| CAP-0110#4 | 混合检索与结果重排 | P02 | `NOT_IMPLEMENTED` | NONE | 混合检索+rerank 无对应路由；semantic 只是查询时两腿排序，不等于混合索引/重排产品能力。 |
| CAP-0110#7 | 别名 / 消歧 / 类型关系 | P02 | `NOT_IMPLEMENTED` | NONE | 别名/消歧/类型关系无实体/关系推断 API；未实现（F07 规划）。 |
| CAP-0110#11 | 版本依赖影响 | P20 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 knowledge review/successor 读回与 currentness；版本依赖影响（如引用关系传播）未完整验证。 |
| CAP-0110#5 | 页面 / 块引用 | P03 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 页面/块引用由 documents/relations、vault links 与块投影承载；本轮未对块级引用做专门 e2e。 |
| CAP-0110#6 | 双链 / 反链 | P04 | `PARTIAL_CORE_FLOW_VERIFIED` | PLATFORM_LEVEL | E4 验证 Obsidian Wikilink/反链/未解决链接与持久化投影；一般双链 UI/图 API 未在本轮 e2e。 |
| CAP-0110#10 | 局部图谱 | P04 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 局部图谱无独立 graph API；可由 relations/vault links 查询组合；本轮未做图布局/多跳验证。 |
| CAP-0110#8 | 未解决引用 | P04 | `PARTIAL_CORE_FLOW_VERIFIED` | PLATFORM_LEVEL | E4 验证未解决 Wikilink 保留、缓存缺失链接提示，不静默丢弃。 |
| CAP-0110#9 | 区分人工、导入与AI推断的关系来源 | P05 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | vault_links/relation provenance 路由与参数（?provenance=true）存在；本轮未验证完整来源区分。 |
| CAP-0110#12 | 多跳GraphRAG研究 | P05 | `NOT_IMPLEMENTED` | NONE | 多跳 GraphRAG 研究无后端实现（F07/F08 规划）。 |

### CAP-0120 桌面、平台与可选协作（声明：`core_native`；09 桌面与工作台 / 15 移动、同步与协作；9 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | GET /api/v1/system/version；POST /api/v1/system/shutdown；GET /api/v1/workspace/layout；POST /api/v1/workspace/layout/recover；GET /api/v1/workspace/ui-state；POST /api/v1/workspace/ui-state/clear-saved；POST /api/v1/workspace/ui-state/recover；GET /api/v1/reading-place；PUT /api/v1/reading-place；GET /api/v1/capabilities；GET /api/v1/capabilities/:capability |
| Core 命令 | system_version；layout_read；layout_write；layout_recover；ui_state_read；ui_state_write；ui_state_clear_saved；ui_state_recover；reading_place_read；reading_place_write；capabilities_list |
| worker/脚本 | 无 |
| 持久化表 | workspace_meta；capability_settings |
| 请求 | system/version 读会话身份；layout/ui-state 以 device_id/会话键读写；reading-place {workspace_id,restore_epoch,expected_revision,place}；桌面宿主与 Tauri/前端不在本后端合同。 |
| 响应/数据结构 | system/version {runtime,contract,schema_version,session_id,workspace_db,launch_protocol,actor}；layout/ui-state/reading-place 投影；无移动/同步/协作 API。 |
| 授权/拒绝 | system/version 认证后 any token；reading-place human-only；layout/ui-state 按 host guard；无移动/协作授权面；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v2/layout.schema.json；packages/contracts/v2/ui-working-state.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E2；crates/archeaxis-api/tests/layout_preferences_api.rs；crates/archeaxis-api/tests/ui_working_state_api.rs；crates/archeaxis-api/tests/session_shutdown_process.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0120#7 | 浅色 / 深色 / 专注阅读 | P19 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | layout/ui-state 路由可保存主题/阅读偏好（读回投影）；本轮 e2e 未验证主题外观；外观实现属 UI。 |
| CAP-0120#5 | 快捷键与深链接 | P03 | `NOT_IMPLEMENTED` | NONE | 快捷键/深链接无后端面；未实现/不适用。 |
| CAP-0120#8 | 移动捕获 / 阅读 / 搜索 / 复习 | GLOBAL-COLLAB | `NOT_IMPLEMENTED` | NONE | 移动捕获/阅读/搜索/复习无移动后端或同步路由；未实现。 |
| CAP-0120#9 | 可选协作与平台适配 | GLOBAL-COLLAB | `NOT_IMPLEMENTED` | NONE | 可选协作/平台适配无协作路由；未实现（F16 规划）。 |
| CAP-0120#1 | 正式桌面应用 | P19 | `FAMILY_DECLARATION_ONLY` | NONE | 正式桌面应用由 Tauri/React 宿主承担，不在后端合同；Core 只提供 loopback HTTP + system/version/shutdown。 |
| CAP-0120#2 | 统一产品界面 | P19 | `FAMILY_DECLARATION_ONLY` | NONE | 统一产品界面属前端/UI 范围；后端无对应路由。 |
| CAP-0120#3 | 桌面接入适配 | P19 | `FAMILY_DECLARATION_ONLY` | NONE | 桌面接入适配在 src-tauri 前端宿主；后端仅 launch/token/version 握手（见 HTTP 合同 §1/§2），不在本族叶验收。 |
| CAP-0120#4 | Windows显示缩放 | P19 | `FAMILY_DECLARATION_ONLY` | NONE | Windows 显示缩放属 UI/宿主；后端无对应路由。 |
| CAP-0120#6 | 普通用户能力发现 | P17 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | capabilities 列表/精确读取路由存在（编译期登记 + capability_settings）；本轮 e2e 未调用。 |

### CAP-0130 受限受控执行探索（声明：`not_implemented`；11 扩展与执行边界 / 09 桌面与工作台；10 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | POST /api/v1/jobs；POST /api/v1/jobs/:job_id/executions；GET /api/v1/jobs/:job_id；GET /api/v1/jobs/:job_id/execution-status；POST /api/v1/jobs/:job_id/executions/:request_id/cancel；GET /api/v1/jobs/:job_id/outputs/:kind；GET /api/v1/capabilities；GET /api/v1/capabilities/:capability；PUT /api/v1/capabilities/:capability/enabled；GET /api/v1/extensions；GET /api/v1/extensions/:extension_id；POST /api/v1/machine/tasks；GET /api/v1/machine/tasks/:task_id |
| Core 命令 | job_enqueue；job_execute；job_get；job_execution_status；job_execution_cancel；job_output；capabilities_list；capability_set_enabled；machine_task_get |
| worker/脚本 | launch-declared worker routes（受 capability_settings 门控） |
| 持久化表 | capability_settings；jobs；job_attempts；job_outputs；machine_tasks |
| 请求 | job 执行需 idempotency-key+deadline；capability enabled {enabled:boolean}；extensions 只读（无 HTTP 注册/启停）；尚无受限 job 的 budget/steps/checkpoint/runner 字段。 |
| 响应/数据结构 | job state/output；capabilities provider/health/enabled/health_basis/is_default/fallback；extensions archeaxis.extensions/v1（admitted worker manifests + rejected EXT_*）；disabled 409 AAK-CAP-001、未知状态 503 AAK-CAP-002。 |
| 授权/拒绝 | any token；执行仍受 enabled/注册路由/worker 约束；extensions 读回仅注册 manifest，不执行；无插件/技能/provider/tool kind；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v1/extension-manifest.schema.json；packages/contracts/v1/job-status.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；crates/archeaxis-api/tests/capability_fail_closed.rs；crates/archeaxis-api/tests/capability_settings_process.rs；crates/archeaxis-api/tests/capability_withdrawal_jobs.rs；crates/archeaxis-api/tests/contract_capability_registry.rs；crates/archeaxis-api/tests/extensions_api.rs；crates/archeaxis-api/tests/job_journal_api.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0130#7 | 外部内容静态可信呈现 | P07 | `NOT_IMPLEMENTED` | NONE | 外部内容静态可信呈现未实现（F19）。 |
| CAP-0130#1 | 有限知识处理任务 | P22 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 通用 jobs/job_attempts/job_outputs 路由存在；无受限任务主体/预算字段；本轮 E1 只验证普通 worker job。 |
| CAP-0130#2 | 主体与对象范围 | P22 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 对象范围仅间接由 input_ref/source/context grant 限制；无 '主体与对象范围' 独立字段；本轮未验。 |
| CAP-0130#3 | 步骤 / 预算 | P22 | `NOT_IMPLEMENTED` | NONE | 步骤/预算无后端字段/路由（F17 规划）；不得显示预算成功。 |
| CAP-0130#4 | 取消、恢复点与运行记录 | P22 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | job execution-status/cancel 与 job journal 路由存在；本轮 e2e 未专门验证取消/恢复点；无 checkpoint。 |
| CAP-0130#5 | 受限任务执行 | P22 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1/E2 普通 text worker job 在 capability 门控下执行；无受限 runner/预算；不是完全受限任务执行能力。 |
| CAP-0130#8 | API / CLI / SDK / MCP | P15 | `NOT_IMPLEMENTED` | NONE | API/CLI/SDK/MCP 专用适配未集成（F20–F23 规划）；现有 Core loopback HTTP 不等于这些适配。 |
| CAP-0130#9 | 外部生产者与human guard | GLOBAL-COLLAB | `FAMILY_DECLARATION_ONLY` | NONE | 外部生产者与 human guard：现有 human-only 路由的 403 有验证，但外部生产者/审阅守门无独立实现；不可据此称该叶已实现。 |
| CAP-0130#10 | 复杂编排交由外部工具处理 | GLOBAL-COLLAB | `NOT_IMPLEMENTED` | NONE | 复杂编排归外部工具，AAOS 不提供编排后端；未实现（F24 规划）。 |
| CAP-0130#6 | 执行引擎、插件、技能、服务与工具的身份 | P15 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 扩展身份仅 /extensions 只读的 kind=worker manifest（worker.<capability>）；plugin/skill/provider/tool 被 REFUSE（EXT_UNKNOWN_KIND）；无 HTTP 注册。 |

### CAP-0140 备份、同步与发布（声明：`core_native`；08 本地记录与恢复 / 15 移动、同步与协作；10 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | GET /api/v1/workspace/backups；POST /api/v1/workspace/backups；POST /api/v2/workspace/restore/preview；GET /api/v1/documents/:document_id/export；GET /api/v1/documents/:document_id/package；POST /api/v1/document-packages/import；GET /api/v1/system/version；POST /api/v1/system/shutdown |
| Core 命令 | workspace_backups；workspace_backup；document_export；document_package_export；document_package_import；system_version |
| worker/脚本 | 无 |
| 持久化表 | workspace_meta；（备份覆盖全部 37 表 + CAS；恢复 pre-restore 副本） |
| 请求 | backup 创建无 caller path（产品自有目录）；restore preview 验证选定备份/对象；文档 export format=markdown\|obsidian\|canvas；package export/import；实际恢复走维护命令/owner 路径，不是任意 HTTP 还原。 |
| 响应/数据结构 | 备份 manifest（SHA/bytes/schema/SQLite version/原件 hash）；restore preview 校验结果；export 文件+manifest；维护恢复写入独立库并保留 pre-restore 副本；无发布/升级 HTTP。 |
| 授权/拒绝 | backups 列表/restore preview any token；backup 创建 human-only；维护恢复需 owner/维护授权；发布/升级未授权；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v2/workspace-restore.schema.json；packages/contracts/v1/loss-receipt.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；E3；E4；crates/archeaxis-api/tests/workspace_backup_publish.rs；crates/archeaxis-api/tests/benchmark_backup_restore.rs；crates/archeaxis-api/tests/document_package_api.rs；crates/archeaxis-api/tests/document_canvas_export.rs；crates/archeaxis-api/tests/maintenance_cli.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0140#5 | 三方冲突与撤回 | P20 | `NOT_IMPLEMENTED` | NONE | 三方冲突与撤回无后端实现；E4 仅两方冲突。 |
| CAP-0140#8 | 单人离线优先 | P07 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1/E2/E3/E4 均在 loopback 本地运行、无外发；未做断网/多端同步验证，不等同完整离线产品验收。 |
| CAP-0140#1 | 导出与可迁出 | P05 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 验证 document export canvas + manifest 损失/未知保留；E4 验证 Vault 导出；document package 迁出仅代码/单测。 |
| CAP-0140#4 | 文件同步 / 对象同步 | GLOBAL-COLLAB | `NOT_IMPLEMENTED` | NONE | 文件同步/对象同步无后端 API/同步表；未实现（F16 规划）。 |
| CAP-0140#9 | Yjs不替代权限与认可 | GLOBAL-COLLAB | `NOT_IMPLEMENTED` | NONE | 无 Yjs 协作路由/权限模型集成；未实现。 |
| CAP-0140#7 | 发布与安装态 | P15 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 只有 system/version 只读身份；无发布/安装/升级 API；E2 读过 system/version（200）。 |
| CAP-0140#2 | 一致备份 | P19 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E3 验证 live workspace backup 201、重启后 backups list 200、manifest/SHA 可读回。 |
| CAP-0140#3 | 独立副本恢复 | P19 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E3 验证 restore preview 200 + maintenance restore 到独立库 exit 0 + 恢复后 Core 读回 material document；旧库保留 pre-restore 副本。 |
| CAP-0140#6 | 迁移 | P19 | `NOT_IMPLEMENTED` | NONE | 历史迁移暂停/未执行；archive/backup/restore 不等同 legacy 数据迁移，旧 M0 27 阶段仅临时副本历史。 |
| CAP-0140#10 | 加密密钥恢复 | P19 | `NOT_IMPLEMENTED` | NONE | 加密密钥恢复无后端实现/密钥表；未实现。 |

### CAP-0150 模型、Provider 与数据出境治理（声明：`not_implemented`；07 模型与权限 / 06 AI 知识复用；10 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | GET /api/v1/model-providers；POST /api/v1/model-providers/resolve；GET /api/v1/model-configuration；POST /api/v1/model-configuration/resolve；GET /api/v1/configuration-plans；GET /api/v1/capabilities；PUT /api/v1/capabilities/:capability/enabled；POST /api/v1/research/public/egress-grants；POST /api/v1/research/public/egress-grants/revoke；POST /api/v1/ai/context-packets；POST /api/v1/machine/answers；POST /api/v1/machine/retests；GET /api/v1/machine/configuration；POST /api/v1/machine/inventory；POST /api/v1/operation-readiness |
| Core 命令 | model_providers_list；model_provider_resolve；model_configuration_get；model_configuration_put；model_configuration_resolve；configuration_plans_read；capabilities_list；capability_set_enabled；public_research_egress_grant；public_research_egress_revoke；machine_configuration；machine_inventory；operation_readiness |
| worker/脚本 | machine.answer；search.semantic；research.public |
| 持久化表 | workspace_meta；capability_settings；machine_tasks；public_research_runs |
| 请求 | model-providers/resolve 严格 {purpose,lane,model?,fallback_mode?,fallback?}（ModelId 正则/≤160、fallback≤8）；egress grants 严格 {workspace_id,restore_epoch,query,families,limit,purpose,destination,ttl_seconds}；context grant 用于 answer/retest。 |
| 响应/数据结构 | archeaxis.model-provider-registry/v1（只读注册表，无凭据/价格/端点）；archeaxis.model-provider-resolution/v1（execution NOT_WIRED/EXISTING_CHANNEL_NOT_WIRED、invoked false、real_calls 0、authorization NOT_GRANTED）；egress grant/refusal {reason_code,knowledge_admission}；capability enabled 来自 capability_settings。 |
| 授权/拒绝 | model-providers 读取/解析 any token；egress grants/public research human-only；capabilities enabled any token；machine answer/retest 需 current context grant；实际模型调用未授权；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v1/model-provider.schema.json；packages/contracts/v1/public-research-egress.schema.json；packages/contracts/v2/model-configuration.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；E2；crates/archeaxis-api/tests/model_provider_api.rs；crates/archeaxis-api/tests/model_configuration_api.rs；crates/archeaxis-api/tests/configuration_plans_api.rs；crates/archeaxis-api/tests/context_grant_api.rs；crates/archeaxis-api/tests/public_research_egress.rs；crates/archeaxis-api/tests/contract_constant_fields.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0150#5 | 用途范围权限 | P13 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 验证 version-bound context grant 与撤销后 403；E2 验证 purpose 解析；用途范围权限未覆盖全部模型/工具。 |
| CAP-0150#1 | 模型与服务提供方 | P19 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E2 GET /model-providers 返回 providers/models；resolve 返回只读计划（NOT_WIRED、real_calls 0）；不是真实 provider 调用。 |
| CAP-0150#2 | FAST / DEEP逻辑档位 | P19 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E2 以 lane=fast 与 lane=deep 调 resolve（answer/embedding/speech）；规划层验证，不表示模型已执行。 |
| CAP-0150#3 | 本地8GB按需排队 | P19 | `NOT_IMPLEMENTED` | NONE | 本地 8GB 按需排队无后端调度/队列实现；未实现。 |
| CAP-0150#4 | 预算 / 额度未知态 | P19 | `NOT_IMPLEMENTED` | NONE | 预算/额度/未知态无真实计费/额度 API；resolver 明确 authorization NOT_GRANTED，但这不是额度治理实现。 |
| CAP-0150#8 | 调用资格 | P19 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E1 拒绝撤销/缺失 grant 的答案请求；E2 capability 状态/解析路由存在；调用资格未覆盖全部模型/工具。 |
| CAP-0150#9 | 无额度照常保存 | P19 | `PARTIAL_CORE_FLOW_VERIFIED` | FAMILY_AGGREGATE | E2 在 model-provider resolve 503 的未初始化状态下仍可普通文档保存/阅读；E1 离线保存；无额度系统本身。 |
| CAP-0150#10 | 参数训练实验资源与回滚 | P19 | `NOT_IMPLEMENTED` | NONE | 参数训练实验资源与回滚未实现（F13）。 |
| CAP-0150#6 | 数据出境 / 目的地 | P19 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | public research egress grant/revoke + 固定 destination=public_research 路由存在；本轮 e2e 未运行外发。 |
| CAP-0150#7 | 安全凭据引用 | P19 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | model configuration 仅报告 credential_bound 布尔/不返回 key；凭据引用无独立安全存储 API；本轮未跑配置写。 |

### CAP-0160 可视化与空间学习表征（声明：`not_implemented`；12 视觉表达 / 14 空间记忆与沉浸；9 叶）

| 共享面 | 内容 |
| --- | --- |
| HTTP route | POST /api/v1/imports；POST /api/v1/documents；PUT /api/v1/documents/:document_id/draft；GET /api/v1/documents/:document_id/export；GET /api/v1/documents/:document_id/relations；GET /api/v1/documents/:document_id/collection；GET /api/v1/workspace/layout；POST /api/v1/courses/openmaic/outlines/generate-interactive；POST /api/v1/courses/openmaic/scenes |
| Core 命令 | document_create；document_draft；document_export；document_graph；collection_query；layout_read；course_openmaic_interactive_outline_generate；course_openmaic_scene_create |
| worker/脚本 | canvas.structure；course.openmaic.outline-model；services/learning-providers/openmaic/* |
| 持久化表 | documents；document_versions；canvas_projections；canvas_projection_nodes；canvas_projection_edges；general_courses；workspace_meta |
| 请求 | 画布由 canvas 源 + 固定版本文档 + export?format=canvas 承载；关系图/分步/对照可由 document relations/collection 承载；空间/3D/XR/动画无后端面。 |
| 响应/数据结构 | document export（canvas + manifest/损失/保留未知字段）；relations/collection 版本化投影；OpenMAIC interactive 候选；空间投影无。 |
| 授权/拒绝 | 文档写入 human-only；export/relations/collection/layout any token；空间/3D 不适用；401 AAK-AUTH-001（JSON {"code","message","retryable":false}）：缺/重复/不匹配 launch 凭据；403 AAK-AUTH-002（JSON）：携带任何 Origin 头；403 纯文本：actor guard（human-only 路由收到 machine；machine-only 路由收到 human） |
| schema/合同引用 | packages/contracts/v1/core-document.schema.json；packages/contracts/v1/courseware-artifact.schema.json；docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#3 |
| 验收/测试 | E1；crates/archeaxis-api/tests/document_canvas_export.rs；crates/archeaxis-api/tests/collection_state_api.rs；crates/archeaxis-api/tests/expression_state_api.rs；crates/archeaxis-api/tests/layout_preferences_api.rs |

| ID | 能力 | 落点 | 状态 | 证据范围 | 说明 |
| --- | --- | --- | --- | --- | --- |
| CAP-0160#2 | 画布 | P21 | `REAL_CORE_FLOW_VERIFIED` | LEAF | E1 designer 的 canvas source→文档 V1/V2→canvas 导出往返，保留未知字段、拒绝 stale。 |
| CAP-0160#3 | 关系图 / 分步 / 对照 | P21 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 关系图/分步/对照无独立图布局 API；由 document relations/collection 承载；本轮未做图/对照 e2e。 |
| CAP-0160#7 | 布局与知识真值分开 | P21 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | workspace layout/ui-state 与知识/文档版本分表分路由，布局不是知识真值；本轮未专门验证该分离语义。 |
| CAP-0160#1 | 可视化 | P07 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 可视化无独立后端面；仅文档导出/canvas/interactive 候选路由；不等同可视化产品能力。 |
| CAP-0160#4 | 教学表达 | P07 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | FAMILY_AGGREGATE | 教学表达由 courses render/OpenMAIC 候选承载；本轮未跑课程渲染/真实模型。 |
| CAP-0160#8 | 可信本地呈现 | P07 | `NOT_IMPLEMENTED` | NONE | 可信本地呈现（外部内容静态受限呈现）未实现（F19）。 |
| CAP-0160#9 | 离线文本降级 | P07 | `NOT_IMPLEMENTED` | NONE | 离线文本降级未实现；不得称已支持。 |
| CAP-0160#5 | 记忆地图 | P21 | `NOT_IMPLEMENTED` | NONE | 记忆地图未实现（CAP-0080 空间族未实现）。 |
| CAP-0160#6 | 空间投影 | P21 | `NOT_IMPLEMENTED` | NONE | 空间投影未实现（CAP-0080 空间族未实现）。 |

## 6. 22 个页面职责的页级后端面（UI-xx）

页面职责项状态固定为 `PAGE_ROUTE_ONLY`；列出该页真实承载的页级接口与页级证据，**不是该页叶能力独立验收**。页级 e2e 仅表示该页部分路径被 E1–E4 覆盖。

### P01 今日工作台（1 条）

- 页级 HTTP：GET /api/v1/reading-place；PUT /api/v1/reading-place；GET /api/v1/workspace/layout；POST /api/v1/workspace/layout/recover；GET /api/v1/workspace/ui-state；POST /api/v1/workspace/ui-state/recover；POST /api/v1/workspace/ui-state/clear-saved
- 页级 Core 命令：reading_place_read；reading_place_write；layout_read；layout_write；layout_recover；ui_state_read；ui_state_write；ui_state_clear_saved；ui_state_recover
- 页级 e2e/测试：E2；crates/archeaxis-api/tests/layout_preferences_api.rs；crates/archeaxis-api/tests/ui_working_state_api.rs
- 页级边界：E2 实际验证 reading-place GET/PUT/422/409 与恢复读回；布局/UI 状态为代码注册，无本证据集 e2e。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-01 | 今日工作台 | `PAGE_ROUTE_ONLY` | E2 实际验证 reading-place GET/PUT/422/409 与恢复读回；布局/UI 状态为代码注册，无本证据集 e2e。 |

### P02 知识库（39 条）

- 页级 HTTP：POST /api/v1/imports；POST /api/v1/jobs；POST /api/v1/jobs/:job_id/executions；GET /api/v1/sources；GET /api/v1/sources/:source_id；GET /api/v1/sources/:source_id/original；GET /api/v1/documents；GET /api/v1/documents/:document_id；PUT /api/v1/documents/:document_id/draft；GET /api/v1/search；POST /api/v1/search/semantic；POST /api/v1/knowledge-items/from-transform；POST /api/v1/knowledge-items/:id/review-decisions
- 页级 Core 命令：source_import；source_get；sources_list；source_original；documents_list；document_get；document_draft；search；semantic_search；knowledge_from_transform；knowledge_review
- 页级 e2e/测试：E1、E2、E4；crates/archeaxis-api/tests/document_draft_loop.rs；crates/archeaxis-api/tests/document_pagination.rs；crates/archeaxis-api/tests/contract_semantic_search.rs
- 页级边界：页级：导入、文档读取/草稿/版本/导出、知识候选与评审有 e2e；search/semantic 与部分格式路由为代码注册。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-02 | 知识库 | `PAGE_ROUTE_ONLY` | 页级：导入、文档读取/草稿/版本/导出、知识候选与评审有 e2e；search/semantic 与部分格式路由为代码注册。 |

### P03 阅读与编辑（24 条）

- 页级 HTTP：GET /api/v1/sources/:source_id/original；GET /api/v1/sources/:source_id/anchors；GET /api/v1/sources/:source_id/anchors/:anchor_id/resolve；GET /api/v1/documents/:document_id；POST /api/v1/documents；PUT /api/v1/documents/:document_id/draft；GET /api/v1/documents/:document_id/versions/:version；POST /api/v1/documents/:document_id/restore；GET /api/v1/documents/:document_id/export；GET /api/v1/documents/:document_id/package；POST /api/v1/document-packages/import；GET/PUT /api/v1/reading-place
- 页级 Core 命令：source_original；anchors_list；anchor_resolve；document_get；document_create；document_draft；document_version；document_restore；document_export；document_package_export；document_package_import；reading_place_read；reading_place_write
- 页级 e2e/测试：E1、E2；crates/archeaxis-api/tests/document_draft_loop.rs；crates/archeaxis-api/tests/state_identity_restart.rs；crates/archeaxis-api/tests/protected_document_restore.rs
- 页级边界：页级：阅读位置、锚点、草稿/版本/历史、CSV/ODS/SRT 转换读回、canvas 导出均有 e2e；PDF/OCR/Office 等未在本证据集运行。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-03 | 阅读与编辑 | `PAGE_ROUTE_ONLY` | 页级：阅读位置、锚点、草稿/版本/历史、CSV/ODS/SRT 转换读回、canvas 导出均有 e2e；PDF/OCR/Office 等未在本证据集运行。 |

### P04 双链与知识图谱（10 条）

- 页级 HTTP：POST /api/v1/vault/links；POST /api/v1/vault/links/record；GET /api/v1/documents/:document_id/relations；GET /api/v1/documents/:document_id/collection；POST /api/v1/ingest-batches/:batch_id/members/:ordinal/relations；PUT /api/v1/ingest-batches/:batch_id/documents/:document_id/vault-relations
- 页级 Core 命令：document_graph；collection_query；ingest_member_relations_apply；vault_links；vault_links_record
- 页级 e2e/测试：E4；crates/archeaxis-api/tests/contract_vault_links.rs；crates/archeaxis-api/tests/ingest_relations.rs；crates/archeaxis-api/tests/contract_vault_members.rs
- 页级边界：E4 用 Core vault 投影验证 Obsidian Wikilink/反链/未解决引用；图算法/别名消歧/GraphRAG 未实现。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-04 | 双链与知识图谱 | `PAGE_ROUTE_ONLY` | E4 用 Core vault 投影验证 Obsidian Wikilink/反链/未解决引用；图算法/别名消歧/GraphRAG 未实现。 |

### P05 研究空间（44 条）

- 页级 HTTP：POST /api/v1/research/public/search；POST /api/v1/research/public/read；POST /api/v1/research/public/list；POST /api/v1/research/public/cancel；POST /api/v1/research/public/materialize；POST /api/v1/research/public/egress-grants；POST /api/v1/research/public/egress-grants/revoke；POST /api/v1/research/experiments；POST /api/v1/research/experiments/run；POST /api/v1/research/experiments/read；POST /api/v1/research/experiments/list；POST /api/v1/documents；POST /api/v1/knowledge-items/from-research-transform；POST /api/v1/machine/rubrics；POST /api/v1/machine/evaluations
- 页级 Core 命令：public_research_search；public_research_read；public_research_list；public_research_cancel；public_research_materialize；public_research_egress_grant；public_research_egress_revoke；knowledge_from_research_transform；document_create；machine_rubric_create；machine_evaluation_create
- 页级 e2e/测试：E1；crates/archeaxis-api/tests/public_research_api.rs；crates/archeaxis-api/tests/public_research_egress.rs；crates/archeaxis-api/tests/reproducible_experiment_api.rs；crates/archeaxis-api/tests/research_state_api.rs；crates/archeaxis-api/tests/source_bound_knowledge_api.rs
- 页级边界：E1 scholar/expert 覆盖研究文档 V1/V2、固定 research_origin、反证/评审、rubric；公共研究 worker 与 experiments 仅代码注册/单测，未被本轮 e2e 运行。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-05 | 研究空间 | `PAGE_ROUTE_ONLY` | E1 scholar/expert 覆盖研究文档 V1/V2、固定 research_origin、反证/评审、rubric；公共研究 worker 与 experiments 仅代码注册/单测，未被本轮 e2e 运行。 |

### P06 学习路径（12 条）

- 页级 HTTP：GET /api/v1/learning/items；GET /api/v1/learning/items/:item_key/state；POST /api/v1/learning/items/:item_key/references；POST /api/v1/learning/items/:item_key/assessment；POST /api/v1/learning/reviews；POST /api/v1/learning/events；POST /api/v1/learning/deeptutor/question-view；POST /api/v1/learning/deeptutor/teaching-feedback；GET /api/v2/teaching/records；POST /api/v2/teaching/records
- 页级 Core 命令：learning_items；learning_state；learning_history；learning_reference；assessment_create；assessment_get；learning_review；learning_deeptutor_question_view；learning_deeptutor_teaching_feedback；teaching_list；teaching_get；teaching_create
- 页级 e2e/测试：E1、E3；crates/archeaxis-api/tests/learning_schedule_api.rs；crates/archeaxis-api/tests/learning_state_api.rs；crates/archeaxis-api/tests/learning_events_api.rs；crates/archeaxis-api/tests/provider_learning_api.rs；crates/archeaxis-api/tests/deeptutor_learning_journey.rs
- 页级边界：页级：E1 验证 learning references/assessment/FSRS review/重放/冲突/state/events；E3 验证 practice import/activity/grade。诊断、先修、认知负荷等 AI 教学能力未找到独立后端面。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-06 | 学习路径 | `PAGE_ROUTE_ONLY` | 页级：E1 验证 learning references/assessment/FSRS review/重放/冲突/state/events；E3 验证 practice import/activity/grade。诊断、先修、认知负荷等 AI 教学能力未找到独立后端面。 |

### P07 课程与视觉教学（23 条）

- 页级 HTTP：GET /api/v1/courses；POST /api/v1/courses；POST /api/v1/courses/from-knowledge；GET /api/v1/courses/:id；POST /api/v1/courses/:id/render；POST /api/v1/courses/:id/lesson-snapshot；POST /api/v1/courses/:id/lesson-snapshot/read；POST /api/v1/courses/openmaic/scenes；POST /api/v1/courses/openmaic/scenes/generate；POST /api/v1/courses/openmaic/outlines；POST /api/v1/courses/openmaic/outlines/generate；POST /api/v1/courses/openmaic/outlines/generate-interactive；POST /api/v1/courses/openmaic/package-projection；POST /api/v1/courses/openmaic/pptx-visual-import
- 页级 Core 命令：course_list；course_get；course_render；course_from_knowledge；course_lesson_snapshot_save；course_lesson_snapshot_read；course_openmaic_scene_create；course_openmaic_scene_generate；course_openmaic_outline_generate；course_openmaic_interactive_outline_generate；course_openmaic_package_projection；course_openmaic_pptx_visual_import
- 页级 e2e/测试：无本轮 e2e；crates/archeaxis-api/tests/openmaic_scene_runtime.rs；crates/archeaxis-api/tests/openmaic_outline_runtime.rs；crates/archeaxis-api/tests/openmaic_package_projection.rs；crates/archeaxis-api/tests/contract_general_course.rs；crates/archeaxis-api/tests/contract_course_unavailable.rs
- 页级边界：页级：OpenMAIC/course 路由在源码与合同/单测中登记；本轮 E1/E2/E3 没有跑真实课程生成、渲染或 OpenMAIC worker。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-07 | 课程与视觉教学 | `PAGE_ROUTE_ONLY` | 页级：OpenMAIC/course 路由在源码与合同/单测中登记；本轮 E1/E2/E3 没有跑真实课程生成、渲染或 OpenMAIC worker。 |

### P08 教学需求（3 条）

- 页级 HTTP：POST /api/v1/courses/openmaic/outlines；POST /api/v1/courses/openmaic/outlines/generate；POST /api/v1/courses/openmaic/outlines/generate-interactive；POST /api/v2/teaching/records；GET /api/v2/teaching/records
- 页级 Core 命令：course_openmaic_outline_generate；course_openmaic_interactive_outline_generate；teaching_create；teaching_list
- 页级 e2e/测试：无本轮 e2e；crates/archeaxis-api/tests/openmaic_outline_runtime.rs；crates/archeaxis-api/tests/openmaic_interactive_outline_generate_runtime.rs；crates/archeaxis-api/tests/openmaic_outline_generate_runtime.rs
- 页级边界：页级：大纲生成路由与单测存在；本轮 e2e 未执行课程生成，无真实模型调用。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-08 | 教学需求 | `PAGE_ROUTE_ONLY` | 页级：大纲生成路由与单测存在；本轮 e2e 未执行课程生成，无真实模型调用。 |

### P09 表达方案审阅（3 条）

- 页级 HTTP：POST /api/v1/courses/openmaic/outlines/generate-interactive；POST /api/v1/courses/openmaic/package-projection；POST /api/v1/courses/openmaic/scenes；POST /api/v2/teaching/imports/preview；POST /api/v2/teaching/imports
- 页级 Core 命令：course_openmaic_interactive_outline_generate；course_openmaic_package_projection；course_openmaic_scene_create；teaching_import_preview；teaching_import
- 页级 e2e/测试：无本轮 e2e；crates/archeaxis-api/tests/openmaic_package_projection.rs；crates/archeaxis-api/tests/openmaic_scene_runtime.rs；crates/archeaxis-api/tests/teaching_state_api.rs
- 页级边界：页级：表达方案审阅相关路由存在；本轮未运行真实方案生成/审阅 e2e。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-09 | 表达方案审阅 | `PAGE_ROUTE_ONLY` | 页级：表达方案审阅相关路由存在；本轮未运行真实方案生成/审阅 e2e。 |

### P10 交付登记与版本（4 条）

- 页级 HTTP：POST /api/v1/courses/:id/render；POST /api/v1/courses/:id/lesson-snapshot；POST /api/v1/courses/:id/lesson-snapshot/read；GET /api/v2/teaching/records；GET /api/v2/teaching/records/:id/export；GET /api/v1/documents/:document_id/export；GET /api/v1/documents/:document_id/package；POST /api/v1/document-packages/import
- 页级 Core 命令：course_render；course_lesson_snapshot_save；course_lesson_snapshot_read；teaching_list；teaching_export；document_export；document_package_export；document_package_import
- 页级 e2e/测试：无本轮 e2e；crates/archeaxis-api/tests/contract_general_course.rs；crates/archeaxis-api/tests/teaching_state_api.rs；crates/archeaxis-api/tests/document_package_api.rs
- 页级边界：页级：课程渲染/快照/交付登记路由存在；本轮未执行课程渲染；文档导出在 E1 部分验证。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-10 | 交付登记与版本 | `PAGE_ROUTE_ONLY` | 页级：课程渲染/快照/交付登记路由存在；本轮未执行课程渲染；文档导出在 E1 部分验证。 |

### P11 练习与 Teach-back（15 条）

- 页级 HTTP：POST /api/v1/learning/reviews；POST /api/v1/learning/events；POST /api/v1/learning/deeptutor/question-view；POST /api/v1/learning/deeptutor/practice-import；POST /api/v1/learning/deeptutor/practice-grade；POST /api/v1/learning/deeptutor/practice-grade/reconcile；POST /api/v1/learning/provider-activities；GET /api/v1/learning/provider-activities/:activity_id；POST /api/v1/learning/provider-activities/:activity_id/attempts；POST /api/v1/learning/provider-activities/:activity_id/attempts/:attempt_id/submit；POST /api/v1/learning/provider-activities/:activity_id/attempts/:attempt_id/cancel；GET/PUT /api/v1/learning/provider-activities/:activity_id/attempts/:attempt_id/answer-draft
- 页级 Core 命令：learning_review；learning_deeptutor_question_view；learning_deeptutor_practice_import；learning_deeptutor_practice_grade；learning_provider_activity_create；learning_provider_activity_get；learning_provider_attempt_start；learning_provider_attempt_submit；learning_provider_attempt_cancel；learning_provider_answer_draft_read；learning_provider_answer_draft_write
- 页级 e2e/测试：E1、E3；crates/archeaxis-api/tests/deeptutor_practice_import.rs；crates/archeaxis-api/tests/deeptutor_grade_contract.rs；crates/archeaxis-api/tests/grade_dispatch_reconcile.rs；crates/archeaxis-api/tests/provider_learning_api.rs；crates/archeaxis-api/tests/provider_learning_retake.rs
- 页级边界：页级：E3 验证 practice import/grade/disposition/replay/restart/backup；E1 验证 FSRS review；E3 的评分上游为本地合成夹具，不是真实 DeepTutor/模型。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-11 | 练习与 Teach-back | `PAGE_ROUTE_ONLY` | 页级：E3 验证 practice import/grade/disposition/replay/restart/backup；E1 验证 FSRS review；E3 的评分上游为本地合成夹具，不是真实 DeepTutor/模型。 |

### P12 反馈与修订（4 条）

- 页级 HTTP：POST /api/v1/learning/deeptutor/teaching-feedback；POST /api/v1/learning/deeptutor/question-candidates/accept；POST /api/v1/knowledge/:id/review/versioned；POST /api/v1/knowledge-items/:id/review-decisions；PUT /api/v1/documents/:document_id/draft；POST /api/v1/learning/provider-activities/:activity_id/attempts/:attempt_id/submit
- 页级 Core 命令：learning_deeptutor_teaching_feedback；learning_deeptutor_question_accept；knowledge_review；document_draft；learning_provider_attempt_submit
- 页级 e2e/测试：E1、E3；crates/archeaxis-api/tests/deeptutor_teaching_feedback_runtime.rs；crates/archeaxis-api/tests/deeptutor_question_accept_runtime.rs；crates/archeaxis-api/tests/knowledge_ledger.rs
- 页级边界：页级：E1 验证知识修订/版本化与纠正晋升；E3 验证评分/attempt；teaching-feedback 与 question-candidates/accept 未见本轮 e2e。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-12 | 反馈与修订 | `PAGE_ROUTE_ONLY` | 页级：E1 验证知识修订/版本化与纠正晋升；E3 验证评分/attempt；teaching-feedback 与 question-candidates/accept 未见本轮 e2e。 |

### P13 AI 知识与项目记忆（22 条）

- 页级 HTTP：GET /api/v1/ai/assets；POST /api/v1/ai/context-packets；GET /api/v1/machine/contexts；GET /api/v1/machine/tasks/:task_id；POST /api/v1/ai/context-packets；POST /api/v1/knowledge-items/:id/review-decisions；POST /api/v1/conversation/sessions；POST /api/v1/conversation/history；POST /api/v1/conversation/requests；POST /api/v1/conversation/cancel；POST /api/v1/conversation/status；GET /api/v1/character-memory；GET /api/v1/character-memory/context；GET /api/v1/character-memory/export
- 页级 Core 命令：ai_assets_list；ai_asset_packet；machine_task_get；knowledge_review；conversation_session_create；conversation_history；conversation_request；conversation_cancel；conversation_status；character_memory_get；character_memory_context；character_memory_export
- 页级 e2e/测试：E1；crates/archeaxis-api/tests/ai_assets_api.rs；crates/archeaxis-api/tests/machine_asset_context_api.rs；crates/archeaxis-api/tests/context_grant_api.rs；crates/archeaxis-api/tests/conversation_api.rs；crates/archeaxis-api/tests/character_memory_api.rs
- 页级边界：页级：E1 验证 AI asset adoption、context packet prepare/exact retry/audit、grant revoke 后 403；conversation/character-memory 未见本轮 e2e。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-13 | AI 知识与项目记忆 | `PAGE_ROUTE_ONLY` | 页级：E1 验证 AI asset adoption、context packet prepare/exact retry/audit、grant revoke 后 403；conversation/character-memory 未见本轮 e2e。 |

### P14 纠正、评测与复测（7 条）

- 页级 HTTP：POST /api/v1/machine/corrections；POST /api/v1/machine/retests；POST /api/v1/machine/answers；POST /api/v1/machine/rubrics；GET /api/v1/machine/rubrics；POST /api/v1/machine/evaluations；GET /api/v1/machine/evaluations；GET /api/v1/machine/tasks/:task_id；GET /api/v1/machine/answers/:task_id/snapshot；GET /api/v1/machine/benchmark-cases；GET /api/v1/machine/benchmark-cases/:case_id；GET /api/v1/machine/benchmark-trials；GET /api/v1/machine/benchmark-trials/:trial_id
- 页级 Core 命令：machine_answer；machine_correction；machine_retest；machine_task_get；machine_rubric_create；machine_evaluation_create；machine_answer_snapshot；benchmark_cases_list；benchmark_case_get；benchmark_trials_list；benchmark_trial_get
- 页级 e2e/测试：E1；crates/archeaxis-api/tests/machine_correction_loop.rs；crates/archeaxis-api/tests/contract_machine_correction.rs；crates/archeaxis-api/tests/contract_machine_retest.rs；crates/archeaxis-api/tests/blind_benchmark_api.rs
- 页级边界：页级：E1 engineer 验证受控 machine answer→human correction→accepted successor→retest；rubric/evaluation 创建；benchmark 读接口未在本轮 e2e。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-14 | 纠正、评测与复测 | `PAGE_ROUTE_ONLY` | 页级：E1 engineer 验证受控 machine answer→human correction→accepted successor→retest；rubric/evaluation 创建；benchmark 读接口未在本轮 e2e。 |

### P15 资源与扩展（10 条）

- 页级 HTTP：GET /api/v1/capabilities；GET /api/v1/capabilities/:capability；PUT /api/v1/capabilities/:capability/enabled；PUT /api/v1/capabilities/template.T3/definition；GET /api/v1/extensions；GET /api/v1/extensions/:extension_id；GET /api/v1/model-providers；POST /api/v1/model-providers/resolve；GET /api/v1/model-configuration；POST /api/v1/model-configuration/resolve；GET /api/v1/configuration-plans；POST /api/v1/operation-readiness
- 页级 Core 命令：capabilities_list；capability_set_enabled；capability_template_change；capability_template_read；model_providers_list；model_provider_resolve；model_configuration_get；model_configuration_put；model_configuration_resolve；configuration_plans_read；operation_readiness
- 页级 e2e/测试：E2；crates/archeaxis-api/tests/extensions_api.rs；crates/archeaxis-api/tests/contract_capability_registry.rs；crates/archeaxis-api/tests/capability_fail_closed.rs；crates/archeaxis-api/tests/model_provider_api.rs；tests/contract/test_extension_manifest_contract.py
- 页级边界：页级：E2 验证 model-providers 读取/计划解析；capabilities/extensions 读回为代码注册/单测，未在本轮 e2e 运行；F18 未来扩展身份不等于当前已有 plugin/skill/provider/tool 注册表。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-15 | 资源与扩展 | `PAGE_ROUTE_ONLY` | 页级：E2 验证 model-providers 读取/计划解析；capabilities/extensions 读回为代码注册/单测，未在本轮 e2e 运行；F18 未来扩展身份不等于当前已有 plugin/skill/provider/tool 注册表。 |

### P16 导入、导出与互通（231 条）

- 页级 HTTP：POST /api/v1/imports；POST /api/v1/jobs；POST /api/v1/jobs/:job_id/executions；GET /api/v1/sources/:source_id/jobs/:job_id/transform；GET /api/v1/documents/:document_id/export；GET /api/v1/documents/:document_id/package；POST /api/v1/document-packages/import；GET/POST /api/v1/ingest-batches；GET /api/v1/ingest-batches/:batch_id；POST /api/v1/ingest-batches/:batch_id/imports；POST /api/v1/ingest-batches/:batch_id/jobs；PUT /api/v1/ingest-batches/:batch_id/members/:ordinal/relations；PUT /api/v1/ingest-batches/:batch_id/documents/:document_id/vault-relations；POST /api/v1/vault/members；POST /api/v1/vault/links；POST /api/v1/vault/links/record；POST /api/v1/mobile/materials
- 页级 Core 命令：source_import；job_enqueue；job_execute；source_job_transform；document_export；document_package_export；document_package_import；ingest_batch_register；ingest_batches_list；ingest_batch_get；ingest_member_import；ingest_member_enqueue；ingest_member_relations_apply；mobile_materials
- 页级 e2e/测试：E1、E2、E4；crates/archeaxis-api/tests/ingest_batches_api.rs；crates/archeaxis-api/tests/ingest_relations.rs；crates/archeaxis-api/tests/document_package_api.rs；tests/test_obsidian_vault_exchange.py；tests/test_b05_obsidian_real_roundtrip.py；crates/archeaxis-api/tests/mobile_material.rs；frontend/src/__tests__/MobileMaterials.test.tsx
- 页级边界：页级：E4 真实验证 Obsidian 往返/增量/import/export；E1/E2 验证通用导入、文本/ODS/SRT 转换与 canvas 导出；37 平台 × 5 方向逐项状态见兼容表。手机材料入口沿用 CAP-0010#2，E1/E2/E4 不涵盖该补充入口，须单独核验。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-16 | 导入、导出与互通 | `PAGE_ROUTE_ONLY` | 页级：E4 真实验证 Obsidian 往返/增量/import/export；E1/E2 验证通用导入、文本/ODS/SRT 转换与 canvas 导出；37 平台 × 5 方向逐项状态见兼容表。手机材料入口沿用 CAP-0010#2，E1/E2/E4 不涵盖该补充入口，须单独核验。 |

### P17 全部能力与未来蓝图（2 条）

- 页级 HTTP：GET /api/v1/capabilities；GET /api/v1/capabilities/:capability；PUT /api/v1/capabilities/:capability/enabled；PUT /api/v1/capabilities/template.T3/definition；GET /api/v1/extensions；GET /api/v1/extensions/:extension_id
- 页级 Core 命令：capabilities_list；capability_set_enabled；capability_template_read；capability_template_change
- 页级 e2e/测试：无本轮 e2e；crates/archeaxis-api/tests/contract_capability_registry.rs；crates/archeaxis-api/tests/extensions_api.rs
- 页级边界：页级：能力目录/详情是只读登记投影，不是运行通过证明；本轮 e2e 未调用 capabilities/extensions。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-17 | 全部能力与未来蓝图 | `PAGE_ROUTE_ONLY` | 页级：能力目录/详情是只读登记投影，不是运行通过证明；本轮 e2e 未调用 capabilities/extensions。 |

### P18 能力详情（1 条）

- 页级 HTTP：GET /api/v1/capabilities/:capability；GET /api/v1/extensions/:extension_id；GET /api/v1/extensions
- 页级 Core 命令：capabilities_list；capability_template_read
- 页级 e2e/测试：无本轮 e2e；crates/archeaxis-api/tests/extensions_api.rs；crates/archeaxis-api/tests/contract_capability_registry.rs
- 页级边界：页级：能力详情页对应只读 registry 投影；不是逐条能力执行按钮或验收。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-18 | 能力详情 | `PAGE_ROUTE_ONLY` | 页级：能力详情页对应只读 registry 投影；不是逐条能力执行按钮或验收。 |

### P19 系统与可靠性（25 条）

- 页级 HTTP：GET /api/v1/workspace/backups；POST /api/v1/workspace/backups；POST /api/v2/workspace/restore/preview；GET /api/v1/system/version；POST /api/v1/system/shutdown；GET /api/v1/workspace/operation-failures/read；POST /api/v1/workspace/operation-failures/append；POST /api/v1/workspace/operation-failures/clear；GET/PUT /api/v1/workspace/layout；GET /api/v1/workspace/ui-state
- 页级 Core 命令：workspace_backup；workspace_backups；system_version；operation_failure_log_read；operation_failure_log_append；operation_failure_log_clear；layout_read；layout_write；ui_state_read
- 页级 e2e/测试：E2、E3；crates/archeaxis-api/tests/workspace_backup_publish.rs；crates/archeaxis-api/tests/benchmark_backup_restore.rs；crates/archeaxis-api/tests/maintenance_cli.rs
- 页级边界：页级：E3 验证 live backup、重启后 list、restore preview、maintenance restore 到独立 DB 并读回；未验证发布/安装/升级。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-19 | 系统与可靠性 | `PAGE_ROUTE_ONLY` | 页级：E3 验证 live backup、重启后 list、restore preview、maintenance restore 到独立 DB 并读回；未验证发布/安装/升级。 |

### P20 版本、来源与历史（6 条）

- 页级 HTTP：GET /api/v1/sources；GET /api/v1/sources/:source_id；GET /api/v1/sources/:source_id/original；GET /api/v1/sources/:source_id/jobs；GET /api/v1/evidence/anchors；GET /api/v1/documents/:document_id/versions/:version；GET /api/v1/knowledge-items/:id/v3；GET /api/v1/knowledge-items/:id/qualification；POST /api/v1/knowledge/:id/review/versioned；GET /api/v1/knowledge-items/:id/v3
- 页级 Core 命令：sources_list；source_get；source_original；source_jobs；anchors_list；document_version；knowledge_get；knowledge_qualification；knowledge_review
- 页级 e2e/测试：E1、E2；crates/archeaxis-api/tests/state_identity_restart.rs；crates/archeaxis-api/tests/knowledge_ledger.rs；crates/archeaxis-api/tests/knowledge_v3_projection.rs；crates/archeaxis-api/tests/source_jobs_api.rs
- 页级边界：页级：E1/E2 验证 source/原件/历史版本/知识 v3/版本化评审与 stale 拒绝；知识 ledger 分页、qualification 投影为代码注册/单测。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-20 | 版本、来源与历史 | `PAGE_ROUTE_ONLY` | 页级：E1/E2 验证 source/原件/历史版本/知识 v3/版本化评审与 stale 拒绝；知识 ledger 分页、qualification 投影为代码注册/单测。 |

### P21 画布与视觉表达（29 条）

- 页级 HTTP：POST /api/v1/imports；POST /api/v1/documents；PUT /api/v1/documents/:document_id/draft；GET /api/v1/documents/:document_id/export；GET /api/v1/documents/:document_id/relations；GET /api/v1/workspace/layout；POST /api/v1/courses/openmaic/outlines/generate-interactive；POST /api/v1/courses/openmaic/scenes；POST /api/v1/documents/:document_id/export?format=canvas
- 页级 Core 命令：document_create；document_draft；document_export；document_graph；layout_read；course_openmaic_interactive_outline_generate；course_openmaic_scene_create
- 页级 e2e/测试：E1；crates/archeaxis-api/tests/document_canvas_export.rs；crates/archeaxis-api/tests/collection_state_api.rs；crates/archeaxis-api/tests/expression_state_api.rs
- 页级边界：页级：E1 designer 验证 canvas 源绑定 V1/V2、导出合并编辑并保留未知字段、stale 拒绝；空间/3D/动画未实现。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-21 | 画布与视觉表达 | `PAGE_ROUTE_ONLY` | 页级：E1 designer 验证 canvas 源绑定 V1/V2、导出合并编辑并保留未知字段、stale 拒绝；空间/3D/动画未实现。 |

### P22 受限任务与回执（8 条）

- 页级 HTTP：POST /api/v1/jobs；POST /api/v1/jobs/:job_id/executions；GET /api/v1/jobs/:job_id；GET /api/v1/jobs/:job_id/execution-status；POST /api/v1/jobs/:job_id/executions/:request_id/cancel；GET /api/v1/jobs/:job_id/outputs/:kind；GET /api/v1/jobs/:job_id/quality；GET /api/v1/machine/benchmark-cases；GET /api/v1/machine/benchmark-trials；GET /api/v1/machine/tasks/:task_id
- 页级 Core 命令：job_enqueue；job_execute；job_get；job_execution_status；job_execution_cancel；job_output；job_quality；machine_task_get；benchmark_cases_list；benchmark_trials_list
- 页级 e2e/测试：E1；crates/archeaxis-api/tests/contract_job_outputs.rs；crates/archeaxis-api/tests/contract_conflict_rules.rs；crates/archeaxis-api/tests/job_rejections.rs；crates/archeaxis-api/tests/blind_benchmark_api.rs
- 页级边界：页级：E1 验证 job 入队/执行/状态/输出与冲突；预算、额度、受限 runner、benchmark 写回均未实现或未验证（F17）。

| ID | 职责 | 状态 | 说明 |
| --- | --- | --- | --- |
| UI-22 | 受限任务与回执 | `PAGE_ROUTE_ONLY` | 页级：E1 验证 job 入队/执行/状态/输出与冲突；预算、额度、受限 runner、benchmark 写回均未实现或未验证（F17）。 |

## 7. 兼容方向：37 平台 × 5 方向（185 条）

状态严格取自 `AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json` 的 `direction_results.state`（PARTIAL=104 / NOT_EXECUTED=81）；另 Obsidian 3 个方向有 E4 当前复验（import/export 仍为历史）。`PARTIAL` 记为 `PARTIAL_HISTORICAL`（仅 Obsidian 3 个方向由 E4 当前复验为 `REAL_CORE_FLOW_VERIFIED`；import/export 保持历史），`NOT_EXECUTED` 记为 `NOT_EXECUTED` 且 `actualBackendSurface=NOT_PROVEN`。

| 平台 | 适配器脚本 | HTTP 合同节 | 方向状态（import/export/external/aaos/incremental） |
| --- | --- | --- | --- |
| Markdown Folder (`markdown`) | 无专属脚本 | §31 / §3 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:PARTIAL→PARTIAL_HISTORICAL / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Obsidian (`obsidian`) | scripts/ingest/obsidian_vault.py；scripts/ingest/obsidian_sync.py | §29 / §30 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→REAL_CORE_FLOW_VERIFIED / aaos_external_aaos:PARTIAL→REAL_CORE_FLOW_VERIFIED / incremental_sync:PARTIAL→REAL_CORE_FLOW_VERIFIED |
| Notion (`notion`) | scripts/ingest/notion_exchange.py | §33 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:PARTIAL→PARTIAL_HISTORICAL / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| SiYuan 思源 (`siyuan`) | scripts/ingest/siyuan_exchange.py | §38 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:PARTIAL→PARTIAL_HISTORICAL / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Joplin (`joplin`) | scripts/ingest/joplin_exchange.py | §24 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:PARTIAL→PARTIAL_HISTORICAL / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Logseq (`logseq`) | scripts/ingest/logseq_exchange.py | §35 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:PARTIAL→PARTIAL_HISTORICAL / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Zotero (`zotero`) | scripts/ingest/zotero_exchange.py；scripts/ingest/zotero_public.py | §28 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:PARTIAL→PARTIAL_HISTORICAL / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Anki (`anki`) | scripts/ingest/anki_exchange.py | §27 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:PARTIAL→PARTIAL_HISTORICAL / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| AFFiNE (`affine`) | scripts/ingest/affine_exchange.py | §53 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:PARTIAL→PARTIAL_HISTORICAL / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| AppFlowy (`appflowy`) | scripts/ingest/appflowy_exchange.py | §41 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Outline (`outline`) | scripts/ingest/outline_exchange.py | §48 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Docmost (`docmost`) | scripts/ingest/docmost_exchange.py | §61 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Wiki.js (`wikijs`) | scripts/ingest/wikijs_exchange.py | §52 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| BookStack (`bookstack`) | scripts/ingest/bookstack_exchange.py | §51 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Anytype (`anytype`) | scripts/ingest/anytype_exchange.py | §43 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Trilium (`trilium`) | scripts/ingest/trilium_exchange.py | §40 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Evernote (`evernote`) | scripts/ingest/evernote_exchange.py | §32 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:PARTIAL→PARTIAL_HISTORICAL / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| OneNote (`onenote`) | scripts/ingest/onenote_exchange.py | §42 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| 语雀 (`yuque`) | scripts/ingest/yuque_exchange.py | §64 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| 飞书文档/知识库 (`feishu`) | scripts/ingest/feishu_exchange.py | §62 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Confluence (`confluence`) | scripts/ingest/confluence_exchange.py | §54 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| RAGFlow (`ragflow`) | scripts/ingest/ragflow_exchange.py | §55 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| FastGPT (`fastgpt`) | scripts/ingest/fastgpt_exchange.py | §59 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| MaxKB (`maxkb`) | scripts/ingest/maxkb_exchange.py | §56 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Dify (`dify`) | scripts/ingest/dify_exchange.py | §58 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| WeKnora (`weknora`) | scripts/ingest/weknora_exchange.py | §57 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Git Repository (`git`) | scripts/ingest/git_snapshot.py | §37 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Apple Notes (`apple_notes`) | scripts/ingest/apple_notes_exchange.py | §63 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Bear (`bear`) | scripts/ingest/bear_exchange.py | §45 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Craft (`craft`) | scripts/ingest/craft_exchange.py | §66 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Heptabase (`heptabase`) | scripts/ingest/heptabase_exchange.py | §67 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Tana (`tana`) | scripts/ingest/tana_exchange.py | §47 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Capacities (`capacities`) | scripts/ingest/capacities_exchange.py | §60 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| RemNote (`remnote`) | scripts/ingest/remnote_exchange.py | §46 / §65 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Roam Research (`roam`) | scripts/ingest/roam_exchange.py | §44 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:NOT_EXECUTED→NOT_EXECUTED / aaos_external_aaos:NOT_EXECUTED→NOT_EXECUTED / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| JSON Canvas (`json_canvas`) | services/python-workers/document/worker_canvas.py；shared/json_canvas.py | §3 / §30 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:PARTIAL→PARTIAL_HISTORICAL / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |
| Logseq DB (`logseq_db`) | scripts/ingest/logseq_db_exchange.py | §49 | import:PARTIAL→PARTIAL_HISTORICAL / export:PARTIAL→PARTIAL_HISTORICAL / external_aaos_external:PARTIAL→PARTIAL_HISTORICAL / aaos_external_aaos:PARTIAL→PARTIAL_HISTORICAL / incremental_sync:NOT_EXECUTED→NOT_EXECUTED |

### 7.1 逐平台说明

- **Markdown Folder**：无专属 scripts/ingest/*_exchange.py；由 text.extract（markdown-it-py）+ Core 文档/导出路由承载；历史矩阵 observation 已记录。
- **Obsidian**：无额外说明
- **Notion**：无额外说明
- **SiYuan 思源**：无额外说明
- **Joplin**：无额外说明
- **Logseq**：无额外说明
- **Zotero**：无额外说明
- **Anki**：无额外说明
- **AFFiNE**：无额外说明
- **AppFlowy**：无额外说明
- **Outline**：无额外说明
- **Docmost**：无额外说明
- **Wiki.js**：无额外说明
- **BookStack**：无额外说明
- **Anytype**：无额外说明
- **Trilium**：无额外说明
- **Evernote**：无额外说明
- **OneNote**：无额外说明
- **语雀**：无额外说明
- **飞书文档/知识库**：无额外说明
- **Confluence**：无额外说明
- **RAGFlow**：无额外说明
- **FastGPT**：无额外说明
- **MaxKB**：无额外说明
- **Dify**：无额外说明
- **WeKnora**：无额外说明
- **Git Repository**：无额外说明
- **Apple Notes**：无额外说明
- **Bear**：无额外说明
- **Craft**：无额外说明
- **Heptabase**：无额外说明
- **Tana**：无额外说明
- **Capacities**：无额外说明
- **RemNote**：无额外说明
- **Roam Research**：无额外说明
- **JSON Canvas**：无专属 scripts/ingest/json_canvas_exchange.py；由 canvas.structure worker + Core 文档/导出 + Obsidian Canvas 往返脚本承载；矩阵有 official + Obsidian 1.13.7 Canvas 往返历史证据。
- **Logseq DB**：无额外说明

## 8. 平台特色参考（72 条 Hxx）

平台特色是**平台级参考**，不是 72 个独立可调用能力。除 H06/H08/H09/H13（E4 直接覆盖的 Obsidian 特性：属性、相对路径、双链、增量）为 `REAL_CORE_FLOW_VERIFIED` 外，其余 68 条为 `PARTIAL_HISTORICAL`（平台级历史矩阵 import/export PARTIAL，当前候选未复验）。

| ID | 平台特色 | 落点 | 状态 | 说明 |
| --- | --- | --- | --- | --- |
| H08 | Obsidian · 相对路径 | P16 | `REAL_CORE_FLOW_VERIFIED` | 平台特色参考；矩阵 observation: obsidian_1_13_7_canvas_native_external_roundtrip； |
| H20 | Joplin · 归档 | P16 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: public_joplin_desktop_welcome； |
| H35 | AFFiNE · 快照 | P16 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: affine_official_workspace_snapshot_core_return； |
| H47 | Evernote · 资源 | P16 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H53 | Confluence · 空间 | P16 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H60 | Git Repository · 提交 | P16 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H01 | Markdown Folder · 语法 | P03 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: commonmark_0312_folder_return, commonmark_reference_image_research；无专属 scripts/ingest/*_exchange.py；由 text.extract（markdown-it-py）+ Core 文档/导出路由承载；历史矩阵 observation 已记录。 |
| H02 | Markdown Folder · 方言 | P03 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: commonmark_0312_folder_return, commonmark_reference_image_research；无专属 scripts/ingest/*_exchange.py；由 text.extract（markdown-it-py）+ Core 文档/导出路由承载；历史矩阵 observation 已记录。 |
| H12 | Obsidian · 排版 | P03 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: obsidian_1_13_7_canvas_native_external_roundtrip； |
| H19 | SiYuan 思源 · 另存副本 | P03 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: siyuan_native_document_core_reopen； |
| H44 | Anytype · 段落 | P03 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H46 | Trilium · 列表 | P03 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H49 | OneNote · 节 | P03 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H54 | Confluence · 普通段 | P03 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H61 | Apple Notes · 字符位置 | P03 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: apple_notes_public_native_link_unicode_research； |
| H03 | Obsidian · 行内与属性 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: obsidian_1_13_7_canvas_native_external_roundtrip； |
| H04 | Obsidian · 父子标签 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: obsidian_1_13_7_canvas_native_external_roundtrip； |
| H05 | Obsidian · 标签视图 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: obsidian_1_13_7_canvas_native_external_roundtrip； |
| H06 | Obsidian · 属性 | P02 | `REAL_CORE_FLOW_VERIFIED` | 平台特色参考；矩阵 observation: obsidian_1_13_7_canvas_native_external_roundtrip； |
| H07 | Obsidian · 旧字段 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: obsidian_1_13_7_canvas_native_external_roundtrip； |
| H10 | Obsidian · Bases | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: obsidian_1_13_7_canvas_native_external_roundtrip； |
| H14 | Notion · 页面与资源 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: notion_zip_csv_page_return； |
| H15 | Notion · 视图 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: notion_zip_csv_page_return； |
| H21 | Joplin · 标签 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: public_joplin_desktop_welcome； |
| H22 | Logseq · 层级 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H24 | Logseq · 属性检索 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H36 | AppFlowy · 文件夹 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: appflowy_legacy_folder_core_import； |
| H37 | AppFlowy · 视图改名 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: appflowy_legacy_folder_core_import； |
| H38 | AppFlowy · 视图恢复 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: appflowy_legacy_folder_core_import； |
| H39 | Outline · 目录包 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: outline_official_zip_core_roundtrip； |
| H40 | Docmost · 页面树 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H41 | Wiki.js · 本地化 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H42 | BookStack · 书籍 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H43 | BookStack · 标签值 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H45 | Anytype · 类型关系 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H48 | Evernote · 原标签 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H50 | 语雀 · 公开目录 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H63 | Craft · 公开集合 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: craft_public_books_collection_core_research_cold； |
| H65 | Tana · 超标签 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H66 | Capacities · 对象 | P02 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H09 | Obsidian · 双链 | P04 | `REAL_CORE_FLOW_VERIFIED` | 平台特色参考；矩阵 observation: obsidian_1_13_7_canvas_native_external_roundtrip； |
| H11 | Obsidian · 块嵌入 | P04 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: obsidian_1_13_7_canvas_native_external_roundtrip； |
| H18 | SiYuan 思源 · 只读原生块 | P04 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: siyuan_native_document_core_reopen； |
| H23 | Logseq · 嵌入 | P04 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H25 | Logseq · 跨区复用 | P04 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H68 | Roam Research · 嵌套块 | P04 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H55 | RAGFlow · 工作流图 | P21 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H58 | Dify · 管线 | P21 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H64 | Heptabase · 画布 | P21 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: heptabase_published_board_native_research； |
| H69 | JSON Canvas · 连线 | P21 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: official_json_canvas_1_0_exchange, obsidian_1_13_7_canvas_native_external_roundtrip；无专属 scripts/ingest/json_canvas_exchange.py；由 canvas.structure worker + Core 文档/导出 + Obsidian Canvas 往返脚本承载；矩阵有 official + Obsidian 1.13.7 Canvas 往返历史证据。 |
| H70 | JSON Canvas · 路径 | P21 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: official_json_canvas_1_0_exchange, obsidian_1_13_7_canvas_native_external_roundtrip；无专属 scripts/ingest/json_canvas_exchange.py；由 canvas.structure worker + Core 文档/导出 + Obsidian Canvas 往返脚本承载；矩阵有 official + Obsidian 1.13.7 Canvas 往返历史证据。 |
| H71 | Logseq DB · 数据库图 | P21 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H13 | Obsidian · 增量 | P16 | `REAL_CORE_FLOW_VERIFIED` | 平台特色参考；矩阵 observation: obsidian_1_13_7_canvas_native_external_roundtrip； |
| H16 | Notion · 工作区 | P16 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: notion_zip_csv_page_return； |
| H17 | Notion · 接口 | P16 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: notion_zip_csv_page_return； |
| H51 | 飞书文档/知识库 · 有序块 | P16 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H52 | 飞书文档/知识库 · 修改提案 | P16 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H62 | Bear · 同号冲突 | P16 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H72 | Logseq DB · 跨模式 | P16 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H30 | Anki · 填空 | P11 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: anki_native_guid_update_and_backup_restore； |
| H31 | Anki · 普通卡 | P11 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: anki_native_guid_update_and_backup_restore； |
| H32 | Anki · 文本身份 | P11 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: anki_native_guid_update_and_backup_restore； |
| H33 | Anki · 牌组 | P11 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: anki_native_guid_update_and_backup_restore； |
| H34 | Anki · 集合 | P11 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: anki_native_guid_update_and_backup_restore； |
| H67 | RemNote · 卡片 | P11 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H26 | Zotero · 批注 | P05 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: zotero_csl_ris_citations_and_native_return； |
| H27 | Zotero · 书目 | P05 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: zotero_csl_ris_citations_and_native_return； |
| H28 | Zotero · 对象 | P05 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: zotero_csl_ris_citations_and_native_return； |
| H29 | Zotero · 引用 | P05 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: zotero_csl_ris_citations_and_native_return； |
| H56 | FastGPT · 自定义索引 | P13 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H57 | MaxKB · 同义问法 | P13 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |
| H59 | WeKnora · FAQ | P13 | `PARTIAL_HISTORICAL` | 平台特色参考；矩阵 observation: 无； |

## 9. 调研补充（20）、蓝图交叉项（13）与教学情境（11）

### 9.1 调研补充 NEW-xx

| ID | 条目 | 落点 | 状态 | actualBackendSurface | 说明 |
| --- | --- | --- | --- | --- | --- |
| NEW-16 | 音画对读 | P03 | `NOT_IMPLEMENTED` | NOT_PROVEN | 音画对读/同步对齐无后端实现；无音视频对齐表/路由。 |
| NEW-02 | 合并重复项 | P02 | `NOT_IMPLEMENTED` | NOT_PROVEN | 合并重复项无后端合并路由/损失报告实现；导入只按字节/源身份去重，不等于合并重复知识。 |
| NEW-01 | 我的视图 | P02 | `NOT_IMPLEMENTED` | NOT_PROVEN | “我的视图”无独立保存/查询视图的后端实体或路由（collection 的 view_id 查询不等于已保存视图管理）；仅调研补充。 |
| NEW-03 | 批注重定位 | P03 | `REAL_CORE_FLOW_VERIFIED` | HTTP: POST /api/v1/sources/:source_id/anchors; GET /api/v1/sources/:source_id/anchors/:anchor_id/resolve; GET /api/v1/evidence/anchors \| Core命令: anchor_creat… | 批注重定位：E1/E2 验证锚点创建/解析 CURRENT 与位置校验（E2 格式位置与时间定位）；跨格式非文本重定位未全覆盖。 |
| NEW-17 | 再利用条件 | P16 | `PARTIAL_CORE_FLOW_VERIFIED` | HTTP: POST /api/v1/ai/context-packets; POST /api/v1/machine/answers; POST /api/v1/machine/retests; POST /api/v1/research/public/egress-grants \| Core命令: ai_as… | 再利用条件：E1 实证受控 context grant 生命周期；不是跨全部资产的通用授权条件编目。 |
| NEW-04 | 辅助阅读 | P06 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | HTTP: POST /api/v1/material/questions; POST /api/v1/material/questions/submissions; POST /api/v1/material/context; POST /api/v1/material/questions/cancel; PO… | 辅助阅读有 material question 路由与单测；本轮 e2e 未运行，且不等同完整阅读辅导/跨格式连续恢复。 |
| NEW-18 | 无障碍课件 | P07 | `NOT_IMPLEMENTED` | NOT_PROVEN | 无障碍课件无后端无障碍投影/校验路由；未实现。 |
| NEW-05 | 迁移挑战 | P11 | `NOT_IMPLEMENTED` | NOT_PROVEN | 迁移挑战/迁移演练无独立后端路由；legacy migration 暂停，不由 archive/backup 替代。 |
| NEW-06 | 复习负荷 | P06 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | HTTP: GET /api/v1/learning/items; GET /api/v1/learning/items/:item_key/state; POST /api/v1/learning/reviews; GET /api/v1/learning/events/:item_key \| Core命令: … | 复习负荷：只有既有学习队列/FSRS 调度；无负荷计算/上限产品能力；本轮未做专门负荷断言。 |
| NEW-07 | 文献筛选 | P05 | `NOT_IMPLEMENTED` | NOT_PROVEN | 文献筛选/排序/去重工作流无独立后端面；只有公共研究检索与 mat erialize 路由，不是文献筛选产品能力。 |
| NEW-08 | 更正与撤稿 | P05 | `NOT_IMPLEMENTED` | NOT_PROVEN | 更正与撤稿无后端登记/传播模型；知识 supersede 是本地修订，不等同文献更正/撤稿。 |
| NEW-09 | 复现实验 | P05 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | HTTP: POST /api/v1/research/experiments; POST /api/v1/research/experiments/run; POST /api/v1/research/experiments/read; POST /api/v1/research/experiments/lis… | 复现实验：有可复算的固定 pendulum 切片与单测；本轮 e2e 未调用；不是通用科研实验/仿真平台。 |
| NEW-19 | 时空对比 | P05 | `NOT_IMPLEMENTED` | NOT_PROVEN | 时空对比无后端时空对齐/对比路由；未实现。 |
| NEW-12 | 单次工具许可 | P13 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | HTTP: POST /api/v1/research/public/egress-grants; POST /api/v1/research/public/egress-grants/revoke; POST /api/v1/machine/answers; POST /api/v1/machine/retes… | 单次工具许可：已有一次性 context/egress grant 机制但不是通用工具权限系统；公共研究 grant 未在 e2e 跑；不能称已集成 MCP/工具。 |
| NEW-10 | 检索诊断 | P14 | `NOT_IMPLEMENTED` | NOT_PROVEN | 检索诊断无独立后端分析/投影路由；search 返回命中与计数，不提供诊断。 |
| NEW-11 | 盲评与样本 | P14 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | HTTP: GET /api/v1/machine/benchmark-cases; GET /api/v1/machine/benchmark-cases/:case_id; GET /api/v1/machine/benchmark-trials; GET /api/v1/machine/benchmark-… | 盲评与样本：B04 只读 benchmark 路由存在，人工写回不在生产 surface；本轮未跑。 |
| NEW-20 | 用量与预算 | P22 | `NOT_IMPLEMENTED` | NOT_PROVEN | 用量与预算无后端计费/用量/额度表或路由；model provider registry 不含价格/额度；不得显示预算成功。 |
| NEW-13 | 过期审阅 | GLOBAL-COLLAB | `NOT_IMPLEMENTED` | NOT_PROVEN | 过期审阅/审阅时效无后端实体、TTL 或通知路由；未实现。 |
| NEW-15 | 交接前脱敏 | GLOBAL-COLLAB | `NOT_IMPLEMENTED` | NOT_PROVEN | 交接前脱敏无后端裁剪/脱敏/审阅路由；handoff preview/snapshot 不是脱敏实现。 |
| NEW-14 | 恢复演练 | P19 | `PARTIAL_CORE_FLOW_VERIFIED` | HTTP: GET /api/v1/workspace/backups; POST /api/v1/workspace/backups; POST /api/v2/workspace/restore/preview \| Core命令: workspace_backups, workspace_backup \| 表… | 恢复演练：E3 有一次真实备份/恢复演练等价证据；无演练调度/报告/历史基线；不等同正式灾备能力验收。 |

### 9.2 蓝图交叉项 / 教学情境（仅设计参考，无后端实现）

| ID | 条目 | 落点 | 状态 |
| --- | --- | --- | --- |
| BLUE-9 | 01、02 文档 | P16 | `DESIGN_REFERENCE_ONLY` |
| BLUE-1 | 01、04、10 · TALOS 资料分诊交互参考／Obsidian 互通候选 | P02 | `DESIGN_REFERENCE_ONLY` |
| BLUE-10 | 02、04 识别与研究 | P02 | `DESIGN_REFERENCE_ONLY` |
| BLUE-11 | 03、06 检索与复用 | P02 | `DESIGN_REFERENCE_ONLY` |
| BLUE-3 | 05 · 新课增强提示词 | P09 | `DESIGN_REFERENCE_ONLY` |
| BLUE-2 | 05 · 学习与表达／互动教材 | P07 | `DESIGN_REFERENCE_ONLY` |
| DEMO-2D | 二维动态解释 | P07 | `DESIGN_REFERENCE_ONLY` |
| DEMO-VIDEO | 停题视频 | P07 | `DESIGN_REFERENCE_ONLY` |
| DEMO-WEB | 网页课件 | P07 | `DESIGN_REFERENCE_ONLY` |
| DEMO-LOCAL | 离线包 | P07 | `DESIGN_REFERENCE_ONLY` |
| DEMO-LIVE | LiveBook / 可执行活页 | P07 | `DESIGN_REFERENCE_ONLY` |
| DEMO-ROOM | 在线课堂 | P07 | `DESIGN_REFERENCE_ONLY` |
| DEMO-FLIP | 闪卡与错题 | P11 | `DESIGN_REFERENCE_ONLY` |
| DEMO-SPACE | 间隔复习与空间记忆 | P21 | `DESIGN_REFERENCE_ONLY` |
| DEMO-3D | 三维热点 | P21 | `DESIGN_REFERENCE_ONLY` |
| DEMO-XR | 3D / XR 记忆路线 | P21 | `DESIGN_REFERENCE_ONLY` |
| BLUE-12 | 05、10 学习与互通 | P10 | `DESIGN_REFERENCE_ONLY` |
| DEMO-NOTE | Notebook | P05 | `DESIGN_REFERENCE_ONLY` |
| BLUE-4 | 02、08、11 · 创造模式 V1／实验区 | P13 | `DESIGN_REFERENCE_ONLY` |
| BLUE-5 | 08、11 · 创造模式 V2／代码实验 | P13 | `DESIGN_REFERENCE_ONLY` |
| BLUE-6 | 02、07 · 提示词优化参考 | P13 | `DESIGN_REFERENCE_ONLY` |
| BLUE-7 | 07、11 · 提示词回归参考 | P14 | `DESIGN_REFERENCE_ONLY` |
| BLUE-8 | 08 · 提示词版本参考 | P13 | `DESIGN_REFERENCE_ONLY` |
| BLUE-13 | 15 协作 | GLOBAL-COLLAB | `DESIGN_REFERENCE_ONLY` |

## 10. 未来扩展 F01–F26（主合同入口）

**全部 `FUTURE_PLANNED`，全部 false。** 后端逐项合同见 [AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.md](AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.md) / `.json`；当前没有任何 F 专用端点。

| ID | 能力 | 落点 | 槽（拟） | 类型（拟） | 状态 |
| --- | --- | --- | --- | --- | --- |
| F10 | Kiwix 离线检索、Webrecorder / ReplayWeb.page 网页快照、SearXNG 候选、Wikidata 仅线索 | P02 | library.snapshotReader | Renderer/Adapter（拟） | `FUTURE_PLANNED` |
| F25 | 外部工具的双向/增量/三方语义等价、跨平台公式、时间单位、完整媒体交换包 | P16 | exchange.lossReport | Adapter/Contract（拟） | `FUTURE_PLANNED` |
| F01 | 学术数据库检索与专用连接器/全文资格 | P05 | research.sourceProvider | Provider/Adapter（拟） | `FUTURE_PLANNED` |
| F03 | Zotero / PaperQA2 科研工作流衔接 | P05 | research.citationBridge | Adapter（拟） | `FUTURE_PLANNED` |
| F02 | 专业方法、实验、结果/Rubric 与研发项目版本线 | P05 | research.methodRecord | Worker/Adapter（拟） | `FUTURE_PLANNED` |
| F09 | 参数仿真、单位算法版本、初始条件、结果/实验记录，Manim/浏览器计算/Python/WASM 候选 | P05 | research.simulationAdapter | Worker/Tool（拟） | `FUTURE_PLANNED` |
| F04 | Asta / 科研 Agent / Intern-S2 / 端砚候选 | P05 | research.agentTask | Worker/Tool（拟） | `FUTURE_PLANNED` |
| F05 | AstaBench / OpenScholar 研究线索资格 | P05 | research.benchmarkSuite | Worker/Tool（拟） | `FUTURE_PLANNED` |
| F07 | GraphRAG 多跳、别名消歧、自动实体关系推断 | P05 | graph.relationInspector | Worker/Adapter（拟） | `FUTURE_PLANNED` |
| F08 | 连续增量图索引与大型图布局 | P05 | graph.incrementalIndex | Worker/Tool（拟） | `FUTURE_PLANNED` |
| F06 | 自动文献综述、专业依据核验、真人研究验收 | P05 | research.reviewProtocol | Plugin/Worker（拟） | `FUTURE_PLANNED` |
| F11 | 外部模型/软件归纳经验知识、规则与技能、自动提炼候选及跨会话/客户端范围 | P13 | ai.memoryAdapter | Adapter/Worker（拟） | `FUTURE_PLANNED` |
| F12 | 跨项目范围、冲突/变化/失效线索、授权后真实采用影响 | P13 | ai.scopeConflictInspector | Tool/Adapter（拟） | `FUTURE_PLANNED` |
| F17 | 新增受限 Job 的主体与对象、预算、状态/检查点/回执和受限 runner | P22 | job.receiptView | Worker/Runner（拟） | `FUTURE_PLANNED` |
| F20 | API 专用适配，登记方向、版本、对象、权限、拒绝与读回 | P15 | settings.apiAdapter | API Adapter（拟） | `FUTURE_PLANNED` |
| F21 | CLI 专用适配范围与输入输出/错误/停止回执 | P15 | settings.cliAdapter | CLI Adapter（拟） | `FUTURE_PLANNED` |
| F22 | SDK 专用适配、版本与宿主匹配资格 | P15 | settings.sdkAdapter | SDK Adapter（拟） | `FUTURE_PLANNED` |
| F23 | MCP 实际对象边界、用户授权、外发和失败回执 | P15 | settings.mcpAdapter | MCP Adapter（拟） | `FUTURE_PLANNED` |
| F16 | 跨设备同步、协作、三方冲突、加密密钥恢复与移动适配 | GLOBAL-COLLAB | exchange.syncAdapter | Adapter/Protocol（拟） | `FUTURE_PLANNED` |
| F19 | 外部内容静态受限呈现、外部生产者与审阅守门 | GLOBAL-COLLAB | content.staticRenderer | Renderer（拟） | `FUTURE_PLANNED` |
| F24 | 复杂自动编排走独立外部执行/协作路径 | GLOBAL-COLLAB | exchange.orchestrationHandoff | Adapter/Handoff（拟） | `FUTURE_PLANNED` |
| F13 | 可选参数训练实验、资源及回滚 | P19 | settings.trainingExperiment | Worker/Plugin（拟） | `FUTURE_PLANNED` |
| F14 | 将更多 Provider、FAST/DEEP、8GB 排队、预算/真实额度以及调用资格逐项取证 | P19 | settings.providerBudget | Provider/Adapter（拟） | `FUTURE_PLANNED` |
| F15 | 全局联网/外发/日志策略、数据出境和目的地、受控凭据引用 | P19 | settings.egressPolicy | Core policy/Plugin（拟） | `FUTURE_PLANNED` |
| F18 | Worker / Plugin / Skill / Provider / Tool 的独立身份、版本与接入资格 | P15 | settings.extensionRegistry | Registry/Plugin（拟） | `FUTURE_PLANNED` |
| F26 | 远端服务连通、许可来源下载、校验、安装、维护与升级 | P15 | settings.installLifecycle | Registry/Installer（拟） | `FUTURE_PLANNED` |

## 11. 不能据此做的声明

- 不把页级/族级/平台级证据写成叶能力独立验收：每条有 evidenceScope 与 independentlyAccepted=false。
- 不把 ROUTE_REGISTERED_BACKEND_UNVERIFIED 写成 CALLABLE：当前 535 条没有任何 CALLABLE 状态；无 F 已接入声明。
- E1/E2/E3 使用合成夹具（E3 为本地合成 upstream 评分）；E4 为真实文件+release Core、Obsidian 应用未启动；均非真实模型/真人/安装候选/Owner 验收。
- E4 候选为 88593db（当前分支 HEAD 31defbdf 相对其仅改 5 个 tests/ 文件）；其余 E1–E3 绑定 31defbdf。
- F01–F26 全部 integrated/installed/enabled/authorized=false、ui_action_allowed=false；未来项不是当前集成。
- 兼容方向 185 条状态与 AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json 的 direction_results.state 一一对应（PARTIAL=104, NOT_EXECUTED=81）；仅 Obsidian external_aaos_external/aaos_external_aaos/incremental_sync 3 条另有 E4 当前复验，import/export 保持 PARTIAL_HISTORICAL。

## 12. 未解决 / 需 DOT 或后续开发接入

- F01–F26 全部未接入；见 AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT。
- 104 条兼容方向为历史矩阵 PARTIAL（其中仅 Obsidian 3 条由 E4 当前复验；import/export 等 101 条仅历史，不升格）；81 条 NOT_EXECUTED。
- ROUTE_REGISTERED_BACKEND_UNVERIFIED 条目需按具体 route 的启动形态/能力开关/对象状态做运行取证；本轮未验。
- 真实模型/云 provider 调用、OpenMAIC 真实生成、benchmark 写回、ASR/PDF/OCR/Office/媒体转换、公共研究外发均未在本轮 e2e 覆盖。
- 文档 checks 云执行、跨端同步/协作/密钥恢复、3D/XR、模型预算/额度、安装/升级/卸载均未实现或未验。
- 本文件没有修改共享的 `AAOS-AUTHORITY-ROUTES.json` 或 `PROJECT_CURRENT.md`；建议由 Lead 统一登记本合同与 future 合同，避免与前端交接冲突。
- DOT 只可按本合同状态呈现：`REAL/PARTIAL` 仅指合成/限定范围证据；`ROUTE_REGISTERED_BACKEND_UNVERIFIED` 不得显示为已通过；`NOT_EXECUTED`/`NOT_IMPLEMENTED`/`DESIGN_REFERENCE_ONLY`/`FUTURE_PLANNED` 不得显示为可执行或已接入。

## 附录 A：535 条逐项索引

完整字段（requests/responses/schema/auth/persistence/tests）在 JSON；本表保证 535 条全部可见。

| ID | 能力 | 落点 | source | 状态 | 后端面状态 | 证据范围 |
| --- | --- | --- | --- | --- | --- | --- |
| CAP-0120#7 | 浅色 / 深色 / 专注阅读 | P19 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| UI-01 | 今日工作台 | P01 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| CAP-0010#1 | 原件与指纹存储 | P16 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0010#2 | 捕获与导入 | P16 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0010#8 | 来源谱系 | P20 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0100#14 | AFFiNE / AppFlowy / Outline / Docmost / Wiki.js / BookStack | P16 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0100#16 | Evernote / OneNote / 语雀 / 飞书 / Confluence | P16 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| UI-02 | 知识库 | P02 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| H08 | Obsidian · 相对路径 | P16 | 平台特色 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | PLATFORM_LEVEL |
| H20 | Joplin · 归档 | P16 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H35 | AFFiNE · 快照 | P16 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H47 | Evernote · 资源 | P16 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H53 | Confluence · 空间 | P16 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H60 | Git Repository · 提交 | P16 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0020#1 | TXT / Markdown | P16 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0020#2 | 文本PDF / 扫描PDF | P16 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0020#3 | 图片 / OCR | P16 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0020#4 | DOCX / PPTX / XLSX | P16 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0020#5 | HTML / 网页 | P16 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0020#6 | CSV / TSV | P16 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0020#7 | JSON / JSONL / YAML / TOML / XML | P16 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0020#8 | JSON Canvas | P16 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0020#9 | 音频 / ASR | P16 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0020#10 | 视频 / 字幕 / 抽帧 | P16 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0020#12 | EPUB / EML | P16 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0020#13 | ZIP / TAR清点 | P16 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0020#14 | 旧Office / ODF / MHTML可选引擎 | P16 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0020#15 | 结构转换与锚点 | P16 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0020#16 | 转换损失与失败详情 | P16 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0030#2 | 识别忠实度 | P03 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| BLUE-9 | 01、02 文档 | P16 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| NEW-16 | 音画对读 | P03 | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0010#5 | 不可变版本 | P20 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0010#6 | 原件与解释分开 | P03 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0010#7 | 普通草稿先保存 | P03 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0030#3 | 专业依据 | P03 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0030#6 | 适用时间与范围 | P03 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0100#11 | Markdown / Obsidian / JSON Canvas | P03 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | PLATFORM_LEVEL |
| CAP-0100#15 | Anytype / Trilium | P03 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0100#18 | Apple Notes / Bear / Craft / Heptabase | P03 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H01 | Markdown Folder · 语法 | P03 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H02 | Markdown Folder · 方言 | P03 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H12 | Obsidian · 排版 | P03 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H19 | SiYuan 思源 · 另存副本 | P03 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H44 | Anytype · 段落 | P03 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H46 | Trilium · 列表 | P03 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H49 | OneNote · 节 | P03 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H54 | Confluence · 普通段 | P03 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H61 | Apple Notes · 字符位置 | P03 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| NEW-02 | 合并重复项 | P02 | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0100#12 | Notion / 思源 / Joplin / Logseq | P02 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0100#19 | Tana / Capacities / RemNote / Roam持续发现 | P02 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H03 | Obsidian · 行内与属性 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H04 | Obsidian · 父子标签 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H05 | Obsidian · 标签视图 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H06 | Obsidian · 属性 | P02 | 平台特色 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | PLATFORM_LEVEL |
| H07 | Obsidian · 旧字段 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H10 | Obsidian · Bases | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H14 | Notion · 页面与资源 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H15 | Notion · 视图 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H21 | Joplin · 标签 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H22 | Logseq · 层级 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H24 | Logseq · 属性检索 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H36 | AppFlowy · 文件夹 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H37 | AppFlowy · 视图改名 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H38 | AppFlowy · 视图恢复 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H39 | Outline · 目录包 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H40 | Docmost · 页面树 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H41 | Wiki.js · 本地化 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H42 | BookStack · 书籍 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H43 | BookStack · 标签值 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H45 | Anytype · 类型关系 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H48 | Evernote · 原标签 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H50 | 语雀 · 公开目录 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H63 | Craft · 公开集合 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H65 | Tana · 超标签 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H66 | Capacities · 对象 | P02 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| NEW-01 | 我的视图 | P02 | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0010#3 | 来源身份 | P20 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0020#11 | SRT / VTT | P03 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0110#1 | 独立全文检索 | P02 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0110#2 | 中文检索策略 | P02 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0110#3 | 语义检索模型与内容分段 | P02 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0110#4 | 混合检索与结果重排 | P02 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0110#7 | 别名 / 消歧 / 类型关系 | P02 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0110#11 | 版本依赖影响 | P20 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0120#5 | 快捷键与深链接 | P03 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| F10 | Kiwix 离线检索、Webrecorder / ReplayWeb.page 网页快照、SearXNG 候选、Wikidata 仅线索 | P02 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| BLUE-1 | 01、04、10 · TALOS 资料分诊交互参考／Obsidian 互通候选 | P02 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| BLUE-10 | 02、04 识别与研究 | P02 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| BLUE-11 | 03、06 检索与复用 | P02 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| UI-20 | 版本、来源与历史 | P20 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| NEW-03 | 批注重定位 | P03 | 调研补充 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0010#4 | 稳定对象编号 | P03 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0110#5 | 页面 / 块引用 | P03 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0110#6 | 双链 / 反链 | P04 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | PLATFORM_LEVEL |
| UI-03 | 阅读与编辑 | P03 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| UI-04 | 双链与知识图谱 | P04 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| H09 | Obsidian · 双链 | P04 | 平台特色 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | PLATFORM_LEVEL |
| H11 | Obsidian · 块嵌入 | P04 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H18 | SiYuan 思源 · 只读原生块 | P04 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H23 | Logseq · 嵌入 | P04 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H25 | Logseq · 跨区复用 | P04 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H68 | Roam Research · 嵌套块 | P04 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0100#17 | RAGFlow / FastGPT / MaxKB / Dify / WeKnora / Git研发资料 | P21 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0110#10 | 局部图谱 | P04 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0160#2 | 画布 | P21 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0160#3 | 关系图 / 分步 / 对照 | P21 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0160#7 | 布局与知识真值分开 | P21 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| UI-21 | 画布与视觉表达 | P21 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| H55 | RAGFlow · 工作流图 | P21 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H58 | Dify · 管线 | P21 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H64 | Heptabase · 画布 | P21 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H69 | JSON Canvas · 连线 | P21 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H70 | JSON Canvas · 路径 | P21 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H71 | Logseq DB · 数据库图 | P21 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0100#1 | 功能等价 | P16 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0100#2 | 数据兼容 | P16 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0100#6 | 基准 / 三方差异 / tombstone | P16 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0100#7 | 冲突与恢复 | P16 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | PLATFORM_LEVEL |
| CAP-0100#10 | 无损 / 等价 / 保全 / 有损 / 阻塞 / 未验证 | P16 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0110#8 | 未解决引用 | P04 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | PLATFORM_LEVEL |
| CAP-0140#5 | 三方冲突与撤回 | P20 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| F25 | 外部工具的双向/增量/三方语义等价、跨平台公式、时间单位、完整媒体交换包 | P16 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| UI-16 | 导入、导出与互通 | P16 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| H13 | Obsidian · 增量 | P16 | 平台特色 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | PLATFORM_LEVEL |
| H16 | Notion · 工作区 | P16 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H17 | Notion · 接口 | P16 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H51 | 飞书文档/知识库 · 有序块 | P16 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H52 | 飞书文档/知识库 · 修改提案 | P16 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H62 | Bear · 同号冲突 | P16 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H72 | Logseq DB · 跨模式 | P16 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| NEW-17 | 再利用条件 | P16 | 调研补充 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0040#1 | 诊断 | P06 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0040#2 | 先修与误区 | P06 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0040#3 | 可解释路线 | P06 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0040#4 | 认知负荷 | P06 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0040#11 | 元认知 | P06 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0040#13 | 学习画像 | P06 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0040#14 | 长期巩固 | P06 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0040#15 | 学习画像、训练方案与学习事件 | P06 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0040#16 | 真实学习与模拟分开 | P06 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| UI-06 | 学习路径 | P06 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| NEW-04 | 辅助阅读 | P06 | 调研补充 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0060#1 | 学习内容编排与教学生成 | P07 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0060#2 | 课程目标与先修 | P08 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0060#3 | 固定知识与来源引用 | P07 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0060#5 | 教学需求 | P08 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0060#6 | 表达方案 | P09 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| BLUE-3 | 05 · 新课增强提示词 | P09 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| UI-08 | 教学需求 | P08 | 页面职责 | `PAGE_ROUTE_ONLY` | `CODE_REGISTERED` | PAGE_LEVEL |
| UI-09 | 表达方案审阅 | P09 | 页面职责 | `PAGE_ROUTE_ONLY` | `CODE_REGISTERED` | PAGE_LEVEL |
| CAP-0040#8 | 主动训练 | P11 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0040#10 | Teach-back | P11 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0040#12 | 错误反馈 | P12 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0060#4 | 图文与结构化场景 | P07 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0060#8 | 讲解与对照 | P07 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0060#10 | 进度与依赖 | P07 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0060#13 | 反馈分责与版本修订 | P12 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0070#7 | 学习事件 | P12 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0160#1 | 可视化 | P07 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| UI-07 | 课程与视觉教学 | P07 | 页面职责 | `PAGE_ROUTE_ONLY` | `CODE_REGISTERED` | PAGE_LEVEL |
| UI-11 | 练习与 Teach-back | P11 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| UI-12 | 反馈与修订 | P12 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| CAP-0060#11 | 离线降级 | P07 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0060#14 | 音视频 / PBL / coding 等形态分别验收 | P07 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0070#1 | 动态解释 | P07 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0130#7 | 外部内容静态可信呈现 | P07 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0140#8 | 单人离线优先 | P07 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0160#4 | 教学表达 | P07 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0160#8 | 可信本地呈现 | P07 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0160#9 | 离线文本降级 | P07 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| BLUE-2 | 05 · 学习与表达／互动教材 | P07 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| DEMO-2D | 二维动态解释 | P07 | 教学情境 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| DEMO-VIDEO | 停题视频 | P07 | 教学情境 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| DEMO-WEB | 网页课件 | P07 | 教学情境 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| DEMO-LOCAL | 离线包 | P07 | 教学情境 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| DEMO-LIVE | LiveBook / 可执行活页 | P07 | 教学情境 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| DEMO-ROOM | 在线课堂 | P07 | 教学情境 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| NEW-18 | 无障碍课件 | P07 | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0040#6 | 间隔复习 | P11 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0040#7 | 主动提取 | P11 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0040#9 | 技能实战 | P11 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0060#9 | 练习 / 评分 / rubric | P11 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| DEMO-FLIP | 闪卡与错题 | P11 | 教学情境 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| DEMO-SPACE | 间隔复习与空间记忆 | P21 | 教学情境 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| H30 | Anki · 填空 | P11 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H31 | Anki · 普通卡 | P11 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H32 | Anki · 文本身份 | P11 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H33 | Anki · 牌组 | P11 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H34 | Anki · 集合 | P11 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H67 | RemNote · 卡片 | P11 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| NEW-05 | 迁移挑战 | P11 | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| NEW-06 | 复习负荷 | P06 | 调研补充 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0040#5 | 记忆编码 | P21 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0080#1 | 场景、房间、位置与路线 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0080#2 | 知识宫殿 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0080#3 | 2D / 文本降级 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0080#4 | 2.5D / 3D布局 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0080#5 | 知识编号与位置 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0080#6 | 布局版本 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0080#7 | 资源许可 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0080#8 | 设备输入 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0080#9 | 学习事件与重启保存 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0080#10 | VR / AR / XR | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0080#11 | Three.js / R3F候选 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0080#12 | Godot / OpenXR候选 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0160#5 | 记忆地图 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0160#6 | 空间投影 | P21 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| DEMO-3D | 三维热点 | P21 | 教学情境 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| DEMO-XR | 3D / XR 记忆路线 | P21 | 教学情境 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| CAP-0060#7 | 交付登记与用途采用 | P10 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0060#12 | 保存与迁出 | P10 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0100#8 | 人工课程包交换 | P16 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0100#9 | 五类内容交换方式 | P16 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| BLUE-12 | 05、10 学习与互通 | P10 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| UI-10 | 交付登记与版本 | P10 | 页面职责 | `PAGE_ROUTE_ONLY` | `CODE_REGISTERED` | PAGE_LEVEL |
| CAP-0030#1 | 来源锚点 | P05 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0030#4 | 支持与反证 | P05 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0030#5 | 争议与不确定 | P05 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0030#7 | 来源独立性 | P05 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0030#8 | 用户采用独立判断 | P05 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0070#6 | 结果与实验记录 | P05 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0090#1 | 研究问题与范围 | P05 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0090#3 | 假设与反证 | P05 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| UI-05 | 研究空间 | P05 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| CAP-0090#7 | Crossref / OpenAlex | P05 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0090#8 | Zotero / PaperQA2 | P05 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0100#13 | Zotero / Anki | P05 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| F01 | 学术数据库检索与专用连接器/全文资格 | P05 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| F03 | Zotero / PaperQA2 科研工作流衔接 | P05 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| H26 | Zotero · 批注 | P05 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H27 | Zotero · 书目 | P05 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H28 | Zotero · 对象 | P05 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H29 | Zotero · 引用 | P05 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| NEW-07 | 文献筛选 | P05 | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| NEW-08 | 更正与撤稿 | P05 | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0090#4 | 方法与实验 | P05 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0090#5 | 结果 / Rubric / 未决 | P05 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0090#6 | 版本与研发项目 | P05 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| F02 | 专业方法、实验、结果/Rubric 与研发项目版本线 | P05 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| DEMO-NOTE | Notebook | P05 | 教学情境 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| NEW-09 | 复现实验 | P05 | 调研补充 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0070#2 | 动画产物 | P05 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0070#3 | 参数仿真 | P05 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0070#4 | 单位与算法版本 | P05 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0070#5 | 初始条件 | P05 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0070#8 | Manim / 浏览器计算 / Python / WASM候选 | P05 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| F09 | 参数仿真、单位算法版本、初始条件、结果/实验记录，Manim/浏览器计算/Python/WASM 候选 | P05 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| NEW-19 | 时空对比 | P05 | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0090#9 | Asta / 科研Agent / Intern-S2 / 端砚 | P05 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0090#10 | AstaBench / OpenScholar研究线索 | P05 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0110#9 | 区分人工、导入与AI推断的关系来源 | P05 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0110#12 | 多跳GraphRAG研究 | P05 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| F04 | Asta / 科研 Agent / Intern-S2 / 端砚候选 | P05 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| F05 | AstaBench / OpenScholar 研究线索资格 | P05 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| F07 | GraphRAG 多跳、别名消歧、自动实体关系推断 | P05 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| F08 | 连续增量图索引与大型图布局 | P05 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| CAP-0090#2 | 文献原文与摘要 | P05 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0140#1 | 导出与可迁出 | P05 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| F06 | 自动文献综述、专业依据核验、真人研究验收 | P05 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| CAP-0050#1 | 项目记忆 | P13 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0050#2 | 知识包 | P13 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0050#3 | 跨会话 / 客户端上下文 | P13 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0050#4 | 规则与技能 | P13 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0050#5 | 观察与经验候选 | P13 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0050#11 | 冲突与退化 | P13 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| F11 | 外部模型/软件归纳经验知识、规则与技能、自动提炼候选及跨会话/客户端范围 | P13 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| F12 | 跨项目范围、冲突/变化/失效线索、授权后真实采用影响 | P13 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| UI-13 | AI 知识与项目记忆 | P13 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| H56 | FastGPT · 自定义索引 | P13 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H57 | MaxKB · 同义问法 | P13 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| H59 | WeKnora · FAQ | P13 | 平台特色 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0050#6 | 来源与用途权限 | P13 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0050#9 | 有范围复用 | P13 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0050#10 | 使用记录 | P13 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0050#12 | 修订与撤回 | P13 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0150#5 | 用途范围权限 | P13 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| NEW-12 | 单次工具许可 | P13 | 调研补充 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0050#7 | 独立评测 | P14 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0050#8 | 纠正与复测 | P14 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| UI-14 | 纠正、评测与复测 | P14 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| NEW-10 | 检索诊断 | P14 | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| NEW-11 | 盲评与样本 | P14 | 调研补充 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0130#1 | 有限知识处理任务 | P22 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0130#2 | 主体与对象范围 | P22 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0130#3 | 步骤 / 预算 | P22 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0130#4 | 取消、恢复点与运行记录 | P22 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0130#5 | 受限任务执行 | P22 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| F17 | 新增受限 Job 的主体与对象、预算、状态/检查点/回执和受限 runner | P22 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| UI-22 | 受限任务与回执 | P22 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| NEW-20 | 用量与预算 | P22 | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0070#9 | 各形态独立安全验收 | P14 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| BLUE-4 | 02、08、11 · 创造模式 V1／实验区 | P13 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| BLUE-5 | 08、11 · 创造模式 V2／代码实验 | P13 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| BLUE-6 | 02、07 · 提示词优化参考 | P13 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| BLUE-7 | 07、11 · 提示词回归参考 | P14 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| BLUE-8 | 08 · 提示词版本参考 | P13 | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| CAP-0130#8 | API / CLI / SDK / MCP | P15 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| F20 | API 专用适配，登记方向、版本、对象、权限、拒绝与读回 | P15 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| F21 | CLI 专用适配范围与输入输出/错误/停止回执 | P15 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| F22 | SDK 专用适配、版本与宿主匹配资格 | P15 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| F23 | MCP 实际对象边界、用户授权、外发和失败回执 | P15 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| CAP-0120#8 | 移动捕获 / 阅读 / 搜索 / 复习 | GLOBAL-COLLAB | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0140#4 | 文件同步 / 对象同步 | GLOBAL-COLLAB | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| F16 | 跨设备同步、协作、三方冲突、加密密钥恢复与移动适配 | GLOBAL-COLLAB | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| BLUE-13 | 15 协作 | GLOBAL-COLLAB | 蓝图交叉项 | `DESIGN_REFERENCE_ONLY` | `NOT_PROVEN` | DESIGN_REFERENCE |
| CAP-0120#9 | 可选协作与平台适配 | GLOBAL-COLLAB | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0140#9 | Yjs不替代权限与认可 | GLOBAL-COLLAB | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| NEW-13 | 过期审阅 | GLOBAL-COLLAB | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0130#9 | 外部生产者与human guard | GLOBAL-COLLAB | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0130#10 | 复杂编排交由外部工具处理 | GLOBAL-COLLAB | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| F19 | 外部内容静态受限呈现、外部生产者与审阅守门 | GLOBAL-COLLAB | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| F24 | 复杂自动编排走独立外部执行/协作路径 | GLOBAL-COLLAB | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| NEW-15 | 交接前脱敏 | GLOBAL-COLLAB | 调研补充 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0020#17 | 冷启动与安装态 | P19 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0120#1 | 正式桌面应用 | P19 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0120#2 | 统一产品界面 | P19 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0120#3 | 桌面接入适配 | P19 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0120#4 | Windows显示缩放 | P19 | 原始能力 | `FAMILY_DECLARATION_ONLY` | `NOT_PROVEN` | NONE |
| CAP-0050#13 | 可选参数训练实验 | P19 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0150#1 | 模型与服务提供方 | P19 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0150#2 | FAST / DEEP逻辑档位 | P19 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0150#3 | 本地8GB按需排队 | P19 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0150#4 | 预算 / 额度未知态 | P19 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0150#8 | 调用资格 | P19 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0150#9 | 无额度照常保存 | P19 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0150#10 | 参数训练实验资源与回滚 | P19 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| F13 | 可选参数训练实验、资源及回滚 | P19 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| F14 | 将更多 Provider、FAST/DEEP、8GB 排队、预算/真实额度以及调用资格逐项取证 | P19 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| CAP-0150#6 | 数据出境 / 目的地 | P19 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0150#7 | 安全凭据引用 | P19 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| F15 | 全局联网/外发/日志策略、数据出境和目的地、受控凭据引用 | P19 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| CAP-0100#3 | 双向往返 | P16 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| CAP-0100#4 | 持续增量互通 | P16 | 原始能力 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | PLATFORM_LEVEL |
| CAP-0100#5 | 平台×版本×功能×方向×样本 | P16 | 原始能力 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | PLATFORM_LEVEL |
| markdown/import | Markdown Folder · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| markdown/export | Markdown Folder · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| markdown/external_aaos_external | Markdown Folder · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| markdown/aaos_external_aaos | Markdown Folder · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| markdown/incremental_sync | Markdown Folder · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| obsidian/import | Obsidian · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| obsidian/export | Obsidian · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| obsidian/external_aaos_external | Obsidian · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | DIRECTION_LEVEL |
| obsidian/aaos_external_aaos | Obsidian · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | DIRECTION_LEVEL |
| obsidian/incremental_sync | Obsidian · 只同步变化的部分 | P16 | 兼容方向 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | DIRECTION_LEVEL |
| notion/import | Notion · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| notion/export | Notion · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| notion/external_aaos_external | Notion · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| notion/aaos_external_aaos | Notion · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| notion/incremental_sync | Notion · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| siyuan/import | SiYuan 思源 · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| siyuan/export | SiYuan 思源 · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| siyuan/external_aaos_external | SiYuan 思源 · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| siyuan/aaos_external_aaos | SiYuan 思源 · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| siyuan/incremental_sync | SiYuan 思源 · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| joplin/import | Joplin · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| joplin/export | Joplin · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| joplin/external_aaos_external | Joplin · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| joplin/aaos_external_aaos | Joplin · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| joplin/incremental_sync | Joplin · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| logseq/import | Logseq · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| logseq/export | Logseq · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| logseq/external_aaos_external | Logseq · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| logseq/aaos_external_aaos | Logseq · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| logseq/incremental_sync | Logseq · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| zotero/import | Zotero · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| zotero/export | Zotero · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| zotero/external_aaos_external | Zotero · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| zotero/aaos_external_aaos | Zotero · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| zotero/incremental_sync | Zotero · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| anki/import | Anki · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| anki/export | Anki · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| anki/external_aaos_external | Anki · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| anki/aaos_external_aaos | Anki · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| anki/incremental_sync | Anki · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| affine/import | AFFiNE · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| affine/export | AFFiNE · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| affine/external_aaos_external | AFFiNE · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| affine/aaos_external_aaos | AFFiNE · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| affine/incremental_sync | AFFiNE · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| appflowy/import | AppFlowy · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| appflowy/export | AppFlowy · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| appflowy/external_aaos_external | AppFlowy · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| appflowy/aaos_external_aaos | AppFlowy · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| appflowy/incremental_sync | AppFlowy · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| outline/import | Outline · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| outline/export | Outline · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| outline/external_aaos_external | Outline · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| outline/aaos_external_aaos | Outline · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| outline/incremental_sync | Outline · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| docmost/import | Docmost · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| docmost/export | Docmost · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| docmost/external_aaos_external | Docmost · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| docmost/aaos_external_aaos | Docmost · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| docmost/incremental_sync | Docmost · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| wikijs/import | Wiki.js · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| wikijs/export | Wiki.js · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| wikijs/external_aaos_external | Wiki.js · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| wikijs/aaos_external_aaos | Wiki.js · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| wikijs/incremental_sync | Wiki.js · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| bookstack/import | BookStack · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| bookstack/export | BookStack · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| bookstack/external_aaos_external | BookStack · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| bookstack/aaos_external_aaos | BookStack · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| bookstack/incremental_sync | BookStack · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| anytype/import | Anytype · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| anytype/export | Anytype · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| anytype/external_aaos_external | Anytype · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| anytype/aaos_external_aaos | Anytype · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| anytype/incremental_sync | Anytype · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| trilium/import | Trilium · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| trilium/export | Trilium · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| trilium/external_aaos_external | Trilium · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| trilium/aaos_external_aaos | Trilium · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| trilium/incremental_sync | Trilium · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| evernote/import | Evernote · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| evernote/export | Evernote · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| evernote/external_aaos_external | Evernote · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| evernote/aaos_external_aaos | Evernote · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| evernote/incremental_sync | Evernote · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| onenote/import | OneNote · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| onenote/export | OneNote · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| onenote/external_aaos_external | OneNote · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| onenote/aaos_external_aaos | OneNote · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| onenote/incremental_sync | OneNote · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| yuque/import | 语雀 · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| yuque/export | 语雀 · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| yuque/external_aaos_external | 语雀 · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| yuque/aaos_external_aaos | 语雀 · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| yuque/incremental_sync | 语雀 · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| feishu/import | 飞书文档/知识库 · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| feishu/export | 飞书文档/知识库 · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| feishu/external_aaos_external | 飞书文档/知识库 · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| feishu/aaos_external_aaos | 飞书文档/知识库 · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| feishu/incremental_sync | 飞书文档/知识库 · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| confluence/import | Confluence · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| confluence/export | Confluence · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| confluence/external_aaos_external | Confluence · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| confluence/aaos_external_aaos | Confluence · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| confluence/incremental_sync | Confluence · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| ragflow/import | RAGFlow · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| ragflow/export | RAGFlow · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| ragflow/external_aaos_external | RAGFlow · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| ragflow/aaos_external_aaos | RAGFlow · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| ragflow/incremental_sync | RAGFlow · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| fastgpt/import | FastGPT · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| fastgpt/export | FastGPT · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| fastgpt/external_aaos_external | FastGPT · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| fastgpt/aaos_external_aaos | FastGPT · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| fastgpt/incremental_sync | FastGPT · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| maxkb/import | MaxKB · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| maxkb/export | MaxKB · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| maxkb/external_aaos_external | MaxKB · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| maxkb/aaos_external_aaos | MaxKB · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| maxkb/incremental_sync | MaxKB · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| dify/import | Dify · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| dify/export | Dify · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| dify/external_aaos_external | Dify · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| dify/aaos_external_aaos | Dify · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| dify/incremental_sync | Dify · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| weknora/import | WeKnora · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| weknora/export | WeKnora · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| weknora/external_aaos_external | WeKnora · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| weknora/aaos_external_aaos | WeKnora · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| weknora/incremental_sync | WeKnora · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| git/import | Git Repository · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| git/export | Git Repository · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| git/external_aaos_external | Git Repository · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| git/aaos_external_aaos | Git Repository · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| git/incremental_sync | Git Repository · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| apple_notes/import | Apple Notes · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| apple_notes/export | Apple Notes · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| apple_notes/external_aaos_external | Apple Notes · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| apple_notes/aaos_external_aaos | Apple Notes · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| apple_notes/incremental_sync | Apple Notes · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| bear/import | Bear · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| bear/export | Bear · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| bear/external_aaos_external | Bear · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| bear/aaos_external_aaos | Bear · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| bear/incremental_sync | Bear · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| craft/import | Craft · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| craft/export | Craft · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| craft/external_aaos_external | Craft · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| craft/aaos_external_aaos | Craft · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| craft/incremental_sync | Craft · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| heptabase/import | Heptabase · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| heptabase/export | Heptabase · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| heptabase/external_aaos_external | Heptabase · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| heptabase/aaos_external_aaos | Heptabase · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| heptabase/incremental_sync | Heptabase · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| tana/import | Tana · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| tana/export | Tana · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| tana/external_aaos_external | Tana · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| tana/aaos_external_aaos | Tana · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| tana/incremental_sync | Tana · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| capacities/import | Capacities · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| capacities/export | Capacities · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| capacities/external_aaos_external | Capacities · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| capacities/aaos_external_aaos | Capacities · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| capacities/incremental_sync | Capacities · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| remnote/import | RemNote · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| remnote/export | RemNote · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| remnote/external_aaos_external | RemNote · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| remnote/aaos_external_aaos | RemNote · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| remnote/incremental_sync | RemNote · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| roam/import | Roam Research · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| roam/export | Roam Research · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| roam/external_aaos_external | Roam Research · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| roam/aaos_external_aaos | Roam Research · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| roam/incremental_sync | Roam Research · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| json_canvas/import | JSON Canvas · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| json_canvas/export | JSON Canvas · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| json_canvas/external_aaos_external | JSON Canvas · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| json_canvas/aaos_external_aaos | JSON Canvas · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| json_canvas/incremental_sync | JSON Canvas · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| logseq_db/import | Logseq DB · 导入 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| logseq_db/export | Logseq DB · 导出 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| logseq_db/external_aaos_external | Logseq DB · 带进星环修改，再送回原软件 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| logseq_db/aaos_external_aaos | Logseq DB · 带到其他软件修改，再送回星环 | P16 | 兼容方向 | `PARTIAL_HISTORICAL` | `HISTORICAL_EVIDENCE_ONLY` | DIRECTION_LEVEL |
| logseq_db/incremental_sync | Logseq DB · 只同步变化的部分 | P16 | 兼容方向 | `NOT_EXECUTED` | `NOT_PROVEN` | NONE |
| CAP-0130#6 | 执行引擎、插件、技能、服务与工具的身份 | P15 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| CAP-0140#7 | 发布与安装态 | P15 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| F18 | Worker / Plugin / Skill / Provider / Tool 的独立身份、版本与接入资格 | P15 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| F26 | 远端服务连通、许可来源下载、校验、安装、维护与升级 | P15 | 未来扩展 | `FUTURE_PLANNED` | `NOT_PROVEN` | PLANNED |
| UI-15 | 资源与扩展 | P15 | 页面职责 | `PAGE_ROUTE_ONLY` | `CODE_REGISTERED` | PAGE_LEVEL |
| CAP-0140#2 | 一致备份 | P19 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0140#3 | 独立副本恢复 | P19 | 原始能力 | `REAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | LEAF |
| CAP-0140#6 | 迁移 | P19 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| CAP-0140#10 | 加密密钥恢复 | P19 | 原始能力 | `NOT_IMPLEMENTED` | `NOT_PROVEN` | NONE |
| UI-19 | 系统与可靠性 | P19 | 页面职责 | `PAGE_ROUTE_ONLY` | `CURRENT_E2E_VERIFIED` | PAGE_LEVEL |
| NEW-14 | 恢复演练 | P19 | 调研补充 | `PARTIAL_CORE_FLOW_VERIFIED` | `CURRENT_E2E_VERIFIED` | FAMILY_AGGREGATE |
| CAP-0120#6 | 普通用户能力发现 | P17 | 原始能力 | `ROUTE_REGISTERED_BACKEND_UNVERIFIED` | `CODE_REGISTERED` | FAMILY_AGGREGATE |
| UI-17 | 全部能力与未来蓝图 | P17 | 页面职责 | `PAGE_ROUTE_ONLY` | `CODE_REGISTERED` | PAGE_LEVEL |
| UI-18 | 能力详情 | P18 | 页面职责 | `PAGE_ROUTE_ONLY` | `CODE_REGISTERED` | PAGE_LEVEL |

