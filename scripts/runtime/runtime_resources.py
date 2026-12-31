"""Read-only formal runtime member/namespace validation shared by builder and assembler.

No cleanup, installation, execution or runtime-journey qualification occurs here.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import stat
import sys
from contextlib import suppress
from pathlib import Path, PurePosixPath

if __package__:
    from . import dev
else:
    import dev

RESOURCES = {"runtime", "core", "workers", "shared", "worker-profile.json",
             "start-backend.py", "start-backend.cmd", "backend-runtime-manifest.json",
             "vcruntime140.dll", "vcruntime140_1.dll"}
SHA = re.compile(r"[0-9a-f]{64}\Z")
LMSTUDIO_DIRECTORY = "workers/machine/lmstudio-sdk"
BUNDLED_MACHINE = "machine/worker_machine_bundled.py"
# Digest of sorted UTF-8 member names, NUL and binary SHA-256 for the
# 12 official npm tarballs pinned by config/model-profiles/lm-studio-sdk.
LMSTUDIO_NPM_TREE = "79b8d6846bb346f0b63102bdbe1f66072ad75ef7afff0309a930c05333587c93"
MAX_OPENMAIC_MANIFEST_BYTES = 16 * 1024 * 1024
FIXED_WEBVIEW2_MANIFEST_SHA256 = "0c13ae51078ed46fb68008a28cd35c0f65e1f51a8197e42cbc668abfb370c573"
# Retain readback of previously sealed inventories of the same Microsoft CAB.
LEGACY_FIXED_WEBVIEW2_MANIFEST_SHA256 = "d465623969d3ba9ac271deb6fb81865007261e20c93dd723ff65c38144bc89f7"
# Public file shipped by the already qualified locked FastAPI distribution.
# This exception never authorizes a native agent directory or changed bytes.
PUBLIC_UPSTREAM_FILES = {
    "runtime/Lib/site-packages/fastapi/.agents/skills/fastapi/SKILL.md": {
        "bytes": 13665, "sha256": "833e99b101b657690f44e9d6cab5d77b6b31dbf477e1fb64b5b7b8da27095917"},
}


def native(path: Path) -> str:
    text = os.fspath(path)
    return "\\\\?\\" + text if os.name == "nt" and not text.startswith("\\\\?\\") else text


def checked(path: Path) -> Path:
    path = dev.safe_path(path)
    for part in (*reversed(path.parents), path):
        try:
            info = os.lstat(native(part))
        except FileNotFoundError:
            continue
        if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
            raise ValueError("Linked candidate path rejected")
    return path


def digest(path: Path) -> str:
    with open(native(path), "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def relative_path(value: str) -> str:
    if not isinstance(value, str) or not value or "\\" in value or ":" in value:
        raise ValueError("Invalid relative member path")
    parsed = PurePosixPath(value)
    if parsed.is_absolute() or parsed.as_posix() != value or any(p in {".", ".."} for p in parsed.parts):
        raise ValueError("Unsafe or noncanonical member path")
    if value not in PUBLIC_UPSTREAM_FILES and any(
            p.casefold() in {".git", ".codex", ".hermes", ".ssh", ".agents", ".env"}
            or p.casefold().startswith(".env.") for p in parsed.parts):
        raise ValueError("Private material is not a candidate input")
    return value


def regular(path: Path, *, cargo_host: bool = False) -> Path:
    path = checked(path)
    info = os.lstat(native(path))
    cargo_pair = False
    if cargo_host and info.st_nlink == 2 and path.parent.name == "release":
        alias = checked(path.parent / "deps" / path.name)
        with suppress(FileNotFoundError):
            cargo_pair = os.path.samestat(info, os.lstat(native(alias)))
    if not stat.S_ISREG(info.st_mode) or (info.st_nlink != 1 and not cargo_pair):
        raise ValueError(f"Expected an independent regular file: {path}")
    return path


def file_metadata(info) -> dict:
    """Public, bounded lstat evidence; no following a redirect or content dump."""
    return {name: getattr(info, name, None) for name in (
        "st_mode", "st_nlink", "st_dev", "st_ino", "st_size", "st_mtime_ns", "st_ctime_ns",
        "st_file_attributes", "st_reparse_tag")}


def opened_file_matches(stream, planned: dict) -> bool:
    info = os.fstat(stream.fileno())
    # On Windows fstat and path-lstat expose different permission bits/ctime
    # semantics. Compare the actual file ID/type and bytes here; compare full
    # path-lstat metadata with itself before/after the operation as well.
    return stat.S_IFMT(info.st_mode) == stat.S_IFMT(planned["st_mode"]) and all(
        getattr(info, key, None) == planned[key] for key in (
            "st_dev", "st_ino", "st_nlink", "st_size", "st_mtime_ns", "st_file_attributes", "st_reparse_tag"))


def _core_link_paths(path: Path) -> dict:
    """Ask Windows for this file's exact names, never scan a Cargo deps tree."""
    if os.name != "nt":
        raise ValueError("Core hardlink name enumeration is only supported on Windows")
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    first, next_name, close = kernel.FindFirstFileNameW, kernel.FindNextFileNameW, kernel.FindClose
    first.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD), wintypes.LPWSTR]
    first.restype = wintypes.HANDLE
    next_name.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD), wintypes.LPWSTR]
    next_name.restype = wintypes.BOOL
    close.argtypes, close.restype = [wintypes.HANDLE], wintypes.BOOL
    # A bounded maximum Windows path buffer; MORE_DATA fails closed, never retries without a bound.
    buffer = ctypes.create_unicode_buffer(32768)
    length = wintypes.DWORD(len(buffer))
    handle = first(native(path), 0, ctypes.byref(length), buffer)
    if handle == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    names = []
    try:
        names.append(buffer.value)
        while True:
            length.value = len(buffer)
            if not next_name(handle, ctypes.byref(length), buffer):
                error = ctypes.get_last_error()
                if error != 38:  # ERROR_HANDLE_EOF, including after the second name.
                    raise ctypes.WinError(error)
                break
            if len(names) == 2:
                raise ValueError("Core file has more than two hardlink names")
            names.append(buffer.value)
    finally:
        error = sys.exc_info()[1]
        if not close(handle):
            failure = ctypes.WinError(ctypes.get_last_error())
            if error is not None:
                error.add_note("Core hardlink FindClose also failed: " + str(failure))
            else:
                raise failure
    paths = []
    for name in names:
        if (not re.fullmatch(r"[A-Za-z]:\\", path.anchor) or not name.startswith("\\")
                or name.startswith("\\\\") or ":" in name or "/" in name
                or any(part in {".", "..", ""} for part in name[1:].split("\\"))):
            raise ValueError("Unexpected volume-relative Core hardlink name")
        paths.append(Path(path.anchor + name[1:]))
    return {"paths": paths, "raw_names": names, "method": "WIN32_EXACT_FILE_NAMES"}


def core_identity(path: Path, cargo_root: Path) -> dict:
    """Admit only the canonical Windows Core's exact two-name Cargo output pair.

    This is observed source admission, not a qualified Core build receipt. Host's
    existing same-name rule and generic independent-file rules remain separate.
    """
    path, cargo_root = checked(path), checked(cargo_root)
    if path != cargo_root / "release/archeaxis-api.exe":
        raise ValueError("Core hardlink is outside the canonical Cargo release path")
    info = os.lstat(native(path))
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 2:
        raise ValueError("Cargo Core requires exactly two regular hardlink names")
    observed = _core_link_paths(path)
    names, raw_names = observed["paths"], observed["raw_names"]
    if (len(names) != 2 or len(raw_names) != 2 or len(set(names)) != 2 or path not in names
            or len({name.casefold() for name in raw_names}) != 2):
        raise ValueError("Cargo Core hardlink enumeration differs from the declared source")
    # FindFirst/NextFileName make no ordering promise. Preserve original string
    # contents in a stable order so a repeated observation has the same identity.
    raw_names = sorted(raw_names, key=str.casefold)
    pair = next(name for name in names if name != path)
    if not pair.is_relative_to(cargo_root):
        raise ValueError("Cargo Core pair is outside the Cargo root")
    relative_pair = pair.relative_to(cargo_root)
    if pair.parent != path.parent / "deps" and not re.fullmatch(
        r"release/build/archeaxis-api/[0-9a-f]{16}/out", relative_pair.parent.as_posix()
    ):
        raise ValueError(f"Unexpected Cargo Core output directory: {relative_pair.as_posix()}")
    if not re.fullmatch(r"archeaxis[-_]api(?:-[0-9a-f]{16})?\.exe", pair.name):
        raise ValueError(f"Unexpected Cargo Core binary basename: {relative_pair.as_posix()}")
    pair = checked(pair)
    other = os.lstat(native(pair))
    if (not stat.S_ISREG(other.st_mode) or other.st_nlink != 2
            or not os.path.samestat(info, other)):
        raise ValueError("Cargo Core pair must have the exact same file identity")
    sha = hashlib.sha256()
    with open(native(path), "rb") as stream:
        if not opened_file_matches(stream, file_metadata(info)):
            raise ValueError("Cargo Core changed while opening its source")
        remaining = info.st_size
        while remaining:
            chunk = stream.read(min(remaining, 1024 * 1024))
            if not chunk:
                raise ValueError("Cargo Core shorter than observed")
            sha.update(chunk)
            remaining -= len(chunk)
        if stream.read(1):
            raise ValueError("Cargo Core grew beyond observed size")
    if (file_metadata(os.lstat(native(path))) != file_metadata(info)
            or file_metadata(os.lstat(native(pair))) != file_metadata(other)):
        raise ValueError("Cargo Core source pair changed while reading")
    return {"bytes": info.st_size, "sha256": sha.hexdigest(), "cargo_core": {
        "source": str(path), "cargo_root": str(cargo_root), "pair": str(pair),
        "source_metadata": file_metadata(info), "pair_metadata": file_metadata(other),
        "link_names": raw_names, "enumeration": observed["method"],
        "qualification": "OBSERVED_CARGO_OUTPUT_NOT_QUALIFIED_BUILD"}}


def inventory(root: Path) -> set[str]:
    checked(root)
    result = set()
    def fail(error):
        raise error
    for directory, dirs, files in os.walk(native(root), onerror=fail, followlinks=False):
        relative = Path(directory).relative_to(Path(native(root)))
        for name in dirs:
            checked(root / relative / name)
        for name in files:
            path = regular(root / relative / name)
            result.add(path.relative_to(root).as_posix())
    return result


def verify_members(root: Path, members: dict) -> None:
    if not isinstance(members, dict) or not members:
        raise ValueError("Missing member manifest")
    folded = set()
    for name, row in members.items():
        relative_path(name)
        if name.casefold() in folded:
            raise ValueError("Case-insensitive duplicate member")
        folded.add(name.casefold())
        if (not isinstance(row, dict) or type(row.get("bytes")) is not int
                or row["bytes"] < 0 or not isinstance(row.get("sha256"), str)
                or not SHA.fullmatch(row["sha256"])):
            raise ValueError("Invalid member identity")
        if name in PUBLIC_UPSTREAM_FILES and row != PUBLIC_UPSTREAM_FILES[name]:
            raise ValueError("Public upstream exception bytes changed")
        path = regular(root / name)
        if os.stat(native(path)).st_size != row["bytes"] or digest(path) != row["sha256"]:
            raise ValueError(f"Member identity mismatch: {name}")


def verify_worker_contract(root: Path, members: dict, backend: dict | None = None) -> None:
    profile = json.loads(regular(root / "worker-profile.json").read_text(encoding="utf-8"))
    routes = json.loads(regular(root / "workers/routes.json").read_text(encoding="utf-8"))
    if (profile.get("schema") != "archeaxis.worker-profile/v1"
            or routes.get("schema") != "archeaxis.worker-routes/v1"
            or profile.get("python") not in {"runtime/python.exe", "runtime/python/python.exe"}
            or profile.get("script") != "workers/transport/text_ndjson.py"
            or profile.get("staging") != "data/worker-staging"):
        raise ValueError("Invalid formal worker launch contract")
    required = {profile["python"], profile["script"], "core/archeaxis-api.exe", "workers/routes.json"}
    for name in ("vcruntime140.dll", "vcruntime140_1.dll"):
        copies = [prefix + name for prefix in ("", "core/", "runtime/")]
        required.update(copies)
        if not all(member in members for member in copies):
            raise ValueError("Required app-local VC runtime copy absent")
        identities = [(members[member].get("bytes"), members[member].get("sha256")) for member in copies]
        if any(identity != identities[0] for identity in identities[1:]):
            raise ValueError("App-local VC runtime copies differ from runtime donor")
    expected = verify_worker_route_bindings(profile, routes, members, required)
    if backend is not None:
        automatic = backend.get("lmstudio_sdk", {}).get("default_machine_worker")
        bundled = "workers/" + BUNDLED_MACHINE
        if (expected.get("machine.answer") == bundled) != (automatic == bundled):
            raise ValueError("Bundled machine route differs from SDK declaration")


def verify_worker_route_bindings(profile: dict, routes: dict, members: dict, required: set[str]) -> dict:
    """Share the installed route/profile/member identity check across platforms."""
    mapping = routes.get("routes")
    if not isinstance(mapping, dict) or not mapping:
        raise ValueError("Missing native worker routes")
    expected = {}
    for capability, scripts in mapping.items():
        if not isinstance(capability, str) or not isinstance(scripts, list) or not scripts:
            raise ValueError("Invalid native worker route")
        for script in scripts:
            required.add("workers/" + relative_path(script))
        expected[capability] = "workers/" + scripts[0]
    observed = {}
    for row in profile["routes"]:
        if row["capability"] in observed:
            raise ValueError("Duplicate worker profile route")
        observed[row["capability"]] = relative_path(row["script"])
    if observed != expected or not required.issubset(members):
        raise ValueError("Native/profile routes differ or worker input absent")
    return expected


def npm_tree_digest(rows: dict) -> str:
    digest = hashlib.sha256()
    for name, row in sorted(rows.items()):
        digest.update(name.encode("utf-8") + b"\0" + bytes.fromhex(row["sha256"]))
    return digest.hexdigest()


def bundled_machine_routes(native_document: dict, available_workers: set[str] | None = None) -> tuple[dict, list[dict]]:
    """Bind the same installed worker in both native and standalone launch contracts."""
    routes = native_document.get("routes")
    if (native_document.get("schema") != "archeaxis.worker-routes/v1" or not isinstance(routes, dict)
            or routes.get("machine.answer") not in (["machine/worker_machine_answer.py"], [BUNDLED_MACHINE])):
        raise ValueError("Bundled SDK requires a registered machine.answer worker")
    updated = {}
    profile = []
    for capability, scripts in routes.items():
        if not isinstance(scripts, list) or not scripts:
            raise ValueError("Invalid bundled worker route")
        candidates = [BUNDLED_MACHINE] if capability == "machine.answer" else [relative_path(s) for s in scripts]
        if available_workers is not None:
            candidates = [s for s in candidates if s in available_workers]
        if candidates:
            updated[capability] = candidates
            profile.append({"capability": capability, "script": "workers/" + candidates[0]})
    if "machine.answer" not in updated:
        raise ValueError("Bundled SDK entry is absent from the worker copy plan")
    return {**native_document, "routes": updated}, sorted(profile, key=lambda row: row["capability"])


def lmstudio_sdk_manifest(included: bool, *, automatic: bool = False) -> dict:
    if not included:
        return {"status": "not_included"}
    return {**({"default_machine_worker": "workers/" + BUNDLED_MACHINE} if automatic else {}),
            "status": "included", "version": "2.0.0", "node": "workers/openmaic/node.exe",
            "sdk_root": f"{LMSTUDIO_DIRECTORY}/node_modules/@lmstudio/sdk",
            "npm_lock": f"{LMSTUDIO_DIRECTORY}/package-lock.json", "npm_tree_sha256": LMSTUDIO_NPM_TREE}


def verify_lmstudio_sdk_contract(backend: dict, members: dict) -> None:
    prefix = LMSTUDIO_DIRECTORY + "/"
    sdk = {name[len(prefix):]: row for name, row in members.items() if name.startswith(prefix)}
    claim = backend.get("lmstudio_sdk")
    if not sdk:
        if "lmstudio_sdk" in backend and claim != lmstudio_sdk_manifest(False):
            raise ValueError("LM Studio SDK claim without SDK files")
        return
    if claim not in (lmstudio_sdk_manifest(True), lmstudio_sdk_manifest(True, automatic=True)):
        raise ValueError("LM Studio SDK manifest does not identify the bundled npm closure")
    for name in ("package-lock.json", "package.json"):
        if sdk.pop(name, None) is None:
            raise ValueError("LM Studio SDK npm provenance missing")
    required = (claim["node"], "workers/machine/worker_machine_answer.py",
                "workers/machine/worker_machine_fast_local.py", "workers/machine/lmstudio_structured.mjs")
    if "default_machine_worker" in claim:
        required += (claim["default_machine_worker"],)
    if (not all(name in members for name in required)
            or backend.get("openmaic_scene_build", {}).get("status") != "INCLUDED"
            or npm_tree_digest(sdk) != LMSTUDIO_NPM_TREE):
        raise ValueError("Incomplete or modified LM Studio SDK runtime")


def verify_openmaic_contract(backend: dict, members: dict) -> None:
    """Check the optional fixed closure identities before reading member bytes.

    The Node digest binds the selected artifact, not its origin, licensing
    provenance, Core compatibility, or actual execution.
    """
    if "openmaic_scene_build" not in backend:  # Existing manifests predate this capability.
        return
    selected = backend["openmaic_scene_build"]
    if not isinstance(selected, dict) or set(selected) != {"status", "node_sha256"}:
        raise ValueError("Invalid OpenMAIC runtime declaration")
    if selected.get("status") == "NOT_INCLUDED":
        if selected.get("node_sha256") is not None:
            raise ValueError("Unexpected Node identity for absent OpenMAIC")
        return
    node_sha = selected.get("node_sha256")
    if selected.get("status") != "INCLUDED" or not isinstance(node_sha, str) or not SHA.fullmatch(node_sha):
        raise ValueError("Invalid OpenMAIC runtime identity")
    prefix = "workers/openmaic/"
    expected = {
        prefix + "scene-build-worker.mjs": "c4a2dad9c96ebd13aa20827410227d2650cda0dac80e3a3927968d1e024779e9",
        prefix + "vendor/generation-0.3.28/scene-builder.ts": "e550ed528f9a017ea0fa1f9cc4a01f7eb22d541d5ada067967d3434393d1bf0a",
        prefix + "vendor/generation-0.3.28/nanoid.mjs": "d5d678dfcecc9a4c0f4dae6555c30b4d0ef41a87b00d4d16d744f31ddae6c16e",
        prefix + "vendor/generation-0.3.28/LICENSE": "ba252563743227138231604c9138dd400faca5a10c3cf206b466e5466c565a19",
        prefix + "vendor/generation-0.3.28/UPSTREAM.md": "83962cee94daba3596fba378867756981c87a8bd7839ced586510643c113d579",
        prefix + "node.exe": node_sha,
    }
    required = set(expected) | {prefix + "NODE-LICENSE"}
    if not required.issubset(members) or any(
        not isinstance(members[name], dict) or members[name].get("sha256") != sha
        for name, sha in expected.items()
    ):
        raise ValueError("OpenMAIC fixed runtime closure is missing or changed")
    if any(not isinstance(members[name], dict) or type(members[name].get("bytes")) is not int
           or members[name]["bytes"] <= 0 for name in required):
        raise ValueError("OpenMAIC runtime closure has an empty member")
    if members[prefix + "node.exe"]["bytes"] > 512 * 1024 * 1024 or members[prefix + "NODE-LICENSE"]["bytes"] > 1_000_000:
        raise ValueError("OpenMAIC runtime member exceeds host limit")


def parse_backend_manifest(raw: str | bytes) -> dict:
    def unique_object(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("Duplicate backend manifest field")
            result[key] = value
        return result

    def reject_constant(_value):
        raise ValueError("Non-finite backend manifest number")

    raw_bytes = raw.encode("utf-8") if isinstance(raw, str) else raw
    value = json.loads(raw_bytes.decode("utf-8"), object_pairs_hook=unique_object, parse_constant=reject_constant)
    if not isinstance(value, dict):
        raise ValueError("Invalid backend manifest")
    choice = value.get("openmaic_scene_build")
    if (isinstance(choice, dict) and choice.get("status") == "INCLUDED"
            and len(raw_bytes) > MAX_OPENMAIC_MANIFEST_BYTES):
        raise ValueError("OpenMAIC backend manifest exceeds host limit")
    return value


def verify_fixed_webview2(root: Path) -> dict:
    """Qualify the desktop dependency separately from backend-only staging."""
    directory = checked(root / "runtime/webview2")
    manifest = regular(directory / "aaos-fixed-runtime-manifest.json")
    if digest(manifest) not in {FIXED_WEBVIEW2_MANIFEST_SHA256, LEGACY_FIXED_WEBVIEW2_MANIFEST_SHA256}:
        raise ValueError("fixed WebView2 manifest identity mismatch")
    data = json.loads(manifest.read_text(encoding="utf-8"))
    if data.get("schema") != "archeaxis.official-fixed-runtime-files/v1":
        raise ValueError("unrecognized fixed WebView2 manifest")
    files = {}
    for row in data["files"]:
        name = relative_path(row["path"])
        if name.casefold() in {p.casefold() for p in files}:
            raise ValueError("duplicate fixed WebView2 member")
        files[name] = {"bytes": row["bytes"], "sha256": row["sha256"]}
    if not {"msedgewebview2.exe", "msedge.dll"}.issubset(files):
        raise ValueError("missing fixed WebView2 executable")
    verify_members(directory, files)
    if inventory(directory) != set(files) | {manifest.name}:
        raise ValueError("unmanifested fixed WebView2 resource")
    return {"version": data["version"], "path": "runtime/webview2",
            "manifest_sha256": digest(manifest),
            "executable_sha256": files["msedgewebview2.exe"]["sha256"]}


def verify_runtime_resources(root: Path, configured_resources: set[str]) -> dict:
    """Verify the complete formal resource namespace, without modifying any member."""
    if configured_resources != RESOURCES:
        raise ValueError("Formal resource contract changed; update the adapter explicitly")
    root = checked(root)
    runtime_manifest = regular(root / "backend-runtime-manifest.json")
    backend = parse_backend_manifest(runtime_manifest.read_bytes())
    if backend.get("schema") != "archeaxis.backend-runtime/v1":
        raise ValueError("Unrecognized backend manifest")
    members = backend["files"]
    if not isinstance(members, dict) or not members:
        raise ValueError("Missing member manifest")
    for name in members:
        relative_path(name)
        if PurePosixPath(name).parts[0] not in RESOURCES:
            raise ValueError("Backend member outside declared runtime resources")
    verify_openmaic_contract(backend, members)
    verify_lmstudio_sdk_contract(backend, members)
    verify_members(root, members)
    verify_worker_contract(root, members, backend)
    expected = set(members) | {"backend-runtime-manifest.json"}
    observed = set()
    for resource in RESOURCES:
        path = checked(root / resource)
        if path.is_dir():
            observed.update(resource + "/" + name for name in inventory(path))
        else:
            regular(path)
            observed.add(resource)
    if observed != expected:
        raise ValueError("Unmanifested or missing runtime resources")
    return backend
