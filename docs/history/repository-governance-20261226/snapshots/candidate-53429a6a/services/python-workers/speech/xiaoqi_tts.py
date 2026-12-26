"""Single-use Xiaoqi speech process. Run with python -I -B -X utf8.

Read one UTF-8 JSON object through EOF. Only a complete mono WAV or one
fixed error code may leave the process. The host supplies a trusted local
model root and is responsible for process isolation, timeouts and limits.
"""
from __future__ import annotations

import hashlib
import io
import json
import math
import os
import stat
import sys
import wave
from array import array
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import BinaryIO

REPO = "hexgrad/Kokoro-82M-v1.1-zh"
WEIGHTS = "kokoro-v1_1-zh.pth"
VOICE = "voices/zf_001.pt"
# Publisher digests from the model card and voices/zf_001.pt file metadata.
WEIGHTS_SHA256 = "b1d8410fa44dfb5c15471fd6c4225ea6b4e9ac7fa03c98e8bea47a9928476e2b"
VOICE_SHA256 = "9bdc9a87e13e9bb1ea3e7803259c2ecbfebaeeb2ff80b5d0c76df1a464c1c962"
RATE = 24_000
MAX_SAMPLES = RATE * 120
MAX_REQUEST = 8192  # Includes room for 400 escaped surrogate pairs.
INVALID = "xiaoqi_invalid_request"
MISSING = "xiaoqi_model_unavailable"
DEPENDENCIES = "xiaoqi_dependencies_unavailable"
UNSUPPORTED = "xiaoqi_unsupported_text"
TOO_LONG = "xiaoqi_audio_too_long"
FAILED = "xiaoqi_synthesis_failed"
CODES = {INVALID, MISSING, DEPENDENCIES, UNSUPPORTED, TOO_LONG, FAILED}


class SpeechError(Exception):
    """Only a code from CODES is visible to the host."""


def _request(stream: BinaryIO) -> str:
    raw = stream.read(MAX_REQUEST + 1)
    if len(raw) > MAX_REQUEST:
        raise SpeechError(INVALID)

    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise SpeechError(INVALID)
        return obj

    try:
        value = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
        if not isinstance(value, dict) or set(value) != {"text"}:
            raise SpeechError(INVALID)
        text = value["text"]
        if not isinstance(text, str) or not text.strip() or len(text) > 400:
            raise SpeechError(INVALID)
        text.encode("utf-8")  # Reject unpaired surrogates in JSON escapes.
        if any(ord(c) < 32 and c not in "\n\r\t" for c in text):
            raise SpeechError(INVALID)
        return text
    except (ValueError, RecursionError) as exc:
        raise SpeechError(INVALID) from exc


def _offline(event: str, args: tuple) -> None:
    # Install only in the one-shot CLI, before importing any ML packages.
    if event == "open":
        flags = args[2]
        if flags & (os.O_CREAT | os.O_TRUNC | os.O_APPEND | os.O_WRONLY | os.O_RDWR):
            raise PermissionError
    elif event.startswith(("socket.", "subprocess.", "os.exec", "os.spawn")) or event in {
        "os.system", "os.startfile", "os.posix_spawn", "os.mkdir", "os.rename",
        "os.remove", "os.rmdir", "os.link", "os.symlink", "os.truncate", "os.chmod",
        "os.utime", "os.fork", "os.forkpty", "os.kill",
    }:
        raise PermissionError


def _verified(path: Path, expected: str) -> None:
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != expected:
        raise SpeechError(MISSING)


def _files(root: Path) -> tuple[dict, Path, Path]:
    # Reject UNC paths, redirected directories and links before following them.
    if not root.is_absolute() or str(root).startswith(("//", "\\")) or ".." in root.parts:
        raise SpeechError(MISSING)
    if os.name == "nt":
        import ctypes

        if ctypes.windll.kernel32.GetDriveTypeW(root.anchor) == 4:  # DRIVE_REMOTE
            raise SpeechError(MISSING)
    config, weights, voice = root / "config.json", root / WEIGHTS, root / VOICE
    try:
        for path in (*reversed(root.parents), root, voice.parent, config, weights, voice):
            info = path.lstat()
            if stat.S_ISLNK(info.st_mode) or (
                getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
            ):
                raise SpeechError(MISSING)
            if path in (config, weights, voice) and not stat.S_ISREG(info.st_mode):
                raise SpeechError(MISSING)
        if config.stat().st_size > 65_536:
            raise SpeechError(MISSING)
        settings = json.loads(config.read_text(encoding="utf-8"))
        if not isinstance(settings, dict) or not isinstance(settings.get("vocab"), dict):
            raise SpeechError(MISSING)
        _verified(weights, WEIGHTS_SHA256)
        _verified(voice, VOICE_SHA256)
        return settings, weights, voice
    except (OSError, ValueError, RecursionError) as exc:
        raise SpeechError(MISSING) from exc


def _english():
    # Misaki's default English initialization downloads a missing spaCy package
    # and can initialize a remote fallback. Both are forbidden in this worker.
    engine = None

    def reject_unknown(_token):
        raise SpeechError(UNSUPPORTED)

    def pronounce(words: str) -> str:
        nonlocal engine
        if engine is None:
            try:
                import spacy
                from misaki import en

                if not spacy.util.is_package("en_core_web_sm"):
                    raise SpeechError(DEPENDENCIES)
                engine = en.G2P(trf=False, british=False, fallback=reject_unknown)
            except (ImportError, OSError) as exc:
                raise SpeechError(DEPENDENCIES) from exc
        phones, _ = engine(words)
        if not phones or not phones.strip():
            raise SpeechError(UNSUPPORTED)
        return phones

    return pronounce


def _segments(text: str, g2p: Callable, limit: int) -> Iterable[str]:
    # KPipeline.__call__ can slice a Mandarin phoneme string at 510. Split
    # the source text and phonemize both halves instead of dropping its tail.
    text = text.strip()
    phones, _ = g2p(text)
    if not phones or not phones.strip():
        raise SpeechError(UNSUPPORTED)
    if len(phones) <= limit:
        yield phones
        return
    if len(text) < 2:
        raise SpeechError(UNSUPPORTED)
    middle = len(text) // 2
    breaks = [i for i, ch in enumerate(text[:-1], 1) if ch in "。！？；，、,.!?; "]
    split = min(breaks, key=lambda i: abs(i - middle), default=middle)
    yield from _segments(text[:split], g2p, limit)
    yield from _segments(text[split:], g2p, limit)


def _generate(root: Path, text: str) -> Iterable[Iterable[float]]:
    settings, weights, voice = _files(root)
    try:
        import jieba
        import torch
        from kokoro import KModel, KPipeline

        # Avoid jieba's temporary dictionary cache, including reads from it.
        tokenizer = jieba.dt
        if not tokenizer.initialized:
            tokenizer.FREQ, tokenizer.total = tokenizer.gen_pfdict(tokenizer.get_dict_file())
            tokenizer.initialized = True
        zh = KPipeline(lang_code="z", repo_id=REPO, model=False, en_callable=_english())
    except (ImportError, OSError, AttributeError, RuntimeError) as exc:
        raise SpeechError(DEPENDENCIES) from exc

    try:
        model = KModel(repo_id=REPO, config=settings, model=str(weights)).to("cpu").eval()
        pack = torch.load(str(voice), map_location="cpu", weights_only=True)
        limit = min(510, model.context_length - 2, len(pack))
        if limit <= 0:
            raise SpeechError(MISSING)
    except (ImportError, OSError, KeyError, ValueError, TypeError, RuntimeError) as exc:
        raise SpeechError(MISSING) from exc

    with torch.inference_mode():
        for line in text.splitlines():
            if not line.strip():
                continue
            for phones in _segments(line.replace("\t", " "), zh.g2p, limit):
                # KModel otherwise silently drops tokens outside the vocabulary.
                if any(c not in model.vocab for c in phones):
                    raise SpeechError(UNSUPPORTED)
                result = KPipeline.infer(model, phones, pack, speed=1.0)
                audio = result.audio
                if audio is None or audio.ndim != 1:
                    raise SpeechError(FAILED)
                if audio.numel() > MAX_SAMPLES:
                    raise SpeechError(TOO_LONG)
                yield audio.detach().cpu().tolist()


def _wav(chunks: Iterable[Iterable[float]]) -> bytes:
    pcm = array("h")
    for chunk in chunks:
        before = len(pcm)
        for sample in chunk:
            if len(pcm) >= MAX_SAMPLES:
                raise SpeechError(TOO_LONG)
            if not math.isfinite(sample):
                raise SpeechError(FAILED)
            pcm.append(round(max(-1.0, min(1.0, sample)) * (32768 if sample < 0 else 32767)))
        if len(pcm) == before:
            raise SpeechError(FAILED)
    if not pcm or pcm.itemsize != 2:
        raise SpeechError(FAILED)
    if sys.byteorder == "big":
        pcm.byteswap()
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        wav.writeframes(pcm.tobytes())
    return buffer.getvalue()


def serve(args: list[str], source: BinaryIO, output: BinaryIO, errors: BinaryIO) -> int:
    try:
        if len(args) != 2 or args[0] != "--model-dir" or not args[1]:
            raise SpeechError(INVALID)
        text = _request(source)
        audio = _wav(_generate(Path(args[1]), text))
    except SpeechError as exc:
        code = exc.args[0] if exc.args and exc.args[0] in CODES else FAILED
    except (ImportError, PermissionError):
        code = DEPENDENCIES
    except (Exception, SystemExit):
        code = FAILED
    else:
        output.write(audio)
        return 0
    errors.write((code + "\n").encode("ascii"))
    return 1


def main() -> int:
    # Redirect the original handles permanently. Third-party native output
    # and late shutdown diagnostics must never enter either host pipe.
    with os.fdopen(os.dup(1), "wb") as output, os.fdopen(os.dup(2), "wb") as errors:
        with open(os.devnull, "wb") as sink:
            os.dup2(sink.fileno(), 1)
            os.dup2(sink.fileno(), 2)
        os.environ.update(
            HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_DATASETS_OFFLINE="1",
            HF_HUB_DISABLE_TELEMETRY="1", HF_HUB_DISABLE_IMPLICIT_TOKEN="1",
            DO_NOT_TRACK="1", TOKENIZERS_PARALLELISM="false",
        )
        sys.dont_write_bytecode = True
        sys.addaudithook(_offline)
        return serve(sys.argv[1:], sys.stdin.buffer, output, errors)


if __name__ == "__main__":
    raise SystemExit(main())
