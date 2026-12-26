# DeepTutor v1.7.7 增量与 AAOS 采用范围

核对日期为 2026-12-26。此表说明代码来源、实际接入点及待验项。运行资格需要绑定候选构建，不能由本表代签。

## 版本与范围

| 对象 | 官方定位 | 核对结果 |
|---|---|---|
| 保留基线 | [v1.7.1](https://github.com/HKUDS/DeepTutor/tree/f7aed0744c36c5afef16a4261c31ebee1208cac2) | 4,471 个非目录条目，仓内保留的同版源码逐一比对 Git blob，一致 |
| 本轮选用 | [v1.7.7 正式发布](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.7) | 2026-12-13 UTC 发布，核对时 GitHub latest。固定提交 [1961fbe95a16f03c9e0b79834c4b9344454e42a0](https://github.com/HKUDS/DeepTutor/tree/1961fbe95a16f03c9e0b79834c4b9344454e42a0)，6,068 个非目录条目 |
| [版本差异](https://github.com/HKUDS/DeepTutor/compare/v1.7.1...v1.7.7) | 逐路径比较 SHA、大小、模式及类型 | 新增 1,610、同路径变动 1,244、移除 13、保留 3,214。改名按删除与新增计算 |

两版标签与提交未取得 GitHub 签名验证。版本固定以提交和原始字节为准，未跟随浮动主分支。逐路径核对不等同于逐文件人工审查。能力计数与文件条目计数分开。

## 原生接入

| 上游模块或变化 | AAOS 采用与边界 | 下一步 |
|---|---|---|
| reading、books、notebook | 既有文档及转换结果共用 MaterialQuestionPanel。选段经 Core 校验材料身份、版本、原始 UTF-16 范围与摘要后，才显示片段伴读。可遮挡片段、输入回忆、对照原文、把回忆填入追问。用户须另行预览和确认发送。 | 在原生环境覆盖长材料、跨行与重名段落，逐项验证来源图、跨页引用、批注和书籍改动审阅。 |
| mastery、memory | CanonicalLearningSpace 在同一学习项目内按评测、知识版本和题目版本归组，汇总自评错次，对照最近两次原始作答。保留 Core 原事件与排程。回忆输入随选段收起或更换清除，填入问题框的文字按问题草稿处理。 | 用户长期学习结果、跨会话自动记忆合并和个性化间隔优化仍待验。 |
| questions、solve | 保留既有 1.7.1 题目、导入、判分与反馈路径。新版数值判分和主观题边界尚未晋升。 | 先覆盖小数、单位、歧义、误判拒绝及新旧回执，再决定替换。 |
| research、knowledge、parsing 以及 parser-docling、parser-liteparse、parser-markitdown、parser-pymupdf4llm | 继续使用固定引用、版本回查与隔离提取。未替换检索、索引、OCR 或解析后端。 | 用同一来源版本复验图文对应、分歧和撤销，逐引擎核对许可。 |
| core、providers、server、web | 保留 AAOS 的路由、预算、外发授权和 Core 唯一写入者。未启动上游 Web 服务、账号或桌面更新器。 | 独立验证流式恢复、提供者切换、预算、取消和真实授权。 |
| co-writer、calendar、partners | 工作区与协作继续走现有文档和交接机制。 | 上游共写、日历和多端协作无本轮完整联调证明。 |
| audio-overview、video-lesson、visualize、renderer-manim | 未引进模型、媒体素材、运行时或渲染依赖。 | 分开核对素材权利、运行时隔离与原生回放。 |
| EduHub、插件及第三方教学资源 | 未安装或迁入技能包。 | 各包单独查来源、许可、工具权限和外发范围。 |

上述覆盖上游模块清单的 25 个模块及额外扩展面，仅下列代码实际引入。未列为采用的能力均保留未验状态。主流程继续使用原有版本固定、请求确认、权限与事件读回入口。

## 采用文件与许可

- [web/lib/text-codepoints.ts](https://github.com/HKUDS/DeepTutor/blob/1961fbe95a16f03c9e0b79834c4b9344454e42a0/web/lib/text-codepoints.ts) 原文保存于 `frontend/src/presentation/deepTutorCodepoints.ts`。SHA-256 为 `2b794a315c52f31b5f80f47e65728771230d62c5648caa33628dd3573318d483`。
- [web/lib/selection-text.ts](https://github.com/HKUDS/DeepTutor/blob/1961fbe95a16f03c9e0b79834c4b9344454e42a0/web/lib/selection-text.ts) 仅采用 normalizeSelectedText 与长度限制，调整同级导入并标明修改。原始 SHA-256 为 `1791bdd29471f352c9631030409be53516f5a5f97d9bc003bd40c7aeb545acf5`。适配文件 `frontend/src/presentation/deepTutorSelection.ts` 的 SHA-256 为 `ecde5add47ed3f04dfdc5d6544e230f4f7656dc3ae80bb375491f7b3a1fb06a0`。
- 显示文本的截断与空白归一化不参与定位、摘要、发送正文或评分。AAOS 自有实现位于 `frontend/src/components/MaterialCompanion.tsx`、`MaterialQuestionPanel.tsx`、`MaterialQuestionPanel.css`、`ReviewConsolidation.tsx` 及 `frontend/src/spaces/CanonicalLearningSpace.tsx`。专项回归见 `frontend/src/__tests__/MaterialQuestionPanel.test.tsx`。
- 采用部分遵循 [Apache-2.0](https://github.com/HKUDS/DeepTutor/blob/1961fbe95a16f03c9e0b79834c4b9344454e42a0/LICENSE)。`services/learning-providers/deeptutor/LICENSE` 和其 `upstream/THIRD_PARTY_NOTICES.md` 与本次固定版本字节一致。仓库根 `THIRD_PARTY_NOTICES.md` 与 `scripts/release_sbom.py` 分列来源和指纹。未新增 npm 或 Python 依赖，未引入第三方插件或模型。
