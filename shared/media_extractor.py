"""Media extraction adapters — adapted from Obsidian-Assistance v6.

PDF page snapshots + video keyframe extraction.
Independent PDFium geometry candidate (for PDF page snapshots only); existing ffmpeg/media routes unchanged.
Gracefully falls back when not installed.

Adapted from: scripts/v6/pdf_page_snapshot.py + video_keyframe_extract.py
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from shared.approved_paths import ApprovedRoots, ApprovedRootsError

_PROJECT_ROOT = Path(__file__).resolve().parents[1]
_APPROVED_ROOTS = ApprovedRoots(source_roots=[_PROJECT_ROOT], output_roots=[_PROJECT_ROOT])


def extract_pdf_pages(
    pdf_path: str,
    output_dir: str = "",
    pages: list[int] | None = None,
    dpi: int = 150,
    approved_roots: ApprovedRoots | None = None,
) -> dict[str, Any]:
    """Independent complete-page raster snapshot, NOT embedded-media export.

    The actual legacy caller contract was zero-based (including input 0), while
    the legacy filename suffix was one-based; correct the misleading docstring,
    not the valid selection semantics. None means at most the first five.
    The new output is a distinct immutable snapshot, not a rewrite of historical
    MuPDF PNGs. Existing approval roots are still the only source/output policy.
    """
    import hashlib
    import struct
    import tempfile

    policy = approved_roots or _APPROVED_ROOTS
    try:
        pdf_file = policy.resolve_source(pdf_path)
        out_dir = policy.resolve_output(output_dir or "data/media")
    except ApprovedRootsError as exc:
        return {"error": str(exc), "pdf": pdf_path}
    if not pdf_file.is_file():
        return {"error": "PDF not found", "pdf": pdf_path}
    if not isinstance(dpi,int) or isinstance(dpi,bool) or dpi<1:
        return {"error":"invalid integer DPI","pdf":pdf_path}
    try:
        from app.ingestion.pdf_ocr_projection import Document, _identity
        dep = {"version": _identity()}
        raw = pdf_file.read_bytes()
        source_sha = hashlib.sha256(raw).hexdigest()
        doc = Document(raw)
    except Exception as exc:
        return {"error":f"PDF snapshot candidate unavailable: {exc}","pdf":pdf_path}

    created_dir = None
    created = []
    result = {"pdf":pdf_path,"source_sha256":source_sha,"snapshot_kind":"rendered-full-page-not-embedded-object",
              "engine":"pdfium-geometry-page-snapshot-candidate","engine_version":dep["version"],
              "projection_identity_policy":"NEW_FIXED_REVISION_ONLY; HISTORICAL_RESULTS_UNCHANGED"}
    try:
        # Read actual count while the native document is open. Legacy code
        # closed it before len(doc), leaving files then raising.
        total = len(doc.pages)
        if total<1:raise ValueError("PDF exposes no pages")
        requested = list(range(min(5,total))) if pages is None else list(pages)
        if any(not isinstance(i,int) or isinstance(i,bool) or i<0 for i in requested):
            raise ValueError("page indices must be zero-based nonnegative integers")
        if len(set(requested))!=len(requested):
            raise ValueError("duplicate page index")
        valid = [i for i in requested if i<total]
        missing = [i for i in requested if i>=total]
        result.update(total_pages=total,requested_page_indices=requested,missing_page_indices=missing)
        if not valid:
            return {**result,"status":"NO_PAGES_SELECTED","pages_extracted":0,"output_files":[],"page_snapshots":[]}
        out_dir.mkdir(parents=True,exist_ok=True)
        # Fresh invocation-owned directory and exclusive file creates protect
        # old named outputs. A caller may select a versioned output root.
        created_dir = Path(tempfile.mkdtemp(prefix="pdfium-geometry-v1-",dir=out_dir))
        created_dir = policy.resolve_output(created_dir)
        page_snapshots=[]
        for i in valid:
            page=doc[i]
            pix=page.get_pixmap(dpi)
            png=pix.tobytes("png")
            if png[:8]!=b"\x89PNG\r\n\x1a\n" or png[12:16]!=b"IHDR":
                raise ValueError("native page renderer did not return PNG")
            width,height=struct.unpack(">II",png[16:24])
            if (width,height)!=(pix.geometry["width_px"],pix.geometry["height_px"]):
                raise ValueError("raster dimensions do not match actual receipt")
            target=policy.resolve_output(created_dir/f"{pdf_file.stem}_p{i+1:03d}.png")
            with target.open("xb") as f:
                created.append(target)
                f.write(png)
            if target.read_bytes()!=png:
                raise ValueError("page snapshot readback mismatch")
            page_snapshots.append({"page_index":i,"page_number":i+1,"file":str(target),
                "sha256":hashlib.sha256(png).hexdigest(),"bytes":len(png),
                "raster_geometry":pix.geometry,"page_geometry":page.page_geometry.receipt(),
                "observed_embedded_image_occurrences":len(page.get_images(full=True)),
                "content_claim":"page raster only; no embedded-object export or OCR claim"})
        return {**result,"status":"RENDERED_PAGES","pages_extracted":len(created),
                "output_files":[str(p) for p in created],"page_snapshots":page_snapshots}
    except Exception as exc:
        # Clean only files created exclusively by this invocation; never remove
        # a prior result, source, or an unowned output directory.
        cleanup_errors=[]
        for target in reversed(created):
            try:target.unlink()
            except OSError as cleanup:cleanup_errors.append(str(cleanup))
        if created_dir is not None:
            try:created_dir.rmdir()
            except OSError as cleanup:cleanup_errors.append(str(cleanup))
        return {**result,"error":f"PDF snapshot candidate failed: {exc}","cleanup_errors":cleanup_errors}
    finally:
        doc.close()


def extract_video_keyframes(
    video_path: str,
    output_dir: str = "",
    interval_seconds: float = 30,
    max_frames: int = 10,
    approved_roots: ApprovedRoots | None = None,
) -> dict[str, Any]:
    """Extract keyframes from a video using ffmpeg.

    Requires: ffmpeg in PATH

    Args:
        video_path: path to video file.
        output_dir: directory for output frames.
        interval_seconds: extract one frame every N seconds.
        max_frames: max frames to extract.

    Returns:
        {video, frames_extracted, output_files: [...]}.
    """
    import subprocess
    from shared.adapter_fixtures import _resolve_ffmpeg_tool

    ffmpeg = _resolve_ffmpeg_tool("ffmpeg")
    if not ffmpeg:
        return {"error": "ffmpeg not found or not runnable. Install ffmpeg first.", "video": video_path}

    policy = approved_roots or _APPROVED_ROOTS
    try:
        video_file = policy.resolve_source(video_path)
        out_dir = policy.resolve_output(output_dir or "data/media/keyframes")
    except ApprovedRootsError as exc:
        return {"error": str(exc), "video": video_path}
    if not video_file.exists():
        return {"error": "Video not found", "video": video_path}

    out_dir.mkdir(parents=True, exist_ok=True)

    output_pattern = str(out_dir / f"{video_file.stem}_frame_%03d.png")

    try:
        subprocess.run(
            [
                ffmpeg,
                "-i",
                str(video_file),
                "-vf",
                f"fps=1/{interval_seconds}",
                "-vframes",
                str(max_frames),
                "-q:v",
                "2",
                output_pattern,
                "-y",
                "-loglevel",
                "error",
            ],
            check=True,
            timeout=120,
        )

        output_files = sorted(out_dir.glob(f"{video_file.stem}_frame_*.png"))
        if not output_files:
            return {"error": "ffmpeg produced no keyframes", "video": video_path}

        import struct

        dimensions: set[tuple[int, int]] = set()
        for output_file in output_files:
            header = output_file.read_bytes()[:24]
            if len(header) < 24 or not header.startswith(b"\x89PNG\r\n\x1a\n"):
                return {"error": "ffmpeg produced an invalid PNG keyframe", "video": video_path}
            dimensions.add(struct.unpack(">II", header[16:24]))
        if len(dimensions) != 1:
            return {"error": "ffmpeg produced inconsistent keyframe dimensions", "video": video_path}
        frame_width, frame_height = dimensions.pop()

        return {
            "video": video_path,
            "frames_extracted": len(output_files),
            "output_files": [str(f) for f in output_files],
            "frame_width": frame_width,
            "frame_height": frame_height,
        }
    except subprocess.TimeoutExpired:
        return {"error": "ffmpeg timed out", "video": video_path}
    except subprocess.CalledProcessError as e:
        return {"error": f"ffmpeg failed: {e}", "video": video_path}


def extract_audio_track(
    video_path: str,
    output_dir: str = "",
    approved_roots: ApprovedRoots | None = None,
) -> dict[str, Any]:
    """Extract a mono 16 kHz PCM WAV suitable for a downstream ASR engine."""
    import subprocess
    from shared.adapter_fixtures import _resolve_ffmpeg_tool

    ffmpeg = _resolve_ffmpeg_tool("ffmpeg")
    if ffmpeg is None:
        return {"error": "ffmpeg not found or not runnable. Install ffmpeg first.", "video": video_path}

    policy = approved_roots or _APPROVED_ROOTS
    try:
        video_file = policy.resolve_source(video_path)
        out_dir = policy.resolve_output(output_dir or "data/media/audio")
    except ApprovedRootsError as exc:
        return {"error": str(exc), "video": video_path}
    if not video_file.is_file():
        return {"error": "Video not found", "video": video_path}

    out_dir.mkdir(parents=True, exist_ok=True)
    output_file = out_dir / f"{video_file.stem}.wav"
    try:
        subprocess.run(
            [
                ffmpeg,
                "-i",
                str(video_file),
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-c:a",
                "pcm_s16le",
                str(output_file),
                "-y",
                "-loglevel",
                "error",
            ],
            check=True,
            timeout=120,
        )
    except subprocess.TimeoutExpired:
        return {"error": "ffmpeg timed out", "video": video_path}
    except subprocess.CalledProcessError as exc:
        return {"error": f"ffmpeg failed: {exc}", "video": video_path}

    import wave

    try:
        with wave.open(str(output_file), "rb") as wav:
            channels = wav.getnchannels()
            sample_rate_hz = wav.getframerate()
            sample_width_bytes = wav.getsampwidth()
            sample_frames = wav.getnframes()
    except (EOFError, wave.Error) as exc:
        return {"error": f"ffmpeg produced invalid WAV: {exc}", "video": video_path}

    if channels != 1 or sample_rate_hz != 16000 or sample_width_bytes != 2 or sample_frames <= 0:
        return {"error": "ffmpeg produced audio that is not mono 16 kHz PCM16", "video": video_path}

    return {
        "video": video_path,
        "output_file": str(output_file),
        "sample_rate_hz": sample_rate_hz,
        "channels": channels,
        "codec": "pcm_s16le",
        "sample_frames": sample_frames,
        "duration_seconds": sample_frames / sample_rate_hz,
    }



def extract_image_text(
    image_path: str,
    *,
    language: str = "eng",
    approved_roots: ApprovedRoots | None = None,
) -> dict[str, Any]:
    """Extract text from an approved image with a locally installed Tesseract engine."""
    try:
        import pytesseract
        from PIL import Image
    except ImportError:
        return {"error": "pytesseract and Pillow are required for image OCR", "image": image_path}

    policy = approved_roots or _APPROVED_ROOTS
    try:
        image_file = policy.resolve_source(image_path)
    except ApprovedRootsError as exc:
        return {"error": str(exc), "image": image_path}
    if not image_file.is_file():
        return {"error": "Image not found", "image": image_path}

    from app.ingestion.ocr_adapter import configure_tesseract

    executable, _tessdata = configure_tesseract()
    if not executable:
        return {"error": "tesseract not found or not runnable. Install Tesseract-OCR first.", "image": image_path}
    pytesseract.pytesseract.tesseract_cmd = executable
    try:
        text = pytesseract.image_to_string(Image.open(image_file), lang=language).strip()
    except (OSError, RuntimeError) as exc:
        return {"error": f"tesseract OCR failed: {exc}", "image": image_path}
    return {
        "image": image_path,
        "engine": "tesseract",
        "language": language,
        "text": text,
        "char_count": len(text),
    }


def media_inventory(source_dir: str) -> dict[str, Any]:
    """Scan a directory for PDFs and videos, return inventory for processing.

    Returns:
        {pdfs: [...], videos: [...], total_size_mb}.
    """
    from shared.source_discovery import discover_sources

    discovery = discover_sources(source_dir, max_files=50)

    pdfs = []
    videos = []

    for f in discovery.get("files", []):
        if f["type"] in ("pdf", "slides", "document"):
            pdfs.append(f)
        elif f["type"] == "video":
            videos.append(f)

    return {
        "source_dir": source_dir,
        "pdf_count": len(pdfs),
        "video_count": len(videos),
        "pdfs": pdfs[:10],
        "videos": videos[:10],
    }
