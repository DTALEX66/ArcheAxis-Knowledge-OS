# AAOS 后端能力对账（535 权威登记 + 26 未来槽）

机器派生自真实源码，不把登记、页面落点或未来槽当成实现。生成方式：`python -B scripts/maintenance/generate_backend_reconciliation.py --check`。

## 1. 对账口径

- 权威登记：535 条（`docs/current/AAOS-CAPABILITY-INTERFACE-MAP.csv`），独立统计；未来扩展 F01–F26 在这 535 条内占 26 条，另按未来接入合同单列，不新增能力 ID。
- 真实接口：`packages/contracts/v1/core-command.schema.json` 的 169 个规范操作经 `src-tauri/src/core_bridge.rs` 映射到真实 HTTP 路由；已核对 169/169 在 `crates/` Rust 路由存在。
  另有 1 个原生专用命令 `workspace_restore_preview`（`invoke("workspace_restore_preview")`，`POST /api/v2/workspace/restore/preview`），属于桥枚举但不在 `CoreOperation` 模式中，不混算。
- 能力族与 worker：`config/capability-map.v1.json`（16 族：8 core_native、5 worker_backed、5 not_implemented）与 `services/python-workers/routes.json`（18 条声明 worker 路由）。
- 存储与权限：Rust Core 是唯一 SQLite/CAS 写入者；四个业务库各有本地存储，「我的资源」为跨四库统一索引而非第五物理库，不重复计数；权限在分页前生效，AI 采纳/外发需显式授权，普通保存不依赖联网或人工事实审批。
- 叶级资格：535 条 `leaf_runtime_qualified=false` 全部保持；「已实现（接口就绪，叶级未核）」只表示后端命令与路由真实存在，不是叶级运行或用户验收通过。

## 2. 统计（真实派生，非人工估计）

- 权威登记总数：**535**；独立未来槽：**26**；页级列出的 Core 命令：**91/169**，全部在真实 Core 路由中命中。

| 后端对账状态 | 条数 |
| --- | ---: |
| 已实现（接口就绪，叶级未核） | 235 |
| 部分（互通方向登记） | 185 |
| 未接入（能力族未实现） | 69 |
| 未来扩展（未接入） | 26 |
| 未接入（研究登记） | 20 |

| 来源类别 | 条数 |
| --- | ---: |
| 原始能力 | 186 |
| 兼容方向 | 185 |
| 平台特色 | 72 |
| 未来扩展 | 26 |
| 页面职责 | 22 |
| 调研补充 | 20 |
| 蓝图交叉项 | 13 |
| 教学情境 | 11 |

## 3. 四库、统一索引与数据归属

| 业务库 | 归属对象 | 写入者 | 典型 Core 操作族 |
| --- | --- | --- | --- |
| 资料库（`materials`） | 原件 CAS、SourceRecord、ImportBatch、锚点、页面/字幕/单元格定位 | Rust Core | `source_import`, `sources_list`, `source_original`, `anchors_list`, `anchor_resolve`, `ingest_batch_*` |
| 学习库（`learning`） | 学习项、课程/课堂/课件、练习、卡片、复习、记忆事件与历史 | Rust Core | `learning_items`, `course_*`, `assessment_*`, `learning_provider_*`, `character_memory_*` |
| 研究库（`research`） | 研究问题、V1/V2 差异、双独立证据、疑点状态、固定引用回跳 | Rust Core | `knowledge_get`, `knowledge_review`, `public_research_*`, `research_experiment` |
| AI库（`ai`） | 授权范围、召回上下文、AI 资产、纠错/复测任务与结果、模型配置 | Rust Core | `machine_*`, `ai_assets_list`, `conversation_*`, `model_configuration_*`, `capabilities_list` |
| 我的资源（虚拟） | 跨四库统一索引 `personal_resources_query/preview/organize` | Rust Core（只读索引+组织状态，不复制原件） | 不设第五物理库、不重复计数 |

缓存、临时解析、模型下载、构建产物与工程日志按 `.project-local/` 与 `scripts/runtime/dev.py` 单独管理，不依赖 repo 内隐式历史目录保存原件；用户资料、密钥与有效工作树不自动删除。

## 4. 任务 A 应使用的接口

全部 169 个规范 Core 操作见 [后端接口合同](AAOS-BACKEND-INTERFACE-CONTRACT.md)。前端只通过 `executeCoreCommand(operation, payload)` 调用；不得直连 URL、绕过 JSON Schema 校验或自造操作名。F01–F26 没有可调用 Core 操作，按[未来扩展槽合同](AAOS-FUTURE-EXTENSION-SLOTS.md)保持 `PLANNED_NOT_INTEGRATED`。

## 5. 独立补充清单（不与 535/26 混算）

| 清单 | 数量 | 口径 |
| --- | ---: | --- |
| 规范 Core 操作 | 169 | 原生桥映射且 Rust 路由存在，非叶级资格 |
| 原生专用桥命令 | 1 | `workspace_restore_preview`，不在 CoreOperation 模式内 |
| 能力族 | 16 | 8 core_native、5 worker_backed、5 not_implemented |
| 声明 worker 路由 | 18 | 仅声明，实际运行按具体作业回执 |
| 历史互通方向 | 185 | 104 PARTIAL、81 NOT_EXECUTED（非当前全兼容） |
| 组件采用登记 | 83 | 完整融合 0，不等同于已运行 |
| 调研记录 | 132 | 含重复来源，不是 132 个已集成产品 |

## 6. 逐条明细

完整 535 行见 [CSV](AAOS-BACKEND-CAPABILITY-RECONCILIATION.csv)。
