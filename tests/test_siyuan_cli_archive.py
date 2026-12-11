"""Tests for the narrow Markdown-in-.sy.zip SiYuan CLI exchange route."""

import base64
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile, ZipInfo

import pytest

from scripts.ingest import siyuan_exchange as exchange


NOTE = "潮位观测.sy"
IMAGE = "assets/reference.png"
MARKDOWN = "# 潮位观测\n\n同一水面先统一零点。\n\n![配图](assets/reference.png)\n"


def make_zip(rows):
    stream = BytesIO()
    with ZipFile(stream, "w") as archive:
        for name, value in rows:
            archive.writestr(name, value)
    return stream.getvalue()


def test_cli_archive_projects_chinese_content_and_only_actually_linked_assets():
    raw = make_zip([(NOTE, MARKDOWN + "\n![外链](https://example.org/raw.png)"),
                    (IMAGE, b"linked"), ("assets/unused.png", b"archive-only")])
    name, title, lines, assets, binds = exchange.cli_markdown_archive(raw)
    assert (name, title) == (NOTE, "潮位观测")
    assert "同一水面先统一零点。" in lines
    assert assets[IMAGE] == b"linked"
    assert binds == (IMAGE,)


def test_markdown_kept_as_text_not_an_active_image_in_code():
    raw = make_zip([(NOTE, "# Title\n\n`![code](assets/reference.png)`"), (IMAGE, b"kept only in the zip")])
    assert exchange.cli_markdown_archive(raw)[-1] == ()


@pytest.mark.parametrize("rows", [
    [(NOTE, '{"Type":"NodeDocument","Spec":"2"}')],
    [(NOTE, MARKDOWN), ("second.sy", MARKDOWN)],
    [(NOTE, MARKDOWN), ("assets/Note.png", b"a"), ("assets/note.png", b"b")],
    [(NOTE, MARKDOWN), ("metadata.json", "{}")],
    [(NOTE, "# Title\n")],
])
def test_wrong_or_ambiguous_formats_fail_before_any_core_call(tmp_path, rows):
    path = tmp_path / "native.sy.zip"
    path.write_bytes(make_zip(rows))
    with pytest.raises(ValueError):
        exchange.import_cli_archive(lambda *_: pytest.fail("invalid input wrote to Core"), path)


def test_cli_archive_rejects_over_limit_or_bad_signature():
    with pytest.raises(ValueError, match="4 MiB"):
        exchange.cli_markdown_archive(b"x" * (exchange.CLI_ARCHIVE_LIMIT + 1))
    with pytest.raises(ValueError, match="invalid SiYuan"):
        exchange.cli_markdown_archive(b"not an archive")


def test_import_binds_fixed_source_and_original_recovery_does_not_overwrite(tmp_path):
    raw = make_zip([(NOTE, MARKDOWN), (IMAGE, b"image")])
    path = tmp_path / "cli.sy.zip"
    path.write_bytes(raw)
    records, documents = {}, []

    def core(method, path, data=None):
        if method == "POST" and path == "/api/v1/imports":
            content = base64.b64decode(data["content_base64"])
            checksum = exchange.digest(content)
            ident = "fixture-" + checksum
            records[ident] = {"content_base64": data["content_base64"], "sha256": checksum}
            return {"source_id": ident, "sha256": checksum}
        if method == "POST" and path == exchange.DOCUMENTS:
            documents.append(data)
            return {**data, "document_id": "doc", "version": 1}
        if method == "GET" and path == exchange.DOCUMENTS + "/doc/versions/1":
            return documents[0]
        if method == "GET" and path.endswith("/original"):
            return records[Path(path).parts[-2]]
        pytest.fail(f"unexpected Core call: {method} {path}")

    imported = exchange.import_cli_archive(core, path)
    document = documents[0]
    assert document["source_revision"] == exchange.digest(raw)
    assert document["source_id"] == imported["source_id"]
    projection = document["editor_json"]
    assert projection["content"][1]["content"] == [{"type": "text", "text": "![配图](assets/reference.png)"}]
    related = projection["attrs"]["archeaxis_relations"]["relations"]
    assert related[0]["target"]["sha256"] == exchange.digest(b"image")
    copied = tmp_path / "copy.sy.zip"
    assert exchange.export_cli_original(core, "doc", copied)["sha256"] == exchange.digest(raw)
    assert copied.read_bytes() == raw
    with pytest.raises(FileExistsError):
        exchange.export_cli_original(core, "doc", copied)
