# AAOS 历史目录归档：当前树引用影响与门禁/测试更新分析

- 治理工作树：`<AAOS_REPO_ROOT>\.project-local\worktrees\aaos-governance-20261226`
- 分析基线：`53429a6ae0818bb12b5a04969c1a01bb7324c4b2`（`git rev-parse HEAD`）；本文所有数字、行号均指该提交的树。
- 生成时间：2026-12-26 22:12–22:22（Asia/Shanghai）。
- 范围：排除以下将归档路径后的当前树：`docs/history/`、`docs/authority/`、`docs/handoff/`、`docs/design/`、`docs/taskpacks/`、`workspace/intake/`、`reports/history/`、`assets/astryn-full/`、`services/learning-providers/openmaic/upstream/`、`services/learning-providers/deeptutor/upstream/`、`LEGACY_MANIFEST.yaml`。
- 只读声明：未修改任何 tracked 文件，未执行 `git add/rm/commit/push`，未删除文件；所有写入都在 `.project-local/governance-analysis/`。只读扫描见 `tools/scan_links.py`；统计与 CSV 由 `tools/final_summary.py` 生成。
- **重要时序说明**：分析期间其他 lane 已在同一工作树暂存删除 `assets/astryn-full`（217）与 `openmaic/upstream`、`deeptutor/upstream` 的快照（8,507 个 tracked 文件），并改了 `DIRECTORY_AUTHORITY.yaml`、`config/governance/path-disposition.json` 等；upstream 保留集已有独立报告 `closure.md`（保留 27 个文件，归档 8,290 个）。本文统计来自**基线 53429a6a 的扫描**，因此包含这些路径在归档前的引用；当前工作树已不等于基线。写报告时工作树约 7,180 个 tracked 路径。
- 未实际运行门禁：本机默认 Python 无 PyYAML（`import yaml` 失败），且按要求只读。第 4 节为基于源码的静态判定；标注了可直接复核的文件:行。

## 0. 结论摘要

1. **基线当前树共 3,793 处对归档目标的引用，分布在 242 个文件**；其中只有 **443 处是 Markdown 链接**（65 个文件，全部当前可解析），**0 处 HTML href**；其余 3,350 处是路径字面量（配置/证据数据/代码/测试/文本）。
2. **不能全量正则替换。** 2,054 处（54%）集中在 4 个证据/生成数据文件：`frontend/src/api/generated/resource-catalog.ts`（729）、`docs/current/AAOS-RESOURCE-QUALIFICATION-20261010.json`（682）、`docs/current/AAOS-H01-SOURCE-TRACE-20261009.json`（435）、`reports/AAOS-AUDIT-20261112-COVERAGE.csv`（208）。这些是字节/哈希绑定的审计数据，重写会改变身份；应保留原字面量或经所属生成器重新生成，不能自动改成 URL。
3. **真正必须改的是“活入口/导航 + 门禁/测试输入”**：443 条 Markdown 链接、`AAOS-AUTHORITY-ROUTES.json`（95 处）、`AAOS-ACTIVE-EXECUTION.json`（138 处，其中约 15 个字段是存在性/哈希硬约束）、`DIRECTORY_AUTHORITY.yaml`（48 条规则命中目标根）、`config/governance/path-disposition.json`（13 处，其中 `assets` 的 `owner_doc` 会直接致门禁失败）、以及约 30 个脚本和 30 多个测试文件。
4. **整目录归档与现行门禁存在硬冲突，必须先决定“保留岛 or 改门禁”**：
   - `docs/taskpacks/` 当前只有 **当前活动 UI 任务包** `aaos-ui-first-20261009/` + `README.md`；它正是 `active_taskpack`、`freeze_register`、H01 gate、`generate_resource_catalog.py`、`check_document_authority.py` 的直接输入。**建议不归档 docs/taskpacks**（或整体迁移并重写上述门禁，成本很高）。
   - `docs/handoff/` 中 `20261226-unified/` 是今天最新的统一交接（明确“优先于 12 月 21 日及更早”），当前树 **没有任何引用指向它**；旧部分 `20261221-dot/` 有 8 条 md 链接+1 个 pointer 字段。**建议只归档 20261221-dot，保留 20261226-unified**。
   - `docs/history/`、`docs/authority/`、`workspace/intake/` 内含大量**当前门禁的字节/哈希输入**（见 §4、§7），不是纯历史；整目录归档会让文档门禁、H01、resource-catalog 漂移检查、UI authority 校验、格式矩阵和大量测试同时失败。
   - upstream 与 astryn-full 的保留/归档已有结论且已在工作树执行：**保留 closure.md 的 27 个文件，只归档两个完整快照树**；这与本报告基线统计一致。
5. **LEGACY_MANIFEST 建议**：用 **410 条六根精简清单留在原路径 `LEGACY_MANIFEST.yaml`**，完整 1246 条随归档提交保存；`check_path_conventions.py` 可**零改动**继续工作。只需更新 `config/governance/path-disposition.json` 的 `legacy_manifest_total_entries`（1246→410）与 `legacy_manifest_note`。详见 §5。

## 1. 统计总表

### 1.1 归档目标体量（基线 53429a6a）

| 目标 | tracked 文件 | 字节 |
|---|---:|---:|
| `docs/history/` | 1,942 | 49,324,731 |
| `docs/authority/` | 496 | 38,882,207 |
| `docs/handoff/` | 67 | 4,025,301 |
| `docs/design/` | 11 | 5,323,028 |
| `docs/taskpacks/` | 23 | 709,718 |
| `workspace/intake/` | 178 | 5,055,711 |
| `reports/history/` | 55 | 3,503,329 |
| `assets/astryn-full/` | 217 | 571,432,452 |
| `services/learning-providers/openmaic/upstream/` | 3,833 | 127,605,681 |
| `services/learning-providers/deeptutor/upstream/` | 4,484 | 70,507,340 |
| `LEGACY_MANIFEST.yaml` | 1 | 473,533 |
| **合计** | **11,307** | 约 1.16 GB |
| 基线 tracked 总数 / 排除后扫描文件 | 15,687 / 4,217 文本文件 | 另有 163 个二进制/映射文件未扫 |

### 1.2 按引用形式 / 文件域分类（去重后共 3,793 处）

| 主类别 | 定义 | 处数 | 涉及文件 |
|---|---|---:|---:|
| `markdown_link` | Markdown 内联/图片/引用式链接，解析后落入归档根；`[](...)` | **443** | 65 |
| `html_href` | HTML `href`/`src` 指向归档根 | **0** | 0 |
| `plain_text` | 文档正文/反引号中的路径字面量（非链接） | 112 | 32 |
| `yaml_json` | YAML/JSON/JSONL/CSV/TOML/XML 等配置与数据 | 1,977 | 51 |
| `code` | Python/JS/TS/Rust/脚本源码（不含 tests） | 926 | 37 |
| `tests` | tests/、`*.test.*`、前端测试、Rust tests/ 中的引用 | 244 | 68 |
| `other` | `.gitattributes`(76) 与 `.ignore`(15) 的路径规则 | 91 | 2 |
| **合计** | | **3,793** | **242** |

补充的“链接类”口径：443 条 md 链接 + `.ignore` 根相对规则 15 + 代码/测试中的 `../` 相对路径 5 = **463 条 link-like**；当前全部目标都存在（0 条原本就断）。443 条 md 链接中：318 条以 `../` 开头（相对路径解析），125 条为裸仓库相对路径，0 条以 `/` 开头，7 条带锚点。

### 1.3 目标根 × 主类别（处数）

| 目标根 | 合计 | md 链接 | plain | yaml/json | code | tests | other |
|---|---:|---:|---:|---:|---:|---:|---:|
| `docs/history` | 2,515 | 278 | 44 | 1,131 | 842 | 173 | 47 |
| `docs/authority` | 107 | 8 | 10 | 23 | 25 | 25 | 16 |
| `docs/handoff` | 9 | 8 | 0 | 1 | 0 | 0 | 0 |
| `docs/design` | 15 | 9 | 2 | 2 | 1 | 1 | 0 |
| `docs/taskpacks` | 495 | 16 | 6 | 444 | 14 | 10 | 5 |
| `workspace/intake` | 477 | 112 | 31 | 283 | 29 | 11 | 11 |
| `reports/history` | 71 | 8 | 5 | 55 | 3 | 0 | 0 |
| `assets/astryn-full` | 16 | 0 | 5 | 4 | 1 | 6 | 0 |
| `openmaic/upstream` | 16 | 1 | 3 | 5 | 4 | 2 | 1 |
| `deeptutor/upstream` | 37 | 3 | 3 | 5 | 3 | 12 | 11 |
| `LEGACY_MANIFEST.yaml` | 35 | 0 | 3 | 24 | 4 | 4 | 0 |
| **合计** | **3,793** | **443** | **112** | **1,977** | **926** | **244** | **91** |

### 1.4 引用最多的文件（基线）

| 处数 | 文件 | 主要类别 |
|---:|---|---|
| 729 | `frontend/src/api/generated/resource-catalog.ts` | code（生成数据） |
| 682 | `docs/current/AAOS-RESOURCE-QUALIFICATION-20261010.json` | yaml/json（证据数据） |
| 435 | `docs/current/AAOS-H01-SOURCE-TRACE-20261009.json` | yaml/json（证据数据） |
| 208 | `reports/AAOS-AUDIT-20261112-COVERAGE.csv` | yaml/json（盘点数据） |
| 182 | `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md` | md 链接 150 + plain 32 |
| 138 | `docs/current/AAOS-ACTIVE-EXECUTION.json` | yaml/json（路由/证据指针） |
| 138 | `docs/current/AAOS-EXECUTION-BACKLOG-20261018.json` | yaml/json（历史台账） |
| 114 | `scripts/check_repository_conventions.py` | code（保留字节哈希登记） |
| 95 | `docs/current/AAOS-AUTHORITY-ROUTES.json` | yaml/json（路由注册） |
| 76 | `.gitattributes` | other |
| 51 | `DIRECTORY_AUTHORITY.yaml` | yaml/json（目录规则/注释） |
| 43 | `docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md` | md 链接 41 + plain 2 |
| 41 | `docs/current/OSS-ABSORPTION-SURFACE-CROSSWALK-20261008.json` | yaml/json（吸收数据） |
| 29 | `docs/current/AAOS-AGENT-HANDOFF-CURRENT.md` | md 链接 |
| 27 | `.gitleaks.toml` / `AAOS-资料索引.md` | yaml/json / md 链接 |
| 25 | `DECISION_SUPERSESSION_LEDGER.yaml` / `docs/DOCUMENTATION_AUTHORITY_INDEX.md` | yaml/json / md 链接 |
| 22 | `tests/workflow/test_gitleaks_receipt_digest_allowlist.py` | tests |
| 21 | `AUTHORITY.md` | md 链接 14 + plain 7 |
| 19 | `tests/test_path_conventions.py` | tests |
| 15 | `.ignore` | other |

### 1.5 Markdown 链接（必须优先处理的 443 条）

按源文件 Top（65 个文件；完整逐条见 `data/markdown-link-rewrite-map.csv`）：

| 链接数 | 源文件 |
|---:|---|
| 150 | `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md` |
| 41 | `docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md` |
| 29 | `docs/current/AAOS-AGENT-HANDOFF-CURRENT.md` |
| 27 | `AAOS-资料索引.md` |
| 25 | `docs/DOCUMENTATION_AUTHORITY_INDEX.md` |
| 18 | `docs/DIRECTORY_AUTHORITY_INDEX.md` |
| 14 | `AUTHORITY.md` |
| 9 | `docs/SHARED_RESOURCE_PATH_INDEX.md` |
| 7 | `README.md` |
| 6 | `docs/RUNTIME_DELIVERY_AUTHORITY_INDEX.md`、`docs/current/AAOS-PROJECT-CLOSURE-20261018.md`、`docs/current/UI_V3_PRODUCT_ROADMAP.md`、`docs/truth/README.md` |
| 5 | `AGENTS.md`、`docs/CONFIGURATION_AUTHORITY_INDEX.md`、`docs/LANGUAGE_BOUNDARY_AUTHORITY_INDEX.md`、`docs/README.md`、`docs/architecture/CURRENT_ARCHITECTURE.md`、`docs/truth/CLOSED_LOOP_DEFINITION.md` |

按目标根：`docs/history` 278、`workspace/intake` 112、`docs/taskpacks` 16、`docs/design` 9、`docs/authority` 8、`docs/handoff` 8、`reports/history` 8、`deeptutor/upstream` 3、`openmaic/upstream` 1。

典型行（基线）：
- `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md:39` → `docs/handoff/20261221-dot/README.md`；`:3673` → `../design/20261102-ui-research/界面调研与重设计方案.md`；`:8393` → openmaic upstream 的 `import-pptx-worker.mjs`。
- `AUTHORITY.md` 14 条链接（如指向 `docs/history/...`、`docs/taskpacks/...`）会被 `check_document_authority.check_authority_references()` 逐条验证存在。
- `PROJECT_CURRENT.md:11` → `reports/history/aaos-research-20261225/README.md`（`check_current_entry_navigation` 要求该导航存在）。
- `docs/handoff` 8 条链接**全部**指向 `20261221-dot/`，没有一条指向 `20261226-unified/`。

## 2. 分类明细与典型文件/行

### 2.1 Markdown 相对链接（443）
见 §1.5。特别注意：
- 318 条是 `../` 相对链接（例如 `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md:3673` 的 `../design/...`，解析为 `docs/design/...`；从 `docs/truth/*.md` 的 `../taskpacks/...` 等）。
- 链接里有中文文件名、空格与 7 个 `#锚点`，必须用“解析 → 归一化 → URL 编码 → 拼 fragment”的方式改写，不能纯字符串替换。
- 443 条当前全部有目标；其中 `docs/taskpacks/...` 16 条若保留任务包则**无需改**；openmaic/deeptutor 保留文件对应的 4 条也无需改。
- 另有 **代码/测试里的相对路径不是 Markdown 链接**（5 条）：`frontend/src/__tests__/DailyNavigation.test.tsx:3`（导入 `docs/history/.../PAGE-ENTRY-MAPPING.csv?raw`）、`frontend/src/presentation/importedCourse.ts:1`（导入 openmaic upstream 的 `lib/quiz/grading`）、`frontend/src/__tests__/OpenMaicSceneReader.test.tsx:16`、`frontend/src/adapters/openMaicCourseArchive.test.ts:5`、`src-tauri/src/openmaic_html_preview.rs:295`（`include_str!`，位于 `#[cfg(test)]`）。这些是模块/编译依赖，**不能改成 URL**。

### 2.2 HTML href（0）
基线当前树没有指向归档根的 `href`/`src`；`.html` 文件里的引用不是本批目标。无需批量处理。历史 HTML 文件若在归档根内，随目录整体移出即可。

### 2.3 纯文本路径（112 处 / 32 文件）
典型文件：
- `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md` — 32 处正文/反引号路径（例如叙述里的 `docs/history/...`、`docs/authority/...`）。
- `AGENTS.md` — 8 处（如 `docs/taskpacks/aaos-ui-first-20261009/`、`workspace/intake/...`、`docs/history/...`；同时含 5 条链接）。
- `AUTHORITY.md` — 7 处（反引号代码路径会被 `CODE_PATH` 正则抓取并验证存在，是**门禁硬约束**）。
- `docs/DIRECTORY_AUTHORITY_INDEX.md` — 9 处；`docs/architecture/CURRENT_ARCHITECTURE.md`、`docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md` 等。
- 代码注释里的路径（`app/workspace/migrate.py:8` 的 `docs/design/AXW-DATA-403-migration.md`、`src-tauri` 测试注释等）只是注释，可保留或改 URL，非门禁。

**策略**：纯文本路径不做正则批量替换；只对“活入口文档中会误导读者的路径”做人工改写为 archive URL 或现行规范路径。`AUTHORITY.md` 的反引号路径必须改（否则门禁失败）。

### 2.4 YAML/JSON 配置与证据数据（1,977 处 / 51 文件）

**（A）治理/路由/合同配置 —— 必须人工处理或保留岛：**

| 文件 | 处数 | 说明 |
|---|---:|---|
| `docs/current/AAOS-ACTIVE-EXECUTION.json` | 138 | 指针；约 15 个字段是存在性/哈希硬约束（见 §4） |
| `docs/current/AAOS-AUTHORITY-ROUTES.json` | 95 | entries 62 条命中（reports/history 33、docs/history 27、docs/taskpacks 1、workspace/intake 1）、aliases 27 条、rules 5 条、`migration_manifest` 1 条；`check_routes` 强校验 entries/aliases 目标存在 |
| `DIRECTORY_AUTHORITY.yaml` | 51 | 48 条 `path` 规则命中：docs/history 45、assets/astryn-full 1、docs/authority/** 1、LEGACY_MANIFEST 1；另 protected_files/注释/legacy_roots |
| `.gitleaks.toml` | 27 | 针对 docs/history 回执的 allowlist 正则；仅当对应文件被删后成为死规则（不单独致门禁失败，但测试依赖） |
| `DECISION_SUPERSESSION_LEDGER.yaml` | 25 | 文本提及 docs/authority/docs/history/LEGACY_MANIFEST；不是文件读取 |
| `config/governance/path-disposition.json` | 13 | 见 §3/§5；`assets` 的 owner_doc 是硬约束 |
| `.worklab/project-validation.v1.yaml` | 11 | 风险分类路径；移除后分类规则变空，对应 `tests/test_ci_classifier.py` 需同步 |
| `docs/current/AAOS-INPUT-SOURCES-20261006.json` | 10 | 8 个 docs/history 附录源参与 `check_input_hashes`（字节哈希校验） |
| `docs/current/AAOS-UI-DESIGN-INCREMENT-20261010.json` | 7 | `sources[].archive_path` 3 个 + 其它 docs/history、taskpacks；`load_active_execution` 对 sources 做哈希校验 |
| `config/provenance/oss-reuse-crosswalk.json` | 9 | 证据路径字面量，非门禁读取 |
| `.project/TASK-GRAPH.yaml`、`.project/schemas/*`、模板 | 6+ | `manifest_path: LEGACY_MANIFEST.yaml` 常量；门禁不读，但任务签发材料结构要求 |
| `docs/current/AAOS-UI-REFERENCE-DIRECTION-20261015.json` | 6 | 引 authority/taskpacks/history；`active_taskpack` 等 |
| `docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json` | 4 | `source_seed.path`(docs/history) 与 `source_scope.path`(workspace/intake) 被哈希强校验，且 source_scope 的 sha 被写死 |
| `docs/current/AAOS-UI-AUTHORITY.json` | 3 | `archive`、`previous_authority.path`(docs/history) 被 `verify_ui_authority` 校验；`intake`(workspace/intake) 需存在 |
| `config/model-providers/registry.json` 等 | 5+ | 历史/来源说明字面量；非文件读取 |
| `config/environment/capability-requirements.yaml`、`external-resources-index.json` | 2+1 | 证据字面量；非门禁读取 |

**（B）证据/生成数据 —— 应保留原字面量（或由生成器重生成），不要手改：**

| 文件 | 处数 | 说明 |
|---|---:|---|
| `docs/current/AAOS-RESOURCE-QUALIFICATION-20261010.json` | 682 | `generate_resource_catalog.py` 会逐条校验 `path`+`sha256` 存在且一致（`validate_qualification_sources`）；改 URL 会让生成器失败 |
| `docs/current/AAOS-H01-SOURCE-TRACE-20261009.json` | 435 | H01 源追踪投影（taskpacks 432 等）；由 `check_h01_source_trace.py` 对照真实源文件校验 |
| `reports/AAOS-AUDIT-20261112-COVERAGE.csv` | 208 | 覆盖盘点 CSV；纯证据 |
| `docs/current/AAOS-EXECUTION-BACKLOG-20261018.json` | 138 | 历史 backlog；证据 |
| `docs/current/OSS-ABSORPTION-SURFACE-CROSSWALK-20261008.json` | 41 | 与 resource catalog 输入字节绑定；勿改 |
| `docs/truth/SUPPLY_CHAIN_LEDGER.json`、`docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml`、`inspiration_research/resources/*.json`、`frontend/src/companion/PROVENANCE.json` | 5+4+5+3 | 来源/吸收台账；字面量证据 |
| `docs/current/AAOS-MOBILE-ASSET-CONTRACT.md` 等 docs/current 数据 | — | 同上 |

### 2.5 Python/JS/Rust/脚本代码（926 处 / 37 文件）

- **729** 处是生成数据 `frontend/src/api/generated/resource-catalog.ts` 的 `source_refs[].path`（字符串数据，不是文件读取；但它由 `generate_resource_catalog.py --check` 重新生成，当前会因 682 条 qualification 校验失败而**无法再生成**）。
- **114** 处是 `scripts/check_repository_conventions.py` 的保留字节哈希登记/豁免清单（见 §3）。
- 其余 83 处为真实脚本/运行代码，重点如下（完整见 §3）：
  - **运行时/生成脚本真实读取**：`scripts/maintenance/authority_routes.py`（docs/history 清单/ZIP）；`scripts/maintenance/verify_owner_dialogue.py`；`scripts/ci/check_document_authority.py`；`scripts/check_path_conventions.py`（LEGACY_MANIFEST）；`scripts/check_format_matrix.py`；`scripts/ci/check_h01_source_trace.py`；`scripts/contracts/generate_resource_catalog.py`；`scripts/audit/build_oss_absorption_crosswalk.py`、`build_oss_reuse_inventory.py`、`oss_disposition_evidence.py`、`build_completion_audit.py`；`scripts/check_evidence_index.py`/`check_evidence_commands.py`；`scripts/check_taskpack_integrity.py`/`check_worker_reachability.py`；`scripts/generate_hl01_source_registry.py`；`scripts/maintenance/verify_ui_authority.py`；`scripts/maintenance/audit_unified_coverage.py` 等。
  - **前端/原生构建期依赖**（upstream，已在 closure.md 处理）：`frontend/src/presentation/importedCourse.ts:1`（`import ... from .../upstream/OpenMAIC-1.3.0/lib/quiz/grading`）与 `src-tauri/src/openmaic_html_preview.rs:295`（`include_str!`，仅 test）等。
  - **仅文本/注释**：`app/workspace/migrate.py:8`、`scripts/maintenance/minimax_flash/audit_entries.py`、`scripts/maintenance/restore_dot_ui.py:104`、`scripts/generate_phase0_baseline.py:4` 等，可保留或顺手改 URL。
  - `frontend/src/api/generated/resource-catalog.ts` 的消费方是 UI 只读投影（`CanonicalResourcesSpace`、测试等）；删除历史源文件不会导致 TS 编译失败，但源引用会成为悬空路径。

### 2.6 tests 断言（244 处 / 68 文件，含前端 JS/TS 与 Rust tests/）

**会真实读取归档文件/字节、从而在归档后直接失败（高优先级）**：
- `tests/workflow/test_gitleaks_receipt_digest_allowlist.py`（22；`:17` 读 docs/history 回执、`:69/73` 经 `authority_routes.resolve` 要求 canonical 路径真实存在）
- `tests/test_path_conventions.py`（19；`:47-48/`:102-105`/`:145`/`:160-161`/`:194-195`/`:237-249`/`:293-296`/`:460`）
- `tests/test_naming_conventions.py`（14；`:33-44`、`:81-88`、`:91-107`、`:122-130` 读取真实 docs/history/docs/authority 字节并断言哈希）
- `tests/test_documentation_authority_index.py`（13；大量真实 docs/history 读取 + 导航链接本地解析断言）
- `tests/test_axr060_completion_audit.py`（10；`:14/356/365/372/428/435/441/463/580/738`）
- `tests/workflow/test_document_authority_gate.py`（11；`:31-32/54/119-120/221/305/311/511/571/584`）
- `tests/workflow/test_oss_reuse_artifact_manifest.py`（7；`:32-35/343` 真实读取 docs/history 数据）
- `tests/test_hl01_import.py`（6；`:21/58/73/98/121/145`）
- `tests/maintenance/test_r7_deliverables.py`（6；`:17/208/221/233/247/294`）
- `tests/maintenance/test_contract_number_consistency.py`（4；`:26-29`）
- `tests/test_model_pool_v1.py`（3；`:16/25/36`）
- `tests/test_format_matrix.py`（2；`:19/81`）、`test_truth_authority_supersession.py`（2；`:10/24`）、`test_product_version_truth_contract.py`（2；`:24/60`）、`test_release_manifest.py`（2；`:382/645`）、`test_r6_version_release_freeze.py`（1；`:33`）、`test_hl01_source_registry.py`（1）、`test_live_chain_receipt_matches_a_real_commit.py`（1）、`test_local_runtime_policy.py`（1）、`test_evidence_index.py`（3）、`test_evidence_commands.py`（1）、`test_taskpack_integrity.py`（1）、`test_worker_reachability.py`（1）、`tests/workflow/test_oss_disposition_evidence.py`、`test_oss_reuse_crosswalk.py`、`test_pending_db_ownership_evidence.py`、`test_q00_scene_receipt.py`、`maintenance/test_contract_verification_map.py`、`test_m0_chain_claims.py`、`test_build_toolchain_routing.py`、`test_consumer_boundaries.py`、`test_request_body_fields.py`、`test_local_pinned_packaging.py`（`:137` 的 workspace 路径，若被归档）。
- `tests/legacy-differential/audit_legacy_inventory.py`、`semantic_sample_review.py`：写/读 `LEGACY_MANIFEST.yaml` 的工具脚本（非 pytest 收集）；若保留精简清单需同步其行为。
- 前端：`frontend/src/__tests__/DailyNavigation.test.tsx:3`（`import ... docs/history/.../PAGE-ENTRY-MAPPING.csv?raw`）— docs/history 归档后 Vite/Vitest **无法解析模块**；`OpenMaicSceneReader.test.tsx:16`、`openMaicCourseArchive.test.ts:5`（openmaic upstream，closure 已保留 fixture）；Rust `crates/archeaxis-api/tests/contract_*.rs` 仅注释路径。

**链接解析类测试（改写为 https 后也会失败，因为把 `https://...` 当本地路径 `(index.parent / link).resolve()`）**：
- `tests/test_documentation_authority_index.py:38-45`（`docs/DOCUMENTATION_AUTHORITY_INDEX.md`）、`:113-120`（LANGUAGE/DIRECTORY indexes）、`:224-231`（docs/README、DIRECTORY、LANGUAGE、RUNTIME index 的链接必须存在并指向 active/routes）。
- `tests/test_runtime_delivery_authority.py:37-42`（`docs/RUNTIME_DELIVERY_AUTHORITY_INDEX.md`）。
- 建议这些测试的解析器跳过 `http(s)://`（或新增 `is_archive_url` 断言），否则任何 `https` 改写都会让“本地链接全部存在”断言失败。

**仅路径字面量/合成 fixture（可保留，但若改分类规则需同步）**：`tests/journey/*.yaml`、`tests/test_ci_classifier.py`（`:56/118/135-143/329/490-491` 是路径分类测试；astryn 部分已在工作树更新）、`tests/workflow/test_authority_routes.py`、`test_repository_consolidation.py`、`test_h01_source_trace.py`（多为 tmp fixture）、`test_owner_dialogue_migration.py`、`tests/contract/test_capability_package_details_node.mjs`（`:93-95` 合成列表）、`test_sleep_loop_engine.py` 等。

## 3. 治理脚本/测试中的硬编码位置（基线行号）

### 3.1 `scripts/ci/check_document_authority.py`
| 行 | 内容 | 归档后后果 |
|---|---|---|
| 53 | `LIVE_ENTRY_DOCS` 含 `docs/taskpacks/README.md` | docs/taskpacks 归档 → “live entry document is missing” |
| 60 | `LIVE_LEDGER = "docs/history/.../AAOS01-Q00-Q15-LEDGER-FINAL-20261005.md"` | `inherited_progress` 缺省值；若 pointer 去掉 inherited_progress 仍回落到此 → 缺失 |
| 88 | `MUST_NOT_CLAIM = ("docs/taskpacks/README.md", ...)` | 定义值（当前未被引用；保留无妨） |
| 128 | `pack.startswith("docs/taskpacks/")` 且目录存在 | 活动包不在 docs/taskpacks 下 → `load_active_execution` 失败；`inherited_progress` 文件不存在也失败（L136-138）；L139-142 freeze_register 同；L156-166 design overlay sources 同；L244 read_order 文件不存在；L264 latest archive 文件不存在 |
| 289 | `re.findall(r"docs/taskpacks/[A-Za-z0-9._/-]+", clause)` | 当前队列声明检查 |
| 224-226 | `canonical = {AUTHORITY.md, PRODUCT_IDENTITY_V2.md, CLOSED_LOOP_DEFINITION.md}` + `required`/`read_order` | `read_order` 中 `docs/history/owner-dialogue-20261101-current-goals/README.md` 缺 → 失败；`latest_owner_discussion_archive` 必须存在 |
| 297-317 | `check_authority_references` 对 `AUTHORITY.md` 的 LINK/`CODE_PATH` 全部 `_project_path().exists()` | AUTHORITY.md 14 条 md 链接 + 7 处反引号路径指向归档 → 逐条失败（https 链接会跳过，反引号路径不会） |
| 320-361 | `check_input_hashes` 读 `docs/current/AAOS-INPUT-SOURCES-20261006.json`；8 个 docs/history 附录源按字节哈希；缺文件计入 `missing` 并失败 | 若归档这些文件且不改登记 → 失败；把 `path_or_locator` 改为绝对/GitHub URL 会走 `ValueError`→`skipped_outside`（UNVERIFIED 计数），可避免 missing（当前校验逻辑见 L333-346） |
| 381-430 | `check_ledger_citations` 读 active/inherited progress；missing 的 inherited 只打印 historical UNVERIFIED，但 `load_active_execution` 已先失败 | 同上 |
| 451-459 | `check_public_routing` → `authority_routes.check_routes` | 见 3.2 |
| 462-480 | `check_owner_dialogue_archive` → `verify_owner_dialogue.verify` | 需 docs/history/owner-dialogue-20261019/** + consolidation MANIFEST + 归档成员 |
| 524-618 | `check_knowledge_compatibility` 读 matrix：`source_seed.path`(docs/history) 哈希、`source_scope.path`(workspace/intake) 哈希（且 frozen sha 写死 `c33fa9...`） | 归档任一 → 失败；不能仅改 URL（`_project_path` 不支持 URL） |
| 621-676 | `check_rule_entries`：AGENTS/AUTHORITY/CLAUDE/GEMINI/docs index 需含 `AAOS-ACTIVE-EXECUTION.json`；CLAUDE/GEMINI `@import` 需存在 | 当前 `@` imports 仅 AGENTS/AUTHORITY/CLOSED_LOOP；若改 CLAUDE 导入 docs/history 则失败（目前未触及） |
| 690-698 | main 汇总 | 上述任一非空 → exit 1 |

### 3.2 `scripts/maintenance/authority_routes.py`（被上者调用）
| 行 | 内容 |
|---|---|
| 21 | `CONSOLIDATION = "docs/history/repository-consolidation-20261019/MANIFEST.json"`；`check_consolidation` L288 `read_text` 缺失 → 问题 |
| 22-27 | `PUBLIC_RECORDS = docs/history/2026-11-01-preoct-archive/MANIFEST.json` + batch2/3；`PreservedRecords` 缺 descriptor 直接 `return`（不报错），但 entries 会失去 payload 兜底 |
| 28-35 | `RECORD_CONTRACTS`（`docs/history/branch-donors/.../ARCHIVE.json`、`docs/history/DOCUMENT-CONSOLIDATION-20260927.json`）、`PLANNING_RECORD_CONTRACT`（`docs/history/planning-blueprint-absorption/2026-09-29/ARCHIVE_MANIFEST.json`） |
| 52-70 | `PLANNING_TRANSPORT` 3 个 `docs/history/planning...` 路径（字节/ Git blob 固定） |
| 137 | `name.startswith("docs/history/")`（ZIP 成员约束） |
| 406-414 | `check_routes`：每个 `entries[].path` 必须为本地 `is_file()` 或在 `records.payloads`；`aliases[].canonical_path` 同 → `AAOS-AUTHORITY-ROUTES.json` 62 条 entries + 27 条 aliases 中落入 docs/history/workspace/intake/reports/history 的将失败/需迁移 |
| 450-478 | LIVE_NAVIGATION 页面内相对链接必须存在；改为 https 会跳过（L462 已跳过 http/https）|
| 386-387 | live 链接指向 `originals` 退休路径 → “live link targets retired original” |

### 3.3 `scripts/maintenance/verify_owner_dialogue.py`
- L16 `ARCHIVE = "docs/history/owner-dialogue-20261019"`；L17 `CONSOLIDATION = "docs/history/repository-consolidation-20261019/MANIFEST.json"`。
- L65-75 读取 archive MANIFEST、逐成员校验；L75-82 读 consolidation；L82 导入 `archive/verify_archive.py`；L86 读 attachments；L59 迁移成员必须存在并哈希一致。**整目录归档 docs/history 必失败**。

### 3.4 `scripts/check_path_conventions.py`
| 行 | 内容 |
|---|---|
| 50 | `LEGACY_MANIFEST = ROOT / "LEGACY_MANIFEST.yaml"` |
| 200-217 | `legacy_manifest_counts()` 用 `- asset_id: ` 块 + `  path:` 顶层 + `  review_status:` 计数 |
| 202 | `.read_text()` **无 try/except** → manifest 缺失时直接抛 `FileNotFoundError`，checker 以 traceback 中止（不是普通失败行） |
| 469-496 | 对 `DIRECTORY_AUTHORITY.legacy_roots.enforced_authority_rules` 的 6 个根比对 `manifest_entries`/`not_semantically_reviewed`，并比对 `legacy_manifest_total_entries` |
| 462-464 | 每个 `top_level_disposition` 的 `owner_doc` 必须存在；当前 **`assets`** 的 owner_doc 是 `docs/history/repository-consolidation-20261019/current/AAOS-XIAOQI-MIGRATION-20261018.md` → 归档 docs/history 后 “assets: owner_doc ... does not exist” |
| 426-444 | `current_ownership.unowned_paths/count/by_root` 必须等于实时 `git ls-files` 计算值；删除归档路径（均非 unowned）后 unowned 集合不变（当前工作树为 mobile 30 条） |
| 446-466 | `top_level_disposition` 需覆盖每个顶层项（docs 仍在，无新增顶层；无需改） |

### 3.5 `scripts/check_repository_conventions.py`
- **`_PRESERVED_MANIFESTS`（L808-870）：21 条**（19 个 docs/history：18 个 `oss-absorption-evidence/*/MANIFEST.json` + `owner-dialogue-20261019/MANIFEST.json`；另 2 个 `docs/authority/taskpack-20261013-*/CHECKSUMS.json`）。`validate_preserved_manifests()`（L1113-1190）对每条注册要求 manifest 在所选 source 中真实存在且字节/SHA 匹配；**归档后产生 21 条 `preserved-manifest-mismatch`**（“registered manifest absent from selected source”）。
- `_PRESERVED_HASH_ONLY_MEMBER_SIZES`（L872-1101）：上述 hash-only manifest 的成员尺寸表；与上表联动，剪掉注册后成为死数据。
- `_FROZEN_ORIGINALS`（L96-127）：15 条（docs/authority 10 + docs/history 5）。缺失不报错（仅按路径匹配）；是 `frozen-original-mismatch` / `missing-final-newline` 豁免来源；剪掉或迁移后相应测试需更新。
- `_PRESERVED_PACKAGE_MEMBER_HASHES`（L149-232、L739-749、L266 update）：大量 docs/history/workspace/intake/docs/taskpacks/assets 路径；缺失路径不主动报错（仅匹配时生效）。
- `_PRESERVED_HISTORICAL_REPORT_HASHES`（L754-758）：2 条 docs/history/dsh-review；缺失不报错。
- `_DONOR_BYTE_PRESERVED`（L273-734）：含 `deeptutor/upstream/agentic_labels.py`、`openmaic/vendor/*` 等；**不要随 upstream 快照一起删掉 top-level deeptutor 文件**（closure.md 已保留）。
- `_is_upstream_snapshot` / `_UPSTREAM_SNAPSHOT_PREFIXES`（L66-78）：仅用于跳过扫描；快照删除后无害。
- `scan_naming_forbidden_terms`（L1405-1421）：`exempt_prefixes` 含 `workspace/intake/`、`docs/taskpacks/`；`exempt_files` 含 5 个 docs/history；删除后只是豁免变空，不报错。
- `validate_preserved_manifests` 在 `scan_git_repository` L1529 调用；`_PRESERVED_MANIFESTS` 被 prune 之前，CI `check_repository_conventions.py --source head` 必失败。
- 附加：`tests/test_naming_conventions.py` 的 `_PRESERVED_FIXTURE_HASHES`/`_PRESERVED_HISTORICAL_REPORT_HASHES`/`_RECOVERY_EXPORTS` 等读取真实字节；随文件归档需删测试参数或改从 archive commit 读。

### 3.6 `tests/test_path_conventions.py`
- 真实读取/依赖：`:47-48`、`:102-105`（HERMES/SYSTEM_BOUNDARY 归档+manifest）、`:145`（读 `docs/authority/taskpack-0910-r3/R15-PATH-DISPOSITION.json`）、`:160-161`、`:194-195`、`:237-249`（astryn 路径，已随工作树更新）、`:293-296`（纯规则 fixture，无需改）、`:460`（断言消息含 `LEGACY_MANIFEST.yaml` 字符串）。
- 归档 docs/history/docs/authority 后：`test_r5_closes_historical_gaps...`（`:145` 起）→ FileNotFoundError；`test_handoff_owner_migration...`（`:158` 起）因 `shutil.copyfile(REPO/name)` 缺文件；`test_consolidation_owner_migration...` 同理；`test_historical_branch...` 依赖 `_historical_owner_verified` 的 archived 文件存在；`test_the_record_is_a_measurement...` 仍通过（历史 commit 重算），但 `test_a_stale_legacy_inventory...` 若 manifest 改动需保持消息/variant。
- 该文件还断言 `current_ownership` 与实时树一致（通过 `paths.check`），所以删除归档文件后需同步 `current_finding` 文本（非断言），不需要改 unowned 列表。

### 3.7 `tests/test_documentation_authority_index.py`
真实读归档文件：`:19`（zip 14 成员逐字节）、`:56`（consolidation MANIFEST）、`:61/:67`、`:87/:158`、`:124`、`:132`、`:164`、`:234`；导航链接断言：`:38-45`、`:113-120`、`:224-231`。归档后至少 10 个测试失败（`test_published_september_package...`、`test_documentation_authority_index_classifies_g0...`、`...operational_issue_archive...`、`test_current_reality...`、`test_authority_indexes_route_normalization...`、`test_superseded_g0_implementation_plan...`、`test_active_execution_pointer...`、`test_live_delivery_and_navigation...` 以及两个 index-local-link 测试）。`:199-201` 断言 `active_taskpack`/`inherited_progress` 不变（若保留包与指针则不变）。

### 3.8 其他会因归档直接报错的脚本（均在 83 处非自动代码内）
`scripts/check_format_matrix.py:48-49,142`（CI `.github/workflows/ci.yml:395` 与 `local_verify.py:238` 显式传 `--matrix docs/authority/taskpack-0910-r3/R15-FORMAT-STATUS.json`；依赖 `taskpack-0907/FORMAT-COVERAGE.json`）；`scripts/ci/check_h01_source_trace.py:14,18,84,109`（`local_verify.py:255` 会跑）；`scripts/contracts/generate_resource_catalog.py:12`（FREEZE）与其 qualification 校验；`scripts/check_evidence_index.py:40-41`、`check_evidence_commands.py:45`、`check_taskpack_integrity.py:52`、`check_worker_reachability.py:43`（docs/authority）；`scripts/audit/build_oss_absorption_crosswalk.py:73-82`、`build_oss_reuse_inventory.py:17-22`、`oss_disposition_evidence.py:36,60-61`、`build_completion_audit.py:221`（docs/history）；`scripts/generate_hl01_source_registry.py:18`；`scripts/maintenance/verify_ui_authority.py:15` + `AAOS-UI-AUTHORITY.json`/`AAOS-VISUAL-SOURCE-INDEX.json`/`AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json`；`scripts/maintenance/audit_unified_coverage.py:29`（reports/history）；`check_r6_taskpack_authority.py:24`、`check_authority_sha_consistency.py:160,165`、`archive_record_materials.py:27`、`minimax_flash/audit_operations.py:39-40`、`local_pinned_packaging.py:23,27`、`verify_archive_self_contained.py:33`、`probes/aaos01_owner_review.py:52`、`seal_dsh_handoff.py:119`、`restore_dot_ui.py:17`（历史路径已不存在）等。

## 4. 删除后哪些门禁会失败 + 最小更新方案

### 4.1 先分清“删哪些”再谈门禁

| 方案 | 含义 | 门禁改动量 |
|---|---|---|
| **A. 保留岛方案（推荐）** | 只归档确认无当前门禁/运行依赖的载荷：`assets/astryn-full`、`openmaic/upstream` 快照（除 27 个保留文件）、`deeptutor/upstream/DeepTutor-1.7.1`、`docs/design`、`reports/history` 中非依赖件、`docs/handoff/20261221-dot`、`docs/history`/`workspace/intake`/`docs/authority`/`docs/taskpacks` 中经依赖分析确认的独立子集 | 小：链接改写 + 测试更新 + 若干记录字段；不需要重写 authority_routes/H01/resource-catalog 等 |
| **B. 整目录归档** | 把本任务列出的目录/文件全部移出当前树 | 大：至少改 `check_document_authority.py`、`authority_routes.py`、`verify_owner_dialogue.py`、`check_format_matrix.py` + CI/local_verify、`check_h01_source_trace.py`、`generate_resource_catalog.py`、`verify_ui_authority.py`、`check_path_conventions.py`（若 LEGACY 走新方案）、`check_repository_conventions.py`、`check_knowledge_compatibility` 等 + 30+ 测试；或让门禁从固定 archive commit 读取（新增 archive locator/manifest 与读取 helper） |

**关键保留岛（不保留就必须改门禁）**：
- `docs/taskpacks/aaos-ui-first-20261009/**` + `docs/taskpacks/README.md`：活动任务包、H01、FREEZE、catalog、gate LIVE_ENTRY_DOCS、16 条导航链接。
- `docs/handoff/20261226-unified/**`：最新统一交接（当前 0 引用；建议保留）。
- `docs/history/owner-dialogue-20261101-current-goals/{README.md,MANIFEST.json}`：`read_order`/`latest_owner_discussion_archive`/resource_navigation。
- `docs/history/owner-dialogue-20261019/**` + `docs/history/repository-consolidation-20261019/**`：`verify_owner_dialogue`、`authority_routes`、H01、多个测试；**若归档文档，须把该验证器改为从 archive commit 读（含逐成员字节校验），或删除 `owner_dialogue_archive` 引用及相应 gate**。
- `docs/history/2026-11-01-preoct-archive*/**`（MANIFEST + ZIP + source contracts）：`PreservedRecords`/`check_routes`。
- `docs/history/20261225-sideglass-supersession/**` + `workspace/intake/20261225-sideglass-authority/**`（含 `reference/*`）：`verify_ui_authority`（`archive`、`previous_authority.path`、`intake`、reference inputs 哈希）。
- `docs/history/ui-design-increment-20261009/sources/**`（3 个 overlay source 的字节/哈希）+ `PAGE-ENTRY-MAPPING.csv`（前端 `DailyNavigation.test.tsx` 静态 import）+ `ZIP-SPEC-CROSSWALK.json`：design overlay / 测试。
- `docs/history/aaos-appendix-sources-20261007/**`（尤其 `knowledge_compatibility.seed.json` + 附录源/ARCHIVE-MANIFEST）与 `docs/history/planning-blueprint-absorption/2026-09-29/**`（planning transport、zip、测试）——若归档须同步 `check_knowledge_compatibility`、`INPUT-SOURCES` 与相关测试。
- `docs/history/conversation-summary-20261010/{INDEX.md,MANIFEST.json}`（`frozen_source_inputs`）。
- `workspace/intake/20261101-cloud-integration-v3-1-review/source/originals/06-interop-results-template.csv`（+ manifest）：compatibility `source_scope`，sha256 写死 `c33fa9...`。
- `workspace/intake/20261101-positioning-loop-update/README.md`（routes entry）；`20261101-ai-knowledge-conversion/README.md`（AGENTS 链接）；`20261101-project-archiving-reconciliation/{README.md,MANIFEST.json,*.jsonl}`（AGENTS/resource_navigation/脚本）；`20261029-local-pinned-packaging-contract.md`（`scripts/release/local_pinned_packaging.py` 与测试）。
- `docs/authority/taskpack-0910-r3/**`、`taskpack-0907/FORMAT-COVERAGE.json`、`taskpack-1004-aaos01/**`、`taskpack-0919-r6/**`、`taskpack-20261013-{backend-host,frontend-ui}/**`（check_format_matrix、evidence index/taskpack integrity/worker reachability、inherited_contract_package、links、preserved manifests 等）。可先只归档其中无引用/无 gate 的其它文件（需逐文件核对）。
- upstream 27 文件（closure.md 已列）；`assets/astryn-full` 可整体归档（已完成；引用通过 `AAOS-ARCHIVED-ASSET-LOCATORS-20261226.json` 迁移）。

### 4.2 `check_document_authority.py` 最小更新（按“保留岛方案”）
1. `AUTHORITY.md`：把 14 条 md 链接改为 archive URL（或现行等效）；7 处反引号路径同步改（`CODE_PATH` 不跳过 https，应改成非反引号文本或现行路径）。
2. `PROJECT_CURRENT.md` 的 3 条链接中指向归档目标的改 URL/保留；确保仍有 `PROJECT_CURRENT.md`→`docs/current/AAOS-ACTIVE-EXECUTION.json`、`docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md` 等直接导航。
3. `AAOS-INPUT-SOURCES-20261006.json`：8 个 `path_or_locator` 若源文件归档：改成 GitHub URL（会记 UNVERIFIED/skipped_outside，不失败）或保留文件；不要留下相对缺失路径。
4. `AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json`：保留 `source_seed.path`（docs/history）与 `source_scope.path`（workspace/intake) 文件，或同步改 `check_knowledge_compatibility`/`_check_compatibility_scope` 让它们支持 archive locator（不能仅写 URL）。
5. `AAOS-UI-DESIGN-INCREMENT-20261010.json`：3 个 `sources[].archive_path` 必须保留本地哈希匹配，或改 `load_active_execution` 的 overlay 验证逻辑（读 archive commit）；若保留 `ui-design-increment-20261009/sources/*` 即可零改动。
6. `AAOS-ACTIVE-EXECUTION.json`（存在性硬约束）：保留/重定位 `active_taskpack`+`freeze_register`、`inherited_progress`、`continuation_context.read_order` 中 `docs/history/...owner-dialogue-20261101...README.md`、`latest_owner_discussion_archive`、`continuation_context.resource_navigation.owner_dialogue_archive`（及 `verify_owner_dialogue` 输入）、`frozen_source_inputs[].index/manifest`（`docs/history/conversation-summary-20261010/`）。若把 `inherited_progress` 去掉，必须同时把 `LIVE_LEDGER` 默认改为非归档/可解析值（否则 `load_active_execution` 回落失败）。
7. `check_routes`：`AAOS-AUTHORITY-ROUTES.json` 中归档目标的 entries/aliases 必须：保留相应文件（推荐 islands）或把 entries 迁入“archive entries”新结构并改 `check_routes`/`resolve`（不能把 URL 塞进 `path`，schema 语义是仓库路径）；`migration_manifest` 改 archive URL 或保留 consolidation MANIFEST 本地；`rules` 可保留（只是不再匹配）。
8. 若 docs/taskpacks 整目录归档：还需改 `LIVE_ENTRY_DOCS`(L53)、`PACK_NAME`(L59/L194)、`pack.startswith`(L128)、`queues` 正则(L289)、`LIVE_LEDGER`(L60)；并把活动任务包重定位到 docs/current 下新路径，同步 H01/catalog/tests/pointer/所有链接（不推荐）。
9. `docs/DOCUMENTATION_AUTHORITY_INDEX.md` 等的本地链接改写后，需同步 `tests/test_documentation_authority_index.py` 与 `tests/test_runtime_delivery_authority.py` 的链接检查器跳过 `http(s)://`；`authority_routes.check_routes` 已跳过 https，无需改。

### 4.3 `check_path_conventions.py` + `config/governance/path-disposition.json` + `DIRECTORY_AUTHORITY.yaml` 最小更新
1. **LEGACY_MANIFEST**：按 §5 采用精简 410 条留在原路径 → `check_path_conventions.py` 不改；更新 record `legacy_manifest_total_entries`→410、`legacy_manifest_note`。
2. **`top_level_disposition` 中 `assets` 的 `owner_doc`（record L433）**：必须改为现存文件（如 `docs/DIRECTORY_AUTHORITY_INDEX.md`），否则 L462-464 失败。
3. **`historical_source`（record L520）**：非门禁读取，但 `tests/test_path_conventions.py:145` 按此路径读；归档后改测试（从 archive commit 读或内联精简期望值）或把该 JSON 移到非归档 governance 数据路径并同步字段。
4. **`DIRECTORY_AUTHORITY.yaml`**：48 条命中规则（docs/history 45 条精确/通配、docs/authority/** 1、LEGACY_MANIFEST 1、assets/astryn-full 1 已另处理）。删除归档文件后它们匹配不到 tracked 路径 → **本身不造成 gate 失败**；但：
   - 若保留某些 history/authority 文件（保留岛），对应规则必须留下；
   - 若整目录退出，建议把 `docs/history/**`、`docs/authority/**` 设为 `deny-commit`（参照工作树已对 astryn 的做法）或删掉死规则，避免未来被 `docs/**` 静默重新 owned；
   - `protected_files` 含 `LEGACY_MANIFEST.yaml`：若走精简清单留在原路径则不改；若移走，同步删/改并检查 `_PRESERVED`/`.project` 期望；
   - `legacy_roots.enforced_authority_rules`（6 个根：app/shared/knowledge_base/frontend/src-tauri/desktop，L1045-1050）不变（这些根仍在当前树）。
5. **`current_ownership`**：删除的归档路径都不是 unowned，故 `unowned_paths/list/count/by_root`（mobile 30）不变；只需更新 `current_finding` 的 tracked/owned 数字文本（非 gate 强制，避免陈旧）。
6. 若把 `LEGACY_MANIFEST.yaml` 移出或改结构：`tests/test_path_conventions.py:454-460` 断言消息不变；`.project/EXECUTION-SLICE-BLUEPRINTS.yaml:188`、`.project/TASK-GRAPH.yaml:76/97/140/430/502`、`.project/schemas/{execution-slice-blueprints,task-envelope,task-graph}.schema.json`（`manifest_path` 常量 `LEGACY_MANIFEST.yaml`）需同步或会破坏任务签发数据合同；`check_path_conventions.py` 常量/读取路径/错误消息需改。

### 4.4 `check_repository_conventions.py` 最小更新
- **必须**：从 `_PRESERVED_MANIFESTS` 删除（或归档迁移）19 个 docs/history + 2 个 docs/authority 注册项；同时清掉 `_PRESERVED_HASH_ONLY_MEMBER_SIZES` 对应项；否则 CI `--source head` 报 21 条 `registered manifest absent from selected source`。
- **建议**：把 `_FROZEN_ORIGINALS`、`_PRESERVED_PACKAGE_MEMBER_HASHES`、`_PRESERVED_HISTORICAL_REPORT_HASHES`、`_OCT30_PRESERVED_INPUT_HASHES` 等登记中已归档路径剪掉（或移到 archive 分支）；保留 in-tree 的 astryn?（已归档，相关测试已由工作树更新）、deeptutor top-level、openmaic vendor 等。
- `_UPSTREAM_SNAPSHOT_PREFIXES` 可保留（无匹配时无害）；命名豁免前缀/文件可按保留岛调整。
- 测试：`tests/test_naming_conventions.py` 需删掉读取已归档原件的参数化用例（`docs/history` 三组、docs/authority 9 个、`_RECOVERY_EXPORTS` 5 个、`_PRESERVED_HISTORICAL_REPORT_HASHES` 2 个），或改为从 archive commit 读取校验；`tests/test_frozen_manifest_conventions.py` 中真实路径用例同上。`test_path_conventions` 相应更新见 §4.3。
- `.gitleaks.toml`：删除的 docs/history 文件不再被扫描；对应 allowlist 正则可保留（不匹配）或清理；但 `test_gitleaks_receipt_digest_allowlist.py` 依赖证明 JSON 与 canonical 文件，归档后必须改测试（从 archive commit 校验历史身份）或保留 `current/receipts/GITLEAKS-SOURCE-DIGEST-AUDIT-20261010.json` 等最小证据。

### 4.5 其他门禁/CI 的失败点（只列必须知道）
- CI `.github/workflows/ci.yml:385/395/399/404/406`：`check_repository_conventions`、`check_format_matrix --matrix docs/authority/...`、`check_path_conventions`、`check_document_authority`、`local_verify --preflight` 全在 lint job。若 docs/authority 归档，**第 395 行矩阵路径直接缺文件**；若 docs/history 归档，`authority_routes` 等让第 404 失败；若 LEGACY 缺失，第 399 抛 traceback。
- `scripts/ci/local_verify.py`：`CONTRACT_PREFLIGHT` 的 `resource-catalog-drift`（L42）会因 qualification 682 条 sources 缺失而失败；`--preflight` 还跑 `format-matrix`(L238)、`h01-source-trace`(L255)。`scripts/ci/preflight_contracts.py` 也跑 resource catalog + document authority。
- `tests/integrations/test_openmaic_slide_actions_replay.py:18/74`：依赖 `openmaic/upstream/OpenMAIC-1.3.0/packages/@openmaic/generation/{LICENSE,package.json,src/action-parser.ts,src/prompt-formatters.ts,templates/slide-actions/*.md,snippets/speech-tts-readability.md}`——这些已由 closure 保留集覆盖；**不要只按“upstream 整目录删”**，否则该测试失败。
- `tests/test_release_sbom_coverage.py:109-124` 等依赖 `deeptutor/upstream/*` top-level 13 文件保留（closure 已覆盖）。
- `tests/contract/test_model_provider_contract.py`：`generate_model_provider_contract.py` 生成的 `license_evidence` 文本内嵌 `reports/history/aaos-model-provider-reuse-20261225.md` 路径（不是文件读取）；若归档该报告，建议把 `RESEARCH` 改为归档 URL 并重新生成（否则导出文本指向不存在路径）。
- `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md:8393` 链接的 `openmaic/upstream/.../import-pptx-worker.mjs` 由 closure.md 的 27 文件保留集**可选**保留；若接受改链接可进一步只保留 26 个文件。

## 5. LEGACY_MANIFEST.yaml 专项

### 5.1 依赖方式（基线）
- 唯一门禁读取：`scripts/check_path_conventions.py`：
  - L50 常量 `ROOT / "LEGACY_MANIFEST.yaml"`；L200-217 `legacy_manifest_counts()` 逐块解析 `- asset_id: ` / `  path: ` / `  review_status: `，按顶层目录统计 entries/unreviewed/total；
  - L469 在 `check()` 中调用（**无异常捕获**，文件缺失会直接 crash）；
  - L477-496 只对 `DIRECTORY_AUTHORITY.legacy_roots.enforced_authority_rules` 的 **6 个根**（app/shared/knowledge_base/frontend/src-tauri/desktop）比对 `manifest_entries`/`not_semantically_reviewed`，并比对 `legacy_manifest_total_entries`（当前 1246）；
  - 当前六个根计数：app 183、shared 91、knowledge_base 38、frontend 53、src-tauri 13、desktop 32 → **410**；六根以外 836（docs 309、tests 286、shared-contracts 38、workspace 36、scripts 33、reports 27 等）。全部 1246 条状态均为 `INVENTORIED_NOT_SEMANTICALLY_REVIEWED`。
- 其他消费者（18 个文件，35 处）：`config/governance/path-disposition.json`（`legacy_inventory_source` L4、每个 legacy root note、`legacy_manifest_total_entries` L481、`legacy_manifest_note` L482）；`DIRECTORY_AUTHORITY.yaml`（path/protected_files）；`.project/TASK-GRAPH.yaml`、`.project/EXECUTION-SLICE-BLUEPRINTS.yaml`、3 个 `.project/schemas/*`（`manifest_path` 常量 / `const: LEGACY_MANIFEST.yaml`）、任务模板；`tests/test_path_conventions.py:460`（消息字面量）；`tests/legacy-differential/audit_legacy_inventory.py`（**生成器**，输出 `LEGACY_MANIFEST.yaml`）与 `semantic_sample_review.py`（按 asset_id 读取）；文档文本 `docs/vnext-seed/operations/*`、`DECISION_SUPERSESSION_LEDGER.yaml:65`、`.worklab/project-validation.v1.yaml:217`（risk 分类）等。

### 5.2 选项与建议

| 选项 | 做法 | 优点 | 风险/成本 |
|---|---|---|---|
| **A（推荐）：精简清单留在原路径** | 从完整 manifest 过滤出六个 legacy 根（410 条，保留原始 `asset_id/path/category/review_status/...`），仍写 `LEGACY_MANIFEST.yaml`；更新 header `total_rows`/category_counts/head_counts（或注明 filtered view）；完整 1246 条放 archive commit | `check_path_conventions.py`、`tests/test_path_conventions.py`、`.project` 全部**无需改**；保留“门禁只用六根”的实际语义；不依赖 archive commit 可读 | 丢掉 836 条非六根库存（但它们本来就不被该项门禁校验）；`audit_legacy_inventory.py` 若重跑会覆盖成全量 → 需改为“当前只生成六根视图/或从 archive 读全量”；`semantic_sample_review.py` 只能看六根；需在 note 说明全量位置 |
| **B：完整清单原样保留** | 不归档 LEGACY_MANIFEST.yaml | 零改动、全量库存保留 | 与“归档该文件”的计划相左；473 KB 继续留根目录（但很小） |
| **C：归档完整清单 + 改门禁读 archive commit** | 门禁 `git show <ARCHIVE_SHA>:docs/history/.../LEGACY_MANIFEST.yaml` 读回并钉 SHA；或把全量复制到 `config/governance/` 非归档路径 | 全量库存仍可校验 | 需 CI 能取到 archive commit（浅克隆/GitHub 上未必）；要改脚本、测试、可能网络/对象依赖；成本高于 A |
| D：只保留 counts 配置，删 manifest | 改 `legacy_manifest_counts` 读 `path-disposition.json` | 最小文件数 | 丢失逐条登记与 `asset_id` 可审计性；需改脚本+测试+`.project` 合同；不建议 |

**建议落点（选 A）**：
- 新 `LEGACY_MANIFEST.yaml`：过滤六根；header 可写 `filtered_from: full manifest at archive/aaos-history@<SHA> (docs/history/repository-governance-20261226/retired/LEGACY_MANIFEST.yaml)`，`verification.total_rows: 410`，category_counts 用六根实际（`legacy-business-store 232, legacy-ui-shell 98, knowledge-dual-learning 34, parsing-conversion 25, research-evidence 14, tests-golden-fixtures 7`；其余 0），`head_change_counts` 重算或标原始快照值；blocks 原样复制（含缩进）。
- `path-disposition.json`：`legacy_manifest_total_entries` 1246→**410**；`legacy_manifest_note` 更新为 410 条六根 + 完整清单在 archive（含 commit/路径）；`legacy_roots` 六项计数不变；`legacy_inventory_source` 仍 `LEGACY_MANIFEST.yaml`（可加注 full_archive）。
- 同步 `tests/legacy-differential/audit_legacy_inventory.py`（当前写 `MANIFEST_OUT = ROOT / "LEGACY_MANIFEST.yaml"`）：默认拒绝覆盖精简清单，或从 archive 读全量只读；`semantic_sample_review.py` 注明仅六根可见。
- 若最终选 B/C：按上表改对应位置。

## 6. 重写策略

### 6.1 归档 URL 模板（待最终 archive commit 确定）
- 归档分支现存 tip `32d268680d359ecbe1ea754d81e3b11d80b4ac8f` 只有 `snapshots/...`，**尚无 `retired/` 目录**；永久链接必须指向**最终新增 retired 的新 commit SHA**，不要写 `archive/aaos-history` 分支名（分支会移动）。
- 按 lead 约定，模板：
  `https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/<ARCHIVE_SHA>/docs/history/repository-governance-20261226/retired/<原仓库相对路径>`
  例：`docs/history/owner-dialogue-20261019/README.md` → `.../retired/docs/history/owner-dialogue-20261019/README.md`。
  **若最终布局是去掉原路径的 `docs/history/` 等前缀（如 `retired/owner-dialogue-...`）**，把上面的 `<原仓库相对路径>` 换成对应映射并在重写前用 `git cat-file -e <SHA>:<path>` 逐条验证（建议选保留完整仓库相对路径，恢复映射唯一且可用现有 `AAOS-ARCHIVED-ASSET-LOCATORS-20261226.json` 风格）。
- 中文/空格/`#`/`?`/`%`/`(`/`)` 必须做 URL 编码：`quote(path, safe="/!$&'()*+,;=-._~")` 基础上把 `(`→`%28`、`)`→`%29`；保留 `/`；`#fragment` 原样附在末尾（或同样 percent-encode）；不要对已 `http(s)://` 的链接二次改写。
- 标记：在改写后的链接文本或附近注明“归档（非现行）”；只读归档分支内容不是现行权威（符合 `check_route`/AUTHORITY 语义）。

### 6.2 安全自动重写规则（仅限 Markdown 链接）
1. **只扫“留在当前树、且属于活文档/导航”的 `.md` 文件**；跳过归档目标目录本身。基线口径下候选 = 443 条 md 链接（65 文件）。
2. 逐条解析而非全局字符串替换：
   - 先跳过围栏代码块（```` ```...``` ````）与行内代码（`` `...` ``），避免改示例/命令；跳过 `http://`、`https://`、`mailto:`、`#`、`data:`、`tel:`、`javascript:`。
   - 解析 `[...](target "title")`、图片 `![...](target)`、引用定义 `[id]: target`（保留 title/外形）；去 `<...>` 尖括号后处理。
   - 取 `path_part, fragment = target.split("#", 1)`；`unquote`；相对路径以**源文件目录**为基准 `posixpath.normpath(posixpath.join(dirname(src), path_part))`；根相对（`/docs/...`，当前 md 中 0 条）以仓库根为基准；拒绝 `..` 逃出仓库。
   - 仅当归一化路径在当前树存在（宜用基线 tracked 清单核对）且以任一归档根开头时才改；否则跳过。
   - 若目标属于“保留岛”（taskpacks、保留的历史文件、upstream 27、docs/handoff/20261226-unified 等），跳过；若已有现行等效文档，优先由人工改指现行（见 §7 人工清单）。
   - 新 URL = `BASE + encode(resolved) + ('#'+fragment if fragment else '')`；保留原 link text。
3. **不要**应用到：代码/配置/测试资产（它们需要语义搬迁/门禁改造）；证据 JSON/CSV；反引号路径；`AAOS-AUTHORITY-ROUTES` 等结构化配置（schema 字段不是 URL 类型）；URL 已存在 `github.com/.../blob/<sha>/...` 的历史写法保留。
4. 批量后校验：
   - 重跑 MD 链接解析器：0 条本地目标指向已移出归档根；archive URL 全部命中最终 SHA+路径（`git cat-file -e`/HTTP 200 抽样）；
   - 重跑 `authority_routes.check_routes`（https 会被跳过）与 `check_document_authority`；
   - 更新链接解析测试跳过 `https://`（§4.4）。
5. 反例（绝不能自动改）：`AUTHORITY.md` 反引号路径（要改但不能变 URL 反引号，因 `CODE_PATH` 仍会抓 `docs/...` 开头）；`AAOS-AUTHORITY-ROUTES.json` 的 `entries[].path`（须保留本地文件或改 schema/结构）；`docs/current/AAOS-UI-DESIGN-INCREMENT-20261010.json` 的 `archive_path`（哈希校验）；`frontend/src/.../DailyNavigation.test.tsx` 的 `import`（模块解析）；`check_repository_conventions.py` 的哈希键。

### 6.3 可自动处理的量（估算）
- 机械可改的 md 链接：在 443 条中，若 `docs/taskpacks`（16）、upstream 保留文件（4）、`docs/handoff/20261226-unified`（0）保持不变，则至少 20 条不动；`docs/history`/`workspace/intake` 保留岛内的链接（如 owner-dialogue、sideglass、ui-design、compatibility 等）也不动。其余活文档链接可按上述规则自动改（建议先 dry-run 生成 `markdown-link-rewrite-map.csv` 供人工审）。完整映射已产出（`<ARCHIVE_SHA>` 占位，待填）。
- 可自动的纯文本/配置/证据：**0**（不建议自动；必须人工或生成器重跑）。

### 6.4 不可自动处理 / 须人工清单（Top 60，完整见 `data/manual-review.csv`）
`data/manual-review.csv` 含 P1/P2 共 1,483 处（P1 510 = 代码/配置/门禁；P2 973 = 测试 244 + 生成 catalog 729）。下表按影响排序摘 60 条（基线行号）：

| # | 位置 | 为何不能自动 / 建议 |
|---:|---|---|
| 1 | `scripts/ci/check_document_authority.py:53` | `LIVE_ENTRY_DOCS` 含 docs/taskpacks/README.md；保留 taskpacks 或改常量 |
| 2 | `scripts/ci/check_document_authority.py:60` | `LIVE_LEDGER` 默认 docs/history；改默认或保留 ledger |
| 3 | `scripts/ci/check_document_authority.py:88` | `MUST_NOT_CLAIM` docs/taskpacks；随 taskpacks 决定 |
| 4 | `scripts/ci/check_document_authority.py:128` | 活动包必须位于 `docs/taskpacks/` 且存在；整目录归档需重写 load |
| 5 | `scripts/ci/check_document_authority.py:289` | 当前队列正则 `docs/taskpacks/` |
| 6 | `scripts/maintenance/authority_routes.py:21` | consolidation MANIFEST 路径；`check_routes` 依赖 |
| 7 | `scripts/maintenance/authority_routes.py:22-27` | 3 个 preoct MANIFEST + ZIP；`PreservedRecords` 需要 |
| 8 | `scripts/maintenance/authority_routes.py:28-35,52-70` | RECORD_CONTRACTS/PLANNING_TRANSPORT 的 docs/history 路径/字节 |
| 9 | `scripts/maintenance/verify_owner_dialogue.py:16-17` | owner-dialogue-20261019 + consolidation MANIFEST；保留或改读 archive commit |
| 10 | `scripts/check_path_conventions.py:50,202,469,489` | LEGACY_MANIFEST 路径/无异常读取；按 §5 精简清单留原路径可零改 |
| 11 | `scripts/check_repository_conventions.py:71-74` | upstream 快照豁免前缀；upstream 保留集落地后按需更新 |
| 12 | `scripts/check_repository_conventions.py:96-127,149-232,808-1101` | 存档字节哈希/21 个 `_PRESERVED_MANIFESTS`；必须剪/迁 |
| 13 | `scripts/check_repository_conventions.py:1405-1421` | 命名豁免前缀/文件含 docs/history、workspace/intake、docs/taskpacks；按保留岛调整 |
| 14 | `config/governance/path-disposition.json:433` | `assets` → owner_doc 为 docs/history 文件；**必须**改现存 doc |
| 15 | `config/governance/path-disposition.json:481-482` | legacy total 1246/note；精简后 410 并说明 |
| 16 | `config/governance/path-disposition.json:520` | historical_source → docs/authority R15 JSON；测试读取 |
| 17 | `config/governance/path-disposition.json:4` | legacy_inventory_source；移文件时同步 |
| 18 | `DIRECTORY_AUTHORITY.yaml`（48 条命中规则，L67-`docs/history/...` 等） | 45 条 history + docs/authority/** + LEGACY_MANIFEST；保留岛/deny 决策 |
| 19 | `docs/current/AAOS-AUTHORITY-ROUTES.json` entries 62 条 | `path` 必须是本地存在文件；不能改 URL；需保留/改 schema |
| 20 | `docs/current/AAOS-AUTHORITY-ROUTES.json` aliases 27 + rules 5 + migration_manifest | 同上；alias 目标存在性被校验 |
| 21 | `docs/current/AAOS-ACTIVE-EXECUTION.json` `active_taskpack`/`freeze_register` | 活动包与冻结表存在性校验 |
| 22 | `docs/current/AAOS-ACTIVE-EXECUTION.json` `inherited_progress` | docs/history ledger 必须存在；去掉则改 LIVE_LEDGER 默认 |
| 23 | `docs/current/AAOS-ACTIVE-EXECUTION.json` `read_order[9]`/`latest_owner_discussion_archive` | 必须存在且为 read_order 一员 |
| 24 | `docs/current/AAOS-ACTIVE-EXECUTION.json` `frozen_source_inputs[0].{index,manifest}` | `check_routes` 校验存在；`docs/history/conversation-summary-20261010/` 保留 |
| 25 | `docs/current/AAOS-ACTIVE-EXECUTION.json` `design_overlays` 指向的 `docs/current/*.json` 内 `sources[].archive_path` | 3 个 ui-design source 需本地哈希；保留或改 load |
| 26 | `docs/current/AAOS-INPUT-SOURCES-20261006.json:37-138` | 8 个附录 path_or_locator 被 check_input_hashes 逐字节校验；保留或改 URL/UNVERIFIED |
| 27 | `docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json:7,8251` | seed/scope 两个路径哈希硬查；scope sha 写死；保留或改 gate |
| 28 | `docs/current/AAOS-UI-AUTHORITY.json:14-20` | intake/archive/previous_authority 被 verify_ui_authority 读取/哈希 |
| 29 | `docs/current/AAOS-UI-DESIGN-INCREMENT-20261010.json` 7 处 | overlay 源哈希 + taskpacks 等；保留源/更新 |
| 30 | `scripts/check_format_matrix.py:48-49,142` + `.github/workflows/ci.yml:395` + `local_verify.py:238` | 矩阵/继承表 docs/authority；CI 必跑；保留或改 CI/迁移矩阵 |
| 31 | `scripts/ci/check_h01_source_trace.py:14,18,84,109` | taskpack+consolidation+governance alignment 路径；`local_verify` 必跑 |
| 32 | `scripts/contracts/generate_resource_catalog.py:12` + qualification 682 条 | FREEZE 与源哈希校验；必须保留相关源或重写校验 |
| 33 | `scripts/check_evidence_index.py:40-41`、`check_evidence_commands.py:45` | docs/authority R14/STATE 读取 |
| 34 | `scripts/check_taskpack_integrity.py:52`、`check_worker_reachability.py:43` | docs/authority/taskpack-0910-r3 读取 |
| 35 | `scripts/audit/build_oss_absorption_crosswalk.py:73-82` | 3 个 docs/history 数据文件读取 |
| 36 | `scripts/audit/build_oss_reuse_inventory.py:17,22`；`oss_disposition_evidence.py:36` | docs/history POOL/DISPOSITION 读取 |
| 37 | `scripts/maintenance/verify_ui_authority.py:15` + `AAOS-VISUAL-SOURCE-INDEX.json` / manifest 3 个 reference | LEGACY_TAR 缺席要求 + sideglass intake 文件存在/哈希 |
| 38 | `frontend/src/__tests__/DailyNavigation.test.tsx:3` | 静态 import docs/history CSV；归档则前端测试构建失败；改 fixture/内联/archive 读取 |
| 39 | `frontend/src/presentation/importedCourse.ts:1` | 静态 import openmaic upstream grading；保留 closure 的 `lib/quiz/grading.ts`（已保留 27 文件） |
| 40 | `src-tauri/src/openmaic_html_preview.rs:295` | `#[cfg(test)] include_str!` upstream fixture；保留 closure 的 interactive-state.ts |
| 41 | `scripts/contracts/generate_model_provider_contract.py:66` | RESEARCH 报告路径写入生成文本；归档则改 URL/保留报告并再生成 |
| 42 | `scripts/maintenance/audit_unified_coverage.py:29` | 读 reports/history/aaos-research-20261225/；保留或改脚本 |
| 43 | `scripts/release/local_pinned_packaging.py:23,27` + `tests/test_local_pinned_packaging.py:137` | workspace/intake 合同；保留合同或改脚本/测试 |
| 44 | `scripts/maintenance/check_r6_taskpack_authority.py:24`、`check_authority_sha_consistency.py:160,165`、`generate_hl01_source_registry.py:18` | docs/history state/registry 读取/默认值 |
| 45 | `scripts/maintenance/archive_record_materials.py:27`、`verify_archive_self_contained.py:33`、`minimax_flash/audit_operations.py:39-40` | docs/history/workspace intake 真实读取 |
| 46 | `docs/taskpacks/`（22 文件） | 当前活动包 + README：**建议保留**；整目录归档要重写上述 5 处 gate + H01/catalog/tests |
| 47 | `workspace/intake/20261225-sideglass-authority/**`、`20261101-cloud-integration-v3-1-review/source/originals/06-interop-results-template.csv`、`20261101-positioning-loop-update/README.md` | UI authority/compat/routes 硬输入；保留 |
| 48 | `docs/handoff/20261226-unified/**` | 最新统一交接、0 引用；保留；归档旧 `20261221-dot/**`（8 链接+1 pointer） |
| 49 | `tests/test_documentation_authority_index.py:19,38-45,56,61,67,87,113-124,132,158,164,224-234` | 真实读 archive 字节 + 本地链接解析；需重写测试或保留文件 |
| 50 | `tests/test_path_conventions.py:47-48,102-105,145,160-161,194-195,237-249,460` | 真实读 R15/归档/astryn；需改测试 |
| 51 | `tests/test_naming_conventions.py:33-44,81-88,91-107,122-130` | 读取 pinned 历史/权威原件；删/迁参数或改读 archive |
| 52 | `tests/workflow/test_document_authority_gate.py:31-32,54,119-120,221,305,311,511,571,584` | 真实 docs + tmp fixture；需按保留岛更新 |
| 53 | `tests/workflow/test_gitleaks_receipt_digest_allowlist.py:17,69-75,98-127` | 真实读 proof JSON + docs/history canonical；需迁移测试/保留回执 |
| 54 | `tests/test_axr060_completion_audit.py:14,356,365,372,428-441,463,580,738` | 多个真实 docs/history 读取；需改读 archive |
| 55 | `tests/workflow/test_oss_reuse_artifact_manifest.py:32-35,343` | 真实读取 reuse 数据；与 `build_oss_reuse_inventory` 联动 |
| 56 | `tests/test_hl01_import.py:21,58,73,98,121,145`、`tests/test_model_pool_v1.py:16,25,36` | 读 R5-HL01 registry / r6 capability pool；归档则改测试 |
| 57 | `tests/test_release_manifest.py:382,645`、`tests/test_product_version_truth_contract.py:24,60`、`tests/test_truth_authority_supersession.py:10,24`、`tests/test_r6_version_release_freeze.py:33` | 读取 legacy-docs/truth snapshots/freeze；需改读 archive或保留 |
| 58 | `tests/test_format_matrix.py:19,81`、`tests/test_evidence_index.py:17-18`、`tests/test_taskpack_integrity.py:21`、`tests/test_worker_reachability.py:17` | docs/authority gate 输入；与保留岛同步 |
| 59 | `tests/test_runtime_delivery_authority.py:37-42` 及 `test_documentation_authority_index.py` 链接断言 | 改 https 后把 URL 当本地路径；测试需跳过 http(s) |
| 60 | `reports/history/aaos-model-provider-reuse-20261225.md` 等 reports/history 8 条链接 + 生成器引用 | 报告可归档，但需改 8 条链接+生成器 RESEARCH；`aaos-research-20261225` 仅文档导航/维护脚本 |

> 完整机器清单：`data/manual-review.csv`（P1 510、P2 973；含优先级/规则）；全部 3,793 条：`data/references.csv`；443 条 md 的 URL 草案：`data/markdown-link-rewrite-map.csv`。

## 7. 建议执行顺序与明确限制

1. **先定范围**（最重要）：确认 `docs/taskpacks`、`docs/handoff/20261226-unified`、`docs/history/*` 保留岛、`docs/authority/taskpack-0910-r3` 等几个门禁必需子树是否退出。若不退出，按保留岛方案只归档独立载荷（upstream 快照/astryn/design/旧 handoff/旧 reports 等），成本最低。
2. 归档提交：在 archive 分支新 commit 把完整原件放 `retired/<原仓库相对路径>`（含完整 1246 条 LEGACY_MANIFEST），记录 SHA；生成/校验 locator（可沿用 `docs/current/AAOS-ARCHIVED-ASSET-LOCATORS-20261226.json` 的格式，新增一般性 `AAOS-ARCHIVED-PATH-LOCATORS-20261226.json`）；每个归档路径用 `git cat-file -e <SHA>:<path>` 验证。
3. 先改门禁/记录：`path-disposition` owner_doc/legacy 字段、`DIRECTORY_AUTHORITY`（按保留岛）、`_PRESERVED_MANIFESTS`、`_PRESERVED_*`；`LEGACY_MANIFEST` 精简版；再改 `AAOS-AUTHORITY-ROUTES`/pointer/overlays/input-sources。
4. 改链接与测试：先跑 `markdown-link-rewrite-map.csv` dry-run 审核，再批量改 md；改链接解析测试跳过 https；逐项改 §6.4 测试。
5. 验证：`python -B scripts/ci/check_document_authority.py`、`python scripts/check_path_conventions.py`、`python scripts/check_repository_conventions.py --source head`、`python scripts/check_format_matrix.py --matrix ...`、`python -B scripts/ci/check_h01_source_trace.py`、`python -B scripts/contracts/generate_resource_catalog.py --check`、`python -B scripts/maintenance/verify_ui_authority.py`、目标 pytest + 前端 vitest 构建（DailyNavigation 等）。
6. 限制：本报告未执行门禁（环境缺 PyYAML，且只读）；基线之后工作树已有 8,507 个删除与 9 个修改（含 assets/astryn-full 已完成归档、upstream 27 文件保留集、`config/governance/path-disposition.json` 的 mobile unowned 更新），**执行时以工作树最新状态重新扫描/复核，不要直接套用基线行号**。upstream 具体保留/归档以 `closure.md` 为准。

## 8. 本次分析产物（均在本目录，未写 tracked 文件）

| 文件 | 说明 |
|---|---|
| `link-impact.md` | 本报告 |
| `data/references.csv` | 3,793 条基线引用明细（file/line/col/root/form/primary/matched/resolved/snippet） |
| `data/markdown-link-rewrite-map.csv` | 443 条 md 链接的解析结果与 archive URL 草案（`<ARCHIVE_SHA>` 占位） |
| `data/manual-review.csv` | 1,483 条 P1/P2 人工处理候选（含 priority/reason） |
| `data/references.json` | 原始扫描结果（供复核、二次统计） |
| `tools/scan_links.py`、`tools/final_summary.py`、`tools/breakdown.py`、`tools/json_refs.py`、`tools/config_refs_count.py`、`tools/show_file_refs.py` | 只读扫描/汇总脚本 |
| `closure.md`、`retain-upstream-paths.txt`、`RETAINED-UPSTREAM.proposal.json` 等 | 另一 lane 的 upstream 保留集分析（本报告引用，不重复） |
