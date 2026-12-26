"""The selected OpenMAIC runtime closure.

A staging manifest cannot be written by hand for hundreds of adapter files, and
an unlisted file would silently change what an installation ships. This module
therefore owns one explicit selection: which worker scripts and which vendor
directories travel beside them. ``RUNTIME-CLOSURE.json`` is generated from that
selection and rechecked byte-for-byte before staging.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

SCHEMA = "archeaxis.openmaic-runtime-closure/v1"
ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "services/learning-providers/openmaic"
MANIFEST = SOURCE / "RUNTIME-CLOSURE.json"

# Every adapter Core can resolve as a fixed sibling of the configured scene
# script, plus the guard file the outline adapter pins by SHA.
WORKERS = (
    "scene-build-worker.mjs",
    "outline-replay-worker.mjs",
    "outline-prompt-guard.mjs",
    "slide-prompt-worker.mjs",
    "slide-reply-worker.mjs",
    "slide-normalize-worker.mjs",
    "quiz-replay-worker.mjs",
    "quiz-actions-replay-worker.mjs",
    "slide-actions-replay-worker.mjs",
    "interactive-prompt-worker.mjs",
    "interactive-normalize-worker.mjs",
    "interactive-outline-worker.mjs",
    "pptx-import-worker.mjs",
)

# The exact donor and locked-dependency closures those adapters import. Only
# these directories are copied; other material in the donor checkout is not.
VENDORS = (
    "vendor/generation-0.3.28",
    "vendor/generation-0.3.28-outline",
    "vendor/generation-0.3.28-quiz",
    "vendor/generation-0.3.28-quiz-actions",
    "vendor/dsl-0.12.0-actions",
    "vendor/scene-content-0.3.28-original",
    "vendor/generation-0.3.28-slide-actions",
    "vendor/prompts-1.3.0-interactive-outline",
    "vendor/npm",
    "vendor/pptx-importer-0.3.1",
    "vendor/pptx-dom-25.0.1",
)

PPTX_REQUIRED = {
    "pptx-import-worker.mjs": "cf488c55685b417097d55e86310e86beb8a06286980095d9668afd54ea9db7af",
    "vendor/pptx-importer-0.3.1/index.mjs": "6a15b9cde267a1bead50772fc789e50204094007399ee23c5d1e9b5503b77405",
    "vendor/pptx-importer-0.3.1/LICENSE": "ba252563743227138231604c9138dd400faca5a10c3cf206b466e5466c565a19",
    "vendor/pptx-importer-0.3.1/ORIGINALS.json": "81265056a4a4b115207ce49a5f88ce2b016b7195bb7e89203d578f986bf213a1",
    "vendor/pptx-dom-25.0.1/dom-host.cjs": "1a8de62b6336e1eb96c44ead682055a3baef692c826f4762ad0e9975aba60a32",
    "vendor/pptx-dom-25.0.1/xhr-sync-worker.js": "a0498e247544e66795565a474d50a6b1566acacafc1339bcc43587ca1f9a9a50",
    "vendor/pptx-dom-25.0.1/THIRD_PARTY_LICENSES.txt": "f31db8a619f7968eb39b109ac6cc1877acfae33dd5638fa5205d07d235541e9a",
    "vendor/pptx-dom-25.0.1/ORIGINALS.json": "a5c944879df11c652ca5f310b49eb89e896707b72fbac37740ac6bad020ba15e",
}


def row(path: Path) -> dict[str, object]:
    raw = path.read_bytes()
    return {"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}


def selected_files() -> list[str]:
    files: list[str] = []
    for name in WORKERS:
        if not (SOURCE / name).is_file():
            raise ValueError(f"selected worker is missing: {name}")
        files.append(name)
    for directory in VENDORS:
        root = SOURCE / directory
        if not root.is_dir():
            raise ValueError(f"selected vendor directory is missing: {directory}")
        for path in sorted(root.rglob("*")):
            if path.is_file() and not path.is_symlink():
                files.append(path.relative_to(SOURCE).as_posix())
    return sorted(files)


def verify_pptx_members(files: dict[str, dict[str, object]]) -> dict[str, dict[str, object]]:
    for relative, digest in PPTX_REQUIRED.items():
        member = files.get(relative)
        if not isinstance(member, dict) or member.get("sha256") != digest:
            raise ValueError(f"Missing or changed OpenMAIC PPTX import member: {relative}")
    return files


def rows() -> dict[str, dict[str, object]]:
    return verify_pptx_members({relative: row(SOURCE / relative) for relative in selected_files()})


def document() -> dict[str, object]:
    return {"schema": SCHEMA, "workers": list(WORKERS), "vendors": list(VENDORS),
            "files": rows()}


def write(path: Path = MANIFEST) -> None:
    payload = document()
    path.write_text(json.dumps(payload, indent=1, sort_keys=True) + "\n", encoding="utf-8", newline="\n")


def load(path: Path = MANIFEST) -> dict[str, dict[str, object]]:
    document_value = json.loads(path.read_text(encoding="utf-8"))
    if document_value.get("schema") != SCHEMA or not isinstance(document_value.get("files"), dict):
        raise ValueError("OpenMAIC runtime closure manifest is invalid")
    return verify_pptx_members(document_value["files"])


if __name__ == "__main__":
    write()
    print(f"wrote {MANIFEST} with {len(rows())} files")
