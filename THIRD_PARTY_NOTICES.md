# Third-Party Notices

ArcheAxis Knowledge / archeaxis-workspace is licensed under the MIT License; see
[`LICENSE`](LICENSE). That license does not replace the licenses of third-party
packages, bundled binaries, fonts, or other components.

## Declared direct Python dependencies

The release dependency contract is `pyproject.toml` plus the exact resolved
`uv.lock`. At version 0.4.2 the direct runtime declarations are:

`fastapi`, `python-multipart`, `uvicorn`, `pydantic`, `numpy`, `requests`,
`pyyaml`, `beautifulsoup4`, `defusedxml`, `apscheduler`, `sqlite-vec`, `loguru`,
`structlog`, `markitdown[pdf]` (with `pdfminer-six`, `pdfplumber`, and
`pypdfium2` for PDF extraction), `trafilatura`, `networkx`, `litellm`,
`pillow`, and
`pytesseract`.

Optional or development groups additionally declare `setuptools`,
`playwright`, `httpx2`, `jinja2`, `jsonschema`, `pytest`, `ruff`, `tomli`,
`newspaper4k`, `readabilipy`, `youtube-transcript-api`, `mypy`, `pre-commit`,
`crawl4ai`, `langfuse`, and `promptfoo`.

Admitted 2026-10-07 for R15/F14: `xlrd` 2.0.2, declared in the `ci-adapters` group and read by
`services/python-workers/document/worker_office.py` for the legacy binary `.xls` family. Licence
as shipped: `BSD` in the package metadata, with two BSD-style clauses in its `LICENSE` file
(3,771 bytes, sha256 `b5a5dbce60265e305a815a6cb83ed07f24519d8ba644f2a307994488bced8815`) - the main one covering Stephen John Machin / Lingfo Pty
Ltd work, the second covering the 2001 David Gilbert contribution. Windows probe: the committed
fixture `tests/fixtures/golden/golden-xls-anchor.xls` (5,632 bytes, sha256
`3225b8bb590f799dc0a16a92118a1f80aec8cde53e0b4c71bc200f451aa72353`) was read on this host through
the route, producing two sheet projections, cell-type counts and two declared CSV conversions.
The fixture is project-authored synthetic content (no personal data); it was written once with
`xlwt` 1.3.0 as an authoring tool, which is deliberately **not** a declared runtime or test
dependency, so no lane needs it to reproduce the read. The desktop dependency contract is
`desktop/package.json`, `desktop/package-lock.json`, `desktop/src-tauri/Cargo.toml`,
and `desktop/src-tauri/Cargo.lock`.

The lockfiles, not this summary, are authoritative for exact names, versions,
and transitive packages. Each component remains subject to its own upstream
license and notices. A redistributor must preserve those terms and audit the
exact built artifact; this document does not claim that every optional package
is bundled into every distribution.

## Learning-provider source reuse (source only)

The following identities describe selected repository source files and their
upstream licenses. They do not establish that a wheel, installer, Green or
Portable build contains these components. Before any distribution that includes
them, inspect its actual payload and carry the applicable license and notice
texts with that payload.

- **DeepTutor 1.7.1**, Apache-2.0: selected original files under
  [`services/learning-providers/deeptutor/upstream/`](services/learning-providers/deeptutor/upstream/),
  with the upstream [`LICENSE`](services/learning-providers/deeptutor/LICENSE)
  (SHA-256 `cd2f54e1e5066644023203dcbd956776a9f4ef6eb8b6225afe1ffa2d380fede4`)
  and upstream [`THIRD_PARTY_NOTICES.md`](services/learning-providers/deeptutor/upstream/THIRD_PARTY_NOTICES.md)
  (SHA-256 `d59dc01b43d1916db9418bc1ebcc213a4859047dc07e2766c4234391f9db033c`).
  The supplied archive and individual source identities are documented in
  [`UPSTREAM.md`](services/learning-providers/deeptutor/UPSTREAM.md),
  [`QUESTION_UPSTREAM.md`](services/learning-providers/deeptutor/QUESTION_UPSTREAM.md),
  [`PRACTICE_IMPORT_UPSTREAM.md`](services/learning-providers/deeptutor/PRACTICE_IMPORT_UPSTREAM.md),
  [`QUESTION_TURN_UPSTREAM.md`](services/learning-providers/deeptutor/QUESTION_TURN_UPSTREAM.md),
  [`TEACHING_FEEDBACK_UPSTREAM.md`](services/learning-providers/deeptutor/TEACHING_FEEDBACK_UPSTREAM.md),
  and [`RESPONSE_RECOVERY_UPSTREAM.md`](services/learning-providers/deeptutor/RESPONSE_RECOVERY_UPSTREAM.md).
- **[DeepTutor v1.7.7](https://github.com/HKUDS/DeepTutor/tree/1961fbe95a16f03c9e0b79834c4b9344454e42a0)**,
  Apache-2.0. Selected material review uses the original `web/lib/text-codepoints.ts`
  and an adaptation of `normalizeSelectedText` from `web/lib/selection-text.ts`.
  The retained [license](services/learning-providers/deeptutor/LICENSE)
  and [third-party notices](services/learning-providers/deeptutor/upstream/THIRD_PARTY_NOTICES.md)
  match the upstream v1.7.7 files byte for byte.
- **[OpenMAIC classroom v1.7.1](https://github.com/THU-MAIC/OpenMAIC/tree/5452b1bd5e4ad4c6488da237aaccaca23882ab82)**,
  MIT. [Source identities](services/learning-providers/openmaic/vendor/classroom-1.7.1/ORIGINALS.json)
  and [original license](services/learning-providers/openmaic/vendor/classroom-1.7.1/LICENSE)
  cover the unmodified visible client rectangle helper and the scroll cue adapted
  from `InteractiveMoreBelowCue` and `logical-viewport`. The checked practice-history
  course-end action priority is adapted from upstream `lib/classroom/course-end.ts`
  into the source-only local file `lib/classroom/course-end-actions.ts` (850 B,
  SHA-256 `c4b6363ffd40a28ba8636637b25d74beca0c6992d5b043e9c1a37dc54e470fb8`),
  with no completion or mastery publication. The existing native
  activity measures the lesson in the workspace without loading an upstream
  frame or provider. The distribution includes `OpenMAIC-Classroom-LICENSE.txt`.
- **OpenMAIC `@openmaic/generation` 0.3.28**, **`@openmaic/dsl` 0.12.0** and
  **`@openmaic/geometry` 0.1.0**, MIT: selected originals, excerpts and license files are under
  [`services/learning-providers/openmaic/vendor/`](services/learning-providers/openmaic/vendor/).
  The original MIT LICENSE bytes have SHA-256
  `ba252563743227138231604c9138dd400faca5a10c3cf206b466e5466c565a19`;
  the `ORIGINALS.json` files bind their listed upstream source members. The
  [`scene-content` source slice](services/learning-providers/openmaic/vendor/scene-content-0.3.28-original/REUSE.md)
  is not a qualified complete or runnable package. Its `interactive-post-processor.ts`
  identifies a port from `learn-your-way/concept_to_html.py`; the referenced
  original and any additional terms have not been verified. The MIT label is
  the supplied OpenMAIC declaration, not a completed third-party provenance review.
- **jsonrepair 3.13.3**, ISC: the selected files and
  [`LICENSE.md`](services/learning-providers/openmaic/vendor/npm/jsonrepair-3.13.3/LICENSE.md)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/jsonrepair-3.13.3/SOURCE.json).
- **nanoid 5.1.14**, MIT: the selected files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/nanoid-5.1.14/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/nanoid-5.1.14/SOURCE.json).
- **partial-json 0.1.7**, MIT: the selected files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/partial-json-0.1.7/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/partial-json-0.1.7/SOURCE.json).
- **postcss-value-parser 4.2.0**, MIT: the retained package files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/postcss-value-parser-4.2.0/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/postcss-value-parser-4.2.0/SOURCE.json).
- **es-module-lexer 2.0.0**, MIT: the retained package files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/es-module-lexer-2.0.0/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/es-module-lexer-2.0.0/SOURCE.json).
- **entities 6.0.1**, BSD-2-Clause: the retained package files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/entities-6.0.1/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/entities-6.0.1/SOURCE.json).
- **svg-pathdata 8.0.0**, MIT: the retained package files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/svg-pathdata-8.0.0/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/svg-pathdata-8.0.0/SOURCE.json).
- **tinycolor2 1.6.0**, MIT: the retained package files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/tinycolor2-1.6.0/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/tinycolor2-1.6.0/SOURCE.json).
- **parse5 8.0.1**, MIT: the retained package files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/parse5-8.0.1/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/parse5-8.0.1/SOURCE.json).
- **entities 8.0.0**, BSD-2-Clause: a separate version from entities 6.0.1;
  its retained files and [`LICENSE`](services/learning-providers/openmaic/vendor/npm/entities-8.0.0/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/entities-8.0.0/SOURCE.json).
- **commander 8.3.0**, MIT: the retained package files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/commander-8.3.0/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/commander-8.3.0/SOURCE.json).
- **postcss 8.5.23**, MIT: the retained files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/postcss-8.5.23/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/postcss-8.5.23/SOURCE.json).
- **nanoid 3.3.19**, MIT: a separate version from nanoid 5.1.14; the retained files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/nanoid-3.3.19/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/nanoid-3.3.19/SOURCE.json).
- **picocolors 1.1.1**, ISC: the retained files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/picocolors-1.1.1/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/picocolors-1.1.1/SOURCE.json).
- **source-map-js 1.2.1**, BSD-3-Clause: the retained files and
  [`LICENSE`](services/learning-providers/openmaic/vendor/npm/source-map-js-1.2.1/LICENSE)
  are identified by [`SOURCE.json`](services/learning-providers/openmaic/vendor/npm/source-map-js-1.2.1/SOURCE.json).
  [`lib/base64-vlq.js`](services/learning-providers/openmaic/vendor/npm/source-map-js-1.2.1/lib/base64-vlq.js)
  also retains the Closure Compiler Authors' copyright and BSD terms in its original header.

The release SBOM source inventory pins these manifests and selected members by
SHA-256 and records their status as `SOURCE_ONLY`, `NOT_PROVEN` for packaging.
That inventory and this notice do not replace a distribution-specific review.

## External tools

Some development or verification paths can invoke separately installed tools
such as Git, GitHub CLI, Tesseract OCR, Node.js/npm, Rust/Cargo, and NSIS. They
are not relicensed by this repository. Their presence in a build log is not
proof that they are included in a published asset.

### Probed external sidecar: antiword (not bundled, not required)

Admitted as a *probed* reader on 2026-10-07 for R15/F14: `.doc` (Word 97 binary, OLE2) reaches
`office.structure` through `antiword`, an external console binary. The product never assumes it
exists. `services/python-workers/document/worker_office.py` resolves it from
`ARCHEAXIS_ANTIWORD_CMD`, then the declared capability manifest, then `PATH`, and asks the binary
who it is (`-h`) before handing it a document; an unresolved or unidentifiable binary is a named
failure that projects nothing. Nothing is downloaded, installed, copied or relicensed by this
repository. Measured on this host: `antiword.exe` 284,448 bytes, sha256 `d30a37489c64ada474d8d5aa5abb0778a6955d3ce6cdbb7c8c659e37b89d3da9`,
self-reporting `Version: 0.37  (21 Oct 2005)`, `Author: (C) 1998-2005 Adri van Os`,
`Status: GNU General Public License`, shipped inside the Git for Windows mingw64 bundle with 30
character-mapping files beside it. The package index that redistributes it names the licence as GPL-3.0-or-later and
the version as 0.37-3; the binary itself states only
`Status: GNU General Public License`, so both are recorded rather than merged into one
claim. `docs/truth/SUPPLY_CHAIN_LEDGER.json` row A025 now carries this disposition. What
is still open is the binding to a declared external root, which is why the capability
manifest has no antiword entry and resolution today is environment or PATH.

### Third-party test fixture: `tests/fixtures/golden/golden-word-anchor.doc`

32,768 bytes, sha256 `5ca19b67876f284a0e04ed06df44a004f850629a871fe522d014e1fdff912799`, OLE2 container magic `D0 CF 11 E0 A1 B1 1A E1`, Word 97
`nFib 0x00C1` with a `Word.Document.8` registration block - a genuine Word-authored document, not
one written by tooling for this test. Published as Apache Tika's
`tika-parser-microsoft-module/src/test/resources/test-documents/testWORD.doc`, retrieved from the
pinned commit `b8a6916eab70ccdb5d4551c69be1a46af29c2cff` (annotated tag `3.3.2`), git blob
`c1f4f3d0b0c1e475bf03e9eba3ed7c7ac166d557`, and redistributed here under the
**Apache License, Version 2.0** of that project with attribution, as recorded in
`tests/fixtures/golden/manifest.json`. It contains no personal data; its author is named by the
file's own metadata as published by Tika. It is read through the sidecar above, so a host without
the sidecar cannot reproduce the projection - which the fixture record states rather than hides.

## Vendored models

| Asset | Version | License | Bundled location |
|---|---|---|---|
| Magika ONNX model (`model.onnx`, `config.min.json`) | standard_v3_0 | Apache-2.0 | `shared/models/magika/` |
| Magika LICENSE | standard_v3_0 | Apache-2.0 | `shared/models/magika/LICENSE` |

Magika is © Google LLC, licensed under the Apache License 2.0. The full
license text is preserved alongside the model; inference code is
`shared/file_detection.py` (pure Python, no magika pip dependency).

## Bundled speech-to-text model and media decoder (2026-10-25)

The packaged Windows candidate ships one transcript model inside its own runtime, so an
installed machine can transcribe an MP4/MP3 without a model library, an environment variable
or a first-run download. `scripts/release/stage_backend_runtime.py` copies an explicit donor
directory to `runtime/models/asr/<name>/` (a `runtime/` bundle resource), records every file's
SHA-256 in `backend-runtime-manifest.json`, and writes `aaos-model.json` beside the weights.
`services/python-workers/media/worker_transcribe.py` discovers that directory before it
consults any machine-level declaration; when no model is present it fails by name.

| Component | Version | License | Bundled location |
|---|---|---|---|
| Systran `faster-whisper-base` CTranslate2 weights (`model.bin`, `config.json`, `tokenizer.json`, `vocabulary.txt`) | base (upstream snapshot `ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66`) | MIT per the pinned converted model card; historical original HF card declares Apache-2.0, exact conversion input revision not stated; preserve both upstream declarations, no AAOS relicensing | `runtime/models/asr/faster-whisper-base/` |
| faster-whisper (runtime code) | 1.2.1 | MIT | `runtime/Lib/site-packages/faster_whisper/` |
| CTranslate2 (runtime code) | 4.8.1 | MIT | `runtime/Lib/site-packages/ctranslate2/` |
| PyAV (decoder bindings) | 18.0.0 | BSD-3-Clause **source declaration**; bundled wheel redistribution terms require separate evidence | `runtime/Lib/site-packages/av/` |
| FFmpeg and third-party codec DLLs in PyAV Windows wheel | Source vendor selector 8.1.2-1 | **Redistribution HOLD**; the exact wheel includes x264 and x265, not an LGPL-only inventory | `runtime/Lib/site-packages/av.libs/` |

**2027-01-01 pinned ASR provenance.** The four model members in the historical
d959085c staged and portable manifests match the official Systran immutable
snapshot by size and SHA-256, including the exact Git LFS pointer identity for
`model.bin`. The original OpenAI GitHub release explicitly declares MIT for
code and weights; the historical original Hugging Face card declares Apache-2.0.
The precise upstream conversion input revision is unstated. The source-side
[attribution](services/python-workers/media/third_party/Whisper-MODEL-NOTICES.md),
[MIT text](services/python-workers/media/third_party/Whisper-MIT-LICENSE.txt) and
[Apache-2.0 text](services/python-workers/media/third_party/Whisper-APACHE-2.0-LICENSE.txt)
are copied by worker staging into `workers/media/third_party/`. Verify their
actual final distribution inclusion and applicable terms; model byte identity
is not an installer or legal clearance. Other/modified model bytes do not
inherit this identity. Linked native runtimes and codec rights remain separate.

**2027-01-01 exact wheel correction.** The official PyPI file
`av-18.0.0-cp311-abi3-win_amd64.whl` (27,556,236 B) has SHA-256
`aaf4d354d2beaa6651e4f92e54409a578bde64f79c0beef9a30b388d06f7c629`.
Its complete bytes were checked against the production lock; metadata declares
the binding source's BSD-3-Clause license. The actual wheel also contains:

- `av.libs/libx264-165-f3a909470ddc2d85ed21eda3d0fb7954.dll`
  (2,267,648 B; SHA-256 `f3a909470ddc2d85ed21eda3d0fb795404382727c59efa502e3b71cb5ef1aebc`).
- `av.libs/libx265-efe48a158520a59ef99c0a0b3eb835ae.dll`
  (12,746,240 B; SHA-256 `57b1a6cad779aa841985cbdc22539802dd0c15f5832f1783bf38e72e09929f60`).

The avcodec and avutil DLLs contain the literal configure strings for libx264,
libx265 and version3; absence of an `--enable-gpl` string is not evidence of
downstream redistribution rights. This direct wheel observation corrects the
earlier inventory. It is not yet a comparison against the actual staged or
installed AAOS donor.

The pinned PyAV [vendor selection at v18.0.0](https://github.com/PyAV-Org/PyAV/blob/v18.0.0/scripts/ffmpeg-latest.json)
points to 8.1.2-1. Upstream [wheel licensing discussion](https://github.com/PyAV-Org/PyAV/issues/2270)
distinguishes the source license and binary-wheel licensing choices. A
commercial exception is not presumed to pass through to this publisher.
Before an external installer is distributed, obtain the applicable
downstream redistribution permission and corresponding-source/notices
where required, or qualify a replacement wheel/runtime and review its
actual build and licensing. Consult the [FFmpeg licensing guide](https://ffmpeg.org/legal.html)
and [x265 licensing information](https://www.x265.org/#licensing).
No claim about a particular patent jurisdiction, legal entitlement or
purchase is made here. The functioning internal candidate is unchanged.

Weights measured on this host before packaging (bytes / SHA-256): `model.bin` 145,217,532 /
`d01c3014881c9c6f3133c182f3d2887eb6ca1c789a7538c5c007196857a0a6a9`; `tokenizer.json`
2,203,239 / `fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab`;
`vocabulary.txt` 459,861 / `34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913`;
`config.json` 2,309 / `56a6d8110d311f19c8f0471e562832c7527f146b567275bfca59fcf7c184da9a`.
The donor stays outside Git; only the built candidate carries a copy.

The decoder is PyAV with the FFmpeg libraries it distributes. The project does **not** ship a
system `ffmpeg.exe`: the only build available on this host is a GPLv3 full build (695 MB), which
this repository may not redistribute, and an LGPL static build was not available offline. PyAV
covers container demux and audio/video decode for the formats the media routes accept; a future
LGPL `ffmpeg`/`ffprobe` pair can be added later as a declared app-local asset without changing
the worker contract, which already prefers a resolved binary over the bundled decoder.

Not bundled in this round: sherpa-onnx and the SenseVoice/segmentation/embedding ONNX assets
(diarization lane), and a silero VAD ONNX (needed for anchors on SenseVoice output). The
diarization worker already reports the exact missing artefacts by name.


## PDF extraction profile v2 — Windows x64 candidate

The production PDF route uses `pdfium-pdfplumber-geometry-v2`. These are
the exact components of the CPython 3.12 Windows x64 PDF wheel set. License
labels below identify accompanying upstream material. This is a candidate
inventory, with redistribution review still open.

| Component | Version | Included upstream notice or license label |
| --- | --- | --- |
| pypdfium2 | 5.12.1 | BSD-3-Clause, Apache-2.0, CC-BY-4.0 texts and dependency notices |
| PDFium in pypdfium2_raw/pdfium.dll | 152.0.7947.0 | PDFium, pdfium-binaries and build notices listed below |
| pdfplumber | 0.11.10 | MIT |
| pdfminer.six | 20260107 | MIT |
| Pillow | 13.0.0 | MIT-CMU |
| cryptography | 49.0.0 | Apache-2.0 OR BSD-3-Clause |
| cffi | 2.1.0 | MIT-0 |
| pycparser | 3.0 | BSD-3-Clause |
| charset-normalizer | 3.4.9 | MIT |

The Windows test profile also loads these OCR support packages from
the same production lock. Keep their matching upstream texts with them.

| OCR support | Version | Wheel license metadata |
| --- | --- | --- |
| PyYAML | 6.0.3 | MIT |
| pytesseract | 0.3.13 | Apache License 2.0 |
| packaging | 26.2 | Apache-2.0 OR BSD-2-Clause |

Tesseract and its language data were supplied by the test host. Their
redistribution is outside this wheel inventory.

**Windows offline OCR runtime (staged/portable evidence baseline `d959085c`)**

The staged and portable manifests for that evidence baseline additionally include
`rapidocr-onnxruntime` 1.4.4 (Apache-2.0) and CPU `onnxruntime` 1.20.1 (MIT).
The three bundled ONNX model files match the published RapidOCR model registry
by SHA-256, including the older angle classification model. Upstream model
weights are attributed to Baidu and/or applicable PaddleOCR rights holders;
RapidOCR's conversion, configuration and code are separate works. RapidOCR's
official model notice expressly places these registered model artifacts under
Apache-2.0. See [model-attribution record](services/python-workers/vision/third_party/RapidOCR-MODEL-NOTICES.md)
and [full upstream license](services/python-workers/vision/third_party/RapidOCR-LICENSE.txt).
These source files are copied to `workers/vision/third_party/` by the
existing backend worker staging layout.
The `onnxruntime/LICENSE` and `onnxruntime/ThirdPartyNotices.txt` delivered
with the runtime must be retained. The Tesseract Python command wrapper is
not itself the Tesseract engine or its trained language data. This record
covers the three exact model hashes, not arbitrary downloaded OCR assets;
separately sourced dictionaries, fonts and third-party models need their own
terms. Verify both RapidOCR notice files in the final distribution manifest.

Preserve the complete license files from the matching wheels, including
`pypdfium2-5.12.1.dist-info/licenses/LICENSES/` and
`pypdfium2-5.12.1.dist-info/licenses/data/windows_x64/BUILD_LICENSES/`.
The latter contains 16 texts covering abseil, agg23, fast_float, FreeType,
ICU, lcms, libjpeg-turbo (two texts), libopenjpeg, libpng, libtiff, llvm-libc,
pdfium-binaries, PDFium, simdutf and zlib. Retain the actual texts alongside
the distribution. A component list alone does not replace those texts.

**2027-01-01 exact wheel evidence.** The official
`pypdfium2-5.12.1-py3-none-win_amd64.whl` (3,859,845 B), SHA-256
`9609be73a6701a68f29dffe0335f7a2e4b3ba581542ed65d35d49f761a4600ca`,
was verified against the lock. It contains three top-level license texts,
all 16 Windows build license texts and
`pypdfium2_raw/pdfium.dll` (7,217,664 B; SHA-256
`cc2058add54b9da299a4496d526b79c375c6f0eb3a9000552a45c60f83765d55`).
The bundled raw version metadata reports 152.0.7947.0. The exact member
identities are recorded in the accompanying Windows runtime rights evidence.
The presence, identity and retention of the notices in the actual staged
and installed package, and absence of the legacy PDF engine in that
package, must be checked separately. This does not waive any license
or release requirement.

The historical disclosure below applies to earlier builds. The locked
browser and ci-adapters groups still reference PyMuPDF for historical
fixtures. Keep those groups and any rollback runtime separate from the
v2 production export. A source lock contains more packages than that export.

## 2026-10-25 PyMuPDF / MuPDF (AGPL) disclosure

| Component | Version | License | Bundled location |
|---|---|---|---|
| PyMuPDF / MuPDF (PDF text, structure, table geometry and page rendering) | 1.28.2 (`uv.lock`; present in the built runtime) | AGPL-3.0-or-later **or** Artifex commercial licence | `runtime/Lib/site-packages/pymupdf/` |

PyMuPDF is used by `services/python-workers/document/worker_pdf.py` and is copied into the
installer payload by `scripts/release/stage_backend_runtime.py`. Its upstream licensing page
states that PyMuPDF and MuPDF are available under AGPL-3.0 or a commercial licence from
Artifex. The repository's own MIT licence does not relicense this bundled component.

Anyone redistributing the installer must meet the AGPL-3.0 obligations (including the
corresponding-source and notice requirements) or hold a commercial licence. The replacement
pilot (`pypdfium2` Apache-2.0/BSD-3 + `pdfplumber` MIT) and the licence decision are recorded in
`workspace/intake/20261025-full-technology-audit.md`; no replacement was executed in this round.


## 2026-08-11 上游许可纠错与补充

## 2026-10-07 AAOS UI adapters

| Component/source | Pinned source | License | Product use |
|---|---|---|---|
| `@radix-ui/react-dialog` | npm `1.2.0`; source snapshot `radix-ui/primitives@1fe601abb217f23c92253ec1c42fa81b14fa710d` | MIT | Dialog focus, dismissal and modal behavior through `frontend/src/design-system/AaosPrimitives.tsx` |
| `@radix-ui/react-tabs` | npm `1.1.22`; source snapshot `radix-ui/primitives@1fe601abb217f23c92253ec1c42fa81b14fa710d` | MIT | Tab keyboard behavior through the AAOS adapter |
| `@radix-ui/react-select` | npm `2.3.8`; source snapshot `radix-ui/primitives@1fe601abb217f23c92253ec1c42fa81b14fa710d` | MIT | Actual controlled select, keyboard and native form semantics through `frontend/src/design-system/AaosSelect.tsx` |
| shadcn/ui | `shadcn-ui/ui@debae9baea4d5c6bd0b1a857b09664db4b925818` | MIT | Structural reference only; adapted product components are under `frontend/src/design-system/`, no production import from `vendor/` |
| Uiverse/Galaxy | `uiverse-io/galaxy@adbd2adde0a299a3956ea288fb444ec01891ca41`; spinner `AHMED-MIT_curly-rabbit-4.html`, skeleton `1osm_light-chipmunk-10.html` | MIT | CSS behavior adapted into `frontend/src/components/GalaxyStates.tsx` and scoped stylesheet; upstream paths, branding and colors are not shipped |

The package snapshot source paths, Git blob IDs, SHA-256 values, byte lengths,
fixed URLs and license declarations are preserved in the immutable task pack's
`spec/source-lock.json`. The installed npm dependency tree is locked in
`frontend/package-lock.json`. Magic UI was not imported. This notice records
source and package licensing; it does not claim a built or released artifact.

The Select package's [fixed upstream package manifest](https://github.com/radix-ui/primitives/blob/1fe601abb217f23c92253ec1c42fa81b14fa710d/packages/react/select/package.json) declares version 2.3.8, MIT and React 18 peers. Its [upstream MIT LICENSE](https://github.com/radix-ui/primitives/blob/1fe601abb217f23c92253ec1c42fa81b14fa710d/LICENSE) has Git blob `a18858fb7b014098cba85703e66609be66a26ef5`. The existing frontend lock records the official npm tarball `https://registry.npmjs.org/@radix-ui/react-select/-/react-select-2.3.8.tgz` and SRI `sha512-Tz9xOpV9Rbca5WTk7pzmfAECV3zb++uScT9mP3Px7ziAhH7SlK53b0uwMw8VubPhRK4x7uDKCy5fwevT8I0fAg==`. `AaosSelect` is consumed by ThemePicker, MaterialControls and capability/reader selectors. The candidate distributor must retain the original applicable license notices, including transitive dependencies, and verify the actual artifact inventory; this record does not certify a distributed artifact.

**creativoma/liquid-glass** — selected numerical refraction implementation, [fixed upstream commit `461ade2859300ac5f4ece8bfeacf80570f72a968`](https://github.com/creativoma/liquid-glass/tree/461ade2859300ac5f4ece8bfeacf80570f72a968), MIT. Both the [delivery LICENSE copy](frontend/public/Creativoma-liquid-glass-LICENSE.txt) and the vendored [original LICENSE](frontend/src/design-system/vendor/creativoma/LICENSE) are byte-identical to upstream: 1,077 B, SHA-256 `b9fc44f0234ca3cb245f7167fec94c6431d857844cd816456617ced862684c03`, Git blob `5b11cef712315026d7db0607dd7452dd02fcaeda`, with no terminal LF in the upstream bytes. The [source/adaptation record](frontend/src/design-system/vendor/creativoma/PROVENANCE.md) identifies `useRefraction.ts`, the TS5.5-compatible `refractionMap.ts`, and the thin React 18 `LiveNavBackdrop` adapter. Actual `NavigationLens.tsx` imports this adapter for the selected navigation lens only, with browser preference/feature detection and existing fallback. No separate runtime dependency or screen capture is introduced; native Windows WebView2 visual qualification and delivery notice inventory remain separate checks.

本轮吸收审计（来源：`ArcheAxis_Workspace_Project_History_and_OSS_Absorption_Master_Atlas_v1.md`）
在上游仓库当前默认分支上重新核验了以下项目的许可证，发现多处历史记录需更正：

| 项目 | 旧记录 | 2026-08-11 更新 |
|---|---|---|
| Marker (`datalab-to/marker`) | "GPL-3.0" | **代码 Apache-2.0**；权重另受修改版 OpenRAIL-M 许可 |
| MinerU (`opendatalab/MinerU`) | "Apache-2.0" | Apache-2.0 + 附加 MAU/收入阈值与在线服务标识义务 |
| H5P PHP Library (`h5p/h5p-php-library`) | "core MIT" | **GPL-3.0**（因 HTML Purifier 依赖、README 明确声明） |
| Phoenix (`Arize-ai/phoenix`) | "开源观测工具" | **Elastic License 2.0**（source-available，不是 open-source） |
| tldraw (`tldraw/tldraw`) | "候选画图 SDK" | 生产使用要求商业 license key，不是默认 OSS 组件 |
| Firecrawl (`firecrawl/firecrawl`) | 单一许可总结 | 主体 **AGPL-3.0**；部分 SDK/UI **MIT**（组件级审查必需） |
| Kùzu (`kuzudb/kuzu`) | "graph DB 候选" | **上游已归档**（2025-10-10） |
| LiteLLM (`BerriAI/litellm`) | "MIT" | 核心 MIT；`enterprise/` 目录另许可 |
| Langfuse (`langfuse/langfuse`) | "MIT" | 核心 MIT；`ee/` 目录另许可 |
| Meilisearch (`meilisearch/meilisearch`) | "MIT" | MIT AND BUSL-1.1；EE 路径另许可 |

上述项目在通过独立的 exact-revision RDR（ReuseDecisionRecord）且 Owner 明确授权前不得进入依赖锁、vendor 目录或发行物。现有已接入组件（LiteLLM、Langfuse）继续保留薄 Adapter 模式，不扩大能力声明。

权威吸收决策见 `docs/truth/SUPPLY_CHAIN_LEDGER.json`（v2，46 组件）。
- Apache Tika 4.1.0 (`tika-app` distribution), Apache License 2.0 - https://tika.apache.org/ ; used only as a probed external sidecar for `.ppt` text extraction, resolved from the declared external tool root and never bundled with this repository.
- Azul Zulu Community JRE 21.0.12.1 (build 21.52.203), GPLv2 with the Classpath Exception - https://www.azul.com/downloads/ ; the runtime that executes the Tika sidecar above. Local placement under the external tool root, not a system install and not redistributed here.
- Third-party test fixture: `tests/fixtures/golden/golden-ppt-anchor.ppt` - a Microsoft PowerPoint 97 presentation redistributed under Apache-2.0 from Apache Tika's microsoft-module test resources, pinned commit b8a6916eab70ccdb5d4551c69be1a46af29c2cff (tag 3.3.2), 16,384 bytes, sha256 499ccd0de7c0778afa4f6ed08793afd2406b62547373a619a5a78658ae65c4b7, git blob b48cfaf2bd7045c21c5f65e1478725e8cee84ed7.


## Neural Creator Dashboard — visual algorithm adaptation (2026-10-18)

Source: https://github.com/Linye-ai/neural-creator-dashboard/tree/e12317fbc570fd290654db7692e2a1b4bdd7fcb5

MIT, Copyright (c) 2026 linye-ai. The complete upstream permission notice and
adaptation map are retained in `frontend/src/components/neural-creator-NOTICE.txt`
and referenced as a Vite URL asset by the production constellation renderer.
The adapter uses the existing Core fixed-version SVG graph; it does not include
the upstream shell, importer, localStorage, sample content or astronomical tables.

中文说明：本次吸收星团布局、聚焦展开、曲线与光点的呈现算法；保留完整版权许可，
不新增知识推断或业务存储。GlassBoard 仅为文档设计参考，未复制其程序或资源。

## Lucide React — standard interface icons (2026-10-22)

Pinned `lucide-react@1.61.0`, official source https://github.com/lucide-icons/lucide,
registry https://registry.npmjs.org/lucide-react/-/lucide-react-1.61.0.tgz.
ISC, Copyright (c) 2026 Lucide Icons and Contributors; inherited Feather icons
also retain their MIT notice, Copyright (c) 2013-present Cole Bemis.
The complete upstream LICENSE is preserved byte-for-byte in
`frontend/src/components/lucide-NOTICE.txt` and emitted as a Vite URL asset
referenced by `AaosIcon`. Named imports preserve one standard SVG family.
This adds no runtime service, execution plugin, cloud request or paid dependency.


## KaTeX 0.18.2 — source and math fonts (2027-01-01)

The KaTeX source package is MIT; retain the existing `KaTeX-LICENSE.txt`
notice. The KaTeX font files have separate SIL Open Font License 1.1 terms.
Inspection of an installed 0.18.2 dependency package with matching lock metadata
found the original Design Science (2009–2010) and Khan Academy (2014–2018)
font copyright notices and KaTeX Reserved Font Names in all 20 TTF and 20 WOFF
faces. The corresponding 20 WOFF2 file identities were measured; their font
metadata was not separately decoded. The dependency package is not a final
bundled frontend inventory. Exact emitted types and files remain to be checked.

Keep the original per-font copyright and names, and distribute the full OFL
text from `frontend/src/design-system/vendor/katex/KaTeX-FONT-OFL.txt` as
`KaTeX-FONT-OFL.txt` alongside the existing KaTeX source-code MIT notice. No
font binaries or font names are changed. See the [official OFL 1.1 text](https://openfontlicense.org/documents/OFL.txt)
and [KaTeX 0.18.2 font stylesheet](https://github.com/KaTeX/KaTeX/blob/v0.18.2/src/styles/fonts.scss).
These licensed third-party fonts are not AAOS-owned brand assets, nor does the
system UI font stack or a font licence establish rights to unrelated logo art.

## Microsoft Visual C++ x64 app-local runtime (historical 2026-10-24 and current donor)

The historical Python runtime already contains Microsoft's `vcruntime140.dll` and
`vcruntime140_1.dll`, version 14.44.35211. Packaging copies these two approved
files unchanged next to both `ArcheAxis.exe` and `core/archeaxis-api.exe`; it does
not download a runtime or install a system-wide redistributable. The desktop runtime
is staged from the interpreter that builds it, so a CI tool-cache donor may carry a
different-but-official VC redist build; `APP_LOCAL_VC_RUNTIME` in
`scripts/release/stage_backend_runtime.py` lists the reviewed donor identities and an
unrecognised byte sequence fails the build with its observed bytes and SHA-256. Every
packaged copy and its recorded identity is inventoried in
`backend-runtime-manifest.json`.

| File (x64) | Approved donor version | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| `vcruntime140.dll` | 14.44.35211 | 124544 | `d5e4d9a3e835fa679450145d6a7d94e36573a509317111904d9b3712c30d9066` |
| `vcruntime140.dll` | 14.42.34438 | 120400 | `052ad6a20d375957e82aa6a3c441ea548d89be0981516ca7eb306e063d5027f4` |
| `vcruntime140_1.dll` | 14.44.35211 | 49792 | `1f2d41c4aa5db0bc33ebf7b66d72943a817d7ce6cbe880502a9403823633093f` |
| `vcruntime140_1.dll` | 14.42.34438 | 49776 | `6a99bc0128e0c7d6cbbf615fcc26909565e17d4ca3451b97f8987f9c6acbc6c8` |

Both approved donor versions come from Microsoft's redistributable VC runtime as
shipped inside a CPython Windows build: 14.44.35211 from the uv-managed local
interpreter and 14.42.34438 from the 3.12.10 installer used by cloud CI. The
selected files are copied unchanged; no other donor byte pattern is accepted.

These Microsoft binaries remain subject to the applicable Microsoft Software
License Terms and redistribution entitlement; this project does not relicense
them. See [Microsoft redistribution guidance](https://learn.microsoft.com/en-us/cpp/windows/redistributing-visual-cpp-files?view=msvc-170).
App-local deployment does not receive the independent servicing benefits of a
centrally installed redistributable. The application publisher must track runtime
security updates, review replacement provenance/version compatibility, update
the reviewed pins, and requalify and redistribute the application. The historical
qualification above was for two x64 files, not a general DLL-discovery mechanism.

The clean Windows internal candidate `d959085ccf8cafeccb71017bab0af1d6fd4f8416`
has an explicit Visual Studio v143 Redist donor directory (14.44.35112,
`x64/Microsoft.VC143.CRT`); all four listed DLLs have file version 14.44.35211.
The completed staged and portable manifests agree on their byte identities:

| File (x64) | Bytes | SHA-256 |
| --- | ---: | --- |
| `vcruntime140.dll` | 124544 | `d5e4d9a3e835fa679450145d6a7d94e36573a509317111904d9b3712c30d9066` |
| `vcruntime140_1.dll` | 49792 | `1f2d41c4aa5db0bc33ebf7b66d72943a817d7ce6cbe880502a9403823633093f` |
| `msvcp140.dll` | 557728 | `0f885b509a685d2bbfa652fed26b5fb31d88fbdab0a978c641d1c7b8aa460aa9` |
| `msvcp140_1.dll` | 35952 | `bfad5aef4c63a669e3c140655cdfdf395b6c979b400a447bd5dcb65ed8826c3d` |

Microsoft's [2022 REDIST list](https://learn.microsoft.com/visualstudio/releases/2022/redistribution#visual-c-runtime-files)
limits redistribution to eligible, unmodified files and a valid Visual Studio
license subject to its applicable terms. These identities do not establish the
publisher's entitlement; evidence of the applicable license must precede formal
distribution. This notice does not grant or accept such a license.

## Microsoft Edge WebView2 Evergreen offline prerequisite — historical attempt (2026-10-24)

Earlier isolated installer candidates included Microsoft's x64 Evergreen Standalone
Installer through Tauri's official `offlineInstaller` mode. This is proprietary
Microsoft software, subject to its applicable Microsoft Software License Terms;
the project does not relicense it. It was executed only in disposable Sandbox
qualification; Microsoft selected a machine installation under the elevated guest.
It was not executed on the build host. Those attempts failed; current packaging
uses the application-local Fixed Version below.

The build receipt records the official redirect URL, Authenticode verification,
installer version, byte count and SHA-256. Installer version is distinct from
the installed Runtime version. Tauri CLI 2.12.3 still resolves the official URL
during bundling even when the payload is cached; installation uses the embedded
payload without requiring a network connection. Existing registry entries alone
do not prove that the Runtime is usable by the current user. Runtime availability
and the full installed lifecycle require separate qualification.

See [Microsoft distribution guidance](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)
and [Tauri offline installer guidance](https://v2.tauri.app/distribute/windows-installer/#offline-installer).
Project-local bundler tools avoid modifying a shared Tauri tool cache.

## Microsoft WebView2 Fixed Version (application-local desktop runtime)

The offline desktop candidate uses the complete Microsoft WebView2 Fixed Version
156.0.4314.42 x64 package under `runtime/webview2`. Microsoft terms apply separately
from this repository's license. The original CAB, Microsoft EULA response and
third-party license files are preserved in the local dependency receipt; the
package's third-party notices remain unmodified in the distributed files.

The publisher must distribute security updates for this fixed runtime. It does
not run the Evergreen system installer or depend on an existing Runtime registry
entry. The stager verifies the pinned complete extracted inventory before copying,
and desktop build/candidate qualification binds every runtime member. Availability
and installation lifecycle still require actual target execution; preparation and
signature checks alone do not establish those results.

For formal distribution, verify the original acquisition and license applicable
to the exact fixed-version CAB, preserve all required notices, and review the
publisher's obligations for distributing only as part of an application,
downstream terms, privacy/SmartScreen disclosure if enabled, and the separate
AVC patent notice. Review the exact applicable Fixed Version license rather than
presuming that current terms establish the terms accepted for an older package.
Do not provide a standalone Fixed Version package or links that grant access
to Microsoft's Fixed Version downloads to third parties.
A current availability check on 2027-01-01 showed 156.0.4314.58 x64, not the staged
156.0.4314.42 x64. The staged and portable manifests establish the current local
package identity, not proof of source acquisition, accepted applicable terms,
end-user compliance, active support, or formal redistribution authorization.

## Driver.js 1.10.2 (first-use operation hints)

Locally bundled from https://github.com/nilbuild/driver.js at pinned npm version 1.10.2.
Used only to highlight existing controls; the application retains navigation and saving rules.

The MIT License

Copyright (c) Kamran Ahmed

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## LiquiKit selected segmented-control and range interaction (MIT)

AAOS has adapted the actual selected moving lens, 3px release selection, and
native-range thumb press mechanics from https://github.com/aggarwal-h/liquikit
at commit `78ade0b99c46001f568cd1e4870c07d7d43bdafc`.
Source: packages/liquikit/src/segmented-control.tsx, segments.tsx, types.ts,
slider.tsx, glass/motion.ts, glass/use-glass-segmented.ts and glass/use-glass-slider.ts.
The production React 18/Motion UI calls `GlassSegmentedControl` and
`GlassRangeControl` inside AppearanceEditor, MaterialControls and SurfaceAppearanceEditor.
This is a selective source adaptation, not installation of React 19/Base UI
or a second optical renderer. The original MIT license follows.

MIT License

Copyright (c) 2026 Himanshu Aggarwal

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## react-colorful v5.8.0 (MIT)

AAOS uses the actual vendored HexColorPicker saturation/hue interaction, color conversions and hooks from https://github.com/omgovich/react-colorful at commit `d914e7647c40a8bbdb286985176e769d76061732` (v5.8.0). The existing AAOS Radix dialog and palette draft/persistence remain authoritative. The copied source includes the original MIT license; only stylesheet handling and localized accessible control labels were adapted. No second provider or new runtime dependency is installed.

MIT License

Copyright (c) 2020-present Vlad Shilov <omgovich@ya.ru>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
