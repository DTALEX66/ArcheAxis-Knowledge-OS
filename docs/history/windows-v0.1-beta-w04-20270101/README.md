# Windows V0.1 BETA · W04 内测原生验收历史记录（2027-01-01）

**冻结范围：Windows x64、离线、合成样本、内部测试候选。不是公开发行、用户验收或现行执行指针。** 本记录摘录已确认的本地最终回执，原始报告、执行证据和安装器尚未确认在远端归档。不能凭本记录认定原件可恢复。

## 1. 产品与安装包身份

- 产品：星环知识系统 / ArcheAxis Knowledge，V0.1 BETA（内部候选）。
- 唯一受验源码提交：`2575239990cdbd8532dc3d5d225494b71cb80b92`；Git tree：`2188552a1c6b3b37adaf45654941a9e603f46f81`。不得把另一个提交、V0.2 或正式 PDF/语音候选的结果归到这棵树。
- Windows x64 NSIS 安装器：638,392,347 B；SHA-256 `48856cbe6eee4d243f64521a31d3b41c3329adbf541b551d2a58ead26ecaec6e`；PE 版本 0.1.0.0、NSIS 版本 0.1.0。
- W04 汇总结案时间：2027-01-01 14:59:32（UTC+08:00）。
- 公开发布 HOLD；`user_acceptance=NOT_RUN`；`distributed=false`。源码 release manifest 的 unreleased、beta、public=false 不得被此历史记录改写。

## 2. 已完成的本地验收

| 项目 | 限定结果 |
| --- | --- |
| W01–W04 | 4/4 PASS；限本次 Windows x64 合成样本离线范围。 |
| 新原生 17 项 | 迁移 8/8、1280 恢复 4/4、1920 宽屏 5/5，合计 17/17 PASS。 |
| 本轮历史 68 项对照 | 旧回执 61 PASS / 1 FAIL / 1 HOLD / 5 NOT_RUN 原样保留。新结果 22 PASS（包括 A44 修复）、6 PARTIAL、38 NOT_RERUN、1 HOLD、1 alias（A44 / B06）；不能把 17 再与本轮 68 项相加。 |
| 证据读回 | 324 项核验：310 原始产物 + 13 Git 项 + 1 已变化旧 blob。核验数不是通过用例数。 |
| 生命周期边界 | 隔离沙盒网络禁用；3 次 Host/Core 退出、残留 0；卸载后数据哈希保持、安装注册及二进制已移除。不是跨版本降级验收。 |

## 3. 尚未验收的发行与业务边界

| 项 | 状态及限定含义 |
| --- | --- |
| W05 | NOT_RUN：剩余视觉内容、布局审查。 |
| B01 | 公开发行 HOLD：Pillow 13.0.0、PyAV、签名及发行安全事项仍待关闭。 |
| B02 | 精细阅读滚动、行位、缩放未验或不支持，不视为 17 项 PASS 的延伸。 |
| B03 | 实际降级、回滚、跨版本迁移 NOT_RUN。 |
| B04 | 真实外部服务授权、模型、个人数据 NOT_RUN；使用合成样本不代表已连接。 |
| B05 | 其他操作系统、移动端、CI/签名/发行及用户签收未完成；Mac 受当前策略限制，未消耗新增 CI。 |

## 4. 原始证据身份与归档状态

以下均为本地已确认的原件/索引身份，**远端原件尚未读回核实**。别名仅用于历史索引，不是远端下载地址。没有列出的文件不能由摘要替代。

| 证据别名 | 字节 | SHA-256 | 远端状态 |
| --- | ---: | --- | --- |
| `W04/windows-w04.json` | 27,256 | `96065e20c61f18c29d873b4bc4d2713ba0d9d9f134e565b36c75796adcc466ef` | NOT_ARCHIVED_VERIFIED |
| `W04/WINDOWS-W04.md` | 12,087 | `8276676c82a9a62f21a9bf79339d1872c2117bb8482f7e56d8dc1761abec55f1` | NOT_ARCHIVED_VERIFIED |
| `W04/comparison.json` | 未记录 | `d9d7b7a31987b9b00ec39250021d756fd005d2545c0f5d14e5cf266d7bb1537d` | NOT_ARCHIVED_VERIFIED |
| `W04/verified.json` | 未记录 | `831665d9ecb4e3967149dc3a372a9fe6b2a77e702efe2a3497de2401b9fc1bc8` | NOT_ARCHIVED_VERIFIED |
| `W04/execution-receipt` | 未记录 | `ad19e06407ecb0d88cb5b6032b2853f26766c6d658d44433877944f153c83d25` | NOT_ARCHIVED_VERIFIED |
| `W04/installer-x64.exe` | 638,392,347 | `48856cbe6eee4d243f64521a31d3b41c3329adbf541b551d2a58ead26ecaec6e` | NOT_ARCHIVED_VERIFIED / NOT_DISTRIBUTED |

原始日志、用户资料、账号/凭据、绝对本机路径不进入可公开历史文本。原始文件是否适合保留、归档或移除，应分别按权属及证据唯一性决定。历史索引不能替代原件或唯一的源提交对象。

## 5. 恢复边界与最低源码依赖

恢复时先从已批准历史或权威分支读回完整 Git commit/tree，并确认该提交和树一致；不能依赖分支名或本记录宣称对象存在。历史检出应独立于现行工作树。以下为本树实际读取并校验的关键文件，保存对应 Git blob、SHA-256。它们是源码恢复入口，不是已归档的全部二进制依赖，也不承诺重新构建字节完全相同。

| 路径 | Git blob | SHA-256 |
| --- | --- | --- |
| `app/release-manifest.json` | `0a282662b334dd46c6593fe98e4e3981863a4936` | `ed75cda78cdf5cf61f3114429803dba4cc116a3e6ce82c6b84ddc9de1d70a53d` |
| `Cargo.lock` | `94ab3d7d71f916f02c8b14034e7b5d96f872d618` | `a7416706c39c4b28bc3139246eaf1008d1d0aaeb3e69f9a70a9e1a8405122202` |
| `src-tauri/Cargo.lock` | `9a2b64685ad1fac134cb84456e8329b5ab978271` | `b3034e60649231738b5031957fb29535165281729ec3abd87f65be6c6c123f46` |
| `frontend/package-lock.json` | `f9b9e2f38d271d14e431dccf1a4a4e042933d157` | `e3a3f849f758915cc2fed2fd485b4e83d6a400b389adb6e7c50d63e39c8d64ed` |
| `uv.lock` | `36245fce4730216b082de509c9bdbf278bdcd6c4` | `7093fd43b60b6d7924c82db5a7dca69a11b695423b3a14d505d1167b042c9d47` |
| `config/desktop/webview2-156.0.4314.42-x64.json` | `99898d4e3bec44d122a1025986670d9ba80dafbc` | `0c13ae51078ed46fb68008a28cd35c0f65e1f51a8197e42cbc668abfb370c573` |
| `config/capability-packages/pdf-extract.manifest.json` | `88e2214934ecd941066d42f3a3e5a8771f7979f0` | `18cf0bcb9b9723e4270e6e56ec6eb23d0f273cb98e41475a48e7dbcf0c43371d` |
| `scripts/ci/windows_ffmpeg.lock.json` | `7fd791e77b3b804c6121e908bce8a2c4f6103fae` | `7cceabefa72e0475f12cd5bb3706ed3a295c3701cde571cb0d88dea57d789de5` |
| `scripts/ci/windows_ocr.lock.json` | `da50fd5cce308c09c07a4e0a53e5795797b9368a` | `7c86192c28b74bfb1e0bbea99512711eb217d4d89effd20a59aa4fd7632c9303` |
| `config/runtime-storage-governance.json` | `b6dab09b972c84c50742d4d6c07a49ccce1f4787` | `58e3eecc3282a42f3ba0760caa96dd30e54ebfe76d07284f3b7be885c3641b26` |
| `scripts/release/stage_backend_runtime.py` | `0a1e87e1a700009c180a4feceb182c36148728ea` | `09ccb2f3d4811a29703a50f44120d5f652aefbe2094d4fcff3d521d5963012ca` |

重建仍需与回执相符的 Windows x64 工具链、固定 WebView2 156.0.4314.42、Rust/Python/Node 前端与打包依赖、许可/NOTICE、已校验的 PDF/OCR/媒体运行库、构建命令和环境证据。若原安装器并未真正归档，只能记录为待恢复，不得用一次新构建冒充原安装器。安装器不能直接塞进普通 Git 公共历史或公开分发；先按当前 B01 限制及存储方案处理。归档文件与恢复入口不提升任何旧候选为当前运行载荷。

## 6. 正式 PDF 独立证据

Windows 本轮内测与正式 PDF 替代引擎分开。正式侧另有本地源补丁/ZIP、重放说明、RESULT.json 及 Windows SBOM 原件，尚未确认远端存储及准确读回；不得用 W04 代替正式 PDF 原件，不纳入本次清理结论。最新正式 OCR/语音/许可与 PDF 累积源码候选 tree `34e5db7aa5920e6307965a1b69e45dccba16c2bd`，20 路径，补丁 94,556 B，SHA-256 `00ea2cd17837c41208a8e1b90da03c2cc10e2cca192db24224df63342f784021`；仍仅源码候选，不是 W04 受验树，正式安装/发行 HOLD。此摘要不证明原件、候选提交或者安装器存在于远端。

## 7. 历史归档和清理判定

建议使用既有 `archive/aaos-history` 体系归档本记录与必要、经审校的公开文本；当前权威分支只保留实际验证后的历史索引，不能改动 W04 受验版本。归档后的独立远端读回应核对目标 commit/tree、文档原字节与上表摘要、原件分类及可恢复性。仅在通过读回并有明确删除授权后，才可对非唯一且可恢复的本地构建/临时缓存作清理；没有原件读回的唯一证据、正式 PDF 独立材料和个人数据不在建议清理范围。当前记录不执行 Git 推送、仓库设置修改、公开发行、原件上传或本地删除。
