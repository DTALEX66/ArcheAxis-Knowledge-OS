# B07 · task-11 手机协议修复、SUP-044 资产交接工具与真机待验清单（2026-12-25 第二轮）

**结论：DOT 工作树未提交手机协议补丁已逐项 review 后并入（`exchange.js`/`check-protocol.mjs`/`check-lifecycle.mjs` 与 DOT working tree 字节一致），红→绿；真实 Core+Chromium 协议通过，生命周期 15/15。新增 `mobile/build-assets-manifest.mjs`（DOT/MUSE 一步清单工具）与退役 r6 原字节拒绝（`MANIFEST_VISUAL_RETIRED`）；`check-authority` 25 用例 PASS，当前仍 `PENDING_DOT_MUSE`。6 个真实手机视觉仍未交付，整页/单文件被 fail-closed 阻断（未假绿）；真机未执行，已出可执行 handoff。**

## 1. 来源核对：取 DOT 最新 working tree，不取旧 FF 副本

只读核对（未写 DOT/FF 工作树）：

| 文件 | 我们合并前 | DOT working tree（采用） | FF 工作树（较早，未采用） |
| --- | --- | --- | --- |
| `mobile/exchange.js` | `1b37c698…`（15375 B） | `337768b4…`（17297 B） | `4f454ced…`（16139 B） |
| `mobile/check-protocol.mjs` | `aca6f9f7…`（11794 B） | `a5153dd6…`（16713 B） | `5f06d33f…`（13800 B） |
| `mobile/check-lifecycle.mjs` | `77400ab8…`（7881 B） | `53fa0b7b…`（16355 B） | `27560c9b…`（14790 B） |

- DOT 工作树路径：`.project-local/worktrees/dot-aaos-recovery-1223/mobile/`（`git -C … status --short -- mobile` 只读显示三文件 `MM`，即 staged+unstaged 未提交；以 working tree 最新内容为准）。FF 工作树：`.project-local/worktrees/aaos-frontend-first-20261222/mobile/` 仅 staged 的较早迭代（缺 `subtitleTimeline` 空字幕保序号、正文一致性、总数核对、5001 窗口等后续修正）。
- 合并后三文件与 DOT working tree **逐文件 SHA-256 相同**（见 `.project-local/runs/b07-task11-mobile-protocol-20261225/provenance-after.txt`）。DOT 工作树未被修改（只读 diff/copy）；未 commit/push/stash/reset。
- 原始完整 diff 留证：`dot-mobile-uncommitted.diff`、`ff-mobile-uncommitted.diff`、`our-to-dot-*.diff`。

## 2. 并入内容与 review 结论

`mobile/exchange.js`（其余为新增测试，原题/原断言 6 个生命周期用例与既有协议事件保持不变，未放宽）：

- `commit(next)`：事务 `oncomplete` 后才把新 `seq` 回写 `next` 并写入 `{...next,seq}`；abort/配额失败不再提前推进内存 `seq`（修复失败后状态可恢复性）。
- `subtitleTimeline` 生成器 + `cues()` 预览上限 5000：兼容 BOM、SRT 序号行/时间行头部空白、可选时间行设置（如 `X1:10`）、空字幕、零时长（`end>=start`）、多行与正文首尾空格；保持原 `cue_index`（含空字幕）；`cues()` 仍最多 5000 条；校验 `Number.isSafeInteger` 与 `match[3]` 不含 `-->`。
- `receive` SRT 副本：按原件完整时间线计数（不把 5000 条预览限制套到 Core 窗口，内存仅保留窗口位置）；窗口 `cue_index` 必须严格递增且与已存前段衔接（拒绝乱序/重复/换锚重排）；`total<=原件cue数`（拒绝多报位置总数）；每 pin 的 `quote` 必须与原件该位置正文完全一致（旧实现只校 checksum 与时间）。
- `receive` PDF：`path` 必须恰为 2 个字符串（拒绝多余元素/对象）、`char_start`/`char_end` 为安全整数且长度与 quote Unicode 标量一致。
- 通过 DOT 新用例：真实 Core 产出 5001 条 SRT（64/窗，`total=5001`，尾窗 `cue_index=5000`、`next_ordinal=null`、拒绝 `1:5000` 跳段、下一窗幂等）；真实 Core 对 BOM/缩进/空字幕返回 `total=1`、pin `cue_index=1`、`2500–4500`、引文 `'  第二条 🌊  '`；撤销后离线冷启保留固定 V1 点与回执并拒旧包/旧回执。

Review 未发现需修改的协议缺陷；DOT 补丁保持原样并入。另由 DSH 新增（不属于 DOT 补丁）：`MANIFEST_VISUAL_RETIRED` 精确 SHA-256 拒绝 6 张已退役 SUP-042/r6/tide 原字节（避免把旧图复制进 `mobile/assets/` 重算哈希后蒙混）；helper 工具。

## 3. 红 → 绿真实读数

证据目录 `.project-local/runs/b07-task11-mobile-protocol-20261225/`：

| 阶段 | 命令 | 退出码 | 读数 |
| --- | --- | --- | --- |
| 红（只并入 DOT 测试，旧 `exchange.js`） | `node --test mobile/check-lifecycle.mjs` | 1 | 15 tests：**8 pass / 7 fail**；失败为未拒绝正文篡改、空格被 trim、未拒 PDF 额外 path/字符串 char_end、未拒乱序窗口、未拒多报总数、BOM/缩进/空字幕解析失败、5001 条预览限制阻断固定副本。`red-lifecycle.log` |
| 红 | `node mobile/check-protocol.mjs` | 1 | 在 `apply({...copy,total:copy.total+1})` 处 `Missing expected rejection`（期望 `/位置总数超过原件/`）；证据 `.project-local/mobile-protocol-kboChX`。`red-protocol.log` |
| 绿（并入 DOT `exchange.js`） | `node --test mobile/check-lifecycle.mjs` | 0 | **15/15 pass**；`green-lifecycle.log` |
| 绿 | `node mobile/check-lifecycle.mjs`（直接运行） | 0 | 15/15；`green-lifecycle-direct.log` |
| 绿 | `node mobile/check-protocol.mjs` | 0 | 真实 Core+Chromium 全部通过（含新增长 SRT/BOM 字幕/总数拒绝/撤销冷启事件）；证据 `.project-local/mobile-protocol-B3xMsF`；`green-protocol.log` |
| 回归 | `node mobile/check-desk.mjs` | 0 | 真实隔离 Core 菜单 PASS；`.project-local/desk-1798210378610`；`green-desk.log` |
| 权威/helper | `node mobile/check-authority.mjs --fixtures …/fixtures --out …/check-authority-result.json` | 0 | **25/25 PASS**；`state=PENDING_DOT_MUSE`；`visual_browser_or_device_acceptance=NOT_VERIFIED`；`check-authority.log` / `check-authority-result.json` |
| 权威（默认临时夹具） | `node mobile/check-authority.mjs` | 0 | 25/25 PASS，自动清理；`check-authority-default.log` |
| UI 权威门 | `python -B -I -S -X utf8 scripts/maintenance/verify_ui_authority.py` | 0 | `reference_integrity=PASS`、`formal_source_routing=PASS`、`runtime_or_visual_acceptance=NOT_ASSERTED`；`verify-ui-authority.log` |
| 语法/空白 | `node --check` 7 个 JS、`git diff --check -- mobile …` | 0 | 通过 |

## 4. `mobile/build-assets-manifest.mjs`（DOT/MUSE 一步清单工具）

**用法：** DOT/MUSE 把 6 张真实 WebP 放到固定平铺路径 `mobile/assets/{sea,night,arch,wave,leaf,city}.webp` 后，在仓库根运行：

```powershell
node mobile/build-assets-manifest.mjs            # 只读取上述 6 个文件，计算并写 mobile/assets.manifest.json
node mobile/build-assets-manifest.mjs --check    # 只核不写：6 张就绪且清单逐字段一致才 exit 0；否则 exit 1
node mobile/build-assets-manifest.mjs --help
```

- 行为：先 `verifyAuthority`（现行 SUP-044 权威/底图/共享品牌）；仅读取 `mobile/assets/<slot>.webp`；拒绝缺失、非 WebP（RIFF/WEBP）、`realpath` 越界、旧 r6/tide 原字节；按 `REQUIRED_VISUALS` 固定顺序计算 `key/url/path/bytes/sha256/media_type`；从当前权威派生 `schema/contract/authority/brand`（保留已有 `owner`/`note`）；写入后经 `verifyManifest` 复核。**不生成、不选择、不下载、不复制画面。** 任一项不满足时退出 1 且不改清单（不写半份）。
- 当前真实仓库读数：`--check` exit 1、`PENDING_DOT_MUSE`、缺失 6 文件；写入模式 exit 1、清单 SHA-256 前后不变（`89a5c2cc…`）；`helper-real-check.log` / `helper-real-write.log`。
- 隔离夹具实测（非产品资产；`fixtures-helper/` 为复制夹具后审计）：完整 6 槽 `--check` exit 0；`visuals=[]` 陈旧清单 `--check` exit 1；写入重建与手工清单 `isDeepStrictEqual`、`verifyManifest` 6/6、`buildRoutes` 15 路由、再 `--check` exit 0；缺 `city.webp` → exit 1 `PENDING_DOT_MUSE` 且清单字节不变；旧 r6 `sea.webp` 原字节 → exit 1 `INVALID_ASSETS`（提示 retired SUP-042/r6 sea）；非 WebP → exit 1；均未改清单。`helper-probe-*.log`。
- `check-authority.mjs` 新增 5 个用例覆盖上述（含退役原字节被 `buildRoutes`/server 以 `MANIFEST_VISUAL_RETIRED` 拒绝）。合同与 `mobile/DOT-20261225-SUP044.md` 已给精确命令/期望输出。

## 5. 是否已获 DOT 真实手机资产：**没有**

只读搜索 `.project-local/worktrees/` 与 `.project-local/`（排除我们自己上次/本轮测试夹具）：

- 未发现任何真实 `mobile/assets/` 目录或 6 张手机视觉成品；`aaos-dsh-merge-20261225/mobile/assets.manifest.json` 仍 `visuals=0`；DOT/FF 工作树 `mobile/` 无 `assets/`、无新增 WebP。
- `project-local` 中能搜到的 `sea/night/arch/leaf/city.webp` 均为旧 `frontend/src/assets/tide` 或其归档/旧检出副本（r6 原字节），以及 `wave.webp` 仅存在于旧 r6 归档；按合同/工具均属退役资产，不能当产品手机视觉。`amv`、`dot-ui-0045` 等目录亦为旧前端素材/历史校验副本。
- 因此：`mobile/assets.manifest.json` 保持 `visuals=[]` 原样；`node mobile/check.mjs` 与 `check-portable.mjs` 仍 exit 1（`MOBILE_VISUALS_PENDING`；`check-full-blocked.log` / `check-portable-blocked.log`）；`node mobile/server.mjs` 与 `--portable` 仍 exit 1 且不监听/不生成单文件。**6 槽未提供 → 整页/单文件/真机未验是具体外部依赖（DOT/MUSE），非本轮疏漏，未用旧 r6 或夹具顶替。**

## 6. 真机待验 handoff

已新增：[B07-DEVICE-ACCEPTANCE-HANDOFF.md](B07-DEVICE-ACCEPTANCE-HANDOFF.md)。内容：代码事实/可测路径（Android PWA 经 USB `adb reverse` 保持回环；portable 单文件；iOS PWA 无受支持宿主路径；系统分享目标/P1 未实现）、前置检查与合成资料生成命令、D01–D11 具体操作步骤/通过判据/证据字段、`device-run.json` 模板、放行判据、脱敏与原始日志只进 `.project-local/runs/`。

**本轮未执行真机（`NOT_EXECUTED_THIS_ROUND`）**：未连接/未授权任何 Android/iOS 实机，未传文件/截图。需 Owner 授权设备、USB 调试与合成资料传输；且必须先补齐 DOT 视觉并让桌面 `check.mjs`/`check-portable.mjs` 通过，当前它们被阻断。系统分享→持久 intent、iOS PWA、P1 配对已如实列为未实现缺口，不写空泛“待复验”。

## 7. 本轮改动文件（仅 mobile/合同/交接）

- 并入 DOT 补丁（与 DOT working tree 字节一致）：`mobile/exchange.js`、`mobile/check-protocol.mjs`、`mobile/check-lifecycle.mjs`。
- DSH 新增/修改：`mobile/build-assets-manifest.mjs`（新）、`mobile/authority.mjs`（`RETIRED_R6_SHA256` + `MANIFEST_VISUAL_RETIRED`）、`mobile/check-authority.mjs`（+5 用例，25 总计）、`mobile/package.json`（`assets-manifest` 脚本）、`mobile/README.md`、`mobile/DOT-20261225-SUP044.md`、`docs/current/AAOS-MOBILE-ASSET-CONTRACT.md`。
- 新增 tracked 交接：本文件、`B07-DEVICE-ACCEPTANCE-HANDOFF.md`；更新 `B07-MOBILE-SUP044-ASSET-AUTHORITY.md` 顶部第二轮指针。
- 未改 `frontend/src`、DOT/FF 工作树、Rust/Core、真实库、其他队友文件；`mobile/assets.manifest.json` 仍为 `visuals=[]`；未 commit/push/stash/reset。

## 8. 未验 / 剩余限制

- 6 个真实手机视觉未交付：整页 `check.mjs`、真实离线单文件 `check-portable.mjs`、浏览器视觉、Owner 视觉签收均未验且被阻断。
- 真机全部未执行（见 handoff）；系统分享目标/持久 share intent、iOS PWA 宿主路径、P1 同网配对/撤销、正式宿主未实现或未接。
- 协议测试为 Windows 本机 Node 24.21.0 + Core debug example（`.project-local/build/cargo/debug/examples/mobile.exe`，当前源码既有构建）+ Chromium；不代表远程 CI、真机或安装版。
- 本轮未重新编译 Rust（mobile 示例源码未改；`check-protocol`/`check-desk` 用既有 debug 构建）；未调用真实模型、未写真实库、未上传。
