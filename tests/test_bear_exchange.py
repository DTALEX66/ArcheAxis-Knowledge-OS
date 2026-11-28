"""Regression tests for bounded Bear backup and per-note TextPack exchange."""

import base64
from io import BytesIO
import json
from zipfile import ZipFile

import pytest

from scripts.ingest import bear_exchange as exchange


def fixture():
    return {
        "Example.bear2bk/First.textbundle/info.json": header("same"),
        "Example.bear2bk/First.textbundle/text.md": b"# First\n\n#Known\n\n![](assets/shared.png)\n",
        "Example.bear2bk/First.textbundle/assets/shared.png": b"first bytes",
        "Example.bear2bk/Second.textbundle/info.json": header("same"),
        "Example.bear2bk/Second.textbundle/text.md": b"# Second\n\n#Known\n\n![](assets/shared.png)\n",
        "Example.bear2bk/Second.textbundle/assets/shared.png": b"second bytes",
        "Example.bear2bk/Trash.textbundle/info.json": header("trash", trashed=1),
        "Example.bear2bk/Trash.textbundle/text.md": b"Archived source text",
        "Example.bear2bk/Locked.textbundle/info.json": header("secret", encrypted=1, encryptedData="opaque"),
        "Example.bear2bk/Locked.textbundle/text.md": b"",
        "Example.bear2bk/tags.json": b'{"tags":[{"title":"Known"}]}',
    }


def header(identifier, **fields):
    native = {"uniqueIdentifier": identifier, "archived": 0, "trashed": 0, "pinned": 0, **fields}
    return json.dumps({"version": 2, "creatorIdentifier": exchange.NATIVE, "type": "net.daringfireball.markdown",
                       exchange.NATIVE: native}).encode()


def backup(members):
    output = BytesIO()
    with ZipFile(output, "w") as archive:
        for name, data in members.items():
            archive.writestr(name, data)
    return output.getvalue()


def test_native_duplicate_ids_have_distinct_notes_and_per_note_assets(tmp_path):
    path = tmp_path / "example.bear2bk"
    files = fixture()
    path.write_bytes(backup(files))
    sources = {}
    docs = {}

    def call(method, route, body=None):
        if method == "POST" and route.endswith("/imports"):
            raw = base64.b64decode(body["content_base64"])
            sha = exchange.digest(raw)
            sources[sha] = raw
            return {"source_id": sha, "sha256": sha}
        if method == "POST":
            identifier = body["create_request_id"]
            saved = {"version": 1, "content_sha256": "digest", "document_id": identifier, **body}
            assert docs.setdefault(identifier, saved) == saved
            return saved
        if route.endswith("/original"):
            sha = route.split("/")[-2]
            return {"sha256": sha, "content_base64": base64.b64encode(sources[sha]).decode()}
        return docs[route.split("/")[-3]]

    report = exchange.import_backup(call, path)
    assert exchange.import_backup(call, path) == report
    assert len(docs) == 3 and len(report["notes"]) == 4
    first, second, trash, locked = report["notes"].values()
    assert first["native_id"] == second["native_id"] and first["document_id"] != second["document_id"]
    assert first["attachment_paths"]["assets/shared.png"] != second["attachment_paths"]["assets/shared.png"]
    assert first["tags"] == second["tags"] == ["Known"]
    assert trash["state"] == "trashed" and locked["state"] == "encrypted"
    assert all("document_id" not in row for row in (trash, locked))
    assert len(sources) == 5 and sources[report["backup"]["sha256"]] == path.read_bytes()

    output = tmp_path / "note.textpack"
    receipt = exchange.export_note(call, first["document_id"], output)
    assert receipt["textpack_members"] == 3
    with ZipFile(output) as archive:
        assert {name: archive.read(name) for name in archive.namelist()} == {
            name.removeprefix("Example.bear2bk/"): data for name, data in files.items()
            if name.startswith("Example.bear2bk/First.textbundle/")
        }
    with pytest.raises(FileExistsError):
        exchange.export_note(call, first["document_id"], output)


def test_tag_and_asset_parsing_excludes_literal_code_and_external_links():
    text = "A #项目 计划# and #Known.\n\n\\#Escaped\n\n`#Literal`\n\n![](https://example.invalid/assets/remote)\n\n![](assets/a%20b.png)"
    tags, targets = exchange.markdown_facts(text, ["Known", "项目 计划", "Literal", "Escaped"])
    assert tags == ["Known", "项目 计划"]
    assert targets == ["assets/a b.png"]


@pytest.mark.parametrize("path", ["../evil", "assets\\bad.png", "project/CON.txt"])
def test_unsafe_archive_member_refused(tmp_path, path):
    source = tmp_path / "backup.bear2bk"
    safe_spelling = path.replace("\\", "/")
    raw = backup({**fixture(), safe_spelling: b"unrelated"})
    # On Windows ZipFile.writestr normalizes backslashes. Patch both name headers.
    source.write_bytes(raw.replace(safe_spelling.encode(), path.encode()))

    def never(*_):
        pytest.fail("unsafe backup reached Core")

    with pytest.raises(ValueError, match="unsafe Bear archive path|duplicate, linked or ZIP-encrypted"):
        exchange.import_backup(never, source)


def test_ciphertext_metadata_cannot_trigger_plain_note_projection():
    files = fixture()
    files["Example.bear2bk/Locked.textbundle/info.json"] = header("secret", encryptedData="opaque")
    with pytest.raises(ValueError, match="encryption fields disagree"):
        exchange.backup_profile(backup(files))
