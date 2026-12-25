# B11 / B13 真实执行证据：Core 正式 Release、宿主构建阻断、七角色后端旅程

日期：2026-12-25，本地窗口约 22:45–23:00（Asia/Shanghai）。
工作树：仓库根主检出（仅项目内 `.project-local` 隔离目录），分支 `work/aaos-dsh-backend-20261225`，`HEAD 398a1eebf5f35746f8278dde959e25b583f0221b`（tree `4f9e3c7073c0d95c14fc2bc5d44d7c0995b01b24`）。
本页只记录本轮真实命令、退出码、产物哈希与边界；不替代活动指针、唯一执行记录或 Owner 验收。

## 结论

- **B11 只做到 Core 官方 release 构建 + 真实启动/健康/优雅关闭/重启读回**：构建 `LOCAL_PASS`（exit 0，`source_consistent=true`），产物 `.project-local/build/cargo/release/archeaxis-api.exe` 为 27,156,992 字节、SHA-256 `dc246d4bbe30ff892bc06e63be18cb214c4475b80f89272a35e7f784abef85fc`；真实进程冷启、`/api/v1/system/version` 200、错误 session 409、machine token 403、`/api/v1/system/shutdown` 202（draining）、进程退出码 0、同工作区重启后文档读回一致、第二次优雅退出 0。
- **B11 未完成**：前端生产构建因缺 `@radix-ui/react-select` 失败（`TS2307`）；Tauri 构建在 `beforeBuildCommand` 即失败（未进入 Rust 编译）；`src-tauri` 离线 `cargo test` 因锁定的 `serde_json =1.0.157` 不在离线缓存失败；**没有构建/启动新的原生宿主，没有便携装配、安装版、WebView2 冷启或宿主故障恢复读回**。旧的 `.project-local/build/tauri/release/ArcheAxis.exe`（2026-12-20，SHA-256 `aded03dc…`）不是本轮产物，未使用、未拼接、不计证据。
- **B13 七角色后端旅程已真实跑通**（`PASS_BACKEND_SYNTHETIC_WITH_GAPS`）：一个真实 release Core 进程 + 真实 HTTP + 真实 Core SQLite/worker，七个角色路径全部有实测读回，重启后 28/28 个基线探针完全一致。证据级别是 **`REAL_CORE_PROCESS_HTTP_SYNTHETIC_FIXTURES`**；机器回答/评审/评分为确定性合成夹具，不是模型、不是真人；**不是与 DOT 前端/原生同候选联动，不宣称七职业产品流程完成**。
- 本轮其他 Agent 同时在编辑工作树；多个后续 run 被 `dev.py` 记为 `INVALIDATED`（见下）。内层探针本身 PASS，但这意味着它们不是“稳定同树”资格收据。最终合并后应在静止树上重建并重跑（命令见末节）。

## B11 收据

### 1. Core release 构建（官方命令）

```
<ci-python> -B scripts/runtime/dev.py --run-id b11-core-release-1225 ^
  --task B11-core-release-20261225 --qualify-core-build --preserve-run -- ^
  "<repo>\scripts\ci\cargo_test.bat" build --release --locked --offline -p archeaxis-api
```

- 收据：`.project-local/runs/be268a2d33/b11-core-release-1225/artifacts/execution.json`；日志同 run 的 `logs/execution.log`。
- `status=LOCAL_PASS`，`exit_code=0`，`child_exit_code=0`，`source_consistent=true`，`dirty=true`，`source_patch_sha256=a89f59d8b757b9ab65f0b98a2f4a10b4e6b6410548e3fb44ac40b52c7aa00368`，`started_at=22:45:53`，`ended_at=22:46:01`。
- 日志结尾：`Finished release profile [optimized] target(s) in 0.13s`；这是 cargo 判定产物已是最新（未重新编译），不是重新全量编译。收据仍把本轮运行与输出哈希 `archeaxis.core-build/v1` 绑定。
- 产物：`.project-local/build/cargo/release/archeaxis-api.exe`，27,156,992 字节，SHA-256 `dc246d4bbe30ff892bc06e63be18cb214c4475b80f89272a35e7f784abef85fc`，mtime 2026-12-25 22:27:03。
- 后续并发编辑：22:49–22:53 其他 Agent 修改了 `crates/archeaxis-api/src/lib.rs`、`crates/archeaxis-api/src/runtime/mod.rs`、`crates/archeaxis-domain/src/lib.rs` 等文件；这些未进入上述二进制（哈希未变）。本轮的运行收据通过 `core_build_binding` 绑定该哈希，最终合并必须重编重跑。

### 2. Core 生命周期探针（真实进程）

脚本：`scripts/ci/core_release_lifecycle_probe.py`（新增；复用 `scripts/ci/real_core_grading_journey.py` 的 `Core` 启动器 + 读取真实 `session_id` 以调用优雅关闭）。

```
<ci-python> -B scripts/runtime/dev.py --run-id b11-core-lifecycle-1225 ^
  --task B11-core-lifecycle-20261225 --preserve-run -- ^
  <ci-python> -B scripts/ci/core_release_lifecycle_probe.py ^
  --core-exe .project-local/build/cargo/release/archeaxis-api.exe ^
  --workspace-dir .project-local/runs/be268a2d33/b11-core-lifecycle-1225/artifacts/workspace ^
  --python <ci-python> ^
  --receipt .project-local/runs/be268a2d33/b11-core-lifecycle-1225/artifacts/lifecycle-receipt.json
```

- 内外收据：`.../artifacts/lifecycle-receipt.json` + `.../artifacts/execution.json`。外层 `status=LOCAL_PASS`、`exit_code=0`、`source_consistent=true`、`source_patch_sha256=74fe099d…`。
- 实测结果（`PASS_SYNTHETIC_LIFECYCLE`）：
  - 空工作区冷启成功，读就绪行后 `/api/v1/system/version` → 200，`runtime=archeaxis-api`，`sqlite_version=3.51.3`；
  - `/api/v1/workspaces/info` → 200，`schema_version=15`，`sources/knowledge/learning_events=0`；
  - `POST /api/v1/system/shutdown` 错误 `session_id` → 409；machine token → 403；
  - 创建合成文档 → 201（`version=1`，`content_sha256=9e78f720…`），读回一致；
  - human launch token + 正确 `session_id` 调 `POST /api/v1/system/shutdown` → 202，`schema=archeaxis.session-shutdown/v1`，`state=draining`；Core 自行退出，退出码 **0**；
  - 同工作区重启 → 就绪，`/api/v1/system/version` → 200；文档读回与关闭前完全一致（`content_sha256=9e78f720…`）；
  - 再次优雅关闭 → 202 → 退出码 **0**。
- 带 `--build-receipt` 的复跑 `b11-core-lifecycle-1225b`：内层同样 `PASS_SYNTHETIC_LIFECYCLE` 且 `core_build_binding.artifact_matches_executed_binary=true`；但外层 run 因并发源码改动（patch `c4b5c59d…` → `730b84c7…`）被记为 `INVALIDATED`，不作为稳定同树资格收据。上面第一次 run 的外层 `LOCAL_PASS` 无 `core_build_binding` 字段；产物哈希与构建收据一致可由两份收据的 `core_exe.sha256` / `core_build.artifact.sha256` 直接核对。

### 3. 前端生产构建：阻断（真实失败）

- 第一次 run `b11-frontend-build-1225` 以裸 `npm` 启动，`dev.py` 子进程报 `WinError 2`（Windows 上 `npm` 是 `npm.cmd`/`npm.ps1`）；改用 `npm.cmd`。
- 正式尝试：

```
<ci-python> -B scripts/runtime/dev.py --run-id b11-frontend-build-1225b ^
  --task B11-frontend-build-20261225 --preserve-run -- npm.cmd --prefix frontend run build
```

- 日志：`.project-local/runs/be268a2d33/b11-frontend-build-1225b/logs/execution.log`；内层前端收据：`.project-local/runs/be268a2d33/1a9480e76ba1/artifacts/frontend-build.json`。
- 真实报错（不是猜测）：
  - `src/design-system/AaosSelect.tsx(2,30): error TS2307: Cannot find module '@radix-ui/react-select' or its corresponding type declarations.`
  - `src/design-system/AaosSelect.tsx(19,20): error TS7006: Parameter 'next' implicitly has an 'any' type.`
  - `[build-timing] frontend-typecheck: FAIL 27.590s`
- `frontend/node_modules/@radix-ui/react-select` 不存在；`frontend/package-lock.json` 有对应条目。按任务要求没有安装依赖、没有改 DOT 前端。
- 外层 `b11-frontend-build-1225b`：`child_exit_code=2`、`exit_code=3`、`status=INVALIDATED`（构建 27.6 秒期间 patch `18a855c6…` → `c75a2393…`，另有并发编辑）；内层 `frontend-build.json` 也为 `exit_code=2, source_consistent=false`。`typecheck` 阶段本身返回 1。缺依赖是独立、确定的阻断。

### 4. Tauri 原生宿主构建：阻断（真实失败）

```
<ci-python> -B scripts/runtime/dev.py --run-id b11-tauri-build-1225 ^
  --task B11-tauri-build-20261225 --preserve-run -- npm.cmd --prefix frontend run tauri -- build --no-bundle
```

- 日志：`.project-local/runs/be268a2d33/b11-tauri-build-1225/logs/execution.log`；外层 `execution.json`：`status=INVALIDATED`、`child_exit_code=2`、`source_patch_sha256` `c75a2393…` → `d007fc34…`。
- 真实过程：Tauri CLI 执行 `beforeBuildCommand 'npm --prefix ../frontend run build'` → 同一个 `TS2307 Cannot find module '@radix-ui/react-select'` → `beforeBuildCommand ... failed with exit code 2` → `[build-timing] tauri-with-bundle: FAIL 30.808s`。
- 结论：**Rust 宿主编译阶段尚未开始就失败**；没有新的 `ArcheAxis.exe`，没有宿主启动/冷启/故障恢复证据。内层前端 run 为 `.project-local/runs/be268a2d33/495376d2ee11/`。

### 5. 宿主 crate 离线测试：阻断（依赖解析）

```
<ci-python> -B scripts/runtime/dev.py --run-id b11-host-cargo-test-1225 ^
  --task B11-host-cargo-test-20261225 --preserve-run -- ^
  "<repo>\scripts\ci\cargo_test.bat" test --manifest-path src-tauri\Cargo.toml --locked --offline
```

（`ARCHEAXIS_CARGO_TARGET_DIR` 指向 `.project-local/build/tauri`。）

- 日志：`.project-local/runs/be268a2d33/b11-host-cargo-test-1225/logs/execution.log`；外层 `status=INVALIDATED`、`child_exit_code=101`、patch `be4eeb5e…` → `0e0430fa…`。
- 真实错误：`error: failed to select a version for the requirement serde_json = "=1.0.157" (locked to 1.0.157)`；候选只有 `1.0.151, 1.0.149, 1.0.145`；`location searched: rsproxy-sparse index (which is replacing registry crates-io)`；`required by package archeaxis-desktop v0.6.14 (.../src-tauri)`。
- 没有联网下载/改锁文件。该阻断与前端缺依赖相互独立；即使前端补齐，宿主离线构建仍需先解决该锁定依赖的缓存/来源。

### 6. 宿主静态契约测试（通过，但外层 run 被并发改动打断）

```
<ci-python> -B scripts/runtime/dev.py --run-id b11-tauri-contracts-1225b ^
  --task B11-host-contracts-20261225 --preserve-run --pytest ^
  tests/test_tauri_security_contract.py tests/test_tauri_frontend_build_contract.py tests/test_tauri_shell_authority.py
```

- 输出：`33 passed in 1.81s`（`test_tauri_security_contract.py` 9 项、`test_tauri_frontend_build_contract.py` 2 项、`test_tauri_shell_authority.py` 22 项）。
- 但 `b11-tauri-contracts-1225` 与 `-1225b` 外层 run 都因并发编辑被 `dev.py` 记为 `INVALIDATED`（`exit_code=3`）。这是**静态安全/构建合同测试通过**，不是原生构建、启动或安全运行验收。

## B13：七角色真实后端旅程

新增可重复驱动：`scripts/ci/seven_role_backend_journey.py`。它导入 `real_core_grading_journey.Core`，仅增加七个角色路径、`machine.answer` 确定性合成 worker、上下文授权与重启探针；运行在一个隔离 workspace、一个真实 Core 进程上。

```
<ci-python> -B scripts/runtime/dev.py --run-id b13-seven-role-1225b ^
  --task B13-seven-role-backend-20261225 --preserve-run -- ^
  <ci-python> -B scripts/ci/seven_role_backend_journey.py ^
  --core-exe .project-local/build/cargo/release/archeaxis-api.exe ^
  --workspace-dir .project-local/runs/be268a2d33/b13-seven-role-1225b/artifacts/workspace ^
  --python <ci-python> ^
  --receipt .project-local/runs/be268a2d33/b13-seven-role-1225b/artifacts/seven-role-receipt.json ^
  --build-receipt .project-local/runs/be268a2d33/b11-core-release-1225/artifacts/execution.json
```

- 脚本退出 **0**，内层 `status=PASS_BACKEND_SYNTHETIC_WITH_GAPS`，`169` 条 HTTP/步骤记录，`roles=7`（共 47 项 role check），`restart.equal_count=28`、`restart.total=28`、`all_equal=true`、`graceful_exit_code=0`。
- 收据：`.project-local/runs/be268a2d33/b13-seven-role-1225b/artifacts/seven-role-receipt.json`；同 run `artifacts/execution.json`。
- 外层 `dev.py` 记录：`status=INVALIDATED`、`exit_code=3`、`child_exit_code=0`，`source_consistent=false`（`8f5ef830…` → `15be5b87…`，同样是并发编辑）。第一次 `b13-seven-role-1225` 也是内层 PASS、外层 `INVALIDATED`（`c4b5c59d…` → `a1fed220…`）。**因此七角色收据是真实运行读数，但不是稳定同树资格收据。**
- 二进制绑定：`core_build_binding.build_source_patch_sha256=a89f59d8…`、`artifact_matches_executed_binary=true`、`receipt_sha256=e4a92e3689e510b4882d859f5cde115a7083f79b79304b9852c6200f2b617d0c`；运行的是 release 构建收据哈希 `dc246d4b…` 的同一二进制。
- 夹具与机器 worker 的 SHA-256 均在收据 `fixtures` 中（教材、SOP、两份专家证据、两份研究来源、数据集、故障日志、canvas、机器 worker 全部为合成合法资料）。

### 角色逐项

| 角色 | 真实走的后端路径与读回 | 证据级/状态 | 明确缺口 |
| --- | --- | --- | --- |
| 学生 | 合成教材导入 → 真实 text worker transform → 素材锚点 `CURRENT` → 候选知识 accepted（versioned review；machine token 调 review 被 403）→ learning reference → assessment 绑定同一 source/anchor → `/learning/reviews` 拿到 `schedule_authority=fsrs`、`next_review`、`schedule_state` → 同 event 重放 `duplicate=true` 且 `event_count=1` → 不同答案冲突 409 → 重启后 v3/state/history/assessment 一致 | 真实 Core + 真实 FSRS worker；`PASS_BACKEND_SYNTHETIC` | 无真实学习者、诊断、提示阶梯、7/30 天保持或盲迁移；DeepTutor 练习评分另见下方真实旅程 |
| 行业从业者 | 合成 SOP V1 导入 → transform → 风险条款锚定并 accepted；由同一 source revision 固定文档 V1 → draft V2；V1 读回不变、当前为 V2；旧 `expected_version` 写 409；未知版本拒绝（404/422）；重启后 V1/V2/v3 一致 | 真实 Core；`PASS_BACKEND_SYNTHETIC` | 没有把规范应用于新故障情景的人审 Rubric，也没有“旧规替代/新情景迁移”验证；只有版本隔离与回读 |
| 专家 | 两份相互竞争合成证据分别锚定并建候选；A accepted、B rejected；建 rubric 并用其审核采用 AI 资产（candidate → adopted v2）；建版本绑定 grant → context packet `PREPARED_NOT_SENT_TO_PEER`、`model_execution=NOT_EXECUTED`、`tool_execution=NOT_EXECUTED`、精确重试去重；audit task `runtime.context.packet`、`NOT_RUN_CONTEXT_PACKET`、`unmeasured`；改写 grant 为 revoked → 新 packet 403、audit 不变；重启后 A/B、资产 v2、revoked grant v2、audit 全部一致 | 真实 Core 授权/撤权/审计路径；`PASS_BACKEND_SYNTHETIC` | 无真实专家盲评、独立引用核验或反例推理评分；context packet 只准备未发送；不是模型调用 |
| 学者 | 合成研究文档 V1 → V2；V1 固定版本的 `from-research-transform` 候选（带 `research_origin`），accepted 后同请求重试同 ID/同 anchor；V1 version + V2 hash 混配被 400 拒绝；V2 产生独立候选；V1 内容不变；重启后研究文档 V1/current 与两个候选一致 | 真实 Core；`PASS_BACKEND_SYNTHETIC` | 没有真实外部文献、公开检索、同行评审或语义真值核对；研究问题/质疑均为合成夹具 |
| 科学家 | 合成 CSV 数据集导入 → 真实 text worker transform（4 行）→ 驱动内独立解析并按两种加总方式复算：control=11、treatment=15、差=+4，结果一致 → 以固定行 `S2,control,12` 为锚建 OBSERVATION 并 accepted；坏 quote 被 400 拒绝；重启后 v3 与 transform 读回一致 | 真实 Core 读写/锚点/worker；**独立复算仅在驱动侧**；`PASS_BACKEND_SYNTHETIC_WITH_GAPS` | **Core 没有科学仿真/复算/单位/种子引擎**；未做预测-干预复现或独立科学评审。另：本轮并发工作树出现了别的任务新增的 `research/experiments`、`experiments` 路由，但**不在本二进制中、未被本旅程调用** |
| 工程师 | 合成事故日志 → transform → 故障行锚定诊断 accepted；经显式 context grant 调 `/machine/answers`（确定性合成 worker 回答 V1）；人工纠正产生 failed task + 候选后继；接受后继后以独立 successor grant 调 `/machine/retests`，验证 `retest_of` 指回失败任务且 readback 的 `knowledge_version` 对应后继；spec 文档 V1/V2 隔离、旧版本写入 409；重启后各对象一致 | 真实 Core + 合成 worker；`PASS_BACKEND_SYNTHETIC` | worker 是确定性夹具而非模型；没有真实外部工具/测试执行或依赖锁验证；“V1/V2 结果独立复核”未建立 |
| 设计师 | 合成 `.canvas` 源导入 → 从固定 source revision 建文档 V1 → 带 positions/节点尺寸的 V2；`GET .../export?format=canvas` 合并为更新位置/尺寸，保留 `plugin:root`/`plugin:node`/`plugin:edge` 等未知字段；V1 读回不变；伪造 source revision 400、旧 expected_version 409；重启后 V1/V2/export 一致 | 真实 Core 文档/画布导出；`PASS_BACKEND_SYNTHETIC` | 无真实设计工作、视觉/无障碍评审、专业软件或原生画布编辑器；只有后端画布状态与导出往返，无截图/DPI/a11y 判断 |

### 复用的既有真实 Core 旅程（学生 / 练习评分补充证据）

```
<ci-python> -B scripts/runtime/dev.py --run-id b13-grading-journey-1225 ^
  --task B13-student-grading-20261225 --preserve-run -- ^
  <ci-python> -B scripts/ci/real_core_grading_journey.py ^
  --core-exe .project-local/build/cargo/release/archeaxis-api.exe ^
  --workspace-dir .project-local/runs/be268a2d33/b13-grading-journey-1225/artifacts/workspace ^
  --python <ci-python> ^
  --receipt .project-local/runs/be268a2d33/b13-grading-journey-1225/artifacts/journey-receipt.json
```

- 外层 `execution.json`：`status=LOCAL_PASS`、`exit_code=0`、`child_exit_code=0`、`source_consistent=true`、`source_patch_sha256=c75a2393…`。内层 `journey-receipt.json`（SHA-256 `738d26e2…`）共 22 步，全部成功。
- 实测：version 200；machine token 在 practice-grade 403；未知 activity 404；40k 超长答案 413；合成题库导入 → `practice-import`（answer key 不在受限 view 中）→ 版本绑定 grant → activity/attempt → `/practice-grade` 201 且 `provider_correct=true`、`provider_result_verification=local_upstream_worker_observation` → 重启后同一 disposition 不变 → 同事件重放 200 `duplicate=true` → 人工把已完成 claim 改写为旧进程 stale dispatch 后重启，Core 启动终结为 `UNKNOWN` 且不重跑 → 在线备份 verified、重启后清单一致 → restore preview verified → maintenance restore 到独立数据库成功、新 Core 读回同一材料 `content_sha256=d220121877b265dcfe2d77fc13d31575a60fa3a663129c23d978f706979d5477`。
- 这仍是真实 release Core + 固定 worker + 合成资料；`practice-grade` 的 provider 结果是本地固定 worker 观察，不是模型调用或真人学习效果。

## 边界与未完成

1. **B11 未闭环**：没有可用的新原生宿主产物，因此没有宿主最小启动、冷启、故障恢复或安装/升级读回；不能把旧 `ArcheAxis.exe`、静态合同测试或 Core 生命周期当作原生通过。
2. **前端/宿主阻断需在集成分支处理**：补齐 `@radix-ui/react-select` 及其传递依赖（当前 `node_modules` 缺失，本任务按要求未安装/未改 DOT 前端）；为 `src-tauri` 锁定 `serde_json 1.0.157` 提供离线缓存或更新锁文件/依赖来源；然后在静止树上重建并做新宿主冷启/故障恢复/便携装配验证。
3. **B13 不是七职业产品验收**：只证明了上述后端路径在真实 Core 上的固定版本、锚点、授权/撤权、失败拒绝、重启读回；没有真实模型、真人评分、真实外部资料、专业软件、原生前端联动、手机或真机，也没有 7/30 天学习成效。
4. **并发编辑导致的失效**：`b11-tauri-build-1225`、`b11-host-cargo-test-1225`、`b11-tauri-contracts-1225(b)`、`b13-seven-role-1225`、`b13-seven-role-1225b`、`b11-core-lifecycle-1225b`、`b11-frontend-build-1225b` 外层 `dev.py` 收据都是 `INVALIDATED`（其余 Agent 的编辑改变了 worktree patch）。已保留原始失败/失效记录，不追改成 PASS。`b11-core-release-1225`、`b11-core-lifecycle-1225`、`b13-grading-journey-1225` 为本窗口内 `LOCAL_PASS` 且 `source_consistent=true` 的 run。
5. 最终 `HEAD 398a1eeb` 之后工作树仍有未提交改动；**合并/最终验收必须在最终静止树上重新执行上面的 Core 构建、生命周期、前端/Tauri 构建和七角色旅程**，并重新生成绑定最终源码指纹的收据。

## 产物清单（相对仓库根）

- `scripts/ci/core_release_lifecycle_probe.py`（新增，可复跑）
- `scripts/ci/seven_role_backend_journey.py`（新增，可复跑）
- `.project-local/runs/be268a2d33/b11-core-release-1225/artifacts/execution.json`
- `.project-local/runs/be268a2d33/b11-core-lifecycle-1225/artifacts/lifecycle-receipt.json` 与 `execution.json`
- `.project-local/runs/be268a2d33/b11-core-lifecycle-1225b/artifacts/lifecycle-receipt.json`（带 build binding；外层 INVALIDATED）
- `.project-local/runs/be268a2d33/b11-frontend-build-1225b/logs/execution.log`、`.../1a9480e76ba1/artifacts/frontend-build.json`
- `.project-local/runs/be268a2d33/b11-tauri-build-1225/logs/execution.log`、`artifacts/execution.json`
- `.project-local/runs/be268a2d33/b11-host-cargo-test-1225/logs/execution.log`
- `.project-local/runs/be268a2d33/b11-tauri-contracts-1225b/logs/execution.log`
- `.project-local/runs/be268a2d33/b13-grading-journey-1225/artifacts/journey-receipt.json` 与 `execution.json`
- `.project-local/runs/be268a2d33/b13-seven-role-1225b/artifacts/seven-role-receipt.json` 与 `execution.json`
