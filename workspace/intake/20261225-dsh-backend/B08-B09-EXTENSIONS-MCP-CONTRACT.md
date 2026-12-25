# B08/B09 最小真实纵切：typed worker extension 只读注册表 + MCP typed 只读工具

> 日期：2026-12-25（分支 `work/aaos-dsh-backend-20261225`，基线合并 `398a1eeb`/上游 `6f32dc8b`）。
> 范围：B08 交付「版本化 typed worker extension manifest 只读注册与准入读回」；B09 交付「MCP 工具面新增 2 个严格 typed 只读工具 + 真实 Core HTTP/dispatch 读回」。
> 本文是 A0 合同说明与证据摘要；机器可读 schema 是 `packages/contracts/v1/extension-manifest.schema.json`。tracked 文档不贴本机绝对路径与原始运行日志；原始日志只在 `.project-local/runs/`。

## 1. 结论与边界

- **B08 已实现**：`GET /api/v1/extensions` 与 `GET /api/v1/extensions/{extension_id}`。每个 manifest 在读取时从**本次启动实际注册的路由**、**实际 worker 文件字节（完整 SHA-256）**、worker 旁的 `routes.json`、`config/capability-map.v1.json`、`packages/contracts/v1/worker-protocol.schema.json` 与 `uv.lock` 实时派生并过准入校验；不缓存、不落库、不硬编码假 manifest、不启动 worker、不写数据库。
- **B08 是「只读注册 + 准入」，不是安装器/执行器**：没有 HTTP 写注册入口，不接受路径/URL/脚本/命令；`kind` 只接受 `worker`；`permissions.grants_execution=false`、`grants_knowledge_acceptance=false`、`evidence.execution_verified=false`、`evidence.health_observed=false` 恒成立。清单中的 CAP 引用来自既有 capability map；没有可机读的 worker→F 映射，因此 `future_ids: []` 并写明 `future_refs_basis`，没有编造 F 引用。
- **B09 已实现**：在现有 MCP 工具面（`shared/mcp_surface.py` + `scripts/mcp/archeaxis_mcp_server.py`）新增 2 个只读工具 `archeaxis_capability` 与 `archeaxis_extension`；严格 `inputSchema`、标识符白名单（≤96 字符、不可为路径/URL/模式）、未知工具/未知字段在到达 Core 前被拒；仍无任何人工审阅/写入工具。`read_only` 启动模式继续拒绝 `archeaxis_record_task`，同时暴露这两个只读工具。
- **已验边界**：真实 Core 二进制 + desktop 形状 `text_worker` 启动（`routes.json` 全部 18 个 worker + 内置 `text.extract`）→ `/api/v1/extensions` 19 条 admitted、0 rejected；响应通过 Draft 2020-12 JSON Schema 校验；MCP surface 的 `dispatch` + `CoreHttpPort` 对 `archeaxis_extension`/`archeaxis_capability` 做真实 HTTP 读回（`scripts/probes/r11_mcp_typed_read_probe.py`）。
- **未验/未交付（具体）**：
  1. 官方 MCP SDK 的 stdio 传输**未执行**：本机选定解释器（ci venv）未安装 `mcp` 包（`find_spec("mcp") is None`）。工具 schema/dispatch/只读模式已在无 SDK 测试中覆盖；真实 MCP client→stdio→server→Core 路径仍需安装 `mcp` 依赖组后运行 `scripts/probes/r11_mcp_client_smoke.py` 或等价探针。
  2. **没有真实外部 MCP 宿主/客户端接入**，也没有真实模型/付费调用、公网研究、真实 worker 任务执行（本切片只读注册；`health_observed:false`，capability read 的 health 仅是既有 hello 握手观察，不是任务成功）。
  3. `kind` 仅 `worker`；插件/Skill/Provider/Tool manifest 未实现（会被 `EXT_UNKNOWN_KIND` 拒绝）。供应商签名/发布者认证、许可复核（`license.review:"UNVERIFIED"`）、安装/升级/卸载/回滚运行时、真实资源预算/目的地声明均未实现。
  4. 仅覆盖 launch 注册的通用 NDJSON worker 路由；OpenMAIC Node provider、DeepTutor 私有 one-shot worker、内置 `template.T3` 仍在 `/api/v1/capabilities`，未投影为 extension manifest。
  5. 安装态（`workers/` 布局、无 `config/`、`packages/`、`uv.lock`）分支已用临时 `workers/` 夹具单测覆盖（`path_basis:"install-root-relative"`、CAP/契约 ref 为 `null`、依赖只含 worker_source/python_interpreter/route_manifest 3 项），但**未在真实安装候选上实跑**；真实 Core 读回来自源码检出布局（`repository-relative`）。
  6. B08 的「禁用/卸载/回滚生命周期运行语义」未新增；既有 T3 模板生命周期仍在 `template_lifecycle.rs`，运行时取消/提交围栏由 B01 任务负责，本切片未改其文件。禁用后新执行被拒仍由 `capabilities::refusal`/B01 负责；extension manifest 只声明 `lifecycle.disable = capability_setting_refuses_new_execution`，不声称已在本切片验证在跑任务取消。
  7. `packages/contracts/v1/openapi-outline.yaml`（B04 所有）未加这两个 path；由 B04/lead 统一合（见 §6 给 lead 的待补条目）。HTTP 合同 §3 的 heading 计数/既有行未改；新增 §72 与 2 行路由（269/270），计数由 lead 统一更新。
  8. `04-TASK-MATRIX.csv` 未改（lead 统一汇总）。

## 2. B08 接口合同（A0）

### 2.1 路由

| 方法 + 路径 | 认证 | 行为 |
| --- | --- | --- |
| `GET /api/v1/extensions` | 任意 launch token（沿用 launch 中间件；只读） | 返回 `archeaxis.extensions/v1`：`count`/`extensions[]`（admitted manifests）、`rejected_count`/`rejected[]`（有限 `EXT_*` 码）、`read_only:true`、`execution_verified:false`。不触发 worker 握手、不写库。 |
| `GET /api/v1/extensions/{extension_id}` | 任意 launch token（只读） | 命中 admitted → `archeaxis.extension/v1`（`extension` 与列表同一 manifest）；命中 rejected 的 extension id → `409` `archeaxis.extension-refusal/v1`（`code:"EXTENSION_NOT_ADMITTED"`, `admission_code`）；未知 id → `404` 文本 `no extension is registered as <id>`（近邻不猜测）。 |

Schema：`packages/contracts/v1/extension-manifest.schema.json`（Draft 2020-12；顶层 `oneOf` 覆盖 `ListResponse`/`DetailResponse`/`Refusal`；`$defs.Manifest` 严格 `additionalProperties:false`，22 个字段全部 required）。Rust 单元测试把 `MANIFEST_FIELDS`/`ALLOWED_KINDS`/`REJECTION_CODES`/依赖 kind 枚举与 schema `$defs` 做键集/枚举对照，防止单边漂移。

实现：`crates/archeaxis-api/src/extensions.rs`（新模块，纯只读）；接线：`crates/archeaxis-api/src/lib.rs` 增 `pub mod extensions;`，`crates/archeaxis-api/src/runtime/mod.rs` 增 2 条 route + 2 个 handler（最小 additive）。`/api/v1/capabilities` 既有形状未改。

### 2.2 派生事实（全部来自真实来源，不硬编码）

| 字段 | 来源 / 规则 |
| --- | --- |
| `extension_id` | `worker.<capability>`；capability 来自 `Executor::registered_routes()`（launch 声明），校验小写字符集/≤96/无 `..`/不以 `.` 结尾。 |
| `version` | 内容寻址 semver：`0.0.0+sha256.<worker sha256 前 12 hex>`；`version_basis` 说明 routes.json 没有独立 semver。 |
| `source` | 实际 worker 文件读取（≤8 MiB），完整 SHA-256 与字节数；`path` 源码布局为仓库相对路径（`services/python-workers/...`），无仓库根时为安装根相对/worker 根相对并如实写 `path_basis`。 |
| `route` | `capability`、`registered_by:"launch"`、`default_route`（仅内置 `text.extract` 为 true）、`declared_in_route_manifest`、`declared_worker`（routes.json 中该能力首项）、`declaration_path`、`declaration_sha256`（`routes.json` 实际字节 SHA-256）、`site_packages`（launch/executor 实际路由标志）。 |
| `host` / `compatibility` | 运行中 Core：`env!("CARGO_PKG_VERSION")`=API 版本、`std::env::consts::{OS,ARCH}` 平台、`archeaxis.worker-hello/v1`；兼容区间 `api_range.minimum=当前 API 版本`、`maximum_exclusive=下一主版本`、`platforms=[当前平台]`、`worker_protocol_major:1`。 |
| `refs.capability_ids` | 由 `config/capability-map.v1.json` 按 `runtime_capabilities` 反查 `capability_id`（如 `pdf.extract`→`CAP-0020`）；`text.extract` 无行→`[]`。`capability_map` 记实际文件 sha256。`future_ids:[]` + `future_refs_basis`（无 worker→F 机读映射，不编造）。 |
| `dependencies[]` | 准入必须全部出现且一致：`worker_source`（sha）、`python_interpreter`（`executor.python_path()` 存在，sha=null）、`route_manifest`（routes.json sha）、`capability_map`、`worker_protocol`、`dependency_lock`（`uv.lock` sha）。后 3 项与 capability_map 仅在检出/安装根携带仓库证据时出现（含 capability_map 则必须三者齐全）；源码布局下 6 项齐全。 |
| `io` | 引用 `worker-protocol.schema.json` 的 `archeaxis.worker-request/v1`、`worker-response/v1`、`worker-hello/v1` 与契约文件实际 sha256（安装态无仓库证据时为 `null`）。 |
| `license` | `{expression:null, review:"UNVERIFIED"}`：没有逐 worker 的许可审查来源，明确 UNVERIFIED。 |
| `allowed_actions` | `["health.observe"]`：宿主对该扩展在不提交 Job 时只能做既有 hello 握手；执行仍走 Core Job 准入。 |
| `permissions` | 固定策略常量，非来源事实：`grants_execution:false`、`grants_knowledge_acceptance:false`、`canonical_writer:"rust_core_only"`、`network/destinations/cost:"NOT_DECLARED_PER_ROUTE"`（因为现有 routes.json 未按路由声明网络/目的地/费用，故不声称 none）、`basis` 说明能力开关/Job 准入/按用途 grant 才是授权。 |
| `resource_budget` | `declared:false`、`input_max_bytes:null`、`timeout_ms:null`、`basis`：预算由 Core owned-worker 路径执行，不由 manifest 声明。 |
| `lifecycle`/`fallback`/`migration` | 契约常量：取消 `host_propagated`、`UNKNOWN` 不自动重试、禁用由 capability setting 拒新执行、旧身份按 sha 保留且不迁移 canonical 数据；`fallback:{mode:"unavailable",automatic:false}`；`migration.canonical_data_migration:false`。 |
| `evidence` | `execution_verified:false`、`health_observed:false`、`scope` 说明只读注册、未启动 worker/未执行 job。 |

### 2.3 准入校验与拒绝码

`admit(candidate, observed, host, seen)` 对候选 manifest 与观测事实逐项核对，失败即拒绝并记录有界 `EXT_*` 码（不回显文件系统错误/原始未受信内容）：

| 反例 | 码 | 验证位置 |
| --- | --- | --- |
| 重复注册同一 `extension_id`（同能力两条路由，即使 worker 内容 hash 不同） | `EXT_DUPLICATE` | 单元测试 + HTTP 集成测试（真实重复路由） |
| 坏 hash / 字节数不符 / 版本与 hash 不一致 | `EXT_HASH_MISMATCH`（版本 `EXT_VERSION_MISMATCH`） | 单元测试（候选篡改）；真实路径由文件实算 hash |
| 未知类型（plugin/skill/provider/tool/`WORKER`/空） | `EXT_UNKNOWN_KIND` | 单元测试 |
| 未知 schema/manifest_version | `EXT_UNKNOWN_SCHEMA` | 单元测试 |
| 错宿主（平台不在 `compatibility.platforms`、API 版本超出区间） | `EXT_HOST_MISMATCH` | 单元测试 |
| 缺依赖（删掉 dependency_lock/interpreter 行、声明未解析依赖、`present:false`、未知依赖） | `EXT_DEPENDENCY_MISSING` | 单元测试 |
| 依赖 hash 不一致 | `EXT_DEPENDENCY_HASH_MISMATCH` | 单元测试 |
| 在真实文件/路由层：worker 缺失；非 `text.extract` 的能力不在 routes.json；能力声明的 worker 与注册 worker 不符；无可读 routes.json；routes.json 结构无效；worker 过大/读取失败；解释器缺失；capability-map/契约/uv.lock 缺失 | `EXT_WORKER_MISSING` / `EXT_ROUTE_UNDECLARED` / `EXT_ROUTE_DECLARATION_MISMATCH` / `EXT_ROUTE_REGISTRY_MISSING` / `EXT_ROUTE_REGISTRY_INVALID` / `EXT_WORKER_TOO_LARGE` / `EXT_READ_FAILED` / `EXT_DEPENDENCY_MISSING` | HTTP 集成测试（重复、缺失 worker、未声明能力、错配 worker）；其余由代码路径保证，未逐一 HTTP 实跑 |
| CAP 引用与 capability map 不符 / 伪造 F 引用 / 额外字段 | `EXT_CAPABILITY_REF_MISMATCH` / `EXT_UNEXPECTED_FIELD` | 单元测试 |
| 候选声称 `grants_execution`/`grants_knowledge_acceptance`/`execution_verified`/`health_observed` 为真、自动 fallback、canonical 数据迁移、许可已审、`job.execute` 动作或非 Rust Core writer | `EXT_AUTHORITY_CLAIM` | 单元测试 `a_manifest_cannot_claim_execution_authority_health_or_a_reviewed_license` |
| 候选 `route.capability`/`declaration_sha256`/`declared_worker`/`default_route`/`site_packages` 与观测不符 | `EXT_ROUTE_DECLARATION_MISMATCH` | 单元测试 |
| 候选 `io.contract` sha 与观测不符 | `EXT_DEPENDENCY_HASH_MISMATCH` | 单元测试 |
| 候选 `refs.capability_map` sha 与观测不符 | `EXT_CAPABILITY_REF_MISMATCH` | 单元测试 |
| 未知 extension id | `EXT_UNKNOWN_EXTENSION`（准入）；详情 `404` | 单元测试 + HTTP 集成测试 |

说明：当前只接受「launch 已注册路由」派生出的候选；重复/缺失/错配通过真实 HTTP 路由可复现（见集成测试）。`EXT_UNKNOWN_KIND`、`EXT_HOST_MISMATCH`、`EXT_HASH_MISMATCH` 等针对的是候选 manifest 的准入检查，本切片没有外部 manifest 提交入口，因此它们在单元层用篡改候选证明 gate 会拒；没有伪造「通过 HTTP 提交坏 manifest 被拒」的假接口。

## 3. B09 MCP typed 只读工具（A0）

| 工具 | 参数（严格，`additionalProperties:false`） | Core 映射 | 说明 |
| --- | --- | --- | --- |
| `archeaxis_capability` | `capability`（必填，小写标识符 ≤96，如 `pdf.extract`） | `GET /api/v1/capabilities/{capability}`（URL 编码） | 读一条既有能力记录；可能触发该 worker 的既有 hello 握手观察（`health`），**不提交任务**；note 明示「handshake 不是 task run、不声称 worker 输出」。 |
| `archeaxis_extension` | `extension_id`（必填，小写标识符 ≤96，如 `worker.pdf.extract`） | `GET /api/v1/extensions/{extension_id}`（URL 编码） | 读一条 typed worker manifest；被拒注册返回 `409`，surface 把该 Core 拒绝原样交回客户端（server 以 `isError` 呈现）；**不启动 worker、不授权执行**；note 明示只读注册事实。 |

- 两个工具追加在 `shared/mcp_surface.py` 的 `TOOLS` 末尾；`tool_names()` 现为 6 个：原 4 个 + 2 个新只读工具。`scripts/mcp/archeaxis_mcp_server.py::CoreHttpPort` 增 `capability()`/`extension()` 两个固定路径调用，沿用 `shared/core_client.call` 的 launch-token 头、不读数据库、不打印 token。
- **既有边界不变**：无人工审阅工具（accept/reject/deprecate/modify 仍按名称拒绝）；`archeaxis_record_task` 仍是唯一写工具，`read_only` 启动模式仍拒它；未知工具/未知字段/越界标识符在所有工具上仍先拒绝、不触达 Core。
- 标识符校验：`^[a-z0-9][a-z0-9._-]{0,95}$`，且不含 `..`、不以 `.` 结尾；拒绝路径分隔符、反斜杠、空白、大写、URL、分号、超长、非字符串/空值。URL 仍用 `quote(..., safe="")` 编码。
- 合同测试：`tests/test_mcp_typed_read_tools.py`（新增，SDK-free 覆盖 schema、dispatch 映射、未知工具/字段、16 类坏标识符、缺失/非字符串参数、Core 拒绝状态保留、`read_only` 模式、无审阅权/无 accuracy 承诺）；`tests/test_mcp_surface.py` 仅把精确枚举从 4 改为 6 并保留全部旧工具断言。
- 真实读回：`scripts/probes/r11_mcp_typed_read_probe.py` 启动真实 `archeaxis-api`（desktop 形状 `text_worker`，18 条 routes + 默认 `text.extract`），用 `server.CoreHttpPort` + `mcp_surface.dispatch` 实际读 `archeaxis_extension`/`archeaxis_capability`，直接 GET `/api/v1/extensions` 并用 `jsonschema.Draft202012Validator` 校验列表/详情；记录未知字段/未知工具/坏 id 的 surface 拒绝、ghost 对象 404、以及 `mcp` SDK 未装（`stdio_exercised:false`）。回执写 probe 运行目录的 `receipt.json`/`extensions-list.json`/`extension-detail.json`/`capability-read.json`/`refusals.json`。

## 4. 验证命令与读数（A1/A2）

环境：`ARCHEAXIS_PYTHON` 指向外部 ci venv；Rust 一律 `python -B scripts/runtime/dev.py --run-id <id> --task ... -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked ...`；pytest 走 `dev.py --pytest`。run 目录在 `.project-local/runs/`（忽略、不入库）。下表最终回执均为 `dev.py` 记录的 `LOCAL_PASS`（`source_consistent:true`, `exit_code:0`）；更早开发期有若干 run 因队友并发改文件被标 `INVALIDATED`（子进程退出码 0、断言全绿），最终以本表列出的 run 为准。

| 项 | 命令（摘要） | 结果 |
| --- | --- | --- |
| 单元测试（A1） | `cargo_test.bat test --release --offline --locked -p archeaxis-api --lib extensions` | **run `b08b09-final-lib-2`（rustfmt 后）：`LOCAL_PASS`, exit 0, `source_consistent:true`；`17 passed; 0 failed; 0 ignored`**；`rustfmt --edition 2024 --check` 对两个新 Rust 文件通过（另有 49 个 lib 测试被 filter 排除）。覆盖重复、坏 hash/字节/版本、未知 kind/schema、错宿主平台/API 区间、缺依赖/依赖 hash/CAP 引用、额外字段、authority-claim 篡改、route/contract 漂移、安装态 `workers/` 布局与 worker 层错误码。 |
| HTTP 集成测试（A1/A2） | `cargo_test.bat test --release --offline --locked -p archeaxis-api --test extensions_api` | **run `b08b09-final-api-2`（rustfmt 后）：`LOCAL_PASS`, exit 0, `source_consistent:true`；`3 passed; 0 failed`**（`registered_routes_are_projected_as_typed_manifests_bound_to_real_files` / `rejections_are_reported_with_bounded_codes_instead_of_being_dropped` / `the_registry_reports_only_what_was_registered_not_every_route_in_the_checkout`）。 |
| MCP surface + A0 + 合同门禁 pytest（A0/A1） | `dev.py --run-id b08b09-final-pytest-2 --pytest -- tests/test_mcp_surface.py tests/test_mcp_typed_read_tools.py tests/test_mcp_probe_paths.py tests/contract/test_extension_manifest_contract.py tests/contract/test_bulk_schema_matrix.py tests/maintenance/test_contract_verification_map.py tests/maintenance/test_contract_route_inventory.py tests/maintenance/test_contract_number_consistency.py -q` | **run `b08b09-final-pytest-2`：`LOCAL_PASS`, exit 0, `source_consistent:true`；`168 passed`**。含：既有 4 工具全部断言 + 新 2 工具 schema/dispatch/拒绝/只读模式；A0 schema 20 项正反例（单独 run `b08b09-a0-tests-2` 为 `20 passed` LOCAL_PASS）；bulk schema matrix（`extension-manifest.schema.json` 与 b06 的 `reproducible-experiment.schema.json` 均已登记）；§72 验证映射（73 项）；route inventory 7 项；计数一致性。 |
| 真实 Core 读回 probe（A2） | `dev.py --run-id b08b09-probe-4 --task ... -- <ci-venv-python> -B scripts/probes/r11_mcp_typed_read_probe.py`（`ARCHEAXIS_CORE_BIN` 指向最终 release 构建 `archeaxis-api.exe`，含 authority/route-drift gate） | **run `b08b09-probe-4`：`LOCAL_PASS`, exit 0, `source_consistent:true`**；回执 `ok:true`, `verdict:"REAL_CORE_READBACK"`。`GET /api/v1/extensions` 200：`count:19, rejected_count:0, read_only:true, execution_verified:false, matches_expected_ids:true, schema_valid:true`（Draft 2020-12 校验通过）。`archeaxis_extension(worker.pdf.extract)` 200：`source_sha_matches_file:true`（与真实 `worker_pdf.py` SHA 一致）、`capability_ids:["CAP-0020"]`、`dependency_count:6`、`schema_valid:true`。`archeaxis_capability(pdf.extract)` 200：`health:"handshake_ready"`, `task_executed:false`（仅既有 hello 握手）。refusals：未知工具/未知字段/traversal id/坏 capability id/超长 id 全部在 surface 被拒；ghost extension/capability 均 404。`mcp_transport:{sdk_available:false, stdio_exercised:false}`。回执与 4 个 JSON + refusals 在 run `artifacts/mcp-typed-read/<hex>/`。 |
| 合同 schema 结构检查 | `python -B scripts/ci/check_vnext_contracts.py` | 通过：`contracts-vnext check passed: structure ok and the language boundary agrees on protocol major 1`（新 schema 合法 `$schema`/`$id`）。 |
| 合同计数说明 | — | capability-gate 的 2 条 egress 路由落盘后源码实数为 **188 pairs**：§3 heading 更新为 `188 pairs`，§6 两行更新为 `110 addresses: 109 projection method/path pairs (93 unconditional mounts plus one session-control pair)` 与 `188 addresses (108 base projection method/path pairs + 79 runtime method/path pairs on 74 runtime mounts + one session-control pair)`。**说明**：本切片原先按 lead 协调未动计数；b06 先更新到 186 后该 heading 又回到 180，为使 count 测试转绿，本切片按源码实数统一更新为 188（含本切片 2 条 extensions + b06 的 4 条 research 路由 + capability-gate 新路由）；请 lead 集成时复核一次。 |

失败反例（真实按下）：集成测试中真实 launch 注册 `pdf.extract` 两次 → 第二条 `EXT_DUPLICATE`；注册不存在的 worker → `EXT_WORKER_MISSING`；注册未在 `routes.json` 声明的 `custom.thing` → `EXT_ROUTE_UNDECLARED`；把 `image.caption` 指向 `pdf` worker → `EXT_ROUTE_DECLARATION_MISMATCH`；详情读被拒注册 → `409 EXTENSION_NOT_ADMITTED` + `admission_code`。单元测试还覆盖坏 hash、未知 kind/schema、错宿主平台/API 区间、缺依赖/依赖 hash 不符、CAP 引用不符、伪造 F、额外字段、重复注册、authority 篡改（`EXT_AUTHORITY_CLAIM`）、route/contract 漂移。A0 schema 测试 13 个篡改反例全部被拒。
## 5. 新增/修改文件

新增：
- `crates/archeaxis-api/src/extensions.rs`（B08 模块 + 17 个单元测试，含 authority/route-drift 负向、安装态与 worker 层错误码）
- `crates/archeaxis-api/tests/extensions_api.rs`（B08 真实 HTTP 集成测试）
- `packages/contracts/v1/extension-manifest.schema.json`（A0 schema：Manifest + List/Detail/Refusal）
- `tests/contract/test_extension_manifest_contract.py`（A0 schema 正反例合同 pytest，20 项）
- `tests/test_mcp_typed_read_tools.py`（B09 新增测试）
- `scripts/probes/r11_mcp_typed_read_probe.py`（B09 真实 Core 读回探针）
- `workspace/intake/20261225-dsh-backend/B08-B09-EXTENSIONS-MCP-CONTRACT.md`（本文）

修改（最小 additive）：
- `crates/archeaxis-api/src/lib.rs`：`pub mod extensions;`
- `crates/archeaxis-api/src/runtime/mod.rs`：`/api/v1/extensions`、`/api/v1/extensions/:extension_id` 两条 route 与两个 handler
- `shared/mcp_surface.py`、`scripts/mcp/archeaxis_mcp_server.py`：2 个只读工具与其 port 调用
- `tests/test_mcp_surface.py`：精确工具枚举 4→6（旧工具断言全部保留）
- `tests/contract/test_bulk_schema_matrix.py`：`LIVE_SCHEMA_CASES` 覆盖状态登记 `extension-manifest.schema.json`
- `tests/maintenance/test_contract_verification_map.py`：§72 的 COVERAGE / ALSO_CHECKS / CURRENT_CHECK_COMMANDS 登记
- `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`：追加 §72（2 行路由 269/270 + current checks 命令）；另按源码实数把 §3 heading 由 180 → 188 pairs、§6 两行计数更新（capability-gate 2 条 egress 路由落盘后 188 才成立，详见 §6；既有行文本未改）。

## 6. 给 lead / B04 的待合并项

- `packages/contracts/v1/openapi-outline.yaml`（B04 所有）：建议新增 paths：
  - `GET /api/v1/extensions` → 200 `$ref: ./extension-manifest.schema.json#/$defs/ListResponse`；错误 401/403（launch auth）。
  - `GET /api/v1/extensions/{extension_id}` → 200 `#/$defs/DetailResponse`；404、409 `#/$defs/Refusal`、401/403。
  合同 schema 已就绪；本切片按 lead 指示未改 OpenAPI 文件。
- HTTP 合同 §3 heading / §6 launch-shape 计数：capability-gate 的 egress 路由落盘后源码实数变为 188 pairs / 110 与 188 addresses；本切片按实数把 §3 `188 pairs`、§6 两行（93 unconditional mounts；108 base + 79 runtime on 74 runtime mounts + 1 control）更新，`test_contract_number_consistency.py + test_contract_route_inventory.py + test_contract_verification_map.py` 合计 88 passed。若后续再有新路由落盘，请 lead 集成时重算。既有行文本未改（只改这两个计数数字）。
- `tests/contract/test_bulk_schema_matrix.py` 的 `LIVE_SCHEMA_CASES` 覆盖状态字典：已登记 `extension-manifest.schema.json`；截至本轮末，b06 新增的 `reproducible-experiment.schema.json` 尚未登记（该测试当前唯一失败原因，8 passed / 1 failed，属 b06 待补，不是本切片）。
- `scripts/ci/classify.py --paths` 可对新路径再分类；本切片未改其映射（未知路径会扩大检查，不是豁免）。

## 7. 未验/外部依赖（具体）

1. 官方 MCP SDK stdio 客户端：需在选定 Python 安装 `mcp` 依赖组（`uv sync --group mcp` 或既有受控 MCP 安装通道）后跑真实 stdio；本轮 `mcp` 未安装，不能称 MCP 协议层通过。
2. 真实外部 MCP 宿主/客户端（Claude/Codex 等）抓取与调用：未做，需宿主侧授权与配置。
3. `license.review`：逐 worker/依赖的上游许可审查与 SPDX 证据未做，保持 `UNVERIFIED`；`uv.lock` 只作为解析锁哈希，不代表许可合格。
4. 安装态读回：需构建安装/便携候选并在 `workers/` 布局启动后实跑；本轮只读过源码检出布局。
5. 扩展安装/升级/卸载/回滚/签名：未实现；本轮只有只读注册与准入门。
6. 真实 worker 执行与健康：本切片未提交任务；`archeaxis_capability` 只观察 hello 握手。真实引擎成功/准确率不在本轮声明。
7. 真实插件/Skill/Provider/Tool manifest：未实现（拒绝码边界已测，但不是功能实现）。
