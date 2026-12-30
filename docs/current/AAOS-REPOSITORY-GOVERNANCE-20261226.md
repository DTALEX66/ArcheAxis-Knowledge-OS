# 2026-12-26 仓库治理与最终权威换代记录（第一至十二批 + 最终收尾）

> 本文是 DSH 治理线与最终收尾的工程记录，不是产品能力或发布声明；现行产品范围、权限和验收仍读 [活动指针](AAOS-ACTIVE-EXECUTION.json)、[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md)、[SUP-045](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-two-lane-delivery-20261225)。历史批次原样保留供追溯；**最终冻结身份、同版验收结果、主线关系和旧本地库退役以 §12 与唯一执行记录为准**。

> **2026-12-27 复核**　以下保留各批记录。主线已快进，封存的工程结果包含失败项。历史恢复改用 [226 项原字节修复提交](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/commit/838f683e43c1e601d8c9c3ed3692b95c7df627d7)。最新资格及标签身份读[接续入口](AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227)。

> **原计划（2026-12-26）**：唯一新权威候选分支为 `release/aaos-authority-20261226`，从 `integration/aaos-current@0c23b377` 继续，包含 CODEX 最终前端 `c34c7924`（运行时 `e6edbaba`）、DSH R4.1 后端/合同 `438b3f1f`（代码 `c94f4436`）、治理 `a986936a` 与本轮修复。候选在冻结合同树完成同版验收后，以正常受保护快进替换 `main`；旧 `main` `e094837a…` 与全部有效历史保存在 `archive/aaos-history`。旧本地仓库 `ArcheAxis-Knowledge-OS` 只在四道退役硬门全部通过后删除。精确 commit/tree、验证计数与最终归档 SHA 见[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)与附注标签 `authority-aaos-20261226`。

## 1. 分工与边界

- 治理执行者：DSH（非界面）。治理工作树 `.project-local/worktrees/aaos-governance-20261226`，分支 `work/aaos-governance-20261226`，基于 CODEX 公开候选 `53429a6ae0818bb12b5a04969c1a01bb7324c4b2`。
- CODEX 继续在自己的 `u479` 工作树推进前端、视觉和真实业务验收；治理线没有在该工作树写入，也没有改动正在验收的源提交。
- 归档只写 `archive/aaos-history` 的**正常追加提交**；不修改 `main`，不强推，不重写历史，不删除标签或保护规则。
- 本批只完成**归档快照 + 两个独立载荷的退役**。其余历史目录仍待下一批迁移；不得把本页理解为“全部历史已迁出”或“可晋升”。

## 2. 2026-12-26 22:00 实际远端基线

以 `git ls-remote origin` 重新读取（运行时确认）：

| 引用 | 精确提交 | tree |
| --- | --- | --- |
| `main` | `e094837ab0932e307e08843b32dc5446abbe0a7c` | `5f10361c13c45f85a9ee5e1ad8a5fea440d24e96` |
| `integration/aaos-current` | `785c523bb41100964bb165347ce5eced5df84750` | （运行时以 `git rev-parse` 为准） |
| `archive/aaos-history`（本批前） | `beb1ac452ec4d113d19a27fd30ea4f10902bdfac` | `b77703f722545c27436fda6c88095ea56179adf9` |
| `codex/aaos-unified-20261226-handoff` | `3b7ce9bc86993d404814ce1a8a45d562f209bde9` | — |

本地保留的 DSH R4.1 终版为 `afbfb9e07feb46a6b1747fe373e07dfba9d0d4ba`（tree `08b9185f87e7a98230dd927173baa904af035901`），当时只在本地；治理线已把它临时推到 `work/aaos-dsh-backend-20261225` 保全对象，并在新归档快照中完整保存（见下）。CODEX 候选在治理期间继续前进（锁定基线后观测到 `175868e6…`），合流时以 CODEX 冻结的最终提交为准，不能回退。

## 3. 已保存的完整历史快照（`archive/aaos-history` 追加提交）

新提交：**`32d268680d359ecbe1ea754d81e3b11d80b4ac8f`**（tree `69a1a154bd672c4c56d4c740199a368261197c04`，父 `beb1ac452ec4d113d19a27fd30ea4f10902bdfac`）。

快照目录：`docs/history/repository-governance-20261226/snapshots/<name>/`。每个快照用同一个 Git 对象库的原始 blob，逐文件未改写；子树的 tree SHA 与源提交的 tree SHA **完全相等**（等价于 `git diff-tree` 逐项相等）：

| 快照 | 源提交 | tree（归档子树 == 源树） | 文件 | 字节 |
| --- | --- | --- | ---: | ---: |
| `main-e094837a` | 旧 main `e094837a…` | `5f10361c13c45f85a9ee5e1ad8a5fea440d24e96` | 15,185 | 982,109,070 |
| `dsh-r41-afbfb9e0` | DSH R4.1 `afbfb9e0…` | `08b9185f87e7a98230dd927173baa904af035901` | 15,791 | 1,004,521,968 |
| `candidate-53429a6a` | 合流基线 `53429a6a…` | `ac1914ac0fa867d5a54221f5e9cf8314ca905ce8` | 15,687 | 1,004,131,818 |
| `local-stash-03eed166` | 本地 stash 工作树 `03eed166` | `c0951f33c89d7ba2c468abf1944de2a2262fd593` | 15,417 | 1,004,981,291 |

旧 main `e094837a…` 同时也是 `archive/aaos-history` 的 Git 祖先，提交、树和既有标签对象可沿历史恢复；`snapshots/main-e094837a/` 是便于逐文件取用的完整副本。`README.md` 与 `manifest.json` 在 `docs/history/repository-governance-20261226/`。

归档快照不等于验收：历史树不是现行规范，不得作为构建或发布入口，也不得整体反向合入新版主线。

## 4. 本批已退役（只出当前树，不删除归档）

### 4.1 ASTRYN 全量角色供体：217 文件 / 571,432,452 字节

- 原路径：`assets/astryn-full/**`（基线全量）。
- 归档路径：`docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/assets/astryn-full/**`（固定提交 `32d26868…`）。
- 逐文件定位表：[AAOS-ARCHIVED-ASSET-LOCATORS-20261226.json](AAOS-ARCHIVED-ASSET-LOCATORS-20261226.json)。每条含原路径、原 Git blob、字节数、SHA-256、固定 archive commit、archive path 与恢复命令（217 条，共 571,432,452 字节）。
- `DIRECTORY_AUTHORITY.yaml` 已把 `assets/astryn/**` 与 `assets/astryn-full/**` 设为 `deny-commit`，禁止重新进入当前树；需要例外时另行取得 Owner 明确授权并登记。
- 正式会话使用的状态位图仍在唯一的正式位置 `frontend/src/companion/assets/`，来源由 `frontend/src/companion/PROVENANCE.json` 绑定；本次没有改动这些正式素材。旧同字节归一化映射随历史归档，不再作为现行导航。
- 影响测试已更新：风险分类不再保留已退役供体类，路径归属断言确认其被拒绝；命名冻结样本中移除该归档文件。回收的 545.0 MiB 是现行工作树净值，不是 Git 完整历史体积。

### 4.2 OpenMAIC / DeepTutor 上游整仓快照 → 27 文件运行时闭包

| 集合 | 文件 | 字节 |
| --- | ---: | ---: |
| 基线两个 `upstream/` 合计 | 8,317 | 198,113,021 |
| **保留最小闭包** | **27** | **1,600,210** |
| 已归档（移除） | 8,290 | 196,512,811 |

- 保留清单与逐项理由（字节/SHA-256/消费者）：[upstream-retention-20261226.json](../../config/governance/upstream-retention-20261226.json)。其中 26 个为运行、测试、构建、许可证/来源合同必需；另 1 个 `import-pptx-worker.mjs` 仅为保持执行记录 Markdown 链接。
- 关键证据：`frontend/src/presentation/importedCourse.ts` 直接使用 OpenMAIC 1.3.0 的 `lib/quiz/grading.ts`；`src-tauri/src/openmaic_html_preview.rs` 用 `include_str!` 编译 `e2e/fixtures/interactive-state.ts`；`tests/integrations/test_openmaic_slide_actions_replay.py` 需要 `@openmaic/generation` 的 7 个 originals；DeepTutor 9 个根级提取文件被 worker/Rust/SBOM 使用。`scripts/release/openmaic_closure.py` 的 702 文件 worker/vendor 装载闭包**不在本轮移除范围**，仍完整保留。
- 已归档的 8,290 个文件在 `docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/services/learning-providers/{openmaic,deeptutor}/upstream/`（完整快照即集合差为归档集）。完整快照之外不需要再复制一份同一内容。
- 归档只移除了上游完整供体演示/未接入源码；没有删 `RUNTIME-CLOSURE.json`、`vendor/`、已使用 worker、许可证/来源记录。原始上游演示 GIF 等只在历史快照中。
- 本批未把上游旧路径设为全局 deny 规则（保留闭包与已退役路径在同一前缀下）；由 `scripts/maintenance/check_repository_governance.py` 精确核对当前树 `upstream/` 恰为这 27 个文件，多一个即失败。

### 4.3 已替代的 2026-12-21 交接包：59 文件 / 3,990,069 字节

- 原路径 `docs/handoff/20261221-dot/**`；归档在 `docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/handoff/20261221-dot/**`（固定提交 `32d26868…`）。
- `docs/current` 与 `mobile/` 中的旧交接链接改写为固定提交的 GitHub 归档 URL；`AAOS-ACTIVE-EXECUTION.json` 的旧 `handoff` 指针同样指向该归档 URL。现行统一交接仍是 `docs/handoff/20261226-unified/`。
- `DIRECTORY_AUTHORITY.yaml` 已对该前缀设为 `deny-commit`。

### 4.4 已替代的视觉/研究设计：11 文件 / 5,323,028 字节

- 原路径 `docs/design/**`；归档在 `docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/design/**`（固定提交 `32d26868…`）。
- 这些是旧视觉/调研设计，只作历史复原；现行视觉只认 [AAOS-UI-AUTHORITY.json](AAOS-UI-AUTHORITY.json)。`AAOS-ACTIVE-EXECUTION.json` 的 `research_ref` 指向固定归档 URL；`.worklab` 的风险类移除该历史路径。
- `DIRECTORY_AUTHORITY.yaml` 已对该前缀设为 `deny-commit`。

### 4.5 LEGACY_MANIFEST 精简为六根门禁视图：1246 → 410 条

- 完整 1,246 条清单字节仍保存在归档快照 `docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/LEGACY_MANIFEST.yaml`（SHA-256 `b9330307ebc3db133f4c5248801a9edc0eaf25799724f4d673bf554e235e46a5`，473,533 B）。
- 当前树 `LEGACY_MANIFEST.yaml` 只保留 `DIRECTORY_AUTHORITY.legacy_roots` 真正校验的六个根：`app`(183)、`shared`(91)、`knowledge_base`(38)、`frontend`(53)、`src-tauri`(13)、`desktop`(32)，共 410 条（153,926 B）；每条原 `asset_id/path/category/review_status` 原样保留，全部仍为 `INVENTORIED_NOT_SEMANTICALLY_REVIEWED`。
- `config/governance/path-disposition.json` 的 `legacy_manifest_total_entries` 已改为 410；`check_path_conventions.py` 未改断言继续通过。其余 836 条非六根条目只存在于固定归档快照，不再复制到现行树。

### 4.6 已替代的旧前端任务包 docs/authority/taskpack-20261013-frontend-ui：105 文件 / 32,186,311 字节

- 原路径 `docs/authority/taskpack-20261013-frontend-ui/**`（含旧 UI 参考图、Noto 字体 15.68 MiB、vendor tarball、旧 TASKS/CHECKSUMS 合同）；归档在 `docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/authority/taskpack-20261013-frontend-ui/**`（固定提交 `32d26868…`）。
- `.gitattributes` 的 6 条路径例外已移除；`docs/DOCUMENTATION_AUTHORITY_INDEX.md` 的旧前端合同链接、活动指针的 `frontend_execution_overlay.source`、`AAOS-UI-REFERENCE-DIRECTION-20261015.json` 的 `selected_package` 已改为固定归档 URL。链接测试现已允许 `http(s)://` 永久归档链接，其他本地链接仍必须可解析。
- `scripts/check_repository_conventions.py` 的保留 manifest 校验仅对已归档的这一个前缀跳过“当前树必须存在”，其余登记仍必须存在并字节校验；`DIRECTORY_AUTHORITY.yaml` 已对该前缀设为 `deny-commit`。

### 4.7 已替代的旧后端宿主任务包 docs/authority/taskpack-20261013-backend-host：34 文件 / 504,773 字节

- 原路径 `docs/authority/taskpack-20261013-backend-host/**`；归档在 `docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/authority/taskpack-20261013-backend-host/**`（固定提交 `32d26868…`）。
- `.gitattributes` 的 2 条路径例外已移除；`docs/DOCUMENTATION_AUTHORITY_INDEX.md` 的旧后端合同链接与活动指针 `backend_host_execution_overlay.source` 已改为固定归档 URL。
- `scripts/check_repository_conventions.py` 的已归档 manifest 前缀加入该任务包；`DIRECTORY_AUTHORITY.yaml` 已设为 `deny-commit`。

### 4.8 已替代的 pre-SUP-044 权威/规划文档：104 文件 / 1,134,735 字节

- 退役范围：`docs/authority/taskpack-0905/**`、`taskpack-0906/**`、`taskpack-0908-r3/**`、`taskpack-1007-aaos-ui/**`、`vnext-reference/**`、`AGENTS.vnext-governance.md`。它们在当前 tests/scripts/config/current docs 中没有消费者（只在 `.ignore` 或旧账本中被提及）。
- 归档位置：`docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/authority/**`（固定提交 `32d26868…`）；`DIRECTORY_AUTHORITY.yaml` 对每一路径组设 `deny-commit`。
- `docs/authority` 现只保留 6 个门禁岛：`taskpack-0907`、`taskpack-0910-r3`、`taskpack-0912-r5`、`taskpack-0919-r6`、`taskpack-1004-aaos01`、`legacy`。

### 4.9 历史外部任务包 ZIP：3 文件 / 10,997,600 字节

- 原路径 `docs/history/external-taskpacks/**`（3 个旧 ZIP/README 文件，其中主包 10,988,693 B）；归档在 `docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/external-taskpacks/**`（固定提交 `32d26868…`）。
- 仅旧历史账本与 workspace 对账数据提及，没有当前 tests/scripts 读取；`DIRECTORY_AUTHORITY.yaml` 已设 `deny-commit`。

### 4.10 taskpack-0912-r5 部分退役（保留门禁岛）：151 文件 / 2,670,461 字节

- 原路径 `docs/authority/taskpack-0912-r5/**` 中除 22 个门禁岛文件之外的 151 个旧任务包文件归档在 `docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/authority/taskpack-0912-r5/**`（固定提交 `32d26868…`）。
- 保留的 22 个门禁岛：`research-v15/` 与 `frozen-r4/research-v15/` 下的冻结原件（8 个被 `tests/test_naming_conventions.py` 直接读取的 JSON 及其同目录研究文档），以及 `HUMAN-LEARNING.md`（能力吸收登记引用）。
- 因为保留岛与归档文件共享前缀，没有对该前缀设全局 `deny-commit`；`config/governance/repository-governance-20261226.json` 的 `retired_paths` 列出全部 151 条精确路径，`scripts/maintenance/check_repository_governance.py` 会逐条核验它们不在 tracked 树中。任何一条重新进入即失败。

### 4.11 旧 UI 调整包及历史专属 R7 测试：5 文件 / 5,030,028 字节

- 原路径 `docs/history/ui-adjustment-2026-10-02/**`（旧 UI 调整 ZIP 4,981,248 B、ARCHIVE_MANIFEST、README、旧提示词，共 4 文件）与 `tests/maintenance/test_r7_deliverables.py`（该归档的唯一代码读者，27 项只验证 2026-10-02 R7 交付物是否存在的历史测试）一并退役。
- 归档位置：`docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/**`（固定提交 `32d26868…`）；`DIRECTORY_AUTHORITY.yaml` 已对这两个路径设 `deny-commit`。没有其他测试 import 该历史测试。

### 4.12 AAOS-01 历史阶段证据与 repository-hygiene 记录：77 文件 / 367,464 字节

- 退役范围：`docs/history/aaos01-20261005/**`（56 文件）与 `docs/history/repository-hygiene-20261221/**`（21 文件）；归档在 `docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/**`（固定提交 `32d26868…`）。无当前 tests/scripts 读取。
- `README.md`、`Inspiration-Research/README.md` 等 11 条旧相对链接改写为固定归档 URL；`DIRECTORY_AUTHORITY.yaml` 对两个前缀设 `deny-commit`。

### 4.13 storage-cleanup / project-drift-audit / product-loop 历史笔记：114 文件 / 1,443,434 字节

- 退役范围：`docs/history/storage-cleanup/**`（82 文件）、`docs/history/project-drift-audit-20261021/**`（18 文件）、`docs/history/product-loop-20261019/**`（14 文件）；归档在 `docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/**`（固定提交 `32d26868…`）。
- 这些是历史证据/笔记，退役前已把 89 条相对链接（涉及 docs/current、workspace/intake、docs/history README 等）改写为固定归档 URL；文档门禁、路径门禁与 212 项治理相关测试通过。
- `DIRECTORY_AUTHORITY.yaml` 对三个前缀设 `deny-commit`。

### 4.14 低依赖历史笔记批次：26 个子目录 / 65 文件 / 667,567 字节

- 退役范围：`docs/history/` 下 26 个低依赖子目录（architecture、asset-scoped-probe-20261031、asset-scoped-real-model-20261031、backend-probe-transport-20261030、backend-response-format-20261031、bpr1-format-recovery-20261031、bpr1-mixed-batch-20261031、bundled-asr-offline-20261031、cloud-audit-20260926、colearning-real-model-20261031、daily-execution-logs-20261016、donor-branch-assets、dsh-backend-20260927、external-inputs、goal-state-summaries-20261001、handoff-20261016、plan-recovery-2026-10-02、r5-audit-delta-20260915、remote-branch-assets、semantic-search-bridge-20261031、teaching-plan-observation-20261031、teaching-plan-revision-20261031、ui-asset-audit-20261001、ui-handoff-20260928、vault-separator-classification-20261031、worktree-preserved-diffs）。
- 退役前已确认 tests/scripts/现行门禁输入无引用；归档在 `docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/**`（固定提交 `32d26868…`）。
- 25 条相对链接（docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md、docs/history/README.md、workspace 笔记及 docs/architecture/CURRENT_ARCHITECTURE.md 等）改写为固定归档 URL；`DIRECTORY_AUTHORITY.yaml` 对每个前缀设 `deny-commit`。

## 5. 量测（当前治理树，含治理新增记录）

| 量测 | 基线 `53429a6a` | 当前治理树 | 变化 |
| --- | ---: | ---: | ---: |
| tracked 文件 | 15,687 | 6,457 | −9,230 |
| tracked 字节 | 1,004,131,818 | 171,869,109 | −832,262,709（−82.9%） |
| 折合 | 957.6 MiB | 163.9 MiB | −793.7 MiB |

数值为 Git blob 字节合计（`git ls-tree -r -l`），含本治理提交新增的小型记录/测试文本；不是磁盘物理占用，不含 `.git` 完整历史、`.project-local` 运行/缓存、其他 worktree 或 ignored 数据。Git 对象库仍保留历史 blob 与旧树，故**不会**因本批工作树缩水而减小可恢复性；之后需要小体积时用单分支浅克隆按需取历史。

## 6. 本批未退役（仍待后续治理，不得宣称已全部归档）

仍留在当前树的明确历史载荷：`docs/history/**`（除已归档快照外）、`docs/authority/**` 中的 6 个门禁岛、`docs/taskpacks/**`、`workspace/intake/**`、`reports/history/**`。`LEGACY_MANIFEST.yaml` 的完整 1,246 条已归档，当前树只留六根门禁视图（见 §4.5）。

它们不是被遗忘：引用分析显示其中许多仍是现行门禁/测试的字节与哈希输入（活动任务包、格式矩阵、H01 来源追踪、资源目录生成、文档门禁、保留清单校验等）。整目录同时移除会破坏现有门禁与大量现行回归。下一批必须先逐个迁移这些消费者、更新记录与守卫，再追加归档并验证；不得为了赶进度绕过门禁或改写安全策略。`workspace/intake` 与 `docs/history` 中少量当前证据/材料按需迁到明确的现行位置，不复制成第二权威。

被忽略区 `.project-local/**`、其他 worktree、各远程/本地分支与标签的唯一成果、构建候选、私有恢复资产**不在本提交**；待专门台账与 D 盘库外私有恢复包核清后才处理。**main 尚未晋升，本机旧仓库尚未删除。**

## 7. 验证与治理守卫

- `python -B scripts/check_path_conventions.py`：通过。当前 owned 6,427/6,457（99.54%）；30 条 mobile 路径显式登记为 unowned（默认写拒绝），0 deny-but-tracked，0 ambiguous。历史测量块未改，并刷新 `current_ownership` 现场（数值复核后）。
- `python -B scripts/maintenance/check_repository_governance.py`：通过。检查退役前缀不再进入 tracked、上游恰为 27 个闭包文件且字节/SHA-256 一致、217 条素材定位表的身份与归档 blob 一致（归档提交在本地时）。
- `python -B scripts/ci/check_document_authority.py`：通过（在改动文档前已跑基线；本次文档修改后再复核）。
- `python -B scripts/check_repository_conventions.py`：基线已有 39 项失败（29 在 `reports/history` 的 BOM/换行，4 在旧 `docs/handoff`，3 在 `workspace/intake`，3 个 2026-12-26 新增 frontend 文件缺末尾换行）；旧 handoff 退役后降为 35 项，本批未新增失败，后续归档/修正这些历史目录时一并消除。
- `.github/workflows/ci.yml` 已新增调用新治理守卫的步骤。
- 目标测试：`tests/test_path_conventions.py`、`tests/test_ci_classifier.py` 在基线 53429a6a 上已存在移动端/前端公开许可证文件未分类的既有失败；本批更新了 astryn 断言，未冒充整套测试已全绿。
- 尚未进行：与 CODEX 最终前端候选合流、同版完整测试/真实业务/原生/视觉验收、Owner 对精确候选晋升授权、main 替换、四硬门与旧仓库删除。

## 8. 恢复方法（只读历史）

```powershell
git fetch origin archive/aaos-history
git fetch origin work/aaos-dsh-backend-20261225

# 读取旧 main 的一个任意文件（原提交对象在归档历史中可恢复）
git show e094837ab0932e307e08843b32dc5446abbe0a7c:<原路径>

# 读取 DSH R4.1 终版任意文件
git show afbfb9e07feb46a6b1747fe373e07dfba9d0d4ba:<原路径>

# 读取本批退役的 ASTRYN 文件（archive path = 固定前缀 + 原路径）
git show 32d268680d359ecbe1ea754d81e3b11d80b4ac8f:docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/assets/astryn-full/<相对路径>

# 只读检出整个旧 main 树到独立临时目录（不要覆盖当前工作树）
git archive 32d268680d359ecbe1ea754d81e3b11d80b4ac8f docs/history/repository-governance-20261226/snapshots/main-e094837a | tar -x -C <独立的空目录>
```

永久链接模板（固定提交，不随分支移动）：`https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/<name>/<原路径>`。

机器记录：[repository-governance-20261226.json](../../config/governance/repository-governance-20261226.json)、[upstream-retention-20261226.json](../../config/governance/upstream-retention-20261226.json)、[archived asset locators](AAOS-ARCHIVED-ASSET-LOCATORS-20261226.json)。归档快照的说明与清单在 `archive/aaos-history` 的 `docs/history/repository-governance-20261226/`。

## 9. 不授权事项

本页与归档提交不授权发布安装包、修改 main、删除旧仓库、上传私有/忽略区数据或跳过验收。四硬门（云端 main 与已验候选一致；历史与全部独有成果归档核实；库外私有数据恢复包；独立最小浅克隆验证）完成前不得删除本地旧仓库；本轮远未达到四硬门全部通过。

## 10. 顶层目录规范化与去留凭据（当前候选树）

治理以真实技术栈为准，不把 Tauri/Rust/React/Python/手机源码强行合并成单包。当前 tracked 顶层共 62 个条目；完整逐路径分类、字节、原 blob/SHA-256 与恢复路径见归档台账 `archive/aaos-history@32d26868` 下 `docs/history/repository-governance-20261226/analysis/migration-ledger-20261226.json.gz`（15,692 行），以及 `config/governance/path-disposition.json`。

| 顶层条目/组 | 处置 | 去留与消费者凭据 |
| --- | --- | --- |
| `frontend/`、`crates/`、`src-tauri/`、`services/`、`packages/`、`mobile/`、`config/`、`scripts/`、`tests/`、`contracts/`、`integration-tests/`、`shared-contracts/`、`packaging/` | **CURRENT 保留** | `PROJECT_CONTRACT.yaml` 的 `language_authority`/`architecture`：React/Vite + Tauri 2 + Rust Core 单写者 + 隔离 Python workers；`.github/workflows/ci.yml`、`vnext-ci.yml`、`scripts/ci/local_verify.py` 直接构建/测试这些根；移动端有独立协议与校验脚本；`shared-contracts/` 被 ruff/tests 引用（不是 `packages/contracts/` 的重复实现）。 |
| `app/`、`shared/`、`knowledge_base/`、`inspiration_research/`、`Inspiration-Research/`、`archeaxis/`、`apps/`、`desktop/` | **RUNTIME-DEPENDENCY / legacy maintenance，保留** | 不是当前产品入口，但仍有现行消费者：`pyproject.toml` 的 `[tool.setuptools.packages.find] include = ["app*","shared*","knowledge_base*","inspiration_research*","config*"]`；`.github/workflows/ci.yml` 对 `app shared knowledge_base inspiration_research Inspiration-Research shared-contracts/adapters app/workflow integration-tests scripts` 跑 ruff/compileall/pytest，并直接 import 这些包；`Cargo.toml` 的 workspace `exclude = ["src-tauri","desktop/src-tauri"]`；`vnext-ci.yml` 仍 `dotnet build apps/ArcheAxis.Desktop`；`DIRECTORY_AUTHORITY.yaml` 的 `legacy_roots` 保留六根。`Inspiration-Research/api.py` 是兼容导入桥，不是第二份实现。依 `PROJECT_CONTRACT.yaml` 的 legacy 边界，只有逐个迁移消费者并另验后才能在后续治理中退役。 |
| `docs/current/`、`docs/truth/`、`docs/architecture/`、`docs/contracts/`、`docs/integrations/`、`docs/environment/`、`docs/decisions/`、`docs/examples/`、`docs/ADR/`、`docs/migration/`、`docs/three-project-analysis/`、`docs/verification/` 等现行文档 | **CURRENT 文档/合同** | 由 `PROJECT_CURRENT.md`、`AUTHORITY.md`、`docs/DOCUMENTATION_AUTHORITY_INDEX.md` 路由；`check_document_authority.py` 只核对现行入口与在库哈希，不把历史当现行。 |
| `docs/history/`、`docs/authority/` 剩余部分 | **待后续退役的“门禁岛”** | 仍被文档门禁、格式矩阵、H01、资源目录生成、gitleaks receipt digest、路径/命名约定测试作为字节/哈希输入（详见 §6 与归档分析 `link-impact.md`）。本轮只移出无当前消费者的独立载荷，不整目录盲删。 |
| `docs/taskpacks/` | **CURRENT 活动任务包** | `docs/taskpacks/aaos-ui-first-20261009/**` 是 `active_taskpack`、冻结登记、H01 与能力目录的门禁输入；不得移出。 |
| `reports/` | **CURRENT 证据/待治理** | `reports/current/README.md` 是现行证据入口；`reports/history/**` 仍被模型供应商许可证证据、审计引用等读取，待与对应消费者迁移；不是运行许可。 |
| `workspace/` | **待后续治理** | `workspace/intake` 中有当前门禁/合同测试输入（例如 local pinned packaging、Sideglass authority 输入）；本轮未动，不对其做安全删除。 |
| [scripts/launch/](../../scripts/launch/) | 兼容启动器 | 原根目录四个脚本和 PM2 配置按 [现行目录索引](../DIRECTORY_AUTHORITY_INDEX.md#directory-retirement-20261230) 迁移。 |
| `.github/`、`.project/`、`.worklab/`、`.cargo/`、`.gitattributes`、`.gitignore`、`.gitleaks.toml`、`.ignore`、`.pre-commit-config.yaml`、`pyproject.toml`、`uv.lock`、`Cargo.toml`、`Cargo.lock`、`rust-toolchain.toml`、`Directory.Build.props`、`conftest.py`、`requirements.txt` | **CURRENT 构建/治理配置** | CI、锁文件、工具链与仓库门禁的真实输入；`.gitleaks.toml` 是安全配置，治理未放宽。 |
| `README.md`、`AUTHORITY.md`、`PROJECT_CURRENT.md`、`AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`DECISION_SUPERSESSION_LEDGER.yaml`、`DIRECTORY_AUTHORITY.yaml`、`PROJECT_CONTRACT.yaml`、`LEGACY_MANIFEST.yaml`、`THIRD_PARTY_NOTICES.md`、`SECURITY.md`、`LICENSE`、`CHANGELOG.md`、`AAOS-资料索引.md` | **CURRENT 入口/合同/许可/导航** | 入口与合同单一权威；`LEGACY_MANIFEST.yaml` 当前是六根门禁视图（见 §4.5），不是全量历史库存的替代；`AAOS-资料索引.md` 指向本地归档与外部原件。 |

- 已从顶层移除的只有 `assets/`（其唯一内容 `assets/astryn-full/**` 已按 §4.1 退役）；正式前端与陪伴素材继续在 `frontend/src/assets/`、`frontend/src/companion/assets/` 的唯一位置，不能因资产根消失而丢失。
- 没有为“整齐”重命名现行构建目录；`frontend/`、`crates/`、`src-tauri/`、`services/`、`packages/`、`mobile/` 保持真实技术栈路径。完整依赖闭包、许可证与归档证据见 `config/governance/upstream-retention-20261226.json`、`docs/current/AAOS-ARCHIVED-ASSET-LOCATORS-20261226.json` 与 `THIRD_PARTY_NOTICES.md`。

## 11. 2026-12-26 合流候选与独立云端检出

- 单一合流结果：`integration/aaos-current` 从 `785c523b…` 快进到 **`1b9cb530089e47c9348e4862985d6bc07c2d1c76`**（tree `343e186aacafdec4d3dc2044955d782853642ff8`），合并治理 `a38a20c7…` 与 CODEX `c34c7924…`。`main` 仍为 `e094837a…`。
- 独立云端检出：在 `_AAOS-Governance-Verify-20261226` 用 `git clone --filter=blob:none --no-checkout --depth 1 --single-branch --branch integration/aaos-current` 从 GitHub 实际检出；`--is-shallow-repository` 为 true。核对 HEAD/tree 与远端一致、tracked 6,713、`PROJECT_CURRENT.md` 可读、治理记录与 manifest 存在、全部已退役前缀不在树中。
- 同一最小克隆抓取 `archive/aaos-history`（blobless、depth 1）：tip `57dcba58…`；snapshots 含 `main-e094837a`、`dsh-r41-afbfb9e0`、`candidate-53429a6a`、`local-stash-03eed166`；`main-e094837a` 子树 SHA 实测为 `5f10361c13c45f85a9ee5e1ad8a5fea440d24e96`，等于旧 main tree；可从快照读出 `PROJECT_CURRENT.md`。这证明历史恢复不依赖本地旧对象。
- 闭包回归：`tests/integrations/test_openmaic_slide_actions_replay.py`、DeepTutor worker/response recovery、SBOM 范围内 154 passed / 8 skipped；`tests/test_release_sbom_coverage.py` 的 33 项失败在 CODEX 基线 `c34c7924` 上同样存在（如 `vendor/classroom-1.7.1/ORIGINALS.json` 的 source-only identity mismatch），不是治理裁剪引入。
- 本次独立检出只是对 `integration/aaos-current@1b9cb530` 与归档分支的云端可检出/可恢复核验；不替代 Owner 视觉签收、同版完整业务验收或 main 晋升授权。四硬门与旧仓库删除仍未完成。

## 12. 最终收尾：治理门、供应链、分类与权威换代

### 12.1 目录规范 35/39 项

- `scripts/check_repository_conventions.py` 在 `0c23b377` 工作树为 39 项、CI `--source head` 为 35 项：18 CRLF、13 BOM、4 尾空格、4 缺末行 LF。最终处置：4 个 HEAD 已为 LF 的当前文件只刷新工作副本（不产生无意义 diff）；`ReadingGraphGeometry.test.ts` 补末行 LF；其余 34 项来自 23 个必须保留逐字节身份的文件，新增 `_PRESERVED_EXACT_ORIGINALS` 精确路径+SHA-256 pin：2026-12-25 研究归档 18 文件（26/26 条目与 README 哈希实核一致）、Sideglass 3 个视觉参考源、Creativoma MIT LICENSE 两份（1,077 B，SHA-256 `b9fc44f0…`，Git blob `5b11cef7…`，上游原字节无末行 LF）。
- `.gitattributes` 为研究归档、Creativoma 原件加 `-text`；Sideglass 既有 `-text` 保持。未改写任何逐字原件、许可证或归档 manifest。`THIRD_PARTY_NOTICES.md` 增补 classroom 适配文件与 Creativoma 双副本来源。
- 新增 `tests/test_final_governance_invariants.py` 校验研究 manifest、Sideglass source index、Creativoma 双副本/NOTICE、治理 deny 规则全集与 pin 不悬空。

### 12.2 供应链 33 项 SBOM 失败

- 根因：`3da662cd` 合法更新 `classroom-1.7.1/ORIGINALS.json`（加入 adapted `course-end.ts` 记录与 integration 文案），但 `scripts/release_sbom.py` 仍 pin 旧 manifest `6b542510…`。上游 tag/tree、originals 与 adapted 三条身份已核对；旧 pin 精确等于 `95fbd292` 版，新 pin 精确等于当前 1,884 B 文件（`9d1544a2…`）。不是篡改来源，不改回旧 manifest。
- 更新 pin，并把实际采用的本地适配 `lib/classroom/course-end-actions.ts`（850 B，`c4b6363f…`）纳入 source-only 文件 pin。`tests/test_release_sbom_coverage.py` 由 33 failed/3 passed 变为 **36 passed**。
- 供应链台账/分类真实覆盖：`learning-provider-runtime` 补 `classroom-1.7.1/**`；新增 `formal-frontend-public-provenance`（`frontend/public/*LICENSE*`、`*NOTICE*`、`*SOURCES.json`、`*PROVENANCE*`）与精确范围的 `mobile-companion`（移动端脚本/样式/清单/证据 JSON，不含未复核新文件）。未分类路径由 39 降为 0；`test_ci_classifier.py` 与全量分类覆盖通过。移动端 Node 视觉清单仍未齐，不能以分类通过代替移动端验收。

### 12.3 架构门与实际工程

- `check_architecture.py` 在 `0c23b377` 有 14 项失败（5 项外部绝对路径/正则误报、9 项既有直调用探针的 `sys.path` 引导）。修复方式：正则模式解析覆盖 `finditer`/连接常量；`verify_ui_authority.py` 用仓库父路径动态检查私有定位；r11 探针合成路径不再硬编码；9 个既有 CI 探针/渲染器的精确行+AST 引导调用登记为 grandfather（仅原有调用，不泛化路径豁免）。架构门 0 失败，`test_architecture_guard.py` 27 passed。
- `DIRECTORY_AUTHORITY.yaml` 补齐低依赖历史批次 26 条 `deny-commit`（合计 YAML 52 条，覆盖治理 manifest 全部 46 条 deny），消除本地 path-conventions 看不到 `docs/**` 退役前缀重入的缺口；删除已退役 ASTRYN 文件的悬空 pin。

### 12.4 最终验收、换代与退役

- 源码候选 `C1 = 9fae49019ce8a98e1ece95429fb677d97348ab5a`（tree `e3d88ade21c838afd7d4540ec0efd3c26cce25ce`）；证据封存提交 `C2` 是 C1 的纯文档子提交，最终 `main`/`release/aaos-authority-20261226` 与附注标签 `authority-aaos-20261226` 指向它。历史归档最终 `a1f82c29a22dc3053663cdf4a55663996eec990c`（tree `5eb20460cfbae2b346bda66df9d33fd9e9972118`，标签 `archive-local-retirement-20261226`）包含 227 文件本地退役保全载荷；私有恢复根 `AAOS-Retirement-Recovery-20261226` 保存 34 区/1,664,579 文件与 231 文件恢复套件校验 PASS。精确同版验收计数、残留失败、四硬门、删后新浅克隆读数统一写入[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)的“最终合流候选”节及附注标签；本页不重复滚动状态，避免第二份互漂记录。
- 保留边界：剩余 `docs/history`/`docs/authority`/`workspace/intake` 仍承担现行门禁/合同测试输入，不按目录名盲删；移动端 6 视觉槽与真机、真实模型/SDK/公网、安装包签名/发布、Owner 逐页视觉签收等仍未完成，不能写成已实现或已验收。
