# AAOS 后端与集成交付（2026-12-29 · 独立工作树）

> 本文件是任务 B 的后端/数据与集成交付记录，不是发布许可，不替代唯一执行记录的主线验收。
> 仅处理 AAOS；未修改 `frontend/` 或任务 A 工作树，未改主题/布局/导航/版本号，未晋升 `main`、未删远端 refs、未发版。

## 1. 源码身份与隔离

| 项 | 实值 |
| --- | --- |
| 远端开发权威基线 | `integration/aaos-current@348edf5fad6a219dd1829f081c17957fac5f37b7`，tree `b48c46fee5c31a431c2080631d19a3c0f0ea37f7` |
| 旧冻结主线 | `main` / `release/aaos-authority-20261226` 同为 `d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0`（未移动） |
| 历史归档 | `archive/aaos-history@2c5f671140bedc082eccd9690ee48155f0d61d60`（三父：`7087a94e`、`01f0418b`、`7dcae29f`） |
| 任务 B 独立分支/工作树 | `work/aaos-backend-qualification`，目录 `D:/All projects/aaos-backend-qualification`；与任务 A 的 `.project-local/worktrees/ui-a`（`work/aaos-frontend-polish`）完全隔离 |
| 任务 B 首轮 P15 提交 | `66c8a4dad7ba50aeae9c0e12a3078ba77251520f`，tree `971f8015656f86c8a9b286fb2edb4a3e1820e317` |
| 任务 B 后续提交链（均已普通推送） | `f41ee041`（文档绑定）→ `4f526114`（file_lock/stager/mock 等）→ `d99d8183` → `9b0a2c0d`（CI `52349534494` 受测提交）→ `d5137d98` → `7da8eee0` → `b76cf935`（linked worktree `.project-local` 边界）→ `5db9ab60`（探针诊断回执 + ASR 体下载 300s 预算，tree `df46f79e5edf9a7c9d9a77e863bef80ee1f1765a`）→ `900fd45586e3a19010ac7ccbee87ccf5b79da695`（环境注册表 WinError 448 fail-closed 等，tree `f35d14f3c54b58eb1841a56ff509e9e58bc2234c`） |
| 任务 B 最终全量测试绑定提交 | `900fd45586e3a19010ac7ccbee87ccf5b79da695`，tree `f35d14f3c54b58eb1841a56ff509e9e58bc2234c`（启动前 `git status --porcelain` 为空，`WORKTREE_CLEAN`；本交付文档后续提交仅改本 `.md` 文件，代码与测试子树哈希不变） |
| 任务 A 最新本地状态（只读观察，未合流） | `work/aaos-frontend-polish` 本地 HEAD `5d61e301516e061f0bde55c2626a0a2074c779ae`（2026-12-29 08:43 +0800，`test(ui): assert receipt reads never enumerate processing sources`），工作树干净（`GIT_OPTIONAL_LOCKS=0` 只读核实），远端 `work/aaos-frontend-polish` 仍未推送；A 未声明完成，本任务未做 A/B 合流 |
| 本地主检出 | `04a62f50982fafba31c1ac7c94a2bf6bb1de76ad`（相对远端 `origin/integration/aaos-current@348edf5f` 落后 33、领先 0，是其纯祖先，且已被远端 `integration/aaos-current` 与 `archive/aaos-history` 包含；未写入任何源文件，无需回退） |

## 2. 业务对账结果（登记 ≠ 实现）

生成器：`scripts/maintenance/generate_backend_reconciliation.py`（无参数重新生成；`--check` 在内存生成后与磁盘原始 UTF-8 字节比对、不一致即非零退出且绝不覆盖文件）。
产物：[535 行逐条 CSV](AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv) · [对账摘要](AAOS-BACKEND-CAPABILITY-RECONCILIATION.md) · [接口合同](AAOS-BACKEND-INTERFACE-CONTRACT.md) · [A 接线交付说明](AAOS-BACKEND-A-WIRING-HANDOFF.md) · [A 接线机器合同 JSON](AAOS-BACKEND-A-WIRING-HANDOFF.json)。回归测试：`tests/maintenance/test_backend_reconciliation.py`。

| 后端判定（互斥，合计 535） | 条数 | 含义 | A 三桶归类 |
| --- | ---: | --- | --- |
| 已实现（接口就绪，叶级未核） | 235 | 页级 Core 命令与真实路由命中；不等于叶级运行资格 | 真实后端已接通（接口就绪，叶级未核） |
| 部分（互通方向登记） | 185 | 历史 37 平台×5 方向目录；基线 104 PARTIAL / 81 NOT_EXECUTED；overlay 3 受限 roundtrip（非 PASS）/ 101 PARTIAL_HISTORICAL / 81 NOT_EXECUTED | 需接线（互通方向受限，页级命令不等于互通能力） |
| 未接入（能力族未实现） | 69 | `config/capability-map.v1.json` 中 **6 个** `not_implemented` 族（`CAP-0070/0080/0100/0130/0150/0160`） | 仅预留 |
| 未来扩展（未接入） | 26 | F01–F26，`PLANNED_NOT_INTEGRATED`，无自有 Core 操作；**已含于 535 内，不重复相加** | 仅预留 |
| 未接入（研究登记） | 20 | 调研补充，仅研究来源 | 仅预留 |

A 三桶互斥合计：`235 + 185 + 115 = 535`（「仅预留」= 69+26+20=115）。权威 ID 总数为 **535 个唯一值**，不能写成「535+26=561」。

独立口径（不与 535 混算）：169 个规范 Core 操作（`packages/contracts/v1/core-command.schema.json`）+ 1 个桥枚举附加项 `workspace_restore_preview`（`POST /api/v2/workspace/restore/preview`，专用调用为 `invoke("workspace_restore_preview", { backupId, expectedSha256 })`）= 170 个桥操作（全部逐操作 method+path 经符号求值与 `crates/` 路由核对命中）；`crates/` 共 174 条不同路由路径（195 个唯一 `method+path` 组合）；Tauri `generate_handler!` 注册 22 个原生命令（`core_command` 统一桥 + 21 个专用命令）；16 个能力族由 `config/capability-map.v1.json` 自动计算为 **5 core_native、5 worker_backed、6 not_implemented**（旧文误写 8/5/5 已更正，不提升能力状态）+ 18 条声明 worker 路由；页级列出的 Core 命令 **94/169** 命中真实路由；535 条 `leaf_runtime_qualified=false` 全部保持。169 个规范操作中 97 个在 `core.ts` 有前端响应断言，其余 72 个直返 `response.body`（已在接线交付 JSON 中逐条列出）。

**任务 A 契约**：A 任务书中的 `executeCoreCommand(operation, payload)` 对应 `frontend/src/api/core.ts` 的真实导出 **`coreCommand(operation, payload)`**（`executeCoreCommand` 为同模块未导出内部函数，由 `coreCommand` 转调，底层 `invoke("core_command", { request: { operation, payload } })`）；169 个规范操作不得直连 URL、绕过 JSON Schema、自造操作名或为 F01–F26 渲染可执行按钮。接口变更先记录并通知合流负责人，共享同一合同版本。

## 3. 四库本地存储与缓存策略

- 资料库（`materials`）：原件按固定字节 + SHA-256 存 CAS，`SourceRecord`/`ImportBatch`、锚点 `(source_id, source_revision, 页/段/字幕时间/单元格)` 存 SQLite；导入不强制全部转换或事实核验。
- 学习库（`learning`）：学习项、课程/课堂/课件、练习、卡片、复习、记忆事件与历史绑定固定原件版本；人教 AI / AI 教人均可选，不强制课程链。
- 研究库（`research`）：研究问题、V1/V2 差异、双独立证据、疑点确认/保留/撤销、固定引用回跳；「已打开 ≠ 已核对」，结果按用户选择转 AI 知识。
- AI库（`ai`）：授权范围、真实召回上下文、AI 资产、纠错/复测任务与结果、模型配置；采纳与外发需显式授权且可撤回。
- 我的资源（虚拟）：`personal_resources_query/preview/organize` 跨四库统一索引，以 `PersonalResourcePin{kind,id,revision}` + `workspace_id + restore_epoch` 绑定，权限在分页/计数前生效；不复制原件、不设第五物理库、不重复计数。
- 写入者：Rust Core 是唯一 SQLite/CAS 写入者；Python worker 仅产出候选，校验后原子提交。
- 缓存/临时解析/模型下载/构建产物/工程日志：统一走 `.project-local/` 与 `scripts/runtime/dev.py`（`storage_owner` 为 Git common 项目根，`source_owner` 为真实工作树），容量预算与增长复核保留，不自动删除用户资料、密钥、有效本地项目及工作树。

## 4. 本轮真实后端修复（非报告）

Windows 本机全量 pytest 收集阶段暴露外部工具链路径含不受信任装入点（`WinError 448`），`Path.is_file()` 抛出 `OSError` 导致 3 个测试模块收集中断、OCR/媒体适配器导入即崩溃。真实根因：候选路径探测未把不可遍历装入点当作「不可用候选」。修复：

| 文件 | 改动 |
| --- | --- |
| `app/ingestion/ocr_adapter.py` | `_resolve_tesseract()` 与 `configure_tesseract().valid_tessdata()` 捕获 `OSError`，跳过不可遍历候选继续探测；仍 fail-closed，不伪造 OCR 成功 |
| `app/ingestion/media_adapter.py` | `_resolve_ffmpeg()` 同样捕获 `OSError`，跳过不可遍历候选 |
| `shared/adapter_fixtures.py` | `_resolve_ffmpeg_tool()` 与 `_tesseract_available()` 同样容错 |
| `tests/test_ocr_adapter_config.py` | 新增 2 项回归：WinError 448 候选被跳过后正确解析可用二进制；不受信任 TESSDATA_PREFIX 不崩溃 |

**P15 能力禁用/恢复真实验证修复（CI `52330162705` / job `161867758982`）**：

| 文件 | 改动 |
| --- | --- |
| `scripts/probes/aaos01_grouped_owner_loop.py` | `RESOURCE_SETTINGS_OBSERVATION` 改为通过真实 Radix `button[role='tab']` 的 `aria-controls` 定位唯一 `role='tabpanel'`，再核该面板内唯一可见 `section[aria-label='工作区能力设置与连接']` 与唯一可用「刷新工作区能力设置」按钮；收集面板内 `[role='alert']` 作错误归属。`open_resource_settings` 在正确面板已选中且可见时不强制展开侧轨；仅未选中/面板不可见时用真实 `.sideglass-dock-toggle[aria-expanded=...]` 展开、点击 tab、再恢复侧轨。`capability_refusal_recovery` 刷新按钮改为新文案，禁用按钮按 `panel_id` 作用域定位。禁用/持久化/拒绝/零自动执行/固定请求ID/重试/重启/原件与 Core 读回断言全部保留 |
| `tests/test_grouped_native_owner_probe.py` | mock 改为真实 Radix tab/aria-controls/panel 结构；新增 `test_simulated_p15_radix_panel_state_and_error_attribution`：折叠侧轨且正确 panel 已选中（0 次 toggle）、未选中时真实 toggle+tab+恢复、展开态、7 组反面（缺失/错配 panel、隐藏 panel、重复 tab/panel/settings/refresh）、面板外错误与重复按钮不误认；并修复旧 mock 对 `restored_reader` 诊断控件与 `click_selector` 签名的漂移 |
| `tests/test_grouped_import_disclosures.py` | 同步更新 21 组 P15 观察正反例（含折叠侧轨选中 tab 不可见的正例） |

**全量 pytest 红项修复（第 2 批，提交 `4f526114`）**：

| 文件 | 改动与根因 |
| --- | --- |
| `scripts/runtime/dev.py` | `file_lock` 在 Windows 上多个进程首次同时创建共享锁文件时会瞬时 `PermissionError`/`FileExistsError`；改为有界重试（最长 30s）后，`test_cas_same_key_concurrent_registration_keeps_one_atomic_index` 连续 20/20 PASS，并发 `cas-put` 不再崩溃 |
| `scripts/release/stage_backend_runtime.py` | `main()` 在 `args.out.exists()` 前先 `reject_reparse(args.out)`，避免链接/不受信任装入点输出路径抛出原始 `OSError`，改为结构化 `linked` 拒绝 |
| `tests/dom_harness.py`、`tests/test_native_probe_focus_and_dom.py` | HTML 评估环境补 `location`；探针 mock 按当前状态回填 `location.hash`，使真实探针确认流程断言可执行 |
| `tests/test_probe_identity_regression.py` | 学习诊断/阅读器诊断 mock 同步当前探针的 `.diagnostic-center`、`data-diagnostic-label`、`click_selector(reason)` 与关闭控件；保留原身份/负例断言 |
| `tests/test_axr060_completion_audit.py` | 将 `docs/current/AAOS-P23-COMPONENT-REVIEW.csv` 与组件采用 CSV 同列，掩码已核对外部上游 commit pin；非上游 SHA 仍全部要求真实对象 |
| `tests/test_handshake_contract_probe.py` | linked worktree 下工作区位于 `storage_owner/.project-local/runs`，按 `dev.owners(REPO)[0]` 解析；保留 6 段路径断言 |
| `README.md`、`docs/current/AAOS-CAPABILITY-INTERFACE-MAP.csv` | 恢复历史发布不构成完成声明的必需语句；按当前前端源码重新生成能力接口 CSV（新增 `personal_resources_*` 与组件发现） |
| `shared/approved_paths.py` | `ApprovedRoots` 对无法解析的 reparse/untrusted mount point 返回结构化 `ApprovedRootsError`（fail-closed），不再泄漏原始 `OSError`；`test_rejects_windows_junction_escape_when_supported` 通过 |
| `scripts/release/runtime_growth.py` | Windows 448 下隐式解释器根 junction 通过 `os.readlink` 取单一目标并仍经 `safe()` 校验；`test_implicit_interpreter_alias_is_bound_once_and_recorded` 与 `test_implicit_alias_does_not_approve_a_redirected_child` 通过，其他链接路径仍拒绝 |

**全量 pytest 与原生旅程红项修复（第 3 批，提交 `b76cf935`、`5db9ab60`、`900fd455`）**：

| 文件 | 改动与根因 |
| --- | --- |
| `scripts/probes/aaos01_grouped_owner_loop.py` | CI `52349534494` 证实 P15 面板打开/禁用/重启持久化已在真实 Windows 通过，但其后第 3116 行仍定位旧 `<details><summary>上次处理请求详情</summary>` 失败。核对当前 `JobContent.tsx`（只读）：`执行请求已冻结：`、`最新任务 ` 与折叠 `<details>` 均已不存在，未受理阶段为 `FrozenCapabilityRecovery` 的 `RawReceiptButton label="未受理请求与能力记录"`（`payload={proof, attempt}`），重启恢复 attempt 后为 `RawReceiptButton label="上次处理请求详情"`（`payload={request_id, job_id, deadline_ms}`）。探针新增 `open_conversion_receipt`：核唯一可见 `button[@data-diagnostic-label=...]`，点击后经真实 `.diagnostic-center` 选中项 `<pre>` 读回脱敏 JSON，并用关闭按钮关闭诊断。`proof` 校验 `schema="archeaxis.job-admission-refusal/v1"`、`code="AAK-CAP-001"`、`admission_state="NOT_ADMITTED"`、`request_consumed/active_execution/enabled` 均 False、`same_request_retry_allowed=True`、`capability="text.extract"`、`input_ref`/`kind` 匹配，`request_id` 匹配 `read_run_*`、`budget` 精确等于 `{"deadline_ms":60000,"split":false,"words":false}`（因 `safeDiagnosticDetails` 隐去 `attempt.body`，预算改由同回执 `proof.budget` 读取并与 Core pending job journal `entry["body"]` 逐字比对）；重启恢复后核 receipt 精确等于 `{request_id, job_id, deadline_ms:60000}`。冻结段消失条件同步改为检查 `已保留本次处理请求；` 提示消失。全部原 `source_jobs` 无新作业、未受理状态、Core journal、重启静默不执行、零自动执行、固定预算单次重试、正文/质量/transform 与重启读回断言原样保留 |
| `tests/test_grouped_native_owner_probe.py`、`tests/test_grouped_reader_reference_projection.py` | mock 同步当前 `RawReceiptButton` 与诊断控制台 DOM，用 jsdom 跑真实探针 JS 与 XPath `count()` 断言（含 `location.hash` 回填）；新增 `test_refusal_and_restored_receipts_must_bind_same_request_and_budget` 正反例（错误 NOT_ADMITTED proof、预算不符、attempt request_id 不符、重启恢复 receipt 被篡改、重复回执按钮全部拒绝）；保留 `autoexecute`/`wrong_retry`/`wrong_budget`/`restart_execute`/`changed_journal` 原负例断言。阅读器引用 mock 同步 `系统与诊断` 展开、`data-diagnostic-label` 与诊断关闭按钮 |
| `scripts/ci/prepare_common_asr.py`、`tests/test_prepare_common_asr.py` | CI `desktop-fast`（`52349534494`）在第 33 步超时取消的根因：`response.read()` 对慢速 trickle 流无总读体墙钟预算，在 `ssl.recv_into` 阻塞约 16.5 分钟直到 30 分钟 job timeout。补 `DOWNLOAD_BODY_DEADLINE_SECONDS=300` 单调时钟墙钟检查（`BODY_READ_CHUNK=256KiB` 的 `response.read`），超时抛 `TimeoutError`；严格遵守 `test_pinned_http.py` 既有契约（不重开连接、不覆盖、保留部分字节供取证、由 `receipt.json ok=False` 门控资格），同时保留原字节预算、SHA-256/git-blob pin 与主机白名单校验。另含 `b76cf935` 的 linked worktree `storage_owner/.project-local` 合法根支持（纯路径解析 `.git` 文件，不调用 subprocess） |
| `scripts/workflow/environment_registry.py`、`scripts/environment/build_external_resources_index.py` | `_inside`/`sibling_root` 的 `.resolve()` 与 `_external_path`/`_declared_relative`/`required_environment`/`_probe_path_exists` 的 `is_file()/is_dir()` 原先遇 `WinError 448` 直接抛未捕获 `OSError`，违背 `_external_path` docstring「不可解析保持 None 让调用方记录缺口」契约。新增与 `tool_paths._present` 一致的 `_present` 容错与 `OSError→None`（fail-closed 拒绝，绝不遍历不可信挂载点）；`_probe_path_exists` 区分真正越界（仍报 `declaration left the root`）与根内不可信挂载点（记入 `checked` `exists=False` 与 `missing`）；builder `resolve` 对 WinError 448 返回 `(候选路径, False)` 而非退出码 1 崩溃。未改写已提交的 `config/environment/external-resources-index.json` 去掩盖本沙箱差异 |
| `tests/workflow/test_record_archive_recovery.py` | fixture `archive_tmp` 原硬编码要求 `TEMP` 在 `<worktree>/.project-local`；linked worktree 下 launcher 将 `TEMP` 置于 `storage_owner/.project-local`。改为接受 source/storage owner 两者的 `.project-local` 之一且仍严格断言 `temp_root` 为其非自身后代，保留 Windows MAX_PATH 约束 |
| `scripts/maintenance/generate_backend_reconciliation.py` | 三处 `write_text` 补 `newline="\n"`（CSV 已 `lineterminator="\n"`），消除 Windows 重新生成时产生 CRLF 的漂移 |

**真实 Core 本地联调（使用既有预编译 release Core，非当前源码重建）**：
- Core 二进制副本 SHA-256 `5d977363f4f6766c2125a2a8072552e129a7b30d60638012c74db69487edbb57`（取自共享 `.project-local/build/cargo/release/archeaxis-api.exe`，构建时间 2026-12-28 10:03，早于 `348edf5f`，`build_binding` 未核；仅作本地真实协议/持久化补充证据，不冒充当前源码云端资格）。
- `core_release_lifecycle_probe.py`：**PASS_SYNTHETIC_LIFECYCLE**（冷启动、`/system/version` 200、错误 session 409、machine token 403、正常关机 202/exit0、重启读回一致）。
- 真实 ODS/SRT 固定定位 + 研究 V1/V2/V3 + 冲突/非法引文拒绝 + 两次重启读回：**ok=true，44 HTTP 步**；ODS 双表等值定位 `西区/r2c2`，SRT 重复字幕按 cue-index 与时间绑定，错误 cue 配对 400；证据 `.project-local/qa/format-journey.json`。
- 真实 P23 高规模：首轮 **800 份混合原件 + 2200 份派生文档 = 3000 项**（30 页）通过；复测 **1000 份混合原件 + 3000 份派生文档 = 4000 项**（40 页）通过，`unique_pins` 与总数一致、无重复无遗漏，封面/分类/搜索、预览、404/409/403、收藏与集合保存、重启后分页与固定字节读回全部通过；证据 `.project-local/qa/scale-journey-full.json` 与 `.project-local/qa/scale-journey-1000-3000.json`。
- 真实七角色 Core HTTP 旅程（`scripts/ci/seven_role_backend_journey.py`，脚本内置合成 fixture，非真实工人/真人验收）：**PASS_BACKEND_SYNTHETIC_WITH_GAPS**，student/industry/expert/scholar/engineer/designer 六角色 PASS_BACKEND_SYNTHETIC，scientist 为 PASS_BACKEND_SYNTHETIC_WITH_GAPS，**28 个重启探针**通过；首轮因未提供 `ARCHEAXIS_PYTHON` 导致 FSRS scheduler fail-closed（正确记录 `schedule_authority=unavailable`、不伪造间隔），设置 `ARCHEAXIS_PYTHON` 与 `ARCHEAXIS_SCHEDULER_WORKER` 后通过。证据 `.project-local/qa/seven-role-receipt.json`。

定向验证（SIMULATED DOM，真实探针 JS + jsdom，非浏览器/原生；不冒充安装版原生通过）：
- 本轮修复全部相关文件干净整批复跑（退出码 **0**，`195 passed, 301 subtests passed in 551.75s`，JUnit `.project-local/qa/verified-cluster-final.xml`）：
  - `tests/test_grouped_native_owner_probe.py` → **90 passed**（含新增收据正反例与全部原 P15/重试/重启负例）；
  - `tests/test_grouped_import_disclosures.py` → **5 passed**；`tests/test_grouped_reader_reference_projection.py` → **4 passed**；`tests/test_probe_identity_regression.py` → **53 passed**；
  - `tests/test_prepare_common_asr.py` + `tests/test_pinned_http.py` → **38 passed**（0.77s 单项记录另核）；
  - `tests/workflow/test_record_archive_recovery.py` + `tests/workflow/test_capability_requirements_manifest.py` → **5 passed**。
- `tests/test_ocr_adapter_config.py tests/test_axw023b_f_adapters.py tests/test_ocr_failure_paths.py` → **32 passed**；
- SRT/ODS/CSV/XLSX 定位定向：`tests/workers/test_subtitle_precision.py test_srt_time_validation.py test_csv_cell_locations.py test_xlsx_cell_locations.py` → **49 passed**；
- `tests/workflow/test_environment_registry.py` 除宿主 tesseract WinError 448 真实探针不可用那一项外（含 `test_the_index_is_written_with_lf_on_every_host` 与 2 个新 WinError 448 注入单测）→ 定向通过；`tests/test_grouped_native_owner_probe.py` 等全部探针测试亦包含在上方全量第 2 轮中全绿。
- CI 等价 ruff（`E9,F63,F7,F82`）、`check_path_conventions.py`、`check_repository_conventions.py`（工作树 LF）、`check_document_authority.py`、`generate_capability_interface_docs.py --check`、`generate_backend_reconciliation.py --check` → 全部 PASS（文档权威门禁输出：输入哈希 7 已核、4 外部/私有 UNVERIFIED；166 外部兼容回执 UNVERIFIED，不推断等价）。

## 5. 真实测试、CI 与 Windows 实证

### 5.1 最新完整 CI（实读 GH API，非转述）

`52330162705`（`integration/aaos-current@348edf5f`，已终态 FAIL；**12 项独立成功、2 项独立失败、4 项跳过，另聚合门失败**）：
- PASS 12：`gateplan`、`lint`、`format-targeted`、`wheel-smoke`、`workers-vnext`、`rust-vnext`、`desktop-build`、`desktop-fast`、`browser-smoke`、`contracts-vnext`、`green-candidate-vnext`、`desktop-vnext`。
- FAIL 2：
  1. `test (3.12)`：唯一失败为 `pillow 13.0.0 / CVE-2026-137940` 的 `pip-audit 2.10.1 --strict`。按 Owner 决定保留正式 FAIL 记录，不关闭/降格扫描、不降级到受影响旧版本、不假称发行通过；官方修复待 13.1.0 验证。
  2. `installer-lifecycle`：实际安装版 WebDriver 分组旅程第 3 组在 `capability_refusal_recovery` → `open_resource_settings` 超时；原始失败回执在 artifact `18067701470` 的 `runs/fd2a08c715/webdriver-de0a5b5dbd4c/tmp/journey/receipt.json`（`ok=false`，`source_consistent=true`，前两组 `ok=true`；`traceback` 指向 `aaos01_grouped_owner_loop.py:3042`）。根因：P15 真实可见区域已由 `接入来源与运行设置` 改为「工作区能力设置与连接」，刷新按钮为「刷新工作区能力设置」，且折叠左轨隐藏了 Radix tab 触发器，旧探针只按 `visible(tab)` 与旧文案定位。本轮已按真实契约修复探针与对应 mock（详见第 4 节），不修改前端与默认侧栏，不启动重复云 CI；保留原失败回执。
- SKIP 4：`windows-runtime-smoke`、`migration-targeted`、`security-targeted`、`py-compat`。
- 上一轮 `52322687704`（`82e0bb67`）：12 PASS、3 FAIL（同名 `test (3.12)`、`installer-lifecycle`、`a0-gates`），原负证保留。

`52349534494`（B 分支 `work/aaos-backend-qualification@9b0a2c0d`，手动 `workflow_dispatch force_full=true`，已终态 FAIL；实读 GH API jobs 与原始日志/artifact）：
- **合计：16 项独立 PASS、3 项独立 FAIL、1 项 CANCELLED**（`a0-gates` 为上述 `ci-verdict` 聚合裁决门之一；本 run 的聚合门 `a0-gates` 计入 3 个 FAIL 内，总计 20 个 job 全有终态，无 SKIPPED）。
- PASS 16：`gateplan`、`lint`、`security-targeted`、`migration-targeted`、`contracts-vnext`、`py-compat (3.13)`、`format-targeted`、`desktop-vnext`、`wheel-smoke`、`desktop-build`、`windows-runtime-smoke`、`py-compat (3.11)`、`browser-smoke`、`green-candidate-vnext`、`rust-vnext`、`workers-vnext`。
- FAIL 3：
  1. `test (3.12)`（job `161914519755`）：仅 `pillow 13.0.0 / CVE-2026-137940` 在 `pip-audit 2.10.1 --strict` 阶段失败（日志 `.project-local/qa/ci-52349534494-test.log`）。注意口径：`pip-audit` 在 `test` 作业内 pytest **之前**运行，因此该作业的云端 pytest 阶段**未进入**（非 pytest 失败数）；`security-targeted` PASS 是因为它只运行 `pytest tests/test_approved_paths.py`（Linux 路径边界测试），不含 pip-audit。按 Owner 决定保留 Pillow 正式红，不关闭/降格扫描、不降级旧版。
  2. `installer-lifecycle`（job `161938698749`）：artifact `18075484024`（下载副本 `.project-local/qa/ci-artifact/installed-native-journey-9b0a.zip`）中第一、第二原生旅程回执 `ok=true`；第三组旅程失败回执（`webdriver-738339de8f9c/tmp/journey/receipt.json`，`ok=false`）的 traceback 指向 `aaos01_grouped_owner_loop.py:3116` 旧 `<details>` 选择器——证明 P15 面板定位、刷新、禁用 `text.extract` 与重启持久化读回已全部在真实安装版通过，卡点位于其后的旧详情控件。已在本分支 `5db9ab60` 修复（见第 4 节），尚未在真实 Windows 安装版重跑验证，且因在第 3116 行中断，其后的 `distill`、P15 撤回、升级/卸载/重装/数据恢复段均**未执行**，不冒充 PASS。
  3. `a0-gates`（job `161942224758`）：聚合门 `Validate required gates against GatePlan (ci-verdict)` 失败，日志明确为 `REQUIRED gate 'py-primary' is 'failure' (must be success)`（`TEST_RESULT: failure` 由 Pillow pip-audit 引起），并列出 `DESKTOP_FAST_RESULT: cancelled`、`INSTALLER_RESULT: failure`；属聚合结果传导，非独立新业务根因。
- CANCELLED 1：`desktop-fast`（job `161914520107`）：`ci.yml` 配置 `timeout-minutes: 30`，17:40:55 启动、18:11:09 以 `cancelled` 结束。前 32 步（含 canonical Windows shell 测试、Office/XLSX/PPTX、备份恢复、普通保存、工作日志重启、common light OCR 与中英文扫描 OCR、内容策略等）全部 PASS；第 33 步 `prepare_common_asr.py` 从 17:54:10 起在 `response.read(1024*1024)` → `ssl.recv_into` 阻塞约 16.5 分钟（慢速 trickle 流无总读体超时），18:10:56 被 job 超时取消并打 `KeyboardInterrupt`。本轮 `5db9ab60` 已加 300s 读体墙钟预算修复，`test_prepare_common_asr.py` + `test_pinned_http.py` 38 项全过；下轮同版 Windows CI 仍须实测该步骤在 30 分钟内完成。
- 上一轮 `52330162705` 的 `desktop-fast` 曾以 20m33s PASS；本轮 `desktop-fast` 取消属于外部 CDN 传输停滞触发的超时边界缺陷，不是测试断言被放宽。修复后仍须云端实证。

### 5.2 本机验证边界

- Python 3.12.13（`pytest 9.1.1`）：早期全量曾中止于 71%（仅作历史局部运行，不作 PASS 依据）；本轮已在干净提交上完成**两轮跑到终态的全量 `pytest tests/`**（见下表），不删断言、不放宽阈值、不绕过 Windows 安全限制。
- 本机 Python 调用方式（重要可复现说明）：`ci-venv`/`venv312`/`venv313` 的 `Scripts/python.exe` 是 uv trampoline，因软链接目标解析报 `entity not found (os error 2)` 无法启动；且 `ci-venv` 不含 `markdown_it`（直接用 base Python 会导致 33 个 exchange 模块收集失败）。两轮终态全量均使用项目独立运行时 `D:\All projects\ArcheAxis-Knowledge-OS\.project-local\rt\runtime\python.exe`（自带 `markdown_it`，Python 3.12.13），经脚本将 `ci-venv` 的 `Lib/site-packages` **追加**到 `sys.path` 末尾（不改动任何虚拟环境目录），仅设置 `AAOS_PROBE_SOURCE_REPO='D:\All projects\ArcheAxis-Knowledge-OS'`（供 jsdom）与 UTF-8 环境变量，**未导出** `TESSERACT_CMD`/`TESSDATA_PREFIX`/`FFMPEG_CMD`/PATH 覆盖，未加 worktree `--basetemp`。正式运行前 `--collect-only` 实测 **10,799 tests collected，0 收集错误，exit 0**。

| 轮次 | 精确提交 / tree / 启动状态 | 终态计数与耗时 | 退出码与证据文件（Git 忽略的 `.project-local/qa/` 本地回执） |
| --- | --- | --- | --- |
| 终态第 1 轮 | `5db9ab60144c30ebff7940f9a4ba59295431807c` / `df46f79e5edf9a7c9d9a77e863bef80ee1f1765a` / `WORKTREE_CLEAN` | **10,198 passed、20 failed、566 skipped、15 errors、665 subtests passed、15 warnings**，2390.55s | `PYTEST_EXIT=1`；日志 `pytest-final-clean.log`、JUnit `pytest-final-clean.xml`、退出码 `pytest-final-clean.exit`、绑定文件 `pytest-final-clean.meta` |
| 终态第 2 轮（最终同源） | `900fd45586e3a19010ac7ccbee87ccf5b79da695` / `f35d14f3c54b58eb1841a56ff509e9e58bc2234c` / `WORKTREE_CLEAN` | **10,202 passed、19 failed、566 skipped、14 errors、665 subtests passed、15 warnings**，2529.60s | `PYTEST_EXIT=1`；日志 `pytest-final-900fd455.log`、JUnit `pytest-final-900fd455.xml`、退出码 `pytest-final-900fd455.exit`、绑定文件 `pytest-final-900fd455.meta` |

- 第 1→2 轮差异说明：`test_capability_requirements_manifest.py::test_the_manifest_is_the_one_the_registry_consumes`、`test_external_resources_index.py::test_the_index_is_written_with_lf_on_every_host` 两个失败及 `test_record_archive_recovery.py` 一个 ERROR 在第 2 轮全量中转绿；其余差异为第 2 轮新出现的 `test_project_storage.py` CAS `st_nlink` 项（D: 卷 `st_nlink` 不降导致，见下表分类）。P15 面板/诊断回执探针测试、阅读器引用/恢复 mock 测试、OpenMAIC/DeepTutor/WeKnora 适配与合同测试、SRT/ODS 定位测试在两轮全量中**全部通过（0 红）**。

**最终全量第 2 轮（`900fd455`）19 个 FAILED 与 14 个 ERROR 逐项分类（无一项归因含糊、无一删除/放宽）：**

| 类别 | 数量 | 精确测试 ID | 已核根因与处理 |
| --- | ---: | --- | --- |
| 环境/权限受限（沙箱禁止 `reg.exe`） | 2 | `tests/runtime-paths/test_frontend_router.py::test_official_msvc_discovers_sdk_despite_broken_inherited_path[long]`、`[missing-system32]` | `scripts/runtime/frontend.py:134` 报 `declared MSVC initialization lacks SDK kernel32.lib`：MSVC 已安装但 `vcvars64.bat`/`reg.exe` SDK 发现被沙箱安全策略拦截（运行 stderr 有明确 `PROGRAM BLOCKED BY SECURITY POLICY ... reg.exe` 提示，规则禁止绕过）。Rust/MSVC 在免费云 CI `windows-2022` 验证（`rust-vnext` 在 CI 已 PASS）。 |
| 宿主外部工具 `scoop` `current` junction WinError 448 / shim 目标不可达 | 7 | `tests/test_media_extractor.py::test_extract_audio_track_creates_asr_ready_wav_with_real_ffmpeg`、`test_extract_video_keyframes_reports_verified_png_dimensions`；`tests/workers/test_bulk_media.py::MediaToolchainBulkTests::test_ffmpeg_and_ffprobe_are_available`、`test_short_silent_wav_is_generated_and_has_expected_duration`；`tests/workers/test_ocr_profile.py::OCRProfileTests::test_real_tesseract_with_public_profile_and_generated_image`；`tests/workers/test_windowed_extract.py::test_real_windows_are_cut_and_cues_land_on_the_recording_timeline`、`test_a_second_invocation_resumes_and_does_not_decode_again` | 清单 `capability-requirements.yaml` 对 ffmpeg/tesseract/python 只声明 `scoop/apps/.../current/...` 单一路径；该路径在沙箱为不可遍历装入点（`is_file()/is_dir()` 抛 WinError 448，shim 子进程退出码 1 报 `Could not create process with command '"...\ffmpeg\current\bin\ffmpeg.exe"'`）。不绕过 Windows 安全策略；非 junction 版本目录（ffmpeg 8.1.2、tesseract 5.5.0.20241111）在提供正确路径时实测可运行真实工具。 |
| 宿主文件系统（D: 卷）硬链接 `st_nlink` 在 `unlink` 后不递减 | 2 | `tests/test_project_storage.py::test_cas_put_get_verify_atomic_index_and_corruption_detection`；`tests/test_runtime_growth.py::test_core_pair_role_rejects_unqualified_links[foreign-pair]` | 最小复现确凿：同一脚本在 C: Temp `os.link`/`unlink` 后 `st_nlink` 为 `2→1`，在 D: `.project-local/runs` 下 5/5 次为 `2`（`unlink` 后 50ms 仍为 2；`foreign-pair` 为 3）。CAS `_verify_blob` 的 `st_nlink != 1` 与 `core_identity` 的 `st_nlink != 2` 是防外部硬链接别名与精确 Cargo 对的安全门，**坚决保留不改**；两者按宿主文件系统限制如实记红。 |
| 沙箱内新建 junction 读取目标文件返回 `Errno 22` | 1 | `tests/test_storage_report_link_measurement.py::test_links_are_reported_with_their_target_so_shared_bytes_have_one_owner` | fixture 用 `cmd /c mklink /J` 创建 junction 成功，`report.links_under` 正确枚举出该链接（断言 `len(links)==1` 已通过），但通过 junction 路径读 `big.js` 时沙箱/宿主返回 `OSError: [Errno 22]`；同文件另 3 个链接/硬链接测量测试均 PASS。属宿主 junction 读取限制。 |
| 宿主工具不可达导致真实重测与已提交索引/探针断言不符 | 5 | `tests/workflow/test_environment_registry.py::test_the_real_manifest_reports_no_probe_failure_and_no_silent_substitution`；`tests/workflow/test_external_resources_index.py::test_declared_paths_resolve_on_this_host`、`test_a_green_index_cannot_certify_a_row_that_does_not_answer_again`、`test_the_index_and_the_runtime_resolver_agree_about_every_declared_path`、`test_the_index_and_the_runtime_agree_about_required_process_env` | 本批已修好「注册表遇 WinError 448 直接崩溃退出」的代码缺陷（builder 现在能完整产出 LF 报告）。剩余红是诚实业务断言：本沙箱内 `tesseract`/`tesseract-languages`/`python` 声明路径不可达，重测得 `unavailable`/`missing`，与此前在健康宿主生成的已提交 `external-resources-index.json` 中 `RESULT_VERIFIED`/`exists=true`/`TESSDATA_PREFIX` 不一致。未篡改已提交索引或测试断言去伪造一致。 |
| 共享根布局历史残留（已清理并定向复验通过） | 1 | `tests/workflow/test_workspace_layout_contract.py::test_no_run_directory_sits_at_the_wrong_depth` | 全量测量到 `runs/` 根存在 `lnk-ctjdhg15`（内含 1 个 1 字节文件 `a`）。核查 mtime 为当日 02:24（早于两轮全量启动 03:58/04:42），且全仓无测试在 `runs` 根调用 `mkdtemp`，系此前一次手动链接测试的遗留垃圾目录。已核实内容后用非递归 `unlink`/`rmdir` 清除该单一目录；立即重跑该测试**通过**。 |
| 共享根存储容量超既有预算（预存状态，需 Owner 决策） | 1 | `tests/workflow/test_workspace_layout_contract.py::test_growth_budgets_are_recorded_and_respected` | 共享主根 `build/`、`runs/` 超过 `config/runtime-storage-governance.json` 预算。测试文本本身声明「exceeding a budget needs a decision, not an automatic delete」；按规则不自动删除共享构建/运行证据，记为 Owner 容量决策待办。 |
| 历史本地源字节缺失的按设计 fail-closed（ERROR at setup） | 14（ERROR） | `tests/workflow/test_h01_source_trace.py` 模块全部 14 项（`test_real_input_source_preservation_and_96_22_270_coverage`、`test_missing_historical_locator_cannot_hide_270_coverage`、`test_duplicate_namespace_locator_fails`、`test_original96_row_hash_tamper_fails`、`test_invented_target_or_erased_disposition_fails`、`test_missing_original_page_row_fails`、`test_missing_or_false_pass_child_fails`、`test_invented_independent_lexical_match_fails`、`test_source_container_hash_tamper_fails`、`test_97_table_never_claims_all_original_bodies_or_public_artifacts`、`test_wrong_current_authority_or_progress_db_fails`、`test_source_root_cannot_widen_project_boundary`、`test_retirement_never_exempts_a_missing_input`、`test_strict_check_requires_even_retired_outputs`） | 全部在同一个 module fixture `current_sources` 失败。`SOURCE-REGISTER.json` 登记的 `original96.file` 指向 `D:\All projects\ArcheAxis-Knowledge-OS\.project-local\task-runtime\aaos-task-planning-20261009\sources\...\04_需求与能力保留矩阵.csv`：在 B linked worktree 下不在 `scope` 子路径内；即使用主根 `validate` 验证，也实测抛 `FileNotFoundError`（该历史解包目录已不存在）。测试文件首行 docstring 明确规定「Missing local registered source bytes fail collection/setup honestly; this gate is not an automatically enabled cloud-CI gate」，云端 CI 中按 `CI` 环境跳过。未放宽 `safe_path` 的 `relative_to` 边界，保留 14 项 ERROR 诚实记录。 |

- 计数自洽：2 + 7 + 2 + 1 + 5 + 1 + 1 = **19 failed**，另 **14 errors**，合计 33 个非 PASS 项；其余 **10,202 passed、566 skipped**（跳过项主要为平台/可选引擎/云端标记分支）。第 1 轮多出的 `lnk-ctjdhg15` 之外的 3 个修复项均已逐一定向+全量双重确认转绿。
- Rust 本机 `cargo test -p archeaxis-domain` 受阻：外部工具链 `D:/All projects/OS External Configuration/10-toolchains/msvc` 中存在 `cl.exe`/`vcvars64.bat`，但沙箱安全策略禁止 `reg.exe`，导致 `libsqlite3-sys` bundled sqlite3 编译无法完成；未绕过该限制，以云端 `rust-vnext` PASS 为当前 Rust 证据，本机未验项如实保留。
- 外部工具链限制：`OS External Configuration/.../scoop/apps/.../current` 为不可遍历装入点（`WinError 448`）；本地测试通过 `PATH`/`TESSERACT_CMD`/`TESSDATA_PREFIX` 指向非 junction 版本目录（ffmpeg 8.1.2、tesseract 5.5.0.20241111、tessdata 4.1.0）运行通过，未修改系统安装。
- 边界区分：云端 `rust-vnext`/`workers-vnext`/`contracts-vnext`/`desktop-fast` 是真实 CI；`browser-smoke` 与视觉矩阵为合成 Core/浏览器，不是原生或真机；安装版仅完成构建与部分旅程，未通过完整安装/升级/卸载/冷启动/数据恢复门。

### 5.3 模型纠错真实结果

- 27B 早期纠错 0/6 的原证据保留，未改假分、未伪造模型响应。后续在显式 worker 配置（独立 27B 实例、96 思考 tokens、256 生成 tokens、2 分钟限）下，原题 6/6、全新五成员 ZIP 独立样本 10/10 正常回读；此前另有 `qwen3.8-27b` 在 120 s 预算下 119 s 请求超时（503）的真实容量事实。结论仅限对应冻结样本与配置，不宣称泛化、学习增益或正式模型绑定。
- 本轮实际本地模型验证（LM Studio 127.0.0.1:1234，Core `/api/v1/machine/answers`，`--structured` JSON Schema）：`qwen3.5-4b` 在冻结 rubric 的 original / abstention / transfer 三问全部正确（`finish_reason=stop`，`format_validation=VALID`，实际约 0.61/0.17/0.34s），质量判定 `NO_FAILURE_OBSERVED`，未制造纠错；原件、知识接纳、授权与机器不可自审边界均经真实 Core 执行。原始回执位于共享 `.project-local/runs/1335d7f72e/2ebd2baa8343/artifacts/colearning-real-model/aa891c7225b743a3ae4de60e5c295db1/receipt.json`。
- `qwen3.8-27b`（IQ4_XS 14.25GB，25% GPU 卸载、2048 context）同一冻结 rubric 实测：三问 JSON 全部正确（`finish_reason=stop`，`format_validation=VALID`，7.7 / 4.7 / 6.69s），质量判定 `NO_FAILURE_OBSERVED`，未触发纠错路径；原 0/6 历史记录保留，不互相覆盖。回执在共享 `.project-local/runs/1335d7f72e/a83b70aa15bd/artifacts/colearning-real-model/166c5d06326447469cfb101513622663/receipt.json`。
- 真实拒绝/失败语义（同一预编译 Core，`.project-local/qa/refusal-run/refusal-receipt.json`）：机器 principal 调知识审核 403（`machine principal cannot perform human review actions`，不泄露原文）；无有效 context grant 调 `/machine/answers` 422，无授权不发起模型调用；缺授权字段的请求同样 422。本轮未新增外部调用、未改默认模型绑定。

## 6. 依赖、兼容与未来接入真实范围

- 候选模型/OCR（本轮只登记，不下载、不切换）：PaddleOCR-VL-1.8（0.9B）列为专业 OCR 独立适配候选；Qwen4-35B-A3B 列为深入模型新候选，当前 8GB 显存需混合运行，未下载大文件、未替换现有 27B；现有向量检索继续固定 `text-embedding-qwen3-embedding-0.6b` 1024 维身份，未授权不重建/切换维数。本机环境实测：RTX 5060 8151 MiB、RAM 64GB、D 盘约 177GB 可用。
- `Pillow 13.0.0` 安全问题仅内部可信开发/测试风险许可；正式扫描 FAIL 保留。
- OpenMAIC v1.3.0（对官方 v1.7.1）、DeepTutor v1.7.1（对官方 v1.7.7）仅局部模块/适配器复用，未整包复制、未完整融合；83 项组件采用登记中完整融合 0；132 条研究记录含重复来源；185 互通方向 104 PARTIAL / 81 NOT_EXECUTED；26 未来槽全 `PLANNED_NOT_INTEGRATED`。

## 7. 仓库治理、恢复路径与三分支收口

- B 工作树受控文件已全部提交并普通推送 `origin/work/aaos-backend-qualification`（非 force），`git status --porcelain` 干净；`.project-local/qa` 与 `task-runtime` 为 Git 忽略的运行证据，不提交；未复制用户资料、密钥或大体积构建产物。已用非递归方式清理本轮全量测试定位出的 B 本地 `runs/lnk-ctjdhg15` 单一手动测试残留（1 个 1 字节文件），未删除任何用户资料、构建共享库或运行账本。
- 远端 **15 个分支 + 5 个标签**（本轮 `git fetch origin` 与 `git ls-remote` 后逐项 `git merge-base --is-ancestor` 实核）：

| 引用 | 提交（完整或前缀） | 是否 `archive/aaos-history@2c5f6711` 祖先 | 是否 `integration/aaos-current@348edf5f` 祖先 |
| --- | --- | --- | --- |
| `main`、`release/aaos-authority-20261226` | `d484b3c975b5` | 是 | 是 |
| `codex/aaos-unified-20261226-handoff` | `3b7ce9bc8699` | 是 | 是 |
| `dot/aaos-frontend-20261227` | `52da48567a61` | 是 | 是 |
| `fix/aaos-backend-20261227` | `31defbdfc5ca` | 是 | 是 |
| `fix/aaos-recovery-20261227` | `88593db3d849` | 是 | 是 |
| `handoff/aaos-frontend-20261227` | `318643c01a62` | 是 | 是 |
| `work/aaos-dsh-backend-20261225` | `afbfb9e07feb` | 是 | 否（已入归档，开发分支可按授权收口） |
| `work/aaos-governance-20261226` | `a986936afc0d` | 是 | 是 |
| `work/aaos-governance-merge-preview-20261226` | `0c23b37714fc` | 是 | 是 |
| `work/aaos-p23-scale-20261228` | `7dcae29f0ef4` | 是（含单读快照重放规模诊断，未进产品） | 否（已入归档） |
| `archive/aaos-history` | `2c5f671140be` | 自身 | 否 |
| `integration/aaos-current` | `348edf5fad6a` | 否（唯一开发权威） | 自身 |
| `work/aaos-backend-qualification`（任务 B 开发分支） | 见第 1 节最新推送提交（实核时 `5db9ab60` / `900fd455`） | 否（活跃 B 开发分支，收口前须先合流或保全） | 否 |
| `dot/aaos-visual-evidence-20261228` | `ab181a3ac14ce28146f331277b906dce76d93e34` | **否（有 38 个独有提交未入归档）** | **否** |

5 个标签（`archive-local-retirement-20261226`、`authority-aaos-20261226`、`frontend-handoff-20261227`、`history-archive`、`integration-current`）经解引用后的提交目标全部为 `archive/aaos-history` 祖先。
**`dot/aaos-visual-evidence-20261228@ab181a3ac14ce28146f331277b906dce76d93e34` 未入归档**：`git log 2c5f6711..ab181a3a` 实测 **38 个提交**（时间跨度 2026-12-28 15:40:10 至 21:42:14 +0800，尖端 `ab181a3a` 为 `Run identical formal browser job independently while full CI completes...`）。退役该分支前必须先把 `ab181a3a` 纳入 `archive/aaos-history` 祖先集合，且**不得把诊断源码并入现行产品树**。
- `dot` 独有尖端的**不改归档产品树**保全方案（仅提案，本次未执行）：用双亲合并提交把 `ab181a3a` 挂为 `archive` 第二父、tree 取原归档 tree，使归档分支文件内容零变化而历史 100% 可恢复：
  `TREE=$(git rev-parse 2c5f671140bedc082eccd9690ee48155f0d61d60^{tree})`；`NEW=$(git commit-tree "$TREE" -p 2c5f671140bedc082eccd9690ee48155f0d61d60 -p ab181a3ac14ce28146f331277b906dce76d93e34 -m "archive: preserve dot visual evidence tip ancestry without changing archive tree")`；在独立工作树检出 `NEW` 核验 `git rev-parse NEW^{tree} == TREE` 且 `git merge-base --is-ancestor ab181a3a NEW` 后，仅在 Owner 授权下正常快进推送 `archive/aaos-history`（非 force），随后复核 `dot/...` 引用可安全退役。切勿用普通 merge 把 `dot` 诊断文件合进归档根树。
- 三分支收口顺序（本次均未执行不可逆操作）：① 完成任务 A + B 独立分支交付与同版联合验收（含 Pillow 官方修复、installer-lifecycle 全部旅程、模型与真机边界）；② 授权后按上述方式将 `dot` 尖端追加至 `archive/aaos-history`（或先合入 B 开发分支并合流 A 后再把 `integration` 快照纳入归档）并复核全部 refs/标签/资产可达；③ 取得 Owner 对主线晋升与旧分支删除的明确授权后，将验收通过的 `integration/aaos-current` 正常推进/合入 `main`，按审批清单退役旧分支；④ 独立从云端重新检出并验证恢复，最后仅清理已证可恢复的本地缓存/构建。全程禁止 force push、覆盖 main、未授权删除远端 refs、改版本号或发版。
- 恢复路径：现行源码按 `origin/integration/aaos-current@348edf5f` 检出（本地主仓 `integration/aaos-current` 分支引用停在纯祖先 `04a62f50`，可用 `git checkout origin/integration/aaos-current` 或快进本地引用对齐，本次未动主仓分支）；任务 B 后端修复按 `origin/work/aaos-backend-qualification` 精确 SHA/tree 检出；历史分支与标签按 `archive/aaos-history@2c5f6711` 及 `dot/aaos-visual-evidence-20261228@ab181a3a` 精确 SHA 恢复；本机真实用户库/凭据不随源码检出恢复或删除。

## 8. 仍未完成的正式主线门禁

1. **Pillow 13.0.0 安全门**：官方稳定修复（待验证 13.1.0 等正式版）与 `pip-audit` 复验；当前正式扫描 FAIL 必须保留，内部测试风险许可不等于发布许可。
2. **`installer-lifecycle` 真实 Windows 终态与安装生命周期**：P15 禁用/持久化已在 `52349534494` 真实安装版通过；其后的收据按钮定位已在 `5db9ab60` 按当前真实 UI 修好并通过 jsdom mock 正反例，**仍缺同版修复后的真实 Windows 安装版旅程 PASS**，以及因中途失败尚未走到的 `distill`、P15 撤回、安装/启动/关闭/冷启动/升级/保留数据卸载/重装与数据恢复段。此外 `desktop-fast` 新加的 300s ASR 体下载预算须在下一轮云端 CI 实测确认能在 30 分钟上限内完成。
3. **535 叶级运行资格与端到端验收**：535 条 `leaf_runtime_qualified` 仍全为 False；本机预编译 Core 上的 1000 原件+3000 派生、SRT/ODS 重启读回、V1/V2/V3 研究、4B/27B 模型 NO_FAILURE_OBSERVED 证据须在当前源码同版 Rust Core 上重跑确认；真实模型纠错泛化、实体手机、Rive/OpenDesign 与 Owner 最终视觉签收仍未完成。
4. **A/B 合流与联合验收**：任务 A（`work/aaos-frontend-polish@919a16c6`）仍在本地迭代且有未提交前端改动、未推远端、未声明完成。待 A 完成后，由合流负责人在独立合流工作树整合双方精确 SHA/tree，核对文件所有权冲突、169 接口合同与 23 页/能力映射、双主题，再跑同源前后端全套测试与**一次协调好的免费云 CI**（避免重复单独 dispatch 互相取消）。
5. **本机与云端的边界记录**：本机全量 pytest 终态非全绿（19 failed / 14 errors），已全部逐项归类为上述沙箱 `reg.exe` 禁令、`scoop current` WinError 448、D: 卷 `st_nlink` 不降、junction `Errno 22`、共享根超预算、历史源字节缺失与已清理的 1 个残留目录；需在正常 Windows 云 runner（无 WinError 448、非黑名单 `reg.exe`）完成全量 pytest 终态验证。共享根 `build/`、`runs/` 超既有预算需 Owner 容量复核决定，不自动删除。
6. **Owner 明确主线授权**：`main` 退役/晋升、旧远端分支删除、`archive/aaos-history` 追加推送、版本号与发布，均须取得最新明确授权及全部正式门禁通过。
