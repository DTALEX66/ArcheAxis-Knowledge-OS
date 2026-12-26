"""Recheck a full R472 capture against the overlay requirement without editing the evidence.

Only the old workMoved requirement is superseded. Recompute frame timing even if
the upstream endpoint check returned early. A pass is synthetic Chromium evidence.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import itertools
import json
import math
import re
from collections import Counter
from pathlib import Path

from PIL import Image

CELLS = set(
    itertools.product(
        (f"{page:02}" for page in range(1, 23)),
        ("1280x800", "1920x1080"),
        ("white", "black"),
        ("sideglass", "classic-flat"),
    )
)
REDUCED = {"01", "05", "13", "19"}
NO_RAIL = {"03", "20"}
LEGACY = "REVIEW_ENDPOINTS_OR_WORK_SELECTOR"
JOURNEYS = {
    "professional",
    "fixed-search",
    "fixed-late-navigation",
    "fixed-missing-retry",
    "dirty",
    "layout-explicit-503",
    "layout-legacy-A0",
}
MODES = ("defaultMotion", "reducedMotion")
CHANNELS = {"workX": 5, "workWidth": 6, "workBottom": 7}
DATA_ERRORS = (ValueError, KeyError, TypeError, IndexError, AttributeError, OverflowError, OSError)


def _unique(items):
    obj = dict(items)
    if len(obj) != len(items):
        raise ValueError("duplicate JSON key")
    return obj


def _decode(data):
    return json.loads(data, object_pairs_hook=_unique)


def _key(row):
    return tuple(row[f] for f in ("id", "viewport", "theme", "style"))


def _range(values):
    return round(max(values) - min(values), 6)


def track_metrics(track, reduced, closing):
    """Read [ms, expanded, rail.x, width, bottom, work.x, width, bottom]."""
    errors = []

    def check(ok, name):
        if not ok:
            errors.append(name)

    f = track["frames"]
    if not f or any(
        not isinstance(row, list)
        or len(row) != 8
        or not all(type(v) in (int, float) and math.isfinite(v) for v in row)
        or row[1] not in (0, 1)
        or row[3] <= 0
        or row[6] <= 0
        for row in f
    ):
        raise ValueError("missing or invalid frame geometry")
    target = int(not closing)
    old = str(closing).lower()
    new = str(not closing).lower()
    switched = [row for row in f if row[1] == target]
    if len(switched) < 3:
        raise ValueError("insufficient samples after toggle")
    check(
        track["from"] == old and f[0][:2] == [0, int(closing)] and f[-len(switched) :] == switched,
        "incorrect toggle sequence",
    )
    check(track["ended"] is True and (f[-1][0] >= 550 or len(f) == 160), "incomplete RAF")
    check(
        track["documentHidden"] is False and track["prefReduced"] is reduced,
        "visibility or motion preference",
    )
    for phase, expanded in (("before", old), ("after", new)):
        state = track[phase]
        check(
            state["toggleExpanded"] == expanded and state["controlsResolved"] is True,
            phase + " toggle",
        )
        for item in ("frame", "rail", "work"):
            style = state[item]
            check(
                all(
                    style.get(key)
                    for key in (
                        "transitionProperty",
                        "transitionDuration",
                        "transitionDelay",
                        "transitionTimingFunction",
                        "visibility",
                        "display",
                    )
                ),
                phase + " computed " + item,
            )
        hidden = expanded == "false"
        check(
            state["rail"]["inert"] is hidden and state["rail"]["ariaHidden"] is hidden,
            phase + " rail accessibility",
        )
    check(
        track["after"]["focusInRail"] is False
        and track["after"]["focusOnToggle"] is True
        and track["endFocusOnToggle"] is True,
        "focus",
    )
    # The first frame is the pointer sample. The first RAF's timestamp can
    # precede it within one refresh tick. Keep the original gap calculation.
    gaps = [round(b[0] - a[0], 2) for a, b in itertools.pairwise(f)]
    check(all(g >= 0 for g in gaps[1:]), "backwards RAF")
    p95 = sorted(gaps)[math.ceil(len(gaps) * 0.95) - 1]
    drift = {name: _range([row[ix] for row in f]) for name, ix in CHANNELS.items()}
    for name, px in drift.items():
        check(px <= 1, name + " drift")
    rail = [row[2] for row in f]
    lo, hi = sorted((rail[0], rail[-1]))
    span = round(hi - lo, 2)
    check(span > 2 and (rail[0] > rail[-1]) == closing, "rail endpoint or direction")
    tolerance = max(1, (hi - lo) * 0.015)
    intermediate = len({round(x, 1) for x in rail if lo + tolerance < x < hi - tolerance})
    overshoot = round(max(0, lo - min(rail), max(rail) - hi), 2)
    settle = (
        max((i for i, row in enumerate(switched) if abs(row[2] - rail[-1]) > 1), default=-1) + 1
    )
    elapsed = round(switched[settle][0] - switched[0][0], 2)
    check(settle <= len(switched) - 3, "unsettled last three")
    if reduced:
        check(intermediate <= 1 and elapsed <= 80, "reduced motion travels")
    else:
        check(intermediate >= 2, "jump or undersampled")
        check(overshoot <= max(3, span * 0.03), "overshoot")
        check(p95 <= 40, "P95 >40ms")
    m = track["measurement"]
    status = m["status"]
    check(
        m["target"] == ("closed" if closing else "open")
        and m["realPointerEvent"] is True
        and m["samples"] == len(f)
        and m["p95FrameGapMs"] == p95
        and m["worstFrameGapMs"] == max(gaps)
        and m["elapsedMs"] == f[-1][0]
        and m["reduced"] is reduced
        and m["actualComputedStyleRecorded"] is True
        and m["focusOnDockButton"] is True,
        "measurement differs from frames or lifecycle",
    )
    # The old gate reports this status for *either* a static rail or static work.
    # Isolate only the latter; a static rail must never be cleared here.
    conflict = status == LEGACY and span > 2 and all(abs(f[0][i] - f[-1][i]) <= 2 for i in (5, 6))
    if status in {
        "OBSERVED_INTERPOLATED_ENDPOINTS_NOT_VISUAL_APPROVAL",
        "OBSERVED_REDUCED_ENDPOINTS",
    }:
        check(
            any(abs(f[0][i] - f[-1][i]) > 2 for i in (5, 6)), "legacy motion contradicts endpoints"
        )
    else:
        check(conflict, "legacy status: " + status)
    return {
        "legacy": status,
        "workMovedConflict": conflict,
        "errors": errors,
        "driftPx": drift,
        "railSpanPx": span,
        "intermediate": intermediate,
        "settledMs": elapsed,
        "overshootPx": overshoot,
        "p95Ms": p95,
        "worstMs": max(gaps),
        "over50ms": sum(g > 50 for g in gaps),
    }


def _geometry(cell, row, inner):
    page, view, theme, style = cell
    dims = list(map(int, view.split("x")))
    g = row["geometry"]
    issues = []
    if (
        row["status"] != "PASS_SHELL_ONLY"
        or row.get("error")
        or (
            g["page"],
            g["identity"],
            g["theme"],
            g["style"],
            g["viewport"],
            g["activePages"],
            g["visiblePageCount"],
        )
        != (page, page, theme, style, dims, [page], 1)
    ):
        issues.append("shell identity or status")
    if any(g[k] != 1 for k in ("headerCount", "toolCount", "statusCount")):
        issues.append("shell landmarks")
    center = row["center"]
    bottoms = [center[k] for k in ("openBottom", "closeBottom", "baseBottom")]
    if page not in NO_RAIL:
        if row["rail"]["status"] != "PASS_TOGGLE_ONLY" or len(row["rail"]["bottoms"]) != 3:
            issues.append("toggle receipt")
        bottoms.extend(row["rail"]["bottoms"])
    elif row["rail"]["status"] != "U_NO_ELIGIBLE_SECONDARY_TOGGLE":
        issues.append("unexpected rail status")
    if (
        _range(bottoms) > 1
        or any(not item["reachable"] for item in row["bottom"]["containers"])
        or not row["bottom"]["bottomAction"]["reachable"]
    ):
        issues.append("bottom shifted or inaccessible")
    if (
        inner["id"] != page
        or not inner["candidates"]
        or any(
            inner[k]
            for k in ("innerOverflow", "offX", "unowned", "outside", "endFailures", "focusFailed")
        )
    ):
        issues.append("inner bounds, focus or probe failure")
    if not inner["focusSamples"] or any(
        not item["focused"] or not item["hit"] for item in inner["focusSamples"]
    ):
        issues.append("focus hit test")
    if any(not item["hit"] or item["hiddenScroll"] for item in inner["endProbes"]):
        issues.append("end probe")
    return issues


def _jpeg(root, name, dims, digest):
    path = root / name
    if not path.resolve().is_relative_to(root.resolve()):
        raise ValueError("shot outside capture")
    raw = path.read_bytes()
    if not raw.endswith(b"\xff\xd9") or hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("shot truncated or SHA256 differs")
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != "JPEG" or image.size != dims:
            raise ValueError("JPEG dimensions")
        image.load()
    return len(raw)


def _photo(root, shot):
    name = shot["file"]
    if not re.fullmatch(r"\d+-[a-zA-Z0-9_.-]+\.jpg", name):
        raise ValueError("unsafe shot name")
    dims = (shot["viewport"]["width"], shot["viewport"]["height"])
    if _jpeg(root, name, dims, shot["sha256"]) != shot["bytes"]:
        raise ValueError("shot length")
    return re.sub(r"^\d+-", "", Path(name).stem), dims


def _overlays(folder, rows, issues):
    """Check the open overlay separately from the post-Escape business view."""
    expected = {f"{v}-{t}-{s}-P{p}.jpg": (p, v, t, s) for p, v, t, s in CELLS if p not in NO_RAIL}
    if not folder.is_dir() or not folder.resolve().is_relative_to(folder.parent.resolve()):
        issues.append("missing or invalid overlay directory (160 open views required)")
        return {}
    actual = {p.name for p in folder.iterdir()}
    if actual != set(expected):
        issues.append(
            f"overlay missing {sorted(set(expected) - actual)} extra {sorted(actual - set(expected))}"
        )
    verified = {}
    for name, cell in sorted(expected.items()):
        try:
            rail = rows[cell]["rail"]
            if rail.get("overlay_dismissed_with_focus") is not True:
                issues.append(f"{cell} Escape focus was not verified")
            dims = tuple(map(int, cell[1].split("x")))
            digest = rail["overlay_sha256"]
            _jpeg(folder, name, dims, digest)
            verified[name] = digest
        except DATA_ERRORS as exc:
            issues.append(f"overlay {name}: {exc}")
    if len(verified) != 160:
        issues.append(f"verified {len(verified)}/160 open overlay originals")
    return verified


def audit(root, index):
    issues = []
    results = []
    inputs = {}

    def read(name, lines=False):
        path = root / name
        if not path.resolve().is_relative_to(root.resolve()):
            raise ValueError("outside capture: " + name)
        raw = path.read_bytes()
        inputs[name] = hashlib.sha256(raw).hexdigest()
        return [_decode(line) for line in raw.splitlines()] if lines else _decode(raw)

    manifest = read("visual-evidence-manifest.json")
    base = read("receipt.json")
    if not re.fullmatch(r"[0-9a-f]{64}", index) or any(
        d["index_sha256"] != index for d in (base, manifest)
    ):
        issues.append("index identity")

    def keyed(name, items, key, expected):
        records = {}
        for item in items:
            cell = key(item)
            if cell in records:
                issues.append(f"{name} duplicate {cell}")
            records[cell] = item
        if set(records) != expected:
            issues.append(
                f"{name} missing {sorted(expected - set(records))} extra {sorted(set(records) - expected)}"
            )
        return records

    rows = keyed("geometry", base["rows"], _key, CELLS)
    overlays = _overlays(root.parent / "overlay", rows, issues)
    sides = keyed("addendum", read("visual-addendum.jsonl", True), _key, CELLS)
    images = keyed("images", manifest["images"], lambda row: tuple(row["cell"]), CELLS)
    names = {f"{v}-{t}-{s}-P{p}-PASS_SHELL_ONLY": (p, v, t, s) for p, v, t, s in CELLS}
    states = keyed(
        "capture-state", read("capture-state.jsonl", True), lambda row: row["name"], set(names)
    )
    journeys = keyed("journeys", base["journeys"], lambda row: row["name"], JOURNEYS)
    for j, value in journeys.items():
        if value["status"] != "PASS_SYNTHETIC_CHROMIUM" or value.get("error"):
            issues.append("journey " + j)
    if base["matrix_expected"] != 176 or base["page_errors"] or base["external_blocked"]:
        issues.append("upstream page, matrix or network errors")
    for key, value in {
        "normal_pairs": 160,
        "reduced_pairs": 32,
        "measured_toggles": 384,
        "route_images_validated": 176,
        "runtime_identity_during_capture_validated": 176,
        "total_jpeg_original_files_validated": 186,
        "issues": [],
        "missing_cells": [],
        "extra_cells": [],
        "base_shell_fail": [],
        "base_journey_fail": [],
        "capture_evidence_complete": True,
    }.items():
        if manifest[key] != value:
            issues.append(f"manifest {key}: {manifest[key]}")
    photos = keyed(
        "JPEG", base["screenshots"], lambda row: row["file"], {p.name for p in root.glob("*.jpg")}
    )
    originals = {}
    if len(photos) != 186:
        issues.append("expected 186 originals")
    for filename, shot in photos.items():
        try:
            stem, dims = _photo(root, shot)
            if stem not in names:
                continue
            cell = names[stem]
            page, view, theme, style = cell
            if cell in originals:
                issues.append("duplicate route photo " + stem)
            originals[cell] = filename
            image = images[cell]
            if (
                image["file"],
                image["bytes"],
                image["sha256"],
                image["dimensions"],
                image["status"],
            ) != (filename, shot["bytes"], shot["sha256"], list(dims), "PASS_SHELL_ONLY") or list(
                dims
            ) != list(map(int, view.split("x"))):
                issues.append("manifest photo " + stem)
            state = states[stem]
            if state["index_sha256"] != index:
                issues.append("photo index " + stem)
            for phase in ("before", "after"):
                instant = state[phase]
                if [
                    instant[k]
                    for k in (
                        "page",
                        "active",
                        "viewport",
                        "theme",
                        "style",
                        "visible",
                        "documentHidden",
                        "cssPixelRatio",
                    )
                ] != [page, page, list(dims), theme, style, True, False, 1]:
                    issues.append("photo identity " + phase + " " + stem)
        except DATA_ERRORS as exc:
            issues.append(f"{filename}: {exc}")
    if set(originals) != CELLS:
        issues.append("incomplete route originals")
    counts = {m: Counter() for m in MODES}
    for cell in sorted(CELLS):
        page = cell[0]
        try:
            side = sides[cell]
            if side["index_sha256"] != index or any(k.lower().endswith("error") for k in side):
                issues.append(f"{cell} sidecar identity or probe error")
            issues.extend(
                f"{cell} {reason}" for reason in _geometry(cell, rows[cell], side["inner"])
            )
            if ("reducedMotion" in side) != (page in REDUCED):
                issues.append(f"{cell} reduced coverage")
        except DATA_ERRORS as exc:
            issues.append(f"{cell} invalid row {exc}")
        for mode in MODES:
            reduced = mode == MODES[1]
            if reduced and page not in REDUCED:
                continue
            try:
                pair = sides[cell][mode]
                if page in NO_RAIL:
                    if pair != {"armed": False, "status": "U_NO_ELIGIBLE_RAIL_OR_PROBE_TARGET"}:
                        issues.append(f"{cell} unexpected unarmed state")
                    counts[mode]["N_A_NO_SECONDARY_RAIL"] += 1
                    continue
                if not (
                    pair["armed"] is True
                    and pair["togglePair"] is True
                    and pair["route"] == page
                    and pair["mode"] == ("reduced" if reduced else "normal")
                    and len(pair["tracks"]) == 2
                ):
                    issues.append(f"{cell} {mode} toggle pair")
                for n, t in enumerate(pair["tracks"]):
                    try:
                        if t["route"] != page or any(
                            not t[k] or t[k] != pair[k] for k in ("work", "rail")
                        ):
                            issues.append(f"{cell} {mode} selector/route {n}")
                        metrics = track_metrics(t, reduced, n == 0)
                        counts[mode][metrics["legacy"]] += 1
                        results.append(
                            dict(
                                cell=cell,
                                mode=mode,
                                direction="close" if n == 0 else "open",
                                **metrics,
                            )
                        )
                        issues.extend(f"{cell} {mode} {n} {reason}" for reason in metrics["errors"])
                    except DATA_ERRORS as exc:
                        issues.append(f"{cell} {mode} track {n}: {exc}")
                for key, ix in CHANNELS.items():
                    positions = [[row[ix] for row in t["frames"]] for t in pair["tracks"]]
                    if all(_range(v) <= 1 for v in positions) and _range(sum(positions, [])) > 1:
                        issues.append(f"{cell} {mode} {key} moved between toggles")
            except DATA_ERRORS as exc:
                issues.append(f"{cell} {mode}: {exc}")
    if counts != manifest["motion_counts"]:
        issues.append("manifest motion counts disagree")
    reviews = manifest["inner_and_motion_review"]
    if bool(reviews) != manifest["requires_review"]:
        issues.append("manifest review status")
    old_cells = set()
    for review in reviews:
        for reason in review["review"]:
            if reason in {f"{mode}: {LEGACY}" for mode in MODES}:
                old_cells.add((tuple(review["cell"]), reason.split(":")[0]))
            else:
                issues.append(f"original review {review['cell']} {reason}")
    if old_cells != {(v["cell"], v["mode"]) for v in results if v["legacy"] == LEGACY}:
        issues.append("manifest endpoint review cells disagree")
    reduced_count = sum(t["mode"] == MODES[1] for t in results)
    if len(results) != 384 or reduced_count != 64:
        issues.append("incomplete 320 normal + 64 reduced tracks")
    return {
        "scope": "Synthetic Chromium overlay geometry and motion only; no visual or native approval",
        "index_sha256": index,
        "input_sha256": inputs,
        "cells": len(originals),
        "overlay_count": len(overlays),
        "overlay_sha256": overlays,
        "tracks": len(results),
        "reduced": reduced_count,
        "legacy_counts": counts,
        "legacy_review": reviews,
        "legacy_work_moved_conflicts": sum(t["workMovedConflict"] for t in results),
        "issues": issues,
        "ok": not issues,
        "measurements": results,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("visual", type=Path)
    parser.add_argument("--index-sha", required=True)
    parser.add_argument("--file", required=True, type=Path)
    args = parser.parse_args()
    try:
        report = audit(args.visual, args.index_sha)
    except DATA_ERRORS as exc:
        report = {"ok": False, "issues": [f"invalid capture: {exc}"]}
    with args.file.open("x", encoding="utf-8") as out:
        json.dump(report, out, ensure_ascii=False, indent=2)
    print(
        json.dumps(
            {
                k: v
                for k, v in report.items()
                if k not in ("measurements", "legacy_review", "issues", "overlay_sha256")
            }
        )
    )
    print(len(report["issues"]), "issues", report["issues"][:3])
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
