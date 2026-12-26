"""F13: ODT/ODS/ODP and RTF now have a reader in the product path, and refuse when they lie.

Before this slice an ODF package was refused outright (no media type was named for it) even
though its body is package XML, and RTF was only readable on the legacy surface. The readers
here use the standard library plus the already-declared striprtf engine, so nothing new enters
the lockfile, and every rejection is an error rather than an empty success.
"""

import importlib.util
import io
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LIGHT = ROOT / "services/python-workers/document/worker_light_formats.py"

NS = ('xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
      'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" '
      'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
      'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"')
ODT = "application/vnd.oasis.opendocument.text"
ODS = "application/vnd.oasis.opendocument.spreadsheet"
ODP = "application/vnd.oasis.opendocument.presentation"


def _load():
    spec = importlib.util.spec_from_file_location("worker_light_formats", LIGHT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _package(media: str, content: str, mimetype: str | None = None) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("mimetype", (media if mimetype is None else mimetype).encode("ascii"))
        archive.writestr("content.xml", content.encode("utf-8"))
    return buffer.getvalue()


class LightFormatOdfRtfTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.light = _load()

    def test_odt_headings_and_paragraphs_become_locations_with_levels(self):
        content = (
            f'<office:document-content {NS}><office:body><office:text>'
            '<text:h text:outline-level="2">星环闭环</text:h>'
            '<text:p>第一段正文</text:p></office:text></office:body></office:document-content>'
        )
        text, facts, losses = self.light.parse(_package(ODT, content), ODT)
        self.assertEqual(facts["format"], "odt")
        self.assertEqual(facts["title"], None)
        kinds = [item["kind"] for item in facts["locations"]]
        self.assertEqual(kinds, ["odf_heading", "odf_paragraph"])
        self.assertEqual(facts["locations"][0]["level"], "2")
        self.assertEqual(facts["locations"][0]["path"], "heading-2")
        self.assertIn("星环闭环", text)
        self.assertIn("第一段正文", text)
        self.assertTrue(any("content.xml" in loss for loss in losses))

    def test_ods_cells_carry_sheet_row_column_and_the_files_own_value(self):
        content = (
            f'<office:document-content {NS}><office:body><office:spreadsheet>'
            '<table:table table:name="预算">'
            '<table:table-row>'
            '<table:table-cell office:value-type="float" office:value="12.5"/>'
            '<table:table-cell office:value-type="string" table:number-columns-repeated="2">'
            '<text:p>说明</text:p></table:table-cell></table:table-row>'
            '<table:table-row table:number-rows-repeated="4000"><table:table-cell/>'
            '</table:table-row></table:table>'
            '</office:spreadsheet></office:body></office:document-content>'
        )
        text, facts, losses = self.light.parse(_package(ODS, content), ODS)
        cells = [item for item in facts["locations"] if item["kind"] == "odf_table_cell"]
        self.assertEqual(len(cells), 2)
        self.assertEqual((cells[0]["sheet"], cells[0]["row"], cells[0]["column"]), ("预算", 1, 1))
        self.assertEqual(cells[0]["value_type"], "float")
        self.assertEqual(cells[0]["value"], "12.5", "the stored value is reported, not the label")
        self.assertEqual((cells[1]["column"], cells[1]["span"]), (2, 2))
        self.assertIn("预算!R1C1: 12.5", text)
        self.assertTrue(any("sparse ranges" in loss for loss in losses))

    def test_ods_repeated_and_covered_rows_keep_native_coordinates(self):
        content = (
            f'<office:document-content {NS}><office:body><office:spreadsheet>'
            '<table:table table:name="观察"><table:table-header-rows>'
            '<table:table-row table:number-rows-repeated="3">'
            '<table:table-cell table:number-columns-repeated="2"><text:p>重复值</text:p></table:table-cell>'
            '</table:table-row></table:table-header-rows>'
            '<table:table-row table:number-rows-repeated="4000"><table:table-cell/></table:table-row>'
            '<table:table-row-group><table:table-row>'
            '<table:table-cell table:number-columns-spanned="2"><text:p>合并标题</text:p></table:table-cell>'
            '<table:covered-table-cell><text:p>被覆盖文字</text:p></table:covered-table-cell>'
            '<table:table-cell office:value-type="boolean" office:boolean-value="true">'
            '<text:p>是</text:p></table:table-cell>'
            '</table:table-row></table:table-row-group></table:table>'
            '</office:spreadsheet></office:body></office:document-content>'
        )
        text, facts, _ = self.light.parse(_package(ODS, content), ODS)
        repeated, merged, right = facts["locations"]
        self.assertEqual((repeated["path"], repeated["row_repeat"], repeated["span"]), ("观察/r1c1", 3, 2))
        self.assertEqual((merged["path"], merged["merge_columns"]), ("观察/r4004c1", 2))
        self.assertEqual((right["path"], right["value"], right["display"]), ("观察/r4004c3", "true", "是"))
        self.assertIn("观察!R4004C3: true (是)", text)
        self.assertNotIn("被覆盖文字", text)

    def test_ods_cell_value_preserves_explicit_whitespace_but_not_annotations(self):
        content = (
            f'<office:document-content {NS}><office:body><office:spreadsheet>'
            '<table:table table:name="Beta"><table:table-row>'
            '<table:table-cell office:value-type="string">'
            '<text:p>Alpha<text:s text:c="3"/><text:span>beta</text:span>'
            '<text:tab/>column<text:line-break/>next</text:p><text:p>paragraph 2</text:p>'
            '<office:annotation><text:p>Private comment, not cell text</text:p></office:annotation>'
            '</table:table-cell><table:table-cell>'
            '<office:annotation><text:p>Annotation-only cell</text:p></office:annotation>'
            '</table:table-cell><table:table-cell office:value-type="float" office:value="12.5">'
            '<text:p>12<text:s/>m</text:p></table:table-cell>'
            '</table:table-row></table:table></office:spreadsheet></office:body></office:document-content>'
        )
        text, facts, _ = self.light.parse(_package(ODS, content), ODS)
        cell, numeric = facts["locations"]
        self.assertEqual(cell["path"], "Beta/r1c1")
        self.assertEqual(cell["value"], "Alpha   beta\tcolumn\nnext\nparagraph 2")
        self.assertEqual((numeric["path"], numeric["value"], numeric["display"]),
                         ("Beta/r1c3", "12.5", "12 m"))
        self.assertNotIn("Private comment", text)
        self.assertNotIn("Annotation-only", text)

    def test_ods_row_numbers_restart_for_each_sheet(self):
        content = (
            f'<office:document-content {NS}><office:body><office:spreadsheet>'
            '<table:table table:name="First">'
            '<table:table-row><table:table-cell><text:p>One</text:p></table:table-cell></table:table-row>'
            '<table:table-row><table:table-cell><text:p>Two</text:p></table:table-cell></table:table-row>'
            '</table:table><table:table table:name="Second">'
            '<table:table-row><table:table-cell><text:p>Three</text:p></table:table-cell></table:table-row>'
            '</table:table></office:spreadsheet></office:body></office:document-content>'
        )
        text, facts, _ = self.light.parse(_package(ODS, content), ODS)
        cell_paths = [item["path"] for item in facts["locations"] if item["kind"] == "odf_table_cell"]
        self.assertEqual(cell_paths, ["First/r1c1", "First/r2c1", "Second/r1c1"])
        self.assertIn("Second!R1C1: Three", text)

    def test_odp_pages_are_addressable_and_text_sits_under_its_page(self):
        content = (
            f'<office:document-content {NS}><office:body><office:presentation>'
            '<draw:page draw:name="封面"><draw:frame><text:p>标题文字</text:p></draw:frame>'
            '</draw:page></office:presentation></office:body></office:document-content>'
        )
        text, facts, _ = self.light.parse(_package(ODP, content), ODP)
        kinds = [item["kind"] for item in facts["locations"]]
        self.assertEqual(kinds, ["odf_page", "odf_paragraph"])
        self.assertEqual(facts["locations"][1]["path"], "封面/paragraph")
        self.assertIn("Page: 封面", text)

    def test_a_zip_that_does_not_declare_the_media_type_is_refused(self):
        content = f'<office:document-content {NS}><office:body/></office:document-content>'
        with self.assertRaises(ValueError) as caught:
            self.light.parse(_package(ODT, content, mimetype="application/zip"), ODT)
        self.assertIn("mimetype", str(caught.exception))
        with self.assertRaises(ValueError):
            self.light.parse(_package(ODT, content, mimetype=""), ODT)

    def test_an_odt_without_any_readable_text_is_not_reported_as_success(self):
        content = f'<office:document-content {NS}><office:body><office:text/></office:body></office:document-content>'
        with self.assertRaises(ValueError):
            self.light.parse(_package(ODT, content), ODT)

    def test_a_traversal_member_rejects_the_whole_package(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as archive:
            archive.writestr("mimetype", ODT.encode("ascii"))
            archive.writestr("../content.xml", b"<x/>")
        with self.assertRaises(ValueError):
            self.light.parse(buffer.getvalue(), ODT)

    @unittest.skipUnless(
        importlib.util.find_spec("striprtf") is not None,
        "striprtf is absent in this lane; the engine-less case below still runs",
    )
    def test_rtf_projection_drops_control_words_and_anchors_paragraphs(self):
        source = ("{\\rtf1\\ansi\\deff0 {\\fonttbl{\\f0 Times;}}\n"
                  "\\f0\\fs24 星环第一段\\par\\par 第二段正文\\par}")
        text, facts, losses = self.light.parse(source.encode("utf-8"), "application/rtf")
        self.assertEqual(facts["format"], "rtf")
        self.assertNotIn("\\f0", text)
        self.assertNotIn("fonttbl", text)
        self.assertIn("星环第一段", text)
        self.assertIn("第二段正文", text)
        self.assertEqual([item["kind"] for item in facts["locations"]], ["rtf_paragraph", "rtf_paragraph"])
        self.assertTrue(any("stripped" in loss for loss in losses))

    @unittest.skipUnless(importlib.util.find_spec("striprtf") is not None, "striprtf is absent")
    def test_rtf_combines_utf16_surrogates_for_utf8_outputs(self):
        source = rb"{\rtf1\ansi\uc1 RTF \u55362?\u57271?\u-10179?\u-8704?\par}"
        text, facts, _ = self.light.parse(source, "application/rtf")
        expected = "RTF \U00020bb7\U0001f600"
        self.assertEqual(text.encode("utf-8"), expected.encode("utf-8"))
        self.assertEqual(facts["locations"][0]["value"], expected)

    def test_an_unnamed_media_type_is_still_not_claimed(self):
        self.assertIsNone(self.light.parse(b"whatever", "application/vnd.oasis.opendocument.graphics"))


    def test_the_text_route_delegates_an_odt_instead_of_decoding_it_as_text(self):
        """Reach the reader the way a job does: through worker_text's media dispatch.

        Calling the light-format parser directly would not prove the route accepts the type, and
        the Core's list and the transport's list are two different tables."""
        spec = importlib.util.spec_from_file_location(
            "worker_text", LIGHT.parent / "worker_text.py"
        )
        worker_text = importlib.util.module_from_spec(spec)
        sys.modules["worker_text"] = worker_text
        spec.loader.exec_module(worker_text)
        content = (
            f'<office:document-content {NS}><office:body><office:text>'
            '<text:p>路由层实测</text:p></office:text></office:body></office:document-content>'
        )
        with tempfile.TemporaryDirectory() as box:
            path = Path(box) / "note.odt"
            path.write_bytes(_package(ODT, content))
            out = worker_text.extract(str(path), ODT)
        # The route's own anchors stay line-based; the ODF structure rides as reported facts
        # inside the receipt params, which is the same shape EPUB and CSV already use.
        native = out["loss_receipt"]["params"]["format"]
        self.assertEqual(native["format"], "odt")
        self.assertIn("路由层实测", out["text"])
        self.assertIn("odf_paragraph", [item["kind"] for item in native["locations"]])
        self.assertEqual([item["path"][-1] for item in out["structure"]][:1], ["line-1"])


    def test_a_missing_rtf_engine_fails_the_job_instead_of_projecting_nothing(self):
        """Runs in every lane, including the ones without the engine.

        Hiding an absent engine behind an empty projection is the failure mode the Office workers
        already refuse, so the RTF reader states it the same way whether or not this lane can run
        the real decode."""
        original = {name: sys.modules.get(name) for name in ("striprtf", "striprtf.striprtf")}
        try:
            sys.modules["striprtf"] = None
            sys.modules["striprtf.striprtf"] = None
            with self.assertRaises(RuntimeError) as caught:
                self.light.rtf(b"{\\rtf1\\ansi text}")
            self.assertIn("rtf engine missing", str(caught.exception))
        finally:
            for name, value in original.items():
                if value is None:
                    sys.modules.pop(name, None)
                else:
                    sys.modules[name] = value


if __name__ == "__main__":
    unittest.main()
