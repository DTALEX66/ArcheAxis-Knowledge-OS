# RapidOCR code and bundled OCR model attribution

This notice applies to the Windows AAOS offline OCR payload using rapidocr-onnxruntime 1.4.4. The RapidOCR engineering code is attributed to the RapidOCR Authors (upstream copyright 2021); its Python distribution declares Apache-2.0. See the complete upstream Apache License in RapidOCR-LICENSE.txt. The official package release is https://pypi.org/project/rapidocr-onnxruntime/1.4.4/ .

Upstream weights are copyright Baidu and/or the applicable PaddleOCR rights holders. RapidOCR converted and packaged the models for ONNX inference; AAOS has not modified these exact model bytes in this candidate. The official RapidOCR model-attribution notice and registered artifact records expressly apply Apache-2.0 to the registered OCR weights and their converted forms, including the exact hashes listed below. Retain applicable copyright and attribution notices; when distributing modifications, document changes as required by Apache-2.0. At this review the official model notice identifies no additional model-specific upstream NOTICE, but retain any applicable future upstream NOTICE. No endorsement is implied.

| Installed filename | Upstream registry entry | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| `ch_PP-OCRv4_det_infer.onnx` | `ch_PP-OCRv4_det_mobile.onnx` | 4745517 | `d2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9` |
| `ch_PP-OCRv4_rec_infer.onnx` | `ch_PP-OCRv4_rec_mobile.onnx` | 10857958 | `48fc40f24f6d2a207a2b1091d3437eb3cc3eb6b676dc3ef9c37384005483683b` |
| `ch_ppocr_mobile_v2.0_cls_infer.onnx` | `ch_ppocr_mobile_v2.0_cls_mobile.onnx` | 585532 | `e47acedf663230f8863ff1ab0e64dd2d82b838fceb5957146dab185a89d6215c` |

Source evidence verified 2027-01-01:
- Official model notice https://github.com/RapidAI/RapidOCR/blob/main/python/MODEL_LICENSES.md (Git blob `192c613ac7afb1db939bcf2273175debe1c9df75`)
- Official registry https://github.com/RapidAI/RapidOCR/blob/main/python/rapidocr/default_models.yaml (Git blob `9cbcbb48c906fba7795f37ba6d41758e5b07f1e7`)
- Official PaddleOCR project https://github.com/PaddlePaddle/PaddleOCR and its license https://github.com/PaddlePaddle/PaddleOCR/blob/main/LICENSE
- Exact RapidOCR license text in the 2024 development source and current upstream is the same Git blob `ab68e50ab2d0af41c9c8c30947a694a6285cde3f`: https://github.com/RapidAI/RapidOCR/blob/0d70e86a088f0d798b2ee90f4c834deb11f47ed7/LICENSE .
- Microsoft ONNX Runtime 1.20.1 is separate MIT software; retain the shipped `onnxruntime/LICENSE` and `onnxruntime/ThirdPartyNotices.txt`, not a replacement with RapidOCR terms.

Model registry names differ from older AAOS wheel member names; byte hashes, not names, establish the match. This declaration does not extend to externally sourced dictionaries, fonts, datasets, sample imagery, additional models, or inference runtime dependencies. This notice is not legal advice or a blanket license for other payload components.
