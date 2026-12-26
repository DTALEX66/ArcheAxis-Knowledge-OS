"""Stage only the official Windows runtime and license required by OpenMAIC workers."""
from __future__ import annotations

import argparse
import hashlib
import urllib.request
import zipfile
from pathlib import Path
from tempfile import TemporaryDirectory

DIST = "node-v24.21.0-win-x64"
URL = f"https://nodejs.org/dist/v24.21.0/{DIST}.zip"
ARCHIVE_BYTES = 37_618_919
ARCHIVE_SHA256 = "158f7685b44de51f6c0df1d153526cbcd3e1bc739a8dfc607721cef75de9e541"
MEMBERS = {
    "node.exe": (93_580_104, "ba4e6d110e8c1592a1ecd390f6b05f3da124b13871a5be62b341a07a853c6c32"),
    "LICENSE": (160_555, "ed34dd8e3f0a78dbaf00d0444ce8e285b015b765379c2e17880455f70370f8e9"),
}


def copy_verified(source, destination: Path, expected_size: int, expected_sha: str) -> None:
    digest = hashlib.sha256()
    size = 0
    with destination.open("xb") as output:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            size += len(block)
            if size > expected_size:
                raise ValueError("OpenMAIC Node input exceeds the pinned size")
            digest.update(block)
            output.write(block)
    if size != expected_size or digest.hexdigest() != expected_sha:
        raise ValueError("OpenMAIC Node input does not match the pinned identity")


def prepare(destination: Path) -> None:
    if destination.exists() or destination.is_symlink():
        raise FileExistsError(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="openmaic-donor-", dir=destination.parent) as scratch:
        scratch_path = Path(scratch)
        archive = scratch_path / "node.zip"
        with urllib.request.urlopen(URL, timeout=45) as response:
            copy_verified(response, archive, ARCHIVE_BYTES, ARCHIVE_SHA256)
        payload = scratch_path / "payload"
        payload.mkdir()
        with zipfile.ZipFile(archive) as distribution:
            for name, (size, digest) in MEMBERS.items():
                member = distribution.getinfo(f"{DIST}/{name}")
                if member.file_size != size:
                    raise ValueError("OpenMAIC Node member does not match the pinned size")
                with distribution.open(member) as source:
                    copy_verified(source, payload / name, size, digest)
        payload.rename(destination)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--destination", type=Path, required=True)
    args = parser.parse_args()
    prepare(args.destination)
    print(f"OpenMAIC Windows donor verified: {DIST} {MEMBERS['node.exe'][1]}")


if __name__ == "__main__":
    main()
