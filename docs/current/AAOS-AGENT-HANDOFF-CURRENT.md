# AAOS 新会话交接

> 从 `integration/aaos-current` 继续。先读[集成恢复与同源联调](AAOS-UI-FIRST-EXECUTION-20261009.md#integration-recovery-20261228)和[活动指针](AAOS-ACTIVE-EXECUTION.json)。已合入的 [DOT 双端前端](AAOS-UI-FIRST-EXECUTION-20261009.md#dot-frontend-current-20261227)保留，旧资料只供追溯。

> [云端仓库治理](AAOS-CLOUD-REPOSITORY.md)登记开发、主线和归档的不同用途。[12 月 27 日后继决定](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-dot-frontend-isolation-20261227)规定晋升与收仓条件。以下交接保留当时的证据身份和授权范围。

2026-12-21 的云端 DOT 交接见[分支、复原命令、对话决定及待办](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/handoff/20261221-dot/README.md)，再对照[接续回执](AAOS-UI-FIRST-EXECUTION-20261009.md#dot-handoff-1221)。上述 12-21 交接仅供历史溯源；当前采用 SUP-044，手机线独立。

2026-12-21 按新指令恢复本机源码、接入及隔离合成验证。当前范围见[活动指针](AAOS-ACTIVE-EXECUTION.json)，结果见[本机联调](AAOS-UI-FIRST-EXECUTION-20261009.md#tide-local-1221)。下列暂停记录和一次性授权只描述当时的决定。

<a id="ui-authority-1221"></a>
**UI 接续**　[唯一 UI 设计入口](AAOS-UI-AUTHORITY.json)（SUP-044）指向正式 React 源及[精确 Sideglass 视觉源清单](AAOS-VISUAL-SOURCE-INDEX.json)。后续 UI 只从这版接续。下列旧候选和旧授权只用于追溯。先前暂停的本机工作按上方范围恢复。

从 [PROJECT_CURRENT.md](../../PROJECT_CURRENT.md) 进入。现行目标和范围读 [AUTHORITY 第 0 节](../../AUTHORITY.md#0-当前定位定义与最近决定)、[唯一闭环 V3](../truth/CLOSED_LOOP_DEFINITION.md)和[活动指针](AAOS-ACTIVE-EXECUTION.json)。本页提供接手路径；下方进度表是 2026-12-05 接续快照，不等于今天的候选状态。实际进展、通过条件及失败回执查[唯一执行记录的当前入口](AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)。

历史 Orbit 对账查[12 月 17 日的范围与签收边界](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-orbit-v31-20261217)和[当前候选对账](AAOS-UI-FIRST-EXECUTION-20261009.md#aaos-win-close-1217)。对新候选按实际源码、制品与操作分别验收。

<a id="learning-pause-1220"></a>

### 2026-12-20 学习库第六版收尾后暂停

**此轮收尾为 PAUSED_BY_OWNER。** [活动指针](AAOS-ACTIVE-EXECUTION.json) 保留 `execution_control.owner_pause_learning_20261220`。本次只收尾、保全并向同一工作分支交付已核对的项目文件。下方早先的恢复指令和“下一步”保留作历史，收到这份交接、发现旧任务或看到 Git 更新都不恢复执行。

1. **先分清三份内容。** 分支 `codex/aaos-orbit-v31-win-local` 从 `d743726d` 继续。提交 `35004b5863d94adab7598b62c25fbcb9235756e1` 保存第六版实装时的产品源码。实际构建来自当时的本机工作树，见[唯一执行记录 P19-114～121](AAOS-UI-FIRST-EXECUTION-20261009.md#learning-native-1220)。下一提交 `ad4af747915994a6e4d3ba097fe1ed2f4997d7aa` 只改桌面原课绑定详情的按钮间距，尚未装包。分支再往后一提交只收三份交接文档。取件以完整 SHA、输入表和制品摘要为准，版本号 0.6.14 不能区分旧 R2 与本次第六版。
2. **复核第六版实装证据。** 在当前仓库下打开 `.project-local/runs/be268a2d33/l6-native/artifacts/native-review.html`。先看作答前后和回原课，再看左右对照。左边是已安装版，右边是同一 WebView2 中临时加载的修复。原始自动验收失败、业务逐项读回、修后源码和 Owner 视觉签收各自独立。图册和同目录 `learning-native-handoff.zip` 均为本机原件，云端只交付项目改动与可复核的定位、摘要、步骤和限制。缺本机证据时标未复核。
3. **按时间找依据。** [原 30 组及历史替代](AAOS-UI-FIRST-EXECUTION-20261009.md#r19c-scope-30)保留总范围。[后续本机恢复](AAOS-UI-FIRST-EXECUTION-20261009.md#r19c-resume-1220)的 P19-101 已覆盖旧 R2 的 ODS 和旧课停点，P19-102～107 分开记录源码、真实 Core、模型与隔离实验，P19-108～113 记录失败样本和学习库定稿。第六版实装及例外仅认 P19-114～121。旧 R2 的三项失败保留，不改签。
4. **恢复后的最小动作。** 先核新的 Owner 指令、实际 HEAD、工作树、活动写入和证据。旧图册仅用于复核该次实装。需要修后安装版时，先明确新候选及授权，仅验受影响的原课详情、两种主尺寸与主题、返回、焦点和草稿。务必按标签名找学习库面板，在页面实际显示“继续作答”时从该行进入，原课内和壳外 Esc 分开取证。主样式按响应原字节验，截图附档与总回执按各自字段验。无需重复旧版已通过项。窗口范围按 SUP-043。模型由用户配置，真实库和 Green 仍有独立边界。Dot 只审计，Owner 视觉签收仍待定。
5. **避免再借用旧目录。** 旧档案只在[独立历史检出](../history/20261225-sideglass-supersession/README.md)读取，正式入口仍为当前指针。旧实装构建用 `ingest_frontend.py current` 查询，历史对象从同级 `verify_frontend.py` 按运行 ID 和相对路径读回。历史清单中的旧绝对路径保留当时来源。后续实装构建用新运行目录，验证成功再登记。切换实装档案不会改变 SUP-044 选定的界面。不要复建旧目录来迎合历史路径，也不要把旧收件 ZIP 当新版本。

<a id="aaos-r19c-pause-1220"></a>

### 2026-12-20 较早的本机接续（已由上方暂停决定替代）

Owner 在下方 R2 暂停之后曾要求“继续任务”。[恢复记录](AAOS-UI-FIRST-EXECUTION-20261009.md#r19c-resume-1220)与 `owner_resume_r19c_20261220` 说明当时范围。当前授权按上方第六版收尾决定核实。

### 2026-12-20 上传时的暂停交接

**Owner 要求本轮收尾后暂停。** 查 [当前决定](AAOS-ACTIVE-EXECUTION.json) 的 `execution_control.owner_pause_r19c_20261220`。只读接手不构成恢复。旧版“继续执行”、工具自动建议、上传成功和历史额度均不恢复任务。

1. **找版本。** 先看[本轮候选与同版验收表](AAOS-UI-FIRST-EXECUTION-20261009.md#r19c-pause-1220)。指定工作分支为 `codex/aaos-orbit-v31-win-local`，源码交付点 `ad59bd89ac09b1204605a271a98234e2fddb37d1`。实际分支尖端另含本次文档。云端只存项目文件。安装器、运行库、原始截图、样本和失败日志仅在本机保全。
2. **找断点。** [原 30 组接续表](AAOS-UI-FIRST-EXECUTION-20261009.md#r19c-scope-30)保留历史替代关系和未验项。查旧证据依次沿 [12 月 17 日](AAOS-UI-FIRST-EXECUTION-20261009.md#aaos-win-close-1217)、[12 月 18 日恢复](AAOS-UI-FIRST-EXECUTION-20261009.md#aaos-resume-1218)、[同版链路](AAOS-UI-FIRST-EXECUTION-20261009.md#aaos-chain-1218)、[前后端联调](AAOS-UI-FIRST-EXECUTION-20261009.md#aaos-core-link-1219)、[R19c 合入](AAOS-UI-FIRST-EXECUTION-20261009.md#aaos-r19c-1219)回查。旧版本结论不自动升级。
3. **找原物。** 仅在原机查 `.project-local/runs/be268a2d33/` 下 `aaos-close-1217/artifacts/` 的 `Dot.md`、`AAOS-新会话完整交接提示词-20261218.txt` 第 7–9 节，以及 `r19r-ledger/artifacts/` 的 `windows-inputs.json`、`native-first.json`、`environment-defect.json`、`native-final.json`、`R19c-R2-实机对照.html`。回执索引不等于通过。若仅从云端克隆，先标原物未核，勿拿旧包补位。
4. **找恢复顺序。** Owner 明确恢复后，先核 ODS 第二次冷启的首个异常和关闭路径。确认隔离及授权后，补旧研究 V1 的 Beta/C14、返回 V2、旧生成课 10 kPa 与 12 kPa 旧答卷、11 kPa 修订知识、仅摘要、错版及权限拒绝。剩余原生边界按执行表补。用户自行选择本机或云端接口，不自动改提供方。视觉及效果留给 Owner 和独立人员。

以下为 12 月 18 日历史快照。此后的版本、状态和执行边界见上。

### 2026-12-18 历史停止与交接

Owner 要求本轮收尾，仅将已核对的项目源码、测试和文档上传到 `codex/aaos-orbit-v31-win-local`。该次交接不授予后续推送、合并、发布、CI、替换 Green 或滚动容量基线的权限。下次在本机接续时，以实际 Git 状态和[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#aaos-win-close-1217)的 `18-*`、`P19-*` 为准。

- 最近实装的是 B18，EXE 摘要以 `8ff6f084` 开头。封存后源码修复与前端构建尚未进入新 EXE。先读本机 `.project-local/runs/be268a2d33/aaos-close-1217/artifacts/Dot.md`，只有仓库检出时应标本机证据不可核。
- 保留同材料历史、作答、实际消费和恢复后的旧授权拒绝证据。仍需核同材料 Markdown 导出、纠错复测与授权映射、完整新课生成和冷读。短题协议测试仅证明本机支持该请求。不得自动重试失败的原任务。
- 新候选须重新检查容量和本次授权范围。对照原稿重拍工作台与研究页，验证失效定位、保留视图撤权、诊断返回及键盘操作。最终视觉由 Owner 签收。

以下 12 月 5 日基座和当时的下一步保留用于恢复旧安装证据。

<a id="handoff-integrity-20261205"></a>

## 项目进度与完整性

**完整 V3 为 `PARTIAL`。** 本地首版已有可安装、可离线更新、可回退的 Windows `0.1.00` 候选。先前候选已覆盖本期 36 项必验操作并有差异补验。最新安全修复包补验了受到影响的安装、启动、固定文档读取及回退。最终证据仍须按各自版本使用。[36 项对账、实体与 X8](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-final-physical-and-x8-20261203) · [新版补验](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-post-rustsec-0100-installed-20261204)

| 范围 | 今日接手时可引用的结果 |
| --- | --- |
| 资料、知识与研究（CL-01～03／J1、J2） | 正式 Core 有原件、版本、批次恢复和独立备份读回。已实际检索百科、社区和科研来源，留有比较、固定引用及形成知识候选的证据。多格式逐项沿原始记录的解析、定位、损失和恢复范围判定。[闭环对账](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-handoff-reconciliation-20261130) · [固定研究结论进入知识候选](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-j2-fixed-research-candidate-20261203) |
| 互通、学习与外部实践（CL-04、05／J3、J5、X1～X7） | Obsidian、Canvas、思源、Zotero、Anki 等按证据所列软件、版本和操作方向使用。DeepTutor、OpenMAIC 与 H5P 已有具名活动或消费者回执，涵盖部分生成、作答、续做、回退和实践记录。22 格式、37 平台、186 意图和 22 职责仍按原表判定适用范围和未验项。[互通矩阵](AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json) · [活动与格式对账](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-handoff-reconciliation-20261130) · [OpenMAIC 本地生成](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-openmaic-local-generation-entry-20261203) |
| AI 治理、模型与知识回流（CL-06／J4） | 有本机真实模型消费、纠正、独立样本复测和保存读回证据，专业云端接口已有具名边界验证。实际云推理按现行决定延期。J4 独立真人评阅材料已齐，评分待回执。[模型与云接口](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-handoff-reconciliation-20261130) · [独立评阅入口](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-post-rustsec-0100-installed-20261204) |
| Windows 可靠性与四处读回（CL-07／J6、X8） | 12 月 3 日实体两小时、60 Hz 操作、恢复和 X8 四处断网冷读，绑定累计包 `6262eb15`、Host `e9a081cd`、Core `46c0f074`。12 月 4 日新包绑定 Host `7bdcb901`、Core `4c6b15f9`、清单 `bfa65268`，已在隔离 Windows 实装并验证冷启、硬链接输入边界、读取合成文档和正式回退。新包复用前序证据时按影响范围核对。[前序实体实测](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-final-physical-and-x8-20261203) · [新包资格](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-post-rustsec-0100-installed-20261204) |
| 源码与云端 CI | 整理开始时，本地和 GitHub 同名分支 `codex/siyuan-exchange-review-20261123` 均为 `262f3f97906ed255041db0182c5fdbcb7dc9be64`，GitHub `main` 为另一提交 `fc53d39d`。全量云端 CI 的 20 项成功绑定源码 `682e91364cb2aacec4b5709d3ac605c27c708f8a`，云端安装为 `0.6.14`。后续分支有容量治理、探针和测试差异，其精确 SHA CI 状态需按实际交付目标核查。[通过运行](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/47156968886) |
| 实际使用与接受 | 具名工程回执使用其登记的环境与数据。完整 V3 仍需 J4 独立真人评分、X7 真人作答与学习效果、Owner 对具名候选的体验及接受决定。材料已备妥，历史/真实工作区写入、Green 替换和发布均按各自有效授权推进。[Owner 验收入口](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-owner-review-20261204) |

### 2026-12-05 的历史接手顺序

1. **锁定候选和差异。** 用现有 Windows `0.1.00` 基座和累计更新检查需要验收的对象。基座 EXE SHA-256 为 `aff838b8025326a2befb8be739d2268252db08e81a690504334a7fb8221f4154`，累计更新 ZIP SHA-256 为 `0da0c74ede855585fd63e6a67198b6840cb5003a08f338e8e480718ca59647fb`。只补会影响当次验收的差异或实际断点。[基座安装器回执](AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-t3-7568-setup) · [更新包封签与回退](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-post-rustsec-0100-installed-20261204)
2. **收齐三项人工回执。** J4 用已备盲评包拿到独立评阅。X7 用已备材料记录同一资料版本的前后作答、反馈和复习，收集独立评分。向 Owner 交付候选身份和实际体验入口，记录接受范围及保留意见。[两套材料与验收方式](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-post-rustsec-0100-installed-20261204) · [Owner 回执格式](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-owner-review-20261204)
3. **完成目标交付的证据对账。** 若源码以当前维护分支交付，明确目标 SHA 与已获资格的产品成员差异，按有效授权核验实际受影响的门禁。工程问题可先修，真人参与和 Owner 决定待回执时继续独立工作。容量专项在此结束，后续只在影响当前操作或用户明确安排时处理。[实际进度登记](AAOS-UI-FIRST-EXECUTION-20261009.md) · [目录与容量记录](../DIRECTORY_AUTHORITY_INDEX.md#continued-storage-governance)

<a id="new-chat-prompt"></a>

## 新会话可复制提示词

```text
接续 AAOS／星环知识系统。先读 PROJECT_CURRENT.md 和活动指针，核实远端 refs 与当前工作树。旧主线已归档。2026-12-27 恢复任务沿用 SUP-044 及后续有效补充，由一名负责人在唯一日常开发树集成。SUP-045 两方分工属于 12 月 25 日阶段。新修复在已核实的 main 基线上进行，经同一源码身份验收且确认当次授权后方可合并。旧权限不续用。

窗口沿用 SUP-043 默认非最大化 1280×800 和全屏 1920×1080 两档基准。本轮另按 native_window_policy.recovery_review_20261227 补验 1600×900，三档共用同一布局，原生外框、实际可用内容区及 DPI 分开记录。

恢复时只在当前 AAOS 仓库工作，先核分支、完整 HEAD、工作树、并行写入者及用户授权。读 AGENTS.md、PROJECT_CURRENT.md、AUTHORITY.md 第 0 节、产品身份与 docs/truth/CLOSED_LOOP_DEFINITION.md，再读 docs/current/AAOS-ACTIVE-EXECUTION.json 所选决定和执行控制。唯一实际进度在 docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md 的 #current-execution；#tide-local-1221 只是历史证据。历史实装查 #learning-native-1220，再查 #r19c-resume-1220、#r19c-pause-1220、#r19c-scope-30。上查 #aaos-r19c-1219、#aaos-core-link-1219 和 #aaos-chain-1218。既有 30 组及历史分母保留，优先补失败或未覆盖的核心流程。

仅追溯旧实装时查以下资料。第六版实装前端树 38cb85e5，安装器 83e4f90b。产品代码对应 35004b58，ad4af747 是未装包的间距修复。先核本机 l6-native/artifacts 的 native-review.html、installed-readback.json 与 handoff-verified.json。原自动脚本退出 1，详情参照 P19-117～121。不能把旧 R2、本次实装、后改源码、临时样式及真人签收混写，也不要重跑已核对的 ODS 正路径。

四库和工作台保持同一 React/Tauri 外壳。资料库、学习库、研究库和 AI 库各自承接细分能力，设置与系统诊断按需打开。Rust Core 是唯一业务写入者，Python Worker 隔离。严格绑定工作区、恢复代次、对象、版本、摘要、锚点及用途授权。普通保存不强制联网或模型审批。未确认结果不能自动重发，失权不能继续露出历史敏感内容。

接手先读本轮停点与原始退出码。不要重复套补丁、重跑同版已过测试、向真实库注入夹具或把 Edge 联调移签给安装版。已用的容量、装配、包装与上传许可不续用。按新授权和现行门禁判断是否可复验，保留所有失败和首个异常。历史扩展池不阻塞本轮核心。模型与接口由用户选择。禁止擅自上传原始资料、改 Green、发布、付费、合并主线或额外触发 CI。

交付按候选与环境、合成与真实、操作、结果与反例、回执路径、未验原因与下一步分列。实际模型、原生、CI、扩展和人工签收分别结论。高风险架构、权限与视觉另做独立复核，最终签收由 Owner 决定。
```

<a id="project-timeline"></a>

## 关键过程与来源

| 阶段 | 决定、结果和接手线索 |
| --- | --- |
| 2026-10-04 至 10-19｜底座与正式实现入口 | AAOS-01 的对象、普通保存、单写者和证据合同沿用。10-09 任务包提供稳定页和任务 ID。SUP-022 选中 React/Tauri 加 Rust Core 和隔离 worker，旧宿主和旧库为行为对照与兼容来源。[AAOS-01](../authority/taskpack-1004-aaos01/) · [现行任务包](../taskpacks/aaos-ui-first-20261009/TASKPACK.md) · [Owner 决定](AAOS-OSS-INTEGRATION-DECISION-20261019.md) |
| 2026-10-23 至 10-30｜明确人机两侧与真实证据 | 保留人类学习、AI 知识治理和授权连接。来源服务于定位、比较和纠错，普通保存不设事实审批。明确本地模型优先、云端接口本期验收，真实云推理后续。R2→R5→R6 明确专业实践通过外部工具完成。ZCODE 五轮后端成果为历史局部资格，其“版本提升待决定”已由 `0.1.00` 选择及后续跨版本回执接续。[10-23 冻结交接](../history/owner-dialogue-20261023-thread-handoff/README.md) · [ZCODE 报告](../../workspace/intake/20261030-zcode-backend-closure/ZCODE-完成报告.md) · [早期选择与原话对照](../history/owner-dialogue-20261101-current-goals/README.md) |
| 2026-11-01｜目标口径与材料归位 | SUP-030 把 v3 / R6 与 X1—X8 绑定到原 CL、J。SUP-031 明确 AI 侧覆盖任意领域的经验转化，原始会话留来源系统。SUP-032 统一对账去重和根入口，历史包原件在仓库忽略区里独立保全，Git clone 只有索引。AAOS 独立运行，AIWORKLAB 是两旧工作项目的合并后继。[目标来源](../../workspace/intake/20261101-positioning-loop-update/README.md) · [AI 澄清](../../workspace/intake/20261101-ai-knowledge-conversion/README.md) · [统一归档](../../workspace/intake/20261101-project-archiving-reconciliation/README.md) |
| 2026-11-01 至 11-14｜两学习平台及接续授权 | SUP-033/034 从选部件转为逐项处理 DeepTutor 1.7.1 与 OpenMAIC 1.3.0 的必要融合能力。取消、外部实践、Canvas 和四消费者采用既有对象与 Core 路径。11-12 审计后进入实际实施，11-14 恢复执行。按具体能力查准入、真实调用和落地，计划或上游体量不能替代产品结果。[历史实施与原件](../../workspace/intake/20261101-learning-platform-integration/README.md) · [11-12 审计来源](../../workspace/intake/20261112-local-audit/README.md) · [活动指针](AAOS-ACTIVE-EXECUTION.json) |
| 2026-11-21 至 11-27｜独立后端、Windows 与安全依赖 | Owner 优先后端业务。先完成独立后端包和可回退桌面候选，版本按 Owner 选择 `0.1.00`。源码安装最低 Python 3.11.5 与修复依赖的证据已登记。此前批准的特定旧副本清理只覆盖对应清单。历史交付按原包、原 SHA 与原回执理解。[独立后端](AAOS-UI-FIRST-EXECUTION-20261009.md#backend-full-after-retirement-20261122) · [安装版本](AAOS-UI-FIRST-EXECUTION-20261009.md#desktop-version-0100) · [源码依赖](AAOS-UI-FIRST-EXECUTION-20261009.md#source-python-3115) |
| 2026-11-27 至 11-30｜正式工作区与窗口纠偏 | SUP-036 留下旧界面基线供历史回放，SUP-037 选三参考项目的融合界面为正式入口，SUP-038 固定 Owner 最新矢量 Logo，SUP-039 恢复原始窗口缩放范围并移除误列的双屏门槛。新旧截图按宿主和内嵌前端身份辨认。[Owner 最新决定](AAOS-OSS-INTEGRATION-DECISION-20261019.md#fusion-workspace-default-20261128) · [融合实图](AAOS-UI-FIRST-EXECUTION-20261009.md#current-workbench-two-themes) · [窗口范围](AAOS-UI-FIRST-EXECUTION-20261009.md#j6-native-display-scope) |
| 2026-11-30｜收拢本地首版 | 对齐独立后端、单 EXE、后继累计更新和跨版本回退。真实检索、真实本地模型、笔记与学习、多格式、互通、安装、独立备份恢复均按对应候选取证。继续以最终候选的实际缺口收尾，并保留人工验收边界。[同一闭环对账](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-handoff-reconciliation-20261130) |
| 2026-12-03 至 12-04｜工程取证与验收交接 | 保留前序物理机可靠性和 X8、云端成功与早期失败、新候选安全修复的各自身份，并准备两套人工验收材料。[前序实体证据与 CI 演进](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-final-physical-and-x8-20261203) · [新候选和人工材料](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-post-rustsec-0100-installed-20261204) |
| 2026-12-04 至 12-05｜结束专项容量清理 | 既有退役、压缩、去重及还原均保留逐批执行记录。最后记录的主仓可读范围实占估算为约 24.62 GiB，仅作为当时维护读数。后续按指定目标查旧证据，不把容量数字当接续任务。[历史维护记录](AAOS-UI-FIRST-EXECUTION-20261009.md#storage-maintenance-20261204) |

<a id="retired-history-20261205"></a>

## 退役内容追溯索引

已有历史文档继续保留；从下表先找决定、替代关系和适用边界，再按登记查精确提交、原件、清单或回执。

| 历史材料 | 当前用途与查找路径 |
| --- | --- |
| 旧需求、蓝图、R2／R5／R6、v1／v3／v3.1、补件及旧任务清单 | v3／R6 的选定目标经 SUP-030 吸收，SUP-031 明确 AI 侧，余下按替代账本和来源映射理解。旧计划的执行次序、旧阶段判断和长期创意留作设计史。CL／J／X 及原表编号继续用于定位。[原话与任务包总对照](../history/owner-dialogue-20261101-current-goals/README.md) · [替代账本](../../DECISION_SUPERSESSION_LEDGER.yaml) · [历史原件索引](../history/record-archive-20261009/INDEX.md) |
| AAOS-01、旧宿主、旧库、旧 UI 和 PNG 品牌资产 | AAOS-01 留存对象、普通保存、单写者和证据合同，Q00～Q15 保持原结论。旧 Avalonia/旧库作行为与兼容参考。SUP-036 冻结的旧前端、旧标题栏素材按当时 Git 与构建回查，正式入口、Logo 与窗口要求由 SUP-037～039 决定。[历史执行账本](../history/repository-consolidation-20261019/current/AAOS01-Q00-Q15-LEDGER-FINAL-20261005.md) · [Owner 决定](AAOS-OSS-INTEGRATION-DECISION-20261019.md#fusion-workspace-default-20261128) · [品牌原件及现行身份](../truth/NAMING_CONTRACT_V2.md#active-vector-brand) |
| 旧工具集成、供体、旧补丁和原始评审 | 保留各阶段采纳、替代、失败和弃用理由。DeepTutor、OpenMAIC 各项资格按实际消费者确认。旧暂停、历史额度告警和候选试验在仅与该决策有关时查阅。[供体接入来源](../../workspace/intake/20261101-learning-platform-integration/README.md) · [11 月独立审计](../../workspace/intake/20261112-local-audit/README.md) · [文档身份与历史路径登记](AAOS-AUTHORITY-ROUTES.json) |
| 旧候选、测试、安装物与恢复记录 | 先从唯一执行记录找到日期、源码或构建身份、输入与结果，再沿原回执查材料。旧失败保留其发生条件，后继修复按各自回执说明。正式回退依赖指定基座和封存包，旧展开件按各批的包、成员路径和摘要定位。[交接历史对账](AAOS-UI-FIRST-EXECUTION-20261009.md#v3-handoff-reconciliation-20261130) · [维护和恢复账](AAOS-UI-FIRST-EXECUTION-20261009.md#storage-maintenance-20261204) |
| 历史会话、原件和本地私有回执 | 用冻结摘录、日期、路径、摘要和已登记原件建立追溯链。原始私有对话留来源系统，Git 提供已纳入版本控制的文档与索引，忽略区的原件和回执按本机登记查找。[10-19 冻结原话](../history/owner-dialogue-20261019/README.md) · [原件完整摘要](../history/record-archive-20261009/MANIFEST.json) · [统一归档对账](../../workspace/intake/20261101-project-archiving-reconciliation/README.md) · [仓库内原件映射](../../workspace/intake/20261101-project-archiving-reconciliation/LOCAL-SOURCES.json) |

整理前本页完整版本可用 `git show 262f3f97:docs/current/AAOS-AGENT-HANDOFF-CURRENT.md` 回查。后续关键历史条目只需记录日期、旧身份、退役或替代原因、仍适用的约束、可访问文档或来源路径。仅当确有恢复或复核要求时补记原件标识与摘要。

## 按需查证

- [规则与数据边界](../../AGENTS.md)、[项目合同](../../PROJECT_CONTRACT.yaml)、[替代账本](../../DECISION_SUPERSESSION_LEDGER.yaml)。
- [能力图谱](../truth/CAPABILITY_ATLAS_V2.yaml)、[互通兼容矩阵](AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json)、[正式 HTTP 合同](AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md)。
- [现行任务包](../taskpacks/aaos-ui-first-20261009/TASKPACK.md)、[任务表](../taskpacks/aaos-ui-first-20261009/TASKS.json)、[页面计划](../taskpacks/aaos-ui-first-20261009/PAGE-PLAN.csv)、[冻结登记](../taskpacks/aaos-ui-first-20261009/FREEZE-REGISTER.md)。
- [项目资料索引](../../AAOS-资料索引.md)、[2026-11-01 仓库内归档来源清单](../../workspace/intake/20261101-project-archiving-reconciliation/LOCAL-SOURCES.json)、[共享资源路径](../SHARED_RESOURCE_PATH_INDEX.md)。完整本地副本需要同时保留 `.project-local/archives/`。
- [文档身份与历史路径登记](AAOS-AUTHORITY-ROUTES.json)、[10-19 冻结原话及映射](../history/owner-dialogue-20261019/README.md)。
- [10-28 交接原文保全](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/7087a94e2869bff30548adb33c769e2446deba69/docs/history/session-handoff-20261028-ui-followup/current-handoff-before-normalization-20261028.md)、[10-24 交接原文保全](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/project-drift-audit-20261021/current-handoff-before-compaction-20261024.md)。精确原话、原路径和当时状态按对应日期使用。
