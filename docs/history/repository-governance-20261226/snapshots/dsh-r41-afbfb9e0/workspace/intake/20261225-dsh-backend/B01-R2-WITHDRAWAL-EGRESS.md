# B01 R2 执行中撤权、提交围栏、事务竞态与每次外发守门

- 任务：shared `task-8`（接续 `task-2` 的 B01 审计残余 R2–R8）
- 负责人：`capability-gate`
- 日期：2026-12-25
- 分支/基线：`work/aaos-dsh-backend-20261225`（合并 SUP-045 后的 `398a1eeb` 工作树）
- 原始日志：仅 `.project-local/runs/` 下（本文件只写脱敏读数；不粘本机绝对路径/原始日志）
- 性质：实现 + 真实 SQLite/HTTP 测试；不含真实公网/真实模型调用

## 1. 改动文件

- `crates/archeaxis-application/src/jobs.rs`：新增 `JobError::CapabilitySettingsUnavailable`。
- `crates/archeaxis-application/src/attempts.rs`：
  - `claim_split`：先读 capability/settings，再校验 job state；settings 读错误返回新变体；disabled/失败仍零 attempt。
  - `finish_inner`：最终 `IMMEDIATE` 事务内复查 `capability_settings::is_enabled(&tx, &req.capability)`；disabled 或读失败都在写 `jobs::complete_tx`/`job_outputs`/artifacts/transform 之前拒绝。
- `crates/archeaxis-application/src/executor.rs`：
  - 新增 `StartError`（`CapabilityDisabled` / `CapabilitySettingsUnavailable` / `Other`）与 `StartedJob{task, capability}`；新增 `start_splitting_admitted`，`start`/`start_splitting` 保持可用。
  - executor 将 finish 的 `CapabilityDisabled` 落为 `cancelled` 终态、`CapabilitySettingsUnavailable` 落为 `failed` 终态，原因文本可读（`attempts::terminate` 的 `error` 字段）。
- `crates/archeaxis-api/src/runtime/mod.rs`：
  - `Active` 增加 `capability`；`start()` 以 claim 事务作为 capability 唯一权威（移除会与 claim 不一致的预检 settings 读）；`CapabilityDisabled` 走旧 `AAK-CAP-001` refusal 构造，`CapabilitySettingsUnavailable` 返回 `503 AAK-CAP-002`，其他 claim 失败仍为 `409 AAK-CON-003`。
  - `set_capability_enabled` 对所有能力持有短 `admission` 边界；写入 disabled 成功后调用 `withdraw_active_jobs`：取消匹配 `Active.capability` 的 job token，并有界等待（≤5s）其终态/移除。
- `crates/archeaxis-api/src/lib.rs`：`job_error_response` 处理新 JobError；legacy manual-receipt 路由对 `succeeded` receipt 增加同一 capability 门（disabled 409 / unreadable 503）。
- `crates/archeaxis-domain/src/public_research.rs`：新增 per-query egress grant（`issue_egress_grant` / `revoke_egress_grant` / admission & publication 复核），`Request` 增加可选 `purpose`/`egress_grant`（旧 request_json 仍可反序列化/读回）。
- `crates/archeaxis-api/src/runtime/public_research.rs`：新增 human-only
  `POST /api/v1/research/public/egress-grants`、`POST /api/v1/research/public/egress-grants/revoke`；
  search 按 `public_query_egress_*` 映射 403/503；revoke 对被消费且在跑的请求发出取消信号；发布期 egress 拒绝落为 failed receipt（unreadable 保留 pending/503）。
- `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`：只改 public research 段——新增 R275/R276 两行与 per-query egress 说明；未改既有行/§3 heading/§6 计数。
- `packages/contracts/v1/openapi-outline.yaml`：只新增 public research 三路径（`egress-grants`、`egress-grants/revoke`、`search` 新字段）；未动 benchmark/experiments 段。
- `scripts/probes/aaos_public_research_runtime_loop.py`：真实 probe 先签发 grant 再 search，传递 `purpose`/`egress_grant`。
- 更新既有测试（不降断言）：`crates/archeaxis-api/tests/{public_research_api.rs,research_state_api.rs,capability_fail_closed.rs}`、`crates/archeaxis-domain/tests/public_research_runs.rs`（fixture 增加真实 grant；新增旧回执可读/旧形状新查询需 grant 用例）。
- 新增测试：`crates/archeaxis-application/tests/{capability_commit_fence.rs,capability_claim_errors.rs}`、`crates/archeaxis-api/tests/{capability_withdrawal_jobs.rs,public_research_egress.rs}`。

## 2. 行为合同

### 2.1 正在执行的 Job 撤回

- disable 流程：`PUT /api/v1/capabilities/{cap}/enabled {"enabled":false}`（human）。
  1. 取得 `runtime.admission`（与 `start()` 的 claim→Active 注册、machine/public 租约注册共用边界）。
  2. machine.answer/research.public 维持既有取消活跃 `machine_active` lease 行为（写前取消、失败也不复活）。
  3. 写 capability 记录；仅当写入成功（200）才撤回 job；写入失败（503）不误杀在跑 job（finish 围栏仍防成功）。
  4. 扫描 `runtime.active` 中 `capability` 匹配项，调用 cancel token；有界等待其离开 registry（终态写入后才移除）。
- 慢 worker 收到取消后：executor `frame()`/worker 读循环检测取消 → 杀/收 owned child → `attempts::terminate(..., "cancelled", "owner cancelled worker")`；`jobs.state=cancelled`，`job_attempts.state=cancelled`，无 `job_outputs`、无 transform、无 staging。
- 已成功历史（`jobs`/`job_outputs`/旧 receipt）只读保留；`enabled` 重新打开不复活已取消 request（同 request_id 重放返回 202 replayed=true + state=cancelled，不再调用 worker）。
- 只取消匹配 capability 的 job；禁用其它能力不影响在跑 job。

### 2.2 提交围栏

- `finish_inner`（`attempts::finish` 与 `attempts::finish_with_artifacts`/media.video 共用）在最终 `IMMEDIATE` 事务内、在写 `jobs::complete_tx` / `job_outputs` / `media_artifacts::adopt_tx` / transform 之前：
  - `is_enabled == true` → 正常提交；
  - `is_enabled == false` → `JobError::CapabilityDisabled`；executor `terminate("cancelled", "capability ... is disabled ...")`，零输出；
  - 读取失败 → `JobError::CapabilitySettingsUnavailable`；executor `terminate("failed", "capability ... settings are unavailable ...")`，零输出。
- 幂等重放：`state == "succeeded"` 且 digest 相同的 finish 仍返回 `Ok(())`（不新增写入；是历史成功，不是新提交）。
- 并发：disable 的事务写与 finish 的 `IMMEDIATE` 事务由 SQLite 单 writer 串行。finish 先提交则成功发生在 disable 之前（之后 disable 不改写历史）；disable 先提交则 finish 读 disabled 拒绝。测试用两个独立连接并发 12 轮验证互斥（从不同时出现“finish Ok + 无输出”或“finish Err + succeeded”）。
- 测试内也验证 `media.video` 失败时不会 adopt 帧到 CAS、不写带 adoption 的 loss receipt。

### 2.3 事务竞态 / 准入错误映射

- `start()` 不再做独立的 settings 预检；claim 事务是唯一 capability 决策点，因此“预检通过后 settings 变不可读”的旧窗口消失。
- `claim_split` 在写任何行前：读 settings（失败 → `CapabilitySettingsUnavailable`；0 → `CapabilityDisabled`），再校验 job state。因此 disabled 的 queued/failed/cancelled 任务得到完整 `AAK-CAP-001` `archeaxis.job-admission-refusal/v1`；durable running/settled 且 occupied 时得到 `{"code":"AAK-CAP-001","message":"capability disabled; admission not proven"}`（保旧行为）；unreadable 一律 `503 AAK-CAP-002`（`archeaxis.capability-refusal/v1`, `capability_state:"UNKNOWN"`, `retryable:true`）；非 capability 的 state 冲突仍是 `409 AAK-CON-003`。
- 零 attempt/staging：两种 503 都发生在 INSERT attempt / staging 之前（真实 HTTP 测试断言 `job_attempts=0`、`staging` 空、job 仍 `queued`）。
- `JobError::CapabilityDisabled` 在 claim 路径仍保留；旧 `JobError::Sql` 的普通存储错误不再被误读成“settings unavailable”（只有 capability 读取被单独映射）。

### 2.4 每次外发守门（public research）

- 新路由（human only）：
  - `POST /api/v1/research/public/egress-grants`：body `{workspace_id, restore_epoch, query, families, limit, purpose, destination, ttl_seconds, community_site?}` → `201` grant 记录（`archeaxis.public-research-egress-grant/v1`，`grant_id: eg_<32hex>`, `binding_sha256`, `issued_at`, `expires_at` Unix 秒, `state:"granted"`, `request_id:null`）。`destination` 仅接受 `"public_research"`；TTL 1..=3600；purpose 1..=128 非空去空格无控制字符；plan 校验复用 `Request::validate`；不匹配 workspace/restore current → 409；校验失败 422；store 失败 503。
  - `POST /api/v1/research/public/egress-grants/revoke`：body `{grant_id}` → `200` 记录（`state:"revoked"`, `revoked_at`）；已 revoked 幂等；不存在/格式错 404。若 grant 已被消费且绑定 request 仍在同一 epoch 活跃，向 `public_research_<request_id>` lease 发取消；发布事务仍会再次拒绝迟到结果。
- `POST /api/v1/research/public/search` 新请求必须带 `purpose` + `egress_grant`（旧 body 单独 → 403 `public_query_egress_required`，不写 run、不启 worker）。
- 绑定字段：`workspace_id`, `restore_epoch`, `query`, 有序 `families`, `limit`, 有效 `community_site`（缺省 `academia`）, `purpose`, `destination`；以 `binding_sha256` 记录。
- admission（`begin` 事务）：grant 必须存在、binding 匹配、`state:"granted"`、`now < expires_at`、scope 当前；随后以 compare-and-swap 写 `state:"consumed"`+`request_id` 并原子插入 pending run。错误映射：缺失/未知/错 scope/错 destination/错 binding/revoked/consumed/expired/purpose invalid → `403 {reason_code, knowledge_admission}`；grant 记录不可读 → 503。
- publication（`publish` 事务内、导入 raw source/写 receipt 之前）再验：`state=="consumed"`、`request_id` 匹配、binding 仍匹配、未 revoked、未过期；否则 `Err(public_query_egress_*)`，handler 落 durable `state:"failed"`, `channels:null`, `reason_code`（`public_query_egress_revoked`/`_expired` 等），零 sources；`public_query_egress_unavailable` 保留 pending 并 503。
- 旧回执兼容：`read`/`list`/`cancel`/`materialize` 的请求体与回执形状不变、不要求 grant；旧 `request_json` 无 `purpose`/`egress_grant` 仍反序列化并可经 read/list 读出。新增 domain test 直接插入 legacy 行并验证 read/list。
- 已结束 request_id 的 `search` 重放：在查 grant 之前命中既有 run；同 request_json 且 terminal 时返回 cached receipt（`200`），不启动 worker、不发网络，因此不需要新 grant；同 request_id 不同 request_json 仍 409。**这是“仅无新外发”的例外，合约 R275/搜索段与 OpenAPI 已写明。**
- 撤销与过期：endpoint revoke 在跑请求会收到取消（receipt `cancelled`，零发布）；若无 runtime 取消路径（例如存储中已被置 revoked），迟到结果由 publish 事务拒绝为 failed；两者都有真实测试。

## 3. 其它外发/模型路径审计（本轮核查结论）

| 路径 | 现有守门 | 本轮结论/限制 |
| --- | --- | --- |
| public research（公网 HTTP） | human actor + capability + **per-query egress grant** + spawn 前/发布前 capability 复查 + revoke 取消 lease | 本轮补齐；真实公网未调用 |
| material cloud（`openai-buffered`，仅 Material 用途） | human actor；plan preview+confirmation；`cloud_upload_confirmed` + `cloud_unknown_cost_confirmed` 每请求显式同意；purpose 绑定 `model_configuration`；`machine.answer` capability + `assert_machine_enabled`；发布事务 `is_enabled` 复查 | 已有每请求同意/绑定，**没有单独的 grant-id/revoke endpoint**；计费/配额仍 `NOT_IMPLEMENTED`（`cost_status=UNKNOWN_EXPLICITLY_ACCEPTED`）；不建议本轮另造第二套授权 |
| image.caption / 其它 job 模型 worker | `image.caption` capability 的 claim 事务、本轮新增的 disable 取消 + finish 围栏；默认本地回环模型端点（`127.0.0.1:1234`），终点为 operator launch policy | 无 per-query 外发 grant：终点不是调用方输入，而是运维 launch 配置；若 operator 用 `ARCHEAXIS_CAPTION_ENDPOINT` 指到非回环，仍没有每请求外发同意（具体残余） |
| machine answer/retest/conversation（本地模型） | `context_grant`/`asset_context_grant`/plan confirmation；purpose 绑定 `model_configuration`（非 Material 配置只允许回环）；`machine_lease` + executor `assert_machine_enabled`；撤权取消 lease | operator endpoints（`ARCHEAXIS_MACHINE_ENDPOINT` 等）属于 launch 配置，未加 per-query grant；非本任务默认外发路径 |
| course/OpenMAIC local model | human actor、当前 `local_profile`/model_config 绑定、review pin、capability admit/commit generation | 本地回环；无 per-query 外发 grant（非公网） |
| MCP scripts | 仅本地 Core HTTP；`record_task` 为非执行 measurement；无外网/模型调用 | 非外发执行路径（B09 正在扩展工具面，另属 task-14） |

结论：本轮**真正缺失且可修**的是 public research；已补。其它外发路径要么已有每请求显式同意/绑定（material cloud），要么是 operator 配置的本地模型 lane；它们的共有限制（operator 覆盖到非回环时无 per-query grant、云计费未实现）如实列出，未用文档冒充实现。

## 4. 测试读数（release，经 `scripts/runtime/dev.py` + `cargo_test.bat`，ARCHEAXIS_PYTHON=外部 ci venv）

日志目录：`.project-local/runs/dsh-r2-logs/`；dev.py 因并发队友改动工作树报 `EXIT=3` 时为 `INVALIDATED`，cargo 测试行才是结果。**红例先跑**（实现前真实失败）：

| 阶段 | 测试目标 | 读数 | 日志 |
| --- | --- | --- | --- |
| RED | `capability_commit_fence` | 2 passed / **3 failed**（disabled、settings unreadable、media.video fence 均因旧代码接受提交） | `red-02-finish-fence.log` |
| RED | `capability_withdrawal_jobs` | **0 passed / 3 failed**（disable 后 job 仍 running；settings unreadable 返回 `AAK-WORKER-001` 而非 `AAK-CAP-002`；pdf 未注册导致 fixture 404） | `red-05-api-withdrawal-egress.log` |
| RED | `public_research_egress` | **0 passed / 9 failed**（新端点 404；旧 body 仍得 200） | `red-06-egress.log` |
| GREEN | `capability_claim_errors` | 1 passed / 0 failed | `green-02-app-fence.log` |
| GREEN | `capability_commit_fence` | 5 passed / 0 failed | `green-02-app-fence.log` |
| GREEN | `capability_withdrawal_jobs` | 3 passed / 0 failed | `green-04-api-new.log` |
| GREEN | `public_research_egress` | 9 passed / 0 failed | `green-05-egress.log` |
| GREEN | `cargo check -p archeaxis-api --release --offline --locked` | `Finished release profile [optimized] target(s)`（dev.py EXIT=3 INVALIDATED） | `check-01-api.log` |

既有测试回归（实现后，全部通过）：

| 目标 | 读数 | 日志 |
| --- | --- | --- |
| domain `public_research_runs` | 15 passed / 0 failed（含新增 legacy receipt 可读用例） | `reg-03-domain-public-research.log` |
| application `attempts` / `executor` / `job_atomicity` / `media_artifact_custody` / `public_research_health` / `route_capabilities` | 5 / 9 / 16 / 4 / 4 / 9 passed，0 failed | `reg-04-app.log` |
| api `capability_fail_closed` / `contract_capability_registry` / `contract_conflict_rules` / `contract_job_outputs` / `contract_machine_answer` / `job_journal_api` / `public_research_api` / `research_state_api` / `runtime_jobs` | 9 / 17 / 2 / 4 / 22 / 1 / 6 / 2 / 12 passed，0 failed | `reg-05-api.log` |
| api `contract_course_unavailable` / `contract_general_course` / `contract_machine_retest` / `contract_semantic_search` / `openmaic_capabilities` | 1 / 8 / 9 / 5 / 2 passed + 1 ignored，0 failed | `reg-06-api-extra.log` |
| pytest `test_public_research_contract` / `test_contract_examples` / `test_contract_route_inventory` / `test_backend_launcher_routes` | **47 passed**, 0 failed | `reg-07-contract-pytest.log` |
| 格式 | 新增/改动的关键测试文件与 `runtime/public_research.rs` 等 `rustfmt --edition 2024 --check` 通过；`capabilities.rs`、`attempts.rs`、`jobs.rs` 等 clean | — |

说明：`reg-05`/`reg-06`/`reg-07` 的 cargo/pytest 进程最终 `EXIT=0`；前面的 `green-*` 因并发改动为 `EXIT=3` INVALIDATED（测试行全过）。`contract_machine_retest` 的旧 fixture 已由 task-7 修复，本轮 9/9 通过。最终集成后由 lead 在合并树重跑。

## 5. 旧调用方需同步的精确字段/错误码

1. **前端 `frontend/src/presentation/publicResearch.ts`（本轮未改，禁止改）**
   - `search()` 现在必须：先 `POST /api/v1/research/public/egress-grants` 发送
     `{workspace_id, restore_epoch, query, families, limit, community_site?, purpose, destination:"public_research", ttl_seconds}`（建议 120–300），拿 `grant_id`；
     再 `POST /api/v1/research/public/search` 发送原 body **加** `"purpose": <同一字符串>` 与 `"egress_grant": <grant_id>`。
   - 未同步时新搜索会得到 `403 {reason_code:"public_query_egress_required", knowledge_admission:"not_executed"}`（fail-closed，旧 receipt 的 read/list/materialize 仍可用）。
   - 需要的 Tauri 命令（本轮按 lead 要求**未改** `src-tauri/src/core_bridge.rs`）：`PublicResearchEgressGrant`（POST `/api/v1/research/public/egress-grants`，需将响应 `grant_id` 回给前端）与 `PublicResearchEgressRevoke`（POST `.../egress-grants/revoke`）；`PublicResearchSearch` body 透传新字段。`Operation` 枚举/`route`/`operation_index`/测试计数与 `frontend/src/api/generated/core-contract.ts` 的 `PublicResearchRequest` 类型需相应更新（生成物由 lead/owner 统一处理）。
2. **`scripts/probes/aaos_public_research_runtime_loop.py`**：本轮已同步（先签发 grant，`ttl_seconds=300`，再带 `purpose`+`egress_grant` 搜索）。
3. **任何其它直接 POST `/api/v1/research/public/search` 的脚本/调用方**：本仓库扫描只发现上述前端/Tauri/probe 与测试；均需补 `purpose`+`egress_grant`（旧 request_id 的完成回执重放除外）。
4. **错误码新增**：`AAK-CAP-002`（capability settings 不可读 503，job/egress 共用 schema `archeaxis.capability-refusal/v1`；job claim 也用它）；`public_query_egress_*` reason codes 及 403/503 语义；job claim 的 `AAK-CAP-001` 既有行为保留。
5. **文档**：`docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` 已加 R275/R276 与 egress 段落；`packages/contracts/v1/openapi-outline.yaml` 已加 public research 三路径。`frontend` 的 generated contract TS 未由本轮更新（需 generator/owner）。

## 6. 仍然存在的真实限制

- **disable 等待上界**：`withdraw_active_jobs` 最多等 5 秒。若 owned worker 清理异常缓慢，PUT 仍返回 200（记录已持久 disabled），终态在清理任务完成后落盘；finish 围栏保证在这种情况也不会成功提交。`Active.faulted` 的 entry 不阻塞等待（其终态写入已失败，需要重启恢复或人工读回）。
- **仅 active job 被取消**：能取消的是 `runtime.active` 中登记、带 capability 的 job。只有 durable `job_attempts running` 而没有 Active 的孤儿/故障项（例如上一轮 terminal write 失败留下的 faulted）不在 disable 扫描范围；其成功提交仍被 finish 围栏阻止，但不会在 disable 时立刻变成终态。没有执行进程的“durable running”测试夹具不会被改写。
- **公共研究 grant 不是高熵 bearer token**：`eg_` + 128-bit random id 作为本地 workspace_meta 记录标识；所有签发/撤销/搜索仍要 launch token + human actor，且 grant 只绑定本地 worker 固定公网通道，不授权任意 URL/host。它不是账户/跨设备授权。
- **cached replay**：已终态 request_id 的同 body 重放不需要新 grant，因为它不产生新网络 I/O；这是有意的历史读取语义，已写入合同。新的 request_id 一律需要新 grant。
- **其它外发路径**：material cloud 有每请求双同意+绑定但无 grant-id/revoke；captcha/caption 等本地模型 lane 的 operator endpoint override 和非 material 模型 lane 仍没有 per-query egress grant；云计费/配额、真实公网/真实模型调用仍 `NOT_IMPLEMENTED`/`NOT_EXECUTED`。
- **UI/Tauri 未同步**：frontend/src 与 src-tauri 按分工未改，当前正式 UI 的新 public research 搜索会被 fail-closed 拒绝；需按 §5 的字段与命令补接。
- **真实网络/真实模型/Node/Tauri 构建**：本轮未执行（测试全部为合成 owned worker + SQLite/HTTP）；synthetic worker 只证明本地协议与围栏，不证明公网结果质量或真实模型行为。
- **MCP/probes 其它部分**：未运行 MCP SDK 实客户端；本轮只同步了 public research runtime loop probe 的调用形状，未运行（需要真实 Core 与公网）。
