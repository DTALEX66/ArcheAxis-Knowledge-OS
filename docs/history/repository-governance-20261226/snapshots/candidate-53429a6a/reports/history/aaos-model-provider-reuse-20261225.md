# 模型接入：成熟开源复用与官方协议选型（2026-12-25）

状态：SOURCE_RESEARCH；已核公开源码、固定提交和许可证，未安装、未迁移、未调用外部模型。仅是 SUP-045 §40.6 实施原则的工程研究证据，不是运行权限、模型资格或第二执行账本。星环仓库根 LICENSE 为 MIT。用户明确要求可复制、可迁移、可复刻的成熟开源优先，最后缺口才自研。

## 1. 正式实现的实际差距（基线 6f32dc8b；DSH f066be4d 对模型配置相关文件无差异）

- `frontend/src/components/ModelConfigurationPanel.tsx`、`runtime/modelConnection.ts`、`src-tauri/src/model_inventory.rs`：本地 LM Studio/OpenAI 兼容 `/v1/models` 与 Ollama `/api/tags`；限制本机数字地址、超时、容量及重定向，目录返回 UNKNOWN/NOT_EXECUTED，不代表推理。
- `packages/contracts/v2/model-configuration.schema.json` 与 `crates/archeaxis-api/src/runtime/model_configuration.rs`：现有六用途、快/深档位、32配置上限、revision、workspace、restore epoch、唯一 Core 写者，继续复用。
- `services/python-workers/machine/lmstudio_structured.mjs` 已实际使用官方 `@lmstudio/sdk` 2.0.0（明确已加载实例、结构化结果、取消）；不为统一而替换正常通道。普通本地 OpenAI/Ollama 及云逐次授权材料问答使用 HTTP buffered；不是统一 SSE 支持。云真实供应商资格未独验。
- 回答、复测、材料问答、陪伴已有绑定消费；文档核验仍独立启动配置，semantic_ranking.py 固定 embedding/reranker，需修复设置与实际执行错位。当前语音独立本地 Kokoro；真实凭据经 Windows Credential Manager 引用，不允许前端持密钥。尚欠供应商与模型关系、能力元数据、认证/目录/已加载/用途推理分类、凭据生命周期、原生 Claude/Gemini 及统一语音角色配置。

## 2. 精确复用：首选官方成熟模块而非整应用

[Cherry Studio v2.2.11](https://github.com/CherryHQ/cherry-studio/releases/tag/v2.2.11)，稳定版本，固定提交 `6db105e3e575aae1e969d04e8d0c827e26f1f48a`。整应用 AGPL-3.0，独立 `provider-registry` 0.11.3、`ai-core` 2.6.6、`ai-sdk-provider` 0.1.16 明确 MIT 各自 LICENSE blob `b2f4df218c7b30f3e5fbe5b4905174c1feee6ce6`。CherryIN 专属聚合不接默认通道。优先 [固定 provider-registry](https://github.com/CherryHQ/cherry-studio/tree/6db105e3e575aae1e969d04e8d0c827e26f1f48a/packages/provider-registry)，低依赖离线目录。以源、授权、版本固定提取；核传递依赖、第三方目录条款、独立素材权利。npm 历史发布可查，当前精确版本 tar/SRI 尚未独验，不能冒称已安装。

| 相对路径 | Git blob |
|---|---|
| data/providers.json | b8c915daf96917b7480865d4117818d0886b8b4e |
| data/models.json | f857e8fffc07a6afab8e92fb6155e2b726334eec |
| data/provider-models.json | 00ce1b9d6223aebdc7cf9696db2b920c500e1e69 |
| src/registry.ts | e8115c09af06df1f33a4c64457c935891b5819a3 |
| src/registry-loader.ts | 38e8efba4c4587498ec835081660bba830f28f7f |
| src/schemas/provider.ts | c6c64189bbb0d015dba3d023efc5aa8d91d54131 |
| src/schemas/model.ts | 9ff0cce146caf46914b7a1f1b2966cdfe364bc09 |

可复用 provider/model 多对多、能力、参数、价格、用户覆盖，作为离线只读快照；目录不得自动启用模型、换端点、授权或宣称真实价格，真实用户配置由既有 Core 管理。独立 MIT UI 包仍有 React19/Tailwind4 peer 与 alpha 状态，现有 React18 不整包引入；成熟 SearchInput/EntitySelector/Field/Badge/Alert 可以在精确 MIT 文件及依赖核查后小粒度适配，优先现有 Radix、AaosField/Select/Dialog/EmptyState。AGPL 完整 ProviderSettings 界面仅合法行为参考，不复制受限源码/品牌。

同源补充 [Models.dev](https://github.com/anomalyco/models.dev) MIT，提交 ae2ff9170898bd66022363ffad8eb9ffb286c2ff，许可证 blob 9ef000844a07a1a97ff56b74e4cd9af12776a7a6，experimental `packages/core/src/schema-v2.ts` blob 775b86e8b28af9b0bddf9484eafca64f244cfead。Cherry 已参考同目录，不建立第二主目录；单独核图标、第三方基准和模型权重权利。

## 3. 请求传输：官方 SDK 优先，保现有安全合同

下列是核源候选，不是安装资格。依赖、Python版本、API合同、重试、取消、成本及网络安全须在实际 worker 中验证后选定稳定 pin。OpenAI 兼容 API 是广泛采用的接口，不是能够替代各原生协议的统一官方规范。

| SDK | 核源版本与许可证 | 固定提交 |
|---|---|---|
| [OpenAI Python](https://github.com/openai/openai-python/releases/tag/v3.76.1) | 3.76.1 Apache-2.0 | 81c165b9793f72bc6d5f1d55ba318b2adde8a27f |
| [Anthropic Python](https://github.com/anthropics/anthropic-sdk-python/releases/tag/v2.25.0) | 2.25.0 Apache-2.0 | d95e7cfb36b3e0096bb969283ec6e069e849c8b1 |
| [Google GenAI](https://github.com/googleapis/python-genai/releases/tag/v3.12.0) | 3.12.0 Apache-2.0 | fbf8b6b61fd370863164474307e48c71bcbc0962 |
| [Ollama Python](https://github.com/ollama/ollama-python/releases/tag/v0.6.5) | 0.6.5 MIT | e49895cccdcb4d97550563519482d78baadf2cbc |
| [LM Studio Python](https://github.com/lmstudio-ai/lmstudio-python/releases/tag/1.5.0) | 1.5.0 MIT | ae837ac5a55d6364a4c106e362939b1404f9c21d |

官方协议：[OpenAI](https://developers.openai.com/api/reference/overview)、[Anthropic](https://platform.claude.com/docs/en/api/overview)、[Gemini models API](https://ai.google.dev/api/models)、[Ollama](https://docs.ollama.com/api/openai-models)、[LM Studio](https://lmstudio.ai/docs/developer/openai-compat)。内部沿现有 [OpenAPI](https://spec.openapis.org/oas/)/JSON Schema 契约；[MCP](https://modelcontextprotocol.io/specification) 是工具/上下文连接协议，不冒作模型请求或权限。

有条件备选：[Vercel AI SDK 6.0.353](https://github.com/vercel/ai/releases/tag/ai%406.0.353)，Apache-2.0，a4c2b15d705215df84d0c8c480cc236a37a5d383；7.1.20 f4c3032cce263d949347549d5e4d0404d63e91c5 不混主版本。仅明确 Node sidecar 相比已有 Python worker 闭包更低负担且可证实才用，显式 provider，禁默认 Gateway/前端密钥。

[LiteLLM v1.115.1](https://github.com/BerriAI/litellm/releases/tag/v1.115.1) e52bd401869cea105660e70d5232ea2a9219e33a，MIT 不含 enterprise；协议转换可对照 litellm/llms/anthropic/chat/transformation.py、openai/chat/gpt_transformation.py、gemini/chat/transformation.py、ollama/completion/handler.py。全库耦合较重且 [官方供应链事故](https://docs.litellm.ai/blog/security-incident-oct-21-2026) 与 [安全公告](https://github.com/BerriAI/litellm/security/advisories) 需具体版本审核。暂不装代理/enterprise/自动跨厂商回退；不是所有版本均不安全的结论。Pydantic AI [v2.84.0](https://github.com/pydantic/pydantic-ai/releases/tag/v2.84.0) MIT 8876392c1b3e1273c4b419e5977ad89dcd98826d，slim 可按需 SDK；其 [URL 凭据相关安全公告](https://github.com/pydantic/pydantic-ai/security/advisories/GHSA-hhg5-78fg-8wp7) 强化固定来源白名单必要性，暂作为备选。避免同时引三套框架。

[Open WebUI v0.14.3](https://github.com/open-webui/open-webui/releases/tag/v0.14.3) dd63cdd5ee1124ca10ac73bdea8fae7744dc5be5 许可去除品牌受限；[LobeHub v2.3.11](https://github.com/lobehub/lobehub/releases/tag/v2.3.11) 68e251a273367b66c8de6479949b3c544a7a7c5e 商业衍生分发许可受限。二者只参考操作流程，不整站搬运或混入第二账号、库及品牌体系。

## 4. 语音与角色

保现有本地 Kokoro 音频。ASR 后续候选 [whisper.cpp v1.9.6](https://github.com/ggml-org/whisper.cpp/releases/tag/v1.9.6) MIT 96ec4d9823e9d0211944172da35f9f29134af990；[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) Apache-2.0，已核稳定历史 v1.13.4 142807252687d81b40d6315f23470a1512a00de3，latest 指 nightly，不直接采用。软件代码许可不自动覆盖模型权重、语音、图标、数据与角色资产。文本、视觉、嵌入/重排、ASR、TTS 与角色呈现独立资格，不建重复语音平台。

## 5. 现行任务接缝与验收（归已有SUP-045，不新增队列）

DSH：先真实核文档核验/embedding绑定与worker执行一致，单一 Provider/Model/Capability/Binding/Qualification 类型合同及旧配置无损迁移；复用目录及官方 SDK/现有适配器。端点/用途/工作区/凭据 scope 和轮换、取消、拒绝、逐次外发/API费用授权；限制默认SDK重试、代理、重定向、环境变量自动取密钥；不隐式换供应商，不把流式片段当最终采纳。先合成真实协议，再本机与明确授权外部资格测试。供应链锁定、许可、来源、原件及恢复证据写现有账本。

DOT/MUSE：现有P19“模型与匹配”同一窗格和Sideglass/经典扁平；连接→目录/模型→六用途快/深匹配→明确测试与诊断，按需展开凭据、参数；成熟控件与共享 tokens，避免默认长表单；P20不新增模型导航，按原件版本历史事实显示已存在回执。前端只消费Core；已登记、可发现、认证、已载、明确用途生成已验、未执行、未知/不可用分类，未支持/无授权不得写绿。保旧版本、控制焦点、键盘/错误与恢复，按真后端DTO接入，合成Chrome不冒原生。整个项目各类新能力沿 §40.6，合法复用/迁移优先，无法复用的必要差距才最小自研。
