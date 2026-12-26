# AAOS 忽略区与 worktree 只读盘点（删除旧本地仓库前）

**快照**：2026-12-26 22:10–22:23 +08:00（动态目录仍在变化）；范围 `<AAOS_REPO_ROOT>` 与 `<D_DRIVE_ALL_PROJECTS>` 四个关联目录。  
**边界**：只读；未修改 tracked 文件、未执行任何 git 写/删除/提交/推送、未迁移任何数据、未碰 C 盘、未操作 u479；唯一写入为本目录 `governance-analysis/`。  
**口径**：`bytes` 为逻辑字节（不跟随 junction，不按硬链接去重；已做硬链接去重的旧 runs 逻辑值高于实际新增物理占用）。全部内容均未读取敏感正文；只读目录名、元信息与项目/公开证据文件。  
**配套**：[ignored-inventory.json](ignored-inventory.json)；原始扫描 `_local_stats.json`、`_worktrees_raw.json`、`_recovery_coverage.json`、`_external_stats.json` 同目录。

## 0. 结论先行

1. `.project-local` 逻辑合计 **145,300,582,913 B**（145.30 GB，135.32 GiB）/ **1,575,236 文件**；其中 archives 44.19 GB、runs 53.60 GB、dot-ui-0045 15.72 GB、build 14.74 GB、worktrees 6.58 GB、amv 6.96 GB。根忽略区另有 331.78MB（`frontend/node_modules` 为主）。
2. **现有 `Project Archiving\20261225-private-recovery` 不是完整恢复包**：仅 9.89MB/180 文件/160 payloads；只覆盖 frontend-first 95/96、dot-recovery 103/104 的 dirty 行（哈希全部相符），两者未覆盖行都是 `frontend/src/design-system/tokens.css`（51,112B，同一 SHA）；明确不含 ignored/私有工作区。**不可据此删库。**
3. **最高危误删点**：`runs/c5e442ce29/u479-private-archive` 含 840MB 私有 ZIP/交接文档，但 run-metadata 标为 `REGENERABLE_RUN_SCRATCH`、`automatic_deletion=true`；另有 27.19GB 旧 runs 中的正式便携候选（orbit1217、aaos-close-1217、q/s 安装器、各 assemble 候选）；
4. **活动依赖**：u479（CODEX 使用中）、`build/c5e442ce29`、c5e runs、CAS（9 个 u479 宿主 blob，全部校验匹配）、4 个 active lease；冻结前不要碰。
5. 本盘点不产生删除授权。正式删除需：库外私有恢复包完成并复验 → 唯一证据/候选迁移并核对 → 活动 CODEX 释放 → 负责人逐项签收 → 重新 status/哈希复核。

## 1. 删除旧本仓库前必须迁出清单（P0 = 删除阻断；P1 = 唯一历史证据，需归档或书面不保留）

- **P0** `.project-local/archives/`（44.19 GB）— 整体迁 D 盘库外私有恢复包；保留目录结构/硬链接与校验清单；不上传。现有 Project Archiving/20261225-private-recovery 不覆盖本区。
- **P0** `.project-local/runs/`（53.60 GB）— 先整区冻结迁出（或与 CODEX/负责人逐项签核后从迁出包内退役）；包含 be268 正式候选、c5e u479 活动证据、b07 验收和旧 R6 证据。绝不可把全部 53.6GB 当缓存。
- **P0** `.project-local/runs/c5e442ce29/u479-private-archive/`（0.88 GB）— 重点子项：840MB 私有 zip + R479 终审/交接文档；metadata 错标可自动删，禁止按 retention 自动回收。必须按私有资料迁出。
- **P0** `.project-local/cas/`（0.16 GB）— 连 index.json + blobs/sha256 分片全迁；9/9 哈希已核；与 CODEX 协调活跃写。
- **P0** `.project-local/sealed/`（0.01 GB）— 5 组 PASS seal 全迁新库证据区/历史包；15/15 校验通过；保留完整四件套。
- **P0** `.project-local/worktrees/aaos-frontend-first-20261222/.project-local/handoff-20261222/`（0.48 GB）— 整份迁旧 UI 历史包（patches、evidence zips、optics-lab、截图）；浏览器 profiles 不上传。
- **P0** `.project-local/worktrees/aaos-frontend-first-20261222/frontend/src/design-system/tokens.css`（0.00 GB）— 现有恢复包唯一未覆盖行；与 dot-recovery 的 tokens.css 同 SHA dfff54a8…3859fb，补入恢复包。
- **P0** `.project-local/worktrees/dot-aaos-recovery-1223/frontend/src/design-system/tokens.css`（0.00 GB）— 同上；两工作树未覆盖行相同。
- **P0** `.project-local/worktrees/dot-aaos-recovery-1223/.project-local/dot-recovery/`（0.00 GB）— 复制两文件并核 SHA：AAOS-D-Restoration-Index.json + AAOS-Library-Search-Hierarchy.patch。
- **P0** `workspace/intake/20261225-dsh-backend/evidence-r2/`（0.00 GB）— 3 个被忽略的 B10-R2 原始证据文件；随 sealed/raw evidence 迁入新库并核 SHA（记录在 §7）。
- **P0** `git refs: work/aaos-dsh-backend-20261225 @afbfb9e0; integration/aaos-unified-r445-20261226 @175868e6; stash@{0} @03eed166`（按引用/体积另计）— 删除 .git 前保存 bundle（至少上述两分支 + stash）；根分支 19 个提交不在 u479 或 origin；u479 分支含 merge/governance/unified；stash 标签称 superseded 但未合入 origin，先保留。等 CODEX 释放 u479 后执行。
- **P1** `.project-local/dot-ui-0045/`（15.72 GB）— 整目录迁库外旧 UI 历史包，或书面决定不保留；最低集合：temp/r447-verify、r447-verify/.git、source dirty diff+runs、顶层 zips/脚本/日志。先确认 DOT 已空闲。
- **P1** `.project-local/amv/.git`（0.63 GB）— 至少以 bundle/镜像保存唯一 3,966 提交与 58,737 objects；随后整份 amv 可弃缓存。建议整 amv 迁出（6.96GB）。
- **P1** `.project-local/dot-checkout-r6, -r6b, -r6c, -r6d`（0.30 GB）— 四目录 304MB 冷迁旧 UI 历史包；或核明已由 archives/frontend-ui 覆盖后退役。本轮不删。
- **P1** `.project-local/inbox/`（0.00 GB）— 整体迁入交接/历史包；含 taskpack、真实源资料 zip 与 worktree 保留补丁。
- **P1** `.project-local/tools/ + .project-local/win-native-1221-notes.md`（0.00 GB）— 随 sealed/win-native 证据迁出；小文件直接复制并核 SHA。
- **P1** `.project-local/task-runtime/run-ledger.json (+ lead-*.log, lead-reclaim-plan.json)`（0.00 GB）— 复制 838 条 ledger 快照与小日志；不要编辑活动 ledger。
- **P1** `.project-local/runs/4f98e1a458, 71586e6454, b07-*, accept-mobile-voice-20261221, b05-compat, dsh-r2-logs, r41-model-red, 1b3d..., 3ef..., a79a...`（按引用/体积另计）— 随 .project-local/runs/ 整区迁出；没有本轮安全可删项；待专项映射/核对。
- **P1** `.project-local/worktrees/aaos-frontend-first-20261222/.project-local/archives/`（0.06 GB）— 可随整份 .project-local 迁出；先核是否已由根 archives/frontend-ui 覆盖。

**现有恢复包缺口（精确）**：`AAOS-OLD-FRONTEND` 95/96、`AAOS-OLD-RECOVERY` 103/104；未覆盖的 `tokens.css` 两处同文件同哈希 `dfff54a8cf2d879c243ec1ec2079ed255b61b1017ba6d956f755729ee33859fb`。160 payloads（6,818,228B）全部 SHA 匹配；`cleanup_allowed=false`。建议把“补迁 tokens.css + dot-recovery 两文件 + handoff-20261222 + archives 副本”纳入新库外恢复包。

## 2. 各 worktree 只读结果

| Worktree | HEAD / 分支 | 变更 / untracked | 忽略区 | 结论与必做 |
|---|---|---|---|---|
| `root` | `work/aaos-dsh-backend-20261225` @afbfb9e0；ahead 19，不在 u479，也不在 origin current。 | tracked 0（staged 0/unstaged 0）；untracked 0 条/0 文件 | .project-local 145.29GB；其它 0.33GB | 干净；根分支须单独 bundle；忽略区即 .project-local（另见下文），其它忽略 331.78MB 可重建。 |
| `aaos-dsh-merge-20261225` | `work/aaos-dsh-backend-20261225-merge` @8dd77f2d；ahead 13；u479 祖先。 | tracked 0（staged 0/unstaged 0）；untracked 0 条/0 文件 | .project-local 0.00GB；其它 0.00GB | 仅分支提交需保；已被 u479 包含，无本地唯一文件。 |
| `aaos-frontend-first-20261222` | `work/aaos-frontend-first-20261222` @aa64ee16；origin 祖先；96 dirty。 | tracked 77（staged 47/unstaged 61）；untracked 19 条/19 文件 | .project-local 0.90GB；其它 0.33GB | P0 保 handoff-20261222 453.56MiB + 未覆盖 tokens.css；archives 副本另核；95/96 已在恢复包。 |
| `dot-aaos-recovery-1223` | detached @aa64ee16；104 tracked dirty，0 untracked。 | tracked 104（staged 96/unstaged 35）；untracked 0 条/0 文件 | .project-local 0.00GB；其它 0.00GB | P0 补 tokens.css + `.project-local/dot-recovery`（34KB）；103/104 已在恢复包。 |
| `u479` | `integration/aaos-unified-r445-20261226` @175868e6；ahead 33，含 merge/governance/unified；CODEX 使用中。 | tracked 0（staged 0/unstaged 0）；untracked 0 条/0 文件 | .project-local 0.00GB；其它 0.33GB | **勿动**；冻结后保 175868e6 ref、CAS、c5e runs、build/c5e；树可由 Git+依赖重建。 |
| `aaos-governance-20261226` | `work/aaos-governance-20261226` @53429a6a；ahead 32；u479 祖先。 | tracked 0（staged 0/unstaged 0）；untracked 0 条/0 文件 | .project-local 0.00GB；其它 0.00GB | 仅分支提交需保；已被 u479 包含，无本地唯一文件。 |

补充：
- 根（`work/aaos-dsh-backend-20261225`）干净；相对 origin ahead 19；**不是** u479 分支祖先，其 19 个提交必须单独保存在 bundle。
- `integration/aaos-unified-r445-20261226`（u479 @175868e6）ahead origin 33，包含 `work/aaos-governance-20261226`、`integration/aaos-unified-20261226`、`work/aaos-dsh-backend-20261225-merge`；`merge` 另是 `governance` 的祖先。其余旧 `codex/*`、mobile、`main` 分支均为 `origin/integration/aaos-current` 祖先。
- 共同 `.git` 另有 `stash@{0}` = `03eed1660fd246a0ff65458ca005be39a74293ba`（“superseded” 名称，但不在 origin；13 文件、+736/−103），删除前先另存或核明已被覆盖。
- `aaos-frontend-first` ignored `.project-local` 明细：handoff-20261222 **475,595,566B/8,488f**、archives **57,536,271B/52f**、rt **367,101,705B/13,198f**、build 26,438B；合计 900,259,980B/21,739f。`handoff-20261222` 含 patches、evidence zips、`optics-lab` 275.39MB、20+ 组 native 外观截图与浏览器 profile，是旧 UI 唯一证据，必须迁。
- `dot-aaos-recovery-1223/.project-local/dot-recovery/`：`AAOS-D-Restoration-Index.json` 28,398B + `AAOS-Library-Search-Hierarchy.patch` 6,039B。
- `u479` 的 `.project-local` 仅空目录；node_modules 329.13MB/18,078f。

## 3. `.project-local` 顶层分类汇总

| 顶层面积 | 逻辑大小 / 文件数 | 分类 | 处理方向 |
|---|---:|---|---|
| `.project-local/amv` | 6.96 GB / 42,600 | **HISTORICAL-UNIQUE** | P1：至少保留 .git（bundle 或原 pack）+ assets/受控工作树，整份 amv 需在删旧库前迁出；迁出并完成可恢复验证后，其 build/node_modules/py 可再列为回收候选。 |
| `.project-local/archives` | 44.19 GB / 512,061 | **PRIVATE-LOCAL** | P0：先整体迁到 D 盘库外私有恢复包并核验（保留硬链接/目录结构或做校验清单），不得上传、不得当缓存删。现有 Project Archiving/20261225-private-recovery 仅 9.89MB，不覆盖本区。 |
| `.project-local/build` | 14.74 GB / 69,718 | **REPRODUCIBLE-CACHE** | 本轮不得整删；冻结并保留 build/c5e442ce29（活跃 u479）及任何被正式候选引用的 exe；其余（cargo/tauri/be268 venv/cargo-mobile 约 9.68GB）待冻结后按重建演练回收。 |
| `.project-local/cache` | 1.75 GB / 44,306 | **REPRODUCIBLE-CACHE** | 本轮保留；作为可回收候选，先做同版本干净离线恢复演练，再决定回收。 |
| `.project-local/cas` | 0.16 GB / 11 | **RUNTIME-DEPENDENCY** | P0：与 CODEX 协同，连同 index.json 与分片 blobs 迁入新库/证据区；活跃期间不得删、不得改；至少保留全部 9 个可由哈希复核的 blob。 |
| `.project-local/desk-1798207663133` | 0.00 GB / 4 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；不迁。 |
| `.project-local/desk-1798207854771` | 0.00 GB / 4 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；不迁。 |
| `.project-local/desk-1798209107578` | 0.00 GB / 4 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；不迁。 |
| `.project-local/desk-1798210378610` | 0.00 GB / 4 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；不迁。 |
| `.project-local/dot-checkout-r6` | 0.03 GB / 73 | **HISTORICAL-UNIQUE** | P1：四目录合计 304MB 冷迁旧 UI 历史包，或确认已由 archives/frontend-ui 覆盖后退役；本轮不删。 |
| `.project-local/dot-checkout-r6b` | 0.09 GB / 132 | **HISTORICAL-UNIQUE** | P1：四目录合计 304MB 冷迁旧 UI 历史包，或确认已由 archives/frontend-ui 覆盖后退役；本轮不删。 |
| `.project-local/dot-checkout-r6c` | 0.09 GB / 134 | **HISTORICAL-UNIQUE** | P1：四目录合计 304MB 冷迁旧 UI 历史包，或确认已由 archives/frontend-ui 覆盖后退役；本轮不删。 |
| `.project-local/dot-checkout-r6d` | 0.09 GB / 136 | **HISTORICAL-UNIQUE** | P1：四目录合计 304MB 冷迁旧 UI 历史包，或确认已由 archives/frontend-ui 覆盖后退役；本轮不删。 |
| `.project-local/dot-ui-0045` | 15.72 GB / 133,833 | **HISTORICAL-UNIQUE** | P1：整目录冷迁到库外旧 UI 历史包，或书面决定不保留。至少先保 temp/r447-verify、r447-verify/.git、source 的 dirty diff（139+2）及其 runs、全部顶层 evidence zip 与收据；不得当缓存删。DOT 于 12/24 仍在用，动手前先确认已空闲。 |
| `.project-local/handoff-out` | 0.00 GB / 36 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；如需留证可整体随小证据包保留，不作为必迁项。 |
| `.project-local/inbox` | 0.00 GB / 40 | **HISTORICAL-UNIQUE** | P1：随新库交接证据或旧库历史包迁出；体积小、唯一，不应丢。 |
| `.project-local/mobile-labs` | 0.01 GB / 60 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；待 CODEX 移动端测试结束并确认无需调试现场后可删。 |
| `.project-local/mobile-protocol-B3xMsF` | 0.01 GB / 242 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；待移动测试结束可删；如需留证只留 protocol.json/结果，不复制 profile。 |
| `.project-local/mobile-protocol-N19EtW` | 0.01 GB / 234 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；待移动测试结束可删；如需留证只留 protocol.json/结果，不复制 profile。 |
| `.project-local/mobile-protocol-kboChX` | 0.01 GB / 201 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；待移动测试结束可删；如需留证只留 protocol.json/结果，不复制 profile。 |
| `.project-local/mobile-protocol-obT9lR` | 0.01 GB / 234 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；待移动测试结束可删；如需留证只留 protocol.json/结果，不复制 profile。 |
| `.project-local/mobile-protocol-rAzkdM` | 0.01 GB / 242 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；待移动测试结束可删；如需留证只留 protocol.json/结果，不复制 profile。 |
| `.project-local/mobile-protocol-taS1Ii` | 0.01 GB / 234 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；待移动测试结束可删；如需留证只留 protocol.json/结果，不复制 profile。 |
| `.project-local/mobile-protocol-uSRoiI` | 0.01 GB / 242 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；待移动测试结束可删；如需留证只留 protocol.json/结果，不复制 profile。 |
| `.project-local/qa-1798207876277` | 0.00 GB / 2 | **REPRODUCIBLE-CACHE** | 可回收候选；不迁。 |
| `.project-local/qa-1798210397771` | 0.00 GB / 2 | **REPRODUCIBLE-CACHE** | 可回收候选；不迁。 |
| `.project-local/rt` | 0.37 GB / 13,594 | **RUNTIME-DEPENDENCY** | 旧 runtime 退役前保留；新库如需自包含运行须整体复制并保留 manifest；不得为清空间而删活动运行底座。 |
| `.project-local/sealed` | 0.01 GB / 20 | **HISTORICAL-UNIQUE** | P0：5 组全部迁出/入新库证据区；public/sanitized 可受控归档，原始证据不得因 public 包已封而删除。 |
| `.project-local/tmp` | 0.00 GB / 133 | **REPRODUCIBLE-CACHE** | 可回收候选（非本轮）；极小，也可整体随旧库历史包保留以利复现。 |
| `.project-local/tools` | 0.00 GB / 2 | **HISTORICAL-UNIQUE** | P1：随 sealed 证据包一起迁出；体积可忽略。 |
| `.project-local/win-native-1221-notes.md` | 0.00 GB / 1 | **HISTORICAL-UNIQUE** | P1：随旧 Windows-native 证据包迁出；不上传为公开文档前先检查本机路径。 |
| `.project-local/worktrees/aaos-dsh-merge-20261225` | 1.00 GB / 15,635 | **HISTORICAL-UNIQUE** | 清点并保留其分支提交（已被 u479 分支包含）；无本地唯一文件，无需整树迁出；确认 u479 ref/bundle 已迁即可。 |
| `.project-local/worktrees/aaos-frontend-first-20261222` | 2.23 GB / 55,164 | **HISTORICAL-UNIQUE** | P0：迁出 handoff-20261222 + 两个 withheld CSS；95/96 dirty 行已由现有私有恢复包覆盖且 SHA 全部相符；另 1 行 tokens.css(51,112B) 未覆盖。建议整份 .project-local 归档（900MB，含唯一截图/补丁/zip）；rt/build/node_modules 在归档后可再回收。 |
| `.project-local/worktrees/dot-aaos-recovery-1223` | 1.01 GB / 15,439 | **HISTORICAL-UNIQUE** | P0：现有私有恢复包覆盖 103/104 行（SHA 全符）；补迁 tokens.css 与 .project-local/dot-recovery/ 两文件；其余可重检出不单独迁。 |
| `.project-local/worktrees/u479` | 1.33 GB / 33,766 | **RUNTIME-DEPENDENCY** | P0 勿动：等 CODEX 结束再冻结。保留分支 ref/bundle（175868e6）、CAS 9 blobs、c5e 活动 runs 与 build/c5e；u479 树本身可由 Git+依赖恢复，不需按文件整树备份。 |
| `.project-local/worktrees/aaos-governance-20261226` | 1.00 GB / 15,688 | **HISTORICAL-UNIQUE** | 保留分支提交（已被 u479 分支包含）；无本地唯一文件；整树可在新库重建。 |
| `.project-local/task-runtime/agent-tmp` | 0.01 GB / 13,417 | **REPRODUCIBLE-CACHE** | 可回收候选；本轮不删。 |
| `.project-local/task-runtime/lead-aaos-doc-gate.log` | 0.00 GB / 1 | **HISTORICAL-UNIQUE** | P1：可随 ledger 小证据保留。 |
| `.project-local/task-runtime/lead-aaos-docs.log` | 0.00 GB / 1 | **HISTORICAL-UNIQUE** | P1：可随 ledger 小证据保留。 |
| `.project-local/task-runtime/lead-aaos-producer-tests.log` | 0.00 GB / 1 | **HISTORICAL-UNIQUE** | P1：可随 ledger 小证据保留。 |
| `.project-local/task-runtime/lead-aaos-storage-final.log` | 0.00 GB / 1 | **HISTORICAL-UNIQUE** | P1：可随 ledger 小证据保留。 |
| `.project-local/task-runtime/lead-aaos-targeted.log` | 0.00 GB / 1 | **HISTORICAL-UNIQUE** | P1：可随 ledger 小证据保留。 |
| `.project-local/task-runtime/lead-reclaim-plan.json` | 0.00 GB / 1 | **HISTORICAL-UNIQUE** | P1：可随 ledger 小证据保留。 |
| `.project-local/task-runtime/lead-verify-tmp` | 0.00 GB / 0 | **RUNTIME-DEPENDENCY** | 运行期占位；无内容。 |
| `.project-local/task-runtime/pytest-cache` | 0.00 GB / 5 | **REPRODUCIBLE-CACHE** | 可回收候选；本轮不删。 |
| `.project-local/task-runtime/pytest-tmp` | 0.79 GB / 65,162 | **REPRODUCIBLE-CACHE** | 可回收候选（最大安全缓存）；待测试全部结束后可删，本轮不删。 |
| `.project-local/task-runtime/run-ledger.json` | 0.00 GB / 1 | **HISTORICAL-UNIQUE** | P1：删除前复制一份快照随历史账本保存；不要直接编辑或当作唯一回执。 |
| `.project-local/task-runtime/run-ledger.lock` | 0.00 GB / 1 | **RUNTIME-DEPENDENCY** | 不要迁移/复制为证据；保持运行期。 |
| `.project-local/py` | 0.21 GB / 2,299 | **REPRODUCIBLE-CACHE** | 可回收候选；删 amv/py 或迁 amv 时同步处理 junction，避免误删目标。 |

（`py` 为 junction，213,401,001B/2,299f，已在 amv 内计数，未重复计入总和；`governance-analysis` 为本任务输出目录，不计入。）

**按类别合计（逻辑字节）**：
- **HISTORICAL-UNIQUE**：57,054,400,472 B（53.14 GiB），586,036 文件，66 个面积
- **PRIVATE-LOCAL**：44,185,973,881 B（41.15 GiB），512,061 文件，1 个面积
- **RUNTIME-DEPENDENCY**：25,505,036,316 B（23.75 GiB），267,201 文件，6 个面积
- **REPRODUCIBLE-CACHE**：17,395,131,848 B（16.20 GiB），194,486 文件，21 个面积
- **UNKNOWN**：1,160,040,396 B（1.08 GiB），15,452 文件，3 个面积

### 3.1 archives（PRIVATE-LOCAL，44.19GB/512,061f）

| 子目录 | 逻辑大小 | 文件数 | 性质 |
|---|---:|---:|---|
| `archives/c-final-20261223` | 27,624,732,729 B | 281,360 | C 盘最终迁移副本（18 根+ArcheAxis-Knowledge-OS，281,360 文件）；含 .codex guard 重建、个人/私有目录与迁移 manifest；RECOVERY-INDEX 称最终可恢复副本。 |
| `archives/d-final-20261223` | 11,427,855,797 B | 197,382 | D 端旧工作树残差最终归档（worktree-residuals 11.38GB、migration metadata 39.46MB、amvdiag、WorkBuddy 原型）；含旧 worktree 私有残留。 |
| `archives/c-drive-retirement-20261223` | 3,726,025,051 B | 28,341 | 前期部分归档（28,341 文件；含旧 Git bundle、staged/unstaged 补丁、旧对象副本、部分源码与回执），含 5.37MB SHA256SUMS；不是最新最终副本，仍有历史唯一物，不能因被 c-final 部分覆盖而删。 |
| `archives/frontend-ui` | 1,373,795,842 B | 4,713 | 旧 UI 权威目录归档（1.37GB）：history 1.07GB、v1 268.65MB、records 23.6MB、current 13.92MB；属旧 UI 历史证据，含本地构建原件；不是当前正式入口。 |
| `archives/dot-recovery-patches-20261223` | 33,555,011 B | 263 | 外观/shell 补丁 263 文件 33.56MB + SHA256SUMS/recovery-index/visual-evidence-index；RECOVERY-INDEX 记载 bad=0；补丁应用/重建未做。 |
| `archives/governance-20261223` | 6,879 B | 1 | 6,879B ARCHIVE-POINTERS.md；指向治理包与 A/B runtime 恢复演练的导航，不是新验收声明。 |
| `archives/RECOVERY-INDEX.md` | 2,572 B | 1 | 2,572B 恢复索引；SHA256 a46ea6…3cab91；仍援引 12/23 历史状态并声明非新验收；迁出时保留并更新实际去处。 |

`c-final-20261223`（27.62GB，281,360f）与 `d-final-20261223`（11.43GB，197,382f）是两代私有恢复副本；`d-final/worktree-residuals` 11.38GB 含 8 个旧工作树残差（ui-repair-1221 5.42GB、win-native-aa64-standalone 2.68GB 等）。`c-drive-retirement` 虽部分被覆盖，但含旧 Git bundle/补丁/对象，仍不能当重复删。`frontend-ui` 是旧 UI 权威原件归档（1.37GB），不是当前 UI 入口。**现有 `Project Archiving/20261225-private-recovery` 不包含这些。**

### 3.2 runs（53.60GB/542,413f，13 个桶 + 36 个顶层小文件）

| runs 子项 | 逻辑大小 / 文件数 | 分类 | 依据 |
|---|---:|---|---|
| `runs/1b3d5c3e3f` | 0.011 GB / 1,345 | **UNKNOWN** | 10.84MB/1,345 文件，303 个 legacy mf31-* 微小 run（alias/citation/emit/tests 等，单 run 数 KB–9.7MB）；全部 UNCLASSIFIED_PRESERVE，未证明正式候选价值。 |
| `runs/3ef80dd78f` | 0.000 GB / 23 | **UNKNOWN** | 65,889B/23 文件，4 个 legacy guard-* run；UNCLASSIFIED_PRESERVE，未证明正式价值。 |
| `runs/4f98e1a458` | 1.418 GB / 14,249 | **HISTORICAL-UNIQUE** | 1.42GB/14,249 文件，28 个 legacy run，全部 UNCLASSIFIED_PRESERVE；旧 R6 前端 trial（r6-before 201MB 含 candidate 目录、r6-ai-final、r6-follow-audit 等），含 AAOS-31695d6bbae4-TRAE.zip（38.97MB）、AAOS-273b79fe41d5-frontend.zip（38.90MB）等前端交付 zip。 |
| `runs/71586e6454` | 0.093 GB / 865 | **HISTORICAL-UNIQUE** | 93.05MB/865 文件，11 个 legacy win-native-1221 试跑（tauri-host-aa64、ui-aa64*、tauri-aa64*、core-aa64*），全部 UNCLASSIFIED_PRESERVE；与 win-native-1221-notes 及 d-final residuals 相关。 |
| `runs/a79a90201c` | 1.149 GB / 14,084 | **UNKNOWN** | 1.15GB/14,084 文件，27 个 legacy run 全部 UNCLASSIFIED_PRESERVE；主要是 26 个约 43–45MB 的 frontend-dist/build 验证 run，元数据不完整，未证明可由当前重建或已被归档覆盖。 |
| `runs/accept-mobile-voice-20261221` | 0.000 GB / 44 | **HISTORICAL-UNIQUE** | 446,574B/44 文件：REPORT.md 8.2KB + logs/logs-first-pass + tree + pytest-cache；移动语音验收报告。 |
| `runs/b05-compat` | 0.001 GB / 93 | **HISTORICAL-UNIQUE** | 1,447,350B/93 文件：B05 兼容性探测脚本、日志与 directions；无单独 REPORT，但为 B05 验收/兼容性诊断证据。 |
| `runs/b07-mobile-sup044-20261225` | 0.040 GB / 443 | **HISTORICAL-UNIQUE** | 39.87MB/443 文件，21 个直接条目：fixtures 39.83MB + 构建/权限/协议/生命周期日志与 final-git-status；B07 mobile SUP-044 证据。 |
| `runs/b07-task11-mobile-protocol-20261225` | 0.066 GB / 710 | **HISTORICAL-UNIQUE** | 65.82MB/710 文件，36 个直接条目：fixtures 52.97MB、fixtures-helper 12.75MB，另有 dot/ff mobile-uncommitted.diff、protocol/lifecycle/authority 日志与 final-git-status；非现代 ledger run，系 B07 Task11 移动协议验收证据。 |
| `runs/be268a2d33` | 27.186 GB / 290,669 | **HISTORICAL-UNIQUE** | 27.19GB/290,669 文件，1,524 个 run 目录。1,053 个带 legacy run-metadata 且 retention=UNCLASSIFIED_PRESERVE（23.86GB）+ 30 个无 run-metadata（3.02GB，含 orbit1217、aaos-close-1217、q、s、r41-audit 等）；共 26.88GB 不在现代 ledger。含正式便携候选：orbit1217 3.41GB（4 份 AAOS-Orbit 0.6.14 候选 ZIP 各约 506MB + exe + refs-review.git）、aaos-close-1217 1.91GB、w1217-fixed、q/s 各带 ~370MB NSIS 安装器、l6/r19r/r19c/close-b19/b20 assemble 及 runtime（带 portable-receipt.json/候选目录）、r19c/r19r/r41 证据；12/24 已做同卷硬链接去重（逻辑字节仍重复计）。不是缓存垃圾。 |
| `runs/c5e442ce29` | 23.636 GB / 219,829 | **RUNTIME-DEPENDENCY** | 23.64GB/219,829 文件，397 个实际 run 目录（ledger 400 条，含 3 个 active 条目）。全部为 u479 工作树运行：ledger 303 finished、94 failed、3 active（审计时）；核心产物包括 u479-private-archive 882.75MB（5 个私有 zip + 原始交接文档）、u479-design-ref 649.34MB（230 PNG）、p01-matrix1/2/3 各 ~1.0GB（共约 3.11GB，1,145 张 PNG 的 matrix3 等）、p01-proof* 与 u479-proof*、r445-intake 163.66MB、u479-om-source 105.41MB；另有 12 个 `*-rt` 运行副本合计 12.72GB（157,464 文件）标为 RETAINED_PRESERVE。 |
| `runs/dsh-r2-logs` | 0.000 GB / 21 | **HISTORICAL-UNIQUE** | 96,276B/21 文件：R2 红/绿/回归测试日志（check/green/red/reg/final）；诊断证据，非正式封存回执。 |
| `runs/r41-model-red` | 0.000 GB / 2 | **HISTORICAL-UNIQUE** | 64,613B/2 文件：model_provider.rs.bak（54,689B）、model_providers.rs.bak（9,924B）；R4.1 修改前备份，未受 Git 跟踪。 |
| `runs/` 顶层 36 个小证据/探针/日志 | 0.000 GB / 36 | **HISTORICAL-UNIQUE** | 含 `_route_list.txt`、probe 脚本、r3/r41 模型诊断输出；均 <300KB，非正式封存回执；详见 JSON areas。 |

**runs 的关键计数**：
- ledger 快照 838 条：finished 434、failed 313、cancelled 73、expired 15、active 3（另观察到 be268 `dadafdca7c60` active/expired 状态边界；以实时读取为准）；retention：RETAINED_PRESERVE 84（18.09GB）、REGENERABLE_RUN_SCRATCH 350（3.34GB）、DIAGNOSTIC_PRESERVE 386（2.45GB）、EXPIRED_REVIEW 15、ACTIVE_LEASE 3。
- **旧 runs 不只在 ledger**：`be268a2d33` 有 1,053 个 legacy UNCLASSIFIED_PRESERVE（23.86GB）+ 30 个无 metadata（3.02GB）不在 ledger；`4f98` 28 个、`a79a` 27 个、`71586` 11 个、`1b3d` 303 个、`3ef` 3 个 legacy run 同样不在 ledger。
- **不是临时**的正式候选举例：`be268a2d33/orbit1217`（3.41GB；4 份 AAOS-Orbit 0.6.14 ZIP 各约 506MB + 4 exe + refs-review.git 619MB）、`aaos-close-1217`（1.91GB）、`q`/`s`（各约 370MB NSIS 安装器）、`l6/r19r/r19c/close-b19/b20-assemble`（各 ~1.11–1.18GB，含 `星环便携候选` 和 portable-receipt.json）、`r19c/r19r/r41` 证据等。
- **c5e/u479 细节**：`u479-private-archive` 882,751,269B（5 zip 840MB + 交接文档）**误标可自动删**；`u479-design-ref` 649,338,700B（230 PNG）；`p01-matrix3` 1,063,694,336B（540 PNG）、matrix1/2 各 ~1.02GB；`r445-intake` 163.66MB；`u479-om-source` 105.41MB；12 个 `*-rt` 运行副本共 **12,715,006,918B/157,464f**（RETAINED_PRESERVE，当前不可删）。
- 12/24 之前已对 be268 旧 runs 做同卷硬链接去重（逻辑重复约 14.305GB）；**拷贝/归档时必须保留硬链接语义或材料化为普通文件，不能把逻辑 27.19GB 误当唯一体积**。本表 `bytes` 为逻辑值。

### 3.3 dot-ui-0045（15.72GB/133,833f，旧 UI 历史证据）

- `temp/r447-verify`：3,430,743,359 B / 25,615 文件 — R447–R479 最新旧 UI 验证证据（991 直接条目、294 日志目录、166 zips、大量截图）；不是缓存。 **动作**：优先整迁；至少保全部 zip+manifest/日志+关键截图。
- `source`：2,389,206,077 B / 17,441 文件 — 旧检出 @c367786（根对象库可达）；dirty 139 修改 + 2 未跟踪（material-language.css、reading-finish.css）；含 `.project-local/runs` 1.38GB；与 r447-verify 哈希全不同。 **动作**：至少保存 full diff+未跟踪文件+runs；建议整迁。
- `r447-verify`：1,270,456,335 B / 5,974 文件 — 干净 @44859de；独立 .git 569MB/16,998 objects，提交不在根对象库；tracked 源码 ~600MB；.project-local/runs 581MB。 **动作**：整包该 .git（bundle/mirror）+ 证据。
- `visual-system-r7..r22（23 组）`：5,237,222,400 B / 47,695 文件 — 5.24GB 旧 UI 视觉轮次证据。 **动作**：冷迁；至少保每轮 manifest/receipt/关键截图。
- `顶层 evidence zip`：113,780,450 B / 26 文件 — 约 113.78MB，含 P14/P16/P19/Visual-0112/Final 等证据 ZIP。 **动作**：最优先复制；单文件性价比最高。
- `其余旧 UI 证据/脚本/日志`：3,281,200,026 B / 37,082 文件 — 约 3.28GB；p14/p15/p16/p17/reader/knowledge/learning/appearance/browser-evidence 等（含 profile）、验证脚本、overlay、日志。 **动作**：整包；如空间不足至少保脚本/日志与关键轮次。

**旧 UI 历史唯一性证据**：`source`（@c367786）虽在根 Git 可达，但其 139+2 dirty 行不在 `r447-verify` 中（逐文件 SHA 对比 0/141 相同、2 个未跟踪文件缺失）；`r447-verify` 的 44859de 提交与 .git 不在根对象库。`dot-checkout-r6*` 另有 304.25MB 旧 UI 权威快照（4 目录，含 source.tar 及 docs/frontend/workspace），属旧 UI 历史保留，优先级低于 dot-ui。

### 3.4 build / cache / rt / amv / task-runtime / cas / sealed / mobile

- **build（14.74GB；REPRODUCIBLE-CACHE，含活跃子项）**：`c5e442ce29` **5.06GB 活跃 u479 构建**（P0 不可碰；22:13 仍在写 ArcheAxis.exe 18,060,288B）；`cargo` 5.29GB + `tauri` 3.16GB + `be268` venv 637MB + `cargo-mobile-b07` 598MB；`vite-cache` 931B，4 个空桶。旧 `build/tauri/release/ArcheAxis.exe` 45.79MB（12/20，早于 r6 提交）不可用作当前基线（win-native notes 已指出）。
- **cache（1.75GB；REPRODUCIBLE-CACHE）**：cargo 762.8MB、uv 697.0MB、win-deps 174.7MB、npm 113.3MB、provider-registry 2.5MB。须先做同版本干净离线恢复演练，不能凭存在推断可恢复。
- **rt（373.45MB/13,594f；RUNTIME-DEPENDENCY）**：Python 3.12 234MB + workers 104MB + core exe 26MB + shared/manifest/start 脚本；旧后端运行底座，不含验收证据；旧 runtime 被替代前保留。
- **task-runtime（802.51MB）**：pytest-tmp 791.02MB/65,162f、agent-tmp 9.11MB、pytest-cache 131KB（皆 REPRODUCIBLE-CACHE）；`run-ledger.json` 2.24MB（838 条，HISTORICAL-UNIQUE，活动更新中）及 lead 小日志 4.5KB + reclaim plan；`run-ledger.lock` 1B 运行锁。拆分见 JSON areas。
- **cas（162.53MB；RUNTIME-DEPENDENCY）**：9 blobs 全量 SHA 核对匹配 index；分片路径 `blobs/sha256/<2位>/<sha>`；键覆盖 u479-f445..f452 host 与 f6 recording；最新 14:09:44Z，仍在增长。与 u479 一起迁移/冻结。
- **sealed（9.26MB/20f；HISTORICAL-UNIQUE）**：5 组 PASS，15 条 SHA256SUMS 全部通过；public/sanitized ZIP + manifests + sums。`original_evidence_root=workspace/intake/20261225-dsh-backend`；raw evidence 未入 public 包。
- **amv（6.96GB；HISTORICAL-UNIQUE）**：孤儿独立仓库，detached @91d1521f，3,966 提交、58,737 objects（599.81MiB pack），根对象库没有该 HEAD；origin 指向已不存在的路径。现状 clean。其 `.project-local/build` 4.41GB、node_modules 410.5MB、py 213.4MB 可回收，但必须先保 git 历史；建议整 amv 迁出。
- **mobile-labs / mobile-protocol-* / desk-* / qa-* / handoff-out / tmp**：合计约 0.10GB；测试 SQLite、隔离 Chromium profile、协议 JSON、QA 样本、临时 handoff 与探针；均 REPRODUCIBLE-CACHE（非正式证据），可回收候选；profile 不上传。
- **dot-checkout-r6/r6b/r6c/r6d（304.25MB；HISTORICAL-UNIQUE）**：旧 UI 权威快照，各含 source.tar（16–16.8MB）及 docs/frontend/workspace；r6b–r6d 另含 57.5MB `.project-local/archives`。P1。
- **inbox（3.35MB；HISTORICAL-UNIQUE）**：DSH 4.1 taskpack + 真实源资料包；main-worktree-preserve 4 文件。
- **tools / win-native-1221-notes.md**：16.7KB + 2.73KB；唯一封存脚本与旧 Windows-native 笔记；P1。

## 4. `<D_DRIVE_ALL_PROJECTS>` 关联目录（只读，只量大小/性质）

| 目录 | 逻辑大小 / 文件数 | 性质 | 处置建议 |
|---|---:|---|---|
| `_AAOS-Governance-20261223` | 405,984,096 B / 297 | 项目治理/迁移报告、工程补丁、manifests/results（含 12/24 runs 硬链接去重记录与 42MB JSON）、archive/legacy-git、C 基线；项目相关历史保留，含本机路径/私有扫描 | **不要误删**；只读保留；不整体上传；是本轮分类的重要既有证据 |
| `AAOS-ACL-RECOVERY-20261225` | 59,829 B / 3 | Windows ACL 备份脚本/报告/备份 JSON（60KB）；权限恢复材料，不是代码/档案恢复包 | **保留私有**；不误当源码恢复；不上传 |
| `ArcheAxis.Knowledge.Green-x64` | 1,118,575,057 B / 13,329 | 已安装旧 Green 0.6.14-win11-e094837a-5323ba6d（app/receipts/Start/SHA256SUMS/Windows回执）；历史运行回退版本，不是源码或当前候选 | 不要删；在替换版本与回退验证完成前作为恢复参考；不并入新仓源码 |
| `Project Archiving` | 1,293,544,569 B / 2,864 | 统一外部归档：`_资料库` 1.15GB、`AAOS项目` 64.52MB、文档阅读版/完整对话/各项目等；`20261225-private-recovery` 9.89MB/180f 仅审阅过的 160 payloads | **不要误删**；保留；可在此（库外）新建完整私有恢复子包，但现有包不等于 44GB archives 或 runs 的恢复 |

## 5. 可回收但**不是本轮删除**清单

> 这些不是删除授权；每条都有前置条件。很多是活动 CODEX/构建/测试所需。runs 的未证明项不在本清单。

- `.project-local/task-runtime/pytest-tmp, agent-tmp, pytest-cache`：0.80 GB。条件：所有 pytest/CODEX 任务结束；属临时测试目录，无验收证据；本轮不删。
- `root ignored outside .project-local (frontend/node_modules + pycache/egg-info/etc)`：0.33 GB。条件：旧库冻结后 node_modules 与 Python bytecode/caches 可删；frontend/node_modules 328,535,774B/17,988f；mobile/node_modules 为 junction 到 amv（82,020,265B），不重复计。
- `worktree node_modules: aaos-frontend-first-20261222 + u479`：0.66 GB。条件：两工作树退役/迁出后；frontend 328,535,774B + u479 329,126,462B；均由 npm 同版本重建。
- `.project-local/cache/`：1.75 GB。条件：cargo/uv/npm/win-deps/provider-registry 离线缓存；须先做同版本干净离线恢复演练；本轮不删。
- `.project-local/build/（除 build/c5e442ce29）`：9.68 GB。条件：旧库构建冻结且新库完成同源重建；c5e active 5.06GB 不在此数内，本轮不删。
- `amv caches: .project-local/build 4.41GB + frontend/mobile node_modules 410.55MB + .project-local/py 213.40MB + portable/qa/mobile 等`：另计。条件：仅在 amv/.git 与唯一受控内容已迁出并可恢复后；本轮不删。
- `.project-local/worktrees/aaos-frontend-first-20261222/.project-local/rt`：0.37 GB。条件：旧 frontend-first 候选退役、handoff 证据迁出后；本轮不删。
- `.project-local/runs/c5e442ce29/ 下 12 个 `*-rt` 重复运行副本`：12.72 GB。条件：u479 定稿后按候选 manifest/hash 引用映射确认；标为 RETAINED_PRESERVE，当前不得删；是最大潜在回收项。
- `.project-local/mobile-labs + mobile-protocol-* + desk-* + qa-* + handoff-out + tmp`：另计。条件：移动测试/本地 QA 收尾后；合计约 0.10–0.11GB；仅隔离测试状态，不上传；本轮不删。
- `.project-local/rt`：0.37 GB。条件：旧本地后端停止且新运行时替代验证完成后；当前 RUNTIME-DEPENDENCY，不删。

**值得先做的专项**：1) u479 结束后，把 c5e 的 12 个 `*-rt`（12.72GB）按 manifest/哈希引用映射确认后可释放最多空间；2) `build` 在冻结重建后约 9.68GB 可回收；3) cache 1.75GB 经离线恢复演练后可回收；4) amv 缓存约 5.0GB 在 git 迁出后回收。合计潜在 >28GB，但**本轮全部不删**。

## 6. 完整性核验与关键哈希

| 检查 | 结果 |
|---|---|
| existing private recovery payload blobs | 160/160 SHA-256 与字节数匹配，bad=0 |
| AAOS-OLD-FRONTEND dirty coverage | 95/96 当前 dirty 路径哈希相符；未覆盖 1 = frontend/src/design-system/tokens.css（51,112B，SHA256 dfff54a8…3859fb） |
| AAOS-OLD-RECOVERY dirty coverage | 103/104 当前 dirty 路径哈希相符；未覆盖 1 = 同一 tokens.css（SHA 相同） |
| sealed SHA256SUMS | 5 组共 15 条全部匹配，bad=0 |
| CAS index vs blobs | 9/9 blob 的 SHA-256 与 index 完全匹配；总 162,526,208B；最新 index 时间 2026-12-26T14:09:44Z |
| key small files | RECOVERY-INDEX.md a46ea6e5…3cab91；win-native-1221-notes.md a89d5911…cf0c33；AAOS-D-Restoration-Index.json fc37564e…2b39；AAOS-Library-Search-Hierarchy.patch a48085d4…9daf；tools 两脚本 SHA 已记录 |
| worktree branches | u479 @175868e6 ahead origin 33，包含 merge/governance/unified；根分支 @afbfb9e0 ahead 19 且不在 u479；stash@{0}=03eed166… 不在 origin；其余旧 codex/mobile 分支均为 origin current 祖先；无额外 worktree 关联 |

关键 SHA-256（供迁移后复核）：
- `archives/RECOVERY-INDEX.md`：`a46ea6e55bf8541a19eca7233c4c938809b845d941d2ab9798e6a2e7273cab91`（2,572B）
- `win-native-1221-notes.md`：`a89d591156f968db3ff647a24f7e7cbfc88877f08dac0fe0c501da1e9ecf0c33`（2,730B）
- `dot-recovery/AAOS-D-Restoration-Index.json`：`fc37564ecf5312b72b350d01f4ac92a2538518a1e59cdea129fb0f480a132b39`（28,398B）
- `dot-recovery/AAOS-Library-Search-Hierarchy.patch`：`a48085d49e4e831bd822edbaf5093107229511d8e38d7913dfa04dc8e7e39daf`（6,039B）
- `frontend/src/design-system/tokens.css`（两工作树相同，恢复包未覆盖）：`dfff54a8cf2d879c243ec1ec2079ed255b61b1017ba6d956f755729ee33859fb`（51,112B）
- `workspace/intake/20261225-dsh-backend/evidence-r2` 三个文件：
  - `b10-r2-deliverable-sha256.txt` `0AEA3A0DD1B8972977FEE1A6C70FC7EB44DB2A38B645E3196C55030171B9A417`（916B）
  - `b10-r2-governance-evidence.json` `7F7345016BCBF5B451E9EEC4723B0BA11BEDB21772B69620376A8198521CA296`（20,016B）
  - `b10-r2-run-receipts.json` `CBC579902A66E4D280DBC98A7FC817ADCC22540C2368A94613980C2FECF90468`（29,654B）
- `tools/seal_dsh_r4_delta.py`：`913A973047867899E67959694E9310429D16D801AFF9E958E0974B8EF5919E21`；`seal_dsh_r41_delta.py`：`1F8ACE6DE8ED4115C95B3CAEFE22412A00D402BCF4FF6BE2774D7203A36D7532`。

## 7. 限制与未验证

- 未对 50GB 全量哈希（按任务要求），只做了定向完整性核验；逻辑字节不等于物理占用（硬链接/压缩/簇大小不折算）。
- archives 私有正文、个人数据、凭据未读取/未打印；关联目录仅计量与元信息读取；不存在对私有内容真实性的新结论。
- 删除前必须重新采集（u479/CAS/c5e runs/task-runtime 在盘点期间持续变化；u479 最新提交时间 22:09:44，CAS 14:09:36Z 仍在写入）。
- 未执行迁移、未删除、未改变 git 状态；本文件不构成“现在可以删”的验收。

---
*由 `ignored-inventory` 只读盘点生成；原始数据与构建脚本位于同目录。*
