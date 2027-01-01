<div align="center">

<img src="./docs/assets/aaos-beta-banner.svg" alt="ArcheAxis Knowledge · V0.1 BETA · Coming soon" width="100%">

# 星环知识系统

**ArcheAxis Knowledge：让知识有迹可循，让人与 AI 持续成长。**

本地优先　·　人机双向学习　·　自主研究　·　开放源码

**V0.1 BETA（内部测试版）**　｜　筹备中 · Coming soon

[产品定位](docs/truth/PRODUCT_IDENTITY_V2.md)　·　[能力蓝图](docs/current/AAOS-CAPABILITY-BLUEPRINT.md)　·　[开发接手](PROJECT_CURRENT.md)　·　[反馈与建议](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/issues)

</div>

---

## 知识不止于收藏

星环知识系统面向个人学习者、研究者与知识工作者。以资料和知识对象为中心，为整理、阅读、学习、研究和 AI 知识复用提供同一个工作环境。

你可以由一份资料开启学习，也可以从一个问题出发研究；不必被要求走完一套预设流程。

<table>
<tr>
<td width="33%"><h3>01　知识归你掌握</h3><p>本地数据、原件、固定版本和精确位置构成知识的来源记录，便于回查、比较和修订。</p></td>
<td width="33%"><h3>02　学习不被流程束缚</h3><p>按自己的目标开展阅读、练习、复习与研究。需要时再连接观点、证据和结论。</p></td>
<td width="33%"><h3>03　人与 AI 共同学习</h3><p>将可复用成果与经验转为知识候选，经授权采用、实际使用、反馈、纠正与复测。</p></td>
</tr>
</table>

## 一套工作空间 · 四个业务库

| 一级入口 | 设计目标 |
| :--- | :--- |
| **工作台** | 最近使用、续读、学习与研究安排 |
| **我的资源** | 跨库统一索引、收藏和共性管理 |
| **资料库** | 原件、阅读编辑、版本、来源与引用 |
| **学习库** | 讲解、课件、实践、反馈与复习 |
| **研究库** | 研究材料、主张、证据、核对与关联 |
| **AI 库** | 知识候选、评测、授权采用、实际使用、纠正与复测 |
| **协作** | 协作与成果交接的能力入口 |

四个主要业务库是资料库、学习库、研究库和 AI 库；我的资源是统一索引而不是第五个业务库。以上为产品设计目标，不代表所有业务细项已通过发行验收。外部专业软件承担专业制作和科研执行，AAOS 接续目标、结果、反馈及复习，不替代专业工具，也不以 AI-WORK-LAB 为运行前置。

[产品身份 V2.3](docs/truth/PRODUCT_IDENTITY_V2.md)与[唯一闭环 V3](docs/truth/CLOSED_LOOP_DEFINITION.md)是定位和验收依据；[内容合同](PROJECT_CONTRACT.yaml)说明来源、数据与知识采用边界。

---

## V0.1 BETA · 即将内测

> **尚未公开发布，不提供公开内测下载。** 当前源码版本为 `0.1.0`，产品标识为 **V0.1 BETA（内部测试版）**。构建、安装、业务闭环、真实模型和可信发行分别核实；历史标签、历史回执及源码测试不能代替本次候选的发行资格。

| 平台 | 当前资格 |
| :--- | :--- |
| **Windows** | **待验收 / HOLD** · 此次候选仍需完成相应原生安装、业务与数据回读验收 |
| **macOS** | **待验收 / HOLD** · 原生宿主与依赖适配继续核对，尚无完整安装版资格 |
| **Android** | **待验收 / HOLD** · 移动端与 PWA 候选验证须按真实环境独立完成 |
| **iOS / iPadOS** | **待验收 / HOLD** · 尚需真实适用的移动运行环境验证 |

历史 `v0.6.14` 与回执保留原身份，不作为 V0.1 BETA；不得自动降级覆盖旧安装或旧用户数据。旧版迁移需独立备份、授权及恢复验收。内部候选不应用于不可信资料或正式生产。将来正式公布安装入口、适用平台、已验证范围与 SHA-256 校验信息。

## 本地优先 · 开放技术

<div align="center">

**React · TypeScript · Vite　│　Tauri 2 · Rust　│　SQLite · Python Workers**

</div>

正式宿主通过有限的命令桥接至 Rust Core；SQLite/CAS 由 Rust Core 统一写入，Python workers 隔离完成资料解析、转换等任务。普通保存与学习不以模型或云端核验为前置；候选知识的接受另行授权。本地、云端和自托管模型为可选接入方向，具体能力按真实验证开放，不绑定单一模型供应商。

| 项目资料 | 入口 |
| :--- | :--- |
| 产品定位、能力范围 | [产品定位](docs/truth/PRODUCT_IDENTITY_V2.md) · [能力蓝图](docs/current/AAOS-CAPABILITY-BLUEPRINT.md) · [增强与扩展池](docs/current/AAOS-CAPABILITY-BLUEPRINT.md#增强与扩展池) |
| 当前开发与接手 | [PROJECT_CURRENT](PROJECT_CURRENT.md) · [活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json) · [新会话交接](docs/current/AAOS-AGENT-HANDOFF-CURRENT.md) |
| 架构、实现与运行 | [当前架构](docs/architecture/CURRENT_ARCHITECTURE.md) · [正式宿主](src-tauri/README.md) · [运行与交付](docs/RUNTIME_DELIVERY_AUTHORITY_INDEX.md) |
| 开发源码 | [前端](frontend/) · [宿主](src-tauri/) · [核心](crates/) · [Worker](services/python-workers/) |
| 目录与验收治理 | [目录索引](docs/DIRECTORY_AUTHORITY_INDEX.md) · [文档身份路由](docs/current/AAOS-AUTHORITY-ROUTES.json) · [验证策略](docs/VERIFICATION_POLICY.md) |

<details>
<summary><strong>源码开发、构建和测试</strong></summary>

### 接手本项目

先读 [PROJECT_CURRENT.md](PROJECT_CURRENT.md)，再沿[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)、[SUP-054](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-final-integration-20261230) 与[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#final-integration-20261230)核对当前任务、实际分支和未过门禁。界面设计采用[唯一 UI 入口](docs/current/AAOS-UI-AUTHORITY.json)。目录与兼容数据按[目录用途](docs/README.md#目录用途与兼容路径)处理。

正式桌面使用 Tauri 2；原根目录的 `run_all`、`run_windows` 兼容启动器已迁入 [scripts/launch/](scripts/launch/)，仅用于 Python-era 服务，不能代替正式宿主的构建或验证；`--help` 可查看命令，不会安装依赖或迁移数据。

### 构建及测试

从源码安装需要 Python 3.11.5 或更高版本；Windows 桌面安装器自带 Python 运行环境。先读[共享资源与工具链](docs/SHARED_RESOURCE_PATH_INDEX.md)、[运行交付索引](docs/RUNTIME_DELIVERY_AUTHORITY_INDEX.md)、[Windows 安装说明](desktop/README.md)与[验证规则](docs/VERIFICATION_POLICY.md)，优先使用项目现有环境及 lockfile。

在依赖已经准备好的仓库根目录构建前端：

```powershell
node scripts/runtime/frontend.mjs build
```

项目测试示例（每次使用独立 run-id）：

```powershell
.venv/Scripts/python.exe -B scripts/runtime/dev.py --run-id <unique-run-id> -- node frontend/node_modules/vitest/vitest.mjs run --root frontend
```

输出由运行路由存放于 `.project-local/`。构建成功不等于安装、真实模型或完整业务旅程通过。

正式实现：[宿主适配](desktop/src-tauri/) · [学习服务](services/learning-providers/) · [原生验收](scripts/probes/) · [安装脚本](desktop/scripts/) · [运行命令](scripts/runtime/)。

</details>

<details>
<summary><strong>分支与历史工程资料</strong></summary>

| 分支 | 职责 |
| :--- | :--- |
| [main](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) | 公共主线与正式发行入口，V0.1 BETA 尚未发布 |
| [integration/aaos-current](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current) | 当前开发、整合及恢复入口；接续前核对实际 HEAD |
| [archive/aaos-history](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/archive/aaos-history) | 历史保全与恢复，非当前发布依据 |

云端治理见[仓库治理记录](docs/current/AAOS-CLOUD-REPOSITORY.md)与[目录退休索引](docs/DIRECTORY_AUTHORITY_INDEX.md#directory-retirement-20261230)，分支同步以 GitHub 实际读回为准，不由分支名推定产品资格。

- [原冻结提交](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0)与[原治理记录](docs/current/AAOS-REPOSITORY-GOVERNANCE-20261226.md)只供恢复。
- [来源选择记录](workspace/intake/20261101-positioning-loop-update/README.md) · [AI 知识转化决定](workspace/intake/20261101-ai-knowledge-conversion/README.md)。
- [历史能力蓝图](docs/history/aaos-capability-blueprint-20261213/README.md) · [历史实施收敛](docs/current/AAOS-PROJECT-CLOSURE-20261018.md) · [会话整合](docs/current/AAOS-SESSION-RECONCILIATION-20261018.md) · [原始资料](AAOS-资料索引.md)。
- [历史状态](docs/history/repository-consolidation-20261019/legacy-docs/PROJECT_STATUS.md) · [历史路线图](docs/history/repository-consolidation-20261019/legacy-docs/FUTURE_EXECUTION_BLUEPRINT.md) · [历史审计覆盖](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/repository-hygiene-20261221/audit-coverage-20261018.source.md)。
- [历史入口](docs/history/README.md)、[文档权威索引](docs/DOCUMENTATION_AUTHORITY_INDEX.md)及[更新日志](CHANGELOG.md)。历史材料不代表当前源码资格，不另起执行队列。

当前状态及未完成项以[执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)为准。正式发布另行核实，不覆盖历史记录。

</details>

---

## 一起完善星环

欢迎到 [Issues](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/issues) 分享实际使用需求与问题。参与之前请阅读[贡献指南](docs/CONTRIBUTING.md)和[安全政策](SECURITY.md)。

项目源码的许可见 [MIT License](LICENSE)。第三方组成遵循各自许可证、版权声明及分发条件，见[第三方声明](THIRD_PARTY_NOTICES.md)；这一许可不自动涵盖第三方模型、素材、运行时及商标。内部测试或后续商业分发须完成对应的软件及资产授权核验。

感谢 [FSRS](https://github.com/open-spaced-repetition/fsrs-rs)、React、Vite、Rust 和 Tauri 等开源项目。

<div align="center">

**ArcheAxis Knowledge　/　星环知识系统**

让知识持续积累、追溯、学习与生长。

<sub>DT ALEX · V0.1 BETA 筹备中</sub>

</div>
