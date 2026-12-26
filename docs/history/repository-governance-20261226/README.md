# 2026-12-26 仓库治理历史归档（快照）

本目录只作历史保全和恢复，不是现行规范、运行、构建或发布入口。
现行唯一入口在正式 `main` 的 `PROJECT_CURRENT.md`。

## 完整快照（2026-12-26）

| 快照 | 源提交 | 源树 | 文件 | 字节 | 含义 |
| --- | --- | --- | ---: | ---: | --- || `main-e094837a` | `e094837ab0932e307e08843b32dc5446abbe0a7c` | `5f10361c13c45f85a9ee5e1ad8a5fea440d24e96` | 15185 | 982109070 | 旧 main 完整树（2026-12-14 稳定基线） |
| `dsh-r41-afbfb9e0` | `afbfb9e07feb46a6b1747fe373e07dfba9d0d4ba` | `08b9185f87e7a98230dd927173baa904af035901` | 15791 | 1004521968 | DSH 本地 R4.1 终版（含 19 个仅本地提交） |
| `candidate-53429a6a` | `53429a6a` | `ac1914ac0fa867d5a54221f5e9cf8314ca905ce8` | 15687 | 1004131818 | 2026-12-26 22:07 前 DSH R4.1 回放 + CODEX 最新前端候选（合并基线） |
| `local-stash-03eed166` | `03eed166` | `c0951f33c89d7ba2c468abf1944de2a2262fd593` | 15417 | 1004981291 | 本地 stash：dsh-20261225-prebaseline-storage-work-superseded-by-c367786f 的工作树快照 |

每个快照是源提交的完整树，逐文件使用原 Git blob（SHA-1 未改写）。
恢复某个文件：`git show <archive提交>:<快照归档路径>/<原路径>`；
恢复整树工作副本：`git -C <独立目录> restore --source=<archive提交> --staged --worktree -- <路径>`，
或直接使用其原提交 SHA 新建分支（旧 main 的提交对象是本分支祖先）。

机器清单：[manifest.json](manifest.json)。
旧 main `e094837ab0932e307e08843b32dc5444abbe0a7c` 是 `archive/aaos-history` 的祖先，
其提交、树与标签对象可沿本分支历史直接恢复；本目录中的 `snapshots/main-e094837a/` 是便于逐文件浏览的完整副本。
