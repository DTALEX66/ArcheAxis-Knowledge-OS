# AAOS 后端能力对账（535 权威登记 + 26 未来槽）

机器派生自真实源码，不把登记、页面落点或未来槽当成实现。生成方式：`python -B scripts/maintenance/generate_backend_reconciliation.py --check`。

## 1. 对账口径

- 权威登记：535 条（`docs/current/AAOS-CAPABILITY-INTERFACE-MAP.csv`），独立统计；未来扩展 F01–F26 在这 535 条内占 26 条，另按未来接入合同单列，不新增能力 ID。
- 真实接口：`packages/contracts/v1/core-command.schema.json` 的 169 个规范操作经 `src-tauri/src/core_bridge.rs` 映射到真实 HTTP 路由；已核对 169/169 在 `crates/` Rust 路由存在。
  另有 1 个原生专用命令 `workspace_restore_preview`（`invoke("workspace_restore_preview")`，`POST /api/v2/workspace/restore/preview`），属于桥枚举但不在 `CoreOperation` 模式中，不混算。
- 能力族与 worker：`config/capability-map.v1.json`（16 族：8 core_native、5 worker_backed、5 not_implemented）与 `services/python-workers/routes.json`（18 条声明 worker 路由）。
- 存储与权限：Rust Core 是唯一 SQLite/CAS 写入者；四个业务库各有本地存储，「我的资源」为跨四库统一索引而非第五物理库，不重复计数；权限在分页前生效，AI 采纳/外发需显式授权，普通保存不依赖联网或人工事实审批。
- 叶级资格：535 条 `leaf_runtime_qualified=false` 全部保持；「已实现（接口就绪，叶级未核）」只表示后端命令与路由真实存在，不是叶级运行或用户验收通过。

## 2. 统计（真实派生，非人工估计）

- 权威登记总数：**535**；独立未来槽：**26**；页级列出的 Core 命令：**94/169**，全部在真实 Core 路由中命中。

| 后端对账状态 | 条数 |
| --- | ---: |
| 已实现（接口就绪，叶级未核） | 235 |
| 部分（互通方向登记） | 185 |
| 未接入（能力族未实现） | 69 |
| 未来扩展（未接入） | 26 |
| 未接入（研究登记） | 20 |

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

## 3. 四库、统一索引与数据归属

| 业务库 | 归属对象 | 写入者 | 典型 Core 操作族 |
| --- | --- | --- | --- |
| 资料库（`materials`） | 原件 CAS、SourceRecord、ImportBatch、锚点、页面/字幕/单元格定位 | Rust Core | `source_import`, `sources_list`, `source_original`, `anchors_list`, `anchor_resolve`, `ingest_batch_*` |
| 学习库（`learning`） | 学习项、课程/课堂/课件、练习、卡片、复习、记忆事件与历史 | Rust Core | `learning_items`, `course_*`, `assessment_*`, `learning_provider_*`, `character_memory_*` |
| 研究库（`research`） | 研究问题、V1/V2 差异、双独立证据、疑点状态、固定引用回跳 | Rust Core | `knowledge_get`, `knowledge_review`, `public_research_*`, `research_experiment` |
| AI库（`ai`） | 授权范围、召回上下文、AI 资产、纠错/复测任务与结果、模型配置 | Rust Core | `machine_*`, `ai_assets_list`, `conversation_*`, `model_configuration_*`, `capabilities_list` |
| 我的资源（虚拟） | 跨四库统一索引 `personal_resources_query/preview/organize` | Rust Core（只读索引+组织状态，不复制原件） | 不设第五物理库、不重复计数 |

缓存、临时解析、模型下载、构建产物与工程日志按 `.project-local/` 与 `scripts/runtime/dev.py` 单独管理，不依赖 repo 内隐式历史目录保存原件；用户资料、密钥与有效工作树不自动删除。

## 4. 任务 A 应使用的接口

全部 169 个规范 Core 操作见 [后端接口合同](AAOS-BACKEND-INTERFACE-CONTRACT.md)。前端只通过 `executeCoreCommand(operation, payload)` 调用；不得直连 URL、绕过 JSON Schema 校验或自造操作名。F01–F26 没有可调用 Core 操作，按[未来扩展槽合同](AAOS-FUTURE-EXTENSION-SLOTS.md)保持 `PLANNED_NOT_INTEGRATED`。

## 5. 独立补充清单（不与 535/26 混算）

| 清单 | 数量 | 口径 |
| --- | ---: | --- |
| 规范 Core 操作 | 169 | 原生桥映射且 Rust 路由存在，非叶级资格 |
| 原生专用桥命令 | 1 | `workspace_restore_preview`，不在 CoreOperation 模式内 |
| 能力族 | 16 | 8 core_native、5 worker_backed、5 not_implemented |
| 声明 worker 路由 | 18 | 仅声明，实际运行按具体作业回执 |
| 历史互通方向 | 185 | 104 PARTIAL、81 NOT_EXECUTED（非当前全兼容） |
| 组件采用登记 | 83 | 完整融合 0，不等同于已运行 |
| 调研记录 | 132 | 含重复来源，不是 132 个已集成产品 |

## 6. 未接入与未来槽清单（机器派生，逐条）

### 6.1 未接入（能力族未实现）（69 项）

| ID | 标签 | 落点 | 前端组件 |
| --- | --- | --- | --- |
| `CAP-0100#14` | AFFiNE / AppFlowy / Outline / Docmost / Wiki.js / BookStack | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#16` | Evernote / OneNote / 语雀 / 飞书 / Confluence | P16 | `frontend/src/spaces/CanonicalExchangeSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#11` | Markdown / Obsidian / JSON Canvas | P03 | `frontend/src/spaces/CanonicalLibrarySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#15` | Anytype / Trilium | P03 | `frontend/src/spaces/CanonicalLibrarySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#18` | Apple Notes / Bear / Craft / Heptabase | P03 | `frontend/src/spaces/CanonicalLibrarySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#12` | Notion / 思源 / Joplin / Logseq | P02 | `frontend/src/spaces/CanonicalLibrarySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#19` | Tana / Capacities / RemNote / Roam持续发现 | P02 | `frontend/src/spaces/CanonicalLibrarySpace.tsx → frontend/src/spaces/SpaceView.tsx` |
| `CAP-0100#17` | RAGFlow / FastGPT / MaxKB / Dify / WeKnora / Git研发资料 | P21 | `frontend/src/spaces/CanonicalExpressionSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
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
| `CAP-0100#13` | Zotero / Anki | P05 | `frontend/src/spaces/CanonicalResearchSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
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
| `CAP-0070#9` | 各形态独立安全验收 | P14 | `frontend/src/spaces/CanonicalControlledAiSpace.tsx → frontend/src/spaces/SpaceView.tsx` |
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

104 项 `PARTIAL_HISTORICAL`、81 项 `NOT_EXECUTED`，逐条见 [后端能力合同](AAOS-BACKEND-CAPABILITY-CONTRACT.md) 与 [互通状态](AAOS-INTEROP-STATUS-20261227.md)；本轮未新增实测，不能宣称全兼容。

## 7. 逐条明细

完整 535 行见 [CSV](AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv)。
