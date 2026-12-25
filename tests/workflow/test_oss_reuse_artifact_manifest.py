"""The generated OSS-reuse tables stay out of Git, and the tracked manifest keeps proving it.

Why this gate exists rather than a comment: the round that produced the crosswalk also produced a
20,584-line / 992,500-byte JSON and a 692-line CSV, and committed both beside the 137-line script
that derives them. A committed derived table can only ever be in one of two states — regenerated on
every input edit (a 20k-line diff each time), or left behind (a stale table that still *looks*
authoritative). The incoming payload was already in the second state: it hashed two of its six
inputs at digests matching no committed revision of those files, so the table described somebody's
working tree rather than any recorded state of the repository.

So Git tracks the generator plus one small manifest, and the payload is regenerated into the
project-owned ignored artifact root. What the assertions below refuse to accept is the failure mode
a generated table always invites: "the file exists, therefore it is verified".

Each assertion is paired with a control that plants the matching fault, because a check that cannot
fail guards nothing.
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import pytest

from scripts.maintenance.authority_routes import CONSOLIDATION, REGISTRY, public_path, resolve

ROOT = Path(__file__).resolve().parents[2]
MANIFEST_PATH = ROOT / "config/provenance/oss-reuse-crosswalk.json"
ARCHIVED_MANIFEST_PATH = ROOT / "docs/history/repository-consolidation-20261019/current/OSS-REUSE-CROSSWALK-20261008.manifest.json"
GENERATOR = ROOT / "scripts/audit/build_oss_reuse_inventory.py"
DECISIONS = ROOT / "docs/history/repository-consolidation-20261019/current/OSS-REUSE-DECISIONS-20261008.json"
VERIFICATION = ROOT / "docs/history/repository-consolidation-20261019/current/OSS-REUSE-VERIFICATION-20261008.json"
TRACKED_TABLES = (
    "docs/current/OSS-REUSE-CROSSWALK-20261008.json",
    "docs/current/OSS-REUSE-CROSSWALK-20261008.csv",
)
# This is a live output directory, not a citation, so it follows the layout `dev.py` builds rather
# than the archive the moved run directories went to: `runs/<identity>/<run_id>/artifacts`, with the
# same identity digest the launcher uses, so a linked worktree never writes into another's run root.
VERIFY_SCRATCH = (ROOT / ".project-local" / "runs"
                  / hashlib.sha256(str(ROOT).casefold().encode()).hexdigest()[:10]
                  / "oss-manifest-verify" / "artifacts")
PUBLIC_INDEX = ROOT / "docs/current/AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md"
PUBLIC_INDEX_LOCATOR = PUBLIC_INDEX.relative_to(ROOT).as_posix() + "#b10"
# Tokens that belong to unpublished evidence only. The public manifest must not send a reader to
# the private intake report or to a machine-local run root; those locations are not reproduced by
# the public acceptance index and are not required for verification.
PRIVATE_EVIDENCE_TOKENS = ("workspace/intake", ".project-local", "B10-R2-SUPPLY-CHAIN-REPAIR.md")

CRLF = bytes([13, 10])
LF = bytes([10])


def portable_digest(raw: bytes) -> str:
    """Hash the bytes with the line terminator folded to LF.

    The generator writes the JSON through text-mode ``Path.write_text`` and the CSV through
    ``csv.writer`` with no explicit lineterminator, so on Windows both land as CRLF while
    ``.gitattributes`` pins tracked text to LF. Only this normalised form compares across machines;
    the manifest also records the raw on-disk digest, but as a fact about the machine that produced
    it, never as something asserted here.

    Applies to the GENERATED tables only. The generator hashes its INPUTS with ``read_bytes()`` and
    ``hashlib`` directly, so an input's own terminator is part of its identity — the historical
    369-row pool CSV really does carry CRLF in its committed blob, and folding it reports a drift
    that has not happened. Inputs are therefore compared raw, below.
    """
    return hashlib.sha256(raw.replace(CRLF, LF)).hexdigest()


def input_digest(path: Path) -> str:
    """An input's identity exactly the way the generator computes it: raw bytes, no folding."""
    return hashlib.sha256(path.read_bytes()).hexdigest()


def tracked_files(pattern: str | tuple[str, ...]) -> list[str]:
    """Paths Git currently tracks under `pattern` — read from the index, not the filesystem."""
    args = (pattern,) if isinstance(pattern, str) else pattern
    listing = subprocess.run(["git", "-C", str(ROOT), "ls-files", "--", *args],
                             capture_output=True, text=True, encoding="utf-8")
    assert listing.returncode == 0, f"git ls-files failed, so this check has no subject: {listing.stderr}"
    return sorted(line for line in listing.stdout.splitlines() if line.strip())


def regenerate(out_dir: Path) -> dict[str, bytes]:
    """Run the tracked generator out of the tracked inputs and hand back the produced bytes."""
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / "OSS-REUSE-CROSSWALK-20261008.json"
    # main() calls output.relative_to(root), so the output must sit inside the repository; a system
    # temp directory is refused by the generator itself. This scratch is under the ignored root.
    command = [sys.executable, str(GENERATOR), "--root", str(ROOT),
               "--decisions", str(DECISIONS), "--verification", str(VERIFICATION),
               "--output", str(target)]
    proc = subprocess.run(command, cwd=str(ROOT), capture_output=True, text=True,
                          encoding="utf-8", errors="replace")
    assert proc.returncode == 0, f"generator failed rc={proc.returncode}: {proc.stdout}\n{proc.stderr}"
    produced = {"json": target.read_bytes(), "csv": target.with_suffix(".csv").read_bytes()}
    # The floor an emptied table trips: content, not existence, is what makes a payload verifiable.
    for key, raw in produced.items():
        assert len(raw) > 1000, f"{key}: produced {len(raw)} bytes, an empty or truncated payload"
    return produced


def pairing_failures(manifest_path: Path, produced: dict[str, bytes]) -> list[str]:
    """Every way the tracked pointer can fail to describe the generator's real output.

    Returns reasons rather than a boolean so no caller can mistake "I did not read this" for a pass.
    `produced` may be empty when only the always-available halves are being checked.
    """
    if not manifest_path.is_file():
        return [f"manifest-missing: {manifest_path} is absent, so nothing records which bytes the "
                "generated tables are supposed to have"]
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        return [f"manifest-unparsable: {error}"]

    reasons: list[str] = []

    generator_raw = GENERATOR.read_bytes()
    if hashlib.sha256(generator_raw).hexdigest() != data["generator"]["sha256"]:
        reasons.append(
            "generator-drift: the tracked generator no longer hashes to the value the manifest "
            f"records ({data['generator']['sha256'][:16]}...). The tables it produces are not the "
            "ones described here, so regenerate them and re-record the manifest."
        )
    if portable_digest(generator_raw) != hashlib.sha256(generator_raw).hexdigest():
        reasons.append("generator-not-lf: the tracked generator itself carries CRLF bytes, so the "
                       "recorded raw digest would stop being comparable across machines")

    if data["generator"]["bytes"] != len(generator_raw):
        reasons.append("generator-size-drift: generator bytes differ from the recorded size")
    for field, expected in (("decisions_input", DECISIONS), ("verification_input", VERIFICATION)):
        entry = data[field]
        raw = expected.read_bytes()
        if entry["path"] != expected.relative_to(ROOT).as_posix() or entry["sha256"] != hashlib.sha256(raw).hexdigest() or entry["bytes"] != len(raw):
            reasons.append(f"control-input-drift[{field}]: recorded path/bytes/SHA disagree with generator controls")

    for key, raw in produced.items():
        entry = data["outputs"][key]
        digest = portable_digest(raw)
        if digest != entry["sha256_portable"]:
            reasons.append(f"digest-mismatch[{key}]: produced bytes hash to {digest[:16]}... but the "
                           f"manifest records {entry['sha256_portable'][:16]}...")
        if len(raw.replace(CRLF, LF)) != entry["bytes_portable"]:
            reasons.append(f"size-mismatch[{key}]: produced {len(raw.replace(CRLF, LF))} portable bytes, manifest records "
                           f"{entry['bytes_portable']}")

    # The structural floor for "lossless", taken from the crosswalk's own definition: one record per
    # source row, and one CSV data row per record. An emptied or silently collapsed table fails here
    # even if a digest were somehow made to agree with it.
    source_rows = sum(meta["recorded_rows"] for meta in data["inputs"].values())
    if len(data["inputs"]) != 6 or source_rows < 701:
        reasons.append("source-floor-not-lossless: require all six sources and at least the retained 701 rows")
    if data["outputs"]["json"]["pool_record_count"] != 369:
        reasons.append("historical-pool-count-drift: require the original 369-row pool")
    json_out, csv_out = data["outputs"]["json"], data["outputs"]["csv"]
    if json_out["record_count"] != source_rows:
        reasons.append(f"record-count-not-lossless: the manifest records {json_out['record_count']} "
                       f"records against {source_rows} source rows across the six inputs")
    if csv_out["data_rows"] != json_out["record_count"]:
        reasons.append(f"csv-record-disagreement: csv carries {csv_out['data_rows']} data rows against "
                       f"{json_out['record_count']} json records")

    for path, meta in data["inputs"].items():
        current = input_digest(ROOT / path) if (ROOT / path).is_file() else "ABSENT"
        if meta["sha256_of_bytes_read_by_generator"] != current:
            reasons.append(f"input-drift[{path}]: the payload recorded input digest "
                           f"{meta['sha256_of_bytes_read_by_generator'][:16]}... but this file is "
                           f"{current[:16]}...")

    re_tracked = tracked_files(TRACKED_TABLES)
    if re_tracked:
        reasons.append(f"payload-is-tracked-again: {re_tracked} are in the index. The rule this "
                       "manifest records is that the generator is tracked and the derived payload "
                       "is not.")
    return reasons


def public_pointer_failures(manifest_path: Path, *, index_path: Path | None = None) -> list[str]:
    """Every way the published provenance can still name unpublished evidence or lose its digest markers.

    The acceptance index is a living public document edited by other rounds; its B10 section digest is
    recorded for readers but deliberately not asserted here, because edits to other sections (or later
    updates to B10) must not turn a correct provenance pointer into a false failure. What is asserted:
    the anchor exists, no private intake or local-run path is recorded, and every public digest marker
    agrees with the detailed generator/inputs/outputs fields that the pairing checker already verifies.
    """
    index_path = index_path or PUBLIC_INDEX
    if not manifest_path.is_file():
        return [f"manifest-missing: {manifest_path} is absent, so no public provenance pointers exist"]
    text = manifest_path.read_text(encoding="utf-8")
    try:
        data = json.loads(text)
    except json.JSONDecodeError as error:
        return [f"manifest-unparsable: {error}"]
    reasons: list[str] = []

    for token in PRIVATE_EVIDENCE_TOKENS:
        if token in text:
            reasons.append(f"private-evidence-locator-present: the public manifest still names {token!r}")

    def mapping(value) -> dict:
        return value if isinstance(value, dict) else {}

    publication = mapping(data.get("publication"))
    if not publication:
        reasons.append("publication-missing: the manifest must state what is and is not published")
    for flag in ("private_evidence_published", "local_artifact_root_published", "generated_tables_published"):
        if publication.get(flag) is not False:
            reasons.append(f"publication-flag-not-false[{flag}]: the manifest must state {flag}=false")

    pointer = mapping(data.get("public_acceptance_index"))
    index_relpath = PUBLIC_INDEX.relative_to(ROOT).as_posix()
    if not pointer:
        reasons.append("public-index-missing: the manifest names no public acceptance index anchor")
    else:
        if pointer.get("path") != index_relpath:
            reasons.append("public-index-path-drift: public_acceptance_index.path is not the tracked public index")
        if pointer.get("anchor") != "b10" or pointer.get("locator") != PUBLIC_INDEX_LOCATOR:
            reasons.append("public-index-locator-drift: public_acceptance_index must resolve to the B10 anchor")
        if pointer.get("published") is not True:
            reasons.append("public-index-not-published: public_acceptance_index.published must be true")
        recorded = pointer.get("section_sha256_recorded")
        if not isinstance(recorded, str) or len(recorded) != 64 or any(ch not in "0123456789abcdef" for ch in recorded):
            reasons.append("public-index-section-hash-malformed: section_sha256_recorded must be a 64-char lowercase sha256")
        if pointer.get("section_sha256_status") != "RECORDED_NOT_GATED":
            reasons.append("public-index-section-hash-status: the recorded B10 section digest must be marked RECORDED_NOT_GATED")
        command = pointer.get("recompute_command")
        if not (isinstance(command, list) and command and command[0] == "<python>"
                and any(isinstance(part, str) and "sha256" in part for part in command)):
            reasons.append("public-index-recompute-command-missing: record how section_sha256_recorded is recomputed")
    try:
        index_text = index_path.read_text(encoding="utf-8")
    except OSError:
        index_text = ""
    if '<a id="b10"></a>' not in index_text:
        reasons.append(f"public-index-anchor-missing: {index_path} does not contain the B10 anchor")

    refresh = mapping(data.get("refresh_20261225"))
    if not refresh:
        reasons.append("refresh-block-missing: refresh_20261225 is required")
    else:
        if refresh.get("report") != PUBLIC_INDEX_LOCATOR:
            reasons.append("public-index-pointer-drift[refresh_20261225.report]: report must be the public index anchor")
        if refresh.get("report_kind") != "public_acceptance_index_anchor":
            reasons.append("refresh-report-kind-drift: refresh_20261225.report_kind must name the public index anchor")
        if refresh.get("private_evidence_published") is not False:
            reasons.append("refresh-private-evidence-flag: refresh_20261225.private_evidence_published must be false")

    artifact_root = mapping(data.get("artifact_root"))
    if artifact_root.get("published") is not False:
        reasons.append("artifact-root-publication-flag: artifact_root.published must be false")
    if "relative_path_at_recording" in artifact_root:
        reasons.append("artifact-root-local-path-present: the concrete local run-artifact path must not be published")

    markers = mapping(data.get("public_evidence_hashes"))
    if not markers:
        reasons.append("public-hash-markers-missing: public_evidence_hashes is required")
    else:
        if markers.get("algorithm") != "sha256" or markers.get("published") is not True:
            reasons.append("public-hash-markers-schema: require algorithm=sha256 and published=true")
        generator = mapping(data.get("generator"))
        outputs = mapping(data.get("outputs"))
        json_out = mapping(outputs.get("json"))
        csv_out = mapping(outputs.get("csv"))
        expected = {
            "generator_sha256": generator.get("sha256"),
            "outputs_json_sha256_portable": json_out.get("sha256_portable"),
            "outputs_csv_sha256_portable": csv_out.get("sha256_portable"),
            "record_count": json_out.get("record_count"),
        }
        for field, value in expected.items():
            if markers.get(field) != value:
                reasons.append(f"public-hash-marker-drift[{field}]: marker disagrees with the detailed manifest field")
        if markers.get("record_count") != csv_out.get("data_rows"):
            reasons.append("public-hash-marker-drift[record_count]: marker disagrees with outputs.csv.data_rows")
        inputs = mapping(data.get("inputs"))
        expected_inputs = {path: mapping(meta).get("sha256_of_bytes_read_by_generator")
                           for path, meta in inputs.items()}
        if markers.get("source_input_sha256") != expected_inputs:
            reasons.append("public-hash-marker-drift[source_input_sha256]: marker disagrees with inputs")
    return reasons


def manifest() -> dict:
    return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def produced() -> dict[str, bytes]:
    try:
        yield regenerate(VERIFY_SCRATCH)
    finally:
        for name in ("OSS-REUSE-CROSSWALK-20261008.json", "OSS-REUSE-CROSSWALK-20261008.csv"):
            (VERIFY_SCRATCH / name).unlink(missing_ok=True)


# ---------------------------------------------------------------------------------------------
# The real verdict.
# ---------------------------------------------------------------------------------------------

def test_the_checker_is_not_vacuous_and_the_recorded_generator_is_the_tracked_one() -> None:
    """The always-available half: pointer, generator identity, structure, and the index."""
    assert MANIFEST_PATH.is_file(), MANIFEST_PATH
    assert pairing_failures(MANIFEST_PATH, {}) == []


def test_regenerating_from_tracked_inputs_reproduces_the_recorded_digest(produced) -> None:
    assert pairing_failures(MANIFEST_PATH, produced) == []
    data = manifest()
    payload = json.loads(produced["json"].decode("utf-8"))
    assert len(payload["records"]) == data["outputs"]["json"]["record_count"]
    assert payload["pool_counts"] == data["outputs"]["json"]["pool_counts"]
    assert payload["schema"] == data["outputs"]["json"]["schema"]


def test_no_input_is_recorded_at_a_digest_no_committed_revision_has() -> None:
    """The defect the payload arrived with, kept from recurring.

    The table committed in 15f79cf7 hashed docs/truth/SUPPLY_CHAIN_LEDGER.json (17 committed
    revisions) and docs/history/repository-consolidation-20261019/current/AAOS-OSS-DONOR-DISPOSITION-V2-20261002.json (2 committed revisions)
    at digests matching none of them. A reader could not tell from the file that its own provenance
    block was describing bytes that existed nowhere recorded.
    """
    data = manifest()
    for path, meta in data["inputs"].items():
        assert meta["sha256_of_bytes_read_by_generator"] == input_digest(ROOT / path), (
            f"{path}: the recorded input digest is not this file. Regenerate the tables and rebuild "
            "the manifest before treating any row as current."
        )


def test_the_generated_tables_stay_out_of_git() -> None:
    assert tracked_files(TRACKED_TABLES) == []


def test_the_pointers_do_not_send_a_reader_to_a_file_that_is_no_longer_there() -> None:
    ledger = json.loads((ROOT / "docs/truth/SUPPLY_CHAIN_LEDGER.json").read_text(encoding="utf-8"))
    overlay = json.loads((ROOT / "docs/history/repository-consolidation-20261019/current/AAOS-OSS-DONOR-DISPOSITION-V2-20261002.json")
                         .read_text(encoding="utf-8"))["current_evidence_overlay"]
    assert ledger["current_crosswalk"] == MANIFEST_PATH.relative_to(ROOT).as_posix()
    assert resolved_manifest_target(ledger["current_crosswalk"]) == MANIFEST_PATH
    routes = json.loads(public_path(ROOT, REGISTRY).read_text(encoding="utf-8"))
    retired = resolve(overlay["crosswalk"], routes, ROOT)
    assert retired["role"] == "RETIRED_LOCATOR", retired
    assert retired["canonical_path"] == ARCHIVED_MANIFEST_PATH.relative_to(ROOT).as_posix()
    assert resolved_manifest_target(overlay["crosswalk"]) == ARCHIVED_MANIFEST_PATH


def resolved_manifest_target(target: str) -> Path:
    routes = json.loads(public_path(ROOT, REGISTRY).read_text(encoding="utf-8"))
    identity = resolve(target, routes, ROOT)
    canonical = identity.get("canonical_path", target)
    path = public_path(ROOT, canonical)
    assert path.is_file(), f"manifest target is absent: {target} -> {canonical}"
    assert path.suffix == ".json" and (path.name.endswith(".manifest.json") or path == MANIFEST_PATH)
    return path


def test_the_archived_manifest_retains_its_migration_source_bytes() -> None:
    archive = json.loads(public_path(ROOT, CONSOLIDATION).read_text(encoding="utf-8"))
    path = ARCHIVED_MANIFEST_PATH.relative_to(ROOT).as_posix()
    entries = [entry for entry in archive["files"] if entry["archive_path"] == path]
    assert len(entries) == 1
    raw = ARCHIVED_MANIFEST_PATH.read_bytes()
    assert hashlib.sha256(raw).hexdigest() == entries[0]["sha256"]
    assert len(raw) == entries[0]["bytes"]


# ---------------------------------------------------------------------------------------------
# Public provenance pointers: no private evidence, explicit public hash markers.
# ---------------------------------------------------------------------------------------------

def test_the_manifest_points_only_at_public_evidence_and_hash_markers() -> None:
    assert MANIFEST_PATH.is_file(), MANIFEST_PATH
    assert public_pointer_failures(MANIFEST_PATH) == []


def test_the_refresh_keeps_745_records_and_the_historical_audit_block() -> None:
    data = manifest()
    assert data["outputs"]["json"]["record_count"] == 745
    assert data["outputs"]["csv"]["data_rows"] == 745
    assert data["outputs"]["json"]["pool_record_count"] == 369
    assert data["inputs"]["docs/truth/CAPABILITY_ABSORPTION_REGISTRY.yaml"]["recorded_rows"] == 23
    assert data["inputs"]["docs/truth/SUPPLY_CHAIN_LEDGER.json"]["recorded_rows"] == 83
    assert data["public_evidence_hashes"]["record_count"] == 745
    # The prior audit block stays as history; the refresh adds to it instead of rewriting it.
    assert data["audit_20261112"]["report"] == "reports/AAOS-AUDIT-20261112-OSS.md"
    assert data["audit_20261112"]["record_count"] == 729
    assert data["audit_20261112"]["identity_groups"] == 457
    assert data["audit_20261112"]["multi_source_groups"] == 148



# ---------------------------------------------------------------------------------------------
# Controls: each plants the fault the assertions above are meant to catch.
# ---------------------------------------------------------------------------------------------

def test_control_an_absent_manifest_is_a_failure_not_an_empty_pass(tmp_path) -> None:
    reasons = pairing_failures(tmp_path / "no-such-manifest.json", {"json": b"x", "csv": b"y"})
    assert [reason for reason in reasons if reason.startswith("manifest-missing")] == reasons[:1]
    assert len(reasons) == 1


def test_control_a_forged_digest_fails_the_pairing(tmp_path) -> None:
    forged = json.loads(json.dumps(manifest()))
    forged["outputs"]["json"]["sha256_portable"] = hashlib.sha256(b"a different table").hexdigest()
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(forged), encoding="utf-8")
    # Bytes that are not the recorded payload: the checker must refuse them on both axes at once.
    reasons = pairing_failures(path, {"json": b"short"})
    assert any(reason.startswith("digest-mismatch[json]") for reason in reasons), reasons
    assert any(reason.startswith("size-mismatch[json]") for reason in reasons), reasons


def test_control_an_edited_generator_is_reported_as_drift(tmp_path) -> None:
    forged = json.loads(json.dumps(manifest()))
    forged["generator"]["sha256"] = hashlib.sha256(b"#!/bin/sh\n").hexdigest()
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(forged), encoding="utf-8")
    reasons = pairing_failures(path, {})
    assert [reason for reason in reasons if reason.startswith("generator-drift")], reasons


def test_control_a_hollowed_out_record_count_is_refused(tmp_path) -> None:
    """A silent collapse of the 691 source rows cannot pass by agreeing with its own digest."""
    forged = json.loads(json.dumps(manifest()))
    forged["outputs"]["json"]["record_count"] = 369
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(forged), encoding="utf-8")
    reasons = pairing_failures(path, {})
    assert any("record-count-not-lossless" in reason for reason in reasons), reasons
    assert any("csv-record-disagreement" in reason for reason in reasons), reasons


def test_control_the_tracked_payload_probe_reads_the_index_not_a_hardcoded_empty() -> None:
    """The probe fires on a tracked file, so its silence on the two tables is evidence."""
    # The renamed decisions file may not be staged yet. This stable source path
    # is tracked before and after consolidation, so the negative probe still reads the index.
    generator_path = GENERATOR.relative_to(ROOT).as_posix()
    assert tracked_files(generator_path) == [generator_path]
    assert tracked_files(TRACKED_TABLES) == []


def test_control_a_stale_input_digest_is_named(tmp_path) -> None:
    forged = json.loads(json.dumps(manifest()))
    next(iter(forged["inputs"].values()))["sha256_of_bytes_read_by_generator"] = "0" * 64
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(forged), encoding="utf-8")
    reasons = pairing_failures(path, {})
    assert [reason for reason in reasons if reason.startswith("input-drift[")]


def test_control_a_missing_retired_locator_is_not_accepted() -> None:
    with pytest.raises(AssertionError, match="manifest target is absent"):
        resolved_manifest_target("docs/current/NO-SUCH-OSS-PROVENANCE.manifest.json")


@pytest.mark.parametrize("field", ["decisions_input", "verification_input"])
def test_control_a_stale_control_input_is_named(tmp_path, field) -> None:
    forged = json.loads(json.dumps(manifest()))
    forged[field]["sha256"] = "0" * 64
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(forged), encoding="utf-8")
    assert any(reason.startswith(f"control-input-drift[{field}]") for reason in pairing_failures(path, {}))


def test_control_reducing_both_output_counts_cannot_hide_source_loss(tmp_path) -> None:
    forged = json.loads(json.dumps(manifest()))
    forged["inputs"] = {next(iter(forged["inputs"])): {"recorded_rows": 369, "sha256_of_bytes_read_by_generator": "0" * 64}}
    forged["outputs"]["json"]["record_count"] = 369
    forged["outputs"]["csv"]["data_rows"] = 369
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(forged), encoding="utf-8")
    assert any(reason.startswith("source-floor-not-lossless") for reason in pairing_failures(path, {}))


@pytest.mark.parametrize("token", ["workspace/intake", ".project-local"])
def test_control_a_private_evidence_locator_is_refused(tmp_path, token) -> None:
    forged = json.loads(json.dumps(manifest()))
    forged["refresh_20261225"]["report"] = f"{token}/old-place/B10-report.md"
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(forged), encoding="utf-8")
    reasons = public_pointer_failures(path)
    assert any(reason.startswith("private-evidence-locator-present") for reason in reasons), reasons
    assert any(reason.startswith("public-index-pointer-drift[refresh_20261225.report]") for reason in reasons), reasons


def test_control_a_forged_public_hash_marker_is_refused(tmp_path) -> None:
    forged = json.loads(json.dumps(manifest()))
    forged["public_evidence_hashes"]["outputs_json_sha256_portable"] = hashlib.sha256(b"a different table").hexdigest()
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(forged), encoding="utf-8")
    reasons = public_pointer_failures(path)
    assert any(reason.startswith("public-hash-marker-drift[outputs_json_sha256_portable]") for reason in reasons), reasons


def test_control_publishing_local_evidence_is_refused(tmp_path) -> None:
    forged = json.loads(json.dumps(manifest()))
    forged["publication"]["private_evidence_published"] = True
    forged["artifact_root"]["published"] = True
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(forged), encoding="utf-8")
    reasons = public_pointer_failures(path)
    assert any(reason.startswith("publication-flag-not-false[private_evidence_published]") for reason in reasons), reasons
    assert any(reason.startswith("artifact-root-publication-flag") for reason in reasons), reasons


def test_control_a_manifest_without_a_public_index_is_refused(tmp_path) -> None:
    forged = json.loads(json.dumps(manifest()))
    del forged["public_acceptance_index"]
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(forged), encoding="utf-8")
    assert any(reason.startswith("public-index-missing") for reason in public_pointer_failures(path))


def test_control_a_missing_b10_anchor_is_refused(tmp_path) -> None:
    index = tmp_path / "AAOS-DSH-PUBLIC-ACCEPTANCE-INDEX.md"
    index.write_text("# index without the B10 section\n", encoding="utf-8")
    reasons = public_pointer_failures(MANIFEST_PATH, index_path=index)
    assert any(reason.startswith("public-index-anchor-missing") for reason in reasons), reasons


def test_control_a_malformed_recorded_section_hash_is_refused(tmp_path) -> None:
    forged = json.loads(json.dumps(manifest()))
    forged["public_acceptance_index"]["section_sha256_recorded"] = "not-a-sha256"
    path = tmp_path / "manifest.json"
    path.write_text(json.dumps(forged), encoding="utf-8")
    assert any(reason.startswith("public-index-section-hash-malformed")
               for reason in public_pointer_failures(path))
