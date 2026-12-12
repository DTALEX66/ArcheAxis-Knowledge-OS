"""The secret-scan absorption must stay narrow, pinned and actually wired.

`gitleaks` (MIT, v8.30.1) is absorbed as a pinned, checksum-verified CI step with a
`.gitleaks.toml` allowlist. The danger of an allowlist is the opposite of a missed
secret: a broad one (a whole source tree) silently turns the scanner off. These
tests pin the narrow shape rather than trust the file to stay that way.
"""

from __future__ import annotations

import tomllib
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
CONFIG = REPO / ".gitleaks.toml"
WORKFLOW = REPO / ".github" / "workflows" / "ci.yml"
PINNED_VERSION = "8.30.1"


def config() -> dict:
    return tomllib.loads(CONFIG.read_text(encoding="utf-8"))


def job_section(name: str, following: str) -> str:
    workflow = WORKFLOW.read_text(encoding="utf-8")
    start = workflow.index(f"  {name}:")
    end = workflow.index(f"  {following}:", start)
    return workflow[start:end]


def test_the_default_ruleset_is_kept() -> None:
    assert config()["extend"]["useDefault"] is True, (
        "turning the default ruleset off would replace a broad scanner with only this repo's rules"
    )


def test_the_allowlist_names_values_not_whole_source_trees() -> None:
    allowlists = config()["allowlists"]
    regexes = [pattern for entry in allowlists for pattern in entry.get("regexes", [])]

    assert len(regexes) >= 5, "the known test-fixture credentials must be named explicitly"
    # Every allowlisted value is a specific literal, never a wildcard that matches anything.
    assert all(len(pattern) >= 12 and ".*" not in pattern for pattern in regexes)
    generated = {r"\.project-local/", "node_modules/", "__pycache__/", r"\.venv/", "target/"}
    for entry in allowlists:
        paths = entry.get("paths", [])
        if not paths:
            continue
        if not entry.get("regexes"):
            assert set(paths) <= generated, "only generated or vendored directories can bypass scans"
            continue
        assert entry.get("condition") == "AND"
        if all(path.startswith("^docs/") and path.endswith("$") for path in paths):
            continue
        assert set(entry) == {"description", "paths", "regexes", "regexTarget", "condition", "targetRules"}
        assert entry["targetRules"] == ["generic-api-key"]
        if paths == [r"^services/learning-providers/openmaic/vendor/pptx-dom-25\.0\.1/dom-host\.cjs$"]:
            assert entry["regexTarget"] == "secret"
            assert entry["regexes"] == [r"^vi\.Close(?:Paren|Square|Curly)=$"]
            continue
        if paths == [r"^tests/test_axr060_completion_audit\.py$"]:
            assert entry["regexTarget"] == "secret"
            assert entry["regexes"] == [r"^2bff3fbf434a9b6514fc882f7e4bc36ade355bcf$"]
            continue
        assert paths == [r"^scripts/ingest/apple_notes_exchange\.py$"]
        assert entry["regexTarget"] == "line"
        assert entry["regexes"] == [
            r"^\s*item = msg\.field\.add\(number=number, name=key, "
            r"label=kind\.LABEL_REPEATED if repeated else kind\.LABEL_OPTIONAL\)\s*$"
        ]


def test_the_secret_scan_is_pinned_verified_and_uses_this_config() -> None:
    test_job = job_section("test", "format-targeted")

    assert "gitleaks" in test_job
    assert f"version={PINNED_VERSION}" in test_job, "the absorbed revision must be pinned"
    assert "--config .gitleaks.toml" in test_job, "the reviewable allowlist must be the one used"
    assert "sha256sum --check --status" in test_job, "the scanner must be verified against upstream checksums"


def test_the_secret_scan_is_enforcing_not_report_only() -> None:
    test_job = job_section("test", "format-targeted")
    # The scan step's own lines, up to the next step.
    scan = test_job[test_job.index("Secret scan (gitleaks"):].split("- name:")[0]

    assert "continue-on-error" not in scan, (
        "a clean run is what the absorption required; leaving the scan report-only makes it decorative"
    )
    assert "--exit-code 1" in scan, "gitleaks must exit non-zero when it finds a leak"
