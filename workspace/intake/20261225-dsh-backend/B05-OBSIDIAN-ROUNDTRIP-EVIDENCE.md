# B05 真实互通纵切：Obsidian Vault ↔ AAOS（2026-12-25，task-12 / b05-compat）

> **先读结论**：本轮把 **Obsidian Vault 真实文件 ↔ 真实 Core 进程 ↔ 真实 `obsidian_vault` CLI** 走通为一条可复跑的双向、增量、冲突纵切，并在当前源码上新增一个真实的最小修复（R14 `POST /api/v1/vault/members` 在 worker-less Core 上缺失）。
>
> - **真实读数**：探针 `scripts/probes/b05_obsidian_real_roundtrip.py` 对重建后的 release Core 与真实 Vault 文件执行 **219 项检查，219 passed**（子退出码 0）：首轮导入 9 成员/8 文档、两轮外部改动（中文/公式/附件/同名/重复/重命名/删除）、AAOS 侧 `draft` 修改 + `--add-document` 推送、双方各一次整文件冲突（分别选 `vault` 与 `aaos`）、4 类非法输入拒绝、1 次 409 过期写拒绝、旧版本/原始来源读回、cursor 导出后在**全新 Core 工作区**重新导入。
> - **修复**：`crates/archeaxis-api/src/lib.rs` + `src/runtime/mod.rs` 把纯路径分类路由 R14 从仅 runtime router 挂到 `projections_base`；修复前 worker-less Core 对 `POST /api/v1/vault/members` 返回 404（探针 213 项到第 213 项红，见 §5），修复后 200 且 worker-less 模式完成真实 `import` + 两轮 `sync`（9 members / 8 documents / unchanged 9、9）。新增 Rust 测试 `crates/archeaxis-api/tests/contract_vault_members_workerless.rs`。
> - **证据级别 A2**（任务包 `03-双线合流合同.md` 定义：真实 Core/worker 实际隔离合成数据、固定 hash 和失败门）。**无 A3/A4**：未启动 Obsidian 应用、未用真实外部服务/真人。
> - **旧账保留**：`docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json` **未改**。37×5=185 仍为 **104 PARTIAL / 81 NOT_EXECUTED**；Obsidian 5 个方向仍全部 `PARTIAL`。按矩阵 `promotion_rule`，AAOS 合成/本机结果不能把外部平台方向提升为 PASS。未增能力 ID/F 数，不声称 B05 完成。
> - **仍受限**：未做 9 项（§7），其中最重要两项：AAOS 新建文档经 `--add-document` 推出时其 `[[wikilink]]` 不生成 Core relation（仅作为字面 Markdown，重新导入后才解析，已记入损失）；本轮未启动真实 Obsidian 1.13.7，历史 A3 原生回读未重跑。

## 1. 平台、版本、方向与真实入口

| 项 | 本轮实际值 |
| --- | --- |
| 分支 / HEAD | `work/aaos-dsh-backend-20261225` / `398a1eebf5f35746f8278dde959e25b583f0221b`（tree `4f9e3c7073c0d95c14fc2bc5d44d7c0995b01b24`，含未提交改动） |
| 外部平台 | Obsidian Vault 文件格式（Markdown + `.obsidian/types.json` + 相对路径附件）；**合成样本**，未启动 Obsidian 应用（应用版本不可声明） |
| AAOS 侧 | release Core `archeaxis-api.exe`（本轮最终测试字节 `sha256=174082a932c1313b346d102a68b5d84fe888024fe2f91013046d0d6b177b3501`，27,977,216 B；探针把实际执行的副本保存为 run artifacts `archeaxis-api.tested.exe`，`stable_during_run:true`）；脚本与测试均来自当前工作树；未 commit |
| 入口 | `python -m scripts.ingest.obsidian_vault import / sync / export --core http://127.0.0.1:<port>`（真实 CLI 子进程，`ARCHEAXIS_CORE_TOKEN` 走正常 header）；Core 由 `archeaxis-api.exe <db> 0` + stdin launch JSON 启动（带 `text_worker` 时是完整 router；worker-less 用于 §5 验证） |
| Python | 工程本地 uv 环境 `.project-local/build/<id>/venv`（Python 3.13.14，`markdown-it-py 4.2.0`，`pytest 9.1.1`） |
| 样本位置 | [fixtures/b05-obsidian-vault](../../../scripts/probes/fixtures/b05-obsidian-vault/)（10 个文件：9 个 Vault 成员 + `.obsidian/types.json`，见 §2）；第二轮新增的 `附件/图2.png`、`研究/新笔记.md` 与 `AAOS新文档.md` 由探针按固定字节现场写出 |
| 复跑探针 | [scripts/probes/b05_obsidian_real_roundtrip.py](../../../scripts/probes/b05_obsidian_real_roundtrip.py)；pytest 包装 [tests/test_b05_obsidian_real_roundtrip.py](../../../tests/test_b05_obsidian_real_roundtrip.py) |
| 原始读数 | `.project-local/runs/be268a2d33/b05-obsidian-real-roundtrip-c-20261225/artifacts/obsidian-roundtrip/result.json`（219 checks 全文）；执行回执同 run 的 `artifacts/execution.json`；修前红读数 `.project-local/runs/b05-compat/prefix-root/result.json` |

方向覆盖：`external→AAOS`（外部编辑拉入）、`AAOS→external`（draft 推送 + 新文档推送）、`external→AAOS→external`（拉入后再推/冲突解决）、以及 `AAOS→external→AAOS`（cursor 导出到新目录 → 全新 Core 重新导入，9 文档/11 成员）。全程 219 项断言覆盖固定 ID/版本/字节/游标/失败门。

## 2. 真实合成样本（合法、覆盖难例）

初始 Vault = 9 个成员（8 note + 1 PNG）+ `.obsidian/types.json`（不进入 Core 成员清单，按设计被排除）：

| 路径 | 字节 | SHA-256（前 16） | 覆盖点 |
| --- | --- | --- | --- |
| `Index.md` | 450 | `f9df54441ad5aaa4…` | 中文、frontmatter/tags、行内 `$E=mc^2$` 与块级 LaTeX、`[[研究/中文数学]]`、别名 `[[资料/参考资料\|参考资料别名]]`、缺失 `[[待补条目]]`、`^index-block` |
| `研究/中文数学.md` | 215 | `ae007e00bfe82e5b…` | 中文、`$a^2+b^2=c^2$`、`\frac` 块公式、命名块 `^def-001`、回链 `[[Index]]` |
| `研究/任务.md` | 89 | `d6c7463a10fd6a9b…` | `title:text`/`done:checkbox`/`due:date` 属性类型声明；`done:false`、`due:2026-12-25` |
| `资料/参考资料.md` | 100 | `6298315d70cd09b4…` | 被重命名目标（内容保持） |
| `A/同名.md` / `B/同名.md` | 45 / 60 | `3ffa97f2…` / `ff900b75…` | 同名不同目录；A 被删除、B 进入冲突 |
| `研究/重复.md` / `研究/副本.md` | 77 / 77 | 同为 `6cefcfda81ca111e…` | 字节完全相同的两个路径，不合并；副本进入冲突 |
| `附件/图1.png` | 79 | `759b1e8168c5d035…` | 16×16 PNG，按相对路径引用/存储为 source-only |
| `.obsidian/types.json` | 84 | `5814b7a3bde8d373…` | Obsidian 属性类型登记（排除出成员，但被读回文档 attrs，导出时重建） |

第二轮现场写出：`研究/新笔记.md`（含 `[[中文数学]]`、`[[B/同名]]`、`[[待补条目]]`、`^new-block`、`[[Index]]`）、`附件/图2.png`（509 B 渐变 PNG）、`AAOS新文档.md`（AAOS 侧创建，含 `[[Index]]`、`[[研究/中文数学]]`）。

## 3. 操作步骤与两次/增量读数（全部真实执行）

复跑（新目录必须不存在；`<py>` 为带 `markdown-it-py` 的解释器）：

```powershell
# 1) 重建 release Core（canonical 命令；经 scripts/runtime/dev.py --qualify-core-build）
<ci> scripts/runtime/dev.py --run-id <id> --task "<name>" --qualify-core-build -- `
  "<repo>\scripts\ci\cargo_test.bat" build --release --locked --offline -p archeaxis-api
# 2) 真实文件纵切探针
<py> scripts/runtime/dev.py --run-id <id> --task "<name>" -- `
  <py> scripts/probes/b05_obsidian_real_roundtrip.py --workdir .project-local/runs/be268a2d33/<id>/artifacts/obsidian-roundtrip
# 3) pytest
<py> scripts/runtime/dev.py --run-id <id> --task "<name>" --pytest -- tests/test_b05_obsidian_real_roundtrip.py -q
```

| 阶段 | 实际读数（`result.json` readings） | 关键断言（219 项中摘录） |
| --- | --- | --- |
| **A. 导入** | 9 members → 8 documents + 1 attachment；`excluded=[".obsidian (excluded hidden path)"]`；`source_only=[]`；`link_omissions={}`；`native_property_types.研究/任务.md={title:text,done:checkbox,due:date}`；初始版本：Index/中文数学=2（挂关系后），其余=1 | 8 篇 Markdown 从 Core 读回 **逐字节等于**源文件（含公式、frontmatter）；Index 3 条链接：2 条 `resolved_reference` + 1 条 `unresolved/missing_target`；`^def-001` 投影为 `vault-block-…` 且 attrs `obsidian_block_suffix==" ^def-001"`；重复文档两条目内容相同、ID 不同 |
| **B. 首轮 sync + 幂等** | 首轮（带 import receipt）：actions `[]`，unchanged **9**；立即重跑：actions `[]`，unchanged **9**，cursor 逐字段不变；cursor 9 行 | 9 成员无写；attachment `doc:null`；`研究/中文数学` cursor 版本=2 |
| **C. 外部改动轮** | actions 6：`资料/参考新版.md renamed(from 资料/参考资料.md)`、`研究/新笔记.md added_from_vault(v2)`、`附件/图2.png added_from_vault`、`A/同名.md removed_from_vault(retained_document)`、`Index.md pulled(v3)`、`研究/中文数学.md pulled(v3)`；unchanged **7**；conflicts/retry/issues 全空 | 中文数学/Index 同文档 ID 升一版；`/versions/1`（及中文数学 v2）仍返回原 Markdown；重命名保持原文档 ID 与版本；删除的 A 文档仍可读且 cursor `detached:true`；附件 `source original` 回读 == 原 PNG 字节；`研究/新笔记` 同轮得到 v2 并投影出 3 条 outgoing 关系（中文数学、B/同名、Index）+1 条 sync 关系，`late_note_indexed:true`；重复文档未受重命名/删除影响 |
| C 的链接投影 | `Index.md` `link_projection.links` 5 条：`研究/中文数学`、`资料/参考新版`、`研究/新笔记`、`B/同名` 均 `resolved_reference`；`待补条目` 为 `unresolved/missing_target`；`removed_relations=2`；`projection_status="projected"`；`loss=[only_same_batch_connected_wikilinks_and_verified_named_blocks_or_plain_atx_heading_sections, unverified_heading_sections_are_unresolved, no_worker_conversion_or_knowledge_admission]` | cursor 缓存缺失链接：中文数学 `[]`，Index `[待补条目]`，新笔记 `[待补条目]`；重命名的 `move_proof.current_path=="资料/参考新版.md"`；外部文件字节未被拉取改写 |
| C 幂等 | 立即重跑：actions `[]`，unchanged **11**（10 个在盘文件 + 1 个 detached 的 no-op） | 重复扫描不重复写 |
| **D. AAOS 改动轮** | `PUT /api/v1/documents/{任务}/draft`：v1→v2，保留 frontmatter 与 `obsidian_path`；`POST /api/v1/documents` 新建 `AAOS新文档` v1；sync 带 `--add-document AAOS新文档.md <id>`：actions `研究/任务.md pushed`、`AAOS新文档.md pushed`；unchanged **10** | 任务文件字节 == `vault._markdown(AAOS editor)`；新文档文件字节 == AAOS Markdown；任务 v1 仍可读；cursor common/版本推进；再跑 unchanged **12**（11 在盘 + 1 detached） |
| **E1. 冲突（选 vault）** | `B/同名.md`：外部改 `3964dd4f…`，AAOS v2 `83a3f05f…`，common `ff900b75…`；两次扫描均 `exit 2`、同一 `conflict_id=ac929a42…`，无 B 动作；`--resolve B/同名.md vault <id>` → pulled，v3，冲突清空；再跑 actions `[]` | 冲突扫描不改外部文件、不改 AAOS 文档；`vault_source`={source_id `src_e966…`, sha `3964dd4f…`}；解决后 Core 当前 Markdown == 外部文本；败方 AAOS v2 与 v1 仍可读 |
| **E2. 冲突（选 aaos）** | `研究/副本.md`：外部 `e2cc4e7a…`，AAOS v2 `52a43996…`，common `6cefcfda…`；一次扫描 `exit 2`、`conflict_id=23cd3f13…`；`--resolve 研究/副本.md aaos <id>` → pushed，冲突清空；再跑 unchanged 12 | 解决后 Vault 文件字节 == AAOS Markdown（`52a43996…`）；AAOS 文档仍 v2；外部败方字节保留为 source `src_efd6…` 且 `source original` 可读回；重复兄弟 `研究/重复.md` 保持原内容不变 |
| **F. 非法输入** | 未知冲突路径 `--resolve 不存在.md …` → exit 1（`only a previously reported conflict can be resolved`）；`--add-document ../逃逸.md` → exit 1（`invalid Vault file path`，无外部文件写出）；占用路径 `--add-document Index.md <另一doc>` → exit 1（`choose an unused Markdown path and document`）；`.obsidian/types.json` 写成非法 JSON → exit 1（`Obsidian property type registry is not valid JSON`），恢复后 sync → unchanged 12；对任务文档用过期的 `expected_version` 发 `PUT draft` → **409**，当前文档不变 | 每条都在真实入口/真实 Core 上按下；无静默覆盖 |
| **G. 导出 → 全新 Core 重新导入** | `export --receipt .aaos-sync/cursor.json --output <exported>` → `archeaxis.vault-sync-export/v1`，files **11**（detached 的 `A/同名.md` 不导出）；导出目录 `.obsidian/types.json` 重建（`done:checkbox,due:date,title:text`）；全新 core DB `import` → members **11**、documents **9**；`Index` 4 条 resolved（中文数学/参考新版/新笔记/B同名）+ 缺失 1；新笔记 3 条 resolved；AAOS新文档 2 条 resolved | 11 个导出文件 SHA 逐字节 == 连接中 Vault；全新 Core 逐篇 `_markdown` == 导出 Markdown；AAOS 编辑文本、两种冲突结果都随导出进入新 Core |
| **H. worker-less Core** | 无 `text_worker` 启动：`POST /api/v1/vault/members` → **200**（`schema=archeaxis.vault-members/v1`、importable 2、excluded 1）；`GET /api/v1/jobs/absent` → 404（确认确为 projection router）；真实 CLI `import` → 9 members/8 documents；`sync` 首轮 unchanged 9、二轮 9 | 修复后成立；修复前同一处 404（§5） |

固定 ID 示例（本次 run）：`研究/中文数学` doc `doc_req_4fdd9e10…`、`Index` doc `doc_req_31be5734…`、`B/同名` doc `doc_req_e4911bb1…`、`研究/副本` doc `doc_req_dce3693c…`、`研究/新笔记` doc `doc_req_dbb77f32…`、`AAOS新文档` doc `doc_req_b07b2c46…`；跨轮保持同一文档 ID（import → external pull → AAOS edit/conflict resolve），只有内容/版本变化。

### 真实修复（本轮唯一产品代码改动）

**问题（按下读数）**：`archeaxis_vault` 的 import/sync 第一步是 `POST /api/v1/vault/members`（`scripts/ingest/obsidian_vault.py:classify`）。R14 的 handler 是无状态纯函数（不读盘、不需要 worker），却只挂在 `runtime::router`；`archeaxis-api` 在不带 `text_worker` 的启动形态（`main.rs` 用 `archeaxis_api::projections(store, false)`）下没有这条路由。实测：worker-less Core 上 `POST /api/v1/vault/members` → **404**，CLI import 无法开始（读数：`.project-local/runs/b05-compat/explore_members.log`；探针修前红见 §5）。

**最小修复**：
- `crates/archeaxis-api/src/lib.rs`：在 `projections_base` 的 routes 链上挂 `.route("/api/v1/vault/members", post(crate::runtime::vault_members))`（两种启动形态共用该 builder）。
- `crates/archeaxis-api/src/runtime/mod.rs`：handler 与 `VaultMembersBody` 改为 `pub(crate)`；移除 runtime router 内的重复 `.route(...)`（否则 axum 重复注册）。其余 vault 路由/语义/响应结构不变（R12/R13 依赖 executor，未动）。
- 新测试 `crates/archeaxis-api/tests/contract_vault_members_workerless.rs`：worker-less `projections(store,false)` 上 R14 返回 200 且分类正确（note/attachment/app_config/`../escape.md` 拒绝）、错误方法返回 405 证明确已挂载、空列表/未知字段 422、4 条 runtime-only 路由仍 404。
- 修后：release Core 重建成功（`child_exit=0`，`Finished release profile in 1m30s`），探针 worker-less 阶段转绿；见 §5。

无其它产品代码改动：主纵切（拉取/推送/冲突/版本/导出/重导入）在当前源码上全部按既有设计工作，**没有**为它新造平行模块、第二存储或 mock transport。

## 4. 测试运行读数

| run-id（`.project-local/runs/be268a2d33/<run-id>/`） | 命令（真实执行） | 子命令退出 | 读数 | dev.py 状态 |
| --- | --- | --- | --- | --- |
| `b05-core-build-r14b-20261225` | `scripts/ci/cargo_test.bat build --release --locked --offline -p archeaxis-api`（经 `dev.py --qualify-core-build`） | 0（编译成功，1m30s） | 产物 27,808,768 B / `sha256=7fa9ca9e…`（修复后首建） | `INVALIDATED`（exit 3）：构建期间并行 teammate 改动使 `source_patch_sha256` 由 `76166eb8…` 变 `3ebfd2f1…`；`core_build` 字段未写入 |
| `b05-obsidian-real-roundtrip-c-20261225` | 探针（见 §1/§3）；**最终证据** | 0 | **219 checks / 219 passed**；`result.json` `ok:true`；`executed_binary.sha256=174082a9…`、`stable_during_run:true`；24.0s | **`LOCAL_PASS`（exit 0）**：`source_consistent:true`，source patch `1aa9a56a…` 运行前后一致 |
| `b05-rust-vault-members-b-20261225` | `cargo_test.bat test --release --offline --locked -p archeaxis-api --test contract_vault_members_workerless --test contract_vault_members --test contract_vault_links --test contract_launch_shape` | 0 | **24 passed / 0 failed**：7 launch_shape + 7 vault_links + 8 vault_members + 2 新 workerless；`source_consistent:true`；6.7s | **`LOCAL_PASS`（exit 0）** |
| `b05-rust-vault-members-e-20261225` | 同上（rustfmt 后、并行 teammate 修复编译后的复跑） | 0 | **24 passed / 0 failed**（7+7+8+2，同四文件）；`source_consistent:false`；66.8s | `INVALIDATED`（exit 3）：运行期 source patch 由 `04fb7b0e…` 变 `a9aaecf4…`；子命令 0 |
| `b05-obsidian-pytest-20261225` | `dev.py --pytest --` 8 个既有 obsidian 测试模块 + 新 wrapper（工程 venv） | 0 | **127 passed**（既有 126 + wrapper 1）in 19.75s | `INVALIDATED`（exit 3）：运行期间 source patch 变化 |
| `b05-obsidian-wrapper-ci-20261225` | 外部 CI venv 跑 `--pytest -- tests/test_b05_obsidian_real_roundtrip.py -q` | 0 | **1 passed** in 19.43s（wrapper 自动发现工程 venv 解释器并把真实探针作为子进程跑完） | `INVALIDATED`（exit 3）：运行期间 source patch 变化 |

- 既有 8 个 obsidian 模块在工程 venv 下：`126 passed in 1.89s`（直接运行读数另存 `.project-local/runs/b05-compat/obsidian-existing-126.log`）。
- **二进制来源（共享路径被并行 cargo 多次重写）**：`b05-core-build-r14b` 首建 `7fa9ca9e…`（27,808,768 B；首跑探针 `b05-obsidian-real-roundtrip-20261225` 在其上也是 219/219 绿，含 worker-less 阶段，dev 因并行改动 `INVALIDATED`）；随后 `b05-rust-vault-members-b` 时段（22:57:20）共享 bin 被 cargo 重写为 `d7452c62…`（`b05-obsidian-real-roundtrip-b-20261225` 在其上 219/219，dev `INVALIDATED`）；再后并行 teammate 的 cargo 构建把共享 bin 重写为 **`174082a9…`（27,977,216 B）**。**最终 `-c` 探针运行的就是 `174082a9…`**（`stable_during_run:true`），并把实际执行副本留在 `artifacts/obsidian-roundtrip/archeaxis-api.tested.exe`；共享路径之后被谁再次重建都不改变本回执的二进制绑定。最新二进制此前曾在 27,808,768/27,977,216 B 间变化（teammate 新增代码），故引用二进制一律以 sha 为准。以上均为实测 sha/时间；只有 `b05-core-build-r14b` 用了 `--qualify-core-build` 命令（因源码并发变化未写入 `core_build`），**不主张其它构建的 Core 资格**；`-c` run 的 `source_consistent:true` 只说明其 24.0s 运行期内源码快照等于 `source_patch_sha256=1aa9a56a…`。
- **环境缺口（诚实记录）**：外部 CI venv 没有声明依赖 `markdown-it-py`（`pyproject.toml` 有 `markdown-it-py>=4.2,<5`）。直接在其下收集 `tests/test_obsidian_vault_sync.py` → exit 2，`ModuleNotFoundError: No module named 'markdown_it'`（`.project-local/runs/b05-compat/ci-venv-gap.log`）。既有 obsidian 模块因此需工程 venv；新 wrapper 测试在 CI venv 下通过（内部用工程 venv 跑 CLI）。
- 所有 `INVALIDATED` 均因**共享工作树上并行 teammate 的改动**导致 `source_consistent:false`，不是断言失败：表中 `b05-core-build-r14b`、`b05-rust-vault-members-e`、`b05-obsidian-pytest`、`b05-obsidian-wrapper-ci` 的 `child_exit_code` 全为 0；另有首跑 `b05-obsidian-real-roundtrip-20261225` 与 `-b` 探针也是 219/219 + `INVALIDATED`（child 0）。**`b05-rust-vault-members-b` 与 `b05-obsidian-real-roundtrip-c` 是 `source_consistent=true` 的 `LOCAL_PASS`**。没有 commit，故不声称任何固定提交的通过（`dirty:true`，绑定的是 `source_patch_sha256`）。
- **rustfmt 与 Rust 复跑**：`b05-rust-vault-members-b` 通过后只对新 Rust 测试文件做了 `rustfmt`（空白/换行重排，无逻辑变化）。之后 `b05-rust-vault-members-c-20261225` / `-d-20261225` 两次复跑都在 `crates/archeaxis-api/src/runtime/mod.rs:1378 job_capability_disabled_refusal` 编译失败（`E0521: borrowed data escapes outside of function`，child 101）——该函数属于并行 teammate 当时正在编辑的 B01/capability 相关部分，不是本轮的 vault 改动；日志保留在 `.project-local/runs/b05-compat/rust-vault-{c,d}.log`。共享树恢复可编译后，`b05-rust-vault-members-e-20261225` **同样 24 passed / 0 failed（child 0）**，只是运行 66.8s 内 source patch 变化使 dev `INVALIDATED`；因此 rustfmt 后的测试内容也被实跑通过，**`LOCAL_PASS` 以 `-b` 的 `source_consistent:true` 为准**。稳定树上仍应再跑一次 §4 的 Rust 命令。

## 5. 修复的“按下过”反例读数

1. **修复前**：worker-less Core（`archeaxis-api.exe`，旧 release `sha256=dc246d4bbe30ff892bc06e63be18cb214c4475b80f89272a35e7f784abef85fc`，22:27 构建、紧随 `31f0480b` 提交（22:25），且 `git diff 31f0480b..HEAD -- crates` 为空）上 `POST /api/v1/vault/members` → **404**（`.project-local/runs/b05-compat/explore_members.log`）。同一 worker-less Core 的 `/api/v1/system/version`、`/api/v1/ingest-batches?limit=1` 均 200，`/api/v1/jobs/absent` 404。
2. **修复前整探针**（旧 binary）：**213 checks，212 passed，第 213 项红**：`worker-less Core serves R14 vault member classification: 404`（`.project-local/runs/b05-compat/prefix-root/result.json`；`candidate.core_binary.sha256=dc246d4b…`）。前 212 项（含 2 轮外部/AAOS 改动、2 次冲突、导出重导入）在旧 binary 上全绿——说明修复只解锁 worker-less 入口，不改变既有行为。
3. **修复后**：同探针（新 binary `174082a9…`）219/219 绿；worker-less 阶段：R14=200、import 9/8、sync 9/9、jobs 仍 404；新 Rust 测试 2 passed（另 8+7+7 既有 contracts 同 run 通过）。
4. 修复首轮编译曾因 `VaultMembersBody` 私有（`private type`）失败；把该 DTO 一并改 `pub(crate)` 后编译通过。该失败读数保留在 `.project-local/runs/b05-compat/build-r14.log`。

## 6. 损失报告、冲突语义与旧版本处置

- **导入保真**：8 篇 note 的 Core Markdown 与源文件逐字节相同（frontmatter、中文、行内/块级公式、`^block` 后缀）；tags/属性类型读回为 Core properties；`^def-001` 命名块有稳定 block ID，并在外部编辑后保持该 block ID 与后缀。
- **链接投影损失（Core 返回）**：`only_same_batch_connected_wikilinks_and_verified_named_blocks_or_plain_atx_heading_sections`、`unverified_heading_sections_are_unresolved`、`no_worker_conversion_or_knowledge_admission`；缺失目标 `待补条目` 保持 `unresolved/missing_target`（Index 与新笔记各 1），未静默丢弃；`removed_relations=2` 随新关系写入。
- **排除项**：`.obsidian` 不进 Core 成员（`excluded` 明示）；属性类型通过单独 attrs 保留，导出时重建 `.obsidian/types.json`。
- **删除与重命名**：删除的 `A/同名.md` → `removed_from_vault` + `retained_document`，Core 文档与 Markdown 仍可读，cursor `detached:true`，导出跳过；重命名 `资料/参考资料.md → 资料/参考新版.md` 按“唯一内容摘要 + 同后缀”识别，保留原文档 ID/版本，cursor 存 `move_proof`，Index 链接经该 witness 解析到新路径。
- **冲突**：仅当外部与 AAOS 都偏离共同基线才报；报冲突后**两侧都不写**（外部文件字节与 Core 当前文档逐字节保持），重复扫描 `conflict_id` 稳定；`--resolve` 必须引用上一次报出的 `conflict_id`，整文件二选一：选 `vault` → 拉入并升一版；选 `aaos` → 推回 Vault。败方字节两路都保留：`vault_source` 是可回读的不可变 source；AAOS 败方保留为版本历史（`/versions/{n}`）。
- **旧版本**：中文数学 v1/v2、Index v1、任务 v1、B/同名 v1/v2、副本 v1 均可读回各自当时的 Markdown；v3/v2 等当前版本与来源 `source_revision` 严格绑定。
- **真实缺口（未修、已记录为损失）**：AAOS 侧 `POST /api/v1/documents` 新建并用 `--add-document` 推出的 `AAOS新文档.md`，Core 里 `edge_count=0`——其正文中的 `[[Index]]`、`[[研究/中文数学]]` 是字面 Markdown，不生成 Core document relation；需要该文再次经过 Vault import/pull 投影（本探针 G 阶段重新导入后 2 条均解析为 `resolved_reference`）。这不影响字节交换，但不是双向链接等价。
- **未覆盖格式**：Bases 查询执行、视图/富文本完整节点（表格/代码块高亮/脚注等）、模板、Canvas、嵌入解析、插件状态、Obsidian 原生 Sync/后台监听。

## 7. 与 37×5 旧账的关系、未验项与边界

- **旧账原样**：`docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json` 未改；`37 platforms × 5 directions = 185`，**104 PARTIAL / 81 NOT_EXECUTED** 保持；Obsidian 的 import/export/external_aaos_external/aaos_external_aaos/incremental_sync 仍全部 `PARTIAL`。本轮提供的是可复跑的当前源码 A2 证据与一个真实修复，不是对矩阵条目的升级；按 `promotion_rule`，AAOS 合成/本机结果不能把外部平台方向升为 PASS（且本轮未固定外部应用版本、无 A3/A4）。
- **不增能力 ID / F 数**：未新增平台、能力 ID、F 编号或第二个存储。
- **未验/剩余**：
  1. 未启动真实 Obsidian 1.13.7（A3）做原生读回/反链/Bases 视图；历史 Obsidian 原生回执未在本轮重跑。
  2. AAOS 新建文档的 wikilink 不生成 Core relation（见 §6）；`--add-document` 只做字节推送。
  3. 冲突为整文件二选一，无三方合并/逐块合并 UI。
  4. 重命名仅识别“内容保持不变 + 同后缀 + 唯一摘要”；改名并改内容、非唯一内容的移动不会猜，沿用既有 unproved/retry 语义（本轮未重测该分支，既有单测覆盖）。
  5. 并发外部编辑/真实文件监听/系统级 Vault 同步（Obsidian Sync）未做；本轮是显式 `sync` 调用。
  6. 跨 restores/epoch、工作区备份恢复后重建未在本轮重跑（历史证据另存）。
  7. 外部 CI venv 缺 `markdown-it-py`，既有 obsidian 模块在该 venv 无法收集；本轮用工程 venv，CI venv 只跑通新 wrapper。
  8. 多数 dev.py 运行因共享工作树并行改动被标 `INVALIDATED`（仅 `b05-rust-vault-members-b` 与最终探针 `b05-obsidian-real-roundtrip-c` 为 `LOCAL_PASS`）；没有 commit，绑定的是 `source_patch_sha256` 的 dirty 工作树，lead 合并后需在稳定树上重跑 §3/§4 命令。
  9. 真实 Windows 安装态宿主/Owner 签收（A4）未做。
- **重建影响**：共享 release 路径 `.project-local/build/cargo/release/archeaxis-api.exe` 的 sha 在本轮依次为旧 `dc246d4b…`（本轮前）→ 修复首建 `7fa9ca9e…` → `d7452c62…` → 最终测试字节 `174082a9…`（27,977,216 B）。`174082a9…` 的执行副本固定保存在最终 run artifacts（`archeaxis-api.tested.exe`），故共享路径之后被谁重建（已观察到继续变化）都不改变本回执绑定。此前其它队友绑定旧 `dc246d4b…` 的读数仍只对那份旧 binary 有效；最终验证需重新绑定新 binary 或在稳定树上重建后重跑相关 receipt。

## 8. 改动文件清单（本轮 B05）

| 文件 | 角色 |
| --- | --- |
| `crates/archeaxis-api/src/lib.rs` | 修复：R14 路由挂到 `projections_base`（+ 注释）；仅 5 行，位于他人 concurrently 改动之外的独立 hunk |
| `crates/archeaxis-api/src/runtime/mod.rs` | 修复：`vault_members` / `VaultMembersBody` 改 `pub(crate)`；移除重复 route；注释说明由 projections 挂载 |
| `crates/archeaxis-api/tests/contract_vault_members_workerless.rs`（新） | Rust 合同测试：worker-less R14 200/405/422 + runtime-only 404 |
| `scripts/probes/b05_obsidian_real_roundtrip.py`（新） | 真实 Core + CLI 的 3-DB 纵切探针（219 checks；退出码 0/1/2；写 `result.json`） |
| `scripts/probes/fixtures/b05-obsidian-vault/**`（新，10 文件） | 初始真实合成 Vault 样本（中文/公式/块/属性/同名/重复/附件/类型登记） |
| `tests/test_b05_obsidian_real_roundtrip.py`（新） | pytest 包装：有 release Core 与 markdown-it-py 解释器时执行真实探针并断言关键读数；缺失时有理由地 skip |
| `workspace/intake/20261225-dsh-backend/B05-OBSIDIAN-ROUNDTRIP-EVIDENCE.md`（新） | 本交接 |

未改：`docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json`、`frontend/src`、DOT 工作树、其它任务文件。初版 `b05-core-build-r14` 编译失败日志与 `prefix-root` 修前读数保留在 `.project-local/runs/b05-compat/`（不进 Git）。

## 9. 复跑提示

- 探针 `--workdir` 必须是新目录；默认写 `result.json`，stdout 最后一行是摘要 JSON；`--core-binary`/`--python` 可覆盖。
- 运行探针的 Python 必须能 `import markdown_it, yaml`（工程本地 uv venv 即可）；若在外部 CI venv 下只跑 `tests/test_b05_obsidian_real_roundtrip.py`，它会自动寻找工程 venv 解释器。
- 探针不依赖网络/真实模型/Obsidian 应用；启动的 Core 只用临时 DB 与本地 text worker（仅作路由挂载条件，不发任何转换任务），退出走 `/api/v1/system/shutdown` 优雅关闭。
- 冲突扫描返回 CLI exit 2 是设计语义（`sync` 有未决项），不是崩溃；解决后 exit 0。
