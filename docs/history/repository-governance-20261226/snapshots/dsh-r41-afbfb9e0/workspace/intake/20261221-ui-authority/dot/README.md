# DOT 离线复原 SUP-042

此为 SUP-042 原 12-21 历史恢复操作，不再是当前权威。只在[指定独立历史检出](../../../../docs/history/20261225-sideglass-supersession/README.md)使用其原脚本和原 tar；现行树禁止恢复为 current。以下命令保留当期语境。

```sh
python -B -I -S -X utf8 scripts/maintenance/restore_dot_ui.py --list
python -B -I -S -X utf8 scripts/maintenance/restore_dot_ui.py
python -B -I -S -X utf8 scripts/maintenance/verify_ui_authority.py
node .project-local/archives/frontend-ui/current/build.cjs
```

`--list` 只校验输入并列出将复原的 52 个文件及 SHA-256。复原只向 `.project-local/archives/frontend-ui/` 补齐缺件。相同内容跳过，冲突、链接路径或登记变化会停止。遇到冲突请保留原目录，另用干净检出复核。不要强制覆盖。

通过后从归档根的 `GUIDE.md` 开始，只以 `current/src/` 为原型工作源。当前页 `current/index.html` 由 21 段源码拼接，共 6,960,442 字节，SHA-256 为 `82d5a13b930343dfff69d036f4ca389b343edea3f2ea3e6ad715340bbb1d24d1`。按默认窗口和全屏、黑白两种主题检查。原型复原不证明正式客户端已接线或通过验收。

## 可复核内容

- `tide-liquid-r6.tar.xz` 共 27 个归档成员，SHA-256 为 `4e44ba3031e8c5ee7ca2c05832e3d4b7e2d1b900fadb71cacdb9b1dc4d884a7e`。使用 `python -m tarfile -l workspace/intake/20261221-ui-authority/dot/tide-liquid-r6.tar.xz` 查看。包内含七版未改动的源码 ZIP，各有构建文件、顺序表和 21 个纯文本片段，可用标准库 zipfile 逐项查看。原型图像内嵌于片段。
- 脚本依次核对首版、r1 至 r6 的登记、父版关系、源码 ZIP 和拼接后页面的字节数及摘要。首版 `bc0d63fd…` 按迁移清单复原到 `history/20261221/originals/studio/Tide-Liquid/index.html.source`，仅供溯源。中间版本只保留历史源码快照与版本记录。
- `records/20261221-tide-liquid-r6/能力与方向索引.csv` 与 `validation/anchors.json` 的 535 个锚点逐一比对。同期 `anchor-check.json` 保留原回读证据。当前脚本未重新执行浏览器交互。
- `history/20261221/manifest.json` 是登记要求的首版迁移索引，含历史相对路径。传送范围仅限上述界面与核验依据。归档说明中指向的其他旧原型、实拍、运行目录、旧分发包及全量迁移实物留在本机。`verify_ui_authority.py --history` 需要本机完整档案。
