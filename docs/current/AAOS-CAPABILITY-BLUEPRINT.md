# AAOS 能力蓝图

页面位置和交互按 [唯一 UI 设计入口](AAOS-UI-AUTHORITY.json)（SUP-044）核对。五个业务入口之外保留协作与设置，能力索引按区域和任务环节展开。

文档身份按[权威路由登记](AAOS-AUTHORITY-ROUTES.json)核对。

从[当前入口](../../PROJECT_CURRENT.md)进入。这里按使用目的整理已有能力和后续方向，替代早期蓝图的分类。范围由[唯一闭环 V3](../truth/CLOSED_LOOP_DEFINITION.md)和[当前决定](../../AUTHORITY.md#0-当前定位定义与最近决定)界定。每次验收的候选、环境、失败和未验项只写入[执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)。

## 本期工作区

按[SUP-041](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-four-libraries-20261219)的业务入口：**工作台｜资料库｜学习库｜研究库｜AI 库**。资料、版本和位置共享；同一固定资料可分别进入人的学习、专题研究或 AI 学习，不要求串行走完四库。普通保存和学习可以离线完成，AI 读取及向外发送需分别授权。原始会话留在来源系统。

依据 [SUP-045 双线实施与合流](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-two-lane-delivery-20261225)，先接通、修复和验证现有核心操作，再分阶段增强已有及符合条件的未来能力；未取得运行资格的F01–26仍为规划。以下 15 个领域用于定位原需求，不增加工作区或重复任务队列。186 个细项、22 项历史职责、格式与互通原表保留原编号。按具体操作、方向和消费者给证据，未验的必备项仍保留。

## 统一能力模型

| 域 | AAOS 共用职责 | 本期实测与范围边界 |
| --- | --- | --- |
| 01 收集与接入 | 文件/目录/网页/交换包、原件、来源、批次 | 以现有入口测接入、错误与读回，同原件不复制 |
| 02 阅读与内容加工 | 阅读、草稿、结构提取、OCR、转写、锚点 | 常用现有格式按操作资格；专用引擎可选；不把保全算可编辑 |
| 03 组织与查找 | 笔记、标签、关系、双链、块引用、本地索引 | 基础检索/关系共享；语义重排按已有扩展单独验收 |
| 04 研究与核验 | 三类公开通道、去同源、原文、反证与修订 | 百科/社区/科研单列；识别准确与事实判断分开 |
| 05 人的学习 | 目标、阅读辅导、课堂、练习与复述、外部实践记录、反馈/复习 | DeepTutor 与 OpenMAIC 均必接且融合进同一流程；只验当前已有路径，不补新课型 |
| 06 AI 学习与知识复用 | 提炼候选、审查适用条件、评测、用途授权、实际使用、人工纠正采用、改版、独立复测与撤回 | 任意领域均可提炼；原会话外置；与人共享来源，不共享掌握结论 |
| 07 模型与权限 | 共用模型入口、身份、费用、出境与失败状态 | 本地真实推理、专业云接口按原约定验；不自动调用付费服务或上传资料 |
| 08 本地记录与恢复 | 唯一写者、版本/草稿、导出、备份、升级回退 | 文件与引用在冷启和恢复后能回读；不另设权威库 |
| 09 桌面与工作台 | 任务续做、全局状态、窗口、键盘、无障碍 | 正式宿主和实际安装候选分别取证 |
| 10 迁移与互通 | 开放格式、软件版本和方向、损失、回退 | 已接入的专用适配器单列；导入、回送和同步分别验 |
| 11 扩展与执行边界 | 能力发现、依赖/权限、停用/替换 | 仅使用现有扩展合同；优先开放格式和官方接口。复杂跨工具编排留在项目范围之外 |
| 12 视觉表达 | 原件对照、图解、共用关系、按需画布 | 已有轻量视图可验；复杂动画与渲染暂不实施 |
| 13 科研与实验 | 文献、项目、方法、结果记录与外部回流 | 内部记录可独立用；专业科研计算在外部；高级仿真暂不实施 |
| 14 空间记忆与沉浸 | 文本/2D 表征到远期 3D/XR | 具名保留，可复用现有显示；不开发新空间能力 |
| 15 移动、同步与协作 | 移动、设备同步、冲突、密钥恢复 | 具名未来，不把本地备份等同同步 |

## 同一份资料怎样用于学习

在固定资料版本上提出问题、阅读讲解、练习作答，再保存反馈、安排复习并冷启读回。DeepTutor 的材料讲解、诊断和练习与 OpenMAIC 的课件、场景和互动都属于人的学习。课程导入、实际生成、作答、计分与真人掌握分别记录。旧课和旧答保留原版关联。

AI 复用沿同一来源另行记录提炼、审查、用途授权、真实消费、反馈修订和独立复测。保留拒绝、撤回及旧版本，模型可访问、模型实际使用知识、真人评价三者分开。

## 增强与扩展池

沿用上表的领域编号。[工作表来源对照](../history/aaos-capability-blueprint-20261213/README.md#aigc-来源对照)保留每条取舍。依据 SUP-045 先处理现有可复现缺口和共用契约，再按价值/许可/实际依赖逐项阶段增强；同候选实际测试与真实资格分层登记，不自动启用未验项目。

| 候选与归属 | 上游与许可 | 复用边界及当前状态 | 验收条件 |
| --- | --- | --- | --- |
| 01、04、10 · TALOS 资料分诊交互参考／Obsidian 互通候选 | [TalosBrain](https://github.com/Hanhan758/talosbrain/blob/2e6ec711da47f6b9c7059d4d983bfbf978727bdf/README.md#L8) 的 MIT 范围限于脚本、模板与引擎。预编译插件另列。[TALOS for Obsidian](https://github.com/WAINAO-Haaper/talos-plugin/blob/f318f184713e47e1a0733ba20ecd7a4530ac3d52/LICENSE) 为个人非商业许可。 | 只参考分诊方式，不内置插件，不搬用界面、聊天、语音或源码。现有操作见下文。互通留待只读导入与回链验证。 | 用同名笔记、歧义链接、缺失目标核对处置。导入前后核对原文件哈希，回链命中[原笔记及标题或块](https://obsidian.md/help/links)。定位失败须说明，不能跳到同名项。 |
| 05 · 学习与表达／互动教材 | 第 7、9 行的自制教材和离线网页未附原件、上游地址或许可。[OpenMAIC v1.3.0](https://github.com/THU-MAIC/OpenMAIC/blob/v1.3.0/LICENSE) 主许可为 MIT，教材与素材需另核。 | 同列为一个外部课件候选，待取得可用样本及授权。优先用已有「导入或打开外部课程」，不执行任意网页脚本，不另建教学平台。 | 对同一固定材料版本，分别取证导入、离线播放、作答、反馈及冷启读回。新课另验真实模型生成大纲、场景和打开结果。 |
| 05 · 新课增强提示词 | AAOS 现有本机课件表单和 Core 工作进度，无新增上游依赖。 | 本期在「学习与表达」单一路径验证。仅根据输入原文用本地规则起草，资料身份在可编辑文本之外核对。保存草稿、应用候选、确认生成分别操作。模型增强留在后续，须走现有提供方、材料授权与失败保留规则。 | 缺项待确认。对照、取消、撤销、旧版本、离线、重启及一次确认仅发送一次逐项取证。起草、生成、保存和学习反馈各自验收。 |
| 02、08、11 · 创造模式 V1／实验区 | AAOS 既有草稿与版本机制。 | 后续扩展。试跑提示词、课件模板、学习流程和插件配置，只出候选，不改默认配置。原版本可读、可比、可回退，由人选择采用。 | 逐版对比差异，拒绝后原稿不变。采用后冷启读回，再回退并核对两版历史。 |
| 08、11 · 创造模式 V2／代码实验 | 本地 Git 临时 worktree 与项目既有测试。 | 后续扩展。仅在隔离副本试改，展示补丁，人工决定是否采用。不改正在运行的正式安装、权限、门禁、用户数据或发布状态，不建 Agent 平台。 | 记录基线，跑相关既有测试并展示结果。验证补丁可回退，拒绝或失败后原工作树不变。 |
| 02、07 · 提示词优化参考 | [PromptWizard](https://github.com/microsoft/PromptWizard/blob/a1d43f876ef4468b0549a3ceff8bd691b80cd667/LICENSE)、[DSPy](https://github.com/stanfordnlp/dspy/blob/f1b0fb5ce239916654423297555ea364bb83818e/LICENSE) 与独立项目 [GEPA](https://github.com/gepa-ai/gepa/blob/a1c0d0339aaac1b547448c3b7f0aa7eab63ecc47/LICENSE) 分别为 MIT。 | PromptWizard 留给有示例的优化。DSPy 和 GEPA 留给有评分样本后的批量比较。日常按钮不运行多轮优化。未接入，不自动调用模型或外发运行记录。 | 用同一模型和留出样例复测，记录改动、失败与调用成本。 |
| 07、11 · 提示词回归参考 | [Promptfoo](https://github.com/promptfoo/promptfoo/blob/6260a04d67f56f3f509023d2f088f87428e965d5/LICENSE) 为 MIT。 | 只参考普通提示词回归的用例、断言和结果对照。未接入工具或托管服务。 | 固定输入，对比正反例。若引入工具，须实测网络边界，关闭遥测不能证明离线。 |
| 08 · 提示词版本参考 | [Langfuse 文档](https://github.com/langfuse/langfuse-docs/blob/4ca89d7c44e5cc9f256c760fede70f51f7a0bbaf/LICENSE) 为 MIT，[平台许可](https://github.com/langfuse/langfuse/blob/0b54cdd89b16953849bc375f0471cac05edd36b1/LICENSE) 另列商业范围。 | 只参考[草稿与生效版分离](https://langfuse.com/docs/prompt-management/features/prompt-version-control)，不部署平台或引入商业依赖。 | 保存候选后仍读原生效版，人工采用才切换。目标版本失效须说明，不静默改读最新版。 |

资料分诊按现有对象判断。待分诊对应导入链接有歧义或缺目标，保留未关联项供人选择。来源待检查对应当前版本的核验记录，区分未读取、待核验和人工结论。待确认对应知识候选的接受或拒绝。作业排队、结果未知和内容审核各自显示，不据此推算全库数量。

### 已有适配与待选方案

按已有能力和操作方向查找。下表补充[吸收登记](../truth/CAPABILITY_ABSORPTION_REGISTRY.yaml)和[供应链记录](../truth/SUPPLY_CHAIN_LEDGER.json)中的别名与适用范围。候选未获得引入许可。采用前要核实所需版本、模块许可、依赖及离线退路，保留现有读取方式。

候选比较、合法复用/迁移、必要复刻以及剩余缺口自研的选择统一沿[成熟开源方案优先](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-reuse-first-20261225)执行。

| 领域 | 本期已有路径与限制 | 可选扩展与后续升级 |
| --- | --- | --- |
| 01、02 文档 | [Office worker](../../services/python-workers/document/worker_office.py) 对旧 PPT 使用 Apache Tika 和 JVM 提取文字。XLSX 走 openpyxl，ODS 走[轻格式解析](../../services/python-workers/document/worker_light_formats.py)。缺引擎时保留原件，注明缺失。 | MarkItDown 有[旧转换入口](../../app/ingestion/multi_format.py)，正式读取仍看实际路由。Foliate-js 用于 EPUB 阅读对照，GROBID 用于学术结构候选。只有缺口复现后才对照 Calamine 的表格坐标或其他解析器。 |
| 02、04 识别与研究 | PDF.js 阅读、Tesseract OCR、音视频 ASR 按[现有依赖声明](../../config/environment/capability-requirements.yaml)和实际定位验收。缺字、页码、时间与原文命中分别记录。Wikidata 仅作实体线索。 | 扫描表格按行列、合并和页框比较 Docling、PaddleOCR。MinerU、Marker、OCRmyPDF 保留对照。Kiwix 用于离线检索，Webrecorder / ReplayWeb.page 用于可回查的网页快照，SearXNG 仅作检索参考。未核的网页内容与转载不能当作独立依据。 |
| 03、06 检索与复用 | SQLite 全文检索保底。已有 [WeKnora FAQ](../../scripts/ingest/weknora_exchange.py) 和 [RAGFlow 静态交换](../../scripts/ingest/ragflow_exchange.py)只按样本方向验证。 | PageIndex、LightRAG 归入可重建索引候选。先对照固定材料的召回、引用、延迟和离线退路。RAGFlow 不接管运行时。 |
| 05、10 学习与互通 | [Logseq 文件](../../scripts/ingest/logseq_exchange.py)与[数据库快照](../../scripts/ingest/logseq_db_exchange.py)分开。[Anki](../../scripts/ingest/anki_exchange.py)按笔记字段交换，FSRS 负责排程。[H5P](../../scripts/ingest/h5p_external_activity.py)限已有活动的外部观察和续做。 | xAPI 成绩需另核来源、活动和作答身份。TTS 朗读与 ASR 转写分测。高阶课件、OpenMAIC 仿真、独立导出与审阅保留在现有课程边界，每种产物单验版本、离线可读性、反馈与回退。 |
| 15 协作 | 个人离线资料与人工文字记录可独立使用。 | 社会协作、跨设备同步和共享审阅留待授权、撤回和冲突恢复条件明确后再评估。 |

### 上游与现有入口

[吸收登记](../truth/CAPABILITY_ABSORPTION_REGISTRY.yaml)按下表编号保存版本、许可、落点、失败处理和回退条件。[互通矩阵](AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json)保留格式层级。[执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md)按 `18-` 任务键查本次证据。表中“本期必验”指已有的 AAOS 操作，参考产品不进入交付依赖。除注明的本地已接部分，其余均为公开源码或文档对读，未安装对跑。

| 原需求与登记编号 | 归属与复用方式 | 前端取舍 | 后端、验收与维护边界 |
| --- | --- | --- | --- |
| 固定原件和写入权 · CAP-CORE-KNOWLEDGE | 本期必验 · 项目自持 | 首页继续和引文共用已保存的位置，显示失效原因。 | Rust Core 核身份、修订、摘要、锚点和实际定位结果。原件、文稿、研究历史各用各的版号，恢复时核 CAS 和历史。 |
| 引用回查 · CAP-WEKNORA | 本期必验 · 仅参考 | [角标和来源列表](https://github.com/Tencent/WeKnora/blob/v0.9.1/website-docs/03-features/18-chat-experience.md)对照 `StructureCitations` 和 `PinnedReferencePanel`，长过程可收折。 | [SourceBlock](https://github.com/Tencent/WeKnora/blob/v0.9.1/docreader/proto/docreader.proto) 与 [source_locators](https://github.com/Tencent/WeKnora/blob/v0.9.1/website-docs/04-api/01-api-overview.md) 只用于核坐标。码点、UTF-16 和时间单位需分开，缺列号不能声称已定位到单元格。Vue、Go、Python gRPC、解析器和[第三方例外](https://github.com/Tencent/WeKnora/blob/v0.9.1/THIRD_PARTY_NOTICES.md)不随自有 MIT 代码引入。 |
| 证据和草稿 · CAP-ATELIER、CAP-NODUS | 本期必验 · 仅参考 | 按[手册第 19 页](https://atelierworkspace.com/resources/atelier-researcher-manual.pdf#page=19)对照引用进入草稿和原文并读。研究正文保留疑点、分歧与核对状态。 | [Nodus 资料库](https://github.com/jorgepb96/nodus-research/blob/2f0400321d9187f326421f73cc4b3b6730f6b515/docs/global-library.md)用于核原件与派生物边界。只读刷新失败保留旧版。CSL 排版属可选扩展，关系图属后续升级。 |
| 文献和批注 · CAP-ZOTERO | 本期必验 · 格式或接口适配 | 导入后查看文献、所属附件和批注，未匹配附件单列。 | [v3](https://www.zotero.org/support/dev/web_api/v3/basics) 的库、条目键和版本与 AAOS 身份分开。合成库验重导和冷启，[Local API](https://www.zotero.org/support/dev/web_api/v3/local_api) 客户端另验。退避或超限停止请求。 |
| 资料内辅导 · CAP-DEEPTUTOR | 本期必验 · 源码复用 | `CanonicalLearningSpace` 的题目、原答、反馈和复习保持同一资料上下文。 | [模块清单](https://github.com/HKUDS/DeepTutor/blob/main/docs-for-dev/MODULES.md)仅供定位。1.7.1 已接限定出题、规范化和反馈算法。保留 Apache、NOTICE、MIT 通知及 pydantic、typing-extensions 等依赖声明。模型、素材另核。升级需重测旧题冷读，错答不可覆盖。 |
| 课件与场景 · CAP-OPENMAIC | 本期必验 · 格式或接口适配、限定源码复用 | 在学习区读固定课、编辑、答题。新课按大纲、场景和答题分别取证。 | 1.3.0 已有 DSL 0.12.0、generation 0.3.28 等分包。现接限定动作、生成模块、编辑和几何代码，未整迁[公开路由](https://github.com/THU-MAIC/OpenMAIC/blob/main/app/api/generate-classroom/route.ts)。保留 npm、PPTX 通知和 MIT、BSD、ISC 等分别声明。新版播放器属后续升级，先核导入器、PDF.js、JSZip 具体版本和旧课兼容性。失败仍可读旧课。 |
| 逐份选料与练习 · CAP-OPEN-NOTEBOOK、CAP-GOOGLE-STUDY | 本期必验 · 仅参考 | 对照[材料范围](https://github.com/lfnovo/open-notebook/blob/v1.16.0/docs/3-USER-GUIDE/chat-effectively.md)和错题重练。 | 转换、保存、授权、消费逐笔核，未选内容不外发。媒体与闪卡 CSV 属可选扩展。 |
| 笔记和附件 · CAP-OBSIDIAN、CAP-SIYUAN | 本期必验 · 格式或接口适配 | 阅读页核块链、附件和文件锚，差异保留。 | 区分 Vault、[JSON Canvas](https://jsoncanvas.org/spec/1.0/) 和 [.sy](https://github.com/siyuan-note/siyuan/blob/v3.9.0/docs/SY-FORMAT.md) 的节点身份。思源现限 Spec 2、3。新格式先用隔离样本跨版读回，未知属性不改写。 |
| 卡片导出 · CAP-HEPTABASE | 可选扩展 · 格式或接口适配 | 现有固定版本 Markdown 卡片和公开投影逐版比对。 | [备份格式](https://support.heptabase.com/en/articles/10364279-business-sustainability-and-data-portability)未绑定导出版本。白板保真须另验布局、关系和元数据，保留源备份。 |
| 历史和证据 · CAP-DEVONTHINK、CAP-ELABFTW | 本期必验 · 仅参考 | 区分只读预览、显式恢复和新版本，摘要详情按需展开。 | 对照[归档核验](https://doc.elabftw.net/docs/6.0/usage/traceability-and-auditability/)。对象链接不能替代版本，核导出文件和原件摘要。外部授时、签名、ELN 互通属可选扩展。 |
| 上下文与外框 · CAP-OPENHUMAN、CAP-AIONUI | 本期必验 · 仅参考 | 来源按需展开，统一侧栏、预览取消还焦、任务结果直达诊断。 | 消费以 Core 授权和实际记录为准。忽略切换对象后的迟到响应。只对照行为，不迁会话、服务、Electron、终端或系统权限。 |

仅在具体缺口有复现和明确收益时复核新版本。先核单件来源、变更通知和传递依赖，再对照固定样本、离线与失败路径。不能保留旧版读取或授权边界时继续使用已锁版本。上游供给变化不自动替换依赖。

## 范围与回查

- 内置流程保留原件、版本、普通保存、检索与恢复。现有可选适配器单列依赖、许可、数据方向、损失和停用后的读回。
- 专业制作由外部软件承担。空间沉浸、复杂渲染、移动同步和通用编排保留原分期及边界。外部工程不构成 AAOS 的构建或运行前置。
- [原编号交叉索引](AAOS-CAPABILITY-REORGANIZATION-20261213.md)保留每个细项的主归属。[来源及替换说明](../history/aaos-capability-blueprint-20261213/README.md)保留以往规划和原始快照。
