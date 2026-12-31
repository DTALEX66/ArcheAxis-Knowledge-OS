# 星环知识系统 | ArcheAxis Knowledge

**V0.1 BETA · 内测版筹备中 / Coming soon**

> 为个人学习、知识管理与研究而设计的本地优先开源工作台。首个内测版正在进行安装、业务和数据可靠性验收，尚未公开发布。

星环知识系统（AAOS）希望让人和 AI 在同一套可信的知识材料上双向学习：让人更好地整理、理解、研究和复习，让 AI 在用户授权下复用经过核对的知识，并通过反馈持续纠正。

## 产品特点

- **本地优先**：资料、笔记和知识对象以本地管理为基础；普通内容操作不要求联网或配置云端模型。
- **原件与版本**：保留资料原件、来源、固定版本及精确位置，支持回查、对照与修订。
- **自由学习与研究**：学习、研究和知识复用可独立进行，不强制每份资料经过固定流程。
- **模型由用户选择**：目标是支持本地、云端、自托管模型与合法的供应商接入；各类真实模型能力按独立验证结果开放。
- **开放与可持续**：社区源码采用 MIT 许可，第三方组件、字体、运行时与素材按各自许可证和分发条件管理。

## 工作空间

| 入口 | 产品职责 |
| --- | --- |
| 工作台 | 最近使用、续读与个人学习计划 |
| 我的资源 | 跨库统一索引、收藏与共性管理 |
| 资料库 | 原件、阅读与整理、版本、来源和引用 |
| 学习库 | 学习讲解、课件、练习、反馈与复习 |
| 研究库 | 研究材料、主张、证据核对与关联 |
| AI 库 | 知识候选、授权采用、实际使用与纠正 |
| 协作 | 协作与成果交接的能力入口 |

资料库、学习库、研究库与 AI 库是四个主要业务库。工作台和我的资源用于组织与聚合，并非额外的独立知识库。上表介绍产品设计范围，不代表每项能力已通过发布验收。

## V0.1 BETA 发布计划

| 平台 | 当前状态 |
| --- | --- |
| Windows | 首个内测目标；已进行真实安装、数据保存与重启读回验证，最新修复候选仍在构建与原生复验。 |
| macOS | 原生宿主及跨平台依赖适配进行中；尚未建立完整安装版资格。 |
| 手机与平板 | 移动 PWA/便携伴侣候选验证中；原生设备与离线行为按平台分别验收。 |

**当前没有公开内测安装包。** 内测交付以实际验收、已知限制和官方发布说明为准；历史构建、标签或发布记录不代表 V0.1 BETA 已发布。安全、版权、第三方分发许可及可信发行链尚在核验，请勿将内部候选用于不可信资料或正式生产。

公开发布后，安装入口、适用平台及校验信息将明确公布于此仓库。欢迎关注项目进展与反馈。

## 架构与开发

```
React / TypeScript / Vite
           ↓
     Tauri 2 宿主
           ↓
 Rust Core（SQLite / CAS）
           ↓
隔离 Python Workers 与适配服务
```

- [当前开发线](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current)
- [项目接手及权威入口](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/PROJECT_CURRENT.md)
- [产品定位](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/docs/truth/PRODUCT_IDENTITY_V2.md) · [能力蓝图](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/docs/current/AAOS-CAPABILITY-BLUEPRINT.md)
- [运行和交付索引](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/docs/RUNTIME_DELIVERY_AUTHORITY_INDEX.md) · [目录权威索引](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/docs/DIRECTORY_AUTHORITY_INDEX.md)
- [前端](frontend/) · [原生宿主](src-tauri/) · [Rust Core](crates/) · [Python Workers](services/python-workers/)

## 仓库治理

| 分支 | 作用 |
| --- | --- |
| [main](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) | 受保护的公共主线与正式发行入口。当前尚未发布 V0.1 BETA。 |
| [integration/aaos-current](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current) | 当前开发、整合及恢复入口；候选仍需独立验证。 |
| [archive/aaos-history](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/archive/aaos-history) | 历史保全与恢复，不作为当前开发或发布依据。 |

[旧版 README（2026-12-26 冻结记录）](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0/README.md) 保留此前技术说明、历史路径及验收入口，不在此重复。

## 参与贡献

欢迎通过 [Issues](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/issues) 提出意见、反馈问题或参与讨论。贡献前请阅读 [贡献指南](docs/CONTRIBUTING.md) 与 [安全政策](SECURITY.md)。

## 开源许可

本项目社区源码采用 [MIT License](LICENSE)。第三方组成部分遵守各自许可证及声明，详见 [第三方声明](THIRD_PARTY_NOTICES.md)；源码许可不自动涵盖第三方模型、素材、运行时或商标的权利。

---

**星环知识系统 · ArcheAxis Knowledge**  
让知识持续积累、追溯、学习与生长。

*README 更新于 2026-12-31｜内测版筹备，未公开发布。*
