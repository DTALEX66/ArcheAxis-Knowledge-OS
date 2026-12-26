# 2026-12-26 旧本地仓库退役：本地独有成果历史保全

本目录是 `archive/aaos-history` 的追加保全载荷，只用于历史恢复，不是现行规范、运行、构建或发布入口。现行唯一入口在 `main` 的 `PROJECT_CURRENT.md`。

## 保全范围

| 内容 | 说明 |
| --- | --- |
| 两个 dirty worktree 的源码快照 | `aaos-frontend-first-20261222` 与 `dot-aaos-recovery-1223`（均为 `aa64ee16…`）：逐文件保存已修改的 tracked 文件、19 个 untracked 源文件与完整 `tracked-diff.patch`；`files/`、`status.txt`、`manifest.json` 列出每个文件的字节与 SHA-256。 |
| `stash@{0}` `03eed166…` | 3 父 stash（base/index/untracked）。保存 `commit.txt`、tracked diff、`untracked-files/`；`03eed166` 作为本归档提交的父对象可达，可直接 `git switch -c recover-stash 03eed166…`。 |
| 已丢弃 stash `a370b138…` | 2026-12-23 `ai-os-storage-governance-wip-20261223`，原仅在本机不可达对象中；保存 `commit.txt`、tracked diff、`untracked-files/`；该提交作为本归档提交的父对象可达，`bb2247e4…`/`8b075305…` 父对象一并恢复。 |
| 本地引用与 worktree 元数据 | `refs.json` 记录保全时的 15 个本地分支、2 个标签、stash、worktree 路径/HEAD/lock 状态。全部本地分支 tip 均已在 `archive`/旧 `main`/`main` 或本轮主线的可达历史中；`work/aaos-dsh-backend-20261225` 的私有证据树已由归档快照 `dsh-r41-afbfb9e0` 保全。 |
| DOT 恢复补丁 | `worktrees/dot-aaos-recovery-1223/local-evidence/`：`AAOS-D-Restoration-Index.json`、`AAOS-Library-Search-Hierarchy.patch` 及其 SHA-256。 |
| 其余未引用 Git 对象 | 补齐 stash 父对象后仍余 137 个 tree / 138 个 blob（无 commit，系历史 index/中间对象）。其完整对象包保存在 `unreachable-objects/`（`git verify-pack -v` 已校验）；恢复到独立克隆时可 `git index-pack` 或放入 `.git/objects/pack/` 后用 `git cat-file` 读取。 |

关键已核身份：`tokens.css` = 51,112 B，SHA-256 `dfff54a8cf2d879c243ec1ec2079ed255b61b1017ba6d956f755729ee33859fb`（两份 worktree 相同）；`stash-03eed166` tracked diff SHA-256 见其 `manifest.json`；载荷全部文件见 `SHA256SUMS`。本目录不含个人原始会话、真实用户资料、账号、密钥、验证码或私有配置；本地 `.project-local` 的私有/运行数据在 D 盘库外私有恢复区单列，不上传 Git。

## 与既有归档和主线的关系

- 先前归档 tip：`7775ac6c6d3a3d7ce7c0bc69d1dbeece5b59e233`（含 DOT 脱敏项目记忆 `docs/history/project-memory-20261226/AAOS-PROJECT-MEMORY.md`、旧 main / DSH R4.1 / 候选 / stash 快照与治理分析）。
- 原 `main`：`e094837ab0932e307e08843b32dc5446abbe0a7c`，仍是本分支祖先；快照 `snapshots/main-e094837a` 的 tree `5f10361c13c45f85a9ee5e1ad8a5fea440d24e96` 可恢复完整旧树。
- 最终冻结合流候选：`9fae49019ce8a98e1ece95429fb677d97348ab5a`（tree `e3d88ade21c838afd7d4540ec0efd3c26cce25ce`）；其作为本归档提交的另一父对象可达，之后由 `main` 正常快进并附加验收记录提交。
- 归档提交的树由先前归档 tip 与本目录新增内容组成，不把旧树或新候选整体合回 `main`。

## 恢复示例

```powershell
# 读取或恢复本载荷
git fetch origin archive/aaos-history
git switch -c recover-archive origin/archive/aaos-history
git show archive-local-retirement-20261226:docs/history/local-retirement-20261226/SHA256SUMS

# 直接恢复两处 stash 提交（对象由归档父关系保全）
git switch -c recover-stash 03eed1660fd246a0ff65458ca005be39a74293ba
git switch -c recover-dropped-stash a370b1384eb5aa3fe460d382d39c01406c1c0e05

# 查看某一 dirty worktree 的完整改动
Get-Content docs/history/local-retirement-20261226/worktrees/aaos-frontend-first-20261222/tracked-diff.patch
# 或在独立历史检出中应用（文件快照在 files/ 下，可逐项比对 manifest.json）
git apply --binary docs/history/local-retirement-20261226/worktrees/dot-aaos-recovery-1223/tracked-diff.patch

# 旧 main 整树恢复（独立空目录）
git archive e094837ab0932e307e08843b32dc5446abbe0a7c | tar -x -C <empty-dir>
```

永久链接模板：`https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive-local-retirement-20261226/docs/history/local-retirement-20261226/<path>`。
