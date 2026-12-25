# R3 模型接入：许可合规 provider registry + 统一用途/回退 resolver

日期：2026-12-25（任务 task-18；SUP-045 §40.6；研究来源 `reports/history/aaos-model-provider-reuse-20261225.md`）
状态：**本地真实 Core 切片实现并定向测试通过（LOCAL_PASS）；真实模型/SDK/外网调用 0 次；安装版/真实供应商资格未验。**
工作树：`work/aaos-dsh-backend-20261225`（未 commit、未 push、未合 main；本轮只落工作树文件与 `.project-local/runs/be268a2d33/` 运行证据）。

## 0. 结论与边界

- 交付一个**只读、许可/来源可验、确定性**的 provider registry（五家官方候选 + 一个既有本地 Kokoro 语音通道）与一个**只读、只给计划不做执行**的统一用途 resolver，覆盖 `answer/retest/material/document_check/embedding/companion/speech` 七用途、`fast/deep` 两档。
- 默认路由只选一个 provider；**隐式跨供应商回退被拒绝**；显式 fallback 只在 `fallback_mode: "explicit"` 下校验并列出，`fallback.attempted` 永远为空。解析结果始终 `execution.invoked=false`、`execution.real_calls=0`、`authorization="NOT_GRANTED"`。
- 复用既有 `model-configuration` v1 持久化（不改 schema、不新增表、不双写）：旧配置读写、CAS、旧 `restore_epoch` 拒写、`PUT` human-only、embedding 不可静默迁移均保留；resolver 只读既有 embedding binding，若解析结果与旧 binding 模型不同则 `409 NEEDS_INDEX_REBUILD`，绝不改写旧配置。
- **没有调用任何真实模型、真实 SDK、真实外网或真实凭据**；**没有改 `frontend/src` 的界面、没有碰 DOT worktree、没有发布/推送/合并 main、没有写 C 盘、没有碰任何真实用户数据**。`frontend/src/api/generated/core-contract.ts` 等改动属于 egress-bridge 并行任务，不是本任务所写。
- 本轮**没有安装**任何 Python 官方 SDK；**没有任何 pin 声称已安装**（全部 `installed=false`，见 §4）。`@lmstudio/sdk` 2.0.0 既有通道的代码与 integrity pin 原样保留，但本检出被忽略的安装目录不存在，因此不登记为已安装、也不调用。
- 未做/未验：真实供应商调用与资格、真实价格、流式/取消/重试、多跳 fallback 编排、独立 `archeaxis` binary 的 TCP 监听与安装版；OpenAPI outline 未添加这两条新路径（按任务要求以 HTTP 合同登记为准，且避免与并行 egress-bridge 对 `openapi-outline.yaml` 的改动冲突）。

## 1. 交付文件

新增（tracked 候选）：

| 路径 | 作用 |
| --- | --- |
| `config/model-providers/LICENSE` | 上游 MIT LICENSE 原字节（SHA-256 `7f87440f…0438`，blob `b2f4df21…e6ce6`） |
| `config/model-providers/NOTICE.md` | 来源、固定 commit、blob/SHA-256 表、SDK pin/许可、边界与未接线声明 |
| `config/model-providers/upstream/**` | 9 个上游文件 vendored 原件（`package.json`、`providers.json`、`data/{providers,models,provider-models}.json`、`src/registry.ts`、`src/registry-loader.ts`、`src/schemas/{provider,model}.ts`）；完整 models/provider-models 保留以便复算 |
| `config/model-providers/registry.json` | 生成的精简快照：6 provider / 10 model / 7 purpose / SDK pin / 来源与许可 pin（**无价格、无凭据、无端点**） |
| `packages/contracts/v1/model-provider.schema.json` | Draft 2020-12 JSON Schema：Registry、ResolveRequest、ResolvedRoute、Rejection 等（`$defs`） |
| `packages/contracts/generated/model-provider-contract.ts` | 生成 TS 类型 + 严格运行时校验器（`assertModelProviderDto`）；**不是手写、不是 `any`** |
| `scripts/contracts/generate_model_provider_contract.py` | 从 vendored 上游 + schema 确定性重算 `registry.json` 与 TS，逐一核 Git blob/SHA-256/LICENSE，`--check` 防漂移 |
| `crates/archeaxis-domain/src/model_provider.rs` | 编译期内嵌快照、许可/来源/SDK pin/重复 id/未知 provider/model/能力路由校验、七用途 resolver、embedding 不可静默迁移约束 |
| `crates/archeaxis-api/src/runtime/model_providers.rs` | 两个只读 HTTP handler；只通过 Core `Executor`/Store 读取既有 v1 配置 |
| `crates/archeaxis-domain/tests/model_provider.rs` | 9 个领域测试（正/反例） |
| `crates/archeaxis-api/tests/model_provider_api.rs` | 2 个真实 Core router + SQLite HTTP/重启集成测试（合成） |
| `tests/contract/test_model_provider_contract.py` | 7 个 schema/DTO/来源/生成器测试 |
| `workspace/intake/20261225-dsh-backend/R3-MODEL-PROVIDER.md` | 本报告 |

修改（共享文件，仅加本任务所需条目）：

| 路径 | 改动 |
| --- | --- |
| `crates/archeaxis-domain/src/lib.rs` | `pub mod model_provider;` |
| `crates/archeaxis-api/src/runtime/mod.rs` | `mod model_providers;` + 2 条 `.route(...)`（未改其他路由/状态） |
| `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` | §3 `188→190`；§6 with text_worker `188→190`（108 base + 81 runtime pairs on 76 runtime mounts + 1 control），no-worker 仍 110；追加 §74 与 `R277/R278` 两行（避开 egress-bridge 已占用的 R275/R276） |
| `tests/maintenance/test_contract_verification_map.py` | 登记 §74 → COVERAGE/ALSO_CHECKS/CURRENT_CHECK_COMMANDS |
| `tests/contract/test_bulk_schema_matrix.py` | 新增 `model-provider.schema.json` 覆盖状态；并代 egress-bridge 追加其 `public-research-egress.schema.json` 条目（其确认不在其写范围、请求我统一追加） |

说明：`packages/contracts/v1/openapi-outline.yaml` 本任务未改；OpenAPI 注册由 HTTP 合同登记（§74 + 路由表）满足。`docs/current` 其余改动（如 `AAOS-UI-FIRST-EXECUTION-*`、`openapi-outline.yaml`、`core_bridge.rs`）属于并行 egress-bridge，未回滚。

## 2. 验收对照

| 项 | 结论 | 证据/说明 |
| --- | --- | --- |
| A. tracked registry 含五家 provider + 本地 Kokoro 语音；models/capability/SDK pin/license/来源 | **PASS** | `registry.json` 6 providers：`openai/anthropic/gemini/ollama/lmstudio/local-kokoro`；10 models；7 purposes；`sdk_pins` 6 键 |
| A. 缺 LICENSE / 错 SDK 版本 / 不兼容许可 / 重复 id / 未知 provider/model 拒绝 | **PASS（领域层）** | 9 个领域测试覆盖：LICENSE sha 不符 `REGISTRY_LICENSE_MISSING`、缺失字段 `REGISTRY_MALFORMED`、非允许许可 `REGISTRY_LICENSE_UNSUPPORTED`、SDK 许可/版本/安装声明 `REGISTRY_SDK_PIN_INVALID`、重复 provider/model/purpose `REGISTRY_DUPLICATE_ID`、未知 provider/model `REGISTRY_UNKNOWN_PROVIDER`/`REGISTRY_UNKNOWN_MODEL`、能力路由不符 `REGISTRY_ROUTE_CAPABILITY_MISMATCH`、policy 被改 `REGISTRY_POLICY_INVALID` |
| A. 不自动启用/授权、不声称已安装/已调用/真实价格 | **PASS** | `policy` 常量 `read_only=true`、`auto_enable/auto_authorize/credentials_included/real_prices/real_calls/implicit_fallback=false`；全部 `installed=false`；快照无 `pricing/perMillionTokens/apiKey/baseUrl`（领域 + Python 测试断言） |
| B. 七用途 + fast/deep 统一输出 | **PASS** | resolver 测试逐一遍历七用途×两档；输出 `purpose/lane/required_capability/provider/model/sdk/adapter/qualification/execution/fallback/authorization/embedding_identity` |
| B. 默认无隐式跨供应商回退 | **PASS** | 默认 `fallback_mode=none`；带 fallback 候选但未声明 explicit → `IMPLICIT_FALLBACK_REFUSED`（422）；`allow_fallback` 未知字段 → 422；`fallback_mode=auto` → 422 |
| B. 显式 fallback 同能力/注册/许可/无循环无重复/可审计 | **PASS** | explicit 列表逐项校验：跨能力 `FALLBACK_CAPABILITY_MISMATCH`、重复主模型 `FALLBACK_CYCLE`、重复条目 `FALLBACK_DUPLICATE`、未知 `FALLBACK_UNKNOWN_MODEL`、显式空列表 `FALLBACK_CANDIDATES_REQUIRED`；输出 `candidates` 且 `attempted=[]`；上限 8（schema） |
| B. embedding 不可静默迁移 | **PASS** | 既有 v1 binding 模型不同时 `409 NEEDS_INDEX_REBUILD`（默认路由与显式 override 均拒绝）；旧 binding 原样保留；未新增持久化 |
| B. 旧 v1 配置读写/重启/旧 workspace 无损 | **PASS** | 集成测试：GET rev 0 → PUT rev 1；machine PUT 403；stale revision 409；旧 `restore_epoch` 409；改 embedding binding 的 PUT 422 `NEEDS_INDEX_REBUILD`；重启同一 SQLite 后 rev 1、profiles、bindings、resolver 输出逐字节一致；`legacy-qwen-embedding-v0` 旧工作区仍可读、不同 embedding 变更被 409 拒绝且不重写 |
| C. JSON Schema + 生成 DTO + `--check` | **PASS** | schema 通过 Draft202012 校验；TS 由生成器产出并含严格校验器；`generate_model_provider_contract.py --check` 返回 “current”；Python 契约测试 7 项 |
| C. HTTP 合同登记/计数 | **PASS** | §3/§6 = 190；新行 R277/R278；`test_contract_route_inventory`、`test_contract_number_consistency`、`test_contract_verification_map`、`test_bulk_schema_matrix` 全部通过（与 105 项 Python 定向门禁一起） |
| C. 真实 release Core HTTP + SQLite 重启 | **PASS（harness 模式）** | `crates/archeaxis-api/tests/model_provider_api.rs` 用 `archeaxis_api::runtime::router(Executor::open(...))` 真实 Core router + 真实 SQLite；2 测试通过；重启 `drop(app)` 后重新 `Executor::open` 同库再读回。**不是**独立 `archeaxis` 进程/TCP 监听/安装版验收 |
| D. 报告逐项、vendor 溯源、SDK 未装、执行未接 | **PASS** | 本文件 §3–§5 |
| 未调用真实模型/外网/真实 SDK | **PASS** | 代码不 import/不发起网络；测试仅 JSON/HTTP；`execution.real_calls=0`；无凭据；`openai` 包未被导入 |
| 不改 UI/DOT、不发布/不合 main | **PASS** | 未触碰 `frontend/src` UI、`src-tauri`、DOT；未 commit/push/merge |
| 真实供应商/真实 SDK/真实价格/安装版资格 | **UNVERIFIED（有意不做）** | 见 §6 |

## 3. Vendored 来源与许可

- 上游：`CherryHQ/cherry-studio` tag `v2.2.11`，commit `6db105e3e575aae1e969d04e8d0c827e26f1f48a`，独立包 `@cherrystudio/provider-registry` `0.11.3`（`packages/provider-registry`），**MIT**。
- 整应用 Cherry Studio 为 AGPL-3.0：**未复制、未链接、未分发**；只取独立 MIT provider-registry 包的数据/源文件。未取 UI、品牌、图标、模型权重。
- LICENSE：`config/model-providers/LICENSE` 1,078 字节，blob `b2f4df218c7b30f3e5fbe5b4905174c1feee6ce6`，SHA-256 `7f87440f001716646259295ac197ef608a541a8eb099c26e4e159a2f95080438`；`registry.json.catalog` 与 Rust 内嵌字节双重比对。
- 9 个 vendored 文件逐一核 Git blob 与 SHA-256（生成器 + Python 契约测试 + 报告）：`package.json` `eba87111…`；`providers.json`/`data/providers.json` `b8c915da…`；`data/models.json` `f857e8ff…`；`data/provider-models.json` `00ce1b9d…`；`src/registry.ts` `e8115c09…`；`src/registry-loader.ts` `38e8efba…`；`src/schemas/provider.ts` `c6c64189…`；`src/schemas/model.ts` `9ff0cce1…`。与研究报告 §2 一致。
- 快照仅收 6 家、10 模型（上游 `gpt-5`、`gpt-4o-mini`、`text-embedding-3-small`、`claude-sonnet-4-5`、`gemini-2-5-flash`、`gemini-2-5-pro`，加既有本地 `lmstudio/qwen3.5-4b`、`lmstudio/qwen3.8-27b`、`lmstudio/text-embedding-qwen3-embedding-0.6b`、`local-kokoro/kokoro-v1_1-zh`）；**上游 pricing/价格字段在生成时丢弃**；未写端点或凭据。上游 `data/provider-models.json` 保留在 `upstream/` 仅用于复算，运行时不被读取。
- `registry.json` SHA-256 `1e310bbbf4d2fe2f0c3b0c1f5400b09cb8328d501b8068a47f82720496562617`（14,392 字节）；TS SHA-256 `792e21c1a2a1f1df9cd04e30ad640a9b8746f3d2f2d93f491803823470ac3a64`；schema SHA-256 `017222b8ef8c6881ebb055c53f43fe7432cbe293b07621fbb742b4eb977345e5`。
- 许可元数据：`license_evidence` 记录研究报告 §3 + 固定 commit；SDK 许可全文本轮**未 vendored**，仅登记 SPDX/commit/URL 线索；`installed=true` 但无安装证据会被拒绝，`installed=true` 本身在本切片一律被拒绝（见 §4）。

## 4. SDK 实际安装状态（如实）

`registry.json.sdk_pins.*.installed` **全部为 `false`**（`local-kokoro` 无 SDK，pin 为 `null`）。

| SDK pin | 固定版本 | 许可 | 本轮实际状态 |
| --- | --- | --- | --- |
| `openai` Python | 3.76.1 | Apache-2.0 | **固定版本未安装**。CI venv 实测存在 `openai 2.45.0`，但不是 pin 版本、未导入、未调用、不计为已安装 |
| `anthropic` Python | 2.25.0 | Apache-2.0 | 未安装（venv 实测无此包） |
| `google-genai` Python | 3.12.0 | Apache-2.0 | 未安装（venv 实测无此包） |
| `ollama` Python | 0.6.5 | MIT | 未安装（venv 实测无此包） |
| LM Studio Python | 1.5.0（研究候选，未纳入本轮 pin） | MIT | 未安装（venv 实测无此包）；本轮不采用该 Python SDK |
| `@lmstudio/sdk` Node | 2.0.0 | MIT | **既有通道 pin 原样保留**（`services/python-workers/machine/lmstudio_structured.mjs` 读取并校验 version；`config/model-profiles/lm-studio.json` 有 integrity），但本检出被忽略安装目录 `.project-local/tools/lm-studio-sdk/` 与 `services/.../lmstudio-sdk/` 均不存在 → registry `installed=false`，不宣称已安装、不调用 |
| 本地 Kokoro 语音 | 无外部 SDK | `LicenseRef-AAOS-Local-Channel` | 既有本地通道 `src-tauri/src/xiaoqi_voice.rs`（`kokoro-v1_1-zh`），非外部 SDK；**未接线到 resolver** |

复现命令（只读元数据）：`python -c "import importlib.metadata as md; ..."` 得出 `openai 2.45.0 INSTALLED; anthropic/google-genai/ollama/lmstudio NOT_INSTALLED`；`Test-Path .project-local/tools/lm-studio-sdk` 为 `False`；`config/model-profiles/lm-studio-sdk/` 仅有 `package.json`/`package-lock.json`，无 `node_modules`。

## 5. 执行接线边界（不冒充已执行）

| 用途/通道 | 本轮 resolver 输出 | 真实执行状态 |
| --- | --- | --- |
| `answer` / `retest` / `material` / `companion` | 各自 fast/deep 单 provider 候选 | `execution.state="NOT_WIRED"`（hosted）或 `EXISTING_CHANNEL_NOT_WIRED`（lmstudio）；不调用现有 worker/HTTP 通道，不改既有绑定 |
| `document_check` | `gemini/gemini-2-5-flash`(fast) / `gemini/gemini-2-5-pro`(deep) 候选 | **`NOT_WIRED`**；独立 `services/python-workers/machine/document_check.py` 仍读自己的配置，未接入 resolver |
| `embedding` | 固定既有身份 `lmstudio/text-embedding-qwen3-embedding-0.6b`（来自 `semantic.rs` 的 `text-embedding-qwen3-embedding-0.6b`） | **`EXISTING_CHANNEL_NOT_WIRED`**；`semantic.rs` 的 embedding/reranker 固定身份未改；resolver 只读旧 binding 并阻止静默变更 |
| `speech` | `local-kokoro/kokoro-v1_1-zh`，`sdk=null`，`adapter="existing-local-kokoro"` | **`EXISTING_CHANNEL_NOT_WIRED`**；既有本地 Kokoro 通道原样保留，无外部 SDK/网络 |
| 全部 hosted SDK | `sdk` 元数据 + `installed=false` | `NOT_WIRED`；无凭据、无逐次授权、无真实调用 |

## 6. HTTP 合同与路由

新增 2 条（**188 → 190**，无其他新增 HTTP 路由；egress-bridge 确认其未新增路由）：

| 行 | 方法与路径 | 语义 |
| --- | --- | --- |
| R277 | `GET /api/v1/model-providers` | 返回校验后的只读快照；无写、无执行、无凭据；两个 actor 读同一份；校验失败 `503 REGISTRY_*`（内嵌快照正常时不可经 HTTP 触发，领域层反例已测） |
| R278 | `POST /api/v1/model-providers/resolve` | 严格 `ResolveRequest`；成功 `200 ResolvedRoute`；未知/能力不符/隐式/循环/重复/跨能力 fallback/非法请求 `422`；embedding 与既有 binding 不同 `409 NEEDS_INDEX_REBUILD` |

- 合同：`packages/contracts/v1/model-provider.schema.json`（`Registry` 为顶层，`$defs` 含 `ResolveRequest`/`ResolvedRoute`/`Rejection` 等）；TS 严格校验器在 `packages/contracts/generated/model-provider-contract.ts`。
- 文档：`docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` §3 标题 `190 pairs`；§6 `190 addresses (108 base projection … + 81 runtime … on 76 runtime mounts + one session-control pair)`；no-worker 行保持 110；§74 记录本切片与 `R277/R278`。
- `tests/maintenance/test_contract_verification_map.py` 已登记 §74（API 集成测试 + 领域/契约/路由检查）；`tests/contract/test_bulk_schema_matrix.py` 已加 `model-provider.schema.json` 状态条目（并代 egress-bridge 加 `public-research-egress.schema.json` 条目）。
- **未做**：未在 `packages/contracts/v1/openapi-outline.yaml` 增加这两条路径；未生成 `frontend/src` 绑定。HTTP 合同登记已满足任务“OpenAPI 段落或 HTTP 合同 registration”的二选一。

## 7. 实际运行读数

所有命令经 venv Python `D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`；Rust 经 `scripts/runtime/dev.py` + `scripts/ci/cargo_test.bat`（release/offline/locked，共享 target `.project-local/build/cargo`）。证据目录 `.project-local/runs/be268a2d33/`。

| 检查 | 命令（摘要） | 读数 | 收据状态 |
| --- | --- | --- | --- |
| 领域测试 | `cargo test -p archeaxis-domain --test model_provider --release --offline --locked`（run `r3-model-provider-dom-03`） | **9 passed, 0 failed**（4.3s 内测试；含编译 36.8s） | **LOCAL_PASS, source_consistent=true, exit 0** |
| API 集成测试 | `cargo test -p archeaxis-api --test model_provider_api --release --offline --locked`（run `r3-model-provider-api-06`） | **2 passed, 0 failed**（0.03s 内测试；含编译 68.9s） | **LOCAL_PASS, source_consistent=true, exit 0** |
| Python 契约/门禁 | `python -B -m pytest tests/contract/test_model_provider_contract.py tests/contract/test_bulk_schema_matrix.py tests/maintenance/test_contract_route_inventory.py tests/maintenance/test_contract_number_consistency.py tests/maintenance/test_contract_verification_map.py -q` | **105 passed**（其中 model-provider contract 7 项；bulk/route/number/verification 均绿） | 通过（无 dev.py 收据；pytest 退出 0） |
| 生成器一致性 | `python -B scripts/contracts/generate_model_provider_contract.py --check` | `model-provider registry and DTO are current`（退出 0） | 通过 |
| vNext 契约结构 | `python -B scripts/ci/check_vnext_contracts.py` | `contracts-vnext check passed: structure ok and the language boundary agrees on protocol major 1` | 通过 |
| 合同示例/请求体相邻回归 | `python -B -m pytest tests/contract/test_contract_examples.py tests/maintenance/test_request_body_fields.py -q` | **32 passed** | 通过；`git diff --check` 退出 0 |
| 早期领域 run | run `r3-model-provider-dom-01` | 测试 9/9 passed，但编译期间并行任务改动工作树 → `INVALIDATED`（`source_consistent=false`, exit 3） | 不作为收据；已用 dom-03 干净复跑替代 |

说明：`dom-01` 的 `INVALIDATED` 是并行写入导致的工作树指纹变化，不是测试失败；其日志显示 9 passed。`api-01..03` 为编译/测试代码自身的错误修复过程（非最终结论）；`api-04/05` 为旧快照（lmstudio installed=true）的干净通过，`installed` 诚实性修正后以 `api-06` 为最终收据。**最终提交后由 lead 在提交态复跑**；本报告不把并行工作树中的 dirty-run 当作提交后的收据。

关键反例已实按（不是构造上可红）：缺/错 LICENSE、AGPL 许可、SDK 版本不匹配、安装声明、未知 provider/model、重复 id、能力路由不符、未知字段、隐式 fallback、循环、重复、跨能力 fallback、显式空 fallback、未知 fallback、旧 epoch PUT、错误 revision PUT、embedding 变更 PUT / resolver 409。测试用合成 JSON 与临时 SQLite；无真实模型、无外网、无真实凭据。

## 8. 未验项与残余风险

1. **未安装、未调用任何固定版本官方 SDK**；正式真实协议（OpenAI/Anthropic/Google/Ollama/LM Studio）的流式、取消、重试、限流、成本与错误映射未验。
2. **真实供应商资格/授权/服务条款未验**；`authorization="NOT_GRANTED"` 只是 resolver 不授予授权，不代表系统已实现逐次外发授权流程。
3. **执行未接**：resolver 不驱动 `lmstudio_structured.mjs`、`document_check.py`、`semantic.rs` 或 Kokoro；`document_check`/`embedding`/`speech` 的现有执行路径与 registry 的默认选择仍可能不一致，本轮只显式标记 `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED`，没有修复其设置错位。
4. `@lmstudio/sdk` 2.0.0 当前安装目录缺失；真实本地结构化回答/语音需另行恢复并做运行资格验证。
5. fallback 仅支持显式扁平候选链（≤8），不解析任意多跳图；循环检测覆盖“主模型/重复候选”，未建一般图环检测（当前数据模型无多跳边）。
6. registry 内嵌快照；HTTP `503 REGISTRY_*` 路径未通过 HTTP 触发（反例在领域 `from_json` 层），未做二进制篡改/故障注入。
7. 独立 `archeaxis` release 进程的 TCP/鉴权中间件、安装版候选、Owner 验收未验；本切片证据级别是 **local Core router harness + SQLite 重启**。
8. 未做 UI 消费/生成绑定接入（按任务明确不改 UI）；未做 OpenAPI outline 扩展。
9. 仓库 `docs/current` 其他并行改动和 `public-research-egress` 属于 egress-bridge；本报告的 105 项 Python 门禁在其条目追加后同跑通过，但 egress 自己的 Rust/Tauri 收据不在本报告范围内。

## 9. 回滚

- 回滚本切片：删除 §1 新增文件（`config/model-providers/`、`model-provider.schema.json`、`model-provider-contract.ts`、生成器、两套 Rust 模块与测试、契约测试、本报告）；撤销 `crates/archeaxis-domain/src/lib.rs`、`crates/archeaxis-api/src/runtime/mod.rs`、合同文档 §3/§6/§74、`test_contract_verification_map.py`、`test_bulk_schema_matrix.py` 中本任务 hunks（保留 egress-bridge 对 `public-research-egress` 的条目与 R275/R276）。
- 无 schema 升级、无新表、无数据迁移：既有 `model-configuration` 数据与旧工作区不受影响，无需回滚数据。
