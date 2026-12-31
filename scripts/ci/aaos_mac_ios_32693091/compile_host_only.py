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


def diagnostic_overlay(dist: Path):
    relative = os.path.relpath(dist, TAURI).replace(os.sep, "/")
    if Path(relative).is_absolute() or ":" in relative or (TAURI / relative).resolve(strict=True) != dist:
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
    base = json.loads((TAURI / "tauri.conf.json").read_text(encoding="utf-8"))
    mac = json.loads((TAURI / "tauri.macos.conf.json").read_text(encoding="utf-8"))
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
    patch, effective = diagnostic_overlay(dist)
    print(json.dumps({"diagnostic_scope": "native_host_compile_only", "source_commit": commit,
                     "source_tree": tree, "frontend_receipt_sha256": digest(receipt_path),
                     "frontend_dist": str(dist), "overlay": patch,
                     "effective_bundle": effective["bundle"], "production_stage": "HOLD_NOT_RUN"},
                    ensure_ascii=False), flush=True)
    # Exact Mac SDK tools used by the project's existing build.rs. No mock binary.
    print(run("xcrun", "--sdk", "macosx", "--show-sdk-path"), flush=True)
    for tool in ("clang", "ar"):
        print(run("xcrun", "--sdk", "macosx", "--find", tool), flush=True)
    runner_temp = Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="aaos-host-compile-", dir=runner_temp) as target:
        env["CARGO_TARGET_DIR"] = target
        env["ARCHEAXIS_FRONTEND_DIST"] = str(dist)
        env["TAURI_CONFIG"] = json.dumps(patch, separators=(",", ":"))
        # cargo build links the real Host/C shim via build.rs; no tauri bundle stage.
        subprocess.run(["cargo", "build", "--release", "--locked", "--features", "custom-protocol",
                        "--manifest-path", str(TAURI / "Cargo.toml"), "--target", TARGET],
                       cwd=ROOT, env=env, check=True)
        host = Path(target) / TARGET / "release" / "ArcheAxis"
        if not host.is_file() or host.stat().st_size <= 0 or run("lipo", "-archs", str(host)) != "x86_64":
            raise ValueError("linked Host binary architecture unconfirmed")
        print(run("file", "-b", str(host)), flush=True)
        print(run("otool", "-L", str(host)), flush=True)
        if git("rev-parse", "HEAD") != commit or git("rev-parse", "HEAD^{tree}") != tree or git("status", "--porcelain"):
            raise ValueError("source changed during Host compilation")
        print(json.dumps({"result": "UNSIGNED_UNBUNDLED_HOST_LINKED", "target": TARGET,
                         "host_sha256": digest(host), "host_bytes": host.stat().st_size,
                         "runtime_staging": "NOT_RUN", "signing": "NOT_RUN", "launch": "NOT_RUN",
                         "distribution": "HOLD"}), flush=True)


if __name__ == "__main__":
    main()
