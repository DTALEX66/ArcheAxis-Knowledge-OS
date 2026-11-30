"""Tests for the native BookStack Portable ZIP contract."""

import base64
import json
from copy import deepcopy
from io import BytesIO
from zipfile import ZipFile

import pytest

from scripts.ingest import bookstack_exchange as exchange


def book():
    return {"instance": {"version": "v26.09.3", "id": "synthetic"},
            "book": {"id": 1, "name": "Local handbook",
                     "chapters": [{"id": 1, "name": "Chapter", "priority": 2, "pages": [
                         {"id": 2, "name": "Nested page", "priority": 0, "html": "<p>Useful content.</p>"},
                     ]}],
                     "pages": [{"id": 1, "name": "Direct page", "priority": 1, "html":
                                '<p>Text <a href="[[bsexport:page:2]]#important">following page</a></p>'
                                '<p><a href="[[bsexport:page:99]]">Missing</a></p>'
                                '<img src="[[bsexport:image:2]]"><script>Disturbing hidden payload</script>',
                                "attachments": [{"id": 2, "name": "More", "link": "https://example.invalid"}],
                                "images": [{"id": 2, "name": "Image", "file": "sample.png", "type": "gallery"}]}]}}


def zipped(data, files=None):
    output = BytesIO()
    with ZipFile(output, "w") as archive:
        archive.writestr("data.json", json.dumps(data))
        archive.writestr("files/", b"")
        for name, raw in (files or {"files/sample.png": b"image bytes"}).items():
            archive.writestr(name, raw)
    return output.getvalue()


def test_source_identity_and_mixed_order_are_separate_from_document_links():
    graph, files = exchange.archive_data(zipped(book()))
    notes = exchange.plan(graph, files)
    assert list(notes) == ["book-1", "page-1", "chapter-1", "page-2"]
    assert notes["page-2"]["parent"] == "chapter-1"
    assert notes["page-1"]["linked_entities"] == ["page-2"]
    assert notes["page-1"]["unbound_refs"] == [{"kind": "page", "native_id": 99}]
    assert notes["page-1"]["paragraphs"] == ["Text following page", "Missing"]
    assert [(row["kind"], row["native_id"], row["state"]) for row in notes["page-1"]["assets"]] == [
        ("image", 2, "packaged"), ("attachment", 2, "external"),
    ]


@pytest.mark.parametrize("path", ["../outside", "files/../../outside", "files/a/b.png"])
def test_unsafe_zip_paths_are_refused(path):
    with pytest.raises(ValueError):
        exchange.archive_data(zipped(book(), {path: b"unsafe"}))


def test_same_source_replays_and_returns_exact_zip(tmp_path):
    source = tmp_path / "input.zip"
    raw = zipped(book())
    source.write_bytes(raw)
    sources, docs = {}, {}

    def call(method, route, body=None):
        if method == "POST" and route == "/api/v1/imports":
            content = base64.b64decode(body["content_base64"], validate=True)
            sha = exchange.digest(content)
            sources[sha] = content
            return {"source_id": sha, "sha256": sha}
        if method == "POST":
            key = body["create_request_id"]
            value = {"document_id": key, "version": 1, "content_sha256": "digest", **body}
            assert docs.setdefault(key, value) == value
            return value
        if route.endswith("/original"):
            sha = route.split("/")[-2]
            return {"sha256": sha, "content_base64": base64.b64encode(sources[sha]).decode()}
        return docs[route.split("/")[-3]]

    result = exchange.import_zip(call, source)
    assert exchange.import_zip(call, source) == result
    index = result["index"]["document_id"]
    collection = docs[index]["editor_json"]["attrs"]["archeaxis_collection"]
    assert collection["records"][1]["values"]["document-links"][0]["document_id"] == result["documents"]["page-2"]["document_id"]
    original = tmp_path / "return.zip"
    assert exchange.export_zip(call, index, original)["sha256"] == exchange.digest(raw)
    assert original.read_bytes() == raw
    with pytest.raises(FileExistsError):
        exchange.export_zip(call, index, original)
    page = result["documents"]["page-2"]["document_id"]
    current = {**deepcopy(docs[page]), "version": 2}
    current["editor_json"]["content"][0]["content"][0]["text"] = "Reviewed <text> & proof."
    docs[page + ":2"] = current

    def edited_call(method, route, body=None):
        if method == "GET" and route.endswith("/versions/2"):
            return docs[page + ":2"]
        return call(method, route, body)

    returned = tmp_path / "edited.zip"
    proof = exchange.export_zip(edited_call, page, returned, 2)
    assert proof["changed_entities"] == [["book", "chapters", 0, "pages", 0]]
    graph = book()
    graph["book"]["chapters"][0]["pages"][0]["html"] = "<p>Reviewed &lt;text&gt; &amp; proof.</p>"
    edited, files = exchange.archive_data(returned.read_bytes())
    assert edited == graph
    assert files["files/sample.png"] == b"image bytes"


def test_html_writeback_refuses_nested_markup_and_preserves_reference_spans():
    html = '<p id="first">A &amp; B</p><p>See <a href="[[bsexport:page:4]]">this</a>.</p>'
    baseline = exchange.editor_blocks(exchange.parse_html(html).paragraphs)
    changed = deepcopy(baseline)
    changed[0]["content"][0]["text"] = "Literal <x> revision"
    assert exchange.replace_html(html, baseline, changed) == html.replace("A &amp; B", "Literal &lt;x&gt; revision")
    changed[1]["content"][0]["text"] = "Other"
    with pytest.raises(ValueError, match="standalone HTML paragraphs"):
        exchange.replace_html(html, baseline, changed)
