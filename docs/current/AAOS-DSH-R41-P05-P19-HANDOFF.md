# AAOS DSH R4.1 · P05 / P19 公开交接（给 DOT）

> 状态：**R4.1 已完成、已提交、已定向复跑（代码 dev `c94f4436` / clean `438b3f1f`；未 push、未合 main、未发布）**；本页是给 DOT 的公开、脱敏接口交接，不替代最终 schema/生成 DTO/验证报告。最终状态与回执以 [公开验收索引](AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#r41) §9 为准。
>
> 范围：P05 公网检索的 7 个有限 Tauri 命令 + P19 模型 provider 的 2 个只读 Tauri 命令（合计 **9 个**），及 DOT 侧待办。**本页不声明任何 UI 已联动、真实模型已执行或真实公网已调用**；R4/R4.1 均未改 DOT 前端 UI 组件。

## 0. 一眼看懂

- **当前基线**：R4 完成并封存后，合并已并入 cloud 的 `3064e70c`（能力聚焦与 AI 资产授权 UI 修复）→ dev `5e671eef` / clean `77365362`。R4 最终代码 dev `da285d1a` / clean `45b346aa`，clean 最终文档态 `f255cb45`；R4 增量 delta 封存以 [公开索引 §8](AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#r4) 实际读数为准（public delta ZIP SHA `7702ee88…`、evidence delta ZIP SHA `b57f29bf…`；R3 原封存未重建）。
- **R4.1 已完成（已定向复跑；未 push/未合 main）**：P05 schema 控制符/Unicode/UTF-8 边界与 refusal 契约；P19 只读零写入、embedding 完整身份、Cherry NOTICE 措辞；`oss-reuse-crosswalk` provenance；本页与公开索引校对。**9 个命令名、payload 字段、HTTP 路由与既有状态码映射均不变**；P19 成功响应中 `embedding_identity` 有 additive 字段（见 §5.4），fresh empty DB 的 resolve 由旧 200 改为 **503 零写**（先经既有 v1 GET 初始化后正常读取）。
- **DOT 仍待做**：P05 授权 UI（R457：用途输入、grant/revoke、scope/plan 绑定、错误分支、旧历史只读入口）；P19 目录/计划预览；22 页与视觉。当前前端仍发旧 body，会被桥接 **fail-closed** 拒绝（`CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`）。
- **证据层级**：合成/本地隔离 Core HTTP、真实 Tauri 桥接单测（合成 loopback）、生成 DTO 与捕获夹具；**无真实模型/SDK/公网、无真实 Tauri 窗口、无安装态、无云 CI/Owner 验收**。

## 1. 合同源与生成物（单一真相）

| 用途 | Schema（正式源） | 生成 DTO（勿手改） | 生成器（`--check` 只读） |
| --- | --- | --- | --- |
| P05 全链路（7 路由请求/响应/拒绝） | [public-research-p05.schema.json](../../packages/contracts/v1/public-research-p05.schema.json) | [public-research-p05.ts](../../packages/contracts/generated/public-research-p05.ts) | [generate_public_research_p05_contract.py](../../scripts/contracts/generate_public_research_p05_contract.py) |
| R3 egress 授权扩展（仍保留） | [public-research-egress.schema.json](../../packages/contracts/v1/public-research-egress.schema.json) | [public-research-egress.ts](../../packages/contracts/generated/public-research-egress.ts) | [generate_public_research_egress_contract.py](../../scripts/contracts/generate_public_research_egress_contract.py) |
| P19 registry/resolve 请求/响应/拒绝 | [model-provider.schema.json](../../packages/contracts/v1/model-provider.schema.json) | [model-provider-contract.ts](../../packages/contracts/generated/model-provider-contract.ts) | [generate_model_provider_contract.py](../../scripts/contracts/generate_model_provider_contract.py) |
| 9 命令的 Tauri/CoreOperation 白名单 | [core-command.schema.json](../../packages/contracts/v1/core-command.schema.json) | [core-contract.ts](../../frontend/src/api/generated/core-contract.ts)（`CoreOperation` union） | `scripts/contracts/generate_core_document.py`（既有） |
| Tauri 命令 → 固定 HTTP 路由 + payload 预检 | [core_bridge.rs](../../src-tauri/src/core_bridge.rs)（`Operation` / `route`） | — | — |

- 全部 object 都 `additionalProperties:false`；**没有** 任意 URL/endpoint/headers/SQL/路径/credential/model 字段。
- P05 schema 内**逐字嵌入** R3 egress 的 `$defs`（契约测试断言相等），不是第二套语义；`x-tauri-operations` 列出 7 个 P05 命令 → 固定 `POST` 路径。
- 生成 TS 导出：P05 用 `assertPublicResearchP05Dto(name, value)`（类型 `P05SearchRequest`、`P05ReceiptDto`、`P05JournalDto`、`P05CancelDto`、`P05SelectionDto`、`EgressGrantCreateRequest`/`EgressGrantRecord`、`P05Refusal` 等）；P19 用 `assertModelProviderDto(name, value)`（`Registry`、`ResolvedRoute`、`Rejection` 等）。**DOT 应消费生成 DTO，不要手写第二套 shape。**
- HTTP 合同（人读）：[AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md](AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md) 的 public research 段（R206–R210、R275–R276 及 P05 补充）与 §74 model provider（R277/R278、P19 说明）。本轮不改路由计数（仍 190）。
- 复算：`python scripts/contracts/generate_public_research_p05_contract.py --check`、`..._egress_contract.py --check`、`generate_model_provider_contract.py --check`（均在仓库根运行，期望 exit 0）。

## 2. 9 个有限 Tauri 命令（R4.1 名称/路径/请求形状不变）

| # | Tauri 命令（`operation`） | `Operation` 变体 | 方法与 HTTP 路径 | 严格 payload（Tauri 层） | 成功响应 DTO |
| --- | --- | --- | --- | --- | --- |
| 1 | `public_research_egress_grant` | `PublicResearchEgressGrant` | `POST /api/v1/research/public/egress-grants` | 仅 `{"body": EgressGrantCreateRequest}` | `201` `EgressGrantRecord`（`granted`） |
| 2 | `public_research_egress_revoke` | `PublicResearchEgressRevoke` | `POST /api/v1/research/public/egress-grants/revoke` | 仅 `{"body":{"grant_id":"eg_<32 hex>"}}` | `200` `EgressGrantRecord`（`revoked`；幂等） |
| 3 | `public_research_search` | `PublicResearchSearch` | `POST /api/v1/research/public/search` | 仅 `{"body": P05SearchRequest}`；**必须**含合法 `purpose` + `egress_grant` | `200` `P05ReceiptDto` |
| 4 | `public_research_read` | `PublicResearchRead` | `POST /api/v1/research/public/read` | `{"body": P05ReadRequest}`（旧命令 body 直通，Core serde 严格） | `200` `P05ReceiptDto` |
| 5 | `public_research_list` | `PublicResearchList` | `POST /api/v1/research/public/list` | `{"body": P05ListRequest}` | `200` `P05JournalDto` |
| 6 | `public_research_cancel` | `PublicResearchCancel` | `POST /api/v1/research/public/cancel` | `{"body": P05CancelRequest}` | `200` `P05CancelDto` |
| 7 | `public_research_materialize` | `PublicResearchMaterialize` | `POST /api/v1/research/public/materialize` | `{"body": P05MaterializeRequest}` | `200` `P05SelectionDto` |
| 8 | `model_providers_list` | `ModelProvidersList` | `GET /api/v1/model-providers` | **必须为空对象** `{}`（非空 → `CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED`） | `200` `Registry` |
| 9 | `model_provider_resolve` | `ModelProviderResolve` | `POST /api/v1/model-providers/resolve` | 仅 `{"body": ResolveRequest}`（白名单 5 键） | `200` `ResolvedRoute` |

- 1–3 的外层**只允许 `body` 一个键**、body 必须为对象；外层/body 出现 `url`/`endpoint`/`headers`/任意额外键在 **route 阶段**拒绝（`CORE_COMMAND_PUBLIC_RESEARCH_PAYLOAD_INVALID`），早于 HTTP client/连接建立。4–7 旧命令只校验存在 `body` 键，字段由 Core `Json<…>` 严格校验。
- 8 不读 DB；9 在 route 阶段完成完整白名单/类型/长度校验，早于任何 HTTP client/socket。
- Tauri 桥接上限：grant 8,192 B / 30 s；revoke 2,048 B / 30 s；search 8 MiB / 135 s；resolve 16 KiB；旧 4 命令沿用既有。
- 核对方法（只读）：9 个名字同时存在于 `core-command.schema.json` 的 `operation` enum（165 项）、`core-contract.ts` 的 `CoreOperation`（165 项，与 enum 完全一致）、`core_bridge.rs` 的 `Operation` 与 `route` 分支；`x-tauri-operations` 恰为 7 个 P05 命令。grant/search 的桥接白名单键集与 required 集、P19 resolve 的 5 键白名单与 required（`purpose`/`lane`）均与对应 schema 一致。**未发现 9 命令名称或 payload 漂移。**（既有额外观察：`Operation` enum 共 166 个变体，比 schema enum 多 `workspace_restore_preview`，不在本 9 命令范围，非本轮引入，未改。）

## 3. P05 公共边界与 payload / response 字段

### 3.1 公共边界（7 路由共用）

| 字段 | 规则 |
| --- | --- |
| `workspace_id` | `^[a-f0-9]{32}$` |
| `restore_epoch` | `^(initial|[a-f0-9]{32})$` |
| `request_id` | `^[A-Za-z0-9_-]{1,128}$`（`finite_id`；**不允许点号**；比旧 OpenAPI 正则更严，以 P05/Core/Tauri 为准） |
| `families` | 1..3 个、互不重复、有序；`encyclopedia \| community \| research`（顺序进入 binding hash） |
| `limit` | 整数 1..3 |
| `community_site` | 可选；`academia \| stats`，缺省有效值 `academia`（grant 响应总是记录有效值） |
| `query` | trim 后非空；≤1000 Unicode 码点且 ≤4000 UTF-8 字节；**无控制字符**；合法首尾空格允许（只要 trim 非空） |
| `purpose` | **不是枚举**；非空、等于自身 trim、≤128 UTF-8 字节（schema 同时 `maxLength:128`）、无控制字符；grant 与 search 的 `purpose` 必须逐字相同 |
| `destination` | 仅 `public_research` |
| `ttl_seconds` | 整数 1..3600（Core 时钟；`now >= expires_at` 即过期） |
| `hit_id` | 非空、≤256 字节；`family` 同上枚举 |
| `egress_grant` | `^eg_[a-f0-9]{32}$`（由 grant 创建返回，DOT 只读使用，**禁止自签发**） |

**R4.1 控制符/Unicode/UTF-8（已完成；以 R4.1 最终 schema/生成 DTO 为准）**：`EgressQueryText`/`EgressPurpose` 的 pattern 不再用 `\S`；显式拒绝 `U+0000–U+001F`、`U+007F–U+009F` 与 lone UTF-16 surrogate（首/中/尾全位置），并按 Rust Unicode `White_Space` 集合匹配 trim（合法首尾空格仍接受，全空白拒绝；purpose 必须等于自身 trim，内空白允许）。schema 另加扩展 `x-aaos-max-utf8-bytes`（query 4000 / purpose 128）与 `x-aaos-well-formed-unicode:true`；**生成 TS validator 显式做 well-formed + UTF-8 字节检查**（JSON Schema `maxLength` 只数码点）。Rust Core/Tauri 原已按 bytes/control 校验，不加宽。最终以 R4.1 最终 schema/生成 DTO 为准。

### 3.2 请求 DTO 字段（均可从 schema/生成 TS 读取）

- **`EgressGrantCreateRequest`**（R275，`#1`）：必填 `workspace_id, restore_epoch, query, families, limit, purpose, destination, ttl_seconds`；可选 `community_site`。`201` 响应 `EgressGrantIssued`：`schema:"archeaxis.public-research-egress-grant/v1"`、`grant_id`、`workspace_id`、`restore_epoch`、`query`、`families`、`limit`、`community_site`（有效值）、`purpose`、`destination`、`binding_sha256`（64 hex）、`issued_at`/`expires_at`（Unix 秒）、`state:"granted"`、`request_id:null`。**签发只做 plan 绑定与持久化：不发查询、不启 worker、不发网络。**
- **`EgressGrantRevokeRequest`**（R276，`#2`）：`{ "grant_id": "eg_…" }` → `200` `EgressGrantRevoked` = 原 record + `state:"revoked"` + `revoked_at`；`request_id` 为 `string|null`，`consumed_at` 仅当已消费时出现；已 revoked 再 revoke 幂等返回原 record。
- **`P05SearchRequest`**（R206，`#3`）：必填 `request_id, workspace_id, restore_epoch, query, families, limit, purpose, egress_grant`；可选 `community_site`。
- **`P05ReadRequest`**（R207，`#4`）：`{workspace_id, restore_epoch, request_id}` → `200 P05ReceiptDto`；未终态为 `state:"unknown"`；**不需要也不消费 grant**；永不重试查询。
- **`P05ListRequest`**（R208，`#5`）：`{workspace_id, restore_epoch}` → `200 P05JournalDto`：`schema:"archeaxis.public-research-journal/v1"`、`receipts`（0..16，最新 16 条，按写入倒序）、`limit:16`、`scope:"latest_requests_only"`。**不是全量分页**；旧回执照常列出；无需 grant、无 worker/网络。
- **`P05CancelRequest`**（R209，`#6`）：`{workspace_id, restore_epoch, request_id}` → `200 P05CancelDto`：`{schema:"archeaxis.public-research-cancel/v1", request_id, cancel_requested:bool, execution_state:"unknown", provider_stop_state:"unknown"}`。仅接受中的同 restore_epoch 请求可能 `true`；响应**不证明**清理完成或远端已停。
- **`P05MaterializeRequest`**（R210，`#7`）：`{workspace_id, restore_epoch, request_id, family, hit_id}` → `200 P05SelectionDto`：`schema:"archeaxis.public-research-selection/v1"`、`request_id`、`family`、`hit_id`、`reference`（`P05SourceDto` 派生快照）、`raw_reference`（原始 API 字节 source）、`title`、`representation`、`truncated`、`note`、`knowledge_admission:"not_executed"`。只从 complete/partial 冻结回执中同 family 的既有 hit 派生，校验 raw source 的 `source_id`/`sha256` 与字节；**不新发网络、不需/不消费 grant、不采用为知识**。

### 3.3 响应 DTO 关键字段

- **`P05ReceiptDto`**：`schema:"archeaxis.public-research-receipt/v1"`、`workspace_id`、`restore_epoch`、`request_id`、`query`、`families`、`limit`、`state`（`unknown | complete | partial | failed | cancelled`）、`channels`（`P05ChannelDto[]`（1..5）或 `null`；`unknown`/发布期拒绝为 `null`）、`reason_code`（`string|null`，1..128）、`provider_stop_state:"unknown"`、`knowledge_admission:"not_executed"`；`community_site` 仅在请求带该字段时回显。**回执不回显 `purpose`/`egress_grant`**。
- **`P05ChannelDto`**：`family`、`provider`（`wikipedia|dbpedia|stackexchange|openalex|crossref`）、`status`（`complete|limited|failed|offline|unknown`）、`retrieved_at`、`request_url`、`retry_after_seconds`（int|null）、`error_code`（string|null）、`hits`（0..3 `P05HitDto`）、`raw_source`（`P05SourceDto|null`）、`raw_representation:"http_entity_body_bytes"`。
- **`P05HitDto`**：`id`、`family`、`provider`、`title`、`url`、`retrieved_at`、`content`（`metadata|excerpt|full_text`）、`excerpt`、`locator|null`、`license|null`、`free_access`（`free|unknown`）、`upstream_revision|null`、`representation`（`wikitext|html_text|abstract|metadata`）、`truncated`。`P05SourceDto` = `{kind:"source", source_id, sha256}`。
- 生成 TS 类型由 `packages/contracts/generated/public-research-p05.ts` 导出；完整字段定义以 [schema](../../packages/contracts/v1/public-research-p05.schema.json) 为准。

## 4. P05 grant → search 顺序、状态机与拒绝处理

### 4.1 正常顺序（必须遵守）

```
ui_state_read（取 workspace_id / restore_epoch；recovery_requires_confirmation=true 时不做任何检索）
  → 固定本次 plan：新 request_id、query、families(有序)、limit、community_site?、purpose
  → public_research_egress_grant {body:{...plan, destination:"public_research", ttl_seconds}}
        201 → 保存 grant_id / expires_at（与同一 plan、同一 purpose 绑定）
  → public_research_search {body:{request_id, ...同一 plan, purpose, egress_grant:grant_id}}
        → 200 receipt（complete/partial/failed/cancelled/unknown）
        → 403/404/409/422/503 refusal：不自动重发；按 reason_code 处理
  → （需要时）public_research_egress_revoke {body:{grant_id}}
        running 中撤销会 signal 取消；迟回结果在发布事务内再次被拒；旧回执不变
  → （结果不确定/超时）public_research_read {body:{workspace_id, restore_epoch, request_id}}
```

- **一次一用**：admission 在 Immediate 事务把 grant 从 `granted` CAS 成 `consumed`（写 `request_id`/`consumed_at`）并建 pending run；同 grant 新请求 → `403 public_query_egress_consumed`（若之后 revoke 则 `public_query_egress_revoked`）。**每次新搜索（新 request_id）都要先签发新 grant。**
- **任何 plan/scope/purpose 变化**（query、families 顺序或集合、limit、有效 community_site、purpose、workspace、restore_epoch）→ 旧 grant 不匹配（`public_query_egress_binding_mismatch` / `public_query_egress_scope_changed`）；必须按新 plan 重新签发。`academia` 场景 grant 与 search 都可省略（或都写 `academia`）；`stats` 必须两边都带 `community_site:"stats"`。
- **`request_id` 一经发出即保留**：网络不确定/超时不要换新 id 自动重试，用 `public_research_read` 回读该 id（`unknown` = 未确认，不得声称失败或成功）。
- **撤销 vs 取消**：`public_research_cancel` 仅停止本地等待（仍 `unknown`，不证明远端停）；`public_research_egress_revoke` 撤回外发授权（运行中 signal 取消，迟回在 publish 事务被拒 → `failed` 回执、`channels:null`、零 raw/derived source）。终态后 revoke 仅作审计/防复用，不改旧回执。**revocation 单调**：重新 enable `research.public` 不会复活已撤销 grant。
- **TTL**：建议 UI 取较短寿命（如 60–300 s；最大 3600）；`expires_at` 是 Core 时钟 Unix 秒。admission 到期 → `403 public_query_egress_expired`；运行中到期 → 发布前拒绝，回执 `state:"failed"`、`channels:null`、`reason_code:"public_query_egress_expired"`。
- **旧历史只读**：pre-R6 行（`request_json` 无 `purpose`/`egress_grant`）经 read/list/materialize 仍可读，回执形状不变；**旧历史入口必须用 `public_research_list`/`read`（选择引用时 `materialize`），不要重新调 `search`**（Tauri 会预检拒绝旧 body）。Core HTTP 对已存在终态 request_id 的旧 body 精确重放仍可 `200` 缓存回执、无 grant/无 worker/无网络；但这不是 DOT 的旧历史路径。撤销/过期不移除旧回执。
- **缓存重放**：同 request_id + 完全相同 body（含 purpose/egress_grant）且已终态 → `200` 原回执，无新 worker/网络；pending 同 id → `409 public_query_prior_execution_unknown`；同 id 不同 body → `409 public_query_identity_conflict`。网络不确定时优先 `read`，或用**原 body** 重放（仅当仍保留原 grant 状态时）；不要生成新 id 自动重试。
- **发布期拒绝（撤销/过期等）**：回执 `state:"failed"`、`channels:null`、`reason_code` 为对应 egress 码；零 raw/derived source。`public_query_egress_not_admitted` **只**作为持久 failed 回执的 `reason_code`，不是 HTTP refusal。

### 4.2 错误分层（DOT 必须区分）

**A. Tauri 桥接预检（`route` 阶段，零 HTTP/零 TCP）**

| 桥接错误码 | 触发 | DOT 处理 |
| --- | --- | --- |
| `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED` | search 缺 `purpose`/`egress_grant`、`null`、空串、全空白 purpose（含旧 body） | 不发送；先让用户填用途并签发授权 |
| `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_INVALID` | purpose 非字符串/首尾空白/控制字符/超限；grant 非字符串或不符合 `eg_[a-f0-9]{32}` | 留在表单按字段提示，不自动重试 |
| `CORE_COMMAND_PUBLIC_RESEARCH_PAYLOAD_INVALID` | 外层/body 额外键或 `url`/`endpoint`/`headers`；缺 body/body 非对象；grant/revoke/search 字段白名单、类型、边界非法 | 视为前端契约错误（Bug），不展示为“搜索失败” |
| `CORE_COMMAND_MODEL_PROVIDER_PAYLOAD_INVALID` | P19 resolve 外层非唯一 `body`、额外键、缺/错 purpose/lane、model 非 null 且非法、fallback_mode/fallback 非法 | 视为前端契约错误，不自动重试 |
| `CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED` | `model_providers_list` payload 非空；或旧命令缺 body 等 | 修正调用 |
| serde 未知 operation / payload 非对象 | 如 `public_research_egress_delete`、`http_request` | 不进入 route；无 HTTP |

**B. Core handler refusal（JSON 信封 `{reason_code, knowledge_admission:"not_executed"}`；Tauri 透传状态/正文）**

- **search（R206）**
  - `403`：`public_query_egress_required`、`public_query_egress_purpose_invalid`、`public_query_egress_unknown`、`public_query_egress_scope_changed`、`public_query_egress_destination_mismatch`、`public_query_egress_binding_mismatch`、`public_query_egress_revoked`、`public_query_egress_consumed`、`public_query_egress_expired`、`human_authorization_required`。
  - `422`（handler 信封）：`public_query_bounds`。**畸形 JSON/缺必填/类型错/未知 body 键由 Axum extractor 直接拒绝（纯文本 400/422，无 `reason_code`）**；Tauri 预检已先拦截这些形状。
  - `409`：`workspace_identity_or_restore_changed`、`workspace_read_unavailable`、`public_query_identity_conflict`、`public_query_prior_execution_unknown`、`public_query_receipt_unconfirmed`、`public_query_receipt_invalid`、`public_query_write_unavailable`、`public_query_write_unconfirmed`、`public_query_read_unavailable`、`public_query_registry_conflict`、`request_encoding_failed`。
  - `503`：`public_query_egress_unavailable`、`public_query_admission_unavailable`、`public_query_registry_unknown`、`public_query_result_unknown_retain_request`（能力设置不可读/清理或结果未知，pending run 保留 unknown）、`workspace_read_unavailable`。
- **read / list / cancel / materialize（R207–R210）**
  - `403`：`human_authorization_required`。
  - `409`：`workspace_identity_or_restore_changed`、`workspace_read_unavailable`、`public_query_bounds`、`public_query_not_found`、`public_query_read_unavailable`、`public_query_receipt_invalid`、`public_query_request_invalid`；cancel 另有 `public_query_execution_epoch_changed`；materialize 另有 `public_query_not_selectable`、`public_channel_not_found`、`public_hit_not_found`、`public_hit_invalid`、`public_raw_source_missing`、`public_raw_source_read_failed`、`public_raw_source_identity_changed`、`public_raw_source_bytes_unavailable`、`public_derived_source_write_failed`。
  - `422`（handler 信封）：仅 materialize 的 `public_selection_bounds`；其余畸形/缺字段/未知键 → extractor 纯文本 400/422。
  - `503`：`public_query_read_unavailable`（read/list/store 失败）、`public_query_cancel_unavailable`、`public_query_registry_unknown`、`public_selection_write_unavailable`。
- **grant create（R275）**
  - `422`：`public_egress_grant_body_invalid`（畸形/未知/缺字段 body，handler 信封）、`public_egress_destination_unsupported`、`public_egress_ttl_invalid`、`public_egress_purpose_invalid`、`public_query_bounds`；以及 domain 返回的 `public_egress_grant_unavailable` / `public_egress_grant_write_failed` 既有映射。
  - `409`：`workspace_identity_or_restore_changed`；`503`：`public_egress_grant_unavailable`、`workspace_read_unavailable`。
- **revoke（R276）**
  - `404`：`public_query_egress_unknown`（未知或畸形 id）；`422`：`public_egress_revoke_body_invalid`（畸形 JSON/未知字段）；`503`：`public_query_egress_unavailable`、`public_egress_revoke_unavailable`。
- **refusal 码的闭集**：`P05RefusalReasonCode` **49 码**是七路由 HTTP refusal 的权威枚举；未知 `reason_code` 一律 DTO 拒绝（fail-closed），不得当作成功、不得伪造 reason、不得放宽为“已完成”。**R4.1 已完成**：旧 R3 `PublicResearchEgressRefusal` 由 19 码扩为 grant create ∪ revoke ∪ search 的真实并集（**34 码**，仍是 49 码的严格子集）；read/list/cancel/materialize 的拒绝只由 `P05Refusal` 覆盖，旧 egress DTO 不覆盖这 4 个旧路由。`public_query_egress_not_admitted` 及 publication-time / `public_research_*` 是持久回执 `reason_code`（HTTP 200），不是 HTTP refusal，两套枚举都不收。最终码集以 R4.1 最终 schema/生成 DTO 为准。

**C. 持久化回执 `reason_code`（HTTP 200 的 `failed`/`cancelled`，不是 HTTP 拒绝信封）**

- 如 `public_query_egress_revoked`、`public_query_egress_expired`、`public_query_egress_not_admitted`、`public_query_egress_binding_mismatch`、`public_query_egress_unknown`、`public_query_egress_required`、`public_query_egress_purpose_invalid`、`public_query_cancelled`、`public_research_disabled`、`public_research_*`、`public_response_*` / `public_channel_*` / `public_raw_*` 等。`P05ReceiptDto.reason_code` 是 1..128 的自由字符串（兼容旧历史），**不是闭集**；UI 对未知码必须原样展示并保守按“未成功/未采用”处理，**不能推断成功**。

**D. UI 提示原则（按码分类，不自动重试）**

- `expired`/`revoked`/`consumed`：提示“本次外发授权已失效/撤销/已使用；未发出新检索”，由用户明确重新生成授权。
- `binding_mismatch`/`scope_changed`/`destination_mismatch`：查询条件/用途/工作区代际变化，原授权不适用；重新读 scope 后重新确认 plan 并签发。
- `required`/`purpose_invalid` 或 `…EGRESS_REQUIRED|INVALID`：表单/流程未填用途或未取授权；不发送。
- `unknown`/`unavailable`/`result_unknown_retain_request`：显示“未确认/未执行；已保留请求身份”，用 `public_research_read` 回读。
- `workspace_identity_or_restore_changed`/`execution_epoch_changed`：刷新状态再操作；旧历史只读仍可看。
- `public_query_prior_execution_unknown`、`public_query_identity_conflict`：回读原 id/原 body；不覆盖、不换新 id 自动重试。
- `bounds`/`selection_bounds`：表单边界错误；`not_found`/`not_selectable`：重新 list/read，不自动重试。
- `5xx`/`unavailable`：保留身份，稍后显式回读；所有 refusal 都带 `knowledge_admission:"not_executed"`，**UI 不得显示“已检索/已采用知识”**。

## 5. P19 只读模型 provider（`model_providers_list` / `model_provider_resolve`）

### 5.1 `model_providers_list`

- payload **必须为空对象 `{}`**（非空 → `CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED`）；固定 `GET /api/v1/model-providers`；**不读 DB、200 零写入**。
- `200` 响应：`Registry`（`schema:"archeaxis.model-provider-registry/v1"`，`registry_id`、`catalog`、`policy`、`allowed_licenses`、`sdk_pins`、`providers`、`models`、`purposes`）。只读快照：6 providers / 10 models / 7 purposes；无价格、无凭据/密钥、无真实调用；SDK 全部 `installed=false`。
- **Cherry 8+1**：`catalog.source_files` 恰为 **8** 个真实上游路径；根 `providers.json` 单列在 `catalog.local_duplicates[0]`（与 `data/providers.json` 同 blob/SHA 的本地重复派生，不计 upstream）；`LICENSE` 单独 vendored。R4.1 NOTICE 措辞：上游原始 JSON 含历史公开价格/链接资料，运行时 `registry.json` 快照不采纳价格/endpoint/documentation URL，不声明实时价格或费用承诺；官方链接仅溯源，不是 API 密钥/凭据。

### 5.2 `model_provider_resolve` 请求（`ResolveRequest`）

- 外层仅 `{"body": {…}}`；body 仅允许 5 键：`purpose`、`lane`、`model?`、`fallback_mode?`、`fallback?`；必填 `purpose`、`lane`；`additionalProperties:false`。
- `purpose` 枚举：`answer | retest | material | document_check | embedding | companion | speech`；`lane`：`fast | deep`。
- `model`：`ModelId | null`；`fallback_mode`：`none | explicit`（缺省 `none`；无隐式回退）；`fallback`：`ModelId[]`，`maxItems:8`、候选不得重复/自引用/跨能力/未知；`ModelId` = `provider/model` 形态、≤160 字符，provider 小写 token，model 以字母数字开头并仅 `[A-Za-z0-9._-]`。
- 白名单/类型/长度/枚举/`maxItems` 均在 **route 阶段**校验；含 `url`/`endpoint`/`headers`/`allow_fallback`/任意额外键 → `CORE_COMMAND_MODEL_PROVIDER_PAYLOAD_INVALID`，零 HTTP。
- 路由阶段通过后发 `POST /api/v1/model-providers/resolve`，body 原样转发（不补默认值、不读 credential/endpoint）。**不执行模型、不调 SDK、不写配置。**

### 5.3 成功响应 `ResolvedRoute`（关键结构）

- 顶层：`schema:"archeaxis.model-provider-resolution/v1"`、`purpose`、`lane`、`required_capability`、`provider`（`id`/`display_name`/`kind`/`license`/`adapter`/`execution`）、`model`、`sdk`、`execution`、`fallback`（`mode`/`candidates`/`attempted`）、`embedding_identity`、`legacy_configuration`、`readiness`、`authorization`。
- `execution`：`state`（`NOT_WIRED | EXISTING_CHANNEL_NOT_WIRED`）、`invoked:false`、`real_calls:0`、`sdk_installed`；`authorization:"NOT_GRANTED"`。**始终 `invoked=false`、`real_calls=0`、`wired=false`、`NOT_GRANTED`**；这是只读解析结果，不是调用资格/质量认证。
- **四态 `readiness`**（`registered` / `sdk_pin_required` / `sdk_installed` / `execution` / `wired:false` / `authorization:"NOT_GRANTED"` / `invoked:false` / `real_calls:0` / `classification[]`）：
  - **已登记**：`REGISTERED`（全部 `registered=true`）；
  - **SDK 未装**：`SDK_NOT_INSTALLED`（hosted 及有 pinned SDK 的 provider）；`local-kokoro` 无外部 SDK → `SDK_NOT_APPLICABLE`（**不谎称 SDK 未装**）；
  - **未接线**：`NOT_WIRED`（hosted/provider 无执行路径）或 `EXISTING_CHANNEL_NOT_WIRED`（如本地既有通道 `lmstudio`/`local-kokoro` 未接新 resolver 执行）；
  - **未授权**：`NOT_GRANTED`。
  - 典型组合：hosted=`[REGISTERED, SDK_NOT_INSTALLED, NOT_WIRED, NOT_GRANTED]`；lmstudio=`[REGISTERED, SDK_NOT_INSTALLED, EXISTING_CHANNEL_NOT_WIRED, NOT_GRANTED]`；local-kokoro=`[REGISTERED, SDK_NOT_APPLICABLE, EXISTING_CHANNEL_NOT_WIRED, NOT_GRANTED]`。`document_check` / `embedding` / `speech` 与旧用途执行仍 `NOT_WIRED` / `EXISTING_CHANNEL_NOT_WIRED`，**不得声称已接线或已执行**。
- **`legacy_configuration`（只读既有 v1 `model-configuration`，不建第二配置库/不新表/不双写）**：`source:"v1_model_configuration"`、`read:true`、`revision`、`v1_purpose`（`speech`→`none`）、`binding_present`、`profile_id`、`credential_bound`（仅 boolean）、`protocol_match`（bool|null）、`model_match`（bool|null）、`permission_gate`/`permission_gate_state`、`execution`、`note`。已知权限门：`answer → machine.answer`、`embedding → search.semantic`（实读 capability，`ENABLED|DISABLED`）；`retest`/`material`/`document_check`/`companion`/`speech` 为 `NO_KNOWN_GATE`（不编造）。**绝不返回 `credential_ref`/endpoint/密钥/任何存储内容**；`credential_bound` 仅表示“有绑定”，不代表已授权/可用。
- **R4.1 只读零写入（已完成）**：`resolve` 走只读配置读取。**fresh empty DB**（尚未初始化 workspace identity）下：`model_providers_list` 仍 `200`（不读 DB、零写）；`model_provider_resolve` → `503 {"error":"MODEL_CONFIGURATION_UNAVAILABLE",…}`，且 `total_changes` 增量=0、`ui_workspace_identity_v1` 行数=0，不创建任何 workspace/jobs/audit 等记录。旧 v1 `GET model-configuration` 的主动初始化行为不变；初始化后 P19 GET/resolve 零写、可正常 `200`。已知权限门读失败 → `503 MODEL_CAPABILITY_GATE_UNAVAILABLE`（零写、不回显表名/gate）；非法请求 → `422`（零写）。
- **R4.1 embedding 完整身份（已完成）**：`index_model_id` 固定 `text-embedding-qwen3-embedding-0.6b`；`EmbeddingIdentity` = `{existing_model_id, index_model_id, preserved, state, migration, index_persisted:false, dimension:"UNKNOWN", model_version:"UNVERIFIED", identity_basis}`；`state` 仍仅 `PRESERVED | NO_EXISTING_BINDING`，`identity_basis` 为 `FULL_V1_IDENTITY_MATCH | NO_V1_BINDING`。**仅当所有 lane 的每个 v1 embedding binding 都完整证明与固定本地索引身份一致**（`model_id=INDEX`、`provider=lmstudio`、`protocol=openai`、固定本地 endpoint、无绑定凭据）时 `preserved=true` / `FULL_V1_IDENTITY_MATCH`；无 binding 时 `preserved=false` / `NO_EXISTING_BINDING` / `migration:"NOT_PERFORMED"`（不假称可迁移）；同名但 protocol/provider/endpoint/凭据不同（含主模型或任一 fallback）→ `409 NEEDS_INDEX_REBUILD`。`index_persisted=false` 明确没有持久向量索引迁移；不声称迁移成功。最终字段/语义以 R4.1 最终 schema/生成 DTO 为准。

### 5.4 P19 错误码

| 层 | 码 / 状态 | 触发 |
| --- | --- | --- |
| Tauri 预检 | `CORE_COMMAND_MODEL_PROVIDER_PAYLOAD_INVALID` | 外层非唯一 `body`、url/endpoint/headers/未知键；purpose/lane 缺失或非法；model 非 null 且非法；fallback_mode 非法；fallback 非数组/项非法/超 8 项；内层 allow_fallback 等额外键 |
| Tauri 预检 | `CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED` | `model_providers_list` payload 非空 |
| Core | `422 {"error":"MODEL_RESOLVE_REQUEST_INVALID","message":…}` | 请求体 schema/类型/长度/未知字段非法（统一 envelope，不再是裸 400/serde 原文） |
| Core | `409 {"error":"NEEDS_INDEX_REBUILD","message":…}` | embedding 主模型/任一 fallback 跨实际索引身份，或旧 v1 embedding binding 冲突 |
| Core | `422 {"error":"MODEL_UNKNOWN"|"MODEL_PROVIDER_UNKNOWN"|"MODEL_CAPABILITY_MISMATCH"|"FALLBACK_CYCLE"|"FALLBACK_DUPLICATE"|"IMPLICIT_FALLBACK_REFUSED"|"FALLBACK_CANDIDATES_REQUIRED"|"FALLBACK_CAPABILITY_MISMATCH"|"FALLBACK_UNKNOWN_MODEL"|"FALLBACK_UNKNOWN_PROVIDER",…}` | 解析语义拒绝（无隐式回退；仅显式同能力无环链） |
| Core | `503 {"error":"MODEL_CONFIGURATION_UNAVAILABLE",…}` | v1 配置不可读 / fresh DB 未初始化（R4.1 只读、零写） |
| Core | `503 {"error":"MODEL_CAPABILITY_GATE_UNAVAILABLE",…}` | 已知 capability 门读取失败（fail-closed） |

- 所有 `Rejection` 响应形状为 `{error, message}`（`model-provider.schema.json` 的 `Rejection`）；生成 DTO 对未知/额外字段拒绝。UI 对未知错误一律保守显示“未确认/未授权/未执行”，不推断成功、不自动重试、不把错误码当授权。

## 6. 真实错误例（公开捕获夹具；不贴本机路径/私日志）

> 以下均为**本地合成 Core/真实 Rust router + 临时 SQLite** 的捕获响应，不是真实公网/真实模型结果；捕获文件是静态夹具，可直接在仓库中打开复核。响应体是 `{reason_code, knowledge_admission}` 或 `{error, message}`；HTTP 状态由对应测试断言。R4.1 若改动了相关断言，以最终捕获夹具/测试为准。

**P05**（[public_research_p05_core_capture.json](../../tests/contract/fixtures/public_research_p05_core_capture.json)，键为捕获名；`knowledge_admission` 均为 `"not_executed"`）：

| 捕获键 | HTTP | `reason_code` | 场景 |
| --- | ---: | --- | --- |
| `refusal_revoked` | 403 | `public_query_egress_revoked` | 撤销 grant 后新搜索（零 worker） |
| `refusal_egress_required` | 403 | `public_query_egress_required` | 旧 body/无 grant 新搜索 |
| `refusal_grant_invalid_purpose` | 422 | `public_egress_purpose_invalid` | grant create 的 purpose 非法（控制字符/首尾空白等） |
| `refusal_revoke_unknown` | 404 | `public_query_egress_unknown` | revoke 未知/畸形 grant id |
| `refusal_settings_503` | 503 | `public_query_result_unknown_retain_request` | 能力设置不可读；pending run 保留 unknown、零 worker |

其余键为正例捕获：`grant_issued`、`grant_revoked`、`search_complete`、`read_complete`、`list_after_search`、`materialize_complete`、`cancel_terminal`、`legacy_read`、`legacy_list`、`legacy_materialize`、`legacy_replay`（旧历史只读/重放形状）。对应真实 Core 测试：[crates/archeaxis-api/tests/public_research_egress.rs](../../crates/archeaxis-api/tests/public_research_egress.rs)、契约测试 [test_public_research_p05_contract.py](../../tests/contract/test_public_research_p05_contract.py)；桥接单测在 [core_bridge.rs](../../src-tauri/src/core_bridge.rs) 的 `public_research_*` 模块。

**P19**（`config/model-providers/test-fixtures/captured/`，捕获自本地 Core HTTP，不调真实模型）：

| 文件 | HTTP | `error` | 场景 |
| --- | ---: | --- | --- |
| [rejection-request-invalid.json](../../config/model-providers/test-fixtures/captured/rejection-request-invalid.json) | 422 | `MODEL_RESOLVE_REQUEST_INVALID` | `fallback` 超过 8 项（`fallback accepts at most 8 candidates`） |
| [rejection-cross-identity.json](../../config/model-providers/test-fixtures/captured/rejection-cross-identity.json) | 409 | `NEEDS_INDEX_REBUILD` | 主 embedding 模型 `openai/text-embedding-3-small` ≠ 固定索引身份 |
| [rejection-embedding-legacy-conflict.json](../../config/model-providers/test-fixtures/captured/rejection-embedding-legacy-conflict.json) | 409 | `NEEDS_INDEX_REBUILD` | 旧 v1 embedding binding `legacy-qwen-embedding-v0` 与固定索引身份冲突 |

正例捕获：`registry.json`（`GET /api/v1/model-providers`）、`resolve-answer-deep.json`、`resolve-answer-deep-v1-bound.json`、`resolve-document-check-deep.json`、`resolve-embedding-no-binding.json`、`resolve-embedding-preserved.json`、`resolve-speech-fast.json`。共享边界用例 [resolve-boundary-cases.json](../../config/model-providers/test-fixtures/resolve-boundary-cases.json)（48 例：24 schema-invalid、16 语义拒绝、8 接受；Rust/Python/Node 同批校验）。对应契约测试 [test_model_provider_contract.py](../../tests/contract/test_model_provider_contract.py)、API 测试 [crates/archeaxis-api/tests/model_provider_api.rs](../../crates/archeaxis-api/tests/model_provider_api.rs)、领域测试 [crates/archeaxis-domain/tests/model_provider.rs](../../crates/archeaxis-domain/tests/model_provider.rs)。

> 说明：这些夹具是 R4 捕获的公开静态样例；R4.1 正在更新 `EmbeddingIdentity` additive 字段、`legacy_configuration` 语义与部分错误码断言，**最终捕获值/测试数由 lead 以 R4.1 最终报告为准**。捕获是证据样例，不是实时响应，不要从捕获夹具推断当前真实模型/SDK 可用。

## 7. 禁止绕过（Tauri / HTTP 边界，DOT 必须遵守）

1. **只走上述 9 个有限命令**；没有任意 URL/host/endpoint/headers/SQL/路径/credential/model 参数。P05 的 grant/revoke/search 外层仅 `body`；P19 resolve 外层仅 `body`；`model_providers_list` 必须 `{}`。额外键在 route 预检即拒，不建 TCP。
2. **search 不能绕过 grant**：Tauri 对缺/null/空 `purpose`/`egress_grant` 直接 `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`（零 HTTP）；Core 对新 request identity 在 `begin()` 要求 grant 并校验绑定/状态/时钟，缺任一 → 403 且不建 run、不启 worker。`research.public` enabled 不能代替 per-query grant。
3. **旧读命令不产生外发**：read/list/cancel/materialize 永不查/不消费 grant、不启 worker、不发网络；materialize 只从冻结回执 + 已存 raw bytes 派生。
4. **缓存重放不是新外发**：仅同 request_id + 完全相同已存 body 且终态；同 id 不同 body 409；pending 409。
5. **不能复用/跨 plan/跨 workspace/跨 restore_epoch 使用 grant**；不能改 body 复用旧 grant；撤销后重新 enable 不复活。
6. **不要直接写 SQLite/workspace_meta，不要自签发 grant_id**（伪造 id → 403 unknown；`eg_`+32hex 只是标识）；UI 只读响应。
7. **不要自动重试/自动重新签发**；只有用户明确的授权动作才可再签发。不存在 `egress_delete` / 任意 grant 列出等命令。
8. **不要用旧无 purpose/grant 的 body 发新 search**；旧历史入口用 list/read（/materialize）。当前 `frontend/src/presentation/publicResearch.ts` 仍为旧 body → 在桥接处 fail-closed；DOT 接线时改用 P05 生成 DTO。
9. **P19 只读**：`model_providers_list`/`model_provider_resolve` 不写配置、不建表、不调用 SDK/模型/worker、不返回 endpoint/credential_ref/密钥；`readiness` 的 `NOT_GRANTED`/`NOT_WIRED`/`SDK_NOT_INSTALLED` 不是可点击执行许可。不得绕过 resolver 直连 provider 或伪称“已授权/已执行”。

## 8. DOT 负责的 UI（R4.1 原始交接；合流时已由 `f9b53c69` 接入）

> 合流状态：本节保留 R4.1 交接时的原始待办与边界。CODEX 在 `f9b53c69` 将 P05 单次授权/撤回与 P19 目录/计划接入正式前端；此后前端使用生成 DTO，旧无 grant body 的 fail-closed 路径不再作为当前状态。实际同版验收见[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)；本节不得再引作“UI 未联动”的现状。

- **P05 授权 UI（R457）**：在 `frontend/src/presentation/publicResearch.ts`（或新 hook）接入 `public_research_egress_grant` / `public_research_egress_revoke`；R4.1 时全仓 UI 源码尚无 `public_research_egress_*` 调用，search 仍用旧 body，处于 fail-closed。
  1. 增加“本次用途（purpose）”输入与“外发授权”确认，说明范围（固定公开 provider 渠道、query/families/limit/community_site、TTL）。
  2. 先 `ui_state_read` 取 workspace_id/restore_epoch；`recovery_requires_confirmation=true` 时不发任何检索。
  3. 冻结 plan（query/families/limit/community_site/purpose/scope）并与 grant 绑定；任一变化提示并重新签发；新 request_id 必配新 grant；处理 `expires_at` 到期。
  4. 请求/响应改用 P05 生成 DTO（`P05SearchRequest`/`P05ReceiptDto`/`EgressGrantCreateRequest` 等），不要手写第二套 shape。
  5. 按 §4.2 区分桥接预检码、Core `{reason_code, knowledge_admission}`、extractor 纯文本 422、持久 failed/cancelled 回执；显示“未执行/未采用为知识”；不自动重试；保留 request_id 并支持显式 read。
  6. 区分“停止等待”`public_research_cancel`（仍 unknown）与“撤回外发授权”`public_research_egress_revoke`（迟回不发布）；按钮/状态语义一致。
  7. 旧历史入口用 list/read/materialize；撤销或过期不移除旧回执；不要用 search 重放旧 body。
  8. DOT 自己的组件/视觉/无障碍/实机宿主/用户签收测试由 DOT 负责。
- **P19 目录/计划预览**：消费 `model_providers_list` 的 `Registry` 与 `model_provider_resolve` 的 `ResolvedRoute`；展示四态 readiness、legacy 只读状态、fallback 候选与显式拒绝；计划预览不得渲染为“可执行/已授权”；不显示/不索取 endpoint、credential_ref、密钥；未知错误保守显示。
- **22 页与视觉**：继续按现行 SUP-044/SUP-045 与 UI 权威；R4.1 不改前端、22 页实现或视觉；DOT 在自己的工作树完成 UI 后按其门禁自验。
- **不要做的事**：改 `packages/contracts/**`、`core_bridge.rs`、`core-command.schema.json`、生成 `core-contract.ts` 或 P05/P19 生成物来“适配”UI；发现契约缺口先回报/由 DSH 侧修。不要将 UI mock/静态样例当作真实 Core/模型/公网已联动的证据。

## 9. 复跑/核对入口（仓库根）

- 生成器漂移：`python scripts/contracts/generate_public_research_p05_contract.py --check`；`python scripts/contracts/generate_public_research_egress_contract.py --check`；`python scripts/contracts/generate_model_provider_contract.py --check`。
- 契约/文档（经 `scripts/runtime/dev.py --pytest -- <tests> -q` 或直接 pytest）：`tests/contract/test_public_research_p05_contract.py`、`tests/contract/test_public_research_egress_contract.py`、`tests/contract/test_model_provider_contract.py`、`tests/contract/test_bulk_schema_matrix.py`、`tests/maintenance/test_contract_route_inventory.py`、`tests/maintenance/test_contract_number_consistency.py`、`tests/maintenance/test_contract_verification_map.py`。
- 真实 Core（合成 owned worker、无公网/模型）：`crates/archeaxis-api/tests/public_research_egress.rs`、`crates/archeaxis-api/tests/model_provider_api.rs`；领域：`crates/archeaxis-domain/tests/model_provider.rs`；Tauri 桥接单测：`src-tauri/src/core_bridge.rs` 的 `public_research_*` 与 `model_provider_routes`。
- 文档门禁：`python -B scripts/ci/check_document_authority.py`；`python -B scripts/ci/check_vnext_contracts.py`。
- 原始日志/捕获再生成说明见 R4/R4.1 本地报告与测试内 `#[ignore]` helper；不把原日志/私报告搬入公开文档。

## 10. 本轮边界与未验（不得省略）

- **R4.1 已在 §9 所列 `c94f4436` 回执中完成定向验收并进入合流**；本节保留当时的未验边界，最终同版身份与验收由唯一执行记录和冻结标签给出。R4/R3 历史回执绑定与封存不改、不移签。
- 未启动真实 Tauri 窗口/宿主，未生成可执行宿主/便携/安装版；未调用真实模型/SDK/公网；未验证真实供应商价格、账单、真实 embedding 索引迁移/重建；`document_check`/embedding/语音执行仍 `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED`。
- R4.1 自身未改 UI、22 页与视觉；合流由 `f9b53c69` 接入 P05/P19，随后由 CODEX P01 与最终同版复验覆盖。R4.1 未 push、未合 main、未发布、未改真实库/用户数据/设备。
- 所有读数为本地 A1/A2 合成或源级证据；不等于云端 CI、安装态、真实集成或 Owner 验收。
