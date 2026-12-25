# AAOS · DSH 非界面接管交付（2026-12-25）

> 给 DOT / MUSE 与后续接手者的**单页入口**。先看本页，再按表进入专项证据；不要只读专项摘要就宣称验收。
> **第一轮代码提交**：`31f0480b284fea3550b9928dca4e5d35b704faa3`（tree `033fa71bf73512a4c25f93202089e8fe26b09c4d`）；证据提交 `f066be4d`。**第二轮（SUP-045 合并后）**：`398a1eeb` 合并 `integration/aaos-current` `6f32dc8b`，代码/文档提交 **`34bbe6e66ef0494d8960c04a68cade05b925fc1f`**（tree `ff9d647f9e1d30a9d982ef08523dace6b5d2f7d8`）；保留 `31f0480b`/`f066be4d`。分支 `work/aaos-dsh-backend-20261225`；**未 push、未合并 main、未发布**。第一轮最终回执 [FINAL-VERIFICATION.md](FINAL-VERIFICATION.md)；**第二轮最终回执 [R2-FINAL-VERIFICATION.md](R2-FINAL-VERIFICATION.md)**；可合流/封存见 [MERGE-PACKAGING.md](MERGE-PACKAGING.md)。

> **第二轮新增（2026-12-25 深夜，基于 SUP-045 双线实施）**：B01 在跑 Job 撤回/提交围栏/事务竞态/每次外发 egress grant；B04 正式 JSON Schema/OpenAPI/有限 Tauri 命令/同源 DTO/盲评备份恢复；B05 真实 Obsidian 双回+增量+冲突 219/219 并修 worker-less R14；B06 F09 可复算单摆实验；B07 并入 DOT 未提交 SRT 协议补丁 + DOT 资产清单 helper/真机 handoff；B08 typed extension manifest 只读注册表；B09 MCP 2 个 typed 只读工具 + 真实 Core 读回；B10 供应链台账 79→83、crosswalk manifest 再生、文档门禁 PASS；B11 Core 构建/生命周期与 B13 七角色真实后端旅程；B04/B05/B06/B08/B09 的合同/测试见各专项报告，总计最终 `Cargo 166+Tauri 2`、`pytest 363` 通过。真实模型/真机/原生宿主/手机视觉仍为具体未验或阻断（见 [R2-FINAL-VERIFICATION.md](R2-FINAL-VERIFICATION.md) §3）。

> **第三轮（R3，2026-12-26 凌晨）**：保留 `2842f53f`，合并最新 `integration/aaos-current` **`9b8fef0b`**，按 `0ecadc66` vs `9b8fef0b` 精确重放 **112 个安全非证据路径**，不覆盖 SUP-045 权威/DOT 最新前端（远端 26 文件与 `9b8fef0b` 相同）；R3 代码提交 **`a831d861`**，clean 代码 **`b1db29fb`** / 最终 HEAD **`df6754f2`**（vs `9b8fef0b` 137 非证据路径，0 个 `workspace/intake`）。完成：`docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md` 公开验收索引（6 公开文件 24 私有路径字符串→23 公开链接，原日志留本地）；公网研究外发授权消费端（schema/DTO + Tauri `public_research_egress_grant`/`public_research_egress_revoke` + search 前置校验）；MIT Cherry provider-registry 0.11.3 许可合规快照（6 provider/10 model/7 purpose）+ 统一 resolver/显式 fallback（**执行接线 NOT_WIRED，SDK 全部未装未调用**）。最终回执 [R3-FINAL-VERIFICATION.md](R3-FINAL-VERIFICATION.md)；公开索引 [AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md](../../docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md)；未改 UI、未发布、未合 main。

> **第四轮（R4，2026-12-26 凌晨）**：基于 R3 冻结 `9c677ebd`/`df6754f2`（原 R3 证据不重建，seal 哈希未变），增量合并 DOT 前端 `19647549`；R4 代码 **`da285d1a`**，clean 代码 **`45b346aa`**（相对 R3+19647549 基线 `692be2cd` 33 个非证据路径；0 个 `workspace/intake`；DOT 13 文件与远端相同）。完成：embedding 实际索引身份/主与回退同身份/无 binding 不假称可迁移（409 `NEEDS_INDEX_REBUILD`）、Rust↔schema/TS 请求边界严格一致（48 共享负例）；P19 两个只读 Tauri/CoreOperation `model_providers_list`/`model_provider_resolve` + 四态 `readiness` + `legacy_configuration` 只读统一；Cherry MIT **8 上游 + 第 9 本地重复派生** 登记/NOTICE（历史价格≠实时价、链接≠密钥）；公开索引旧状态冲突清理；P05 完整生成合同（32 defs/98 例）与 7 个有限 Tauri 命令核对。真实模型/SDK **未安装、未调用**；`document_check`/embedding/语音/旧用途执行仍 **NOT_WIRED**；DOT 授权 UI 尚未联动。最终回执 [R4-FINAL-VERIFICATION.md](R4-FINAL-VERIFICATION.md)；报告 [R4-MODEL-P19.md](R4-MODEL-P19.md)、[R4-P05-EGRESS-CONTRACT.md](R4-P05-EGRESS-CONTRACT.md)、[R4-PUBLIC-INDEX-REPAIR.md](R4-PUBLIC-INDEX-REPAIR.md)。

> **第四轮 R4.1（2026-12-26 凌晨）**：保留 R3/R4 旧回执与封存（不重建完整副本）；增量合并 cloud `3064e70c`（基线 dev `5e671eef` / clean `77365362`）。R4.1 代码 dev **`c94f4436`** / clean **`438b3f1f`**（相对 `77365362` 33 个非证据路径；0 workspace）。修复：P05 schema/生成 DTO 控制符·lone surrogate·UTF-8 字节边界与 Rust/Tauri 同义、旧 egress refusal 19→34/P05 49；P19 改 `read_only`（fresh DB resolve 503 零写）、embedding 仅完整 v1 身份匹配才 preserved（异协议/异 endpoint/两 lane/fallback → 409）；Cherry NOTICE 8+1/历史价格与链接措辞；crosswalk 私有路径→公开验收索引+哈希标记（745 记录不变）。clean 最终 **`8dd77f2d`**（docs 收尾；dev `190e0d7c`）；R4.1 增量 delta 封存 `.project-local/sealed/20261225-dsh-backend-r41-delta/`（public 33 文件 SHA `e59ed520…`、evidence delta 11 文件 SHA `35ed52d4…`；R3/R4 原封存未改）。最终回执 [R41-FINAL-VERIFICATION.md](R41-FINAL-VERIFICATION.md)；DOT 交接 [AAOS-DSH-R41-P05-P19-HANDOFF.md](../../docs/current/AAOS-DSH-R41-P05-P19-HANDOFF.md)。未调真实模型/SDK/公网；执行仍 NOT_WIRED；DOT 授权 UI 未联动；未 push/未合 main/未发布。

## 1. 一句话结论

本轮把 **能力设置未知即拒（fail-closed）**、**FSRS 写者隔离的现源码纠偏与真实回归证据**、**手机 SUP-044 共享资产权威合同**、**未见任务盲评 BenchmarkCase/Trial 的最小真实记录层** 落到可运行代码并取得绑定提交的 `LOCAL_PASS`；同时复核了 B02/B03 的固定原件/学习/课堂核心路径与 B10 治理门禁。

**第二轮后仍未完成整个 B00–B14 项目**：真实模型/真人盲评/真机/正式 Tauri Windows 宿主/手机 6 视觉槽/七职业同候选前端联动仍为具体未验或阻断；B05 只完成 Obsidian 文件格式纵切、B06 只完成 F09 单摆、B08 只完成只读 manifest、B09 MCP stdio 未验、B11 原生宿主未建（前端缺 Radix Select、Tauri 离线缺 serde_json）。`B10` 的 12-18 既有 OSS manifest 红已修，`check_document_authority` 已 PASS。逐项状态以 [04-TASK-MATRIX.csv](04-TASK-MATRIX.csv) 为准（**无 PENDING_RECHECK**；每项给实际 slice/读数/具体剩余）。

## 2. 本轮实际交付（按专项）

| 项 | 实际完成与核心文件 | 关键读数 / 边界 |
| --- | --- | --- |
| **B01 权限 fail-closed** | `crates/archeaxis-api/src/capabilities.rs`：`refusal()` 不再在设置不可读时放行；`capability_record()` 不可读时 `enabled:false, enabled_known:false`；list 顶层加 `enabled_known`，只统计已记录 disable（T3 也计入）；新增 `crates/archeaxis-api/tests/capability_fail_closed.rs`、逐路径审计 [B01-EXECUTION-PATH-PERMISSION-AUDIT.md](B01-EXECUTION-PATH-PERMISSION-AUDIT.md)。 | 503 `AAK-CAP-002`（`capability_state:"UNKNOWN"`, `retryable:true`）与既有 disabled 409 区分；真实 HTTP：machine answer/course general/job claim 在设置不可读时**不启动 worker、不写 claim/task/staging**。`dsh-final-01-capability` 58 passed。审计残余 R2–R8（在跑不中止、预写 claim/journal、public research 无每查询外发同意等）明确未修。 |
| **B01 FSRS 写者隔离** | 现源码 `crates/archeaxis-api/src/lib.rs::record_stateful_review` 已是三段式（短读快照→writer 外调度→短事务 basis 校验），**旧文档“在 with_store 内等 FSRS”失实**；纠正 `docs/architecture/CURRENT_ARCHITECTURE.md`、`docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`；新增 `crates/archeaxis-api/tests/contract_review_writer_isolation.rs`；更新 `contract_review_cost.rs` 注释（断言保留）。 | `dsh-final-02-fsrs`：慢 synthetic worker 3000ms 时 review≈3.12s，独立 knowledge/import 写 1.15/2.91ms，总 4.07ms；并发同前态 **一个 201、另一个 409 `schedule basis conflict`**，事件数 1；同 `client_event_id` 重放 200 无新事件；负对照（占住 writer 时队列写等待≈900ms）成立。详见 [B01-FSRS-WRITER-ISOLATION.md](B01-FSRS-WRITER-ISOLATION.md)。 |
| **B02/B03 复核** | 未改产品代码；按当前源码复核并留真实读数：[B02-B03-EVIDENCE.md](B02-B03-EVIDENCE.md)。 | 最终树实跑选出 `dsh-final-04a` 29 passed（ODS 旧格 7、固定读位 2、受保护恢复 4、V1/V2 重做 1、学习状态 8、工作状态 6、DeepTutor 合成旅程 1）+ `dsh-final-04b` mobile example 7 passed（SRT 同文#2/时间/双版本/冷启/拒绝码）以及 `dsh-final-01` 的 `contract_general_course` 8。**历史 Windows A4 安装态“四路径”未重跑（U）；7/30 日真人延迟未做。** |
| **B04 未见任务盲评** | 新增 `crates/archeaxis-domain/src/benchmark.rs`（BenchmarkCase/Trial/结果/人工评审/惰性三表+触发器）、`crates/archeaxis-api/src/runtime/benchmark_api.rs`（4 路径/6 方法，只 create/read/plan，**无结果写入路由**）、`crates/archeaxis-domain/tests/blind_benchmark.rs`、`crates/archeaxis-api/tests/blind_benchmark_api.rs`；合同 [B04-BLIND-BENCHMARK-CONTRACT.md](B04-BLIND-BENCHMARK-CONTRACT.md)、schema [B04-benchmark-contract.schema.json](B04-benchmark-contract.schema.json)、[B04-TEST-EVIDENCE.md](B04-TEST-EVIDENCE.md)。 | 四臂 `none|approved|withdrawn|updated` 冻结、grant/asset 快照复用现有 `asset_context_grant::admit`、撤权/过期/换版/旧 epoch 迟回拒绝、只读/触发器、human-only 建案/规划、旧 `run_retest` 不改。`dsh-final-03b` 7 passed、`03c` 1 passed。**真实模型 `NOT_INVOKED`、真人盲评 `NOT_EXECUTED`、归档纳入未做**（惰性表未进 SCHEMA_VERSION/EXPORT_TABLES）。 |
| **B04 旧 run_retest 测试纠偏** | 只改 `crates/archeaxis-api/tests/contract_machine_retest.rs`：按 R19c（`ad59bd89`）真实权限语义补 `context_grant` 夹具，更新 2 个过期期望（未知知识无 grant→403 非披露；deprecated 后 replay→403，历史经 GET 只读），**产品代码未改**；证据 [B04-RETEST-CONTRACT-EVIDENCE.md](B04-RETEST-CONTRACT-EVIDENCE.md)。 | 基线 6 failed/3 passed → 最终 `dsh-final-03a` **9/9 passed**；原题/显式模型/lineage 严格断言保留。HTTP 合同 R8/R11 已同步当前 `context_grant` 与 replay 语义。 |
| **B07 手机 SUP-044** | `mobile/server.mjs` 删除旧 SUP-042/r6 归档硬编码，改由 `mobile/authority.mjs` 校验：当前 UI 权威（SUP-044/decision/version/entry）、活动指针、UI 合同、源索引 SHA、批准底图（1,753,871B/SHA/1672×941 PNG）、共享 `AAOS-2.svg`、`mobile/assets.manifest.json` 的 6 视觉槽（路径限定 `mobile/assets/`、字节数/SHA/WebP、防符号链接越界）与固定路由。新增 `mobile/check-authority.mjs`、合同 [docs/current/AAOS-MOBILE-ASSET-CONTRACT.md](../../../docs/current/AAOS-MOBILE-ASSET-CONTRACT.md)、交接 [mobile/DOT-20261225-SUP044.md](../../../mobile/DOT-20261225-SUP044.md)、[B07-MOBILE-SUP044-ASSET-AUTHORITY.md](B07-MOBILE-SUP044-ASSET-AUTHORITY.md)。 | `dsh-final-07-static`：`check-authority` **20/20 PASS**；`verify_ui_authority` exit 0；lifecycle **6/6**；`node mobile/server.mjs` 与 `--portable` 因 `MOBILE_VISUALS_PENDING` **按设计 exit 1**（不再读 r6/旧 HTML）。`dsh-final-07b-mobile`：`check-desk`、`check-protocol` PASS。**等 DOT/MUSE**：在 `mobile/assets/` 提供 `sea/night/arch/wave/leaf/city` 六张 WebP 并填 `assets.manifest.json`（字段/映射见合同），之后 `check.mjs`/`check-portable.mjs` 才能跑；视觉/真机/系统分享未验。 |
| **B10 治理 / 供应链** | 未改 `SUPPLY_CHAIN_LEDGER.json` 或生成件；提交机器可读提案 [B10-SUPPLY-CHAIN-SUPPLEMENT.json](B10-SUPPLY-CHAIN-SUPPLEMENT.json) 与报告 [B10-SUPPLY-CHAIN-AND-GOVERNANCE.md](B10-SUPPLY-CHAIN-AND-GOVERNANCE.md)：C058 改（Radix Select 2.3.8 + Floating UI 传递）、新增 C059 react-colorful 5.8.0 vendored、C060 LiquiKit GlassControls 本地适配（`78ade0b9`）、C061 Floating UI、C062 Motion 14.6.0；若合并 79→83 行、CURRENT 23→27，**不增任何 CAP/F/535/26 计数**，但须同步再生 crosswalk manifest 与 `resource-catalog.ts`。 | `dsh-final-05-pytest`：5 治理文件 + 台账 schema + resource catalog + route inventory + verification map + MCP = **207 passed / 0 failed / 0 skipped**。**已知红**：`dsh-final-06-oss-manifest-red` `test_oss_reuse_artifact_manifest.py` **3 failed / 13 passed**（12-18 起 registry 11→23 未再生；`source_consistent=true`，非本轮引入）。**真实缺口**：`frontend/node_modules` 缺 `@radix-ui/react-select`、`@floating-ui/react-dom` 等 10 包；Motion 无受跟踪 MIT 通知。 |
| **B12 追溯** | [B12-TRACEABILITY-EVIDENCE.md](B12-TRACEABILITY-EVIDENCE.md)：源包 4/4 + 研究 ZIP 24/24 bytes/SHA-256/CRC32 实核；132=110 分域（22+40+24+24）+14 补充+8 MUSE，含重复，**不是 132 个依赖/已接能力**；535/16 族/26 未来/23 吸收/79 供应链未增数。 | 未逐篇通读 24 成员长文、未重核官方性；研究记录只作参考，不写实施结果。 |

## 3. DOT / MUSE 需要知道的接口与语义变化

1. **能力列表/详情**：可读路径新增 additive 字段 `enabled_known`（record 与 list 顶层）；`enabled` 在设置不可读时变为 `false`（并带 `enabled_known:false`、`UNKNOWN:` basis）；执行路径返回 `503` JSON `{schema:"archeaxis.capability-refusal/v1", code:"AAK-CAP-002", capability, capability_state:"UNKNOWN", retryable:true, ...}`；既有 disabled `409` 文本保留。见 [B01 审计](B01-EXECUTION-PATH-PERMISSION-AUDIT.md) 与 HTTP 合同 §Capability registry。
2. **机器回答/复测**：R19c 起 `POST /api/v1/machine/answers` 与 `/machine/retests` **需要当前 `context_grant`**（retest 还保留原题/模型/lineage 约束）；未知知识无 grant 为 `403` 非披露；历史回执读 `GET /api/v1/machine/tasks/{id}`。DOT 现有调用若没带 grant 需按 R19c 接入（旧 retest 测试已因此更新）。
3. **新 B04 路由（仅 DSH 提供，等 DOT 消费）**：`GET/POST /api/v1/machine/benchmark-cases`、`GET /api/v1/machine/benchmark-cases/:case_id`、`GET/POST /api/v1/machine/benchmark-trials`、`GET /api/v1/machine/benchmark-trials/:trial_id`。POST 仅 human；目前**没有结果写入路由**，真实模型调用/评分结果明确未实现，勿在 UI 显示为已运行。合同见 [B04-BLIND-BENCHMARK-CONTRACT.md](B04-BLIND-BENCHMARK-CONTRACT.md)。
4. **手机资产**：`mobile/assets.manifest.json` 的 6 视觉槽待 DOT/MUSE；`authority`/`brand` 是 DSH pin，视觉交接只改 `visuals`（与 `mobile/assets/*.webp`）；不得把旧 r6/tide 图或占位图放入。补齐后 `node mobile/check-authority.mjs` 应转 `DOT_MUSE_VISUALS_PRESENT`，再跑 `check.mjs`/`check-portable.mjs`。
5. **前端依赖缺口**：Radix Select/Floating UI 的源码与 lock 有，但主检出 `frontend/node_modules` 缺 10 个包，导致 4 个前端测试套件无法执行（见 `B02-B03-EVIDENCE.md`、B10 报告）；归 DOT/安装授权处理，DSH 未安装。

## 4. 验证与复跑

- 最终有效回执与命令清单：[FINAL-VERIFICATION.md](FINAL-VERIFICATION.md)（绑定 `31f0480b`；`dsh-final-01…07b`）。原始日志/execution.json 在 [evidence-final/](evidence-final/)；开发期 35+ 个并发 run 日志在 [evidence/](evidence/)（均为 `INVALIDATED`，仅作过程/失败证据，不作最终通过）。
- 文档/静态门禁：`verify_ui_authority.py` exit 0；`check_document_authority.py` 仍为基线 3 条既有 drift（exit 1，见 FINAL-VERIFICATION §2）；`rustfmt --check` 对全部改动 Rust 文件通过；Node `--check` 通过；JSON 可解析。
- 已知红与未验项：见 FINAL-VERIFICATION §2/§3 与各专项证据的“未验/残余”。

## 5. 回滚与边界

- **代码回滚**：`git revert 31f0480b`（以及后续仅文档/证据提交）；无数据库 schema 变更/无真实库迁移，无运行时数据破坏。惰性 `benchmark_*` 表仅在新路由创建时建立，回滚代码后旧库不受影响（但也未纳入备份/导出，故不能称完整数据能力）。
- **未推送/未合并**：本地分支 `work/aaos-dsh-backend-20261225`，无 remote 分支，无标签/发布/Green 改动；合并需 Owner 明确授权与共享 base/review。
- **未改**：`frontend/src` 视觉源、`mobile/app.js|app.css|index.html|sw.js|portable.mjs`、真实数据库、任务包原字节（保存在 `.project-local/inbox/`，不进 Git）、其他两个 DOT/MUSE 工作树、真实模型/设备/网络付费服务。
- **未保留/需后续**：B04 的 `benchmark_*` 未进 `SCHEMA_VERSION`/`EXPORT_TABLES`；未做真实模型结果写入器与真人盲评；DOT 的 6 手机视觉；B10 的 ledger/crosswalk 合并与既有红；B08/B09/B11/B05/B06/B13。

## 6. 文件索引

| 文档 | 内容 |
| --- | --- |
| [FINAL-VERIFICATION.md](FINAL-VERIFICATION.md) | 绑定 `31f0480b` 的最终有效回执、已知红、未验项、复跑 |
| [R2-FINAL-VERIFICATION.md](R2-FINAL-VERIFICATION.md) | 绑定 `34bbe6e6` 的第二轮最终 `LOCAL_PASS` 回执、真实未完成/阻断 |
| [R3-FINAL-VERIFICATION.md](R3-FINAL-VERIFICATION.md) | R3 绑定 `a831d861`/clean `b1db29fb` 的最终回执、逐项 PASS/FAIL/未验 |
| [R4-FINAL-VERIFICATION.md](R4-FINAL-VERIFICATION.md) | R4 绑定 `da285d1a`/clean `45b346aa` 的最终回执、逐项 PASS/FAIL/未验 |
| [R41-FINAL-VERIFICATION.md](R41-FINAL-VERIFICATION.md) | R4.1 绑定 `c94f4436`/clean `438b3f1f` 的最终回执、逐项 PASS/FAIL/未验 |
| [R41-P05-CONTRACT.md](R41-P05-CONTRACT.md) · [R41-MODEL-READONLY-IDENTITY.md](R41-MODEL-READONLY-IDENTITY.md) · [R41-PROVENANCE-POINTERS.md](R41-PROVENANCE-POINTERS.md) · [R41-INDEPENDENT-AUDIT.md](R41-INDEPENDENT-AUDIT.md) | R4.1 专项/独立审计私有报告 |
| [R4-MODEL-P19.md](R4-MODEL-P19.md) · [R4-P05-EGRESS-CONTRACT.md](R4-P05-EGRESS-CONTRACT.md) · [R4-PUBLIC-INDEX-REPAIR.md](R4-PUBLIC-INDEX-REPAIR.md) | R4 模型/P19、P05 合同、公开索引状态修复私有报告 |
| [B01-R3-EGRESS-BRIDGE.md](B01-R3-EGRESS-BRIDGE.md) · [R3-MODEL-PROVIDER.md](R3-MODEL-PROVIDER.md) · [R3-DOCS-LINK-REPAIR.md](R3-DOCS-LINK-REPAIR.md) | R3 外发桥接 / 模型 registry+resolver / 死链修复私有报告 |
| [MERGE-PACKAGING.md](MERGE-PACKAGING.md) | 可合流非证据分支（25 路径起点）、公开/脱敏证据独立封存、禁推 raw logs |
| [04-TASK-MATRIX.csv](04-TASK-MATRIX.csv) | B00–B14 本机实际状态（final；`04-MATRIX-20261225-suggested.csv` 是早期草稿） |
| [B00-BASELINE.md](B00-BASELINE.md) | 接管基线/远端锚点/工作树保全/源包校验/基线红 |
| [B01-EXECUTION-PATH-PERMISSION-AUDIT.md](B01-EXECUTION-PATH-PERMISSION-AUDIT.md) | 逐执行路权限/能力/撤权审计与 R2–R8 残余 |
| [B01-FSRS-WRITER-ISOLATION.md](B01-FSRS-WRITER-ISOLATION.md) | FSRS 三段式源码核对、慢 worker/并发/重放/负对照 |
| [B01-R2-WITHDRAWAL-EGRESS.md](B01-R2-WITHDRAWAL-EGRESS.md) | 在跑 Job 撤回/提交围栏/事务竞态/每次外发 egress grant 与限制 |
| [B02-B03-EVIDENCE.md](B02-B03-EVIDENCE.md) | B02/B03 逐测试、逐 run 读数与未验范围 |
| [B04-BLIND-BENCHMARK-CONTRACT.md](B04-BLIND-BENCHMARK-CONTRACT.md) | B04 对象/权限/迟回/真实模型接入点与限制 |
| [B04-TEST-EVIDENCE.md](B04-TEST-EVIDENCE.md) | B04 测试过程（含红灯）与最终读数 |
| [B04-FORMAL-INTERFACES.md](B04-FORMAL-INTERFACES.md) | B04 正式 JSON Schema/OpenAPI/Tauri/DTO/备份恢复 |
| [B04-RETEST-CONTRACT-EVIDENCE.md](B04-RETEST-CONTRACT-EVIDENCE.md) | 旧 run_retest 6 红根因/R19c 语义/夹具纠偏 9/9 |
| [B07-MOBILE-SUP044-ASSET-AUTHORITY.md](B07-MOBILE-SUP044-ASSET-AUTHORITY.md) | 手机 SUP-044 合同、20 用例、fail-closed 与 DOT 待办 |
| [B07-TASK11-PROTOCOL-ASSETS.md](B07-TASK11-PROTOCOL-ASSETS.md) + [B07-DEVICE-ACCEPTANCE-HANDOFF.md](B07-DEVICE-ACCEPTANCE-HANDOFF.md) | 并入的 SRT 协议补丁、资产 helper、真机待验清单 |
| [B10-SUPPLY-CHAIN-AND-GOVERNANCE.md](B10-SUPPLY-CHAIN-AND-GOVERNANCE.md) + [B10-SUPPLY-CHAIN-SUPPLEMENT.json](B10-SUPPLY-CHAIN-SUPPLEMENT.json) | 治理测试、既有红根因、供应链提案/再生命令 |
| [B12-TRACEABILITY-EVIDENCE.md](B12-TRACEABILITY-EVIDENCE.md) | 132/535/16 族/26 未来/23/79 口径与源包实核 |
| [B05-OBSIDIAN-ROUNDTRIP-EVIDENCE.md](B05-OBSIDIAN-ROUNDTRIP-EVIDENCE.md) · [B06-F09-REPRODUCIBLE-EXPERIMENT.md](B06-F09-REPRODUCIBLE-EXPERIMENT.md) · [B08-B09-EXTENSIONS-MCP-CONTRACT.md](B08-B09-EXTENSIONS-MCP-CONTRACT.md) · [B10-R2-SUPPLY-CHAIN-REPAIR.md](B10-R2-SUPPLY-CHAIN-REPAIR.md) · [B11-B13-CORE-RELEASE-AND-SEVEN-ROLE.md](B11-B13-CORE-RELEASE-AND-SEVEN-ROLE.md) | 第二轮各专项真实实现、测试读数、具体剩余 |
| `evidence-final/` | 最终 `LOCAL_PASS` 日志与 execution.json；`evidence/` 过程/红灯证据；`evidence-governance/` B10 可复算材料 |
