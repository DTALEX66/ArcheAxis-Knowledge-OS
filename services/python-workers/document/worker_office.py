#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Independent office PDF release feasibility candidate; no Core registration.

Single worker entrypoint for structured office and PDF sources:

- docx: pure-stdlib ZIP+XML extraction (paragraphs/tables/media inventory;
        headers/footers noted; nothing executed)
- pptx: python-pptx engine (slide order, shape text, notes, embedded pictures and chart data)
- xlsx: openpyxl engine (sheets/cells, formula text and saved formula results,
        merged ranges; macros never executed)
- xls : xlrd engine (BIFF values, per-sheet CSV through the member channel,
        loss report of what the conversion cannot carry)
- doc : antiword sidecar (external binary, probed and never assumed; the
        engine's own text output, with its version and licence state recorded)
- pdf : PDFium + PDFMiner versioned feasibility candidate (actual page blocks and anchors,
        image inventory; scanned pages reported, OCR is a separate lane)

Isolation boundary: never opens the vNext database; every engine failure
surfaces {"error": ...} with a non-zero exit.

Usage:
    python worker_office.py --probe
    python worker_office.py <input.docx|.pptx|.xlsx|.xls|.doc|.pdf>
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import hashlib
import importlib.util
import json
import os
import posixpath
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as ET

ENGINE = "python-worker-office"
ENGINE_VERSION = "0.1.0"
# R15/F07-F09: the identity advertised in the sidecar handshake, so an Office job is
# dispatched to this worker through the same route table as every other capability.
WORKER_IDENTITY = "python-worker-office-ndjson"

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
W = lambda tag: f"{{{W_NS}}}{tag}"  # noqa: E731


def probe() -> dict:
    engine_status: dict[str, tuple[bool, str]] = {"docx": (True, "stdlib-zip+xml")}
    for module_name, format_name in (("pptx", "pptx"), ("openpyxl", "xlsx"), ("xlrd", "xls")):
        try:
            module = __import__(module_name)
            engine_status[format_name] = (True, getattr(module, "__version__", "unknown"))
        except ImportError:
            engine_status[format_name] = (False, "missing")
    # Only probe shared candidate dependency identity; no PDF, download, or
    # substitute old engine. Existing Office non-PDF probes are unchanged.
    engine_status["pdf"] = _probe_pdf_geometry_candidate()
    # `.doc` has no in-process engine at all: it is read by an external sidecar that may or may
    # not be on this host, so the probe reports the resolution attempt rather than a guess.
    try:
        identity = _antiword()
    except (RuntimeError, OSError) as exc:
        engine_status["doc"] = (False, str(exc))
    else:
        engine_status["doc"] = (True, f"antiword {identity['version']} (sidecar)")
    # `.ppt` is the same shape with a different dependency: Tika runs on a JVM, so both halves
    # have to resolve, and the probe reports which one did not.
    try:
        jvm = _resolve_jvm()
        tika = _resolve_tika(jvm)
    except (RuntimeError, OSError) as exc:
        engine_status["ppt"] = (False, str(exc))
    else:
        engine_status["ppt"] = (True, f"apache-tika {tika['version']} on jvm {jvm['version']} (sidecar)")
    engines = {fmt: ok for fmt, (ok, _version) in engine_status.items()}
    versions = {fmt: version for fmt, (_ok, version) in engine_status.items()}
    return {
        "engine": ENGINE,
        "engines": engines,
        "versions": versions,
        "formats": [fmt for fmt, ok in engines.items() if ok],
        "note": "docx always enabled (stdlib); pptx/xls/xlsx/pdf require their engines; "
                "doc requires the antiword sidecar, which is probed and never assumed",
    }


W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _docx_styles(root: ET.Element) -> dict[str, dict]:
    """The document's own style definitions: id -> name and outline level.

    A paragraph usually carries only a style id. The level a style means lives in the style
    definition, so reading it from the file is the difference between "this paragraph is
    called Heading1" and "the document defines Heading1 as outline level 1".
    """
    styles: dict[str, dict] = {}
    for style in root.findall(W("style")):
        style_id = style.get(W("styleId"))
        if not style_id:
            continue
        name_el = style.find(W("name"))
        properties = style.find(W("pPr"))
        outline = properties.find(W("outlineLvl")) if properties is not None else None
        entry = {"name": name_el.get(W("val")) if name_el is not None else None,
                 "outline_level": None}
        if outline is not None:
            raw = (outline.get(W("val")) or "").strip()
            if raw.isdigit():
                entry["outline_level"] = int(raw) + 1
        styles[style_id] = entry
    return styles


def _heading_level(properties, style_id: str | None, styles: dict[str, dict]) -> int | None:
    """The outline level this paragraph's own file declares, or None when it declares none."""
    if properties is not None:
        direct = properties.find(W("outlineLvl"))
        if direct is not None:
            raw = (direct.get(W("val")) or "").strip()
            if raw.isdigit():
                return int(raw) + 1
    if not style_id:
        return None
    definition = styles.get(style_id) or {}
    if definition.get("outline_level") is not None:
        return definition["outline_level"]
    # Word names built-in heading styles "heading 1"; a file may also store the id verbatim.
    for candidate in (definition.get("name"), style_id):
        if not candidate:
            continue
        match = re.fullmatch(r"(?:heading|标题)\s*([1-9])", str(candidate).strip(), re.IGNORECASE)
        if match:
            return int(match.group(1))
    return None


def _drawing_descendants(node: ET.Element, tag: str):
    """Walk run wrappers in order, leaving nested drawings and text-box paragraphs to their owners."""
    pending = list(reversed(node))
    while pending:
        child = pending.pop()
        if child.tag == tag:
            yield child
        elif child.tag not in (W("p"), W("drawing")):
            pending.extend(reversed(child))


def _docx_picture_media(member: str, payload: bytes) -> str | None:
    suffix = Path(member).suffix.lower()
    if suffix == ".png" and payload.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if suffix in (".jpg", ".jpeg", ".jpe") and payload.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if suffix == ".webp" and payload.startswith(b"RIFF") and payload[8:12] == b"WEBP":
        return "image/webp"
    return None


def _docx_pictures(archive: zipfile.ZipFile, body: ET.Element,
                   member_dir: Path | None) -> tuple[dict, int, list[dict]]:
    """Bind body drawing occurrences to bytes in this package without following external URLs."""
    rel_ns = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    pkg_ns = "http://schemas.openxmlformats.org/package/2006/relationships"
    wp_ns = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
    rel_file = "word/_rels/document.xml.rels"
    occurrences = defaultdict(list)
    extracted = []
    if body.find(".//" + W("drawing")) is None:
        return occurrences, 0, extracted
    members = Counter(archive.namelist())
    rels = []
    if members[rel_file] == 1:
        rels = ET.fromstring(archive.read(rel_file)).findall(f"{{{pkg_ns}}}Relationship")
    ids = Counter(rel.get("Id") for rel in rels)
    targets = {}
    for rel in rels:
        rid = rel.get("Id")
        if (not rid or ids[rid] != 1 or rel.get("Type") != rel_ns + "/image"
                or rel.get("TargetMode", "Internal") != "Internal"):
            continue
        try:
            target = urlsplit(rel.get("Target", ""))
        except ValueError:
            continue
        member_path = unquote(target.path)
        if (target.scheme or target.netloc or target.query or target.fragment or "\\" in member_path
                or not member_path):
            continue
        member = posixpath.normpath(posixpath.join("word", member_path)).lstrip("/")
        if not member.startswith("../") and members[member] == 1 and not archive.getinfo(member).is_dir():
            targets[rid] = member
    digests = {}
    media_types = {}
    transfer = None
    unresolved = 0
    # Bound decompression across all unique images. The complete package is retained by Core.
    remaining_bytes = 64 * 1024 * 1024
    paragraph_number = 0
    for body_child in body:
        for paragraph in body_child.iter(W("p")):
            paragraph_number += 1
            drawings = _drawing_descendants(paragraph, W("drawing"))
            for drawing_number, drawing in enumerate(drawings, 1):
                props = drawing.find(f".//{{{wp_ns}}}docPr")
                alt = (props.get("descr") or props.get("title") or "").strip() if props is not None else ""
                for blip_number, blip in enumerate(_drawing_descendants(drawing, f"{{{A_NS}}}blip"), 1):
                    rid = blip.get(f"{{{rel_ns}}}embed")
                    member = targets.get(rid)
                    if member is None:
                        unresolved += 1
                        continue
                    if member not in digests:
                        size = archive.getinfo(member).file_size
                        if size > remaining_bytes:
                            unresolved += 1
                            continue
                        with archive.open(member) as stream:
                            if member_dir is not None and len(extracted) < 50:
                                payload = stream.read()
                                digest = hashlib.sha256(payload).hexdigest()
                                media_type = _docx_picture_media(member, payload)
                                if media_type is not None:
                                    if transfer is None:
                                        transfer = _load_member_transfer()
                                        transfer.prepare_directory(member_dir, _long_path)
                                    filename = f"docx-picture-{len(extracted) + 1}"
                                    transfer.offer_member(member_dir / filename, payload, _long_path)
                                    extracted.append({
                                        "name": member, "file": filename, "bytes": size,
                                        "sha256": digest,
                                    })
                                    media_types[member] = media_type
                                digests[member] = digest
                            else:
                                digests[member] = hashlib.file_digest(stream, "sha256").hexdigest()
                        remaining_bytes -= size
                    location = [f"body-paragraph-{paragraph_number}", f"drawing-{drawing_number}",
                                f"blip-{blip_number}"]
                    picture = {
                        "kind": "embedded_image", "text": "Image: " + (alt or member), "path": location,
                        "relationship_id": rid, "member_path": member, "member_sha256": digests[member],
                    }
                    if member in media_types:
                        picture["member_media_type"] = media_types[member]
                    occurrences[body_child].append(picture)
    return occurrences, unresolved, extracted


def _docx_text(path: Path, member_dir: Path | None = None) -> dict:
    text_parts: list[dict] = []
    media: list[str] = []
    with zipfile.ZipFile(path) as archive:
        names = set(archive.namelist())
        media = sorted(n for n in names if n.startswith("word/media/"))
        has_headers = any(n.startswith("word/header") for n in names)
        has_footers = any(n.startswith("word/footer") for n in names)
        document_xml = archive.read("word/document.xml")
        styles_xml = archive.read("word/styles.xml") if "word/styles.xml" in names else None
        body = ET.fromstring(document_xml).find(W("body"))
        if body is None:
            raise ValueError("docx document.xml has no body")
        pictures, unresolved_pictures, extracted = _docx_pictures(archive, body, member_dir)
    styles = _docx_styles(ET.fromstring(styles_xml)) if styles_xml is not None else {}
    for child in body:
        tag = child.tag
        if tag == W("p"):
            runs = child.findall(".//" + W("t"))
            paragraph_text = "".join(run.text or "" for run in runs)
            if paragraph_text.strip():
                properties = child.find(W("pPr"))
                style_el = properties.find(W("pStyle")) if properties is not None else None
                style_id = style_el.get(W("val")) if style_el is not None else None
                style_name = (styles.get(style_id) or {}).get("name") if style_id else None
                part = {"kind": "paragraph", "text": paragraph_text.strip(),
                        "style": style_name or style_id}
                level = _heading_level(properties, style_id, styles)
                if level is not None:
                    part["heading_level"] = level
                text_parts.append(part)
        elif tag == W("tbl"):
            for row in child.findall(".//" + W("tr")):
                cells = []
                for cell in row.findall(".//" + W("tc")):
                    cell_text = "".join(
                        run.text or ""
                        for run in cell.findall(".//" + W("t"))
                    )
                    cells.append(cell_text.strip())
                if any(cells):
                    text_parts.append({"kind": "table_row", "text": " | ".join(cells)})
        text_parts.extend(pictures.get(child, ()))
    if not text_parts:
        raise ValueError("docx contains no extractable paragraph/table text")
    projection = "\n".join(part["text"] for part in text_parts)
    structure = []
    offset = 0
    text_index = 0
    for part in text_parts:
        start = projection.find(part["text"], offset)
        if start < 0:
            start = offset
        if part["kind"] != "embedded_image":
            text_index += 1
        entry = {"kind": part["kind"], "path": part.get("path", [f"{part['kind']}-{text_index}"]),
                 "char_start": start, "char_end": start + len(part["text"])}
        if part["kind"] == "embedded_image":
            entry.update({k: part[k] for k in ("relationship_id", "member_path", "member_sha256")})
            if "member_media_type" in part:
                entry["member_media_type"] = part["member_media_type"]
        if part.get("style"):
            entry["style"] = part["style"]
        if part.get("heading_level") is not None:
            entry["heading_level"] = part["heading_level"]
        structure.append(entry)
        offset = start + len(part["text"])
    return {
        "format": "docx",
        "text": projection,
        "structure": structure,
        "loss_receipt": {
            "engine": ENGINE,
            "engine_version": ENGINE_VERSION,
            "params": {
                "headers": has_headers,
                "footers": has_footers,
                "media_files": len(media),
                "body_image_occurrences": sum(map(len, pictures.values())),
                "unresolved_body_image_references": unresolved_pictures,
                "structure": {"extractable_members": extracted},
                "engine": "stdlib-zip+xml",
                "style_definitions": len(styles),
                "paragraph_count": len([p for p in text_parts if p["kind"] == "paragraph"]),
                "heading_count": len([p for p in text_parts if p.get("heading_level") is not None]),
                "headings": [{"level": p["heading_level"], "style": p.get("style"),
                              "characters": len(p["text"])}
                             for p in text_parts if p.get("heading_level") is not None][:200],
            },
            "loss_note": (
                "paragraphs/tables extracted in document order; header/footer "
                "text are separate lanes; body image labels and original package-member digests "
                "are recorded within a 64 MiB unique-image budget; at most 50 PNG, JPEG or WebP "
                "members are transferred when requested. Other image bytes remain in the "
                "original package. This worker does not follow external links or run OCR"
            ),
        },
    }


C_NS = "http://schemas.openxmlformats.org/drawingml/2006/chart"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
CHART_REL_TYPE = (
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart"
)


def _c(tag: str) -> str:
    return f"{{{C_NS}}}{tag}"


def _cached_points(container: ET.Element | None) -> list[str]:
    """Return a cache's values in idx order, or [] when the series carries no cache at all.

    A category or value element wraps a reference (`c:strRef` / `c:numRef`) which in turn wraps
    the cache, so both levels are descended. A chart can point at a live spreadsheet instead of
    storing values; this worker never opens a spreadsheet application, so an absent cache is
    reported, never guessed."""
    if container is None:
        return []
    for ref_tag in ("numRef", "strRef", "multiLvlStrRef"):
        reference = container.find(_c(ref_tag))
        if reference is not None:
            container = reference
            break
    for cache_tag in ("strCache", "numCache", "multiLvlStrCache"):
        cache = container.find(_c(cache_tag))
        if cache is not None:
            values = []
            for point in cache.findall(_c("pt")):
                node = point.find(_c("v"))
                if node is None:
                    node = point.find(_c("ptCount"))
                values.append("" if node is None or node.text is None else node.text.strip())
            return values
    return []


def _series_name(series: ET.Element) -> str:
    tx = series.find(_c("tx"))
    if tx is None:
        return "(unnamed series)"
    str_ref = tx.find(_c("strRef"))
    if str_ref is None:
        return "(unnamed series)"
    cached = _cached_points(str_ref)
    if cached and cached[0]:
        return cached[0]
    formula = str_ref.find(_c("f"))
    if formula is not None and formula.text and formula.text.strip():
        return f"(named by reference {formula.text.strip()})"
    return "(unnamed series)"


def _chart_text(root: ET.Element, part: str) -> tuple[str, bool]:
    """Render one chart part's cached data as text. Returns (text, carried_any_values)."""
    title_nodes = [node.text.strip() for node in root.iter(f"{{{A_NS}}}t") if node.text and node.text.strip()]
    lines = [f"Chart: {title_nodes[0] if title_nodes else part}"]
    plot_area = root.find(f"{_c('chart')}/{_c('plotArea')}")
    carried = False
    if plot_area is None:
        return lines[0] + "\n  (no plot area in this chart part)", False
    for element in plot_area:
        tag = element.tag.split("}")[-1]
        if not tag.endswith("Chart"):
            continue
        lines.append(f"  Type: {tag[:-5].lower() if len(tag) > 5 else tag}")
        for series in element.findall(_c("ser")):
            categories = _cached_points(series.find(_c("cat")))
            values = _cached_points(series.find(_c("val")))
            name = _series_name(series)
            if not values:
                lines.append(f"  Series {name}: no cached values in this file (linked data is not resolved)")
                continue
            carried = True
            pairs = []
            for position, value in enumerate(values):
                label = categories[position] if position < len(categories) else f"#{position + 1}"
                pairs.append(f"{label}={value}")
            lines.append(f"  Series {name}: " + ", ".join(pairs))
    return "\n".join(lines), carried


def _pptx_charts(slide, slide_index: int):
    """Follow each drawn chart frame's own relationship, including frames inside groups."""
    from pptx.opc.constants import CONTENT_TYPE as CT

    seen = set()
    for frame in slide.element.xpath("./p:cSld/p:spTree//p:graphicFrame"):
        rid = frame.chart_rId
        if not rid:
            continue
        rel = slide.part.rels.get(rid)
        location = [f"slide-{slide_index}", f"relationship-{rid}"]
        row = {"kind": "slide_chart", "slide_part": str(slide.part.partname).lstrip("/"),
               "shape_id": frame.shape_id, "relationship_id": rid}
        if (rel is None or rel.is_external or rel.reltype != CHART_REL_TYPE
                or rel.target_part.content_type != CT.DML_CHART):
            carried = False
            row.update(text="Chart: source chart part unavailable", resolution="unresolved")
        else:
            part = rel.target_part
            member = str(part.partname).lstrip("/")
            text, carried = _chart_text(ET.fromstring(part.blob), member)
            row.update(chart_part=member, text=text)
            location.append(member)
        # Retain the legacy path for a single frame; two frames may intentionally reuse one chart.
        if rid in seen:
            location.append(f"shape-{frame.shape_id}")
        seen.add(rid)
        row["path"] = [*location, "slide_chart"]
        yield row, carried


def _pptx_picture_parts(shape, slide, slide_index, digests):
    """Locate each drawn picture by slide and shape; a linked picture never opens a URL."""
    from pptx.opc.constants import RELATIONSHIP_TYPE as RT
    from pptx.oxml.ns import qn

    for picture in shape.element.xpath("self::p:pic | self::p:grpSp//p:pic"):
        if picture.xpath("./p:nvPicPr/p:nvPr/a:videoFile | ./p:nvPicPr/p:nvPr/a:audioFile"):
            continue  # A media poster belongs to the video/audio object.
        props = picture.nvPicPr.cNvPr
        slide_part = str(slide.part.partname).lstrip("/")
        part = {"slide_part": slide_part, "shape_id": int(props.id)}
        label = (props.get("descr") or props.get("title") or "").strip()
        blip = picture.blipFill.blip
        embedded = blip.get(qn("r:embed")) if blip is not None else None
        linked = blip.get(qn("r:link")) if blip is not None else None
        rel = slide.part.rels.get(embedded) if embedded else None
        if linked:
            part["linked_relationship_id"] = linked
            part["link_resolution"] = "external_unresolved"
        if (rel is not None and not rel.is_external and rel.reltype == RT.IMAGE
                and rel.target_part.content_type.startswith("image/")):
            member = str(rel.target_part.partname).lstrip("/")
            if member not in digests:
                digests[member] = hashlib.sha256(rel.target_part.blob).hexdigest()
            kind = "embedded_image"
            part.update(relationship_id=embedded, member_path=member, member_sha256=digests[member],
                        text="Image: " + (label or member))
        elif linked or (rel is not None and rel.is_external):
            kind = "linked_image"
            part.update(relationship_id=linked or embedded, resolution="external_unresolved",
                        text="Linked image: " + (label or props.name))
        else:
            kind = "unresolved_image"
            part.update(relationship_id=embedded, resolution="missing_internal_image",
                        text="Unresolved image: " + (label or props.name))
        part.update(kind=kind, path=[f"slide-{slide_index}", f"shape-{props.id}", kind])
        yield part


def _pptx_text(path: Path) -> dict:
    try:
        from pptx import Presentation
    except ImportError as exc:
        raise RuntimeError("pptx engine missing (python-pptx not installed)") from exc
    presentation = Presentation(str(path))
    # The Slides accessor renames parts in memory. Read the deck order without altering original URIs.
    slide_ids = presentation.element.get_or_add_sldIdLst().sldId_lst
    text_parts: list[dict] = []
    image_count = 0
    image_digests = {}
    chart_count = 0
    charts_with_values = 0
    charts_without_values = 0
    slides_without_notes_body = 0
    for index, slide_id in enumerate(slide_ids, start=1):
        slide = presentation.part.related_slide(slide_id.rId)
        for shape in slide.shapes:
            if getattr(shape, "has_text_frame", False) and shape.text_frame.text.strip():
                text_parts.append({"kind": "slide", "index": index, "shape_id": int(shape.shape_id), "text": shape.text_frame.text.strip(), "path": [f"slide-{index}", f"shape-{shape.shape_id}", "slide"]})
            for picture in _pptx_picture_parts(shape, slide, index, image_digests):
                text_parts.append(picture)
                image_count += 1
        for chart, carried in _pptx_charts(slide, index):
            chart_count += 1
            if carried:
                charts_with_values += 1
            else:
                charts_without_values += 1
            text_parts.append(chart)
        if slide.has_notes_slide:
            notes_frame = slide.notes_slide.notes_text_frame
            if notes_frame is None:
                slides_without_notes_body += 1
                continue
            notes = notes_frame.text.strip()
            if notes:
                text_parts.append({"kind": "slide_notes", "index": index, "text": notes, "path": [f"slide-{index}", "notes", "slide_notes"]})
    if not text_parts:
        raise ValueError("pptx contains no extractable text")
    projection = "\n".join(part["text"] for part in text_parts)
    structure = []
    offset = 0
    for index, part in enumerate(text_parts, start=1):
        start = projection.find(part["text"], offset)
        if start < 0:
            start = offset
        structure.append({**{key: value for key, value in part.items() if key not in ("index", "text")},
                          "char_start": start, "char_end": start + len(part["text"])})
        offset = start + len(part["text"])
    loss_params = {
        "slides": len(slide_ids),
        "images": image_count,
        "charts": chart_count,
        "charts_with_cached_values": charts_with_values,
        "charts_without_cached_values": charts_without_values,
        "chart_data_source": "cached values stored in the chart part",
        "engine": "python-pptx",
    }
    loss_note = (
        "slide order preserved; chart data is the file's own cached categories and "
        "values, never recomputed, and a series that only references a live spreadsheet is "
        "named as carrying no cached values; image labels refer to shape descriptions or package "
        "members; linked image bytes are not fetched; slide-image OCR and chart rendering are separate lanes"
    )
    if slides_without_notes_body:
        loss_params["slides_without_notes_body"] = slides_without_notes_body
        loss_note += "; notes pages without a body placeholder remain in the original"
    return {
        "format": "pptx",
        "text": projection,
        "structure": structure,
        "loss_receipt": {
            "engine": ENGINE,
            "engine_version": ENGINE_VERSION,
            "params": loss_params,
            "loss_note": loss_note,
        },
    }


CELL_LOCATION_CAP = 5000


def _xlsx_text(path: Path) -> dict:
    try:
        from openpyxl import load_workbook
        from openpyxl.worksheet.formula import ArrayFormula, DataTableFormula
    except ImportError as exc:
        raise RuntimeError("xlsx engine missing (openpyxl not installed)") from exc
    workbook = load_workbook(str(path), data_only=False)
    cached_workbook = None
    text_parts: list[dict] = []
    locations: list[dict] = []
    formula_count = 0
    formula_cache_count = 0
    merged_ranges = []
    merged_total = 0
    for sheet in workbook.worksheets:
        # openpyxl stores merges in a set. Preserve source coordinates even
        # for blank merges, without inventing values for covered cells.
        ranges = sheet.merged_cells.ranges
        merged_total += len(ranges)
        remaining = CELL_LOCATION_CAP - len(merged_ranges)
        if remaining:
            ordered = sorted(ranges, key=lambda r: (r.min_row, r.min_col, r.max_row, r.max_col))
            merged_ranges.extend({"sheet": sheet.title, "range": str(r)} for r in ordered[:remaining])
        for row in sheet.iter_rows():
            cells = []
            for cell in row:
                if cell.value is None:
                    continue
                value = cell.value
                formula_fields = {}
                cached_display = ""
                if cell.data_type == "f":
                    formula_count += 1
                    if cached_workbook is None:
                        cached_workbook = load_workbook(str(path), data_only=True, keep_links=False)
                    if isinstance(value, ArrayFormula):
                        value = value.text
                    if isinstance(value, DataTableFormula) or value is None:
                        formula_fields["formula"] = None
                        value = "[structured formula without text]"
                    else:
                        formula_fields["formula"] = value
                    cached_cell = cached_workbook[sheet.title][cell.coordinate]
                    cached_value = cached_cell.value
                    formula_fields["cached_value"] = None
                    if cached_value is not None:
                        formula_cache_count += 1
                        if not isinstance(cached_value, (str, int, float, bool)):
                            cached_value = str(cached_value)
                        formula_fields["cached_value"] = cached_value
                        formula_fields["cached_value_type"] = cached_cell.data_type
                        display = json.dumps(cached_value, ensure_ascii=False)
                        cached_display = f" [cached: {display}]"
                token = f"{cell.coordinate}={value}"
                cells.append(token + cached_display)
                # F09: one cell was not a location of its own - the row was the smallest
                # addressable thing, so a quote from a single cell could only be anchored to a
                # line that also carried its neighbours. The token is what the projection shows.
                locations.append({"kind": "cell", "path": f"{sheet.title}!{cell.coordinate}",
                                  "value": token, "sheet": sheet.title,
                                  "coordinate": cell.coordinate,
                                  "row": cell.row, "column": cell.column,
                                  **formula_fields})
            if cells:
                text_parts.append({"kind": "sheet_row", "sheet": sheet.title, "row": row[0].row, "text": " | ".join(cells)})
    if not text_parts:
        raise ValueError("xlsx contains no extractable cell values")
    projection = "\n".join(part["text"] for part in text_parts)
    structure = []
    offset = 0
    for index, part in enumerate(text_parts, start=1):
        start = projection.find(part["text"], offset)
        if start < 0:
            start = offset
        structure.append(
            {"kind": part["kind"], "path": [f"sheet-{part['sheet']}", f"row-{part['row']}"], "char_start": start, "char_end": start + len(part["text"])}
        )
        offset = start + len(part["text"])
    return {
        "format": "xlsx",
        "text": projection,
        "structure": structure,
        "loss_receipt": {
            "engine": ENGINE,
            "engine_version": ENGINE_VERSION,
            "params": {
                "sheets": len(workbook.worksheets), "formula_cells": formula_count, "engine": "openpyxl",
                "formula_cells_with_cached_values": formula_cache_count,
                "formula_cells_without_readable_cached_values": formula_count - formula_cache_count,
                "format": {
                    "location_model": "openpyxl cell coordinates; each value is the cell's original "
                                      "projected token; saved formula results follow separately",
                    "locations": locations[:CELL_LOCATION_CAP],
                    "locations_reported": min(len(locations), CELL_LOCATION_CAP),
                    "locations_total": len(locations),
                    "locations_capped": len(locations) > CELL_LOCATION_CAP,
                    "merged_ranges": merged_ranges,
                    "merged_ranges_total": merged_total,
                    "merged_ranges_capped": merged_total > len(merged_ranges),
                },
            },
            "loss_note": (
                "formula text and readable results saved in the workbook are shown together; "
                "cached results may be stale and are never evaluated as live calculations; "
                "Excel display formatting is not reproduced; blank formula caches may be "
                "indistinguishable from absent caches; "
                "macros never executed; merged ranges reported by sheet, covered cells not expanded"
                + (f"; merged ranges capped at {len(merged_ranges)} of {merged_total}"
                   if merged_total > len(merged_ranges) else "")
                + (f"; cell locations capped at {CELL_LOCATION_CAP} of {len(locations)}, the rest "
                   "stay addressable by row only" if len(locations) > CELL_LOCATION_CAP else "")
            ),
        },
    }


def _canonical_projection():
    loader = Path(__file__).resolve().with_name("pdf_projection_loader.py")
    spec = importlib.util.spec_from_file_location("aaos_pdf_projection_loader", loader)
    if spec is None or spec.loader is None:
        raise ImportError("PDF projection loader unavailable")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.load_projection()


def _probe_pdf_geometry_candidate() -> tuple[bool, str]:
    try:
        module = _canonical_projection()
        return True, module._identity()
    except Exception:
        return False, "candidate PDF module missing or unavailable"


def _pdf_text(path: Path) -> dict:
    # Independent Office PDF CLI consumer replacement. A new projection
    # identity accompanies every result; old historical PDF/Office receipts
    # are not reinterpreted or overwritten. Core office.structure does not
    # accept application/pdf; this candidate cannot register a sidecar.
    return _canonical_projection().office_pdf_projection(path)


XLS_SHEET_CAP = 32
XLS_BYTES_CAP = 64 * 1024 * 1024
XLS_ERROR_TEXT = {0: "#NULL!", 1: "#DIV/0!", 2: "#VALUE!", 3: "#REF!", 4: "#NAME?",
                  5: "#NUM!", 6: "#N/A", 7: "#GETTING_DATA"}


def _safe_csv_name(index: int, name: str) -> str:
    """A flat, collision-free file name for one converted sheet."""
    base = name.rsplit("/", 1)[-1].rsplit("\\", 1)[-1]
    safe = "".join(char if char.isalnum() or char in "._-" else "_" for char in base)[-48:]
    result = f"sheet-{index:02d}-{safe or 'sheet'}.csv"
    # Include the appended suffix in the check: a sheet title ending in a dot
    # would otherwise create consecutive dots across the suffix boundary.
    while ".." in result:
        result = result.replace("..", "_.")
    return result


def _long_path(path: Path) -> str:
    """Name an absolute transfer path in a form Windows still creates inside a deep workspace.

    A sheet's converted CSV lands in the same attempt-keyed transfer area as a container's
    members, and its name carries up to 48 characters of the sheet's own title. The transport
    prefixes only the directory it hands over, and Windows answers a create whose full path
    passes the limit with ERROR_FILE_NOT_FOUND. Same convention as `worker_archive._long_path`;
    the Core reads these bytes back through the same prefix.
    """
    text = str(path)
    if sys.platform == "win32" and not text.startswith("\\\\?\\") and Path(text).is_absolute():
        return "\\\\" + "?\\" + text
    return text


def _load_member_transfer():
    """Load the fixed helper for verified Office member transfer."""
    helper = Path(__file__).with_name("member_transfer.py")
    try:
        spec = importlib.util.spec_from_file_location("office_member_transfer", helper)
        if spec is None or spec.loader is None:
            raise RuntimeError("member transfer helper unavailable")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        if not callable(getattr(module, "prepare_directory", None)) or not callable(getattr(module, "offer_member", None)):
            raise RuntimeError("member transfer helper unavailable")
        return module
    except Exception:
        raise RuntimeError("member transfer helper unavailable") from None


def _xls_cell(sheet, book, row: int, col: int) -> tuple[str, str]:
    """One cell as (displayed text, type name), using only what xlrd reports."""
    import xlrd

    value = sheet.cell_value(row, col)
    kind = sheet.cell_type(row, col)
    if kind == xlrd.XL_CELL_EMPTY:
        return "", "empty"
    if kind == xlrd.XL_CELL_TEXT:
        return str(value), "text"
    if kind == xlrd.XL_CELL_NUMBER:
        return (repr(value)), "number"
    if kind == xlrd.XL_CELL_DATE:
        # the file says "a date"; the calendar it means is the workbook's own datemode
        try:
            converted = xlrd.xldate_as_datetime(value, book.datemode)
        except (xlrd.XLDateError, ValueError, OverflowError):
            return repr(value), "unconvertible_date"
        return converted.isoformat(sep=" "), "date"
    if kind == xlrd.XL_CELL_BOOLEAN:
        return ("TRUE" if value else "FALSE"), "boolean"
    if kind == xlrd.XL_CELL_ERROR:
        return XLS_ERROR_TEXT.get(int(value), f"#ERROR{value}"), "error"
    return str(value), "blank"


# R15/F14: a Word 97 binary is not a ZIP of XML, so no stdlib path in this worker can read it.
# The only reader used here is the `antiword` sidecar, which is an external binary the worker
# probes for and never assumes: an unprobed or unidentifiable binary is a named refusal, and a
# document is never projected as if the engine had been there.
ANTIWORD_PROBE_SECONDS = 10
ANTIWORD_RUN_SECONDS = 120
# antiword chooses the encoding of its text output from the C locale (LC_ALL/LC_CTYPE, then
# LANG). With none set - a Windows shell, or a launcher that strips the environment - the
# engine falls back to ASCII approximations: a Word character 0x92 (right single quotation
# mark) is emitted as U+0027 instead of U+2019 (measured against the declared 0.37 binary).
# The engine reads its locale once at startup, so the UTF-8 locale has to be stated on the
# sidecar's own process. It is handed to that one child only: the worker's parent environment,
# the user profile and the host are left as they were, and the original bytes stay the record.
# LC_ALL is the POSIX override that governs every category, including LC_CTYPE; LANG is set
# beside it for builds that consult it first. Both are overridden rather than inherited so an
# unrelated host locale cannot decide how the projection is encoded.
ANTIWORD_UTF8_LOCALE = {"LC_ALL": "C.UTF-8", "LANG": "C.UTF-8"}


def _declared_path(name: str) -> str | None:
    """The declared external path for *name*, or None when nothing is declared.

    Same rule as the OCR lane: only a missing declaration becomes None. A manifest that exists
    but cannot be read raises, because reporting that as "engine not installed" sends someone
    looking in the wrong place.
    """
    module_path = Path(__file__).resolve().parent.parent / "tool_paths.py"
    if not module_path.is_file():
        return None
    spec = importlib.util.spec_from_file_location("office_tool_paths", module_path)
    if spec is None or spec.loader is None:
        return None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.declared(name, __file__)


def _run(command: list[str], **kwargs) -> subprocess.CompletedProcess:
    return subprocess.run(
        command,
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        **kwargs,
    )


def _antiword_identity(binary: str) -> dict | None:
    """Ask the binary who it is before trusting it with a document.

    A stale shim can exist as a file after its package moves, and `-h` is how antiword states
    its own version, author and licence status. The usage line is not an error here: antiword
    prints it and exits non-zero, which is why the return code is deliberately not consulted.
    """
    try:
        probe = _run(
            [binary, "-h"],
            capture_output=True, text=True, encoding="utf-8", errors="replace",
            timeout=ANTIWORD_PROBE_SECONDS,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    reported = probe.stdout + probe.stderr
    if "MS-Word" not in reported:
        return None
    fields: dict[str, str] = {}
    for line in reported.splitlines():
        key, _, value = line.partition(":")
        name = key.strip().lstrip("\t ")
        if name and name not in fields:
            fields[name] = value.strip()
    return {
        "path": binary,
        "version": fields.get("Version", "unknown"),
        "author": fields.get("Author", "unknown"),
        "licence_status": fields.get("Status", "unknown"),
    }


def _antiword() -> dict:
    """Resolve the sidecar: configured path, then declared registry, then PATH.

    Nothing is installed here and no host directory is hard-coded. An explicit configuration
    that does not resolve is an error rather than a cue to go looking elsewhere - silently
    substituting a different binary is exactly what a declared engine must not do.
    """
    configured = os.environ.get("ARCHEAXIS_ANTIWORD_CMD", "").strip()
    if configured:
        if Path(configured).is_absolute() and not Path(configured).is_file():
            raise RuntimeError(f"doc engine missing (configured path does not exist: {configured})")
        identity = _antiword_identity(configured)
        if identity is None:
            raise RuntimeError(f"doc engine missing (configured path is not antiword: {configured})")
        return identity
    declared = _declared_path("antiword")
    if declared:
        identity = _antiword_identity(declared)
        if identity is not None:
            return identity
    on_path = shutil.which("antiword")
    if on_path:
        identity = _antiword_identity(on_path)
        if identity is not None:
            return identity
    raise RuntimeError(
        "doc engine missing (no usable antiword sidecar: consulted "
        "the declared capability manifest and PATH)"
    )


def _line_anchors(text: str) -> list[dict]:
    """One anchor per line of the projection, including empty lines."""
    anchors = []
    offset = 0
    number = 0
    for line in text.splitlines(keepends=True):
        number += 1
        if line.strip():
            anchors.append(
                {"kind": "line", "path": [f"line-{number}"],
                 "char_start": offset, "char_end": offset + len(line.rstrip("\r\n"))}
            )
        offset += len(line)
    return anchors


def _antiword_mapping_home() -> str | None:
    """The HOME to hand the sidecar so it can find its character mapping files.

    antiword looks for a mapping in `$HOME/.antiword` and in `/usr/share/antiword`, and it will
    not take an absolute path for one: a name longer than the engine's buffer is truncated and the
    default mapping is used instead. So a copy that is relocated out of its own install tree needs
    a HOME whose `.antiword` directory holds the tables - which is what the declared
    `antiword-mappings` entry names.

    Returning None leaves the environment untouched, and an in-place install keeps resolving its
    own prefix. Nothing here guesses a directory.
    """
    declared = _declared_path("antiword-mappings")
    if not declared:
        return None
    path = Path(declared)
    if path.name != ".antiword":
        return None
    return str(path.parent)


TIKA_PROBE_SECONDS = 60
TIKA_RUN_SECONDS = 600


def _resolve_jvm() -> dict:
    """Find the JVM the legacy presentation reader runs on, or say which part is missing.

    Environment first, then the declared capability manifest, then PATH - the same order the
    document sidecars use. A JVM is only trusted once it has stated what it is, because a stale
    shim can exist as a file and still not start.
    """
    configured = os.environ.get("ARCHEAXIS_JAVA_CMD", "").strip()
    candidate = configured or _declared_path("zulu-jre") or shutil.which("java") or shutil.which("java.exe")
    if not candidate:
        raise RuntimeError(
            "ppt engine missing: no JVM resolved (consulted ARCHEAXIS_JAVA_CMD, the declared "
            "capability manifest and PATH)"
        )
    if configured and not Path(configured).is_file():
        raise RuntimeError(f"ppt engine missing (configured JVM does not exist: {configured})")
    try:
        probe = _run([candidate, "-version"], capture_output=True, text=True,
                     encoding="utf-8", errors="replace", timeout=TIKA_PROBE_SECONDS)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise RuntimeError(f"ppt engine missing (JVM could not be started: {exc})") from exc
    stated = f"{probe.stdout}{probe.stderr}"
    match = re.search(r'(?:openjdk|java) version "([^"]+)', stated)
    if probe.returncode != 0 or match is None:
        raise RuntimeError(
            f"ppt engine missing (the resolved JVM did not identify itself: {stated.strip()[:160]})"
        )
    return {"path": candidate, "version": match.group(1)}


def _resolve_tika(jvm: dict) -> dict:
    """Resolve the Tika application jar and let it name its own version.

    The jar is a declared external artefact; a missing one is a named failure rather than a cue to
    try a different parser, because which extractor produced a projection is part of the evidence.
    """
    configured = os.environ.get("ARCHEAXIS_TIKA_JAR", "").strip()
    jar = configured or _declared_path("apache-tika")
    if not jar:
        raise RuntimeError(
            "ppt engine missing: no Apache Tika jar resolved (consulted ARCHEAXIS_TIKA_JAR and "
            "the declared capability manifest)"
        )
    if not Path(jar).is_file():
        raise RuntimeError(f"ppt engine missing (Tika jar does not exist: {jar})")
    try:
        probe = _run([jvm["path"], "-jar", jar, "--version"], capture_output=True, text=True,
                     encoding="utf-8", errors="replace", timeout=TIKA_PROBE_SECONDS)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise RuntimeError(f"ppt engine missing (Tika could not be started: {exc})") from exc
    stated = (probe.stdout or "").strip()
    if probe.returncode != 0 or not stated.startswith("Apache Tika"):
        raise RuntimeError(
            f"ppt engine missing (the jar did not answer as Apache Tika: "
            f"{(stated or probe.stderr or '').strip()[:160]})"
        )
    return {"jar": jar, "version": stated.split()[-1], "jvm": jvm}


def _ppt_text(path: Path) -> dict:
    """Project a legacy binary presentation through Tika, one file per process.

    Tika's CLI writes its own log lines to stderr and the document's text to stdout, so the
    projection is stdout alone. Exit codes are consulted here, unlike the batch mode of the
    document sidecar, because this invocation processes exactly one named file.
    """
    jvm = _resolve_jvm()
    engine = _resolve_tika(jvm)
    try:
        run = _run(
            [jvm["path"], "-jar", engine["jar"], "--text", str(path)],
            capture_output=True, text=True, encoding="utf-8", timeout=TIKA_RUN_SECONDS,
        )
    except subprocess.TimeoutExpired:
        raise ValueError(
            "Tika did not finish within the run budget; nothing was projected"
        ) from None
    except UnicodeDecodeError as exc:
        raise ValueError(f"Tika output is not valid UTF-8: {exc}") from exc
    if run.returncode != 0:
        reasons = [
            line for line in (run.stderr or "").splitlines()
            if line and "INFO" not in line[:24] and "WARN" not in line[:24]
        ]
        raise ValueError(f"ppt could not be read by Tika: {(reasons[:1] or ['exit code %s' % run.returncode])[0][:200]}")
    text = run.stdout or ""
    if not text.strip():
        raise ValueError("ppt contains no readable text through Tika")

    structure = _line_anchors(text)
    losses = [
        "the projection is Tika's own text extraction: slide order follows the parser's reading of "
        "the document, and layout, speaker notes, masters, embedded objects and media are not "
        "presented as a rendered slide would be; the original bytes stay the source of record",
        "Tika's single-file CLI mode turns on several non-default features for convenience "
        "(its own startup notice names TIKA-2374, TIKA-4017, TIKA-4354 and TIKA-4472), so the "
        "reading is that configuration's reading, not a neutral default one",
    ]
    return {
        "format": "ppt",
        "text": text,
        "structure": structure,
        "loss_receipt": {
            "engine": ENGINE,
            "engine_version": ENGINE_VERSION,
            "params": {
                "engine": "apache-tika",
                "engine_version_reported": engine["version"],
                "jvm": f"{jvm['path']} (version {jvm['version']})",
                "jar": engine["jar"],
                "output_mode": "--text",
                "lines_projected": len(structure),
                "bytes_projected": len(text.encode("utf-8")),
            },
            "losses": losses,
            "loss_note": "; ".join(losses),
        },
    }


def _doc_text(path: Path) -> dict:
    engine = _antiword()
    home = _antiword_mapping_home()
    run_kwargs: dict = {"capture_output": True, "text": True, "encoding": "utf-8",
                        "timeout": ANTIWORD_RUN_SECONDS}
    # The sidecar states its own UTF-8 locale instead of inheriting one: without it the engine
    # reads Word's 0x92 quotation mark as U+0027 rather than U+2019. The mapping HOME, when a
    # relocated table pair is declared, travels in the same child-only environment.
    child_env: dict = {**os.environ, **ANTIWORD_UTF8_LOCALE}
    if home:
        child_env["HOME"] = home
    run_kwargs["env"] = child_env
    try:
        run = _run([engine["path"], "-t", str(path)], **run_kwargs)
    except subprocess.TimeoutExpired:
        raise ValueError(
            "antiword did not finish within the run budget; nothing was projected"
        ) from None
    except UnicodeDecodeError as exc:
        raise ValueError(f"antiword output is not valid UTF-8: {exc}") from exc
    if run.returncode != 0:
        reason = (run.stderr or run.stdout or "").strip().splitlines()
        stated = reason[0] if reason else f"exit code {run.returncode}"
        # The engine quotes the full input path back. A stored receipt should name why the file
        # was refused, not where this host keeps it.
        if stated.startswith(str(path)):
            stated = stated[len(str(path)):].strip()
        raise ValueError(f"doc could not be read by antiword: {stated}")
    text = run.stdout or ""
    if not text.strip():
        raise ValueError("doc contains no readable text through antiword")
    structure = _line_anchors(text)
    losses = [
        "the projection is the sidecar's own text output: no heading level, style, font, "
        "image or page information is claimed, and a table arrives as a character grid "
        "rather than as cells; the original bytes stay the source of record",
        "the document's own structure is not re-derived here; an addressable structure is a "
        "separate contract change",
    ]
    return {
        "format": "doc",
        "text": text,
        "structure": structure,
        "loss_receipt": {
            "engine": ENGINE,
            "engine_version": ENGINE_VERSION,
            "params": {
                "engine": "antiword",
                "engine_version_reported": engine["version"],
                "engine_author": engine["author"],
                "engine_licence_self_reported": engine["licence_status"],
                "output_mode": "-t (plain text)",
                "character_mapping": "the engine's own default table, read under a UTF-8 locale "
                                      "stated for this child process only (a named mapping file "
                                      "flattens typographic quotes, so none is requested)",
                "process_locale": "LC_ALL=C.UTF-8, LANG=C.UTF-8 (this sidecar child only; the "
                                  "engine reads its locale once at startup and falls back to an "
                                  "ASCII approximation without it)",
                "mapping_home": home or "inherited from this process",
                "lines_projected": len(structure),
                "bytes_projected": len(text.encode("utf-8")),
            },
            "losses": losses,
            "loss_note": "; ".join(losses),
        },
    }


def _xls_text(path: Path, member_dir: Path | None = None) -> dict:
    try:
        import xlrd
    except ImportError as exc:
        raise RuntimeError("xls engine missing (xlrd not installed)") from exc
    try:
        book = xlrd.open_workbook(str(path), on_demand=True)
    except xlrd.XLRDError as exc:
        raise ValueError(f"xls could not be opened: {exc}") from exc
    # All parsing and transfer exits, including a missing helper or a partial
    # filesystem failure, release xlrd's mapped file before returning.
    try:
        return _xls_book_text(book, member_dir, xlrd)
    finally:
        book.release_resources()


def _xls_book_text(book, member_dir: Path | None, xlrd) -> dict:
    text_parts: list[dict] = []
    sheets: list[dict] = []
    converted: list[dict] = []
    losses: list[str] = []
    members_written: list[dict] = []
    locations: list[dict] = []
    type_counts: dict[str, int] = {}
    total_bytes = 0
    transfer = None
    formulas_available = hasattr(book.sheet_by_index(0), "cell_formula_text") if book.nsheets else False

    for index in range(book.nsheets):
        if index >= XLS_SHEET_CAP:
            losses.append(f"only the first {XLS_SHEET_CAP} of {book.nsheets} sheets were read")
            break
        sheet = book.sheet_by_index(index)
        rows: list[list[str]] = []
        cells = 0
        for row in range(sheet.nrows):
            line = []
            for col in range(sheet.ncols):
                display, kind = _xls_cell(sheet, book, row, col)
                type_counts[kind] = type_counts.get(kind, 0) + 1
                line.append(display)
                if display:
                    cells += 1
                    # F09: for xls the projected unit was the whole sheet body, so neither a row
                    # nor a cell was addressable. The token is the cell exactly as the line shows
                    # it - the engine's own display text, repr-quoted by the projection.
                    locations.append({
                        "kind": "cell", "path": f"{sheet.name}!{xlrd.colname(col)}{row + 1}",
                        "value": f"{display!r}", "sheet": sheet.name,
                        "coordinate": f"{xlrd.colname(col)}{row + 1}",
                        "row": row + 1, "column": col + 1, "cell_type": kind})
            rows.append(line)
        sheets.append({"name": sheet.name, "rows": sheet.nrows, "columns": sheet.ncols,
                       "populated_cells": cells})
        body = "\n".join(", ".join(f"{cell!r}" for cell in line if cell) for line in rows if any(line))
        if body.strip():
            text_parts.append({"kind": "sheet", "name": sheet.name, "text": body.strip()})
        if member_dir is not None and index < XLS_SHEET_CAP:
            import csv as _csv
            import hashlib as _hashlib
            import io as _io

            buffer = _io.StringIO()
            writer = _csv.writer(buffer)
            for line in rows:
                writer.writerow(line)
            payload = buffer.getvalue().encode("utf-8")
            if total_bytes + len(payload) > XLS_BYTES_CAP:
                losses.append(f"converted byte budget of {XLS_BYTES_CAP} reached; "
                              "later sheets were not converted")
                break
            out = Path(member_dir)
            target = out / _safe_csv_name(index + 1, sheet.name)
            if transfer is None:
                transfer = _load_member_transfer()
            try:
                transfer.prepare_directory(out, _long_path)
                transfer.offer_member(target, payload, _long_path)
            except OSError as exc:
                # Never claim a failed sheet as a member or remove a file whose
                # identity may have changed during a partial operation.
                raise OSError(f"XLS member transfer failed ({type(exc).__name__}); "
                              "a partial transfer file may remain") from None
            total_bytes += len(payload)
            members_written.append({
                "name": f"{sheet.name}.csv",
                "file": target.name,
                "bytes": len(payload),
                "sha256": _hashlib.sha256(payload).hexdigest(),
            })

    if not text_parts:
        raise ValueError("xls contains no readable cell values")
    projection = "\n".join(part["text"] for part in text_parts)
    structure = []
    offset = 0
    for part in text_parts:
        start = projection.find(part["text"], offset)
        if start < 0:
            start = offset
        structure.append({"kind": "sheet", "path": [f"sheet-{part['name']}"],
                          "char_start": start, "char_end": start + len(part["text"])})
        offset = start + len(part["text"])

    losses.append(
        "converted to one CSV per sheet of the values the file carries: formulas are not "
        "recalculated, and number formats, styles, merged-cell spans, charts, images, pivots "
        "and macros are not carried into the conversion; the original bytes stay the source of record"
    )
    if not formulas_available:
        losses.append("the engine exposes no formula text for this file, so formulas are "
                      "reported only as the cached value the file carries")
    if len(locations) > CELL_LOCATION_CAP:
        losses.append(f"cell locations capped at {CELL_LOCATION_CAP} of {len(locations)}; the rest "
                      "are not addressable")
    return {
        "format": "xls",
        "text": projection,
        "structure": structure,
        "loss_receipt": {
            "engine": ENGINE,
            "engine_version": ENGINE_VERSION,
            "params": {
                "engine": "xlrd",
                "engine_version_reported": getattr(xlrd, "__version__", "unknown"),
                "sheets": len(sheets),
                "datemode": book.datemode,
                "cell_types": type_counts,
                "sheet_structure": sheets,
                "structure": {"extractable_members": members_written},
                "converted_member_count": len(members_written),
                "converted_bytes": total_bytes,
                "format": {
                    "location_model": "xlrd sheet name plus A1-style coordinate; each value is the "
                                      "engine's display text exactly as the projection quotes it",
                    "locations": locations[:CELL_LOCATION_CAP],
                    "locations_reported": min(len(locations), CELL_LOCATION_CAP),
                    "locations_total": len(locations),
                    "locations_capped": len(locations) > CELL_LOCATION_CAP,
                },
            },
            "losses": losses,
            "loss_note": "; ".join(losses),
        },
    }
def extract(path: str, member_dir: str | None = None) -> dict:
    suffix = Path(path).suffix.lower()
    if not Path(path).is_file():
        raise ValueError(f"input file not found: {path}")
    if suffix == ".docx":
        return _docx_text(Path(path), Path(member_dir) if member_dir else None)
    if suffix == ".pptx":
        return _pptx_text(Path(path))
    if suffix == ".xlsx":
        return _xlsx_text(Path(path))
    if suffix == ".xls":
        return _xls_text(Path(path), Path(member_dir) if member_dir else None)
    if suffix == ".doc":
        return _doc_text(Path(path))
    if suffix == ".ppt":
        return _ppt_text(Path(path))
    if suffix == ".pdf":
        return _pdf_text(Path(path))
    raise ValueError(f"unsupported office/document extension: {suffix}")


def main() -> int:
    # R15/F07-F09: this worker existed since the 2026-09-05 slice but was unreachable
    # through the job contract - no route pointed at it. The sidecar mode below is that
    # wiring: the same stdio loop every route uses, with this worker's own identity and
    # capability, so an Office job travels the normal job/attempt/error machinery.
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
        spec = importlib.util.spec_from_file_location("office_transport", _transport)
        if spec is None or spec.loader is None:
            print(json.dumps({"error": "transport module is missing", "engine": ENGINE}))
            return 1
        transport = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(transport)
        sidecar = argparse.ArgumentParser(description=__doc__)
        sidecar.add_argument("--staging-root", type=Path, required=True)
        sidecar.add_argument("--artifact-root", type=Path, default=None)
        sidecar_args = sidecar.parse_args()
        return transport.serve_stdio(
            WORKER_IDENTITY, ["office.structure"], sidecar_args.staging_root, sidecar_args.artifact_root
        )

    parser = argparse.ArgumentParser(description="ArcheAxis office/document engine worker")
    parser.add_argument("input", nargs="?", help="input file (.docx/.pptx/.xlsx/.xls/.doc/.pdf)")
    parser.add_argument("--probe", action="store_true", help="engine capability probe")
    args = parser.parse_args()
    if args.probe:
        print(json.dumps(probe(), ensure_ascii=False))
        return 0
    if not args.input:
        print(json.dumps({"error": "usage: worker_office.py <input-file> | --probe"}))
        return 2
    try:
        out = extract(args.input)
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        return 1
    if out.get("format") == "pdf":
        # The old CLI forcibly used the generic Office version, masking the
        # changed PDF projection. Retain the candidate's actual distinct receipt.
        out["engine"] = out["loss_receipt"]["engine"]
        out["engine_version"] = out["loss_receipt"]["engine_version"]
    else:
        out["engine"] = ENGINE
        out["engine_version"] = ENGINE_VERSION
    print(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
