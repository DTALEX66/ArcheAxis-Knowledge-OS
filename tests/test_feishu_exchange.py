import base64
from copy import deepcopy
import json

import pytest

from scripts.ingest.feishu_exchange import build_block_update, export_update, project
from scripts.ingest.obsidian_vault import digest


def test_update_uses_the_selected_version_and_keeps_original_elements(tmp_path):
    elements = [
        {"text_run": {"content": "A link", "text_element_style": {
            "link": {"url": "https%3A%2F%2Fexample.org%2Fa"}, "text_color": 2,
        }}},
        {"text_run": {"content": " unchanged", "text_element_style": {"bold": True}}},
    ]
    source = {"code": 0, "data": {"has_more": False, "items": [
        {"block_id": "page", "parent_id": "", "block_type": 1, "children": ["text"], "page": {}},
        {"block_id": "text", "parent_id": "page", "block_type": 2, "text": {"elements": elements}},
    ]}}
    raw = json.dumps(source).encode()
    title, editor, _ = project(raw)
    first = {"title": title, "source_id": "source", "source_revision": digest(raw), "editor_json": editor}
    chosen = deepcopy(first)
    chosen["editor_json"]["content"][1]["content"][0]["text"] = "Reviewed link"
    queried = []

    def call(method, route):
        assert method == "GET"
        queried.append(route)
        if route.endswith("/versions/1"):
            return first
        if route.endswith("/versions/2"):
            return chosen
        assert route == "/api/v1/sources/source/original"
        return {"content_base64": base64.b64encode(raw).decode(), "sha256": digest(raw)}

    output = tmp_path / "update.json"
    receipt = export_update(call, "doc-1", 2, 17, output)
    update = json.loads(output.read_bytes())
    assert receipt["sha256"] == digest(output.read_bytes())
    assert update["aaos_version"] == 2
    request = update["request"]
    assert request["method"] == "PATCH"
    assert request["path"] == "/open-apis/docx/v1/documents/page/blocks/text"
    assert request["query"] == {"document_revision_id": 17}
    expected = deepcopy(elements)
    expected[0]["text_run"]["content"] = "Reviewed link"
    assert request["body"] == {"update_text_elements": {"elements": expected}}
    assert queried == ["/api/v1/documents/doc-1/versions/1", "/api/v1/documents/doc-1/versions/2",
                       "/api/v1/sources/source/original"]

    changed_style = deepcopy(chosen["editor_json"])
    changed_style["content"][1]["content"][0]["marks"][0]["attrs"]["href"] = "https://example.org/b"
    with pytest.raises(ValueError, match="only change the contents"):
        build_block_update(raw, editor, changed_style)


def test_update_requires_a_complete_source_tree():
    raw = b'{"code":0,"data":{"has_more":true,"page_token":"next","items":[]}}'
    _, editor, _ = project(raw)
    with pytest.raises(ValueError, match="complete Feishu block response"):
        build_block_update(raw, editor, editor)
