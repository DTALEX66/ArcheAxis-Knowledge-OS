"""The published route inventory and the router must not drift apart.

A UI calls the pairs docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md lists. If the
router stops serving one, the UI gets a 404 it cannot tell from a missing object; if the router
gains one, that surface has been reviewed by nobody. Both directions are checked here, from the
source rather than from either list.

Writing this test found a defect in the check itself worth recording: a first version matched
`.route(` with a single-line regex and reported two routes as unserved that are in fact
mounted, because several `.route(` calls in this repository span lines. The matcher now walks
balanced parentheses, and it separates unconditional mounts from conditional ones, because the
contract makes a claim about each: the inventory rows are the production surface, and
`/jobs/{id}/receipts` is deliberately absent from it.
"""

from __future__ import annotations

import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
CONTRACT = REPO / "docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md"
API_SRC = REPO / "crates/archeaxis-api/src"
OPENAPI = REPO / "packages/contracts/v1/openapi-outline.yaml"
NATIVE_PROBE_SOURCE = API_SRC / "runtime/native_probe.rs"

# Mounted only under a condition, or deliberately excluded from the production surface. Each
# entry says why, so removing the condition without revisiting this list fails the test.
KNOWN_CONDITIONAL = {
    ("POST", "/api/v1/jobs/:p/receipts"): (
        "mounted only when the router is built with manual_receipts=true, which the shipped "
        "binary never does; contract §6 documents it as absent and not to be called"
    ),
}


def normalise(path: str) -> str:
    path = path.strip().strip("`")
    path = re.sub(r"\{[^}]+\}", ":p", path)
    return re.sub(r":[A-Za-z_][A-Za-z0-9_]*", ":p", path)


def balanced_call(text: str, open_index: int) -> str:
    depth = 0
    for index in range(open_index, len(text)):
        if text[index] == "(":
            depth += 1
        elif text[index] == ")":
            depth -= 1
            if depth == 0:
                return text[open_index + 1 : index]
    return text[open_index + 1 :]


def native_probe_routes() -> tuple[set, int]:
    """The separate, macOS-only runtime mount is not an unconditional UI surface."""
    runtime = (API_SRC / "runtime/mod.rs").read_text(encoding="utf-8")
    assert len(re.findall(r'(?m)^#\[cfg\(target_os = "macos"\)\]\s*\nmod native_probe;', runtime)) == 1
    assert len(re.findall(r'(?m)^\s*#\[cfg\(target_os = "macos"\)\]\s*\n\s*let router = native_probe::mount\(router\);', runtime)) == 1
    assert runtime.count("native_probe::mount(") == 1
    builder = runtime[runtime.index("pub fn router_with_semantic_classifier("):runtime.index(".merge(projections)")]
    assert "native_probe::mount(router)" in builder
    source = NATIVE_PROBE_SOURCE.read_text(encoding="utf-8")
    entries = []
    mounts = list(re.finditer(r"\.route\s*\(", source))
    for match in mounts:
        args = balanced_call(source, match.end() - 1)
        path = re.search(r'"([^"]+)"', args)
        assert path and path.group(1).startswith("/api/v1/native-host/model-probe/")
        entries.extend((method.upper(), normalise(path.group(1)))
                       for method in re.findall(r"\b(get|post|put|patch|delete)\s*\(", args))
    assert entries and len(entries) == len(set(entries)), "duplicate private native mount"
    return set(entries), len(mounts)


def documented_native_routes() -> set:
    """N-numbered rows are private compiled-target inventory, never common UI routes."""
    entries = []
    for line in CONTRACT.read_text(encoding="utf-8").splitlines():
        match = re.match(r"\|\s*N\d+\s*\|\s*`([A-Z]+)\s+([^`]+)`\s*\|", line)
        if match:
            entries.append((match.group(1), normalise(match.group(2))))
    assert entries and len(entries) == len(set(entries)), "duplicate private inventory row"
    return set(entries)


def served_routes() -> tuple[set, set]:
    """(unconditional, conditional) sets of (method, normalised path)."""
    unconditional: set = set()
    conditional: set = set()
    for source in sorted(API_SRC.rglob("*.rs")):
        if source == NATIVE_PROBE_SOURCE:
            # Count and check this cfg-gated builder separately, not as all-platform routes.
            native_probe_routes()
            continue
        text = source.read_text(encoding="utf-8", errors="replace")
        for match in re.finditer(r"\.route\s*\(", text):
            args = balanced_call(text, match.end() - 1)
            path_match = re.search(r'"([^"]+)"', args)
            if not path_match:
                continue
            methods = {
                name.upper()
                for name in re.findall(r"\b(get|post|put|patch|delete)\s*\(", args)
            }
            line_start = text.rfind("\n", 0, match.start()) + 1
            prefix = text[:line_start]
            under_condition = bool(
                re.search(r"(if\s+[^\n{]*\{\s*\n\s*$|\bmatch\b[^\n{]*\{\s*\n\s*$)", prefix)
            )
            for method in methods:
                entry = (method, normalise(path_match.group(1)))
                (conditional if under_condition else unconditional).add(entry)
    return unconditional, conditional


def documented_routes() -> set:
    documented: set = set()
    for line in CONTRACT.read_text(encoding="utf-8").splitlines():
        match = re.match(r"\|\s*(?:\d+|R\d+)\s*\|\s*`([A-Z]+)\s+([^`]+)`\s*\|", line)
        if match:
            path = match.group(2).split("?")[0].strip()
            documented.add((match.group(1), normalise(path)))
    return documented


def test_every_documented_route_is_served():
    unconditional, conditional = served_routes()
    documented = documented_routes()
    assert documented, "the inventory parsed as empty; the table format changed"
    unserved = sorted(documented - unconditional - set(KNOWN_CONDITIONAL))
    assert not unserved, (
        "the contract documents routes the router does not serve unconditionally, so a UI "
        f"following it would get an unexplainable 404: {unserved}")


def test_every_served_route_is_documented():
    unconditional, _conditional = served_routes()
    documented = documented_routes()
    undocumented = sorted(unconditional - documented)
    assert not undocumented, (
        f"the router serves routes the contract does not document: {undocumented}")


def test_the_conditional_exceptions_are_still_conditional():
    """A route that became unconditional must leave this list, or the note goes stale."""
    unconditional, conditional = served_routes()
    for entry, reason in KNOWN_CONDITIONAL.items():
        assert entry in conditional, f"{entry} is no longer a conditional mount ({reason})"
        assert entry not in unconditional, f"{entry} is now served unconditionally"
    assert reason  # the reason is part of the record, not decoration


def test_private_native_inventory_matches_only_the_macos_runtime_builder():
    common, conditional = served_routes()
    native, mounts = native_probe_routes()
    assert native == documented_native_routes()
    assert native == {("POST", f"/api/v1/native-host/model-probe/{phase}")
                      for phase in ("begin", "check", "status", "finish")}
    assert len(native) == mounts
    assert not native & (common | conditional | documented_routes())
    # These implementation-only routes are deliberately not reference UI operations.
    import yaml
    outline = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    assert not {path for _, path in native} & set(outline["paths"])
    assert "macOS-only private native-host" in outline["info"]["description"]


def test_the_inventory_is_the_size_the_contract_claims():
    """The heading, route table and unconditional source surface share one derived count."""
    unconditional, _conditional = served_routes()
    production = unconditional - set(KNOWN_CONDITIONAL)
    contract = CONTRACT.read_text(encoding="utf-8")
    heading = re.search(r"## 3\. Route inventory \((\d+) pairs", contract)
    assert heading, "§3's route-pair count is missing"
    assert len(documented_routes()) == len(production)
    assert int(heading.group(1)) == len(production)
    native, _ = native_probe_routes()
    private_count = re.search(r"macOS-private pairs: (\d+); all-platform source union: (\d+)", contract)
    assert private_count and tuple(map(int, private_count.groups())) == (len(native), len(production | native))


def test_handoff_reads_openapi_bind_strict_context_and_exact_response_schemas():
    """New local-human read mounts must expose their actual bounded DTO, not a generic POST."""
    import copy
    import json
    import yaml
    from jsonschema import Draft202012Validator
    from referencing import Registry, Resource

    outline = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    base_path = REPO / "packages/contracts/v2/project-handoff.schema.json"
    base = json.loads(base_path.read_text(encoding="utf-8"))
    registry = Registry().with_resource(base_path.as_uri(), Resource.from_contents(base))
    cases = json.loads(base_path.with_name("project-handoff.cases.json").read_text(encoding="utf-8"))
    context = next(case["value"] for case in cases if case["name"] == "valid_context")
    non_context = [case["value"] for case in cases if case["schema_valid"] and case["value"]["payload"]["kind"] != "context"]
    assert non_context, "positive non-context fixtures are required to check the endpoint restriction"
    unconditional, _ = served_routes()
    for kind in ("preview", "snapshot"):
        path = f"/api/v1/project-handoff/{kind}"
        assert ("POST", path) in unconditional
        assert ("POST", path) in documented_routes()
        item = outline["paths"][path]
        assert set(item) == {"post"}
        operation = item["post"]
        assert operation["x-allowed-actor"] == "human"
        assert operation["x-max-request-bytes"] == 65536
        request = operation["requestBody"]["content"]["application/json"]["schema"]
        assert request["allOf"][0] == {"$ref": "../v2/project-handoff.schema.json"}
        validation_schema = copy.deepcopy(request)
        validation_schema["allOf"][0]["$ref"] = base_path.as_uri()
        validator = Draft202012Validator(validation_schema, registry=registry)
        assert validator.is_valid(context)
        for value in non_context:
            assert not validator.is_valid(value), value["payload"]["kind"]
        malformed = copy.deepcopy(context)
        malformed["unregistered"] = "must reject"
        assert not validator.is_valid(malformed)
        response = operation["responses"]["200"]["content"]["application/json"]["schema"]
        assert response == {"$ref": f"../v2/project-handoff-{kind}.schema.json"}
        schema = json.loads(base_path.with_name(f"project-handoff-{kind}.schema.json").read_text(encoding="utf-8"))
        Draft202012Validator.check_schema(schema)
        assert schema["properties"]["grants_execution"] == {"const": False}
        assert schema["properties"]["grants_knowledge_acceptance"] == {"const": False}
        assert {"400", "401", "403", "409", "413", "503"} <= set(operation["responses"])
        assert ("404" in operation["responses"]) == (kind == "snapshot")


def test_external_context_openapi_matches_strict_offline_http_contract():
    """The two new routes document the handler DTOs, bounds, actor and existing response."""
    import yaml

    outline = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    status_path = "/api/v1/machine/external-context/status"
    import_path = "/api/v1/machine/external-context/candidates"
    unconditional, _ = served_routes()
    assert ("GET", status_path) in unconditional
    assert ("POST", import_path) in unconditional
    status = outline["paths"][status_path]["get"]
    status_schema = status["responses"]["200"]["content"]["application/json"]["schema"]
    assert status_schema["additionalProperties"] is False
    assert status_schema["properties"]["fetch_status"] == {"const": "NOT_CONNECTED"}
    assert status_schema["properties"]["provider_id"]["type"] == "null"
    for name in ("raw_context_capture", "network_fetch", "automatic_recall"):
        assert status_schema["properties"][name] == {"const": False}

    operation = outline["paths"][import_path]["post"]
    assert operation["x-allowed-actor"] == "human"
    assert operation["x-max-request-bytes"] == 65536
    request = operation["requestBody"]["content"]["application/json"]["schema"]
    assert request["additionalProperties"] is False
    assert request["properties"]["material_authorized"] == {"const": True}
    assert request["properties"]["redaction_confirmed"] == {"const": True}
    candidate = request["properties"]["candidate"]
    assert candidate["additionalProperties"] is False
    assert candidate["properties"]["failed_attempts"]["maxItems"] == 16
    assert candidate["properties"]["evidence_refs"]["maxItems"] == 32
    verification = candidate["properties"]["verification"]
    assert verification["additionalProperties"] is False
    assert verification["required"] == ["status"]
    assert verification["properties"]["exit_code"]["minimum"] == -2147483648
    assert verification["properties"]["exit_code"]["maximum"] == 2147483647
    assert candidate["properties"]["title"]["x-max-utf8-bytes"] == 4096
    assert candidate["properties"]["source"]["properties"]["auth_scope"] == {"const": "knowledge_candidate:import"}
    assert candidate["properties"]["source"]["properties"]["fetch_status"] == {"const": "AVAILABLE"}
    assert candidate["x-max-serialized-bytes"] == 48000
    assert operation["responses"]["201"]["content"]["application/json"]["schema"] == {
        "$ref": "./core-document.schema.json#/$defs/DocumentDto"
    }
    assert {"400", "401", "403", "413", "422", "500"} <= set(operation["responses"])
    assert "syntax" in operation["responses"]["400"]["description"]
    assert "unknown fields" in operation["responses"]["422"]["description"]


def test_problem_history_openapi_preserves_strict_scope_optional_metadata_and_response():
    """The three human-only routes expose actual Rust Option inputs and one bounded DTO."""
    import copy
    import json
    import yaml
    from jsonschema import Draft202012Validator
    from referencing import Registry, Resource

    outline = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    base_path = REPO / "packages/contracts/v1/core-document.schema.json"
    base = json.loads(base_path.read_text(encoding="utf-8"))
    registry = Registry().with_resource(base_path.as_uri(), Resource.from_contents(base))
    scope = {"workspace_id": "a" * 32, "restore_epoch": "initial"}
    event = {**scope, "log_generation": "b" * 32,
             "operation": "document_get", "code": "unavailable", "reason": "missing"}
    required = {
        "read": {"workspace_id", "restore_epoch"},
        "append": {"workspace_id", "restore_epoch", "log_generation", "operation", "code", "reason"},
        "clear": {"workspace_id", "restore_epoch"},
    }
    unconditional, _ = served_routes()
    documented = documented_routes()
    for action in ("read", "append", "clear"):
        path = f"/api/v1/workspace/operation-failures/{action}"
        assert ("POST", path) in unconditional
        assert ("POST", path) in documented
        item = outline["paths"][path]
        assert set(item) == {"post"}
        operation = item["post"]
        assert operation["x-allowed-actor"] == "human"
        assert operation["x-max-request-bytes"] == 2048
        assert operation["requestBody"]["required"] is True
        request = operation["requestBody"]["content"]["application/json"]["schema"]
        assert request["type"] == "object"
        assert request["additionalProperties"] is False
        assert set(request["required"]) == required[action]
        optional = {"status"} if action == "append" else {"log_generation"} if action == "clear" else set()
        assert set(request["properties"]) == required[action] | optional
        validation_schema = copy.deepcopy(request)
        if action == "append":
            for name, definition in (("operation", "FailureLogOperation"), ("code", "FailureLogCode"), ("reason", "FailureLogReason")):
                assert request["properties"][name] == {"$ref": f"./core-document.schema.json#/$defs/{definition}"}
                validation_schema["properties"][name]["$ref"] = f"{base_path.as_uri()}#/$defs/{definition}"
        validator = Draft202012Validator(validation_schema, registry=registry)
        valid = event if action == "append" else scope
        assert validator.is_valid(valid), action
        for name in required[action]:
            missing = dict(valid)
            del missing[name]
            assert not validator.is_valid(missing), (action, name)
        for field in ("message", "body", "stack", "endpoint", "count", "at"):
            assert not validator.is_valid({**valid, field: "unregistered"}), (action, field)
        assert not validator.is_valid({**valid, "workspace_id": "not-a-workspace"})
        assert not validator.is_valid({**valid, "restore_epoch": "not-an-epoch"})
        assert validator.is_valid({**valid, "restore_epoch": "c" * 32})
        if action == "append":
            for status in (None, 0, 599):
                assert validator.is_valid({**valid, "status": status})
            for status in (-1, 600, "404"):
                assert not validator.is_valid({**valid, "status": status})
            for field in ("operation", "code", "reason", "log_generation"):
                assert not validator.is_valid({**valid, field: "unregistered"}), field
            assert not validator.is_valid({**valid, "log_generation": None})
        elif action == "clear":
            assert validator.is_valid({**valid, "log_generation": None})
            assert validator.is_valid({**valid, "log_generation": "b" * 32})
            assert not validator.is_valid({**valid, "log_generation": "unregistered"})
        response = operation["responses"]["200"]["content"]["application/json"]["schema"]
        assert response == {"$ref": "./core-document.schema.json#/$defs/FailureLogSnapshot"}
        assert {"400", "401", "403", "409", "413", "422", "503"} <= set(operation["responses"])
        assert "syntax" in operation["responses"]["400"]["description"]
        assert "unknown fields" in operation["responses"]["422"]["description"]


def test_personal_resources_bind_human_context_fixed_identity_and_explicit_writes():
    """A new resource route must advertise exactly the human DTO its handler consumes."""
    import json

    import yaml
    from jsonschema import Draft202012Validator

    outline = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    schema_path = OPENAPI.with_name("core-document.schema.json")
    definitions = json.loads(schema_path.read_text(encoding="utf-8"))["$defs"]
    unconditional, _ = served_routes()
    scope = {"workspace_id": "a" * 32, "restore_epoch": "initial"}
    pin = {"kind": "document", "id": "doc-1", "revision": "1:" + "a" * 64}
    query = {**scope, "view": "all", "limit": 100}
    preview = {**scope, "pin": pin}
    write = {**preview, "expected_revision": 0, "action": "favorite_add"}
    validators = {}
    for suffix, request_name, response_name, example in (
        ("query", "Query", "Page", query),
        ("preview", "Preview", "Detail", preview),
        ("organize", "Organize", "Receipt", write),
    ):
        path = f"/api/v1/personal-resources/{suffix}"
        assert ("POST", path) in unconditional
        operation = outline["paths"][path]["post"]
        assert operation.get("security", outline["security"]) == [{"launchToken": []}]
        assert operation["x-allowed-actor"] == "human"
        assert operation["x-max-request-bytes"] == 65536
        assert operation["requestBody"]["required"] is True
        responses = operation["responses"]
        assert {"200", "400", "401", "403", "404", "409", "413", "422", "503"} <= set(responses)
        for node, name in ((operation["requestBody"], request_name), (responses["200"], response_name)):
            reference = f"#/$defs/PersonalResource{name}"
            assert node["content"]["application/json"]["schema"] == {
                "$ref": f"./core-document.schema.json{reference}"
            }
            definition = definitions[f"PersonalResource{name}"]
            Draft202012Validator.check_schema(definition)
            validators[name] = Draft202012Validator({"$defs": definitions, "$ref": reference})
        validator = validators[request_name]
        assert validator.is_valid(example)
        assert not validator.is_valid({**example, "unknown": True})
        for field in scope:
            assert not validator.is_valid({k: v for k, v in example.items() if k != field})

    for invalid in ({"limit": 0}, {"limit": 101}, {"filter": {"library": "other"}}):
        assert not validators["Query"].is_valid({**query, **invalid})
    check_query = validators["Query"].is_valid
    assert check_query({**scope, "view": "collection", "collection": "lab"})
    assert not check_query({**scope, "view": "collection"})
    assert not check_query({**scope, "collection": "lab"})
    assert not check_query({**query, "collection": "lab"})
    pair = {"source_id": "source-a", "source_revision": "a" * 64}
    assert check_query({**query, "filter": pair})
    assert check_query({**query, "filter": {"source_id": "", "source_revision": ""}})
    for key, value in pair.items():
        assert not check_query({**query, "filter": {key: value}})
        assert not check_query({**query, "filter": {**pair, key: ""}})
    for name, sample in (("Preview", preview), ("Organize", write)):
        for field in pin:
            incomplete = {k: v for k, v in pin.items() if k != field}
            assert not validators[name].is_valid({**sample, "pin": incomplete})
    for invalid in ({"action": "collection_add"}, {"expected_revision": -1}, {"name": "extra"}):
        assert not validators["Organize"].is_valid({**write, **invalid})
    save = {**scope, "expected_revision": 0, "action": "view_save", "name": "lab", "filter": {}}
    assert validators["Organize"].is_valid(save)
    assert not validators["Organize"].is_valid({**save, "pin": pin})
    receipt = {**scope, "schema": "archeaxis.personal-resources/v1", "revision": 1}
    assert validators["Receipt"].is_valid(receipt)
    assert not validators["Receipt"].is_valid({**receipt, "search_text": "private"})
