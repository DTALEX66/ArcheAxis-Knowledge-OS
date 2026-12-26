# B04 未见任务盲评 — 测试与证据读数

- 日期：2026-12-25（Asia/Shanghai）
- 分支/基线：`work/aaos-dsh-backend-20261225` @ `77bb2f9fccc7c4b235f715d0e7543436c93d8ccd`（主检出，未 commit）
- 配套契约：[B04-BLIND-BENCHMARK-CONTRACT.md](B04-BLIND-BENCHMARK-CONTRACT.md)
- 证据级别：**SYNTHETIC 固定 fixture**（真实 Core/Store/SQLite/HTTP 路由），只证明冻结、授权准入、拒绝、迟回、只读与持久化逻辑；**不是真实模型评测，不是真人盲评**。真实模型调用 `NOT_INVOKED`。

## 0. 结论先行

| 项 | 读数 |
| --- | --- |
| 领域测试 `blind_benchmark`（最终，source-consistent） | **7 passed / 0 failed / 0 ignored**，cargo child exit **0**，dev.py **exit 0 / LOCAL_PASS**（run `dsh-benchmark-domain-r5`） |
| HTTP 测试 `blind_benchmark_api`（最终，source-consistent） | **1 passed / 0 failed / 0 ignored**，cargo child exit **0**，dev.py **exit 0 / LOCAL_PASS**（run `dsh-benchmark-api-r4`） |
| 旧 `run_retest` 回归 `contract_machine_retest`（source-consistent） | **9 passed / 0 failed / 0 ignored**，cargo child exit **0**，dev.py **exit 0 / LOCAL_PASS**（run `dsh-benchmark-retest-regression-r2`） |
| HTTP 契约维护门禁（新增路由触发） | **86 passed**（route inventory + number consistency + verification map 三文件），cargo/pytest child exit **0**，dev.py **exit 0 / LOCAL_PASS**（run `dsh-benchmark-contract-gates`） |
| 之前 run 的 `INVALIDATED` | 诊断运行（r1–r4、api-r1–r3、retest-r1）：并发 teammate 在运行窗口修改文件，或运行中把日志 Tee 写进仓内未跟踪 evidence 文件，使 `source_patch_sha256` 前后不同 → dev.py 退出 3 / `INVALIDATED`；`child_exit_code` 仍如实记录（见 §2）。**不是通过**，只作过程证据 |
| 真实模型/真人盲评 | 未执行（`NOT_INVOKED` / `NOT_EXECUTED`）；无真实指标、无真实 cost、无真实 reviewer |

## 1. 命令与环境

- 解释器：`ARCHEAXIS_PYTHON=D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`
- 统一入口：`python -B scripts/runtime/dev.py --run-id <id> --task "<task>" -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p <crate> --test <test> -- --nocapture`
- 共享 release 缓存：`.project-local/build/cargo`（`cargo_test.bat` 导入 MSVC 环境；offline/locked 不改依赖）。
- 日志副本目录：`workspace/intake/20261225-dsh-backend/evidence/`
- dev.py run 目录：`.project-local/runs/be268a2d33/<run-id>/`（`logs/execution.log`、`artifacts/execution.json`、`run-metadata.json`）

## 2. 运行记录（真实读数）

### 2.1 最终有效回执（source-consistent `LOCAL_PASS`）

| run-id | 目标 | cargo child exit | dev.py exit / status | `source_consistent` | cargo `test result` | 日志 / 回执副本 |
| --- | --- | --- | --- | --- | --- | --- |
| `dsh-benchmark-domain-r5` | `archeaxis-domain --test blind_benchmark` | **0** | **0 / LOCAL_PASS** | **true** | `ok. 7 passed; 0 failed; 0 ignored; 0 measured; finished in 0.10s` | `evidence/b04-domain-test-r5.log`、`evidence/b04-domain-test-r5-execution.json` |
| `dsh-benchmark-api-r4` | `archeaxis-api --test blind_benchmark_api` | **0** | **0 / LOCAL_PASS** | **true** | `ok. 1 passed; 0 failed; 0 ignored; 0 measured; finished in 0.04s` | `evidence/b04-api-test-r4.log`、`evidence/b04-api-test-r4-execution.json` |
| `dsh-benchmark-retest-regression-r2` | `archeaxis-api --test contract_machine_retest` | **0** | **0 / LOCAL_PASS** | **true** | `ok. 9 passed; 0 failed; 0 ignored; 0 measured; finished in 0.16s` | `evidence/b04-legacy-retest-regression-r2.log`、`evidence/b04-legacy-retest-regression-r2-execution.json` |
| `dsh-benchmark-contract-gates` | `--pytest tests/maintenance/test_contract_route_inventory.py tests/maintenance/test_contract_number_consistency.py tests/maintenance/test_contract_verification_map.py -q` | **0** | **0 / LOCAL_PASS** | **true** | `86 passed in 1.31s` | `evidence/b04-contract-gates.log`、`evidence/b04-contract-gates-execution.json` |

回执字段（读自 `.project-local/runs/be268a2d33/<id>/artifacts/execution.json`，副本已复制到 evidence）：三次均 `child_exit_code=0`、`source_consistent=true`、`status=LOCAL_PASS`、`exit_code=0`，且 `source_patch_sha256 == source_patch_sha256_after`。

### 2.2 诊断性运行（保留红灯/无效生命周期，不作为通过）

| run-id | 目标 | cargo child exit | dev.py exit / 生命周期 | cargo `test result` / 原因 | 日志副本 |
| --- | --- | --- | --- | --- | --- |
| `dsh-benchmark-domain-r1` | domain | 101 | 3 / INVALIDATED | 编译失败 E0308：测试 `asset_body(Some(Snapshot))` 需要 `Value`，未运行 | `evidence/b04-domain-test-r1.log` |
| `dsh-benchmark-domain-r2` | domain | 101 | 3 / INVALIDATED | `FAILED. 3 passed; 4 failed; 0 ignored; finished in 0.08s` | `evidence/b04-domain-test-r2.log` |
| `dsh-benchmark-domain-r3` | domain | 0 | 3 / INVALIDATED | `ok. 7 passed; 0 failed`（窗口内有并发编辑） | `evidence/b04-domain-test-r3.log` |
| `dsh-benchmark-domain-r4` | domain | 0 | 3 / INVALIDATED | `ok. 7 passed; 0 failed`（6.6s 窗口内 patch 由 `e2a1084c…` 变 `1f88ce08…`） | `evidence/b04-domain-test-r4.log` |
| `dsh-benchmark-api-r1` | api | 101 | 3 / INVALIDATED | `FAILED. 0 passed; 1 failed; 0 ignored; finished in 0.03s` | `evidence/b04-api-test-r1.log` |
| `dsh-benchmark-api-r2` | api | 0 | 3 / INVALIDATED | `ok. 1 passed; 0 failed`（并发编辑） | `evidence/b04-api-test-r2.log` |
| `dsh-benchmark-api-r3` | api | 0 | 3 / INVALIDATED | `ok. 1 passed; 0 failed`（并发编辑） | 仅 run 目录 |
| `dsh-benchmark-retest-regression` | retest | 0 | 3 / INVALIDATED | `ok. 9 passed; 0 failed`（并发编辑） | `evidence/b04-legacy-retest-regression.log` |

`INVALIDATED` 的成因（读源码 + 实测）：`dev.py` 的 `worktree_identity`（`scripts/runtime/dev.py` L323–L362）把 `git diff HEAD` 与**全部未跟踪、未被 ignore 的仓内文件**纳入 patch 摘要，并在运行前后比较（L1111–L1118、L1180–L1189）。因此 (a) teammate 在 6–32 秒窗口内修改其它文件，或 (b) 运行过程中用 `Tee-Object` 把日志写进 `workspace/intake/.../evidence/`（未跟踪文件）——都会让 `source_patch_sha256` 变化，dev.py 便退出 3 并标 `INVALIDATED`。（r4 的 before→after 变化就是 (a)+(b) 叠加。）最终 r5 / api-r4 / retest-r2 在运行期间不向仓内写文件，且窗口内没有其它改动，取得 `LOCAL_PASS`；日志在运行结束后才从 `.project-local/runs/.../logs/execution.log` 复制进 evidence。lead 在已提交/稳定树上复跑时应避免运行中写仓内未跟踪文件。

## 3. 负向/失败先例（红读数保留，不用弱化断言换绿）

- **r1 编译错误**：`crates/archeaxis-domain/tests/blind_benchmark.rs:208`，`asset_body(Some(ai_asset::snapshot(...)))` 期望 `Value`、实得 `Snapshot`。修复仅在测试 fixture：`serde_json::to_value(ai_asset::snapshot(...).unwrap())`；产品代码未改。
- **r2 领域 4 失败**（3 passed / 4 failed）：
  1. `frozen_four_arm_benchmark_persists_and_reads_back_without_model_claims` — `assertion left == right failed: left 2 right 3`：按 `trial_id > "trial_none_1"` 分页只余 `trial_updated_1`、`trial_withdrawn_1`（升序），测试原本误写 3。已改为断言 2 条并核对具体 ID。
  2. `trial_plan_refuses_missing_unknown_expired_and_cross_object_grants` — `Conflict("this benchmark case, arm and round already has a frozen trial")`：负例 `trial_stale_grant` 用了已被合法 `trial_approved_1` 占用的 `(case, approved, round 1)`，在授权校验前先被唯一约束拒绝。修复：fixture `rounds` 由 1 改 2，stale 负例用 round 2；越界 round 用例改 round 3。拒绝断言保留且现在走到了 grant 校验路径。
  3. `grant_version_change_and_restore_epoch_block_late_writes` — 得到 `Document(Invalid("AI asset reference is stale or hash differs"))` 而非 `Invalid`：grant 版本漂移是在 `ai_asset::read_snapshot` 里被拒；断言改为接受 `Invalid | Document(Invalid)`。
  4. `withdrawn_authorization_rejects_late_results_and_keeps_records_read_only` — 得到 `Document(Invalid("revoked asset grant cannot be reactivated"))`：撤回后校验旧 granted 快照时 `asset_context_grant::validate_editor` 的「revoked 不可复活」检查先拒绝；断言改为接受 `Invalid | Document(Invalid)`。
  - 另外把测试 fixture 里 `updated` 臂的 grant/asset 配对改为同一对象（`grant_v2` + `asset_v2`），使测试本身符合合同；领域代码未放宽。
- **API r1 失败**（0 passed / 1 failed）：`assertion left == right failed: 409 vs 422` — 跨对象 binding 与 none 夹带 binding 的负例放在合法 none/approved round-1 trial 之后，被 `(case, arm, round)` 已占用先拒为 409。修复：把负例前移到合法 trial 之前，仍断言 422。领域判定未改。

以上日志均保留在 `evidence/b04-*-r1/r2.log`；最终 r3/r4 与 api-r2、retest 通过。

## 4. 领域测试逐项（`crates/archeaxis-domain/tests/blind_benchmark.rs`，7 tests）

| 测试 | 证明点（最终通过） |
| --- | --- |
| `frozen_four_arm_benchmark_persists_and_reads_back_without_model_claims` | machine 不能建 case（`Forbidden`）；human 建 case 201/内容 SHA、四臂、`unseen_basis`、`real_model_evaluation=false`；相同重放 `duplicate:true`、改 title 冲突 `Conflict`、仅 1 行；`none`/`approved`/`updated`/`withdrawn` 四臂按序冻结并完成（`SYNTHETIC_FIXTURE`）；approved `authorized_not_sent`+packet digest+item_count≥1；updated 必须 `revises` approved 资产；withdrawn 绑定 revoked grant，`asset_context_grant::admit` 确实失败、`withheld`、无 material；metrics/citations/hallucination/leakage/usage(cost/latency) 读回；human review + correction delta；`f.reopen()` 后 case/4 trials/分页/列表一致；`machine_tasks` 仍 0 行（不触碰旧 retest 表）；`real_model_evaluation=false`、`grants_*=false` |
| `case_refuses_conflicts_bad_pins_references_and_seen_tasks` | 同 id 不同 body → `Conflict`；坏 rubric SHA → `Invalid`；不存在的 rubric → 错；非 rubric 文档 → `Invalid`；不存在 knowledge 来源 → 错；空来源/缺 arm/空模型版本/rounds=0 → `Invalid`；另一 case 同题面 → `Conflict`；题面已存在于 `machine_tasks`（`runtime.answer`）→ `Invalid`；count 仍 1（所有拒绝都未写入） |
| `trial_plan_refuses_missing_unknown_expired_and_cross_object_grants` | none 夹带 binding → `Invalid`；approved 缺 binding → `Invalid`；updated 无 approved 前置 → `Invalid`；machine 规划 → `Forbidden`；未知 grant → `Document`；坏 grant SHA → `Document`；坏 asset SHA → 错；跨对象 → `Invalid`；updated 用无关资产 → `Invalid`；updated 复用 approved 资产 → `Invalid`；撤回后旧 granted 快照（round 2）→ 拒绝；withdrawn 标错（granted）→ `Invalid`；当前 revoked 快照 withdrawn 臂 → 接受；重复 → 拒绝；case_sha 不符、round=3 越界、`cold_start=false` → `Invalid`；未知 case → `NotFound`；过期 grant（独立 fixture `NOW-1`）→ `Invalid|Document` |
| `session_isolation_and_trial_identity_are_enforced` | 另一 arm 复用同一 cold session → `Conflict`；同 `(case, arm, round)` 二次 → `Conflict`；会话 id 命中 `workspace_meta` 中 `conversation_session_<sha256>` → `Conflict`；同 payload 重放 → `duplicate:true` 且 `plan_sha256` 相同；同 trial id 不同 session → `Conflict`；count 仍 1 |
| `withdrawn_authorization_rejects_late_results_and_keeps_records_read_only` | 规划 approved 后撤 grant（v1→v2 revoked）；迟回 fixture → `Invalid|Document`；读回仍 `planned`/`NOT_INVOKED`/metrics+usage null/`plan_sha256` 与 `updated_at` 与规划时一致/无 reviews；planned 上 review → `Invalid`；machine 写 NOT_INVOKED → `Forbidden`；human 关闭 blocked+NOT_INVOKED（无 metrics）→ 成功；再写 fixture/二次关闭 → `Conflict`；直接 SQL `UPDATE` 终态/`UPDATE arm`/`UPDATE case`/`DELETE trial` 全被 SQLite trigger 拒绝；`reopen` 后 case/blocked 记录仍可读，binding 仍指向 grant v1/authorization_at_start=granted、`real_model_evaluation=false` |
| `grant_version_change_and_restore_epoch_block_late_writes` | grant 升到 v2（仍 granted，仅 basis 变）→ 旧 trial 迟回 `Invalid|Document`，仍 planned；用当前 grant_v2+asset_v2 的 updated trial 可规划；`install_after_restore` 后 epoch 变 32-hex → 该 trial 迟回 `Invalid`、NOT_INVOKED 关闭也 `Invalid`；新 case 用 fenced grant 规划 → `Invalid|Document`，trial 数仍 2；旧 epoch 冻结计划重放 `duplicate:true` 只读且不重新准入；列表两条仍 planned/epoch initial/metrics null |
| `human_review_requires_measured_trial_and_preserves_correction_delta` | 缺 metrics / 缺 usage / failed 带 metrics / blocked 走 fixture → `Invalid` 且 trial 仍 planned；planned 上 review → `Invalid`；machine review → `Forbidden`；failed fixture 可评审；review 幂等 `duplicate:true`；同 id 不同内容 → `Conflict`；直接 UPDATE review 被 trigger 拒绝；completed fixture 可评审；updated-arm NOT_INVOKED 不可评审；`reopen` 后 failed 记录、failure 文本、1 条 review+delta、completed 记录+1 条 review、blocked/NOT_INVOKED 0 条 review 全部读回；终态再写 → `Conflict` |

## 5. HTTP 测试逐项（`crates/archeaxis-api/tests/blind_benchmark_api.rs`，1 test）

真实 `archeaxis_api::runtime::router(executor)` + 真实 Store + HTTP `oneshot`；`Executor::open_routes` 的 worker 文件 `never-spawned-worker.py` 从不启动，无模型/无 worker 调用。

- machine POST case → **403** `written:false`；human POST case → **201**，`duplicate:false`，四臂、`unseen_scope`、`real_model_evaluation:false`；同 body 重放 → **201** `duplicate:true`；改 title → **409** `written:false`；坏 rubric SHA → **422**；GET case → 200 且 SHA 相同；GET cases 列表 1 条；GET 不存在 case → **404**。
- 跨对象 binding（grant 指 asset v1、trial 指 unrelated asset）→ **422**；none 夹带 binding → **422**（在占用 arm/round 之前验证）。
- human POST none trial → **201**：`planned`、`NOT_INVOKED`、`not_applicable`、`not_delivered`、无 material、`real_model_evaluation:false`、`grants_machine_qualification:false`。
- human POST approved trial → **201**：`granted`、`authorized_not_sent`、packet_sha256 64 hex、`item_count>=1`、仍 `planned`/`NOT_INVOKED`。
- machine POST trial → **403**；复用 cold session → **409**；同 `(case, arm, round)` 二次 → **409**。
- GET trial → 200 且 `plan_sha256` 一致、`status:planned`、`metrics:null`；GET trials?case_id=…（machine 读）→ 200、2 条；GET 不存在 trial → **404**。
- `POST /api/v1/machine/benchmark-trials/trial_api_approved/outcome` → **404**（故意无此路由）；随后 GET 仍 `planned`/`NOT_INVOKED`/`metrics:null`（HTTP 无法伪造结果或真实模型调用）。
- `POST /api/v1/machine/retests` 空体 → **422**（由旧 `RetestBody` 解析器拒绝，证明旧路由仍挂载，不是 unknown route 的 404）。

## 6. 旧 `run_retest` 回归

- 文件：`crates/archeaxis-api/tests/contract_machine_retest.rs`（当前工作树版本；**由 teammate `core-evidence` 并行加固**，非本任务修改）。
- 最终 source-consistent run `dsh-benchmark-retest-regression-r2`，`-p archeaxis-api --test contract_machine_retest -- --nocapture`：**9 passed; 0 failed; 0 ignored; finished in 0.16s**，cargo child exit 0，dev.py `LOCAL_PASS`（更早的 `dsh-benchmark-retest-regression` 亦 9 passed，但生命周期 INVALIDATED）。
- 本任务对旧 `run_retest` 相关源码/表/语义零修改（`git diff` 无 `colearning.rs`/`machine.rs`/旧 retest 测试的本次改动）。`blind_benchmark` 断言 `machine_tasks` 仍 0 行，证明新模块不写旧回执表。

## 6.1 HTTP 契约维护门禁（新增路由触发）

新增 6 条 runtime 路由（4 个路径）会改变 `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` 的公开路由清单，触发既有维护测试：

1. 初跑 `dsh-benchmark-route-gate`（`tests/maintenance/test_contract_route_inventory.py` + `test_contract_number_consistency.py`）：**4 failed, 11 passed**。其中 2 个直接由新路由引起（`test_every_served_route_is_documented`：新增 6 对未记录；`test_the_inventory_is_the_size_the_contract_claims`：`180 == 174` 失败）；另 2 个为文档/测试既有漂移在本次运行暴露：`test_the_contracts_route_counts_match_the_source` 与 `test_launch_shape_split_adds_up` 的正则要求 §6 表行使用 `addresses:` 措辞并包含 `"manual legacy \`/jobs/{id}/receipts\` remains absent"`，而 HEAD 文档写作 "method/path pairs" 且无该句（与 B04 无关，但只有在路由计数先通过后才会暴露到该断言）。
2. 更新（仅局部、可复核）：
   - 契约 §3 标题 `174 → 180`；§6 两行计数按测试期望格式对齐并更新为 `no-worker 105 addresses: 104 projection method/path pairs (88 unconditional mounts ...)`、`worker 180 addresses (103 base + 76 runtime pairs on 71 runtime mounts + one session-control pair)`；补上 manual legacy receipts absent 的句子；新增 **§71 B04 unseen-task blind benchmark records (2026-12-25)**，含 6 条 `| 263..268 | \`METHOD /path\` | ... |` 路由行 + 说明（只冻结/读回、无结果写入路由、真实模型 `NOT_INVOKED`，并给出两条 focused cargo 命令）。
   - `tests/maintenance/test_contract_verification_map.py`：`COVERAGE["71"]` 指向 `crates/archeaxis-api/tests/blind_benchmark_api.rs`；`ALSO_CHECKS["71"]` 加 `crates/archeaxis-domain/tests/blind_benchmark.rs` 与 `tests/maintenance/test_contract_route_inventory.py`；`CURRENT_CHECK_COMMANDS` 加两条命令。未改任何断言逻辑。
3. 更新后 `dsh-benchmark-route-gate-r3`（前两份）`15 passed in 1.18s`，`LOCAL_PASS`；`dsh-benchmark-contract-related` 曾因新 §71 未被 verification map 覆盖而 `1 failed, 73 passed`（已修）；最终合并三份运行 `dsh-benchmark-contract-gates`：**`86 passed in 1.31s`，dev.py exit 0 / LOCAL_PASS，`source_consistent=true`，child exit 0**。
4. 另外 `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` 在本任务开始前已被其它 teammate 修改（capabilities fail-closed、FSRS 三段式文案）。我只动了 §3 标题、§6 两行、§6 邻近一句、新增 §71，未碰他们的段落；`tests/maintenance/test_contract_verification_map.py` 由我新增登记。lead 合并时请留意该文档的并发修改。
5. 附件：`evidence/b04-contract-gates.log`、`evidence/b04-contract-gates-execution.json`。

## 7. 文件清单与 SHA-256（交付时点）

| 文件 | SHA-256 |
| --- | --- |
| `crates/archeaxis-domain/src/benchmark.rs` | `54db42ee0234d3ae8afb11ac2697893b541039f6c3301ec7e1fa4c833c8c6a78` |
| `crates/archeaxis-domain/tests/blind_benchmark.rs` | `12f4a21aa30a36b2cfa1f59e3273476649b3bfa804e1c395327cf29405d99e00` |
| `crates/archeaxis-domain/src/lib.rs`（+1 line） | `3f780d5cee4e649f0d5bcc0dc07815ec2130ba33807c3dedcecb78fec184623b` |
| `crates/archeaxis-api/src/runtime/benchmark_api.rs` | `0d84a84f24fdc09c6cf80cdddea6ba928503771ea15c53a828dffaa74225ef24` |
| `crates/archeaxis-api/src/runtime/mod.rs`（+20 lines） | `934383246c67ecab06eff6356850f997302c92ff9f14cf2e541f465b9bb7b434` |
| `crates/archeaxis-api/tests/blind_benchmark_api.rs` | `97fa0500728ad0b7a3f1586ac3b73ba628f07c8ed5f3cad7846e8e2a252f22a8` |
| `workspace/intake/20261225-dsh-backend/B04-BLIND-BENCHMARK-CONTRACT.md` | 以交付时 `Get-FileHash` 为准（本文档有后续微调；正文内部不承诺自身哈希） |
| `workspace/intake/20261225-dsh-backend/B04-benchmark-contract.schema.json` | `775a72a1e44122b5ddddf8634e818bb71a4c355011d7a2c621d82edd5c728f19`（`python -m json.tool` exit 0） |
| `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`（共享，含他人未提交改动） | `d3113e5e4c19ec92f512be97043e6b846298fb4ad8f08de3895a58cb6e7b980c`（仅本任务编辑后时点；之后若他人再改会不同） |
| `tests/maintenance/test_contract_verification_map.py` | `67c86000393a0f22d00c8a17e7d2bcda8fe8b0ca2c96463721d10d058f206182` |

未修改（共享文件/旧语义）：`crates/archeaxis-store-sqlite/src/lib.rs`（`SCHEMA_VERSION` 仍 15、`EXPORT_TABLES` 未变）、`crates/archeaxis-api/src/lib.rs`、`crates/archeaxis-api/src/runtime/colearning.rs`、`crates/archeaxis-domain/src/machine.rs`、`machine_evaluation.rs`、`ai_asset.rs`、`asset_context_grant.rs`、`context_grant.rs`、旧 retest 测试。`git diff --stat` 中本任务改动的共享文件：`crates/archeaxis-domain/src/lib.rs`（+1）、`crates/archeaxis-api/src/runtime/mod.rs`（+20）；另有为新增路由登记而改的 `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`（含他人并发改动）与 `tests/maintenance/test_contract_verification_map.py`（+登记，不改断言）。

## 8. 未验证 / 未执行（不得读成通过）

- 真实模型调用、真实答案、真实 usage/cost/latency：`NOT_INVOKED`（无 worker/模型/网络；`model_execution` 只有 `NOT_INVOKED`/`SYNTHETIC_FIXTURE`）。
- 真人独立盲评、解盲流程、`HumanReview` 的真实 reviewer 回执：`NOT_EXECUTED`（测试里的 reviewer 是 fixture 注释字符串）。
- 自动化 citation/hallucination/leakage 判分：未实现；这些字段目前是 fixture/未来人工观察值。
- 归档 export/restore 对 `benchmark_*` 表的保全：未实现（表未进 schema v16/EXPORT_TABLES；见合同 §8）。
- 结果写入 HTTP/IPC 与 `CALLED` evidence：未实现（没有 outcome 路由；实测 404）。
- 真实 worker 冷启会话隔离 / 四臂真实并发：未实现；本轮只验证记录层 session 唯一与 conversation 冲突。
- source-consistent 的 dev.py 生命周期回执：本轮未取得（均 `INVALIDATED`，`child_exit_code=0`）；由 lead 在稳定/已提交树复跑确认。
