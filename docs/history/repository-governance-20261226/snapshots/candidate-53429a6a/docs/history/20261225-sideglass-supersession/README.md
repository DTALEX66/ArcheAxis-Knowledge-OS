# 2026-12-25 · 旧视觉退出现行树

历史 SUP-042 的唯一上一版登记原字节保存在 [AAOS-UI-AUTHORITY-SUP-042.json](AAOS-UI-AUTHORITY-SUP-042.json)（SHA-256 `3eb7dc33cdc87d7527b4be31c8127e98447e202394ba08fdceffbafd26328120`）。旧 Tide-Liquid、Fusion、Orbit、Stitch 与并行候选皆不是现行视觉源。历史交互、报告、唯一素材、业务和测试继续保留原身份，不改旧回执。

[精确退役清单](RETIREMENT.json)绑定旧容器、blob、sha 和保留原因。旧历史恢复只在独立历史检出中执行；不要在当前工作树重建旧 `.project-local/archives/frontend-ui/current`。

在拥有完整 Git 对象的项目 checkout 中，无覆盖地建独立历史检出：
```sh
git worktree add --detach ../aaos-history-tide-r6 c367786f73b24e6843622601f8d027109e6ae30d
cd ../aaos-history-tide-r6
git show HEAD:workspace/intake/20261221-ui-authority/dot/tide-liquid-r6.tar.xz | sha256sum
python -B -I -S -X utf8 scripts/maintenance/restore_dot_ui.py --list
```
需看到 SHA-256 `4e44ba3031e8c5ee7ca2c05832e3d4b7e2d1b900fadb71cacdb9b1dc4d884a7e` 才可确认旧 tar 精确可复原。先 `--list`，如要在该独立历史检出里实际恢复，再调用其原脚本。旧版只作查证。禁止在现行树运行旧恢复、替换生产源或覆盖已有目录。

当前原型/正式运行分离；原 `archive/aaos-history` 分支仅是历史索引，不假称一定包含本次之后的所有对象。新集成必须保 c367786f73b24e6843622601f8d027109e6ae30d 为祖先，不强推、不重写；旧tar退出当前分支前务必实际按 Git 对象核验。该操作不承诺 Git 对象数据库物理缩小，也不删除唯一证据。现行 [唯一 UI 指针](../../current/AAOS-UI-AUTHORITY.json) 不再指向旧 tar。

## 本轮历史读回

独立 Git 对象目录从父提交实际 `git show` 取得旧 tar 12,087,448 字节；SHA、Git blob、27 个 tar 成员与原脚本 `--list` 52 件全部核对。恢复清单SHA-256 `dcd0e0f703ebb780fbc6ec72751c74f4e7a09500f8d1c18b0226d57593e00834`。未向现行树恢复旧目录。12/14 横幅星环工作台原图已单独保全并核SHA，身份仍待 Owner 确认；绝不提升为现行设计。根合入时只需确认 c367 为后继祖先后针对精确旧 tar 退役，实际提交结果另记。
