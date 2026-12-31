<div align="center">

<img src="./docs/assets/aaos-beta-banner.svg" alt="ArcheAxis Knowledge · V0.1 BETA · Coming soon" width="100%">

# 星环知识系统

**让知识不止于收藏，而是成为可以持续学习、研究与复用的能力。**

本地优先 · 人机双向学习 · 自由研究 · 开源

`V0.1 BETA`　·　**内测版筹备中 / Coming soon**

[项目定位](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/docs/truth/PRODUCT_IDENTITY_V2.md)　·　[当前开发](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current)　·　[反馈与建议](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/issues)　·　[MIT License](LICENSE)

</div>

---

## 一个人，也拥有一套持续成长的知识系统

星环知识系统 **ArcheAxis Knowledge（AAOS）**，面向个人学习者、研究者与知识工作者。它以本地资料为基础，将整理、阅读、学习、研究和 AI 知识复用放入同一个有据可查的工作环境。

不是让每一份资料都被迫走完一套流程，而是把选择权还给使用者。

<table>
<tr>
<td width="33%"><h3>01　知识由你掌握</h3><p>以本地数据为基础，保留原件、固定版本与精确位置。随时追溯知识从何而来。</p></td>
<td width="33%"><h3>02　学习与研究自由进行</h3><p>从阅读、复习到自主研究，在需要时连接资料、主张、证据和结论。</p></td>
<td width="33%"><h3>03　人与 AI 共同学习</h3><p>用户授权后让 AI 复用可信知识，模型由用户选择，支持持续反馈与纠正的设计方向。</p></td>
</tr>
</table>

## 一套工作空间 · 四个业务库

| 功能入口 | 设计目标 |
| :--- | :--- |
| **工作台** | 最近使用、续读与个人学习计划 |
| **我的资源** | 跨库统一索引、收藏和共性管理 |
| **资料库** | 原件、阅读编辑、版本、来源与引用 |
| **学习库** | 学习讲解、课件、练习、反馈与复习 |
| **研究库** | 研究材料、主张、证据核对与关联 |
| **AI 库** | 知识候选、授权采用、实际使用与纠正 |
| **协作** | 协作与成果交接的能力入口 |

四个主要业务库为资料库、学习库、研究库与 AI 库；工作台、我的资源承担组织与聚合职责。以上为产品设计范围，不表示所有细项已通过发行验收。

---

## V0.1 BETA · 首次内测

> **即将推出，尚未公开发布。** 此版本以真实安装、业务闭环与数据可靠性为验收目标，发行以正式公告及实际通过的验证范围为准。

| 平台 | 进度 |
| :--- | :--- |
| **Windows** | 内测首发目标 · 最新候选正在构建与原生复验 |
| **macOS** | 原生宿主及依赖适配中 · 尚未取得完整安装版资格 |
| **手机 / 平板** | PWA 与移动伴侣候选验证中 · 按平台独立验收 |

当前无公开内测下载。安全、版权、第三方分发许可与可信发行链正在核验；内部候选不应用于不可信资料或正式生产。历史构建和标签不等于 V0.1 BETA 已发布。安装入口、支持平台与校验信息将在正式公布时提供。

## 技术与开放性

<div align="center">

**React · TypeScript · Vite　│　Tauri 2 · Rust　│　SQLite · Python Workers**

</div>

以独立宿主、数据核心和适配服务构建本地优先的知识工作台。模型接入目标包括本地、云端与自托管服务，真实能力按独立验证开放；不绑定单一模型供应商。

| 项目资料 | 入口 |
| :--- | :--- |
| 产品定位与能力蓝图 | [产品定位](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/docs/truth/PRODUCT_IDENTITY_V2.md) · [能力蓝图](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/docs/current/AAOS-CAPABILITY-BLUEPRINT.md) |
| 当前开发与接手 | [开发线](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current) · [PROJECT_CURRENT](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/PROJECT_CURRENT.md) |
| 运行与目录治理 | [交付索引](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/docs/RUNTIME_DELIVERY_AUTHORITY_INDEX.md) · [目录索引](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/docs/DIRECTORY_AUTHORITY_INDEX.md) |
| 开发源码 | [前端](frontend/) · [宿主](src-tauri/) · [核心](crates/) · [Worker](services/python-workers/) |

接手本分支的工程记录请先读 [PROJECT_CURRENT.md](PROJECT_CURRENT.md)，文档身份与权威入口见 [AAOS-AUTHORITY-ROUTES.json](docs/current/AAOS-AUTHORITY-ROUTES.json)。最新开发范围仍以当前开发线为准。

<details>
<summary>仓库分支和历史记录</summary>

| 分支 | 作用 |
| :--- | :--- |
| [main](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) | 受保护的公共主线与正式发行入口，V0.1 BETA 尚未发布。 |
| [integration/aaos-current](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current) | 当前开发、整合及恢复入口；候选需独立验证。 |
| [archive/aaos-history](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/archive/aaos-history) | 历史保全与恢复，不作为当前发布依据。 |

[此前技术说明与验收入口（冻结 README）](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0/README.md)。

</details>

---

## 一起完善星环

欢迎在 [Issues](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/issues) 分享使用需求、想法与问题。参与前请阅读 [贡献指南](docs/CONTRIBUTING.md) 和 [安全政策](SECURITY.md)。

社区源码采用 [MIT License](LICENSE)。第三方组成部分遵守各自许可证、版权声明和分发条件，见 [第三方声明](THIRD_PARTY_NOTICES.md)；源码许可不自动涵盖第三方模型、素材、运行时及商标。

<div align="center">

**ArcheAxis Knowledge　/　星环知识系统**

让知识持续积累、追溯、学习与生长。

<sub>DT ALEX · V0.1 BETA 筹备中 · 2026-12-31</sub>

</div>
