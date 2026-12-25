# R4 P05 公网检索完整生成合同 + 有限 Tauri 对齐 + 撤销/过期/旧历史验证（task-20）

- 任务：`task-20`（共享任务已 claim；写范围见任务卡）；分支 `work/aaos-dsh-backend-20261225`；基线 HEAD `e05e1d3c`（R3 冻结 `9c677ebd`；clean `df6754f`；已合并 DOT `19647549`）。
- 结论：**P05 完整消费者合同、生成 DTO、契约测试、真实 Core 捕获响应与旧历史验证、Tauri 命令/白名单核对、DOT 联动说明全部落地**；本轮**未改 Core 语义、未新增/改名 HTTP 路由（仍 190）、未改 UI 组件、未修改 Tauri 桥接代码**（P05 所需 7 个命令 R3 已齐全且严格，核对即可）。真实读数：Core `public_research_egress` **13 passed / 0 failed**（12 旧 + 1 新）；Tauri `public_research_egress` 桥接单测 **3 passed / 0 failed**（169 filtered out）；契约+维护门禁 **289 passed**（含 P05 新文件 98 例；R3 egress 91 例未动）；两个生成器 `--check` exit 0；`git diff --check` exit 0。
- **读数的证据级别**：真实 Core HTTP（合成 owned worker，无真实公网/模型）与真实 Tauri 桥接单测（合成 loopback，无真实窗口）均实际执行。较早三次官方 run 因窗口内其他 agent 写仓被判 INVALIDATED（子进程仍 exit 0、全绿）；在 `r4-model` 写仓静默后，**三条官方 run 已全部复跑为 `LOCAL_PASS`、`source_consistent=true`、同一 `source_patch_sha256=50125df8…`**：`dsh-p05-contract-r2`（289 passed）、`dsh-p05-core-r3`（13 passed）、`dsh-p05-tauri-r2`（3 passed）；详见 §5。
- **最终共同 patch 复跑（r4-model 写完最终 report 后）**：`dsh-p05-contract-r3`（289 passed）、`dsh-p05-core-r4`（13 passed）、`dsh-p05-tauri-r3`（3 passed）均 `LOCAL_PASS`、`source_consistent=true`、前后 `source_patch_sha256=105429bb0d1c43a0c3048e69b9b6117c1bf6c8e179aab51fceca8cac40b1baf1`；该 patch 比 `r4-model` 自己的 `1ff3b083…` 多出其最终写入的 `R4-MODEL-P19.md`（00:34:30，仅文档）；此后只改本报告文字，代码/schema/测试未动。
- **边界**：未启动真实 Tauri 窗口/宿主；未调用真实模型或真实公网；DOT 前端尚未接入 grant 流程（本轮不改 UI，**不声明 P05 UI 已联动**）；未 commit/push/stash/reset。

## 1. 给 DOT 的 P05 联动合同

> 合同源：`packages/contracts/v1/public-research-p05.schema.json`（Draft 2020-12，全部 object `additionalProperties:false`）；生成物：`packages/contracts/generated/public-research-p05.ts`（类型 + 严格 `assertPublicResearchP05Dto`）。R3 的 `public-research-egress.schema.json` 原样保留、P05 schema 内**逐字嵌入**其 `$defs`（测试断言相等），不是第二套语义。

### 1.1 有限 Tauri 命令（7 个，全部既有，无新增）

| Tauri 命令名 | `Operation` 变体 | 方法 + HTTP 路径（未改） | 严格 payload | 成功响应 | 桥接上限 |
| --- | --- | --- | --- | --- | --- |
| `public_research_egress_grant` | `PublicResearchEgressGrant` | `POST /api/v1/research/public/egress-grants` | 仅 `{"body":{…}}`，body 字段见 §1.2 | `201` `EgressGrantRecord`（state `granted`） | 8,192 B / 30 s |
| `public_research_egress_revoke` | `PublicResearchEgressRevoke` | `POST /api/v1/research/public/egress-grants/revoke` | 仅 `{"body":{"grant_id":"eg_<32 lowercase hex>"}}` | `200` `EgressGrantRecord`（state `revoked`；幂等） | 2,048 B / 30 s |
| `public_research_search` | `PublicResearchSearch` | `POST /api/v1/research/public/search` | 仅 `{"body":{…}}`；**必须**含合法 `purpose` + `egress_grant`，再通过 plan 白名单 | `200` `P05ReceiptDto`（新执行或终态缓存重放） | 8 MiB / 135 s |
| `public_research_read` | `PublicResearchRead` | `POST /api/v1/research/public/read` | `{"body":{workspace_id,restore_epoch,request_id}}`（旧命令 body 直通，Core 严格 serde） | `200` `P05ReceiptDto` | 沿用既有 |
| `public_research_list` | `PublicResearchList` | `POST /api/v1/research/public/list` | `{"body":{workspace_id,restore_epoch}}`（旧命令 body 直通） | `200` `P05JournalDto` | 沿用既有 |
| `public_research_cancel` | `PublicResearchCancel` | `POST /api/v1/research/public/cancel` | `{"body":{workspace_id,restore_epoch,request_id}}`（旧命令 body 直通） | `200` `P05CancelDto` | 沿用既有 |
| `public_research_materialize` | `PublicResearchMaterialize` | `POST /api/v1/research/public/materialize` | `{"body":{workspace_id,restore_epoch,request_id,family,hit_id}}`（旧命令 body 直通） | `200` `P05SelectionDto` | 沿用既有 |

- 7 个命令同时在 `packages/contracts/v1/core-command.schema.json` 的 `operation` enum、`src-tauri/src/core_bridge.rs` 的 `Operation` 与 route 分支、`frontend/src/api/generated/core-contract.ts` 的 `CoreOperation` union 中（契约测试逐项对齐）。**没有** `public_research_egress_delete|list|issue_arbitrary|grant_any`、`http_request` 等。
- 旧 4 个命令（read/list/cancel/materialize）**未改**：路由分支仍是 `Some(body()?)` 直通；桥接只要求外层有 `body` 键；请求字段由 Core `Json<Target/Scope/Selection>` 的 `deny_unknown_fields` 严格校验（畸形/缺字段/未知字段是 Axum extractor 400/422，纯文本，不是 `{reason_code}` 信封）。DOT 按 §1.2 精确发送即可。
- grant/revoke/search：外层只允许 `body` 一个键、body 必须为对象；grant 允许字段 = `EgressGrantCreateRequest.properties`（9 个），必填 = 其 `required`（8 个）；search 允许字段 = `P05SearchRequest.properties`（9 个），必填 = 其 `required`（8 个）；revoke body 仅 `grant_id`。上述白名单由契约测试从桥接源码数组与 schema 逐项比对。
- P05 七个命令未新增 Tauri 变体；本轮**未改** `src-tauri/src/core_bridge.rs`、`core-command.schema.json`、`frontend/src/api/generated/core-contract.ts`。当前工作树里这三个文件有 `r4-model` 的 P19 改动（`model_providers_list` / `model_provider_resolve`），与本任务无关且互不覆盖。

### 1.2 payload / response 字段（以 Core 真实实现为准）

**公共边界**
- `workspace_id`：`^[a-f0-9]{32}$`；`restore_epoch`：`^(initial|[a-f0-9]{32})$`。
- `request_id`：`^[A-Za-z0-9_-]{1,128}$`（Core `finite_id`；**不允许点号**；比 OpenAPI 旧 `request_id` 正则更严，DOT 请按 P05/Core/Tauri 为准）。
- `families`：1..3 个、互不重复、有序；枚举 `encyclopedia | community | research`（顺序进入 binding hash）。
- `limit`：整数 1..3；`community_site`：`academia | stats`（可选，缺省有效值 `academia`）。
- `query`：trim 后非空、≤1000 字符、≤4000 UTF-8 字节、无控制字符；首尾空格允许（只要 trim 非空）。
- `purpose`：**不是枚举**；非空、等于自身 trim、≤128 UTF-8 字节、无控制字符（Core `valid_purpose`）。grant 与 search 的 `purpose` 必须逐字相同。
- `destination`：只允许 `public_research`；`ttl_seconds`：整数 1..3600（Core 时钟；`now >= expires_at` 即过期）。
- `hit_id`：非空、≤256 字节；`family` 同上枚举。

**R206 search（新执行）— `P05SearchRequest`**
- 必填：`request_id, workspace_id, restore_epoch, query, families, limit, purpose, egress_grant`；可选：`community_site`。
- `egress_grant`：`^eg_[a-f0-9]{32}$`，必须是由 R275 针对**同一 plan/purpose/当前 scope** 签发、未过期未撤销未消费的 grant。
- 响应 `P05ReceiptDto`（与 `core-document.schema.json` 的 `PublicResearchReceiptDto` 逐字一致）：
  - `schema:"archeaxis.public-research-receipt/v1"`、`workspace_id`、`restore_epoch`、`request_id`、`query`、`families`、`limit`、
  - `state`：`unknown | complete | partial | failed | cancelled`；
  - `channels`：`Array<P05ChannelDto> | null`（`complete/partial/failed` 执行后为数组；`unknown` 初始/未确认与发布期拒绝为 `null`）；
  - `reason_code`：`string | null`（≤128；失败/取消时持久化原因）；`provider_stop_state:"unknown"`；`knowledge_admission:"not_executed"`；可选 `community_site`（仅当请求带该字段时回显）。
  - **回执不回显 `purpose` / `egress_grant`**（不要从 receipt 取 grant；也不要把它们塞进期望回执）。
  - channel：`family, provider(枚举 wikipedia|dbpedia|stackexchange|openalex|crossref), status(complete|limited|failed|offline|unknown), retrieved_at, request_url, retry_after_seconds(int|null), error_code(string|null), hits(0..3 P05HitDto), raw_source(P05SourceDto|null), raw_representation:"http_entity_body_bytes"`。
  - hit：`id, family, provider, title, url, retrieved_at, content(metadata|excerpt|full_text), excerpt, locator|null, license|null, free_access(free|unknown), upstream_revision|null, representation(wikitext|html_text|abstract|metadata), truncated`。
  - `P05SourceDto`：`{kind:"source", source_id, sha256(64 lowercase hex)}`。

**R275 grant create — `EgressGrantCreateRequest`**
- 必填：`workspace_id, restore_epoch, query, families, limit, purpose, destination, ttl_seconds`；可选：`community_site`。
- `201` 响应 `EgressGrantIssued`：`schema:"archeaxis.public-research-egress-grant/v1"`, `grant_id(eg_+32hex)`, `workspace_id`, `restore_epoch`, `query`, `families`, `limit`, `community_site`（**总是记录有效值**，缺省为 `academia`）, `purpose`, `destination:"public_research"`, `binding_sha256(64hex)`, `issued_at`, `expires_at`（Unix 秒）, `state:"granted"`, `request_id:null`。
- 签发只做 plan 绑定与持久化：**不发查询、不启 worker、不发网络**。plan 内任一字段变化都需重新签发。

**R276 revoke — `EgressGrantRevokeRequest` / `EgressGrantRevoked`**
- 请求仅 `{grant_id}`。`200` 响应 = 原 record + `state:"revoked"` + `revoked_at`；`request_id` 为 `string|null`；`consumed_at` **仅当已被查询消费时出现**（schema `if/then/else`：`request_id` 为字符串 ⇔ 必有 `consumed_at`）。已 revoked 的再次 revoke 幂等返回原 record。
- 未消费的 revoked：`request_id:null`、无 `consumed_at`；已消费后 revoke：保留 `request_id` 与 `consumed_at`。
- 未知/畸形 grant_id：`404 public_query_egress_unknown`；畸形 JSON/额外字段：`422 public_egress_revoke_body_invalid`。

**R207 read — `P05ReadRequest`**：`{workspace_id, restore_epoch, request_id}` → `200 P05ReceiptDto`；未终态执行读为 `state:"unknown"`；**不需要也不消费 grant**；永不重试查询、不推断 provider 已停止。未知/畸形 id：`409 public_query_not_found` / `public_query_bounds`（不是 404）；scope 不符：`409 workspace_identity_or_restore_changed`。

**R208 list — `P05ListRequest`**：`{workspace_id, restore_epoch}` → `200 P05JournalDto`：`schema:"archeaxis.public-research-journal/v1"`, `receipts`（0..16，按写入倒序最新 16 条）, `limit:16`, `scope:"latest_requests_only"`。**不是全量分页**；旧回执（含无 `purpose`/`egress_grant` 的历史行）会列出；无需 grant、无 worker/网络。

**R209 cancel — `P05CancelRequest`**：`{workspace_id, restore_epoch, request_id}` → `200 P05CancelDto`：`{schema:"archeaxis.public-research-cancel/v1", request_id, cancel_requested:bool, execution_state:"unknown", provider_stop_state:"unknown"}`。
- 仅当前接受中的同 restore_epoch 请求可能令 `cancel_requested:true`；已终态请求返回 `cancel_requested:false`；响应**不证明**清理完成或远端已停（`provider_stop_state` 恒 `unknown`）。
- 历史其他 restore_epoch 的回执：`409 public_query_execution_epoch_changed`；不删除/不改写回执；不需要 grant。

**R210 materialize — `P05MaterializeRequest`**：`{workspace_id, restore_epoch, request_id, family, hit_id}` → `200 P05SelectionDto`：
`schema:"archeaxis.public-research-selection/v1", request_id, family, hit_id, reference(P05SourceDto 派生快照), raw_reference(P05SourceDto 原 API 原始字节), title, representation, truncated, note, knowledge_admission:"not_executed"`。
- 只接受 complete/partial 冻结回执中同 family 的既有 hit；校验 raw_source 的 source_id/sha 与字节；返回派生 source 引用，**不新发网络、不需要/不消费 grant、不采用为知识**。
- 需要**当前** workspace/restore epoch（否则 `409 workspace_identity_or_restore_changed`）；空/超 256 字节 `hit_id` 或非法 `family`：`422 public_selection_bounds`；回执不可选/未知 channel/hit：`409 public_query_not_selectable|public_channel_not_found|public_hit_not_found`；原始字节不符：`409 public_raw_source_identity_changed` 等。

**旧历史（pre-R6 行）**：`request_json` 中没有 `purpose`/`egress_grant` 的行，经 read/list/materialize 仍可读（回执形状不变，仍为 `P05ReceiptDto`）。Core HTTP 允许用**无 egress 字段的旧 body** 对已存在的终态 request_id 做**精确重放**（`200` 缓存回执、无需 grant/无新 worker/无网络）；但 Tauri `public_research_search` 在预检就拒绝该旧 body（`CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`）。**DOT 的旧历史入口必须用 read/list，不要重新调 search。**

### 1.3 grant → search 顺序与状态机

```
ui_state_read（取 workspace_id/restore_epoch；recovery_requires_confirmation=true 时不做任何检索）
  → 固定本次 plan：request_id（新一次请求用新 id）、query、families(有序)、limit、community_site?、purpose
  → public_research_egress_grant {body:{...plan, destination:"public_research", ttl_seconds}}
       201 → 保存 grant_id / expires_at（同一 plan 与 purpose）
  → public_research_search {body:{request_id, ...同一 plan, purpose, egress_grant:grant_id}}
       → 200 receipt（complete/partial/failed/cancelled/unknown）
       → 403/409/422/503 refusal：不要自动重发；按 reason_code 处理（见 §1.4）
  → （需要时）public_research_egress_revoke {body:{grant_id}}
       running 中撤销会 signal 取消；迟回结果在发布事务内被再次拒绝；旧回执不变
```

- 有效 `community_site` 参与绑定：grant 省略时记为 `academia`；search 省略时按 `academia` 计算。因此 `academia` 场景两边都省略（或都写 `academia`）均可匹配；`stats` 必须两边都带 `community_site:"stats"`。
- **一次一用**：admission 在 Immediate 事务里把 grant 从 `granted` CAS 成 `consumed`（写 `request_id`、`consumed_at`）并插入 pending run。第二次用同一 grant 的新请求 → `403 public_query_egress_consumed`（若之后已 revoke 则 `public_query_egress_revoked`）。
- **任何 plan/scope/purpose 变化**（query、families 顺序或集合、limit、有效 community_site、purpose、workspace、restore_epoch）→ 旧 grant 不匹配（`403 public_query_egress_binding_mismatch` / `public_query_egress_scope_changed`），必须**用新 plan 重新签发**；不要尝试“改一个字段复用旧 grant”。
- **TTL 建议**：UI 取较短寿命（如 60–300 s；最大 3600）。`expires_at` 是 Core 时钟 Unix 秒；到期后 admission `403 public_query_egress_expired`；运行中到期会在 publish 前被拒，回执 `state:"failed"`、`channels:null`、`reason_code:"public_query_egress_expired"`。
- **请求身份**：`request_id` 一经发出就要保留；网络不确定/超时不要换新 id 自动重试，而是 `public_research_read` 回读该 id（`unknown` 表示未确认，不得声称失败或成功）。
- **撤销时机**：运行中用户点“停止/撤回”先调 `public_research_cancel`（仅停止等待，不代表远端停止）；若要**撤回外发授权**，调 `public_research_egress_revoke`，它会 signal 运行中请求取消且迟回不发布。终态后 revoke 仅作审计/防复用，不影响旧回执。
- grant 生命周期（持久化 record）：`granted` →（admission）`consumed` →（revoke）`revoked`；未使用直接 revoke：`granted` → `revoked`。**revocation 单调**：重新启用 `research.public` 能力不会复活任何已撤销 grant。

### 1.4 错误码与 UI 提示建议

**A. Tauri 桥接预检（在 `route` 阶段、HTTP client 建立之前；零 TCP；UI 看到的是这些错误码）**

| 桥接错误码 | 触发 | UI 建议 |
| --- | --- | --- |
| `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED` | search 的 `purpose` 或 `egress_grant` 缺失 / `null` / 空串 / `purpose` 全空白；包括旧 body | 不发请求；先完成“用途 + 外发授权”；提示用户填写用途/先生成授权 |
| `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_INVALID` | search 的 `purpose` 非字符串、首尾空白、控制字符、>128 字节或 >128 字符；`egress_grant` 非字符串或不符合 `eg_[a-f0-9]{32}` | 停留在表单，按字段提示修正；不要自动重试 |
| `CORE_COMMAND_PUBLIC_RESEARCH_PAYLOAD_INVALID` | 外层/ body 出现 `url`/`endpoint`/`headers`/任意额外键；缺 `body` 或 body 非对象；grant/revoke/search 字段白名单、类型、边界（workspace/epoch/request_id/query/families/limit/community_site/destination/ttl）非法 | 视为前端契约错误（Bug），不要展示为“搜索失败”；不要自动重试 |
| （serde 解析）未知 operation / payload 非对象 | 例如 `public_research_egress_delete`、`http_request` | 不会进入 route；无 HTTP |
| `CORE_COMMAND_BODY_REQUIRED` 等旧命令外层缺 body | read/list/cancel/materialize 缺 `body` | 修正调用 |

**B. Core handler refusal（JSON 信封 `{reason_code, knowledge_admission:"not_executed"}`；由 Tauri 透传 status/body）**

- search：
  - `403`：`public_query_egress_required`（新请求缺 purpose 或 grant；或 grant 未提供）、`public_query_egress_purpose_invalid`、`public_query_egress_unknown`、`public_query_egress_scope_changed`、`public_query_egress_destination_mismatch`、`public_query_egress_binding_mismatch`、`public_query_egress_revoked`、`public_query_egress_consumed`、`public_query_egress_expired`、`human_authorization_required`。
  - `422`（handler 信封）：`public_query_bounds`（plan 越界/重复 family/空 query 等）。**注意**：畸形 JSON、缺必填字段、类型错误、未知 body 键由 Axum `Json<Request>` extractor 直接拒绝（纯文本 400/422，**没有** `reason_code`）——Tauri 预检已先行拦截这些形状。
  - `409`：`workspace_identity_or_restore_changed`、`public_query_identity_conflict`、`public_query_prior_execution_unknown`、`public_query_receipt_unconfirmed`、`public_query_receipt_invalid`、`public_query_write_unavailable`、`public_query_write_unconfirmed`、`public_query_read_unavailable`、`public_query_registry_conflict`、`request_encoding_failed`。
  - `503`：`public_query_egress_unavailable`（grant 记录不可读）、`public_query_admission_unavailable`、`public_query_registry_unknown`、`public_query_result_unknown_retain_request`（能力设置不可读/清理或结果未知，pending run 保留为 unknown）、`workspace_read_unavailable`。
- read/list/cancel/materialize：
  - `403`：`human_authorization_required`。
  - `409`：`workspace_identity_or_restore_changed`、`workspace_read_unavailable`、`public_query_bounds`、`public_query_not_found`、`public_query_read_unavailable`、`public_query_receipt_invalid`、`public_query_request_invalid`；cancel 另有 `public_query_execution_epoch_changed`；materialize 另有 `public_query_not_selectable`、`public_channel_not_found`、`public_hit_not_found`、`public_hit_invalid`、`public_raw_source_missing`、`public_raw_source_read_failed`、`public_raw_source_identity_changed`、`public_raw_source_bytes_unavailable`、`public_derived_source_write_failed`。
  - `422`（handler 信封）：仅 materialize 的 `public_selection_bounds`。其余畸形/缺字段/未知键 → extractor 纯文本 400/422。
  - `503`：`public_query_read_unavailable`（read/list/store 失败）、`public_query_cancel_unavailable`、`public_query_registry_unknown`、`public_selection_write_unavailable`。
- grant create：
  - `422`：`public_egress_grant_body_invalid`（畸形/未知/缺字段 body，handler 包成信封）、`public_egress_destination_unsupported`、`public_egress_ttl_invalid`、`public_egress_purpose_invalid`、`public_query_bounds`；以及 handler 对 domain 返回的 `public_egress_grant_unavailable` / `public_egress_grant_write_failed` 的既有映射（预存行为，见 §8）。
  - `409`：`workspace_identity_or_restore_changed`；`503`：`public_egress_grant_unavailable`（store 提交失败）、`workspace_read_unavailable`。
- revoke：
  - `404`：`public_query_egress_unknown`（未知或畸形 id）；`422`：`public_egress_revoke_body_invalid`（畸形 JSON/未知字段）；`503`：`public_query_egress_unavailable`、`public_egress_revoke_unavailable`。

**C. 持久化回执 `reason_code`（HTTP 200，`state:"failed"` 或 `"cancelled"`；不是 HTTP 拒绝信封）**
- 例如 `public_query_egress_revoked`、`public_query_egress_expired`、`public_query_egress_not_admitted`、`public_query_egress_binding_mismatch`、`public_query_egress_unknown`、`public_query_egress_required`、`public_query_egress_purpose_invalid`（发布事务再次校验被拒，`channels:null`，零 raw/derived source）；`public_query_cancelled`（取消）；`public_research_disabled`（能力被禁用）；`public_research_*`（executor 有限安全码）；`public_response_*` / `public_channel_*` / `public_raw_*`（发布校验失败）。
- `public_query_egress_not_admitted` **只**作为持久 failed receipt 的 `reason_code` 出现，**不是** HTTP refusal body（P05 refusal enum 故意不含它，契约测试专门断言）。

**D. UI 提示建议（按 reason_code 分类，避免误报）**
- `public_query_egress_expired` / `_revoked` / `_consumed`：提示“本次外发授权已失效/已撤销/已使用；未发出新检索。”→ 需要用户明确操作重新“生成授权”并重试（新 request_id 或保留并回读原 id）；**不要自动重试**。
- `public_query_egress_binding_mismatch` / `_scope_changed` / `_destination_mismatch`：提示“查询条件、用途或当前工作区/恢复代际已变化，原授权不适用”；重新读 `ui_state_read`、重新确认 plan 后再签发。
- `public_query_egress_required` / `_purpose_invalid` / Tauri `EGRESS_REQUIRED|INVALID`：表单/流程未填用途或未取授权；不发送。
- `public_query_egress_unknown` / `_unavailable` / `public_query_result_unknown_retain_request`：提示“授权或执行状态未确认；已保留请求身份，可回读”。用 `public_research_read` 回读，不要生成新 id 自动重试。
- `workspace_identity_or_restore_changed` / `public_query_execution_epoch_changed`：提示“工作区已恢复或切换，当前视图不是原执行代际”；刷新状态后再操作；旧历史只读仍可看（materialize 需当前 scope）。
- `public_query_prior_execution_unknown`：同 request_id 仍是未确认执行；回读，不自动重发。
- `public_query_identity_conflict`：同 request_id 的 body 与已存请求不同；用原 body 回读或新 request_id + 新 grant。
- `public_query_bounds` / `public_selection_bounds`：表单边界错误（长度/families/limit 等）；不发送/不重试。
- `public_query_not_found` / `public_channel_not_found` / `public_hit_not_found` / `public_query_not_selectable`：列表/材料已变化或不可选；重新 list/read，不自动重试。
- `public_selection_write_unavailable` / `public_query_read_unavailable` / `public_query_cancel_unavailable` / `public_query_registry_unknown`：503 未确认；保留身份，稍后显式回读。
- `public_egress_*`：授权签发/撤回失败；保留用户输入，展示原因，允许用户修复后显式重试（新授权）。
- 所有 refusal 都带 `knowledge_admission:"not_executed"`；UI 不要显示“已检索/已采用知识”。DOT 现有 `publicResearch.ts` 在失败时统一提示“公开检索未确认；保留请求身份，可显式回读”属于安全但不区分原因；P05 接线时应按上述分类。

### 1.5 旧历史 / 撤销 / 过期 / 缓存重放策略

| 场景 | 行为（真实实现） | DOT 应对 |
| --- | --- | --- |
| 旧回执 read（含 pre-R6 无 egress 字段行） | `200 P05ReceiptDto`；不需要/不消费 grant；不读 capability_settings；不改写 | 进入旧历史/回执页直接 `public_research_read` |
| 旧回执 list | `200 P05JournalDto`，最新 16 条；旧行照常出现 | 列表用 `public_research_list`，无需 grant；不要用 search 重建旧历史 |
| 旧回执 materialize | `200 P05SelectionDto`；需当前 scope + 原始字节完好；不重发查询；不采用知识 | 选择引用时才调用；不当作知识入库 |
| 旧 body 精确重放（Core HTTP） | 同 request_id 且 `old == frozen` 的终态行 → `200` 原回执，无 grant/无 worker/无网络 | **Tauri 会预检拒绝旧 body**，UI 不要走 search 重放旧历史；用 read |
| 新 request_id + 旧 body（Core HTTP） | `403 public_query_egress_required`；零 run/零 worker | 不会发生（Tauri 先拒绝）；若见到按未授权处理 |
| 撤销（grant 未用/已用/运行中） | 单调 `revoked`；运行中 signal 取消；迟回在 publish 事务拒绝 → failed receipt `channels:null`、零 source；旧回执不变；幂等 | 运行中“撤销外发”调 `public_research_egress_revoke`；随后 `read` 回读；不要假设立即得到 `cancelled`（可能 unknown/failed） |
| 过期 | admission `403 expired`；运行中过期 → 发布前拒绝 → failed receipt `reason_code:expired`、`channels:null` | 重新签发新 grant；不要复用旧授权 |
| 一次性消费 | pending 创建时即 `consumed`；同 grant 新 id → `403 consumed` | 每次新搜索（新 request_id）都先签发新 grant |
| 终态缓存重放（含新请求） | 同 request_id + 完全相同 body（含 purpose/egress_grant）→ `200` 原回执；不需要新 grant；无新 worker/网络 | 网络不确定时用 **原 body** 重放或直接 `read`；若界面只需要回读，优先 `read` |
| pending 同 id 重试 | `409 public_query_prior_execution_unknown` | 只 `read`（得到 `state:"unknown"`），不要新 id 自动重试 |
| 同 id 不同 body | `409 public_query_identity_conflict` | 不合并/不覆盖；用原身份回读或新 id + 新 grant |
| 取消 | 接受中才 `cancel_requested:true`；终态 false；不删回执；不证明远端停止 | “停止等待”之后必须显式 `read`，不要把取消回执当最终回执 |
| 能力设置不可读 | 新 search → `503 public_query_result_unknown_retain_request`，run 保留 pending/unknown，零 worker；旧 read/list/materialize 仍 `200` | 保留请求身份；显示“未确认/未执行”；稍后 `read`；旧历史照常可看 |
| 发布期 egress 拒绝（撤销/过期/其他） | 回执 `state:"failed"`、`channels:null`、`reason_code` 为对应 egress 码；零 raw/derived source | 展示“因授权失效未发布结果”；旧回执仍可用；不要伪造结果 |
| 发布期非 egress 失败/取消 | `state:"failed"`/`"cancelled"`、`channels:null`、`reason_code` 为 executor/publication/cancel 码 | 展示对应原因；不自动重试 |

### 1.6 禁止绕过（Tauri/HTTP 边界）

1. **只能走 7 个有限命令**；无任意 URL、host、endpoint、headers、SQL、路径、credential、model 字段；grant/revoke/search payload 仅允许单一 `body` 键，外层或 body 级 `url`/`endpoint`/`headers`/额外键在预检即拒（`CORE_COMMAND_PUBLIC_RESEARCH_PAYLOAD_INVALID`），不建立 TCP 连接（桥接单测用非阻塞监听器证明零 accept）。
2. **search 不能绕过 grant**：Tauri 对缺/null/空 `purpose`/`egress_grant` 直接 `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`（零 HTTP）；Core 对新 request identity 在 `begin()` 中要求 grant 并做绑定/状态/时钟校验，缺任一 → `403` 且**不建 run、不启 worker**。
3. **旧读命令不产生外发**：read/list/cancel/materialize 永远不查 egress、不消费 grant、不调 worker；materialize 只从冻结回执+已存 raw bytes 派生。不能借它们“重新检索引擎”。
4. **缓存重放不是新外发**：仅当 request_id 与已存 body 完全相同且行已终态；同 id 不同 body 409；pending 409。不能利用重放绕过新 grant 获取新结果。
5. **不能靠 `research.public` 能力 enabled 代替授权**：enabled 只是执行前置；每次新查询仍须专用 grant。grant 撤销后重新 enable 不复活。
6. **不能复用/跨 plan 使用 grant**；不能改 request body 后仍用旧 grant；不能跨 workspace/restore_epoch。
7. **不要直接写 SQLite/workspace_meta、不要自签发 grant_id**：grant 记录由 Core 持久化，`eg_`+32hex 只是标识（伪造 id → `403 unknown`）；UI 只读响应。
8. **不要自动重试/自动重新签发**；用户明确的授权动作才能再签发。不要自动调用 revoke 之外的“删除授权”命令（不存在）。
9. **不要用旧 `PublicResearchRequest`（无 purpose/grant）发新 search**；DOT 当前 `frontend/src/presentation/publicResearch.ts` 第 36 行仍是旧 body，会在桥接处 fail-closed。

### 1.7 当前 DOT 仍待做的 UI 改动（**本轮未改；未声明 P05 UI 已联动**）

1. **接线授权命令**：在 `frontend/src/presentation/publicResearch.ts`（或新 hook）里调用 `public_research_egress_grant` / `public_research_egress_revoke`；当前整个 `frontend/src` 除生成 `core-contract.ts` 外没有任何 `public_research_egress_*` 调用；`publicResearch.ts` 仍以旧 body 调 `public_research_search`（会被 `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED` 拒绝，当前搜索处于 fail-closed）。
2. **表单/流程**：增加“本次用途（purpose）”输入与“外发授权”确认；说明外发范围（固定公开 provider 渠道、query/families/limit/community_site、TTL）；获取当前 `ui_state_read` scope，恢复待确认时不发请求。
3. **plan 冻结与重签**：把 query/families/limit/community_site/purpose/scope 与实际 grant 绑定；任一变化提示并重新签发；新 request_id 必须新 grant；处理 `expires_at` 到期提示。
4. **请求 DTO 更新**：`PublicResearchRequest`（core-contract.ts 旧生成类型）缺 `purpose`/`egress_grant`；请改用 P05 生成的 `P05SearchRequest`/`P05ReceiptDto` 等（`packages/contracts/generated/public-research-p05.ts`，`assertPublicResearchP05Dto`），不要手写第二套 shape。
5. **错误分支**：按 §1.4 区分桥接预检码、Core `{reason_code, knowledge_admission}`、extractor 纯文本 422、持久 failed/cancelled 回执；显示“未执行/未采用为知识”；不自动重试；保留 request_id 并支持显式 `read`。
6. **运行中停止/撤回**：区分 `public_research_cancel`（仅停止本地等待，状态仍 unknown）与 `public_research_egress_revoke`（撤回授权，迟回不发布）；按钮文案/状态要与这两者语义一致。
7. **旧历史入口**：用 `public_research_list`/`read`/`materialize`，无需 grant；不要用 search 重放旧 body（Tauri 会拒）；旧回执列表/详情/引用选择保持可用，撤销或过期不得移除旧回执。
8. **DOT 自己的 UI/交互测试**：P05 仅提供合同、DTO、真实 Core/Tauri 桥接证据；DOT 端组件测试、视觉/无障碍、实机宿主与用户签收仍归 DOT/后续轮次。

## 2. 生成的完整 P05 合同

| 文件 | 说明 |
| --- | --- |
| `packages/contracts/v1/public-research-p05.schema.json`（新，43,663 B，SHA-256 `cb85069e8dc85ef1fb6cf0db136de2068d7fba7f9c041544d55cfd9552144318`） | Draft 2020-12；`$id` 为 `https://archeaxis.local/contracts/v1/public-research-p05.schema.json`；32 个 `$defs`；根 `anyOf` 覆盖 search / 旧重放 / read / list / cancel / materialize / grant create / grant revoke / grant record / receipt / journal / cancel / selection / refusal；全部 object `additionalProperties:false`；`x-tauri-operations` 列出 7 个命令→`POST path`。 |
| `scripts/contracts/generate_public_research_p05_contract.py`（新，11,243 B） | 与 R3/B04 同风格：`--root` / `--check`；输出头两行含生成来源与 **schema SHA-256**；从 `$defs` 生成 TS 类型 + `PublicResearchP05DtoByName` + 严格 `assertPublicResearchP05Dto`（本地 `$defs` 引用、`const`/`enum`/`anyOf`/`oneOf`/`if-then-else`、对象未知键、长度/数值/数组/`uniqueItems`/pattern、非 JSON 值 NaN/Infinity/循环/非 plain object 全拒；不做归一化）。 |
| `packages/contracts/generated/public-research-p05.ts`（新，44,859 B，SHA-256 `30b81f7ab3649c23f2304e6c1c1dc81fce79888367111133620a906443066100`） | 生成的类型 + 严格校验器；内嵌 `$defs` 与 schema 完全一致；`--check` 对 schema 或 DTO 任一漂移返回非 0。 |
| `tests/contract/test_public_research_p05_contract.py`（新，65,952 B，98 例） | schema 结构/严格/无环/重复项对齐、请求/响应/错误正负例（含全部 49 个 handler refusal code）、根 union 反绕过负例、Rust 结构字段/常量对齐、OpenAPI/HTTP 合同/Tauri 命令名对齐、生成器 `--check` 与漂移探测、Node 校验器（93+ 正/负例 + 捕获响应）、真实 Core 捕获响应校验。 |
| `tests/contract/fixtures/public_research_p05_core_capture.json`（新，15,238 B，SHA-256 `8458dc2bc0495eb60fe83209ae2e8e821d5e14d60ca7a2e80b6075d79e2a3184`） | 由真实 Core HTTP 测试写出的 16 个真实响应体：grant issued/revoked、search complete、read、list、materialize、cancel、4 类 refusal（403/404/422/503）、legacy read/list/materialize/replay。Python `jsonschema`、Node 生成校验器、以及 canonical `core-document.schema.json` 定义共同校验。 |
| `tests/contract/test_bulk_schema_matrix.py`（+2/-1） | `test_schema_matrix_coverage_status_is_explicit` 要求 `*.schema.json` 全登记，新增 `public-research-p05.schema.json` 一行（`r4-model` 的 model-provider 行未动）。 |

**单源/不重复**：
- P05 schema 的 16 个 R3 egress `$defs`（`EgressFamily…PublicResearchEgressRefusal`）与 `public-research-egress.schema.json` **逐字相等**（测试断言）；R3 schema/生成器/TS/91 测试**零改动**（`git status` 空）。
- 7 个响应 DTO（`P05SourceDto/HitDto/ChannelDto/ReceiptDto/JournalDto/CancelDto/SelectionDto`）是 `core-document.schema.json` 同名 `PublicResearch*Dto` 的逐字副本（仅改名和内部 `$ref`），测试断言反向改名后完全相等，避免“第二套回执形状”。
- `P05RefusalReasonCode` 49 个码：从 runtime/domain 源码逐项核对：每个码都在源码出现；runtime 中所有 `failure(StatusCode::…, "…")` 字面量都在 enum 内；且逐路由可达集合的并集**恰好等于** enum（无发明、无遗漏）；R3 egress refusal enum 是其子集；`public_query_egress_not_admitted` 明确排除（仅持久回执）。
- 契约未发明字段/语义：`purpose` 仍是非枚举自由文本；`request_id` 按 Core `finite_id`（不含点号）；所有边界与代码一致（见测试 `test_p05_request_shape_is_exactly_the_real_core_structs_and_no_transport_overrides`）。

## 3. Tauri 有限命令核对（本轮未改 Tauri 代码）

- 7 个命令全部已存在于 `Operation`、route 分支、`core-command.schema.json`、`core-contract.ts` 的 `CoreOperation`（R3 已实现）。P05 无需新增/调整命令，**没有对 `src-tauri/src/core_bridge.rs` 做任何 P05 hunk**（当前该文件在共享工作树中由 `r4-model` 的 P19 改动修改，保留其改动）。
- 白名单核对（测试用源码解析，不是手抄）：
  - `public_research_body` 仅接受 `fields.len() == 1 && fields.contains_key("body")` 且 body 为对象；
  - `public_research_egress_grant_body` 的 allow/required 数组 == `EgressGrantCreateRequest.properties/required`；`destination == "public_research"`；TTL 1..=3600 常量；
  - `public_research_search_body` 的 allow/required 数组 == `P05SearchRequest.properties/required`；先判 `purpose`/`egress_grant` 缺失/空 → `EGRESS_REQUIRED`，再类型/格式 → `EGRESS_INVALID`，再共享 plan 白名单 → `PAYLOAD_INVALID`；route 分支调用该函数（因此预检早于 `execute` 内的 HTTP client 构建）；
  - `public_research_egress_revoke_body` 仅 `{grant_id}` + `eg_`+32hex；
  - read/list/cancel/materialize 的 route 分支仍为 `Some(body()?)`，不含 egress/purpose 检查；路径未改；
  - 未知命令（`public_research_egress_delete|list|issue_arbitrary|grant_any`、`http_request`）不在 enum、serde 反序列化直接拒绝。
- 桥接既有 3 个单测实际运行结果（本轮复跑）：**3 passed；0 failed；0 ignored；169 filtered out；finished in 0.15s**（`dsh-p05-tauri-r1`，`--bin ArcheAxis public_research_egress`，使用 `.project-local/tmp/run_tauri_egress_r4.cmd` 与 `.project-local/build/tauri` 缓存）。它们是**桥接单测**（合成 loopback），不是真实 Tauri 窗口/宿主/真实 Core 联调。
- 新 P05 契约测试补充断言：`x-tauri-operations` ↔ `Operation` ↔ `core-command` enum ↔ `CoreOperation` ↔ route 路径 ↔ 白名单数组逐项一致；并确认桥接中“拒绝时零 TCP”的测试与非空 body 预检用例仍在（`legacy body without egress` 等）。

## 4. 真实 Core HTTP 验证（`crates/archeaxis-api/tests/public_research_egress.rs`，仅追加）

**新增 1 个测试**（+423/-0；旧 12 个测试与断言未改）：
`complete_p05_contract_capture_and_true_legacy_history_stay_readable`。使用既有的 owned 合成 worker（`public.calls` 计数；不接触真实公网/模型），经真实 `archeaxis_api::runtime::router` 走 HTTP：

1. 真实 grant create（201）→ search（200 complete，channels/hits/raw_source）→ read（200 == receipt）→ list（含 receipt）→ materialize（200 selection，`raw_reference` == channel raw_source，`knowledge_admission:not_executed`）→ cancel（200 `cancel_requested:false`, `execution_state/provider_stop_state:unknown`）→ revoke（200 `state:revoked`, `request_id` 回指, `consumed_at` 存在）。
2. 真实 Core 拒绝：revoked grant 新请求 → `403 public_query_egress_revoked`；旧 shape 新 id → `403 public_query_egress_required`；非法 purpose 签发 → `422 public_egress_purpose_invalid`；未知 grant revoke → `404 public_query_egress_unknown`；每条都断言 `knowledge_admission:not_executed` 且 worker 计数仍为 1。
3. **真旧历史行**：把已完成行的 `request_json` 改写成 `Request{purpose:None, egress_grant:None}` 的规范 JSON（无任何 egress 字段），回执保留既有 channels 形状。随后 read/list/materialize 均 `200`；**exact legacy replay**（无 purpose/grant 的旧 body）→ `200` 与 legacy read 完全相等、worker 计数仍 1；旧 shape 新 id → `403 required`。这说明旧历史不依赖 egress 授权、不重发查询。
4. **能力设置不可读**：将 `capability_settings` 改名后，新签发的 grant 发新 search → `503 public_query_result_unknown_retain_request`、`knowledge_admission:not_executed`、worker 零调用（仍 1）、run 保持 `pending`（不伪造终态）；同时旧 legacy read/list/materialize 仍 `200`（旧历史不依赖 capability settings）；恢复表；`knowledge` 表仍 0 行（材料引用不采用为知识）。
5. 当 `ARCHEAXIS_P05_CAPTURE=<dir>` 时写出 16 个真实响应体 → 组装为 `tests/contract/fixtures/public_research_p05_core_capture.json`；普通跑测试不写文件、只断言。

**旧 12 个测试仍覆盖（未改）**：缺 purpose/grant 零 worker；错 query/families/limit/site/purpose → binding mismatch、unknown grant；grant 签发 human/边界/destination/TTL/plan；过期；撤销 + 一次性消费 + 旧 read + 终态 cached replay；restore 后旧 epoch grant；运行中 revoke（取消 + 旧回执保留）；晚到结果在撤销/过期后不发布；不可读设置 503 + pending/unknown；错 workspace + grant 篡改 scope + revoke 形状；已消费 grant 撤销后 read/list/materialize/cached replay 仍可用。

**真实读数**：`13 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.26s`（`dsh-p05-core-r2`，cargo 子进程 exit 0；dev.py 状态 INVALIDATED，见 §5）。

## 5. 执行读数（`scripts/runtime/dev.py` + `cargo_test.bat`；均在 `.project-local/runs/be268a2d33/`）

| run-id | 目标 | 子进程 exit / 读数 | dev.py status / exit | source_consistent | 说明 |
| --- | --- | --- | --- | --- | --- |
| `dsh-p05-core-r1` | `cargo test … -p archeaxis-api --test public_research_egress` | 编译失败（未跑测试） | FAIL / 1 | — | `crates/archeaxis-api/src/runtime/model_providers.rs:93` E0373（`r4-model` 当时 in-progress 文件，borrow `body.purpose`）；与 P05 改动无关。`r4-model` 修成 `move` 后重跑。 |
| `dsh-p05-core-r2` | 同上 + `ARCHEAXIS_P05_CAPTURE` | **0 / 13 passed, 0 failed** | **INVALIDATED / 3** | **false**（patch `4d39b6f9…→07818842…`） | 窗口内我写入 HTTP 合同/批量矩阵等 + 其他 agent 写仓。子进程全绿与捕获产物有效；**不是 LOCAL_PASS**。 |
| `dsh-p05-tauri-r1` | `cmd /c .project-local\tmp\run_tauri_egress_r4.cmd` | **0 / 3 passed, 0 failed, 169 filtered out** | **INVALIDATED / 3** | **false**（patch `376e5de4…→e6b5eef0…`） | 窗口内其他 agent（`r4-model`/`r4-index`）写仓。非 LOCAL_PASS。 |
| `dsh-p05-contract-r1` | pytest 7 文件（P05 新 + R3 egress + public_research 旧 + bulk matrix + route inventory + verification map + number consistency） | **0 / 289 passed, 1 warning** | **INVALIDATED / 3** | **false**（patch `7cd8f443…→aa403c30…`） | 窗口内 `r4-model` 仍在写 `model_provider*` / fixtures。非 LOCAL_PASS（保留为历史读数）。 |
| **`dsh-p05-contract-r2`** | 同 r1（7 文件 pytest） | **0 / 289 passed, 1 warning in 13.68s** | **LOCAL_PASS / 0** | **true**（patch `50125df8…→50125df8…`） | 静默窗口复跑；与 r3/t2 同一 source patch。 |
| **`dsh-p05-core-r3`** | `cargo test --release --offline --locked -p archeaxis-api --test public_research_egress -- --nocapture` | **0 / 13 passed, 0 failed, 0 ignored; finished in 0.52s** | **LOCAL_PASS / 0** | **true**（patch `50125df8…→50125df8…`） | 真实 Core HTTP（合成 worker）；同样本 patch 与 t2 一致。 |
| **`dsh-p05-tauri-r2`** | `cmd /c .project-local\tmp\run_tauri_egress_r4.cmd` | **0 / 3 passed, 0 failed, 0 ignored, 169 filtered out; finished in 0.16s** | **LOCAL_PASS / 0** | **true**（patch `50125df8…→50125df8…`） | 桥接单测（合成 loopback，非真实窗口）。 |
| **`dsh-p05-contract-r3`** | 同 r1（7 文件 pytest） | **0 / 289 passed, 1 warning in 26.29s** | **LOCAL_PASS / 0** | **true**（patch `105429bb…→105429bb…`） | `r4-model` 最终 report 写入后的共同 patch 复跑。 |
| **`dsh-p05-core-r4`** | 同 r2（Core HTTP） | **0 / 13 passed, 0 failed, 0 ignored; finished in 0.30s** | **LOCAL_PASS / 0** | **true**（patch `105429bb…→105429bb…`） | 同上；13 个测试名同 r3。 |
| **`dsh-p05-tauri-r3`** | 同 r1（Tauri 桥接） | **0 / 3 passed, 0 failed, 0 ignored, 169 filtered out; finished in 0.15s** | **LOCAL_PASS / 0** | **true**（patch `105429bb…→105429bb…`） | 同上。 |
| 直跑（不经 dev.py，无 run 回执） | P05 单文件 pytest | 0 / **98 passed** | — | — | 捕获 fixture 组装后复跑；Node 校验器（含 16 条真实捕获）通过。 |
| 直跑（不经 dev.py） | 7 文件 pytest | 0 / **289 passed** | — | — | 与 `dsh-p05-contract-r1` 子进程一致。 |
| 生成器检查 | `generate_public_research_p05_contract.py --check` | **0** | — | — | 另验证 schema SHA 头与 `--check` 漂移探测。 |
| R3 生成器检查 | `generate_public_research_egress_contract.py --check` | **0** | — | — | R3 生成物未被破坏。 |
| `git diff --check` | — | **0** | — | — | 无空白错误。 |

原始日志与回执：`.project-local/runs/be268a2d33/<run-id>/logs/execution.log` 与 `artifacts/execution.json`；捕获目录 `.project-local/tmp/p05-capture/`（由 `dsh-p05-core-r2` 写出；fixture 为其中 16 个响应的确定性合并）。

**为什么早期 INVALIDATED、后来 LOCAL_PASS**：`dev.py` 对 `git diff HEAD` + 未跟踪未忽略文件做前后 patch 摘要；较早窗口内 `r4-model`（P19 model provider）与 `r4-index` 等仍在写仓，且我早期 run 期间自己在写 HTTP 合同/矩阵，故 r1/core-r2/tauri-r1 记为 `INVALIDATED`（其子进程读数仍真实）。`r4-model` 写仓静默后复跑的三条官方 run（`dsh-p05-contract-r2`、`dsh-p05-core-r3`、`dsh-p05-tauri-r2`）**全部 `LOCAL_PASS` 且前后 patch 同为 `50125df8…`**，可互相绑定为同一源码状态。**注意**：若 `r4-model` 之后继续改动，最终提交前请按 §9 再复跑一次；本报告的三条 LOCAL_PASS 绑定的是 `50125df8…` 这一时点的 dirty worktree（未 commit）。R4 的 `task-19`（`r4-model`）同时与 `tests/contract/test_bulk_schema_matrix.py`、HTTP 合同、core 文件有交集；我仅做最小 hunk（P05 行与 public research 段落），未覆盖对方内容。

**LOCAL_PASS 之后只改过本报告**：三条 LOCAL_PASS 的 patch `50125df8…` 已包含本任务全部 schema / 生成器 / 生成 TS / 测试 / capture fixture / Rust 追加测试 / HTTP 合同 P05 段 / bulk 矩阵 P05 行以及 `r4-model` 当时的全部改动；测试完成后工作树只有本私有 intake 报告（不属于运行代码）有过文字收尾，因此**代码、schema、测试、公开合同在复跑后未再改动**，当前 worktree 的完整 patch 只因本报告文本而与 `50125df8…` 不同。若需要严格把“最终一切文件”绑定到单个 patch，请在收口时再跑一次 §9（约 1 分钟；报告已定稿，不再变化）。

**最新一次共同 patch 收据（优先引用这组）**：`r4-model` 宣布 `writes done + my runs done` 后，我在其最终 report 已落盘的静默窗口重跑：`dsh-p05-contract-r3`（289 passed）、`dsh-p05-core-r4`（13 passed）、`dsh-p05-tauri-r3`（3 passed），三者均 `LOCAL_PASS`、`source_consistent=true`、前后 patch 同为 `105429bb0d1c43a0c3048e69b9b6117c1bf6c8e179aab51fceca8cac40b1baf1`。它比 `r4-model` 报告的 `1ff3b083…` 多出的唯一内容是其最终 `R4-MODEL-P19.md`（00:34:30 写入）；之后我只改了本报告文字（schema/测试/代码/公开合同未再改）。两份报告之后若再互相引用更新，只影响文档 patch，不影响上述测试读数。

## 6. 改动文件（我的 P05 写范围）

新增：
- `packages/contracts/v1/public-research-p05.schema.json`（43,663 B）
- `scripts/contracts/generate_public_research_p05_contract.py`（11,243 B）
- `packages/contracts/generated/public-research-p05.ts`（44,859 B）
- `tests/contract/test_public_research_p05_contract.py`（65,952 B，98 例）
- `tests/contract/fixtures/public_research_p05_core_capture.json`（15,238 B；**任务卡写范围未单列**，为“真实/捕获响应校验”所必需，位于既有 `tests/contract/fixtures/`；由真实 Rust 测试写出）
- `workspace/intake/20261225-dsh-backend/R4-P05-EGRESS-CONTRACT.md`（本文件）

修改（仅追加/最小 hunk）：
- `crates/archeaxis-api/tests/public_research_egress.rs`：+423/-0（仅末尾追加 1 test；旧 12 tests 与断言未动）
- `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`：public research 段追加 P05 一段（+63 行；同文件另有 `r4-model` 对 model provider 段的并发改动，不在我的 hunk；§3/§6 计数 190 未改、无新路由）
- `tests/contract/test_bulk_schema_matrix.py`：status dict 加 `public-research-p05.schema.json` 一行（+2/-1：新增 1 行 + 为保持 dict 结尾逗号调整的既有行）
- 未改：`public-research-egress.schema.json` / `public-research-egress.ts` / R3 生成器 / R3 契约测试 / `src-tauri/src/core_bridge.rs` / `core-command.schema.json` / `frontend/src/api/generated/core-contract.ts` / `openapi-outline.yaml` / 任何 UI 组件 / `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md` / `config/model-providers*` / model provider 源文件 / Core 实现。

> 注意：工作树当前显示 `src-tauri/src/core_bridge.rs`、`packages/contracts/v1/core-command.schema.json`、`frontend/src/api/generated/core-contract.ts`、`docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` 等被修改，是 `r4-model` 的 P19 改动；我的 P05 改动未触碰这些文件（除 HTTP 合同 public research 段）。`git diff` 需按 hunk 区分。

## 7. 逐项结论

| 项 | 结论 | 证据 |
| --- | --- | --- |
| 1) 从真实实现/测试/前端 shape 整理完整 P05 合同 | **PASS** | §1；`P05` schema 32 defs；字段/边界/错误码同源码核对（测试从 Rust 源码/`core_bridge.rs` 解析） |
| 2) 生成完整 schema + 生成器 + TS + 契约测试（不破坏 R3 91 例） | **PASS（LOCAL_PASS）** | 98 P05 例 + R3 egress 91 例 + 其余共 289 passed；`--check` exit 0；R3 文件零 diff；`dsh-p05-contract-r2` |
| 3) 有限 Tauri 命令齐备且严格；search 不能绕过；旧 4 命令不变 | **PASS（LOCAL_PASS）**；无 P05 Tauri 代码改动 | 7 命令四源一致；白名单 == schema；既有桥接 3 单测 3 passed；P05 对齐测试通过（`dsh-p05-tauri-r2`） |
| 4) 真实 Core + 旧历史验证（无 grant/错 scope/plan/过期/撤销/运行中撤销/旧 read/list/materialize/cached replay/旧历史/设置 503） | **PASS（LOCAL_PASS）** | 旧 12 + 新 1 = 13 passed；新测试含真 pre-R6 旧行 read/list/materialize/legacy replay + 设置不可读 503 + 旧历史仍 200；捕获 16 响应；`dsh-p05-core-r3` |
| 5) DOT 联动交付 + HTTP 合同 public research 段 | **PASS** | 本文件 §1；HTTP 合同 P05 段；公开段无私有链接/本机路径（测试断言）；明确未声明 UI 已完成 |
| 6) 不动 UI/Core 语义/路由计数；不 commit/push/stash/reset | **PASS** | 路由 `test_contract_route_inventory`/number consistency 通过；§3/§6 仍 190；`git status` 无 UI 改动（除 `r4-model` 的生成 union 改动）；无 commit/push |
| 7) 先红后绿 | **部分**（如实）：P05 契约在实现前未单独维持一段“旧态红”快照；已有红例包括 `dsh-p05-core-r1` 编译红（环境/并发，不是产品红）与开发中 `test_real_core_captured...` 捕获缺失红、HTTP 合同未更新红；未做“旧 Tauri 桥放行 P05 缺 grant”的独立红跑（R3 已有预检、本轮未改它） | §5；R3 报告已有旧桥红证据（`KeyError` + 零连接测试）；本轮新捕获测试在 fixture 组装前确实红过（`missing captured Core fixture`），组装后 98 passed |
| 8) LOCAL_PASS 官方复跑 | **PASS**（`dsh-p05-contract-r2`、`dsh-p05-core-r3`、`dsh-p05-tauri-r2`，同一 patch `50125df8…`） | 较早 r1/core-r2/tauri-r1 为 INVALIDATED，已保留如实记录；静默窗口复跑转 LOCAL_PASS。若之后再有写入，提交前按 §9 复跑 |

## 8. 未验项与已知限制（如实）

1. **早期 run 为 INVALIDATED，静默窗口复跑已 LOCAL_PASS**：见 §5。三条 LOCAL_PASS 绑定同一 dirty worktree patch `50125df8…`（未 commit）；若 `r4-model`/其他 agent 之后继续写仓，请 lead 在最终收口时再复跑 §9。较早 `r1/core-r2/tauri-r1` 仍如实保留为 INVALIDATED，不当作通过。
2. **真实 Tauri 窗口/宿主未验**：只跑 `--bin ArcheAxis` 桥接单测；loopback 是测试内合成 fixture，不证明 WebView 注册/打包产物。
3. **无真实公网/模型**：Core 测试用合成 owned worker；真实 provider 网络/Pubmed/DBpedia 等未调用；不声称真实外网检索成功。
4. **DOT UI 未联动**：当前 `frontend/src/presentation/publicResearch.ts:36` 仍发送旧 body，无 `purpose`/`egress_grant`，也无任何 `public_research_egress_*` 调用；经当前桥接必然 `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`（fail-closed）。本轮未改 UI，P05 UI 联动/组件测试/实机验收均待 DOT；§1.7 列了待办。
5. **OpenAPI outline 未改**（不在本轮写范围）：只有 R206/R275/R276 三个 public research path（R3 状态）；`x-contract-schema` 仍指 `./public-research-egress.schema.json`（既有 R3 测试要求）；read/list/cancel/materialize 仅在 HTTP 合同表。P05 完整合同在 P05 schema 与 HTTP 合同 P05 段。另：OpenAPI 旧 search `request_id` 正则 `^[A-Za-z0-9_.-]{1,128}$` 允许点号，比 Core `finite_id`/Tauri/P05 schema 更宽（既有差异，本轮未改 openapi；P05 schema/测试按 Core 实现，不含点号）。
6. **既有 handler 状态码细节（未改、未修）**：`create_egress_grant` 对 domain 返回的 `public_egress_grant_unavailable` / `public_egress_grant_write_failed` 因 `starts_with("public_egress_")` 在 handler 归入 422；store 提交失败才是 503 `public_egress_grant_unavailable`；`workspace_read_unavailable` 在 grant handler 落入 503，在 read/list/materialize 落入 409。P05 schema 只枚举 code，P05Refusal 描述记录实际映射；不声称 503 覆盖所有 storage 失败路径（R3 报告 §6.6 已注明）。
7. **extractor 错误不是 refusal 信封**：search/read/list/cancel/materialize 的畸形 JSON、缺字段、类型错、未知键由 Axum 直接 400/422 纯文本；只有 grant create/revoke 与搜索 handler 的业务拒绝是 `{reason_code, knowledge_admission}`。DOT 需分支处理（§1.4）；Tauri 预检已覆盖 grant/revoke/search 的常见畸形。
8. **schema 与 Core 的字节/字符边界差**：`purpose` schema `maxLength:128`（Unicode code points）而 Core 按 UTF-8 字节 ≤128；`hit_id` schema `maxLength:256` 字符 vs Core `len()>256` 字节；多字节超限由 Core 运行时拒绝（Tauri 对 purpose 也按字节校验），与 R3 同样处理并写入描述。
9. **旧命令 Tauri 侧非严格白名单**：read/list/cancel/materialize 保持 `body()` 直通（任务要求不变），外层额外键不会在桥接被拒；body 内未知字段由 Core extractor 422。DOT 应按 P05 schema 精确发送；若未来需要桥接级白名单，是另一项 additive 收紧。
10. **list 仅最新 16 条，非分页**：旧历史超出 16 条不在 list 中；无全量历史路由（既有语义未改）。若 DOT 需要完整历史，需另立任务（本轮未新增路由）。
11. **无 `public_research_egress_list/get` 只读命令**：grant 状态只能从 create/revoke 响应或 search 拒绝码得知；UI 无法单独查询 grant 状态（既有 R3 范围，本轮未扩）。
12. **先红后绿不完整**：未在旧 schema/旧桥接上对每个 P05 新断言逐一先按红（R3 已对 egress 预检做过旧桥红与零连接证明）；新增捕获测试在 fixture 前实红、组装后绿；生成器 drift 探测在临时副本上实红后绿。
13. **`tests/contract/test_bulk_schema_matrix.py` 与 HTTP 合同有并发改动**：`r4-model` 也在写同文件（model-provider 行/段）。我加了 P05 行与 public research 段并已与其消息确认；最终合并/复跑需确保两方改动都在（当前 diff 可见两方内容）。
14. **`tests/contract/fixtures/public_research_p05_core_capture.json` 不在原任务卡写范围**：为满足“真实/捕获响应校验”新增；由 Rust 测试以 `ARCHEAXIS_P05_CAPTURE` 生成（默认不写），内容全是真实 Core 响应，无本机路径/私有链接；若 lead 不希望保留 fixture，可删除该文件并把 `test_real_core_captured_p05_responses_validate_against_schema_and_ts` 降级为仅结构校验（不推荐，会失去真实响应证据）。
15. **前端 `tsc --noEmit`**：仓库既有缺少 `@radix-ui/react-select` 等问题（R3 报告 §6.8）；生成 P05 TS 由 Node 运行时实际加载并执行校验器通过（Node 22 TS type stripping），未跑整前端类型检查；本轮不改 UI。

## 9. 可复跑命令

```powershell
$env:ARCHEAXIS_PYTHON='D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe'

# 1) 合同/维护门禁（12 s 级；期望 289 passed）
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id dsh-p05-contract-r2 --task "R4 P05 contract and maintenance gates" -- $env:ARCHEAXIS_PYTHON -B -m pytest -p no:cacheprovider --basetemp .project-local/tmp/pytest-p05g tests/contract/test_public_research_p05_contract.py tests/contract/test_public_research_egress_contract.py tests/contract/test_public_research_contract.py tests/contract/test_bulk_schema_matrix.py tests/maintenance/test_contract_route_inventory.py tests/maintenance/test_contract_verification_map.py tests/maintenance/test_contract_number_consistency.py -q

# 2) 真实 Core HTTP（13 passed；如需重写捕获 fixture，先设 ARCHEAXIS_P05_CAPTURE 指到 .project-local/tmp/p05-capture）
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id dsh-p05-core-r3 --task "R4 P05 real Core HTTP and legacy history" -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test public_research_egress -- --nocapture

# 3) 有限 Tauri 桥接单测（3 passed）
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id dsh-p05-tauri-r2 --task "R4 P05 finite Tauri bridge alignment" -- cmd /c .project-local\tmp\run_tauri_egress_r4.cmd

# 4) 生成器/漂移（只读）
& $env:ARCHEAXIS_PYTHON -B scripts/contracts/generate_public_research_p05_contract.py --check
& $env:ARCHEAXIS_PYTHON -B scripts/contracts/generate_public_research_egress_contract.py --check
```

捕获 fixture 重建（可选，写 `.project-local/tmp/p05-capture/*.json` 后按固定 key 顺序合并为 `tests/contract/fixtures/public_research_p05_core_capture.json`）：

```powershell
$env:ARCHEAXIS_P05_CAPTURE = (Join-Path (Get-Location) '.project-local\tmp\p05-capture')
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id dsh-p05-core-capture --task "R4 P05 capture" -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test public_research_egress -- --nocapture
```

说明：`dev.py` 在运行前后对 `git diff HEAD` + 未跟踪未忽略文件做 patch 摘要；多 agent 并发写仓时 window 内任何写入都会 `source_consistent=false` → `INVALIDATED`（exit 3），即使子进程 exit 0。本轮三次官方 run 已如实列为 INVALIDATED；请 lead 在静默窗口复跑。

## 10. 回滚

- 删除新增的 6 个 P05 文件（schema、generator、generated TS、契约测试、capture fixture、本报告；本报告可保留作证据）。
- 还原 3 个 tracked 文件：`crates/archeaxis-api/tests/public_research_egress.rs`（仅删末尾新测试）、`docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`（仅删 P05 段；保留 `r4-model` 的 model 段改动）、`tests/contract/test_bulk_schema_matrix.py`（仅删 P05 行）。
- 无数据库/迁移/生成数据库变化；`.project-local/runs/`、`.project-local/tmp/` 为 ignored 运行产物，无需清理；未 commit/push。
