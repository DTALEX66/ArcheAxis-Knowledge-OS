# AAOS · DSH 非界面接管交付（2026-12-25）

> 给 DOT / MUSE 与后续接手者的**单页入口**。先看本页，再按表进入专项证据；不要只读专项摘要就宣称验收。
> **代码提交**：`31f0480b284fea3550b9928dca4e5d35b704faa3`（tree `033fa71bf73512a4c25f93202089e8fe26b09c4d`），分支 `work/aaos-dsh-backend-20261225`，基于 `77bb2f9f`（`origin/integration/aaos-current`）。本页及之后新增的证据/交接文档是追加提交，**不改变代码**；未 push、未合并、未发布。最终验证绑定见 [FINAL-VERIFICATION.md](FINAL-VERIFICATION.md)。

## 1. 一句话结论

本轮把 **能力设置未知即拒（fail-closed）**、**FSRS 写者隔离的现源码纠偏与真实回归证据**、**手机 SUP-044 共享资产权威合同**、**未见任务盲评 BenchmarkCase/Trial 的最小真实记录层** 落到可运行代码并取得绑定提交的 `LOCAL_PASS`；同时复核了 B02/B03 的固定原件/学习/课堂核心路径与 B10 治理门禁。

**没有完成整个 B00–B14 项目**：真实模型/真人盲评/真机/正式 Tauri Windows 宿主/七职业同候选联动/B05·B06·B08·B09·B11 全部未完成或仅部分；`B07` 还等 DOT/MUSE 交付 6 个手机视觉槽；`B10` 有一个 12-18 起既有的 OSS reuse manifest 红灯；`B04` 只到“冻结记录 + 授权/迟回合同”，**没有假装跑过真实模型**。逐项状态以 [04-TASK-MATRIX.csv](04-TASK-MATRIX.csv) 为准。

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
| [04-TASK-MATRIX.csv](04-TASK-MATRIX.csv) | B00–B14 本机实际状态（final；`04-MATRIX-20261225-suggested.csv` 是早期草稿） |
| [B00-BASELINE.md](B00-BASELINE.md) | 接管基线/远端锚点/工作树保全/源包校验/基线红 |
| [B01-EXECUTION-PATH-PERMISSION-AUDIT.md](B01-EXECUTION-PATH-PERMISSION-AUDIT.md) | 逐执行路权限/能力/撤权审计与 R2–R8 残余 |
| [B01-FSRS-WRITER-ISOLATION.md](B01-FSRS-WRITER-ISOLATION.md) | FSRS 三段式源码核对、慢 worker/并发/重放/负对照 |
| [B02-B03-EVIDENCE.md](B02-B03-EVIDENCE.md) | B02/B03 逐测试、逐 run 读数与未验范围 |
| [B04-BLIND-BENCHMARK-CONTRACT.md](B04-BLIND-BENCHMARK-CONTRACT.md) | B04 对象/权限/迟回/真实模型接入点与限制 |
| [B04-TEST-EVIDENCE.md](B04-TEST-EVIDENCE.md) | B04 测试过程（含红灯）与最终读数 |
| [B04-RETEST-CONTRACT-EVIDENCE.md](B04-RETEST-CONTRACT-EVIDENCE.md) | 旧 run_retest 6 红根因/R19c 语义/夹具纠偏 9/9 |
| [B07-MOBILE-SUP044-ASSET-AUTHORITY.md](B07-MOBILE-SUP044-ASSET-AUTHORITY.md) | 手机 SUP-044 合同、20 用例、fail-closed 与 DOT 待办 |
| [B10-SUPPLY-CHAIN-AND-GOVERNANCE.md](B10-SUPPLY-CHAIN-AND-GOVERNANCE.md) + [B10-SUPPLY-CHAIN-SUPPLEMENT.json](B10-SUPPLY-CHAIN-SUPPLEMENT.json) | 治理测试、既有红根因、供应链提案/再生命令 |
| [B12-TRACEABILITY-EVIDENCE.md](B12-TRACEABILITY-EVIDENCE.md) | 132/535/16 族/26 未来/23/79 口径与源包实核 |
| `evidence-final/` | 最终 `LOCAL_PASS` 日志与 execution.json；`evidence/` 过程/红灯证据；`evidence-governance/` B10 可复算材料 |
