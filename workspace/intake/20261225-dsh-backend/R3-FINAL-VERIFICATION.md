# 第三轮（R3）最终验证与逐项 PASS/FAIL/未验记录（2026-12-26）

**任务**：保留第二轮 `2842f53f` 成果；基于云端最新 `integration/aaos-current` **`9b8fef0b`** 核对重放 **112 个安全非证据源码差异**；不覆盖 SUP-045 权威与 DOT 最新前端；修复公开文档私有证据死链；补齐公网研究授权消费端（统一 schema/DTO + Tauri 有限 grant 命令）；落实 22:46 模型接入研究（许可合规 provider registry + 统一用途/embedding/文档校验/语音/回退，合成测试不调用真实模型）。**未 push、未合并 main、未发布、未改 UI；DOT 负责授权 UI 及界面联动。**

## 1. 提交身份与历史保全

| 对象 | 提交 / tree | 说明 |
| --- | --- | --- |
| 云端最新基线 | `origin/integration/aaos-current` = **`9b8fef0b`** tree `…` | 含 5 个新提交（R448.3、§40.6 成熟开源优先、R449、分支边界、R450.1 模型配置） |
| 第二轮保留成果 | dev `9c2a4684` / clean **`2842f53f`** tree `182494904793b3036563cd648bcbbf0bb682cf83` | clean 分支 `2842f53f` 仍是当前 clean HEAD 的祖先（`merge-base --is-ancestor` exit 0） |
| 第一轮保留 | `31f0480b` tree `033fa71bf73512a4c25f93202089e8fe26b09c4d`；`f066be4d` tree `18b4868eadac272226a0ed28ceda5c54c18621a6` | 均未被改；R2 的 `34bbe6e6` 等亦保留 |
| **R3 代码/文档提交** | dev **`a831d8618cdc8f927ce7dfd184706f80a721667f`** tree `2fd66c258180d9bedefc3909a7e826eb5e8dab39` | 合并 `9b8fef0b` 后本轮实现提交；其后回执/文档提交 `ae937eb2`（tree `4d1f5289`，workspace-only 回执）；未改产品代码 |
| **R3 可合流 clean 分支** | `work/aaos-dsh-backend-20261225-merge` = 代码 **`b1db29fb4541dafefb706ea5843247e103df8414`** tree `7b059b17c7f27d486967b4e3f38e9f6e28647ae1`；回执文档同步 **`df6754f2`** tree `8a8707a5`（clean 最终 HEAD） | 基于 `9b8fef0b`；**0 个 `workspace/intake` 文件**；非 workspace 文件与 dev `a831d861` 逐文件一致；最终 docs 同步非 workspace 与 dev `ae937eb2` 一致 |

**112 差异重放核对**：
- 合并 `9b8fef0b` 后、R3 改动前，clean `0ecadc66` 相对 `9b8fef0b` 恰为 **112 个非证据路径**（与 R2 的 112 路径集一致；清单保存在本地 `.project-local/runs/be268a2d33/r3-replay/`，不入公开）。
- R3 后 clean `b1db29fb`/`df6754f2` 相对 `9b8fef0b` 为 **137 个非证据路径** = 112 重放 + 25 个 R3 新增路径（另 15 个既有路径被 R3 修改）；`workspace/intake` 0 个。
- 云端 `6f32dc8b..9b8fef0b` 改动的 **26 个文件**在 clean 分支与 `9b8fef0b` 逐文件相同（`git diff 9b8fef0b..HEAD -- <26 paths>` 空）；`AGENTS.md`/`AUTHORITY.md`/`PROJECT_CURRENT.md`/SUP-045 决定/活动指针/UI 权威等 `9b8fef0b` 版均未被覆盖；**DOT 最新前端 26 文件 0 改动**。
- 未改 `frontend/src` 的 UI 组件/样式；`frontend/src/api/generated/core-contract.ts` 仅由生成器随新增 Tauri 命令更新（共享生成绑定，非 UI 逻辑）。

## 2. 先修：公开文档私有证据死链 → 脱敏公开验收索引

**实测口径**（用户口径“4 份文档 19 处”与实测不同，以实测为准）：修复前公开文档中共 **6 个文件、15 行、24 个私有路径字符串** = **20 个 Markdown 链接**（`docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md` 14、`docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md` 3、`docs/current/AAOS-MOBILE-ASSET-CONTRACT.md` 1、`mobile/DOT-20261225-SUP044.md` 1、`mobile/README.md` 1；5 份文档）＋ **4 个 inline code 路径**（HTTP 合同 §71/§72 各 1；mobile/DOT 第 79 行一行内 2 个；共 3 行）。

- 新建公开、脱敏的 `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md`（23 个显式锚点、123 个本地公开链接；无盘符绝对路径、无 `.project-local`、无私有 evidence 路径、无凭据/原始日志）。
- 6 个公开文件所有私有证据引用改为指向本索引对应锚点：修复后 **23 个 Markdown 链接**（DOT 第 79 行两处 inline 路径合并为 1 个 B07 锚点）；tracked Markdown（私有目录外）中私有路径出现 **0**。
- 原 `workspace/intake/20261225-dsh-backend/**` 日志、README、矩阵、专项报告**未删除、未移动、未改内容**，仍留本地；未进入 clean 分支/公开包。
- 实跑：链接/脱敏扫描 **RESULT: PASS**（index 123 links / 23 anchors / 0 missing / 0 leak）；`check_document_authority.py` **exit 0**；docs 聚焦（5 文件）**97 passed**（`dsh-r3-docs-links-03`，dirty）；最终同树 310 passed（见 §4）。
- 保留的两处非公开文档引用属预期：`config/provenance/oss-reuse-crosswalk.json` 的生成式 `refresh_20261225.report`（B10 provenance，改动会牵动 manifest/hash）与封存工具默认 `--evidence-source`；不是公开文档死链。

## 3. 公网研究授权闭环（消费端补齐，Core fail-closed 未取消）

- **统一 schema/DTO**：`packages/contracts/v1/public-research-egress.schema.json`（Draft 2020-12，全部 object `additionalProperties:false`；grant create/response、revoke、search egress 扩展与拒绝码）；生成器 `scripts/contracts/generate_public_research_egress_contract.py`（`--check` + schema SHA 头）→ `packages/contracts/generated/public-research-egress.ts`（类型 + 严格 `assertPublicResearchEgressDto`）；契约测试 **91 例**（正负例、漂移、Node 校验器、Core 源码字段/常量/错误码、OpenAPI ↔ Tauri 名称对齐）。
- **Tauri 有限命令（仅 2 个新增）**：`public_research_egress_grant` → 既有 `POST /api/v1/research/public/egress-grants`；`public_research_egress_revoke` → 既有 `POST …/egress-grants/revoke`；严格 body 字段白名单（`url`/`endpoint`/`headers`/额外键、错类型/长度/TTL/destination 直接拒绝）。`public_research_search` 在 `route()` 阶段**先校验** `purpose` + `egress_grant`（`^eg_[a-f0-9]{32}$`），缺失/非法在创建 HTTP 连接前拒绝；单测以非阻塞监听器断言 **零 TCP accept**。旧 `read/list/cancel/materialize` 原样保留。
- **桥接错误码**：`CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`、`CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_INVALID`、`CORE_COMMAND_PUBLIC_RESEARCH_PAYLOAD_INVALID`；未知 operation/多余字段由 serde/白名单拒绝。
- **Core 现有 fail-closed 未改**：`public_research_egress.rs` 仅 **追加 +335 行 / 0 删除**，最终 **12 passed**：缺 purpose/grant 零 worker；错 query/families/limit/community_site/purpose、错 workspace/epoch、tampered grant、过期、撤销、设置不可读（503、零 worker、pending/unknown 保留、重试 409）全部拒绝；撤权后旧 read/list/materialize 与 cached replay 保持可读且 worker 调用不再增加（1 次、knowledge 0 行）；撤销后运行中 lease 取消、迟回不发布。
- **旧引文/历史**：旧 receipt 的 read/list/materialize 与终态 cached replay 语义未被改动，测试覆盖；真实 Core 进程探针中 revoke 后 `POST /research/public/list` 仍 200。
- **未验/边界**：未启动真实 Tauri 窗口/宿主（只 `--bin ArcheAxis` 单测 169 passed）；旧前端仍发旧 body，经新桥会得到 `…EGRESS_REQUIRED`（按任务不改 UI，DOT 负责授权 UI 与界面联动）；Core `purpose` 是受限自由文本而非枚举（按真实 `valid_purpose` 实现）；真实公网/真实 worker/模型未调用。

## 4. 模型接入（成熟开源复用 + 许可合规 provider registry + 统一用途/回退）

- **真实复用（MIT）**：vendored `config/model-providers/`：`@cherrystudio/provider-registry` `0.11.3`，Cherry Studio 固定 commit `6db105e3e575aae1e969d04e8d0c827e26f1f48a`；LICENSE/blob `b2f4df…`；9 个上游文件 blob/SHA-256 与 `reports/history/aaos-model-provider-reuse-20261225.md` 逐项核对；`NOTICE.md` 记录 commit/版本/许可/文件哈希；AGPL 整应用未复制、无品牌/图标/模型权重/价格/凭据/端点。
- **许可合规 registry**：`config/model-providers/registry.json`（6 providers：openai/anthropic/gemini/ollama/lmstudio/local-kokoro；10 models；7 purposes：answer/retest/material/document_check/embedding/companion/speech；官方 SDK 固定版本/许可元数据：OpenAI Python 3.76.1、Anthropic 2.25.0、Google GenAI 3.12.0、Ollama 0.6.5、既有 `@lmstudio/sdk` 2.0.0；**全部 `installed=false`**，不声称已安装/已调用/真实价格）。
- **统一 resolver**：`crates/archeaxis-domain/src/model_provider.rs`（内嵌并校验 registry：缺/错 LICENSE、未知/重复 provider/model、SDK 版本/许可不符、能力不符、隐式 fallback、循环/重复/跨能力 fallback 均拒绝；embedding 旧绑定静默变更 → `409 NEEDS_INDEX_REBUILD`）；`GET /api/v1/model-providers`（**R277**）与 `POST /api/v1/model-providers/resolve`（**R278**）；总路由 188→**190**，§3/§6 计数与验证映射/路由库存/编号一致性全绿。
- **统一输出**：purpose/lane/required capability/provider/model/SDK pin/adapter/qualification/`execution`/`fallback`/`authorization:"NOT_GRANTED"`；每条 route 恒 `execution.invoked=false`、`real_calls=0`，状态 `NOT_WIRED` 或 `EXISTING_CHANNEL_NOT_WIRED`；fallback 默认 `none` 且 `attempted=[]`，仅显式 `fallback_mode:"explicit"` 的已注册同能力无环链可列出；**不隐式跨供应商换模型**。
- **旧配置无损**：既有 `model-configuration` v1 的 GET/PUT/CAS/revision/旧 epoch 409/embedding 变更 422/重启读回均测试通过（domain `model_configuration` 7 passed；API `model_configuration_api` 1 passed）；新 resolver 只读既有 v1 embedding 绑定，不改写旧配置、不升 schema、不建第二存储。
- **合成测试（无真实模型/无外网/无真实凭据）**：domain `model_provider` **9 passed**；API `model_provider_api` **2 passed**（真实 Core router + SQLite）；契约 `test_model_provider_contract.py`（含生成 DTO `--check`）在 310 passed 中；生成器 `--check` current；`check_vnext_contracts.py` passed。
- **未接/未验（不冒 PASS）**：resolver **不驱动** `lmstudio_structured.mjs`/`document_check.py`/`semantic.rs`/Kokoro；`document_check`/`embedding`/`speech` 现有执行路径与 registry 默认选择仍可能不一致，响应显式标 `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED`；**任何官方 SDK 均未安装、未调用**；OpenAI/Anthropic/Google/Ollama/LM Studio 真实协议/流式/取消/限流/成本/授权/服务条款未验；Python SDK 许可文本未随本轮 vendor（仅研究引用）；fallback 为扁平链（≤8，不解析任意多跳图）；HTTP 503 `REGISTRY_*` 路径未通过真实 HTTP 故障注入触发（反例在领域层）；`@lmstudio/sdk` 2.0.0 旧通道代码保留但本检出目录缺失，未登记已安装。
  ⇒ **逐项判定**：registry 数据/许可溯源 **PASS**；统一 resolver/拒绝/回退策略 **PASS（A1 合同/领域/HTTP harness）**；真实执行接线（embedding/document_check/speech/answer） **FAIL—本轮 NOT_WIRED（未验）**；真实 SDK/模型调用 **未验（按任务禁止）**。

## 5. 最终有效回执（提交树 `a831d861` 上重跑，干净）

| run-id | 范围 | 读数 | 结果 |
| --- | --- | --- | --- |
| `dsh-r3-final-01-domain` | `model_provider` 9、`model_configuration` 7、`public_research_runs` 15 | **31 passed / 0 failed** | LOCAL_PASS，source_consistent=true，source_dirty=false |
| `dsh-r3-final-02-api` | `model_provider_api` 2、`model_configuration_api` 1、`public_research_egress` 12、`public_research_api` 6、`research_state_api` 2、`capability_withdrawal_jobs` 3、`contract_machine_retest` 9、`blind_benchmark_api` 1 | **36 passed / 0 failed** | LOCAL_PASS，干净 |
| `dsh-r3-final-03-pytest` | model-provider/egress/contract-examples/bulk matrix/route inventory/number consistency/verification map/docs authority/truth supersession/authority routes/document authority gate/authority sha unit | **310 passed / 0 failed / 0 skipped** | LOCAL_PASS，干净 |
| `dsh-r3-final-04-tauri` | `src-tauri --bin ArcheAxis` 全量（含 `public_research_egress_routes` 3 与 `benchmark_routes` 2） | **169 passed / 0 failed / 1 ignored** | LOCAL_PASS，干净 |
| `dsh-r3-final-05-build` | 规范 `scripts/ci/cargo_test.bat build --release --locked --offline -p archeaxis-api`（`--qualify-core-build`） | LOCAL_PASS；exe `de0aec94767e996d28c4c13c74a4ac73e5f31d5886da6061e34ba0e00c7cb729`，28,032,000 B | 干净 |
| `dsh-r3-final-06c-realcore` | **真实 release Core 进程** 26 步：模型配置空读→provider registry 6/10/7 且 `real_calls=false`；7 用途 resolve 全部 `invoked=false`/`real_calls=0`/`NOT_GRANTED`；unknown model 422、拒隐式 fallback；旧 v1 配置 PUT→resolve→**重启同一 workspace 读回逐字节一致**（synthetic-answer/embedding model）；不同 embedding → 409 `NEEDS_INDEX_REBUILD`；egress grant 201→无 grant search 403→有效 grant 后 200（worker 未注册 receipt，非 egress 拒绝）→revoke 200→revoked search 403→list 仍 200→TTL 1s 过期 search 403→非法 revoke 422 | `PASS_REAL_CORE_PROCESS_SYNTHETIC`，26/26 steps | LOCAL_PASS，干净 |
| 直接门禁 | `check_vnext_contracts.py`；`check_document_authority.py`；链接/脱敏扫描（本地 scan.py）；`git diff --check` | 全部通过 / exit 0 | 通过 |
| 历史保全 | `31f0480b`/`f066be4d`/`2842f53f` tree 与祖先关系；112 replay 集；DOT 26 文件；SUP-045 文件 | 见 §1；未被覆盖 | 通过 |
| 未过/边界 | `scripts/maintenance/check_authority_sha_consistency.py` | **exit 1**（3 条分支级：HEAD≠origin/main、overlay 非 main、authority record commit≠HEAD）；非本轮引入、未绕过 | 分支级 FAIL（如实记录） |

> 说明：上一轮开发期 `r3-model-provider-api-01..05`、`r3-model-provider-dom-01`、`dsh-egress-core-r1`、`dsh-egress-tauri-r2/r3`、`dsh-egress-tauri-r1`（测试 label bug）等历史失败/INVALIDATED 均保留在本地 `runs`，不覆盖；本表是提交后干净树的有效读数。最终提交后未再改产品代码，仅追加回执/文档；如后续文档提交产生新的 HEAD，功能代码仍为 `a831d861`，clean 代码内容以 `b1db29fb` 为准、最终 HEAD `df6754f2`（文档同步）。

## 6. 逐项 PASS / FAIL / 未验（与用户要求对照）

| 要求 | 判定 | 依据 / 边界 |
| --- | --- | --- |
| 保留第二轮 `2842f53f` 成果 | **PASS** | clean 祖先检查 exit 0；tree `18249490…` 未改；R2 回执仍绑 `34bbe6e6` |
| 核对/重放 112 个安全源码差异到 `9b8fef0b` | **PASS** | `0ecadc66` vs `9b8fef0b` = 112；`b1db29fb` vs `9b8fef0b` = 137（112+25 新）；clean/dev 非 workspace 一致 |
| 不覆盖 SUP-045 权威/DOT 最新前端 | **PASS** | 远端 26 文件与 clean 相同；SUP-045/UI 权威文件 vs `9b8fef0b` 相同；未改 UI 组件 |
| 修复私有证据死链 → 脱敏公开验收索引 | **PASS** | 6 文件 24 路径字符串→23 公开链接；tracked 公开 md 私有路径 0；索引 123 链接有效；原日志留本地 |
| Core 现有 fail-closed 不取消 | **PASS** | `public_research_egress.rs` 仅追加；12 passed；settings 不可读 503、错 scope/过期/撤销拒绝、零 worker |
| 公网研究统一 schema/DTO + 生成契约一致 | **PASS** | 新 schema + generator `--check` + TS DTO + 91 契约测试；OpenAPI↔Tauri 对齐 |
| Tauri 有限 grant 创建/撤回命令；授权前不发请求 | **PASS（桥接单测）** | 仅 2 新命令；search `route()` 前校验 purpose/grant、零 TCP；全量 Tauri 169 passed；**真实 Tauri 窗口未验** |
| 错 scope/过期/撤销/不可读拒绝，旧引文历史可读 | **PASS** | 12 Core tests；真实 Core 进程 403/409/200 读数；旧 read/list/materialize/cached replay 断言保留 |
| 成熟开源 provider registry + 许可合规 | **PASS** | MIT Cherry registry 0.11.3 固定 commit/blob/LICENSE/NOTICE；6 provider/10 model/7 purpose；无 AGPL 整应用、无价格/密钥 |
| 统一模型用途/embedding/文档校验/语音/失败回退 | **PASS（resolver/合同层）/ FAIL-NOT_WIRED（执行接线）** | 7 用途统一解析、显式受控 fallback、隐式回退/跨能力/循环/重复/未知拒绝；embedding 旧绑定 409；**执行路径未接入，响应标 NOT_WIRED** |
| 官方 SDK 优先级 | **PASS（元数据）/ 未验（运行）** | 5 官方 SDK pin + 既有 LM Studio SDK 2.0.0 元数据；**全部 installed=false、未调用** |
| 合成测试、不调用真实模型 | **PASS** | 合成 JSON/SQLite/router/真实 Core 进程；无模型/SDK/外网/凭据调用 |
| 真实 Core 桥接 / 数据重启恢复 | **PASS** | Core HTTP 12 tests + 真实 release 进程 26 步；v1 配置重启同库逐字节一致；Tauri 169 单测；**无真实 Tauri 窗口** |
| 旧历史不变 | **PASS** | `31f0480b`/`f066be4d`/`2842f53f`/R2 回执未改；仅新提交 forward |
| 仅增量构建、D 盘隔离、C 盘不动 | **PASS** | 构建/运行/日志均 `.project-local`/`.project-local/runs/be268a2d33`；未写 C 盘（工具自身临时目录除外）；未删/未清缓存 |
| 不改 UI、不发布、不合主线 | **PASS** | 未改 frontend UI 组件/样式；未 push、未合 main、未发布；仅本地 commit |
| 交付准确源码差异与逐项记录 | **PASS** | 本页 + `MERGE-PACKAGING.md` + 私有 R3 报告 + 本地差异清单 |
| 全部旧 B00–B14 在 R3 重跑 | **未验** | 仅重跑受影响/门禁套件；B02/B03/B04/B05/B06/B07/B08/B09/B11/B12/B13 旧回执仍绑 R2 `34bbe6e6`，未移签 R3 |
| 原生 Tauri 宿主/真实手机/真实模型/云 CI/Owner 验收 | **未验/阻断** | 前端缺 Radix Select、Tauri 离线缺 serde_json、无真机/真实模型授权；不冒 PASS |
| `check_authority_sha_consistency.py` | **FAIL（分支级）** | HEAD≠origin/main 等 3 条既有分支条件；单测 5 passed；不削弱门禁、不伪装通过 |

## 7. 复跑入口

- 最终回执：`.project-local/runs/be268a2d33/dsh-r3-final-01-domain`、`-02-api`、`-03-pytest`、`-04-tauri`、`-05-build`、`-06c-realcore`（本地 ignored；原日志保留）。
- 代码生成契约：`python -B scripts/contracts/generate_public_research_egress_contract.py --check`；`python -B scripts/contracts/generate_model_provider_contract.py --check`；`python -B scripts/ci/check_vnext_contracts.py`；`python -B scripts/ci/check_document_authority.py`。
- Rust：`python -B scripts/runtime/dev.py --run-id <new> --task ... -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-domain --test model_provider --test model_configuration --test public_research_runs`；API/Tauri 类似；Tauri 全量命令 `.project-local/tmp/run_tauri_all_r3.cmd`。
- 真实 Core 探针脚本：`.project-local/tmp/r3_real_core_probe.py`（本地 ignored，非产品代码）；需先 `--qualify-core-build` 构建当前提交。
- 运行期间不要并发改 tracked 文件；否则 dev.py 会把有效运行标 `INVALIDATED`。
