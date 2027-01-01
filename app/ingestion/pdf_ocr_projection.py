"""Shared PDF page projections. These helpers grant no input or runtime permissions.
Callers retain approved source/output path checks and all existing Core/sandbox gates.
Do not use these helpers to rewrite a fixed historical projection or OCR page.
"""
from pathlib import Path
from app.ingestion.pdfium_plumber_adapter import Document
from importlib.metadata import version
import pypdfium2

def _identity():
    return version("pypdfium2")+"+"+str(pypdfium2.PDFIUM_INFO)+"+geometry.1"

def office_pdf_projection(path:Path):
    """Page-level text projection, no OCR/model or silent empty success."""
    doc=Document(path.read_bytes())
    try:
        parts=[];empty=[];notes=[]
        for i,page in enumerate(doc,1):
            text=page.get_text().strip()
            notes.append({"page":i,"projection_note":page.projection_note})
            if text:parts.append((i,text))
            else:empty.append(i)
        if not parts:raise ValueError(f"pdf contains no text layer ({len(empty)} scanned pages; OCR lane required)")
        projection="\n\n".join(t for _,t in parts)
        anchors=[];off=0
        for i,t in parts:
            anchors.append({"kind":"pdf_page","path":[f"page-{i}"],"char_start":off,"char_end":off+len(t)})
            off+=len(t)+2
        return {"format":"pdf","text":projection,"structure":anchors,"loss_receipt":{
            "engine":"office-pdf-geometry-feasibility-candidate","engine_version":_identity(),
            "params":{"pages":len(doc.pages),"scanned_pages_no_text_layer":len(empty),"pages_without_text":empty,
                      "engine":"PDFium+PDFMiner","projection_notes":notes},
            "loss_note":"candidate projection only; prior engine/version and saved page anchors remain immutable; OCR is a separate lane"}}
    finally:doc.close()

def page_inputs(path:Path|bytes,dpi:int,*,mode:str,pages:tuple[int,...]|None=None):
    """Return real embedded text or PNG inputs; no OCR enqueue, I/O or source writes.
    embedded-first preserves structured OCR behavior; all-pages supports prior
    scan/media rendering after the CALLER has independently authorized paths.
    Page numbers here are explicitly one-based (legacy media adapter is not).
    """
    if mode not in {"embedded-first","all-pages"}:raise ValueError("unknown mode")
    doc=Document(path if isinstance(path,bytes) else path.read_bytes())
    try:
        indices=tuple(range(1,len(doc.pages)+1)) if pages is None else pages
        if len(set(indices))!=len(indices) or any(not isinstance(i,int) or isinstance(i,bool) or not 1<=i<=len(doc.pages) for i in indices):
            raise ValueError("invalid, duplicate, or missing one-based source page")
        for i in indices:
            page=doc[i-1]
            if mode=="embedded-first":
                t=page.get_text().strip()
                if t:
                    yield {"page_number":i,"page_index":i-1,"embedded_text":t,"png":None,"page_geometry":page.page_geometry.receipt(),"engine_version":_identity()}
                    continue
            pix=page.get_pixmap(dpi)
            yield {"page_number":i,"page_index":i-1,"embedded_text":None,"png":pix.tobytes("png"),"page_geometry":page.page_geometry.receipt(),"raster_geometry":pix.geometry,"engine_version":_identity()}
    finally:doc.close()

def assemble_ocr_pages(observations:tuple[tuple[int,str],...]):
    """Keep real nonempty OCR text only. Page-marker presence is not evidence."""
    if len({p for p,_ in observations})!=len(observations) or any(
        not isinstance(p,int) or isinstance(p,bool) or p<1 or not isinstance(t,str)
        for p,t in observations):
        raise ValueError("invalid or duplicate OCR page result")
    nonempty=[(p,t.strip()) for p,t in observations if t.strip()]
    empty=[p for p,t in observations if not t.strip()]
    if not nonempty:return {"success":False,"content":"","empty_pages":empty}
    return {"success":True,"content":"\n\n".join(f"<!-- page {p} -->\n{t}" for p,t in nonempty),"empty_pages":empty}
