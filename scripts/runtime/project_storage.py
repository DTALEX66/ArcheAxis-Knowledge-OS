"""Project-owned run lifecycle, pin-aware scratch reclaim and a small CAS store.

Everything is addressed through the Git common project root (``storage_owner``)
so linked worktrees share one ledger/store without sharing another project's
data. No service, database or network dependency is introduced.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import stat
import sys
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

REPO = Path(__file__).resolve().parents[2]
if __package__:
    from scripts.runtime import dev, storage_report
else:  # Direct CLI: load only repository-owned modules, no sys.path mutation.
    import importlib.util

    for module_name in ("dev", "storage_report"):
        spec = importlib.util.spec_from_file_location(module_name, REPO / "scripts/runtime" / (module_name + ".py"))
        module = importlib.util.module_from_spec(spec)
        sys.modules[module_name] = module
        spec.loader.exec_module(module)
        globals()[module_name] = module

GOVERNANCE_SCHEMA = "aaos.storage-governance/v1"
PLAN_SCHEMA = "aaos.reclaim-plan/v1"
RESULT_SCHEMA = "aaos.reclaim-result/v1"
CAS_INDEX_SCHEMA = "aaos.cas-index/v1"
DEFAULT_GRACE_SECONDS = 3600
RUN_KEY_PATTERN = re.compile(r"^runs/[0-9a-f]{10}/[A-Za-z0-9_-]{1,64}$")
FORMAL_EVIDENCE_NAMES = frozenset({
    "portable-storage-receipt.json", "portable-storage-pre.json",
    "portable-storage-post.json", "portable-receipt.json",
    "ci-runtime-baseline.json", "ci-runtime-checkpoint.json",
    "ci-runtime-pre-seal.json", "ci-runtime-seal-review.json",
    "candidate-manifest.json", "packaging-receipt.json",
    "local-pinned-identity.json",
})


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _paths(repo=None) -> dict[str, Path]:
    return dev.layout(REPO if repo is None else Path(repo))


def _io(path: Path) -> str:
    return storage_report.io_path(path)


def load_policy(owner: Path) -> dict:
    """Read the tracked machine governance file; safe defaults for small fixtures."""
    path = Path(owner) / "config" / "runtime-storage-governance.json"
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        lifecycle = value.get("lifecycle", {})
        grace = lifecycle.get("reclaim_grace_seconds", DEFAULT_GRACE_SECONDS)
        if type(grace) is not int or grace < 0:
            raise ValueError
        return {"reclaim_grace_seconds": grace,
                "reclaimed_scratch": list(lifecycle.get("reclaimed_scratch", ["tmp", "logs"]))}
    except (OSError, ValueError, KeyError, TypeError):
        return {"reclaim_grace_seconds": DEFAULT_GRACE_SECONDS,
                "reclaimed_scratch": ["tmp", "logs"]}


# ---------------------------------------------------------------------------
# Pins, references and explicit storage governance records


def _governance_path(paths: dict[str, Path]) -> Path:
    return dev.task_runtime_directory(paths) / "storage-governance.json"


def _governance_lock(paths: dict[str, Path]) -> Path:
    return dev.task_runtime_directory(paths) / "storage-governance.lock"


def load_governance(paths: dict[str, Path]) -> dict:
    path = _governance_path(paths)
    if not path.exists():
        return {"schema": GOVERNANCE_SCHEMA, "pins": [], "references": []}
    value = json.loads(dev.safe_path(path).read_text(encoding="utf-8"))
    if (not isinstance(value, dict) or value.get("schema") != GOVERNANCE_SCHEMA
            or not isinstance(value.get("pins"), list) or not isinstance(value.get("references"), list)):
        raise ValueError("invalid storage governance registry")
    return value


def _normalize_target(paths: dict[str, Path], target) -> str:
    if not isinstance(target, str) or not target.strip():
        raise ValueError("storage target must be a nonempty project-relative path")
    text = target.strip().replace("\\", "/")
    dev_root = dev.safe_path(paths["dev"])
    candidate = Path(text)
    if candidate.is_absolute():
        absolute = dev.safe_path(candidate)
    else:
        while text.startswith("./"):
            text = text[2:]
        if text.startswith(".project-local/"):
            text = text[len(".project-local/"):]
        pure = PurePosixPath(text)
        if not pure.parts or pure.is_absolute() or any(part in {"", ".", ".."} for part in pure.parts):
            raise ValueError("storage target escapes the development root")
        if any(storage_report.protected_name(part) for part in pure.parts):
            raise ValueError("protected storage target rejected")
        absolute = dev.safe_path(dev_root.joinpath(*pure.parts))
    relative = absolute.relative_to(dev_root).as_posix()
    if not relative or relative == "." or relative.startswith(".project-local/"):
        raise ValueError("storage target must be inside the project's .project-local root")
    if any(storage_report.protected_name(part) for part in PurePosixPath(relative).parts):
        raise ValueError("protected storage target rejected")
    return relative


def add_pin(repo, target, reason):
    if not isinstance(reason, str) or not reason.strip():
        raise ValueError("pin reason must be nonempty")
    paths = _paths(repo)
    normalized = _normalize_target(paths, target)
    record = {"target": normalized, "reason": reason.strip()[:1000], "created_at": _now_iso()}
    with dev.file_lock(_governance_lock(paths)):
        value = load_governance(paths)
        value["pins"] = [row for row in value["pins"] if row.get("target") != normalized]
        value["pins"].append(record)
        value["updated_at"] = _now_iso()
        dev.atomic_write_json(_governance_path(paths), value)
    return record


def remove_pin(repo, target):
    paths = _paths(repo)
    normalized = _normalize_target(paths, target)
    with dev.file_lock(_governance_lock(paths)):
        value = load_governance(paths)
        before = len(value["pins"])
        value["pins"] = [row for row in value["pins"] if row.get("target") != normalized]
        value["updated_at"] = _now_iso()
        dev.atomic_write_json(_governance_path(paths), value)
    return before - len(value["pins"])


def add_reference(repo, target, referenced_by, reason):
    if any(not isinstance(item, str) or not item.strip() for item in (referenced_by, reason)):
        raise ValueError("reference owner and reason must be nonempty")
    paths = _paths(repo)
    normalized = _normalize_target(paths, target)
    record = {"target": normalized, "by": referenced_by.strip()[:500],
              "reason": reason.strip()[:1000], "created_at": _now_iso()}
    with dev.file_lock(_governance_lock(paths)):
        value = load_governance(paths)
        value["references"] = [row for row in value["references"]
                               if not (row.get("target") == normalized and row.get("by") == record["by"])]
        value["references"].append(record)
        value["updated_at"] = _now_iso()
        dev.atomic_write_json(_governance_path(paths), value)
    return record


def remove_reference(repo, target, referenced_by):
    paths = _paths(repo)
    normalized = _normalize_target(paths, target)
    with dev.file_lock(_governance_lock(paths)):
        value = load_governance(paths)
        before = len(value["references"])
        value["references"] = [row for row in value["references"]
                               if not (row.get("target") == normalized and row.get("by") == referenced_by)]
        value["updated_at"] = _now_iso()
        dev.atomic_write_json(_governance_path(paths), value)
    return before - len(value["references"])


def _governed(key: str, targets) -> bool:
    for target in targets:
        if target == key or target.startswith(key + "/") or key.startswith(target.rstrip("/") + "/"):
            return True
    return False


# ---------------------------------------------------------------------------
# Small run-scratch lifecycle: status, plan and exact confirmed reclaim


def _safe_tree_stats(root: Path) -> dict:
    """Count bytes only after proving no link/reparse/special entry is inside."""
    root = dev.safe_path(root)
    info = os.stat(_io(root), follow_symlinks=False)
    if (stat.S_ISLNK(info.st_mode) or not stat.S_ISDIR(info.st_mode)
            or getattr(info, "st_file_attributes", 0) & 0x400):
        raise ValueError(f"linked or non-directory scratch root rejected: {root}")
    total = 0
    files = 0
    stack = [root]
    while stack:
        current = stack.pop()
        with os.scandir(_io(current)) as entries:
            for entry in entries:
                path = Path(storage_report.display_path(entry.path))
                # os.stat (not DirEntry.stat(follow_symlinks=False)) reports the
                # real link count on Windows; the latter can report zero.
                entry_stat = os.stat(_io(path), follow_symlinks=False)
                if (stat.S_ISLNK(entry_stat.st_mode)
                        or getattr(entry_stat, "st_file_attributes", 0) & 0x400):
                    raise ValueError(f"linked scratch path rejected: {path}")
                if stat.S_ISDIR(entry_stat.st_mode):
                    stack.append(path)
                elif stat.S_ISREG(entry_stat.st_mode):
                    if entry_stat.st_nlink != 1:
                        raise ValueError(f"hard-linked scratch file rejected: {path}")
                    total += entry_stat.st_size
                    files += 1
                else:
                    raise ValueError(f"special scratch entry rejected: {path}")
    return {"bytes": total, "files": files}


def _remove_plain_tree(root: Path) -> None:
    """Remove one already-validated tree bottom-up with no link following."""
    root = dev.safe_path(root)
    _safe_tree_stats(root)

    def remove(directory: Path) -> None:
        with os.scandir(_io(directory)) as entries:
            items = list(entries)
        for entry in items:
            path = Path(storage_report.display_path(entry.path))
            entry_stat = os.stat(_io(path), follow_symlinks=False)
            if (stat.S_ISLNK(entry_stat.st_mode)
                    or getattr(entry_stat, "st_file_attributes", 0) & 0x400):
                raise ValueError(f"linked scratch path appeared before deletion: {path}")
            if stat.S_ISDIR(entry_stat.st_mode):
                # Each invocation removes its own directory, including the root.
                remove(path)
            elif stat.S_ISREG(entry_stat.st_mode):
                if entry_stat.st_nlink != 1:
                    raise ValueError(f"hard-linked scratch file appeared before deletion: {path}")
                os.unlink(_io(path))
            else:
                raise ValueError(f"special scratch entry appeared before deletion: {path}")
        os.rmdir(_io(directory))

    remove(root)
    if os.path.lexists(_io(root)):
        raise ValueError(f"scratch path still exists after deletion: {root}")


def _formal_evidence(artifacts: Path) -> bool:
    try:
        if not artifacts.is_dir():
            return False
        with os.scandir(_io(artifacts)) as entries:
            names = [entry.name for entry in entries]
    except OSError:
        return True  # unknown artifacts are preserved, never guessed eligible
    if FORMAL_EVIDENCE_NAMES.intersection(names):
        return True
    for name in names:
        child = artifacts / name
        try:
            info = os.stat(_io(child), follow_symlinks=False)
            if (stat.S_ISDIR(info.st_mode)
                    and not getattr(info, "st_file_attributes", 0) & 0x400
                    and (child / "candidate-manifest.json").is_file()):
                return True
        except OSError:
            return True
    return False


def _parse_iso(value) -> float | None:
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.timestamp()


def _assess_run(paths, key, entry, pins, references, grace, now_ts):
    """Return (reason, detail, candidate) for one ledger-known run."""
    if not isinstance(entry, dict):
        return "invalid_ledger_entry", None, None
    if not RUN_KEY_PATTERN.fullmatch(key):
        return "invalid_run_key", None, None
    dev_root = dev.safe_path(paths["dev"])
    owner = str(paths["storage_owner"])
    try:
        run_dir = dev.safe_path(dev_root.joinpath(*PurePosixPath(key).parts))
        meta_path = dev.safe_path(run_dir / "run-metadata.json")
        meta_stat = os.stat(_io(meta_path), follow_symlinks=False)
        if (not stat.S_ISREG(meta_stat.st_mode) or meta_stat.st_nlink != 1
                or getattr(meta_stat, "st_file_attributes", 0) & 0x400):
            return "unsafe_run_metadata", None, None
        metadata = json.loads(meta_path.read_bytes())
    except (OSError, ValueError) as error:
        return "unsafe_or_missing_run", str(error), None
    if not isinstance(metadata, dict) or metadata.get("schema") != dev.RUN_RETENTION_SCHEMA:
        return "unknown_run_schema", None, None
    run_id = run_dir.name
    if (entry.get("run_id") != run_id or metadata.get("run_id") != run_id
            or entry.get("worktree_root") != metadata.get("worktree_root")
            or entry.get("source_owner") != metadata.get("source_owner")
            or entry.get("source_commit") != metadata.get("source_commit")
            or entry.get("source_tree") != metadata.get("source_tree")
            or entry.get("source_patch_sha256") != metadata.get("source_patch_sha256")
            or entry.get("storage_owner") != owner or metadata.get("storage_owner") != owner):
        return "ledger_metadata_mismatch", None, None
    if entry.get("status") != "finished" or metadata.get("status") != "finished":
        if entry.get("status") in {"failed", "cancelled"} or metadata.get("status") in {"failed", "cancelled"}:
            return "not_successful", None, None
        return "not_finished", None, None
    if entry.get("exit_code") != 0 or metadata.get("exit_code") != 0:
        return "not_successful", None, None
    if entry.get("source_consistent") is not True or metadata.get("source_consistent") is not True:
        return "source_not_consistent", None, None
    task = metadata.get("task")
    if not isinstance(task, dict) or task.get("regenerable") is not True:
        return "not_regenerable", None, None
    if entry.get("retention") != "REGENERABLE_RUN_SCRATCH" or metadata.get("retention") != "REGENERABLE_RUN_SCRATCH":
        return f"retention:{metadata.get('retention')}", None, None
    if entry.get("automatic_deletion") is not True or metadata.get("automatic_deletion") is not True:
        return "not_auto_eligible", None, None
    lease = metadata.get("lease")
    if (entry.get("lease_state") != "released" or not isinstance(lease, dict)
            or lease.get("state") != "released"):
        return "active_or_unreleased_lease", None, None
    if _governed(key, pins):
        return "pinned", None, None
    if _governed(key, references):
        return "referenced", None, None
    artifacts = run_dir / "artifacts"
    if _formal_evidence(artifacts):
        return "formal_or_rollback_evidence", None, None
    finished = _parse_iso(metadata.get("finished_at")) or _parse_iso(entry.get("finished_at"))
    if finished is None:
        return "unknown_finished_at", None, None
    if now_ts - finished < grace:
        return "within_grace", {"finished_at": metadata.get("finished_at")}, None
    scratch = {}
    for name in ("tmp", "logs"):
        path = run_dir / name
        try:
            info = os.stat(_io(path), follow_symlinks=False)
        except FileNotFoundError:
            continue
        except OSError as error:
            return "unsafe_scratch", {"path": name, "error": str(error)}, None
        if (stat.S_ISLNK(info.st_mode) or not stat.S_ISDIR(info.st_mode)
                or getattr(info, "st_file_attributes", 0) & 0x400):
            return "unsafe_scratch", {"path": name, "reason": "linked or not a directory"}, None
        try:
            stats = _safe_tree_stats(path)
        except (OSError, ValueError) as error:
            return "unsafe_scratch", {"path": name, "error": str(error)}, None
        scratch[name] = {"path": key + "/" + name, **stats}
    if not scratch:
        return "no_scratch", None, None
    return None, None, {
        "key": key,
        "run_id": run_id,
        "worktree_root": metadata.get("worktree_root"),
        "task": task,
        "finished_at": metadata.get("finished_at"),
        "paths": scratch,
        "reclaimable_bytes": sum(row["bytes"] for row in scratch.values()),
    }


def _candidate_projection(candidates):
    return [
        {
            "key": candidate["key"],
            "paths": {
                name: {"path": row["path"], "bytes": row["bytes"], "files": row["files"]}
                for name, row in sorted(candidate["paths"].items())
            },
        }
        for candidate in sorted(candidates, key=lambda row: row["key"])
    ]


def _plan_id(owner, grace_seconds, candidates) -> str:
    raw = json.dumps({
        "schema": "aaos.reclaim-plan-id/v1",
        "owner": str(owner),
        "grace_seconds": grace_seconds,
        "candidates": _candidate_projection(candidates),
    }, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _unknown_runs(paths, known) -> dict:
    runs_root = dev.safe_path(paths["dev"] / "runs")
    count = 0
    sample = []
    if not runs_root.is_dir():
        return {"count": 0, "sample": []}
    try:
        with os.scandir(_io(runs_root)) as identities:
            identity_entries = list(identities)
    except OSError:
        return {"count": 0, "sample": [], "incomplete": True}
    for identity in identity_entries:
        if not identity.is_dir(follow_symlinks=False):
            continue
        if storage_report.is_link(identity):
            continue
        try:
            with os.scandir(_io(Path(identity.path))) as runs:
                for run in runs:
                    if not run.is_dir(follow_symlinks=False):
                        continue
                    key = f"runs/{identity.name}/{run.name}"
                    if key not in known:
                        count += 1
                        if len(sample) < 10:
                            sample.append(key)
        except OSError:
            continue
    return {"count": count, "sample": sample}


def _run_capacity_review(owner: Path, plan: dict) -> dict:
    """Join the existing project-only footprint and reclaim plan; never authorize deletion."""
    ranking = storage_report.rank_runs(owner)
    candidates = {row["key"]: row for row in plan["candidates"]}
    preserved = {row["key"]: row["reason"] for row in plan["preserved"]}
    rows = []
    observed = set()
    for row in ranking["rows"]:
        key = f"runs/{row['identity']}/{row['run_id']}"
        observed.add(key)
        candidate = candidates.get(key)
        scratch = candidate["reclaimable_bytes"] if candidate else 0
        complete = row["measurement_status"] == "PASS" and scratch <= row["bytes"]
        reason = ("existing_scratch_plan" if candidate else
                  preserved.get(key, "unknown_ledger_run"))
        rows.append({
            "key": key,
            "readable_run_bytes": row["bytes"],
            "measurement_status": "PASS" if complete else "PARTIAL",
            "scratch_review_bytes": scratch,
            # The independently measured windows are not atomic. Never invent
            # the retained byte count for an incomplete or inconsistent row.
            "other_readable_bytes": row["bytes"] - scratch if complete else None,
            "review_state": ("SCRATCH_REVIEW_ONLY" if candidate else
                             "PRESERVE_REVIEW_ONLY" if key in preserved else "UNCLASSIFIED_PRESERVE"),
            "reason": reason,
            "checkout_present": row["checkout_present"],
            "artifact_retirement": "REVIEW_ONLY_NOT_AUTHORIZED",
        })
    unranked = sorted((set(candidates) | set(preserved)) - observed)
    return {
        "schema": "aaos.run-capacity-review/v1",
        "rows": rows,
        "readable_run_bytes": ranking["readable_bytes"],
        "ranked_scratch_review_bytes": sum(row["scratch_review_bytes"] for row in rows),
        "unranked_ledger_keys": unranked,
        "measurement_status": ("PASS" if ranking["measurement_status"] == "PASS"
                               and all(row["measurement_status"] == "PASS" for row in rows)
                               else "PARTIAL"),
        "reconciliation": "PARTIAL" if unranked else "COMPLETE_FOR_OBSERVED_KEYS",
        "deletion_authorized": False,
        "policy": ("Advisory logical bytes from non-atomic measurements. Only the existing "
                   "scratch plan identifies tmp/logs for separately confirmed reclaim; all "
                   "artifacts, current/latest candidates, formal and unique receipts, pins, "
                   "references and unidentified runs remain outside this operation. Retained "
                   "bytes are not a perpetual retention decision. A history index alone is "
                   "not verified archive or supersession evidence."),
    }


def build_plan(repo=None, *, grace_seconds=None, now=None, include_capacity=False) -> dict:
    paths = _paths(repo)
    owner = paths["storage_owner"]
    policy = load_policy(owner)
    if grace_seconds is None:
        grace = policy["reclaim_grace_seconds"]
    elif type(grace_seconds) is not int or grace_seconds < 0:
        raise ValueError("grace seconds must be a nonnegative integer")
    else:
        grace = grace_seconds
    ledger = dev.read_ledger(paths)
    governance = load_governance(paths)
    pins = [row.get("target") for row in governance["pins"] if isinstance(row, dict) and isinstance(row.get("target"), str)]
    references = [row.get("target") for row in governance["references"]
                  if isinstance(row, dict) and isinstance(row.get("target"), str)]
    now_ts = time.time() if now is None else float(now)
    candidates = []
    preserved = []
    for key, entry in sorted(ledger["runs"].items()):
        reason, detail, candidate = _assess_run(paths, key, entry, pins, references, grace, now_ts)
        if candidate is not None:
            candidates.append(candidate)
        elif reason is not None:
            row = {"key": key, "reason": reason}
            if detail is not None:
                row["detail"] = detail
            preserved.append(row)
    unknown = _unknown_runs(paths, set(ledger["runs"]))
    plan = {
        "schema": PLAN_SCHEMA,
        "owner": str(owner),
        "repository": str(owner),
        "generated_at": datetime.fromtimestamp(now_ts, timezone.utc).isoformat(),
        "grace_seconds": grace,
        "candidates": candidates,
        "preserved": preserved,
        "unknown_run_dirs": unknown,
        "plan_id": _plan_id(owner, grace, candidates),
        "deletion_authorized": False,
        "policy": {"reclaimed_scratch": ["tmp", "logs"],
                   "preserved_per_run": ["artifacts/", "execution.json", "run-metadata.json"]},
    }
    if include_capacity:
        plan["capacity_review"] = _run_capacity_review(owner, plan)
    return plan


def load_plan(repo, plan_path) -> dict:
    paths = _paths(repo)
    owner = paths["storage_owner"]
    path = dev.safe_path(Path(plan_path))
    if not path.is_relative_to(owner):
        raise ValueError("reclaim plan must stay inside this project")
    info = os.stat(_io(path), follow_symlinks=False)
    if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
            or getattr(info, "st_file_attributes", 0) & 0x400):
        raise ValueError("reclaim plan must be an independent regular file")
    value = json.loads(path.read_text(encoding="utf-8"))
    if (not isinstance(value, dict) or value.get("schema") != PLAN_SCHEMA
            or value.get("owner") != str(owner) or not isinstance(value.get("candidates"), list)
            or type(value.get("grace_seconds")) is not int or value["grace_seconds"] < 0):
        raise ValueError("invalid reclaim plan for this project")
    if value.get("plan_id") != _plan_id(owner, value["grace_seconds"], value["candidates"]):
        raise ValueError("reclaim plan id differs from its recorded candidates")
    return value


def preview_reclaim(repo, plan_path, candidate_keys) -> dict:
    stored = load_plan(repo, plan_path)
    fresh = build_plan(repo, grace_seconds=stored["grace_seconds"])
    if fresh["plan_id"] != stored["plan_id"]:
        raise ValueError("stale reclaim plan; generate a fresh plan before reclaiming")
    keys = list(dict.fromkeys(candidate_keys or []))
    if not keys:
        raise ValueError("exact --candidate run keys are required")
    by_key = {row["key"]: row for row in fresh["candidates"]}
    missing = [key for key in keys if key not in by_key]
    if missing:
        raise ValueError("candidate is not an exact eligible planned key: " + ", ".join(missing))
    selected = [by_key[key] for key in sorted(keys)]
    return {
        "schema": "aaos.reclaim-preview/v1",
        "owner": fresh["owner"],
        "plan_id": fresh["plan_id"],
        "grace_seconds": fresh["grace_seconds"],
        "candidates": selected,
        "reclaimable_bytes": sum(row["reclaimable_bytes"] for row in selected),
        "dry_run": True,
        "deletion_authorized": False,
    }


def _record_reclaim(paths, key, removed, remaining) -> None:
    dev_root = dev.safe_path(paths["dev"])
    run_dir = dev.safe_path(dev_root.joinpath(*PurePosixPath(key).parts))
    meta_path = dev.safe_path(run_dir / "run-metadata.json")
    metadata = json.loads(meta_path.read_text(encoding="utf-8"))
    now = _now_iso()
    history = list(metadata.get("reclaimed", [])) + removed
    # A blocked tree still needs a fresh inventory and a new confirmed plan.
    # Never grant eligibility here: preserve the original policy until complete.
    if not remaining:
        metadata["retention"] = "RUN_SCRATCH_RECLAIMED"
        metadata["automatic_deletion"] = False
    metadata["reclaimed"] = history
    metadata["scratch"] = {
        "state": "partial" if remaining else "reclaimed",
        "updated_at" if remaining else "reclaimed_at": now,
        "remaining": remaining,
        "removed": [row["name"] for row in history],
        "bytes": sum(row.get("bytes", 0) for row in history),
    }
    dev.atomic_write_json(meta_path, metadata)
    with dev.ledger_transaction(paths) as ledger:
        entry = ledger["runs"].get(key)
        if entry is not None:
            entry.update(retention=metadata["retention"], automatic_deletion=metadata["automatic_deletion"],
                         reclaimed=history, scratch=metadata["scratch"])


def execute_reclaim(repo, plan_path, candidate_keys, confirm) -> dict:
    paths = _paths(repo)
    # Serialize plan revalidation and deletion against pin/reference mutations.
    # Lock order is governance then ledger (in _record_reclaim), never reversed.
    with dev.file_lock(_governance_lock(paths)):
        preview = preview_reclaim(repo, plan_path, candidate_keys)
        if not isinstance(confirm, str) or confirm != preview["plan_id"]:
            raise ValueError("second confirmation token does not match the current plan_id")
        dev_root = dev.safe_path(paths["dev"])
        removed_rows = []
        for candidate in preview["candidates"]:
            key = candidate["key"]
            run_dir = dev.safe_path(dev_root.joinpath(*PurePosixPath(key).parts))
            removed = []
            planned = sorted(candidate["paths"])
            try:
                for name in planned:
                    expected = candidate["paths"][name]
                    relative = expected["path"]
                    path = dev.safe_path(dev_root.joinpath(*PurePosixPath(relative).parts))
                    if path != run_dir / name:
                        raise ValueError("scratch path differs from the exact planned path")
                    if not os.path.lexists(_io(path)):
                        raise ValueError("planned scratch path disappeared; generate a fresh plan")
                    stats = _safe_tree_stats(path)
                    if stats["bytes"] != expected["bytes"] or stats["files"] != expected["files"]:
                        raise ValueError("planned scratch bytes changed; generate a fresh plan")
                    _remove_plain_tree(path)
                    removed.append({"name": name, "path": relative, "bytes": stats["bytes"],
                                    "files": stats["files"], "removed_at": _now_iso()})
            finally:
                _record_reclaim(paths, key, removed, planned[len(removed):])
            removed_rows.append({"key": key, "removed": removed})
        return {
            "schema": RESULT_SCHEMA,
            "owner": str(paths["storage_owner"]),
            "plan_id": preview["plan_id"],
            "removed": removed_rows,
            "bytes_removed": sum(row["bytes"] for item in removed_rows for row in item["removed"]),
            "dry_run": False,
            "artifacts_preserved": True,
        }


def status(repo=None) -> dict:
    paths = _paths(repo)
    ledger = dev.read_ledger(paths)
    rows = []
    counts = {}
    for key, entry in sorted(ledger["runs"].items()):
        if not isinstance(entry, dict):
            continue
        state = str(entry.get("status"))
        retention = str(entry.get("retention"))
        counts[state] = counts.get(state, 0) + 1
        run_dir = paths["dev"].joinpath(*PurePosixPath(key).parts) if RUN_KEY_PATTERN.fullmatch(key) else None
        rows.append({
            "key": key,
            "run_id": entry.get("run_id"),
            "worktree_root": entry.get("worktree_root"),
            "task": entry.get("task"),
            "status": state,
            "retention": retention,
            "exit_code": entry.get("exit_code"),
            "pid": entry.get("pid"),
            "child_pid": entry.get("child_pid"),
            "lease_state": entry.get("lease_state"),
            "heartbeat_at": entry.get("heartbeat_at"),
            "finished_at": entry.get("finished_at"),
            "automatic_deletion": entry.get("automatic_deletion"),
            "exists": bool(run_dir is not None and run_dir.is_dir()),
            **({"pytest_scratch": entry["pytest_scratch"]} if "pytest_scratch" in entry else {}),
        })
    return {
        "schema": "aaos.runtime-status/v1",
        "repository": str(paths["storage_owner"]),
        "storage_owner": str(paths["storage_owner"]),
        "dev_root": str(paths["dev"]),
        "ledger": str(dev.ledger_path(paths)),
        "runs": rows,
        "counts": counts,
    }


def _pid_alive(pid) -> bool:
    """Conservatively protect alive and unobservable process identities."""
    return dev.process_state(pid) != "dead"


def reap_expired_leases(repo=None, *, now=None) -> dict:
    """Mark dead-owner active leases expired for review. Never delete or kill.

    A live PID is always protected. An expired entry is deliberately not a GC
    candidate: it can contain the only crash diagnostic and needs review first.
    A missing PID is unknown, so it is also left untouched.
    """
    paths = _paths(repo)
    stamp = _now_iso() if now is None else str(now)
    expired = []
    with dev.ledger_transaction(paths) as ledger:
        for key, entry in sorted(ledger["runs"].items()):
            if not isinstance(entry, dict) or entry.get("status") != "active":
                continue
            pid = entry.get("pid")
            if pid is None or _pid_alive(pid):
                continue
            entry.update(status="expired", retention="EXPIRED_REVIEW",
                         lease_state="expired", needs_review=True,
                         expired_at=stamp, automatic_deletion=False)
            expired.append({"key": key, "pid": pid, "reason": "owner PID no longer running"})
            if RUN_KEY_PATTERN.fullmatch(key):
                run_dir = dev.safe_path(paths["dev"].joinpath(*PurePosixPath(key).parts))
                path = run_dir / "run-metadata.json"
                if path.is_file():
                    value = json.loads(path.read_text(encoding="utf-8"))
                    value.update(status="expired", retention="EXPIRED_REVIEW",
                                 needs_review=True, expired_at=stamp, automatic_deletion=False)
                    lease = value.get("lease")
                    if isinstance(lease, dict):
                        lease["state"] = "expired"
                        lease["expired_at"] = stamp
                    dev.atomic_write_json(path, value)
    return {"schema": "aaos.lease-reap/v1", "storage_owner": str(paths["storage_owner"]),
            "expired": expired, "deleted": [], "killed": [],
            "policy": "expired is review-only and remains protected from automatic reclaim"}


# ---------------------------------------------------------------------------
# Immutable content-addressed metadata/summary store with an atomic index


class BlobStore:
    def __init__(self, repo=None):
        paths = _paths(repo)
        self.repository = paths["storage_owner"]
        self.root = dev.safe_path(paths["dev"] / "cas")
        self.blobs = self.root / "blobs" / "sha256"
        self.index_path = self.root / "index.json"
        self.lock_path = self.root / "store.lock"

    @staticmethod
    def _digest(value) -> str:
        if not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{64}", value):
            raise ValueError("invalid content digest")
        return value

    @staticmethod
    def _key(value) -> str:
        if not isinstance(value, str) or not value or len(value) > 512:
            raise ValueError("invalid CAS index key")
        if any(ord(character) < 32 or character == "\x7f" for character in value):
            raise ValueError("invalid CAS index key")
        return value

    def _blob_path(self, digest: str) -> Path:
        digest = self._digest(digest)
        return self.blobs / digest[:2] / digest

    def _verify_blob(self, digest: str, expected_bytes=None) -> dict:
        digest = self._digest(digest)
        path = dev.safe_path(self._blob_path(digest))
        try:
            info = os.stat(_io(path), follow_symlinks=False)
        except FileNotFoundError as error:
            raise ValueError("CAS blob is missing") from error
        if (stat.S_ISLNK(info.st_mode) or not stat.S_ISREG(info.st_mode)
                or info.st_nlink != 1 or getattr(info, "st_file_attributes", 0) & 0x400):
            raise ValueError("CAS blob is not an independent regular file")
        if expected_bytes is not None and info.st_size != expected_bytes:
            raise ValueError("CAS blob size mismatch")
        hasher = hashlib.sha256()
        with open(_io(path), "rb") as source:
            while True:
                chunk = source.read(1024 * 1024)
                if not chunk:
                    break
                hasher.update(chunk)
        if hasher.hexdigest() != digest:
            raise ValueError("CAS blob digest mismatch (corruption detected)")
        return {"sha256": digest, "bytes": info.st_size}

    def _new_index(self) -> dict:
        return {"schema": CAS_INDEX_SCHEMA, "entries": {}}

    def read_index(self) -> dict:
        if not self.index_path.exists():
            return self._new_index()
        value = json.loads(dev.safe_path(self.index_path).read_text(encoding="utf-8"))
        if (not isinstance(value, dict) or value.get("schema") != CAS_INDEX_SCHEMA
                or not isinstance(value.get("entries"), dict)):
            raise ValueError("invalid CAS index")
        return value

    def _write_index(self, value: dict) -> None:
        value["updated_at"] = _now_iso()
        dev.atomic_write_json(self.index_path, value)

    def put(self, data) -> dict:
        if not isinstance(data, (bytes, bytearray, memoryview)):
            raise TypeError("CAS put requires bytes")
        raw = bytes(data)
        digest = hashlib.sha256(raw).hexdigest()
        target = self._blob_path(digest)
        target.parent.mkdir(parents=True, exist_ok=True)
        with dev.file_lock(self.lock_path):
            if os.path.lexists(_io(target)):
                self._verify_blob(digest, len(raw))
            else:
                temporary = target.with_name(f".{target.name}.{os.getpid()}.{uuid.uuid4().hex}.tmp")
                try:
                    with open(_io(temporary), "xb") as output:
                        output.write(raw)
                        output.flush()
                        os.fsync(output.fileno())
                    os.replace(_io(temporary), _io(target))
                finally:
                    if os.path.lexists(_io(temporary)):
                        os.unlink(_io(temporary))
                self._verify_blob(digest, len(raw))
        return {"key": digest, "sha256": digest, "bytes": len(raw)}

    def _resolve(self, key: str) -> tuple[str, int | None]:
        if isinstance(key, str) and re.fullmatch(r"[0-9a-f]{64}", key) and self._blob_path(key).is_file():
            return key, None
        entry = self.read_index()["entries"].get(key)
        if not isinstance(entry, dict):
            raise KeyError(f"CAS key not found: {key}")
        return self._digest(entry.get("sha256")), entry.get("bytes")

    def get(self, key: str) -> bytes:
        digest, expected = self._resolve(key)
        info = self._verify_blob(digest, expected)
        return Path(_io(self._blob_path(digest))).read_bytes()

    def verify(self, key: str) -> dict:
        digest, expected = self._resolve(key)
        return {"key": key, **self._verify_blob(digest, expected)}

    def verify_all(self) -> dict:
        errors = []
        entries = self.read_index()["entries"]
        for key, entry in sorted(entries.items()):
            try:
                if not isinstance(entry, dict):
                    raise ValueError("invalid CAS index entry")
                self._verify_blob(entry.get("sha256"), entry.get("bytes"))
            except (OSError, ValueError) as error:
                errors.append({"key": key, "error": str(error)})
        return {"ok": not errors, "checked": len(entries), "errors": errors}

    def register(self, key: str, sha256: str, *, metadata=None) -> dict:
        return self.transaction([{"key": key, "sha256": sha256, "metadata": metadata}])[0]

    def transaction(self, registrations) -> list[dict]:
        """Validate every blob first, then commit all index changes once."""
        if isinstance(registrations, dict):
            items = []
            for key, value in registrations.items():
                if isinstance(value, dict):
                    items.append({"key": key, **value})
                else:
                    items.append({"key": key, "sha256": value})
        else:
            items = [dict(item) for item in registrations]
        prepared = []
        for item in items:
            key = self._key(item.get("key"))
            digest = self._digest(item.get("sha256"))
            metadata = item.get("metadata")
            if metadata is None:
                metadata = {}
            if not isinstance(metadata, dict):
                raise ValueError("CAS metadata must be an object")
            info = self._verify_blob(digest)
            prepared.append((key, digest, info["bytes"], metadata))
        with dev.file_lock(self.lock_path):
            index = self.read_index()
            entries = index["entries"]
            now = _now_iso()
            staged = {}
            for key, digest, size, metadata in prepared:
                existing = entries.get(key)
                if existing is not None:
                    if not isinstance(existing, dict) or existing.get("sha256") != digest:
                        raise ValueError(f"CAS key conflict: {key}")
                    continue
                staged[key] = {"sha256": digest, "bytes": size,
                               "metadata": metadata, "registered_at": now}
            if staged:
                entries.update(staged)
                self._write_index(index)
            return [dict(entries[key]) for key, _, _, _ in prepared]

    def put_and_register(self, key: str, data, *, metadata=None) -> dict:
        blob = self.put(data)
        return {"blob": blob, "entry": self.register(key, blob["sha256"], metadata=metadata)}


# ---------------------------------------------------------------------------
# CLI


def _print_json(value) -> None:
    print(json.dumps(value, ensure_ascii=False, indent=2))


def _add_repo(parser) -> None:
    parser.add_argument("--repo", type=Path, default=None, help="exact Git worktree root (default: this repository)")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    status_parser = sub.add_parser("status", help="show the shared project run ledger")
    _add_repo(status_parser)
    status_parser.add_argument("--json", action="store_true")
    reap_parser = sub.add_parser("reap-leases",
                                 help="mark active leases whose owner PID is gone as expired (review only)")
    _add_repo(reap_parser)
    reap_parser.add_argument("--json", action="store_true")
    plan_parser = sub.add_parser("plan", help="dry-run: list exact reclaimable run scratch")
    _add_repo(plan_parser)
    plan_parser.add_argument("--grace-seconds", type=int)
    plan_parser.add_argument("--with-capacity", action="store_true",
                             help="join project-only run ranking with existing plan reasons; review only")
    plan_parser.add_argument("--out", type=Path)
    plan_parser.add_argument("--json", action="store_true")
    reclaim_parser = sub.add_parser("reclaim", help="confirm and remove exact planned tmp/logs")
    _add_repo(reclaim_parser)
    reclaim_parser.add_argument("--plan", type=Path, required=True)
    reclaim_parser.add_argument("--candidate", action="append", default=[])
    reclaim_parser.add_argument("--confirm", help="plan_id from the dry-run preview")
    reclaim_parser.add_argument("--json", action="store_true")
    for name in ("pin", "unpin"):
        command = sub.add_parser(name)
        _add_repo(command)
        command.add_argument("--target", required=True)
        if name == "pin":
            command.add_argument("--reason", required=True)
    for name in ("reference", "unreference"):
        command = sub.add_parser(name)
        _add_repo(command)
        command.add_argument("--target", required=True)
        command.add_argument("--by", required=True)
        if name == "reference":
            command.add_argument("--reason", required=True)
    cas_put = sub.add_parser("cas-put", help="store immutable bytes and optionally register a key")
    _add_repo(cas_put)
    cas_put.add_argument("--file", type=Path)
    cas_put.add_argument("--text")
    cas_put.add_argument("--key")
    cas_put.add_argument("--metadata", help="JSON object metadata for the index entry")
    cas_get = sub.add_parser("cas-get")
    _add_repo(cas_get)
    cas_get.add_argument("--key", required=True)
    cas_get.add_argument("--out", type=Path)
    cas_verify = sub.add_parser("cas-verify")
    _add_repo(cas_verify)
    cas_verify.add_argument("--key")
    args = parser.parse_args(argv)
    try:
        if args.command == "status":
            value = status(args.repo)
            if args.json:
                _print_json(value)
            else:
                print(f"owner {value['storage_owner']}")
                print(f"ledger {value['ledger']}")
                print("counts " + json.dumps(value["counts"], ensure_ascii=False))
                for row in value["runs"]:
                    print(f"  {row['status'] or '-':9} {row['retention'] or '-':24} "
                          f"{row['key']} lease={row['lease_state']} exists={row['exists']}")
            return 0
        if args.command == "reap-leases":
            value = reap_expired_leases(args.repo)
            if args.json:
                _print_json(value)
            else:
                print(f"expired {len(value['expired'])} lease(s); nothing deleted or killed")
                for row in value["expired"]:
                    print(f"  {row['key']} pid={row['pid']}")
            return 0
        if args.command == "plan":
            value = build_plan(args.repo, grace_seconds=args.grace_seconds,
                               include_capacity=args.with_capacity)
            if args.out is not None:
                paths = _paths(args.repo)
                owner = paths["storage_owner"]
                output = dev.safe_path(args.out)
                if not output.is_relative_to(owner):
                    parser.error("plan output must stay inside this project")
                dev.atomic_write_json(output, value)
                if not args.json:
                    print(f"plan written: {output}")
            if args.json:
                _print_json(value)
            else:
                print(f"plan_id {value['plan_id']}")
                print(f"candidates {len(value['candidates'])}, "
                      f"reclaimable_bytes {sum(row['reclaimable_bytes'] for row in value['candidates'])}, "
                      f"preserved {len(value['preserved'])}, unknown_run_dirs {value['unknown_run_dirs']['count']}")
                for row in value["candidates"]:
                    print(f"  {row['key']} bytes={row['reclaimable_bytes']} paths={','.join(sorted(row['paths']))}")
                if args.with_capacity:
                    capacity = value["capacity_review"]
                    print(f"capacity {capacity['measurement_status']}: "
                          f"{capacity['readable_run_bytes']} readable run bytes; review only")
                    for row in capacity["rows"][:20]:
                        print(f"  {row['key']} bytes={row['readable_run_bytes']} "
                              f"scratch_review={row['scratch_review_bytes']} {row['review_state']} "
                              f"reason={row['reason']}")
                    print("Use --json for all rows; no additional deletion authority.")
            return 0
        if args.command == "reclaim":
            if args.confirm is None:
                value = preview_reclaim(args.repo, args.plan, args.candidate)
                if args.json:
                    _print_json(value)
                else:
                    print(f"dry-run plan_id {value['plan_id']}; candidates {len(value['candidates'])}; "
                          f"bytes {value['reclaimable_bytes']}; nothing deleted")
                    print("re-run with --confirm " + value["plan_id"] + " to execute")
            else:
                value = execute_reclaim(args.repo, args.plan, args.candidate, args.confirm)
                if args.json:
                    _print_json(value)
                else:
                    print(f"reclaimed {value['bytes_removed']} bytes from "
                          f"{len(value['removed'])} planned run(s); artifacts preserved")
            return 0
        if args.command == "pin":
            _print_json(add_pin(args.repo, args.target, args.reason))
            return 0
        if args.command == "unpin":
            print(f"removed {remove_pin(args.repo, args.target)} pin(s)")
            return 0
        if args.command == "reference":
            _print_json(add_reference(args.repo, args.target, args.by, args.reason))
            return 0
        if args.command == "unreference":
            print(f"removed {remove_reference(args.repo, args.target, args.by)} reference(s)")
            return 0
        store = BlobStore(args.repo)
        if args.command == "cas-put":
            if (args.file is None) == (args.text is None):
                parser.error("exactly one of --file or --text is required")
            raw = args.file.read_bytes() if args.file is not None else args.text.encode("utf-8")
            metadata = json.loads(args.metadata) if args.metadata else None
            if args.key:
                _print_json(store.put_and_register(args.key, raw, metadata=metadata))
            else:
                _print_json(store.put(raw))
            return 0
        if args.command == "cas-get":
            raw = store.get(args.key)
            if args.out is not None:
                output = dev.safe_path(args.out)
                output.parent.mkdir(parents=True, exist_ok=True)
                with open(_io(output), "xb") as target:
                    target.write(raw)
                print(f"wrote {len(raw)} bytes to {output}")
            else:
                sys.stdout.buffer.write(raw)
            return 0
        if args.command == "cas-verify":
            value = store.verify(args.key) if args.key else store.verify_all()
            _print_json(value)
            return 0 if value.get("ok", True) else 1
    except (OSError, ValueError, KeyError, TimeoutError) as error:
        print(f"project storage failed: {error}", file=sys.stderr)
        return 2
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
