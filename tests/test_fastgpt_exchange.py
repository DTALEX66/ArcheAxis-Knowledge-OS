"""Stable column/row identities and interoperability bounds of FastGPT typed CSV."""

import base64
import copy
import csv
import io
import json

import pytest

from scripts.ingest import fastgpt_exchange as dataset


def table(headers, rows):
    stream = io.StringIO(newline="")
    csv.writer(stream).writerows([headers, *rows])
    return stream.getvalue().encode("utf-8-sig")


def test_two_index_columns_and_typed_metadata_follow_native_column_order():
    meta = {"year": 2026, "verified": False, "tags": ["guide", "sample"]}
    raw = table(["index", "a", "metadata", "q", "index"], [["  one  ", "a", json.dumps(meta), "q", "two"]])
    _, _, _, rows = dataset.parse(raw)
    assert rows == [{"q": "q", "a": "a", "indexes": ["one", "two"], "metadata": meta}]
    assert type(rows[0]["metadata"]["year"]) is int and rows[0]["metadata"]["verified"] is False


@pytest.mark.parametrize("headers,values", [(["q", "a", "a"], ["q", "x", "y"]),
    (["q", "indexes", "a"], ["q", "i", "x"]), (["q", "a", "extra"], ["q", "a", "x"]),
    (["q", "a", "metadata"], ["q", "a", "[]"]), (["q", "a", "metadata"], ["q", "a", '{"k":1,"k":2}']),
    (["q", "a", "metadata"], ["q", "a", '{"n":9007199254740993}']), (["q", "a"], ["", ""])])
def test_unsupported_table_rejected_before_writes(tmp_path, headers, values):
    f = tmp_path / "in.csv"
    f.write_bytes(table(headers, [values]))
    with pytest.raises(ValueError):
        dataset.import_dataset(None, f)


@pytest.mark.parametrize("change", ["metadata", "answer", "reference", "notes", "row_count"])
def test_selected_version_only_changes_custom_index_or_metadata(change):
    raw = table(["q", "a", "index", "metadata"], [["Q", "A", "alias", '{"year":2026}']])
    headers, _, rows, data = dataset.parse(raw)
    ref = {"kind": "document", "document_id": "body", "version": 1}
    common = {"version": 1, "source_id": "src", "source_revision": dataset.digest(raw)}
    body = {**common, "document_id": "body", "editor_json": dataset.row_editor(data)}
    col = {**common, "document_id": "col", "title": "Dataset", "editor_json": dataset.collection_editor(headers, rows, ref)}
    newer = {**copy.deepcopy(col), "version": 2}
    definition = newer["editor_json"]["attrs"]["archeaxis_collection"]
    row = definition["records"][0]
    if change == "metadata":
        row["values"]["column-2"] = "changed"
        row["values"]["column-3"] = '{"year":2026,"checked":true}'
    elif change == "answer":
        row["values"]["column-1"] = "different answer"
    elif change == "reference":
        row["reference"]["version"] = 2
    elif change == "notes":
        newer["editor_json"]["attrs"]["extra"] = "edited"
    else:
        definition["records"].clear()
    documents = {"/api/v1/documents/col/versions/1": col, "/api/v1/documents/col/versions/2": newer,
                 "/api/v1/documents/body/versions/1": body, "/api/v1/sources/src/original": {
                     "sha256": common["source_revision"], "content_base64": base64.b64encode(raw).decode()}}
    def read(method, path):
        assert method == "GET"
        return documents[path]
    if change == "metadata":
        _, selected, output = dataset.selected_dataset(read, "col", 2)
        assert selected == [{"q": "Q", "a": "A", "indexes": ["changed"], "metadata": {"year": 2026, "checked": True}}]
        assert output.startswith(b'\xef\xbb\xbf') and output.endswith(b'\r\n')
        assert dataset.selected_dataset(read, "col", 1)[2] == raw
    else:
        with pytest.raises(ValueError):
            dataset.selected_dataset(read, "col", 2)
