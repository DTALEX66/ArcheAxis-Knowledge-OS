# Bundled Whisper base model attribution and identity

The bundled four-file model is the Systran conversion of OpenAI Whisper base to
CTranslate2 float16 (the model card describes conversion and copying the tokenizer).
This record identifies the exact model bytes, not a blanket relicensing of model
weights, external engines, or alternative models.

- Pinned converted-model snapshot:
  https://huggingface.co/Systran/faster-whisper-base/tree/ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66
- [Pinned model card](https://huggingface.co/Systran/faster-whisper-base/blob/ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66/README.md)
  declares MIT and credits OpenAI's Whisper model and the Systran conversion.
- Original Whisper code and weights: OpenAI's [contemporaneous release README](https://github.com/openai/whisper/blob/v20230314/README.md#license)
  and [MIT license](https://github.com/openai/whisper/blob/v20230314/LICENSE)
  (Copyright (c) 2022 OpenAI). Exact license reproduced in
  [Whisper-MIT-LICENSE.txt](Whisper-MIT-LICENSE.txt).
- The official upstream Hugging Face [model card in the 2023-03-10 snapshot](https://huggingface.co/openai/whisper-base/blob/4e31d123176f688cd4341257a74a570770126afd/README.md)
  declares Apache-2.0. That snapshot predates the converted weight commit (2023-03-23),
  but the converter's exact upstream input revision is not stated. Preserve the
  upstream expression and [Apache-2.0 text](Whisper-APACHE-2.0-LICENSE.txt)
  (canonical text from [SPDX license list v3.27.0](https://github.com/spdx/license-list-data/blob/v3.27.0/text/Apache-2.0.txt)).
  This retention does not resolve the precise upstream revision or claim a new
  license, exclusive ownership, update to upstream terms, or legal clearance.

| Member | Bytes | SHA-256 |
|---|---:|---|
| model.bin | 145217532 | d01c3014881c9c6f3133c182f3d2887eb6ca1c789a7538c5c007196857a0a6a9 |
| config.json | 2309 | 56a6d8110d311f19c8f0471e562832c7527f146b567275bfca59fcf7c184da9a |
| tokenizer.json | 2203239 | fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab |
| vocabulary.txt | 459861 | 34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913 |

The first member matches the immutable official Git LFS pointer; all four
appear with these exact identities in the historical d959085c staged/portable
evidence. Model files are copied unchanged or downloaded only by the separate
build-time fetcher. Do not silently attribute non-matching files to that model.
The model notices are source files under
`services/python-workers/media/third_party/`, copied to
`workers/media/third_party/` by the existing backend worker staging layout.
Verify the actual final distributed notice bytes and applicable terms before
release. This does not clear PyAV/FFmpeg, CTranslate2, Intel, NVIDIA, or other
linked engine obligations.
