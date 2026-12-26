# OpenMAIC / DeepTutor upstream 最小运行时闭包分析（只读）

- 分析对象：`services/learning-providers/openmaic/upstream`（3,833 个 tracked 文件，127,605,681 B）与
  `services/learning-providers/deeptutor/upstream`（4,484 个 tracked 文件，70,507,340 B）。
- 基线：`53429a6ae0818bb12b5a04969c1a01bb7324c4b2`（`git rev-parse HEAD`）。
- 治理工作树：`<AAOS_REPO_ROOT>\.project-local\worktrees\aaos-governance-20261226`。
- 本轮未修改任何 tracked 文件、未执行 `git add/rm/commit`、未提交/推送；本报告与同目录分析产物是唯一写入。
  基线采集时 `git status --porcelain -- <两个 upstream 目录>` 为空。
- **复核时的并发状态（2026-12-26）**：另一 lane 已按与本保留清单**完全相同**的 27 个路径，将 8,290 个文件
  staged 删除并移走工作区副本（`git status --short -- <upstream>` 为 8,290 个 `D `；`git diff --cached
  --name-status` 的删除集合与 `archive-upstream-paths.txt` 完全相等；HEAD 仍为 `53429a6a`，未提交）。
  当前 tracked upstream 文件为 **14 + 13 = 27**。本轮只读校验器已对裁剪后的工作树重新执行
  `--expect-pruned` 并通过（见 5.1）。完整归档是否已落盘只能由执行归档的 lane 证明，本报告未核该外部副本。
- 一句话结论：**两个完整 upstream 快照都不是当前运行、构建或测试的整体依赖**。只需保留 27 个文件
  （其中 26 个为运行/测试/构建/许可证/合同必需，另 1 个是为保持当前执行记录 Markdown 链接的可选文件）；
  其余 8,290 个文件可整体归档，约 196.5 MB（187.4 MiB）。

## 0. 交付物（本目录）

| 文件 | 内容 |
|---|---|
| `closure.md` | 本报告 |
| `retain-upstream-paths.txt` | 27 行保留清单（与下面第 2 节逐行一致） |
| `archive-upstream-paths.txt` | 8,290 行可归档清单（repo 相对路径，一行一个） |
| `archive-upstream-paths.nul` | 同上的 NUL 分隔版本，可直接 `git rm --cached --pathspec-from-file=... --pathspec-file-nul` |
| `RETAINED-UPSTREAM.proposal.json` | 保留集的 bytes / sha256 / 原因 / 汇总；可作为新持久化 manifest 的草案 |
| `verify_upstream_closure.py` | 本轮实际运行的只读静态校验器；`--emit` 会重写上面清单，`--expect-pruned` 用于裁剪后校验 |
| `grep-upstream-refs.txt` | 全仓 `upstream/` 引用扫描的原始命中（排查底稿） |

> 注意：`archive-upstream-paths.*` 是**裁剪前基线**的派生集合。裁剪后不要再带 `--emit` 运行校验器，
> 否则会把 8,290 行归档清单覆盖成 0 行；默认（不带 `--emit`）是只读校验。裁剪后请用 `--expect-pruned`。

## 1. 结论与数量

| 集合 | 文件数 | 字节 | 说明 |
|---|---:|---:|---|
| 保留（建议） | **27** | **1,600,210** | 其中 26 个必需 + 1 个文档链接可选 |
| 其中 OpenMAIC | 14 | 665,936 | 3 个 provenance/配置 + 11 个快照内文件 |
| 其中 DeepTutor | 13 | 934,274 | 全部位于 `deeptutor/upstream/` 根（快照外），不在 `DeepTutor-1.7.1/` 内 |
| 可归档 | **8,290** | **196,512,811** | OpenMAIC 3,819 + DeepTutor 4,471 |
| 裁剪后 tracked 合计 | 27 | 1,600,210 | 当前 8,317 − 8,290 |

严格最短变体：若同时修改 `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md:8393` 的链接
（或接受该历史链接失效），可不保留 `OpenMAIC-1.3.0/lib/server/agent-runtime/import-pptx-worker.mjs`
（3,464 B）；此时为 **26 个文件 / 1,596,746 B**，归档 **8,291 个 / 196,516,275 B**。

### 两个 upstream 的保留/归档形态

- **DeepTutor**：`services/learning-providers/deeptutor/upstream/DeepTutor-1.7.1/` **整棵树 4,471 个文件
  （69,573,066 B）全部可归档**。实际被运行的 9 个 donor `.py/.yaml` 文件本来就是放在
  `deeptutor/upstream/` 根目录的提取副本，不是从 `DeepTutor-1.7.1/` 树里动态加载的。根目录 13 个文件全部保留。
- **OpenMAIC**：`upstream/OpenMAIC-1.3.0/` 内只保留 11 个文件，其余 3,819 个文件（126,939,745 B）
  可归档；`upstream/` 根目录 3 个文件（`README.md`、`OpenMAIC-1.3.0-SOURCE-MANIFEST.json`、
  `.gitattributes`）保留。

## 2. 建议保留清单（27 路径，可直接用于 git rm --cached 的反选）

```text
services/learning-providers/deeptutor/upstream/.gitattributes
services/learning-providers/deeptutor/upstream/DeepTutor-1.7.1-SOURCE-MANIFEST.json
services/learning-providers/deeptutor/upstream/README.md
services/learning-providers/deeptutor/upstream/THIRD_PARTY_NOTICES.md
services/learning-providers/deeptutor/upstream/agentic_labels.py
services/learning-providers/deeptutor/upstream/answers.py
services/learning-providers/deeptutor/upstream/importing.py
services/learning-providers/deeptutor/upstream/learning_models.py
services/learning-providers/deeptutor/upstream/question_language.py
services/learning-providers/deeptutor/upstream/question_pipeline.en.yaml
services/learning-providers/deeptutor/upstream/question_pipeline.py
services/learning-providers/deeptutor/upstream/question_pipeline.zh.yaml
services/learning-providers/deeptutor/upstream/teaching.py
services/learning-providers/openmaic/upstream/.gitattributes
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0-SOURCE-MANIFEST.json
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/LICENSE
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/e2e/fixtures/interactive-state.ts
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/lib/quiz/grading.ts
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/lib/server/agent-runtime/import-pptx-worker.mjs
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/packages/@openmaic/generation/LICENSE
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/packages/@openmaic/generation/package.json
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/packages/@openmaic/generation/snippets/speech-tts-readability.md
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/packages/@openmaic/generation/src/action-parser.ts
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/packages/@openmaic/generation/src/prompt-formatters.ts
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/packages/@openmaic/generation/templates/slide-actions/system.md
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/packages/@openmaic/generation/templates/slide-actions/user.md
services/learning-providers/openmaic/upstream/README.md
```

### 2.1 每个路径的角色与证据（可逐项复核）

**OpenMAIC（14）**

| 路径（相对 `openmaic/upstream/`） | 字节 | 保留原因与证据 |
|---|---:|---|
| `.gitattributes` | 457 | 字节保持边界：`** -text -eol -filter -diff -merge`。根 `.gitattributes:216-217` 只标记 `linguist-vendored`，**没有**为快照内保留文件逐项 `-text`；保留本文件才能在归档快照内 `.gitattributes` 后仍保持 donor 字节。 |
| `README.md` | 2,227 | 来源说明；`docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml:179` 明确引用此路径。 |
| `OpenMAIC-1.3.0-SOURCE-MANIFEST.json` | 626,122 | `retained_manifest` 合同；`docs/current/AAOS-LEARNING-ABSORPTION.json:11`、`docs/current/AAOS-ACTIVE-EXECUTION.json:874`、`scripts/maintenance/audit_unified_coverage.py:139-141`（`is_file()`）。 |
| `OpenMAIC-1.3.0/LICENSE` | 1,065 | `frontend/vite.config.ts:86-96` 的 `OpenMAIC-Quiz-LICENSE.txt` 构建产物直接读取此路径（`:87` 的 `../upstream/OpenMAIC-1.3.0/LICENSE`）；缺失会让前端构建失败。 |
| `OpenMAIC-1.3.0/lib/quiz/grading.ts` | 3,525 | 生产导入：`frontend/src/presentation/importedCourse.ts:1` 引入 `gradeChoiceQuestions`，`:79-89` 的 `localChoiceScore` 调用它；生产消费者 `frontend/src/components/ImportedCoursePanel.tsx:13`、`frontend/src/presentation/openMaicCourseReview.ts:4`。`grading.ts:1` 只有 `import type { QuizQuestion } from '@/lib/types/stage'`，`frontend/tsconfig.json:10` 已把该别名指向 `vendor/scene-content-0.3.28-original/dsl/src/stage.ts`，因此**不需要**保留 upstream 的 `lib/types/stage.ts`。 |
| `OpenMAIC-1.3.0/e2e/fixtures/interactive-state.ts` | 3,380 | Rust 编译期 `include_str!`：`src-tauri/src/openmaic_html_preview.rs:295`（`:306-322` 的测试直接用该 HTML 计算 CSP hash）；前端测试 `?raw`：`frontend/src/__tests__/OpenMaicSceneReader.test.tsx:16`、`frontend/src/adapters/openMaicCourseArchive.test.ts:5`。 |
| `OpenMAIC-1.3.0/packages/@openmaic/generation/LICENSE` | 1,065 | `tests/integrations/test_openmaic_slide_actions_replay.py:18,67-75` 逐个比对 `UPSTREAM/<relative>` 与 `vendor/generation-0.3.28-slide-actions/ORIGINALS.json`；`LICENSE` 是 originals 之一。 |
| `.../generation/package.json` | 1,798 | 同上，`ORIGINALS.json` 的 `originals['package.json']`（`sha256 5308b268…`）；该测试的 `record["license"] == "MIT"` 也依赖它。 |
| `.../generation/src/action-parser.ts` | 5,936 | 同上，originals 之一（`bb0e690b…`）。 |
| `.../generation/src/prompt-formatters.ts` | 6,922 | 同上，originals 之一（`5e36537e…`）。 |
| `.../generation/templates/slide-actions/system.md` | 7,907 | 同上，originals 之一（`6f7119c8…`）。 |
| `.../generation/templates/slide-actions/user.md` | 393 | 同上，originals 之一（`71a95329…`）。 |
| `.../generation/snippets/speech-tts-readability.md` | 1,675 | 同上，originals 之一（`d20aaa62…`）。 |
| `OpenMAIC-1.3.0/lib/server/agent-runtime/import-pptx-worker.mjs` | 3,464 | **可选**：仅 `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md:8393` 的 Markdown 链接指向它；无运行时代码导入。保留它可使 `scripts/workflow/execution_preflight.py` 的全仓 Markdown 链接扫描不新增断链；不保留则须同步改该链接。 |

**DeepTutor（13，全部在 `deeptutor/upstream/` 根，不在快照树内）**

| 路径（相对 `deeptutor/upstream/`） | 字节 | 保留原因与证据 |
|---|---:|---|
| `.gitattributes` | 378 | DeepTutor 的 `** -text -eol -filter -diff -merge` 边界；根 `.gitattributes:4-13` 另外逐项 pin 了 10 个保留数据/许可文件。 |
| `README.md` | 1,673 | 来源说明；`docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml:86` 引用。 |
| `DeepTutor-1.7.1-SOURCE-MANIFEST.json` | 721,897 | `retained_manifest` 合同；`docs/current/AAOS-LEARNING-ABSORPTION.json:19`、`docs/current/AAOS-ACTIVE-EXECUTION.json:865`、`scripts/maintenance/audit_unified_coverage.py:139-141`。 |
| `THIRD_PARTY_NOTICES.md` | 5,165 | 许可证/来源与 SBOM pin：`THIRD_PARTY_NOTICES.md:56,69`；`scripts/release_sbom.py:122,140-142`；`tests/test_release_sbom_coverage.py:109,215`。 |
| `answers.py` | 1,538 | `services/learning-providers/deeptutor/grade_worker.py:19-25`（`UPSTREAM_ROOT / "answers.py"`，并 pin `fdfbaee6…`）；`scripts/release/stage_backend_runtime.py:162`；`scripts/release_sbom.py:130`；`crates/archeaxis-application/src/executor/deeptutor_grade.rs:138`。 |
| `importing.py` | 8,880 | `practice_import.py:33-36`；`stage_backend_runtime.py:163`；`release_sbom.py:131`。 |
| `question_pipeline.py` | 93,738 | `question_normalizer.py:24-27`；`question_turn_worker.py:29-36`；`stage_backend_runtime.py:171`；`release_sbom.py:132`。 |
| `question_pipeline.en.yaml` | 25,482 | `question_turn_worker.py:30-36`；`tests/test_deeptutor_question_turn.py:99-101,377-384`；`stage_backend_runtime.py:172`；`release_sbom.py:133`。 |
| `question_pipeline.zh.yaml` | 22,946 | 同上（zh）；`stage_backend_runtime.py:173`；`release_sbom.py:134`。 |
| `question_language.py` | 4,860 | `question_turn_worker.py:30-36`；`stage_backend_runtime.py:174`；`release_sbom.py:135`。 |
| `teaching.py` | 8,374 | `teaching_feedback_worker.py:28-33`；`tests/test_deeptutor_teaching_feedback.py:392-398`；`stage_backend_runtime.py:179`；`release_sbom.py:136`。 |
| `learning_models.py` | 31,784 | `teaching_feedback_worker.py:28-33`；`tests/test_deeptutor_teaching_feedback.py:392-398`；`stage_backend_runtime.py:180`；`release_sbom.py:137`。 |
| `agentic_labels.py` | 7,559 | `response_recovery.py:25,32-35`；`tests/test_deeptutor_response_recovery.py:68`；`release_sbom.py:138`；`scripts/check_repository_conventions.py:268-276` 对它有 byte pin。**不在** `PRACTICE_FILES` 运行时打包清单内，但属于测试/恢复适配器与 SBOM 的必需来源。 |

> 上表所有 64 位 SHA-256 见 `RETAINED-UPSTREAM.proposal.json`；本轮 27/27 个文件重新计算后与表中
> bytes / sha 以及 `release_sbom.py` / worker PINS / ORIGINALS 中的值一致（`verify_upstream_closure.py` PASS）。

## 3. 可归档清单

规则（与 `archive-upstream-paths.txt` 完全等价）：

```text
# 全部归档
services/learning-providers/deeptutor/upstream/DeepTutor-1.7.1/**

# 除上面第 2 节 11 个 OpenMAIC-1.3.0 内保留文件外的全部归档
services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/**
```

| 归档前缀/集合 | 文件数 | 字节 | 备注 |
|---|---:|---:|---|
| `deeptutor/upstream/DeepTutor-1.7.1/**` | 4,471 | 69,573,066 | 整棵快照（含 `.env.example`、自身 `.gitattributes`、README、tests、web 等全部）；根目录 13 个保留文件不在此前缀内。 |
| `openmaic/upstream/OpenMAIC-1.3.0/**` 除 11 个保留文件 | 3,819 | 126,939,745 | 含 `app/`、`components/`、`lib/` 其余、`packages/` 其余、`tests/`、`e2e/` 其余、`public/`、`render-service/`、`.env.example`、`.gitattributes` 等。 |
| 合计 | 8,290 | 196,512,811 | 精确列表：`archive-upstream-paths.txt` / `.nul`；可用 `retain-upstream-paths.txt` 反选。 |

特别说明两个 `.env.example`（`OpenMAIC-1.3.0/.env.example` 38,087 B、`DeepTutor-1.7.1/.env.example` 1,131 B）
本身没有运行消费者；它们只是因为旧完整快照存在而在 `scripts/runtime/storage_report.py:42-63` /
`scripts/runtime/dev.py:297-309` 被列为“公开模板”例外。归档它们不会让任何消费者失败。

### 3.1 从保留清单反选、核对（只读命令）

```powershell
$wt = '<AAOS_REPO_ROOT>\.project-local\worktrees\aaos-governance-20261226'
$ga = '<AAOS_REPO_ROOT>\.project-local\governance-analysis'
$keep = Get-Content -LiteralPath "$ga\retain-upstream-paths.txt"
$all = git -C $wt ls-files -- 'services/learning-providers/openmaic/upstream' 'services/learning-providers/deeptutor/upstream'
$archive = $all | Where-Object { $_ -notin $keep }
$archive.Count      # 期望 8290
($all | Where-Object { $_ -in $keep }).Count  # 期望 27
```

裁剪动作现已由另一 lane 完成（不是本轮分析动作）：HEAD 仍为 `53429a6a`，`git status --short -- <两个
upstream 目录>` 为 8,290 个 `D `（已 staged），删除集合与 `archive-upstream-paths.txt` 完全相等，
27 个保留文件均仍在原路径；归档副本是否落盘由归档 lane 核验。复核命令：

```powershell
$wt = '<AAOS_REPO_ROOT>\.project-local\worktrees\aaos-governance-20261226'
$ga = '<AAOS_REPO_ROOT>\.project-local\governance-analysis'
# 若在未裁剪的基线上重放，可先用 .nul 路径清单执行同一命令：
#   git -C $wt rm --cached --pathspec-from-file="$ga\archive-upstream-paths.nul" --pathspec-file-nul
# 当前已裁剪：核对 tracked / staged 与清单一致。
(git -C $wt ls-files -- 'services/learning-providers/openmaic/upstream' 'services/learning-providers/deeptutor/upstream' | Measure-Object -Line).Lines
# 当前 27；基线裁剪前为 8317
(git -C $wt diff --cached --name-status -- 'services/learning-providers/openmaic/upstream' 'services/learning-providers/deeptutor/upstream' | Measure-Object -Line).Lines
# 当前 8290（全部为 D）
```

若只保留 26 个（不保留 `import-pptx-worker.mjs`），先从 `retain-upstream-paths.txt` 删去该行，再用
`archive-upstream-paths.nul` 前应重新生成（或在 27 基础上额外 `git rm --cached` 该一行）——
**不要**混用 27 与 26 两个版本的清单。

## 4. 证据：为什么是这些、为什么不是整树

### 4.1 OpenMAIC：真实消费者

- **生产前端**：`frontend/src/presentation/importedCourse.ts:1` → `upstream/OpenMAIC-1.3.0/lib/quiz/grading`；
  该模块被 `frontend/src/components/ImportedCoursePanel.tsx:13`、`frontend/src/presentation/openMaicCourseReview.ts:4`
  等生产代码使用。`grading.ts:1` 只有一条 **type-only** import，别名在 `frontend/tsconfig.json:10` 指向
  `openmaic/vendor/scene-content-0.3.28-original/dsl/src/stage.ts`；`vendor/` 不在本次归档范围。
- **构建产物许可**：`frontend/vite.config.ts:86-96`（`generateBundle`）从
  `../upstream/OpenMAIC-1.3.0/LICENSE` 读取字节生成 `OpenMAIC-Quiz-LICENSE.txt`；`LICENSE` 必须存在。
- **Rust 编译期 fixture**：`src-tauri/src/openmaic_html_preview.rs:295` 的
  `include_str!("../../services/learning-providers/openmaic/upstream/OpenMAIC-1.3.0/e2e/fixtures/interactive-state.ts")`；
  同文件 `:306-322` 用其中的 HTML 计算 CSP hash。fixture 缺失不是运行时降级，而是 `archeaxis-desktop` 编译失败。
- **前端测试 fixture**：`frontend/src/__tests__/OpenMaicSceneReader.test.tsx:16`、
  `frontend/src/adapters/openMaicCourseArchive.test.ts:5` 都 `?raw` 导入同一 fixture。
- **slide actions 原始件测试**：`tests/integrations/test_openmaic_slide_actions_replay.py:18` 的
  `UPSTREAM = .../upstream/OpenMAIC-1.3.0/packages/@openmaic/generation`，`:67-75` 遍历
  `vendor/generation-0.3.28-slide-actions/ORIGINALS.json` 的 7 个 `originals` 并比对
  `sha256((UPSTREAM / relative).read_bytes())`。该测试不依赖 Owner ZIP、默认收集，因此这 7 个文件
  （含 `LICENSE`、`package.json`）必须保留；`ORIGINALS.json` 里没有 `scene-generator.ts`，测试读的是
  `vendor/.../scene-content-0.3.28-original/generation/src/scene-generator.ts`，故 upstream 的
  `src/scene-generator.ts` 不需要留。
- **其它 OpenMAIC 测试不读这棵树**：`tests/integrations/test_openmaic_outline_replay.py:17`、
  `test_openmaic_quiz_replay.py:18`、`test_openmaic_quiz_actions_replay.py:19`、
  `test_openmaic_scene_content_originals.py:16-18` 读的是 `.project-local/archives/owner-inputs/.../
  OpenMAIC-1.3.0.zip`（若本地档案缺失会 skip），不是当前 upstream 树。
- **来源/合同**：见 2.1 的 README、manifest、`.gitattributes`。

### 4.2 DeepTutor：真实消费者

- **运行时打包是有限清单**：`scripts/release/stage_backend_runtime.py:153-181` 的 `PRACTICE_FILES`
  明确列出 8 个 upstream 路径（`answers.py`、`importing.py`、`question_pipeline.py`、两个 YAML、
  `question_language.py`、`teaching.py`、`learning_models.py`）；`:1541-1557` 按该 dict 逐个
  `add(donor)` 并复核身份，**没有**遍历 `upstream/DeepTutor-1.7.1/`。`agentic_labels.py` 不在运行 staging
  清单，但被 `response_recovery.py:25,32-35` 读取，是恢复适配器（测试/离线路径）与 SBOM 的必需项。
- **worker 读取**（均以 `Path(__file__).parent / "upstream"` + 固定名 + 固定字节 SHA 读取）：
  `grade_worker.py:19-25` → `answers.py`；`practice_import.py:33-36` → `importing.py`；
  `question_normalizer.py:24-27` → `question_pipeline.py`；`question_turn_worker.py:29-36` → 4 个文件；
  `teaching_feedback_worker.py:28-33` → `teaching.py` + `learning_models.py`；
  `response_recovery.py:25,32-35` → `agentic_labels.py`。
- **测试直接读取**：`tests/test_deeptutor_question_turn.py:99-101,377-384`、
  `tests/test_deeptutor_response_recovery.py:68`、`tests/test_deeptutor_teaching_feedback.py:392-398`、
  `tests/test_deeptutor_171_grade_worker.py:45-46`、`tests/test_deeptutor_practice_import.py:49` 等；
  `tests/test_deeptutor_runtime_staging.py:36-41,89-92` 直接把 `PRACTICE_FILES` 全部复制并校验。
- **Rust 侧**：`crates/archeaxis-application/src/executor/deeptutor_grade.rs:138` 检查
  `upstream/answers.py`；`:607-615` 的测试临时复制该文件。`crates/archeaxis-api/tests/real_core_journey_command.rs:217-226`
  会把整个 `services/learning-providers/deeptutor` 目录复制到临时 workers 目录，但测试真正执行/读取的仍是上面
  这些固定文件；整树复制不是保留整棵快照的理由（裁剪后复制更快）。
- **SBOM/许可**：`scripts/release_sbom.py:122-142` 列出 9 个 donor 文件 + `THIRD_PARTY_NOTICES.md` +
  `deeptutor/LICENSE`；`tests/test_release_sbom_coverage.py:105-125,167-179` 对每个条目的缺失/篡改做
  fail-closed 参数化测试；`:182-216` 检查 `THIRD_PARTY_NOTICES` 实际文本。缺任何一条都会让 SBOM 测试/门禁失败。
- **不是完整快照消费者**：`scripts/launch/deeptutor_web.py:24,42-46` 启动的是外部安装的 DeepTutor
  `1.5.17`（来自 `ARCHEAXIS_DEEPTUTOR_ROOT`），不是 `DeepTutor-1.7.1/` 目录；`scripts/release_sbom.py`
  只按手工清单核字节，不遍历快照树。

### 4.3 现有 OpenMAIC 运行时闭包与 upstream 无关

`scripts/release/openmaic_closure.py:22-52` 的 `WORKERS`（13 个 worker）和 `VENDORS`（11 个 vendor 目录，
`RUNTIME-CLOSURE.json` 共 702 文件）**不含 `upstream/`**；`:71-84` 的 `selected_files()` 只展开
`SOURCE / vendor/...` 与顶层 worker。`scripts/release/stage_backend_runtime.py:184-202,1591-1602` 只按
`OPENMAIC_FILES`（由 `openmaic_closure.load()` 生成） staging，不读 upstream。`tests/test_openmaic_runtime_closure.py:1-47`
只验证 worker/vendor 字节；**它完全不覆盖 upstream 保留集**，因此裁剪 upstream 后它仍会通过——不能把它当成本次
upstream 保留集的证明（这也是新增轻量检查的必要性）。

### 4.4 合同/来源/字节保持引用

- `docs/current/AAOS-LEARNING-ABSORPTION.json:5-22` 的 `retained_manifest` 指向两个 `SOURCE-MANIFEST.json`；
  `scripts/maintenance/audit_unified_coverage.py:139-141` 对它做 `is_file()` 检查。两个 manifest 必须留。
- `docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml:86`（DeepTutor）与 `:179`（OpenMAIC）引用各自
  `upstream/README.md`；两个 README 保留。
- `THIRD_PARTY_NOTICES.md:52-70` 的 DeepTutor 链接（`upstream/` 目录、`upstream/THIRD_PARTY_NOTICES.md`）与
  `:78-88` 的 OpenMAIC vendor 说明有效；`upstream/` 目录仍存在（根文件保留），`THIRD_PARTY_NOTICES.md` 保留。
- 字节保持：根 `.gitattributes:4-13` 对 DeepTutor 10 个保留数据/许可文件 `-text`；`:216-217` 对两个快照
  `linguist-vendored`；两个 `upstream/.gitattributes` 是 `** -text`。
  当前快照内 `OpenMAIC-1.3.0/.gitattributes` 仍覆盖其下游路径（`text=auto eol=lf`），裁剪它之后由
  `openmaic/upstream/.gitattributes` 的 `** -text` 接管，保留文件**按已提交字节原样落盘**（本轮 27 个文件
  当前均为 LF/可保持字节，逐字节 hash 已在提案 JSON 中）；不要让 root `* text=auto eol=lf` 在没有边界文件时
  直接改写 donor 片段。
- `scripts/check_repository_conventions.py:66-78,268-276` 对 upstream 快照前缀做 donor 格式豁免，并逐字节 pin
  `agentic_labels.py`；`scripts/audit/oss_disposition_evidence.py:55-61` 的 upstream 前缀豁免在只保留
  `upstream/` 片段后仍成立。
- `scripts/runtime/storage_report.py:42-63` 与 `scripts/runtime/dev.py:297-309` 的 `.env.example` 公开模板例外
  仅用于旧完整快照；归档 `.env.example` 后无消费者受影响。

## 5. 校验设计与命令

### 5.1 已执行的轻量校验（本轮）

```powershell
python -B -I -X utf8 "<AAOS_REPO_ROOT>\.project-local\governance-analysis\verify_upstream_closure.py"
```

**A. 基线采集时（裁剪前，tracked = 8,317）：**

```text
tracked upstream files: 8317 (198,113,021 bytes)
retained: 27 (1,600,210 bytes)  openmaic=14 deeptutor=13
pending archive (tracked minus retained): 8290 (196,512,811 bytes)
markdown upstream link targets: 2; openmaic_closure files: 702
PASS: retained closure, consumer references, provenance and Markdown links agree
```

**B. 裁剪后复核（当前工作树，另一 lane 已 staged 删除 8,290 个文件；`--expect-pruned`）：**

```powershell
python -B -I -X utf8 "<AAOS_REPO_ROOT>\.project-local\governance-analysis\verify_upstream_closure.py" --expect-pruned
```

已执行结果：

```text
tracked upstream files: 27 (1,600,210 bytes)
retained: 27 (1,600,210 bytes)  openmaic=14 deeptutor=13
pending archive (tracked minus retained): 0 (0 bytes)
markdown upstream link targets: 2; openmaic_closure files: 702
PASS: retained closure, consumer references, provenance and Markdown links agree
```

它检查：27 个文件的 bytes/SHA-256；保留文件相对基线未改动；全部 tracked upstream = 保留 ∪ 归档；
`importedCourse.ts`、`vite.config.ts`、Rust `include_str!`、两个前端 `?raw` import、slide-actions
`ORIGINALS` 7 项、DeepTutor worker/ staging / SBOM 的 hash 引用；manifest/README/registry/notice；
仓库所有 tracked Markdown 指向 upstream 的链接（当前 2 个文件目标）；以及现有
`openmaic_closure.load() == openmaic_closure.rows()`（702 文件）。

裁剪后继续验证时不要带 `--emit`（否则会把归档清单重写为当前 tracked 的差集 = 空）；默认校验只读，
`--expect-pruned` 断言 tracked = 保留集合。上述 B 已实际通过。

### 5.2 建议落地的轻量检查（新增，不改 `openmaic_closure.py` 的语义）

把 `RETAINED-UPSTREAM.proposal.json` 复制为受版本控制的
`services/learning-providers/UPSTREAM-CLOSURE.json`，新增 `tests/test_learning_provider_upstream_closure.py`：

1. `retained` 每项必须存在、非 symlink，bytes/SHA-256 完全匹配（先例：`tests/test_openmaic_runtime_closure.py`）。
2. 解析消费者并断言目标 ∈ retained：TS import（`importedCourse.ts:1`）、Vite license（`vite.config.ts:87`）、
   Rust `include_str!`（`openmaic_html_preview.rs:295`）、前端两个 `?raw`、slide-actions
   `ORIGINALS.json` 7 项、DeepTutor 6 个 worker pin 字典、`stage_backend_runtime.PRACTICE_FILES`、
   `release_sbom.SOURCE_ONLY_COMPONENTS`。
3. 断言 `git ls-files -- <两个 upstream 目录>` 精确等于 retained 集合（防漏删/误加）；裁剪前可用
   “tracked ⊆ retained ∪ 本报告归档清单”的过渡断言。
4. 扫描 tracked `.md` 指向 upstream 的相对链接必须能解析（当前仅 2 个目标；保留
   `THIRD_PARTY_NOTICES.md` 的 notice 与 `import-pptx-worker.mjs` 后可保持 0 断链）。
5. 继续保留现有检查：`tests/test_openmaic_runtime_closure.py`（worker+vendor 702 文件）与
   `tests/test_release_sbom_coverage.py`（SBOM pin）。

不推荐把 upstream 保留项塞进 `openmaic_closure.py` 的 `VENDORS`：它决定的是**被 staging 到
`workers/openmaic`** 的闭包，upstream 片段不进入该 staging；混在一起会改变运行时打包语义。
另外**不要**直接运行 `python scripts/release/openmaic_closure.py`：它的 `__main__` 会调用 `write()`
重写受版本控制的 `RUNTIME-CLOSURE.json`（本轮未运行；只通过 import 做 `load()==rows()` 读校验）。

### 5.3 现有测试/构建命令（供裁剪后执行，预期全部通过）

```powershell
$wt = '<AAOS_REPO_ROOT>\.project-local\worktrees\aaos-governance-20261226'
$py = "$wt\.venv\Scripts\python.exe"

# 1) OpenMAIC worker/vendor 闭包与 slide-actions 原件（后者仅 byte-identical 无需 Node）
& $py -B -m pytest -p no:cacheprovider "$wt\tests\test_openmaic_runtime_closure.py" -q
& $py -B -m pytest -p no:cacheprovider "$wt\tests\integrations\test_openmaic_slide_actions_replay.py" -k byte_identical -q

# 2) DeepTutor 固定源消费与 staging/SBOM
& $py -B -m pytest -p no:cacheprovider `
  "$wt\tests\test_deeptutor_171_grade_worker.py" `
  "$wt\tests\test_deeptutor_practice_import.py" `
  "$wt\tests\test_deeptutor_question_normalizer.py" `
  "$wt\tests\test_deeptutor_question_turn.py" `
  "$wt\tests\test_deeptutor_teaching_feedback.py" `
  "$wt\tests\test_deeptutor_response_recovery.py" `
  "$wt\tests\test_deeptutor_runtime_staging.py" `
  "$wt\tests\test_release_sbom_coverage.py" -q

# 3) Rust include_str! 编译与 fixture 测试（Windows）
cargo test --manifest-path "$wt\src-tauri\Cargo.toml" openmaic_html_preview
# 4) Rust 读取 upstream/answers.py 的 grader 测试
cargo test -p archeaxis-application deeptutor_grade

# 5) 前端 grading.ts 与 fixture 的 Vitest（在 frontend 下）
Set-Location "$wt\frontend"
npm test -- src/__tests__/OpenMaicCourse.test.ts src/__tests__/OpenMaicSceneReader.test.tsx src/adapters/openMaicCourseArchive.test.ts
```

预期：可离线运行的测试全部通过；`test_openmaic_slide_actions_replay` 的 7 个 Node 用例在
`ARCHEAXIS_TEST_NODE` 为绝对路径时也应通过；`test_deeptutor_*` 中依赖本地 Owner ZIP 的少数测试在无 ZIP 的
CI 克隆中按既有设计 skip（skip 不是字节同一性证据，但保留文件的确定性测试不依赖 ZIP）。
本轮未运行这些完整测试（只读分析；默认 `python` 无 pytest，项目 `.venv` 存在于工作树）；上面的静态
校验器已实际执行通过。若需要端到端确认，建议裁剪后用项目 `.venv` 与项目的 `scripts/runtime/dev.py`
/ 运行路由执行，避免在分析目录或 C 盘产生测试临时文件。

## 6. 许可证与来源注意

- **DeepTutor 1.7.1（Apache-2.0）**：保留的 9 个 donor 根文件均为原字节提取；`deeptutor/LICENSE`
  （`cd2f54e1…`）与 `upstream/THIRD_PARTY_NOTICES.md`（`d59dc01b…`）保留，`THIRD_PARTY_NOTICES.md:52-70`
  继续有效。不要改写这些 donor 字节（根 `.gitattributes:4-13`、`check_repository_conventions.py:268-276`、
  worker pins、SBOM 均绑定 SHA）；归档完整快照时连同 `DeepTutor-1.7.1/` 与两份 manifest 一起保全。
- **OpenMAIC 1.3.0（MIT）**：保留 `OpenMAIC-1.3.0/LICENSE`（`ba252563…`）供 Vite 构建产出 license asset；
  保留 7 个 generation 原件与 `packages/@openmaic/generation/LICENSE`，使 `ORIGINALS.json` 仍可复核。
  `THIRD_PARTY_NOTICES.md:78-88` 对 `interactive-post-processor.ts` 的第三方来源保留意见属于 vendor
  的 `scene-content-0.3.28-original/REUSE.md`，本次归档 upstream 快照不改变该结论；不要借裁剪删除 vendor
  的 LICENSE/ORIGINALS/REUSE 或改变“MIT”声明范围。
- **来源清单不是当前树完整性声明**：两个 `SOURCE-MANIFEST.json` 记录的是**完整**上游快照；裁剪后保留
  它们作为归档溯源/合同锚点，但不能再用它们证明“当前树文件齐全”。`OpenMAIC` 的 manifest 记录仓库快照
  （3 个 importer Markdown 已是 LF），与 Owner ZIP 的 CRLF 原件差异见 `openmaic/upstream/README.md`；
  本轮保留的 27 个文件不涉及那 3 个 CRLF 文件。若归档从当前树复制，manifest 与其一致；若归档从 Owner ZIP
  复制，应记录 `line_ending_normalization`，不要用归一化后 hash 误判原件损坏。
- **`.env.example` / ORIGINALS**：两个 `.env.example` 无消费者，可归档（不是凭据；仅在旧 `storage_report.py`
  中作为公开模板例外）。`ORIGINALS.json` 在 `vendor/` 中，保持不动；upstream 里没有本次需要保留的
  `ORIGINALS.json`（slide-actions 的 ORIGINALS 在 vendor，且其 7 个原件已列入保留集）。

## 7. 未决风险与必须/建议同步的修改

1. **合同/状态说明会失真（必须同步，不是运行时测试失败）**：
   - `docs/current/AAOS-ACTIVE-EXECUTION.json:847-878` 的 `full_donor_absorption_20261105.snapshots` 仍写
     `path=.../DeepTutor-1.7.1`、OpenMAIC 完整快照的 files/bytes，以及 `:878` 的 “Complete upstream
     source in the repository …” 边界。裁剪后应改为“完整快照已归档，当前树仅保留 runtime closure，
     manifest 保留为归档溯源”，否则当前状态记录与树不一致。
   - 两个 `upstream/README.md` 的“完整上游源码快照/文件数/字节数”描述需加“已归档；当前树仅保留
     闭包”的说明；manifest 本身保持原字节以便归档校验。
   - `docs/current/AAOS-LEARNING-ABSORPTION.json` 的 `retained_manifest` 仍存在（保留），但
     `upstream_files`（4712/6068）是归档口径，建议标注“归档完整快照文件数”而非当前树计数。
   - `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md:8393` 的 `import-pptx-worker.mjs` 链接：本轮
     建议保留该文件以不改动历史执行记录；若选择严格 26 文件，则必须更新该链接（或改为归档地址/去链接）。
   - `reports/`、`workspace/intake/`、`docs/history/` 中的旧完整快照叙述是历史记录，可保持原样，不要用
     它们反推当前树仍有全文。
2. **`git rm --cached` 不是自动移动归档**：它保留工作区文件且 `.ignore`（ripgrep 忽略文件）**不会**
   让 Git 忽略这些 untracked 文件；必须先把 8,290 个文件复制进正式归档并校验，再移动/删除工作区副本，
   否则 `git status` 会冒出大量 untracked，且可能被误 `git add` 回来。不要用 `git clean` 代替归档。
   同时保留 `upstream/.gitattributes` 两个边界文件（已列保留），避免 root `* text=auto eol=lf` 改写未来
   保留/新增的 donor 文件字节。
3. **现有检查覆盖缺口**：`openmaic_closure.py` 只覆盖 worker/vendor；若未来有人误删 `grading.ts` 或
   fixture，`test_openmaic_runtime_closure.py` 仍通过，只有 Vite 构建/Rust 编译/前端测试或新校验会失败；
   DeepTutor 的 SBOM 测试能兜住 9 个文件和 notice，但 README/manifest/`.gitattributes` 没有自动
   consumer。建议按 5.2 落地新 test；否则至少把本报告同目录的 `verify_upstream_closure.py` 纳入治理验收证据。
4. **文档链接扫描**：`scripts/workflow/execution_preflight.py` 会扫描所有 tracked `.md` 的相对链接；
   当前指向 upstream 的 2 个目标文件（`THIRD_PARTY_NOTICES.md` 的 notice 与
   `AAOS-UI-FIRST-EXECUTION-20261009.md:8393` 的 importer）若漏留会新增断链。本报告保留清单已覆盖。
5. **其他 OpenMAIC 测试的 ZIP 依赖仍在**：`test_openmaic_outline_replay.py` 等依赖
   `.project-local/archives/owner-inputs/.../OpenMAIC-1.3.0.zip`；这与 upstream 快照归档是两回事，
   不要误删 ZIP 或把其 skip 当作 upstream 字节校验通过。
6. **并发与提交前复核**：本轮基线采集时工作树有其他 lane 对 `assets/astryn-full`、`.gitattributes` 等的
   并发改动；本报告只对 upstream 路径负责，未触碰它们。复核时另一 lane 已完成 8,290 个文件的 staged
   删除（与本清单一致，保留 27 个未动）。提交前请确认：完整归档副本已落盘并校验、staged 删除集合与
   `archive-upstream-paths.txt` 一致、5.1 B 的 `--expect-pruned` 仍 PASS，并重跑 5.3 的定向测试。
