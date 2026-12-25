# 星环知识系统（ArcheAxis Knowledge）

## 分支说明（历史归档，2026-12-25）

**这是封存的历史分支，不是当前项目。** 下方旧 README 原文字样均为当时快照，其中关于“当前”“接手”“安装”的描述只供查证，不授予现行开发、安装或发布权限。请勿把本分支合并到 `main`。

| 分支 | 时间范围与内容 | 使用与状态 |
| --- | --- | --- |
| [`integration/aaos-current`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current) | 2026-12-21 建立集成入口，接续当日桌面与手机交接；2026-12-23 云端治理，2026-12-25 SUP-044/SUP-045、现行权威与开发候选持续更新。继承较早正式源码及必要历史证据。 | **唯一现行开发线**：桌面、Rust Core、Python workers、手机伴侣、规划与治理；真实同版本联动、视觉和真机验收未全部放行。 |
| [`archive/aaos-history`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/archive/aaos-history) | 已明确登记的来源至少覆盖 2026-08-05 至 2026-12-21（旧分支、版本标签与冻结记录）；12-21 集中归档 25 条头引用（含旧 main）、32 枚标签；12-25 补存旧权威与退役 Tide-Liquid 原件。 | **仅历史保全**：原 Git 祖先、标签对象记录、旧设计、旧权威、报告、恢复索引；不是现行规范、运行、构建或发布分支；清单之外的材料不得宣称已全部归档。 |
| [`main`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) | 当前冻结在 2026-12-14 的稳定基线 [`e094837a`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/commit/e094837ab0932e307e08843b32dc5446abbe0a7c)。 | 保留稳定原基线；现行集成满足同候选验收及归档条件后才晋升，不提前更新。 |

- [原引用与恢复索引](docs/history/branch-consolidation-20261221/README.md)、[`refs.json`](docs/history/branch-consolidation-20261221/refs.json)、[`tag-objects.json`](docs/history/branch-consolidation-20261221/tag-objects.json)：保留登记原引用及指向，按完整 SHA 恢复，不把旧标签称为可下载版本。
- [2026-12-25 旧权威与 Tide-Liquid](docs/history/owner-scope-pre-SUP045-20261225/README.md)：12 份旧权威原 Git blob、12,087,448 字节归档及完整历史恢复提交 `c367786f73b24e6843622601f8d027109e6ae30d`；[历史资料统一入口](docs/history/README.md)收集较早审计、任务包、旧实现及说明。
- 本地独立恢复：`git fetch origin archive/aaos-history`；依清单执行 `git show <完整提交>` 或 `git switch -c recover/<名称> <完整提交>`。不覆盖正式工作树；核文件原 blob/校验清单，不复制本机真实数据或未审材料。
- 现行工作请进入 [integration/aaos-current / PROJECT_CURRENT](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/PROJECT_CURRENT.md)。

> **接手本项目先读 [PROJECT_CURRENT.md](PROJECT_CURRENT.md)。** 由此进入产品定义、唯一闭环 V3、现行授权、验收证据和可复制的新会话交接。

本地优先的个人 Human–AI 双向知识与学习工作台：以资料与知识对象为中心，贯通多格式整理、多源比较、学习与表达和 AI 资产复用。

保留原件便于回查识别、转换和整理中的错误；通过百科、社区、论坛及学术等公开来源搜索比较，呈现一致、差异和待核实内容，支持持续修订。来源记录用于回查与纠错，单份原件、网络结果或模型回答均不自动具有唯一事实权威。普通保存、展示和学习不等待联网核验或人工事实审批；实际来源覆盖、限流与失败状态按运行结果说明。新任务包定位、目标及来源见[Owner选择记录](workspace/intake/20261101-positioning-loop-update/README.md)；定位与规则见[产品身份](docs/truth/PRODUCT_IDENTITY_V2.md)、[内容规范](PROJECT_CONTRACT.yaml)和[AI 知识转化决定](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#二十六任意领域ai工作内容转化为知识2026-11-01)。

人类侧贯通资料、研究、学习与表达；AI侧将任意领域AI工作中的可复用内容、成果、问题、错误、解决办法、工作流、规范及更新转化为知识候选，沿既有治理流程进入授权使用、反馈、纠正和复测。编程只是示例；原始会话与运行上下文仍留在来源系统。会话与任务面板是交互入口，内容校验、人类掌握和AI采用分别呈现。专业制作/科研执行在外部完成，AAOS承接目标、计划、可选成果、反馈和复习。五稳定入口为工作台、资料与知识、研究与比较、学习与表达、AI助手；现行澄清见[AI知识转化决定](workspace/intake/20261101-ai-knowledge-conversion/README.md)，这是产品目标，实际资格另验。

执行范围读[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)，实际进度、候选版本与未验项读[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)。[新会话交接](docs/current/AAOS-AGENT-HANDOFF-CURRENT.md)包含项目过程和接续提示词。

正式宿主是 `frontend/`（React/TypeScript/Vite）和 `src-tauri/`（Tauri 2）。Rust Core 是 SQLite/CAS 唯一写者，Python workers 隔离运行。普通文档保存不以模型或云核验为前置；候选知识的人工接受另行执行。详见[合同](PROJECT_CONTRACT.yaml)及[当前架构](docs/architecture/CURRENT_ARCHITECTURE.md)。

六项核心能力对话增量、V01、FT01–04仍按活动指针冻结或暂停；Owner 已要求小栖/ASTRYN直接并入本项目，见[整合决定](workspace/intake/20261018-xiaoqi-in-project.md)。发布、Green替换和真实数据覆盖分别按活动指针的现行授权与候选条件执行。

[项目资料与实施收敛](docs/current/AAOS-PROJECT-CLOSURE-20261018.md)汇集历史保全、权威任务包、会话索引、88个跟踪ID及开源吸收/延期/拒绝依据；原始资料与恢复包保全在项目内部忽略区，公开结论与源码单独审查。

## 能力范围与验证

以下为能力方向与已有组件概览，各格式的实际摄入、编辑、往返、学习效果和安装资格需按执行记录分别验收；组件存在不代表整个流程已完成。

### 📚 多格式支持
- **PDF阅读器**: PDF渲染和导航组件
- **EPUB阅读器**: 章节段落解析
- **音视频播放**: 本地媒体播放支持
- **文档编辑**: Markdown编辑器

### 🧠 智能学习系统
- **FSRS算法**: 间隔重复调度组件；实际学习效果单独评估
- **学习卡片**: 创建、复习、统计
- **记忆追踪**: 稳定性和难度动态调整
- **复习提醒**: 到期卡片智能推荐

### 🤖 AI助手 - 小栖
AI侧还承担任意领域工作经验转知识、知识治理及实际采用/纠正复测；下面会话能力只是交互部分，完整目标沿现行闭环验收。

- **智能对话**: AI驱动的知识助手
- **上下文感知**: 基于当前文档的对话
- **学习辅助**: 知识点提取和解释

### 📤 文件上传
- **拖拽上传**: 现代化的上传体验
- **多格式支持**: PDF, EPUB, 音频, 视频
- **去重处理**: SHA256哈希防重复
- **批量上传**: 一次上传多个文件

## 安装与源码入口

Windows 用户请从已验收的候选下载对应的安装器，核对公布的 SHA-256 后运行。安装位置、数据保留和便携副本见 [Windows 安装说明](desktop/README.md)。根目录的 `run_all`、`run_windows` 脚本仅启动兼容版 Python 服务。加 `--help` 可查看命令，不会安装依赖或迁移数据。

| 需要处理的内容 | 从这里进入 |
| --- | --- |
| 正式界面与桌面启动 | [frontend](frontend/) · [src-tauri](src-tauri/) |
| 命令桥、真实后端与存储 | [宿主适配](desktop/src-tauri/) · [Rust Core](crates/) |
| 原件解析与课程生成 | [Python workers](services/python-workers/) · [学习服务](services/learning-providers/) |
| 本地构建与安装验收 | [运行命令](scripts/runtime/) · [原生验收](scripts/probes/) · [安装脚本](desktop/scripts/) |

## 开发入口

从源码安装需要 Python 3.11.5 或更高版本。Windows 桌面安装器自带 Python 运行环境。

先读[共享资源与工具链索引](docs/SHARED_RESOURCE_PATH_INDEX.md)、[运行交付索引](docs/RUNTIME_DELIVERY_AUTHORITY_INDEX.md)和[验证规则](docs/VERIFICATION_POLICY.md)，优先使用项目现有环境及lockfile。Python-era FastAPI入口属于兼容/供体路径，不能替代正式Tauri宿主启动与验证。

在已准备依赖的项目根目录构建正式前端：

```powershell
node scripts/runtime/frontend.mjs build
```

构建输出由项目运行路由保存到 `.project-local/`。构建通过不证明安装版、真实模型或原生完整旅程通过。

## 📖 文档

- [正式宿主与命令边界](src-tauri/README.md)
- [当前构建、运行与交付入口](docs/RUNTIME_DELIVERY_AUTHORITY_INDEX.md)
- [2026-10-18 会话整合（历史）](docs/current/AAOS-SESSION-RECONCILIATION-20261018.md)
- [原始资料与归档入口](AAOS-资料索引.md)
- [文档权威索引](docs/DOCUMENTATION_AUTHORITY_INDEX.md)
- [文档身份路由](docs/current/AAOS-AUTHORITY-ROUTES.json)

## 🏗️ 架构

```
正式宿主 (Tauri 2 + React + TypeScript)
    ↓
受认证的有限命令桥接
    ↓
Rust Core（SQLite/CAS唯一写者）
    ↓
隔离 Python workers（解析、转换等）
```

## 🧪 测试

```powershell
# 项目根目录；run-id每次使用新的值
.venv/Scripts/python.exe -B scripts/runtime/dev.py --run-id <unique-run-id> -- node frontend/node_modules/vitest/vitest.mjs run --root frontend
```

测试范围与证据边界读[审计覆盖说明](docs/current/AAOS-AUDIT-TEST-COVERAGE-20261018.md)，实施与待验收项读[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)。旧阶段数量、运行观察和失败收据保存在[历史入口](docs/history/README.md)，不代表当前源码、真实模型、CI或安装资格。

## 📊 项目状态

当前为 **PARTIAL**，不以测试数量或候选目录条数计算产品完成率。

### 待完成
- [ ] 性能监控接入实际视图与资源实测
- [ ] 完整键盘、焦点、状态及主题可访问性验证
- [ ] 前后端合同、常用格式和人机学习的剩余整任务验收
- [ ] 同版本原生旅程、重启/恢复及真实交付资产

### 历史材料

- **Historical snapshot: pre-R6 Research implementation**：旧研究与Python-era实现只作为行为供体，参见[历史状态](docs/history/repository-consolidation-20261019/legacy-docs/PROJECT_STATUS.md)；当前职责按正式宿主与活动指针解释。
- **Historical snapshot: pre-R6 program roadmap**：旧阶段与未来规划见[历史蓝图](docs/history/repository-consolidation-20261019/legacy-docs/FUTURE_EXECUTION_BLUEPRINT.md)，不作为今天的完成证据或第二条执行队列。

## 🤝 贡献

欢迎贡献！请查看 [贡献指南](docs/CONTRIBUTING.md)

## 📝 更新日志

`frontend/package.json` 的源码版本为 `0.6.14`；不据此宣称该版本已发布、安装或完成整体验收。

查看完整[更新日志](CHANGELOG.md)

## 📄 许可证

MIT License - 查看 [LICENSE](LICENSE) 文件

## 🙏 致谢

- FSRS算法: [FSRS项目](https://github.com/open-spaced-repetition/fsrs-rs)
- UI框架: React, Vite
- 正式核心与宿主: Rust Core、Tauri；FastAPI保留兼容/供体用途

---

**开发中 / PARTIAL**；交付时间以剩余任务和实际验收为依据。

仓库: https://github.com/DTALEX66/ArcheAxis-Knowledge-OS
