# R4.1-P1 公开索引最终校对 + DOT R4.1 P05/P19 交付说明（task-24）

- 任务：`task-24`（已 claim → 完成时 complete）；分支 `work/aaos-dsh-backend-20261225`；基线 dev `5e671eef`（tree `62a8f02c`）/ clean `77365362`（tree `803161b0`），两者均合并已并入 cloud 的 `3064e70c`（tree `d4d7a837`）。
- 结论：**公开索引/集成候选/UI 执行记录的 R4 旧状态冲突已清理，新增 R4.1 进行中（未计入）章节；新建公开给 DOT 的 `docs/current/AAOS-DSH-R41-P05-P19-HANDOFF.md`；9 个命令（P05 7 + P19 2）只读核对未发现名字/payload 漂移；链接/脱敏扫描 PASS、`check_document_authority.py` exit 0、docs 聚焦 pytest 97 passed（直接运行 exit 0；dev.py 收据因并行写 INVALIDATED）。**
- 边界：未 commit/push/stash/reset；未改代码/UI/旧证据/封存；未改 `AAOS-AUTHORITY-ROUTES.json`（门禁不要求）；未调用真实模型/公网/真实 Tauri 窗口。**R4.1 仍在研、尚未验收**；本报告只登记本次文档校对与核对读数，不是 R4.1 最终验证回执。

## 1. 修改前后清单

### 1.1 `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md`（+36/-9 行；`git diff --stat` 含本文件）

修复前（R4 已完成后遗留的旧表述）：

| 位置（原） | 修复前 | 修复后 |
| --- | --- | --- |
| 标题 | `…2026-12-26 R4 最终` | `…2026-12-26 R4 最终、R4.1 进行中` |
| §1 | 无 R4.1 基线 | 新增 R4.1 基线 bullet：dev `5e671eef`/clean `77365362`，合并 `3064e70c`；进行中、未计入，最终由 lead 更新 |
| §2 表下说明 | 只写 R4 | 追加 R4.1 在研范围（P05 控制符/refusal、P19 只读/完整身份、Cherry NOTICE、crosswalk） |
| B00 边界（原 89 行） | `…R4 进行中（见 §8）。` | `…R4 已完成并见 §8（未全量重跑旧 B02–B13 切片）；R4.1 进行中（未计入，见 §9）。` |
| §5 第 10 条（原 215 行） | `…R4 进行中（未计入，见 §8）。` | `…R4 已完成并见 §8（未全量重跑旧 B02–B13 切片）；R4.1 进行中（未计入，见 §9）。` |
| §5 交付边界（原 200 行） | `R4 已在两侧增量合并 DOT 19647549（dev e05e1d3c / clean 692be2cd，进行中、未验证、未计入）` | 起点 `e05e1d3c`/`692be2cd`，R4 已完成并封存（最终代码 `da285d1a`/`45b346aa`，clean 最终 `f255cb45`，见 §8）；R4.1 进行中（未计入，见 §9） |
| §5 公开验收文件（原 201 行） | `R4 进行中（未计入；最终由 lead 更新），见 §8。` | `R4 已完成、已提交并定向复跑，最终态与增量封存见 §8；R4.1 进行中（未计入；最终由 lead 更新），见 §9。` |
| §6 末（原 224 行） | `…R4 进行中（未计入，见 §8）。` | `…R4 已完成并见 §8；R4.1 进行中（未计入，见 §9）。` |
| §8 封存段 | 仅说“以 SEAL-MANIFEST/SHA256SUMS 为准” | 补实际读数：R4 代码提交与封存文档 identity 分列；public delta 35 文件/36 成员/1,379,696 B/SHA `7702ee88…`；evidence delta 9 文件/10 成员/62,926 B/SHA `b57f29bf…`；manifest SHA `41927711…`；R3 `763be598…`/`324c154a…` 未重建 |
| 新增 §9 | — | `<a id="r41"></a>`「R4.1 进行中（未计入；最终由 lead 更新）」：状态、基线、在研 4 项、公开校对门禁说明、边界 |

保留未改：R2/R3/R4 历史提交、回执计数、封存身份与 R3/R4 原始链接数叙述（R3 时点 123 链接/23 锚点保留为历史读数，新增校对读数在 §9 不在 R3 段落改写）。

### 1.2 `docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md`（+1 行）

- 末尾新增 R4.1 bullet：**进行中，未计入；尚未验收，最终由 lead 更新**；R4 clean 最终 `f255cb45`；基线 dev `5e671eef`/clean `77365362`、cloud `3064e70c`；在研范围；不含 R4.1 回执；链接到公开交接文档。原 R2/R3/R4 bullets 未改。

### 1.3 `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md`（+10 行）

- 在 R4 段末追加增量封存身份引用（public delta SHA `7702ee88…`、evidence delta `b57f29bf…`，R3 未重建；指向公开索引 §8）。
- 末尾新增 `<a id="dsh-backend-r41-1226"></a>`「DSH R4.1（进行中，未计入；最终由 lead 更新）」：基线、P05/P19/provenance 在研范围、DOT 交接与本页/公开索引链接、边界。**未改**此前 10542–10590 行历史 DSH 叙述（其中“未提交 SRT 协议补丁”等为 R2 历史事实；R4 段本身无“R4 进行中”冲突）。

### 1.4 新增 `docs/current/AAOS-DSH-R41-P05-P19-HANDOFF.md`（44,188 B / 272 行 / 32,962 字符；untracked）

公开、脱敏的 DOT 交接，含：

- 合同源/生成 DTO/生成器表；9 个有限命令（P05 7 + P19 2）的命令名、`Operation` 变体、HTTP 路径、严格 payload、成功响应 DTO、桥接上限；9 命令对齐结论与既有额外变体观察。
- P05 公共边界、`EgressGrantCreateRequest`/`P05SearchRequest`/`P05ReadRequest`/`P05ListRequest`/`P05CancelRequest`/`P05MaterializeRequest` 字段、回执 DTO 关键字段；R4.1 控制符/Unicode/UTF-8 与 34/49 refusal 语义（标注进行中，以最终 schema 为准）。
- grant → search 顺序、一次一用、plan/scope 变化重签、TTL、request_id 保留、撤销 vs 取消、旧历史只读、缓存重放、发布期拒绝；Tauri 预检/Core refusal/持久回执三层错误码与 UI 提示原则；未知错误 fail-closed。
- P19 registry/resolve payload、`ResolvedRoute`、四态 readiness、legacy 只读边界、R4.1 fresh DB 零写入与 embedding 完整身份、P19 错误码；Cherry 8+1 NOTICE 措辞。
- 真实错误例：`tests/contract/fixtures/public_research_p05_core_capture.json` 的 5 个 refusal 捕获（状态/码/场景）与 `config/model-providers/test-fixtures/captured/rejection-*.json` 3 个真实拒绝捕获；正例捕获与 48 边界例；测试路径。
- 禁止绕过 9 条；DOT 负责 P05 授权 UI（R457）、P19 目录/计划预览、22 页与视觉；明确 **UI 未联动、真实模型/SDK/公网未调用**；复跑入口与未验边界。

### 1.5 未修改项（按要求）

- `docs/current/AAOS-AUTHORITY-ROUTES.json`：**未改**。`check_document_authority.py` 在新增文档后仍 exit 0（`single current record…coverage complete`），`tests/workflow/test_authority_routes.py` 通过；现有 `AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md` 也未登记 routes，新增公开导航/日期交接不要求登记。若 lead 希望登记，可由 lead additive 决定。
- 未改：`core-command.schema.json`、`core-contract.ts`、`core_bridge.rs`、P05/P19 schema/生成物/生成器/测试（r41-p05/r41-model 的文件）、`config/provenance/oss-reuse-crosswalk.json`（r41-provenance）、UI、旧证据、旧封存、旧 R4 scan 脚本与输出。
- 未改 R2/R3/R4 回执绑定与封存；未 commit/push/stash/reset。

## 2. R4 / R4.1 身份核对（实际读数，供 lead 复核）

| 项 | 实际读数 |
| --- | --- |
| R4 dev 代码 / clean 代码 | `da285d1a`（tree `dfca5bb5`）/ `45b346aa`（tree `a3d70bc1`） |
| R4 dev 文档收尾 / clean 最终 | `ba8bc858` → `92620a0a`（tree `72730817`）/ `f255cb45`（tree `3b299fb8`） |
| R4 clean 相对 `692be2cd` | **35** 个非证据路径；`workspace/*` = 0；含 `docs/current` 4 份（公开索引、集成候选、UI 执行、HTTP 合同） |
| R3 封存（未重建） | public ZIP SHA `763be5984474fb485f54fb83d006c1511643ae472e5bac1d74b00d2148255ba5`；evidence ZIP SHA `324c154a1eb49ef58a95d62f99cc58ecc6e5ba2cc72873ec29e3e4c2c541dad9` |
| R4 delta public ZIP | 35 文件/36 成员、1,379,696 B、SHA `7702ee88f8cd739096c7761fa42ee163731edda601f91900cdd9910b736715e5` |
| R4 delta evidence ZIP | 9 文件/10 成员、62,926 B、SHA `b57f29bfd2cb59d0644ef9f3d08075111badd5495ff751d852b137af179668c9`（**不是** lead 消息中不确定的 `57f29bf…`；以 `SEAL-MANIFEST.json` 读数为准） |
| R4 delta `SEAL-MANIFEST.json` | SHA `4192771154ba4c8abce48cde392dbd671034bc6aefa16d95d46b718d4cce71ff`；`status=PASS`、`machine_path_leftovers=0`、`secret_hits=0`、`r3_full_seal_not_rebuilt=true` |
| R4.1 基线 | dev `5e671eef`（`62a8f02c`）/ clean `77365362`（`803161b0`）；合并 `3064e70c`（`d4d7a837`，已并入 cloud） |
| R4.1 状态 | **进行中、未验收、未计入、无回执**；r41-p05/r41-model/r41-provenance 在本报告写入时仍在改 schema/生成物/测试/文档 |

来源：`.project-local/sealed/20261225-dsh-backend-r4-delta/{SEAL-MANIFEST.json,SHA256SUMS}`、`workspace/intake/20261225-dsh-backend/MERGE-PACKAGING.md`、`git diff/show` 实读；本地封存未改。

## 3. 9 命令（P05 7 + P19 2）只读核对

脚本：`.project-local/runs/be268a2d33/r41-public-index-scan/check_nine_commands.py`（只读）；输出：`nine-commands-output.txt`。核对时 r41-p05/r41-model 的 schema/DTO/实现改动已在工作树，但 `core-command.schema.json`、`core-contract.ts`、`core_bridge.rs` 未被其修改。

| 检查面 | 读数 | 结论 |
| --- | --- | --- |
| `core-command.schema.json` operation enum | 165 项；9 个全部存在 | OK |
| `core-contract.ts` `CoreOperation` union | 165 项；9 个全部存在；与 schema enum 集合完全相等（无仅单边项） | OK |
| `core_bridge.rs` `Operation` enum（PascalCase → snake_case） | 166 变体；9 个全部存在（`PublicResearchEgressGrant/Revoke/Search/Read/List/Cancel/Materialize`、`ModelProvidersList/Resolve`） | OK（见下观察） |
| `route` 分支 | 9 个变体全部有 route 分支：7 个 P05 为固定 POST 路径；`ModelProvidersList` 固定 GET + payload 必须空；`ModelProviderResolve` 固定 POST + `model_provider_resolve_body` 白名单 | OK |
| P05 `x-tauri-operations` | 恰 7 项，命令名→固定 POST 路径与 bridge 一致 | OK |
| grant 白名单 vs `EgressGrantCreateRequest` | 允许 9 键 = schema properties；required 8 键 = schema required | 无漂移 |
| search 白名单 vs `P05SearchRequest` | 允许 9 键 = schema properties；required 8 键 = schema required | 无漂移 |
| revoke | body 仅 `grant_id` 且符合 `eg_[a-f0-9]{32}`；P05 schema 一致 | OK |
| read/list/cancel/materialize | bridge 均以 `body()` 直通，Core 严格 serde；schema 字段一致 | OK |
| P19 resolve 白名单 vs `ResolveRequest` | 内层允许 `purpose/lane/model/fallback_mode/fallback` = schema properties；强制 `purpose`+`lane` = required；外层仅 `body` | 无漂移 |
| P19 list | payload 非空 → `CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED`；固定 `GET /api/v1/model-providers` | OK |

- **结果：`RESULT: PASS`（exit 0）**，未发现 9 命令名称或 payload 漂移。
- **既有额外观察（不在 9 命令范围、非本轮引入、未改）**：`Operation` enum 共 166 个变体，比 `core-command.schema.json` enum（165）多 `workspace_restore_preview`；`every_schema_command_is_accepted_by_the_host_contract` 只保证 schema→Host 可接受，不禁止 Host 多出的既有变体。是否收口由 lead 另定，本轮未动。
- 说明：核对脚本初版 my-regex 对多行 route 臂误报 3 项（`PublicResearchCancel/Materialize`、`ModelProviderResolve`），修正解析后 PASS；属脚本误报，非产品漂移。
- 说明：r41-p05 报告 `P05RefusalReasonCode` 仍 49、旧 `PublicResearchEgressRefusal` 19→34；r41-model 报告 `EmbeddingIdentity` 增 `index_persisted/dimension/model_version/identity_basis`、fresh DB 503 零写、P19 2 命令形状不变——均为**在研中间结论**，本报告未替它们背书；最终见其报告与 lead 验收。

## 4. 真实错误例（公开捕获夹具核对）

不复制私日志；以下为公开 tracked 夹具 + 测试断言的“码/HTTP 状态/场景”：

**P05** — `tests/contract/fixtures/public_research_p05_core_capture.json`（5 个 refusal 键；`knowledge_admission:"not_executed"`；状态由 `crates/archeaxis-api/tests/public_research_egress.rs` 断言）：

| 捕获键 | HTTP | `reason_code` |
| --- | ---: | --- |
| `refusal_revoked` | 403 | `public_query_egress_revoked` |
| `refusal_egress_required` | 403 | `public_query_egress_required` |
| `refusal_grant_invalid_purpose` | 422 | `public_egress_purpose_invalid` |
| `refusal_revoke_unknown` | 404 | `public_query_egress_unknown` |
| `refusal_settings_503` | 503 | `public_query_result_unknown_retain_request` |

正例键：`grant_issued`、`grant_revoked`、`search_complete`、`read_complete`、`list_after_search`、`materialize_complete`、`cancel_terminal`、`legacy_read`、`legacy_list`、`legacy_materialize`、`legacy_replay`。

**P19** — `config/model-providers/test-fixtures/captured/`（本地真实 Rust router+SQLite 捕获；无真实模型）：

| 文件 | HTTP | `error` |
| --- | ---: | --- |
| `rejection-request-invalid.json` | 422 | `MODEL_RESOLVE_REQUEST_INVALID`（`fallback accepts at most 8 candidates`） |
| `rejection-cross-identity.json` | 409 | `NEEDS_INDEX_REBUILD`（`openai/text-embedding-3-small` ≠ 固定索引身份） |
| `rejection-embedding-legacy-conflict.json` | 409 | `NEEDS_INDEX_REBUILD`（旧 `legacy-qwen-embedding-v0` binding 冲突） |

正例：`registry.json` + 6 个 `resolve-*.json`；共享边界例 `config/model-providers/test-fixtures/resolve-boundary-cases.json`（48 例：24 schema-invalid/16 语义拒绝/8 接受）。已确认 5 个 P05 状态断言与 3 个 P19 状态在测试中实际存在；R4.1 若新增/重捕夹具，以最终测试为准（见 §7 遗留）。

## 5. 门禁读数（本次实跑）

| 门禁 | 命令 | 读数 |
| --- | --- | --- |
| 链接/脱敏扫描（R4.1 新脚本） | `python -B .project-local/runs/be268a2d33/r41-public-index-scan/scan.py` | **RESULT: PASS**，exit 0。A：私有 intake 引用 0；B：7 份公开文档指向本索引 **26** 链接（交接 2→r41/r4；UI 15 含新增 r4；集成候选 3；mobile 合同 1；HTTP 合同 2；mobile README 1；DOT 2）；C：索引本地链接 **125**、显式锚点 **25**（新增 `r41`）、missing 0；D：索引脱敏 5 类全 none；E：交接文档 27 个本地链接全部解析、脱敏 5 类全 none |
| 文档权威 | `python -B scripts/ci/check_document_authority.py` | **exit 0**（修改前/后均 PASS；`single current record…coverage complete`；新文档无需登记） |
| docs 聚焦 pytest（直接） | CI venv `python -B -m pytest -p no:cacheprovider -q` 5 文件 | **97 passed, 1 warning, exit 0**（首跑 6.21s；全部文档编辑完成后的最终重跑 5.27s 仍 97 passed / exit 0，输出 `pytest-direct-final.txt`） |
| docs 聚焦 pytest（dev.py） | CI venv `python -B scripts/runtime/dev.py --run-id r41-public-index-docs-02 --task … --pytest -- <5 文件> -q` | 子进程 **97 passed**、`child_exit_code=0`；dev 收据 **INVALIDATED**、exit 3、`source_consistent=false`、`source_patch_sha256=389da5f0…`（并行 r41-p05/r41-model/r41-provenance 写树）；**不是干净树回执** |
| 首次 dev.py 尝试 | 系统 `python`（无 PyYAML）运行 `r41-public-index-docs-01` | exit 1，未进入 pytest：`dev_tool_paths.ManifestUnreadable: … no YAML parser available`；环境原因，改用 CI venv 重跑；非代码/测试失败 |
| SHA 一致性 | `python -B scripts/maintenance/check_authority_sha_consistency.py` | exit 1，3 条既有分支级 FAIL：authority overlay 无有效 current main claim / HEAD≠origin/main（`5e671eef…`≠`e094837a…`）/ authority record commit≠HEAD（`1df9588a…`）；未绕过 |
| 9 命令只读核对 | `python -B .project-local/runs/be268a2d33/r41-public-index-scan/check_nine_commands.py` | **RESULT: PASS**，exit 0（详见 §3） |

- 新扫描脚本目录：`.project-local/runs/be268a2d33/r41-public-index-scan/`（`scan.py` 从 r4 脚本复制并扩展交接文档检查；`check_nine_commands.py`、`schema_dump.py`、`p05_dump.py`、各 output）。**旧** `r4-public-index-scan/scan.py` 与旧输出未动。
- 97 passed 与 R4 时点数一致：新增 R4.1 章节/文档未破坏 5 个 docs 门禁测试；新交接文档不在该 5 文件断言内（扫描/权威门禁覆盖）。
- dev.py run 目录：`.project-local/runs/be268a2d33/r41-public-index-docs-02/`；直接 pytest 输出：`r41-public-index-scan/pytest-direct.txt` 与 `pytest-direct-final.txt`；dev 输出：`pytest-output-02.txt`；首次环境失败输出：`pytest-output.txt`。

## 6. DOT 待办（已写入公开交接）

1. **P05 授权 UI（R457）**：在 `frontend/src/presentation/publicResearch.ts`（或 hook）接入 `public_research_egress_grant`/`public_research_egress_revoke`；当前 UI 源码无调用、search 仍旧 body → fail-closed。
2. 增加 purpose 输入/外发授权确认；先 `ui_state_read` 取 scope；恢复待确认时不检索；冻结 plan 并与 grant 绑定，任一变化重签；新 request_id 必新 grant；处理 `expires_at`。
3. 改用生成 DTO（`packages/contracts/generated/public-research-p05.ts`）；按桥接预检码/Core `{reason_code, knowledge_admission}`/extractor 文本 422/持久 failed/cancelled 回执分层处理；不自动重试；保留 request_id、支持显式 read。
4. 区分 cancel（停止等待，仍 unknown）与 egress revoke（撤回授权，迟回不发布）；旧历史用 list/read/materialize，不用 search 重放旧 body；撤销/过期不移除旧回执。
5. **P19 目录/计划预览**：消费 `Registry`/`ResolvedRoute`；展示四态 readiness、legacy 只读、fallback 候选与显式拒绝；不渲染“可执行/已授权”；不显示/索取 endpoint/credential_ref/密钥；未知错误保守显示。
6. **22 页与视觉**：按现行 SUP-044/SUP-045；R4.1 不改前端/视觉。DOT 组件/无障碍/实机/用户签收由 DOT 负责。
7. 不改 contracts/core_bridge/core-command/生成物来“适配”UI；发现缺口先回报。**不得声称 P05/P19 UI 已联动或真实模型已执行。**

## 7. 遗留 / 未验（如实）

1. **R4.1 未验收、未计入**；本报告写入时 r41-p05（task-22）、r41-model（task-23）、r41-provenance（task-26）仍在改工作树（schema/生成物/生成器/测试/`oss-reuse-crosswalk.json`）。lead 最终须：跑 R4.1 最终验证、更新公开索引 §9 与交接文档的状态/最终码集/最终字段、按最终 schema 重核本交接的具体数值，并填写最终提交/封存身份。
2. 交接文档对 R4.1 在研点的描述来自 r41-p05/r41-model 的中间回复 + 我读到的已落地 schema 差异（`EmbeddingIdentity` 9 字段、`P05RefusalReasonCode` 49、旧 egress refusal 34、`x-aaos-max-utf8-bytes`、patterns 去 `\S`），**不是**最终验证结论；lead 最终以最终 schema/生成 DTO/`R41-P05-CONTRACT.md`/`R41-MODEL-READONLY-IDENTITY.md` 为准，若不一致请修交接相应行。
3. dev.py 的 docs pytest 收据为 **INVALIDATED**（并行写树）；直接 pytest 97 passed exit 0 可作辅助读数，但**没有干净树最终回执**。lead 需在安静树重跑 `r41-public-index-docs-*`（或并入最终 docs 门禁）。
4. 新交接文档未登记 `AAOS-AUTHORITY-ROUTES.json`（门禁 exit 0、routes 测试通过）；若 lead 要求显式登记，请 additive 添加并重跑门禁。
5. `check_authority_sha_consistency.py` 3 条既有分支级 FAIL 未修/未绕过（与 R2/R3/R4 一致）。
6. 未做/未验：真实模型/SDK/公网、真实 Tauri 窗口/宿主、安装态、云 CI、Owner 验收、22 页/视觉；R4.1 最终提交与封存未做（lead 负责）；未改旧证据/封存。
7. 本次未 commit/push/stash/reset；`git status` 中其他文件属并行 agent，不在本任务写范围。

## 8. 本任务写范围（实际写入）

- `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md`（改）
- `docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md`（改）
- `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md`（改）
- `docs/current/AAOS-DSH-R41-P05-P19-HANDOFF.md`（新，untracked）
- `workspace/intake/20261225-dsh-backend/R41-PUBLIC-INDEX-DOT-HANDOFF.md`（本报告，新）
- `.project-local/runs/be268a2d33/r41-public-index-scan/**`、`.project-local/runs/be268a2d33/r41-public-index-docs-01/`、`-02/`（本地 ignored 运行/扫描证据，非公开）
- 未写：`AAOS-AUTHORITY-ROUTES.json`、代码/UI/合同/生成物/旧证据/封存。
