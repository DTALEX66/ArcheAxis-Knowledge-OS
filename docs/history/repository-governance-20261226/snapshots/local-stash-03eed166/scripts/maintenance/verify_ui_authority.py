"""Read-only check of the selected AAOS interface and its local archive."""

import argparse
import base64
import csv
import hashlib
import json
import re
import sys
from pathlib import Path
from zipfile import BadZipFile, ZipFile

ROOT = Path(__file__).resolve().parents[2]
REGISTRY = "docs/current/AAOS-UI-AUTHORITY.json"


def require(condition, message):
    if not condition:
        raise ValueError(str(message))


def local(root, name):
    path = root / name
    require(not Path(name).is_absolute() and ".." not in Path(name).parts, name)
    require(path.resolve() == path and path.is_relative_to(root), name)
    return path


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify_history(base, info, manifest):
    records = local(ROOT, info["records"])
    report = read(records / "migration.json")
    require(report["manifest"] == info["archive_sha256"], "migration manifest")
    rows = read(manifest)
    require(len(rows) == report["records"], "record count")
    objects, seen, moved, shared = {}, set(), 0, 0
    for row in rows:
        path = local(base, row["archive"])
        require(path.is_relative_to(manifest.parent) and path not in seen, path)
        seen.add(path)
        require(path.stat().st_size == row["size"] and digest(path) == row["sha256"], path)
        first = objects.setdefault(row["sha256"], path)
        if first != path and first.samefile(path):
            shared += 1
        if row["action"] == "归档迁出":
            moved += 1
            former = local(ROOT, row["source"])
            if row["source"] == report["old_redirect"]:
                stub = former.read_text(encoding="utf-8")
                href = re.search(r'<a href="([^"]+)">', stub)
                require(href and (former.parent / href[1]).resolve() == ROOT / info["entry"], former)
                require("location.search+location.hash" in stub and len(stub) < 1024, former)
                require(row["sha256"] == report["sha256"], "original page")
            else:
                require(not former.exists(), f"retired path reused: {former}")
    require(moved == report["relocated"] and len(rows) - moved == report["archival_copies"], "actions")
    require(len(objects) == report["unique_sha256"], "unique content")
    require(any(r["source"] == report["old_redirect"] for r in rows), "missing origin")
    linked = local(ROOT, info["linked_archive"])
    require(digest(linked) == info["linked_sha256"], "linked resources")
    sources = {row["source"] for row in rows}
    additional = read(linked)
    for row in additional:
        path = local(base, row["archive"])
        require(path.is_relative_to(manifest.parent), path)
        require(set(row["pages"]) <= sources, "unknown gallery")
        require(path.stat().st_size == row["size"] and digest(path) == row["sha256"], path)
        objects.setdefault(row["sha256"], path)
    all_rows = rows + additional
    require(len({r["source"] for r in all_rows}) == len(all_rows), "duplicate original path")
    with (records / "迁移清单.csv").open(encoding="utf-8-sig", newline="") as stream:
        table = list(csv.reader(stream))[1:]
        require([r[1:5] for r in table] == [
            [r["source"], r["archive"], str(r["size"]), r["sha256"]] for r in all_rows
        ], "migration table")
    with (records / "清理清单.csv").open(encoding="utf-8-sig", newline="") as stream:
        table = list(csv.reader(stream))[1:]
        require([(r[0], r[2], r[3]) for r in table] == [
            (r["source"], r["archive"], r["sha256"]) for r in rows if r["action"] == "归档迁出"
        ], "retirement table")
    for row in read(records / "checksums.json"):
        path = local(base, row["path"])
        require(path.stat().st_size == row["bytes"] and digest(path) == row["sha256"], path)
    return {"history": len(all_rows), "objects": len(objects), "hardlink_aliases": shared}


def verify(history=False):
    info = read(ROOT / REGISTRY)
    control = read(ROOT / "docs/current/AAOS-ACTIVE-EXECUTION.json")
    design = read(ROOT / "config/product/UI_CONTRACT_V2.json")["uiDesignAuthority"]
    require(control["ui_design_authority"] == design["registry"] == REGISTRY, "routing")
    require(design["decision"] == info["supersession"], "decision")
    for file in control["design_overlays"]:
        scope = read(local(ROOT, file))["ui_design_scope"]
        require(scope["role"] == "reference_only" and scope["current"] == REGISTRY, file)
    for name in ("index", "changelog", "intake", "entry", "source_order", "build", "archive", "snapshot"):
        require(local(ROOT, info[name]).is_file(), f"missing {info[name]}")
    entry = local(ROOT, info["entry"])
    current, base = entry.parent, entry.parent.parent
    require(current == ROOT / ".project-local/archives/frontend-ui/current", "unexpected UI root")
    require(list(current.rglob("*.html")) == [entry], "duplicate UI pages")
    require(entry.name == "index.html" and entry.stat().st_size == info["bytes"], entry)
    require(digest(entry) == info["sha256"], "page fingerprint")
    require(local(ROOT, info["source"]) == current / "src", "source")
    require(ROOT / info["source_order"] == current / "parts.json", "order")
    require(ROOT / info["build"] == current / "build.cjs", "build")
    names = read(current / "parts.json")
    require(names and all(re.fullmatch(r"[a-z0-9-]+\.(js|css|part)", n) for n in names), "source names")
    require(sorted(names) == sorted(p.name for p in (current / "src").iterdir()), "source list")
    source = [local(current / "src", name) for name in names]
    require(b"".join(p.read_bytes() for p in source) == entry.read_bytes(), "assembly")
    # The offline prototype embeds the same complete Owner SVG the client serves.
    brand = ROOT / "frontend/src/assets/brand/AAOS-2.svg"
    require(digest(brand) == "07d3a4e5aea9ff7db4f76b28c0bc18d3ff196eadb526650c265c5904df057fcb", "SUP-038 artwork")
    workspace = (current / "src/workspace.js").read_text(encoding="utf8")
    marks = re.findall(r'^const brand=`<img class="aaos-brand-mark" alt="星环知识系统" [^>]*src="data:image/svg\+xml;base64,([^"]+)">`$', workspace, re.M)
    require(len(marks) == 1 and base64.b64decode(marks[0], validate=True) == brand.read_bytes(), "SUP-038 title bar")
    snapshot = local(ROOT, info["snapshot"])
    require(digest(snapshot) == info["snapshot_sha256"], "source snapshot")
    with ZipFile(snapshot) as z:
        files = [current / "build.cjs", current / "parts.json", *source]
        expected = {p.relative_to(current).as_posix(): p for p in files}
        require(sorted(expected) == sorted(z.namelist()), "snapshot file list")
        for name, path in expected.items():
            require(z.read(name) == path.read_bytes(), path)
    manifest = local(ROOT, info["archive"])
    require(digest(manifest) == info["archive_sha256"], "manifest")
    result = {"version": info["version"], "parts": len(names), "sha256": info["sha256"]}
    if history:
        result.update(verify_history(base, info, manifest))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--history", action="store_true", help="also read every migrated file and receipt")
    try:
        print(json.dumps(verify(parser.parse_args().history)))
    except (OSError, ValueError, BadZipFile, KeyError, TypeError) as error:
        print(f"UNVERIFIED: {error}", file=sys.stderr)
        sys.exit(1)
