"""Read retired AAOS files from the pinned pre-migration Git tree, without network or extraction."""
from __future__ import annotations

import hashlib
import io
import json
import os
import subprocess
from functools import lru_cache
from pathlib import Path

LOCATOR = "config/governance/directory-retirement-20261230.json"
LOCATOR_SHA256 = "a6a420e336c273be04d5b4df3d06a5f53d5b96831fb0ebd9df165cd0eeb6b74d"


def _git(root: Path, *args: str, data: bytes = b"") -> bytes:
    env = {**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_NO_REPLACE_OBJECTS": "1"}
    try:
        return subprocess.run(
            ["git", "-c", "protocol.allow=never", *args], cwd=root, env=env, input=data,
            capture_output=True, check=True, timeout=90,
        ).stdout
    except (OSError, subprocess.SubprocessError) as exc:
        raise ValueError(
            "missing verified Git snapshot; fetch the source_commit from " + LOCATOR
            + " (archive/aaos-history) before running repository checks"
        ) from exc


def descriptor(raw: bytes) -> dict:
    if hashlib.sha256(raw).hexdigest() != LOCATOR_SHA256:
        raise ValueError("directory retirement locator identity mismatch")
    return json.loads(raw)


@lru_cache(maxsize=2)
def _tree(root: Path, commit: str, tree: str) -> dict[str, str]:
    if Path(_git(root, "rev-parse", "--show-toplevel").decode().strip()).resolve() != root:
        raise ValueError("Git snapshot does not belong to this checkout")
    if _git(root, "rev-parse", "--verify", commit + "^{tree}").strip() != tree.encode():
        raise ValueError("archive source tree mismatch")
    result = {}
    for entry in _git(root, "ls-tree", "-rz", tree).split(b"\0"):
        if not entry:
            continue
        info, path = entry.split(b"\t", 1)
        mode, kind, blob = info.split()
        if (mode, kind) == (b"100644", b"blob"):
            result[path.decode("utf-8")] = blob.decode("ascii")
    return result


@lru_cache(maxsize=8)
def _read(root: Path, group: str, locator: bytes) -> tuple[tuple[str, bytes], ...]:
    plan = descriptor(locator)
    row = plan["groups"].get(group)
    if not row:
        raise ValueError("unknown retirement group")
    tree = _tree(root, plan["source_commit"], plan["source_tree"])
    if "prefix" in row:
        prefix = row["prefix"]
        kept = {prefix + suffix for suffix in row["retain"]}
        names = sorted(p for p in tree if p.startswith(prefix) and p not in kept)
    else:
        names = sorted(row.get("paths") or row["replacements"])
    if len(set(names)) != len(names) or len(names) != row["count"] or not set(names) <= tree.keys():
        raise ValueError("archive membership mismatch")
    batch = b"".join(tree[p].encode() + b"\n" for p in names)
    stream = io.BytesIO(_git(root, "cat-file", "--batch", data=batch))
    digest = hashlib.sha256()
    result = []
    total = 0
    for name in names:
        blob = tree[name]
        meta = stream.readline().split()
        if len(meta) != 3 or meta[:2] != [blob.encode(), b"blob"] or not meta[2].isdigit():
            raise ValueError("missing archived blob for " + name + "; fetch " + plan["source_commit"])
        size = int(meta[2])
        raw = stream.read(size)
        if len(raw) != size or stream.read(1) != b"\n":
            raise ValueError("truncated archived blob")
        total += size
        sha = hashlib.sha256(raw).hexdigest()
        digest.update(f"{name}\0{blob}\0{size}\0{sha}\n".encode())
        result.append((name, raw))
    if stream.read(1) or total != row["bytes"] or digest.hexdigest() != row["sha256"]:
        raise ValueError("archive size or SHA-256 mismatch for " + group)
    return tuple(result)


def archived_bytes(root: Path, group: str, locator: bytes) -> dict[str, bytes]:
    """Use the descriptor in the selected revision, never a mutable branch or worktree fallback."""
    return dict(_read(root.resolve(), group, locator))


def verify_retirement(root: Path, tracked: set[str], *, require_archive: bool) -> str:
    raw = (root / LOCATOR).read_bytes()
    plan = descriptor(raw)
    if LOCATOR not in tracked:
        raise ValueError("missing tracked retirement locator")
    if require_archive:
        parent = plan["archive_commit"] + "^" + str(plan["archive_parent"])
        if _git(root, "rev-parse", "--verify", parent).strip() != plan["source_commit"].encode():
            raise ValueError("retirement snapshot is not the designated archive parent")
    current = {p.casefold() for p in tracked}
    retired: set[str] = set()
    for group, row in plan["groups"].items():
        for name in archived_bytes(root, group, raw):
            key = name.casefold()
            if key in current or key in retired:
                raise ValueError("duplicate or reintroduced archived path: " + name)
            retired.add(key)
        required = [row["prefix"] + p for p in row.get("retain", ())]
        required.extend(row.get("replacements", {}).values())
        for path in required:
            if path not in tracked:
                raise ValueError("missing active consumer or replacement: " + path)
    return f"{len(retired)} retired paths verified against {plan['source_commit']}"
