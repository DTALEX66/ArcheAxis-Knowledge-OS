# Naming Contract V2 — 命名契约 V2（AXW-1302）

> 权威来源：`ArcheAxis_Knowledge_Naming_Audit_and_HERMES_TaskPack_v1_2026-08-12`（只读审计交付）
> 状态：**binding（定死，不可漂移）**。更新需 Owner 明确决策 + 本契约修订记录。
> **2026-10-11 Owner 修订（V2.2）**：对外中文名改为「星环知识系统」。Owner 理由：英文仓库身份包含 OS，中文用「系统」表达。英文产品名、仓库／包／协议标识保持现状；此前「星环知识平台」仅作历史名称保留。
> 关联：`NAMING_CONTRACT_V1.md`（已 SUPERSEDED，仅历史）、`AXW-NAMING-2026-08-12-v1` 任务图
> 审计基线（**HISTORICAL SNAPSHOT**，2026-08-12 记录，不随当前状态改写）：`DTALEX66/archeaxis-workspace` @ `2694d86`。旧值与旧 SHA 一律保留；当前事实见下方「CURRENT REMOTE SNAPSHOT」。

## 0a. CURRENT REMOTE SNAPSHOT（2026-09-18 读回）

> 与上方历史快照分开登记；只写读回当时的事实，不当作永久真值。

| 项 | 值 |
|---|---|
| GitHub 仓库 | `DTALEX66/ArcheAxis-Knowledge-OS`（public，默认分支 `main`） |
| `origin/main` | `44bd821da82d9beeacf4e3c6f581c0fd90521ba4` |
| 远端分支 | 18 个（其中 17 个非 `main`） |
| 打开的 PR | 0 |
| 读回方式 | GitHub REST/`gh` API 读回。本机 `git fetch` 只配置了 SSH 远端，而该 SSH 在当前执行环境被拒（`couldn't create signal pipe`），因此本轮快照**未经本地 fetch 复核**，只声明 API 可见事实 |

历史快照里的 `DTALEX66/archeaxis-workspace` 是 2026-08-12 的仓库名记录。仓库其后恢复为 `ArcheAxis-Knowledge-OS`，`docs/history/repository-consolidation-20261019/truth-snapshots/CURRENT_STATE_TRUTH.md` §3 已固定该正式云端仓库名不再改名。`archeaxis-workspace` **仍然有效**，但只作为 Machine/distribution ID 与 Python distribution 名，不再是 GitHub 仓库名。

## 0. 变更摘要（V1 → V2）

| 项 | V1（SUPERSEDED） | V2（当前 binding） |
|---|---|---|
| 对外英文产品名 | ArcheAxis Learning Workspace | **ArcheAxis Knowledge** |
| 对外中文产品名 | 星轨学习工作台 | **星环知识系统** |
| 内部工作台视图 | （未区分） | **ArcheAxis Learning Workspace**（仅内部视图） |
| 品牌词根 | ArcheAxis | ArcheAxis（不变） |
| 机器身份 | archeaxis-workspace | archeaxis-workspace（不变） |

V1 由 Owner 决策（2026-08-12）降级为历史记录；历史文档保留旧名作 Legacy 语境。

## 1. 固定命名表（唯一权威）

| 层级 | 固定名称 | 规则 |
|---|---|---|
| 品牌词根 | `ArcheAxis` | 固定拼写；禁止任何变形（Archeaxis/Arche Axis/Arche-Axis/ArcheAXIS 等） |
| 对外英文产品名 | `ArcheAxis Knowledge` | README 标题、Release、商店、About、安装器、窗口标题、公开版本——禁止被 `Learning Workspace`/`OS`/`Runtime`/`Platform`/`Star` 替代 |
| 对外中文产品名 | `星环知识系统` | 中文 UI 品牌区、中文文档、官网、商店、白皮书；禁止对外裸用"星环" |
| 中文首次出现 | `星环知识系统（ArcheAxis Knowledge）` | 中文正式文档第一次出现强制使用完整形式 |
| 内部工作台视图 | `ArcheAxis Learning Workspace` | 软件内部工作台 header、Tab、视图元数据；禁止用于 README 标题、Release、安装包、About 主产品名、商店名 |
| 标准版本展示 | `ArcheAxis Knowledge vX.Y.Z` | Release、About、更新日志、构建产物；禁止显示 `ArcheAxis OS v...` 或 `Learning Workspace v...` |
| 项目状态 | `Personal Research Project / 个人研究项目` | 不等同于许可证；许可证独立声明 |
| 固定口号 | `同一份可信知识，人学得更深，AI 用得更准。` | 不允许被旧宣传语替代 |

### 当前品牌图像及历史矢量源

<a id="active-vector-brand"></a>

2026-12-30，Owner 指定使用 `AAOS-Silver-Glass-Assets.zip`。展开栏、P19 展开预览及手机伴侣使用[完整双语原图](../../frontend/src/assets/brand/AAOS-Lockup.png)（1772 × 557）。折叠栏和折叠预览使用[符号原图](../../frontend/src/assets/brand/AAOS-Icon.png)（639 × 545）。保留全部画幅，居中等比显示。按 2026-12-31 用户对浅色侧栏的原色纠正，两种主题、两种材质、折叠状态及设置预览均显示原稿颜色。禁止按主题、壁纸或背景亮度为图像添加调色滤镜、降低透明度或使用混合模式。用户明确选择原图透明叠在现有面板上。各处均不得另铺底色、衬板、渐变或阴影，品牌区域退出壁纸文字衬底逻辑。保留原图自身的光影及透明度，原有标志对比度与行数检查原值另记，避免为达到旧指标重新调色。普通文字与操作控件的可读性要求不变。原生应用和 PWA 的方图标沿用符号全部像素，上下各补 47 行透明边距。Windows ICO 以方图标编码七个规格。

这次替换只改变品牌资源，产品名称、当前壁纸和导航沿用现行决定。原包指纹与逐项来源见[资产清单](../current/AAOS-UI-ASSET-MANIFEST-20261007.json)和[手机共享合同](../current/AAOS-MOBILE-ASSET-CONTRACT.md)。

下列记录仅供回溯。2026-12-29，Owner 确认亲自修改的横版 [AAOS-2.svg](../../frontend/src/assets/brand/AAOS-2.svg) 为当时的横标原件，16,058 字节，SHA-256 `71b6e7860a9ef5e18a6d287919bd042b440273f8d69c53d08e5d0272cb2af327`。保持矢量路径、颜色、字标、比例和完整画幅。上表规定独立的产品名称及可读标签。竖版 `AAOS-1.svg` 属于同套品牌。

当时桌面两种主题和 PWA 使用同源透明玻璃衍生图。常规尺寸为 `AAOS-glass.png`（592 × 354），桌面自 3 dppx 起选用 `AAOS-glass-4K.png`（3840 × 2160 画布）。两图采用新版轮廓和既有玻璃素材，4K 指导出画布尺寸。精确字节与来源见[资产清单](../current/AAOS-UI-ASSET-MANIFEST-20261007.json)和[手机共享合同](../current/AAOS-MOBILE-ASSET-CONTRACT.md)。

[2026-11-28 决定](../current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-vector-brand-20261128)的旧导出仅供历史恢复。旧件 18,083 字节，SHA-256 `07d3a4e5aea9ff7db4f76b28c0bc18d3ff196eadb526650c265c5904df057fcb`，保存在 Git 对象 `348edf5fad6a219dd1829f081c17957fac5f37b7:frontend/src/assets/brand/AAOS-2.svg`。不得以旧字节覆盖新版或作为第二有效指纹。

## 2. 技术身份（目标契约）

| 技术对象 | 标准值 | 当前事实 | 处理方式 |
|---|---|---|---|
| GitHub 仓库 | `DTALEX66/ArcheAxis-Knowledge-OS` | ✅ 当前事实（2026-09-18 API 读回） | 2026-08-12 曾改名为 `archeaxis-workspace`，其后恢复本名；历史链接不改，活跃文档需写 `DTALEX66/ArcheAxis-Knowledge-OS` |
| Machine / distribution ID | `archeaxis-workspace` | ✅ 已完成 | 保持（与仓库名无关） |
| Python distribution | `archeaxis-workspace` | ✅ 已完成（#131） | 保持 |
| CLI | `archeaxis` | ✅ 已完成（#131） | banner 改为对外产品名 |
| Python 根导入包 | `archeaxis` | ⏳ 未实现（app/shared/knowledge_base） | 兼容壳→逐域迁移（AXW-1313/1314）；禁止一次性移动全部模块 |
| 环境变量前缀 | `ARCHEAXIS_*` | 🚧 已迁移（#136），COGNITIVE_* 保留回退 | 新前缀 canonical；旧名至少保留两个稳定版别名 |
| 配置命名空间 | `archeaxis.*` | 仅蓝图 | 版本化迁移与旧键回读 |
| URI | `archeaxis://` | 未实现 | 先注册/解析测试，再公开 |
| API 根 | `/api/v1/` | 🚧 已加双路径（#136） | canonical 路由 + 旧 `/workspace/api/*`、`/kb/*` 兼容 |
| 事件 | `archeaxis.<domain>.<event>.v1` | 未实现 | 双发/双读迁移；数据库旧事件不可重写 |
| Bundle ID 目标 | `com.archeaxis.workspace` | 🚧 已迁移（#136，无外部安装） | 完成安装/升级/卸载/数据目录验证（AXW-1307） |
| Windows 数据目录目标 | `%LOCALAPPDATA%\ArcheAxis\Workspace` | 当前由旧 Tauri identifier / `.hermes` 路径决定 | 备份、迁移、完整性与重启回读后再切换（AXW-1311） |
| 可执行文件 | `ArcheAxis.exe` | 需从真实 bundle 回读 | 保持或在安装器阶段校准 |
| 后台服务 | `archeaxis-local-service` | 当前以 Core/runtime 语义为主 | 新显示名；旧进程/协议兼容 |
| 任务 ID | `AXW-NNN` | 已使用 | 保持 |

## 3. 术语边界

- `Library` 只作为 UI 的"资料库"；不得新建顶层 Python 包 `library`。
- `Runtime` 可作为纯技术实现词（如 `runtime_entrypoint.py`），但不得成为产品名、品牌、一级领域包或可见导航标签。
- `Agent` 可作为外部适配器或历史技术概念；不得成为首页或一级产品空间。
- `Obsidian` 只允许在适配器标识、兼容矩阵、导入导出设置和历史文档出现；主 UI 应使用 `Vault / Markdown / Canvas 兼容` 等中性能力名。
- `HERMES`、`Codex`、`WORK-LAB` 是外部开发/验证工具，不是 ArcheAxis 产品模块。隐藏的工具适配配置可过渡保留，但必须标注 owner、边界和退役策略。
- `ArcheAxis · Star`、`ArcheAxis Star`、`Star` 品牌副标题均已废止（当前 0 次，保持删除状态）。

## 4. 中文风险控制

- 禁止"星环"裸用为独立对外品牌/商店名/一级标题/无障碍标签。
- 公开中文必须用完整词"星环知识系统"。
- 图标可无文字；窗口标题、无障碍标签、下载名、元数据必须用完整产品名。
- 原"元枢""元枢工作台"只留在历史、迁移与兼容说明中。

## 5. 历史名称映射（Legacy/Migration only）

| 旧名称 | 现状 | 允许语境 |
|---|---|---|
| ArcheAxis-Knowledge-OS | **当前 GitHub 仓库名**（2026-08-12 曾改名为 `archeaxis-workspace`，其后恢复） | Git/CI 仓库身份；不得再当作旧名 |
| archeaxis-workspace | 仍有效的 Machine/Python distribution 名（不再是 GitHub 仓库名） | 包元数据、CLI 发布、任务 ID 语境 |
| 星轨学习工作台 / ArcheAxis Learning Workspace | V1 产品名（已降级为内部视图） | 内部视图、历史、迁移、兼容说明 |
| 元枢 / 元枢工作台 | 已弃用 | 历史、迁移、兼容说明 |
| 星环知识平台 | 2026-10-11 由 Owner 改为「星环知识系统」 | 历史记录、既有证据、迁移说明；不再作为当前默认中文展示名 |
| ArcheAxis OS | 旧产品名（曾用于 GitHub 描述/安装器） | 历史记录、测试用例（拒绝场景） |

## 6. 修订记录

| 版本 | 日期 | 变更 | 授权 |
|---|---|---|---|
| V1 | 2026-08-12 | 首次冻结（任务包 AXW-1201） | Owner 任务包裁决 |
| V1.1 | 2026-08-12 | §4 迁移状态更新（#131 Step 1） | Owner 授权 |
| V2 | 2026-08-12 | 新体系：对外 ArcheAxis Knowledge/星环知识平台；Learning Workspace 降为内部视图（AXW-1302） | Owner 明确决策（2026-08-12） |
| V2.1 | 2026-09-18 | 真值修正：§0a 增加 CURRENT REMOTE SNAPSHOT；§2 GitHub 仓库行与 §5 映射改为 `DTALEX66/ArcheAxis-Knowledge-OS`（`archeaxis-workspace` 仅保留为 Machine/Python distribution 名）；旧审计基线标注 HISTORICAL SNAPSHOT。未新增权威、未删旧 SHA | DSH 安全执行包（仅真值修正） |
| V2.2 | 2026-10-11 | 中文对外名改为「星环知识系统」；当前界面与展示契约同步；历史名称／原始证据保留；英文产品名与技术身份保持现状 | Owner 明确决定「改成星环知识系统，修改」，理由「英文都是 OS 了」 |
