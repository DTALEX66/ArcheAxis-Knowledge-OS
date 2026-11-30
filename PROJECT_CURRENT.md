# AAOS 当前状态与执行入口

正式前端采用融合 AionUi、DeepTutor 与 OpenMAIC 的工作区，支持统一暗黑和纯白。标题栏采用 Owner 指定的最新版横版矢量标志。[融合工作台双主题实图](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#current-workbench-two-themes) · [新版 Windows 原生实图和读取](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#current-native-workbench-pin) · [融合工作区实现](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#fusion-workspace-production-entry) · [品牌源](docs/truth/NAMING_CONTRACT_V2.md#active-vector-brand)

Windows `0.1.00` 最新本地单文件安装器为 `145068f3 / 75688139`。实测清装、17,879 个运行文件、卸载保留资料和重装冷读，同一安装内验证 OpenMAIC 提供方停用与恢复。从 `0.6.14` 升级再回退后，两个文档版本、原件、备份和旧程序树均已核对。安装后应用 `147c64d5` 宿主更新，实测反链翻到第二页后仍可打开第一页来源 v2，回退保全工作库。[最新单 EXE](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-t3-7568-setup) · [跨版本回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-t3-7568-cross-version) · [反链分页更新](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j3-backlink-page-source-retention) · [安装态反链与回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j3-backlink-installed-v2-after-v3) · [VIKI 与本机入口复核](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#viki-live-authority-and-host-bindings)

原合一安装器可用一次离线增量更新到 `71c8708d`，包含互通适配器、语音依赖和视频帧时间修复。已经在隔离 Windows 上应用、逐项核对、验证视频时间回读并回退。[当前合并增量与回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-direct-video-timing)

前一 `5f641806 / 7f921a88` 桌面增量已实测 Canvas 打开同批绑定的 Markdown v1，即使同一篇已保存 v2。HTTP 冷开和导出核对五个原件，回退保全工作库。该增量也包含反链累计截断提示。[前一离线更新](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j3-canvas-fixed-member-installed) · [Canvas 批次关系](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j3-canvas-fixed-member-core) · [反链覆盖提示](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j3-backlinks-partial-coverage)

现行单 EXE 可一次更新到 `098f100f / 7da8c179`。隔离 Windows 实装冷开读取 Canvas 同批 PNG 原件、固定 v1 块和真实 DBpedia 五通道历史回执，两轮回退均保全工作库。同版本实物在 60 Hz 物理机私有桌面测得账本约 60 FPS，首行 40.3 ms。32 Hz 沙盒的安装态评分为 28.15 FPS，100%、150% 和混合双屏基线待核。[当前离线更新与实装](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j2-j3-installed-canvas-dbpedia-update) · [60 Hz 实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j6-ledger-physical-60hz-098f)

同候选 Core 已验证 Obsidian 1.13.7 编辑后回导固定 Canvas，以及 AFFiNE 的官方 BlockSuite 归档读写和重新打包后冷读。[两项往返回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j3-external-canvas-affine-7da8)

本期补验了 EML 编辑前后两份便携快照、Obsidian 原生块转引往返和同一 MCP 会话在 Core 中断后的只读恢复。[三个业务回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j1-j3-j5-eml-transclusion-mcp-7da8)

独立后端整包和核心业务已有实测，V3 总体仍为 `PARTIAL`。现行单 EXE 可一次离线更新至 `d10a393a / 9462b1c7`。隔离实装冷开读回 DOCX 两处正文图片位置和原包内图片摘要，回退保全试验库。沿用同一宿主的 Core 中断提示和 `303c645d` 的 XLSX、Obsidian 已验路径。[当前离线更新与实装](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j1-installed-docx-body-pictures) · [断线恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j6-installed-core-exit-d10a) · [XLSX 与 Obsidian](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#v3-xlsx-cached-and-obsidian-native) · [剩余验收](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#v3-closure-current-scope-readback)

公开源码候选 `2f41165b` 通过了 2,706 个前端测试、凭证扫描、Worker 和合同作业。两项 Windows 打包返回同一个 Cargo 输出路径，已按云端实测形态补正，后继 CI 另行核验。[精确提交 CI 与修复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#v3-ci-desktop-focused-repairs)

37 项互通已逐项绑定回 v3 原包的 3 项核心、5 项默认、25 项可选、4 项未来分层。具体操作方向仍以已承诺的路径和实测为准。[互通分层与原件](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#v3-interop-source-tier-binding)

正式离线增量 `79137eb8 / 7da8c179` 已在隔离 Windows 验证安装、工作台窄视口、无障碍自动扫描与回退。导航键盘操作已在本机 125% 私有桌面单独实测，标准显示缩放和读屏仍待验。[本轮宿主与实装](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j6-fusion-keyboard-a11y-current)

可下载合一安装器 `f102b78b / 6137221d` 对应的新桌面离线更新为 10.65 MiB，实装一次到达 `ccc515e8 / a0c0f060`。BookStack 标签选版回送、重导冷开及程序回退已通过，回退后工作区字节一致。MCP 提交后丢失回复也已用重开的正式客户端读回唯一原回执。[新桌面更新与实装](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#desktop-compact-update-bookstack) · [MCP 冷开恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#mcp-lost-receipt-cold-recovery-5d799)

`ccc515e8 / a0c0f060` 原生实装已冷开并导出固定 v1 画布，AI 任务页读取恢复后真实回答及其固定知识版本。相同后端组件通过三类真实公开检索、材料比较、工程接纳和冷开导出。T3 按标题关联学习项已进入生产前端构建。[原生画布与 AI 任务](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#a0c0-installed-native-canvas-x8) · [公开研究](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#a0c0-public-testing-effect-research) · [T3 选择入口](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#t3-existing-learning-item-chooser)

T3 已在原生窗口清除、冷开、按标题重新关联学习项并保存，其生产前端随后进入新宿主。整包与回退来源已完成保留复核。Zotero 固定 v4 的 CSL 离线更新也已实测重导冷开和回退。独立恢复库只修复失败的 DOCX，保留成功成员与原失败记录。[T3 原生实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#t3-bound-native-choice-and-reopen) · [整包保留复核](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#t3-final-installer-retention) · [Zotero 更新](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#zotero-fixed-bibliography-installed) · [多格式批次修复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#j1-recovered-selected-member-repair)

`a0c0f060` 的正式备份恢复及单独修复 DOCX 已补 Windows 实装。思源和 Zotero 合为一次更新，思源固定 v2 和 PNG 原件通过实际回送，双成员回退通过。32 Hz 来宾用同一真实滚轮负载测得账本 24.28 FPS、普通列表 27.17 FPS，账本首帧 280.7 ms。[J1 安装恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#a0c0-installed-j1-selected-recovery) · [思源与 Zotero 联合更新](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#siyuan-zotero-installed-joint-update) · [账本同输入对照](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-ledger-matched-os-control)

该安装态应用 Joplin 单文件增量后，可在已有 v3 时只导出选定的 v2，重导冷开保留原笔记本和附件。回退还原前一清单及适配器。[Joplin 选版与回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-joplin-selected-version)

在 `c3b2fcba` 安装态，120 页样本的 25 次 PDF 翻页均低于 300 ms。真实本地 Core 已读完 1 万条工程样本，正式恢复后拒绝旧游标并能重新翻页。正式知识库页已接通原生账本，1 万条试验库的首条可见行耗时 79.8–85.6 ms，历史版本打开准确，滚动测试仍低于 30 FPS。[PDF 实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-native-pdf-page-turn) · [知识分页](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#core-knowledge-ledger-pagination) · [原生账本结果](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#native-ledger-page02-performance)

在同一 `abd6859b` 安装环境，普通滚动对照达到 32 FPS，账本为 28.20 FPS。`c3b2fcba` 安装态的 WAV 样本显式启用逐词对齐后，四条原文时间引用均通过独立恢复。[滚动对照](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#native-ledger-matched-scroll-control) · [WAV 逐词对齐](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-wav-word-timing-restore)

Logseq 官方 Files→DB 导出的真实 Build EDN 冷读保留日志日期与固定块、资产节点关系。Windows 安装态应用单文件增量后，随包命令可保存经摘要核对的 PNG，冷开后仍能读回原件。官方原始迁移仍报告缺失目标和资源。[原生迁移](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#logseq-native-files-to-db) · [PNG 原件安装态验收](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#logseq-db-migrated-png-source)

Trilium 的普通导入入口可读取官方演示笔记及原位 PDF。合并候选的 Windows 安装态冷开可读固定关系和原件，原 ZIP 可完整回送。[Trilium 正文与原件](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#trilium-native-included-pdf) · [同候选安装证据](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#unified-installed-candidate-4648)

DeepTutor 正式接口已使用同一校验后的 release Core 通过一次真实本地出题、原文核定、正式评分和冷读。Windows 合并候选使用相同 Core 与受测 Worker 字节。原模型回包和严格题目校验保留。[实时模型结果](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#deeptutor-completed-json-fence)

合并版本 `46483f98` 由现有安装器加 12 文件增量与固定原生宿主组成。隔离 Windows 实测升级前资料读回、保存 v2、Trilium 及回退。真实系统滚轮在 1 万条样本的计分为 24.08 FPS，30 FPS 仍未达标。[安装组合与 OS 滚轮](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#unified-installed-candidate-4648)

同一宿主在本机隔离桌面的 CDP 输入诊断中，系统与随包固定 WebView2 分别达到 59.45 和 60.00 FPS。隔离安装态的原生滚轮样式对照未提速，保留当前样式。[环境及样式对照](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#ledger-same-host-environment-and-containment)

OpenMAIC 真实发布组件已验证停用后保留既有场景和作答，冷开仍停用，恢复启用后可再生成。组合 `46483f98` 应用 Roam 单文件增量到 `97df3835`，已在隔离 Windows 通过固定 v2 的块引用回送、重导冷读和增量回退。[提供方启停](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-provider-withdraw-reenable) · [Roam 安装态块引用回送](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#roam-selected-native-block-reference)

`97df3835` 的正式云端接口用离线传输验证失败记录、普通保存、重新授权恢复与冷读。三类公开检索沿用实际联网的安装回执及当前组件对照。[云端接口和三路检索](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#cloud-offline-recovery-97df-and-research-binding)

真实 release Core 已验证 Docmost 同名图片按页面固定、Anytype 单选属性按选定版本回送。WebVTT 的提示标识和布局设置已可读回，保留既有时间锚。[互通实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#native-docmost-attachments-and-anyblock-choice) · [字幕实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#webvtt-cue-source-metadata)

五成员增量在隔离 Windows 将 `97df3835` 更新到 `0859d210`。三项安装态业务和回退分别通过，包装器未读出三个外层子进程退出码，原始汇总保持部分通过。[增量及安装态](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#offline-five-member-0859)

`0859d210` 安装态已实测微软拼音数字键选字和默认 UIA 关闭命令窗口。汉字显示和输入事件已证实，可信组合结束待证。[真实原生操作](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-pinyin-candidate-uia-0859)

隔离 Windows 实测从原安装基础一次更新到 `0859d210`，再仅更新 Core 到 `7fa99b36`。正式 Vault 恢复 CommonMark 围栏误判导致漏掉的两个固定链接，冷读与两层回退通过。Obsidian 1.13.7 的新旧属性分立与版本回送也已通过。[累计更新与安装回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-direct-cumulative-commonmark-7fa9) · [属性往返](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#obsidian-property-aliases-1-13-7)

隔离 Windows 的 `b6d84ce3` 已验证 Zotero 固定条目文件关联、Notion `2026-03-11` 响应离线导入与分页关系，以及 WebVTT 六种命名引用的正文解码。四成员回退通过。账本独立合成层的短测为 27.25 FPS，正式性能验收仍待通过。[三项安装态与回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-notion-zotero-webvtt-b6d8) · [滚动对照](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#ledger-scroll-layer-promotion)

真实 Core 已通过 PDF 页行结构化研究引文的保存、导出和独立恢复。Wiki.js 官方图库在本地 Core 上支持选版回送一个已保全的同目录 PNG 并重导冷读。隔离安装组合 `542f3c16` 已通过 Tana 固定选项回送、重导冷读及单文件增量回退。[PDF 页行引文](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#pdf-research-line-citation) · [Wiki.js 图库](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#wikijs-native-gallery-return) · [Tana 固定选项安装态](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#tana-selected-fixed-option-tif21)

隔离 Windows 安装组合 `ee539edb` 已通过 PDF 页行引文、Wiki.js 图库冷读和两成员增量回退。新 `0.1.00` 宿主用内嵌的融合工作区和 Owner 的新版矢量，冷开已保存的研究 v2 并实际显示 PDF 第 2 页。[业务实装与回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#pdf-wikijs-ee539-installed) · [新版宿主实图及读回](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#fused-ee539-embedded-host)

新宿主 `f102b78b` 使用内嵌资源打开跨库导入的 OpenMAIC 降级场景，显示具体原因并保留图形原文，固定原材料缺失时给出反馈。AFFiNE 选版增量 `2f2aaaa7` 已在 `ec7921e9` 合一安装器上通过实际回送、冷读和回退。账本正式滚轮仍为 24.08 FPS，低于 30 FPS。[OpenMAIC 跨库及内嵌实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-portable-embedded-fallback) · [AFFiNE 互通实装](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-affine-marked-2f2a) · [来宾显示时序](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#ledger-dwm-cadence)

保留安装器可用一个累计后端更新到 `ee539edb`，再用双文件更新到 `6137221d`。新后端更新已在影子目录实测一次应用和回退。OneNote 经 `6137221d` 实装命令及真实 Tika 保留原先被拒绝的 64 段正文与三个标记，冷读后原节文件逐字节导出。原生研究保存的引用冷开后仍可回到同一段落。[累计更新](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#direct-backend-ee539) · [双文件更新](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#direct-compatibility-backend-6137) · [OneNote 实装](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#onenote-empty-embedded-markers)

原创画布已在原生页面 21 验证导出已保存版本的 JSON Canvas、正式重导和独立冷读。新 Core 与 Outline 换图适配器另有 `6137221d → 4cfad125` 双成员更新，隔离应用和回退已完成。外部实践恢复后可重放旧计划并拒绝同 ID 的内容冲突，显式新调整可冷开读回。[原创画布](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#aaos-authored-json-canvas-export-gap) · [Outline 和双成员更新](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#outline-selected-archived-png) · [实践恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#x7-practice-restore-replay-6137)

隔离 Windows 已实装 `ccc515e8 / 5d799829` 组合，包含新画布、Outline 及 AppFlowy 恢复。AppFlowy 实测固定版本恢复及重导冷读，卸载保留资料和重装冷读通过，新的 EXE 在临时来宾内使用。隔离 Windows 的显示模式与 DWM 均为 32 Hz，账本 30 FPS 门禁保留原评分。[合一实装](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-canvas-appflowy-transient-setup) · [显示环境](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#ledger-workspace-display-mode-1201)

恢复库签发后继知识授权后，真实本地模型一次回答命中两项冻结标准，冷开保留回答和四条业务链的历史。H5P 撤回后冷开不再签发该次续做选项，另一独立观察仍可恢复。[真实本地回答](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#x8-restored-successor-live-answer-4cfad) · [H5P 撤回](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#h5p-observation-withdrawn-cold-resume)

隔离 Windows 的 f956 组合已验证官方 JSON Canvas 的原生编辑、导出、重导和同一工作区冷开。ENEX 在该组合完成固定附件关系、批注回送、重导和冷开。[画布实装回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-native-canvas-warm-cold-f956) · [ENEX 实装回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-enex-fixed-attachment-graph)

合一安装器在断网 Windows 沙盒以随包 WebView2 验证 X8。研究的历史引用、当前知识、绑定课时、练习反馈和此前真实本地模型的回答在原生冷开后保持一致。[实装原生冷开](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-installed-x8-native-and-yuque) · [真实本地推理及恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-x8-runtime-bridge)

同一合一安装器已实测从旧构建原位升级，卸载时保留升级后的工作区，重装旧版后可独立恢复旧备份。[实装升级与回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-final-direct-upgrade)

同哈希后端实测 HTML 提供方升降、拒绝未知协议主版本和固定产物冷读。[提供方版本与失败保全](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-html-provider-version-hello)

同哈希后端组件实测 DeepTutor 出题执行中取消，冷开后原请求保留未知结果且不重复派发，普通文档仍可读。Capacities 指定版本的单段富文本属性已通过实装回送与重导。[出题取消冷读](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-deeptutor-question-cancel-reopen) · [Capacities 实装属性回送](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#capacities-selected-richtext-property)

同一 Windows 合一安装器实测 MHTML 中文正文固定定位及 TAR 成员原件，经正式备份恢复仍可导出。真实窗口缩至 640×480 CSS 视口再恢复，Windows UI Automation 可读取全局命令的控件名称。[实装格式恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-installed-mhtml-tar-restore) · [真实窗口及 UIA](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-native-viewport-uia)

同一安装器通过旧 XLS、DOC、PPT 和 SRT/VTT 的正式备份恢复。DOC、PPT 使用已登记的独立外部引擎。语音运行依赖已修复并实测三种格式，WAV 样本第四段越界被明确保留为未定位。Logseq DB 固定版本关系通过随包回送、重导以及官方 CLI 读回。[旧 Office 与字幕](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-legacy-office-timed-subtitles) · [语音转写与损失](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-native-asr-crt) · [Logseq DB 关系回送](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#logseq-db-selected-native-relation)

同一合一安装器已实测外部实践冷开续做。H5P 恢复原选项后的一次核对已发出真实作答事件，新作答可作为独立观察保存并和旧作答一同冷读。Tana 指定版本的勾选状态经随包入口回送和重导。后续 Bear 单文件增量也通过实装、指定版本回送、重导与原位回退。[实装练习与 H5P](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-x7-h5p-resume) · [Tana 文件往返](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#tana-selected-checklist-tif21) · [Bear 实装文件往返](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#bear-selected-textpack-version)

Obsidian 公开样本在同候选原生资料页通过标签排序、层级和平面切换、父子筛选，冷开后两份固定文档、原件及导出相同。[标签面板验收](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-obsidian-tags-native)

同一后端实物对一份中英图像分别实际运行 Tesseract 与 RapidOCR，冷开保留两套转换结果。语雀指定版本的普通段落回送已通过离线增量安装、冷开重导和回退。[OCR 提供方替换](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-f8b5-ocr-provider-switch) · [语雀实装与回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#integrated-installed-x8-native-and-yuque)

外部研究在同一 Windows 候选取得百科、社区和科研三类真实结果。Wikipedia 连接超时后由 DBpedia 回退，独立恢复后仍可读回六份原件、固定引用和三条原文链接，重复选取未新增来源。[三路实装与恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-three-family-research-gateway-restore) · [受控超时回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-dbpedia-proxy-fallback)

Owner 确认的纠错、真实复测和独立样本已在当前 Windows 候选经正式备份及独立恢复冷开读回。恢复前的复测授权被正式接口拒绝。[安装态纠错恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-owner-retest-restore)

T3 便携文档包在 `eb68c31f` 的断网隔离安装应用 `f697f43a` 累计增量后通过实测。卸载模板的工作区仍可导入已有练习，正式备份恢复可读回原版与后续编辑版。[实装与恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-portable-template-history) · [Core 回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#portable-template-core-rollback)

Logseq DB 在断网 Windows 实装中可按指定版本导回块文字，重导文件与官方 CLI 的读回一致。来源已有 v3 时，研究笔记冷开仍指向同一 v2 块。[安装态往返与研究引用](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-logseq-db-fixed-research-return)

正式离线维护命令已在 Windows 实装上应用现有两层增量并逆序回退。原运行清单和九个受影响文件均回到原状态，工作区摘要一致，旧 Core 能读回原笔记。[实装更新与回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#offline-update-maintenance-installed) · [维护命令](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#68-apply-or-roll-back-an-offline-backend-update)

ODS 的重复行和合并单元格按原生坐标定位。实际 Core 转换、冷开及 Markdown 导出均验证了更正后的单元格引用，并保留原 ODS 字节。[ODS 坐标与引用实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#ods-native-grid-locator)

EML 阅读按 MIME 区分正文、备用表示和转发附件。实际 Core 验证主邮件的普通附件独立导入，冷开读回准确的正文锚点及完整邮件。[EML 正文与附件实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#eml-native-body-role)

ODS 和 EML 修复已通过同一 `0.1.00 eb68c31f` 隔离安装的增量验收。冷开后读回原件与固定定位，回退新增解析文件后试验库摘要一致。[增量及实装回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-ods-eml-worker-update)

同一 Windows 候选已通过混合文件夹批次续做和独立备份恢复。重启后只续做先前待上传的 EML，恢复后读回三份原件、失败状态、文档版本和引用。[批次验收与备份](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-mixed-folder-continuation-restore)

Confluence 3.2 的指定普通正文已在 Windows 安装态回送。已有 AAOS v3 时仍可导出 v2，重新导入可读回正文及原有页面关系。[Confluence 实装回送](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-confluence-selected-page-return)

飞书 Docx v1 已可从指定 AAOS 版本生成本地块更新请求。Windows 实装核对了原链接、颜色、多段文本以及离线应用后的重导。[飞书块更新验收](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-feishu-selected-block-update)

同一知识修订已由正式 MCP 与 Windows 原生学习工作区消费，并通过冷启动读回。云端专业接口完成了离线传输故障、重复请求和新确认恢复的实际 Core 验证。[MCP 消费与回读](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#mcp-consumed-same-x8-revision) · [原生课时与学习题](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#native-successor-course-question-7cb) · [云端接口失败恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#professional-cloud-failure-journal)

同一固定资料通过 7cb 原生研究页、真实本地模型和两类课堂交互。冷开读回历史与当前研究引用、回答和学习进度。[原生研究引证](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#native-research-revision-pins-7cb) · [本地模型与课时](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#native-course-local-answer-same-7cb) · [OpenMAIC 原生课堂](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-two-native-scenes-7cb)

运行中撤回云端材料模型绑定后，迟到结果未发布。第 08 页和第 12 页实践反馈均实测浏览器失回执后只读回原记录。新版 Core、Windows 宿主和离线后端增量已生成。[迟到云结果](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#cloud-material-withdraw-late-response) · [新版 Core、反馈恢复与可用增量](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#x7-current-core-feedback-recovery)

新 Core 已实测中文短词检索和当前结果筛选，安装态差量的两条新增查询通过。工作台沿搜索命中的固定版本打开文档。[中文检索、固定版本与 Core 差量](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#chinese-knowledge-search-and-workbench-pins)

中文检索命中的当前知识经授权用于本地模型回答，冷开可读回。RAGFlow 官方模板可返回原 JSON 和静态画布。[本地回答](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#chinese-search-local-answer) · [RAGFlow 实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#ragflow-direct-workflow-file)

Anytype 官方样本的普通段落可按保存的版本返回，原包、其他成员和笔记关系均可核对。[AnyBlock 编辑往返](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#anyblock-selected-paragraph-return)

WeKnora 官方 FAQ 已接通固定答案引用，Dify 管线可返回原 YAML 和静态画布，FastGPT 数据可按固定版本返回自定义索引和元数据。[FAQ 研究](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#weknora-faq-research) · [Dify 管线](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#dify-static-knowledge-pipeline) · [FastGPT 数据](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#fastgpt-dataset-selected-index) · [兼容矩阵](docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json)

7cb 独立后端的新累计离线增量包含九个交换客户端、RemNote 文本往返和 FSRS。交付物实测冷开回送 RemNote v2，正式备份恢复保留两种复习排程状态。[离线增量和基线条件](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-backend-exchange-fsrs-overlay-55722818)

累计增量已在新版 Windows 隔离实装后应用，17,876 个运行成员逐项核对，安装目录实际回送 RemNote v2 并加载 FSRS。全局搜索的中文组合输入已修复，并在真实 WebView2 复测按键、焦点和固定版本读取。[安装态增量验收](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-installed-exchange-fsrs-55722818) · [中文输入与键盘回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#native-global-command-composition)

Capacities 官方对象通过指定正文的编辑回送。Craft 官方公开集合已实测保留八条记录、可筛选字段和研究引用。[Capacities 对象](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#capacities-official-object-text-return) · [Craft 公开集合](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#craft-public-books-collection)

Docmost HTML ZIP 已实测保留页树、内部链接和固定研究引用，并可返回指定子页版本。[Docmost 页树与回送](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#docmost-official-html-export-tree)

飞书公开 Docx 样例可读有序正文和内联链接。两份公开 Apple Notes 记录的原字节、带格式链接和固定研究引用已实测冷开。[飞书块顺序](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#feishu-docx-list-blocks-return) · [Apple Notes 原件](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#apple-notes-selected-public-record)

语雀公开 Lake 文档和 Heptabase 公开白板有实际读取回执。RemNote 官方基础卡可按版本回送，隔离 Windows 后端已读回新复习的 FSRS 排期。[语雀](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#yuque-public-native-lake) · [Heptabase](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#heptabase-public-board-native) · [RemNote](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#remnote-official-flashcards-fsrs)

AppFlowy 历史 Folder 支持原 ZIP 返回和选定视图改名回送。新版安装态通过独立 SQLite／Yjs 检查和重新导入。[AppFlowy 回送与实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#appflowy-historical-view-name-return)

OneNote 原始节文件及选定版本 Markdown、Craft 集合的选定版本 CSV 均通过新版 Windows 隔离安装实测。[导出命令、累计增量与回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-onenote-craft-fixed-exports)

Heptabase 公开白板的固定研究版本可导出原投影和公开观察，AAOS 保存的卡片正文可按版本导出 Markdown。[实测和原生重建边界](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-heptabase-public-board-export)

融合前端通过 A0 的 13 个视口与实际阅读交互。标准 EPUB 3 样本通过正文、目录、定位和冷开检索。[浏览器门禁](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#fusion-a0-browser-gate) · [EPUB 实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#epub-official-body-and-toc)

本地 `0.1.00` 最新完整安装候选 `eb68c31f` 将原生键盘修复和后端累计增量装在一起。实际隔离安装核对了 17,876 个后端成员，并通过内嵌 WebView2 的组合输入测试。[新版安装器与回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-current-eb68c31f-setup) · [7cb 实装与独立回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-7cb31471-install-and-rollback) · [92ef 历史 EPUB 实装](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-installed-92ef-epub-rollback)

同一 `eb68c31f` 安装器已从 7cb 原位升级。固定研究引用和旧复习记录仍可读，新版生成的 FSRS 排期随完整备份独立恢复，旧版从升级前备份恢复后保留新版工作区。[升级、恢复与回退](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-eb68-direct-upgrade-rollback)

8580 后端通过隔离实装及 17,849 件逐项核对。同一份公开研究已接通模型旧记录与新练习判分。[8580 实装](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-backend-8580-affine-wikijs) · [模型和学习同库冷开](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#public-research-model-and-practice) · [AFFiNE 修改返回](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#affine-selected-text-return) · [Confluence 官方空间](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#confluence-32-official-space)

BookStack、Wiki.js 已在同一隔离安装中通过 9320 实测。另有 Wiki.js 指定修改返回、AFFiNE 官方快照往返、MCP 历史知识筛选和 OpenMAIC 旧场景阅读回执。[9320 安装和更新包](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-installed-9320-bookstack-wikijs) · [Wiki.js 编辑返回](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#wikijs-selected-version-return) · [AFFiNE 往返](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#affine-official-blocksuite-snapshot-return) · [MCP 读回](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#mcp-public-knowledge-currentness) · [OpenMAIC 阅读](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-retained-nonquiz-reader)

Wiki.js 3 官方存储树已通过 Core 文件往返。BookStack 两版已评分练习在独立恢复后仍分别可查，新活动需重新授予。[Wiki.js 实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#wikijs-v3-official-storage-roundtrip) · [两版成绩恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#bookstack-practice-backup-restore)

1cba 独立后端已装配 BookStack。BookStack 同页修订后的两版 DeepTutor 练习可分别读回。Windows Core 意外中断后，同一任务能保留失败记录并显式重试。[1cba 后端包](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#offline-backend-1cba-bookstack) · [同页两版练习](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#bookstack-deeptutor-revision-practice) · [原任务恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-core-interrupted-job-recovery)

BookStack 官方演示导出已通过 Core 导入、冷开、原 ZIP 返回和一处普通 HTML 段落写回。[BookStack 往返](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#bookstack-portable-zip-demo)

Logseq DB 原生快照已通过 Windows Core 和官方命令行往返。H5P 外部练习的固定版本草稿与外部作答可在本地续做。新样本的原知识和已审核纠错配对复测均为 4/4。48d6 独立后端更新包已重建，Outline、Logseq DB 和 H5P 观察在同一次隔离安装中通过实测。[Logseq DB](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#logseq-db-official-sqlite-return) · [H5P 本地观察](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#h5p-local-observation-record) · [配对复测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#workshop-paired-archive-retest) · [48d6 后端更新和实装](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-installed-48d6-exchange)

Roam、Bear、RemNote 合成样例和 Tana 已在同一隔离 Windows 安装中完成导入、返回与冷重开。Outline 官方 Markdown ZIP 已通过独立 Core 往返。H5P 官方课件的作答与续做已由外部播放器实测。[7bca 后端离线包和实装](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-installed-7bca-exchange) · [Outline 往返](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#outline-markdown-zip-exchange) · [H5P 外部播放器](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#h5p-official-external-player)

Windows `0.1.00` 候选 `e38957a5` 已在隔离安装中通过 ODS 第二张表原件定位。独立后端使用 [f405 基础 ZIP](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-candidate-f405) 和已核对的 [e389 增量及安装器](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-candidate-e389)。旧库回退沿 [f405 回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-f405-clean-rollback) 核对。

0ca5 那轮 Windows 隔离升级以 e389 为基线，更新八个运行文件后读回已评分课题，并通过 Trilium 导入和 AppFlowy 冷开。当轮保留的安装器为 e389，独立后端另有 0ca5 本地离线更新包。[升级运行实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-installed-0ca5-runtime) · [后端重建回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#offline-backend-0ca5-update)

本地 6932 后端离线包已重建核验。Anytype、OneNote、RTF 和 XLS 在同一隔离安装中冷开读回。[四格式实装与离线包](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-installed-6932-formats) · [Roam 原生文件返回](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#roam-native-json-exchange) · [不支持交互课件的原件保全](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-native-interactive-fallback)

Roam 已验证固定图关系与研究引文一起恢复，并在新库续写。Bear 备份已验证标签、生命周期、同名附件与选定笔记返回。固定版本复述可在真实到期后冷开续做。[Roam 跨库恢复](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#roam-research-recovery) · [Bear 实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#bear-backup-exchange) · [复述与复习排期](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#pinned-recall-fsrs-recovery) · [RemNote 合成样例范围](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#remnote-profile-core)

Tana 官方 TIF 2.1 文件已验证层级、勾选和类型关系，以及编辑后返回。H5P 原包及现有活动入口边界另有实测。[Tana 文件互通](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#tana-tif21-exchange) · [H5P 当前范围](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#h5p-provider-boundary)

Logseq 文件型 Org 附件、DeepTutor 多选判分和知识修订后四处引用的实测范围见[新增闭环回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#logseq-teaching-consumer-readback)。

JSON Canvas 链接返回、课件停用恢复、OpenMAIC 离线复用和真实模型未通过的原因见[实际消费与教学回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#canvas-course-recovery-and-openmaic-quiz)。

OpenMAIC 按已保存题目版本复用原题、Trilium 原生 ZIP 普通列表的结果见[指定原题与 Trilium 文件往返](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-selected-question-and-trilium)。

OpenMAIC 按固定资料生成新题并核对答案、AppFlowy 历史视图和原生关系读回见[真实出题与历史工作区](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-grounded-generation-and-appflowy)。

OneNote 原生节文件的段落导入、原件、批注和冷重开见[源码链路实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#onenote-section-import)。用公开资料验证的实践分支迁移、去重和目标库续做见[外部实践回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#x7-practice-transfer-resume)。

Anytype 属性与关系、RTF／XLS 生产 Worker 和原生课件作答分别见[交换回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#anytype-anyblock-v2-exchange)、[文件读取回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-rtf-xls-readers)及[原生作答回执](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#openmaic-native-saved-attempt)。

思源单文档已走通块编辑、原生副本导出、官方解析库读回与返回 AAOS。可下载的 Windows 交换客户端、适用版本及同轮模型错答案例的待审核状态见[思源往返和知识候选实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#siyuan-native-copy-return)。

三类公开研究来源的备份恢复、比较稿 Markdown 导出，以及停用生成器后继续使用原课件，见[研究与课程的跨版本实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#research-links-and-retained-course)。

扫描图片可在当前安装版配置本地 Tesseract，后续源码另支持登记的 RapidOCR。参见[中英图片实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#windows-ocr-providers)与[双页扫描 PDF 的引用和备份还原](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#scanned-pdf-independent-restore)。

修复版 Windows 安装器使用 Owner 指定的版本名 `0.1.00`。安装器和独立后端 ZIP 的文件名、SHA-256、包内网页核验、同版本换装和原生窗口回读见[当前候选与下载核对](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#backend-web-candidate-0b014775)。在同清单后端按引用重新打开资料的结果见[跨版本资料实测](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#repaired-backend-source-readback)。从源码安装仍要求 [Python 3.11.5 及以上](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#source-python-3115)。

本地桌面候选使用 Owner 指定的版本名 `0.1.00`。安装器及独立后端对既有资料的验证见[构建记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#desktop-version-0100)，Windows 两版实装、回退时保留资料的步骤及原生窗口验收见[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-0100-data-return)。

原 Windows 后端候选的目录、启动实测和旧副本恢复索引见[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#backend-full-after-retirement-20261122)。

旧展开后端的 161 个文件可按[恢复清单与重建记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#backend-web-rebuild)取回。已安装桌面对应的学习后端完成了[纠错与跨版本再练习](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#installed-study-review)。

后续源码已用思源两份原生中文文档实测读取、保存及冷重开，包括旧目录中已存原件的续做。范围与安装包版本见[思源读取记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#siyuan-native-read)。同批资料按思源原块查找附件的后端入口见[原块附件记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#siyuan-native-block-assets)。

独立后端可解压本地模型补充包，双击 `start-fast-local.cmd` 启用结构化回答。启动、选库与模型准备见[中文使用说明](scripts/release/fast_local_profile/README.zh-CN.md)。下载文件、模型回答的实际评分，以及同版后端恢复 Office 资料的结果见[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#portable-fast-local-office)。

后续源码在整包自带 LM Studio SDK 时，桌面及独立后端均能自动为指定本机模型选用结构化回答。适用的请求与候选验收进度见[整包默认模型入口](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#bundled-default-machine)。

已发布的后端能分别找回 WPS 修改前后的同一张表格、同一行。原件、另存副本与重启后的定位见[WPS 表格往返](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md#wps-xlsx-file-return)。

入口角色：navigation-only。项目身份：**ArcheAxis-Knowledge-OS（AAOS／星环知识系统）**。本页是醒目的薄入口；产品定义由[AUTHORITY总纲](AUTHORITY.md)、[产品身份V2.3](docs/truth/PRODUCT_IDENTITY_V2.md)与[唯一闭环V3](docs/truth/CLOSED_LOOP_DEFINITION.md)承载，控制和进度仍各只有一个来源。

## 当前有效决定与范围

独立后端的健康检查、终端退出与工作区重开见[会话关闭合同](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#20-native-session-shutdown-and-writer-drain)。

Git 固定提交导出的 ZIP 可以保存为带提交号的资料索引，按仓库内路径取回原件。见[固定提交快照合同](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#37-git-commit-snapshots)。

打包后端以 `start-backend.cmd exchange` 打开用户选定的工作区，支持 Anki、Evernote、Git 固定提交快照、Joplin、Logseq 文件图谱、Notion、Obsidian 和 Zotero。文件图谱的 Markdown／Org 大纲、按 UUID 编辑和写回见 [Logseq 交换合同](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#35-logseq-file-graph-exchange)。各入口的参数及退出行为见[打包资料交换入口](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#34-packaged-knowledge-exchange)。

Notion 离线包可从普通 ZIP 入口取出内容文件，也可通过[专用交换命令](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#33-notion-markdown-and-csv-exchange)读入、编辑并导出 Markdown 页面和 CSV 数据表。实测范围见[兼容矩阵](docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json)的 Notion 条目。

Evernote 笔记、标签和附件的本地导入与批注回写见[ENEX 后端合同](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#32-evernote-enex-notes-and-annotations)。

普通 Markdown 的标题、引用及附件见[文本转换合同](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#31-commonmark-structure-in-text-extraction)。Obsidian 已连接资料夹的日常用法见[增量同步与冲突处理](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#30-incremental-obsidian-vault-sync)。工作区从备份还原后的接续见[重建 Vault](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#recover-a-vault-after-a-core-backup-restore)。

- **2026-11-21 执行顺序**：先跑后端闭环，再迭代界面。范围沿用唯一闭环 V3，读取[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)的 `execution_control.owner_backend_first_20261121`。场景实测沿[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)续记；知识软件的导入、回写和外部回读见[兼容矩阵](docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json)。后端合同列有 [Joplin 交换命令](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#24-joplin-jex-and-raw-exchange-2026-11-22)、[文件夹断点续做](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#25-folder-cli-recovery)和[打包后端渲染课件](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#26-packaged-course-rendering)，另见 [Anki 牌组与字段回写](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#27-anki-package-and-edited-field-exchange)及 [Zotero 公开组库与文献交换](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#28-zotero-public-library-and-bibliography-exchange)。Obsidian 笔记与附件的整库往返见[Vault 文件夹交换](docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md#29-obsidian-vault-folder-exchange)。
- **2026-11-12后继执行：** Owner在归档及首批实施后明确“完成我的闭环定义目标”。按唯一闭环V3持续补齐全部必备项，前后端及必要验收均继续；范围与独立授权边界读[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)的`execution_control.owner_local_audit_execution_20261112`，来源读[本轮归档入口](workspace/intake/20261112-local-audit/README.md)，实际结果只记[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)。
- **2026-11-14恢复执行：** Owner明确“执行任务 完成闭环定义目标”，按[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)的`execution_control.owner_resume_20261114`恢复此前暂停的V3闭环工作，沿用SUP-035与原完成范围，不改产品定义、任务队列或进度账本；同日暂停与更早RUNNING/PAUSED字段只说明各自时点。产品整体仍PARTIAL，监控暂停、权限恢复与产品完成分开，实际结果只记[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)。
- **执行控制提示：** 2026-11-01本次接手时官方额度读回触及Owner既定的剩余≤10%停止阈值，随后Owner知情明确要求“继续”；当前状态及既有规则以[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)为准，封存、失败与未完项见[唯一执行记录末段](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)。
- **本轮优先级：** Owner先要求推进全部后端任务与两平台真实源码复用，后又要求先联网调研并重新思考界面、上传公开项目成果并合并合格分支。前端[调研与设计概念](docs/design/20261102-ui-research/界面调研与重设计方案.md)不代表产品实现或验收；具体授权和实际进度分别读[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)与[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)。
- 两个核心：通用知识底座、人类与AI双向学习。人类侧贯通知识、研究、学习、表达、实践记录与复习；AI侧将**任何领域**AI工作中可转化的成果、问题、方法、流程、规范与更新提炼为知识，治理、使用、反馈、纠正和复测。原始跨项目完整会话/工具轨迹留在外部系统。
- **Owner最新确认以刚完成的AUTHORITY总入口、[近两日13组对话与任务包总对照](docs/history/owner-dialogue-20261101-current-goals/README.md)、产品身份V2.3及唯一闭环V3为最新基准；其他资料均为历史和补充材料。** 新包目标采用SUP-030，AI含义按SUP-031；[统一归档来源对账](workspace/intake/20261101-project-archiving-reconciliation/README.md)仅承接本轮治理，不覆盖该基准，见[Owner决定第二十七节](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#二十七统一归档对账与顶层防漂移2026-11-01)和[SUP-032](DECISION_SUPERSESSION_LEDGER.yaml)。
- **AI-WORK-LAB／AIWORKLAB是WORK-LAB与DESIGN-LAB融合后的独立项目**；旧两目录是历史/迁移来源，AAOS独立运行，不共享业务DB、不依赖它运行。
- 后继Owner已选定**DeepTutor1.7.1与OpenMAIC1.3.0能力接入**，并要求新会话承接全部未完事项。读[完整执行提示词](workspace/intake/20261101-learning-platform-integration/新会话完整执行提示词.txt)、[接线与15组未完拆分](workspace/intake/20261101-learning-platform-integration/FOLLOWUP-WORKBREAKDOWN.md)及[原件绑定](workspace/intake/20261101-learning-platform-integration/MANIFEST.json)。两ZIP已独立保存在本仓；部分后端接线已写入源码，编译、实际运行及完整产品并入状态以[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)为准，不继承旧供体运行资格。
- 前轮归档治理已完成来源补齐与独立保全；外部Project Archiving、Record、xiangmuguidang只留溯源，不再是原件读取的前提。新接入继续复用正式宿主/Core和既有任务，不建第二业务库或通用Agent Runtime。整体目标、UI全面布局、监控、交付/发布、Green和真实库操作仍分别按[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)及对应Owner授权判断；原归档回合的未实施声明不阻止新选定接入工作。

## 有效规划、已补齐与证据

- 原执行队列：[AAOS-UI-FIRST任务包](docs/taskpacks/aaos-ui-first-20261009/TASKPACK.md)；选择、优先级与授权读[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)，实际结果和未完成项只记[唯一执行记录](docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)。CAP/REQ旧阶段字段不能取消V3的当前required，也不能充当现版本实现证据。
- 已将近期定位、闭环、对话决定和包的替代关系集中归位；[13组可见原话与R2/R5/R6/v3后继链](docs/history/owner-dialogue-20261101-current-goals/README.md)是Owner此次确认的最新对照入口，不被归档对账取代。
- 本轮补存10/23分离任务书原字节；保留其当时“人类侧不改/编程示例”的来源身份，以后继决定解释。10/09恢复包125成员在本仓已有等价字节，复用来源映射，不再复制64MB包。
- 本轮逐项来源、处理/验证状态、去重/替代与范围计数见[归档对账入口](workspace/intake/20261101-project-archiving-reconciliation/README.md)。扫描、语义对账、源码定位和产品行为验收分别报告。
- Owner后继要求“都在仓库、独立”：历史原件的有效读取沿[仓库内来源清单](workspace/intake/20261101-project-archiving-reconciliation/LOCAL-SOURCES.json)，路径全部相对本仓；外部原位置仅溯源。原件在本地Git忽略区，完整复制本地项目须带`.project-local/archives/`，仅clone源码不含这些原件。
- 代码依据：[既有文档门禁](scripts/ci/check_document_authority.py)与[反例测试](tests/workflow/test_document_authority_gate.py)覆盖入口丢失、错误项目、读序遗漏、私有/越界引用和竞争权威/队列；只能证明这些有界防漂移行为，不能证明任意文字永不漂移。实际运行资格沿本轮对账入口所指回执。

## 未完成、阻塞与下一步

1. 完整CL-01—07/J1—6、X1—X8及R6跨消费者旅程仍按唯一执行记录逐项验收；图谱、映射、效果图、候选接口和本轮档案恢复均不等于产品全链通过。
2. F05真实学习改善、独立复测、真实模型消费及安装态/Owner接受缺口分别保留；未验证的历史引擎、课程/空间能力、技能模板和开源接入不能写成已实现。
3. 旧构建/候选归一、持续增长治理、Green外溢迁移及后继交付尚有具名未闭合项；按唯一执行记录末段和原稳定ID接续，不从本页另排队。
4. 归档正文存在跨项目内容，必须区分不适用、历史来源与有效AAOS要求；未进行的附件视觉/听觉或产品操作检查明确保留，不以总扫描数抹平。
5. 当前任务顺序和候选状态读[当前交接](docs/current/AAOS-AGENT-HANDOFF-CURRENT.md)、活动指针及唯一执行记录。[2026-11-01 两平台实施提示词](workspace/intake/20261101-learning-platform-integration/新会话完整执行提示词.txt)保留为当时的实施来源。其后的日期回执如下。**2026-11-04已完成授权内后端队列**：UNKNOWN周期对账（#258）、只读OpenMAIC课程包投影（#260）、S01 runs只读决策（#261记录）、安装态退出探针修复（#262），均经精确SHA CI合并；剩余主缺口是需要Owner单独授权的安装态接受、真实数据/发布/Green替换，以及需真实人力或真实模型的F05学习改善与完整多场景课程链。**2026-11-04全量CI发现并修复环境问题**：`desktop-build`的运行时seal把共享Cargo缓存的第三方crate `.envrc`误判为私有文件导致PARTIAL（已收窄为仅`.project-local/cache`豁免，#264）；安装态退出探针的回退窗口按实测从0.5s调到5s；合并`709dd9be`后的全量CI（run `41774030014`）全部required gates（含installer-lifecycle）success，但该次安装态旅程未重新进入"确认耗尽预算"分支（两退出均`RETURNED`），5s回退分支仍只有单元测试证据。**2026-11-04真实链证据**：J2用真实Core与真实网络跑通community(StackExchange)与research(OpenAlex)两通道到"人工接受的知识"并重启读回相等、备份verified；encyclopedia(Wikipedia)在本机网络不可达，三通道未全通（需代理或新免费百科源决定）。J4用本机`qwen2.5-vl-7b-instruct`跑通真实产品链（导入→变换→知识→人工accept→模型回答），quality为`NO_FAILURE_OBSERVED`但`learning_improvement NOT_ESTABLISHED`。X5故障/恢复探针此前三例父进程断言失败已定位为venv `python.exe` redirector造成worker成为孙进程（不是Core缺陷），改用`stage_backend_runtime.py`生成的staged运行时（0.6.15、manifest `aa752bbb…`）后timeout/cancel/crash/invalid_input**四例全部通过**，故障worker父PID等于Core PID、终态后退出、随后恢复任务成功读回；仍非安装态或Owner接受。**2026-11-04 J1批次链**：带文档依赖的staged运行时（`staged-deps-20261104`，manifest `13499f89…`）上四格式复验通过；新增`scripts/probes/aaos01_j1_batch_folder_loop.py`跑通混合7文件文件夹——批量导入/入队、逐文件执行与损坏文件失败定位、原件字节复读、anchor定位、md→知识候选→人工接纳、检索命中、文档编辑与markdown导出、重启全部读回相等、第二轮7/7跳过且0次Core调用、修复单文件后仅该文件重跑成功、备份verified与preview通过并`--maintenance-restore`到独立数据库由新Core读回；合成材料、仍非安装态/Owner接受。X5与J1两切片经PR #274（head `93db8e05`、merge `9306a8ee`）合并，精确SHA CI（run `41805099846`）的`gateplan`/`lint`/`a0-gates` success；同一`staged-deps`候选上J2两通道（community/research）也已复验（知识接纳、重启读回、备份verified），百科仍不可达（en/zh.wikipedia、api.wikimedia.org、wikidata均超时）。**2026-11-04百科回退与三通道**：按Owner“先用其他免费百科源”决定，public-research worker新增**DBpedia Lookup回退**（仅Wikipedia主通道可回退失败时调用；保留失败通道，`comment`记作CC BY-SA 3.0 abstract excerpt、不绑定revision），Core新增对应请求/身份/locator/representation/许可/顺序校验（worker测试244 passed/2 skipped、domain 14/14）；随后Wikipedia恢复可达的单次运行里三族主通道全部complete（community/encyclopedia/research，知识接纳+重启读回+备份verified），同一新候选`staged-20261104b`（manifest `1ba96a6a…`、core `b3624aa9…`、源码`0087f69f`）上J1批次链与四格式亦复跑通过；Wikipedia本机可达性仍不稳定，故“三通道全通”仅指该次运行。**2026-11-04隔离安装**：按Owner授权，从当前源码本地构建未签名NSIS安装器（82,839,919 B、sha `f7f9abbf…`）并静默安装到独立目录；安装后后端清单与staged候选一致（manifest `1ba96a6a…`、core `b3624aa9…`、runtime `08178617…`），用安装后的core/runtime/workers跑通22步真实Core旅程（评分/处置/重启/备份/恢复预览/独立数据库恢复读回），随后卸载成功且无残留注册项；未运行Tauri/WebView2 UI旅程，仍非Owner接受。DBpedia回退、三通道/J1复跑与隔离安装记录经PR #277（head `a9965976`、merge `2a2ca0c4`）合并，精确SHA CI（run `41812395630`）`gateplan`/`lint`/`workers-vnext`/`rust-vnext`/`a0-gates` success。**2026-11-04 OCR 本地链路**：在带PyYAML的staged候选`staged-20261104c`（manifest `b7fa7eed…`）上跑通11项轻量格式与英文OCR（txt/md/csv/json/html/srt/vtt/canvas/png/jpeg/pdf，全部重启读回相等），并用声明的外置tesseract与`chi_sim`跑通中文OCR（png/jpeg/pdf，重启读回相等，整页准确率`UNMEASURED`）；发现“staged运行时不带PyYAML则能力解析失败”，已纳入本地staging依赖；中文OCR首次`WinError 10055`保留为失败、冷却后重跑通过。**2026-11-04 ASR本地链路**：在加入faster-whisper依赖闭包的staged候选`staged-20261104d`（manifest `a68b5bb9…`）上，用声明的共享模型`faster-whisper-large-v3-turbo`（1.6GB、外部引用不打包、未下载）跑通wav/mp3/mp4的转写→重解析→重启读回相等；整段准确率`UNMEASURED`、MP4仅音频。**2026-11-04全量CI失败与修复**：对`fe48dd25`触发全量CI（run `41817553939`）时除`rust-vnext`外全部required gates（含`desktop-build`/`installer-lifecycle`）success；`rust-vnext`的`context_grant_api`并发同身份重试因admission锁固定10s而第二个请求得到429。已改为带frozen `client_request_id`的请求等待`effective_timeout+10`（≤130s），非幂等调用仍10s；新增12s慢worker回归测试要求两个并发请求均200、worker只跑一次、重启回放一致（本地8/8通过）。该修复经PR #281（head `b4b2dd39`、merge `f1d64b26`）合并，精确SHA CI（run `41824423128`）success；对`f1d64b26`再次触发全量CI（run `41826675383`）后除`installer-lifecycle`外全部required gates（含`rust-vnext`）success，429修复在全量CI确认。唯一失败为安装态退出窗口：安装旅程`ack CONFIRMED`（172ms）但确认耗尽15s预算（`budget_exhausted_by_confirmation: true`），5s回退等待`TIMEOUT`，而snapshot已记录完整app退出序列，说明负载下宿主流转超过5s；因此把`MIN_EXIT_OBSERVATION_SECONDS`由5.0提高到10.0并同步两处测试断言（本地139 passed），经PR #282（head `ce1da070`、merge `90e07da6`）合并、精确SHA CI（run `41833961739`）success；但对`90e07da6`的全量CI（run `41837406520`）中`installer-lifecycle`在10s回退窗口**仍然TIMEOUT**（回执`wait_elapsed_ms 10000`、`request_to_timeout_ms 25297`），且两次失败都显示app退出序列在2.6–2.9s完成、进程却在下一条WebDriver命令到达时才退出——根因是WebDriver/WebView2会话附着，而非自然teardown更长。探针已改为在确认循环后、宿主仍存活且未发owned YES时调用`DELETE /session`释放会话并记录`session_release`，仍由同一有界wait判定“本进程自然退出0”；新增三例测试，两个harness文件**142 passed**；该修复经PR #283（head `fbc7dab8`、merge `b0c5e308`）合并、精确SHA CI（run `41844169031`）success，但安装态全量CI（run `41847524167`）显示**DELETE会话更糟**：释放0ms后仍TIMEOUT、第二次尝试因`invalid session id`无法再发命令、宿主未退出——删除会话去掉了唯一能唤醒附着会话的命令通道。现改为**保留会话的nudge**：确认后若宿主仍存活且未发owned YES，就重发同一个`exit_application`命令并记`exit_nudge`，再由同一有界wait判定进程退出；三例测试已同步，两文件**142 passed**；该修复经PR #284（head `4b8c0101`、merge `aeeada23`）合并、精确SHA CI（run `41855184070`）success；对`aeeada23`的全量CI（run `41858846694`）首跑仅`installer-lifecycle`失败于**另一个**断言（安装态草稿冲突旅程`Native default-button query failed`），而五次退出均为`CONFIRMED`+`RETURNED`（预算未耗尽、**nudge未触发**）；同SHA重跑`--failed`后`installer-lifecycle`与`a0-gates`通过、run conclusion success，首次失败按负载敏感偶发保留。**nudge分支仍未在安装态触发**，只有单元测试与代码路径证据。**2026-11-04 J2三通道连续复跑**：在`staged-20261104b`上连续三次真实网络运行均三族主通道complete（stackexchange/wikipedia/openalex，含原件哈希、固定引用、anchor、研究草稿、导出manifest、人工接纳知识、重启相等与verified备份）；期间`curl`对Wikipedia返回`000`但Core worker仍取到complete，故**DBpedia回退未被Core全链触发**，仍只有worker级与domain拒绝变体证据。**2026-11-05全量吸收**：按Owner“两个项目先全量吸收进来，全量融入进来”指令（决定第二十九节、`SUP-034`），把DeepTutor 1.7.1（4,471文件、69,573,066 B、`9614f50c…`）与OpenMAIC 1.3.0（3,830文件、仓库快照126,976,875 B、`7cea2a58…`）的**完整上游源码**从本仓归档ZIP解包到`services/learning-providers/<donor>/upstream/`，各附`README.md`与逐文件SHA-256清单；无`node_modules`/模型/数据库/真实`.env`，OpenMAIC的3个CRLF Markdown按上游`.gitattributes`归一化为LF并在清单单列。**吸收不等于融入**：完整功能接线（INT-DT-01—03、INT-MAIC-01—05、INT-QUAL）仍待逐项实现，Rust Core仍是唯一canonical writer。**2026-11-05吸收交付**：PR #286（head `16fda6e8`、merge `81693f84`）经精确SHA全量CI（run `41922403250`）全部required gates（含`installer-lifecycle`、`a0-gates`）success后合并，远端分支已删除、本地与远端main一致；`installer-lifecycle`首跑失败为既有OCR资产下载超时，同SHA `rerun --failed`后通过。

## 最近核验的版本边界

日期：**2026-11-03（Asia/Shanghai）**。合并候选精确SHA：`4bed2d0983fdade6df8ed0211ff9e1dee06c3be5`（分支`codex/delivery-20261102`，非强推发布）；PR #206（`b10fba47419947d5f4b00add48fb84e88b9b4666`）、记录PR #207（`fcecb6b4db541698a1cb8f8b11b051fd0fb4cdfa`）、PR #209（`0da0e59dbbf5ad29eb91080211f613f64a0cddcf`，正式宿主暴露practice-grade并在安装闭包加入评分worker）、PR #212（`c0da929ce22f5be55171c8292abdd401e2c4ce8d`，评分DISPATCHED残留的只读处置与有界终态对账）、PR #215（`27797ee4f138bdc5acd773bedfa095e1db9da7f0`，端到端学习旅程测试与负载敏感等待硬化）、PR #217（`9f308b9265373972ad328eb3605f795dd19f1e3d`，Core启动时一次性终结遗留DISPATCHED评分claim）、PR #219（`2dc0305c`，负向契约测试）、记录PR #220（`9c2e4a4f`）与记录PR #221（`ebad4a1d`，固定checkpoint只读增长复核）、PR #223（`188e1f97`，真实Core旅程固化为可重复命令）、PR #225（`5a22afcc`，真实Core旅程纳入CI回归）、PR #228（`230c85b7`，真实Core进程读回OpenMAIC场景v2）、PR #230（`603ee669`，真实进程验证启动时DISPATCHED终结）、PR #232（`71cbb13e`，真实进程验证评分路由守卫）、PR #236（`00e80bf4`，真实进程验证备份发布与恢复预览）与PR #238（`d92ef593`，真实进程验证维护模式恢复并读回材料）依次合并；当前远端main与本地main同为`7b65a6fa`（完整SHA以Git为准）。门禁结果保留三次负载敏感失败：安装态旅程`Native confirmation exceeded the original exit budget`、`document_cloud_loop`合成worker 5秒超时、`material_question_api`的`wait_started` 15秒超时，均曾**同SHA重跑后通过**；#215已把后两处改为30s挂起保护并在该PR一次通过，但安装态exit budget仍未硬化、也未复现修复。已在本地用真实`archeaxis-api`进程（debug二进制、stdin launch JSON、launch-token鉴权、真实HTTP与固定worker）跑通 材料→真实出题→双grant→作答→正式评分→只读处置→重启读回→同事件duplicate 的完整旅程，但尚未编码为自动回归、且不是安装态。后端真实进程回归现有（debug与release构建均覆盖）：DeepTutor评分旅程（材料→出题→评分→处置→重启→duplicate）与OpenMAIC场景v2持久化读回（重启后仍读回同一候选、worker未调用、machine被拒）均由CI rust-vnext实际执行，且旅程命令新增：评分路由守卫probe（machine403/缺失404/超限413）、把已完成claim改写成上个进程dispatch后死亡的确切形状并重启Core验证启动时一次性终结为UNKNOWN、live backup发布+重启后列表不变+restore preview验证+维护模式真实恢复到独立数据库并由新Core读回材料；该完整22步旅程已在release构建二进制上exit 0通过（回执real-core-journey-release-20261103）；评分链现有：dispatch秒与只读`grade_disposition`读回、过期DISPATCHED在重试时置UNKNOWN且永不自动重发、Core启动时对超过150s的遗留DISPATCHED一次性置UNKNOWN、一条真实router+真实Core写者+固定worker的端到端学习旅程回归测试、以及路由守卫/错误映射的负向契约测试；仍无周期性后台巡检，UNKNOWN不会变成可重试的已确认失败。增长复核以固定v2 checkpoint做只读测量（未滚动替换）：可读增量约1.45 GiB，低于2 GiB复核线；无新增out-of-layout；已把59个无引用越界条目（24,942,934 B）**移动归档**到`.project-local/archives/legacy-layout-20261103/`（含MANIFEST，未删除任何字节），越界条目从158降至87（含空目录级清理7个与无引用UI审计归档5项；最新分解为57个`.project-local`条目 + 30个runs布局条目，根条目为0），并新增只读决策工具`scripts/maintenance/layout_decision_report.py`输出逐项分类；剩余为受保护/泛名/被引用或runs taxonomy，`runs/`仍超预算、`deletion_authorized=false`、测量`PARTIAL`，需既有S01决定。本地载荷`.project-local`约22.41 GiB；增长复核NO_NEW_GROWTH_TRIGGER且delta为负；本地构建的未签名安装器与干净payload旅程均已按哈希记录后把可再生产物退役（回执见installer-assembly/clean-install receipts）；剩余87个越界条目中`fulltest-final-20260913`经核实含26个ACL受保护嵌套`.git`（无法读DACL或授权，需高权限修复），已列为S01具名待办，未删除。已核实OpenMAIC imported-course的v1/v2分派在客户端按已存文档schema进行，Core不解析课程载荷，未发现需补的服务端分派点；若要服务端强制校验属产品定义。本地已能构建Tauri宿主与未签名NSIS安装器（宿主构建约1分半、本地NSIS缓存打包成功）；虽然安装器自带运行时快照为c453-era，已把解包布局的core替换为当前release构建并用其runtime解释器跑通**22步完整旅程（exit 0）**，记为安装形态布局证据（解包而非安装、workers来自仓库，仍非安装态/Owner接受）；当前运行时已通过规范run分配stage成功并重打包：从**干净解包payload（未替换core）**用`--worker-root`跑通22步旅程 exit 0（core sha256 e7241f1f…、payload runtime python 08178617…、practice worker af186a32…；安装器 sha256 1c1ada33…），但仍**未安装/无CI候选身份/非Owner接受**；exit-budget方面已定位并修复一条**可复现代码路径**：synthetic原生确认的剩余时间浮点减法可能返回比15s预算高一个ulp的`15.000000000000002`，触发“Native confirmation exceeded the original exit budget”而无真实超时；已钳制到`[0,budget]`并加确定性回归测试（test(3.12) 16m38s通过），但安装态原失败样本未复现、仍需安装态旅程确认。OpenMAIC方面已补**本地点验**：真实本地Node进程执行固定的scene-build worker，slide场景inert候选持久化且不配Node重开Core读到已存版本（1 passed/4.81s，Node sha256 ba4e6d11…、worker c4a2dad9…），该测试在CI仍为#[ignore]；仍非真实多场景课程/本地模型生成。**安装态旅程已在CI runner上通过**：对028f1afd以workflow_dispatch+force_full触发全量CI（run 41562889858，conclusion success，所有required gates成功含installer-lifecycle/desktop-fast/desktop-build，a0-gates日志为'ci-verdict: all required gates success'）；installer-lifecycle 9m55s并上传三条安装态WebDriver旅程回执，退出均CONFIRMED、shared_exit_budget_seconds=15、wait_timeout≤14.99、RETURNED——**exit-budget修复在安装态未复现假越界**（首次调度因desktop-fast被行政取消，同SHA重跑后success）。这仍是CI runner合成数据安装，不是Owner机器/真实数据/Owner接受。旅程回归现有两个CI覆盖路径：仓库worker布局与**合成最小安装形态worker布局**（`--worker-root`，rust-vnext 13m13s通过，2/2本地）。OpenMAIC方面已补**真实进程多场景**本地点验：真实Core以openmaic_node_worker profile经固定Node worker构建两个独立slide场景，不带Node重启读回两个候选且不重跑worker（本地2/2，3.85s）；仍非完整多场景课程产品链/真实本地模型生成。下一步是Owner机器/独立环境的安装态接受。安装态真实评分旅程、真实用户数据、托管发布、OpenMAIC多场景课程与真实模型生成及Owner接受仍分别未证，不以本页或CI合并代替。**2026-11-04本地切片**：评分claim新增周期只终结巡检（Core内每300秒）与显式人工触发路由`POST /api/v1/learning/deeptutor/practice-grade/reconcile`（human only），与启动处置共用150s窗口，仍绝不自动重发worker、`UNKNOWN`保持终态；本地定向测试通过后经PR #258（head `a0b4edf6`）以merge `e9f4b08f` 合并，精确SHA run `41743204591` required gates成功（首个SHA的lint由合同计数一致性测试发现§6计数漂移，已同步文档而非放宽断言）；仍非安装态或Owner接受。**2026-11-04 P1本地切片**：新增只读OpenMAIC课程包投影`POST /api/v1/courses/openmaic/package-projection`（human only，1–64个场景候选文档），只引用已记录的projection/render报告并逐项复核，旧版/被改写/非候选/缺失一律标"未知"，不解析课程载荷、不渲染、不校验、不写入；路由清单与合同计数151 pairs同步。本轮实际推送的是已审核公开源码与任务记录，ignored原件、运行数据与数据库仍只在本机`.project-local/`。核验日期/HEAD是时点快照，后继Agent须现场读Git与活动指针。

本轮历史及补充资料的来源定位见[归档对账记录](workspace/intake/20261101-project-archiving-reconciliation/README.md)。完整导出JSON只作仓库内local-only压缩保全，不导入业务知识库或聊天管理系统，不自动上传。
