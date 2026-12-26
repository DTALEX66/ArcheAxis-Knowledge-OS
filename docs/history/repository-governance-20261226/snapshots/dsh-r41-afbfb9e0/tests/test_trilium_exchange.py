"""Trilium's bounded single-note exchange and native member preservation."""

from copy import deepcopy
import io
import json
import zipfile

import pytest

from scripts.ingest import trilium_exchange as exchange


MEMBER = "root/Inbox/Groceries.html"
NATIVE_HTML = (
    "\ufeff<html>\r\n<head><title>Groceries</title></head>\r\n<body>"
    '<div class="ck-content">\r\n<ul>\r\n  <li>tea &amp; milk</li>\r\n'
    "  <li>cheese</li>\r\n</ul>\r\n</div></body></html>"
).encode("utf-8")


def export_bytes(note=None, extra=()):
    selected = {
        "noteId": "groceries", "notePath": ["root", "inbox", "groceries"], "title": "Groceries",
        "isClone": False, "type": "text", "mime": "text/html", "format": "html",
        "dataFileName": "Groceries.html", "attributes": [{"name": "native-only"}],
    }
    if note:
        selected.update(note)
    metadata = {"formatVersion": 2, "appVersion": "0.106.1", "files": [
        {"title": "Preview-only entry", "dataFileName": "index.html"},
        {"noteId": "root", "dirFileName": "root", "children": [
            {"noteId": "inbox", "dirFileName": "Inbox", "children": [selected]},
        ]},
    ]}
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as archive:
        archive.comment = b"native-comment"
        archive.writestr(exchange.META, json.dumps(metadata))
        archive.writestr(MEMBER, NATIVE_HTML)
        archive.writestr("root/Inbox/preserved.bin", b"\x00\x7f\xff")
        for path, body in extra:
            archive.writestr(path, body)
    return data.getvalue()


def test_selects_exact_native_note_and_changes_only_one_html_text_span():
    with exchange.input_zip(export_bytes()) as archive:
        note, version = exchange.note_metadata(archive, MEMBER)
        assert note["noteId"] == "groceries" and version == "0.106.1"
        source, tag, positions, original = exchange.parse_note(archive.read(MEMBER))
    marker = exchange.marker_for(MEMBER, note, {"source_id": "zip-original", "sha256": "f" * 64})
    editor = exchange.editor_json(tag, original, marker)
    assert original == ["tea & milk", "cheese"]
    before_attrs = editor["content"][0]["content"][0]["attrs"]
    assert before_attrs["block_id"] == "trilium-item-0"
    editor["content"][0]["content"][1]["content"][0]["content"][0]["text"] = "黄油 <1> & 鸡蛋"
    updated = exchange.edited_items(editor, tag, original, marker)
    altered = exchange.replace_items(source, positions, original, updated)
    assert altered == NATIVE_HTML.replace(b"cheese", "黄油 &lt;1&gt; &amp; 鸡蛋".encode("utf-8"))
    assert exchange.parse_note(altered)[3] == ["tea & milk", "黄油 <1> & 鸡蛋"]
    assert exchange.replace_items(source, positions, original, original) == NATIVE_HTML


@pytest.mark.parametrize("markup", [
    b"<li><strong>tea</strong></li>",
    b"<li>tea<ul><li>leaves</li></ul></li>",
    b'<li><input type="checkbox">tea</li>',
])
def test_unsupported_rich_or_nested_html_is_refused(markup):
    raw = b'<div class="ck-content"><ul>' + markup + b'</ul></div>'
    with pytest.raises(ValueError, match="plain"):
        exchange.parse_note(raw)


def test_rejects_structural_edits_and_native_clones():
    marker = {"schema": exchange.SCHEMA}
    original = ["tea", "milk"]
    editor = exchange.editor_json("ol", original, marker)
    assert exchange.edited_items(editor, "ol", original, marker) == original

    formatted = deepcopy(editor)
    formatted["content"][0]["content"][0]["content"][0]["content"][0]["marks"] = [{"type": "bold"}]
    with pytest.raises(ValueError, match="formatted"):
        exchange.edited_items(formatted, "ol", original, marker)

    editor["content"][0]["content"].reverse()
    with pytest.raises(ValueError, match="structure or item identities"):
        exchange.edited_items(editor, "ol", original, marker)
    with exchange.input_zip(export_bytes({"isClone": True})) as archive:
        with pytest.raises(ValueError, match="non-cloned"):
            exchange.note_metadata(archive, MEMBER)


def test_ambiguous_or_escape_path_refused_before_core_writes(tmp_path):
    source = tmp_path / "bad.zip"
    source.write_bytes(export_bytes(extra=[("../outside", b"escape")]))
    observed = []
    with pytest.raises(ValueError, match="member path"):
        exchange.import_note(lambda *args: observed.append(args), source, MEMBER)
    assert not observed
