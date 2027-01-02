# AAOS 手机伴侣 · P0 文件交接

**P0 使用合成资料和隔离库。** 当前源码与实测范围见[集成执行记录](../docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integration-recovery-20261228)。跨设备真机、原生系统分享、正式宿主和 P1 直连尚未放行。

## 内测 PWA 安装资源（仅源码候选）

原共享图标仍由 SUP-044 校验 `src-tauri/icons/icon.png`（639×639，原 SHA-256 不变）。同一用户已确认的品牌原件仅等比缩放至 192×192 和 512×512，供系统启动器使用；两个新增固定 PNG URL 由同一 authority 校验内容哈希和尺寸，并进入同一 build 的离线缓存。现有 15 条固定路由/14 个缓存资源增加为 17/16，其余 URL、四个业务图、三组历史不分发图、协议、原件及 portable 内嵌保持不变。不单独再许可品牌素材，不代表正式发布、Android Chrome 安装或 iOS Safari 已验收。

内测设备需使用可信或 loopback 来源及同一浏览器配置；Android 官方 SDK 可对选定测试设备使用 `adb -s <serial> reverse tcp:4178 tcp:4178` 后访问设备自身 `http://127.0.0.1:4178/`，不开放公网，不以桌面 Chromium 模拟图替代设备验收。测试结束仅移除该测试端口的 reverse。仍需核实实际浏览器安全上下文、控制中的 service worker、系统安装入口、离线重启资料读回。正式分发授权与产品内素材权属另按发布门处理。

## 2026-12-28 桌面 P16 手动收件

在隔离库中使用合成资料试用。交接文件包含明文，未签名、未加密，摘要只能核对内容。只在自己控制的设备上手动传递。

1. 桌面打开“导入与互通”中的“手机收件”，点击“导出交接目标”，再点“下载回件”。在手机导入该文件。
2. 手机收集 PDF、SRT、笔记或网页链接，最多 8 项，合计不超过 8 MiB。在交接队列导出资料包。桌面点“选择手机资料包”，核对本次收件编号与手机交接记录中的操作 ID。不要改写文件或用普通原件导入交接包。
3. 将收件回执带回手机。桌面逐份核对文件名、大小和批次，再决定是否批准整批入库。确认后可打开原件，另行下载入库回执并带回手机。回件丢失时从对应行重新获取。只有批准入库才会创建或复用原件，后续转换、AI 授权和阅读位置分别处理。
4. 撤销或恢复前先核对未处理资料。撤销记录需手动带回，手机原件保留。重新取得目标后，手机可针对旧包导出核查请求。桌面选择核查请求，再将结果带回手机。找到历史收件只代表曾收到，旧目标不可继续批准。仍需保留时，在手机点“另存原件”，在桌面单独导入原文件。只有已确认缺失且原件仍在手机上时才可为新目标建立重送草稿。

桌面入口使用已有本机 Core 连接和单写事务。工作区、恢复代次、当前目标、原包和条目逐次绑定。每代尚未批准的队列限 256 包、64 MiB 原包字节。整库备份包含私人收件记录，通用导出不带交接标识或待收资料。以下独立示例的阅读位置、批注等流程仍需另验，不属于这个入口。没有新增网络监听、原生系统分享目标或自动同步。

## 2026-12-27 V14

> **DOT 合入基线与实证范围**：见[唯一执行记录](../docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#dot-frontend-current-20261227)。下方保留原 V14 与后继证据时点；桌面派生两材质、手机真实可用子集和独立文件交接不变，不将浏览器证据解释为物理真机或真实桌面接收。

**现行移动端候选。** 继承桌面 V14 的 SUP-044 视觉权威，适配实际手机浏览器触控、四项导航、真实搜索/采集/学习/续读、原件与显式交接。原生真机暂不验；不提供未实现的模型、插件或专业桌面编辑入口。提供独立移动表现层，绝不改变桌面能力。Provider 与权威登记保留七张来源记录；独立正式版候选只分发四张卡片视觉，15 条固定回环 URL（含 NOTICE，14 条离线缓存，排除 SW 本身）。三张已禁用背景保留历史源，不进入移动产物。文件协议不变。实际来源和 SHA 见 [ASSET-PROVENANCE.json](ASSET-PROVENANCE.json)，不使用任何旧 r6 原字节。

### 2026-12-28 手机端「我的资源」

底栏顺序为工作台、我的资源、资料库、收集。与桌面同名，使用既有 Lucide LayoutGrid 图形。原资料库照常阅读，收集表单仍保留未保存的草稿。资源页只显示当前浏览器已保存的 PDF、SRT、链接、笔记、已带回的固定版本与可定位的已保存批注。阅读位置保留在原阅读器中。手机没有收到的桌面课程、研究成果和 AI 资料不会显示。

- 列表和双列可切换。搜索匹配名称、本机笔记、链接、批注与手工标签。可以按类型、形态、交接状态、时间和标签筛选，选按来源归组，或进入最近使用、我的收藏、我的集合及智能视图。旧资料没有可靠时间时显示“未记录”。最近查看只在主动打开详情或阅读后记录。
- 选择资源可查看来源和交接状态，并从详情打开原有全屏阅读器。固定副本指向各自版本，重送草稿不会增加第二份原件。撤销交接保留手机原件及已带回副本，历史回执不能证明当前桌面状态。
- 收藏、标签和集合仅记录本机引用。智能视图仅在用户填写名称并应用筛选时保存条件，打开时重新匹配。未命名查询留在当前页面会话。查看和整理不会自动联网、同步、批准入库或授予 AI 权限。
- 继续使用同一来源的 `aaos-companion` v1 存储和既有原子写入，不迁移原件或改动交接格式。更换浏览器、站点端口、配置或单文件入口前请保留原入口及资料。清除站点数据也会清除本机整理记录。单文件内只有应用，资料不在安装文件中。
- `check-lifecycle.mjs` 覆盖本地投影、旧版、撤销与分页。浏览器、真实示例、单文件分别由 `check-browser-only.mjs`、`check.mjs`、`check-portable.mjs` 核对。运行结果按具体提交和收据记录，单凭脚本或截图不能证明真机和系统分享已验收。

```sh
node mobile/project-desktop-appearance.mjs --check  # 维护/发布时校验桌面外观投影
node mobile/build-assets-manifest.mjs --check
node mobile/check-authority.mjs
node --test mobile/check-lifecycle.mjs
node mobile/server.mjs
```

手机搜索仅查本机文件名、链接、笔记，保留当前页面/从阅读返回的查询，不跨会话保存查询。未指定工作区时，导出入口准确提示先导入工作区文件。编号、恢复代次等工程标识归折叠详情。笔记、灵感与个人经验走现有 note 类型，不新增菜单/数据 schema，不把原始个人记录默认为正式知识、AI 记忆或已同步桌面。未通过生产 Core、真机或 Owner 视觉签收之前不得称正式放行。

### 冻结运行基线及实际浏览器凭证

- 2026-12-27 首次当前完整手机候选远端 `6e465c2da909d3d620434b4e92d818f5ca353468`（本地测试等树 `7f277119cc01ed1da20bdccd1712d89cbbcc02a8` / tree `95f7c4cd940487a9103f250c744756c96213abdf`），真实构建 `aaos-mobile-541b78d6c5c60861`。
- 同版 provider 权威 25/25、生命期 15/15、独立 Chromium 执行 21 张截图/11 里程碑/0 视觉硬红、0 外连/HTTP/JS；320/390/430 双主题、320 底部操作真命中、搜索返回保留、PDF 2 页与原注记、SRT 精确第二条与注记通过断开 HTTP 后冷重启，手动交接包原件 SHA 及重复导出逐字节相同。PWA receipt SHA-256 `2f3bd0e5a919ab09db6f626246b66dccc83f5298f75d1e96bdaf282cde2bb721`。
- 同版经验笔记/链接真实追加验证 3/3（中文、多行、emoji、结合字符、搜索、离线读回及实际交接导出原 UTF-8 SHA；非桌面回执）；receipt `21b1d1fdcca745aba3e6546b42f22ed7df9ddca9a125147716e2079b5567e490`。原 portable 测试也通过，生成离线 HTML SHA `c252752dee18914bfb594f22759ccdd1b4d4a5fa1ff0caae58b29e6880bfd82f`。完整受控证据 ZIP SHA `a2ec173479830c5ef0c991a6004b29fa26a05d98348c35ae99f6de57f9dbd6de`。
- 后继微文案正式远端 `36c0d2e90352be174d246793f0feedd3f725649a`（本地 `31c39e8b3a17380357f35cd7f39646a94cf6efd2` / tree `3a6d9f73731ffeda55569b080bdc7ac1ed01d49c`）；16 真图、7 真实记录，四处新文案在 320/390/430 均完整命中，原笔记/链接/搜索返回/冷离线读回/导出与原 portable 复验通过；0 外网/HTTP/JS，build `aaos-mobile-a2fd2227f6580dd3`，receipt `1bf473b1686ebd767575f0736900cfabfd8f4538655ab0741b0cd3c182ca06c0`，便携 HTML SHA `f244b91ff0b9f1cfbbe4f5895a0a40dedd4976833648b62e5a4b7186142b89eb`，专项 ZIP SHA `bd683fb15d1c96616414e31f0905afb509f98a7c40bda6512182e110fd662a4f`。此处测试的 note 是文字输入，保存时去首尾空白，哈希与保存后的 UTF-8 一致；不宣称手写识别。
- 以上两个基线均非正式发行，不包括真机、生产桌面 Core 或 Owner 视觉签收。微文案专项并非后继完整21图重跑；继承未变的协议及源码范围需明示。纯笔记、链接、经验、阅读不需要配对或开启课程/课件/复习；配对及回执仅是用户选择文件交接时的真实边界。遵照 [Owner 自主工作流](../docs/truth/PRODUCT_IDENTITY_V2.md#owner-user-directed-workflow-20261227)。
- 复跑：`node mobile/check-browser-only.mjs`、`node mobile/check-portable.mjs`；原 Core 相关门不绕过。

## 历史状态（2026-12-25 · SUP-044 共享资产权威）

现行 UI 权威已由 SUP-044 `OWNER-SIDEGLASS-AUTHORITY-20261225` 替代 SUP-042 `tide-liquid-r6`。手机服务改为校验 [现行 UI 登记](../docs/current/AAOS-UI-AUTHORITY.json)、其绑定视觉源清单、共享品牌 `AAOS-2.svg` 与 [手机共享资产合同](../docs/current/AAOS-MOBILE-ASSET-CONTRACT.md) 下的 [assets.manifest.json](assets.manifest.json)；旧 r6 归档 `.project-local/archives/frontend-ui/current/index.html` 不再被读取，也不作回退。

- **当前结论：Provider 合同通过；手机视觉待 DOT/MUSE。** 清单 `visuals` 目前为空（0/6）。`node mobile/server.mjs` 与 `--portable` 均以退出码 1 输出 `MOBILE ASSETS UNVERIFIED [MOBILE_VISUALS_PENDING]`；这是有意的 fail-closed，不是视觉通过。补齐 6 个槽位后服务才会启动。
- **所有权**：DSH 只维护权威/哈希校验与回环服务，不改 `frontend/src` 或手机布局；6 个手机视觉槽位（`sea`、`night`、`arch`、`wave`、`leaf`、`city`）及清单中的画面/字节哈希由 DOT/MUSE 交接。字段、URL 映射与步骤见 [合同](../docs/current/AAOS-MOBILE-ASSET-CONTRACT.md)。
- **协议修复**：已复核并入 DOT 工作树未提交手机 SRT 协议补丁（`.project-local/worktrees/dot-aaos-recovery-1223/mobile/` 只读来源）：BOM/头部缩进/空字幕保持原序号与正文空格、固定副本正文校验、窗口顺序/总数、5001 条长 SRT 分段窗口与拒绝跳段、PDF 路径/字符范围收紧、`commit()` 完成后再回写 `seq`。`check-lifecycle.mjs` 由 6 增至 15 用例；`check-protocol.mjs` 用真实 Core+Chromium 通过。
- **DOT 资产清单工具**：`node mobile/build-assets-manifest.mjs` 只读取 `mobile/assets/<slot>.webp` 计算并写 `mobile/assets.manifest.json`；`--check` 只核不写。当前仓库无成品时退出 1（`PENDING_DOT_MUSE`）且不改清单；旧 r6/tide 原字节按精确 SHA-256 拒绝（`MANIFEST_VISUAL_RETIRED`）。`node mobile/check-authority.mjs` 现覆盖 25 个用例（含 helper 与退役字节）。
- **新增验证**：`node mobile/check-authority.mjs` 覆盖 SUP-044 接受、缺失/坏哈希/未知或旧 r6 权威拒绝、隔离夹具下的服务与 portable 冒烟。非视觉回归 `check-lifecycle.mjs`（15/15）、`check-protocol.mjs`、`check-desk.mjs` 通过；`check.mjs` 与 `check-portable.mjs` 因 `MOBILE_VISUALS_PENDING` 被阻断，不能算通过。真实命令/退出码/日志在 `.project-local/runs/b07-mobile-sup044-20261225/` 与 `.project-local/runs/b07-task11-mobile-protocol-20261225/`（本机忽略目录，不随 Git 上传）。
- **未验项**：手机视觉画面是否符合 SUP-044、浏览器整页、真实离线单文件、真机/宿主/系统分享、Owner 视觉签收均未验证；真机可执行步骤见 [B07 真机验收 handoff](../docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b07)（本轮未执行，需授权设备）。

以下 2026-12-21 的 Windows/Linux r6 证据与命令属于 **SUP-042 历史基线**，保留回查；当前运行不得据此宣称通过，旧 r6/tide 图片也不得复制进 `mobile/assets/` 充作现行资产。

## 历史接收与证据索引（SUP-042 r6 基线）

手机原始交接分支 `work/aaos-mobile-companion-20261221` 的封签基线为 `68c9d8ef1a07fedd582ee83512d87e80b0f1ad93`。Windows 核验从该提交的独立候选开始。初次应用附件保留 17 个路径，Git 树为 `5b755b59266a421bdb56a48170aca58a6e13b0c0`。之后本机修正 6 个文件，并新增本轮交接说明。接续前核对实际分支和 HEAD，避免重复套用补丁。

- `AAOS-Mobile-P0-68c9d8ef.patch` 的 SHA-256 为 `95500f5af5a9988f60c7b9b99dc4ad5eff3ac7538aca81e1a2072a9742ab46bb`，随附 [Linux 非视觉记录](evidence/p0-linux.md) 的 SHA-256 为 `13330c52db14bd08e1e0222ede3aca4fe354a0e57fe45ceb408224fd732de6fe`。
- Windows 已核 SUP-042 `20261221-tide-liquid-r6`，入口 SHA-256 为 `82d5a13b930343dfff69d036f4ca389b343edea3f2ea3e6ad715340bbb1d24d1`。沿父版复核 7 个登记版本和源码快照。r6 核对 21 个片段、6 张 WebP 及用户完整 AAOS-2.svg 后重新运行整页和离线单文件。手机 P0 未接入桌面小栖朗读。
- 仓库内保留 [Windows 初版封签](evidence/p0-windows.json)、[初版交接记录](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/5d9c5d88d2575825c46e3faafa262355d3621783/mobile/DOT.md) 和 [Linux 增量记录](evidence/p0-linux.md)。实际状态和阻断以唯一执行记录及对应复验为准。

### Windows 本地证据

下表路径均相对于 Windows 手机候选根目录的 `.project-local/`。这些日志、截图和生成物没有上传到 Git。完整索引在 `acceptance/index.json`，r4 和 r5 的旧索引在 `acceptance/index-r5.json`。

| 检查 | 本次结果 | 仅 Windows 本地可查 |
| --- | --- | --- |
| 原稿与名称 | r6 通过。检查 10 个文件，未命中所查的 25 个旧名称。保留星环、AAOS、ArcheAxis Knowledge、用户原件和协议标识 | `acceptance/ui-r6-check.json`、`acceptance/ui-r6-name-audit.json` |
| Rust 示例与桌面菜单 | 7/7，菜单实跑通过。覆盖并发重交、S0/S1 恢复、明确准入与撤销 | `acceptance/cargo-test1.log`、`desk-1797821854139/desk.txt` |
| 协议和恢复 | 生命周期 6/6，实际 Core 和浏览器通过。同文字幕第 65 条、错回执、撤权、显式选择与旧版定位通过。低配额时执行真实写入，失败前后已存状态一致 | `acceptance/lifecycle1.log`、`mobile-protocol-yox2HS/protocol.json` |
| r6 手机页面模拟 | 16 张截图，含双主题、旧版 PDF 第 2 页、重复字幕第 2 条和批注冷启、长名与空间不足 | `qa-1797823649955/browser.json` 及同目录 PNG |
| 长短标题并排 | 修正前卡片内部落差 11.625 像素，两档手机尺寸与双主题复验均为 0。滚动到底仍可操作 | `acceptance/pair-YHJUZ2/pair.json`、`acceptance/pair-DW8vr7/pair.json` |
| 离线单文件 | r6 同一入口重开回到 PDF 第 2 页。相同生成物另验旧入口→新入口→旧入口，均能读回。仅限同一隔离 Chrome 配置 | `portable-1797823654361/result.json`、`acceptance/entry-TNgk8u/recovery.json` |
| 真机 | 未检测到已连接的手机接口。未验真实关机、跨设备传输、权限与磁盘空间、系统分享或原生接收 | `acceptance/phone-count.json` |

**操作边界。** 应用内可以选文件、导入回件和导出交接包。导出后由用户手动复制或自行调用系统分享。本候选未注册为系统分享目标。正式接入还需共享 Core 在同一写事务内复核授权和撤销，补宿主级文件选择、角色与恢复验证。P1 直连另需安全配对和撤权实测。真机清单见 [放行条件](evidence/p0-linux.md)。仅在该候选停用和保留证据即可回退，需原始基线时另建分离副本。不要对含本机修正的工作目录直接反向应用补丁。

## 历史 Windows 封签基线

| 项目 | 本轮边界 |
| --- | --- |
| 独立工作树 | Windows 初版隔离候选，分支 `work/aaos-mobile-companion-20261221` |
| 原分支 | `codex/aaos-orbit-v31-win-local`，从提交 `dcaa6d223414a99fa53a3ffdd4ac384a2a312ff2` 分出 |
| UI 设计依据 | 原仓只读核验 SUP-042，`20261221-tide-liquid`，21 个片段，入口 SHA-256 为 `bc0d63fdf74e0f62dd9b2f9f35948a01c2712a466507604bf5b0de4ed3268264` |
| 代码 | 本目录及 [Rust Core 独立入口](../crates/archeaxis-api/examples/mobile/main.rs)。未改生产路由、共享 schema、正式客户端、模型、Green 或真实主库 |

## 本机打开与交接

Windows 本地生成物为 `.project-local/portable/AAOS-mobile-a764c7f5fdc4.html`，没有随仓库发布。如果换入口后找不到旧副本，请回到原浏览器配置和原来的 `AAOS-mobile-896241561011.html`，先核对本机书签和交接队列，保留旧入口和原件，不自动重交。该文件内含经过核验的设计资源，按 Owner 要求留在本地。单文件和网页服务的浏览器存储彼此独立。保持同一个浏览器配置和入口地址，不要清除站点数据。单文件在手机文件管理器中的执行、存储和下载权限未核。

确认依赖、Rust 示例、SUP-044 权威原件与 DOT/MUSE 手机视觉清单齐全后，在手机工作树根目录运行以下命令。静态页只在 `http://127.0.0.1:4178/` 开放，用 Ctrl+C 停止；清单未齐时服务 fail-closed。单文件模式无需本地服务。桌面菜单在另一终端运行，不监听端口。

```powershell
# AAOS_DESIGN_ROOT 应指向已通过 SUP-044 校验、并含完整 mobile/assets.manifest.json 的仓库根目录；当前清单待 DOT/MUSE，服务会 fail-closed
node mobile/server.mjs
node mobile/desk.mjs manual
```

1. 手机打开「收集」，选合成 PDF、SRT，或输入链接、说明。无需工作区即可保存和阅读。示例在本机 `.project-local/qa-1797823649955/`，也可用 `mobile/fixture.py` 生成。
2. 桌面菜单 1 导出工作区文件。手机在「桌面交接」导入该文件，从队列导出选中批次，再用手动复制或系统分享搬运。命令行直接运行时输出到 `.project-local/task-runtime/mobile/handoff-out/`，经开发启动器运行则保存在该次 `artifacts/mobile/handoff-out/` 中。手机导出位置由浏览器选择。核查请求文件使用 `<操作ID>-reconcile.aaoshandoff`，菜单 8 也能只读核查旧版的 `<操作ID>-reconcile.json`。
3. 桌面菜单 2 接收手机包，先把回执带回手机。若丢失，重送原包或用菜单 7 补发。菜单 3 单独确认入库。菜单 4 按附件解析或选择已有版号，将入库记录与阅读副本带回手机。原件仍取自手机原有批次，副本文件不含另一份原件。
4. 手机选择固定版的页行或字幕，保存「读到这里」和批注。该候选另行导出。桌面菜单 2 接收，菜单 5 比较并明确选择工作台续点，直接回车保留桌面原选择。菜单 6 撤销当前交接标识，撤销文件可手动带回，手机已存副本不会远程擦除。
5. 在没有直连的状态下，手机无法得知桌面开关机、处理实时进度或即时撤销。手动文件包含明文原件或批注，摘要仅校验内容，未签名、未加密。只用自己控制的合成包。不得外发真实资料。

## 界面对应

| 桌面来源 | 手机承接 | 留在桌面 |
| --- | --- | --- |
| 工作台、最近打开、主题和搜索 | 继续、固定旧版、暗浅主题、本机检索 | 全局安排、布局和诊断 |
| 资料库 | 收集、原件、收件队列、独立收件与入库状态 | 正式入库、复杂 ODS 校对、OCR、转写及核对 |
| 学习库 | 阅读、固定页行或时间、自由批注与理解记录、续点候选（不是正式作答或练习结果） | 工作台续点选择、从已核对且仍有效的知识建立独立练习（不要求课程）、可选课程生成与评阅 |
| 研究库 | 查看资料来源、版本和定位 | 证据编辑、多源比较及图谱配置 |
| AI 库与设置 | 显示未带回授权和纠错状态，收集不授予 AI 权限 | 模型配置、授权、治理、纠错与复测 |

## Core 文件契约

浏览器用 IndexedDB 保存草稿、阅读副本及本机续点，Service Worker 缓存静态资源。桌面用 `node mobile/core.mjs <lab> <action> [参数] [--out 新文件]` 按字节转交 Rust。lab 只接受 1–32 位 ASCII 字母、数字和连字符，新库保存在 `.project-local/task-runtime/mobile/labs/lab-<lab>/`，同名旧库仍从 `.project-local/mobile-labs/lab-<lab>/` 打开。程序引用编译时仓库位置，移动工作树后应重新编译。

示例和验收脚本共用项目锁定的 Python 环境，依次读取 `AAOS_MOBILE_PYTHON` 和 `ARCHEAXIS_PYTHON` 的绝对路径。未指定时仍兼容原 `.project-local/py`。已装好项目环境时直接指定现有解释器即可。

| 操作 | 行为 |
| --- | --- |
| `target`、`revoke` | 由 Core 决定 workspace_id、restore_epoch、ticket。单个活动交接标识，无账号和设备认证 |
| `receive 文件`、`receipt OP`、`list` | `aaoshandoff/1` 包含 operation_id、target、items 和可空 progress。材料与进度二选一。最多 8 个附件、解码合计 8 MiB、包 12 MiB。附件给出 name、kind、sha256、size、content_base64。文件名只作元数据。收件回执 `aaos.receipt/1` 包含首次包字节摘要、回执 ID、状态、时间与适用的桌面候选。当前列表最多显示最近 50 条 |
| `admit OP` | Core 在入库前独立保存原件与隔离收件记录。显式批准才用 source::import_source_tx 进入正式来源表。返回 `aaos.admitted/1` |
| `parse OP ITEM`、`copy OP ITEM VERSION` | ITEM 从 0 开始，VERSION 从 1 开始。每次解析新 job，保留旧 job。读取同一 attempt 的 text 加 document_structure 或 loss_report，经原 Core anchors 创建与 resolve 复验。返回 `aaos.copy/1`。首段最多 64 个可用位置，后续用 `copy-window` 带同一版结果摘要按序续取，单处引文上限 4096 字节，文本和结构输出各限 2 MiB |
| `current`、`choose ANCHOR EXPECTED_REV` | 进程内走 /api/v1/reading-place 的 GET、PUT。手机候选不自动覆盖。选择时带工作区、恢复代次和预期修订号。过期修订会冲突 |

独立入口使用 Store 单写入队列和现有 Executor。新增的 mobile_target、mobile_inbox、mobile_jobs、mobile_pins 只在示例隔离库初始化。原件由 raw_objects::persist 落地后，收件事务保存原包与回执，未批准的附件仍可由收件原包追溯。操作指纹按类型化 JSON 规范重编码，回执另记首次 wire SHA-256。不得把文件摘要当业务资料 ID，或把本地 V1 标签当解析身份。精确定位依靠 source_id、source_revision、anchor_id、job_id、attempt、result_sha256、位置和引文 checksum。PDF 行号为全局行号，字符范围按 Unicode 标量值。SRT cue_index 从 0 开始，时间为毫秒。文本字节切片和 UTF-16 选区不得混用。

## 复现与证据

在新的 Windows 工作树中需要本机可用的 MSVC、Rust、Python、Node、Chrome 和有效 UI 材料。使用仓库批准的依赖源和独立 Python 环境。若使用已有依赖，略过相应安装。缓存不全时离线构建会失败，保持锁文件。该工作树直接设置专用 target 和 tmp，避免默认 dev.py 把产物放回主工作树。

```powershell
# AAOS_DESIGN_ROOT 应指向已通过 SUP-044 校验、并含完整 mobile/assets.manifest.json 的仓库根目录
$env:CARGO_TARGET_DIR = "$PWD\.project-local\build\cargo"
$env:CARGO_INCREMENTAL = '0'
$env:CARGO_PROFILE_DEV_DEBUG = '0'
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:TEMP = "$PWD\.project-local\tmp"
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Force $env:TEMP | Out-Null
$env:UV_PROJECT_ENVIRONMENT = "$PWD\.project-local\build\venv"
uv sync --frozen --no-install-project --group ci
$env:AAOS_MOBILE_PYTHON = "$env:UV_PROJECT_ENVIRONMENT\Scripts\python.exe"
npm ci --prefix mobile --ignore-scripts --no-audit --no-fund
scripts/ci/cargo_test.bat build --offline --locked -p archeaxis-api --example mobile
scripts/ci/cargo_test.bat test --offline --locked -p archeaxis-api --example mobile
node mobile/check-desk.mjs
node --test mobile/check-lifecycle.mjs
node mobile/check-protocol.mjs
# 现行供应商合同（不需要完整手机视觉即可运行）：
node mobile/check-authority.mjs
node mobile/build-assets-manifest.mjs --check       # 当前七张视觉齐备时应通过；缺失或未核实则退出 1
node mobile/build-assets-manifest.mjs               # 仅哈希 mobile/assets/<slot>.webp 并写清单；无资产时退出 1 且不改清单
# 当前七张 DOT/MUSE 视觉通过清单校验后执行；缺失时仍以 MOBILE_VISUALS_PENDING 拒绝：
node mobile/check.mjs
node mobile/check-portable.mjs
```

需要时将 ARCHEAXIS_MSVC_VCVARS 指向已核实的 vcvars64.bat。server.mjs 默认以本 `mobile/` 所属检出为设计根，校验 SUP-044 登记、品牌、底图与 `mobile/assets.manifest.json`；也可用 AAOS_DESIGN_ROOT 指向具备同一 pin 与清单的授权检出。**运行手机视觉服务须同时具备权威登记及 DOT/MUSE 已核实的七张清单视觉。** 现行交接见[共享资产合同](../docs/current/AAOS-MOBILE-ASSET-CONTRACT.md)。模型和运行时部署由桌面端或用户自管服务处理，手机只使用本机可用功能。

### 旧 Windows 环境与结果，仅供回查

| 验收层次 | 结果和证据 |
| --- | --- |
| 真 Core 已验 | Windows 11 企业版 LTSC 26100，rustc 1.97.1，Python 3.13.14，PyMuPDF 2.3。Rust 4/4 通过，含故障、恢复与重试。菜单实跑覆盖链接、说明、字幕和撤销。真实 Core 与 Worker，数据均为合成 |
| 浏览器及合成通过 | Node 24.21.0，Chrome 159.0.8154.59，playwright-core 1.56.1，pdfjs-dist 6.4.299。320×700 和 390×844，丢回复、双版本、冲突、无服务离线重开、长中文名、超过文件限制及 Chrome 配额覆盖。单文件断网重载返回 PDF 第 2 页。非物理磁盘耗尽测试 |
| 真手机待验 | Windows 检查时未发现连接的手机接口。系统分享、实际跨设备传输、强退、断公网、桌面关机、权限拒绝、设备撤销与重连均需真机 |
| 未做 | 正式 Tauri/React 接线、正式库迁移、线上或同网传输、原生 Android/iOS、真实模型与授权回传、完整课程成果、正式发布和 Owner 签收 |

以下为 Windows 历史封签工作树的本地证据，在该树的 `.project-local/` 中，未随 Git 上传。保留 `mobile-rust-tests.txt`、`desk-1797791802992/desk.txt`、`portable-1797791804637/result.json` 和 `qa-1797791819948/browser.json`。最后一个目录中同名 PNG 对应摘要 JSON 的 shots，含首次、浅色、回访、收件前后、未直连、旧版 PDF/SRT、冲突、撤销、长名和容量不足。无真实在线截图。未提交运行目录、图包、UI 原件、生成 HTML、数据库、票据、浏览器配置、依赖缓存、解释器或可执行文件。

本次仅两处新增目录，潜在冲突集中在后续共享 Core 路由、迁移、前端导航与 SUP-042 登记。若停止使用，退出菜单和本地静态进程，保留分支与证据即可。无需重置、清库或覆盖其他工作树。

## 云端 Linux 非视觉接续验证

保留上面的 Windows 封签证据；以下是同一手机分支增量的新验证入口，不替代 Windows 或真机。运行前仍需按 SUP-044 权威与完整 `mobile/assets.manifest.json` 核验，才能用 `check.mjs` / `check-portable.mjs` 做整页验收。没有完整手机视觉时可独立运行下面的真实 Core、菜单、协议测试与 `node mobile/check-authority.mjs`，禁止给视觉入口喂替代图片。

```bash
export CARGO_TARGET_DIR="$PWD/.project-local/build/cargo"
export TMPDIR="$PWD/.project-local/tmp" CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=0
export PYTHONDONTWRITEBYTECODE=1
mkdir -p "$TMPDIR"
export UV_PROJECT_ENVIRONMENT="$PWD/.project-local/build/venv"
uv sync --frozen --no-install-project --group ci
export AAOS_MOBILE_PYTHON="$UV_PROJECT_ENVIRONMENT/bin/python"
npm ci --prefix mobile --ignore-scripts --no-audit --no-fund
cargo test --locked --offline -p archeaxis-api --example mobile
cargo build --locked --offline -p archeaxis-api --example mobile
node --test mobile/check-lifecycle.mjs
node mobile/check-desk.mjs
node mobile/check-protocol.mjs
node mobile/check-authority.mjs
```

若 Cargo 缓存还不完整，先经批准的依赖源执行一次带 `--locked` 的同目标构建，再使用 `--offline`；不要改锁。若没有默认 Playwright Chromium，可将 `AAOS_CHROMIUM_PATH` 指向经验证的绝对二进制路径。Windows 未显式指定时仍使用已安装 Chrome。协议试验只提供测试页及测试专用缓存，真正运行 `exchange.js`、IndexedDB 和 Rust Core，**不包括正式手机界面、生产 Service Worker、PDF 的绘制或宿主**。测试输出仍在独立工作树 `.project-local/`。

- **旧回执核查**：桌面恢复后先用菜单 1 导出当前工作区文件。手机导入后只把旧回执当历史，不删除原件。旧材料条目可导出只包含操作 ID、原工作区和包摘要的核查请求；桌面菜单 8 只读核查，将结果带回手机。明确缺失且原件还在，才可手动创建一条待发草稿；如果确认原操作仍在，不重录，不等于准入。无法连接、核查失败、不同工作区及撤销均不是「缺失」。
- **固定版续段**：桌面菜单 4 输入 `1:64` 导出固定 V1 的第 65 处起后续窗口（冒号后的数字等于已带回的定位数量）。同一位置第一次导出前仍执行原 Core 的原件和语义校验。手机从首段起依次合并，已有重叠必须完全相同；缺前段时提示，不挪到近似位置。历史书签保存的索引不因续段导入改变。
- **选择回件**：明确选择手机候选后菜单 5 可导出桌面实际读回的决定，只带所选候选和范围。手机不改自身书签，显示桌面曾采用此续点，不宣称一直实时同步。错锚、错库、旧授权或回件冲突拒绝。

完整版本、验收边界与真机放行条件见 [Linux 非视觉验证](evidence/p0-linux.md)。


正式版独立权益治理候选：移除移动分发中未使用的三张历史背景，保持七张源清单和四张实际卡片，详见 [MOBILE-RIGHTS-LEDGER.json](MOBILE-RIGHTS-LEDGER.json)。剩余六张运行资产的转授权权利尚未核实，正式仍 HOLD。
