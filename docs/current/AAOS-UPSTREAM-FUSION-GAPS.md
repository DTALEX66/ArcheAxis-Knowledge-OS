# OpenMAIC / DeepTutor 上游融合差距与 132 条研究记录对应

**as-of 2026-12-27 · 候选 `88593db3d84934e68e2ca112923f530370e81031` · 本轮只读取官方发布/标签与本仓保留件，未执行上游或新集成。**

本文件对比当前可核验官方最新版本与 AAOS 保留/已用版本，逐模块列出真实接入、局部融合、缺口、许可与来源；并说明 132 条研究记录（含重复）与归档的对应关系。**不是集成宣告，不导入完整独立 UI，不嵌入网页冒充。**
现行决定见[SUP-047](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-native-learning-20261226) 与[学习吸收登记](AAOS-LEARNING-ABSORPTION.json)；完整 535 映射见[能力接口映射](AAOS-CAPABILITY-INTERFACE-MAP.md)。

## 1. 当前版本对比（官方 release/tag，as-of 2026-12-27）

| 项目 | 仓库 | AAOS 保留 | AAOS 实际使用 | 官方最新 | 发布日期 | 最新 commit | 许可 | 官方 URL |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| OpenMAIC | THU-MAIC/OpenMAIC | v1.3.0（历史清单 3,830 项，原路径选件 11 项） | 固定 1.3.0 模块 + 个别 1.7.1 选择件（局部） | **v1.7.1** | 2026-12-22 | `5452b1bd5e4ad4c6488da237aaccaca23882ab82` | MIT | [release](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.7.1) |
| DeepTutor | HKUDS/DeepTutor | v1.7.1（历史清单 4,471 项，选件 9 项及第三方声明） | 1.7.1 评分/问题/练习/反馈等窄模块（局部） | **v1.7.7** | 2026-12-12/13 | `1961fbe95a16f03c9e0b79834c4b9344454e42a0` | Apache-2.0 | [release](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.7) |

- 核验来源：GitHub API `repos/THU-MAIC/OpenMAIC/git/ref/tags/v1.7.1`（commit `5452b1bd...`）与 `releases/tags/v1.7.1`、`releases/tags/v1.7.0`；`repos/HKUDS/DeepTutor/git/ref/tags/v1.7.7`（tag 对象 `01e9f16c...` → commit `1961fbe9...`）与 `releases/tags/v1.7.7`/`v1.7.6`/`v1.7.4` 及官方 changelog；均为 2026-12-27 读取。
- 历史快照清单见 `services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0-SOURCE-MANIFEST.json`（3,830 文件，archive SHA-256 `7cea2a58...`，LICENSE MIT `ba252563...`）；`services/learning-providers/deeptutor/upstream/DeepTutor-1.7.1-SOURCE-MANIFEST.json`（4,471 文件，archive SHA-256 `9614f50c...`，LICENSE Apache-2.0 `cd2f54e1...`）。两份清单均标记 `runtime_integration=NOT_WIRED_BY_THIS_SNAPSHOT`。吸收登记与收据中的 `upstream_files`（OpenMAIC 4,712、DeepTutor 6,068）对应所列新版上游的文件数。当前仓库仅保留经筛选的内容，各项实际运行证据另核。
- 发布说明中的功能为上游官方声明，不构成本项目已接或已验证；候选评估/许可/资源仍需逐项核验。

## 2. OpenMAIC：1.3.0 保留 vs 1.7.1 官方（逐模块）

| 模块 | 本仓真实落点/来源 | 实际接入/局部融合 | 缺口/未接 | 差距级别 |
| --- | --- | --- | --- | --- |
| 1.3.0 源码快照清单 | `services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0-SOURCE-MANIFEST.json` | 历史清单列出 3,830 个文件。当前仓库在 `upstream/OpenMAIC-1.3.0/` 保留 11 个原路径文件，含许可和选用模块。清单标记 runtime_integration=NOT_WIRED_BY_THIS_SNAPSHOT。 | 非运行；未完整接 1.7.1 | MAJOR（1.3.0 → 1.7.1） |
| @openmaic/dsl 0.12.0 actions | `services/learning-providers/openmaic/vendor/dsl-0.12.0-actions`、`slide/quiz actions replay workers` | 局部选取 actions 源码与 replay worker，供课堂动作校验/回放；离线、无模型。 | 局部融合；未升级到 1.7.0 的 @openmaic/dsl 0.14.0 | MINOR/MODERATE |
| generation 0.3.28 (outline/quiz/slide actions) | `services/learning-providers/openmaic/vendor/generation-0.3.28*`、`outline/quiz/slide workers` | 局部保留 0.3.28 生成/回放模块与 prompts；模型不可用时可离线重放既有结果。 | 局部融合；1.7.0 的 generation 0.3.38 未全量迁入 | MODERATE |
| scene-content 0.3.28-original | `services/learning-providers/openmaic/vendor/scene-content-0.3.28-original`、`scene/interactive workers` | 局部保留场景内容与交互生成/改写 worker；声明式优先，未知 HTML 不执行。 | 局部融合；新版本渲染/交互规则未全量对照 | MODERATE |
| @openmaic/editor 0.0.12 / pptx-dom 25.0.1 / pptx-importer 0.3.1 | `services/learning-providers/openmaic/vendor/editor-0.0.12, pptx-dom-25.0.1, pptx-importer-0.3.1` | 保留编辑器/PPTX DOM/导入依赖，供 PPTX 导入与场景结构；不启动完整编辑器 UI。 | 局部融合；1.7.0 升级 editor 0.0.16/importer 0.3.3，本地 PPTX 提取未全量接入 | MODERATE |
| prompts 1.3.0 interactive outline | `services/learning-providers/openmaic/vendor/prompts-1.3.0-interactive-outline`、interactive-outline worker | 局部保留交互大纲提示与 replay worker；真实模型调用需单独授权。 | 局部复用/提示来源；不声明模型已运行 | LOW/MODERATE |
| classroom 1.7.1 选择件 | `services/learning-providers/openmaic/vendor/classroom-1.7.1`、`frontend/src/presentation/openMaicCourseReview.ts`、`frontend/src/components/OpenMaicMoreBelow.tsx` | 从 v1.7.1 精确提交只取 course-end-actions 与 visible-client-rect；课程结束动作优先级、交互页提示，不引入完整 1.7.1 课堂/后端。 | 局部融合；模块级新于保留基线 1.3.0，但不是完整 1.7.1 | NARROW |
| 13 个 OpenMAIC replay/build workers | `services/learning-providers/openmaic/RUNTIME-CLOSURE.json` | 载明 vendors/workers 闭包；存在离线重放/构建路径。 | 有限能力；本轮未重跑；不能由清单宣称全课堂通过 | N/A |
| 四阶段 PBL v3、可运行编程项目与离线沙箱 | v1.7.0 release notes（官方）；AAOS 未见对应接入 | 未接入；AAOS 仅见 course-end 动作等窄件。 | 缺口 | MAJOR |
| 用户模型/Provider 传输上限与安全修复 | v1.7.1 release notes / GHSA-3qc9-r3w9-wqhp（官方） | 未迁入；1.7.0 还含旧 provider 字段/配置破坏性变更。 | 缺口/安全需评估 | PATCH/SECURITY |
| 本地 PPTX 提取、ElevenLabs 声音克隆、@openmaic/exporter、新模型目录 | v1.7.0 release notes（官方） | 未接入；本地已有独立 PPTX 工具链，不能冒称同一模块。 | 缺口 | MODERATE |
| 完整 Next.js 课堂 UI、PostgreSQL/存储迁移与 render service | v1.3.0/1.7.0 release notes；AAOS 界面权威 | 不导入完整独立 UI、不嵌入网页；AAOS 只用正式 React/Tauri 壳与既有路由。 | 明确不采用完整 UI/服务 | N/A |

**OpenMAIC 1.3.0 → 1.7.1 功能差异摘要（来自官方 release/CHANGELOG，未逐 PR 审计）：**

- 1.4.0：资产迁移 v4（保留文档资产）、存储/数据库迁移与旧版并行禁忌；模型/语音配置变更；新版首页等（见官方 CHANGELOG）。
- 1.5.0：新首页与通用发布；渲染/导出队列位置字段变更（见官方 CHANGELOG）。
- 1.6.0：PBL 导师陪伴/解释板、耐用视频导出、包化渲染（`@openmaic/renderer` 0.2.5、`@openmaic/editor` 0.0.14）、Provider 配置迁移、ChatGPT 登录预览等（[v1.6.0 release](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.6.0)）。
- 1.7.0：四阶段 PBL 课堂、可运行编程项目与离线沙箱、本地 PPTX 提取、ElevenLabs 声音克隆、MiniMax-M4/小米 MiMo Token Plan、模型图片/视频尺寸本地校验、`@openmaic/exporter`、provider 破坏性迁移、agent runner schema v5、媒体代理大小/超时安全（[v1.7.0 release](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.7.0)）。
- 1.7.1：仅 provider transport 解压后大小上限修复（8/32/64/200/256 MiB 分级、超大模型列表 502 不重试）与安全公告 GHSA-3qc9-r3w9-wqhp；无配置/数据库/API 变更（[v1.7.1 release](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.7.1)）。
- **AAOS 当前只接窄模块**：1.3.0 DSL/生成/replay/PPTX 导入等与 v1.7.1 的 `course-end`/`visible-client-rect` 两个选择件；未接四阶段 PBL 全流程、可运行编程项目、声音克隆、exporter、完整新 UI/服务/存储迁移。

## 3. DeepTutor：1.7.1 保留 vs 1.7.7 官方（逐模块）

| 模块 | 本仓真实落点/来源 | 实际接入/局部融合 | 缺口/未接 | 差距级别 |
| --- | --- | --- | --- | --- |
| 1.7.1 源码快照清单 | `services/learning-providers/deeptutor/upstream/DeepTutor-1.7.1-SOURCE-MANIFEST.json` | 历史清单列出 4,471 个文件。当前仓库在 `upstream/` 保留 9 个代码或提示文件及 `THIRD_PARTY_NOTICES.md`，没有整棵旧版本源码树。清单标记 runtime_integration=NOT_WIRED_BY_THIS_SNAPSHOT。 | 非运行；未完整接 1.7.7 | MAJOR（1.7.1 → 1.7.7） |
| 客观题评分 answers.py + grade_worker.py | `services/learning-providers/deeptutor/upstream/answers.py`、`grade_worker.py`、`tests` | 保留 1.7.1 原始评分函数并做有界 adapter；不启动 DeepTutor、不调模型；Core/UI 资格另行取证。 | 局部融合；仅客观评分窄路径；开放题/真实模型未验 | LOW |
| 问题规范与 question turn | `services/learning-providers/deeptutor/question_normalizer.py`、`question_turn_worker.py`、`frontend/src/api/core.ts learning_deeptutor_question_*` | 离线 question-step replay/规范化与 Core 操作/前端合同存在；模型生成仍需独立授权。 | 局部融合；课堂全链路/真实模型效能未验 | MODERATE |
| 练习导入 practice_import / importing.py | `services/learning-providers/deeptutor/practice_import.py`、`PRACTICE_IMPORT_UPSTREAM.md`、`frontend/src/api/core.ts learning_deeptutor_practice_import` | 1.7.1 importing 原件 + 有界导入适配，产出 Core Document 候选；不直写库。 | 局部融合；跨学科题库/格式全覆盖未验 | MODERATE |
| 教学反馈 teaching_feedback_worker.py | `services/learning-providers/deeptutor/teaching_feedback_worker.py`、`TEACHING_FEEDBACK_UPSTREAM.md` | 隔离、有限执行 1.7.1 反馈规则并更新调用方 profile；不启动产品/模型。 | 局部融合；反馈闭环/长期效果未验 | LOW/MODERATE |
| 响应恢复 response_recovery.py | `services/learning-providers/deeptutor/response_recovery.py`、`RESPONSE_RECOVERY_UPSTREAM.md` | 未注册的离线 adapter；不改 question-turn worker；不连 Core/模型/DB。 | 试验/候选；未注册为正式运行 | LOW |
| 候选 Document/读回 helpers | `services/learning-providers/deeptutor/candidate_document.py`、`candidate_readback.py`、`practice_candidate_document.py`、`practice_candidate_readback.py` | 私有离线准备与对比 helper；不发送请求、不读凭据、不授权。 | 试验/候选；非产品运行 | LOW |
| Mastery Path / 诊断 / 复习 / 错因 | v1.7.2–v1.7.6 release notes（官方）；AAOS 未见对应新版模块 | 未接入；AAOS 只有既有学习/练习/复习独立实现，不能冒称 DeepTutor 完整能力。 | 缺口 | MAJOR |
| 聊天内 PDF 预览/EPUB 附件/Notebook 导入/队列追问 | v1.7.6–v1.7.7 release notes（官方） | 未接入；AAOS 阅读器/预览是独立实现，不嵌入 DeepTutor UI。 | 缺口 | MODERATE/MAJOR |
| EduHub skills、LiteLLM/WebRouter/PaddleOCR/MinerU 等 Provider 扩展 | v1.7.5–v1.7.7 release notes（官方） | 未全量接入；已有模型/provider 资格与许可独立核对，不从 release 直推采用。 | 缺口/候选 | MODERATE |
| 桌面打包、PocketBase 会话迁移、运行时签名钥轮换 | v1.7.4–v1.7.7 release notes（官方） | 不导入其完整桌面壳/账号/存储；AAOS 不建第二产品/第二数据库。 | 明确不采用完整 UI/服务；安全公告需关注 | N/A |

**DeepTutor 1.7.1 → 1.7.7 功能差异摘要（官方 release notes/changelog）：**

- 1.7.2（2026-11-06）：Apple Silicon/Intel 与 Windows 安装包；选中文字朗读；模型配置/精通之路/检索/更新可靠性；设置发现模型与批量导入、命令面板、文档按需加载、BM25 点号标识、Notebook/收藏只读工具。
- 1.7.3（2026-11-16）：阅读连续缩放与更稳批注；书籍编辑 diff 前审；搜索增加 DeepSeek/SpecStream/SearchApi；配置 ACP 进程作为本地子 agent；练习/精通路径保留上下文；桌面升级试用与回滚。
- 1.7.4（2026-11-20）：桌面安全更新，替换运行时签名密钥（凭证暴露后轮换）；新公钥验证、旧运行时备份与回退。
- 1.7.5（2026-12-03）：Linux x64 桌面包；macOS 原生标题栏；LiteLLM/WebRouter/WorkBuddy Provider；中文繁体/波斯语等。
- 1.7.6（2026-12-10）：聊天内显示知识库图；Mastery Path 保留原写作答案、可编辑主题材料；EduHub 技能 PR；PDF 超链接、移动拍照输入、DeepSeek TTS/Atlas/Volcengine/Doubao/PaddleOCR/WebRouter；独立 Manim 环境。
- 1.7.7（2026-12-12/13）：流式时排队追问；聊天内引用 PDF 预览；EPUB 附件；Notebook 导入 Word/Markdown/PDF 文字；OCR 前置扫描；删页子页上移；流空闲超时、Math Animator 超时、MinerU 设置、GLM-5.3/5.4、Fake-IP 代理；EduHub 浏览与 PocketBase 会话迁移。
- **AAOS 当前只接 1.7.1 的窄模块**：客观评分、问题规范/turn、练习导入、教学反馈、响应恢复候选、候选文档/读回 helper；1.7.2–1.7.7 的 Mastery Path、聊天 PDF/EPUB/Notebook、队列追问、Provider 扩展、桌面/数据库迁移均未接入。（[v1.7.7 release](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.7)、[v1.7.6](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.6)、[v1.7.4](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.4)）

## 4. 许可、来源与边界

- **OpenMAIC：MIT**（LICENSE 1065 B，SHA-256 `ba252563743227138231604c9138dd400faca5a10c3cf206b466e5466c565a19`）；子包 `@openmaic/*` 各自 package/许可证随 vendor ORIGINALS 核验；模型、媒体、部署资源与云额度另计。
- **DeepTutor：Apache-2.0**（LICENSE 11,408 B，SHA-256 `cd2f54e1e5066644023203dcbd956776a9f4ef6eb8b6225afe1ffa2d380fede4`）；选件与第三方声明保留在 `upstream/`，模块适配保留版权与 NOTICE。模型、服务商及技能的许可另核。
- **不导入完整独立 UI、不嵌入网页冒充**：两项目均保留来源/模块级适配，不运行其完整产品壳、账号、PocketBase 或第二数据库；SSO/移动端/完整课堂 UI 不进入正式产品。
- 上游版本每天可能变化；本文件 as-of 2026-12-27，后续实施前须重新核对官方 release/tag、commit、子包许可与 NOTICE，不得把本页版本当永久最新。未查到/未运行的均保持 UNVERIFIED。

## 5. 132 条研究记录含重复的对应关系（110 + 14 + 8）

研究归档为[2026-12-25 公开档案](../../reports/history/aaos-research-20261225/README.md)；132 条 = 四份分域 22+40+24+24=110，另 14 条官方补充，另 8 条 MUSE R11 独立复核去重补充；**含交叉重复，不是 132 个独立应用，更不是 132 项集成**。

| 域 | 记录数 | 归档文件 |
| --- | ---: | --- |
| 资料与知识管理（PKM） | 22 | `reports/history/aaos-research-20261225/01-竞品分域/01-PKM-知识与资料/AAOS-PKM-22竞品矩阵-20261225.csv` |
| 教学与人的学习 | 40 | `reports/history/aaos-research-20261225/01-竞品分域/02-教学与人的学习/01-竞品矩阵.csv` |
| AI 双向学习 | 24 | `reports/history/aaos-research-20261225/01-竞品分域/03-AI双向学习/AAOS-24对标项目矩阵.csv` |
| 科研工程复现实践 | 24 | `reports/history/aaos-research-20261225/01-竞品分域/04-科研工程复现实践/AAOS-科研工程可复现竞品矩阵.csv` |
| 官方补充 | 14 | `reports/history/aaos-research-20261225/04-补充官方基准.csv` |
| MUSE 独立复核补充 | 8 | `reports/history/aaos-research-20261225/01-竞品分域/05-MUSE独立复核补充/AAOS-MUSE-R11非重复补充8项.csv` |
| **合计（含重复）** | **132** | 见下 CSV |

- 按名称规范化后的去重口径：126 个不同名称、6 个重复组、覆盖 12 条记录；重复是同一产品/标准在多个分域/补充中被重复研究，不代表多个集成。
- 逐条 132 行映射（域名、记录名、版本/日期、许可/条款、官方 URL、AAOS 原对应列、归档路径、原表行号、重复组）见[AAOS-RESEARCH-132-MAPPING.csv](AAOS-RESEARCH-132-MAPPING.csv)。该 CSV 仅抄录原表对应列，不新增能力 ID；能力/页面唯一正本仍为[535 映射](AAOS-CAPABILITY-INTERFACE-MAP.md)与 placement。
- **证据分层**：本轮（2026-12-27）只做归档清点/映射与上游 release/tag 核验；132 条研究记录本身是 2026-12-25 的历史研究来源（A0/A1 官方资料与源码观察），不是本轮运行、集成或验收证据；未逐条重新联网核对 132 个上游的当日最新版本。供应链 83 项采用等级见[组件采用](AAOS-COMPONENT-ADOPTION.md)，与本研究记录不互相替代。
- 重复最多的名称（规范化分组，前 20）：jupyterlab×2；livebook×2；perplexitylearnmode×2；ragflow×2；remnote×2；weknora×2。

## 6. 与学习吸收登记的对应

[AAOS-LEARNING-ABSORPTION.json](AAOS-LEARNING-ABSORPTION.json) 按 9 组能力（涉及 41 个既有 ID 条目）登记固定原件伴读、诊断/路径、教材/大纲、课件/课堂、互动演示、练习/评分/复测、复习、课堂迁出、模型传输；本文件逐模块差距与 9 组重叠但不新增编号。各组 owner 当前文件、对象与剩余验证项以该 JSON 为准；其中每组的 `remaining` 仍为待验，不能因本文件写入而改为通过。

## 7. 本轮未验与后续

- 未运行 OpenMAIC/DeepTutor 产物或新版服务；未下载/安装最新上游；未调用模型；未将任何新模块接入产品。
- 未逐 PR 审计 1.3.0→1.7.1、1.7.1→1.7.7 的全部提交；仅核对官方 release/tag/CHANGELOG 与本仓保留源码。
- 自签日期 2026-12-27；如上游发布更新，需重新核验。后续逐项接入仍归唯一执行记录与[开放缺口](AAOS-OPEN-GAPS-20261227.md)的 UF05/H01 等入口。

复生成/校验：`python -B scripts/maintenance/generate_capability_interface_docs.py --check`。
