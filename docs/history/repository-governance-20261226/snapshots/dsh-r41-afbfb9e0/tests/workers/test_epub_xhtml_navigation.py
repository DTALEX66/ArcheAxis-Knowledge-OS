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


def book(nav_sections, chapter_declaration=b"<!DOCTYPE html>", root=XHTML, body=b"<p>Opening</p>", *,
         chapter_href="chapter.xhtml", chapter_member="EPUB/chapter.xhtml",
         nav_href="nav.xhtml", nav_member="EPUB/nav.xhtml"):
    stream = io.BytesIO()
    with ZipFile(stream, "w") as archive:
        archive.writestr("META-INF/container.xml", '<container><rootfile full-path="EPUB/book.opf"/></container>')
        archive.writestr("EPUB/book.opf", f'<package><manifest><item id="ch" href="{chapter_href}"/>'
                         f'<item id="nav" href="{nav_href}" properties="nav"/></manifest>'
                         '<spine><itemref idref="ch"/></spine></package>')
        archive.writestr(chapter_member, chapter_declaration + root + b"<body>" + body + b"</body></html>")
        archive.writestr(nav_member, b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n'
                         + XHTML + b"<body>" + nav_sections + b"</body></html>")
    return stream.getvalue()


def test_epub_reads_html5_xhtml_and_only_toc_role_links():
    nav = (b'<a href="outside">Banner</a><nav epub:type="landmarks"><a href="cover">Cover</a></nav>'
           b'<nav epub:type="toc other"><ol><li><a href="chapter.xhtml">First <em>part</em></a></li></ol></nav>'
           b'<nav epub:type="page-list"><a href="#page1">1</a></nav>')
    text, facts, _ = light.epub(book(nav))
    assert text == "Opening"
    assert facts["toc"] == [{"href": "chapter.xhtml", "title": "First part", "target_path": "EPUB/chapter.xhtml"}]


@pytest.mark.parametrize(("navigation", "expected"), [
    (b'<nav><a href="chapter.xhtml">Opening</a></nav>',
     [{"href": "chapter.xhtml", "title": "Opening", "target_path": "EPUB/chapter.xhtml"}]),
    (b'<nav epub:type="page-list"><a href="#p">1</a></nav>', []),
    (b'<nav><a href="a">A</a></nav><nav><a href="b">B</a></nav>', []),
])
def test_single_legacy_untyped_nav_or_no_identifiable_toc(navigation, expected):
    _, facts, _ = light.epub(book(navigation))
    assert facts["toc"] == expected


def test_epub_resolves_manifest_and_nav_hrefs_once_with_original_links_retained():
    target_path = "EPUB/chapters/Opening %20.xhtml"
    toc_href = "../chapters/Opening%20%2520.xhtml#first%20paragraph"
    nav = (f'<nav epub:type="toc"><a href="{toc_href}">Opening</a>'
           '<a href="../chapters/Opening%20%20.xhtml">Missing chapter</a>'
           '<a href="https://example.invalid/chapter">External chapter</a></nav>')
    text, facts, _ = light.epub(book(nav.encode(), chapter_href="chapters/Opening%20%2520.xhtml",
                                    chapter_member=target_path, nav_href="toc/Nav%20%E7%9B%AE%E5%BD%95.xhtml",
                                    nav_member="EPUB/toc/Nav 目录.xhtml"))
    assert text == "Opening"
    assert facts["locations"] == [{"kind": "epub_chapter_paragraph", "path": target_path,
                                  "chapter": 1, "paragraph": 1, "value": "Opening"}]
    assert facts["chapter_list"][0]["path"] == target_path
    assert facts["toc"] == [
        {"href": toc_href, "title": "Opening", "target_path": target_path},
        {"href": "../chapters/Opening%20%20.xhtml", "title": "Missing chapter"},
        {"href": "https://example.invalid/chapter", "title": "External chapter"},
    ]


@pytest.mark.parametrize(("chapter_href", "reason"), [
    ("../../chapter.xhtml", "leaves the archive"),
    ("https://example.invalid/chapter.xhtml", "must be archive-relative"),
    ("chapters%2Fchapter.xhtml", "invalid EPUB resource path escape"),
    ("chapter%XX.xhtml", "invalid EPUB resource path escape"),
])
def test_unsafe_or_invalid_archive_targets_are_rejected(chapter_href, reason):
    with pytest.raises(ValueError, match=reason):
        light.epub(book(b"", chapter_href=chapter_href))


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
