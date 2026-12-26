"""B08/B09: real Core readback for the two typed, read-only MCP tools.

This launches the real ``archeaxis-api`` binary with the desktop-shaped ``text_worker`` profile
built from ``services/python-workers/routes.json`` and then drives ``shared/mcp_surface.py``
through the same ``CoreHttpPort`` that ``scripts/mcp/archeaxis_mcp_server.py`` uses for every tool
call. It reads:

* ``GET /api/v1/extensions`` directly and validates the response against
  ``packages/contracts/v1/extension-manifest.schema.json`` (a real list of typed worker manifests);
* ``archeaxis_extension`` via the MCP surface dispatch, and checks its worker hash against the file;
* ``archeaxis_capability`` via the MCP surface dispatch, reading one capability record back;
* the surface refusals (unknown tool, unknown field, malformed id, ghost object) without a Core
  write or worker task.

What this proves: the typed read tools reach a running Core and return its real registry payloads,
and the documented schema accepts them.

What this does NOT prove: the official MCP SDK stdio transport was not exercised. The ``mcp``
package is not installed in the selected interpreter, so ``scripts/mcp/archeaxis_mcp_server.py``
cannot run its stdio loop here; the SDK-free surface and read-only mode are covered by
``tests/test_mcp_typed_read_tools.py`` and ``tests/test_mcp_surface.py``. No worker job was
submitted, no model was called, and no execution/health claim is signed by this receipt.

Usage (through the project dev launcher so the run boundary and interpreter are canonical):

    python -B scripts/runtime/dev.py --run-id <run-id> --task "B09 MCP typed read" -- \
        python -B scripts/probes/r11_mcp_typed_read_probe.py [core.exe] [python.exe]
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
WORKERS = REPO / "services" / "python-workers"
TOKEN = "a" * 64
MACHINE_TOKEN = "b" * 64
SESSION = "c" * 32
EXPECTED_EXTENSION = "worker.pdf.extract"
EXPECTED_CAPABILITY = "pdf.extract"


def load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


runtime = load("mcp_typed_read_runtime", REPO / "scripts/runtime/dev.py")
server = load("archeaxis_mcp_server_under_probe", REPO / "scripts/mcp/archeaxis_mcp_server.py")
surface = server.mcp_surface
core_client = server.core_client


def resolve_core() -> Path | None:
    candidates: list[Path] = []
    if len(sys.argv) > 1:
        candidates.append(Path(sys.argv[1]))
    if os.environ.get("ARCHEAXIS_CORE_BIN"):
        candidates.append(Path(os.environ["ARCHEAXIS_CORE_BIN"]))
    candidates += [
        REPO / ".project-local/build/cargo/release/archeaxis-api.exe",
        REPO / ".project-local/build/cargo/debug/archeaxis-api.exe",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    return None


def resolve_python() -> Path:
    if len(sys.argv) > 2:
        return Path(sys.argv[2])
    if os.environ.get("ARCHEAXIS_PYTHON"):
        return Path(os.environ["ARCHEAXIS_PYTHON"])
    return Path(sys.executable)


def route_manifest() -> list[dict[str, str]]:
    payload = json.loads((WORKERS / "routes.json").read_text(encoding="utf-8"))
    routes = []
    for capability, scripts in sorted(payload["routes"].items()):
        script = WORKERS / scripts[0]
        assert script.is_file(), f"worker missing for {capability}: {scripts[0]}"
        routes.append({"capability": capability, "script": str(script)})
    return routes


def launch_core(core: Path, python: Path, run: Path) -> tuple[subprocess.Popen | None, str, str]:
    database = run / "workspace.sqlite"
    staging = run / "worker-staging"
    staging.mkdir()
    routes = route_manifest()
    launch = {
        "protocol": "archeaxis.desktop-launch/v2",
        "actor": "human",
        "launch_token": TOKEN,
        "machine_token": MACHINE_TOKEN,
        "session_id": SESSION,
        "text_worker": {
            "python": str(python),
            "script": str(WORKERS / "transport" / "text_ndjson.py"),
            "staging": str(staging),
            "routes": routes,
        },
    }
    child = subprocess.Popen(
        [str(core), str(database), "0"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        cwd=str(run),
    )
    base = ""
    deadline = time.time() + 60
    assert child.stdin and child.stdout
    child.stdin.write(json.dumps(launch) + "\n")
    child.stdin.flush()
    child.stdin.close()
    while time.time() < deadline:
        line = child.stdout.readline()
        if not line:
            break
        if line.startswith("archeaxis-api ready on "):
            base = line.split(" ", 3)[3].strip()
            break
    if not base:
        stderr = child.stderr.read() if child.stderr else ""
        child.kill()
        child.wait()
        return None, "", stderr[-600:]
    return child, base, ""


def validate_with_schema(payload: object, schema_path: Path) -> tuple[bool, list[str], str]:
    """Draft 2020-12 validation; a missing local validator is a named failure, never a pass."""
    try:
        from jsonschema import Draft202012Validator  # type: ignore
    except ImportError as error:
        return False, [], f"jsonschema is not installed: {error}"
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    errors = sorted(Draft202012Validator(schema).iter_errors(payload), key=lambda item: list(item.path))
    return not errors, [f"{list(error.path)}: {error.message}" for error in errors][:8], ""


def refused(call) -> dict:
    try:
        call()
    except surface.ToolError as error:
        return {"refused": True, "reason": str(error)[:200]}
    return {"refused": False, "reason": "unexpectedly accepted"}


def main() -> int:
    with __import__("contextlib").suppress(Exception):
        sys.stdout.reconfigure(encoding="utf-8")

    core = resolve_core()
    python = resolve_python()
    if core is None:
        print(json.dumps({"ok": False, "blocked": "Core binary not built"}, ensure_ascii=False, indent=2))
        return 2
    if not python.is_file():
        print(json.dumps({"ok": False, "blocked": "selected Python interpreter missing"}, ensure_ascii=False, indent=2))
        return 2

    try:
        run = runtime.artifact_directory(REPO, "mcp-typed-read")
    except ValueError as error:
        print(json.dumps({"ok": False, "blocked": f"run boundary unavailable: {error}"}, ensure_ascii=False, indent=2))
        return 2

    expected_extensions = sorted(["worker.text.extract", *[f"worker.{cap}" for cap in
                                                           [row["capability"] for row in route_manifest()]]])
    receipt: dict = {
        "schema": "aaos.mcp-typed-read/v1",
        "recorded_at": datetime.now(timezone.utc).isoformat(),
        "core_binary": core.name,
        "interpreter": python.name,
        "launch_shape": "real archeaxis-api binary + text_worker with every routes.json worker",
        "expected_extension_count": len(expected_extensions),
        "token_printed": False,
    }

    child, base, launch_error = launch_core(core, python, run)
    if child is None:
        receipt.update({"ok": False, "blocked": "the Core did not report readiness", "stderr_tail": launch_error})
        print(json.dumps(receipt, ensure_ascii=False, indent=2))
        return 1
    try:
        port = server.CoreHttpPort(base, TOKEN)

        # 1. Direct read of the typed registry, as the Core serves it.
        status, listing = core_client.call(base, "GET", "/api/v1/extensions", TOKEN)
        (run / "extensions-list.json").write_text(json.dumps(listing, ensure_ascii=False, indent=2), encoding="utf-8")
        schema_path = REPO / "packages/contracts/v1/extension-manifest.schema.json"
        list_valid, list_errors, schema_error = validate_with_schema(listing, schema_path)
        listed_ids = sorted(item.get("extension_id", "") for item in listing.get("extensions", [])) if isinstance(listing, dict) else []
        receipt["extensions_endpoint"] = {
            "status": status,
            "schema": listing.get("schema") if isinstance(listing, dict) else None,
            "count": listing.get("count") if isinstance(listing, dict) else None,
            "rejected_count": listing.get("rejected_count") if isinstance(listing, dict) else None,
            "read_only": listing.get("read_only") if isinstance(listing, dict) else None,
            "execution_verified": listing.get("execution_verified") if isinstance(listing, dict) else None,
            "matches_expected_ids": listed_ids == expected_extensions,
            "schema_valid": list_valid,
            "schema_errors": list_errors,
            "schema_validation_blocked": schema_error,
        }

        # 2. archeaxis_extension through the MCP surface dispatch and the server's HTTP port.
        extension_outcome = surface.dispatch(surface.EXTENSION, {"extension_id": EXPECTED_EXTENSION}, port)
        (run / "extension-detail.json").write_text(
            json.dumps(extension_outcome, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        manifest = extension_outcome.get("result", {}).get("extension", {}) if isinstance(extension_outcome.get("result"), dict) else {}
        actual_sha = hashlib.sha256((WORKERS / "document/worker_pdf.py").read_bytes()).hexdigest()
        detail_valid, detail_errors, detail_blocked = validate_with_schema(extension_outcome.get("result"), schema_path)
        receipt["extension_read"] = {
            "tool": extension_outcome.get("tool"),
            "status": extension_outcome.get("status"),
            "method": extension_outcome.get("request", {}).get("method"),
            "extension_id": manifest.get("extension_id"),
            "kind": manifest.get("kind"),
            "source_sha_matches_file": manifest.get("source", {}).get("sha256") == actual_sha,
            "source_path": manifest.get("source", {}).get("path"),
            "capability_ids": manifest.get("refs", {}).get("capability_ids"),
            "dependency_count": len(manifest.get("dependencies", []) or []),
            "grants_execution": manifest.get("permissions", {}).get("grants_execution"),
            "execution_verified": manifest.get("evidence", {}).get("execution_verified"),
            "schema_valid": detail_valid,
            "schema_errors": detail_errors,
            "schema_validation_blocked": detail_blocked,
        }

        # 3. archeaxis_capability through the same surface dispatch / HTTP port.
        capability_outcome = surface.dispatch(surface.CAPABILITY, {"capability": EXPECTED_CAPABILITY}, port)
        (run / "capability-read.json").write_text(
            json.dumps(capability_outcome, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        record = capability_outcome.get("result", {}).get("capability", {}) if isinstance(capability_outcome.get("result"), dict) else {}
        receipt["capability_read"] = {
            "tool": capability_outcome.get("tool"),
            "status": capability_outcome.get("status"),
            "method": capability_outcome.get("request", {}).get("method"),
            "capability": record.get("capability"),
            "health": record.get("health"),
            "health_basis": record.get("health_basis"),
            "enabled_known": record.get("enabled_known"),
            "provider_kind": record.get("provider", {}).get("kind"),
            "task_executed": record.get("health_details", {}).get("task_executed"),
        }

        # 4. Refusals made by the surface itself never reach the Core; ghost objects are Core 404s.
        refusals = {
            "unknown_tool": refused(lambda: surface.dispatch("archeaxis_write_file", {}, port)),
            "unknown_field": refused(lambda: surface.dispatch(
                surface.EXTENSION, {"extension_id": EXPECTED_EXTENSION,
                                    "path": "C:" + os.sep + "x"}, port)),
            "traversal_id": refused(lambda: surface.dispatch(surface.EXTENSION, {"extension_id": "../admin"}, port)),
            "bad_capability_id": refused(lambda: surface.dispatch(surface.CAPABILITY, {"capability": "pdf/extract"}, port)),
            "oversized_id": refused(lambda: surface.dispatch(surface.EXTENSION, {"extension_id": "a" * 97}, port)),
        }
        ghost_extension = surface.dispatch(surface.EXTENSION, {"extension_id": "worker.pdf.ghost"}, port)
        ghost_capability = surface.dispatch(surface.CAPABILITY, {"capability": "pdf.ghost"}, port)
        refusals["ghost_extension_status"] = ghost_extension.get("status")
        refusals["ghost_capability_status"] = ghost_capability.get("status")
        (run / "refusals.json").write_text(json.dumps(refusals, ensure_ascii=False, indent=2), encoding="utf-8")
        receipt["refusals"] = refusals

        # 5. Transport truth: the MCP SDK is a separate dependency and is not assumed.
        sdk_available = importlib.util.find_spec("mcp") is not None
        receipt["mcp_transport"] = {
            "sdk_available": sdk_available,
            "stdio_exercised": False,
            "note": (
                "the mcp package is installed, but this probe still exercises dispatch/CoreHttpPort "
                "directly; run scripts/probes/r11_mcp_client_smoke.py for the SDK stdio path"
                if sdk_available
                else "the mcp package is not installed in this interpreter; the official stdio client "
                     "was not run. Tool schemas, dispatch and read-only mode are covered SDK-free by "
                     "tests/test_mcp_typed_read_tools.py and tests/test_mcp_surface.py."
            ),
        }
        receipt["tools_exposed"] = surface.tool_names()
        receipt["ok"] = bool(
            status == 200
            and listing.get("count") == len(expected_extensions)
            and listing.get("rejected_count") == 0
            and listed_ids == expected_extensions
            and list_valid
            and extension_outcome.get("status") == 200
            and receipt["extension_read"]["source_sha_matches_file"]
            and receipt["extension_read"]["extension_id"] == EXPECTED_EXTENSION
            and detail_valid
            and capability_outcome.get("status") == 200
            and receipt["capability_read"]["capability"] == EXPECTED_CAPABILITY
            and all(refusals[name]["refused"] for name in (
                "unknown_tool", "unknown_field", "traversal_id", "bad_capability_id", "oversized_id"))
            and refusals["ghost_extension_status"] == 404
            and refusals["ghost_capability_status"] == 404
        )
        receipt["verdict"] = (
            "REAL_CORE_READBACK" if receipt["ok"] else "INCOMPLETE"
        )
        receipt["what_this_proves"] = [
            "a real Core process launched with the routes.json workers serves typed worker manifests",
            "the extension manifest list and detail responses validate against the A0 JSON schema",
            "archeaxis_extension and archeaxis_capability dispatch through the MCP surface HTTP port "
            "and return the real Core payloads",
            "boundary refusals happen before the Core and ghost objects return 404",
        ]
        receipt["what_this_does_not_prove"] = [
            "the official MCP SDK stdio transport was not exercised in this interpreter",
            "no worker job was submitted; health is a handshake observation only",
            "no model or paid provider was called, and no external host consumed the tools",
        ]
        (run / "receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(receipt, ensure_ascii=False, indent=2))
        return 0 if receipt["ok"] else 1
    except Exception as error:  # surfaced as a named failure, never a silent pass
        receipt.update({"ok": False, "reason": f"probe failed: {type(error).__name__}: {error}"})
        (run / "receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2), encoding="utf-8")
        print(json.dumps(receipt, ensure_ascii=False, indent=2))
        return 6
    finally:
        child.terminate()
        try:
            child.wait(timeout=10)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()


if __name__ == "__main__":
    raise SystemExit(main())
