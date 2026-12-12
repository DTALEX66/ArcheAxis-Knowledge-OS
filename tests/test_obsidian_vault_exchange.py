import codecs
from copy import deepcopy
from pathlib import Path

import pytest

from scripts.ingest import obsidian_vault as vault
from scripts.ingest.obsidian_vault import _edited_note


def test_projects_plain_atx_from_local_fixture_without_changing_markdown():
    fixture = Path(__file__).resolve().parents[1] / "crates/archeaxis-archive/tests/fixtures/obsidian-vault/notes/atomic.md"
    text = fixture.read_text(encoding="utf-8")
    blocks, named = vault.named_paragraphs(text, headings=True)
    assert vault._markdown({"content": blocks}) == text
    headings = [block for block in blocks if block["type"] == "heading"]
    assert [(block["attrs"]["level"], block["attrs"]["obsidian_heading_fragment"]) for block in headings] == [
        (1, "Atomic notes"), (2, "Why this matters"),
    ]
    assert named == vault.named_paragraphs(text)[1]
    duplicates = "# Repeated\n\nBody\n\n## repeated\n\nEnd.\n"
    assert vault.named_paragraphs(duplicates, headings=True) == ([], {})


def test_reimport_replays_older_named_block_snapshot_without_moving_it():
    text = "# Section\n\nFirst named paragraph. ^first\n\nOriginal notes.\n"
    older_blocks, earlier_named = vault.named_paragraphs(text)
    source = {"source_id": "source", "sha256": vault.digest(text.encode())}
    events = []

    def call(method, path, payload):
        events.append(payload)
        if payload["editor_json"]["content"] != older_blocks:
            raise vault.CoreError(method, path, 409, "existing request")
        return {"document_id": "doc", "version": 1, "content_sha256": "earlier"}

    saved = vault._save_note(call, source, "Fixed.md", text, "vault-example", project_blocks=True)
    assert saved == {"document_id": "doc", "version": 1, "content_sha256": "earlier", "fragment_blocks": earlier_named}
    assert len(events) == 2
    assert events[0]["create_request_id"] == events[1]["create_request_id"]


def test_edit_preserves_vault_bom_crlf_and_the_editors_bold_mark():
    raw = codecs.BOM_UTF8 + "标题\r\n\r\n原文\r\n".encode()
    original = {
        "source_id": "source", "source_revision": "rev", "version": 1, "content_sha256": "first",
        "editor_json": {"type": "doc", "content": [
            {"type": "paragraph", "content": [{"type": "text", "text": raw.decode("utf-8-sig")}]},
        ]},
    }
    latest = {
        **original, "version": 2, "content_sha256": "second",
        "editor_json": {"type": "doc", "content": [
            *original["editor_json"]["content"],
            {"type": "heading", "attrs": {"level": 3}, "content": [{"type": "text", "text": "批注"}]},
            {"type": "paragraph", "content": [
                {"type": "text", "text": "问题", "marks": [{"type": "bold"}]},
                {"type": "text", "text": "<&>", "marks": [{"type": "bold"}]},
                {"type": "hardBreak"}, {"type": "text", "text": "下一行"},
            ]},
        ]},
    }
    member = {"relative_path": "研究/笔记.md", "source_id": "source", "source_revision": "rev"}
    def read(_method, route):
        return original if route.endswith("/versions/1") else latest

    data, binding = _edited_note(read, "note", member, raw)
    assert data == raw + "\r\n\r\n### 批注\r\n\r\n<strong>问题&lt;&amp;&gt;</strong>  \r\n下一行".encode()
    assert binding == {"document_id": "note", "version": 2, "content_sha256": "second"}


def test_metadata_only_revision_keeps_the_original_mixed_line_endings():
    raw = b"---\r\ntags: [music]\n---\r\n"
    paragraph = {"type": "paragraph", "content": [{"type": "text", "text": raw.decode()}]}
    member = {"relative_path": "Music.md", "source_id": "source", "source_revision": "rev"}
    def read(_method, route):
        original = route.endswith("/versions/1")
        return {**member, "version": 1 if original else 2, "content_sha256": "doc",
                "editor_json": {"type": "doc", "attrs": {} if original else {"extra": "a reference"},
                                "content": [paragraph]}}

    data, binding = _edited_note(read, "note", member, raw)
    assert data == raw
    assert binding["version"] == 2


def test_contextual_bases_view_materializes_only_a_fixed_matching_note(monkeypatch):
    base_path = "Templates/Bases/Albums.base"
    context_path = "References/Jazz.md"
    album_path = "References/Bass on Top.md"
    batch = "vault-public"
    base = b"""filters:
  and:
    - 'note.categories.contains(link("Albums"))'
    - '!file.name.contains("Template")'
properties:
  file.name: {displayName: Album}
  note.artist: {displayName: Artist}
  note.rating: {displayName: Rating}
  note.year: {displayName: Year}
  note.genre: {displayName: Genre}
views:
  - type: table
    name: Genre
    filters: {and: ['list(genre).contains(this)']}
    order: [file.name, artist, rating, year, genre]
"""
    marker = "![[Albums.base#Genre]]"
    context = f"Before the table\r\n\r\n{marker}\r\n\r\nAfter the table\r\n"
    data = {base_path: base, context_path: context.encode()}
    note_properties = {
        context_path: {}, "Categories/Albums.md": {},
        "References/Paul Chambers.md": {"categories": ["[[People]]"]},
        album_path: {"categories": ["[[Albums]]"], "genre": ["[[Jazz]]"], "artist": "[[Paul Chambers]]",
                     "year": 1957, "rating": 7},
        "Templates/Template Album.md": {"categories": ["[[Albums]]"], "genre": ["[[Jazz]]"]},
    }
    for path in note_properties:
        data.setdefault(path, path.encode())
    members = [{"relative_path": path, "source_id": f"source-{index}",
                "source_revision": vault.digest(raw), "byte_length": len(raw)}
               for index, (path, raw) in enumerate(data.items())]
    selection = {}
    documents = {}
    for member in members:
        path = member["relative_path"]
        if path == base_path:
            continue
        key = vault._note_request_id(batch, path, member["source_revision"])
        identifier = "doc_req_" + vault.digest(key.encode())
        selection[path] = identifier
        documents[identifier] = {"document_id": identifier, "version": 1, "content_sha256": vault.digest(identifier.encode()),
                                 "source_id": member["source_id"], "source_revision": member["source_revision"],
                                 "editor_json": {"attrs": {"obsidian_batch": batch, "obsidian_path": path}},
                                 "metadata_status": "COMPLETE", "properties": note_properties[path]}
    imported = {"schema": "archeaxis.vault-exchange/v1", "batch_id": batch, "workspace_id": "sandbox",
                "documents": selection}
    monkeypatch.setattr(vault, "batch_members", lambda _call, _batch: ("", "sandbox", members))
    monkeypatch.setattr(vault, "classify", lambda _call, paths: {
        path: {"role": "base" if path.endswith(".base") else "note"} for path in paths
    })
    monkeypatch.setattr(vault, "original_bytes", lambda _, identifier, digest: next(
        data[row["relative_path"]] for row in members
        if (row["source_id"], row["source_revision"]) == (identifier, digest)
    ))
    created = {}
    context_id = selection[context_path]
    original = documents[context_id]
    original["editor_json"]["content"] = [vault.literal_paragraph(context, block_id="vault-markdown")]
    original["blocks"] = [{"block_id": "vault-markdown", "text_projection": context}]
    latest = deepcopy(original)
    writes = []

    def call(method, path, payload=None):
        nonlocal latest
        if method == "POST":
            key = payload["create_request_id"]
            return created.setdefault(key, {**payload, "document_id": "collection", "version": 1,
                                            "content_sha256": vault.digest(key.encode())})
        if path.endswith("/versions/1"):
            return documents[path.split("/")[-3]]
        route = vault.DOCUMENTS + "/" + context_id
        if path == route:
            return latest
        if path == route + "/draft":
            assert method == "PUT" and payload["expected_version"] == latest["version"]
            writes.append(payload)
            latest = {**latest, "version": latest["version"] + 1,
                      "editor_json": payload["editor_json"], "content_sha256": vault.digest(b"bound-context")}
            return latest
        assert path.endswith("/collection?version=1&view_id=genre")
        [doc] = created.values()
        definition = doc["editor_json"]["attrs"]["archeaxis_collection"]
        return {**doc, "definition": definition, "total": len(definition["records"])}

    first = vault.project_bases_view(call, imported, base_path, context_path, "Genre")
    assert first == vault.project_bases_view(call, imported, base_path, context_path, "Genre")
    assert first["rows"] == len(created) == 1
    assert first["nonmatching_unresolved_links"] == 1
    [doc] = created.values()
    [row] = doc["editor_json"]["attrs"]["archeaxis_collection"]["records"]
    assert row["reference"] == {"kind": "document", "document_id": selection[album_path], "version": 1, "block_id": None}
    assert row["values"] == {"album": "Bass on Top", "artist": "Paul Chambers", "genre": "Jazz", "year": 1957, "rating": 7}
    assert first["base"]["sha256"] == vault.digest(base)
    assert first["context"]["document_id"] == selection[context_path]
    assert not writes and "bound_context" not in first

    bound = vault.project_bases_view(call, imported, base_path, context_path, "Genre", bind_context=True)
    assert bound == vault.project_bases_view(call, imported, base_path, context_path, "Genre", bind_context=True)
    assert bound["document"] == first["document"] and bound["context"] == first["context"]
    assert bound["bound_context"] == {"document_id": context_id, "version": 2, "content_sha256": latest["content_sha256"]}
    assert len(writes) == 1
    attr = "archeaxis_obsidian_bases_embed"
    assert attr not in original["editor_json"]["attrs"]
    assert latest["editor_json"]["content"] == original["editor_json"]["content"]
    assert latest["editor_json"]["attrs"][attr] == {"schema": "archeaxis.obsidian-bases-embed/v1",
        "block_id": "vault-markdown", "marker": marker, "view_id": "genre", "target": first["document"]}
    data_out, selected = vault._edited_note(call, context_id, next(m for m in members if m["relative_path"] == context_path), data[context_path])
    assert data_out == data[context_path] and selected == bound["bound_context"]

    valid = latest
    latest = {**valid, "blocks": [{"block_id": "vault-markdown", "text_projection": f"\x60\x60\x60md\n{marker}\n\x60\x60\x60"}]}
    with pytest.raises(ValueError, match="no.*standalone Bases marker"):
        vault.project_bases_view(call, imported, base_path, context_path, "Genre", bind_context=True)
    latest = valid

    wrong = deepcopy(imported)
    wrong["documents"][context_path] = "wrong-document"
    with pytest.raises(ValueError, match="does not identify the original Vault note"):
        vault.project_bases_view(call, wrong, base_path, context_path, "Genre")
    with pytest.raises(ValueError, match="not the supported contextual Genre table"):
        vault.project_bases_view(call, imported, base_path, context_path, "Albums")
    members.append({**members[0], "relative_path": "Extra/Albums.base"})
    with pytest.raises(ValueError, match="missing or ambiguous same-batch target"):
        vault.project_bases_view(call, imported, base_path, context_path, "Genre")
    assert len(created) == 1
