# R4.1 独立验证与审计报告（task-25）

- **审计者**：`r41-audit`（独立于 r41-p05 / r41-model / r41-index-dot / r41-provenance）。
- **时间窗**：2026-12-26 00:53–01:14（Asia/Shanghai）。RED 取证 00:55–00:57；修复落盘后 GREEN 复验 01:01–01:13。
- **基线**：dev `5e671eefd8b92fa67ca9ef73a20b3258500740a0`（已合并 cloud `3064e70c`），全程未 commit / push / stash / reset / 切换分支；**HEAD 始终 `5e671eef`，全部修复是未提交工作树改动**。
- **最终树**：32 个 tracked 文件修改（`+2494 / -204`），5 个新文件（4 份 R4.1 报告 + 公开 DOT 交接），`git diff --check` exit 0；`final-snapshot.json` 记录的 18 个关键文件/二进制 SHA-256 在全部复验前后逐一相同（`green-stability-commands.txt`：`status_same_as_snapshot=True`、`hashes_changed_since_snapshot=[]`）。
- **审计写范围**：仅本报告与 ignored 证据目录 `.project-local/runs/be268a2d33/r41-audit/**`；**未改任何产品源码/生成物/合同/文档/旧证据/旧封存**。审计脚本均为独立编写（不复用修复 agent 的断言作为唯一依据）。
- **边界**：不调用真实模型/SDK/公网、不写 C 盘、不覆盖旧证据；真实 Core 探针只用回环 HTTP + 本人 audit 目录下新建的合成临时 SQLite（`red-p19-db/`、`green-p19-db/`），不触碰真实用户库。

## 0. 总结论

**R4.1 六项修复在独立复验下通过（PASS）；未发现阻断性回归、授权绕过、伪造 reason、放宽 scope 或降门禁。** 修复前 6 类 RED 均被独立复现（见 §1）；修复后对应 GREEN 全部通过（见 §2、§3）。保留 6 条非阻断观察与边界（§4），以及未验/未做项（§5）。

| # | 修复项 | RED（独立复现） | GREEN（独立复验） | 判定 |
| --- | --- | --- | --- | --- |
| 1 | P05/egress query+purpose 控制符/Unicode/UTF-8 边界 + refusal 契约 | Node 214 例中 109 unsafe ACCEPT（根因 `\S`） | Node 214/214；Python 扩展语义 200/200；Rust Core 14 passed；Tauri 4 passed；refusal 49/34 精确子集 | **PASS** |
| 2 | P19 fresh DB 零写 | 真实 release Core：fresh `POST /resolve` 200 且 identity 0→1 | 22/22 检查：fresh resolve 503/0 写；GET/422/初始化后读取零写；`total_changes` 友好断言在 Rust 测试 | **PASS** |
| 3 | Embedding 完整身份 `preserved` 语义 | 真实 Core：ollama 同名 → `preserved=true, protocol_match=false`；其他端口 → `true`；两 lane fast 坏 → fast `true` | 同名 ollama/其他端口/带 credential/两 lane 任一不符/跨身份 fallback/主模型 → 409；完整固定身份 → `preserved=true` 且零写；无 binding → false | **PASS** |
| 4 | Cherry NOTICE 8+1 / 历史价格措辞 | NOTICE:5 “No prices are vendored” vs 603/1565 条 pricing + 125 baseUrl | NOTICE/registry notes 重写；603/1565/125/58/70 事实与措辞一致；快照无 price/endpoint/凭据；8+1+LICENSE 未变 | **PASS** |
| 5 | crosswalk 私有路径 → 公开索引/哈希 | HEAD 行 35/169 含 `.project-local`/`workspace/intake` | 新 manifest 私有标记 0；记录 B10 section hash 可按其命令复算一致；47 passed；14 个未变字段逐一相同 | **PASS** |
| 6 | 公开索引旧状态冲突 + 9 命令映射 | R4 已最终，索引多处仍“R4 进行中/未计入” | R4 已改为已完成；R4.1 单列 §9“进行中”（由 lead 最终回填）；链接/脱敏/权威门禁通过；9 命令四面齐全 | **PASS（R4.1 章节待 lead 收尾）** |

## 1. RED 证据（修复前，HEAD `5e671eef` 干净工作树）

时点：Node 探针 00:55:10 +08（`red-p05.txt` 内 `timestamp_utc=2026-12-25T16:55:10.999Z`、`git_status_short=""`、`git_diff_stat=""`）；真实 Core RED 探针 00:55–00:56；静态源码快照 `red-static.txt` 取自 `git show HEAD:`；crosswalk/index/命令 baseline 取自 `git show HEAD:`。**RED 时 HEAD 干净，随后 00:56:21 起各修复 agent 才开始写工作树。**

### 1.1 P05 V8 控制符 RED（`red-p05.txt` / 脚本 `red-p05.mjs`）

环境：Node `v24.21.0`，直接 import `packages/contracts/generated/public-research-p05.ts` 与 `public-research-egress.ts`。

- **214 例（3 个正例 sanity + 211 个边界输入）：105 与 Rust/Tauri 规则一致，109 unsafe ACCEPT，0 over-reject。**
  - `P05SearchRequest`：85 例中 44 RED；`EgressGrantCreateRequest`：85 例中 44 RED；`PublicResearchSearchEgressExtension`：41 例中 21 RED。
- query：**单个** NUL / C0(0x01,0x08,0x1f) / DEL(0x7f) / C1(0x85,0x9f) 位于首/中/尾（如 `"\u0000"`、`"\u0001hello"`、`"hel\u0000lo"`、`"hello\u007f"`）全部 **ACCEPT**；两个控制符、TAB/LF/CR 被拒（`\S` 只能充当一个控制符而两侧 `[^controls]*` 可吞掉其余字符）。
- purpose：首/尾单控制符（`"\u0001why"`、`"why\u0000"`）ACCEPT；中间单控制符用例 `"wh\u0000y"` 被拒（`\S` 只能在末位当控制符），`"\u0000"` 单字符 ACCEPT。
- lone surrogate：`"\ud800"`、`"\udfff"`、`"a\ud800b"` 在 query/purpose 全部 ACCEPT。
- 多字节：query 1000 emoji（4000 B）ACCEPT、1001 emoji / 1000 emoji + `a`（4001 B、1001 cp）REJECT；1000 CJK ACCEPT、1001 CJK REJECT；query 4001 B 在 ≤1000 cp 内无法构造（UTF-8 最多 4 B/cp，byte 上限被 cp 上限覆盖）；**purpose 43 CJK(129 B) / 128 CJK(384 B) / 40 CJK+9 ASCII(129 B) / 42 CJK+`abc`(129 B) / 42 emoji(168 B) ACCEPT**（Rust/Tauri 按 128 B 拒绝）。
- 合法空白：`" hello "` / `"hello "` query ACCEPT；`" why"` / `"why "` purpose REJECT——这两类与 Rust 一致，非缺陷。
- 根因演示（`red-p05.txt` §1，schema 自身 pattern `new RegExp(pattern,"u")`）：`EgressQueryText` 对 `"\u0000"`/`"a\u0000b"`/`"a\u0085b"` 均 MATCH；`EgressPurpose` 对 `"\u0000"`/`"\u0000why"`/`"why\u0000"`/`"\ud800"` MATCH。旧 pattern 用 `\S` 作必选字符，`\S` 可匹配 NUL/C0/C1 与 lone surrogate。
- 对照 baseline 规则：`crates/archeaxis-domain/src/public_research.rs:70-75`（`valid_purpose`：trim 非空、`len()<=128` 字节、==trim、无 `char::is_control`）与 `:308-329`（`Request::validate`：`len()<=4000` 字节、`chars().count()<=1000`、无控制符）；`src-tauri/src/core_bridge.rs:343-363` 同义（`red-static.txt` 存 HEAD 行号）。

### 1.2 fresh DB P19 写副作用 RED（`red-p19-db.json` / `red-p19-db.txt` / `red-p19.py`）

真实 R4 release Core 二进制：SHA-256 `9f8d5de45fb180655935208f17372f80af9f0ea3705913b41ffd9e2e6c29b683`，28,116,992 B（与 `R4-FINAL-VERIFICATION.md` 记录一致）。每个场景在本人 audit 目录新建空 workspace（`red-p19-db/fresh-*`）；外部独立 SQLite 连接观测 `PRAGMA data_version`、全部表行数、`ui_workspace_identity_v1` 行数（`total_changes()` 为连接私有，外部探针不可直接读取，故以 `data_version` + 逐表计数 + 行数增量等价证明；Rust 侧 `total_changes()` 另由 r41-model 测试覆盖）。

- 冷启后：36 表、`workspace_meta` 仅 `schema_version`（1 行）、identity=0、`data_version=2`。
- `POST /api/v1/model-providers/resolve`（embedding deep）→ **200**；identity 0→1、`workspace_meta` 1→2（`ui_workspace_identity_v1` 被 INSERT）、`data_version` 2→3；delta `{"workspace_meta":[1,2]}`。
- `GET /api/v1/model-providers` → 200 且零写；非法 422 → 零写；`GET /api/v1/model-configuration`（旧 v1 主动路径）→ 200 并创建 identity（0→1，既有行为）。
- 源码链（HEAD）：`crates/archeaxis-api/src/runtime/model_providers.rs:97` `config::read(conn)` → `model_configuration.rs:264,273` `ui_state::workspace_id(conn)` → `ui_state.rs:446-449` `INSERT INTO workspace_meta(... ui_workspace_identity_v1 ...)`；`read_only` 已存在于 `model_configuration.rs:232-237`。

### 1.3 Embedding 同名异协议/异 endpoint RED（同 `red-p19-db.json`）

- v1 PUT `protocol=ollama, endpoint=http://127.0.0.1:11434/v1, model=text-embedding-qwen3-embedding-0.6b` 的 embedding deep binding → PUT 200；resolve → **200 `preserved=true`, `state=PRESERVED`, `protocol_match=false`**（`emb-ollama`）。
- v1 PUT `protocol=openai, endpoint=http://127.0.0.1:9999/v1` 同名模型 → **200 `preserved=true`**, `protocol_match=true`（`emb-otherport`）。
- 两 lane：fast=ollama、deep=匹配 → fast resolve **200 `preserved=true, protocol_match=false`**；deep 200 preserved=true（`emb-two-lane`）。
- 对照：无 binding → `preserved=false/NO_EXISTING_BINDING`；fallback 跨身份 409；matching control（openai + 1234/v1）→ preserved=true。
- 边界事实：`openai-buffered`（云端 https + credential）不能作为 embedding binding——`model_configuration.rs:218-221` 仅允许 `material`，实测 PUT 422（`emb-cloud`）；因此“https 云 endpoint 得到 preserved=true”在 v1 API 上不可达，真实 RED 是 ollama 与其它 loopback 端口/凭据维度。

### 1.4 Cherry NOTICE RED（`red-cherry.txt`）

- baseline `NOTICE.md:5`：“No prices are vendored or claimed.”；实际 vendored `upstream/data/models.json` **603** 条含 `pricing`（`input/output/cacheRead/cacheWrite`，金额形如 `perMillionTokens`，共 1653 处）、`provider-models.json` **1565** 条含 `pricing`、`providers.json` 125 `baseUrl` / 58 `apiKey`（值为公开控制台/文档 URL）/ 70 `docs`。
- 8 upstream + 1 local duplicate 已确认：`source_files` 8 项；`local_duplicates[0]` 为根 `providers.json`（==`data/providers.json`，blob `b8c915da…`）；`license_file=LICENSE`；`upstream/providers.json` 与 `data/providers.json` 逐字节相同。

### 1.5 crosswalk / 索引 / 9 命令 baseline RED（`red-crosswalk.txt`、`red-index.txt`、`red-commands.txt`）

- `git show HEAD:config/provenance/oss-reuse-crosswalk.json`：行 35 `.project-local/runs/be268a2d33/dsh-r2-b10-crosswalk/artifacts`、行 169 `workspace/intake/20261225-dsh-backend/B10-R2-SUPPLY-CHAIN-REPAIR.md`；另有 `decision.authority`、`artifact_root.layout_rule` 含 `.project-local`；`workspace/intake`×1、`.project-local`×3。
- baseline 公开索引：R4 已最终（§8）但 89/199/200/201/215/224 等仍写 “R4 进行中/未计入”；`old_r4_inprogress_lines=[200]` 复发于 GREEN 前扫描（见 §3.6）。
- baseline 9 命令：`core-command` enum 165、`core-contract` union 165、P05 `x-tauri-operations` 7、bridge 全含——**无漂移**（基线即 PASS）。

## 2. GREEN 证据（修复后，工作树 dirty；最终 HEAD 仍 `5e671eef`）

### 2.1 稳定窗口

最终快照 01:11:10 +08（`final-snapshot.json`）；全部检查完成后 01:13 复核：`git status --short` 37 项与快照完全一致、18 个关键文件 SHA-256 无变化（`green-stability-commands.txt`）。`git diff --check` exit 0。最终树 32 M + 5 ??。

### 2.2 P05 / egress 契约（独立复验）

- **Node 214 例：`TOTAL=214 AGREE_WITH_RUST=214 RED=0 RED_UNSAFE_ACCEPT=0 RED_OVER_REJECT=0`，exit 0**（`green-p05.txt`；同一探针，同一输入矩阵，RED→GREEN 对照）。修复后 schema 哈希：p05 `a510187b…cc56`、egress `259f5e93…1a4a`；生成物 p05 `ee77efe8…2c38`、egress `a9552293…d3de`。
- **Python 独立矩阵 200 例**（`green-p05-python.py` → `green-p05-python.txt`，exit 0）：`AGREE=188`、`SCHEMA_DIVERGENCES=12`、`EXT_DIVERGENCES=0`。12 条 schema-level divergence **全部是 purpose 的 128 B 上限用例**（43 CJK/129 B、128 CJK/384 B、40CJK+9ASCII、42CJK+abc、42 emoji、33 emoji）——纯 Draft 2020-12 把 `x-aaos-*` 当注解而接受；按声明的 `x-aaos-max-utf8-bytes`/`x-aaos-well-formed-unicode` 语义（生成的 TS validator 与仓库测试的 `ExtendedDraft202012Validator` 都强制）则 200/200 与 Rust 一致。lone surrogate 由 pattern 本身在 Python/Node 均拒绝。
- **refusal 契约**：`P05RefusalReasonCode` 49 unique、`PublicResearchEgressRefusal` 34 unique、34 ⊂ 49（missing=[]）；已知码 ACCEPT、未知码 `not_a_real_reason` 在两 DTO 均 REJECT。`public_query_egress_not_admitted` 不在 refusal enum（作为 durable receipt 自由字符串仍可读，`P05ReceiptDto.reason_code` 未被收紧）。
- **生成器 `--check`**：`generate_public_research_p05_contract.py`、`generate_public_research_egress_contract.py`、`generate_model_provider_contract.py` 均 exit 0（最后一项输出 `model-provider registry and DTO are current`）。
- **pytest（本人独立重跑）**：3 个契约文件（model-provider + egress + p05）**532 passed / 0 failed / 0 skipped**，22.50 s，exit 0（`green-contracts.txt`）；加 bulk-schema / route-inventory / verification-map / number-consistency 共 7 文件 **630 passed**，exit 0（`green-contracts-all7.txt`）。对应修复前基线为 11+91+98=200 例；新增 ~332 例，旧断言未见削弱（见 §3.7）。
- **修复 agent 收据（引用，未替代本人复验）**：`dsh-r41-p05-pytest-final-02` 621 passed / exit 0 / `source_consistent=true` / patch `f335f0c0487d`；`dsh-r41-p05-core-all-02` **14 passed / 0 failed**（真实 Axum Router + 真实 handler/domain/SQLite，LIFO synthetic worker；`LOCAL_PASS`、consistent）；`dsh-r41-p05-tauri-01` **4 passed / 0 failed / 169 filtered**（`LOCAL_PASS`、consistent、patch `25c869ce`）。
  - 注：`dsh-r41-p05-core-all-01` 子进程同为 14 passed，但 dev 收据 `INVALIDATED`（运行中其它 agent 改树）——已如实保留，由 `-02` 取代；`dsh-r41-p05-pytest-final-01/02` 同为 621 passed。
  - P05 新增 Rust 测试覆盖 NUL/C0/C1 首/中/尾、lone surrogate raw JSON（search 400 plain extractor error、grant 422 `public_egress_grant_body_invalid` 既有映射）、128 B/4000 B/1000 cp 边界、合法空白/emoji/FEFF/NBSP、零 worker/零 run 行；既有 13 测试未改，仅追加 +340 行。
- **Tauri preflight**：`src-tauri/src/core_bridge.rs` 仅 +159 行（0 删除），为 `mod public_research_egress_routes` 追加 `public_research_unicode_and_utf8_bounds_match_core` 单测与类型/边界断言；`public_research_purpose/query` 逻辑未改（既有实现已与 Rust 同义，本人对照 `core_bridge.rs:343-363` 与 domain 规则确认）。
- **OpenAPI/HTTP 合同**：R206/R275/R276 的 query/purpose pattern 与 schema 逐字相等并带 `x-aaos-*`（r41-p05 测试断言 + 本人抽读 diff）；R206 `request_id` 由 `^[A-Za-z0-9_.-]{1,128}$` 收紧为 `^[A-Za-z0-9_-]+$` + min/max 128，与 Core `finite_id`/P05/Tauri 对齐（R4 已知差异，属修正）；HTTP 合同仅 public research 段与 model 段（各自主责）改动，§3/§6 计数未动，路由库存测试通过（190 对）。

### 2.3 P19 只读零写入 + Embedding 完整身份（真实 release Core，本人独立探针）

- 最终二进制：`archeaxis-api.exe` 28,144,128 B，SHA-256 `68aac600ebb5ca59aee88672158c6fa4ee6369c26dbe0cdbdd699d92154d5d4d`（构建于 01:07:28，晚于全部 model 源码最后修改 01:05:50；审计前后哈希不变）。`green-p19.py --core-exe …` → **22/22 检查 PASS，exit 0**（`green-p19-db.json`、`check-p19-02.txt`）；较早的 `6a6d2e0e…` 中间二进制上同样 22/22（`check-p19-01.txt`），可作对照。
- **fresh DB**：`POST /resolve` 对 embedding deep / answer fast / speech fast / document_check deep 均 **503 `MODEL_CONFIGURATION_UNAVAILABLE`**；identity 0→0、36 表计数 delta `{}`、`data_version` delta 0；错误消息不含 `ui_workspace_identity`/`workspace_meta`/`sqlite`/`SELECT`。
- **fresh GET registry**：200；6 providers / 10 models / 7 purposes、8 source + 1 dup；`policy{real_prices:false, real_calls:false, read_only:true, credentials_included:false}`；全部 `sdk_pins.*.installed` 非 true（`local-kokoro:null`）；零写。
- **fresh 422**：`MODEL_RESOLVE_REQUEST_INVALID`，零写。
- **初始化后无 binding**：旧 v1 `GET /config` 200 rev0（identity=1，既有主动初始化保留）；embedding resolve 200 `preserved=false`, `existing_model_id=null`, `state=NO_EXISTING_BINDING`, `migration=NOT_PERFORMED`, `index_persisted=false`, `dimension=UNKNOWN`, `model_version=UNVERIFIED`, `identity_basis=NO_V1_BINDING`；resolve 后零写；answer/speech `legacy.binding_present=false`。
- **同名异协议/异 endpoint/凭据**：ollama binding → deep 与 fast 均 **409 `NEEDS_INDEX_REBUILD`**；9999 端口 → 409；同 1234/v1 但 `credential_ref=aak_cred_…` → 409；三者 409 后零写、旧 v1 配置逐字段未改（rev1、profile/binding 原样）。
- **完整固定身份对照**（openai + `http://127.0.0.1:1234/v1` + index model + 无 credential）：200 `preserved=true`, `state=PRESERVED`, `migration=NOT_REQUIRED`, `existing_model_id=index_model`, `identity_basis=FULL_V1_IDENTITY_MATCH`, `index_persisted=false`, `dimension=UNKNOWN`, `model_version=UNVERIFIED`；`legacy.protocol_match/model_match=true`；请求前后零写；响应通过新 `model-provider.schema.json` 的 `ResolvedRoute` 校验；`readiness=[REGISTERED,SDK_NOT_INSTALLED,EXISTING_CHANNEL_NOT_WIRED,NOT_GRANTED]`、`wired=false`、`authorization=NOT_GRANTED`、`invoked=false`、`real_calls=0`。
- **两 lane**：fast=ollama 坏 + deep=匹配 → fast/deep 均 409、零写、旧配置未改；fast/deep 都完整匹配 → 均 200 `preserved=true`、零写。
- **fallback/主模型**：有完整 binding 时 fallback `openai/text-embedding-3-small` → 409 `NEEDS_INDEX_REBUILD`；同名固定模型作为 fallback → 422 `FALLBACK_CYCLE`；显式主模型跨身份 → 409；全部零写。
- **身份依据核验**：`services/python-workers/search/semantic_ranking.py:18-19` `BASE="http://127.0.0.1:1234"`、`EMBED_MODEL="text-embedding-qwen3-embedding-0.6b"`；`:166` POST `/v1/embeddings`；`:133,176` 响应 `endpoint = BASE + "/v1/embeddings"`、`model_version="UNVERIFIED"`、`protocol="openai-embeddings"`；`semantic.rs:192,219` 校验 model 与 `openai-embeddings`、`index_persisted:false`。→ 新常量 `INDEX_EMBEDDING_ENDPOINT="http://127.0.0.1:1234/v1"`、`protocol="openai"`、`provider="lmstudio"` 是对真实 worker 的忠实约束，不是编造。
- **真实 Core 探针中未出现**：任何写表、任何真实模型/SDK/网络调用；`readiness` 未放宽；`cloud embedding binding` 仍 PUT 422（见 §4）。

### 2.4 Model 侧收据与 Tauri（含本人独立补跑）

- **本人独立补跑 Tauri P19**：`ARCHEAXIS_MSVC_VCVARS=…vcvars64.bat` + `cmd /c .project-local\tmp\run_tauri_model_r4.cmd` → **2 passed / 0 failed / 0 ignored / 171 filtered**，exit 0（`green-tauri-model.txt`）。测试名：`model_provider_payloads_reject_non_whitelisted_fields_types_and_bounds_before_http`、`model_provider_routes_are_fixed_and_forward_exact_paths_and_bodies`。→ r41-model 报告 §8.1 中“Tauri 定向未验”的缺口由本人用既有 R4 脚本 + MSVC overlay 补齐；r41-model 自己的 `r41-model-tauri` 失败在依赖解析（离线 registry 无 `serde_json =1.0.157`），属环境调用问题，非产品失败。
- **r41-model 最终收据**：`r41-model-final3-domain` **13 passed / LOCAL_PASS / consistent=true**；`r41-model-final2-api` **6 passed, 1 ignored（既有 fixture 重生成 helper）/ LOCAL_PASS / consistent=true**；`r41-model-v1tests2` 7 passed / LOCAL_PASS / consistent=true；`r41-model-v1api` 1 passed / LOCAL_PASS / consistent=true。
- **r41-model 自身 RED**：`r41-model-red-domain`（临时恢复 model-id-only）新测试在 ollama binding 上实际 `preserved:true` → 断言失败 child 101（INVALIDATED）；`r41-model-red-api`（临时恢复 `config::read`）fresh resolve 实际 200 而非 503 → 失败（log 显示 `left:200 right:503`）。已被备份 SHA 恢复并重新 GREEN；本人真实 Core RED 独立复现与之吻合。
- **contract 测试**：本人 3 文件 532 passed（含 `test_model_provider_contract.py` 11 项）；`captured/` 4 个 fixture 已随新 `EmbeddingIdentity` 字段重捕；`registry.json`+6 resolve+3 rejection 与 live 响应一致（测试断言）。
- **EmbeddingIdentity 契约**：`required` 新增 `index_persisted`（const false）、`dimension`（const "UNKNOWN"）、`model_version`（const "UNVERIFIED"）、`identity_basis`（`FULL_V1_IDENTITY_MATCH`/`NO_V1_BINDING`）；schema/生成器/生成物/捕获 fixtures/HTTP 合同 §74 同步；生成器 `--check` current；路由计数 190 未变。

### 2.5 Cherry NOTICE / 8+1（独立核对）

- `NOTICE.md` 首段已删除 “No prices are vendored or claimed.”，新增 “What the raw upstream files contain, and what the snapshot drops”：raw 含历史公开 catalog 数据（历史 public price 字段、endpoint/documentation URL）；运行时快照丢弃 price/endpoint/docs；`policy.real_prices:false`；历史价≠实时价；`metadata.website.apiKey` 是公开控制台/文档 URL 而非密钥；官方链接仅溯源、不授权。
- 本人复核数字与措辞一致：603 / 1565 / 125 / 58 / 70；`perMillionTokens` 1653；`openai.metadata.website` 的 `apiKey` 确为 `https://platform.openai.com/api-keys` URL。**运行时 `registry.json` 原文不含** `pricing`、`perMillionTokens`、`endpointConfigs`、`baseUrl`、`apiKey`、`api_key`、`api.siliconflow.cn`、`api.deepseek.com`（`final-facts.py`）。
- 8+1 结构未变：`source_files` 8、`local_duplicates` 1（同 blob `b8c915da…`、root `providers.json` 与 `data/providers.json` 字节相同）、`license_file=LICENSE`；`upstream/` 9 文件。上游 blob/SHA-256 测试通过。

### 2.6 crosswalk provenance（独立核对）

- 当前 `config/provenance/oss-reuse-crosswalk.json`：15,688 B、SHA-256 `4790b6a3895c080ccffc843a07695b9200a7334f351f9f21ee90f36f24a3db85`；原文字符串 `workspace/intake`=0、`.project-local`=0、`B10-R2-SUPPLY`=0（`green-provenance.txt`）。
- `refresh_20261225.report = docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b10`；`publication.private_evidence_published=false`、`artifact_root.published=false`；`public_evidence_hashes` 的 JSON/CSV portable hash 与 `outputs.*` 相等、`record_count=745`；B10 锚点存在于索引。
- 与 HEAD baseline 比对：14 个应保留字段（`schema`/`recorded_at`/`generator`/`producing_command`/`inputs`/`outputs`/`portability`/`decisions_input`/`verification_input`/`previous_manifest`/`refresh_reason`/`audit_20261112`/`tracked_pointer_replacements`/`paths_removed_from_git`）逐一 `True` 不变。
- **记录值核验**：按其 `recompute_command` 定义（`t.index('<a id="b10"></a>'):t.index('<a id="b11"></a>')`，含 B10 节尾换行、LF 规范化）实算 = `50f82b3cd188c9d448456d7b018d986c62bc0992ebb8f7df54e484cdfa1192a2`，与 `section_sha256_recorded` 一致（`RECORDED_NOT_GATED`，非门禁）。本人初次以 `split/join` 去尾换行得 `75948cd7…`（2362 字符），系本人口径差异，按 manifest 自带命令复算一致。
- **本人独立 pytest**：`test_oss_reuse_artifact_manifest.py` + `test_resource_catalog_projection.py` + `test_mfx001_supply_chain_ledger.py` = **47 passed**（25+16+6），exit 0，25.76 s（`green-provenance-tests.txt`）；`scripts/audit/build_oss_reuse_inventory.py`、`docs/truth/SUPPLY_CHAIN_LEDGER.json`、`frontend/src/api/generated/resource-catalog.ts` 均未改（`git status` 无这三项，ledger 哈希 `80be81bd…` 与 baseline 相同）。

### 2.7 公开索引 / DOT 交接 / 脱敏与链接（独立核对）

- `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md`（61,851 B）：R4 已完成（`R4 已完成` 7 行、`R4 最终（已完成`）；原 “R4 进行中” 旧句清零（仅 R4.1 的 §9 及引用保留“进行中/未计入”）；`<a id="r41"></a>` + `## 9. R4.1 进行中（未计入；最终由 lead 更新）` 存在；`<a id="b10"></a>` 存在。
- 新 `docs/current/AAOS-DSH-R41-P05-P19-HANDOFF.md`（44,188 B）：27 个本地链接全部可解析、0 私有路径 token；9 命令全部出现；写明 UI 未联动、真实模型/SDK/公网未调用、DOT 负责 P45 授权 UI/P19 预览/22 页/视觉。
- **本地链接**：索引 125 个本地链接 **0 缺失**；交接 27 个 **0 缺失**（`green-docs-final.txt`）。
- **脱敏/私有路径（R4.1 改动范围）**：index/candidate/UI-first 的 `git diff` 新增行中仅 1 处命中 `workspace/intake`——为索引 §8 的 “0 个 `workspace/intake` 文件”计数说明（非链接/非本机路径）；新增行 0 个 `.project-local` 链接、0 个本机绝对路径、0 个凭据。索引原文 6 处 `workspace/intake` 均为同类计数/政策说明，非链接。**预先存在的** `AAOS-UI-FIRST-EXECUTION-20261009.md` 历史段有大量 `.project-local` 链接与缺失历史运行链接（本审计全量扫描所见），**非 R4.1 引入**（其 diff 新增 10 行 0 命中），不在本轮修复范围；不据此判 R4.1 失败，但记录为既有公开文档债务。
- `scripts/ci/check_document_authority.py` → exit 0（`single current record…coverage complete`）；`scripts/maintenance/check_authority_sha_consistency.py` → exit 1，仍是既有 3 条分支级原因（HEAD≠origin/main、authority record≠HEAD 等），未削弱/未绕过（与 R4 一致）。
- **R4.1 章节仍为“进行中/未计入”**：这是 r41-index-dot 按分工故意留给 lead 的回填位（最终验证读数、提交/封存身份、将 25 passed 并入 B10 等）；不属于缺陷，但 lead 交付前需更新，否则公开索引与最终状态不一致。
- 既有说明：`dev.py` 的 docs 收据 `r41-public-index-docs-02` 因并行写树 `INVALIDATED`（子进程 97 passed）；本人未重跑该 5 文件 docs 集，仅跑契约/门禁 7 文件、文档权威、链接/脱敏扫描与聚焦 docs 测试之外的检查。r41-index-dot 另有直接 pytest 97 passed 记录。

### 2.8 9 命令映射（当前树）

`packages/contracts/v1/core-command.schema.json` enum 165 项；`frontend/src/api/generated/core-contract.ts` `CoreOperation` 165 项（与 enum 一致）；`src-tauri/src/core_bridge.rs` 9 命令全在（P05 7 + P19 2），`x-tauri-operations` 恰 7 项；逐命令核对（`green-stability-commands.txt`）：
`public_research_egress_grant/revoke/search/read/list/cancel/materialize` + `model_providers_list` + `model_provider_resolve` → core_command/core_contract/bridge 全 `True`（P05 七命令另 `x-tauri-operations=True`）。`core-command.schema.json`、`core-contract.ts` 相对 HEAD 未改；`core_bridge.rs` 仅追加 P05 测试，P19 route/白名单逻辑未改。既有观察：bridge `Operation` 166 变体比 schema enum 165 多一个 `workspace_restore_preview`（非 R4.1 引入，未改；`every_schema_command_is_accepted_by_the_host_contract` 只保证 schema→Host）。路由仍 190 对（route-inventory 测试在 630 passed 中）。

## 3. 独立判断：是否绕过授权 / 伪造 reason / 放宽 scope / 降门禁

1. **未放宽授权/scope**：未改路由计数（190）、未新增表（fresh DB 均 36 表）、未改授权/capability/egress 语义；P05 grant→search 顺序、撤销/过期/迟回测试仍由既有 13 Core 测试保留 + 新增边界测试只追加；`readiness` 仍 `wired=false`/`NOT_GRANTED`/`real_calls=0`/`SDK installed 非 true`；无真实模型/SDK/网络/凭据。
2. **未伪造 reason / 未知错误仍 fail-closed**：`P05RefusalReasonCode` 49 与旧 egress 34 均为实际 handler 码集（测试按源码 `failure(...)`/`failure(StatusCode::…)` 提取并断言枚举 == 并集、⊆ emitted）；未知码在两 DTO 均 REJECT；`public_query_egress_purpose_invalid` 保留为防御码并在描述中写明真实 HTTP 为 422 `public_query_bounds`；durable `public_query_egress_not_admitted` 等仍是 receipt 自由字符串，不混入 refusal。grant 的 lone-surrogate 422 是既有 extractor→handler 包装（`public_egress_grant_body_invalid`），非伪造 envelope（P05 测试已按真实行为修正）。
3. **未降门禁/未弱化断言**：新增测试无 `#[ignore]`/`skip`/`xfail`（除既有 `capture_r4_contract_fixtures_once` 重捕 helper 保持 1 ignored）；契约测试从 200 → 532/630；旧 refusal 断言从“19 代表码子集”改为“34 精确并集 == 三路由并集 ∧ ⊂ 49 ∧ 差集恰 15 码”，并新增 emitted 提取断言——为加强而非削弱；被删的 `assert r3_enum <= set(enum)` 等均有更强替代（§2.2、`git diff tests/contract` 已核）。旧 v1 测试 7+1 passed；R4 主/fallback/409/旧配置无损/重启/fail-closed 断言保留（仅 setup 在首次 resolve 前显式走旧 v1 GET 初始化，以适配 fresh-503 行为变化）。
4. **P19 fresh 503 是行为收紧而非绕过**：fresh DB resolve 由 200（写 identity）→ 503 + 零写，符合 task-23 要求；旧 v1 GET/PUT 主动初始化保留；调用方需先完成既有 workspace 初始化（r41-model 已同步 R4 测试 setup 与 HTTP 合同/NOTICE）。**潜在影响**：若其它脚本/前端假设“fresh workspace 上 P19 resolve 直接返回 preserved=false 200”，需改为先 `GET /api/v1/model-configuration`；本审计未发现此类残留调用方（R4 真实 Core 探针 `r4_real_core_probe.py` 本身先 GET model-configuration，不受影响）。
5. **未绕过既有硬门**：`check_authority_sha_consistency.py` 的 3 条分支级 FAIL 保留；未 push/commit/merge/发布；未改旧 R3/R4 seal；未上传私日志。R4.1 未做最终封存（lead 职责）。
6. **Tauri/runtime 状态如实**：真实 Tauri 窗口/安装版/真实公网检索/真实模型/SDK 调用均未验；P05 Core 用真实 Router+合成 worker，P19 用真实 release 进程 + 合成 SQLite；不夸大。

## 4. 非阻断观察（建议 lead 知悉/在收尾说明中保留）

1. **fast lane 无 binding、deep lane 有完整固定身份 binding 时**：`resolve embedding fast` 仍 200 `preserved=true`，同时 `legacy_configuration.binding_present=false`（`green-p19-db.json` observations）。理由：`preserved` 指固定查询时索引身份（worker 固定 1234/model，与 lane 无关）；所有既有 binding 都经过完整校验；但“请求 lane 自身无 binding”这一事实仅在 `legacy_configuration` 可见。若产品希望 `preserved` 同时蕴含“请求 lane 已绑定”，需另立语义；本轮任务（所有既有 binding 参与校验）已满足。**非安全缺口**。
2. **cloud https endpoint 的 embedding binding 不可构造**：v1 `openai-buffered` 仅允许 `material`（`model_configuration.rs:218-221`），PUT 422；因此 R4.1 的“https 云 endpoint 不能 preserved=true”只能由领域测试覆盖，HTTP API 不可达。真实 API RED/GREEN 以 ollama + 其它 loopback 端口 + 绑定 credential 为准。
3. **纯 Draft 2020-12 `jsonschema` 不强制字节/Unicode 扩展**：12/200 个 purpose 超字节例在纯 jsonschema 下被接受；生成 TS DTO 与仓库 `ExtendedDraft202012Validator` 均拒绝（规范写明于 schema description/HTTP 合同）。**外部 Python 消费者若只用官方 `jsonschema` 而不注册 `x-aaos-*` 处理器，需自行加字节/well-formed 检查**；否则 TS/扩展 Python/Rust/Tauri 同义，纯 Draft 不同义。建议 DOT/外部消费者统一用生成的 P05 DTO 或扩展校验。
4. **query 4001 B 与 ≤1000 cp 互斥**：合法 UTF-8 下 ≤1000 cp 最多 4000 B，故 query 的 4001 B 例必然 >1000 cp；Rust/Tauri 两条都拒，测试覆盖 1001 cp/4001 B。`x-aaos-max-utf8-bytes=4000` 对 query 是冗余下限声明（对 purpose 才是独立约束）。
5. **公开文档既有债务（非 R4.1 引入）**：`AAOS-UI-FIRST-EXECUTION-20261009.md` 历史段含大量 `.project-local` 链接与缺失的运行链接（本人全量扫描命中）；R4.1 新增行 0 命中。R4.1 改动范围内的 index/handoff 链接 0 缺失、0 私有路径。
6. **索引 B10 节仍记 R2 的 `16 passed`**（现为 25 passed）；`R41-PROVENANCE-POINTERS.md` 明确由 lead 在更新索引 B10 时并入并重算 `section_sha256_recorded`（当前记录值在 B10 原文未改时复算一致）。若 lead 改 B10 文本须同步重算，但测试不把它当硬门禁（`RECORDED_NOT_GATED`）。

## 5. 未验 / 未做（如实）

- 未运行全仓 pytest / 全 workspace cargo / 原生 Tauri 窗口或安装版 / 云 CI / Owner 验收 / 真实公网检索 / 真实模型或 SDK 调用（按任务禁止）；未做真实向量迁移（无持久索引可迁移）。
- 未重跑 R2/R3 旧 B02–B13 切片；旧回执仍绑旧提交。
- 未做最终 commit / merge main / 封存 / 更新公开索引 §9 最终读数与 R4.1 seal；当前所有修复均为未提交工作树改动，HEAD 仍 `5e671eef`，`final-snapshot.json` 记录的是 dirty tree 的 SHA，不是干净提交回执。
- `dev.py` 干净树最终收据：p05 的 pytest-final-02 / core-all-02 / tauri-01 与 model 的 final3-domain / final2-api / v1tests2 / v1api 为 `LOCAL_PASS + source_consistent=true`；但整棵共享树仍 dirty，**没有 R4.1 整体干净提交/封存回执**，需 lead 收尾时重跑/封存。
- 未核（超出范围）：其它文档中历史 `.project-local` 链接债务；bridge `workspace_restore_preview` 既有额外变体；exact-SHA CI。

## 6. 复跑入口与证据索引（均为忽略目录 `.project-local/runs/be268a2d33/r41-audit/`）

| 用途 | 命令 | 证据 |
| --- | --- | --- |
| P05 Node 矩阵（RED/GREEN 同一脚本） | `node .project-local/runs/be268a2d33/r41-audit/red-p05.mjs` | `red-p05.txt`（RED，exit 2，109 unsafe）、`green-p05.txt`（GREEN，exit 0，214/214） |
| P05 Python 矩阵 | `<ci-venv>/python.exe -X utf8 -B .project-local/runs/be268a2d33/r41-audit/green-p05-python.py` | `green-p05-python.txt`（200 例；ext 0 divergence） |
| 真实 Core P19/embedding（GREEN） | `<ci-venv>/python.exe -X utf8 -B …/green-p19.py --core-exe .project-local/build/cargo/release/archeaxis-api.exe --python <ci-venv>` | `green-p19-db.json`、`check-p19-02.txt`（22/22；exe `68aac600…`） |
| 真实 Core P19/embedding（RED） | 同上 `red-p19.py`（对 R4 旧 exe `9f8d5de4…`） | `red-p19-db.json`、`red-p19-db.txt` |
| Tauri P19（本人补跑） | `ARCHEAXIS_MSVC_VCVARS=…vcvars64.bat` 后 `cmd /c .project-local\tmp\run_tauri_model_r4.cmd` | `green-tauri-model.txt`（2 passed/171 filtered） |
| P05 契约/门禁 pytest | `.project-local/build/be268a2d33/venv/Scripts/python.exe -B -m pytest <files> -q -p no:cacheprovider`（TMP 指向 `.project-local/tmp/r41-audit`） | `green-contracts.txt`（532 passed）、`green-contracts-all7.txt`（630 passed） |
| 生成器 | 三个 `generate_*_contract.py --check` | 本次输出：全部 exit 0 |
| provenance | `pytest tests/workflow/test_oss_reuse_artifact_manifest.py tests/contract/test_resource_catalog_projection.py tests/test_mfx001_supply_chain_ledger.py` | `green-provenance-tests.txt`（47 passed）；`green-provenance.txt` |
| 文档/链接/脱敏/9 命令/稳定性 | `green-docs-focused.py`、`check_document_authority.py`、`final-stability.py`、`commands-check.py`（baseline）、`final-facts.py`、`check-b10-hash.py` | `green-docs-final.txt`、`green-stability-commands.txt`、`final-snapshot.json`、`green-commands-final.txt` |
| RED 静态/基线 | — | `red-static.txt`、`red-cherry.txt`、`red-crosswalk.txt`、`red-index.txt`、`red-commands.txt`、`baseline-*` 目录 |
| 修复 agent 报告（引用） | — | `workspace/intake/20261225-dsh-backend/R41-P05-CONTRACT.md`、`R41-MODEL-READONLY-IDENTITY.md`、`R41-PROVENANCE-POINTERS.md`、`R41-PUBLIC-INDEX-DOT-HANDOFF.md` |
| 修复 agent 收据（引用） | `dev.py --run-id …` | `dsh-r41-p05-pytest-final-02`、`dsh-r41-p05-core-all-02`、`dsh-r41-p05-tauri-01`、`r41-model-final3-domain`、`r41-model-final2-api`、`r41-model-v1tests2`、`r41-model-v1api` |

**最终判定：R4.1 修复项独立复验 PASS（6/6），无 FAIL；4 条非阻断观察与 §5 未验边界需在 lead 收尾说明/公开索引 §9 中如实保留。**
