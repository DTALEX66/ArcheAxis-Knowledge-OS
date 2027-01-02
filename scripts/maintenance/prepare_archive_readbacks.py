#!/usr/bin/env python3
"""Stage exact public archival readback evidence, without fetching asset payloads.

Inputs are explicitly supplied connector exports; no network, Git history rewrite
or automatic fallback fetch. Only ignored project-local evidence files can be
created. A missing archive object or mismatched metadata stays a hard failure.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
from pathlib import Path

if __package__:
    from .check_repository_governance import check_tree_metadata
else:
    from check_repository_governance import check_tree_metadata

ROOT = Path(__file__).resolve().parents[2]
TRUTH_SNAPSHOT = {
    "original_path": "docs/truth/README.md",
    "archive_path": "docs/history/repository-consolidation-20261019/navigation-before/docs/truth/README.md",
    "bytes": 8077,
    "sha256": "07e12bd43a4cd0c7656c9970d0c52cec17addd5c63d3fbf685f8e7b563785bc5",
    "baseline_commit": "5d813f4ebcc4f88a42414bfd77f7898ae18ac220",
}
TRUTH_BLOB = "41ece77a49180f9736e2014bbffab91718e9bbea"
TRUTH_PUBLIC_ARCHIVE = "77c6f9df4f51b62b98fbf067bc820bf406de4977"
TRUTH_CACHE = ".project-local/cache/archive-readbacks/" + TRUTH_BLOB + ".md"
ARCHIVE_COMMIT = "32d268680d359ecbe1ea754d81e3b11d80b4ac8f"
ARCHIVE_PREFIX = "docs/history/repository-governance-20261226/snapshots/candidate-53429a6a/assets/astryn-full"
ARCHIVE_TREE = "2c5fc760c263c74c75b5ecbb4aeb9cce71d4a5ec"
TREE_CACHE = ".project-local/cache/archive-trees/" + ARCHIVE_TREE + ".json"
METADATA_SHA256 = "7b5e3eec49b98b74e7e0c4ba06f7b5dd6c095398440149c99ac3ab0bc1476042"
METADATA_BYTES = 79384
LOCATOR = "docs/current/AAOS-ARCHIVED-ASSET-LOCATORS-20261226.json"
LOCATOR_SHA256 = "9d130acbe52b2f5060b69c118ff31403c7892078993a8822993000e18d1e1a81"


def _git(root: Path, *args: str) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        ["git", "-c", "protocol.allow=never", "-C", str(root), *args],
        env={**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_NO_REPLACE_OBJECTS": "1",
             "GIT_OPTIONAL_LOCKS": "0"},
        capture_output=True, check=False, timeout=60,
    )


def _safe_path(root: Path, relative: str) -> Path:
    """Fixed relative path with no redirecting components."""
    path = root
    for part in Path(relative).parts:
        if part in ("", ".", "..") or Path(part).is_absolute():
            raise ValueError("unsafe readback path")
        path = path / part
        if path.is_symlink():
            raise ValueError("readback path must not be a symlink")
    if not path.resolve().is_relative_to(root):
        raise ValueError("readback path escapes worktree")
    return path


def _truth_bytes(raw: bytes) -> bytes:
    blob = hashlib.sha1(b"blob " + str(len(raw)).encode("ascii") + b"\0" + raw).hexdigest()
    if (len(raw) != TRUTH_SNAPSHOT["bytes"]
            or hashlib.sha256(raw).hexdigest() != TRUTH_SNAPSHOT["sha256"] or blob != TRUTH_BLOB):
        raise ValueError("historical truth README bytes do not match the fixed public original")
    return raw


def read_truth_navigation_snapshot(root: Path, snapshot: dict) -> bytes:
    """Restore the historical assertion input, not the removed tracked path.

    The current archive path, public baseline and archived copy have the same
    fixed Git blob and SHA-256. The local Git object or explicitly staged exact
    original is sufficient for this content assertion. Missing remains failure.
    """
    root = root.resolve()
    if snapshot != TRUTH_SNAPSHOT:
        raise ValueError("truth navigation snapshot manifest identity changed")
    archive = _safe_path(root, snapshot["archive_path"])
    if archive.exists():
        return _truth_bytes(archive.read_bytes())

    # A real local object can be used without downloading history or mutating
    # Git; all three verified historical source locations bind this exact blob.
    try:
        local = _git(root, "cat-file", "blob", TRUTH_BLOB)
    except (OSError, subprocess.SubprocessError):
        local = None
    if local is not None and local.returncode == 0:
        return _truth_bytes(local.stdout)
    cached = _safe_path(root, TRUTH_CACHE)
    if cached.is_file():
        return _truth_bytes(cached.read_bytes())
    raise FileNotFoundError(
        "exact historical truth README is unavailable; supply the verified "
        "public archive blob via prepare_archive_readbacks.py --truth-readback"
    )


def _archive_local_blobs(root: Path) -> dict[str, tuple[str, int | None]]:
    top = _git(root, "rev-parse", "--show-toplevel")
    if top.returncode != 0 or Path(top.stdout.decode().strip()).resolve() != root:
        raise ValueError("metadata staging requires the declared Git worktree")
    pinned = _git(root, "rev-parse", "--verify", f"{ARCHIVE_COMMIT}:{ARCHIVE_PREFIX}")
    if pinned.returncode != 0 or pinned.stdout.decode("ascii").strip() != ARCHIVE_TREE:
        raise ValueError("fixed public archive commit/tree unavailable; obtain the exact Git tree first")
    listing = _git(root, "ls-tree", "-r", "-l", "-z", ARCHIVE_TREE)
    if listing.returncode != 0:
        raise ValueError("fixed archive tree unavailable")
    local: dict[str, tuple[str, int | None]] = {}
    for record in listing.stdout.split(b"\0"):
        if not record:
            continue
        meta, raw_path = record.split(b"\t", 1)
        parts = meta.split()
        path = raw_path.decode("utf-8")
        if (len(parts) != 4 or parts[1] != b"blob" or not re.fullmatch(b"[0-9a-f]{40}", parts[2])
                or not (parts[3].isdigit() or parts[3] == b"BAD") or path in local):
            raise ValueError("invalid local archive blob record")
        local[path] = (parts[2].decode("ascii"), int(parts[3]) if parts[3].isdigit() else None)
    if len(local) != 217:
        raise ValueError("local archive leaf inventory does not match")
    if any(size is None for _, size in local.values()):
        promisor = _git(root, "config", "--bool", "--get", "remote.origin.promisor")
        if promisor.returncode != 0 or promisor.stdout.strip() != b"true":
            raise ValueError("unavailable archive blobs in a non-promisor checkout")
    return local


def verify_tree_payload(raw: bytes, local: dict[str, tuple[str, int | None]], locator_raw: bytes) -> dict[str, int]:
    """Bind connector export to the complete local Git tree and pinned locator."""
    if len(raw) != METADATA_BYTES or hashlib.sha256(raw).hexdigest() != METADATA_SHA256:
        raise ValueError("archive metadata export bytes do not match verified source")
    if hashlib.sha256(locator_raw).hexdigest() != LOCATOR_SHA256:
        raise ValueError("archived asset locator identity changed")
    data = json.loads(raw)
    if len(data.get("tree", [])) != 241:
        raise ValueError("incomplete recursive archive metadata")
    sizes = check_tree_metadata(data, ARCHIVE_TREE, local)
    locator = json.loads(locator_raw)
    entries = locator.get("entries", [])
    if locator.get("count") != 217 or len(entries) != 217 or len(sizes) != 217:
        raise ValueError("archive metadata or locator count mismatch")
    expected = {}
    for entry in entries:
        path = entry["original_path"]
        prefix = "assets/astryn-full/"
        if not path.startswith(prefix) or path[len(prefix):] in expected:
            raise ValueError("archive locator has an invalid path")
        expected[path[len(prefix):]] = (entry["git_blob"], entry["bytes"])
    actual = {path: (oid, sizes[path]) for path, (oid, _) in local.items()}
    if actual != expected or sum(sizes.values()) != 571432452:
        raise ValueError("verified archive metadata disagrees with pinned locator")
    return sizes


def _write_once(root: Path, relative: str, raw: bytes) -> str:
    target = _safe_path(root, relative)
    if target.exists():
        if not target.is_file() or target.read_bytes() != raw:
            raise ValueError("existing readback cache differs; not overwritten")
        return "already exact"
    target.parent.mkdir(parents=True, exist_ok=True)
    # No deletion or overwrite of any existing cache file.
    with _safe_path(root, relative).open("xb") as handle:
        handle.write(raw)
    return "created"


def main(args=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tree-metadata", type=Path, help="verified public Git Trees metadata JSON")
    parser.add_argument("--truth-readback", type=Path, help="exact historical public README bytes")
    ns = parser.parse_args(args)
    if ns.tree_metadata is None and ns.truth_readback is None:
        parser.error("supply at least one verified readback input")
    prepared = []
    root = ROOT.resolve()
    try:
        if ns.tree_metadata is not None:
            raw = ns.tree_metadata.read_bytes()
            sizes = verify_tree_payload(raw, _archive_local_blobs(root), (root / LOCATOR).read_bytes())
            prepared.append((TREE_CACHE, raw))
            print(f"verified metadata: {len(sizes)}/217 public archive blob IDs and sizes; no image bytes")
        if ns.truth_readback is not None:
            raw = _truth_bytes(ns.truth_readback.read_bytes())
            prepared.append((TRUTH_CACHE, raw))
        # Validate all output paths before writing anything.
        for relative, raw in prepared:
            target = _safe_path(root, relative)
            if target.exists() and (not target.is_file() or target.read_bytes() != raw):
                raise ValueError("existing readback cache differs; not overwritten")
        for relative, raw in prepared:
            print(f"{relative}: {_write_once(root, relative, raw)}")
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        print(f"archive readback HOLD: {exc}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
