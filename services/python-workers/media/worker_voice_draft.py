#!/usr/bin/env python3
"""One-shot, opt-in *local* voice draft worker; not registered as a Core route.

The future authenticated Host launches this exact script in its existing
local interpreter, with a verified saved ASR binding and private stdin/stdout.
The only input is canonical 16 kHz mono PCM16 WAV bytes on stdin; close stdin
after writing one clip. No file path, URL, source/job ID, prompt or command
arguments are accepted. Nothing is imported into the knowledge library.

Audio lives in this short-lived process only. There is no audio staging or
storage. The Host must own the deadline, kill/reap on cancel, discard stderr
and stale results, and recheck its original workspace/configuration identity.
This worker is not an authentication boundary or proof of native capture.
"""

from __future__ import annotations

import contextlib
import importlib.metadata
import importlib.util
import io
import json
import math
import os
import re
import struct
import sys
from pathlib import Path
from typing import BinaryIO, Mapping

SCHEMA = "archeaxis.voice-draft.local/v1"
ENGINE_VERSION = "1.2.1"  # Exact current uv.lock revision with ndarray input.
SAMPLE_RATE = 16_000
MAX_SECONDS = 15
MAX_SAMPLES = SAMPLE_RATE * MAX_SECONDS
MAX_TEXT_CHARS = 12_000
MAX_SEGMENTS = 128
WAV_HEADER = struct.Struct("<4sI4s4sIHHIIHH4sI")
MAX_WAV_BYTES = WAV_HEADER.size + MAX_SAMPLES * 2
SELECTABLE = frozenset(("installed", "faster-whisper-base", "faster-whisper-large-v3-turbo"))
KNOWN_BUNDLED = frozenset(("faster-whisper-base", "faster-whisper-small",
                          "faster-whisper-tiny", "faster-whisper-large-v3-turbo"))
REQUEST_ID = "ARCHEAXIS_VOICE_DRAFT_REQUEST_ID"
PIN = "ARCHEAXIS_ASR_CONFIG_PIN"
SELECTION = "ARCHEAXIS_ASR_SELECTION"


class VoiceDraftError(Exception):
    """Only fixed, user-safe reason codes are returned across the process pipe."""


class _Discard(io.TextIOBase):
    def write(self, value: str) -> int:
        return len(value)


def _identity(env: Mapping[str, str]) -> tuple[str, str, str]:
    request_id = env.get(REQUEST_ID, "")
    pin = env.get(PIN, "")
    selected = env.get(SELECTION, "")
    if not re.fullmatch(r"[0-9a-f]{32}", request_id) or not re.fullmatch(r"[0-9a-f]{64}", pin):
        raise VoiceDraftError("binding-invalid")
    if env.get("ARCHEAXIS_ASR_BLOCKED", "").strip() or selected == "disabled":
        raise VoiceDraftError("asr-disabled")
    if selected not in SELECTABLE:
        raise VoiceDraftError("asr-unbound")
    if env.get("ARCHEAXIS_ASR_MODEL_DIR", "").strip():
        raise VoiceDraftError("asr-override-refused")
    return request_id, pin, selected


def _decode_pcm_wav(encoded: bytes):
    """Validate the exact canonical header and actual byte length, never trust a claim."""
    if not isinstance(encoded, bytes) or not WAV_HEADER.size < len(encoded) <= MAX_WAV_BYTES:
        raise VoiceDraftError("audio-size")
    riff, riff_size, wave, fmt, fmt_size, format_id, channels, rate, byte_rate, align, bits, data, data_size = WAV_HEADER.unpack_from(encoded)
    if ((riff, wave, fmt, data) != (b"RIFF", b"WAVE", b"fmt ", b"data")
            or (fmt_size, format_id, channels, rate, byte_rate, align, bits)
            != (16, 1, 1, SAMPLE_RATE, SAMPLE_RATE * 2, 2, 16)
            or riff_size != len(encoded) - 8 or data_size != len(encoded) - WAV_HEADER.size
            or data_size % 2 or not 0 < data_size // 2 <= MAX_SAMPLES):
        raise VoiceDraftError("audio-format")
    try:
        import numpy as np
    except ImportError as exc:
        raise VoiceDraftError("asr-dependency-unavailable") from exc
    waveform = np.frombuffer(encoded, dtype="<i2", offset=WAV_HEADER.size).astype(np.float32)
    waveform /= np.float32(32768.0)
    return waveform


def _load_canonical_worker():
    # The sibling is fixed by the source bundle; no path is accepted from input.
    path = Path(__file__).resolve().with_name("worker_transcribe.py")
    spec = importlib.util.spec_from_file_location("archeaxis_voice_draft_asr", path)
    if spec is None or spec.loader is None:
        raise VoiceDraftError("asr-worker-unavailable")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _resource_name(model_dir: Path, model_source: str, selected: str) -> str:
    if model_source == "configured_bundled":
        resource = model_dir.name
        if resource not in KNOWN_BUNDLED:
            raise VoiceDraftError("asr-resource-unavailable")
    elif model_source.startswith("configured_declared:"):
        resource = model_source.removeprefix("configured_declared:")
        if resource not in SELECTABLE - {"installed"}:
            raise VoiceDraftError("asr-resource-unavailable")
    else:
        raise VoiceDraftError("asr-resource-unavailable")
    if selected != "installed" and resource != selected:
        raise VoiceDraftError("asr-binding-mismatch")
    return resource


def _transcribe(waveform, selected: str) -> tuple[str, str, str]:
    # This is a one-shot process, so offline library settings do not leak into
    # other product workers. No model download or remote provider fallback.
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    try:
        worker = _load_canonical_worker()
    except Exception as exc:
        raise VoiceDraftError("asr-worker-unavailable") from exc
    # Reuse the existing explicit selection resolver, including the required
    # local model.bin/config/tokenizer guards. Never use its legacy default path.
    try:
        model_dir, model_source = worker._resolve_model(None)
        resource = _resource_name(model_dir, model_source, selected)
    except VoiceDraftError:
        raise
    except Exception as exc:
        raise VoiceDraftError("asr-resource-unavailable") from exc
    try:
        if importlib.metadata.version("faster-whisper") != ENGINE_VERSION:
            raise VoiceDraftError("asr-engine-version-unverified")
        from faster_whisper import WhisperModel
    except (ImportError, importlib.metadata.PackageNotFoundError) as exc:
        raise VoiceDraftError("asr-dependency-unavailable") from exc
    try:
        model = WhisperModel(str(model_dir), device="cpu", compute_type="int8", local_files_only=True)
        if getattr(getattr(model, "feature_extractor", None), "sampling_rate", None) != SAMPLE_RATE:
            raise VoiceDraftError("asr-sample-rate-unverified")
        # Same VAD, text extraction and partial-result semantics as media.transcribe.
        _, parts, info, processing_error = worker._segment_cues(
            model, waveform, "auto", max_segments=MAX_SEGMENTS, max_text_chars=MAX_TEXT_CHARS)
    except VoiceDraftError:
        raise
    except worker.SegmentOutputLimitError as exc:
        raise VoiceDraftError("asr-output-limit") from exc
    except Exception as exc:
        raise VoiceDraftError("asr-failed") from exc
    duration = getattr(info, "duration", None)
    if (not isinstance(duration, (int, float)) or not math.isfinite(duration)
            or abs(duration * SAMPLE_RATE - waveform.size) > 1):
        raise VoiceDraftError("asr-result-invalid")
    text = "\n".join(part for part in parts if part)
    # The UI's JavaScript length counts UTF-16 code units.
    if len(text.encode("utf-16-le")) // 2 > MAX_TEXT_CHARS:
        raise VoiceDraftError("asr-output-limit")
    if not text.strip():
        if processing_error:
            raise VoiceDraftError("asr-failed")
        return "no_speech", "", resource
    return "partial" if processing_error else "complete", text, resource


def _failure(request_id: str | None, pin: str | None, reason: str) -> dict:
    receipt = {"schema": SCHEMA, "state": "failed", "reason": reason}
    # Only echo a validated pair; never echo malformed input or a path.
    if request_id is not None and pin is not None:
        receipt.update(request_id=request_id, model_config_pin=pin)
    return receipt


def run_one(stream: BinaryIO) -> tuple[int, dict]:
    """One bounded request. Exit/reap is the lifecycle boundary, not Python threads."""
    request_id = pin = None
    waveform = None
    try:
        request_id, pin, selected = _identity(os.environ)
        # Fixed cap including an extra overflow byte. The Host writes then closes
        # stdin and owns the complete subprocess deadline.
        encoded = stream.read(MAX_WAV_BYTES + 1)
        waveform = _decode_pcm_wav(encoded)
        del encoded
        duration_ms = math.ceil(waveform.size * 1000 / SAMPLE_RATE)
        state, text, resource = _transcribe(waveform, selected)
        receipt = {
            "schema": SCHEMA, "request_id": request_id, "model_config_pin": pin,
            "state": state, "text": text, "duration_ms": duration_ms,
            "configured_selection": selected, "model_resource": resource,
            "engine": "faster-whisper", "engine_version": ENGINE_VERSION,
        }
        return 0, receipt
    except VoiceDraftError as exc:
        return 1, _failure(request_id, pin, str(exc))
    except Exception:
        return 1, _failure(request_id, pin, "voice-draft-failed")
    finally:
        if waveform is not None:
            # Release our explicit buffer; do not claim secure deletion of every
            # library allocation or OS paging. The one-shot process then exits.
            waveform.fill(0)


def main() -> int:
    if len(sys.argv) != 1:
        print(json.dumps(_failure(None, None, "arguments-not-accepted")), flush=True)
        return 1
    # No Python-level diagnostics or engine stdout are exposed in the receipt.
    # Native-library stderr is discarded by the future Host, not persisted.
    sink = _Discard()
    with contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
        code, receipt = run_one(sys.stdin.buffer)
    print(json.dumps(receipt, ensure_ascii=True, allow_nan=False, separators=(",", ":")), flush=True)
    return code


if __name__ == "__main__":
    sys.exit(main())
