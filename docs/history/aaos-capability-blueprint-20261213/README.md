# 能力分类与旧蓝图的对应关系

2026-12-17 按本地交付要求，采用 AAOS 分支 integration/aaos-governance-20261214 中 17adaf78 的 15 个领域与 186 行对照。该提交提供分类材料。现行工作区名称和本期范围按 12 月 17 日要求校正，原始记录及其当时的称谓保留。

[现行能力蓝图](../../current/AAOS-CAPABILITY-BLUEPRINT.md)接替旧蓝图的导航作用。[旧项目蓝图](../repository-consolidation-20261019/legacy-docs/FUTURE_EXECUTION_BLUEPRINT.md)保留历史链接。旧任务的原文、进度和授权分别回到原始来源、[唯一执行记录](../../current/AAOS-UI-FIRST-EXECUTION-20261009.md)和[活动指针](../../current/AAOS-ACTIVE-EXECUTION.json)。

| 原始索引 | 可回查内容 |
| --- | --- |
| [186 项承接快照](../../../workspace/intake/20261030-r6-external-practice-boundary-review/BINDING-186-6d556c48.csv) | 原编号、原文、静态引用及当时分期 |
| [22 项历史职责](../ui-design-increment-20261009/sources/zip-members/02_旧22页新入口与职责映射.csv) | 旧页面职责和合并去向 |
| [现有覆盖映射](../../../reports/AAOS-AUDIT-20261112-COVERAGE.csv) | CAP、PAGE、CL、J、X 对应的历史证据层级 |
| [来源绑定](../../../workspace/intake/20261101-positioning-loop-update/SOURCE-BINDING.json) | 归档和成员摘要，忽略区原件须另核 |
| [原覆盖矩阵](../../current/AAOS-COVERAGE-MATRIX-20261006.md) | 早期规划的来源 |
| [整理前根说明](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/e094837ab0932e307e08843b32dc5446abbe0a7c/README.md) | 旧首页的功能介绍、历史称谓和待完成列表 |

## AIGC 来源对照

2026-12-17 依据 Owner 补充要求核对《AIGC技术债务清理与实操.xlsx》。Sheet1 标称 A1:H23，有值范围 A1:H22，第 1 行是表头。21 条中 3 条对应[增强与扩展池](../../current/AAOS-CAPABILITY-BLUEPRINT.md#增强与扩展池)的两个候选，另 18 条不纳入。表内没有上游链接，外部项目名称及许可证需独立核对。

原件 SHA-256 `74250c6b5c224bf29903d0d6e9c6c761bce7bc1b0fc90948b74f85596943be0e`。以下按工作表行号定位，序号见原 A 列。

| 行号 | 主题 | 处置 | 依据 |
| --- | --- | --- | --- |
| 2 | 旧工程技术债梳理 | 不纳入 · 非 AAOS 范围 | 项目维护方法，不提供资料、核验或学习适配。 |
| 3 | 存量代码重构实操 | 不纳入 · 非 AAOS 范围 | 代码改造流程，不能直接复用为课程或知识资产。 |
| 4 | 企业智能体部署 | 不纳入 · 非 AAOS 范围 | 企业审批与运维超出个人知识系统范围。 |
| 5 | 第三方账号注册 | 不纳入 · 非 AAOS 范围 | 账号与身份核验流程与知识处理无关。 |
| 6 | 短片赛事 | 不纳入 · 非 AAOS 范围 | 赛事投稿与评奖属于外部创作。 |
| 7 | 化学互动教材 | 外部课件候选 | 仅评估教学演示、练习和反馈。缺原始课包及素材授权。 |
| 8 | 作品集建站 | 不纳入 · 非 AAOS 范围 | 交付目标是个人网站。 |
| 9 | 离线科普网页 | 外部课件候选 | 与第 7 行共用一个候选。独立 HTML 缺适配及授权证据。 |
| 10 | 独立游戏制作 | 不纳入 · 非 AAOS 范围 | 游戏制作和发行属于外部业务。 |
| 11 | 并行代理设置 | 不纳入 · 非 AAOS 范围 | 宿主配置不属于 AAOS 功能，表内步骤不构成操作授权。 |
| 12 | 智能体团队搭建 | 不纳入 · 非 AAOS 范围 | 通用任务编排超出知识复用范围。 |
| 13 | OpenMausBot | 不纳入 · 非 AAOS 范围 | 通用机器人和云桌面不参与本地知识处理。 |
| 14 | 宣传片创作经验 | 不纳入 · 非 AAOS 范围 | 镜头制作与审片属于外部创作。 |
| 15 | ComfyUI 导演台（Owner 称 ComfyDirector） | 不纳入 · 非 AAOS 范围 | 分镜和时间线制作属于外部创作。表中无仓库链接。 |
| 16 | 多 Agent 工作监控 | 不纳入 · 非 AAOS 范围 | 排查代理通信与追踪会话属于开发工具。 |
| 17 | Forma（Sculta） | 不纳入 · 非 AAOS 范围 | 几何建模和工程出图属于外部制作。 |
| 18 | 演示文稿制作技能 | 不纳入 · 非 AAOS 范围 | 付费排版工具未说明能补足课件导入或反馈缺口。 |
| 19 | TALOSbrain | 交互参考与互通候选 | 仅参考分诊交互，后续评估 Obsidian 只读导入与回链。 |
| 20 | 视频制作经验 | 不纳入 · 非 AAOS 范围 | 生成和补拍视频属于外部创作。 |
| 21 | 宣传片渲染 | 不纳入 · 非 AAOS 范围 | 脚本、镜头和渲染属于外部制作。 |
| 22 | 外部创作接单 | 不纳入 · 非 AAOS 范围 | 商业交付案例未提供可复用课件或适配器。 |
