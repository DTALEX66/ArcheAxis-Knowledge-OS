"""Regression cases for Logseq's native block offsets and graph-local identity."""

import codecs
from copy import deepcopy

from scripts.ingest.logseq_exchange import relation_target
from scripts.ingest.logseq_outline import references, split_outline, write_outline


BLOCK = "60ab6f5b-4bdc-4ef0-a0f8-6cad9dcad2b2"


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
