"""In-memory speech contract checks. No installed engine or model is used."""
from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import os
import struct
import subprocess
import sys
import wave
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "services/python-workers/speech/xiaoqi_tts.py"


@pytest.fixture
def worker():
    spec = importlib.util.spec_from_file_location("synthetic_xiaoqi", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def request(text, *, escaped=False):
    return json.dumps({"text": text}, ensure_ascii=escaped).encode()


def call(worker, raw, args=None):
    output, errors = io.BytesIO(), io.BytesIO()
    if args is None:
        args = ["--model-dir", "synthetic"]
    status = worker.serve(args, io.BytesIO(raw), output, errors)
    return status, output.getvalue(), errors.getvalue()


def test_unicode_boundary_and_complete_pcm(worker, monkeypatch):
    text = "栖𠀀" * 200
    fake = Mock(return_value=iter([[-1.0, 0.0], [1.0, 0.25]]))
    monkeypatch.setattr(worker, "_generate", fake)
    code, payload, error = call(worker, request(text, escaped=True))
    fake.assert_called_once_with(Path("synthetic"), text)
    assert (code, error) == (0, b"")
    assert len(payload) == 44 + 8
    with wave.open(io.BytesIO(payload)) as wav:
        assert wav.getparams()[:5] == (1, 2, 24000, 4, "NONE")
        assert struct.unpack("<4h", wav.readframes(4)) == (-32768, 0, 32767, 8192)


@pytest.mark.parametrize(
    "raw",
    [
        b"", b"\xff", b"[]", b"null", b"{}", b'{"text":"x","text":"y"}',
        b'{"text":"x","voice":"zm_010"}', b'{"text":"x"}\n{"text":"y"}',
        b'{"text":"\\ud800"}', b'{"text":23}', b'{"text":false}',
        b" " * 9000 + request("x"), request(""), request(" \n\t"), request("a\0"),
        request("𠀀" * 401),
    ],
)
def test_invalid_request_before_model(worker, monkeypatch, raw):
    engine = Mock()
    monkeypatch.setattr(worker, "_generate", engine)
    assert call(worker, raw) == (1, b"", b"xiaoqi_invalid_request\n")
    engine.assert_not_called()


def test_fixed_voice_and_local_only_boundary(worker):
    assert worker.WEIGHTS == "kokoro-v1_1-zh.pth"
    assert worker.VOICE == "voices/zf_001.pt"
    assert worker.RATE * 120 == worker.MAX_SAMPLES == 2_880_000
    for root in ("models", "//untrusted/share", r"\\untrusted\share"):
        assert call(worker, request("本地"), ["--model-dir", root]) == (
            1, b"", b"xiaoqi_model_unavailable\n",
        )
    assert call(worker, request("本地"), ["--voice", "zm_010"])[2] == b"xiaoqi_invalid_request\n"
    assert call(worker, request("本地"), [])[2] == b"xiaoqi_invalid_request\n"


def test_digest_mismatch_fails_closed(worker):
    fake = Mock()
    fake.open.return_value = io.BytesIO(b"different voice")
    with pytest.raises(worker.SpeechError, match="xiaoqi_model_unavailable"):
        worker._verified(fake, worker.VOICE_SHA256)


@pytest.mark.parametrize("chunks", [[], [[]], [[0.1], []], [[float("inf")]], [[float("nan")]]])
def test_empty_or_invalid_audio_never_returns_partial_file(worker, monkeypatch, chunks):
    monkeypatch.setattr(worker, "_generate", Mock(return_value=chunks))
    assert call(worker, request("材料")) == (1, b"", b"xiaoqi_synthesis_failed\n")


def test_sample_limit_counts_all_chunks(worker, monkeypatch):
    monkeypatch.setattr(worker, "MAX_SAMPLES", 3)
    monkeypatch.setattr(worker, "_generate", Mock(return_value=[[0.5], [0.1, 0.2]]))
    assert call(worker, request("三"))[0] == 0
    monkeypatch.setattr(worker, "_generate", Mock(return_value=[[0.5], [0.1, 0.2, 0.3]]))
    assert call(worker, request("四")) == (1, b"", b"xiaoqi_audio_too_long\n")


def test_no_partial_output_or_exception_detail(worker, monkeypatch):
    def broken(root, text):
        yield [0.5]
        raise RuntimeError(f"{root} {text}")

    monkeypatch.setattr(worker, "_generate", broken)
    assert call(worker, request("秘密材料")) == (1, b"", b"xiaoqi_synthesis_failed\n")


def test_offline_guards(worker, monkeypatch):
    worker._offline("open", ("config.json", "rb", os.O_RDONLY))
    for event, args in [
        ("open", ("file", "wb", os.O_CREAT | os.O_WRONLY)),
        ("socket.connect", ()), ("socket.getaddrinfo", ()),
        ("subprocess.Popen", ()), ("os.mkdir", ()), ("os.remove", ()),
    ]:
        with pytest.raises(PermissionError):
            worker._offline(event, args)
    spacy = SimpleNamespace(util=SimpleNamespace(is_package=lambda _: False))
    misaki = SimpleNamespace(en=Mock())
    monkeypatch.setitem(sys.modules, "spacy", spacy)
    monkeypatch.setitem(sys.modules, "misaki", misaki)
    with pytest.raises(worker.SpeechError, match="xiaoqi_dependencies_unavailable"):
        worker._english()("English")
    misaki.en.G2P.assert_not_called()


def test_missing_dependency_without_fallback(worker, monkeypatch):
    monkeypatch.setattr(worker, "_files", Mock(return_value=({}, Path("w"), Path("v"))))
    monkeypatch.setitem(sys.modules, "jieba", None)
    assert call(worker, request("朗读")) == (1, b"", b"xiaoqi_dependencies_unavailable\n")


def test_kokoro_contract_full_sequence_and_unknown_token(worker, monkeypatch):
    root = Path("synthetic")
    weights, voice = root / worker.WEIGHTS, root / worker.VOICE
    settings = {"vocab": {"中": 1, "文": 2}}
    monkeypatch.setattr(worker, "_files", Mock(return_value=(settings, weights, voice)))
    model = Mock(context_length=6, vocab=settings["vocab"])
    model.to.return_value.eval.return_value = model
    pack = [object()] * 5
    torch = SimpleNamespace(load=Mock(return_value=pack), inference_mode=contextlib.nullcontext)
    tokenizer = SimpleNamespace(initialized=True)
    kokoro = SimpleNamespace(KModel=Mock(return_value=model), KPipeline=Mock())
    kokoro.KPipeline.return_value.g2p = lambda text: (text, None)
    audio = Mock(ndim=1)
    audio.numel.return_value = 1
    audio.detach.return_value.cpu.return_value.tolist.return_value = [0.2]
    kokoro.KPipeline.infer.return_value = SimpleNamespace(audio=audio)
    monkeypatch.setitem(sys.modules, "jieba", SimpleNamespace(dt=tokenizer))
    monkeypatch.setitem(sys.modules, "torch", torch)
    monkeypatch.setitem(sys.modules, "kokoro", kokoro)
    text = "中文" * 170 + "\n" + "文" * 59
    status, sound, err = call(worker, request(text))
    assert (status, err) == (0, b"")
    kokoro.KModel.assert_called_once_with(repo_id=worker.REPO, config=settings, model=str(weights))
    torch.load.assert_called_once_with(str(voice), map_location="cpu", weights_only=True)
    assert kokoro.KPipeline.call_args.kwargs["model"] is False
    assert kokoro.KPipeline.call_args.kwargs["lang_code"] == "z"
    calls = kokoro.KPipeline.infer.call_args_list
    assert all(c.args[2] is pack and len(c.args[1]) <= 4 for c in calls)
    assert "".join(c.args[1] for c in calls) == text.replace("\n", "")
    with wave.open(io.BytesIO(sound)) as wav:
        assert wav.getnframes() == len(calls)
    assert call(worker, request("中文\n❓")) == (1, b"", b"xiaoqi_unsupported_text\n")


def test_embedded_worker_suppresses_dependency_logs():
    # Exercise the same isolated interpreter and pipes as the host. Replace
    # only the generator in memory, so no package or voice is opened.
    source = SCRIPT.read_text(encoding="utf-8")
    assert len(source.encode("utf-16-le")) < 48_000
    shim = f'__name__="fake_engine"\nexec({source!r})\n' + """
def fixture(root, text):
    assert os.environ["HF_HUB_OFFLINE"] == "1"
    os.write(1, b"native stdout")
    os.write(2, b"native stderr")
    print(text)
    yield [0.125]
_generate = fixture
raise SystemExit(main())
"""
    proc = subprocess.run(
        [sys.executable, "-I", "-B", "-X", "utf8", "-c", shim, "--model-dir", "synthetic"],
        input=request("不应回显"), capture_output=True, timeout=15, check=False,
    )
    assert (proc.returncode, proc.stderr) == (0, b"")
    assert proc.stdout[:4] == b"RIFF"
    assert len(proc.stdout) == 46
