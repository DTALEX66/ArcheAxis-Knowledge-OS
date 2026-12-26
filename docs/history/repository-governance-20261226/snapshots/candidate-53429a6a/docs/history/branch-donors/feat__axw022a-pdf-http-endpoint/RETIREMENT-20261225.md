# 2026-08-11 旧 PDF.js 分支供体退役指针

身份：HISTORY_ONLY。旧 FastAPI Web UI 的 PDF.js 3.11.174 文件及配套许可证按 [历史审计 §3.4–3.6](../../repository-consolidation-20261019/current/dsh-review/branch-batch-01.md) 判定 SUPERSEDED。此归档仅保存旧版本供体原件与许可证，不移除现行文档阅读能力、不改变正式前端依赖、许可证或构建接口。

固定历史提交 [`33155b8eaf3e734f5da0f8428e68ae7428aeaf0b`](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/commit/33155b8eaf3e734f5da0f8428e68ae7428aeaf0b) 保留三个文件的相同路径和原始字节；现行分支不再复制这些文件。

| 历史原件（路径相对于本目录） | 字节 | SHA-256 | Git blob |
| --- | ---: | --- | --- |
| [app/workspace/ui/assets/licenses/pdfjs-3.11.174-LICENSE.txt](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/33155b8eaf3e734f5da0f8428e68ae7428aeaf0b/docs/history/branch-donors/feat__axw022a-pdf-http-endpoint/app/workspace/ui/assets/licenses/pdfjs-3.11.174-LICENSE.txt) | 10174 | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` | `f433b1a53f5b830a205fd2df78e2b34974656c7b` |
| [app/workspace/ui/assets/pdf.min.js](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/33155b8eaf3e734f5da0f8428e68ae7428aeaf0b/docs/history/branch-donors/feat__axw022a-pdf-http-endpoint/app/workspace/ui/assets/pdf.min.js) | 320005 | `e0e389e9807b2d82bebd05622e2c699a7a9a3ef279b687c1393d81244b0c31f8` | `6d6d37622273bb83aa477ee82d1e588bee1f8a80` |
| [app/workspace/ui/assets/pdf.worker.min.js](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/33155b8eaf3e734f5da0f8428e68ae7428aeaf0b/docs/history/branch-donors/feat__axw022a-pdf-http-endpoint/app/workspace/ui/assets/pdf.worker.min.js) | 1087213 | `fd7a073fe718f2a4c2fb95ec0a834e3774ba8ab74ccaf1797a99da6592fcc600` | `7a09b47a5ef417a396f766a3a9024dd7006dc1ef` |

恢复时先执行 `git fetch origin archive/aaos-history`，在独立历史检出核对固定提交类型及每个 `git rev-parse 33155b8eaf3e734f5da0f8428e68ae7428aeaf0b:<原路径>` 等于上表 Git blob；通过 `git archive 33155b8eaf3e734f5da0f8428e68ae7428aeaf0b docs/history/branch-donors/feat__axw022a-pdf-http-endpoint/app/workspace/ui/assets` 提取到新的历史恢复目录并重算全部三项 SHA-256，许可证与原JS必须作为同一组保全。不要将历史供体恢复到活动根，或用历史PDF.js替换当前阅读实现。
