# AAOS 未来扩展 26 项：页面容器、扩展槽与接入合同

**SUP-053 业务归位 · 历史证据截至 2026-12-27 候选 `88593db3d84934e68e2ca112923f530370e81031` · 26 项全部 PLANNED_NOT_INTEGRATED。**

本文件是既有 535 条中 26 个未来能力（F01–F26）的**规划合同**，不是已接入、已安装、已授权或已验收声明。不新增能力 ID、不新增一级导航、不新建第二套桌面壳、不在业务区堆放空占位或虚假可用按钮。执行范围见[SUP-054](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-final-integration-20261230)，业务归位见[SUP-053](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-ui-placement-20261229)，历史依据见[SUP-045 §40.3](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-two-lane-delivery-20261225)、[SUP-047](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-native-learning-20261226) 与[当前能力映射](AAOS-CAPABILITY-INTERFACE-MAP.md)；研究来源见[2026-12-25 未来蓝图](../../reports/history/aaos-research-20261225/05-当前业务与扩展规划/02-未来能力与前端扩展接入蓝图.md)。

## 1. 总则（26 项共同遵守）

- **定位**：F01–F26 是既有登记，只是尚未接入；不是新发现，也不是可执行能力。当前 `integrated/installed/enabled/authorized` 全部为 `false`，`ui_action_allowed=false`。
- **页面与容器**：沿用既有业务归属，在 23 页与协作的真实业务上下文、对象级工具栏、右侧检视器或受控扩展槽出现；未接时不渲染可执行按钮/空占位，仅在 P17 能力目录与 P15 资源扩展显示登记名称、来源、未接原因。
- **不导入完整独立 UI、不嵌入网页冒充**：OpenMAIC/DeepTutor/外部产品仍只按模块/合同适配；不复制其整站壳、账号、数据库或自动联网。详见[上游融合缺口](AAOS-UPSTREAM-FUSION-GAPS.md)。
- **注册/启用/授权/执行分离**：安装≠启用≠授权≠真实执行≠已验收；所有写入仅由 Rust Core 执行，worker/adapter 只产出候选，校验后原子提交。
- **默认关闭与失败降级**：无授权/无模型/无网络/版本不匹配/超预算均 fail-closed，清晰显示原因；旧历史与原件保留。
- **合同模板**（下方 JSON `contract_template` 为机器可读版本）：

  - 注册：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。
  - 入口：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。
  - 启停：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。
  - Core 拒错：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。

## 2. 26 项摘要

| ID | 既有标签 | 优先级 | 落点/容器 | 拟槽位 | 工具栏/入口（拟） | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| `F01` | 学术数据库检索与专用连接器/全文资格 | P1–P2 | P05 文献与证据 · 公开检索结果区 | `research.sourceProvider` | P05 文献检索区「来源连接器」；未接时不渲染按钮，仅在空态/说明显示未接 | `PLANNED_NOT_INTEGRATED` |
| `F02` | 专业方法、实验、结果/Rubric 与研发项目版本线 | P2 | P05 研究方案与方法 · 方法与数据分析 / 计算笔记和复现，P10/P16 仅引用证据包 | `research.methodRecord` | P05 研究方案与方法 · 方法与数据分析中的方法记录，未接时不渲染 | `PLANNED_NOT_INTEGRATED` |
| `F03` | Zotero / PaperQA2 科研工作流衔接 | P1–P2 | P05 文献与证据 · 文献与批注 / 引用，P03 固定 PDF 阅读 | `research.citationBridge` | P05 文献条目「在 Zotero/固定 PDF 中核对」；P03 批注工具条（拟） | `PLANNED_NOT_INTEGRATED` |
| `F04` | Asta / 科研 Agent / Intern-S2 / 端砚候选 | P3 | P05 文献与证据 · 研究对话 / 待核结果，P22 任务回执 | `research.agentTask` | P05 文献与证据 · 研究对话中的外部任务引用，P22 仅引用同一任务回执 | `PLANNED_NOT_INTEGRATED` |
| `F05` | AstaBench / OpenScholar 研究线索资格 | P2 | P05 文献与证据 · 研究对话 / 评测报告，P14 独立复测 | `research.benchmarkSuite` | P05 文献与证据 · 研究对话中的基准评测报告，P14 独立复测另行核验 | `PLANNED_NOT_INTEGRATED` |
| `F06` | 自动文献综述、专业依据核验、真人研究验收 | P2 | P05 文献与证据 · 文献与批注 / 综述证据表（research.evidence） | `research.reviewProtocol` | 固定文献的综述与筛选协议，双审只约束所选协议，不限制普通入库；未接时不渲染 | `PLANNED_NOT_INTEGRATED` |
| `F07` | GraphRAG 多跳、别名消歧、自动实体关系推断 | P2 | P05 文献与证据 · 研究对话 / 证据关系，P04 关系引用 | `graph.relationInspector` | P05 研究对话中的实体和证据关系，P04 仅关联引用，推断默认候选 | `PLANNED_NOT_INTEGRATED` |
| `F08` | 连续增量图索引与大型图布局 | P2 | P05 文献与证据 · 研究对话 / 图索引，P04/P21 图引用 | `graph.incrementalIndex` | P05 研究对话中的图索引状态，P04/P21 仅关联引用，未接时不显示 | `PLANNED_NOT_INTEGRATED` |
| `F09` | 参数仿真、单位算法版本、初始条件、结果/实验记录，Manim/浏览器计算/Python/WASM 候选 | P2 | P05 实验与仿真 · 实验记录与仿真结果（research.notes，experiments 与 references） | `research.simulationAdapter` | 固定实验记录的参数、单位与外部结果引用；P07/P21 仅引用结果，未接时不渲染执行控件 | `PLANNED_NOT_INTEGRATED` |
| `F10` | Kiwix 离线检索、Webrecorder / ReplayWeb.page 网页快照、SearXNG 候选、Wikidata 仅线索 | P1 | P02 原件与转换 · 全部原件 / 离线快照，P03 阅读，P16 导入 | `library.snapshotReader` | P02/P16「离线快照/静态回放」；未接时不显示 | `PLANNED_NOT_INTEGRATED` |
| `F11` | 外部模型/软件归纳经验知识、规则与技能、自动提炼候选及跨会话/客户端范围 | P0–P1 | P13 知识与记忆 · AI 资产候选 / 规则与技能，P14 纠正，P22 回执 | `ai.memoryAdapter` | P13 资产区「提炼候选/记忆适配器」；未接时不显示 | `PLANNED_NOT_INTEGRATED` |
| `F12` | 跨项目范围、冲突/变化/失效线索、授权后真实采用影响 | P0–P1 | P13 知识与记忆 · AI 资产候选 / 冲突、适用范围与撤回，P14 盲测，P20 历史 | `ai.scopeConflictInspector` | P13 范围/冲突检视器；未接时不渲染 | `PLANNED_NOT_INTEGRATED` |
| `F13` | 可选参数训练实验、资源及回滚 | P4 | P19 设置 · 模型与匹配 / 参数训练实验与回滚（预留） | `settings.trainingExperiment` | 模型配置面板内预留参数训练实验，默认关闭，未接时不显示 | `PLANNED_NOT_INTEGRATED` |
| `F14` | 将更多 Provider、FAST/DEEP、8GB 排队、预算/真实额度以及调用资格逐项取证 | P0–P1 | P19 设置 · 模型与匹配 / 模型、用途与调用预算（预留），P22 仅关联任务回执 | `settings.providerBudget` | 模型配置面板内预留服务商与调用预算，未接时不显示 | `PLANNED_NOT_INTEGRATED` |
| `F15` | 全局联网/外发/日志策略、数据出境和目的地、受控凭据引用 | P0 | P19 设置 · 隐私与权限；P13/P22 调用预览 | `settings.egressPolicy` | P19 隐私区「联网与数据出境策略」；默认拒绝 | `PLANNED_NOT_INTEGRATED` |
| `F16` | 跨设备同步、协作、三方冲突、加密密钥恢复与移动适配 | P1 | 协作 · 共享交接 / 交接版本与差异（handoff.fixedReference） | `exchange.syncAdapter` | 协作交接中的固定引用只读预览，跨设备同步与三方冲突处理未接入时不显示执行控件 | `PLANNED_NOT_INTEGRATED` |
| `F17` | 新增受限 Job 的主体与对象、预算、状态/检查点/回执和受限 runner | P2 | P22 任务与记录 · AI 任务记录 / 已核历史回执（ai.taskInspector） | `job.receiptView` | P22 历史回执详情，关联未来受限任务执行器，查看回执不触发任务 | `PLANNED_NOT_INTEGRATED` |
| `F18` | Worker / Plugin / Skill / Provider / Tool 的独立身份、版本与接入资格 | P1 | P15 资源与扩展 · 插件目录；P17/P18 详情；P19 配置 | `settings.extensionRegistry` | P15 扩展目录「安装/启停/版本」；未接时不显示可执行控件 | `PLANNED_NOT_INTEGRATED` |
| `F19` | 外部内容静态受限呈现、外部生产者与审阅守门 | P1–P2 | 协作 · 共享交接 / 外部成果只读审阅，P03/P07/P10/P16 引用 | `content.staticRenderer` | 内容检视器「静态内容」；未接时不显示 | `PLANNED_NOT_INTEGRATED` |
| `F20` | API 专用适配，登记方向、版本、对象、权限、拒绝与读回 | P1–P2 | P15 资源与扩展 · 接口资格；P13 工具；P05/P22 结果 | `settings.apiAdapter` | P15 接口目录「API 适配器」；操作处（拟） | `PLANNED_NOT_INTEGRATED` |
| `F21` | CLI 专用适配范围与输入输出/错误/停止回执 | P2 | P15 接口资格；P05/P10 专业任务；P22 停止 | `settings.cliAdapter` | P15 接口目录「CLI 适配器」；任务停止（拟） | `PLANNED_NOT_INTEGRATED` |
| `F22` | SDK 专用适配、版本与宿主匹配资格 | P1–P2 | P15 接口资格/详情；P13/P22 调用 | `settings.sdkAdapter` | P15 接口目录「SDK 适配器」；详情（拟） | `PLANNED_NOT_INTEGRATED` |
| `F23` | MCP 实际对象边界、用户授权、外发和失败回执 | P2 | P15 接口资格；P13 工具；P22 回执 | `settings.mcpAdapter` | P15「MCP 工具」；调用授权面板（拟） | `PLANNED_NOT_INTEGRATED` |
| `F24` | 复杂自动编排走独立外部执行/协作路径 | P3 | 协作 · 共享交接 / 协作任务与结果引用（handoff.fixedReference），P22 关联回执，P05 关联成果 | `exchange.orchestrationHandoff` | 协作交接中的固定引用只读预览，外部编排未接时不显示执行控件 | `PLANNED_NOT_INTEGRATED` |
| `F25` | 外部工具的双向/增量/三方语义等价、跨平台公式、时间单位、完整媒体交换包 | P1 | P16 交换互通 · 平台×方向×版本×样本；P20 历史 | `exchange.lossReport` | P16 互通面板「损失预检/冲突」；未接时不显示 | `PLANNED_NOT_INTEGRATED` |
| `F26` | 远端服务连通、许可来源下载、校验、安装、维护与升级 | P1–P2 | P15 安装资格；P19 维护/回滚 | `settings.installLifecycle` | P15 安装管理「来源/下载/校验/升级」；未接时不显示可执行控件 | `PLANNED_NOT_INTEGRATED` |

## 3. 逐项接入合同（通用模板 + 每项差异）

以下每项均包含注册、入口、版本兼容、权限、启停、失败降级、卸载、数据迁移、Core 拒错与建议验收。槽名/工具栏/错误类都是待实现合同；**未接入前不得显示虚假可用按钮**。

### F01 · 学术数据库检索与专用连接器/全文资格

- **优先级 / 状态**：P1–P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P05 文献与证据 · 公开检索结果区（P05 · 文献与证据 / 公开检索）。落点宿主组件：`frontend/src/spaces/CanonicalResearchSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P05 文献检索区「来源连接器」；未接时不渲染按钮，仅在空态/说明显示未接；对象上下文：检索协议、来源与全文资格。
- **扩展槽 / 承载**：`research.sourceProvider`（扩展槽（规划；未接入）；kind=Provider/Adapter（拟））。
- 当前技术宿主 `research.publicLookup` 接受 research-topic、source、document，仅描述对象边界。
- **数据对象**：检索协议、来源资格、DOI/摘录、全文可用性、引用与缓存。
- 以专题 ID、研究记录修订、文献固定版本与引用锚点定位。输入为检索式、数据库、时间与许可范围，输出为来源链接、摘要、全文可用性与引用。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Provider/Adapter（拟）; allowedSlots=[research.sourceProvider]; objectTypes=[检索协议、来源资格、DOI/摘录、全文可用性、引用与缓存]; refs=[F01]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P05 文献检索区「来源连接器」；未接时不渲染按钮，仅在空态/说明显示未接。
- **版本兼容**：来源 API 与适配器版本锁定；OpenAlex/Crossref/Zotero 等以实际官方版本为准；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：联网检索与来源访问按用途/目的地授权；未授权不发请求；摘要与全文资格分开；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P05 文献检索区「来源连接器」；未接时不渲染按钮，仅在空态/说明显示未接 默认不渲染。
- **失败降级**：断网/付费墙/限流/来源不合法：保留已缓存来源与原文链接，明确显示未取得及原因，不伪造结果；无静默成功、无假数据占位。
- **卸载**：移除连接器与缓存索引；保留已存来源、引用与历史回执；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：旧引用与已存快照保留；适配器升级不覆盖旧引用；DOI 去重迁移须损失报告；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[DESTINATION_NOT_ALLOWED, SOURCE_NOT_LICENSED, RATE_LIMITED, FULLTEXT_UNAVAILABLE, STALE_CITATION]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Elicit / OpenAlex / Semantic Scholar / Scite。
- **建议验收（未执行）**：版本锁检索、匹配DOI、全文资格/摘要/不可访问分开，旧引用可回落；未授权不外发。
- **交叉入口（登记）**：P15资源与扩展：外部工具/连接器资格，专业执行外部且结果需读回。

### F02 · 专业方法、实验、结果/Rubric 与研发项目版本线

- **优先级 / 状态**：P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P05 研究方案与方法 · 方法与数据分析 / 计算笔记和复现，P10/P16 仅引用证据包（P05 · 研究方案与方法 / 方法与数据分析中的方法记录）。落点宿主组件：`frontend/src/spaces/CanonicalResearchSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P05 研究方案与方法 · 方法与数据分析中的方法记录，未接时不渲染；对象上下文：方法、变量、引用和评价标准。
- **扩展槽 / 承载**：`research.methodRecord`（扩展槽（规划；未接入）；kind=Worker/Adapter（拟））。
- 当前技术宿主 `research.notes` 接受 research-topic、document，仅描述对象边界。
- **数据对象**：方法、变量、单位、算法/环境版本、初始条件、结果、人工 Rubric、版本线。
- 以专题 ID、研究记录修订、文献固定版本与引用锚点定位。输入为方法、条件、数据引用和评价标准，输出为方法记录、结果引用和评价依据。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Worker/Adapter（拟）; allowedSlots=[research.methodRecord]; objectTypes=[方法、变量、单位、算法/环境版本、初始条件、结果、人工 Rubric、版本线]; refs=[F02]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P05 研究方案与方法 · 方法与数据分析中的方法记录，未接时不渲染。
- **版本兼容**：RO-Crate/FAIR 与外部宿主版本锁定；算法与单位版本随记录固定；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：本地记录；调用专业宿主/外部执行需单独授权与隔离；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P05 研究方案与方法 · 方法与数据分析中的方法记录，未接时不渲染 默认不渲染。
- **失败降级**：无引擎时仅登记计划与外部交接；不可复算时明确标注，不冒结果；无静默成功、无假数据占位。
- **卸载**：移除适配器；保留方法/结果记录与固定版本；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：V2 不覆盖 V1；证据包版本化，未知字段保留；迁移失败回滚；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[UNSUPPORTED_UNIT, ALGORITHM_VERSION_MISSING, ARTIFACT_HASH_MISMATCH]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：RSpace / eLabFTW / OSF / RO-Crate。
- **建议验收（未执行）**：两次同题实验固定参数、单位、版本、原始数据、人工rubric、复现实验结果。
- **交叉入口（登记）**：无。

### F03 · Zotero / PaperQA2 科研工作流衔接

- **优先级 / 状态**：P1–P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P05 文献与证据 · 文献与批注 / 引用，P03 固定 PDF 阅读（P05 · 文献与证据 / 文献与批注中的引用）。落点宿主组件：`frontend/src/spaces/CanonicalResearchSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P05 文献条目「在 Zotero/固定 PDF 中核对」；P03 批注工具条（拟）；对象上下文：文献、书目、原文和批注。
- **扩展槽 / 承载**：`research.citationBridge`（扩展槽（规划；未接入）；kind=Adapter（拟））。
- 当前技术宿主 `research.evidence` 接受 research-topic、source、document，仅描述对象边界。
- **数据对象**：书目/BibTeX、附件、批注锚、固定 PDF 版本。
- 以专题 ID、研究记录修订、文献固定版本与引用锚点定位。输入为书目或附件、原文位置与摘录，输出为可回查的书目、引文和批注锚点。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Adapter（拟）; allowedSlots=[research.citationBridge]; objectTypes=[书目/BibTeX、附件、批注锚、固定 PDF 版本]; refs=[F03]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P05 文献条目「在 Zotero/固定 PDF 中核对」；P03 批注工具条（拟）。
- **版本兼容**：Zotero API/客户端版本与本地库版本单独核对；PDF 固定版本；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：读取本地 Zotero 数据需用户授权；默认不写回真实库；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P05 文献条目「在 Zotero/固定 PDF 中核对」；P03 批注工具条（拟） 默认不渲染。
- **失败降级**：无 Zotero 时保留本地书目与 PDF；缺全文显示缺失，不用摘要冒充全文；无静默成功、无假数据占位。
- **卸载**：移除桥接；保留本地导入的书目、批注副本与固定 PDF；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：批注/书目映射版本化；同名与缺全文冲突保留，不覆盖；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[SOURCE_VERSION_MISMATCH, ATTACHMENT_MISSING, WRITE_TO_EXTERNAL_LIBRARY_FORBIDDEN]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Zotero / PaperQA2 / Semantic Scholar。
- **建议验收（未执行）**：固定引用双向回读、来源断裂、旧PDF注释与新版本不串。
- **交叉入口（登记）**：P15资源与扩展：外部工具/连接器资格，专业执行外部且结果需读回。

### F04 · Asta / 科研 Agent / Intern-S2 / 端砚候选

- **优先级 / 状态**：P3；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P05 文献与证据 · 研究对话 / 待核结果，P22 任务回执（P05 · 文献与证据 / 研究对话中的外部任务引用）。落点宿主组件：`frontend/src/spaces/CanonicalResearchSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P05 文献与证据 · 研究对话中的外部任务引用，P22 仅引用同一任务回执；对象上下文：研究计划、委托范围与结果引用。
- **扩展槽 / 承载**：`research.agentTask`（扩展槽（规划；未接入）；kind=Worker/Tool（拟））。
- 当前技术宿主 `research.tools` 接受 research-topic、document、knowledge，仅描述对象边界。
- **数据对象**：问题、步骤、来源、预算、任务范围、回执、失败/停止。
- 以专题 ID、研究记录修订、文献固定版本与引用锚点定位。输入为研究问题、允许步骤、来源范围与预算，输出为待核结果、证据与任务回执。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Worker/Tool（拟）; allowedSlots=[research.agentTask]; objectTypes=[问题、步骤、来源、预算、任务范围、回执、失败/停止]; refs=[F04]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P05 文献与证据 · 研究对话中的外部任务引用，P22 仅引用同一任务回执。
- **版本兼容**：Agent/模型/工具版本锁定；外部服务按官方接口版本；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：模型调用与外部执行需逐用途授权；预算/范围明确；撤权迟回拒绝；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P05 文献与证据 · 研究对话中的外部任务引用，P22 仅引用同一任务回执 默认不渲染。
- **失败降级**：无授权/无模型/超预算：不发起，保留计划与失败原因；不显示成功；无静默成功、无假数据占位。
- **卸载**：移除适配器，保留历史任务与回执只读；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：旧任务与来源保留；新版本不回写旧回执；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[MODEL_NOT_AUTHORIZED, BUDGET_EXCEEDED, TASK_CANCELLED, LATE_RESULT_REJECTED]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Asta / Intern-S2 / Elicit Research Agent。
- **建议验收（未执行）**：受控公开问题，逐来源任务记录、等待、真实回执/失败/停止；不冒已接。
- **交叉入口（登记）**：P15资源与扩展：外部工具/连接器资格，专业执行外部且结果需读回。

### F05 · AstaBench / OpenScholar 研究线索资格

- **优先级 / 状态**：P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P05 文献与证据 · 研究对话 / 评测报告，P14 独立复测（P05 · 文献与证据 / 研究对话中的评测报告）。落点宿主组件：`frontend/src/spaces/CanonicalResearchSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P05 文献与证据 · 研究对话中的基准评测报告，P14 独立复测另行核验；对象上下文：基准样本、评测方案与报告。
- **扩展槽 / 承载**：`research.benchmarkSuite`（扩展槽（规划；未接入）；kind=Worker/Tool（拟））。
- 当前技术宿主 `research.tools` 接受 research-topic、document，仅描述对象边界。
- **数据对象**：冻结题集/题源、模型、时限、预算、隔离、评分与引用回查。
- 以冻结样本摘要、模型版本和评测协议定位。输入为所选样本、评分规则、隔离范围与预算，输出为评测报告和原始证据引用。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Worker/Tool（拟）; allowedSlots=[research.benchmarkSuite]; objectTypes=[冻结题集/题源、模型、时限、预算、隔离、评分与引用回查]; refs=[F05]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P05 文献与证据 · 研究对话中的基准评测报告，P14 独立复测另行核验。
- **版本兼容**：基准集/题源/模型/评分器版本冻结；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：模型/测试集/外部服务授权；测试隔离；不得以排行榜代替本产品验收；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P05 文献与证据 · 研究对话中的基准评测报告，P14 独立复测另行核验 默认不渲染。
- **失败降级**：缺模型/缺题集/超时：报告 NOT_RUN 与原因，不伪造分数；无静默成功、无假数据占位。
- **卸载**：移除评测运行器；保留历史评测记录；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：新基准版本不改写旧结果；题集冻结、评分器版本可回查；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[BENCHMARK_NOT_FROZEN, MODEL_NOT_AUTHORIZED, TEST_ISOLATION_BROKEN]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：AstaBench / OpenScholar / Scite。
- **建议验收（未执行）**：独立留出问题、精确引文、矛盾/撤稿、失败与成本，模型须授权。
- **交叉入口（登记）**：P15资源与扩展：外部工具/连接器资格，专业执行外部且结果需读回。

### F06 · 自动文献综述、专业依据核验、真人研究验收

- **优先级 / 状态**：P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P05 文献与证据 · 文献与批注 / 综述证据表（research.evidence）（P05 · 文献与证据 / 文献与批注中的综述和证据表）。落点宿主组件：`frontend/src/spaces/CanonicalResearchSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：固定文献的综述与筛选协议，双审只约束所选协议，不限制普通入库；未接时不渲染；对象上下文：固定文献、筛选记录、撤稿标记与证据快照。
- **扩展槽 / 承载**：`research.reviewProtocol`（扩展槽（规划；未接入）；kind=Plugin/Worker（拟））。
- 当前技术宿主 `research.evidence` 接受 research-topic、document，仅描述对象边界。
- **数据对象**：专题固定文献、引用锚、检索式、筛选理由、证据快照、分歧、排除原因与可选复核。
- 以专题 ID、研究记录修订、文献固定版本与引用锚点定位。输入为检索协议、文献版本、纳排条件和依据，输出为综述候选、筛选理由、分歧与可核查引文。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Plugin/Worker（拟）; allowedSlots=[research.reviewProtocol]; objectTypes=[专题固定文献、引用锚、检索式、筛选理由、证据快照、分歧、排除原因与可选复核]; refs=[F06]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：固定文献的综述与筛选协议，双审只约束所选协议，不限制普通入库；未接时不渲染。
- **版本兼容**：检索式/协议版本冻结；来源快照 hash；外部工具版本核对；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：文献访问与模型调用授权；人工签收独立；不外发未授权全文；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：固定文献的综述与筛选协议，双审只约束所选协议，不限制普通入库；未接时不渲染 默认不渲染。
- **失败降级**：缺全文/二审/模型时只显示已有证据与未完成状态，不自动签收；无静默成功、无假数据占位。
- **卸载**：移除工作流适配器；保留证据表、排除理由与签收记录；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：协议版本化，旧筛选记录只读；新增来源保留旧快照；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[PROTOCOL_NOT_FROZEN, SECOND_REVIEW_MISSING, EVIDENCE_SNAPSHOT_MISSING]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Elicit Systematic Reviews / Consensus / Scite。
- **建议验收（未执行）**：冻结检索式、双人筛选、证据引用、保排除原因、人审核证真实报告。
- **交叉入口（登记）**：无。

### F07 · GraphRAG 多跳、别名消歧、自动实体关系推断

- **优先级 / 状态**：P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P05 文献与证据 · 研究对话 / 证据关系，P04 关系引用（P05 · 文献与证据 / 研究对话中的证据关系）。落点宿主组件：`frontend/src/spaces/CanonicalResearchSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P05 研究对话中的实体和证据关系，P04 仅关联引用，推断默认候选；对象上下文：主张、证据、关系及推断来源。
- **扩展槽 / 承载**：`graph.relationInspector`（扩展槽（规划；未接入）；kind=Worker/Adapter（拟））。
- 当前技术宿主 `research.tools` 接受 research-topic、document、knowledge，仅描述对象边界。
- **数据对象**：实体别名、边、方向、来源、版本、时间、候选/互斥/撤回。
- 以专题 ID、研究记录修订、文献固定版本与引用锚点定位。输入为待比较主张、实体和原文锚点，输出为支持、反证、关系路径与不确定性。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Worker/Adapter（拟）; allowedSlots=[graph.relationInspector]; objectTypes=[实体别名、边、方向、来源、版本、时间、候选/互斥/撤回]; refs=[F07]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P05 研究对话中的实体和证据关系，P04 仅关联引用，推断默认候选。
- **版本兼容**：图索引版本与来源版本绑定；抽取器/模型版本固定；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：推断关系默认候选，不得自动成为事实；撤回即拒；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P05 研究对话中的实体和证据关系，P04 仅关联引用，推断默认候选 默认不渲染。
- **失败降级**：无图/无模型：表格与列表回退；未知/互斥边显式标注；无静默成功、无假数据占位。
- **卸载**：移除图投影与推断索引；保留来源与人工确认关系；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：图索引可重建；旧版本边的来源/时间保留；不覆盖人工决定；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[UNSUPPORTED_RELATION, ALIAS_AMBIGUOUS, SOURCE_REVOKED, STALE_GRAPH_VERSION]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Graphiti / LightRAG / GraphRAG。
- **建议验收（未执行）**：实体别名与错误关系反例；多跳引用须原件回证，失效/撤回即拒。
- **交叉入口（登记）**：P15资源与扩展：外部工具/连接器资格，专业执行外部且结果需读回。

### F08 · 连续增量图索引与大型图布局

- **优先级 / 状态**：P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P05 文献与证据 · 研究对话 / 图索引，P04/P21 图引用（P05 · 文献与证据 / 研究对话中的图索引）。落点宿主组件：`frontend/src/spaces/CanonicalResearchSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P05 研究对话中的图索引状态，P04/P21 仅关联引用，未接时不显示；对象上下文：专题关系图和索引快照。
- **扩展槽 / 承载**：`graph.incrementalIndex`（扩展槽（规划；未接入）；kind=Worker/Tool（拟））。
- 当前技术宿主 `research.tools` 接受 research-topic、document，仅描述对象边界。
- **数据对象**：事件水位、增量索引、渐进布局、取消、缓存限额、表格回退。
- 以专题 ID、研究记录修订、文献固定版本与引用锚点定位。输入为变更序列、索引水位与局部范围，输出为增量索引与可追溯布局。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Worker/Tool（拟）; allowedSlots=[graph.incrementalIndex]; objectTypes=[事件水位、增量索引、渐进布局、取消、缓存限额、表格回退]; refs=[F08]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P05 研究对话中的图索引状态，P04/P21 仅关联引用，未接时不显示。
- **版本兼容**：索引 schema 与图算法版本锁定；可重建；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：本地派生索引；资源预算、取消与限额；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P05 研究对话中的图索引状态，P04/P21 仅关联引用，未接时不显示 默认不渲染。
- **失败降级**：大图超限：降级为局部图/列表；显示滞后/截断；不静默丢节点；无静默成功、无假数据占位。
- **卸载**：移除派生索引与缓存；源数据不动；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：全量重建前保留旧索引只读；水位迁移失败回滚；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[INDEX_SCHEMA_MISMATCH, GRAPH_TOO_LARGE, RESOURCE_LIMIT_EXCEEDED]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Obsidian / SiYuan / Graphiti / LightRAG。
- **建议验收（未执行）**：大规模万对象合成，局部图索引增量重建、冷启选择和查询保持。
- **交叉入口（登记）**：P15资源与扩展：外部工具/连接器资格，专业执行外部且结果需读回。

### F09 · 参数仿真、单位算法版本、初始条件、结果/实验记录，Manim/浏览器计算/Python/WASM 候选

- **优先级 / 状态**：P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P05 实验与仿真 · 实验记录与仿真结果（research.notes，experiments 与 references）（P05 · 实验与仿真 / 实验记录与仿真结果）。落点宿主组件：`frontend/src/spaces/CanonicalResearchSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：固定实验记录的参数、单位与外部结果引用；P07/P21 仅引用结果，未接时不渲染执行控件；对象上下文：实验、参数、单位和外部结果引用。
- **扩展槽 / 承载**：`research.simulationAdapter`（扩展槽（规划；未接入）；kind=Worker/Tool（拟））。
- 当前技术宿主 `research.notes` 接受 research-topic、document，仅描述对象边界。
- **数据对象**：实验记录、数据摘要、参数、单位、算法版本、初始条件、仿真结果、误差和工程产物引用。
- 以专题修订、数据摘要、算法版本与结果来源定位。输入为参数值、单位、初始条件与外部产物引用，输出为实验记录、结果引用、误差与复现依据。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Worker/Tool（拟）; allowedSlots=[research.simulationAdapter]; objectTypes=[实验记录、数据摘要、参数、单位、算法版本、初始条件、仿真结果、误差和工程产物引用]; refs=[F09]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：固定实验记录的参数、单位与外部结果引用；P07/P21 仅引用结果，未接时不渲染执行控件。
- **版本兼容**：引擎/算法/单位版本锁定；Manim/Jupyter/WASM 按实际版本；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：沙箱/隔离执行；资源配额；专业 CAD/CAE 留外部宿主；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：固定实验记录的参数、单位与外部结果引用；P07/P21 仅引用结果，未接时不渲染执行控件 默认不渲染。
- **失败降级**：无引擎或单位不支持时保留实验记录和历史结果引用，不生成本次结果；无静默成功、无假数据占位。
- **卸载**：移除执行适配器；保留参数、来源与输出 hash 记录；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：结果与参数版本化；不覆盖旧版；模型代码版本可回查；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[UNIT_UNSUPPORTED, ENGINE_UNAVAILABLE, SANDBOX_DENIED, OUTPUT_HASH_MISMATCH]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：JupyterLab / Livebook / CODAP / PhET / GeoGebra。
- **建议验收（未执行）**：可回读参数算法版本和单位，隔离执行、失败替代；内容许可单验。
- **交叉入口（登记）**：P15资源与扩展：外部工具/连接器资格，专业执行外部且结果需读回。

### F10 · Kiwix 离线检索、Webrecorder / ReplayWeb.page 网页快照、SearXNG 候选、Wikidata 仅线索

- **优先级 / 状态**：P1；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P02 原件与转换 · 全部原件 / 离线快照，P03 阅读，P16 导入（P02 · 原件与转换 / 全部原件的离线快照）。落点宿主组件：`frontend/src/spaces/CanonicalLibrarySpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P02/P16「离线快照/静态回放」；未接时不显示；对象上下文：快照与静态摘录。
- **扩展槽 / 承载**：`library.snapshotReader`（扩展槽（规划；未接入）；kind=Renderer/Adapter（拟））。
- 当前技术宿主 `library.originalInspector` 接受 source、document，仅描述对象边界。
- **数据对象**：ZIM/WACZ、URL、时刻、快照 hash、静态净化、离线读取。
- 以来源 ID、原件 SHA-256、转换配置版本定位。输入为离线包、URL、采集时刻与检索式，输出为可回查的静态片段与快照定位。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Renderer/Adapter（拟）; allowedSlots=[library.snapshotReader]; objectTypes=[ZIM/WACZ、URL、时刻、快照 hash、静态净化、离线读取]; refs=[F10]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P02/P16「离线快照/静态回放」；未接时不显示。
- **版本兼容**：ZIM/WACZ/回放器版本锁定；快照 hash 固定；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：网页捕获/公网搜索另获授权；隐私/版权独立审查；禁用任意脚本；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P02/P16「离线快照/静态回放」；未接时不显示 默认不渲染。
- **失败降级**：断网/外链/未知结构：只读静态快照或原件；显示不可用，不发起网络；无静默成功、无假数据占位。
- **卸载**：移除回放器；保留已存快照原件/索引；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：快照格式版本化；旧锚保留；迁移失败保留旧快照；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[SNAPSHOT_HASH_MISMATCH, NETWORK_NOT_AUTHORIZED, UNSUPPORTED_SNAPSHOT]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Kiwix / ReplayWeb.page / SearXNG / Wikidata。
- **建议验收（未执行）**：授权网页快照固化；断网真可检索，候选明确仅线索，来源版权/隐私独立。
- **交叉入口（登记）**：无。

### F11 · 外部模型/软件归纳经验知识、规则与技能、自动提炼候选及跨会话/客户端范围

- **优先级 / 状态**：P0–P1；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P13 知识与记忆 · AI 资产候选 / 规则与技能，P14 纠正，P22 回执（P13 · 知识与记忆 / AI 资产候选中的规则与技能）。落点宿主组件：`frontend/src/spaces/CanonicalAiAssetsSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P13 资产区「提炼候选/记忆适配器」；未接时不显示；对象上下文：规则、技能、提示与经验来源。
- **扩展槽 / 承载**：`ai.memoryAdapter`（扩展槽（规划；未接入）；kind=Adapter/Worker（拟））。
- 当前技术宿主 `ai.assetInspector` 接受 ai-asset、knowledge、document，仅描述对象边界。
- **数据对象**：来源、模型、规则/经验/技能、适用范围、候选、授权、撤回。
- 以资产 ID、固定版本、来源记录及授权期限定位。输入为规则或经验、适用对象与限制，输出为可审阅的候选和来源引用。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Adapter/Worker（拟）; allowedSlots=[ai.memoryAdapter]; objectTypes=[来源、模型、规则/经验/技能、适用范围、候选、授权、撤回]; refs=[F11]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P13 资产区「提炼候选/记忆适配器」；未接时不显示。
- **版本兼容**：上游 memory/adapter 版本锁定；规则/技能版本化；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：人工审核后才采用；模型调用独立授权；不得自动写入知识事实；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P13 资产区「提炼候选/记忆适配器」；未接时不显示 默认不渲染。
- **失败降级**：无模型/无授权：只显示候选依据与未接状态；不生成伪候选；无静默成功、无假数据占位。
- **卸载**：移除适配器与派生记忆索引；保留来源与已采用资产；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：候选/已采用版本分离；旧资产不自动迁移；失效规则保留历史；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[ADOPTION_REQUIRES_REVIEW, MODEL_NOT_AUTHORIZED, SCOPE_MISMATCH]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Letta / Mem0 / OpenViking / Promptfoo。
- **建议验收（未执行）**：人审核准提炼，源/规则/技能scope，跨任务冷启盲题、来源删除。
- **交叉入口（登记）**：角色获准记忆不等于自动提炼跨客户端项目知识，当前仅独立角色档案。

### F12 · 跨项目范围、冲突/变化/失效线索、授权后真实采用影响

- **优先级 / 状态**：P0–P1；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P13 知识与记忆 · AI 资产候选 / 冲突、适用范围与撤回，P14 盲测，P20 历史（P13 · 知识与记忆 / AI 资产候选中的冲突、适用范围与撤回）。落点宿主组件：`frontend/src/spaces/CanonicalAiAssetsSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P13 范围/冲突检视器；未接时不渲染；对象上下文：资产冲突、授权和历史修订。
- **扩展槽 / 承载**：`ai.scopeConflictInspector`（扩展槽（规划；未接入）；kind=Tool/Adapter（拟））。
- 当前技术宿主 `ai.assetInspector` 接受 ai-asset，仅描述对象边界。
- **数据对象**：项目、角色、资产、版本、用途、对象、期限、授权、冲突/过期/撤回。
- 以资产 ID、固定版本、来源记录及授权期限定位。输入为范围、版本差异及撤回选择，输出为冲突清单与有效范围。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Tool/Adapter（拟）; allowedSlots=[ai.scopeConflictInspector]; objectTypes=[项目、角色、资产、版本、用途、对象、期限、授权、冲突/过期/撤回]; refs=[F12]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P13 范围/冲突检视器；未接时不渲染。
- **版本兼容**：授权/资产/模型版本固定；旧审计只读；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：以 Core grant 为准；撤权拒绝新用；旧审计保留；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P13 范围/冲突检视器；未接时不渲染 默认不渲染。
- **失败降级**：缺范围/冲突未知：默认拒绝新调用；显示历史与原因；无静默成功、无假数据占位。
- **卸载**：移除检视器；授权记录与审计保留；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：授权维度迁移需版本化与回滚；旧审计不改写；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[GRANT_EXPIRED_OR_REVOKED, SCOPE_CONFLICT, PURPOSE_MISMATCH]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Graphiti / OpenViking / Letta / Langfuse。
- **建议验收（未执行）**：两个同名不同项目资料、过时/冲突、撤权拒新用，实际旧审计保留。
- **交叉入口（登记）**：知知不自动跨项目/跨设备授权或采用知识。

### F13 · 可选参数训练实验、资源及回滚

- **优先级 / 状态**：P4；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P19 设置 · 模型与匹配 / 参数训练实验与回滚（预留）（P19 · 模型与匹配 / 参数训练实验与回滚）。落点宿主组件：`frontend/src/components/ModelConfigurationPanel.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：模型配置面板内预留参数训练实验，默认关闭，未接时不显示；对象上下文：基础模型、训练集和留出集。
- **扩展槽 / 承载**：`settings.trainingExperiment`（扩展槽（规划；未接入）；kind=Worker/Plugin（拟））。
- 当前技术宿主 `settings.models` 接受 workspace-settings，仅描述对象边界。
- **数据对象**：授权训练数据、冻结基础权重、样本 hash、预算、留出盲题、回滚。
- 以权重版本、样本摘要和环境版本定位。输入为授权样本、预算和回滚点，输出为独立实验产物及留出结果。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Worker/Plugin（拟）; allowedSlots=[settings.trainingExperiment]; objectTypes=[授权训练数据、冻结基础权重、样本 hash、预算、留出盲题、回滚]; refs=[F13]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：模型配置面板内预留参数训练实验，默认关闭，未接时不显示。
- **版本兼容**：基础模型/训练器/数据版本固定；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：显式同意、逐用途授权；默认不训练；资源与回滚条件先行；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：模型配置面板内预留参数训练实验，默认关闭，未接时不显示 默认不渲染。
- **失败降级**：无资源/未同意：默认关闭；不下载/不训练；保留计划；无静默成功、无假数据占位。
- **卸载**：回滚权重与产物；保留训练记录与授权；不删基础模型；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：训练产物版本化；失败回滚；不覆盖旧权重；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[TRAINING_NOT_CONSENTED, BASE_MODEL_UNPINNED, RESOURCE_BUDGET_EXCEEDED]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：独立离线训练、PEFT类实验器（再核）。
- **建议验收（未执行）**：授权训练数据、冻结基础权重、留出盲题无RAG、遗忘/回滚、安全复测；默认不训。
- **交叉入口（登记）**：无。

### F14 · 将更多 Provider、FAST/DEEP、8GB 排队、预算/真实额度以及调用资格逐项取证

- **优先级 / 状态**：P0–P1；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P19 设置 · 模型与匹配 / 模型、用途与调用预算（预留），P22 仅关联任务回执（P19 · 模型与匹配 / 模型、用途与调用预算）。落点宿主组件：`frontend/src/components/ModelConfigurationPanel.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：模型配置面板内预留服务商与调用预算，未接时不显示；对象上下文：模型配置、额度和调用条件。
- **扩展槽 / 承载**：`settings.providerBudget`（扩展槽（规划；未接入）；kind=Provider/Adapter（拟））。
- 当前技术宿主 `settings.models` 接受 workspace-settings，仅描述对象边界。
- **数据对象**：Provider、模型身份、能力、隐私、额度、并发、预算、取消、用量回执。
- 以配置作用域、修订及适配版本定位。输入为模型、任务类型、资源与费用上限，输出为可用范围、匹配及预算状态。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Provider/Adapter（拟）; allowedSlots=[settings.providerBudget]; objectTypes=[Provider、模型身份、能力、隐私、额度、并发、预算、取消、用量回执]; refs=[F14]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：模型配置面板内预留服务商与调用预算，未接时不显示。
- **版本兼容**：Provider/SDK 版本锁定；模型身份核对；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：密钥由 Owner 持有；不读取/不记录凭据；云调用另授权；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：模型配置面板内预留服务商与调用预算，未接时不显示 默认不渲染。
- **失败降级**：错模型/限额/内存不足/额度未知：显示真实不可用；不假报成功；无静默成功、无假数据占位。
- **卸载**：移除 Provider 配置；保留用量回执；不删外部账；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：配置版本化；不自动换模型/端点；回滚保留旧配置；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[PROVIDER_UNAVAILABLE, MODEL_IDENTITY_MISMATCH, QUOTA_EXCEEDED, CREDENTIAL_UNREADABLE]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：LM Studio / Ollama / Promptfoo / Langfuse。
- **建议验收（未执行）**：本地/云分离、模型身份、隐私、预算、8GB队列、取消和真用量回执。
- **交叉入口（登记）**：无。

### F15 · 全局联网/外发/日志策略、数据出境和目的地、受控凭据引用

- **优先级 / 状态**：P0；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P19 设置 · 隐私与权限；P13/P22 调用预览（P19 · 隐私与权限 / 数据外发与凭据引用）。落点宿主组件：`frontend/src/spaces/StitchSettingsSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P19 隐私区「联网与数据出境策略」；默认拒绝；对象上下文：授权范围和凭据引用。
- **扩展槽 / 承载**：`settings.egressPolicy`（扩展槽（规划；未接入）；kind=Core policy/Plugin（拟））。
- 当前技术宿主 `settings.privacy` 接受 workspace-settings，仅描述对象边界。
- **数据对象**：目的地、字段、用途、期限、凭据引用、日志脱敏、重放/过期。
- 以配置作用域、修订及适配版本定位。输入为目的地、字段、用途和期限，输出为可审阅的范围、脱敏日志与授权状态。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Core policy/Plugin（拟）; allowedSlots=[settings.egressPolicy]; objectTypes=[目的地、字段、用途、期限、凭据引用、日志脱敏、重放/过期]; refs=[F15]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P19 隐私区「联网与数据出境策略」；默认拒绝。
- **版本兼容**：策略 schema 版本化；目的地/字段变更需重审；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：默认拒绝；允许目的地/最少片段；凭据由 OS 提供引用；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P19 隐私区「联网与数据出境策略」；默认拒绝 默认不渲染。
- **失败降级**：策略不可读/未知目的地：fail-closed，不发请求；无静默成功、无假数据占位。
- **卸载**：撤销策略与凭据引用；保留审计；不泄露旧值；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：策略版本化；旧授权按期限拒绝；变更需重新授权；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[EGRESS_NOT_AUTHORIZED, DESTINATION_NOT_ALLOWED, CREDENTIAL_LEAK_RISK, POLICY_UNREADABLE]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：MCP官方授权 / OWASP / RAG适配。
- **建议验收（未执行）**：无授权禁止网络及数据出境、目的地/最少片段固定、重放/过期/日志不泄漏。
- **交叉入口（登记）**：P13授权上下文管理已采用知识的用途/权限；设置全局策略尚不能编辑。

### F16 · 跨设备同步、协作、三方冲突、加密密钥恢复与移动适配

- **优先级 / 状态**：P1；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：协作 · 共享交接 / 交接版本与差异（handoff.fixedReference）（GLOBAL-COLLAB · 共享交接 / 交接版本与差异）。落点宿主组件：`frontend/src/components/ProjectHandoffReader.tsx` → `frontend/src/components/ProjectHandoffReader.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：协作交接中的固定引用只读预览，跨设备同步与三方冲突处理未接入时不显示执行控件；对象上下文：设备、基线和双方引用。
- **扩展槽 / 承载**：`exchange.syncAdapter`（扩展槽（规划；未接入）；kind=Adapter/Protocol（拟））。
- 当前技术宿主 `handoff.fixedReference` 接受 handoff-reference，仅描述对象边界。
- **数据对象**：本地 Core 主权、端身份、离线队列、三方差异、密钥、恢复、固定读位。
- 以原库、对象 ID、固定版本、交接清单摘要定位。输入为交接基线、端身份与变更，输出为待处理差异、冲突及恢复依据。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Adapter/Protocol（拟）; allowedSlots=[exchange.syncAdapter]; objectTypes=[本地 Core 主权、端身份、离线队列、三方差异、密钥、恢复、固定读位]; refs=[F16]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：协作交接中的固定引用只读预览，跨设备同步与三方冲突处理未接入时不显示执行控件。
- **版本兼容**：同步协议版本化；端版本/密钥版本核对；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：端授权与密钥恢复独立；不建第二主库/云业务服务器；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：协作交接中的固定引用只读预览，跨设备同步与三方冲突处理未接入时不显示执行控件 默认不渲染。
- **失败降级**：离线/冲突/密钥不可用：本地只读、显式冲突，不静默覆盖；无静默成功、无假数据占位。
- **卸载**：停止同步并撤销端；保留本地数据与冲突记录；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：同步状态版本化；冲突保留双方版本；失败回滚；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[SYNC_PROTOCOL_MISMATCH, KEY_UNAVAILABLE, THREE_WAY_CONFLICT, STALE_READ_POSITION]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Obsidian / SiYuan / Joplin / Anytype / Logseq。
- **建议验收（未执行）**：真两端离线、三方冲突、加密密钥撤销和恢复、冷启旧锚；Rust唯一写者。
- **交叉入口（登记）**：P16仅本机交换/资格说明；P19隐私与权限；不冒跨端同步/共同审阅/发送。

### F17 · 新增受限 Job 的主体与对象、预算、状态/检查点/回执和受限 runner

- **优先级 / 状态**：P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P22 任务与记录 · AI 任务记录 / 已核历史回执（ai.taskInspector）（P22 · 任务与记录 / AI 任务记录中的已核历史回执）。落点宿主组件：`frontend/src/spaces/CanonicalMachineReceiptsSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P22 历史回执详情，关联未来受限任务执行器，查看回执不触发任务；对象上下文：已读取的历史任务及拟接入的受限任务执行器。
- **扩展槽 / 承载**：`job.receiptView`（扩展槽（规划；未接入）；kind=Worker/Runner（拟））。
- 当前技术宿主 `ai.taskInspector` 接受 task-receipt，仅描述对象边界。
- **数据对象**：不可变计划、主体/对象、预算、检查点、幂等、停止/取消、回执、runner。
- 以任务 ID 与记录中的输入、知识和模型版本，回执自身版本未读取定位。输入为历史任务引用及拟验证的主体、对象、计划和预算，输出为历史回执及拟记录的运行状态、检查点与停止原因。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Worker/Runner（拟）; allowedSlots=[job.receiptView]; objectTypes=[不可变计划、主体/对象、预算、检查点、幂等、停止/取消、回执、runner]; refs=[F17]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P22 历史回执详情，关联未来受限任务执行器，查看回执不触发任务。
- **版本兼容**：现有历史回执记录输入、知识和模型版本，回执自身版本未读取。未来执行器按工具版本与计划摘要绑定；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：读取历史不授予执行权限。Core 校验主体、对象、预算和授权，网络默认关，撤权迟回拒绝；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P22 历史回执详情，关联未来受限任务执行器，查看回执不触发任务 默认不渲染。
- **失败降级**：超预算/失败/取消/重启：保留检查点与失败回执；不冒成功；无静默成功、无假数据占位。
- **卸载**：停止 runner；保留任务/回执；派生缓存按规则清理；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：计划/检查点版本化；重启恢复；旧回执只读；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[PLAN_HASH_MISMATCH, BUDGET_EXCEEDED, RUNNER_NOT_QUALIFIED, LATE_RESULT_REJECTED]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Galaxy / Jupyter / Promptfoo / Inspect AI。
- **建议验收（未执行）**：受限Job固定对象、预算、停止、失败、工具版本、输出hash及恢复；不自建通用Agent平台。
- **交叉入口（登记）**：无。

### F18 · Worker / Plugin / Skill / Provider / Tool 的独立身份、版本与接入资格

- **优先级 / 状态**：P1；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P15 资源与扩展 · 插件目录；P17/P18 详情；P19 配置（P15 · 扩展与插件 / 资源与扩展中的扩展管理）。落点宿主组件：`frontend/src/spaces/CanonicalResourcesSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P15 扩展目录「安装/启停/版本」；未接时不显示可执行控件；对象上下文：扩展、插件和适配器。
- **扩展槽 / 承载**：`settings.extensionRegistry`（扩展槽（规划；未接入）；kind=Registry/Plugin（拟））。
- 当前技术宿主 `settings.resourceInspector` 接受 resource-entry，仅描述对象边界。
- **数据对象**：扩展身份、kind、semver、许可/依赖、宿主、槽/对象、权限、回执。
- 以扩展 ID、版本、来源摘要及宿主兼容范围定位。输入为清单、依赖、许可及声明权限，输出为目录、安装、启用和授权的独立状态。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Registry/Plugin（拟）; allowedSlots=[settings.extensionRegistry]; objectTypes=[扩展身份、kind、semver、许可/依赖、宿主、槽/对象、权限、回执]; refs=[F18]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P15 扩展目录「安装/启停/版本」；未接时不显示可执行控件。
- **版本兼容**：semver/apiRange/宿主 OS/arch；重复/坏签名/错宿主/冲突槽拒绝；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：安装权限、业务授权、外发权限独立；仅可信编译组件/隔离进程；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P15 扩展目录「安装/启停/版本」；未接时不显示可执行控件 默认不渲染。
- **失败降级**：未知 schema/缺依赖/签名失败：禁用并解释；不影响已有业务；无静默成功、无假数据占位。
- **卸载**：卸载停止新任务、撤销注册；历史可读；不删业务数据；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：升级先权限差异与回滚迁移；旧版本 manifest 保留；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[DUPLICATE_EXTENSION, SIGNATURE_INVALID, HOST_MISMATCH, SLOT_CONFLICT, UNKNOWN_SCHEMA]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Dify / OpenViking SDK / 工具插件生态。
- **建议验收（未执行）**：真实许可版本/identity/权限/worker配额，禁用后拒新用、保历史输出。
- **交叉入口（登记）**：P19扩展与插件→P15资源与扩展（原源只读配置计划；不启停）。

### F19 · 外部内容静态受限呈现、外部生产者与审阅守门

- **优先级 / 状态**：P1–P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：协作 · 共享交接 / 外部成果只读审阅，P03/P07/P10/P16 引用（GLOBAL-COLLAB · 共享交接 / 外部成果只读审阅）。落点宿主组件：`frontend/src/components/ProjectHandoffReader.tsx` → `frontend/src/components/ProjectHandoffReader.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：内容检视器「静态内容」；未接时不显示；对象上下文：外部生产者、成果与脱敏范围。
- **扩展槽 / 承载**：`content.staticRenderer`（扩展槽（规划；未接入）；kind=Renderer（拟））。
- 当前技术宿主 `handoff.fixedReference` 接受 handoff-reference，仅描述对象边界。
- **数据对象**：静态 HTML/Notebook/Quarto/WACZ 输出、生产者、原件、版本、审阅。
- 以原库、对象 ID、固定版本、交接清单摘要定位。输入为固定产物、来源与允许字段，输出为静态预览、脱敏范围和审阅依据。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Renderer（拟）; allowedSlots=[content.staticRenderer]; objectTypes=[静态 HTML/Notebook/Quarto/WACZ 输出、生产者、原件、版本、审阅]; refs=[F19]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：内容检视器「静态内容」；未接时不显示。
- **版本兼容**：渲染器/内容格式版本锁定；固定源与 hash；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：禁止任意脚本/外链/权限提升；只读；未知结构安全降级；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：内容检视器「静态内容」；未接时不显示 默认不渲染。
- **失败降级**：脚本/外链/未知结构：静态只读或原件；不执行；显示降级原因；无静默成功、无假数据占位。
- **卸载**：移除渲染器；保留原件/审阅记录；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：内容版本化；渲染器升级不改变已审阅版本；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[UNSAFE_ACTIVE_CONTENT, EXTERNAL_FETCH_BLOCKED, UNKNOWN_CONTENT_SCHEMA]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：H5P / Quarto / RO-Crate / 真实iframe静态内容。
- **建议验收（未执行）**：本地安全受限显示，禁止任意脚本权限；固定源、反馈、状态和失败降级。
- **交叉入口（登记）**：P16仅本机交换/资格说明；P19隐私与权限；不冒跨端同步/共同审阅/发送。

### F20 · API 专用适配，登记方向、版本、对象、权限、拒绝与读回

- **优先级 / 状态**：P1–P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P15 资源与扩展 · 接口资格；P13 工具；P05/P22 结果（P15 · 扩展与插件 / 资源与扩展中的 API 适配）。落点宿主组件：`frontend/src/spaces/CanonicalResourcesSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P15 接口目录「API 适配器」；操作处（拟）；对象上下文：接口描述与对象边界。
- **扩展槽 / 承载**：`settings.apiAdapter`（扩展槽（规划；未接入）；kind=API Adapter（拟））。
- 当前技术宿主 `settings.resourceInspector` 接受 resource-entry，仅描述对象边界。
- **数据对象**：OpenAPI/JSON Schema、方向、对象、字段、权限、速率、读回。
- 以扩展 ID、版本、来源摘要及宿主兼容范围定位。输入为接口协议、方向、对象和字段，输出为校验结果与可核对响应。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=API Adapter（拟）; allowedSlots=[settings.apiAdapter]; objectTypes=[OpenAPI/JSON Schema、方向、对象、字段、权限、速率、读回]; refs=[F20]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P15 接口目录「API 适配器」；操作处（拟）。
- **版本兼容**：OpenAPI/接口版本锁定；实际官方版本核对；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：按方向/对象/字段/用途授权；限流/预算；不外发未授权数据；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P15 接口目录「API 适配器」；操作处（拟） 默认不渲染。
- **失败降级**：版本错/429/越权/未知字段：拒绝并保留错误；不无限重试；无静默成功、无假数据占位。
- **卸载**：移除适配器；保留已导入结果/回执；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：接口版本迁移与损失报告；旧回执保留；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[API_VERSION_MISMATCH, RATE_LIMITED, OBJECT_SCOPE_MISMATCH, UNKNOWN_FIELD_POLICY]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：官方OpenAPI / RSpace / Zotero / Semantic Scholar API。
- **建议验收（未执行）**：单一接口实际成功/失败/未知字段/授权/固定来源与回读，禁把按钮当接通。
- **交叉入口（登记）**：P19扩展与插件→P15资源与扩展（原源只读配置计划；不启停）。

### F21 · CLI 专用适配范围与输入输出/错误/停止回执

- **优先级 / 状态**：P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P15 接口资格；P05/P10 专业任务；P22 停止（P15 · 扩展与插件 / 资源与扩展中的 CLI 适配）。落点宿主组件：`frontend/src/spaces/CanonicalResourcesSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P15 接口目录「CLI 适配器」；任务停止（拟）；对象上下文：外部程序和产物引用。
- **扩展槽 / 承载**：`settings.cliAdapter`（扩展槽（规划；未接入）；kind=CLI Adapter（拟））。
- 当前技术宿主 `settings.resourceInspector` 接受 resource-entry，仅描述对象边界。
- **数据对象**：固定程序/版本/参数 schema/工作区、输入输出、退出码、取消、产物 hash。
- 以扩展 ID、版本、来源摘要及宿主兼容范围定位。输入为程序版本、参数约束、工作区与输入，输出为退出状态、产物摘要和回执。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=CLI Adapter（拟）; allowedSlots=[settings.cliAdapter]; objectTypes=[固定程序/版本/参数 schema/工作区、输入输出、退出码、取消、产物 hash]; refs=[F21]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P15 接口目录「CLI 适配器」；任务停止（拟）。
- **版本兼容**：程序/版本/参数 schema 锁定；不任意 shell；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：限定输入输出与工作区；子进程身份；资源配额；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P15 接口目录「CLI 适配器」；任务停止（拟） 默认不渲染。
- **失败降级**：错版本/退出非零/超时：保留日志与失败；不显示成功；无静默成功、无假数据占位。
- **卸载**：移除 CLI 注册与临时工作区；保留产物/回执；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：参数/输出 schema 版本化；旧记录保留；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[CLI_NOT_ALLOWED, VERSION_MISMATCH, EXIT_NONZERO, ARTIFACT_TAMPERED]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Git / Livebook CLI / Quarto CLI / 专业软件CLI。
- **建议验收（未执行）**：输入包限定、子进程身份/退出码/取消/日志与成果hash，隔离工作区。
- **交叉入口（登记）**：P19扩展与插件→P15资源与扩展（原源只读配置计划；不启停）。

### F22 · SDK 专用适配、版本与宿主匹配资格

- **优先级 / 状态**：P1–P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P15 接口资格/详情；P13/P22 调用（P15 · 扩展与插件 / 资源与扩展中的 SDK 适配）。落点宿主组件：`frontend/src/spaces/CanonicalResourcesSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P15 接口目录「SDK 适配器」；详情（拟）；对象上下文：依赖、隔离进程和输出。
- **扩展槽 / 承载**：`settings.sdkAdapter`（扩展槽（规划；未接入）；kind=SDK Adapter（拟））。
- 当前技术宿主 `settings.resourceInspector` 接受 resource-entry，仅描述对象边界。
- **数据对象**：SDK/宿主 API/ABI、依赖、版本匹配、隔离 worker、输出 hash。
- 以扩展 ID、版本、来源摘要及宿主兼容范围定位。输入为版本、依赖、输入类型与允许能力，输出为兼容结果、产物与摘要。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=SDK Adapter（拟）; allowedSlots=[settings.sdkAdapter]; objectTypes=[SDK/宿主 API/ABI、依赖、版本匹配、隔离 worker、输出 hash]; refs=[F22]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P15 接口目录「SDK 适配器」；详情（拟）。
- **版本兼容**：SDK 与宿主 API/ABI 精确匹配；编译期 adapter/隔离 worker；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：不自动下载执行代码；依赖/许可审查；调用授权；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P15 接口目录「SDK 适配器」；详情（拟） 默认不渲染。
- **失败降级**：缺依赖/宿主不匹配：拒绝加载并解释；不降级为任意代码；无静默成功、无假数据占位。
- **卸载**：卸载 SDK 适配器；保留历史回执；不影响其他业务；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：SDK/宿主升级需独立数据副本演练与回退；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[SDK_ABI_MISMATCH, DEPENDENCY_MISSING, HOST_UNSUPPORTED]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：OpenViking明列Apache SDK / LlamaIndex / eLabFTW SDK。
- **建议验收（未执行）**：具体SDK与宿主版本、许可证/依赖、输入输出版本和负向测试；不用任意安装即标绿。
- **交叉入口（登记）**：P19扩展与插件→P15资源与扩展（原源只读配置计划；不启停）。

### F23 · MCP 实际对象边界、用户授权、外发和失败回执

- **优先级 / 状态**：P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P15 接口资格；P13 工具；P22 回执（P15 · 扩展与插件 / 资源与扩展中的 MCP 适配）。落点宿主组件：`frontend/src/spaces/CanonicalResourcesSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P15「MCP 工具」；调用授权面板（拟）；对象上下文：工具、参数、对象及授权。
- **扩展槽 / 承载**：`settings.mcpAdapter`（扩展槽（规划；未接入）；kind=MCP Adapter（拟））。
- 当前技术宿主 `settings.resourceInspector` 接受 resource-entry，仅描述对象边界。
- **数据对象**：server/tool/schema/object/授权/目的地、token scope、注入/参数漂移/超时。
- 以扩展 ID、版本、来源摘要及宿主兼容范围定位。输入为服务、工具描述、参数与范围，输出为受限返回值和调用记录。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=MCP Adapter（拟）; allowedSlots=[settings.mcpAdapter]; objectTypes=[server/tool/schema/object/授权/目的地、token scope、注入/参数漂移/超时]; refs=[F23]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P15「MCP 工具」；调用授权面板（拟）。
- **版本兼容**：MCP 规范版本与 server/tool schema 固定；工具描述不赋权；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：每工具独立对象/目的地/写入/外发审批；Core Grant 不可绕；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P15「MCP 工具」；调用授权面板（拟） 默认不渲染。
- **失败降级**：注入/参数漂移/撤权/超时：拒绝新调用；旧史保留；无静默成功、无假数据占位。
- **卸载**：撤销 MCP server 授权；保留历史回执；不删旧史；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：工具 schema 版本化；参数变更需重审；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[TOOL_DESCRIPTION_NOT_AUTHORITY, SCHEMA_DRIFT, GRANT_REVOKED, INJECTION_SUSPECTED]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：MCP官方 / Scite MCP / OpenAlex公开接口。
- **建议验收（未执行）**：每工具独立对象、目的地、写入/外发审批、token scope、失败和撤回，不能绕Core Grant。
- **交叉入口（登记）**：P19扩展与插件→P15资源与扩展（原源只读配置计划；不启停）。

### F24 · 复杂自动编排走独立外部执行/协作路径

- **优先级 / 状态**：P3；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：协作 · 共享交接 / 协作任务与结果引用（handoff.fixedReference），P22 关联回执，P05 关联成果（GLOBAL-COLLAB · 共享交接 / 协作任务与结果引用）。落点宿主组件：`frontend/src/components/ProjectHandoffReader.tsx` → `frontend/src/components/ProjectHandoffReader.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：协作交接中的固定引用只读预览，外部编排未接时不显示执行控件；对象上下文：外部委托计划及成果引用。
- **扩展槽 / 承载**：`exchange.orchestrationHandoff`（扩展槽（规划；未接入）；kind=Adapter/Handoff（拟））。
- 当前技术宿主 `handoff.fixedReference` 接受 handoff-reference，仅描述对象边界。
- **数据对象**：授权固定知识引用、外部执行计划、成果回收、证据包、验收。
- 以原库、对象 ID、固定版本、交接清单摘要定位。输入为用户选定的固定引用与委托范围，输出为外部结果与证据引用。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Adapter/Handoff（拟）; allowedSlots=[exchange.orchestrationHandoff]; objectTypes=[授权固定知识引用、外部执行计划、成果回收、证据包、验收]; refs=[F24]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：协作交接中的固定引用只读预览，外部编排未接时不显示执行控件。
- **版本兼容**：外部编排版本/流程定义固定；引用版本/哈希固定；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：复杂编排只走外部；不外发未授权知识；成果回流需验收；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：协作交接中的固定引用只读预览，外部编排未接时不显示执行控件 默认不渲染。
- **失败降级**：外部不可用/权限拒绝：保留交接记录与原件；不建第二 Agent 平台；无静默成功、无假数据占位。
- **卸载**：撤销外部连接；保留已回收成果与交接回执；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：交接包版本化；未回收任务不回写主库；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[EXTERNAL_HANDOFF_UNAUTHORIZED, REFERENCE_VERSION_MISMATCH, RESULT_NOT_ACCEPTED]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Dify / Galaxy / AIWORK独立外部执行。
- **建议验收（未执行）**：复杂编排只有受控连接；授权固定知识引用、成果回收和独立验收，不耦合主库。
- **交叉入口（登记）**：P16仅本机交换/资格说明；P19隐私与权限；不冒跨端同步/共同审阅/发送。

### F25 · 外部工具的双向/增量/三方语义等价、跨平台公式、时间单位、完整媒体交换包

- **优先级 / 状态**：P1；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P16 交换互通 · 平台×方向×版本×样本；P20 历史（P16 · 导入导出与互通 / 互通资格中的方向与差异）。落点宿主组件：`frontend/src/spaces/CanonicalExchangeSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P16 互通面板「损失预检/冲突」；未接时不显示；对象上下文：平台方向、基线及双方变更。
- **扩展槽 / 承载**：`exchange.lossReport`（扩展槽（规划；未接入）；kind=Adapter/Contract（拟））。
- 当前技术宿主 `exchange.directionInspector` 接受 exchange-source、document，仅描述对象边界。
- **数据对象**：稳定 ID、单位、公式/时间、媒体附件 hash、未知字段、损失报告、三方冲突。
- 以平台和适配版本、样本摘要、原对象 ID 与固定版本定位。输入为交换样本、方向和共同基线，输出为损失分类、冲突、回读和恢复依据。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Adapter/Contract（拟）; allowedSlots=[exchange.lossReport]; objectTypes=[稳定 ID、单位、公式/时间、媒体附件 hash、未知字段、损失报告、三方冲突]; refs=[F25]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P16 互通面板「损失预检/冲突」；未接时不显示。
- **版本兼容**：平台/格式版本逐项固定；往返/增量/双端读回；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：原件/媒体权限、来源 license；不伪造全兼容；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P16 互通面板「损失预检/冲突」；未接时不显示 默认不渲染。
- **失败降级**：未知字段/媒体缺失：显式损失报告；保留原件；不静默丢弃；无静默成功、无假数据占位。
- **卸载**：移除导出适配器；保留报告与原件；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：格式迁移版本化；旧版保留；冲突不覆盖；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[LOSSY_ROUNDTRIP, UNKNOWN_FIELD_DROPPED, MEDIA_HASH_MISMATCH, THREE_WAY_CONFLICT]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：Obsidian / SiYuan / Logseq / Zotero / JSON Canvas。
- **建议验收（未执行）**：双向与增量三方语义：公式时间、完整媒体、ID/附件/未知字段损失；双端读回。
- **交叉入口（登记）**：设置→资料处理与连接→P16；P20固定版本与历史。

### F26 · 远端服务连通、许可来源下载、校验、安装、维护与升级

- **优先级 / 状态**：P1–P2；`PLANNED_NOT_INTEGRATED`（未接入、未安装、未启用、未授权、不可执行）。
- **落点/容器**：P15 安装资格；P19 维护/回滚（P15 · 扩展与插件 / 资源与扩展中的安装资格）。落点宿主组件：`frontend/src/spaces/CanonicalResourcesSpace.tsx` → `frontend/src/spaces/SpaceView.tsx`；本项尚未接入该容器。
- **工具栏/入口（拟）**：P15 安装管理「来源/下载/校验/升级」；未接时不显示可执行控件；对象上下文：扩展包、依赖和安装记录。
- **扩展槽 / 承载**：`settings.installLifecycle`（扩展槽（规划；未接入）；kind=Registry/Installer（拟））。
- 当前技术宿主 `settings.resourceInspector` 接受 resource-entry，仅描述对象边界。
- **数据对象**：SPDX/CycloneDX、版本/签名/hash、依赖隔离、迁移/回滚、卸载。
- 以扩展 ID、版本、来源摘要及宿主兼容范围定位。输入为包来源、摘要、许可与依赖清单，输出为兼容结论、安装或回滚回执。
- **注册**：Core 校验 typed manifest：extensionId（复用既有 F 编号，不新增 ID）、kind、semver、publisher、source{repo,commit,digest}、SPDX/许可、apiRange、host{os,arch}、depends、refs、allowedSlots、objectTypes、actionSchemas、permissions、networkDestinations、resourceLimits、audit/testEvidence、fallbackRenderer、migrationRollback。重复/未登记/签名或许可不明/版本或宿主不匹配/未知 schema/冲突槽拒绝。 本项：kind=Registry/Installer（拟）; allowedSlots=[settings.installLifecycle]; objectTypes=[SPDX/CycloneDX、版本/签名/hash、依赖隔离、迁移/回滚、卸载]; refs=[F26]; 许可/来源须逐项核验。
- **入口合同**：仅当扩展已注册 + 已启用 + 已获对应的 Core grant + 对象/版本/槽匹配时，才在既有页面的对象级插槽渲染；未接时不渲染可执行按钮或空占位，仅在 P17 能力目录 / P15 资源扩展显示登记名称、未接状态与原因。不新增一级导航、不复制第二套桌面壳、不嵌入完整外部 UI 或网页冒充产品界面。 本项入口：P15 安装管理「来源/下载/校验/升级」；未接时不显示可执行控件。
- **版本兼容**：许可/来源/版本/hash 固定；依赖锁定；宿主/apiRange 不匹配即拒绝，不得静默升级或替换来源；旧回执保留。
- **权限**：安装/启用/授权/运行分离；外部下载需授权；未获 Core grant 不执行；授权范围含对象/用途/目的地/期限。
- **启停**：默认关闭；由 P15 维护启停。禁用后拒绝新任务/新调用；已在运行的任务按既有取消/停止合同处理并保留回执；启用不等于授权，不等于已安装，不等于真实执行。 本项：P15 安装管理「来源/下载/校验/升级」；未接时不显示可执行控件 默认不渲染。
- **失败降级**：坏散列/无网/权限变更：失败保旧，不覆盖；回滚；无静默成功、无假数据占位。
- **卸载**：卸载停新任务；保留历史；按规则回收派生缓存；卸载/禁用后拒绝新任务，历史回执只读，不删除 Core 业务数据。
- **数据迁移**：升级前备份/预检；失败回滚；旧数据保留；版本化、先备份/预检、未知字段保留、失败回滚。
- **Core 拒错协议**：拒绝类为拟合同错误类，接入时必须映射到既有 Core 结构化错误合同；未接前不声明已实现具体 HTTP 码。拒绝时不写 SQLite/CAS、不产生成功回执，前端显示原因、对象/版本与重试条件，不把拒绝渲染为成功。 本项重点拒绝类：[LICENSE_UNVERIFIED, DOWNLOAD_HASH_MISMATCH, SIGNATURE_INVALID, ROLLBACK_REQUIRED]；实际错误码以接入时既有 Core 合同为准。
- **对照候选（不等已接）**：成熟插件管理与发行、SLSA来源检查。
- **建议验收（未执行）**：版本/源/许可/SHA、安装/恢复演练/失败回滚、撤下不删历史，真实服务资格单验。
- **交叉入口（登记）**：P19扩展与插件→P15资源与扩展（原源只读配置计划；不启停）。

## 4. 机器可读数据与校验

- 机器可读合同：[AAOS-FUTURE-EXTENSION-SLOTS.json](AAOS-FUTURE-EXTENSION-SLOTS.json)（含 26 项完整字段与 `contract_template`）。
- 修订/生成：`python -B scripts/maintenance/generate_capability_interface_docs.py --check`；全部 26 项由 placement 与 2026-12-25 研究档案派生。
- 未实现项全部保留未验状态；任何接入动作必须先更新 Supersession/授权与唯一执行记录，而不是只改本文件。
