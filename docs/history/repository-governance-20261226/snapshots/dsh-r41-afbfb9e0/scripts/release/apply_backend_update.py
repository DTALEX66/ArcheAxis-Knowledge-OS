"""Apply or roll back an offline AAOS backend ZIP with a verified base manifest."""

from __future__ import annotations

import argparse
import hashlib
import json
import ntpath
import os
import stat
import sys
import tempfile
import zipfile
from contextlib import contextmanager
from io import BytesIO
from pathlib import Path, PureWindowsPath

MANIFEST = "backend-runtime-manifest.json"
MAX_MANIFEST_BYTES = 16 * 1024 * 1024  # Same limit as the installed launcher.
PROGRAM_DIRECTORIES = {"core", "runtime", "shared", "workers"}
PROGRAM_FILES = {"start-backend.cmd", "start-backend.py", "worker-profile.json",
                 "vcruntime140.dll", "vcruntime140_1.dll"}
WINDOWS_RESERVED = getattr(ntpath, "isreserved", lambda value: PureWindowsPath(value).is_reserved())


def digest(data):
    return hashlib.sha256(data).hexdigest()


def path_without_links(path: Path) -> Path:
    path = Path(os.path.abspath(path))
    for part in [*reversed(path.parents), path]:
        try:
            info = part.lstat()
        except FileNotFoundError:
            continue
        if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
            raise ValueError(f"linked runtime path: {part}")
    return path


def program_member(name):
    parts = name.split("/")
    if (not (name in PROGRAM_FILES or (len(parts) > 1 and parts[0] in PROGRAM_DIRECTORIES))
            or any(not part or part in {".", ".."} or part.endswith((" ", "."))
                   or WINDOWS_RESERVED(part)
                   or any(c in '\\:*?"<>|' or ord(c) < 32 for c in part) for part in parts)):
        raise ValueError(f"invalid backend program member: {name}")


def unique_fields(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate manifest field: {key}")
        result[key] = value
    return result


def manifest_changes(before_raw, after_raw):
    def inventory(raw):
        value = json.loads(raw, object_pairs_hook=unique_fields)
        if value["schema"] != "archeaxis.backend-runtime/v1" or not isinstance(value["files"], dict):
            raise ValueError("unsupported backend runtime manifest")
        files = value["files"]
        if len(files) != len({name.casefold() for name in files}):
            raise ValueError("case-aliased backend runtime paths")
        return files

    before, after = inventory(before_raw), inventory(after_raw)
    if before.keys() - after.keys():
        raise ValueError("offline backend updates cannot remove installed members")
    changed = sorted(name for name in after if before.get(name) != after[name])
    for name in changed:
        program_member(name)
        for claim in (after[name], before.get(name, after[name])):
            if (set(claim) != {"bytes", "sha256"} or type(claim["bytes"]) is not int
                    or claim["bytes"] < 0 or not isinstance(claim["sha256"], str)
                    or len(claim["sha256"]) != 64 or any(c not in "0123456789abcdef" for c in claim["sha256"])):
                raise ValueError(f"invalid backend member identity: {name}")
    return before, after, changed


def manifest_bytes(stream):
    raw = stream.read(MAX_MANIFEST_BYTES + 1)
    if not 0 < len(raw) <= MAX_MANIFEST_BYTES:
        raise ValueError("invalid backend manifest size")
    return raw


def zip_manifest(package, name):
    with package.open(name) as stream:
        return manifest_bytes(stream)


def stream_identity(stream, output=None):
    sha = hashlib.sha256()
    size = 0
    while chunk := stream.read(256 * 1024):
        sha.update(chunk)
        size += len(chunk)
        if output is not None:
            output.write(chunk)
    return {"bytes": size, "sha256": sha.hexdigest()}


def installed_identity(path):
    if not path.exists():
        return None
    with path.open("rb") as stream:
        return stream_identity(stream)


def check_members(package, names):
    archive_names = package.namelist()
    if len(archive_names) != len(names) or set(archive_names) != set(names):
        raise ValueError("archive members differ from the manifest changes")


def check_zip_member(package, name, expected):
    if package.getinfo(name).file_size != expected["bytes"]:
        raise ValueError(f"archive member size mismatch: {name}")
    with package.open(name) as stream:
        if stream_identity(stream) != expected:
            raise ValueError(f"archive member content mismatch: {name}")


@contextmanager
def verified_zip(path, expected):
    with path.open("rb") as archive:
        if hashlib.file_digest(archive, "sha256").hexdigest() != expected:
            raise ValueError("archive SHA-256 mismatch")
        archive.seek(0)
        with zipfile.ZipFile(archive) as package:
            yield package


@contextmanager
def runtime_lock(root):
    # The OS releases the lock on process exit, including interrupted updates.
    with path_without_links(root / ".backend-update.lock").open("a+b") as lock:
        if os.name == "nt":
            import msvcrt

            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def replace_from(path, source, identity):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
        try:
            if stream_identity(source, stream) != identity:
                raise ValueError(f"replacement identity mismatch: {path.name}")
            stream.flush()
            os.fsync(stream.fileno())
            stream.close()
            os.replace(temp, path)
        finally:
            stream.close()
            temp.unlink(missing_ok=True)


def write_manifest(path, data):
    replace_from(path, BytesIO(data), {"bytes": len(data), "sha256": digest(data)})


def save_rollback(archive, before_raw, after_raw, before, changed, destinations):
    with archive.open("xb") as output:
        try:
            with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as package:
                package.writestr("before.json", before_raw)
                package.writestr("after.json", after_raw)
                for name in changed:
                    if name in before:
                        with destinations[name].open("rb") as original, package.open("old/" + name, "w") as backup:
                            if stream_identity(original, backup) != before[name]:
                                raise ValueError(f"installed program changed while saving rollback: {name}")
            output.flush()
            os.fsync(output.fileno())
        except BaseException:
            output.close()
            archive.unlink()
            raise
    with archive.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def apply_update(root, package_path, package_sha, base_sha, target_sha, backup_path):
    root = path_without_links(root)
    manifest = path_without_links(root / MANIFEST)
    backup_path = path_without_links(backup_path)
    if backup_path.is_relative_to(root):
        raise ValueError("store the rollback ZIP outside the runtime directory")
    with runtime_lock(root), verified_zip(package_path, package_sha) as package:
        with manifest.open("rb") as stream:
            before_raw = manifest_bytes(stream)
        if digest(before_raw) != base_sha:
            raise ValueError("installed manifest does not match the selected base")
        after_raw = zip_manifest(package, MANIFEST)
        if digest(after_raw) != target_sha:
            raise ValueError("update manifest does not match the selected target")
        before, after, changed = manifest_changes(before_raw, after_raw)
        check_members(package, [MANIFEST, *changed])
        paths = {name: path_without_links(root / name) for name in changed}
        for name, path in paths.items():
            if installed_identity(path) != before.get(name):
                raise ValueError(f"installed member does not match its base: {name}")
            check_zip_member(package, name, after[name])
        backup_sha = save_rollback(backup_path, before_raw, after_raw, before, changed, paths)
        try:
            for name, path in paths.items():
                with package.open(name) as stream:
                    replace_from(path, stream, after[name])
            write_manifest(manifest, after_raw)
        except (Exception, KeyboardInterrupt) as error:
            try:
                with verified_zip(backup_path, backup_sha) as rollback:
                    restore_files(root, manifest, rollback)
                error.add_note("Changed files rolled back to their original versions.")
            except (Exception, KeyboardInterrupt) as recovery_error:
                error.add_note(f"Automatic rollback was interrupted: {recovery_error}")
            error.add_note(f"Rollback ZIP: {backup_path} (SHA-256 {backup_sha})")
            raise
    return {"status": "APPLIED", "manifest_sha256": target_sha, "changed_members": changed,
            "rollback": str(backup_path), "rollback_sha256": backup_sha}


def restore_files(root, manifest, package):
    before_raw = zip_manifest(package, "before.json")
    after_raw = zip_manifest(package, "after.json")
    with manifest.open("rb") as stream:
        current_manifest = manifest_bytes(stream)
    if current_manifest not in {before_raw, after_raw}:
        raise ValueError("installed manifest matches neither side of the saved rollback")
    before, after, changed = manifest_changes(before_raw, after_raw)
    backed_up = {name: "old/" + name for name in changed if name in before}
    check_members(package, ["before.json", "after.json", *backed_up.values()])
    for name, member in backed_up.items():
        check_zip_member(package, member, before[name])
    candidates = {}
    for name in changed:
        path = path_without_links(root / name)
        current = installed_identity(path)
        if current == before.get(name):
            continue
        if current != after[name]:
            raise ValueError(f"installed member matches neither saved version: {name}")
        candidates[name] = path
    for name, path in candidates.items():
        if name in backed_up:
            with package.open(backed_up[name]) as stream:
                replace_from(path, stream, before[name])
        else:
            path.unlink()
    if current_manifest != before_raw:
        write_manifest(manifest, before_raw)
    return {"status": "ROLLED_BACK", "manifest_sha256": digest(before_raw),
            "restored_members": list(candidates)}


def rollback_update(root, backup_path, backup_sha):
    root = path_without_links(root)
    manifest = path_without_links(root / MANIFEST)
    with runtime_lock(root), verified_zip(backup_path, backup_sha) as package:
        return restore_files(root, manifest, package)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    apply = actions.add_parser("apply")
    apply.add_argument("--base-manifest-sha256", required=True)
    apply.add_argument("--target-manifest-sha256", required=True)
    apply.add_argument("--rollback-file", type=Path, required=True, help="new ZIP outside the runtime")
    rollback = actions.add_parser("rollback")
    for action in (apply, rollback):
        action.add_argument("--runtime", type=Path, required=True, help="closed AAOS runtime directory")
        action.add_argument("--archive", type=Path, required=True)
        action.add_argument("--sha256", required=True, help="known SHA-256 of the selected archive")
    args = parser.parse_args(argv)
    try:
        if args.action == "apply":
            result = apply_update(args.runtime, args.archive, args.sha256, args.base_manifest_sha256,
                                  args.target_manifest_sha256, args.rollback_file)
        else:
            result = rollback_update(args.runtime, args.archive, args.sha256)
    except (OSError, ValueError, TypeError, KeyError, zipfile.BadZipFile) as error:
        print(str(error), file=sys.stderr)
        for note in getattr(error, "__notes__", ()):
            print(note, file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
