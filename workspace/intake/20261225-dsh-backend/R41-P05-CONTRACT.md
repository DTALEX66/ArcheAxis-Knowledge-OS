# R4.1-P0 · P05 契约控制符 / Unicode / UTF-8 边界 + refusal 契约对齐（task-22）

- **任务**：共享任务 `task-22`（owner `r41-p05`）；基线 `dev 5e671eefd8b92fa67ca9ef73a20b3258500740a0`，分支 `work/aaos-dsh-backend-20261225`。
- **结论**：本切片范围内 **PASS**：正式 schema/生成器/生成 DTO 已修复并 `--check` current；Rust Core 真实 HTTP 边界、Tauri preflight 边界、Python jsonschema（扩展 validator）与 Node 生成 DTO 全部一致；旧 egress refusal enum 从 19 扩为 grant/revoke/search 的精确 34 码并集，P05 49 码保持七路由权威；OpenAPI 与 HTTP 合同 public research 段已同步。**未验**：真实 Tauri 窗口、真实公网检索、真实模型（均未调用）；未运行整个仓库全量 pytest（只跑本任务相关集合）；未 commit/push/stash/reset。工作树仍 dirty（含其他 R4.1 agent 的并行改动）。
- **没有改**：`crates/archeaxis-domain/src/public_research.rs`（核对后确认 Rust 规则已与目标一致，无需改动）、UI、路由、授权/scope、状态码映射、model provider 段、公开验收索引、`.project-local` 以外的日志/构建；未新增 HTTP 路由（仍 190）。

## 1. 逐项状态

| 项 | 结果 | 缩写依据 |
| --- | --- | --- |
| ① 修 `EgressQueryText` / `EgressPurpose` pattern（两 schema 同一定义） | **PASS** | 见 §2；共享 `$defs` 逐字相等（测试断言） |
| ① C0/C1（0x00–0x1F、0x7F–0x9F）全位置拒绝 | **PASS** | 6 个代表控制符 × 首/中/尾 × query/purpose；Node/Python/Rust HTTP/Tauri 全拒绝 |
| ① 非法代理 / 非 well-formed Unicode 拒绝 | **PASS** | `\ud800-\udfff` 入 pattern 且 `x-aaos-well-formed-unicode` + generated DTO 检查；lone/high/low/reversed 全拒；合法 surrogate pair/emoji 通过 |
| ① 保留合法空白（query 首尾/中间；purpose 内空白；purpose 必须等于 trim） | **PASS** | `"  spaced repetition  "`、内 U+00A0/U+3000、U+FEFF（Rust trim 不去它）等；全空白拒绝 |
| ② query ≤1000 code points / ≤4000 UTF-8 bytes；purpose ≤128 UTF-8 bytes | **PASS** | `x-aaos-max-utf8-bytes` + `x-aaos-well-formed-unicode`；`maxLength` 保留 code point 语义；Node/扩展 Python/Rust/Tauri 一致 |
| ② `--check` 再生 DTO | **PASS** | 两个生成器 `--check` exit 0；头部 SHA 随 schema 更新 |
| ③ Tauri preflight 同义 + 边界单测 | **PASS** | 既有 preflight 已与 Rust 同义（未改逻辑）；新增单测 4 passed；拒绝路径零 HTTP 断言保留 |
| ④ 旧 `PublicResearchEgressRefusal` 补全 grant/revoke/search 真实拒绝码 | **PASS** | 19 → **34**（精确并集，P05 49 的严格子集）；新增 `workspace_identity_or_restore_changed`、`workspace_read_unavailable`、`public_query_bounds` 等 15 码 |
| ④ P05 49 = 七路由权威；旧 egress = 34 三路由子集 | **PASS** | 测试断言 `r3_enum == union(search, grant, revoke)`、`set(p05) - set(r3)` 恰为 15 个 read/list/cancel/materialize 专属码 |
| ④ 旧历史/失败读回 `reason_code` 自由字符串仍可读；未知 refusal fail-closed | **PASS** | `P05ReceiptDto.reason_code` 未收紧；capture fixture 全通过；`public_query_egress_not_admitted` 仍不在 refusal enum；未知码 DTO 拒绝 |
| ⑤ OpenAPI public research 三 path patterns/描述/x-aaos-* | **PASS** | 与 schema pattern 逐字相等；另将 R206 `request_id` 正则与 Core `finite_id` 对齐（去掉点号） |
| ⑤ HTTP 合同 public research 段 | **PASS** | R206/R275/R276 行、R3 段、新增 R4.1 段、P05 段同步；§3/§6 计数未动，路由仍 190 |
| ⑥ 先红后绿 + 定向测试 | **PASS** | 见 §3/§4；`dsh-r41-p05-pytest-final-02` 621 passed、`dsh-r41-p05-core-all-02` 14 passed、`dsh-r41-p05-tauri-01` 4 passed |

## 2. 根因与修复

### 2.1 控制符 / Unicode / trim 语义

旧 pattern 使用 `\S` 作首/中/尾匹配：`^[^\u0000-\u001f\u007f-\u009f]*\S[^\u0000-\u001f\u007f-\u009f]*$`（query）与 `^\S(?:[^\u0000-\u001f\u007f-\u009f]*\S)?$`（purpose）。在 JS/Python 正则中 `\S` 会匹配 NUL/C0/C1（它们不是空白），且把 U+FEFF 当空白，与 Rust 的 `char::is_control` / `str::trim` 不一致；lone surrogate 也能通过；`maxLength` 只数 code points，无法阻止 43 个 3 字节 CJK（129 UTF-8 bytes）的 purpose。

R4.1 新定义（两 schema 完全相同的 `$defs`）：

- 拒绝集合 `C = [\u0000-\u001f\u007f-\u009f\ud800-\udfff]`（C0/C1 控制符 + 未配对 surrogate）。
- Rust Unicode `White_Space` 显式集合 `WS = [\u0009-\u000d\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]`（与 Rust `str::trim` 对齐；不含 U+FEFF）。
- `EgressQueryText.pattern` = `^(?=[^<C>]*[^<WS>])[^<C>]*$(?!\n)`
- `EgressPurpose.pattern` = `^(?![<WS>])[^<C>](?:[^<C>]*[^<WS><C>])?$(?!\n)`
- 新增注解：`"x-aaos-well-formed-unicode": true`、`"x-aaos-max-utf8-bytes": 4000`（query）/ `128`（purpose）；`description` 写明规则与扩展语义。
- 结尾用 `$(?!\n)` 而不是裸 `$`：实现中发现 Python `re` 的 `$` 会在末尾换行前匹配，曾使 `purpose="why\n"` 在 Python 通过而 JS 拒绝；`$(?!\n)` 让 Python `re` 与 JS `RegExp("u")` 一致（该字符仍因控制符被拒）。

两生成器（`generate_public_research_egress_contract.py` / `generate_public_research_p05_contract.py`）同步：

- `verify_keywords` 允许并校验 `x-aaos-max-utf8-bytes`（正整数）与 `x-aaos-well-formed-unicode`（必须 `true`）；
- RUNTIME 新增 `isWellFormedText()`（显式 surrogate 检查）与 `utf8ByteLength()`；字符串校验在 pattern 后强制执行 `x-aaos-well-formed-unicode` 与 `x-aaos-max-utf8-bytes`；
- 生成物 `public-research-egress.ts` / `public-research-p05.ts` 头部 SHA 更新，`--check` exit 0。

**Python jsonschema 说明**：纯 Draft 2020-12 验证器把 `x-*` 当注解（不强制 128/4000 字节）；两个契约测试文件定义了带 `x-aaos-*` 关键字处理器的 `ExtendedDraft202012Validator`（与生成 DTO 同义），所有正/负/root 例均经它验证；测试还显式断言“纯 Draft 接受 43 CJK purpose、扩展 validator 与 TS DTO 拒绝”，规范写进 schema description 与 HTTP 合同。lone surrogate 由 pattern 直接在 Python 与 Node 同时拒绝（不只依赖扩展）。

### 2.2 Refusal 契约（逐 endpoint 推导）

按 `crates/archeaxis-api/src/runtime/public_research.rs` 的 handler 错误映射与 `crates/archeaxis-domain/src/public_research.rs` 的 `failure(...)` 推导，三个 R3 egress 端点真实返回（handler refusal body）集合：

| 端点 | 码数 | 说明 |
| --- | --- | --- |
| R206 search（admission） | 26 | 含 `public_query_bounds`、`workspace_identity_or_restore_changed`、`workspace_read_unavailable`、身份/收据/写入/读取/registry/store 等码；publication-time egress 失败走 durable failed receipt（HTTP 200），不是 HTTP refusal |
| R275 grant create | 10 | 含 `public_query_bounds`、workspace 两码、`public_egress_grant_body_invalid`、目的/TTL/destination、grant unavailable/write_failed |
| R276 revoke | 5 | `human_authorization_required`、`public_query_egress_unknown`(404)、`public_query_egress_unavailable`(503)、`public_egress_revoke_body_invalid`(422)、`public_egress_revoke_unavailable`(503) |
| **并集** | **34** | 即新 `PublicResearchEgressRefusal.reason_code.enum`（去重后）；是 `P05RefusalReasonCode` 49 码的**严格子集** |

- 旧 19 码保留并新增 15 码：`public_query_bounds`、`workspace_identity_or_restore_changed`、`workspace_read_unavailable`、`public_query_identity_conflict`、`public_query_prior_execution_unknown`、`public_query_receipt_unconfirmed`、`public_query_receipt_invalid`、`public_query_write_unavailable`、`public_query_write_unconfirmed`、`public_query_read_unavailable`、`request_encoding_failed`、`public_query_admission_unavailable`、`public_query_registry_conflict`、`public_query_registry_unknown`、`public_query_result_unknown_retain_request`。
- P05 49 ∩ egress 34 的差集恰为 15 个 read/list/cancel/materialize 专属码：`public_query_request_invalid`、`public_query_not_found`、`public_query_cancel_unavailable`、`public_query_execution_epoch_changed`、`public_query_not_selectable`、`public_channel_not_found`、`public_hit_not_found`、`public_hit_invalid`、`public_raw_source_missing`、`public_raw_source_read_failed`、`public_raw_source_identity_changed`、`public_raw_source_bytes_unavailable`、`public_derived_source_write_failed`、`public_selection_bounds`、`public_selection_write_unavailable`。旧 egress DTO 对这些码 **拒绝**；旧历史四路由必须用 `P05Refusal` / `public-research-p05.schema.json`（七路由权威）。
- `public_query_egress_not_admitted` 仍是 durable failed-receipt reason（HTTP 200），不在任一 refusal enum；`public_research_*` / publication-time 码同理；旧 receipt 的 `reason_code` 仍是自由字符串（未改 `P05ReceiptDto`）。
- 未知 `reason_code` 在两条 refusal 定义与生成 DTO 中均 fail-closed（拒绝），不映射成功、不伪造 reason。
- **实测发现（已在 schema/HTTP 合同/测试中写明）**：`public_query_egress_purpose_invalid` 是 domain `begin()` 的防御性码；真实 HTTP search 在 `Request::validate()` 阶段就把非法/越界/未 trim 的 purpose 映射为 `422 public_query_bounds`（早于 egress admission，也早于 grant 校验）。它保留在 34/49 的完整 handler 集合内（不改 R4 已接受的 49 码契约），但 P05 两段 refusal 描述新增 R4.1 accuracy note 说明真实可达状态是 422。`public_query_bounds` 在 search 与 grant 均可真实返回 422。
- 消费者说明：旧 egress schema/生成 DTO 仅覆盖 grant create / revoke / search 三个 R3 端点的 refusal；七路由（含 read/list/cancel/materialize）用 `P05Refusal`（49）。已把该 delta 告知 `r41-index-dot`（task-24，DOT handoff 已写入 R4.1 语义）。

### 2.3 Tauri preflight 审计

`src-tauri/src/core_bridge.rs` 的 `public_research_purpose` / `public_research_query` 已与 Rust `valid_purpose` / `Request::validate` 同义（`trim` 非空、`len()` 字节、`chars().count()`、`char::is_control`），无需改逻辑。新增模块内单测 `public_research_unicode_and_utf8_bounds_match_core`（仅追加到 `mod public_research_egress_routes`，未触碰 P19/model 命令或既有 3 个桥接测试）：直接单测两个 helper，并用 `route()` 证明 search/grant 对控制符、lone surrogate、长度/字节越界在零 HTTP 前拒绝；合法空格/Unicode/FEFF/NBSP/128B purpose 原样转发；lone surrogate 在 `serde_json::from_str::<Request>` 即失败，合法 surrogate pair 正常解析转发。既有“拒绝时 0 TCP 连接”断言保留且仍通过。

### 2.4 文档 / OpenAPI

- `packages/contracts/v1/openapi-outline.yaml`（仅 public research 三 path）：
  - R275/R206 的 `query`/`purpose` 增加与 schema 逐字相同的 `pattern`、`x-aaos-max-utf8-bytes`、`x-aaos-well-formed-unicode`、字段 description；保留既有 `x-max-utf8-bytes: 4000`；
  - 三个 operation description 增加 R4.1 校验/拒绝语义与“34 码 egress 子集 / 49 码 P05 权威”说明；未改 403 描述里的 9 个 egress 码集合（原测试仍精确成立）；
  - R206 `request_id` 从 `^[A-Za-z0-9_.-]{1,128}$` 对齐为 `^[A-Za-z0-9_-]+$` + `minLength 1` + `maxLength 128`（与 Core `finite_id`/P05/Tauri 一致；无测试依赖旧宽松正则）。
- `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`（仅 public research 段）：
  - R206/R275/R276 行补精确的 query/purpose 规则、422/409/503 真实 reason_code；
  - R3 段改“representative refusals”为完整 grant/revoke/search refusal，并更新 purpose 字节/扩展说明；
  - 新增 **R4.1 control/Unicode/UTF-8 bounds and refusal alignment** 段（全规则、34 vs 49、shadow 说明、消费者范围、证据）；
  - P05 段把“R3 schema/91 tests unchanged”改成 R4.1 共同收紧、生成物同步。
  - §3/§6 计数、model provider 段、公开索引、其他文档未动（该共享文件同时含 r41-model 的 model 段改动，我未触碰那些行）。

## 3. RED（保留证据）

- 脚本：`.project-local/runs/be268a2d33/r41-p05-red/repro-red.mjs`；RED 日志：`.../red.log`；GREEN 日志：`.../green.log`。
- RED（修复前，基于合并前生成 DTO）：`RED_SUMMARY: 38 mismatches of 68 boundary cases (p05 + egress grant create)`。关键读数：
  - `query-middle-NUL want=REJECT p05=ACCEPT egress=ACCEPT input="a\u0000b"`；`query-middle-C0-01`、`query-middle-C1-85` 同；`purpose-leading-NUL` / `purpose-trailing-NUL` 同；`purpose-43cjk=129B` ACCEPT；`query-lone-high-surrogate` / `query-lone-low-surrogate` / `purpose-lone-high-surrogate` / `purpose-lone-low-surrogate` 均 ACCEPT。
  - 说明：该 RED 矩阵中 2 条 mismatch 是测试期望写错、随后修正的（`query-nbsp-leading` 实测 Rust trim 去掉 NBSP 后非空应 ACCEPT；`query-4000-ascii` 超过 1000 code points 应 REJECT）；**真实缺陷为 36 条**（controls/surrogates/purpose 129B）。最终矩阵为 75 条。
- 中间迭代（真实失败记录，未掩盖）：`pytest-01.log` 3 failed / 518 passed（`\S` 仍出现在临时尾部锚点 `(?![\s\S])` 的回归断言 + set/list 比较）；改用 `$(?!\n)` 与集合比较后 `pytest-02.log` 521 passed。相关日志均在 `.project-local/runs/be268a2d33/r41-p05-red/`。
- GREEN：`RED_SUMMARY: 0 mismatches of 75 boundary cases (p05 + egress grant create)`，exit 0。

## 4. GREEN 读数（全部可复跑；原始日志在 `.project-local/runs/be268a2d33/`）

| 检查 | 命令 / run-id | 真实读数 | 状态 |
| --- | --- | --- | --- |
| Node 边界矩阵 | `node .project-local/runs/be268a2d33/r41-p05-red/repro-red.mjs` | **0 mismatches / 75 cases**，exit 0 | PASS（本地脚本） |
| 契约 + route/number/bulk/verification 门禁 | `dev.py --run-id dsh-r41-p05-pytest-final-02 --task task-22 --pytest <7 files>` | **621 passed**，0 failed，0 skipped；23.48s，exit 0 | **LOCAL_PASS / 0**，`source_consistent=true`，patch `f335f0c0487d` |
| 同上第一次（final 前） | `dsh-r41-p05-pytest-final-01` | 621 passed，exit 0 | LOCAL_PASS / 0，consistent=true |
| P05 单独（P05 refusal 描述 caveat 之后） | `python -B -m pytest -q tests/contract/test_public_research_p05_contract.py` | **249 passed**，exit 0（`pytest-p05-final-02.log`） | PASS |
| 真实 Core HTTP（完整目标） | `dev.py --run-id dsh-r41-p05-core-all-02 --task task-22 -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test public_research_egress` | **14 passed; 0 failed; 0 ignored**；finished 0.39s，exit 0 | **LOCAL_PASS / 0**，consistent=true，patch `f335f0c0487d` |
| 真实 Core HTTP（首次完整目标） | `dsh-r41-p05-core-all-01` | 输出 **14 passed**，但 dev.py 判 **INVALIDATED / 3**（运行窗口内其他 agent 改源码，`source_consistent=false`） | 已被 `-02` 取代 |
| 新增 Core 边界单测 alone | `dsh-r41-p05-core-02` | **1 passed; 0 failed; 13 filtered out**，exit 0 | LOCAL_PASS / 0，consistent=true |
| Tauri 桥接 4 单测 | `dev.py --run-id dsh-r41-p05-tauri-01 --task task-22 -- cmd /c .project-local\tmp\run_tauri_egress_r41.cmd` | **4 passed; 0 failed; 0 ignored; 169 filtered out**，finished 0.16s，exit 0 | **LOCAL_PASS / 0**，consistent=true，patch `25c869ce1e42` |
| 生成器 current | `python -B scripts/contracts/generate_public_research_egress_contract.py --check` 与 `...p05_contract.py --check` | 两个 **exit 0** | PASS |
| 门禁子集（措辞改动前） | `pytest` 5 files（public_research_contract / bulk_schema_matrix / route_inventory / verification_map / number_consistency） | **100 passed**，exit 0（`pytest-gates-01.log`） | PASS（其后仅在 bulk description 更新字符串，最终 621 已包含） |
| OpenAPI ↔ schema 一致性 | Python 校验 three paths 的 query/purpose pattern & x-aaos 与 schema 相等 | 相等 | PASS |

- 测试数量：`test_public_research_egress_contract.py` **272** 例（原 91；+21 refusal 码、+158 边界正/负例、+2 新测试）；`test_public_research_p05_contract.py` **249** 例（原 98；+150 边界例、+1 元数据测试、原正例数不变）；两文件合计 **521**；加其他 5 个门禁文件共 **621**。
- 原始日志/回执：`.project-local/runs/be268a2d33/<run-id>/logs/execution.log`、`.../artifacts/execution.json`；我另存的明文日志：`.project-local/runs/be268a2d33/r41-p05-red/{red.log,green.log,cargo-all-02.log,tauri-02.log,pytest-final-02.log}`。
- 注：`dsh-r41-p05-pre-01`（改测试前的 dev.py 运行）为 INVALIDATED / 3，唯一失败是旧的 19 码 refusal 断言（预期会被新契约更新）；`dsh-r41-p05-tauri-01` 之外的早期 Tauri 直接调用（无 dev.py、无 `ARCHEAXIS_MSVC_VCVARS`）因 `cl.exe not found` 失败，属环境调用错误，已用 dev.py 正确复跑为 4 passed。

## 5. 真实 Core HTTP 边界行为（`control_unicode_and_utf8_boundaries_are_refused_before_any_worker`，`--nocapture` 实录）

- **search/grant 拒绝**：query 中 NUL/C0/C1（首/中/尾）与 purpose 中控制符（首/中/尾）：
  - grant：query → `422 {"reason_code":"public_query_bounds","knowledge_admission":"not_executed"}`；purpose → `422 public_egress_purpose_invalid`；
  - search：query 与 purpose 控制符均 → `422 public_query_bounds`（`Request::validate` 先于 egress admission；即使 grant id 未知也不返回 403、不建 run、不启 worker）。
- **长度/字节边界**：query `"a"×1001` / `"a"×4000`（>1000 cp）/ `"检"×1001` / `"😀"×1000+"a"`（4001B）→ 422；`"a"×1000`、`"😀"×1000`（4000B）、`"😀"×999` → 201/接受；purpose `"p"×128`、`"检"×42+"ab"`（128B）→ 201；`"p"×129`、`"检"×43`（129B，43 cp < 128）→ 422 `public_egress_purpose_invalid`；搜索侧对应 422 `public_query_bounds`。
- **合法空白/Unicode**：`"  spaced repetition  "` 通过 grant → 真实 search → 200 complete，receipt 原样保留首尾空格，worker 收到同一 query 并成功；内 U+00A0 purpose (`"why\u00a0now"`) 通过 grant+search → 200；U+FEFF 开头/结尾/仅 FEFF 的 purpose 与 query 按 Rust trim 规则接受；`"   "`、纯 U+00A0/U+2003/U+3000 拒绝；`" why"`/`"why "`/`"why\u00a0"` 等 purpose 拒绝。
- **lone surrogate（raw JSON）真实状态**（不伪造 envelope）：
  - search 的 query/purpose lone high/low/reversed surrogate：**HTTP 400**，plain `Failed to parse the request body as JSON: ... lone leading surrogate in hex escape ...`（`unexpected end of hex escape` 对应 high surrogate 后非 `\u` 低代理）；无 `knowledge_admission`、无 `public_query_egress_*`；无 run/worker。
  - grant 的 query/purpose lone surrogate：**HTTP 422**，handler 按既有映射返回 `{"reason_code":"public_egress_grant_body_invalid","knowledge_admission":"not_executed"}`（这是真实 extractor→handler 包装，不是伪造 envelope；该码在 34 码 enum 内）；无 grant 持久化、无 run/worker。
  - 合法 surrogate pair `\ud83d\ude00`（😀）作为 query：search 正常解析并到达 egress admission，对未知 grant 返回 `403 public_query_egress_unknown`（正常 envelope，无 run/worker）。
- **零 worker/零网络**：拒绝矩阵全部断言 `public.calls` 不存在、`public_research_runs` 0 行；Tauri 既有“拒绝时 0 TCP 连接”断言保留通过。

## 6. 消费者 / 兼容边界

- **七路由（search/read/list/cancel/materialize/grant/revoke）**：使用 `P05Refusal` + `P05RefusalReasonCode`（49 码，`public-research-p05.schema.json` / `assertPublicResearchP05Dto`）；这是权威。
- **R3 egress DTO 的 grant create / revoke / search 消费者**：`PublicResearchEgressRefusal` 现为 34 码完整并集（`assertPublicResearchEgressDto`）；不再缺 workspace/bounds 等真实码；read/list/cancel/materialize 的拒绝码不在其中，必须改用 P05。
- **旧 history / 失败读回**：`P05ReceiptDto.reason_code` 仍是自由字符串；`public_query_egress_not_admitted`、`public_research_*`、publication-time 码继续可作为 durable receipt reason 读取（capture fixture 16 个真实响应全通过；`legacy_read`/`legacy_list`/`legacy_materialize`/`legacy_replay` 保留）。
- **未知 reason**：两套 DTO 都拒绝（fail-closed）；不把未知映射成功或不伪造 reason。
- DOT 交接（task-24）已同步：`docs/current/AAOS-DSH-R41-P05-P19-HANDOFF.md` 已写 R4.1 34/49 语义；本任务未改该文档。

## 7. 写入文件（本任务；均未 commit）

1. `packages/contracts/v1/public-research-egress.schema.json`（+约 27/-8 行；共享 defs / pattern / x-aaos / 34 码 enum / 描述）
2. `packages/contracts/v1/public-research-p05.schema.json`（+约 29/-10 行；嵌入共享 defs、P05 描述、R4.1 accuracy note）
3. `packages/contracts/generated/public-research-egress.ts`（生成物，SHA 头更新）
4. `packages/contracts/generated/public-research-p05.ts`（生成物）
5. `scripts/contracts/generate_public_research_egress_contract.py`（扩展关键字支持 + RUNTIME）
6. `scripts/contracts/generate_public_research_p05_contract.py`（同上）
7. `tests/contract/test_public_research_egress_contract.py`（边界/拒绝/yaml/Node 文件映射；91→272 例）
8. `tests/contract/test_public_research_p05_contract.py`（边界/元数据/34-49 对齐；98→249 例）
9. `tests/contract/test_bulk_schema_matrix.py`（仅两条 schema 覆盖描述同步）
10. `crates/archeaxis-api/tests/public_research_egress.rs`（仅追加 +340 行：`raw_call`、`spaced_query_script`、新 `#[tokio::test]`；未改既有 13 个测试）
11. `src-tauri/src/core_bridge.rs`（仅追加一个 P05 preflight 单测 ~150 行；未改 preflight 逻辑、P19/model 命令、既有桥接测试）
12. `packages/contracts/v1/openapi-outline.yaml`（仅 public research 三 path）
13. `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`（仅 public research 段；该文件另有 r41-model 的 model 段改动，不属于我）
14. `workspace/intake/20261225-dsh-backend/R41-P05-CONTRACT.md`（本报告）

`crates/archeaxis-domain/src/public_research.rs` 未改；`tests/contract/fixtures/public_research_p05_core_capture.json` 未改（既有 16 个真实捕获在新 schema/DTO 下全部通过）。

当前文件 SHA-256 短值：egress schema `259f5e9366406f86…`、p05 schema `a510187b3152b467…`；生成器 `--check` 与 DTO 头部绑定一致。

## 8. 未验 / 限制

- **未执行**：真实 Tauri 窗口/宿主、真实公网研究网络、真实模型调用；Core HTTP 用 in-process `Router` + owned synthetic worker（真实 Axum/serde/handler/domain/SQLite 路径，非真实外网）；Tauri 用真实 bridge `route/execute` 单测 + 合成 loopback capture（非 Tauri 窗口）。
- **未跑**：仓库全量 pytest / 全量 workspace cargo（只跑本切片相关目标与 7 个契约/门禁文件）；其他 R4.1 agent 正在修改的 model/P19/provenance 测试不在本报告范围。
- **时间窗口**：`dsh-r41-p05-core-all-01` 因并发改动 INVALIDATED（输出 14 passed）；`-02` 为最终 LOCAL_PASS。`dsh-r41-p05-pytest-final-02` / `-core-all-02` 的 patch `f335f0c0487d` 是最终绑定；若其后其他 agent 继续改文件，lead 最终验收需按常规重跑。
- **已知契约说明**：`public_query_egress_purpose_invalid` 在 49/34 enum 中保留为 domain 防御码，真实 HTTP search 的非法 purpose 是 `422 public_query_bounds`；已在 P05 schema 描述、egress schema 描述、HTTP 合同与真实 Core 测试中明示。
- **未做**：commit / push / stash / reset；没有改动路由计数 190、能力计数、授权模型、UI。

## 9. 回滚

- 对 13 个 tracked 文件运行 `git checkout -- <paths>` 可整体回退；如需保留测试只回滚生成源，则还原两个 schema + 两个生成器后重跑两生成器（不要手改生成物）；Rust/Tauri 改动均为末尾追加 hunk，可单独撤销。
- 本报告为新增 untracked 文件；`.project-local/runs/be268a2d33/r41-p05-red/` 与 `.project-local/runs/be268a2d33/dsh-r41-p05-*` 为 ignored 证据目录。

## 10. 复跑入口（相对仓库根）

```powershell
$env:ARCHEAXIS_PYTHON = 'D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe'
node .project-local/runs/be268a2d33/r41-p05-red/repro-red.mjs   # 期望 exit 0, 0 mismatches / 75
& $env:ARCHEAXIS_PYTHON -B scripts/contracts/generate_public_research_egress_contract.py --check
& $env:ARCHEAXIS_PYTHON -B scripts/contracts/generate_public_research_p05_contract.py --check
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id <new> --task task-22 --pytest tests/contract/test_public_research_egress_contract.py tests/contract/test_public_research_p05_contract.py tests/contract/test_public_research_contract.py tests/contract/test_bulk_schema_matrix.py tests/maintenance/test_contract_route_inventory.py tests/maintenance/test_contract_verification_map.py tests/maintenance/test_contract_number_consistency.py
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id <new> --task task-22 -- cmd /c scripts\ci\cargo_test.bat test --release --offline --locked -p archeaxis-api --test public_research_egress
& $env:ARCHEAXIS_PYTHON -B scripts/runtime/dev.py --run-id <new> --task task-22 -- cmd /c .project-local\tmp\run_tauri_egress_r41.cmd
```
