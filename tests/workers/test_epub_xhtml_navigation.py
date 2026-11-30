"""EPUB XHTML declaration and nav semantics through the light format reader."""
import importlib.util
import io
from pathlib import Path
from zipfile import ZipFile

import pytest

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location(
    "worker_light_formats", ROOT / "services/python-workers/document/worker_light_formats.py"
)
light = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(light)

XHTML = b'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">'


def book(nav_sections, chapter_declaration=b"<!DOCTYPE html>", root=XHTML, body=b"<p>Opening</p>"):
    stream = io.BytesIO()
    with ZipFile(stream, "w") as archive:
        archive.writestr("META-INF/container.xml", '<container><rootfile full-path="book.opf"/></container>')
        archive.writestr("book.opf", '<package><manifest><item id="ch" href="chapter.xhtml"/>'
                         '<item id="nav" href="nav.xhtml" properties="nav"/></manifest>'
                         '<spine><itemref idref="ch"/></spine></package>')
        archive.writestr("chapter.xhtml", chapter_declaration + root + b"<body>" + body + b"</body></html>")
        archive.writestr("nav.xhtml", b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n'
                         + XHTML + b"<body>" + nav_sections + b"</body></html>")
    return stream.getvalue()


def test_epub_reads_html5_xhtml_and_only_toc_role_links():
    nav = (b'<a href="outside">Banner</a><nav epub:type="landmarks"><a href="cover">Cover</a></nav>'
           b'<nav epub:type="toc other"><ol><li><a href="chapter.xhtml">First <em>part</em></a></li></ol></nav>'
           b'<nav epub:type="page-list"><a href="#page1">1</a></nav>')
    text, facts, _ = light.epub(book(nav))
    assert text == "Opening"
    assert facts["toc"] == [{"href": "chapter.xhtml", "title": "First part"}]


@pytest.mark.parametrize(("navigation", "expected"), [
    (b'<nav><a href="chapter.xhtml">Opening</a></nav>', [{"href": "chapter.xhtml", "title": "Opening"}]),
    (b'<nav epub:type="page-list"><a href="#p">1</a></nav>', []),
    (b'<nav><a href="a">A</a></nav><nav><a href="b">B</a></nav>', []),
])
def test_single_legacy_untyped_nav_or_no_identifiable_toc(navigation, expected):
    _, facts, _ = light.epub(book(navigation))
    assert facts["toc"] == expected


@pytest.mark.parametrize("declaration", [b"<!DOCTYPE html []>", b'<!DOCTYPE html SYSTEM "urn:example:unused">'])
def test_nonstandard_declarations_remain_rejected(declaration):
    with pytest.raises(ValueError, match="DTD/entity declarations"):
        light.epub(book(b"", chapter_declaration=declaration))


def test_short_html_declaration_is_scoped_to_epub_xhtml():
    with pytest.raises(ValueError, match="requires an EPUB XHTML"):
        light.epub(book(b"", root=b"<html>"))
    with pytest.raises(ValueError, match="DTD/entity declarations"):
        light.xml(b"<!DOCTYPE html>" + XHTML + b"</html>")


def test_paragraph_joins_inline_text_in_order_with_authored_word_boundaries():
    body = ("<h1>Title</h1><p>pre<em>fix</em>, a <a href='#link'><strong>full</strong>"
            " word</a>.\n  Next.</p><p>甲<em>乙</em>丙</p>")
    text, facts, _ = light.epub(book(b"", body=body.encode()))
    assert text.splitlines() == ["Title", "prefix, a full word. Next.", "甲乙丙"]
    assert [(row["paragraph"], row["value"]) for row in facts["locations"]] == [
        (1, "Title"), (2, "prefix, a full word. Next."), (3, "甲乙丙"),
    ]


def test_hidden_inline_text_is_omitted_and_breaks_keep_neighboring_words_separate():
    body = (b"<p>Read<script>hidden</script><style>hidden</style> this<br/>line.</p>"
            b"<p><em>  </em></p><p>Next.</p>")
    text, facts, _ = light.epub(book(b"", body=body))
    assert text == "Read this line.\nNext."
    assert [row["value"] for row in facts["locations"]] == ["Read this line.", "Next."]
