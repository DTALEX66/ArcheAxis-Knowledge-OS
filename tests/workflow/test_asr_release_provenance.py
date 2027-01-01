"""Focused source-only ASR identity and real worker-notice copy checks.

No model download, interpreter staging, or installer: tiny donors are used for
actual copy logic, and known official four-member pins for identity admission.
"""
from __future__ import annotations

import copy
import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STAGER = ROOT / "scripts/release/stage_backend_runtime.py"


def load_stager():
    spec = importlib.util.spec_from_file_location("stage_asr_release_provenance_test", STAGER)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ASRReleaseProvenanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.stager = load_stager()

    def test_known_snapshot_admission(self):
        pins = copy.deepcopy(self.stager.pinned_asr_model.FILES)
        self.assertEqual(len(pins), 4)
        self.assertEqual(pins["model.bin"]["sha256"],
                         "d01c3014881c9c6f3133c182f3d2887eb6ca1c789a7538c5c007196857a0a6a9")
        record = self.stager.asr_model_licence("faster-whisper-base", pins)
        self.assertEqual(record["evidence"], "VERIFIED_OFFICIAL_SNAPSHOT_4_OF_4")
        self.assertEqual(record["source_revision"], "ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66")
        self.assertEqual(record["converted_model_card_license"], "MIT")
        self.assertEqual(record["historical_upstream_hf_license"], "Apache-2.0")
        self.assertIsNone(record["conversion_input_revision"])
        self.assertEqual(record["release_review"], "NOTICE_COMPLETION_AND_SOURCE_TERMS_REVIEW_REQUIRED")

    def test_name_missing_changed_extra_and_unpinned_are_not_verified(self):
        pins = self.stager.pinned_asr_model.FILES
        cases = []
        for name in pins:
            changed = copy.deepcopy(pins)
            changed[name]["sha256"] = "0" * 64
            cases.append(changed)
            changed = copy.deepcopy(pins)
            changed[name]["bytes"] += 1
            cases.append(changed)
            changed = copy.deepcopy(pins)
            del changed[name]
            cases.append(changed)
        cases.append({**pins, "extra.bin": {"bytes": 1, "sha256": "f" * 64}})
        with self.subTest("tampered or extra model files"):
            for members in cases:
                record = self.stager.asr_model_licence("faster-whisper-base", members)
                self.assertEqual(record["asset_license"], "UNCONFIRMED")
                self.assertEqual(record["evidence"], "PINNED_SNAPSHOT_MISMATCH")
        for name, expected in (("faster-whisper-small", "UNPINNED_MODEL_NAME"),
                               ("some-other-model", "NOT_READ")):
            record = self.stager.asr_model_licence(name, pins)
            self.assertEqual(record["evidence"], expected)
            self.assertEqual(record["asset_license"], "UNCONFIRMED")

    def test_actual_synthetic_model_copy_preserves_unverified_identity_and_override(self):
        with tempfile.TemporaryDirectory(prefix="aaos-asr-model-fixture-", dir=ROOT) as temp:
            root = Path(temp)
            donor = root / "donor" / "faster-whisper-base"
            donor.mkdir(parents=True)
            for name in self.stager.pinned_asr_model.FILES:
                (donor / name).write_bytes(("tiny test fixture " + name).encode())
            for folder, override in (("copy", None), ("caller", "example caller assertion")):
                receipt = self.stager.stage_asr_model(donor, root / folder, "faster-whisper-base", override)
                self.assertEqual(receipt["status"], "BUNDLED")
                target = root / folder / receipt["bundled_location"]
                record = json.loads((target / "aaos-model.json").read_text(encoding="utf-8"))
                self.assertEqual(record["license"], receipt["license"])
                self.assertEqual(record["license"]["evidence"],
                                 "ASSERTED_BY_CALLER" if override else "PINNED_SNAPSHOT_MISMATCH")
                self.assertEqual(record["license"]["asset_license"], override or "UNCONFIRMED")
                for name in self.stager.pinned_asr_model.FILES:
                    self.assertEqual((target / name).read_bytes(), (donor / name).read_bytes())

    def test_actual_worker_source_copy_carries_model_notices_and_exact_ocr_bytes(self):
        source = ROOT / "services/python-workers"
        expected = {
            "media/third_party/Whisper-MIT-LICENSE.txt":
                "d25552598bb9c5400612159ed4bab92ce12a5ce5",
            "media/third_party/Whisper-APACHE-2.0-LICENSE.txt":
                "137069b823873b8bcf42979bcf8e9371052d26a2",
            "media/third_party/Whisper-MODEL-NOTICES.md": None,
            "vision/third_party/RapidOCR-LICENSE.txt": "ab68e50ab2d0af41c9c8c30947a694a6285cde3f",
            "vision/third_party/RapidOCR-MODEL-NOTICES.md": "8158e02ffeb87098be9cd4f9e2c43528f5440311",
        }
        root_notice = (ROOT / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf-8")
        with tempfile.TemporaryDirectory(prefix="aaos-worker-notice-fixture-", dir=ROOT) as temp:
            staged = Path(temp) / "workers"
            self.stager.copy_tree(source, staged)
            for relative, git_blob in expected.items():
                self.assertIn("services/python-workers/" + relative, root_notice)
                data = (source / relative).read_bytes()
                self.assertEqual((staged / relative).read_bytes(), data)
                if git_blob:
                    # Git identifies exact original license text, not merely its title.
                    header = ("blob " + str(len(data))).encode() + bytes([0])
                    self.assertEqual(hashlib.sha1(header + data).hexdigest(), git_blob)
        self.assertFalse((ROOT / "workers/vision/third_party/RapidOCR-LICENSE.txt").exists())


if __name__ == "__main__":
    unittest.main()
