"""Window ASR source contract with synthetic model/decoder; no weights, GPU or external media."""
from __future__ import annotations

import importlib.util
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
WORKER = ROOT / "services/python-workers/media/worker_transcribe.py"


def load_worker():
    spec = importlib.util.spec_from_file_location("asr_window_reuse_candidate", WORKER)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class WindowReuseAndPartialTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="asr-window-contract-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.model_dir = self.root / "faster-whisper-base"
        self.model_dir.mkdir()
        for name in ("model.bin", "config.json", "tokenizer.json"):
            (self.model_dir / name).write_bytes(b"{}")
        self.source = self.root / "source.wav"
        self.source.write_bytes(b"synthetic input")
        self.staging = self.root / "staging"
        self.work = self.root / "work"
        self.plan = {"windows_total": 2, "window_audio_ms": 1000,
                     "policy": "synthetic fixture",
                     "windows": [{"index": 0, "start_ms": 0, "end_ms": 1000},
                                 {"index": 1, "start_ms": 1000, "end_ms": 2000}]}
        self.worker = load_worker()
        self.loads = []
        self.transcriptions = []
        self.decodes = []
        self.partial = set()
        self.cancel = set()
        env = patch.dict(os.environ, {"ARCHEAXIS_ASR_SELECTION": "",
                                      "ARCHEAXIS_ASR_BLOCKED": "",
                                      "ARCHEAXIS_ASR_CONFIG_PIN": ""})
        env.start()
        self.addCleanup(env.stop)
        owner = self

        class FakeModel:
            def __init__(self, path, **kwargs):
                owner.loads.append((path, kwargs))

            def transcribe(self, audio, **kwargs):
                name = Path(audio).stem
                idx = int(name.rsplit("-", 1)[1]) if name.startswith("window-") else 0
                owner.transcriptions.append((idx, kwargs))
                text = f"speech-{idx}"

                def generate():
                    yield SimpleNamespace(start=0.1, end=0.4, text=text,
                                          words=[SimpleNamespace(start=0.2, end=0.3,
                                                                 word=text)])
                    if idx in owner.cancel:
                        raise KeyboardInterrupt("synthetic cancellation")
                    if idx in owner.partial:
                        raise RuntimeError("synthetic iterator interrupted")

                return generate(), SimpleNamespace(language="en", language_probability=0.9,
                                                   duration=1.0)

        provider = patch.dict(sys.modules, {"faster_whisper": SimpleNamespace(WhisperModel=FakeModel)})
        provider.start()
        self.addCleanup(provider.stop)

        def decode(source, target, start, end):
            self.decodes.append((start, end))
            Path(target).write_bytes(b"synthetic decoded window")
            return {"kind": "pyav", "decoded_ms": end - start}

        source_decoder = patch.object(self.worker, "_media_decode",
                                      return_value=SimpleNamespace(extract_window=decode))
        source_decoder.start()
        self.addCleanup(source_decoder.stop)
        engine = patch.object(self.worker, "_decode_engine", return_value={"kind": "pyav"})
        engine.start()
        self.addCleanup(engine.stop)

    def run_windows(self):
        return self.worker.extract_windowed(str(self.source), str(self.model_dir),
                                           "auto", "cpu", self.plan, None,
                                           str(self.staging), str(self.work),
                                           word_timestamps=True)

    def test_two_windows_load_one_cpu_int8_local_model_and_keep_offsets(self):
        result = self.run_windows()
        self.assertEqual(self.loads, [(str(self.model_dir), {
            "device": "cpu", "compute_type": "int8", "local_files_only": True})])
        self.assertEqual([index for index, _ in self.transcriptions], [0, 1])
        self.assertEqual(self.decodes, [(0, 1000), (1000, 2000)])
        self.assertEqual(result["processing_status"], "complete")
        self.assertEqual(result["windows"]["status"], "complete")
        self.assertEqual(result["text"], "speech-0\nspeech-1")
        self.assertEqual([cue["start_ms"] for cue in result["cues"]], [100, 1100])
        self.assertEqual([cue["words"][0]["start_ms"] for cue in result["cues"]], [200, 1200])
        self.assertEqual(result["duration_ms"], 2000)

    def test_interrupted_window_is_partial_not_cached_then_retries_and_resumes(self):
        self.partial.add(0)
        result = self.run_windows()
        self.assertEqual(result["processing_status"], "partial")
        self.assertEqual(result["windows"]["status"], "partial")
        self.assertEqual(result["windows"]["windows_missing"], [0])
        self.assertEqual(result["processing_error"]["stage"], "segment_iteration")
        self.assertEqual(result["text"], "speech-0\nspeech-1")
        self.assertEqual([cue["start_ms"] for cue in result["cues"]], [100, 1100])
        self.assertFalse((self.staging / "window-0000.json").exists())
        self.assertTrue((self.staging / "window-0001.json").exists())
        self.assertEqual(len(self.loads), 1)
        self.partial.clear()
        result = self.run_windows()
        self.assertEqual(result["processing_status"], "complete")
        self.assertEqual(result["windows"]["windows_resumed"], [1])
        self.assertEqual([index for index, _ in self.transcriptions], [0, 1, 0])
        self.assertEqual(len(self.loads), 2)
        self.assertEqual(result["text"], "speech-0\nspeech-1")
        self.assertEqual([cue["start_ms"] for cue in result["cues"]], [100, 1100])
        result = self.run_windows()
        self.assertEqual(result["windows"]["windows_resumed"], [0, 1])
        self.assertEqual(len(self.loads), 2)
        self.assertEqual([index for index, _ in self.transcriptions], [0, 1, 0])

    def test_later_partial_preserves_error_and_does_not_cache(self):
        self.partial.add(1)
        result = self.run_windows()
        self.assertEqual(result["processing_status"], "partial")
        self.assertEqual(result["processing_error"],
                         {"stage": "segment_iteration", "error_type": "RuntimeError"})
        self.assertEqual(result["windows"]["windows_missing"], [1])
        self.assertIn("incomplete", result["loss_receipt"]["loss_note"])
        self.assertEqual(result["text"], "speech-0\nspeech-1")
        self.assertTrue((self.staging / "window-0000.json").exists())
        self.assertFalse((self.staging / "window-0001.json").exists())

    def test_old_mislabeled_partial_cache_is_not_resumed(self):
        self.staging.mkdir()
        stale = {"status": "succeeded", "text": "old partial", "cues": [],
                 "receipt": {"processing_status": "partial"}}
        (self.staging / "window-0000.json").write_text(json.dumps(stale), encoding="utf-8")
        result = self.run_windows()
        self.assertEqual(result["windows"]["windows_resumed"], [])
        self.assertEqual(result["processing_status"], "complete")
        self.assertEqual(result["text"], "speech-0\nspeech-1")
        self.assertEqual([index for index, _ in self.transcriptions], [0, 1])
        cached = json.loads((self.staging / "window-0000.json").read_text(encoding="utf-8"))
        self.assertEqual(cached["receipt"]["processing_status"], "complete")

    def test_cancelled_later_window_is_not_cached_and_previous_completion_survives(self):
        self.cancel.add(1)
        with self.assertRaises(KeyboardInterrupt):
            self.run_windows()
        self.assertTrue((self.staging / "window-0000.json").exists())
        self.assertFalse((self.staging / "window-0001.json").exists())

    def test_standalone_uses_same_canonical_one_model_receipt(self):
        result = self.worker.extract(str(self.source), str(self.model_dir), "auto", "cpu",
                                     word_timestamps=True)
        self.assertEqual(len(self.loads), 1)
        self.assertEqual(result["processing_status"], "complete")
        self.assertEqual(result["cues"][0]["start_ms"], 100)
        self.assertEqual(result["cues"][0]["words"][0]["start_ms"], 200)

    def test_merge_partial_valid_text_and_offsets_without_complete_claim(self):
        result = self.worker._window_module().merge_windows(
            [{"index": 0, "start_ms": 0, "end_ms": 1000,
              "status": "partial", "text": "yielded",
              "cues": [{"start_ms": 100, "end_ms": 400, "text": "yielded"}]},
             {"index": 1, "start_ms": 1000, "end_ms": 2000,
              "status": "succeeded", "text": "done",
              "cues": [{"start_ms": 100, "end_ms": 400, "text": "done"}]}],
            expected_total=2)
        self.assertEqual(result["status"], "partial")
        self.assertEqual(result["windows_missing"], [0])
        self.assertEqual(result["text"], "yielded\ndone")
        self.assertEqual([c["start_ms"] for c in result["cues"]], [100, 1100])


if __name__ == "__main__":
    unittest.main()
