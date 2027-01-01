# AAOS 互通方向真实证据现状（2026-12-27 dated overlay）

**定位：** 本文件是 [AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json](AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json)（`observed_on: 2026-10-22`，37 平台 × 5 方向 = 185）的日期化证据对账 overlay，**不改写、不覆盖基线矩阵**，不是第二执行队列、验收结论或发布/合并许可。基线状态仍以矩阵为准；本文件只登记 2026-12-27 本轮在当前干净后端候选上新增的真实收据和未变项。逐条清单见 [AAOS-INTEROP-STATUS-20261227.csv](AAOS-INTEROP-STATUS-20261227.csv)。

- **当前候选：** 分支 `fix/aaos-backend-20261227` @ `31defbdfc5ca9230dd176f73a05ed413f3c31380`（tree `0a87ca1d484f4ac3ff7edffa44ab29cd71b013ea`，工作树干净）。
- **基线矩阵未改：** 仍然是 104 `PARTIAL` / 81 `NOT_EXECUTED` / 0 `PASS`；37 个平台 `overall_parity` 全部 `PARTIAL`，`feature_inventory_status` 全部 `PARTIAL_DOCUMENTED`；`inventory_complete=false`，`all_personal_features_compatible=false`。本 overlay 的 3 条当前证据**不回写**进矩阵，也不改变其 104/81 旧账。
- **本机证据根（不提交）：** `_AAOS-Final-Verify-20261226/interop-20261227/`；完整命令、二进制 SHA-256、收据哈希和未解决项见其中的 `HANDOFF-INTEROP.md` 与 `MANIFEST.json`。
- **一句话结论：** 185 条方向里只有 **3 条**有本轮真实 built Core 收据（全部属于 Obsidian，且 Obsidian 桌面/官方 CLI 应用**未启动**，只是合成真实 Vault 文件 + 真实 Core + 真实 CLI）；**101 条**仍是 2026-10-22 基线 `PARTIAL` 未复验；**81 条**仍 `NOT_EXECUTED`；**0 条 `PASS`，0 个平台五方向全 PASS**。不得据此说 Obsidian 5/5、37 平台完成或 185 全完成。

## 1. 185 行当前证据等级计数

| 当前证据等级 | 行数 | 含义 | 覆盖 |
| --- | ---: | --- | --- |
| `CURRENT_REAL_CORE_ROUNDTRIP` | **3** | 当前干净候选（`31defbdf`）上有真实 built Core 收据的往返/增量收据；外部应用未启动；收据范围受限，**不是 PASS** | Obsidian：`external_aaos_external`、`aaos_external_aaos`、`incremental_sync` |
| `PARTIAL_HISTORICAL` | **101** | 2026-10-22 基线为 `PARTIAL`，本轮未复验（基线 104 中的 3 条已移入上一行） | 37 平台 import/export 共 74 条、其余平台 external/aaos 通道 27 条；无 PASS |
| `NOT_EXECUTED` | **81** | 基线为 `NOT_EXECUTED`，本轮仍未执行 | 无历史或当前收据；未执行不代表已支持或不可行 |
| **合计** | **185** | 37 平台 × 5 方向 | `PASS` 行数 0；五方向全 PASS 平台 0 |

> 等级定义：`CURRENT_REAL_CORE_ROUNDTRIP` 只表示“本轮在干净候选上实际运行了真实 Core 并取得收据”，**不是通过等级**；方向整体仍受外部应用未启动、版本未绑定、覆盖范围有限等边界约束。`PARTIAL_HISTORICAL` 只表示沿用基线历史记录，**不是当前候选已复验**。`NOT_EXECUTED` 表示没有收据，**不代表已支持或不可行**。

### 1.1 按方向

| 方向 | 基线 `PARTIAL` | 基线 `NOT_EXECUTED` | 当前 roundtrip | 当前 historical | 当前 not executed |
| --- | ---: | ---: | ---: | ---: | ---: |
| `import` | 37 | 0 | 0 | 37 | 0 |
| `export` | 37 | 0 | 0 | 37 | 0 |
| `external_aaos_external` | 17 | 20 | 1（obsidian） | 16 | 20 |
| `aaos_external_aaos` | 12 | 25 | 1（obsidian） | 11 | 25 |
| `incremental_sync` | 1 | 36 | 1（obsidian） | 0 | 36 |
| **合计** | **104** | **81** | **3** | **101** | **81** |

### 1.2 按 `v3_source_plan` 层级（交叉统计，不重复计入 185）

| 层 | 平台数 | 行数 | 基线 `PARTIAL` | 基线 `NOT_EXECUTED` | 当前 roundtrip |
| --- | ---: | ---: | ---: | ---: | ---: |
| 核心闭环 | 3 | 15 | 13 | 2 | 3 |
| 可选扩展 | 25 | 125 | 63 | 62 | 0 |
| 默认配套能力 | 5 | 25 | 20 | 5 | 0 |
| 未来方向 | 4 | 20 | 8 | 12 | 0 |
| **合计** | **37** | **185** | **104** | **81** | **3** |

## 2. 本轮当前证据：B05 真实 Obsidian Vault ↔ AAOS 往返（Obsidian 3/5 方向）

**收据：** `_AAOS-Final-Verify-20261226/interop-20261227/b05-obsidian-final/result.json`（SHA-256 `ecb17034c221a10e0906538a942ec9e477617c1b9d28762b47b69784d2785a25`），另有同源重建二进制复核 `b05-obsidian-rebuild-56815a/result.json`（SHA-256 `6abada469f6c6318c87e6fb1479f97530b8b6afec5e7268171cc15687a3c5575`）。

| 项 | 读数 |
| --- | --- |
| 探针 | [scripts/probes/b05_obsidian_real_roundtrip.py](../../scripts/probes/b05_obsidian_real_roundtrip.py) |
| 首次本轮运行 | `2026-12-27T03:08:21Z`（+08 11:08:21），`b05-obsidian-final` |
| 重建二进制复核运行 | `2026-12-27T03:16:26Z`（+08 11:16:26），`b05-obsidian-rebuild-56815a` |
| 结果（两次） | `ok=true`，`check_count=219`，`checks_passed=219`，`failure=null`，`limitations=[]`；两次 219 条检查标签与通过状态一致 |
| 候选 | `source_commit=31defbdf…`，`source_tree=0a87ca1d…`；Python 3.12.13；真实 `archeaxis-api.exe` + `scripts/ingest/obsidian_vault.py` CLI + `services/python-workers/transport/text_ndjson.py` 文本 worker |
| 二进制（首次） | `7f9d9e8ccbf61dccdae3827fd67d7d87592076e1af976e14e8d710183252ccb9`，28,147,712 B；运行期间共享路径未变，收据绑定到 `archeaxis-api.tested.exe` 副本。该字节是 `freeze-win02-core` 在 `88593db3` 上构建并记录 `LOCAL_PASS` 的产物（`build_source_patch_sha256=e3b0c442…`；构建清单 `backend-runtime-manifest.json` 的 `core_input.sha256` 同值）。`88593db3..31defbdf` 只改 5 个 `tests/` 文件；`crates/`、`scripts/probes/`、`scripts/ingest/`、`services/`、`config/` 零差异。 |
| 二进制（复核） | 运行期间共享 release 路径于 11:10:43 被其他构建覆盖为 `56815a313ac8bdb1723f5471970678305e2e102e28bc4d19ab9abff6bf4b29a4`（28,143,616 B）。本轮将该字节冻结为 `bin/archeaxis-api-56815a313ac8.exe` 后重跑，仍 219/219。**该重建没有观察到对应构建收据**（`backend-e2e-lifecycle-1227` 的 `core_build_binding.artifact_matches_executed_binary=false`），只作稳健性复核，不作候选资格绑定；正式绑定仍以 `7f9d9e8c…` 的构建收据为准。 |
| 方向声明 | `result.direction = ["external_aaos_external","aaos_external_aaos","incremental_sync"]`；import/export 虽被探针操作覆盖，但收据**未**声明为独立方向，故 CSV 中仍按 `PARTIAL_HISTORICAL`，不升格 |

**实际跑通的内容（均为合成真实 Vault 文件 + 真实 Core，不是 Obsidian 应用）：**

- 初始 Vault 9 个成员（8 篇 Markdown + 1 张 PNG），`.obsidian` 应用状态被排除；中文路径、frontmatter 属性（`title`/`done`/`due`）、wikilink（含缺失目标）、命名块 `^def-001`、行内/展示 LaTeX、同名不同目录、重复字节不同路径、附件作为 source-only 成员。
- 外部轮：改文件、加笔记+PNG、内容保持改名（`文件摘要唯一`见证）、删同名笔记（保留文档并 detach）、重复字节兄弟不受影响；同一批 wikilink 链投影、未验证 heading 保持 unresolved（不静默丢弃）；旧版本仍可读；删除/改名不丢身份。
- AAOS 轮：经真实 HTTP 草稿 API 改笔记，`sync --add-document` 把 AAOS 新建文档写到新 Vault 路径；旧版仍可读；push 不额外造 Core 版本。
- 冲突：两处双边编辑均报冲突、重复扫描冲突 ID 稳定、不静默覆盖任一侧、失败侧字节保留为不可变 source；`vault` 侧与 `aaos` 侧两种显式解决都各跑一次，旧版本可读，解决后同步收敛。
- 负例：未知冲突解决、路径穿越、占用路径、损坏的属性类型注册表均拒绝；过期草稿写返回 409。
- 游标导出 11 个文件，与连接 Vault 逐字节一致；detached 不导出；导出 `types.json` 重建；导出 Vault 导入全新 Core（11 成员 → 9 篇文档 + 2 附件），四条 Index 链接与新增笔记链接重新解析，缺失目标仍报告，冲突后文本保持。
- worker-less 启动：R14 成员分类 200、runtime-only job 路由 404，CLI 导入与两次幂等同 sync 通过（9 成员/8 文档）。
- 收据声明的显式损失：`AAOS-created notes attached with --add-document keep [[wikilinks]] as literal Markdown; no Core document relation is derived for them until they pass through a Vault import/pull projection.` 链投影损失固定为“仅同批已连通 wikilink、已验证命名块/普通 ATX 标题节；未验证 heading 节 unresolved；无 worker 转换或知识准入”。

**证据边界（不得越过）：**

1. **不是 Obsidian 原生应用验收。** `platform` 字段明写 `Obsidian Vault (synthetic real files; Obsidian application not launched)`；Obsidian 桌面 1.13.7、官方 CLI、原生渲染、Bases 查询/视图、插件/主题、托管 Sync 均未启动、未复验。
2. **不是真实用户数据。** 8 篇笔记 + PNG 是探针 fixture 的合成“真实文件”；“真实”指真实磁盘文件、真实 built Core、真实 CLI 与真实 SQLite/CAS，不是真实用户 Vault 或真实 Obsidian 编辑。
3. **不是全功能 OFM。** 不覆盖任意富文本、完整 frontmatter/插件语法、Bases 执行、view fragment 映射、块引用全语义；链投影边界见上。
4. **只验证按需快照同步。** 无后台文件监听、无托管/多端 Sync、无并发改名+编辑、无自动合并/三方冲突；冲突解决是整文件选择。
5. **不是已安装 AAOS 宿主/UI 验收。** 只跑 release Core 二进制 + Python CLI + worker；未跑安装态/真实 Tauri 窗口/前端。
6. **B05 的 import/export 操作不等于方向级通过。** 独立 import/export 的基线历史包含更高的原生 1.13.7 证据；本轮不把 B05 的操作级检查或 Q10 导出去升格方向状态。
7. 版本/应用绑定仍是空白：这里只绑定源码提交/树 + 二进制 SHA + Python 版本；没有 Obsidian 应用版本参与本次收据。

## 3. 其它本轮真实 Core / 真实样例探针（补充证据，不计入 185 方向等级）

这些收据对格式路径、导出投影和启动形态有参考价值，但**不是平台方向往返**，因此不改变 185 行计数，也不得用来声称 HTML/Canvas/Notion 等平台互通已完成。

| 探针 | 运行与结果 | 实际覆盖 | 边界/不得外推 |
| --- | --- | --- | --- |
| Q10 [aaos01_exchange_runtime_loop.py](../../scripts/probes/aaos01_exchange_runtime_loop.py) | `--candidate .project-local/runs/be268a2d33/freeze-win02-rt/artifacts/rt`，exit 0，`ok=true`；收据 `q10-exchange-runtime-receipt.json`（SHA-256 `f0aef86e…`），候选 manifest SHA `51aaefad…`、Core `7f9d9e8c…`、源码 `31defbdf` dirty=false | 真实 Core 从一篇带未知节点 `futureFigure` 的文档导出 `markdown` 与 `obsidian` 两种格式，写到磁盘后逐字读回；重启 Core 后导出结果相同；`manifest.json` 保留原编辑器 JSON、anchor/source 身份、投影 hash 与损失清单（`UNSUPPORTED_EDITOR_NODE`、text projection 限制、无外部导航 handler）；未知/越界格式 `../../outside` 被 400 拒绝；CAS 原件逐字节一致 | 单文档单次导出 + 文件读回，**没有导回外部应用再回读**，不是 roundtrip，不升格 `export` 方向；`external_application.state=NOT_EXECUTED`；`futureFigure` 文本投影为已知损失；二进制是 `88593db` 构建的 `7f9d9e8c…` 运行在 `31defbdf` 干净树上 |
| 阶段化格式矩阵 [staged_format_matrix_smoke.py](../../scripts/probes/staged_format_matrix_smoke.py) | `scripts/probes/staged_format_matrix_smoke.py <release exe> <freeze runtime python>`，exit **1**，`accepted=false`，`ok=false`；收据 `staged-format-matrix-receipt.json`（SHA-256 `7cd1b5e5…`）；真实 staged runtime 中 Core 副本 SHA `56815a313…`；运行时 Python 3.12.13；12 个真实 golden fixture；`promoted 9 / failed 3`；readiness 13/18 ready | 真实 staged Core + 真实 workers 对 golden 语料做导入+job：`text/txt`、`image/ocr`、`office/docx`、`html`（engine `python-worker-html`，5/5 covered，102 chars）、`canvas`（`python-worker-canvas`，2/2 covered，51 chars）、`subtitles`、`archive`、`media/wav`、`media/mp4` 共 9 项 CONVERTED；`pdf`（`PDF_DEPENDENCY_MISSING`）、`office/xlsx`、`office/pptx` FAILED_AT_ROUTE；5 个声明路由未就绪（`media.transcribe`、`media.video`、`office.structure`、`pdf.extract`、`research.public`） | **不是平台方向互通**：只证明真实 staged runtime 的格式 job 可转换范围；冻结的 runtime Python 缺 PDF/xlsx/pptx 引擎（包装/引擎可用性条件，不直接等于产品缺陷），不能拿 9/12 说全格式已接入；无外部应用、无导出回读；`accepted=false` 原样保留；`56815a…` 无构建收据，仅绑定到 staged 副本 |
| 生产启动形态 [production_format_coverage_smoke.py](../../scripts/probes/production_format_coverage_smoke.py) | `ARCHEAXIS_CORE_BIN=<release exe>` 运行，exit 0，`ok=true`（仅表示探针跑完）；收据 `production-format-coverage-receipt.json`（SHA-256 `4e1865e9…`）；Core `56815a313…`；`launch_shape=Executor::open (prod) via main.rs text_worker branch` | 10 个 golden fixture 中 **1 REACHABLE**（`golden-text-anchor.txt` 文本），**9 FAILED_AT_ROUTE**（pdf、image、docx、pptx、xlsx、html、canvas、wav、mp4）；即生产启动只 seed `text.extract` 一条路由 | **关键负面边界**：上述 staged matrix 的 HTML/Canvas/Office 等转换能力在正式生产启动形态下**不可达**；不能把格式 worker 的单元/staged 结果当作产品入口已支持；`ok=true` 不是格式可达 1/10 之外的成功 |

> 证据时间：Q10 收据 11:11:28（+08）；staged matrix 收据 11:13:07；production coverage 收据 11:13:56。后两者的 `56815a…` 来自 11:10:43 的共享路径重建；在记录新的构建收据前只能作为当前源码树的运行观察，不冒充正式候选绑定。

**基线历史延续（未复验）：** 2026-10-22 矩阵中的 104 条 `PARTIAL` 含 Obsidian 1.13.7 桌面/CLI、Markdown CommonMark、Notion CSV/zip、思源/Loqseq/Zotero/Anki、JSON Canvas 等历史收据；本轮**没有**重跑这些旧应用版本。基线 `inventory_complete=false`，所以 37×5 是冻结身份范围，不是全部平台清单。

## 4. 185 条逐平台摘要（逐条见 CSV）

| 平台 | 层 | 基线 PARTIAL | 基线 NOT_EXECUTED | 当前 roundtrip | 当前 historical | 当前 NOT_EXECUTED | 本轮验证 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Markdown Folder (markdown) | 核心闭环 | 4 | 1 | 0 | 4 | 1 | 0 |
| Obsidian (obsidian) | 核心闭环 | 5 | 0 | 3 | 2 | 0 | 3 |
| Notion (notion) | 可选扩展 | 4 | 1 | 0 | 4 | 1 | 0 |
| SiYuan 思源 (siyuan) | 默认配套能力 | 4 | 1 | 0 | 4 | 1 | 0 |
| Joplin (joplin) | 默认配套能力 | 4 | 1 | 0 | 4 | 1 | 0 |
| Logseq (logseq) | 默认配套能力 | 4 | 1 | 0 | 4 | 1 | 0 |
| Zotero (zotero) | 默认配套能力 | 4 | 1 | 0 | 4 | 1 | 0 |
| Anki (anki) | 默认配套能力 | 4 | 1 | 0 | 4 | 1 | 0 |
| AFFiNE (affine) | 可选扩展 | 4 | 1 | 0 | 4 | 1 | 0 |
| AppFlowy (appflowy) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| Outline (outline) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| Docmost (docmost) | 可选扩展 | 3 | 2 | 0 | 3 | 2 | 0 |
| Wiki.js (wikijs) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| BookStack (bookstack) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| Anytype (anytype) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| Trilium (trilium) | 可选扩展 | 3 | 2 | 0 | 3 | 2 | 0 |
| Evernote (evernote) | 可选扩展 | 4 | 1 | 0 | 4 | 1 | 0 |
| OneNote (onenote) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| 语雀 (yuque) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| 飞书文档/知识库 (feishu) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| Confluence (confluence) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| RAGFlow (ragflow) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| FastGPT (fastgpt) | 可选扩展 | 3 | 2 | 0 | 3 | 2 | 0 |
| MaxKB (maxkb) | 可选扩展 | 3 | 2 | 0 | 3 | 2 | 0 |
| Dify (dify) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| WeKnora (weknora) | 可选扩展 | 3 | 2 | 0 | 3 | 2 | 0 |
| Git Repository (git) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| Apple Notes (apple_notes) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| Bear (bear) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| Craft (craft) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| Heptabase (heptabase) | 可选扩展 | 2 | 3 | 0 | 2 | 3 | 0 |
| Tana (tana) | 未来方向 | 2 | 3 | 0 | 2 | 3 | 0 |
| Capacities (capacities) | 未来方向 | 2 | 3 | 0 | 2 | 3 | 0 |
| RemNote (remnote) | 未来方向 | 2 | 3 | 0 | 2 | 3 | 0 |
| Roam Research (roam) | 未来方向 | 2 | 3 | 0 | 2 | 3 | 0 |
| JSON Canvas (json_canvas) | 核心闭环 | 4 | 1 | 0 | 4 | 1 | 0 |
| Logseq DB (logseq_db) | 可选扩展 | 4 | 1 | 0 | 4 | 1 | 0 |

CSV 列：`platform, platform_name, source_tier, direction, direction_label, baseline_status, current_evidence_level, evidence_boundary, verified_this_round, source`。`direction_label` 来自 `AAOS-CAPABILITY-INTERFACE-PLACEMENT.json` 的 185 条方向条目（`compatibilityPlatformId` + `compatibilityDirection`）；`source` 给出矩阵 JSON Pointer 与 placement id；`verified_this_round` 仅 Obsidian 3 条为 `yes`。

## 5. 未来项（区分于 185 当前证据，不混算）

1. **矩阵 `未来方向` 层（仍计入 185）：** `tana`、`capacities`、`remnote`、`roam` 4 个平台 = 20 行。基线 8 `PARTIAL`（均仅 import/export）+ 12 `NOT_EXECUTED`；本轮 **0 条验证、0 条 current**。CSV 的 `source_tier=未来方向` 与 `evidence_boundary` 前缀明确标出；它们仍是 185 分母的一部分，但不得进入任何“当前证据”或“已完成”说法。
2. **185 之外的未来发现与扩展：** 矩阵 `inventory_complete=false`，每平台都有 `remaining_discovery_axes`（14 轴：内容/文件/标签/链接/集合/画布/检索/剪藏/模板/学习/历史/交换/同步/AI）尚待发现；前端交接分支另有 F01–F26 26 个未来扩展槽，全部 `PLANNED_NOT_INTEGRATED`，不在本后端分支、不在 185 计数中。二者都是未来范围，**不是本轮 185 完成**。
3. **真实互通未来项：** 原生外部应用/版本绑定、安装态 AAOS、后台增量监听/多端同步、三方并发冲突与自动合并、真实用户数据/跨版本迁移、损失恢复演练、生产入口格式路由接线等，均未在本轮验证（详见第 6 节与 `HANDOFF-INTEROP.md`）。

## 6. 诚实结论与未完成项

**已建立的当前事实：**

- 干净 `31defbdf` 树上，`b05_obsidian_real_roundtrip.py` 对真实 built Core（收据绑定 `7f9d9e8c…` 构建产物；另 `56815a…` 重建复核）**219/219 checks**：Obsidian 合成真实 Vault 文件的导入、双向编辑、改名/删除/重复字节、双向整文件冲突显式解决、旧版/源字节读回、按需幂等增量同步、游标导出后全新 Core 重导入、worker-less 导入均通过；已知损失有显式清单。
- 因此 Obsidian 的 `external_aaos_external`、`aaos_external_aaos`、`incremental_sync` 3 条从 `PARTIAL_HISTORICAL` 升为 `CURRENT_REAL_CORE_ROUNDTRIP`（仅此 3 条；不是 PASS）。
- 其它真实 Core 补充收据：Q10 的一文档 Markdown/Obsidian 导出读回与重启一致；staged 格式矩阵 9/12 转换（html、canvas 在内）；生产启动形态仅 1/10 格式可达。它们都只作为补充/边界，不进入 185 等级提升。

**未完成 / 不得宣称：**

- **不是 185 完成：** 101 条历史未复验 + 81 条未执行；除 Obsidian 3 条外无当前收据；Obsidian 自身也只有 3/5，且 3 条均非原生应用验收。
- **Obsidian 原生应用与版本未验：** 桌面 1.13.7/官方 CLI 未启动；baseline 中依赖真实 Obsidian 的 Bases、原生读回、插件/主题、托管 Sync 历史证据未复验；不得把 B05 当作 Obsidian 原生应用或全 OFM 兼容。
- **双向/增量边界：** 只验证合成 Vault 的按需本地同步和整文件冲突；无后台监听、多端并发、自动合并、三方冲突、跨 epoch 恢复演练、真实用户 Vault。
- **导入/导出独立方向未升格：** Obsidian 的 import/export 仍 `PARTIAL_HISTORICAL`；Q10 只是单文档导出读回；B05 收据 direction 未声明这两条。
- **生产入口未接通格式路由：** production coverage 显示只 `text.extract` 可达；HTML/Canvas/Office 等 staged 转换不能宣传为产品入口已支持。
- **构建绑定需收口：** 共享 release 路径在 11:10:43 已被未记录构建收据的 `56815a…` 覆盖；正式收据用测试副本 `7f9d9e8c…`，与 `freeze-win02-core` 构建收据一致。后续重跑前应固定候选、重新记录构建收据，再以新 SHA 复跑（见 HANDOFF）。
- **安装态/宿主/UI、其他 36 平台、未来 4 平台 20 行、14 轴发现、F01–F26 均未验证。**

## 7. 复现与校验

```powershell
# B05（在仓库根；workdir 必须是不存在的新目录）
.project-local/build/be268a2d33/venv/Scripts/python.exe -B scripts/probes/b05_obsidian_real_roundtrip.py `
  --workdir <EVIDENCE_ROOT>/b05-obsidian-final `
  --python .project-local/build/be268a2d33/venv/Scripts/python.exe

# 本轮 overlay 自检（185 行/计数/无过度宣称）
.project-local/build/be268a2d33/venv/Scripts/python.exe -B -m pytest tests/test_interop_status_20261227.py -q

# 文档权威基线（不应因新增 overlay 改变）
.project-local/build/be268a2d33/venv/Scripts/python.exe -B scripts/ci/check_document_authority.py
```

- 本轮测试与文档门禁结果见 `HANDOFF-INTEROP.md`；`tests/test_interop_status_20261227.py` 校验：CSV 恰 185 行且 platform×direction 全匹配矩阵、基线状态与矩阵一致、当前等级计数 `3/101/81` 且仅 Obsidian 3 条、`verified_this_round=yes` 仅 3 条、无 PASS/五方向全 PASS 声明、未来方向 4 平台 20 行仍保留在 185 内、当前行证据边界提到“未启动/合成”与收据 219/219。
