"""Project verified Mac pre-stage inventory into proposed final bundle paths.

This independent read-only tool does not generate a Host seal, compile-time
pin, stage directory, signature, or package. Native prestage verification is
required for the CLI; a purely synthetic projection is not native evidence.
"""
from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

import verify_macos_prestage as prestage

SCHEMA = "archeaxis.macos-runtime-inventory-projection/v1"
HOST_SCHEMA = "archeaxis.macos-backend-runtime/v2"


def _required_route_paths(routes_raw, members):
    routes_identity = members.get("workers/routes.json", {})
    prestage.require(
        routes_identity == {
            "kind": "file",
            "bytes": len(routes_raw),
            "sha256": prestage.sha_bytes(routes_raw),
        },
        "PROJECTION_ROUTES_IDENTITY",
    )
    data = json.loads(routes_raw)
    prestage.require(isinstance(data, dict), "PROJECTION_ROUTES_SCHEMA")
    routes = data.get("routes")
    prestage.require(
        data.get("schema") == "archeaxis.worker-routes/v1"
        and isinstance(routes, dict)
        and len(routes) == 18,
        "PROJECTION_ROUTES_SCHEMA",
    )
    required = {"workers/routes.json", "workers/transport/text_ndjson.py"}
    for scripts in routes.values():
        prestage.require(
            isinstance(scripts, list) and len(scripts) == 1,
            "PROJECTION_ROUTE_CARDINALITY",
        )
        rel = prestage.safe_relative(scripts[0])
        prestage.require(rel.endswith(".py"), "PROJECTION_ROUTE_NOT_PYTHON")
        required.add("workers/" + rel)
    return required, len(routes)


def _project_plan(plan, routes_raw):
    """Pure mapping, not a proof of native inputs; used after actual verification."""
    target = plan["target"]
    native = dict(
        zip(
            prestage.native_paths(target),
            ("MacOS/archeaxis-api", "MacOS/aaos-posix-supervisor"),
        )
    )
    members = plan["members"]
    required, route_count = _required_route_paths(routes_raw, members)
    required.update(native)
    required.add(prestage.PYTHON)
    for name in required:
        identity = members.get(name, {})
        prestage.require(
            identity.get("kind") == "file"
            and type(identity.get("bytes")) is int
            and identity["bytes"] > 0,
            "PROJECTION_REQUIRED_REGULAR_MEMBER",
        )
    regular = []
    links = []
    destinations = set()
    for name, identity in sorted(members.items()):
        prestage.safe_relative(name)
        if name in native:
            destination = native[name]
        elif name.startswith(prestage.FW + "/"):
            destination = name
        elif name.startswith(("workers/", "shared/")):
            destination = "Resources/" + name
        else:
            raise prestage.Refusal("PROJECTION_UNEXPECTED_STAGE_MEMBER")
        prestage.safe_relative(destination)
        prestage.require(
            destination not in destinations, "PROJECTION_DUPLICATE_DESTINATION"
        )
        destinations.add(destination)
        if identity.get("kind") == "symlink":
            # Accepted framework-internal links are recorded separately. The
            # Host v2 seal only hashes regular files and rejects symlink paths.
            prestage.require(
                name.startswith(prestage.FW + "/") and name not in required,
                "PROJECTION_NONFRAMEWORK_OR_REQUIRED_LINK",
            )
            links.append(
                {
                    "stage_path": name,
                    "proposed_contents_path": destination,
                    "target": identity["target"],
                }
            )
        else:
            prestage.require(
                identity.get("kind") == "file"
                and type(identity.get("bytes")) is int
                and 0 <= identity["bytes"] <= 512 * 1024 * 1024
                and isinstance(identity.get("sha256"), str)
                and prestage.HEX.fullmatch(identity["sha256"]),
                "PROJECTION_REGULAR_IDENTITY",
            )
            regular.append(
                {
                    "stage_path": name,
                    "proposed_contents_path": destination,
                    "bytes": identity["bytes"],
                    "sha256": identity["sha256"],
                }
            )
    projection = {
        "source_commit": plan["source_commit"],
        "source_tree": plan["source_tree"],
        "target": target,
        "proposed_host_schema": HOST_SCHEMA,
        "route_count": route_count,
        "regular_members": regular,
        "framework_aliases_not_regular_members": links,
    }
    # This digest covers the advisory mapping, NOT the Host's v2 seal bytes.
    return {
        "schema": SCHEMA,
        "status": "UNVERIFIED_PROJECTION_ONLY",
        "mapping": projection,
        "projection_sha256": prestage.sha_bytes(
            json.dumps(projection, sort_keys=True, separators=(",", ":")).encode()
        ),
        "runtime_manifest_emitted": False,
        "runtime_manifest_pin_emitted": False,
        "packaging": "HOLD_FINAL_BUNDLE_INVENTORY_AND_SIGNING_ORDER_NOT_RUN",
    }


def _check_native_receipt(plan, receipt):
    expected_inventory = prestage.sha_bytes(
        json.dumps(
            plan["members"], sort_keys=True, separators=(",", ":")
        ).encode()
    )
    prestage.require(
        receipt.get("schema") == "archeaxis.macos-prestage-verification/v1"
        and receipt.get("status") == "PRESTAGE_VERIFIED_ONLY"
        and receipt.get("source_commit") == plan["source_commit"]
        and receipt.get("source_tree") == plan["source_tree"]
        and receipt.get("target") == plan["target"]
        and receipt.get("inventory_sha256") == expected_inventory
        and receipt.get("member_count") == len(plan["members"])
        and receipt.get("route_count") == 18,
        "PROJECTION_NATIVE_RECEIPT_MISMATCH",
    )


def verify_projection(stage_root, source_repo, approved_plan):
    # The real existing gate checks the platform, signed native architecture,
    # exact approved stage inventory before/after and source route identity.
    # No caller-supplied receipt or synthetic bypass is accepted by the CLI.
    plan = prestage.read_plan(approved_plan)
    receipt = prestage.verify(stage_root, source_repo, plan)
    _check_native_receipt(plan, receipt)
    routes_raw = prestage.git(
        source_repo, "show", plan["source_commit"] + ":services/python-workers/routes.json"
    )
    result = _project_plan(plan, routes_raw)
    result["status"] = "PRESTAGE_VERIFIED_PROJECTION_ONLY"
    result["prestage_inventory_sha256"] = receipt["inventory_sha256"]
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage-root", required=True, type=Path)
    parser.add_argument("--source-repo", required=True, type=Path)
    parser.add_argument("--approved-plan", required=True, type=Path)
    args = parser.parse_args()
    try:
        result = verify_projection(
            args.stage_root, args.source_repo, args.approved_plan
        )
    except (prestage.Refusal, ValueError, OSError, subprocess.SubprocessError, TypeError, KeyError) as exc:
        print(
            json.dumps(
                {
                    "schema": SCHEMA,
                    "status": "HOLD",
                    "reason": str(exc) if isinstance(exc, prestage.Refusal) else type(exc).__name__,
                    "runtime_manifest_emitted": False,
                    "runtime_manifest_pin_emitted": False,
                }
            )
        )
        return 2
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
