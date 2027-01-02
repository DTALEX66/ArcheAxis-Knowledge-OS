"""The repository layout is a contract, so drift has to fail a test rather than be noticed later.

This is the guard for the failure the owner reported: after a clean-up the development root had again
accumulated 200+ loose scripts, logs and ad-hoc directories, and its size kept growing with no way to
tell expendable cache from cited evidence. The measurement lives in
`scripts/runtime/storage_report.py`; here it is asserted.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def load_report():
    spec = importlib.util.spec_from_file_location(
        "storage_report", REPO / "scripts" / "runtime" / "storage_report.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def baseline_entries_for_owner(baseline, owner):
    # NTFS refusal/junction names describe only the recorded owning checkout.
    # A fresh cloud clone or a different host must satisfy an empty baseline.
    same_owner = str(owner).replace("\\", "/").casefold() == baseline["repository"].replace("\\", "/").casefold()
    return set(baseline["blocked_entries"]) if same_owner else set()


def test_another_checkout_cannot_inherit_host_specific_layout_exceptions(tmp_path):
    baseline = {"repository": str(tmp_path / "owner"), "blocked_entries": ["old-local-run"]}
    assert baseline_entries_for_owner(baseline, tmp_path / "cloud") == set()
    assert baseline_entries_for_owner(baseline, tmp_path / "owner") == {"old-local-run"}


def test_no_entry_sits_outside_the_documented_layout():
    report = load_report().measure()
    assert report["out_of_layout"] == [], (
        "entries outside the layout: " + ", ".join(report["out_of_layout"])
        + " — classify them, then archive (never delete) via scripts/runtime/realign_dev_layout.py")


def test_the_development_root_holds_only_sanctioned_classes():
    report = load_report().measure()
    assert report["dev_strays"] == [], (
        "unsanctioned entries under .project-local: " + ", ".join(report["dev_strays"]))


def test_the_measurement_names_its_own_reference_point():
    """The root expectation comes from Git, so a new tracked directory is never reported as drift."""
    report = load_report().measure()
    assert report["root"], "the tracked root classes were not measured"
    assert all(entry["tracked"] is True for entry in report["root"])
    assert "data" in report["ignored_root"], "local runtime data must be a sanctioned ignored path"


def test_no_run_directory_sits_at_the_wrong_depth():
    """`runs/` holds identity digests and nothing else, and an exception has to be written down.

    The launcher builds `runs/<identity>/<run_id>`, so anything else at that level was improvised.
    This is the depth the rest of this file cannot see: the checks below look at direct children of
    `.project-local`, which is why 2,163 shallow entries and 1,866 loose files sat in the primary
    checkout while every one of those tests passed.

    Following `check_path_conventions.py`'s rule, an exception may exist but not unrecorded: the
    measured set must equal the baseline, so a new shallow directory fails and a stale baseline fails
    too. The recorded entries are directories an NTFS ACL refuses this account and ones holding a
    junction into the shared frontend install - neither is something this suite may force past.
    """
    import json

    module = load_report()
    policy = json.loads((REPO / "config/runtime-storage-governance.json").read_text(encoding="utf-8"))
    baseline = policy["runs_layout_baseline"]
    assert baseline["repository"] == "." and baseline["blocked_entries"] == []
    baseline = {**baseline, "repository": str(REPO)}
    measured: set[str] = set()
    for root in module.checkout_roots(REPO):
        for finding in module.runs_layout(root / ".project-local", root)[0]:
            # Each finding is `runs: <name> (reason)`; the baseline records bare names so a reader
            # can diff it against `ls`, which means the prefix has to come off here.
            measured.add(finding.split("runs: ", 1)[1].split(" (")[0].rstrip("/"))
    import subprocess
    common = subprocess.check_output(["git", "-C", str(REPO), "rev-parse", "--path-format=absolute", "--git-common-dir"], text=True).strip()
    recorded = baseline_entries_for_owner(baseline, Path(common).parent)
    assert not measured - recorded, (
        f"new entries at the wrong depth under runs/: {sorted(measured - recorded)}"
        " — move them with scripts/runtime/realign_dev_layout.py")
    assert not recorded - measured, (
        f"the runs baseline names paths that are no longer there: {sorted(recorded - measured)}"
        " — regenerate the baseline, do not leave a stale exemption")


def test_growth_budgets_are_recorded_and_respected():
    module = load_report()
    assert module.DEV_BUDGET_GB, "each class that grows needs a budget"
    report = module.measure()
    over = [entry["name"] for entry in report["dev_root"] if entry["over_budget"]]
    assert over == [], (
        "classes over budget: " + ", ".join(over)
        + " — exceeding a budget needs a decision, not an automatic delete")

def test_the_s01_allowlist_is_declared_classified_and_does_not_cover_scratch():
    """The 2026-11-03 Owner-authorized allowlist is two explicit sets, not a blanket.

    Infrastructure roots and frozen evidence are sanctioned in place because the
    execution record cites them; leftover scratch entries stay out-of-layout until
    they are archived byte-preserved, so the list cannot become a hiding place.
    """
    module = load_report()
    assert module.S01A_INFRA, "the infrastructure allowlist must be declared"
    assert module.S01A_FROZEN, "the frozen-evidence list must be declared"
    assert not (module.S01A_INFRA & module.S01A_FROZEN), "a name cannot be in both classes"
    for name in module.S01A_INFRA:
        assert module.dev_allowed(name), name
        assert module.layout_class(name) == "sanctioned_infrastructure", name
    for name in module.S01A_FROZEN:
        assert module.dev_allowed(name), name
        assert module.layout_class(name) == "frozen_legacy_evidence", name
    for scratch in ("c", "p", "probe2", "test-fixtures", "tmp-measure", "tmpuf_amolv"):
        assert not module.dev_allowed(scratch), f"{scratch} must stay out-of-layout until archived"
        assert module.layout_class(scratch) == "stray", scratch
    report = module.measure()
    assert report["s01_allowlist"]["infrastructure"] == sorted(module.S01A_INFRA)
    assert report["s01_allowlist"]["frozen_legacy"] == sorted(module.S01A_FROZEN)
    classes = {entry["name"].rstrip("/"): entry["layout_class"] for entry in report["dev_root"]}
    # Classify whatever dev roots this checkout actually has: a clean CI checkout carries
    # only the paths it initialises, while the owner tree carries many more. A name in an
    # allow list must always be classified by it wherever the entry appears.
    for name, layout_class in classes.items():
        if name in module.S01A_INFRA:
            assert layout_class == "sanctioned_infrastructure", name
        elif name in module.S01A_FROZEN:
            assert layout_class == "frozen_legacy_evidence", name
        else:
            assert layout_class in {"declared", "stray"}, (name, layout_class)


def test_project_operational_roots_are_classified_without_expanding_storage_budgets(tmp_path):
    """The three named shared roots are declared; lookalike scratch stays drift."""
    import subprocess

    names = ("coordination", "receipts", "toolchains")
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    (tmp_path / "README.md").write_text("synthetic layout fixture\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(tmp_path), "add", "README.md"], check=True)
    for name in names:
        root = tmp_path / ".project-local" / name
        root.mkdir(parents=True)
        (root / "fixture.txt").write_bytes(b"preserve")
    module = load_report()
    report = module.measure(tmp_path)
    assert report["out_of_layout"] == []
    assert report["dev_strays"] == []
    by_name = {row["name"].rstrip("/"): row for row in report["dev_root"]}
    for name in names:
        assert by_name[name]["layout_class"] == "declared"
        assert by_name[name]["bytes"] == len(b"preserve")
        assert (tmp_path / ".project-local" / name / "fixture.txt").read_bytes() == b"preserve"
    authority = (REPO / "DIRECTORY_AUTHORITY.yaml").read_text(encoding="utf-8").splitlines()
    assert all(f"  - .project-local/{name}/" in authority for name in names)
    assert report["measurement_status"] == "PASS"
    assert module.DEV_BUDGET_GB["build"] == 22.0
    assert module.DEV_BUDGET_GB["runs"] == 2.0
    (tmp_path / ".project-local" / "toolchains-copy").mkdir()
    unexpected = module.measure(tmp_path)
    assert unexpected["dev_strays"] == [".project-local/toolchains-copy"]
    assert unexpected["out_of_layout"] == [".project-local: toolchains-copy/"]
