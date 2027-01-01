# 云端仓库治理

[受保护主线](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) · [开发候选](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/develop) · [历史归档](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/archive/aaos-history)

文件身份及旧路径见[文档路由登记](AAOS-AUTHORITY-ROUTES.json)。本页管理 Git 引用及晋升边界，不增设产品能力，不用任何源码同步、候选或历史记录替代验收。

## 当前分支角色与 V0.1.0 BETA 晋升（2027-01-01）

本次权威晋升采用真实 Windows W04 内测源码，commit `2575239990cdbd8532dc3d5d225494b71cb80b92`、product tree `2188552a1c6b3b37adaf45654941a9e603f46f81`。该原始提交已在历史分支可达。W04 是已执行的 Windows 内部合成业务验收（4/4、定向原生检查17/17），不代表 Mac、iOS、Android、第三方分发权利、签名或正式公开发行通过。本次候选仅补本页治理角色，产品文件与 W04 一致。

截至本次候选准备时的远端读回如下；执行操作前必须再次核对实时 HEAD，不以静态 SHA 代替实际引用。

| 分支 | 用途和范围 |
| --- | --- |
| `main` | 唯一现行产品权威入口，维持保护规则及 `a0-gates`。准备晋升时仍为 `565ebfa04a694f0335e591cb6fa58d4772b51c11`，尚未移动。V0.1.0 BETA 内测权威候选须经正常合流和必需检查通过后方能晋升，不强推、不绕过保护、不将待验候选当作正式发布。 |
| `archive/aaos-history` | 只作可追溯历史：保留原主线、旧开发、真实 W04 及已归档诊断提交祖先和必要脱敏索引。准备时已读回 `6946667c220d98ad31d7d2a9669592838b8cbba0`。归档文件树不是产品工作树、构建或发布入口，不将旧树带回主线。 |
| `develop` | 唯一长期开发候选入口，当前 V0.1.1 未发布，读回 `0400843781aff23f083e97c226d6a2d5427620b5`（源级候选；未作此版完整运行、宿主或发布验收）。不混入本次 V0.1.0 BETA 权威晋升。 |
| `work/aaos-formal-pdf-e053c4c` | 独立有限期正式 PDF 替代引擎候选，读回 `6a259bb10f8bc2396f4d8a2b3d6118f75ade962f`。源级候选不是正式发布；实际独立资格与授权完成后才决定合流、历史归档和退役，不作为第四长期权威。 |

此前 `integration/aaos-current`、临时源码及诊断分支是旧引用；仅在历史可达性、唯一内容、使用者和远端未前移均已核实时才正常退役，不能因完成源码归档而自行处理旧 PR（含 PR #334）。不以旧 PR 替代本次精确 W04 候选。保留真实原始提交及历史记录的日期、身份和结论，不伪造历史。

现行使用按[项目入口](../../PROJECT_CURRENT.md)；恢复时以确切 `commit/tree`、锁文件和品牌身份验证源码。发布须独立取得授权；开启或更新主线 PR 与合入主线均有实际 CI 触发，须遵守现行规则及批准范围，不额外 dispatch、标签或发行。本地已有唯一成果先保全、验证可恢复再退役；旧可重建安装、缓存和重复验收产物不作永久留存。原始私有回执、知识库、用户资料、凭据、真实本机运行记录和未确认再分发权利的组件不得进入公开 Git。私有回执按受控原件留存，必要时使用脱敏历史索引。

[历史分支恢复表](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/09ad69db3e36802748418df847841b95ca56d293/docs/history/retired-refs/BRANCH-RETIREMENT-20261230.md)和[目录恢复索引](../DIRECTORY_AUTHORITY_INDEX.md#directory-retirement-20261230)仅供原时点追溯；下方历史冻结记录不定义当前分支角色。

## 2026-12-29 合流与恢复（历史）

[本轮候选](AAOS-UI-FIRST-EXECUTION-20261009.md#joint-qualification-20261229)只在 `work/aaos-final-20261229` 验证。历史工作树、预检树和旧任务包只供恢复。审批前保留全部引用，含附注标签对象、原主线和 A/B 分支。标签所指提交可达，不能保证删除标签后仍可恢复其附注。

从云端恢复时先校验远端分支 SHA，再按验收回执的完整提交独立检出，核对 tree、锁文件和品牌指纹，沿 [项目入口](../../PROJECT_CURRENT.md) 重建。需回看旧版本时按历史清单的提交和相对路径提取。不要将归档树覆盖当前检出。

Git 可恢复正式源码、已登记的仓内资产与合同。构建缓存、依赖目录和可再生程序按固定版本重建。私有回执和外部素材另从受控原件恢复，实际知识库须有独立的数据库、原件、版本、授权与备份校验。云端源码不能恢复未保存的本机数据。

## 2026-12-26 冻结时的权威状态

| 引用 | 用途 | 禁止混淆 |
| --- | --- | --- |
| `main` | **2026-12-26 当时的冻结基线（历史时点）**。此后开发入口改为 integration/aaos-current。2026-12-26 由仍有失败项的冻结候选 `release/aaos-authority-20261226` 正常快进；旧 `main` `e094837a…` 仍可沿主线和历史分支恢复 | 不把 `main` 当作未验候选的完成凭据；不再新增同等现行分支 |
| `release/aaos-authority-20261226` | 本轮唯一冻结权威候选及其封存身份；冻结时与 `main` 同指 C2，只保留候选/审计用途 | 候选分支不另行定义产品、权限或第二套入口 |
| `archive/aaos-history` | 旧 `main`、全部有效历史分支/标签、DOT 脱敏项目记忆与 2026-12-26 治理快照；最终追加本地独有 stash/worktree 成果 | 只读历史，不合入主线、不作构建或发布入口 |
| `integration/aaos-current@0c23b377…` | 2026-12-26 合流基线与治理合并的旧冻结快照 | 该旧提交已由后续权威候选接替，保留只供追溯；不等于 2026-12-27 重新启用的同名集成分支当前状态（见下文） |

候选内容与验收：

- 候选以 `integration/aaos-current@0c23b377` 为基线，包含 CODEX 最终前端 `c34c7924`（运行时前端 `e6edbaba`）、DSH R4.1 后端/合同 `438b3f1f`（代码 `c94f4436`）、治理 `a986936a`，以及本轮目录规范、供应链、分类与架构门修复。
- 源码、证据和精确 `commit/tree` 的对应关系记录在[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)与[仓库治理记录](AAOS-REPOSITORY-GOVERNANCE-20261226.md)；冻结候选另由非发布型附注标签 `authority-aaos-20261226` 封存。
- 旧 `main` `e094837ab0932e307e08843b32dc5446abbe0a7c` 以及归档快照 `main-e094837a` 仍是可恢复历史；历史分支最终提交、原 main 祖先证明与主要恢复索引记录在治理记录与归档 `README`，不用静态旧 SHA 猜测当前远端。
- 旧工作树已退役。同名位置已登记为唯一日常开发树，原退役程序不得用于当前开发树或私有恢复区。原件校验与保护范围见治理记录。

## 2026-12-27 复核（历史）

> **以下为当时的目标和回执，旧分工、顺序及任务均已作废**：最终只保留 `main`、最新权威候选分支与 `archive/aaos-history`。22:23 已完成历史对象保护：`archive/aaos-history@50ad00c086de378f3325b3baf8ca57190758a194`（tree `3855006eaf7e37c702f09f8fc774b2c72ba079a2`）正常追加[12分支原 tip/tree 索引](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/50ad00c086de378f3325b3baf8ca57190758a194/docs/history/retired-refs/BRANCH-RETIREMENT-20261227.md)，12/12 当时 tip 已由归档祖先保全；旧226原件子树 `15ec1b069f2f4e177a651540db391319edd54c75` 不变，现仍未删除旧分支/标签/草稿发布，且本机未提交工作未冒已归档。 22:30 历史分支再追加 `9920811620a238b025c5cdd0a0feaad847402ea5`（tree `4b707e178067029dde987d68adda62779b77722f`，父 `50ad00c086de378f3325b3baf8ca57190758a194`），在[历史保全索引](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/9920811620a238b025c5cdd0a0feaad847402ea5/docs/history/local-retirement-20261227-dsh/README.md)保全已核10个本机DSH原件及5项后端测试postimage，原ZIP SHA256 `e2ecda81ee41d9898848afc6d94cfb26d9e9dbd2ec4ca6fd567645be3e03c9df`；历史内容非自动接入、非发布证据。22:30 创建独立双父合流种子 `integration/aaos-current@755ed6c09f5bf00356cace97f0e82984149cb063`（tree `7239035a267a336ee2b667207d6c18a2a858671e`，双父52da4856与31defbdf，五项后端测试文件合流；frontend/mobile精确不变），完整CI、原生、双端和实际业务联合资格尚待。该种子已由本轮后续候选接替，最新集成和归档引用见下方分支表；main未移动，原分支尚未退役。 目前仍需联合验收与确认其它独有成果；下表和旧归档均保留原时点，不能作为完成证明。核对本轮之后新增或其它独有的本机变更，复核已保全远端对象及恢复索引，完成同版前后端与双端验收，独立从云端重新检出并验证恢复；随后经明确授权正常晋升最新集成至 main、归档旧引用并退役多余分支。最后仅按核定白名单清理已可恢复的本地项目源及可重建产物；不删真实用户库、凭据、个人记录或未保全工作。实际候选及阻断仅记[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#dot-frontend-current-20261227)。

`fix/aaos-recovery-20261227` 是 0.6.14 修复候选。基线和同版门禁见[执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227)。2026-12-26 的权威标签在复查时缺失，已按冻结身份补建非发布附注标签。恢复历史原件请指定[修复后的归档目录](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/838f683e43c1e601d8c9c3ed3692b95c7df627d7/docs/history/local-retirement-20261226)，原归档标签保留初始快照。

## 分支时间与内容（历史快照）

| 分支 | 时间范围与内容 | 使用与状态 |
| --- | --- | --- |
| [`release/aaos-authority-20261226`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0) | 2026-12-26 最终合流：CODEX 前端、DSH 后端、治理、目录与供应链修复、同版验收证据。 | **旧冻结候选**；与 `main` 同指 `d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0`，非最新整合候选。 |
| [`main`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) | 2026-12-26 起为星环知识系统现行发布基线，`d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0` 未移动；保留旧 main 为祖先，不重写历史。 | 受保护旧冻结主线，非当前开发入口或已发布版本；最新未验集成暂不晋升。内部同提交安装包仅用于资格验证，不公开发行、不建发布标签或改实际版本号；见[Owner 18:51 决定](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-version-and-no-release-20261228)。 |
| [`archive/aaos-history`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/archive/aaos-history) | 截至 2026-12-27 22:53，`5580b8dfa01b3eebaf338b6a5c910d7a3fdc4589`（tree `e651e96f63f0d39eba2a3e00d8d1c5e20fb1470e`），覆盖旧 main、旧分支/标签、旧治理和设计、12 原 tips、原226份和10个DSH独有原件、后端验证证据与26项[脱敏决定追溯](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/5580b8dfa01b3eebaf338b6a5c910d7a3fdc4589/docs/history/retired-refs/DECISION-TRACEABILITY-20261227.md)。 | **仅历史保全**；不是现行规范、运行、构建或发布分支。 |
| [`integration/aaos-current`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current) | 2026-12-21 至 12-26 原集成历史（旧 `0c23b377` 快照退役）；12-27 重新启用同名集成线；截至 23:05 核验的最新源码基线 `bd24c4766a68e8433c2820f04f9b531d79d41ca5`（tree `932518c52ac152a29358e66a2bc0ad4f3cd9e3da`，父 `6093944f33355bbbcf4b2fe52f098ca35b122c54`），含实际前后端合流、日期契约及当前前端窄修；后续纯文档提交应以实际分支 HEAD/tree 为准，不必与该受验基线根树相同，也不冒另一次源码实测。 | 当时的集成入口，唯一开发分支要求已作废。未晋升发布，按[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#dot-frontend-current-20261227)守所有未完成门禁。 |
| [`dot/aaos-frontend-20261227`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/52da48567a61a9bbffc8d65580c0b87016cfd234) | 2026-12-27 DOT 独立 UI、UX、主题、业务工作面、成熟组件与受控扩展位置；同版源和实际验收见[当前执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#dot-frontend-current-20261227)。 | **前端独立候选，不等于主线或发布**；保留同版负证；已作为重新启用集成线的历史父对象，同候选联合资格待验。 |
| [`fix/aaos-backend-20261227`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/31defbdfc5ca9230dd176f73a05ed413f3c31380) | 2026-12-27 DSH 非界面 Core/worker/合同/验证修复线。 | Owner 已暂停该轮；远端已合流，已核独有原件已保全；其它未保全成果与联合资格待核，不擅自启动。 |
| [`handoff/aaos-frontend-20261227`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/318643c01a62a98ff72f5db02df3b80849f4a5b8) | 2026-12-27 DSH → DOT 原冻结交接。 | 追溯和恢复入口，不是继续套旧前端的当前源码。 |

合流参考候选为 `work/aaos-final-20261229`。先核对实时分支、HEAD、tree 和工作树改动，保留独立的本地开发分支。检出云端源不等于恢复私人数据、本机未提交工作或完成所有运行/发布门禁，不据此自动删除本地。
## 归档与恢复入口（历史快照）

- [历史索引与精确引用](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/README.md)、[引用清单](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/refs.json)、[标签原对象](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/tag-objects.json)记录旧分支/标签；退役前先确认归档覆盖原对象及使用者，再核对远端未前移。不要用删除记录代替归档。
- 归档快照位于 `archive/aaos-history` 的 `docs/history/repository-governance-20261226/`；DOT 脱敏项目记忆位于 `docs/history/project-memory-20261226/AAOS-PROJECT-MEMORY.md`。快照按原 Git blob 保全，可逐文件读取或整树恢复；不整体反向合入新版主线。
- 2026-12-26 最终退役本地唯一成果的说明、对象清单与恢复命令见归档新增的 `docs/history/local-retirement-20261226/`；其中不含个人原始会话、账号、密钥或真实用户资料。
- `history-archive` 与 `integration-current` 是已建立的非发布检查点，不使用 `v*` 版本命名。原 Release 的下架不会删除 Git Tag；现有 `tag-protection` 对 `refs/tags/v*` 禁止更新和删除；整理标签不构成修改防护规则的常设许可。
- 新源码改动与验证索引写在当前待验集成线，晋升后沿现行权威；不提交私库、凭据、本机运行路径、缓存或原始日志。历史证据保留原日期、原路径、原提交与原结论。
- 仓库目录、生成产物和归档的落点统一沿[目录权威索引](../DIRECTORY_AUTHORITY_INDEX.md#现行仓库目录校验)核对；目标树、归档和本地目录的最终数字见[治理记录](AAOS-REPOSITORY-GOVERNANCE-20261226.md)。目录台账通过只表示登记一致，不授予写入通道，也不代表真机或发布放行。

## 主线换代规则

- 先上传受测源码和归档原提交，验证恢复后再正常同步权威及主线。受保护主线的必需检查未满足时保持原状，第三阶段只补真实缺口。不强推、不重写历史、不绕过保护。
- 2026-12-25 已归档旧 SUP-045 之前 12 份权威文件原 Git blob 与历史索引，并保留旧提交 `c367` 为历史父；历史只归档精确可恢复对象，旧树不盲合并。
- 桌面、Core 与手机在同一候选上分层验证；业务写入仍由 Rust Core 承担。权威界面、项目合同和验收定义继续从[现行入口](../../PROJECT_CURRENT.md)进入。发布冻结保持不变；云端构建或设备记录不能替代 Windows 实机与真机验收。
- 不借治理便利改动 CI、签章、验收条件或历史，也不默许发布。当前无公开安装包；旧 Release/旧管线回执不代签最终候选。
