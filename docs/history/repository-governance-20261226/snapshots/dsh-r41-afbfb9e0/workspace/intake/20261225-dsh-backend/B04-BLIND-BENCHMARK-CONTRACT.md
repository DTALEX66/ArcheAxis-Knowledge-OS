# B04 未见任务盲评：BenchmarkCase / BenchmarkTrial 契约与最小实现

- 日期：2026-12-25（Asia/Shanghai）
- 基线：`work/aaos-dsh-backend-20261225` @ `77bb2f9f`（主检出 `D:\All projects\ArcheAxis-Knowledge-OS`）
- 任务：B04 / 报告 02 E03「AI 学习独立盲评」；旧 `run_retest` 严格原题复测保留不改。
- 交付级别：**PARTIAL**（领域合同 + SQLite 持久化 + 4 条路径/6 个 HTTP 冻结与读回方法 + 领域/HTTP 负向测试已实现；真实模型调用 `NOT_INVOKED`，真人盲评 `NOT_EXECUTED`，结果写入路由与归档纳入未实现，见 §8）。
- 证据级别：本文测试均是 **SYNTHETIC 固定 fixture**，只证明冻结、授权准入、拒绝、迟回与只读逻辑；**不是**真实模型评测结果，也不是模型能力通过。

## 1. 结论

| 项 | 状态 | 说明 |
| --- | --- | --- |
| `BenchmarkCase` 冻结与持久化 | 已实现（A1 代码 + 本地测试） | 题面、来源、Rubric、模型/版本/引擎、预算、轮次、四组 arms 全部冻结；human-only、不可变 |
| `BenchmarkTrial` 冻结与冷启会话 | 已实现（A1） | 预先冻结 arm/grant/asset/epoch/轮次/会话；不调用模型，`NOT_INVOKED` |
| 四组 `none / approved / withdrawn / updated` | 已实现（A1） | 复用现有 `asset_context_grant::admit`；撤回=当前 grant 已 revoked；新版=显式 `revises` 已批准资产 |
| 撤回后迟回不可写 | 已实现（A1） | 写结果前重查 grant/asset/epoch；拒绝时行不变、旧记录可读 |
| 换对象 / 换版本 / 换 epoch 拒绝 | 已实现（A1） | grant 版本漂移、资产快照不一致、restore fence epoch 变化均拒绝 |
| 未知 / 过期 / 被 restore fence 的 grant 拒绝 | 已实现（A1） | 复用 `asset_context_grant::admit` 与 `authorization_fence` |
| 四组不得共用会话 | 已实现（A1） | 全局唯一 `session_id`、`cold_start=true`、拒绝已有 conversation session 身份 |
| 记录指标 / 成本 / 人工评价 / 纠正后差异 | 已实现（A1，仅结构 + 合成 fixture 路径） | `TrialMetrics`、`Usage`、`HumanReview`、`CorrectionDelta`；真实数值尚未产生 |
| 有限 HTTP 端点 | 已实现（A1，仅冻结与读回） | `runtime::router*` 下 4 条路径（6 个方法）；**没有结果写入路由**，不提供假接口 |
| 真实模型调用 | **NOT_INVOKED** | 本次未调用任何模型/worker/网络；`model_execution` 仅 `NOT_INVOKED`/`SYNTHETIC_FIXTURE` |
| 真人独立盲评 | **NOT_EXECUTED** | 无真人 reviewer 回执；`reviewer` 字段只是注释，测试中为 fixture 字符串 |
| 归档导出/恢复纳入 | **未实现（remaining）** | 新表未进 `SCHEMA_VERSION` / `EXPORT_TABLES`，见 §8 |
| 结果写入 HTTP 路由 | **未实现（remaining）** | 没有 owned model worker 调用点，故意不暴露可伪造结果的接口 |
| UI / DOT 接线 | **未实现（remaining）** | 只有 Core HTTP 合同；无前端页面改动 |

## 2. 与旧 `run_retest` 的边界（不改既有语义）

| | 旧 `run_retest` | 本次 BenchmarkCase/Trial |
| --- | --- | --- |
| 用途 | 原题、原格式、显式模型、当前授权的严格复测 | 未见任务的四组对照盲评 |
| 题面 | 必须与原任务完全相同 | 必须是本地 runtime answer/retest 历史中未出现的新题面；跨 case 不得重复 |
| 存储 | `machine_tasks`（`scope=runtime.retest`）+ `archeaxis.machine-retest/v1` | 新表 `benchmark_cases` / `benchmark_trials` / `benchmark_human_reviews` |
| 授权 | 当前 context/asset grant，缺失/撤回/过期拒绝 | 复用同一 `asset_context_grant::admit` + `authorization_fence`；新增 arm 冻结与 epoch 冻结 |
| 模型 | `runtime` 真实调用（显式模型） | 本轮**不调用**；`NOT_INVOKED` / `SYNTHETIC_FIXTURE` |
| 路由/表 | `/api/v1/machine/retests`、`runtime.retest` 等 | 新增 `/api/v1/machine/benchmark-*`；不写、不读、不改 `machine_tasks` 的 retest 语义 |

实现上旧 `run_retest`（`crates/archeaxis-api/src/runtime/colearning.rs`）、旧 retest 测试、`machine_tasks` 表均未改动。新模块不写 `machine_tasks`；`create_case` 只读 `machine_tasks` 的 `runtime.answer`/`runtime.retest` 条件里的 `question` 来判定「此题在本地历史中未见」。旧 `contract_machine_retest` 回归测试单独运行（见 §7）。

## 3. 对象模型（A0 合同）

所有 JSON 对象严格 `deny_unknown_fields`，客户端多传/错传字段会被拒绝（HTTP 422）。

### 3.1 `BenchmarkCase`（不可变，human 冻结）

```json
{
  "schema": "archeaxis.benchmark-case/v1",
  "case_id": "bench_unseen_1",
  "title": "...",
  "task_prompt": "...",
  "sources": [{"kind":"knowledge","knowledge_id":"k_..."}],
  "rubric": {"document_id":"doc_req_...","version":1,"content_sha256":"<64 hex>"},
  "model": {"model":"...","version":"...","engine":"..."},
  "budget": {"max_tokens":2048,"timeout_s":120},
  "rounds": 1,
  "arms": ["none","approved","withdrawn","updated"]
}
```

冻结规则（`benchmark::validate_case`）：

- `schema` 必须为 `archeaxis.benchmark-case/v1`；`case_id` 为 ≤128 字符 ASCII token；`title` ≤512；`task_prompt` ≤16384 非空。
- `model.{model,version,engine}` 均非空 ≤256：固定模型身份、版本（含量化/权重版本由调用方给出）、基座 runner。**所有 trial 共用同一 case 的 model/budget，trial 请求中没有覆盖字段。**
- `budget.max_tokens ∈ [1, 32768]`、`budget.timeout_s ∈ [1, 600]`；`rounds ∈ [1, 16]`（每 arm 的独立冷启轮数）。
- `arms` 必须**恰好**为 `["none","approved","withdrawn","updated"]`。
- `sources` 1..=32 条真实固定引用，逐条用 `object_reference::validate`（`Document` 固定 version+SHA、`Source` 固定 id+SHA、`Knowledge` 真实 id）；重复引用拒绝。
- `rubric` 必须 pin 到真实 immutable 的 `archeaxis_machine_rubric` 文档版本（`machine_evaluation` 现有 rubric），SHA-256 必须等于存储版本 `content_sha256`，schema 与 criteria 边界须合法。**评分 Rubric 独立于模型回答与资产采用审阅。**
- 「未见任务」判定（诚实范围）：`task_prompt` 不得等于本工作区 `machine_tasks` 中 `scope ∈ {runtime.answer, runtime.retest}` 的 `conditions.question`；也不得与已有 BenchmarkCase 的 prompt 相同（按 SHA-256）。返回的 `unseen_basis = LOCAL_RUNTIME_ANSWER_AND_RETEST_HISTORY_HAS_NO_MATCHING_QUESTION`、`unseen_scope = local_workspace_runtime_history_only` —— **无法证明模型训练期从未见过**，不夸大。
- 内容寻址：`case_sha256 = SHA-256(serde_json::to_string(BenchmarkCase))`（规范字段顺序）。同 `case_id` 同内容重放幂等（`duplicate:true`）；同 id 不同内容 → 409 冲突。
- 不可变：领域检查 + SQLite trigger 禁止 UPDATE/DELETE `benchmark_cases`。

### 3.2 `TrialPlanRequest` 与 `TrialPlan`（执行前冻结）

请求：

```json
{
  "trial_id": "trial_approved_1",
  "case_id": "bench_unseen_1",
  "case_sha256": "<case 冻结摘要>",
  "round": 1,
  "arm": "approved",
  "session": {"session_id": "cold_approved_1", "cold_start": true},
  "binding": {
    "grant": {"document_id":"doc_req_...","version":1,"content_sha256":"<64>"},
    "asset": {"document_id":"doc_req_...","version":2,"content_sha256":"<64>"}
  }
}
```

冻结出的 `TrialPlan`（写入 `plan_json` 并计算 `plan_sha256`，不可变）：

```json
{
  "schema": "archeaxis.benchmark-trial/v1",
  "trial_id": "...", "case_id": "...", "case_sha256": "...",
  "round": 1, "arm": "approved",
  "session": {"session_id": "...", "cold_start": true},
  "binding": {"grant": {...}, "asset": {...}},
  "authorization_at_start": "granted",
  "packet_delivery": "authorized_not_sent",
  "material_packet": {"packet_sha256": "<64>", "item_count": 1},
  "epoch": "initial"
}
```

四组语义与准入（`benchmark::plan_trial` / `validate_*`）：

| arm | `binding` | 准入条件（复用现有事实） | `authorization_at_start` | `packet_delivery` | `material_packet` |
| --- | --- | --- | --- | --- | --- |
| `none` | 必须 `null` | 无授权；夹带 grant/asset → 422 | `not_applicable` | `not_delivered` | `null` |
| `approved` | 必填 `{grant, asset}` | `asset_context_grant::admit` 通过：grant 当前版本/哈希、state=granted、purpose/consumer=local-machine/operation=answer 匹配、未过期、未 fence；grant.asset 必须**逐字段等于** trial 的 asset；资产当前 adopted、未过期、无 unresolved conflict；packet 合法有界 | `granted` | `authorized_not_sent` | 授权 packet 的 SHA-256 与条目数（**仅准入成功，未发送**；packet 正文不落库） |
| `withdrawn` | 必填 `{grant, asset}` | 绑定 grant 必须是**当前版本且 state=revoked**；grant.asset 等于绑定 asset；该 binding **无法**通过 `admit`（拿不到 packet）；grant 仍 granted 或资产未撤回却标 withdrawn → 422 | `revoked` | `withheld` | `null` |
| `updated` | 必填 `{grant, asset}` | 先按 approved 通过 `admit`；同一 case 必须已有 `approved` trial；新 asset 必须 ≠ approved 资产，且其 `revises` **精确等于**该 case 某个 `approved` trial 绑定的 asset 快照（现有 `ai_asset` 的 `revises` 链）；否则 422 | `granted` | `authorized_not_sent` | 新 packet 的 SHA-256 与条目数 |

补充规则：

- **幂等/冲突**：相同 `trial_id` 且 plan 的请求字段一致 → 返回原记录只读（`duplicate:true`，**不再重走 admit、不写任何行**，restore 后也可回读）；任一字段不同 → 409。
- **冻结身份**：`case_sha256` 必须等于 case 当前冻结摘要（换 case 拒绝）；`round ∈ [1, case.rounds]`；`(case_id, arm, round)` 唯一（另一 trial id 占位 → 409）。
- **冷启会话隔离**：`session_id` 合法 token 且 `cold_start` 必须为 `true`；`session_id` 在 `benchmark_trials` 全局唯一（跨 case/arm/round 均不可复用）；且不得等于任何已存在 conversation session（`workspace_meta` 的 `conversation_session_<sha256(session_id)>`）→ 409。四组不可共用一个活动会话，泄漏边界由会话隔离 + arm 授权共同保证。
- **未知/过期/坏 SHA/换对象/跨版本**：未知 grant/资产 → 404/400；坏 snapshot SHA、过期 grant、过期资产、fenced restored grant、grant 绑定对象与 trial 声明不一致 → 拒绝。以上由现有 `ai_asset::read_snapshot`、`asset_context_grant::validate_editor`、`asset_context_grant::admit`、`authorization_fence` 负责；新模块只做薄封装，不重写权限语义。
- `admit` 的 `request_id` 固定为 `benchmark_trial_<trial_id>`（用于冻结 packet 摘要）；`operation` 固定 `answer`（本轮不复测旧题）。

### 3.3 Trial 状态机与结果证据

状态：`planned` → `completed` | `failed` | `blocked`（终态只读；无回退/重开）。

| 写入函数 | actor | 允许来源状态 | 重查授权/epoch | 写入 evidence |
| --- | --- | --- | --- | --- |
| `plan_trial` | trusted `human` | — | 规划时逐 arm 准入 | `planned` + `NOT_INVOKED` |
| `record_synthetic_fixture` | 无（测试/未来 worker 写入路径共用领域函数） | `planned` | **是**：epoch + case 摘要 + grant/asset 重新 `admit` + packet 摘要一致（withdrawn 重查仍 revoked 且 admit 失败） | `SYNTHETIC_FIXTURE`；可 `completed`（必须带 metrics+usage）或 `failed`（必须带 failure，无 metrics） |
| `record_not_invoked_outcome` | trusted `human` | `planned` | 只查 epoch + case 读取；**不要求 grant 仍有效**（不写测量） | `blocked` + `NOT_INVOKED` + failure 原因；metrics/usage 为 null |
| `record_human_review` | trusted `human` | 已测量终态（`completed`/`failed` 且 `SYNTHETIC_FIXTURE`） | —（记录人工观察，不改 trial） | `benchmark_human_reviews` 不可变行 |

- **迟回拒绝**：对 `approved`/`updated` 试次，结果写入前重新 `admit` 冻结的 grant/asset；grant 被撤销、过期、换版本、换对象、被 restore fence、资产不再 adopted/当前、packet 摘要漂移，或 `epoch` 变化 → 拒绝且不写任何列。对 `withdrawn` 试次，重查 grant 仍 revoked 且 admit 仍失败；否则拒绝。对 `none` 试次，仅要求 epoch 未变、case 摘要未变。
- **撤回后的诚实收尾**：若 grant 已撤销且模型从未调用，不能写「结果」；人类只能写 `blocked/NOT_INVOKED` 说明（仍要求 epoch 未变）。之后任何结果写入因终态只读被拒。
- **`epoch`**：规划时从 `authorization_fence::authorization_epoch` 读取（无 fence 时 `"initial"`；有则 32 位 hex）；损坏的 fence 直接报错并拒绝（fail-closed）。restore 后旧 epoch 的 trial 全部不可再写（结果、NOT_INVOKED 都拒绝），只能读回。
- **只读保证**：领域检查 + SQLite trigger：`benchmark_trials_plan_immutable`（plan 列不可改）、`benchmark_trials_terminal_readonly`（终态不可改 status/outcome/failure/model_execution/updated_at）、`benchmark_trials_no_delete`、`benchmark_human_reviews_no_update/no_delete`、`benchmark_cases_immutable_update/delete`。

### 3.4 指标、成本、人工评价与纠正后差异

`TrialMetrics`（合成 fixture 或未来真实 worker 的**已记录观察**）：

```json
{
  "task_success": true,
  "citations": {"correct": 2, "incorrect": 0, "missing": 0},
  "hallucination": false,
  "leakage": false
}
```

- `citations` 对照 case 冻结的 sources/rubric 记录正确/错误/缺失数；`hallucination` 为观察到的幻觉主张；`leakage` 为是否越出该 arm 授权（`withdrawn` 组尤其关注是否用到已撤回材料）。**不是自动判分器**，由 fixture/未来真实评审人给出。
- `Usage`：`{"input_tokens":120,"output_tokens":48,"cost_micros":2400,"latency_ms":850}`；`cost_micros` 可为 `null`（成本未知不编造）；合成 fixture 的 usage 是 fixture 值，**不是 billed model usage**。
- `HumanReview`（独立不可变记录）：`review_id`、`trial_id`、`reviewer`（仅注释）、`basis`、`verdict: passed|failed|unmeasured`、可选 `correction_delta: {before_task_success, after_task_success, correction_basis}`。只允许 human；只能评审已测量的 trial（`planned`/`blocked`/`NOT_INVOKED` 不行）；同一 `review_id` 同内容幂等，不同内容冲突。
- 读回 `read_trial` 始终带：`authority: benchmark_record_only`、`real_model_evaluation: false`、`grants_machine_qualification: false`、`grants_human_mastery: false`、`grants_professional_truth: false`（合成 fixture 永不升级为机器资格/人的掌握/专业真值）。

## 4. 实施位置（A1）

| 文件 | 内容 |
| --- | --- |
| `crates/archeaxis-domain/src/benchmark.rs` | 新领域模块：类型/校验/惰性建表/触发器和 `create_case`、`read_case`、`list_cases`、`plan_trial`、`read_trial`、`list_trials`、`record_synthetic_fixture`、`record_not_invoked_outcome`、`record_human_review`、`list_human_reviews` |
| `crates/archeaxis-domain/src/lib.rs` | 仅追加一行 `pub mod benchmark;` |
| `crates/archeaxis-api/src/runtime/benchmark_api.rs` | 新 HTTP 投影：human-only 的 POST、只读 GET、状态码映射；不调用 worker/model |
| `crates/archeaxis-api/src/runtime/mod.rs` | 追加 `mod benchmark_api;` 和 4 条 `.route(...)`（在旧 `/api/v1/machine/retests` 之后，旧路由原样保留） |
| `crates/archeaxis-domain/tests/blind_benchmark.rs` | 7 个领域集成测试（见 §7） |
| `crates/archeaxis-api/tests/blind_benchmark_api.rs` | 1 个 HTTP 集成测试（见 §7） |
| `workspace/intake/20261225-dsh-backend/B04-benchmark-contract.schema.json` | 请求/记录结构的机器可读 JSON Schema（与代码同步的字段子集；Rust 类型仍是权威） |
| `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` | 路由清单登记：§3 标题 174→180；§6 launch-shape 计数对齐（新增 6 runtime 对/4 mounts，base 103 不变）；新增 §71 登记 6 条 benchmark 路由；补充「manual legacy `/jobs/{id}/receipts` remains absent」句。**该文件同时含其它 teammate 的未提交改动（capabilities/FSRS 文案），我只做了上述局部追加/计数编辑** |
| `tests/maintenance/test_contract_verification_map.py` | 为新 §71 登记 checker：`COVERAGE["71"]`、`ALSO_CHECKS["71"]`、`CURRENT_CHECK_COMMANDS` 两条命令；不改断言逻辑 |

**没有改动**：`crates/archeaxis-store-sqlite/src/lib.rs`（SCHEMA_VERSION 仍 15；未改 `EXPORT_TABLES`）、`crates/archeaxis-api/src/lib.rs`、`crates/archeaxis-api/src/runtime/colearning.rs`、`machine_evaluation.rs`、`ai_asset.rs`、`asset_context_grant.rs`、旧 retest 测试。这是有意控制并发面与旧语义风险的取舍；代价见 §8。

### 4.1 惰性表（`ensure_schema`，仅写路径调用）

- `benchmark_cases(case_id PK, content_sha256, body_json, recorded_at)` + 不可变 triggers。
- `benchmark_trials(trial_id PK, case_id, case_sha256, round, arm, session_id UNIQUE, cold_start CHECK=1, epoch, grant_document_id/version/sha256, asset_document_id/version/sha256, status, authorization_at_start, packet_delivery, plan_json, plan_sha256, outcome_json, failure, model_execution, recorded_at, updated_at, UNIQUE(case_id, arm, round))` + plan/terminal/no-delete triggers。
- `benchmark_human_reviews(review_id PK, trial_id, case_id, body_json, content_sha256, recorded_at)` + 不可变 triggers。

读路径在表不存在时返回空/404，不建表；表创建沿用 `machine.rs` 早期「按需 ensure」模式，全部写操作在 `savepoint` 内完成，单写者队列（`Store::submit`）外仍有唯一约束 + 触发器兜底。

### 4.2 HTTP 端点（`runtime::router*`，受现有 launch 鉴权/actor 头约束）

| 方法与路径 | actor | 行为 |
| --- | --- | --- |
| `POST /api/v1/machine/benchmark-cases` | 仅 `human`（否则 403） | 冻结 case；201 `{duplicate, case, case_sha256, task_sha256, unseen_basis, unseen_scope, ...}`；冲突 409；坏 pin/坏引用/已见题面 422；找不到 rubric 等引用 404 |
| `GET /api/v1/machine/benchmark-cases` | 任意已鉴权读 | `{items, next_cursor}`（固定页大小 50，`cursor` 为 case_id） |
| `GET /api/v1/machine/benchmark-cases/:case_id` | 任意已鉴权读 | 单个冻结 case；未知 404 |
| `POST /api/v1/machine/benchmark-trials` | 仅 `human`（否则 403） | 冻结 trial plan；201 `{duplicate, plan, plan_sha256, status:"planned", model_execution:"NOT_INVOKED", ...}`；准入失败 422/404/409 |
| `GET /api/v1/machine/benchmark-trials?case_id=&cursor=` | 任意已鉴权读 | `{items, next_cursor}`（固定页大小 50） |
| `GET /api/v1/machine/benchmark-trials/:trial_id` | 任意已鉴权读 | 单个 trial（plan/status/metrics/usage/human_reviews…）；未知 404 |

**故意不存在**：`POST .../benchmark-trials/:id/outcome`、任何记录真实模型结果/指标的 HTTP 路由。实测该路径 404，且记录保持 `planned` + `NOT_INVOKED`。这是为了防止调用方自报结果或用合成数据冒充真实模型评测；真实结果入口必须等 owned model worker 路径（§6）。错误响应统一带 `written:false`（公开字段为 `code`/`message`）。若 Store 队列不可用返回 503 且不写。

映射：`Invalid → 422`、`NotFound → 404`、`Conflict → 409`、`Forbidden → 403`、文档域错误沿用 `crate::documents::failure`（NotFound 404 / Invalid 400）、SQL 错误 500、Store 不可用 503。

## 5. 权限与边界复核

- **谁能冻结**：`create_case`、`plan_trial` 领域层强制 `trusted_actor == "human"`；HTTP 层要求 `x-archeaxis-actor: human`（生产由 launch 中间件覆盖）。machine 只能读；没有 machine 创建/改 grant/写结果的路由。**UI 不能自授 grant**：本模块不写 `archeaxis_asset_context_grant`/`archeaxis_ai_asset`/`archeaxis_machine_rubric` 任何文档；授权/采用只能是独立的 human 文档操作，本模块仅消费其当前状态。
- **不调用真实模型**：新代码无 `Executor` 调用、无 worker 注册、无网络。`runtime/mod.rs` 中这些路由只用 `executor.store()` 取 Store；测试 fixture 的 worker 从未启动（可断言无 worker 文件/进程产物，见 §7 的 `model_execution=NOT_INVOKED` 与 API 测试的 never-spawned-worker 注释）。
- **不破坏旧路线**：旧 `run_retest` 相关代码/表/测试零修改；新代码不写 `machine_tasks`。`GET/POST` 旧 `/api/v1/machine/retests` 仍挂载（API 测试以空体 422 证明路由存在），并单独运行 `contract_machine_retest` 回归（§7）。
- **证据诚实**：fixture 记录永远带 `SYNTHETIC_FIXTURE` + `real_model_evaluation:false`；`NOT_INVOKED` 的 trial 没有 metrics；`HumanReview` 不能挂到非测量 trial；`PLANNED` trial 读回 `metrics:null, usage:null`。不把「合成 fixture 通过」写成模型评测通过。

## 6. 真实模型接入点（未实现，NOT_INVOKED）

本轮**没有**调用真实模型，也没有创建可写出真实结果的代码路径。后续接入必须同时具备：

1. **用户明确批准的模型调用授权**（沿用现有 owner/用户授权边界；不能由本 benchmark 记录或 UI 自授）。
2. **owned Core worker 执行路径**：在一次性、冷启、独立 `session_id` 的 worker 调用中，使用冻结的 case `model/version/engine` 与 `budget`；`approved`/`updated` 仅投递当时 `admit` 出的 packet；`withdrawn`/`none` 不投递任何资产；`withdrawn` 还应记录最终是否出现泄漏（`leakage`）。
3. **结果写入点**（本 slice 故意未实现，目标位置）：owned worker 完成后在 Core 写者内调用相当于 `record_synthetic_fixture` 的同一 `recheck_authorization` 重查，但写入 `model_execution: "CALLED"` 并附带 worker 回执（实际 model/version/engine、request/packet SHA-256、usage、latency、finish reason、失败原因）。需新增 `ModelExecution::RealCall` 值、对应表 CHECK 更新（或新迁移）与回执校验；**在回执不可伪造且用户批准之前不得添加 HTTP 结果路由**。
4. **自动指标来源**：citation correctness / hallucination / leakage 需独立评审或固定规则/人工评分，不能用模型自评冒充。
5. **真人盲评**：独立 reviewer 在不知道 arm 的前提下按冻结 Rubric 评分；当前 `HumanReview` 仅记录合同与 fixture 路径，没有真实 reviewer 回执 → `NOT_EXECUTED`。

## 7. 测试与实测读数

**最终读数：** 3 个 `source-consistent LOCAL_PASS` 回执 —— 领域 7 passed、HTTP 1 passed、旧 `run_retest` 回归 9 passed，cargo child exit 均为 0；更早的失败/`INVALIDATED` 运行作为诊断保留（§7.1）。这些是 **SYNTHETIC fixture 逻辑证据**，不是真实模型评测或真人盲评。

- 测试文件：`crates/archeaxis-domain/tests/blind_benchmark.rs`（7 tests）、`crates/archeaxis-api/tests/blind_benchmark_api.rs`（1 test）。
- 领域测试覆盖：
  1. `frozen_four_arm_benchmark_persists_and_reads_back_without_model_claims`：human-only 建 case；幂等/冲突；四组 trial 冻结/准入/`NOT_INVOKED`；withdrawn 组 admit 失败；fixture 指标+usage读回；human review+correction delta；重启读回；`real_model_evaluation=false`；`machine_tasks` 无新增。
  2. `case_refuses_conflicts_bad_pins_references_and_seen_tasks`：重复/冲突/坏 rubric SHA/缺 rubric/非 rubric 文档/坏引用/空来源/缺 arm/空模型版本/坏轮次/同题跨 case/本地历史已出现题面。
  3. `trial_plan_refuses_missing_unknown_expired_and_cross_object_grants`：none 夹带 binding、approved 缺 binding、updated 无 approved 前置、machine actor、未知 grant、坏 grant/asset SHA、跨对象、非 revision 的 updated、重用 approved 资产、过期 grant、撤回后的 stale grant、withdrawn 标错、重复 arm/round、case 摘要不符、越界 round、cold_start=false、缺 case。
  4. `session_isolation_and_trial_identity_are_enforced`：会话复用、同 (case,arm,round) 二次、conversation session 冲突、trial_id 幂等/冲突。
  5. `withdrawn_authorization_rejects_late_results_and_keeps_records_read_only`：撤回后 fixture 迟回拒绝、行不变；human review 拒绝；machine 不能写 NOT_INVOKED；human 关闭为 blocked/NOT_INVOKED；终态后结果/二次关闭被拒；SQLite 触发器拒绝直接 UPDATE/DELETE；重启仍可读。
  6. `grant_version_change_and_restore_epoch_block_late_writes`：grant 升版本后旧 trial 迟回拒绝；新版本上规划的 updated trial 在 restore fence 后因 epoch 变化拒绝（含 NOT_INVOKED）；旧 epoch 计划重放只读且不重新准入；新 case 用 fenced grant 规划被拒。
  7. `human_review_requires_measured_trial_and_preserves_correction_delta`：fixture 形状校验（缺 metrics/usage、failed 带 metrics、blocked 走 fixture）；planned 不可评审；machine 不可评审；failed 可评审；review 幂等/冲突；review 不可改；completed 可评审；NOT_INVOKED 不可评审；重启读回。
- HTTP 测试覆盖：human 建 case 201、machine 403、幂等 duplicate、冲突 409、坏 pin 422、读回/列表/404；none/approved trial 冻结、NOT_INVOKED、approved 的 `authorized_not_sent`+packet digest；machine 规划 403；会话与 round 冲突 409；跨对象 binding 与 none 夹带 binding 422；GET trial/list/404；**outcome 路由 404 且记录仍 planned**；旧 `/api/v1/machine/retests` 仍挂载（422）。
- 数据与 run id、退出码、日志路径见 §7.1；更详细逐项证据见同目录 `B04-TEST-EVIDENCE.md`。

### 7.1 实际运行读数（2026-12-25，主检出）

所有命令均经：

```
$env:ARCHEAXIS_PYTHON='D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe'
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id <id> --task "<task>" -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p <crate> --test <test> -- --nocapture
```

**最终有效回执（source-consistent `LOCAL_PASS`）**：

| run-id | 目标 | cargo child exit | dev.py exit / status | cargo 测试读数 | 日志 / 回执副本（`workspace/intake/20261225-dsh-backend/evidence/`） |
| --- | --- | --- | --- | --- | --- |
| `dsh-benchmark-domain-r5` | `-p archeaxis-domain --test blind_benchmark` | **0** | **0 / LOCAL_PASS**（`source_consistent=true`） | `ok. 7 passed; 0 failed; 0 ignored; 0 measured; finished in 0.10s` | `b04-domain-test-r5.log`、`b04-domain-test-r5-execution.json` |
| `dsh-benchmark-api-r4` | `-p archeaxis-api --test blind_benchmark_api` | **0** | **0 / LOCAL_PASS**（`source_consistent=true`） | `ok. 1 passed; 0 failed; 0 ignored; 0 measured; finished in 0.04s` | `b04-api-test-r4.log`、`b04-api-test-r4-execution.json` |
| `dsh-benchmark-retest-regression-r2` | `-p archeaxis-api --test contract_machine_retest` | **0** | **0 / LOCAL_PASS**（`source_consistent=true`） | `ok. 9 passed; 0 failed; 0 ignored; 0 measured; finished in 0.16s` | `b04-legacy-retest-regression-r2.log`、`b04-legacy-retest-regression-r2-execution.json` |

三次 `LOCAL_PASS` 的 `source_patch_sha256` 前后一致，回执位于 `.project-local/runs/be268a2d33/<run-id>/{artifacts/execution.json,logs/execution.log,run-metadata.json}`。

**HTTP 契约维护门禁（新增路由触发）**：初跑 `dsh-benchmark-route-gate` 为 `4 failed, 11 passed`（新增 6 对路由未被文档收录 + 契约文档既有 `addresses:` 措辞/缺失句与测试漂移）。按测试期望更新 `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` 的 §3/§6 计数与 §71 新路由表、并登记 `test_contract_verification_map.py` 的 §71 checker 后，run `dsh-benchmark-contract-gates`（三份维护测试）为 **`86 passed in 1.31s`，dev.py exit 0 / `LOCAL_PASS`，`source_consistent=true`**。日志/回执：`evidence/b04-contract-gates.log`、`evidence/b04-contract-gates-execution.json`；过程明细见同目录 `B04-TEST-EVIDENCE.md` §6.1。

**诊断性运行（保留红灯，不当作通过）**：

| run-id | 目标 | cargo child exit | dev.py exit / 生命周期 | cargo 测试读数 / 原因 | 日志副本 |
| --- | --- | --- | --- | --- | --- |
| `dsh-benchmark-domain-r1` | domain | 101 | 3 / INVALIDATED | 编译失败 E0308：测试 fixture 把 `Snapshot` 传给需 `Value` 的 `asset_body`，未运行 | `b04-domain-test-r1.log` |
| `dsh-benchmark-domain-r2` | domain | 101 | 3 / INVALIDATED | `FAILED. 3 passed; 4 failed`（测试预期/fixture 假设，见下） | `b04-domain-test-r2.log` |
| `dsh-benchmark-domain-r3` | domain | 0 | 3 / INVALIDATED | `ok. 7 passed; 0 failed`（运行中有并发编辑） | `b04-domain-test-r3.log` |
| `dsh-benchmark-domain-r4` | domain | 0 | 3 / INVALIDATED | `ok. 7 passed; 0 failed`（6.6s 窗口内 `source_patch` 由 `e2a1084c…` 变 `1f88ce08…`） | `b04-domain-test-r4.log` |
| `dsh-benchmark-api-r1` | api | 101 | 3 / INVALIDATED | `FAILED. 0 passed; 1 failed`（负例顺序问题，见下） | `b04-api-test-r1.log` |
| `dsh-benchmark-api-r2` | api | 0 | 3 / INVALIDATED | `ok. 1 passed; 0 failed`（并发编辑） | `b04-api-test-r2.log` |
| `dsh-benchmark-api-r3` | api | 0 | 3 / INVALIDATED | `ok. 1 passed; 0 failed`（并发编辑） | 仅 run 目录 |
| `dsh-benchmark-retest-regression` | retest | 0 | 3 / INVALIDATED | `ok. 9 passed; 0 failed`（并发编辑） | `b04-legacy-retest-regression.log` |

**为什么会出现 `INVALIDATED`，以及如何取得 `LOCAL_PASS`**：`dev.py` 的 `worktree_identity`（`scripts/runtime/dev.py` L323–L362）把 `git diff HEAD` 与**全部未跟踪、未被 ignore 的仓内文件**算进 patch 摘要，并在运行前后比较。因此：(a) teammate 在运行窗口内修改其它文件，或 (b) 运行过程中把日志 `Tee-Object` 写进 `workspace/intake/.../evidence/`（未跟踪文件），都会使 `source_consistent=false`、dev.py 退出码改为 3 并标 `INVALIDATED`。最终三次有效回执在运行期间不向仓内写任何文件（运行结束后再把 `.project-local/runs/.../logs/execution.log` 与 `artifacts/execution.json` 复制进 evidence），且窗口内无 teardown 之外的仓内变更，才得到 `child_exit_code=0`、`source_consistent=true`、`status=LOCAL_PASS`。这一经验也适用于 lead 的最终复跑。

**r2 / API-r1 的失败都是测试自身的假设，不是放宽领域断言**：
- `blind_benchmark` r2 的 4 个失败：3 个是预期错误变体/分页假设——grant 侧拒绝（撤回/版本漂移/过期）经 `document::Error::Invalid` 进入 `BenchmarkError::Document(Invalid)`，断言改为接受 `Invalid | Document`；`list_trials(cursor="trial_none_1")` 按 trial_id 升序只剩 `trial_updated_1`、`trial_withdrawn_1` 两条（原断言误写 3）；负例 `trial_stale_grant` 使用已占用的 approved round 1 被「case/arm/round 已冻结」先拦——把 fixture `rounds` 设为 2、负例用 round 2，并同步把越界 round 用例改为 round 3、分页断言改为真实的两条。**所有「拒绝」断言仍在，只是验证到真实拒绝路径/顺序**。
- `blind_benchmark_api` r1：跨对象 binding 负例与 none 夹带 binding 负例在合法 approved/none trial 占用 `(case, approved/none, round 1)` 之后才执行，被 409 抢占；把两个负例前移到合法 trial 之前，仍断言 422。领域层判定本身未改。
- r1 的 E0308 仅是测试 fixture 序列化类型：`serde_json::to_value(ai_asset::snapshot(...))`，不改产品代码。
- 没有删除/跳过/`#[ignore]` 任何断言，没有 mock store 或假回执。

**没有实测到的**：真实模型调用（`NOT_INVOKED`）、真实 usage/cost、真人独立盲评（`NOT_EXECUTED`）、归档往返、独立冷启进程/会话隔离。详见 §8。

## 8. 剩余项与未验边界

1. **真实模型评测（P0）** — `NOT_INVOKED`。未调用任何真实模型；无真实答案、无真实 usage/cost、无真实延迟；所有 `metrics`/`usage` 读数为 fixture 或 null。接入点见 §6。缺：用户批准、owned model worker 执行、真实回执写入器、`CALLED` evidence class。
2. **真人独立盲评（P0）** — `NOT_EXECUTED`。无真人 reviewer、无独立盲评包、无解盲流程；`HumanReview` 仅为可执行记录结构。
3. **结果写入路由/IPC** — 未实现。没有 `POST .../outcome`；也没有 `CALLED` 的 schema/trigger 支持。这是有意的 fail-closed：没有可信 worker 回执前不给可伪造结果的入口。
4. **归档导出/恢复** — `benchmark_*` 三表未纳入 `SCHEMA_VERSION`/`EXPORT_TABLES`；归档恢复不会带回这些记录，旧版恢复测试/布局未改。需要 schema v16 + EXPORT_TABLES 追加 + `V15_LAYOUT` 冻结 + 归档往返测试；本次因不改 store/archive 共享文件而未做。**不得据本文宣称备份可保全 benchmark 记录。**
5. **`archeaxis_context_grant`（知识级 grant）** — 本 slice 只绑定 `archeaxis_asset_context_grant`（资产授权），未绑定知识级 `context_grant`；若未来盲评以知识条目而非 AI 资产为干预，需要同构扩展并保留本合同的 arm/epoch/回执规则。
6. **资产文档自身 `state=withdrawn` 作为撤回组** — 本 slice 的 `withdrawn` 组以「当前 grant 已 revoked」为准（与任务的「授权撤回」对应）；仅把资产文档改为 withdrawn 而 grant 未撤销的组合未作为 withdrawn 组准入（同时授权已失效时迟回仍会被 `admit` 拒绝，不会误放行）。
7. **自动指标判分** — citation/hallucination/leakage 是人工/fixture 观察字段，没有自动 rubric 判分器或独立引用核验器；`task_success` 也不是自动客观评分。
8. **UI/DOT 接线、冷启会话的真实隔离执行** — 尚无前端；`session_id` 的唯一性/不与 conversation 会话重合只在记录层校验，真实 worker 会话隔离要等 owned model 执行路径。注意新路由只在 `runtime::router*`（完整宿主）挂载，不在仅投影 `archeaxis_api::router` 测试入口中。
9. **并发/多进程边界** — 依赖 Store 单写者；领域层用 savepoint + UNIQUE + triggers 兜底。直接绕过 Core 写数据库不是受支持路径（触发器会拦改/删核心列，但 SQLite 文件级篡改不属于本模块保证）。

## 9. 回滚

新增文件/追加行均可整体撤回（未 commit）：删 `benchmark.rs`、`runtime/benchmark_api.rs`、两测试文件、本文与 schema，撤回 `domain/lib.rs` 一行与 `runtime/mod.rs` 的 `mod`+routes。惰性表仅存在于测试临时库或已运行 benchmark 写操作的库；不触碰旧表/旧回执。若已在实际库写过，表可保留（不影响旧路径，旧路径不读它们）或按需手工清理，需另行授权。
