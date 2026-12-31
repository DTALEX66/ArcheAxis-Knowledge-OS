# Model provider registry — vendored source notice

This directory tracks a **read-only, offline catalog** used by the AAOS Core purpose
resolver. It does not enable a model, authorize an outbound call, store a credential or
claim that any model was invoked. It declares no real-time price and makes no billing or
cost promise, contains no personal credentials or keys, and issues no requests.

## What the raw upstream files contain, and what the snapshot drops

The unmodified vendored upstream files under `upstream/` are a snapshot of a public
catalog and contain **historical public catalog data**, including **historical public
price fields** (`data/models.json` → `pricing` with `perMillionTokens` amounts) and
**endpoint/documentation URLs** (`data/providers.json` → `endpointConfigs` `baseUrl`,
`metadata.website` docs/billing/model links). Those raw files are kept only so the
curated snapshot can be recomputed and audited; they are never loaded at runtime.

The generated runtime snapshot `registry.json` **drops** all price fields, endpoint
fields and documentation-URL fields — the curated selection does not copy them. The
snapshot has no price, credential, endpoint or account data, and its
`policy.real_prices` flag is `false`. Historical prices in the raw files are not a
real-time price: there is no price, billing or cost claim in the snapshot, the
resolver output or this notice. The `metadata.website.apiKey` entries in the raw
upstream provider catalog are public console/documentation URLs, not API keys; no
personal credential or secret is vendored here.

## Vendored upstream (MIT)

- Project: [CherryHQ/cherry-studio](https://github.com/CherryHQ/cherry-studio), tag `v2.2.11`
- Fixed commit: `6db105e3e575aae1e969d04e8d0c827e26f1f48a`
- Package: `@cherrystudio/provider-registry` `0.11.3` (`packages/provider-registry`)
- License: MIT, blob `b2f4df218c7b30f3e5fbe5b4905174c1feee6ce6`
  (vendored byte-for-byte as `LICENSE`, SHA-256
  `7f87440f001716646259295ac197ef608a541a8eb099c26e4e159a2f95080438`).

Only the standalone provider-registry package is used. The full Cherry Studio application
is AGPL-3.0 and is **not** copied, linked or redistributed here. No Cherry Studio UI,
branding, icons or third-party model weights are included.

`LICENSE` is vendored separately as `catalog.license_file` and is **not** counted as an
upstream source component. The eight real **upstream source paths** are:

| Upstream path | Git blob (SHA-1) | SHA-256 |
| --- | --- | --- |
| `package.json` | `eba871110ac1ffae0e8816ecc49d6c37080b6156` | `bb8e9e4322966be4260da1bccbf108159c9972430282cfab58e14562eeb4ce58` |
| `data/providers.json` | `b8c915daf96917b7480865d4117818d0886b8b4e` | `1e0a0851baf4a192063427ad878ebce8a66e906735ad9448cd22ed1fc2cb6218` |
| `data/models.json` | `f857e8fffc07a6afab8e92fb6155e2b726334eec` | `3228ffc661a50fdc0336d7cab1615beb406cf25fc258bad3f190456bfe292938` |
| `data/provider-models.json` | `00ce1b9d6223aebdc7cf9696db2b920c500e1e69` | `922e0a605c2d02d8dc02d79ffe7780e1186675bfb391104d989d7000ea8bf4a4` |
| `src/registry.ts` | `e8115c09af06df1f33a4c64457c935891b5819a3` | `f6b2278d8f500628c26c7663bd7e187fb6efdee1b3c05167e7fc0ac875f85c48` |
| `src/registry-loader.ts` | `38e8efba4c4587498ec835081660bba830f28f7f` | `4554a20c3d2ee016de942cc5e3a9f637628e31e831f447eac0fec54ad5a6a78a` |
| `src/schemas/provider.ts` | `c6c64189bbb0d015dba3d023efc5aa8d91d54131` | `5165428f4211f6bf112a0c55269ad6bb443f596ee28062d82c31852d244b4d0f` |
| `src/schemas/model.ts` | `9ff0cce146caf46914b7a1f1b2966cdfe364bc09` | `fd05d529a3829273fce8b61b30aa57e5f807f5211ae12d3e763e6e51add8b447` |

## The ninth vendored source component: a local duplicate

The root `providers.json` is **not** a ninth upstream path. It is a local byte-identical
copy of `data/providers.json` (same Git blob
`b8c915daf96917b7480865d4117818d0886b8b4e`, same SHA-256
`1e0a0851baf4a192063427ad878ebce8a66e906735ad9448cd22ed1fc2cb6218`), kept under
`upstream/providers.json` only for path compatibility. It is registered separately as
`registry.json` → `catalog.local_duplicates[0]` with
`local_duplicate_of: "data/providers.json"`; it is never counted in `source_files`, never
carries a distinct blob, and the loader refuses a duplicate that points at a missing source,
forges a new blob/SHA-256, or is moved into `source_files`. So the vendored tree holds
**8 real upstream source files + 1 local duplicate (the "9th") = 9 files under `upstream/`**,
plus the separately vendored `LICENSE` (10 files in `config/model-providers/`).

The exact list with `vendored_as` paths is repeated in `registry.json` →
`catalog.source_files` (8 entries) and `catalog.local_duplicates` (1 entry). The pinned
blobs above match `reports/history/aaos-model-provider-reuse-20261225.md` §2.

## Provenance links are not credentials

The official repository, documentation and SDK links in this notice and in `registry.json`
are **provenance only**. They are not API keys or credentials and do not authorize any call.
The registry contains no keys, tokens, account data, endpoints or credentials, and granting
a link never grants egress. Any outbound model call still needs the existing per-call owner
authorization and a separately bound credential managed outside this catalog.

Historical research material and the raw upstream JSON may mention prices or plan tiers.
That is **historical research / historical public catalog information, not a real-time
price**: the generated registry drops all price, endpoint and documentation-URL fields
(`policy.real_prices: false`) and makes no real-time price, billing or cost promise.

## Generated snapshot

`registry.json` and `packages/contracts/generated/model-provider-contract.ts` are
**generated** by `scripts/contracts/generate_model_provider_contract.py` from the vendored
upstream files, `packages/contracts/v1/model-provider.schema.json`, and the curated
selection constants in that script. Re-run the script (or `--check`) to recompute them;
the generator verifies each upstream Git blob and SHA-256 before writing, and asserts the
local duplicate is byte-identical to `data/providers.json`.

The snapshot carries only the selected providers (`openai`, `anthropic`, `gemini`,
`ollama`, `lmstudio`, plus the existing local `local-kokoro` voice channel), selected
models and metadata needed for capability/licence checks. Upstream pricing fields,
credentials, endpoints and account data are **not** copied into the snapshot. The full
upstream data files (including the historical public catalog price fields and
endpoint/documentation URLs noted above) stay under `upstream/` so the snapshot can be
recomputed, not to be loaded at runtime.

## Official SDK pins (metadata only)

The official SDK versions and licenses below are taken from the fixed upstream releases
recorded in `reports/history/aaos-model-provider-reuse-20261225.md` §3. They are
**catalog metadata**, not an installation or qualification claim.

| Provider | SDK pin | License | Upstream commit | Installed in this slice |
| --- | --- | --- | --- | --- |
| OpenAI | `openai` Python `3.76.1` | Apache-2.0 | `81c165b9793f72bc6d5f1d55ba318b2adde8a27f` | no (CI venv has a different `openai` 2.45.0; not used) |
| Anthropic | `anthropic` Python `2.25.0` | Apache-2.0 | `d95e7cfb36b3e0096bb969283ec6e069e849c8b1` | no |
| Google | `google-genai` Python `3.12.0` | Apache-2.0 | `fbf8b6b61fd370863164474307e48c71bcbc0962` | no |
| Ollama | `ollama` Python `0.6.5` | MIT | `e49895cccdcb4d97550563519482d78baadf2cbc` | no |
| LM Studio (existing worker channel) | `@lmstudio/sdk` Node `2.0.0` | MIT | `n/a` (existing repo pin) | no package at the ignored install path in this checkout; existing `services/python-workers/machine/lmstudio_structured.mjs` pin retained, not invoked |
| Local speech | none (existing Kokoro channel in `src-tauri/src/xiaoqi_voice.rs`) | `LicenseRef-AAOS-Local-Channel` | n/a | existing local channel; not invoked by this resolver |

SDK licence texts are not vendored in this slice: the table above and the upstream commit
are the evidence. This is recorded as `license_evidence` in `sdk_pins`; a missing or
unknown SPDX value is rejected by the loader. **No pinned SDK package is confirmed installed
in this checkout** (the existing LM Studio worker's ignored `.project-local/tools/lm-studio-sdk/`
directory is absent, and the CI venv only carries an unrelated `openai` 2.45.0 that is not the
pinned 3.76.1 and is not imported), so every `installed` flag in the snapshot is `false`.
The existing `@lmstudio/sdk` 2.0.0 pin in `config/model-profiles/lm-studio.json` is retained
unchanged. Real calls were **not** made; cloud
provider service terms, credentials and per-call authorization remain unverified and
un-granted.

## Boundary of this slice (R4/R4.1)

- Resolver output is a **plan**, not an execution result. `execution.invoked` is always
  `false`, `execution.real_calls` is always `0`, and `execution.state` is `NOT_WIRED` or
  `EXISTING_CHANNEL_NOT_WIRED`. `authorization` is always `NOT_GRANTED`.
- `readiness` makes the four states explicit without changing those fields:
  `classification` names `REGISTERED`, `SDK_NOT_INSTALLED` (or `SDK_NOT_APPLICABLE` for the
  existing Kokoro channel with no external SDK), `NOT_WIRED` or
  `EXISTING_CHANNEL_NOT_WIRED`, and `NOT_GRANTED`; `wired` is always `false`.
- `embedding`: the actual index identity is fixed by
  `crates/archeaxis-api/src/runtime/semantic.rs` (`text-embedding-qwen3-embedding-0.6b`)
  and the semantic worker `services/python-workers/search/semantic_ranking.py`
  (`BASE = "http://127.0.0.1:1234"`, `POST /v1/embeddings`): there is no independent
  persistent vector index and ranking happens at query time against that fixed embedding
  identity on the local LM Studio OpenAI-compatible endpoint. The primary embedding
  model **and every fallback candidate** must be the fixed model on the fixed provider
  (`lmstudio`, v1 protocol `openai`); a cross-identity or same-named model on another
  provider/protocol (e.g. `ollama`) is refused with `409 NEEDS_INDEX_REBUILD` even when
  no v1 binding exists. Any existing v1 `model-configuration` embedding binding (in
  either lane) that does not carry that complete fixed identity is also
  `409 NEEDS_INDEX_REBUILD`, and the old binding is never rewritten.
- Without a v1 embedding binding the resolver does **not** claim the existing index is
  preserved: `embedding_identity` reports `preserved: false`,
  `existing_model_id: null`, `state: "NO_EXISTING_BINDING"`,
  `migration: "NOT_PERFORMED"`, `identity_basis: "NO_V1_BINDING"` and `index_model_id:
  "text-embedding-qwen3-embedding-0.6b"`. With **every** existing v1 embedding binding
  carrying the complete fixed binding identity (model, `lmstudio` provider, v1 protocol
  `openai`, endpoint `http://127.0.0.1:1234/v1`, no bound credential) it reports
  `preserved: true`, `state: "PRESERVED"`, `migration: "NOT_REQUIRED"`,
  `identity_basis: "FULL_V1_IDENTITY_MATCH"`. A same-named model with another protocol,
  endpoint (cloud HTTPS, another loopback port/path or host), another provider or a bound
  credential is **not** proven to be the fixed index: it is refused with
  `409 NEEDS_INDEX_REBUILD`. `index_persisted` is always `false`; `dimension` is
  `"UNKNOWN"` and `model_version` is `"UNVERIFIED"` (neither is persisted or invented).
  This is plan-only information: no persistent vector index exists, and no index
  migration or rebuild is performed or authorized here (`migration: "NOT_REQUIRED"` for a
  proven full identity does not claim any migration).
- `legacy_configuration` is the read-only first step of gradual unification. It reads the
  existing v1 `model-configuration` only (no new table or second configuration store) and
  reports whether a binding exists for the purpose/lane, its `profile_id`, whether a
  credential is bound (boolean only; never `credential_ref`, endpoint or key), safe
  protocol/model match booleans, the configuration revision, and the known permission gate
  read through `capability_settings::is_enabled` (`answer` → `machine.answer`, `embedding`
  → `search.semantic`; every other purpose is `NO_KNOWN_GATE`). A failed configuration read
  is `503 MODEL_CONFIGURATION_UNAVAILABLE`; a failed known-gate read is
  `503 MODEL_CAPABILITY_GATE_UNAVAILABLE`; both fail closed without echo of stored content.
  It does not wire execution: `document_check`, `embedding` and `speech` retain their
  existing independent worker/channel and are `NOT_WIRED`/`EXISTING_CHANNEL_NOT_WIRED`.
- **R4.1 P19 read-only zero-write:** the resolver reads the existing v1 configuration
  through the real read-only path (`config::read_only`), not the initializing `read`
  path. On a fresh database with no `ui_workspace_identity_v1` row it fails closed with
  `503 MODEL_CONFIGURATION_UNAVAILABLE` and writes **nothing**: no workspace identity,
  config, capability, job, attempt, review or knowledge row is created. `GET
  /api/v1/model-providers` does not read SQLite at all and writes nothing. After the
  existing v1 `GET /api/v1/model-configuration` initializes the workspace (that v1 route
  keeps its old active-initialization behavior), `GET`/`PUT` model configuration and
  `resolve` read/write only what they already did; successful `resolve`, unknown-model
  refusals, invalid requests and failed permission-gate reads perform zero SQL writes.
- `document_check`: the standalone `services/python-workers/machine/document_check.py`
  configuration is not rewired; the resolver only names a candidate route (`NOT_WIRED`).
- `speech`: the existing local Kokoro voice stays the only channel; it is registered as
  `local-kokoro` with no external SDK and `EXISTING_CHANNEL_NOT_WIRED`.
- Defaults produce exactly one primary provider; no implicit cross-provider fallback.
  Fallback candidates exist only in an explicitly requested `fallback_mode: "explicit"`
  chain and are never attempted by this resolver (`fallback.attempted` is always empty).
- `ResolveRequest` is strict: unknown fields, wrong types, invalid enums, ModelId values
  outside `^[a-z0-9][a-z0-9-]*/[A-Za-z0-9][A-Za-z0-9._-]*$` or longer than 160 characters,
  and more than eight fallback items are refused with `422 MODEL_RESOLVE_REQUEST_INVALID`
  (mapped from both the JSON layer and the domain boundary). Shared boundary fixtures live
  in `config/model-providers/test-fixtures/resolve-boundary-cases.json`.

Source research: `reports/history/aaos-model-provider-reuse-20261225.md`.

## 设置中的连接预设（2026-12-30）

同一生成器以已锁定的 MIT 数据 `upstream/data/providers.json` 和厂商公开接口说明生成
`frontend/src/api/generated/model-connection-presets.ts`。每项的 `source` 指向官方使用说明。
预设仅为配置草稿提供协议、地址和认证方式提示，不创建配置、占用用户额度、分配模型或发出请求。
模型、权重和服务由用户管理。实际可配置范围以当前配置合同为准，调用还须经过对应适配器、
凭证、逐次授权和结果核验。没有通过预设执行过供应商联调。

本次核对还使用了以下公开来源。未导入其 SDK、网关框架、模型数据集、价目表或企业版代码。

- [Cherry Studio 独立 provider-registry 0.11.3](https://github.com/CherryHQ/cherry-studio/tree/6db105e3e575aae1e969d04e8d0c827e26f1f48a/packages/provider-registry)
  的原始 blob 与 MIT 许可沿用上述固定记录。商用平台、模型和权重各有独立许可。
- [Models.dev 的 MIT 许可](https://github.com/anomalyco/models.dev/blob/648a958c3eabfc5c1008d9031132a771f41e0f0d/LICENSE)
  对应 Copyright (c) 2025 models.dev。仅对照该提交的
  [阿里云](https://github.com/anomalyco/models.dev/blob/648a958c3eabfc5c1008d9031132a771f41e0f0d/providers/alibaba-cn/provider.toml)、
  [Cohere](https://github.com/anomalyco/models.dev/blob/648a958c3eabfc5c1008d9031132a771f41e0f0d/providers/cohere/provider.toml) 和
  [DeepInfra](https://github.com/anomalyco/models.dev/blob/648a958c3eabfc5c1008d9031132a771f41e0f0d/providers/deepinfra/provider.toml)
  接口事实。最终地址复核厂商文档，离线生成不依赖在线数据。
- [LiteLLM 官方适配矩阵](https://docs.litellm.ai/docs/providers/)用于区分协议与部署差异。
  [参考版本许可](https://github.com/BerriAI/litellm/blob/24c63107ad2d87a10011f553bc4a6737708a058c/LICENSE)
  将核心 MIT 与企业版分开。第三方适配范围不能推断 AAOS 已接入。

百炼按中国北京公共地址举例并提示切换业务空间，腾讯混元按 TokenHub 接口，MiniMax
采用国内文档地址。Docker Model Runner 使用官方 Ollama 兼容路径，需用户在主机启用 TCP。
Azure OpenAI、AWS Bedrock、Vertex AI 暂仅说明部署身份或认证要求。自建服务地址由用户显式填写。
原有 `registry.json` 和解析器保留六个候选提供方、十个候选模型和七种用途的只读预览合同。
