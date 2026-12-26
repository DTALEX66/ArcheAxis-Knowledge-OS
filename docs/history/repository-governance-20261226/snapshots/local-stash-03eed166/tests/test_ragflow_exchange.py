from pathlib import Path
import json

import pytest

from scripts.ingest import ragflow_exchange as ragflow


def workflow():
    return {
        "graph": {
            "nodes": [
                {
                    "id": "start",
                    "type": "beginNode",
                    "position": {"x": 12.5, "y": 42},
                    "data": {"name": "Start"},
                },
                {
                    "id": "n",
                    "type": "noteNode",
                    "position": {"x": 0, "y": 1},
                    "data": {"name": "Note", "form": {"text": "Static note"}},
                },
            ],
            "edges": [
                {
                    "id": "e",
                    "source": "start",
                    "target": "n",
                    "sourceHandle": "start",
                    "targetHandle": "end",
                }
            ],
        },
        "components": {
            "start": {"obj": {"component_name": "Begin", "params": {"value": "source-only"}}}
        },
    }


def test_bare_dsl_and_template_keep_native_identifiers_and_decimal_geometry():
    dsl = workflow()
    for source in (dsl, {"title": {"en": "Fixture"}, "dsl": dsl}):
        raw = json.dumps(source).encode()
        _, editor, canvas = ragflow.project(raw)
        meta = editor["attrs"]["ragflow_workflow"]
        assert (
            meta["mode"] == "static" and meta["nodes"][0]["source_position_decimal"]["x"] == "12.5"
        )
        assert meta["edges"] == dsl["graph"]["edges"]
        assert canvas["edges"] == [
            {"id": "e", "fromNode": "start", "toNode": "n", "toEnd": "arrow"}
        ]
        assert [n["text"] for n in canvas["nodes"]] == ["Start (Begin)", "Note\nStatic note"]
        assert b"source-only" not in ragflow.encoded(canvas)


def test_dangling_graph_is_refused_before_any_core_submission(tmp_path):
    graph = workflow()
    graph["graph"]["edges"][0]["target"] = "missing"
    input_file = tmp_path / "workflow.json"
    input_file.write_bytes(json.dumps(graph).encode())

    def no_core(*args):
        raise AssertionError("Core called before validation")

    with pytest.raises(ValueError, match="missing node"):
        ragflow.import_workflow(no_core, input_file)


def test_original_export_checks_the_pinned_source_and_will_not_overwrite(tmp_path):
    raw = json.dumps(workflow()).encode()
    _, editor, _ = ragflow.project(raw)

    def call(method, path, body=None):
        if path.endswith("versions/1"):
            return {"editor_json": editor, "source_id": "s", "source_revision": ragflow.digest(raw)}
        import base64

        return {"content_base64": base64.b64encode(raw).decode(), "sha256": ragflow.digest(raw)}

    dest = tmp_path / "export.json"
    ragflow.export_workflow(call, "doc", "original", dest)
    assert dest.read_bytes() == raw
    with pytest.raises(FileExistsError):
        ragflow.export_workflow(call, "doc", "original", dest)
