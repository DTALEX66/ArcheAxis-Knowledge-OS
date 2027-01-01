# P23 我的资源 · 桌面四库接入清单

「我的资源」在当前工作区内汇总四类业务对象。原件、转换结果、引用和文档各有独立身份。收藏与集合只保存引用，智能视图保存查询条件。原件仍由资料库保管，编辑、复核、授予权限和学习操作仍在原业务页完成。

## 对象与专业入口

本轮按 [SUP-053](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-ui-placement-20261229) 与 [535 项现行归属表](AAOS-CAPABILITY-INTERFACE-MAP.md) 执行。下方 12 月 28 日审计、完整测试组合及其旧执行次序仅供查证。专业页可以在相同工作区和恢复代次下复用索引的只读核对，不能因此获得整理权、编辑权或模型调用权。

| 归属 | `pin.kind` | 实际对象 | 到达原位置时核对 |
|---|---|---|---|
| 资料库 | `source`、`transform`、`anchor` | 原件、网页、图片与音视频、转换文本、引用 | P03 按来源 ID 和 SHA-256 固定原件。转换结果使用自己的 ID。引用按锚点重读位置 |
| 资料库 | `knowledge`、`document` | 知识、经验、独立笔记、来源文档、集合文档 | P02 依据不可变知识 ID，P03 依据文档版本和摘要。随手灵感可保存为笔记 |
| 学习库 | `course`、`artifact` | 课程清单和课件 | P07 核对课程、课件和渲染器。只为未过时且目标明确的原生讲义提供精确定位 |
| 学习库 | `assessment`、`card`、`activity` | 测评题、复习卡、学习活动 | P06 核对学习项与测评 ID。相同学习项可包含不同测评。活动只显示进度摘要 |
| 学习库 | `document`、`teaching` | 导入课程和课件、课堂、进度、导入或采纳的题目、计划及教学记录 | P06–P07 处理学习和课程。P08–P12 根据教学阶段定位。撤回教学记录会一并隐藏其后代 |
| 研究库 | `document`、`knowledge`、`check` | 研究主题、证据引用、结论、关系图和核对记录 | P05 核对研究来源和结论，P04 查看文档关系。P03 负责原文核对与争议复核。识别保真和专业依据分别判断 |
| 研究库 | `canvas`、`document`、`experiment` | 画布转换结果、可编辑画布、实验定义与结果 | P03 或 P21 依据画布类型定位。P05 只核对固定版本的实验摘要与备注，不读完整轨迹，不自动重算 |
| AI 库 | `document`、`knowledge` | 记忆、知识包、规则、技能、经验、授权记录、评测标准和纠正成果 | P13 查看资产与授权，P14 查看评测和正式纠正记录。纠正成果须有知识 ID 及正式事件绑定 |

`page` 指定所属专业页。只有接收页能复核同一对象时才定位到具体内容。其余情况保留固定预览或提供业务入口。页面编号本身不能证明已打开目标对象。手机端只展示本机已有且可读的子集。

## 读取与保存边界

- 三个接口均使用 `POST /api/v1/personal-resources/` 前缀，限人类会话。请求须携带 `workspace_id` 与 `restore_epoch`，正文上限为 65,536 字节。
- `query` 先按当前可见性和查询条件筛选，再排序、计数和分页。每页默认 40 项，最多 100 项。集合视图必须指定集合名。来源筛选同时匹配 ID 与摘要。游标失效时重新读取首批，不能把两份结果直接拼接。
- `preview` 按 `kind`、`id`、`revision` 重验固定对象。文档版本同时绑定版本号和内容摘要。历史引用不会改指新版。失效或不可读的引用不得返回目标详情。预览本身不写最近查看。
- `organize` 在显式操作时记录收藏、集合成员、智能视图或查看时间。写入必须匹配 `expected_revision`。恢复后用新代次重新核对，失效命令不能重放。
- 人工查看权限与 AI 使用资格分开。授权的用途、到期与撤销状态以当前有效记录为准，历史记录不会继承新版操作范围。手工整理上下文不会授权本机模型。实际调用前仍须经过相应业务授权。
- 目录不展示候选回答、机器评测日志、原始作答或私人载荷。导入、核对、学习活动和候选成果的存在，均不能证明知识有效、掌握程度或模型改进。

## 维护位置

对象读取见 `crates/archeaxis-domain/src/personal_resources/objects/`，筛选分页、显式整理和作用域核对分别见同级 `catalogue.rs`、`state.rs` 与 `mod.rs`。HTTP 入口位于 `crates/archeaxis-api/src/personal_resources.rs`。请求与响应定义见 `packages/contracts/v1/core-document.schema.json` 和 `openapi-outline.yaml`。专业页定位规则见 `frontend/src/presentation/personalAssetVisit.ts`。

## 类型、固定版本和预览器明细

|kind|library|category|page|定位与限制|
|---|---|---|---|---|
|source|materials|original 原件、web 网页、image 图片、audio 音频、video 视频|03|pin.id 即 source_id，按固定摘要走原件 API。预览 original 或小型文本 text，大图走原有图片组件|
|transform|materials|transform 转换文本|03|pin.id 即十进制 transform_id，唯一成功任务才有 locator.job_id、transform_id|
|anchor|materials|citation 引用|03|pin.id 即 anchor_id，source_id 与 source_revision 固定，跳转前再次 resolve|
|knowledge|materials|knowledge 知识、experience 经验、note 笔记|02|pin.id 即 knowledge_id，revision 也是该 ID。已核来源时 locator.anchor_id|
|knowledge|research|result 研究成果|05|获核实的 locator.research_origin 含 document_id、version、content_sha256、conclusion_id|
|knowledge|ai|correction 纠正候选或已审成果|14|只认已创建于账本且由正式纠正事件绑定的 ID，无原答日志|
|document|materials|document 文档、note 独立笔记、collection 集合|03|固定文档版本，随手灵感没有独立数据类型|
|document|research|research 研究主题、graph 关系图、canvas 画布|05 / 04 / 03 或 21|archeaxis_canvas_document 编辑映射为 03，archeaxis_expression 为 21，使用 item.page|
|document|learning|progress 进度、plan 实践准备、question 题目|06|进度核对位置文档与绑定课程，视觉课件同时核对原件。准备正文核对材料、课件和步骤。题目仅用人类题面投影，不读答案|
|document|learning|course 导入课程、courseware 课件、classroom 课堂候选、outline 课堂提纲|07|已存课堂、课件核对绑定身份。提纲只显示章节标题，离线回放单独标识且无模型生成证明或渲染授权|
|document|ai|memory 记忆、context_package 知识包、rule 规则、skill 技能、experience 经验、authorization 授权记录|13|资产和授权分别判断。授权详情只读核对时的状态、用途与关联对象，不发包、不启动模型|
|document|ai|rubric 评测标准|14|排除评测答题日志|
|canvas|research|canvas 画布转换结果|21|pin.id 为 canvas_id，不等同于可编辑文档。来源和转换摘要不可互换|
|check|research|check 核对记录|03|pin.id 为 check_id，locator 有 document_id、version、content_sha256。争议决定由 P03 material-reviews/read 原路径复核|
|experiment|research|experiment 研究实验|05|pin.id 为 experiment_id，仅当前工作区和恢复代次。未运行 definition:摘要，已有结果 version:结果摘要，详情不自动重算|
|course|learning|course 课程|07|pin.id 为 manifest_id。仅单一且未过时的原生讲义有 locator.artifact_id 和 renderer=native-lesson|
|artifact|learning|courseware 课件|07|pin.id 为 artifact_id，locator.course_id 是 manifest_id，原生讲义有 renderer=native-lesson，其他为 null，stale 不作为现行依据|
|assessment|learning|assessment 练习题|06|pin.id 为 assessment_id，locator.item_key 是实际学习键，可另有 anchor_id。只用 item_key 读最新题可能错版，必须核 assessment_id|
|card|learning|card 复习卡|06|pin.id 为 item_key，进度更新不替换绑定内容|
|activity|learning|activity 练习活动|06|pin.id 为 activity_id，不返回作答内容|
|teaching|learning|teaching 学习记录、plan 学习需求或提纲|08 / 09 / 10 / 11 / 12|观察和需求 08、提纲 09、讲授 10、复述 11、反馈和修订 12，按 item.page。父记录撤回自动屏蔽后代|

浏览状态分别为 saved 已保存、recorded 已记录、current 当前、historical 历史版本、stale 待重新核对、unparsed 暂无解析文本、processing 处理中、converted 已有转换结果、failed 处理失败、candidate 待审核、accepted 已接纳、rejected 已驳回、deprecated 已废弃、superseded 已有后继、adopted 已采纳、withdrawn 已撤回、granted 已授权、revoked 已撤销或恢复后需重授、expired 已到期、unknown 待核实。核对另有 pending 待核对、unverified 未核、faithful 保真、mismatch 不一致、passed 已通过、supported 有支持、refuted 被反驳、original_unclear 原件不清、conflicting 资料冲突、uncertain 不确定。识别核对不能当专业事实认证。preview 包括 icon 类型、text 文本、structure 结构和 original 原件。

ai_status 独立使用 not_granted 未授权、active 存在当前范围授权、revoked 已撤销或恢复需重授、expired 已过期、unknown 待核实。ai_scope 可为逗号分隔的 local_answer 本机回答、local_retest 本机复测、local_answer_retest 本机回答与复测、local_asset 本机资产授权、local_machine 本机模型、manual_packet 手工上下文包、deeptutor_practice 辅导练习。浏览状态不能充当使用授权，手工上下文包不能授权本机模型。

anchor、知识或题目关联的 locator 仅投影安全位置摘要。time 支持 cue_index、start_ms、end_ms，text 为 start、end，pdf_line 和 ocr_line 保留经过严格匹配的页行段数组 path 及 char_start、char_end，format_location 的 odf_table_cell 可有表名/r行c列形式 path，epub 只返回章段，转换文本选区仅给 transform_id 和选区索引。原始位置、引文和任意文件路径不可从摘要推断，进入原页要按锚点 ID 重读校验。

## 可复验范围

目录由 Core 从现有对象重建。普通文档、原件和知识各用自身身份，摘要相同或同名不能合并。标题、摘要、可检索文本、类型、归属、格式、标签、UTC 日期、状态、AI 权限和来源约束由服务端处理。详细内容和本地原件按需读取。索引为当前请求的内存快照，当前未建立常驻索引，超过测试规模时需要单独测量延迟。后台刷新、缩略图和预览 API 不写最近查看。正式接收页对精准定位能力的限制见上表和 personalAssetVisit.ts。

未接入独立灵感对象、任意第三方插件格式和任意文件的全文解析。未解析来源仅按已有元数据检索。普通预览以类型图标、文本、结构摘要为主。当前没有总库批量编辑或删除。筛选目录不向模型发送内容。手机端直接读同一设备的已留存资料、明确接收的副本和本地批注。没有传输的桌面资料不计入手机数量。

| 验收对象 | 必须分开验证的结果 |
|---|---|
| 路由与外观 | P01–P23 按下列 SUP-049 规则验收。旧链接、命令、二级入口、Dock、快捷入口、重启均验证正式页面。移动端单独记录。 |
| 权限与分页 | 空库及千项以上，旧原件、同时间及同名、跨库来源、组合筛选、恢复代次与无权限计数。预览时撤权，重新读取已失效版本 |
| 保存与复用 | 收藏、集合去重、多视图、最近查看、回到专业页再返回、重启、备份恢复。检查原件身份与关联历史，禁止同名替换 |
| 资格 | 以真实隔离 Core、实际窗口和 PWA 记录判定。单元测试不代表用户视觉签收、真机、模型纠正、安装或安全放行 |

<a id="desktop-review-sup049"></a>
## 桌面验收矩阵

[SUP-049](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-desktop-correction-20261228) 确定的两档桌面尺寸保留，沿用活动指针的 `native_window_policy.acceptance_viewports`。SUP-053 已废止将 184 格全组合、额外尺寸或安装首启作为本轮界面前置的要求。23 页在两档下检查共同布局、抽屉与受影响业务。两套主题共享结构，颜色按偏好设置。浏览器视口、原生窗口、用户签收分别取证。

| 项目 | 核验要求 |
| --- | --- |
| 默认非最大化 1280×800 | 品牌、左栏七个一级入口纵列、展开态设置同行右侧折叠、原二级控件可达且折叠后覆盖不挤压业务区；其余工具完整可点（SUP-055）。核对按钮、导入、弹窗、键盘焦点、滚动末端及无数据状态 |
| 全屏 1920×1080 | 核对同样的布局、工具与可达性。实际全屏状态和客户区几何分别举证。单纯调整窗口尺寸不能证明进入全屏 |
| 窗口动作 | 最大化、还原、进入和退出全屏前后核对同一对象、版本、选中项、焦点及读位。只记录实际客户区与 DPI，不扩充尺寸集合 |
| 路由 | 资料库 P02、阅读 P03、导入 P16、历史 P20、我的资源 P23。其余页面保持登记身份。失效目标应明示，旧整页表单不得挂载 |
| 证据 | 运行截图、权限结果、业务结果和用户签收分开记录。历史失败和其他尺寸的旧实测仅供查证，不转成待办或门禁 |

<a id="mixed-resource-scale-sup050"></a>
## SUP-050 · 混合资源规模与能力重新落位

此节保留原有规模与归属约束。苹果液态玻璃、扁平卡片共享布局结构，手机从现行桌面派生，真机签收独立。个人总库只引用四库对象。

| 职责 | 主业务归属与总库关系 |
| --- | --- |
| 全库浏览与管理 | P23 优先承载全库搜索、筛选、排序、收藏、集合、智能视图、预览、跨库关联、可用状态和批量管理的共性入口；逐项验证现有支持，批量修改/删除尚未实现，不提供假按钮。 |
| 原始资料与转化核对 | P02/P03/P16 等专业页保留真实导入、解析、来源证据、差异核对与修订；P23 展示原件、派生结果、状态及固定身份直达。 |
| 学习、研究、AI | P06–P12、P05、P13/P14 等各专业页保留学习/教学、研究分析、授权复用和评测；P23 展示可访问成果及精确返回入口，不重复专业编辑器。工程日志、权限管理留在对应诊断/设置页。 |
| 能力与扩展 | 逐项对照现有 535 唯一 ID（含 26 未来槽）、185 兼容方向、83 组件登记及相关调研、同源项目。记录唯一主责、P23 展示类别/共性操作/专业直达/不展示/预留、权限契约和实际证据。原能力与组件登记不因新增路由自动改变资格；不得把历史 partial 或规划改成 PASS。 |

### 2026-12-28 12:42 · 独立原项重新落位审计候选

以 integration/aaos-current 的 `39290e3c738c202220aa10b6c9dc2f7b05158066` 为精确源码基线；[535 项新增总库展示副表](AAOS-P23-CAPABILITY-DISPLAY-PROPOSAL.csv)、[83 组件复核](AAOS-P23-COMPONENT-REVIEW.csv)、[185 兼容方向复核](AAOS-P23-COMPATIBILITY-REVIEW.csv) 是当时的候选建议，现仅供取证，不替换现行能力与后端资格登记。原始主责变更 0，新增执行资格声明 0。独立复核原 535 项 ID、名称、原始类别及专业主责全部一致。

| 新总库对应方式 | 数量 | 执行边界 |
| --- | ---: | --- |
| 共性主展示候选 | 3 | NEW-01 我的视图、CAP-0110#1 全文检索、CAP-0110#2 中文检索策略；后两项须先验收等价全文/中文及规模表现。三个均非现行实施完成声明 |
| 只读聚合 | 64 | 仅展示当前可访问资源及真实摘要、状态、来源关系 |
| 条件直达专业页 | 58 | 固定身份、版本、权限与目标接收合同通过之后才允许精确直达；不可定位时显式提示 |
| 非 P23 资源动作 | 384 | 保留原业务和后台职责，包括原 185 兼容方向在 P16，不取消或遗漏能力 |
| 未来能力接口 | 26 | 保留原宿主及权限，各自未接入、未安装、未启用、未授权；不增加假操作 |
| 合计 | 535 | 不新造能力编号、第五物理库或全局专业编辑器 |

83 项组件原证据分类为局部复用 17、实际运行 12、试验 27、参考 27，仍需针对当前场景核验，不等同 P23 已接入；185 兼容方向为历史部分 101、有限真实 Core/文件往返或增量 3、未执行 81，完整通过为 0。历史分类与当前有限实证不混用。P23 后续最高优先为固定来源/文档版本直达、明确不可定位入口及正常授权；其次为规模查询、分页、关联有界化和实际满库体验。

- 合成测试按 0、1–5、30、500、1000 个初始混合对象，另逐步验证 3000/10000 项真实派生对象或明确标注的测试投影。覆盖 PDF、网页、文档、图片、音视频、独立笔记等真实支持类型；独立灵感、经验类型尚未实现时只标规划/实际适配形式，不假造支持。原件、版本、派生及多来源关系按固定对象身份去重与追溯；同名或同字节不能冒充同一对象。
- 空库引导到已实现的导入或新建，非空库正常浏览、搜索、切换视图、翻页、预览、定位原件、跨库复用、返回恢复筛选和滚动。校对、课程、研究、复习、AI 转化均可选；真实性最终由用户判断，不作为入库硬门。区分加载、失败、无匹配与真空；筛选/权限在分页之前，撤权不泄漏计数或内容。
- 验证最旧原件超出前 500 项仍可按全域查找；多派生/多来源、同名多版本、游标与恢复代次变化、批量部分失败、重试幂等、重启、备份恢复及固定版本直达。全库计数与已加载数量独立；不得把仅当前快照筛选写成全库。
- 多来源专项：分别使用一篇独立笔记与一份网页摘录形成一个共同研究成果，再由用户选择派生学习或 AI 资产，验证双来源关系及一个唯一成果身份，不把版本错误或同名当同一对象。离开 P23 前分别加载 1 页和 20 页，回来测请求次数、延迟、焦点及滚动恢复；离开期间撤回对象权限，回来必须清除被撤权详情与计数。
- 采集隔离真实 Core 的冷/热首屏、翻页、组合筛选、详情及关联打开时延（每类至少 20 次，记录样本、p50/p95、大小、机器及实际测试环境）、浏览滚动与末端可达；不把组件测试、合成模拟或数量登记当作性能合格。关联与大量列表采用有界查询/分页/必要虚拟化，先实测再做最小成熟方案。
- 兼容和组件审计先使用当前锁定依赖、官方协议及现有适配器；补交实际对标业务截图、修改前后截图、真实同版操作证据。不得擅自更换整个设计系统或重启退役旧界面。

## 选型和参考

复用项目锁定的 React 18.3.1、Radix Select 2.3.8、Radix Dialog 1.2.0、Dockview React 8.5.1（均 MIT）和 Lucide React 1.61.0（ISC）。沿用 GlassSurface、SecondaryRail、Toolbar、AaosSelect 和现有阅读器、画布。四库复用现有 SQLite 事务和封装。合并查询与固定版本由 Core 维护，手机使用已有 PWA 存储，避免新增数据库、联网 SDK、分发许可和额外依赖。上游更新沿现有锁与供应链门禁单独验收。

- [ChatGPT Library](https://help.openai.com/en/articles/20001052-using-library-to-manage-files-in-chatgpt) 提供统一的个人文件入口。
- [DEVONthink](https://www.devontechnologies.com/blog/20240102-reuse-search-devonthink-smartgroup) 将可重复执行的查询与原对象定位分开。
- [Adobe Bridge](https://helpx.adobe.com/bridge/desktop/workspaces-and-panels/customize-the-workspace.html) 借鉴列表、网格和详情分区。
- [Eagle](https://en.eagle.cool/) 借鉴缩略图尺寸与多维筛选。
- [Zotero](https://www.zotero.org/support/collections_and_tags) 集合只持有引用，允许同一对象归入多个集合。
- [Readwise Reader](https://docs.readwise.io/reader/docs/organizing-content) 用保存的视图重新找回资料。

对标产品图和交互说明留在各自官方页面。未引入第三方品牌、截图、专有代码或远端执行路径。
