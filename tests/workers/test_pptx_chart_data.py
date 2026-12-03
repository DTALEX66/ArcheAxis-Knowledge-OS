"""F08: a PPTX chart must report what it holds, not merely that a chart exists.

The chart data is read straight from the package's chart part with the standard library, so no
new dependency enters the worker and no spreadsheet application is implied. Values are the
file's own cached results and the receipt says so; a series whose data lives only in a linked
workbook is named as carrying no cached values rather than guessed at.
"""

import base64
import hashlib
import importlib.util
import io
import os
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OFFICE = ROOT / "services/python-workers/document/worker_office.py"
CHART_PART = "ppt/charts/chart1.xml"


def _load_worker():
    spec = importlib.util.spec_from_file_location("worker_office", OFFICE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _pptx_with_chart(path: Path) -> Path:
    from pptx import Presentation
    from pptx.chart.data import CategoryChartData
    from pptx.enum.chart import XL_CHART_TYPE

    presentation = Presentation()
    slide = presentation.slides.add_slide(presentation.slide_layouts[5])
    box = slide.shapes.add_textbox(0, 0, 400000, 200000)
    box.text_frame.text = "Quarterly revenue"
    data = CategoryChartData()
    data.categories = ["Q1", "Q2"]
    data.add_series("Revenue", (41.0, 92.5))
    slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, 100000, 300000, 4000000, 2500000, data)
    presentation.save(str(path))
    return path


def _strip_caches(source: Path, target: Path) -> Path:
    """Rewrite the package with every chart cache emptied, as a chart linked to live data is."""
    with zipfile.ZipFile(source) as reader, zipfile.ZipFile(
        target, "w", compression=zipfile.ZIP_DEFLATED
    ) as writer:
        for item in reader.infolist():
            payload = reader.read(item.filename)
            if item.filename == CHART_PART:
                text = payload.decode("utf-8")
                for cache in ("strCache", "numCache"):
                    start = 0
                    while True:
                        open_tag = text.find(f"<c:{cache}", start)
                        if open_tag < 0:
                            break
                        close_tag = text.find(f"</c:{cache}>", open_tag)
                        head = text[open_tag:text.find(">", open_tag) + 1]
                        text = text[:open_tag] + head + text[close_tag:]
                        start = open_tag + len(head)
                payload = text.encode("utf-8")
            writer.writestr(item, payload)
    return target


class PptxChartDataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.worker = _load_worker()

    def _tmp(self):
        return tempfile.TemporaryDirectory(dir=os.environ["ARCHEAXIS_RUN_ROOT"])

    def test_notes_page_without_body_keeps_other_slide_content(self):
        from pptx import Presentation

        presentation = Presentation()
        for text in ("Slide with speaker notes", "Slide with a custom notes layout"):
            slide = presentation.slides.add_slide(presentation.slide_layouts[6])
            slide.shapes.add_textbox(0, 0, 400000, 200000).text_frame.text = text
        first, second = presentation.slides
        first.notes_slide.notes_text_frame.text = "Keep this speaker note"
        placeholder = second.notes_slide.notes_placeholder
        placeholder.element.getparent().remove(placeholder.element)
        with self._tmp() as box:
            path = Path(box) / "notes-layout.pptx"
            presentation.save(path)
            reopened = Presentation(path)
            self.assertTrue(reopened.slides[1].has_notes_slide)
            self.assertIsNone(reopened.slides[1].notes_slide.notes_text_frame)
            original = path.read_bytes()

            out = self.worker.extract(str(path))

            self.assertEqual(out["text"].splitlines(), [
                "Slide with speaker notes", "Keep this speaker note", "Slide with a custom notes layout",
            ])
            [note] = [row for row in out["structure"] if row["kind"] == "slide_notes"]
            self.assertEqual(note["path"], ["slide-1", "notes", "slide_notes"])
            self.assertEqual(out["text"][note["char_start"]:note["char_end"]], "Keep this speaker note")
            self.assertEqual(out["loss_receipt"]["params"]["slides_without_notes_body"], 1)
            self.assertIn("notes pages without a body placeholder", out["loss_receipt"]["loss_note"])
            self.assertEqual(path.read_bytes(), original)

    def test_picture_only_slides_keep_shape_and_original_image_identity(self):
        with self._tmp() as box:
            path = Path(box) / "pictures.pptx"
            picture_only_pptx(path)
            with zipfile.ZipFile(path) as archive:
                digest = hashlib.sha256(archive.read("ppt/media/image1.png")).hexdigest()
            out = self.worker.extract(str(path))
            rows = out["structure"]
            self.assertEqual(out["text"].splitlines(), [
                "Image: First pixel", "Image: ppt/media/image1.png", "Linked image: Remote pixel",
            ])
            for slide, row in enumerate(rows[:2], 1):
                self.assertEqual(row["kind"], "embedded_image")
                self.assertEqual(row["path"], [f"slide-{slide}", "shape-2", "embedded_image"])
                self.assertEqual(row["slide_part"], f"ppt/slides/slide{slide}.xml")
                self.assertEqual(row["shape_id"], 2)
                self.assertEqual(row["relationship_id"], "rId2")
                self.assertEqual(row["member_path"], "ppt/media/image1.png")
                self.assertEqual(row["member_sha256"], digest)
            self.assertEqual(rows[2]["path"], ["slide-2", "shape-3", "linked_image"])
            self.assertEqual(rows[2]["resolution"], "external_unresolved")
            self.assertNotIn("member_sha256", rows[2])
            self.assertNotIn("member_path", rows[2])
            self.assertEqual(out["loss_receipt"]["params"]["images"], 3)
            for row, line in zip(rows, out["text"].splitlines(), strict=True):
                self.assertEqual(out["text"][row["char_start"]:row["char_end"]], line)

    def test_chart_categories_and_values_are_projected_with_an_anchor(self):
        with self._tmp() as box:
            path = _pptx_with_chart(Path(box) / "chart.pptx")
            out = self.worker.extract(str(path))
            params = out["loss_receipt"]["params"]
            self.assertEqual(params["charts"], 1)
            self.assertEqual(params["charts_with_cached_values"], 1)
            self.assertEqual(params["charts_without_cached_values"], 0)
            self.assertIn("cached", params["chart_data_source"])
            self.assertIn("Q1=41", out["text"])
            self.assertIn("Q2=92.5", out["text"])
            self.assertIn("Revenue", out["text"])
            chart_parts = [item for item in out["structure"] if item["kind"] == "slide_chart"]
            self.assertEqual(len(chart_parts), 1)
            anchor = chart_parts[0]
            slice_text = out["text"][anchor["char_start"]:anchor["char_end"]]
            self.assertTrue(slice_text.startswith("Chart:"), slice_text)
            self.assertIn("Revenue", slice_text)
            self.assertIn("Q1=41", slice_text)
            self.assertEqual(anchor["path"], ["slide-1", "relationship-" + anchor["relationship_id"], anchor["chart_part"], "slide_chart"])
            self.assertEqual(anchor["chart_part"], CHART_PART)
            self.assertGreaterEqual(anchor["char_start"], 0)
            self.assertLessEqual(anchor["char_end"], len(out["text"]))

    def test_a_series_without_cached_values_is_named_not_invented(self):
        with self._tmp() as box:
            source = _pptx_with_chart(Path(box) / "chart.pptx")
            stripped = _strip_caches(source, Path(box) / "linked.pptx")
            out = self.worker.extract(str(stripped))
            params = out["loss_receipt"]["params"]
            self.assertEqual(params["charts"], 1)
            self.assertEqual(params["charts_without_cached_values"], 1)
            self.assertEqual(params["charts_with_cached_values"], 0)
            self.assertIn("no cached values", out["text"])
            self.assertNotIn("Q1=41", out["text"])
            self.assertIn("never recomputed", out["loss_receipt"]["loss_note"])

    def test_reordered_slides_bind_charts_and_pictures_to_the_original_parts(self):
        with self._tmp() as box:
            path = Path(box) / "reordered.pptx"
            reordered_chart_pptx(path)
            out = self.worker.extract(str(path))
            charts = [row for row in out["structure"] if row["kind"] == "slide_chart"]
            pictures = [row for row in out["structure"] if row["kind"] == "embedded_image"]
            self.assertEqual(len(charts), 2)
            self.assertEqual(len(pictures), 2)
            for index, original, shape_id in [(1, 2, 4), (2, 1, 3)]:
                chart, picture = charts[index - 1], pictures[index - 1]
                text = out["text"][chart["char_start"]:chart["char_end"]]
                self.assertIn(f"Total={original * 11}", text)
                self.assertEqual(chart["chart_part"], f"ppt/charts/chart{original}.xml")
                self.assertEqual(chart["shape_id"], shape_id)
                self.assertEqual(chart["slide_part"], f"ppt/slides/slide{original}.xml")
                self.assertEqual(picture["slide_part"], chart["slide_part"])
                self.assertEqual(chart["path"][0], f"slide-{index}")

    def test_a_package_without_charts_reports_no_chart_reads(self):
        with self._tmp() as box:
            from pptx import Presentation

            path = Path(box) / "plain.pptx"
            presentation = Presentation()
            slide = presentation.slides.add_slide(presentation.slide_layouts[5])
            slide.shapes.add_textbox(0, 0, 400000, 200000).text_frame.text = "no chart here"
            presentation.save(str(path))
            out = self.worker.extract(str(path))
            params = out["loss_receipt"]["params"]
            self.assertEqual(params["charts"], 0)
            self.assertEqual(params["charts_with_cached_values"], 0)
            self.assertNotIn("slide_chart", [item["kind"] for item in out["structure"]])


def reordered_chart_pptx(path: Path):
    from pptx import Presentation
    from pptx.chart.data import CategoryChartData
    from pptx.enum.chart import XL_CHART_TYPE

    pictures = io.BytesIO()
    picture_only_pptx(pictures)
    deck = Presentation(pictures)
    for original, slide in enumerate(deck.slides, 1):
        data = CategoryChartData()
        data.categories = ["Total"]
        data.add_series(f"Series {original}", (original * 11,))
        slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, 0, 0, 1000000, 1000000, data)
    # A slide-sorter move changes only presentation order, leaving the original part names in place.
    order = deck.element.sldIdLst
    order.insert(0, order[-1])
    deck.save(path)


def picture_only_pptx(path: Path):
    from pptx import Presentation
    from pptx.opc.constants import RELATIONSHIP_TYPE as RT
    from pptx.oxml.ns import qn

    pixel = base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4v1ILAAR9AdOo2L5KAAAAAElFTkSuQmCC"
    )
    deck = Presentation()
    for label in ("First pixel", ""):
        slide = deck.slides.add_slide(deck.slide_layouts[6])
        picture = slide.shapes.add_picture(io.BytesIO(pixel), 0, 0)
        picture._element.nvPicPr.cNvPr.set("descr", label)
    linked = slide.shapes.add_picture(io.BytesIO(pixel), 500000, 0)
    linked._element.nvPicPr.cNvPr.set("descr", "Remote pixel")
    blip = linked._element.blipFill.blip
    del blip.attrib[qn("r:embed")]
    external = slide.part.relate_to("https://example.invalid/pixel.png", RT.IMAGE, is_external=True)
    blip.set(qn("r:link"), external)
    source = io.BytesIO()
    deck.save(source)
    with zipfile.ZipFile(source) as original, zipfile.ZipFile(path, "w") as fixed:
        for member in sorted(original.namelist()):
            fixed.writestr(zipfile.ZipInfo(member), original.read(member), zipfile.ZIP_DEFLATED)


if __name__ == "__main__":
    unittest.main()
