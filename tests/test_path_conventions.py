"""R15: the path convention is measured, and the measurement cannot drift.

`DIRECTORY_AUTHORITY.yaml` declares its own matching semantics and its own
precedence, so the unit tests here pin that precedence rather than a re-invented
one: deny first, then an exact path, then the highest literal segment count, then
the longest literal prefix, with a tie refused as ambiguous.

The repository tests then hold the real record to what it claims: it is a measurement
at the commit it names and its totals are re-derived there, the unowned paths are
recorded exactly, and the record cannot quietly lose a path, restate a count or stop
matching the legacy inventory. The tree keeps growing, so the live counts are read from
the record and the measurement rather than pinned here - pinning them made this file
stale the moment an ordinary commit added a file.
"""

from __future__ import annotations

import importlib.util
import hashlib
import json
import shutil
import subprocess
from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parents[1]
MODULE = REPO / "scripts/check_path_conventions.py"
RECORD = REPO / "config/governance/path-disposition.json"


def _load():
    spec = importlib.util.spec_from_file_location("path_conventions_under_test", MODULE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


paths = _load()


def _consolidated_historical_owner_verified(name, rules, tracked, root):
    """Verify this reviewed migration without reviving its original root path."""
    if name != "SYSTEM_BOUNDARY.md":
        return False
    archive = "docs/history/repository-consolidation-20261019/root/SYSTEM_BOUNDARY.md"
    manifest_path = "docs/history/repository-consolidation-20261019/MANIFEST.json"
    expected_sha = "2926a53512e1aba22a508feeb1888a6c55be1614f12b0c14ffbedc8ec0cecc50"
    baseline = "5d813f4ebcc4f88a42414bfd77f7898ae18ac220"
    original = root / name
    if name in tracked or original.exists() or original.is_symlink():
        return False
    if not {archive, manifest_path}.issubset(tracked):
        return False
    if any(paths.select_owner(item, rules)[0] != "owned" for item in (archive, manifest_path)):
        return False
    if (root / archive).is_symlink() or (root / manifest_path).is_symlink():
        return False
    try:
        manifest = json.loads((root / manifest_path).read_text(encoding="utf-8"))
        if not isinstance(manifest, dict):
            return False
        if manifest.get("schema") != "archeaxis.repository-consolidation/v1":
            return False
        if manifest.get("source_commit") != baseline:
            return False
        records = manifest.get("files")
        if not isinstance(records, list):
            return False
        matches = [item for item in records if isinstance(item, dict)
                   and item.get("original_path") == name]
        if len(matches) != 1:
            return False
        if sum(isinstance(item, dict) and item.get("archive_path") == archive for item in records) != 1:
            return False
        record = matches[0]
        wire = (root / archive).read_bytes()
        return (
            record.get("archive_path") == archive
            and record.get("sha256") == expected_sha
            and record.get("bytes") == len(wire) == 3462
            and hashlib.sha256(wire).hexdigest() == expected_sha
            and record.get("baseline_commit") == baseline
            and record.get("role") == "HISTORICAL_SOURCE_NOT_CURRENT_AUTHORITY"
            and record.get("replacement") == "docs/current/AAOS-AGENT-HANDOFF-CURRENT.md"
            and (root / record["replacement"]).is_file()
        )
    except (OSError, ValueError, TypeError, KeyError):
        return False


def _historical_owner_verified(name, rules, tracked, root=REPO):
    """Accept ownership or an exact verified historical migration, never an alias alone."""
    if name in {"apps/desktop/README.md", "run_all.bat", "run_all.sh", "run_windows.bat",
                "run_windows.ps1", "ecosystem.config.cjs"}:
        from scripts.maintenance.archived_sources import LOCATOR, archived_bytes, descriptor
        try:
            locator = (root / LOCATOR).read_bytes()
            group = "other" if name == "apps/desktop/README.md" else "launch"
            group_spec = descriptor(locator)["groups"][group]
            target = group_spec.get("replacements", {}).get(name)
            return (paths.select_owner(name, rules)[0] == "denied" and name not in tracked
                    and not (root / name).exists() and not (root / name).is_symlink()
                    and name in archived_bytes(root, group, locator)
                    and (group == "other" or (target == "scripts/launch/" + name and target in tracked
                         and (root / target).is_file() and paths.select_owner(target, rules)[0] == "owned")))
        except (OSError, ValueError, KeyError):
            return False
    if name == "SYSTEM_BOUNDARY.md":
        return _consolidated_historical_owner_verified(name, rules, tracked, root)
    if paths.select_owner(name, rules)[0] == "owned":
        return True
    if (name != "HERMES_HANDOFF.md" or name in tracked
            or (root / name).exists() or (root / name).is_symlink()):
        return False
    archive = "docs/history/handoff-archive-20261018/HERMES_HANDOFF.md"
    expected_sha = "908af021cbbe84a31566e5ba557a3f0378069e436120bc5c26588aa3c05a520d"
    try:
        manifest = json.loads((root / "docs/history/handoff-archive-20261018/MANIFEST.json").read_text(encoding="utf-8"))
        if manifest.get("schema") != "archeaxis.handoff-archive/v1":
            return False
        records = manifest.get("records")
        if not isinstance(records, list):
            return False
        matches = [record for record in records if isinstance(record, dict) and record.get("original") == name]
        if len(matches) != 1:
            return False
        record = matches[0]
        wire = (root / archive).read_bytes()
        return (
            archive in tracked
            and paths.select_owner(archive, rules)[0] == "owned"
            and record.get("archive") == archive
            and record.get("sha256") == expected_sha
            and record.get("bytes") == len(wire) == 23537
            and hashlib.sha256(wire).hexdigest() == expected_sha
            and record.get("state") == "FROZEN_HISTORICAL_NOT_CURRENT_EXECUTION"
            and record.get("replaced_by") == "docs/current/AAOS-AGENT-HANDOFF-CURRENT.md"
            and (root / record["replaced_by"]).is_file()
        )
    except (OSError, ValueError, TypeError, KeyError):
        return False


def test_historical_rules_are_loaded_from_the_recorded_commit(tmp_path):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    authority = tmp_path / "DIRECTORY_AUTHORITY.yaml"
    authority.write_text("authorities:\n  - path: before/**\n    owner: historical\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(tmp_path), "add", "DIRECTORY_AUTHORITY.yaml"], check=True)
    subprocess.run(["git", "-C", str(tmp_path), "-c", "user.name=Fixture", "-c",
                    "user.email=fixture@example.invalid", "commit", "-qm", "baseline"], check=True)
    sha = subprocess.check_output(["git", "-C", str(tmp_path), "rev-parse", "HEAD"], text=True).strip()
    authority.write_text("authorities:\n  - path: after/**\n    owner: current\n", encoding="utf-8")
    assert paths.select_owner("before/file", paths.load_rules(tmp_path, commit=sha))[0] == "owned"
    assert paths.select_owner("before/file", paths.load_rules(tmp_path))[0] == "unowned"


def test_r5_closes_historical_gaps_without_promoting_legacy_or_private_state():
    historical = json.loads((REPO / "docs/authority/taskpack-0910-r3/R15-PATH-DISPOSITION.json").read_text(encoding="utf-8"))
    rules = paths.load_rules(REPO)
    tracked = set(paths.tracked_paths(REPO))
    assert all(_historical_owner_verified(name, rules, tracked) for name in historical["unowned_paths"])
    assert paths.select_owner(".zcode/private-state", rules)[0] == "denied"
    import yaml

    authority = yaml.safe_load((REPO / "DIRECTORY_AUTHORITY.yaml").read_text(encoding="utf-8"))
    legacy = next(r for r in authority["authorities"] if r["path"] == "shared-contracts/**")
    assert legacy["execution_lane"] == "migration"
    assert legacy["write_mode"] == "maintenance-only-task-envelope"


def test_handoff_owner_migration_rejects_missing_duplicate_or_modified_identity(tmp_path):
    rules = paths.load_rules(REPO)
    archive = "docs/history/handoff-archive-20261018/HERMES_HANDOFF.md"
    manifest_path = "docs/history/handoff-archive-20261018/MANIFEST.json"
    replacement = "docs/current/AAOS-AGENT-HANDOFF-CURRENT.md"
    for name in (archive, manifest_path, replacement):
        target = tmp_path / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(REPO / name, target)
    tracked = {archive}
    assert _historical_owner_verified("HERMES_HANDOFF.md", rules, tracked, tmp_path)
    assert not _historical_owner_verified("HERMES_HANDOFF.md", rules, tracked | {"HERMES_HANDOFF.md"}, tmp_path)
    assert not _historical_owner_verified("HERMES_HANDOFF.md", rules, set(), tmp_path)
    assert not _historical_owner_verified("other-missing-handoff.md", rules, tracked, tmp_path)
    original = json.loads((tmp_path / manifest_path).read_text(encoding="utf-8"))
    record = next(item for item in original["records"] if item["original"] == "HERMES_HANDOFF.md")
    for field, value in (("archive", "docs/history/other.md"), ("sha256", "0" * 64),
                         ("bytes", 1), ("state", "COMPLETE"), ("replaced_by", "README.md")):
        modified = json.loads(json.dumps(original))
        next(item for item in modified["records"] if item["original"] == "HERMES_HANDOFF.md")[field] = value
        (tmp_path / manifest_path).write_text(json.dumps(modified), encoding="utf-8")
        assert not _historical_owner_verified("HERMES_HANDOFF.md", rules, tracked, tmp_path), field
    duplicate = json.loads(json.dumps(original))
    duplicate["records"].append(record)
    (tmp_path / manifest_path).write_text(json.dumps(duplicate), encoding="utf-8")
    assert not _historical_owner_verified("HERMES_HANDOFF.md", rules, tracked, tmp_path)
    (tmp_path / manifest_path).write_text(json.dumps(original), encoding="utf-8")
    (tmp_path / archive).write_bytes((tmp_path / archive).read_bytes() + b"changed")
    assert not _historical_owner_verified("HERMES_HANDOFF.md", rules, tracked, tmp_path)
    (tmp_path / manifest_path).unlink()
    assert not _historical_owner_verified("HERMES_HANDOFF.md", rules, tracked, tmp_path)


def test_consolidation_owner_migration_requires_staged_owned_identity_and_absent_original(tmp_path):
    rules = paths.load_rules(REPO)
    name = "SYSTEM_BOUNDARY.md"
    archive = "docs/history/repository-consolidation-20261019/root/SYSTEM_BOUNDARY.md"
    manifest_path = "docs/history/repository-consolidation-20261019/MANIFEST.json"
    replacement = "docs/current/AAOS-AGENT-HANDOFF-CURRENT.md"
    for relative in (archive, manifest_path, replacement):
        target = tmp_path / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(REPO / relative, target)
    tracked = {archive, manifest_path}
    assert _historical_owner_verified(name, rules, tracked, tmp_path)
    assert not _historical_owner_verified(name, rules, {archive}, tmp_path)
    assert not _historical_owner_verified(name, rules, {manifest_path}, tmp_path)
    assert not _historical_owner_verified(name, rules, tracked | {name}, tmp_path)
    assert not _historical_owner_verified(name, [], tracked, tmp_path)
    assert not _historical_owner_verified(name, [*rules, _rule(archive, deny=True)], tracked, tmp_path)
    (tmp_path / name).write_bytes(b"untracked old copy")
    assert not _historical_owner_verified(name, rules, tracked, tmp_path)
    (tmp_path / name).unlink()
    original = json.loads((tmp_path / manifest_path).read_text(encoding="utf-8"))
    for field, value in (("archive_path", "docs/history/other.md"), ("sha256", "0" * 64),
                         ("bytes", 1), ("role", "COMPLETE"), ("baseline_commit", "0" * 40),
                         ("replacement", "README.md")):
        modified = json.loads(json.dumps(original))
        next(item for item in modified["files"] if item["original_path"] == name)[field] = value
        (tmp_path / manifest_path).write_text(json.dumps(modified), encoding="utf-8")
        assert not _historical_owner_verified(name, rules, tracked, tmp_path), field
    for field, value in (("schema", "other/v1"), ("source_commit", "0" * 40), ("files", None)):
        modified = json.loads(json.dumps(original))
        modified[field] = value
        (tmp_path / manifest_path).write_text(json.dumps(modified), encoding="utf-8")
        assert not _historical_owner_verified(name, rules, tracked, tmp_path), field
    duplicate = json.loads(json.dumps(original))
    duplicate["files"].append(next(item for item in duplicate["files"] if item["original_path"] == name))
    (tmp_path / manifest_path).write_text(json.dumps(duplicate), encoding="utf-8")
    assert not _historical_owner_verified(name, rules, tracked, tmp_path)
    (tmp_path / manifest_path).write_text(json.dumps(original), encoding="utf-8")
    (tmp_path / archive).write_bytes((tmp_path / archive).read_bytes() + b"changed")
    assert not _historical_owner_verified(name, rules, tracked, tmp_path)
    (tmp_path / manifest_path).unlink()
    assert not _historical_owner_verified(name, rules, tracked, tmp_path)


def test_new_donor_ownership_is_bounded_and_private_denials_remain_strict():
    rules = paths.load_rules(REPO)
    for name in ("archeaxis/learning/__init__.py", "archeaxis/learning/api.py",
                 "archeaxis/learning/fsrs_scheduler.py"):
        verdict, rule, _ = paths.select_owner(name, rules)
        assert verdict == "owned", name
        assert rule["lanes"] == ["migration"]
    # The 2026-12-26 governance retirement moved both ASTRYN donor roots to
    # archive/aaos-history; they are denied-commit and may not re-enter the current tree.
    for name in ("assets/astryn/character.png", "assets/astryn-full/docs/source.md"):
        verdict, rule, _ = paths.select_owner(name, rules)
        assert verdict == "denied", name
        assert rule["pattern"] == ("assets/astryn/**" if name.startswith("assets/astryn/")
                                    else "assets/astryn-full/**")
    for name in ("assets/future-unknown/source.py", "archeaxis/learning/future.py"):
        assert paths.select_owner(name, rules)[0] == "unowned", name
    for name in (".project-local/private-state", ".codex/private-state", ".dsh/private-state",
                 ".zcode/private-state", ".hilo/storage.json", "nested/.hilo/storage.json",
                 "assets/astryn/deep/.hilo/storage.json", "assets/astryn-full/.hilo/storage.json",
                 "assets/astryn/虚拟人物/小栖/.hilo/storage.json",
                 "assets/astryn-full/虚拟人物/小栖/.hilo/storage.json",
                 "test-results.log"):
        assert paths.select_owner(name, rules)[0] == "denied", name
        assert paths.select_owner(name, [*rules, _rule(name, "synthetic-exact-owner")])[0] == "denied", name
    verdict, rule, _ = paths.select_owner(".gitleaks.toml", rules)
    assert verdict == "owned"
    assert rule["pattern"] == ".gitleaks.toml"
    assert rule["lanes"] == ["owner"]


def _rule(pattern: str, owner: str = "x", deny: bool = False) -> dict:
    wildcard = any(char in pattern for char in "*?")
    return {
        "pattern": pattern,
        "regex": paths.pattern_to_regex(pattern),
        "exact": not wildcard,
        "deny": deny,
        "segments": paths._literal_segments(pattern),
        "prefix": paths._literal_prefix(pattern),
        "owner": owner,
        "lanes": ["owner"],
    }


# ------------------------------------------------------------------ matching


def test_gitwildmatch_patterns_translate_as_declared():
    assert paths.pattern_to_regex("docs/**").match("docs/a/b.md")
    assert not paths.pattern_to_regex("docs/**").match("docsx/a.md")
    assert paths.pattern_to_regex("**/uv.lock").match("uv.lock")
    assert paths.pattern_to_regex("**/uv.lock").match("services/python-workers/uv.lock")
    assert not paths.pattern_to_regex("**/uv.lock").match("services/python-workers/uv.lock.txt")
    assert paths.pattern_to_regex("AGENTS.md").match("AGENTS.md")
    assert not paths.pattern_to_regex("AGENTS.md").match("docs/AGENTS.md")


def test_deny_beats_every_other_match():
    rules = [_rule("**", "broad"), _rule(".project-local/**", "none", deny=True), _rule(".project-local/runs/x", "exact")]
    verdict, _, _ = paths.select_owner(".project-local/runs/x", rules)
    assert verdict == "denied"


def test_an_exact_path_beats_a_wildcard():
    rules = [_rule("docs/**", "documentation"), _rule("docs/authority/**", "owner-integrator")]
    verdict, rule, _ = paths.select_owner("docs/authority/taskpack-0910-r3/EXECUTION.md", rules)
    assert verdict == "owned"
    assert rule["pattern"] == "docs/authority/**"


def test_the_more_literal_prefix_wins_when_segment_counts_tie():
    rules = [_rule("crates/archeaxis-api/**", "rust-core"), _rule("crates/archeaxis-app*/**", "rust-core")]
    verdict, rule, _ = paths.select_owner("crates/archeaxis-api/src/lib.rs", rules)
    assert verdict == "owned"
    assert rule["pattern"] == "crates/archeaxis-api/**"


def test_a_tie_is_refused_as_ambiguous():
    """Two rules can be equally specific: refuse rather than pick one silently."""
    rules = [_rule("a/b/**", "one"), _rule("a/b/**", "two")]
    verdict, rule, ties = paths.select_owner("a/b/c.txt", rules)
    assert verdict == "ambiguous"
    assert rule is None
    assert len(ties) == 2


def test_an_unmatched_path_is_unowned_not_assumed():
    verdict, rule, _ = paths.select_owner("nothing/here.txt", [_rule("docs/**")])
    assert verdict == "unowned"
    assert rule is None


def test_measure_counts_each_verdict_separately():
    rules = [_rule("docs/**"), _rule(".codex/**", deny=True)]
    report = paths.measure(REPO, paths=["docs/a.md", "docs/b.md", "nowhere/c.md", ".codex/x"], rules=rules)
    assert report["tracked_paths"] == 4
    assert report["owned"] == 2
    assert report["unowned"] == ["nowhere/c.md"]
    assert [item["path"] for item in report["denied_but_tracked"]] == [".codex/x"]
    assert report["coverage_percent"] == 50.0


# -------------------------------------------------------------- the real tree


def test_the_record_is_a_measurement_at_the_commit_it_names():
    """The record's own totals are re-derived at its commit, not compared with the live tree."""
    failures, detail = paths.check(REPO, RECORD)
    assert failures == []
    stated = json.loads(RECORD.read_text(encoding="utf-8"))["measured"]
    assert stated["owned"] + stated["unowned_count"] == stated["tracked_paths"]
    assert detail["tracked_paths"] > 1000, "the record must describe the real tree, not a stub"
    assert detail["owned"] + detail["unowned"] == detail["tracked_paths"]
    assert detail["denied_but_tracked"] == 0
    assert detail["ambiguous"] == 0
    assert detail["measured_at_commit"] == stated["measured_at_commit"]


def test_growth_since_the_measurement_is_reported_as_drift_not_refused():
    """An ordinary commit that adds owned files must not falsify a dated record."""
    failures, detail = paths.check(REPO, RECORD)
    assert failures == []
    stated = json.loads(RECORD.read_text(encoding="utf-8"))["measured"]
    drift = detail["drift_since_measurement"]
    assert drift["tracked_paths"] == detail["tracked_paths"] - stated["tracked_paths"]
    assert drift["owned"] == detail["owned"] - stated["owned"]
    assert drift["unowned"] == detail["unowned"] - stated["unowned_count"]


def test_symbolic_measurement_ref_is_reported_as_invalid_not_a_crash(tmp_path):
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    record["measured"]["measured_at_commit"] = "HEAD"
    source = tmp_path / "symbolic-record.json"
    source.write_text(json.dumps(record), encoding="utf-8")
    failures, _ = paths.check(REPO, source)
    assert any("measured_at_commit" in item for item in failures)


def test_the_repository_is_not_claimed_as_fully_classified():
    """The record must state its unowned paths and its real coverage, not round up."""
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    measured = record["measured"]
    assert measured["unowned_count"] > 0
    assert measured["coverage_percent"] < 100
    assert "is not fully classified" in record["finding"]
    assert len(record["unowned_paths"]) == measured["unowned_count"]
    roots = {path.split("/")[0] for path in record["unowned_paths"]}
    assert "shared-contracts" in roots, "the whole shared-contracts tree is unowned and must be recorded"
    assert "README.md" in roots and ".worklab" in roots


def test_dropping_an_unowned_path_from_the_record_is_refused(tmp_path, monkeypatch):
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    original_measure = paths.measure

    def with_new_unowned(root, **kwargs):
        result = original_measure(root, **kwargs)
        if not kwargs:  # live tree only; historical counts stay at their SHA
            result["unowned"] = [*result["unowned"], "new-unregistered-file"]
        return result

    monkeypatch.setattr(paths, "measure", with_new_unowned)
    target = tmp_path / "record.json"
    target.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    failures, _ = paths.check(REPO, target)
    assert any("unowned but not recorded" in line for line in failures)


def test_a_stale_measured_count_is_refused(tmp_path):
    """The record is not frozen, but it must stay internally consistent."""
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    record["measured"]["owned"] = 1  # 1 + unowned_count != tracked_paths
    target = tmp_path / "record.json"
    target.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    failures, _ = paths.check(REPO, target)
    assert any("internally inconsistent" in line for line in failures)


def test_a_measurement_must_name_a_real_commit(tmp_path):
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    record["measured"]["measured_at_commit"] = "0" * 40
    target = tmp_path / "record.json"
    target.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    failures, _ = paths.check(REPO, target)
    assert any("is not a commit in this repository" in line for line in failures)


def test_a_record_whose_totals_do_not_match_its_own_commit_is_refused(tmp_path):
    """A published total is a claim about the named commit, so it is re-derived there."""
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    record["measured"]["tracked_paths"] = 69
    record["measured"]["owned"] = 0
    record["measured"]["coverage_percent"] = 0.0
    target = tmp_path / "record.json"
    target.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    failures, _ = paths.check(REPO, target)
    assert any("the tree at" in line for line in failures)


def test_a_top_level_entry_with_two_rules_is_refused(tmp_path):
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    record["top_level_disposition"].append(
        {
            "paths": ["crates"],
            "class": "duplicate",
            "disposition": "active",
            "owner_doc": "docs/DIRECTORY_AUTHORITY_INDEX.md",
            "note": "duplicate rule for the same entry",
        }
    )
    target = tmp_path / "record.json"
    target.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    failures, _ = paths.check(REPO, target)
    assert any("'crates' is matched by 2 disposition rules" in line for line in failures)


def test_a_missing_owner_doc_is_refused(tmp_path):
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    record["top_level_disposition"][0]["owner_doc"] = "docs/does-not-exist.md"
    target = tmp_path / "record.json"
    target.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    failures, _ = paths.check(REPO, target)
    assert any("owner_doc 'docs/does-not-exist.md' does not exist" in line for line in failures)


def test_a_stale_legacy_inventory_count_is_refused(tmp_path):
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    record["legacy_roots"][0]["manifest_entries"] = 1
    target = tmp_path / "record.json"
    target.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    failures, _ = paths.check(REPO, target)
    assert any("manifest_entries is 1 but LEGACY_MANIFEST.yaml has" in line for line in failures)


def test_legacy_roots_may_not_claim_absorption():
    """Every inventoried legacy asset is still unreviewed, so no root may say absorbed."""
    record = json.loads(RECORD.read_text(encoding="utf-8"))
    assert record["legacy_roots"], "the six declared legacy roots must be recorded"
    for entry in record["legacy_roots"]:
        assert entry["migration_status"] == "inventoried_not_semantically_reviewed"
        assert entry["not_semantically_reviewed"] == entry["manifest_entries"]
        assert entry["manifest_entries"] > 0
    assert "not_semantically_reviewed" in record["legacy_manifest_note"] or "semantic absorption" in record["legacy_manifest_note"]


# --------------------------------------------------- ownership classes on disk


OWNERSHIP_CLASSES = {
    "source-contract-index",
    "run-evidence",
    "rebuildable-cache",
    "shared-by-declaration",
}


def _fixture_repo(tmp_path: Path) -> Path:
    """A real repository with two registered worktrees that share one dependency lock.

    The worktree paths sit under the declared development root, `node_modules/` is ignored so
    the copies do not make the worktree dirty, and the lock is tracked: that is the layout the
    gate has to judge, not a stand-in for it.
    """
    import yaml

    repo = tmp_path / "repo"
    repo.mkdir()
    rules = yaml.safe_load((REPO / "DIRECTORY_AUTHORITY.yaml").read_text(encoding="utf-8"))
    (repo / "DIRECTORY_AUTHORITY.yaml").write_text(
        yaml.safe_dump({"authorities": [], "ownership_classes": rules["ownership_classes"],
                        "shared_resource_install_rules": rules["shared_resource_install_rules"]},
                       sort_keys=False),
        encoding="utf-8")
    (repo / ".gitignore").write_text("node_modules/\n", encoding="utf-8")
    frontend = repo / "frontend"
    frontend.mkdir()
    (frontend / "package-lock.json").write_text('{"name":"x","lockfileVersion":3}\n', encoding="utf-8")

    def git(*args: str) -> str:
        return subprocess.run(
            ["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
             "-C", str(repo), *args],
            check=True, capture_output=True, text=True).stdout

    git("init", "-q")
    git("add", "DIRECTORY_AUTHORITY.yaml", ".gitignore", "frontend/package-lock.json")
    git("commit", "-qm", "baseline")
    head = git("rev-parse", "HEAD").strip()
    for name in ("w1", "w2"):
        git("worktree", "add", "--detach", str(repo / ".project-local/worktrees" / name), head)
        install = repo / ".project-local/worktrees" / name / "frontend/node_modules/pkg"
        install.mkdir(parents=True)
        (install / "index.js").write_text("same bytes\n", encoding="utf-8")
        (install.parent / ".package-lock.json").write_text('{"installed":"same"}\n', encoding="utf-8")
    return repo


def test_a_worktree_that_duplicates_a_shared_install_is_refused(tmp_path):
    """Class `rebuildable-cache` is enforced by a predicate, not by a paragraph.

    The declaration is checked first because a gate that reads an optional block would pass
    vacuously the moment somebody deleted it: four classes must each carry a machine predicate
    and a failure condition, and the duplication scan must actually refuse two clean, merged
    worktrees that hold the same install.
    """
    authority = yaml.safe_load((REPO / "DIRECTORY_AUTHORITY.yaml").read_text(encoding="utf-8"))
    classes = {item["id"]: item for item in authority["ownership_classes"]["classes"]}
    assert set(classes) == OWNERSHIP_CLASSES, "the four ownership classes are the contract"
    for identifier, rule in classes.items():
        assert rule.get("machine_predicate"), f"{identifier} declares no machine predicate"
        assert rule.get("fails_when"), f"{identifier} declares no failure condition"
    assert "shared_resource_install_rules" in authority, (
        "the copied-shared-install gate reads this block; without it the checker passes vacuously")

    repo = _fixture_repo(tmp_path)
    installs = {name: str((repo / ".project-local/worktrees" / name / "frontend/node_modules"))
                .replace("\\", "/") for name in ("w1", "w2")}

    groups = paths.copied_shared_resources(repo)
    assert len(groups) == 1, "two identical clean-and-merged copies must be refused"
    assert groups[0]["copy_count"] == 2
    assert {item["install"] for item in groups[0]["copies"]} == set(installs.values())

    # a different installed-tree identity is a different install, not a duplicate to collapse:
    # conflating them would point a worktree at bytes it never installed.
    (repo / ".project-local/worktrees/w2/frontend/node_modules/.package-lock.json").write_text(
        '{"installed":"other"}\n', encoding="utf-8")
    assert paths.copied_shared_resources(repo) == [], (
        "same lock file but different installed-tree identity must not be grouped together")

    # and the compliant end-state: one real copy, the other worktree holds nothing local.
    shutil.rmtree(str(repo / ".project-local/worktrees/w2/frontend/node_modules"))
    assert paths.copied_shared_resources(repo) == []
