# 本地 LLM 当前入口 · 2026-10-18

## 用户选择模型 · 2026-12-30

依据[第 23 节补充决定](AAOS-OSS-INTEGRATION-DECISION-20261019.md#2026-12-18-补充决定--模型由用户选择)，本地和云端由用户自行配置。下文的型号、机器、端口及用途分配记录当时的试验，不设为产品的模型默认值。

模型配置统一归“设置 → 模型与连接”。业务页沿用已保存的分派。旧定稿截图、能力位置登记和历史运行证据中的“模型与匹配”是同一 P19/models 入口的旧称，不另建入口；当前界面显示“模型与连接”，原有能力 ID、位置证据与定稿哈希保持不变。以下为当前配置目标与接入边界，各项仍需按实际执行器和回执分别验收。

当前课程生成使用已保存的「语言 → 学习课程 → 深度」绑定；业务页只读该模型身份，配置变更后重新读取，不能临时替换或绕过未绑定状态。课程执行器目前仅通过经 Core 校验的本地文本能力；云端/自建课程执行仍须独立接入与验证。旧课程结果的读取与恢复不依赖当前配置。资料问答的自建/云端目的地按固定请求授权，输出预算只从统一设置修改，不在业务页内另建配置。

- 主模型可按快速、深度分别保存一个或多个配置；顺序仅用于设置保存时挑选兼容身份，不是执行失败的重试或候补链。已有绑定默认保持手动分派。语言、科研及已接入的本机视觉兼容用途可明确随主模型，也可指定自己的配置、保持未绑定或禁用用途绑定。禁用在 Core 阻断已接入该绑定的用途；本机独立音频组件由音频组件选择单独控制，其他尚未挂接的执行器不因此被宣称全局禁用。启用或改变 embedding 仍受索引迁移约束。持久化仍使用原 SQLite CAS 配置，新增可选 routing 元数据，Core 验证实际 bindings 必须符合保存的分派，执行器只使用固定 bindings，旧配置不改变。语言模型承担文本理解、讲解与推理。科研模型用于研究推理与证据分析。
- 科研模型的实际入口在 P05 研究库既有“研究对话”内，选定已绑定的保存文档版本（有固定内容块时只使用该块），读取后可选“围绕此证据进行科研分析”。复用材料提问组件与 Core 原异步请求，冻结科研用途及选定模型身份、内容哈希、来源、范围和计划；科研未绑定或禁用不得改投语言模型或旧默认服务。云端及自建沿用每次材料外发确认，云端未知费用单独确认。结果仅为候选，用户自行判断，不自动写入研究、修改证据或确认知识。普通材料问答与科研分析的历史请求按用途分开恢复。
- 视觉模型要求真实图像能力。图像描述接入设置的视觉快速通道，视频帧描述使用深度通道。Core 从已保存配置冻结工作区、恢复代次、配置修订与准确模型身份，只有明确声明视觉能力、无凭证的本机 OpenAI 兼容 /v1 或 Ollama 根端点可执行；兼容多模态主模型可继承，不会用纯文本模型替代。已保存配置缺绑定、禁用或共享模型并发已满时，图像任务以明确原因拒绝，视频视觉阶段明确不可用而音频及解码可独立处理。固定任务不再探测替代模型，返回的实际 ID 必须等于固定 ID，输出预算不超过配置和视觉路由的 400 token 上限；配置变化时不发布旧结果。未保存配置的旧版本仅保留历史 operator 路径，不将其视为用户配置。外部/自建视觉、OCR 模型专用协议尚未接入。检索模型分别核对向量与重排身份。音频在同一个设置入口独立选择识别与合成组件，快速和深度共用所选专业组件，不沿用文本主模型。当前 ASR 接线仅本机受控 faster-whisper 资源（已安装组件、明确 base 或 large-v3-turbo；已保存的其他标识须有同名受控打包身份），禁用或保存配置后缺绑定则拒绝纯 ASR；视频可独立保留视觉及解码。Core 固定工作区/恢复代次/修订，清理普通环境中的 ASR 模型目录覆盖，不接受任意用户路径或暗中下载；固定长录音缓存按模型资产实际字节和配置分区，避免把不同模型的窗口混合。未保存配置的旧兼容运行独立保留。音频合成同一组件选择支持已安装知知固定本地 Kokoro 中文、禁用及未配置；Windows 原生宿主在朗读前、返回音频前读取 Core 同一设置身份，禁用、未知状态和修订变化均不产出可播放响应，界面保存设置时停止正在朗读的内容。外部音频协议、真实本机权重语音质量及 Windows 原生联调仍待验证。生成扩展模型仅在有实际执行器时开放对应业务。
- 知知日常陪伴与材料学习会话可由同一设置选择兼容结构化云端/自建文本连接，不另建模型管理器；历史和授权记忆、固定材料使用精确上下文预览，明确本次上传及云端未知费用确认后才通过已有隔离供应商执行器。本地会话/历史保存方式不变。固定请求、工作区、修订、会话序列、材料和记忆在调度与终态复核，拒绝用途/提示词策略/返回模型身份不一致；不自动写入知识、网络重试或换模。云端陪伴已做 Core 与实际 Python 合成运输，材料学习外部策略做 Worker 层合成资格，真实账户仍未实测。AI 库通用机器回答/纠错复测仍不能由此宣称接通云端。
- 文档核验接到同一设置“语言 → 文档核验 → 深度”，可指定兼容主模型或独立选择；当前真实专业执行器只接已保存的结构化云端 OpenAI 兼容 HTTPS 文本连接（原件图片/PDF还需声明视觉），本机及其他协议仍预留，不假装通用文本调用。旧本机显式绑定仍可读取但不能冒充执行。Core冻结模型配置修订、工作区、恢复代次和身份到现有逐次外发计划，材料、搜索目的地、费用仍由用户确认；配置变化、禁用、未绑定、错误实际模型均不发布成功，不能回退启动时旧模型；未配置过用户设置的旧工作区才保留旧 launch 检查器。现有校对、专业依据、用户最终判断与保存独立未改变。
- 全局语义检索使用设置的检索快速通道：用户主动搜索时读取当前模型配置，Core 固定工作区/恢复代次/修订、向量及重排各自身份，只调用已绑定且支持实际本机检索协议的模型。若无有效绑定、禁用、身份或设置变化，拒绝语义请求并保留普通文字检索；无自动重试或旧 Qwen 模型回退。未保存模型配置的旧工作区仍可显式使用原有分类重排入口，保存设置后禁止该旧路由。固定检索配置回执与实际排名分开，空结果不声称模型执行；查询时重新计算、无持久索引，保留既有索引迁移门禁。自建和云端向量/重排目前没有独立实际执行器，不随语言问答的云端能力宣称接通。
- 五种接入方式为标准 API Key 或官方 Token、官方账号授权、获准的订阅专用接口、本机及自建服务、官方允许程序调用的 CLI。账号、订阅和 CLI 须逐项确认官方许可和适配状态。登录与订阅不自动授予 API 或资料外发权限。
  设置在同一供应商表单提供五类入口。标准 API、本机及自建按协议配置。Windows 账号页提供 [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) 的用户发起登记、浏览器授权、模型目录和断开操作。实际资格由官方授权和返回范围决定。根据[预览限制](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)，当前不能保证硬输出上限，业务推理保持关闭。订阅和 CLI 仅展示接入条件。切换方式清空原有凭证草稿。
  - [OpenAI API 官方 CLI 与 SDK](https://developers.openai.com/api/docs/libraries) 是直接 API 访问；Codex 的 [Agent SDK 或应用服务](https://developers.openai.com/blog/codex-as-a-platform) 属独立工作流，不把其登录态或代理复用成任意模型 API。
  - [Gemini CLI 官方现行入口](https://geminicli.com/) 说明迁移与直连 API CLI；[条款](https://geminicli.com/docs/resources/tos-privacy/) 禁止第三方借用 Gemini CLI OAuth 后台凭证。只按公开允许的 API Key 或独立正式接口接入。
  - [Claude Platform OAuth](https://platform.claude.com/docs/en/manage-claude/oauth-apps/overview) 的产品登录与 [Linked billing](https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing) 是不同资格；后者要求正式产品配置、审核及用户组织具备 API 计费资格，单独订阅不等同接口授权。[Claude 平台 CLI 鉴权](https://platform.claude.com/docs/en/manage-claude/authentication) 也须按官方接口资格处理。当前没有真实账户联调证据。
  - 预留接口接入必须经过同一模型配置的用途与能力资格、工作区/恢复代次/版本冻结、独立权限与凭证存储、目的地和用量确认、取消及失败记录。不得引入第二套运行时选择、自动跨服务或付费。
- 已保存连接的目录读取、固定合成文本推理和取消分别经有限 Core 命令执行；检测仅核对保存版本与模型身份，不发送用户材料。目录读取成功不等于推理成功；固定合成文本通过也不等于任意业务能力已验收。未知费用须单次确认，不自动重试。
- Ollama 的回环服务可转发云模型。结构化供应商、旧本地答复（含课程模型）、检索与图像描述执行器在发送资料前，对原生 Ollama 与已知 Ollama 兼容端点检查当前模型的 `/api/tags` 元数据，拒绝已知云模型名、远端标记、缺失/不唯一的本地模型证据。此为特定协议校验，不是任意代理的离线证明；非标准端口上任意 OpenAI 兼容代理的真实推理位置仍不能据地址或合成回执证明；需要用户核对服务部署与授权。当前不将其宣称为离线验收，已知云模型名在非云端配置中拒绝执行。官方依据：[Ollama Quickstart](https://docs.ollama.com/quickstart)、[API 模型元数据](https://github.com/ollama/ollama/blob/main/docs/openapi.yaml)。
- [41 项连接预设](../../frontend/src/api/generated/model-connection-presets.ts)逐项列出部署建议、协议、基址、鉴权和官方链接，包含本机 8 项、自建 2 项、云端 31 项。Azure OpenAI、AWS Bedrock、Vertex AI 仅登记。预设不占用户配置额度。[原目录](../../config/model-providers/registry.json)保留 6 个供应商、10 个模型的预览基线，详见[数据来源与许可](../../config/model-providers/NOTICE.md)。
- 在本机自行准备服务与权重，或填写获准的服务基址。按服务选择协议，读取可见模型目录或填写准确的部署 ID，保存连接与用途。云端须核对 HTTPS 目标、费用和本次授权，更换目标后重新绑定凭证。不得自动改投其他服务。
- 配置保存、目录可读、推理成功和具体业务通过分开记录。连接失败先核对服务、端口和版本路径，再查鉴权、区域、额度与模型是否仍可用。对话成功无法证明向量、重排、语音或多模态可用。下列历史试验不构成当前接入或交付要求。

## 2026-10-18 本机试验环境

当时使用 **LM Studio**，OpenAI 兼容地址 `http://127.0.0.1:1234/v1`。
当前实测引擎是 `llama.cpp-win-x86_64-nvidia-cuda12-avx2@2.60.0`，
识别 RTX 5060 8GB、i5-14600KF、约 64GB RAM。这里的 LLM 是语言模型；
在已核的项目配置、脚本、当前记录及模型库登记内没有 vLLM 部署证据。
不将 vLLM、Ollama、LM Studio 和 LM Studio 内部 llama.cpp 混写成同一运行时。

27B 权重确实存在，LM Studio 当前实例读回绑定其模型库路径。
原 MTP 方案曾经完成临时实测，但没有形成受版本管理的加载入口，测试后实例被卸载；
因此后续只查询下载库存，不能知道历史参数有没有在新加载中生效。
10/13 历史结果保留于 [MTP 配对收据](../history/repository-consolidation-20261019/current/receipts/AAOS-27B-MATCHED-MTP-20261013.json)。

本轮已将参数写入 [`config/model-profiles/lm-studio.json`](../../config/model-profiles/lm-studio.json)，
由 [`scripts/runtime/lm_studio_profile.mjs`](../../scripts/runtime/lm_studio_profile.mjs) 显式加载和读回。
`deep-mtp` 为 27B、40% GPU 卸载、严格显存上限、2048 context、单并发、Flash Attention、
CPU KV cache、MTP 草稿 1–2 token。它是现有机器的有界配置，不能无限吞入完整长文档。

```powershell
node scripts/runtime/lm_studio_profile.mjs inspect
node scripts/runtime/lm_studio_profile.mjs load deep-mtp
node scripts/runtime/lm_studio_profile.mjs smoke deep-mtp
```

本轮工具依赖固定为官方 `@lmstudio/sdk@2.0.0`，已安装在忽略目录
`.project-local/tools/lm-studio-sdk/`，保留本地 lockfile；不增加前端依赖。
官方 npm integrity 登记于 profile。恢复工具环境时使用官方 registry、项目缓存与 `--ignore-scripts`，
不全局安装、不修改 PATH、provider/auth/endpoint 或 LM Studio per-model defaults。
默认模型和已有模型用途配置保持其原值；深度任务显式选择加载实例 `aaos-deep-27b-mtp`。

加载入口发现另一 LLM 已驻留会拒绝替换；相同标识绑定不同模型、不同有效参数也拒绝。
不会静默卸载别的软件所用模型。成功实例空闲 1800 秒自动释放；不是开机服务或后台常驻承诺。
重新运行加载入口可恢复。回退为等待实例 TTL 释放并撤下项目配置；不删除权重、既有模型配置或用户数据。

本轮实际结果见 [当前运行回执](../history/repository-consolidation-20261019/current/receipts/AAOS-LOCAL-LLM-20261018.json)：
SDK 合成短测完成、MTP 26 accepted / 6 rejected，约 4.77 token/s；
当前正式 Python worker 使用同一实例完成回答，30.07 秒、73 output tokens、stop、未截断、最终来源 content。
这些是 **REAL 本地合成材料**，不是完整 Core/宿主/安装版学习旅程、稳定速度或独立准确性结论。

随后再次现场读取 `/api/v1/models`：27B 实例 `aaos-deep-27b-mtp` 仍驻留，
MTP、Flash Attention 和 2048 context 有效；4B 在库存中但未驻留。只读快照位于
`.project-local/runs/be268a2d33/continuation-runtime-investigation/live-model-readback-1756.json`，
驻留及剩余 TTL 只对该快照时间成立。`/v1/models` 包含未加载库存，不能单凭它判断驻留。
当时 worker 无显式选择时默认 `qwen3.5-4b`；27B 加载成功不等于产品保存的所有用途绑定已改成27B。
产品用途绑定仍需通过正式 Core 配置接口独立读回；`config/models.yaml` 的占位值也不构成该读回证据。
源码核对：正式配置保存在当前 workspace 的 SQLite `workspace_meta`，键
`product_model_configuration_v1`。无保存记录时返回 revision 0、空 profiles/bindings，
不会从 LM Studio 下载库存自动生成绑定。首次保存后，缺失用途绑定会阻断请求。
回答、复测、材料问答和小栖会话均已接入 FAST/DEEP 选择；预览时解析一次并冻结用途、通道、配置版本和目的地。
revision 0 仅保留 FAST 兼容执行；未配置的 DEEP 阻止执行，不静默使用默认 4B。
设置中的“补齐 LM Studio FAST/DEEP 配置”读取本地目录后只补缺失草稿，覆盖上述四用途的八项绑定；
已有配置、绑定与 embedding 不变，仍须显式保存并通过 Core CAS 校验。
27B 服务实例 ID 必须在 OpenAI 兼容目录中存在，原始权重库存名称不能替代 MTP 实例 ID。
保存配置不加载模型；正式用户 workspace 的实际已保存绑定仍 UNVERIFIED。
本轮候选原生配置保存与冷重开已通过合成配置验证，并非正式 workspace 绑定或真实模型闭环验收。
具体源码绑定、测试与失败保留见[用途通道与候选更新回执](../history/repository-consolidation-20261019/current/receipts/AAOS-MODEL-LANES-20261018.json)。
表单中的 document_check/embedding 枚举不代表相应执行链已全部接通；不能把库存或加载状态写成六用途验收。

官方加载与推测解码说明：[lms load](https://lmstudio.ai/docs/cli/local-models/load)、
[Speculative Decoding](https://lmstudio.ai/docs/app/advanced/speculative-decoding)。
通用说明不替代本机有效参数和非零接受 token 的实际观测。

## 2026-10-22 历史候选 FAST 实测补充

项目显式加载配置现含fast-local：qwen3.5-4b／aaos-fast-4b，4096上下文、单并发、GPU ratio1、strict VRAM cap、KV留CPU、flashAttention开、draft关闭、TTL1800。使用既有@lmstudio/sdk2.0.0和scripts/runtime/lm_studio_profile.mjs load fast-local；不改LM Studio全局默认或deep-mtp，不替换其他驻留LLM。4.64秒加载及有效参数读回通过，既有加载围栏4项测试通过。

同document-tags-portable-03候选在独立验证库完成真实公开摘要v1与人工范围补充v2两次最终content答案（worker71.17／42.4秒，stop、未截断），原请求重读及Core重启保持。具体失败／恢复／版本／来源／目的地／hash证据由唯一执行记录最新节和.project-local/artifacts/drift-audit-20261021/local-fast-current-candidate-chain.json导航。此处不是安装态、deep／cloud、独立质量或完整闭环验收；产品用途绑定仅保存于独立验证库，未覆盖用户工作区。
