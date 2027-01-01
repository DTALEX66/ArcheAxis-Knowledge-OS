# AAOS DSH 非界面验收公开索引（2026-12-25；2026-12-26 R4 最终、R4.1 最终）

> 用途：本页是公开、脱敏的验收索引，替代公开文档中原本指向本地私有证据目录的链接。原日志、原始 `execution.json`、私有交接页与逐项报告保留在本地 ignored 证据根，**不进入公开提交、可合流分支或发布包**；本页只保留仓库内公开文件路径、可复核的 run-id、真实测试计数与边界说明。
>
> 阅读原则：`LOCAL_PASS` / `passed` 只表示指定提交、指定命令和指定证据层级，**不等于**真实模型、真机、原生 Tauri 宿主、云端 CI、安装态或 Owner 验收。未做、未验与阻断项必须随读数一起读；不得把 `PARTIAL` 写成 `PASS`。
>
> 脱敏边界：本页不含本机绝对路径、凭据、原始日志或用户资料；所有链接只指向仓库内公开文件。原始 run 回执位于本地 ignored 证据根（不随公开包发布），复核时按 run-id 与提交身份对照本页计数；需要重跑时用 `scripts/runtime/dev.py` 生成新 run-id，不沿用旧回执。

<a id="overview"></a>
## 1. 候选身份与证据边界

- **合并基线**：R3 合并基线为当时 `origin/integration/aaos-current` `9b8fef0b`（2026-12-25 合入）；R4 已增量合并 DOT 最新前端 `19647549`（本地 `origin/integration/aaos-current` 跟踪引用现为 `19647549`）；R4 已完成并见 §8。`SUP-045` 双线实施与 `SUP-044` UI 权威仍以既有决定/活动指针为准，本页不改写任何权威（未改 `SUP-044`/`SUP-045` 文件）。
- **开发/证据聚合线**：`work/aaos-dsh-backend-20261225`，R3 实现提交 `a831d861`（tree `2fd66c25`，合并 `9b8fef0b` 后；其后仅回执/文档提交），R3 冻结 HEAD `9c677ebd`；R4 已增量合并 DOT `19647549`；R4 代码提交 **`da285d1a`**（tree `dfca5bb5`；其后仅回执/文档提交），见 §8。该分支保留本地私有证据，**不能原样作为公开/合并包推送**。
- **可合流 clean 候选线**：`work/aaos-dsh-backend-20261225-merge`，R3 代码 `b1db29fb`（tree `7b059b17`；基于 `9b8fef0b`，先重放 R2 112 路径再叠加 R3 25 新路径，共 137 个非证据路径），R3 文档同步后冻结 HEAD `df6754f2`（tree `8a8707a5`）；R4 在 `692be2cd` 基础上完成，clean 代码 **`45b346aa`**（tree `a3d70bc1`；相对 `692be2cd` 33 个非证据路径；0 个 `workspace/intake`），见 §8。该线只含非证据路径（`crates/`、`mobile/`、`packages/`、`scripts/`、`docs/`、`src-tauri/`、`tests/` 等），**不含任何 `workspace/intake` 私有证据**；是待 Owner/集成方授权的本地 clean 候选，**未 push、未合并 main、未发布**。`2842f53f` 仍是其祖先。
- **第二轮绑定提交**：`34bbe6e6`（tree `ff9d647f`），clean merge `2842f53f`。本页 §3 的 `dsh-r2-final-*` 读数是在该提交的干净树上取得（`source_consistent=true`、`LOCAL_PASS`、工作树空差异）。合并 `9b8fef0b` 后，R3 定向复跑在实现提交 `a831d861` 上取得 `dsh-r3-final-*`（见 §6.1），R3 已提交并封存（见 §6.2）；**未重跑全部旧 B00–B14 切片，旧回执仍绑原提交，不移签**。
- **第一轮绑定提交**：`31f0480b`（tree `033fa71b`），clean merge `b06b49a4`。B02/B03 未在 R2/R3 重跑，其有效读数仍来自该第一轮提交（见 §3.2），不冒充第二轮新读数。
- **R4 最终（已完成；见 §8）**：dev 代码 `da285d1a`、clean 代码 `45b346aa`（R3 冻结 `9c677ebd`/`df6754f2` 与 R3 原封存证据未改）；R4 未重跑无关旧 B02–B13，旧回执仍绑原提交。
- **R4.1 最终（2026-12-26；已完成、已提交、已定向复跑）**：R4 完成并封存后，合并 cloud 的 `3064e70c`，得到 dev 基线 `5e671eef` / clean 基线 `77365362`。R4.1 代码提交 dev **`c94f4436`**（tree `88a96f7a`）/ clean **`438b3f1f`**（tree `11f112e5`；相对 `77365362` 33 个非证据路径）；修复 P05 控制符/Unicode/UTF-8 边界与 refusal 契约、P19 只读零写入、embedding 完整身份、Cherry NOTICE、`oss-reuse-crosswalk` provenance，并更新本索引/DOT 交接；见 §9 与 [R4.1 P05/P19 公开交接](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/5d9c5d88d2575825c46e3faafa262355d3621783/docs/current/AAOS-DSH-R41-P05-P19-HANDOFF.md)。
- **证据层级**：本页读数为本地隔离、合成样本或源级/合同级证据（A0/A1/A2），不是真实模型/真人盲评/真实设备/真实专业软件/原生宿主/云端 CI/Owner 验收（A3 及以上未取得）。

<a id="status-matrix"></a>
## 2. B00–B14 实际状态总览

状态标签沿用第二轮任务矩阵，**不是**验收通过的同义词：`IMPLEMENTED_VERIFIED` 仅指该切片在所述证据层级实现并实测；`*_PARTIAL` / `PARTIAL_*` 表示只完成列出的切片，未完成项见各节。

| 任务 | 第二轮实际状态（R2） | 第三轮最终状态（R3，已提交并封存） | 主要未完成/阻断（摘要） |
| --- | --- | --- | --- |
| [B00](#b00) | `DONE_BASELINE` | R3 定向复跑通过（非全量）；已提交并封存；见 §6.1/§6.2 | 仅基线与交付线已核，非项目完成 |
| [B01](#b01) | `IMPLEMENTED_VERIFIED` | 外发授权消费端桥接已落地并实测（Core 12、Tauri 169/1 ignored）；已提交并封存；见 §6.1 | 其它外发/模型 lane 无 per-query grant；云计费未实现；旧前端待适配；真实 Tauri 窗口未验 |
| [B02](#b02) | `EVIDENCE_VERIFIED_PARTIAL` | R3 未重跑；旧回执仍绑 R2（见 §6.1） | 安装态四路径未重跑；无真实模型；部分切片仅 A2 |
| [B03](#b03) | `EVIDENCE_VERIFIED_PARTIAL` | R3 未重跑；旧回执仍绑 R2（见 §6.1） | 7/30 日真人延迟、真实模型未执行 |
| [B04](#b04) | `IMPLEMENTED_VERIFIED_PARTIAL` | R3 部分复跑：`contract_machine_retest` 9、`blind_benchmark_api` 1；domain/backup 等未重跑，旧回执仍绑 R2（见 §6.1） | 真实模型 `NOT_INVOKED`、真人盲评 `NOT_EXECUTED`、无结果写入路由、未进 JSONL archive |
| [B05](#b05) | `IMPLEMENTED_VERIFIED_PARTIAL` | R3 未重跑；旧回执仍绑 R2（见 §6.1） | 仅 Obsidian 文件格式纵切；Anki 及其余平台未做；未启动真实 Obsidian |
| [B06](#b06) | `IMPLEMENTED_VERIFIED_PARTIAL` | 模型 provider registry+resolver 已落地并计入（执行接线 `NOT_WIRED`）；F09 旧切片未重跑（见 §6.1） | 仅 F09 单摆合成例；F01–F08/F10 未做；无真实外证/数据 |
| [B07](#b07) | `IMPLEMENTED_VERIFIED_PARTIAL` | R3 未重跑；旧回执仍绑 R2（见 §6.1） | 手机视觉 0/6（`MOBILE_VISUALS_PENDING`）；真机/系统分享/整页/单文件未验 |
| [B08](#b08) | `IMPLEMENTED_VERIFIED_PARTIAL` | R3 未重跑；旧回执仍绑 R2（见 §6.1） | 只读 manifest；无安装/升级/卸载/回滚运行时；安装态布局未跑 |
| [B09](#b09) | `IMPLEMENTED_VERIFIED_PARTIAL` | R3 未重跑；旧回执仍绑 R2（见 §6.1） | MCP SDK 未装、stdio 未验；无真实宿主/CLI/SDK/Provider 预算与云计费 |
| [B10](#b10) | `FIXED_VERIFIED` | R3 契约/文档门禁复跑 PASS；已提交并封存；见 §6.1 | `check_authority_sha_consistency.py` 分支级 FAIL 非本任务引入；Radix 10 包未装；Motion 无受跟踪 MIT 通知 |
| [B11](#b11) | `BUILT_CORE_PARTIAL` | R3 重建 release Core（exe `de0aec94…`）+ 真实 Core 26/26 steps + Tauri bin 169/1 ignored；旧 R2 exe/生命周期回执仍绑 R2；原生宿主未建；见 §6.1 | 原生 Tauri 宿主未建；前端缺 `@radix-ui/react-select`；Tauri 离线缺 `serde_json=1.0.157`；无新宿主/便携/安装版 |
| [B12](#b12) | `PARTIAL_EVIDENCE` | R3 未重跑；旧回执仍绑 R2（见 §6.1） | 132 记录含重复、非 132 依赖；未逐篇重核官方性/许可 |
| [B13](#b13) | `PARTIAL_BACKEND_REAL` | R3 未重跑；旧回执仍绑 R2（见 §6.1） | 合成夹具后端旅程；科学家复算仅驱动侧；无真实模型/真人/真机/DOT 同候选联动 |
| [B14](#b14) | `LOCAL_DELIVERY` | R3 公开索引/链接修复+定向验证已提交并封存；R4 索引校对完成、R4 定向验证已复跑；见 §6.1/§6.2/§8 | 未 push/未合并 main/未发布；无 Owner 验收与云端 CI |

> 说明：R3 列均为 R3 最终态（dev `9c677ebd` / clean `df6754f2`，代码 `a831d861`/`b1db29fb`）；R4 最终（dev `da285d1a` / clean 代码 `45b346aa`）见 §8。R4 主要改动：embedding 实际索引身份/回退/409、P19 只读 Tauri 命令与四态、Cherry 8+1 NOTICE、P05 完整合同；仍无真实模型/执行接线/原生宿主，不改变 B02–B13 旧切片状态。R4.1 最终（见 §9）已完成 P05 schema 控制符/Unicode/refusal、P19 只读零写入与 embedding 完整身份、Cherry NOTICE 措辞、crosswalk provenance；随后 `f9b53c69` 已把 P05 单次授权/撤回与 P19 只读目录/计划接入正式前端，前端 P01 与最终同版验收见[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)。

<a id="verification"></a>
## 3. 真实测试计数与 run-id

> run-id 只用于在本地 ignored 证据根核对原始回执；不是公开产物。不同 run/文件有重叠，**不能相加当作独立用例总数**。全部为 A1/A2 合成或源级证据。

### 3.1 第二轮最终 run（绑定 `34bbe6e6`，clean `2842f53f`）

| run-id | 范围 | 真实读数 | exit |
| --- | --- | --- | ---: |
| `dsh-r2-final-01-api` | 13 个 API 目标：`capability_withdrawal_jobs` 3、`public_research_egress` 9、`capability_fail_closed` 9、`public_research_api` 6、`research_state_api` 2、`runtime_jobs` 12、`contract_machine_retest` 9、`contract_machine_answer` 22、`benchmark_backup_restore` 1、`blind_benchmark_api` 1、`contract_vault_members_workerless` 2、`reproducible_experiment_api` 2、`extensions_api` 3 | **81 passed / 0 failed / 0 ignored** | 0 |
| `dsh-r2-final-02-app` | `capability_commit_fence` 5、`capability_claim_errors` 1、`attempts` 5、`executor` 9、`job_atomicity` 16、`media_artifact_custody` 4、`public_research_health` 4、`route_capabilities` 9 | **53 passed / 0 failed** | 0 |
| `dsh-r2-final-03-domain` | `blind_benchmark` 7、`public_research_runs` 15、`reproducible_experiment` 10 | **32 passed / 0 failed** | 0 |
| `dsh-r2-final-04-pytest` | benchmark/extension/reproducible schema 与 examples/bulk matrix；route inventory / number consistency / verification map；oss-reuse manifest；supply ledger；resource catalog；documentation authority；truth supersession；authority sha consistency 单测；project storage；runtime growth；linked stage；local ci profiles；tauri portable；MCP surface/typed/probe | **363 passed / 0 failed / 0 skipped**（5 warnings；70.66s） | 0 |
| `dsh-r2-final-05-build` | 规范命令构建 release Core（`--qualify-core-build`） | `LOCAL_PASS`；绑定 exe sha256 `9e3b567e345e7b9cc21663db37e10b8751a33ace220ea66422a883653b35a081`，27,982,336 B | 0 |
| `dsh-r2-final-06-lifecycle` | 真实 release Core 进程：冷启→`/system/version` 200→错 session 409→machine token 403→`/system/shutdown` 202→退出 0→重启读回一致→二次退出 0 | `PASS_SYNTHETIC_LIFECYCLE`；`artifact_matches_executed_binary=true` | 0 |
| `dsh-r2-final-07-sevenrole` | 真实 release Core+HTTP+合成夹具七角色后端旅程 | `PASS_BACKEND_SYNTHETIC_WITH_GAPS`；161 steps；28/28 重启探针一致；7 角色；graceful exit 0；`artifact_matches_executed_binary=true` | 0 |
| `dsh-r2-final-08-b09-probe` | 真实 Core 读回 + MCP typed 工具 probe | `ok:true`；`verdict:REAL_CORE_READBACK`；19 个 admitted extensions；`stdio_exercised=false`（`mcp` 未装） | 0 |
| `dsh-r2-final-09-b05-wrapper` | B05 Obsidian 真实 Vault 往返（release Core + CLI + 合成 Vault） | **1 wrapper passed**（内部 **219/219 checks**；两轮增量/冲突/导出新 Core 重导入/worker-less R14=200） | 0 |
| `dsh-r2-final-10-node` | Node 24.21.0：`check-lifecycle` 15/15；`check-authority` 25/25（`PENDING_DOT_MUSE`）；`check-protocol` 真 Core+Chromium 通过；`check_document_authority.py` PASS；`verify_ui_authority.py` 全量 PASS | 通过（日志回执） | 0 |
| `dsh-r2-final-11-tauri` | `src-tauri --bin ArcheAxis benchmark_routes`（2 tests） | **2 passed；165 filtered out** | 0 |

合计（仅按范围汇总）：**Cargo 166 passed（81+53+32）+ Tauri 2 passed；pytest 363 passed；B05 219 checks；Node 15+15+25+protocol；真实 Core 生命周期/七角色各 1**。不同文件/run 有重叠，不能相加当独立用例总数；均为本地合成/源级证据，不是原生宿主/真实模型/真机/Owner 验收。

### 3.2 第一轮最终 run（绑定 `31f0480b`；仅用于未在 R2/R3 重跑的范围）

| run-id | 范围 | 真实读数 |
| --- | --- | --- |
| `dsh-final-01-capability` | `capability_fail_closed` 9、`capability_settings_process` 2、`contract_capability_registry` 17、`contract_general_course` 8、`contract_machine_answer` 22 | **58 passed** |
| `dsh-final-02-fsrs` | `contract_review_writer_isolation` 4、`contract_review_cost` 1 | **5 passed** |
| `dsh-final-03a-retest` / `03b-benchmark-domain` / `03c-benchmark-api` | `contract_machine_retest` 9；`blind_benchmark` 7；`blind_benchmark_api` 1 | **9 / 7 / 1 passed** |
| `dsh-final-04a-b02b03` | `format_location_anchor_api` 7、`fixed_material` 2、`protected_document_restore` 4、`provider_learning_retake` 1、`learning_state_api` 8、`ui_working_state_api` 6、`deeptutor_learning_journey` 1 | **29 passed** |
| `dsh-final-04b-mobile-example` | `archeaxis-api --example mobile`（真实 Core+SQLite：SRT 同文第 2 条/时间/双版本/冷启/拒绝码） | **7 passed** |
| `dsh-final-07-static` / `07b-mobile` | `check-authority` 20/20、`check-lifecycle` 6/6、`check-desk`、`check-protocol` PASS；`server.mjs` 按设计 `MOBILE_VISUALS_PENDING` exit 1 | 通过（fail-closed 预期） |
| `dsh-final-08-docs` | `tests/test_documentation_authority_index.py` + `tests/test_truth_authority_supersession.py` | **17 passed** |

第一轮 `dsh-final-05-pytest` 的 207 passed 已被第二轮 `dsh-r2-final-04-pytest` 的 363 passed 覆盖其相同/扩展范围；第一轮旧红（`test_oss_reuse_artifact_manifest.py` 3 failed、`check_document_authority.py` 3 drift）已在第二轮修复，见 [B10](#b10)。

<a id="b00"></a>
## 4. 逐项实际状态与公开入口（B00–B14）

### B00 共同基线与证据 — `DONE_BASELINE`

- 已核：合并基线、两轮提交/tree、任务包与原 ID、本机/源包/证据边界；私有证据与 clean 合并线隔离（clean 线 0 个 `workspace/intake` 文件）；一条私有的、含全部本地证据的开发线。
- 公开入口：[历史集成交接记录](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/5d9c5d88d2575825c46e3faafa262355d3621783/docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md)、[UI 执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md)。
- 边界：基线完成 ≠ B00–B14 项目完成；R3 已在提交树 `a831d861` 上完成定向复跑并提交/封存（见 §6.1/§6.2），但未全量重跑旧 B02–B13 切片，全量同树重跑回执未取得；R4 已完成并见 §8（同样未全量重跑旧 B02–B13 切片）；R4.1 最终（见 §9）。

<a id="b01"></a>
### B01 Core 唯一写入 / FSRS / 权限与外发守门 — `IMPLEMENTED_VERIFIED`

- **实现（R2）**：能力设置不可读时 fail-closed（`503 AAK-CAP-002`、`capability_state=UNKNOWN`，保留既有 disabled `409`）；禁用能力时取消匹配在跑 Job（有界等待、其它能力不受影响、历史只读、re-enable 不复活）；`finish_inner` 在最终事务复查能力围栏（disabled/读取失败不落成功输出/transform/CAS）；claim 作为唯一能力权威消除预检竞态；public research 每次查询 egress grant（创建/撤销、绑定 workspace/epoch/query/families/limit/purpose/destination/expiry，begin 消费+publish 复核，撤权/过期/旧 epoch/跨查询/迟回拒绝，终态重放不发新网络）。FSRS 为“短读快照→writer 外调度→短事务 basis 校验”，旧文档“with_store 内同步等 FSRS”已纠偏。
- **公开代码/合同**：[capabilities.rs](../../crates/archeaxis-api/src/capabilities.rs)、[attempts.rs](../../crates/archeaxis-application/src/attempts.rs)、[executor.rs](../../crates/archeaxis-application/src/executor.rs)、[HTTP 合同 §能力注册/§public research egress](../../docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md)、[CURRENT_ARCHITECTURE.md](../architecture/CURRENT_ARCHITECTURE.md)。
- **公开测试**：[capability_fail_closed.rs](../../crates/archeaxis-api/tests/capability_fail_closed.rs)、[capability_withdrawal_jobs.rs](../../crates/archeaxis-api/tests/capability_withdrawal_jobs.rs)、[public_research_egress.rs](../../crates/archeaxis-api/tests/public_research_egress.rs)、[contract_review_writer_isolation.rs](../../crates/archeaxis-api/tests/contract_review_writer_isolation.rs)、[contract_review_cost.rs](../../crates/archeaxis-api/tests/contract_review_cost.rs)、[capability_commit_fence.rs](../../crates/archeaxis-application/tests/capability_commit_fence.rs)、[capability_claim_errors.rs](../../crates/archeaxis-application/tests/capability_claim_errors.rs)、[public_research_runs.rs](../../crates/archeaxis-domain/tests/public_research_runs.rs)。
- **读数**：`dsh-r2-final-01-api` 81 passed（含 `capability_withdrawal_jobs` 3、`public_research_egress` 9、`capability_fail_closed` 9、`public_research_api` 6、`research_state_api` 2、`runtime_jobs` 12）；`dsh-r2-final-02-app` 53 passed（含 `capability_commit_fence` 5、`capability_claim_errors` 1、`attempts` 5、`executor` 9、`job_atomicity` 16）；`dsh-r2-final-03-domain` 32 passed（含 `public_research_runs` 15）；`dsh-r2-final-04-pytest` 363 passed。R1 `dsh-final-02-fsrs` 5 passed：慢 synthetic worker 3000ms 时独立写总 4.07ms、并发同前态 201+409 不覆盖、同 event 重放不重复。
- **未完成/阻断**：material cloud 只有每请求双同意+模型绑定，无 grant-id/revoke；caption/非 material 模型 lane 无 per-query grant；云计费 `NOT_IMPLEMENTED`；旧前端搜索需按新 `purpose`/`egress_grant` 合同适配（R3 已新增有限 Tauri `public_research_egress_grant`/`public_research_egress_revoke` 命令并接入桥接，但未改 `frontend/src`；真实 Tauri 窗口未验，旧前端经新桥得到 `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`）。R3 的外发授权消费端桥接（统一 schema/DTO + 有限 Tauri grant/revoke 命令 + search 前置校验）已完成并随 R3 提交/复跑（`dsh-r3-final-02-api` 36 passed 含 `public_research_egress` 12、`dsh-r3-final-04-tauri` 169 passed / 1 ignored；见 §6.1）；真实公网/真实 worker/模型未调用。

<a id="b02"></a><a id="b02-b03"></a>
### B02 原件 / 转换 / 续读 / PKM — `EVIDENCE_VERIFIED_PARTIAL`

- **已复核（绑定 `31f0480b`）**：固定原件版本/锚点/读位（ODS 旧格、PDF 固定页/行、SRT 同文第 2 条与时间、双版本、冷启、受保护恢复）；`dsh-final-04a-b02b03` 29 passed（`format_location_anchor_api` 7、`fixed_material` 2、`protected_document_restore` 4、`contract_general_course` 8 等）；`dsh-final-04b-mobile-example` 7 passed（真实 Core+SQLite）。
- **公开测试**：[format_location_anchor_api.rs](../../crates/archeaxis-api/tests/format_location_anchor_api.rs)、[fixed_material.rs](../../crates/archeaxis-api/tests/fixed_material.rs)、[protected_document_restore.rs](../../crates/archeaxis-api/tests/protected_document_restore.rs)、[pdf_locator_api.rs](../../crates/archeaxis-api/tests/pdf_locator_api.rs)、[anchor_resolution_api.rs](../../crates/archeaxis-api/tests/anchor_resolution_api.rs)、[evidence_anchors_api.rs](../../crates/archeaxis-api/tests/evidence_anchors_api.rs)、[document_draft_loop.rs](../../crates/archeaxis-api/tests/document_draft_loop.rs)、[examples/mobile/tests.rs](../../crates/archeaxis-api/examples/mobile/tests.rs)、[canvas_subtitles_job_end_to_end.rs](../../crates/archeaxis-application/tests/canvas_subtitles_job_end_to_end.rs)、[attempts.rs](../../crates/archeaxis-application/tests/attempts.rs)。
- **边界**：第二轮最终 run 未包含上述 B02 专项目标，**未把旧回执移签到 `34bbe6e6`**；Windows 安装态“四路径”、坏源/取消/重启全量组合未重跑；无真实模型。R3 未重跑 B02 旧切片（有效回执仍绑 `31f0480b`）；R3 已在 `a831d861` 完成定向复跑并提交/封存，但未全量重跑旧 B02–B13（见 §6.1/§6.2）。

<a id="b03"></a>
### B03 学习 / 课堂 / FSRS / 教材开放标准 — `EVIDENCE_VERIFIED_PARTIAL`

- **已复核（绑定 `31f0480b`）**：V1 已提交作答在 V2 存在时保留；课堂冷启/重开；学习与工作状态；通用课程 worker 合成闭环；DeepTutor 合成旅程；`dsh-final-04a-b02b03` 29 passed 中 `provider_learning_retake` 1、`learning_state_api` 8、`ui_working_state_api` 6、`deeptutor_learning_journey` 1；`contract_general_course` 8 见 `dsh-final-01-capability`。
- **公开测试**：[provider_learning_retake.rs](../../crates/archeaxis-api/tests/provider_learning_retake.rs)、[learning_state_api.rs](../../crates/archeaxis-api/tests/learning_state_api.rs)、[ui_working_state_api.rs](../../crates/archeaxis-api/tests/ui_working_state_api.rs)、[contract_general_course.rs](../../crates/archeaxis-api/tests/contract_general_course.rs)、[deeptutor_learning_journey.rs](../../crates/archeaxis-api/tests/deeptutor_learning_journey.rs)、[learning_schedule_api.rs](../../crates/archeaxis-api/tests/learning_schedule_api.rs)、[teaching_state_api.rs](../../crates/archeaxis-api/tests/teaching_state_api.rs)。
- **边界**：真实 7/30 日保持、真人学习者、真实模型未执行；`deeptutor_learning_journey` 为 loopback 合成模型（`LOCAL_MODEL_UNVERIFIED`），**不是真实模型证据**；`dsh-final-04a` 是 `31f0480b` 读数。

<a id="b04"></a>
### B04 未见任务盲评与旧复测 — `IMPLEMENTED_VERIFIED_PARTIAL`

- **实现（R2）**：`BenchmarkCase`/`BenchmarkTrial`/人工评审/合成结果记录、惰性三表与 SQLite 只读触发器；4 路径/6 方法；四臂 `none|approved|withdrawn|updated` 冻结、当前 grant/asset 校验、撤权/过期/换版/旧 epoch 迟回拒绝；**无结果写入路由、无模型调用**；旧 `run_retest` 产品语义不改（其测试按 R19c 当前 grant 语义更新 2 个陈旧夹具/期望，最终 9/9）。
- **公开合同/代码**：[benchmark.schema.json](../../packages/contracts/v1/benchmark.schema.json)（31 `$defs`、11 正例/9 负例）、[benchmark-contract.ts](../../packages/contracts/generated/benchmark-contract.ts)、[openapi-outline.yaml](../../packages/contracts/v1/openapi-outline.yaml)（4 路径/6 方法）、[core-command.schema.json](../../packages/contracts/v1/core-command.schema.json)、[core-contract.ts](../../frontend/src/api/generated/core-contract.ts)、[generate_benchmark_contract.py](../../scripts/contracts/generate_benchmark_contract.py)、[benchmark.rs](../../crates/archeaxis-domain/src/benchmark.rs)、[benchmark_api.rs](../../crates/archeaxis-api/src/runtime/benchmark_api.rs)、[core_bridge.rs](../../src-tauri/src/core_bridge.rs)、[HTTP 合同 §71](../../docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md)。
- **公开测试**：[blind_benchmark.rs](../../crates/archeaxis-domain/tests/blind_benchmark.rs)、[blind_benchmark_api.rs](../../crates/archeaxis-api/tests/blind_benchmark_api.rs)、[benchmark_backup_restore.rs](../../crates/archeaxis-api/tests/benchmark_backup_restore.rs)、[contract_machine_retest.rs](../../crates/archeaxis-api/tests/contract_machine_retest.rs)、[test_benchmark_contract.py](../../tests/contract/test_benchmark_contract.py)。
- **读数**：`dsh-r2-final-01-api` 81 passed（含 `blind_benchmark_api` 1、`benchmark_backup_restore` 1、`contract_machine_retest` 9、`contract_machine_answer` 22）；`dsh-r2-final-03-domain` 32 passed（含 `blind_benchmark` 7）；`dsh-r2-final-04-pytest` 363 passed（含 benchmark schema/examples/合同）；`dsh-r2-final-11-tauri` 2 passed（`benchmark_routes`，165 filtered out）；R1 `dsh-final-03a` 9、`03b` 7、`03c` 1。
- **未完成/阻断**：真实模型 `NOT_INVOKED`、真人盲评 `NOT_EXECUTED`；无结果写入器/outcome 路由；授权仍绑资产 grant（未绑知识级 `context_grant`）；citation/hallucination/leakage 无自动判分；**JSONL archive 的 `EXPORT_TABLES`/`SCHEMA_VERSION`（仍 15）未含 `benchmark_*`**；备份仅证在线 SQLite backup + 授权 restore；Tauri 仅 route 单测、非真实窗口。

<a id="b05"></a>
### B05 兼容方向与语义同步 — `IMPLEMENTED_VERIFIED_PARTIAL`

- **实现（R2）**：Obsidian Vault 文件格式真实双向/增量纵切：真实 release Core + 真实 `obsidian_vault` CLI + 合成 Vault，两轮外部改写/新增/重命名/删除、AAOS 推送、两向冲突选择、幂等、非法输入拒绝、409 过期写、旧版读回、导出→新 Core 重导入；修复 worker-less Core `POST /api/v1/vault/members` 404（R14 挂载到 `projections_base`）。
- **公开代码/测试**：[b05_obsidian_real_roundtrip.py](../../scripts/probes/b05_obsidian_real_roundtrip.py)、[obsidian_vault.py](../../scripts/ingest/obsidian_vault.py)、[fixtures/b05-obsidian-vault](../../scripts/probes/fixtures/b05-obsidian-vault)、[test_b05_obsidian_real_roundtrip.py](../../tests/test_b05_obsidian_real_roundtrip.py)、[test_obsidian_vault_exchange.py](../../tests/test_obsidian_vault_exchange.py)、[contract_vault_members_workerless.rs](../../crates/archeaxis-api/tests/contract_vault_members_workerless.rs)。
- **读数**：`dsh-r2-final-09-b05-wrapper` 1 passed（内部 **219/219 checks**）；`dsh-r2-final-01-api` 含 `contract_vault_members_workerless` 2 passed。
- **未完成/阻断**：未启动真实 Obsidian 应用（不声明应用版本）；仅 Obsidian 文件格式，Anki 及其余 36 平台未做；AAOS 新建文档 `--add-document` 推出的 `[[wikilink]]` 在 Core `edge_count=0`（仅字面 Markdown，重导入才解析 document relation）；冲突为整文件二选一；旧 104/81 兼容账不抹平。

<a id="b06"></a>
### B06 学术检索 / 研究 / 专业复现 / 图谱 — `IMPLEMENTED_VERIFIED_PARTIAL`

- **实现（R2）**：仅 F09 合成单摆可复算实验：真实 domain + SQLite + 4 条 human HTTP；显式单位/初始条件/冻结定义/输入输出轨迹 SHA/追加版本/同条件复算一致/坏单位缺输入 422 零写入/触发器只读/旧 epoch 拒写/读回重算与篡改可见；独立 Python RK4 对齐；`float_roundtrip` 修 1 ULP 规范 JSON 根因。
- **公开合同/代码**：[reproducible-experiment.schema.json](../../packages/contracts/v1/reproducible-experiment.schema.json)、[experiment.rs](../../crates/archeaxis-domain/src/experiment.rs)、[research_experiment.rs](../../crates/archeaxis-api/src/research_experiment.rs)、[HTTP 合同 §73](../../docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md)、[openapi-outline.yaml](../../packages/contracts/v1/openapi-outline.yaml)（4 路径）。
- **公开测试**：[reproducible_experiment.rs](../../crates/archeaxis-domain/tests/reproducible_experiment.rs)、[reproducible_experiment_api.rs](../../crates/archeaxis-api/tests/reproducible_experiment_api.rs)、[test_reproducible_experiment_contract.py](../../tests/contract/test_reproducible_experiment_contract.py)。
- **读数**：`dsh-r2-final-03-domain` 32 passed（含 `reproducible_experiment` 10）；`dsh-r2-final-01-api` 81 passed（含 `reproducible_experiment_api` 2）；`dsh-r2-final-04-pytest` 363 passed（含 F09 合同/结构/bulk schema）。
- **未完成/阻断**：F01–F08/F10 未做；潮位 ODS 输入、多方法/评估者/误差、RO-Crate、真实外部数据、UI/DOT 消费、JSONL 归档、跨平台 libm 逐位一致、并发压测未做；仅合成公开教学例，未调用真实模型/外部求解器/专业软件。R3 模型 provider registry/resolver 已落地并计入 R3 定向回执（`dsh-r3-final-01-domain` 31 passed 含 `model_provider` 9；`-02-api` 36 passed；见 §6.1），但不改变 F09 结论；执行接线仍 `NOT_WIRED`、SDK 全部未安装未调用、无真实模型/外部数据。

<a id="b07"></a>
### B07 手机离线、协作与同步 — `IMPLEMENTED_VERIFIED_PARTIAL`

- **实现（R2）**：`mobile/server.mjs` 改为校验当前 `SUP-044` 权威/活动指针/UI 合同/视觉源索引 SHA/批准底图/共享 brand + `mobile/assets.manifest.json` 6 视觉槽（路径限域、字节/SHA/WebP、防越界），退役 r6/旧归档拒绝；并入并复核 DOT 手机协议补丁（BOM/头部缩进/空字幕保持序号、5001 长 SRT 窗口、receive 全量计数/拒跳段、PDF path 严格性）；新增 `mobile/build-assets-manifest.mjs` 与真机验收 handoff（handoff 文本与说明已收进本索引，私有原始细目留本地）。
- **公开合同/代码**：[mobile/authority.mjs](../../mobile/authority.mjs)、[mobile/check-authority.mjs](../../mobile/check-authority.mjs)、[mobile/build-assets-manifest.mjs](../../mobile/build-assets-manifest.mjs)、[mobile/assets.manifest.json](../../mobile/assets.manifest.json)、[mobile/exchange.js](../../mobile/exchange.js)、[mobile/server.mjs](../../mobile/server.mjs)、[AAOS-MOBILE-ASSET-CONTRACT.md](AAOS-MOBILE-ASSET-CONTRACT.md)、[mobile/DOT-20261225-SUP044.md](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/5d9c5d88d2575825c46e3faafa262355d3621783/mobile/DOT-20261225-SUP044.md)、[mobile/README.md](../../mobile/README.md)。
- **公开测试/检查**：[mobile/check-lifecycle.mjs](../../mobile/check-lifecycle.mjs)、[mobile/check-protocol.mjs](../../mobile/check-protocol.mjs)、[mobile/check.mjs](../../mobile/check.mjs)、[mobile/check-portable.mjs](../../mobile/check-portable.mjs)。
- **读数**：`dsh-r2-final-10-node`：`check-lifecycle` **15/15**、`check-authority` **25/25**（`state=PENDING_DOT_MUSE`，缺 `sea/night/arch/wave/leaf/city`）、`check-protocol` 真 Core+Chromium 通过；`node mobile/server.mjs` 与 `--portable` 因 6 视觉槽未交付按设计 **退出 1**（`MOBILE_VISUALS_PENDING`，有意 fail-closed）。
- **未完成/阻断**：**手机视觉 0/6**（待 DOT/MUSE 交付真实 WebP；不得用旧 r6/占位图）；整页视觉、真实离线单文件、真机/宿主、系统分享、P1 配对/撤权/跨设备均 `NOT_VERIFIED`；`check.mjs`/`check-portable.mjs` 因资产缺失不可计通过；真机验收需授权设备且本轮未执行。

<a id="b08"></a><a id="b08-b09"></a>
### B08 扩展 manifest / 生命周期 / 受限 Job — `IMPLEMENTED_VERIFIED_PARTIAL`

- **实现（R2）**：typed worker extension manifest 只读注册表（2 路由 `GET /api/v1/extensions`、`GET /api/v1/extensions/{extension_id}`）；从真实注册路由、worker 文件 SHA、`routes.json`、`config/capability-map.v1.json`、`worker-protocol.schema.json`、`uv.lock` 实时派生，不落库/不缓存/不启动 worker；拒绝重复、缺 worker、未声明路由、声明错配、坏 hash、错宿主、CAP 伪造、越权执行声明；`kind=worker` only。
- **公开合同/代码**：[extension-manifest.schema.json](../../packages/contracts/v1/extension-manifest.schema.json)、[extensions.rs](../../crates/archeaxis-api/src/extensions.rs)、[HTTP 合同 §72](../../docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md)、[openapi-outline.yaml](../../packages/contracts/v1/openapi-outline.yaml)（§3 的 269/270 行）。
- **公开测试**：[extensions_api.rs](../../crates/archeaxis-api/tests/extensions_api.rs)、[test_extension_manifest_contract.py](../../tests/contract/test_extension_manifest_contract.py)。
- **读数**：`dsh-r2-final-01-api` 81 passed（含 `extensions_api` 3）；`dsh-r2-final-04-pytest` 363 passed（含 extension schema/examples）；`dsh-r2-final-08-b09-probe` 真实 Core 读回（19 admitted、schema 校验、ghost 404、边界拒绝）。
- **未完成/阻断**：只读 manifest；**无安装/升级/卸载/回滚运行时**、无签名/许可审查、安装态布局未真跑；未进行真实扩展宿主或持久化安装。

<a id="b09"></a>
### B09 API / CLI / SDK / MCP、Provider、专业宿主 — `IMPLEMENTED_VERIFIED_PARTIAL`

- **实现（R2）**：MCP 新增 `archeaxis_capability` / `archeaxis_extension` 两个严格 typed 只读工具（id 白名单、未知字段/未知工具拒绝、read-only 模式）；真实 Core 读回 probe。
- **公开代码/测试**：[r11_mcp_typed_read_probe.py](../../scripts/probes/r11_mcp_typed_read_probe.py)、[r11_mcp_client_smoke.py](../../scripts/probes/r11_mcp_client_smoke.py)、[mcp_surface.py](../../shared/mcp_surface.py)、[archeaxis_mcp_server.py](../../scripts/mcp/archeaxis_mcp_server.py)、[test_mcp_surface.py](../../tests/test_mcp_surface.py)。
- **读数**：`dsh-r2-final-08-b09-probe`：`ok:true`、`verdict:REAL_CORE_READBACK`、19 admitted extensions、schema 校验通过、worker SHA 匹配、ghost 404、refusals 拒绝；`dsh-r2-final-04-pytest` 363 passed 含 MCP surface/typed/probe。
- **未完成/阻断**：`mcp` 官方 SDK 未安装 → `stdio_exercised=false`，MCP stdio 传输未验；无真实 MCP 宿主/CLI/SDK/Provider 预算/额度/云计费实现；真实模型未调用。R3 已落地 MIT provider registry / 7 用途 resolver / 显式受控回退并计入 R3 定向回执（`dsh-r3-final-01-domain` `model_provider` 9、`-02-api` 36 passed 含 `model_provider_api` 2；见 §6.1）；**执行接线 `NOT_WIRED`、SDK 全部 `installed=false` 未调用、无真实宿主/预算/云计费**。

<a id="b10"></a>
### B10 仓库 / 存储 / 供应链治理 — `FIXED_VERIFIED`

- **实现（R2）**：`SUPPLY_CHAIN_LEDGER` 79→83（C058 更新 + 新增 C059 react-colorful 5.8.0、C060 LiquiKit GlassControls、C061 Floating UI、C062 Motion 14.6.0）；tracked 生成器再生 crosswalk manifest（745 记录）与 resource-catalog 生成绑定；修复 3 条 `check_document_authority` 既有 drift（JSON 专用非导航 role，不改固定字节/hash）；供应链台账/crosswalk/manifest 漂移已修，`test_oss_reuse_artifact_manifest` 由 3 failed/13 passed 转绿。
- **公开材料**：[SUPPLY_CHAIN_LEDGER.json](../truth/SUPPLY_CHAIN_LEDGER.json)、[CAPABILITY_ABSORPTION_REGISTRY.yaml](../truth/CAPABILITY_ABSORPTION_REGISTRY.yaml)、[oss-reuse-crosswalk.json](../../config/provenance/oss-reuse-crosswalk.json)、[AAOS-AUTHORITY-ROUTES.json](AAOS-AUTHORITY-ROUTES.json)、[check_document_authority.py](../../scripts/ci/check_document_authority.py)。
- **公开测试**：[test_oss_reuse_artifact_manifest.py](../../tests/workflow/test_oss_reuse_artifact_manifest.py)、[test_mfx001_supply_chain_ledger.py](../../tests/test_mfx001_supply_chain_ledger.py)、[test_resource_catalog_projection.py](../../tests/contract/test_resource_catalog_projection.py)、[test_documentation_authority_index.py](../../tests/test_documentation_authority_index.py)、[test_truth_authority_supersession.py](../../tests/test_truth_authority_supersession.py)、[test_contract_verification_map.py](../../tests/maintenance/test_contract_verification_map.py)。
- **读数**：`dsh-r2-final-04-pytest` **363 passed / 0 failed / 0 skipped**（含 oss-reuse manifest 16 passed、supply ledger、resource catalog、documentation authority、truth supersession、authority sha consistency 单测等）；`dsh-r2-final-10-node` 中 `check_document_authority.py` PASS、`verify_ui_authority.py` 全量 PASS（`reference_integrity: PASS`、`pages: 22`、`unique_discovery_entries: 535`、`runtime_or_visual_acceptance: NOT_ASSERTED`）。
- **R4.1 provenance 公开化**：`config/provenance/oss-reuse-crosswalk.json` 的私有 intake 报告与本机 run-artifact 路径已改为公开验收索引 `#b10` 锚点 + 明确哈希标记（`public_evidence_hashes`：generator/inputs/outputs portable SHA；`artifact_root.published=false`、`private_evidence_published=false`；不发布原报告/日志）；**745 记录、369 池、输出 portable digests（JSON `e030a537…`、CSV `199b7b8b…`）、generator SHA `fd7c0fba…`、六输入哈希均未变**；`docs/truth/SUPPLY_CHAIN_LEDGER.json` 的 `current_crosswalk` 仍正确指向该 manifest，ledger/resource-catalog 无需再生。`test_oss_reuse_artifact_manifest` **16→25 passed**（新增公开指针/无私有路径/哈希自洽/control 负例；旧断言未削弱）、`resource_catalog_projection` 16、`mfx001_supply_chain_ledger` 6 均含在 `dsh-r41-final-03-pytest` **791 passed** 干净回执中。`section_sha256_recorded` 已按 B10 节新文本重算。
- **已知未绿/边界**：`scripts/maintenance/check_authority_sha_consistency.py` 在功能分支必然 FAIL（`HEAD != origin/main`、overlay 非 main 等 3 条分支级原因，非本轮引入，其单测 5 passed）；不得为变绿而 commit/push 或削弱检查。`frontend/node_modules` 缺 Radix Select/Floating 等 10 包（未安装，2026-12-26 复核 `@radix-ui/react-select` 仍缺）；Motion 缺受跟踪 MIT 通知、`THIRD_PARTY_NOTICES` 未补；未改吸收登记 535/16 族/26 未来/23 吸收。合并 `9b8fef0b` 后 R3 已以新 run-id 复跑治理/文档定向套件：`dsh-r3-final-03-pytest` 310 passed（含 documentation authority、truth supersession、authority sha 单测等），`check_document_authority.py` exit 0（见 §6.1）；未重跑全部旧切片，R2 的 363 passed 仍绑 `34bbe6e6`。

<a id="b11"></a>
### B11 正式 Runtime / host / 构建证据 — `BUILT_CORE_PARTIAL`

- **已取得（R2）**：规范命令构建合格 release Core（`dsh-r2-final-05-build`：`LOCAL_PASS`、exe sha256 `9e3b567e…`、27,982,336 B、`--qualify-core-build` 绑定）；真实 release Core 生命周期往返（`dsh-r2-final-06-lifecycle`：冷启/健康/错 session 409/machine 403/优雅关闭 202/exit 0/重启读回/二次 exit 0、`artifact_matches_executed_binary=true`）；`src-tauri --bin ArcheAxis benchmark_routes` 2 passed（165 filtered）。
- **公开脚本/代码**：[core_release_lifecycle_probe.py](../../scripts/ci/core_release_lifecycle_probe.py)、[real_core_grading_journey.py](../../scripts/ci/real_core_grading_journey.py)、[core_bridge.rs](../../src-tauri/src/core_bridge.rs)。
- **未完成/阻断**：**原生 Tauri Windows/WebView2 宿主未建**；`frontend/node_modules` 缺 `@radix-ui/react-select` 等（`AaosSelect.tsx` TS2307，2026-12-26 复核仍缺）导致前端 build 与 `beforeBuildCommand` 失败；`src-tauri` 离线缓存缺 `serde_json=1.0.157`；无新 `ArcheAxis.exe`/便携/安装版；未做安装态/全屏/默认窗口视觉验收；不冒旧候选回执。R3 仅有 release Core 构建（`de0aec94…`）、真实 Core 26/26 steps 与 `--bin ArcheAxis` 单测 169 passed / 1 ignored，均不构成原生宿主证据（见 §6.1）。

<a id="b12"></a>
### B12 132 调研与吸收 / 能力追溯 — `PARTIAL_EVIDENCE`

- **已核（R2）**：源包与研究 ZIP 的字节/SHA/CRC 核对；132 = 110 分域（22+40+24+24）+ 14 补充 + 8 独立补充，**含重复，不是 132 个依赖/已接能力**；535/16 族/26 未来/23 吸收不虚增，供应链 79→83 仅新增证据修订。公开研究档案见 [reports/history/aaos-research-20261225/README.md](../../reports/history/aaos-research-20261225/README.md) 与 [PUBLIC-ARCHIVE-MANIFEST.json](../../reports/history/aaos-research-20261225/PUBLIC-ARCHIVE-MANIFEST.json)（26 entries：13 原字节 + 12 脱敏派生 + 1 历史 manifest；`total_with_overlap=132`）。
- **公开登记**：[CAPABILITY_ABSORPTION_REGISTRY.yaml](../truth/CAPABILITY_ABSORPTION_REGISTRY.yaml)、[AAOS-VISUAL-SOURCE-INDEX.json](AAOS-VISUAL-SOURCE-INDEX.json)、[AAOS-UI-AUTHORITY.json](AAOS-UI-AUTHORITY.json)。
- **未完成/边界**：未逐篇重核官方性/许可/全文；研究记录只作参考，不写实施结果；`PARTIAL_EVIDENCE` 不等于 132 项均已吸收或验证。

<a id="b13"></a>
### B13 同一对象 / 同一候选七职业合流 — `PARTIAL_BACKEND_REAL`

- **实现/运行（R2）**：可重复驱动 [seven_role_backend_journey.py](../../scripts/ci/seven_role_backend_journey.py) 在真实 release Core + HTTP + 合成夹具上跑学生/行业从业者/专家/学者/科学家/工程师/设计师七条后端路径；`dsh-r2-final-07-sevenrole`：`PASS_BACKEND_SYNTHETIC_WITH_GAPS`、161 steps、28/28 重启探针一致、7 角色、`graceful_exit_code=0`、`artifact_matches_executed_binary=true`。
- **证据级别**：`REAL_CORE_PROCESS_HTTP_SYNTHETIC_FIXTURES`；机器回答/评审/评分为确定性合成夹具，**不是真实模型/真人**。
- **未完成/阻断**：科学家复算仅在驱动侧（B06 的 Core 复算未接此旅程）；工程师 worker 为夹具；设计师无真实设计/无障碍评审；无真实模型/真人盲评/真机/专业软件；**不是与 DOT 前端/原生宿主同候选联动，不宣称七职业产品验收完成**。

<a id="b14"></a>
### B14 真实交付与回滚 — `LOCAL_DELIVERY`

- **交付边界**：开发线 `work/aaos-dsh-backend-20261225`（含全部本地私有证据，不可原样公开推送）；R3 clean 候选 `work/aaos-dsh-backend-20261225-merge` @ `b1db29fb` → 文档同步 `df6754f2`（只含非证据路径；R3 冻结 dev `9c677ebd` / clean `df6754f2`）；R4 已在两侧增量合并 DOT `19647549`（起点 dev `e05e1d3c` / clean `692be2cd`），R4 已完成并封存（最终代码 dev `da285d1a` / clean `45b346aa`；clean 最终 `f255cb45`，见 §8）；R4.1 最终（见 §9）；**未 push、未合并 main、未发布**。合并/推送/发布需 Owner 另行授权与完整门禁。
- **回滚**：本地按提交 revert（R2 代码 `34bbe6e6`、R3 代码 `a831d861`/R3 clean `b1db29fb`、第一轮 `31f0480b`；R4 起点合并 `e05e1d3c` / clean `692be2cd`，R4 最终代码 `da285d1a` / clean `45b346aa` 见 §8）；R3 中间合并 `1e0e77ec` 仅作历史起点，不是最终候选；原始证据/封存件保留在本地 ignored 根，不入公开包；合并前应复核候选提交的 diff 与门禁。
- **公开验收文件**：本页；原私有证据不随公开/合并包发布。**R3 已完成定向复跑并提交，clean 文档同步 `df6754f2` 已封存**（见 §6.2；public 137 文件 SHA `763be598…`，脱敏 evidence 150 文件 SHA `324c154a…`）；**未全量重跑旧 B02–B13 切片**，由集成方在需要时补充新 run-id，不得用旧回执代签。**R4 已完成、已提交并定向复跑，最终态与增量封存见 §8**；**R4.1 最终（见 §9）**，见 §9。

<a id="limits"></a>
## 5. 明确未完成 / 阻断（汇总，不得省略）

1. **原生 Tauri/WebView2 宿主未建**：前端依赖缺口与 Tauri 离线缓存缺口（见 [B11](#b11)）；无新可执行宿主、便携或安装版；R3 仅 Core release 构建（`de0aec94…`）+ 真实 Core 探针 26/26 steps + Tauri `--bin ArcheAxis` 单测 169 passed / 1 ignored，不构成原生宿主或窗口验收。
2. **真实模型 / 付费 / 公网未调用**：B04 真实模型 `NOT_INVOKED`、真人盲评 `NOT_EXECUTED`；B09 MCP stdio 未验；B13 七角色为合成夹具；B05 未启动真实 Obsidian；B06 仅合成单摆例。
3. **手机视觉 0/6 与真机未验**：`sea/night/arch/wave/leaf/city` 待 DOT/MUSE；手机服务按设计 `MOBILE_VISUALS_PENDING` fail-closed；整页/单文件/真机/系统分享未验。
4. **B04 归档/结果写入缺口**：benchmark 表未进 `SCHEMA_VERSION`/JSONL archive `EXPORT_TABLES`；无 outcome/result writer 路由；授权未绑知识级 `context_grant`；无自动判分。
5. **B05 其余平台/缺口**：仅 Obsidian 文件格式；Anki 及其余 36 平台未做；`--add-document` wikilink 不生成 Core relation；冲突整文件二选一；旧 104/81 不改。
6. **B01 其余外发/模型 lane**：material cloud 无 grant-id/revoke；caption/非 material 模型 lane 无 per-query grant；云计费未实现；旧前端/Tauri 待按新 egress 合同适配。
7. **B06 范围**：仅 F09；F01–F08/F10、真实外部数据/专业软件、多方法/评估者、跨平台逐位一致未做。
8. **B08/B09 生命周期与宿主**：只读 manifest、无安装/卸载/回滚运行时；MCP SDK 未装/stdio 未验；无真实宿主/Provider 预算/云计费。
9. **B10 既有条件**：`check_authority_sha_consistency.py` 分支级 FAIL；Radix 10 包缺装；Motion 许可通知缺口。
10. **全部读数层级**：本地 A1/A2 合成或源级；无云端 CI、无安装态、无真实数据、无 Owner 验收。R3 已在 `a831d861` 完成定向复跑并提交/封存（未全量重跑旧 B02–B13 切片，见 §6.1/§6.2）；R4 已完成并见 §8（未全量重跑旧 B02–B13 切片）；R4.1 最终（见 §9）。

<a id="r3"></a>
## 6. 第三轮（R3）最终状态、提交封存与文档修复

- **R3 最终状态**：R3 已完成、已提交并封存——R3 起点的中间合并为 `1e0e77ec` / `0ecadc66`（已合并 `9b8fef0b`，不是最终候选）；R3 实现/clean 为 `a831d861` / `b1db29fb`，文档/回执同步后冻结为 dev `9c677ebd` / clean `df6754f2`（见 §6.1、§6.2）。R3 已定向复跑（`dsh-r3-final-*`：domain 31、API 36、pytest 310、Tauri 169/1 ignored、build exe `de0aec94…`、真实 Core 26/26 steps），**未全量重跑旧 B02–B13 切片**，旧回执仍绑原提交、不移签。R3 时点并行的两项工作——公网研究外发授权消费端桥接（统一 schema/DTO、有限 Tauri grant/revoke 命令、search 前置校验）与成熟开源模型 provider registry/resolver（许可/来源合规、7 用途、显式受控回退、不调用真实模型）——均已完成并计入 R3 回执；**真实模型/SDK 调用、真实 Tauri 窗口、执行接线 `NOT_WIRED` 等未验/阻断仍在**（见 §6.1）。
- R3 文档修复（本页所属工作）：修复前公开文档中指向本地私有证据目录的引用共 **6 个文件 15 行、24 个路径字符串**＝**20 个 Markdown 链接**（5 份文档：UI 执行记录 14、集成交接记录 3、手机资产合同 1、mobile/DOT 文档 1、mobile/README 1）＋**4 个 inline code 路径**（HTTP 合同 §71/§72 各 1，mobile/DOT 第 79 行一行内 2 个；共 3 行）；原口径“4 份文档 19 处”与实测不符，以实测为准。修复后：6 文件全部改为指向本索引对应锚点的 **23 个 Markdown 链接**（mobile/DOT 第 79 行两处 inline 路径合并为一个 B07 锚点），本地原日志/README/矩阵/私有报告**未删除、未移动**；未改 `frontend/src`、Rust、Tauri、`contracts`、`SUP-044`/`SUP-045` 权威。
- R3 公开链接扫描（2026-12-25 实跑，输出存本地 ignored 证据根；R3 时点读数）：tracked Markdown（私有目录外）中指向私有目录的引用 **0**；6 个公开文件共 **23** 处已改为指向本索引的链接；R3 时点本索引 **123** 个本地链接全部可解析、**23** 个显式锚点全部存在；索引无本机绝对路径、无本地证据根路径、无私有证据路径、无凭据材料 → `RESULT: PASS`。R4 状态校对后的复扫读数见 §8（链接/锚点数量随新增内容变化，R3 历史读数保留不改）。
- R3 文档门禁（同一工作树实跑）：`python -B scripts/ci/check_document_authority.py` **exit 0**；聚焦 pytest（`tests/test_documentation_authority_index.py`、`tests/test_truth_authority_supersession.py`、`tests/workflow/test_authority_routes.py`、`tests/workflow/test_document_authority_gate.py`、`tests/test_authority_sha_consistency.py`）**97 passed / 0 failed**（run-id `dsh-r3-docs-links-02`，`LOCAL_PASS`、`source_consistent=true`、`dirty=true`：R3 中途树上有并行在研改动，故不是最终干净候选回执；最终干净树 `dsh-r3-final-03-pytest` 310 passed，见 §6.1）；`python -B scripts/maintenance/check_authority_sha_consistency.py` **exit 1**（3 条分支级原因，与基线一致，非本轮引入）。
- 以上仅为文档与链接门禁，不改变 B01–B14 任何状态结论；R3 已完成并提交/封存，定向回执见 §6.1（未全量重跑旧 B02–B13 切片）；R4 已完成并见 §8；R4.1 最终（见 §9）。逐链接映射与逐次门禁读数记录在本地私有修复报告中，不随公开包发布。


### 6.1 R3 集成后最终回执（提交 `a831d861`；原回执留本地，不随公开包发布）

- **归属**：以下 `dsh-r3-final-*` 为 R3 最终有效回执，绑定提交 `a831d861`（干净树）；**不作为 R4（`e05e1d3c`/`692be2cd`）的回执**。
- **重放**：合并 `9b8fef0b`；clean `0ecadc66` vs `9b8fef0b` 恰 112 个非证据路径（R2 安全差异），R3 clean `b1db29fb` vs `9b8fef0b` 137（112 + 25 新）；远端 26 文件（含 DOT 最新前端与 SUP-045 权威文档）与 `9b8fef0b` 逐文件相同；`2842f53f`、`31f0480b`、`f066be4d` 未改。
- **公网研究外发闭环**：`public-research-egress.schema.json` + 生成 DTO/生成器 + 91 契约例；Tauri 仅新增 `public_research_egress_grant` / `public_research_egress_revoke`，`public_research_search` 在 route 阶段先验 `purpose`+`egress_grant`（零 HTTP）；Core `public_research_egress` 12 passed（追加 335 行、0 删除）；旧 receipt read/list/materialize 与终态重放保留。
- **模型接入**：MIT Cherry provider-registry `0.11.3`（commit `6db105e3…`，LICENSE blob `b2f4df…`）vendored 到 `config/model-providers/`（含 NOTICE/9 个上游 blob pin）；6 providers/10 models/7 purposes；`R277 GET /api/v1/model-providers`、`R278 POST /api/v1/model-providers/resolve`（路由 190）；显式受控 fallback/拒绝隐式回退/embedding 旧绑定 409；全部 SDK `installed=false`，无真实调用；现有 v1 配置无损。**执行接线未接（NOT_WIRED）**，如实标注。
- **最终有效 run（干净树 `a831d861`）**：`dsh-r3-final-01-domain` **31 passed**；`-02-api` **36 passed**；`-03-pytest` **310 passed**；`-04-tauri` **169 passed / 1 ignored**；`-05-build` 规范 release 构建 exe `de0aec94…` 28,032,000 B；`-06c-realcore` 真实 release Core 进程 **26/26 steps PASS**（registry/resolver 七用途、拒绝隐式 fallback、旧 v1 配置 PUT→**重启读回一致**、different embedding 409、egress grant→无 grant 403→revoke→403→list 200→过期 403、非法 revoke 422）。生成器 `--check`、`check_vnext_contracts`、`check_document_authority`、链接/脱敏扫描全部 exit 0。
- **未验/FAIL**：真实 Tauri 窗口/宿主未验；真实模型/SDK 调用未验（按任务禁止）；embedding/document_check/speech 执行未接；旧前端需 DOT 适配（新桥返回 `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`）；`check_authority_sha_consistency.py` 分支级 FAIL（3 条既有条件）；旧 B02–B13 切片未全量重跑（B04 仅部分 API 9+1、B11 仅 Core 构建/真实 Core 探针/Tauri bin 单测；其余旧回执仍绑 R1/R2）。
- 逐链接映射、原始日志与 R3 私有报告仍在本地 ignored 证据根，不随公开包发布。

### 6.2 R3 提交与封存身份

- **提交链**：R3 实现 `a831d861`（tree `2fd66c25`）→ 回执/文档 `ae937eb2`（tree `4d1f5289`）→ dev 冻结 `9c677ebd`；clean 代码 `b1db29fb`（tree `7b059b17`）→ clean 文档 `df6754f2`（tree `8a8707a5`）；`b1db29fb`/`df6754f2` 基于 `9b8fef0b`、137 个非证据路径、0 个 `workspace/intake` 文件。R3 已本地提交（**未 push、未合 main、未发布**）。
- **封存（本地 ignored，不随公开包发布）**：R3 封存包 `20261225-dsh-backend-r3`，`status=PASS`——public 137 文件（138 成员）ZIP SHA-256 `763be5984474fb485f54fb83d006c1511643ae472e5bac1d74b00d2148255ba5`，绑定 public commit `df6754f2`、tree `8a8707a5`、base `9b8fef0b`；脱敏 evidence 150 文件（151 成员）ZIP SHA-256 `324c154a1eb49ef58a95d62f99cc58ecc6e5ba2cc72873ec29e3e4c2c541dad9`。封存清单记原 150 文件全部重哈希一致、`public_zip_member_hashes_match=true`、`evidence_zip_member_hashes_match=true`、`raw_evidence_not_in_public_archive=true`、`machine_path_leftovers=0`、`secret_hits=0`；原始私有证据未改、未删、未进公开包。

<a id="reproduce"></a>
## 7. 复跑入口（不贴本机绝对路径）

- 用所选 CI Python 解释器，经 `python -B scripts/runtime/dev.py --run-id <new-id> --task <name> --pytest -- <tests...> -q` 或 `-- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p <crate> --test <target>`；所有原始回执/日志写入本地 ignored 证据根，不提交。
- 文档/链接门禁：`python -B scripts/ci/check_document_authority.py`；`pytest tests/test_documentation_authority_index.py -q`；`python -B scripts/maintenance/check_authority_sha_consistency.py`（功能分支预期 FAIL，见 [B10](#b10)）。
- 复跑期间避免并发修改工作树，否则 `dev.py` 可能把回执标 `INVALIDATED`（exit 3）；旧回执只作历史，不作为新候选的通过证据。

<a id="r4"></a>
## 8. R4 最终状态（2026-12-26；已完成、已提交、已定向复跑；原证据只增不重建）

- **基线与保留**：R3 冻结 dev `9c677ebd` / clean `df6754f2` 与 R3 原封存证据未改（R3 seal public ZIP SHA `763be598…`、evidence ZIP SHA `324c154a…` 仍一致；只记录引用/哈希，不重建完整副本）。R4 增量合并 DOT 最新前端 `19647549`（13 文件与远端相同，未改 UI）；R4 代码提交 **`da285d1a`**（tree `dfca5bb5`）；clean 代码 **`45b346aa`**（tree `a3d70bc1`；相对 `692be2cd` 33 个非证据路径，相对 `9b8fef0b` 166 个非证据路径；0 个 `workspace/intake`；非 workspace 与 dev `da285d1a` 一致）。未 push、未合 main、未发布；未新增 HTTP 路由（仍 190）、未建新表/第二配置库。
- **① embedding 实际索引身份**：`INDEX_EMBEDDING_MODEL_ID="text-embedding-qwen3-embedding-0.6b"`（对齐 `semantic.rs` 真实固定身份）；主/每个 fallback 候选同 `model_id`，跨身份（含无 v1 binding、旧 binding 冲突）**409 NEEDS_INDEX_REBUILD**；`EmbeddingIdentity` 增 `index_model_id/state/migration`：无 binding `preserved=false`/`NO_EXISTING_BINDING`/`NOT_PERFORMED`（不假称可迁移）；匹配 `preserved=true`/`PRESERVED`/`NOT_REQUIRED`。旧 v1 读写/CAS/epoch/重启无损。Rust `validate_request`（ModelId ≤160+pattern、fallback ≤8、未知字段/类型）与 schema/TS DTO 严格一致，48 共享 fixtures 同批 Rust/Python/Node 校验；422 `MODEL_RESOLVE_REQUEST_INVALID`。
- **② P19**：新只读 Tauri/CoreOperation **`model_providers_list`** 与 **`model_provider_resolve`**（严格白名单；缺/非法/额外键 route 阶段拒绝、0 HTTP；`core-command.schema.json`/生成 `core-contract.ts` 同步）；捕获真实 registry/6 路线/3 拒绝响应由生成 DTO 校验；`readiness.classification` 明确区分 `REGISTERED` / `SDK_NOT_INSTALLED`（或 `SDK_NOT_APPLICABLE`）/ `NOT_WIRED`（或 `EXISTING_CHANNEL_NOT_WIRED`）/ `NOT_GRANTED`，全部 `invoked=false/real_calls=0`。`legacy_configuration` 只读既有 v1 的 binding/credential boolean/权限门（answer→machine.answer、embedding→search.semantic；其余 `NO_KNOWN_GATE`），不暴露 credential_ref/endpoint/密钥、不建第二配置库；读失败 503 fail-closed。**document_check/embedding/speech 与旧用途执行仍 NOT_WIRED（不冒接线）**。
- **③ Cherry 8+1**：`catalog.source_files` 8 个真实上游路径；第 9 个 `upstream/providers.json` 单列 `local_duplicates`（`local_duplicate_of:"data/providers.json"`、同 blob/SHA、不计 upstream）；NOTICE 明文历史价格资料≠实时价格、官方链接只作溯源≠API 密钥/凭据；registry 无价格/密钥/授权；SDK 全部 `installed=false`，真实模型未调用。
- **④ 索引状态修复**：清理旧 R3“未提交/进行中/未计入/待补”等冲突；保留 R2/R3 提交/封存身份与历史读数；无私有 intake 链接、无本地 ignored 路径、无本机绝对路径、无原始日志/凭据。`check_document_authority.py` PASS；链接/脱敏扫描 PASS；`check_authority_sha_consistency.py` 仍 3 条既有分支级 FAIL（未绕过）。
- **⑤ P05**：新 `public-research-p05.schema.json`（约 32 defs）+ 生成器 + 生成 `public-research-p05.ts`（严格 DTO）+ 98 契约例；R3 egress schema/91 例未动；Tauri 7 命令核对齐全（未改 Tauri 代码）：`public_research_egress_grant/revoke/search/read/list/cancel/materialize`；search 缺/非法 grant 仍 route 阶段拒绝、不可绕过；旧 read/list/cancel/materialize 与 cached replay 保留；真实 Core 证据 13 passed + 真实进程无 grant/过期/撤销 403、旧 list 200。**DOT 授权 UI 联动仍未做**（前端仍发旧 body → `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`；8 项 DOT 待办见本地 R4-P05 报告）。
- **最终有效回执（dev `da285d1a` 干净树）**：`dsh-r4-final-01-domain` **34 passed**；`-02-api` **29 passed / 1 ignored**；`-03-pytest` **412 passed**；`-04-tauri` **171 passed / 1 ignored**；`-05-build` 规范 release exe `9f8d5de4…` 28,116,992 B；`-06b-realcore` 真实 release Core 进程 **26/26 steps PASS**（嵌入身份/回退 409/无 binding preserved=false、P19 四态+legacy、请求边界 422、v1 binding 匹配/冲突、P05 撤销/过期/旧 list、重启 v1 配置逐字节一致）；3 生成器 `--check`、vNext 契约、文档权威/链接扫描全 PASS。分支级 `check_authority_sha_consistency.py` 仍 FAIL（既有）。B02–B13 旧切片未在 R4 重跑（旧回执不移签）；真实模型/SDK/外网/真实 Tauri 窗口/原生宿主/云 CI/Owner 验收未验。
- **代码提交与封存文档 identity 分列**：R4 代码提交 dev `da285d1a`（tree `dfca5bb5`）/ clean `45b346aa`（tree `a3d70bc1`）；R4 回执/文档收尾 dev `ba8bc858` → `92620a0a`（tree `72730817`，dev 文档最终 HEAD），clean 文档同步 `f255cb45`（tree `3b299fb8`，clean 最终 HEAD；相对 `692be2cd` 35 个非证据路径、0 个 `workspace/intake`，含 4 份 `docs/current` 公开文档）。R4 回执绑定代码提交；封存 ZIP 是 clean 最终文档态的脱敏派生副本（`R4-PUBLIC-DELTA-MANIFEST.json` 登记原/脱敏 hash），**文档封存 identity 不是代码 source commit**，两者不互相移签。
- **封存（按 SEAL-MANIFEST 与 SHA256SUMS 实际读数）**：R3 原封存不动（public 137 文件 SHA `763be598…`、evidence 150 文件 SHA `324c154a…`；R3 完整副本未重建，仅记录引用/哈希）。R4 仅做**增量 delta**（不重建完整副本）：仅 R4 clean 相对 `692be2cd` 的 35 个非证据路径与 R4 新增报告脱敏副本，输出到本地 ignored 封存目录 `20261225-dsh-backend-r4-delta`，`status=PASS`：
  - `dsh-20261225-r4-public-delta.zip`：35 文件（36 成员）、1,379,696 B、SHA-256 `7702ee88f8cd739096c7761fa42ee163731edda601f91900cdd9910b736715e5`；
  - `dsh-20261225-r4-sanitized-evidence-delta.zip`：9 文件（10 成员）、62,926 B、SHA-256 `b57f29bfd2cb59d0644ef9f3d08075111badd5495ff751d852b137af179668c9`（仅 R4 新增报告/清单脱敏副本，不含 R3 全量证据与 raw logs）；
  - `SEAL-MANIFEST.json` SHA-256 `4192771154ba4c8abce48cde392dbd671034bc6aefa16d95d46b718d4cce71ff`；清单记录 `machine_path_leftovers=0`、`secret_hits=0`、`r3_full_seal_not_rebuilt=true`。字节/SHA 以该目录 `SEAL-MANIFEST.json`/`SHA256SUMS` 与 `MERGE-PACKAGING.md` 为准；原日志留本地，不随公开包发布。

<a id="r41"></a>
## 9. R4.1 最终状态（2026-12-26；已完成、已提交、已定向复跑）

- **身份/基线**：R4.1 基于 R4 冻结与 cloud `3064e70c`（能力聚焦与 AI 资产授权 UI；13 文件与远端相同，未改 UI）→ 基线 dev `5e671eef`（tree `62a8f02c`）/ clean `77365362`（tree `803161b0`）。R4.1 代码提交 dev **`c94f4436`**（tree `88a96f7a`）/ clean 代码 **`438b3f1f`**（tree `11f112e5`；相对 `77365362` 改 **33 个非证据路径**、0 个 `workspace/intake`；非 workspace 与 dev `c94f4436` 一致）；其后仅回执/文档提交。R3/R4 历史回执与封存（R3 `763be598…`/`324c154a…`；R4 delta `7702ee88…`/`b57f29bf…`）未改；未 push、未合 main、未发布；未新增 HTTP 路由（仍 190）、未建第二配置库/新表。
- **① P05 合同边界（PASS）**：两个 schema 的 `EgressQueryText`/`EgressPurpose` 移除可匹配控制符的 `\S`，显式拒绝 C0/C1（U+0000–U+001F、U+007F–U+009F）、lone surrogate（`\ud800-\udfff`）与非法 UTF-8/Unicode 边界，首/中/尾位置同义；保留 query 合法首尾空格（trim 后非空）、purpose 必须等于 trim；`x-aaos-max-utf8-bytes`（query 4000 / purpose 128）与 `x-aaos-well-formed-unicode` 由生成 TS validator 显式执行（JSON Schema maxLength 只数码点）；生成器 `--check` 绿。Rust `Request::validate`/`valid_purpose` 与 Tauri preflight 原已按控制符/bytes 严格，未放宽；补 Tauri 单测。**旧 `PublicResearchEgressRefusal` 19→34 码**（R206 search ∪ R275 grant ∪ R276 revoke 的真实并集，含 `workspace_identity_or_restore_changed`/`workspace_read_unavailable`/`public_query_bounds`），是 `P05RefusalReasonCode` **49 码**的严格子集；P05 七路由用 49 码，read/list/cancel/materialize 专属拒绝仅由 P05 覆盖；未知 reason 一律 DTO fail-closed；旧历史/失败读回 reason（如 `public_query_egress_not_admitted`、publication-time、`public_research_*`）保持自由字符串可读。**实测纠正**：非法 purpose 在 HTTP search 先被 `Request::validate` 返回 `422 public_query_bounds`，`public_query_egress_purpose_invalid` 保留为 domain 防御码（49/34 集合内，已写入描述/合同/测试）。RED：Node 214 例 109 unsafe ACCEPT；GREEN：**214/214 AGREE**、Python 独立 200 例 0 边界分歧（12 例纯 Draft 不强制 x-aaos，生成 DTO/扩展校验强制）；真实 Core `public_research_egress` **14 passed**（含合法空格 200、NUL/C0/C1/lone surrogate 拒绝、128/129B、1000/1001 chars、4000/4001B；raw lone surrogate search 为 Axum 400 plain、grant 422 既有包装，不伪造 envelope）；Tauri 全量含 P05 4 单测通过。
- **② P19 只读零写入（PASS）**：`model_providers.rs` 改走 `config::read_only`；旧 v1 `GET model-configuration` 主动初始化行为不变。fresh DB：`GET /api/v1/model-providers` 200 零写；有效 resolve（answer/embedding/speech/未知模型/跨身份 fallback）→ **503 `MODEL_CONFIGURATION_UNAVAILABLE`**，`total_changes`、identity、`workspace_meta`、`capability_settings`、`jobs`、`job_attempts`、`review_events`、`knowledge` 增量全 0；非法请求 422 零写；旧 v1 GET 恰好初始化 1 个 identity 后，正常 P19 GET/resolve、未知/权限拒绝、gate 读取（含失败 503）均零写；未知/权限拒绝不创建记录。真实 Core 进程探针 fresh DB 三读数相符（见下）。
- **③ Embedding 完整身份（PASS）**：`EmbeddingIdentity` 增 `index_persisted:false`、`dimension:"UNKNOWN"`、`model_version:"UNVERIFIED"`、`identity_basis:"FULL_V1_IDENTITY_MATCH"|"NO_V1_BINDING"`；`state` 仍 `PRESERVED|NO_EXISTING_BINDING`。仅当**两 lane 所有既有 v1 embedding binding** 都完整证明 `model=text-embedding-qwen3-embedding-0.6b`、`provider=lmstudio`、`protocol=openai`、`endpoint=http://127.0.0.1:1234/v1`、`credential_ref=null`（依据 `semantic_ranking.py` BASE `http://127.0.0.1:1234` + `/v1/embeddings` 与 `semantic.rs` 固定身份）才 `preserved=true`；无 binding → `preserved=false/NO_EXISTING_BINDING/NOT_PERFORMED`；同名但 protocol=ollama、https/异端口/无 `/v1`/`[::1]`、credential 非空、两 lane 任一不匹配、主或任一 fallback 跨身份 → **409 `NEEDS_INDEX_REBUILD`**（合成同名异 provider 的 fallback 由领域测试覆盖）；拒绝后旧 v1 配置读回不变；readiness 仍 `NOT_GRANTED`/未接线/0 调用/`installed=false`；不声称持久向量索引迁移成功。真实 Core 进程实测 ollama/9999 port/no-v1 → 409，完整匹配 → 200 preserved=true，匹配后跨身份 fallback → 409。
- **④ Cherry NOTICE / 8+1（PASS）**：`catalog.source_files` **8 真实上游路径** + `local_duplicates[0]`（`upstream/providers.json` = `data/providers.json` 同 blob `b8c915da…`/SHA 的本地重复派生别名，不计 upstream）+ LICENSE 单独 vendored；上游文件字节未改、blob/许可校验保留、AGPL 应用不迁。NOTICE/generator/registry 措辞已修：raw upstream 含历史公开 price 记录（models 603、provider-models 1565）与 endpoint/documentation URL（providers baseUrl 125、apiKey 字段为公开 URL 非密钥、docs 70），**运行时快照不采纳价格/endpoint/文档 URL、不声明实时价格/费用、无个人凭据、不发起请求；官方链接仅溯源不是密钥/授权**。
- **⑤ Provenance（PASS）**：`config/provenance/oss-reuse-crosswalk.json` 的私有 intake 报告/本机 run-artifact 路径 → 公开验收索引 `#b10` 锚点 + `public_evidence_hashes`/`public_acceptance_index` 哈希标记；`artifact_root.published=false`、`private_evidence_published=false`；原报告/日志不上传；745 记录/369 池/输出 portable digests/generator/inputs 哈希不变；ledger `current_crosswalk` 与 resource-catalog 无需再生；`test_oss_reuse_artifact_manifest` **25 passed**（新增公开指针/无私有路径/哈希自洽/control，旧断言保留）；B10 节文本更新后 `section_sha256_recorded` 已重算；旧 `audit_20261112`/历史归档保留。
- **⑥ 索引/DOT 交接（PASS）**：本页清理 R4/R4.1 旧状态冲突；新增 [AAOS-DSH-R41-P05-P19-HANDOFF.md](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/5d9c5d88d2575825c46e3faafa262355d3621783/docs/current/AAOS-DSH-R41-P05-P19-HANDOFF.md)（9 命令= P05 7 + P19 2、payload/response/schema/DTO/生成器、三层错误码、grant→search 顺序、旧历史只读、撤销/过期/迟回、fail-closed、真实错误例夹具、DOT 待办）；`core-command`/`CoreOperation`/Tauri route 白名单 9 命令核对无漂移；R4.1 当时未改 UI，其后 `f9b53c69` 已把 P05 单次授权/撤回与 P19 只读目录/计划预览接入正式前端（使用生成 DTO；旧前端 fail-closed 不再适用），最终同版复验见唯一执行记录。仍不声称真实模型已执行。
- **最终有效回执（dev `c94f4436` 干净树）**：`dsh-r41-final-01-domain` **35 passed**（model_provider 13、model_configuration 7、public_research_runs 15）；`-02-api` **32 passed / 1 ignored**（model_provider_api 6+1 ignored、egress 14、model_config 1、public_research_api 6、research_state 2、capability_withdrawal_jobs 3）；`-03-pytest` **791 passed**（16 文件：model/egress/P05/examples/bulk/route/number/verification/docs 5/provenance 3）；`-04-tauri` **172 passed / 1 ignored**（含 P19 2、P05 4、benchmark 2）；`-05-build` release exe `68aac600ebb5ca59aee88672158c6fa4ee6369c26dbe0cdbdd699d92154d5d4d`，28,144,128 B；`-06-realcore` 真实 release Core 进程 **29/29 steps PASS**（fresh DB identity 0/零写/503、初始化后读零写、embedding 无 binding/完整匹配/ollama/9999/no-v1/跨身份 fallback 409、P05 NUL/C0/C1 拒绝、合法空格 grant 201、无 grant 403、revoke 403、旧 list 200、过期 403）。生成器 `--check`（3 个）、`check_vnext_contracts.py`、`check_document_authority.py`、链接/脱敏扫描、`git diff --check` 全 PASS。独立审计 `r41-audit` 复验 6/6 PASS，无绕过/伪造/放宽。分支级 `check_authority_sha_consistency.py` 仍 3 条既有 FAIL（未绕过）。
- **未验/边界**：真实模型/SDK/公网/付费未调用（按任务禁止；SDK installed=false、real_calls=0、NOT_WIRED/NOT_GRANTED）；无真实 Tauri 窗口/安装版/云 CI/Owner 验收；未重跑无关旧 B02–B13（旧回执不移签）；纯 Draft 2020-12 的 Python 校验器不强制 `x-aaos-*` 扩展（消费者须用生成 DTO 或扩展校验器）；无持久向量索引迁移/重建；R4.1 仅增量 delta 封存（不重建 R3/R4 完整副本；见 `MERGE-PACKAGING.md` 与本地 SEAL-MANIFEST）。
