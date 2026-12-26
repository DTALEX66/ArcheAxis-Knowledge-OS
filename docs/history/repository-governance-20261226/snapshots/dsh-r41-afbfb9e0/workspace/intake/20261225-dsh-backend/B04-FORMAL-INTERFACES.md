# B04 正式接口与盲评备份恢复（task-9）

- 日期：2026-12-25（Asia/Shanghai）
- 分支/基线：`work/aaos-dsh-backend-20261225` @ `398a1eeb`（已合并 `6f32dc8b` SUP-045；含上一轮 B04 记录层提交）；本轮未 commit/push。
- 范围：把上一轮 BenchmarkCase/Trial 记录层补成正式 JSON Schema / OpenAPI / 有限 Tauri 命令 / 同源 DTO / 盲评记录备份恢复测试。
- 结论级别：**PARTIAL（接口与在线备份恢复已实现并实测；真实模型仍 NOT_INVOKED，真人盲评仍 NOT_EXECUTED，归档 export/restore 仍未包含 benchmark 表）**。
- 证据级别：Rust 测试是 SYNTHETIC fixture（真实 Store/HTTP/备份文件/维护恢复入口）；不是真实模型评测。原始日志只保存在 `.project-local/runs/be268a2d33/<run-id>/logs/execution.log`；本文件只写脱敏后的相对路径与读数。

## 1. 结论摘要

| 交付项 | 状态 | 位置 |
| --- | --- | --- |
| 正式 JSON Schema（BenchmarkCase / TrialPlanRequest / TrialPlan / HumanReview / FixtureOutcome + readback/page/error） | 已实现 | `packages/contracts/v1/benchmark.schema.json`（31 个 `$defs`）；正/负例 `packages/contracts/v1/examples/{positive,negative}/benchmark-*.json` |
| OpenAPI 4 路径 / 6 方法 + 请求/响应/错误 | 已实现 | `packages/contracts/v1/openapi-outline.yaml`（`/api/v1/machine/benchmark-cases`、`/api/v1/machine/benchmark-cases/{case_id}`、`/api/v1/machine/benchmark-trials`、`/api/v1/machine/benchmark-trials/{trial_id}`） |
| 有限 Tauri 命令（只读 + human 创建/规划） | 已实现（route 白名单/载荷单测） | `src-tauri/src/core_bridge.rs`：`Operation` + `route()` + `benchmark_routes` 单测；`packages/contracts/v1/core-command.schema.json` 同步 6 个名字 |
| 同源 DTO（TypeScript 类型 + 运行时校验器） | 已生成 | 生成器 `scripts/contracts/generate_benchmark_contract.py` → `packages/contracts/generated/benchmark-contract.ts`（`--check` 防漂移） |
| 盲评记录在线备份/恢复 | 已实测通过（无需改产品代码） | `crates/archeaxis-api/tests/benchmark_backup_restore.rs`（真实 HTTP backup + `--maintenance-restore` 到新 workspace + HTTP/领域读回与负向） |
| Rust/HTTP 输出 ↔ Schema 对齐测试 | 已实现 | `crates/archeaxis-api/tests/blind_benchmark_api.rs` 内的紧凑 Draft 2020-12 子集校验器，对真实 HTTP 响应/请求逐个 `$defs` 校验 |
| 真实模型 / 真人盲评 | **未执行** | `NOT_INVOKED` / `NOT_EXECUTED`；无 `CALLED` evidence，无 outcome 路由 |

合同侧门禁：`tests/contract/test_benchmark_contract.py`（schema/例子/OpenAPI/generator drift/Node TS 校验器/Tauri 命令三处一致）与 `tests/contract/test_contract_examples.py`（新增 11 正例 + 9 负例）均通过；`scripts/ci/check_vnext_contracts.py` exit 0；`scripts/ci/local_verify.py` 增 `benchmark-drift` 检查项。

## 2. 正式 JSON Schema

- 唯一 schema 源：`packages/contracts/v1/benchmark.schema.json`（`$id=https://archeaxis.local/contracts/v1/benchmark.schema.json`，Draft 2020-12）。
- `$defs`（31）：`Token`、`Sha256`、`SourceReference`、`RubricPin`、`ModelFreeze`、`Budget`、`Arm`、`BenchmarkCase`、`BenchmarkCaseReadback`、`BenchmarkCasePage`、`Snapshot`、`AssetBinding`、`SessionBinding`、`TrialPlanRequest`、`MaterialPacket`、`AuthorizationAtStart`、`PacketDelivery`、`TrialPlan`、`Citations`、`TrialMetrics`、`Usage`、`CorrectionDelta`、`ReviewVerdict`、`HumanReview`、`HumanReviewReadback`、`TrialStatus`、`ModelExecution`、`TrialReadback`、`TrialPage`、`FixtureOutcome`、`BenchmarkError`。根 `anyOf` 覆盖全部顶层请求/响应类型。
- 字段与约束以 `crates/archeaxis-domain/src/benchmark.rs` 的 serde 结构为准：所有对象 `additionalProperties:false`；`arms` 用 4 元 `prefixItems` 固定 `none/approved/withdrawn/updated`；`cold_start: const true`；`BenchmarkError` 为 `{code ∈ AAK-BENCH-001..006, message, written:false}`；`TrialReadback.real_model_evaluation`/`grants_*` 恒 `false`，`model_execution` 枚举只有 `NOT_INVOKED`/`SYNTHETIC_FIXTURE`；`FixtureOutcome.status` 只有 `completed`/`failed`。
- 正例（11）与负例（9）在 `packages/contracts/v1/examples/positive|negative/benchmark-*`，由 `tests/contract/test_contract_examples.py`（jsonschema `Draft202012Validator`）与 `tests/contract/test_benchmark_contract.py`（按定义名逐一验证）检查；负例覆盖未知字段、arms 顺序错误、坏 SHA、`cold_start:false`、version 0、`real_model_evaluation:true`、`model_execution:"CALLED"`、未知 verdict、`FixtureOutcome status:"blocked"`。
- Rust ↔ schema 一致性：`crates/archeaxis-api/tests/blind_benchmark_api.rs` 在真实 HTTP 测试末尾，用 `include_str!` 读入同一 schema 并对实际响应/已接受请求（`BenchmarkCase`、`BenchmarkCaseReadback`（含 `duplicate`）、`BenchmarkCasePage`、`TrialPlanRequest`、`TrialReadback`、`TrialPage`、`BenchmarkError`）逐个校验；该校验器只实现 schema 用到的关键字（含 `prefixItems`/`items:false`/`oneOf`/`anyOf`/`min*`/`max*` 与两条有界 `pattern`），完整语义仍以 Python `jsonschema` 为准。该校验在 `dsh-b04-api-r5`/`r6` 中实际通过。
- 上一轮 `workspace/intake/.../B04-benchmark-contract.schema.json` 仅保留为历史草案；正式来源是上面的 `packages/contracts/v1/benchmark.schema.json`。

## 3. OpenAPI

`packages/contracts/v1/openapi-outline.yaml` 新增（全部 `$ref: './benchmark.schema.json#/$defs/...'`，测试验证可解析）：

| operationId | 方法/路径 | 请求 | 成功响应 | 备注 |
| --- | --- | --- | --- | --- |
| `listBenchmarkCases` | `GET /api/v1/machine/benchmark-cases` | 可选 `cursor` query | `BenchmarkCasePage` | 固定 50 页；401/403/422/503 |
| `createBenchmarkCase` | `POST /api/v1/machine/benchmark-cases` | `BenchmarkCase` | `BenchmarkCaseReadback`（201） | `x-allowed-actor: human`；400/401/403/409/422/503 |
| `readBenchmarkCase` | `GET /api/v1/machine/benchmark-cases/{case_id}` | path `case_id` | `BenchmarkCaseReadback` | 401/403/404/422/503 |
| `listBenchmarkTrials` | `GET /api/v1/machine/benchmark-trials` | 可选 `case_id`、`cursor` | `TrialPage` | 401/403/422/503 |
| `planBenchmarkTrial` | `POST /api/v1/machine/benchmark-trials` | `TrialPlanRequest` | `TrialReadback`（201） | `x-allowed-actor: human`；`x-max-request-bytes: 8388608`；400/401/403/404/409/422/503 |
| `readBenchmarkTrial` | `GET /api/v1/machine/benchmark-trials/{trial_id}` | path `trial_id` | `TrialReadback` | 401/403/404/422/503 |

- 说明性文字明确：只冻结/读回，不调用 worker/model，不写结果；无 outcome 路由；提取器级 400/422 可能是纯文本，handler 级拒绝是 `BenchmarkError {written:false}`。
- `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` 的 §71 只更新了 benchmark 段落：补充正式 schema/OpenAPI/DTO/Tauri 命令/备份恢复测试与命令（未改公共 research 段与路由表计数；本任务没有新增路由对，仍是 6 对）。

## 4. 有限 Tauri 命令（`src-tauri/src/core_bridge.rs`）

在现有 `Operation` 有限枚举 / 固定 `route()` 映射中增量加入 6 个命令（无任意 URL/SQL、无结果写入）：

| Operation（snake_case） | 映射 | payload 规则 |
| --- | --- | --- |
| `BenchmarkCasesList`（`benchmark_cases_list`） | `GET /api/v1/machine/benchmark-cases` | 仅允许 `cursor`（可选、非 null 时须为 Core token：ASCII 字母数字/`_`/`-`/`.`，≤128，拒绝 `.`/`..`） |
| `BenchmarkCaseGet`（`benchmark_case_get`） | `GET /api/v1/machine/benchmark-cases/{case_id}` | 仅 `{case_id}` 单字段；token 校验 |
| `BenchmarkCaseCreate`（`benchmark_case_create`） | `POST /api/v1/machine/benchmark-cases` | 仅 `{body}` 且 body 为对象；Core 仍强制 human actor + 严格 `BenchmarkCase` |
| `BenchmarkTrialsList`（`benchmark_trials_list`） | `GET /api/v1/machine/benchmark-trials` | 仅 `case_id`/`cursor`（可选、非 null 时 token 校验） |
| `BenchmarkTrialGet`（`benchmark_trial_get`） | `GET /api/v1/machine/benchmark-trials/{trial_id}` | 仅 `{trial_id}` 单字段；token 校验 |
| `BenchmarkTrialPlan`（`benchmark_trial_plan`） | `POST /api/v1/machine/benchmark-trials` | 仅 `{body}` 且 body 为对象；Core 仍强制 human actor + 准入/`TrialPlanRequest` |

- 新增 `benchmark_id()` 与其它 id 校验并列（≤128、ASCII token、拒绝 `.`/`..`）；未知字段（`url`/`sql`/`limit`/额外 operation 字段）返回 `CORE_COMMAND_BENCHMARK_PAYLOAD_INVALID`；未知 operation 与非对象 payload 被 `Request` 反序列化拒绝；未新增任何 `benchmark_result_write`/outcome 操作。
- 单测 `core_bridge::benchmark_routes`（2 tests）在 `src-tauri/src/core_bridge.rs`：覆盖 7 个只读映射（含 null filter）、6 个 create/plan 正例与非法载荷、未知命令/非对象 payload、字节上限（8 MiB）/超时（30s）默认。
- 命令名同步：`packages/contracts/v1/core-command.schema.json` 的 `operation.enum` 追加 6 个；`scripts/contracts/generate_core_document.py` 重新生成 `frontend/src/api/generated/core-contract.ts`（diff 仅 `CoreOperation` 联合类型这一行；这是共享生成物，不是交互源/组件）。
- Tauri 运行方式（可复现）：本轮 Tauri crate 的依赖缓存位于 `.project-local/build/tauri`，使用维护批处理 `.project-local/tmp/run_tauri_benchmark_test.cmd` 通过 `dev.py` 调 `cargo_test.bat test --release --offline --locked --manifest-path src-tauri\Cargo.toml --bin ArcheAxis benchmark_routes`。该批处理把 `CARGO_HOME` 指到 `.project-local/cache/cargo`（否则外部 rsproxy 索引缓存缺少 `serde_json 1.0.157` 导致离线解析失败）、把 `ARCHEAXIS_CARGO_TARGET_DIR` 指到 `.project-local/build/tauri`，并用一个既有 run 的 `artifacts/frontend-dist` 作为 `build.rs` 的 frontendDist overlay（本轮未重建前端，也不验证前端资产）。**未在真实 Tauri 窗口/宿主中执行这 6 个命令**；只验证白名单映射、载荷拒绝、命令 schema/生成物一致。

## 5. 同源 DTO（TypeScript 类型 + 严格校验器）

- 生成器：`scripts/contracts/generate_benchmark_contract.py`（`--check` 可用于 CI/drift；与仓库 `generate_*_contract.py` 风格一致，局部 `#/$defs` 引用、输出含 schema SHA-256 头）。
- 输出：`packages/contracts/generated/benchmark-contract.ts`：`Token`/`BenchmarkCase`/`BenchmarkCaseReadback`/`BenchmarkCasePage`/`TrialPlanRequest`/`TrialPlan`/`TrialReadback`/`TrialPage`/`HumanReview`/`HumanReviewReadback`/`FixtureOutcome`/`BenchmarkError`/`Citations`/`TrialMetrics`/`Usage` 等全部 `$defs` 类型；`BenchmarkDtoByName`；`assertBenchmarkDto<T>(name, value)`（严格：未知字段拒绝、`const`/`enum`/`oneOf`/`anyOf`/`prefixItems`、数字/字符串/数组界、非 JSON 值拒绝、不归一化）。
- 使用方式（DOT/其它消费方）：
  ```ts
  import { assertBenchmarkDto, type BenchmarkCaseReadback, type TrialReadback } from "../../packages/contracts/generated/benchmark-contract";
  const one = assertBenchmarkDto<BenchmarkCaseReadback>("BenchmarkCaseReadback", responseBody);
  ```
- 测试：`tests/contract/test_benchmark_contract.py::test_generated_ts_validator_accepts_positive_and_rejects_negative_examples` 用 Node 24 原生 TypeScript type-stripping 实际加载生成文件，验证 11 个正例原样返回、9 个负例抛错；另有 generator `--check` 漂移检查。
- 未改 `frontend/src` 交互源；`frontend/src/api/generated/core-contract.ts` 是 `core-command.schema.json` 的重新生成（见 §4）。

## 6. 盲评记录备份/恢复

- 测试：`crates/archeaxis-api/tests/benchmark_backup_restore.rs`（1 test，真实运行时路由 + 真实 SQLite online backup + 真实 `archeaxis-api --maintenance-restore` 到**新** workspace，再由新 runtime router/HTTP 读回）。
- 流程：冻结 case（rounds=3）→ 规划 `approved`（round 1）、`none`、`approved`（round 2）→ 对 round 1 写 `SYNTHETIC_FIXTURE` 完成记录 + 人工 review（含 correction delta）→ 撤 grant → 用 revoked binding 规划 `withdrawn` → round 2 迟回被拒后 human 记为 `blocked/NOT_INVOKED` → `POST /api/v1/workspace/backups` 备份 → restore preview 正确 SHA 200、错 SHA/未知 backup 409 → `--maintenance-restore <new-db> <artifact>`（exit 0，`ok:true`,`verified:true`,`authorization_requires_new_grants:true`）→ 新 workspace HTTP 读回。
- 读回断言（实际通过）：case `case_sha256` 不变；4 条 trial 的 `plan`/`plan_sha256`/`status`/`model_execution`/`metrics`/`usage`/`human_reviews`/`failure` 完整保留（completed/SYNTHETIC_FIXTURE + metrics + usage + 1 条 review+delta；planned/NOT_INVOKED；blocked/NOT_INVOKED；withdrawn planned/revoked/withheld）；`real_model_evaluation:false`；`verify_restored_authorization(backup, restored)` 为 true；新 workspace 的 authorization epoch 为 32-hex；旧 trial 仍 `plan.epoch="initial"`。
- 负向（实际通过）：恢复后旧 epoch 的 `record_synthetic_fixture` 与 `record_not_invoked_outcome` 都被拒且 trial 仍 `planned`；SQLite 触发器随备份保留——恢复后直接 SQL 改终态 trial / 改 plan arm / 删 trial / 改 case / 改 human review 全部被拒（5/5）；备份中仍 granted 但未使用的 grant 被 restore fence 拒绝（新 trial 规划 422 `AAK-BENCH-001`）；在恢复后的 workspace 通过 `POST /api/v1/documents` 新建一份**新** human grant 后，approved 规划/完成在新的 epoch 下成功。原备份 artifact 字节在 restore 前后一致（不被改写）。
- 结论：现有 online backup 是整库 SQLite backup（含 benchmark 表、触发器与 grant 文档），restore 走 `restore_authorized`（新 fence/epoch）并完整保留盲评记录与迟回/只读语义；**本轮未发现需要修改产品代码的缺口**，测试即证据。
- 仍存在的缺口（不冒称）：`crates/archeaxis-archive` 的 `EXPORT_TABLES` / schema v16 归档导出仍未包含 `benchmark_*` 表；`SCHEMA_VERSION` 仍 15。**归档 JSONL export/restore 不是本轮在线备份，未包含 benchmark 记录**（需单独 schema 迁移与布局冻结）。

## 7. 测试读数（真实 cargo/pytest exit）

所有命令经 `ARCHEAXIS_PYTHON=<ci venv> python -B scripts/runtime/dev.py --run-id ... --task ... -- ...`；原始日志在 `.project-local/runs/be268a2d33/<run-id>/logs/execution.log`，回执在 `artifacts/execution.json`。

| run-id | 目标 | child exit | cargo/pytest 实际读数 | dev.py 生命周期 |
| --- | --- | --- | --- | --- |
| `dsh-b04-backup-r4` | `-p archeaxis-api --test benchmark_backup_restore` | 0 | `1 passed; 0 failed; 0 ignored; finished in 0.17s` | INVALIDATED（并发编辑） |
| `dsh-b04-backup-r5` | 同上（复跑） | 0 | `1 passed; 0 failed; 0 ignored; finished in 0.15s` | INVALIDATED（并发编辑） |
| `dsh-b04-api-r5` | `-p archeaxis-api --test blind_benchmark_api`（含 schema 校验） | 0 | `1 passed; 0 failed; 0 ignored; finished in 0.04s` | INVALIDATED |
| `dsh-b04-api-r6` | 同上（复跑） | 0 | `1 passed; 0 failed; 0 ignored; finished in 0.03s` | INVALIDATED |
| `dsh-b04-tauri-r2/r3/r4` | `cargo_test.bat test --release --offline --locked --manifest-path src-tauri\Cargo.toml --bin ArcheAxis benchmark_routes` | 0 | `2 passed; 0 failed; 0 ignored; 165 filtered out; finished in 0.00s` | INVALIDATED（r2 compile 21.0s / r3 19.4s / r4 19.4s，均并发编辑窗口） |
| `dsh-b04-contract-r6` | `--pytest tests/contract/test_benchmark_contract.py tests/contract/test_contract_examples.py -q` | 0 | `42 passed`（含 11 正例 + 9 负例 + OpenAPI/DTO/Node/Tauri 同步；0 failed） | INVALIDATED |
| `dsh-b04-domain-r6` | `-p archeaxis-domain --test blind_benchmark`（回归） | 0 | `7 passed; 0 failed; 0 ignored; finished in 0.12s` | INVALIDATED（并发编辑） |
| 直接 `python -B scripts/ci/check_vnext_contracts.py` | 契约结构/语言边界 + benchmark DTO drift | 0 | `contracts-vnext check passed ... protocol major 1` | — |
| `dsh-b04-contract-r7` | 三份 HTTP 契约维护门禁 | 1 | `3 failed, 84 passed`：失败均为**其它 teammate 进行中的改动**（`test_launch_shape_split_adds_up` 新路由计数；verification map 里 `tests/contract/test_reproducible_experiment_contract.py` 不存在；新章节未登记），route inventory（含 B04 6 对）本身通过 | — |

**关于 `INVALIDATED`**：本轮同工作树持续有多名 teammate 在改 `crates/archeaxis-api/src/lib.rs` / `runtime/mod.rs` / 新 experiment/extensions/contract 文件（`git status` 同时约 80+ 项变更）。`dev.py` 的 `worktree_identity` 把全部 tracked diff + 未跟踪非 ignore 文件算入运行前后摘要；上述每个 run 的 `source_patch_sha256` 前后不同，于是把 `child_exit_code` 保持为 0 但把 dev.py 退出码改为 3、生命周期标 `INVALIDATED`。**本轮没有取得 source-consistent 回执**；上述 cargo/pytest 子进程实际通过。lead 需在稳定/已提交树复跑确认（建议避免在运行窗口内写仓内文件，并等并发编辑停止）。

### 7.1 失败先例（红灯保留）

- `dsh-b04-backup-r1`：`crates/archeaxis-domain/src/experiment.rs:1180`（**其它 teammate 的未提交 WIP**）`rows.next().map_err` 编译失败（E0599），与本题无关；随后该 teammate 修好。
- `dsh-b04-backup-r2`：`crates/archeaxis-api` 编译失败于 **其它 teammate WIP**（`VaultMembersBody` 可见性 E0263）；随后修好。
- `dsh-b04-backup-r3`：本测试 2 个 E0373（`.submit()` 闭包需 `move`）——`record_human_review` 的 `review` 与 revoke grant 的 `grant_doc`；已修为 `move |conn|`，r4/r5 通过。
- `dsh-b04-tauri-r1`：`error: failed to select a version for serde_json = "=1.0.157"`（离线 rsproxy 索引缓存缺 1.0.157）→ 用 `.project-local/cache/cargo`（含 `index.crates.io` 元数据）并显式设置 `CARGO_HOME` 后 r2–r4 通过。
- `dsh-b04-contract-r1/r2`：本测试两处假设错误（`TrialReadback.model_execution` 是 `$ref` 需解引用；列表 GET 本来没有 404 只应要求带 path 参数的路由）；修正测试后 r3 起通过。
- `dsh-b04-contract-r4/r5`：`tests/contract/test_bulk_schema_matrix.py::test_schema_matrix_coverage_status_is_explicit` 缺 `benchmark.schema.json` 状态登记 → 已加；随后同一断言只剩**其它 teammate 新增**的 `extension-manifest.schema.json`、`reproducible-experiment.schema.json` 未登记（不是 benchmark）。
- 没有放宽任何既有断言；新增的 `tests/contract/test_contract_examples.py`、`test_bulk_schema_matrix.py`、`test_benchmark_contract.py` 均为追加。

## 8. 未完成 / 未验证

1. **真实模型调用**：仍 `NOT_INVOKED`；无真实答案、usage、cost、latency；`CALLED` 证据类与可信 worker 回执写入器未实现；仍无 outcome 路由。
2. **真人独立盲评**：`NOT_EXECUTED`；`HumanReview` 仅有合同/合成 fixture。
3. **归档（crates/archeaxis-archive）**：`EXPORT_TABLES`/schema v16 未纳入 `benchmark_*`（在线 backup/restore 已验证，但 JSONL export→restore 未保留 benchmark 记录）。
4. **Tauri 真实宿主**：只做了 `core_bridge` route 白名单/载荷单测与 schema/生成物同步；未在真实 Tauri 窗口或前端调用这 6 个命令；未改 DOT 前端交互/视觉。Tauri 测试运行使用了 `.project-local/tmp/run_tauri_benchmark_test.cmd` 的缓存 overlay（复用既有 run 的 frontend-dist 供 build.rs 使用），未重建/校验前端资产。
5. **source-consistent 回执**：本轮所有 run 均因并发编辑为 `INVALIDATED`（child exit 0）；需 lead 在稳定树复跑。
6. **`core-command.schema.json` 的 payload 级约束**：schema 对 `payload` 仍是通用对象，命令专属的字段白名单在 `core_bridge::route()` 中实现（未新增 per-operation payload JSON Schema）。
7. **Rust 侧 schema 校验器**：只实现 schema 使用的关键字子集与两条固定 pattern；完整 jsonschema 语义由 Python `jsonschema` + 例子覆盖。
8. 归档在线备份以外的其它恢复路径（旧版 archive JSONL、跨版本 schema 13/14 upgrade）未在新 benchmark 表上专门测试（schema 仍 15，benchmark 表惰性建表）。

## 9. 本轮改动文件

新增：
- `packages/contracts/v1/benchmark.schema.json`
- `packages/contracts/v1/examples/positive/benchmark-*.json`（11）、`packages/contracts/v1/examples/negative/benchmark-*.json`（9）
- `packages/contracts/generated/benchmark-contract.ts`
- `scripts/contracts/generate_benchmark_contract.py`
- `tests/contract/test_benchmark_contract.py`
- `crates/archeaxis-api/tests/benchmark_backup_restore.rs`

修改：
- `crates/archeaxis-api/src/runtime/benchmark_api.rs`（`Document(Invalid)` 等 admission 拒绝映射为 422/404/409，保持 `{code,message,written:false}`）
- `crates/archeaxis-api/tests/blind_benchmark_api.rs`（新增 schema 校验器 + 对真实 HTTP 输出/请求的校验）
- `src-tauri/src/core_bridge.rs`（6 个 `Operation` + `benchmark_id` + `route()` 分支 + `benchmark_routes` 单测）
- `packages/contracts/v1/core-command.schema.json`（+6 个 operation 名）
- `frontend/src/api/generated/core-contract.ts`（由 `generate_core_document.py` 重新生成，仅 `CoreOperation` 并集增加 6 项）
- `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`（仅 §71 benchmark 段落补充正式接口/Tauri/备份恢复说明）
- `tests/contract/test_contract_examples.py`（追加 benchmark 正/负例映射）
- `tests/contract/test_bulk_schema_matrix.py`（追加 `benchmark.schema.json` 覆盖状态）
- `scripts/ci/check_vnext_contracts.py`（追加 benchmark DTO drift 检查）
- `scripts/ci/local_verify.py`（追加 `benchmark-drift` 检查项）
- `crates/archeaxis-api/src/lib.rs`、`crates/archeaxis-api/src/runtime/mod.rs`、`crates/archeaxis-domain/src/lib.rs` 等**不是本轮改动**（是其它 teammate 的并发变更；本任务未触碰旧 retest）。

回滚：删除上述新增文件；恢复对应修改文件中本轮追加片段即可（未 commit，无数据库迁移；在线恢复测试只在临时目录创建备份/恢复 DB）。
