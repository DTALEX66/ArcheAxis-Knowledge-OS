# AAOS 功能组件复用审计与成熟方案选择（2026-12-26）

> 研究来源，不是第二权威、实施状态账本、运行资格或发布决定。现行执行按 [SUP-045 §40.6](../../docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-reuse-first-20261225)、界面按唯一 [SUP-044](../../docs/current/AAOS-UI-AUTHORITY.json)；共享工作壳及人/AI信息层级按 [§40.7](../../docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-shared-shell-and-inspector-20261226)。保留 V3、Core 单写者及已有能力位置和授权规则。UI 基础控件另有专项，不在此重复登记。

## 1. 核验对象与结论等级

本报告只读核验正式候选 commit `e00435d5edceb452e566e73c6651cab6ae3bc59c`、tree `5ad97110a9881b1ddcca3eb823e87c0d4e59158a` 的声明、依赖锁、实际调用源及既有供应链记录。未重建、安装、启动原生宿主、读取真实用户数据、调用模型、执行第三方软件或重新运行测试；其运行资格不得由本报告推定。与后续并行候选的差异在合流时另作精确比较。

| 真实输入 | Git blob |
| --- | --- |
| [frontend/package.json](../../frontend/package.json) | `47159a6c9dc8f9f94e4932cf53b85d154165fcc8` |
| [frontend/package-lock.json](../../frontend/package-lock.json) | `96782ae448e10d1511969f67bf31de30741c7fcb` |
| [Cargo.lock](../../Cargo.lock) | `4bb037ff963fc5d724f9512f2b78193c7ee7b607` |
| [pyproject.toml](../../pyproject.toml) | `6a6890654aefef6fa36c0f298623548c4ee58994` |
| [uv.lock](../../uv.lock) | `b101685869b9faba37177a2ca6049cd1a2974890` |
| [供应链账本](../../docs/truth/SUPPLY_CHAIN_LEDGER.json) | `236d955b403a20e0622109c9e3f07164375ae21b` |
| [能力吸收登记](../../docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml) | `e535b2036dc0e5933db6979c20d9e4293c79092f` |
| [第三方许可披露](../../THIRD_PARTY_NOTICES.md) | `f4d69c86d0eb73050dbc6e5f70945d92bfe84883` |

正式基础为 React 18.3.1、Tauri 2、Rust Core、SQLite/CAS 及隔离 Python worker。前端 npm 已核的直接功能包记录完整性字段；Python 依赖范围与 uv.lock 固定版本须区别；Rust 依赖亦有固定校验。Python 项目最低版本为 3.11.5。记录以下研究标记，而不改变正式能力状态：

- **SOURCE**：当前候选已见真实调用路径；不是安装版、新设备或人工验收 PASS。
- **BOUNDED**：真实有限格式、功能或条件运行路径；必须按原件、权限、安装环境、异常和回执验证。
- **CANDIDATE**：仅可条件性复用或已登记的试点；不是当前生产接线。
- **U**：精确安装环境、平台/模型/素材许可、性能、外部运行或签收未核，不能提升资格。

## 2. 目前功能组件台账与保留边界

| 功能 / 现行候选 | 组件与版本、许可依据 | 当前真实调用位置与边界 | 取舍 |
| --- | --- | --- | --- |
| 富文本、选区、段落标识 | Tiptap / ProseMirror（npm 固定 Tiptap 3.31.4，MIT；React peer 包含 18；商业扩展不自动获得许可） | [DocumentEditor.tsx](../../frontend/src/components/DocumentEditor.tsx) 2–7 导入编辑器及事务库，145–209 实际编辑与保存；自有固定块身份、不明节点保留、evidenceReference、原版 CAS 另有效 | SOURCE：保成熟编辑器，不自研第二富文本；现有对象身份与写入规则保留。 |
| 原件 PDF 阅读 | PDF.js `pdfjs-dist 6.4.299`，Apache-2.0；包声明 Node >=22.13 或 >=24，不能因升级回归现有构建 | [PdfReader.tsx](../../frontend/src/components/PdfReader.tsx) 3–4 真实调用及独立 worker，57 渲染；[CanonicalLibrarySpace.tsx](../../frontend/src/spaces/CanonicalLibrarySpace.tsx) 连接固定来源与读位 | SOURCE：保组件和版本，浏览器预览不能替代原生阅读资格。 |
| 工作区、图表、公式 | Dockview 8.5.1 MIT 核心/React 包（商业扩展另审），ECharts 6.1.0 Apache-2.0，KaTeX 0.18.2 MIT；锁及 React peer 兼容 | [DockWorkspace.tsx](../../frontend/src/workspace/DockWorkspace.tsx) 3 导入真实 dock 组件；[OpenMaicWhiteboardChart.tsx](../../frontend/src/components/OpenMaicWhiteboardChart.tsx) 2–5 图表及 SVG renderer，[OpenMaicScenePanel.tsx](../../frontend/src/components/OpenMaicScenePanel.tsx) 6 数学呈现 | SOURCE：统一已有部件而非再造 Dock/Chart/公式引擎；图表不是知识图谱。 |
| 双链及关系图 P04 | Neural Creator Dashboard MIT 原几何衍生，源 commit `e12317fbc570fd290654db7692e2a1b4bdd7fcb5`，[现许可说明](../../frontend/src/components/neural-creator-NOTICE.txt) | [CanonicalRelationSpace.tsx](../../frontend/src/spaces/CanonicalRelationSpace.tsx) 10 使用 [ConstellationGraph.tsx](../../frontend/src/components/ConstellationGraph.tsx)；[neuralGraph.ts](../../frontend/src/presentation/neuralGraph.ts) 实际几何，SVG 节点、固定对象引用和来源身份仍由 AAOS 控制 | SOURCE：已有成熟交互几何，不把外部图数据库/图谱网站作为第二事实层。 |
| 画布、表达及空间表达 P03/P21 | JSON Canvas v1 开放格式（[官方规范](https://jsoncanvas.org/spec/1.0/)，MIT 参考），自有有限节点/边与编辑适配；不是现成通用无限画布产品 | [CanonicalExpressionSpace.tsx](../../frontend/src/spaces/CanonicalExpressionSpace.tsx) 9 调 [CanonicalExpressionBoard.tsx](../../frontend/src/components/CanonicalExpressionBoard.tsx) 108–139 实际 pointer/SVG；[CanvasDocumentPanel.tsx](../../frontend/src/components/CanvasDocumentPanel.tsx) 读取及有限几何/边编辑；[worker_canvas.py](../../services/python-workers/document/worker_canvas.py) 与 [json_canvas.py](../../shared/json_canvas.py) 有格式边界 | BOUNDED：已用真格式和固定来源，复杂连接/选择/缩放等可优先测成熟组件；不替换正式对象、格式或权限。 |
| PDF 后端结构与 OCR 候选 | PyMuPDF 1.28.2（当前 NOTICE 记 AGPL-3.0-or-later 或 Artifex 商业许可，已披露）；现锁 pypdfium2 5.12.1、pdfplumber 0.11.10、pdfminer-six 20260107 可作既有许可合规试点 | [worker_pdf.py](../../services/python-workers/document/worker_pdf.py) 37、143、180–214 明确 PyMuPDF 与表格/页面读取；worker 有扫描页渲染候选和锚点。替代引擎未接线 | SOURCE（现引擎）；CANDIDATE（替代）。完整说明见第3节；不得以许可单一标签或新抽取结果覆盖旧坐标。 |
| Office 文档、表格、PPT | DOCX stdlib ZIP/XML；python-pptx 1.0.2 MIT、openpyxl 3.1.5 MIT、xlrd 2.0.2 BSD 系列（完整两部分通知另核）。旧 DOC antiword sidecar、PPT Apache Tika+JVM 源级条件探针 | [worker_office.py](../../services/python-workers/document/worker_office.py) 7–19、55–90、1293–1318 格式分派；真实 .xls 仅 BIFF 受限，保公式与缓存值/媒体损失说明、原件、格/段位置。旧 DOC/PPT 有条件代码不等于完成部署。发布证据、第三方二进制许可 U | BOUNDED：保存现有成熟库及可追溯解析，不为填满格式表自动安装 JVM 或整套 Office。 |
| ODS、CSV、EPUB、邮件、SRT/VTT 等 | 现有精确有限解析、stdlib 及原 schema；MarkItDown 0.1.6 MIT 是既有 legacy 受限备用，不是当前正式 Core Office/PDF 主路线 | [worker_light_formats.py](../../services/python-workers/document/worker_light_formats.py) 176–251 EPUB spine/安全归档、614–679 ODS 精确格；[worker_subtitles.py](../../services/python-workers/document/worker_subtitles.py) 82/113 SRT/VTT 毫秒、标识与设置；读位与引用由 [CanonicalLibrarySpace.tsx](../../frontend/src/spaces/CanonicalLibrarySpace.tsx) 消费 | BOUNDED：格式增量可选成熟解析库，但不能放宽恶意输入拒绝或丢弃现有精确锚点。 |
| 格式探测、OCR | Magika 0.6.3 Apache-2.0（固定模型另记录）；Tesseract 与本机语料包、RapidOCR-onnxruntime 1.4.4（锁，Python <3.13 条件），ONNX Runtime 1.20.1；模型许可与代码分开 | [worker_detect.py](../../services/python-workers/document/worker_detect.py) 38–151 固定模型识别、不是格式安全证明；[worker_ocr.py](../../services/python-workers/vision/worker_ocr.py) 362、527–544 实际成熟库/有界 fallback | BOUNDED：不自研 OCR，不擅换默认引擎；中英准确率、表格公式、模型与部署环境 U。 |
| 音视频与转写 | faster-whisper 1.2.1 MIT、CTranslate2 4.8.1 MIT、PyAV 18.0.0 固定分发（FFmpeg/codec 许可闭包另核）；sherpa-onnx 1.13.8 已锁为可选，不算已部署 | [worker_transcribe.py](../../services/python-workers/media/worker_transcribe.py) 325–333 真实 WhisperModel 本机模式，[media_decode.py](../../services/python-workers/media/media_decode.py) 44 PyAV；[window_transcribe.py](../../services/python-workers/media/window_transcribe.py) 真实窗口和时间锚约束 | BOUNDED：保成熟转写与真实时间/版本；低资源、真实语音模型、跨端及准确率不由锁证明；按任务比较 sherpa/流式方案。 |
| 知知语音 | Kokoro-82M-v1.1-zh 本地 TTS 源级路径，作者官方 [模型卡](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh) 标 Apache-2.0；代码、权重、单 voice 文件、依赖许可均须分验 | [xiaoqi_voice.rs](../../src-tauri/src/xiaoqi_voice.rs) 20、95、115–128 使用专用可信 runtime；[xiaoqi_tts.py](../../services/python-workers/speech/xiaoqi_tts.py) 23–27、176–196 固定权重/voice SHA 与真实 KPipeline/PyTorch 调用。主 uv.lock 未见 kokoro/torch，专用 runtime 完整依赖及原生试听 U | BOUNDED：优先补既有独立 runtime 许可证/版本/可撤回/失败证据，不自研 TTS、不使用真实模型或切换至外部服务。 |
| 人的学习、课件、课堂、反馈 | DeepTutor 1.7.1 Apache-2.0；OpenMAIC 1.3.0 MIT 及已登记选取的 generation 0.3.28、dsl 0.12.0、geometry 0.1.0、editor 0.0.12 等源，衍生模型与依赖另审 | [DeepTutorLearningPanel.tsx](../../frontend/src/components/DeepTutorLearningPanel.tsx) 实际Core消费者；[grade_worker.py](../../services/learning-providers/deeptutor/grade_worker.py) 98–146 原评分源 SHA 判定；[EditablePptxCourseEditor.tsx](../../frontend/src/components/EditablePptxCourseEditor.tsx) 2 接 [openmaicSlideEditor.ts](../../frontend/src/adapters/openmaicSlideEditor.ts) 1、53–56 固定 editor 事务；[OpenMaicScenePanel.tsx](../../frontend/src/components/OpenMaicScenePanel.tsx) 核素材版本及审核状态 | BOUNDED：已用成熟模块但不等于整平台、完整互动教学或学习效果通过；不迁入供体第二数据库、整站、任意 HTML 或通用 Agent runtime。 |
| 记忆科学/自适应复习 | py-fsrs 6.3.2 MIT，真实 lock | [worker_schedule.py](../../services/python-workers/learning/worker_schedule.py) 145、180–188 真实导入及调度，调用现有学习 donor、可复现配置；Core 持久化人的复习事件 | SOURCE：保历史状态/算法参数，调度不等于掌握程度；不为了 Rust 化而重写已合格算法。 |
| 模型与检索 | Rust Core 既有模型配置、LLM 接口容器；uv.lock 含 OpenAI 2.45.0、LiteLLM 1.91.0 但不等于所有供应商已接；既有 LM Studio Node SDK 2.0.0 另锁。SQLite FTS5 及中文 trigram 真实；sqlite-vec 0.1.9、NetworkX 3.6.1 的 legacy 引用与当前正式 Core 分开 | [ModelConfigurationPanel.tsx](../../frontend/src/components/ModelConfigurationPanel.tsx) 现行六用途、[modelBinding.ts](../../frontend/src/runtime/modelBinding.ts) 15 既有解析；[search.rs](../../crates/archeaxis-domain/src/search.rs) 39 FTS5、[chinese_search.rs](../../crates/archeaxis-domain/src/search/chinese_search.rs) 57 trigram，[semantic.rs](../../crates/archeaxis-api/src/runtime/semantic.rs) 固定模型/评分证据，[semantic_ranking.py](../../services/python-workers/search/semantic_ranking.py) 166 语义向量请求；[vector_db.py](../../app/memory/vector_db.py) 与 [graph_rag.py](../../shared/graph_rag.py) 仅证明既有 Python 适配源 | SOURCE/BOUNDED：不把历史依赖算 Rust 正式向量库，也不默认新增向量服务。新 provider registry/SDK/统一用途执行由 DSH 独立合流；本基线未含该新目录的正式接线，不宣称安装、授权或真实推理。 |
| 原件、文档/版本、CAS、持久化、权限及任务 | axum 0.7.9、rusqlite 0.39.0/libsqlite3-sys 0.37.0、tokio 1.53.1、sha2 0.10.9 时点锁；Python FastAPI 0.133.1 等历史/适配组件，不替代 Rust 正式 Core | [source.rs](../../crates/archeaxis-domain/src/source.rs) 内容地址和来源身份，[raw_objects.rs](../../crates/archeaxis-store-sqlite/src/raw_objects.rs) 132–194 SHA 验证和持久化，[writer.rs](../../crates/archeaxis-store-sqlite/src/writer.rs) 唯一写者；[context_grant.rs](../../crates/archeaxis-domain/src/context_grant.rs)、[provider_material_grant.rs](../../crates/archeaxis-domain/src/provider_material_grant.rs)、[authorization_fence.rs](../../crates/archeaxis-store-sqlite/src/authorization_fence.rs) 固定授权与恢复围栏；[jobs.rs](../../crates/archeaxis-application/src/jobs.rs) 真实状态与收据 | SOURCE：AAOS 独有领域必须保持第一方薄适配与单一真相。可复用库，不把业务、权限、对象版本或任务状态交通用编排平台。 |
| 手机/跨端/资料交换 | 现有移动端 Node/浏览器伴侣、WebCrypto 与 PDF.js 6.4.299；JSON/固定原件交换合同，无第二主数据库 | [mobile/exchange.js](../../mobile/exchange.js) 6/10/11/159/207/231 真实摘要、容量、workspace/epoch/ticket、回执与锚定位核验，[portable_document.rs](../../crates/archeaxis-domain/src/portable_document.rs) 固定来源与包边界 | BOUNDED：保持本地交接、身份及复核；真实手机、自动跨端冲突合并、外部云服务未核，不擅自替换同步协议。 |

现行供应链登记与上述源码若有历史叙述差异，以本次精确源位置为比较证据，待提供方按正式回执更新原账本。不能把历史试点、导入路径、装包、条件探针或上游示例提升为当前运行或授权。

## 3. PDF 既有许可问题与可逆替换试点（不重复发明轮子）

当前 [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) 第214–228行已经明确披露 PyMuPDF/MuPDF 的双重许可、1.28.2 已有构建载荷和正式 worker 的分发责任。2026-10-25 [历史技术审计](../../workspace/intake/20261025-full-technology-audit.md) 记录当时披露缺口及 pypdfium2＋pdfplumber 试点；旧缺口已在现行 NOTICE 补正，不将其重报为新遗漏。现 [stage_backend_runtime.py](../../scripts/release/stage_backend_runtime.py) 919 仍有 pymupdf/fitz 发行包导入名说明，分发链需继续受审。当前具体安装包、对应源码提供及是否另有商业许可未核（U）；不能仅从 MIT 仓库与 AGPL 依赖共存推断违法，也不能假设隔离进程自动消除再分发义务。

实际已锁候选和官方证据：

| 固定版本 | 官方身份与许可 | 用途 |
| --- | --- | --- |
| PyMuPDF 1.28.2 | [COPYING](https://github.com/pymupdf/PyMuPDF/blob/1.28.2/COPYING) commit `12786d12b2962a1d77fd13b103162eddf749644c`，blob `dba13ed2ddf783ee8118c6a581dbf75305f816a3`；[Artifex 双许可说明](https://artifex.com/licensing) | 实际现有结构与页面渲染，先核披露、实际载荷及对应源/许可边界。 |
| pypdfium2 5.12.1 | [setup.py](https://github.com/pypdfium2-team/pypdfium2/blob/5.12.1/setup.py) commit `b3e7e67a1e35c9436b52cb043d476b89ec8c38cb`，blob `ed1af1180120ed713c8561da7ca4519982128d36`；[上游许可及平台](https://pypdfium2.readthedocs.io/en/stable/readme.html) Apache-2.0/BSD-3-Clause，PDFium 及二进制传递依赖须单独带许可。 | 已有 uv.lock Windows x64 wheel 散列；候选离线页面渲染/字形定位。 |
| pdfplumber 0.11.10 + pdfminer-six 20260107 | [MIT LICENSE](https://github.com/jsvine/pdfplumber/blob/v0.11.10/LICENSE.txt) commit `7d4f2f582f2d99f9e60ba522fdf7afd2f6d54c62`，blob `3300ee1ec31dbb2beb6b516bbde4ce8db63d4169`；二者锁中有通用 Python wheel。 | 候选文本、表格与位置投影；不假设结构和几何等同当前引擎。 |

本次还观察到 [pypdfium2 5.16.0 正式版本](https://github.com/pypdfium2-team/pypdfium2/releases/tag/5.16.0)（2026-12-21，commit `36ca8c0b47893f80f827aba41713f42a3214ded4`）、[pdfplumber 0.11.11 正式版本](https://github.com/jsvine/pdfplumber/releases/tag/v0.11.11)（2026-11-21，commit `9478f2d99d63bf118ff953ee0691a105307e1db7`）。先用项目现有固定版本作最小试点，无需因新版本升级整个环境。

后续 DSH 在独立有限 sidecar、同一合成 fixture、同一正式 API 边界下比较，不阻塞正在进行的后端修订，不改当前生产路由；记录：

1. 原始字节/SHA、页数、双列阅读顺序、段落与准确固定引用、坐标/旋转/裁切、分页、表格/合并范围及跨页损失；对无法等价的内容明确报告而非补猜。
2. 同一合成 PDF 的已知页面版面及几何参考，扫描页 OCR 输入、页图质量、空页、加密/损坏/超预算输入、解码失败及权限拒绝。
3. 原件与历史版本读回、按候选锚点准确返回、冷启恢复、丢失回执及失败；已保存锚点不得因替换引擎被重提取或悄悄改义。必须保留旧定位或明确不可用及版本迁移用户选择。
4. 同一实际目标宿主的内存、时延、安装载荷、许可文本、对应源码与二进制来源闭包；证据达到同候选真实资格后才作迁移决定。否则保合法既有路线或继续有限研究。

不采用自动调用外部 LLM、擅付商业许可或整体替换 PDF/Office 阅读界面作为捷径。

## 4. 五项优先决策与实施分工

| 优先级 | 目的与推荐路线 | 最小实施和验收边界 |
| --- | --- | --- |
| P0 DSH 后端、DOT 前端消费者 | 采用已经实查的成熟供应商目录及官方 SDK，见[前次模型复用研究](aaos-model-provider-reuse-20261225.md)。现基线中实际旧配置和本地/云材料的限定授权先保留；不复制 Cherry 整应用、LiteLLM 网关或新配置数据库。 | 新目录只读、SDK pin/安装/授予/实际调用分状态，统一用途前先守 embedding 实际索引身份、禁跨模型 fallback；云端及本地由真实权限/凭据边界，严格 SDK、错误、取消、限额和保密测。DOT 建既有 Core/DTO 的只读消费者及计划预览，不把目录默认项改为用户已配置、不自动安装或执行。 |
| P0 DSH 供应链 | 复用现已登记的 PDFium＋pdfplumber 许可试点；不是新发现未披露问题，不在当前开发强行改运行时。 | 按第3节执行；不仅文本/表格准确，更须原锚不漂、旧版恢复和 NOTICE/实际载荷证据相符。 |
| P1 DSH 格式、DOT 阅读消费者 | 新格式/复杂文档解析有已证缺口时优先 [python-docx v1.2.0](https://github.com/python-openxml/python-docx/tree/v1.2.0) MIT（commit `e45454602b53e8e572b179ccf1c91093ec9f4ed7`，Python >=3.9，固定候选；未安装）；[pysubs2 1.9.1](https://pypi.org/project/pysubs2/1.9.1/) MIT（2026-10-30，commit `6371ae8bc2f9fed19aeb51a8e09d920e8bb86ce5`）覆盖新字幕语法，但 Python >=3.12；如仍需兼容当前3.11基线，先比较[1.8.1](https://pypi.org/project/pysubs2/1.8.1/)（commit `a425d602692dc434c726fd6f77e2407feb84c769`，Python >=3.9）。 | DOCX 原样文本/表格、段落、媒体、复杂字段损失不能靠库名默认合格；SRT/VTT 同文时间、cue ID、settings、精确毫秒与拒绝/损失语义必须保留。新格式（如 ASS/TTML）才引入必要薄适配，不为替换而替换已合格 parser；不为一个库提高整个项目 Python 门槛。 |
| P1 DOT 画布交互 | 已证复杂编辑缺口时先比较 [React Flow 13.1.0](https://github.com/xyflow/xyflow/releases/tag/@xyflow/react@13.1.0)（MIT，2026-12-10，commit `fc211d90dcdf7cf41d5380d568c09343cd34a4d4`，公开 package blob `c9370a1321f0037200da46f19278e698bcaa8e62`，React >=18、Node >=20）。[Excalidraw 0.18.1](https://github.com/excalidraw/excalidraw/releases/tag/v0.18.1) MIT（2026-04-21，commit `a2ec2889babf7d2295469c6d90ebe77fae57df84`，React 18 peer 支持）只在明确需要自由绘图时作为备选，不复制整站。 | 先 P21 单个可操作视图，保现 node/edge/位置、undo/keyboard/连接、版本/权限以及 JSON Canvas 与 Core CAS 适配；原 P04 Neural Creator 只读图谱保留其目的。通过同对象保存、撤销、重启和真实双窗验收后才扩大，保既定视觉，不引入第二业务画布数据格式。 |
| P1 DSH 性能与供给链、DOT 稳定视图 | 保现 FSRS6.3.2、FTS5/中文 trigram、OCR、ASR、Kokoro、Core 数据/权限。仅真实性能或已缺功能证明不足时，考虑已有许可兼容候选。比如 [fsrs-rs v7.0.0](https://github.com/open-spaced-repetition/fsrs-rs/releases/tag/v7.0.0) BSD-3-Clause（2026-11-10，commit `47b8a16fd7c670ba25c5a06dfd46609d8d212046`），新算法/状态不能默认与旧 py-fsrs 等价。现有 sqlite-vec 可作派生规模试点，不能成为第二事实数据库。 | 核实际锁与二进制/模型许可闭包、失败/离线回退、发布包与历史状态；先复现实质瓶颈，以同历史参数和逐事件等价证明决定算法迁移。对 ASR/TTS 真实模型、voice 文件、PyAV/FFmpeg codec、独立 runtime 需单独资格和明确授权，不能自动调用真实模型。 |

上述是对维护成本和可测试业务适配的判断，不是按星数、下载数或最新标签排序，也不认为所有组件都应更换。成熟库不能表达 AAOS 独有的对象身份、固定版本及授权时，只有薄业务适配留为第一方代码。

## 5. 官方来源与后续记录边界

- 前端： [Tiptap](https://github.com/ueberdosis/tiptap)、[PDF.js](https://github.com/mozilla/pdf.js)、[Dockview](https://github.com/Mathieu2301/dockview)、[ECharts](https://github.com/apache/echarts)、[KaTeX](https://github.com/KaTeX/KaTeX)；本报告采用项目锁定版本而非要求升级到上游最新版。
- 文档：维护者发布元数据 [python-pptx 1.0.2](https://pypi.org/project/python-pptx/1.0.2/)、[openpyxl 3.1.5](https://pypi.org/project/openpyxl/3.1.5/)、[xlrd 2.0.2](https://pypi.org/project/xlrd/2.0.2/)；后者 [上游完整许可](https://github.com/python-excel/xlrd/blob/2.0.2/LICENSE) 有组件级条款。openpyxl 官方说明不默认保证 XML 攻击防护；项目虽锁有 defusedxml 0.7.1，仍需验证目标解析隔离、归档容量、异常 XML 与真实 worker 保护，不从已锁推定安全。
- OCR/ASR： [Magika](https://github.com/google/magika)、[Tesseract](https://github.com/tesseract-ocr/tesseract)、[RapidOCR](https://github.com/RapidAI/RapidOCR)、[faster-whisper 1.2.1 许可](https://github.com/SYSTRAN/faster-whisper/blob/v1.2.1/LICENSE)、[CTranslate2 4.8.1 许可](https://github.com/OpenNMT/CTranslate2/blob/v4.8.1/LICENSE)、[PyAV](https://github.com/PyAV-Org/PyAV)、[FFmpeg 许可与编解码构建](https://ffmpeg.org/legal.html)、[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)、[Kokoro 库](https://github.com/hexgrad/kokoro)、[Kokoro 中文模型卡](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh)。代码许可不自动传给权重、词典、模型、voice 或编解码载荷。
- 教学与数据：[DeepTutor](https://github.com/HKUDS/DeepTutor)、[OpenMAIC](https://github.com/THU-MAIC/OpenMAIC)、[py-fsrs 6.3.2 许可](https://github.com/open-spaced-repetition/py-fsrs/blob/v6.3.2/LICENSE)、[SQLite FTS5](https://sqlite.org/fts5.html)、[sqlite-vec](https://github.com/asg017/sqlite-vec)、[NetworkX](https://github.com/networkx/networkx)。供体 exact 文件及许可证沿仓库既有清单，不能以宽泛链接替代精确来源。

后续组件采纳或淘汰，仍按原供应链及吸收登记：固定提交/包/哈希、许可和传递依赖、真实调用及业务落点、目标平台/隔离/资源成本、真实反例和旧版本/数据可恢复性，分别登记。受调研影响的正式实现证据进入 [唯一执行记录](../../docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)，历史比较留此，不创建新的执行队列或重复状态账本。不因本报告扩大权限、越过 DSH/DOT 分工、授权真实模型/外发、合并主线、发布或改变既有门禁。
