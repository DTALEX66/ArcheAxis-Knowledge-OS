"""Small generated, two-page PDF plus two identical subtitle cues."""
from pathlib import Path
import sys
import pymupdf

out = Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)
with pymupdf.open() as doc:
    for n in (1, 2):
        page = doc.new_page(width=360, height=430)
        page.insert_text((35, 60), f"TIDE STUDIES   /   0{n}", fontsize=15)
        page.insert_text((35, 105), "Moonlight on the water", fontsize=19)
        page.insert_text((35, 145), "Read the tide tables before setting out.", fontsize=12)
    doc.save(out / "潮汐观测手册.pdf")
cue = "月光落在海面上 🌊 e\u0301\r\n潮水正在上涨。"
(out / "月球引力与潮汐.srt").write_bytes(
    f"1\r\n00:00:01,000 --> 00:00:04,000\r\n{cue}\r\n\r\n2\r\n00:00:26,500 --> 00:00:29,900\r\n{cue}\r\n".encode()
)
