"""Read-only Mac host path plan based on the admitted resource manifest.

The plan does not start Core, allocate a port, create a database, mint tokens,
install an app, or claim a native host. A future native parent must revalidate
these paths before its actual authenticated single-writer launch.
"""
from __future__ import annotations

import argparse
import json
import os
import stat
import unicodedata
from pathlib import Path

if __package__:
    from . import macos_arm64_resources as gate
    from . import runtime_resources as resources
else:
    import macos_arm64_resources as gate
    import runtime_resources as resources

DATABASE = "archeaxis.sqlite"
STAGING = "worker-staging"
DB_SIDECARS = ("-wal", "-shm", "-journal")


def explicit_posix_path(path: Path) -> Path:
    raw = os.fspath(path)
    # Reject traversal *before* the shared checked() normalizes via abspath.
    # A real macOS alias such as /tmp or /var must be resolved explicitly by
    # the caller, not silently followed by this admission helper.
    if (not path.is_absolute() or path.anchor != "/" or path == Path("/")
            or "\\" in raw or "\x00" in raw or ".." in path.parts):
        raise ValueError("Expected an explicit absolute local POSIX path without traversal")
    return resources.checked(path)


def normalized_parts(path: Path) -> tuple[str, ...]:
    # APFS/HFS+ may be case-insensitive and Unicode-normalizing. Conservative
    # aliases are rejected even if a Linux synthetic filesystem distinguishes them.
    return tuple(unicodedata.normalize("NFD", part).casefold() for part in path.parts)


def overlaps(a: Path, b: Path) -> bool:
    left, right = normalized_parts(a), normalized_parts(b)
    return left[:len(right)] == right or right[:len(left)] == left


def checked_directory(path: Path, *, required: bool) -> Path:
    path = resources.checked(path)
    try:
        info = os.lstat(resources.native(path))
    except FileNotFoundError:
        if required:
            raise ValueError("Explicit existing host data directory required") from None
        return path
    if not stat.S_ISDIR(info.st_mode):
        raise ValueError("Expected a real directory for the host data or staging path")
    return path


def checked_optional_regular(path: Path) -> Path:
    # Inspect only metadata of a database/sidecar that the caller selected.
    # Never open SQLite or read its contents in a planning gate.
    path = resources.checked(path)
    try:
        os.lstat(resources.native(path))
    except FileNotFoundError:
        return path
    return resources.regular(path)


def plan_macos_host_paths(resource_root: Path, manifest_sha256: str, data_root: Path) -> dict:
    if os.name != "posix":
        raise ValueError("Mac host path planning needs POSIX path semantics")
    resource_root, data_root = (explicit_posix_path(path) for path in (resource_root, data_root))
    if overlaps(resource_root, data_root):
        raise ValueError("Host data and app resource roots must be disjoint")
    if any(part.endswith(".app") for part in normalized_parts(data_root)):
        raise ValueError("Host data must be outside every app bundle")
    data_root = checked_directory(data_root, required=True)
    staging = checked_directory(data_root / STAGING, required=False)
    database = checked_optional_regular(data_root / DATABASE)
    for suffix in DB_SIDECARS:
        checked_optional_regular(data_root / (DATABASE + suffix))
    admitted = gate.verify_macos_arm64_resources(resource_root, manifest_sha256)
    bindings = admitted["worker_route_bindings"]
    # Core::TextWorker resolves the relative immutable members against the
    # explicitly declared resource root. Writable staging stays absolute and
    # outside that root. text.extract is the base script, not an extra route.
    if any(not row["capability"] or row["capability"] != row["capability"].strip()
           or row["capability"] == "text.extract" for row in bindings):
        raise ValueError("Declared worker routes differ from Core launch semantics")
    for row in bindings:
        resources.regular(resource_root / row["script"])
    core = resources.regular(resource_root / gate.CORE)
    profile = resources.regular(resource_root / gate.PROFILE)
    scheduler = resources.regular(resource_root / gate.SCHEDULER)
    # Recheck chosen data paths after read-only resource admission. This is not
    # a lock or a guarantee against a later changed tree; the actual host still
    # needs its own immediate prelaunch validation and exclusive ownership.
    checked_directory(data_root, required=True)
    checked_directory(staging, required=False)
    checked_optional_regular(database)
    for suffix in DB_SIDECARS:
        checked_optional_regular(data_root / (DATABASE + suffix))
    return {
        "schema": "aaos.macos-arm64-host-path-plan/v1",
        "target": gate.TARGET,
        "status": "READ_ONLY_PATH_PLAN",
        "native_qualification": "NOT_RUN",
        "launch_authorized": False,
        "packaging_authorized": False,
        "manifest_sha256": manifest_sha256,
        "resource_admission": admitted["status"],
        "core_executable": str(core),
        "workspace_db": str(database),
        "working_directory": str(data_root),
        "data_root": str(data_root),
        "worker_profile": str(profile),
        "scheduler_worker": str(scheduler),
        "worker_staging": str(staging),
        "text_worker": {"root": str(resource_root), "python": gate.PYTHON,
                        "script": gate.TRANSPORT, "staging": str(staging), "routes": bindings},
        "source_routes_not_declared": admitted["source_routes_not_declared"],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--resource-root", type=Path, required=True)
    parser.add_argument("--manifest-sha256", required=True)
    parser.add_argument("--data-root", type=Path, required=True)
    args = parser.parse_args()
    try:
        result = plan_macos_host_paths(args.resource_root, args.manifest_sha256, args.data_root)
    except (ValueError, OSError, KeyError, TypeError) as error:
        # CLI reports only its explicitly supplied project path contract. No
        # environment credentials or launch document are read or emitted.
        print(json.dumps({"status": "REFUSED", "native_qualification": "NOT_RUN",
                          "launch_authorized": False, "packaging_authorized": False,
                          "reason": str(error)}, ensure_ascii=False))
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
