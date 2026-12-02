"""Regression tests for the Outline Markdown ZIP path and return contract."""

import base64
from copy import deepcopy
from io import BytesIO
from zipfile import ZipFile

import pytest

from scripts.ingest import outline_exchange as exchange


def sample():
    return {
        "Collection/Parent.md": b"# Parent\n\nA readable sentence.\n\n![](uploads/a/image.png)",
        "Collection/Parent/Child.md": b"# Child\n\n[Sibling](../Sibling.md#where)\n\n![](../uploads/b/image.png)",
        "Collection/Sibling.md": b"# Sibling\n\n[Unknown native id](/doc/other-ABCD)",
        "Collection/uploads/a/image.png": b"first",
        "Collection/uploads/b/image.png": b"second",
        "Collection/.DS_Store": b"ignored",
        "__MACOSX/Collection/._Parent.md": b"resource-fork",
    }


def zipped(files):
    output = BytesIO()
    with ZipFile(output, "w") as z:
        z.comment = b"original comment"
        for name, raw in files.items():
            z.writestr(name, raw)
    return output.getvalue()


def test_hierarchy_and_path_identity_are_resolved_from_archive_members():
    notes = exchange.note_plan(sample())
    assert set(notes) == {"Collection/Parent.md", "Collection/Parent/Child.md", "Collection/Sibling.md"}
    child = notes["Collection/Parent/Child.md"]
    assert child["collection"] == "Collection"
    assert child["parent"] == "Collection/Parent.md"
    assert child["links"] == ["Collection/Sibling.md"]
    assert child["assets"] == [("Collection/uploads/b/image.png", True)]
    assert notes["Collection/Parent.md"]["assets"] == [("Collection/uploads/a/image.png", True)]
    assert notes["Collection/Sibling.md"]["unbound"] == [
        {"target": "/doc/other-ABCD", "reason": "outline_id_absent_from_markdown_zip"},
    ]


@pytest.mark.parametrize("path", ["../outside", "Collection/CON.txt", "collection/uploads/a/other.bin"])
def test_unsafe_or_ambiguous_member_paths_are_rejected(path):
    with pytest.raises(ValueError, match=r"unsafe Outline ZIP path|ambiguous case"):
        exchange.read_archive(zipped({**sample(), path: b"other"}))


def test_edited_return_keeps_other_members_and_link_destinations(tmp_path):
    files = sample()
    archive = tmp_path / "source.zip"
    archive.write_bytes(zipped(files))
    sources, documents = {}, {}

    def call(method, path, body=None):
        if method == "POST" and path.endswith("/imports"):
            data = base64.b64decode(body["content_base64"])
            sha = exchange.digest(data)
            sources[sha] = data
            return {"source_id": sha, "sha256": sha}
        if method == "POST":
            identifier = body["create_request_id"]
            result = {**body, "document_id": identifier, "version": 1, "content_sha256": "digest"}
            assert documents.setdefault((identifier, "1"), result) == result
            return result
        if path.endswith("/original"):
            sha = path.split("/")[-2]
            return {"sha256": sha, "content_base64": base64.b64encode(sources[sha]).decode()}
        _, identifier, _, version = path.rsplit("/", 3)
        return documents[(identifier, version)]

    working = exchange.import_archive(call, archive)
    assert exchange.import_archive(call, archive) == working
    member = "Collection/Parent.md"
    identifier = working["notes"][member]["document_id"]
    v2 = documents[(identifier, "2")] = deepcopy(documents[(identifier, "1")])
    text = v2["editor_json"]["content"][0]["content"][0]
    text["text"] = text["text"].replace("A readable sentence.", "An edited sentence.")
    output = tmp_path / "returned.zip"
    result = exchange.export_archive(call, identifier, 2, output)
    assert result["changed_members"] == [member]
    with ZipFile(output) as z:
        assert z.comment == b"original comment"
        assert {name: z.read(name) for name in z.namelist()} == {
            **files, member: files[member].replace(b"A readable sentence.", b"An edited sentence."),
        }
    first = tmp_path / "version-1.zip"
    exchange.export_archive(call, identifier, 1, first)
    assert first.read_bytes() == archive.read_bytes()
    text["text"] = text["text"].replace("uploads/a/", "uploads/b/")
    refused = tmp_path / "refused.zip"
    with pytest.raises(ValueError, match="change only one unambiguous inline Outline image destination"):
        exchange.export_archive(call, identifier, 2, refused)
    assert not refused.exists()
