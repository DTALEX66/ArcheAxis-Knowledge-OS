"""Real Mac Intel Host compile only; no runtime staging, signing, launch, or package."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[3]
TAURI = ROOT / "src-tauri"
TARGET = "x86_64-apple-darwin"


def run(*args, cwd=ROOT, env=None):
    return subprocess.check_output(args, cwd=cwd, env=env, text=True, encoding="utf-8").strip()


def git(*args):
    return run("git", "-C", str(ROOT), *args)


def regular_under(path: Path, parent: Path) -> Path:
    path = Path(path)
    resolved = path.resolve(strict=True)
    if not path.is_absolute() or resolved != path or not resolved.is_relative_to(parent):
        raise ValueError("diagnostic path outside canonical root")
    return resolved


def merge_patch(target, patch):
    # RFC 7396, also the semantics of pinned Tauri json_patch::merge.
    if not isinstance(patch, dict):
        return patch
    target = dict(target) if isinstance(target, dict) else {}
    for key, value in patch.items():
        if value is None:
            target.pop(key, None)
        else:
            target[key] = merge_patch(target.get(key), value)
    return target


def diagnostic_overlay(dist: Path, tauri: Path = TAURI):
    relative = os.path.relpath(dist, tauri).replace(os.sep, "/")
    if Path(relative).is_absolute() or ":" in relative or (tauri / relative).resolve(strict=True) != dist:
        raise ValueError("invalid routed frontend directory")
    patch = {
        "build": {"frontendDist": relative},
        "bundle": {
            "active": False,
            "resources": None,
            "externalBin": [],
            "macOS": {"frameworks": []},
        },
    }
    base = json.loads((tauri / "tauri.conf.json").read_text(encoding="utf-8"))
    mac = json.loads((tauri / "tauri.macos.conf.json").read_text(encoding="utf-8"))
    production = merge_patch(base, mac)
    diagnostic = merge_patch(production, patch)
    if (diagnostic["app"] != production["app"] or diagnostic["identifier"] != production["identifier"]
            or diagnostic["version"] != production["version"] or diagnostic["productName"] != production["productName"]
            or diagnostic["build"] != {**production["build"], "frontendDist": relative}
            or diagnostic["bundle"]["active"] is not False
            or "resources" in diagnostic["bundle"] or diagnostic["bundle"]["externalBin"]
            or diagnostic["bundle"]["macOS"]["frameworks"]):
        raise ValueError("diagnostic overlay changed production identity, ACL, or unrelated build fields")
    return patch, diagnostic


def frontend_build(commit: str, tree: str, env: dict[str, str]):
    # The exact canonical producer runs real tsc + Vite and emits its own receipt.
    markers = []
    with subprocess.Popen(
        ["npm", "--prefix", "frontend", "run", "build"], cwd=ROOT, env=env,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
        errors="strict", bufsize=1,
    ) as process:
        assert process.stdout is not None
        for line in process.stdout:
            print(line, end="", flush=True)
            matched = re.fullmatch(r"\[frontend\] receipt=(.+); dist=(.+)\r?\n?", line)
            if matched:
                markers.append((Path(matched[1]), Path(matched[2])))
        if process.wait() != 0:
            raise RuntimeError("canonical frontend build failed; no Rust diagnostic attempted")
    if len(markers) != 1:
        raise ValueError("canonical frontend receipt identity unavailable")
    receipt_path, reported_dist = markers[0]
    runs = ROOT / ".project-local" / "runs"
    receipt_path = regular_under(receipt_path, runs)
    if not receipt_path.is_file() or receipt_path.name != "frontend-build.json" or receipt_path.parent.name != "artifacts":
        raise ValueError("unexpected frontend receipt")
    receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
    dist = regular_under(Path(receipt["frontend_dist"]), runs)
    run_root = regular_under(Path(receipt["run_root"]), runs)
    if (receipt.get("schema") != "archeaxis.frontend-build/v1" or receipt.get("mode") != "build"
            or receipt.get("exit_code") != 0 or receipt.get("source_consistent") is not True
            or receipt.get("source_commit") != commit or receipt.get("source_tree") != tree
            or receipt.get("source_patch_sha256") != receipt.get("source_patch_sha256_after")
            or Path(receipt["worktree_root"]) != ROOT or receipt_path.parent.parent != run_root
            or dist != reported_dist or dist != receipt_path.parent / "frontend-dist"
            or not dist.is_dir() or not (dist / "index.html").is_file()):
        raise ValueError("frontend receipt does not qualify exact routed assets")
    if git("rev-parse", "HEAD") != commit or git("rev-parse", "HEAD^{tree}") != tree or git("status", "--porcelain"):
        raise ValueError("source changed during frontend build")
    return receipt_path, dist


def digest(path: Path):
    h = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


# This pinned Tauri build writes into gen/schemas even when Cargo outputs
# are routed separately. Keep generation inside an exact detached worktree.
# A target-specific IDE schema is an output, not an input or ACL grant.
MAC_SCHEMA = "src-tauri/gen/schemas/macOS-schema.json"
DESKTOP_SCHEMA = "src-tauri/gen/schemas/desktop-schema.json"
SCHEMA_PATHS = (MAC_SCHEMA, DESKTOP_SCHEMA, "src-tauri/gen/schemas/windows-schema.json",
                "src-tauri/gen/schemas/acl-manifests.json",
                "src-tauri/gen/schemas/capabilities.json")


def raw_status(root):
    return subprocess.check_output(
        ["git", "-C", str(root), "status", "--porcelain=v1", "-z", "--untracked-files=all"],
        cwd=root)


def exact_source(root, commit, tree):
    if (run("git", "-C", str(root), "rev-parse", "HEAD") != commit
            or run("git", "-C", str(root), "rev-parse", "HEAD^{tree}") != tree):
        raise ValueError("Host compilation source identity changed")


def schema_snapshot(root):
    result = {}
    for rel in SCHEMA_PATHS:
        path = root / rel
        if any(p.is_symlink() for p in (path, path.parent, path.parent.parent, path.parent.parent.parent)):
            raise ValueError("linked generated schema path")
        if not path.exists():
            result[rel] = None
            continue
        regular_under(path, root)
        if not path.is_file() or path.stat().st_nlink != 1:
            raise ValueError("nonregular generated schema path")
        result[rel] = digest(path)
    return result


def verify_host_generation(root, commit, tree, before):
    status = raw_status(root)
    after = schema_snapshot(root)
    entries = [x for x in status.split(b"\0") if x]
    print(json.dumps({"host_generation": {"before": before, "after": after,
                     "status_entries": [os.fsdecode(x) for x in entries]}}), flush=True)
    exact_source(root, commit, tree)
    # The pinned builder writes these two other JSON files too. A change to
    # either may be legitimate on a different target, but needs separate
    # semantic review; never waive a change to runtime permissions here.
    for rel in SCHEMA_PATHS:
        if rel not in (MAC_SCHEMA, DESKTOP_SCHEMA) and before[rel] != after[rel]:
            raise ValueError("tracked ACL/capability or other schema drift requires review")
    new_mac = b"?? " + MAC_SCHEMA.encode("ascii")
    desktop_change = b" M " + DESKTOP_SCHEMA.encode("ascii")
    allowed = {new_mac, desktop_change}
    if (before[MAC_SCHEMA] is not None or before[DESKTOP_SCHEMA] is None
            or set(entries) - allowed or len(entries) != len(set(entries))
            or new_mac not in entries or after[MAC_SCHEMA] is None
            or (before[DESKTOP_SCHEMA] != after[DESKTOP_SCHEMA]) != (desktop_change in entries)):
        raise ValueError("unexpected source/output changes during Host compilation")
    mac_bytes = (root / MAC_SCHEMA).read_bytes()
    desktop_bytes = (root / DESKTOP_SCHEMA).read_bytes()
    if mac_bytes != desktop_bytes or after[MAC_SCHEMA] != after[DESKTOP_SCHEMA]:
        raise ValueError("Mac target schema does not match its generated desktop projection")
    parsed = json.loads(mac_bytes)
    if (not isinstance(parsed, dict) or parsed.get("title") != "CapabilityFile"
            or parsed.get("$schema") != "http://json-schema.org/draft-07/schema#"
            or not isinstance(parsed.get("anyOf"), list) or not parsed["anyOf"]
            or not isinstance(parsed.get("definitions"), dict) or not parsed["definitions"]):
        raise ValueError("unexpected generated Tauri capability schema structure")
    print(json.dumps({"generated_ide_schema": {"mac_equals_desktop": True,
              "sha256": after[MAC_SCHEMA], "tracked_acl_and_capabilities_unchanged": True,
              "desktop_changed": desktop_change in entries}}), flush=True)
    return after


def main():
    if sys.platform != "darwin" or platform.machine() != "x86_64":
        raise ValueError("diagnostic requires native Intel Mac hardware")
    commit = git("rev-parse", "HEAD")
    tree = git("rev-parse", "HEAD^{tree}")
    if git("status", "--porcelain"):
        raise ValueError("diagnostic requires an exact clean checkout")
    env = dict(os.environ)
    # No signed product or real runtime is requested. Do not fabricate their identity.
    for key in ("ARCHEAXIS_MAC_SIGNING_TEAM_ID", "ARCHEAXIS_MAC_RUNTIME_MANIFEST_SHA256",
                "AAOS_MAC_KEYCHAIN_ACCESS_GROUP", "TAURI_CONFIG", "ARCHEAXIS_FRONTEND_DIST",
                "ARCHEAXIS_FRONTEND_BUILD_CONTEXT"):
        env.pop(key, None)
    receipt_path, dist = frontend_build(commit, tree, env)
    exact_source(ROOT, commit, tree)
    if raw_status(ROOT):
        raise ValueError("canonical source is not clean after frontend build")
    canonical_schemas = schema_snapshot(ROOT)
    # Exact Mac SDK tools used by the project's existing build.rs. No mock binary.
    print(run("xcrun", "--sdk", "macosx", "--show-sdk-path"), flush=True)
    for tool in ("clang", "ar"):
        print(run("xcrun", "--sdk", "macosx", "--find", tool), flush=True)
    runner_temp = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="aaos-host-compile-", dir=runner_temp) as temporary:
        scratch = Path(temporary)
        worktree = scratch / "source"
        target = scratch / "target"
        # A real detached exact Git worktree retains repository-relative path
        # dependencies. No build step is permitted to edit the canonical checkout.
        subprocess.run(["git", "-C", str(ROOT), "worktree", "add", "--detach",
                        str(worktree), commit], check=True)
        try:
            exact_source(worktree, commit, tree)
            if raw_status(worktree):
                raise ValueError("detached compile worktree is not clean")
            before = schema_snapshot(worktree)
            if before != canonical_schemas:
                raise ValueError("detached schema inputs differ from canonical checkout")
            tauri = worktree / "src-tauri"
            patch, effective = diagnostic_overlay(dist, tauri)
            print(json.dumps({"diagnostic_scope": "native_host_compile_only", "source_commit": commit,
                             "source_tree": tree, "frontend_receipt_sha256": digest(receipt_path),
                             "frontend_dist": str(dist), "overlay": patch,
                             "effective_bundle": effective["bundle"], "production_stage": "HOLD_NOT_RUN",
                             "detached_compile_input": True}, ensure_ascii=False), flush=True)
            env["CARGO_TARGET_DIR"] = str(target)
            env["ARCHEAXIS_FRONTEND_DIST"] = str(dist)
            env["TAURI_CONFIG"] = json.dumps(patch, separators=(",", ":"))
            subprocess.run(["cargo", "build", "--release", "--locked", "--features", "custom-protocol",
                            "--manifest-path", str(tauri / "Cargo.toml"), "--target", TARGET],
                           cwd=worktree, env=env, check=True)
            host = target / TARGET / "release" / "ArcheAxis"
            if not host.is_file() or host.stat().st_size <= 0 or run("lipo", "-archs", str(host)) != "x86_64":
                raise ValueError("linked Host binary architecture unconfirmed")
            print(run("file", "-b", str(host)), flush=True)
            print(run("otool", "-L", str(host)), flush=True)
            generated = verify_host_generation(worktree, commit, tree, before)
            exact_source(ROOT, commit, tree)
            if raw_status(ROOT) or schema_snapshot(ROOT) != canonical_schemas:
                raise ValueError("canonical source changed outside detached compile worktree")
            print(json.dumps({"result": "UNSIGNED_UNBUNDLED_HOST_LINKED", "target": TARGET,
                             "host_sha256": digest(host), "host_bytes": host.stat().st_size,
                             "generated_ide_schema_sha256": generated[MAC_SCHEMA],
                             "canonical_source_clean": True,
                             "runtime_staging": "NOT_RUN", "signing": "NOT_RUN", "launch": "NOT_RUN",
                             "distribution": "HOLD"}), flush=True)
        finally:
            # Only this newly created, private CI worktree is disposable.
            subprocess.run(["git", "-C", str(ROOT), "worktree", "remove", "--force",
                            str(worktree)], check=True)


if __name__ == "__main__":
    main()
