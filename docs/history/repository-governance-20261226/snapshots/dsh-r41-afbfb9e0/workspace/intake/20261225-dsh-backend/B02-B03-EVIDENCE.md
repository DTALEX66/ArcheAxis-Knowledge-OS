# B02/B03 固定原件、学习与课堂历史证据实测（2026-12-25，task-6 / core-evidence）

> **先读结论**：本轮在基线 `work/aaos-dsh-backend-20261225 @ 77bb2f9f` 的**当前源码**上，实际运行了 35 个 `dev.py` run：**488 个测试/断言单元通过**（Rust 28 次 cargo 运行 129 passed；pytest 4 次运行 163 passed；Vitest 3 次运行 196 passed），**未出现任何断言失败**。但有两条必须同时成立的边界：
>
> 1. **35 个 run 的 dev.py 回执全部为 `INVALIDATED` / dev 退出码 3**：原因是并发 teammate 正在修改同一主检出，运行期间 `source_patch_sha256` 发生变化（`source_consistent=false`）。**子命令真实退出码 33 个为 0、2 个为 1**；这 2 个 1 全部来自 Vitest **2 个套件因缺少已安装的 `@radix-ui/react-select` 无法加载**（0 条断言失败）。**这不是固定 commit/tree 上的最终通过**；lead 将在集成交付状态上重跑选定测试。本文件只报告本轮实际读数。
> 2. **历史 A4 “91d1521f 固定候选 Windows 四条通过”无法在本检出复跑**：`git cat-file -t 91d1521f` 返回 `fatal: Not a valid object name 91d1521f`（对象不在本仓）。当时依赖的安装态探针（`scripts/probes/aaos_installed_srt.py` / `aaos_installed_ods.py` / `aaos_installed_study.py`）需要正式安装的 Tauri/WebView2 + WebDriver 宿主，本轮未运行。因此“SRT 同文第 2 条的工作台/原件目录两路 + ODS 研究 V1/V2 + 课堂四条历史路径”的**真实安装态 A4 结论标 UNVERIFIED**；本轮只提供当前源码的 Core/worker 隔离合成数据（A2）与组件层合成测试（A1/A2）证据。

证据级别定义（任务包 `03-双线合流合同.md`）：A0 源码合同/登记；A1 单测或合成 fixture；A2 真实 Core/worker 实际隔离合成数据、固定 hash 和失败门；A3 真实外部软件/公开服务/实际模型且已授权；A4 当前同 build Windows Tauri/WebView2、手机真机、真人延迟学习/盲测/Owner 实际签收。**本轮最高为 A2，无 A3/A4。**

## 1. 基线、环境与命令模板

| 项 | 本轮实际读数 |
| --- | --- |
| 工作树 / 分支 | `D:\All projects\ArcheAxis-Knowledge-OS` / `work/aaos-dsh-backend-20261225` |
| HEAD（所有 run 的 `source_commit`） | `77bb2f9fccc7c4b235f715d0e7543436c93d8ccd`（未变） |
| tree（所有 run 的 `source_tree`） | `06fac0a79a73753c139f707e8621b22a31bc8eed` |
| 运行前工作树 | 已有己方/teammate 未提交改动与未跟踪文件（`git status --short` 已见 `crates/archeaxis-api/src/capabilities.rs`、`crates/archeaxis-domain/src/lib.rs`、`mobile/server.mjs`、`docs/architecture/CURRENT_ARCHITECTURE.md` 及 task-2/3/4/5/1 新文件；见 §6） |
| Python | `D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`（经 `ARCHEAXIS_PYTHON` 传给 `dev.py`；Python 3.12.13） |
| Cargo | 经 `cmd /c scripts\ci\cargo_test.bat test --release --offline --locked ...` 初始化 MSVC；共享 `CARGO_TARGET_DIR=.project-local\build\cargo`（每次 run 由 dev.py 复用） |
| Node | `v24.21.0`；Vitest `2.1.9`（`frontend/node_modules/vitest/vitest.mjs run --root frontend ...`） |
| dev.py run 根 | `.project-local\runs\be268a2d33\<run-id>\`（`logs/execution.log`、`artifacts/execution.json`、`run-metadata.json`） |
| 本轮日志副本 | `workspace\intake\20261225-dsh-backend\evidence\dsh-core-*.log`、`evidence\b02-ods-format-location.log`；机器可读汇总 `evidence\b02-b03-run-summary.json` |

Rust 命令模板（逐 test 文件一次 run，便于保留清晰子退出码；全部实际执行过）：

```powershell
$env:ARCHEAXIS_PYTHON = "D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe"
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id dsh-core-<...> --task <name> -- `
    cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p <crate> --test <file>
```

pytest 模板：`... --run-id dsh-core-<...> --task <name> --pytest -- <files> -q`。
Vitest 模板：`... --run-id dsh-core-<...> --task <name> -- node frontend/node_modules/vitest/vitest.mjs run --root frontend <files>`。

**退出码说明（全表通用）**：下表 `dev` 列均为 `3`（`INVALIDATED`，并发改动导致），`child` 列为子命令实际退出码（0 = 命令自身成功）。每个 run 的 `artifacts/execution.json` 含 `child_exit_code`、`exit_code=3`、`status=INVALIDATED`、`source_consistent=false`、运行前后 `source_patch_sha256`。

## 2. B02 原件/转换/锚点/读位：运行结果（Rust，A2）

| # | run-id | cargo 目标 | passed / failed / ignored | child | 对应能力 / 关键覆盖 |
| --- | --- | --- | --- | --- | --- |
| 1 | `dsh-core-b02-mobileexample-01` | `-p archeaxis-api --example mobile`（`examples/mobile/tests.rs`） | **7 / 0 / 0** | 0 | **B02 最高价值**：SRT 两条同文选第 2 条 + 时间返回 + 双版本 + 冷启/恢复；失败门；固定原件窗口（见 §3.1） |
| 2 | `dsh-core-b02-ods-01` | `-p archeaxis-api --test format_location_anchor_api` | **7 / 0 / 0** | 0 | **ODS 精确单元格/换位拒绝** + 结构锚点（见 §3.2） |
| 3 | `dsh-core-b02-pdf-01` | `-p archeaxis-api --test pdf_locator_api` | **3 / 0 / 0** | 0 | **PDF 固定页/行锚** 重开复核 CURRENT→STALE、旧历史不改写、伪造字段拒绝 |
| 4 | `dsh-core-b02-anchor-01` | `-p archeaxis-api --test anchor_resolution_api` | **5 / 0 / 0** | 0 | 文本锚点重开后重校验；修订变更→STALE；缺锚/跨源锚不解析；worker locator CURRENT→STALE→MISSING |
| 5 | `dsh-core-b02-timeanchor-01` | `-p archeaxis-api --test evidence_anchors_api` | **5 / 0 / 0** | 0 | **SRT 时间锚**绑定 Unicode 引文/attempt/结果 hash、重开读回与篡改拒绝（见 §3.3） |
| 6 | `dsh-core-b02-sourcepages-01` | `-p archeaxis-api --test source_pages_api` | **3 / 0 / 0** | 0 | PDF 逐页文本读回；等像素栅格保留独立 OCR job/text 重开；未知源/未渲染 PDF 明确 404 |
| 7 | `dsh-core-b02-readback-01` | `-p archeaxis-api --test source_transform_readback` | **4 / 0 / 0** | 0 | 抽取投影按 source 作用域读回；非成功 job 不可读；跨 source 拒绝 |
| 8 | `dsh-core-b02-structure-01` | `-p archeaxis-api --test structure_anchor_api` | **6 / 0 / 0** | 0 | 段落/结构位置锚点、非拉丁投影、歧义/空白拒绝、被替代 attempt 失效 |
| 9 | `dsh-core-b02-readingplace-01` | `-p archeaxis-api --test fixed_material` | **2 / 0 / 0** | 0 | **reading-place 读位**：初始 `no_place`、保存 `resumable`、CAS 重放 409、读回一致、缺独立定位证据拒绝；材料核对状态机（见 §3.4） |
| 10 | `dsh-core-b02-restore-01` | `-p archeaxis-api --test protected_document_restore` | **4 / 0 / 0** | 0 | **版本恢复保护**：普通文档恢复保留旧版；`archeaxis_scene_position`/`archeaxis_imported_course_position` 等专用状态拒绝被通用恢复覆盖；历史 SHA 篡改在写前失败 |
| 11 | `dsh-core-b02-identity-01` | `-p archeaxis-api --test state_identity_restart` | **1 / 0 / 0** | 0 | 全量状态经两次 reopen 保持身份 |
| 12 | `dsh-core-b02-draft-01` | `-p archeaxis-api --test document_draft_loop` | **11 / 0 / 0** | 0 | 文档草稿原子/版本化/CAS/重启后恢复；`imported_course_original_and_typed_candidate_survive_restart_and_same_request_replay`；大库有界列表；恢复预览只读；检查历史分页不继承新版本 |
| 13 | `dsh-core-b02-subtitles-01` | `-p archeaxis-application --test canvas_subtitles_job_end_to_end` | **7 / 0 / 0** | 0 | **SRT worker** 成功写入 cue 结构 + `offset_ms`/`duration_ms` 回执；坏字幕解析失败不发布成功（见 §3.5）；画布边界 |
| 14 | `dsh-core-b02-attempts-01` | `-p archeaxis-application --test attempts` | **5 / 0 / 0** | 0 | **取消/重试/重启**：迟到结果全拒；结果跨 reopen/replay 不重复；坏内容/提交失败零部分输出 |
| 15 | `dsh-core-b02-package-01` | `-p archeaxis-api --test document_package_api` | **3 / 0 / 0** | 0 | **重复导入幂等**（`ordinary_document_package_requires_human_and_imports_once`）；新草稿后仍可固定读旧版（`portable_package_honors_explicit_version_after_a_new_draft`）；超限包明确拒绝 |
| 16 | `dsh-core-b02-f01quality-01` | `-p archeaxis-api --test f01_quality_roundtrip` | **5 / 0 / 0** | 0 | 受控 Markdown 往返保留回执；**不支持的扩展名明确拒绝且不猜测**；锚点损失如实报告；decoder fallback 持久化读回 |
| 17 | `dsh-core-b02-importorigins-01` | `-p archeaxis-api --test import_origins` | **2 / 0 / 0** | 0 | URL/path 来源保留；非法/不完整 origin 拒绝 |
| 18 | `dsh-core-b02-sourcemembers-01` | `-p archeaxis-api --test source_members_api` | **3 / 0 / 0** | 0 | 容器成员可读性列表；未知源 404；嵌套预算（只记录、不删除） |
| 19 | `dsh-core-b02-sourcejobs-01` | `-p archeaxis-api --test source_jobs_api` | **2 / 0 / 0** | 0 | 源 job 状态来自持久 Core；有界历史不虚称全量；未知源 404 |

合计：19 次 cargo run，**89 passed / 0 failed / 0 ignored**。

## 3. B02 关键断言（逐字读自当前源码）

### 3.1 `crates/archeaxis-api/examples/mobile/tests.rs` — SRT 同文双条/双版本/恢复（本轮最高价值）

`dsh-core-b02-mobileexample-01`（`-p archeaxis-api --example mobile`，7/7 passed，child exit 0）。测试文件为当前源码 `examples/mobile/tests.rs`（`#[cfg(test)] mod tests;` in `main.rs`），使用真实 `Core`（真实 SQLite/CAS + 真实 python worker）隔离临时目录，无模型、无网络。

- `tests::actual_srt_two_versions_candidates_and_restore`
  - 输入 SRT 两条**完全相同文本** cue：`1 / 00:00:01,000 --> 00:00:02,000` 与 `2 / 00:00:05,500 --> 00:00:08,000`，文本含 `潮汐🌊e\u{301}`。
  - 断言 `pins[1].locator.cue_index == 1`、`start_ms == 5500`、`end_ms == 8000`，且 `pins[1].quote == pins[0].quote`（**同文选第 2 条返回精确时间**）。
  - 二次解析产生 V2：`v1.pins[1].locator.job_id != v2.pins[1].locator.job_id`，而 `core.copy(op,0,1)` 与最初 V1 **完全相等**（旧版固定读回）；`second["place"]["anchor_id"]` 经 `choose` 读回 locator 一致（`chosen["locator"] == second["locator"]`）。
  - 进度引用错误 pin 的五类字段分别拒绝：`source_id`→`source_unavailable`、`source_revision`→`version_unavailable`、`result_sha256`→`version_unavailable`、`start_ms`→`locator_invalid`、`anchor_id`→`locator_invalid`。
  - `close(core)` 重开后 `core.current()` 与 `chosen` 相等、同一 progress 重放返回同一 ack（幂等）；`backup::restore_authorized` 后 restore_epoch 变更，旧票/旧进度/旧选择保存均 `restore_epoch_expired`，`current().revision == 0`。
- `tests::missing_object_result_and_anchor_are_distinct`：删 `loss_report` → `version_unavailable`；删 anchor → `locator_invalid`；原件目录被移走 → `source_unavailable`。**缺结果/缺锚/缺源分错误码**。
- `tests::quarantine_and_retries`：坏 size/sha256/`../bad.srt`/`D:\abs.srt`/`exec` 均拒绝且 `list==[]`；重启后同一 packet 重放返回同一 ack 且 `receipt` 一致；改名冲突 `operation_conflict`；admit 幂等；revoke 后 `ticket_revoked` 且 receipt 不可读。
- `tests::no_receipt_on_failed_cas_publish`：CAS 发布失败时无 receipt、`list==[]`、状态仍 `empty`。
- `tests::parallel_retry_returns_one_durable_receipt`：并发同一 packet 返回同一回执，只 1 条记录；revoke 后 send/receipt 均 `ticket_revoked`。
- `tests::fixed_copy_window_beyond_first_sixty_four_positions`：66 条**同文** cue；`copy` 首批 64 条，`copy-window` 续页 2 条且 `pins[0].locator.cue_index == 64`、`start_ms == 64000`、`quote == first["pins"][0]["quote"]`；越界 ordinal→`locator_invalid`、错误 result digest→`version_unavailable`；重解析后重放相同页。
- `tests::reconcile_acknowledged_material_after_two_restore_points`：两个 restore point 间 reconcile 返回 `absent`/`present` 与真实 target/receipt；错 workspace→`workspace_mismatch`、错 digest→`operation_conflict`；撤销后 `no_active_ticket`。

> 局限：这是**手机隔离交接 Core 路径**（`crates/archeaxis-api/examples/mobile`），不是桌面 `/api/v1/reading-place` + `source_original` 的原位路径；“SRT 同文 #2 经桌面原件目录/工作台继续命中同 source revision/anchor/2500–4500ms”仍需安装态或桌面 API 级测试补证（见 §5）。

### 3.2 `format_location_anchor_api` — ODS V1 单元格在 V2 存在后回原格

`research_preserves_the_exact_ods_cell_and_refuses_odt_or_a_swapped_position`：构造 ODS（`application/vnd.oasis.opendocument.spreadsheet`），两个工作表 `东区`、`西区` 同一单元格值 `6371`；分别以 `{"type":"format_location","job_id":"text-job","attempt":1,"kind":"odf_table_cell","path":"东区/r1c1"}` 与 `"西区/r1c1"` 建锚（均 201）。研究文档引用第 2 个（西区）锚：`research-citation/v1` 绑定 `anchor_id`、`source_sha256`、`read_snapshot_sha256`、`quote:"6371"`、`quote_sha256`、`anchor_position_sha256`。断言：对 ODS 文档创建 201；对 ODT 拒绝；换位/换路径引用被拒；导出 package 保留精确单元格。

同文件其余通过测试：`a_heading_or_paragraph_named_by_the_receipt_is_addressable`、`a_delimited_cell_can_be_narrowed_by_the_column_the_header_named`、`an_ambiguous_path_is_refused_until_the_reported_fields_narrow_it`、`a_location_whose_value_the_projection_does_not_contain_is_refused`、`a_wrong_digest_or_a_superseded_attempt_stops_the_locator`、`typed_jsonl_anchors_require_the_original_scalar_in_the_selected_record`。

> 局限：此测试同 ODS 两表同值、精确格与换位拒绝；**“研究 V1 引文在 V2 存在后仍回 V1 原格”**的显式组合场景未由这一个测试直接覆盖——它由 `document_draft_loop` 的旧版读回与 `format_location_anchor_api` 的精确锚分别覆盖。前端 `readingPlaceOdsCell.test.ts` 另覆盖 V1 pin/check（见 §4.3）。

### 3.3 `evidence_anchors_api` — SRT 时间锚与重开读回

`subtitle_time_anchor_binds_unicode_quote_and_attempt_after_reopen`：真实导入 SRT 原件（`1\n00:00:00,008 --> 00:00:00,080\nvalue\n`），建立 `subtitles` job、写入 `subtitle_request`、成功 transform 与 `loss_report`（`cue` offset_ms=8, duration_ms=72, char_start=3, char_end=6）；引用 Unicode 引文 `值37`，其 SHA-256 作为 checksum。对 position 的五种篡改（`start_ms`、`end_ms`、`attempt`、`result_sha256`、错误 checksum）均 400；合法提交 201 且 `location_status="located"`。重开读回：human 路由的 `subtitle_readback` 中 job attempt=1 / request_id=`subtitle-request` / job_id=`subtitle-job` / input_ref=source_id、loss_report 的 metadata sha256 与内容一致；machine 路由 `subtitle_readback` 被省略（不可读 proof）。直接改 `job_outputs` 的 text 为 `tampered` 后：原 `content` 不变、`subtitle_readback` 变 `null`、新时间锚提交 400（**篡改/损坏输出不冒通过**）。

其余：`time_anchor_binds_actual_receipt_and_preserves_old_attempt`、`epub_locator_requires_exact_receipt_identity_and_retains_old_anchor`、`evidence_anchor_list_projects_persisted_core_rows`、`evidence_anchor_list_surfaces_the_quoted_selection`。

> 局限：此 Core 测试使用单 cue `值37` 验证锚点身份/时间/attempt/hash 绑定，**不是“两条同文选 #2”**；同文 #2 由 §3.1 的 mobile example 与 §4.3 的组件测试证明。

### 3.4 `fixed_material` — 读位保存与材料核对状态机

- `fixed_review_requires_located_independent_sources_and_explicit_transitions`（2/2 通过之一）：初始 `GET reading-place` 为 `status="no_place"`；`PUT reading-place`（expected_revision 0，kind=source，绑定 source_id/source_revision/anchor_id）→ `status="resumable"`，且 locator **无** page 字段；同请求重放 409（CAS）。材料核对：`material-reviews/read` → `unreviewed`；`pending` → `checked` → `confirmed`；独立证据校验拒绝同源/镜像/仅单位近似/错误量纲等（422 `unrelated_evidence`）；未 confirmed 前 `confirmed_for_course=false`；确认后 `locations[0].position` 无 page；读回与写入一致；review 全流程后 `GET reading-place` **与先前保存值完全相等**（核对不覆盖读位）；撤销后三条 OpenMAIC 生成路由全部 409 `MATERIAL_REVIEW_REQUIRED`、`worker_invoked=false`、`model_invoked=false`、`retryable=false`；执行后 `documents` 表仍只有 1 条（未生成）。
- `review_unit_boundaries_allow_numbers_and_chinese_prose`：13 个中文/单位边界样例按预期 422/200 通过。

### 3.5 `canvas_subtitles_job_end_to_end` — 字幕 worker 结构/时间

- `a_subtitle_job_stores_its_cue_structure_with_timings`：真实 `subtitles` worker 处理 `talk.srt` → `state=="succeeded"`；文本含两 cue 文本；receipt 含 `python-worker-subtitles`、`cue-`、`offset_ms`、`duration_ms`。
- `a_subtitle_file_the_worker_cannot_parse_fails_the_job`：坏字幕文件失败，不发布成功。
- 其余：`canvas_and_subtitle_names_select_their_own_routes`、`a_canvas_job_stores_its_node_structure_and_its_edges`、`a_large_canvas_keeps_full_text_and_declared_facts_with_bounded_line_anchors`、`a_canvas_with_optional_empty_arrays_is_accepted_by_the_core`、`a_canvas_with_a_dangling_edge_fails_without_publishing_outputs`。

### 3.6 其他 B02 读回/恢复/坏源断言摘要

- `pdf_locator_api::native_pdf_page_line_revalidates_after_reopen_and_never_rewrites_history`：解析两次均 `status="CURRENT"`、`scope="locator_provenance_only"`，且两次解析前后 `GET anchors` 完全相等；插入后续 attempt 后同一锚 `STALE`，锚列表仍完全相等（历史不清洗）。
- `pdf_locator_api::claimed_page_line_span_result_or_checksum_cannot_substitute_for_native_output`：篡改 `path`/`char_start`/`char_end`/`result_sha256`/`kind`/`attempt` 均拒绝。
- `anchor_resolution_api::missing_and_cross_source_anchor_ids_are_not_resolved`、`worker_locator_is_current_then_stale_on_reparse_and_missing_if_attempt_disappears`、`checksum_tampering_is_rechecked_and_a_revision_change_is_stale`。
- `protected_document_restore::ordinary_restore_keeps_exact_history_and_actor_conflict_contract`：machine 恢复 403；过期 expected_version 409；不存在 restore_version 404；human 恢复产生 V3 且 `editor_json`/`content_sha256` 与 V1 相等，V2 仍可读；重开后 V3 一致。
- `protected_document_restore::tampered_historical_digest_fails_before_write`：篡改 V1 SHA 后恢复 400，当前文档未改、V3 不存在。
- `document_package_api::ordinary_document_package_requires_human_and_imports_once` / `portable_package_honors_explicit_version_after_a_new_draft`：包导入一次；新草稿后仍可显式固定旧版读回。
- `attempts::cancellation_recovery_and_retries_reject_all_late_results`、`attempt_results_survive_reopen_and_replay_without_duplicate_outputs`、`invalid_content_and_injected_commit_failure_leave_zero_partial_outputs`：取消/重试/重启/失败门。
- `f01_quality_roundtrip::f01_unsupported_extension_is_refused_explicitly_and_never_guessed` / `f01_capped_fixture_reports_anchor_loss_and_never_claims_full_coverage`：坏类型拒绝、损失如实。

## 4. B03 课堂/学习/FSRS：运行结果

### 4.1 Rust（A2，真实 Core/worker，隔离合成数据）

| # | run-id | cargo 目标 | passed / failed / ignored | child | 对应能力 / 关键覆盖 |
| --- | --- | --- | --- | --- | --- |
| 1 | `dsh-core-b03-retake-01` | `-p archeaxis-api --test provider_learning_retake` | **1 / 0 / 0** | 0 | **固定课堂 V1 已提交作答 + V2 存在**：`fixed_course_retake_preserves_the_first_answer_and_rejects_cross_version_creation`（见 §4.2） |
| 2 | `dsh-core-b03-generalcourse-01` | `-p archeaxis-api --test contract_general_course` | **8 / 0 / 0** | 0 | 通用课程 worker 真实生成→持久化→重启→拒陈旧渲染；课程目录分页/保留旧史；`generated_course_assessment_and_review_keep_original_versions_after_reopen`；快照作用域/不可变/失败关闭；从知识来源校验 |
| 3 | `dsh-core-b03-learningstate-01` | `-p archeaxis-api --test learning_state_api` | **8 / 0 / 0** | 0 | **`submitted_answer_is_readable_after_core_restart`**；真实 worker 状态写入→重开继续；学习项 due 每项一条；人类/机器状态分离；machine/client 不得写人类状态（403/拒绝） |
| 4 | `dsh-core-b03-schedule-01` | `-p archeaxis-api --test learning_schedule_api` | **3 / 0 / 0** | 0 | FSRS 复用：`card_state_routes_the_review_through_the_reused_fsrs_scheduler`；无 card state → placeholder ladder（明示非 FSRS）；不可用 card state → 记录为 unscheduled |
| 5 | `dsh-core-b03-events-01` | `-p archeaxis-api --test learning_events_api` | **5 / 0 / 0** | 0 | 学习事件幂等/冲突/历史；正确连击增长与重置 |
| 6 | `dsh-core-b03-providerlearning-01` | `-p archeaxis-api --test provider_learning_api` | **2 / 0 / 0** | 0 | `local_attempt_is_real_core_persistence_with_conflicts_and_cancellation`（本地作答真实 Core 持久化、冲突/取消）；`human_question_view_is_redacted_read_only_and_does_not_authorize_a_provider`（题面隐藏答案/只读/不授权 provider） |
| 7 | `dsh-core-b03-workingstate-01` | `-p archeaxis-api --test ui_working_state_api` | **6 / 0 / 0** | 0 | **冷启保目标**：`unbound_teaching_text_survives_core_store_reopen_without_publishing_a_record`、`frozen_preparation_survives_reopen_and_requires_exact_current_document_before_clear`、`human_ui_state_survives_reopen_but_machine_cannot_read_or_replace_it` 等 |
| 8 | `dsh-core-b03-teachingstate-01` | `-p archeaxis-api --test teaching_state_api` | **10 / 0 / 0** | 0 | 完整正式链重放/冲突/重开精确内容；撤回投影子孙、保留历史、阻断子导出；`candidate_text_observation_feedback_reopens_without_delivery_or_mastery`（反馈不伪造交付/掌握）；导出/导入/校验；回执严格字段 |
| 9 | `dsh-core-b03-deeptutorjourney-01` | `-p archeaxis-api --test deeptutor_learning_journey`（`--nocapture`） | **1 / 0 / 0** | 0 | **DeepTutor 课堂到材料日志全链**（真实 Core + 真实 Python workers + 合成回环模型，非真实模型；见 §4.3） |

合计：9 次 cargo run，**44 passed / 0 failed / 0 ignored**（B02 19 次 89 + B03 9 次 44 = 28 次 129）。

### 4.2 `provider_learning_retake` — V1 作答/V2 存在/旧作答保留/跨版本拒绝

源码断言读自 `crates/archeaxis-api/tests/provider_learning_retake.rs`（1/1 passed）：

- 准备真实 `source` 导入 + 文档 V1，再 `document::save(... id, 1, "Different revision.")` 生成 V2（**V2 真实存在**）。
- `openmaic-activity/v1` activity 绑定 V1 pin（document_id/version=1/content_sha256）+ question_id/question_version，key 由 V1 pin + question 的 wire 顺序哈希确定。
- `activity.material` 改成 V2 pin → 422；`question_version` 改成不同值 → 422；在 activity 创建前读 `history` → 404。
- 用 V1 activity 创建 → 201，`created["material_status"]=="historical"`。
- 建两次 attempt `try1`/`try2`：`try1` 提交空白/空数组/空白选项/多选 → 422；`try2` 重放 `try1` 的 event1 → 409；每次合法提交 201，立即同 payload 重放 → 200 且 `duplicate=true`；对已提交 attempt 用 `late` 新 event 再提交 → 409。
- `history`：`activity` 不变、`attempts` 恰 2 条、`attempts[0].result == first`、`attempts[1].result == second`（**旧作答原样保留**）；只读连接读 V1 文档仍与初始 V1 pin 相等且 `source_id`/`source_revision` 未变；`learning_provider_attempts` 中 `state='submitted'` 恰 2 行。

**结论**：固定课堂 V1 上已提交作答保留、V2 存在时回 V1 历史、跨版本创建与迟到提交被拒——在当前源码真实通过（A2）。

### 4.3 `deeptutor_learning_journey` — 真实 Core + 真实 worker + 合成回环模型（不是 A3）

`human_journey_imports_answers_grades_and_replays_after_restart`（1/1 passed，0.95s）：启动本地 loopback HTTP stub 作为合成模型，真实调用 `practice_host_worker.py`/`question_turn_worker.py`/`teaching_feedback_worker.py`/`worker_outline_local_model.py`（`ARCHEAXIS_PYTHON` 指向外部 ci venv）。关键断言：

- 导入题面 → 200；`view["question"]["question"]=="Which option?"`；**无 `correct_answer`、不泄露 `SYNTHETIC_PRIVATE_EXPLANATION`**。
- 生成候选：201；`model_call=="INVOKED"`、`response_origin=="LOCAL_MODEL_UNVERIFIED"`、`answer_secrecy=="not_established"`、`human_review_required==true`、`model==SYNTHETIC_MODEL`、`calls==1`（**合成模型调用 1 次，不是真实模型**）。
- 作答 `attempt` 201；未评分前 pending view 404；`graded` 201 且 `provider_correct==true`、`independent_mastery=="not_established"`、不泄露 private explanation。
- 复习提交后读回 `reference_answer=="B"`、`explanation=="SYNTHETIC_PRIVATE_EXPLANATION"`、`independent_mastery=="not_established"`。
- 教学反馈：`model_call=="NOT_INVOKED"`、`response_origin=="DONOR_RULES_UNVERIFIED"`、`status=="UPDATED"`、`independent_mastery=="not_established"`。
- 重启后 `history` attempts[0].state=="submitted"；冷读 review 与重启前 `reviewed` 完全相等；重放提交 `duplicate==true` 且 `provider_correct==true`；question turn / teaching feedback 重放 `worker_invoked==false`，返回同一 document id、`candidate_document_status=="current"`。

**边界**：模型是合成 loopback stub，仅证明真实 Core/worker 编排与持久化，不得表述为真实模型或真实掌握。

### 4.4 B03 前端组件层（A1/A2 合成，非真实 Core）

`dsh-core-b0203-frontend-focused-01`（Vitest 2.1.9，7 files / **42 passed**，child exit 0）：

- `minimax_flash/readingPlaceOdsCell.test.ts` 8：`loads the exact job and loss report for the pinned cell`、`rejects the same value on another sheet, a duplicate or contradictory coordinates`、`restores the reader from the original value and refuses a mismatched checksum`、`checks the receipt digest even when the cell and quote match`、`rejects a valid receipt for another format` 等（**ODS 旧格 pin 与同值异表/篡改拒绝**）。
- `minimax_flash/readingPlaceLocator.test.ts` 6：精确 sheet/C14 坐标、unverified 拒绝、u32 越界拒绝、要求 job identity/attempt、canonical line 取页、歧义拒绝。
- `CoreReadingPlace.test.ts` 8：显式精确 CAS + 独立 GET 读位；冲突不重放陈旧写；拒绝保留旧记录并忽略迟到旧 scope 响应；错误 scope/额外 locator key/无 checksum 的 UTF-8 span/伪空状态拒绝。
- `subtitleLocation.test.ts` 7：`keeps identical Unicode quotes in separate time slots`、`rejects stale attempt or detached original instead of matching quote text`（**同文分时槽**）。
- `SubtitleCitationCreate.test.tsx` 3：`requires a preview and creates only the explicitly chosen same-text time once`、拒绝绑定其它 revision 的抽取、切换原件后不发 pending create。
- `WorkbenchDocuments.test.tsx` 3：同名文档保持不同 ID、分页揭示真实文档、`shows ODS coordinates without parsing the sheet name or rounding invalid columns`。
- `OpenMaicCourseV2Panel.test.tsx` 7：**`restores the explicit fixed-course position on cold reopen and reads the original quiz attempt`**、`records a version-bound answer and reads it again after remount without replay`、`keeps an unconfirmed quiz answer protected, retries exactly, and restores the same input after a cold mount`、`plays a positioned text slide followed by quiz feedback without a Core write`、`offers explicit original custody for unsupported inputs without creating a candidate`、`only uses the explicitly selected original ID to submit/cancel`。

`dsh-core-b0203-frontend-broader-01`（**107 passed**，child exit 1，2 个套件加载失败）：

- `OpenMaicSceneReader.test.tsx` 86 通过，含 `reader classroom filters by material without loading bodies and resumes the saved historical lesson`、`makes the exact source available even when a generated slide still points to the current version`、`reads the exact projected version and reports newer material without rebinding`、`keeps a learner answer prevents changing scenes and publishes unsaved-work protection`、`does not reset a known position to the first step when its document disappears`、`a failed position read does not block the lesson or trap read-only navigation`、`preserves unknown position writes and only clears them on exact readback`。
- `DeepTutorLearningPanel.test.tsx` 21 通过，含 `continues from a learning record only with the pinned material, goal and workspace`、`merges an explicitly selected classroom prompt into the existing draft and reopens the same material journal`、`retains the study goal after confirmed disabled generation and waits for the next explicit attempt`。
- `CanonicalLibrarySpace.test.tsx`、`LearningPracticeJourney.test.tsx`：**0 test，套件加载失败**（见 §5.1）。

`dsh-core-b02-frontend-readingplace-01`（**47 passed**，child exit 1，2 个套件加载失败）：

- `OrbitReading.test.tsx` 33 通过，含 `opens only the fixed original when the saved locator is unavailable`、`does not announce exact resume for a PDF line the renderer cannot display`、`discards a late read across a restore and never suggests first import during validation`、`does not advertise a first import while Core presence is unknown`、`shows the next action before optional help without inventing a saved place`、`distinguishes recent-materials loading and confirmed empty without claiming first-run`、`reports an unconfirmed workspace as unavailable and never invents an empty library`。
- `UiFirstWorkspace.test.tsx` 14 通过，含 `resumes only an explicitly chosen saved location on the matching original`、`only routes a confirmed empty library to first import`、`retains a revision and paragraph independently of original-file membership`、`SIMULATED: a refused Core read remains unavailable and retries instead of displaying an empty workspace`。
- `KnowledgeCoursePanel.test.tsx`、`LibraryRefresh.test.tsx`：**0 test，套件加载失败**（见 §5.1）。

## 5. Pytest 补充（B03 FSRS、MCP 工具面、历史探针守卫、SRT/课件合同）

| run-id | 目标 | 结果 | child | 说明 |
| --- | --- | --- | --- | --- |
| `dsh-core-b03-mcp-01` | `tests/test_mcp_surface.py tests/test_mcp_probe_paths.py -q` | **19 passed** | 0 | 应 lead 追加：MCP 有限工具面/越权工具名拒绝；0.47s |
| `dsh-core-b03-installedprobe-guards-01` | `tests/workflow/test_v3_consumer_native_probe.py -q` | **77 passed** | 0 | 含 `test_installed_classroom_checks_fixed_learning_state_without_replaying_writes`、`test_installed_quiz_to_study_goal_requires_the_same_saved_journal`、`test_restored_history_reads_both_real_answer_bindings_and_evaluations`。**注意**：这些是对 `scripts/probes/aaos_installed_*.py` 断言逻辑的合成守卫（`SimpleNamespace` 假 UI + 假回执），**不是装态实跑**（A1/A2 合成守卫）；文档自述 “Simulated evidence only” |
| `dsh-core-b02-srt-lesson-01` | `tests/workers/test_srt_time_validation.py tests/workers/test_subtitle_precision.py tests/test_lesson_contract.py tests/test_courseware_v1.py -q` | **51 passed** | 0 | SRT 时间解析边界/零时长/长小时/尾随位置数据/不静默截断；分数精度；lesson v1 / courseware v1 往返与 provenance 边界 |
| `dsh-core-b03-fsrs-python-01` | `tests/test_learning_scheduler.py tests/test_learning_kernel_v1.py tests/test_learning_event_store.py tests/test_learning_loop_e2e.py -q` | **16 passed** | 0 | py-fsrs v6 调度器（新卡/Good 离期/Again relearning/多轮 stability>0）、学习回执幂等/重复源锚拒绝、事件幂等/冲突、闭环 e2e。**非 task-3 的 writer 隔离/并发测试**（那些归 task-3），本条只证既有 FSRS 学习逻辑 |

pytest 合计：4 次 run，**163 passed**。

## 6. 并发脏工作树与 `INVALIDATED` 说明

- 本轮所有 `dev.py` run 的 `artifacts/execution.json`：`status="INVALIDATED"`、`exit_code=3`、`source_consistent=false`；运行开始时与结束时 `source_patch_sha256` 不一致。原因是 teammate 的并发修改（task-1 mobile、task-2 `capabilities.rs`、task-3 FSRS/doc、task-4 supply chain、task-5 benchmark 等）落在同一检出。
- **子命令真实退出码**（`child_exit_code`）：35 个 run 中 **33 个为 0**，2 个为 1（`dsh-core-b0203-frontend-broader-01`、`dsh-core-b02-frontend-readingplace-01`，都是 Vitest 缺模块加载失败，见 §7.1）。所有 Rust/pytest run 的测试输出均为 `test result: ok` 或 `N passed`，**未见 failed/ignored/skip**。
- 因此本文件所有“passed”均指**该 run 当时源码/缓存编译产物下测试断言通过**；它**不是**固定 commit/tree 的最终验收，也不构成提交/推送/发布授权。**lead 需在集成交付状态上重跑选定测试**（建议至少重跑 §2 #1 `--example mobile`、§2 #2 `format_location_anchor_api`、§2 #9 `fixed_material`、§2 #10 `protected_document_restore`、§3.1 所列、§4.2 `provider_learning_retake`、§4.1 #2/#3/#9）。
- 运行中观察到的并发改动（`git status --short`，仅供 lead 对照，不是本报告修改）：`crates/archeaxis-api/src/capabilities.rs`、`crates/archeaxis-api/src/runtime/mod.rs`、`crates/archeaxis-api/tests/contract_machine_retest.rs`、`crates/archeaxis-api/tests/contract_review_cost.rs`、`crates/archeaxis-domain/src/lib.rs`、`docs/architecture/CURRENT_ARCHITECTURE.md`、`docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`、`mobile/DOT-20261221.md`、`mobile/README.md`、`mobile/package.json`、`mobile/server.mjs`、`tests/maintenance/test_contract_verification_map.py`，以及 task-1/2/3/4/5 新文件。

## 7. 未验证 / 剩余差距（必须如实带出）

### 7.1 前端 node_modules 缺 `@radix-ui/react-select`（真实阻断，影响 4 个套件）

- `frontend/package.json` 已声明 `"@radix-ui/react-select": "2.3.8"`，`package-lock.json` 也含该包；但当前 `frontend/node_modules/@radix-ui/` 下**没有 `react-select` 目录**（有 `react-dialog`/`react-tabs` 等）。
- 加载失败信息：`Error: Failed to resolve import "@radix-ui/react-select" from "frontend/src/design-system/AaosSelect.tsx"`。
- 受影响、**未能运行（0 test，不是断言失败）**的 4 个套件：`src/__tests__/CanonicalLibrarySpace.test.tsx`、`src/__tests__/LearningPracticeJourney.test.tsx`、`src/__tests__/KnowledgeCoursePanel.test.tsx`、`src/__tests__/LibraryRefresh.test.tsx`。其中 `CanonicalLibrarySpace` 的 SRT 原始顺序/毫秒/固定读回、`LearningPracticeJourney` 的固定对象学习链、`KnowledgeCoursePanel` 的课程读取/收据、`LibraryRefresh` 的读位刷新均缺本轮组件层读数。
- 现场已有候选安装副本（只读查到）：`.project-local\dot-ui-0045\r447-verify\frontend\node_modules\@radix-ui\react-select`。是否用它/重新 `npm ci` 刷新 `frontend/node_modules`，由 lead 决定；**本任务未改共享 node_modules**。
- 该缺口也可能影响 `frontend-types`/`frontend-build` 等后续门禁（未在本任务运行前端构建）。

### 7.2 历史 A4 四路径安装态：UNVERIFIED

- 任务包所述 `91d1521f` 固定候选不在本仓对象库（`git cat-file -t 91d1521f` → `Not a valid object name`）；无对应可执行探针。
- 当前仓库的 `scripts/probes/aaos_installed_srt.py`（工作台/原件目录两路命中 SRT 同文 #2、anchor、2500–4500ms）、`scripts/probes/aaos_installed_ods.py`（研究 V1 `西区/r1c1` `石英🌎`、V2 不串）、`scripts/probes/aaos_installed_study.py`（课堂 V1→学伴目标→journal）需要**正式安装的 Tauri/WebView2 宿主 + WebDriver 探针框架**（真实 UI 与截图），本轮未运行；它们的 pytest 守卫（§5）不能替代安装态。
- 因此：“原件目录和工作台继续两路都命中 SRT 同文第 2 条 + 同 source revision + anchor + 2500–4500ms”“ODS 研究 V1 当前、V2 不串”“课堂 V1 历史四路径固定原文且旧作答/step=1 冷启保留”的**原始 A4 结论本轮 UNVERIFIED**；本轮只给出其机制在 Core/worker（A2）与组件层（A1/A2 合成）的通过证据。

### 7.3 “四路径回原材料与答案”无法一一对号

- 当前源码中未找到名为“四路径”的测试/合同；任务包 `00` 第 10 行仅在历史回执里提“四条通过”，第 61 行提“四个历史路径”。当前可对应的分散覆盖：`provider_learning_retake`（V1 旧作答/V2 存在）、`contract_general_course`（课程/评估/复习旧版重开）、`protected_document_restore`（`scene_position`/`imported_course_position` 专用状态防覆盖）、`deeptutor_learning_journey`（作答/评分/重放）、`ui_working_state_api`（目标/草稿冷启）与 `OpenMaicSceneReader`/`OpenMaicCourseV2Panel`（课堂位置/冷启/旧作答/历史课件）。**无法把四条具体历史路径逐条签为已跑通**；需历史探针定义或安装态重跑才能对齐。

### 7.4 其他未执行项

- **真实 7/30 日延迟学习与真实 FSRS 间隔**：未执行（不能以模拟 7 日冒教育效果）；只运行了 FSRS 调度器/学习逻辑单测，非真实时间跨度。
- **真实模型**：未调用；`deeptutor_learning_journey` 是 loopback 合成模型（`calls==1`、`response_origin=LOCAL_MODEL_UNVERIFIED`，非 A3）。
- **B01 权限/CAS/迁移**：按分工由 task-2（capability fail-closed）/task-3（FSRS writer 隔离）覆盖，本任务未重复其 Rust 权限测试；仅以既有 `protected_document_restore`/`state_identity_restart`/`document_draft_loop`/`document_package_api`/`attempts` 抽查读回、版本与失败门。
- **B07 手机非视觉协议**（`node mobile/check-protocol.mjs`、`check-lifecycle.mjs`）：归 task-1，本任务未重复运行。
- **F07/F08（GraphRAG/大图）与 F02/F09/F19（方法/Rubric、仿真、静态外部呈现）**：任务矩阵标为“建议交叉”，本轮无对应用例，不能声称这些未来能力已验；本轮 B03 证据只覆盖当前人类学习闭环。
- **权限/支付/外部服务/真实库**：本任务全部使用 `tempfile` 隔离库、真实 release Core/worker 与合成数据，未写正式库、未联网、未调用付费服务、未动其他 worktree。

## 8. 产物与复跑指引

- 本报告：`workspace/intake/20261225-dsh-backend/B02-B03-EVIDENCE.md`
- 机器可读 run 汇总：`workspace/intake/20261225-dsh-backend/evidence/b02-b03-run-summary.json`（35 个 run 的 run-id/args/dev_exit/child_exit/status/source_patch_sha256 前后/summary/run_log）
- 本轮日志副本：`workspace/intake/20261225-dsh-backend/evidence/dsh-core-*.log`（34 个）与 `evidence/b02-ods-format-location.log`（第一个 ODS run）
- 权威回执：`.project-local/runs/be268a2d33/<run-id>/artifacts/execution.json` 与 `logs/execution.log`
- 复跑：按 §1 模板；建议 lead 在集成 commit 后至少重跑 ——
  ```powershell
  cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --example mobile
  cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test format_location_anchor_api
  cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test fixed_material
  cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test protected_document_restore
  cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test provider_learning_retake
  cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test contract_general_course
  cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test learning_state_api
  cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test ui_working_state_api
  cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test deeptutor_learning_journey
  ```
  （完整命令见 §1 与 `b02-b03-run-summary.json` 的 `args`；pytest/Vitest 命令见 §1 模板与 §5/§4.4。）
