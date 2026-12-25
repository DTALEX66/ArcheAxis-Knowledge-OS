# 2026-09-18 旧远端分支残留材料归档指针

身份：HISTORY_ONLY。原有 TAR 仅为历史分支资产恢复材料，不是当前产品源码、依赖、授权或验收。

| 原路径 | 固定历史提交 | 字节 | SHA-256 | Git blob |
| --- | --- | ---: | --- | --- |
| `docs/history/remote-branch-assets/residual-material-20260918.tar.gz` | [archive/aaos-history 全提交](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/commit/33155b8eaf3e734f5da0f8428e68ae7428aeaf0b) | 784012 | `f9b5cdc966c281a89781f7cd2422d8f978403294b0690ebc2cd4e982dd4a65a2` | `fc05c374dbf173fdaa11cfae61c98e5beb2ad359` |

[固定原件](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/33155b8eaf3e734f5da0f8428e68ae7428aeaf0b/docs/history/remote-branch-assets/residual-material-20260918.tar.gz) 已从现行分支载荷退役，历史分支仍含原路径与相同字节。旧 README 的原字节仍在 [2026-11-01 历史恢复清单](../2026-11-01-preoct-archive-batch2/MANIFEST.json)，其旧本地 TAR 引用由本指针解释，不改写旧说明。

如需恢复，仅在独立历史检出读取，先执行 `git fetch origin archive/aaos-history`，确认固定提交 `git cat-file -t 33155b8eaf3e734f5da0f8428e68ae7428aeaf0b` 为 commit，核对 `git rev-parse 33155b8eaf3e734f5da0f8428e68ae7428aeaf0b:docs/history/remote-branch-assets/residual-material-20260918.tar.gz` 等于上表 blob。用 `git archive 33155b8eaf3e734f5da0f8428e68ae7428aeaf0b docs/history/remote-branch-assets/residual-material-20260918.tar.gz` 提取原件到新的历史恢复目录，验证大小及 SHA-256 后方可查证。不要将恢复载荷复制回活动根；不要把历史内容当现行执行入口。
