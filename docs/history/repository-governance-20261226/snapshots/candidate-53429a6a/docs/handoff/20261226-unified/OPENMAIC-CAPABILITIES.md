# OpenMAIC 能力与复用对照

## 版本与来源

2026 年 12 月 26 日复核 [OpenMAIC v1.7.1 官方发行版](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.7.1)。固定提交 5452b1bd5e4ad4c6488da237aaccaca23882ab82，官方 Git 目录树 95e5001b08fb93944474945b4c1ff1db00986097。保留 1.3.0 上游快照及原有接入身份，按需引入新版组件。

旧版 3,830 文件、新版 4,712 文件。按路径与 Git 对象标识核对，2,484 处相同，1,171 处更新，1,057 处新增，175 处移除。改名按移除和新增分别记录。[变更日志](https://github.com/THU-MAIC/OpenMAIC/blob/5452b1bd5e4ad4c6488da237aaccaca23882ab82/CHANGELOG.md)涉及 12 个正式或预发行版本。记录之间可能重复，以下按学习和治理目的归并。

## 与既有业务路线对齐

本表依据 SUP-047 和 docs/current/AAOS-LEARNING-ABSORPTION.json，保留现有任务编号。每类能力优先使用一条已有业务路径。表中的采用描述限于代码范围，运行、真实使用、原生验收与用户签收另行记录。上游路径相对于固定提交。

1. **固定原件伴读与选段追问**　CAP-0030#1、CAP-0060#3、NEW-04。来源、修订、位置、授权、问题轮次。
2. **诊断、教学目标与学习路径**　CAP-0040#1、CAP-0040#2、CAP-0040#3、CAP-0040#4、CAP-0040#11、CAP-0040#13、CAP-0040#15、UI-06。学习项、证据、目标与先修关系。
3. **教材、课程规划与大纲**　CAP-0060#1、CAP-0060#2、CAP-0060#5、CAP-0060#6、UI-08、UI-09。固定资料、目标、章节与模型计划。
4. **课件、白板、旁白与课堂播放**　CAP-0060#4、CAP-0060#8、CAP-0060#10、CAP-0060#11、DEMO-ROOM。课程版本、场景、动作与学习事件。
5. **互动演示与项目学习**　CAP-0060#14、CAP-0080#4、CAP-0080#11。场景定义、资源及运行许可。
6. **练习、人工评分、纠错与复测**　CAP-0040#8、CAP-0040#10、CAP-0040#12、CAP-0060#9、CAP-0060#13。题版、作答、评分回执及重测关系。
7. **复习计划与长期巩固**　CAP-0040#5、CAP-0040#6、CAP-0040#14、CAP-0040#16、NEW-06。原复习事件、学习项与下次到期时间。
8. **课堂迁出与互通**　CAP-0060#7、CAP-0060#12、CAP-0100#8、CAP-0100#9。课程归档、来源与固定版本。
9. **模型传输与授权边界**　CAP-0050#6、CAP-0050#9、CAP-0050#10、CAP-0050#12。用途、授权、执行回执与撤销。

## 能力分项

| 路线 | 能力 | 上游定位 | 现有采用范围 | 缺口与后续复用 |
|---|---|---|---|---|
| 1 | 原件与批注 | lib/document、lib/document-store、app/api/materials | 同一来源、版本和选段沿用材料问答。 | 逐格式验证文内定位、范围更改、历史版本误配与材料撤销。 |
| 1 | PDF 与媒体转写 | lib/pdf、lib/media-parse、app/api/parse-pdf、app/api/transcription | 沿用文档导入与固定原件读位。 | 按页、时间码和轨道核对提取。禁止用临时摘要覆盖原件。 |
| 1 | 检索与知识补充 | lib/rag、lib/web-fetch、lib/web-search | 本地研究与课堂共用来源对象，保留待核结论。 | 联网检索、外发范围、失效引文及矛盾证据分别验证。 |
| 2 | 课程发现与入口 | components/discovery、components/home、components/workbench | 复用学习库、教材和课件入口。 | 在同一路径处理空库、旧课、推荐与继续学习，避免平行工作台。 |
| 2 | 教学目标与准备 | components/generation、lib/prompts | 学习目标与固定版本材料驱动现有课堂。 | 学科诊断、推荐依据、困难程度和先修要求需由用户验证。 |
| 3 | 课程大纲与场景生成 | packages/@openmaic/generation、app/api/generate-classroom | 沿用受控生成器、课纲预览及固定输入。 | 按新版生成类型核对模板、解析、拒绝、修订与取消，重新确认移植来源。 |
| 3 | 任务进度与断点 | lib/generation-run-client、app/api/generation-runs | 使用现有任务与回执，不复制第二套作业状态。 | 验证断点续作、网络中断、重发幂等、过期结果与取消后复开。 |
| 3 | 课程结构与版本 | packages/@openmaic/dsl、lib/types、app/api/stages | 保留现有 DSL 及版本绑定的阅读器。 | 增加字段兼容、未知动作、旧课回放和失败保留测试。 |
| 4 | 课堂与课时目录 | components/classroom、lib/classroom、components/stage | 现有课件目录、固定材料、讲解步骤及读位保存。 | 跨版本重读、最终课时判断、等待中断和长目录定位仍需验证。 |
| 4 | 课件几何与布局 | packages/@openmaic/geometry、packages/@openmaic/renderer、components/slide-renderer | 以现有结构化画面展示文本、媒体与白板。 | 按长文本、缩放、公式、图层重叠和缺资源核对版式。 |
| 4 | 可编辑演示 | packages/@openmaic/editor、components/edit、lib/edit | 沿用可编辑课件和原始材料，移入新版可见区域计算。 | 单独核对分组、撤销、字体、图表、锚点和保存重开。 |
| 4 | 动作与回放 | lib/action、lib/choreography、lib/playback | 保留讲解、聚光、指示、白板和视频的已支持动作。 | 多轨同步、暂停、跳转、恢复和未知动作不得静默跳过。 |
| 4 | 白板、图形与代码 | lib/whiteboard、components/whiteboard、components/canvas | 已有结构化板书、连线、表格、公式、图表与代码投影。 | 校验重叠和越界、分步增删、状态重建及历史导入。 |
| 4 | 语音与旁白 | lib/audio、components/audio、app/api/azure-voices | 沿用本地媒体与固定讲稿，保留既有权限。 | 真实语音、识别、打断、缓存、听验与分发资格分项确认。 |
| 4 | 图片、音视频与媒体生成 | lib/media、app/api/classroom-media、app/api/comfyui-workflows | 现有固定课件媒体只使用已核对资源。 | 生成、受限媒体、下载和第三方素材权属分别核验。 |
| 4 | 课堂讨论与实时互动 | components/roundtable、components/chat、lib/chat、lib/live | 共用伴学和问题轮次，不接管原始代理上下文。 | 多角色发言、打断、讲解上下文切换和多人同步尚未联验。 |
| 4 | 显示、文字与无障碍 | lib/adaptive、lib/i18n、lib/markdown、lib/prosemirror | 沿用正式主题、控件、文字排版与课堂滚动容器。 | 验证键盘、焦点、辅助技术、白底与深色、高内容到底及窗口切换。 |
| 5 | 互动课件可见区 | lib/interactive/logical-viewport.ts、lib/edit/visible-client-rect.ts、components/scene-renderers/InteractiveMoreBelowCue.tsx | 原样复用新版可见区函数。适配下方内容提示，由已有容器滚动。 | 在真实长内容、面板缩放、键盘和嵌套宿主中核对提示显隐及底部操作。 |
| 5 | 滑块实验与观察 | e2e/fixtures/interactive-state.ts、lib/interactive/chat-observation.ts | 已有固定样本的原生滑块、暂停、手动绘制与进度读回。 | 该样本不能代表任意实验。新增类型应有声明式参数、状态校验与独立读回。 |
| 5 | 结构图与关系筛选 | components/scene-renderers、lib/interactive/element-reference-policy.ts | 原生图表按步骤显示。按选中节点筛选已揭示的入边和出边，保留撤回和定位。 | 复核密集图、自环、重名节点、超长文字、非线性顺序与焦点回退。 |
| 5 | 仿真、代码、游戏和三维 | lib/interactive、lib/sanitize | 限于可验证结构和既有授权的精确样本。 | 逐类审查运行隔离、通信、文件、网络、资源配额、许可及中断恢复。 |
| 5 | 项目学习与里程碑 | lib/pbl/v3、app/api/pbl、app/project-workspace | 保留项目目标、步骤与本地准备正文，衔接教学需求。 | 核对新版项目事件、反馈、交付、旧项目续作与跨人权限。 |
| 5 | 智能体、工具和技能 | lib/agent、lib/agent-runtime、lib/orchestration、app/api/skills | 保留现有任务路由和人工确认，不引入第二套代理宿主。 | 按具体动作核对来源授权、执行权限、限额、回执和撤销。 |
| 5 | 沙箱与外部工作环境 | lib/sandbox、app/api/sandbox、components/sandbox | 未启用上游运行环境。 | 远程桌面、终端、脚本与托管环境须另审隔离和成本。 |
| 6 | 练习、测验与批改 | lib/quiz、app/api/quiz-grade | 共用已有作答记录、答案回读和伴学反馈。 | 核题版、草稿、评分规则、主观题、人工改判、反例及独立复测。 |
| 6 | 反思与结课 | lib/classroom/course-end.ts、lib/classroom/quiz-reviewed.ts | 在保存的课程终页提供本版复盘：精确固定原课件和题目回执，复用新版 `courseEndActions` 的后续行动优先级，沿用原课时导航。 | 不自动结课，不写学习成绩；未提交、与参考不同、需人工复核及未核对均分开；长课、历史版、本机原生与实时多人未完整联验。 |
| 7 | 复习与后续学习 | lib/classroom/complete-summary.ts | 本地复习计划沿用原学习项及到期事件。 | 比对错题回访与未作答入口，长期成效需要真实跟踪。 |
| 8 | 导入、旧版兼容 | packages/@openmaic/importer、lib/import、lib/legacy-browser-import | 沿用导入候选、固定原件和失败保留。 | 核对课程包、媒体引用、迁移冲突、重复导入及历史兼容。 |
| 8 | PPTX、公式与文档交换 | packages/pptxgenjs、packages/mathml2omml | 保留现有演示文稿接入和来源记录。 | 逐项核对编辑往返和公式保真。数学转换模块另审 LGPL 条款。 |
| 8 | 课堂归档与离线播放 | packages/@openmaic/exporter、lib/export、lib/standalone-player | 已有课堂归档适配和受控课件播放。 | 新版导出清单、离线依赖、缺失资源、版权和异机复开待验。 |
| 8 | 视频导出与渲染 | lib/video-export、lib/video-export-app、render-service | 未引入上游渲染服务或打包环境。 | 按离线素材、字幕、时序、输出可用性和安全边界单独审查。 |
| 8 | 存储、同步与恢复 | packages/@openmaic/storage、lib/device-storage、lib/persistence、lib/legacy-browser-storage | 使用 Core 统一写入与版本回读。 | 上游服务端存储、导入迁移及跨设备冲突不能直接映射本地状态。 |
| 9 | 模型目录、路由与成本 | lib/ai、lib/model-settings、lib/usage、app/api/model-config | 沿用只读模型目录和预览，授权与实际调用分别记录。 | 复核能力匹配、限额、回退、用量、服务拒绝及取消。 |
| 9 | 共享传输限额 | lib/server/provider-fetch.ts、tests/server/provider-response-limit.test.ts | 课堂组件不引入上游服务端传输，既有调用逐路径核对。 | 验证解压后限额、流式取消、错误分类和不重试条件。 |
| 9 | 账号、身份与外部接入 | app/auth、app/api/identity、app/api/access-code、app/api/provider | 沿用本地权限与来源授权。 | 不迁移外部账号、密钥、登录、托管或授权设置。逐项审批连接。 |

## 组件与依赖边界

发行版声明 MIT。所选可见区域函数及新复盘后续动作优先级均无新增运行依赖；仅移植 `courseEndActions` 的判定逻辑，未移植原生运行存储或自动结课。原件及适配来源记录在 services/learning-providers/openmaic/vendor/classroom-1.7.1/ORIGINALS.json，同目录保留 MIT 许可。旧生成器的互动后处理移植来源、PPTX 打包依赖与部分第三方许可仍需单独核对。

| 上游包 | 原版 | 新版 | 包清单许可 | 直接依赖声明变化数 |
|---|---|---|---|---|
| openmaic | 1.3.0 | 1.7.1 | MIT | 29 |
| @openmaic/dsl | 0.12.0 | 0.14.0 | MIT | 0 |
| @openmaic/editor | 0.0.12 | 0.0.16 | 单独复核 | 0 |
| @openmaic/exporter | 未列 | 0.1.2 | MIT | 18 |
| @openmaic/generation | 0.3.28 | 0.3.38 | MIT | 0 |
| @openmaic/geometry | 0.1.0 | 0.1.1 | MIT | 0 |
| @openmaic/importer | 0.3.1 | 0.3.3 | MIT | 0 |
| @openmaic/renderer | 0.2.0 | 0.2.8 | MIT | 0 |
| @openmaic/storage | 0.38.1 | 0.39.8 | MIT | 0 |
| @openmaic/docs | 0.0.0 | 0.0.0 | 单独复核 | 0 |
| mathml2omml | 0.5.0 | 0.5.0 | LGPL-3.0-or-later | 0 |
| pptxgenjs | 4.0.1 | 4.0.1 | MIT | 0 |
| @openmaic/render-service | 0.1.0 | 0.1.0 | 单独复核 | 3 |

包清单中的版本属于上游源码。直接依赖声明包括开发、对等与可选依赖。版本对照不构成本地安装或分发许可。先验证可复用范围，再决定是否扩大接入。

## 复用顺序与验证

1. 保住课程版本、来源和读位。在现有课堂复用结构化课件、互动控件与白板动作，验证多窗口下的完整滚动、底部操作、恢复和失败提示。
2. 对新版导入、显示、编辑、导出逐格式核对。已有一条合格实现时，在同一实现上补兼容与测试。新功能避免另建第二套课堂或写入路径。
3. 对测验和项目学习，以同一题版、学习事件和反馈记录贯通作答、人工核对、修订与独立复测。掌握结论保留给真实学习结果。
4. [上游安全公告](https://github.com/THU-MAIC/OpenMAIC/security/advisories/GHSA-3qc9-r3w9-wqhp)限定于共享服务端传输层。按解压后的响应量区分模型列表、回答、媒体和流式通道。既有本地请求链分别验证限额与失败语义。复用课堂前端不改变模型权限。
5. 脚本、外部网络、云端资源、付费模型和托管服务逐项核对资格。缺少许可、成本授权或隔离证据时保持关闭。
