# R4 公开验收索引状态校对报告（2026-12-26）

**任务**：`task-21`（R4: 公开验收索引状态冲突清理）。**工作树**：`work/aaos-dsh-backend-20261225`，基于 dev `e05e1d3c` / clean `692be2cd`（R3 冻结 `9c677ebd` / `df6754f2` 后增量合并 DOT `19647549`）。**R4 进行中**：本报告只做公开索引状态校对与文档门禁，不改产品代码，不把 R4 计为通过。**未 commit / push / stash / reset**。

## 1. 结论

- 已修 `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md` 中所有与 R3 最终状态、R4 当前状态、候选身份冲突的旧表述：R3 由“时点/尚未提交/未重跑全量/并行进行中/未计入”改为“**R3 已完成、已提交、已定向复跑、已封存**”；R4 统一标为“**进行中（未计入；最终由 lead 更新）**”，不写成通过。
- 保留全部历史身份与读数：R2 `34bbe6e6` / clean `2842f53f` 绑定、R1 `31f0480b` 绑定、R3 `a831d861` / clean `b1db29fb` / 文档同步 `df6754f2` / 冻结 `9c677ebd`；R3 的 `dsh-r3-final-*` 回执仍绑 R3 提交，**不移签给 R4**。中间候选 `1e0e77ec`/`0ecadc66` 只作为 R3 起点历史保留，不再作为当前候选。
- R3 提交与封存身份已补入 §6.2：public 137 文件 ZIP SHA-256 `763be5984474fb485f54fb83d006c1511643ae472e5bac1d74b00d2148255ba5`；脱敏 evidence 150 文件 ZIP SHA-256 `324c154a1eb49ef58a95d62f99cc58ecc6e5ba2cc72873ec29e3e4c2c541dad9`。封存包/原私有证据未改、未删、未移；本页不含 `.project-local`、本机绝对路径、`workspace/intake/20261225-dsh-backend` 路径、原始日志或凭据。
- 另两份公开文档（`AAOS-INTEGRATION-CANDIDATE-20261221.md`、`AAOS-UI-FIRST-EXECUTION-20261009.md`）经核**不存在同类 R3 旧“未提交/未计入”状态冲突**，按任务要求**未改**（详见 §4）。
- 门禁：`check_document_authority.py` **exit 0**；聚焦 docs pytest **97 passed / 0 failed**（`dsh-r4-public-index-01`、复跑 `dsh-r4-public-index-02`）；链接/脱敏扫描 **RESULT: PASS**（本索引 123 本地链接、24 显式锚点、0 missing、0 leak）；`check_authority_sha_consistency.py` 仍 **exit 1**（3 条既有分支级原因，与 R3 基线一致，未绕过）。

**改动规模**：`git diff --numstat` = **51 insertions / 34 deletions**（仅 `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md` 一个 tracked 文件为本任务改动；工作树另有 task-19/task-20 的并行 R4 在研改动，不属本任务）。旧索引 SHA-256 `3592f7db0537e76d1f86f2c348aa4bb47c3f5867ac4ddef2f7e8e5e6be5868ac`（44,713 B）→ 新索引 SHA-256 `8aecf5f12e91f9d7396794d8b8e3b9b3c11e019ab1a039702cdeea5017b5be13`（52,673 B，255 行，CRLF）。`git diff --check` exit 0。

## 2. 修复前后逐句清单

> 原行号指修复前 `HEAD` 版本；新行号/§ 指修复后文本。清单覆盖全部 hunk；“未改”项在 §3 列明。

### 2.1 标题与 §1 候选身份

| # | 修复前（原行） | 修复后 | 原因 |
| ---: | --- | --- | --- |
| 1 | `# AAOS DSH 非界面验收公开索引（2026-12-25）`（1） | 标题追加 `；2026-12-26 状态校对` | 标明本页已做 R4 状态校对，不改原创建日期 |
| 2 | **合并基线**：最新 `origin/integration/aaos-current` `9b8fef0b`（2026-12-25 合入）（12） | R3 合并基线为当时 `9b8fef0b`；R4 已增量合并 DOT `19647549`（本地跟踪引用现为 `19647549`，未联网重查），R4 结果由 lead 更新（§8） | 旧“最新”与 R4 已合并 DOT 冲突；保留 R3 历史基线 |
| 3 | **开发/证据聚合线**：R3 实现 `a831d861`…其后仅回执/文档提交（13） | 增加 R3 冻结 HEAD `9c677ebd`；R4 增量合并后 dev `e05e1d3c`（进行中、未验证、未计入，§8） | 旧文未给 R3 最终 dev 头，且未区分 R4 |
| 4 | **可合流 clean 候选线**：R3 头 `b1db29fb`（14） | 改为 R3 代码 `b1db29fb` → 文档同步后冻结 HEAD `df6754f2`（tree `8a8707a5`）；R4 合并后 clean `692be2cd`（进行中、未验证、未计入） | 旧文把 R3 代码头当作最终 clean 头，缺 R3 文档同步头与 R4 增量 |
| 5 | **第二轮绑定提交**：… R3 定向复跑在实现提交 `a831d861`…（15） | 同句保留 R2/R3 绑定，末尾补“R3 已提交并封存（见 §6.2）” | 保留 R2 读数绑定；补 R3 最终状态 |
| 6 | **第一轮绑定提交**：… B02/B03 尚未在第二轮绑定提交上重跑…（16） | “B02/B03 未在 R2/R3 重跑，其有效读数仍来自该第一轮提交” | “尚未”会被读成 R3 后仍未决；改为 R2/R3 均未重跑的事实，仍不冒充新读数 |
| 7 | （无 R4 条目） | 新增 **R4 进行中（未计入；最终由 lead 更新）**：dev `e05e1d3c` / clean `692be2cd`；新增工作尚未完成验证与封存，本页不把 R4 计为通过，见 §8 | 明确 R4 状态，不伪造 R4 结果 |

### 2.2 §2 B00–B14 状态总览

| # | 修复前（原行） | 修复后 | 原因 |
| ---: | --- | --- | --- |
| 8 | 表头：`第三轮时点（R3）`（24） | `第三轮最终状态（R3，已提交并封存）` | 去掉“时点”措辞，标 R3 已提交/封存 |
| 9 | B00：`R3 定向复跑通过（非全量）；见 §6.1`（26） | 补“已提交并封存；见 §6.1/§6.2” | 明确 R3 终态 |
| 10 | B01：`外发授权消费端桥接 LANDED+实测（Core 12、Tauri 全量 169）；见 §6.1`（27） | `已落地并实测（Core 12、Tauri 169/1 ignored）；已提交并封存`；阻断补“真实 Tauri 窗口未验” | 用精确读数 169 passed / 1 ignored，避免“全量”被误读为全部通过 |
| 11 | B04：`R3 未重跑；旧回执仍绑 R2`（30） | `R3 部分复跑：contract_machine_retest 9、blind_benchmark_api 1；domain/backup 等未重跑，旧回执仍绑 R2` | R3 `-02-api` 36 实际含这 2 个 B04 目标，旧“未重跑”与 §6.1 冲突 |
| 12 | B06：`模型 provider registry+resolver 落地（计划/未接线）；见 §6.1`（32） | `已落地并计入（执行接线 NOT_WIRED）；F09 旧切片未重跑` | 去掉“计划”，对齐 R3 已落地并计入；保留 NOT_WIRED |
| 13 | B10：`R3 契约/文档门禁复跑 PASS；见 §6.1`（36） | 补“已提交并封存；见 §6.1” | 明确终态 |
| 14 | B11：`R3 未重跑；旧回执仍绑 R2`（37） | `R3 重建 release Core（exe de0aec94…）+ 真实 Core 26/26 steps + Tauri bin 169/1 ignored；旧 R2 exe/生命周期回执仍绑 R2；原生宿主未建` | §6.1 的 `-05-build`/`-06c-realcore`/`-04-tauri` 部分覆盖 B11，旧“未重跑”不准确；仍不称宿主已建 |
| 15 | B14：`R3 公开索引/链接修复+定向验证已落盘；见 §6.1`（40） | `已提交并封存；R4 索引校对进行中（未计入）；见 §6.1/§6.2` | “已落盘”非最终态；补 R4 在研 |
| 16 | （无表后说明） | 新增：R3 列均为 R3 最终态（dev `9c677ebd`/clean `df6754f2`，代码 `a831d861`/`b1db29fb`）；R4（`e05e1d3c`/`692be2cd`）进行中、未计入本表，见 §8 | 隔离 R3 列与 R4 在研状态 |

未改的 B02/B03/B05/B07/B08/B09/B12/B13 行：`R3 未重跑；旧回执仍绑 R2` —— 与 R3 最终报告一致（旧回执未移签），保留。

### 2.3 §3、逐项状态与 §5

| # | 修复前（原行） | 修复后 | 原因 |
| ---: | --- | --- | --- |
| 17 | §3.2 标题：`仅用于尚未在 R2 重跑的范围`（65） | `仅用于未在 R2/R3 重跑的范围` | R3 也未重跑 B02/B03 |
| 18 | B00 边界：…`R3 定向复跑见 §6.1（未重跑全部旧切片）` 表示 merge 重放后尚未取得同树全量重跑回执（86） | R3 已在 `a831d861` 完成定向复跑并提交/封存（§6.1/§6.2），但未全量重跑旧 B02–B13，全量同树重跑回执未取得；R4 进行中（§8） | 旧句未区分“已取得定向复跑/已提交”与“未有全量重跑”；保留未全量事实 |
| 19 | B01 未完成：…`本轮未改 frontend/src，src-tauri 未加 egress 命令`。第三轮正在补…**未提交、未计入本页通过读数**（95） | 注明 R3 已新增有限 Tauri `public_research_egress_grant`/`_revoke` 命令并接入桥接（仍未改 `frontend/src`、真实窗口未验、旧前端得到 `…EGRESS_REQUIRED`）；桥接已完成并随 R3 提交/复跑（`-02-api` 36 含 `public_research_egress` 12；`-04-tauri` 169/1 ignored） | “src-tauri 未加 egress 命令”“未提交/未计入”与 R3 最终态冲突；“未接/阻断”事实保留 |
| 20 | B02 边界：…`合并后的同树重跑 R3 定向复跑见 §6.1（未重跑全部旧切片）`（102） | R3 未重跑 B02 旧切片（回执仍绑 `31f0480b`）；R3 已定向复跑并提交/封存，但未全量重跑旧 B02–B13 | 旧标签易被读成“合并后未重跑”；明确 B02 未重跑且 R3 已提交 |
| 21 | B06 未完成：…`第三轮模型 provider registry 工作不改变 F09 结论，未计入`（135） | R3 provider registry/resolver 已落地并计入（`-01-domain` 31 含 `model_provider` 9；`-02-api` 36），不改变 F09 结论；执行接线 `NOT_WIRED`、SDK 未装未调用 | “未计入”已过期；保留 F09 边界与未接线 |
| 22 | B09 未完成：…`第三轮模型 provider registry / 用途与回退工作进行中、未计入`（161） | R3 已落地 MIT registry / 7 用途 resolver / 显式受控回退并计入（`-01-domain` `model_provider` 9、`-02-api` 含 `model_provider_api` 2）；执行接线 `NOT_WIRED`、SDK 全部 `installed=false` 未调用、无真实宿主/预算/云计费 | “进行中、未计入”与 R3 最终回执冲突；保留未接线/未验 |
| 23 | B10 已知未绿：…`合并 9b8fef0b 后需以新 run-id 重跑，状态 R3 定向复跑见 §6.1（未重跑全部旧切片）`（170） | 合并 `9b8fef0b` 后 R3 已以新 run-id 复跑治理/文档定向套件（`-03-pytest` 310 passed；`check_document_authority` exit 0）；未重跑全部旧切片，R2 363 passed 仍绑 `34bbe6e6`。并补 2026-12-26 复核 `@radix-ui/react-select` 仍缺 | 旧句“需以新 run-id 重跑”与 R3 已复跑冲突；旧 R2 读数绑定保留 |
| 24 | B11 未完成：…`无新 ArcheAxis.exe/便携/安装版…不冒旧候选回执`（177） | 末补：R3 仅 release Core 构建 `de0aec94…`、真实 Core 26/26 steps 与 `--bin ArcheAxis` 单测 169/1 ignored，均不构成原生宿主证据 | 防止把 R3 Core/Tauri bin 回执当原生宿主；不改变阻断 |
| 25 | B14 交付边界：…clean 合并候选 @ `0ecadc66`（196） | R3 clean 候选 @ `b1db29fb` → 文档同步 `df6754f2`；R3 冻结 dev `9c677ebd`/clean `df6754f2`；R4 两侧合并 DOT `19647549`（dev `e05e1d3c`/clean `692be2cd`，进行中、未验证、未计入） | 旧 clean 头 `0ecadc66` 已过时且被当作当前 |
| 26 | B14 回滚：`代码提交 34bbe6e6/1e0e77ec，第一轮 31f0480b 等`（197） | R2 `34bbe6e6`、R3 代码 `a831d861`/clean `b1db29fb`、第一轮 `31f0480b`；R4 合并 `e05e1d3c` 为进行中增量；`1e0e77ec` 仅作 R3 中间起点、不是最终候选 | 旧句漏 R3 实现提交且把中间合并列作回滚代码身份；保留历史起点说明 |
| 27 | B14 公开验收：合并 `9b8fef0b` 后同树全量重跑/最终封存状态：`R3 定向复跑见 §6.1…`，由集成方补充 | R3 已完成定向复跑并提交，clean 文档同步 `df6754f2` 已封存（§6.2；public 137 文件 SHA `763be598…`，脱敏 evidence 150 文件 SHA `324c154a…`）；未全量重跑旧 B02–B13；R4 进行中（未计入；最终由 lead 更新） | 旧句缺 R3 提交/封存事实，保留未全量与移签禁令 |
| 28 | §5 第 1 条：…本轮仅 Core release 构建+生命周期（203） | R3 仅 Core release 构建（`de0aec94…`）+ 真实 Core 探针 26/26 steps + Tauri `--bin ArcheAxis` 单测 169/1 ignored，不构成原生宿主/窗口验收 | 与 R3 实际回执对齐，不称宿主 |
| 29 | §5 第 10 条：…合并 `9b8fef0b` 后的同树重跑为 `R3 定向复跑见 §6.1（未重跑全部旧切片）`（212） | R3 已在 `a831d861` 完成定向复跑并提交/封存（未全量重跑旧 B02–B13，§6.1/§6.2）；R4 进行中（未计入，§8） | 去掉过期“待重跑”标签 |

### 2.4 §6 R3 最终状态、§6.1 与新增 §6.2

| # | 修复前（原行） | 修复后 | 原因 |
| ---: | --- | --- | --- |
| 30 | 标题 `## 6. 第三轮（R3）实际状态与文档修复`（215） | `## 6. 第三轮（R3）最终状态、提交封存与文档修复` | 对齐 R3 终态，纳入封存 |
| 31 | `R3 时点：在 1e0e77ec / 0ecadc66…继续；尚未提交/未重跑全量。并行进行中的工作包括：…均未计入本页通过读数，完成后须以新 run-id 补证。`（217） | `R3 最终状态`：R3 已完成、已提交并封存；`1e0e77ec`/`0ecadc66` 仅为 R3 起点中间合并（非最终候选）；R3 实现/clean `a831d861`/`b1db29fb`，冻结 `9c677ebd`/`df6754f2`；已定向复跑（domain 31、API 36、pytest 310、Tauri 169/1 ignored、exe `de0aec94…`、真实 Core 26/26 steps），未全量重跑旧 B02–B13、旧回执不移签；外发授权桥接与模型 provider registry/resolver 均已完成并计入 R3 回执；真实模型/SDK、真实 Tauri 窗口、`NOT_WIRED` 等未验/阻断仍在 | 旧“尚未提交/未重跑全量/并行进行中/未计入”与最终态直接冲突；保留未验与未全量事实 |
| 32 | R3 公开链接扫描：…本索引 `123` 个本地链接全部可解析、`23` 个显式锚点全部存在…（219） | 标注“R3 时点读数”；保留 123/23 历史值；新增“R4 状态校对后的复扫读数见 §8（链接/锚点数量随新增内容变化，R3 历史读数保留不改）” | 新增 `r4` 锚点后现索引为 123 链接/24 锚点；保留 R3 历史读数并指向新扫描 |
| 33 | R3 文档门禁：…`dirty=true`：运行期树上有并行 R3 未提交改动，故不是干净候选回执…（220） | `dirty=true`：R3 中途树上有并行在研改动，故不是最终干净候选回执；最终干净树 `dsh-r3-final-03-pytest` 310 passed，见 §6.1 | 去掉“未提交”歧义；保留 dirty 证据事实并补最终干净回执 |
| 34 | 以上仅为文档与链接门禁…合并后全量同树重跑仍为 `R3 定向复跑见 §6.1（未重跑全部旧切片）`（221） | R3 已完成并提交/封存，定向回执见 §6.1（未全量重跑旧 B02–B13）；R4 进行中（未计入，§8） | 去掉过期“待重跑”标签；保留范围边界 |
| 35 | §6.1 标题…`（提交 a831d861；详见本地 R3-FINAL-VERIFICATION 私有回执的公开摘要（原回执留本地，不随公开包发布））`（224） | `（提交 a831d861；原回执留本地，不随公开包发布）` | 去除重复括号并保持脱敏；不新增私有路径 |
| 36 | （无归属句） | 新增：以下 `dsh-r3-final-*` 为 R3 最终有效回执，绑定 `a831d861`（干净树）；**不作为 R4（`e05e1d3c`/`692be2cd`）的回执** | 防止 R3 回执移签 R4 |
| 37 | 未验/FAIL：…B02/B03/B04/…/B13 旧切片未在 R3 重跑（回执仍绑 R2）（230） | 旧 B02–B13 切片未全量重跑（B04 仅部分 API 9+1、B11 仅 Core 构建/真实 Core 探针/Tauri bin 单测；其余旧回执仍绑 R1/R2） | 与 §6.1 列出的 R3 部分复跑一致；不夸大全量，保留绑定 R1/R2 |
| 38 | （无 §6.2） | 新增 **§6.2 R3 提交与封存身份**：提交链 `a831d861`→`ae937eb2`→dev `9c677ebd`；clean `b1db29fb`→`df6754f2`；封存包 `20261225-dsh-backend-r3` 的 public/evidence SHA 与成员数、`status=PASS`、重哈希/脱敏/无原始日志入公开包等清单读数 | 任务要求保留并明示 R3 封存身份；均取自本地 SEAL-MANIFEST（只读） |

### 2.5 新增 §8 R4 当前进度

- 新增 `<a id="r4"></a> ## 8. R4 当前进度（进行中，未计入；最终由 lead 更新）`：R4 基线合并 DOT `19647549` 后 dev `e05e1d3c`/clean `692be2cd`；R4 新增工作在研（模型 registry embedding 身份/回退/409、请求边界-DTO、P19 只读 Tauri、Cherry 8+1 NOTICE；P05 公网检索完整生成合同与 Tauri 命令对齐；本页索引校对），**无 R4 通过读数**；列出本次索引改动范围与门禁/扫描读数；明确 R3 回执不移签、私有证据未改。
- 关键约束遵循：R4 只写“进行中、未验证、未计入”，不写通过；未给出任何 R4 新 run-id 读数（本页仅记文档门禁 run-id `dsh-r4-public-index-01/02`，属本次索引校对，不是 R4 产品验证）。

## 3. 明确未改内容（历史/私有/证据）

- **R2/R3 历史读数未删、未改**：§3 R2 `dsh-r2-final-01..11` 与 R1 `dsh-final-*` 表全部原样保留；R2 绑定 `34bbe6e6`/`2842f53f`、R1 绑定 `31f0480b`、R3 回执绑定 `a831d861` 均保留；§6.1 `重放`（`0ecadc66` 112 路径、`b1db29fb` 137、远端 26 文件、`2842f53f`/`31f0480b`/`f066be4d` 未改）与全部 R3 计数原样保留。
- **R2 历史行不改**：integration 文档中 R2 clean `8bbb5d04` 等旧身份、UI 执行记录 R2 段 `6f32dc8b` 等属历史记录，不在本次“R3 未提交状态冲突”范围，未改。
- **R3 私有报告/原日志/封存未改**：`R3-FINAL-VERIFICATION.md`、`R3-DOCS-LINK-REPAIR.md`、`R2-FINAL-VERIFICATION.md`、`FINAL-VERIFICATION.md`、`MERGE-PACKAGING.md`、`R3-MODEL-PROVIDER.md`、`evidence*/`、既有日志均未改、未删、未移；`workspace/intake/20261225-dsh-backend/**` 既有文件未改，仅新增本报告 `R4-PUBLIC-INDEX-REPAIR.md`。R4 其他在研报告不属本任务，未读改。
- **封存只读复核（未改）**：`.project-local/sealed/20261225-dsh-backend-r3/` 的 `dsh-20261225-public-materials.zip` SHA-256 `763be598…5ba5`、`dsh-20261225-sanitized-evidence.zip` SHA-256 `324c154a…dad9` 与 `SEAL-MANIFEST.json`（SHA-256 `f4b0239e…8be0`）逐项实算一致；清单 `status=PASS`、`files` 137/150、`members` 138/151、`originals_untouched=true`、`raw_evidence_not_in_public_archive=true`、`machine_path_leftovers=0`、`secret_hits=0`、`all_originals_rehashed=150`、`public_zip_member_hashes_match=true`、`evidence_zip_member_hashes_match=true`。
- **R3 旧扫描脚本未改**：`.project-local/runs/be268a2d33/r3-docs-links-scan/scan.py` 原样；本次新建独立脚本 `.project-local/runs/be268a2d33/r4-public-index-scan/scan.py`（同样的 A–D 检查，仅更新说明/保留 6 文件清单），输出在新目录。
- **未改代码/权威**：未改 `frontend/`、`src-tauri/`、`crates/`、`packages/contracts/`、`config/`、`scripts/contracts/`、`SUP-044`/`SUP-045` 文件；工作树中的 task-19/task-20 改动由并行 agent 产生，不是本任务改动；`git status` 可见 `crates/archeaxis-domain/src/model_provider.rs`、`config/model-providers/registry.json`、`packages/contracts/...model-provider*`、`scripts/contracts/generate_model_provider_contract.py`、`packages/contracts/...public-research-p05*` 等并行在研文件。**本任务 tracked 写集仅索引文件**。

## 4. 其他公开文档核对结论

| 文档 | 核对结果 | 处理 |
| --- | --- | --- |
| `docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md` | 第 14 行已写 R3 代码 `a831d861`、clean `b1db29fb`、`执行接线 NOT_WIRED`、SDK 未装未调用、真实 Core 26 步、未改 UI、未 push/未合 main；无 R3“尚未提交/进行中/未计入”冲突 | **未改**；第 13 行 R2 `8bbb5d04` 为 R2 历史身份，不属本次 R3 状态冲突范围 |
| `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md` | 第 10570–10577 行 R3 段已写 `a831d861`/`b1db29fb`、最终回执、`NOT_WIRED`、B02–B13 未重跑、未 push/未合 main；无 R3 旧“未提交”冲突。文中其余“未提交”均属更早日期（2026-12-23 DOT 云端、R2 DOT 工作树补丁、历史段等），不是 R3 最终状态 | **未改**；未碰历史段/提交身份 |

## 5. 门禁与实测读数（2026-12-26，本工作树 HEAD `e05e1d3c`）

### 5.1 文档权威门禁

| 命令 | 退出码 | 读数 |
| --- | ---: | --- |
| `python -B scripts/ci/check_document_authority.py` | **0** | `input hashes: verified 7, outside/private UNVERIFIED 4`；`document authority: single current record, root references resolve, in-repository hashes checked (external sources remain UNVERIFIED), coverage complete` |
| `python -B scripts/maintenance/check_authority_sha_consistency.py` | **1**（既有） | 3 条分支级：`authority overlay has no valid current main claim…`；`git HEAD differs from origin/main (e05e1d3c… != e094837a…)`；`authority record commit does not match git HEAD (1df9588a… != e05e1d3c…)`。与 R3 基线同类，未绕过、未 commit |
| `git diff --check -- docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md` | **0** | 无空白错误 |

> 输出落盘：`r4-public-index-scan/authority-output-final.txt`（SHA-256 `6fc2e406…aaf`）、`r4-public-index-scan/sha-consistency-output.txt`（SHA-256 `28da5d22…ebf`）。均为本地 ignored 证据，不公开。

### 5.2 聚焦 docs pytest（经 `dev.py`，`ARCHEAXIS_PYTHON` 指向 CI venv）

命令：`python -B scripts/runtime/dev.py --run-id <id> --task r4-public-index-docs --pytest -- tests/test_documentation_authority_index.py tests/test_truth_authority_supersession.py tests/workflow/test_authority_routes.py tests/workflow/test_document_authority_gate.py tests/test_authority_sha_consistency.py -q`

| run-id | 结果 | 元数据 |
| --- | --- | --- |
| `dsh-r4-public-index-01` | **97 passed / 0 failed**（2.03s） | `LOCAL_PASS`；`source_commit=e05e1d3c`；`source_consistent=true`；`dirty=true`；patch `43689539…41bf`；exit 0 |
| `dsh-r4-public-index-02`（最终正文复跑） | **97 passed / 0 failed**（2.17s） | `LOCAL_PASS`；`source_commit=e05e1d3c`；`source_consistent=true`；`dirty=true`；patch `ab50d556…27e6`；exit 0 |

> `dirty=true` 的原因：运行期间并行 R4 在研文件（`crates/`、`config/`、`packages/contracts/`、`scripts/contracts/` 等 task-19/20 改动）在树中，非干净候选回执；本任务只改索引，未改这些文件。`02` 之后索引仅把 §8 的 run-id 说明从 `-01` 更新为同时记录 `-01/-02`（纯文案，不涉及被测文档门禁逻辑）；最终正文的 `check_document_authority` 与扫描已再次实跑（见 5.1/5.3）。
>
> 原始回执/日志：`.project-local/runs/be268a2d33/dsh-r4-public-index-01/`、`...-02/`（`artifacts/execution.json`、`logs/execution.log`），不公开。

### 5.3 链接 / 脱敏扫描（新脚本，旧脚本未改）

- 脚本：`.project-local/runs/be268a2d33/r4-public-index-scan/scan.py`；最终输出 `scan-output-final.txt`（SHA-256 `2b936955…0c0d`）。
- 结果 **RESULT: PASS**（exit 0）：
  - A. tracked Markdown（私有目录外）含 `workspace/intake/20261225-dsh-backend`：**0**；
  - B. 6 个公开文档指向公开索引的 Markdown 链接：**23**（UI-FIRST 14、INTEGRATION 3、MOBILE-ASSET 1、HTTP 合同 2、mobile README 1、mobile DOT 2）；目标文件与锚点全部存在；
  - C. 索引本地链接 **123** 个（与 R3 时点同数；本次未新增文件链接），显式锚点 **24** 个（R3 的 23 + 新增 `r4`），missing **0**；全部指向仓库内存在文件/锚点；
  - D. 索引脱敏：drive-absolute none、UNC none、private-intake-path none、`.project-local` none、凭据模式 none。
- 说明：R3 时点索引是 123 链接/23 锚点；新增 `r4` 锚点后为 123/24。R3 扫描脚本结果数字 23 为历史时点，已在正文标注为 R3 时点读数并保留。

### 5.4 复跑与边界

- 本报告读数只覆盖文档/链接门禁，不代表 B00–B14 产品验收，不代表 R4 通过，也不代替 R3 的全量（未做）回归。
- R4 结束、最终候选确定后，应由 lead 以**干净树新 run-id**复跑；本索引的 `dsh-r4-public-index-*` 仅为本次文档改动回执，不应被引用为 R4 产品验证。
- 索引内容此后若再改，须重算 SHA-256 并更新本报告/§8 读数。

## 6. 写集与保全清单

**本任务写入**：
1. `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md`（tracked，唯一代码/文档改动；51+/34-）
2. `workspace/intake/20261225-dsh-backend/R4-PUBLIC-INDEX-REPAIR.md`（本报告，私有 ignored，不随公开包）
3. 本地 ignored 证据（不公开、不提交）：`.project-local/runs/be268a2d33/r4-public-index-scan/`（新扫描脚本/输出/门禁输出）、`.../dsh-r4-public-index-01/`、`.../dsh-r4-public-index-02/`。

**未改**：其他公开文档（integrations/UI 执行记录）、全部私有报告/原日志、封存 ZIP/清单、R3 旧扫描脚本、代码/合同/UI/权威文件；未 commit/push/stash/reset；未删除/移动任何证据。
