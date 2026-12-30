# 文档职责与权威导航

[PROJECT_CURRENT薄入口](../PROJECT_CURRENT.md)为根README/AGENTS的第一跳；[统一归档对账](../workspace/intake/20261101-project-archiving-reconciliation/README.md)记录SUP-032及后继仓库内独立保全，[LOCAL-SOURCES](../workspace/intake/20261101-project-archiving-reconciliation/LOCAL-SOURCES.json)以本仓相对路径读取原件，外部目录仅溯源。产品定义/控制/进度仍沿下表现有唯一源，根入口不产生第二权威。

**首要总入口：[根项目总纲](../AUTHORITY.md#0-当前定位定义与最近决定)**；最近对话/任务包/原话与选定规范的集中映射见[2026-11-01来源总对照](history/owner-dialogue-20261101-current-goals/README.md)及其[清单](history/owner-dialogue-20261101-current-goals/MANIFEST.json)。本页与根入口路由同一产品身份、唯一闭环和活动指针，不再新增定义。

现行定位及闭环目标按[Owner选择新任务包](../workspace/intake/20261101-positioning-loop-update/README.md)和`SUP-030`，AI侧按[任意领域工作内容转知识澄清](../workspace/intake/20261101-ai-knowledge-conversion/README.md)及`SUP-031`：产品身份V2.3、同路径唯一闭环V3；X1—X8映射原CL/J。SUP-029继续规定来源用途；界面版本仅由[唯一 UI 设计入口](current/AAOS-UI-AUTHORITY.json)（SUP-044）选定。四库顺序沿用[SUP-041](current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-four-libraries-20261219)，现行导航与业务归属按[SUP-053](current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-ui-placement-20261229)。

来源用途继续按[Owner决定第二十四节](current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#二十四多源检索辅助纠错与成熟方案优先2026-10-26)及 `SUP-029`，定位目标按第二十五/二十六节及 `SUP-030/031`。定位读[产品身份](truth/PRODUCT_IDENTITY_V2.md)，内容规则读[项目合同 content_policy](../PROJECT_CONTRACT.yaml)及[配置索引](CONFIGURATION_AUTHORITY_INDEX.md)；这里的文档权威用于解决规则引用，不代表资料内容有唯一事实权威。

本页只回答“该读哪个规范源”，不复制进度、运行观察或完成结论。换会话先读[根入口](../AUTHORITY.md)、[执行规则](../AGENTS.md)，再按[活动指针的 continuation_context](current/AAOS-ACTIVE-EXECUTION.json)接续。用户当前明确决定与已登记替代关系优先；历史任务包、交接和回执保留各自适用时点与证据身份。

| 职责 | 规范入口 | 使用边界 |
| --- | --- | --- |
| 合流后的定向修复、云端保全与剩余门禁 | [SUP-054](current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-final-integration-20261230) 与[活动指针](current/AAOS-ACTIVE-EXECUTION.json) | 按阶段接续，实际进度只写唯一执行记录。[SUP-045](current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-two-lane-delivery-20261225) 和 [12-27 分线决定](current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-dot-frontend-isolation-20261227) 仅供追溯，旧分工、分支顺序和授权均已失效。 |
| 所有 UI 设计、修改与对版 | [唯一界面版本](current/AAOS-UI-AUTHORITY.json) | SUP-044 指定唯一正式 React 源与精确视觉输入，[最终视觉目录](current/AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json)为当前视觉索引子清单。按 SUP-053 沿用[共用工作区与渐进披露的设计依据](current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-shared-shell-and-inspector-20261226)，旧版仅按[历史恢复清单](history/20261225-sideglass-supersession/README.md)读取。从仓库根运行 `python -B -I -S -X utf8 scripts/maintenance/verify_ui_authority.py` 核对版本。 |
| 产品能力分组与现阶段验收范围 | [能力蓝图](current/AAOS-CAPABILITY-BLUEPRINT.md) | 按场景分组导航，人的学习、AI 学习和共用底座分开核证；不覆盖正式定义、当前授权、进度账或原证据。 |
| 535 条能力/界面注册、未来扩展槽、83 项组件采用、上游融合差距与 2026-12-27 开放缺口 | [535 能力接口映射](current/AAOS-CAPABILITY-INTERFACE-MAP.md)、[未来扩展槽合同](current/AAOS-FUTURE-EXTENSION-SLOTS.md)、[组件采用](current/AAOS-COMPONENT-ADOPTION.md)、[上游融合差距](current/AAOS-UPSTREAM-FUSION-GAPS.md)、[开放缺口](current/AAOS-OPEN-GAPS-20261227.md)、[历史交接 2026-12-27](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/5d9c5d88d2575825c46e3faafa262355d3621783/docs/current/AAOS-FRONTEND-HANDOFF-20261227.md) | 来源为 placement、代码注册表与既有台账，不新增能力 ID、菜单、运行资格或发布许可。现行接口见[合流接线说明](current/AAOS-BACKEND-A-WIRING-HANDOFF.md)，叶级资格与实际进度见唯一执行记录。旧交接保留当时证据，不再分线执行。 |
| 2026-12-27 后端能力、未来槽及互通的可核契约覆盖 | [535 后端能力合同](current/AAOS-BACKEND-CAPABILITY-CONTRACT.md)（[CSV](current/AAOS-BACKEND-CAPABILITY-CONTRACT.csv)／[JSON](current/AAOS-BACKEND-CAPABILITY-CONTRACT.json)）、[26 未来槽后端合同](current/AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.md)（[JSON](current/AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.json)）、[185 互通状态](current/AAOS-INTEROP-STATUS-20261227.md)（[CSV](current/AAOS-INTEROP-STATUS-20261227.csv)） | 日期覆盖仅补充上述既有 ID 的后端实现、权限、拒绝行为与证据定位；535 定义及 26 槽合同仍沿原唯一入口，覆盖不是新能力、运行授权、外部模型／原生验收或 E4 升级，实际实施状态仍归唯一执行记录。 |
| 活跃范围、任务来源与接续顺序 | [活动指针](current/AAOS-ACTIVE-EXECUTION.json) | 由指针选择当前任务包及覆盖合同；不从文件日期或旧 COMPLETE 推断当前队列。 |
| 2026-12-25全球对标、未来能力和已有业务增强的来源 | [日期研究档案](../reports/history/aaos-research-20261225/README.md) | 132 条记录含交叉，保留公开审查及源与派生摘要。研究登记不证明运行能力，执行范围只认 SUP-054。 |
| 闭环／最快最短完整闭环的含义 | [唯一闭环定义](truth/CLOSED_LOOP_DEFINITION.md) | 人类链、AI链与两侧授权知识连接，以及有限首版、兼容、免费检索、模型双通道和同候选验收的Owner规范；原始跨软件会话外置，不另设进度。 |
| 软件／版本／特色／方向验收矩阵 | [CL-04/J3现行矩阵](current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json)、[新包来源绑定](../workspace/intake/20261101-positioning-loop-update/SOURCE-BINDING.json) | 既有35平台种子与新包37平台覆盖表按原身份对照，不互相冒充。官方文档、AAOS自造材料、本地消费者、外部往返分别记账，UNKNOWN不升级为支持；实际进度仍归唯一执行记录。 |
| Stitch 分片的历史执行来源 | [执行分片覆盖](current/AAOS-FRONTEND-FIRST-EXECUTION-OVERLAY-20261019.md) | UI-P/BE-P 保留 SUP-037/041/042 的历史映射。现行视觉沿 SUP-044，业务归位沿 SUP-053，执行沿 SUP-054。原型不证明运行资格。实际进度仍只在下一行所指记录。 |
| 实际实施进度与验收证据 | [唯一 UI 执行记录](current/AAOS-UI-FIRST-EXECUTION-20261009.md) | 回执只证明其绑定源码、对象和环境；规划包中的 NOT_EXECUTED 不回填为运行结果。 |
| 当前交接与未完成事项 | [接手入口](current/AAOS-AGENT-HANDOFF-CURRENT.md)、[来源待办索引](current/AAOS-EXECUTION-BACKLOG-20261018.json) | 交接与待办用于续接，实际进度仍归唯一执行记录。 |
| Owner 决定、范围与替代关系 | [当前决定](current/AAOS-OSS-INTEGRATION-DECISION-20261019.md)、[替代账本](../DECISION_SUPERSESSION_LEDGER.yaml)、[稳定真相](truth/README.md) | 决定出处与历史摘录由历史入口导航；实现证据不能取消已批准目标。 |
| 历史首版、Stitch 能力启动台与玻璃／标准图标 | [决定十九／二十节](current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#十九首个可用版本核心收敛与能力启动台2026-10-22)、[本轮归档](history/owner-dialogue-20261022-desktop-launcher/README.md) | 保留原设计参考和实装证据。当前界面由 SUP-044 选定。 |
| 2026-10-23 完整交接与原始上下文边界 | [冻结完整交接](history/owner-dialogue-20261023-thread-handoff/README.md)、[来源清单](history/owner-dialogue-20261023-thread-handoff/MANIFEST.json)、[AI上下文边界](current/AAOS-AI-CONTEXT-BOUNDARY-20261023.md) | 冻结交接必须完整读；仅交接是该回合身份，后继执行由当前Owner决定及指针控制。候选接口不等于外部连接或AI全链完成。 |
| 冻结Owner对话来源 | [39主题摘录与映射](history/owner-dialogue-20261019/README.md) | 冻结原件不改写；迁移引用由现行manifest按字节身份解释，维护校验入口为`scripts/maintenance/verify_owner_dialogue.py`。 |
| 产品原则与任务合同 | [项目合同](../PROJECT_CONTRACT.yaml)、[当前任务包](taskpacks/aaos-ui-first-20261009/TASKPACK.md)；继承／覆盖合同：[后端合同（2026-12-26 已归档）](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/authority/taskpack-20261013-backend-host/TASKS.json)、[前端合同（2026-12-26 已归档）](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/authority/taskpack-20261013-frontend-ui/01-Frontend-UI/TASKS.json) | 具体激活范围读活动指针；不可变任务包是合同来源，不是第二份实时进度。 |
| 协议、生成物与源码验证入口 | [协议 Schema](../packages/contracts/)、[生成器](../scripts/contracts/)、[契约测试](../tests/)、[Rust Core](../crates/)、[正式前端](../frontend/)、[正式宿主](../src-tauri/) | Schema、实现与行为回归分别核对；仅有声明或生成 DTO 不代表真实消费者已接通。 |
| 原始资料与来源 manifest | [资料索引](../AAOS-资料索引.md)、[输入来源登记](current/AAOS-INPUT-SOURCES-20261006.json)、[原始资料清单](history/record-archive-20261009/MANIFEST.json) | 按登记路径和 SHA 查原件；索引不是跨项目或私人资料访问授权。 |
| 十月以前公开过程记录 | [首批恢复映射](history/2026-11-01-preoct-archive/MANIFEST.json)、[第二批恢复映射](history/2026-11-01-preoct-archive-batch2/MANIFEST.json)、[第三批恢复映射](history/2026-11-01-preoct-archive-batch3/MANIFEST.json) | 默认搜索不展开历史树；按需读取已验证的ZIP成员，同时保留原冻结清单的长度/SHA约束。现行合同、原始输入和程序依赖不按日期误删。 |
| 共享库、工具、模型与本机资源 | [共享资源路径索引](SHARED_RESOURCE_PATH_INDEX.md)、[依赖声明](../config/environment/capability-requirements.yaml)、[资源观察](../config/environment/external-resources-index.json) | 登记不等于安装、可执行或可用；版本、权限及运行状态须现场核实，不猜外置根。 |
| 验证规则与交付边界 | [验证策略](VERIFICATION_POLICY.md)、[Gate 登记](../.worklab/gate-registry.v1.yaml)、[路径风险映射](../.worklab/project-validation.v1.yaml)、[运行与交付导航](RUNTIME_DELIVERY_AUTHORITY_INDEX.md) | 区分结构检查、本地测试、exact-SHA CI、原生运行和 Owner 验收；PASS 不自动授予发布或 Green 替换权限。 |
| 配置与语言边界 | [配置权威](CONFIGURATION_AUTHORITY_INDEX.md)、[语言边界](LANGUAGE_BOUNDARY_AUTHORITY_INDEX.md) | 配置各归其唯一源；不把历史实现语言或供体位置当正式宿主。 |
| 目录、路径身份与归属 | [目录权威](DIRECTORY_AUTHORITY_INDEX.md)、[目录登记](../DIRECTORY_AUTHORITY.yaml)、[旧路径路由](current/AAOS-AUTHORITY-ROUTES.json) | 旧路径按登记解析；别名不产生第二份可变原件，也不改变资源归属。 |
| 规则入口去重的冻结副本与映射 | [修复归档](history/rules-entry-repair-20261023/README.md) | 只解释本次入口精简和原文字节保全，不是第二份运行状态或进度。 |
| 历史报告、旧 current、旧规划与冻结证据 | [统一历史入口](history/README.md)、[本轮迁移清单](history/repository-consolidation-20261019/MANIFEST.json) | 原路径、归档路径与字节身份由清单核对；历史原文中的相对链接按原位置解释，不在旧位置重建副本。 |

仍适用的继承约束可从 [M0 方向覆盖](history/repository-consolidation-20261019/current/M0-DIRECTION-OVERRIDE-20260920.md)与 [R6 合同的 Release 全面冻结章节](authority/taskpack-0919-r6/TASKPACK.md#2-release-全面冻结)查证。它们保留适用的保存原则、单一正典写者、证据和发布边界；旧整包执行顺序不作为当前队列。后继决定的适用范围由活动指针和替代账本判断。

历史观察、旧 latest 段落和本轮迁移前的导航原件统一保存在上述历史体系；本页不据其声明当前 SHA、CI、模型、依赖或运行状态。
