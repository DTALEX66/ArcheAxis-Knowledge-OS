"""F09: one cell of a workbook is a location of its own, and the anchor mechanism can address it.

Before this the smallest addressable thing in an xlsx projection was the row line, which carries
several cells joined by " | ": a quote from one cell could only be anchored to a line that also
contained its neighbours, so the anchor claimed more than the evidence supported. The generic
`params.format.locations` verifier is what makes a reported location addressable, so the worker must
report cells the way it reports ODF paragraphs and Python symbols - by a unique path, with the value
exactly as the projection shows it.
"""

from __future__ import annotations

import importlib.util
import hashlib
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

from openpyxl import Workbook

ROOT = Path(__file__).resolve().parents[2]
WORKER = ROOT / "services" / "python-workers" / "document" / "worker_office.py"
spec = importlib.util.spec_from_file_location("worker_office_xlsx", WORKER)
assert spec and spec.loader
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

RESULT = worker._xlsx_text(ROOT / "tests" / "fixtures" / "sample.xlsx")


def cell_locations() -> list[dict]:
    return RESULT["loss_receipt"]["params"]["format"]["locations"]


def test_merged_ranges_keep_sheet_and_absolute_extent_without_inventing_cells(tmp_path, monkeypatch):
    book = Workbook()
    first = book.active
    first.title = "西区"
    first.merge_cells("C5:D5")
    first.merge_cells("A1:B2")
    second = book.create_sheet("西区乙")
    second.merge_cells("C5:E7")
    first["A1"] = first["C5"] = second["C5"] = "同值"
    path = tmp_path / "offset.xlsx"
    book.save(path)
    fmt = worker._xlsx_text(path)["loss_receipt"]["params"]["format"]
    assert [cell["path"] for cell in fmt["locations"]] == ["西区!A1", "西区!C5", "西区乙!C5"]
    assert fmt["merged_ranges"] == [
        {"sheet": "西区", "range": "A1:B2"},
        {"sheet": "西区", "range": "C5:D5"},
        {"sheet": "西区乙", "range": "C5:E7"},
    ]
    assert fmt["merged_ranges_total"] == 3 and not fmt["merged_ranges_capped"]
    monkeypatch.setattr(worker, "CELL_LOCATION_CAP", 1)
    receipt = worker._xlsx_text(path)["loss_receipt"]
    limited = receipt["params"]["format"]
    assert limited["merged_ranges"] == fmt["merged_ranges"][:1]
    assert limited["merged_ranges_total"] == 3 and limited["merged_ranges_capped"]
    assert "merged ranges capped at 1 of 3" in receipt["loss_note"]


def test_a_cell_reports_a_location_of_its_own() -> None:
    locations = cell_locations()
    assert locations, "the projection has cells, so it must report cell locations"
    paths = [entry["path"] for entry in locations]
    assert len(paths) == len(set(paths)), "an ambiguous path is refused by the verifier, not resolved"
    assert any(path.endswith("!A1") for path in paths), paths


def test_every_reported_value_is_what_the_projection_actually_shows() -> None:
    text = RESULT["text"]
    for entry in cell_locations():
        assert entry["value"] in text, f"{entry['path']} reports bytes the projection does not carry"
        assert entry["value"].startswith(f"{entry['coordinate']}="), entry


def test_a_cell_is_addressable_apart_from_the_row_line_that_carries_it() -> None:
    """The point of F09: a row line can hold several cells, and each is anchorable alone."""
    rows = [
        RESULT["text"][entry["char_start"]:entry["char_end"]] for entry in RESULT["structure"]
    ]
    multi_cell_rows = [row for row in rows if " | " in row]
    assert multi_cell_rows, "no row carried more than one cell, so this test would prove nothing"
    row = multi_cell_rows[0]
    tokens = row.split(" | ")
    paths = [entry["path"] for entry in cell_locations() if entry["value"] in tokens]
    assert len(paths) == len(tokens), (tokens, paths)
    assert len(set(paths)) == len(paths), paths


def test_the_cap_is_stated_rather_than_silently_applied() -> None:
    format_params = RESULT["loss_receipt"]["params"]["format"]
    assert format_params["locations_capped"] is False
    assert format_params["locations_reported"] == format_params["locations_total"] == len(cell_locations())
    assert "location_model" in format_params
    assert "live calculations" in RESULT["loss_receipt"]["loss_note"]


def test_row_anchors_still_exist_and_do_not_pretend_to_be_cells() -> None:
    kinds = {entry["kind"] for entry in RESULT["structure"]}
    assert kinds == {"sheet_row"}, kinds
    assert all(isinstance(entry["path"], list) for entry in RESULT["structure"]), RESULT["structure"][:2]


def test_office_worker_reports_saved_formula_results_by_sheet_and_cell(tmp_path: Path) -> None:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Source"
    sheet.append(["=99", "=1=2", '="text"', "=1/0", "=2+2", "=ordinary text"])
    sheet["F1"].data_type = "s"
    workbook.create_sheet("Other")["A1"] = "=7"
    original = io.BytesIO()
    workbook.save(original)

    # openpyxl writes empty caches. Insert source-package caches, including a deliberately
    # stale zero, so the test can distinguish reading the saved result from recalculation.
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    cache_by_part = {
        "xl/worksheets/sheet1.xml": {"A1": ("n", "0"), "B1": ("b", "0"),
                                     "C1": ("str", "text"), "D1": ("e", "#DIV/0!")},
        "xl/worksheets/sheet2.xml": {"A1": ("n", "7")},
    }
    sample = io.BytesIO()
    with zipfile.ZipFile(original) as source, zipfile.ZipFile(sample, "w") as target:
        for part in source.namelist():
            data = source.read(part)
            if part in cache_by_part:
                root = ET.fromstring(data)
                for cell in root.iter(f"{ns}c"):
                    coordinate = cell.get("r")
                    if coordinate in cache_by_part[part]:
                        cell_type, result = cache_by_part[part][coordinate]
                        cell.set("t", cell_type)
                        cell.find(f"{ns}v").text = result
                data = ET.tostring(root, encoding="utf-8")
            target.writestr(part, data)

    digest = hashlib.sha256(sample.getvalue()).hexdigest()
    input_dir = tmp_path / "input"
    input_dir.mkdir()
    (input_dir / digest).write_bytes(sample.getvalue())
    request = {
        "schema": "archeaxis.worker-request/v1", "type": "job_request",
        "request_id": "xlsx-cache", "job_id": "xlsx-cache-job", "attempt": 1,
        "protocol_minor": 0, "capability": "office.structure",
        "capability_version": "1", "deadline_ms": 30000,
        "inputs": [{"uri": f"job://input/{digest}", "sha256": digest,
                    "media_type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}],
        "parameters": {},
    }
    process = subprocess.run(
        [sys.executable, "-B", str(WORKER), "--staging-root", str(tmp_path)],
        input=json.dumps(request) + "\n", capture_output=True, text=True, encoding="utf-8",
        timeout=30, check=False,
    )
    assert process.returncode == 0, process.stdout + process.stderr
    hello, response = map(json.loads, process.stdout.splitlines())
    assert hello["capabilities"] == ["office.structure"]
    assert response["status"] == "succeeded", response
    outputs = {item["kind"]: item["sha256"] for item in response["outputs"]}
    projection = (tmp_path / "output" / outputs["text"]).read_text(encoding="utf-8")
    assert projection == (
        'A1==99 [cached: 0] | B1==1=2 [cached: false] | C1=="text" [cached: "text"] | '
        'D1==1/0 [cached: "#DIV/0!"] | E1==2+2 | F1==ordinary text\nA1==7 [cached: 7]'
    )
    receipt = json.loads((tmp_path / "output" / outputs["loss_report"]).read_bytes())
    params = receipt["params"]
    locations = {entry["path"]: entry for entry in params["format"]["locations"]}
    assert params["formula_cells"] == 6
    assert params["formula_cells_with_cached_values"] == 5
    assert params["formula_cells_without_readable_cached_values"] == 1
    assert locations["Source!A1"]["value"] == "A1==99"
    assert locations["Source!A1"]["formula"] == "=99"
    assert type(locations["Source!A1"]["cached_value"]) is int
    assert locations["Source!A1"]["cached_value"] == 0
    assert locations["Source!B1"]["cached_value"] is False
    assert locations["Source!C1"]["cached_value"] == "text"
    assert locations["Source!D1"]["cached_value_type"] == "e"
    assert locations["Source!E1"]["cached_value"] is None
    assert "cached_value" not in locations["Source!F1"]
    assert locations["Other!A1"]["cached_value"] == 7


XLS_RESULT = worker.extract(str(ROOT / "tests" / "fixtures" / "golden" / "golden-xls-anchor.xls"))


def xls_cell_locations() -> list[dict]:
    return XLS_RESULT["loss_receipt"]["params"]["format"]["locations"]


def test_a_binary_workbook_cell_is_addressable_too() -> None:
    """The same gap existed in .xls, where the projected unit was a whole sheet body."""
    locations = xls_cell_locations()
    assert locations, "the golden workbook has cells, so it must report cell locations"
    paths = [entry["path"] for entry in locations]
    assert len(paths) == len(set(paths)), "an ambiguous path is refused by the verifier, not resolved"
    text = XLS_RESULT["text"]
    for entry in locations:
        assert entry["value"] in text, f"{entry['path']} reports bytes the projection does not show"
    assert len(XLS_RESULT["structure"]) < len(locations), (
        "cell locations must be finer than the sheet-level structure this projection reports"
    )


def test_the_binary_workbook_reports_the_cell_type_it_read() -> None:
    kinds = {entry["cell_type"] for entry in xls_cell_locations()}
    assert {"text", "number"} <= kinds, kinds
    format_params = XLS_RESULT["loss_receipt"]["params"]["format"]
    assert format_params["locations_capped"] is False
    assert format_params["locations_reported"] == format_params["locations_total"] == len(
        xls_cell_locations())
