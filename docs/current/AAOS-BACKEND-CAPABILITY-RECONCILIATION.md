# AAOS 后端能力对账（535 个唯一权威 ID，内含 26 个未来槽）

机器派生自真实源码，不把登记、页面落点或未来槽当成实现。生成方式：`python -B scripts/maintenance/generate_backend_reconciliation.py`；门禁校验（不写文件）：`python -B scripts/maintenance/generate_backend_reconciliation.py --check`。

## 1. 对账口径

- 权威登记：**535 个唯一 ID**（`AAOS-CAPABILITY-INTERFACE-MAP.csv`），`backend_state` 互斥计数合计 = **235 + 185 + 69 + 26 + 20 = 535**。
- 未来扩展 F01–F26 **已包含在这 535 个 ID 内**（占 26 条），绝不与 535 再相加；外部并列口径「535+26」只是强调另附未来槽合同，ID 总数仍是 535。
- 真实接口：`packages/contracts/v1/core-command.schema.json` 的 171 个规范操作经 `src-tauri/src/core_bridge.rs` 逐操作解析（含组臂内 `match`/`if matches!` 分支与 `providers.rs` 分派），全部 171 个 method+path 在 `crates/` Axum 路由中命中。
- 原生桥枚举共 **172** 个变体：171 规范 Core 操作 + 1 个桥内附加项 `workspace_restore_preview`（`POST /api/v2/workspace/restore/preview`）。Tauri `generate_handler!` 共注册 **23** 个原生命令：`core_command` 统一桥 + **22** 个原生专用命令（其中 `workspace_restore_preview` 同时存在专用 `invoke("workspace_restore_preview")` 与桥内路由）。
- 能力族与 worker：`config/capability-map.v1.json` 实算 **16 族**（5 core_native / 5 worker_backed / 6 not_implemented），即 core_native 5、not_implemented 6、worker_backed 5；`services/python-workers/routes.json` 声明 **18** 条 worker 路由。族状态修正自旧文档误写的 8/5/5，不提升任何能力状态。
- 页级覆盖 vs 能力资格：185 互通方向、69 未实现族、26 未来槽、20 调研行中，落点页 `page_core_commands` 只提供宿主上下文，185 个互通方向只读且未分配执行命令。P23 承担资源查询、预览和整理。P02、P16、P22 仅借用原件查询。P05、P06、P13 的记录摘要只借用固定资源预览。P06、P07 的学习文档在原页面核对固定版本。这些 `wired_core_commands` **只表示落点页有可调用的 Core 命令**，不表示该行能力本身已实现或已接通。
- 叶级资格：535 条 `leaf_runtime_qualified=false` 全部保持，须逐项凭真实证据更新，不批量标绿。
- 235 项的接口就绪只指页级背景。通用与外观（CAP-0120#2、CAP-0120#4、CAP-0120#7）本地外观偏好，由主题组件读取和保存，系统与诊断（CAP-0020#17、CAP-0120#1、CAP-0120#3）打开全局诊断中心，日志由共享诊断服务管理。这些条目仅引用 UI-19 的页级状态，面板不调用模型配置或备份。实际入口见 JSON 的 `panel_binding`，其他条目同样未获叶级资格。
- CSV storage_business_library 与 JSON business_library 标识能力主责。P23 按 PersonalResourceItem.library 筛选，page 指关联页面，不改变索引归属，也不复制对象。 逐项对照见交接 JSON 的 `resource_index_contract.cross_library_objects`。
- SUP-053 业务位置与接口见[逐条对账 CSV](AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv)。每个 ID 保留具体容器、业务对象、来源版本、输入输出、权限、降级与显示状态。`registered_page` 指历史登记页，`landing_page` 指当前业务页。P13、P14、P22 分别按实际挂载的子组件记录命令与文件。历史证据列 `historical_status`、`historical_scope`、`historical_runs` 按相同 ID 引用[既有后端合同](AAOS-BACKEND-CAPABILITY-CONTRACT.json)，以其候选、范围及样本为限。235 个接口就绪的页面上下文包含平台参考与设计条目，不能据此把某项登记改成可运行。

## 2. 统计（真实派生，非人工估计）

- 唯一权威 ID：**535**（26 个未来槽内含其中）；页级列出的 Core 命令中命中真实 Core 路由的去重操作：**113/171**。
- 能力族行归属分布（`family_state` 列，349 行无单一族归属）：core_native 53、not_implemented 69、worker_backed 64。

| 后端对账状态（互斥） | 条数 | 前端接线分类 |
| --- | ---: | --- |
| 已实现（接口就绪，叶级未核） | 235 | 真实后端已接通（接口就绪，叶级未核） |
| 部分（互通方向登记） | 185 | 需接线（历史互通方向，非自有 Core 能力实现） |
| 未接入（能力族未实现） | 69 | 仅预留（能力族未实现/未来槽/调研登记） |
| 未来扩展（未接入） | 26 | 仅预留（能力族未实现/未来槽/调研登记） |
| 未接入（研究登记） | 20 | 仅预留（能力族未实现/未来槽/调研登记） |

| 前端接线分类（互斥，合计 535） | 条数 |
| --- | ---: |
| 真实后端已接通（接口就绪，叶级未核） | 235 |
| 需接线（历史互通方向，非自有 Core 能力实现） | 185 |
| 仅预留（能力族未实现/未来槽/调研登记） | 115 |

| 来源类别 | 条数 |
| --- | ---: |
| 原始能力 | 186 |
| 兼容方向 | 185 |
| 平台特色 | 72 |
| 未来扩展 | 26 |
| 页面职责 | 22 |
| 调研补充 | 20 |
| 蓝图交叉项 | 13 |
| 教学情境 | 11 |

### 185 条互通方向的两层口径（不混淆）

- 基线矩阵（placement CSV `state` 列）：**104 PARTIAL + 81 NOT_EXECUTED = 185**，0 PASS。
- 2026-12-27 证据 overlay（`AAOS-INTEROP-STATUS-20261227.csv`，本生成器逐行 join 校验）：CURRENT_REAL_CORE_ROUNDTRIP 3、NOT_EXECUTED 81、PARTIAL_HISTORICAL 101。3 条 `CURRENT_REAL_CORE_ROUNDTRIP` 仅表示在候选 `31defbdf` 有合成 Vault+真实 Core 收据，外部应用未启动，**不是 PASS**；101 条 `PARTIAL_HISTORICAL` 未在本轮复验。

## 3. 四库、统一索引与数据归属

| 业务库 | 归属对象 | 写入者 | 典型 Core 操作族 |
| --- | --- | --- | --- |
| 资料库（`materials`） | 原件 CAS、SourceRecord、ImportBatch、锚点、页面/字幕/单元格定位 | Rust Core | `source_import`, `sources_list`, `source_original`, `anchors_list`, `anchor_resolve`, `ingest_batch_*` |
| 学习库（`learning`） | 学习项、课程/课堂/课件、练习、卡片、复习、记忆事件与历史 | Rust Core | `learning_items`, `course_*`, `learning_provider_*`, `character_memory_*` |
| 研究库（`research`） | 研究问题、V1/V2/V3 差异、双独立证据、疑点状态、固定引用回跳、转 AI 知识 | Rust Core | `knowledge_get`, `knowledge_review`, `knowledge_from_research_transform`, `public_research_*` |
| AI库（`ai`） | 授权范围、召回上下文、AI 资产、纠错/复测任务与结果、模型配置 | Rust Core | `machine_*`, `ai_assets_list`, `conversation_*`, `model_configuration_*`, `capabilities_list` |
| 我的资源（虚拟统一索引） | 跨四库统一索引 `personal_resources_query/preview/organize` | Rust Core（只读索引+组织状态，不复制原件） | 不是第五物理库；返回项 `page` 为 01–22 原落点页 |

缓存、临时解析、模型下载、构建产物与工程日志按 `.project-local/` 与 `scripts/runtime/dev.py` 单独管理，不计入业务四库数据。

## 4. 合流后的接口与接线入口

全部 171 个规范操作见 [后端接口合同](AAOS-BACKEND-INTERFACE-CONTRACT.md)；P01–P23、535 项与 26 未来槽的三桶映射、payload/body 规则、示例与固定夹具见 [接线说明](AAOS-BACKEND-A-WIRING-HANDOFF.md) 与 [机器可读 JSON](AAOS-BACKEND-A-WIRING-HANDOFF.json)。A/B 名称和字段仅保留历史对应关系，执行按 [SUP-054](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-final-integration-20261230)。

- 前端真实导出符号：`frontend/src/api/core.ts` 导出 `coreCommand<T>(operation, payload)`，内部调用（同模块未导出）`executeCoreCommand<T>`。历史任务 A 中的 `executeCoreCommand(operation, payload)` 指这条语义通道，代码调用请用已导出的 `coreCommand` 或既有 API 包装函数。
- F01–F26 没有可调用 Core 操作，按[未来扩展槽合同](AAOS-FUTURE-EXTENSION-SLOTS.md)保持 `PLANNED_NOT_INTEGRATED`。

## 5. 独立补充清单（互不混算）

| 清单 | 数量 | 口径 |
| --- | ---: | --- |
| 规范 Core 操作 | 171 | 原生桥映射且 Rust method+路由命中，非叶级资格 |
| 桥枚举附加项 | 1 | `workspace_restore_preview`，不在 `CoreOperation` schema 内 |
| Tauri 注册原生命令 | 23 | `core_command` 统一桥 + 22 个原生专用命令 |
| 能力族 | 16 | 5 core_native / 5 worker_backed / 6 not_implemented（自动派生） |
| 声明 worker 路由 | 18 | 仅声明，实际运行按具体作业回执 |
| 历史互通方向 | 185 | 基线 104 PARTIAL / 81 NOT_EXECUTED；overlay 3 roundtrip / 101 historical / 81 not_executed，均非 PASS |

## 6. 未接入与未来槽清单（机器派生，逐条）

### 6.1 未接入（能力族未实现）（69 项）

| ID | 标签 | 落点 | 前端组件 |
| --- | --- | --- | --- |
| `CAP-0100#14` | AFFiNE / AppFlowy / Outline / Docmost / Wiki.js / BookStack | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#16` | Evernote / OneNote / 语雀 / 飞书 / Confluence | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#11` | Markdown / Obsidian / JSON Canvas | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#15` | Anytype / Trilium | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#18` | Apple Notes / Bear / Craft / Heptabase | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#12` | Notion / 思源 / Joplin / Logseq | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#19` | Tana / Capacities / RemNote / Roam持续发现 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#17` | RAGFlow / FastGPT / MaxKB / Dify / WeKnora / Git研发资料 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0160#2` | 画布 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0160#3` | 关系图 / 分步 / 对照 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0160#7` | 布局与知识真值分开 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#1` | 功能等价 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#2` | 数据兼容 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#6` | 基准 / 三方差异 / tombstone | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#7` | 冲突与恢复 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#10` | 无损 / 等价 / 保全 / 有损 / 阻塞 / 未验证 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0070#7` | 学习事件 | P12 | `frontend/src/spaces/CanonicalTeachingSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0160#1` | 可视化 | P07 | `frontend/src/spaces/CanonicalLearningJourneySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0070#1` | 动态解释 | P07 | `frontend/src/spaces/CanonicalLearningJourneySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0130#7` | 外部内容静态可信呈现 | P07 | `frontend/src/spaces/CanonicalLearningJourneySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0160#4` | 教学表达 | P07 | `frontend/src/spaces/CanonicalLearningJourneySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0160#8` | 可信本地呈现 | P07 | `frontend/src/spaces/CanonicalLearningJourneySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0160#9` | 离线文本降级 | P07 | `frontend/src/spaces/CanonicalLearningJourneySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#1` | 场景、房间、位置与路线 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#2` | 知识宫殿 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#3` | 2D / 文本降级 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#4` | 2.5D / 3D布局 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#5` | 知识编号与位置 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#6` | 布局版本 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#7` | 资源许可 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#8` | 设备输入 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#9` | 学习事件与重启保存 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#10` | VR / AR / XR | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#11` | Three.js / R3F候选 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0080#12` | Godot / OpenXR候选 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0160#5` | 记忆地图 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0160#6` | 空间投影 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#8` | 人工课程包交换 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#9` | 五类内容交换方式 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0070#6` | 结果与实验记录 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#13` | Zotero / Anki | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0070#2` | 动画产物 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0070#3` | 参数仿真 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0070#4` | 单位与算法版本 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0070#5` | 初始条件 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0070#8` | Manim / 浏览器计算 / Python / WASM候选 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0150#5` | 用途范围权限 | P13 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0130#1` | 有限知识处理任务 | P22 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0130#2` | 主体与对象范围 | P22 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0130#3` | 步骤 / 预算 | P22 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0130#4` | 取消、恢复点与运行记录 | P22 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0130#5` | 受限任务执行 | P22 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0070#9` | 各形态独立安全验收 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0130#8` | API / CLI / SDK / MCP | P15 | `frontend/src/spaces/CanonicalResourcesSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0130#9` | 外部生产者与human guard | GLOBAL-COLLAB | `frontend/src/components/ProjectHandoffReader.tsx → frontend/src/components/ProjectHandoffReader.tsx` |
| `CAP-0130#10` | 复杂编排交由外部工具处理 | GLOBAL-COLLAB | `frontend/src/components/ProjectHandoffReader.tsx → frontend/src/components/ProjectHandoffReader.tsx` |
| `CAP-0150#1` | 模型与服务提供方 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0150#2` | FAST / DEEP逻辑档位 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0150#3` | 本地8GB按需排队 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0150#4` | 预算 / 额度未知态 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0150#8` | 调用资格 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0150#9` | 无额度照常保存 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0150#10` | 参数训练实验资源与回滚 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0150#6` | 数据出境 / 目的地 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0150#7` | 安全凭据引用 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#3` | 双向往返 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#4` | 持续增量互通 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#5` | 平台×版本×功能×方向×样本 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0130#6` | 执行引擎、插件、技能、服务与工具的身份 | P15 | `frontend/src/spaces/CanonicalResourcesSpace.tsx → frontend/src/spaces/SpaceView.tsx` |

### 6.2 未接入（研究登记）（20 项）

| ID | 标签 | 落点 | 前端组件 |
| --- | --- | --- | --- |
| `NEW-16` | 音画对读 | P03 | `frontend/src/spaces/CanonicalLibrarySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-02` | 合并重复项 | P02 | `frontend/src/spaces/CanonicalLibrarySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-01` | 我的视图 | P02 | `frontend/src/spaces/CanonicalLibrarySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-03` | 批注重定位 | P03 | `frontend/src/spaces/CanonicalLibrarySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-17` | 再利用条件 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-04` | 辅助阅读 | P06 | `frontend/src/spaces/CanonicalLearningJourneySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-18` | 无障碍课件 | P07 | `frontend/src/spaces/CanonicalLearningJourneySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-05` | 迁移挑战 | P11 | `frontend/src/spaces/CanonicalTeachingSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-06` | 复习负荷 | P06 | `frontend/src/spaces/CanonicalLearningJourneySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-07` | 文献筛选 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-08` | 更正与撤稿 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-09` | 复现实验 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-19` | 时空对比 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-12` | 单次工具许可 | P13 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-10` | 检索诊断 | P14 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-11` | 盲评与样本 | P14 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-20` | 用量与预算 | P22 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `NEW-13` | 过期审阅 | GLOBAL-COLLAB | `frontend/src/components/ProjectHandoffReader.tsx → frontend/src/components/ProjectHandoffReader.tsx` |
| `NEW-15` | 交接前脱敏 | GLOBAL-COLLAB | `frontend/src/components/ProjectHandoffReader.tsx → frontend/src/components/ProjectHandoffReader.tsx` |
| `NEW-14` | 恢复演练 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |

### 6.3 未来扩展槽 F01–F26（无可用 Core 操作）（26 项）

| ID | 标签 | 落点 | 前端组件 |
| --- | --- | --- | --- |
| `F10` | Kiwix 离线检索、Webrecorder / ReplayWeb.page 网页快照、SearXNG 候选、Wikidata 仅线索 | P02 | `frontend/src/spaces/CanonicalLibrarySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F25` | 外部工具的双向/增量/三方语义等价、跨平台公式、时间单位、完整媒体交换包 | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F01` | 学术数据库检索与专用连接器/全文资格 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F03` | Zotero / PaperQA2 科研工作流衔接 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F02` | 专业方法、实验、结果/Rubric 与研发项目版本线 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F09` | 参数仿真、单位算法版本、初始条件、结果/实验记录，Manim/浏览器计算/Python/WASM 候选 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F04` | Asta / 科研 Agent / Intern-S2 / 端砚候选 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F05` | AstaBench / OpenScholar 研究线索资格 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F07` | GraphRAG 多跳、别名消歧、自动实体关系推断 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F08` | 连续增量图索引与大型图布局 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F06` | 自动文献综述、专业依据核验、真人研究验收 | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F11` | 外部模型/软件归纳经验知识、规则与技能、自动提炼候选及跨会话/客户端范围 | P13 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F12` | 跨项目范围、冲突/变化/失效线索、授权后真实采用影响 | P13 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F17` | 新增受限 Job 的主体与对象、预算、状态/检查点/回执和受限 runner | P22 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F20` | API 专用适配，登记方向、版本、对象、权限、拒绝与读回 | P15 | `frontend/src/spaces/CanonicalResourcesSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F21` | CLI 专用适配范围与输入输出/错误/停止回执 | P15 | `frontend/src/spaces/CanonicalResourcesSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F22` | SDK 专用适配、版本与宿主匹配资格 | P15 | `frontend/src/spaces/CanonicalResourcesSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F23` | MCP 实际对象边界、用户授权、外发和失败回执 | P15 | `frontend/src/spaces/CanonicalResourcesSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F16` | 跨设备同步、协作、三方冲突、加密密钥恢复与移动适配 | GLOBAL-COLLAB | `frontend/src/components/ProjectHandoffReader.tsx → frontend/src/components/ProjectHandoffReader.tsx` |
| `F19` | 外部内容静态受限呈现、外部生产者与审阅守门 | GLOBAL-COLLAB | `frontend/src/components/ProjectHandoffReader.tsx → frontend/src/components/ProjectHandoffReader.tsx` |
| `F24` | 复杂自动编排走独立外部执行/协作路径 | GLOBAL-COLLAB | `frontend/src/components/ProjectHandoffReader.tsx → frontend/src/components/ProjectHandoffReader.tsx` |
| `F13` | 可选参数训练实验、资源及回滚 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F14` | 将更多 Provider、FAST/DEEP、8GB 排队、预算/真实额度以及调用资格逐项取证 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F15` | 全局联网/外发/日志策略、数据出境和目的地、受控凭据引用 | P19 | `frontend/src/spaces/StitchSettingsSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F18` | Worker / Plugin / Skill / Provider / Tool 的独立身份、版本与接入资格 | P15 | `frontend/src/spaces/CanonicalResourcesSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `F26` | 远端服务连通、许可来源下载、校验、安装、维护与升级 | P15 | `frontend/src/spaces/CanonicalResourcesSpace.tsx → frontend/src/spaces/SpaceView.tsx` |

### 6.4 历史互通方向（185）

基线 104 `PARTIAL`、81 `NOT_EXECUTED`；逐条证据等级与边界见 [互通状态 overlay](AAOS-INTEROP-STATUS-20261227.md) 与 `AAOS-BACKEND-A-WIRING-HANDOFF.json` 中`capability_mapping` 的 `interop_evidence` 字段。

## 7. 逐条明细

完整 535 行见 [CSV](AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv)。
