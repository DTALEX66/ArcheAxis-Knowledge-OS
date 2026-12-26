# 当前架构职责 — UI 优先 / SUP-022（继承合同）

本页说明 SUP-022 继承的架构职责，不登记执行权限、现场暂停或当前界面选型。当前范围、授权与后续决定从[活动指针](../current/AAOS-ACTIVE-EXECUTION.json)核实，实际结果由[唯一执行记录](../current/AAOS-UI-FIRST-EXECUTION-20261009.md#current-execution)按候选登记。旧路径由[路径身份路由](../current/AAOS-AUTHORITY-ROUTES.json)识别。

<details>
<summary>历史快照：2026-10-09 至 10-10 的执行覆盖、暂停与当时主题（不是当前状态）</summary>

> **2026-10-10 当前路由与状态**：产品执行 PAUSED_BY_OWNER，整体 PARTIAL；当前请求仅授权归档和权威/引用治理修复。旧“下一队列/未发布/两树不同”属于历史日期快照；上次源码已发布，本轮最新状态读 [修复回读](../history/repository-consolidation-20261019/current/AAOS-AUTHORITY-REPAIR-20261010.md)。读取任何旧路径前先按 [路径身份路由](../current/AAOS-AUTHORITY-ROUTES.json) 分类，不从文件名CURRENT、旧COMPLETE或旧grant推导授权。六项核心能力增量 FROZEN_BY_OWNER，不自动排队；V01暂停、FT01–04冻结。

> **2026-10-09 当前执行覆盖**：用户已选择新 UI 优先任务及 G01；规范活动指针为 [AAOS-ACTIVE-EXECUTION](../current/AAOS-ACTIVE-EXECUTION.json)，当前任务来源为 [UI 优先 TaskPack](../taskpacks/aaos-ui-first-20261009/TASKPACK.md)，实际进度只读 [UI 执行记录](../current/AAOS-UI-FIRST-EXECUTION-20261009.md)。规划原文的 PLANNING_READY / NOT_EXECUTED 是规划时状态，激活与实际结果由当前覆盖记录，不改写不可变原包。AAOS-01 Q00–Q15 台账仅记录该继承工作流，不代表新 UI 全队列；旧 R6/M0 整包顺序冻结，有效合同、单一 Rust Core writer、内容先保存及历史证据保留。V01 继续暂停。
> 当前新布局、架构和其余产品界面按新任务执行；默认 `blueprint`，配套 `blueprint-light`，旧 `black` / `white` / `cosmic` 仅为额外配色主题。五主题共用新布局、组件状态及统一语义颜色；一个主题内部的按钮、菜单、侧栏与正文保持一致。主题不更改 Core 配置或知识数据。
> 平台指令优先；平台范围内用户当前明确决定优先于项目旧描述。此文档同步不授予 commit、push、merge、发布、私人账户/会话访问或恢复暂停的云端任务权限；本机资源索引不是云端权限。

</details>


> 2026-10-04 SUP-022 正式宿主重构增量；2026-09-27 的源码核对基线保留于历史回执。
> 当前任务选择由 [活动指针](../current/AAOS-ACTIVE-EXECUTION.json) 解析；架构与数据约束继承 [AAOS-01](../authority/taskpack-1004-aaos01/01_完整执行任务书.md)、SUP-022、PROJECT_CONTRACT.yaml 的 content_policy 和 [语言权威](../LANGUAGE_BOUNDARY_AUTHORITY_INDEX.md) 定义；R6/M0 的继承约束与历史回执保留。本页不签发真实 M0、安装态或 Local Green 完成证明。

## 正式拓扑

```text
React/TypeScript/Vite UI -> finite Tauri 2 / Rust host bridge
  -> authenticated loopback HTTP -> Rust Core API
       -> application/domain -> single-writer SQLite vNext workspace
       -> bounded child-process protocol -> isolated Python capabilities
```

正式链路不经过 legacy FastAPI 网关，不与旧数据库双写。桌面只承载 UI 与 Supervisor，不直接操作主数据库。Rust 负责领域规则、权威状态和写入；Python 承担解析、OCR、ASR、模型和学习调度计算。

## 生命周期与身份

[Tauri 宿主](../../src-tauri/src/main.rs) 与 [生命周期实现](../../desktop/src-tauri/src/backend.rs) 持有自有 Core 子进程，以端口 `0` 请求分配 loopback 端口，通过继承 stdin 传入 `archeaxis.desktop-launch/v2` 载荷。[有限业务桥](../../src-tauri/src/core_bridge.rs) 将 UI 命令映射到明确的 Core 操作，不提供任意 URL、SQL、文件路径或 Shell。独立 human/machine 凭据、会话身份及可选 worker profile 都有明确边界；凭据仅由 Rust 宿主受控内存持有，不属于公开收据或前端状态。

桌面核对 readiness 地址和 `/api/v1/system/version` 的协议、角色、会话及工作区身份。Rust [启动入口](../../crates/archeaxis-api/src/main.rs) 绑定 `127.0.0.1`；[launch 认证](../../crates/archeaxis-api/src/launch.rs) 使用 `x-archeaxis-launch-token`，拒绝无效/重复凭据与浏览器 `Origin`，覆盖客户端自报 actor。业务端点继续执行领域权限检查，loopback 本身不是认证。

## 写入和计算

- [API](../../crates/archeaxis-api/src/lib.rs) 提供路由，`archeaxis-application` 编排，`archeaxis-domain` 承载领域逻辑。
- [Store / WriterActor](../../crates/archeaxis-store-sqlite/src/writer.rs) 持有工作区锁，由单线程拥有 SQLite 连接、有界队列串行处理数据库操作。能力 Executor 的 worker transport 在外部编排；不能据此声称所有子进程等待都已移出写线程。review 路由（`record_stateful_review`）的 FSRS 计算不在 writer 内完成，而是分三段：短 writer 读取（`submit_wait`）取前态快照与有效时刻 → writer 外调用 FSRS 适配器（单次等待上限 20 秒）→ 短 writer 事务重查访问权限、校验 schedule 与 basis 后写入。若调度期间前态已变化，写入以 `409 schedule basis conflict` 拒绝，不覆盖新状态；同一 `client_event_id` 的相同载荷重放返回原回执（`200`、`duplicate=true`），不同载荷为 `409 event_key conflict`；worker 不可用、报错或超时则记录为 `unavailable`（`next_review` 为空，保留此前 FSRS 状态），不伪造间隔。回归证据见 [contract_review_writer_isolation.rs](../../crates/archeaxis-api/tests/contract_review_writer_isolation.rs)；旧描述中“review 在 `with_store` 回调内同步等待 FSRS 子进程并占用 writer”的限制已不适用。维护和迁移使用各自的受控入口。
- [能力执行器](../../crates/archeaxis-application/src/executor.rs) 与 [worker 消息验证](../../crates/archeaxis-sidecar-protocol/src/worker.rs) 限制进程与消息边界；Rust 校验响应和输出后提交状态。Python workers 不持有主库写入权，也不能授予人工审批。
- [FSRS 适配器](../../crates/archeaxis-application/src/scheduler.rs) 调用 [worker_schedule.py](../../services/python-workers/learning/worker_schedule.py) 的单请求 JSON stdin/stdout 协议；`SchedulerClient::review` 的单次等待上限为 20 秒，超时与缺失 worker 一样明确报错（review 记为 `unavailable`），不以临时间隔算法冒充成功。带 `schedule_state` 的旧 `/learning/events` 路由同样在进入 writer 前取得调度结果；只有不带 `schedule_state` 时才走 `placeholder_ladder`。
- [跨语言合同](../../packages/contracts/) 约束实际输入输出。Schema 不替代身份、权限、路径或跨字段校验；进程与协议隔离也不等于 OS sandbox。

## 内容保存、证据与 AI 使用原则

本节解释 [PROJECT_CONTRACT.yaml 的 content_policy](../../PROJECT_CONTRACT.yaml) 规范；对应 Schema 是正式校验合同。这些是产品必须遵循的要求，不能由文档声明推定功能已实现或验收通过，进度与缺口仍登记在既有 current 台账。

按 SUP-029 / `OWNER-MULTISOURCE-CORRECTION-REUSE-20261026`，证据有两种独立用途：识别忠实度核验，将原件与本地提取结果比较；专业支持核验，将主张与支持材料、反证比较。忠实提取不等于原文事实正确，专业支持不足也不抹去忠实识别结果。Source 是可回查、可修订的线索，不预设为高权威或唯一事实源；来源、原件、修订与位置另行保留，以便追溯。不确定、冲突、假设与待核实状态必须可保留和呈现。软件配置的权威关系不赋予其中内容事实权威。

普通内容保存不因没有外部 Source/Evidence、未云端核验、核验失败或存在疑点、缺少支持、尚未真人复核而拒绝；这不禁止 Core 自动创建内部来源身份。权限、结构和数据完整性校验仍必须执行；保存不自动赋予真人认可或事实可信状态。UI 不强制外部来源/证据表单，也不等待云端结果才完成普通保存。

保留原件、原始计算与检索结果、实际位置和对应来源版本以及版本历史，不用后来的核验结论自动覆盖原件或原始结果。原件用于对照识别是否忠实；事实与识别疑点通过百科、社区、学术等多个独立来源搜索比对，不能把转载数量当成独立支持。原件识别、搜索与事实核验分别记录，差异连同来源和版本保留。无结果、仅取得单源结果、单源限流（429）或超时，只记录该来源的覆盖或失败状态，继续其他可用来源；搜索无结果不代表原文错误，也不自动否定已有内容。未配置或调用失败明确记录为待配置/可重试失败，不能伪造成功、证据或确定结论；本地普通保存、展示和学习仍可使用，不等待云端全部成功。任何比对结果都不得自动覆盖原件。

多源事实比对不新增人工事实审批或云端前置门禁。最终正式知识接纳仍由人选择，与事实核验、来源权威注记分别记录；普通保存不等于接纳。外发仍须明确用途、材料和目的地授权；本地授权不推导为云端授权，公开查询不能暗中携带整份文档，撤回后不得启动后续外发或重试，工作区恢复后须重新预览并确认。

AI 使用应展示输入内容的状态和依据。允许探索假设与未经核实的材料；涉及严格依据的任务，按该任务场景筛选合适材料，不能把普通保存限制为已经核验的事实。继续复用现有正式 Tauri 有限桥、Rust Core 单写者与隔离 Python workers，不因这些原则新建另一套领域、数据库或默认客户端。

实现前先核对[既有供体决定](../current/AAOS-OSS-UI-DONORS-20261019.md)与实际依赖，并按[Owner 决定](../current/AAOS-OSS-INTEGRATION-DECISION-20261019.md)优先直接集成适配的成熟开源组件、引擎或 SDK；仅补必要适配层。以官方源码、文档和许可证确认兼容、离线及数据边界，不重复自研已有能力，也不因复用另建运行框架；无法适配时说明具体缺口。调研、接入、构建和实际验收分别记证据。

## Legacy 与迁移

`frontend/` 与 `src-tauri/` 是 SUP-022 正式宿主的源码路径。`apps/ArcheAxis.Desktop/` 保留为 Avalonia 行为与恢复供体参考；目录登记不等于安装态接管或 Owner 验收。`app/`、`shared/`、`knowledge_base/`、`inspiration_research/` 为兼容、恢复与迁移供体，保留其原数据库所有权。现有 Green v0.6.14 不被本次重构覆盖，`desktop/` 仍是独立恢复入口，其被正式宿主复用的生命周期源码继续保留。

旧 FastAPI/Facade 拓扑的[完整原文](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/history/architecture/CURRENT_ARCHITECTURE-before-R6-reconciliation-20260927.md)按原字节保留，历史标题和“当前”措辞只对原快照有效。迁移验收以 R6 A13 / M0 P5 的非空 legacy-copy、staging、差异损失核对和重启读回为准；发布及 Green 替换另受 Owner Gate 约束。

开发输出通过 `scripts/runtime/dev.py` 写入 canonical `.project-local/`。产品工作区和用户数据独立；新 UI 当前进度见 [活动指针](../current/AAOS-ACTIVE-EXECUTION.json)；AAOS-01 Q00–Q15运行证据见 [继承Q台账](../history/repository-consolidation-20261019/current/AAOS01-Q00-Q15-LEDGER-FINAL-20261005.md)，不代表新UI全队列；R6 状态保留其历史范围，而非本页架构图。
