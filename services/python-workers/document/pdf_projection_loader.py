"""Locate the single canonical PDF geometry implementation in source or staged layout."""
from pathlib import Path
import sys
import importlib


def load_projection():
    here = Path(__file__).resolve()
    if (here.parent / "pdf_support").is_dir():
        root = here.parent / "pdf_support"
    elif here.parent.name == "document" and here.parent.parent.name == "python-workers" and here.parent.parent.parent.name == "services":
        root = here.parents[3]
    else:
        raise ImportError("PDF projection donor layout is missing")
    expected = root / "app/ingestion/pdf_ocr_projection.py"
    if not expected.is_file():
        raise ImportError("PDF projection donor is missing")
    sys.path.insert(0, str(root))
    try:
        projection = importlib.import_module("app.ingestion.pdf_ocr_projection")
    finally:
        sys.path.remove(str(root))
    if Path(projection.__file__).resolve() != expected.resolve():
        raise ImportError("PDF projection donor identity does not match worker layout")
    for name in ("pdf_geometry_contract", "pdfium_plumber_adapter"):
        module = sys.modules.get("app.ingestion." + name)
        fixed = root / ("app/ingestion/" + name + ".py")
        if module is None or Path(module.__file__).resolve() != fixed.resolve():
            raise ImportError("PDF projection dependency donor identity differs")
    return projection
