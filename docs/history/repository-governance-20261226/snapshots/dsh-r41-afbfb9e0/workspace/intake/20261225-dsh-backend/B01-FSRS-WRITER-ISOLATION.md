# B01 FSRS 写者隔离回归测试与架构文档纠偏

- 任务：`task-3`（B01 FSRS 写者隔离回归测试与架构文档纠偏）
- 基线：`work/aaos-dsh-backend-20261225` @ `77bb2f9fccc7c4b235f715d0e7543436c93d8ccd`；主检出 `D:\All projects\ArcheAxis-Knowledge-OS`
- 执行者：`fsrs-isolation`（Agent Teams 团队成员）
- 记录日期：2026-12-25
- 范围声明：未 commit / push / stash / reset；未改 `crates/archeaxis-api/src/lib.rs`（核对后无需改码）；未动其他工作树；未改其他队友文件（`capabilities.rs`、`mobile/`、benchmark 等）。

## 结论

1. **已知风险「review 路由在 `with_store` / `record_review_with_state_and_answer` 回调内同步等待 FSRS 子进程并占用 writer」在现源码已不存在。** `record_stateful_review` 是显式三段式：
   - Phase 1（短 writer 读取，`lib.rs:1203-1237`）：`state.clone().submit_wait` 内只做访问校验、`latest_fsrs_state_json` 前态快照、取 `now`；随后释放 writer。
   - Phase 2（writer 外，`lib.rs:1239-1249`）：`SchedulerClient::from_env().and_then(|client| client.review(...))` 调 FSRS worker；单次等待上限 20 秒（`scheduler.rs:664-666`）。此阶段不持有 DB 写锁。
   - Phase 3（短 writer 事务，`lib.rs:1251-1289`）：`with_store` 内校验 `now`、**重查** `check_review_access`（`lib.rs:1264`）、调 `record_review_with_state_and_answer`（`lib.rs:1267`）写库；`InvalidParameterName` 的 `event_key conflict:` / `schedule basis conflict:` 映射为 `409`（`lib.rs:1285-1286`）。
   - 旧 `/learning/events` 带 `schedule_state` 的路径同样在进入 `with_store` 前取调度结果（`lib.rs:1325-1343`，`with_store` 在 `lib.rs:1365`）；只有不带 `schedule_state` 才是 `placeholder_ladder`。
   - `checked_review_schedule`（`lib.rs:912-940`）在 writer 内只做纯 SQL 的 `review_schedule_is_valid` 校验，不启动子进程。
2. **新增回归证据** `crates/archeaxis-api/tests/contract_review_writer_isolation.rs`：真实 `archeaxis-api` 进程 + loopback HTTP + 慢/闸门化 synthetic FSRS worker（`ARCHEAXIS_SCHEDULER_WORKER`），4 个测试通过（3 个行为断言 + 1 个 Store 级负对照）。
   - 慢 worker（3000 ms）期间，两个真实 canonical HTTP 写（knowledge item 201、import 202）分别 1.1511 ms / 2.914 ms，合计 4.0657 ms；review 全程 3.1242099 s，写完成早于 review 返回 3.0049289 s，review 最终 `schedule_authority=fsrs`。
   - 同前态并发两个 review（不同 `now` / 不同 `client_event_id`，worker 闸门保证两个 phase-1 快照都先完成）：恰好一个 `201`、一个 `409 schedule basis conflict: review state moved during scheduling`；历史 `count=1`，持久化 schedule 等于胜者回执，未丢/未覆盖。
   - 同 `client_event_id` 同载荷重放：`200`、`duplicate=true`，`event_id`/`next_review`/`schedule_state` 等与原回执相同，历史仍 `count=1`；同 key 改 `answer` 得到 `409 event_key conflict`，不新增事件。
3. **文档/注释纠偏**（4 个文件，见下）：删去“review 在 writer 内等 FSRS”的失实描述，补充三段式、basis 校验、冲突/重放/超时语义；未改动历史归档。
4. **已知限制**：见“残余风险与未验证项”。所有本地 run 因共享工作树在跑测期间被队友修改而被 `dev.py` 标为 `INVALIDATED`（exit 3），但每次 `child_exit_code=0`、测试断言真实通过；需求 lead 在提交后的集成态重跑，取 `LOCAL_PASS` 有效回执。

## 改动文件

| 文件 | 类型 | 内容 |
| --- | --- | --- |
| `crates/archeaxis-api/tests/contract_review_writer_isolation.rs` | 新增（751 行） | 真实二进制 HTTP 回归：慢 worker 不阻塞独立写；并发同前态一 201 一 409；重放原回执不重复计数；Store 级 writer 占用负对照。测试助手含 synthetic worker 脚本（支持 `ARCHEAXIS_TEST_FSRS_{DELAY_MS,GATE_DIR,GATE_TIMEOUT_MS,MARKER_DIR}`）。 |
| `crates/archeaxis-api/tests/contract_review_cost.rs` | 注释修改 | 删除“writer 被占用”的失实 header/尾注；保留原断言（`scheduled > baseline`、`scheduled >= 5ms`）与两次 launch 的 fsrs/unavailable 验证；明确本文件只量端到端成本，writer 隔离由新测试证明；补充并发/冲突/重放/超时语义。 |
| `docs/architecture/CURRENT_ARCHITECTURE.md` | 纠偏 | L40：三段式、basis 冲突 409、重放、unavailable；L42：`SchedulerClient::review` 20 秒上限、超时语义、旧 `/learning/events` 调度位置。 |
| `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` | 纠偏（lead 授权） | L646-687：FSRS 段不再称 writer 内等待；补充三段式与并发/冲突/重放/超时语义，保留原耗时表并注明是原合同读数、未重测。L243-246（lead 追加授权）：capability 记录不可读时改为 `enabled:false` + `enabled_known:false`（list 顶层同字段）、执行拒绝 `503 AAK-CAP-002` / `capability_state:"UNKNOWN"` / `retryable:true`、不计数进 `disabled`，不再写“回退 registration state”。 |
| `workspace/intake/20261225-dsh-backend/B01-FSRS-WRITER-ISOLATION.md` | 本证据文件 | — |
| `workspace/intake/20261225-dsh-backend/evidence/b01-*.log`、`b01-fsrs-writer-isolation-runs.json` | 证据 | 见下。 |

未改 `crates/archeaxis-api/src/lib.rs`：源码核对未发现需修根因；新回归测试在现源码直接通过（见读数）。

## 源码核对位置（当前工作树行号）

| 主题 | 位置 |
| --- | --- |
| 三段式入口 | `crates/archeaxis-api/src/lib.rs:1147` `record_stateful_review` |
| Phase 1 快照（`submit_wait`） | `lib.rs:1203-1237`（`latest_fsrs_state_json` 在 `lib.rs:1221`） |
| Phase 2 writer 外调度 | `lib.rs:1239-1249` |
| Phase 3 短事务 + 重查权限 + basis | `lib.rs:1251-1289`；`check_review_access` 重查在 `lib.rs:1264`；`record_review_with_state_and_answer` 在 `lib.rs:1267`；409 映射在 `lib.rs:1285-1286` |
| `checked_review_schedule`（纯校验，不拉起子进程） | `lib.rs:912-940` |
| 旧 `/learning/events` 调度在 writer 外 | `lib.rs:1298` 起；`lib.rs:1325-1343` 取调度，`with_store` 在 `lib.rs:1365` |
| 幂等 / basis guard / 校验 | `crates/archeaxis-domain/src/learning.rs:364`；已有 key 先于 basis 检查返回原回执：`learning.rs:423-428`；basis 检查：`learning.rs:438-447`；`review_schedule_is_valid`：`learning.rs:284` 与调用 `learning.rs:448-451`；`SCHEDULE_UNAVAILABLE=-2`：`learning.rs:110` |
| `latest_fsrs_state_json` | `learning.rs:268-281`（只选 `authority=fsrs` 的历史事件，unscheduled 不抹掉前态） |
| 适配器 20 秒上限 | `crates/archeaxis-application/src/scheduler.rs:664-666`；超时在 `scheduler.rs:771-775`；`ARCHEAXIS_SCHEDULER_WORKER` 选取在 `scheduler.rs:639-654` |
| worker 协议 | `services/python-workers/learning/worker_schedule.py:209-219`（单请求 stdin → 单行 JSON stdout；错误显式 `{"error":...}`）；响应状态字段定义在 `worker_schedule.py:169-206` |
| 单写者队列 / 锁 | `crates/archeaxis-store-sqlite/src/writer.rs:147-216`（`submit` 不等待满队列；`submit_wait` 等待；单线程串行） |

## 命令与读数

统一前置（每条命令都通过 CI venv 的 `python` 执行 `scripts/runtime/dev.py`，显式设置 `ARCHEAXIS_PYTHON`）：

```powershell
$python = 'D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe'
$env:ARCHEAXIS_PYTHON = $python
& $python -B scripts/runtime/dev.py --run-id <RUN> --task "<TASK>" -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked <ARGS> *> <LOG>
```

| Run ID | 测试参数（`cargo_test.bat test --release --offline --locked ...`） | `dev.py` 退出 | child 退出 | 状态 | 结果 | 证据日志（evidence/） |
| --- | --- | --- | --- | --- | --- | --- |
| `dsh-fsrs-iso-01` | `-p archeaxis-api --test contract_review_writer_isolation -- --nocapture` | 3 | 0 | INVALIDATED | 3 passed / 0 failed（3.25s） | `b01-isolation-01.log` |
| `dsh-fsrs-b01-02` | `-p archeaxis-api --test contract_review_writer_isolation --test contract_review_cost --test contract_schedule_authority -- --nocapture` | 3 | 0 | INVALIDATED | cost 1 passed（1.86s，fsrs 侧未 skip）；isolation 3 passed（3.27s）；authority 2 passed（0.09s） | `b01-review-tests-02.log` |
| `dsh-fsrs-b01-03` | `-p archeaxis-api --test contract_review_writer_isolation -- --nocapture` | 3 | 0 | INVALIDATED | 4 passed / 0 failed（3.26s，含负对照） | `b01-isolation-03.log` |
| `dsh-fsrs-b01-04` | `-p archeaxis-api --test contract_review_writer_isolation -- --nocapture` | 3 | 0 | INVALIDATED | 4 passed / 0 failed（3.21s，含测量读数） | `b01-isolation-04.log` |
| `dsh-fsrs-basis-05` | `-p archeaxis-domain --test learning_schedule_basis_guard -- --nocapture` | 3 | 0 | INVALIDATED | 2 passed / 0 failed（0.02s） | `b01-basis-guard-05.log` |
| `dsh-fsrs-failures-06` | `-p archeaxis-api --lib stateful_schedule_failures -- --nocapture` | 3 | 0 | INVALIDATED | 2 passed / 0 failed（0.74s，47 filtered out） | `b01-schedule-failures-06.log` |

说明：`dev.py` 在 run 结束时对比源码 fingerprint，6 个 run 的 `source_patch_sha256` 都在运行期间因**其他队友并发编辑**而变化（见 `evidence/b01-fsrs-writer-isolation-runs.json` 的 `patch_before`/`patch_after` 及 `.project-local/runs/be268a2d33/<run>/artifacts/execution.json`），因此按 `dev.py:1186-1190` 记为 `INVALIDATED`、返回 3；`child_exit_code` 均为 0，日志内测试真实通过。原始完整日志在 `.project-local/runs/be268a2d33/<run>/logs/execution.log`（sha256 已在 runs json 记录）。未把 exit 3 当作代码失败，也未把 INVALIDATED 说成有效 `LOCAL_PASS` 回执。

### 实测读数（run `dsh-fsrs-b01-04`，`--nocapture` 原样行）

```text
writer-isolation reading: worker_delay=3000ms review=3.1242099s knowledge_write=1.1511ms import_write=2.914ms writes_total=4.0657ms early_margin_before_review=3.0049289s
concurrent-review reading: winner=b conflict="schedule basis conflict: review state moved during scheduling" winner_next_review="2026-09-02T00:10:01+00:00" history_count=1
negative-control reading: queued_write_waited=900.205ms behind a 900ms occupied writer
```

- 隔离测试：synthetic worker 在写 `started-*.flag` 后 sleep 3000 ms；测试在 flag 出现后才发出两个独立 HTTP 写。knowledge item 返回 201、import 返回 202 且 `duplicate=false`（真实新写）；两写合计 4.07 ms，写完成早于 review 返回 3.00 s；review 返回 201、`duplicate=false`、`schedule_authority=fsrs`、`next_review=2026-09-02T00:10:00+00:00`、`schedule_state.state=learning`；历史 `count=1` 且 outcome 的 schedule/answer 与回执一致。断言阈值：`writes_elapsed < 1500ms`、`early_margin >= 1000ms`、`review_elapsed >= delay-250ms`。
- 并发测试：两个 worker 写 start flag 后停在 `release` 闸门，看到 2 个 flag 才放行；因此两个 phase-1 快照都发生在任一方 commit 之前（同空前态）。两请求 `now` 相差 1 秒、`client_event_id` 不同，故合成 due 分别是 `00:10:00` / `00:10:01`；放行后恰好一个 201、一个 409，胜者 `b` 的 due=`00:10:01`；历史 `count=1`，`events[0].event_id == winner.event_id`，outcome 的 `schedule.state == winner.schedule_state`，`last_review` 等于胜者 `now`。失去方未留下事件、未覆盖胜者。409 为纯文本 body，断言包含完整 `schedule basis conflict: review state moved during scheduling`。
- 重放测试：首写 201 → 同载荷重放 200 且 `duplicate=true`，`event_id/streak_after/next_review/next_review_days/schedule_authority/schedule_state` 逐字段等于原回执；历史 `count=1`。同 key 改 `answer` → 409 且含 `event_key conflict`，历史仍 `count=1`。
- 负对照（Store 级）：一个 `Store::submit` 回调占住 writer 900 ms，随后排队的 `submit` 实测等待 900.205 ms（断言 `>=700ms`）。这证明“写者被占用 → 排队写被延迟”的检测口径可红；旧路由级反例**未实按**（要恢复旧行为需临时改 `lib.rs`，会污染共享并发 run；由 lead 在提交后集成态重跑）。按测试规范标注为：路由级旧实现反例 = 构造上可红、未实按；检测器负对照 = 实按通过。

### 既有相关测试（run `dsh-fsrs-b01-02`）

- `contract_review_cost.rs`：1 passed；日志无 `skipping the fsrs half`，说明 `ARCHEAXIS_PYTHON` 可 `import fsrs`，fsrs 侧实际执行；断言 `scheduled > baseline` / `scheduled >= 5ms` 未降低。
- `contract_schedule_authority.rs`：2 passed（无可用解释器时 review 报 `unavailable` 且 `next_review=null`；legacy `/events` 无 `schedule_state` 报 `placeholder_ladder`）。
- `learning_schedule_basis_guard.rs`（domain）：2 passed（matching 记录、stale basis 拒绝且无第二事件、无 guard 调用者行为不变）。
- `archeaxis-api --lib stateful_schedule_failures`：2 passed（malformed/missing scheduler 保留 review 与 prior FSRS state 且重放不重调度；`client.review_with_timeout("{}", 700ms)` 超时后 review 记为 `unavailable`、总耗时 <3s、不占住事务并可继续下一条 review）。

## 静态/文档门禁读数（与本次改动相关的现有检查）

| 命令 | 退出 | 读数 | 日志 |
| --- | --- | --- | --- |
| `python -B scripts/check_language_boundaries.py` | 0 | passed：protocol major 1 一致，DB owner = crates/ only | `b01-language-boundaries.log` |
| `python -B scripts/check_path_conventions.py` | 0 | passed：15464/15489 owned，25 unowned 均有登记 | `b01-path-conventions.log` |
| `python -B scripts/check_architecture.py` | 1 | 8 issues，全部在未改动的既有文件（`scripts/maintenance/minimax_flash/verify_batch_rows.py:29`、`scripts/maintenance/verify_ui_authority.py:46,83`、`scripts/probes/aaos_document_tags_runtime.py:33,39`、`scripts/probes/aaos_ui_coverage.py:24`、`scripts/probes/stitch_ui_browser.py:27`）；不涉及本任务 4 个文件 | `b01-architecture-guard.log` |
| `python -B scripts/check_repository_conventions.py --source worktree` | 1 | 9 issues，全部在未改动文件（`workspace/intake/20261225-sideglass-authority/reference/{mp.css,optics.js,room.css}` CRLF；`docs/handoff/20261221-dot/...` 4 个 `.source` 与 `frontend/...` 2 个 LICENSE 缺末尾 LF）；不涉及本任务 4 个文件 | `b01-repository-conventions-worktree.log` |
| `python -B scripts/ci/check_document_authority.py` | 1 | 3 条既有 drift：`docs/current/AAOS-VISUAL-SOURCE-INDEX.json`、`AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json`、`AAOS-CAPABILITY-INTERFACE-PLACEMENT.json` 缺 document identity route；不涉及本任务文件 | `b01-document-authority.log` |

未运行全量 `lint`/全工作区测试/前端；`classify.py` 对本次路径给出 required gates：`static`、`lint`、`rust-vnext`、`ci-verdict`（`docs/architecture/CURRENT_ARCHITECTURE.md`、`docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` → `docs-mechanical`；两个测试 → `vnext-rust-core`）。其中上面的静态子检查已跑，其余门禁留待 lead 的集成态统一跑。

## 残余风险与未验证项（UNVERIFIED / 未实按）

1. **有效回执**：6 个 run 均因队友并发修改工作树而被 `dev.py` 标 `INVALIDATED`（exit 3；child exit 0、断言通过）。需 lead 在提交后的集成态重跑 `contract_review_writer_isolation`（及 `contract_review_cost`）以获得 `LOCAL_PASS` 有效 run。本文件不把当前结果称为有效回执。
2. **Tokio worker 线程阻塞（非 writer）**：`record_stateful_review` 在 async handler 中同步调用 `SchedulerClient::review`（`lib.rs:1248-1249`），旧 `/learning/events` 同样（`lib.rs:1336-1337`），最长 20 秒，未用 `spawn_blocking`。它不占 DB writer，但会占用一个 Tokio runtime worker 线程；本机 20 个逻辑核，单个慢 review 不影响其他 HTTP；若同时出现足够多慢 review 耗尽 runtime worker 线程，其他 HTTP 可能排队。未测试，属独立于本任务已知风险（writer 占用）的残余。
3. **重放仍付出调度成本**：Phase 2 在 Phase 3 的幂等检查之前执行，因此慢 worker 下重复 `client_event_id` 重放仍会跑一次 FSRS 子进程（不占 writer、不重复写库、最终返回原回执）。属延迟优化空间，不是正确性缺陷。
4. **路由级 20 s 超时未实按**：若要实测需一次 >20 s 的 HTTP 请求，成本高；超时分支已由 `lib.rs:1025-1067` 单元测试（自定义 700 ms timeout）实按通过，20 s 为 `SchedulerClient::review` 默认上限（`scheduler.rs:664-666`）。文档中 `unavailable`/`next_review:null`/`next_review_days:-2` 语义来自该单测 + `contract_schedule_authority`（未走真实 20 s 超时）。
5. **旧路由级反例未实按**：见上；未临时回退 `lib.rs` 以避免污染并行队友的编译与 run。
6. **其他同主题失实句**：已全 `docs/` grep `FSRS`/`writer`/`with_store`/`single-writer callback` 等；仅发现任务点名的 `CURRENT_ARCHITECTURE.md:40`、`contract_review_cost.rs` 注释与 `AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md:646-664`（均已在授权范围内修正）。历史归档未改、未扩查。
7. 全量测试、真实 FSRS 模型/真实学习效果、生产/安装态、Green、GitHub CI 均未在本任务验证，不外推。

## 文件摘要（SHA-256，写入本证据文件前）

```text
9ef28ba867b0cddc6abded8052625d442b72676350dee9ea965ef884ae74290d  crates/archeaxis-api/tests/contract_review_writer_isolation.rs
7cbf58627fadfb703f25a37aeefd2f7914e19d05105fa520ac10eeb1cb5502a2  crates/archeaxis-api/tests/contract_review_cost.rs
775a4ea962a3996c3279bf0a23fdad094b859fe7e64a05abaf10c4c9a7fa5ff0  docs/architecture/CURRENT_ARCHITECTURE.md
c8a8b74977c096bb0a6e2fd45214067675183a86ad9c4b6e22cfb91a9c4aaf4c  docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md
```

> 注：以上 4 个文件在 lead 合并/后续编辑前可能再次变化；以 `git diff` 与工作树现状为准。静态检查失败条目均不在本任务文件内。
