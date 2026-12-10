import base64
from copy import deepcopy
import json

import pytest

from scripts.ingest import tana_exchange as tana


def outline():
    return {"version": tana.FORMAT, "contents": {"workspace": {"children": [
        {"name": "Team", "children": [{"id": "task-id", "uid": "task", "isDone": True,
                                       "nameParts": [{"type": "text", "text": "Plan A &amp; B"}]}]},
        {"isRef": True, "uid": "task"}, {"isRef": True, "id": "task-id"}]}}}


def test_local_identity_parent_state_and_forward_links():
    item = outline()
    item["contents"]["workspace"]["children"].reverse()
    _, editor, _, edges = tana.parse(tana.encode(item))
    parent, leaf = editor["content"][-2:]
    assert leaf["attrs"]["tana_parent"] == parent["attrs"]["block_id"]
    assert leaf["attrs"]["tana"]["isDone"] is True
    assert leaf["content"][0]["text"] == "Plan A & B"
    assert len(edges) == 2 and all(role == "reference" and dst == leaf["attrs"]["block_id"] for _, role, dst in edges)


@pytest.mark.parametrize("bad", [
    {"isRef": True, "uid": "missing"}, {"uid": "task"}, {"tags": [{"uid": "task"}]},
    {"name": "Bad", "isDone": 1}, {"childrenOmitted": 3}, {"nameParts": [{"type": "node", "nodeId": "task-id"}]},
])
def test_unsupported_or_malformed_input_is_refused_before_import(bad):
    native = outline()
    native["contents"]["workspace"]["children"].append(bad)
    with pytest.raises(ValueError):
        tana.parse(tana.encode(native))


def test_export_is_pinned_preserves_native_values_and_refuses_unsafe_edits(tmp_path):
    item = outline()
    raw = tana.encode(item) + b"\n"
    sha = tana.digest(raw)
    _, doc, _, _ = tana.parse(raw)
    changed = deepcopy(doc)
    leaf = changed["content"][2]
    leaf["content"][0]["text"] = "Updated <A> & B"
    v1 = {"source_revision": sha, "source_id": "source", "title": tana.TITLE, "editor_json": doc}

    def get(method, path):
        assert method == "GET"
        if path.endswith("/original"):
            return {"content_base64": base64.b64encode(raw).decode(), "sha256": sha}
        return v1 if path.endswith("/1") else dict(v1, editor_json=changed)

    destination = tmp_path / "edited.tif.json"
    assert tana.export_tif(get, "doc", 2, destination)["changed_blocks"] == [leaf["attrs"]["block_id"]]
    item["contents"]["workspace"]["children"][0]["children"][0]["nameParts"][0]["text"] = "Updated &lt;A&gt; &amp; B"
    assert json.loads(destination.read_bytes()) == item
    with pytest.raises(FileExistsError):
        tana.export_tif(get, "doc", 1, destination)
    original = tmp_path / "original.tif.json"
    tana.export_tif(get, "doc", 1, original)
    assert original.read_bytes() == raw
    leaf["attrs"]["tana"]["isDone"] = 1
    with pytest.raises(ValueError, match="metadata"):
        tana.export_tif(get, "doc", 2, tmp_path / "refused")
    assert not (tmp_path / "refused").exists()


def test_storage_dump_and_duplicate_keys_rejected():
    for raw in (b'{"docs":[]}', b'{"version":3,"version":4}'):
        with pytest.raises(ValueError):
            tana.parse(raw)


@pytest.mark.parametrize("state,accepted", [(False, True), (0, False), (None, False)])
def test_export_writes_only_existing_boolean_completion(tmp_path, state, accepted):
    item = outline()
    raw = tana.encode(item)
    _, baseline, _, _ = tana.parse(raw)
    changed = deepcopy(baseline)
    leaf = changed["content"][2]
    leaf["attrs"]["tana"]["isDone"] = state
    initial = {"source_revision": tana.digest(raw), "source_id": "source",
               "title": tana.TITLE, "editor_json": baseline}

    def get(method, path):
        assert method == "GET"
        if path.endswith("/original"):
            return {"content_base64": base64.b64encode(raw).decode(), "sha256": initial["source_revision"]}
        return initial if path.endswith("/1") else dict(initial, editor_json=changed)

    dest = tmp_path / "returned.tif.json"
    if accepted:
        result = tana.export_tif(get, "doc", 2, dest)
        assert result["changed_blocks"] == [leaf["attrs"]["block_id"]]
        item["contents"]["workspace"]["children"][0]["children"][0]["isDone"] = False
        assert json.loads(dest.read_bytes()) == item
    else:
        with pytest.raises(ValueError, match="metadata"):
            tana.export_tif(get, "doc", 2, dest)
        assert not dest.exists()

    changed["content"][1]["attrs"]["tana"]["isDone"] = True
    with pytest.raises(ValueError, match="metadata"):
        tana.export_tif(get, "doc", 3, tmp_path / "added-checklist")
