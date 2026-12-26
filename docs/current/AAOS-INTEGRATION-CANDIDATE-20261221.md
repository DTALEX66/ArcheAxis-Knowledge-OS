# AAOS 当前集成候选（2026-12-21）

本地联合候选见[唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#unified-r479-r41)。下列历史汇合与分线身份仅供追溯。远端集成和主线仍须按实际引用独立核对。

本分支是 AAOS 的现行桌面、Rust Core、Python workers 与独立手机伴侣代码汇合入口，不是正式发布。主线仍以根目录 `PROJECT_CURRENT.md`、`PROJECT_CONTRACT.yaml`、`AUTHORITY.md` 及决策替代台账为准。本页只登记本轮来源和验证边界，不另立产品或设计权威。

- 桌面：原 `6dace87b5883b4c2892e21359ea71fb4d3c8d3e7`、对应 [详细交接](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/32d268680d359ecbe1ea754d81e3b11d80b4ac8f/docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/docs/handoff/20261221-dot/README.md)；当期采用 SUP-042 Tide-Liquid r6（[历史恢复](../history/20261225-sideglass-supersession/README.md)）；现行视觉以 [SUP-044](AAOS-UI-AUTHORITY.json) 为准。
- 手机：原 `27006bfb2d6ee7d5f710fa650ffa404d88cf96f1` 与 [手机交接](../../mobile/DOT-20261221.md)；手机不另建业务主库，Rust Core 唯一业务写入。历史 Windows 手机浏览器证据不等于真机。
- 此轮代码树 `a0316c801b15b80a474722ffb09f6ce84c76eee2` 上，合并无冲突，正式前端 TypeScript 与 Vite production 构建通过，手机生命周期 Node 测试 6/6。加本页不改运行代码。
- 尚未通过：合并后同一版本的 Windows 桌面、真机分享、正式桌面接线及 P1 局域网联动。不得以此发版或移动旧标签。
- 旧分支与标签的来源、SHA、恢复方法见 [历史索引](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/README.md)。不得把历史索引分支并进 main。

- 本轮云端接续的真实进度与剩余验证统一见[2026-12-23 执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#dot-cloud-governance-1223)，本页不另立验收或权威。
- 2026-12-25 DSH 非界面接管（本地分支 `work/aaos-dsh-backend-20261225`，代码提交 `31f0480b`）：能力设置未知即拒、FSRS 写者隔离证据与文档纠偏、手机 SUP-044 资产权威合同、B04 盲评冻结记录层与 B02/B03 复核；入口见 [DSH 非界面交付](AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#overview) 与 [最终验证](AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#verification)。未 push/未合并；手机 6 个视觉槽待 DOT/MUSE。
- 2026-12-25 第二轮 DSH 非界面（SUP-045，`34bbe6e6`；`398a1eeb` 合并 `6f32dc8b`）：B01 在跑 Job 撤回/提交围栏/事务竞态/每次外发 egress grant；B04 正式 JSON Schema/OpenAPI/Tauri/DTO/盲评在线 backup-restore；B05 真实 Obsidian 219/219；B06 F09 单摆可复算实验；B07 DOT SRT 协议补丁 + 资产清单 helper/真机 handoff（6 视觉待 DOT）；B08 typed extension manifest；B09 MCP typed 只读工具；B10 供应链 79→83/crosswalk manifest/文档门禁修复；B11 Core 构建+生命周期；B13 七角色后端旅程。真实模型/真机/原生宿主等具体未验见 [R2 最终验证](AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md#verification)；可合流非证据分支 `work/aaos-dsh-backend-20261225-merge`（`8bbb5d04`）。
- 2026-12-26 R3 DSH 非界面（保留 `2842f53f`；合并 `9b8fef0b`；代码 `a831d861`；clean merge `b1db29fb`，vs `9b8fef0b` 137 非证据路径=112 重放+25 新）：公开文档私有证据死链→脱敏公开索引 `AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md`；外发 grant 消费端 schema/DTO + Tauri 有限 grant/revoke + search 前置校验（Core fail-closed 未取消，旧回执可读）；MIT Cherry provider-registry 0.11.3 + 统一 7 用途 resolver/显式 fallback（`R277/R278`，路由 190；**执行接线 NOT_WIRED、SDK 全部未装未调用**）；真实 release Core 进程 26 步 PASS（含 v1 配置重启读回）；最终回执见公开索引 §6.1 与本地 R3-FINAL-VERIFICATION；未改 UI、未 push、未合 main。
- 2026-12-26 R4 DSH 非界面（保留 R3 冻结 `9c677ebd`/`df6754f2` 与 R3 原证据；增量合并 DOT `19647549`；R4 代码 `da285d1a`/clean `45b346aa`，33 非证据路径增量、0 workspace evidence）：embedding 实际索引身份/回退/409、无 binding preserved=false；Rust↔生成 DTO 严格一致（48 共享例）；P19 只读 `model_providers_list`/`model_provider_resolve` + 四态 readiness + legacy 只读统一；Cherry 8 上游+1 本地重复登记/NOTICE（历史价格≠实时价、链接≠密钥）；公开索引状态校对；P05 完整生成合同/98 例 + 7 有限 Tauri 命令核对。真实模型/SDK 未调用、执行仍 NOT_WIRED、DOT 授权 UI 未联动；R4 回执见公开索引 §8 与本地 R4-FINAL-VERIFICATION；未 push/未合 main/未发布/未改 UI。
- 2026-12-26 R4.1 DSH 非界面（**进行中，未计入；尚未验收，最终由 lead 更新**）：在 R4 完成并封存（clean 最终 `f255cb45`；R4 仅增量封存，身份以公开索引 §8 为准）后，合并已并入 cloud 的 `3064e70c` 得到基线 dev `5e671eef` / clean `77365362`；在研范围为 P05 schema 控制符/Unicode/UTF-8 边界与 refusal 契约、P19 只读零写入/embedding 完整身份/Cherry NOTICE 措辞、`config/provenance/oss-reuse-crosswalk.json` 公开指针与哈希标记，以及公开索引校对。**没有 R4.1 回执、未 push、未合 main、未发布、未改 UI**；DOT 接口与待办见 [R4.1 P05/P19 公开交接](AAOS-DSH-R41-P05-P19-HANDOFF.md)，状态最终由 lead 更新。
