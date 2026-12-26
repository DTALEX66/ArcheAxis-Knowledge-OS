"""Regression cases for Logseq's native block offsets and graph-local identity."""

import codecs
from copy import deepcopy

import pytest

from scripts.ingest import logseq_exchange

from scripts.ingest.logseq_exchange import relation_target
from scripts.ingest.logseq_outline import references, split_outline, write_outline


BLOCK = "60ab6f5b-4bdc-4ef0-a0f8-6cad9dcad2b2"


def test_file_graph_property_query_joins_saved_block_and_explains_coverage(monkeypatch):
    raw = b"type:: book\n- Book\n  type:: [[book]]\n- Other block\n"
    nodes = [
        (["Property_Drawer", [["type", "book", []]]], len(b"type:: book\n")),
        (["Heading", {"level": 1}], len(b"- Book\n")),
        (["Property_Drawer", [["type", "[[book]]", []]]], len(b"  type:: [[book]]\n")),
        (["Heading", {"level": 1}], len(b"- Other block\n")),
    ]
    ast, offset = [], 0
    for node, width in nodes:
        ast.append((node, {"start_pos": offset, "end_pos": offset + width}))
        offset += width
    ordinary, _, _ = split_outline(raw, ast, "Markdown")
    assert "logseq_properties" not in ordinary[1]["attrs"]
    doc = {"document_id": "doc", "version": 2, "content_sha256": "b" * 64, "editor_json": {"content": ordinary}}
    graph = {"members": {
        "pages/Books.md": {"document_id": "doc", "source_id": "source", "sha256": "a" * 64},
        "pages/Unprojected.org": {},
        "assets/Reference.png": {},
    }}
    monkeypatch.setattr(logseq_exchange, "page_snapshot", lambda call, graph, name: (doc, doc))
    monkeypatch.setattr(logseq_exchange, "original_bytes", lambda call, source, sha: raw)
    result = logseq_exchange.query_graph(None, graph, "(property type book)", lambda data, fmt:
        split_outline(data, ast, fmt, include_properties=True))
    assert result["pages_checked"] == 1
    assert result["pages_skipped"] == [{"path": "pages/Unprojected.org", "reason": "no saved page projection"}]
    assert not result["complete"]
    assert result["match_count"] == 1
    assert result["matches"] == [{
        "path": "pages/Books.md", "document_id": "doc", "version": 2, "content_sha256": "b" * 64,
        "source_revision": "a" * 64, "block_id": ordinary[1]["attrs"]["block_id"],
        "native_id": None, "property_value": "[[book]]",
    }]
    with pytest.raises(ValueError, match="supported Logseq file query"):
        logseq_exchange.property_query("(and (property type book))")



def test_utf8_positions_preserve_bom_drawer_hierarchy_and_crlf_on_edit():
    lines = ["- 资料\r\n", f"  id:: {BLOCK}\r\n", "\t- 子块\r\n"]
    raw = codecs.BOM_UTF8 + "".join(lines).encode()
    nodes = [["Heading", {"level": 1}], ["Property_Drawer", [["id", BLOCK, []]]], ["Heading", {"level": 2}]]
    ast, pos = [], 0
    for node, line in zip(nodes, lines):
        end = pos + len(line.encode())
        ast.append([node, {"start_pos": pos, "end_pos": end}])
        pos = end
    before, _, _ = split_outline(raw, ast, "Markdown")
    assert before[0]["attrs"]["block_id"] == BLOCK and before[1]["attrs"]["parent"] == BLOCK
    edited = deepcopy(before)
    edited[0]["content"][0]["text"] = edited[0]["content"][0]["text"].replace("资料", "已修改")
    assert write_outline(raw, before, edited) == raw.replace("资料".encode(), "已修改".encode())


def test_native_examples_do_not_bind_and_ambiguous_ids_are_unresolved():
    tree = [["Code", "((" + BLOCK + "))"], ["Macro", {"name": "embed", "arguments": ["((" + BLOCK + "))"]}]]
    assert list(references(tree)) == [("Block_ref", BLOCK, "((" + BLOCK + "))", True)]
    found, reason = relation_target("pages/a.md", "Block_ref", BLOCK, {}, {BLOCK: [("a", "1"), ("b", "2")]}, {})
    assert found is None and reason == "ambiguous target"


def test_org_file_links_pin_only_the_exact_graph_member():
    raw_target = "file:../assets/field%20notes.txt"
    full_text = f"[[{raw_target}][Notes]]"
    link = ["Link", {"url": ["File", raw_target], "full_text": full_text}]
    assert list(references([link])) == [("File", raw_target, full_text, False)]

    attachment = {"source_id": "intended", "sha256": "a" * 64}
    members = {"assets/field notes.txt": attachment,
               "assets/other/field notes.txt": {"source_id": "other", "sha256": "b" * 64}}

    def resolve(target):
        return relation_target("pages/Review.org", "File", target, {}, {}, members)

    assert resolve(raw_target) == ({"kind": "source", **attachment}, None)
    assert resolve(raw_target + "::Heading") == (None, "Org file search has no fixed source target")
    assert resolve("file:../assets/missing.txt") == (None, "target absent from the selected file graph")
    assert resolve("file://[invalid/notes.txt") == (None, "invalid file link")
    for external in ("file://server/path", "file:/assets/field%20notes.txt", "file:C:/notes.txt", "file:~/notes.txt"):
        assert resolve(external) == (None, "external")
