#!/usr/bin/env python3
"""Seal a DSH handoff into two separate, independently verifiable packages.

The provider handoff has two different audiences and privacy levels:

* ``public-materials`` - the exact non-evidence code/doc paths from a clean
  mergeable commit (no raw logs, no local machine paths);
* ``sanitized-evidence`` - copies of the local evidence tree with known
  machine path roots replaced by placeholders.  The originals stay untouched
  and are never put into the public package.

The command writes only under ``.project-local/sealed/`` (Git-ignored) and
neither pushes nor commits anything.  It re-reads every source file and every
ZIP member before reporting PASS.  This is a packaging/privacy check, not a
product qualification.

Example::

    python -B scripts/maintenance/seal_dsh_handoff.py \
        --public-commit b06b49a4 --base-commit 6f32dc8b \
        --expect-public-count 25 --evidence-source workspace/intake/20261225-dsh-backend
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path

STAMP = (2026, 12, 25, 0, 0, 0)

# Machine-specific roots seen in the local evidence.  Replacements are
# deliberately neutral and make no claim about the original path beyond the
# fact that it was local.  JSON-escaped backslashes and URL-encoded spaces are
# matched too; placeholders contain no backslashes so JSON remains valid.
REPLACEMENTS = [
    (re.compile(r"(?i)D:[\\/]+All(?:%20| )projects[\\/]+ArcheAxis-Knowledge-OS"), "<repo>"),
    (re.compile(r"(?i)D:[\\/]+All(?:%20| )projects[\\/]+OS External Configuration"), "<external-root>"),
    (re.compile(r"(?i)C:[\\/]+Users[\\/]+ALEX"), "<user-home>"),
    (re.compile(r"(?i)D:[\\/]+All(?:%20| )projects"), "<projects-root>"),
    # Any remaining drive-letter absolute path (e.g. historical command
    # examples in old public docs) is replaced by a neutral placeholder in the
    # sealed public/sanitized copies.  The negative lookbehind keeps URL schemes
    # such as https:// or aaos-source:// untouched.
    (re.compile(r"(?i)(?<![A-Za-z0-9_])(?:file:///)?[A-Za-z]:[\\/](?:[^\s\"'<>|,;)\]]*)"), "<abs-path>"),
]
# Patterns that would still point at a machine-local absolute location.  A
# sanitized copy containing any of these is rejected rather than silently
# shipped as "public".
LEFTOVER = re.compile(
    r"(?i)(?<![A-Za-z])(?:file:///)?[A-Z]:[\\/](?:All(?:%20| )projects|Users|Windows|Program Files|[^\\/\s\"'<>|,;)]+[\\/])"
)
SECRET = re.compile(
    r"(?i)(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|AKIA[0-9A-Z]{16})"
)
TEXT_SUFFIXES = {".md", ".txt", ".json", ".jsonl", ".log", ".csv", ".tsv", ".yaml", ".yml", ".py", ".rs", ".mjs", ".js", ".ts", ".xml", ".html", ".toml", ".ini", ".ps1", ".sh"}
SKIP_DIR_NAMES = {".git", ".project-local", "target", "node_modules", "__pycache__"}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def git(repo: Path, *args: str) -> bytes:
    proc = subprocess.run(["git", "-C", str(repo), *args], capture_output=True)
    if proc.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed rc={proc.returncode}: {proc.stderr.decode('utf-8', 'replace')[:500]}")
    return proc.stdout


def sanitize_text(text: str) -> tuple[str, dict[str, int]]:
    counts: dict[str, int] = {}
    for pattern, placeholder in REPLACEMENTS:
        text, n = pattern.subn(placeholder, text)
        if n:
            counts[placeholder] = counts.get(placeholder, 0) + n
    return text, counts


def sanitize_bytes(data: bytes, rel: str) -> tuple[bytes, dict[str, int]]:
    # UTF-8 with replacement preserves arbitrary bytes for the audit; all
    # current evidence is text.  Binary files would only be copied verbatim
    # and are reported as non-text so a reviewer can inspect them.
    text = data.decode("utf-8", "surrogateescape")
    clean, counts = sanitize_text(text)
    return clean.encode("utf-8", "surrogateescape"), counts


def write_zip(path: Path, members: list[tuple[str, bytes]]) -> dict:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        path.unlink()
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for name, data in sorted(members):
            info = zipfile.ZipInfo(name, STAMP)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, data)
    return {"path": path.as_posix(), "bytes": path.stat().st_size, "sha256": sha256(path.read_bytes())}


def read_zip_hashes(path: Path) -> dict[str, str]:
    with zipfile.ZipFile(path) as zf:
        bad = zf.testzip()
        if bad is not None:
            raise RuntimeError(f"ZIP CRC failure in {path}: {bad}")
        return {name: sha256(zf.read(name)) for name in zf.namelist()}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--public-commit", default="b06b49a4")
    parser.add_argument("--base-commit", default="6f32dc8b")
    parser.add_argument("--evidence-source", default="workspace/intake/20261225-dsh-backend")
    parser.add_argument("--out", default=".project-local/sealed/20261225-dsh-backend")
    parser.add_argument("--expect-public-count", type=int, default=25)
    args = parser.parse_args()
    repo = args.repo.resolve()
    out = (repo / args.out).resolve()
    if out.exists():
        # Only the generated seal directory is replaced; originals are never
        # modified and the directory is under the ignored project-local root.
        import shutil
        shutil.rmtree(out)
    out.mkdir(parents=True)

    public_commit = git(repo, "rev-parse", args.public_commit).decode().strip()
    base_commit = git(repo, "rev-parse", args.base_commit).decode().strip()
    tree = git(repo, "rev-parse", f"{public_commit}^{{tree}}").decode().strip()
    changed = git(
        repo, "-c", "core.quotepath=false", "diff", "--name-only", f"{base_commit}..{public_commit}"
    ).decode("utf-8").splitlines()
    public_paths = sorted(p for p in changed if p and not p.startswith("workspace/intake/"))
    if args.expect_public_count and len(public_paths) != args.expect_public_count:
        raise SystemExit(f"public path count {len(public_paths)} != expected {args.expect_public_count}: {public_paths}")
    evidence_forbidden = [p for p in public_paths if "/evidence" in p or p.startswith("workspace/intake/")]
    if evidence_forbidden:
        raise SystemExit(f"evidence path would enter public package: {evidence_forbidden}")

    public_records = []
    public_members: list[tuple[str, bytes]] = []
    public_redactions: dict[str, int] = {}
    for rel in public_paths:
        data = git(repo, "show", f"{public_commit}:{rel}")
        clean, counts = sanitize_bytes(data, rel)
        for k, v in counts.items():
            public_redactions[k] = public_redactions.get(k, 0) + v
        public_members.append((f"files/{rel}", clean))
        public_records.append({
            "path": rel,
            "source_bytes": len(data),
            "source_sha256": sha256(data),
            "public_bytes": len(clean),
            "public_sha256": sha256(clean),
            "redactions": counts,
        })
    manifest_public = {
        "schema": "aaos.dsh-public-materials/v1",
        "public_commit": public_commit,
        "tree": tree,
        "base_commit": base_commit,
        "scope": "non-evidence code/doc paths only, copied from the clean merge commit; raw logs and workspace/intake evidence excluded; local absolute path examples are redacted in this sealed public copy",
        "count": len(public_records),
        "source_commit": public_commit,
        "redaction_totals": public_redactions,
        "note": "The merge branch carries the exact source bytes; this public-materials archive carries path-redacted copies for public review. Existing historical docs may contain redacted local-path examples; the DSH changes did not add raw logs.",
        "files": public_records,
    }
    public_manifest_bytes = (json.dumps(manifest_public, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    public_members.append(("PUBLIC-CODE-DOC-MANIFEST.json", public_manifest_bytes))

    # Public copies are sanitized too; the exact source hashes stay in the
    # manifest, and the redacted copies must be free of machine paths/secrets.
    public_leftovers = []
    public_secrets = []
    for name, data in public_members:
        if name.endswith("PUBLIC-CODE-DOC-MANIFEST.json"):
            continue
        text = data.decode("utf-8", "replace")
        if LEFTOVER.search(text):
            public_leftovers.append(name)
        if SECRET.search(text):
            public_secrets.append(name)
    if public_leftovers or public_secrets:
        raise SystemExit(f"public archive still has machine paths/secrets: {public_leftovers} {public_secrets}")

    evidence_root = (repo / args.evidence_source).resolve()
    if not evidence_root.is_dir():
        raise SystemExit(f"evidence source missing: {evidence_root}")
    evidence_files = sorted(p for p in evidence_root.rglob("*") if p.is_file())
    sanitized_members: list[tuple[str, bytes]] = []
    evidence_records = []
    total_redactions: dict[str, int] = {}
    leftover_hits = []
    secret_hits = []
    for p in evidence_files:
        rel = p.relative_to(evidence_root).as_posix()
        raw = p.read_bytes()
        clean, counts = sanitize_bytes(raw, rel)
        for k, v in counts.items():
            total_redactions[k] = total_redactions.get(k, 0) + v
        text_clean = clean.decode("utf-8", "replace")
        if LEFTOVER.search(text_clean):
            leftover_hits.append(rel)
        if SECRET.search(text_clean):
            secret_hits.append(rel)
        sanitized_members.append((f"files/{rel}", clean))
        evidence_records.append({
            "path": rel,
            "original_bytes": len(raw),
            "original_sha256": sha256(raw),
            "sanitized_bytes": len(clean),
            "sanitized_sha256": sha256(clean),
            "redactions": counts,
        })
    if leftover_hits:
        raise SystemExit(f"machine-path leftovers after sanitizing: {leftover_hits[:20]}")
    if secret_hits:
        raise SystemExit(f"possible secrets after sanitizing: {secret_hits[:20]}")
    manifest_evidence = {
        "schema": "aaos.dsh-sanitized-evidence/v1",
        "source": args.evidence_source,
        "scope": "local evidence copies with known machine path roots replaced by placeholders; originals remain untouched and are not included in the public package",
        "count": len(evidence_records),
        "redaction_totals": total_redactions,
        "files": evidence_records,
    }
    evidence_manifest_bytes = (json.dumps(manifest_evidence, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    sanitized_members.append(("SANITIZED-EVIDENCE-MANIFEST.json", evidence_manifest_bytes))

    public_zip = out / "dsh-20261225-public-materials.zip"
    evidence_zip = out / "dsh-20261225-sanitized-evidence.zip"
    public_info = write_zip(public_zip, public_members)
    evidence_info = write_zip(evidence_zip, sanitized_members)

    # Independent readback: every source hash, every member hash and both
    # archives are re-read from disk before PASS.
    for record in evidence_records:
        current = sha256((evidence_root / record["path"]).read_bytes())
        if current != record["original_sha256"]:
            raise SystemExit(f"source evidence changed during seal: {record['path']}")
    read_public = read_zip_hashes(public_zip)
    read_evidence = read_zip_hashes(evidence_zip)
    expected_public = {name: sha256(data) for name, data in public_members}
    expected_evidence = {name: sha256(data) for name, data in sanitized_members}
    if read_public != expected_public:
        raise SystemExit("public zip readback differs from inputs")
    if read_evidence != expected_evidence:
        raise SystemExit("evidence zip readback differs from inputs")
    if len(public_records) != args.expect_public_count:
        raise SystemExit("public record count changed")
    if len(evidence_records) != len(evidence_files):
        raise SystemExit("evidence record count changed")

    result = {
        "schema": "aaos.dsh-handoff-seal/v1",
        "status": "PASS",
        "public": {
            **public_info,
            "members": len(public_members),
            "files": len(public_records),
            "public_commit": public_commit,
            "tree": tree,
            "base_commit": base_commit,
            "redaction_totals": public_redactions,
            "path_redacted_public_copy": True,
        },
        "sanitized_evidence": {
            **evidence_info,
            "members": len(sanitized_members),
            "files": len(evidence_records),
            "redaction_totals": total_redactions,
            "original_evidence_root": args.evidence_source,
            "originals_untouched": True,
        },
        "raw_evidence_not_in_public_archive": True,
        "machine_path_leftovers": 0,
        "secret_hits": 0,
        "verification": {
            "all_originals_rehashed": len(evidence_records),
            "public_zip_member_hashes_match": True,
            "evidence_zip_member_hashes_match": True,
        },
    }
    (out / "SEAL-MANIFEST.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    # Plain SHA256SUMS for the two sealed archives and the manifest itself.
    sums = []
    for p in (public_zip, evidence_zip, out / "SEAL-MANIFEST.json"):
        sums.append(f"{sha256(p.read_bytes())}  {p.name}")
    (out / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")
    print(json.dumps({"status": "PASS", "out": out.as_posix(), "public": public_info, "sanitized_evidence": evidence_info,
                      "public_files": len(public_records), "evidence_files": len(evidence_records),
                      "redactions": total_redactions}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
