"""Regressions for Roam JSON identity, native references and bounded writeback."""

import base64
from copy import deepcopy
import json

import pytest

from scripts.ingest import roam_exchange as exchange


def graph():
    return [
        {"title": "First", "uid": "page-a", "children": [
            {"uid": "block-a", "string": "Literal block", "edit-time": 55, "children": [
                {"uid": "block-b", "string": "((block-c))", "refs": [{"uid": "block-c"}, {"uid": "missing"}],
                 ":block/refs": [{":block/uid": "missing"}, {":block/uid": "block-c"}]},
            ]},
        ]},
        {"title": "Second", "uid": "page-b", "children": [
            {"uid": "block-c", "string": "Target"},
            {"uid": "block-d", "string": "((block-a))"},
        ]},
    ]


def test_outline_and_native_uid_resolution_shapes():
    pages, blocks, targets, refs = exchange.parse_graph(exchange.encode(graph()))
    assert targets["page-b"] == ("page-b", None)
    assert targets["block-c"] == ("page-b", "block-c")
    assert refs == [("block-b", ["block-c", "missing"])]
    editor = exchange.editor_for(pages[0], blocks["page-a"], "sha")
    assert editor["content"][1]["attrs"]["roam_parent_uid"] == "block-a"
    assert editor["content"][1]["attrs"]["roam_depth"] == 1
    assert editor["content"][0]["attrs"]["roam"]["edit-time"] == 55


def test_duplicate_uid_or_disagreeing_native_reference_arrays_refused():
    native = graph()
    native[1]["children"][0]["uid"] = "block-a"
    with pytest.raises(ValueError, match="duplicate Roam UID"):
        exchange.parse_graph(exchange.encode(native))
    native = graph()
    native[0]["children"][0]["children"][0]["refs"] = [{"uid": "invented"}]
    with pytest.raises(ValueError, match="native reference arrays disagree"):
        exchange.parse_graph(exchange.encode(native))


def test_version_export_only_patches_eligible_native_strings(tmp_path):
    native = graph()
    raw = exchange.encode(native)
    pages, blocks, _, _ = exchange.parse_graph(raw)
    sha256 = exchange.digest(raw)
    baseline = exchange.editor_for(pages[0], blocks["page-a"], sha256)
    patch = deepcopy(baseline)
    patch["content"][0]["content"][0]["text"] = "New plain text"
    original = {"title": "First", "source_id": "src", "source_revision": sha256, "editor_json": baseline}
    updated = {**original, "editor_json": patch}

    def call(method, route):
        assert method == "GET"
        if route.endswith("/original"):
            return {"sha256": sha256, "content_base64": base64.b64encode(raw).decode()}
        return original if route.endswith("/1") else updated

    out = tmp_path / "copy.json"
    result = exchange.export_graph(call, "page", 2, out)
    native[0]["children"][0]["string"] = "New plain text"
    assert result["changed_block_uids"] == ["block-a"]
    assert json.loads(out.read_bytes()) == native
    initial = tmp_path / "unedited.json"
    assert not exchange.export_graph(call, "page", 1, initial)["changed_block_uids"]
    assert initial.read_bytes() == raw
    with pytest.raises(FileExistsError):
        exchange.export_graph(call, "page", 2, initial)
    assert initial.read_bytes() == raw


@pytest.mark.parametrize("index,new_text,error", [
    (0, "See [[link]]", "plain single-line"),
    (0, "Status:: done", "plain single-line"),
    (1, "Replacing a native reference with prose", "without native references"),
])
def test_export_refuses_relation_or_markup_changes(index, new_text, error):
    pages, blocks, _, _ = exchange.parse_graph(exchange.encode(graph()))
    old = exchange.editor_for(pages[0], blocks["page-a"], "sha")
    new = deepcopy(old)
    new["content"][index]["content"][0]["text"] = new_text
    with pytest.raises(ValueError, match=error):
        exchange.edited_payload(new, old, blocks["page-a"])
