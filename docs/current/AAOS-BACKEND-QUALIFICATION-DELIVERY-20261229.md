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
| 任务 B 后端与 P15 探针修复提交 | `66c8a4dad7ba50aeae9c0e12a3078ba77251520f`，tree `971f8015656f86c8a9b286fb2edb4a3e1820e317`（已推送开发分支；未开 PR、未启动重复云 CI） |
| 本地主检出 | `04a62f50`（落后远端 33 提交，无本地领先提交），未写入任何源文件 |

## 2. 业务对账结果（登记 ≠ 实现）

生成器：`scripts/maintenance/generate_backend_reconciliation.py --check`（可重复、可核验）。
产物：[535 行逐条 CSV](AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv) · [对账摘要](AAOS-BACKEND-CAPABILITY-RECONCILIATION.md) · [接口合同](AAOS-BACKEND-INTERFACE-CONTRACT.md)。

| 后端判定 | 条数 | 含义 |
| --- | ---: | --- |
| 已实现（接口就绪，叶级未核） | 235 | 能力族已实现且页级 Core 命令与真实路由命中；不等于叶级运行资格 |
| 部分（互通方向登记） | 185 | 历史 37 平台×5 方向目录；104 PARTIAL / 81 NOT_EXECUTED |
| 未接入（能力族未实现） | 69 | `config/capability-map.v1.json` 中 5 个 `not_implemented` 族 |
| 未来扩展（未接入） | 26 | F01–F26，`PLANNED_NOT_INTEGRATED`，无 Core 操作 |
| 未接入（研究登记） | 20 | 调研补充，仅研究来源 |

独立口径（不与 535 混算）：169 个规范 Core 操作（`packages/contracts/v1/core-command.schema.json`）+ 1 个原生专用命令 `workspace_restore_preview`（`invoke("workspace_restore_preview")`，`POST /api/v2/workspace/restore/preview`）+ 174 条 Rust 路由 + 16 个能力族（8 core_native、5 worker_backed、5 not_implemented）+ 18 条声明 worker 路由；页级列出的 91 个不同 Core 命令 100% 命中真实路由；535 条 `leaf_runtime_qualified=false` 全部保持。

**任务 A 契约**：统一通过 `executeCoreCommand(operation, payload)` 调用 169 个规范操作；不得直连 URL、绕过 JSON Schema、自造操作名或为 F01–F26 渲染可执行按钮。接口变更先记录并通知合流负责人，共享同一合同版本。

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

**真实 Core 本地联调（使用既有预编译 release Core，非当前源码重建）**：
- Core 二进制副本 SHA-256 `5d977363f4f6766c2125a2a8072552e129a7b30d60638012c74db69487edbb57`（取自共享 `.project-local/build/cargo/release/archeaxis-api.exe`，构建时间 2026-12-28 10:03，早于 `348edf5f`，`build_binding` 未核；仅作本地真实协议/持久化补充证据，不冒充当前源码云端资格）。
- `core_release_lifecycle_probe.py`：**PASS_SYNTHETIC_LIFECYCLE**（冷启动、`/system/version` 200、错误 session 409、machine token 403、正常关机 202/exit0、重启读回一致）。
- 真实 ODS/SRT 固定定位 + 研究 V1/V2/V3 + 冲突/非法引文拒绝 + 两次重启读回：**ok=true，44 HTTP 步**；ODS 双表等值定位 `西区/r2c2`，SRT 重复字幕按 cue-index 与时间绑定，错误 cue 配对 400；证据 `.project-local/qa/format-journey.json`。
- 真实 P23 高规模：首轮 **800 份混合原件 + 2200 份派生文档 = 3000 项**（30 页）通过；复测 **1000 份混合原件 + 3000 份派生文档 = 4000 项**（40 页）通过，`unique_pins` 与总数一致、无重复无遗漏，封面/分类/搜索、预览、404/409/403、收藏与集合保存、重启后分页与固定字节读回全部通过；证据 `.project-local/qa/scale-journey-full.json` 与 `.project-local/qa/scale-journey-1000-3000.json`。
- 真实七角色 Core HTTP 旅程（`scripts/ci/seven_role_backend_journey.py`，脚本内置合成 fixture，非真实工人/真人验收）：**PASS_BACKEND_SYNTHETIC_WITH_GAPS**，student/industry/expert/scholar/engineer/designer 六角色 PASS_BACKEND_SYNTHETIC，scientist 为 PASS_BACKEND_SYNTHETIC_WITH_GAPS，**28 个重启探针**通过；首轮因未提供 `ARCHEAXIS_PYTHON` 导致 FSRS scheduler fail-closed（正确记录 `schedule_authority=unavailable`、不伪造间隔），设置 `ARCHEAXIS_PYTHON` 与 `ARCHEAXIS_SCHEDULER_WORKER` 后通过。证据 `.project-local/qa/seven-role-receipt.json`。

定向验证（SIMULATED DOM，真实探针 JS + jsdom，非浏览器/原生）：
- `tests/test_grouped_native_owner_probe.py` → **89 passed, 244 subtests passed**；
- `tests/test_grouped_import_disclosures.py` → **5 passed, 34 subtests passed**；
- `tests/test_ocr_adapter_config.py tests/test_axw023b_f_adapters.py tests/test_ocr_failure_paths.py` → **32 passed**；
- SRT/ODS/CSV/XLSX 定位定向：`tests/workers/test_subtitle_precision.py test_srt_time_validation.py test_csv_cell_locations.py test_xlsx_cell_locations.py` → **49 passed**；
- CI 等价 ruff（`E9,F63,F7,F82`）、`check_path_conventions.py`、`check_repository_conventions.py --source head`、`check_document_authority.py` → 全部 PASS（输入哈希 7 已核、4 外部/私有 UNVERIFIED；166 外部兼容回执 UNVERIFIED，不推断等价）。

## 5. 真实测试、CI 与 Windows 实证

### 5.1 最新完整 CI（实读 GH API，非转述）

`52330162705`（`integration/aaos-current@348edf5f`，已终态 FAIL；**12 项独立成功、2 项独立失败、4 项跳过，另聚合门失败**）：
- PASS 12：`gateplan`、`lint`、`format-targeted`、`wheel-smoke`、`workers-vnext`、`rust-vnext`、`desktop-build`、`desktop-fast`、`browser-smoke`、`contracts-vnext`、`green-candidate-vnext`、`desktop-vnext`。
- FAIL 2：
  1. `test (3.12)`：唯一失败为 `pillow 13.0.0 / CVE-2026-137940` 的 `pip-audit 2.10.1 --strict`。按 Owner 决定保留正式 FAIL 记录，不关闭/降格扫描、不降级到受影响旧版本、不假称发行通过；官方修复待 13.1.0 验证。
  2. `installer-lifecycle`：实际安装版 WebDriver 分组旅程第 3 组在 `capability_refusal_recovery` → `open_resource_settings` 超时；原始失败回执在 artifact `18067701470` 的 `runs/fd2a08c715/webdriver-de0a5b5dbd4c/tmp/journey/receipt.json`（`ok=false`，`source_consistent=true`，前两组 `ok=true`；`traceback` 指向 `aaos01_grouped_owner_loop.py:3042`）。根因：P15 真实可见区域已由 `接入来源与运行设置` 改为「工作区能力设置与连接」，刷新按钮为「刷新工作区能力设置」，且折叠左轨隐藏了 Radix tab 触发器，旧探针只按 `visible(tab)` 与旧文案定位。本轮已按真实契约修复探针与对应 mock（详见第 4 节），不修改前端与默认侧栏，不启动重复云 CI；保留原失败回执。
- SKIP 4：`windows-runtime-smoke`、`migration-targeted`、`security-targeted`、`py-compat`。
- 上一轮 `52322687704`（`82e0bb67`）：12 PASS、3 FAIL（同名 `test (3.12)`、`installer-lifecycle`、`a0-gates`），原负证保留。

### 5.2 本机验证边界

- Python 3.12.13 venv（`pytest 9.1.1`）：定向 49 passed、修复后 OCR/媒体 32 passed、P15 两组 mock 共 94 passed（278 subtests）、治理定向 59 passed / 1 skipped。全量 `pytest tests/` 本机运行至 71% 时因中途修复探针而中止，未以部分运行冒充全量 PASS；其中 `test_approved_paths.py::test_rejects_windows_junction_escape_when_supported` 在本机不受信任装入点环境触发 `WinError 448`（既有环境限制，非本轮改动），`test_final_governance_invariants.py` 在复用主根已验证的 `.project-local/cache/archive-trees` 元数据后 PASS。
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

- 工作树未跟踪项仅本轮新增的 4 个交付文件（1 脚本 + 3 文档），全部可追踪；`.project-local/qa` 与 `task-runtime` 为 Git 忽略的运行证据，不提交；未复制用户资料、密钥或大体积构建产物。
- 远端 14 个分支 + 5 个标签（实读 `git for-each-ref` / `git ls-remote --tags` 并逐项 `merge-base --is-ancestor`）：

| 引用 | 提交 | 是否 `archive/aaos-history@2c5f6711` 祖先 |
| --- | --- | --- |
| `main`、`release/aaos-authority-20261226` | `d484b3c975` | 是 |
| `codex/aaos-unified-20261226-handoff` | `3b7ce9bc86` | 是 |
| `dot/aaos-frontend-20261227` | `52da48567a` | 是 |
| `fix/aaos-backend-20261227` | `31defbdfc5` | 是 |
| `fix/aaos-recovery-20261227` | `88593db3d8` | 是 |
| `handoff/aaos-frontend-20261227` | `318643c01a` | 是 |
| `work/aaos-dsh-backend-20261225` | `afbfb9e07f` | 是 |
| `work/aaos-governance-20261226` | `a986936afc` | 是 |
| `work/aaos-governance-merge-preview-20261226` | `0c23b37714` | 是 |
| `work/aaos-p23-scale-20261228` | `7dcae29f0e` | 是（含单读快照重放规模诊断，未进产品） |
| `archive/aaos-history` | `2c5f671140` | 自身 |
| `integration/aaos-current` | `348edf5fad` | 否（唯一开发权威） |
| `dot/aaos-visual-evidence-20261228` | `ab181a3ac1` | **否（独有诊断尖端）** |

5 个标签 `archive-local-retirement-20261226`、`authority-aaos-20261226`、`frontend-handoff-20261227`、`history-archive`、`integration-current` 全部为归档祖先。
**`dot/aaos-visual-evidence-20261228@ab181a3ac14ce28146f331277b906dce76d93e34` 不是 `2c5f6711` 或 `348edf5f` 的祖先**（归档仅以其较早提交 `01f0418b` 为父），退役该分支前必须先追加保全该尖端，且不得把诊断源码并入现行树。
- 三分支收口顺序（本次均未执行）：① 完成任务 A + B 独立分支交付与同版联合验收（含 Pillow 官方修复、installer-lifecycle 全部旅程、模型与真机边界）；② 将上述独有诊断尖端追加至 `archive/aaos-history` 并复核全部 refs/标签/原资产可达；③ 取得 Owner 对主线晋升与旧分支删除的明确授权后，正常快进晋升 `integration/aaos-current` 至 `main`，按审批清单退役旧分支；④ 独立从云端重新检出并验证恢复，最后仅清理已证可恢复的本地缓存/构建。禁止 force push、覆盖 main、直接删除远端 refs。
- 恢复路径：源码按 `integration/aaos-current@348edf5f` 与任务 B 分支精确 SHA/tree 检出；历史资产按 `archive/aaos-history@2c5f6711` 及 `BRANCH-PRESERVATION-20261228.md` 索引恢复；本机真实用户库/凭据不随源码检出恢复或删除。

## 8. 仍未完成的正式主线门禁

1. Pillow 13.0.0 官方稳定修复与安全扫描复验（正式 FAIL 不可豁免）。
2. `installer-lifecycle` 第 3 组 P15 断言根因定位与全旅程 PASS；真实安装/启动/关闭/冷启动/升级/卸载/数据恢复。
3. 535 叶级运行资格、500–1000 混合原件高规模端到端实证、SRT/ODS 精确重启读回与引文回跳、真实模型纠错泛化、实体手机与最终视觉签收。
4. 任务 A 前端交付与本后端分支同版联调、合流负责人差异/文件所有权/数据合同核对。
5. Owner 明确主线晋升与分支退役授权。
