# AAOS 手机伴侣共享资产合同（SUP-044）

2026-12-27 · 状态：SUP-044 Provider 合同不变；手机现行资产及桌面派生呈现候选见下方最新决定。原 12-25 状态保留为历史证据。

- Owner 决定：`OWNER-SIDEGLASS-AUTHORITY-20261225`（`SUP-044`）。
- 唯一 UI 指针：[AAOS-UI-AUTHORITY.json](AAOS-UI-AUTHORITY.json)；视觉源清单：[AAOS-VISUAL-SOURCE-INDEX.json](AAOS-VISUAL-SOURCE-INDEX.json)；品牌：[NAMING_CONTRACT_V2.md](../truth/NAMING_CONTRACT_V2.md#active-vector-brand)。
- 实现：[mobile/authority.mjs](../../mobile/authority.mjs)、[mobile/server.mjs](../../mobile/server.mjs)、[mobile/check-authority.mjs](../../mobile/check-authority.mjs)、[mobile/build-assets-manifest.mjs](../../mobile/build-assets-manifest.mjs)、[mobile/assets.manifest.json](../../mobile/assets.manifest.json)。
- 手机能力和部署边界见 [mobile/README.md](../../mobile/README.md)。

## 最新 Owner 决定（2026-12-27 15:25 北京时间）

`OWNER-MOBILE-FROM-DESKTOP-20261227`：以当前 V14 桌面（正式源码 `3a4a64e6ab35731172a7f186479e258e4db972cc`）为母版反推移动界面，先跑通浏览器/PWA/离线单文件；原生真机延期。15:35 Owner 要求双端持续推进，15:37 明确锁定界面、不再大改；现有布局、导航、材质及品牌为准，仅修可复现的缺陷。手机仅呈现真实可用的本机搜索、收集、原件阅读、续读、笔记、显式文件交接与回件。复杂桌面编辑、专业画布/图谱、课程生成、AI 模型授权、插件运行、诊断不冒充手机已实现；不影响桌面本身。移动使用同品牌、主题和玻璃材质语义，不将桌面多栏硬塞到小屏。15:38–15:41 Owner 进一步指出笔记、灵感、经验、实践记录以及研究成果均须可被真实呈现；这些属于个人知识内容，并不必发明新文件类型或导航菜单。桌面延续既有知识笔记、原创笔记、外部实践计划/文字记录、专题研究成果、人工审查的 AI 经验资产候选。手机使用已有 note/link 收集、搜寻及阅读，表单文案明确“笔记、灵感与经验”；维持既有 note 原字节/哈希及手动桌面确认入库语义。复杂文件仍由桌面处理，不将格式互通登记冒充实际兼容。15:45 Owner 再明确[用户自主工作流](../truth/PRODUCT_IDENTITY_V2.md#owner-user-directed-workflow-20261227)：纯笔记、灵感和经验可独立记录、搜索、回读；不强制创建课件、课程、复习、测验或其他节点。选定的手动交接仍按现有权威和用户确认处理。

12-25 的资产-only 限制仅就 DOT 的移动呈现适配（`mobile/app.css`、`mobile/app.js` 中现有真实操作位置）被本次决定替代；禁止更改 provider、权威 pin、品牌原件、URL、协议、权限及 Core。浏览器验收与真机/生产 Core/Owner 签收独立。最新验证见 [手机 README](../../mobile/README.md#2026-12-27-v14)。

## 2026-12-27 新增权威：手机继承电脑外观材质

Owner 16:58–16:59：不得独立设计手机深蓝等额外风格。液态玻璃 / 经典扁平是仅有两款材质；珍珠白、深邃黑、跟随系统是颜色预设而非第三风格。用户可使用既有外观合同中的本机配色、背景与色调设置。桌面保持现行母版，无新导航或业务权限。经此次同源边界授权，唯一新增固定静态资源 URL 为 `/lake.webp`；原六路仍保，合计七个视觉、16 个固定回环路由。旧 r6 原 byte SHA 拒绝、未知/缺失视觉拒绝、CSP/回环/GET 限制及交接协议/Core 保持不变。

- `lake`：现行批准 desktop `frontend/src/assets/sideglass/approved-lake-orbit.png` 完整无损 WebP，白黑玻璃共用；黑玻璃由现行桌面 paint 函数应用其遮罩，仅一次，无独立手机蓝色配方。
- `sea` / `night`：现行 desktop OpticalLayer 的 classic-flat 白/黑背景，分别从当前 `frontend/src/assets/tide/sea.webp` / `night.webp` 解码 RGB 后无损转码，保完整尺寸与 RGB，不复制历史原 WebP 字节，不引用历史归档；其精确哈希/源路径/像素证据见 [desktop-appearance-assets.json](../../mobile/desktop-appearance-assets.json)。另四个资料类型图不改。
- 当前移动端用已锁 esbuild 把桌面纯配色验证、材质/偏好合同、当前 paint 与真实边框/光影令牌投影到已有 `app.js` / `app.css`，不引入运行时模块路由/依赖。 `node mobile/project-desktop-appearance.mjs --check` 核对生成物与源、3张资产源/成品 hash；`python mobile/check-desktop-appearance-assets.py`（项目 QA 已有 Pillow）再核 3 个图的 RGB 逐字节。旧版 6/15 数量是下文历史合同与回执，当前以 7/16 及新实测为准。
- 手机外观使用同 PC `aaos.ui.theme.v1` / `aaos.ui.appearance.v1` / `aaos.ui.surface.v1` 验证 schema 和独立本机 localStorage，旧手机偏好只读兼容；不写业务 seq、ops、读位或草稿。不是跨端同步。手机高级光学/高级布局参数未接，对应桌面独有能力不冒充。实际浏览器、真机、生产 Core、Owner 审美验收分别记账；任何静态哈希结果不能替代实图。

## 1. 目的与分工（12-25 原合同）

手机 P0 原按 SUP-042 `20261221-tide-liquid-r6` 编写：旧 `server.mjs` 强制校验 r6 归档 `.project-local/archives/frontend-ui/current/index.html`，再从其中抽取 6 张 WebP 和品牌标记。SUP-044 已替代该视觉选型，旧归档与旧 `index.html` 不是现行资产。

| 角色 | 负责 | 不负责 |
| --- | --- | --- |
| DSH（provider 合同） | 权威与共享品牌校验、清单路径/字节数/SHA-256 校验、允许路由表、回环服务与单文件安全属性 | 不设计、不派生、不生成手机视觉画面；不改 `frontend/src` 与 `app.js` / `app.css` / `index.html` 布局 |
| DOT/MUSE（手机视觉） | 依 SUP-044 定稿为手机产出 6 个视觉槽位的实际画面，写入 `mobile/assets/`，用 `mobile/build-assets-manifest.mjs` 哈希并写清单（也可手工按 schema 填） | 不改权威登记、共享品牌、服务代码或权威 pin |

合同只证明“当前 SUP-044 权威 + 清单 + 实际字节”一致且可追溯；**哈希一致不等于画面符合 SUP-044 或通过视觉验收**。视觉、浏览器、真机与 Owner 签收分别取证。旧 SUP-042/r6 历史原件继续保留，但手机服务不再读取它们。

## 2. 启动前权威校验（任何失败都拒绝启动/拒绝生成单文件）

`mobile/server.mjs`（含 `--portable`）在建立任何路由前调用 `buildRoutes`，按下列顺序核验；任一项缺失、过期或未知都会在 stderr 输出 `MOBILE ASSETS UNVERIFIED [<CODE>] <原因>` 并以退出码 1 结束，不监听端口、不输出单文件。

| 检查 | 来源 | 失败码（示例） |
| --- | --- | --- |
| `schema=aaos.ui-authority/v2`、`decision=OWNER-SIDEGLASS-AUTHORITY-20261225`、`supersession=SUP-044`、`version=20261225-sideglass-owner`、`entry=frontend/src/main.tsx` | `docs/current/AAOS-UI-AUTHORITY.json` | `AUTHORITY_NOT_SUP_044`（旧 SUP-042/r6、未知或未来权威均拒绝） |
| 现行选择仍指向该登记：`AAOS-ACTIVE-EXECUTION.json` 的 `ui_design_authority`、所选 `execution_control` 的 `supersession`/`design`，以及 `config/product/UI_CONTRACT_V2.json` 的 `uiDesignAuthority` | 活动执行指针、UI 合同 | `AUTHORITY_ROUTING_MISMATCH` |
| 视觉源清单 SHA-256 = `81d2559d5fa945bd900f3bdacbf8171e2eec9aaa261f9c0f4e0617cf3a9f70a5`；`schema=aaos.visual-source-index/v1`、`decision=SUP-044`、基线 `c367786f73b24e6843622601f8d027109e6ae30d`；`approved_wallpaper`/`silver_brand.app_icon` 与权威登记一致 | `docs/current/AAOS-VISUAL-SOURCE-INDEX.json` | `SOURCE_INDEX_MISMATCH` |
| 唯一批准底图 `frontend/src/assets/sideglass/approved-lake-orbit.png`：1,753,871 字节、SHA-256 `a615326cff4079b902fa5a15a07ceae505acc9bc8946e6e4c955b155b2c4e778`、PNG 1672×941 | 权威 `visual_input` | `VISUAL_INPUT_MISMATCH` |
| 共享应用图标 `src-tauri/icons/icon.png`，667,368 字节、SHA-256 `8e2a2f8122446c63d8d81a0924d5c1d6f7aca84e13bc61fb9e358515bc132480`，采用 [Owner 银色玻璃图标及旧版追溯关系](../truth/NAMING_CONTRACT_V2.md#active-vector-brand) | 权威 `silver_brand.app_icon` + 清单 `brand` | `BRAND_MISMATCH` |
| 清单固定 schema/合同路径、`authority` pin 与现行权威完全一致 | `mobile/assets.manifest.json` | `MANIFEST_SCHEMA_INVALID` / `MANIFEST_AUTHORITY_MISMATCH` |
| 清单 `brand` 必须等于上述共享应用图标；文件字节与哈希再核 | 清单 `brand` | `MANIFEST_BRAND_MISMATCH` |
| `visuals` 中每个条目的 `key`/`url`/`media_type`/`path`/`bytes`/`sha256`，文件字节数、SHA-256、RIFF/WEBP 标记，且不是已退役 r6/tide 原字节 | 清单 `visuals` | `MANIFEST_VISUAL_INVALID` / `MANIFEST_VISUAL_PATH_INVALID` / `MANIFEST_VISUAL_MISSING` / `MANIFEST_VISUAL_SIZE_MISMATCH` / `MANIFEST_VISUAL_HASH_MISMATCH` / `MANIFEST_VISUAL_RETIRED` / `MANIFEST_VISUAL_FORMAT_INVALID` |
| 7 个必需槽位全部存在 | 清单 `visuals` | `MOBILE_VISUALS_PENDING`（列出缺失槽位） |

路径硬规则：一律为相对设计根的 POSIX 路径，禁止绝对路径、反斜杠、盘符、空段、`.`、`..`、控制字符；`mobile/assets/` 下的视觉经 `realpath` 复核，符号链接不得指向该目录之外。手机视觉不得引用 `frontend/src/assets/...`、旧 r6 归档、旧 `index.html` 或 `.project-local/` 内文件；旧 r6/tide 路径即使字节哈希有效也会被拒绝。`authority.mjs` 另以精确 SHA-256 拒绝 6 张已退役 SUP-042/r6 原字节（含只在旧 r6 归档中的 `wave.webp`），因此把旧 r6/tide 图复制进 `mobile/assets/` 并重算哈希同样会得到 `MANIFEST_VISUAL_RETIRED`，不会被视为现行手机视觉。

`AAOS_DESIGN_ROOT` 默认是本 `mobile/` 所属仓库根目录（`join(here,'..')`）；可指向另一个同时满足上述 pin 与清单的检出，但权威、品牌、清单与视觉都从该同一设计根读取。

## 3. 清单结构与所有权

`mobile/assets.manifest.json` 由 DOT/MUSE 负责（推荐用 `mobile/build-assets-manifest.mjs` 从 `mobile/assets/*.webp` 自动生成；也可按下列 schema 手工填写）：

```json
{
  "schema": "aaos.mobile-assets/v1",
  "contract": "docs/current/AAOS-MOBILE-ASSET-CONTRACT.md",
  "authority": {
    "registry": "docs/current/AAOS-UI-AUTHORITY.json",
    "decision": "OWNER-SIDEGLASS-AUTHORITY-20261225",
    "supersession": "SUP-044",
    "version": "20261225-sideglass-owner"
  },
  "brand": {
    "url": "/brand-icon.png",
    "path": "src-tauri/icons/icon.png",
    "bytes": 667368,
    "sha256": "8e2a2f8122446c63d8d81a0924d5c1d6f7aca84e13bc61fb9e358515bc132480",
    "media_type": "image/png",
    "render": {
      "url": "/brand-glass.png",
      "path": "frontend/src/assets/brand/AAOS-Lockup.png",
      "bytes": 1619139,
      "sha256": "605334d1398f3224aa84f696ed606d84fd562be680fd83b5f84b8bf561a85e3f",
      "media_type": "image/png"
    }
  },
  "visuals": [
    {
      "key": "sea",
      "url": "/sea.webp",
      "path": "mobile/assets/sea.webp",
      "bytes": 123456,
      "sha256": "<64 位小写十六进制>",
      "media_type": "image/webp"
    }
  ]
}
```

- `brand` 与 `authority` 是共享 pin，由 DSH 维护；DOT/MUSE 不修改。`owner`、`note` 等附加字段仅说明用途，不参与判断。`build-assets-manifest.mjs` 从当前 SUP-044 权威重新派生 `authority`/`brand`，并保留已有 `owner`/`note`。
- `visuals` 12-25 原始值为 `[]`（6 个槽位全部缺失）。按 12-27 决定，现行清单必须恰好包含下表的 7 个视觉 `key`，不得重复或新增未知 key；缺任一槽位即 `MOBILE_VISUALS_PENDING`，不会降级服务。
- 每个手机视觉文件必须是 `mobile/assets/` 下的真实 WebP；`bytes` 与 `sha256` 必须按最终文件重算。推荐把 7 张图放到固定平铺路径 `mobile/assets/{lake,sea,night,arch,wave,leaf,city}.webp` 后运行 `node mobile/build-assets-manifest.mjs`（一次性重算并写入；`--check` 只核这组平铺路径）。若使用子目录或其它文件名，请按 schema 手工填写 `path`（仍须在 `mobile/assets/` 下），再用 `node mobile/check-authority.mjs` 复核；helper 不识别自定义路径。不要先写清单再改文件。

### 固定 URL 槽位（现有手机界面请求映射，不新增 URL）

| key | 服务 URL | 现有界面用途 | 字节归属 |
| --- | --- | --- | --- |
| `lake` | `/lake.webp` | 玻璃主题沿用桌面批准底图 | 桌面同源投影 |
| `sea` | `/sea.webp` | `app.css` 浅色主题首页 hero 背景 | DOT/MUSE |
| `night` | `/night.webp` | `app.css` 深色主题首页 hero 背景 | DOT/MUSE |
| `arch` | `/arch.webp` | `app.js` PDF 行/卡片插图 | DOT/MUSE |
| `wave` | `/wave.webp` | `app.js` 字幕行/卡片插图 | DOT/MUSE |
| `leaf` | `/leaf.webp` | `app.js` 说明行/卡片插图 | DOT/MUSE |
| `city` | `/city.webp` | `app.js` 链接行/卡片插图 | DOT/MUSE |
| `brand` | `/brand-icon.png` | 桌面与移动端共享的银色玻璃应用图标 | Provider（SUP-044 共享） |
| `brand.render` | `/brand-glass.png` | 顶栏亮暗共用双语原图，来源见[资产清单](AAOS-UI-ASSET-MANIFEST-20261007.json) | Provider（SUP-044 共享） |

现行七个视觉槽位使用固定 URL。`lake`、`sea`、`night` 按 12-27 桌面派生合同核对解码像素，另四项保留独立来源记录。手机服务仅提供清单内的派生文件。批准底图本身仍是 SUP-044 校验输入。

## 4. 服务面与保留的安全属性

完整清单通过后，`server.mjs` 只注册 15 条路由，含 `/`、`/app.css`、`/app.webmanifest`、`/app.js`、`/exchange.js`、`/sw.js`、`/pdf.mjs`、`/pdf.worker.mjs`、`/NOTICE.txt`、`/brand-icon.png`、`/brand-glass.png` 与 4 个实际卡片视觉 URL（arch、wave、leaf、city）。三张已禁用背景不分发、不缓存、不内嵌，仍保留七张内部来源记录。不挂载仓库、文档或 lab 目录。

- 只监听 `127.0.0.1`；仅接受 `GET`；`Host` 只允许 `localhost:<port>` 与 `127.0.0.1:<port>`；其它路径、查询串、方法、Host 一律 404 空响应。
- 响应头保持 `Content-Type`、`Cache-Control: no-cache`、`X-Content-Type-Options: nosniff`、既有 CSP（`default-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; worker-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'`）、`Referrer-Policy: no-referrer`。
- `sw.js` 的版本 `aaos-mobile-v1` 仍由全部已核路由字节的 SHA-256 前 16 位替换；`sw.js` 缓存表与可服务 app 资源集合一致（`check-authority.mjs` 静态核对）。
- `--portable` 仍由 `portable.mjs` 将 brand、7 张视觉、`app.js`/`exchange.js`、PDF.js 内联为单个 HTML；清单不完整时同样在生成前失败退出。
- 不新增账号、网络请求、上传、真实模型或真实库写入。

## 5. DOT/MUSE 交接步骤

1. 读 [SUP-044 决定](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-sideglass-authority-20261225) 与 [sideglass intake](../../workspace/intake/20261225-sideglass-authority/README.md)，按 12-27 同源决定核对 7 个视觉槽位，共享应用图标保持不变。
2. 将 7 张真实 WebP 成品写入 `mobile/assets/<key>.webp`（`lake,sea,night,arch,wave,leaf,city`；固定 URL 不变）。不要复制旧 r6/tide 图；旧原字节会被 `MANIFEST_VISUAL_RETIRED` 拒绝。
3. 运行一步命令（只读取上述 7 个文件并计算 `key/url/path/bytes/sha256/media_type`；不生成、不选择、不复制画面）：

   ```powershell
   node mobile/build-assets-manifest.mjs
   ```

   成功时输出 `mobile assets manifest: READY — wrote mobile/assets.manifest.json`、7 行 `key/path/bytes/sha256`、`verified: 7/7 visuals resolve…` 和 `SUMMARY {"ok":true,"state":"READY","written":true,…}`。无资产/缺任一/非 WebP/旧 r6 原字节时退出 1，且不写半份清单。想先只核不写：`node mobile/build-assets-manifest.mjs --check`；12-25 原状态返回 1 与 `PENDING_DOT_MUSE`；当前以实际校验输出为准。
4. 运行 `node mobile/check-authority.mjs`：应显示当前权威接受、清单 7/7 就绪、全部 25 个用例 PASS，`SUMMARY` 的 `state` 为 `DOT_MUSE_VISUALS_PRESENT`；若仍显示 `PENDING_DOT_MUSE`，说明清单未完整。
5. 之后才能运行整页与单文件验收：`node mobile/check.mjs`、`node mobile/check-portable.mjs`，并在真机/宿主另验。整页通过仍不等同真机、视觉或 Owner 签收。
6. 若 SUP-044 权威字段更新（新决定/版本/哈希/入口）：这是受控变更，必须复核并同步更新 `mobile/authority.mjs` 的 `EXPECTED`、清单 `authority` pin 与本文件；否则服务按设计拒绝启动。

## 6. 历史状态与验证（2026-12-25，原始真实读数）

| 检查 | 结果 |
| --- | --- |
| 现行 SUP-044 权威（decision/supersession/visual_input+brand 哈希） | PASS（`node mobile/check-authority.mjs`） |
| 共享品牌经权威与清单双重校验 | PASS |
| DOT/MUSE 手机视觉 6 槽位 | **PENDING 0/6**（`mobile/assets.manifest.json` 的 `visuals=[]`，尚无 `mobile/assets/` 成品） |
| `node mobile/build-assets-manifest.mjs --check` | 退出码 1，`PENDING_DOT_MUSE` 列出 6 个缺失文件；清单字节未变；写入模式同样拒绝写半份清单 |
| `node mobile/server.mjs` | 退出码 1：`MOBILE ASSETS UNVERIFIED [MOBILE_VISUALS_PENDING]`（预期 fail-closed，不启动、不回退 r6） |
| `node mobile/server.mjs --portable` | 退出码 1：同上（不生成单文件） |
| 完整夹具（隔离合成 WebP） | PASS：15 路由、brand+6 视觉哈希、CSP/Host/GET/未知路径 404、portable 内联冒烟 |
| 负例 | PASS：缺清单、缺资产、坏 SHA/字节数、非 WebP、未知槽位、旧 r6/未知权威、路由漂移、旧 r6/tide 路径、`..` 穿越、旧 r6/tide 原字节复制进 `mobile/assets/`（`MANIFEST_VISUAL_RETIRED`） |
| DOT 清单 helper | PASS（隔离夹具）：`--check` 拒绝陈旧清单、写入重建与手工清单等价、`--check` 变 READY、`buildRoutes` 接受；缺资产/旧 r6 字节/非 WebP 均退出 1 且清单字节不变 |
| `node --test mobile/check-lifecycle.mjs` | 15/15 PASS（含 DOT 协议新用例：SRT 内容/空格/BOM/空字幕、PDF 路径、窗口顺序与总数） |
| `node mobile/check-protocol.mjs` | PASS（真实 Core+Chromium：5001 条长 SRT 窗口、跳段拒绝、BOM/空字幕保留原序号、撤销后离线冷启） |
| `node mobile/check-desk.mjs` | PASS（真实隔离 Core 菜单；协议补丁未改 Core） |
| `node mobile/check.mjs` / `check-portable.mjs` | **BLOCKED**：在清单补齐前因 `MOBILE_VISUALS_PENDING` 拒绝启动，不能算通过 |
| 浏览器视觉、真实离线单文件、真机、宿主、系统分享、Owner 签收 | **NOT_VERIFIED**；真机可执行清单见 [B07 真机验收 handoff](AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#b07)（本轮未执行，需授权设备） |

证据在 `.project-local/runs/b07-mobile-sup044-20261225/`（上一轮合同）与 `.project-local/runs/b07-task11-mobile-protocol-20261225/`（本轮协议+helper）：`check-authority.log`、`check-authority-result.json`、`red-lifecycle.log`、`green-lifecycle.log`、`red-protocol.log`、`green-protocol.log`、`helper-real-check.log`、`helper-real-write.log`、`server-pending.log`、`exits.txt` 等（本机忽略目录，不随 Git 上传）。

复现：

```powershell
node mobile/check-authority.mjs
node mobile/check-authority.mjs --fixtures .project-local/runs/b07-task11-mobile-protocol-20261225/fixtures --out .project-local/runs/b07-task11-mobile-protocol-20261225/check-authority-result.json
node mobile/build-assets-manifest.mjs --check   # 当前应退出 1：PENDING_DOT_MUSE；补齐 6 张 WebP 后先跑写入模式
node mobile/build-assets-manifest.mjs           # 当前应退出 1 且不改清单；有 6 张真实 WebP 后写 READY 清单
node mobile/server.mjs                  # 当前应退出 1（MOBILE_VISUALS_PENDING）
node mobile/server.mjs --portable       # 当前应退出 1（同上）
node --test mobile/check-lifecycle.mjs
node mobile/check-protocol.mjs          # 需真实 Core 二进制与 Chromium，见 mobile/README.md
```


### 独立正式版候选：移动端许可载荷（非 BETA 合流或正式放行）

`/NOTICE.txt` 是哈希固定且离线缓存的固定路由；单HTML与PWA读取完全同字节声明，设置→外观→软件许可与第三方声明可见。未分发的独立WASM、字体、CMaps和ICC，以及开发工具，不作为移动端实际载荷。已知嵌入库的完整许可文本随声明携带。独立生成器修订和资产权利仍待确认，正式发布状态保持 HOLD。原生真机与实际Core资格不因此改变。


正式版权益最小化候选：历史 lake、sea、night 仍属内部来源权威/哈希审计，运行无引用或回退路径，移动产物禁止分发；CSS/JS不得重新引入其资源路径。共 15 路由/14 缓存，四张卡片、两张品牌及 NOTICE 保留。剩余六张图的权利链仍未核实，应以 [MOBILE-RIGHTS-LEDGER.json](../../mobile/MOBILE-RIGHTS-LEDGER.json) 逐项确认；此变更没有修改 BETA、桌面、源图片或许可证。
