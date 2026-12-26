# B07 真机验收可执行 handoff（Android / iOS）· 2026-12-25

**状态：本轮未执行（`NOT_EXECUTED_THIS_ROUND`）。** 未连接、未操作任何 Android/iOS 实体设备；没有真机通过结果。执行前需要 Owner 明确授权具体设备、USB 调试、合成资料传输与截图取证。本文件是可执行步骤、前置与通过判据，不是通过声明；不得用桌面 Chrome 模拟或合成夹具代替真机签收。

当前具体阻断（不是空泛的“待复验”）：

1. **DOT/MUSE 的 6 张真实手机视觉未交付**：`mobile/assets.manifest.json` 的 `visuals=[]`，`node mobile/server.mjs` 退出 1（`MOBILE_VISUALS_PENDING`），`node mobile/check.mjs` / `check-portable.mjs` 被阻断。没有完整 6 槽就无法生成真实整页/PWA/portable 产物，不能开始 D01。
2. **没有已授权且在线的实体设备**：本轮未运行 `adb devices` 连接任何设备，未做 USB 调试授权、未传文件、未截图。
3. **系统分享目标 / 持久 share intent / P1 同网直连未实现**（见第 0 节）：即使拿到设备，这些子项也只能如实记 `BLOCKED_GAP`，不能写成通过。

## 0. 当前代码事实与可测路径（先对齐，避免把缺口测成通过）

| 能力/路径 | 代码事实（2026-12-25） | 真机可测性 |
| --- | --- | --- |
| Android PWA（USB `adb reverse`） | `mobile/server.mjs` 只监听桌面 `127.0.0.1:<port>`；`Host` 只允许 `localhost:<port>` / `127.0.0.1:<port>`。`adb reverse tcp:4178 tcp:4178` 把手机 `http://localhost:4178/` 经 USB 转到桌面回环，不开放局域网；`http://localhost` 属于安全上下文，SW/IndexedDB 可用 | **可执行**（需授权设备、DOT 视觉与桌面检查通过） |
| Android / iOS 单文件 `portable` | `node mobile/server.mjs --portable` 生成内联 HTML（brand、6 视觉、app/exchange、PDF.js）；无 SW、无服务器；依赖浏览器对 `file://` 的 IndexedDB/下载支持 | **可尝试**；若系统浏览器禁止 file 根 IndexedDB 或脚本，如实记 `FAIL`/`BLOCKED_PLATFORM`，不降低判据 |
| iOS PWA / Service Worker | 非越狱 iPhone 无 `adb reverse` 对等桥；server 不开放局域网；无 iOS 原生壳 | **BLOCKED_HOST_PATH**（无受支持宿主路径）；只能先试 portable，或等另立宿主/配对实现 |
| 系统分享目标 / 持久 share intent | 无 Android/iOS 原生应用；`mobile/app.webmanifest` 无 `share_target`；导出靠浏览器下载，搬运靠用户手动系统分享/文件管理 | **BLOCKED_GAP**（未实现）；只验“应用内收集→IndexedDB 持久→用户手动分享文件”，不把系统分享称已接 |
| P1 同网直连 / 配对 / 撤销 / 两台物理设备自动同步 | 未实现；当前只有 `.aaoshandoff` 手动文件交接，无网络协议、无二维码、无账号、无云端 | **BLOCKED_GAP**；不在本轮真机可验范围 |
| 正式 Tauri 宿主/正式库 | 手机示例走隔离 CLI Core（`.project-local/mobile-labs`）；未接正式库 | **BLOCKED_GAP** |

真机测试输入只用合成资料（`mobile/fixture.py` 与下列生成的 SRT），不引入任何真实知识资料、账号或凭据。

## 1. 前置条件（逐项确认后才开始 D01）

### 1.1 桌面侧（全部通过才允许上真机）

```powershell
# 在仓库根目录；使用已授权的 Python（含 PyMuPDF 2.3）与已构建的 mobile Core 示例
$env:PYTHONDONTWRITEBYTECODE = '1'
$run = ".project-local/runs/device-$(Get-Date -Format 'yyyyMMdd-HHmmss')-android"
New-Item -ItemType Directory -Force $run | Out-Null

node mobile/build-assets-manifest.mjs --check     # 必须 exit 0，SUMMARY state=READY
node mobile/check-authority.mjs                   # 必须 exit 0，state=DOT_MUSE_VISUALS_PRESENT，全部用例 PASS
node --test mobile/check-lifecycle.mjs            # 15/15
node mobile/check-desk.mjs                        # 真实隔离 Core 菜单通过
node mobile/check-protocol.mjs                    # 真实 Core+Chromium 通过
node mobile/check.mjs                             # 整页通过（当前被 PENDING_DOT_MUSE 阻断）
node mobile/check-portable.mjs                    # 真实离线单文件通过（当前同上被阻断）
```

记录：`git rev-parse HEAD`、`node --version`、Chrome 版本、`mobile/assets.manifest.json` 的 SHA-256、`mobile/app.js`/`app.css`/`exchange.js` 的 SHA-256 到 `device-run.json`。当前仓库 `check.mjs`/`check-portable.mjs` 必须仍为 1（`PENDING_DOT_MUSE`），**不得**为真机测试伪造资产或跳过它们。

### 1.2 合成资料与证据目录

```powershell
& .project-local/py/Scripts/python.exe mobile/fixture.py "$run/input"   # 潮汐观测手册.pdf + 月球引力与潮汐.srt；若沿用已授权 CI venv 则替换为对应 python
# 5001 条长 SRT（D10）与 BOM/头部缩进/空字幕 SRT（D10）；仅合成文本
$lines = 1..5001 | ForEach-Object { "$_`n00:00:01,000 --> 00:00:02,000`nCue $_`n" }
[IO.File]::WriteAllText("$run/input/long-course.srt", ($lines -join "`n"), (New-Object Text.UTF8Encoding($false)))
$padded = "`u{FEFF} 001 `r`n  00:00:01,000 --> 00:00:01,000  `r`n`r`n 002 `r`n 00:00:02,5 --> 00:00:04.5  X1:10 `r`n  第二条 🌊  `r`n"
[IO.File]::WriteAllText("$run/input/padded.srt", $padded, (New-Object Text.UTF8Encoding($false)))
Get-FileHash "$run/input/*" -Algorithm SHA256 | Format-Table -AutoSize
```

- 所有原始日志、截图、导出的 `.aaoshandoff`、`mobile-protocol-*` 只放 `.project-local/runs/`（忽略目录，不提交）。可提交的 tracked 摘要只用相对路径、ID/哈希，不含绝对路径/设备序列号/账号。
- 手机侧用专用浏览器配置（不登录个人账号、不混入真实资料）；测试结束前不要清站点数据，避免破坏 D05 冷启证据。

### 1.3 设备与桥接（需 Owner 授权）

Android（USB，不开局域网、不联网测试也可）：

```powershell
adb devices -l                          # 必须只出现已授权的一台目标设备，状态 device
adb reverse tcp:4178 tcp:4178           # 仅手机 localhost:4178 → 桌面 127.0.0.1:4178
adb reverse --list
# 手机 Chrome 打开 http://localhost:4178/，确认页面已加载；需另取 portable 路径时见 D05
```

- `adb reverse` 只是测试用 USB 桥，不改变 `server.mjs` 的 127.0.0.1 绑定与 Host 校验，也不把服务暴露到局域网；不要改用 `0.0.0.0` 或端口转发到公网。
- iOS：只允许 portable 单文件路径（AirDrop/文件 App 打开），并记录 Safari 是否支持；iOS PWA/原生分享不在本候选支持范围。若 Owner 另有合规 USB/回环桥方案，按实时授权记录工具与版本，不得开公网/云中继。

## 2. 执行步骤与验收判据

约定：桌面终端 A 运行 `node mobile/server.mjs`（仅回环）；终端 B 运行 `node mobile/desk.mjs manual`（菜单：`1 工作区文件 / 2 接收手机包 / 3 确认入库 / 4 解析或取回副本 / 5 选择续点 / 6 撤销交接 / 7 补发回执 / 8 恢复后查收件 / 0 退出`）。手机页面入口按钮以当前 `app.js` 为准（`收集`、`学习`、`收件队列`、`桌面交接`、`导入交接文件`、`导出交接包`）。每次文件搬运记录文件名、字节数、SHA-256；`adb pull` 拿回下载目录文件，`adb push` 把桌面 `.project-local/handoff-out/` 的文件放到 `/sdcard/Download/` 再在手机文件选择器选择。

### D01 环境、授权与基线（必做前置）

- 步骤：填写设备型号/Android 或 iOS 版本/浏览器版本/屏幕/语言/操作者/授权依据/时间；记录桌面 `HEAD`、manifest 与主要资源 SHA-256；确认 1.1 全绿；确认 `adb reverse --list`；确认手机 Chrome 访问 `http://localhost:4178/` 页面与 SW 就绪（刷新一次或看 `桌面交接` 页“本机已缓存应用”）；`adb exec-out screencap -p > "$run/android-d01-home.png"`。
- 通过：上述全部满足；页面无外部请求（仅 `http://localhost:4178/`）；`navigator.onLine` 与飞行模式状态按用例记录。
- 证据：`device-run.json`、`android-d01-home.png`、`adb devices -l`/`adb reverse --list` 输出、桌面检查日志相对路径。

### D02 收件 → 桌面核准 → V1 固定副本（核心文件交接）

- 步骤：
  1. 手机 `收集`：选 `$run/input/潮汐观测手册.pdf` 与 `月球引力与潮汐.srt` → `保存到手机`；确认收件队列显示“手机已保存 · 待发”，记录两项 `sha256`。
  2. 桌面菜单 `1` 导出工作区文件 → `adb push` 到手机 → 手机 `桌面交接`/`导入交接文件`（或队列页导入）→ 显示“已记住工作区”。
  3. 手机 `收件队列` → `导出交接包` → 浏览器下载 `<operation_id>.aaoshandoff` → `adb pull` 到 `$run/`；核对两项 `sha256` 与原文件一致。
  4. 桌面菜单 `2` 输入该文件路径 → 生成回执文件（`.project-local/handoff-out/receipt-*.aaoshandoff`）→ `adb push` 到手机 → 手机导入 → 状态变“待桌面核对/桌面收件箱已收到”。
  5. 桌面菜单 `3` 选该批 → 输入“入库”确认 → 准入文件推回手机导入 → 显示“正式入库”。
  6. 桌面菜单 `4` → 选批次/条目 → 输入“解析”得 V1 → 推回手机导入两次（第二次数幂等）；再对 SRT 取 V1 副本。
- 通过：Core `list` 恰 1 条活动收件；`receipt_id`/`request_sha256` 与导出文件一致；两项原件 SHA-256 不变；导入回执/副本后手机状态正确且无重复；V1 副本含精确 `place.anchor_id`、`locator`、`quote`；错误路径（重命名同内容、改 operation_id）按现有协议拒绝。
- 证据：导出/回执/准入/副本文件 SHA-256、`operation_id`/`receipt_id`、Core `list`/`receipt` 读数、手机状态截图 `android-d02-*.png`、桌面菜单输出相对路径。

### D03 应用内持久捕获、强退/离线重开与系统分享缺口

- 步骤：
  1. 手机 `收集` 一条合成说明（如“真机持久性测试”）和一份合成 SRT；**不要导出**；记录队列状态与本机 `state.ops` 摘要（op id、item sha256、`digest`/`ack` 均空或 absent）。
  2. `adb shell am force-stop com.android.chrome`（或系统设置强制停止浏览器）；停止桌面 `server.mjs` 并 `adb reverse --remove tcp:4178`；手机开飞行模式；重新打开 Chrome → `http://localhost:4178/`（或从任务切换器重开）。
  3. 期望：页面仍能加载（SW 缓存 `/` 等）；`navigator.onLine === false`；队列中 D03 的捕获仍在，作为“手机已保存 · 待发”，可离线打开原件；无任何外部请求。
  4. **系统分享目标检查**：从手机文件管理器对一份 `.srt`/PDF 点“分享”，观察是否有“星环知识系统/星环”接收目标；`app.webmanifest` 无 `share_target`、无原生 App。预期结果：**无系统分享接收目标（BLOCKED_GAP）**；只记录既有“应用内收集 + 用户手动分享 `.aaoshandoff`”。
  5. 记录 `portable` 单文件在同一步骤的对应观察（D05 详述）：打开本地 HTML → 收集 → 强退 → 重开文件；若 file 根 IndexedDB 不可用，记 `FAIL(file_origin_storage)`，不写通过。
- 通过：应用内捕获在强退+离线重开后完整存在（字节/哈希不变、队列状态为待发）；**系统分享 intent 项明确记 `BLOCKED_GAP`**，不得因应用内捕获通过而宣称系统分享已接。
- 证据：前后 `ops` 摘要、`navigator.onLine`、请求记录（应仅本地或空）、强制停止/移除 reverse 的命令输出、截图、分享面板截图（若可截）。

### D04 导出与手动跨设备分享（字节一致性）

- 步骤：手机对 D02 的同一 `.aaoshandoff` 再导出一次；确认两次导出字节完全相同；通过用户选定的**本地**通道（USB `adb pull/push`、Android 近场分享、iOS AirDrop、文件 App 等，禁用云盘/上传）复制到第二台设备或桌面；两端计算 SHA-256；桌面菜单 `2` 接收该文件并生成回执带回手机。
- 通过：发送/接收两端文件字节数相同、SHA-256 相同；接收端得到同一 `operation_id`/`receipt_id`，不产生第二份业务收件；记录分享通道、是否离线/是否涉及网络、是否用户手动触发。
- 证据：两端文件哈希、传输通道、桌面 `receive` 输出、手机导入回执后的状态截图。明确写“手动分享，不是已注册系统分享目标”。

### D05 离线冷启（PWA + portable）

- PWA（Android，`adb reverse` 路径）：SW 已缓存且已读回固定 V1（D02）；停止桌面 `server.mjs`、`adb reverse --remove tcp:4178`、开飞行模式；`adb shell am force-stop com.android.chrome`；重新打开 `http://localhost:4178/` → 进入学习/继续读 V1，核对 PDF 第 2 页行段或 SRT 第 2 条、批注文本、固定版本 V1 与 `anchor_id`；确认无外部请求。恢复：重新启动 server、`adb reverse tcp:4178 tcp:4178`、关飞行模式。
- portable（Android/iOS 单文件）：先在桌面 `node mobile/server.mjs --portable` 生成文件（记录其路径、字节数、SHA-256），`adb push`/AirDrop 到手机并用浏览器打开；完成一次捕获+固定 V1 阅读+批注；强退浏览器、开飞行模式、重开同一文件；核对同样字段。记录 `file://` 下 IndexedDB 是否可用；不可用则如实记平台缺口。
- 通过：冷启后 D05 的固定 V1/批注逐字段一致（`mark.sha256`、`anchor`、`locator`、`note`）；页面/PDF/字幕真实渲染；无公网/外部请求；`navigator.onLine === false`。iOS PWA 无路径 → 记 `BLOCKED_HOST_PATH`。
- 证据：冷启前后状态快照、页面截图、`navigator.onLine`、SW cache 列表、portable 文件 SHA-256、PDF 页码/SRT 字幕文本。

### D06 断网恢复 / 不虚假同步 / 丢回执补发

- 步骤：
  1. 飞行模式/停服状态下手机再收集一条说明与一份 SRT；确认不出现“已发送/已确认/已同步”；只是一直“手机已保存 · 待发”。
  2. 恢复网络与 `adb reverse`（桌面服务仍可停/开切换）；观察状态不自动变成“桌面已收到”；导出前仍为待发。
  3. 手动导出 `.aaoshandoff` 并模拟回执丢失：桌面菜单 `2` 接收后不把回执带回手机；手机仍显示待发/等待回执；再导出同一包（或桌面菜单 `7` 补发回执）→ 同桌回执带回 → 状态才变“待桌面核对”。
  4. 核对整个过程中 `navigator` 无外部请求、无自动上报。
- 通过：离线捕获不丢；网络恢复不自动标记已同步；回执送达前状态不冒充确认；同一包重导/补发得到完全相同回执且只一份收件；状态变更只由明确导入回执触发。
- 证据：各阶段状态/`deliveryState`、回执与 `request_sha256`、请求记录为空、截图。

### D07 重复重传、幂等与冲突

- 步骤：同一 `.aaoshandoff` 连续导出/桌面接收两次；同一回执导入两次；同一 V1 副本导入两次；对同一 `operation_id` 篡改内容后再送入桌面（应 `operation_conflict`）；在已“确认存在”后尝试创建重送草稿（应拒绝）；在“确认缺失”后只创建一份重送草稿、再次尝试应拒绝；手机冷启后确认副本/回执不重复。
- 通过：`list` 仍 1 条；`receipt_id`/`request_sha256` 相同；手机 `ops` 不增、`copies` 不重复；错误分支明确拒绝且不破坏既有状态；Core `copy` 重复导入不重复。
- 证据：各文件哈希、`list` 计数、回执 ID、手机 `copies` 计数/`replayOf` 计数、错误消息。

### D08 撤权（含离线冷启）

- 步骤：桌面菜单 `6` 输入“撤销”确认 → 生成撤权文件（`.aaoshandoff`）→ 带到手机导入；确认“交接已撤销”、目标清空；尝试导入旧工作区文件/旧回执/旧副本均被拒绝；检查手机仍保留固定 V1 副本、批注与历史回执但不可再导出；强退+断网/停服冷启后再核对；Core `copy` 对旧票据报 `ticket_revoked`；桌面重新菜单 `1` 生成新工作区文件后手机可重新开始，旧包仍历史不自动重发。
- 通过：撤权后目标与可续点失效；旧收件证据不丢；`copies` 仍在但所有旧包导出/重导被拒；无远程擦除/自动重发。
- 证据：撤权文件哈希、Core `revoke`/`copy` 读数、手机 state（target=null、retired、ops 不变）、冷启后截图。

### D09 双端固定版与续点选择（V1/V2 并存）

- 步骤：
  1. 手机对已取回的同一 SRT/PDF 在 V1 上保存书签/批注；桌面菜单 `4` 生成 V2 副本并推回手机；手机 V2 导入，版本下拉可切 V2；确认不会自动跳最新版，V1 仍可选且精确旧锚/旧文。
  2. 手机在 V1 保存“读到这里/批注”，从队列导出该进度包；桌面菜单 `2` 接收（显示“续点已保留，请用选项 5 比较”）；桌面已有另一续点时，手机导入候选显示“有两处续点”；桌面 `5` 比较并按需输入“继续”确认手机候选（或保留桌面续点）；把决定文件带回手机导入 → 显示“桌面已明确采用此续点”，手机自身书签不被改写。
  3. 在桌面默认续点与手机候选不同、以及选择后旧 revision 回件等场景下核对拒绝。
  4. 第二设备：若 Owner 另授权一台物理手机，用 D04 通道在手机间传递同一包并核对；只有一台设备时，跨设备限定为 phone↔desktop 手动文件交接并如实记录，不称两手机互传已验证。
- 通过：V1/V2 独立，旧版锚/位置/引文完全不变；选择只由桌面明确菜单 `5` 产生；手机书签不变；桌面/手机状态和 revision 与文件回执一致；跨设备文件哈希一致。
- 证据：V1/V2 copy pin、手机 `mark` 前后、桌面 `choose`/`current`、choice 文件、冲突截图、两设备文件哈希。

### D10 5001 条长 SRT 与 BOM/头部缩进/空字幕（协议修复真机复核）

- 步骤：
  1. 手机 `收集` `$run/input/long-course.srt`（5001 条）；导出包 → 桌面菜单 `2` 接收 → `3` 入库 → `4` 条目 `解析` 得 V1（首窗 64 条）→ 带回手机导入；确认已留存 V1 且保存的 `pins` 为 64、第 1 条 `cue_index=0`。
  2. 桌面 `4` 同条目输入 `1:64` 取下一窗 → 带回手机导入 → 确认已有 128 条、无重复；再尝试桌面 `4` 输入 `1:5000` 取尾部 → 带回手机导入应被拒（缺少前段），且已存 128 条与书签不变。
  3. （时间允许）按 `1:128`、`1:192`… 继续到末尾，核对第 5001 条（`cue_index=5000`）能准确带回；至少记录到哪一窗、耗时。
  4. 手机 `收集` `$run/input/padded.srt`（BOM、头部空白、空字幕、零时长、`X1:10` 设置）；导出→桌面接收→入库→菜单 `4` `解析`：V1 应为 `total=1`，唯一 pin `cue_index=1`、`start_ms=2500`、`end_ms=4500`、`quote='  第二条 🌊  '`；带回手机导入两版并核对 V1/V2 独立、冷启后不变。
- 通过：长 SRT 首窗/下一窗精确、尾部跳段被拒且原子；padded SRT 保留原序号/时间/正文空格；无崩溃/超时/内存爆；与 Core 读数一致。
- 证据：Core `copy`/`copy-window` 输出（`total`/`pins[].cue_index`/`quote`/`next_ordinal`）、手机导入后状态计数、耗时、截图、拒绝时报错。

### D11 配额/权限/强退/拒绝导入

- 步骤：在手机浏览器中人为制造空间不足（可用系统存储接近满，或 Chrome DevTools/浏览器存储限制；不得破坏整机数据）后尝试收集/保存大文件（≤8 MiB 合成 PDF）→ 应提示空间不足并保留已存内容/未保存输入；浏览器站点存储/相机等权限拒绝（如适用）→ 页面给出可恢复提示；在导入回执时选错文件/取消文件选择/选超 2 MiB 回传文件 → 应拒绝并保留原状态；强退后冷启核对之前的书签/草稿/固定副本仍在。
- 通过：失败不破坏既有状态；错误提示可理解；无静默丢数据；权限拒绝不导致无法重新选择；记录真实设备存储/权限行为（人工配额不等于真实磁盘耗尽）。
- 证据：失败前后状态、错误消息、设备可用空间、截图。

## 3. 证据字段与提交模板

原始产物：`.project-local/runs/device-<yyyymmdd-hhmmss>-<android|ios>/`（不提交，保留截图、`adb` 输出、导出的 `.aaoshandoff`、`device-run.json`）。tracked 摘要放 `workspace/intake/20261225-dsh-backend/`，只用相对路径与哈希，不写机器绝对路径、设备序列号、账号、个人文件名。

`device-run.json` 建议字段：

```json
{
  "run_id": "device-20261226-101500-android",
  "executed": true,
  "operator": "<operator>",
  "authorization_ref": "<Owner 授权原话/时间>",
  "started_at": "<带时区 ISO 时间>",
  "repo": {"branch": "work/aaos-dsh-backend-20261225", "head": "<short sha>", "manifest_sha256": "<sha>"},
  "device": {"platform": "Android|iOS", "model": "<model>", "os": "<build>", "browser": "<name version>", "screen": "<w>x<h>", "locale": "zh-CN"},
  "transport": {"android": "adb reverse tcp:4178 tcp:4178", "adb_version": "<version>", "portable_sha256": "<sha or null>"},
  "prechecks": {"check_authority": "PASS", "check_lifecycle": "15/15", "check_desk": "PASS", "check_protocol": "PASS", "check_full": "PASS", "check_portable": "PASS"},
  "cases": [
    {"id": "D01", "result": "PASS|FAIL|BLOCKED_GAP|BLOCKED_HOST_PATH", "observed": {"operation_id": "<32hex>", "receipt_id": "<32hex>", "request_sha256": "<64hex>", "item_sha256": ["<64hex>"]}, "evidence": ["android-d01-home.png", "d02-export.aaoshandoff.sha256"], "notes": "<简要>"}
  ],
  "gaps_observed": ["system share target absent", "iOS PWA host path unavailable", "P1 pairing not implemented"],
  "redaction": {"personal_data": false, "absolute_paths": false, "secrets": false}
}
```

每个用例必须有：`result`（不能用“大概通过”）、`observed`（至少含实际 ID/哈希/页码/条数等可复核读数）、`evidence`（相对本 run 目录的文件名）、`notes`（偏差/平台限制）。截图须只包含合成资料。

## 4. 放行/关闭判据

- **Android PWA**：D01–D11 在已授权 Android 真机完成，`D03` 的系统分享/持久 intent 子项如实记 `BLOCKED_GAP`（不阻塞已验证的应用内收集与手动文件路径，但必须列明缺口），结果与原始证据入 `.project-local/runs/`，tracked 摘要脱敏。
- **iOS**：在 Owner 授权的真实 iPhone 上至少完成 portable 路径的 D03/D04/D05/D09/D10（能执行的项）；PWA/SW 记 `BLOCKED_HOST_PATH`，原生分享/系统 intent 记 `BLOCKED_GAP`。若 Owner 要求 iOS 与 Android 同等 PWA 签收，需先另立受支持宿主/配对实现任务；不得用桌面 Chromium 代签。
- **系统分享→持久 intent→Core 原子处理→原版读位→断网恢复/重复不重复业务**：其中“应用内收集→IndexedDB 持久→强退离线重开→手动文件回传→Core 处理→固定版读回→断网/重复重传/撤权”由 D02–D10 覆盖；**系统分享接收目标与 P1 配对仍未实现，保持未关闭**。
- 未拿到授权实体设备或上述前置未全绿 → 本轮状态保持 `NOT_EXECUTED_THIS_ROUND` / `BLOCKED`，不写通过；不把旧 r6 图片、桌面模拟截图或夹具 WebP 当成手机产品验收。

## 5. 本轮实际执行情况（2026-12-25）

- 实体设备：**未连接、未授权、未执行**。
- 桌面无设备依赖的检查已执行并在 `.project-local/runs/b07-task11-mobile-protocol-20261225/` 留证：`check-authority`（25 用例，`PENDING_DOT_MUSE`）、`check-lifecycle` 15/15、`check-protocol` 通过、`check-desk` 通过；`check.mjs`/`check-portable.mjs` 因 6 槽缺失返回 1（非通过）。
- 真机结论：**U 未关闭（真机未验 + 系统分享/P1 未实现 + DOT 视觉未交付）**。
