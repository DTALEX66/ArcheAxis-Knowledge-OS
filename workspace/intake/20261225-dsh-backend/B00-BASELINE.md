# B00 · 接管基线、证据保全与关键复现（2026-12-25）

本目录是 DSH（Provider）在 2026-12-25 接管全部非界面任务后的**执行矩阵、证据与交接入口**。本文件只登记实际读到的源、真实执行过的命令和原始读数；历史回执不当作本轮通过。视觉与移动界面归 DOT/MUSE，本目录不代签视觉验收。

## 1. 工作区、分支与共同基线

| 项 | 实际读数 |
| --- | --- |
| 仓库 | `D:\All projects\ArcheAxis-Knowledge-OS`，remote `origin = git@github.com:DTALEX66/ArcheAxis-Knowledge-OS.git` |
| 工作分支 | `work/aaos-dsh-backend-20261225`（本地新建；未 push、未建远端分支、未合并） |
| 本轮基线 HEAD | `77bb2f9fccc7c4b235f715d0e7543436c93d8ccd` |
| tree | `06fac0a79a73753c139f707e8621b22a31bc8eed` |
| parent | `288df06ecb9eb338271d0f4b2dbed0c6c85bc7f3`（任务包 21:20 记录的远端锚点） |
| 远端读取 | `git ls-remote --heads origin` 与 `git fetch origin integration/aaos-current` 实查：`origin/integration/aaos-current` 在 21:49 前进到 `77bb2f9f`。该提交只增补“背景自定义与统一外观控制”，父链核对为 `77bb2f9f → 288df06e → 82e1711e → … → aa64ee16`，未切回旧 `c367` 或 `main`。 |
| 主检出原状态 | 原 HEAD `aa64ee16`，13 个已跟踪文件有未提交改动 + 4 个未跟踪文件（`config/runtime-storage-governance.json`、`scripts/runtime/project_storage.py`、`tests/test_project_storage.py`、`.vite/`）。这些存储治理内容已包含在远端 `c367786f`；先保全再切换。 |
| 保全位置 | `.project-local/inbox/20261225-main-worktree-preserve/`（tracked patch + 3 个未跟踪文件）；patch SHA-256 `d384c393…88963`。另留 `git stash`：`dsh-20261225-prebaseline-storage-work-superseded-by-c367786f`（未恢复、未删除）。 |
| 未动的工作树 | `aaos-frontend-first-20261222`（HEAD `aa64ee16`，96 条脏状态）与 `dot-aaos-recovery-1223`（HEAD `aa64ee16`，104 条脏状态，locked）保持原样，仅只读检查。 |
| 当前主检出状态 | `git status --short` 仅 `?? .vite/`（切换前已存在的未跟踪运行缓存，未删）。 |

证据：`evidence/b00-commit-identity.txt`、`evidence/b00-git-status.txt`、`evidence/b00-head.txt`。

## 2. 任务包与源资料完整性

任务包由用户上传，解压到 git 忽略区 `.project-local/inbox/20261225-dsh-deepseek41-taskpack/`（不进入 Git，不复制私人研究原字节进公开仓）。

- 外层 5 件 `SHA256SUMS.txt` 全部 OK。
- 内层 `MANIFEST.json` 核对：4 件外层原件 bytes+SHA-256 全部一致；研究原 ZIP 24 个成员 bytes+SHA-256+CRC32 全部一致，ZIP CRC 测试无坏项；解压后 24 成员 SHA-256 也全部一致。
- 读数：`evidence/b00-source-manifest-check.json`。

已阅读并用于本轮执行的资料：

- `00-DSH-DeepSeek4.1-正式执行提示词.md`（B00–B14 主任务、边界与交付要求）
- `03-双线合流合同.md`、`04-任务与验收矩阵.csv`、`START-HERE.md`
- 真实源资料包：`00-资料阅读与边界.md`、`MANIFEST.json`、`01-现有业务增强与调研融入审计.md`、`02-未来能力与前端扩展接入蓝图.md`、`AAOS-正式前端融入增强与26未来扩展接缝审计.md`
- 原始研究总论 `00-总论-双向学习系统竞争力与执行路线.md` 及 24 成员清单；其余 132 记录分域 CSV/长文保留原字节作按需查证，未把研究记录数当已接能力数。
- 研究原 ZIP 与三份报告只作本地参考；其中私有证据指针不写入 Git、不外发。

## 3. 基线实测（修复前，真实读数）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| UI 当前权威 | `python -B -I -S -X utf8 scripts/maintenance/verify_ui_authority.py` | exit 0；`reference_integrity=PASS`、`formal_source_routing=PASS`、`runtime_or_visual_acceptance=NOT_ASSERTED`；230 视觉参考、22 页、535 发现入口。日志 `evidence/b00-verify-ui-authority-full.log`。 |
| 手机入口旧权威断点（红） | `node mobile/server.mjs` | exit 1：`UI UNVERIFIED. Check the current SUP-042 source before rebasing mobile.` 当前 SUP-044 下按源码启动即拒绝。日志 `evidence/b00-mobile-server-pre-fix.log`。 |
| 存储治理基线 | `dev.py --run-id dsh-b00-storage-smoke --pytest -- tests/test_project_storage.py -q` | exit 0；18 passed（23.77s）。 |
| 共享 release Cargo 缓存 | `.project-local/build/cargo`（~1.28 GB） | 存在 `archeaxis-api.exe` 与历史 deps；本轮 release 测试走主根 `CARGO_TARGET_DIR` 复用，不重建 runtime 候选。 |

已确认存在、待后续任务修复或复核的源码事实（基线笔记，最终以对应任务的测试/差异为准）：

- `mobile/server.mjs` 仍硬编码退役 `SUP-042 / 20261221-tide-liquid-r6` 与旧归档 HTML 路径/SHA；已被上面命令实按为红。
- `docs/architecture/CURRENT_ARCHITECTURE.md` 仍写 FSRS 在 writer 回调内同步等待；当前 `record_stateful_review` 源码已分三段（writer 读快照 → writer 外调度 → 短事务前态校验提交），需要补“慢 worker 不阻塞独立写/并发冲突不丢”的可执行证据并纠正文档。
- `crates/archeaxis-api/src/capabilities.rs::refusal` 在能力设置读取失败时返回 `None`（放行）；`capability_record` 在不可读时仍报 `enabled: true`。已交给 `task-2` 做 fail-closed 与逐执行路审计。
- 旧 `run_retest` 保持原题/显式模型语义；未见任务盲评必须另建合同（`task-5`），真实模型调用未获本轮授权时明确 `NOT_INVOKED`。

## 4. 运行环境（实际核到）

- Node `v24.21.0`；Cargo/rustc `1.97.1`。
- 项目外部 CI venv：`D:\All projects\OS External Configuration\ArcheAxis-Knowledge-OS-ci-venv\Scripts\python.exe`（Python `3.12.13`，pytest `9.1.1`，PyYAML `6.0.3`，fsrs 可用）。本轮 pytest/cargo 统一用 `ARCHEAXIS_PYTHON` 指向该解释器，经 `scripts/runtime/dev.py` 分配 run 与 `CARGO_TARGET_DIR`。
- Cargo 测试须经 `scripts/ci/cargo_test.bat` 调用，才能 `call vcvars64.bat` 初始化 MSVC 链接器；直接 `cargo` 会报 `linker link.exe not found`（已实测，非代码失败）。
- 另外为核对 pytest 依赖曾在 `.project-local/build/be268a2d33/venv` 建过一份 606 MB 运行环境（保留、不进 Git）；后续统一改用外部 CI venv。

## 5. 边界与非声明

- 本轮不写 DOT/MUSE 工作树，不改 `frontend/src` 视觉，不改正式主库/真实资料，不调用真实模型、付费服务、真实设备或发布流程，不 push。
- 所有开发输出在 `.project-local/`（run、日志、缓存）与 `workspace/intake/20261225-dsh-backend/`（可提交的交接说明）；代码改动在独立分支，由 lead 审阅后本地提交。
- 历史 Windows 候选、手机云浏览器、合成 fixture 与真实模型/真人验收分层保留，不把本轮 A1/A2 合成证据提升为 A4。
