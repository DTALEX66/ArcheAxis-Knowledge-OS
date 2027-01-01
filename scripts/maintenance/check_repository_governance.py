#!/usr/bin/env python3
"""Repository governance gate for the 2026-12-26, 28 and 30 archive moves.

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

The Dec 30 source commit must be readable offline. Without the older archive
commit it verifies the current tree and the locator itself, and prints that the
archive-content proof was skipped. Run it from any directory:

    python -B scripts/maintenance/check_repository_governance.py

For a blob-filtered clone the optional project cache may contain the complete
GitHub Git Trees API response for the retired subtree (recursive=1), saved to
.project-local/cache/archive-trees/<tree-oid>.json. No model, asset payload or
network access is needed by this check. A missing size is never a match.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

if __package__:
    from .archived_sources import verify_retirement
else:
    from archived_sources import verify_retirement

MANIFEST = ROOT / "config/governance/repository-governance-20261226.json"
LOCATOR = ROOT / "docs/current/AAOS-ARCHIVED-ASSET-LOCATORS-20261226.json"


def git(*args: str) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True,
                          env={**os.environ, "GIT_NO_LAZY_FETCH": "1"})


def check_tree_metadata(data: dict, tree: str, paths: dict[str, tuple[str, int | None]]) -> dict[str, int]:
    """Independently bind every cached path, blob and available size to the local Git tree."""
    url = f"https://api.github.com/repos/DTALEX66/ArcheAxis-Knowledge-OS/git/trees/{tree}"
    if (not isinstance(data, dict) or data.get("truncated") is not False or data.get("sha") != tree
            or data.get("url") != url or not isinstance(data.get("tree"), list)):
        raise ValueError("incomplete or foreign archive tree metadata")
    sizes = {}
    for row in data["tree"]:
        if not isinstance(row, dict):
            raise ValueError("invalid tree record")
        if row.get("type") == "tree":
            continue
        path, size = row.get("path"), row.get("size")
        if (row.get("type") != "blob" or not isinstance(path, str) or path in sizes
                or path not in paths or paths[path][0] != row.get("sha")
                or type(size) is not int or size < 0 or paths[path][1] not in (None, size)):
            raise ValueError("archive tree metadata disagrees with local Git")
        sizes[path] = size
    if sizes.keys() != paths.keys():
        raise ValueError("incomplete archive path set")
    return sizes


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def check_historical_intake(tracked: set[str], *, require_archive: bool) -> str:
    """Keep the exact retired paths out of the active tree and preserve recoverability."""
    locator = ROOT / "config/governance/historical-intake-20261228.json"
    if sha256_file(locator) != "182beb4c4607a799ef5dda1f27cbd9e1e496f7bdc2c138f4d7b156fc2ddf92b2":
        raise ValueError("historical intake locator changed")
    data = json.loads(locator.read_bytes())
    prefix = "workspace/intake/"
    entries = {prefix + row["path"]: row for row in data["entries"]}
    if (len(entries) != data["files"] or len(entries) != 23
            or sum(row["bytes"] for row in entries.values()) != data["bytes"]):
        raise ValueError("historical intake count or size mismatch")
    if {path.casefold() for path in entries} & {path.casefold() for path in tracked}:
        raise ValueError("historical intake path re-entered the current tree")
    commit = data["archive_commit"]
    if git("cat-file", "-e", commit + "^{commit}").returncode:
        if require_archive:
            raise ValueError("historical intake commit missing")
        return "historical intake locator checked, archive commit unavailable for byte verification"
    for suffix, field in (("^{tree}", "archive_tree"), (":workspace/intake", "archive_intake_tree")):
        if git("rev-parse", "--verify", commit + suffix).stdout.strip().decode("ascii") != data[field]:
            raise ValueError("historical intake tree mismatch")
    objects = git("ls-tree", "-rz", commit, "--", *entries)
    if objects.returncode:
        raise ValueError("historical intake archive tree unreadable")
    found = {}
    for item in objects.stdout.split(b"\0"):
        if item:
            header, path = item.split(b"\t", 1)
            found[path.decode("utf-8")] = header.decode("ascii")
    if found != {path: "100644 blob " + entry["blob"] for path, entry in entries.items()}:
        raise ValueError("historical intake archived identities differ")
    verified = 0
    for entry in entries.values():
        obj = git("cat-file", "blob", entry["blob"])
        if obj.returncode:
            if require_archive or git("config", "--bool", "--get", "remote.origin.promisor").stdout.strip() != b"true":
                raise ValueError("historical intake archive bytes missing")
            continue
        if len(obj.stdout) != entry["bytes"] or hashlib.sha256(obj.stdout).hexdigest() != entry["sha256"]:
            raise ValueError("historical intake payload drift")
        verified += 1
    return f"23 historical intake paths retired, 23 archive Git identities, {verified}/23 raw files verified"


def main(*, require_archive: bool = False) -> int:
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
    try:
        notes.append(check_historical_intake(tracked_set, require_archive=require_archive))
    except (OSError, KeyError, ValueError) as exc:
        failures.append(f"retired intake proof failed: {exc}")

    try:
        notes.append(verify_retirement(ROOT, tracked_set, require_archive=require_archive))
    except (OSError, KeyError, ValueError) as exc:
        failures.append(f"directory retirement proof failed: {exc}")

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
        retired = astryn["original_prefix"].rstrip("/")
        tree_ref = f"{archive_commit}:{prefix}/{retired}"
        listing = git("ls-tree", "-r", "-l", "-z", tree_ref)
        if listing.returncode != 0:
            failures.append("archive snapshot tree is missing from the archive commit")
        else:
            local: dict[str, tuple[str, int | None]] = {}
            for raw in listing.stdout.split(b"\0"):
                if not raw:
                    continue
                meta, path = raw.split(b"\t", 1)
                parts = meta.split()
                if len(parts) != 4 or parts[1] != b"blob" or not (parts[3].isdigit() or parts[3] == b"BAD"):
                    failures.append("invalid archive blob listing")
                    continue
                local[path.decode("utf-8")] = (parts[2].decode("ascii"), int(parts[3]) if parts[3].isdigit() else None)
            missing = sum(size is None for _, size in local.values())
            sizes: dict[str, int] = {}
            if missing:
                if git("config", "--bool", "--get", "remote.origin.promisor").stdout.strip() != b"true":
                    failures.append(f"{missing} unavailable archive blobs in a non-promisor checkout")
                else:
                    tree = git("rev-parse", "--verify", tree_ref).stdout.decode("ascii").strip()
                    cache = ROOT / ".project-local/cache/archive-trees" / f"{tree}.json"
                    try:
                        data = json.loads(cache.read_text(encoding="utf-8-sig"))
                        sizes = check_tree_metadata(data, tree, local)
                        notes.append(f"promisor checkout: {missing} sizes from verified Git Trees metadata for {tree}, "
                                     f"{len(local) - missing} from local objects; no archived payload checkout")
                    except (OSError, ValueError) as exc:
                        failures.append(f"archive tree metadata required for {tree}: {exc}")
            archived = {f"{retired}/{key}": (blob, size if size is not None else sizes.get(key))
                        for key, (blob, size) in local.items()}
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
            notes.append(f"archive tree proof: {len(entries)} blob IDs and sizes checked against {archive_commit}")
    elif require_archive:
        failures.append("archive commit required for the snapshot object proof")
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
