import importlib.util
import json
import shutil
from pathlib import Path
from types import SimpleNamespace

import pytest


@pytest.mark.parametrize(
    "mode",
    [
        "success",
        "no_audio",
        "empty_asr",
        "visual_fail",
        "visual_http",
        "frame_mismatch",
        "not_configured",
        "no_model",
        "invalid_cue",
        "asr_timeout",
        "asr_processing_partial",
        "default_local",
        "visual_truncated",
        "sdk_success",
        "sdk_failure",
        "sdk_missing_instance",
        "explicit_http",
        "disabled_by_settings",
        "asr_disabled_by_settings",
        "fixed_ollama",
    ],
)
def test_video_stages_preserve_available_results(tmp_path, monkeypatch, mode):
    spec = importlib.util.spec_from_file_location(
        "video",
        Path(__file__).resolve().parents[2] / "services/python-workers/media/worker_video.py",
    )
    worker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)
    caption_worker = worker._load_worker(
        "caption_for_diagnostics", Path(__file__).resolve().parents[2] / "services/python-workers/vision/worker_caption.py"
    )
    caption_calls = []
    sdk_calls = []
    source = tmp_path / "video.mp4"
    source.write_bytes(b"video fixture")
    image = tmp_path / "frame.jpg"
    image.write_bytes(b"frame fixture")
    sha = worker._sha256(image)
    frame_pts = 125 if mode in {"success", "not_configured"} else None
    timing_precision = "container_pts" if frame_pts is not None else "approximate"
    decoded = {
        "duration_ms": 83081,
        "audio_wav": None if mode == "no_audio" else {"path": "controlled.wav"},
        "frames": [
            {
                "path": str(image),
                "sha256": "0" * 64 if mode == "frame_mismatch" else sha,
                "offset_ms": 0,
                "sampling_seek_requested_ms": 0,
                "actual_pts_ms": frame_pts,
                "timing_precision": timing_precision,
            }
        ],
        "frame_errors": [],
        "loss_receipt": {},
    }
    if mode == "sdk_missing_instance":
        decoded["frames"].append({**decoded["frames"][0], "sampling_seek_requested_ms": 100,
                                  "offset_ms": 100})
    monkeypatch.setattr(worker, "_ffmpeg", lambda: "controlled-ffmpeg")
    monkeypatch.setattr(worker, "_probe_duration", lambda *a: 83081)
    monkeypatch.setattr(worker, "extract", lambda *a, **k: decoded)
    cue = {
        "start_ms": 87290 if mode == "invalid_cue" else 0,
        "end_ms": 88290 if mode == "invalid_cue" else 1000,
        "text": "ASR original",
    }

    def asr(*a):
        assert mode != "asr_disabled_by_settings", "disabled ASR must not run"
        if mode == "asr_timeout":
            raise TimeoutError("controlled ASR timeout")
        return {
            "text": "" if mode == "empty_asr" else "ASR original",
            "cues": [cue] if mode != "empty_asr" else [],
            "raw_cues": [cue],
            "alignment_issues": [],
            "alignment_status": "complete",
            "processing_status": "partial" if mode == "asr_processing_partial" else "complete",
            "processing_error": {"stage":"segment_iteration","error_type":"RuntimeError"} if mode == "asr_processing_partial" else None,
            "loss_receipt": {},
        }

    def caption(*a, **k):
        caption_calls.append(True)
        if mode == "fixed_ollama":
            assert k["model"] == "requested-model"
            assert k["endpoint_override"]["base"] == "http://127.0.0.1:1235"
            assert k["endpoint_override"]["protocol"] == "ollama"
        if mode == "default_local":
            assert k["model"] == "requested-model"
            assert k["endpoint_override"]["base"] == "http://127.0.0.1:1234/v1"
        if mode == "visual_fail":
            raise RuntimeError("controlled failure")
        if mode == "visual_http":
            raise caption_worker.CaptionError("http_response", "controlled provider error", http_status=503)
        return {
            "description": "independent visual output",
            "engine_receipt": {
                "actual_model": "actual-model",
                "requested_model": "requested-model",
                "finish_reason": "stop",
                "completion_state": "partial" if mode == "visual_truncated" else "complete",
            },
        }

    def sdk_node():
        if mode in {"sdk_success", "sdk_failure", "sdk_missing_instance"}:
            return Path("controlled-node.exe")
        assert mode != "explicit_http", "an explicit endpoint must bypass SDK discovery"
        return None

    def describe_sdk(node, image, sha, caption, timeout_s, model):
        assert model == "requested-model"
        sdk_calls.append((node, image, sha, timeout_s))
        if mode == "sdk_missing_instance":
            raise caption.CaptionError("model_unavailable", "controlled preflight refusal")
        if mode == "sdk_failure":
            raise caption.CaptionError("transport_timeout", "controlled SDK timeout")
        return {
            "description": "sampled by SDK",
            "engine_receipt": {"actual_model": model,
                               "completion_state": "complete", "protocol": "lmstudio-sdk"},
        }

    monkeypatch.setattr(worker, "_vision_sdk_node", sdk_node)
    monkeypatch.setattr(worker, "_describe_sdk_frame", describe_sdk)
    monkeypatch.setattr(worker, "_run_asr", asr)
    monkeypatch.setattr(
        worker,
        "_load_worker",
        lambda name, path: (
            SimpleNamespace(extract=asr)
            if name == "video_asr"
            else SimpleNamespace(describe=caption, CaptionError=caption_worker.CaptionError,
                                 OPENAI_BASE="http://127.0.0.1:1234/v1")
        ),
    )
    monkeypatch.setenv("ARCHEAXIS_CAPTION_ENDPOINT", "http://127.0.0.1:1234/v1")
    monkeypatch.setenv("ARCHEAXIS_CAPTION_PROTOCOL", "openai")
    monkeypatch.setenv(
        "ARCHEAXIS_CAPTION_MODEL", "" if mode == "no_model" else "requested-model"
    )
    if mode == "asr_disabled_by_settings":
        monkeypatch.setenv("ARCHEAXIS_ASR_BLOCKED","MODEL_PURPOSE_DISABLED")
    if mode == "disabled_by_settings":
        monkeypatch.setenv("ARCHEAXIS_CAPTION_BLOCKED","MODEL_PURPOSE_DISABLED")
    if mode == "fixed_ollama":
        monkeypatch.setenv("ARCHEAXIS_CAPTION_FIXED","1")
        monkeypatch.setenv("ARCHEAXIS_CAPTION_ENDPOINT","http://127.0.0.1:1235")
        monkeypatch.setenv("ARCHEAXIS_CAPTION_PROTOCOL","ollama")
    if mode == "not_configured":
        monkeypatch.setenv("ARCHEAXIS_CAPTION_ENDPOINT", "http://example.invalid/v1")
    if mode in {"default_local", "sdk_success", "sdk_failure", "sdk_missing_instance"}:
        for key in ["ARCHEAXIS_CAPTION_ENDPOINT", "ARCHEAXIS_CAPTION_PROTOCOL"]:
            monkeypatch.delenv(key)
    result = worker.extract_job(source, tmp_path, None, "auto", "cpu")
    assert result["text"] == (
        "" if mode in {"no_audio", "empty_asr", "asr_timeout", "asr_disabled_by_settings"} else "ASR original"
    )
    assert result["source_sha256"] == worker._sha256(source)
    assert result["loss_receipt"]["params"]["sampling"]["continuous_coverage"] is False
    assert result["loss_receipt"]["params"]["sampling"]["actual_pts_available"] is (frame_pts is not None)
    if mode in {"success", "default_local", "explicit_http", "sdk_missing_instance", "fixed_ollama"}:
        assert result["pipeline_state"] == "succeeded"
        item = result["visual_results"][0]
        assert item["frame_sha256"] == sha and item["source_sha256"] == worker._sha256(source)
        assert item["sampling_seek_requested_ms"] == 0
        assert item["actual_pts_ms"] == frame_pts and item["timing_precision"] == timing_precision
        assert item["engine_receipt"]["actual_model"] == "actual-model"
    elif mode == "sdk_success":
        assert result["pipeline_state"] == "succeeded"
        assert result["visual_results"][0]["description"] == "sampled by SDK"
        assert result["visual_results"][0]["engine_receipt"]["protocol"] == "lmstudio-sdk"
    else:
        assert result["pipeline_state"] == "partial"
    if mode == "asr_disabled_by_settings":
        assert result["stages"]["asr"]["reason"] == "MODEL_PURPOSE_DISABLED"
        assert result["stages"]["visual"]["state"] == "succeeded"
        assert caption_calls == [True]
    if mode == "disabled_by_settings":
        assert not sdk_calls and not caption_calls
        assert result["stages"]["visual"]["reason"] == "MODEL_PURPOSE_DISABLED"
        assert result["stages"]["asr"]["state"] == "succeeded"
    if mode == "fixed_ollama":
        assert caption_calls == [True] and not sdk_calls
        assert result["visual_results"][0]["visual_transport"] == "ollama"
    if mode == "no_model":
        assert not sdk_calls and not caption_calls
        assert result["stages"]["visual"]["reason"] == "model_not_selected"
    if mode in {"sdk_success", "sdk_failure"}:
        assert sdk_calls == [(Path("controlled-node.exe"), image, sha, 60)]
        assert not caption_calls
        sampling = result["loss_receipt"]["params"]["sampling"]
        assert (sampling["visual_timeout_seconds"], sampling["visual_transports"]) == (60, ["lmstudio-sdk"])
    if mode == "sdk_failure":
        assert result["visual_results"][0]["caption_error_code"] == "transport_timeout"
        assert result["stages"]["asr"]["state"] == "succeeded"
    if mode == "sdk_missing_instance":
        assert sdk_calls == [(Path("controlled-node.exe"), image, sha, 60)]
        assert caption_calls == [True, True]
        first, second = result["visual_results"]
        assert first["visual_sdk_preflight"] == "model_unavailable"
        assert "visual_sdk_preflight" not in second
        assert first["visual_transport"] == second["visual_transport"] == "openai"
        assert result["loss_receipt"]["params"]["sampling"]["visual_transports"] == ["openai"]
    if mode == "explicit_http":
        assert caption_calls == [True] and not sdk_calls
        assert result["loss_receipt"]["params"]["sampling"]["visual_timeout_seconds"] == 30
    if mode == "asr_processing_partial":
        assert result["stages"]["asr"]["state"] == "partial"
        assert result["stages"]["asr"]["reason"] == "asr_processing_interrupted"
        assert result["stages"]["asr"]["processing_error"] == {"stage":"segment_iteration","error_type":"RuntimeError"}
        assert result["cues"] == [cue]
    if mode in {"frame_mismatch", "visual_fail"}:
        assert result["visual_results"][0]["state"] == "failed"
    if mode == "visual_http":
        [item] = result["visual_results"]
        assert caption_calls == [True]
        assert (item["state"], item["reason"], item["caption_error_code"], item["caption_http_status"]) == (
            "failed", "visual_sample_failed", "http_response", 503
        )
        assert result["stages"]["asr"]["state"] == "succeeded"
        assert result["stages"]["visual"]["state"] == "failed"
    if mode == "visual_truncated":
        assert result["visual_results"][0]["state"] == "partial"
        assert result["visual_results"][0]["description"] == "independent visual output"
    if mode == "invalid_cue":
        assert result["cues"] == [] and result["raw_cues"][0]["start_ms"] == 87290
        assert result["alignment_issues"][0]["location_status"] == "unlocated"


def test_video_keeps_a_cue_inside_the_asr_declared_vad_pad(tmp_path, monkeypatch):
    """The ASR receipt declares the pad it tolerated; the video lane must not discard it again."""
    spec = importlib.util.spec_from_file_location(
        "video_vad_tolerance",
        Path(__file__).resolve().parents[2] / "services/python-workers/media/worker_video.py",
    )
    worker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)
    source = tmp_path / "video.mp4"
    source.write_bytes(b"video fixture")
    cue = {"start_ms": 0, "end_ms": 4640, "text": "Learning evidence anchor.", "raw_index": 0}
    decoded = {"duration_ms": 4500, "audio_wav": {"path": "controlled.wav"}, "frames": [],
               "frame_errors": [], "loss_receipt": {}}

    def asr(*_args):
        return {"text": cue["text"], "cues": [cue], "raw_cues": [cue], "alignment_issues": [],
                "alignment_status": "complete", "processing_status": "complete",
                "processing_error": None,
                "loss_receipt": {"params": {"cue_duration_tolerance_ms": 400}}}

    monkeypatch.setattr(worker, "_ffmpeg", lambda: "controlled-ffmpeg")
    monkeypatch.setattr(worker, "_probe_duration", lambda *a: 4500)
    monkeypatch.setattr(worker, "extract", lambda *a, **k: decoded)
    monkeypatch.setattr(worker, "_run_asr", asr)
    monkeypatch.setattr(worker, "_load_worker", lambda name, path: SimpleNamespace(
        OPENAI_BASE="http://127.0.0.1:1234/v1", OPENAI_MODEL="controlled-model"))
    monkeypatch.setenv("ARCHEAXIS_CAPTION_ENDPOINT", "http://example.invalid/v1")
    result = worker.extract_job(source, tmp_path, None, "auto", "cpu")
    assert result["cues"] == [{**cue, "end_beyond_duration_ms": 140}]
    assert result["alignment_issues"] == []


def test_asr_subprocess_timeout_is_real_and_bounded(tmp_path, monkeypatch):
    import subprocess
    import time

    spec = importlib.util.spec_from_file_location(
        "video_timeout",
        Path(__file__).resolve().parents[2] / "services/python-workers/media/worker_video.py",
    )
    worker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)
    monkeypatch.setattr(worker, "__file__", str(tmp_path / "worker_video.py"))
    (tmp_path / "worker_transcribe.py").write_text("import time;time.sleep(10)", encoding="utf-8")
    started = time.monotonic()
    with pytest.raises(subprocess.TimeoutExpired):
        worker._run_asr("owned-fixture.wav", None, "auto", "cpu", 0.2)
    assert time.monotonic() - started < 3


@pytest.mark.parametrize("fault", ["audio_timeout", "frame_timeout", "budget_exhausted"])
def test_decode_timeout_returns_existing_artifacts(tmp_path, monkeypatch, fault):
    import subprocess
    import time

    spec = importlib.util.spec_from_file_location(
        "video_decode",
        Path(__file__).resolve().parents[2] / "services/python-workers/media/worker_video.py",
    )
    worker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)
    source = tmp_path / "test.mp4"
    source.write_bytes(b"owned synthetic video")
    monkeypatch.setattr(worker, "_ffmpeg", lambda: "controlled-ffmpeg")
    calls = []

    def run(command, **kwargs):
        calls.append(command)
        audio = "-vn" in command
        if (audio and fault == "audio_timeout") or (not audio and fault == "frame_timeout"):
            raise subprocess.TimeoutExpired(command, kwargs["timeout"])
        Path(command[-1]).write_bytes(b"controlled decoded artifact")
        return SimpleNamespace(returncode=0)

    monkeypatch.setattr(worker.subprocess, "run", run)
    result = worker.extract(
        source,
        tmp_path / "decoded",
        10000,
        3,
        deadline=time.monotonic() + (-1 if fault == "budget_exhausted" else 20),
        known_duration_ms=30000,
    )
    if fault == "audio_timeout":
        assert result["audio_wav"] is None and len(result["frames"]) == 3
        assert result["decode_errors"][0]["reason"] == "audio_decode_timeout"
    elif fault == "frame_timeout":
        assert result["audio_wav"] is not None and result["frames"] == []
        assert len(result["frame_errors"]) == 3
    else:
        assert not calls and result["audio_wav"] is None
        assert len(result["frame_errors"]) == 3


def test_truncated_visual_response_keeps_available_description(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location(
        "caption_partial", Path(__file__).resolve().parents[2] / "services/python-workers/vision/worker_caption.py"
    )
    caption = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(caption)
    image = tmp_path / "controlled.jpg"
    image.write_bytes(b"controlled model response fixture, not image decoding evidence")
    endpoint = {"protocol": "openai", "base": "http://127.0.0.1:1234/v1", "model": "controlled-model"}

    def call(actual_endpoint, model, encoded, timeout, *, receipt=None):
        assert actual_endpoint == endpoint
        receipt.update(actual_model="controlled-model", requested_model=model, finish_reason="length")
        return "available partial description"

    monkeypatch.setattr(caption, "_call", call)
    result = caption.describe(image, require_identity=True, endpoint_override=endpoint)
    assert result["description"] == "available partial description"
    assert result["engine_receipt"]["completion_state"] == "partial"


def test_video_duration_uses_precise_probe_instead_of_rounded_console_duration(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location(
        "video_duration", Path(__file__).resolve().parents[2] / "services/python-workers/media/worker_video.py"
    )
    worker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)
    probe = tmp_path / "ffprobe.exe"
    probe.write_bytes(b"controlled probe identity fixture")

    def run(argv, **kwargs):
        assert argv[0] == str(probe)
        assert "format=duration" in argv
        return SimpleNamespace(returncode=0, stdout='{"format":{"duration":"83.046000"}}')

    monkeypatch.setattr(worker.subprocess, "run", run)
    assert worker._probe_duration(str(tmp_path / "ffmpeg.exe"), tmp_path / "source.mp4") == 83046



@pytest.mark.parametrize(("case", "finish", "error"), [
    ("stop", "stop", None),
    ("length", "length", None),
    ("wrong_model", None, "response_identity_unverified"),
    ("wrong_key", None, "response_identity_unverified"),
    ("missing_model", None, "model_unavailable"),
    ("upload_timeout", None, "transport_timeout"),
])
def test_video_sdk_child_uses_exact_bytes_and_returns_only_final_content(tmp_path, monkeypatch, case, finish, error):
    node = shutil.which("node")
    if node is None:
        pytest.skip("Node is needed for the offline SDK child contract test")
    root = Path(__file__).resolve().parents[2] / "services/python-workers"
    spec = importlib.util.spec_from_file_location("video_sdk_child", root / "media/worker_video.py")
    worker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(worker)
    caption = worker._load_worker("caption_sdk_child", root / "vision/worker_caption.py")

    media = tmp_path / "workers/media"
    media.mkdir(parents=True)
    worker.__file__ = str(media / "worker_video.py")
    shutil.copyfile(root / "media/lmstudio_video_caption.mjs", media / "lmstudio_video_caption.mjs")
    sdk = tmp_path / "workers/machine/lmstudio-sdk/node_modules/@lmstudio/sdk"
    (sdk / "dist").mkdir(parents=True)
    (sdk / "package.json").write_text('{"name":"@lmstudio/sdk","version":"2.0.0"}', encoding="utf-8")
    (sdk / "dist/index.mjs").write_text(r"""
export class LMStudioClient {
  constructor(config) {
    if (config.baseUrl !== 'ws://127.0.0.1:1234' || process.env.NODE_OPTIONS)
      throw Error('wrong endpoint or inherited Node options');
    const model = 'my-vision/instance';
    const expected = EXPECTED_PROMPT;
    const test = CASE;
    const respond = async (prompt, settings) => {
      if (settings.maxTokens !== 400 || !settings.signal || prompt[0].content !== expected
          || prompt[0].images[0] !== 'verified-handle') throw Error('invalid prediction arguments');
      return {content: 'full with private thinking', nonReasoningContent: 'visible final description',
        stats: {stopReason: test === 'length' ? 'maxPredictedTokensReached' : 'eosFound'},
        modelInfo: {identifier: test === 'wrong_model' ? 'not-selected' : model,
                    modelKey: test === 'wrong_key' ? 'wrong' : 'loaded-vision-key'}};
    };
    this.llm = {listLoaded: async () => [{identifier: test === 'missing_model' ? 'other-instance' : model,
      modelKey: 'loaded-vision-key', respond}]};
    this.files = {prepareImageBase64: async (name, image) => {
      if (name !== 'frame.jpg' || Buffer.from(image, 'base64').toString() !== 'exact-frame')
        throw Error('wrong frame');
      if (test === 'upload_timeout') await new Promise(() => {});
      return 'verified-handle';
    }};
  }
}
""".replace("EXPECTED_PROMPT", json.dumps(caption.PROMPT_TEMPLATE)).replace("CASE", json.dumps(case)),
        encoding="utf-8")
    frame = media / "opaque-input.jpg"
    frame.write_bytes(b"exact-frame")
    # The explicit bundled subprocess must not accept a parent customization.
    monkeypatch.setenv("NODE_OPTIONS", "intentionally-invalid-do-not-inherit")
    args = Path(node), frame, worker._sha256(frame), caption, 1.2 if case == "upload_timeout" else 5, "my-vision/instance"
    if error:
        with pytest.raises(caption.CaptionError) as caught:
            worker._describe_sdk_frame(*args)
        assert caught.value.code == error
    else:
        result = worker._describe_sdk_frame(*args)
        assert result["description"] == "visible final description"
        receipt = result["engine_receipt"]
        assert receipt["actual_model"] == receipt["requested_model"] == "my-vision/instance"
        assert receipt["finish_reason"] == finish
        assert receipt["completion_state"] == ("complete" if finish == "stop" else "partial")
