# 星环知识系统｜科研、工程与专业实践的可复现学习研究对标

> **公开归档版**：仅移除项目账户/非公开来源访问标识及其措辞；原研究内容、版本与证据边界不改。原件SHA-256与本版差异见本归档公开清单。

**核查日期：2026-12-25（北京时间）**。本专题通过官方发布页、真实源码许可、产品/规范/API文档进行只读核查，覆盖24个对标对象或标准组。版本为此次能核实的官方发布，不能证明所有平台无更新；测试版、维护线、云服务运行时与桌面版本分别列示。未联网跑科研软件、未上传任何用户资料、未注册/收费、未改变AAOS仓库。附件CSV逐项给出处、状态、验证任务与风险，REPRO-xx为本报告工作条目，不是AAOS新增正式能力编号。此前Elicit、Scite、OpenAlex、Semantic Scholar、Consensus、ResearchRabbit、Connected Papers等文献检索与证据关系由另一专题承担，本报告补上**研究产出与实践可复验链**，避免重复调研。

## 一、关键判断

星环知识系统的差异优势应是**把阅读证据、人的实验判断、可复查成果、下一次学习及AI知识授权串成同一个可追溯闭环**，而不是把Jupyter、实验室ERP、CAD、CAE、GIS、EDA、完整科研编排和创意工具全部复制到一个桌面App。成熟科研软件各自解决一种任务；AAOS串接输入、输出、判断、版本和权限，专业工具保留独立可替换。目标是可靠交接、结果可核对、失败可定位，不以复杂仪表盘或3D装饰冒充实验能力。

1. **先做证据包数据契约**（RO-Crate 1.3 / Workflow Run Crate / FAIR；兼容现有CAS与固定来源）。不需要先安装任何重型工具。
2. **先实现静态读取与人工回流**（ipynb、qmd、eln、真实CSV和专业工具原件+导出），后按真实用例单独开受控执行资格。研究成果与报告必须有来源身份、参数、单位、版本、回执与人的判断，不只是上传PNG。
3. 研究任务在 P05 专题中按证据、方法、结果、版本形成不同工作面；学习库 P07/P08-P12 接可验证课程和外部专业实践；资料互通 P16 负责入/出包；AI P13 仅接人工确认的候选，采用、授权、使用、反馈分别保留。P22任务与记录承接未来受限Job，P15登记扩展资格。保持五个正式工作区+只读协作+独立设置，**不增顶级菜单、不新增假运行能力**。
4. Galaxy正式 v26.1.2 LICENSE 显示2026-02-25起主代码已转MIT；旧AFL说明不能当本版法律依据，图标/文档和第三方工具另审。KNIME现实免费批处理政策变动，不可许诺免费无人值守。研究模型和图像UI的“生成成功”绝不等同工程正确性与复现成功。

## 二、c367真基线：能做、待验证、规划与明确不该内置

权威提交 `c367786f73b24e6843622601f8d027109e6ae30d`。原535界面能力合同v1.1含535条（350登记+185方向），185历史104 PARTIAL/81 NOT_EXECUTED；**44条研究登记≠44项已执行；95为源标规划/未接，117仅能力族声明，72参考，44需求/情境/调研，22页面职责，185历史兼容**。和24组外部对标逐一映射，不把对标条目灌入535。

|现有实际源码/合同|可据此保留工作面|仍需单独实现/取证|
|---|---|---|
|[CanonicalResearchSpace](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/spaces/CanonicalResearchSpace.tsx)、[ResearchSheet](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/components/ResearchSheet.tsx)、[PinnedReferencePanel](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/components/PinnedReferencePanel.tsx)|专题与版本、固定原文回查、支持/反证/未决、文档写后读回|完整实验本、软件运行环境、精确图表参数、独立重复实验、结构化复现包；CAP-0090#4/#5/#6仅core_native族声明，F02待接|
|[PublicResearchPanel](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/components/PublicResearchPanel.tsx)|显式公开关键词/选择来源，结果和快照未自动采纳；现有OpenAlex/Crossref元数据路径|不等全文检索/科研Agent/自动综述；F01/F03–08等尚待独立接入|
|[LearningInteractiveCatalog](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/spaces/LearningInteractiveCatalog.tsx)、OpenMAIC固定场景|已有实际保存课程/有限diagram和审核slider，不是任意代码课件|CAP-0070#2–#6/#8族not_implemented，F09参数仿真、单位、初始条件、算法版本与结果须实现；DEMO-NOTE、NEW-09、NEW-19、BLUE-5仅意图|
|[ExternalPracticeActions](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/components/ExternalPracticeActions.tsx)、[CanonicalTeachingSpace](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/spaces/CanonicalTeachingSpace.tsx)|P08需求、P09表达、P10人工交付版本、P11复述、P12反馈；专业制作与执行默认外部|不要把交付登记当外部软件已经运行；每次新适配需真实文件、版本、读回、取消/失败和权限|
|[CanonicalExchangeSpace](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/spaces/CanonicalExchangeSpace.tsx)|已有P16原件与转换/文档导出/人工教学交换/互通资格；P20固定历史|CAP-0140#1只声明，不证明RO-Crate/ELN兼容，具体版本/测试待核|
|[CanonicalControlledAiSpace](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/spaces/CanonicalControlledAiSpace.tsx)、[ProjectHandoffReader](aaos-source://c367786f73b24e6843622601f8d027109e6ae30d/frontend/src/components/ProjectHandoffReader.tsx)|P13候选/授权、P14纠正/评测、P22任务/记录；跨项目固定引用只读|F17受限Job、F20–23 API/CLI/SDK/MCP、F24外部复杂编排仍是规划；授权、实际使用、跨域与读回必须单独验证|

判断依据：现行完整能力JSON SHA256 621033ca699ce5494173a7ab639f074adc772bcb56352d91df4bb7c635e38aab；同版三域组件复用合同与正式22路由合同。逐查所引用ID确在原535。源码可读 ≠ 实际原生Windows安装/专业软件端到端验收，报告不宣称新增能力执行。以下任务均为**建议验收样本，尚未运行**。

## 三、24组外部对标的判据

CSV与以下条目同源，便于筛选/验收计划；链接分别指向官方发版、许可、接口或实际功能说明。许可场景是工程建议而非法律保证；需要发包/嵌入再按选定具体版本及依赖核许可。首选数据交换与独立宿主，严禁将GPL/AGPL或商业代码直接复制到项目。

### REPRO-01 ResearchSpace — 语义研究/文博
- 版本及许可：v4.1.0（官方release；日历年未确认）；服务主项目AGPL-3.0；不内嵌。
- 实际机制与接缝：RDF/CIDOC CRM、SPARQL、知识模式；数据接口/独立宿主。
- 对应AAOS：P05 文献与批注/证据对照；P04 双链；CAP-0030#4/#7，CAP-0090#3，F07/F08。**现有边界**：已有固定原文及支持/反证/未决；无语义本体引擎运行证据。
- 计划验收：研究器物甲两条独立目录记录；保对象ID、年代范围、证据级别与互斥解释；新增V2不覆盖V1。
- 风险/优先级：本体迁移、关系方向/语义冲突；来源图不是事实证明；P2-模式参考。
- 官方来源：[1](https://github.com/researchspace/researchspace/releases/tag/v4.1.0)、[2](https://github.com/researchspace/researchspace)、[3](https://github.com/researchspace/researchspace/blob/master/release-notes.md)。

### REPRO-02 RSpace — 电子实验档案
- 版本及许可：2.29.1（2026-12-16；release列表；latest快照曾滞后）；Web服务AGPL-3.0；Python SDK Apache-2.0，API权限另核。
- 实际机制与接缝：ELN/Inventory HTTP API、.eln导入、Galaxy来源及RAiD；优先离线包。
- 对应AAOS：P05 假设与方法/修订与成果；P16 原件与转换；CAP-0090#4/#5/#6，F02。**现有边界**：c367有研究记录/版本，不证明ELN仪器/库存/审计签名。
- 计划验收：导入两次合成温度校准记录及附件；原始record/version、时间戳、操作者和引用须保存；拒重复/坏附件。
- 风险/优先级：访问令牌、附件许可、外部账户；不自研样本库存与合规签署；P1-离线格式适配候选。
- 官方来源：[1](https://github.com/rspace-os/rspace-web/releases)、[2](https://community.researchspace.com/public/apiDocs)、[3](https://github.com/rspace-os/rspace-client-python)、[4](https://documentation.researchspace.com/l/en/article/mx11qvqg0i-changelog)。

### REPRO-03 eLabFTW — 电子实验档案
- 版本及许可：6.1.3（2026-12-18安全版本）；AGPL-3.0；自托管Linux容器；不整体搬入。
- 实际机制与接缝：REST API v2、JSON-LD .eln、CSV/PDF/ZIP；结构化实体/附件。
- 对应AAOS：P05 方法/成果；P16交换；CAP-0090#4/#5/#6，F02。**现有边界**：有研究文档与历史；无实验本签字、仪器管理、团队权限接通证据。
- 计划验收：离线导入合成三次读数、设备标识、记录及修改理由；保原附件hash和未知字段、拒错实体。
- 风险/优先级：API密钥权限强、跨版本导入限制；安全修复不能代替自身审计；不声称GMP；P1-离线格式适配候选。
- 官方来源：[1](https://github.com/elabftw/elabftw/releases)、[2](https://doc.elabftw.net/docs/usage/import-export/)、[3](https://doc.elabftw.net/api/v2/)、[4](https://doc.elabftw.net/)。

### REPRO-04 JupyterLab — 计算笔记本
- 版本及许可：4.7.0（2026-12-14；另维护线独立更新）；BSD-3-Clause；各kernel/包另审。
- 实际机制与接缝：ipynb/nbformat、Jupyter Server API、nbclient；先文件，后受控本地kernel。
- 对应AAOS：P05 研究工具/方法，P07固定课程，P10交付；DEMO-NOTE，BLUE-5，CAP-0090#4，F02/F17。**现有边界**：已知课程/阅读/外部教学；无Jupyter kernel实际受控执行资格。
- 计划验收：固定CSV+notebook+环境锁，独立重跑三行纯合成统计结果；旧答保旧数据hash；输出单位、误差、退出码、日志。
- 风险/优先级：不信任notebook输出/HTML，网络/终端/任意执行默认关；原件不可由模型直接运行；P1-离线读与证据回流；P2-授权宿主。
- 官方来源：[1](https://github.com/jupyterlab/jupyterlab/releases)、[2](https://github.com/jupyterlab/jupyterlab)、[3](https://nbformat.readthedocs.io/en/latest/format_description.html)、[4](https://nbclient.readthedocs.io/en/latest/client.html)、[5](https://github.com/jupyterlab/jupyterlab/security/advisories/GHSA-qcpv-rmvf-89r5)。

### REPRO-05 Quarto CLI — 可复现报告
- 版本及许可：v1.11.10（2026-12-21稳定；1.12预发行不混）；MIT（1.4起）；Pandoc/TeX/字体等另有许可。
- 实际机制与接缝：qmd/ipynb；render CLI → HTML/PDF；参数与源文档固定。
- 对应AAOS：P05 导出/修订与成果，P16文档导出，CAP-0140#1，CAP-0090#5，NEW-09。**现有边界**：研究文档及现有导出；无Quarto worker资格。
- 计划验收：合成测量两批统计的QMD，记录输入、引文、环境和渲染版本；对照报告中的数量与CSV重新算；重启回同报告。
- 风险/优先级：渲染可执行代码/外链；仅白名单工作区或已生成静态输出；不自动下载依赖；P1-源文档/报告关联。
- 官方来源：[1](https://github.com/quarto-dev/quarto-cli/releases/tag/v1.11.10)、[2](https://quarto.org/docs/download/release.html)、[3](https://quarto.org/license.html)。

### REPRO-06 Livebook — 反应式笔记本
- 版本及许可：v0.19.13（2026-12-16）；Apache-2.0；Elixir/运行库各审。
- 实际机制与接缝：livemd（Markdown与代码/输出）+声明依赖；独立运行时。
- 对应AAOS：P05研究工具、P07互动目录，F02/F09/F17。**现有边界**：有限diagram/审核slider；无Livebook宿主/BEAM连接。
- 计划验收：合成小表两参数变动引起依赖重算；保存两次run输入与结果，用相同版数据复核；不执行未知依赖。
- 风险/优先级：HTML/互动组件与依赖安装有安全边界；不新增整套BEAM运行时；P2-文件/交互参考。
- 官方来源：[1](https://github.com/livebook-dev/livebook/releases/tag/v0.19.13)、[2](https://github.com/livebook-dev/livebook/blob/main/README.md)、[3](https://github.com/livebook-dev/livebook/security/advisories/GHSA-wf7x-6vrg-w474)。

### REPRO-07 marimo — 反应式Python笔记本
- 版本及许可：0.26.1（2026-12-03）；Apache-2.0。
- 实际机制与接缝：纯.py反应图、内联依赖、export html；输入变化后显式结果/失效状态。
- 对应AAOS：P05 方法/研究工具，P07互动课件，CAP-0090#4，F09/F17。**现有边界**：现有已审核课程交互有限；无marimo执行器。
- 计划验收：三列合成潮位CSV；改窗口长度→下游图/统计失效或更新；保存每次结果关联源version与参数。
- 风险/优先级：脚本/包执行面，禁导入即运行；导出HTML需静态净化；不代表所有notebook可迁；P2-独立宿主试验。
- 官方来源：[1](https://github.com/marimo-team/marimo/releases/tag/0.26.1)、[2](https://github.com/marimo-team/marimo)、[3](https://docs.marimo.io/guides/scripts/)。

### REPRO-08 OSF — 预注册/项目研究档案
- 版本及许可：REST API v2；持续服务（无可比单一桌面版本）；服务条款+文件/项目自身许可；不按开放接口推断可复制服务。
- 实际机制与接缝：项目/组件/日志/文件/registration schema；研究预注册与冻结。
- 对应AAOS：P05 专题/假设/修订成果；CAP-0090#6，F02/F05/F06。**现有边界**：已有本地研究草稿/固定版本；无OSF实际连接/注册。
- 计划验收：作者先冻结合成假设、排除规则、研究计划；后将偏离记录与结果并列；保持草稿和已注册标志区别。
- 风险/优先级：公开/注册是外部不可随意撤回动作；默认仅本地草案；无需账号；P1-概念与离线导出；P3-授权连接。
- 官方来源：[1](https://developer.osf.io/)。

### REPRO-09 Zenodo — 成果归档与标识
- 版本及许可：官方REST API v1；持续服务（不称固定版本）；托管服务及记录许可分离；不能把上传即授权公开。
- 实际机制与接缝：deposit draft、reserve identifier、版本与publish；仅查回显。
- 对应AAOS：P16 导出，P05成果，P20历史；CAP-0140#1、F20。**现有边界**：有导出和版本；无Zenodo上传/DOI实际资格。
- 计划验收：本地生成数据/报告两版，检查manifest与v1/v2关联；草案、保留标识与已发表分离，未发布不得自造DOI。
- 风险/优先级：公开发布/外送受控；大文件及敏感元数据；不自动外发、不自动生成DOI；P1-本地包；P3-明确发布同意。
- 官方来源：[1](https://developers.zenodo.org/)。

### REPRO-10 RO-Crate / Workflow Run Crate — 开放证据包标准
- 版本及许可：RO-Crate1.3（2026-06-23）；ro-crate-py0.16.0（2026-10-06）；Run profile须按指定版本；规范/工具Apache-2.0；context示例CC0，单独核各实现。
- 实际机制与接缝：JSON-LD ro-crate-metadata.json；root Dataset、文件/人员/软件/运行/派生关系；标准验证器。
- 对应AAOS：P16 导出/互通；P05成果；P10交付；P20历史；CAP-0140#1，NEW-09，F02/F17。**现有边界**：可固定原件与版本；新RO-Crate导入、profile和工具运行未知。
- 计划验收：同一合成run的旧源/参数/环境/日志/输出sha；离线包移机验证；篡改任一成员拒复现资格、未知字段保留。
- 风险/优先级：1.3/profile上下文兼容独核；JSON-LD不得任意远取；包完备不等学术可靠；P0-证据包设计第一需求。
- 官方来源：[1](https://www.researchobject.org/ro-crate/blog/2026-06-23/announcing-ro-crate-1-3)、[2](https://www.researchobject.org/workflow-run-crate/)、[3](https://github.com/ResearchObject/ro-crate)、[4](https://github.com/ResearchObject/ro-crate-py/releases)、[5](https://github.com/crs4/rocrate-validator)。

### REPRO-11 FAIR — 数据治理原则
- 版本及许可：2016原则；官方现行解释，无软件版本；原则不是软件许可；源数据和元数据许可分别记录。
- 实际机制与接缝：持久标识、机器可读元数据、访问条件、互操作与来源。
- 对应AAOS：P16交换、P05来源/成果、P13候选；CAP-0030#1/#8，CAP-0140#1，F11/F12。**现有边界**：固定引用与权限粒度有源；无整体FAIR自证。
- 计划验收：撤回数据权限后保合法可见的元数据/旧引用状态；不泄露原件；合法复用必须可回源。
- 风险/优先级：Accessible允许鉴权，不等公开；机器可读不等真实事实或自由再分发；P0-数据合同。
- 官方来源：[1](https://www.go-fair.org/fair-principles/)、[2](https://www.go-fair.org/fair-principles/fairification-process/)。

### REPRO-12 Galaxy — 科研数据工作流
- 版本及许可：v26.1.2（官方release）；该tag自2026-02-25改MIT；图标/文档/工具另审；旧AFL资料不能沿用。
- 实际机制与接缝：history、workflow invocation、去标识导出RO-Crate/BCO；标准API。
- 对应AAOS：P05 方法/研究工具，P10交付，P22任务；F02/F17/F24。**现有边界**：人工外部交付与受控任务为既有入口；没有已验证Galaxy执行宿主。
- 计划验收：用合成CSV筛选→列汇总→结果表；保工具/参数/环境、输入输出，AAOS独立显示run receipt；失败不写成功。
- 风险/优先级：公共实例非默认；工具容器许可与隐私；导出不可默认为完整可复算；P2-离线运行记录适配。
- 官方来源：[1](https://github.com/galaxyproject/galaxy/releases/tag/v26.1.2)、[2](https://github.com/galaxyproject/galaxy/blob/v26.1.2/LICENSE.txt)、[3](https://docs.galaxyproject.org/en/latest/releases/24.2_announce_user.html)、[4](https://docs.galaxyproject.org/en/release_26.1/_modules/galaxy/model/store.html)。

### REPRO-13 Nextflow — 计算工作流编排
- 版本及许可：26.10.9（2026-12-21）；Apache-2.0；容器/插件/执行平台分别审。
- 实际机制与接缝：配置、工作流、trace、report/timeline/DAG、输入输出与环境digest。
- 对应AAOS：P05 研究工具/成果；P22记录，F17/F21/F24。**现有边界**：F17/F21执行接口规划；当前无接通Nextflow证据。
- 计划验收：两个纯合成数据步骤：校验→汇总；用精确版本/输入/脚本/日志/输出比对；取消和失败无成功receipt。
- 风险/优先级：自动包/容器下载、远程集群、未受控脚本；缓存resume不能当独立重跑；P2-受控本地runner候选。
- 官方来源：[1](https://github.com/nextflow-io/nextflow/releases/tag/v26.10.9)、[2](https://github.com/nextflow-io/nextflow)、[3](https://training.nextflow.io/latest/nextflow_run/03_manage_executions/)。

### REPRO-14 KNIME — 无代码分析
- 版本及许可：桌面5.12官方维护页面；浏览器默认运行5.13.0（不能等同桌面版本）；桌面GPL-3.0含特定附加许可；商业Hub/Pro/扩展另审。
- 实际机制与接缝：KNWF工作流、输出CSV/报告；桌面人工或授权远端执行。
- 对应AAOS：P05 方法/研究工具，P10外部实践，P22记录；F02/F17/F24。**现有边界**：已有外部练习交付与版本；无KNIME连接/免费自动化已证。
- 计划验收：保存训练流程并附数据、列映射、节点参数和两份输出；更换数据要警示；人工检查留证。
- 风险/优先级：官方免费批处理扩展政策变动，不能许诺CLI免费无人值守；AI节点可能向外发送；P2-人工交换优先。
- 官方来源：[1](https://docs.knime.com/ap/latest/changelogs/5.12/)、[2](https://docs.knime.com/build/supported-nodes)、[3](https://www.knime.com/downloads/full-license)、[4](https://forum.knime.com/t/batch-execution-no-longer-supported/91773)。

### REPRO-15 Orange — 可视分析教学
- 版本及许可：3.41.0（2026-11-08）；GPL-3.0+；widget扩展逐一核。
- 实际机制与接缝：ows流程保存结构与控件设置，不保存数据本身；联动选择/表/图。
- 对应AAOS：P07互动与实作，P05方法，P10交付；CAP-0070#3/#4/#6，F09。**现有边界**：已有审核slider与图示，无Orange宿主；复杂执行未接。
- 计划验收：合成散点选择一组样本，明确原始行id、过滤条件、指标分母；独立CSV随ows保存；重开结果一致。
- 风险/优先级：数据未随工作流保存则不可复现；外部embedding控件可能联网；不搬GPL引擎；P1-导入/交互模式；P2-宿主。
- 官方来源：[1](https://github.com/biolab/orange3/releases/tag/3.41.0)、[2](https://orangedatamining.com/license/)、[3](https://orangedatamining.com/blog/orange-essentials-saving-and-sharing-workflows/)、[4](https://orangedatamining.com/home/interactive-data-visualization/)、[5](https://orangedatamining.com/faq/)。

### REPRO-16 Observable Framework / Plot — 可交互报告和图表
- 版本及许可：Framework1.13.4（release日历年未核）；Plot0.6.17（package声明，非最新版本断言）；ISC；托管服务不是开源Framework，数据加载器依赖另审。
- 实际机制与接缝：静态数据应用、数据加载器、Plot选择与显示图表；只引白名单安全数据。
- 对应AAOS：P07审核互动、P21画布与表达、P05结果比较；CAP-0070#4/#6/#8，F09。**现有边界**：真实课程图示/slider有限；无任意HTML/JS执行权限。
- 计划验收：显示合成曲线与数据表同步选中；固定轴/单位/来源/误差；换版保旧结果而非混表。
- 风险/优先级：网页/数据加载器可执行脚本；不要执行任意用户HTML；绘图控件非科研证明；P1-轻量绘图参考。
- 官方来源：[1](https://github.com/observablehq/framework/releases/tag/v1.13.4)、[2](https://github.com/observablehq/framework/blob/main/LICENSE)、[3](https://github.com/observablehq/plot/blob/main/package.json)、[4](https://old.observablehq.com/blog/framework-essentials-for-data-teams)。

### REPRO-17 OpenModelica / FMI — 系统建模与仿真
- 版本及许可：OpenModelica1.28.0；FMI3.0.2/2.0.5（2024-11-27维护）；OpenModelica各模块AGPL/OSMC许可证边界；FMI规格CC BY-SA4.0。
- 实际机制与接缝：mos/omc、Python宿主、FMI/FMU模型交换；仅受控独立本地工具。
- 对应AAOS：P05方法/仿真/成果；P07互动（已有有限）/P10交付，CAP-0070#3–#6/#8，F09。**现有边界**：参数仿真属未接规划；已有受审核教学图/slider，不能当数值求解器。
- 计划验收：纯合成一阶RC温度响应；声明单位/初始温度/步长/求解器/误差容限；手算对照，结果固定输入hash。
- 风险/优先级：FMU含可执行二进制；仅可信来源并隔离；不作为工程安全认证或替代专业软件；P2-受控宿主交换。
- 官方来源：[1](https://github.com/OpenModelica/OpenModelica/releases/tag/v1.28.0)、[2](https://github.com/OpenModelica/OpenModelica/blob/master/OSMC-License.txt)、[3](https://openmodelica.org/openmodelicaworld/tools/)、[4](https://fmi-standard.org/news/2024-11-27-fmi-2.0.5-and-3.0.2/)、[5](https://fmi-standard.org/docs/3.0.2/)。

### REPRO-18 FreeCAD — 工程设计和几何验证
- 版本及许可：26.3（2026-12-03；官方tag）；主源LGPL-2.1+；组件具体许可分别核（不同官方网页口径需按源）。
- 实际机制与接缝：FCStd原件、STEP/IGES/STL导出，Python/原生命令；独立宿主。
- 对应AAOS：P10交付版本、P05研究工具、P21视觉表达；CAP-0140#1，F09/F17/F21。**现有边界**：已有人工交付/固定原件；无CAD宿主、几何求解资格。
- 计划验收：无安全关键的桌面样块参数长宽高；原FCStd+STEP+尺寸报告，修改版本后检查旧尺寸、工具版本和单位。
- 风险/优先级：宏可执行、模型专有数据；不自研CAD/CAE或声称图像证明机械安全；P2-文件/宿主交付。
- 官方来源：[1](https://github.com/FreeCAD/FreeCAD/releases/tag/26.3)、[2](https://www.freecad.org/features/)、[3](https://www.freecad.org/dev/academy/topics/license/)、[4](https://www.freecad.org/privacy.php)。

### REPRO-19 ParaView — 科学可视化
- 版本及许可：6.2.0（2026-10官方公告）；BSD-3-Clause；第三方组件单独许可。
- 实际机制与接缝：pvsm状态、pvpython/pvbatch、数据/过滤流水线与视图输出。
- 对应AAOS：P05 仿真与对比、P21画布与表达、P10交付；F09。**现有边界**：现有图谱/画布与有限2D图示；无ParaView渲染/求解接通。
- 计划验收：合成网格标量场；保存data/hash、滤镜阈值、颜色标尺单位、相机、状态与PNG/CSV；重新打开不混时步。
- 风险/优先级：脚本执行、GPU/大数据内存；预览不等求解；标尺/单位错误须拒发布成果；P2-受控宿主；P1-静态回流。
- 官方来源：[1](https://discourse.paraview.org/t/paraview-6-2-0-is-now-available/17753)、[2](https://www.paraview.org/license/)、[3](https://docs.paraview.org/en/latest/Tutorials/SelfDirectedTutorial/batchPythonScripting.html)。

### REPRO-20 Blender — 专业设计与3D制作
- 版本及许可：5.3.0（2026-11-10）；5.2.4 LTS并列维护；程序GPL；作品原件/素材/字体许可独立。
- 实际机制与接缝：blend源、CLI渲染与中性媒体输出；实际宿主/人类完成。
- 对应AAOS：P10交付版本、P21表达、P05成果；F17/F21。**现有边界**：当前人工交付有源；本次未验Blender真实宿主/渲染链。
- 计划验收：合成非品牌几何静物，固定相机/灯光/色彩管理/版本，输出比较图与明细；旧设计文件可读回。
- 风险/优先级：宏/Python脚本、第三方资产与GPU，不能启动未知工程；不复制AIWORK生产职责；P2-独立宿主交付。
- 官方来源：[1](https://www.blender.org/releases/5-3/)、[2](https://www.blender.org/about/license/)、[3](https://docs.blender.org/manual/en/latest/advanced/command_line/render.html)。

### REPRO-21 QGIS — 空间/地理证据
- 版本及许可：4.4.0（2026-11-20）；3.44 LTR；4.4为LTR候选；GPL；数据/插件/在线地图许可另层。
- 实际机制与接缝：GPKG、QGS/QGZ、Processing工具与地图输出；先只读文件。
- 对应AAOS：P05时空对比、P21视觉表达、P10交付；NEW-19，F02/F09。**现有边界**：已有固定来源与图谱/视觉表达；无GIS执行资格。
- 计划验收：合成坐标网格两期观测，记录CRS、采样时刻、几何单位和处理工具；两期用同口径对比；未知CRS拒。
- 风险/优先级：真实敏感地点不得外送；离线无网络地图，插件脚本不自动运行；P2-外部工具回流。
- 官方来源：[1](https://qgis.org/download/)、[2](https://qgis.org/project/visual-changelogs/visualchangelog44/)、[3](https://qgis.org/about/)。

### REPRO-22 KiCad — 电子工程专业学习
- 版本及许可：10.0.9（2026-12稳定）；11测试线不混；主程序 GPL-3.0+，库CC BY-SA4.0；各组件再核。
- 实际机制与接缝：原理图/项目/PCB、CLI DRC报告、图形导出；外部工具。
- 对应AAOS：P10交付与版本、P05方法成果，F09/F17/F21。**现有边界**：有人工练习/成果；无KiCad运行或电气检验资格。
- 计划验收：非安全关键纯合成教学件的原理图标注与设计规则报告；GUI/CLI报告版本及原文件比对；错误报告不能被改色掩盖。
- 风险/优先级：检查通过不等物理产品安全；不自研EDA、不替代专业设计评审；P2-外部证据格式；不内置EDA。
- 官方来源：[1](https://www.kicad.org/blog/2026/12/KiCad-10.0.9-Release/)、[2](https://www.kicad.org/download/windows/)、[3](https://www.kicad.org/about/licenses/)。

### REPRO-23 Inkscape — 设计可编辑交付
- 版本及许可：1.4.4（2026-05-06维护）；1.5alpha（12-02预览非稳定）；GPL；SVG作品/字体/素材单独审。
- 实际机制与接缝：原生SVG节点、CLI/PDF/PNG渲染交付；非整屏PNG包装。
- 对应AAOS：P09表达、P10交付、P12反馈、P21画布；CAP-0140#1，F17。**现有边界**：有手工教学、外部练习、版本对照；无此生产宿主资格。
- 计划验收：合成图表保text/path原生节点、字号/色值/画板尺寸，同时生成静态导出，保存V1与V2差异和源hash。
- 风险/优先级：外部SVG href/script/字体覆盖；净化预览；不冒机器图为源编辑能力；P1-真实文件/渲染来源。
- 官方来源：[1](https://inkscape.org/release/inkscape-1.4.4/)、[2](https://inkscape.org/release/inkscape-1.5alpha/)、[3](https://inkscape.org/)。

### REPRO-24 Fiji / ImageJ2 — 图像与测量专业研究
- 版本及许可：Fiji rolling分发（不强行填统一版本）；实际本机需锁update-site/插件构成；ImageJ2核心BSD-2-Clause；插件/分发逐项核。
- 实际机制与接缝：图像/ROI/校准信息、插件处理与表格；附件来源和结果输出。
- 对应AAOS：P05方法/研究工具、P10实践交付，F02/F09。**现有边界**：有研究证据标注和人工交付；无图像分析宿主/医学诊断资格。
- 计划验收：纯合成刻度图，用明确像素到毫米比例标注ROI；保存原件与测量表、参数、版本；更改校准不影响旧记录。
- 风险/优先级：更新站/宏可执行；原始图不能被修改覆盖；不做医学诊断、临床软件；P2-独立宿主/结果回流。
- 官方来源：[1](https://imagej.net/software/fiji/)、[2](https://imagej.net/update-sites/)、[3](https://github.com/imagej/imagej2)。

## 四、五阶段真正可落地路线（建议，不是既成）

|阶段|应做什么|真正留证与停止条件|
|---|---|---|
|P0（最先）证据身份/格式|设计来源钉住和run/observation/review/reusable四类对象；兼容Rust单写者、SQLite、CAS，不起第二套账本；先本地证明manifest round-trip。RO-Crate是交换格式，不替代内部主账。|同版两独立源、原始byte SHA256、固定anchor；缺失/变更不静默更新；旧版保留；坏包/读失败拒写，原状态保存。|
|P1（第一批实现）离线阅读和外部人工实践|P05已有方法/结果与P16导入/导出内做专门检视；ipynb/qmd静态、.eln结构、CSV/ODS结果、SVG/PDF源及附件，统一证据包。优先eLabFTW/RSpace .eln与Quarto/Jupyter原始结果两条具体链。|只以真实内容为证、标题/摘要/输出非声明实际运行；预览不执行HTML、宏、脚本；高亮来源，输入输出SHA相符，导出重新导入读回同ID/版/锚，无丢字段。|
|P2（一个用例一个适配器）受控独立专业宿主|F17/F20/21等落到P15真实资格、P22可观察回执；先一个本机可验证开放工具，例如合成统计的测试环境，后OpenModelica/ParaView、Orange/FreeCAD等；人决定工具许可，任务进隔离runner、不改主库原件。|绝对命令/固定工具版本/明确输入输出及工作区；权限审批、预算、停止、隔离、失败、读回分别验；无工具/错误版本→未接或不可运行；禁止无人自动装依赖。|
|P3（另有授权）发布、协作和远端|OSF/Zenodo等目的地方向采用干运行草稿/本地导出；连接确认实际对象、收件人/可见范围和许可才能写；跨项目只读仍是默认。|明确同意、最小数据范围与可见性，真实目标记录ID、版本、服务回执；不能用导出成功/保留DOI当发布成功。|
|P4（AI知识复用）候选与持续验证|人将复现实验/反证/已核来源中的关键规则提成P13候选；尚未采用、尚未授权时拒新调用；P14留纠正、复测；撤权不擦合法历史、误差与适用范围。|至少一条反证/不确定性和适用对象，独立审阅；保存、核验、采用、授权、调用等事件不得合并，更不能因AI生成/评分高自动成为知识。|

## 五、证据包工程契约（建议名，非仓库既有实现）

不要只收一张成品截图。建议包结构 `ro-crate-metadata.json`（约定可校验的规范/profile）+ `manifest.json`（AAOS自有版本和hash完整性；先明确JSON规范）+ `sources/`、`methods/`、`outputs/`、`receipts/`，按需 `review/`。文件关系采用可追踪标识，尽量在内部CAS只保一份物理对象；包里才导出所需的合法副本或明确的外部引用。**字段建议**：

- `manifestVersion, bundleId, canonicalLibraryId, projectId, roleId, studyId, authorId, createdAt, parentBundleId`。字段必须由实际对象提供，不用默认身份补写；旧无归属数据只读待认领，不自动分给当前用户。
- `sourcePins[]: {sourceId, docId, versionId, anchorType, anchorValue, contentSha256, snapshotId, kind, origin, independence, accessState, license}`。来自不同来源的证据才称双独立来源；同文#2/#4不同时间须区别，固定版失效不可引用成“当前已核”。报告不暴露真实凭据。
- `methodRevision: {question, hypothesis, alternative, protocol, exclusionRule, algorithm, settings, parameters[{name,value,unit}], initialConditions, randomSeedOrUnknown, expectedTolerance, toolId, toolVersion, environmentLockDigest, inputDigests[]}`；未提供时显式未知，不填“0”伪值。
- `attempt: {attemptId, scope, startedAt, completedAt, approvedJob, runtimeVersion, operation, resultClass, exitStatus, inputs, outputs, stdoutRef, stderrRef, warnings, hashes}`；分开草稿/候选/进行/中断/失败/已存结果/可复验；工具回执≠学术核证。失败保日志；不能在写入回读不确定时称原状态未变。
- `review: {decision, author, comparedRunIds, sourceVerification[], discrepancy, uncertainty, rubricRevision, status, reviewedAt}`；复现实验需另一个attempt；独立观测/解释/再现不是一回事。测量/参数/单位和版本不可省略。无权或原文不可读保旧判断历史与现在失效状态。
- `reuse: {candidateId, sourceBundleId, sourcePinIds, proposalVersion, permissionScope, adoptionState, grantState, expiryOrNone, revocation, actualUseReceipts[], resultReview}`；分对象、版本、工作区、用途与主体。不得因研究确认自动授权AI。

**显示/运行两级安全门**：读取包先检查类型、成员相对路径、压缩实际字节、重复条目/冲突、文件大小、声明schema/context、自有manifest哈希、未知字段；外部远程资源保持引用，禁自动解析请求/宏/JS/脚本/FMUs。保存由Core唯一写者进行原子事务，实际回读先确认精确字节及scope，主库坏包与空库分离；故障进入隔离/明确恢复，禁止普通保存覆盖待核历史。仅已批准、受限工作区/预算/环境、无默认网络和凭据的独立授权宿主可以执行，用户实际确认启动；退出后收白名单输出，验证体积、身份和SHA。外部报告默认只读净化预览，不借网页外壳执行不信任内容。用户真实数据不在原型fixture内。

## 六、七职业建议真实复验，用例必须落回现有界面

|职业|既有工作入口|合成用例及菜单/组件建议|必须可独立验证的结果|
|---|---|---|---|
|学生|P07课程/互动→P11复述|固定V1合成潮汐数据，阅读→审核slider→对比两个参数/单位→答题；只有真实保存的课件|两次参数不同、输出来自对应输入；原V1答题不串V2或其他角色；示例不当成绩|
|行业从业者|P08需求→P09表达→P10交付→P12反馈|外部Orange分析客户合成样表；可选业务假设/范围、选择流程文件与固定数据、结果图和表|精确输入/导出、筛选后的真实行ID；流程与数据分离；原版与采用理由|
|专家|P05假设与方法/证据对照|设备校准三次合成值；ELN附件与独立测量记录；来源、误差、单位和疑点检视|原件完整、校准条件/重复测量明确；人工签字不是机器自报；材料失效不能显示当前复核完成|
|学者|P05文献与批注/证据对照|ResearchSpace思想：两条独立器物目录、年代差、谱系关联；双源固定并列、提出替代解释|不能对同一来源重复计“双源”；复查到对应版本/锚；结论修订保留旧稿；不强判未决|
|科学家|P05方法/结果→P16证据包|合成潮位表统计/同输入两次Jupyter/Quarto运行；方法→参数→输出曲线/实际表→人判断|代码与工具版本、输入哈希、重复attempt、数值容差、完整报告及误差、失败状态；禁止把单次运行标可复验|
|工程师|P05仿真与对比→P10交付/P20历史|独立OpenModelica非安全关键简易热响应或FreeCAD合成桌面样块；同屏参数、尺度/结果、工具输出|单位、初值、算法/版本、输入输出可复查；与公式/目标尺寸对照；旧版结果不被新版覆盖；不是工程安全认证|
|设计师|P09表达→P10交付→P12反馈/P21|真实SVG文本/路径、导出PDF/PNG；或合成Blender静物，A/B方案视觉有目标条件，来源和许可明确|源可编辑、图层与实际导出不同类型、字体/颜色/尺寸参数真实、V1/V2同屏比较；旧素材/评审可追踪|

这些场景只增加既有对象上的真实操作和检查，不为七职业各做一套导航皮肤。不通过复现门不可放出正式功能 badge，后续也不以统一平均分掩盖个别专业任务失败。

## 七、最小验收任务清单（优先级：真实对象 > 数据证据 > 正常界面 > 美术）

1. **受控合成输入**：两个资料V1（含重复字幕不同锚或同名ODS不同位置），同工作区和跨角色/项目切换，正确读回；拒错误source/doc/version/anchor/hash、读失败与空库不混；保原固定读位和原入口焦点。
2. **保存与恢复**：方法草案→冻结→输出导入→人工判断→正式保存，直接冷启；插拔式模拟失败、写失败/回读不等/恢复未知时不能报成功，也不能覆盖旧历史；成功仅在精确读回。
3. **证据交换包**：不同真实输出+原始工具文件，CRC/SHA和来源关系可查；同版自生成→读取全还原，未知字段明示；缺/坏/非法来源拒写；可见性及许可必要字段不可静默默认。
4. **独立运行与复现**：明确手段/参数/版本/env、独立结果/退出/日志；本纯合成fixture验证数值表与图一致，容差规则显式；无工具/取消/越权、未授权仅候选→拒跑；不为商业界面而伪造已运行。
5. **权限与复用**：审阅来源固定→人工采用→单独授权→仅授权对象实际使用；跨scope切换不泄露旧预览/课程回答；撤回拒新调用可见合法历史；失效修订需新固定来源，旧结论不可被自动更新。
6. **视觉与可及性**：原正式5业务+协作只读+独立设置，统一玻璃外壳，内容是足量清晰的真实工作面；读/方法/参数/结果或证据侧检视须分别承载任务。1536×840/1920×1080白黑真实顶层验，窗口真实分配，不靠固定尺度、嵌套滚条、缩字或叠层遮挡。图表单位、轴/图例、异常与来源可辨；键盘可达、减少动态/透明后不丢状态；同文不混锚、三级回原焦点、角色/项目隔离。业务真实性独立验证，视觉评分不替代功能。
7. **证据强度**：官方文档仅“上游有此机制”，AAOS源合同仅“入口/登记实际存在”，真实本机集成仅以固定版本操作、原件、测试回执、截图在案为准。上面24条均未取得新增AAOS可执行资格；不把未来规划、文档、代码痕迹或自报通过当业务实现。

**实施边界：** 本轮是决策依据而非PR。建议先批准证据契约与两条离线样本，再按独立真实任务验证是否接工具；不需要重装全栈/注册更多账号/新增依赖或付费。若某专业工具无法合法低风险接入，保用户现有工具、人工证据交换和明确待接状态即可。

