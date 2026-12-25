# R4 最终验证与逐项 PASS/FAIL/未验记录（2026-12-26）

**范围**：基于冻结 R3（dev `9c677ebd` / clean `df6754f2`）续作；先保存 R3 原证据、不重建完整副本；增量并入云端 DOT 前端修复 **`19647549`**；只做非界面、D 盘增量验证；不调真实模型、不付费、不合 main、不发布、不改 UI、不写 C 盘。**R3 原封存与日志未改**：`.project-local/sealed/20261225-dsh-backend-r3/` 的 public ZIP SHA-256 `763be598…`、evidence ZIP SHA-256 `324c154a…` 与 R3 `SHA256SUMS` 一致；引用身份记录在本地 `.project-local/runs/be268a2d33/r4-evidence/r3-evidence-preservation.json`（只记录哈希/引用，不复制完整包）。

## 1. 提交与差异

| 对象 | 提交 / tree | 说明 |
| --- | --- | --- |
| R3 冻结基线 | dev `9c677ebd` tree `46b5cb46`；clean `df6754f2` tree `8a8707a5` | 保留；`2842f53f`、`31f0480b`、`f066be4d` 未改；R3 回执仍绑 R3 `a831d861`/`b1db29fb` |
| 云端 DOT 增量 | `19647549`（3 个前端修复：R451、R452.1、R454.2） | 已增量 merge，未改写提交；`9b8fef0b..19647549` 的 13 个文件在 clean 与远端逐文件相同（0 改动） |
| **R4 代码/文档提交** | dev **`da285d1ac8ef1b84864df47ac3dabf49587b2b1d`** tree `dfca5bb5a0ec1b9e98eae55d8cf1ff7da229f1b3`；回执/文档 `64608c84`（tree `6cbdd5d1`）→ 封存身份收尾 `ba8bc858`（tree `c2ef489a`，均仅文档；最终 dev HEAD 以分支为准） | R3 合并后的增量实现；其后仅回执/文档提交 |
| **R4 clean 候选** | 代码 **`45b346aa16441dc6ff728a9d90cd8fb5e686f35b`** tree `a3d70bc1b4e72177fa80162e612edf22955695ad`；回执文档同步 **`f255cb45997284f1630585393b869d48830503eb`** tree `3b299fb829665651ef3d4c3994b73c7d24a30e03`（最终 clean HEAD） | 基于 clean `692be2cd`（R3+19647549）；R4 相对 `692be2cd` 改 **35 个非证据路径**（33 代码/合同/测试/夹具 + 2 文档更新）；相对 `9b8fef0b` 共 **166 个非证据路径**；0 个 `workspace/intake`；非 workspace 与 dev 最终文档态（`ba8bc858` 非 workspace）一致 |

- R4 未新增 HTTP 路由（仍 **190** pairs，R277/R278 沿用；§3/§6 计数未变）；未新建数据库表/第二配置库；未改 DOT 前端 UI 组件/样式（仅生成绑定 `core-contract.ts` 随 2 个新 P19 命令更新）。
- 私有日志/报告仍只在本地 ignored；clean 分支 0 个 `workspace/intake` 文件。

## 2. 模型 registry（embedding 实际索引身份 / 回退 / 请求边界 / Cherry 8+1）

### 2.1 embedding 实际索引身份
- 新 `INDEX_EMBEDDING_MODEL_ID = "text-embedding-qwen3-embedding-0.6b"`（与 `crates/archeaxis-api/src/runtime/semantic.rs` 真实固定索引/排序身份一致）。
- **主模型与每个 fallback 候选都必须同 `model_id`**；跨实际身份（如 `openai/text-embedding-3-small`）无论有无 v1 binding 一律 **`409 NEEDS_INDEX_REBUILD`**；旧 v1 embedding binding 冲突同样 409 且不重写旧配置。
- `EmbeddingIdentity` 改为 `{existing_model_id, index_model_id, preserved, state, migration}`：无 v1 binding → `preserved=false`、`state=NO_EXISTING_BINDING`、`migration=NOT_PERFORMED`（**不再假称现索引可迁移**）；匹配 binding → `preserved=true`、`state=PRESERVED`、`migration=NOT_REQUIRED`；实际 index identity 仍约束。
- 旧 `model-configuration` v1 的 PUT/GET/CAS/旧 epoch/embedding 变更/重启读回测试保留并通过；**不迁移/不重建真实索引**（仅拒绝/报告）。
- 证据：`r4-model-dom-02` 12 passed（含实际 identity/回退/无 binding）；`r4-model-api-03` 4 passed/1 ignored（捕获 helper）；真实 Core 进程探针（见 §5）实测无 binding preserved=false、主/fallback 跨身份 409、匹配 binding preserved=true、重启一致。

### 2.2 Rust 请求边界与生成 DTO 严格一致
- `ResolveRequest` 增加 `validate_request`：`model`/每个 `fallback` 必须匹配 `ModelId`（`^[a-z0-9][a-z0-9-]*/[A-Za-z0-9][A-Za-z0-9._-]*$`、≤160）、`fallback` ≤8；serde/JSON 拒绝统一 `422 {error:"MODEL_RESOLVE_REQUEST_INVALID",message}`；未知字段/类型/长度/9 项 fallback 均拒。
- 共享 fixtures `config/model-providers/test-fixtures/resolve-boundary-cases.json`（48 例：24 schema-invalid、16 resolver 拒绝、8 接受，含 2 个 409）同批被：Rust 领域 + 真实 Core HTTP、Python `jsonschema`、Node 生成 TS validator（`assertModelProviderDto`）使用；schema 与 Rust/TS 判定一致。
- 失败先例如实：未保留独立“实现前红灯”；`r4-model-dom-01` 11 passed/1 failed（note 含 `pricing` 被旧禁词断言命中）→ 改措辞重生成 → 12/12；`r4-model-tauri-01` 1 passed/1 failed（测试 helper 在 envelope 拒绝后 unwrap）→ 改断言 → 2/2。

### 2.3 Cherry MIT 8 上游 + 第 9 本地重复派生
- `catalog.source_files` 仅 **8 个真实上游路径**：`package.json`、`data/providers.json`、`data/models.json`、`data/provider-models.json`、`src/registry.ts`、`src/registry-loader.ts`、`src/schemas/provider.ts`、`src/schemas/model.ts`（固定 commit `6db105e3…`、LICENSE blob `b2f4df…` 单独 vendored）。
- 第 9 个 `upstream/providers.json` 单列 `catalog.local_duplicates[0]`：`local_duplicate_of:"data/providers.json"`、同 blob/SHA-256、**不计入 upstream**；loader/测试拒缺/多/错 blob、伪造 blob、重复计入、自引用、移入 `source_files`、价格/凭据字段。
- NOTICE/notes 明文：**历史研究资料中的价格≠实时价格**（registry 丢弃/不声明价格、不提供实时价/费用承诺）；**官方仓库/文档链接只是溯源，不是 API 密钥/凭据**；registry 无密钥、无授权，外发仍需既有逐次授权/凭据；SDK 许可文本未 vendored、全部 `installed=false` 如实保留。

## 3. P19 两个只读 Tauri/CoreOperation 命令与逐步统一

- 新 **`model_providers_list`**（空 payload → `GET /api/v1/model-providers`）与 **`model_provider_resolve`**（`{body:{purpose,lane,model?,fallback_mode?,fallback?}}` 严格白名单 → `POST /api/v1/model-providers/resolve`），加入 `src-tauri/src/core_bridge.rs` Operation/route、`core-command.schema.json`、生成 `core-contract.ts`（diff 仅 CoreOperation 一行）。40+ 负例 route 阶段拒绝（外层 `url`/`endpoint`/`headers`/额外键、未知字段、类型/长度/9 项 fallback；绑定 listener 证明 0 连接）；正例经合成 loopback 精确路径/body 转发。
- `ResolvedRoute` 新增四态 `readiness`：`registered`、`sdk_pin_required`、`sdk_installed`、`execution`、`wired`、`authorization`、`invoked`、`real_calls`、`classification`；hosted（如 answer deep `openai/gpt-5`）= `[REGISTERED, SDK_NOT_INSTALLED, NOT_WIRED, NOT_GRANTED]`；现有本地 LM Studio 通道 = `[REGISTERED, SDK_NOT_INSTALLED, EXISTING_CHANNEL_NOT_WIRED, NOT_GRANTED]`；local-kokoro = `[REGISTERED, SDK_NOT_APPLICABLE, EXISTING_CHANNEL_NOT_WIRED, NOT_GRANTED]`。原 `execution`/`authorization` 字段语义不变。
- 响应验证：真实捕获的 registry/6 路线/3 拒绝响应存 `config/model-providers/test-fixtures/captured/`（10 文件）；Node 生成 DTO 校验、API 测试断言实时响应 == 捕获；schema/DTO/生成器 `--check` 一致。
- **逐步统一（只读现有 v1，不建第二配置库）**：`legacy_configuration` 报告 v1 binding / purpose 映射（speech→none）/ `profile_id` / `credential_bound`（仅 boolean）/ `protocol_match` / `model_match` / revision / 已知权限门 `answer→machine.answer`、`embedding→search.semantic`（实读 ENABLED/DISABLED）；其他用途 `NO_KNOWN_GATE`（不编造），无协议亲和 `null`；配置读失败 `503 MODEL_CONFIGURATION_UNAVAILABLE`、权限读失败 `503 MODEL_CAPABILITY_GATE_UNAVAILABLE`（临时 DB 故障注入实测，不回显内容/表名）。
- **未接/未验**：`document_check`、embedding 执行、语音 Kokoro 及旧用途**执行仍 `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED`**，不冒接线；`credential_bound=true` 仅表示 v1 有引用，不代表凭据可用/已授权；真实 SDK/模型/外网/价格/账单未调用；未新建迁移/重建索引；真实 Tauri 窗口/安装版未验（只全量 bin 单测）。

## 4. 公开索引状态冲突修复

- `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md` 清理旧 R3 “时点/尚未提交/未重跑全量/并行进行中/未计入/待补”等与最终状态冲突的表述；统一为 **R3 已完成、已提交、已定向复跑、已封存**（保留：未全量重跑旧 B02–B13、旧回执不移签）；修正 clean 头 `b1db29fb`→`df6754f2`，明确 R3 冻结 dev `9c677ebd`/clean `df6754f2`、R4 合并 DOT `19647549` 后 dev `e05e1d3c`/clean `692be2cd`；`1e0e77ec`/`0ecadc66` 仅作历史。新增 §6.2 R3 提交与封存身份（public 137 文件 SHA `763be598…`；evidence 150 文件 SHA `324c154a…`）与 §8 R4 进度（lead 已最终更新，见本页/索引）。
- 公开索引保留 R2/R3 历史提交与封存身份；无私有 intake 链接、无 `.project-local`、无本机绝对路径、无凭据/原始日志。`check_document_authority.py` PASS；链接/脱敏扫描 PASS（索引 123 本地链接、24 锚点；6 公开文件 23 索引链接）。`check_authority_sha_consistency.py` 仍 3 条分支级 FAIL（未绕过）。

## 5. P05 公网检索完整生成合同 + 有限 Tauri 命令

- 新 `packages/contracts/v1/public-research-p05.schema.json`（43,663 B，约 32 defs；Draft 2020-12，全部 object `additionalProperties:false`；覆盖 search/legacy replay/read/list/cancel/materialize/grant/revoke 请求/响应、真实 handler 拒绝码与旧历史规则）；新生成器 `scripts/contracts/generate_public_research_p05_contract.py`（`--check` + schema SHA 头）→ `packages/contracts/generated/public-research-p05.ts`（类型 + 严格 `assertPublicResearchP05Dto`）；新 `tests/contract/test_public_research_p05_contract.py` **98 例**（正/负/root、真实 Core 响应捕获 16 个、Node 校验器、Tauri/OpenAPI/HTTP 对齐）。R3 `public-research-egress.schema.json`/生成器/91 例保持零改动。
- Tauri P05 命令核对（**未改 Tauri 代码**，R3 已齐全且严格）：`public_research_egress_grant`、`public_research_egress_revoke`、`public_research_search`、`public_research_read`、`public_research_list`、`public_research_cancel`、`public_research_materialize`；search 缺/非法 `purpose`/`egress_grant` 在 route 阶段拒绝（零 HTTP），不可绕过；旧 read/list/cancel/materialize 不受 grant 影响；7 命令白名单/必填与 P05 schema 一致。
- 真实 Core 验证：`public_research_egress` **13 passed**（旧 12 + 新 1：真实 grant→search→read→list→materialize→cancel→revoke；真 pre-R6 旧行 read/list/materialize/legacy exact replay；设置不可读 503+pending；旧历史仍 200；捕获 16 响应）；真实 Core 进程探针验证无 grant 403、revoke 后 403、过期 403、旧 list 200。
- **DOT 联动仍未完成（未声明）**：`frontend/src/presentation/publicResearch.ts` 仍发旧 body，`frontend/src` 无 `public_research_egress_*` 调用；经新桥会 fail-closed 为 `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`。`R4-P05-EGRESS-CONTRACT.md` §1.7 列 8 项 DOT 待办（先 grant 再 search、旧历史只读、运行中 revoke、错误分类等）；UI 由 DOT 负责。
- 已知既有差异（未改，报告 §8）：OpenAPI 仅 R206/R275/R276 三 path（R207–R210 只在 HTTP 合同表）；旧 `request_id` 正则允许点号但 Core/Tauri/P05 不允许；search/read 等的畸形请求是 Axum 纯文本 400/422 而非 refusal 信封；grant 签发内部 store 错误映射细节未改。

## 6. 最终有效回执（提交树 `da285d1a`，干净树）

| run-id | 范围 | 读数 | 结果 |
| --- | --- | --- | --- |
| `dsh-r4-final-01-domain` | `model_provider` 12、`model_configuration` 7、`public_research_runs` 15 | **34 passed / 0 failed** | LOCAL_PASS，source_consistent=true，source_dirty=false |
| `dsh-r4-final-02-api` | `model_provider_api` 4 passed+1 ignored、`model_configuration_api` 1、`public_research_egress` 13、`public_research_api` 6、`research_state_api` 2、`capability_withdrawal_jobs` 3 | **29 passed / 0 failed / 1 ignored** | LOCAL_PASS，干净 |
| `dsh-r4-final-03-pytest` | 13 文件：model-provider / egress 91 / p05 98 / contract examples / bulk matrix / route inventory / number consistency / verification map / docs 5 文件 | **412 passed / 0 failed / 0 skipped** | LOCAL_PASS，干净 |
| `dsh-r4-final-04-tauri` | `src-tauri --bin ArcheAxis` 全量（含 model-provider 2、egress 3、benchmark 2） | **171 passed / 0 failed / 1 ignored** | LOCAL_PASS，干净 |
| `dsh-r4-final-05-build` | 规范 release Core 构建（`--qualify-core-build`） | LOCAL_PASS；exe `9f8d5de45fb180655935208f17372f80af9f0ea3705913b41ffd9e2e6c29b683`，28,116,992 B | 干净 |
| `dsh-r4-final-06b-realcore` | **真实 release Core 进程** 26/26 steps：registry 6/10/7 + 8 upstream +1 duplicate + no prices/real calls；embedding 无 binding `preserved=false`/主跨身份 409/fallback 跨身份 409；P19 answer `[REGISTERED,SDK_NOT_INSTALLED,EXISTING_CHANNEL_NOT_WIRED,NOT_GRANTED]`、speech `SDK_NOT_APPLICABLE`；fallback>8、未知字段、非法 model 422；v1 binding 匹配 preserved=true、different 409；legacy summary；P05 grant→无 grant 403→revoke→403→list 200→过期 403；**重启后 v1 配置逐字节一致** + embedding preserved 身份一致 | `PASS_REAL_CORE_R4_SYNTHETIC` | LOCAL_PASS，干净 |
| 直接门禁 | 3 个生成器 `--check`；`check_vnext_contracts.py`；`check_document_authority.py`；链接/脱敏扫描；`git diff --check` | 全部 PASS / exit 0 | 通过 |
| 历史/保全 | `31f0480b`/`f066be4d`/`2842f53f`/`9c677ebd`/`df6754f2` 身份；R3 seal public `763be598…`、evidence `324c154a…`；DOT 13 文件与 `19647549` 相同 | 未改；R3 原证据原位保存，不重建完整副本 | 通过 |
| 未过/边界 | `check_authority_sha_consistency.py` | **exit 1**（3 条既有分支级条件：HEAD≠origin/main 等） | 分支级 FAIL，非 R4 引入，未绕过 |

> 早先并发窗口的 `r4-model-*`、`dsh-p05-*`、`dsh-r4-public-index-*` 收据（部分 INVALIDATED/红灯）如实保留于本地 runs 与报告；本表为提交后干净树重跑。R4 未重跑 B02–B13 等无关旧切片，旧回执仍绑 R2/R3。

## 7. 逐项 PASS / FAIL / 未验（与用户 R4 要求对照）

| 要求 | 判定 | 依据 / 边界 |
| --- | --- | --- |
| 保留 R3 冻结 `9c677ebd`/`df6754f` 与 R3 原证据、不重建完整副本 | **PASS** | R3 seal 哈希未变；只记录引用/哈希；`2842f53f` 等祖先未改；R3 回执不移签 |
| 增量合并最新 DOT 前端 `19647549` | **PASS** | 13 文件与远端相同；未覆盖 UI（仅生成绑定）；无冲突 |
| 禁止 embedding 跨实际索引身份的主/回退模型 | **PASS** | 主/每个 fallback 同 `model_id`；跨身份 409；领域/API/真实 Core 实测 |
| 无 binding 不假称可迁移；冲突 409 `NEEDS_INDEX_REBUILD` | **PASS** | 无 binding `preserved=false`/`NO_EXISTING_BINDING`/`NOT_PERFORMED`；主/回退/旧 binding 冲突 409 |
| Rust 请求边界与生成 DTO 严格一致 + 负例 | **PASS** | 48 共享 fixtures 同批 Rust/Python/Node；maxItems 8、ModelId 长度/pattern、未知字段、422 映射 |
| P19 两个固定同源只读 Tauri/CoreOperation 命令 + DTO + 响应验证 | **PASS（桥接单测/捕获响应）** | `model_providers_list`/`model_provider_resolve`；core-command/generated 同步；捕获 10 文件；**真实 Tauri 窗口未验** |
| 区分已登记/未装 SDK/未接线/未授权 | **PASS** | `readiness.classification` 四态 + `execution`/`authorization`；hosted/lmstudio/kokoro 各自状态实测 |
| 文档校验/embedding/语音/旧用途逐步统一现有权限/凭据/执行回执；无第二配置库 | **PARTIAL（合同/只读统一）/ FAIL-NOT_WIRED（执行接线）** | `legacy_configuration` 只读 v1；answer/embedding 已有真实权限门；其余 `NO_KNOWN_GATE`；执行仍 NOT_WIRED；无新表/DB；无真实模型 |
| Cherry 8 上游 + 第 9 本地重复派生登记；NOTICE/manifest 修复 | **PASS** | `source_files` 8 + `local_duplicates` 1（同 blob）；loader 负例；NOTICE 明文价格历史≠实时价、链接≠密钥；无价格/凭据字段 |
| 修公开索引旧“未提交”与最终状态冲突 | **PASS** | 索引已清理；保留 R2/R3 提交/封存身份；本页完成后 lead 更新 §8 为 R4 最终；无私有日志上网 |
| P05 完整生成合同 + 有限 Tauri 命令 + 撤销/过期/旧历史 + 禁止绕过 | **PASS（合同/Core/Tauri 桥接）；UI 未联动** | P05 schema 32 defs/98 tests；7 命令核对；13 Core tests；真实 Core 探针；DOT 仍待改 UI（8 项清单） |
| 旧历史/封存不变 | **PASS** | R3 归档哈希、R3/R2 回执绑定、旧 commits 均未改 |
| 真实模型/SDK/外网/价格/付费 | **未验（按任务禁止）** | 全部 `installed=false`/`real_calls=0`/无真实网络；真实索引迁移/重建未做 |
| 原生 Tauri 宿主/真机/云 CI/Owner 验收/全仓套件 | **未验** | 仅定向+Cargo/Tauri bin/真实 Core 进程；B02–B13 旧切片未在 R4 重跑 |
| `check_authority_sha_consistency.py` | **FAIL（分支级）** | 3 条既有条件；不削弱/不伪装 |

## 8. 封存与复跑

- **R3 原封存保持不动**；R4 只做**增量 delta**封存（不重建完整副本）：输出 `.project-local/sealed/20261225-dsh-backend-r4-delta/`，仅含 R4 clean 相对 `df6754f2`/`692be2cd` 的新增/变更非证据路径与 R4 新报告脱敏副本；R3 包仍以原目录 `SEAL-MANIFEST.json`/`SHA256SUMS` 为准。delta 的字节/SHA 记录于 `MERGE-PACKAGING.md` 与本地 `r4-evidence`。
- 回执：`.project-local/runs/be268a2d33/dsh-r4-final-01-domain`、`-02-api`、`-03-pytest`、`-04-tauri`、`-05-build`、`-06b-realcore`（本地 ignored）。复跑入口：`dsh-r4-final-*` 对应命令；Tauri 全量用 `.project-local/tmp/run_tauri_all_r3.cmd`；真实 Core 探针 `.project-local/tmp/r4_real_core_probe.py`（先 `--qualify-core-build` 当前提交）。
- 生成器：`generate_model_provider_contract.py --check`、`generate_public_research_egress_contract.py --check`、`generate_public_research_p05_contract.py --check`。
- 不调用真实模型/公网/凭据；不写 C 盘；不 commit/push/merge main/发布（本提交由 lead 在本地分支完成，未推送）。


## 9. R4 增量封存（不重建 R3 完整副本）

- R3 原封存 `.project-local/sealed/20261225-dsh-backend-r3/` 未改：public ZIP SHA-256 `763be5984474fb485f54fb83d006c1511643ae472e5bac1d74b00d2148255ba5`、evidence ZIP SHA-256 `324c154a1eb49ef58a95d62f99cc58ecc6e5ba2cc72873ec29e3e4c2c541dad9`；仅在本地 `r4-evidence/r3-evidence-preservation.json` 记录身份/引用。
- R4 增量 delta：`.project-local/sealed/20261225-dsh-backend-r4-delta/`（`status=PASS`，`r3_full_seal_not_rebuilt=true`）
  - `dsh-20261225-r4-public-delta.zip`：仅 R4 clean `692be2cd..f255cb45` 的 **35 个非证据路径**（1,379,696 B；SHA-256 `7702ee88f8cd739096c7761fa42ee163731edda601f91900cdd9910b736715e5`），含 `R4-PUBLIC-DELTA-MANIFEST.json`；
  - `dsh-20261225-r4-sanitized-evidence-delta.zip`：仅 **9 个** R4 新增报告/保全清单的脱敏副本（62,926 B；SHA-256 `b57f29bfd2cb59d0644ef9f3d08075111badd5495ff751d852b137af179668c9`），**不含 R3 全量证据副本与 raw logs**；
  - `SEAL-MANIFEST.json`/`SHA256SUMS` 记录 R3 引用与回读结果；公开/证据增量脱敏后本机路径/凭据残留 0；members SHA/CRC 回读一致。
- R4 原始回执/日志仍在 `.project-local/runs/be268a2d33/` 本地；交付的 `R4-FINAL-VERIFICATION.md`、`R4-MODEL-P19.md`、`R4-P05-EGRESS-CONTRACT.md` 等私有报告仅以脱敏 delta 副本进入上述 evidence delta，不进入 clean/公开 ZIP。
