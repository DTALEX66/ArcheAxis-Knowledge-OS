# B12 · 调研记录与能力追溯证据摘要（2026-12-25）

任务：`task-4` / `governance-trace`（B12 可追溯部分 + B10 供应链补充的追溯口径）。基线 `work/aaos-dsh-backend-20261225` @ `77bb2f9fccc7c4b235f715d0e7543436c93d8ccd`；源任务包记录的远端锚点 `288df06ecb9eb338271d0f4b2dbed0c6c85bc7f3`（提交链 `77bb2f9f → 288df06e → 82e1711e → …`，见 `B00-BASELINE.md`）。

## 0. 结论先行

- 源资料包完整性**实核通过**：外层 4 件 bytes+SHA-256 全部一致；研究原 ZIP 24 个成员 bytes+SHA-256+CRC32 全部一致、`testzip()` 无坏项（4/4、24/24）。
- **132 条是全球研究记录（含交叉重复），不是 132 个独立产品、132 个依赖或 132 项已接通能力**。本轮按 CSV 实际数据行复算：`110 分域记录（PKM 22 + 教学 40 + AI 24 + 科研工程 24）+ 14 补充官方基准 + 8 MUSE R11 非重复补充 = 132`。MANIFEST 也明写 “Research records overlap, not 132 individual products or executed capabilities.”
- **不增加正式能力数**：535 索引、16 能力族、26 未来项、23 条吸收登记、79 条供应链登记均按原口径记账；本任务的 B10 补充只提出“若合并则供应链台账 79→83、CURRENT 23→27”的提案，**没有新增任何 CAP/能力 ID、吸收登记条目或 04 任务 ID**，也没有把研究记录写进正式索引。
- 01/02 报告是**源级审计与规划**，不是本轮新实现/验收结果；其中指出的供应链缺项与本次 B10 实测一致（§3）。未逐篇通读全部 24 成员长文；研究结论的官方性/质量未在本轮重新核验。

## 1. 已读资料与原件身份

任务包根：`.project-local/inbox/20261225-dsh-deepseek41-taskpack/`（git 忽略区，未复制进公开仓）。

- 顶层次序：`00-DSH-DeepSeek4.1-正式执行提示词.md` → `03-双线合流合同.md` → `04-任务与验收矩阵.csv`；`START-HERE.md` 指向解压 `资料/AAOS-DSH-真实源资料包-20261225.zip`。**01/02 报告不在包顶层，而在 `资料/AAOS-DSH-真实源资料包-20261225/原始报告/` 内**。
- 已读：`00-资料阅读与边界.md`、`01-现有业务增强与调研融入审计.md`（全文）、`02-未来能力与前端扩展接入蓝图.md`（全文）、`04-任务与验收矩阵.csv`；研究包 `00-总论-双向学习系统竞争力与执行路线.md` 开头及 `MANIFEST.json`；六份计数 CSV（见 §2）；`AAOS-DSH-真实源资料包-20261225/MANIFEST.json`。
- 源报告基准 commit：`288df06ecb9eb338271d0f4b2dbed0c6c85bc7f3`（2026-12-25）；`MANIFEST.json` `schema=aaos.dsh-source-handoff/v1`、`created_on=2026-12-25`、`purpose` 明确“no repository write, no evidence qualification uplift”。
- 源资料包外层 4 件（SHA-256 与 MANIFEST 一致，本任务实核）：
  - `原始研究/AAOS-全球全能双向学习系统深度对标-20261225.zip` — 268,114 B — `441c8d07e012675d1dc33df752df9417de0981cc27f53bd8cb84598400619766`
  - `原始报告/01-现有业务增强与调研融入审计.md` — 14,327 B — `101e770a2cb9d81e616158ac873bb4653ec95ac21749844cfdbda5674422c4a2`
  - `原始报告/02-未来能力与前端扩展接入蓝图.md` — 20,012 B — `cc972ad85e651954b576761480e5bf3e1dca9dbc893d6039e98a72ec5a00c296`
  - `原始报告/AAOS-正式前端融入增强与26未来扩展接缝审计.md` — 32,039 B — `585eb0ff072533e7b92fa510e348578e436288abd15fb59a7db8d90ebe075236`
- 研究 ZIP：24 成员、`testzip()` 无坏项；成员路径/bytes/SHA-256/CRC32 逐项与 `MANIFEST.json` 一致（复核结果见 `evidence-governance/b10-governance-evidence.json` 的 `source_pack_verification`）。

## 2. 132 条研究记录 = 含重复，不是 132 依赖

复算的 CSV 数据行（表头除外）：

| 分组 | 文件（相对 `资料/AAOS-DSH-真实源资料包-20261225/原始研究/AAOS-全球全能双向学习系统深度对标-20261225/AAOS-全球能力对标-20261225/`） | 数据行 |
| --- | --- | ---: |
| 分域 PKM | `01-竞品分域/01-PKM-知识与资料/AAOS-PKM-22竞品矩阵-20261225.csv` | 22 |
| 分域 教学与人学习 | `01-竞品分域/02-教学与人的学习/01-竞品矩阵.csv` | 40 |
| 分域 AI 双向学习 | `01-竞品分域/03-AI双向学习/AAOS-24对标项目矩阵.csv` | 24 |
| 分域 科研工程复现 | `01-竞品分域/04-科研工程复现实践/AAOS-科研工程可复现竞品矩阵.csv` | 24 |
| 补充官方基准 | `04-补充官方基准.csv` | 14 |
| MUSE R11 非重复补充 | `01-竞品分域/05-MUSE独立复核补充/AAOS-MUSE-R11非重复补充8项.csv` | 8 |
| **合计** | `110 分域 + 14 补充 + 8 MUSE` | **132** |

- 132 的“含重复/重叠”有两层：各分域矩阵存在跨域交叉项目；MUSE 8 项是 R11 从 18 个候选去重后的“非重复补充”，仍属补充记录而非新增可执行能力。报告 01 第 10 行也写“最新全球研究132记录有交叉，不是132个独立项目或组件”。
- 这些是**研究记录数**：不能推出 132 个产品、132 个正式依赖、132 个 MIT 许可、132 条供应链台账行或 132 项已执行能力；也不能把研究长文里出现的版本号当成 AAOS 现装版本（AAOS 实际依赖版本以 `frontend/package.json` / lock / `uv.lock` / vendor 为准，见 B10 报告）。
- 26 项未来能力本就在 535 内（02 报告第 38 行）：`F01–F26` 是正式未来能力，不是本轮从 132 条里新造的能力。E01–E09 是 02 报告的建议项，**不改变官方计数**，本轮未把它们登记为能力。

## 3. 正式计数口径与“不增能力数”

| 口径 | 当前值 | 本轮动作/依据 |
| --- | --- | --- |
| 535 正式索引 | 350 固定登记 + 185 兼容方向；350 = 186 原始 + 72 平台角色 + 26 未来 + 22 页面职责 + 20 调研补充 + 13 蓝图交叉 + 11 教学情境 | 不新增、不改写；见 01 报告 §2、02 报告 §一 |
| 16 能力族 | 5 Core native / 5 worker backed / 6 not implemented；不是 535 已执行 | 不新增；见 01 报告 §2 |
| 37 平台×5 方向 | 历史 104 PARTIAL / 81 NOT_EXECUTED / 0 完整五向 PASS（01 报告口径，本轮未重审计） | 不把历史样本或静态转换写成真实双向 |
| 26 未来能力 | F01–F26 均在 535 内；当前仍为规划/分阶段接入 | 02 报告逐项落点；本轮不宣称实现 |
| 23 条吸收登记 | 1 integrated（自身 Core）/ 4 adapter / 8 candidate / 10 reference | 实读 `docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml`（updated 2026-12-18，sha256 `a133b785baaf36428fee05ab0a83642d55897b5321db2cf609bea0455ea456dc`），23 条，未改 |
| 79 条供应链台账 | CURRENT 23 / ADOPT 12 / EVALUATE 12 / SIDECAR 5 / REFERENCE 14 / DEFER 3 / REVIEW-BLOCK 9 / REJECT-CORE 1 | 实读 `docs/truth/SUPPLY_CHAIN_LEDGER.json`（updated 2026-11-12，sha256 `16520288…`），79 行，未改；B10 提案若合并→83 行、CURRENT→27，**仅供应链台账口径**，与 23 条吸收登记不同口径、不可相加 |
| 132 研究记录 | `110 + 14 + 8 = 132`（含交叉重复） | 只作研究来源/线索，不写成 535 或依赖清单 |

- 另：02 报告中 P15 资源目录 68 条、7 条声明运行路径、18 个静态 Python worker route、7 条可启用类等均为**源报告口径**；本轮未逐条实核，也未把它们加进正式计数。
- 本轮 B10 供应链补充把最近真实 UI 依赖记录为 `C059`–`C062` 四个**供应链组件行**（并更新 `C058`），这是组件台账追溯，不是新能力、新吸收登记或新研究依赖。`lucide-react` 已有 `A054`，无需新增。

## 4. 01/02 报告与 B10 实测的对应

- 01 报告 §4 第 32 行（原文要点）：“供应链需把现已实际导入的 GlassControls、react-colorful、Radix Select/Floating UI 新条目及 MIT、锁定版本、SRI、用途纳入根权威索引；只有独立 NOTICE 不足以完成追溯。” → 本轮核对确认台账 `C058` 过时且缺 4 条目，已交 `B10-SUPPLY-CHAIN-SUPPLEMENT.json`（未应用）。
- 01 报告 §2 第 13 行：供应链正式 79 条目（11-12）与吸收 23 条口径不同，不能加总、更不等于运行数 → 本轮原样保留该口径，未改任何计数。
- 01 报告 §7 的硬缺口（mobile 旧 SUP-042 断点、旧 run_retest 未覆盖未见任务盲评）与 B10 无关；分别由 task-1（B07）、task-5（B04）处理，本轮 B10 不代签其结论。
- 02 报告 P15/P17/P18/P22 与 §四“可执行接口合同”均标注为**建议/规划**，不是现有 runtime；本轮未把其写成已实现。

## 5. 04 矩阵建议（供 lead 汇总，非最终验收）

文件：`workspace/intake/20261225-dsh-backend/04-MATRIX-20261225-suggested.csv`（列与任务包 `04-任务与验收矩阵.csv` 相同）。

- 仅 B10/B12 两行由本任务提交实际证据；其余行来自 lead `B00-BASELINE.md`、team task board（22:0x 观察）及工作目录已见证据，**不是 governance-trace 的验证结论**，状态均为建议，以对应 owner 报告与 lead 定稿为准。
- B10 建议 `PARTIAL`：5 指定治理文件 88 passed（child exit 0，但 5 run 因并发 INVALIDATED 待 lead 重跑）；`test_mfx001` 6 passed；resource-catalog 16 passed；OSS reuse manifest 3 failed 为既有红；供应链补充未并入；Radix Select/Floating UI 安装缺口未解。
- B12 建议 `PARTIAL`：来源包 4/4 + 24/24 已核；132=110+14+8 含重复已记；无能力数增加；B10 台账提案待 lead 决定。
- “实际 commit”列写 `77bb2f9f + 并发未提交改动`；最终提交后 lead 应替换为真实提交与 receipt hash。

## 6. 未验证 / 跳过

- 未逐篇通读 24 个研究成员长文，未重新核 132 条中每条的官方来源/许可/版本；本摘要只对**数量口径、清单完整性、资料包字节完整性**负责。
- 未执行 04 矩阵中 B00–B14 的完整验收；B10 报告已列明测试范围与未验项；未把研究记录、报告建议或历史回执提升为产品/运行资格。
- 未修改任何正式能力索引/吸收登记/供应链台账/生成件（lead 决策）；未 commit/push；未调用真实模型或外部付费服务。

## 7. 证据索引

- `workspace/intake/20261225-dsh-backend/B10-SUPPLY-CHAIN-AND-GOVERNANCE.md`（B10 报告）
- `workspace/intake/20261225-dsh-backend/B10-SUPPLY-CHAIN-SUPPLEMENT.json`（台账提案/逐文件哈希）
- `workspace/intake/20261225-dsh-backend/evidence-governance/b10-governance-evidence.json`（源包校验、132 计数、manifest 漂移、node_modules 解析、租约快照）
- `workspace/intake/20261225-dsh-backend/evidence-governance/b10-run-receipts.json`（8 个 run 的原始收据汇总）
- `workspace/intake/20261225-dsh-backend/evidence-governance/b10-storage-status.txt`（只读租约输出）
- `workspace/intake/20261225-dsh-backend/04-MATRIX-20261225-suggested.csv`
- 原始资料：`.project-local/inbox/20261225-dsh-deepseek41-taskpack/`（git 忽略区，只读引用）。
