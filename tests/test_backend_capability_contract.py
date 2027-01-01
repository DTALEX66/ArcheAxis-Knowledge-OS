"""Contract tests for the generated AAOS backend capability and future-extension contracts.

The generator reads only tracked repository inputs (placement JSON + compatibility matrix) and
checks that the committed Markdown/JSON/CSV artifacts are in sync.  A clean-tree copy check
proves regeneration does not depend on the local retained evidence directories.
"""

from __future__ import annotations

import csv
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts/maintenance/generate_backend_capability_contract.py"
PLACEMENT = ROOT / "docs/current/AAOS-CAPABILITY-INTERFACE-PLACEMENT.json"
MATRIX = ROOT / "docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json"
CAP_JSON = ROOT / "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.json"
CAP_MD = ROOT / "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.md"
CAP_CSV = ROOT / "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.csv"
FUTURE_JSON = ROOT / "docs/current/AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.json"
FUTURE_MD = ROOT / "docs/current/AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.md"
GENERATED = [CAP_JSON, CAP_MD, CAP_CSV, FUTURE_JSON, FUTURE_MD]


def run_generator(*args: str, cwd: Path | None = None):
    return subprocess.run(
        [sys.executable, "-B", str(SCRIPT), *args],
        cwd=str(cwd or ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
    )


@pytest.fixture(scope="module")
def contract():
    return json.loads(CAP_JSON.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def future():
    return json.loads(FUTURE_JSON.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def placement():
    return json.loads(PLACEMENT.read_text(encoding="utf-8"))


def walk(obj, path=""):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from walk(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from walk(v, f"{path}[{i}]")
    else:
        yield path, obj


def test_generator_check_passes_and_reports_counts():
    result = run_generator("--check")
    assert result.returncode == 0, result.stdout + result.stderr
    assert "backend contract check: PASS" in result.stdout
    assert "entries=535" in result.stdout
    assert "future=26" in result.stdout


def test_contract_covers_all_535_placement_ids(contract, placement):
    entries = contract["entries"]
    assert contract["schema"] == "aaos.backend-capability-contract/v1"
    assert len(entries) == 535
    assert len({e["id"] for e in entries}) == 535
    assert {e["id"] for e in entries} == {e["id"] for e in placement["entries"]}
    assert contract["coverage"]["totalEntries"] == 535
    assert contract["coverage"]["uniqueIds"] == 535
    # every placement row keeps label/source/entry state provenance
    by_id = {e["id"]: e for e in entries}
    for raw in placement["entries"]:
        out = by_id[raw["id"]]
        assert out["label"] == raw["label"]
        assert out["source"] == raw["source"]
        assert out["entryState"] == raw["entryState"]
        assert out["landingPage"] == raw["landingPage"]


def test_every_entry_has_non_empty_required_fields(contract):
    required_str = [
        "id", "label", "source", "businessFamily", "landingPage", "landingPageTitle",
        "status", "statusMeaning", "evidenceScope", "actualBackendSurface", "persistence", "notes",
    ]
    for e in contract["entries"]:
        for key in required_str:
            assert isinstance(e.get(key), str) and e[key].strip(), f"{e.get('id')} empty {key}"
        assert e["independentlyAccepted"] is False, e["id"]
        assert e["status"] in contract["statusDefinitions"], e["id"]
        assert e["status"] != "CALLABLE", e["id"]
        assert e["evidenceScope"] in contract["evidenceScopeMeaning"], e["id"]
        backend = e["backendSurface"]
        assert backend["surfaceStatus"] in contract["surfaceStatusDefinitions"], e["id"]
        if backend["surfaceStatus"] == "NOT_PROVEN":
            assert e["actualBackendSurface"] == "NOT_PROVEN", e["id"]
            assert all(backend[field] == [] for field in (
                "httpRoutes", "coreCommands", "workers", "scripts", "tables"
            )), e["id"]
        else:
            assert e["actualBackendSurface"] != "NOT_PROVEN", e["id"]
            assert (backend["httpRoutes"] or backend["coreCommands"] or backend["workers"] or backend["scripts"] or backend["tables"]), e["id"]
        dc = e["dataContract"]
        assert dc["request"].strip() and dc["response"].strip() and dc["schemaRefs"], e["id"]
        auth = e["authorization"]
        assert auth["authentication"].strip() and auth["actor"].strip() and auth["rejections"] and auth["refs"], e["id"]
        acc = e["acceptance"]
        assert acc["caveat"].strip(), e["id"]
        assert set(acc["evidenceRuns"]) <= set(contract["evidenceRuns"]), e["id"]
        if not acc["evidenceRuns"] and not acc["tests"]:
            # Absence of a test or receipt is legal only for explicitly non-current evidence.
            if e["status"] == "PARTIAL_HISTORICAL":
                assert e["evidenceScope"] in ("PLATFORM_LEVEL", "DIRECTION_LEVEL"), e["id"]
                assert backend["surfaceStatus"] == "HISTORICAL_EVIDENCE_ONLY", e["id"]
                assert "未复验" in acc["caveat"], e["id"]
            else:
                assert (e["status"], e["evidenceScope"]) in {
                    ("DESIGN_REFERENCE_ONLY", "DESIGN_REFERENCE"),
                    ("NOT_IMPLEMENTED", "NONE"), ("NOT_EXECUTED", "NONE"),
                    ("FAMILY_DECLARATION_ONLY", "NONE"), ("FUTURE_PLANNED", "PLANNED"),
                }, e["id"]
                assert backend["surfaceStatus"] == "NOT_PROVEN", e["id"]


def test_status_counts_are_declared_computed_and_not_inflated(contract):
    cov = contract["coverage"]
    entries = contract["entries"]
    computed = {}
    for e in entries:
        computed[e["status"]] = computed.get(e["status"], 0) + 1
    assert cov["statusCounts"] == computed
    assert sum(computed.values()) == 535
    # no status called CALLABLE, and the numbers must not pretend everything is implemented
    assert "CALLABLE" not in cov["statusCounts"]
    assert cov["callableStatusPresent"] is False
    assert cov["independentlyAcceptedLeaves"] == 0
    assert cov["realCoreFlowVerified"] + cov["partialCoreFlowVerified"] < 100
    # Lock the observed non-executable categories exactly; do not inflate the current surface.
    assert cov["notProvenSurface"] == sum(computed[status] for status in (
        "NOT_EXECUTED", "FAMILY_DECLARATION_ONLY", "NOT_IMPLEMENTED",
        "DESIGN_REFERENCE_ONLY", "FUTURE_PLANNED",
    )) == 203
    assert cov["futurePlanned"] == 26
    assert cov["notExecuted"] == 81
    assert cov["partialHistorical"] == 184
    # surfaceStatus and evidenceScope must agree with entry status
    surface = {}
    scopes = {}
    for e in entries:
        surface[e["backendSurface"]["surfaceStatus"]] = surface.get(e["backendSurface"]["surfaceStatus"], 0) + 1
        scopes[e["evidenceScope"]] = scopes.get(e["evidenceScope"], 0) + 1
    assert cov["surfaceStatusCounts"] == surface
    assert cov["evidenceScopeCounts"] == scopes
    expected_surface = {
        "REAL_CORE_FLOW_VERIFIED": "CURRENT_E2E_VERIFIED",
        "PARTIAL_CORE_FLOW_VERIFIED": "CURRENT_E2E_VERIFIED",
        "ROUTE_REGISTERED_BACKEND_UNVERIFIED": "CODE_REGISTERED",
        "PARTIAL_HISTORICAL": "HISTORICAL_EVIDENCE_ONLY",
        "NOT_EXECUTED": "NOT_PROVEN",
        "FAMILY_DECLARATION_ONLY": "NOT_PROVEN",
        "NOT_IMPLEMENTED": "NOT_PROVEN",
        "DESIGN_REFERENCE_ONLY": "NOT_PROVEN",
        "FUTURE_PLANNED": "NOT_PROVEN",
    }
    for e in entries:
        if e["status"] in expected_surface:
            assert e["backendSurface"]["surfaceStatus"] == expected_surface[e["status"]], e["id"]


def test_real_flow_claims_are_bounded_and_have_evidence(contract, placement):
    # exact counts recorded for this handoff (any change must be deliberate)
    expected = {
        "REAL_CORE_FLOW_VERIFIED": 32,
        "PARTIAL_CORE_FLOW_VERIFIED": 35,
        "ROUTE_REGISTERED_BACKEND_UNVERIFIED": 59,
        "PARTIAL_HISTORICAL": 184,
        "NOT_EXECUTED": 81,
        "FAMILY_DECLARATION_ONLY": 17,
        "NOT_IMPLEMENTED": 55,
        "DESIGN_REFERENCE_ONLY": 24,
        "FUTURE_PLANNED": 26,
        "PAGE_ROUTE_ONLY": 22,
    }
    assert contract["coverage"]["statusCounts"] == expected
    for e in contract["entries"]:
        if e["status"] in ("REAL_CORE_FLOW_VERIFIED", "PARTIAL_CORE_FLOW_VERIFIED"):
            assert e["acceptance"]["evidenceRuns"], e["id"]
            assert e["actualBackendSurface"] != "NOT_PROVEN", e["id"]
            directional_ids = {
                "obsidian/external_aaos_external",
                "obsidian/aaos_external_aaos",
                "obsidian/incremental_sync",
            }
            if e["evidenceScope"] == "DIRECTION_LEVEL" or e["id"] in directional_ids:
                # Bind both identities and scope; E4 direction evidence is not leaf/platform parity.
                assert e["id"] in directional_ids, e["id"]
                assert e["evidenceScope"] == "DIRECTION_LEVEL", e["id"]
                assert e["status"] == "REAL_CORE_FLOW_VERIFIED", e["id"]
                assert e["acceptance"]["evidenceRuns"] == ["E4"], e["id"]
                assert e["independentlyAccepted"] is False, e["id"]
            else:
                assert e["evidenceScope"] in ("LEAF", "FAMILY_AGGREGATE", "PAGE_LEVEL", "PLATFORM_LEVEL"), e["id"]
        if e["source"] == "原始能力":
            assert e["familyId"] and e["familyDeclaration"] in ("core_native", "worker_backed", "not_implemented"), e["id"]
    # No current evidence run claims to be an installation or real human/model acceptance
    for run in ("E1", "E2", "E3", "E4"):
        assert run in contract["evidenceRuns"]
    assert "不是真实模型或真人" in contract["evidenceRuns"]["E1"]["boundary"]
    assert "Obsidian 应用未启动" in contract["evidenceRuns"]["E4"]["boundary"]


def test_compatibility_185_rows_match_matrix(contract):
    entries = {e["id"]: e for e in contract["entries"]}
    matrix = json.loads(MATRIX.read_text(encoding="utf-8"))
    directions = ["import", "export", "external_aaos_external", "aaos_external_aaos", "incremental_sync"]
    seen = 0
    statuses = {}
    for platform in matrix["platforms"]:
        key = platform["platform_key"]
        for direction in directions:
            eid = f"{key}/{direction}"
            entry = entries[eid]
            assert entry["source"] == "兼容方向"
            matrix_state = platform["direction_results"][direction]["state"]
            seen += 1
            statuses[entry["status"]] = statuses.get(entry["status"], 0) + 1
            if matrix_state == "PARTIAL":
                assert entry["status"] in ("PARTIAL_HISTORICAL", "REAL_CORE_FLOW_VERIFIED"), eid
                assert entry["backendSurface"]["surfaceStatus"] in ("HISTORICAL_EVIDENCE_ONLY", "CURRENT_E2E_VERIFIED"), eid
            elif matrix_state == "NOT_EXECUTED":
                assert entry["status"] == "NOT_EXECUTED", eid
                assert entry["actualBackendSurface"] == "NOT_PROVEN", eid
            else:
                raise AssertionError(f"unexpected matrix state {matrix_state}")
    assert seen == 185
    assert statuses.get("NOT_EXECUTED") == 81
    assert statuses.get("REAL_CORE_FLOW_VERIFIED") == 3  # Obsidian: external roundtrip, return, incremental only
    assert statuses.get("PARTIAL_HISTORICAL") == 101
    # only the three E4 direction-array rows are promoted; import/export stay historical
    promoted = {e["id"] for e in contract["entries"] if e["source"] == "兼容方向" and e["status"] == "REAL_CORE_FLOW_VERIFIED"}
    assert promoted == {"obsidian/external_aaos_external", "obsidian/aaos_external_aaos", "obsidian/incremental_sync"}
    for eid in promoted:
        assert entries[eid]["acceptance"]["evidenceRuns"] == ["E4"]
        assert entries[eid]["evidenceScope"] == "DIRECTION_LEVEL"
    for eid in ("obsidian/import", "obsidian/export"):
        assert entries[eid]["status"] == "PARTIAL_HISTORICAL", eid
        assert entries[eid]["backendSurface"]["surfaceStatus"] == "HISTORICAL_EVIDENCE_ONLY", eid
        assert entries[eid]["acceptance"]["evidenceRuns"] == [], eid


def test_every_landing_page_and_source_is_counted(contract, placement):
    cov = contract["coverage"]
    assert cov["sourceCounts"] == {
        "原始能力": 186, "兼容方向": 185, "平台特色": 72, "未来扩展": 26,
        "页面职责": 22, "调研补充": 20, "蓝图交叉项": 13, "教学情境": 11,
    }
    assert sum(cov["landingPageCounts"].values()) == 535
    assert sum(cov["familyCounts"].values()) == 186
    assert set(cov["familyCounts"]) == {f"CAP-{n * 10:04d}" for n in range(1, 17)}
    assert sum(f["leafCount"] for f in contract["familyOverview"]) == 186
    assert sum(p["entryCount"] for p in contract["pageOverview"]) == 535
    assert len(contract["compatibilityOverview"]) == 37
    assert len(contract["futureOverview"]) == 26
    for f in contract["futureOverview"]:
        assert f["status"] == "FUTURE_PLANNED"
        for key in ("integrated", "installed", "enabled", "authorized", "ui_action_allowed"):
            assert f[key] is False, f["id"]


def test_future_contract_covers_26_with_all_flags_false(future):
    assert future["schema"] == "aaos.future-extension-backend-contract/v1"
    assert future["status"] == "PLANNED_NOT_INTEGRATED"
    items = future["items"]
    assert [i["id"] for i in items] == [f"F{n:02d}" for n in range(1, 27)]
    assert len(items) == 26
    assert future["summary"]["total"] == 26
    count_keys = ("integrated", "installed", "enabled", "authorized", "ui_action_allowed")
    for key in count_keys:
        assert type(future["summary"][key]) is int and future["summary"][key] == 0
        for it in items:
            assert it[key] is False, it["id"]
            assert it["ui_action_allowed"] is False, it["id"]
            assert it["current_state"] == "PLANNED_NOT_INTEGRATED", it["id"]
            assert it["status"] == "FUTURE_PLANNED", it["id"]
            assert it["manifestPlanned"]["currentSchemaCanAdmit"] is False, it["id"]
            assert it["manifestPlanned"]["registrationStatus"] == "NOT_REGISTERED", it["id"]
            assert it["permissionsPlanned"]["grantsExecution"] is False, it["id"]
            assert it["permissionsPlanned"]["grantsKnowledgeAcceptance"] is False, it["id"]
            assert it["coreReject"]["plannedRejectImplementationStatus"] == "PLANNED_NOT_IMPLEMENTED", it["id"]
            assert it["coreReject"]["noSpecificHttpCodeClaimed"] is True, it["id"]
            assert it["coreReject"]["noWriteOnRefusal"] is True, it["id"]
            assert it["coreReject"]["plannedRejectClasses"], it["id"]
            assert it["acceptance"]["handoffAcceptance"].strip(), it["id"]
            assert it["acceptance"]["testRequirements"], it["id"]
            assert it["slotObjectActionPlanned"]["actionSchemasPlanned"], it["id"]
            assert it["slotObjectActionPlanned"]["currentSlotRegistry"] is False, it["id"]
            assert it["entryPlanned"]["ui_action_allowed"] is False, it["id"]
            assert it["enableDisablePlanned"]["plannedEndpointStatus"] == "NOT_IMPLEMENTED", it["id"]
    # no nested true integration flag anywhere in either contract
    for doc in (future,):
        for path, value in walk(doc):
            leaf = path.rsplit(".", 1)[-1].split("[")[0]
            if leaf in ("integrated", "installed", "enabled", "authorized", "ui_action_allowed", "grants_execution", "grants_knowledge_acceptance", "grantsExecution", "grantsKnowledgeAcceptance"):
                if path in {f".summary.{key}" for key in count_keys}:
                    assert type(value) is int and value == 0, f"{path}={value!r}"
                else:
                    assert value is False, f"{path}={value!r}"


def test_future_contract_states_current_backend_limits(future):
    facts = "\n".join(future["currentBackendFacts"])
    assert "只读" in facts
    assert "当前没有任何 HTTP 登记、安装、启用、授权、升级或卸载扩展的端点" in facts
    assert any("只读 GET /api/v1/extensions" in x for x in future["currentBackendFacts"])
    assert any("没有 F01–F26 的专用 HTTP route" in x for x in future["currentBackendFacts"])
    assert any("没有 allowedSlots" in x for x in future["currentBackendFacts"])
    cur = future["currentExtensionManifestContract"]
    assert cur["kindEnum"] == ["worker"]
    assert cur["readOnlyRoutes"] == ["GET /api/v1/extensions", "GET /api/v1/extensions/:extension_id"]
    assert cur["registrationEndpoint"] is None
    assert cur["installEnableUninstallEndpoints"] == []
    assert cur["slotRegistry"] is False
    assert cur["permissionsConsts"]["grants_execution"] is False
    assert cur["permissionsConsts"]["grants_knowledge_acceptance"] is False
    # existing rejection protocol is grounded in real files and includes known codes
    refs = {r["ref"] for r in future["rejectionProtocol"]["currentEnvelopeRefs"]}
    assert "crates/archeaxis-api/src/launch.rs:548-603" in refs
    assert "crates/archeaxis-api/src/extensions.rs:892-914" in refs
    codes = " ".join(" ".join(r["codes"]) for r in future["rejectionProtocol"]["currentEnvelopeRefs"])
    for code in ("AAK-AUTH-001", "AAK-AUTH-002", "AAK-CAP-001", "AAK-CAP-002", "EXTENSION_NOT_ADMITTED", "AAK-CON-002", "AAK-WORKER-001"):
        assert code in codes, code


def test_future_markdown_covers_all_items(future):
    text = FUTURE_MD.read_text(encoding="utf-8")
    for i in range(1, 27):
        fid = f"F{i:02d}"
        assert re.search(rf"### {fid}\b", text), fid
    assert "PLANNED_NOT_INTEGRATED" in text
    assert "integrated=false" in text and "ui_action_allowed=false" in text
    assert "EXTENSION_NOT_ADMITTED" in text
    assert "不声明任何新 HTTP 码已存在" in text


def test_every_capability_id_appears_in_markdown(contract):
    text = CAP_MD.read_text(encoding="utf-8")
    missing = []
    for e in contract["entries"]:
        eid = e["id"]
        # use whitespace/punctuation boundaries; ids contain '/', '#', '-'
        if not re.search(rf"(?<![A-Za-z0-9_#/.-]){re.escape(eid)}(?![A-Za-z0-9_#/.-])", text):
            missing.append(eid)
    assert not missing, missing[:20]
    assert "535 条逐项索引" in text
    for status in ("REAL_CORE_FLOW_VERIFIED", "PARTIAL_CORE_FLOW_VERIFIED", "ROUTE_REGISTERED_BACKEND_UNVERIFIED", "PARTIAL_HISTORICAL", "NOT_EXECUTED", "FAMILY_DECLARATION_ONLY", "NOT_IMPLEMENTED", "DESIGN_REFERENCE_ONLY", "FUTURE_PLANNED", "PAGE_ROUTE_ONLY"):
        assert status in text
    assert "不是叶能力独立验收" in text or "不是该叶独立验收" in text or "叶能力独立验收" in text


def test_csv_matches_json(contract):
    with CAP_CSV.open(encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    assert len(rows) == 535
    assert [r["id"] for r in rows] == [e["id"] for e in contract["entries"]]
    for row, e in zip(rows, contract["entries"]):
        assert row["status"] == e["status"]
        assert row["surface_status"] == e["backendSurface"]["surfaceStatus"]
        assert row["landing_page"] == e["landingPage"]
        assert row["label"] == e["label"]


def test_clean_tree_check_and_drift_detection(tmp_path):
    # Copy only tracked inputs + generated outputs into a clean directory: no .project-local,
    # no external evidence, no git worktree.  The generator must still reproduce byte-identically.
    clean = tmp_path / "clean"
    (clean / "docs/current").mkdir(parents=True)
    for rel in ("docs/current/AAOS-CAPABILITY-INTERFACE-PLACEMENT.json", "docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json"):
        shutil.copy2(ROOT / rel, clean / rel)
    for source in GENERATED:
        shutil.copy2(source, clean / source.relative_to(ROOT))
    result = run_generator("--check", "--root", str(clean))
    assert result.returncode == 0, result.stdout + result.stderr
    assert "backend contract check: PASS" in result.stdout

    # drift in any generated artifact must fail the check
    md = clean / "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.md"
    original = md.read_text(encoding="utf-8")
    md.write_text(original + "\nDRIFT\n", encoding="utf-8")
    assert run_generator("--check", "--root", str(clean)).returncode == 1
    md.write_text(original, encoding="utf-8")

    fj = clean / "docs/current/AAOS-FUTURE-EXTENSION-BACKEND-CONTRACT.json"
    original_j = fj.read_text(encoding="utf-8")
    fj.write_text(original_j.replace('"PLANNED_NOT_INTEGRATED"', '"INTEGRATED"', 1), encoding="utf-8")
    assert run_generator("--check", "--root", str(clean)).returncode == 1
    fj.write_text(original_j, encoding="utf-8")

    missing = clean / "docs/current/AAOS-BACKEND-CAPABILITY-CONTRACT.csv"
    missing.unlink()
    assert run_generator("--check", "--root", str(clean)).returncode == 1
    assert "MISSING" in run_generator("--check", "--root", str(clean)).stdout


def test_generator_contains_no_local_absolute_paths():
    source = SCRIPT.read_text(encoding="utf-8")
    # No Windows drive-letter paths or user-home absolute paths in the generator itself.
    assert not re.search(r"[A-Za-z]:\\\\", source)
    assert "D:/" not in source and "C:/" not in source
    # Local evidence paths are documented in EVIDENCE only; clean-tree --check proves they are not inputs.
    assert "read_bytes()" not in source
    reads = re.findall(r"read_text\([^)]*\)", source)
    assert reads, "generator must read tracked inputs"


def test_no_untracked_evidence_is_required_for_generation(tmp_path):
    # The generator source never references the local evidence roots as inputs.
    source = SCRIPT.read_text(encoding="utf-8")
    assert "backend-e2e-seven-1227" in source  # documented as evidence label only
    # clean-tree invocation above already proves this; also ensure no open()/read on evidence dirs
    assert "read_text(encoding=\"utf-8\")" in source
    for forbidden in (".project-local/runs", "_AAOS-Final-Verify-20261226\""):
        # only allowed inside documented string literals, never as a path expression to open
        assert f'open("{forbidden}' not in source
        assert f'Path("{forbidden}' not in source


def test_future_26_are_within_535_and_not_integrated(contract, future):
    entries = {e["id"]: e for e in contract["entries"]}
    for i in range(1, 27):
        fid = f"F{i:02d}"
        assert fid in entries
        assert entries[fid]["status"] == "FUTURE_PLANNED"
        assert entries[fid]["actualBackendSurface"] == "NOT_PROVEN"
        assert entries[fid]["backendSurface"]["surfaceStatus"] == "NOT_PROVEN"
        assert entries[fid]["acceptance"]["evidenceRuns"] == []
    assert {i["id"] for i in future["items"]} == {f"F{n:02d}" for n in range(1, 27)}
