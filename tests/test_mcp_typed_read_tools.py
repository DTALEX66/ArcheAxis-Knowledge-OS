"""B09: the two typed read-only MCP tools and the strict boundary around them.

``archeaxis_capability`` reads one capability record and ``archeaxis_extension`` reads one typed
worker extension manifest. Both address exactly one Core registry object by a bounded identifier;
neither accepts a path, URL, pattern or arbitrary command. Those rules hold in the surface itself,
before any HTTP request is made, so they can be tested without the MCP SDK. The real Core readback
(and the limits of the local environment, which has no MCP SDK) is recorded by
``scripts/probes/r11_mcp_typed_read_probe.py``.
"""

from __future__ import annotations

import asyncio
import importlib.util
from pathlib import Path
import runpy

import pytest

REPO = Path(__file__).resolve().parents[1]
MODULE = REPO / "shared" / "mcp_surface.py"


def _load():
    spec = importlib.util.spec_from_file_location("mcp_surface_typed_read", MODULE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


surface = _load()


class FakePort:
    """Records the exact port call the surface made; never touches a Core."""

    def __init__(self, responses: dict[str, tuple[int, object]] | None = None) -> None:
        self.calls: list[tuple[str, dict]] = []
        self.responses = responses or {}

    def _answer(self, name: str, **kwargs):
        self.calls.append((name, kwargs))
        return self.responses.get(name, (200, {"ok": True}))

    def capability(self, capability: str):
        return self._answer("capability", capability=capability)

    def extension(self, extension_id: str):
        return self._answer("extension", extension_id=extension_id)

    def search(self, query: str, active_only: bool):
        return self._answer("search", query=query, active_only=active_only)

    def qualification(self, knowledge_id: str):
        return self._answer("qualification", knowledge_id=knowledge_id)

    def record_task(self, body: dict):
        return self._answer("record_task", body=body)

    def task_receipt(self, task_id: str):
        return self._answer("task_receipt", task_id=task_id)


def test_the_two_typed_read_tools_have_exact_closed_argument_schemas():
    expected = {
        surface.CAPABILITY: ("capability", "pdf.extract"),
        surface.EXTENSION: ("extension_id", "worker.pdf.extract"),
    }
    specs = {tool["name"]: tool for tool in surface.tool_specs()}
    for name, (argument, example) in expected.items():
        assert name in specs, name
        schema = specs[name]["inputSchema"]
        assert schema["type"] == "object"
        assert schema["required"] == [argument], name
        assert set(schema["properties"]) == {argument}, name
        assert schema["properties"][argument]["type"] == "string"
        assert example in schema["properties"][argument]["description"]
        assert schema["additionalProperties"] is False, name


def test_a_capability_read_maps_to_one_core_get_and_keeps_the_note_honest():
    port = FakePort()
    outcome = surface.dispatch(surface.CAPABILITY, {"capability": "pdf.extract"}, port)
    assert port.calls == [("capability", {"capability": "pdf.extract"})]
    assert outcome["tool"] == surface.CAPABILITY
    assert outcome["request"] == {"method": "GET", "capability": "pdf.extract"}
    assert outcome["status"] == 200
    assert outcome["result"] == {"ok": True}
    note = outcome["note"]
    assert "handshake" in note
    assert "not a task run" in note
    assert "no worker output is claimed" in note


def test_an_extension_read_maps_to_one_core_get_and_keeps_the_note_honest():
    port = FakePort()
    outcome = surface.dispatch(
        surface.EXTENSION, {"extension_id": "worker.pdf.extract"}, port
    )
    assert port.calls == [("extension", {"extension_id": "worker.pdf.extract"})]
    assert outcome["tool"] == surface.EXTENSION
    assert outcome["request"] == {"method": "GET", "extension_id": "worker.pdf.extract"}
    assert outcome["status"] == 200
    assert outcome["result"] == {"ok": True}
    note = outcome["note"]
    assert "read-only registration fact" in note
    assert "grants no execution" in note
    assert "proves no worker ran" in note


@pytest.mark.parametrize("name", [surface.CAPABILITY, surface.EXTENSION])
def test_an_unknown_field_is_refused_beyond_the_typed_schema(name):
    argument = "capability" if name == surface.CAPABILITY else "extension_id"
    value = "pdf.extract" if name == surface.CAPABILITY else "worker.pdf.extract"
    port = FakePort()
    for stray in ("path", "url", "sql", "command", "limit", "extra"):
        with pytest.raises(surface.ToolError) as refusal:
            surface.dispatch(name, {argument: value, stray: "x"}, port)
        assert stray in str(refusal.value)
    assert port.calls == [], "a refused call must not reach the Core"


@pytest.mark.parametrize(
    "bad",
    [
        "",
        "   ",
        "pdf extract",
        "PDF.extract",
        "../admin",
        "worker..x",
        "pdf/extract",
        "worker.pdf.extract/../../etc",
        ".pdf",
        "pdf.",
        "-pdf",
        "pdf;rm -rf",
        "pdf\\extract",
        "https://example.invalid/x",
        "a" * 97,
        None,
        5,
    ],
)
def test_identifiers_are_bounded_before_any_core_call(bad):
    port = FakePort()
    with pytest.raises(surface.ToolError) as refusal:
        surface.dispatch(surface.CAPABILITY, {"capability": bad}, port)
    assert "capability" in str(refusal.value)
    with pytest.raises(surface.ToolError) as refusal:
        surface.dispatch(surface.EXTENSION, {"extension_id": bad}, port)
    assert "extension_id" in str(refusal.value)
    assert port.calls == []


@pytest.mark.parametrize(
    "missing",
    [{}, {"capability": None}, {"extension_id": None}, {"capability": 0}, {"extension_id": []}],
)
def test_missing_or_non_string_arguments_are_refused(missing):
    port = FakePort()
    name = surface.EXTENSION if "extension_id" in missing else surface.CAPABILITY
    with pytest.raises(surface.ToolError):
        surface.dispatch(name, missing, port)
    assert port.calls == []


def test_valid_identifier_shapes_are_accepted():
    port = FakePort()
    for capability in ("pdf.extract", "course.openmaic.outline-model", "text.extract", "media.transcribe"):
        outcome = surface.dispatch(surface.CAPABILITY, {"capability": capability}, port)
        assert outcome["status"] == 200
    for extension_id in ("worker.pdf.extract", "worker.course.openmaic.outline-model"):
        outcome = surface.dispatch(surface.EXTENSION, {"extension_id": extension_id}, port)
        assert outcome["status"] == 200
    assert [call[0] for call in port.calls] == [
        "capability", "capability", "capability", "capability", "extension", "extension",
    ]


def test_a_core_refusal_status_and_body_are_preserved_not_rewritten():
    port = FakePort(
        {
            "capability": (404, "no capability is registered as pdf.ghost"),
            "extension": (409, {"code": "EXTENSION_NOT_ADMITTED", "admission_code": "EXT_DUPLICATE"}),
        }
    )
    capability = surface.dispatch(surface.CAPABILITY, {"capability": "pdf.ghost"}, port)
    assert capability["status"] == 404
    assert capability["result"] == "no capability is registered as pdf.ghost"
    extension = surface.dispatch(
        surface.EXTENSION, {"extension_id": "worker.pdf.extract"}, port
    )
    assert extension["status"] == 409
    assert extension["result"]["code"] == "EXTENSION_NOT_ADMITTED"
    assert extension["result"]["admission_code"] == "EXT_DUPLICATE"


def test_unknown_tool_still_names_the_typed_read_tools_as_available():
    port = FakePort()
    with pytest.raises(surface.ToolError) as refusal:
        surface.dispatch("archeaxis_write_file", {}, port)
    assert "unknown tool" in str(refusal.value)
    assert surface.CAPABILITY in str(refusal.value)
    assert surface.EXTENSION in str(refusal.value)
    assert port.calls == []


def test_read_only_server_mode_exposes_both_typed_reads_and_refuses_only_task_writes():
    class FakeServer:
        def __init__(self, name):
            self.name = name

        def list_tools(self):
            def register(function):
                self.list = function
                return function
            return register

        def call_tool(self):
            def register(function):
                self.call = function
                return function
            return register

    build = runpy.run_path(str(REPO / "scripts/mcp/archeaxis_mcp_server.py"))["build_server"]
    sdk = (FakeServer, None, dict, dict, dict)
    port = FakePort()

    async def check():
        read_only = build(port, sdk, read_only=True)
        names = [tool["name"] for tool in await read_only.list()]
        assert names == [
            surface.SEARCH,
            surface.QUALIFICATION,
            surface.TASK_RECEIPT,
            surface.CAPABILITY,
            surface.EXTENSION,
        ]
        assert surface.RECORD_TASK not in names
        denied = await read_only.call(
            surface.RECORD_TASK,
            {"task_id": "t1", "conditions": "c", "model_version": "m", "scope": "s", "outcome": "unmeasured"},
        )
        assert denied["isError"] is True
        assert port.calls == []
        read = await read_only.call(surface.EXTENSION, {"extension_id": "worker.pdf.extract"})
        assert read["isError"] is False
        cap = await read_only.call(surface.CAPABILITY, {"capability": "pdf.extract"})
        assert cap["isError"] is False
        assert [call[0] for call in port.calls] == ["extension", "capability"]

    asyncio.run(check())


def test_typed_read_tools_do_not_claim_execution_or_human_review_power():
    specs = {tool["name"]: tool for tool in surface.tool_specs()}
    for name in (surface.CAPABILITY, surface.EXTENSION):
        assert surface.human_only_reach(name) is None
        description = specs[name]["description"].lower()
        assert "accuracy" not in description
        assert "read-only" in description
        for action in surface.HUMAN_ONLY_ACTIONS:
            verb = action[:-2] if action.endswith("ed") else action
            for offer in (f"{verb} the", f"{verb} a", f"{verb} any", f"{verb} its"):
                assert offer not in description, f"{name} offers {offer!r}"
