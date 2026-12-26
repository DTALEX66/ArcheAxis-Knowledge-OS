from base64 import b64encode
from copy import deepcopy
import json

import pytest

from scripts.ingest import capacities_exchange as exchange


def test_selected_rich_text_property_preserves_style_and_other_object_fields():
    token = {"type": "TextToken", "text": "Original", "style": {"bold": True}}
    prop = {"type": "richText", "richText": {"value": [token]}}
    obj = {"id": "object", "structureId": "structure", "collections": ["collection"],
           "properties": {"title": {"type": "title", "title": {"value": "Title"}}, "description": prop},
           "blocks": {"notes": [{"id": "note", "type": "TextBlock",
                                "tokens": [{"type": "TextToken", "text": "Note", "style": {}}]}]}}
    raw = exchange.encode(obj)
    _, (title, editor, _) = exchange.parse(raw)
    identity = {"title": title, "document_id": "doc", "source_id": "source", "source_revision": exchange.digest(raw)}
    revised = deepcopy(editor)
    revised["content"][0]["content"][1]["text"] = "Saved description"

    def call(method, route):
        assert method == "GET"
        if route.endswith("/original"):
            return {"content_base64": b64encode(raw).decode(), "sha256": identity["source_revision"]}
        return {**identity, "editor_json": editor if route.endswith("/1") else revised}

    assert exchange.export_object(call, "doc", 1) == raw
    token["text"] = "Saved description"
    assert json.loads(exchange.export_object(call, "doc", 2)) == obj
    revised["content"][0]["content"][1]["marks"] = []
    with pytest.raises(ValueError, match="outside"):
        exchange.export_object(call, "doc", 2)
    revised["content"][0]["content"][1]["marks"] = [{"type": "bold"}]
    revised["attrs"]["capacities_object"]["collection_ids"] = []
    with pytest.raises(ValueError, match="metadata"):
        exchange.export_object(call, "doc", 2)
