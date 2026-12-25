# Model provider registry — vendored source notice

This directory tracks a **read-only, offline catalog** used by the AAOS Core purpose
resolver. It does not enable a model, authorize an outbound call, store a credential or
claim that any model was invoked. No prices are vendored or claimed.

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

| Upstream path | Git blob (SHA-1) | SHA-256 |
| --- | --- | --- |
| `LICENSE` | `b2f4df218c7b30f3e5fbe5b4905174c1feee6ce6` | `7f87440f001716646259295ac197ef608a541a8eb099c26e4e159a2f95080438` |
| `package.json` | `eba871110ac1ffae0e8816ecc49d6c37080b6156` | `bb8e9e4322966be4260da1bccbf108159c9972430282cfab58e14562eeb4ce58` |
| `providers.json` | `b8c915daf96917b7480865d4117818d0886b8b4e` | `1e0a0851baf4a192063427ad878ebce8a66e906735ad9448cd22ed1fc2cb6218` |
| `data/providers.json` | `b8c915daf96917b7480865d4117818d0886b8b4e` | `1e0a0851baf4a192063427ad878ebce8a66e906735ad9448cd22ed1fc2cb6218` |
| `data/models.json` | `f857e8fffc07a6afab8e92fb6155e2b726334eec` | `3228ffc661a50fdc0336d7cab1615beb406cf25fc258bad3f190456bfe292938` |
| `data/provider-models.json` | `00ce1b9d6223aebdc7cf9696db2b920c500e1e69` | `922e0a605c2d02d8dc02d79ffe7780e1186675bfb391104d989d7000ea8bf4a4` |
| `src/registry.ts` | `e8115c09af06df1f33a4c64457c935891b5819a3` | `f6b2278d8f500628c26c7663bd7e187fb6efdee1b3c05167e7fc0ac875f85c48` |
| `src/registry-loader.ts` | `38e8efba4c4587498ec835081660bba830f28f7f` | `4554a20c3d2ee016de942cc5e3a9f637628e31e831f447eac0fec54ad5a6a78a` |
| `src/schemas/provider.ts` | `c6c64189bbb0d015dba3d023efc5aa8d91d54131` | `5165428f4211f6bf112a0c55269ad6bb443f596ee28062d82c31852d244b4d0f` |
| `src/schemas/model.ts` | `9ff0cce146caf46914b7a1f1b2966cdfe364bc09` | `fd05d529a3829273fce8b61b30aa57e5f807f5211ae12d3e763e6e51add8b447` |

The exact list with `vendored_as` paths is repeated in `registry.json` →
`catalog.source_files`. The pinned blobs above match
`reports/history/aaos-model-provider-reuse-20261225.md` §2.

## Generated snapshot

`registry.json` and `packages/contracts/generated/model-provider-contract.ts` are
**generated** by `scripts/contracts/generate_model_provider_contract.py` from the vendored
upstream files, `packages/contracts/v1/model-provider.schema.json`, and the curated
selection constants in that script. Re-run the script (or `--check`) to recompute them;
the generator verifies each upstream Git blob and SHA-256 before writing.

The snapshot carries only the selected providers (`openai`, `anthropic`, `gemini`,
`ollama`, `lmstudio`, plus the existing local `local-kokoro` voice channel), selected
models and metadata needed for capability/licence checks. Upstream pricing fields,
credentials, endpoints and account data are **not** copied into the snapshot. The full
upstream data files stay under `upstream/` so the snapshot can be recomputed, not to be
loaded at runtime.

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

## Boundary of this slice

- Resolver output is a **plan**, not an execution result. `execution.invoked` is always
  `false`. `execution.state` is `NOT_WIRED` or `EXISTING_CHANNEL_NOT_WIRED`.
- `embedding`: the existing fixed identity in `crates/archeaxis-api/src/runtime/semantic.rs`
  (`text-embedding-qwen3-embedding-0.6b`) and reranker identity remain unchanged. The
  resolver reads the existing v1 `model-configuration` embedding binding and refuses a
  model change with `NEEDS_INDEX_REBUILD`; it does not execute embeddings.
- `document_check`: the standalone `services/python-workers/machine/document_check.py`
  configuration is not rewired; the resolver only names a candidate route (`NOT_WIRED`).
- `speech`: the existing local Kokoro voice stays the only channel; it is registered as
  `local-kokoro` with no external SDK and `EXISTING_CHANNEL_NOT_WIRED`.
- Defaults produce exactly one primary provider; no implicit cross-provider fallback.
  Fallback candidates exist only in an explicitly requested `fallback_mode: "explicit"`
  chain and are never attempted by this resolver (`fallback.attempted` is always empty).

Source research: `reports/history/aaos-model-provider-reuse-20261225.md`.
