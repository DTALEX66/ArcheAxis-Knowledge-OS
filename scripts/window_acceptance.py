"""Desktop review sizes selected by the current AAOS Owner decision.

These are logical client areas, independent of the native window's minimum,
outer frame, physical pixels, and panel sizes inside an open workspace.
"""

from __future__ import annotations

import json
from pathlib import Path


_POINTER = Path(__file__).resolve().parents[1] / "docs/current/AAOS-ACTIVE-EXECUTION.json"


def _load_viewports() -> tuple[tuple[int, int], ...]:
    active = json.loads(_POINTER.read_text(encoding="utf-8"))
    policy = active["native_window_policy"]
    override = active["window_review_override"]
    if (override.get("supersession") != "SUP-049" or override.get("restores") != "SUP-043"
            or policy.get("correction") != "SUP-049" or policy.get("other_size_acceptance") != "RETIRED"
            or policy.get("primary_navigation_orientation") != "vertical_left"
            or policy.get("primary_navigation_columns") != 1 or "primary_navigation_rows" in policy
            or "recovery_review_20261227" in policy):
        raise ValueError("SUP-049/SUP-055 require a single left primary column and only SUP-043 review targets")
    rows = policy["acceptance_viewports"]
    if policy["acceptance_decision"] != "SUP-043" or [row["mode"] for row in rows] != ["default", "fullscreen"]:
        raise ValueError("Expected only the default and fullscreen desktop review targets (SUP-043)")
    sizes = tuple((row["width"], row["height"]) for row in rows)
    if sizes != ((1280, 800), (1920, 1080)) or any(type(value) is not int for size in sizes for value in size):
        raise ValueError("Invalid desktop review dimensions")
    return sizes


VIEWPORTS = _load_viewports()
DEFAULT_VIEWPORT, FULLSCREEN_VIEWPORT = VIEWPORTS
DESKTOP_MATRIX = tuple((f"{w}x{h}@100", w, h, 1.0) for w, h in VIEWPORTS)


def require_viewport(width: int, height: int) -> tuple[int, int]:
    """Validate explicit probe arguments before opening any window."""
    if type(width) is not int or type(height) is not int or (width, height) not in VIEWPORTS:
        raise ValueError(f"Unsupported review viewport {width}x{height}. Allowed by SUP-043: {VIEWPORTS}")
    return width, height
