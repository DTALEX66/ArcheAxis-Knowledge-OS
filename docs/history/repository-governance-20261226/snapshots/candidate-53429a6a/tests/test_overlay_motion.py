"""Synthetic R472 pointer/RAF tracks. Real captures are audited separately."""

import hashlib

import pytest
from PIL import Image

from scripts.ci.check_overlay_motion import CELLS, LEGACY, NO_RAIL, _overlays, _photo, track_metrics


def track(reduced=False, closing=True, interval=40):
    rail = [0, -246] if reduced else [0, -20, -100, -202, -246]
    rail.extend([-246] * (22 - len(rail)))
    if not closing:
        rail = [-246 - x for x in rail]
    frames = [
        [i * interval, int(closing if i == 0 else not closing), x, 246, 785, 12, 1060, 750]
        for i, x in enumerate(rail)
    ]

    def lifecycle(opened):
        style = dict(
            transitionProperty="transform",
            transitionDuration="0.24s",
            transitionTimingFunction="ease",
            transitionDelay="0s",
            visibility="visible",
            display="flex",
        )
        return dict(
            frame=style,
            work=style,
            rail=dict(style, inert=not opened, ariaHidden=not opened),
            controlsResolved=True,
            toggleExpanded=str(opened).lower(),
            focusInRail=False,
            focusOnToggle=True,
        )

    return {
        "frames": frames,
        "from": str(closing).lower(),
        "ended": True,
        "documentHidden": False,
        "prefReduced": reduced,
        "before": lifecycle(closing),
        "after": lifecycle(not closing),
        "endFocusOnToggle": True,
        "measurement": dict(
            target="closed" if closing else "open",
            status=LEGACY,
            samples=len(frames),
            realPointerEvent=True,
            elapsedMs=frames[-1][0],
            p95FrameGapMs=interval,
            worstFrameGapMs=interval,
            reduced=reduced,
            actualComputedStyleRecorded=True,
            focusOnDockButton=True,
        ),
    }


@pytest.mark.parametrize("reduced", [False, True])
@pytest.mark.parametrize("closing", [False, True])
def test_accept_only_stationary_work_with_actual_rail_motion(reduced, closing):
    item = track(reduced, closing)
    item["frames"][4][5] += 1
    metrics = track_metrics(item, reduced, closing)
    assert metrics["workMovedConflict"] and not metrics["errors"]


@pytest.mark.parametrize("column", [5, 6, 7])
def test_midflight_excursion_is_visible_even_when_endpoints_match(column):
    item = track()
    item["frames"][5][column] += 0.6
    item["frames"][7][column] -= 0.6
    assert any("drift" in s for s in track_metrics(item, False, True)["errors"])


def test_endpoint_review_does_not_mask_timing_focus_or_rail_failure():
    item = track(interval=40.1)
    item["after"]["focusInRail"] = True
    for row in item["frames"]:
        row[2] = 0
    result = track_metrics(item, False, True)
    assert not result["workMovedConflict"]
    assert {"focus", "P95 >40ms", "rail endpoint or direction"} <= set(result["errors"])


def test_reduced_travel_and_malformed_frames_fail_closed():
    item = track(reduced=True)
    item["frames"][1][2] = -20
    item["frames"][2][2] = -90
    assert "reduced motion travels" in track_metrics(item, True, True)["errors"]
    item["frames"][3][6] = None
    with pytest.raises(ValueError):
        track_metrics(item, True, True)


def test_original_hash_and_dimensions_are_both_required(tmp_path):
    path = tmp_path / "001-route.jpg"
    Image.new("RGB", (23, 16)).save(path)
    raw = path.read_bytes()
    info = dict(
        file=path.name,
        sha256=hashlib.sha256(raw).hexdigest(),
        bytes=len(raw),
        viewport=dict(width=23, height=16),
    )
    assert _photo(tmp_path, info) == ("route", (23, 16))
    with pytest.raises(ValueError):
        _photo(tmp_path, dict(info, sha256="0" * 64))
    with pytest.raises(ValueError):
        _photo(tmp_path, dict(info, viewport=dict(width=24, height=16)))


def test_open_overlays_require_exact_cells_focus_and_capture_hash(tmp_path):
    folder = tmp_path / "overlay"
    folder.mkdir()
    rows = {}
    samples = {}
    for page, view, theme, style in CELLS:
        if page in NO_RAIL:
            continue
        path = folder / f"{view}-{theme}-{style}-P{page}.jpg"
        if view not in samples:
            Image.new("RGB", tuple(map(int, view.split("x")))).save(path)
            samples[view] = path.read_bytes()
        else:
            path.write_bytes(samples[view])
        rows[page, view, theme, style] = {
            "rail": {
                "overlay_dismissed_with_focus": True,
                "overlay_sha256": hashlib.sha256(samples[view]).hexdigest(),
            }
        }
    issues = []
    assert len(_overlays(folder, rows, issues)) == 160
    assert not issues
    row = rows.pop(next(iter(rows)))
    assert row["rail"]["overlay_dismissed_with_focus"]
    next(iter(rows.values()))["rail"]["overlay_dismissed_with_focus"] = False
    path.write_bytes(b"bad")
    assert len(_overlays(folder, rows, issues)) == 158
    assert any("Escape focus" in s for s in issues)
    assert any("SHA256" in s for s in issues)
