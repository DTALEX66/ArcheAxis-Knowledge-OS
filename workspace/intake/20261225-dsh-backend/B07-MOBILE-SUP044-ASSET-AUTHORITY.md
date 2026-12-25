# B07 · 手机 SUP-044 共享资产权威与启动校验修复（2026-12-25）

> **第二轮更新（task-11，2026-12-25）：** DOT 未提交手机协议补丁已 review 并入（`mobile/exchange.js`、`check-protocol.mjs`、`check-lifecycle.mjs`），`check-lifecycle` 15/15、`check-protocol` 真实 Core+Chromium 通过；新增 `mobile/build-assets-manifest.mjs` 与 `MANIFEST_VISUAL_RETIRED` 退役原字节拒绝，`check-authority` 现 25 用例（仍 `PENDING_DOT_MUSE`）；6 个真实手机视觉仍未交付，整页/单文件仍被阻断；真机 handoff 见 `B07-DEVICE-ACCEPTANCE-HANDOFF.md`。详见 [B07-TASK11-PROTOCOL-ASSETS.md](B07-TASK11-PROTOCOL-ASSETS.md)。下文为第一轮记录，保留原样。

**结论：Provider 合同、权威/哈希校验与 fail-closed 启动已实现并通过；6 个手机视觉槽位待 DOT/MUSE，当前 `server.mjs` / `--portable` 退出 1（`MOBILE_VISUALS_PENDING`）。`check.mjs` / `check-portable.mjs` 被该阻断挡下，未假绿。** 未改 `frontend/src`、手机布局或旧 r6 原件；未提交/推送/重置；未调用真实模型或写真实库。

## 1. 改动文件

| 文件 | 变更 |
| --- | --- |
| `mobile/authority.mjs`（新） | Provider 侧合同校验器：pin 现行 SUP-044（`schema`/`decision`/`supersession`/`version`/`entry`）+ 活动执行路由 + UI 合同；校 source index SHA、批准底图 PNG 字节/SHA/尺寸、共享横标字节/SHA；校清单 `authority` pin、`brand` 与全部视觉相对路径/字节数/SHA-256/WebP；生成 15 条允许路由；缺失视觉抛 `MOBILE_VISUALS_PENDING` |
| `mobile/server.mjs`（改） | 删除 SUP-042/r6 归档与哈希硬编码；改用 `authority.mjs`。保留 127.0.0.1、Host 白名单、GET-only、CSP 等原头、`--portable`、SW 版本构建摘要。默认设计根改为本 `mobile/` 所属检出，`AAOS_DESIGN_ROOT` 可覆盖 |
| `mobile/assets.manifest.json`（新） | `schema=aaos.mobile-assets/v1`；`authority` pin；`brand` 指向共享 `AAOS-2.svg`（18,083 字节 / `07d3a4e5…df057fcb`）；`visuals: []`（待 DOT/MUSE 填 6 槽） |
| `docs/current/AAOS-MOBILE-ASSET-CONTRACT.md`（新） | Provider 合同：校验字段/失败码、所有权边界、固定 URL 槽位映射、DOT/MUSE 交接字段与步骤、服务安全属性、当前状态与未验项 |
| `mobile/check-authority.mjs`（新） | 可执行验证：当前 SUP-044 接受、当前清单 pending fail-closed、完整夹具服务/CSP/Host/404/portable 冒烟、缺资产、坏 SHA/字节数/格式、未知槽位、旧 r6/未知/路由漂移权威、旧 r6/tide 路径、`..` 穿越、缺清单等 20 个用例 |
| `mobile/README.md`（改） | 顶部新增“现行状态（SUP-044）”；旧 r6 证据标注为历史；命令改 SUP-044 并加 `check-authority`；注明整页/单文件当前被阻断 |
| `mobile/DOT-20261225-SUP044.md`（新） | DOT/MUSE 简明接续：交什么、字段/映射、期望读数、边界与未验项 |
| `mobile/DOT-20261221.md`（改） | 顶部加历史提示，指出 r6 条款已被 SUP-044 替代并指向新合同/交接 |
| `mobile/package.json`（改） | 增 `check-authority` 脚本；`check` 先跑 `check-authority` |

未改：`mobile/app.js`、`app.css`、`index.html`、`sw.js`、`portable.mjs`、`check.mjs`、`check-portable.mjs`、`check-protocol.mjs`、`check-desk.mjs`、`check-lifecycle.mjs`、`DOT.md`、`frontend/src/**`、Rust/测试/真实库/其他队友文件。

## 2. 真实命令与读数（2026-12-25，本机）

证据目录 `.project-local/runs/b07-mobile-sup044-20261225/`（本机忽略，不随 Git）：

| 命令 | 退出码 | 结果 / 日志 |
| --- | --- | --- |
| `node mobile/check-authority.mjs --fixtures …/fixtures --out …/check-authority-result.json` | 0 | 20/20 PASS；`state=PENDING_DOT_MUSE`；`missing_visuals=[sea,night,arch,wave,leaf,city]`；`check-authority.log` / `check-authority-result.json` |
| `node mobile/check-authority.mjs`（默认临时夹具，自动清理） | 0 | 同上；`check-authority-default-cleanup.log`；无残留 `mobile-authority-*` 目录 |
| `node mobile/server.mjs`（真实仓库） | 1 | `MOBILE ASSETS UNVERIFIED [MOBILE_VISUALS_PENDING] 6/6 … sea, night, arch, wave, leaf, city`；不监听；`server-pending.log`（修前旧权威红为 B00 `b00-mobile-server-pre-fix.log`） |
| `node mobile/server.mjs --portable` | 1 | 同上；不生成单文件；`server-pending-portable.log` |
| `node mobile/check.mjs` | 1 | 在 `await import('./server.mjs')` 被 `MOBILE_VISUALS_PENDING` 阻断（未进入浏览器步骤）；`check-full-blocked.log` |
| `node mobile/check-portable.mjs` | 1 | `execFileSync('node',['mobile/server.mjs','--portable'])` 被阻断（未生成单文件/未开浏览器）；`check-portable-blocked.log` |
| `node mobile/check-lifecycle.mjs` | 0 | 6/6 pass；`check-lifecycle.log` |
| `node --test mobile/check-lifecycle.mjs` | 0 | 6/6 pass；`check-lifecycle-node-test.log` |
| `node mobile/check-desk.mjs` | 0 | PASS，真实隔离 Core 菜单；`check-desk.log` |
| `node mobile/check-protocol.mjs` | 0 | PASS，真实 Core + Chromium IndexedDB 协议（含 66 条同文字幕第 65 条、撤销、低配额）；`check-protocol.log`；证据 `.project-local/mobile-protocol-N19EtW/` |
| `python -B -I -S -X utf8 scripts/maintenance/verify_ui_authority.py` | 0 | `reference_integrity=PASS`、`formal_source_routing=PASS`、`runtime_or_visual_acceptance=NOT_ASSERTED`；`verify-ui-authority.log` |
| `git diff --check -- mobile docs/current/AAOS-MOBILE-ASSET-CONTRACT.md` | 0 | 无空白错误 |
| `scripts/ci/cargo_test.bat build --offline --locked -p archeaxis-api --example mobile`（经 `CARGO_TARGET_DIR=.project-local/build/cargo-mobile-b07`） | 0 | 37.09s；`cargo-build.log` |

完整退出码表：`exits.txt`。

### 运行环境与依赖（均为本机忽略物，不改仓库清单）

- Node `v24.21.0`、rustc/cargo `1.97.1`、Chrome 已装、PyMuPDF 2.3。
- `mobile/node_modules` 以 Windows junction 复用 `.project-local/amv/mobile/node_modules`（`playwright-core@1.56.1`、`pdfjs-dist@6.4.299`，与 `mobile/package-lock.json` 一致）；`.project-local/py` 以 junction 复用 `.project-local/amv/.project-local/py`。
- Rust 示例按当前源码编译到独立 `CARGO_TARGET_DIR=.project-local/build/cargo-mobile-b07`（避免与并行队友的 default target 争用）；运行 `check-desk`/`check-protocol` 时设置该环境变量，使 `check-env.mjs` 找到 `debug/examples/mobile.exe` 且编译期 `CARGO_MANIFEST_DIR` 指向本检出。
- 未运行 `npm ci` / 安装外部依赖 / 联网取件；未用 `dev.py`（并行公共文件变更会使 run 失效；本任务直接运行 node 并落日志）。
- `check-authority.mjs` 自身不需要 npm 依赖：完整夹具内的 PDF.js/LICENSE 为隔离占位（非产品资源），只验证合同/路由/单文件内联逻辑。

## 3. 当前阻断（DOT/MUSE）与交接

`mobile/assets.manifest.json` 的 `visuals=[]`，6 个固定 URL 槽位缺失：`sea / sea.webp`（浅色 hero）、`night / night.webp`（深色 hero）、`arch / arch.webp`（PDF 插图）、`wave / wave.webp`（字幕插图）、`leaf / leaf.webp`（说明插图）、`city / city.webp`（链接插图）。字段、示例与步骤见合同与 `mobile/DOT-20261225-SUP044.md`。DOT/MUSE 需把 6 张 WebP 放 `mobile/assets/` 并填 `key/url/path/bytes/sha256/media_type`；`authority`、`brand` 由 DSH pin，不随视觉改变。哈希/路径只证清单与字节一致；画面是否贴合 SUP-044 与视觉验收仍归 DOT/MUSE/浏览器验收。

## 4. 未验项

- 手机视觉画面本身与 SUP-044 一致性（当前无成品，未看/未验）。
- 浏览器整页 `check.mjs`（16 截图等）与真实离线单文件 `check-portable.mjs`：被 `MOBILE_VISUALS_PENDING` 阻断；夹具仅证明合同/路由/内联逻辑，不是整页或真实单文件验收。
- 真机、原生系统分享、同网配对/撤销、正式宿主接线、Owner 视觉签收：未做/未验（B07 P1/P2 范围，本次未实现新功能）。
- 未调用真实模型、未写真实库、未上传/提交/推送。
