# B01 能力设置读取失败 fail-closed：执行路径权限审计

- 任务：shared `task-2`（B01 能力设置读取失败改为 fail-closed 并审计执行路径）
- 负责人：`capability-gate`
- 基线：`work/aaos-dsh-backend-20261225` @ `77bb2f9f`（主检出 `D:\All projects\ArcheAxis-Knowledge-OS`）
- 日期：2026-12-25
- 改动文件：
  - `crates/archeaxis-api/src/capabilities.rs`
  - `crates/archeaxis-api/tests/capability_fail_closed.rs`（新增，9 个测试）
- 未改动其他执行路径源码（范围约束）。本文件只记录实际行为与证据，不把“代码看起来拒绝”写成“实跑证明”。

## 1. 结论摘要

1. **已修**：`capabilities::refusal()` 在 `capability_settings` 不可读时不再返回 `None` 放行，而是返回
   `503` JSON 回执：`schema=archeaxis.capability-refusal/v1`、`code=AAK-CAP-002`、
   `capability=<能力名>`、`capability_state=UNKNOWN`、`retryable=true`，`message` 只说明
   “设置读不到、权限状态未知、拒绝执行”，不回显底层 SQLite/存储错误文本。旧的“可读且 disabled → 409”
   原样保留；可读且未禁用 → 放行（`None`）。
2. **已修**：`capabilities::capability_record()` 在记录不可读时返回 `enabled=false`、`enabled_known=false`，
   `enabled_basis` 以 `UNKNOWN:` 明确“状态未知，可读前拒绝执行”。可读路径的既有字段与
   `enabled_basis` 字符串**保持不变**，只新增 additive 字段 `enabled_known: true`。
   `GET /api/v1/capabilities` 顶层新增 `enabled_known`；`disabled` 只统计已记录决定
   （`enabled_known != false`），因此 `template.T3` 这种没有 `enabled_known` 字段的既有记录形状仍被正确计数。
3. **保证边界**：`enabled` 只是“本工作区能力开关”，不是用户授权。外部网络/模型/素材路径各自仍要求
   当前 grant、计划确认、外发同意或人工 actor；这些检查本次未删减。
4. **逐路径结果**（详见 §3）：任务要求的 10 类路径都没有发现“设置不可读仍启动 worker”的漏口；
   其中 machine answer、course general、job claim 已用新的真实 HTTP 测试证明“503/409 + 不启动 worker”。
   但发现若干**拒绝前已写预备记录**或**撤权不追溯在跑任务**的残余问题（§4），本次未改，需单独任务处理。
5. **外部网络/付费模型**：公网检索（public research）与 material-only 云模型路径已实现且各自有门；
   但通用付费模型、计费/配额与每查询外发同意 = **NOT_IMPLEMENTED / 未验证**，不能按“通过”计（§3.11）。

## 2. 判定口径

| 状态 | 定义 | 期望行为 |
| --- | --- | --- |
| 设置不可读（UNKNOWN） | `capability_settings` 查询失败（本审计统一用 `DROP TABLE capability_settings` 模拟） | 视为权限未知：拒绝执行新任务（503 优先），不启动 worker；不得声称 enabled |
| disabled | 可读记录中 `enabled=0` | 既有 409 冲突（或路径自身的 409/503），不启动 worker，零 attempt |
| grant 缺失 | 外部/模型/素材使用缺少当前、范围匹配的显式 grant/确认 | 403 / 409 / 422 按各路径既有契约拒绝，先于执行 |
| 撤权 | 执行中把开关改为 disabled | 新请求拒绝；是否取消在跑任务按各路径实现，单独记录 |

证据等级：**[实跑]** 本次执行了命令并有日志；**[既有测试]** 仓库已有测试，本次实跑通过；
**[代码]** 只做了源码审阅（含 `HEAD` 对照），未在本次实际触发；**NOT_IMPLEMENTED** 未实现或者未验证到可计通过。

## 3. 执行路径总表

| # | 路径（主入口） | 设置不可读 | disabled | grant 缺失 | 撤权（执行中） | 证据与结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 3.1 | job claim<br>`POST /api/v1/jobs/{job_id}/executions` | 503 `AAK-WORKER-001`；预检在 `start` 之前；无 attempt、无 staging **[实跑]** | 409 `AAK-CAP-001`（`archeaxis.job-admission-refusal/v1` 或 “admission not proven”）；零 attempt **[既有测试+实跑]** | N/A（本地文件作业，无 context grant；仅 launch token/actor） | 不取消在跑 job；新 claim 拒绝 | **新任务 fail-closed ✓**；残余 R2（预检→claim 间隙错误码 409）、R3（在跑不中断） |
| 3.2 | derived worker（`course.general` 等 python 路由） | 502 见下：`refusal` 先 503 `AAK-CAP-002`；executor 亦会在 spawn 前以 `capability settings unavailable` 拒绝 **[实跑]** | 409 文本（经 `refusal`）或 503 `derived capability is disabled` **[实跑]** | N/A（本地 worker；由路由自身 actor/知识/计划条件决定） | 在跑 python derived worker 不取消；无 generation 的路径结果仍可写入 | **启动前 fail-closed ✓**；残余 R4（在跑/结果准入复查） |
| 3.3 | OpenMAIC（scene/outline/interactive/slide/quiz/pptx） | 503（`openmaic_admission_generation`/`commit_openmaic_if_current`/derived 均报 settings unavailable）；不 spawn worker **[代码]** | 503 “unavailable or disabled”；commit 事务内 `is_enabled` 再拒 **[既有测试]** | human actor；本地模型需当前 `local_profile` 绑定/`model_configuration`；`confirmed_review` 按需；无 context grant 概念 | `set_openmaic_enabled` 先推进 generation 再写；在跑结果 commit 时被拒（withdrawn）→ 503；不杀 Node 进程 | **fail-closed ✓**；残余 R7（prepare 可能初始化 workspace 身份） |
| 3.4 | machine answer<br>`POST /api/v1/machine/answers` | **503 `AAK-CAP-002` JSON**（本次修复点，先于 claim）；无 claim/无 receipt/无 worker **[实跑]** | 409 `capability machine.answer is disabled in this workspace`；无 claim/无 worker **[实跑]** | `context_grant` 缺失/不符 → 403（`consume_grant` / `context_refusal::inspect`）；先于执行；disabled/unknown 先于 grant 检查 | 取消活跃 lease；executor 轮询 cancel 并 kill/wait child；不发布结果；re-enable 不复活旧 lease **[既有测试]** | **fail-closed ✓** |
| 3.5 | machine retest<br>`POST /api/v1/machine/retests` | 先做只读准备/ grant 检查；有当前 grant 时在 claim 之前 503 `AAK-CAP-002`；无 claim 行 **[代码+实跑契约]** | 409（既有测试；本次实跑因 fixture 自身缺 grant 在 403 处先失败，见 §5.2） | 缺当前 `context_grant` → 403（`consume_grant` 先于 refusal） | 同 machine answer（machine_lease + cancel；结果不发布） | **修复后新任务 fail-closed ✓**（修复前会在 503 前 `execution_claim::admit`，属于本次修掉的窗口） |
| 3.6 | conversation<br>`POST /api/v1/conversation/requests` | `machine_lease` → 503 JSON `reason_code=machine_admission_unavailable`；不启动 worker；**但 claim/`workspace_meta` 与会话 journal `accepted`/`EXECUTING` 已先写入** **[代码]** | `machine_lease` → 409 JSON `machine_answer_disabled`；同上预备记录已写 **[代码]** | N/A（会话不要求 context grant；human actor + plan 确认） | 取消活跃 lease，结果不发布 **[既有测试/代码]** | **worker 不启动 ✓**；残余 R5（拒绝前写 claim/journal） |
| 3.7 | material questions<br>`POST /api/v1/material/questions` | `machine_lease` → 503 `machine_admission_unavailable`；不启动 worker；**但 claim + `material_request_*` journal 已先写** **[代码]** | 409 `machine_answer_disabled`；同上预备记录已写 **[代码]** | human actor；`preview` + `confirmed_plan_sha256`；material 证据 proof；云模型另需 `cloud_upload_confirmed` + `cloud_unknown_cost_confirmed`；缺确认 → 403/422 **[既有测试]** | lease cancel；发布事务内再查 `is_enabled`，被禁用则 503 且不发布成功回执 **[既有测试/代码]** | **worker 不启动 ✓**；残余 R5 |
| 3.8 | public research<br>`POST /api/v1/research/public/search` | `research::begin` 先写 `public_research_runs` pending 行；executor `research_enabled` 报 `public_research_settings_unavailable`；不启动 worker；回写时 settings 读失败 → 503 `public_query_result_unknown_retain_request`（保留 pending） **[代码]** | executor 报 `public_research_disabled`；回写为 durable failed 回执（`reason_code=public_research_disabled`），状态 200 + failed 回执 **[既有测试]** | human actor + workspace/restore epoch；**无**每查询外发同意/grant 字段 **[代码]** | 取消活跃 `public_research_*` lease；spawn 前/槽位后/返回后复查；发布事务内再查 `is_enabled`，被禁用则记 failed、不发布 **[既有测试]** | **worker 不启动、不发布 ✓**；残余 R5（pending 行）、R6（缺每查询外发同意） |
| 3.9 | semantic search<br>`POST /api/v1/search/semantic` | 无候选 → 不执行；有候选 → `derived_json` 在 spawn 前报 `capability settings unavailable` → 503；若选 classifier，先读设置失败折算 `false` → 503 `semantic capability is disabled`（未区分 UNKNOWN） **[代码]** | 503 `derived capability is disabled` 或 classifier 分支 `semantic capability is disabled` **[既有测试+代码]** | 无 context grant；仅 classifier 要求 human actor；默认搜索仅 launch token **[代码]** | 无取消；批次间重新读设置，已开始批次的 worker 会跑完；无结果准入复查 **[代码]** | **spawn 前 fail-closed ✓**；残余 R8（UNKNOWN 提示语混同 disabled；在跑批次不终止） |
| 3.10 | course general<br>`POST /api/v1/courses`、`/courses/from-knowledge` | **503 `AAK-CAP-002`**（`worker()` 的 `refusal` 在 spawn 前）；无 worker、无 `general_courses` 行 **[实跑]** | 409 文本 `capability course.general is disabled in this workspace`；无 worker、无写入 **[实跑]** | N/A（本地 worker；human actor + accepted/anchored 知识或调用方 manifest） | 不取消在跑 worker；`create_candidate` 不复查 enabled，结果仍可写入 | **启动前 fail-closed ✓**；残余 R4 |
| 3.11 | MCP scripts<br>`scripts/mcp/archeaxis_mcp_server.py`、`shared/mcp_surface.py`、`scripts/probes/r11_mcp_client_smoke.py` | 不读 `capability_settings`：搜索/资格/读 receipt 不受影响；`record_task` 仍可写 `machine_tasks`（这是测量回执，不是执行） **[代码]** | 同上：不阻断 `record_task`；不涉及模型/worker 执行 **[代码]** | 无 context grant；`record_task` 仅 machine actor，`runtime.*` scope 被 Core 403 拒绝 **[代码]** | N/A | **不是模型/工具执行路径**，不得作为能力执行验收的“通过”；probe 本次未跑（需 MCP SDK + owned Core） |
| 3.12 | 外部网络检索（public research worker） | 见 3.8（pending 行先写；worker 不启动） | 见 3.8 | human actor + capability；**无 per-query 外发同意字段**（R6） | 见 3.8 | 门已存在但外发同意粒度不足，**不能算完整通过** |
| 3.13 | 云/付费模型（material-only `openai-buffered`） | `material_cloud_answer`/`machine_answer` 均 `assert_machine_enabled`：读失败 → “machine capability settings unavailable” → 503 **[代码]** | 同路径 `machine.answer capability disabled` → 503；material 发布事务 `is_enabled` 再查 **[既有测试]** | 需 human actor、preview + 计划确认、当前 purpose=Material 的 model_configuration、`local_profile` 绑定、`cloud_upload_confirmed` + `cloud_unknown_cost_confirmed`；缺 → 422 **[既有测试]** | 同 material：取消 lease，不发布 **[既有测试]** | 路由门存在，但**计费/配额 = NOT_IMPLEMENTED**（`cost_status=UNKNOWN_EXPLICITLY_ACCEPTED`、`usage/cost=null`）；通用付费模型能力 **NOT_IMPLEMENTED** |
| 3.14 | 其他外部/付费模型（通用云模型、计费、配额、凭据托管） | — | — | — | — | **NOT_IMPLEMENTED / UNVERIFIED**：未找到实现或验收证据，不能按通过计 |

“残余 R*”见 §4。

## 4. 逐路径细节与残余风险

### 3.1 job claim（`runtime/mod.rs` 的 `execute`、`attempts.rs::claim_split`、`executor.rs::start_splitting`）

- 预检（`runtime/mod.rs` `execute`，约 1195-1237 行）在 `runtime.active` 锁内读 `jobs` 的 state/kind，
  再调用 `capability_settings::is_enabled(&tx, capability)?`：
  - 读失败 → `_ => return unavailable()` → `503 {"code":"AAK-WORKER-001","message":"execution is unavailable","retryable":true}`。
    此时尚未调用 `start_splitting`，不产生 `job_attempts`、不写 staging。
  - disabled → 409 JSON：未占用时带 `schema=archeaxis.job-admission-refusal/v1`、`code=AAK-CAP-001`、
    `admission_state=NOT_ADMITTED`、`enabled=false`、`capability=...`；无法证明未准入时返回
    `{"code":"AAK-CAP-001","message":"capability disabled; admission not proven","retryable":false}`。
- 第二道：`attempts::claim_split` 在 `IMMEDIATE` 事务内**先** `is_enabled(&tx, capability)?`，再写
  `job_attempts`/更新 `jobs`（`attempts.rs` 约 421-477 行）。disabled → `JobError::CapabilityDisabled`；
  SQL 错误 → `JobError::Sql`。
- `HEAD` 对照：本次改动前该路径已是 fail-closed；本次未改它。
- **R2（残余，本次未改）**：若预检通过后、claim 事务前 `capability_settings` 变得不可读，`start_splitting`
  返回 `Err(...)`，`runtime/mod.rs` 将其映射为 `409 AAK-CON-003` “job cannot start in its current state”。
  仍是拒绝且零 attempt，但状态码把“权限未知”误分类为冲突。属窄窗口竞态，未实测。
- **R3（残余，本次未改）**：`set_capability_enabled` 只对 `machine.answer`/`research.public` 取消活跃 lease，
  对 job 类能力仅写设置；已 claim 的在跑 job 继续到终态。新任务被拒；不构成“撤权后新任务仍执行”。

### 3.2 derived worker（`executor/derived.rs`）

- `derived_json_checked_script_cancel`（约 723-990 行）：
  - spawn 前读 `disabled_capabilities`（765-776）→ 读失败 `capability settings unavailable`；disabled
    `derived capability is disabled`；获得槽位后再读（801-812）→ `...disabled while queued`；
    blocking 线程内再次 `is_enabled`（836-854）→ 读失败 `capability settings unavailable` / disabled
    `...disabled before spawn`。
  - `expected_generation` 为 `Some`（仅 OpenMAIC scene-build 系列）时，在 spawn 前（907-936）与结果准入
    （965-990）再查 generation + `is_enabled`。
- 入口 `POST /api/v1/courses`（`courses/candidates.rs::create`）与 `/courses/from-knowledge` 先调
  `worker()`（`runtime/courses.rs:3352`）：本次修复后 `capabilities::refusal("course.general")` 在
  spawn 前即返回 503 `AAK-CAP-002`（UNKNOWN）或 409（disabled）；即使 `refusal` 放行，executor 的检查
  也会拒绝。**实跑**：`unreadable_settings_deny_course_general_before_worker_spawn`、
  `disabled_course_general_is_still_a_conflict_without_worker_spawn`。
- **R4（残余，本次未改）**：`course.general` 等 python derived 路径没有 generation；worker 运行期间被禁用
  不会中止，也不在结果返回/持久化前复查 enabled（`create_candidate` 不查能力）。OpenMAIC 的
  `expected_generation` 路径不受此限。未实测。

### 3.3 OpenMAIC

- 入口包括 `Runtime` 路由 `/api/v1/courses/openmaic/scenes`、`.../scenes/generate`、`.../outlines`、
  `.../outlines/generate`、`.../outlines/generate-interactive`、`.../pptx-visual-import`。
- `openmaic_admission_generation()`（`executor/derived.rs:343-363`）：settings 读失败 →
  `Err("capability settings unavailable")`；disabled → `Err("OpenMAIC capability is disabled")`。
  Handler 在生成前把 `admission` 映射为 503 “OpenMAIC provider unavailable or disabled”（如
  `courses.rs:138-146`、`722-730`；`visual_pptx.rs:58-63`），之后才会进入 worker 调用。
- `commit_openmaic_if_current()`（369-394）：在写事务里复查 generation 与 `is_enabled`，读失败
  `capability settings unavailable`、disabled `OpenMAIC capability is disabled`、generation 变化
  `OpenMAIC capability was withdrawn`。
- 域层写事务也有 `is_enabled` 门：`course.rs:1540`（scene commit）、`openmaic_outline.rs:461,1019`、
  `openmaic_interactive_outline.rs:503`、`openmaic_interactive/dispatch.rs:181`。
- **实跑**：`openmaic_capabilities` 中 fake Node 的 typed/disabled/identity mismatch 通过（2 passed，
  1 ignored 需 `ARCHEAXIS_TEST_NODE`）；`contract_course_unavailable` 通过。未在本次重跑所有
  `openmaic_*_runtime` 真实模型/Node 测试（见 §5.3）。
- **R7（残余，仅代码审阅）**：`create_openmaic_scene` / outline generate 在 `admission` 为 Err 时仍会先做
  `prepare_*`；`prepare_openmaic_scene_mode` 在全新工作区可能经 `ui_state::workspace_id` 初始化
  workspace 身份（写 `workspace_meta`）。这不是执行记录、也不会 spawn worker，但严格说“503 前无任何写入”
  不成立。未实测。

### 3.4 machine answer

- 修复前：`refusal` 在 settings 不可读时返回 `None`；随后 `execution_claim::admit` 在 `machine_lease`
  之前写 `workspace_meta` claim（`machine_execution_claim_*`），再由 `machine_lease` 返回 503——
  即**拒绝前已留下执行 claim**。修复后：`refusal` 在 `colearning.rs:526`（claim 之前）直接 503
  `AAK-CAP-002`，`machine_lease` 与 `executor::assert_machine_enabled`（`executor.rs:580,602`）仍是二/三道。
- **实跑**（`unreadable_settings_deny_machine_answer_before_worker_or_execution_record`）：
  - 状态 503，`schema=archeaxis.capability-refusal/v1`、`code=AAK-CAP-002`、`capability=machine.answer`、
    `capability_state=UNKNOWN`、`retryable=true`；
  - `answer.started` 不存在（合成 worker 未启动）；
  - `workspace_meta` 中 `machine_execution_claim_%` 行数 = 0，`machine_tasks` 行数 = 0。
- 既有 disabled 行为：`disabled_machine_answer_is_still_a_conflict_without_worker_or_record` 实跑 409 文本
  `capability machine.answer is disabled in this workspace`，无 worker、无 claim；`contract_machine_answer`
  22/22 通过（覆盖 disabled、grant、retry、cancel 等）。
- grant：`consume_grant`（`colearning.rs:106-118`）要求当前 `context_grant`；`permission_error` 将语义错误映射
  403。注意顺序：answer 路由 refusal 先于 grant 检查；retest 相反（见 3.5）。
- 撤权：`set_capability_enabled` 对 `machine.answer` 取 `runtime.admission` 锁并取消 `machine_active`
  entries；`machine_withdrawal_is_monotonic_scoped_and_independent_of_inference_capacity` 等 6 个
  `runtime/mod.rs` 单测覆盖（本次未单独运行 crate 单测，见 §5.3）。

### 3.5 machine retest

- 顺序：`runtime/colearning.rs` retest（约 940-1200）先读 prior/校验身份 → `context_refusal::inspect`
  → `prepare`（含 `consume_grant`，1082 行；缺 grant → 403）→ 命中缓存直接返回历史回执（不算新执行）
  → **1155 行 `capabilities::refusal`** → 1176 行 `execution_claim::admit` → 1193 `machine_lease`。
- 修复前：settings 不可读 → refusal 放行 → `execution_claim::admit` 先写 claim → `machine_lease` 才 503，
  遗留 claim 行。修复后：有 grant 时 1155 行直接 503 `AAK-CAP-002`，claim 不写、worker 不启动。
- disabled：1155 行 409（既有）；`contract_machine_retest::a_disabled_capability_refuses_before_the_model_runs`
  在 `HEAD` 也应有相同语义，但该测试 fixture 的 body 不含 `context_grant`，在 1082 行就得到 403
  （**既有测试陈旧**，与本次 diff 无关，见 §5.2）。
- 缓存/历史路径：命中缓存时在 refusal 之前返回历史回执；不启动新推理，故不违反“拒绝新任务”。

### 3.6 conversation

- `runtime/conversation.rs::request`：human actor + plan 校验/确认 → `execution_claim::admit` + 会话
  journal 写 `accepted`/`EXECUTING`（342-349 行）→ **之后** `machine_lease`（354 行）。
- settings 不可读：`machine_lease` 返回 503 JSON
  `{"reason_code":"machine_admission_unavailable","answer_published":false,"provider_stop_state":"UNKNOWN"}`；
  disabled：409 `machine_answer_disabled`。worker 都不会启动。
- **R5（残余，本次未改）**：拒绝发生在 claim/journal 之后，因此会留下 `EXECUTING` 记录与 claim；
  后续请求可能被 admission guard 判为未决/冲突。未实测。

### 3.7 material questions

- `runtime/material_questions.rs::question_inner`：human actor、bounds、preview/`confirmed_plan_sha256`；
  `prepare` 生成 plan；admission 事务（334-348 行）写 `execution_claim::admit` 与
  `workspace_meta` 的 `material_request_<id>`；**之后** `machine_lease`（360 行）。
- settings 不可读 → `machine_lease` 503 `machine_admission_unavailable`；disabled → 409
  `machine_answer_disabled`；worker 不启动。
- **R5**：与 conversation 相同，拒绝前已写 claim + material journal。发布事务内再次 `is_enabled`
  （462 行）防止“执行中撤权后仍发成功回执”；被撤权时返回 503 `material_result_unknown_retain_request`。
- 云模型同意：`openai-buffered` 才需要 `cloud_upload_confirmed` 与 `cloud_unknown_cost_confirmed`
  （292 行）；`cost_status=UNKNOWN_EXPLICITLY_ACCEPTED`。
- 既有测试 `material_question_api` 16/16 通过（含 `machine_disable_withdraws_live_material_and_reenable_only_admits_new_requests` 与 `cloud_owned_worker_vault_transport_publication_cancel_and_replay`）。

### 3.8 public research

- `runtime/public_research.rs::search`：human actor、validate、lock → `research::begin`（写
  `public_research_runs` pending 行）→ `executor.public_research` → `research_enabled` 读取
  `research.public`（读失败 `public_research_settings_unavailable` / disabled `public_research_disabled`，
  均不 spawn worker）→ 回写事务再查 `is_enabled`。
- settings 不可读：回写读到设置失败 → 返回 503 `public_query_result_unknown_retain_request`，pending 行保留。
- disabled：返回 200 + durable failed 回执（`reason_code=public_research_disabled`，不发布结果）。
- 撤权：`set_capability_enabled` 取消 `public_research_*` lease；`research_enabled` 在 spawn 前、槽位后、
  返回后复查；`public_research_api` 6/6 通过（含 `disable_withdraws_running_research_and_reenable_cannot_revive_it`）。
- **R5**：pending 行在能力检查之前写入（`public_research.rs:95-128` 的 `begin`）。不是 worker 启动，
  但属于“拒绝前已有执行预备记录”。
- **R6**：Request 只有 workspace/query/families 等字段（`public_research.rs:11-20`），没有 per-query
  外发同意字段；外发公网的决定只由 human actor + 能力开关 + workspace epoch 表达。未验证是否有其他上层
  同意入口；按代码审阅记为残余。

### 3.9 semantic

- `POST /api/v1/search/semantic`：把本地当前 accepted 知识正文交给本地 worker 打 embedding/rerank。
- 无候选时不调用 worker（返回 `EMPTY`，无执行）。
- 有候选：classifier 分支先查 `is_enabled(conn,"search.semantic")`，读失败与 disabled 都折算 `false` →
  503 `semantic capability is disabled`（**未区分 UNKNOWN，提示语不准**）；普通分支由 `derived_json`
  在 spawn 前拒绝（`capability settings unavailable` / `derived capability is disabled` → 503
  `AAK-WORKER-001`）。
- **R8**：classifier 分支把 UNKNOWN 语成 disabled；在跑批次的 worker 不取消，无结果准入复查。
- 既有测试 `contract_semantic_search` 5/5 通过。

### 3.10 course general

- 见 3.2：入口 `POST /api/v1/courses`、`/api/v1/courses/from-knowledge`；`worker()` 的 `refusal` 已修复。
- 实跑：UNKNOWN → 503 `AAK-CAP-002`（capability=course.general）、无 worker、`general_courses`=0；
  disabled → 409、无 worker、`general_courses`=0。
- `contract_general_course` 8/8 通过（含 disabled `course.general` 后 `save_lesson` 403 / `read_lesson` 200 的既有断言）。
- **R4**：在跑/结果准入无复查（同 3.2）。

### 3.11 MCP scripts 与外部网络/付费模型

- `shared/mcp_surface.py` 暴露 4 个工具：`archeaxis_search`（本地搜索 GET）、`archeaxis_qualification`（GET）、
  `archeaxis_record_task`（POST `/api/v1/machine/tasks`）、`archeaxis_task_receipt`（GET）。没有模型、worker
  或外网调用；`archeaxis_mcp_server.py` 不持有 DB 句柄，只读 env 的 base/token 发 Core HTTP。
  `record_task` 的 Core 处理（`lib.rs:758-801`）只检查 `scope` 不以 `runtime.` 开头且 actor=machine，不读
  `capability_settings`。它写的是“测量回执”，不是执行授权；因此不能算作能力执行门禁，也不应把 MCP 工具可用
  当成模型能力通过。
- `scripts/probes/r11_mcp_client_smoke.py` 本次**未运行**（需 MCP SDK 与 owned Core）；其代码显示它只做
  搜索、记录 measurement、读回执和一次 human-only 拒绝探测，不测模型推理/付费。
- **外部网络检索**：public research worker 会向公网百科/社区/学术接口发 query；门为 human actor +
  capability + workspace epoch（见 3.8）。**每查询外发同意/显式 grant = 未找到（R6）**。
- **云/付费模型**：只有 material purpose 的 `openai-buffered` 路径（`material_cloud.rs`）；要求
  `cloud_upload_confirmed` + `cloud_unknown_cost_confirmed`、当前 `model_configuration` 绑定、
  `machine.answer` 能力 + `assert_machine_enabled`，且域校验把 cloud profile 限制为 `Purpose::Material`
  （`model_configuration.rs:182,220`）。**计费/配额/成本强制 = NOT_IMPLEMENTED**：plan 写
  `cost_status: UNKNOWN_EXPLICITLY_ACCEPTED`，回执 `usage:null, cost:null`。通用付费模型能力
  （`CAP-0150` 在 `config/capability-map.v1.json` 为 `not_implemented`）= **NOT_IMPLEMENTED，不能算通过**。
- `config/capability-map.v1.json` 里 `not_implemented` 的 CAP-0070/0080/0100/0130/0150/0160 未实现；
  CAP-0030(research.public)/0050(machine.answer)/0060(course.general, course.openmaic.outline-model)/
  0110(search.semantic) 为 worker_backed。该 map 只是“目录 ↔ 已实现路由”的映射，不是权限证明。

## 5. 本次实际执行的命令与读数

均用 `ARCHEAXIS_PYTHON=D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`，
经 `python -B scripts/runtime/dev.py --run-id ... --task ... -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked ...`。
dev.py 因并发队友改动工作树将 run 标为 `failed/INVALIDATED`（exit 3）；cargo 输出本身有明确测试读数，下面分别记录。

### 5.1 新测试：`capability_fail_closed`（9 tests）

- 命令：`... --run-id dsh-capgate-05 --task B01-capability-fail-closed -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test capability_fail_closed`
- 日志：`workspace/intake/20261225-dsh-backend/evidence/b01-capability-fail-closed-test-05.log`
- 最终复跑（rustfmt 之后，代码内容与上面相同）：
  `... --run-id dsh-capgate-06 ... --test capability_fail_closed`，
  日志 `.../evidence/b01-capability-fail-closed-test-06.log`：
  `test result: ok. 9 passed; 0 failed; 0 ignored`（dev.py EXIT=3 为 INVALIDATED）。
  两个改动的 Rust 文件 `rustfmt --edition 2024 --check` 通过（仓库其余既有文件不在本次格式范围）。
- 结果：`test result: ok. 9 passed; 0 failed; 0 ignored`（见日志；dev.py EXIT=3 为 INVALIDATED）。
- 覆盖：
  - `refusal_denies_when_capability_settings_cannot_be_read`（UNKNOWN→503 回执字段；disabled→既有 409）
  - `capability_record_never_claims_enabled_when_unreadable`（enabled=false/enabled_known=false/UNKNOWN；可读路径不变）
  - `capability_read_reports_unknown_instead_of_enabled_when_settings_unreadable`（真实 `GET /api/v1/capabilities/text.extract`；并验证整表 `GET /api/v1/capabilities` 因 template 投影读同一表而 503）
  - `capability_list_counts_recorded_disables_with_and_without_enabled_known`（text.extract + template.T3 都 disabled 时 `disabled=2`）
  - `unreadable_settings_deny_machine_answer_before_worker_or_execution_record`（真实 HTTP 503、无 worker、无 claim/receipt）
  - `unreadable_settings_deny_job_execution_before_attempt_or_worker`（真实 HTTP 503、零 attempt、无 staging）
  - `disabled_machine_answer_is_still_a_conflict_without_worker_or_record`（真实 HTTP 409）
  - `unreadable_settings_deny_course_general_before_worker_spawn`（真实 HTTP 503、无 worker、无 `general_courses`）
  - `disabled_course_general_is_still_a_conflict_without_worker_spawn`（真实 HTTP 409）
- 前一轮 `capability_fail_closed`（8 tests，未含 job 用例）也全过：
  `evidence/b01-capability-fail-closed-test-02.log`（`8 passed; 0 failed`）。
- 首次编译失败记录：`evidence/b01-capability-fail-closed-test.log`（`count` 辅助函数 lifetime 编译错误，已修；
  非测试断言失败）。

### 5.2 既有测试回归批次

日志 `evidence/b01-capability-regression-targets-03.log`（run-id `dsh-capgate-03`）：

| 测试目标 | 读数 |
| --- | --- |
| `capability_settings_process` | `2 passed; 0 failed` |
| `contract_capability_registry` | `17 passed; 0 failed`（含 disabled job → 409 且零 attempt） |
| `contract_course_unavailable` | `1 passed; 0 failed` |
| `contract_machine_answer` | `22 passed; 0 failed` |
| `contract_machine_retest` | **`3 passed; 6 failed` — 既有失败，与本次 diff 无关**（见下） |

**关于 `contract_machine_retest` 的 6 个失败**：全部在 `consume_grant` 处返回 403
“context grant does not authorize current consumption”。该 suite 的 `body()`（`tests/contract_machine_retest.rs:92-96`）
从不在请求里带 `context_grant`；而 `HEAD` 的 `runtime/colearning.rs:1082` 已无条件要求当前 grant
（`consume_grant(conn, cache_grant.as_ref(), Operation::Retest, ...)`），该失败发生在 `capabilities::refusal`
（1155 行）之前。`git show HEAD:.../contract_machine_retest.rs` 中 `context_grant` 出现次数为 0。
本次 diff 只改 `capabilities.rs` 与新增测试文件，故这是**基线既有陈旧测试**，不是 B01 引入的回归。
建议另行修复该 suite 的 fixture（补 grant 或更新期望），不要在本任务里顺手改断言。
（本审计完成后，工作树中已看到另一队友为 `contract_machine_retest.rs` 补 `context_grant` 并相应调整
fixture；集成后应重跑该 suite，以新读数替换本行。）

日志 `evidence/b01-capability-regression-targets-04.log`（run-id `dsh-capgate-04`，全部通过）：

| 测试目标 | 读数 |
| --- | --- |
| `contract_general_course` | `8 passed; 0 failed` |
| `contract_semantic_search` | `5 passed; 0 failed` |
| `material_question_api` | `16 passed; 0 failed` |
| `openmaic_capabilities` | `2 passed; 0 failed; 1 ignored`（ignored 需显式 `ARCHEAXIS_TEST_NODE`） |
| `public_research_api` | `6 passed; 0 failed` |

说明：以上两批次中 dev.py 末尾 `EXIT=3` 是工作树在 run 期间被其他队友修改触发的 INVALIDATED，
不是测试断言读数；每行 `test result` 是真实读数。

### 5.3 未在本次执行（UNVERIFIED）

- `cargo test -p archeaxis-api --lib`（`runtime/mod.rs` 的 6 个 withdrawal 单测只在源码中读过，未单独跑）。
- `archeaxis-application` 的 `machine_answer_resources`、`derived_worker` 等 crate 测试未单独跑（其中
  `machine_answer_resources` 的既有测试已证明 executor 层对 dropped `capability_settings` 的 fail-closed；
  本次未重跑）。
- 全部 `openmaic_*_runtime` / `openmaic_*_real_model_runtime`、`deeptutor_*`、`contract_ask` 等未在本次回归集内。
- `scripts/probes/r11_mcp_client_smoke.py` 未运行；MCP SDK 环境未验证。
- 真实模型/真实公网调用、真实 Node、真实云端点均未执行（本任务按“不依赖外部模型”约束）。
- R2/R4/R5/R6/R7/R8 均为代码审阅结论，未构造反例实测；已在 §4 标明。

## 6. 需要同步的文档（不属于本任务写范围，交 lead 决定）

`docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` 的 R7 说明（约 243-246 行）仍写着：
“When that record cannot be read the field falls back to the registration state and `enabled_basis` says so”。
该描述对应修复前的 fail-open 行为，现已不成立，应更新为：不可读时 `enabled=false`、`enabled_known=false`、
`enabled_basis` 以 `UNKNOWN:` 开头、执行路径 503 `AAK-CAP-002`；R7/R8 的 disabled 409 之外补充 UNKNOWN 503。
（本次看到 docs 同事已在改该文件，但以最终集成为准；请核对这段是否需要更新。）

## 7. 2026-12-25 R2 后续（task-8）：本审计残余的处理状态

本文件是 task-2 时点的审计记录，保留原文不改。task-8 已实现并测试：

- **R2（已修）**：移除 job 预检中与 claim 不一致的 settings 读；`claim_split` 是唯一 capability 决策点，
  settings 读失败 → `JobError::CapabilitySettingsUnavailable` → HTTP `503 AAK-CAP-002`
  （`archeaxis.capability-refusal/v1`，`capability_state:UNKNOWN`，零 attempt/staging）；
  disabled → 既有 `409 AAK-CAP-001`；其它 claim 冲突仍 `409 AAK-CON-003`。
- **R3（部分修复）**：disable 现在取消 `runtime.active` 中匹配 capability 的普通 job（有界等待终态）；
  孤儿/故障 durable-running 项仍需恢复路径处理（见 B01-R2 文档 §6）。
- **R4（部分修复）**：`attempts::finish_inner` 在最终 `IMMEDIATE` 事务内复查 `is_enabled`，
  disabled/读失败拒绝 `complete_tx`/`job_outputs`/artifact/transform（含 `finish_with_artifacts`/`media.video`）；
  Course General/derived 的“在跑 worker 不中止”仍存在，但结果在 finish 围栏处不会成功提交。
- **R6（已修）**：public research 增加 human-only 的 per-query egress grant（R275/R276）与
  begin/publish 双重校验；旧回执 read/list/materialize 不变；撤销/过期/旧 epoch/跨查询/迟回有真实测试。
- R5（conversation/material/public pending 预写记录）、R7（OpenMAIC prepare 可能初始化 workspace 身份）、
  R8（semantic UNKNOWN 文案）**仍未改**，保留为具体残余。

详见 `B01-R2-WITHDRAWAL-EGRESS.md`（本轮实现、合同、测试读数、旧调用方同步字段与剩余限制）。
