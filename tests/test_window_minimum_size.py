"""Native size limits and the Owner's two desktop review targets are separate contracts."""
from __future__ import annotations

import importlib.util
import json
import re
import runpy
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[1]

BUILDERS = {
    "formal host": ROOT / "src-tauri" / "src" / "main.rs",
    "recovery entry": ROOT / "desktop" / "src-tauri" / "src" / "lib.rs",
}
MIN_SIZE = re.compile(r"\.min_inner_size\(\s*([0-9]+(?:\.[0-9]+)?)\s*,\s*([0-9]+(?:\.[0-9]+)?)\s*\)")


def declared_minimum(path: Path) -> tuple[float, float]:
    source = path.read_text(encoding="utf-8")
    matches = MIN_SIZE.findall(source)
    assert matches, f"{path.name} builds a window without declaring .min_inner_size(...)"
    return float(matches[0][0]), float(matches[0][1])


def load_gate():
    spec = importlib.util.spec_from_file_location(
        "a0_for_minimum", ROOT / "scripts" / "a0_browser_smoke.py")
    assert spec and spec.loader
    gate = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gate)
    return gate


def test_both_window_builders_declare_a_minimum_size() -> None:
    for label, path in BUILDERS.items():
        assert path.is_file(), f"missing window source for the {label}: {path}"
        width, height = declared_minimum(path)
        assert 320 <= width <= 1600, f"{label} declares an implausible minimum width {width}"
        assert 240 <= height <= 1200, f"{label} declares an implausible minimum height {height}"


def test_browser_matrix_follows_the_active_desktop_policy() -> None:
    pointer = json.loads((ROOT / "docs/current/AAOS-ACTIVE-EXECUTION.json").read_text(encoding="utf-8"))
    rows = pointer["native_window_policy"]["acceptance_viewports"]
    assert pointer["native_window_policy"]["acceptance_decision"] == "SUP-043"
    assert rows == [
        {"mode": "default", "width": 1280, "height": 800},
        {"mode": "fullscreen", "width": 1920, "height": 1080},
    ]
    gate = load_gate()
    assert gate.DESKTOP_MATRIX == tuple(
        (f"{row['width']}x{row['height']}@100", row["width"], row["height"], 1.0) for row in rows
    )
    assert gate.AAOS_THEME_IDS == ("black", "white")


@pytest.mark.parametrize("drift", [
    {"primary_navigation_rows": 1},
    {"primary_navigation_orientation": "horizontal_top"},
    {"primary_navigation_columns": 2},
    {"recovery_review_20261227": {"mode": "resized"}},
    {"other_size_acceptance": "PENDING"},
    {"correction": "SUP-048"},
])
def test_retired_review_rules_cannot_reactivate_from_pointer(tmp_path, drift):
    policy = runpy.run_path(str(ROOT / "scripts/window_acceptance.py"))
    load = policy["_load_viewports"]
    preflight = json.loads((ROOT / "docs/current/AAOS-ACTIVE-EXECUTION.json").read_text(encoding="utf-8"))
    preflight["native_window_policy"].update(drift)
    pointer = tmp_path / "pointer.json"
    pointer.write_text(json.dumps(preflight), encoding="utf-8")
    load.__globals__["_POINTER"] = pointer
    with pytest.raises(ValueError, match="SUP-049"):
        load()


def test_screenshot_index_and_probes_share_the_active_sizes() -> None:
    gate = load_gate()
    screenshots = runpy.run_path(str(ROOT / "scripts/ui_baseline_screenshots.py"))
    assert tuple(screenshots["review_baselines"](gate).values()) == gate.DESKTOP_MATRIX
    policy = runpy.run_path(str(ROOT / "scripts/window_acceptance.py"))
    for _, width, height, _ in gate.DESKTOP_MATRIX:
        assert policy["require_viewport"](width, height) == (width, height)
    with pytest.raises(ValueError, match="SUP-043"):
        policy["require_viewport"](1920, 800)


@pytest.mark.parametrize(("probe", "args"), [
    ("aaos_ui_coverage.py", ["--axe-source", "unused", "--sizes", "1920x800"]),
    ("stitch_ui_browser.py", ["--groups", "narrow"]),
])
def test_retired_probe_options_are_rejected_at_argument_parsing(probe, args, monkeypatch, capsys):
    # No browser, server, data or screenshot should be needed to reject these options.
    monkeypatch.delenv("ARCHEAXIS_RUN_ROOT", raising=False)
    path = ROOT / "scripts/probes" / probe
    monkeypatch.setattr(sys, "argv", [str(path), *args])
    with pytest.raises(SystemExit) as failure:
        runpy.run_path(str(path))["main"]()
    assert failure.value.code == 2
    assert args[-1] in capsys.readouterr().err


def test_the_gate_measures_painted_overlap_not_bounding_boxes() -> None:
    """A geometry check that only looks at one strip cannot see the shell stacking, which is the
    failure the owner reported - and a check that compares raw rects calls every scrollable page
    broken, because a tall child keeps a rect that runs past its scroll container while painting
    nothing there."""
    source = (ROOT / "scripts" / "a0_browser_smoke.py").read_text(encoding="utf-8")
    for key in ("landmarkOverlaps", "clippedBands", "landmarkCount", "missingBands",
                "expectedBands", "unreachableBands", "unscrollableBands", "escapedChildren"):
        assert key in source, f"the geometry probe no longer reports {key}"
    assert 'assert not geometry["landmarkOverlaps"]' in source
    assert 'assert not geometry["missingBands"]' in source
    assert 'assert not geometry["unreachableBands"]' in source
    # A band can be the clipper rather than the clipped, and then its own content is cut with no
    # way back while every rect still fits.
    assert 'assert not geometry["unscrollableBands"]' in source
    assert 'assert not geometry["escapedChildren"]' in source
    # The two things that make the verdict mean something: the box is reduced by every clipping
    # ancestor before comparison, and the crossing point is hit-tested so a red names a real
    # painted element.
    assert "clipBox" in source and "overflowY" in source
    assert "elementFromPoint" in source
    # An empty overlap list proves nothing unless the landmark set it compared is the one the
    # caller declared, so the count is pinned to that set rather than to a bare minimum.
    assert 'assert geometry["landmarkCount"] == len(bands)' in source


def test_fusion_chrome_landmarks_are_explicit() -> None:
    gate = load_gate()
    assert gate.CHROME_BANDS == {"header": ".fusion-header", "rail": ".fusion-rail",
                                 "center": ".app-center", "dock": "details.orbit-utilities > summary"}


def test_library_rejects_unregistered_viewport_before_creating_a_context() -> None:
    gate = load_gate()
    browser = SimpleNamespace(new_context=lambda **_: pytest.fail("unexpected browser context"))
    label, width, height, scale = gate.DESKTOP_MATRIX[0]
    with pytest.raises(ValueError, match="Unregistered acceptance viewport"):
        gate.open_library_page(browser, [], stub="", viewport=(label, height, width, scale))


def test_navigation_trigger_is_required_at_both_review_sizes() -> None:
    gate = load_gate()
    page = SimpleNamespace(get_by_role=lambda *_args, **_kwargs: SimpleNamespace(is_visible=lambda: True))
    assert gate.chrome_bands(page) == gate.CHROME_BANDS
    page.get_by_role = lambda *_args, **_kwargs: SimpleNamespace(is_visible=lambda: False)
    with pytest.raises(AssertionError, match="missing fusion navigation trigger"):
        gate.chrome_bands(page)
