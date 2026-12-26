# R4 模型接入：embedding 实际索引身份/409 + 请求边界-DTO 严格一致 + P19 只读 Tauri 命令 + Cherry 8+1 NOTICE

日期：2026-12-26（task-19；R4；R3 冻结 9c677ebd / clean df6754f 之后；当前 dev HEAD e05e1d3c，含 DOT 前端增量 19647549）
状态：**本地源码切片实现并定向测试通过（真实读数见 §3；真实模型/SDK/外网调用 0 次；无 commit/push/stash/reset；未改 DOT/UI 组件）。**
写范围：仅本任务列明的共享文件与 `config/model-providers/**`、`workspace/intake/20261225-dsh-backend/R4-MODEL-P19.md`；未碰 egress 的 `public-research-egress.ts`/schema、未碰 `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md`；HTTP 合同仅改 §74 model-provider 段与 R277/R278 两行（public research P05 段与 bulk 的 `public-research-p05.schema.json` 行属于 r4-egress-p05）。

## 0. 结论

- **① embedding 实际索引身份（PASS）**：以 `semantic.rs` 的固定实际身份 `text-embedding-qwen3-embedding-0.6b`（`INDEX_EMBEDDING_MODEL_ID`）为约束；主 embedding 模型**与每个 fallback 候选**都必须 `model_id` 相等，跨身份（含 `openai/text-embedding-3-small`）一律 `409 NEEDS_INDEX_REBUILD`，**即使没有任何 v1 binding**。v1 embedding binding 与解析模型/实际身份冲突时同样 `409 NEEDS_INDEX_REBUILD`。`EmbeddingIdentity` 改为 `{existing_model_id, index_model_id, preserved, state, migration}`：匹配 binding 时 `preserved=true/state=PRESERVED/migration=NOT_REQUIRED`；**无 binding 时 `preserved=false/existing_model_id=null/state=NO_EXISTING_BINDING/migration=NOT_PERFORMED`**，不再假称索引可迁移；旧 v1 读写/重启语义不变。
- **② 请求边界与生成 DTO 严格一致（PASS）**：Rust `serde`（`deny_unknown_fields`、enums、类型）+ 新 `validate_request`（`ModelId` 正则/≤160 字符、`fallback` ≤8）与 JSON Schema + 生成 TS validator 判定一致；原 `Json` 原始拒绝统一映射为 `422 {error:"MODEL_RESOLVE_REQUEST_INVALID", message}`（不再是裸 400 / serde 原文）。共享 fixtures 48 例（24 schema-invalid、16 resolver 语义拒绝、8 接受）被 Rust 领域测试、真实 Core HTTP 测试、Python `jsonschema` 与 Node 生成 TS validator 使用同一批请求。
- **③ P19 两个固定同源只读 Tauri/CoreOperation 命令（PASS）**：`model_providers_list` → `GET /api/v1/model-providers`（payload 必须为空对象）；`model_provider_resolve` → `POST /api/v1/model-providers/resolve`，payload `{body:{purpose,lane,model?,fallback_mode?,fallback?}}` 严格白名单/类型/长度/枚举/`maxItems:8`，在 `route` 阶段拒绝 url/endpoint/headers/额外键/未知字段，早于任何 HTTP client/socket。`core-command.schema.json` 与生成 `core-contract.ts` 同步（后者 diff 仅 `CoreOperation` 一行）。`ResolvedRoute` 新增四态 `readiness`；`execution`/`authorization` 原语义不动：`installed=false`、`authorization=NOT_GRANTED`、`invoked=false`、`real_calls=0`。生成 DTO（`assertModelProviderDto`）在 Node 中校验捕获的真实 registry/resolve/refusal 响应；API 测试断言实时响应与捕获值逐字段相等。
- **④ 逐步统一第一步（PASS，只读、不接线）**：resolver 仅读既有 v1 `model-configuration`（不新表/不第二配置库/不双写），每个 `ResolvedRoute` 增加安全 `legacy_configuration`：purpose→v1 映射（`speech`→`none`）、binding 是否存在、`profile_id`、`credential_bound`（仅 boolean，绝不出现 `credential_ref`/endpoint/密钥）、`protocol_match`/`model_match` 可空布尔、revision、已知权限门 `answer→machine.answer` / `embedding→search.semantic`（`capability_settings::is_enabled` 实读，`ENABLED`/`DISABLED`），其他 purpose 为 `NO_KNOWN_GATE`（不编造；`protocol_match` 无已知 v1 协议亲和时为 `null`）；配置读失败 `503 MODEL_CONFIGURATION_UNAVAILABLE`，已知权限门读失败 `503 MODEL_CAPABILITY_GATE_UNAVAILABLE`（fail-closed、不回显任何存储内容/SQL/表名）；`document_check`/`embedding`/`speech` 仍 `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED`，不调用真实模型/SDK/worker，不加第二配置库。
- **⑤ Cherry MIT 8 上游 + 第 9 本地重复派生（PASS）**：`catalog.source_files` 仅 8 个真实上游路径；根 `providers.json` 单列为 `catalog.local_duplicates[0]`（`local_duplicate_of:"data/providers.json"`、同 blob `b8c915da…8b4e`/同 sha256 `1e0a0851…6218`、`vendored_as:"upstream/providers.json"`），不计入 upstream count；`LICENSE` 仍单独 vendored 为 `license_file`（不算 source component）。loader 固定 8 path/blob 集合 + 1 duplicate 规则，拒绝缺/多/错 blob、伪造 duplicate blob、duplicate 自引用/指向非 source、把 duplicate 塞进 `source_files`、价格/凭据字段。NOTICE 明文：历史研究价格信息≠实时价格（registry 无价格字段、无费用承诺）；官方仓库/文档链接只是溯源、不是 API 密钥/凭据，registry 无密钥、不授权调用、外发仍需既有逐次授权/凭据；SDK 文本仍未 vendored。
- **⑥ 合同/测试/文档（PASS，见 §3 读数）**：HTTP 合同 §74 / R277 / R278 同步（不改 §3/§6 计数 190、不碰 egress/public research 段、不动 docs 索引）；`generate_model_provider_contract.py --check` current；`check_vnext_contracts.py` passed；契约+路由库存+编号+验证映射+bulk matrix 109 passed；真实 Core HTTP/SQLite 测试覆盖 409、无 binding 不 preserved、旧 v1 配置无损、旧 embedding binding 冲突 409、legacy 字段、fail-closed、无真实模型。

## 1. 改动文件清单

修改（本任务）：

| 路径 | 改动 |
| --- | --- |
| `config/model-providers/NOTICE.md` | 8+1 许可记账、第 9 本地重复、LICENSE 单列、历史价格≠实时价格、链接≠凭据、R4 embedding/legacy/readiness/strict 边界说明 |
| `config/model-providers/registry.json`（生成） | `catalog.source_files` 8 项；新增 `catalog.local_duplicates[0]`；policy notes 增补 R4 声明（无价格/凭据/链接声明/8+1/License 单列） |
| `scripts/contracts/generate_model_provider_contract.py` | 去掉根 `providers.json` 的 upstream pin；新增 `LOCAL_DUPLICATE` 校验与输出；registry 注释/notes 更新 |
| `packages/contracts/v1/model-provider.schema.json` | `LocalDuplicate`、`Catalog.local_duplicates`、`source_files` min/max 8；`EmbeddingIdentity` 新字段/语义；新增 `LegacyConfiguration`、`Readiness`；`ResolvedRoute` 必填字段 |
| `packages/contracts/generated/model-provider-contract.ts`（生成） | 新类型 + 校验常量重算（17 行变化） |
| `crates/archeaxis-domain/src/model_provider.rs` | `INDEX_EMBEDDING_MODEL_ID`；`model_id_is_valid`/`validate_request`；embedding 主/回退/旧 binding 约束与 `NEEDS_INDEX_REBUILD`；`EmbeddingIdentityState`/`EmbeddingMigration`；`ResolutionContext`/`LegacySnapshot`/`LegacyBinding`/`LegacyGate`；`LegacyConfiguration`、`readiness` 四态；8+1 source 校验；旧/新结构 `deny_unknown_fields` |
| `crates/archeaxis-domain/tests/model_provider.rs` | 12 个领域测试（新 embedding 语义、shared fixtures、8+1 loader 负例、readiness 四态、legacy 安全块/不造门、请求边界） |
| `crates/archeaxis-api/src/runtime/model_providers.rs` | resolver 读取 v1 配置 + 两个已知门（单次 Store 读）；构造 `LegacySnapshot`/`ResolutionContext`；`JsonRejection`→`422 MODEL_RESOLVE_REQUEST_INVALID`；fail-closed 503；`validate_request` 先于状态读取；保持只读 |
| `crates/archeaxis-api/tests/model_provider_api.rs` | 5 项集成测试（4 普通 + 1 `#[ignore]` 捕获夹具再生成）：fixtures、四项 readiness、legacy、captured 相等、409 三角、旧配置/重启、fail-closed（坏配置/缺表）、真实 Core+SQLite，无真实模型 |
| `src-tauri/src/core_bridge.rs` | 仅追加：`Operation::{ModelProvidersList, ModelProviderResolve}`、`model_provider_model_id`/`model_provider_resolve_body`、route 两臂、resolve 16 KiB 请求上限、`mod model_provider_routes` 两个测试；未改任何既有/egress 命令与校验 |
| `packages/contracts/v1/core-command.schema.json` | enum 追加 `model_providers_list`、`model_provider_resolve`（+2 行） |
| `frontend/src/api/generated/core-contract.ts`（生成） | 仅 `CoreOperation` 一行加入两命令（`git diff --numstat` = 1/1） |
| `tests/contract/test_model_provider_contract.py` | 11 个契约测试（R4 schema/8+1、shared fixtures 与 JSON Schema、captured 响应与 R4 语义、Node 生成 TS validator、NOTICE/生成器） |
| `tests/contract/test_bulk_schema_matrix.py` | 仅更新 `model-provider.schema.json` 一行说明（保留 r4-egress-p05 加的 `public-research-p05.schema.json` 行） |
| `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` | 仅 §74 model-provider 段落 + R277/R278 两行：R4 请求边界/readiness/embedding 409 与无 binding 语义/legacy 统一/P19 Tauri 命令；未改 §3/§6 计数、未碰 egress/public research 段、未动 docs 索引 |
| `workspace/intake/20261225-dsh-backend/R4-MODEL-P19.md` | 本报告 |

新增：

| 路径 | 作用 |
| --- | --- |
| `config/model-providers/test-fixtures/resolve-boundary-cases.json` | 48 个共享 `ResolveRequest` 边界用例：`request` + `request_schema_valid` + `rejection` + `status`（24 schema-invalid / 16 resolver 拒绝 / 8 接受；含 2 个 `NEEDS_INDEX_REBUILD` 409） |
| `config/model-providers/test-fixtures/captured/registry.json` | 真实 Core `GET /api/v1/model-providers` 捕获响应（与 tracked snapshot 相等） |
| `config/model-providers/test-fixtures/captured/resolve-*.json`（6 个） | 真实 Core resolve 捕获：`answer-deep`、`speech-fast`、`document-check-deep`、`embedding-no-binding`、`answer-deep-v1-bound`、`embedding-preserved` |
| `config/model-providers/test-fixtures/captured/rejection-*.json`（3 个） | 真实 Core 拒绝捕获：`request-invalid`(422)、`cross-identity`(409)、`embedding-legacy-conflict`(409) |

说明：`.project-local/tmp/gen_r4_fixtures.py`、`run_tauri_model_r4.cmd` 属 ignored 运行脚本（未改旧 `run_tauri_egress_test.cmd`）。`crates/archeaxis-api/tests/public_research_egress.rs`、`docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md` 的改动属于并行 agent，不是本任务。

## 2. 逐项验收对照

| 要求 | 结论 | 证据（测试/断言） |
| --- | --- | --- |
| ① 主 embedding 跨实际身份 → 409 | **PASS** | `registry.resolve(embedding, model=openai/text-embedding-3-small)` → `NEEDS_INDEX_REBUILD`/409（领域 `embedding_identity_is_constrained...`；fixture `embedding cross-identity primary`；API 真实 Core 409；captured `rejection-cross-identity` 相等） |
| ① fallback embedding 候选跨身份 → 409 | **PASS** | `embedding cross-identity fallback`（fallback=`openai/text-embedding-3-small`）领域 409；API 在无 binding 与匹配 binding 两种状态均 409；fallback 循环内逐候选检查 |
| ① 无 v1 binding 不得 `preserved:true` | **PASS** | 初始 Core `embedding_identity == {"existing_model_id":null,"index_model_id":"text-embedding-qwen3-embedding-0.6b","preserved":false,"state":"NO_EXISTING_BINDING","migration":"NOT_PERFORMED"}`（API 断言 + captured `resolve-embedding-no-binding` + Python 语义断言） |
| ① 匹配 binding 仍 `preserved:true` | **PASS** | 保存 v1 配置后 `embedding_identity == {existing_model_id:INDEX, index_model_id:INDEX, preserved:true, state:"PRESERVED", migration:"NOT_REQUIRED"}`；重启后响应逐字段相等（captured `resolve-embedding-preserved`） |
| ① 旧 embedding binding 冲突 → 409 | **PASS** | 旧 `legacy-qwen-embedding-v0`：默认路由/显式 fixed 模型/跨身份模型/显式 cross fallback 全部 409 `NEEDS_INDEX_REBUILD`；旧配置 rev1/bindings 原样保留、重启后仍 409 且不重写（API 第二测试；captured `rejection-embedding-legacy-conflict` 相等） |
| ① 旧 v1 配置读写/重启语义不变 | **PASS** | machine PUT 403；GET rev0→PUT rev1；stale revision 409 `MODEL_CONFIGURATION_CONFLICT`；旧 restore_epoch 409；改 embedding binding 的 PUT 422 `NEEDS_INDEX_REBUILD`；重启后 revision/profiles/bindings/resolver 输出一致 |
| ① schema/TS/Rust/响应示例/测试同步 | **PASS** | `EmbeddingIdentity` 五字段 required；registry schema 经 Draft202012 校验；`--check` current；captured/正向 fixtures 经 Python+Node 校验 |
| ② Rust 边界与 schema/TS 一致（fallback≤8、ModelId pattern/≤160、类型、未知字段、默认值、null/缺失） | **PASS** | 48 例共享 fixture：Rust `serde`+`validate_request` 接受集合 == `request_schema_valid`；Python `jsonschema` 与 Node `assertModelProviderDto` 对同一批逐例一致（API fixture 循环、领域 `shared_boundary_fixtures...`、Python `test_shared...`、Node 测试） |
| ② 语义负例（重复/自引用/隐式回退/跨能力/未知/embedding 409） | **PASS** | fixtures 16 个语义拒绝 + API 显式 cases：`FALLBACK_CYCLE`、`FALLBACK_DUPLICATE`、`IMPLICIT_FALLBACK_REFUSED`、`FALLBACK_CANDIDATES_REQUIRED`、`FALLBACK_CAPABILITY_MISMATCH`、`FALLBACK_UNKNOWN_MODEL`、`FALLBACK_UNKNOWN_PROVIDER`、`MODEL_UNKNOWN`、`MODEL_PROVIDER_UNKNOWN`、`MODEL_CAPABILITY_MISMATCH`、`NEEDS_INDEX_REBUILD` |
| ② 422 统一 envelope（非裸 serde/400） | **PASS** | `JsonRejection` → `422 {"error":"MODEL_RESOLVE_REQUEST_INVALID","message":...}`；API cases：`fallback_mode:"auto"`、`allow_fallback:true`、未知 purpose、`fallback:null`、fallback 对象项、9 项 fallback、161 字符 model 均 422 该 error `{error,message}`；captured `rejection-request-invalid` 相等 |
| ② 不破坏正例/默认值 | **PASS** | 7 用途×2 lane 全解析；`model` 缺失/null、`fallback_mode` 缺失→none、`fallback` 缺失/空、8 项 fallback、160 字符 ModelId 均 schema-valid；8 接受 fixtures 全 200 |
| ③ P19 两个命令 + Operation 枚举 + route | **PASS** | `core_bridge.rs` 追加两枚举/两 route；`cargo test ... --bin ArcheAxis model_provider` 2 passed；schema `every_schema_command_is_accepted_by_the_host_contract` 与 `core-command.schema.json` 同步 |
| ③ payload 严格白名单/类型/长度、route 阶段拒绝、不建 client | **PASS** | 40+ 负例：外层 url/endpoint/headers/额外键/缺 body/body 非对象；内层 allow_fallback/url/endpoint/headers/sql/extra；purpose/lane 缺失/非法/类型错；model 数字/空/无斜杠/大写 provider/空格/超长；fallback_mode 非法/null；fallback null/string/对象项/数字项/null项/坏项/超长项/9 项；全部 `CORE_COMMAND_MODEL_PROVIDER_PAYLOAD_INVALID`；`model_providers_list` 非空 payload → `CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED`；绑定但从未 accept 的 listener 证明 0 次连接；route 校验先于 `execute` 建 client |
| ③ 正例精确转发/同源 | **PASS** | `route` 返回固定 GET/POST path 与原 body（不补默认值）；合成 loopback 捕获 2 请求：`GET /api/v1/model-providers`（无 body）、`POST /api/v1/model-providers/resolve`（完整 body 原样）；带 launch token；使用 owned synthetic fixture，非真实 Core/模型 |
| ③ 生成 `core-contract.ts` diff 仅 CoreOperation | **PASS** | `generate_core_document.py` 重算；`git diff --numstat` = `1 1`；新增行含 `"model_providers_list" | "model_provider_resolve"`；旧命令全部保留 |
| ③ 四态 readiness：已登记/SDK 未装/未接线/未授权；无 SDK 与 SDK 未装区分 | **PASS** | `Readiness{registered,sdk_pin_required,sdk_installed,execution,wired,authorization,invoked,real_calls,classification}`：hosted=`[REGISTERED, SDK_NOT_INSTALLED, NOT_WIRED, NOT_GRANTED]`；lmstudio=`[REGISTERED, SDK_NOT_INSTALLED, EXISTING_CHANNEL_NOT_WIRED, NOT_GRANTED]`；local-kokoro=`[REGISTERED, SDK_NOT_APPLICABLE, EXISTING_CHANNEL_NOT_WIRED, NOT_GRANTED]`（不谎称 SDK 未装）；`wired=false`、`authorization=NOT_GRANTED`、`invoked=false`、`real_calls=0`；`execution.state`/`authorization` 原字段保留 |
| ③ `installed=false`/`NOT_GRANTED`/`invoked=false`/`real_calls=0` 不变 | **PASS** | registry 全部 `installed=false`；所有 route/readiness 断言；captured 响应 Python 断言 |
| ③ 生成 DTO 响应验证（真实/捕获） | **PASS** | Node `--input-type=module` 导入生成 TS：校验 tracked captured `Registry`、6 个 `ResolvedRoute`、3 个 `Rejection`，并拒绝 `readiness.wired=true` 的变异；Python 同时用 `jsonschema` 校验同一批 captured；API 测试实时响应 == captured |
| ④ legacy 安全块：binding/purpose 映射/profile_id/credential bool/protocol+model match/revision/权限门 | **PASS** | `answer`：`binding_present=true, profile_id:"local-text", credential_bound:false, protocol_match:false, model_match:false, permission_gate:"machine.answer", state:"ENABLED", revision:1`；`embedding`：`profile_id:"local-embed", protocol_match:true, model_match:true, gate:"search.semantic"`；`speech`：`v1_purpose:"none", binding_present:false, gate:null, state:"NO_KNOWN_GATE"`；`document_check`/`material`：`NO_KNOWN_GATE`；anthropic 默认 deep：`protocol_match:null`（不编造）；`credential_bound` 仅 boolean |
| ④ 绝不暴露 credential_ref/endpoint/密钥 | **PASS** | 响应断言不含 `127.0.0.1`/`aak_cred_`/`credential_ref`/`endpoint`/`synthetic-answer-model`；`legacy_configuration.note` 也不含这些字段名（仅说明无 transport address/credential reference/key）；note 文本已同步为捕获值 |
| ④ 读配置/权限失败 fail-closed | **PASS** | 破坏存储 v1 JSON → 3 个 purpose 均 `503 MODEL_CONFIGURATION_UNAVAILABLE`，不回显 `not-json`/`workspace_meta`；恢复原行后 rev1/embedding preserved 正常。`ALTER TABLE capability_settings RENAME` → answer/embedding `503 MODEL_CAPABILITY_GATE_UNAVAILABLE`，不回显表名/gate；无已知门 purpose 仍 200 `NO_KNOWN_GATE` |
| ④ 不接线/不调用/不建第二配置库 | **PASS** | 无新表/迁移/写路径；resolver 仅 `store.submit_wait` 读 `model_configuration::read` + `capability_settings::is_enabled`；`document_check/embedding/speech` 仍 `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED`；`real_calls=0`；无网络/无 SDK import |
| ⑤ 8 real upstream + 1 local duplicate；LICENSE 单列 | **PASS** | registry：`source_files` 8 条（含 `data/providers.json`），`local_duplicates` 1 条（`providers.json`，blob/sha256 与 `data/providers.json` 相同，`vendored_as:"upstream/providers.json"`，not in source/vendored set）；`license_file:"LICENSE"` 单独；`upstream/` 实际 9 文件 + 根 `LICENSE`；Python 重算 blob/sha256 并断言根 providers.json 字节==data/providers.json；生成器断言 duplicate 同 blob；Rust loader 固定 8 path/blob 集合 |
| ⑤ 负例：duplicate 不重复计数/不伪造 blob；source 缺/多/错 blob 拒绝 | **PASS** | 领域 loader 负例：缺 `src/registry.ts`、加第 9 源（root providers.json）、错 blob（全 0）、duplicate 伪造 blob/sha256、duplicate 自引用、duplicate 移入 sources、duplicate 列表空 → 全部 `REGISTRY_SOURCE_INVALID`；Python schema 负例：缺源/第 9 源/错 blob 形态/duplicate 移入/空/2 条/伪造 blob/错 `local_duplicate_of`/错 path/多余 credential/缺 note 均 Registry schema invalid |
| ⑤ 不含 price/credential 字段；NOTICE 两段明文 | **PASS** | Registry/模型/来源结构 `additionalProperties:false` + Rust `deny_unknown_fields`：加 `pricing`/`credential_ref` → schema invalid / `REGISTRY_MALFORMED`；registry 文本无 `pricing/perMillionTokens/apiKey/api_key/baseUrl`；policy notes 与 NOTICE 明文 `not a real-time price`、`not API keys or credentials`、链接仅溯源、无密钥、仍须既有逐次授权/凭据；SDK 文本未 vendored 现状保留 |
| ⑥ HTTP 合同 R277/R278/P19/语义；不改计数/egress 段 | **PASS** | §74 更新；R277 行含 8+1+LICENSE 与 `model_providers_list`；R278 行含 422 边界、readiness 四态、embedding 409/无 binding、legacy、fail-closed、P19 `model_provider_resolve`；§3/§6 190 行未动；public research P05 段未由我改（egress 自改）；docs 索引未碰 |
| ⑥ 生成器 `--check`、契约、路由库存/编号/验证映射/bulk matrix | **PASS** | `generate_model_provider_contract.py --check` → `model-provider registry and DTO are current`；`check_vnext_contracts.py` → passed；pytest 5 文件 **109 passed**（其中 model-provider 11 项） |
| ⑥ 真实 Core HTTP 测试 | **PASS（harness 模式）** | `model_provider_api` 4 passed + 1 ignored；真实 `archeaxis_api::runtime::router(Executor::open(...))` + 真实 SQLite；非独立 `archeaxis` 进程/安装版/TCP 监听验收 |
| ⑥ 无真实模型/SDK/外网/凭据 | **PASS** | 全测试仅合成 JSON/HTTP/临时 SQLite；`real_calls=0`；无 SDK import；无网络；无凭据写入；fail-closed 测试是故障注入（改坏临时 DB 行/重命名临时 capability 表） |
| 不改 DOT/UI；不 commit/push/stash/reset | **PASS** | 未触碰 DOT 前端 UI 组件；`frontend/src/api/generated/core-contract.ts` 仅生成器一行；工作树未提交 |

## 3. 命令与真实读数（含 INVALIDATED 如实）

Python：`D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`；Rust 经 `scripts/runtime/dev.py --run-id ... --task ... -- cmd /c scripts\ci\cargo_test.bat ...`；Tauri 经 `.project-local/tmp/run_tauri_model_r4.cmd`（复制 egress 模板仅改 filter 为 `model_provider`，旧脚本未改）；构建/日志均 D 盘 `.project-local`（`runs/be268a2d33/<run-id>/`）。

| run-id / 命令 | 子进程真实读数 | dev.py 收据 |
| --- | --- | --- |
| `r4-model-dom-01`：`cargo test -p archeaxis-domain --test model_provider --release --offline --locked` | **11 passed, 1 failed**（`embedded_registry_is_valid...`：note 措辞含 `pricing` 子串触犯旧禁词断言；非实现逻辑错误） | exit 1；已修（generator note 改 “price information”）并重生成 registry/TS |
| `r4-model-dom-02`：同上 | **12 passed, 0 failed**（0.00s 内测试；33.26s 编译） | **LOCAL_PASS，exit 0，source_consistent=true** |
| `r4-model-capture-01`：`cargo test -p archeaxis-api --test model_provider_api capture_r4_contract_fixtures_once -- --ignored --exact --nocapture` | 1 passed（首轮捕获，后因 note 措辞变更重捕） | exit 1（INVALIDATED：并发写窗口；child_exit_code 0） |
| `r4-model-capture-02`：同上 | **1 passed**；写出 10 个 captured fixtures | **INVALIDATED**（exit 3，source_consistent=false，child_exit_code=0；捕获结果有效，见 `config/model-providers/test-fixtures/captured/`） |
| `r4-model-api-01` / `r4-model-api-02`：`cargo test -p archeaxis-api --test model_provider_api --release --offline --locked` | 两次均 **4 passed, 0 failed, 1 ignored**（0.06s 内测试；ignored 为夹具再生成 helper） | 两次 **INVALIDATED**（source_consistent=false；child_exit_code=0；并发写窗口） |
| `r4-model-api-03`（最终收据，静默窗口） | **4 passed, 0 failed, 1 ignored**（0.05s 内测试） | **LOCAL_PASS，exit 0，source_consistent=true，source_patch_sha256=`1ff3b083d6302a04dd551de359bd7dc2c00c1bee87fde9b369d1ce20b50f6593`** |
| `r4-model-tauri-01`：`cmd /c .project-local\tmp\run_tauri_model_r4.cmd`（`--bin ArcheAxis model_provider`） | **1 passed, 1 failed**：新测试把 `payload: []` 交给 helper `serde_json::from_value::<Request>().unwrap()`，实际 envelope 在 `Request` 反序列化阶段已拒绝（`CORE_COMMAND_PAYLOAD_OBJECT_REQUIRED`）；产品行为正确、测试期望位置错 | exit 101；已把该用例改为直接断言 envelope 拒绝并保留其余 40+ route 负例 |
| `r4-model-tauri-02` / `r4-model-tauri-03`：同上 | 两次均 **2 passed, 0 failed**（170 filtered；0.00s 内测试；tauri-03 编译 13.86s） | 两次 **INVALIDATED**（source_consistent=false；child_exit_code=0） |
| `r4-model-tauri-04`（最终收据，静默窗口） | **2 passed, 0 failed**（170 filtered；0.00s 内测试） | **LOCAL_PASS，exit 0，source_consistent=true，source_patch_sha256=`1ff3b083d6302a04dd551de359bd7dc2c00c1bee87fde9b369d1ce20b50f6593`** |
| `generate_model_provider_contract.py --check` | `model-provider registry and DTO are current` | exit 0 |
| `generate_core_document.py`（重生成 core-contract.ts） | 写入；`git diff --numstat frontend/src/api/generated/core-contract.ts` = `1 1`（仅 CoreOperation 行） | — |
| `pytest tests/contract/test_model_provider_contract.py -q` | **11 passed in 1.04s**（含 Node 生成 TS validator 测试） | exit 0 |
| `pytest tests/contract/test_model_provider_contract.py tests/contract/test_bulk_schema_matrix.py tests/maintenance/test_contract_route_inventory.py tests/maintenance/test_contract_number_consistency.py tests/maintenance/test_contract_verification_map.py -q` | **109 passed in 2.95s** | exit 0 |
| `python -B scripts/ci/check_vnext_contracts.py` | `contracts-vnext check passed: structure ok and the language boundary agrees on protocol major 1` | exit 0 |

关于 INVALIDATED：本窗口同时有 r4-egress-p05 / r4-index 写文件，凡 run 期间源树指纹变化，dev.py 记 `INVALIDATED`（exit 3、`source_consistent=false`），但 `child_exit_code=0` 与子进程日志中的 passed/failed 是实测；本报告如实分列，不把 INVALIDATED 写成 LOCAL_PASS。最终两次静默窗口收据见 `r4-model-api-03` / `r4-model-tauri-04` 行：两者同 patch `1ff3b083…f6593`、均 LOCAL_PASS；`r4-model-dom-02` 的 LOCAL_PASS patch 为 `50125df8…df41c`（其后仅写本报告，不改源码）。

其他环境事实：首次不经 dev.py 直接 `cmd /c run_tauri_model_r4.cmd` 的尝试因该 shell 无 MSVC `cl.exe` 环境在原生依赖 `cc-rs` 构建失败（非代码错误）；经 `scripts/runtime/dev.py` 运行后编译通过（已有 `.project-local/build/tauri` overlay + cargo 缓存）。捕获/最终运行均未改动真实用户数据；API 测试的 SQLite 是 `tempfile::tempdir()`。

同窗口并行 agent `r4-egress-p05` 的 P05 重跑收据（由该 agent 提供并回写其报告；本任务仅记录、未运行其命令）：`dsh-p05-contract-r3` 289 passed、`dsh-p05-core-r4` 13 passed/0 failed、`dsh-p05-tauri-r3` 3 passed/0 failed（169 filtered），三条均 `LOCAL_PASS`/`source_consistent=true`，共同 `source_patch_sha256=105429bb0d1c43a0c3048e69b9b6117c1bf6c8e179aab51fceca8cac40b1baf1`；该 patch 相对本任务最终收据 `1ff3b083…f6593` 的差异仅为 `R4-MODEL-P19.md` 的报告写入（代码/测试相同），此后本报告追加的这一段 P05 记录同属文档差异。

## 4. 红灯 → 绿灯（如实）

- **没有保留"实现前先跑新断言得红"的独立回执**：新测试与新实现同批改写；旧断言（`source_files.len()==9`、无 binding 时 `preserved==true`）正是被新断言替换的对象。本报告不把这种"代码结构上会红"写成"已实按红灯"。
- 实际按下的红灯有 3 次，均记录在上表：
  1. `r4-model-dom-01`：实现后首次运行 11 passed / 1 failed（note 含 `pricing` 被旧禁词断言命中）→ 改 generator note + 重新生成 → `r4-model-dom-02` 12/12 绿且 LOCAL_PASS。
  2. `r4-model-tauri-01`：1 passed / 1 failed（测试 helper 在 envelope 拒绝后 unwrap 失败）→ 测试改为断言 envelope 拒绝 → `r4-model-tauri-02/03` 2/2 绿（子进程；收据 INVALIDATED）。
  3. 首次直接 cmd（非 dev.py）Tauri 构建因 `cl.exe` 环境失败 → 改经 dev.py 构建成功。
- Rust 领域层对旧行为的反例还有：loader 缺/多/错 blob 负例与 `pricing`/`credential_ref` 字段被 `deny_unknown_fields` 拒绝（`r4-model-dom-02` 中实际执行通过）；API fail-closed 用真实临时 DB 故障注入实际按下（`r4-model-api-01/02` 通过）。

## 5. 边界、未验与遗留

- **未验/未做**：真实供应商/模型/SDK/外网调用与资格；真实价格/账单；安装版 Tauri 应用/独立 `archeaxis` 进程/TCP 监听验收；真实向量索引迁移或重建（本切片只拒绝/不执行）；`document_check` worker、embedding 执行、Kokoro 语音的实际接线；全仓完整测试套件（只跑了本任务定向 + 相关门禁）。
- **legacy 映射的已知空白**：v1 没有 `speech` purpose（`v1_purpose:"none"`）；`retest/material/document_check/companion` 目前无已知 capability gate（`NO_KNOWN_GATE`），未统一、未编造；`protocol_match` 仅在既有 v1 协议词表（`openai`/`ollama`/`openai-buffered`）与 provider 有明确亲和时给布尔，否则 `null`（不评估）；`credential_bound` 仅布尔，不报告 credential 可用/有效/已授权。
- **readiness 语义**：`SDK_NOT_INSTALLED` 仅表示 pinned SDK 未确认安装（当前全部 `installed=false`）；`SDK_NOT_APPLICABLE` 仅指 local-kokoro 无外部 SDK；`wired=false` 始终成立；这不是调用资格或质量认证。
- **捕获夹具**：`config/model-providers/test-fixtures/captured/*.json` 由真实 Core HTTP（release router + SQLite）一次捕获并提交为静态夹具；`model_provider_api.rs` 保留 `#[ignore]` 的再生成 helper（`capture_r4_contract_fixtures_once`）；夹具中的 `legacy_configuration.note` 与当前实现一致。若后续人为改 `core_bridge` 或 resolver 字段，需要重跑该 ignored helper 并同步 Node/Python 断言。
- **共享文件**：`tests/contract/test_bulk_schema_matrix.py` 的 `public-research-p05.schema.json` 行、`docs` 的 P05 段、`tests/contract/fixtures/public_research_p05_core_capture.json`、`tests/contract/test_public_research_p05_contract.py`、`packages/contracts/**/public-research-p05*`、`workspace/intake/.../R4-P05-EGRESS-CONTRACT.md`、`R4-PUBLIC-INDEX-REPAIR.md`、`AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md` 均属并行 agent，本任务未改/未回滚。
- **未 commit/push/stash/reset**；工作树改动待 lead 整合；无第二配置库、无新表、无新 HTTP 路由（R277/R278 仍为 188→190 的两条既有行）。
