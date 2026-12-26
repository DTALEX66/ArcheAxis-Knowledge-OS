# 根目录资料迁移

当前入口仍为[项目导航](../../PROJECT_CURRENT.md)和[运行与交付索引](../RUNTIME_DELIVERY_AUTHORITY_INDEX.md)。本页只登记位置，不是进度表，也不授予删除或发布权限。

## 公开文档和示例

原位置以主线 `c63984ac5512e4d231d0d6a6ce6633d8be6cb724` 为准；现用链接已指向新位置，冻结原包保留原路径。旧交付示例只用于追溯，不再作为操作流程。

| 原位置 | 归档或现用位置 | 原 SHA-256 |
| --- | --- | --- |
| `.codex.example/README.md` | [docs/examples/codex/README.md](../examples/codex/README.md) | `9f197ff01c67f23f965e278e382039aaaaeb2416b3c7f4cb62adeb27fe9ac152` |
| `.codex.example/config.example.toml` | [docs/examples/codex/config.example.toml](../examples/codex/config.example.toml) | `fa2e02330c2e23db28c1230381ef18848a55cf38da9c9cbbd23601070b349ead` |
| `CONTRIBUTING.md` | [docs/CONTRIBUTING.md](../CONTRIBUTING.md) | `112849e41b8b5a77465ccbb8341411ae62122012a44e6f6da76f4ba879d17adb` |
| `GITHUB_DELIVERY.md` | [docs/history/root-entry-normalization-20261213/GITHUB_DELIVERY.md](root-entry-normalization-20261213/GITHUB_DELIVERY.md) | `bc5cdf4ef3f1410f2d052a07bd95acb797ba62ab3ebdc9e4a877bb70aa0c114b` |
| `LEGACY_MANIFEST.example.yaml` | [docs/examples/LEGACY_MANIFEST.example.yaml](../examples/LEGACY_MANIFEST.example.yaml) | `65c3f2718c13310e8f4506c4316667d1b41aeb387a2bd7fcc5e0b47a8ad1058a` |
| `LESSONS_LEARNED.md` | [docs/LESSONS_LEARNED.md](../LESSONS_LEARNED.md) | `b98642d1a6e5f3d6ddc2cbe8b9c8794fbb0972e3b058e76e48d11afafab47d16` |

公开配置与清单示例、旧交付说明均按原字节保留。贡献指南及经验记录只校正相对链接；示例说明改为链接当前项目入口。旧路径仍可用[文档路由表](../current/AAOS-AUTHORITY-ROUTES.json)查询。精确目录归属保留原保护级别，未修改检查规则。

核对时从上表指定提交读取原文件，再比对当前链接及[目录职责](../DIRECTORY_AUTHORITY_INDEX.md)。需撤销时整体反向应用该次迁移，连同入口、路由、归属一起还原，避免保留两份现用文档。

## 历史迁移报告

原根目录 `migrations/reports/` 只含报告，现移到 [历史迁移报告](migrations/)。[2026 年 7 月的本地核对记录](migrations/current-reconciliation/CURRENT_PHASE_EVIDENCE.md)不是当前进度；[阶段 0 路由清单](migrations/phase-0/API_ROUTE_MAP.json)仍供命名契约测试读取。

两组各八个文件按原字节保留。原报告中的文件名、分支和路径只代表当时的快照。[生成器](../../scripts/generate_phase0_baseline.py)同步调整输出及自排除路径；生成器会写九项，仓内仅存八项阶段 0 报告。复验请用隔离副本，避免覆盖快照。数据库迁移与运行入口不在本次变更范围内。

| 原位置 | 现用位置 | 原 SHA-256 |
| --- | --- | --- |
| `migrations/reports/current-reconciliation/ASSET_DELTA.md` | [ASSET_DELTA.md](migrations/current-reconciliation/ASSET_DELTA.md) | `cac87b5d064ff1093743e7e00162889dd384c711d7df6cf1a560407e07a2a486` |
| `migrations/reports/current-reconciliation/CURRENT_DIFF.stat` | [CURRENT_DIFF.stat](migrations/current-reconciliation/CURRENT_DIFF.stat) | `9f2b530c18705b9000f91501bb66308d647de6d8b07d73fa3a07cecd5ca2dcd8` |
| `migrations/reports/current-reconciliation/CURRENT_PHASE_EVIDENCE.md` | [CURRENT_PHASE_EVIDENCE.md](migrations/current-reconciliation/CURRENT_PHASE_EVIDENCE.md) | `8c405f72e0b2c55858f6ca8968d4a7a5f241adb955d4f5a55a9711fcfd290e7b` |
| `migrations/reports/current-reconciliation/LOCAL_BRANCHES.txt` | [LOCAL_BRANCHES.txt](migrations/current-reconciliation/LOCAL_BRANCHES.txt) | `c001736de6a079dd408406778f7931f632ba88a73cf73e89ae20533e61c7d625` |
| `migrations/reports/current-reconciliation/LOCAL_COMMITS.txt` | [LOCAL_COMMITS.txt](migrations/current-reconciliation/LOCAL_COMMITS.txt) | `c3626e77d723b25d8c5f376366d50572188ef391e8573ab4d5b6ac165d57c2a4` |
| `migrations/reports/current-reconciliation/LOCAL_REMOTE_STATE.md` | [LOCAL_REMOTE_STATE.md](migrations/current-reconciliation/LOCAL_REMOTE_STATE.md) | `9604f930a3da317703891be976dcb9d657e451e71666a3aa24a179f9c9fd96e3` |
| `migrations/reports/current-reconciliation/STASH_STATE.txt` | [STASH_STATE.txt](migrations/current-reconciliation/STASH_STATE.txt) | `ba669e047f5282694599c41577e1242ddf8fc06567ac324abb7dd4b4412e0e72` |
| `migrations/reports/current-reconciliation/WORKTREE_STATE.txt` | [WORKTREE_STATE.txt](migrations/current-reconciliation/WORKTREE_STATE.txt) | `d56c68f89684f33e9ad632dffe85b1a34c53b3ee614b52c8f1edb630da949934` |
| `migrations/reports/phase-0/API_ROUTE_MAP.json` | [API_ROUTE_MAP.json](migrations/phase-0/API_ROUTE_MAP.json) | `6941fdabd806756d0519785791aeb017dcaedda7bf79cc3d606235541147435b` |
| `migrations/reports/phase-0/ARCHITECTURE_GAPS.md` | [ARCHITECTURE_GAPS.md](migrations/phase-0/ARCHITECTURE_GAPS.md) | `4b40aa27ab557ec59842d0892e64100c47a21ae97ccdb7137aef40da5ea3dd4c` |
| `migrations/reports/phase-0/ASSET_MAP.md` | [ASSET_MAP.md](migrations/phase-0/ASSET_MAP.md) | `31bbd2bf6b1eafe76d5ebb84f493bc981d5d21a2fbb6b8651345ff09d67ec4af` |
| `migrations/reports/phase-0/DEPENDENCY_REPORT.md` | [DEPENDENCY_REPORT.md](migrations/phase-0/DEPENDENCY_REPORT.md) | `9ae8b5308799c43680e1b7b6f87c79a4b9f37f45e67330cce427bf5772b13a33` |
| `migrations/reports/phase-0/FILE_INVENTORY.csv` | [FILE_INVENTORY.csv](migrations/phase-0/FILE_INVENTORY.csv) | `e2e639991914b09ca02efd60399e8b4dd5018ae4553433df2ff76cdb25c6af24` |
| `migrations/reports/phase-0/REUSE_DECISIONS.md` | [REUSE_DECISIONS.md](migrations/phase-0/REUSE_DECISIONS.md) | `8e3fb25444fd3d2b804b6b100793bdd8d2a36678cdc0319e8884b3d014cc151a` |
| `migrations/reports/phase-0/SECURITY_BASELINE.md` | [SECURITY_BASELINE.md](migrations/phase-0/SECURITY_BASELINE.md) | `5525dee5979ac0b28290415a01308274fccdff04223014d1673c5a648783e30e` |
| `migrations/reports/phase-0/TEST_BASELINE.md` | [TEST_BASELINE.md](migrations/phase-0/TEST_BASELINE.md) | `c8eee420bdc19c46a578f41dc80f30cd264bb98b9f606524095423805c494d0a` |
