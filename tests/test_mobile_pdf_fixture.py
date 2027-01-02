"""The offline mobile probe must be able to create its inputs without site packages."""

import hashlib
import subprocess
import sys
from pathlib import Path

from tests.golden_pdf_fixture import build_text_pdf


def test_mobile_fixture_geometry_and_raw_cues(tmp_path: Path) -> None:
    script = Path(__file__).resolve().parents[1] / "mobile" / "fixture.py"
    subprocess.run(
        [sys.executable, "-B", "-I", "-S", "-X", "utf8", str(script), str(tmp_path)],
        cwd=tmp_path,
        check=True,
    )
    pdf = (tmp_path / "潮汐观测手册.pdf").read_bytes()
    assert pdf.count(b"/Type /Page ") == 2
    assert pdf.count(b"/MediaBox [0 0 360 430]") == 2
    assert b"/BaseFont /Helvetica" in pdf
    streams = pdf.split(b"\nstream\n")[1:]
    assert len(streams) == 2
    for number, page in enumerate(streams, 1):
        # PDF native coordinates measure the baseline from the bottom.
        lines = page.split(b"\nendstream", 1)[0].splitlines()
        expected = (
            (15, 370, f"TIDE STUDIES   /   0{number}"),
            (19, 325, "Moonlight on the water"),
            (12, 285, "Read the tide tables before setting out."),
        )
        assert lines == [
            f"BT /F1 {size} Tf 35 {y} Td <{text.encode('ascii').hex()}> Tj ET".encode("ascii")
            for size, y, text in expected
        ]
    srt = (tmp_path / "月球引力与潮汐.srt").read_bytes()
    assert hashlib.sha256(srt).hexdigest() == (
        "7f04fd06afa9cf58513a136eea85c77574ab97f287d1ba268661023ef5de41fc"
    )


def test_default_text_pdf_preserves_letter_page_and_line_spacing() -> None:
    pdf = build_text_pdf(["A\nB", "C"])
    assert pdf.count(b"/MediaBox [0 0 612 792]") == 2
    assert b"BT /F1 12 Tf 72 692 Td <41> Tj ET\nBT /F1 12 Tf 72 674 Td <42> Tj ET" in pdf
    assert b"BT /F1 12 Tf 72 692 Td <43> Tj ET" in pdf
