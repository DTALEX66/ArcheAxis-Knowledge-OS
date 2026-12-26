# R4.1 模型只读零写 / Embedding 完整身份 / Cherry NOTICE 报告（task-23）

日期：2026-12-26（Asia/Shanghai）。执行者：r41-model。任务：共享任务 `task-23`（R4.1 第 2、3、4 项模型部分）。

## 0. 结论摘要

- **② P19 只读零副作用：PASS（源码 + 真实 Core Router + 真实临时 SQLite）**。`POST /api/v1/model-providers/resolve` 改走 `config::read_only`；fresh DB 有效请求 `503 MODEL_CONFIGURATION_UNAVAILABLE` 且零写；`GET /api/v1/model-providers` 不读 DB、零写；经旧 v1 `GET /api/v1/model-configuration` 初始化后，GET/PUT/resolve/gate 读均零写；未知模型、非法请求、机器 actor PUT 被拒绝、gate 读失败同样零写。旧 v1 的主动初始化行为未改。
- **③ Embedding 完整身份：PASS（选择 fail-closed 409，不引入 `UNCONFIRMED` 200 状态）**。`preserved:true` 仅当 **所有 lane 的每个既有 v1 embedding binding** 都是完整固定身份：`model=text-embedding-qwen3-embedding-0.6b`、`provider=lmstudio`、v1 `protocol=openai`、`endpoint=http://127.0.0.1:1234/v1`、无绑定 credential；primary 与每个 fallback 候选还必须是指定 provider/protocol 的固定模型。同名 Qwen 但 protocol=ollama、endpoint 为 https 云/其它 loopback 端口/路径/IPv6、带 credential、两 lane 任一不匹配、旧模型不同、fallback 跨身份或同名异 provider，一律 `409 NEEDS_INDEX_REBUILD`。`index_persisted` 恒 `false`；`dimension:"UNKNOWN"`、`model_version:"UNVERIFIED"`；无 v1 binding 仍 `preserved:false`/`NO_EXISTING_BINDING`/`NOT_PERFORMED`。
- **④ Cherry NOTICE：PASS**。删除 “No prices are vendored or claimed.” 矛盾；NOTICE/generator notes/registry/HTTP 合同/合同测试统一为“原始上游 JSON 含历史公开目录数据（历史公开价格字段、endpoint/documentation URL）；运行时快照丢弃这些字段，不声明实时价格/费用承诺，不含个人凭据/密钥，不发请求；官方链接仅溯源”。8 真实上游 + 第 9 本地同 blob 派生别名、LICENSE 单独、AGPL 整应用不迁、上游字节均未变；新增测试断言 603 条原始定价记录与 `endpointConfigs`/`baseUrl` 确实存在且快照不含。
- **⑤ 合同同步：PASS**。schema/generator/TS/captured fixtures/HTTP 合同 §74、R277、R278 同步；路由计数仍 190（`test_contract_route_inventory.py` 通过）。
- **未验**：Tauri 定向测试（离线 cargo 缓存缺 `serde_json =1.0.157`）；独立启动的 release Core 二进制探针（由 lead 的 r41 probe 承担）；任何真实模型/SDK/网络调用（本任务全程未做）。

## 1. 身份、边界与证据位置

- 仓库：`D:\All projects\ArcheAxis-Knowledge-OS`；分支 `work/aaos-dsh-backend-20261225`；基线 HEAD `5e671eefd8b92fa67ca9ef73a20b3258500740a0`。
- 本任务未 commit/push/stash/reset，未改 UI、未调用真实模型/SDK/外网、未建新表/第二配置库；只写 D 盘业务文件与 `.project-local/` 日志。
- 工作树为团队共享且 dirty（`git status --short` 约 35 项，含其它 teammate 的 docs/egress/provenance 改动）。本任务 15 个代码/配置/合同文件的当前 diff 存档：
  `.project-local/runs/be268a2d33/r41-model-evidence/model.patch`（UTF-8，SHA-256 `E25A4E2BBF7FB2DE4448BFFDFFE40139B23FBC8D7089C7DFFC171FE180B3597F`）。
  注意：`docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` 是共享文件，该 patch 中此文件还含 teammate 在 egress 等其它段落的并行改动；本任务只改了 §74 模型段与 R277/R278。
- 日志与读数：`.project-local/runs/be268a2d33/r41-model-evidence/`（含 red/green/contract/tauri 日志）；dev.py 运行目录 `.project-local/runs/be268a2d33/r41-model-*`。

## 2. ② P19 只读零副作用

### 改动

- `crates/archeaxis-api/src/runtime/model_providers.rs`：`resolve` 中 `config::read(conn)` → `config::read_only(conn)`（先 `existing_workspace_id`，无则 Err；不初始化）。fresh DB 因此进入既有 503 分支 `MODEL_CONFIGURATION_UNAVAILABLE`。旧 v1 `GET/PUT /api/v1/model-configuration` 的 `config::read` 主动初始化路径完全未改。
- 同一处把“每个既有 embedding binding 的完整身份”传给领域：新 `ExistingEmbeddingBinding { profile_id, lane, model, protocol, endpoint, credential_bound }`；endpoint 与 credential 只在进程内/领域比较，不出 HTTP；缺失 profile 时 fail-closed 503（配置 validate 已保证不会发生）。
- `GET /api/v1/model-providers` 仍只读内嵌 registry，不打开/不读 SQLite；未改。

### 真实零写测试（`crates/archeaxis-api/tests/model_provider_api.rs`，新测试 `fresh_db_p19_reads_fail_closed_with_zero_sql_writes_and_initialized_reads_stay_read_only`）

通过 `Executor::open` 的真实 Core Router，经 Core 自己的串行 writer 连接读 `SELECT total_changes()` 与行数，覆盖：`total_changes`、`ui_workspace_identity_v1` 行、`workspace_meta`、`capability_settings`、`jobs`、`job_attempts`、`review_events`、`knowledge`。

- fresh DB（identity=0）：`GET model-providers`（machine actor）200 且计数全等；8 个有效 resolve（answer fast/deep、embedding fast/deep、speech、未知模型、未知 provider、跨身份 fallback）全部 503 `MODEL_CONFIGURATION_UNAVAILABLE` 且每次计数全等；3 个非法请求 422 `MODEL_RESOLVE_REQUEST_INVALID` 且零写。
- 初始化：旧 v1 `GET /api/v1/model-configuration` 200 revision 0，identity 变 1、`total_changes` 恰 +1（一次 identity INSERT），证明初始化来自旧 v1 主动路径而非 resolve。
- 初始化后未配置（无 config 行/binding）：answer/embedding/speech、未知模型、非法请求后计数仍等于 initialized；再次 GET model-configuration 返回同 revision 0。
- 写入完整固定身份配置后：GET config、GET registry、resolve answer/embedding deep/embedding fast/document_check/未知模型/跨身份 fallback/同名重复 fallback 后计数全等于写入后的快照；成功 embedding resolve 为 `preserved:true`/`index_persisted:false` 且零写。
- 机器 actor `PUT model-configuration` → 403，零写。
- 权限 gate 读：临时 rename `capability_settings`，answer/embedding resolve → 503 `MODEL_CAPABILITY_GATE_UNAVAILABLE`，除被隐藏表外所有计数与 `total_changes` 不变；恢复表后计数全等，再 resolve embedding 仍成功且零写。

### 红/绿真实读数

- **RED**（临时把 `read_only` 还原为 `read`，日志 `r41-model-red-api.log`）：fresh DB `POST /resolve {"purpose":"answer","lane":"deep"}` 实际返回 **200**（revision 0 路由，说明旧路径会在首次 resolve 时创建 identity），断言 `left: 200 right: 503` 失败；child exit 101。红探针结束后按备份 SHA-256 恢复（runtime `09272B2B…`、domain `B44A2673…`），未提交。
- **GREEN**：
  - `dev.py --run-id r41-model-final3-domain --task r41-model -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-domain --test model_provider` → `13 passed; 0 failed`，run `status=LOCAL_PASS`、`source_consistent=True`。
  - `dev.py --run-id r41-model-final2-api --task r41-model -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test model_provider_api` → `6 passed; 0 failed; 1 ignored`（ignored 为 fixture 重生成 helper），run `status=LOCAL_PASS`、`source_consistent=True`。
  - 旧 v1 回归：domain `model_provider` 既有用例全部通过；`-p archeaxis-domain --test model_configuration` 7 passed（`r41-model-v1tests2`，`LOCAL_PASS`、consistent）；`-p archeaxis-api --test model_configuration_api` 1 passed（`r41-model-v1api`，`LOCAL_PASS`、consistent）。
- 既有 R4 测试适配（最小）：`registry_resolver_v1_configuration_and_sqlite_restart_stay_consistent_without_real_calls`、`resolver_fails_closed_when_a_known_permission_gate_cannot_be_read`、captured fixture helper 在首次 resolve 前显式调用旧 v1 `GET /api/v1/model-configuration` 做测试 setup（旧 v1 初始化行为不变）；`resolver_refuses_a_silent_embedding_change…`、`resolver_fails_closed_when_the_existing_configuration_is_unreadable` 原本已先 GET config，无需额外 setup。未删除/降低任何断言。

## 3. ③ Embedding 完整身份

### 固定实际身份的代码依据

- `crates/archeaxis-api/src/runtime/semantic.rs`：`doc["embedding"]["model"] == "text-embedding-qwen3-embedding-0.6b"`；响应 `index_persisted:false`、`ranking_basis` 明示无持久向量索引。
- `services/python-workers/search/semantic_ranking.py`：`BASE = "http://127.0.0.1:1234"`，`EMBED_MODEL = "text-embedding-qwen3-embedding-0.6b"`，请求 `BASE + "/v1/embeddings"`，`embedding.model_version` 为 `"UNVERIFIED"`；即实际索引端点是精确的 `http://127.0.0.1:1234/v1`、OpenAI 兼容 `POST /v1/embeddings`。`[::1]`、其它 loopback 端口、无 `/v1` 路径、https 云端、Ollama 均不是该 worker 实际使用的端点/协议。
- v1 词表：`model_configuration::validate` 本地仅允许 `protocol ∈ {openai, ollama}` + loopback http；`legacy_protocols("lmstudio") == ["openai"]`；`config/model-profiles/lm-studio.json` 的本地通道在 `127.0.0.1:1234`；`config/environment/capability-requirements.yaml` 用 `http://127.0.0.1:1234/v1`。`config/models.yaml` 的 hash-embedding 是另一条独立内容管线，不是 semantic 索引。
- 因而规则：**完整固定索引绑定身份 =** `model=text-embedding-qwen3-embedding-0.6b` ∧ `provider=lmstudio` ∧ v1 `protocol=openai` ∧ `endpoint=http://127.0.0.1:1234/v1` ∧ `credential_ref=null`。这是可证一致的唯一集合；证据不足时不允许 `preserved:true`。

### 领域语义（`crates/archeaxis-domain/src/model_provider.rs`）

- 新常量：`INDEX_EMBEDDING_PROVIDER_ID="lmstudio"`、`INDEX_EMBEDDING_PROTOCOL="openai"`、`INDEX_EMBEDDING_ENDPOINT="http://127.0.0.1:1234/v1"`、`INDEX_EMBEDDING_DIMENSION="UNKNOWN"`、`INDEX_EMBEDDING_MODEL_VERSION="UNVERIFIED"`。
- `ResolutionContext.existing_embedding_models: &[String]` → `existing_embedding_bindings: &[ExistingEmbeddingBinding]`（含 model/protocol/endpoint/credential_bound/lane/profile_id）。旧字段移除，无同名/模型-ID 捷径。
- `is_fixed_index_model(model)`：固定 `model_id` + `provider_id=lmstudio` + 该 provider 的 v1 协议含 `openai`；用于 **primary 与每个 fallback 候选**。因此即使注册表将来出现同名 `ollama/text-embedding-qwen3-embedding-0.6b`，作为 primary 或 fallback 仍 `409 NEEDS_INDEX_REBUILD`（测试合成该模型进 registry 验证）。
- `embedding_identity` 先检查每个 binding 的 `model_id`（不同 → 保留旧错误消息的 409），再检查 `mismatch_dimension()`：`protocol` / `endpoint` / `credential_binding` 任一不符 → `409 NEEDS_INDEX_REBUILD`，消息仅说“模型 ID 相同但 protocol/endpoint/credential binding 未确认为固定本地 lmstudio openai 索引绑定”，不回显 endpoint/credential_ref 值。
- 全部匹配且至少一个 binding：`preserved:true`、`state:"PRESERVED"`、`migration:"NOT_REQUIRED"`、`identity_basis:"FULL_V1_IDENTITY_MATCH"`；无 binding：`preserved:false`、`existing_model_id:null`、`state:"NO_EXISTING_BINDING"`、`migration:"NOT_PERFORMED"`、`identity_basis:"NO_V1_BINDING"`。
- 永不声称持久向量索引/迁移成功：`index_persisted:false` 恒定（`migration:"NOT_REQUIRED"` 仅表示已证身份无需迁移，NOTICE/合同明示不表示存在持久索引或已执行迁移）；`dimension:"UNKNOWN"`、`model_version:"UNVERIFIED"`（维度/版本本就没有持久记录，未编造）。
- **选择说明**：未新增 `UNCONFIRMED`/`MODEL_ID_ONLY_UNCONFIRMED` 200 状态；同名但完整身份不匹配按“与固定实际索引冲突”处理为 fail-closed `409 NEEDS_INDEX_REBUILD`（用户允许二者）。`state` 枚举仍只有 `PRESERVED`/`NO_EXISTING_BINDING`；这是对旧行为最小的语义收紧。

### 负例覆盖

- 领域（`crates/archeaxis-domain/tests/model_provider.rs` 新测试 `embedding_identity_requires_the_complete_fixed_binding_identity_not_just_model_id`）：
  - 同名 Qwen + `protocol=ollama` → 409；同名 Qwen + `https://api.openai.com/v1` → 409；`127.0.0.1:1235/v1`、无 `/v1` 的 `127.0.0.1:1234`、`localhost:1234/v1`、`[::1]:1234/v1` → 409；`credential_bound=true` → 409；显式指定固定模型覆盖上述 unconfirmed binding 仍 409。
  - 两 lane：fast 好/deep 坏 与 fast 坏/deep 好，各自对 fast、deep 两种 resolve 都 409。
  - 跨身份 primary（openai/text-embedding-3-small）409；跨身份 fallback 409（无 binding 与有匹配 binding 均测）。
  - 合成同名 `ollama/text-embedding-qwen3-embedding-0.6b` 进 registry：primary 409、fallback 409。
  - 原 legacy 不同模型 409（含显式固定模型覆盖）、非 embedding purpose 不受旧 embedding binding 阻止、无 binding 不声称 preserved 等全部保留。
- API（`crates/archeaxis-api/tests/model_provider_api.rs` 新测试 `embedding_identity_requires_full_v1_binding_identity_not_just_the_same_model_id`）：每条均在 fresh DB 上以 **合法 v1 配置** PUT 后再 resolve，并验证拒绝后旧 v1 配置读回逐字节等于保存值：
  - protocol=ollama、其它 loopback 端口 1235、无 `/v1`、`[::1]`、绑 `aak_cred_…` credential → 全部 409，错误消息点名 `protocol`/`endpoint`/`credential_binding`，且不回显 `127.0.0.1`、`1235`、`api.openai.com`、`aak_cred_`。
  - 两 lane 任一不匹配（fast 坏/deep 好 以及 fast 好/deep 坏）→ fast、deep 两种 resolve 均 409。
  - 两 lane 都完整匹配 → fast、deep 都 200、`preserved:true`、新字段完整。
  - 经合法 v1 API 不能保存 https 云 embedding binding：v1 `validate` 限定 `openai-buffered` 只能 `material`，PUT 该配置返回 422 `MODEL_CONFIGURATION_INVALID`，旧配置仍 revision 0/空 bindings，resolve embedding 为 `preserved:false`/`NO_EXISTING_BINDING`。https 端点的完整身份拒绝在领域测试直接覆盖（纵深防御）。
  - **同名异协议 fallback 的 API 限制**：运行期 registry 只有一个 embedding 模型（lmstudio 固定 Qwen），无法通过真实 registry 表达“同名 Qwen + 其它 provider/protocol”的 fallback 路由；该候选层规则由领域合成 registry 测试覆盖。API 层已覆盖跨身份 fallback 409、同名重复 fallback 422 `FALLBACK_CYCLE`。
- 原 R4 保留：旧 v1 读回/重启后 resolve 输出一致（main test 在 restart 后 `embedding_after == bound_embedding`）；旧 binding 拒绝不改写；`readiness` 未授权/未接线/0 调用/SDK installed=false 的所有断言不变并通过。
- 红/绿：**RED**（临时恢复 model-id-only 检查 + 去掉 binding mismatch 检查，`r41-model-red-domain.log`）→ 新领域测试在 protocol=ollama 的 binding 上实际得到 `preserved:true, state:Preserved` 的 ResolvedRoute，断言 “incomplete binding identity must be refused” 失败（child exit 101，run INVALIDATED）；恢复后 GREEN 13 passed（见 §6）。

## 4. ④ Cherry NOTICE / 上游目录措辞

- 事实核验（真实 raw 文件）：`config/model-providers/upstream/data/models.json` 有 **603** 个模型带 `pricing`（含 `perMillionTokens` 历史公开价目）；`data/providers.json` 有 `endpointConfigs.*.baseUrl`、文档/计费/模型/官网 URL；其中 `metadata.website.apiKey` 的值均为公开控制台/文档 URL（如 `https://platform.deepseek.com/api_keys`），不是密钥。运行时 `registry.json` 快照不含 `pricing`、`perMillionTokens`、`endpointConfigs`、`baseUrl`、`apiKey`、`api_key` 或具体上游 endpoint host（如 `api.siliconflow.cn`），`policy.real_prices:false`、`credentials_included:false`、`real_calls:false`。
- `config/model-providers/NOTICE.md`：首段删除 “No prices are vendored or claimed.”，改为明确“不声明实时价格、无计费/费用承诺、无个人凭据/密钥、不发请求”；新增 “What the raw upstream files contain, and what the snapshot drops” 节，逐项写明 raw 含历史公开 catalog 数据（历史公开 price 字段、endpoint/documentation URL），运行时快照丢弃 price/endpoint/documentation-URL 字段；`metadata.website.apiKey` 是公开 console/documentation URL 而非 key；官方链接仅溯源。保留并强化：8 真实上游路径 + 第 9 本地同 blob 派生别名分别声明、`LICENSE` 单独、AGPL-3.0 整应用不迁移、`providers.json` 不是第九上游路径。原 8+1 表与 blob/SHA-256 未改。
- `scripts/contracts/generate_model_provider_contract.py`：docstring/输出注释同步；`policy.notes` 改为“生成快照丢弃价格/凭据/endpoint/account 字段”、新增 raw 文件含历史公开价目与 endpoint/documentation URL 的说明、更新 embedding 完整身份说明；生成 TS 头注释改为 “snapshot drops price/endpoint/documentation-url fields; no calls.”；重新生成 `registry.json` 与 `model-provider-contract.ts`，`--check` 通过。
- `tests/contract/test_model_provider_contract.py` 新断言：raw `models.json` 至少 500 条 `pricing/perMillionTokens`（实际 603）、raw providers 有 `endpointConfigs/baseUrl`、raw 有 `api.siliconflow.cn` 而 snapshot 无；NOTICE 不含 “no prices are vendored”/“No prices are vendored or claimed”；NOTICE 含 `historical public catalog data`、`historical public price fields`、`endpoint/documentation URLs`、`drops`、`metadata.website.apiKey`、`console/documentation URLs, not API keys`；registry 禁词新增 `endpointConfigs`；保留原 8+1、LICENSE、AGPL、blob 重算与 `--check` 断言。
- 上游 `upstream/**` 与 `LICENSE` 字节未改（blob/SHA-256 测试通过）。

## 5. ⑤ Schema / generator / DTO / fixtures / HTTP 合同

- `packages/contracts/v1/model-provider.schema.json`：`EmbeddingIdentity.required` 新增 `index_persisted`（const false）、`dimension`（const "UNKNOWN"）、`model_version`（const "UNVERIFIED"）、`identity_basis`（enum `FULL_V1_IDENTITY_MATCH`/`NO_V1_BINDING`）；`state`/`migration` 枚举保持不变。
- 重新生成：`config/model-providers/registry.json`（notes 变化）与 `packages/contracts/generated/model-provider-contract.ts`（类型与校验器同步）；生成器 `--check` → `model-provider registry and DTO are current`。
- Captured fixtures 重生成（ignored helper `capture_r4_contract_fixtures_once`，真实 Core HTTP Router 产出）：`captured/registry.json`、`captured/resolve-embedding-no-binding.json`、`captured/resolve-embedding-preserved.json` 同步新字段；`captured/rejection-cross-identity.json` 消息更新为含 provider/v1 protocol 约束；`rejection-embedding-legacy-conflict.json` 消息保持兼容未变。API 测试 live response 与 captured 全等。
- `tests/contract/test_model_provider_contract.py`：合成 fixture 的 EmbeddingIdentity 同步；增加缺失/错误新字段的 schema 负例（缺 `index_persisted`/`dimension`/`model_version`/`identity_basis`、声称 `index_persisted:true`、编造维度/版本/`MODEL_ID_ONLY` basis 均被拒）；captured 断言新字段与 basis 一致性。
- HTTP 合同 `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`：仅 §74 模型段（snapshot 措辞、embedding 完整身份、P19 零写）与 R277/R278 更新；未改 §3/§6 计数（仍 190），未碰 egress/public research 段（该共享文件中 egress 的 diff 属 teammate）。`tests/maintenance/test_contract_route_inventory.py` 通过。

## 6. 测试矩阵（真实读数）

| 检查 | 命令/run | 结果 | receipt |
| --- | --- | --- | --- |
| Domain model_provider | `dev.py --run-id r41-model-final3-domain … -p archeaxis-domain --test model_provider` | 13 passed, 0 failed | `LOCAL_PASS`, `child_exit=0`, `source_consistent=True` |
| API model_provider_api | `dev.py --run-id r41-model-final2-api … -p archeaxis-api --test model_provider_api` | 6 passed, 0 failed, 1 ignored（fixture helper） | `LOCAL_PASS`, `child_exit=0`, `source_consistent=True` |
| 旧 v1 domain | `dev.py --run-id r41-model-v1tests2 … -p archeaxis-domain --test model_configuration` | 7 passed | `LOCAL_PASS`, `consistent=True` |
| 旧 v1 API | `dev.py --run-id r41-model-v1api … -p archeaxis-api --test model_configuration_api` | 1 passed | `LOCAL_PASS`, `consistent=True` |
| 合同 + 路由清单 | `python -B -m pytest tests/contract/test_model_provider_contract.py tests/maintenance/test_contract_route_inventory.py -q` | 18 passed | 直接 pytest exit 0；日志 `r41-model-contract-final2.log` |
| 生成器一致性 | `python -B scripts/contracts/generate_model_provider_contract.py --check` | exit 0 | `r41-model-gencheck.log` |
| RED：旧 init read | `r41-model-red-api`（临时 `config::read`） | fresh resolve 返回 200 而非 503，断言失败 | child 101 / INVALIDATED（红探针） |
| RED：旧 model-only embedding | `r41-model-red-domain`（临时 model-id-only） | protocol=ollama binding 仍 `preserved:true`，断言失败 | child 101 / INVALIDATED（红探针） |
| Tauri 定向 P19 | `dev.py --run-id r41-model-tauri … --manifest-path src-tauri/Cargo.toml --bin ArcheAxis model_provider --offline --locked` | **NOT VERIFIED**：`serde_json = "=1.0.157"` locked，但离线 registry 只有 1.0.151/149/145 | `r41-model-tauri.log`；exit 101，依赖解析阶段失败，未编译/未跑测试 |
| 独立 release Core 二进制探针 | 未由本任务执行 | **NOT VERIFIED / 由 lead r41 probe 补** | 本任务已用真实 `Executor::open` + `runtime::router` + SQLite 文件验证同等 HTTP 路径 |
| 真实模型/SDK/网络 | 未执行（任务禁止） | NOT PERFORMED | 所有路由仍 `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED`、`invoked:false`、`real_calls:0`、`NOT_GRANTED` |

说明：工作树由多个 teammate 同时编辑，部分中途 run（如 `r41-model-v1tests`、`r41-model-capture`）的 dev receipt 因运行期间共享树 patch 变化被标记 `INVALIDATED`，但 `child_exit=0`、日志显示测试通过；表中列为 `LOCAL_PASS` 的 run 是结束于稳定树上的最终有效收据。红探针临时改动后已按备份 SHA-256 恢复并通过最终 green run。

## 7. 本任务变更文件

- `crates/archeaxis-domain/src/model_provider.rs`
- `crates/archeaxis-domain/tests/model_provider.rs`
- `crates/archeaxis-api/src/runtime/model_providers.rs`
- `crates/archeaxis-api/tests/model_provider_api.rs`
- `config/model-providers/NOTICE.md`
- `config/model-providers/registry.json`
- `config/model-providers/test-fixtures/captured/registry.json`
- `config/model-providers/test-fixtures/captured/rejection-cross-identity.json`
- `config/model-providers/test-fixtures/captured/resolve-embedding-no-binding.json`
- `config/model-providers/test-fixtures/captured/resolve-embedding-preserved.json`
- `scripts/contracts/generate_model_provider_contract.py`
- `packages/contracts/v1/model-provider.schema.json`
- `packages/contracts/generated/model-provider-contract.ts`
- `tests/contract/test_model_provider_contract.py`
- `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`（仅 §74 模型段 + R277/R278）
- `workspace/intake/20261225-dsh-backend/R41-MODEL-READONLY-IDENTITY.md`（本报告）
- 未跟踪/忽略证据：`.project-local/runs/be268a2d33/r41-model-evidence/*`、`.project-local/runs/be268a2d33/r41-model-*`、`.project-local/runs/r41-model-*.log`

## 8. 剩余风险 / 未验 / 需 lead 关注

1. **Tauri 定向未验**：离线 cargo registry 缺 `serde_json 1.0.157`，与本任务改动无关（本任务未改 `src-tauri/`；P19 两个命令的路由/白名单/请求体形状未变；成功响应只多 EmbeddingIdentity 的 additive 字段）。需在具备完整离线缓存的 runner 上补跑 `cargo test --manifest-path src-tauri/Cargo.toml --bin ArcheAxis model_provider --offline --locked`。
2. **独立 release Core 二进制探针未做**：本任务只跑了 axum Router + `Executor::open` + 真实 SQLite（属于真实 Core 代码路径，但非单独启动 release 二进制）；请 lead 的 r41 probe 覆盖 fresh DB `GET model-providers` 零写 / `resolve` 503 零写 / 初始化后读零写。
3. **行为变化**：fresh DB 直接 `POST /model-providers/resolve` 以前返回 200（并创建 identity），现在返回 503 `MODEL_CONFIGURATION_UNAVAILABLE`；已有 UI/客户端若在未初始化 workspace 上直接调用 P19 resolve，需要先走既有 v1 `GET /model-configuration`（或其它既有初始化入口）。已同步更新既有 R4 测试的 setup 并写入 HTTP 合同/NOTICE。请 lead 确认没有其它调用方/探针假设 fresh resolve=200。
4. **同名异协议 fallback 的 API 表达限制**：真实 registry 只有 `lmstudio/text-embedding-qwen3-embedding-0.6b` 一个 embedding 模型，故“同名 Qwen + 其它 provider/protocol 的 fallback”无法通过真实 HTTP registry 构造；已用领域合成 registry 验证候选层拒绝，API 已测跨身份 fallback 409 与同名重复 422。
5. **维度/版本**：没有持久维度/模型版本证据，合同输出 `UNKNOWN`/`UNVERIFIED`；没有持久向量索引，未声称迁移。若未来接受持久索引或维度核验，需要另有实现与合同变更。
6. **共享树并发**：`git status` 中其它 teammate 的 docs/egress/provenance/test 文件非本任务产物；`model.patch` 对共享 HTTP 合同文件包含其并行 hunk，评审时请只认 §74/R277/R278 的模型改动。未提交，等待 lead 汇总。
