# R3 公开文档私有证据死链修复与公开验收索引（2026-12-25）

任务：`task-16` / `docs-links`。工作树 `work/aaos-dsh-backend-20261225`，HEAD `1e0e77ec`（tree `2dc1fc2f`，merge of `9c2a4684` + `9b8fef0b`）；clean 合并候选 `work/aaos-dsh-backend-20261225-merge` @ `0ecadc66`（tree `9245f076`）。未 commit / push / stash / reset；未碰 DOT worktree。

## 1. 结论

- 公开文档中指向私有本地证据目录 `workspace/intake/20261225-dsh-backend/**` 的引用已全部替换为公开索引 `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md` 的对应锚点/公开路径；原私有日志、README、矩阵、逐项报告**未删除、未移动、未改写**。
- 修复后 tracked Markdown（私有目录外）检索 `workspace/intake/20261225-dsh-backend`：**0 个文件**（修复前 6 个文件、15 行、24 个路径字符串）。
- 新索引：公开、脱敏；**123** 个本地链接全部可解析、**23** 个显式 `<a id="...">` 锚点全部存在；无 Windows 盘符绝对路径、无 UNC、无 `.project-local`、无私有 intake 路径、无凭据材料。
- 门禁：`check_document_authority.py` **exit 0**；聚焦 pytest **97 passed / 0 failed**（`dsh-r3-docs-links-02` 与最终状态复跑 `dsh-r3-docs-links-03`，均 `LOCAL_PASS`、`source_consistent=true`、`dirty=true`，因并行 R3 编辑）；`check_authority_sha_consistency.py` **exit 1**（3 条分支级原因，与修改前基线相同，非本轮引入）。
- **未冒通过**：R2 读数绑定 `34bbe6e6`；合并 `9b8fef0b` 后的候选头 `1e0e77ec`/`0ecadc66` 尚缺干净同树全量重跑，索引与公开文档统一标 `PENDING_R3_VERIFICATION`；第三轮外发授权桥接、模型 provider registry 进行中、未计入。

## 2. 精确计数（修复前 → 后；与“4 份文档 19 处”口径差异）

**修复前实测**（`git show HEAD:<file>`，6 个公开文件，排除私有目录）：

| 文件 | 私有路径出现次数 | Markdown 链接目标 | inline code 路径 | 行号 |
| --- | ---: | ---: | ---: | --- |
| `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md` | 14 | 14 | 0 | 10545、10547、10548、10549、10550、10551、10557 |
| `docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md` | 3 | 3 | 0 | 12、13 |
| `docs/current/AAOS-MOBILE-ASSET-CONTRACT.md` | 1 | 1 | 0 | 135 |
| `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` | 2 | 0 | 2 | 1947、1960 |
| `mobile/DOT-20261225-SUP044.md` | 3 | 1 | 2（同一行第 79 行） | 29、79 |
| `mobile/README.md` | 1 | 1 | 0 | 14 |
| **合计** | **24** | **20** | **4** | **15 行 / 6 文件** |

- 用户口径“4 份文档 19 处”与实测不一致：实测 **5 份文档有 20 个 Markdown 链接目标**；另 **2 份文档有 4 个 inline code 路径**（位于 3 行：HTTP 合同 §71/§72 各 1 个；mobile/DOT 第 79 行一行内 2 个）。故按路径字符串计为 **6 文件 15 行 24 处**；按“行”计 inline code 为 3 行。不要把它简写成“4 份 19 处”或“5 份 20 处（含全部）”。
- 与 lead 的中间口径差异：我上一轮把 inline code 按“行”报成 3 处、总数 23；按路径对象精确复核为 **4 个 inline code 路径、总数 24**。已在索引 §6 与本报告更正。

**修复后实测**：

| 文件 | 指向公开索引的链接数（锚点） |
| --- | ---: |
| `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md` | 14（overview、status-matrix、verification、b01×2、b02-b03、b04×3、b07、b10、b12、verification、status-matrix） |
| `docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md` | 3（overview、verification×2） |
| `docs/current/AAOS-MOBILE-ASSET-CONTRACT.md` | 1（b07） |
| `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` | 2（b04、b08-b09） |
| `mobile/DOT-20261225-SUP044.md` | 2（b07×2；第 29 行原链接 1 个 + 第 79 行两处 inline 路径合并为 1 个索引链接） |
| `mobile/README.md` | 1（b07） |
| **合计** | **23 个 Markdown 链接 / 6 文件** |

- 24 个私有路径字符串 → 23 个公开索引链接：唯一减少的 1 个是 mobile/DOT 第 79 行把两个 inline 路径合并成一个 B07 索引链接（该行原本不是链接）。
- 修复后 `git grep -l -I -E 'workspace/intake/20261225-dsh-backend' -- '*.md' ':(exclude)workspace/intake/20261225-dsh-backend/**'` 输出为空（0 文件）。
- 非文档文件（不在本轮写范围、见 §7）：`config/provenance/oss-reuse-crosswalk.json` 仍含 1 处（生成式 `report` 字段）；`scripts/maintenance/seal_dsh_handoff.py` 仍含私有目录默认参数/帮助文本（封存工具的来源参数）。

## 3. 逐文件/逐链接映射

### 3.1 `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md`（14 个链接，均改为同目录索引 `AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#...`）

| 原行 | 原链接文字 | 原私有目标 | 新锚点 |
| ---: | --- | --- | --- |
| 10545 | DSH 非界面交付 | `workspace/intake/20261225-dsh-backend/README.md` | `#overview` |
| 10545 | 04-TASK-MATRIX.csv | `.../04-TASK-MATRIX.csv` | `#status-matrix` |
| 10545 | FINAL-VERIFICATION.md | `.../FINAL-VERIFICATION.md` | `#verification` |
| 10547 | B01 审计 | `.../B01-EXECUTION-PATH-PERMISSION-AUDIT.md` | `#b01` |
| 10547 | FSRS 隔离 | `.../B01-FSRS-WRITER-ISOLATION.md` | `#b01` |
| 10548 | B02-B03 证据 | `.../B02-B03-EVIDENCE.md` | `#b02-b03` |
| 10549 | B04 合同 | `.../B04-BLIND-BENCHMARK-CONTRACT.md` | `#b04` |
| 10549 | B04 证据 | `.../B04-TEST-EVIDENCE.md` | `#b04` |
| 10549 | 旧复测证据 | `.../B04-RETEST-CONTRACT-EVIDENCE.md` | `#b04` |
| 10550 | B07 证据 | `.../B07-MOBILE-SUP044-ASSET-AUTHORITY.md` | `#b07` |
| 10551 | B10 报告 | `.../B10-SUPPLY-CHAIN-AND-GOVERNANCE.md` | `#b10` |
| 10551 | B12 | `.../B12-TRACEABILITY-EVIDENCE.md` | `#b12` |
| 10557 | R2-FINAL-VERIFICATION.md | `.../R2-FINAL-VERIFICATION.md` | `#verification` |
| 10557 | 04-TASK-MATRIX.csv | `.../04-TASK-MATRIX.csv` | `#status-matrix` |

原链接文字全部保留；同句中的公开链接 `[手机资产合同](../current/AAOS-MOBILE-ASSET-CONTRACT.md)` 原样保留。

### 3.2 `docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md`（3 个）

| 原行 | 原链接文字 | 原私有目标 | 新锚点 |
| ---: | --- | --- | --- |
| 12 | DSH 非界面交付 | `.../README.md` | `#overview` |
| 12 | 最终验证 | `.../FINAL-VERIFICATION.md` | `#verification` |
| 13 | R2 最终验证 | `.../R2-FINAL-VERIFICATION.md` | `#verification` |

### 3.3 `docs/current/AAOS-MOBILE-ASSET-CONTRACT.md`（1 个）

| 原行 | 原链接文字 | 原私有目标 | 新目标 |
| ---: | --- | --- | --- |
| 135 | B07 真机验收 handoff | `.../B07-DEVICE-ACCEPTANCE-HANDOFF.md` | `AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b07` |

### 3.4 `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`（2 个 inline code；lead 二次确认追加写范围）

| 原行（修复时） | 原文 | 现文 | 当前行（并发 R3 插入后） |
| ---: | --- | --- | ---: |
| 1947 | `` `workspace/intake/20261225-dsh-backend/B04-BLIND-BENCHMARK-CONTRACT.md` `` | `[B04 公开验收索引](AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b04)` | 1991 |
| 1960 | `` `workspace/intake/20261225-dsh-backend/B08-B09-EXTENSIONS-MCP-CONTRACT.md` `` | `[B08/B09 公开验收索引](AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b08-b09)` | 2004 |

该文件同时被并行 R3（egress-bridge / model-provider）修改其它段落（新增 §74 等）；本轮在该文件只改上述 2 处，未改其他段/路由计数/权威。逐词 diff 核对：两行除该子串外无本轮改动。

### 3.5 `mobile/README.md`（1 个）

| 原行 | 原链接文字 | 原私有目标 | 新目标 |
| ---: | --- | --- | --- |
| 14 | B07 真机验收 handoff | `.../B07-DEVICE-ACCEPTANCE-HANDOFF.md` | `../docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b07` |

### 3.6 `mobile/DOT-20261225-SUP044.md`（1 个链接 + 2 个 inline code 路径）

| 原行 | 原内容 | 新内容 |
| ---: | --- | --- |
| 29 | `[B07 真机验收 handoff](../workspace/intake/20261225-dsh-backend/B07-DEVICE-ACCEPTANCE-HANDOFF.md)` | `[B07 真机验收 handoff](../docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b07)` |
| 79 | `新增：mobile/build-assets-manifest.mjs、workspace/intake/.../B07-DEVICE-ACCEPTANCE-HANDOFF.md、workspace/intake/.../B07-TASK11-PROTOCOL-ASSETS.md`（两处 inline code） | `新增：mobile/build-assets-manifest.mjs；B07 真机验收待办与协议资产摘要见 [B07 公共验收索引](../docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b07)（原真机 handoff/协议资产细目为本地私有证据，不随公开包发布）。` |

## 4. 新公开索引

- 路径：`docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md`；大小 41,782 B；SHA-256 `8af2b7ab41791ef73c4d5062b387a7da8b1d08fbd1c809369bbcbfea24ec6631`（本报告终稿写入时点；索引 §6 的扫描结果行曾出现字面 `.project-local`，为通过脱敏扫描已改为“本地证据根路径”，故早先记录的 `c26accb3…` 已被本终稿哈希取代）。
- 显式锚点 23 个：`overview`、`status-matrix`、`verification`、`b00`–`b14`、`b02-b03`、`b08-b09`、`limits`、`r3`、`reproduce`。
- 结构：候选身份/证据边界；B00–B14 状态总览；R2 11 个最终 run 的 run-id/真实计数 + R1 补证 run；逐 B01–B14 实际状态/公开合同与测试路径/读数/未完成项；未完成与阻断汇总；R3 状态；复跑入口。
- 已写明的未完成/阻断（不冒 PASS）：真实模型 `NOT_INVOKED`/真人盲评 `NOT_EXECUTED`；真机、手机 6 视觉 0/6（`MOBILE_VISUALS_PENDING`）、整页/单文件/系统分享未验；原生 Tauri 宿主未建（`@radix-ui/react-select` TS2307、Tauri 离线缺 `serde_json=1.0.157`）；B04 无结果写入路由、benchmark 未进 JSONL archive；B05 仅 Obsidian、Anki 等未做；B06 仅 F09；B08 只读 manifest；B09 MCP stdio 未验；B10 的 SHA 一致性分支级 FAIL/Radix 缺包/Motion 通知；B11 仅 Core；B13 合成夹具且科学家复算仅驱动侧；B12 132 含重复；全部仅本地 A1/A2；合并后同树重跑 `PENDING_R3_VERIFICATION`。
- 链接卫生：123 个本地链接全部解析成功；索引无 `http(s)` 外链；无盘符绝对路径、无 UNC、无 `.project-local`、无私有 intake 路径、无凭据材料。正文只写“本地 ignored 证据根”，不写本机路径或原始日志。
- 索引哈希：`8af2b7ab41791ef73c4d5062b387a7da8b1d08fbd1c809369bbcbfea24ec6631`（**以提交前最终 `Get-FileHash` 复核为准**；其后若由 lead 更新 R3 run-id，哈希会变化，需重算并记录）。

## 5. 改动文件与未动范围

**本轮写入（8 个文件：6 处公开文档修复 + 1 新公开索引 + 1 私有报告）**

1. `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md`（新增，公开）
2. `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md`（14 个链接）
3. `docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md`（3 个链接）
4. `docs/current/AAOS-MOBILE-ASSET-CONTRACT.md`（1 个链接）
5. `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`（仅 2 个 inline code → 链接；文件其余改动属并行 teammate）
6. `mobile/README.md`（1 个链接）
7. `mobile/DOT-20261225-SUP044.md`（1 个链接 + 第 79 行 2 个 inline code 合并）
8. `workspace/intake/20261225-dsh-backend/R3-DOCS-LINK-REPAIR.md`（本报告，私有）

**未动**：`frontend/src`、Rust、Tauri、`contracts`、`SUP-044`/`SUP-045` 权威文件、`docs/current/AAOS-ACTIVE-EXECUTION.json`、私有证据目录内原日志/README/矩阵/专项报告（未删/未移/未改）、其他 teammate 文件、DOT/MUSE worktree、真实库/模型/设备。未 `git commit/push/stash/reset`。工作树另有 egress-bridge / model-provider 的并行未提交改动，与本轮无关。

## 6. 门禁与实测读数

### 6.1 文档/权威门禁（直接运行，CI Python 3.12.13）

| 命令 | 修改前 | 修改后 | 说明 |
| --- | --- | --- | --- |
| `python -B scripts/ci/check_document_authority.py` | exit 0 | **exit 0** | 输出 `document authority: single current record, root references resolve, in-repository hashes checked ... coverage complete`；新索引未登记 live entry 也不产生 drift |
| `python -B scripts/maintenance/check_authority_sha_consistency.py` | exit 1（3 条） | **exit 1（同 3 条）** | 分支级既有条件：`authority overlay has no valid current main claim`；`git HEAD differs from origin/main (1e0e77ec… != e094837a…)`；`authority record commit does not match git HEAD (1df9588a… != 1e0e77ec…)`。非本轮引入，未绕过/未 commit |

### 6.2 `dev.py` pytest

| run-id | 命令/目标 | 状态 | 读数 | 备注 |
| --- | --- | --- | --- | --- |
| `dsh-r3-docs-links-01` | `--pytest -- tests/test_documentation_authority_index.py tests/test_truth_authority_supersession.py tests/test_authority_routes.py ... -q` | exit 4 | `file or directory not found: tests/test_authority_routes.py`；no tests ran | 命令路径写错；保留失败记录，不作通过证据 |
| `dsh-r3-docs-links-02` | `--pytest -- tests/test_documentation_authority_index.py tests/test_truth_authority_supersession.py tests/workflow/test_authority_routes.py tests/workflow/test_document_authority_gate.py tests/test_authority_sha_consistency.py -q` | **`LOCAL_PASS`，exit 0** | **97 passed in 2.81s**（0 failed） | `source_consistent=true`；`dirty=true`、`source_patch_sha256=99b4b875b14dbf3c417f2776bb7981e8be16dbb57e926474c9ed53433e0504b3`；HEAD `1e0e77ec`；started 23:50:32、ended 23:50:41。**运行期树上有并行 R3 未提交改动，故不是干净候选回执**；日志在 `.project-local/runs/be268a2d33/dsh-r3-docs-links-02/logs/execution.log` |
| `dsh-r3-docs-links-03` | 同 `02`（最终文档状态复跑） | **`LOCAL_PASS`，exit 0** | **97 passed in 2.31s**（0 failed） | `source_consistent=true`；`dirty=true`、`source_patch_sha256=832b410565bc7f021c2ae2a24c9332cede7bc1e703b5c5fd03efcd5b54ba22e3`；HEAD `1e0e77ec`；started 23:52:28、ended 23:52:35。仍含并行 R3 未提交改动，**不是干净候选回执**；日志在 `.project-local/runs/be268a2d33/dsh-r3-docs-links-03/logs/execution.log`。索引 §6 引用 `02`（首个 LOCAL_PASS）；`03` 是其后仅索引措辞/本报告（untracked）变化后的复跑，读数相同 |

### 6.3 链接扫描（脚本，落盘证据）

- 脚本：`.project-local/runs/be268a2d33/r3-docs-links-scan/scan.py`；输出：同目录 `scan-output.txt`（SHA-256 `019596077f8356c16844d86e9a640bee768747acf0d47bd39191749a49a43136`）；修订 `.project-local` 字面后重跑输出逐字节相同、`RESULT: PASS`。
- 结果 **RESULT: PASS**（exit 0）：
  - A. tracked Markdown（私有目录外）含私有路径：**0**；
  - B. 6 个公开文档指向公开索引的 Markdown 链接：**23**（UI-FIRST 14、INTEGRATION 3、MOBILE-ASSET 1、HTTP 合同 2、mobile README 1、mobile DOT 2）；所有目标文件与锚点都存在；
  - C. 索引本地链接 **123** 个，显式锚点 **23** 个，missing **0**；
  - D. 索引脱敏：drive-absolute none、UNC none、private-intake-path none、`.project-local` none、凭据模式 none。

> 说明：首次扫描在索引 §6 的“无 `.project-local`”自述句命中 `.project-local` 字面（并非路径泄漏）；已改为“无本地证据根路径”，重跑 `RESULT: PASS`、输出哈希不变。
- `git diff --check -- <6 公开文档>`：exit 0（无空白错误）。

## 7. 遗留 / 待集成方决定

1. **合并后同树重跑**：`1e0e77ec` / `0ecadc66` 尚未有干净同树的 R2 全量重跑；索引/公开文档已标 `PENDING_R3_VERIFICATION`，需 lead/集成方以新 run-id 补证，不得用 `34bbe6e6` 旧 run 直接代签。R3 并行工作（egress bridge、model provider）尚在树中未提交，索引只标“进行中、未计入”。
2. **非文档私有引用**（不在本轮写范围，未改）：
   - `config/provenance/oss-reuse-crosswalk.json` 第 169 行 `refresh_20261225.report` = `workspace/intake/20261225-dsh-backend/B10-R2-SUPPLY-CHAIN-REPAIR.md`。这是在 clean 分支也存在的公开 tracked JSON 里的 provenance 字段（不是 Markdown 链接）；改动需同步 B10 的 crosswalk/manifest 摘要/测试（`test_oss_reuse_artifact_manifest` 等），建议由 B10/集成方决定是否脱敏/再生。
   - `scripts/maintenance/seal_dsh_handoff.py` 默认 `--evidence-source` 与帮助文本引用私有目录；属封存工具读取私有证据的预期参数，建议保留并在公开说明中标注这是本地工具。
3. **公开文档中的旧提交号（未改，非链接修复范围）**：`docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md` 第 13 行仍写 clean 分支 `8bbb5d04`；当前 clean 头为 `0ecadc66`。`AAOS-UI-FIRST-EXECUTION-20261009.md` 的 R2 段仍写合并 `6f32dc8b`；最新已合入 `9b8fef0b`。公开索引 §1 已说明最新候选身份；如需把历史段改成最新提交号，请 lead/集成方统一处理，不要与本次链接修复混为一谈。
4. **`check_authority_sha_consistency.py` 分支级 FAIL**：与基线完全一致；只有合并到 main / 主线上运行才可能转绿，不能用本轮改动或 `--no-verify` 等方式绕过。
5. **R2 读数归属**：索引 R2 表绑定 `34bbe6e6`；B02/B03 表绑定第一轮 `31f0480b`；均未移签。R3 聚焦 pytest 的 `dirty=true` 需在最终干净候选重跑后才可作为候选门禁。
