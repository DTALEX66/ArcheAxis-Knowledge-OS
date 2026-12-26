# R4.1 联合集成前收口 · 最终验证（2026-12-26）

**范围**：基于 R4 冻结与 cloud **`3064e70c`**（能力聚焦与 AI 资产授权 UI；13 文件与远端相同，未改 UI/未覆盖）；保留 R3/R4 全部旧通过/失败回执与封存（不重建完整副本）。**R4.1 代码提交 dev `c94f4436`（tree `88a96f7a`）/ clean `438b3f1f`（tree `11f112e5`）**；回执/文档收尾 dev `190e0d7c`（tree `72ecb135`）/ clean 最终 **`8dd77f2d`**（tree `e19dec2f`）；相对 R4.1 clean 基线 `77365362` 改 **33 个非证据路径**、0 个 `workspace/intake`；相对 cloud `3064e70c` clean 共 155 个非 workspace 路径（含此前重放成果）；非 workspace 与 dev 一致；其后仅回执/文档提交。**未 push、未合 main、未发布、未改 UI、未新增 HTTP 路由（仍 190）、未建第二配置库/新表；未调用真实模型/SDK/公网，未付费；C 盘未主动写入；仅 D 盘隔离构建/日志。**

## 1. 基线与旧证据保全

- **R3 冻结**：dev `9c677ebd` / clean `df6754f2`；R3 封存 `.project-local/sealed/20261225-dsh-backend-r3/` public ZIP `763be598…`、evidence ZIP `324c154a…` **未改**。
- **R4 冻结**：dev `92620a0a` / clean `f255cb45`（代码 `da285d1a`/`45b346aa`）；R4 delta seal public `7702ee88…`/evidence `b57f29bf…` **未改**；R4 最终回执仍绑 `da285d1a`，不静默移签。
- **R4.1 基线**：合并 cloud `3064e70c` 后 dev `5e671eef` / clean `77365362`；`2842f53f`、`df6754f2`、`f255cb45`、`3064e70c` 均为 clean 祖先。R3/R4/R4.1 旧通过/失败/INVALIDATED runs 原样保留在 `.project-local/runs/be268a2d33/`；本轮仅记录引用/哈希（`r41-evidence/r3-r4-evidence-preservation.json`），不重建完整副本。
- **R3/R4/R4.1 边界**：R4.1 clean 最终 `8dd77f2d`（tree `e19dec2f`）已包含回执文档同步；R4.1 delta 封存 public 绑定 `8dd77f2d`、base `77365362`。R3/R4/R4.1 的通过只覆盖各轮定向套件；**未重跑旧 B02–B13 等无关切片**，旧回执不移签。R3/R4 clean 封存是 clean 文档态脱敏派生件，不等于代码 source commit；本页区分二者。

## 2. 四项 P0/P1 修复（最终结果）

### 2.1 P05 契约边界与 refusal（PASS）
- **问题（RED 已独立复现）**：`EgressQueryText/EgressPurpose` pattern 中的 `\S` 可匹配控制符/lone surrogate；Node 生成 DTO 214 例中 **109 unsafe ACCEPT**（query NUL/C0/DEL/C1 首中尾、purpose 首尾单控制符、lone surrogate、purpose 43 CJK/129B 等），真实 Rust `Request::validate`/`valid_purpose` 拒绝 → TS/Core 不一致。
- **修复**：两个 schema 去 `\S`，显式拒绝 C0（U+0000–U+001F）、C1（U+007F–U+009F）、lone surrogate（`\ud800-\udfff`）、非法 UTF-8/Unicode 边界，首/中/尾全位置同义；保留 query 合法前导/尾随空格（trim 后非空）、purpose 必须等于 trim；`x-aaos-max-utf8-bytes`（query 4000 / purpose 128）与 `x-aaos-well-formed-unicode` 由生成 TS validator 显式执行（JSON Schema maxLength 只数码点）；生成器 `--check` 同步；Rust/Tauri 原有控制符+bytes 规则不放宽，Tauri preflight 补单测。OpenAPI public research 段/HTTP 合同同步。
- **Refusal**：旧 `PublicResearchEgressRefusal` **19→34 码** = R206 search 26 ∪ R275 grant 10 ∪ R276 revoke 5 的真实并集（补 `workspace_identity_or_restore_changed`、`workspace_read_unavailable`、`public_query_bounds` 等 15 码）；`P05RefusalReasonCode` 仍 **49 码**（七路由权威）；差值 15 码为 read/list/cancel/materialize 专属，由 P05 覆盖。未知 reason 一律 DTO fail-closed；旧历史/失败读回 `reason_code`（`public_query_egress_not_admitted`、publication-time、`public_research_*`）保持自由字符串可读；未伪造拒绝 reason、未放宽 scope/授权。
- **实测纠正**：真实 HTTP search 非法 purpose 先被 `Request::validate` 返回 `422 public_query_bounds`；`public_query_egress_purpose_invalid` 为 domain 防御码，保留在 49/34 集合内并写入描述/合同/测试。
- **验证**：Node 同一 214 例 **214/214 AGREE**；Python 独立 200 例边界 0 分歧（12 纯 Draft 不强制 `x-aaos-*`，生成 DTO/扩展校验强制）；真实 Core `public_research_egress` **14 passed**（合法空格 200、NUL/C0/C1/lone surrogate 拒绝、128/129B、1000/1001 chars、4000/4001B；raw lone surrogate search→Axum 400 plain，grant→422 既有包装，不伪造 envelope）；Tauri P05 4 单测通过；pytest 中 egress 272、P05 249 例。

### 2.2 P19 模型目录真正只读（PASS）
- **问题（RED）**：`model_providers.rs` 调 `config::read(conn)`；旧 `model_configuration::read` 对未初始化 workspace 调 `workspace_id` INSERT `ui_workspace_identity_v1`；真实 R4 Core fresh DB `POST /resolve` → 200 且 identity 0→1。
- **修复**：改为 `config::read_only(conn)`；旧 v1 `GET/PUT model-configuration` 主动初始化行为不变。fresh DB：`GET /api/v1/model-providers` 200 仅静态、零写；有效 resolve（answer/embedding/speech/未知模型/跨身份 fallback）→ **503 `MODEL_CONFIGURATION_UNAVAILABLE`**，`total_changes`、identity、`workspace_meta`、`capability_settings`、`jobs`、`job_attempts`、`review_events`、`knowledge` 增量全 0；非法请求 422 零写；旧 v1 GET 恰好初始化 1 个 identity 后，正常 P19 GET/resolve、未知/权限拒绝、gate 读取（含失败 503）均零写。
- **验证**：领域/API 真实 temp SQLite 测试；真实 release Core 进程 29 步探针复核（fresh identity 0/零写/503，初始化后读零写）。

### 2.3 Embedding 完整身份与 preserved 语义（PASS）
- **问题（RED）**：R4 只比 `profile.model`；真实 Core 同名 Qwen 但 protocol=ollama / endpoint 127.0.0.1:9999 仍 `preserved=true`（`protocol_match=false`）。
- **修复**：**仅当两 lane 所有既有 v1 embedding binding 都完整证明** `model=text-embedding-qwen3-embedding-0.6b`、`provider=lmstudio`、`protocol=openai`、`endpoint=http://127.0.0.1:1234/v1`、`credential_ref=null` 时才 `preserved=true`（依据 `semantic_ranking.py` BASE `http://127.0.0.1:1234` + `/v1/embeddings` 与 `semantic.rs` 固定身份）。否则（ollama、https、异端口、无 `/v1`、`[::1]`、有凭据、两 lane 任一不符、主或 fallback 跨身份）→ **409 `NEEDS_INDEX_REBUILD`**；无 binding → `preserved=false/NO_EXISTING_BINDING/NOT_PERFORMED`；不新增“UNCONFIRMED 200”状态，统一 fail-closed 409。`EmbeddingIdentity` additive：`index_persisted:false`、`dimension:"UNKNOWN"`、`model_version:"UNVERIFIED"`、`identity_basis:"FULL_V1_IDENTITY_MATCH"|"NO_V1_BINDING"`；不声称持久向量索引/迁移成功；拒绝后旧 v1 配置读回不变；readiness 仍 `NOT_GRANTED`/未接线/0 调用/`installed=false`。
- **验证**：领域 13 passed（含合成同名异 provider fallback）；API 6 passed+1 ignored；真实 Core 进程：ollama/9999/无 `/v1` → 409、完整匹配 → 200 preserved=true/index_persisted=false、匹配后跨身份 fallback → 409；两 lane/凭据由领域/API 测试覆盖（v1 对 https 云 embedding PUT 本身 422，不构成 preserved=true 路径）。

### 2.4 Cherry MIT 8+1、NOTICE 与 provenance（PASS）
- **Cherry**：`catalog.source_files` **8 个真实上游路径**；根 `upstream/providers.json` 单列 `local_duplicates[0]`（与 `data/providers.json` 同 blob `b8c915da…`/SHA 的本地重复派生别名，不计 upstream）；LICENSE 单独 vendored；上游字节未改、blob/许可校验保留、AGPL 应用不迁。NOTICE 删“No prices are vendored and claimed.”并改明：raw upstream 含历史公开价格记录（models 603、provider-models 1565）与 endpoint/documentation URL（providers baseUrl 125、apiKey 字段为公开 URL 非密钥、docs 70）；**运行时精选快照不采纳价格/endpoint/文档 URL、不宣称实时价格/费用、无个人凭据、不发请求；官方链接仅溯源不是密钥/授权**。测试断言 8+1/无价格凭据字段/措辞/上游许可。
- **Provenance（用户追加）**：`config/provenance/oss-reuse-crosswalk.json` 私有 intake 报告/本机 run-artifact 路径 → 公开验收索引 `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b10` + `public_acceptance_index`/`public_evidence_hashes` 哈希标记；`artifact_root.published=false`、`private_evidence_published=false`；原报告/日志不上传；745 记录、369 池、输出 portable digests（JSON `e030a537…`、CSV `199b7b8b…`）、generator `fd7c0fba…`、六输入哈希均不变；ledger `current_crosswalk` 与 resource-catalog 无需再生（字节未变，`generate_resource_catalog.py --check` exit 0）；旧 `audit_20261112`/历史归档保留。`test_oss_reuse_artifact_manifest` **16→25 passed**（新增公开指针/无私有路径/哈希自洽/control；旧断言保留）；B10 节文本更新后 `section_sha256_recorded` 已重算；定向 25+16+6=47 passed。

## 3. 公开索引与 DOT 交接（PASS）
- 更新 `docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md`：R4/R4.1 状态冲突清理；R4.1 最终节（身份/结果/边界）；B10 provenance；保留 R2/R3/R4 历史回执与封存身份；无私有 intake/本机路径/原始日志/凭据。
- 新建 `docs/current/AAOS-DSH-R41-P05-P19-HANDOFF.md`：9 命令（P05 7 + P19 2）payload/response/schema/DTO/生成器、三层错误码、grant→search 顺序、旧历史只读、撤销/过期/迟回、fail-closed、禁止绕过、真实错误例夹具、DOT 待办（P05 授权 UI R457、P19 目录/计划预览、22 页与视觉）。**DOT UI 仍未联动**（当前前端仍发旧 body → fail-closed `CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED`）；不声称 UI 已改/真实模型已执行。
- 9 命令映射核对无漂移：`core-command.schema.json` 165 项含 9；`CoreOperation` 一致；`core_bridge.rs` 9 条均有 route；P05 x-tauri-operations 7；P19 2。既有额外 `workspace_restore_preview`（Operation 多 1）非本轮引入。
- 索引 125 本地链接、25 锚点 0 缺失；交接 27 链接 0 缺失；公开文档无私有路径/凭据；`check_document_authority.py` PASS；链接/脱敏扫描 PASS；`check_authority_sha_consistency.py` 仍 3 条既有分支级 FAIL（未绕过）。

## 4. 最终有效回执（提交树 `c94f4436`，干净）

| run-id | 范围 | 读数 | 结果 |
| --- | --- | --- | --- |
| `dsh-r41-final-01-domain` | `model_provider` 13、`model_configuration` 7、`public_research_runs` 15 | **35 passed / 0 failed** | LOCAL_PASS，source_consistent=true，source_dirty=false |
| `dsh-r41-final-02-api` | `model_provider_api` 6+1 ignored、`model_configuration_api` 1、`public_research_egress` 14、`public_research_api` 6、`research_state_api` 2、`capability_withdrawal_jobs` 3 | **32 passed / 1 ignored** | LOCAL_PASS，干净 |
| `dsh-r41-final-03-pytest` | 16 文件：model-provider/egress/P05/contract examples/bulk matrix/resource catalog/route inventory/number consistency/verification map/docs 5/provenance 3 | **791 passed / 0 failed / 0 skipped** | LOCAL_PASS，干净 |
| `dsh-r41-final-04-tauri` | `src-tauri --bin ArcheAxis` 全量（P19 2、P05 4、benchmark 2 等） | **172 passed / 0 failed / 1 ignored** | LOCAL_PASS，干净 |
| `dsh-r41-final-05-build` | 规范 release Core 构建（`--qualify-core-build`） | LOCAL_PASS；exe `68aac600ebb5ca59aee88672158c6fa4ee6369c26dbe0cdbdd699d92154d5d4d`，28,144,128 B | 干净 |
| `dsh-r41-final-06-realcore` | **真实 release Core 进程 29/29 steps**：fresh DB identity=0、GET registry 200 零写、resolve（answer/embedding/speech）503 零写、非法 422 零写；旧 v1 GET 初始化恰好 1 identity 后读零写、无 binding preserved=false/index_persisted=false；embedding [ollama]/[9999]/[no-v1] → 409、[match] → 200 preserved=true、匹配后跨身份 fallback 409、旧配置读回不变；P05 query NUL/C1/purpose 首控制符 → 422、合法首尾空格 grant 201、无 grant search 403、revoke 200、revoked search 403、旧 list 200、过期 403 | `PASS_REAL_CORE_R41_SYNTHETIC` | LOCAL_PASS，干净 |
| 直接门禁 | 3 生成器 `--check`、`check_vnext_contracts.py`、`check_document_authority.py`、链接/脱敏扫描、`git diff --check` | 全部 PASS / exit 0 | 通过 |
| 独立审计 | `r41-audit`（RED 先复现：Node 109 unsafe ACCEPT、真实 Core fresh DB identity 0→1、ollama/9999 preserved=true、NOTICE/crosswalk/index 旧状态；GREEN 214/214、真实 Core 22/22+29 步、Tauri P19 2、pytest 630、provenance 47 等） | **6/6 PASS，无阻断/无绕过/无伪造/无放宽** | 通过 |
| 未过/边界 | `check_authority_sha_consistency.py` | **exit 1**（3 条既有分支条件：HEAD≠origin/main 等）；非 R4.1 引入，未绕过 | 分支级 FAIL（如实） |

> 早先并发窗口的 RED/INVALIDATED 结果（如 `r41-model-red-*`、`dsh-r41-p05-core-all-01`、`r41-model-tauri` 离线 registry 缺 `serde_json=1.0.157` 失败）均如实保留本地 runs/报告；审计独立补跑 P19 Tauri 2 passed。最终表为提交后干净树复跑。R4/R4.1 均未重跑无关旧 B02–B13，旧回执不移签。

## 5. 逐项 PASS / FAIL / 未验（对照 R4.1 要求）

| 要求 | 判定 | 依据/边界 |
| --- | --- | --- |
| P05 schema/TS 拒绝 NUL/C0/C1 首中尾、lone surrogate、非法 UTF-8/Unicode；TS/Rust/Tauri/OpenAPI 同义 | **PASS** | 新 pattern + x-aaos 扩展 + 生成 validator；Node 214/214、Python 200 例边界、Rust Core 14、Tauri 4；纯 Draft 不强制 x-aaos 的 12 例已披露 |
| 保合法空格/非空/长度（1000 cp/4000B、128B） | **PASS** | query 首尾空格 grant 201/search 200；purpose==trim；128/129B、1000/1001、4000/4001 实测 |
| 旧 egress refusal 19 与 P05 49 对齐；各 endpoint/DTO 用正确契约；旧历史可读；未知 fail-closed | **PASS** | 旧 34=search∪grant∪revoke；P05 49 七路由；差集 15 说明；旧 receipt/list/reason 可读；未知 DTO 拒绝；真实 HTTP 纠正写合同/测试 |
| P19 真正只读：fresh DB 零写/明确 503 或未配置；不改变旧 v1 主动初始化 | **PASS** | `read_only`；fresh DB identity 0/全表增量 0/503；旧 GET 恰 1 identity；初始化后读零写；未知/权限拒绝零写；真实进程 |
| Embedding 只有真实完整索引/配置身份一致才 preserved；同名异协议/异 provider/endpoint/两 lane/fallback/无 binding 负例 | **PASS** | 全 lane 完整匹配才 preserved=true；否则 409；无 binding preserved=false；index_persisted=false/dimension unknown/version unverified；不冒迁移；旧配置读回不变；真实/领域/API |
| Cherry 8 真实上游 + 第 9 本地重复派生；NOTICE/manifest；历史价格≠实时价、链接≠密钥；不整迁 AGPL | **PASS** | 8+1+LICENSE；上游 blob 未变；NOTICE 措辞改；raw 603/1565 历史价格/125/58/70 链接/URL 事实；registry 无价格/凭据；AGPL 不迁 |
| `oss-reuse-crosswalk` 私有路径→公开验收索引+哈希标记；同步目录/台账；不上传原报告 | **PASS** | crosswalk 无 `workspace/intake`/`.project-local` 具体路径；public index `#b10`+hashes；745 records/portable digests 不变；ledger/resource-catalog 无需再生；25 tests；B10 hash 重算 |
| 公开索引旧“未提交/最终 LANDED”矛盾修复；保 code source/封存 doc identity；不移签/不上传日志 | **PASS** | 索引/候选/执行记录 R4.1 最终；R4/R3 绑定未改；无私有路径/日志；B10 更新；R3/R4 seal 未重建 |
| 联合候选：保留 P19 2 命令、P05 grant/revoke/query 桥、7×2 用途、旧 v1 配置；最新 DTO/schema/CoreOperation/Tauri 映射/真实错误例交 DOT | **PASS（接口）/ DOT UI 未联动** | 9 命令核对无漂移；handoff 列 schema/DTO/generator/错误夹具；P19 2/P05 4/Tauri 全量 172；**DOT 负责授权 UI（R457）、P19 预览、22 页/视觉，未改为已完成** |
| SDK 安装 vs 路径接线 vs 真实模型调用三态分清 | **PASS（如实）** | 全部 SDK `installed=false`；执行 `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED`；`authorization=NOT_GRANTED`；`real_calls=0`；无真实模型/SDK/公网；`document_check`/embedding/语音执行未接 |
| 增量 D 盘、不写 C、不重复全量副本、不上传私日志 | **PASS** | 仅 `.project-local` build/runs/sealed delta；R3/R4 原封存不动；R4.1 仅增量 delta；私日志本地 |
| 真实模型/SDK/公网/付费；真实 Tauri 窗口/安装版/云 CI/Owner 验收；全仓全量；旧 B02–B13 重跑 | **未验（部分禁止/不在范围）** | 不冒通过；旧回执不移签；R4.1 仅定向/相关套件 |
| `check_authority_sha_consistency.py` | **FAIL（分支级）** | 3 条既有分支条件；未绕过/未降门禁 |

## 6. 增量封存与复跑

- R3/R4 原封存未改；R4.1 仅做 **delta**（不重建完整副本）：输出 `.project-local/sealed/20261225-dsh-backend-r41-delta/`（public delta 仅 R4.1 clean `77365362..` 的非证据路径；evidence delta 仅 R4.1 新报告/保全清单脱敏副本；不含 R3/R4 全量证据副本与 raw logs）。字节/SHA 以该目录 `SEAL-MANIFEST.json`/`SHA256SUMS` 与 `MERGE-PACKAGING.md` 为准：R4.1 delta public ZIP 33 文件/34 成员、1,457,562 B、SHA-256 `e59ed520fbe553cf5501c00c68c5aeb097a611b9f157a37f71510821cd1ac7a9`；evidence delta ZIP 11 文件/12 成员、73,097 B、SHA-256 `35ed52d43c888e95b258b3b87e9a8b8c077c9340933f1e7caa6b2f34bb28d137`；`SEAL-MANIFEST.json` SHA-256 `d6c705da21d95b867f6a5607bb0b6de197ee9d4bcca9c657f9fa5aa44d2507e8`；`status=PASS`、本机路径/凭据残留 0、R3/R4 原封存未重建。R4.1 clean 最终 `8dd77f2d`（tree `e19dec2f`）；dev 文档收尾 `190e0d7c`（tree `72ecb135`）。
- 回执：`.project-local/runs/be268a2d33/dsh-r41-final-01-domain`、`-02-api`、`-03-pytest`、`-04-tauri`、`-05-build`、`-06-realcore`（本地 ignored）；旧 RED/失败 runs 保留。
- 复跑：Rust 经 `dev.py` + `scripts\ci\cargo_test.bat`（先 `--qualify-core-build` 当前提交）；Tauri 全量 `.project-local/tmp/run_tauri_all_r3.cmd`；真实 Core 探针本地 `.project-local/tmp/r41_real_core_probe.py`；生成器 `--check` 三个。
- 未 commit/push/merge main/发布（本提交由 lead 在本地分支完成；未推送）。
