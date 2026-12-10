from copy import deepcopy
import json
from urllib.parse import quote

import pytest

from scripts.ingest.yuque_exchange import SCHEMA, LakeReader, ancestry, canonical, import_book, outline, replace_saved_paragraph


def encoded_card(name, value):
    return '<card name="' + name + '" value="data:' + quote(json.dumps(value)) + '"/>'


def test_reading_projection_retains_native_anchor_and_card_target():
    url = "https://www.yuque.com/group/book/new?view=doc_embed"
    content = (
        "<!doctype lake><h2 id='intro'><span>Intro</span> "
        + encoded_card("label", {"label": "label"})
        + "</h2><p id='p'>read <strong>this</strong><br/>today</p>"
        + encoded_card("yuque", {"id": "ref", "url": url, "detail": {"title": "See next"}})
    )
    reader = LakeReader(content)
    assert [b["attrs"]["yuque_anchor"] for b in reader.blocks] == ["intro", "p", "ref"]
    assert reader.blocks[0]["attrs"]["level"] == 2
    assert [b["content"][0]["text"] for b in reader.blocks] == ["Intro label", "read this today", "See next"]
    assert reader.cards == [
        {"kind": "yuque", "id": "ref", "block_id": reader.blocks[2]["attrs"]["block_id"], "url": url}
    ]


def test_opaque_card_keeps_identity_without_fabricated_text():
    data = "<!doctype lake><p id='p'>before</p>" + encoded_card("image", {"id": "img", "alt": "demo"})
    reader = LakeReader(data)
    assert [b["content"][0]["text"] for b in reader.blocks] == ["before"]
    assert reader.cards == [{"kind": "image", "id": "img"}]


@pytest.mark.parametrize("html", ["<p>flat</p>", "<!doctype lake><p id='same'>X</p><h1 id='same'>Y</h1>"])
def test_refuses_plain_html_and_conflicting_anchors(html):
    with pytest.raises(ValueError):
        LakeReader(html)


def write(path, value):
    path.write_text(json.dumps(value), encoding="utf8")
    return path


def native():
    return {
        "id": 1,
        "book_id": 100,
        "slug": "one",
        "title": "Reading",
        "format": "lake",
        "public": 1,
        "_serializer": "web.doc_detail",
        "published_at": "2024-01-01",
        "content_updated_at": "2024-02-01",
        "content": "<!doctype lake><p id='first'>Text</p>",
    }


def toc():
    return [
        {"type": "TITLE", "uuid": "section", "parent_uuid": "", "title": "Section"},
        {
            "type": "DOC",
            "uuid": "page",
            "parent_uuid": "section",
            "title": "Reading",
            "doc_id": 1,
            "url": "one",
        },
    ]


@pytest.mark.parametrize(
    "change", [{"public": 0}, {"public": True}, {"_serializer": "web.doc"}, {"id": 2}, {"slug": "unrelated"}]
)
def test_rejects_unbound_document_before_core_writes(tmp_path, change):
    with pytest.raises(ValueError):
        import_book(
            None,
            "https://www.yuque.com/g/b",
            write(tmp_path / "toc", toc()),
            [write(tmp_path / "doc", {"data": {**native(), **change}})],
        )


@pytest.mark.parametrize("parent", ["missing", "page"])
def test_refuses_unbound_section_chain(parent):
    rows = toc()
    rows[0]["parent_uuid"] = parent
    with pytest.raises(ValueError, match="parent chain"):
        ancestry(rows[1], outline(json.dumps(rows)))


def test_alias_cannot_resolve_to_another_book(tmp_path):
    url = "https://www.yuque.com/g/b"
    with pytest.raises(ValueError, match="within this Yuque book"):
        import_book(
            None,
            url,
            write(tmp_path / "toc", toc()),
            [write(tmp_path / "doc", native())],
            write(
                tmp_path / "redirect",
                [{"from": url + "/old", "to": "https://www.yuque.com/other/b/one", "status": 302}],
            ),
        )
    assert canonical(url + "/old?view=doc_embed") == url + "/old"


def versions(raw, anchor):
    reader = LakeReader(raw.decode("utf-8"))
    original = {"title": "Lake", "source_id": "source", "source_revision": "revision",
                "editor_json": {"type": "doc", "attrs": {"yuque_page": {"schema": SCHEMA, "cards": reader.cards}},
                                "content": reader.blocks}}
    edited = deepcopy(original)
    block = next(row for row in edited["editor_json"]["content"] if row["attrs"]["yuque_anchor"] == anchor)
    block["content"][0]["text"] = "保留 & <原始>"
    return original, edited, block


def test_selected_paragraph_changes_only_its_native_text_span():
    raw = ("<!doctype lake>\r\n<p id='kept'>Intro &amp; early</p>"
           "<p data-lake-id='plain' id='plain'><span id='run'>Before &amp; later</span></p>"
           "<table><tr><td><p id='inside'>Cell</p></td></tr></table>"
           + encoded_card("yuque", {"id": "jump", "url": "https://www.yuque.com/g/book/one"})).encode()
    original, selected, _ = versions(raw, "plain")
    assert replace_saved_paragraph(raw, original, original) == (raw, None)
    updated, anchor = replace_saved_paragraph(raw, original, selected)
    assert anchor == "plain"
    assert updated == raw.replace(b"Before &amp; later", "保留 &amp; &lt;原始&gt;".encode())


@pytest.mark.parametrize("native", [
    "<p id='plain'><span class='style'>Text</span></p>",
    "<p id='plain'>Text<a href='/page'>Link</a></p>",
    "<table><tr><td><p id='plain'>Text</p></td></tr></table>",
    "<p id='plain' data-lake-id='mismatch'>Text</p>",
    "<h2 id='plain'>Text</h2>",
])
def test_selected_paragraph_rejects_other_native_structures(native):
    raw = ("<!doctype lake>" + native).encode()
    original, selected, _ = versions(raw, "plain")
    with pytest.raises(ValueError):
        replace_saved_paragraph(raw, original, selected)


def test_selected_paragraph_rejects_metadata_changes_marks_and_multiple_edits():
    raw = b"<!doctype lake><p id='plain'>Text</p><p id='other'>The other paragraph</p>"
    original, selected, block = versions(raw, "plain")
    block["content"][0]["marks"] = [{"type": "bold"}]
    with pytest.raises(ValueError, match="without format changes"):
        replace_saved_paragraph(raw, original, selected)
    _, selected, _ = versions(raw, "plain")
    selected["title"] = "changed"
    with pytest.raises(ValueError, match="identity"):
        replace_saved_paragraph(raw, original, selected)
    _, selected, _ = versions(raw, "plain")
    selected["editor_json"]["content"][1]["content"][0]["text"] = "Also changed"
    with pytest.raises(ValueError, match="one ordinary paragraph"):
        replace_saved_paragraph(raw, original, selected)
