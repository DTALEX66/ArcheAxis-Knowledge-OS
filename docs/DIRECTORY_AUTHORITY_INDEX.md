# Directory Authority Index

> **现行入口**：任务与授权按[活动指针](current/AAOS-ACTIVE-EXECUTION.json)，实际进度按其指定的唯一执行记录。UI 原稿、索引与归档仅沿[唯一 UI 设计入口](current/AAOS-UI-AUTHORITY.json)（SUP-044；SUP-042 为历史）。正式宿主实现和品牌沿 [SUP-037 融合工作区](current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#fusion-workspace-default-20261128)与 [SUP-038 品牌规范](truth/NAMING_CONTRACT_V2.md#active-vector-brand)。文件身份及旧路径按[路径身份路由](current/AAOS-AUTHORITY-ROUTES.json)分类。

> **2026-10 历史快照**：当时选择了 [UI 优先 TaskPack](taskpacks/aaos-ui-first-20261009/TASKPACK.md)和 G01，仓库收敛记录见[当时接续](history/repository-consolidation-20261019/current/AAOS-REPOSITORY-CONTINUITY-20261012.md)。旧布局、五主题和任务暂停状态按原日期保存在历次决定中。
> 平台指令优先；平台范围内用户当前明确决定优先于项目旧描述。此文档同步不授予 commit、push、merge、发布、私人账户/会话访问或恢复暂停的云端任务权限；本机资源索引不是云端权限。


> Canonical directory classification for maintenance and future normalization.
> It names what a path is; it does not authorize a move, cleanup or deletion.

本机具体资源根以 [共享资源路径索引](SHARED_RESOURCE_PATH_INDEX.md) 为准：共用模型、外置工具、绿色软件、绿色版真实资料库、项目测试资料库分属不同职责。不得把真实资料库当测试目录或把共享库当本项目清理对象。

<a id="directory-retirement-20261230"></a>
## 目录收敛与原件恢复

[路径清单](../config/governance/directory-retirement-20261230.json)记录原树、逐组成员与大小。目录组取原树前缀减去保留清单，其余组逐个列出。每组按原路径排序，以 UTF-8 编码的路径、Git blob、十进制字节数、原件 SHA-256 用 NUL 分隔，每行 LF，再对全组计算 SHA-256。旧目录中冻结的相对引用在原树中解释。目录清单不授权任何操作。

历史分支 [归档提交](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/commit/09ad69db3e36802748418df847841b95ca56d293) 的第二父提交是 [迁移前原树](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/5d9c5d88d2575825c46e3faafa262355d3621783)。短历史检出须先取回该提交的 Git 对象。执行以下命令时将原路径替换为要核实的文件。可用 `git worktree add --detach <独立空目录> 5d9c5d88d2575825c46e3faafa262355d3621783` 只读查看完整原件，禁止向现行树批量还原。

~~~sh
git fetch --no-tags origin archive/aaos-history
git rev-parse 09ad69db3e36802748418df847841b95ca56d293^2
git ls-tree -rl 5d9c5d88d2575825c46e3faafa262355d3621783 -- <original-path>
git show 5d9c5d88d2575825c46e3faafa262355d3621783:<original-path>
python -B scripts/maintenance/authority_routes.py --resolve <original-path>
python -B scripts/maintenance/check_repository_governance.py
~~~

- [开源吸收证据](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/5d9c5d88d2575825c46e3faafa262355d3621783/docs/history/oss-absorption-evidence/)与[旧归并资料](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/5d9c5d88d2575825c46e3faafa262355d3621783/docs/history/repository-consolidation-20261019/)由离线 Git 读取器按原清单逐字节还原。缺失、改写或重复引入均会阻断校验。
- [旧交接](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/5d9c5d88d2575825c46e3faafa262355d3621783/docs/handoff/)、[方案](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/5d9c5d88d2575825c46e3faafa262355d3621783/docs/architecture/imported-designs/)、[早期收件](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/5d9c5d88d2575825c46e3faafa262355d3621783/workspace/intake/)和旧报告只作历史凭据。原始设计交付、有效开源清单、任务包合同、535 项业务归位和 26 项预留仍可沿现行索引查阅。
- 兼容启动器与 PM2 配置在 [scripts/launch/](../scripts/launch/)，不创建新根入口。工作树本地构建、临时证据和私有业务材料不参与此迁移。

## Authoritative topology

Current task selection is resolved by the active-execution pointer; ownership reconciliation retains the R6/M0 preservation constraints, SUP-022 and this index;
[现行目录处置台账](../config/governance/path-disposition.json)同时保留原始测量与当前登记。`measured` 永远按原提交复算；`current_ownership` 按当前 Git 跟踪文件核对。目录归类和逐路径写入授权是两件事。
The 0910 measurement keeps its original SHA and 69 historical gaps. R5 assigned
metadata owners and maintenance-only legacy lanes; that historical assignment is
not semantic absorption or a deletion grant. `.zcode/**` is private state and
denied for commit.

| Path / surface | Class | Canonical role | Normalization rule |
| --- | --- | --- | --- |
| `app/`, `knowledge_base/`, `inspiration_research/` | `COMPATIBILITY_SHIM` | `app/main.py` mounts both APIs. Worker staging still uses selected app modules. | Keep the existing import graph. |
| `Inspiration-Research/`, `archeaxis/` | `COMPATIBILITY_SHIM` | Dynamic facade and scheduler imports in `test_knowledge_research_facades.py`, `test_e2e_workflows.py` and legacy consumers. | Migrate these consumers before retiring paths. |
| `shared/`, `shared-contracts/`, `contracts/` | `SOURCE` / `COMPATIBILITY_SHIM` | `stage_backend_runtime.py` packages adapters. The workspace and plugin validators load the two root schemas. | Keep independent of generated contracts in `packages/`. |
| `apps/ArcheAxis.Desktop/` | `MIGRATION_DONOR` | Preserved Avalonia behavior and recovery reference under SUP-022 | Absorb qualified behavior into the formal host; retain old assets and do not claim installed takeover or Owner acceptance from this classification. |
| `crates/`, `services/python-workers/`, `packages/contracts/` | `SOURCE` | Rust Core, isolated capabilities, shared contracts | One vNext writer; actual protocol output must be validated. |
| `frontend/` | `SOURCE` | Formal React/TypeScript/Vite product UI under SUP-022 | Finite HostAdapter commands and generated contracts; no direct database, arbitrary file or Shell access. |
| `src-tauri/` | `SOURCE` | Formal Tauri 2 host under SUP-022 | Own Core lifecycle and finite authenticated business bridge; Rust Core remains the sole canonical writer. |
| `mobile/` | `LOCAL_COMPANION` | 纯本地手机伴侣、协议和离线包测试；不持有或写入业务主库 | Rust Core 仍为唯一写入方；手机目录内的运行证据与真实 Windows／手机验收分开。跟踪文件登记并不授予写入通道，未授权路径仍按目录规则默认拒绝。 |
| `desktop/`, `desktop/bootstrap/` | `SOURCE` / `COMPATIBILITY_SHIM` | The formal Tauri host imports the bridge in `desktop/src-tauri/`. Packaging uses bootstrap and NSIS verification. | Preserve those live consumers and the recovery subset. |
| `docs/current/`, `docs/truth/`, `docs/taskpacks/`, `docs/history/` | `CURRENT_RECORD`, `TRUTH_RECORD`, `PLAN`, `HISTORY` | Evidence, current records, plans and historical snapshots | Classify and link before archival; history is not deletion evidence. |
| `.hermes/` | `LEGACY_MIXED_PRESERVE` | Historical mixed assets; regenerability unverified | No new development writes; no blanket deletion. |
| `.project-local/` | `IGNORED_DEVELOPMENT` | Per-worktree/run state, caches and builds | Use `scripts/runtime/dev.py`; retained evidence is not disposable cache. |
| `.playwright-cli/` | `TRANSIENT_AUTOMATION` | Ignored browser-session residue | Remove only after exact content/path verification; it must never be staged. |
| Green `data/` | `PRESERVE_USER_DATA` | Out-of-repository runtime data | Never inspect, copy, clear, rename or delete for a repository repair. |
| Shared tool/model libraries | `EXTERNAL_BOUNDARY` | Reusable machine-local dependencies | May be consumed by declared path; never absorbed or reorganized by this repository. |

## 现行仓库目录校验

归档定位另跑 `python -B scripts/maintenance/check_repository_governance.py`。完整对象库直接核对 Git 对象。若按 `blob:none` 检出并有归档提交，用定位表的归档提交、快照路径和原目录运行 `git rev-parse <commit>:<path>` 取得目录树编号。将本仓 GitHub Git Trees API 的 `git/trees/<oid>?recursive=1` 原始 JSON 存入 `.project-local/cache/archive-trees/<oid>.json`。校验器逐项比对本地 Git 树、已在本地的对象大小和定位表，拒绝不完整、错源或不一致的元数据。该结果只证明定位信息。

在现行集成分支的独立工作树运行 `python scripts/check_path_conventions.py`。它只核对 Git 跟踪路径的归属、历史测量和根目录角色，不代替体积、发布或运行验收。历史测量提交须存在于本地；浅克隆缺少该提交时，补取记录所指的 Git 对象后再跑，不跳过。体积及生成输出走下方已有存储检查，不复制成第二套目录规范。

## 已实际归档

[本轮历史说明与接手记录](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/repository-hygiene-20261221/README.md)已从活入口分离，原路径保留导航。版本证明、运行依赖和真实资料不在这一批。

## 2026-12-25 分阶段根目录迁移与保护

本节说明目录生命周期和后继迁移条件，不改变前述权威、现行执行范围或验收状态，不授予独立删除许可。按固定 Git 身份对账，而非把旧命名、大小或历史属性当作退役依据；活动源码、恢复原件、运行输入和证据必须分别保全。

- **正式运行与兼容层**：保留 `frontend/`、`src-tauri/`、`crates/`、`services/`、`packages/contracts/`、`mobile/` 的正式边界。旧 `app/`、`shared/`、`knowledge_base/`、`inspiration_research/` 尚含实际消费者；`Inspiration-Research/api.py` 是兼容导入桥，不是第二份实现；`apps/ArcheAxis.Desktop/` 仍受 CI 构建/烟测和合同生成约束；`desktop/` 仍承担恢复壳。目录名为旧入口不代表可删除。
- **正式 worker 供体**：当前正式装配仍直接读取 `app/contracts/courseware_v1.py`、`app/contracts/general_learning_v1.py`、`app/adapters/courseware_lesson.py`、`shared/approved_paths.py`、`shared/obsidian_projection.py`、`shared/learning_scheduler.py`、`shared/safe_http.py`、`shared/file_detection.py`、`shared/compat/` 中 Anki 相关模块、`shared/mcp_surface.py`、`shared/core_client.py`、`shared/models/magika/` 以及 `shared-contracts/adapters/llm/litellm_adapter.py`。以 `scripts/release/stage_backend_runtime.py`、对应 worker 的加载路径、package data、锁文件与来源摘要作为迁移输入，不另建第二业务写入者。
- **角色供体与恢复原件（2026-12-26 已退役归档）**：`assets/astryn-full/` 的 217 文件 / 571,432,452 字节已于 2026-12-26 整体退役，只保留在 `archive/aaos-history` 的固定提交 `32d268680d359ecbe1ea754d81e3b11d80b4ac8f`（`docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/assets/astryn-full/`）。逐文件原路径、原 Git blob、字节数、SHA-256 与恢复命令见[归档素材定位表](current/AAOS-ARCHIVED-ASSET-LOCATORS-20261226.json)；`DIRECTORY_AUTHORITY.yaml` 已将 `assets/astryn/**`、`assets/astryn-full/**` 设为 `deny-commit`。正式会话使用的状态位图独立位于 `frontend/src/companion/assets/`，来源由 `frontend/src/companion/PROVENANCE.json` 绑定；旧126条同字节文件的恢复映射随其历史一起归档。外部源仓库、私有状态、原始用户资料未进入该次归档。
- **执行顺序**：先以逐路径所有权、业务/装配/测试/归档消费者、旧路径和回退定位形成 AX-DIR-010 兼容记录；对确认无活动消费者且有固定历史原件的独立载荷，可先作小批退役并保留索引。再由兼容/非 UI 维护线逐个迁移正式供体到明确 worker 边界，保持兼容导入和安装侧相对路径，实测同身份 Core/worker、正式装配与固定版本恢复；最后才审阅其余 Green 兼容聚合与恢复壳是否达退役条件。不得为整理目录跳过历史原件检查或降低现行构建、合同和恢复门禁。

### 2026-12-28 · 旧交接记录

2026 年 9 月至 12 月的 23 份旧接手与计划记录共 54,130 字节，已在[历史分支固定提交的原路径](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/7087a94e2869bff30548adb33c769e2446deba69/workspace/intake)逐件核对。当前源树只保留这些记录的[恢复索引](../config/governance/historical-intake-20261228.json)。索引记录来源提交、两侧目录树、每份原件的路径、字节数、Git 对象和 SHA-256。需要恢复时按归档提交和同名路径单独读取，在隔离目录核对身份。

两份仍被原始清单引用的记录继续保留。旧目录名不能单独决定是否移出。现有验收门实际读取的证据、许可、兼容测试和原件定位继续按各自合同保管。当前决策和进度仍从本页顶部的现行入口读取。

此后又逐字节核对 6 份旧资料，共 150,634 字节。原路径与历史分支固定提交一致，包括[根目录迁移记录](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/7087a94e2869bff30548adb33c769e2446deba69/docs/history/ROOT-RELOCATIONS.md)、[2026 年 10 月 24 日交接及清单](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/7087a94e2869bff30548adb33c769e2446deba69/docs/history/trae-agent-handoff-20261024)和[10 月 28 日交接、原文及映射](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/7087a94e2869bff30548adb33c769e2446deba69/docs/history/session-handoff-20261028-ui-followup)。恢复时可在空目录按固定提交取回原文件，再与候选 `ebf72f6c` 同路径的 Git 对象核对。10 月 8 日的复用交叉表清单仍是归档映射的直接输入，继续在原位保管。

## Required records before a move

Every proposed relocation or archival action must first have one row compliant
with the [AX-DIR-010 inventory schema](history/repository-consolidation-20261019/current/AX_DIR_010_INVENTORY_SCHEMA.md):
source and target path, owner, data class, hashes, consumer scan, rollback,
verification and an exact deletion-authorization state.

The [archived directory-migration adoption map](history/2026-11-01-preoct-archive/README.md)
is a historical proposal, partially superseded by R6/M0 and its dated freeze
banner. Use this index and the current project authority for present path roles.
A dirty tree, unresolved consumer, missing rollback receipt or `NOT_REQUESTED`
deletion state still stops any exact-path move or deletion.

## Relationship to other authority records

- [Documentation authority](DOCUMENTATION_AUTHORITY_INDEX.md) classifies
  document truth/current/history status.
- [Runtime and delivery authority](RUNTIME_DELIVERY_AUTHORITY_INDEX.md)
  governs the Windows executable chain.
- [Language boundary authority](LANGUAGE_BOUNDARY_AUTHORITY_INDEX.md)
  governs implementation ownership; a directory name cannot change it.
- [Repository normalization state](history/2026-11-01-preoct-archive-batch3/README.md)
  is a frozen 2026-09-03 snapshot; its React/Tauri and G0 sequencing are
  superseded by R6/M0. Its dated hygiene evidence remains historical and does
  not authorize a move or deletion.


## 2026-10-30 体积与文件规范

Owner 要求先清理项目体积、规范全部项目目录和文件，再推进后端优先任务；前端布局由 Owner 在云端修订。授权与顺序只沿活动指针 `execution_control.owner_priority_20261030`，本节不维护第二份进度。明确的本轮清理授权允许按已审查的精确清单清理可再生成缓存，替代旧注释中“所有历史编译缓存永不清理”的无限保留理解；大小、年龄、ignored 身份均不单独授予删除权限。

### 文件落点

| 内容 | 落点与规则 |
| --- | --- |
| 源码、合同、配置、维护工具和测试 | 保持上表模块归属；正式工具放 `scripts/`，不按后缀批量搬移。模块边界变更先核消费者与回退。 |
| 当前授权和进度 | 活动指针、现行决定与唯一执行记录。来源报告不成为第二状态中心，旧片段保持历史身份。 |
| Owner 输入和外部报告 | `workspace/intake/YYYYMMDD-topic/`，附原件、来源、大小、SHA-256 和证据边界；已有归档引用原位置。 |
| 历史正文和轻量索引 | `docs/history/`；迁移需哈希、消费者和旧路径映射；运行库、日志包和完整构建载荷不进 Git。 |
| 临时脚本、测试输出、日志和回执 | `dev.py` 分配的 `.project-local/runs/<worktree-id>/<run-id>/` 下 `tmp/`、`logs/`、`artifacts/`，不再散落至仓库根或 `.project-local/` 根。 |
| 编译和依赖缓存 | 沿 `dev.py` 的共享 Core/Host target 与 lock；同一依赖锁不每 run 完整复制。保留离线依赖源；清理中间产物会增加后续编译成本。 |
| 候选、回滚材料和运行证据 | 大载荷留项目 ignored 目录，Git 仅保存轻量 manifest/哈希/结论。保护有效候选、必要回滚及唯一失败；相同载荷收敛为一份，经逐文件替代映射与恢复验证保全旧引用。 |
| 原件、真实数据、共享资源和 Agent 私有状态 | 不因规范化改动；Green、模型库及共享盘不属本次清理。私有目录不读正文，不据项目名认领。 |

### 生命周期与增长检查

正式便携 producer 的 >=1GiB 装配必须在 mkdir/copy 前提供用途、共享方式、保留理由，并同步生成本批 pre 计量，finally 封存 post；不接受旧 current 代替实时调用，不提供绕过参数。唯一固定治理基线为活动指针 `execution_control.owner_priority_20261030.operator_storage_checkpoint`，descriptor schema 为 `aaos.operator-storage-checkpoint/v1`，字段为 `schema/path/bytes/sha256/report_schema/recorded_by/measurement_scope`；`path` 为本仓 `.project-local/runs/<identity>/<run>/artifacts/<report>.json`，`report_schema` 为 `aaos.storage-footprint/v2`，bytes/SHA 绑定原始报告。Codex 仅在已有 Owner 授权的实际治理批次完成后登记，不冒称新增 Owner 原话。此处不重复可变基线值；基线不逐包自动滚动。缺登记、CI 无本仓可核 checkpoint 时明确失败，只能在对应已授权批次初始化，不自动继承、降级或绕过。large-copy 的 storage owner 由 Git common 项目根决定，source owner 是真实工作树；合法 linked worktree 的 canonical run artifacts、active lease 与精确 HEAD/tree/脏源指纹通过绑定后，可作为正式 runtime 装配来源并写入 owner 的 canonical 计量/证据目录；只改 root、跨项目、外部、篡改、过期或覆盖不足的 checkpoint 仍拒绝。Cargo/npm 共享写入口仍仅限主根。

pre 或载荷投影的既有 growth_review 为 REVIEW_REQUIRED 时停止复制；NO_NEW_GROWTH_TRIGGER 与 measurement_status=PARTIAL 分开记录，旧债持平/下降不新增触发。PARTIAL 不等于完整预算合格，产品静态成员 PASS 不能替代存储覆盖结论。每个大批次同步前后计量，无人为时限；measured_at 不证明全仓静止。失败保留候选/原异常，不自动删除；backend-only 继续现有 in-place＋pinnedCore 路线。小于阈值的合成装配不触发全仓扫描。此边界只治理当前便携 producer，非跨 producer 原子容量保证。

1. `dev.py` 为新 run 创建 `run-metadata.json`，记录 storage/source owner、worktree、源码身份、创建时间、task/lease 与明确生命周期。运行完成自动结算为 finished/failed/cancelled；成功且可再生的普通 run 仅有 `tmp/`、`logs/` 在宽限期后可由精确 plan 回收，执行回执与输出摘要保留；失败诊断、pin/reference、正式候选、回滚材料与旧未分类 run 保留待核。
2. `storage_report.py` 计入源码、Git、环境、规范目录及散落目录的可读大小；不跟随 reparse point，不扫描凭据/Agent 私有目录。访问/长路径失败与排除项单列，可读下界不冒充完整体积。
3. 既有预算是复核线，编译缓存也计入。`--check-budgets` 可退出 2 触发审查，不能自动删除。相对同仓库 v2 基线新增规范外路径、类别首次超预算、净增超过 2 GiB，或当前超预算类别自身增长超过 2 GiB，均触发审查；其他类别减少抵消总量不豁免新越线或旧超预算类别的大幅增长。各超预算类别的可比较字节增量单列；旧债持平或下降不因此新增触发。基线承接有类别记录的旧债，不能把 PARTIAL 计量改成 PASS；有限反例与实际源码验证见[预算越线记录](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/storage-cleanup/2026-10-31-budget-crossing/README.md)及[旧超预算类别增长修复](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/storage-cleanup/2026-10-31-over-budget-class-growth/README.md)。
4. 大构建、打包、沙盒批次开始前和封存后各计量一次；单 run 预计超过 1 GiB，先记录载荷来源、共享方式、预计大小和保留理由。小测试不重复全仓扫描。生成者负责封存证据并清理可重建临时副本。
5. 沙盒输入应按源码/候选/工具指纹复用已验证的只读输入，重试只生成独立输出；不默认复制整套仓库、解释器、PowerShell 和安装器。共享输入改造须验证 guest 权限、写入隔离和身份绑定。
6. 目录规范化按“归属 → 消费者 → 目标与哈希 → 回退 → 执行 → 链接/行为验证”逐批处理。现有散落路径进入清单，不扩大 allowlist 掩盖问题，不一次批量改名破坏路径。
7. 精确删除须确认项目根内、无 reparse 逃逸、无人使用、源码/保护证据不在清单；副本有保留的同哈希替代，可重建缓存有锁定输入和重建命令；事后核对缺失/保留及退出码。拒绝项保留，不改 ACL 或终止共享进程。
8. 运行账本与不可变 CAS 身份由 [`project_storage.py`](../scripts/runtime/project_storage.py) 管理，状态、dry-run plan、精确确认 reclaim、pin/reference 与 cas-put/get/verify 是正式入口；账本不属于产品业务数据库。CAS 原子发布、SHA-256 核验并隔离损坏，正式 manifest/回执不覆写。预算、水位与增长复核仍只是自动优化/预约触发，不是固定容量上限；必要时先复用缓存、减并发或调整预留，只有真实空间不足才暂停相关构建并说明需要量与可回收量。

检查示例（新的唯一 run ID；输出目录由 dev.py 创建）：

```powershell
.\.venv\Scripts\python.exe scripts/runtime/dev.py --run-id storage-review-YYYYMMDD-N -- .\.venv\Scripts\python.exe scripts/runtime/storage_report.py --json .project-local/runs/be268a2d33/storage-review-YYYYMMDD-N/artifacts/footprint.json --baseline <本仓库已登记的v2基线.json> --check-budgets
```

退出 2 表示增长/布局/预算需要复核，退出 1 表示布局或计量有未覆盖项；`NO_NEW_GROWTH_TRIGGER` 仅表示没有新增触发条件。精确清理结果沿唯一执行记录与对应 manifest 查询。

共享沙盒输入的正式检查入口是 [`scripts/runtime/sandbox_inputs.py`](../scripts/runtime/sandbox_inputs.py)，沿 `dev.py` 使用独立 run。它要求精确的来源清单 SHA-256，先拒绝私有状态、开发缓存、Windows 路径别名和重复声明，再核完整文件集、大小和哈希；不复制载荷，不改原输入。`--prepare-proposal` 仅写三路只读输入、一路全新可写输出的 `lifecycle.wsb.proposed`，不会启动程序。输入仍可能被宿主修改，实际启动前须再次核验；历史清单的 approval 仅说明来源，不授予新一轮执行权限。

冻结的旧 launcher 只接受每 run 自有的 package/input 映射，不能直接套用共享提案。共享 launcher 的配置/来源绑定与 guest 真实写入隔离未合格前，不把 `.proposed` 改成可执行配置或重跑旧 staging 生成整包副本。来源清单含 `.mimosa` 等私有状态时拒绝复用；保留旧证据，在新的 canonical run 准备洁净输入，不修改历史清单或扩大私有路径豁免。操作示例和本轮有限证据见[共享输入续批记录](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/storage-cleanup/2026-10-30-followup/README.md)。

共享来源的后继正式执行入口为 [`scripts/runtime/shared_sandbox.py`](../scripts/runtime/shared_sandbox.py)，按新run完整重核后，由显式开关执行映射探针或具名同版本混合Core生命周期。其唯一ID意图、三路只读输入、独立输出、精确停止和源输入事后核验，已有[真实离线有限验证](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/storage-cleanup/2026-10-30-shared-sandbox/README.md)；这是该类别的替代路径，不回写冻结旧 launcher，不自动恢复UI/网络/模型权限，也不放行历史混合私有输入。后继[自有连接终态修复](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/storage-cleanup/2026-10-31-owned-connection-terminal/README.md)要求环境清场与本次保留句柄的退出证据分别满足，停止环境失败仍尝试回收自有连接；45项模拟测试不追认历史未确认进程或新一轮真实沙盒资格。继续保留共享来源供所有消费者和恢复使用，未完成的其他生产者仍单独审阅。

Native 历史公开胶囊的有限准备入口为 [`scripts/runtime/native_inputs.py`](../scripts/runtime/native_inputs.py)，仅接受已审来源/完整清单指纹，复用现存三路输入，输出落当前独立 run。共享入口的 `--prepare-native-probe` / `--execute-native-probe` 只准备或验证映射；原 native 命令另存 `.wsb.proposed`，不在该模式执行。[有限验证与接续条件](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/storage-cleanup/2026-10-31-native-input-reuse/README.md)区分宿主不复制输入与 guest 业务仍有复制；未来业务须重核输入/空输出并单独资格，不从 mapping PASS 推出整包生产者全面替代。

Legacy 备份探针 [`scripts/probes/backup_restore_probe.py`](../scripts/probes/backup_restore_probe.py) 沿 `dev.artifact_directory` 分配当前 run 下唯一 UUID，启动时不删除旧固定目录。其[实际合成库验证](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/storage-cleanup/2026-10-31-backup-probe-routing/README.md)不替代 Rust Core 备份/恢复验收；未知归属的旧散落资料继续保留。

正式 backend candidate 的 [`prepare_bundle.py`](../desktop/scripts/prepare_bundle.py) 由既有 stager 独占创建 fresh 最终根，在该根直接准备 Python，不再先建完整 `*-python-input` 再复制一次。仅当前 canonical run 的内部 callback 使用该路径；默认独立 stager 仍复制 donor 并拒绝覆盖。锁定依赖、wheel 和 timing 留当前 run，`UV_LINK_MODE=copy` 只传准备子进程，拒绝 link/nlink、额外成员和非预期改动；失败保全，不启动删旧输出。其[合成资格与后继检查](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/storage-cleanup/2026-10-31-backend-runtime-in-place/README.md)不等于生产打包、实测回收或安装资格。

### 外溢追踪与迁移

冲突旅程的洁净准备入口为 [`scripts/runtime/conflict_inputs.py`](../scripts/runtime/conflict_inputs.py)：只提取固定Git身份的有限harness文件，不复制旧repo/历史/私有状态，安装包和PowerShell沿清单 `source_roots` 复用本仓保留输入。其显式共享冲突执行已有[真实离线有限验证](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/storage-cleanup/2026-10-30-clean-conflict-inputs/README.md)。有限harness快照不是产品构建身份；旧输入及恢复映射仍保护，未自动授权旧目录清理。

Owner 2026-10-30 追加外溢数据追踪、迁移和清理，沿活动指针的同一体积/规范化优先项执行。先查已登记历史精确路径、项目生成入口/配置、运行证据与当前消费者；路径登记和名称相似均不能单独证明所有权。每批记录生产者、所有者依据、精确源/目标、大小/哈希、数据库侧文件组与占用、恢复方式、源文件清理授权及事后读回。先修生成落点，再迁移保全和清理已确认冗余，避免旧入口继续外写。

归档日志、测试输出和旧候选沿项目 ignored 归属路径存放；源码/文档沿正式模块和 intake/history。共享工具/模型缓存、系统文件、真实产品资料和代理私有状态分别保留；不以外溢治理授权扫描 Home、磁盘或重组其他项目。精确授权内可以连续处理；ACL/锁拒绝及未确认所有权只阻塞对应项，不能扩大权限或推断不存在。原始 DB/WAL/SHM/lock 不拆组或按旧时间删除，活动库须沿一致备份/导出。

### Frozen donor archive — 2026-09-26

`docs/history/branch-donors/execution-reliability-20260926/` is HISTORICAL_RECORD, not execution authority. ARCHIVE.json identifies three exact-tip, byte-preserved repository documents and source hashes. This bounded archive is repository documentation; it does not classify other mixed history paths. The source branch was retired on 2026-09-27 after review and a verified full-history local bundle; the six bounded imported documents and duplicate/move dispositions are recorded in [the consolidation manifest](history/DOCUMENT-CONSOLIDATION-20260927.json). Other mixed history paths retain their protected classification.

### 2026-10-31 Owner 最新产物保留覆盖

本次“除了最新构建和产物，其余全部删除”沿活动指针 `latest_only_cleanup_20261031` 及[实际记录](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/storage-cleanup/2026-10-31-portable-pair-qualification/LATEST-ONLY-RETIREMENT.md)。只保留现用最新可用候选和其真实运行/构建依赖；不按每个历史改版、phase或失败另造永久保留大包。旧生成的安装器、运行库、展开仓库副本、测试fixture/合成DB和编译缓存均可按生产者与精确scope退役，真实数据/原始输入/主源码/未知来源及私有状态除外。历史保留字样与14天提醒不覆盖此次已审退役；未知对象仍待核。

保留紧凑原失败、manifest、来源和实际结果，大副本不作为留证默认方式。优先复用已审归属与现有清单，用当前metadata、占用/删除句柄及缺失后验完成必要验证；普通再生缓存不强制重复全载荷hash、全RM或整包恢复演练。硬链接只unlink选中旧名字，不能宣称相同逻辑大小的物理释放。真实ACL/锁/执行策略拒绝仅阻塞对应范围，不绕过；读取权限不等于删除权限。

新产物先复用共享输入/原地准备并沿canonical run落点；替代者可用后退役旧生成副本，测试终态复核其temp/cache，当前仍需调试的最新版保留。固定增长基线只在已授权实际治理批次后更新，禁止逐包自动上调掩盖累计增长。现有>=1GiB便携producer门禁继续执行；其他producer的自动保留/增长门禁未全面覆盖，不能把本规则或NO_NEW_GROWTH_TRIGGER当作自动清理已经实现。

<a id="continued-storage-governance"></a>

### 合流存储边界

**2026-12-29 合流保留边界**　`build/` 中的共享和分工作树编译缓存可重建，现阶段保留。`runs/` 保存候选、签收、失败诊断及恢复证据。成功、可再生、租约已释放且通过宽限期、引用、路径和链接检查的 `tmp/`、`logs/` 才能进入精确回收计划。中断时只记录已移除的完整目录，剩余项重新计量和确认。当前只做实测与 dry-run，恢复核验和 Owner 批准前不执行回收。

正式源码和锁文件用 Git 及受控归档保全。历史原件保留来源、哈希及恢复路径。真实用户库和原件由产品备份恢复流程管理，始终排除在工程回收之外。可再生的 `node_modules`、临时构建与运行库不提交，绑定候选的产物及证据单独保留。

### 持续清理与已核验范围

继续使用本页的目录分类、固定增长基线和便携产物 pre／投影／post 门禁。按生产者、终态和最后使用者判断清理范围。相同内容或同路径的现有结论直接复用，只有对象、消费者、恢复来源或权限变化时才补核验。配置、源码和已验产品行为没有变化的清理批次沿用原测试结果。

| 产物 | 正式落点与保留规则 |
| --- | --- |
| 源码、合同、正式文档 | 进入既有源码模块或公开文档路径。比对 GitHub 时记录实际分支和完整提交 SHA，Git 树的文件大小只对照已提交源码。Release 附件独立比对大小及 SHA-256。 |
| 构建、下载和解包缓存 | 用开发启动器的 `.project-local/build/` 与 `.project-local/cache/`。同一锁定依赖复用一份缓存。删除公开包的解包副本前确认本地原包和锁文件校验；保留完成当前发布所需的构建。 |
| Node、WebView2、pytest 临时数据 | 用本次 run 的独立临时目录，pytest 由 `dev.py` 写入 `.project-local/task-runtime/pytest-tmp/`。终态后清理明确可再生的缓存和合成夹具。保留测试结果、运行清单、浏览器资料及真实或归属不明的数据。 |
| 旧实验安装器、展开运行树和前端生成物 | 用 `.project-local/runs/<checkout>/<run>/artifacts/` 或已声明的 artifacts 路径。优先保留现行完整安装基线、最新封存更新和实际需要的回滚件。同字节副本以保留原件和恢复映射回查。已确认被替代、源码可回查、无当前运行或回滚依赖的未发布实验构建，可按精确清单退役，保留原验收回执并更新直指旧实物的链接。 |
| 源料、历史原件及恢复依据 | 保留于 `.project-local/archives/`；在 Git 记录可公开的条目、摘要和结论。原件去重必须能用保留字节和映射完整恢复，并核对原 SHA-256。旧审计、日志和安装构建脚本可原位压缩并保留原路径。 |

每批记录精确作用域、源对象或生产者、当前消费者、处理结果、保留／恢复入口和实际容量变化，细节落项目 ignored 回执，结论只写[现行执行记录](current/AAOS-UI-FIRST-EXECUTION-20261009.md)。已处理路径从上一批回执接续。跳过的私有、ACL 拒绝和 reparse 路径由原有边界处理。

已退出的探针回放仍需原路径时，可在同一 NTFS 卷内合并既有的只读运行文件组。按清单和实际 SHA-256 核对内容，列出全部硬链接路径，确认权限、普通文件属性和数据流一致，并记录原时间和恢复方式。仅适用于已有只读共享约定的生成件；独立文件身份有约束、可被就地写入或归属未确认的路径继续分别保留。

`frontend/` 开发依赖沿 `package-lock.json` 和现有 `npm ci` 入口安装。发现旧包管理器缓存与现行安装并存时，按锁文件核对现行包和命令入口。先用现行安装重建残留命令脚本，在旧缓存暂时不可见时验证实际入口，随后退役旧缓存。Windows 清理嵌套包路径时使用原生长路径，直接解绑重解析点。

清理 Tauri 的编译中间件时，沿当前 Host 的 Cargo 依赖文件定位仍在使用的生成目录。只退役有生产记录且当前依赖文件未引用的旧前端内嵌缓存，保留对应的 Vite 输出、构建回执和最新 Host。旧 Release 的运行资源缓存可按同一发布清单与实际 SHA-256 从保留的运行时逐件恢复。历史探针仍在用的解释器、标准库、入口和其他恢复来源保留在原路径。

项目内保留的 Python 和 npm 依赖可按已安装包记录核对大型静态文件。依赖安装和构建空闲时可原位压缩，逐件核对内容、文件身份和修改时间，并保留锁文件、包清单和原压缩方式恢复入口。

已结束的沙盒内嵌 Git 副本可复用主仓的 Git 对象库。先核对发布分支和提交，从完整对象清单中识别已发布对象，将副本独有对象单独归档。退役重复包前后核对原对象、提交、目录树和引用，保留原运行回执以及重建独立对象包的入口。此规则作用于已确认归属的历史副本。

容量复核沿 [storage_report.py](../scripts/runtime/storage_report.py)。Windows 的 `--allocated` 按已处理的范围选 `runs`、`archives`、`build` 等，记录实占和排除项。预算与趋势继续使用 `--baseline` 同仓 v2 报告加 `--check-budgets`。两种口径分别记账。恢复数据占用从回收额中扣除，保留文件的硬链接别名减少只计路径变化。部分计量沿用 `PARTIAL`，估算标明沿用的范围。增长复核延续当前固定基线，物理实占下降本身不滚动或放宽基线。

### 2026-11-01 生产者治理后继

[本批实际记录与恢复入口](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/storage-cleanup/2026-11-01-governance-normalization/README.md)承接原S01/G01：local_pinned_packaging复用便携producer的固定增长基线和pre/投影/post，按payload+NSIS合计并有界复制；其他stager/build与linked-owner仍未全面覆盖。capability/search及资源builder/registry CLI沿dev分配独立工作目录，显式override不共享可写子目录，OCR不覆盖旧固定样本。目录历史原件按批次SHA/恢复映射归位，不扩大allowlist、不滚动checkpoint、不按旧mtime退役未知数据；历史消费者恢复完整原组后另核资格。
