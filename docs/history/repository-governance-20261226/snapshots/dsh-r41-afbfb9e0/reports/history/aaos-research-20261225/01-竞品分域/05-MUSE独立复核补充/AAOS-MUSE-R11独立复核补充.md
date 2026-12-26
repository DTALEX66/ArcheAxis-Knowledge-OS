# MUSE R11补充｜八个非重复学习产品与实用机制独立复核

> **公开归档版**：仅移除项目账户/非公开来源访问标识及其措辞；原研究内容、版本与证据边界不改。原件SHA-256与本版差异见本归档公开清单。

2026-12-25。非公开第三方原始补充研究 Markdown 41,982B SHA256 6ce22c7b8f482813d58853c26aaa3586df848e884f8358fa84ae8eeb099ca728；CSV 12,092B SHA256 093a290a05a11020c181de9fa6ba6b9a5142c83e80c004d39f678311b1ac74d6，18×15，非公开原件不纳入此归档。此文件是DOT独立对公开官方来源再次核查后的精选，不是MUSE原文、不冒实际安装/试用。本次对综合基准110记录的4张竞品表和14官方补充实际检查产品名称、别名，RemNote、Heptabase、SuperMemo 20、Oppia、ASSISTments全部为已列对象，**不重复加数**。剩13个候选中本轮仅采纳8个具有实际新机制且重点官方依据重新核实的对象；Mnemosyne、Brainscape、LiquidText、MarginNote5、CompendiumNG保原研究候选，未纳增量（版本/接口或授权边界与价值仍待进一步确认），不称不可用。MarginNote AppStore当前明确支持摘录—思维导图—回忆—FSRS，网页版本只读，但同一页面顶部更新文案与旧版本标签不齐，先不新增版本断言。

建议优先：1）Orbit正文内提取与复习回原锚，2）Mochi完整学习史交换/损失报告，3）CmapTools与Argdown有理由和证据的语义关系，4）Exercism按方法验证反馈复用而非通用聊天，5）Runestone真实教材内实践事件、PrairieLearn固定题版本+随机变式/考试区别、STACK等价/分步反馈及版本门控。保现有AAOS c367正式22页面、535登记，不能据新增竞品即新增已接入能力、许可证不能越界；建议编号仅本报告。

## 实际独立复核八条

### MUSE-D01｜Orbit（研究型间隔提示）
- 可核身份/许可：官方commit ed5a530750b6e96e86ea725ef3990c9209fc0028可查；无正式release/日期U；库按包Apache-2.0，客户端/服务双许可AGPL-3.0-or-later或BUSL1.1；不可把整个仓当Apache。
- 官方真实机制：Web Component在文章段间放真实问答、复习队列聚合源页；官方文档目前题答提示/图片/公式，非完整自我解释评分；账户与邮件提醒属其云服务。
- AAOS落点/原ID（建议，未证明新接通）：P03固定原文→P07/P11原理回述→P06复习；CAP-0040#7/#10/#11，CAP-0060#3/#9；保现有FSRS，不新做全平台。
- 推荐范围：借鉴正文固定锚、隐藏参考要点先自述、独立确认与下一次复习；仅核清包许可后选纯解析模块。
- 待执行验收：合成SRT第2同文与第4条分别生成固定问答，先答后显参考、切版本和角色不串；复习到期应回原始知识；短题回述不能称AI语义判分。
- 限制：其在线嵌入会加载外部脚本/附件、账户同步；生产只引用模式及合规独立小模块，不直接引远程脚本。
- 官方来源：[1](https://docs.withorbit.com/)、[2](https://github.com/andymatuschak/orbit)、[3](https://github.com/andymatuschak/orbit/commit/ed5a530750b6e96e86ea725ef3990c9209fc0028)。

### MUSE-D02｜Mochi（离线学习日志互通）
- 可核身份/许可：26.12.2（官方changelog2026-12-14；下载页旧26.12.1不采）；商业闭源产品；免费离线/导入导出，API密钥Pro。
- 官方真实机制：原生.mochi ZIP/JSON+附件，卡/字段/复习史/次序/模板保存；MD/CSV明确损失复习史/元数据；二值FSRS可自定义参数，优化器外部。
- AAOS落点/原ID（建议，未证明新接通）：P16互通，P06学习计划、P11回述；CAP-0040#6/#14，CAP-0140#1；现有Anki有限交换不等Mochi。
- 推荐范围：优先研究离线导出契约和字段/损失报告，不能复用闭源源码；其API仅未来付费授权。
- 待执行验收：两合成卡含独立sourcePin与三次review时间/评级，导出→重新导入比对牌组/附件/复习史；CSV损失须显式；不把二值历史假转成原四档。
- 限制：部分复习史可选择不入共享导出，须查实际导出；不能凭文档称无损；禁止自动付费/外发。
- 官方来源：[1](https://mochi.cards/changelog)、[2](https://mochi.cards/docs/import-and-export/exporting/)、[3](https://mochi.cards/docs/reviewing/fsrs/)、[4](https://mochi.cards/pricing)。

### MUSE-D03｜IHMC CmapTools（语义命题式概念图）
- 可核身份/许可：7.01.00（官方发布说明2026-10-19）；闭源可执行软件；官方现行页教育和美国联邦机构免费，其它包括商业标当前beta免费，不能承诺永久免费或复制源码。
- 官方真实机制：概念-连接词-概念形成可读命题；公开CXL XML与CmapServer API；v7支持更新Java21/Windows ARM；旧CXL解析安全问题应保数据边界。
- AAOS落点/原ID（建议，未证明新接通）：P04双链图谱、P21画布，P05证据；CAP-0110、CAP-0080、CAP-0030#4/#7；当前图谱与有限交互不等语义本体。
- 推荐范围：仅借命题式边/对象身份/资源回链；先实施文本辅助/离线JSON，未来CXL受限导入。
- 待执行验收：从原固定两源建4概念3有连接词关系；每边可读成命题、证据或假设独立标记；CXL关系/位置回流原源，错版不自动核证。
- 限制：链接开放格式不表示所有第三方资源可复制；拒CXL任意解析执行、外实体与外部资源自动取；商业许可范围核。
- 官方来源：[1](https://cmap.ihmc.us/docs/cmaptools-release-notes)、[2](https://cmap.ihmc.us/cmaptools/cmaptools-download/)、[3](https://cmap.ihmc.us/docs/cmaptools-faqs)、[4](https://cmap.ihmc.us/xml/index.html)。

### MUSE-D04｜Argdown（可重构论证图与结构化语义）
- 可核身份/许可：@argdown/core 2.0.1（官方npm现行登记，精确发布时间未显示，主仓2026-12-25观察）；MIT主仓与npm；依赖逐一核，非对论证文本/图资源的授权。
- 官方真实机制：纯文本陈述/论证、支持/攻击、前提结论模型；core浏览器解析及模型插件，node宿主与JSON等导出，Graphviz异步初始化。
- AAOS落点/原ID（建议，未证明新接通）：P05证据对照、记录判断、P04/P21图谱与表达；CAP-0090#3，CAP-0030#4/#5，CAP-0110；非已接论证图引擎。
- 推荐范围：优先可隔离解析 core 与JSON数据适配候选；不执行导入的JS config/任意插件，不把推断/布局作事实核验。
- 待执行验收：合成命题A正反各1、有两独立原文及1等同陈述；解析前后支持/攻击、等同归并、前提缺失由作者判断；导出与原位置对照；破语法只提示保草稿。
- 限制：依赖许可/体积/WASM，源文本改动保V1与V2；参数受限和净化预览，模型不自动判逻辑真。
- 官方来源：[1](https://www.npmjs.com/package/%40argdown/core)、[2](https://github.com/argdown/argdown/blob/main/LICENSE)、[3](https://argdown.org/guide/using-argdown-in-your-application.html)、[4](https://argdown.org/syntax/)。

### MUSE-D05｜Exercism（专业实践反馈复用）
- 可核身份/许可：CLI 3.5.9（官方CHANGELOG2026-10-16），平台滚动v3；实际练习仓须逐项核许可；平台条款将用户解法/导师反馈与题目区分，绝不能全视MIT；不自动外送。
- 官方真实机制：Representer对同题同方法进行受控归一，导师一次反馈适用于近似解法；每语言轨道实现不同，Analyzer/测试/真人反馈三者不同。
- AAOS落点/原ID（建议，未证明新接通）：P08-P12手工教学、P14纠正评测、P13经验候选；CAP-0040#9/#12，CAP-0060#9/#13，F11/F12。
- 推荐范围：借反馈复用模式而不搬全站；同练习/版本/代表性归一ID/规则范围留证，人核确认再沉淀候选；执行默认外部。
- 待执行验收：同一纯合成编程习题两个仅局部变量名差异解可按规则映射同类；不同解法/新题版必须隔离；延迟新题独立验迁移，测试结果、导师反馈来源和许可都保留。
- 限制：代码执行需独立沙箱，导师/作品权利限制，普通归一非语义证明；不能把AI评论当真人。
- 官方来源：[1](https://raw.githubusercontent.com/exercism/cli/main/CHANGELOG.md)、[2](https://exercism.org/blog/introducing-representers)、[3](https://exercism.org/docs/building/product/representers)、[4](https://exercism.org/docs/using/legal/terms-of-service)。

### MUSE-D06｜Runestone Academy（教材原文内嵌可验证实作）
- 可核身份/许可：Python runestone 7.13.9（2026-09-14，PyPI具体版本）；PreTeXt新线8+与旧RST维护线分开；现行rs主LICENSE确MIT但排除CSS/JS第三方、商业Handsontable和特定教材；旧PyPI metadata不同；按包与内容逐许可，禁整站搬运。
- 官方真实机制：PreTeXt交互教材将ActiveCode/CodeLens等练习嵌回章节；课程/题/代码环境及老师进度另层；旧RST不再开发新功能。
- AAOS落点/原ID（建议，未证明新接通）：P07固定课与知识/互动、P10交付、P11练习及P12反馈；CAP-0060#3/#8/#9/#14，CAP-0040#8；已有有限OpenMAIC不等任意代码。
- 推荐范围：先借教材内具体行为位置，外部课件只读导入+手工成果回流；仅审过的活动可执行，版本、任务ID、运行状态明确。
- 待执行验收：合成循环计数：先写预测、在独立工具运行、提交实际输出、记录无提示新题；仅点击运行不能算完成；关联准确原章节/版与结果。
- 限制：课程内容版权、动态脚本及学习数据；MIT不覆盖商业组件；未验证实际LTI与后端；不升级旧RST线冒新。
- 官方来源：[1](https://pypi.org/project/runestone/7.13.9/)、[2](https://github.com/RunestoneInteractive/rs/blob/main/LICENSE)、[3](https://github.com/RunestoneInteractive/AuthorGuide)、[4](https://pretextbook.org/examples/sample-book/annotated/sample-book.html)。

### MUSE-D07｜PrairieLearn（合成题变式与掌握学习）
- 可核身份/许可：连续部署，官方2026-12-25文档，未见可统一语义版本U；CE AGPL-3.0，企业目录独立，原LICENSE还分部分MIT与第三方；题库许可单独核。
- 官方真实机制：题项文件化，随机种子/参数+评估设置；homework可给不同变式重复练，singleVariant模式另有边界；exam固定变式且尝试次数可配置。
- AAOS落点/原ID（建议，未证明新接通）：P07/P11/P12；CAP-0040#8/#9/#12，CAP-0060#9；有有限客观反馈，不代表完整题库执行/变式。
- 推荐范围：先定义固定题干revision+variant id+seed+parameters+rubric+attempt；课程自动生成题须候选审阅，不复制AGPL执行引擎。
- 待执行验收：在安全合成基础几何题上同模型不同尺寸三变式，独立记录首答/提示/错误类型/次数；固定seed复算，未知参数或题版本拒；考试次数按实际配置，迁移须新情境而非只换数字。
- 限制：server.py和HTML/JS可执行；观点不当语义；单变式配置不冒随机；禁止不可信导入即运行。
- 官方来源：[1](https://github.com/PrairieLearn/PrairieLearn/blob/master/LICENSE)、[2](https://docs.prairielearn.com/concepts/)、[3](https://docs.prairielearn.com/assessment/configuration/)、[4](https://docs.prairielearn.com/question/server/)。

### MUSE-D08｜STACK（数学等价判分、题本版本及分步反馈）
- 可核身份/许可：4.15.0 (2026111800)，官方2026-11，要求Moodle4.4+；GPL-3.0源码；文档CC BY-SA4.0带例外，样题单独核，依赖GeoGebra等许可不同。
- 官方真实机制：Maxima/CAS答案测试、Potential Response Tree、题目XML版本戳；4.15拒无/坏stackversion的测试和升级；独立题目测试帮助作者核变式。
- AAOS落点/原ID（建议，未证明新接通）：P07、P11、P12；P16题库，CAP-0060#9/#13，CAP-0040#12；当前能力没有真实CAS服务。
- 推荐范围：仅作为独立授权数学判分工具候选或规则设计参考，输出必须有工具/算法/题版/测试/分步反馈，可人工重审。
- 待执行验收：合成 (x+1)^2 与展开式2种正确、错项一例、语法错误先拒；题若显式要求展开则等价但形式错应按rubric；坏版本戳不入测试或计分；分步反馈和新题独立结果保存。
- 限制：CAS规则只数学限定域；不得拿公式等价冒自然语言语义评分；积分常数是否必需由题面及评分规则明确；宿主和许可证边界。
- 官方来源：[1](https://docs.stack-assessment.org/en/Developer/Development_history/)、[2](https://docs.stack-assessment.org/en/About/License/)、[3](https://docs.stack-assessment.org/en/Installation/)、[4](https://docs.stack-assessment.org/en/STACK_question_admin/Testing/)。

## 审计更正与结论边界

- CmapTools官方商业免费是有条件的当时beta开放，而非永久商业许可；真实源不公开，CXL是开放交换描述，不能将程序复制。
- Mochi锁官方26.12.2 changelog；具体导出内容以实际包核，不把所有Markdown/CSV作无损。
- Argdown npm首次核得core精确2.0.1，不能把解释器、依赖和全部文本同作MIT。后续如采用必须固定包及依赖完整许可与安全审核。
- Runestone当前主仓LICENSE已直接核到MIT正文，但有具体商业组件、第三方资源和教材例外；旧PyPI与主仓并不是同一授权范围，故不是“整仓无风险”。
- PrairieLearn不在所有练习场景均强制每次不同变式，单变式/评估配置是实际条件；答对若有提示或只换数字不能称高阶迁移。
- STACK题目XML版本戳是本轮真实新约束；数学等价与表达要求区分，算法/版本/人工rubric须独立，不能把CAS说成自然语言正确性评分。
- MUSE“18项无原生费曼语义评分”仅其抽样中未得原生特性证据，不能外推全球市场或断言不存在。元分析平均效应和平台宣传另须查原论文与适用人群；本次不把MUSE效应量数字纳正式综合判断、不把研究上的有效性等同任何软件运行。
- 真正费曼/迁移体验建议从固定原文、自述、参考要点逐条对照、可选规则/人工反馈、置信度与错因、延迟新情境真实任务入手；不把“解释质量AI95分”或“已学会”写成经验证事实。已有DeepTutor/OpenMAIC与FSRS机制优先复用和收正确回执，不要另造五套系统。

