# AAOS 2026-12-30 远端分支恢复索引

仅供历史恢复。当前产品从 integration/aaos-current 读取。此处不选择任务、启用诊断工作流或授予发布资格。

本归档提交的第一父提交保留原历史树，第二父提交保留本轮正式源码及上一代权威，第三父提交独立保留一次性 Windows 诊断。除本索引外，历史树文件字节不变。旧证据 PR #336 和原生诊断的差异均不合入产品。

| 父序号 | 归档入口（固定提交） |
|---|---|
| ^1 | 23b643b63ddf040e1ed057e96c491e7a41c90a22 |
| ^2 | 5d9c5d88d2575825c46e3faafa262355d3621783 |
| ^3 | 83f47426747bee732d0318521131f4c9e01266cb |

分支为本次同步候选后、迁移前的远端快照。时间范围为与旧 main 最近共同祖先之后可达提交的提交者日期，使用 UTC。无差异时取分支头日期。^N 标明可达的父线，并非分支创建日期。

| 原远端分支 | 用途 | 范围 | 分支头日期 | 原提交 | 原文件树 | 可达父线 |
|---|---|---|---|---|---|---|
| archive/aaos-history | 历史归档基点 | 2026-08-05 – 2026-12-29 | 2026-12-29 | 23b643b63ddf040e1ed057e96c491e7a41c90a22 | 30308284a04c8c504a0898b1891f4996250deeb8 | ^1 |
| codex/aaos-unified-20261226-handoff | 合流交接 | 2026-12-26 – 2026-12-26 | 2026-12-26 | 3b7ce9bc86993d404814ce1a8a45d562f209bde9 | 0b4388fcb10654400fffd8b355ce98baddf45700 | ^1 |
| dot/aaos-frontend-20261227 | 前端工作 | 2026-12-26 – 2026-12-27 | 2026-12-27 | 52da48567a61a9bbffc8d65580c0b87016cfd234 | 40715cfd6874646f590373879b7c84035b71cd40 | ^1 |
| dot/aaos-visual-evidence-20261228 | 视觉诊断 · PR #336 | 2026-12-26 – 2026-12-28 | 2026-12-28 | ab181a3ac14ce28146f331277b906dce76d93e34 | 02efd36634090d125762c68f7025675bebb8c9ff | ^1 |
| fix/aaos-backend-20261227 | 后端修复 | 2026-12-26 – 2026-12-27 | 2026-12-27 | 31defbdfc5ca9230dd176f73a05ed413f3c31380 | 0a87ca1d484f4ac3ff7edffa44ab29cd71b013ea | ^1 |
| fix/aaos-recovery-20261227 | 恢复修复 | 2026-12-26 – 2026-12-26 | 2026-12-26 | 88593db3d84934e68e2ca112923f530370e81031 | 3c990485e5cb46b1159f4b0c4636ea04be7b498a | ^1 |
| handoff/aaos-frontend-20261227 | 前端交接 | 2026-12-26 – 2026-12-27 | 2026-12-27 | 318643c01a62a98ff72f5db02df3b80849f4a5b8 | 5f59aeb5db4b8ecb39e4717a1030dcfcd89ded71 | ^1 |
| integration/aaos-current | 旧权威 | 2026-12-26 – 2026-12-28 | 2026-12-28 | 348edf5fad6a219dd1829f081c17957fac5f37b7 | b48c46fee5c31a431c2080631d19a3c0f0ea37f7 | ^2 |
| main | 旧主线 | 2026-12-26 – 2026-12-26 | 2026-12-26 | d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0 | 1cde8bb9e869fa6aab89fcf8bf5e4aebd3c44f07 | ^1 |
| release/aaos-authority-20261226 | 旧权威快照 | 2026-12-26 – 2026-12-26 | 2026-12-26 | d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0 | 1cde8bb9e869fa6aab89fcf8bf5e4aebd3c44f07 | ^1 |
| work/aaos-backend-qualification | 后端资格 | 2026-12-26 – 2026-12-29 | 2026-12-29 | a25c87a2b9e51890d7b05f243dd529a1deace979 | ef3b7027b241b68dbaf0c5e006c4770932561f20 | ^2 |
| work/aaos-dsh-backend-20261225 | 后端工作 | 2026-12-25 – 2026-12-25 | 2026-12-25 | afbfb9e07feb46a6b1747fe373e07dfba9d0d4ba | 08b9185f87e7a98230dd927173baa904af035901 | ^1 |
| work/aaos-final-20261229 | 合流基线 | 2026-12-26 – 2026-12-29 | 2026-12-29 | 8460a08dec9630795e4358095995afc32ccd31eb | e5af909622ea9ba700de05b61f7f9d1d355fb370 | ^2 |
| work/aaos-frontend-polish | 前端打磨 | 2026-12-26 – 2026-12-29 | 2026-12-29 | 5d61e301516e061f0bde55c2626a0a2074c779ae | f0747411fe44af5b40deeeef4943c151e01af176 | ^2 |
| work/aaos-governance-20261226 | 治理 | 2026-12-26 – 2026-12-26 | 2026-12-26 | a986936afc0d265432eafd42ae1e24cbd5e1188b | 99ff2f6bc4b745292ad48aced3edbc4badeaf50a | ^1 |
| work/aaos-governance-merge-preview-20261226 | 治理预合并 | 2026-12-26 – 2026-12-26 | 2026-12-26 | 0c23b377141fa11e72da39cb01285062a254b866 | 80ecc2caa41dbf90495a13ce7721d1a6dc2a0687 | ^1 |
| work/aaos-native-2022-evidence-20261229 | 原生诊断 | 2026-12-26 – 2026-12-29 | 2026-12-29 | 83f47426747bee732d0318521131f4c9e01266cb | ba91d870b578da8a80dc2e06b1412183ca21f4c5 | ^3 |
| work/aaos-p23-scale-20261228 | 资源规模 | 2026-12-26 – 2026-12-28 | 2026-12-28 | 7dcae29f0ef4425f63e7bc7474ac6b21725a0707 | 28c5b1020d4c183bc27f18059bc396439d1bfc5c | ^1 |
| work/aaos-ui-placement-20261229 | 界面收尾候选 | 2026-12-26 – 2026-12-30 | 2026-12-30 | 5d9c5d88d2575825c46e3faafa262355d3621783 | 5a34ad22a4d72e3c97cb7be6f0bba312a2643c38 | ^2 |

## 逐项恢复

先获取历史分支，在干净的独立目录使用表中完整 SHA。先验证可达性和文件树，再按需读取文件或检出独立恢复分支。不得覆盖现有工作树。

~~~sh
git fetch --no-tags origin refs/heads/archive/aaos-history:refs/remotes/origin/archive/aaos-history
git merge-base --is-ancestor <SHA> origin/archive/aaos-history
git rev-parse <SHA>^{tree}
git show <SHA>:<path>
git worktree add -b restore/<name> <new-directory> <SHA>
~~~

原始工作目录、日志、私有材料与缓存不进入本索引。Actions 临时产物的保留期独立于 Git 提交。本表记录可恢复提交，实际退役以远端引用回读为准。
