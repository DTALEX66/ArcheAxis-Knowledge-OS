"""Pin the loss boundary and question roles of WeKnora FAQ JSON."""

import base64
import copy
import json

import pytest

from scripts.ingest import weknora_exchange as faq


def encode(entries):
    return json.dumps(entries, ensure_ascii=False).encode()


def test_exact_lookup_keeps_roles_order_tags_and_fixed_answer_blocks():
    item = {"standard_question": "Q", "similar_questions": ["alias", "overlap"],
            "negative_questions": ["wrong", "overlap"], "answers": ["A1", "A2"],
            "answer_strategy": "random", "tag_id": 3, "tag_name": "Tag", "is_recommended": False}
    other = {"standard_question": "Other", "similar_questions": ["alias"], "answers": ["B"]}
    doc = {"document_id": "d", "version": 1, "editor_json": faq.project(encode([item, other, {**item, "is_enabled": False}]))}
    result = faq.lookup(doc, "alias")["matches"]
    assert [r["standard_question"] for r in result] == ["Q", "Other"]
    assert [r["text"] for r in result[0]["answers"]] == ["A1", "A2"]
    assert [r["reference"] for r in result[0]["answers"]] == [
        {"kind": "document", "document_id": "d", "version": 1, "block_id": f"faq-1-answer-{i}"} for i in (1, 2)]
    assert (result[0]["tag_id"], result[0]["tag_name"], result[0]["answer_strategy"], result[0]["is_recommended"]) == (3, "Tag", "random", False)
    for query in ("wrong", "overlap", "ali", "ALIAS"):
        assert faq.lookup(doc, query)["matches"] == []


@pytest.mark.parametrize("entry", [{"standard_question": "Q", "answers": []},
    {"standard_question": "Q", "answers": ["A"], "is_enabled": "false"},
    {"standard_question": "Q", "answers": ["A"], "answer_strategy": "custom"},
    {"standard_question": "Q", "answers": ["A"], "unknown_semantic_field": 2},
    {"standard_question": "Q", "answers": ["A"], "negative_questions": "x"}])
def test_unsupported_payload_cannot_start_a_source_write(tmp_path, entry):
    p = tmp_path / "faq.json"
    p.write_bytes(encode([entry]))
    with pytest.raises(ValueError):
        faq.import_faq(None, p)


def test_repeated_native_field_is_rejected():
    with pytest.raises(ValueError, match="duplicate"):
        faq.project(b'[{"standard_question":"q","answers":["one"],"answers":["two"]}]')


def test_source_bytes_and_pinned_projection_must_agree():
    raw = encode([{"standard_question": "Q", "answers": ["original"]}])
    doc = {"editor_json": faq.project(raw), "source_id": "s", "source_revision": faq.digest(raw)}
    doc = copy.deepcopy(doc)
    doc["editor_json"]["content"][-1]["content"][0]["text"] = "different"
    def call(method, route):
        assert method == "GET"
        if route.endswith("/versions/1"):
            return doc
        return {"sha256": faq.digest(raw), "content_base64": base64.b64encode(raw).decode()}
    with pytest.raises(ValueError, match="differs"):
        faq.imported_snapshot(call, "d")
