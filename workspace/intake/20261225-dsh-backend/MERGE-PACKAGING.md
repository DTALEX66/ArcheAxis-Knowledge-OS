# DSH 可合流交付与公开/脱敏封存（2026-12-25 第二轮）

本页说明**什么可以合流、什么只作本地证据封存**；不改变代码/测试回执，也不授予 push、合并或发布许可。

## 1. 两个本地分支

| 分支 | 作用 | 关键提交 | 说明 |
| --- | --- | --- | --- |
| `work/aaos-dsh-backend-20261225` | 开发/证据聚合线 | `31f0480b`（第一轮代码）、`f066be4d`（第一轮证据）、`398a1eeb`（合并 `6f32dc8b`/SUP-045）、`34bbe6e6`（第二轮代码/文档） | 保留全部本地证据与历史；**含 132+ 个 `workspace/intake/20261225-dsh-backend/**` 证据/日志文件**，不能原样作为公开/合并包推送 |
| `work/aaos-dsh-backend-20261225-merge` | **可合流、非证据提交线** | `b06b49a4`（基于 `6f32dc8b`，25 个非证据路径）→ `2842f53f`（第二轮：与开发线 `f0ace3ec` 的非 workspace 文件逐文件一致；`f0ace3ec` 只比代码提交 `34bbe6e6` 多最终文档/封存脚本修正；相对 `6f32dc8b` 共 112 个非证据路径） | 不含任何 `workspace/intake` 证据、不含原始运行日志与机器路径；0 个 `workspace/intake` 文件；可合流后由 Owner/集成方按门禁合流 |

`b06b49a4` 恰好 25 个路径（相对 `6f32dc8b`）；`2842f53f` 在其上追加第二轮 101 个非证据路径（相对 `6f32dc8b` 共 112 个，同样排除全部 `workspace/intake`）：

- 10 个 `crates/` 路径：`capabilities.rs`、`benchmark_api.rs`、`runtime/mod.rs`、4 个新/改测试、`benchmark.rs`、domain `lib.rs`、`blind_benchmark.rs`
- 5 个 `docs/` 路径：`architecture/CURRENT_ARCHITECTURE.md`、`current/AAOS-INTEGRATION-CANDIDATE-20261221.md`、`AAOS-MOBILE-ASSET-CONTRACT.md`、`AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md`、`AAOS-UI-FIRST-EXECUTION-20261009.md`
- 9 个 `mobile/` 路径：`server.mjs`、`authority.mjs`、`check-authority.mjs`、`assets.manifest.json`、`package.json`、`README.md`、`DOT-20261221.md`、`DOT-20261225-SUP044.md`、`mobile/` 既有 app 视觉代码未动（`app.js`/`app.css`/`index.html`/`sw.js`/`portable.mjs`）
- 1 个 `tests/maintenance/test_contract_verification_map.py`

精确清单与逐文件 SHA 见封存包中的 `PUBLIC-CODE-DOC-MANIFEST.json`；`b06b49a4` 与 `6f32dc8b` 的 diff 只含第一轮 25 个路径；`2842f53f` 相对 `6f32dc8b` 只含 112 个非证据路径。**第二轮非 workspace 文件与开发线 `f0ace3ec` 的 diff 为空**（`git diff f0ace3ec -- . ':(exclude)workspace'` 为空）。

## 2. 公开资料与脱敏证据独立封存（本地，Git 忽略）

工具：`scripts/maintenance/seal_dsh_handoff.py`（可复算；只写 `.project-local/sealed/`，不提交/推送/改原件）。
输出目录：`.project-local/sealed/20261225-dsh-backend/`（第一轮）与 `.project-local/sealed/20261225-dsh-backend-final/`（第二轮最终；含更新后的公开副本与全部脱敏证据；**均不进入 Git**）。两包的旧哈希以各目录 `SEAL-MANIFEST.json`/`SHA256SUMS` 为准；第二轮封存读取 clean merge 提交 `2842f53f` 与当前全部 `workspace/intake/20261225-dsh-backend` 文件。

| 封存件 | 内容 | 字节 | SHA-256 |
| --- | --- | ---: | --- |
| `dsh-20261225-public-materials.zip` | 从 `b06b49a4` 取出的 **25 个非证据路径**；本地绝对路径示例在公开副本中脱敏为占位符；含 `PUBLIC-CODE-DOC-MANIFEST.json`（原提交/原 hash + 脱敏后 hash/字节 + 替换计数） | 1,278,702 | `95a5ac7026318daadd7448ba5b7ade13088136a212b12239639321fb51ff6159` |
| `dsh-20261225-sanitized-evidence.zip` | 132 个本地证据文件的脱敏副本；原文件不动；逐文件原/脱敏 SHA、替换计数；含 `SANITIZED-EVIDENCE-MANIFEST.json` | 283,852 | `45549b20c628b7f3e15ff5f8d415233ccc0f12fdb261afa724c5011f705cfd64` |
| `SEAL-MANIFEST.json` | 两包身份、计数、替换统计、独立回读结果（`status=PASS`） | 1,513 | 见 `SHA256SUMS` |
| `SHA256SUMS` | 三件上列对象的 SHA-256 | — | — |

**封存校验结果（实际运行，exit 0）**：`status=PASS`；`public files=25`、`evidence files=132`；132 个原证据逐文件重算 SHA 与封存前一致（`originals_untouched=true`）；两个 ZIP 逐成员重算 SHA 与输入一致且 CRC 无坏项；脱敏后的公开/证据内容中已知本机路径残留 **0**、疑似凭据命中 **0**；`raw_evidence_not_in_public_archive=true`。

替换统计：证据共替换 `<repo>` 420、`<external-root>` 32、`<abs-path>` 1、`<projects-root>` 1；公开副本替换 `<projects-root>` 9、`<abs-path>` 38、`<user-home>` 2（这些来自既有公开文档里的历史命令示例；本轮新增内容未加入原始本机路径/日志）。公开副本是脱敏派生件，**不是**合并分支的逐字等同物；精确源码以 `b06b49a4` 及后续非证据提交为准。

### 第二轮最终封存（仍为本地 Git 忽略）

在第二轮结束时以 clean merge 提交 `2842f53f` 与当前 `workspace/intake/20261225-dsh-backend` 全部 146 个本地文件重跑同一脚本，输出到 `.project-local/sealed/20261225-dsh-backend-final/`：

| 封存件 | 内容 | 字节 | SHA-256 |
| --- | --- | ---: | --- |
| `dsh-20261225-public-materials.zip` | clean merge `2842f53f` 的 **112 个非证据路径**（相对 `6f32dc8b`）；本地路径/历史示例已脱敏；含 `PUBLIC-CODE-DOC-MANIFEST.json` | 1,819,979 | `dd06a825c10e9f390c229ee3c5b39eac20d4a3569523ed5565c055c14d3a8cef` |
| `dsh-20261225-sanitized-evidence.zip` | **146 个**本地文档/证据的脱敏副本（含第二轮报告与 `evidence-r2`；原文件不动）；含 `SANITIZED-EVIDENCE-MANIFEST.json` | 399,353 | `592330d4ffe26b822c94b5673aa52a0481b949873ab2e878f802bbb9e13beecb` |

第二轮封存结果 `status=PASS`：`public files=112`、`evidence files=146`；146 个原文件重算 SHA 未变；两 ZIP 成员 SHA/CRC 回读一致；脱敏后已知本机路径残留 0、疑似凭据命中 0；`raw_evidence_not_in_public_archive=true`。替换统计（证据）：`<repo>` 475、`<external-root>` 52、`<abs-path>` 1、`<projects-root>` 1。第一轮 `.../20261225-dsh-backend/` 封存与旧哈希保留原样。

### 第三轮（R3）重放与 clean 候选（2026-12-26）

- 云端最新 `origin/integration/aaos-current` = **`9b8fef0b`**；已合并进 dev 与 clean。合并后、R3 前 clean `0ecadc66` vs `9b8fef0b` 恰为 **112 个非证据路径**（R2 安全差异重放，路径集与 R2 一致）；R3 代码提交 dev **`a831d861`**（tree `2fd66c25`）；R3 clean 代码提交 **`b1db29fb`**（tree `7b059b17`）vs `9b8fef0b` = **137 个非证据路径**（112 重放 + R3 25 个新路径；0 个 `workspace/intake`）；其后回执文档同步提交 **`df6754f2`**（tree `8a8707a5`，clean 最终 HEAD；仍只含 137 个非证据路径；非 workspace 与 dev `ae937eb2` 一致）。
- 保留：`31f0480b`/`f066be4d`/`2842f53f` 未改；`2842f53f` 仍是 clean 祖先；R2 clean `2842f53f` 成果保留。远端 `6f32dc8b..9b8fef0b` 的 26 个文件（DOT 最新前端、SUP-045 权威文档等）在 clean 与 `9b8fef0b` 逐文件相同。
- 本地证据现 150 个文件（含 R3 报告）；R3 公开/脱敏封存输出 `.project-local/sealed/20261225-dsh-backend-r3/`：public `2,054,219` B / SHA `763be5984474fb485f54fb83d006c1511643ae472e5bac1d74b00d2148255ba5`（相对 `9b8fef0b` 的 137 个非证据路径，脱敏副本）；sanitized evidence `437,374` B / SHA `324c154a1eb49ef58a95d62f99cc58ecc6e5ba2cc72873ec29e3e4c2c541dad9`（150 个本地文件脱敏副本，原文件 SHA 不变）；`status=PASS`，public/evidence 本机路径与凭据残留 0。以该目录 `SEAL-MANIFEST.json`/`SHA256SUMS` 为准。

## 3. 使用边界

- 可合流对象是 `work/aaos-dsh-backend-20261225-merge` 上的非证据提交（`b06b49a4` 起）；不得把 `work/aaos-dsh-backend-20261225` 中含 132 个本地证据/日志文件的提交原样推到公开仓库。
- 原始证据保存在 `.project-local/runs/...` 与 `workspace/intake/20261225-dsh-backend/`（仅本地/私有用途）；对外只使用 `sanitized-evidence` 封存包或经审查的脱敏摘要。
- 脱敏不能把真实证据变得“更强”：`sanitized-evidence` 只证明原有测试读数的脱敏副本，原回执仍在 `.project-local/runs`；不含真实库、凭据、用户资料、模型/设备输出。
- 未 push、未合并、未发布；合并/主线晋升仍需 Owner 明确授权与完整同候选验收。
