# B06 / F09 无害可复算实验纵切（2026-12-25）

> 结论：本轮在 B06 落地**一个真实、可运行、可回查的 F09 纵切**——单摆（`pendulum.rk4` v1）的冻结实验定义、显式单位与初始条件、本地确定性 RK4 复算、输入/输出/轨迹 SHA-256、追加式结果版本、旧结果只读、跨 epoch 只读拒写，以及读回时的独立重算校验。四条真实 HTTP 路由 + 正式 JSON Schema + OpenAPI + 合同 §73 + Rust/HTTP/pytest 测试全部落地并通过。
>
> 证据级别：**A2**（真实 Rust Core/domain + 真实 SQLite 工作区 + 真实 HTTP router + 真实数值复算与固定 hash、负向拒绝；合成公开教学例）。合同侧为 **A0/A1**（Schema/OpenAPI/§73；pytest 用独立 Python RK4 复算同一轨迹摘要）。**未**达到 A3（真实科学数据/外部专业软件）或 A4（真实 UI/原生宿主/Owner 签收）。B06 其余方向（合法全文/双独立来源/撤稿、图谱 F07/F08、检索协议等）本轮**未做**，B06 整体仍为 **PARTIAL**，不能写 B06 通过。

## 1. 实现了什么（真实能力）

- **F09 可复算实验记录**（新 domain 模块 `crates/archeaxis-domain/src/experiment.rs`，1249 行）：
  - 模型：无阻尼非线性单摆 `theta'' = -(g/L) * sin(theta)`；算法身份 `pendulum.rk4`、版本 `1`（经典四阶 Runge–Kutta）；仅此一个算法/版本，其它 id/version 明确 422 拒绝。
  - **显式单位**：长度 `m/cm/mm/km`、重力 `m/s^2|m/s2`、角度 `rad/deg`、角速度 `rad/s|deg/s`、时间 `s/ms/min`、步长 `s/ms`；统一归一化到 SI，同时保留 `submitted_value/unit` 与 `si_value/unit`；错维度单位（如 `kg`）→ `422 unit_mismatch`、空/缺单位 → `422 missing_unit`、带空白单位不静默接受。
  - **初始条件**：`initial_angle`、`initial_angular_velocity` 必填；缺失是明确 `422 missing_input`（含 `field` 名）；未知字段/类型错误 `422 invalid_request`，不静默丢弃。
  - **输入冻结**：`create` 一次性冻结 `definition`（含题目/备注/算法/单位/初始条件/归一化参数/workspace+restore_epoch 列），返回 `definition_canonical_json` 与 `definition_sha256`；同 `experiment_id` 同内容重放幂等 `duplicate:true`；同 id 不同定义 `409 experiment_definition_conflict`，不写第二行、不改旧定义。
  - **真实复算 + 输出 hash + 结果版本**：`run` 由冻结定义本地重算（`compute`，纯函数），输出含 `trajectory_sha256`、`trajectory_encoding`、5 个检查点、数值摘要（终态、max|θ|、单位质量机械能漂移、小角周期、由向下过零点插值估计的周期、过零数）；`output_sha256` 为 Core 规范 JSON 字节的 SHA-256。每次 run 追加不可变结果版本 `1..64`。
  - **两次同条件复算一致**：同一定义连跑两次 → 版本 1、2，`output_sha256`/`trajectory_sha256` 完全相同，`verification.same_condition_identical == true`、`distinct_output_sha256_count == 1`；同 `run_id` 重放返回原版本且不新增版本（`duplicate:true`）。
  - **旧结果只读**：无 update/delete 路由；`research_experiments`/`research_experiment_results` 的 `BEFORE UPDATE/DELETE` 触发器拒绝直接 SQL 改写（实测 `append-only` 报错）；拒绝后证据包逐字节不变。
  - **跨 epoch 只读**：restore epoch 变更后旧证据包仍可读且仍 `verified:true`，但 `scope_current:false`、`runnable:false`；旧 epoch 请求 → `409 workspace_scope_mismatch`；新 epoch 请求 → `409 restore_epoch_changed`；不写结果行；新 epoch 不能复用旧 experiment id（`409 experiment_scope_conflict`）；新实验可在新 epoch 独立创建/运行。
  - **读回独立重算 + 篡改可见**：`read` 每次从冻结定义重新计算，比较存储字节/hash/轨迹摘要；`verification` 给出 `verified`、`definition_hash_valid`、`definition_canonical`、`all_stored_outputs_match_hash`、`all_results_recompute_identically`、`recomputed_output_sha256`、`same_condition_identical`、`result_versions` 及具名 `issues`。测试用“先 DROP 触发器再改写 `output_json` / `definition_json`”模拟带外篡改：`verified:false` 且 `issues` 含 `stored_output_hash_mismatch`、`recomputation_mismatch`、`definition_hash_mismatch` 等；旧 digest 仍保留作证据。
  - **证据包与列表**：`read` 返回 `archeaxis.experiment-evidence-pack/v1`（冻结定义 + 全部结果版本 + 校验 + 边界声明）；`list` 按当前 workspace+epoch 返回最多 100 条摘要（版本列表、最新版本/输出 hash）。
  - **边界声明**：响应携带 `boundary: {network:"not_used", paid_model:"not_invoked", external_solver:"not_invoked", professional_software:"not_invoked", execution:"local_deterministic_rust_f64_rk4", domain:"harmless_synthetic_pendulum_teaching_example"}`；全程无联网、模型、付费服务、外部求解器或专业软件。
  - **存储**：复用既有 Core 工作区 SQLite（同一 DB，不建第二存储）；两张 `research_experiment*` 表及触发器在首次写入时按需创建（与 B04 benchmark / 早期 `machine_tasks` 同模式），**不升 `SCHEMA_VERSION`、不改归档布局**。
- **HTTP 投影**（新模块 `crates/archeaxis-api/src/research_experiment.rs`，191 行；挂在 `projections_base` 的 `ui_routes`，worker-less 与 runtime 两种启动形态都可用）：
  - `POST /api/v1/research/experiments`（冻结定义；`201`，重放也 `201` + `duplicate`）
  - `POST /api/v1/research/experiments/run`（复算并追加结果版本；`201`）
  - `POST /api/v1/research/experiments/read`（证据包；`200`）
  - `POST /api/v1/research/experiments/list`（当前 scope 列表；`200`）
  - 全部 **human only**（`x-archeaxis-actor: machine` → `403 human_authorization_required`，`written:false`）；请求体上限 16,384 bytes；错误映射：`AAK-EXP-001` 422 / `AAK-EXP-002` 404 / `AAK-EXP-003` 409 / `AAK-EXP-004` 403 / `AAK-EXP-006` 503，均带 `written:false`。

## 2. 关键设计决定与一处真实根因修复

- **规范 JSON 与 `float_roundtrip`（真实红灯→修根因）**：定义/输出 hash 以规范 JSON 字节（UTF-8、紧凑、对象键按字典序、最短往返 `f64` 文本）为准。首轮 `larger_amplitude` 测试出现 `output_json_not_canonical`：`specific_energy_initial_j_per_kg = 1.2005049694377765` 经 `serde_json` 重新解析后变成 `1.2005049694377763`（默认快速浮点解析器可偏 1 ULP），导致“存自己的输出再读回”不逐字节相等。根因修复：`crates/archeaxis-domain/Cargo.toml` 为 `serde_json` 开启 **`float_roundtrip`** 特性（不改变序列化，只保证解析正确舍入）。新增 `canonical_hash_round_trips_full_precision_floats_exactly` 用 17 位有效数字输入与输出钉住该行为；修后 10/10 通过。
- **轨迹摘要采用跨语言可复算的 IEEE-754 比特编码**：`trajectory_sha256` 不是对浮点 JSON 文本做 hash，而是对每个样本按步序拼接 `step_index`（大端 u32）+ `t_s/theta_rad/omega_rad_s`（大端 f64 位模式）共 28 字节，再 SHA-256；`trajectory_encoding` 字段在输出中声明布局。这样独立实现无需复刻 Rust 的浮点转文本格式即可核对整条轨迹。
- **跨语言独立复算（A1/A2 证据）**：`tests/contract/test_reproducible_experiment_contract.py` 用纯 Python 独立实现同步骤 RK4、能量/过零/周期与同一比特编码，复算出与 Rust 钉死常量一致的
  - 默认例（L=1 m，g=9.80665 m/s²，θ0=0.05 rad，ω0=0，10 s，步长 0.01 s，1000 步）的 `trajectory_sha256 = 2aac5dc0c0dce41a04e65f6d650a7e363e76d0b385fe0c2ac37b46ee9c5c8a5a`；
  - 同一请求的 `definition_sha256 = 878a81f9b627b94b6a1d878385ee1fc631135d89088a2acb31d7e53cc5e2ac67`（`pendulum-api` 默认请求）。
  两个常量同时钉在 `crates/archeaxis-domain/tests/reproducible_experiment.rs` 与 `crates/archeaxis-api/tests/reproducible_experiment_api.rs` 中，Rust 侧实测相等。
- 物理合理性断言（非硬编码结果）：θ0=0.05 rad 时周期相对小角解析解长约 `θ0²/16`（实测约 +0.0156%）；θ0=0.5 rad 时约 +1.59%（一阶非线性修正），RK4 比能量相对漂移约 1.3e-8（均设宽容差，非精确值比对）；`max_abs_theta` 等于初始角；向下过零 5 次。

## 3. 改动文件

新增（全部相对仓库根）：

| 文件 | 内容 |
| --- | --- |
| `crates/archeaxis-domain/src/experiment.rs` | F09 domain：校验/单位归一化/RK4/规范 JSON/hash/按需建表/触发器/`create`/`run`/`read_pack`/`list`/重算校验；1249 行 |
| `crates/archeaxis-domain/tests/reproducible_experiment.rs` | 10 个 domain 测试（975 行） |
| `crates/archeaxis-api/src/research_experiment.rs` | 四条 HTTP 投影、strict 解码、错误映射、human gate（191 行） |
| `crates/archeaxis-api/tests/reproducible_experiment_api.rs` | 2 个 HTTP 测试（含跨 epoch 独立连接） |
| `packages/contracts/v1/reproducible-experiment.schema.json` | 正式 Draft 2020-12 Schema（`$defs`：请求/记录/结果/校验/响应/Error，全部 `additionalProperties:false`） |
| `tests/contract/test_reproducible_experiment_contract.py` | 5 个 pytest：Schema 正反例、响应形状、独立 Python RK4/摘要、OpenAPI 绑定 |
| `workspace/intake/20261225-dsh-backend/B06-F09-REPRODUCIBLE-EXPERIMENT.md` | 本报告 |

修改（均最小化）：

| 文件 | 改动 |
| --- | --- |
| `crates/archeaxis-domain/src/lib.rs` | `pub mod experiment;`（1 行） |
| `crates/archeaxis-api/src/lib.rs` | `mod research_experiment;` + 4 条 `.route(...)`（16,384 body limit） |
| `crates/archeaxis-domain/Cargo.toml` | `serde_json` 开启 `float_roundtrip` 特性（含原因注释；`--locked` 仍通过，无 Cargo.lock 改动） |
| `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` | 追加 `## 73. F09 harmless reproducible experiment records (2026-12-25)` 与 4 条库存行（271–274）；**未改** §3/§6 计数（由 lead 汇总；现为 188 pairs / 110·109·93 / 188·108·79·74，已由 B08 按实数更新） |
| `packages/contracts/v1/openapi-outline.yaml` | 在 `components:` 之前追加 4 条 `/api/v1/research/experiments*` 路径（B04/B08/B01 段落未改） |
| `tests/maintenance/test_contract_verification_map.py` | 新段 `"73"` 的 COVERAGE/ALSO_CHECKS/CURRENT_CHECK_COMMANDS；未改 `"72"`（B08 自加） |
| `tests/contract/test_bulk_schema_matrix.py` | 在 `status` 字典登记 `reproducible-experiment.schema.json`（b08-b09 提醒的覆盖项） |

未改动：`frontend/src`、mobile 视觉、DOT/MUSE worktree、`crates/archeaxis-store-sqlite`、`archeaxis-archive`、`crates/archeaxis-domain/src/public_research.rs`、benchmark 段、`crates/archeaxis-api/src/runtime/*`、真实数据库。未执行 git commit/push/stash/reset。

## 4. 实跑命令与读数

解释器统一为外部 CI venv（`ARCHEAXIS_PYTHON` = `D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`），全部经 `scripts/runtime/dev.py`。原始日志仅存于 `.project-local/runs/be268a2d33/<run-id>/`（ignored）。`dev.py` 因并发队友持续编辑把多数 run 标为 `INVALIDATED`（`dev_exit=3`，`source_consistent=false`）；**子命令真实退出码 `child_exit_code` 见下表**，`LOCAL_PASS` 为 run 期间源码未变。

| # | 命令（`<cmd>` 前均 `python -B scripts/runtime/dev.py --run-id <id> --task <task> --`） | run-id | 子命令退出码 | dev 状态 | 读数 |
| --- | --- | --- | --- | --- | --- |
| 1 | `cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-domain --test reproducible_experiment -- --nocapture` | `dsh-b06-domain-06`；最新树复跑 `dsh-b06-domain-07` | 0 / 0 | INVALIDATED ×2 | **10 passed, 0 failed**（含 17 位浮点往返、10 项负向校验/只读/篡改/epoch/物理合理性；两次均 10/10） |
| 2 | `cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test reproducible_experiment_api -- --nocapture` | `dsh-b06-api-04`；最新树复跑 `dsh-b06-api-05` | 0 / 0 | INVALIDATED；**LOCAL_PASS**（`dsh-b06-api-05`） | **2 passed, 0 failed**（HTTP 冻结/两跑一致/重放/拒绝/读回/跨 epoch；两次均 2/2） |
| 3 | `--pytest -- tests/contract/test_reproducible_experiment_contract.py -q` | `dsh-b06-contract-03` | 0 | LOCAL_PASS | **5 passed**（Schema 正反例、响应形状、独立 Python 复算对齐钉死 hash、OpenAPI 4 路径） |
| 4 | `--pytest -- tests/contract/test_reproducible_experiment_contract.py tests/contract/test_bulk_schema_matrix.py tests/maintenance/test_contract_route_inventory.py tests/maintenance/test_contract_verification_map.py tests/maintenance/test_contract_number_consistency.py tests/contract/test_contract_examples.py -q` | `dsh-b06-final-pytest-01` | 0 | LOCAL_PASS | **119 passed, 4 warnings**（仅 jsonschema 弃用告警） |
| 5 | `--pytest -- tests/contract/test_bulk_schema_matrix.py -q` | `dsh-b06-contract-05` | 0 | LOCAL_PASS | **9 passed**（补齐 schema 覆盖登记后） |
| 6 | `cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-domain --lib` | `dsh-b06-domain-lib-01` | 0 | INVALIDATED | **115 passed, 0 failed**（`float_roundtrip` 特性开启后的 domain 回归） |
| 7 | `-- <python> -B scripts/ci/check_vnext_contracts.py` | `dsh-b06-contract-07` | 0 | INVALIDATED | `contracts-vnext check passed: structure ok and the language boundary agrees on protocol major 1` |

过程性失败（保留、非最终结论）：

- `dsh-b06-domain-03/04`：`larger_amplitude...` 1 failed（`output_json_not_canonical`）→ 根因 `serde_json` 默认浮点解析 1 ULP 偏差 → 开启 `float_roundtrip` 后 `dsh-b06-domain-05/06` 全绿。
- `dsh-b06-domain-01`：编译错（`MappedRows::next` 返回 `Option<Result<..>>` 误用 `map_err`；未用 `mut`）→ 已修。
- `dsh-b06-api-01/02/03`：`child_exit=101`，均非本切代码失败——两次是共享 target 的 `archeaxis-api.exe` 被并发队友的 Core 探针占用（`failed to remove file ... Access denied`），一次是并发队友在 `runtime/mod.rs` 的在途编辑编译错；等其修复/释放后 `dsh-b06-api-04` 通过。
- 基线 `dsh-b06-baseline-01`：`cargo test` 无关（未跑）；`pytest` 78 passed（76+2），因并发编辑 INVALIDATED。现基线合同测试已由 `dsh-b06-final-pytest-01` 的 119 passed 覆盖。

命令要点（可直接复跑，仓库根）：

```powershell
$env:ARCHEAXIS_PYTHON = '<外部 CI venv 的 python.exe>'
python -B scripts/runtime/dev.py --run-id <id> --task b06-f09 -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-domain --test reproducible_experiment
python -B scripts/runtime/dev.py --run-id <id> --task b06-f09 -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test reproducible_experiment_api
python -B scripts/runtime/dev.py --run-id <id> --task b06-f09 --pytest -- tests/contract/test_reproducible_experiment_contract.py -q
```

## 5. 逐项验收对照（任务单）

| 要求 | 状态 | 证据 |
| --- | --- | --- |
| 合成公开合法例（单摆） | ✅ | `crates/archeaxis-domain/src/experiment.rs`；无潮位 ODS 例（未做） |
| 真实参数 / 单位 / 初始条件 | ✅ | 单位表与归一化；`units_are_normalised...`；坏单位/缺单位/负长度/零时长/步长过长/不整除/超步数 422 |
| 算法版本 | ✅ | `algorithm {id:"pendulum.rk4", version:1}`；未知 id/version 422；输出回写算法与编码 |
| 输入输出 hash | ✅ | `definition_sha256`（规范 JSON 字节）、`output_sha256`、`trajectory_sha256`、`trajectory_encoding`；读回重算比对 |
| 结果版本 | ✅ | `research_experiment_results` 版本 1..64；replay 同 `run_id` 返回原版本不新增 |
| 重复两次同条件复算一致 | ✅ | 域测试 + HTTP 测试：v1/v2 `output_sha256` 与 `trajectory_sha256` 相同；`same_condition_identical:true`、`distinct_output_sha256_count:1` |
| 坏单位/缺失输入明确拒绝 | ✅ | 422 `unit_mismatch`/`missing_unit`/`missing_input`（`field`）/`invalid_request`/`unsupported_algorithm*`/`input_out_of_range`/`step_*`；`written:false`、零写入（list count 0） |
| 旧结果只读 | ✅ | 无更新/删除路由 + SQLite `BEFORE UPDATE/DELETE` 触发器（实测 `append-only`）+ 旧版本/旧定义在包中保留 |
| 证据包与结果可回查 | ✅ | `POST .../read` 返回冻结定义 + 规范字节 + 全部版本 + 重算校验 + `issues`；`POST .../list` 当前 scope 列表 |
| 真实持久化（非 mock） | ✅ | 真实 SQLite 文件（tempdir 每次新建、跨连接 epoch 变更、回读）；HTTP 走真实 `archeaxis_api::app` router |
| 不建第二存储 / 不升 schema | ✅ | 同一 Core SQLite；按需表；`SCHEMA_VERSION` 未动；`archeaxis-store-sqlite` 未改 |
| 同步合同/OpenAPI/Schema | ✅ | `packages/contracts/v1/reproducible-experiment.schema.json`；OpenAPI 4 路径；合同 §73 + 库存行 271–274；验证映射 `"73"`；`check_vnext_contracts.py` 通过 |
| 不调用真实模型/公网/付费/专业软件 | ✅ | `boundary` 字段；实现仅 `std`+hash+SQLite；测试无网络、无模型、无外部进程 |

## 6. 仍限制 / 未验（具体）

1. **只实现了 F09 的一个模型**：`pendulum.rk4` v1 单摆；**没有**潮位 ODS/CSV 数据驱动的实验、没有单位换算之外的量纲分析、没有误差/评估者签收、没有外部回流；F09 的完整目标（多种专业方法/环境/评估者/RO-Crate/FAIR 等）未做。
2. **B06 其余方向未做**：F01–F06 双独立来源判据（同 DOI 两页面不独立）、撤稿/摘要 vs 全文资格、检索协议与筛选理由版本化、人工签收与待核分离；F07/F08 图谱别名/时态/候选边/增量水位等。B06 整体仍为 `PARTIAL`；`04-TASK-MATRIX.csv` 的 B06 行需由 lead 按本报告更新。
3. **归档导出缺口**：两张 `research_experiment*` 表未加入 `archeaxis-archive::EXPORT_TABLES`/JSONL 归档；**在线整库 backup 会复制它们**，但未专门写“实验记录 backup→restore→读回”测试（`backup.rs` 整库复制、benchmark 已有类似备份测试可参考）。归档 JSONL 往返会丢这两张表（与 B04 benchmark 同类剩余项）。
4. **跨平台逐位一致性未验**：`compute` 用 `f64`/libm `sin`，同 build/同平台重算一致（测试为 Windows x86_64）；不同平台 libm 末位差异未验证。`trajectory_sha256` 的比特编码使核对可跨语言，但 RK4 数值本身依赖平台 libm。
5. **`output_sha256` 是 Core 规范 JSON 字节口径**：跨语言复核请优先核对 `trajectory_sha256`（比特编码）；`output_sha256` 依赖 `serde_json` 的浮点文本格式（CI 测试用独立 Python 复算只钉住轨迹/定义摘要，未钉 `output_sha256`）。
6. **并发**：写入走 Store 单写者 + `Immediate` 事务，`run_id` 唯一 + 版本 `MAX+1`；测试只覆盖顺序/重放，未做多线程同时 `run` 的真实竞态压测（理论上串行）；未测 `result_version_limit_reached`（>64）与 16KB body 上限拒绝。
7. **没有 UI/DOT 消费**：无前端接线、无 Tauri 命令、无 MCP 工具暴露；属于后端合同能力。真实用户/七职业中的“科学家复算”若要在 B13 使用，需 lead/DOT 按本合同接入（B13 当前报告写的“科学家复算仅驱动侧”尚未改成调用本 F09 能力）。
8. **未做真实外部科学数据/授权服务**：全部合成教学例；不声称任何真实测量精度或领域结论。
9. **共享 target 竞争**：`cargo` 共享 `.project-local/build/cargo` 时多次因并发队友的 `archeaxis-api.exe` 探针/编译占用出现 `Access denied` 或 INVALIDATED；最终有效读数为 `child_exit_code=0` 的 run（见上表）。

## 7. 协作与集成备注

- 共享文件改动仅：`crates/archeaxis-domain/src/lib.rs`、`crates/archeaxis-api/src/lib.rs`、`crates/archeaxis-domain/Cargo.toml`、两份合同/测试登记文件；与 B01/B04/B08 的段落不重叠（新 §73、OpenAPI 文件末尾新路径、新文件）。合同库存行 271–274；§3/§6 计数由 lead/B08 汇总为 188/110·109·93/188·108·79·74（B01 的 R275/R276 + B08 的 2 条 + 本条 4 条）。
- `serde_json` 的 `float_roundtrip` 为 workspace 级 feature 统一生效（domain 依赖启用，api 通过依赖共享）；已跑 `archeaxis-domain --lib` 115 passed 回归。
- 原始证据（ignored）：`.project-local/runs/be268a2d33/<run-id>/{logs/execution.log,artifacts/execution.json}`；本报告未贴本机绝对路径与原始日志。
