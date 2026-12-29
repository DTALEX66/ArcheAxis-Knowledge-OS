# AAOS 当前状态与执行入口

**当前开发入口**为 `integration/aaos-current`。本轮仅在 `work/aaos-final-20261229` [核验 A/B 独立合流候选](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#joint-qualification-20261229)。先核远端提交，再按[本轮范围](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-joint-qualification-20261229)继续。保留已合入的 DOT 桌面和手机源码。主线、历史归档与分支退役条件见[云端仓库治理](docs/current/AAOS-CLOUD-REPOSITORY.md)。

[2026-12-28 19:00 当日及前序对话复核](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#owner-audit-reconciliation-20261228)区分已实证、候选与待验，不替代正式门禁。

文档身份按[权威路由登记](docs/current/AAOS-AUTHORITY-ROUTES.json)核对。

入口角色：navigation-only。项目身份：**ArcheAxis-Knowledge-OS（AAOS／星环知识系统）**。本地优先的个人知识、研究与 Human–AI 双向学习工作台；项目行为、两条学习链和完成标准分别沿下表的唯一规范读取。

**历史 0.6.14 源码恢复与修复（不更新实际版本号）**｜从[当前主线、冻结身份及未过门禁](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227)核对证据。候选的运行资格按同一提交单独验证。

**2026-12-27 DOT 独立前端接续**｜[当前候选、真实证据与未过门禁](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#dot-frontend-current-20261227)。此候选未替换 main；DSH 已由 Owner 暂停。最新完整交付与三分支收仓目标（待完成）见 [12-27 后继决定](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-dot-frontend-isolation-20261227)，不可把局部前端候选当发布或删除许可。 [移动端桌面派生当前范围](docs/current/AAOS-MOBILE-ASSET-CONTRACT.md#最新-owner-决定2026-12-27-1525-北京时间)。

**2026-12-28 18:51 Owner 版本与发布边界**｜未来产品从 V0.1 规划；本轮不发布、不改实际版本号、不建发布标签。内部取证轮次只有审计身份。详见[当日决定](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-version-and-no-release-20261228)。

**用户自主工作流**｜[产品身份最新 Owner 决定](docs/truth/PRODUCT_IDENTITY_V2.md#owner-user-directed-workflow-20261227)；[完整闭环是产品验收、不是用户必经流程](docs/truth/CLOSED_LOOP_DEFINITION.md#owner-optional-workflow-20261227)。

**重开会话**｜打开[当前交接与可复制提示词](docs/current/AAOS-AGENT-HANDOFF-CURRENT.md#new-chat-prompt)，随后按[闭环对账与接续动作](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)继续。

| 要找的内容 | 从这里进入 |
| --- | --- |
| 最新规划、前后端分工、视觉与扩展合同、目录/归档及最终主线晋升条件 | [SUP-045 双线实施与合流](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-two-lane-delivery-20261225)；现行 SUP-044 视觉与原 V3 闭环保留。[132记录对标与未来26项报告](reports/history/aaos-research-20261225/README.md)；研究不是运行回执。新旧范围以活动指针为准。 |
| 实现方法 | [成熟开源方案优先与自研例外](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-reuse-first-20261225)，沿 SUP-045 执行，资格仍按既有登记与验收。 |
| 云端接手和历史恢复 | [云端仓库治理](docs/current/AAOS-CLOUD-REPOSITORY.md)；[历史集成候选登记](docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md)。`integration/aaos-current` 为当前唯一开发、接手和重新检出入口；`main` 为受保护旧冻结主线，`release/aaos-authority-20261226` 为历史冻结身份；旧开发线与历史索引只供追溯。 |
| 2026-12-26 最终治理与权威换代 | [治理记录、冻结身份、归档恢复、目录/供应链修复与同版验证](docs/current/AAOS-REPOSITORY-GOVERNANCE-20261226.md)。候选以 `0c23b377` 为基线，修复 39 项目录规范、33 项 SBOM、39 条分类与 14 项架构门问题；记录当时的通过项和失败项后正常快进 `main`，旧本地库按四道硬门退役。实际验收计数只在唯一执行记录与冻结标签。 |
| 窗口验收 | [SUP-049](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-desktop-correction-20261228) 优先于 SUP-048 的窗口条款，保留 P23 和原四库。按 [SUP-043](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-window-acceptance-20261221) 主验默认非最大化 1280×800 和全屏 1920×1080。P03/P05 本轮另复核 1600×900。七项一级导航单行，最大化与还原按操作核验。[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json) · [验收表](docs/current/AAOS-PERSONAL-RESOURCES-20261228.md#desktop-review-sup049)。 |
| 总库规模和能力复核 | [SUP-050](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-resource-scale-20261228)；[混合资源规模与能力重新落位](docs/current/AAOS-PERSONAL-RESOURCES-20261228.md#mixed-resource-scale-sup050)。四库不变，P23 负责共性管理，逐项复核主责/展示/精确直达及验证资格。 |
| 玻璃材质精修 | [SUP-051](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-glass-polish-20261228)：细边缘、毛玻璃漫反射、柔和层次与真实可读，保两种主题同布局，不再重做。 |
| 界面原稿、源码、归档与变更 | [唯一 UI 设计入口](docs/current/AAOS-UI-AUTHORITY.json)（SUP-044）。从正式 React 入口与[精确视觉源清单](docs/current/AAOS-VISUAL-SOURCE-INDEX.json)接续；旧离线原型只作历史复原。后续 UI 调整先核对该登记，并按[全界面共享壳与渐进披露（§40.7）](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-shared-shell-and-inspector-20261226)。 |
| 项目定位、现行决定和优先关系 | [项目总纲第 0 节](AUTHORITY.md#0-当前定位定义与最近决定)、[产品身份 V2.3](docs/truth/PRODUCT_IDENTITY_V2.md) |
| 现行能力蓝图与验收范围 | [能力蓝图](docs/current/AAOS-CAPABILITY-BLUEPRINT.md)、[增强与扩展池](docs/current/AAOS-CAPABILITY-BLUEPRINT.md#增强与扩展池)、[上游与现有入口](docs/current/AAOS-CAPABILITY-BLUEPRINT.md#上游与现有入口)、[吸收登记](docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml)。按 SUP-045 分阶段修复、增强及逐项验证；未来登记非运行许可。 |
| 合流接口与七项导航 | [接线合同](docs/current/AAOS-BACKEND-A-WIRING-HANDOFF.md)与[逐项对账](docs/current/AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv)取自正式注册和桥接代码。协作是全局工具，设置单列。接口覆盖和运行资格分别核验。 |
| 535 条能力/界面注册、未来扩展槽、83 项组件采用、上游融合差距与开放缺口 | [535 能力接口映射](docs/current/AAOS-CAPABILITY-INTERFACE-MAP.md)（[CSV](docs/current/AAOS-CAPABILITY-INTERFACE-MAP.csv)）、[未来扩展槽合同](docs/current/AAOS-FUTURE-EXTENSION-SLOTS.md)、[组件采用](docs/current/AAOS-COMPONENT-ADOPTION.md)、[上游融合差距](docs/current/AAOS-UPSTREAM-FUSION-GAPS.md)、[开放缺口 2026-12-27](docs/current/AAOS-OPEN-GAPS-20261227.md)、[前端交接 2026-12-27](docs/current/AAOS-FRONTEND-HANDOFF-20261227.md) | 由 placement、代码注册表与台账派生的投影；不新增能力 ID、菜单或运行授权。535 叶级资格仍为 0，`RUNTIME_VERIFIED` 仅 22 个页面职责的页面级限定回执；83 项无完整融合；26 未来项未接入；研究/来源登记不等于集成。前端交接已冻结，DOT 独占 UI；实际进度仍只写唯一执行记录。 |
| 闭环范围和完成标准 | [唯一闭环 V3](docs/truth/CLOSED_LOOP_DEFINITION.md) |
| 当前执行范围、优先级和授权 | [活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)中 `owner_scope_current` 选中的决定和执行控制；本机存在较新的未提交记录时与云端 Git 摘要分开 |
| 已验、部分通过与待验 | [唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)的回执与候选身份 |
| 为何作出这些决定 | [过程时间线](docs/current/AAOS-AGENT-HANDOFF-CURRENT.md#project-timeline)、[Owner 决定](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md)、[替代账本](DECISION_SUPERSESSION_LEDGER.yaml) |
| 旧包、历史对话摘录与原件 | [2026-11-01 来源对照](docs/history/owner-dialogue-20261101-current-goals/README.md)、[统一归档对账](workspace/intake/20261101-project-archiving-reconciliation/README.md)、[本地资料索引](AAOS-资料索引.md) |

[AGENTS.md](AGENTS.md)说明日常执行、验证和安全边界。实际进度只在执行记录更新。
