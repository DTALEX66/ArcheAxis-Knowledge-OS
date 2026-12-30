# AAOS 合流后的前后端接口接线说明（正式冻结合同 v1）

执行范围和阶段顺序按 [SUP-054](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-final-integration-20261230)，界面业务沿用 [SUP-053](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-ui-placement-20261229)。文件名及字段中的 A/B 仅为兼容历史记录，原分线任务和授权已作废。

配套机器可读文件：[AAOS-BACKEND-A-WIRING-HANDOFF.json](AAOS-BACKEND-A-WIRING-HANDOFF.json)；完整 171 操作逐行表见 [后端接口合同](AAOS-BACKEND-INTERFACE-CONTRACT.md)。本交付只冻结后端接口、状态与错误合同，**不代表视觉验收通过**。

## 1. 调用入口与符号核对（重要）

- 历史任务 A 中的统一入口 `executeCoreCommand(operation, payload)`，在当前 `frontend/src/api/core.ts` 中对应的真实导出函数名为 **`coreCommand<T>(operation, payload = {})`**（`core.ts:145`）。`executeCoreCommand`（`core.ts:154`）是**同模块未导出**的内部函数，`coreCommand` 在其外层只做诊断观察记录后转调它。
- 前端可用 `import { coreCommand } from "../api/core"`（相对路径按所在目录调整），或优先使用现有封装模块：`personalResources.ts`（P23）、`uiHost.ts`（宿主）、`workspaceRestore.ts`（恢复预览）。
- 底层调用为 `invoke("core_command", { request: { operation, payload } })`；返回 `Reply{status, body}`，非 2xx 或桥字符串拒绝由 `core.ts` 统一转成 `ApiError`（见第 5 节），调用方用 `try/catch` 捕获 `ApiError`，不要把 reject 当普通业务返回值渲染成成功。

## 2. 数量与登记口径（逐项核实，不重复相加）

- 能力族：**16 族** = **5 core_native / 5 worker_backed / 6 not_implemented**（旧报告误写 8/5/5，已改为从 `config/capability-map.v1.json` 自动计算）。
- 权威登记 **535 个唯一 ID**，互斥状态合计：`235 + 185 + 69 + 26 + 20 = 535`。**26 个未来槽 F01–F26 就在 535 内，不能再加一次得到 561。**
- `leaf_runtime_qualified`：**535/535 全为 `false`**。接口已接通 ≠ 叶级运行合格。
- 171 个规范 `CoreOperation` + 1 个桥附加项（`workspace_restore_preview`）= 172 个桥变体，每个的 `method`/`path` 均逐一从桥 Rust 源码求值并与 `crates/` Axum 路由核对（171/171 命中）。
- Tauri `generate_handler!` 共 22 个原生命令：`core_command` + 21 个专用命令。

## 3. 535 项三桶映射与 26 未来槽

| 接线分类 | 数量 | 包含的真实 `backend_state` | 前端接线要求 |
| --- | ---: | --- | --- |
| 1. 真实后端已接通（接口就绪，叶级未核） | 235 | 已实现（接口就绪，叶级未核） | 按具体面板和对象核对操作与授权，不把页面背景命令绑定给叶项。逐条见 JSON `capability_mapping` |
| 2. 需接线（历史互通方向） | 185 | 部分（互通方向登记） | 37 平台×5 方向登记：基线 104 PARTIAL / 81 NOT_EXECUTED；overlay 3 `CURRENT_REAL_CORE_ROUNDTRIP`（受限非 PASS）/ 101 `PARTIAL_HISTORICAL` / 81 `NOT_EXECUTED`。只读目录未分配执行命令，不能当互通能力已实现 |
| 3. 仅预留 | 115 | 69 族未实现 + 26 未来槽 + 20 调研登记 | 显示真实未接入/预留/研究状态，不伪造可执行按钮，不绑定页面级命令冒充该能力 |

235 项的接口就绪只指页级背景。通用与外观（CAP-0120#2、CAP-0120#4、CAP-0120#7）本地外观偏好，由主题组件读取和保存，系统与诊断（CAP-0020#17、CAP-0120#1、CAP-0120#3）打开全局诊断中心，日志由共享诊断服务管理。这些条目仅引用 UI-19 的页级状态，面板不调用模型配置或备份。实际入口见 JSON 的 `panel_binding`，其他条目同样未获叶级资格。

### P23「我的资源」与 535 `landing_page` 的关系

- P23（`my-assets`）聚合资料库、学习库、研究库和 AI库的本地索引，保留原件、派生和版本归属，不增加第五种业务存储。
- CSV storage_business_library 与 JSON business_library 标识能力主责。P23 按 PersonalResourceItem.library 筛选，page 指关联页面，不改变索引归属，也不复制对象。 研究库索引下的纯关系图谱和表达画布可打开学习库 P04、P21 的固定文档，导入画布可打开资料库 P03 的固定文档。核对记录沿引用回看 P03 原文，转换画布投影只到 P21 页面。按 pin 类型、类别和页面区分，详见 `resource_index_contract.cross_library_objects`。
- `FusionWorkspaceRail` 在六个 `UI_DAILY_ENTRY_POINTS` 之后挂载协作工具 `ProjectHandoffReader`（`GLOBAL-COLLAB`，仅本机固定引用预览）。设置 P19 和子页沿用独立分组 `independent_tool_entries`。
- P23 由 `PersonalAssetsSpace → useResourceDirectory → personalResources` 调用 `ui_state_read` 与 `personal_resources_query / preview / organize`。按工作区和恢复代次分页，预览或返回原业务时固定类型、ID 和版本。集合只存引用。
- P23 没有新增 ID。P16 被分配资源索引命令的条目为 **0**。P02、P16 和 P22 资料处理任务的 `useOriginalDirectory` 只借用范围读取和查询，单列在 `shared_context_operations`。完整调用链、版本、权限和失败处理见 JSON `resource_index_contract`。
- 从 P23 返回原业务后，P05 实验、P06 练习和 P13 授权的 `FixedRecordSummary` 只借用 `personal_resources_preview` 核对固定记录。摘要不会重新计算、显示答案或授予权限。
- `LearningDocumentDialog` 在 P06 用 `learning_deeptutor_question_view` 读取题面，用 `document_version` 核对实践准备、课件和材料。P07 读取固定提纲并核对章节摘要，`document_get` 仅核对当前版本。离线回放不证明本地生成或执行授权。核对失败不替换版本。

### P01–P23 页级命令覆盖摘要（页级覆盖 ≠ 叶级能力合格）

| 前端页 ID | 页面名称（`uiPages.ts`） | 归属一级入口 | placement 落点行数 | 页级已接线路由命令数 |
| --- | --- | --- | ---: | ---: |
| `01` | 今日工作台 | 工作台 | 1 | 4 |
| `02` | 知识库 | 资料库 | 37 | 47 |
| `03` | 阅读与编辑 | 资料库 | 21 | 47 |
| `04` | 双链与图谱 | 学习库 | 10 | 13 |
| `05` | 研究空间 | 研究库 | 44 | 28 |
| `06` | 学习路径 | 学习库 | 12 | 23 |
| `07` | 课程与视觉教学 | 学习库 | 23 | 22 |
| `08` | 学习目标与资料 | 学习库 | 3 | 29 |
| `09` | 讲解方案与预览 | 学习库 | 3 | 29 |
| `10` | 学习内容与版本 | 学习库 | 4 | 29 |
| `11` | 复述练习 | 学习库 | 15 | 29 |
| `12` | 反馈与修订 | 学习库 | 4 | 29 |
| `13` | 项目记忆与上下文 | AI库 | 22 | 11 |
| `14` | 纠正、评测与复测 | AI库 | 6 | 23 |
| `15` | 资源与扩展 | 子页/非一级 | 10 | 5 |
| `16` | 导入导出与互通 | 资料库 | 238 | 26 |
| `17` | 全部能力与未来蓝图 | 子页/非一级 | 2 | 1 |
| `18` | 能力详情 | 子页/非一级 | 1 | 1 |
| `19` | 设置、权限与恢复 | 子页/非一级 | 25 | 6 |
| `20` | 版本、来源与历史 | 资料库 | 6 | 47 |
| `21` | 画布与视觉表达 | 学习库 | 28 | 13 |
| `22` | 任务与记录 | AI库 | 8 | 8 |
| `23` | 我的资源 | 我的资源 | 0 | 4 |

26 个未来槽 ID：`F01`, `F02`, `F03`, `F04`, `F05`, `F06`, `F07`, `F08`, `F09`, `F10`, `F11`, `F12`, `F13`, `F14`, `F15`, `F16`, `F17`, `F18`, `F19`, `F20`, `F21`, `F22`, `F23`, `F24`, `F25`, `F26`，全部 `PLANNED_NOT_INTEGRATED`，不可调用。

## 4. payload / body 规则与调用样例

- `payload` 一律为 JSON object。路径参数如 `document_id`、`source_id` 放**顶层**（如 `coreCommand('document_get', { document_id })`）；`body_required=true` 的操作把业务体放在 `payload.body`；`body_only_strict=true` 的操作 `payload` **只能**有 `body` 一个键。
- 下表只列核心工作流；全部 171 个操作的精确 `method`、`path`（含 `{param}` 模板）、`top_level_keys`、`body_only_strict`、`timeout`、请求/响应字节上限与 `call_example` 均在 JSON `operations` 中。

| 操作 | HTTP（Core 侧） | 合法调用 payload |
| --- | --- | --- |
| `ui_state_read` | `GET /api/v1/workspace/ui-state` | `{}` |
| `personal_resources_query` | `POST /api/v1/personal-resources/query` | `{"body": {"workspace_id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "restore_epoch": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "view": "all", "sort": "updated_desc", "limit": 40}}` |
| `personal_resources_preview` | `POST /api/v1/personal-resources/preview` | `{"body": {"workspace_id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "restore_epoch": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "pin": {"kind": "document", "id": "doc_fixture_0001", "revision": "1:1111111111111111111111111111111111111111111111111111111111111111"}}}` |
| `personal_resources_organize` | `POST /api/v1/personal-resources/organize` | `{"body": {"workspace_id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "restore_epoch": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "expected_revision": 0, "action": "favorite_add", "pin": {"kind": "document", "id": "doc_fixture_0001", "revision": "1:1111111111111111111111111111111111111111111111111111111111111111"}}}` |
| `documents_list` | `GET /api/v1/documents` | `{}` |
| `document_get` | `GET /api/v1/documents/{document_id}` | `{"document_id": "doc_fixture_0001"}` |
| `document_create` | `POST /api/v1/documents` | `{"body": {"title": "固定版本示例文档", "editor_json": {"type": "doc", "content": [{"type": "paragraph", "attrs": {"block_id": "p"}, "content": [{"type": "text", "text": "version-one"}]}]}}}` |
| `semantic_search` | `POST /api/v1/search/semantic` | `{"body": {"q": "固定版本锚点"}}` |
| `job_execute` | `POST /api/v1/jobs/{job_id}/executions` | `{"job_id": "job_fixture_0001", "body": {"deadline_ms": 60000, "split": true, "words": true}}` |
| `model_provider_resolve` | `POST /api/v1/model-providers/resolve` | `{"body": {"purpose": "answer", "lane": "fast"}}` |
| `model_configuration_probe` | `POST /api/v1/model-configuration/probe` | `{"body": {"workspace_id": "00000000000000000000000000000000", "restore_epoch": "initial", "revision": 1, "profile_id": "local", "operation": "inventory", "request_id": "probe_fixture", "external_confirmed": false, "usage_confirmed": false}}` |
| `model_configuration_probe_cancel` | `POST /api/v1/model-configuration/probe/cancel` | `{"body": {"request_id": "probe_fixture"}}` |

模型连接检测示例仅验证 v2 model-configuration schema，不执行模型。真实 P19 的 ModelConnectionProbe 由保存配置及当前权限约束，取消只绑定同 request_id；外部凭据、推理、费用或生产资格不由登记推定。

P23 推荐直接用现有 `personalResources.ts` 包装函数：`readResourceScope()`（内部 `coreCommand('ui_state_read')`）取 `{workspace_id, restore_epoch}`，再调 `queryResources` / `previewResource` / `organizeResource`。这些包装已内置 DTO 校验与 `sameScope`/版本一致性检查。

### 固定版本夹具与合法响应

JSON `fixtures` 提供固定 `{'workspace_id': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'restore_epoch': 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'}`、历史 pin（`1:<sha>`）与当前 pin（`2:<sha>`），以及空态 `items=[]`、`total=0`、非空列表、历史 pin 预览（`current=false`）与 organize 回执，全部经 `core-document.schema.json` Draft 2020-12 `jsonschema` 校验通过（并在回归测试中强制复验）。

## 5. 空态、错误、权限、恢复代次、取消与重试

- **空态**：`personal_resources_query` 空结果为 `total=0, items=[], next_cursor=null`（附 `collections/views/facets`），`documents_list` 空结果为 `{documents: [], next_cursor: null, snapshot_count: 0}`。前端应渲染真实空态，不报错或伪造示例卡。
- **权限**：P23 三命令要求人类 launch token：缺失 401、机器角色 403（已在 `personal_resources.rs` 测试断言）；普通资料/笔记保存不要求联网或人工事实审批；AI 上下文包/采纳/外发需显式授权、版本绑定、可撤回。
- **错误码映射**：`ApiError.status` 保留 Core HTTP 状态；`code` 为 `'offline'`（无 Tauri，status 0）、`'incompatible'`（422 前端预检失败、502 DTO 回读失败等）、`'unauthorized'`（401/403）或 `'unavailable'`（其余含 409/500）。`document_get` 404 `AAK-DOC-002` 抛 `MissingDocument`（A 可用 `instanceof MissingDocument` 判断缺失对象）。
- **能力禁用未受理（P15/P22 链）**：`job_execute` 在能力禁用且请求未受理时返回 409 `archeaxis.job-admission-refusal/v1`（`code='AAK-CAP-001'`, `admission_state='NOT_ADMITTED'`，`request_consumed/active_execution/enabled=false`，`same_request_retry_allowed=true`），`core.ts` 抛出携带 `jobAdmission` 的 `ApiError(409, ..., 'unavailable')`。UI 诊断按钮按当前前端真实组件为 `RawReceiptButton`（`data-diagnostic-label='未受理请求与能力记录'` 与恢复后的 `'上次处理请求详情'`，可见文字为「查看诊断」），不使用已移除的旧 `<details>`。
- **恢复代次与固定版本**：恢复备份后 `restore_epoch` 变化，旧 scope 全部 409 → 重新 `ui_state_read` 刷新 scope；历史 pin 预览返回 `current=false` 与历史正文，不静默替换新版本。
- **取消与重试**：取消命令见 JSON `cancel_and_retry_operations`；`UNVERIFIED` 或超时不盲目重发，先查状态；仅 `jobAdmission` 未受理回执允许同 `request_id` 由用户显式重试。

## 6. OpenMAIC / DeepTutor 等外部组件真实边界

- OpenMAIC 适配操作 **6** 个、DeepTutor 适配操作 **8** 个，经桥 `providers.rs` 映射到真实 Core `/api/v1/courses/openmaic/*` 与 `/api/v1/learning/deeptutor/*` 路由（Core 内部再按受限 sidecar/worker 调用外部运行时）。桥层 `body` 严格唯一键，超时 30–830s 不等（见 `operations`）。
- 这些是已实现的适配器调用路径与拒绝合同，**不等于**上游产品整包融合、全场景 PASS 或外部应用已启动验收；WeKnora 等未接入组件保持各自登记状态，不在本合同中冒充已集成。

## 7. 主题、导航与视口边界

- 两套主题（薄边毛玻璃 / 扁平卡片）共享同一 DOM/结构语义；默认白偏好，保留显式黑/白/系统选择。
- 一级导航左栏纵列（工作台、我的资源、资料库、学习库、研究库、AI库、协作）。设置独立且展开态同排右侧折叠（SUP-055 候选）。
- 桌面仅验 `1280×800` 与 `1920×1080`。移动端继承可用子集。按 SUP-053 使用 Codex 和 Open Design 辅助复核，接口登记不证明视觉验收。

## 8. 既有证据与剩余门禁

1. P15 能力禁用后 P23 返回标签/恢复在 CI `52349534494` 已实证持久化通过；但修复探针后的「启用前零自动执行 → 显式重试 → 同任务成功 → 转换 → AI 知识提炼 → 撤回」后半程尚未在真实 Windows 安装包重跑通过。
2. `personal_resources_*`、文档/锚点、学习、研究 V1/V2/V3、AI 授权撤回等后端路由与测试存在，但 535 条全部 `leaf_runtime_qualified=false`。验收以具体交互与同版证据为准，不再按原分线安排接线。
3. 历史交接时，后端 Rust `crates/` 改动后的同源码二进制重建受本机沙箱限制（禁止 `reg.exe`），不能把预编译旧 Core 二进制的回执当作最新源码候选的回执。
4. 保留 Pillow 13.0.0 正式 `pip-audit` 失败与原生安装未过记录。第一阶段完成定向修复和验证后，第二阶段按 SUP-054 上传、归档并正常同步。第三阶段再处理原生首启与安装、依赖等剩余门禁。实际进度见[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#final-integration-20261230)。
