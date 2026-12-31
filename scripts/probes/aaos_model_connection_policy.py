"""P19 synthetic configuration round trip against one hash-pinned Core binary.

Run via scripts/runtime/dev.py --run-id <new-id> -- <python> -B
scripts/probes/aaos_model_connection_policy.py --core-exe <file>
--expected-core-sha256 <trusted-build-or-package-sha256>.
Only calls configuration, resolution and graceful shutdown on a private test
Core. Addresses in synthetic settings are data. No provider or account calls.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

from scripts.ci.core_release_lifecycle_probe import LifecycleCore
from scripts.runtime import dev

ROOT = Path(__file__).resolve().parents[2]
ROUTE = "/api/v1/model-configuration"
SOURCES = (
    "Cargo.lock", "Cargo.toml",
    "crates/archeaxis-api/Cargo.toml", "crates/archeaxis-api/src/main.rs",
    "crates/archeaxis-api/src/lib.rs", "crates/archeaxis-api/src/runtime/mod.rs",
    "crates/archeaxis-api/src/runtime/model_configuration.rs",
    "crates/archeaxis-domain/Cargo.toml", "crates/archeaxis-domain/src/model_configuration.rs",
    "crates/archeaxis-domain/src/model_configuration/connections.rs",
    "crates/archeaxis-domain/src/model_configuration/probe.rs",
)


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def fingerprint(value: dict) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def identity(exe: Path) -> dict:
    sources = {name: digest(ROOT / name) for name in SOURCES}
    return {
        "core_sha256": digest(exe),
        "source_sha256": fingerprint(sources),
        "sources": sources,
        "probe_sha256": digest(Path(__file__)),
        "launcher_sha256": digest(ROOT / "scripts/ci/core_release_lifecycle_probe.py"),
        "transport_sha256": digest(ROOT / "scripts/ci/real_core_grading_journey.py"),
    }


def fixture(initial: dict) -> dict:
    data = dict(initial, providers={}, profiles={}, options={}, bindings=[],
                speech={"asr": "disabled", "tts": "disabled"})
    for key, destination, protocol, endpoint in (
        ("lan", "self_hosted", "openai-buffered", "http://192.168.10.8:8000/v1"),
        ("ula", "self_hosted", "openai-buffered", "https://[fd00::42]:443/v1"),
        ("local", "local", "openai", "http://127.0.0.1:52345/v1"),
    ):
        address = {"endpoint": endpoint, "protocol": protocol, "credential_ref": None}
        data["providers"][key] = dict(address, name=key, auth="none", destination=destination)
        data["profiles"][key] = dict(address, model="synthetic-" + key, max_tokens=1024, timeout_s=60)
        caps = ["text", "vision", "embedding", "rerank"] if key == "local" else ["text"]
        data["options"][key] = dict(provider_id=key, name=key, context_tokens=32768,
                                    concurrency=1, capabilities=caps, parameters={})
    data["routing"] = {
        "main_models": [{"lane": "fast", "profile_id": "local"}],
        "rules": [{"purpose": "answer", "lane": "fast", "assignment": "inherit"},
                  {"purpose": "ocr", "lane": "fast", "assignment": "disabled"}],
    }
    for purpose, lane, key in (
        ("answer", "fast", "local"), ("retest", "deep", "local"), ("course", "deep", "local"),
        ("material", "fast", "lan"), ("companion", "fast", "lan"), ("research", "deep", "ula"),
        ("vision", "fast", "local"), ("vision", "deep", "local"),
        ("embedding", "fast", "local"), ("rerank", "fast", "local"),
    ):
        data["bindings"].append(dict(purpose=purpose, lane=lane, profile_id=key))
    return data


def invalid_changes(saved: dict):
    invalid = "MODEL_CONFIGURATION_INVALID"
    for name, changes in (
        ("loopback_as_private", {"endpoint": "http://127.0.0.1:8000/v1"}),
        ("public_as_private", {"endpoint": "https://vendor.synthetic.dev:443/v1"}),
        ("noncanonical_port", {"endpoint": "http://192.168.1.1:0123/v1"}),
        ("local_protocol_as_private", {"protocol": "openai"}),
    ):
        bad = copy.deepcopy(saved)
        for section in ("profiles", "providers"):
            bad[section]["lan"].update(changes)
        yield name, bad, invalid
    bad = copy.deepcopy(saved)
    bad["profiles"]["lan"]["protocol"] = "openai-responses"
    yield "provider_profile_mismatch", bad, invalid
    bad = copy.deepcopy(saved)
    bad["providers"]["ula"]["auth"] = "bearer"
    yield "authorization_without_reference", bad, invalid
    bad = copy.deepcopy(saved)
    bad["providers"]["lan"]["destination"] = "cloud"
    for section in ("profiles", "providers"):
        bad[section]["lan"]["endpoint"] = "https://vendor.synthetic.dev/v1"
    yield "anonymous_cloud", bad, invalid
    for purpose in ("answer", "embedding", "rerank", "course"):
        bad = copy.deepcopy(saved)
        bad["options"]["lan"]["capabilities"].extend(["embedding", "rerank"])
        bad["bindings"].append(dict(purpose=purpose, lane="deep" if purpose != "course" else "fast",
                                    profile_id="lan"))
        yield "private_" + purpose, bad, invalid
    bad = copy.deepcopy(saved)
    bad["profiles"]["local"]["model"] = "synthetic-replacement"
    yield "change_saved_embedding", bad, "NEEDS_INDEX_REBUILD"
    bad = copy.deepcopy(saved)
    bad["bindings"] = [b for b in bad["bindings"] if b["purpose"] != "embedding"]
    yield "drop_saved_embedding", bad, "NEEDS_INDEX_REBUILD"


def require(condition: bool, step: str) -> None:
    if not condition:
        raise ValueError(step)


def exercise(exe: Path, workspace: Path, report: dict) -> None:
    def call(label, method, path=ROUTE, body=None, expected=200, error=None):
        status, reply = core.request(method, path, body)
        report["steps"].append({"step": label, "http": status, "expected": expected})
        require(status == expected and isinstance(reply, dict), label)
        if error:
            require(reply.get("error") == error, label)
            report["steps"][-1]["error"] = error
        return reply

    saved = resolved_hash = None
    for phase in ("empty", "restart"):
        core = LifecycleCore(exe, workspace, Path(sys.executable).resolve())
        try:
            core.start(timeout=60)
            current = call(phase + "_read", "GET")
            if phase == "empty":
                require(current["revision"] == 0 and current["profiles"] == {}
                        and current["bindings"] == [], "empty_configuration")
                planned = fixture(current)
                body = {"expected_revision": 0, "configuration": planned}
                saved = call("save", "PUT", body=body)
                require(saved == dict(planned, revision=1), "exact_saved_values")
                call("stale_revision", "PUT", body=body, expected=409,
                     error="MODEL_CONFIGURATION_CONFLICT")
                for name, bad, error in invalid_changes(saved):
                    call(name, "PUT", body={"expected_revision": 1, "configuration": bad},
                         expected=422, error=error)
                current = call("after_refusals", "GET")
            require(current == saved, phase + "_preserved")
            report[phase + "_saved_sha256"] = fingerprint(current)
            for binding in current["bindings"]:
                key = binding["profile_id"]
                request = {field: binding[field] for field in ("purpose", "lane")}
                result = call(phase + "_" + request["purpose"] + "_" + request["lane"],
                              "POST", ROUTE + "/resolve", request)
                resolved_hash = resolved_hash or result["configuration_sha256"]
                require(isinstance(resolved_hash, str) and len(resolved_hash) == 64, "resolution_hash")
                expected = dict(binding, schema="archeaxis.resolved-model/v1",
                                configuration_sha256=resolved_hash, configuration_revision=1,
                                workspace_id=current["workspace_id"], restore_epoch=current["restore_epoch"],
                                profile=current["profiles"][key], provider=current["providers"][key],
                                options=current["options"][key])
                require(result == expected, phase + "_resolved_identity")
            report[phase + "_resolved_sha256"] = resolved_hash
            for purpose, code in (("ocr", "MODEL_PURPOSE_DISABLED"), ("research", "MODEL_PURPOSE_UNBOUND")):
                call(phase + "_" + purpose + "_fast", "POST", ROUTE + "/resolve",
                     {"purpose": purpose, "lane": "fast"}, 422, code)
            stop = call(phase + "_shutdown", "POST", "/api/v1/system/shutdown",
                        {"session_id": core.session_id}, 202)
            require(stop.get("state") == "draining", "shutdown_not_accepted")
            exit_code = core.proc.wait(timeout=30)
            core.proc = None
            report[phase + "_exit"] = exit_code
            require(exit_code == 0, "shutdown_exit")
        finally:
            core.stop()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--core-exe", required=True, type=Path)
    parser.add_argument("--expected-core-sha256", required=True)
    parser.add_argument("--expected-source-sha256")
    args = parser.parse_args()
    paths = dev.layout(ROOT, os.environ["ARCHEAXIS_RUN_ID"])
    require(paths["tmp"] == dev.safe_path(Path(os.environ["TMP"])), "use_dev_launcher")
    exe = dev.safe_path(args.core_exe)
    workspace = paths["tmp"] / "p19-synthetic"
    workspace.mkdir(exist_ok=False)
    receipt = paths["artifacts"] / "p19-model-policy.json"
    report = {
        "status": "FAIL", "steps": [], "run": paths["run"].name,
        "started_utc": datetime.now(timezone.utc).isoformat(),
        "scope": "Synthetic Core configuration only. No provider calls, UI, login or inference.",
        "source_note": "File hashes attest stability during this run only. Build provenance is independent.",
    }
    try:
        before = report["before"] = identity(exe)
        require(before["core_sha256"] == args.expected_core_sha256.lower(), "wrong_binary")
        if args.expected_source_sha256:
            require(before["source_sha256"] == args.expected_source_sha256.lower(), "wrong_sources")
        exercise(exe, workspace, report)
        require((workspace / "workspace.sqlite").is_file(), "missing_database")
        report["status"] = "PASS_SYNTHETIC_CONFIGURATION"
    except Exception as exc:
        # Never serialize raw logs, launch documents, authorization headers or server replies.
        report["failure"] = str(exc) if type(exc) is ValueError else type(exc).__name__
    finally:
        report["ended_utc"] = datetime.now(timezone.utc).isoformat()
        try:
            report["after"] = identity(exe)
            report["stable"] = report["after"] == report.get("before")
        except OSError:
            report["stable"] = False
        if not report["stable"]:
            report["status"] = "FAIL"
        with receipt.open("x", encoding="utf-8") as stream:
            json.dump(report, stream, indent=2)
        print(json.dumps({k: report[k] for k in ("status", "stable", "failure") if k in report}
                         | {"steps": len(report["steps"]), "receipt": receipt.name}))
    return int(report["status"] != "PASS_SYNTHETIC_CONFIGURATION")


if __name__ == "__main__":
    raise SystemExit(main())
