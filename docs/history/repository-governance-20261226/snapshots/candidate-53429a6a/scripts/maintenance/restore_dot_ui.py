"""Restore the pinned SUP-042 UI from the checkout without overwriting local work."""

import argparse
import csv
import hashlib
import io
import json
import re
import stat
import sys
import tarfile
from pathlib import Path
from zipfile import BadZipFile, ZipFile

ROOT = Path(__file__).resolve().parents[2]
REGISTRY = "docs/current/AAOS-UI-AUTHORITY.json"
BUNDLE = "workspace/intake/20261221-ui-authority/dot/tide-liquid-r6.tar.xz"
BUNDLE_SHA = "4e44ba3031e8c5ee7ca2c05832e3d4b7e2d1b900fadb71cacdb9b1dc4d884a7e"
ARCHIVE = ".project-local/archives/frontend-ui"
FIRST = "20261221-tide-liquid"
VERSIONS = [FIRST, *(f"{FIRST}-r{i}" for i in range(1, 7))]
LATEST = VERSIONS[-1]
ORIGINAL = "history/20261221/originals/studio/Tide-Liquid/index.html.source"
ORIGINAL_SHA = "bc0d63fdf74e0f62dd9b2f9f35948a01c2712a466507604bf5b0de4ed3268264"
MANIFEST = "history/20261221/manifest.json"
INDEX = f"records/{LATEST}/能力与方向索引.csv"
CHECK = f"records/{LATEST}/anchor-check.json"
METADATA = {
    "GUIDE.md",
    "README.md",
    "CHANGELOG.md",
    "validation/anchors.json",
    "records/20261221/migration.json",
    MANIFEST,
    INDEX,
    CHECK,
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def local(name, *, mkdir=False):
    """Check every existing component, including dangling links and Windows junctions."""
    path = ROOT
    for part in name.split("/"):
        require(part not in ("", ".", "..") and not set(part) & set("\\:"), name)
        path /= part
        if mkdir and path != ROOT / name:
            path.mkdir(exist_ok=True)
        try:
            info = path.lstat()
        except FileNotFoundError:
            continue
        reparse = getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
        expected = stat.S_ISREG if path == ROOT / name else stat.S_ISDIR
        require(not reparse and expected(info.st_mode), f"unsafe path: {path}")
    return path


def read_bundle():
    data = local(BUNDLE).read_bytes()
    require(digest(data) == BUNDLE_SHA, "bundle checksum")
    allowed = METADATA.copy()
    for version in VERSIONS:
        folder = "20261221" if version == FIRST else version
        allowed.add(f"history/{folder}/source-{folder}.zip")
        if version != FIRST:
            allowed.add(f"records/{version}/version.json")
            area = "history" if version == VERSIONS[1] else "records"
            allowed.add(f"{area}/{version}/parent.json")
    files = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:xz") as archive:
        for item in archive:
            require(item.isfile() and item.name in allowed, item.name)
            allowed.remove(item.name)
            files[item.name] = archive.extractfile(item).read()
    require(not allowed, f"missing archive members: {sorted(allowed)}")
    return files


def assemble(snapshot):
    with ZipFile(io.BytesIO(snapshot)) as archive:
        parts = json.loads(archive.read("parts.json"))
        require(len(parts) == len(set(parts)) == 21, "source count")
        for name in parts:
            require(re.fullmatch(r"[a-z0-9-]+\.(js|css|part)", name), name)
        names = ["build.cjs", "parts.json", *(f"src/{name}" for name in parts)]
        require(sorted(names) == sorted(archive.namelist()), "snapshot member list")
        source = {name: archive.read(name) for name in names}
    page = b"".join(source[f"src/{name}"] for name in parts)
    return source, page


def verified_files():
    active = json.loads(local(REGISTRY).read_bytes())
    require(active["version"] == LATEST and active["supersession"] == "SUP-042",
            "Historical SUP-042 restoration is not current. Read docs/history/20261225-sideglass-supersession/README.md and use the isolated c367 historical checkout; no writes were made.")
    files = read_bundle()
    require(digest(files[MANIFEST]) == active["archive_sha256"], MANIFEST)
    origin = [r for r in json.loads(files[MANIFEST]) if r["archive"] == ORIGINAL]
    require(len(origin) == 1 and origin[0]["sha256"] == ORIGINAL_SHA, ORIGINAL)
    prior = None
    for version in VERSIONS:
        if version == FIRST:
            record = json.loads(files[f"history/{VERSIONS[1]}/parent.json"])
        else:
            area = "history" if version == VERSIONS[1] else "records"
            require(json.loads(files[f"{area}/{version}/parent.json"]) == prior, version)
            record = json.loads(files[f"records/{version}/version.json"])
            require(record.get("parent_version", prior["version"]) == prior["version"], version)
        require(record["version"] == version and record["supersession"] == "SUP-042", version)
        folder = "20261221" if version == FIRST else version
        key = f"history/{folder}/source-{folder}.zip"
        require(record["snapshot"] == f"{ARCHIVE}/{key}", key)
        require(digest(files[key]) == record["snapshot_sha256"], key)
        source, page = assemble(files[key])
        require(digest(page) == record["sha256"] and len(page) == record["bytes"], version)
        if version == FIRST:
            require(digest(page) == ORIGINAL_SHA and len(page) == origin[0]["size"], ORIGINAL)
            files[ORIGINAL] = page
        if version == LATEST:
            require(record == active, "registry changed since this bundle was made")
            files.update({f"current/{key}": value for key, value in source.items()})
            files["current/index.html"] = page
        prior = record
    rows = list(csv.reader(io.StringIO(files[INDEX].decode("utf-8-sig"))))[1:]
    anchors = json.loads(files["validation/anchors.json"])
    require(len(rows) == len({row[0] for row in rows}) == len(set(anchors)) == 535, INDEX)
    require(sorted(row[-1] for row in rows) == sorted(anchors), INDEX)
    check = json.loads(files[CHECK])
    require(check["entry"] == active["sha256"] and check["ids"] == len(rows), CHECK)
    return files


def restore(files):
    # Preflight the entire target set before creating even one missing file.
    missing = []
    for key, data in files.items():
        name = f"{ARCHIVE}/{key}"
        path = local(name)
        if path.exists():
            require(path.read_bytes() == data, f"preserving different local file: {name}")
        else:
            missing.append((name, data))
    for folder in ("current", "current/src"):
        path = ROOT / ARCHIVE / folder
        if path.is_dir():
            allowed = {
                key[len(folder) + 1 :].split("/")[0]
                for key in files
                if key.startswith(folder + "/")
            }
            require(all(p.name in allowed for p in path.iterdir()), f"unexpected files in {folder}")
    for name, data in missing:
        with local(name, mkdir=True).open("xb") as out:
            out.write(data)
    return len(missing)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--list", action="store_true", help="check inputs and list files, no writes"
    )
    args = parser.parse_args()
    files = verified_files()
    if args.list:
        for key, data in sorted(files.items()):
            print(digest(data), key)
    else:
        print(json.dumps({"current": LATEST, "created": restore(files), "files": len(files)}))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError, BadZipFile, tarfile.TarError) as exc:
        sys.exit(f"UNVERIFIED: {exc}")
