"""Static design-system gate.

Proves the frontend keeps one token source, a pure neutral palette, visible focus
and no internal identifiers in the UI. It never proves product qualification or
runtime rendering; a real browser is still required for computed styles.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
FRONTEND = REPO / "frontend" / "src"
DESIGN = FRONTEND / "design-system"
TOKENS = DESIGN / "tokens.css"
THEMES = DESIGN / "themes.css"
ALLOWED_THEMES = {"black", "white"}

# The Owner-approved product palette. A theme block may use these exact values and
# neutral greys; every other colour still fails the gate, so palette drift stays visible.
# Pearl white: #f5f5f7 canvas, #ffffff panel, #1d1d1f text, #6e6e73 muted, #0066cc accent.
# Deep black: #050505 canvas, #141414 panel, #f7f7f7 text, #bdbdbd muted, #4c9bff accent.
APPROVED_THEME_COLOURS = {
    "f5f5f7", "ffffff", "1d1d1f", "6e6e73", "0066cc", "85858a", "d9d9df",
    "050505", "141414", "f7f7f7", "bdbdbd", "4c9bff", "8f8f8f", "363638",
    "06121f", "ffb6a5", "8a3b30",
}

# Files that may define design tokens. Every other stylesheet must consume them.
TOKEN_SOURCES = {"tokens.css", "themes.css"}
# Layout files that historically redefined tokens and caused three competing sources.
FORBIDDEN_TOKEN_REDEFINE = {"fusion-workspace.css", "ui-polish.css", "ui-first.css", "primitives.css"}

TOKEN_DEFINE = re.compile(r"(--(?:ax|aaos|workspace|stitch)-[a-z0-9-]+)\s*:", re.IGNORECASE)
HEX = re.compile(r"#([0-9a-fA-F]{3,8})\b")
PX = re.compile(r"(?<![-\w.])(\d+(?:\.\d+)?)px\b")
BARE_IMPORTANT = re.compile(r"!\s*important")
THEME_SELECTOR = re.compile(r'data-aaos-theme="([^"]+)"')

# Frontend source extensions that render user-visible markup.
UI_SUFFIXES = {".tsx", ".ts"}
# Internal identifiers that must never appear as rendered text.
INTERNAL_IDENTIFIERS = (
    "sha256", "job_id", "group_id", "block_id", "knowledge_id",
    "source_id", "anchor_id", "document_id", "transform_id", "attempt",
)


def iter_css() -> list[Path]:
    return sorted(p for p in FRONTEND.rglob("*.css") if "node_modules" not in p.parts)


def iter_ui() -> list[Path]:
    return sorted(p for p in FRONTEND.rglob("*") if p.suffix in UI_SUFFIXES and "__tests__" not in p.parts)


def rel(path: Path) -> str:
    return path.relative_to(REPO).as_posix()


def check_single_token_source(errors: list[str]) -> None:
    for css in iter_css():
        if css.name in TOKEN_SOURCES:
            continue
        text = css.read_text(encoding="utf-8")
        for match in TOKEN_DEFINE.finditer(text):
            name = match.group(1)
            if name.startswith("--stitch-"):
                continue  # component-local tokens are not design tokens
            line = text[: match.start()].count("\n") + 1
            errors.append(f"{rel(css)}:{line}: token {name} redefined outside tokens.css/themes.css")


def check_no_legacy_themes(errors: list[str]) -> None:
    for css in iter_css():
        text = css.read_text(encoding="utf-8")
        for match in THEME_SELECTOR.finditer(text):
            theme = match.group(1)
            if theme not in ALLOWED_THEMES:
                line = text[: match.start()].count("\n") + 1
                errors.append(f"{rel(css)}:{line}: legacy theme '{theme}' still present")


def check_neutral_palette(errors: list[str]) -> None:
    """Only neutral greys and the approved product palette are allowed in theme blocks."""
    text = THEMES.read_text(encoding="utf-8")
    for match in re.finditer(r':root\[data-aaos-theme="(black|white)"\]', text):
        start = match.start()
        end = text.index("\n}", start)
        block = text[start:end]
        base_line = text[:start].count("\n") + 1
        for hex_match in HEX.finditer(block):
            value = hex_match.group(1).lower()
            if len(value) != 6:
                continue
            if value in APPROVED_THEME_COLOURS:
                continue
            if not (value[0:2] == value[2:4] == value[4:6]):
                offset = block.index("#" + hex_match.group(1))
                line = base_line + block[:offset].count("\n")
                errors.append(f"{rel(THEMES)}:{line}: non-neutral colour #{value} in {match.group(1)} theme")


def check_no_important_in_layout(errors: list[str]) -> None:
    """!important is forbidden in layout overrides, with three documented exceptions:

    1. Accessibility media blocks (reduced-motion / reduced-transparency / forced-colors)
       where it is required to override user-agent defaults.
    2. `[hidden]` protection, where a component's `display:flex` would otherwise
       override the HTML hidden attribute.
    3. Fixed navigation drawer positioning and hiding, where the drawer must win
       over the static shell layout.
    """
    allowed_context = re.compile(
        r"(\[hidden\][^{]*\{[^{}]*)$"               # hidden attribute protection
        r"|(\.ui-navigation-drawer[^{]*\{[^{}]*)$"   # drawer positioning
        r"|(\.navigation-sidebar\s*\{[^{}]*display\s*:\s*none[^{}]*)$",  # drawer hiding
    )
    for css in iter_css():
        if css.name in TOKEN_SOURCES:
            continue
        text = css.read_text(encoding="utf-8")
        # Strip CSS comments first: the word may legitimately appear in prose.
        text = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.DOTALL)
        masked = text
        for block in re.finditer(r"@media\s*\((?:prefers-reduced-motion|prefers-reduced-transparency|forced-colors)[^{]*\{", text):
            start = block.end()
            depth = 1
            index = start
            while index < len(text) and depth:
                if text[index] == "{":
                    depth += 1
                elif text[index] == "}":
                    depth -= 1
                index += 1
            masked = masked.replace(text[start:index], " " * (index - start))
        for match in BARE_IMPORTANT.finditer(masked):
            line_start = masked.rfind("\n", 0, match.start()) + 1
            context = masked[line_start:match.end()]
            if allowed_context.search(context):
                continue
            line = masked[: match.start()].count("\n") + 1
            errors.append(f"{rel(css)}:{line}: !important override in layout/stylesheet")


def check_selector_compound_split(errors: list[str]) -> None:
    """A compound selector must not be split across lines.

    `) :not(...)` on the next line is a descendant combinator, not a continuation:
    the rule then asks for an ancestor and silently never matches the element it
    was written for. This gate fails that shape so a unified component rule can
    never be lost to a line break again.
    """
    split = re.compile(
        r"\n\s*:(not|hover|focus|focus-visible|focus-within|active|visited|disabled|enabled|"
        r"checked|before|after|first-child|last-child|nth-child|nth-of-type)\b"
    )
    for css in iter_css():
        text = css.read_text(encoding="utf-8")
        text = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group(0).count("\n"), text, flags=re.DOTALL)
        depth = 0
        selector: list[str] = []
        for index, char in enumerate(text):
            if char == "{":
                if depth == 0:
                    block = "".join(selector).strip()
                    match = split.search(block)
                    if match:
                        before = block[: match.start()].rstrip()
                        if before.endswith((")", "]")):
                            line = text[:index].count("\n") + 1
                            errors.append(
                                f"{rel(css)}:{line}: selector compound split across lines "
                                f"before ':{match.group(1)}' (descendant combinator, rule never matches)"
                            )
                    selector = []
                depth += 1
            elif char == "}":
                depth -= 1
                if depth <= 0:
                    depth = 0
                    selector = []
            elif depth == 0:
                selector.append(char)


def check_focus_ring_fallback(errors: list[str]) -> None:
    text = TOKENS.read_text(encoding="utf-8")
    root_start = text.index(":root")
    root_end = text.index("\n}", root_start)
    root = text[root_start:root_end]
    if "--ax-focus-ring:" not in root:
        errors.append(f"{rel(TOKENS)}: --ax-focus-ring missing from :root fallback")


def check_no_internal_identifiers(errors: list[str]) -> None:
    """Rendered JSX text must not show internal identifiers.

    Only markup that is actually rendered is checked. Property access used as a
    function argument (`onOpen(x.document_id)`), a `key={...}` attribute, or a
    `payload={{...}}` object is code, not visible text, and must not be flagged.
    Generated contract types and pure logic modules are excluded.
    """
    names = "|".join(INTERNAL_IDENTIFIERS)
    # Literal text on one line between JSX tags, with no braces/brackets/operators.
    literal = re.compile(r">([^<>{}\n()\[\]=;]*?\b(?:" + names + r")\b[^<>{}\n()\[\]=;]*?)<")
    # An interpolation that sits directly in JSX text position: >{x.id}<
    rendered_interpolation = re.compile(
        r">\s*\{\s*[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\.(" + names + r")\s*\}\s*<"
    )
    # A bare identifier rendered on its own in text position: >{document_id}<
    rendered_bare = re.compile(r">\s*\{\s*(" + names + r")\s*\}\s*<")
    # An attribute that becomes visible text: title={"...id..."} / aria-label / label
    visible_attribute = re.compile(
        r"\b(?:title|aria-label|label|placeholder|value)\s*=\s*\{?\"[^\"\n]*\b(?:" + names + r")\b[^\"\n]*\""
    )

    for source in iter_ui():
        if "generated" in source.parts or source.suffix == ".ts":
            continue
        text = source.read_text(encoding="utf-8")
        # Identifiers inside a collapsed <details> block are the documented remedy
        # for technical fingerprints: they stay out of the default view.
        collapsed: list[tuple[int, int]] = []
        for match in re.finditer(r"<details\b", text):
            start = match.start()
            depth = 0
            index = start
            while index < len(text):
                if text.startswith("<details", index):
                    depth += 1
                    index += 8
                    continue
                if text.startswith("</details>", index):
                    depth -= 1
                    index += 10
                    if depth == 0:
                        break
                    continue
                index += 1
            collapsed.append((start, index))

        def inside_details(offset: int) -> bool:
            return any(start <= offset < end for start, end in collapsed)

        for pattern, label in (
            (literal, "literal text"),
            (rendered_interpolation, "rendered interpolation"),
            (rendered_bare, "rendered bare identifier"),
            (visible_attribute, "visible attribute"),
        ):
            for match in pattern.finditer(text):
                if inside_details(match.start()):
                    continue
                line = text[: match.start()].count("\n") + 1
                errors.append(f"{rel(source)}:{line}: internal identifier '{match.group(1)}' rendered as {label}")


def check_scale_tokens(errors: list[str]) -> None:
    text = TOKENS.read_text(encoding="utf-8")
    for name in ("--ax-text-xs", "--ax-text-caption", "--ax-text-ui", "--ax-text-body",
                 "--ax-text-md", "--ax-text-lg", "--ax-text-xl",
                 "--ax-space-1", "--ax-space-8", "--ax-radius-sm", "--ax-radius-xl"):
        if f"{name}:" not in text:
            errors.append(f"{rel(TOKENS)}: scale token {name} missing")


def main() -> int:
    errors: list[str] = []
    check_single_token_source(errors)
    check_no_legacy_themes(errors)
    check_neutral_palette(errors)
    check_no_important_in_layout(errors)
    check_selector_compound_split(errors)
    check_focus_ring_fallback(errors)
    check_no_internal_identifiers(errors)
    check_scale_tokens(errors)

    result = {
        "design_system": "PASS" if not errors else "FAIL",
        "product_implementation": "NOT_QUALIFIED_BY_THIS_GATE",
        "errors": errors,
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
