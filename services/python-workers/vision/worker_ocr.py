#!/usr/bin/env python3
"""ArcheAxis vNext vision worker: OCR text + boxes (F04 partial).

Runs the system Tesseract binary over a still image and returns:
- the OCR text with any measured Tesseract gutter reconstruction recorded;
  RapidOCR retains its returned line sequence without an additional layout model,
- per-word boxes with confidence from the TSV stream,
- a loss receipt noting engine/psm/language.

Text recognition and visual/diagram description are layered separately:
this worker only performs OCR; describing diagram semantics is the local
vision-model lane. Screenshots are never reduced to metadata only.

Usage:
    python worker_ocr.py <image.png|jpg|jpeg|webp|bmp|tiff> [--lang eng]
    python worker_ocr.py --probe [--profile public-profile.yaml] [--lang eng]
"""

from __future__ import annotations

import argparse
import contextlib
import hashlib
import importlib.util
import io
import json
import math
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ENGINE = "python-worker-ocr"
ENGINE_VERSION = "0.1.0"
# A review threshold on Tesseract's per-word score: regions below it are listed so a
# human can look at them first. It is deliberately a threshold with a name, not an
# accuracy claim - the score is reported beside every region it applies to.
REVIEW_THRESHOLD = 60.0
LOW_CONFIDENCE_CAP = 200
# R08: identity advertised in the sidecar handshake for this route.
WORKER_IDENTITY = "python-worker-ocr-ndjson"

SUPPORTED = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tiff", ".tif"}
MAX_IMAGE_BYTES = 64 * 1024 * 1024
MAX_ORIENTED_JPEG_PIXELS = 50_000_000


def _run(command: list[str], **kwargs) -> subprocess.CompletedProcess:
    # No visible Tesseract console when invoked from the desktop worker lane.
    return subprocess.run(command, creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0, **kwargs)


def _tool_registry():
    module_path = Path(__file__).resolve().parent.parent / "tool_paths.py"
    if not module_path.is_file():
        return None
    spec = importlib.util.spec_from_file_location("worker_tool_paths", module_path)
    if spec is None or spec.loader is None:
        return None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _declared_path(name: str) -> str | None:
    registry = _tool_registry()
    return registry.declared_path(name) if registry is not None else None


def _usable_tessdata(candidate: Path | None, language: str | None = None) -> Path | None:
    """A language-data directory that holds the language actually being read.

    Checking for *any* `*.traineddata` is not enough. An ambient `TESSDATA_PREFIX` that
    carries a few unrelated languages passes that test, so the worker kept the ambient
    directory and never passed `--tessdata-dir`; tesseract then failed with
    `Failed loading language 'eng'` for a request the declared language data could have
    served. Combined requests require every model in this same directory.
    """
    if candidate is None:
        return None
    try:
        if not candidate.is_dir():
            return None
        if language:
            languages = language.split("+")
            return candidate if all(languages) and all(
                (candidate / f"{part}.traineddata").is_file() for part in languages
            ) else None
        return candidate if any(candidate.glob("*.traineddata")) else None
    except OSError:
        return None


def _declared_tessdata(language: str | None = None) -> Path | None:
    """Language data from the declared registry, when the ambient one cannot serve.

    Tesseract reads `TESSDATA_PREFIX` when no `--tessdata-dir` is given, so an ambient
    value silently overrides a correctly resolved binary. The ambient directory is kept
    only when it can serve the requested language; otherwise the declared
    `tesseract-languages` entry is used, which is the configured engine rather than
    whatever happens to be in the environment.
    """
    ambient_value = os.environ.get("TESSDATA_PREFIX", "").strip()
    if ambient_value:
        ambient = _usable_tessdata(Path(ambient_value), language)
        if ambient is not None:
            return ambient
    declared_langdata = _declared_path("tesseract-languages")
    if not declared_langdata:
        return None
    base = Path(declared_langdata)
    return (_usable_tessdata(base, language)
            or _usable_tessdata(base / "tessdata", language))


def _tesseract() -> str:
    def usable(candidate: Path) -> str | None:
        command = str(candidate)
        # An existing relative file names that exact file, not a same-named
        # executable elsewhere on PATH. Bare command names may still be resolved
        # by the process environment, but never qualify without a real probe.
        if candidate.is_file():
            command = str(candidate.resolve())
        elif candidate.is_absolute() or candidate.parent != Path("."):
            return None
        try:
            probe = _run([command, "--version"], capture_output=True, text=True, timeout=5)
        except (OSError, subprocess.TimeoutExpired):
            return None
        if probe.returncode == 0 and "tesseract" in (probe.stdout + probe.stderr).casefold():
            return command
        return None

    configured = os.environ.get("TESSERACT_CMD", "").strip()
    if configured:
        candidate = Path(configured)
        if binary := usable(candidate):
            return binary
        # A stale shim can still exist as a file after its package moves. When
        # language data is explicitly pinned, derive the sibling binary from
        # that same toolchain before falling back to PATH.
        tessdata = os.environ.get("TESSDATA_PREFIX", "").strip()
        if tessdata:
            derived = Path(tessdata).parent / "tesseract" / "current" / "tesseract.exe"
            if binary := usable(derived):
                return binary
    # R6 A02: resolve the engine from the declared external registry before
    # guessing. The engine is installed and registered on this machine, but it is
    # not on PATH, so `which` was reporting "unavailable" for a working engine.
    declared_binary = _declared_path("tesseract")
    if declared_binary and (binary := usable(Path(declared_binary))):
        return binary
    binary = shutil.which("tesseract")
    if binary and (verified := usable(Path(binary))):
        return verified
    if configured:
        if candidate.is_absolute() and not candidate.is_file():
            raise RuntimeError(f"configured TESSERACT_CMD does not exist: {candidate}")
        raise RuntimeError(f"configured TESSERACT_CMD is unusable: {candidate}")
    if not binary:
        raise RuntimeError("tesseract binary not found on PATH (OCR engine unavailable)")
    raise RuntimeError(f"tesseract binary is unusable: {binary}")


# R15/F04: the reading-order model for recognised text.
COLUMN_MIN_GUTTER = 0.04
COLUMN_EDGE_MARGIN = 0.08
READING_ORDER_MODEL = "one vertical gutter over word boxes, then column by column and top to bottom"


def _line_key(word: dict) -> tuple:
    return (round(float(word["y"]), 0), round(float(word["x"]), 0))


def _words_of_a_line(words: list[dict]) -> str:
    """The words of a row, left to right.

    Ordered by x alone: sorting by (y, x) let a one-pixel baseline difference flip two words
    of the same row, which is how "LEFT SECOND" came back as "SECOND LEFT" before this was
    measured.
    """
    return " ".join(word["text"] for word in sorted(words, key=lambda word: float(word["x"])))


def _two_column_gutter(words: list[dict]) -> tuple[float, float] | None:
    """A vertical band no word crosses, with at least two words on each side.

    Word boxes decide this, not line boxes: in single-block mode a line spans the whole row
    and would cross every candidate gutter. The widest accepted band wins, because a real
    gutter is wide and the incidental gap between two words on one line is not.
    """
    left_edges = [float(word["x"]) for word in words]
    right_edges = [float(word["x"]) + float(word["w"]) for word in words]
    edges = sorted({round(value, 1) for value in left_edges + right_edges})
    width = max(right_edges) - min(left_edges)
    best: tuple[float, float, float] | None = None
    for left_edge, right_edge in zip(edges, edges[1:], strict=False):
        band = right_edge - left_edge
        if band < COLUMN_MIN_GUTTER * width:
            continue
        if left_edge < min(left_edges) + COLUMN_EDGE_MARGIN * width:
            continue
        if right_edge > min(left_edges) + (1 - COLUMN_EDGE_MARGIN) * width:
            continue
        left = [word for word in words if float(word["x"]) + float(word["w"]) <= left_edge + 0.5]
        right = [word for word in words if float(word["x"]) >= right_edge - 0.5]
        if len(left) < 2 or len(right) < 2 or len(left) + len(right) != len(words):
            continue
        if best is None or band > best[2]:
            best = (left_edge, right_edge, band)
    return None if best is None else (best[0], best[1])


def _reading_order(words: list[dict], engine_text: str) -> tuple[str, dict, list[dict]]:
    """The recognised text in a reading order the word boxes support.

    The engine is run in single-block mode, so a visual row of two columns comes back as one
    line ("LEFT FIRST RIGHT FIRST") and the projection interleaves the columns. When the word
    boxes show one unambiguous gutter with words on both sides, each engine line is split along
    that gutter and the segments are ordered column by column and then top to bottom.

    **The invariant is the word multiset**, not the line set: this model is allowed to split a
    line, because that is precisely what the engine's single-block layout gets wrong, but it may
    never add or lose a word. When the reconstruction would not account for exactly the words
    the engine's own text carries, the engine order is kept and the reason is recorded.
    """
    facts: dict = {
        "model": READING_ORDER_MODEL,
        "applied": False,
        "columns": 1,
        "gutter": None,
        "blank_lines_dropped": 0,
        "differs_from_engine_order": False,
    }
    engine_lines = [line for line in engine_text.splitlines() if line.strip()]
    if len(words) < 4:
        facts["reason"] = "fewer than four word boxes, so no layout is inferred"
        return engine_text, facts, words
    gutter = _two_column_gutter(words)
    if gutter is None:
        facts["reason"] = "no vertical band that no word box crosses with words on both sides"
        return engine_text, facts, words

    left = [word for word in words if float(word["x"]) + float(word["w"]) <= gutter[0] + 0.5]
    right = [word for word in words if float(word["x"]) >= gutter[1] - 0.5]

    def rows(column: list[dict]) -> list[list[dict]]:
        """The column's words as visual rows, then left to right within each row.

        Rows are grouped by overlapping vertical extent rather than by the engine's line ids:
        measured on a two-column sample, words printed on the same visual row came back under
        different line ids, so trusting them reordered "LEFT SECOND" into "SECOND LEFT".
        """
        grouped: list[list[dict]] = []
        for word in sorted(column, key=lambda w: (float(w["y"]) + float(w["h"]) / 2, float(w["x"]))):
            centre = float(word["y"]) + float(word["h"]) / 2
            for row in grouped:
                row_centre = sum(float(w["y"]) + float(w["h"]) / 2 for w in row) / len(row)
                tallest = max([float(w["h"]) for w in row] + [float(word["h"])])
                if abs(centre - row_centre) <= 0.6 * tallest:
                    row.append(word)
                    break
            else:
                grouped.append([word])
        return [sorted(row, key=lambda w: float(w["x"])) for row in grouped]

    columns = [rows(left), rows(right)]
    lines = [_words_of_a_line(row) for column in columns for row in column]
    candidate = "\n".join(lines)
    if sorted(candidate.split()) != sorted(engine_text.split()):
        facts["reason"] = (
            "the reconstruction would not account for exactly the words the engine's own text "
            "carries, so the engine order is kept"
        )
        facts["reconstruction_refused"] = True
        return engine_text, facts, words

    ordered = [word for column in columns for row in column for word in row]
    facts.update(
        {
            "applied": True,
            "columns": 2,
            "gutter": [round(gutter[0], 1), round(gutter[1], 1)],
            "lines": len(lines),
            "engine_lines_seen": len({(word["block"], word["par"], word["line"]) for word in words}),
            "rows_grouped_by": "overlapping vertical extent, not the engine's line ids",
            "blank_lines_dropped": max(0, len(engine_text.splitlines()) - len(engine_lines)),
            "differs_from_engine_order": lines != engine_lines,
            "reason": "one unambiguous gutter with words on both sides, and the same words in both orders",
        }
    )
    return candidate, facts, ordered


def _public_path(value: str | Path) -> Path:
    text = str(value).replace("\\", "/")
    if text.lower().startswith(("e:", "//")):
        raise ValueError("protected drive or UNC path is not permitted")
    path = Path(value).absolute()
    if any(part.casefold() in {".env", ".codex", ".dsh", ".hermes", ".openhuman", ".claude", ".agents"}
           for part in path.parts):
        raise ValueError("private agent configuration is not a public OCR profile")
    return path


def load_tessdata_dir(profile: Path) -> Path:
    """Read only the explicitly selected public YAML; never infer a profile."""
    import yaml

    profile = _public_path(profile)
    if profile.suffix.lower() not in {".yaml", ".yml"}:
        raise ValueError("OCR profile must be a public YAML file")
    payload = yaml.safe_load(profile.read_text(encoding="utf-8"))
    if not isinstance(payload, dict) or payload.get("schema") != "archeaxis.model-profile/v1":
        raise ValueError("invalid OCR model profile schema")
    config = payload.get("ocr")
    value = config.get("tessdata_dir") if isinstance(config, dict) else None
    if not isinstance(value, str) or not value.strip():
        raise ValueError("explicit OCR profile requires ocr.tessdata_dir")
    path = _public_path(value)
    if not Path(value).is_absolute():
        path = _public_path(profile.parent / value)
    if not path.is_dir():
        raise ValueError(f"OCR tessdata_dir does not exist: {path}")
    return path


def _tessdata_args(tessdata_dir: Path | None) -> list[str]:
    return ["--tessdata-dir", str(tessdata_dir)] if tessdata_dir is not None else []


# R15/F04: RapidOCR is the packaged fallback for a machine without Tesseract. It reads
# Chinese + English line boxes through ONNX Runtime, so it is only offered for the
# languages its PP-OCRv4 models actually serve; other languages keep failing by name.
RAPIDOCR_LANGUAGES = {"eng", "chi_sim", "eng+chi_sim", "chi_sim+eng"}
_RAPIDOCR_ENGINE = None


class _RapidOCRMissingError(RuntimeError):
    """Only a missing top-level package permits selecting the external environment."""


class _RegisteredOCRUnavailableError(RuntimeError):
    """An external provider failure suitable for the public worker receipt."""


def _rapidocr_version() -> str:
    try:
        from importlib.metadata import version

        return version("rapidocr-onnxruntime")
    except Exception:  # noqa: BLE001 - the identity is reported, not required
        return "unknown"


def _rapidocr_engine():
    global _RAPIDOCR_ENGINE
    if _RAPIDOCR_ENGINE is None:
        try:
            from rapidocr_onnxruntime import RapidOCR
        except ModuleNotFoundError as exc:
            if exc.name == "rapidocr_onnxruntime":
                raise _RapidOCRMissingError("rapidocr-onnxruntime not installed") from exc
            raise
        _RAPIDOCR_ENGINE = RapidOCR()
    return _RAPIDOCR_ENGINE


def _rapidocr_words(image_bytes: bytes) -> tuple[list[dict], str, str]:
    """Read line boxes through RapidOCR and project them into the worker's word shape.

    RapidOCR returns one box per recognised line, not one per word. The box text is kept
    whole so the projection never splits a word it did not measure; the confidence is the
    engine's own score (rescaled to the 0-100 range used by the Tesseract lane).
    """
    engine = _rapidocr_engine()
    result, _elapse = engine(image_bytes)
    words: list[dict] = []
    for index, entry in enumerate(result or [], start=1):
        if not isinstance(entry, (list, tuple)) or len(entry) < 3:
            raise RuntimeError("rapidocr returned an invalid row")
        box, word_text, score = entry[0], entry[1], entry[2]
        if not isinstance(word_text, str) or not word_text.strip():
            continue
        try:
            points = [(float(point[0]), float(point[1])) for point in box]
            confidence = float(score)
        except (TypeError, ValueError, IndexError) as exc:
            raise RuntimeError("rapidocr returned an invalid box/confidence") from exc
        if not math.isfinite(confidence):
            raise RuntimeError("rapidocr returned a non-finite confidence")
        if confidence <= 1:
            confidence *= 100
        if confidence < 0 or confidence > 100:
            raise RuntimeError("rapidocr confidence outside 0..100")
        xs = [point[0] for point in points]
        ys = [point[1] for point in points]
        x, y = min(xs), min(ys)
        width, height = max(xs) - x, max(ys) - y
        if width <= 0 or height <= 0:
            raise RuntimeError("rapidocr returned an empty box")
        words.append(
            {
                "text": word_text.strip(),
                "confidence": round(confidence, 1),
                "x": x,
                "y": y,
                "w": width,
                "h": height,
                "block": "0",
                "par": "0",
                "line": str(index),
            }
        )
    # Preserve the engine sequence: a (y, x) sort would interleave two columns
    # even when the engine already returned each column together.
    text = "\n".join(word["text"] for word in words)
    return words, text, _rapidocr_version()


_REGISTERED_MODELS = {
    "ch_PP-OCRv4_det_infer.onnx": "det_model_path",
    "ch_PP-OCRv4_rec_infer.onnx": "rec_model_path",
    "ch_ppocr_mobile_v2.0_cls_infer.onnx": "cls_model_path",
}


def _external_rapidocr(image_bytes: bytes | None) -> dict:
    python = _declared_path("archeaxis-ci-venv")
    if not python or not Path(python).is_absolute() or not Path(python).is_file():
        raise RuntimeError("rapidocr-onnxruntime not installed; registered archeaxis-ci-venv unavailable")
    action = "probe" if image_bytes is None else "recognize"
    try:
        result = _run([python, "-I", "-B", str(Path(__file__).resolve()), "--registered-rapidocr", action],
                      input=image_bytes or b"", capture_output=True, timeout=300)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise RuntimeError(f"registered RapidOCR process failed: {type(exc).__name__}") from exc
    try:
        reply = json.loads(result.stdout)
    except (UnicodeError, ValueError) as exc:
        raise RuntimeError(f"registered RapidOCR returned invalid JSON (exit {result.returncode})") from exc
    if not isinstance(reply, dict):
        raise RuntimeError("registered RapidOCR returned an invalid response")
    if result.returncode or "error" in reply:
        raise RuntimeError(reply.get("error", f"registered RapidOCR exited {result.returncode}"))
    return reply


def _registered_rapidocr_stdio(action: str) -> int:
    """Private local child. Read only stdin and use the declared three weights; never select a fallback."""
    global _RAPIDOCR_ENGINE
    stage = "configuration"
    try:
        image = sys.stdin.buffer.read(MAX_IMAGE_BYTES + 1) if action == "recognize" else b""
        if action == "recognize" and not 0 < len(image) <= MAX_IMAGE_BYTES:
            raise _RegisteredOCRUnavailableError("registered RapidOCR input is empty or exceeds the 64 MiB OCR budget")
        if not (3, 11, 5) <= sys.version_info[:3] < (3, 13):
            raise _RegisteredOCRUnavailableError("registered RapidOCR requires Python >=3.11.5 and <3.13")
        registry = _tool_registry()
        package = registry.declared_path("rapidocr") if registry is not None else None
        if not package:
            raise _RegisteredOCRUnavailableError("registered RapidOCR package unavailable")
        # Single-path lookups can succeed with only one of the three weights installed.
        declared = registry._candidates("rapidocr-ppocr-onnx", registry._manifest_path())
        models = {p.name: str(p) for p in declared if p.is_file() and p.name in _REGISTERED_MODELS}
        if models.keys() != _REGISTERED_MODELS.keys():
            raise _RegisteredOCRUnavailableError("registered RapidOCR requires its declared det, rec and cls models")
        # The interpreter must import the registered package using its own isolated site-packages.
        spec = importlib.util.find_spec("rapidocr_onnxruntime")
        if not spec or not spec.origin or Path(spec.origin).resolve().parent != Path(package).resolve():
            raise _RegisteredOCRUnavailableError("registered RapidOCR package identity mismatch")
        stage = "initialize"
        from rapidocr_onnxruntime import RapidOCR

        _RAPIDOCR_ENGINE = RapidOCR(**{key: models[name] for name, key in _REGISTERED_MODELS.items()})
        reply = {"runtime": "archeaxis-ci-venv", "python_version": sys.version.split()[0],
                 "version": _rapidocr_version(), "models": sorted(models)}
        if action == "recognize":
            stage = "recognize"
            reply["words"], reply["text"], _ = _rapidocr_words(image)
    except _RegisteredOCRUnavailableError as exc:
        print(json.dumps({"error": str(exc)}))
        return 1
    except Exception as exc:  # native/library errors may carry private host paths
        print(json.dumps({"error": f"registered RapidOCR {stage} failed: {type(exc).__name__}"}))
        return 1
    print(json.dumps(reply))
    return 0


def _rapidocr_probe(lang: str) -> dict:
    try:
        try:
            _rapidocr_engine()
        except _RapidOCRMissingError:
            external = _external_rapidocr(None)
            return {**external, "available": True, "languages": sorted(RAPIDOCR_LANGUAGES),
                    "supports_requested_language": lang in RAPIDOCR_LANGUAGES}
        # The package ships its ONNX models beside itself; report the names we can see,
        # but do not turn a missing directory into a capability claim.
        import rapidocr_onnxruntime

        package_dir = Path(rapidocr_onnxruntime.__file__).resolve().parent
        models = sorted(path.name for path in (package_dir / "models").glob("*.onnx"))
        return {
            "available": True,
            "runtime": "worker-python",
            "version": _rapidocr_version(),
            "models": models,
            "languages": sorted(RAPIDOCR_LANGUAGES),
            "supports_requested_language": lang in RAPIDOCR_LANGUAGES,
            "package_dir": str(package_dir),
        }
    except Exception as exc:  # noqa: BLE001 - capability failures must remain JSON
        return {
            "available": False,
            "reason": f"{type(exc).__name__}: {exc}",
            "languages": sorted(RAPIDOCR_LANGUAGES),
            "supports_requested_language": lang in RAPIDOCR_LANGUAGES,
        }


def _choose_ocr_engine(engine: str, lang: str) -> tuple[str, str | None]:
    requested = (engine or "auto").strip().lower()
    if requested not in {"auto", "tesseract", "rapidocr"}:
        raise ValueError(f"unknown OCR engine: {engine}")
    if requested == "rapidocr":
        if lang not in RAPIDOCR_LANGUAGES:
            raise RuntimeError(f"rapidocr cannot serve language '{lang}'")
        return "rapidocr", None
    try:
        _tesseract()
        return "tesseract", None
    except Exception as exc:  # noqa: BLE001 - an absent engine is a fallback decision
        if requested == "tesseract":
            raise
        if lang not in RAPIDOCR_LANGUAGES:
            raise RuntimeError(
                f"tesseract unavailable ({type(exc).__name__}: {exc}) and "
                f"rapidocr cannot serve language '{lang}'"
            ) from exc
        return "rapidocr", f"tesseract unavailable: {type(exc).__name__}: {exc}"


def probe(lang: str = "eng", tessdata_dir: Path | None = None) -> dict:
    rapidocr = _rapidocr_probe(lang)
    try:
        binary = _tesseract()
        version = _run(
            [binary, "--version"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=20
        )
        if version.returncode != 0 or not version.stdout.strip():
            raise RuntimeError(f"tesseract version probe failed (exit {version.returncode})")
        listed = _run(
            [binary, "--list-langs", *_tessdata_args(tessdata_dir)],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30
        )
        if listed.returncode != 0:
            raise RuntimeError(f"tesseract language probe failed (exit {listed.returncode}): {listed.stderr[-400:]}")
        langs = [line.strip() for line in listed.stdout.splitlines()
                 if re.fullmatch(r"[A-Za-z0-9_./\\-]+", line.strip())]
        required = lang.split("+")
        if not langs or any(not token or token not in langs for token in required):
            raise RuntimeError(f"required OCR languages unavailable: {lang}")
        return {
            "capability": True,
            "capability_any": True,
            "engine": ENGINE,
            "tesseract": binary,
            "version": version.stdout.splitlines()[0],
            "languages": langs,
            "requested_languages": required,
            "tessdata_dir": str(tessdata_dir) if tessdata_dir is not None else None,
            "warnings": [message.strip() for message in (version.stderr, listed.stderr) if message.strip()],
            "formats": sorted(SUPPORTED),
            "fallback": rapidocr,
            "note": "text+boxes only; diagram description is the local vision-model lane",
        }
    except Exception as exc:  # noqa: BLE001 - capability failures must remain JSON
        return {
            "capability": False,
            "capability_any": bool(rapidocr.get("available") and rapidocr.get("supports_requested_language")),
            "reason": f"{type(exc).__name__}: {exc}",
            "engine": ENGINE,
            "fallback": rapidocr,
        }


def _ocr_raster(image_bytes: bytes) -> tuple[bytes, dict]:
    """Use the displayed JPEG orientation for recognition and its pixel coordinates."""
    if not image_bytes.startswith(b"\xff\xd8\xff"):
        return image_bytes, {}
    from PIL import ExifTags, Image, ImageOps, UnidentifiedImageError

    try:
        image = Image.open(io.BytesIO(image_bytes), formats=("JPEG",))
    except UnidentifiedImageError:
        # Preserve the recognizer's existing invalid-image behavior.
        return image_bytes, {}
    with image:
        orientation = image.getexif().get(ExifTags.Base.Orientation)
        if not isinstance(orientation, int) or orientation not in range(2, 9):
            return image_bytes, {}
        source_width, source_height = image.size
        if source_width * source_height > MAX_ORIENTED_JPEG_PIXELS:
            raise ValueError("JPEG orientation normalization exceeds the 50-megapixel budget")
        with ImageOps.exif_transpose(image) as display:
            engine_width, engine_height = display.size
            with io.BytesIO() as encoded:
                if display.mode == "CMYK":
                    with display.convert("RGB") as rgb:
                        rgb.save(encoded, format="PNG")
                else:
                    display.save(encoded, format="PNG")
                if encoded.tell() > MAX_IMAGE_BYTES:
                    raise ValueError("JPEG orientation normalization exceeds the 64 MiB OCR budget")
                raster = encoded.getvalue()
    return raster, {
        "exif_orientation": orientation,
        "source_width": source_width,
        "source_height": source_height,
        "engine_width": engine_width,
        "engine_height": engine_height,
        "engine_input_bytes": len(raster),
        "engine_input_sha256": hashlib.sha256(raster).hexdigest(),
        "engine_input_media_type": "image/png",
        "region_coordinate_space": "exif_display_pixels",
    }


def extract(
    path: Path,
    lang: str,
    tessdata_dir: Path | None = None,
    engine: str | None = None,
) -> dict:
    # Core's image.ocr route omits this argument. An operator can pin one
    # installed provider for the lifetime of a Core without changing the job.
    selection = os.environ.get("ARCHEAXIS_OCR_ENGINE", "auto") if engine is None else engine
    requested = selection.strip().lower() or "auto"
    chosen, fallback_reason = _choose_ocr_engine(requested, lang)
    binary = _tesseract() if chosen == "tesseract" else None
    if not path.is_file():
        raise ValueError(f"input image not found: {path}")
    if path.suffix.lower() not in SUPPORTED:
        raise ValueError(f"unsupported image extension: {path.suffix}")

    # Feed the same bounded raster to both renderers. Native Leptonica
    # fopen cannot reliably open extended Windows paths used by Core staging.
    with path.open("rb") as image:
        image_bytes = image.read(MAX_IMAGE_BYTES + 1)
    if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("input image is empty or exceeds the 64 MiB OCR budget")
    engine_image, orientation = _ocr_raster(image_bytes)

    warnings: list[dict] = []
    if chosen == "tesseract":
        def image_run(command: list[str]) -> subprocess.CompletedProcess:
            result = _run(command, input=engine_image, capture_output=True, timeout=300)
            for field in ("stdout", "stderr"):
                value = getattr(result, field)
                if isinstance(value, bytes):
                    setattr(result, field, value.decode("utf-8", errors="replace"))
            return result

        plain = image_run(
            [binary, "stdin", "stdout", "-l", lang, "--psm", "6", *_tessdata_args(tessdata_dir)],
        )
        if plain.returncode != 0:
            raise RuntimeError(f"tesseract failed: {plain.stderr[-400:]}")

        tsv = image_run(
            # Language-only tessdata packages may omit configs/tsv. Tesseract's
            # documented -c parameter selects the same renderer without that file.
            [binary, "stdin", "stdout", "-l", lang, "--psm", "6", *_tessdata_args(tessdata_dir),
             "-c", "tessedit_create_tsv=1"],
        )
        if tsv.returncode != 0:
            raise RuntimeError(f"tesseract TSV failed: {tsv.stderr[-400:]}")
        if not tsv.stdout.startswith("level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext"):
            raise RuntimeError("tesseract TSV output is missing or invalid")
        words: list[dict] = []
        if tsv.returncode == 0:
            lines = tsv.stdout.splitlines()
            if lines and lines[0].startswith("level"):
                for line in lines[1:]:
                    fields = line.split("\t")
                    if len(fields) < 12:
                        raise RuntimeError("truncated Tesseract TSV row")
                    try:
                        word_text = fields[11]
                        conf = float(fields[10])
                    except (ValueError, IndexError) as exc:
                        raise RuntimeError("invalid Tesseract TSV confidence") from exc
                    if not math.isfinite(conf):
                        raise RuntimeError("non-finite Tesseract TSV confidence")
                    if word_text.strip() and conf >= 0:
                        bounds = [int(fields[index]) for index in (6, 7, 8, 9)]
                        if any(value < 0 for value in bounds) or bounds[2] == 0 or bounds[3] == 0 or conf > 100:
                            raise RuntimeError("invalid Tesseract word bounds/confidence")
                        words.append(
                            {
                                "text": word_text,
                                "confidence": round(conf, 1),
                                "x": bounds[0],
                                "y": bounds[1],
                                "w": bounds[2],
                                "h": bounds[3],
                                # The engine's own segmentation, kept so a line of words can be
                                # regrouped without inventing one: block/paragraph/line ids.
                                "block": fields[2],
                                "par": fields[3],
                                "line": fields[4],
                            }
                        )

        text = plain.stdout.strip()
        if text and not words:
            raise RuntimeError("tesseract returned text without word boxes; OCR output is incomplete")
        warnings = [{"stage": stage, "message": result.stderr.strip()}
                    for stage, result in (("text", plain), ("tsv", tsv)) if result.stderr.strip()]
        # R15/F04: the reading order of the projected text is decided here from the word boxes
        # and reported as a fact. The route runs the engine in single-block mode (`--psm 6`), so
        # on a two-column page the engine's own line spans both columns and its text interleaves
        # them; that can only be corrected by splitting the line along the gutter, which is why
        # the invariant here is "not one word added or lost" rather than "the same lines".
        text, reading_order, ordered_words = _reading_order(words, text)
        if text and not ordered_words:
            ordered_words = words
        engine_params = {
            "lang": lang,
            "psm": 6,
            "engine": "tesseract",
            "input_transport": "stdin",
            "input_bytes": len(image_bytes),
            "input_sha256": hashlib.sha256(image_bytes).hexdigest(),
            "tessdata_dir": str(tessdata_dir) if tessdata_dir is not None else None,
            "tsv_renderer": "tessedit_create_tsv=1",
            "warnings": warnings,
        }
    else:
        runtime = "worker-python"
        python_version = sys.version.split()[0]
        try:
            words, text, rapidocr_version = _rapidocr_words(engine_image)
        except _RapidOCRMissingError:
            external = _external_rapidocr(engine_image)
            words, text, rapidocr_version = external["words"], external["text"], external["version"]
            runtime, python_version = external["runtime"], external["python_version"]
        ordered_words = words
        # Preserve the returned line sequence without claiming it is the correct
        # semantic reading order or inferring how many columns the image has.
        reading_order = {
            "model": "rapidocr-native-line-order",
            "original_order": True,
            "applied": False,
            "columns": None,
            "gutter": None,
            "blank_lines_dropped": 0,
            "differs_from_engine_order": False,
            "reason": "the engine's returned line sequence is preserved; no geometric sorting or column reconstruction was applied",
        }
        engine_params = {
            "lang": lang,
            "engine": "rapidocr",
            "engine_version": rapidocr_version,
            "runtime": runtime,
            "python_version": python_version,
            "model": "PP-OCRv4",
            "model_languages": sorted(RAPIDOCR_LANGUAGES),
            "input_transport": "bytes" if runtime == "worker-python" else "stdin",
            "input_bytes": len(image_bytes),
            "input_sha256": hashlib.sha256(image_bytes).hexdigest(),
            "fallback_reason": fallback_reason,
            "warnings": warnings,
        }
    if orientation:
        engine_params["orientation_normalization"] = orientation

    # R08: the Core's projection contract is line-based for every route, so the
    # structure artifact carries the canonical line anchors of the recognised text
    # (identical shape to the text and PDF routes). OCR's own positions are word
    # regions: they travel as review metadata inside the loss receipt, because the
    # Core accepts exactly three artifacts and a region can never equal a
    # projected line.
    structure: list[dict] = []
    offset = 0
    for index, line in enumerate(text.splitlines(keepends=True), start=1):
        structure.append(
            {
                "kind": "line",
                "path": [f"line-{index}"],
                "char_start": offset,
                "char_end": offset + len(line),
            }
        )
        offset += len(line)

    regions: list[dict] = []
    cursor = 0
    for index, word in enumerate(ordered_words, start=1):
        needle = word["text"]
        found = text.find(needle, cursor)
        if found < 0:
            found = text.find(needle)
        if found < 0:
            continue
        regions.append(
            {
                "region": index,
                "text": needle,
                "char_start": found,
                "char_end": found + len(needle),
                "bbox": {"x": word["x"], "y": word["y"], "w": word["w"], "h": word["h"]},
                "confidence": word["confidence"],
            }
        )
        cursor = found + len(needle)
    anchor_summary = {"covered": len(structure), "total": len(structure)}
    covered = len(structure)
    total = len(structure)
    # R15/F04-F06: which regions a human should look at first. The threshold is a
    # REVIEW threshold on the engine's own per-word score - it is not an accuracy
    # measure and it is not a verdict about the text, so it is named as such and the
    # score is reported next to it rather than being summarised into one number.
    low_confidence = [
        {
            "region": region["region"],
            "text": region["text"],
            "char_start": region["char_start"],
            "char_end": region["char_end"],
            "bbox": region["bbox"],
            "confidence": region["confidence"],
        }
        for region in regions
        if isinstance(region.get("confidence"), (int, float)) and region["confidence"] < REVIEW_THRESHOLD
    ]
    scored = [region["confidence"] for region in regions if isinstance(region.get("confidence"), (int, float))]
    review = {
        "threshold": REVIEW_THRESHOLD,
        "threshold_meaning": (
            "a review threshold on the engine's per-word score: below it a region is listed for a "
            "human to check first; it is not a correctness measure and not a statement about the text"
        ),
        "region_count": len(regions),
        "scored_region_count": len(scored),
        "unscored_region_count": len(regions) - len(scored),
        "low_confidence_count": len(low_confidence),
        "low_confidence_regions": low_confidence[:LOW_CONFIDENCE_CAP],
        "low_confidence_capped": len(low_confidence) > LOW_CONFIDENCE_CAP,
        "lowest_score": min(scored) if scored else None,
    }
    losses = [f"subprocess warning: {w['message'][:200]}" for w in warnings]
    if orientation:
        losses.append("JPEG EXIF orientation was applied before OCR; regions use displayed image pixels")
    if fallback_reason:
        losses.append(f"tesseract was unavailable; the rapidocr fallback was used: {fallback_reason}")
    if reading_order.get("applied") and reading_order.get("differs_from_engine_order"):
        losses.append(
            "the reading order was rebuilt from word boxes: the engine's single-block "
            "order interleaved the columns, and the words were re-ordered column by "
            "column without adding or dropping any"
        )
    if reading_order.get("applied") and reading_order.get("blank_lines_dropped"):
        losses.append(
            f"{reading_order['blank_lines_dropped']} blank separator line(s) in the "
            "engine's text are not carried by the rebuilt projection"
        )
    if low_confidence:
        losses.append(
            f"{len(low_confidence)} region(s) scored below the review threshold "
            f"{REVIEW_THRESHOLD}; they are listed in params.review for a human to check"
        )
    return {
        "engine": ENGINE,
        "engine_version": ENGINE_VERSION,
        "text": text,
        "words": words,
        "structure": structure,
        "anchor_summary": anchor_summary,
        "loss_receipt": {
            "engine": ENGINE,
            "engine_version": ENGINE_VERSION,
            "params": {
                **engine_params,
                "requested_engine": requested,
                "coverage_unit": "line anchors",
                # R15/F04: the reading order is a decision with a reason, reported the
                # same way as every other fact, and the word regions below follow it.
                "reading_order": reading_order,
                # Recogniser confidence is review metadata, never an accuracy claim.
                "regions": regions,
                "review": review,
            },
            "losses": losses,
            "covered": covered,
            "total": total,
            "coverage": (covered / total) if total else 1.0,
            "loss_note": (
                "OCR text with per-region boxes/confidence kept as review metadata "
                "(params.regions); the reading order is reported in params.reading_order, "
                "and the engine's own layout is kept whenever the model would not account "
                "for exactly the same words; diagram semantics, handwriting and "
                "low-quality region retries are separate lanes"
                + ("; subprocess warnings retained in params.warnings" if warnings else "")
            ),
        },
    }


def main() -> int:
    if len(sys.argv) == 3 and sys.argv[1] == "--registered-rapidocr" and sys.argv[2] in {"probe", "recognize"}:
        return _registered_rapidocr_stdio(sys.argv[2])
    # R08: the same sidecar stdio job loop the text and PDF routes use, with this
    # route's own identity and capability, so image input reaches the Core through
    # the shared job/attempt/error machinery instead of a private CLI path.
    if "--staging-root" in sys.argv:
        import importlib.util

        # The shared transport sits beside this worker's own category directory, in a
        # source checkout (`services/python-workers/transport/`) and in a staged runtime
        # (`workers/transport/`) alike, so both are tried from this file's location. A
        # fixed parents[3] plus a `services/python-workers/` suffix was correct only for
        # the source layout and left a staged worker unable to start.
        _transport_candidates = (
            Path(__file__).resolve().parent.parent / "transport" / "text_ndjson.py",
            Path(__file__).resolve().parents[2] / "services" / "python-workers" / "transport" / "text_ndjson.py",
        )
        _transport = next((p for p in _transport_candidates if p.is_file()), _transport_candidates[0])
        spec = importlib.util.spec_from_file_location("ocr_transport", _transport)
        if spec is None or spec.loader is None:
            print(json.dumps({"error": "transport module is missing", "engine": ENGINE}))
            return 1
        transport = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(transport)
        parser = argparse.ArgumentParser(description="ArcheAxis OCR worker")
        parser.add_argument("--staging-root", type=Path, required=True)
        args = parser.parse_args()
        return transport.serve_stdio(WORKER_IDENTITY, ["image.ocr"], args.staging_root)

    with contextlib.suppress(AttributeError, OSError):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="ArcheAxis OCR worker")
    parser.add_argument("input", nargs="?", help="image file")
    parser.add_argument("--lang", default="eng")
    parser.add_argument("--probe", action="store_true")
    parser.add_argument("--profile", type=Path, help="explicit public OCR model-profile YAML")
    parser.add_argument(
        "--engine",
        choices=["auto", "tesseract", "rapidocr"],
        default="auto",
        help="auto keeps Tesseract when usable and falls back to RapidOCR when it is absent",
    )
    args = parser.parse_args()
    if not args.probe and not args.input:
        print(json.dumps({"error": "usage: worker_ocr.py <image-file> [--lang eng] [--engine auto|tesseract|rapidocr]"}))
        return 2
    try:
        if args.profile is not None:
            # An explicit profile is the caller's instruction, so a bad one fails the command
            # and never falls back: a silent fallback would answer a different question than
            # the one asked.
            tessdata_dir = load_tessdata_dir(args.profile)
        elif args.probe:
            # No profile and no declaration reader: a probe answers whether the engine is
            # usable, so it reports rather than raises. Only the declaration lookup is
            # tolerated - the profile above and extraction below still fail closed.
            try:
                tessdata_dir = _declared_tessdata(args.lang)
            except Exception as resolution_error:  # noqa: BLE001 - reported, not raised
                out = {"capability": False, "engine": ENGINE, "resolution_failed": True,
                       "reason": f"{type(resolution_error).__name__}: {resolution_error}"}
                print(json.dumps(out, ensure_ascii=False))
                return 0
        else:
            # No explicit profile: prefer language data that can serve this language over
            # an ambient TESSDATA_PREFIX that may be stale (see _declared_tessdata).
            tessdata_dir = _declared_tessdata(args.lang)
        out = probe(args.lang, tessdata_dir) if args.probe else extract(
            Path(args.input),
            args.lang,
            tessdata_dir,
            # An explicit profile is a Tesseract instruction; do not silently answer it with
            # another engine when the caller did not explicitly ask for a fallback.
            engine="tesseract" if args.profile is not None and args.engine == "auto" else args.engine,
        )
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        return 1
    print(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
