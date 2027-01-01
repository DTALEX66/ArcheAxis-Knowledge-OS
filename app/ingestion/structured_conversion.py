"""Build auditable ConversionRuns for workspace file intake."""
from __future__ import annotations

import hashlib
import re
from typing import Any
from pathlib import Path

from app.ingestion.conversion_run import ConversionRun, create_conversion_run


def _flat_text_blocks(content: str) -> list[dict[str, object]]:
    """Create stable paragraph anchors when a format has no native structure."""
    blocks: list[dict[str, object]] = []
    for ordinal, match in enumerate(re.finditer(r"\S.*?(?:\n\s*\n|\Z)", content, re.S), start=1):
        text = match.group(0).strip()
        if text:
            blocks.append(
                {
                    "kind": "paragraph",
                    "text": text,
                    "anchor": {
                        "ordinal": ordinal,
                        "char_start": match.start(),
                        "char_end": match.end(),
                    },
                }
            )
    return blocks


def _pdf_blocks(path: Path) -> tuple[list[dict[str, object]], list[str]]:
    """Extract page/text/table structure without requiring OCR tooling."""
    import pdfplumber

    blocks: list[dict[str, object]] = []
    loss_notes: list[str] = []
    with pdfplumber.open(path) as document:
        for page_index, page in enumerate(document.pages):
            page_number = page_index + 1
            text = (page.extract_text() or "").strip()
            page_anchor = {
                "page_index": page_index,
                "page_number": page_number,
                "bbox": [0, 0, page.width, page.height],
            }
            if text:
                blocks.append({"kind": "page", "text": text, "anchor": page_anchor})
            else:
                loss_notes.append(f"page {page_number}: no embedded text extracted")
            if page.images:
                loss_notes.append(
                    f"page {page_number}: image semantics retained as a loss boundary"
                )
            for table_index, table in enumerate(page.find_tables(), start=1):
                rows = table.extract()
                table_text = "\n".join(
                    " | ".join((cell or "").strip() for cell in row) for row in rows
                ).strip()
                if table_text:
                    blocks.append(
                        {
                            "kind": "table",
                            "text": table_text,
                            "anchor": {
                                **page_anchor,
                                "table_index": table_index,
                                "bbox": list(table.bbox),
                            },
                        }
                    )
    if not blocks:
        raise RuntimeError("PDF structural extraction produced no blocks")
    return blocks, loss_notes


def _ocr_blocks(content: str, raw_sha256: str, receipt: dict[str, Any]):
    """Bind OCR-derived text to precise page spans; never reinterpret stored v1."""
    if (receipt.get("receipt_schema") != "aaos-pdf-ocr-projection-v2"
            or receipt.get("source_sha256") != raw_sha256
            or receipt.get("content_sha256") != hashlib.sha256(content.encode("utf-8")).hexdigest()):
        raise ValueError("PDF OCR receipt does not bind source and converted content")
    pages = receipt["pages"]
    if not isinstance(pages,list) or len(pages)!=receipt["page_count"]:
        raise ValueError("PDF OCR page count mismatch")
    blocks=[]; losses=[]; offset=0; empty=[]
    for i, page in enumerate(pages,1):
        if page["page_number"]!=i or page["page_index"]!=i-1:
            raise ValueError("PDF OCR page identity mismatch")
        span=page["content_span"]
        if span is None:
            if page["text_chars"] != 0:
                raise ValueError("PDF OCR empty page has text")
            empty.append(i)
            losses.append(f"page {i}: no OCR text extracted")
            continue
        start,end=span
        prefix=("\n\n" if offset else "")+f"<!-- page {i} -->\n"
        if start!=offset+len(prefix) or not start<end<=len(content) or content[offset:start]!=prefix:
            raise ValueError("PDF OCR content span mismatch")
        text=content[start:end]
        if len(text)!=page["text_chars"] or not text.strip():
            raise ValueError("PDF OCR page text mismatch")
        blocks.append({"kind":"ocr_page","text":text,"anchor":{
            "page_index":i-1,"page_number":i,"char_start":start,"char_end":end,
            "page_geometry":page["page_geometry"],"raster_geometry":page["raster_geometry"],
            "raster_sha256":page["raster_sha256"]}})
        offset=end
    if empty!=receipt["empty_pages"] or offset!=len(content) or not blocks:
        raise ValueError("PDF OCR coverage mismatch")
    return blocks,losses


def build_workspace_conversion_run(
    *,
    source_path: str | Path,
    raw_sha256: str,
    source_name: str,
    source_format: str,
    converted_content: str,
    extractor_identity: str,
    attempted_engines: list[str] | None = None,
    fallback_reason: str | None = None,
    plugin_provenance: dict[str, str] | None = None,
    pdf_ocr_receipt: dict[str, Any] | None = None,
) -> ConversionRun:
    """Create an immutable run from one already-preserved workspace upload.

    PDFs use page/text/table structure from the local PDF backend without
    requiring OCR. Other formats retain the selected converter output and
    receive paragraph/character anchors.
    """
    path = Path(source_path)
    version=1
    if pdf_ocr_receipt is not None or extractor_identity == "pytesseract+tesseract(pdfium-geometry-v1)":
        if (source_format != "pdf" or extractor_identity != "pytesseract+tesseract(pdfium-geometry-v1)"
                or pdf_ocr_receipt is None):
            raise ValueError("PDF OCR candidate requires its own successful adapter receipt")
        if hashlib.sha256(path.read_bytes()).hexdigest()!=raw_sha256:
            raise ValueError("PDF OCR source changed between conversion and persistence")
        blocks,loss_notes=_ocr_blocks(converted_content,raw_sha256,pdf_ocr_receipt)
        engine=extractor_identity
        version=2
    elif source_format == "pdf":
        blocks, loss_notes = _pdf_blocks(path)
        engine = "pdfplumber-structured"
    else:
        blocks = _flat_text_blocks(converted_content)
        loss_notes = []
        engine = extractor_identity
    if not blocks:
        raise RuntimeError("conversion produced no structured blocks")
    return create_conversion_run(
        raw_sha256=raw_sha256,
        source_name=source_name,
        blocks=blocks,
        engine=engine,
        version=version,
        adapter_receipt=pdf_ocr_receipt,
        loss_notes=loss_notes,
        attempted_engines=attempted_engines,
        fallback_reason=fallback_reason,
        plugin_provenance=plugin_provenance,
    )
