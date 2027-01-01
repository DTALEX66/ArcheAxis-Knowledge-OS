"""R6 A12 desktop route manifest and source-boundary tests."""
from __future__ import annotations

import json
import re
from pathlib import Path

from app.contracts.desktop_routes_v1 import DesktopRouteManifestV1

ROOT = Path(__file__).resolve().parents[1]


def test_route_manifest_covers_required_shell_surfaces():
    payload = json.loads((ROOT / "config/desktop/routes-v1.json").read_text(encoding="utf-8"))
    manifest = DesktopRouteManifestV1.model_validate(payload)
    assert {route.page_id for route in manifest.routes} == {
        "knowledge", "source_reader", "learning", "jobs", "machine_growth", "settings", "recovery"
    }
    assert manifest.canonical_writer == "archeaxis-core-rust-sqlite"


def test_shell_source_mentions_core_routes_and_machine_authority():
    shell = (ROOT / "apps/ArcheAxis.Desktop/MainWindow.axaml.cs").read_text(encoding="utf-8")
    assert "/api/v1/learning/items" in shell
    assert "/api/v1/jobs" in shell
    assert "/api/v1/imports" in shell
    supervisor = (ROOT / "apps/ArcheAxis.Desktop/CoreSupervisor.cs").read_text(encoding="utf-8")
    assert "archeaxis.desktop-launch/v2" in supervisor
    assert "workspace_db" in supervisor


def test_source_reader_manifest_matches_current_core_projection_route():
    payload = json.loads((ROOT / "config/desktop/routes-v1.json").read_text(encoding="utf-8"))
    route = next(route for route in payload["routes"] if route["page_id"] == "source_reader")
    assert route["core_endpoint"] == "/api/v1/sources/{source_id}/members"
    assert route["read_only"] is True


def test_knowledge_manifest_matches_current_core_v3_route():
    payload = json.loads((ROOT / "config/desktop/routes-v1.json").read_text(encoding="utf-8"))
    route = next(route for route in payload["routes"] if route["page_id"] == "knowledge")
    assert route["core_endpoint"] == "/api/v1/knowledge-items/{knowledge_id}/v3"
    assert route["read_only"] is True


def test_recovery_manifest_matches_the_current_read_only_boundary_surface():
    payload = json.loads((ROOT / "config/desktop/routes-v1.json").read_text(encoding="utf-8"))
    route = next(route for route in payload["routes"] if route["page_id"] == "recovery")
    assert route["core_endpoint"] == "/api/v1/system/version"
    assert route["read_only"] is True


def test_navigation_sections_and_contract_page_ids_are_distinct_sets():
    """The manifest page ids and the shell sections are different things.

    The old continuation pack's "7 page_id vs 16 section" described its snapshot;
    the current shell includes search, review and workspace for 19 sections.
    They are two sets that overlap, not a subset
    relation: the manifest records persisted route ids, the shell records native
    navigation sections, several of which are local surfaces with no Core route.

    This test pins the real relationship so a later reader does not have to
    reconstruct it, and so a genuine addition or removal on either side fails
    loudly instead of silently widening the gap.
    """
    manifest = json.loads((ROOT / "config/desktop/routes-v1.json").read_text(encoding="utf-8"))
    page_ids = {route["page_id"] for route in manifest["routes"]}

    shell = (ROOT / "apps/ArcheAxis.Desktop/MainWindow.axaml.cs").read_text(encoding="utf-8")
    registry = shell.split("CommandPaletteRoutes =", 1)[1].split("};", 1)[0]
    sections = {m.group(1) for m in re.finditer(r'new\("[^"]*",\s*"([^"]*)"', registry)}

    # The shell navigates exactly the sections it registers.
    assert len(sections) == 19, sorted(sections)
    assert sections == {
        "home", "capture", "library", "source-reader", "knowledge", "original-editor",
        "memory-map", "learning", "evidence", "research", "machine-growth", "jobs",
        "plugins", "models", "recovery", "settings", "search", "review", "workspace",
    }

    # Both sides use the same identifier convention, with one documented exception:
    # page_id uses snake_case where a section is kebab-case. Normalising on "-"
    # makes every manifest page id resolve to a real section.
    normalised = {p.replace("_", "-") for p in page_ids}
    assert normalised <= sections, sorted(normalised - sections)
    assert page_ids & {"source_reader", "machine_growth"}, (
        "if these were renamed, update the exception note as well as this test"
    )

    # The sections with no manifest page id are navigation, local projection or
    # explicitly unavailable domains - not missing pages.
    without_page_id = sections - normalised
    assert without_page_id == {
        "home", "capture", "library", "original-editor", "memory-map", "evidence",
        "research", "plugins", "models", "search", "review", "workspace",
    }, sorted(without_page_id)

    # research / plugins / models are the recorded honest-unavailable placeholders.
    assert without_page_id & {"research", "plugins", "models"} == {
        "research", "plugins", "models"
    }


def test_versioned_schema_is_present_and_binds_canonical_writer():
    schema = json.loads((ROOT / "packages/contracts/v1/desktop-routes.schema.json").read_text(encoding="utf-8"))
    assert schema["properties"]["schema"]["const"] == "archeaxis.desktop-routes/v1"
    assert schema["properties"]["canonical_writer"]["const"] == "archeaxis-core-rust-sqlite"


def _core_route_shapes() -> set[str]:
    """Normalised route shapes Core actually declares (params collapsed)."""
    api = (ROOT / "crates/archeaxis-api/src/lib.rs").read_text(encoding="utf-8")
    shapes = set()
    for raw in re.findall(r'\.route\(\s*"(/api/v1/[^"]+)"', api):
        shapes.add(re.sub(r":[A-Za-z_][A-Za-z0-9_]*", "{}", raw))
    return shapes


def test_every_declared_core_endpoint_exists_in_the_router():
    """A manifest route must name a Core route that really exists.

    The manifest is the shell's declared read surface. This test exists because
    `/api/v1/machine/assets` was declared while no such Core route existed
    (R6-EXECUTION.md already recorded that mismatch), so the manifest promised a
    projection the canonical writer never served.
    """
    manifest = json.loads((ROOT / "config/desktop/routes-v1.json").read_text(encoding="utf-8"))
    shapes = _core_route_shapes()
    assert shapes, "no Core routes parsed; the parser or the router shape changed"

    missing = []
    for route in manifest["routes"]:
        declared = re.sub(r"\{[^}]+\}", "{}", route["core_endpoint"])
        if declared not in shapes:
            missing.append((route["page_id"], route["core_endpoint"]))
    assert missing == [], f"manifest declares endpoints Core does not serve: {missing}"


def test_machine_growth_uses_the_real_machine_read_route():
    """The machine page reads a persisted machine task, not a phantom asset list."""
    manifest = json.loads((ROOT / "config/desktop/routes-v1.json").read_text(encoding="utf-8"))
    route = next(r for r in manifest["routes"] if r["page_id"] == "machine_growth")
    assert route["core_endpoint"] == "/api/v1/machine/tasks/{task_id}"
    assert route["read_only"] is True
    # And the desktop really calls it.
    shell = (ROOT / "apps/ArcheAxis.Desktop/MainWindow.axaml.cs").read_text(encoding="utf-8")
    assert "/api/v1/machine/tasks/" in shell
    assert "machine-growth" in shell


# Registered research surfaces. The legacy Avalonia shell still treats research as
# an unavailable placeholder, but Core now serves two contract-registered,
# human-only research families that are not readiness routes for that shell:
#
# * F09 reproducible-experiment projections, production HTTP contract rows 271-274
#   (`crates/archeaxis-api/src/research_experiment.rs`, mounted in lib.rs);
# * P05 public-research egress, rows R206-R210 and R275-R276
#   (`crates/archeaxis-api/src/runtime/public_research.rs`, mounted in runtime).
#
# The exact set is pinned here so a new `/api/v1/research...` route cannot slip in
# under the registered prefix, and each allowed route must also be documented as a
# POST row in the production HTTP contract ("registered", not merely served).
F09_EXPERIMENT_ROUTES = frozenset({
    "/api/v1/research/experiments",
    "/api/v1/research/experiments/run",
    "/api/v1/research/experiments/read",
    "/api/v1/research/experiments/list",
})
P05_PUBLIC_RESEARCH_ROUTES = frozenset({
    "/api/v1/research/public/search",
    "/api/v1/research/public/egress-grants",
    "/api/v1/research/public/egress-grants/revoke",
    "/api/v1/research/public/read",
    "/api/v1/research/public/list",
    "/api/v1/research/public/cancel",
    "/api/v1/research/public/materialize",
})
REGISTERED_RESEARCH_ROUTES = F09_EXPERIMENT_ROUTES | P05_PUBLIC_RESEARCH_ROUTES
PRODUCTION_HTTP_CONTRACT = ROOT / "docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md"


def _declared_core_routes(prefix: str) -> set[str]:
    """Path literals declared by ``.route(...)`` calls under the Core API source."""
    found: set[str] = set()
    for source in sorted((ROOT / "crates/archeaxis-api/src").rglob("*.rs")):
        text = source.read_text(encoding="utf-8")
        found.update(re.findall(r'\.route\(\s*"(/api/v1/' + prefix + r'[^"]*)"', text))
    return found


def test_unavailable_domains_are_not_declared_as_core_readiness_routes():
    manifest = json.loads((ROOT / "config/desktop/routes-v1.json").read_text(encoding="utf-8"))
    page_ids = {route["page_id"] for route in manifest["routes"]}
    assert page_ids.isdisjoint({"research", "plugins", "models"})

    # The old Avalonia shell still has no research surface: it must not call the
    # registered Core research routes even though Core now serves them.
    for name in ("MainWindow.axaml.cs", "CoreSupervisor.cs"):
        shell = (ROOT / "apps/ArcheAxis.Desktop" / name).read_text(encoding="utf-8")
        assert "/api/v1/research" not in shell, f"{name} must not depend on Core research routes"

    # plugins and models remain unavailable domains in Core as well.
    assert _declared_core_routes("plugins") == set()
    assert _declared_core_routes("models") == set()


def test_only_registered_research_routes_are_declared_by_core():
    """Core exposes research only through the routes the production contract registers.

    This is the explicit allow/registration boundary replacing the old blanket
    "no /api/v1/research in Core" assertion, which F09's four real experiment
    routes made false. It is not a blanket opening of the prefix: every declared
    research route must match the pinned registry and be listed as a POST row in
    the production HTTP contract.
    """
    declared = _declared_core_routes("research")
    assert declared >= F09_EXPERIMENT_ROUTES, "F09's four experiment projections are real Core routes"
    assert len(F09_EXPERIMENT_ROUTES) == 4
    assert declared == set(REGISTERED_RESEARCH_ROUTES), sorted(declared ^ REGISTERED_RESEARCH_ROUTES)

    contract = PRODUCTION_HTTP_CONTRACT.read_text(encoding="utf-8")
    unregistered = sorted(route for route in declared if f"`POST {route}`" not in contract)
    assert unregistered == [], (
        f"Core research routes are not registered in the production HTTP contract: {unregistered}"
    )


def test_unavailable_domain_navigation_handlers_do_not_call_core():
    shell = (ROOT / "apps/ArcheAxis.Desktop/MainWindow.axaml.cs").read_text(encoding="utf-8")
    for handler, next_marker in (
        ("private void OnResearchClick", "private void OnOriginalEditorClick"),
        ("private void OnPluginsClick", "private void OnModelsClick"),
        ("private void OnModelsClick", "private void OnSettingsClick"),
    ):
        region = shell.split(handler, 1)[1].split(next_marker, 1)[0]
        assert "SetSection(" in region
        assert "HttpMethod" not in region
        assert "SendAsync(" not in region


def test_import_timeout_is_scoped_without_weakening_core_transport():
    supervisor = (ROOT / "apps/ArcheAxis.Desktop/CoreSupervisor.cs").read_text(encoding="utf-8")
    assert 'Timeout = TimeSpan.FromSeconds(5)' in supervisor
    assert 'Timeout = TimeSpan.FromSeconds(60)' in supervisor
    # Model inference needs a longer deadline than an import; that is a third client, not a
    # raised default. The scoping below is what keeps the longer deadlines from becoming the
    # transport default: imports take the 60 s client, model routes the 125 s one, and every
    # other call still falls through to the 5 s client.
    assert 'Timeout = TimeSpan.FromSeconds(125)' in supervisor
    assert '!machine && method == HttpMethod.Post && path == "/api/v1/imports"' in supervisor
    assert '? ImportHttp' in supervisor
    assert '? ModelHttp : Http;' in supervisor
    assert 'await client.SendAsync(request, ct)' in supervisor
    assert supervisor.count('UseProxy = false, AllowAutoRedirect = false') == 3
    assert 'Core origin mismatch' in supervisor
    assert 'response.RequestMessage?.Headers.Remove("x-archeaxis-launch-token")' in supervisor
