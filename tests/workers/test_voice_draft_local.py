"""V0.2 isolated worker contract: real PCM parsing, synthetic model, process pipes."""
from __future__ import annotations

import hashlib
import importlib.util
import io
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
WORKER = ROOT / "services/python-workers/media/worker_voice_draft.py"
CANONICAL = WORKER.with_name("worker_transcribe.py")
SPEC = importlib.util.spec_from_file_location("voice_draft_fixture", WORKER)
voice = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(voice)

ENV = {voice.REQUEST_ID: "1" * 32, voice.PIN: "2" * 64, voice.SELECTION: "faster-whisper-base"}


def wav(samples=(-32768, 0, 32767, 1234), rate=16_000, channels=1):
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(struct.pack("<" + "h" * len(samples), *samples))
    return out.getvalue()


CLIP = wav()


def model_dir(root: Path, name="faster-whisper-base"):
    directory = root / name
    directory.mkdir(parents=True)
    for name in ("model.bin", "config.json", "tokenizer.json"):
        (directory / name).write_bytes(b"synthetic fixture")
    (directory / "aaos-model.json").write_text(json.dumps({
        "name": directory.name, "schema": "archeaxis.asr-model/v1", "engine": "faster-whisper"}))
    return directory


def changed(offset, fmt, value, data=CLIP):
    output = bytearray(data)
    struct.pack_into(fmt, output, offset, value)
    return bytes(output)


class NoRead:
    def read(self, _):
        raise AssertionError("must reject before reading audio")


class VoiceDraftTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.model_path = model_dir(self.root)
        self.worker = voice._load_canonical_worker()
        self.constructed = []
        self.audio = None
        self.audio_before = None
        self.call = None
        self.rate = 16000
        self.duration = None
        self.parts = ["  你好，世界  "]
        self.break_after = False

        def constructor(path, **kwargs):
            self.constructed.append((path, kwargs))
            model = SimpleNamespace(feature_extractor=SimpleNamespace(sampling_rate=self.rate))
            def transcribe(audio, **options):
                self.audio = audio
                self.audio_before = audio.copy()
                self.call = options
                def segments():
                    for item in self.parts:
                        yield SimpleNamespace(start=0.0, end=audio.size / 16000, text=item)
                    if self.break_after:
                        raise RuntimeError("private synthetic path must not leak")
                return segments(), SimpleNamespace(duration=audio.size / 16000 if self.duration is None else self.duration)
            model.transcribe = transcribe
            return model

        for manager in (
            patch.dict(os.environ, ENV, clear=True),
            patch.dict(sys.modules, {"faster_whisper": SimpleNamespace(WhisperModel=constructor)}),
            patch.object(voice.importlib.metadata, "version", return_value="1.2.1"),
            patch.object(voice, "_load_canonical_worker", return_value=self.worker),
            patch.object(self.worker, "_bundled_model_dirs", return_value=[self.model_path]),
            patch.object(self.worker, "_declared_path", return_value=None),
        ):
            manager.start()
            self.addCleanup(manager.stop)

    def run_clip(self, clip=CLIP):
        return voice.run_one(io.BytesIO(clip))

    def assert_failed(self, reason, clip=CLIP):
        code, result = self.run_clip(clip)
        self.assertEqual(code, 1)
        self.assertEqual(result["state"], "failed")
        self.assertEqual(result["reason"], reason)
        self.assertNotIn("text", result)
        self.assertNotIn("private synthetic path", str(result))
        return result

    def test_real_pcm_normalization_and_successful_retirement(self):
        before = {str(p.relative_to(self.root)) for p in self.root.rglob("*")}
        code, result = self.run_clip()
        self.assertEqual(code, 0)
        self.assertEqual(result, {
            "schema": voice.SCHEMA, "request_id": ENV[voice.REQUEST_ID], "model_config_pin": ENV[voice.PIN],
            "state": "complete", "text": "你好，世界", "duration_ms": 1,
            "configured_selection": "faster-whisper-base", "model_resource": "faster-whisper-base",
            "engine": "faster-whisper", "engine_version": "1.2.1"})
        self.assertEqual(self.constructed, [(str(self.model_path), {
            "device": "cpu", "compute_type": "int8", "local_files_only": True})])
        self.assertEqual(self.call, {"language": None, "vad_filter": True,
                                    "vad_parameters": {"speech_pad_ms": 400}, "word_timestamps": False})
        self.assertEqual(os.environ["HF_HUB_OFFLINE"], "1")
        self.assertEqual(os.environ["TRANSFORMERS_OFFLINE"], "1")
        self.assertEqual(os.environ["HF_HUB_DISABLE_TELEMETRY"], "1")
        self.assertEqual(self.audio_before.dtype, np.float32)
        np.testing.assert_array_equal(self.audio_before, np.asarray([-1, 0, 32767/32768, 1234/32768], dtype=np.float32))
        np.testing.assert_array_equal(self.audio, np.zeros(4, dtype=np.float32))
        self.assertEqual(before, {str(p.relative_to(self.root)) for p in self.root.rglob("*")})

    def test_exact_max_input_accepted(self):
        samples = np.zeros(voice.MAX_SAMPLES, dtype="<i2")
        raw = CLIP[:voice.WAV_HEADER.size] + samples.tobytes()
        raw = changed(4, "<I", len(raw)-8, raw)
        raw = changed(40, "<I", len(samples)*2, raw)
        code, result = self.run_clip(raw)
        self.assertEqual(code, 0)
        self.assertEqual(result["duration_ms"], 15000)
        self.assertEqual(len(self.audio), voice.MAX_SAMPLES)

    def test_byte_cap_applied_before_decoder(self):
        class Stream:
            def read(self, n):
                assert n == voice.MAX_WAV_BYTES + 1
                return b"x" * n
        code, receipt = voice.run_one(Stream())
        self.assertEqual((code, receipt["reason"]), (1, "audio-size"))
        self.assertEqual(self.constructed, [])

    def test_invalid_headers_and_false_lengths_are_not_sent_to_model(self):
        cases = [CLIP[:-1], CLIP+b"x", changed(4, "<I", 0), changed(40, "<I", 2),
                 changed(8, "4s", b"AVI "), changed(12, "4s", b"JUNK"), changed(36, "4s", b"fact"),
                 changed(16, "<I", 18), changed(20, "<H", 3), changed(22, "<H", 2),
                 changed(24, "<I", 48000), changed(28, "<I", 1), changed(32, "<H", 4),
                 changed(34, "<H", 24), wav(rate=44100), wav(channels=2)]
        for clip in cases:
            with self.subTest(clip=hashlib.sha256(clip).hexdigest()[:8]):
                code, receipt = self.run_clip(clip)
                self.assertEqual(code, 1)
                self.assertIn(receipt["reason"], ("audio-size","audio-format"))
                self.assertEqual(self.constructed, [])

    def test_empty_clip_and_over_limit_never_allocate_model(self):
        self.assert_failed("audio-size", wav(()))
        self.assert_failed("audio-size", b"0" * (voice.MAX_WAV_BYTES + 2))
        self.assertEqual(self.constructed, [])

    def test_no_binding_reads_no_audio(self):
        del os.environ[voice.PIN]
        code, result = voice.run_one(NoRead())
        self.assertEqual(code, 1)
        self.assertEqual(result["reason"], "binding-invalid")
        self.assertNotIn("model_config_pin", result)
        self.assertEqual(self.constructed, [])

    def test_unbound_disabled_unknown_override_refuses_before_read(self):
        cases = [
            ({voice.SELECTION: "disabled"}, "asr-disabled"),
            ({voice.SELECTION: ""}, "asr-unbound"),
            ({voice.SELECTION: "remote://service"}, "asr-unbound"),
            ({"ARCHEAXIS_ASR_BLOCKED":"model config not ready"}, "asr-disabled"),
            ({"ARCHEAXIS_ASR_MODEL_DIR": "/private/model/path"}, "asr-override-refused"),
        ]
        for env, expected in cases:
            with self.subTest(expected=expected), patch.dict(os.environ, env):
                code, result = voice.run_one(NoRead())
                self.assertEqual((code, result["reason"]), (1, expected))
                self.assertNotIn("private", str(result))
        self.assertEqual(self.constructed, [])

    def test_explicit_installed_uses_resolved_existing_resource(self):
        os.environ[voice.SELECTION] = "installed"
        code, receipt = self.run_clip()
        self.assertEqual(code, 0)
        self.assertEqual(receipt["configured_selection"], "installed")
        self.assertEqual(receipt["model_resource"], "faster-whisper-base")

    def test_requested_turbo_not_replaced_by_base(self):
        os.environ[voice.SELECTION] = "faster-whisper-large-v3-turbo"
        self.assert_failed("asr-resource-unavailable")
        self.assertEqual(self.constructed, [])

    def test_missing_tokenizer_refuses_before_constructor(self):
        (self.model_path/"tokenizer.json").unlink()
        self.assert_failed("asr-resource-unavailable")
        self.assertEqual(self.constructed, [])

    def test_engine_revision_unverified_never_constructed(self):
        with patch.object(voice.importlib.metadata, "version", return_value="1.3.0"):
            self.assert_failed("asr-engine-version-unverified")
        self.assertEqual(self.constructed, [])

    def test_missing_dependency_truthful(self):
        with patch.object(voice.importlib.metadata, "version",
                          side_effect=voice.importlib.metadata.PackageNotFoundError("faster-whisper")):
            self.assert_failed("asr-dependency-unavailable")
        self.assertEqual(self.constructed, [])

    def test_wrong_model_sample_rate_never_passes_waveform(self):
        self.rate = 48000
        self.assert_failed("asr-sample-rate-unverified")
        self.assertIsNone(self.audio)

    def test_duration_mismatch_is_failure_and_own_buffer_cleared(self):
        self.duration = 15
        self.assert_failed("asr-result-invalid")
        np.testing.assert_array_equal(self.audio, np.zeros(4, dtype=np.float32))

    def test_partial_preserves_yielded_text(self):
        self.parts = ["原文", "片段"]
        self.break_after = True
        code, result = self.run_clip()
        self.assertEqual((code, result["state"], result["text"]), (0, "partial", "原文\n片段"))
        np.testing.assert_array_equal(self.audio, np.zeros(4, dtype=np.float32))

    def test_silence_distinct_from_failure(self):
        self.parts = []
        code, result = self.run_clip()
        self.assertEqual((code, result["state"], result["text"]), (0, "no_speech", ""))
        self.break_after = True
        self.assert_failed("asr-failed")

    def test_partial_empty_is_not_no_speech(self):
        self.parts = [" "]
        self.break_after = True
        self.assert_failed("asr-failed")

    def test_output_limit_not_silently_partial(self):
        self.parts = ["x"*voice.MAX_TEXT_CHARS, "more"]
        self.assert_failed("asr-output-limit")
        np.testing.assert_array_equal(self.audio, np.zeros(4, dtype=np.float32))

    def test_utf16_limit_matches_frontend(self):
        self.parts = ["😀" * (voice.MAX_TEXT_CHARS//2+1)]
        self.assert_failed("asr-output-limit")

    def test_segment_limit_fails_not_partial(self):
        self.parts = ["x"]*(voice.MAX_SEGMENTS+1)
        self.assert_failed("asr-output-limit")

    def test_legacy_file_and_word_timings_unchanged(self):
        class OldModel:
            def transcribe(self, path, **kw):
                assert path == "tone.wav" and isinstance(path, str)
                assert kw["word_timestamps"] and kw["vad_filter"]
                return iter([SimpleNamespace(start=0., end=1., text=" hello ",
                                            words=[SimpleNamespace(start=.1,end=.4,word=" hello ")])]), SimpleNamespace(duration=1.)
        cues, texts, _, err = self.worker._segment_cues(OldModel(), Path("tone.wav"), "auto", True)
        self.assertEqual(texts, ["hello"])
        self.assertEqual(cues, [{"start_ms":0,"end_ms":1000,"text":"hello",
                                  "words":[{"start_ms":100,"end_ms":400,"text":"hello"}]}])
        self.assertIsNone(err)


class ActualProcessTests(unittest.TestCase):
    def env(self):
        return {**{k: v for k,v in os.environ.items() if k in ("SYSTEMROOT","WINDIR","PATH","LANG","LC_ALL")},
                **ENV, "PYTHONDONTWRITEBYTECODE": "1"}

    def test_real_cli_refuses_argument_without_reading(self):
        r = subprocess.run([sys.executable,"-I","-B",str(WORKER),"not-a-file-argument"], input=b"",
                           capture_output=True, env=self.env(), timeout=10)
        self.assertEqual(r.returncode, 1)
        self.assertEqual(json.loads(r.stdout)["reason"], "arguments-not-accepted")
        self.assertNotIn(b"not-a-file-argument",r.stdout)

    def test_real_cli_rejects_malformed_pcm_in_pipe_without_model(self):
        r = subprocess.run([sys.executable,"-I","-B",str(WORKER)], input=b"garbage",
                           capture_output=True, env=self.env(), timeout=10)
        self.assertEqual(r.returncode, 1)
        self.assertEqual(json.loads(r.stdout)["reason"], "audio-size")
        self.assertEqual(r.stderr, b"")

    def test_real_cli_valid_pcm_but_unavailable_model_is_named_not_fake_success(self):
        # Isolated copy without any model declaration or runtime assets.
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            media = root/"workers/media"
            media.mkdir(parents=True)
            for p in (WORKER,CANONICAL):
                shutil.copyfile(p,media/p.name)
            r = subprocess.run([sys.executable,"-I","-B",str(media/WORKER.name)], input=CLIP,
                               capture_output=True, env=self.env(), timeout=10)
            self.assertEqual(r.returncode, 1)
            self.assertEqual(json.loads(r.stdout)["reason"], "asr-resource-unavailable")
            self.assertEqual(r.stderr, b"")

    def make_process_fixture(self, root: Path, slow=False):
        media = root/"workers/media"
        media.mkdir(parents=True)
        for p in (WORKER,CANONICAL):
            shutil.copyfile(p,media/p.name)
        model_dir(root/"runtime/models/asr")
        harness = root/"synthetic_model_launch.py"
        harness.write_text("""
import importlib.metadata, os, runpy, sys, time
from pathlib import Path
from types import SimpleNamespace
import numpy as np
ORIGINAL = importlib.metadata.version
importlib.metadata.version = lambda n: "1.2.1" if n == "faster-whisper" else ORIGINAL(n)
class FakeModel:
    feature_extractor = SimpleNamespace(sampling_rate=16000)
    def __init__(self, model_path, **kwargs):
        assert Path(model_path).name == "faster-whisper-base"
        assert kwargs == {"device":"cpu","compute_type":"int8","local_files_only":True}
    def transcribe(self, audio, **kwargs):
        assert isinstance(audio,np.ndarray) and audio.dtype == np.float32
        assert kwargs["vad_filter"]
        print("synthetic incidental engine log")
        assert audio.size == 4
        if SLOW:
            # Synthetic evidence that this child actually reached model inference
            # before the outer process deadline; not a real worker diagnostic.
            os.write(2,b"synthetic-model-entered\\n")
            time.sleep(60)
        return iter([SimpleNamespace(start=0.,end=audio.size/16000,text="synthetic review text")]), SimpleNamespace(duration=audio.size/16000)
sys.modules["faster_whisper"] = SimpleNamespace(WhisperModel=FakeModel)
def reject_egress_or_file_writes(event, args):
    if event == "socket.connect":
        raise AssertionError("synthetic child attempted network connection")
    if event == "open":
        _, mode, flags = args
        if isinstance(flags,int) and flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND):
            raise AssertionError("synthetic child attempted file write")
        if isinstance(mode,str) and any(c in mode for c in "wax+"):
            raise AssertionError("synthetic child attempted file write")
sys.addaudithook(reject_egress_or_file_writes)
target = Path(__file__).parent/"workers/media/worker_voice_draft.py"
sys.argv = [str(target)]
runpy.run_path(str(target),run_name="__main__")
""".replace("if SLOW:",f"if {slow!r}:"), encoding="utf-8")
        return harness

    def inventory(self, root):
        return {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest()
                for p in root.rglob("*") if p.is_file()}

    def test_real_process_one_shot_with_stand_in_model_no_file_changes(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            harness = self.make_process_fixture(root)
            before = self.inventory(root)
            r = subprocess.run([sys.executable,"-I","-B",str(harness)], input=CLIP,
                               capture_output=True, env=self.env(), cwd=root, timeout=10)
            self.assertEqual(r.returncode, 0, r.stderr)
            receipt = json.loads(r.stdout)
            self.assertEqual(receipt["state"],"complete")
            self.assertEqual(receipt["text"],"synthetic review text")
            self.assertEqual(r.stdout.count(b"\n"),1)
            self.assertEqual(r.stderr,b"")
            self.assertEqual(before,self.inventory(root))

    def test_process_deadline_kill_and_reap_with_no_audio_file(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            harness = self.make_process_fixture(root, slow=True)
            before = self.inventory(root)
            proc = subprocess.Popen([sys.executable,"-I","-B",str(harness)], stdin=subprocess.PIPE,
                                    stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=self.env(),cwd=root)
            try:
                # This is a real OS process timeout/kill/reap with synthetic
                # model. Future Rust Host cancellation itself is not implemented.
                with self.assertRaises(subprocess.TimeoutExpired):
                    proc.communicate(CLIP,timeout=2)
                proc.kill()
                out, err = proc.communicate(timeout=5)
                self.assertNotEqual(proc.returncode,0)
                self.assertEqual(out,b"")
                self.assertEqual(err,b"synthetic-model-entered\n")
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.communicate(timeout=5)
            self.assertEqual(before,self.inventory(root))


if __name__ == "__main__":
    unittest.main()
