"""Test the bounded RemNote outline and reference contract."""

import base64
import json

import pytest

from scripts.ingest import remnote_exchange as exchange


def test_text_flashcard_directions_are_kept_with_their_two_fields():
    result = exchange.card_editor(b"Q1 == A1\n- Q2 << A2\nQ3 <> A3\nQ4 >- A4\n")
    cards = result["attrs"]["remnote_cards"]["cards"]
    assert [card["direction"] for card in cards] == ["forward", "backward", "bidirectional", "disabled"]
    assert [p["content"][0]["text"] for p in result["content"]] == [
        "Q1", "A1", "Q2", "A2", "Q3", "A3", "Q4", "A4",
    ]


@pytest.mark.parametrize("raw", [b"Q >>>\n  - A\n", b"Q >> A >> ambiguous\n"])
def test_text_flashcard_profile_rejects_unsupported_structures(raw):
    with pytest.raises(ValueError):
        exchange.card_editor(raw)


def rems():
    return {
        "name": "Example",
        "exportVersion": 2,
        "docs": [
            {"_id": "root", "key": "Root", "children": ["b", "a", "missing-child"]},
            {"_id": "a", "key": "A", "parent": "root", "value": [
                {"i": "m", "text": "Learn", "b": True},
                " with ",
                {"i": "q", "_id": "b"},
                {"i": "q", "_id": "missing-ref"},
                {"i": "portal", "_id": "b"},
                {"content": {"imageUrl": "https://example.invalid/picture"}},
            ]},
            {"_id": "b", "key": "B", "parent": "root"},
            {"_id": "orphan", "key": "Orphan", "parent": "missing-parent"},
        ],
    }


def test_keeps_declared_order_reconciles_parents_and_marks_missing_relations():
    name, notes = exchange.plan_notes(json.dumps(rems()).encode())
    assert name == "Example"
    assert list(notes) == ["root", "b", "a", "orphan"]
    assert notes["root"]["meta"]["unbound_children"] == ["missing-child"]
    assert [notes[key]["meta"]["depth"] for key in notes] == [0, 1, 1, 0]
    assert notes["orphan"]["meta"]["unbound_parent"] == "missing-parent"
    assert notes["a"]["meta"]["unbound_references"] == ["missing-ref"]
    assert notes["a"]["references"] == ["b", "missing-ref"]
    assert notes["a"]["meta"]["unsupported_fragments"] == ["portal", "image"]
    assert notes["a"]["content"][1]["content"][0]["marks"] == [{"type": "bold"}]


def test_parent_conflict_cycle_and_duplicate_ids_refused():
    sample = rems()
    sample["docs"][1]["parent"] = "orphan"
    with pytest.raises(ValueError, match="declarations disagree"):
        exchange.parse_outline(json.dumps(sample).encode())
    sample = rems()
    sample["docs"][0]["parent"] = "b"
    with pytest.raises(ValueError, match="parent cycle"):
        exchange.parse_outline(json.dumps(sample).encode())
    sample = rems()
    sample["docs"][1]["_id"] = "root"
    with pytest.raises(ValueError, match="duplicate Rem source ID"):
        exchange.parse_outline(json.dumps(sample).encode())


def test_export_reuses_original_and_only_pinned_notes(tmp_path):
    source = tmp_path / "rem.json"
    source.write_bytes(json.dumps(rems()).encode())
    sha256 = exchange.digest(source.read_bytes())
    docs = {}

    def call(method, route, body=None):
        if method == "POST" and route == "/api/v1/imports":
            return {"source_id": "src", "sha256": sha256}
        if method == "POST":
            doc = {"document_id": body["create_request_id"], "version": 1,
                   "content_sha256": exchange.digest(exchange.encoded(body["editor_json"])), **body}
            assert docs.setdefault(doc["document_id"], doc) == doc
            return doc
        if route.endswith("/original"):
            return {"sha256": sha256, "content_base64": base64.b64encode(source.read_bytes()).decode()}
        return docs[route.split("/")[-3]]

    imported = exchange.import_outline(call, source)
    assert exchange.import_outline(call, source) == imported
    index = imported["index"]["document_id"]
    returned = tmp_path / "returned.json"
    assert exchange.export_outline(call, index, "json", returned)["sha256"] == sha256
    assert returned.read_bytes() == source.read_bytes()
    rendered = tmp_path / "outline.md"
    exchange.export_outline(call, index, "markdown", rendered)
    text = rendered.read_text(encoding="utf-8")
    assert '  - <a id="rem-b"></a> **B**' in text
    assert "[B](#rem-b)" in text and "example.invalid" not in text
    assert "missing-ref" in text
    with pytest.raises(FileExistsError):
        exchange.export_outline(call, index, "json", returned)
    docs[imported["notes"]["a"]["document_id"]]["content_sha256"] = "wrong"
    with pytest.raises(ValueError, match="pinned source and outline snapshot"):
        exchange.export_outline(call, index, "markdown", tmp_path / "wrong.md")
