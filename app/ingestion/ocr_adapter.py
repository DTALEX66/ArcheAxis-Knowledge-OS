"""AXW-023D: structured OCR adapter (page anchors + quality metrics).

Converts scanned PDF pages / images into per-page OCR blocks with stable
page/region anchors, engine + language metadata and a per-page quality
score (non-space char ratio). Detects language hints from a small keyword
set (zh/eng). Fails closed when pytesseract / tesseract binaries are
unavailable — no fake success, no automatic model downloads.
"""

from __future__ import annotations

import contextlib
import os
import hashlib
import io
import re
import subprocess
from pathlib import Path
from typing import Any

from shared.adapter_contract import AdapterResult
from shared.paths import native_path

def _is_usable_tesseract(candidate: str | Path) -> bool:
    """Check that a Tesseract candidate is runnable, not merely present."""
    try:
        completed = subprocess.run(
            [str(candidate), "--version"],
            check=False,
            capture_output=True,
            text=True,
            timeout=10,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return completed.returncode == 0 and "tesseract" in completed.stdout.casefold()


def _external_roots() -> tuple[Path, ...]:
    """Read the configured shared-tool root at conversion time."""
    return tuple(
        Path(value)
        for value in (
            os.environ.get("OS_EXTERNAL_CONFIG", "").strip(),
            os.environ.get("ARCHEAXIS_EXTERNAL_ROOT", "").strip(),
        )
        if value
    )


def _resolve_tesseract() -> str:
    """Resolve a functioning binary, skipping stale PATH shims on Windows."""
    import shutil

    candidates = [os.environ.get("TESSERACT_CMD", "").strip(), shutil.which("tesseract") or ""]
    for root in _external_roots():
        candidates.extend(
            str(root / relative)
            for relative in (
                Path("10-toolchains") / "scoop" / "apps" / "tesseract" / "current" / "tesseract.exe",
                Path("toolchains") / "scoop" / "apps" / "tesseract" / "current" / "tesseract.exe",
            )
        )
    seen: set[str] = set()
    for candidate in candidates:
        if not candidate:
            continue
        normalized = os.path.normcase(os.path.abspath(candidate))
        if normalized in seen:
            continue
        seen.add(normalized)
        try:
            present = Path(native_path(candidate)).is_file()
        except OSError:
            # Windows untrusted mount points / stale junctions raise WinError 448
            # while traversing a candidate; treat them as unusable and continue.
            continue
        if present and _is_usable_tesseract(candidate):
            return candidate
    return ""


def configure_tesseract() -> tuple[str, str]:
    """Resolve tesseract binary + TESSDATA_PREFIX robustly (fixes broken env).

    The user/session env may carry a stale TESSDATA_PREFIX (e.g. missing the
    "10-" prefix) that makes every OCR call fail with "couldn't load any
    languages". This resolver:
      1. finds the binary via env -> shutil.which -> known scoop paths,
      2. finds a valid tessdata dir via env -> scoop tesseract-languages ->
         tesseract's own tessdata/,
      3. pins pytesseract.tesseract_cmd and os.environ["TESSDATA_PREFIX"].
    """
    binary = _resolve_tesseract()

    def valid_tessdata(candidate: Path) -> bool:
        try:
            resolved = Path(native_path(candidate))
            return resolved.is_dir() and any(resolved.glob("*.traineddata"))
        except OSError:
            return False

    tessdata = ""
    env_prefix = os.environ.get("TESSDATA_PREFIX", "")
    if env_prefix and valid_tessdata(Path(env_prefix)):
        tessdata = env_prefix
    if not tessdata:
        for root in _external_roots():
            for prefix in ("10-toolchains", "toolchains"):
                candidate = root / prefix / "scoop" / "apps" / "tesseract-languages" / "current"
                if valid_tessdata(candidate):
                    tessdata = str(candidate)
                    break
            if tessdata:
                break
    if not tessdata and binary:
        binary_path = Path(binary)
        toolchain_root = next(
            (parent for parent in binary_path.parents if parent.name in {"10-toolchains", "toolchains"}),
            None,
        )
        if toolchain_root is not None:
            candidate = toolchain_root / "scoop" / "apps" / "tesseract-languages" / "current"
            if valid_tessdata(candidate):
                tessdata = str(candidate)
    if not tessdata and binary:
        own = Path(binary).parent / "tessdata"
        if valid_tessdata(own):
            tessdata = str(own)

    try:
        import pytesseract
        if binary:
            pytesseract.pytesseract.tesseract_cmd = binary
        if tessdata:
            os.environ["TESSDATA_PREFIX"] = tessdata
    except ImportError:
        pass
    return binary, tessdata


configure_tesseract()

_LANG_HINTS = {
    "zh": re.compile(r"[\u4e00-\u9fff]"),
    "eng": re.compile(r"[A-Za-z]{3,}"),
}


def _sha256(file_path: str | Path) -> str:
    h = hashlib.sha256()
    with open(native_path(file_path), "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _detect_language(text: str) -> list[str]:
    """Heuristic language hint from OCR text (zh/eng only)."""
    langs: list[str] = []
    for lang, pattern in _LANG_HINTS.items():
        if pattern.search(text):
            langs.append(lang)
    return langs or ["unknown"]


def _quality(text: str) -> float:
    """Non-space printable ratio as a simple per-page OCR quality signal."""
    if not text:
        return 0.0
    non_space = sum(1 for ch in text if not ch.isspace())
    return round(non_space / len(text), 3)


# Expected source identity only. Runtime versions and any verified wheel
# contents constitute separate observations and must not be inferred here.
EXPECTED_OCR_LOCK_SHA256 = "5ddb467491540e4d7cea28572b3a08eb9adfd0fe7e8cecc24291c67a93a3439b"
PDF_STRUCTURED_ENGINE = "ocr-adapter-pdfium-geometry-v2"
IMAGE_STRUCTURED_ENGINE = "ocr-adapter-pillow-image-v2"


def _ocr_pixels(image, lang: str) -> tuple[str, str]:
    """Use the original pixels in memory; never write a sibling temporary file."""
    import pytesseract
    from PIL import Image, ImageOps

    with ImageOps.exif_transpose(image) as oriented:
        if oriented.mode in {"RGBA", "LA"} or "transparency" in oriented.info:
            with oriented.convert("RGBA") as rgba:
                with Image.new("RGB", rgba.size, "white") as flattened:
                    with rgba.getchannel("A") as alpha:
                        flattened.paste(rgba, mask=alpha)
                    text = pytesseract.image_to_string(flattened, lang=lang)
        else:
            with oriented.convert("RGB") as rgb:
                text = pytesseract.image_to_string(rgb, lang=lang)
    return (text or "").strip(), f"pytesseract({lang})"


def _extract_pdf_pages(raw: bytes, lang: str):
    from app.ingestion.pdf_ocr_projection import page_inputs
    from PIL import Image

    with contextlib.closing(page_inputs(raw, 200, mode="embedded-first")) as pages:
        for row in pages:
            if row["embedded_text"] is not None:
                text, engine = row["embedded_text"], "embedded-text"
                raster_sha256 = None
            else:
                png = row["png"]
                if not isinstance(png, bytes):
                    raise ValueError("expected real rendered PDF page")
                with Image.open(io.BytesIO(png)) as image:
                    text, engine = _ocr_pixels(image, lang)
                raster_sha256 = hashlib.sha256(png).hexdigest()
            facts = {
                "page_index": row["page_index"], "page_number": row["page_number"],
                "page_geometry": row["page_geometry"], "raster_geometry": row.get("raster_geometry"),
                "raster_sha256": raster_sha256, "pdf_renderer": row["engine_version"],
                "reading_engine": engine, "text_chars": len(text),
            }
            yield text, facts


def _extract_image_frames(raw: bytes, lang: str):
    from PIL import Image

    with Image.open(io.BytesIO(raw)) as image:
        for index in range(getattr(image, "n_frames", 1)):
            image.seek(index)
            text, engine = _ocr_pixels(image, lang)
            yield text, {
                "page_index": index, "page_number": index+1,
                "image_size_px": list(image.size), "image_format": image.format,
                "reading_engine": engine, "text_chars": len(text),
            }


def convert_ocr(file_path: str | Path, lang: str = "eng+chi_sim") -> AdapterResult:
    """Structured OCR for explicitly new, independent PDF and image projections."""
    path = Path(file_path)
    if not Path(native_path(path)).is_file():
        return AdapterResult(success=False, content="", engine="ocr-adapter", error="file not found")
    engine = "ocr-adapter"
    try:
        from importlib.metadata import version
        import pytesseract
        import PIL  # noqa: F401
        raw = Path(native_path(path)).read_bytes()
        is_pdf = path.suffix.casefold() == ".pdf" or b"%PDF-" in raw[:1024]
        engine = PDF_STRUCTURED_ENGINE if is_pdf else IMAGE_STRUCTURED_ENGINE
        deps = ["pytesseract", "pillow"]
        if is_pdf:
            deps.extend(("pypdfium2", "pdfplumber", "pdfminer-six"))
        observed_versions = {name: version(name) for name in deps}
        iterator = _extract_pdf_pages(raw, lang) if is_pdf else _extract_image_frames(raw, lang)
        blocks, loss, page_facts = [], [], []
        with contextlib.closing(iterator):
            for text, facts in iterator:
                page_facts.append(facts)
                if not text:
                    loss.append(f"page {facts['page_number']}: OCR returned no text")
                    continue
                blocks.append({
                    "kind": "page", "text": text,
                    "anchor": {"page_index": facts["page_index"], "page_number": facts["page_number"]},
                    "metadata": {"engine": facts["reading_engine"], "quality": _quality(text)},
                })
        if not blocks:
            return AdapterResult(success=False, content="", engine=engine,
                                 error="OCR returned no content; treat as degraded.",
                                 metadata={"loss_notes": loss, "pages": page_facts})
        text = "\n\n".join(b["text"] for b in blocks)
        # Tesseract is only an observed engine fact when at least one real OCR
        # call produced/attempted text; embedded-layer-only PDFs are not OCR.
        ocr_used = any(p["reading_engine"].startswith("pytesseract(") for p in page_facts)
        tess_version = str(pytesseract.get_tesseract_version()) if ocr_used else None
        model_hashes = {}
        tessdata = os.environ.get("TESSDATA_PREFIX")
        if ocr_used and tessdata:
            for name in lang.split("+"):
                # Do not treat arbitrary caller strings as paths.
                if not re.fullmatch(r"[A-Za-z0-9_]+", name):
                    continue
                model = Path(native_path(Path(tessdata)/(name+".traineddata")))
                if model.is_file():
                    model_hashes[name] = _sha256(model)
        receipt = {
            "receipt_schema": "aaos-structured-ocr-v2",
            "source_sha256": hashlib.sha256(raw).hexdigest(),
            "content_sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
            "page_count": len(page_facts), "pages": page_facts,
            "dependency_version_observation": observed_versions,
            "expected_lock_sha256": EXPECTED_OCR_LOCK_SHA256,
            "lock_attestation": "VERSION_OBSERVATION_ONLY",
            "language_requested": lang, "tesseract_version": tess_version,
            "language_data_sha256": model_hashes,
            "language_identity": ("EXPLICIT_FILE_HASHES" if ocr_used and set(model_hashes)==set(lang.split("+"))
                                  else ("UNIDENTIFIED" if ocr_used else "NOT_USED")),
            "recognition_accuracy": "UNMEASURED",
            "historical_results": "UNCHANGED_NEW_FIXED_VERSION_ONLY",
        }
        return AdapterResult(success=True, content=text, engine=engine, metadata={
            "char_count": len(text), "block_count": len(blocks),
            "blocks": blocks, "loss_notes": loss, "languages": _detect_language(text),
            "adapter_receipt": receipt,
        })
    except ImportError:
        return AdapterResult(success=False, content="", engine=engine,
                             error="Required OCR/image/PDF renderer dependency is unavailable.")
    except Exception as exc:
        return AdapterResult(success=False, content="", engine=engine,
                             error=f"OCR conversion failed: {exc}")


def convert_ocr_to_run(
    file_path: str | Path,
    db: str | Path,
    source_name: str | None = None,
    version: int = 2,
    lang: str = "eng+chi_sim",
) -> dict[str, Any]:
    """Persist a new structured OCR receipt without rewriting older runs."""
    if version < 2:
        raise ValueError("structured OCR candidate requires a new conversion version >=2")
    result = convert_ocr(file_path, lang=lang)
    if not result.success:
        raise RuntimeError(result.error or "OCR conversion failed")

    from app.ingestion.conversion_run import create_conversion_run, store_conversion_run

    raw_sha = _sha256(file_path)
    receipt = result.metadata["adapter_receipt"]
    if receipt["source_sha256"] != raw_sha:
        raise ValueError("OCR source changed before persistence")
    blocks: list[dict[str, Any]] = result.metadata.get("blocks") or []
    loss = result.metadata.get("loss_notes") or []
    run = create_conversion_run(
        raw_sha256=raw_sha,
        source_name=source_name or Path(file_path).name,
        blocks=blocks,
        engine=result.engine,
        version=version,
        loss_notes=loss,
        adapter_receipt=receipt,
    )
    store_conversion_run(db, run)
    return {
        "run_id": run.run_id,
        "document_id": run.document.document_id,
        "block_count": len(blocks),
        "loss_notes": loss,
        "languages": result.metadata.get("languages", []),
    }
