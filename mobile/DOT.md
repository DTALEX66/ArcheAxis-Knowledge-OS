# DOT 云端接续提示词｜AAOS 纯本地手机伴侣与桌面联动

请作为下一会话的实施 Agent，接续 **DTALEX66/ArcheAxis-Knowledge-OS** 的 **work/aaos-mobile-companion-20261221** 分支。只做这条手机线。请直接检查代码、运行、修复并验证可以独立完成的内容，不要停在方案。用中文汇报，让只懂少量编程的人也能看懂。下面是 Owner 的任务范围、已做工作与剩余验收。该提示词供 Owner 在 DOT 新会话主动发起后执行。

## 1. 先确认接手对象

- 项目是 AAOS 星环知识系统。AIWORKLAB 是独立项目，勿跨项目操作。原基线为 codex/aaos-orbit-v31-win-local 的 dcaa6d223414a99fa53a3ffdd4ac384a2a312ff2。要接续的是此基线之后的手机分支提交，不能直接从旧基线或 main 重做。
- 开始先给出当前仓库、分支、HEAD、工作树状态与可见远端。用 git status --short --branch、git rev-parse HEAD、git worktree list、git log -1 和受限路径的 git ls-files 确认 mobile/DOT.md、mobile/README.md、mobile/evidence/p0-windows.json、mobile/app.js、crates/archeaxis-api/examples/mobile/main.rs 在同一提交。可联网核对仓库时再用 git ls-remote 验证该分支。若 Owner 给了封签 SHA，核对它是否是当前提交或祖先。浅克隆缺历史时标明。若检出 main 或旧分支，请从正确远端分支建立隔离检出，保留其他工作树和用户未提交修改。
- 本机独立工作树名 AAOS-mobile-20261221。云端不假定 D 盘、原仓旁的归档、.project-local、上一会话状态、OpenViking 或 Windows 工具存在。不要去找其他会话的私有运行目录。原仓和其他会话均只读，不 checkout、stash、reset、clean，不移动或删除它们的文件。
- 阅读 PROJECT_CURRENT.md、AGENTS.md、AUTHORITY.md 第 0 节、docs/truth/PRODUCT_IDENTITY_V2.md、docs/truth/CLOSED_LOOP_DEFINITION.md、docs/current/AAOS-ACTIVE-EXECUTION.json 中所选决定、execution_control 和 active_progress 指向的记录。再读 mobile/README.md 和 mobile/evidence/p0-windows.json。需要历史材料时只按登记查。此前提及的《AAOS-纯本地手机与桌面联动-深度研究与规划》本轮未取到完整原件。若确有可访问原件再核对，勿捏造或重做无关竞品调研。
- 这条线有独立授权，暂停的桌面生产、模型、安装、Green 和发布任务不恢复。上一轮本机已停止，上传权限只适用上一次指定分支。新会话未另授权前不得推送、合并、开 PR、触发 CI、发布、付费、写真实主库、读取敏感配置或改变系统安全设置。禁止关闭防火墙、开公网映射、公共转发或跳过校验。只用隔离库和合成样本。不要上传原始材料、手机资料、凭证、工作区文件、UI 忽略档案、截图包、浏览器配置、模型、数据库、二进制、缓存或其他工作树。

## 2. 产品和设计约束

- AAOS 是本地优先、人和 AI 双向学习的个人知识系统。Windows 桌面 Rust Core 继续独占资料、SQLite/CAS、版本、授权和全局学习状态写入。手机仅保存自己的收件草稿、阅读副本、续点和轻批注。禁止第二套业务库、云服务器、公共中继、账号体系、默认联网解析或自动上报。链接只存地址，收集不代表 AI 已获权。
- 首次使用无需配对和模型即可收件、阅读。桌面关机时可收新资料、读已留存旧版。未取得真实回执不得显示送达。未直连不猜桌面电源或处理进度。区分手机已保存、待发、桌面收件箱已收到、待处理或核对、正式入库、可在手机继续。无有效续点给收资料或打开资料。版本不可用、原件缺失、定位失效、撤销和断开要分别给出下一步。
- 普通原件优先显示。扫描件、照片和无字幕媒体留给桌面既有本地 OCR 或转写，区分待处理与核对后可用。无模型也能阅读、收集和保存进度。课程、讲解与出题只在用户明确发起且桌面已配置本地模型时运行。只读展示相应 AI 授权、来源、版本、纠错和成果应依赖真实获准回传，未带回时如实标明。研究证据编辑、复杂 ODS 校对、全屏图谱、模型与库管理留桌面。
- 当前本机核到 SUP-042「20261221-tide-liquid」。登记 docs/current/AAOS-UI-AUTHORITY.json，归档 .project-local/archives/frontend-ui/current/index.html，父版 SHA-256 为 bc0d63fdf74e0f62dd9b2f9f35948a01c2712a466507604bf5b0de4ed3268264，原仓验档 21 个片段通过。此分支基线缺少该未提交登记和验证脚本，忽略档案也不进 Git。若有新版先按实际索引核证。具备原件时先运行 python -B -I -S -X utf8 scripts/maintenance/verify_ui_authority.py，读归档 GUIDE.md 和 current/src，再打开有效稿。无原件或摘要不符标记 UI UNVERIFIED，禁止改走旧 Stitch、旧编号、旧安装版或自制替代画面，不得删除哈希检查。无设计原件不阻塞 Core 和非视觉测试。
- 目前手机是继续、学习、收集三入口，首屏一个主动作，顶部搜索，沿用 Tide-Liquid 主题、插画、品牌和状态语言。桌面工作台、资料、学习、研究、AI 的映射见 mobile/README.md。正式宿主仍是 frontend/ 和 src-tauri/。这轮没有改正式页面。

## 3. 现有实现与证据边界

- mobile/app.js、app.css、index.html、exchange.js、sw.js 和 app.webmanifest 是手机网页。IndexedDB 原子保留草稿和副本，静态缓存支持离线。server.mjs 只监听 127.0.0.1，按固定路径白名单提供 UI，不接收业务包。portable.mjs 生成只留本机的单文件。手机和桌面由人工转交 .aaoshandoff 文件，系统分享、手动拷贝或已装 LocalSend 均可，不依赖特定 CLI。
- mobile/core.mjs 是字节保真的文件适配器，mobile/desk.mjs 是中文桌面菜单。Rust 入口 crates/archeaxis-api/examples/mobile/ 下的 main.rs、inbox.rs、reading.rs、tests.rs。只在 .project-local/mobile-labs/lab-<lab> 使用 Store、Executor 及真实 Worker。无生产路由注册或共享表迁移。复用 crates/archeaxis-api/src/reading_place.rs、pdf_locator.rs、anchor_resolution.rs、lib.rs 中的时间锚校验，以及 domain 的 source、ui_state、backup、store 的 raw_objects 和 application 的 jobs。优先读实际 DTO、测试、现有 API 实现，不猜 wire。
- aaoshandoff/1 材料包和续点包共用 operation_id 与 target。工作区、restore_epoch 和单个活动 ticket 共同限定交接。最多 8 项、原件合计 8 MiB、包 12 MiB。仅文本 PDF、UTF-8 SRT、网页地址和说明。路径和内容不执行。先持久化原件，再将隔离原包和回执写入 Core 事务。相同操作和相同内容重送返回原回执，同 ID 异内容拒绝。收件后必须显式 admit 才入库，parse 与 copy 分开。手动文件未签名、未加密，摘要不能证明发送者身份，ticket 不能充当生产设备认证。
- source_id、source_revision 原件摘要、job_id/attempt/result_sha256 解析身份分开。每次解析用独立 job 与 request_id。完整锚和 quote checksum 随 copy 返回。PDF 对准 page-N 与全局 line-N 的 Unicode 标量范围，SRT 用 cue_index、start_ms、end_ms 和来源复验，禁止按同名、同文、百分比或最新版本推断。现有按字节的 text 和按 UTF-16 的变换选区别混用。工作台写入走 ReadingPlace 预期修订号，保留手机候选直至桌面明确选择。旧备份恢复后不得自动回灌旧包，撤销不承诺远程删除离线副本。
- 本机真实 Windows Core 使用合成资料，Rust 4 项通过，桌面菜单全流程通过。Chrome 159 在 320×700、390×844 跑通同一包双附件、丢回复重试、桌面明确入库、真实 PDF 与 SRT 各解析两版、固定 V1、两端候选及选择、撤销、长文件名、超限和配额受限。关掉静态服务并完整重启浏览器，离线读回 V1 第 2 条字幕和批注。单文件离线重载回到 PDF 第 2 页。检查过真实缺对象、解析结果及锚点，分别报 source_unavailable、version_unavailable、locator_invalid。恢复使用 backup::restore_authorized。以上只适用于封签本机环境，不能代签真机或云端。
- 保留回归反例。重复 request_id 使第二次解析失败，已改每次唯一。PDF.js 用 loadingTask 释放资源。窄屏阅读隐藏底栏以免挡住保存。低配额测试在浏览器重开 IndexedDB 前施加 Chrome 配额，页面保持原选择及输入，既有副本仍能读。不要将测试配额描述成物理磁盘耗尽。

## 4. DOT 实际执行次序

1. 先找出云端系统、CPU、Rust/Cargo、Python、Node、浏览器和安装权限。只装项目所需依赖，不改全局。读取 mobile/package-lock.json 的 registry 与版本，核实实际可用性。Windows 实测 Node 24.21.0、playwright-core 1.56.1、pdfjs-dist 6.4.299、Python 3.13.14、PyMuPDF 2.3、rustc 1.97.1。不要因版本差异擅自升级或替换仓库锁文件。依赖不全时明确缺什么、哪个检查受影响。
2. 云端先跑无 UI 依赖的 Core 测试和桌面菜单测试。Linux 参考命令如下，按当前环境调整，复用已有独立环境。离线缓存缺依赖时先记录，按实际权限使用已批准依赖源，不得降断言或假装通过。

```bash
export CARGO_TARGET_DIR="$PWD/.project-local/build/cargo"
export TMPDIR="$PWD/.project-local/tmp"
export PYTHONDONTWRITEBYTECODE=1 CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=0
mkdir -p "$TMPDIR"
python3 -m venv .project-local/py
cargo test --locked --offline -p archeaxis-api --example mobile
cargo build --locked --offline -p archeaxis-api --example mobile
node mobile/check-desk.mjs
```

3. 首个工程增量是消除影响云端的实际兼容问题。检查 check.mjs 与 check-portable.mjs 中 Windows 的 Scripts/python.exe、mobile.exe、Chrome channel，按平台解析解释器、产物和已批准浏览器，保证 Windows 不回退。用独立目录输出。必要时拆出不依赖美术档案的协议、IndexedDB、文件回环测试，直接调用现有 exchange.js 和真 Core，清楚限定证据。不要用占位插画冒充权威 UI。只有在有效设计材料可用时才设置 AAOS_DESIGN_ROOT，执行 npm ci --prefix mobile --ignore-scripts、node mobile/check.mjs、node mobile/check-portable.mjs。安装依赖前检查可用源与合规，禁止把合成测试换成真实用户资料。
4. 查实际 P0 薄弱处并按证据修复。重点包括回执与操作绑定、假冒或错库文件拒绝、旧目标恢复后的草稿重选、撤销后旧回执不得覆盖新状态、双端选择结果回传、未下载和不可定位提示、离线读的容错、目录与包大小校验、并发重复提交、异常恢复与容量不足。当前 list 最多 50 条，copy 只带前 64 个可用位置，每处引文 4096 字节，文本与结构各 2 MiB，手机需已有同批原件。评估按用户选区取回远端旧页段和分页，禁止静默截断后跳到近似位置。避免擅自扩大首版范围。
5. 真实桌面生产接线仍未做。先核现有宿主的单写入权限、DTO、收件记录、正式库迁移与恢复边界。只做被本线授权的最薄独立增量。遇到需要恢复暂停的生产任务、写真实库或改变共享授权的工作，记录需放行范围，继续独立工作。不能把 CLI 接真 Core 宣称为 Windows 正式客户端已经接通。
6. 复用合成样本 mobile/fixture.py。PDF 第 2 页首行为 page-2 / line-5，重复字幕第 2 条 cue_index=1，26500–29900 ms。必须覆盖中文、emoji、组合字、CRLF、重复文本、错来源、错结果版本、错锚、已提交丢回复后重试、同 ID 不同内容、V2 后仍回 V1、两条续点与并发旧修订冲突、正常重启和旧快照恢复分别验证、撤销、过大包和空间不足。检查业务回执和持久读回，页面打开不算通过。保持失败证据和适用范围。
7. 真机门槛是至少一台 Windows 和一部真实手机。区分同机浏览器、真实手机网页、原生应用与系统分享。断公网，桌面关机，手机强退重开读缓存并能继续收集，再连接回同一原件与解析版。验证权限拒绝、撤销、文件分享、传输中断和空间不足。没有物理设备、Mac 或 Xcode 时分别明确待验，不要伪造，不妨碍独立浏览器和 Core 工作。
8. P1 同网直连尚未实现。仅在 P0 成立且满足权限和安全条件后推进。复用同一业务操作、校验、回执和冲突规则。明确开启、设备及库范围确认、可关闭可撤销、无网或拒绝后退回文件模式。普通局域网 HTTP 不能充当安全生产连接或离线持久性证明。首版不做常驻后台同步、整库镜像、多人编辑、通用远控、账号、云服务、中继或默认资料外发。
9. 收尾只汇报本线。提供工作树、基线和实际提交、修改文件、契约与兼容性、可运行入口、设备及软件版本、实际命令与回执、截图和缺件、冲突点、回退及下步放行条件。分列真 Core 已验、浏览器或合成通过、真手机待验、未做。执行期间保持中文简短进度，出现真实阻塞说明原因并完成其余独立工作。未经新的明确授权不提交到远端、不合并、不发布。
