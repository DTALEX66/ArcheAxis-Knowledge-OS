# B10 · R2 供应链台账/crosswalk/manifest 漂移修复与文档门禁（2026-12-25）

任务：`task-10` / teammate `governance-trace`。分支 `work/aaos-dsh-backend-20261225`，已合并 SUP-045 集成基线 `6f32dc8b`，本任务基线 HEAD `398a1eebf5f35746f8278dde959e25b583f0221b`（tree `4f9e3c7073c0d95c14fc2bc5d44d7c0995b01b24`，从 git 现读）。

> 工作期间其它 teammate 同时在改 `crates/`、`mobile/`、`scripts/`、`workspace/intake/`。本任务**只写**下面 §1 的 4 个受跟踪文件 + `workspace/intake/20261225-dsh-backend/` 新证据/报告；未 commit/push/stash/reset，未动 DOT 工作树，未改任何测试断言。

## 0. 结论

- **供应链台账已落盘**：`C058` 更新（Radix Select 2.3.8 + Floating UI 传递），追加 `C059` react-colorful 5.8.0 vendored、`C060` LiquiKit GlassControls（commit `78ade0b9…` 本地适配）、`C061` Floating UI、`C062` Motion 14.6.0；`component_count 79→83`、`CURRENT 23→27`。`A054` lucide-react 保持不动；`CAPABILITY_ABSORPTION_REGISTRY.yaml` **未改**（仍 23 条），535/26/23 能力计数不增。
- **既有 3 failed 的 OSS reuse manifest 测试已真绿**：用 tracked `scripts/audit/build_oss_reuse_inventory.py` 从当前 tracked 输入重生成 745 记录 JSON/CSV，再把 manifest 的 inputs/outputs/记录数/portable 摘要/bytes 等按实读更新；`tests/workflow/test_oss_reuse_artifact_manifest.py` **16 passed**（`dsh-r2-b10-manifest` 与最终重跑 `dsh-r2-b10-manifest-final` 均 16 passed）。
- **生成件一致性**：仅运行 `scripts/contracts/generate_resource_catalog.py` 再生 `frontend/src/api/generated/resource-catalog.ts`；实际 diff 只有内嵌 `SUPPLY_CHAIN_LEDGER.json` 的 sha256 一行（68 条资源投影无一条引用 C058–C062）。`--check` 子进程 exit 0；`tests/contract/test_resource_catalog_projection.py` 16 passed。
- **文档门禁 3 条 drift 已修且不削弱检查**：三条 `LIVE_NAVIGATION` 的机器 JSON 索引/清单被正确改登记为专用非导航角色（原因见 §2.4：其中 `AAOS-CAPABILITY-INTERFACE-PLACEMENT.json` 被 SUP-044 强制与归档成员逐字节一致，不能加字段）。`check_document_authority.py` exit 0（`LOCAL_PASS`），authority 相关单测 **80 passed**；`verify_ui_authority.py` 输出仍 PASS、未改任何 UI 固定字节/hash 链。
- **要求的 7 个 pytest 文件一次运行 133 passed、0 failed / 0 skipped**（`dsh-r2-b10-gates-required`，dev exit 0 / LOCAL_PASS）。**最终重跑**（`dsh-r2-b10-gates-required-final`）时并发 teammate 新增了 6 条未登记 HTTP 路由，`test_contract_route_inventory.py` 2 failed、其余 131 passed；非本任务文件。B10 核心 3 文件最终重跑 `dsh-r2-b10-core-final` **38 passed**；`check_document_authority.py` 最终重跑仍 PASS（见 §3）。
- 唯一未绿脚本：`scripts/maintenance/check_authority_sha_consistency.py` 输出 FAIL，但失败是**分支级既有条件**（要求 HEAD == origin/main 且 authority overlay 在 HEAD 提交；未合并功能分支 + 未提交工作必然不满足），与本任务的 4 个文件无关；其单元测试 5 passed。未为变绿而 commit/push 或改它的断言。

## 1. 实际改动

### 1.1 受跟踪文件（4 个）

| 文件 | 前 sha256 / bytes | 后 sha256 / bytes | 改了什么 |
| --- | --- | --- | --- |
| `docs/truth/SUPPLY_CHAIN_LEDGER.json` | `16520288…c4c097c` / 117,042 | `80be81bd9f3d7e99b4eda5a70df3b57bf0dff1fa3e46efd086c06a00d20d0541` / 141,926 | C058 替换；追加 C059–C062；`updated 2026-12-25`、`component_count 83`、`CURRENT 27` |
| `config/provenance/oss-reuse-crosswalk.json` | `d8ef6d87…f14b97186` / 9,409 | `3881fd1dee6c1281d5546f833bbc84dc89d72b400ad17f0fd240d888ca7d5d11` / 10,757 | inputs（registry 23、ledger 83 + 新 sha）、outputs（745 记录 + 新摘要/bytes/lines）、`artifact_root`、`recorded_at 2026-12-25`、`refresh_reason`、新增 `refresh_20261225`；旧 `audit_20261112` 保留为历史 |
| `docs/current/AAOS-AUTHORITY-ROUTES.json` | `bbbc1179…7afc8fc0` / 27,370 | `d7a1ce5d73344278b02076485cdcdab949e5ea8e532df8eda339cb1e12a23265` / 27,538 | 3 条 JSON 条目角色从 `LIVE_NAVIGATION` 改为专用角色（§2.4）；其余条目/规则未动 |
| `frontend/src/api/generated/resource-catalog.ts` | `30ce7348…1b6618d` / 732,346 | `c2dbcd22cc5b72a34ab7bf9f7e711e2d524c4b18c4d16675ec0243708dd2115d` / 732,346 | **只由生成器写出**；diff 仅 `sources` 中 ledger sha 一行 `16520288…` → `80be81bd…` |

### 1.2 新增证据/报告（未跟踪，位于 `workspace/intake/20261225-dsh-backend/`）

- `B10-R2-SUPPLY-CHAIN-REPAIR.md`（本文件）。
- `evidence-r2/b10-r2-run-receipts.json`：14 个 run 的 status、dev/child exit、source_consistent、前后 patch sha、完整 command、receipt/log 路径与 sha256。
- `evidence-r2/b10-r2-governance-evidence.json`：逐文件前后 sha、ledger/crosswalk/manifest/route 的结构化证据、原因与边界。
- `evidence-r2/b10-r2-deliverable-sha256.txt`：本任务交付文件 sha256。
- 原始命令日志全部在 `.project-local/runs/be268a2d33/<run-id>/logs/execution.log`（未复制进 Git）。

### 1.3 未由本任务修改（并发 teammate 的改动不在本文范围）

`docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml`、`AAOS-VISUAL-SOURCE-INDEX.json`、`AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json`、`AAOS-CAPABILITY-INTERFACE-PLACEMENT.json`、`AAOS-UI-AUTHORITY.json`、`frontend/package.json`、`frontend/package-lock.json`、`scripts/audit/build_oss_reuse_inventory.py`、`scripts/contracts/generate_resource_catalog.py`、`scripts/ci/check_document_authority.py`、`scripts/maintenance/authority_routes.py`、`mobile/*`、`tests/*` 均**未被本任务修改**。工作树里 `mobile/authority.mjs`、`crates/*`、`scripts/ci/core_release_lifecycle_probe.py`、`scripts/maintenance/seal_dsh_handoff.py`、`workspace/intake/20261225-dsh-backend/MERGE-PACKAGING.md` 等是其它 teammate 的并发工作（`changed_files_sha256` 中 `mobile/authority.mjs` 因此标 changed；不是本任务改动）。

## 2. 修复内容

### 2.1 供应链台账（`docs/truth/SUPPLY_CHAIN_LEDGER.json`）

依据上一轮 `B10-SUPPLY-CHAIN-SUPPLEMENT.json` 提案；落盘前逐项复核了其中所有文件 hash 与 bytes（0 mismatch；HEAD `398a1eeb` 下 `frontend/package.json`/`package-lock.json`/vendor/notice 均未变）。

- **C058 Radix Primitives（替换）**：version `dialog 1.2.0 / tabs 1.1.22 / select 2.3.8 (frontend/package-lock.json)`；`product_path` 补 `AaosSelect.tsx`、`radix-select.css`、`RadixSelect-LICENSE/NOTICE`；evidence 收录 11 个 Radix 包 + select 传递包的 lock version/license/resolved/integrity 与 license/notice hash；`audit_20261112` 原块保留；新增 `history` 保存 2026-11-12 旧记录。
- **C059 react-colorful（追加）**：`5.8.0 (vendored source; upstream commit d914e7647c40a8bbdb286985176e769d76061732)`；`frontend/src/vendor/react-colorful` 16 files / 27,346 B，vendor tree digest `fbdf56a33f0205b220fb4988650aa0b60c3824a60fbc282b2ae0c79b4ae9559a`；LICENSE `c779efe5…`、NOTICE `6097e98d…`；非 npm 包，无 SRI，以 commit + 逐文件 hash 为身份；`qualification:["source"]`。
- **C060 LiquiKit GlassControls（追加）**：本地选择性 MIT 适配 commit `78ade0b99c46001f568cd1e4870c07d7d43bdafc`；`GlassControls.tsx` sha `78190411…`、`glass-controls.css` sha `951ae2a0…`、`LiquiKit-controls-NOTICE.txt` sha `473241a2…`；接口 `GlassSegmentedControl`/`GlassRangeControl`。
- **C061 Floating UI（追加）**：`@floating-ui/react-dom 2.1.9 / dom 1.8.0 / core 1.8.0 / utils 0.2.12`，经 `@radix-ui/react-select 2.3.8 → @radix-ui/react-popper 1.3.8` 传递；逐包 lock integrity；`FloatingUIReactDOM-LICENSE.txt` sha `0e4c9a9b…` 与 dom/core/utils LICENSE 同字节。
- **C062 Motion（追加）**：`motion 14.6.0 / framer-motion 14.6.0`（`package.json` 直接依赖 motion 14.6.0；lock integrity；node_modules 已装）；用于 `GlassControls.tsx`、`StitchWorkspaceChrome.tsx`、`app/App.tsx`；同时如实记录“无受跟踪 MIT 通知”的缺口（node_modules 内 LICENSE.md sha `1bf0dc3f…`/`5ff46083…`，未跟踪）。
- **A054 lucide-react 不改**：既有版本 1.61.0 / lock SRI / 许可 hash `b495047b…` 均匹配实际；仅备注实际 22 个 import 文件。
- 结果：`component_count 79→83`，`disposition_summary.CURRENT 23→27`（其余不变：ADOPT 12、EVALUATE 12、SIDECAR 5、REFERENCE 14、DEFER 3、REVIEW-BLOCK 9、REJECT-CORE 1、ADOPT_PRODUCT_BASE 0）。`CAPABILITY_ABSORPTION_REGISTRY.yaml` 未动，仍 23 条（1 integrated/4 adapter/8 candidate/10 reference），没有新增 CAP/能力 ID。

### 2.2 crosswalk / manifest 漂移（真实根因与再生）

基线红（`dsh-r2-b10-baseline-manifest`，child exit 1）：recorded registry sha `4fc30ad2…`（11 条）vs 当前 `a133b785…`（23 条，`b619341f` 2026-12-18 扩容引入）；manifest 记 729 记录，而当前输入（加 ledger 83 条后）生成 745 记录。**先证明是 input drift、不是断言过时**：同一 tracked 生成器在当前输入下产出 745 records、pool 369 不变；manifest 原 729 与 `audit_20261112` 历史一致。

用 tracked 生成器再生（run `dsh-r2-b10-crosswalk`，dev exit 0 / LOCAL_PASS，artifact 留在 `.project-local/runs/be268a2d33/dsh-r2-b10-crosswalk/artifacts/`）：

```
<ci-python> -B scripts/audit/build_oss_reuse_inventory.py \
  --root "D:/All projects/ArcheAxis-Knowledge-OS" \
  --decisions docs/history/repository-consolidation-20261019/current/OSS-REUSE-DECISIONS-20261008.json \
  --verification docs/history/repository-consolidation-20261019/current/OSS-REUSE-VERIFICATION-20261008.json \
  --output .project-local/runs/be268a2d33/dsh-r2-b10-crosswalk/artifacts/OSS-REUSE-CROSSWALK-20261008.json
```

| 项 | 旧 manifest | 本次实读再生 |
| --- | --- | --- |
| registry 输入 | sha `4fc30ad2…`，rows 11 | sha `a133b785baaf36428fee05ab0a83642d55897b5321db2cf609bea0455ea456dc`，rows 23 |
| ledger 输入 | sha `16520288…`，rows 79 | sha `80be81bd…`，rows 83 |
| 其余 4 输入 | — | 未变（pool 369 / registry json 106 / absorption json 106 / disposition 58） |
| record_count | 729 | **745**（= 369+106+106+83+23+58；lossless & pool 369） |
| identity_groups / multi_source_groups | 457 / 148 | **470 / 151** |
| JSON bytes / raw sha / portable sha | 1,116,182 / `a8c05ed2…` / `0cc9bb4e…` | **1,177,079** / `cae03d7af39f4d4d49434fc1fcc64d61062ab9983797d5d31b2cc6d10cd22886` / `e030a537298c0ecfe4ed53d9cc0ac230bd8e22367bf45c59e12739c7d22e90e1`（portable bytes 1,153,189；CRLF；23,890 行） |
| CSV bytes / raw sha / portable sha | 319,390 / `e2f137f9…` / `1b392f07…` | **325,986** / `1711098663b5536670d4cf0f38e673732e02c6cf46136cae3951f74a41fd1d90` / `199b7b8b506475c04250c545d6118207656f008ed96cf1426d2c463f95acc4ee`（portable bytes 325,240；CRLF；746 行 = 表头+745） |

`config/provenance/oss-reuse-crosswalk.json` 更新：`recorded_at=2026-12-25`；`artifact_root.run_id=dsh-r2-b10-crosswalk`、`relative_path_at_recording=.project-local/runs/be268a2d33/dsh-r2-b10-crosswalk/artifacts`、`recording_scope`；inputs 的 registry/ledger sha+rows；outputs 的 JSON/CSV 摘要、bytes、portable bytes、line_count、record_count/data_rows；`refresh_reason`；新增 `refresh_20261225`（prior/current、identity_groups 470、multi_source_groups 151、source_commit `398a1eeb` + source_state 注明未提交）。`audit_20261112`（729/457/148）**保留为历史**未改；`previous_manifest` 指向的 `docs/history/repository-consolidation-20261019/current/OSS-REUSE-CROSSWALK-20261008.manifest.json` 未动。

验证：`tests/workflow/test_oss_reuse_artifact_manifest.py` 在 `dsh-r2-b10-manifest`（LOCAL_PASS）与 `dsh-r2-b10-manifest-final` 均 **16 passed**（最终重跑因并发 teammate 改动被 dev 标 INVALIDATED，child exit 0）。`checks` 里“artifact root payload 存在”也成立（见上）。未手改任何生成数字；payload 由 generator 输出。

### 2.3 生成件一致性（只运行生成器）

- 执行 `<ci-python> -B scripts/runtime/dev.py --run-id dsh-r2-b10-resource-catalog-gen --task ... -- <ci-python> -B scripts/contracts/generate_resource_catalog.py`，child exit 0。
  - dev exit 3 / `INVALIDATED` 是**预期**：生成器改写了受跟踪的 `frontend/src/api/generated/resource-catalog.ts`，dev.py 因此判定运行期间源码变化。不是生成失败；实际 diff 只有 1 行（sources 中 ledger sha）。
- `generate_resource_catalog.py --check`：child exit 0（dev 因并发 teammate 改动标 INVALIDATED）。
- `tests/contract/test_resource_catalog_projection.py`：16 passed（见 §3）；`tests/maintenance/test_active_output_boundaries.py`：1 passed（child 0）。
- 68 条资源条目没有任何一条引用 C058–C062，所以资源目录条目未变，只有输入 ledger 的 sha 更新。

### 2.4 文档门禁 3 条 drift（不削弱检查）

基线（`dsh-r2-b10-baseline-doc-auth`，child exit 1）：
```
live entry lacks document identity route: docs/current/AAOS-VISUAL-SOURCE-INDEX.json
live entry lacks document identity route: docs/current/AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json
live entry lacks document identity route: docs/current/AAOS-CAPABILITY-INTERFACE-PLACEMENT.json
```
规则（`scripts/maintenance/authority_routes.py:450-459`）：`role=LIVE_NAVIGATION` 且文件存在时，正文必须出现 `AAOS-AUTHORITY-ROUTES.json`。这 3 个是 2026-12-25 Sideglass 提交 `84de48e1` 新增的**机器 JSON 索引/清单**，被误登记为 `LIVE_NAVIGATION`（其它 JSON 文档在注册表里都是专用角色：`ACTIVE_ROUTER` / `SCOPED_ACCEPTANCE_...` / `NORMATIVE_UI_CONTRACT_...` 等）。

**为什么改角色而不是往 JSON 里加字段**：
- `AAOS-CAPABILITY-INTERFACE-PLACEMENT.json` 被 `AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json` 的 `byte_identical_current_inputs` 要求与归档成员 `13 静态复排材料/work/map.json` 逐字节一致（`verify_ui_authority.py:135-144` 校验当前文件 sha 必须等于归档 counterpart）；改它就会伪造/破坏 SUP-044 的字节不可变证据。
- `AAOS-VISUAL-SOURCE-INDEX.json` 被 `AAOS-UI-AUTHORITY.json.source_index_sha256`、`mobile/authority.mjs`、`docs/current/AAOS-MOBILE-ASSET-CONTRACT.md` 三处哈希钉住；`AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json` 又被视觉索引钉住。改这三个文件会级联改动 UI 权威与移动端契约，且违背“保留原视觉源固定字节”。
- 它们不承载 Markdown 导航/读者链接，只是被注册表路由的机器数据。把角色改准确既保持 `LIVE_NAVIGATION` 检查对所有真实活导航文档仍然生效（31 条仍受检），又不碰任何固定字节/hash 链。

改动（仅 `docs/current/AAOS-AUTHORITY-ROUTES.json` 3 行 role 值）：
- `AAOS-VISUAL-SOURCE-INDEX.json` → `VISUAL_SOURCE_INDEX_REQUIRES_UI_AUTHORITY_NOT_PRODUCT_ACCEPTANCE`
- `AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json` → `VISUAL_REFERENCE_MANIFEST_REQUIRES_UI_AUTHORITY_NOT_PRODUCT_ACCEPTANCE`
- `AAOS-CAPABILITY-INTERFACE-PLACEMENT.json` → `CAPABILITY_PLACEMENT_PROJECTION_REQUIRES_UI_AUTHORITY_NOT_PRODUCT_QUALIFICATION`

结果（`dsh-r2-b10-doc-authority`，dev/child exit 0，LOCAL_PASS）：
```
compatibility inventory: 35 inherited platforms retained; 37 selected source identities mapped; local authored receipts verified 0, unavailable/UNVERIFIED 166; no external parity inferred
input hashes: verified 7, outside/private UNVERIFIED 4
document authority: single current record, root references resolve, in-repository hashes checked (external sources remain UNVERIFIED), coverage complete
```
- 未改 `scripts/ci/check_document_authority.py`、`scripts/maintenance/authority_routes.py`、任何测试；未加白名单/跳过。
- `verify_ui_authority.py`（`dsh-r2-b10-verify-ui-authority`，child exit 0）输出 `reference_integrity: PASS`、`pages: 22`、`unique_discovery_entries: 535`、`formal_source_routing: PASS`、`final_visual_reference.reference_manifest_integrity: PASS`；`AAOS-VISUAL-SOURCE-INDEX.json` / `AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json` / `AAOS-CAPABILITY-INTERFACE-PLACEMENT.json` / `AAOS-UI-AUTHORITY.json` 的字节 sha 与 HEAD 完全不变。该 run 因并发 teammate 改动被 dev 标 INVALIDATED（child 0）。
- authority 相关单测（`dsh-r2-b10-gates-authority`，LOCAL_PASS）：`test_authority_routes.py` 15 + `test_document_authority_gate.py` 60（25+35）+ `test_authority_sha_consistency.py` 5 = **80 passed**。

### 2.5 `check_authority_sha_consistency.py`（未绿，非本任务引入）

`dsh-r2-b10-sha-consistency` 输出：
```
FAIL
- authority overlay has no valid current main claim; historical subject SHA entries are not accepted as a replacement
- git HEAD differs from origin/main (398a1eebf5f35746f8278dde959e25b583f0221b != e094837ab0932e307e08843b32dc5446abbe0a7c)
- authority record commit does not match git HEAD (1df9588a1d497d4e3a16009c68614083a93c5651 != 398a1eebf5f35746f8278dde959e25b583f0221b)
```
脚本语义（`scripts/maintenance/check_authority_sha_consistency.py`）要求 `HEAD == origin/main` 且 authority overlay 的最后提交就是 HEAD——功能分支未合并 + 有未提交工作不可能满足，与本任务 4 个文件无关；`tests/test_authority_sha_consistency.py` 5 passed。未为它 commit/push。其 child exit 1；dev exit 3（运行中并发改动 INVALIDATED）。

## 3. 测试/命令真实读数

统一环境：`ARCHEAXIS_PYTHON=D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`（Python 3.12.13 / pytest 9.1.1）。pytest 经 `dev.py --pytest -- <targets>`；脚本经 `dev.py ... -- <ci-python> -B <script>`。日志在 `.project-local/runs/be268a2d33/<run-id>/logs/execution.log`，完整 command/receipt 见 `evidence-r2/b10-r2-run-receipts.json`。

| run-id | 目标/命令 | pytest/脚本读数 | child exit | dev exit / status |
| --- | --- | --- | ---: | --- |
| `dsh-r2-b10-baseline-doc-auth` | `check_document_authority.py`（修复前） | 3 条 live entry drift | 1 | 1 / FAIL |
| `dsh-r2-b10-baseline-manifest` | `test_oss_reuse_artifact_manifest.py`（修复前） | 3 failed, 13 passed | 1 | 1 / FAIL |
| `dsh-r2-b10-ledger-schema` | `test_mfx001_supply_chain_ledger.py` | 6 passed（+1 newspaper/nltk warning） | 0 | 0 / LOCAL_PASS |
| `dsh-r2-b10-crosswalk` | 生成器 `build_oss_reuse_inventory.py` | pool_counts 一致；supply-chain 83、capability-registry 23 | 0 | 0 / LOCAL_PASS |
| `dsh-r2-b10-manifest` | `test_oss_reuse_artifact_manifest.py` | 16 passed | 0 | 0 / LOCAL_PASS |
| `dsh-r2-b10-resource-catalog-gen` | `generate_resource_catalog.py` | 生成 732,346 B；仅 ledger sha 行变化 | 0 | 3 / INVALIDATED（生成器改受跟踪输出，预期） |
| `dsh-r2-b10-resource-catalog-check` | `generate_resource_catalog.py --check` | 无输出 = 一致 | 0 | 3 / INVALIDATED（并发 teammate 改动） |
| `dsh-r2-b10-gates-required` | **7 个指定文件**（见下） | **133 passed**（1 warning） | 0 | 0 / LOCAL_PASS |
| `dsh-r2-b10-gates-authority` | `test_authority_routes.py` + `test_document_authority_gate.py` + `test_authority_sha_consistency.py` | **80 passed**（15+60+5） | 0 | 0 / LOCAL_PASS |
| `dsh-r2-b10-doc-authority` | `check_document_authority.py`（修复后） | 文档门禁 PASS | 0 | 0 / LOCAL_PASS |
| `dsh-r2-b10-verify-ui-authority` | `verify_ui_authority.py` | reference_integrity/formal_source_routing PASS | 0 | 3 / INVALIDATED（并发 teammate 改动） |
| `dsh-r2-b10-active-output-boundaries` | `test_active_output_boundaries.py` | 1 passed | 0 | 3 / INVALIDATED（并发 teammate 改动） |
| `dsh-r2-b10-manifest-final` | `test_oss_reuse_artifact_manifest.py`（manifest 补充 source_state 后重跑） | 16 passed | 0 | 3 / INVALIDATED（并发 teammate 改动） |
| `dsh-r2-b10-gates-required-final` | 7 个指定文件最终重跑（完整工作树） | **2 failed, 131 passed**：仅 `test_contract_route_inventory` 的 `test_every_served_route_is_documented`/`test_the_inventory_is_the_size_the_contract_claims`，因并发 teammate 新增 6 条路由未写入 HTTP contract（见下） | 1 | 3 / INVALIDATED（并发 teammate 改动） |
| `dsh-r2-b10-core-final` | 核心 3 文件最终重跑：manifest + mfx001 + resource_catalog_projection | **38 passed**（16+6+16，1 warning） | 0 | 3 / INVALIDATED（并发 teammate 改动） |
| `dsh-r2-b10-doc-authority-final` | `check_document_authority.py` 最终重跑 | 文档门禁 PASS 输出 | 0 | 3 / INVALIDATED（并发 teammate 改动） |
| `dsh-r2-b10-sha-consistency` | `check_authority_sha_consistency.py` | FAIL（3 条分支级原因，§2.5） | 1 | 3 / INVALIDATED |

要求的 7 个 pytest 文件（`dsh-r2-b10-gates-required`，LOCAL_PASS，29.47s）逐项：
- `tests/workflow/test_oss_reuse_artifact_manifest.py` — 16 passed
- `tests/test_mfx001_supply_chain_ledger.py` — 6 passed
- `tests/contract/test_resource_catalog_projection.py` — 16 passed
- `tests/maintenance/test_contract_route_inventory.py` — 7 passed
- `tests/maintenance/test_contract_verification_map.py` — 71 passed
- `tests/test_documentation_authority_index.py` — 16 passed
- `tests/test_truth_authority_supersession.py` — 1 passed
（合计 133 passed；唯一 warning 为 mfx001 依赖 newspaper 的 nltk 未安装提示。）

**最终重跑的真实变化（并发 teammate，不是本任务回归）**：`dsh-r2-b10-gates-required-final` 在 22:53 左右重跑时 `test_contract_route_inventory.py` 报 2 failed，原因是工作树里并发新增的 `crates/archeaxis-api/src/extensions.rs` 与 `research_experiment.rs` 向 router 加入了 6 条路由而 `docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` 尚未登记：`GET /api/v1/extensions`、`GET /api/v1/extensions/:p`、`POST /api/v1/research/experiments`、`.../list`、`.../read`、`.../run`（served 186 vs documented 180）。这些文件不在 task-10 的 4 个改动内；本任务未改 contract/测试来“压绿”。首次 `dsh-r2-b10-gates-required`（当时这些路由尚未出现/接入）为 LOCAL_PASS 133 passed；B10 核心 3 文件最终重跑 38 passed。lead 合并并发改动时需让对应 owner 补齐 contract 路由表（或由你统一处理），之后 7 文件应回到全绿。

说明：`INVALIDATED` 是 `dev.py` 对“运行前后受跟踪/未跟踪公开文件指纹变化”的标记（并发 teammate 在改 `crates/`、`mobile/`、`scripts/` 等）；上表 child exit 与 pytest 读数是实际命令输出。`LOCAL_PASS` 行运行时 source 一致。最终提交/合并后 lead 可重跑上述命令得到一致状态收据。**未降低任何断言、跳过项或 mock**。

## 4. 剩余限制/未验

- 未 commit/push；因此 `check_authority_sha_consistency.py` 的分支级条件未满足（不能靠改代码假绿）；其单测已绿。
- `INVALIDATED` 的运行未获得一致源码收据（resource-catalog-gen 因生成器改输出属预期；其余因并发 teammate 改动）；lead 最终提交后重跑即可。并发 teammate 的 6 条新路由在最终重跑使 `test_contract_route_inventory.py` 变红（§3 末），需对应 owner 补 `AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md` 路由表；本任务未越权改别人文件。
- 未重新运行前端 Vitest/Vite build、视觉/原生/发布验收；`resource-catalog.ts` 由生成器更新且类型/投影测试通过，但非 UI 运行验收。
- 供应链台账沿上一轮 `qualification:["source"]`，未声明 Radix Select / Floating UI React DOM 安装或运行资格（主检出 node_modules 仍缺 select 传递包，属安装授权/DOT 范围；本轮未安装依赖）。
- 上一轮记录的许可/通知缺口仍未改：Motion 无受跟踪 MIT 通知、`THIRD_PARTY_NOTICES.md` 未列 Radix Select/Floating UI/Motion。本轮只落盘台账并提供证据，不改 root notice；发版前仍需补齐。
- `AAOS-CAPABILITY-INTERFACE-PLACEMENT.json`/视觉源索引保持原字节（未加 `authority_routes` 字段）；改的是注册表角色。若未来要让它们重新成为 `LIVE_NAVIGATION`，必须先在保持归档字节一致的前提下设计文档身份方案，不能伪造 hash。
- `audit_20261112` 历史块保持旧数 729/457/148；当前值见 `refresh_20261225`。

## 5. 证据索引

- 运行收据：`workspace/intake/20261225-dsh-backend/evidence-r2/b10-r2-run-receipts.json`
- 结构化前后证据：`workspace/intake/20261225-dsh-backend/evidence-r2/b10-r2-governance-evidence.json`
- 交付文件 sha256：`workspace/intake/20261225-dsh-backend/evidence-r2/b10-r2-deliverable-sha256.txt`
- 生成 artifact：`.project-local/runs/be268a2d33/dsh-r2-b10-crosswalk/artifacts/OSS-REUSE-CROSSWALK-20261008.{json,csv}`
- 原始日志：`.project-local/runs/be268a2d33/<run-id>/logs/execution.log` 与 `artifacts/execution.json`
- 历史 manifest：`docs/history/repository-consolidation-20261019/current/OSS-REUSE-CROSSWALK-20261008.manifest.json`（未动）
- 回滚：`git checkout -- docs/truth/SUPPLY_CHAIN_LEDGER.json config/provenance/oss-reuse-crosswalk.json docs/current/AAOS-AUTHORITY-ROUTES.json frontend/src/api/generated/resource-catalog.ts`（仅回滚需重新再生；不要只回滚 ledger 而保留 manifest/catalog）。本任务未执行该回滚。
