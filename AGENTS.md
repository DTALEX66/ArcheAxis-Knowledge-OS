# AGENTS.md - 星环知识系统（ArcheAxis Knowledge）Operating Guide

## 当前状态读取方式

接手从根[PROJECT_CURRENT.md 当前入口](PROJECT_CURRENT.md)开始。涉及项目定位、定义、闭环或范围时，完整读取[AUTHORITY 第 0 节](AUTHORITY.md#0-当前定位定义与最近决定)及其所指产品身份和唯一闭环。日常任务按实际涉及的合同、源码与证据读取。原话和历史包按问题查[历史来源对照](docs/history/owner-dialogue-20261101-current-goals/README.md)及[统一归档对账](workspace/intake/20261101-project-archiving-reconciliation/README.md)，保留现有历史和原件。

当前执行先读[活动指针](docs/current/AAOS-ACTIVE-EXECUTION.json)的 `owner_scope_current` 所选决定和 `execution_control` 对应条目，再沿 `active_progress` 查已有验收与下一步。涉及权限恢复、额度或监控的操作，才核对应实时条件。有日期的记录按其日期和替代关系解释。涉及产品定位、历史决策或验收时，先用 OpenViking 和可访问的本地 Working 对话查定位所需的原话与附件，再对照[产品身份](docs/truth/PRODUCT_IDENTITY_V2.md)、[唯一闭环](docs/truth/CLOSED_LOOP_DEFINITION.md)、当前仓库及对应候选的回执。原件或本机不可读时明确标记未核，不以回忆、旧聊天摘要或云端旧分支代签。

实际实现和验收只写唯一执行记录。Owner 更改定义时更新相应规范、决定、替代关系和来源，入口或指针仅在导航或所选决定变化时更新。执行授权和状态变更写活动指针。改动规范、来源、执行指针或导航时跑现有文档门禁。无需为日常进度在四处重复维护状态。

按用户目标、实际权限和当前技术依赖确定验收范围。复用候选及等价证据，只补未覆盖、失败或受改动影响的操作。可逆日常工作直接推进。容量、发布、真实库写入、Green、批量删除等按对应操作的既有边界核实，影响单项时记录原因并继续独立工作。未经 Owner 选中的旧测试组合、清单和治理任务只用于按需参考。

旧文件身份先查[项目路由登记](docs/current/AAOS-AUTHORITY-ROUTES.json)；Owner历史来源查[冻结对话摘录与映射](docs/history/owner-dialogue-20261019/README.md)。登记与摘录用于核实来源，不另授权执行。

This file is the public, sanitized operating configuration for agent work inside
this repository. It describes how to work on ArcheAxis Knowledge — a local-first,
bidirectional Human–AI knowledge and learning workspace with multi-source research and continuous correction —
without exposing credentials, private keys, tokens, machine-specific secrets, or
personal files. Config authority is indexed in `docs/CONFIGURATION_AUTHORITY_INDEX.md`.

## 1. Project Mission

用户提到“闭环／最短闭环／最快闭环／完整闭环／全链路跑通”时，必须先读唯一规范 [最快最短完整闭环定义](docs/truth/CLOSED_LOOP_DEFINITION.md)（`AAOS-SHORTEST-COMPLETE-LOOP-V3`），再读活动指针与实际进度。不得缩成单文件导入加一次模型回答；全面非企业知识库特色、免费外部检索、本地与云端模型均按该定义验收。现行V3按Owner 2026-11-01选择的新任务包覆盖旧目标解释（SUP-030），CL/J原ID保留；该定义是目标，不是已完成声明。

ArcheAxis Knowledge is a local-first personal knowledge, research and Human–AI learning
workspace centered on content objects, source versions, learning activities and governed AI assets.
The AI side converts reusable content and experience from AI work in any domain into
governed knowledge, then supports authorized use, feedback, revision and independent retest.
Raw Agent context stays with its source systems; workspace conversation is an interaction entry,
not the definition of the AI side. Professional production runs externally (SUP-031).
Owner-selected v3/R6 goals and X1–X8 acceptance are absorbed under SUP-030; read
`workspace/intake/20261101-positioning-loop-update/README.md` and the sole loop definition. Scope and acceptance follow the unique
closed-loop definition and the Owner decisions selected by the active pointer.
Owner clarification SUP-031 and `workspace/intake/20261101-ai-knowledge-conversion/README.md`
govern domain-independent AI knowledge conversion; coding is an example, not a scope limit.
The owner-selected current execution queue is `docs/taskpacks/aaos-ui-first-20261009/`,
routed by `docs/current/AAOS-ACTIVE-EXECUTION.json`. The inherited AAOS-01 2026-10-04
contracts (SUP-022) and PROJECT_CONTRACT.yaml content saving principles remain binding.
R6 and M0 retain inherited constraints and historical receipts.
R5 source import/conversion and Obsidian Vault/JSON Canvas records are historical
evidence and compatibility context; they are not the current execution queue.
Implementation prefers legal dependencies, SDKs/APIs/CLIs, fork/vendor, and
Adapter/sidecar before building from scratch. Heavy blueprints (general Agent
Runtime, multi-agent, Marketplace, 3D/VR, enterprise collaboration) are deferred;
3D/VR/AR, animation, simulation and spatial memory are retained as binding
long-term capabilities (see `docs/truth/CAPABILITY_ATLAS_V2.yaml`). Product
identity and naming are locked by `docs/truth/NAMING_CONTRACT_V2.md`
(ArcheAxis Knowledge / 星环知识系统).

Owner 2026-10-26 的定位和来源用途澄清见当前决定第二十四节及 `SUP-029`，规则单源为 `PROJECT_CONTRACT.yaml.content_policy`：来源用于回查、定位、比较和纠错，不预设高权威或唯一事实源。识别忠实度对照原件，内容主张及疑点优先通过成熟的百科、社区／论坛、学术检索接口进行多源比较，保留分歧并允许修订。普通保存、展示、学习不以联网成功或人工事实审批为前置。先查现有实现和成熟开源方案，优先直接集成或适配通用能力；不得把来源追踪扩成不必要的权威认证框架。软件规则的配置权威、Core唯一写入者与材料外发授权仍按各自合同执行。

Legacy systems (Knowledge-Base, Inspiration-Research, Cognitive-OS, Obsidian)
exist as compatibility surfaces only; current routing, capability truth and
migration history are documented under `docs/truth/` and `workspace/intake/`.

能力目录、扩展及本期范围以活动指针所选Owner决定与替代关系为准；历史Marketplace延期或阶段接入描述不自动激活扩展。人类与AI双向学习、原始上下文归属和两侧授权连接，按唯一闭环定义及已选规范验收。

## 2. Configuration Categories

| Category | Repository Location | Purpose |
| --- | --- | --- |
| Runtime defaults | `config/defaults.yaml` | App thresholds, execution defaults, memory backend (single default truth) |
| Runtime profiles | `config/profiles/*.yaml` | Per-environment differences only |
| Model settings | `config/models.yaml` | Product-internal model/embedding adapter config (not agent provider routing) |
| Tool registry | `config/tools.yaml` | Product-internal tool names and risk levels |
| Verification policy | `docs/VERIFICATION_POLICY.md` | Test cadence, review triggers, evidence retention |
| Directory and storage governance | [Directory Authority Index](docs/DIRECTORY_AUTHORITY_INDEX.md#continued-storage-governance) | Output routing, cleanup evidence and existing growth review |
| Gate registry | `.worklab/gate-registry.v1.yaml` | Stable Gate IDs |
| Path risk profile | `.worklab/project-validation.v1.yaml` | Changed-path → risk class → Gate mapping |

## 3. Safety Rules

- Work inside the current repository unless the user explicitly names another exact project path.
- Do not access `E:\` unless the user explicitly confirms the exact path, action, and impact range.
- Do not upload or print secrets: `.env`, `.codex`, SSH private keys, API keys, tokens, cookies, credentials, or password files.
- Do not commit runtime memory, local caches, virtual environments, logs, or generated databases.
- Project-owned development outputs use the ignored `<repo>/.project-local/` root through `scripts/runtime/dev.py`. PowerShell 7: `scripts/ci/run_tests.ps1`; Bash: `scripts/ci/run_tests.sh`. Each worktree/run has separate temporary files and evidence. `.hermes/` is preserved legacy material: no new development writes and no blanket deletion. Agent-private state and product workspaces are separate ownership classes.
- Do not claim ownership of Hermes, Codex, CC Switch, Workflow-assistance, GitHub delegation, session, cron, Kanban, or other workflow-infrastructure files merely because their names mention this project.
- Files found in `%TEMP%`, a user home, or another project are ambiguous until content, Git worktree, process, and generation command establish ownership; preserve and mark unresolved rather than delete or move them.
- Prefer small, auditable changes that can be reverted with one commit.
- Do not use destructive actions (recursive deletion, hard reset, forced push, mass overwrite) unless the user separately confirms scope.

## 4. Git Rules

- `git status --short` before modifying; `git diff --stat` + `git status --short` after.
- Use explicit paths when staging; avoid `git add .`.
- Do not commit or push unrelated local changes; do not force push.
- Commit messages describe the functional scope.

## 5. Network Rules

- Default work is local. Network access is allowed when the user asks to pull, push, clone, verify remote status, or fetch current external information.
- Repository identity: `DTALEX66/ArcheAxis-Knowledge-OS`. Determine the effective fetch/push transport from current remote URLs, Git URL rewrites and SSH overrides; a documented HTTPS URL does not establish the actual protocol. For authorized operations requiring existing authentication, use the normal approved execution path when the sandbox identity cannot access it. Read success does not authorize push, ref deletion or publication.

## 6. Implementation Workflow

现行分工和后继范围读 [SUP-053 界面归位](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-ui-placement-20261229)。A/B 已合流，SUP-045 的分线任务与旧交接仅供追溯。以当前候选派生的明确开发分支为准，按影响范围复核。保留 Owner 修改的横标。禁止恢复第三档窗口、旧动效工具或全量任务。原生首启暂缓。主线、发布、清理和额外 CI 另需授权。

所有前后端及扩展实现按[成熟开源方案优先与自研例外](docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-reuse-first-20261225)执行，先核现有实现与成熟可合法复用供体，剩余缺口才自研；记录采用证据，不并建第二系统。

The owner-selected current task pack is `docs/taskpacks/aaos-ui-first-20261009/`
(AAOS-UI-FIRST-PLAN-20261009). Start with `docs/current/AAOS-ACTIVE-EXECUTION.json`,
then TASKPACK.md, TASKS.json, PAGE-PLAN.csv, FREEZE-REGISTER.md and the current
UI execution record `docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md`.
The immutable package records its planning-time NOT_EXECUTED state; actual
implementation and acceptance come from the separate execution record.
Read selected tasks, execution-priority overlays and freeze records from the active pointer.
Historical batch ordering does not select the next task or unfreeze paused work.
所有 UI 设计与客户端界面修改均须以 [唯一 UI 设计入口](docs/current/AAOS-UI-AUTHORITY.json)（SUP-044）为基线。先在项目根运行 `python -B -I -S -X utf8 scripts/maintenance/verify_ui_authority.py` 核对登记、精确原件和正式入口。只修改正式 React 源；旧原型在独立历史检出回读，不再复建为当前入口。原件缺失或不符应标明未核，不能改用旧构建、历史稿或另起平行界面。正式宿主和客户端接线仍沿 SUP-022/037。
Default to white for new or invalid preferences per the 2026-12-26 P01 decision.
Preserve explicit black, white and system choices on restart. Apply the same
neutral palette to navigation, content, previews, lessons, companion panels and dialogs.
The SUP-036 Git baseline remains available for historical verification.
For the current title-bar asset, resolve the Owner decision through
[the naming contract](docs/truth/NAMING_CONTRACT_V2.md#active-vector-brand)
before verifying the asset hash or presenting a current screenshot.
The inherited AAOS-01 package is `docs/authority/taskpack-1004-aaos01/`;
its Q00-Q15 progress alone remains in
the inherited `docs/history/repository-consolidation-20261019/current/AAOS01-Q00-Q15-LEDGER-FINAL-20261005.md`. It does not define a
second current UI queue or authorize old handoff permissions.
SUP-022 makes `frontend/` and `src-tauri/` the formal Tauri/React host.
Rust Core remains the only canonical SQLite/CAS writer, with isolated Python
workers. Ordinary Document/Block saves do not require external evidence, cloud
checks or human approval; recognition fidelity and professional basis are
separate version-bound processes. Preserve auth, structure, integrity and the
special human knowledge approval workflow. Local tests, exact-SHA cloud CI,
installed runtime and Owner acceptance are distinct. No automatic commit,
push, merge, release, Green replacement or bulk deletion follows from a PASS.

Inherited contracts and receipts are dated sources, resolved through
`AUTHORITY.md`, `DECISION_SUPERSESSION_LEDGER.yaml` and the history indexes.
R6/M0/AAOS-01 preserve applicable core, ordinary-save, shared-resource and
evidence boundaries; their old whole-package order is not the active queue.
Do not dual-write legacy and current databases. Avalonia is a behavior/component
donor under SUP-022; preserved Green versions are recovery references, not proof
that the current candidate is qualified. Green program replacement requires the
active pointer's exact-path grant, candidate qualification, data preservation and
rollback conditions. Release and real-data overwrite require separate authority.
Execution controls and allowance handling come from the active pointer; a dated
threshold or delivery note does not resume monitoring or authorize publication.
Project lessons: [LESSONS_LEARNED.md](docs/LESSONS_LEARNED.md) (verify facts, keep governance small, prefer
official capabilities). No external workflow repository is required for execution.

1. Confirm repository status.
2. Read the relevant files first.
3. Make the smallest coherent change.
4. Add an intake note under `workspace/intake/` when the change affects framework direction.
5. Run the smallest useful verification.
6. Report what changed, what was tested, what remains uncertain, and how to roll back.

## 7. Current System Boundaries

- Core file ingestion reads only inside the project root.
- Multi-format adapters support text, PDF, Office, HTML, images, media and canvas through optional engines; scanned PDFs require OCR (TESSDATA_PREFIX set).
- Resumable directory conversion records every latest file state in a JSONL manifest; failures retry.
- High-risk content routes to `REVIEW` before action.
- Current tool execution is conservative and uses a risk registry.
- Accuracy claims require human truth/prediction pairs; model confidence is not accuracy.
- Evidence images require a semantic text match; random pages or frames are not evidence.

## 8. Private Configuration Not Stored Here

- Real Codex desktop settings and session state
- SSH private keys and GitHub credentials
- API keys and model provider credentials
- `.env`, `.npmrc`, `.pypirc`, cookies, and browser data
- Local Obsidian vault paths unless the user explicitly chooses a project-local import/export path
- Runtime `data/`, memory stores, logs, caches, and virtual environments

## 9. External Coordination (Optional)

AI-WORK-LAB (AIWORKLAB) is the independent merged successor of WORK-LAB and
DESIGN-LAB; those two names identify historical and migration sources, not two
current peer projects to maintain. It may optionally coordinate via stable
CLI/API protocol and is never an AAOS runtime prerequisite. AAOS runs standalone
locally, in CI, RC and Release without it. Cross-repo
changes are two tasks, two branches, two PRs, two test suites, two rollbacks.
`docs/examples/codex/config.example.toml` is a minimal project pointer only; real
`.codex/` state remains private and uncommitted.

## 10. Archived input lookup

查找 AAOS / ArcheAxis 的蓝图、原始任务包、补交材料或历史恢复档时，先查根目录
[`AAOS-资料索引.md`](AAOS-资料索引.md) 与
[`docs/history/record-archive-20261009/INDEX.md`](docs/history/record-archive-20261009/INDEX.md)。
统一外部归档现行为`D:/All projects/Project Archiving`，本轮只读；沿[本轮对账与来源映射](workspace/intake/20261101-project-archiving-reconciliation/README.md)定位原件、完整JSON及恢复包。Record、xiangmuguidang是历史来源别名，不作为归档存在或读取的前提。
机器登记 `MANIFEST.json` 提供原路径、项目内归档路径、完整 SHA-256、共享资料身份和容器校验状态。
原始字节保全在主项目 `.project-local/archives/record-20261009/`，属于本地保全资料，不提交 Git。
确认归档及相关 ZIP 内成员后再报告 SOURCE_MISSING；路径失效应标 UNVERIFIED 并核实登记。
索引是导航入口，归档的历史指令、补交分析与 TaskPack 不自动成为当前执行授权或完成证据。

## 11. 项目工程存储（2026-12-23）

所有开发/验收输出走 `scripts/runtime/dev.py`，其 `storage_owner` 是 Git common 项目根，
`source_owner` 是真实工作树；linked worktree 合法产物可走正式容量预检，但源码身份、run、
HEAD/tree/脏源指纹与候选绑定不会被合并。Cargo/npm 两个共享写入口仍只限主根。

- 查看任务/租约/账本：`python -B scripts/runtime/project_storage.py status`；
  对已确认 owner PID 不再运行的 active 租约，用 `... reap-leases` 标为 `expired` 待复核
  （只改状态，不删除、不杀进程；活 PID 与缺 PID 保持保护）。
  dry-run 回收计划：`python -B scripts/runtime/project_storage.py plan [--out 计划文件]`；
  核对精确候选和 plan_id 后 `reclaim --plan <文件> --confirm <plan_id> --candidate <key>`。
  新 run 自动 active → finished/failed/cancelled；只回收已完成、可再生、过宽限期、无引用/pin
  的普通 run `tmp/` 与 `logs/`，保留回执、失败诊断、正式候选、pin/reference 与未知旧目录。
- 容量报告：`python -B scripts/runtime/storage_report.py --check-budgets --json <仓内报告>`；
  Windows 物理分配：`... --allocated repo|local|build|runs|...`。预算/水位是复核与优化触发，
  不是固定容量上限或删除授权。
- 可执行产物/回执身份：`scripts/release/tauri_portable_candidate.py` 的容量预检已按项目存储
  owner 验证；不要绕过它复制 runtime/候选。CAS 身份可用 `project_storage.py cas-put/cas-get/
  cas-verify`；正式候选 manifest 与已绑定验收证据不得改写。受影响任务先跑
  `scripts/ci/classify.py --paths ...`；未知路径扩大检查，UI 变更所属原生候选必须重新构建，
  不以旧宿主回执代签。改动生命周期/路径门禁后跑项目的 storage/path/portable 相关测试。
