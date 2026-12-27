# 云端仓库治理

[现行权威 main](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) · [冻结权威候选](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/release/aaos-authority-20261226) · [历史归档](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/repository-governance-20261226/README.md)

这里管理仓库入口和引用，不定义产品能力，也不替代验收门槛。文件身份及旧路径见[文档路由登记](AAOS-AUTHORITY-ROUTES.json)。

## 2026-12-26 最终权威状态

| 引用 | 用途 | 禁止混淆 |
| --- | --- | --- |
| `main` | **唯一现行权威与发布基线**。2026-12-26 由仍有失败项的冻结候选 `release/aaos-authority-20261226` 正常快进；旧 `main` `e094837a…` 仍可沿主线和历史分支恢复 | 不把 `main` 当作未验候选的完成凭据；不再新增同等现行分支 |
| `release/aaos-authority-20261226` | 本轮唯一冻结权威候选及其封存身份；冻结时与 `main` 同指 C2，只保留候选/审计用途 | 候选分支不另行定义产品、权限或第二套入口 |
| `archive/aaos-history` | 旧 `main`、全部有效历史分支/标签、DOT 脱敏项目记忆与 2026-12-26 治理快照；最终追加本地独有 stash/worktree 成果 | 只读历史，不合入主线、不作构建或发布入口 |
| `integration/aaos-current` | 2026-12-26 合流基线与治理合并的旧开发集成线（含 `0c23b377…`） | 已由新权威候选接替，不是同等现行入口；保留只供追溯 |

候选内容与验收：

- 候选以 `integration/aaos-current@0c23b377` 为基线，包含 CODEX 最终前端 `c34c7924`（运行时前端 `e6edbaba`）、DSH R4.1 后端/合同 `438b3f1f`（代码 `c94f4436`）、治理 `a986936a`，以及本轮目录规范、供应链、分类与架构门修复。
- 源码、证据和精确 `commit/tree` 的对应关系记录在[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)与[仓库治理记录](AAOS-REPOSITORY-GOVERNANCE-20261226.md)；冻结候选另由非发布型附注标签 `authority-aaos-20261226` 封存。
- 旧 `main` `e094837ab0932e307e08843b32dc5446abbe0a7c` 以及归档快照 `main-e094837a` 仍是可恢复历史；历史分支最终提交、原 main 祖先证明与主要恢复索引记录在治理记录与归档 `README`，不用静态旧 SHA 猜测当前远端。
- 旧工作树已退役。同名位置已登记为唯一日常开发树，原退役程序不得用于当前开发树或私有恢复区。原件校验与保护范围见治理记录。

## 2026-12-27 复核

`fix/aaos-recovery-20261227` 是 0.6.14 修复候选。基线和同版门禁见[执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227)。2026-12-26 的权威标签在复查时缺失，已按冻结身份补建非发布附注标签。恢复历史原件请指定[修复后的归档目录](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/838f683e43c1e601d8c9c3ed3692b95c7df627d7/docs/history/local-retirement-20261226)，原归档标签保留初始快照。

## 分支时间与内容

| 分支 | 时间范围与内容 | 使用与状态 |
| --- | --- | --- |
| [`release/aaos-authority-20261226`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/release/aaos-authority-20261226) | 2026-12-26 最终合流：CODEX 前端、DSH 后端、治理、目录与供应链修复、同版验收证据。 | **冻结候选**；与 `main` 同提交，唯一权威入口仍是 `main`。 |
| [`main`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) | 2026-12-26 起为星环知识系统现行权威；保留旧 main 为祖先，不重写历史。 | 唯一现行权威与发布基线；未获发布授权不产生安装包。 |
| [`archive/aaos-history`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/archive/aaos-history) | 覆盖旧 main、旧分支/标签、旧设计/权威、治理快照、DOT 项目记忆、旧 stash 与 dirty worktree 原件。 | **仅历史保全**；不是现行规范、运行、构建或发布分支。 |
| [`integration/aaos-current`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current) | 2026-12-21 至 2026-12-26 的开发集成线；`0c23b377` 是最终合流基线。 | 旧开发入口，已退役；只读追溯，不再接收现行修改。 |
| [`dot/aaos-frontend-20261227`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/dot/aaos-frontend-20261227) | 2026-12-27 DOT 独立 UI、UX、主题、业务工作面、成熟组件与受控扩展位置；同版源和实际验收见[当前执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#dot-frontend-current-20261227)。 | **前端独立候选，不等于主线或发布**；保留同版负证、后端合流待验。 |
| [`fix/aaos-backend-20261227`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/fix/aaos-backend-20261227) | 2026-12-27 DSH 非界面 Core/worker/合同/验证修复线。 | Owner 已暂停该轮；精确最新远端与本机独有成果核清后合流，不擅自启动。 |
| [`handoff/aaos-frontend-20261227`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/handoff/aaos-frontend-20261227) | 2026-12-27 DSH → DOT 原冻结交接。 | 追溯和恢复入口，不是继续套旧前端的当前源码。 |


## 归档与恢复入口

- [历史索引与精确引用](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/README.md)、[引用清单](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/refs.json)、[标签原对象](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/tag-objects.json)记录旧分支/标签；退役前先确认归档覆盖原对象及使用者，再核对远端未前移。不要用删除记录代替归档。
- 归档快照位于 `archive/aaos-history` 的 `docs/history/repository-governance-20261226/`；DOT 脱敏项目记忆位于 `docs/history/project-memory-20261226/AAOS-PROJECT-MEMORY.md`。快照按原 Git blob 保全，可逐文件读取或整树恢复；不整体反向合入新版主线。
- 2026-12-26 最终退役本地唯一成果的说明、对象清单与恢复命令见归档新增的 `docs/history/local-retirement-20261226/`；其中不含个人原始会话、账号、密钥或真实用户资料。
- `history-archive` 与 `integration-current` 是已建立的非发布检查点，不使用 `v*` 版本命名。原 Release 的下架不会删除 Git Tag；现有 `tag-protection` 对 `refs/tags/v*` 禁止更新和删除；整理标签不构成修改防护规则的常设许可。
- 新源码改动与验证索引写在现行权威；不提交私库、凭据、本机运行路径、缓存或原始日志。历史证据保留原日期、原路径、原提交与原结论。
- 仓库目录、生成产物和归档的落点统一沿[目录权威索引](../DIRECTORY_AUTHORITY_INDEX.md#现行仓库目录校验)核对；目标树、归档和本地目录的最终数字见[治理记录](AAOS-REPOSITORY-GOVERNANCE-20261226.md)。目录台账通过只表示登记一致，不授予写入通道，也不代表真机或发布放行。

## 主线换代规则

- 只在冻结候选完成同版目录/供应链/依赖安全、真实前后端、必要宿主/视觉与独立云端恢复验证后，由正常受保护快进替换 `main`；不强推、不改写历史、不绕过保护。
- 2026-12-25 已归档旧 SUP-045 之前 12 份权威文件原 Git blob 与历史索引，并保留旧提交 `c367` 为历史父；历史只归档精确可恢复对象，旧树不盲合并。
- 桌面、Core 与手机在同一候选上分层验证；业务写入仍由 Rust Core 承担。权威界面、项目合同和验收定义继续从[现行入口](../../PROJECT_CURRENT.md)进入。发布冻结保持不变；云端构建或设备记录不能替代 Windows 实机与真机验收。
- 不借治理便利改动 CI、签章、验收条件或历史，也不默许发布。当前无公开安装包；旧 Release/旧管线回执不代签最终候选。
