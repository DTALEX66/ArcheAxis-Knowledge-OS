# AAOS 未来扩展（F01–F26）后端接入合同

> 生成文件（`scripts/maintenance/generate_backend_capability_contract.py`）；as_of: 2026-12-27；candidate: `31defbdfc5ca9230dd176f73a05ed413f3c31380`；前端交接: `318643c01a62a98ff72f5db02df3b80849f4a5b8`；schema: `aaos.future-extension-backend-contract/v1`。**不要手改。**

## 0. 结论

- F01–F26 全部 PLANNED_NOT_INTEGRATED；integrated/installed/enabled/authorized/ui_action_allowed 全部 false。
- 不新增能力 ID、UI 按钮、页面、菜单或第二桌面壳；DOT 只可显示登记名称/未接状态与原因，不得渲染可执行动作。
- 没有 F 专用 HTTP 端点；本文中的动作/错误类/槽/对象 schema 均为 PROPOSED_NOT_IMPLEMENTED。
- 不得把既有通用能力（jobs、model-providers、context packets、public research egress grants、extensions 只读 worker manifests）当作 F 已接入。
- 接入前仍须按 SUP-045/046/047 与唯一执行记录逐项取证。
- 合计 26 项；状态 `FUTURE_PLANNED`；integrated/installed/enabled/authorized/ui_action_allowed 全为 false。
- 逐项字段与测试要求见同目录 JSON；本文档给出人类可读摘要。

## 1. 当前后端真实能力（存在什么、不存在什么）

- 当前 Core 没有 F01–F26 的专用 HTTP route；未注册的 /plugins、/models 等家族历史上为 404（HTTP 合同 §8）。
- 当前扩展登记面是只读 GET /api/v1/extensions 与 GET /api/v1/extensions/{id}：仅 kind=worker，extension_id 形如 worker.<capability>；manifest 每次读取从 launch 注册的 worker 路由、实际 worker 文件字节、routes.json、capability-map、worker-protocol 与 uv.lock 派生；无缓存/不写库/不启动 worker；execution_verified=false、grants_execution=false、grants_knowledge_acceptance=false（extensions.rs:840-915；extension-manifest.schema.json）。
- 当前没有任何 HTTP 登记、安装、启用、授权、升级或卸载扩展的端点。PUT /api/v1/capabilities/{capability}/enabled 只作用于已注册 capability；不用于 F 扩展。
- 当前 allow-list 的 manifest 字段：extension_id / kind / publisher / version / version_basis / source / route / host / compatibility / refs / dependencies / allowed_actions（仅 health.observe）/ io / permissions / resource_budget / lifecycle / fallback / migration / license / evidence；权限与执行证据字段均为常量 false；license.review=UNVERIFIED。
- 当前 F 编号不是合法 extension_id（schema pattern ^worker\.[a-z0-9][a-z0-9._-]*$），kind 也不是 worker；因此 F01–F26 既不能被当前 registry 派生，也不存在注册入口。
- 当前 Core 没有 allowedSlots / objectTypes / actionSchemas 的槽注册表（源码与 v1 contracts 中检索 allowedSlots/object_types 无命中）；F 的槽/对象/动作全部是待实现合同。
- 当前存在通用 Agent 能力/上下文 packet、受控 machine answer/retest、只读 model-provider registry/resolve plan、固定 destination=public_research 的 egress grant；它们都不是 F 的安装/启用/授权集成。

## 2. Core 拒绝协议（基于现有真实 envelope/码）

> F01–F26 的焦点拒绝类（如 DESTINATION_NOT_ALLOWED / LICENSED...）是拟合同语义类，当前没有任何对应 HTTP 端点或已实现 HTTP 码；接入时必须映射到上述既有结构化错误信封（或新增信封并同步合同/测试），并保持拒绝不写 SQLite/CAS、不产生成功回执。

| 现有合同 | 文件/行 | HTTP | 真实码 | 形状 |
| --- | --- | --- | --- | --- |
| launch auth JSON envelope | crates/archeaxis-api/src/launch.rs:548-603 | 401/403 | AAK-AUTH-001、AAK-AUTH-002 | {"code","message","retryable":false} |
| runtime job error helper | crates/archeaxis-api/src/runtime/mod.rs:963-975 | 409/503 | AAK-CON-002、AAK-CON-003、AAK-WORKER-001 | {"code","message","retryable":(status==503)} |
| capability disabled admission refusal | crates/archeaxis-api/src/runtime/mod.rs:1416-1428 | 409 | AAK-CAP-001 | archeaxis.job-admission-refusal/v1 或 {"code","message","retryable":false} |
| capability settings unreadable | crates/archeaxis-api/src/capabilities.rs:493-504 | 503 | AAK-CAP-002 | archeaxis.capability-refusal/v1 |
| extension admission refusal | crates/archeaxis-api/src/extensions.rs:892-914 | 409/404 | EXTENSION_NOT_ADMITTED、EXT_* | archeaxis.extension-refusal/v1（admission_code）；unknown id 为 404 纯文本 |
| public research egress refusal | crates/archeaxis-api/src/runtime/public_research.rs:6-9 | 403/409/422/503 | public_query_egress_required、public_query_egress_revoked、public_query_egress_expired、public_query_bounds | {"reason_code","knowledge_admission":"not_executed"} |
| reproducible experiment refusal | crates/archeaxis-api/src/research_experiment.rs:37-52 | 403/409/422/404 | AAK-EXP-001、AAK-EXP-002、AAK-EXP-003、AAK-EXP-004、AAK-EXP-006 | {"code","error","message","written":false} |
| legacy error content-type split | docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#5 | 401/403/404/409/422/503 | AAK-AUTH-001、AAK-AUTH-002、AAK-VAL-004、AAK-CON-002、AAK-CON-003 | 认证与 job 路由 JSON；其余旧路由多为 text/plain；不得假设所有错误都有 JSON code |

现有可复用状态映射：
- 未认证/坏令牌/重复头：401 AAK-AUTH-001（现有）
- Origin 头：403 AAK-AUTH-002（现有）
- 能力被禁用：409 AAK-CAP-001（现有执行 admission 路径；F 端点未实现，拟复用）
- 能力状态不可读：503 AAK-CAP-002（现有）
- 幂等冲突/非法状态转移：409 AAK-CON-002 / AAK-CON-003（现有，仅 job 路由 JSON）
- 扩展准入失败：409 EXTENSION_NOT_ADMITTED + EXT_* admission_code（现有 /extensions 只读 detail）
- worker 不可用：503 AAK-WORKER-001（现有 job 执行路径）
- 请求字段非法：422（旧路由纯文本；新路由 JSON 形状各异；F 未实现，接入时冻结）
- 未知对象：404（部分 JSON AAK-VAL-004，部分纯文本）

**F 具体拒绝码：全部拟/待实现（`PLANNED_NOT_IMPLEMENTED`）**；当前没有 F 端点，不声明任何新 HTTP 码已存在。拒绝时不得写 SQLite/CAS、不得产生成功回执。

## 3. 未来 extension manifest 字段合同（拟）

### 3.1 当前只读 manifest 的真实约束（不是 F 的准入）

- 只读路由：GET /api/v1/extensions、GET /api/v1/extensions/:extension_id；handler：`crates/archeaxis-api/src/extensions.rs:840-915`；schema：`packages/contracts/v1/extension-manifest.schema.json`。
- `kind` 仅 `['worker']`；`extension_id` 正则 `^worker\.[a-z0-9][a-z0-9._-]*$`；`manifest_version=1`；publisher 常量 `archeaxis-first-party`；version 模式 `^0\.0\.0\+sha256\.[0-9a-f]{12}$`。
- `apiRange`：`0.1.0` ≤ api < `0.2.0`（依据：Host::current(): env!("CARGO_PKG_VERSION")=0.1.0; major+1）。
- 权限常量：`grants_execution=false`、`grants_knowledge_acceptance=false`、`canonical_writer=rust_core_only`、network/destinations/cost=`NOT_DECLARED_PER_ROUTE`；`execution_verified=false`、`health_observed=false`；`license.review=UNVERIFIED`。
- 登记端点：**无**；安装/启停/卸载/升级端点：**无**；槽注册表：**无**（`slotRegistry=False`）。
- 现有拒绝码（`admission_code`）：EXT_CAPABILITY_INVALID, EXT_WORKER_MISSING, EXT_WORKER_TOO_LARGE, EXT_READ_FAILED, EXT_ROUTE_REGISTRY_MISSING, EXT_ROUTE_REGISTRY_INVALID, EXT_ROUTE_UNDECLARED, EXT_ROUTE_DECLARATION_MISMATCH, EXT_DEPENDENCY_MISSING, EXT_DEPENDENCY_HASH_MISMATCH, EXT_HASH_MISMATCH, EXT_VERSION_MISMATCH, EXT_UNKNOWN_SCHEMA, EXT_UNKNOWN_KIND, EXT_UNKNOWN_EXTENSION, EXT_UNEXPECTED_FIELD, EXT_HOST_MISMATCH, EXT_CAPABILITY_REF_MISMATCH, EXT_AUTHORITY_CLAIM, EXT_DUPLICATE；detail 未准入为 409 `EXTENSION_NOT_ADMITTED`，未知 id 为 404 纯文本。

### 3.2 F01–F26 拟 manifest 字段（全部 `PROPOSED_NOT_IMPLEMENTED`）

字段清单：`extensionId`、`kind`、`semver`、`publisher`、`source{repo,commit,digest}`、`SPDX/license`、`apiRange`、`host{os,arch}`、`depends`、`refs`、`allowedSlots`、`objectTypes`、`actionSchemas`、`permissions`、`networkDestinations`、`resourceLimits`、`audit/testEvidence`、`fallbackRenderer`、`migrationRollback`

- 复用既有 F 编号作为 extensionId；不新增能力 ID；当前 worker.* 正则需扩展 schema 并重新冻结，不得伪造通过。
- 准入规则（拟）：重复/未登记 extensionId 拒绝；签名/许可不明拒绝；版本或宿主/API range 不匹配拒绝；未知 schema/kind 拒绝；槽/对象/动作冲突拒绝；权限越权/未授权外发声明拒绝；无有效审计/测试证据拒绝
- 当前 `currentCanAdmitF=false`；每个 item 的 `manifestPlanned` 给出 extensionId(F 编号)、kind、semver/publisher/source/license（待冻结/UNVERIFIED）、apiRange（当前 host 0.1.0–0.2.0，接入时复核）、host、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。

## 4. 启停、卸载、失败降级、迁移/回滚

- 启停：默认关闭；由 P15 维护启停；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；启用≠授权≠安装≠执行。
- 卸载：移除适配器与派生缓存；保留 Core 业务数据/引用/历史回执；不删除业务数据。
- 失败降级：无授权/引擎缺失/限流/校验失败：明确失败与原因，保留既有数据/旧版本；不伪造结果、不静默降级、不自动重试未知态。
- 迁移/回滚：先备份/预检；版本化迁移；未知字段保留；失败回滚；旧引用/旧版本保留；当前不执行迁移。
- 当前端点：none for F；现有 capability enabled 只作用于已注册 capability；现有 backups 不等同扩展回滚。

## 5. 槽/对象/动作 schema（拟；当前无 slot registry）

| 槽 | 落点页 | 拟动作（PROPOSED） |
| --- | --- | --- |
| research.sourceProvider | P05 | search-source、resolve-metadata、check-fulltext |
| research.methodRecord | P05 | record-method、attach-or-run-experiment、record-rubric |
| research.citationBridge | P05 | read-citation、open-fixed-pdf、propose-return |
| research.agentTask | P05 | plan-agent-task、run-agent-task、cancel-task |
| research.benchmarkSuite | P05 | freeze-benchmark、run-evaluation、read-report |
| research.reviewProtocol | P05 | freeze-review-protocol、request-second-review、record-human-acceptance |
| graph.relationInspector | P05 | inspect-relation、disambiguate-alias、propose-relation |
| graph.incrementalIndex | P05 | plan-incremental-index、rebuild-index、read-graph-status |
| research.simulationAdapter | P05 | freeze-simulation、run-simulation、read-result |
| library.snapshotReader | P02 | read-snapshot、resolve-citation、store-snapshot |
| ai.memoryAdapter | P13 | propose-experience、extract-rules、review-rule-candidate |
| ai.scopeConflictInspector | P13 | inspect-scope、detect-conflict、record-adoption-impact |
| settings.trainingExperiment | P19 | declare-training-experiment、run-training-experiment、rollback-experiment |
| settings.providerBudget | P19 | inspect-provider、inspect-budget、resolve-call-qualification |
| settings.egressPolicy | P19 | read-egress-policy、propose-destination-grant、revoke-grant |
| exchange.syncAdapter | GLOBAL-COLLAB | plan-sync、resolve-three-way-conflict、recover-key |
| job.receiptView | P22 | plan-limited-job、run-limited-job、cancel-limited-job、read-receipt |
| settings.extensionRegistry | P15 | register-extension、inspect-extension、disable-extension |
| content.staticRenderer | GLOBAL-COLLAB | render-static-content、review-external-producer |
| settings.apiAdapter | P15 | register-api-adapter、invoke-api-adapter、read-receipt |
| settings.cliAdapter | P15 | declare-cli-adapter、invoke-cli-adapter、read-receipt |
| settings.sdkAdapter | P15 | declare-sdk-adapter、invoke-sdk-adapter、read-receipt |
| settings.mcpAdapter | P15 | declare-mcp-adapter、invoke-mcp-tool、revoke-grant |
| exchange.orchestrationHandoff | GLOBAL-COLLAB | handoff-external-orchestration、read-handoff-receipt |
| exchange.lossReport | P16 | compare-roundtrip、record-loss-report、resolve-conflict |
| settings.installLifecycle | P15 | verify-license、download-extension、install-extension、rollback-extension |

每个动作的拟 schema id 为 `archeaxis.future-action/<Fxx>/<action>/v1`，状态 `PROPOSED_NOT_IMPLEMENTED`。对象类型在该项 `slotObjectActionPlanned.objectTypesPlanned` 中列为拟对象+固定版本+来源/证据引用+回执。**这些不是现有 slot registry 或可点击按钮。**

## 6. 测试要求

- 新增或扩展现有 Rust 集成测试，参照 crates/archeaxis-api/tests/extensions_api.rs、capability_fail_closed.rs、contract_auth_boundaries.rs、contract_conflict_rules.rs、contract_machine_*.rs。
- 新增或扩展 Python 合同测试，参照 tests/contract/test_extension_manifest_contract.py / test_model_provider_contract.py / test_reproducible_experiment_contract.py。
- 每项必须覆盖：正路径、未授权/撤权拒绝、版本/宿主/API range 不匹配、禁用/卸载、失败降级、幂等/冲突、未知态不重试、迁移/回滚、审计读回。
- 测试不得调用真实模型/外网（除非另有明确授权与隔离）；不得以 mock 代替真实 Core e2e 就宣称接入。

## 7. F01–F26 逐项后端合同

### F01 学术数据库检索与专用连接器/全文资格

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P1–P2`；落点 P05 研究空间。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`research.sourceProvider`；拟类型：Provider/Adapter（拟）；候选：Elicit / OpenAlex / Semantic Scholar / Scite。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：联网检索与来源访问按用途/目的地授权；未授权不发请求；摘要与全文资格分开；授权范围含对象/用途/目的地/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟仅经 Core 逐目的地授权（当前无 F 网络实现；默认无）；凭据不返回明文。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：断网/付费墙/限流/来源不合法：保留已缓存来源与原文链接，明确显示未取得及原因，不伪造结果；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F01`、kind=`Provider/Adapter（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=research.sourceProvider 绑定的对象（F01 Elicit / OpenAlex / Semantic Scholar / Scite 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=search-source→archeaxis.future-action/F01/search-source/v1；resolve-metadata→archeaxis.future-action/F01/resolve-metadata/v1；check-fulltext→archeaxis.future-action/F01/check-fulltext/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：DESTINATION_NOT_ALLOWED, SOURCE_NOT_LICENSED, RATE_LIMITED, FULLTEXT_UNAVAILABLE, STALE_CITATION；拒绝不写库、不产生成功回执。
- 验收：版本锁检索、匹配 DOI、全文资格/摘要/不可访问分开，旧引用可回落；未授权不外发。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：版本锁检索、匹配 DOI、全文资格/摘要/不可访问分开，旧引用可回落；未授权不外发。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F02 专业方法、实验、结果/Rubric 与研发项目版本线

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P2`；落点 P05 研究空间。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`research.methodRecord`；拟类型：Worker/Adapter（拟）；候选：RSpace / eLabFTW / OSF / RO-Crate。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：本地记录；调用专业宿主/外部执行需单独授权与隔离；授权范围含对象/用途/目的地/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：无引擎时仅登记计划与外部交接；不可复算时明确标注，不冒结果；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F02`、kind=`Worker/Adapter（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=research.methodRecord 绑定的对象（F02 RSpace / eLabFTW / OSF / RO-Crate 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=record-method→archeaxis.future-action/F02/record-method/v1；attach-or-run-experiment→archeaxis.future-action/F02/attach-or-run-experiment/v1；record-rubric→archeaxis.future-action/F02/record-rubric/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：UNSUPPORTED_UNIT, ALGORITHM_VERSION_MISSING, ARTIFACT_HASH_MISMATCH；拒绝不写库、不产生成功回执。
- 验收：两次同题实验固定参数、单位、版本、原始数据、人工 rubric、复现实验结果。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：两次同题实验固定参数、单位、版本、原始数据、人工 rubric、复现实验结果。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F03 Zotero / PaperQA2 科研工作流衔接

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P1–P2`；落点 P05 研究空间。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`research.citationBridge`；拟类型：Adapter（拟）；候选：Zotero / PaperQA2 / Semantic Scholar。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：读取本地 Zotero 数据需用户授权；默认不写回真实库；授权范围含对象/用途/目的地/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：无 Zotero 时保留本地书目与 PDF；缺全文显示缺失，不用摘要冒充全文；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F03`、kind=`Adapter（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=research.citationBridge 绑定的对象（F03 Zotero / PaperQA2 / Semantic Scholar 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=read-citation→archeaxis.future-action/F03/read-citation/v1；open-fixed-pdf→archeaxis.future-action/F03/open-fixed-pdf/v1；propose-return→archeaxis.future-action/F03/propose-return/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：SOURCE_VERSION_MISMATCH, ATTACHMENT_MISSING, WRITE_TO_EXTERNAL_LIBRARY_FORBIDDEN；拒绝不写库、不产生成功回执。
- 验收：固定引用双向回读、来源断裂、旧 PDF 注释与新版本不串。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：固定引用双向回读、来源断裂、旧 PDF 注释与新版本不串。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F04 Asta / 科研 Agent / Intern-S2 / 端砚候选

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P3`；落点 P05 研究空间。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`research.agentTask`；拟类型：Worker/Tool（拟）；候选：Asta / Intern-S2 / Elicit Research Agent。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：模型调用与外部执行需逐用途授权；预算/范围明确；撤权迟回拒绝；授权范围含对象/用途/目的地/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟仅经 Core 逐目的地授权（当前无 F 网络实现；默认无）；凭据不返回明文。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：无授权/无模型/超预算：不发起，保留计划与失败原因；不显示成功；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F04`、kind=`Worker/Tool（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=research.agentTask 绑定的对象（F04 Asta / Intern-S2 / Elicit Research Agent 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=plan-agent-task→archeaxis.future-action/F04/plan-agent-task/v1；run-agent-task→archeaxis.future-action/F04/run-agent-task/v1；cancel-task→archeaxis.future-action/F04/cancel-task/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：MODEL_NOT_AUTHORIZED, BUDGET_EXCEEDED, TASK_CANCELLED, LATE_RESULT_REJECTED；拒绝不写库、不产生成功回执。
- 验收：受控公开问题，逐来源任务记录、等待、真实回执/失败/停止；不冒已接。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：受控公开问题，逐来源任务记录、等待、真实回执/失败/停止；不冒已接。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F05 AstaBench / OpenScholar 研究线索资格

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P2`；落点 P05 研究空间。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`research.benchmarkSuite`；拟类型：Worker/Tool（拟）；候选：AstaBench / OpenScholar。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：基准/模型/样本与预算按用途授权；测试隔离；未授权不发起；授权范围含对象/用途/目的地/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：未冻结基准/隔离失败/无授权：拒绝执行并保留原因，不冒评测结果；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F05`、kind=`Worker/Tool（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=research.benchmarkSuite 绑定的对象（F05 AstaBench / OpenScholar 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=freeze-benchmark→archeaxis.future-action/F05/freeze-benchmark/v1；run-evaluation→archeaxis.future-action/F05/run-evaluation/v1；read-report→archeaxis.future-action/F05/read-report/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：BENCHMARK_NOT_FROZEN, MODEL_NOT_AUTHORIZED, TEST_ISOLATION_BROKEN；拒绝不写库、不产生成功回执。
- 验收：冻结基准与数据隔离；真实任务记录；同输入可复算；不混同已有 B04 只读 benchmark 路由。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：冻结基准与数据隔离；真实任务记录；同输入可复算；不混同已有 B04 只读 benchmark 路由。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F06 自动文献综述、专业依据核验、真人研究验收

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P2`；落点 P05 研究空间。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`research.reviewProtocol`；拟类型：Plugin/Worker（拟）；候选：人工研究验收流程 / 多审阅人协议（待选型）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：真人审阅与最终接受只能由人；协议需冻结；外部审阅需单独授权；授权范围含对象/用途/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：缺第二审阅/证据快照/协议冻结：不产生已验收结论，保留未决；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F06`、kind=`Plugin/Worker（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=research.reviewProtocol 绑定的对象（F06 人工研究验收流程 / 多审阅人协议（待选型） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=freeze-review-protocol→archeaxis.future-action/F06/freeze-review-protocol/v1；request-second-review→archeaxis.future-action/F06/request-second-review/v1；record-human-acceptance→archeaxis.future-action/F06/record-human-acceptance/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：PROTOCOL_NOT_FROZEN, SECOND_REVIEW_MISSING, EVIDENCE_SNAPSHOT_MISSING；拒绝不写库、不产生成功回执。
- 验收：协议冻结、独立第二审阅、证据快照与真人接受；不得由模型或 Reviewer=agent 代签。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：协议冻结、独立第二审阅、证据快照与真人接受；不得由模型或 Reviewer=agent 代签。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F07 GraphRAG 多跳、别名消歧、自动实体关系推断

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P2`；落点 P05 研究空间。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`graph.relationInspector`；拟类型：Worker/Adapter（拟）；候选：GraphRAG / LightRAG / PageIndex（候选）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：关系推断只作候选；来源/版本/用途授权；不得自动改写知识真值；范围含对象/用途/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：歧义/来源撤销/图版本过期：不产出确定关系，保留不确定；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F07`、kind=`Worker/Adapter（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=graph.relationInspector 绑定的对象（F07 GraphRAG / LightRAG / PageIndex（候选） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=inspect-relation→archeaxis.future-action/F07/inspect-relation/v1；disambiguate-alias→archeaxis.future-action/F07/disambiguate-alias/v1；propose-relation→archeaxis.future-action/F07/propose-relation/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：UNSUPPORTED_RELATION, ALIAS_AMBIGUOUS, SOURCE_REVOKED, STALE_GRAPH_VERSION；拒绝不写库、不产生成功回执。
- 验收：多跳关系、别名消歧、关系来源与版本固定；推断关系与人工/导入来源分列。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：多跳关系、别名消歧、关系来源与版本固定；推断关系与人工/导入来源分列。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F08 连续增量图索引与大型图布局

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P2`；落点 P05 研究空间。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`graph.incrementalIndex`；拟类型：Worker/Tool（拟）；候选：LightRAG / PageIndex（候选可重建索引）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：索引仅为派生可重建数据，不写知识真值；资源预算/隔离授权；范围含对象/用途/资源上限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：schema 不匹配/超限：停止并保留旧索引，不破坏既有读取；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F08`、kind=`Worker/Tool（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=graph.incrementalIndex 绑定的对象（F08 LightRAG / PageIndex（候选可重建索引） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=plan-incremental-index→archeaxis.future-action/F08/plan-incremental-index/v1；rebuild-index→archeaxis.future-action/F08/rebuild-index/v1；read-graph-status→archeaxis.future-action/F08/read-graph-status/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：INDEX_SCHEMA_MISMATCH, GRAPH_TOO_LARGE, RESOURCE_LIMIT_EXCEEDED；拒绝不写库、不产生成功回执。
- 验收：增量索引/大图布局在资源上限内；旧索引可读；可重建；失败不污染 Canonical。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：增量索引/大图布局在资源上限内；旧索引可读；可重建；失败不污染 Canonical。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F09 参数仿真、单位算法版本、初始条件、结果/实验记录，Manim/浏览器计算/Python/WASM 候选

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P2`；落点 P05 研究空间。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`research.simulationAdapter`；拟类型：Worker/Tool（拟）；候选：Manim / 浏览器计算 / Python / WASM（待分别审查隔离）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：执行引擎/计算需隔离与资源配额授权；结果先候选；范围含对象/用途/资源上限/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：引擎缺失/沙箱拒绝/输出哈希不符：拒绝并保留原因，不冒结果；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F09`、kind=`Worker/Tool（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=research.simulationAdapter 绑定的对象（F09 Manim / 浏览器计算 / Python / WASM（待分别审查隔离） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=freeze-simulation→archeaxis.future-action/F09/freeze-simulation/v1；run-simulation→archeaxis.future-action/F09/run-simulation/v1；read-result→archeaxis.future-action/F09/read-result/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：UNIT_UNSUPPORTED, ENGINE_UNAVAILABLE, SANDBOX_DENIED, OUTPUT_HASH_MISMATCH；拒绝不写库、不产生成功回执。
- 验收：参数仿真、单位/算法版本、初始条件与结果记录可复算；各形态独立安全验收。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：参数仿真、单位/算法版本、初始条件与结果记录可复算；各形态独立安全验收。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F10 Kiwix 离线检索、Webrecorder / ReplayWeb.page 网页快照、SearXNG 候选、Wikidata 仅线索

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P1`；落点 P02 知识库。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`library.snapshotReader`；拟类型：Renderer/Adapter（拟）；候选：Kiwix / Webrecorder / ReplayWeb.page / SearXNG / Wikidata（仅线索）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：离线检索/网页快照读取需来源许可；联网抓取必须逐目的地授权；Wikidata 仅线索；范围含对象/目的地/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟仅经 Core 逐目的地授权（当前无 F 网络实现；默认无）；凭据不返回明文。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：快照哈希不符/不支持/未授权联网：只读既有来源并说明缺失，不伪造；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F10`、kind=`Renderer/Adapter（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=library.snapshotReader 绑定的对象（F10 Kiwix / Webrecorder / ReplayWeb.page / SearXNG / Wikidata（仅线索） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=read-snapshot→archeaxis.future-action/F10/read-snapshot/v1；resolve-citation→archeaxis.future-action/F10/resolve-citation/v1；store-snapshot→archeaxis.future-action/F10/store-snapshot/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：SNAPSHOT_HASH_MISMATCH, NETWORK_NOT_AUTHORIZED, UNSUPPORTED_SNAPSHOT；拒绝不写库、不产生成功回执。
- 验收：离线检索与网页快照可回查、哈希固定；网络未授权不外发；未核原文不冒独立依据。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：离线检索与网页快照可回查、哈希固定；网络未授权不外发；未核原文不冒独立依据。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F11 外部模型/软件归纳经验知识、规则与技能、自动提炼候选及跨会话/客户端范围

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P0–P1`；落点 P13 AI 知识与项目记忆。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`ai.memoryAdapter`；拟类型：Adapter/Worker（拟）；候选：外部模型/软件经验归纳适配（待选型与许可核验）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：外部模型/软件调用需按用途/目的地授权；经验/规则只作候选，须人工审阅采用；范围含对象/用途/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟仅经 Core 逐目的地授权（当前无 F 网络实现；默认无）；凭据不返回明文。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：未授权/越界：不调用、不落候选；保留来源与失败原因；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F11`、kind=`Adapter/Worker（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=ai.memoryAdapter 绑定的对象（F11 外部模型/软件经验归纳适配（待选型与许可核验） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=propose-experience→archeaxis.future-action/F11/propose-experience/v1；extract-rules→archeaxis.future-action/F11/extract-rules/v1；review-rule-candidate→archeaxis.future-action/F11/review-rule-candidate/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：ADOPTION_REQUIRES_REVIEW, MODEL_NOT_AUTHORIZED, SCOPE_MISMATCH；拒绝不写库、不产生成功回执。
- 验收：外部经验/规则/技能提炼为候选，跨会话/客户端范围明确；审查采用与真实使用分开。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：外部经验/规则/技能提炼为候选，跨会话/客户端范围明确；审查采用与真实使用分开。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F12 跨项目范围、冲突/变化/失效线索、授权后真实采用影响

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P0–P1`；落点 P13 AI 知识与项目记忆。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`ai.scopeConflictInspector`；拟类型：Tool/Adapter（拟）；候选：现有 context grant / 知识版本与采用链（扩展）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：只读检查授权/范围/用途与版本冲突；不得扩权；授权需 current；范围含对象/用途/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：grant 过期/撤销/用途不符：拒绝读到越界内容，显示冲突；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F12`、kind=`Tool/Adapter（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=ai.scopeConflictInspector 绑定的对象（F12 现有 context grant / 知识版本与采用链（扩展） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=inspect-scope→archeaxis.future-action/F12/inspect-scope/v1；detect-conflict→archeaxis.future-action/F12/detect-conflict/v1；record-adoption-impact→archeaxis.future-action/F12/record-adoption-impact/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：GRANT_EXPIRED_OR_REVOKED, SCOPE_CONFLICT, PURPOSE_MISMATCH；拒绝不写库、不产生成功回执。
- 验收：跨项目范围、冲突/变化/失效线索与授权后真实采用影响可读回；撤权迟回拒绝。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：跨项目范围、冲突/变化/失效线索与授权后真实采用影响可读回；撤权迟回拒绝。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F13 可选参数训练实验、资源及回滚

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P4`；落点 P19 系统与可靠性。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`settings.trainingExperiment`；拟类型：Worker/Plugin（拟）；候选：本地参数训练实验（候选；需显式同意与资源预算）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：训练需显式同意、资源预算与回滚；默认关闭；模型/数据/用途授权；范围含对象/用途/资源/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：未同意/基座模型未固定/超预算：不发起训练，保留计划；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F13`、kind=`Worker/Plugin（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=settings.trainingExperiment 绑定的对象（F13 本地参数训练实验（候选；需显式同意与资源预算） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=declare-training-experiment→archeaxis.future-action/F13/declare-training-experiment/v1；run-training-experiment→archeaxis.future-action/F13/run-training-experiment/v1；rollback-experiment→archeaxis.future-action/F13/rollback-experiment/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：TRAINING_NOT_CONSENTED, BASE_MODEL_UNPINNED, RESOURCE_BUDGET_EXCEEDED；拒绝不写库、不产生成功回执。
- 验收：可选参数训练实验有同意、资源、回滚与结果记录；当前无训练端点/表/runner。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：可选参数训练实验有同意、资源、回滚与结果记录；当前无训练端点/表/runner。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F14 将更多 Provider、FAST/DEEP、8GB 排队、预算/真实额度以及调用资格逐项取证

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P0–P1`；落点 P19 系统与可靠性。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`settings.providerBudget`；拟类型：Provider/Adapter（拟）；候选：更多 Provider / FAST-DEEP / 本地 8GB 排队 / 预算与额度（按项取证）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：调用资格按 provider/model/用途/预算/凭据状态；无额度不阻塞普通保存；范围含对象/用途/目的地/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟仅经 Core 逐目的地授权（当前无 F 网络实现；默认无）；凭据不返回明文。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：provider 不可用/身份不符/超额度/凭据不可读：不调用并显示原因；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F14`、kind=`Provider/Adapter（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=settings.providerBudget 绑定的对象（F14 更多 Provider / FAST-DEEP / 本地 8GB 排队 / 预算与额度（按项取证） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=inspect-provider→archeaxis.future-action/F14/inspect-provider/v1；inspect-budget→archeaxis.future-action/F14/inspect-budget/v1；resolve-call-qualification→archeaxis.future-action/F14/resolve-call-qualification/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：PROVIDER_UNAVAILABLE, MODEL_IDENTITY_MISMATCH, QUOTA_EXCEEDED, CREDENTIAL_UNREADABLE；拒绝不写库、不产生成功回执。
- 验收：更多 provider、FAST/DEEP、8GB 排队、真实预算/额度与调用资格逐项取证；当前只有只读 registry/plan resolve。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：更多 provider、FAST/DEEP、8GB 排队、真实预算/额度与调用资格逐项取证；当前只有只读 registry/plan resolve。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F15 全局联网/外发/日志策略、数据出境和目的地、受控凭据引用

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P0`；落点 P19 系统与可靠性。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`settings.egressPolicy`；拟类型：Core policy/Plugin（拟）；候选：现有 public research egress grant + 凭据引用（扩展为全局策略）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：全局联网/外发/日志/出境策略；当前 egress grant 仅固定 public_research 目的地；凭据不返回明文；范围含用途/目的地/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟仅经 Core 逐目的地授权（当前无 F 网络实现；默认无）；凭据不返回明文。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：策略不可读/目的地不允许/凭据风险：fail closed，不发起外发；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F15`、kind=`Core policy/Plugin（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=settings.egressPolicy 绑定的对象（F15 现有 public research egress grant + 凭据引用（扩展为全局策略） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=read-egress-policy→archeaxis.future-action/F15/read-egress-policy/v1；propose-destination-grant→archeaxis.future-action/F15/propose-destination-grant/v1；revoke-grant→archeaxis.future-action/F15/revoke-grant/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：EGRESS_NOT_AUTHORIZED, DESTINATION_NOT_ALLOWED, CREDENTIAL_LEAK_RISK, POLICY_UNREADABLE；拒绝不写库、不产生成功回执。
- 验收：全局策略、数据出境/目的地、受控凭据引用与撤销可读回；当前只有公共研究目的地的 grant/revoke。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：全局策略、数据出境/目的地、受控凭据引用与撤销可读回；当前只有公共研究目的地的 grant/revoke。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F16 跨设备同步、协作、三方冲突、加密密钥恢复与移动适配

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P1`；落点 GLOBAL-COLLAB 协作与跨端（规划）。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`exchange.syncAdapter`；拟类型：Adapter/Protocol（拟）；候选：跨设备同步/协作/密钥恢复（未来；无当前集成）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：跨端同步/协作/密钥恢复需设备/用户/加密授权；本地备份不等于同步；范围含对象/设备/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：协议不匹配/密钥不可用/三方冲突：保留本地副本与冲突，不覆盖；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F16`、kind=`Adapter/Protocol（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=exchange.syncAdapter 绑定的对象（F16 跨设备同步/协作/密钥恢复（未来；无当前集成） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=plan-sync→archeaxis.future-action/F16/plan-sync/v1；resolve-three-way-conflict→archeaxis.future-action/F16/resolve-three-way-conflict/v1；recover-key→archeaxis.future-action/F16/recover-key/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：SYNC_PROTOCOL_MISMATCH, KEY_UNAVAILABLE, THREE_WAY_CONFLICT, STALE_READ_POSITION；拒绝不写库、不产生成功回执。
- 验收：跨设备同步、协作、三方冲突、密钥恢复与移动适配；当前无同步/密钥后端面。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：跨设备同步、协作、三方冲突、密钥恢复与移动适配；当前无同步/密钥后端面。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F17 新增受限 Job 的主体与对象、预算、状态/检查点/回执和受限 runner

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P2`；落点 P22 受限任务与回执。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`job.receiptView`；拟类型：Worker/Runner（拟）；候选：受限 Job / Runner（在既有 jobs 上扩展）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：主体/对象/步骤/预算/runner 资格逐项授权；无授权不执行；范围含对象/用途/资源/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：计划哈希不符/超预算/runner 未资格/迟到结果：拒绝且不产生成功回执；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F17`、kind=`Worker/Runner（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=job.receiptView 绑定的对象（F17 受限 Job / Runner（在既有 jobs 上扩展） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=plan-limited-job→archeaxis.future-action/F17/plan-limited-job/v1；run-limited-job→archeaxis.future-action/F17/run-limited-job/v1；cancel-limited-job→archeaxis.future-action/F17/cancel-limited-job/v1；read-receipt→archeaxis.future-action/F17/read-receipt/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：PLAN_HASH_MISMATCH, BUDGET_EXCEEDED, RUNNER_NOT_QUALIFIED, LATE_RESULT_REJECTED；拒绝不写库、不产生成功回执。
- 验收：新增受限 Job 的主体/对象、预算、状态/检查点/回执与受限 runner；当前 jobs 无这些字段。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：新增受限 Job 的主体/对象、预算、状态/检查点/回执与受限 runner；当前 jobs 无这些字段。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F18 Worker / Plugin / Skill / Provider / Tool 的独立身份、版本与接入资格

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P1`；落点 P15 资源与扩展。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`settings.extensionRegistry`；拟类型：Registry/Plugin（拟）；候选：现有 B08 read-only typed worker registry（扩展为 F 身份/安装资格）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：独立身份/版本/签名/许可/宿主/槽/对象/动作/权限与实测证据；当前只有只读 worker manifest；范围含对象/用途/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：重复/签名/宿主/版本/未知 schema/冲突槽：拒绝；不启动 worker；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F18`、kind=`Registry/Plugin（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=settings.extensionRegistry 绑定的对象（F18 现有 B08 read-only typed worker registry（扩展为 F 身份/安装资格） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=register-extension→archeaxis.future-action/F18/register-extension/v1；inspect-extension→archeaxis.future-action/F18/inspect-extension/v1；disable-extension→archeaxis.future-action/F18/disable-extension/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：DUPLICATE_EXTENSION, SIGNATURE_INVALID, HOST_MISMATCH, SLOT_CONFLICT, UNKNOWN_SCHEMA；拒绝不写库、不产生成功回执。
- 验收：Worker/Plugin/Skill/Provider/Tool 独立身份、版本与接入资格；当前仅 worker kind 只读；无 HTTP 注册/启停/卸载。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：Worker/Plugin/Skill/Provider/Tool 独立身份、版本与接入资格；当前仅 worker kind 只读；无 HTTP 注册/启停/卸载。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F19 外部内容静态受限呈现、外部生产者与审阅守门

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P1–P2`；落点 GLOBAL-COLLAB 协作与跨端（规划）。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`content.staticRenderer`；拟类型：Renderer（拟）；候选：外部内容静态受限呈现（声明式、无脚本；未来）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：仅静态/受限内容；不运行脚本、不抓网页；外部生产者内容需人工审阅；范围含对象/用途。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：活动内容/未知 schema/外链抓取：阻止呈现并说明原因；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F19`、kind=`Renderer（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=content.staticRenderer 绑定的对象（F19 外部内容静态受限呈现（声明式、无脚本；未来） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=render-static-content→archeaxis.future-action/F19/render-static-content/v1；review-external-producer→archeaxis.future-action/F19/review-external-producer/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：UNSAFE_ACTIVE_CONTENT, EXTERNAL_FETCH_BLOCKED, UNKNOWN_CONTENT_SCHEMA；拒绝不写库、不产生成功回执。
- 验收：外部内容静态受限呈现、外部生产者与审阅守门；当前 OpenMAIC 候选仍 inert，无外部 HTML 执行。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：外部内容静态受限呈现、外部生产者与审阅守门；当前 OpenMAIC 候选仍 inert，无外部 HTML 执行。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F20 API 专用适配，登记方向、版本、对象、权限、拒绝与读回

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P1–P2`；落点 P15 资源与扩展。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`settings.apiAdapter`；拟类型：API Adapter（拟）；候选：外部 API 专用适配器（待逐项选择）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：按目的/目的地/对象/版本授权；未授权不发起；未知字段策略显式；范围含对象/用途/目的地/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟仅经 Core 逐目的地授权（当前无 F 网络实现；默认无）；凭据不返回明文。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：版本/限流/对象范围不符/未知字段：拒绝或明确降级，不丢字段；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F20`、kind=`API Adapter（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=settings.apiAdapter 绑定的对象（F20 外部 API 专用适配器（待逐项选择） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=register-api-adapter→archeaxis.future-action/F20/register-api-adapter/v1；invoke-api-adapter→archeaxis.future-action/F20/invoke-api-adapter/v1；read-receipt→archeaxis.future-action/F20/read-receipt/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：API_VERSION_MISMATCH, RATE_LIMITED, OBJECT_SCOPE_MISMATCH, UNKNOWN_FIELD_POLICY；拒绝不写库、不产生成功回执。
- 验收：API 专用适配登记方向/版本/对象/权限/拒绝/读回；当前只有通用 loopback Core API，不是外部 API 适配。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：API 专用适配登记方向/版本/对象/权限/拒绝/读回；当前只有通用 loopback Core API，不是外部 API 适配。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F21 CLI 专用适配范围与输入输出/错误/停止回执

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P2`；落点 P15 资源与扩展。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`settings.cliAdapter`；拟类型：CLI Adapter（拟）；候选：外部 CLI 专用适配（待逐项选择）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：允许的 CLI/参数/工作目录/对象与版本；沙箱/隔离；未授权不执行；范围含对象/用途/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：CLI 不允许/版本不符/非零退出/产物被改：保留 stderr/退出码，不冒成功；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F21`、kind=`CLI Adapter（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=settings.cliAdapter 绑定的对象（F21 外部 CLI 专用适配（待逐项选择） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=declare-cli-adapter→archeaxis.future-action/F21/declare-cli-adapter/v1；invoke-cli-adapter→archeaxis.future-action/F21/invoke-cli-adapter/v1；read-receipt→archeaxis.future-action/F21/read-receipt/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：CLI_NOT_ALLOWED, VERSION_MISMATCH, EXIT_NONZERO, ARTIFACT_TAMPERED；拒绝不写库、不产生成功回执。
- 验收：CLI 专用适配范围、输入输出/错误/停止回执与产物哈希；当前无 CLI 适配器路由。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：CLI 专用适配范围、输入输出/错误/停止回执与产物哈希；当前无 CLI 适配器路由。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F22 SDK 专用适配、版本与宿主匹配资格

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P1–P2`；落点 P15 资源与扩展。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`settings.sdkAdapter`；拟类型：SDK Adapter（拟）；候选：外部 SDK 专用适配（待版本/许可核验）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：SDK 版本/宿主/依赖/许可与调用授权；未授权不加载/不调用；范围含对象/用途/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：ABI/依赖/宿主不匹配：拒绝且隔离，不加载不兼容 SDK；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F22`、kind=`SDK Adapter（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=settings.sdkAdapter 绑定的对象（F22 外部 SDK 专用适配（待版本/许可核验） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=declare-sdk-adapter→archeaxis.future-action/F22/declare-sdk-adapter/v1；invoke-sdk-adapter→archeaxis.future-action/F22/invoke-sdk-adapter/v1；read-receipt→archeaxis.future-action/F22/read-receipt/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：SDK_ABI_MISMATCH, DEPENDENCY_MISSING, HOST_UNSUPPORTED；拒绝不写库、不产生成功回执。
- 验收：SDK 专用适配、版本与宿主匹配资格；当前无 SDK 适配面。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：SDK 专用适配、版本与宿主匹配资格；当前无 SDK 适配面。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F23 MCP 实际对象边界、用户授权、外发和失败回执

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P2`；落点 P15 资源与扩展。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`settings.mcpAdapter`；拟类型：MCP Adapter（拟）；候选：MCP 工具适配（未来；无当前 MCP 安装/运行时）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：MCP 工具描述不是授权；用户逐工具/对象/目的授权；外发与注入防护；撤权立即拒绝；范围含对象/用途/目的地/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟仅经 Core 逐目的地授权（当前无 F 网络实现；默认无）；凭据不返回明文。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：schema 漂移/授权撤销/疑似注入：拒绝且保留回执；工具描述不得当权威；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F23`、kind=`MCP Adapter（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=settings.mcpAdapter 绑定的对象（F23 MCP 工具适配（未来；无当前 MCP 安装/运行时） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=declare-mcp-adapter→archeaxis.future-action/F23/declare-mcp-adapter/v1；invoke-mcp-tool→archeaxis.future-action/F23/invoke-mcp-tool/v1；revoke-grant→archeaxis.future-action/F23/revoke-grant/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：TOOL_DESCRIPTION_NOT_AUTHORITY, SCHEMA_DRIFT, GRANT_REVOKED, INJECTION_SUSPECTED；拒绝不写库、不产生成功回执。
- 验收：MCP 实际对象边界、用户授权、外发与失败回执；当前无 MCP 适配器/transport 集成声明。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：MCP 实际对象边界、用户授权、外发与失败回执；当前无 MCP 适配器/transport 集成声明。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F24 复杂自动编排走独立外部执行/协作路径

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P3`；落点 GLOBAL-COLLAB 协作与跨端（规划）。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`exchange.orchestrationHandoff`；拟类型：Adapter/Handoff（拟）；候选：WORK-LAB 等外部编排（项目边界外）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：复杂编排在外部；交接需对象/版本/目的地/用途授权；外部结果仅候选，不等于 AAOS 接受；范围含对象/用途/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟仅经 Core 逐目的地授权（当前无 F 网络实现；默认无）；凭据不返回明文。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：未授权交接/版本不符/结果未被接受：保留 handoff 与失败原因，不冒已采用；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F24`、kind=`Adapter/Handoff（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=exchange.orchestrationHandoff 绑定的对象（F24 WORK-LAB 等外部编排（项目边界外） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=handoff-external-orchestration→archeaxis.future-action/F24/handoff-external-orchestration/v1；read-handoff-receipt→archeaxis.future-action/F24/read-handoff-receipt/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：EXTERNAL_HANDOFF_UNAUTHORIZED, REFERENCE_VERSION_MISMATCH, RESULT_NOT_ACCEPTED；拒绝不写库、不产生成功回执。
- 验收：复杂自动编排走独立外部执行/协作路径，交接与回流有版本/授权/回执；AAOS 不建第二编排平台。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：复杂自动编排走独立外部执行/协作路径，交接与回流有版本/授权/回执；AAOS 不建第二编排平台。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F25 外部工具的双向/增量/三方语义等价、跨平台公式、时间单位、完整媒体交换包

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P1`；落点 P16 导入、导出与互通。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`exchange.lossReport`；拟类型：Adapter/Contract（拟）；候选：现有 exchange adapters / loss-receipt（扩展：语义等价/三方/媒体）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：交换只处理已授权对象/版本；不丢未知字段；媒体/外部工具执行另授权；范围含对象/平台/版本/用途。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟无默认网络外发；如执行外部宿主/工具，必须另行授权（当前无 F 网络实现）。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：有损往返/字段丢失/媒体哈希不符/三方冲突：报告并保留原件，不冒无损成功；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F25`、kind=`Adapter/Contract（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=exchange.lossReport 绑定的对象（F25 现有 exchange adapters / loss-receipt（扩展：语义等价/三方/媒体） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=compare-roundtrip→archeaxis.future-action/F25/compare-roundtrip/v1；record-loss-report→archeaxis.future-action/F25/record-loss-report/v1；resolve-conflict→archeaxis.future-action/F25/resolve-conflict/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：LOSSY_ROUNDTRIP, UNKNOWN_FIELD_DROPPED, MEDIA_HASH_MISMATCH, THREE_WAY_CONFLICT；拒绝不写库、不产生成功回执。
- 验收：外部工具双向/增量/三方语义等价、跨平台公式、时间单位、完整媒体交换包；当前仅部分历史方向与两方冲突。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：外部工具双向/增量/三方语义等价、跨平台公式、时间单位、完整媒体交换包；当前仅部分历史方向与两方冲突。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

### F26 远端服务连通、许可来源下载、校验、安装、维护与升级

- 状态：`FUTURE_PLANNED` / `PLANNED_NOT_INTEGRATED`；原边界 `SOURCE_REGISTERED / PLANNED_NO_EXECUTION`；优先级 `P1–P2`；落点 P15 资源与扩展。
- 标志：integrated=false；installed=false；enabled=false；authorized=false；ui_action_allowed=false。
- 槽（拟）：`settings.installLifecycle`；拟类型：Registry/Installer（拟）；候选：远端服务/许可来源下载/校验/安装/维护/升级（未来）。
- 拟入口：仅当扩展已注册 + 已启用 + 已获对应 Core grant + 对象/版本/槽匹配（拟；当前全部不成立）；当前 `NOT_RENDERED / NOT_REGISTERED`。
- 权限/授权对象：安装/升级需显式同意、许可核验、签名/哈希校验、维护窗口与回滚；当前无安装/升级/远程下载端点；范围含对象/来源/期限。 授权对象=对象 + 固定版本、slot、purpose、destination、ttl/expiry；网络目的地=拟仅经 Core 逐目的地授权（当前无 F 网络实现；默认无）；凭据不返回明文。；`grants_execution=false`、`grants_knowledge_acceptance=false`。
- 启停：由 P15 维护启停；禁用后拒绝新任务/新调用；运行中任务按既有取消/停止合同处理并保留回执；启用≠授权≠安装≠执行（当前：无 F 启停端点；现有 capability enabled 仅作用于已注册 capability；拟端点状态 NOT_IMPLEMENTED）。
- 失败降级：许可未验/下载哈希不符/签名无效：拒绝安装并保留原因，不替换旧版；无静默成功、无假数据占位。
- 卸载：移除扩展适配器与其派生缓存/索引；保留已存来源、引用、版本与历史回执；卸载/禁用后拒绝新任务；不删除 Core 业务数据；当前无卸载 API。
- 迁移/回滚：版本化迁移；先备份/预检；未知字段保留；旧引用/旧版本不覆盖；失败回滚；当前不执行迁移。
- 拟 manifest：extensionId=`F26`、kind=`Registry/Installer（拟）`、apiRange=0.1.0–0.2.0（currentSchemaCanAdmit=False）；objectTypes（拟）=settings.installLifecycle 绑定的对象（F26 远端服务/许可来源下载/校验/安装/维护/升级（未来） 候选域）；固定对象版本/内容哈希；来源/证据引用与锚点；动作回执/审计记录；动作（拟）=verify-license→archeaxis.future-action/F26/verify-license/v1；download-extension→archeaxis.future-action/F26/download-extension/v1；install-extension→archeaxis.future-action/F26/install-extension/v1；rollback-extension→archeaxis.future-action/F26/rollback-extension/v1。
- Core 拒绝：现有 envelope 见 §2；拟焦点拒绝类（`PLANNED_NOT_IMPLEMENTED`，不是现有 HTTP 码）：LICENSE_UNVERIFIED, DOWNLOAD_HASH_MISMATCH, SIGNATURE_INVALID, ROLLBACK_REQUIRED；拒绝不写库、不产生成功回执。
- 验收：远端服务连通、许可来源下载、校验、安装、维护与升级；当前无安装生命周期实现。；当前 `NOT_EXECUTED`。
- 测试要求：
  - manifest/admission：非法 kind/schema/host/apiRange/重复 ID/未知字段/权限越权声明必须拒绝；不启动 worker、不写库（参照 crates/archeaxis-api/tests/extensions_api.rs 与 tests/contract/test_extension_manifest_contract.py）。
  - 授权/拒绝：401 AAK-AUTH-001、403 AAK-AUTH-002、缺/撤销/过期 grant 拒绝、能力禁用 409 AAK-CAP-001、能力状态不可读 503 AAK-CAP-002；拒绝不产生成功回执、不写业务数据。
  - 幂等/冲突/未知态：409 AAK-CON-002/003、重放不重复、UNKNOWN 不自动重试、迟到结果拒绝（参照 contract_conflict_rules.rs / contract_machine_*.rs）。
  - 启停/卸载：默认关闭；禁用后拒绝新任务；运行中任务按既有取消/停止合同并保留回执；卸载/停用后历史只读且不删 Core 业务数据。
  - 迁移/回滚：备份/预检、旧引用与旧版本保留、未知字段保留、失败回滚、不覆盖旧数据。
  - 本项验收（来自前端规划，后端须独立取证）：远端服务连通、许可来源下载、校验、安装、维护与升级；当前无安装生命周期实现。
  - 证据要求：真实 Core e2e + 负向拒绝 + 断网/失败降级 + 审计回执；不得用 mock 代替真实集成；不得联网/调用真实模型除非另有授权。
- 不声明：无已安装、启用、授权、真实执行或验收声明；未接时不显示虚假可用按钮。；槽名、对象、动作、错误类和 manifest 字段均为拟合同；不是当前 slot registry 或已实现 HTTP 码。；候选/研究/许可比较不等于采用；真实接入须逐项取证。

## 8. 接入前清单（前置条件；当前未满足）

1. 明确 F 项的 final manifest schema（扩展当前 worker-only schema）与版本/宿主/API range；冻结 extensionId=F 编号规则。
2. 设计并实现受限登记/准入入口（当前没有 HTTP 注册端点），复用 EXT_* 准入拒绝与审计；不得伪造 manifest。
3. 设计 slot/object/action schema 与现有页面对象级集成边界；不新增一级导航或第二桌面壳。
4. 设计启停/卸载/权限/外发/预算/回滚合同，映射到现有 Core 信封与错误码；所有未实现新码标拟。
5. 逐项补齐真实 Core e2e、负向拒绝、失败降级、迁移回滚与审计回执；不以 mock 或候选比较代替。
6. 按 SUP-045/046/047 与唯一执行记录逐项取证；在完成前保持所有 false。

