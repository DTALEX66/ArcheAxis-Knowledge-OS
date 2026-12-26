# AAOS 人机双向学习系统：全球教学、练习、记忆与实验能力战略审计

> **公开归档版**：仅移除项目账户/非公开来源访问标识及其措辞；原研究内容、版本与证据边界不改。原件SHA-256与本版差异见本归档公开清单。
**证据日期**：2026-12-25；正式源基线 `integration/aaos-current` 的 c367786f73b24e6843622601f8d027109e6ae30d。独立云端研究，不修改正式仓库，不部署竞品、不登录真实学生账户、不调用任何付费/真实学习模型。矩阵为官方文档/发布/许可/源与 AAOS 源码静态对照；本报告不是同环境实机性能或学习效果榜。日期有正式release、主干版本/观察日、未核三种，严格分开；商业免费条件不等同无限服务。各用户教材、原件、题库、语音、图片、云账户均仍需权利和授权。

## 一、判断：可以争取成为最强的“证据化双向学习层”，不是再造全能教学平台
市场已经有非常强的单环节软件。OpenMAIC、DeepTutor能生成课件/学习路线；NotebookLM更名后的 Gemini Notebook 适合资料束缚的音视频、引文讲解；中国学习机有非常成熟的多学科错因追溯和题库；Anki、FSRS、RemNote、SuperMemo在记忆和渐进阅读上有明显优势；Moodle/Canvas/Open edX在课程机构管理成熟；H5P、GeoGebra、PhET、Labster、交互图表/学术活页在体验和实验方面成熟。AAOS不应同时做七种编辑器、两个在线课堂服务器、各学科题库、两套学习数据存储和多个调度算法，那会制造高昂维护负担且无法证明学习收益。

真正可构成体系优势的是一条**可复现、可撤销、双主体有证据的闭环**：原件与版本固定 → 人的诊断、先修、学习、作答、复述、实战 → 延迟无辅助迁移 → 形成经人工核证的知识/方法/成果 → AI按用途授权采用 → 评测、纠错、复测、撤回/过期 → 回到原固定证据和新修订。人懂了没有，和AI用对了没有，是两套可验证指标；不能以生成成功、已打开来源、AI评分、用户看视频、打卡甚至技术测试通过等同学习成效。尤其关键：不要把AI对话自动收获为真知识；人的未经确认回答也不自动成为AI知识；V2不能改变旧V1原文/读位或把以前不准确的知识“悄悄修正”。用既有Rust Core唯一写入和稳定页面承担不可替代价值，其他专业功能可经资源包、标准格式、窄API和外部协作复用。

**真实性边界**：在已读官方材料中，没有同场同任务、跨人群、双向授权生命周期的全网完整对比；不能宣称世界第一。明确产品评价四条分轴：①生成/解释效率 ②人的可证独立掌握及迁移 ③知识来源/版本与权限可恢复 ④AI复用正确性/复测/撤回。分开呈指标与证据，某工具优于自己并不降低总体价值。

## 二、最新实际产品进展和接入取舍
完整竞品逐条版本、收费/许可、真能力、边界、AAOS缺口、优先级、实际验收及官方直接链接在同包 `01-竞品矩阵.csv`，覆盖**40组**，含7组中国市场以及4组通用AI新教学能力。按能力不仅按品牌比较：
- **教学生成/课堂**：OpenMAIC 1.7.1 2026-12-22 是针对provider解压后流响应上限的安全补丁；1.7.0 12-18 的四阶段PBL强调学习者可决定、审计划、写测代码、总结答题。AAOS正式基线仍含1.3.0和更窄的模块闭包，不能报告已拥有1.7.0全PBL；首先应升级窄版协议和安全限额、保旧材料版本，避免整套并入另一数据库。[OpenMAIC releases](https://github.com/THU-MAIC/OpenMAIC/releases)
- **智能辅导/路线**：DeepTutor 1.7.7 12-12官网更新涉及来源回读、笔记与后续任务，1.7.6强化Mastery Path；AAOS vendor 1.7.1，实际可控问答候选及题目接受动作，不是云端完整智能体。借它做候选而非知识权威，和Khanmigo/Claude/ChatGPT Study Mode的渐进提问合用。[DeepTutor](https://github.com/HKUDS/DeepTutor/blob/main/README.md) [Khanmigo价格](https://www.khanmigo.ai/pricing) [ChatGPT学习模式](https://help.openai.com/en/articles/11780217-using-study-mode-in-chatgpt)
- **源约束的个人学习**：Gemini Notebook免费基本100本/人、50源/本的现行上限，企业API要求许可和IAM；已有输出源变更并不自动更新。这是AAOS固定源版本、依赖图和过期红标的机会。Study Notebooks还有基线诊断短课与笔记同步、资料授权与沉浸音频beta，不要误说全部可通过同一个免费API。 [帮助与上限](https://support.google.com/gemininotebook/answer/16213268) [企业API](https://docs.cloud.google.com/gemini/enterprise/notebooklm-enterprise/docs/api-notebooks) [Study Notebooks](https://blog.google/innovation-and-ai/products/gemini-app/gemini-study-notebooks/)
- **记忆**：Anki stable 26.11 (12-09) 和12.12 beta必须区分；Rust fsrs-rs 7.0.0 (11-10)，py-fsrs主干项目声明6.3.4而非确认新发行，现AAOS已用6.3.2历史实际验证。不能重造FSRS或直接用新版写旧状态；先同一历史影子评估。[Anki releases](https://github.com/ankitects/anki/releases) [py-fsrs MIT](https://github.com/open-spaced-repetition/py-fsrs) [fsrs-rs release](https://github.com/open-spaced-repetition/fsrs-rs/releases)。RemNote考试队列和SuperMemo渐进阅读是真补益：一个阅读待加工片段和一个主动提取卡片是不同状态。
- **形成性评估**：Oppia的误区分支、ASSISTments独立/帮助后答与教师报告、Brilliant的先做问题后解释很值得吸收。AAOS需定义尝试/提示/反思/再测为事件，不能给AI代做结果满分。机构 LMS 不默认建设，它们以明确的题项、rubric、学习目标/先修、课程结构、成绩来源交换；Canvas免费教师账户限制API令其不能成为默认零成本连接器。
- **互动/仿真/科研**：H5P明确分内容库/包格式/xAPI，同时谨慎PHP库GPL和包中的JS。GeoGebra与PhET安装包、内容、服务有非商业/许可条件，即使部分代码开放也不能全量商用内嵌。Labster有限演示/采购，3D只是手段，最核心是预测→控制变量→复现→解释。CODAP联动表/图与SageModeler无代码模型是更适合知识用户的专业外部工具，但其公开托管/内容与源码许可不同。JupyterLab 4.7.0 (12-14)、Livebook 0.19.13 (12-16，含widget跨源安全修复)、JupyterLite稳定0.9.0与0.10 alpha必须区分，统一以开放的固定活页和运行证据接入，而不是在Tauri宿主执行任意第三方代码。[JupyterLab](https://github.com/jupyterlab/jupyterlab/releases) [Livebook](https://github.com/livebook-dev/livebook/releases) [JupyterLite](https://github.com/jupyterlite/jupyterlite/releases)
- **2D/3D/XR**：同一空间位置ID、固定知识、版本/路线和记忆事件在2D/文本及真实VR可回读。现有P21 2.5D和蓝图不是可运行XR；不要先做庞大可漫游宫殿。低资源2D上完成任务，然后WebXR或Godot仅择一，真实设备受权并比较是否提高延迟回忆/迁移。三维资产版权独立。
- **在线课堂**：BigBlueButton用于教学会议、白板、投票、分组和录制；Jitsi更轻客户会议。必须有明确录制同意、会议创建/角色权限、退出与损失状态，导出的课堂证据才进入AAOS；不因为开会或看完录播得到掌握。当前AAOS协作只读固定引用弹窗不是ライブ课堂。

### 中国市场必须保留的能力差异
公开讯飞学习机已有跨先修追错因、教材学段/地区考情、个性化路径；其 T/WEA 364—2026 官方文章给精准学专项要求线索，但报道/企业认证非独立效果。作业帮的拍查、手写口算、错题保存打印，小猿AI官网的错因分层和举一反三、试卷擦除还原、班级高频错题，以及学而思的课程体系/对标标准（AIIA/T 0300-2026）比纯聊天更接近实际学习。[讯飞真实功能](https://edu.iflytek.com/solution/family/learning-pad) [讯飞团标](https://edu.iflytek.com/about-us/news/company-news/2959) [作业帮](https://zyb.zuoyebang.com/) [小猿AI](https://www.xiaoyuankousuan.com/) [学而思](https://xpad.xueersi.com/)。
豆包爱学确实仍为K12学习产品，不与通用豆包混同，其企业级切题和拍题的公开API说明明确付费开通条件，切题有可用坐标、手写/印刷等结构字段，是潜在真实接口而不是“免费模型已接”。有道提供语音音素/流利重音、题目切分、语言作文评分的开发/API途径，也需权利、费用与数据政策核对。夸克现有官方学习资料/浏览器/扫描检索，不报告它已完整支持自适应学练。
[火山教育实际API](https://docs.volcengine.com/docs/networked-qa-agent/edu_question_cut) [火山服务开通条件](https://docs.volcengine.com/docs/networked-qa-agent/product-overview-1) [有道智云](https://ai.youdao.com/new/) [夸克学习资料](https://www.quark.cn/documents/help/quark-doc)。
**六个实际差距，优先不付费：**
1. 手机/扫描多题一页按 bbox 固定题目和手写尝试，识别不确定处人审；保照片/手写原件，不买数据或下载他人真题。
2. 能解释为何错误的先修图和递进错因：源知识、具体误解、习惯/步骤错误须经复练证据，不能给学习者固定人格标签。
3. 中国教材地域/标准/课程层级用可编辑的映射字段，不捆绑K12教材，成人行业技能也可选自建目标图。
4. 分层提示先做后讲，分数与助力独立；教师量规和新题的延迟复测，杜绝刷对题库伪掌握。
5. 语言语音/手写的多维准确性分开、源声/字迹可复核；模型分数仅可审的候选，题库/版权/隐私与模型许可独立。
6. 课堂教师合法查看授权聚合，个体学习数据默认本地不外发。成员/未成年人实际部署有单独的隐私、同意、年龄与保存期限审查，而不是隐藏标签或把用户数据用于训练。 
第三方硬件、题库版权和模型价不是AAOS的默认复用资源。不新做商业搜题题库、不复制教材、不采购硬件，不触发实际API。

## 三、科学证据：把“看起来会”和“真正学会”分离
- [Dunlosky 等，2013，学习技术综述](https://pubmed.ncbi.nlm.nih.gov/26173288/) 区分反复阅读/划线低效与练习测试、分布式练习的高价值，交错、解释等也需任务选择；不是所有学习都统一闪卡。
- [Karpicke & Roediger，2008](https://pubmed.ncbi.nlm.nih.gov/18276894/) 外语词汇重复提取实验说明，学习者预估与真实延迟记忆可能不一致；不以自我信心单独定掌握。
- [Butler，2010](https://pubmed.ncbi.nlm.nih.gov/20804289/) 四实验中一周后比较同题、同域新推理题和不同域问题；把未见新情景的能力迁移纳入过程，比生成题覆盖更重要。但不外推到任何复杂技能。
- [Kestin 等，2025 科学报告](https://www.nature.com/articles/s41598-025-97652-6) 有具体教学设计的大学AI导师随机试验表明短时学习有潜在优势；不能用来宣称任何通用机器人都会提高长期教育收益。[Bastani 等2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12232635/) 高中数学研究恰好警告通用AI辅助手段可能提高当下练习表现却削弱无辅助学习，教学约束能够降低风险。应分别收集帮助后表现和无助手在新题中的表现。
- [虚拟环境记忆宫殿 2012](https://pubmed.ncbi.nlm.nih.gov/23098905/) 初学者使用短时间学习的虚拟环境与传统方法在特定记忆任务相近；高度细节没有明显必要优势。[2022 VR method of loci可行性](https://pubmed.ncbi.nlm.nih.gov/36248722/) 提示设计可能改善记忆，但样本/任务有限；先做简单低成本2D，真实VR仅在独立盲测收益后升级。
- BKT/知识追踪（[pyBKT](https://github.com/CAHLR/pyBKT)，[pyKT](https://github.com/pykt-team/pykt-toolkit)）不等FSRS。FSRS回答的是“这个人多久后可能记得这个记忆单元”，掌握追踪才是“学习者掌握某个先修技能的概率程度及证据”。先规则+透明不确定态，后用有许可真实样本离线训练/校准，用时间顺序隔离训练验证，Brier/对数损失、校准图、按题型/角色样本差异；分数不替代专家判断、不收集非必需敏感数据。

## 四、AAOS 正式源对照，而非效果图、原型或测试名字
基线为 c367，不将其它原型、未来提交或外部官方功能混作AAOS现状。固定源文件可查下方链接及 `02-AAOS学习能力逐项交叉.csv`。真实实现分级：
- **源级实际实现 S**（本次只读已核，不等本次运行）：`frontend/src/api/learning.ts` 的学习API、`CanonicalLearningSpace.tsx` 的复习工作面、`CanonicalLearningJourneySpace.tsx` 的固定已采用知识与课程、`LearningKnowledge.tsx` 的真实直读；`crates/archeaxis-domain/src/provider_learning.rs` 的待处理/提交/取消状态、复习与provider观察分离；`crates/archeaxis-api/src/runtime/deeptutor_question_accept.rs` 的候选人工接受。首次导入别一概成为已核/已采用。
- **历史运行证据 H**：相同c367记录的 `pinned-recall-fsrs-recovery` 表明实际py-fsrs6.3.2，合成工程学习路径两次人类复习事件，五次正常Core退出恢复、旧知识拒错和幂等。不是当前UI或真实用户学习效果的新实验。本次源明确 `services/python-workers/learning/worker_schedule.py` 调已复用 `shared/learning_scheduler.py`，去掉重复自研；测试源 `learning_schedule_api.rs` 论证合法FSRS状态，缺状态fallback且明确placeholder，无效状态不可算到期；`learning_schedule_basis_guard.rs` 测旧basis拒且不创造第二事件。测试由仓库历史体现，本次未运行。
- **供应商边界 B**：OpenMAIC vendor 1.3.0及小范围runtime闭合，P07可读scene支持diagram/审核slider/结构化媒体且source不可信状态。DeepTutor vendor1.7.1，accept/cancel/claim/stale规则及固定来源，不等于全部provider可用。H5P实际package严格限定H5P.MultiChoice1.9、8MiB，capture有1.5MB限制，来源观察 not_scored；`h5pQuestionPackage.ts`、`h5pObservationImport.ts`、`h5pContinuation.ts`有真实边界；不是完整互动书/PBL/xAPI成绩。Anki导入/文本和APKG兼容、RemNote rem.json保原文件，通过有限格式读回；没有证明所有附件、插件、双向在线同步与复习历史。 
- **计划/设计 P**：CAP-0080空间记忆全族; 正式 `LER_VISUAL_SPATIAL_LEARNING_V1.md` 定义2D/2.5D/3D/XR路线和renderer-agnostic等合同，未执行；11教学demo是设计意图，不能拿原型SVG或截图当真实XR、在线课堂、可执行活页。原件阅读和研究中的真实小图不代表仿真引擎。
- **空白 G**：目的/证据未充分表达或无专门命名能力：通用标准交换QTI/CASE/LTI/xAPI/cmi5、学科误区/可解释先修/帮助等级→无辅迁移、版本绑定题库与独立rubric校准、渐进阅读/考试模式负荷、跨语言语音分项评估、中文拍题几何和人审置信、专业活页运行环境及安全隔离、多角色线上课堂数据权限，均只是后续建议；先检查可由既有能力表示，**不要自动扩充第536条**。
 
正式源直达：
- [学习API](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/api/learning.ts) / [学习旅程](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/spaces/CanonicalLearningJourneySpace.tsx) / [学习知识](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/spaces/LearningKnowledge.tsx)
- [实际FSRS worker](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/services/python-workers/learning/worker_schedule.py) / [历史真实执行](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#pinned-recall-fsrs-recovery) / [排程API测试源](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/crates/archeaxis-api/tests/learning_schedule_api.rs)
- [DeepTutor provider领域状态](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/crates/archeaxis-domain/src/provider_learning.rs) / [候选题人工接受](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/crates/archeaxis-api/src/runtime/deeptutor_question_accept.rs) / [OpenMAIC历史吸收](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/docs/current/AAOS-OPENMAIC-ABSORPTION-20261019.md)
- [H5P结构化题](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/presentation/h5pQuestionPackage.ts) / [H5P观察导入](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/presentation/h5pObservationImport.ts) / [H5P固定延续](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/presentation/h5pContinuation.ts)
- [Anki适配](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/scripts/ingest/anki_exchange.py) / [RemNote适配](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/scripts/ingest/remnote_exchange.py)
- [空间学习蓝图](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/docs/blueprint/LER_VISUAL_SPATIAL_LEARNING_V1.md) / [正式535目录源](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/spaces/capabilityTaskGroups.ts) / [正式页面](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/presentation/uiPages.ts)。

### 535 精确口径、学习领域状态与路径
实际交叉表源 `AAOS-capability-interface-map-535.json`（同基线535 unique），总350正式登记+185兼容方向〔104 PARTIAL，81 NOT_EXECUTED〕，38原任务组；**表本身leafExecutionQualifiedHere=0**。主要学习域：
- CAP-0040 16项（诊断、先修误区、路线、负荷、编码、间隔、提取、主动训练、实战、teach-back、元认知、反馈、画像、长期巩固、事件、真实模拟分离）。
- CAP-0060 14项（课程生成目标/先修、固定知识与来源、结构化场景、教学需求/表达/交付、讲解、练习/Rubric、进度、离线、迁出、反馈版本及音视频/PBL/coding分项验收）。不能根据这一家族分类，推断各技术完整实现。
- CAP-0070 9项（动态/动画/仿真、单位/初始、结果/学习事件、多个引擎候选及安全）。
- CAP-0080 12项（位置/知识宫殿/降级/布局/ID/版本/资源许可/设备/重启事件/XR/Three/Godot）。 
- DEMO-* 11教学情境；F02/F09未来方法实验/仿真，NEW-06复习负荷、NEW-09复现实验、NEW-18无障碍等，Anki/RemNote五兼容方向+参考行。交叉逐项保留原标签、登记状态、原家族声明和用户页面/精确检索路径，另外加本研究建议，绝不改生产目录。P06继续学习/知识/课程，P07互动课件（活动/课件/认知和可执行活页），P11练习复盘（同一人/版本/辅助等级），P08–10手工教学目标–方案–交付，P12反馈修订，P21空间学习，P05研究实验，P13/14/22 AI候选及评测撤权任务；P16开放格式交换、P17按区/环节/每页6条审目录、P18族级详情、P19权限/插件/模型设置。协作是全局只读引用，并不是新增第23业务页。 
- 另把完整所有原始标识中的关键词实际比对竞品命名，明确“未出现某品牌名”仅表示该品牌专门适配未在登记词证，不否认已有通用能力；未规划的专业数据契约应作为既有能力增强提案而非直接加数。

## 五、建议的数据/产品分层（是设计合同，不是已实现接口）
**L0 真证据**：知识版本、原件版本、引用锚(页/段/SRT时间/单元格)、来源/许可/可见权限、原SHA、读取状态；无权或缺原件显示阻断。**L1 目标图**：课程/技能目标、先修、误区、课程版本、适用对象和难度；初始能力未知，不因职位/AI猜测确定。**L2 学习任务**：学习目标、呈现器profile/version、来源bundle/依赖、活动类型、真实结果；复用OpenMAIC/DeepTutor/H5P的部分适配保持源版本。**L3 学习事件**：person scope、attempt/task ID、固定题/目标版本、原始回答、提示等级、是否独立、评分/评分器/rubric版本、证据/自信、反馈、错误原因候选、时间/事件ID、取消/无效/重复；同题再答和迁移题不得混。**L4 学习者估计**：技能是否未知/证据不足/需加强/近期独立通过，概率与置信/样本来源/维度可解释；FSRS只计算下一次回忆计划；考试负荷独立队列。**L5 成果与复用**：真实任务原件/环境/结果/人工审核。AI独立有candidate→adopted→scoped authorization→assessment→correction→retest→revoke/expiry，保存前后固定证据和作用域。所有读写仍经Core；第三方只是外部candidate、受权snapshot或事件导入。

### 低维护接入层推行顺序
- **P0：先补现有闭环**。固定知识→练习→自主先答→分级提示→无辅助复测→延迟冷读/实战→可解释先修/错因→人工认领→AI授权及复测；不安装外服务。保既有FSRS，禁止评分/课程生成自动写复习历史。处理版本、重启、撤权、迟到回件和重复导入。
- **P1：最窄的高价值适配**。OpenMAIC新安全和renderer/schema分项升级；DeepTutor固定候选/弱提示策略；H5P下一种安全profile（先一类交互书或分支，分开事件真实性）；Anki/RemNote有限公开格式；渐进阅读/考试计划、无障碍/离线；QTI 3小题型、CASE目标对接试验。目标是少量schema、版本和合同测试，不复制几套课程数据库。
- **P2：可执行证据与科研**。默认只读Notebook、可选JupyterLite隔离WASM，确实需本地任意Python/Elixir时外部JupyterLab/Livebook，不同时装三套；锁环境/资源和显式执行许可、归档代码输入/依赖版本/参数单位/种子/真实结果/异常/停止。CODAP/SageModeler等明确许可后用数据格式或外开。中文拍题/作文字音素API若需，先报价/隐私/授权再使用，不默认开通。
- **P3：验证收益后才展开**。机构课程LMS集成选择一个现有Moodle/Canvas/Open edX及LTI/QTI适配而非自己重造；BBB和Jitsi按需求二选一；XR先比较同学习任务2D基线而非同时引擎；只有达到实际控制组学习收益且长期可维护才继续。
- **标准不是新平台**：[QTI](https://www.1edtech.org/standards/qti/index)题项/试卷/评分与可访问性交换，[CASE](https://www.1edtech.org/standards/case)能力及学业目标标识，[LTI](https://www.1edtech.org/standards/lti)受权启动外部工具，[xAPI](https://github.com/adlnet/xAPI-Spec)可交换Learning Activity陈述，不默认等于可信成绩或授权写入。只定义AAOS小profile，验证可复现字段、内容许可、签名/身份/作用域、重复与过期；来源未核事件可保存为观察，不能提升认证分。其他标准未部署/未验。
- **版本通关**：每个适配独立manifest（上游tag、license/NOTICE、源码/依赖版本、最低运行环境、格式版本、受限支持列表、无需模型离线退化）；只在真实固定样本证明兼容后升级，不定期自动拉latest。业务Core读写单点、worker无自己的权威DB。外部产品付费/模型、API密钥与个人资料另需明确授权。开源许可证不是商业免责，尤其AGPL网络交付与GPL组合、各品牌素材、NC教育内容必须分审。

## 六、真正验证“强”的设计与停止条件
交付 `03-工程与学习验证矩阵.csv`，包含架构安全及人的真实成效两层。工程用合成材料、固定版本、明确old-red→new-green做回归而无需消耗真实模型；人的成效必须另做志愿用户小试验、必要权限、干预和伦理设计，不能以合成假学习者伪称实际教育科研结果。
- 七角色同一框架不同任务：学生从课本题到未见新题；从业者从操作标准→新故障判断；专家从审稿→另一案例反例；学者从不同论文证据→源指认与批驳；科学家从参数预测→可复现无危险仿真实验；工程师从合成规范/故障日志→可测试不同输入；设计师从合成无版权版式/可访问性规则→新内容约束下作品与独立Rubric。不能全部给同一个潮汐示例或视觉作业，更不能执行现实危险实验。
- 记录受试者基线（同等难度）后，比较无工具、自主资料+同内容、AI直接给解答、证据化限提示AAOS四组或平衡交叉设计，控制时长/内容/模型版本和提示层级，随机题集，避免训练题泄漏、顺序效应与重复熟悉。试验量由预注册和专家功效估计决定，不自造统计显著；输出置信区间、缺失/退出、真实工具/耗时/费用。第一梯度自主立即答，第二7天/30天新题盲答（辅助关闭且参与者知情），第三实际任务经盲评双人量规。比较AI授权后同一知识引用正确、过期/撤回拒绝、错误更正复测、少数失败如何解释，另按任务和角色报告。
- 目标建议（非已达）：所有关键源锚/身份/权限、旧版本、重复写入、不可用降级20组以上验收；关键数据错误和越权为0，模板合成P0通过不等于教育证据。人的成绩不劣于控制，不只练习成绩；若长时无辅助/迁移反而下降，先停止泛AI助教扩张并修提示协议。每提升一组真实任务才推广，记录效应与成本，不用单一100分“学习能力指数”。
- 指标：固定源正确率（独立核对）；过程原始证据完整率；独立答正确及rubric；帮助等级分布/初答不同；延迟7/30天保持与迁移；训练时间和负荷、预测校准；AI用对证据、权限拒绝、V1/V2不串；导出读回、离线失败如实、辅助设备访问；仿真执行与图示分开，真实参数/输出可复算。另查高风险任务、未成年人长期画像、模型偏差与数据最小化。
- **拒绝“全能幻觉”**：没有可靠证据时显示未执行/待审/部分接入；只读来源不是确认，看到讲解不是掌握，模型答对不是用户答对，初始化3D不是XR体验，上游MIT不是所有资源可商用，当前API免费试用不是永远免费。

## 七、执行建议给开发者
第一轮不再新增UI路由、修改正式535总数或重写Core，先按正式P06/P07/P11/P12/P13/P14/22做一张事件/证据图和小样本契约；将可重用的现有provider、FSRS、结构化课堂接入完善。配置和可见位置归既有设置/资料/课堂/研究/AI界面；真实业务下一动作比大量模板及能力列表优先。每次新加入一种能力只要证明现有入口、完整任务链、源/权限/版本、卸载退化和学习特定验收，不搬全部上游。研究组汇总后再统一横向对比，释放长期维护。
