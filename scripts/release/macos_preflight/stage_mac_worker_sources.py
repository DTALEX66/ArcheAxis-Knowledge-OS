"""Stage the repository-owned Mac worker/shared source payload from one exact Git tree.

This deliberately does not produce rt-macos, an approved pre-stage plan, a runtime
seal, a Python runtime, native tools, wheels, models, signatures or a runnable app.
The donor layout follows stage_backend_runtime.py's existing source-only mappings.
The normal Mac pre-stage and final packaging gates still apply to the full runtime.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import unicodedata

PREFIX = "services/python-workers/"
SOURCE_SUFFIXES = {".py", ".mjs", ".json", ".md"}
MAX_BLOB_BYTES = 8 * 1024 * 1024
OID = re.compile(r"^[0-9a-f]{40}$")

# Copy only existing, explicit repository source mappings from the Windows
# stager. Native tools, detector model/config, optional providers, exchange and
# other generated/tool-dependent closures are separate; none are enabled here.
PDF_PROJECTION_DONORS = (
    "app/__init__.py", "app/ingestion/__init__.py",
    "app/ingestion/pdf_geometry_contract.py", "app/ingestion/pdfium_plumber_adapter.py",
    "app/ingestion/pdf_ocr_projection.py",
)
COURSE_DONORS = (
    "app/contracts/courseware_v1.py", "app/contracts/general_learning_v1.py",
    "shared/approved_paths.py", "shared/obsidian_projection.py",
    "app/adapters/courseware_lesson.py",
)
ANKI_DONORS = ("shared/compat/__init__.py", "shared/compat/anki_package.py",
               "shared/compat/import_session.py")
DONORS = {
    **{s: "workers/document/pdf_support/" + s for s in PDF_PROJECTION_DONORS},
    **{s: "workers/course/donors/" + s for s in COURSE_DONORS},
    **{s: s for s in ANKI_DONORS},
    "shared/learning_scheduler.py": "shared/learning_scheduler.py",
    "shared/safe_http.py": "shared/safe_http.py",
    "shared-contracts/adapters/llm/litellm_adapter.py": "shared/llm_adapter.py",
}


def require(ok: bool, code: str):
    if not ok:
        raise ValueError(code)


def git(repo: Path, *args: str) -> bytes:
    # All source objects must already be available. Never trigger a promisor
    # fetch during staging or inspect untracked/worktree data.
    env = dict(os.environ, GIT_NO_LAZY_FETCH="1", GIT_TERMINAL_PROMPT="0")
    return subprocess.check_output(
        ["git", "-C", str(repo), *args], env=env, stderr=subprocess.DEVNULL, timeout=60
    )


def safe_relative(value: str) -> str:
    require(isinstance(value, str) and value and "\\" not in value and ":" not in value
            and all(ord(c) >= 32 and ord(c) != 127 for c in value)
            and not PurePosixPath(value).is_absolute()
            and all(p not in ("", ".", "..") for p in value.split("/")), "SOURCE_PATH_INVALID")
    return value


def canonical_dir(path: Path) -> Path:
    require(path.is_absolute() and path.is_dir() and path.resolve(strict=True) == path,
            "DIRECTORY_NOT_CANONICAL")
    return path


def route_count(payload: dict[str, bytes]) -> int:
    def unique(pairs):
        out = {}
        for key, value in pairs:
            require(key not in out, "ROUTES_DUPLICATE_FIELD")
            out[key] = value
        return out

    routes = json.loads(payload["workers/routes.json"], object_pairs_hook=unique)
    require(isinstance(routes, dict) and routes.get("schema") == "archeaxis.worker-routes/v1"
            and isinstance(routes.get("routes"), dict) and len(routes["routes"]) == 18,
            "ROUTE_SCHEMA")
    require(bool(payload.get("workers/transport/text_ndjson.py")), "TEXT_WORKER_MISSING")
    for members in routes["routes"].values():
        require(isinstance(members, list) and len(members) == 1, "ROUTE_CARDINALITY")
        rel = safe_relative(members[0])
        require(rel.endswith(".py") and bool(payload.get("workers/" + rel)), "ROUTE_SOURCE_MISSING")
    return len(routes["routes"])


def stage(repo: Path, commit: str, tree: str, out: Path) -> dict:
    repo = canonical_dir(repo)
    require(OID.fullmatch(commit) and OID.fullmatch(tree), "SOURCE_OID_INVALID")
    require(git(repo, "rev-parse", "--verify", commit + "^{commit}").decode().strip() == commit,
            "SOURCE_COMMIT_MISMATCH")
    require(git(repo, "rev-parse", "--verify", commit + "^{tree}").decode().strip() == tree,
            "SOURCE_TREE_MISMATCH")
    canonical_dir(out.parent)
    require(out.is_absolute() and not out.exists() and not out.is_symlink(),
            "OUTPUT_ALREADY_EXISTS")
    listing = git(repo, "ls-tree", "-r", "-z", commit, "--", PREFIX.rstrip("/"), *DONORS)
    payload: dict[str, bytes] = {}
    identities = {}
    selected_donors = set()
    names = set()
    for entry in listing.split(b"\0"):
        if not entry:
            continue
        header, name = entry.split(b"\t", 1)
        mode, kind, oid = header.decode("ascii").split()
        source = safe_relative(name.decode("utf-8"))
        require(mode in ("100644", "100755") and kind == "blob" and OID.fullmatch(oid),
                "NON_REGULAR_SOURCE")
        if source.startswith(PREFIX):
            require(PurePosixPath(source).suffix in SOURCE_SUFFIXES, "NON_SOURCE_WORKER_MEMBER")
            destination = "workers/" + source.removeprefix(PREFIX)
        else:
            require(source in DONORS, "UNEXPECTED_DONOR")
            destination = DONORS[source]
            selected_donors.add(source)
        safe_relative(destination)
        alias = unicodedata.normalize("NFC", destination).casefold()
        require(alias not in names, "DESTINATION_COLLISION")
        names.add(alias)
        size = int(git(repo, "cat-file", "-s", oid).decode())
        require(0 <= size <= MAX_BLOB_BYTES, "SOURCE_SIZE")
        data = git(repo, "cat-file", "blob", oid)
        require(len(data) == size and hashlib.sha1(
            f"blob {size}\0".encode("ascii") + data).hexdigest() == oid, "SOURCE_BLOB_MISMATCH")
        payload[destination] = data
        identities[destination] = {
            "source": source, "git_blob": oid, "bytes": size, "sha256": hashlib.sha256(data).hexdigest()
        }
    require(selected_donors == set(DONORS), "MISSING_DONOR")
    require(not any("/".join(alias.split("/")[:n]) in names
                    for alias in names for n in range(1, len(alias.split("/")))), "DESTINATION_COLLISION")
    require("workers/routes.json" in payload, "ROUTES_MISSING")
    count = route_count(payload)

    # All expected source objects and closure mappings are checked before the
    # exclusive, new output directory is created. Never merge or overwrite.
    out.mkdir()
    for relative, data in sorted(payload.items()):
        target = out / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as f:
            f.write(data)
        require(hashlib.sha256(target.read_bytes()).hexdigest() == identities[relative]["sha256"],
                "STAGED_SOURCE_MISMATCH")
    require({p.name for p in out.iterdir()} == {"workers", "shared"}, "OUTPUT_LAYOUT")
    receipt = {
        "schema": "archeaxis.macos-worker-source-payload/v1", "status": "SOURCE_PAYLOAD_STAGED_ONLY",
        "source_commit": commit, "source_tree": tree, "route_count": count,
        "member_count": len(payload), "bytes": sum(len(data) for data in payload.values()),
        "members": identities, "mac_runtime": "NOT_RUN", "worker_execution": "NOT_RUN",
        "native_components": "NOT_STAGED", "production_seal": "NOT_EMITTED",
    }
    return receipt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-repo", type=Path, required=True)
    parser.add_argument("--source-commit", required=True)
    parser.add_argument("--source-tree", required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    try:
        result = stage(args.source_repo, args.source_commit, args.source_tree, args.out)
    except (ValueError, TypeError, KeyError, OSError, subprocess.SubprocessError) as e:
        print(json.dumps({"schema": "archeaxis.macos-worker-source-payload/v1", "status": "HOLD",
                          "reason": str(e) if type(e) is ValueError else type(e).__name__,
                          "production_seal": "NOT_EMITTED"}))
        return 2
    print(json.dumps(result, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
