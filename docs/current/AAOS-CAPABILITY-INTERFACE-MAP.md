# AAOS 能力与界面注册映射（535 条，真实实现状态矩阵）

**as-of 2026-12-27 · 证据截至基线 `88593db3d84934e68e2ca112923f530370e81031` 与 2026-12-27 本机最终验收收据 · 派生投影，不是运行验收收据。**

**基线边界：** 截至基线 `88593db3`；本轮修复（Python 测试、前端/P19、重建宿主等）结果见[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227)，本文件不把后续修复回填为已验证，也不代替新回执。若新同版回执关闭了本文件中的失败项，以唯一执行记录为准并由 Lead 重新生成/注明；`RUNTIME_VERIFIED` 的 22 条来自该基线 2026-12-27 收据的页面级原生限定 264/264，不是新宿主回执。
页面组件、组件许可和静态 Core 命令按本次检出的前端源码生成。完整 Git、浅检出与源码包使用同一组文件。这些静态字段不改变原有验收状态。

本文件回答“每个既有能力/职责/方向/未来项登记在哪里、当前到底做到哪一步、依据是什么”，不新增能力 ID、菜单、按钮或第二套界面。唯一执行记录见[当前实施进度](AAOS-UI-FIRST-EXECUTION-20261009.md#ui-placement-20261229)。12 月 27 日的[开放缺口](AAOS-OPEN-GAPS-20261227.md)仅供追溯，当前任务由活动指针所选决定界定。

## 1. 口径与边界

- 基线为[能力与界面位置投影](AAOS-CAPABILITY-INTERFACE-PLACEMENT.json)的 **535 条唯一 ID**：350 SOURCE_REGISTERED / 104 PARTIAL / 81 NOT_EXECUTED，含 26 个未来扩展（F01–F26）与 22 个页面职责（UI-01–UI-22）。
- 来源计数：兼容方向 185、原始能力 186、平台特色 72、教学情境 11、未来扩展 26、蓝图交叉项 13、调研补充 20、页面职责 22。
- **535 位置映射不等于 535 全通过**。placement 的 `leafExecutionQualifiedHere=0`，且 535 条 `actualLeafExecutionQualified` 全部为 `false`；research03 的 `standaloneExecutionEvidence` 为 UNKNOWN（350）或 HISTORICAL_ONLY_CURRENT_UNVERIFIED（185）。
- 本文件中的 `RUNTIME_VERIFIED` 仅 22 条，且全部是 UI-01–UI-22 **页面职责的页面级限定回执**：2026-12-27 收据的原生限定 264/264 视图（活动页面、布局、可见提醒、底部可达性自动条件），不是叶能力执行、不是最终视觉签收。`AUTOMATED_FLOW_VERIFIED` 当前 0 条。
- [SUP-053](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-ui-placement-20261229) 修订业务归属和接口。原 placement 冻结 ID、历史登记页与证据。现行业务页、二级业务、子抽屉或对象容器由[逐项规则](../../scripts/maintenance/capability_business_positions.py)派生。未接入项描述将来的容器，不能据此显示执行按钮。P23 仅聚合四库引用，无新增能力 ID。P02、P16、P22 借用原件查询，P23 的查询、预览、整理和共享调用链见[接线记录](AAOS-BACKEND-A-WIRING-HANDOFF.md)。P16 互通资格仅查历史，185 行的命令列留空。原件只读检查与人工教学交换不计其他页面的编辑命令。
- **目标用户**按落点页面组（日常知识/人类学习/AI 知识与学习/资源与完整能力/系统与可靠性）归纳，**使用场景**由对象宿主及原登记名称组成；二者是工程分类与登记上下文，不是独立用户研究或真人验收证据。
- 组件列只写能从当前落点页源码直接导入语句核到的模块/组件：`mature_ui_components` 来自账本已登记 UI 依赖，`functional_components` 来自落点页直接导入的仓库业务组件；它们都是**页面级**证据，不代表本条叶能力专属或已接入。未接/参考/未来项只写“落点页仅参考”，不得读成已实现。

## 2. 真实实现状态矩阵

| 真实状态 | 四态 | 条数 | 含义与判定依据 |
| --- | --- | ---: | --- |
| `RUNTIME_VERIFIED` | 已真实实现（限声明范围） | 22 | 同版原生限定回执；仅 UI-01..UI-22 页面级（264/264 视图），不含叶级业务。 |
| `AUTOMATED_FLOW_VERIFIED` | 已真实实现（自动化流程） | 0 | 有同版自动化流程回执并映射到该条；当前 0。 |
| `UI_ENTRY_ONLY` | 部分实现（仅入口/族声明） | 117 | 有正式页面/对象上下文与能力族声明；族声明 core_native/worker_backed；叶级运行未独立验证。 |
| `PARTIAL` | 部分实现 | 104 | 兼容方向历史有部分回执（104 条）；仅登记版本，当前未复验。 |
| `NOT_IMPLEMENTED` | 尚未实现 | 69 | 原始能力所属能力族声明 not_implemented（6 族）；无叶级实现。 |
| `NOT_EXECUTED` | 尚未实现（未执行） | 81 | 兼容方向历史未执行（81 条）；不是已实现。 |
| `REFERENCE_ONLY` | 尚未实现（仅参考） | 72 | 平台特色仅参考；无独立入口/验收/执行。 |
| `DESIGN_INTENT_ONLY` | 尚未实现（仅设计意图） | 44 | 调研补充/蓝图交叉/教学情境，仅设计意图；未验。 |
| `PLANNED` | 未来规划 | 26 | F01–F26 未来扩展；未注册/未启用/未授权/未执行。 |

**四态汇总：** 部分实现（仅入口/族声明） 117；已真实实现（限声明范围） 22；尚未实现 69；尚未实现（仅参考） 72；尚未实现（仅设计意图） 44；未来规划 26；部分实现 104；尚未实现（未执行） 81。

> 注意：`UI_ENTRY_ONLY` 的 117 条只是“有入口/族声明”，不是已实现；`PARTIAL` 的 104 条是历史互通方向的部分回执，不是本候选已通过。`RUNTIME_VERIFIED` 的 22 条是页面级，不可外推为叶能力。

### 2.1 正式业务页与原登记页

| 页面 | 现行业务位置 | 历史登记 |
| --- | ---: | ---: |
| GLOBAL-COLLAB | 12 | 12 |
| P01 | 1 | 1 |
| P02 | 37 | 39 |
| P03 | 21 | 24 |
| P04 | 10 | 10 |
| P05 | 44 | 44 |
| P06 | 12 | 12 |
| P07 | 23 | 23 |
| P08 | 3 | 3 |
| P09 | 3 | 3 |
| P10 | 4 | 4 |
| P11 | 15 | 15 |
| P12 | 4 | 4 |
| P13 | 22 | 22 |
| P14 | 6 | 7 |
| P15 | 10 | 10 |
| P16 | 238 | 231 |
| P17 | 2 | 2 |
| P18 | 1 | 1 |
| P19 | 25 | 25 |
| P20 | 6 | 6 |
| P21 | 28 | 29 |
| P22 | 8 | 8 |

历史登记与 placement `coverage.byLandingPage` 一致。8 项未实现能力按业务语义调整当前落点，原页证据不迁移。

- `CAP-0100#11` P03 → P16 · 互通资格中的平台方向与差异
- `CAP-0100#15` P03 → P16 · 互通资格中的平台方向与差异
- `CAP-0100#18` P03 → P16 · 互通资格中的平台方向与差异
- `CAP-0100#12` P02 → P16 · 互通资格中的平台方向与差异
- `CAP-0100#19` P02 → P16 · 互通资格中的平台方向与差异
- `CAP-0100#17` P21 → P16 · 互通资格中的平台方向与差异
- `CAP-0100#13` P05 → P16 · 互通资格中的平台方向与差异
- `CAP-0070#9` P14 → P05 · 实验记录与仿真结果中的逐形态安全核验

### 2.2 页面级运行回执（不提升叶级）

| 范围 | 实际结果（2026-12-27 收据） | 不证明 |
| --- | --- | --- |
| 原生限定 | 264/264 视图通过；已退役的历史验收范围为 1280×800 / 1600×900 / 1920×1080 × 白/黑 × 玻璃/扁平 × 22 页；活动页面、布局、可见提醒、底部可达性自动条件。现行桌面验收仅限 1280×800 默认窗口和 1920×1080 全屏；原生限定 PASS；非最终视觉签收 | 叶级业务、安装版、最终视觉签收 |
| 浏览器 | 264/264 路由视图与 44 滚动区域通过；8 个页面出现读取异常；不等同原生或最终验收 | 原生或最终验收 |
| 动作中心点 | 1420/1432 命中；P19 在 1920×1080 四种风格每次 11/14 | 人工可达性与视觉签收 |
| 测试分项 | 最近分项记录 536 通过 / 3 失败 / 2 跳过（非一次全量通过） | 全量 pytest 绿 |

完整说明、失败归因与未验项见[开放缺口](AAOS-OPEN-GAPS-20261227.md)及[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227)。 上述数字绑定基线 `88593db3` 与 2026-12-27 收据；本轮重建宿主/修复的新结果以唯一执行记录为准。

## 3. 535 条全量清单

下表覆盖全部 535 条，可按 ID 或名称检索；`依据`列为压缩摘要，完整依据在 CSV `status_basis`。

**CSV 字段索引（每行 535 条同一结构）：** `id`（唯一能力/职责/方向 ID）、`label`、`source`（原始能力/兼容方向/平台特色/未来扩展/页面职责/调研补充/蓝图交叉项/教学情境）、`entry_state`（350/104/81 原口径）、`evidence_boundary`、`family_id` / `family_declaration`（16 族声明）、`business_owner`（一级/二级/落点业务归属）、`target_user`（按页面组归纳）、`usage_scenario`、`object_context`、`l1` / `l2` / `l3_position`（一级工作区/二级菜单/三级页面或操作位置）、`registered_page`（原登记）、`landing_page`（现行业务页）、`landing_page_title`（该页冻结职责名，现行入口见 `l1`、`l2`、`l3_position`）、`host_evidence_files`（宿主及 AI 页面按实际子组件区分的证据文件）、`source_version`（固定版本与来源）、`interface_input` / `interface_output`（输入与输出）、`permission` / `failure_fallback`（授权和失败降级）、`display_status`（对用户的登记状态）、`carrier`（主业务面/图谱/阅读器·编辑器/专业画布/弹窗/扩展槽等）、`frontend_component`（落点源组件与分发器）、`mature_ui_components`（页面级成熟 UI 组件、版本、许可证、账本 ID）、`functional_components`（落点页直接导入的业务组件）、`component_scope`、`backend_interface_evidence`（叶级或族级接口证据）、`page_core_commands`（页面命令上下文，AI 页区分实际挂载分支，互通方向无命令，不代表叶级接入）、`data_structure`、`permission_boundary`、`acceptance_case`、`state`（真实状态）、`four_state`（四态）、`status_basis`（完整依据）、`status_basis_short`、`leaf_runtime_qualified`（全部 false）、`research_standalone_evidence`、`placement_evidence_file`、`source_version_license`、`notes`。

| ID | 能力/职责/方向 | 来源 | 落点 | 承载方式 | 四态 | 真实状态 | 依据（摘要） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `CAP-0120#7` | 浅色 / 深色 / 专注阅读 | 原始能力 | P19 设置 › 通用与外观 › 主题与阅读偏好 | 主业务面（设置） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0120 core_native（atlas/map）；叶级未验 |
| `UI-01` | 今日工作台 | 页面职责 | P01 工作台 › 今日概览 › 继续与最近打开 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `CAP-0010#1` | 原件与指纹存储 | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的导入 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0010 core_native（atlas/map）；叶级未验 |
| `CAP-0010#2` | 捕获与导入 | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的导入 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0010 core_native（atlas/map）；叶级未验 |
| `CAP-0010#8` | 来源谱系 | 原始能力 | P20 资料库 › 阅读与校对 › 版本与历史 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0010 core_native（atlas/map）；叶级未验 |
| `CAP-0100#14` | AFFiNE / AppFlowy / Outline / Docmost / Wiki.js / BookStack | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的平台方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0100#16` | Evernote / OneNote / 语雀 / 飞书 / Confluence | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的平台方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `UI-02` | 知识库 | 页面职责 | P02 资料库 › 资料与知识 › 全部内容与集合文档 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `H08` | Obsidian · 相对路径 | 平台特色 | P16 资料库 › 导入导出与互通 › 原件与转换中的导入 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H20` | Joplin · 归档 | 平台特色 | P16 资料库 › 导入导出与互通 › 原件与转换中的导入 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H35` | AFFiNE · 快照 | 平台特色 | P16 资料库 › 导入导出与互通 › 原件与转换中的导入 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H47` | Evernote · 资源 | 平台特色 | P16 资料库 › 导入导出与互通 › 原件与转换中的导入 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H53` | Confluence · 空间 | 平台特色 | P16 资料库 › 导入导出与互通 › 原件与转换中的导入 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H60` | Git Repository · 提交 | 平台特色 | P16 资料库 › 导入导出与互通 › 原件与转换中的导入 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `CAP-0020#1` | TXT / Markdown | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#2` | 文本PDF / 扫描PDF | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#3` | 图片 / OCR | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#4` | DOCX / PPTX / XLSX | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#5` | HTML / 网页 | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#6` | CSV / TSV | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#7` | JSON / JSONL / YAML / TOML / XML | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#8` | JSON Canvas | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#9` | 音频 / ASR | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#10` | 视频 / 字幕 / 抽帧 | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#12` | EPUB / EML | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#13` | ZIP / TAR清点 | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#14` | 旧Office / ODF / MHTML可选引擎 | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#15` | 结构转换与锚点 | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0020#16` | 转换损失与失败详情 | 原始能力 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0030#2` | 识别忠实度 | 原始能力 | P03 资料库 › 阅读与校对 › 原件对读 | 阅读器/编辑器 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0030 worker_backed（atlas/map）；叶级未验 |
| `BLUE-9` | 01、02 文档 | 蓝图交叉项 | P16 资料库 › 导入导出与互通 › 原件与转换中的识别和转换结果 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `NEW-16` | 音画对读 | 调研补充 | P03 资料库 › 阅读与校对 › 原件对读 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0010#5` | 不可变版本 | 原始能力 | P20 资料库 › 阅读与校对 › 版本与历史 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0010 core_native（atlas/map）；叶级未验 |
| `CAP-0010#6` | 原件与解释分开 | 原始能力 | P03 资料库 › 阅读与校对 › 正文与草稿 | 阅读器/编辑器 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0010 core_native（atlas/map）；叶级未验 |
| `CAP-0010#7` | 普通草稿先保存 | 原始能力 | P03 资料库 › 阅读与校对 › 正文与草稿 | 阅读器/编辑器 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0010 core_native（atlas/map）；叶级未验 |
| `CAP-0030#3` | 专业依据 | 原始能力 | P03 资料库 › 阅读与校对 › 属性与引用中的依据和批注 | 阅读器/编辑器 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0030 worker_backed（atlas/map）；叶级未验 |
| `CAP-0030#6` | 适用时间与范围 | 原始能力 | P03 资料库 › 阅读与校对 › 属性与引用中的依据和批注 | 阅读器/编辑器 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0030 worker_backed（atlas/map）；叶级未验 |
| `CAP-0100#11` | Markdown / Obsidian / JSON Canvas | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的平台方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0100#15` | Anytype / Trilium | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的平台方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0100#18` | Apple Notes / Bear / Craft / Heptabase | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的平台方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `H01` | Markdown Folder · 语法 | 平台特色 | P03 资料库 › 阅读与校对 › 正文与草稿 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H02` | Markdown Folder · 方言 | 平台特色 | P03 资料库 › 阅读与校对 › 正文与草稿 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H12` | Obsidian · 排版 | 平台特色 | P03 资料库 › 阅读与校对 › 正文与草稿 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H19` | SiYuan 思源 · 另存副本 | 平台特色 | P03 资料库 › 阅读与校对 › 正文与草稿 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H44` | Anytype · 段落 | 平台特色 | P03 资料库 › 阅读与校对 › 正文与草稿 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H46` | Trilium · 列表 | 平台特色 | P03 资料库 › 阅读与校对 › 正文与草稿 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H49` | OneNote · 节 | 平台特色 | P03 资料库 › 阅读与校对 › 正文与草稿 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H54` | Confluence · 普通段 | 平台特色 | P03 资料库 › 阅读与校对 › 正文与草稿 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H61` | Apple Notes · 字符位置 | 平台特色 | P03 资料库 › 阅读与校对 › 正文与草稿 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `NEW-02` | 合并重复项 | 调研补充 | P02 资料库 › 原件与转换 › 关联原件的重复项 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0100#12` | Notion / 思源 / Joplin / Logseq | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的平台方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0100#19` | Tana / Capacities / RemNote / Roam持续发现 | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的平台方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `H03` | Obsidian · 行内与属性 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H04` | Obsidian · 父子标签 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H05` | Obsidian · 标签视图 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H06` | Obsidian · 属性 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H07` | Obsidian · 旧字段 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H10` | Obsidian · Bases | 平台特色 | P02 资料库 › 资料与知识 › 全部内容的筛选视图 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H14` | Notion · 页面与资源 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容与集合文档 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H15` | Notion · 视图 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容的筛选视图 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H21` | Joplin · 标签 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H22` | Logseq · 层级 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容与集合文档 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H24` | Logseq · 属性检索 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H36` | AppFlowy · 文件夹 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容与集合文档 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H37` | AppFlowy · 视图改名 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容的筛选视图 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H38` | AppFlowy · 视图恢复 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容的筛选视图 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H39` | Outline · 目录包 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容与集合文档 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H40` | Docmost · 页面树 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容与集合文档 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H41` | Wiki.js · 本地化 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容与集合文档 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H42` | BookStack · 书籍 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容与集合文档 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H43` | BookStack · 标签值 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H45` | Anytype · 类型关系 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H48` | Evernote · 原标签 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H50` | 语雀 · 公开目录 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容与集合文档 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H63` | Craft · 公开集合 | 平台特色 | P02 资料库 › 资料与知识 › 全部内容与集合文档 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H65` | Tana · 超标签 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H66` | Capacities · 对象 | 平台特色 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `NEW-01` | 我的视图 | 调研补充 | P02 资料库 › 资料与知识 › 全部内容的筛选视图 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0010#3` | 来源身份 | 原始能力 | P20 资料库 › 阅读与校对 › 版本与历史 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0010 core_native（atlas/map）；叶级未验 |
| `CAP-0020#11` | SRT / VTT | 原始能力 | P03 资料库 › 阅读与校对 › 原件对读 | 阅读器/编辑器 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0110#1` | 独立全文检索 | 原始能力 | P02 资料库 › 资料与知识 › 全部内容的检索结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `CAP-0110#2` | 中文检索策略 | 原始能力 | P02 资料库 › 资料与知识 › 全部内容的检索结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `CAP-0110#3` | 语义检索模型与内容分段 | 原始能力 | P02 资料库 › 资料与知识 › 全部内容的检索结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `CAP-0110#4` | 混合检索与结果重排 | 原始能力 | P02 资料库 › 资料与知识 › 全部内容的检索结果 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `CAP-0110#7` | 别名 / 消歧 / 类型关系 | 原始能力 | P02 资料库 › 资料与知识 › 保存版标签与对象属性 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `CAP-0110#11` | 版本依赖影响 | 原始能力 | P20 资料库 › 阅读与校对 › 版本与历史 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `CAP-0120#5` | 快捷键与深链接 | 原始能力 | P03 资料库 › 阅读与校对 › 属性与引用中的定位 | 阅读器/编辑器 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0120 core_native（atlas/map）；叶级未验 |
| `F10` | Kiwix 离线检索、Webrecorder / ReplayWeb.page 网页快照、SearXNG 候选、Wikidata 仅线索 | 未来扩展 | P02 资料库 › 原件与转换 › 全部原件的离线快照 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `BLUE-1` | 01、04、10 · TALOS 资料分诊交互参考／Obsidian 互通候选 | 蓝图交叉项 | P02 资料库 › 资料与知识 › 全部内容的检索结果 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `BLUE-10` | 02、04 识别与研究 | 蓝图交叉项 | P02 资料库 › 原件与转换 › 全部原件的离线快照 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `BLUE-11` | 03、06 检索与复用 | 蓝图交叉项 | P02 资料库 › 资料与知识 › 全部内容的检索结果 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `UI-20` | 版本、来源与历史 | 页面职责 | P20 资料库 › 阅读与校对 › 版本与历史 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `NEW-03` | 批注重定位 | 调研补充 | P03 资料库 › 阅读与校对 › 属性与引用中的依据和批注 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0010#4` | 稳定对象编号 | 原始能力 | P03 资料库 › 阅读与校对 › 属性与引用中的定位 | 阅读器/编辑器 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0010 core_native（atlas/map）；叶级未验 |
| `CAP-0110#5` | 页面 / 块引用 | 原始能力 | P03 资料库 › 阅读与校对 › 属性与引用中的定位 | 阅读器/编辑器 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `CAP-0110#6` | 双链 / 反链 | 原始能力 | P04 学习库 › 双链与图谱 › 双链、反链与未解决引用 | 图谱 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `UI-03` | 阅读与编辑 | 页面职责 | P03 资料库 › 阅读与校对 › 正文与草稿 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `UI-04` | 双链与知识图谱 | 页面职责 | P04 学习库 › 双链与图谱 › 双链、反链与未解决引用 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `H09` | Obsidian · 双链 | 平台特色 | P04 学习库 › 双链与图谱 › 双链、反链与未解决引用 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H11` | Obsidian · 块嵌入 | 平台特色 | P04 学习库 › 双链与图谱 › 双链、反链与未解决引用 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H18` | SiYuan 思源 · 只读原生块 | 平台特色 | P04 学习库 › 双链与图谱 › 双链、反链与未解决引用 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H23` | Logseq · 嵌入 | 平台特色 | P04 学习库 › 双链与图谱 › 双链、反链与未解决引用 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H25` | Logseq · 跨区复用 | 平台特色 | P04 学习库 › 双链与图谱 › 双链、反链与未解决引用 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H68` | Roam Research · 嵌套块 | 平台特色 | P04 学习库 › 双链与图谱 › 双链、反链与未解决引用 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `CAP-0100#17` | RAGFlow / FastGPT / MaxKB / Dify / WeKnora / Git研发资料 | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的平台方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0110#10` | 局部图谱 | 原始能力 | P04 学习库 › 双链与图谱 › 局部图谱 | 图谱 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `CAP-0160#2` | 画布 | 原始能力 | P21 学习库 › 画布与表达 › 画布、节点与连线 | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0160 not_implemented（atlas/map）；未实现 |
| `CAP-0160#3` | 关系图 / 分步 / 对照 | 原始能力 | P21 学习库 › 画布与表达 › 画布、节点与连线 | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0160 not_implemented（atlas/map）；未实现 |
| `CAP-0160#7` | 布局与知识真值分开 | 原始能力 | P21 学习库 › 画布与表达 › 画布、节点与连线 | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0160 not_implemented（atlas/map）；未实现 |
| `UI-21` | 画布与视觉表达 | 页面职责 | P21 学习库 › 画布与表达 › 画布、节点与连线 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `H55` | RAGFlow · 工作流图 | 平台特色 | P21 学习库 › 画布与表达 › 画布、节点与连线 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H58` | Dify · 管线 | 平台特色 | P21 学习库 › 画布与表达 › 画布、节点与连线 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H64` | Heptabase · 画布 | 平台特色 | P21 学习库 › 画布与表达 › 画布、节点与连线 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H69` | JSON Canvas · 连线 | 平台特色 | P21 学习库 › 画布与表达 › 画布、节点与连线 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H70` | JSON Canvas · 路径 | 平台特色 | P21 学习库 › 画布与表达 › 画布、节点与连线 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H71` | Logseq DB · 数据库图 | 平台特色 | P21 学习库 › 画布与表达 › 画布、节点与连线 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `CAP-0100#1` | 功能等价 | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0100#2` | 数据兼容 | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0100#6` | 基准 / 三方差异 / tombstone | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0100#7` | 冲突与恢复 | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0100#10` | 无损 / 等价 / 保全 / 有损 / 阻塞 / 未验证 | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0110#8` | 未解决引用 | 原始能力 | P04 学习库 › 双链与图谱 › 双链、反链与未解决引用 | 图谱 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `CAP-0140#5` | 三方冲突与撤回 | 原始能力 | P20 资料库 › 阅读与校对 › 版本与历史中的冲突比较 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0140 core_native（atlas/map）；叶级未验 |
| `F25` | 外部工具的双向/增量/三方语义等价、跨平台公式、时间单位、完整媒体交换包 | 未来扩展 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `UI-16` | 导入、导出与互通 | 页面职责 | P16 资料库 › 导入导出与互通 › 原件与转换中的导入 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `H13` | Obsidian · 增量 | 平台特色 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H16` | Notion · 工作区 | 平台特色 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H17` | Notion · 接口 | 平台特色 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H51` | 飞书文档/知识库 · 有序块 | 平台特色 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H52` | 飞书文档/知识库 · 修改提案 | 平台特色 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H62` | Bear · 同号冲突 | 平台特色 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H72` | Logseq DB · 跨模式 | 平台特色 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `NEW-17` | 再利用条件 | 调研补充 | P16 资料库 › 导入导出与互通 › 文档导出中的再利用条件 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0040#1` | 诊断 | 原始能力 | P06 学习库 › 继续学习 › 学习记录与建议 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#2` | 先修与误区 | 原始能力 | P06 学习库 › 继续学习 › 学习记录与建议 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#3` | 可解释路线 | 原始能力 | P06 学习库 › 继续学习 › 学习记录与建议 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#4` | 认知负荷 | 原始能力 | P06 学习库 › 继续学习 › 学习记录与建议 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#11` | 元认知 | 原始能力 | P06 学习库 › 继续学习 › 学习记录与建议 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#13` | 学习画像 | 原始能力 | P06 学习库 › 继续学习 › 学习记录与建议 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#14` | 长期巩固 | 原始能力 | P06 学习库 › 继续学习 › 复习计划与负荷 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#15` | 学习画像、训练方案与学习事件 | 原始能力 | P06 学习库 › 继续学习 › 学习记录与建议 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#16` | 真实学习与模拟分开 | 原始能力 | P06 学习库 › 继续学习 › 学习记录与建议 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `UI-06` | 学习路径 | 页面职责 | P06 学习库 › 继续学习 › 学习记录与建议 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `NEW-04` | 辅助阅读 | 调研补充 | P06 学习库 › 知识 › 直接阅读中的阅读辅助 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0060#1` | 学习内容编排与教学生成 | 原始能力 | P07 学习库 › 课程 › 课程与课堂 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0060#2` | 课程目标与先修 | 原始能力 | P08 学习库 › 学习内容与进阶编辑 › 学习目标与资料 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0060#3` | 固定知识与来源引用 | 原始能力 | P07 学习库 › 课程 › 课程与课堂 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0060#5` | 教学需求 | 原始能力 | P08 学习库 › 学习内容与进阶编辑 › 学习目标与资料 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0060#6` | 表达方案 | 原始能力 | P09 学习库 › 学习内容与进阶编辑 › 讲解方案与预览 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `BLUE-3` | 05 · 新课增强提示词 | 蓝图交叉项 | P09 学习库 › 学习内容与进阶编辑 › 讲解方案与预览 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `UI-08` | 教学需求 | 页面职责 | P08 学习库 › 学习内容与进阶编辑 › 学习目标与资料 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `UI-09` | 表达方案审阅 | 页面职责 | P09 学习库 › 学习内容与进阶编辑 › 讲解方案与预览 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `CAP-0040#8` | 主动训练 | 原始能力 | P11 学习库 › 练习与复盘 › 练习与评估 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#10` | Teach-back | 原始能力 | P11 学习库 › 练习与复盘 › 复述与讲解 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#12` | 错误反馈 | 原始能力 | P12 学习库 › 练习与复盘 › 反馈与修订 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0060#4` | 图文与结构化场景 | 原始能力 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0060#8` | 讲解与对照 | 原始能力 | P07 学习库 › 课程 › 课程与课堂 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0060#10` | 进度与依赖 | 原始能力 | P07 学习库 › 课程 › 课程与课堂 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0060#13` | 反馈分责与版本修订 | 原始能力 | P12 学习库 › 练习与复盘 › 反馈与修订 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0070#7` | 学习事件 | 原始能力 | P12 学习库 › 练习与复盘 › 同一对象的练习与复习事件记录 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0070 not_implemented（atlas/map）；未实现 |
| `CAP-0160#1` | 可视化 | 原始能力 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0160 not_implemented（atlas/map）；未实现 |
| `UI-07` | 课程与视觉教学 | 页面职责 | P07 学习库 › 课程 › 课程与课堂 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `UI-11` | 练习与 Teach-back | 页面职责 | P11 学习库 › 练习与复盘 › 练习与评估 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `UI-12` | 反馈与修订 | 页面职责 | P12 学习库 › 练习与复盘 › 反馈与修订 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `CAP-0060#11` | 离线降级 | 原始能力 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0060#14` | 音视频 / PBL / coding 等形态分别验收 | 原始能力 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0070#1` | 动态解释 | 原始能力 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0070 not_implemented（atlas/map）；未实现 |
| `CAP-0130#7` | 外部内容静态可信呈现 | 原始能力 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0130 not_implemented（atlas/map）；未实现 |
| `CAP-0140#8` | 单人离线优先 | 原始能力 | P07 学习库 › 课程 › 课程与课堂 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0140 core_native（atlas/map）；叶级未验 |
| `CAP-0160#4` | 教学表达 | 原始能力 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0160 not_implemented（atlas/map）；未实现 |
| `CAP-0160#8` | 可信本地呈现 | 原始能力 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0160 not_implemented（atlas/map）；未实现 |
| `CAP-0160#9` | 离线文本降级 | 原始能力 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0160 not_implemented（atlas/map）；未实现 |
| `BLUE-2` | 05 · 学习与表达／互动教材 | 蓝图交叉项 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `DEMO-2D` | 二维动态解释 | 教学情境 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（教学情境）；设计/调研参考；未验 |
| `DEMO-VIDEO` | 停题视频 | 教学情境 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（教学情境）；设计/调研参考；未验 |
| `DEMO-WEB` | 网页课件 | 教学情境 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（教学情境）；设计/调研参考；未验 |
| `DEMO-LOCAL` | 离线包 | 教学情境 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（教学情境）；设计/调研参考；未验 |
| `DEMO-LIVE` | LiveBook / 可执行活页 | 教学情境 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（教学情境）；设计/调研参考；未验 |
| `DEMO-ROOM` | 在线课堂 | 教学情境 | P07 学习库 › 课程 › 课程与课堂 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（教学情境）；设计/调研参考；未验 |
| `NEW-18` | 无障碍课件 | 调研补充 | P07 学习库 › 互动课件 › 课件预览与互动场景 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0040#6` | 间隔复习 | 原始能力 | P11 学习库 › 练习与复盘 › 练习与复习中的卡片自评，复习队列见 P06 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#7` | 主动提取 | 原始能力 | P11 学习库 › 练习与复盘 › 练习与复习中的卡片自评，复习队列见 P06 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0040#9` | 技能实战 | 原始能力 | P11 学习库 › 练习与复盘 › 练习与评估 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0060#9` | 练习 / 评分 / rubric | 原始能力 | P11 学习库 › 练习与复盘 › 练习与评估 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `DEMO-FLIP` | 闪卡与错题 | 教学情境 | P11 学习库 › 练习与复盘 › 练习与复习中的卡片自评，复习队列见 P06 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（教学情境）；设计/调研参考；未验 |
| `DEMO-SPACE` | 间隔复习与空间记忆 | 教学情境 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（教学情境）；设计/调研参考；未验 |
| `H30` | Anki · 填空 | 平台特色 | P11 学习库 › 练习与复盘 › 练习与复习中的卡片自评，复习队列见 P06 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H31` | Anki · 普通卡 | 平台特色 | P11 学习库 › 练习与复盘 › 练习与复习中的卡片自评，复习队列见 P06 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H32` | Anki · 文本身份 | 平台特色 | P11 学习库 › 练习与复盘 › 练习与复习中的卡片自评，复习队列见 P06 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H33` | Anki · 牌组 | 平台特色 | P11 学习库 › 练习与复盘 › 练习与复习中的卡片自评，复习队列见 P06 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H34` | Anki · 集合 | 平台特色 | P11 学习库 › 练习与复盘 › 练习与复习中的卡片自评，复习队列见 P06 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H67` | RemNote · 卡片 | 平台特色 | P11 学习库 › 练习与复盘 › 练习与复习中的卡片自评，复习队列见 P06 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `NEW-05` | 迁移挑战 | 调研补充 | P11 学习库 › 练习与复盘 › 练习与评估 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `NEW-06` | 复习负荷 | 调研补充 | P06 学习库 › 继续学习 › 复习计划与负荷 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0040#5` | 记忆编码 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0040 core_native（atlas/map）；叶级未验 |
| `CAP-0080#1` | 场景、房间、位置与路线 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0080#2` | 知识宫殿 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0080#3` | 2D / 文本降级 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0080#4` | 2.5D / 3D布局 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0080#5` | 知识编号与位置 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0080#6` | 布局版本 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0080#7` | 资源许可 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0080#8` | 设备输入 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0080#9` | 学习事件与重启保存 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的位置与学习事件（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0080#10` | VR / AR / XR | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0080#11` | Three.js / R3F候选 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0080#12` | Godot / OpenXR候选 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0080 not_implemented（atlas/map）；未实现 |
| `CAP-0160#5` | 记忆地图 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0160 not_implemented（atlas/map）；未实现 |
| `CAP-0160#6` | 空间投影 | 原始能力 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 专业画布 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0160 not_implemented（atlas/map）；未实现 |
| `DEMO-3D` | 三维热点 | 教学情境 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（教学情境）；设计/调研参考；未验 |
| `DEMO-XR` | 3D / XR 记忆路线 | 教学情境 | P21 学习库 › 画布与表达 › 空间 XR 场景说明中的记忆地图与空间投影（当前仅文字） | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（教学情境）；设计/调研参考；未验 |
| `CAP-0060#7` | 交付登记与用途采用 | 原始能力 | P10 学习库 › 学习内容与进阶编辑 › 学习内容与版本 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0060#12` | 保存与迁出 | 原始能力 | P10 学习库 › 学习内容与进阶编辑 › 学习内容与版本 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0060 worker_backed（atlas/map）；叶级未验 |
| `CAP-0100#8` | 人工课程包交换 | 原始能力 | P16 资料库 › 导入导出与互通 › 人工教学交换 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0100#9` | 五类内容交换方式 | 原始能力 | P16 资料库 › 导入导出与互通 › 人工教学交换 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `BLUE-12` | 05、10 学习与互通 | 蓝图交叉项 | P10 学习库 › 学习内容与进阶编辑 › 学习内容与版本 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `UI-10` | 交付登记与版本 | 页面职责 | P10 学习库 › 学习内容与进阶编辑 › 学习内容与版本 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `CAP-0030#1` | 来源锚点 | 原始能力 | P05 研究库 › 文献与证据 › 文献与批注中的引用 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0030 worker_backed（atlas/map）；叶级未验 |
| `CAP-0030#4` | 支持与反证 | 原始能力 | P05 研究库 › 专题研究 › 证据对照 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0030 worker_backed（atlas/map）；叶级未验 |
| `CAP-0030#5` | 争议与不确定 | 原始能力 | P05 研究库 › 专题研究 › 证据对照 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0030 worker_backed（atlas/map）；叶级未验 |
| `CAP-0030#7` | 来源独立性 | 原始能力 | P05 研究库 › 文献与证据 › 文献与批注中的引用 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0030 worker_backed（atlas/map）；叶级未验 |
| `CAP-0030#8` | 用户采用独立判断 | 原始能力 | P05 研究库 › 结论与成果 › 记录判断与修订 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0030 worker_backed（atlas/map）；叶级未验 |
| `CAP-0070#6` | 结果与实验记录 | 原始能力 | P05 研究库 › 实验与仿真 › 实验记录与仿真结果 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0070 not_implemented（atlas/map）；未实现 |
| `CAP-0090#1` | 研究问题与范围 | 原始能力 | P05 研究库 › 专题研究 › 证据对照中的研究问题 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0090 core_native（atlas/map）；叶级未验 |
| `CAP-0090#3` | 假设与反证 | 原始能力 | P05 研究库 › 研究方案与方法 › 假设与论证 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0090 core_native（atlas/map）；叶级未验 |
| `UI-05` | 研究空间 | 页面职责 | P05 研究库 › 专题研究 › 证据对照中的研究问题 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `CAP-0090#7` | Crossref / OpenAlex | 原始能力 | P05 研究库 › 文献与证据 › 公开检索 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0090 core_native（atlas/map）；叶级未验 |
| `CAP-0090#8` | Zotero / PaperQA2 | 原始能力 | P05 研究库 › 文献与证据 › 文献与批注中的引用 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0090 core_native（atlas/map）；叶级未验 |
| `CAP-0100#13` | Zotero / Anki | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的平台方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `F01` | 学术数据库检索与专用连接器/全文资格 | 未来扩展 | P05 研究库 › 文献与证据 › 公开检索 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `F03` | Zotero / PaperQA2 科研工作流衔接 | 未来扩展 | P05 研究库 › 文献与证据 › 文献与批注中的引用 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `H26` | Zotero · 批注 | 平台特色 | P05 研究库 › 文献与证据 › 文献与批注中的引用 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H27` | Zotero · 书目 | 平台特色 | P05 研究库 › 文献与证据 › 文献与批注中的引用 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H28` | Zotero · 对象 | 平台特色 | P05 研究库 › 文献与证据 › 文献与批注中的引用 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H29` | Zotero · 引用 | 平台特色 | P05 研究库 › 文献与证据 › 文献与批注中的引用 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `NEW-07` | 文献筛选 | 调研补充 | P05 研究库 › 文献与证据 › 文献与批注中的综述和证据表 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `NEW-08` | 更正与撤稿 | 调研补充 | P05 研究库 › 文献与证据 › 文献与批注中的更正和撤稿线索 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0090#4` | 方法与实验 | 原始能力 | P05 研究库 › 研究方案与方法 › 方法与数据分析中的方法记录 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0090 core_native（atlas/map）；叶级未验 |
| `CAP-0090#5` | 结果 / Rubric / 未决 | 原始能力 | P05 研究库 › 结论与成果 › 记录判断与修订 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0090 core_native（atlas/map）；叶级未验 |
| `CAP-0090#6` | 版本与研发项目 | 原始能力 | P05 研究库 › 结论与成果 › 记录判断与修订 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0090 core_native（atlas/map）；叶级未验 |
| `F02` | 专业方法、实验、结果/Rubric 与研发项目版本线 | 未来扩展 | P05 研究库 › 研究方案与方法 › 方法与数据分析中的方法记录 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `DEMO-NOTE` | Notebook | 教学情境 | P05 研究库 › 研究方案与方法 › 方法与数据分析中的计算笔记和复现 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（教学情境）；设计/调研参考；未验 |
| `NEW-09` | 复现实验 | 调研补充 | P05 研究库 › 研究方案与方法 › 方法与数据分析中的计算笔记和复现 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0070#2` | 动画产物 | 原始能力 | P05 研究库 › 实验与仿真 › 实验记录与仿真结果中的可视化产物 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0070 not_implemented（atlas/map）；未实现 |
| `CAP-0070#3` | 参数仿真 | 原始能力 | P05 研究库 › 实验与仿真 › 实验记录与仿真结果 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0070 not_implemented（atlas/map）；未实现 |
| `CAP-0070#4` | 单位与算法版本 | 原始能力 | P05 研究库 › 实验与仿真 › 实验记录与仿真结果 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0070 not_implemented（atlas/map）；未实现 |
| `CAP-0070#5` | 初始条件 | 原始能力 | P05 研究库 › 实验与仿真 › 实验记录与仿真结果 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0070 not_implemented（atlas/map）；未实现 |
| `CAP-0070#8` | Manim / 浏览器计算 / Python / WASM候选 | 原始能力 | P05 研究库 › 实验与仿真 › 实验记录与仿真结果 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0070 not_implemented（atlas/map）；未实现 |
| `F09` | 参数仿真、单位算法版本、初始条件、结果/实验记录，Manim/浏览器计算/Python/WASM 候选 | 未来扩展 | P05 研究库 › 实验与仿真 › 实验记录与仿真结果 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `NEW-19` | 时空对比 | 调研补充 | P05 研究库 › 研究方案与方法 › 方法与数据分析中的时空对比 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0090#9` | Asta / 科研Agent / Intern-S2 / 端砚 | 原始能力 | P05 研究库 › 文献与证据 › 研究对话中的外部任务引用 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0090 core_native（atlas/map）；叶级未验 |
| `CAP-0090#10` | AstaBench / OpenScholar研究线索 | 原始能力 | P05 研究库 › 文献与证据 › 研究对话中的评测报告 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0090 core_native（atlas/map）；叶级未验 |
| `CAP-0110#9` | 区分人工、导入与AI推断的关系来源 | 原始能力 | P05 研究库 › 文献与证据 › 研究对话中的证据关系 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `CAP-0110#12` | 多跳GraphRAG研究 | 原始能力 | P05 研究库 › 文献与证据 › 研究对话中的证据关系 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0110 worker_backed（atlas/map）；叶级未验 |
| `F04` | Asta / 科研 Agent / Intern-S2 / 端砚候选 | 未来扩展 | P05 研究库 › 文献与证据 › 研究对话中的外部任务引用 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `F05` | AstaBench / OpenScholar 研究线索资格 | 未来扩展 | P05 研究库 › 文献与证据 › 研究对话中的评测报告 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `F07` | GraphRAG 多跳、别名消歧、自动实体关系推断 | 未来扩展 | P05 研究库 › 文献与证据 › 研究对话中的证据关系 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `F08` | 连续增量图索引与大型图布局 | 未来扩展 | P05 研究库 › 文献与证据 › 研究对话中的图索引 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `CAP-0090#2` | 文献原文与摘要 | 原始能力 | P05 研究库 › 文献与证据 › 文献与批注中的引用 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0090 core_native（atlas/map）；叶级未验 |
| `CAP-0140#1` | 导出与可迁出 | 原始能力 | P05 研究库 › 结论与成果 › 成果导出 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0140 core_native（atlas/map）；叶级未验 |
| `F06` | 自动文献综述、专业依据核验、真人研究验收 | 未来扩展 | P05 研究库 › 文献与证据 › 文献与批注中的综述和证据表 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `CAP-0050#1` | 项目记忆 | 原始能力 | P13 AI库 › 知识与记忆 › AI 资产候选 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `CAP-0050#2` | 知识包 | 原始能力 | P13 AI库 › 知识与记忆 › AI 资产候选 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `CAP-0050#3` | 跨会话 / 客户端上下文 | 原始能力 | P13 AI库 › 知识与记忆 › 授权上下文 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `CAP-0050#4` | 规则与技能 | 原始能力 | P13 AI库 › 知识与记忆 › AI 资产候选中的规则与技能 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `CAP-0050#5` | 观察与经验候选 | 原始能力 | P13 AI库 › 知识与记忆 › AI 资产候选 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `CAP-0050#11` | 冲突与退化 | 原始能力 | P13 AI库 › 知识与记忆 › AI 资产候选中的冲突、适用范围与撤回 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `F11` | 外部模型/软件归纳经验知识、规则与技能、自动提炼候选及跨会话/客户端范围 | 未来扩展 | P13 AI库 › 知识与记忆 › AI 资产候选中的规则与技能 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `F12` | 跨项目范围、冲突/变化/失效线索、授权后真实采用影响 | 未来扩展 | P13 AI库 › 知识与记忆 › AI 资产候选中的冲突、适用范围与撤回 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `UI-13` | AI 知识与项目记忆 | 页面职责 | P13 AI库 › 知识与记忆 › AI 资产候选 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `H56` | FastGPT · 自定义索引 | 平台特色 | P13 AI库 › 知识与记忆 › AI 资产候选 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H57` | MaxKB · 同义问法 | 平台特色 | P13 AI库 › 知识与记忆 › AI 资产候选 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `H59` | WeKnora · FAQ | 平台特色 | P13 AI库 › 知识与记忆 › AI 资产候选 | 扩展槽（目录参考；未接入） | 尚未实现（仅参考） | `REFERENCE_ONLY` | placement REFERENCE_ONLY；平台特色仅参考；无本条入口/运行 |
| `CAP-0050#6` | 来源与用途权限 | 原始能力 | P13 AI库 › 知识与记忆 › 授权上下文 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `CAP-0050#9` | 有范围复用 | 原始能力 | P13 AI库 › 知识与记忆 › 授权上下文 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `CAP-0050#10` | 使用记录 | 原始能力 | P13 AI库 › 知识与记忆 › 授权上下文的使用范围，调用回执见 P22 的 AI 任务记录 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `CAP-0050#12` | 修订与撤回 | 原始能力 | P13 AI库 › 知识与记忆 › AI 资产候选中的冲突、适用范围与撤回 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `CAP-0150#5` | 用途范围权限 | 原始能力 | P13 AI库 › 知识与记忆 › 授权上下文 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0150 not_implemented（atlas/map）；未实现 |
| `NEW-12` | 单次工具许可 | 调研补充 | P13 AI库 › 知识与记忆 › 授权上下文中的单次工具许可 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0050#7` | 独立评测 | 原始能力 | P14 AI库 › 纠正、评测与复测 › 独立复测 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `CAP-0050#8` | 纠正与复测 | 原始能力 | P14 AI库 › 纠正、评测与复测 › 回答与人工评阅 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `UI-14` | 纠正、评测与复测 | 页面职责 | P14 AI库 › 纠正、评测与复测 › 回答与人工评阅 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `NEW-10` | 检索诊断 | 调研补充 | P14 AI库 › 纠正、评测与复测 › 回答证据中的检索诊断 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `NEW-11` | 盲评与样本 | 调研补充 | P14 AI库 › 纠正、评测与复测 › 独立复测 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0130#1` | 有限知识处理任务 | 原始能力 | P22 AI库 › 任务与记录 › AI 任务记录中的主体与对象范围 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0130 not_implemented（atlas/map）；未实现 |
| `CAP-0130#2` | 主体与对象范围 | 原始能力 | P22 AI库 › 任务与记录 › AI 任务记录中的主体与对象范围 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0130 not_implemented（atlas/map）；未实现 |
| `CAP-0130#3` | 步骤 / 预算 | 原始能力 | P22 AI库 › 任务与记录 › 资料处理任务中的处理进度与记录 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0130 not_implemented（atlas/map）；未实现 |
| `CAP-0130#4` | 取消、恢复点与运行记录 | 原始能力 | P22 AI库 › 任务与记录 › 资料处理任务中的处理进度与记录 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0130 not_implemented（atlas/map）；未实现 |
| `CAP-0130#5` | 受限任务执行 | 原始能力 | P22 AI库 › 任务与记录 › 资料处理任务中的处理进度与记录 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0130 not_implemented（atlas/map）；未实现 |
| `F17` | 新增受限 Job 的主体与对象、预算、状态/检查点/回执和受限 runner | 未来扩展 | P22 AI库 › 任务与记录 › AI 任务记录中的已核历史回执 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `UI-22` | 受限任务与回执 | 页面职责 | P22 AI库 › 任务与记录 › AI 任务记录、资料处理任务与文件夹导入批次 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `NEW-20` | 用量与预算 | 调研补充 | P22 AI库 › 任务与记录 › 资料处理任务中的用量与预算，AI 用量关联历史回执和 P14 回答 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0070#9` | 各形态独立安全验收 | 原始能力 | P05 研究库 › 实验与仿真 › 实验记录与仿真结果中的逐形态安全核验 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0070 not_implemented（atlas/map）；未实现 |
| `BLUE-4` | 02、08、11 · 创造模式 V1／实验区 | 蓝图交叉项 | P13 AI库 › 知识与记忆 › AI 资产候选中的规则与技能 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `BLUE-5` | 08、11 · 创造模式 V2／代码实验 | 蓝图交叉项 | P13 AI库 › 知识与记忆 › AI 资产候选中的规则与技能 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `BLUE-6` | 02、07 · 提示词优化参考 | 蓝图交叉项 | P13 AI库 › 知识与记忆 › AI 资产候选中的规则与技能 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `BLUE-7` | 07、11 · 提示词回归参考 | 蓝图交叉项 | P14 AI库 › 纠正、评测与复测 › 独立复测 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `BLUE-8` | 08 · 提示词版本参考 | 蓝图交叉项 | P13 AI库 › 知识与记忆 › AI 资产候选中的规则与技能 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `CAP-0130#8` | API / CLI / SDK / MCP | 原始能力 | P15 设置 › 扩展与插件 › 接入来源与运行设置中的 API、CLI、SDK 和 MCP 适配资格 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0130 not_implemented（atlas/map）；未实现 |
| `F20` | API 专用适配，登记方向、版本、对象、权限、拒绝与读回 | 未来扩展 | P15 设置 › 扩展与插件 › 资源与扩展中的 API 适配 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `F21` | CLI 专用适配范围与输入输出/错误/停止回执 | 未来扩展 | P15 设置 › 扩展与插件 › 资源与扩展中的 CLI 适配 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `F22` | SDK 专用适配、版本与宿主匹配资格 | 未来扩展 | P15 设置 › 扩展与插件 › 资源与扩展中的 SDK 适配 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `F23` | MCP 实际对象边界、用户授权、外发和失败回执 | 未来扩展 | P15 设置 › 扩展与插件 › 资源与扩展中的 MCP 适配 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `CAP-0120#8` | 移动捕获 / 阅读 / 搜索 / 复习 | 原始能力 | GLOBAL-COLLAB 协作 › 共享交接 › 手机 PWA 的收集、我的资源与资料库，手动交接见 P16 原件与转换中的手机收件 | 手机 PWA 本机操作，桌面 P16 手动收件 | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0120 core_native（atlas/map）；叶级未验 |
| `CAP-0140#4` | 文件同步 / 对象同步 | 原始能力 | GLOBAL-COLLAB 协作 › 共享交接 › 交接版本与差异 | 弹窗（只读检视） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0140 core_native（atlas/map）；叶级未验 |
| `F16` | 跨设备同步、协作、三方冲突、加密密钥恢复与移动适配 | 未来扩展 | GLOBAL-COLLAB 协作 › 共享交接 › 交接版本与差异 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `BLUE-13` | 15 协作 | 蓝图交叉项 | GLOBAL-COLLAB 协作 › 共享交接 › 固定引用预览 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（蓝图交叉项）；设计/调研参考；未验 |
| `CAP-0120#9` | 可选协作与平台适配 | 原始能力 | GLOBAL-COLLAB 协作 › 共享交接 › 固定引用预览 | 弹窗（只读检视） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0120 core_native（atlas/map）；叶级未验 |
| `CAP-0140#9` | Yjs不替代权限与认可 | 原始能力 | GLOBAL-COLLAB 协作 › 共享交接 › 交接版本与差异 | 弹窗（只读检视） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0140 core_native（atlas/map）；叶级未验 |
| `NEW-13` | 过期审阅 | 调研补充 | GLOBAL-COLLAB 协作 › 共享交接 › 固定引用预览中的有效期与审阅状态 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0130#9` | 外部生产者与human guard | 原始能力 | GLOBAL-COLLAB 协作 › 共享交接 › 外部成果只读审阅 | 弹窗（只读检视） | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0130 not_implemented（atlas/map）；未实现 |
| `CAP-0130#10` | 复杂编排交由外部工具处理 | 原始能力 | GLOBAL-COLLAB 协作 › 共享交接 › 协作任务与结果引用 | 弹窗（只读检视） | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0130 not_implemented（atlas/map）；未实现 |
| `F19` | 外部内容静态受限呈现、外部生产者与审阅守门 | 未来扩展 | GLOBAL-COLLAB 协作 › 共享交接 › 外部成果只读审阅 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `F24` | 复杂自动编排走独立外部执行/协作路径 | 未来扩展 | GLOBAL-COLLAB 协作 › 共享交接 › 协作任务与结果引用 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `NEW-15` | 交接前脱敏 | 调研补充 | GLOBAL-COLLAB 协作 › 共享交接 › 交接提案预览中的发送前脱敏 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0020#17` | 冷启动与安装态 | 原始能力 | P19 设置 › 系统与诊断 › 应用与运行环境 | 主业务面（设置） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0020 worker_backed（atlas/map）；叶级未验 |
| `CAP-0120#1` | 正式桌面应用 | 原始能力 | P19 设置 › 系统与诊断 › 应用与运行环境 | 主业务面（设置） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0120 core_native（atlas/map）；叶级未验 |
| `CAP-0120#2` | 统一产品界面 | 原始能力 | P19 设置 › 通用与外观 › 主题与阅读偏好 | 主业务面（设置） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0120 core_native（atlas/map）；叶级未验 |
| `CAP-0120#3` | 桌面接入适配 | 原始能力 | P19 设置 › 系统与诊断 › 应用与运行环境 | 主业务面（设置） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0120 core_native（atlas/map）；叶级未验 |
| `CAP-0120#4` | Windows显示缩放 | 原始能力 | P19 设置 › 通用与外观 › 主题与阅读偏好 | 主业务面（设置） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0120 core_native（atlas/map）；叶级未验 |
| `CAP-0050#13` | 可选参数训练实验 | 原始能力 | P19 设置 › 模型与匹配 › 参数训练实验与回滚 | 主业务面（设置） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0050 worker_backed（atlas/map）；叶级未验 |
| `CAP-0150#1` | 模型与服务提供方 | 原始能力 | P19 设置 › 模型与匹配 › 模型、用途与调用预算 | 主业务面（设置） | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0150 not_implemented（atlas/map）；未实现 |
| `CAP-0150#2` | FAST / DEEP逻辑档位 | 原始能力 | P19 设置 › 模型与匹配 › 模型、用途与调用预算 | 主业务面（设置） | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0150 not_implemented（atlas/map）；未实现 |
| `CAP-0150#3` | 本地8GB按需排队 | 原始能力 | P19 设置 › 模型与匹配 › 模型、用途与调用预算 | 主业务面（设置） | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0150 not_implemented（atlas/map）；未实现 |
| `CAP-0150#4` | 预算 / 额度未知态 | 原始能力 | P19 设置 › 模型与匹配 › 模型、用途与调用预算 | 主业务面（设置） | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0150 not_implemented（atlas/map）；未实现 |
| `CAP-0150#8` | 调用资格 | 原始能力 | P19 设置 › 模型与匹配 › 模型、用途与调用预算 | 主业务面（设置） | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0150 not_implemented（atlas/map）；未实现 |
| `CAP-0150#9` | 无额度照常保存 | 原始能力 | P19 设置 › 模型与匹配 › 模型、用途与调用预算 | 主业务面（设置） | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0150 not_implemented（atlas/map）；未实现 |
| `CAP-0150#10` | 参数训练实验资源与回滚 | 原始能力 | P19 设置 › 模型与匹配 › 参数训练实验与回滚 | 主业务面（设置） | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0150 not_implemented（atlas/map）；未实现 |
| `F13` | 可选参数训练实验、资源及回滚 | 未来扩展 | P19 设置 › 模型与匹配 › 参数训练实验与回滚 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `F14` | 将更多 Provider、FAST/DEEP、8GB 排队、预算/真实额度以及调用资格逐项取证 | 未来扩展 | P19 设置 › 模型与匹配 › 模型、用途与调用预算 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `CAP-0150#6` | 数据出境 / 目的地 | 原始能力 | P19 设置 › 隐私与权限 › 数据外发与凭据引用 | 主业务面（设置） | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0150 not_implemented（atlas/map）；未实现 |
| `CAP-0150#7` | 安全凭据引用 | 原始能力 | P19 设置 › 模型与匹配 › 高级配置中的云端凭证 | 主业务面（设置） | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0150 not_implemented（atlas/map）；未实现 |
| `F15` | 全局联网/外发/日志策略、数据出境和目的地、受控凭据引用 | 未来扩展 | P19 设置 › 隐私与权限 › 数据外发与凭据引用 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `CAP-0100#3` | 双向往返 | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0100#4` | 持续增量互通 | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `CAP-0100#5` | 平台×版本×功能×方向×样本 | 原始能力 | P16 资料库 › 导入导出与互通 › 互通资格中的方向与差异 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0100 not_implemented（atlas/map）；未实现 |
| `markdown/import` | Markdown Folder · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Markdown Folder/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `markdown/export` | Markdown Folder · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Markdown Folder/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `markdown/external_aaos_external` | Markdown Folder · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Markdown Folder/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `markdown/aaos_external_aaos` | Markdown Folder · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Markdown Folder/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `markdown/incremental_sync` | Markdown Folder · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Markdown Folder/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `obsidian/import` | Obsidian · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Obsidian/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `obsidian/export` | Obsidian · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Obsidian/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `obsidian/external_aaos_external` | Obsidian · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Obsidian/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `obsidian/aaos_external_aaos` | Obsidian · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Obsidian/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `obsidian/incremental_sync` | Obsidian · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Obsidian/incremental_sync=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `notion/import` | Notion · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Notion/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `notion/export` | Notion · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Notion/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `notion/external_aaos_external` | Notion · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Notion/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `notion/aaos_external_aaos` | Notion · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Notion/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `notion/incremental_sync` | Notion · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Notion/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `siyuan/import` | SiYuan 思源 · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；SiYuan 思源/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `siyuan/export` | SiYuan 思源 · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；SiYuan 思源/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `siyuan/external_aaos_external` | SiYuan 思源 · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；SiYuan 思源/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `siyuan/aaos_external_aaos` | SiYuan 思源 · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；SiYuan 思源/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `siyuan/incremental_sync` | SiYuan 思源 · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；SiYuan 思源/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `joplin/import` | Joplin · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Joplin/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `joplin/export` | Joplin · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Joplin/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `joplin/external_aaos_external` | Joplin · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Joplin/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `joplin/aaos_external_aaos` | Joplin · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Joplin/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `joplin/incremental_sync` | Joplin · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Joplin/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `logseq/import` | Logseq · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Logseq/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `logseq/export` | Logseq · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Logseq/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `logseq/external_aaos_external` | Logseq · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Logseq/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `logseq/aaos_external_aaos` | Logseq · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Logseq/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `logseq/incremental_sync` | Logseq · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Logseq/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `zotero/import` | Zotero · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Zotero/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `zotero/export` | Zotero · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Zotero/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `zotero/external_aaos_external` | Zotero · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Zotero/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `zotero/aaos_external_aaos` | Zotero · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Zotero/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `zotero/incremental_sync` | Zotero · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Zotero/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `anki/import` | Anki · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Anki/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `anki/export` | Anki · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Anki/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `anki/external_aaos_external` | Anki · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Anki/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `anki/aaos_external_aaos` | Anki · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Anki/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `anki/incremental_sync` | Anki · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Anki/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `affine/import` | AFFiNE · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；AFFiNE/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `affine/export` | AFFiNE · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；AFFiNE/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `affine/external_aaos_external` | AFFiNE · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；AFFiNE/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `affine/aaos_external_aaos` | AFFiNE · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；AFFiNE/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `affine/incremental_sync` | AFFiNE · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；AFFiNE/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `appflowy/import` | AppFlowy · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；AppFlowy/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `appflowy/export` | AppFlowy · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；AppFlowy/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `appflowy/external_aaos_external` | AppFlowy · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；AppFlowy/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `appflowy/aaos_external_aaos` | AppFlowy · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；AppFlowy/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `appflowy/incremental_sync` | AppFlowy · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；AppFlowy/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `outline/import` | Outline · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Outline/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `outline/export` | Outline · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Outline/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `outline/external_aaos_external` | Outline · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Outline/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `outline/aaos_external_aaos` | Outline · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Outline/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `outline/incremental_sync` | Outline · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Outline/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `docmost/import` | Docmost · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Docmost/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `docmost/export` | Docmost · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Docmost/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `docmost/external_aaos_external` | Docmost · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Docmost/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `docmost/aaos_external_aaos` | Docmost · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Docmost/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `docmost/incremental_sync` | Docmost · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Docmost/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `wikijs/import` | Wiki.js · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Wiki.js/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `wikijs/export` | Wiki.js · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Wiki.js/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `wikijs/external_aaos_external` | Wiki.js · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Wiki.js/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `wikijs/aaos_external_aaos` | Wiki.js · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Wiki.js/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `wikijs/incremental_sync` | Wiki.js · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Wiki.js/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `bookstack/import` | BookStack · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；BookStack/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `bookstack/export` | BookStack · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；BookStack/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `bookstack/external_aaos_external` | BookStack · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；BookStack/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `bookstack/aaos_external_aaos` | BookStack · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；BookStack/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `bookstack/incremental_sync` | BookStack · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；BookStack/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `anytype/import` | Anytype · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Anytype/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `anytype/export` | Anytype · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Anytype/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `anytype/external_aaos_external` | Anytype · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Anytype/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `anytype/aaos_external_aaos` | Anytype · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Anytype/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `anytype/incremental_sync` | Anytype · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Anytype/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `trilium/import` | Trilium · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Trilium/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `trilium/export` | Trilium · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Trilium/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `trilium/external_aaos_external` | Trilium · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Trilium/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `trilium/aaos_external_aaos` | Trilium · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Trilium/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `trilium/incremental_sync` | Trilium · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Trilium/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `evernote/import` | Evernote · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Evernote/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `evernote/export` | Evernote · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Evernote/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `evernote/external_aaos_external` | Evernote · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Evernote/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `evernote/aaos_external_aaos` | Evernote · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Evernote/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `evernote/incremental_sync` | Evernote · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Evernote/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `onenote/import` | OneNote · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；OneNote/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `onenote/export` | OneNote · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；OneNote/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `onenote/external_aaos_external` | OneNote · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；OneNote/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `onenote/aaos_external_aaos` | OneNote · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；OneNote/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `onenote/incremental_sync` | OneNote · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；OneNote/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `yuque/import` | 语雀 · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；语雀/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `yuque/export` | 语雀 · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；语雀/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `yuque/external_aaos_external` | 语雀 · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；语雀/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `yuque/aaos_external_aaos` | 语雀 · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；语雀/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `yuque/incremental_sync` | 语雀 · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；语雀/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `feishu/import` | 飞书文档/知识库 · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；飞书文档/知识库/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `feishu/export` | 飞书文档/知识库 · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；飞书文档/知识库/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `feishu/external_aaos_external` | 飞书文档/知识库 · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；飞书文档/知识库/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `feishu/aaos_external_aaos` | 飞书文档/知识库 · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；飞书文档/知识库/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `feishu/incremental_sync` | 飞书文档/知识库 · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；飞书文档/知识库/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `confluence/import` | Confluence · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Confluence/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `confluence/export` | Confluence · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Confluence/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `confluence/external_aaos_external` | Confluence · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Confluence/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `confluence/aaos_external_aaos` | Confluence · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Confluence/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `confluence/incremental_sync` | Confluence · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Confluence/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `ragflow/import` | RAGFlow · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；RAGFlow/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `ragflow/export` | RAGFlow · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；RAGFlow/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `ragflow/external_aaos_external` | RAGFlow · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；RAGFlow/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `ragflow/aaos_external_aaos` | RAGFlow · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；RAGFlow/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `ragflow/incremental_sync` | RAGFlow · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；RAGFlow/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `fastgpt/import` | FastGPT · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；FastGPT/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `fastgpt/export` | FastGPT · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；FastGPT/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `fastgpt/external_aaos_external` | FastGPT · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；FastGPT/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `fastgpt/aaos_external_aaos` | FastGPT · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；FastGPT/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `fastgpt/incremental_sync` | FastGPT · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；FastGPT/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `maxkb/import` | MaxKB · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；MaxKB/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `maxkb/export` | MaxKB · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；MaxKB/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `maxkb/external_aaos_external` | MaxKB · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；MaxKB/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `maxkb/aaos_external_aaos` | MaxKB · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；MaxKB/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `maxkb/incremental_sync` | MaxKB · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；MaxKB/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `dify/import` | Dify · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Dify/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `dify/export` | Dify · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Dify/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `dify/external_aaos_external` | Dify · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Dify/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `dify/aaos_external_aaos` | Dify · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Dify/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `dify/incremental_sync` | Dify · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Dify/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `weknora/import` | WeKnora · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；WeKnora/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `weknora/export` | WeKnora · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；WeKnora/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `weknora/external_aaos_external` | WeKnora · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；WeKnora/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `weknora/aaos_external_aaos` | WeKnora · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；WeKnora/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `weknora/incremental_sync` | WeKnora · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；WeKnora/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `git/import` | Git Repository · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Git Repository/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `git/export` | Git Repository · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Git Repository/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `git/external_aaos_external` | Git Repository · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Git Repository/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `git/aaos_external_aaos` | Git Repository · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Git Repository/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `git/incremental_sync` | Git Repository · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Git Repository/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `apple_notes/import` | Apple Notes · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Apple Notes/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `apple_notes/export` | Apple Notes · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Apple Notes/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `apple_notes/external_aaos_external` | Apple Notes · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Apple Notes/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `apple_notes/aaos_external_aaos` | Apple Notes · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Apple Notes/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `apple_notes/incremental_sync` | Apple Notes · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Apple Notes/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `bear/import` | Bear · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Bear/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `bear/export` | Bear · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Bear/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `bear/external_aaos_external` | Bear · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Bear/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `bear/aaos_external_aaos` | Bear · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Bear/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `bear/incremental_sync` | Bear · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Bear/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `craft/import` | Craft · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Craft/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `craft/export` | Craft · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Craft/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `craft/external_aaos_external` | Craft · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Craft/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `craft/aaos_external_aaos` | Craft · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Craft/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `craft/incremental_sync` | Craft · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Craft/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `heptabase/import` | Heptabase · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Heptabase/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `heptabase/export` | Heptabase · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Heptabase/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `heptabase/external_aaos_external` | Heptabase · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Heptabase/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `heptabase/aaos_external_aaos` | Heptabase · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Heptabase/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `heptabase/incremental_sync` | Heptabase · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Heptabase/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `tana/import` | Tana · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Tana/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `tana/export` | Tana · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Tana/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `tana/external_aaos_external` | Tana · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Tana/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `tana/aaos_external_aaos` | Tana · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Tana/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `tana/incremental_sync` | Tana · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Tana/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `capacities/import` | Capacities · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Capacities/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `capacities/export` | Capacities · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Capacities/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `capacities/external_aaos_external` | Capacities · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Capacities/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `capacities/aaos_external_aaos` | Capacities · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Capacities/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `capacities/incremental_sync` | Capacities · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Capacities/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `remnote/import` | RemNote · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；RemNote/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `remnote/export` | RemNote · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；RemNote/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `remnote/external_aaos_external` | RemNote · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；RemNote/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `remnote/aaos_external_aaos` | RemNote · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；RemNote/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `remnote/incremental_sync` | RemNote · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；RemNote/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `roam/import` | Roam Research · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Roam Research/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `roam/export` | Roam Research · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Roam Research/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `roam/external_aaos_external` | Roam Research · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Roam Research/external_aaos_external=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `roam/aaos_external_aaos` | Roam Research · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Roam Research/aaos_external_aaos=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `roam/incremental_sync` | Roam Research · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Roam Research/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `json_canvas/import` | JSON Canvas · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；JSON Canvas/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `json_canvas/export` | JSON Canvas · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；JSON Canvas/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `json_canvas/external_aaos_external` | JSON Canvas · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；JSON Canvas/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `json_canvas/aaos_external_aaos` | JSON Canvas · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；JSON Canvas/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `json_canvas/incremental_sync` | JSON Canvas · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；JSON Canvas/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `logseq_db/import` | Logseq DB · 导入 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Logseq DB/import=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `logseq_db/export` | Logseq DB · 导出 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Logseq DB/export=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `logseq_db/external_aaos_external` | Logseq DB · 带进星环修改，再送回原软件 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Logseq DB/external_aaos_external=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `logseq_db/aaos_external_aaos` | Logseq DB · 带到其他软件修改，再送回星环 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 部分实现 | `PARTIAL` | placement PARTIAL；Logseq DB/aaos_external_aaos=PARTIAL（兼容矩阵）；历史回执仅登记版本 |
| `logseq_db/incremental_sync` | Logseq DB · 只同步变化的部分 | 兼容方向 | P16 资料库 › 导入导出与互通 › 互通资格 | 主业务面（P16 互通资格目录） | 尚未实现（未执行） | `NOT_EXECUTED` | placement NOT_EXECUTED；Logseq DB/incremental_sync=NOT_EXECUTED（兼容矩阵）；历史回执仅登记版本 |
| `CAP-0130#6` | 执行引擎、插件、技能、服务与工具的身份 | 原始能力 | P15 设置 › 扩展与插件 › 资源与扩展中的扩展管理 | 主业务面 | 尚未实现 | `NOT_IMPLEMENTED` | placement PLANNED_NO_EXECUTION；族 CAP-0130 not_implemented（atlas/map）；未实现 |
| `CAP-0140#7` | 发布与安装态 | 原始能力 | P15 设置 › 扩展与插件 › 资源与扩展中的安装资格 | 主业务面（对象上下文操作） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0140 core_native（atlas/map）；叶级未验 |
| `F18` | Worker / Plugin / Skill / Provider / Tool 的独立身份、版本与接入资格 | 未来扩展 | P15 设置 › 扩展与插件 › 资源与扩展中的扩展管理 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `F26` | 远端服务连通、许可来源下载、校验、安装、维护与升级 | 未来扩展 | P15 设置 › 扩展与插件 › 资源与扩展中的安装资格 | 扩展槽（规划；未接入） | 未来规划 | `PLANNED` | placement PLANNED_NO_EXECUTION；研究 02 建议；未来扩展未接入 |
| `UI-15` | 资源与扩展 | 页面职责 | P15 设置 › 扩展与插件 › 资源与扩展中的学科模板、接入来源与运行设置 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `CAP-0140#2` | 一致备份 | 原始能力 | P19 设置 › 数据与备份 › 产品资料备份中的创建与检查 | 主业务面（设置） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0140 core_native（atlas/map）；叶级未验 |
| `CAP-0140#3` | 独立副本恢复 | 原始能力 | P19 设置 › 数据与备份 › 产品资料备份中的恢复检查（当前仅展示整库恢复） | 主业务面（设置） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0140 core_native（atlas/map）；叶级未验 |
| `CAP-0140#6` | 迁移 | 原始能力 | P19 设置 › 数据与备份 › 备份、迁移与恢复副本 | 主业务面（设置） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0140 core_native（atlas/map）；叶级未验 |
| `CAP-0140#10` | 加密密钥恢复 | 原始能力 | P19 设置 › 数据与备份 › 备份、迁移与恢复副本 | 主业务面（设置） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0140 core_native（atlas/map）；叶级未验 |
| `UI-19` | 系统与可靠性 | 页面职责 | P19 设置 › 通用与外观 › 设置分组中的外观、模型与匹配、数据与备份 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `NEW-14` | 恢复演练 | 调研补充 | P19 设置 › 数据与备份 › 备份、迁移与恢复副本 | 扩展槽（设计意图；未接入） | 尚未实现（仅设计意图） | `DESIGN_INTENT_ONLY` | placement DESIGN_INTENT_ONLY（调研补充）；设计/调研参考；未验 |
| `CAP-0120#6` | 普通用户能力发现 | 原始能力 | P17 设置 › 扩展与插件 › 能力目录与搜索 | 主业务面（能力目录） | 部分实现（仅入口/族声明） | `UI_ENTRY_ONLY` | placement FAMILY_DECLARATION_ONLY；族 CAP-0120 core_native（atlas/map）；叶级未验 |
| `UI-17` | 全部能力与未来蓝图 | 页面职责 | P17 设置 › 扩展与插件 › 能力目录与搜索 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |
| `UI-18` | 能力详情 | 页面职责 | P18 设置 › 扩展与插件 › 能力详情 | 主业务面（正式路由） | 已真实实现（限声明范围） | `RUNTIME_VERIFIED` | 截至基线 88593db3：收据 2026-12-27 原生限定 264/264（页面级路由/布局/可达性）；placement FORMAL_ROUTE_ONLY；非叶级、非视觉签收 |

## 4. 派生来源与同步校验

本文件与同名 CSV 由 `scripts/maintenance/generate_capability_interface_docs.py` 从下列输入派生；`--check` 验证字节级同步。来源指纹（SHA-256）：

| 输入 | SHA-256 |
| --- | --- |
| `docs/current/AAOS-CAPABILITY-INTERFACE-PLACEMENT.json` | `6f79d31e4c4486f8ed01233139aec19783f7ad32ec2e0b74d0c013a47a07ae6e` |
| `reports/history/aaos-research-20261225/03-原535能力与证据边界.json` | `ac739fcde696f685fcf1d8dfc45f0444c1934fef126dbcbed3ae2859929d3f32` |
| `docs/truth/CAPABILITY_ATLAS_V2.yaml` | `b6c23494c5b7b60f35c2992654bda23ee64ca7d049699ec58ef803b32cb67a9f` |
| `config/capability-map.v1.json` | `b2c4ea6002460dcc8ff769ecd4a753a3df770df8a8b011c8ebf2c3b5137a903b` |
| `docs/truth/SUPPLY_CHAIN_LEDGER.json` | `80be81bd9f3d7e99b4eda5a70df3b57bf0dff1fa3e46efd086c06a00d20d0541` |
| `docs/current/AAOS-LEARNING-ABSORPTION.json` | `53e70241d8b973fa8b7f8fe497100fa900a8344e0a2814612af14fcd6a599c91` |
| `docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json` | `d581b8d22362200dfdffbd65b6364b2084ad805eda679345a401826dc480e21f` |
| `frontend/src/presentation/uiPages.ts` | `78369a460449e3a73ba24e11f52f0a4d50b16e353177e15d38127fe2252472bf` |
| `docs/current/AAOS-VISUAL-SOURCE-INDEX.json` | `81d2559d5fa945bd900f3bdacbf8171e2eec9aaa261f9c0f4e0617cf3a9f70a5` |

复生成/校验：`python -B scripts/maintenance/generate_capability_interface_docs.py --check`。生成物变化意味着输入或代码注册表变化，需重跑测试并更新唯一执行记录中的真实进度。后续新同版回执（如本轮重建宿主/新矩阵）由 Lead 在生成器的 `RECEIPT` 常量与 `RUNTIME_VERIFIED` 依据中更新后重生成；不要手改本文件，否则 `--check` 会失败。
