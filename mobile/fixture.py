"""Generate two PDF pages and two identical subtitle cues using only the standard library."""
import sys
from pathlib import Path

# The mobile checks invoke this file by absolute path, including from outside the checkout.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tests.golden_pdf_fixture import build_text_pdf  # noqa: E402

out = Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)
pdf = build_text_pdf(
    [
        f"TIDE STUDIES   /   0{n}\nMoonlight on the water\nRead the tide tables before setting out."
        for n in (1, 2)
    ],
    page_size=(360, 430),
    line_layout=((35, 60, 15), (35, 105, 19), (35, 145, 12)),
)
(out / "潮汐观测手册.pdf").write_bytes(pdf)
cue = "月光落在海面上 🌊 e\u0301\r\n潮水正在上涨。"
(out / "月球引力与潮汐.srt").write_bytes(
    f"1\r\n00:00:01,000 --> 00:00:04,000\r\n{cue}\r\n\r\n2\r\n00:00:26,500 --> 00:00:29,900\r\n{cue}\r\n".encode()
)
