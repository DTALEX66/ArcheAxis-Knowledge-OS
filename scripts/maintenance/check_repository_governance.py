#!/usr/bin/env python3
"""2026-12-26 repository governance gate (DSH governance lane).

Checks that the two retired payloads of the 2026-12-26 increment stay retired
and that the retained upstream closure is exact:

  * `assets/astryn/**` and `assets/astryn-full/**` are absent from the tracked tree
    (DIRECTORY_AUTHORITY.yaml also denies them at commit time);
  * the only tracked files under the two learning-provider `upstream/` roots are
    the 27 files recorded in config/governance/upstream-retention-20261226.json,
    byte- and SHA-256-identical to their recorded identity;
  * the archived-asset locator is complete (217 entries), its own SHA-256 matches
    the governance manifest, and (when the archive commit is fetched locally)
    every locator blob exists in the fixed archive snapshot with the same blob
    SHA and byte size.

This gate never needs the archive branch to be present: without the archive
commit it verifies the current tree and the locator itself, and prints that the
archive-content proof was skipped. Run it from any directory:

    python -B scripts/maintenance/check_repository_governance.py
"""

from __future__ import annotations

import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / "config/governance/repository-governance-20261226.json"
LOCATOR = ROOT / "docs/current/AAOS-ARCHIVED-ASSET-LOCATORS-20261226.json"


def git(*args: str) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> int:
    failures: list[str] = []
    notes: list[str] = []
    try:
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
        locator = json.loads(LOCATOR.read_text(encoding="utf-8"))
        retention = json.loads(
            (ROOT / manifest["retirements"][1]["retention_manifest"]).read_text(encoding="utf-8")
        )
    except (OSError, json.JSONDecodeError, KeyError, IndexError) as exc:
        print(f"repository governance check failed: cannot read records: {exc}")
        return 1

    status = git("ls-files", "-z")
    if status.returncode != 0:
        print("repository governance check failed: git ls-files failed")
        return 1
    tracked = [p.decode("utf-8") for p in status.stdout.split(b"\0") if p]
    tracked_set = set(tracked)

    # 1. retired prefixes must be absent from the tracked tree
    for retirement in manifest["retirements"]:
        for pattern in retirement.get("deny_commit", []):
            prefix = pattern[:-2] if pattern.endswith("/**") else pattern
            hits = sorted(p for p in tracked if p == prefix or p.startswith(prefix + "/"))
            if hits:
                failures.append(
                    f"{len(hits)} retired path(s) re-entered the tracked tree under {pattern}: {hits[:3]}"
                )
        for relative in retirement.get("retired_paths", []):
            if relative in tracked_set:
                failures.append(f"exact retired path re-entered the tracked tree: {relative}")

    # 2. upstream closure is exact and byte-identical
    upstream_roots = tuple(manifest["retirements"][1]["original_prefixes"])
    upstream_tracked = {p for p in tracked if p.startswith(upstream_roots)}
    expected = {item["path"] for item in retention["retained"]}
    extra = sorted(upstream_tracked - expected)
    missing = sorted(expected - upstream_tracked)
    if extra:
        failures.append(f"{len(extra)} untracked-by-closure upstream path(s): {extra[:5]}")
    if missing:
        failures.append(f"{len(missing)} retained upstream path(s) missing: {missing[:5]}")
    for item in retention["retained"]:
        path = ROOT / item["path"]
        if not path.is_file():
            continue
        raw = path.read_bytes()
        if len(raw) != item["bytes"]:
            failures.append(f"retained upstream byte size changed: {item['path']}")
        elif hashlib.sha256(raw).hexdigest() != item["sha256"]:
            failures.append(f"retained upstream SHA-256 changed: {item['path']}")
    expected_manifest_sha = manifest["retirements"][1].get("retention_manifest_sha256")
    if expected_manifest_sha and sha256_file(ROOT / manifest["retirements"][1]["retention_manifest"]) != expected_manifest_sha:
        failures.append("upstream retention manifest SHA-256 differs from governance manifest")

    # 3. archived-asset locator completeness and identity
    astryn = manifest["retirements"][0]
    if sha256_file(LOCATOR) != astryn.get("locator_sha256"):
        failures.append("archived asset locator SHA-256 differs from governance manifest")
    entries = locator.get("entries") or []
    if locator.get("count") != len(entries) or len(entries) != astryn["files"]:
        failures.append(
            f"archived asset locator count mismatch: {len(entries)} entries vs manifest {astryn['files']}"
        )
    if locator.get("source_candidate_commit") != manifest["lane"]["base_commit"]:
        failures.append("archived asset locator source candidate differs from governance manifest")
    for entry in entries:
        original = entry.get("original_path", "")
        if not original.startswith(astryn["original_prefix"]):
            failures.append(f"locator entry outside retired prefix: {original}")
        if original in tracked_set:
            failures.append(f"locator entry is still tracked in the current tree: {original}")

    # 4. optional archive-content proof when the fixed archive commit is present
    archive_commit = astryn["archive_commit"]
    present = git("cat-file", "-e", f"{archive_commit}^{{commit}}").returncode == 0
    if present:
        prefix = "docs/history/repository-governance-20261226/snapshots/candidate-53429a6a"
        # -l needs each blob's size. Limit traversal to the retired donor so a
        # partial clone never fetches unrelated snapshots just to size them.
        listing = git("-c", "core.quotepath=false", "ls-tree", "-r", "-l", "-z",
                      f"{archive_commit}:{prefix}", "--", astryn["original_prefix"])
        if listing.returncode != 0:
            failures.append("archive snapshot tree is missing from the archive commit")
        else:
            archived: dict[str, tuple[str, int]] = {}
            for raw in listing.stdout.split(b"\0"):
                if not raw:
                    continue
                meta, path = raw.split(b"\t", 1)
                parts = meta.split()
                if len(parts) != 4 or parts[1] != b"blob" or not parts[3].isdigit():
                    failures.append(f"archive blob unavailable: {path.decode('utf-8')}")
                    continue
                archived[path.decode("utf-8")] = (parts[2].decode("ascii"), int(parts[3]))
            if set(archived) != {item["original_path"] for item in entries}:
                failures.append("archive donor path set differs from locator")
            for entry in entries:
                relative = entry["original_path"]
                if relative not in archived:
                    failures.append(f"archived original missing from archive snapshot: {relative}")
                    continue
                blob, size = archived[relative]
                if blob != entry["git_blob"] or size != entry["bytes"]:
                    failures.append(f"archived blob/size mismatch: {relative}")
            notes.append(f"archive content proof: {len(entries)} locator blobs checked against {archive_commit}")
    else:
        notes.append("archive commit not fetched locally; archive-content proof skipped (current tree + locator still verified)")

    if failures:
        print("repository governance check failed:")
        for item in failures:
            print("  -", item)
        return 1
    print(
        "repository governance check passed: 0 retired astryn paths tracked; "
        f"{len(upstream_tracked)}/{len(expected)} upstream closure files byte-identical; "
        f"{len(entries)} archived asset locator entries verified."
    )
    for note in notes:
        print("  note:", note)
    return 0


if __name__ == "__main__":
    sys.exit(main())
