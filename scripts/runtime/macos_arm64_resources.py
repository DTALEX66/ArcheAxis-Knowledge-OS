"""Read-only arm64 macOS staged-resource admission; no execution or bundle creation.

This is the first native packaging gate, not a desktop implementation. The
Windows release entry point, its resource list, and its host remain unchanged.
The existing backend-runtime/v1 and worker-profile/v1 formats are reused.
A successful inventory/header check is deliberately NOT native qualification.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import stat
import struct
import unicodedata
from pathlib import Path, PurePosixPath

if __package__:
    from . import runtime_resources as resources
else:
    import runtime_resources as resources

TARGET = "aarch64-apple-darwin"
CORE = "core/archeaxis-api"
PYTHON = "runtime/bin/python3"
TRANSPORT = "workers/transport/text_ndjson.py"
SCHEDULER = "workers/learning/worker_schedule.py"
MANIFEST = "backend-runtime-manifest.json"
PROFILE = "worker-profile.json"
ROUTES = "workers/routes.json"
DIRECTORIES = {"runtime", "core", "workers", "shared"}
RESOURCES = DIRECTORIES | {MANIFEST, PROFILE}
SOURCE_ROUTES = Path(__file__).resolve().parents[2] / "services/python-workers/routes.json"
# See Apple's XNU mach-o/loader.h, mach/machine.h. Thin arm64 only for the first
# target; a universal or arm64e build is a separate qualification, not a fallback.
MH_MAGIC_64 = 0xfeedfacf
CPU_TYPE_ARM64 = 0x0100000c
MH_EXECUTE, MH_DYLIB, MH_BUNDLE = 2, 6, 8
LC_BUILD_VERSION = 0x32
PLATFORM_MACOS = 1
MAX_COMMAND_BYTES = 16 * 1024 * 1024
WINDOWS_SUFFIXES = {".exe", ".dll", ".pyd", ".msi", ".cmd", ".bat"}
WINDOWS_PREFIXES = ("runtime/webview2/", "workers/openmaic/",
                    "workers/machine/lmstudio-sdk/")
# These platform-specific optional closures retain their existing Windows pins;
# no Mac support is implied simply because their shared Python files exist.
WINDOWS_CLOSURE_CLAIMS = {
    "openmaic_scene_build": {"status": "NOT_INCLUDED", "node_sha256": None},
    "lmstudio_sdk": {"status": "not_included"},
    "deeptutor_practice_import": {"status": "NOT_INCLUDED"},
}


def bounded_json_bytes(path: Path) -> bytes:
    path = resources.regular(path)
    before = resources.file_metadata(os.lstat(resources.native(path)))
    with open(resources.native(path), "rb") as stream:
        if not resources.opened_file_matches(stream, before):
            raise ValueError("JSON input changed before read")
        raw = stream.read(resources.MAX_OPENMAIC_MANIFEST_BYTES + 1)
        if len(raw) > resources.MAX_OPENMAIC_MANIFEST_BYTES:
            raise ValueError("JSON input exceeds candidate limit")
        if not resources.opened_file_matches(stream, before) or len(raw) != before["st_size"]:
            raise ValueError("JSON input changed during read")
    if resources.file_metadata(os.lstat(resources.native(path))) != before:
        raise ValueError("JSON input changed after read")
    return raw


def read_json(path: Path) -> dict:
    return resources.parse_backend_manifest(bounded_json_bytes(path))


def read_pinned_member_json(root: Path, relative: str, members: dict) -> dict:
    """Bind a subsequently parsed launch member to the same admitted bytes."""
    path = root / resources.relative_path(relative)
    raw = bounded_json_bytes(path)
    member = members[relative]
    if len(raw) != member["bytes"] or hashlib.sha256(raw).hexdigest() != member["sha256"]:
        raise ValueError("Mac worker JSON differs from the pinned manifest member")
    return resources.parse_backend_manifest(raw)


def macho_header(path: Path, member: dict, kinds: set[int], *, executable: bool) -> dict:
    """Check target header + platform load command, never try to load the file.

    This bounded check cannot establish link closure, code signing, or execution.
    The same opened bytes must match the declared manifest hash.
    """
    path = resources.regular(path)
    before = resources.file_metadata(os.lstat(resources.native(path)))
    if executable and not before["st_mode"] & stat.S_IXUSR:
        raise ValueError("Mac launch executable is missing its owner execute bit")
    with open(resources.native(path), "rb") as stream:
        if not resources.opened_file_matches(stream, before):
            raise ValueError("Mac native member changed before header read")
        raw = stream.read(32)
        if len(raw) != 32:
            raise ValueError("Truncated Mach-O header")
        magic, cpu, subtype, filetype, ncmds, size, _flags, _reserved = struct.unpack("<8I", raw)
        if magic != MH_MAGIC_64 or cpu != CPU_TYPE_ARM64 or subtype not in {0, 1}:
            raise ValueError("Expected a thin baseline arm64 Mach-O member")
        if filetype not in kinds:
            raise ValueError("Unexpected Mach-O member file type")
        if (not 1 <= ncmds <= 4096 or not ncmds * 8 <= size <= MAX_COMMAND_BYTES
                or 32 + size > before["st_size"]):
            raise ValueError("Invalid Mach-O load-command extent")
        commands = stream.read(size)
        if len(commands) != size:
            raise ValueError("Truncated Mach-O load commands")
        offset, platforms = 0, []
        for _ in range(ncmds):
            if offset + 8 > size:
                raise ValueError("Invalid Mach-O load-command offset")
            cmd, cmdsize = struct.unpack_from("<2I", commands, offset)
            if cmdsize < 8 or cmdsize % 8 or offset + cmdsize > size:
                raise ValueError("Invalid Mach-O load-command size")
            if cmd == LC_BUILD_VERSION:
                if cmdsize < 24:
                    raise ValueError("Truncated Mach-O build version")
                platform, minos, sdk, tools = struct.unpack_from("<4I", commands, offset + 8)
                if cmdsize != 24 + tools * 8:
                    raise ValueError("Invalid Mach-O build version tools")
                platforms.append((platform, minos, sdk))
            offset += cmdsize
        if offset != size or len(platforms) != 1 or platforms[0][0] != PLATFORM_MACOS:
            raise ValueError("Expected exactly one macOS platform LC_BUILD_VERSION")
        stream.seek(0)
        observed_hash = hashlib.file_digest(stream, "sha256").hexdigest()
        if (not resources.opened_file_matches(stream, before)
                or observed_hash != member["sha256"] or before["st_size"] != member["bytes"]):
            raise ValueError("Mac native member changed or differs from manifest")
    if resources.file_metadata(os.lstat(resources.native(path))) != before:
        raise ValueError("Mac native member replaced during header read")
    return {"architecture": "arm64", "platform": "macos", "filetype": filetype,
            "minimum_os_bits": platforms[0][1], "sdk_bits": platforms[0][2],
            "bytes": member["bytes"], "sha256": observed_hash}


def verify_macos_arm64_resources(root: Path, manifest_sha256: str) -> dict:
    """Check the exact stage, reusing formal member and worker-binding admission."""
    if not isinstance(manifest_sha256, str) or not resources.SHA.fullmatch(manifest_sha256):
        raise ValueError("Explicit Mac manifest SHA-256 required")
    if not root.is_absolute():
        raise ValueError("Mac candidate resource root must be absolute")
    root = resources.checked(root)
    manifest_path = resources.regular(root / MANIFEST)
    raw = bounded_json_bytes(manifest_path)
    if hashlib.sha256(raw).hexdigest() != manifest_sha256:
        raise ValueError("Mac manifest differs from its pin")
    backend = resources.parse_backend_manifest(raw)
    if backend.get("schema") != "archeaxis.backend-runtime/v1" or backend.get("target") != TARGET:
        raise ValueError("Expected an explicit macOS arm64 backend-runtime/v1 target")
    for name, absent in WINDOWS_CLOSURE_CLAIMS.items():
        if name in backend and backend[name] != absent:
            raise ValueError("Windows-pinned optional runtime must remain unqualified on Mac")
    if any(name in backend for name in ("semantic_classifier", "installed_mcp")):
        raise ValueError("Optional platform runtime needs separate Mac qualification")
    members = backend.get("files")
    if not isinstance(members, dict) or not members:
        raise ValueError("Missing Mac member manifest")
    aliases = set()
    for name in members:
        resources.relative_path(name)
        # An ordinary Mac stage must not acquire colliding names when copied onto
        # a case-insensitive Unicode-normalizing volume.
        normalized = unicodedata.normalize("NFD", name).casefold()
        if normalized in aliases:
            raise ValueError("Case or Unicode-equivalent Mac resource alias")
        aliases.add(normalized)
        path = PurePosixPath(name)
        if path.parts[0] not in RESOURCES or name in {MANIFEST, *DIRECTORIES}:
            raise ValueError("Member outside declared Mac resource namespace")
        if (path.suffix.casefold() in WINDOWS_SUFFIXES
                or name.casefold().startswith(WINDOWS_PREFIXES)):
            raise ValueError("Windows-specific resource in Mac candidate")
    if set(p.name for p in root.iterdir()) != RESOURCES:
        raise ValueError("Unexpected or missing top-level Mac resources")
    observed = set()
    for directory in DIRECTORIES:
        member_dir = resources.checked(root / directory)
        if not member_dir.is_dir():
            raise ValueError("Required Mac resource directory absent")
        observed.update(directory + "/" + name for name in resources.inventory(member_dir))
    resources.regular(root / PROFILE)
    observed.add(PROFILE)
    if observed != set(members):
        raise ValueError("Unmanifested or missing Mac runtime resources")
    resources.verify_members(root, members)
    profile, routes = (read_pinned_member_json(root, relative, members)
                       for relative in (PROFILE, ROUTES))
    source = read_json(SOURCE_ROUTES)
    if (set(profile) != {"schema", "python", "script", "staging", "routes"}
            or profile["schema"] != "archeaxis.worker-profile/v1"
            or profile["python"] != PYTHON or profile["script"] != TRANSPORT
            or profile["staging"] != "data/worker-staging"
            or routes.get("schema") != "archeaxis.worker-routes/v1"
            or source.get("schema") != "archeaxis.worker-routes/v1"):
        raise ValueError("Invalid Mac worker launch contract")
    mapping, authority = routes.get("routes"), source.get("routes")
    if (not isinstance(mapping, dict) or not mapping or not isinstance(authority, dict)
            or any(name not in authority or paths != authority[name] for name, paths in mapping.items())
            or not isinstance(profile["routes"], list)
            or any(not isinstance(row, dict) or set(row) != {"capability", "script"}
                   or not isinstance(row["capability"], str) or not isinstance(row["script"], str)
                   for row in profile["routes"])):
        raise ValueError("Mac capability route not bound to current source authority")
    required = {CORE, PYTHON, TRANSPORT, SCHEDULER, ROUTES, PROFILE}
    bindings = resources.verify_worker_route_bindings(profile, routes, members, required)
    # Native desktop starts the Core directly with the existing stdin protocol.
    # No Windows CMD launcher, global Python, shell path lookup, or Python DB writer.
    native_members = {}
    for name in sorted(members):
        suffix = PurePosixPath(name).suffix.casefold()
        if name in {CORE, PYTHON}:
            native_members[name] = macho_header(root / name, members[name], {MH_EXECUTE}, executable=True)
        elif suffix in {".so", ".dylib"}:
            native_members[name] = macho_header(root / name, members[name], {MH_DYLIB, MH_BUNDLE}, executable=False)
        else:
            path = resources.regular(root / name)
            if path.stat().st_mode & stat.S_IXUSR:
                with open(resources.native(path), "rb") as stream:
                    magic = stream.read(4)
                if magic.startswith(b"#!"):  # Script; never executed by this gate.
                    continue
                native_members[name] = macho_header(path, members[name], {MH_EXECUTE}, executable=True)
    # Recheck the pinned manifest after all reads; no writes are performed here.
    if resources.digest(manifest_path) != manifest_sha256:
        raise ValueError("Mac runtime manifest changed during inspection")
    return {
        "schema": "aaos.macos-arm64-resource-admission/v1",
        "target": TARGET, "status": "INVENTORY_AND_NATIVE_HEADERS_MATCH",
        "native_qualification": "NOT_RUN", "packaging_authorized": False,
        "manifest_sha256": manifest_sha256,
        "members": len(members), "native_headers": native_members,
        "core_relative_path": CORE, "python_relative_path": PYTHON,
        "worker_staging": "workspace-data-root/worker-staging",
        "worker_route_bindings": [{"capability": name, "script": script}
                                  for name, script in sorted(bindings.items())],
        "declared_routes": sorted(mapping), "source_routes_not_declared": sorted(set(authority) - set(mapping)),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--resource-root", type=Path, required=True)
    parser.add_argument("--manifest-sha256", required=True)
    args = parser.parse_args()
    try:
        receipt = verify_macos_arm64_resources(args.resource_root, args.manifest_sha256)
    except (ValueError, OSError, KeyError, TypeError) as error:
        print(json.dumps({"status": "REFUSED", "native_qualification": "NOT_RUN",
                          "reason": str(error)}, ensure_ascii=False))
        return 2
    print(json.dumps(receipt, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
