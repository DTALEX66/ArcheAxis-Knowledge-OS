# B01 R3 公网研究外发授权：统一 schema/DTO + Tauri 有限命令（task-17）

- 任务：`task-17`；写范围见共享任务；分支 `work/aaos-dsh-backend-20261225`；HEAD `1e0e77ec`（已合并 `integration/aaos-current` `9b8fef0b`）。
- 时间：2026-12-25。
- 结论：6 项交付均已落地并通过本轮可跑的验证——真实 Core HTTP 测试 **12 passed**（`dsh-egress-core-r2`，LOCAL_PASS）、Tauri 桥接单测 **3 passed**（`dsh-egress-tauri-r4`，LOCAL_PASS）、相关契约/维护门禁 **208 passed**（`dsh-egress-contract-r1`，LOCAL_PASS）。Core 与 Tauri 两个 run 绑定同一 source patch `1bec046d6b29979296ab7215f87ac417ecdf0440b73923ecd36cd5fd4433ba1b`（`source_consistent=true`）。
- **边界**：未启动真实 Tauri 窗口/宿主，未调真实模型或公网（Core 测试只用合成 owned worker）；旧前端尚未接入 grant 流程，实机 `public_research_search` 会被新预检 fail-closed（见 §6）；未 commit/push/stash/reset。Core 授权语义、既有路由路径和测试旧断言均未改动；没有新增 HTTP 路由。

## 1. 命令名 / 字段 / 错误码

### 1.1 Tauri 有限命令（`src-tauri/src/core_bridge.rs`）

`Operation` 只增加两个变体（serde `snake_case` 命令名）：

| 命令名 | Operation 变体 | 方法 + 路径（既有 Core 路由） | 严格 payload |
| --- | --- | --- | --- |
| `public_research_egress_grant` | `PublicResearchEgressGrant` | `POST /api/v1/research/public/egress-grants` | 仅 `{"body":{...}}`，字段见 §1.2；body 原样转发。`request_byte_limit=8192`，timeout 30s |
| `public_research_egress_revoke` | `PublicResearchEgressRevoke` | `POST /api/v1/research/public/egress-grants/revoke` | 仅 `{"body":{"grant_id":"eg_<32 lowercase hex>"}}`；原样转发。`request_byte_limit=2048`，timeout 30s |
| `public_research_search`（既有，增强） | `PublicResearchSearch` | `POST /api/v1/research/public/search` | `{"body":{...}}` 必须先通过 `purpose` + `egress_grant` 预检；合法时原样透传。旧 8 MiB / 135s 上限保留 |

既有 `public_research_read|list|cancel|materialize` 的 route 分支、body 直通与路径**未改**；只验证了它们仍映射到原路径且原样转发。

### 1.2 字段

- `egress-grant` 创建 body（`EgressGrantBody`，`#[serde(deny_unknown_fields)]`）：必填 `workspace_id`、`restore_epoch`、`query`、`families`、`limit`、`purpose`、`destination`、`ttl_seconds`；可选 `community_site`（缺省时 Core 记录有效值 `academia`）。
  - `workspace_id`：`^[a-f0-9]{32}$`；`restore_epoch`：`^(initial|[a-f0-9]{32})$`；`request_id`（search）：`^[A-Za-z0-9_-]{1,128}$`（以 Core `finite_id` 为准）。
  - `query`：trim 后非空、≤1000 字符、≤4000 UTF-8 字节、无控制字符。
  - `families`：1..3 个、互不重复，枚举 `encyclopedia|community|research`；`limit`：整数 1..3。
  - `community_site`：`academia|stats`。
  - `purpose`：**Core 中不是枚举**，实现校验为 `valid_purpose`：非空/trim 不变/≤128 UTF-8 字节/无控制字符；桥接与 schema 按此实现，没有凭空添加枚举词表。
  - `destination`：仅 `public_research`；`ttl_seconds`：整数 1..3600。
- `egress-grant` 201 记录（`EgressGrantIssued`）：`schema`（`archeaxis.public-research-egress-grant/v1`）、`grant_id`（`^eg_[a-f0-9]{32}$`）、`workspace_id`、`restore_epoch`、`query`、`families`、`limit`、`community_site`、`purpose`、`destination`（`public_research`）、`binding_sha256`（64 lowercase hex）、`issued_at`、`expires_at`、`state:"granted"`、`request_id:null`。
- `egress-grant` revoke：请求 `{grant_id}`；200 记录（`EgressGrantRevoked`）= 上述记录 + `state:"revoked"` + `revoked_at`；`request_id` 为 `string|null`，`consumed_at` 仅在已消费时出现（schema 用 `if/then/else` 绑定：`request_id` 为字符串 ⇔ 必有 `consumed_at`）。
- search egress 扩展（`PublicResearchSearchEgressExtension`）：`{purpose, egress_grant}`，追加到 R206 既有 body；桥接要求新请求同时具备二者。
- 拒绝响应（`PublicResearchEgressRefusal`）：`{reason_code, knowledge_admission:"not_executed"}`。

### 1.3 错误码

**Tauri 桥接预检（发 HTTP 之前，`execute` 在 `route` 返回即止，不创建 client）**：

| 桥接错误码 | 触发 |
| --- | --- |
| `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED` | search 的 `purpose` 或 `egress_grant` 缺失 / `null` / 空串 / `purpose` 全空白 |
| `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_INVALID` | search 的 `purpose` 非字符串、首尾空白、含控制字符、超过 128 字节或 128 字符；`egress_grant` 非字符串或不匹配 `^eg_[a-f0-9]{32}$` |
| `CORE_COMMAND_PUBLIC_RESEARCH_PAYLOAD_INVALID` | 外层或 body 出现 `url`/`endpoint`/`headers`/任意额外键；缺少 `body` 或 body 非对象；grant/revoke 字段白名单、类型、长度、边界、`destination`、`ttl_seconds`、`workspace_id`/`restore_epoch`/`request_id` 形状不合法；revoke `grant_id` 形状不合法 |
| 未知 operation / 非对象 payload | 由 `Request` 反序列化直接拒绝（如 `public_research_egress_delete` 等）；不进入 `route` |

**Core 既有错误码（语义未改，schema 的 refusal enum 与源码逐一对齐）**：

- search：`public_query_egress_required`、`public_query_egress_unknown`、`public_query_egress_scope_changed`、`public_query_egress_destination_mismatch`、`public_query_egress_binding_mismatch`、`public_query_egress_revoked`、`public_query_egress_consumed`、`public_query_egress_expired`、`public_query_egress_purpose_invalid` → 403（`knowledge_admission:"not_executed"`）；`public_query_egress_unavailable` → 503。
- grant 创建：`public_egress_grant_body_invalid`、`public_egress_destination_unsupported`、`public_egress_ttl_invalid`、`public_egress_purpose_invalid`、`public_query_bounds` → 422；`workspace_identity_or_restore_changed` → 409；`public_egress_grant_unavailable`（submit 失败路径）/`workspace_read_unavailable` → 503。
- revoke：`public_query_egress_unknown`（未知或形状非法 id）→ 404；`public_query_egress_unavailable` → 503；`public_egress_revoke_body_invalid` → 422；`public_egress_revoke_unavailable` → 503。
- `public_query_egress_not_admitted` 只作为 publication 事务失败后的**持久 failed receipt `reason_code`**，不是 HTTP refusal body，故有意不纳入 `PublicResearchEgressRefusal` enum（契约测试专门断言该边界）。

## 2. 统一 JSON Schema 与生成 DTO

| 文件 | 说明 |
| --- | --- |
| `packages/contracts/v1/public-research-egress.schema.json`（新，14615 bytes，SHA-256 `3a036d9e228a8bc813d22a9b4f72b855a4b41d4bb0c298091b995e7e545e7a3d`） | Draft 2020-12；根 `anyOf` 覆盖 create request / grant record / revoke request / search extension / refusal；`$defs`：`EgressGrantCreateRequest`、`EgressGrantIssued`、`EgressGrantRevoked`、`EgressGrantRevokeRequest`、`EgressGrantRecord`、`PublicResearchSearchEgressExtension`、`PublicResearchEgressRefusal` 等。所有 object 节点 `additionalProperties:false`。 |
| `scripts/contracts/generate_public_research_egress_contract.py`（新） | 参考 B04 `generate_benchmark_contract.py`；`--root`/`--check`；头两行为生成来源与 **schema SHA-256**；`--check` 对 schema 或 DTO 任一漂移返回非 0。 |
| `packages/contracts/generated/public-research-egress.ts`（新，20593 bytes） | 从 `$defs` 生成的 TS 类型 + `PublicResearchEgressDtoByName` + 严格 `assertPublicResearchEgressDto<T>(name, value)`；拒绝未知字段、`const`/`enum`/`anyOf`/`oneOf`/`if-then-else`、长度/数值/数组/`uniqueItems`/pattern、非 JSON 值（NaN/循环/非 plain object）；不归一化。 |
| `tests/contract/test_public_research_egress_contract.py`（新） | 91 个参数化用例：schema 正/负例、根 union、生成器 `--check` 与漂移探测、Node 运行时校验器、**Core 源码字段/常量/错误码对齐**、**OpenAPI ↔ Tauri 命令名对齐**、路由原样保留、公开文档 token/无私有链接。 |

对齐要点（均由测试从真实源码解析，不是手抄假设）：

- `EgressGrantBody` / `EgressRevokeBody` 字段与 serde default 集合、`Request.purpose/egress_grant` 及 `deny_unknown_fields` 逐项一致；
- `EGRESS_DESTINATION`、`EGRESS_GRANT_SCHEMA`、`EGRESS_TTL_MAX_SECONDS=3600`、`EGRESS_KEY_PREFIX`、`eg_` + 32 lowercase hex、`valid_purpose`、`limit 1..3`、`query 1000 chars/4000 bytes/无控制`、`ttl 1..=3600` 从 Rust 源码取 token 核对；
- `issue_egress_grant` 的 JSON record 键集合 == `EgressGrantIssued.required`（顺序也一致）；revoke/admit 写入 `state:"revoked"`、`revoked_at`、`request_id`、`consumed_at` 的语句存在；
- schema refusal enum 中每个码都在 Core 源码出现，OpenAPI 403 描述中的 9 个 egress 码是 enum 子集；`human_authorization_required` 也纳入。

**契约门禁的“先红后绿”证据**：在 web 端 schema 与契约测试写好后、尚未改 `openapi-outline.yaml`/`core-command.schema.json`/`core_bridge.rs`/文档时，最终红态为 `90 passed, 1 failed`，失败点 `test_openapi_and_finite_tauri_command_names_agree` → `KeyError: 'x-tauri-operation'`（缺命令/缺引用）。随后补齐桥接/命令名/OpenAPI/文档后转绿。Tauri 侧未在旧 bridge 上单独做红跑（代码改完才跑 cargo），见 §5 的如实清单。

## 3. Tauri 有限命令与搜索预检（`src-tauri/src/core_bridge.rs`）

- 新增 `PUBLIC_RESEARCH_EGRESS_*` 常量与 helpers：`public_research_body`（只接受单键 `body` 对象）、`validate_public_research_plan`（共享 plan 白名单/类型/边界）、`public_research_egress_grant_body`、`public_research_egress_revoke_body`、`public_research_search_body`。
- `route()` 中：`PublicResearchSearch` 改为 `Some(public_research_search_body(p)?)`；新增上述两个精确 POST 分支；`PublicResearchRead/List/Cancel/Materialize` 原样。`request_byte_limit` 为 grant/revoke 增加 8192/2048；timeout 保持 30s（search 135s 不变）。
- 预检顺序：先 `body` 单键/对象形状 → 再 `purpose`/`egress_grant` 缺失(null/空/blank)→ REQUIRED → 类型/格式 → INVALID → 再共享 plan 白名单/类型/边界（含 `request_id`）→ PAYLOAD_INVALID。因此旧的“只有 plan”的 search body 在桥接处即返回 `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`，不会到达 Core。
- 新增单测模块 `core_bridge::public_research_egress_routes`（3 tests）：
  1. `search_without_valid_purpose_and_grant_is_refused_before_http`：合法 body 路由成功；128 字节 ASCII 与 42 个多字节字符的 purpose 在界内通过；32+4 组非法 payload（含 legacy body、缺/空/null、非字符串、首尾空白、控制字符、超长、多字节超字节、grant 形状、body/外层 `url`/`endpoint`/`headers`、plan 越界、grant/revoke 非法）经 `execute()` 全部返回预期预检码；同时用一个非阻塞监听器断言**零 TCP accept**。
  2. `egress_grant_and_revoke_are_the_only_new_commands_with_strict_bodies`：serde 解析命令名、未知 operation 拒绝（`public_research_egress_delete|list|issue_arbitrary|grant_any`、`http_request`）、正例映射与 body 原样、grant/revoke 各非法字段/类型/长度组合、byte/timeout 上限。
  3. `egress_commands_forward_exact_paths_and_bodies_and_old_receipt_reads_stay_unchanged`：用 owned 127.0.0.1 合成 loopback 捕获实际 HTTP 请求，断言 grant/revoke/search 的 method、精确 path、launch token 与转发 JSON body 完全一致；再断言 read/list/cancel/materialize 的旧映射与 body 直通不变。
- 这些都是 **`--bin ArcheAxis` 的桥接单测**（用合成 loopback 模拟 Core），**不是**真实 Tauri 窗口/宿主，也不是真实 Core 联调。

## 4. 真实 Core HTTP 测试审阅与追加

`crates/archeaxis-api/tests/public_research_egress.rs` 原有 9 tests 已覆盖：缺 purpose/grant 零 worker（`missing_purpose_or_grant...`）、错 plan/purpose/unknown grant（`grant_is_bound...`）、grant 签发 human/边界/错 scope（`grant_issuance...`）、过期（`expired_grant...`）、撤销+一次性消费+旧 read+终态 cached replay（`revoked_grant...`）、restore 后旧 epoch（`old_epoch...`）、运行中 revoke（`revoke_endpoint...`）、晚到结果在撤销/过期后不发布（`late_return_after_storage_revocation...`、`late_return_after_expiry...`）。

对照任务清单，缺的 3 项**仅追加**（`git diff --numstat`：`335 insertions, 0 deletions`；旧断言未削弱）：

1. `unreadable_capability_settings_refuses_before_worker_and_retains_unknown_run`：grant 签发后把 `capability_settings` 改名使其不可读；search 返回 `503 public_query_result_unknown_retain_request`、`knowledge_admission:"not_executed"`；**worker 零调用**（`public.calls` 不存在）、`sources` 为 0；run 行保持 `pending`，R207 read 得 `state:"unknown"`；恢复表后同 request_id 重试为 `409 public_query_prior_execution_unknown`，仍零 worker。
2. `wrong_workspace_scope_and_revoke_shape_never_start_a_worker`：请求写另一个 `workspace_id` → `409 workspace_identity_or_restore_changed`，零 worker/零 run；把持久 grant 的 `workspace_id` 合成篡改为另一值后 search → `403 public_query_egress_scope_changed`，零 worker/零 run；revoke 未知名/畸形名 → `404 public_query_egress_unknown`，额外字段 body → `422 public_egress_revoke_body_invalid`，全程零 worker/零 run。
3. `revoked_consumed_grant_keeps_old_receipt_list_materialize_and_cached_replay`：完成一次搜索后撤销其已消费 grant（200、`state:"revoked"`、`request_id` 回指、`consumed_at` 存在）；随后 R207 read 与旧 receipt 完全相等、R208 list 含旧 receipt、R210 materialize 返回 `archeaxis.public-research-selection/v1` 且 `knowledge_admission:"not_executed"`、`reference != raw_reference`、`knowledge` 表 0 行；全过程 worker 调用数保持 `1`；同 request_id 终态重放返回同一 receipt 且仍无新调用；新 request_id 复用该 grant → `403 public_query_egress_revoked`。

“设置不可读”结论：现有 `Executor::public_research_until` 在 spawn worker 之前调用 `research_enabled`（读 `capability_settings`），读失败即 `public_research_settings_unavailable`，因此**零 worker**；handler 随后读设置仍失败，按既有实现返回 `503 public_query_result_unknown_retain_request` 并保留 pending run（不伪造终态）。本轮未改该语义。

## 5. 执行读数（dev.py + cargo_test.bat；均在 `.project-local/runs/be268a2d33/`）

测试命令统一经：`ARCHEAXIS_PYTHON=<ci-venv python> python -B scripts/runtime/dev.py --run-id <id> --task "<task>" -- <cmd>`。

| run-id | 目标 / 命令 | cargo 子进程 | dev.py exit / status | source_consistent | 关键读数 |
| --- | --- | --- | --- | --- | --- |
| `dsh-egress-tauri-r1` | `cmd /c .project-local\tmp\run_tauri_egress_test.cmd`（`--bin ArcheAxis public_research_egress`） | 101 | 101 / **FAIL** | true | 2 passed, 1 failed：我在新测试里把 label `"grant without prefix"` 误判为 grant 命令（测试选择器 bug，非产品实现），已把 label 改为 `search grant without prefix` |
| `dsh-egress-tauri-r2` | 同上 | 0 | 3 / **INVALIDATED** | **false** | 3 passed；运行窗口内有其他 agent 改仓，patch `a99d4584…→e57d0884…` |
| `dsh-egress-tauri-r3` | 同上 | 0 | 3 / **INVALIDATED** | **false** | 3 passed；窗口内 docs-links/model-provider 仍在写仓，patch `832b4105…→1bec046d…` |
| `dsh-egress-core-r1` | `cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test public_research_egress -- --nocapture` | 0 | 3 / **INVALIDATED** | **false** | 12 passed；窗口内其他 agent 改仓，patch `e57d0884…→5e1b45d1…` |
| **`dsh-egress-tauri-r4`** | 同 r1 | **0** | **0 / LOCAL_PASS** | **true** | **3 passed; 0 failed; 0 ignored; 167 filtered out; finished in 0.15s**；commit `1e0e77ec…`，patch `1bec046d6b29979296ab7215f87ac417ecdf0440b73923ecd36cd5fd4433ba1b`（before==after） |
| **`dsh-egress-core-r2`** | 同 r1（Core） | **0** | **0 / LOCAL_PASS** | **true** | **12 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.28s**；同一 patch `1bec046d…`（before==after），与 Tauri r4 同绑定 |
| **`dsh-egress-contract-r1`** | `python -B -m pytest -p no:cacheprovider --basetemp .project-local/tmp/pytest-egress` 对 6 个相关契约/维护文件 | 0 | **0 / LOCAL_PASS** | **true** | **208 passed, 1 warning in 4.83s**；patch `f7afb89c1420e2ee1494fc133b9686ebd19d24494f0826666d88893e8fb83ed9`（期间其他 agent 后续改仓使 patch 较 r4/r2 新；本 run before==after） |

相关门禁覆盖：`tests/contract/test_public_research_egress_contract.py`、`test_public_research_contract.py`、`test_benchmark_contract.py`、`test_bulk_schema_matrix.py`、`tests/maintenance/test_contract_route_inventory.py`、`test_contract_verification_map.py`。直接 pytest 复跑也为 **208 passed**（与 dev.py 一致）。`test_bulk_schema_matrix.py` 的 `public-research-egress.schema.json` 条目按写范围由 model-provider 统一加入（文本已与其确认），加入后矩阵通过。

补充直跑（不经 dev.py，无 run 回执）：`tests/maintenance/test_contract_number_consistency.py` + `tests/contract/test_public_research_egress_contract.py` = **99 passed**；`tests/test_tauri_security_contract.py` + `test_tauri_frontend_build_contract.py` + `test_tauri_shell_authority.py` = **33 passed**。`generate_public_research_egress_contract.py --check` exit 0；`git diff --check` exit 0。

产物位置：原始日志 `.project-local/runs/be268a2d33/<run-id>/logs/execution.log`，回执 `artifacts/execution.json`；Tauri overlay 脚本 `.project-local/tmp/run_tauri_egress_test.cmd`（复制自 B04 脚本并仅改测试过滤词，B04 旧脚本未改）。

## 6. 未验项与已知边界（如实）

1. **真实 Tauri 窗口/宿主未验**：只跑 `--bin ArcheAxis` 单测；loopback 是测试内合成 fixture，不是真实 Core 进程，也不证明 WebView 命令注册/打包产物可用。
2. **旧前端尚未接入 grant**：按任务“不改 UI 逻辑/组件”只更新了生成绑定（`frontend/src/api/generated/core-contract.ts` 仅 `CoreOperation` 一行新增 2 个命令名）。`frontend/src/presentation/publicResearch.ts` 仍以旧 body 调 `public_research_search`，缺 `purpose`/`egress_grant` → 经新桥会被 `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED` 拒绝（预期 fail-closed）。前端 grant 创建/撤回接线与 UI 属于后续工作，本轮**未声称** UI 搜索可用。
3. **无真实模型/公网**：Core 测试是合成 owned worker，不接触真实公网 provider；网络外发语义只按授权围栏证据成立。
4. **`purpose` 无枚举**：任务描述写“purpose(enum/长度)”，但真实 Core `valid_purpose` 是受限自由文本（非空/trim/≤128 bytes/无控制），无任何枚举；为避免凭空改 Core 语义，schema/桥接按真实实现。桥接按 UTF-8 字节 128 校验；schema `maxLength:128` 是 JSON Schema 的字符数语义（与 OpenAPI 一致），多字节超 128 字节由 Core 运行时拒绝——该差异已在 schema 描述与契约测试中显式记录。
5. **schema 与 OpenAPI 的关系**：`openapi-outline.yaml` 仅在 R206/R275/R276 三个既有 POST 上增加 `x-tauri-operation` 与 `x-contract-schema: ./public-research-egress.schema.json` 注解；未把既有 inline request/response 重排成 `$ref`，未新增/删路径，未改 R207/R208/R209/R210 条目。OpenAPI outline 中 public research 仍只有 egress-grants、egress-grants/revoke、search 三个 path（旧测试/文档亦如此）；read/list/cancel/materialize 只存在 HTTP 合同表。
6. **既有 handler 的状态码细节（未改、未测）**：`create_egress_grant` 对 domain 返回的 `public_egress_grant_unavailable`/`public_egress_grant_write_failed` 因 `reason.starts_with("public_egress_")` 会归入 422，而 store submit 失败路径返回 503 `public_egress_grant_unavailable`；R275 旧文档“storage failure is 503”只对应后一路径。本轮按授权不改 Core 语义、不测故障注入；schema 只列 code 不绑定状态码。
7. **旧桥红跑**：Tauri 侧在实现完成后才跑 cargo，未单独在旧 bridge 上实际按下“预检拒绝”红测；改为由契约门禁在实现前实测红（`KeyError: 'x-tauri-operation'`）以及在桥接单测中通过 `execute()` + 非阻塞监听器证明拒绝时零连接。r1 的 1 failed 是测试 label 选择器 bug（已修并 r4 全绿），不是旧桥放行证据。
8. **前端 `tsc --noEmit`**：仓库当前因既有缺失 `@radix-ui/react-select`（`frontend/src/design-system/AaosSelect.tsx` TS2307/TS7006）失败，与本轮无关；`frontend` 中 `CoreOperation` 只用于 `Partial<Record<...>>`，无 exhaustive 映射；生成 DTO 由 Node 运行时校验器实际执行通过。
9. **合并后文档计数**：§3/§6 的 190 计数由 model-provider 因新增模型 provider 路由改动；本任务未改计数、未新增 HTTP 路由，也未碰 §71/§72（docs-links 负责移除其中的私有链接）。本报告保持私有路径 `workspace/intake/20261225-dsh-backend/B01-R3-EGRESS-BRIDGE.md`；公开 HTTP 合同的 public research 段不含私有路径（契约测试断言）。
10. **未做**：commit/push/stash/reset、真实数据写入、发布；`tests/contract/test_bulk_schema_matrix.py` 不属本任务写范围，仅协调由 model-provider 加条目。

## 7. 可复跑命令

```powershell
$env:ARCHEAXIS_PYTHON='D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe'
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id dsh-egress-tauri-r4 --task "B01 R3 public research egress bridge" -- cmd /c .project-local\tmp\run_tauri_egress_test.cmd
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id dsh-egress-core-r2 --task "B01 R3 public research egress core" -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test public_research_egress -- --nocapture
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id dsh-egress-contract-r1 --task "B01 R3 public research egress contracts" -- $env:ARCHEAXIS_PYTHON -B -m pytest -p no:cacheprovider --basetemp .project-local/tmp/pytest-egress tests/contract/test_public_research_egress_contract.py tests/contract/test_public_research_contract.py tests/contract/test_benchmark_contract.py tests/contract/test_bulk_schema_matrix.py tests/maintenance/test_contract_route_inventory.py tests/maintenance/test_contract_verification_map.py -q
# 生成/漂移检查（只读）
& $env:ARCHEAXIS_PYTHON -B scripts/contracts/generate_public_research_egress_contract.py --check
```

说明：`dev.py` 在运行前后对 `git diff HEAD` + 未跟踪未忽略文件做 patch 摘要；本机多 agent 并发写仓时，任何窗口内改动都会令 `source_consistent=false` → `INVALIDATED`（exit 3），即使测试子进程 exit 0。上表已逐次如实列出。

## 8. 回滚

撤销以下改动即可回到本轮前（无数据库/迁移/生成数据库变化）：新增 4 文件（schema、generator、生成 TS、契约测试）删除；`src-tauri/src/core_bridge.rs`、`crates/archeaxis-api/tests/public_research_egress.rs`（仅追加）、`packages/contracts/v1/core-command.schema.json`、`packages/contracts/v1/openapi-outline.yaml`、`frontend/src/api/generated/core-contract.ts`、`docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`（仅 public research 段）按 diff 还原；`dev.py` 只写 ignored 的 `.project-local/runs/`、`.project-local/tmp/`，无需清理。
