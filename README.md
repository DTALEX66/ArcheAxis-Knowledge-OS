# 星环知识系统（ArcheAxis Knowledge）

## 分支说明（2026-12-28 复核）

**当前开发、接手与重新检出唯一入口是 `integration/aaos-current`，先读实时远端 HEAD/tree 与 [PROJECT_CURRENT.md](PROJECT_CURRENT.md)。** `main` 是受保护的旧冻结主线，尚未晋升；`archive/aaos-history` 仅供历史追溯与恢复。以下不是产品完成率或发布声明。0.6.14 历史修复与未过门禁见[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227)；当前合流范围及受测身份见[集成恢复记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integration-recovery-20261228)。

| 分支 | 时间范围与内容 | 使用与状态 |
| --- | --- | --- |
| [`main`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) | 2026-12-26 由仍有失败项的冻结候选正常快进；旧 `main` `e094837a…` 保留为祖先。 | **受保护的旧冻结主线，非最新开发入口**。同一候选完成前后端、安全、原生、独立恢复、视觉及 `a0-gates` 后，按正常门禁与 Owner 授权晋升；不得强推或绕过。 |
| [`release/aaos-authority-20261226` 冻结提交](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0) | 2026-12-26 CODEX 前端、DSH 后端/合同和治理合流的历史冻结候选；其原始提交与当时的 `main` 相同。 | **仅历史审计身份**，不代表最新候选或发布。旧引用退役后仍按固定 SHA 恢复。 |
| [`archive/aaos-history`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/archive/aaos-history) | 已核验的旧 `main`、旧分支/标签、DOT 脱敏项目记忆、治理快照及已保全独有成果。新增诊断证据、原件和退出引用按[云端仓库治理](docs/current/AAOS-CLOUD-REPOSITORY.md)核验。 | **仅历史保全**，不是当前规则、运行、构建或发布分支；不整体反向合入。 |
| [`integration/aaos-current`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current) | 2026-12-21 建立，12-26 原 `0c23b377…` 快照封存，12-27 以新候选重新启用同名集成线，承载当前前后端和双端实现。 | **当前唯一开发合流／重新检出入口**。后继源码以实际远端 HEAD/tree 和同版回执为准。未正式验收、未授权发布，整体仍 `PARTIAL`。 |

现行任务和资格从 [PROJECT_CURRENT](PROJECT_CURRENT.md)、[SUP-045 及后继决定](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-two-lane-delivery-20261225)、[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json) 与 [唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integration-recovery-20261228) 进入。2026-12-26 的目录、SBOM、分类与架构门修复是[历史治理记录](docs/current/AAOS-REPOSITORY-GOVERNANCE-20261226.md)，不当作今日验收。最终只保留上述三个角色引用；诊断与旧引用须先完成精确归档、可达性及证据保全，再按授权退役。最新候选、安全风险和未过门禁以实际同一提交证据为准。

云端分支、接手和归档：见[云端仓库治理](docs/current/AAOS-CLOUD-REPOSITORY.md)。

> **接手本项目先读 [PROJECT_CURRENT.md](PROJECT_CURRENT.md)。** 由此进入产品定义、唯一闭环 V3、现行授权、验收证据和可复制的新会话交接。最新开发、界面/扩展规划与主线晋升条件见 [SUP-045 双线实施与合流](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-two-lane-delivery-20261225)。

本地优先的个人 Human–AI 双向知识与学习工作台：以资料与知识对象为中心，贯通多源比较、人的学习与表达、AI 的知识提炼、授权采用、实际使用、纠正与独立复测。

[产品身份 V2.3](docs/truth/PRODUCT_IDENTITY_V2.md)与[唯一闭环 V3](docs/truth/CLOSED_LOOP_DEFINITION.md)是定位与验收单源。

保留原件便于回查识别、转换和整理中的错误；通过百科、社区、论坛及学术等公开来源搜索比较，呈现一致、差异和待核实内容，支持持续修订。来源记录用于回查与纠错，单份原件、网络结果或模型回答均不自动具有唯一事实权威。普通保存、展示和学习不等待联网核验或人工事实审批；实际来源覆盖、限流与失败状态按运行结果说明。新任务包定位、目标及来源见[Owner选择记录](workspace/intake/20261101-positioning-loop-update/README.md)；定位与规则见[产品身份](docs/truth/PRODUCT_IDENTITY_V2.md)、[内容规范](PROJECT_CONTRACT.yaml)和[AI 知识转化决定](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#二十六任意领域ai工作内容转化为知识2026-11-01)。

人类侧贯通资料、研究、学习与表达；AI侧将任意领域AI工作中的可复用内容、成果、问题、错误、解决办法、工作流、规范及更新转化为知识候选，沿既有治理流程进入授权使用、反馈、纠正和复测。编程只是示例；原始会话与运行上下文仍留在来源系统。会话与任务面板是交互入口，内容校验、人类掌握和AI采用分别呈现。专业制作/科研执行在外部完成，AAOS承接目标、计划、可选成果、反馈和复习。现行七项一级导航为「工作台｜我的资源｜资料库｜学习库｜研究库｜AI 库｜协作」。我的资源（P23）是四库之上的统一索引和共性管理入口，不是第五个业务库；专业能力仍按四库主责归属。四库顺序按[SUP-041 工作台与四库](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-four-libraries-20261219)；现行澄清见[AI知识转化决定](workspace/intake/20261101-ai-knowledge-conversion/README.md)，这是产品目标，实际资格另验。

执行范围读[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)，实际进度、候选版本与未验项读[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)。[新会话交接](docs/current/AAOS-AGENT-HANDOFF-CURRENT.md)包含项目过程和接续提示词。

正式宿主是 `frontend/`（React/TypeScript/Vite）和 `src-tauri/`（Tauri 2）。Rust Core 是 SQLite/CAS 唯一写者，Python workers 隔离运行。普通文档保存不以模型或云核验为前置；候选知识的人工接受另行执行。详见[合同](PROJECT_CONTRACT.yaml)及[当前架构](docs/architecture/CURRENT_ARCHITECTURE.md)。

## 能力范围与验证

四库业务共享原件、来源和固定版本，工作台及我的资源按各自职责聚合，不要求所有资料先经过研究再进入学习。资料库含检索与校对，学习库覆盖讲解、实践、反馈与复习，AI 库覆盖知识候选、评测、采用、纠正与独立复测。两条学习链同等验收；第三方工具和 AI-WORK-LAB 均不构成 AAOS 的运行前置。

- [现行能力蓝图](docs/current/AAOS-CAPABILITY-BLUEPRINT.md)按领域整理已有功能。[增强与扩展池](docs/current/AAOS-CAPABILITY-BLUEPRINT.md#增强与扩展池)列出可选适配、参考方案和启用条件。
- [目录用途与兼容路径](docs/README.md#目录用途与兼容路径)区分正式宿主、供体、交付脚本和兼容包。
- [旧版能力介绍与来源](docs/history/aaos-capability-blueprint-20261213/README.md)保留原编号和历史说明。[项目资料与实施收敛](docs/current/AAOS-PROJECT-CLOSURE-20261018.md)用于查找历史依据。

## 安装与源码入口

当前无公开 Windows 安装包，请勿使用历史 Release 链接；历史发布记录仅供追溯，不据此宣称该版本已发布、安装或完成整体验收。日后有经批准且同版本验收的安装包，再核对公布的 SHA-256 后运行。安装位置、数据保留和便携副本见 [Windows 安装说明](desktop/README.md)。根目录的 `run_all`、`run_windows` 脚本仅启动兼容版 Python 服务。加 `--help` 可查看命令，不会安装依赖或迁移数据。

| 需要处理的内容 | 从这里进入 |
| --- | --- |
| 界面设计与修改 | [唯一 UI 设计入口](docs/current/AAOS-UI-AUTHORITY.json) · SUP-044 |
| 客户端实现与桌面启动 | [frontend](frontend/) · [src-tauri](src-tauri/) |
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

现行测试范围与证据边界读[验证策略](docs/VERIFICATION_POLICY.md)；当时的轮次与缺口见[2026-10-18 历史审计覆盖](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/repository-hygiene-20261221/audit-coverage-20261018.source.md)，实施与待验收项读[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)。旧阶段数量、运行观察和失败收据保存在[历史入口](docs/history/README.md)，不代表当前源码、真实模型、CI或安装资格。

## 📊 项目状态

当前状态、候选身份和未完成项见[2026-12-28 当日及前序对话复核](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#owner-audit-reconciliation-20261228)与唯一执行记录。安装、真实服务、人工签收与正式发布分别核实。

### 历史材料

- **Historical snapshot: pre-R6 Research implementation**：旧研究与Python-era实现只作为行为供体，参见[历史状态](docs/history/repository-consolidation-20261019/legacy-docs/PROJECT_STATUS.md)；当前职责按正式宿主与活动指针解释。
- **Historical snapshot: pre-R6 program roadmap**：旧阶段与未来规划见[历史蓝图](docs/history/repository-consolidation-20261019/legacy-docs/FUTURE_EXECUTION_BLUEPRINT.md)，不作为今天的完成证据或第二条执行队列。

## 🤝 贡献

欢迎贡献！请查看 [贡献指南](docs/CONTRIBUTING.md)

## 📝 更新日志

`frontend/package.json` 的源码版本为 `0.6.14`（历史沿用，当前不修改）。Owner 于 2026-12-28 18:51 明确未来产品从 V0.1 规划，本轮只开发、合流与验收，不发布、不创建发布标签、不更新实际版本号。内部复验轮次不是产品版本；构建并不等于发布。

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
