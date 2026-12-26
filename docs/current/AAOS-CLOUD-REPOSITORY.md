# 云端仓库治理

[稳定主线](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) · [现行集成](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current) · [历史归档](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/README.md)

这里管理仓库入口和引用，不定义产品能力，也不替代验收门槛。 文件身份及旧路径见[文档路由登记](AAOS-AUTHORITY-ROUTES.json)。

| 引用 | 用途 | 禁止混淆 |
| --- | --- | --- |
| `main` | 稳定基线，接收已授权且同一候选验收通过的变更 | 不能作为未验候选的完成凭据 |
| `integration/aaos-current` | 唯一长期现行集成线；在独立工作树做可追溯变更 | 不等于正式版本或公开安装包 |
| `archive/aaos-history` | 原分支提交和标签原对象的历史保全与恢复 | 不合入主线、不作为构建或发布入口 |

## 分支时间与内容（2026-12-25）

| 分支 | 时间范围与内容 | 使用与状态 |
| --- | --- | --- |
| [`integration/aaos-current`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current) | 2026-12-21 建立集成入口，接续当日桌面与手机交接；2026-12-23 云端治理，2026-12-25 SUP-044/SUP-045、现行权威与开发候选持续更新。继承较早正式源码及必要历史证据。 | **唯一现行开发线**：桌面、Rust Core、Python workers、手机伴侣、规划与治理；真实同版本联动、视觉和真机验收未全部放行。 |
| [`archive/aaos-history`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/archive/aaos-history) | 已明确登记的来源至少覆盖 2026-08-05 至 2026-12-21（旧分支、版本标签与冻结记录）；12-21 集中归档 25 条头引用（含旧 main）、32 枚标签；12-25 补存旧权威与退役 Tide-Liquid 原件。 | **仅历史保全**：原 Git 祖先、标签对象记录、旧设计、旧权威、报告、恢复索引；不是现行规范、运行、构建或发布分支；清单之外的材料不得宣称已全部归档。 |
| [`main`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) | 当前冻结在 2026-12-14 的稳定基线 [`e094837a`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/commit/e094837ab0932e307e08843b32dc5446abbe0a7c)。 | 保留稳定原基线；现行集成满足同候选验收及归档条件后才晋升，不提前更新。 |

## 2026-12-26 合并候选与治理归档

- `integration/aaos-current` 已由 `785c523b…` 快进到 **`1b9cb530…`**（tree `343e186a…`）：合并 DSH 治理线 `a38a20c7…` 与 CODEX R44.5 候选 `c34c7924…`。治理记录见 [AAOS-REPOSITORY-GOVERNANCE-20261226.md](AAOS-REPOSITORY-GOVERNANCE-20261226.md)。
- 该候选已通过治理门禁与独立云端 blobless / depth-1 单分支浅克隆核验；OpenMAIC/DeepTutor 闭包相关回归 154 passed / 8 skipped；SBOM 的 33 项既有环境失败在 CODEX 基线 `c34c7924` 同样存在。
- `archive/aaos-history` 2026-12-26 追加 `32d26868…`（旧 main、DSH R4.1、candidate-53429a6a、stash 的精确树快照；子树的 tree SHA 与源提交一致）与 `57dcba58…`（脱敏分析、逐路径台账；8,979 条已归档条目）。旧 main 仍是分支祖先，快照 `main-e094837a` 子树 SHA == `5f10361c13c45f85a9ee5e1ad8a5fea440d24e96`。
- `main` 保持 `e094837a…` 未动；晋升仍需 Owner 对精确候选的视觉签收/授权与同版验收。`main` 替换、四硬门与旧仓库删除均未完成。

历史覆盖以实际归档对象和清单为准；非清单来源、真实库及本机忽略区不宣称已归档。各分支根 README 为本表的读者导航，不另立产品、验收或发布权威。

- [现行候选登记](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md)只写受测范围和待验事项；实际远端用 `git ls-remote --heads origin` 读取，不用旧分支名或静态 SHA 猜测当前状态。
- [历史索引](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/README.md)、[引用清单](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/refs.json)和[标签原对象](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/tag-objects.json)可恢复原分支和精确附注标签。退役前先确认归档覆盖原对象及使用者，再核对远端未前移。不要用删除记录代替归档。
- `history-archive` 与 `integration-current` 是已建立的非发布检查点，不使用 `v*` 版本命名。建立或迁移 Git Tag 与公开发布是不同动作；新的正式版本仍按独立授权和验收执行。原 Release 的下架不会删除 Git Tag。现有 `tag-protection` 对 `refs/tags/v*` 禁止更新和删除；整理标签不构成修改防护规则的常设许可。
- 新源码改动与验证索引写在现行集成；不提交私库、凭据、本机运行路径、缓存或原始日志。历史证据保留原日期、原路径、原提交与原结论。
- 仓库目录、生成产物和归档的落点统一沿[目录权威索引](../DIRECTORY_AUTHORITY_INDEX.md#现行仓库目录校验)核对。目录台账通过只表示登记一致，不授予写入通道，也不代表真机或发布放行。


- 2026-12-25 已在 [历史归档 33155b8](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/33155b8eaf3e734f5da0f8428e68ae7428aeaf0b/docs/history/owner-scope-pre-SUP045-20261225) 保全旧SUP-045之前12份权威文件的原Git blob与历史索引，并在历史分支确认退役SUP-042原12,087,448字节归档blob `8404d1113c7fc686f258e85a94c80fd33af431ee` 及恢复清单；原提交c367也保作历史父。该快照不是现行规范。原主线晋升前另核当时main完整HEAD及归档，当前不改main。

## 合入主线前

现行新决定、分工、目录与将来主线晋升条件读 [SUP-045 双线实施与合流](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-two-lane-delivery-20261225)。历史只归档精确可恢复对象；旧树不盲合并。完成完整同版本联动与验收后，先将旧main提交、树、原引用归档核查，再经正常受保护快进或合并晋升新集成，不提前移动、强推、删标签或发布。新旧权威不得混放为并行执行入口。

桌面、Core 与手机在同一候选上分层验证；业务写入仍由 Rust Core 承担。权威界面、项目合同和验收定义继续从 [现行入口](../../PROJECT_CURRENT.md)进入。发布冻结保持不变；云端构建或设备记录不能替代 Windows 实机与真机验收。 不借治理便利改动 CI、签章、验收条件或历史，也不默许发布。
