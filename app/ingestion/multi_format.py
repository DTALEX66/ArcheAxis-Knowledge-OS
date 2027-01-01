"""Multi-format document ingestion adapter.

Unified entry point for converting PDF, Word, PPT, Excel, HTML, images, and
web pages into clean text/Markdown. Uses the shared adapter contract and
fallback fixtures for graceful unavailable-engine handling.

  Format          | Engines (in priority order)
  ────────────────┼──────────────────────────────────────────
  PDF             | markitdown → docling  (marker-pdf REVIEW-BLOCK, excluded)
  DOCX / PPT/XLS  | markitdown
  HTML            | trafilatura → safe-http+raw
  Image           | pytesseract+tesseract (real OCR; unavailable if no Tesseract)
  Media (video/au)| convert_ffmpeg (metadata-only; no ASR — never claimed as content)
  JSON Canvas     | native JSON Canvas text-node projection
  TXT / MD        | passthrough (always available)

All engines are optional. The adapter contract (shared/adapter_contract)
classifies each as installed / unavailable; the call chain tries each
declared engine and returns the first success with non-empty content or a
clear error. A conversion never claims success from metadata alone
(MFX-010 honest-capability guard).
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from shared.adapter_contract import (
    AdapterResult,
)
from shared.approved_paths import ApprovedRoots, ApprovedRootsError
from shared.paths import native_path, ordinary_path
from shared.safe_http import SafeHTTPPolicy, fetch

_PROJECT_ROOT = Path(__file__).resolve().parents[1]
_APPROVED_ROOTS = ApprovedRoots(source_roots=[_PROJECT_ROOT], output_roots=[_PROJECT_ROOT])


@dataclass(frozen=True)
class ConversionTrace:
    """Path-free record of the engines considered for one conversion."""

    attempted_engines: tuple[str, ...]
    fallback_used: bool
    fallback_reason: str | None = None
    pdf_ocr_receipt: dict[str, Any] | None = None

# ── Format detection ──


def detect_format(file_path: str | Path) -> str:
    """Return a short format key: pdf, docx, pptx, xlsx, html, md, txt, image, unknown."""
    ext = Path(file_path).suffix.lower()
    mapping = {
        ".pdf": "pdf",
        ".docx": "docx",
        ".doc": "docx",
        ".pptx": "pptx",
        ".ppt": "pptx",
        ".xlsx": "xlsx",
        ".xls": "xlsx",
        ".html": "html",
        ".htm": "html",
        ".md": "md",
        ".markdown": "md",
        ".canvas": "canvas",
        ".txt": "txt",
        ".png": "image",
        ".jpg": "image",
        ".jpeg": "image",
        ".gif": "image",
        ".bmp": "image",
        ".webp": "image",
        ".mp4": "media_video",
        ".mov": "media_video",
        ".mkv": "media_video",
        ".avi": "media_video",
        ".webm": "media_video",
        ".mp3": "media_audio",
        ".wav": "media_audio",
        ".m4a": "media_audio",
        ".flac": "media_audio",
        ".csv": "csv",
    }
    return mapping.get(ext, "unknown")


# ── Content-based format detection (H2: Magika ONNX) ──

# Magika label → multi_format key mapping
_CONTENT_FORMAT_MAP: dict[str, str] = {
    "pdf": "pdf", "docx": "docx", "xlsx": "xlsx", "pptx": "pptx",
    "doc": "docx", "xls": "xlsx", "ppt": "pptx",
    "odt": "odt", "ods": "xlsx", "odp": "pptx",
    "html": "html", "xml": "html", "sgml": "html",
    "txt": "txt", "markdown": "md", "csv": "csv", "tsv": "csv",
    # JSON-like labels: fall back to extension detection so formats like
    # .canvas (JSON Canvas) keep their specific handler instead of
    # collapsing into generic text.
    "yaml": "txt", "toml": "txt",
    "png": "image", "jpeg": "image", "gif": "image", "webp": "image",
    "bmp": "image", "tiff": "image", "ico": "image", "svg": "image",
    "mp3": "media_audio", "wav": "media_audio", "flac": "media_audio",
    "m4a": "media_audio", "ogg": "media_audio",
    "mp4": "media_video", "mkv": "media_video", "webm": "media_video",
    "flv": "media_video",
    "zip": "unknown", "tar": "unknown", "gzip": "unknown",
    "epub": "docx", "rtf": "rtf",
    "python": "txt", "javascript": "txt", "shell": "txt",
}


def detect_format_from_content(file_path: str | Path) -> str:
    """Use Magika content detection for robust format identification.

    Falls back to extension-based detection if Magika model is unavailable
    or if the detected label doesn't map to a known engine.

    Text formats (txt/md/csv/tsv) trust the extension FIRST: Magika
    frequently mislabels GBK/GB2312-encoded Chinese text files as csv or
    html, which would route them to the wrong engine (e.g. markitdown)
    and silently mangle the encoding. A .txt file is always read with
    the passthrough engine's encoding cascade; content detection stays
    authoritative only for formats whose extension is ambiguous or whose
    content is genuinely binary.
    """
    path = Path(file_path)
    if not Path(native_path(path)).is_file():
        return detect_format(file_path)

    ext = path.suffix.lower()
    if ext in {".txt", ".md", ".markdown", ".csv", ".tsv"}:
        return detect_format(file_path)

    try:
        from shared.file_detection import detect, is_available

        if not is_available():
            return detect_format(file_path)

        content = path.read_bytes()[:8192]  # first 8KB sufficient for Magika
        result = detect(content, path_hint=path.name)
        label = str(result.get("label", "unknown"))
        return _CONTENT_FORMAT_MAP.get(label, detect_format(file_path))
    except (OSError, ImportError):
        return detect_format(file_path)


# ── Engine wrappers ──


def _via_markitdown(file_path: str) -> AdapterResult:
    from markitdown import MarkItDown

    md = MarkItDown()
    result = md.convert(str(file_path))
    text = result.text_content
    return AdapterResult(
        success=True,
        content=text,
        engine="markitdown",
        metadata={"char_count": len(text)},
    )


def _via_rtf(file_path: str) -> AdapterResult:
    """Parse RTF with striprtf (real content, never raw RTF source).

    markitdown has no RTF converter and silently returns the raw RTF
    source as "content"; striprtf actually decodes control words and
    character escapes. Fail closed if striprtf is unavailable rather
    than claiming source-as-content success.
    """
    try:
        from striprtf.striprtf import rtf_to_text
    except ImportError as exc:  # pragma: no cover - dependency gate
        raise ValueError("striprtf not installed; cannot convert RTF") from exc

    raw = Path(file_path).read_bytes()
    # RTF is ASCII-escaped: decode leniently, striprtf handles \uN escapes.
    text = rtf_to_text(raw.decode("ascii", errors="ignore"))
    if not text.strip():
        raise ValueError("RTF contained no readable text")
    return AdapterResult(
        success=True,
        content=text.strip(),
        engine="striprtf",
        metadata={"char_count": len(text.strip())},
    )


def _via_odt(file_path: str) -> AdapterResult:
    """Extract text from an ODF (ODT) zip container via stdlib XML.

    ODT is a zip archive whose content.xml holds the document text in
    ODF XML. markitdown lacks an ODF converter; this uses defusedxml
    (already in the dependency tree) with stdlib zipfile, so no extra
    dependency is required and XXE/billion-laughs is blocked.
    """
    import zipfile

    from defusedxml import ElementTree as ET  # noqa: N817 - stdlib-style alias

    with zipfile.ZipFile(file_path) as zf:
        try:
            content_xml = zf.read("content.xml")
        except KeyError as exc:
            raise ValueError("ODT archive missing content.xml") from exc

    root = ET.fromstring(content_xml)
    # Walk all text:p paragraphs, joining with newlines.
    parts: list[str] = []
    for elem in root.iter():
        tag = elem.tag.rsplit("}", 1)[-1]  # strip namespace
        if tag == "p":
            parts.append("".join(elem.itertext()).strip())
    text = "\n".join(p for p in parts if p)
    if not text.strip():
        raise ValueError("ODT contained no readable text")
    return AdapterResult(
        success=True,
        content=text.strip(),
        engine="odf-xml",
        metadata={"char_count": len(text.strip())},
    )


def _via_image_ocr(file_path: str) -> AdapterResult:
    """OCR an image with Tesseract + pytesseract (real content conversion).

    This is the honest image engine: it returns success only when real text
    was extracted. If Tesseract/pytesseract is unavailable it returns a clear
    unavailable failure (never a metadata-only fake success). An image whose
    OCR yields no text is reported as a warning rather than content success.
    """
    import shared.adapter_fixtures as _af
    from app.ingestion.ocr_adapter import configure_tesseract

    # Re-evaluate per conversion: a portable Green launch can supply the
    # external tool root after this module was first imported.
    configure_tesseract()

    if not (_af._tesseract_available() and _af._pytesseract_importable()):
        return AdapterResult(
            success=False,
            content="",
            engine="ocr-unavailable",
            error=(
                "Image OCR requires Tesseract-OCR (system) and pytesseract (Python). "
                "Install both to OCR images; no metadata is claimed as content."
            ),
        )
    try:
        import pytesseract
        from PIL import Image

        text = pytesseract.image_to_string(Image.open(str(file_path)))
    except Exception as exc:  # pragma: no cover - depends on host tooling
        return AdapterResult(
            success=False,
            content="",
            engine="pytesseract",
            error=f"pytesseract OCR failed: {exc}",
        )
    if not text.strip():
        return AdapterResult(
            success=False,
            content="",
            engine="pytesseract",
            error="Image OCR returned no text; treat as degraded (no content).",
        )
    return AdapterResult(
        success=True,
        content=text,
        engine="pytesseract+tesseract",
        metadata={"char_count": len(text)},
    )


def _via_marker(file_path: str) -> AdapterResult:
    from marker.converters.pdf import PdfConverter
    from marker.models import create_model_dict

    converter = PdfConverter(artifact_dict=create_model_dict())
    rendered = converter(file_path)
    text = rendered.markdown
    return AdapterResult(
        success=True,
        content=text,
        engine="marker-pdf",
        metadata={"char_count": len(text)},
    )


def _via_docling(file_path: str) -> AdapterResult:
    from docling.document_converter import DocumentConverter

    converter = DocumentConverter()
    result = converter.convert(file_path)
    text = result.document.export_to_markdown()
    return AdapterResult(
        success=True,
        content=text,
        engine="docling",
        metadata={"char_count": len(text)},
    )


# Independent future release candidate. Do not register it in the installed
# application before versioned fixed-source/Core qualification.
PDF_OCR_CANDIDATE_ENGINE = "pytesseract+tesseract(pdfium-geometry-v1)"

def _via_pdf_ocr(file_path: str) -> AdapterResult:
    """Real OCR of every page, preserving original page number and blank loss.

    Distinct new projection identity; this route never overwrites historical
    conversions or authorizes material. The existing configured Tesseract,
    language request and fallback order are retained.
    """
    import contextlib
    import hashlib
    import io
    import shared.adapter_fixtures as _af
    from app.ingestion.ocr_adapter import EXPECTED_OCR_LOCK_SHA256, configure_tesseract

    binary, tessdata = configure_tesseract()
    if not (_af._tesseract_available() and _af._pytesseract_importable()):
        return AdapterResult(success=False,content="",engine=PDF_OCR_CANDIDATE_ENGINE,
            error="Scanned-PDF OCR requires real Tesseract and pytesseract; no metadata is content.")
    try:
        import pytesseract
        from PIL import Image
        from app.ingestion.pdf_ocr_projection import page_inputs, assemble_ocr_pages
        from importlib.metadata import version
    except ImportError:
        return AdapterResult(success=False,content="",engine=PDF_OCR_CANDIDATE_ENGINE,
            error="Candidate PDF/OCR dependencies unavailable.")
    try:
        requested="chi_sim+eng"
        actual_languages=set(pytesseract.get_languages())
        missing=sorted(set(requested.split("+"))-actual_languages)
        if missing:
            return AdapterResult(success=False,content="",engine=PDF_OCR_CANDIDATE_ENGINE,
                error="Scanned-PDF OCR required language data missing: "+", ".join(missing))
        observed_tess_version=str(pytesseract.get_tesseract_version())
        models={}
        if tessdata:
            for name in requested.split("+"):
                model_path=Path(native_path(Path(tessdata)/(name+".traineddata")))
                if model_path.is_file():
                    models[name]=hashlib.sha256(model_path.read_bytes()).hexdigest()
        # One immutable input snapshot for every page of this conversion.
        raw=Path(native_path(file_path)).read_bytes()
        source_digest=hashlib.sha256(raw).hexdigest()
        observed=[]; page_facts=[]; pdf_engine_version=None
        with contextlib.closing(page_inputs(raw,200,mode="all-pages")) as inputs:
            for row in inputs:
                pixels=row["png"]
                if not isinstance(pixels,bytes):raise ValueError("expected real PDF page raster")
                with Image.open(io.BytesIO(pixels)) as source:
                    with source.convert("RGB") as img:
                        text=pytesseract.image_to_string(img,lang=requested)
                if not isinstance(text,str):raise ValueError("OCR text result is not a string")
                text=text.strip()
                page_no=row["page_number"]
                observed.append((page_no,text))
                page_facts.append({"page_number":page_no,"page_index":row["page_index"],
                    "page_geometry":row["page_geometry"],"raster_geometry":row["raster_geometry"],
                    "raster_sha256":hashlib.sha256(pixels).hexdigest(),"text_chars":len(text)})
                if pdf_engine_version is not None and pdf_engine_version!=row["engine_version"]:
                    raise ValueError("PDF renderer identity changed during page conversion")
                pdf_engine_version=row["engine_version"]
        assembled=assemble_ocr_pages(tuple(observed))
        content=assembled["content"]
        offset=0
        for row, (page_no, text) in zip(page_facts, observed, strict=True):
            if text:
                prefix=("\n\n" if offset else "")+f"<!-- page {page_no} -->\n"
                start=offset+len(prefix)
                end=start+len(text)
                if content[start:end]!=text:
                    raise ValueError("OCR page span does not match assembled content")
                row["content_span"]=[start,end]
                offset=end
            else:
                row["content_span"]=None
        metadata={"receipt_schema":"aaos-pdf-ocr-projection-v2","char_count":len(content),
            "content_sha256":hashlib.sha256(content.encode("utf-8")).hexdigest(),
            "expected_lock_sha256":EXPECTED_OCR_LOCK_SHA256,
            "dependency_version_observation":{name:version(name) for name in
                ("pypdfium2","pdfplumber","pdfminer-six","pytesseract","pillow")},
            "lock_attestation":"VERSION_OBSERVATION_ONLY",
            "source_sha256":source_digest,"page_count":len(observed),
            "empty_pages":assembled["empty_pages"],"pages":page_facts,
            "engine_version":{"pytesseract":pytesseract.__version__,"tesseract":observed_tess_version,
                              "pdf_renderer":pdf_engine_version,"projection":"geometry-v1"},
            "language_requested":requested,"language_data_sha256":models,
            "language_identity":"EXPLICIT_FILE_HASHES" if len(models)==2 else "UNIDENTIFIED",
            "recognition_accuracy":"UNMEASURED",
            "projection_identity_policy":"NEW_FIXED_REVISION_ONLY; HISTORICAL_RESULTS_UNCHANGED"}
        if not assembled["success"]:
            return AdapterResult(success=False,content="",engine=PDF_OCR_CANDIDATE_ENGINE,metadata=metadata,
                error="Scanned-PDF OCR returned no text; treat as degraded (no content).")
        return AdapterResult(success=True,content=content,engine=PDF_OCR_CANDIDATE_ENGINE,metadata=metadata)
    except Exception as exc:
        return AdapterResult(success=False,content="",engine=PDF_OCR_CANDIDATE_ENGINE,
            error=f"Scanned-PDF OCR candidate failed: {exc}")


def _via_trafilatura(html: str) -> AdapterResult:
    import trafilatura

    text = trafilatura.extract(html, output_format="markdown")
    if not text:
        return AdapterResult(
            success=False, content="", engine="trafilatura", error="trafilatura returned empty"
        )
    return AdapterResult(
        success=True,
        content=text,
        engine="trafilatura",
        metadata={"char_count": len(text)},
    )


def _via_read(file_path: str) -> AdapterResult:
    raw = Path(file_path).read_bytes()
    text = _decode_text_bytes(raw, file_path)
    return AdapterResult(
        success=True,
        content=text,
        engine="passthrough",
        metadata={"char_count": len(text)},
    )


def _decode_text_bytes(raw: bytes, source: str = "<bytes>") -> str:
    """Decode a text file with UTF-8 first, then common legacy encodings.

    Chinese-Windows text files are frequently GBK/GB2312; a naive UTF-8
    read with errors=replace silently mangles them. Decode strictly and
    fall back through GB18030 (superset of GBK/GB2312) before finally
    degrading to UTF-8-with-replacement so every caller gets real text
    when a legacy encoding is in play.
    """
    for encoding in ("utf-8", "gb18030", "utf-16", "latin-1"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def _via_canvas(file_path: str) -> AdapterResult:
    """Project JSON Canvas nodes without executing files or following links.

    Uses shared/json_canvas.py validator (ADS-003) for spec-compliant validation.
    Unknown fields are preserved on roundtrip.
    """
    from shared.json_canvas import CanvasError, validate_json_canvas

    raw = Path(file_path).read_text(encoding="utf-8")
    payload = json.loads(raw)

    try:
        validate_json_canvas(payload)
    except CanvasError as e:
        raise ValueError(f"Invalid JSON Canvas: {e}") from e

    sections: list[str] = []
    for node in payload["nodes"]:
        node_type = node.get("type")
        if node_type == "text":
            text = node.get("text")
            if isinstance(text, str) and text.strip():
                sections.append(text.strip())
        elif node_type in {"file", "link", "group"}:
            label = node.get("file") or node.get("url") or node.get("label")
            if isinstance(label, str) and label.strip():
                sections.append(f"- {node_type}: {label.strip()}")

    text = "\n\n".join(sections)
    return AdapterResult(
        success=True,
        content=text,
        engine="json-canvas",
        metadata={"char_count": len(text), "node_count": len(payload["nodes"])},
    )


# ── Adapter-framework wrappers (using shared/adapter_fixtures) ──
# These integrate the adapter contract (O-series) into the product pipeline.


def _via_adapter_fixtures(fmt: str, adapters: list[str]) -> list[tuple[str, Any]]:
    """Build engine chain entries for the given format from adapter fixtures.

    Each adapter name maps to a function in ``shared.adapter_fixtures``.
    Returns (engine_name, wrapper_fn) tuples ready for ``_ENGINES``.
    """
    # Lazy-import to avoid pulling heavy trees at module level
    import shared.adapter_fixtures as _af

    supported = {
        "convert_newspaper4k",
        "convert_readabilipy",
        "convert_scrapling",
        "convert_pillow",
        "convert_ffmpeg",
        "convert_youtube_transcript",
        "convert_docling",
        "convert_markitdown",
        "convert_trafilatura",
    }
    from shared.adapter_contract import AdapterInput

    entries: list[tuple[str, Any]] = []
    for name in adapters:
        if name not in supported:
            continue

        def _make_wrapper(_name=name):
            def wrapper(file_path: str) -> AdapterResult:
                inp = AdapterInput(source=file_path)
                return getattr(_af, _name)(inp)
            return wrapper

        entries.append((name.replace("convert_", ""), _make_wrapper()))
    return entries


def _via_local_media_transcription(file_path: str) -> AdapterResult:
    """Use the configured local ASR model before any metadata-only fallback."""
    from app.ingestion.media_adapter import convert_media

    return convert_media(file_path)


def _via_media_metadata(file_path: str) -> AdapterResult:
    """Expose container facts as a clear degraded state, never as a transcript.

    FFmpeg can verify a media container and its streams, but it cannot turn
    speech into learning content.  Keep that useful diagnostic in the error
    while requiring a local ASR engine for a successful media conversion.
    """
    from shared.adapter_contract import AdapterInput
    from shared.adapter_fixtures import convert_ffmpeg

    result = convert_ffmpeg(AdapterInput(source=file_path))
    if result.success:
        return AdapterResult(
            success=False,
            content="",
            engine="ffmpeg-metadata",
            error="metadata-only FFmpeg inspection completed; local ASR transcript is still required.",
            metadata=result.metadata,
        )
    return result


# ── Engine chain map ──

_ENGINES: dict[str, list[tuple[str, Any]]] = {
    "pdf": [
        ("markitdown", _via_markitdown),
        # marker-pdf (_via_marker) EXCLUDED: supply-chain ledger B003
        # (Marker) is REVIEW-BLOCK — code Apache-2.0 but weights are a
        # modified OpenRAIL-M requiring separate review. Must not be a
        # default engine. Re-add only after weight licensing resolves.
        (PDF_OCR_CANDIDATE_ENGINE, _via_pdf_ocr),
        ("docling", _via_docling),
    ],
    "docx": [("markitdown", _via_markitdown)],
    "pptx": [("markitdown", _via_markitdown)],
    "xlsx": [("markitdown", _via_markitdown)],
    "csv": [("markitdown", _via_markitdown)],
    "html": [
        ("trafilatura", lambda p: _via_trafilatura(Path(p).read_text(encoding="utf-8", errors="replace"))),
        ("safe-http+raw", _via_read),
    ],
    "image": [
        ("pytesseract+tesseract", _via_image_ocr),
        ("markitdown", _via_markitdown),
    ],
    "media_video": [("local-asr", _via_local_media_transcription), ("ffmpeg-metadata", _via_media_metadata)],
    "media_audio": [("local-asr", _via_local_media_transcription), ("ffmpeg-metadata", _via_media_metadata)],
    "article": _via_adapter_fixtures("article", ["convert_newspaper4k", "convert_readabilipy"]),
    "md": [("passthrough", _via_read)],
    "txt": [("passthrough", _via_read)],
    "canvas": [("json-canvas", _via_canvas)],
    "rtf": [("striprtf", _via_rtf), ("markitdown", _via_markitdown)],
    "odt": [("odf-xml", _via_odt), ("markitdown", _via_markitdown)],
}


def convert_file(
    file_path: str | Path,
    fmt: str | None = None,
    *,
    quality: bool = False,
) -> tuple[str, str] | tuple[str, str, dict[str, object]]:
    """Convert a file to text/Markdown using the best available engine.

    Args:
        file_path: Path to the input file.
        fmt: Optional format override (auto-detected if None).
        quality: If True, also return quality assessment dict as third element.

    Returns:
        (text_content, engine_used) tuple, or (text_content, engine_used, quality)
        if quality=True.

    Raises:
        RuntimeError: If all engines fail for this format.
    """
    content, engine, trace = convert_file_with_trace(file_path, fmt)
    if quality:
        from shared.text_quality import assess_conversion

        report = assess_conversion(source_path=str(file_path), output_text=content)
        report.update(
            attempted_engines=list(trace.attempted_engines),
            fallback_used=trace.fallback_used,
            fallback_reason=trace.fallback_reason,
        )
        return content, engine, report
    return content, engine


def convert_file_with_trace(
    file_path: str | Path,
    fmt: str | None = None,
) -> tuple[str, str, ConversionTrace]:
    """Convert a file and retain the selected route's fallback decision.

    The existing two-tuple ``convert_file`` API remains unchanged.  Callers that
    persist a format receipt use this variant so a successful fallback cannot be
    mistaken for a first-choice conversion.
    """
    fmt = fmt or detect_format_from_content(file_path)
    engines = _ENGINES.get(fmt)

    if not engines:
        # Unknown format — try markitdown as universal fallback
        engines = [("markitdown", _via_markitdown)]

    errors: list[str] = []
    attempted: list[str] = []
    for engine_name, engine_fn in engines:
        attempted.append(engine_name)
        try:
            result: AdapterResult = engine_fn(str(file_path))
            # Content post-condition: a conversion only "succeeds" when it
            # produced non-empty text. Empty/whitespace-only output (e.g. a
            # metadata-only or placeholder result) must not be claimed as
            # content success (MFX-010 honest-capability guard).
            if result.success and result.content.strip():
                trace = ConversionTrace(
                    attempted_engines=tuple(attempted),
                    fallback_used=len(attempted) > 1,
                    fallback_reason=(
                        "fallback used after: " + ", ".join(attempted[:-1])
                        if len(attempted) > 1
                        else None
                    ),
                    pdf_ocr_receipt=(result.metadata
                        if result.engine == PDF_OCR_CANDIDATE_ENGINE else None),
                )
                return result.content, result.engine, trace
            reason = result.error or "returned empty content"
            errors.append(f"{engine_name}: {reason}")
        except ImportError as e:
            errors.append(f"{engine_name}: not installed ({e})")
        except Exception as e:
            errors.append(f"{engine_name}: {e}")

    raise RuntimeError(
        f"No engine could convert {fmt} file '{file_path}': {'; '.join(errors)}"
    )


def convert_url(url: str) -> tuple[str, str]:
    """Fetch and convert a web page URL to text/Markdown.

    Uses the adapter contract to determine the best available web engine.
    Falls back to raw HTML (no markdown conversion) when no web extraction
    engine is installed.

    Tries installed adapters in priority order:
      1. newspaper4k (news articles, auto-detect if supported)
      2. readabilipy (Mozilla Readability — general article extraction)
      3. trafilatura (if installed)
      4. safe-http+raw (always available)

    Returns:
        (text_content, engine_used)

    Raises:
        RuntimeError: If HTTP fetch fails.
    """
    parsed = urlsplit(url)
    hostname = (parsed.hostname or "").rstrip(".").casefold()
    if hostname in {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}:
        from shared.adapter_contract import AdapterInput
        from shared.adapter_fixtures import convert_youtube_transcript

        transcript = convert_youtube_transcript(AdapterInput(source=url))
        if transcript.success:
            return transcript.content, transcript.engine

    response = fetch(
        url,
        policy=SafeHTTPPolicy(
            max_bytes=5_000_000,
            allowed_content_types=("text/html", "application/xhtml+xml"),
        ),
    )
    html = response.body.decode("utf-8", errors="replace")

    # Try installed web adapters through the adapter contract
    from shared.adapter_contract import AdapterInput
    from shared.adapter_fixtures import (
        convert_newspaper4k,
        convert_readabilipy,
    )

    inp = AdapterInput(source=url)
    adapter_results: list[tuple[str, AdapterResult]] = []

    # 1) newspaper4k — news article extraction
    try:
        result = convert_newspaper4k(inp)
        adapter_results.append(("newspaper4k", result))
    except Exception:
        pass

    # 2) readabilipy — general readability extraction
    try:
        result = convert_readabilipy(inp)
        adapter_results.append(("readabilipy", result))
    except Exception:
        pass

    # 3) trafilatura — HTML extraction
    try:
        import trafilatura  # noqa: F401
        text = trafilatura.extract(html, output_format="markdown")
        if text:
            return text, "safe-http+trafilatura"
    except ImportError:
        pass

    # 4) Return first successful adapter result
    for engine_name, result in adapter_results:
        if result.success:
            return result.content, f"safe-http+{engine_name}"

    # Fallback: return raw HTML (always available)
    return html, "safe-http+raw"


# ── Batch conversion ──


def convert_directory(
    directory: str | Path,
    pattern: str = "*.*",
    limit: int = 50,
) -> list[dict]:
    """Convert all files in a directory to Markdown.

    Returns list of {path, format, content, engine}.
    Skips files where all engines fail (logs warning).
    """
    from loguru import logger

    results = []
    dir_path = Path(directory).resolve()
    files = sorted(Path(native_path(dir_path)).glob(pattern))[:limit]

    for fp in files:
        if Path(native_path(fp)).is_dir():
            continue
        fmt = detect_format(fp)
        if fmt == "unknown":
            logger.debug(f"Skip unknown format: {fp.name}")
            continue
        try:
            content, engine = convert_file(fp, fmt)
            results.append(
                {
                    "path": str(ordinary_path(fp)),
                    "relative_path": str(ordinary_path(fp).relative_to(dir_path)),
                    "format": fmt,
                    "content": content,
                    "engine": engine,
                }
            )
        except RuntimeError as e:
            logger.warning(f"Convert failed: {fp.name} — {e}")

    return results


def convert_directory_resumable(
    directory: str | Path,
    manifest_path: str | Path,
    pattern: str = "**/*",
    max_files: int = 200,
    output_dir: str | Path | None = None,
) -> dict:
    """Convert files to durable Markdown artifacts with fingerprint-verified resume."""
    import os
    import tempfile

    from shared.processing_manifest import (
        ProcessingManifest,
        file_sha256,
        source_artifact_key,
    )

    root = Path(directory).resolve()
    if not Path(native_path(root)).is_dir():
        raise ValueError(f"directory not found: {root}")
    manifest_file = Path(manifest_path).resolve()
    artifacts = Path(output_dir).resolve() if output_dir else manifest_file.parent / "artifacts"
    output_root = Path(output_dir).resolve() if output_dir else manifest_file.parent
    if not Path(native_path(output_root)).is_dir():
        output_root = output_root.parent
    manifest_root = manifest_file.parent if Path(native_path(manifest_file.parent)).is_dir() else manifest_file.parent.parent
    if not Path(native_path(output_root)).is_dir() or not Path(native_path(manifest_root)).is_dir():
        raise ValueError(f"output root parent not found: {output_root}")
    approved = ApprovedRoots(source_roots=[root], output_roots=[output_root, manifest_root])
    manifest_file = approved.resolve_output(manifest_file)
    artifacts = approved.resolve_output(artifacts)
    Path(native_path(artifacts)).mkdir(parents=True, exist_ok=True)
    manifest = ProcessingManifest(manifest_file)
    results: list[dict] = []
    resumed = processed = 0

    for file_path in sorted(ordinary_path(p) for p in Path(native_path(root)).glob(pattern)):
        if processed >= max_files:
            break
        if not Path(native_path(file_path)).is_file():
            continue
        try:
            resolved_file = approved.resolve_source(file_path)
        except ApprovedRootsError:
            continue
        if resolved_file == manifest_file or artifacts in resolved_file.parents:
            continue
        relative = resolved_file.relative_to(root).as_posix()
        if manifest.can_resume(relative, resolved_file, approved_roots=approved):
            latest = manifest.latest()[relative]
            resumed += 1
            results.append(
                {"path": relative, "status": "resumed", "output": latest["output"]}
            )
            continue

        processed += 1
        fmt = detect_format(resolved_file)
        source_hash = file_sha256(resolved_file)
        if fmt == "unknown":
            manifest.record(
                relative,
                status="needs_review",
                handler="unsupported-format",
                error=f"unsupported extension: {resolved_file.suffix.lower()}",
                metadata={"source_sha256": source_hash},
            )
            results.append({"path": relative, "status": "needs_review", "format": fmt})
            continue

        temporary: Path | None = None
        try:
            content, engine = convert_file(resolved_file, fmt)
            if file_sha256(resolved_file) != source_hash:
                raise RuntimeError("source changed during conversion")
            output = artifacts / f"{source_artifact_key(resolved_file, root)}.md"
            with tempfile.NamedTemporaryFile(
                "w",
                encoding="utf-8",
                newline="\n",
                dir=native_path(artifacts),
                delete=False,
                suffix=".tmp",
            ) as stream:
                stream.write(content)
                temporary = Path(stream.name)
            os.replace(native_path(temporary), native_path(output))
            output_hash = file_sha256(output)
        except Exception as exc:
            if temporary is not None:
                Path(native_path(temporary)).unlink(missing_ok=True)
            manifest.record(
                relative,
                status="failed",
                handler="fallback-chain",
                error=f"{type(exc).__name__}: {exc}",
                metadata={"format": fmt, "source_sha256": source_hash},
            )
            results.append({"path": relative, "status": "failed", "format": fmt})
            continue

        manifest.record(
            relative,
            status="converted",
            handler=engine,
            output=str(output),
            metadata={
                "format": fmt,
                "character_count": len(content),
                "source_sha256": source_hash,
                "output_sha256": output_hash,
                "handler_version": 1,
            },
        )
        results.append(
            {
                "path": relative,
                "status": "converted",
                "format": fmt,
                "engine": engine,
                "output": str(output),
            }
        )

    return {
        "root": str(root),
        "manifest": str(manifest_file),
        "output_dir": str(artifacts),
        "processed": processed,
        "resumed": resumed,
        "summary": manifest.summary(),
        "results": results,
    }
