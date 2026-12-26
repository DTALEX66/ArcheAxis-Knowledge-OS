"""Regression coverage for the simplified-Chinese MaxKB CSV profile."""

import base64
import copy

import pytest

from scripts.ingest import maxkb_exchange as exchange


CSV = '问题（选填）,分段标题,分段内容\r\n"Q1\r\nQ2",标题,"A\r\nB"\r\n,无问题,答案\r\n'.encode()


def test_native_header_order_multiline_answer_and_question_links():
    _, _, columns, blocks, records = exchange.parse(CSV)
    assert columns == {"title": 1, "answer": 2, "questions": 0}
    assert [r["values"]["question"] for r in records] == ["Q1", "Q2"]
    assert all(r["answer_block"] == "answer-1" for r in records)
    assert blocks[0]["content"][0]["text"] == "A\nB"
    assert blocks[1]["attrs"]["maxkb_title"] == "无问题"


@pytest.mark.parametrize("value", ["标题,答案,问题\na,b,c", "分段标题,分段内容,问题\na,,q",
                                   "分段标题,分段内容,问题\na,b," + "q" * 256])
def test_irreducible_inputs_stop_before_source_write(value, tmp_path):
    path = tmp_path / "sample.csv"
    path.write_bytes(value.encode())
    with pytest.raises(ValueError):
        exchange.import_qa(None, path)


@pytest.mark.parametrize("mutation", ["format", "reorder", "title", "root", "wrong_pin"])
def test_selected_export_rejects_lossy_changes_without_creating_output(mutation, tmp_path):
    checksum = exchange.digest(CSV)
    _, _, _, blocks, _ = exchange.parse(CSV)
    base = {"document_id": "answers", "source_id": "src", "source_revision": checksum, "version": 1,
            "title": "imported", "editor_json": {"type": "doc", "attrs": {"maxkb_qa_answers": exchange.SCHEMA},
                                                "content": blocks}}
    edited = {**copy.deepcopy(base), "version": 2}
    ref = {"kind": "document", "document_id": "answers", "version": 1}
    if mutation == "format":
        edited["editor_json"]["content"][0]["content"][0]["marks"] = [{"type": "bold"}]
    elif mutation == "reorder":
        edited["editor_json"]["content"].reverse()
    elif mutation == "title":
        edited["title"] = "renamed"
    elif mutation == "root":
        edited["editor_json"]["attrs"]["extra"] = True
    else:
        ref["version"] = 2
    col = {"source_id": "src", "source_revision": checksum, "editor_json": {"attrs": {
        "maxkb_qa": {"schema": exchange.SCHEMA, "answers": ref}}}}
    responses = {"/api/v1/documents/col/versions/1": col, "/api/v1/documents/answers/versions/1": base,
                 "/api/v1/documents/answers/versions/2": edited,
                 "/api/v1/sources/src/original": {"sha256": checksum, "content_base64": base64.b64encode(CSV).decode()}}
    dest = tmp_path / "return.csv"
    with pytest.raises(ValueError):
        exchange.export_qa(lambda m, path: responses[path], "col", dest, 2)
    assert not dest.exists()
