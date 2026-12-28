from __future__ import annotations

import json
import hashlib
import re
import subprocess
from pathlib import Path

from scripts.maintenance.authority_routes import read_public_text

import pytest

ROOT = Path(__file__).resolve().parents[1]
AUDIT = ROOT / 'docs/history/repository-consolidation-20261019/current/AXR_060_COMPLETION_AUDIT_2026-08-23.md'

# Bounded remote probe. A slow or unreachable remote must fail loudly instead of
# hanging the suite or being mistaken for "the branch was deleted".
_REMOTE_TIMEOUT_SECONDS = 60

# Surfaces that make present-day release claims. They are checked unconditionally:
# a receipt marker inside them can never exempt them from the SHA scan.
_LOCKED_SURFACES = (
    "docs/SYSTEM_BOUNDARY.md",
    "reports/current",
)

# The only directory whose generated audit receipts may be exempt, and only for
# the exact schema identifiers below.
_RECEIPT_ELIGIBLE_PREFIX = "docs/current/"

# Exact `schema_version` identifiers of generated branch/lineage audit receipts.
# Deliberately an exact-value allowlist: a bare `aaos-` prefix is NOT a waiver.
_RECEIPT_SCHEMAS = frozenset(
    {
        "aaos-branch-commit-path-audit/v1",
        "aaos-branch-disposition-review/v1",
        "aaos-frozen-donor-hash-audit/v1",
        "aaos-history-path-disposition/v1",
        "aaos-local-repository-lineage-readback/v1",
        "aaos-untracked-lineage-metadata/v1",
    }
)

# Markdown receipts that name themselves non-authority snapshots. Matching this
# marker alone is never sufficient: the file must also sit in an approved path.
_RECEIPT_MD_MARKERS = (
    "FROZEN AUDIT SNAPSHOT / NON-AUTHORITY",
)

# These two reviewed research bibliographies pin upstream source objects.
# Such IDs are not AAOS release objects; this does not qualify the upstream
# commit, its licensing, or any product implementation.
_EXTERNAL_SOURCE_REPORTS = {
    "docs/current/AAOS-OPENMAIC-ABSORPTION-20261019.md": {"THU-MAIC/OpenMAIC"},
    "docs/current/AAOS-OSS-UI-DONORS-20261019.md": {
        "Linye-ai/neural-creator-dashboard", "SENLIN-SAMA/win-.-",
    },
}


def _external_source_shas(relative: str, text: str) -> set[str]:
    repositories = _EXTERNAL_SOURCE_REPORTS.get(relative, set())
    return {
        sha for repository, sha in re.findall(
            r"https://github\.com/([^/\s)]+/[^/\s)]+)/(?:tree|blob)/([0-9a-f]{40})\b", text
        ) if repository in repositories
    }


def _receipt_schema_of(path: Path, root: Path = ROOT) -> str | None:
    """Return the approved receipt schema a file declares, else None.

    Path authority is evaluated against ``root`` and checked first, so a locked
    release surface can never be exempt whatever its body says, and a file
    outside the receipt-eligible directory is refused before any marker or
    schema value is considered.
    """
    try:
        relative = path.resolve().relative_to(root.resolve()).as_posix()
    except ValueError:
        return None
    if relative == _LOCKED_SURFACES[0] or relative.startswith(_LOCKED_SURFACES[1] + "/"):
        return None
    if not relative.startswith(_RECEIPT_ELIGIBLE_PREFIX):
        return None
    try:
        head = path.read_text(encoding="utf-8", errors="replace")[:600]
    except OSError:
        return None
    if path.suffix == ".json":
        try:
            declared = json.loads(path.read_text(encoding="utf-8")).get("schema_version")
        except (OSError, json.JSONDecodeError, AttributeError):
            return None
        # Exact identifier match: a bare `aaos-` prefix is not a waiver.
        return declared if declared in _RECEIPT_SCHEMAS else None
    if path.suffix == ".md":
        return next((marker for marker in _RECEIPT_MD_MARKERS if marker in head), None)
    return None


_CI_OBSERVATION_SURFACE = "docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md"
_COMPATIBILITY_MATRIX = "docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json"
_HTTP_CONTRACT = "docs/current/AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md"
_BLUEPRINT = "docs/current/AAOS-CAPABILITY-BLUEPRINT.md"
_LEARNING = "docs/current/AAOS-LEARNING-ABSORPTION.json"
# These reviewed files exist at their respective foreign commits. Classify an
# individual citation, never the same hash elsewhere in the current document.
_BLUEPRINT_SOURCES = (
    ("Hanhan758/talosbrain", "2e6ec711da47f6b9c7059d4d983bfbf978727bdf", "README.md#L8"),
    ("WAINAO-Haaper/talos-plugin", "f318f184713e47e1a0733ba20ecd7a4530ac3d52", "LICENSE"),
    ("microsoft/PromptWizard", "a1d43f876ef4468b0549a3ceff8bd691b80cd667", "LICENSE"),
    ("stanfordnlp/dspy", "f1b0fb5ce239916654423297555ea364bb83818e", "LICENSE"),
    ("gepa-ai/gepa", "a1c0d0339aaac1b547448c3b7f0aa7eab63ecc47", "LICENSE"),
    ("promptfoo/promptfoo", "6260a04d67f56f3f509023d2f088f87428e965d5", "LICENSE"),
    ("langfuse/langfuse-docs", "4ca89d7c44e5cc9f256c760fede70f51f7a0bbaf", "LICENSE"),
    ("langfuse/langfuse", "0b54cdd89b16953849bc375f0471cac05edd36b1", "LICENSE"),
    ("jorgepb96/nodus-research", "2f0400321d9187f326421f73cc4b3b6730f6b515", "docs/global-library.md"),
)
_LEARNING_RELEASES = {
    "THU-MAIC/OpenMAIC": ("v1.7.1", "5452b1bd5e4ad4c6488da237aaccaca23882ab82"),
    "HKUDS/DeepTutor": ("v1.7.7", "1961fbe95a16f03c9e0b79834c4b9344454e42a0"),
}
# CherryHQ/cherry-studio v2.2.11, packages/provider-registry. The accompanying
# LICENSE blob is also tracked in AAOS and must still pass the local object gate.
_PROVIDER_COMMIT = "6db105e3e575aae1e969d04e8d0c827e26f1f48a"
_PROVIDER_CITATION = (
    "vendored MIT `@cherrystudio/provider-registry` `0.11.3` package "
    f"(`config/model-providers/upstream/`, fixed commit `{_PROVIDER_COMMIT}`, "
    "LICENSE blob `b2f4df218c7b30f3e5fbe5b4905174c1feee6ce6`, "
    "SHA-256 `7f87440f001716646259295ac197ef608a541a8eb099c26e4e159a2f95080438`)"
)


def _mask_learning_releases(text: str) -> str:
    """Only upstream[].commit belongs to the reviewed SUP-047 release pair."""
    def unique_fields(pairs: list[tuple]) -> dict:
        fields = dict(pairs)
        if len(fields) != len(pairs):
            raise ValueError("duplicate learning provenance field")
        return fields

    try:
        document = json.loads(text, object_pairs_hook=unique_fields)
        rows = document["upstream"]
        if (document["decision"] != "SUP-047" or not isinstance(rows, list)
                or len(rows) != len(_LEARNING_RELEASES)
                or {row["repository"]: (row["release"], row["commit"]) for row in rows}
                != _LEARNING_RELEASES):
            return text
    except (ValueError, KeyError, TypeError):
        return text
    for row in rows:
        row["commit"] = ""
    return json.dumps(document, ensure_ascii=False)


_COMPONENT_SOURCES = {
    "C059": ("omgovich/react-colorful", "d914e7647c40a8bbdb286985176e769d76061732"),
    "C060": ("aggarwal-h/liquikit", "78ade0b99c46001f568cd1e4870c07d7d43bdafc"),
}
_RESEARCH_REVISION = "ed5a530750b6e96e86ea725ef3990c9209fc0028"


def _mask_reviewed_row(relative: str, row: str) -> str:
    """Distinguish individual verified upstream citations from AAOS claims on the same line."""
    if relative == "docs/current/AAOS-UPSTREAM-FUSION-GAPS.md":
        for repo, (tag, sha) in _LEARNING_RELEASES.items():
            if (row.startswith(f"| {repo.split('/')[-1]} | {repo} | ")
                    and f"](https://github.com/{repo}/releases/tag/{tag})" in row):
                return row.replace(f"| `{sha}` |", "| upstream |", 1)
    elif relative == "docs/current/AAOS-RESEARCH-132-MAPPING.csv":
        link = f"https://github.com/andymatuschak/orbit/commit/{_RESEARCH_REVISION}"
        if row.startswith("MUSE-01,") and link + "," in row:
            row = row.replace(link + ",", "upstream,", 1)
            return row.replace("官方commit " + _RESEARCH_REVISION + "可查", "upstream", 1)
    else:
        csv_file = relative in {
            "docs/current/AAOS-COMPONENT-ADOPTION.csv",
            "docs/current/AAOS-P23-COMPONENT-REVIEW.csv",
        }
        for key, (repo, sha) in _COMPONENT_SOURCES.items():
            prefix = f"{key}," if csv_file else f"| `{key}` |"
            source = f"https://github.com/{repo}"
            citation = f",{source}," if csv_file else f"[source]({source})"
            if row.startswith(prefix) and citation in row:
                label = "upstream commit " if key == "C059" else "pinned source commit "
                row = row.replace(label + sha, "upstream", 1)
                quote = '""' if csv_file else '"'
                field = f"{quote}upstream_commit{quote}: {quote}{sha}{quote}"
                row = row.replace(field, "upstream", 2 if csv_file else 1)
                if csv_file:
                    row = row.replace(f"{quote}{source}/tree/{sha}{quote}", "upstream", 1)
                return row
    return row


def _mask_reviewed_sources(relative: str, text: str) -> str:
    if relative in {
        "docs/current/AAOS-UPSTREAM-FUSION-GAPS.md", "docs/current/AAOS-RESEARCH-132-MAPPING.csv",
        "docs/current/AAOS-COMPONENT-ADOPTION.md", "docs/current/AAOS-COMPONENT-ADOPTION.csv",
        "docs/current/AAOS-P23-COMPONENT-REVIEW.csv",
    }:
        return "".join(_mask_reviewed_row(relative, row) for row in text.splitlines(keepends=True))
    if relative == _LEARNING:
        return _mask_learning_releases(text)
    if relative == _BLUEPRINT:
        for repo, sha, path in _BLUEPRINT_SOURCES:
            link = f"](https://github.com/{repo}/blob/{sha}/{path})"
            text = text.replace(link, link.replace(sha, " " * 40), 1)
    elif relative == _HTTP_CONTRACT:
        text = text.replace(_PROVIDER_CITATION, _PROVIDER_CITATION.replace(_PROVIDER_COMMIT, " " * 40), 1)
    return text


# Reviewed upstream revisions and the surfaces that cite them as source material.
_UPSTREAM_PINS = (
    ("siyuan-note/siyuan", "e6794a0c44976269591c2e1633c29dc44ca379e4", {_COMPATIBILITY_MATRIX, _CI_OBSERVATION_SURFACE, _HTTP_CONTRACT}),
    ("obsidianmd/jsoncanvas", "456f843cb293df4f4ab1763e22ccb46a80b307c8", {_COMPATIBILITY_MATRIX, _CI_OBSERVATION_SURFACE}),
    ("kepano/kepano-obsidian", "473697347a0eaac790a6596229c741b3915f3b77", {_COMPATIBILITY_MATRIX, _CI_OBSERVATION_SURFACE}),
    ("AppFlowy-IO/AppFlowy-Collab", "be5aa89b4aeafd4e7159e92b86784c02caaa85ce", {_COMPATIBILITY_MATRIX, _CI_OBSERVATION_SURFACE}),
    ("logseq/docs", "628cdde0b6f1d90c4722e2bfebb2fd00a5186825", {_COMPATIBILITY_MATRIX, _CI_OBSERVATION_SURFACE, _HTTP_CONTRACT}),
    ("zotero/translators", "9d04f4b8b4e44b46782c8572fdb834147df18979", {_COMPATIBILITY_MATRIX}),
    ("zotero/translation-server", "00032f679fb3a91b682fd54c9926d920caaf6aef", {_COMPATIBILITY_MATRIX}),
)

# Fixed public fixture links recorded by the V3 interoperability evidence.
# Companion blob and documentation IDs appear as provenance fields in the matrix,
# where they are not local AAOS objects or release identifiers.
_INTEROP_SOURCE_REVISIONS = (
    ("1Panel-dev/MaxKB", "0fa9a0dae8850c1878f087f0d81c974c1d424b06"),
    ("laurent22/joplin", "1cf45816a05be674dd72c5928e3be147fb5137cf"),
    ("larksuite/oapi-sdk-python", "2bff3fbf434a9b6514fc882f7e4bc36ade355bcf"),
    ("infiniflow/ragflow", "392ec99651da78f6a8e1a2f60fe4818a95a8651d"),
    ("threeplanetssoftware/apple_cloud_notes_parser", "4754a2b62686570cca46690d101079e80cf6ae66"),
    ("LumiEducation/H5P-Nodejs-library", "493cd3ee5c9a9b7dddaa6c6ce95750f92485dead"),
    ("theluckystrike/remnote-json-import", "643e2722ae368d388e63ba217e9edf0df2755903"),
    ("outline/outline", "754672e9dc10de86d0bd6cf6e6973001452399f5"),
    ("langgenius/dify", "7bef4e1b2dc21b2c694d3243425dd3fa6288f916"),
    ("AppFlowy-IO/AppFlowy", "8fcee27d9bd93aad4ee0191d5d8d915d6a9a4e93"),
    ("toeverything/AFFiNE", "90d093f418fdbb68e40d706cafb15e15cb174311"),
    ("docmost/docmost", "ac6ef60473403cbd519045cbd6046e2e8145e6f6"),
    ("apache/tika", "bc502d9c81ae0cfea8c223bb907c5b61c4bc2133"),
    ("requarks/wiki-docs-v3", "c2732bf14ea18f28bd4c19297964539634f4702a"),
    ("Tencent/WeKnora", "c3786353b79b0541ebd5c37b40b6fbd905053ef6"),
    ("logseq/logseq", "cbf67bffc8caba96d2b7ae4444c34f0429ff6096"),
    ("TriliumNext/Trilium", "d83d7151f1c6d4292be88d8d34008f409b252f7f"),
    ("anyproto/any-block", "e5492f6c161127b904e1325f8b52c339e9062f1e"),
    ("tanainc/tana-import-tools", "f334dbb829a33787e4292e3ad10638d28d4449ff"),
    ("obsidianmd/obsidian-importer", "fa9444a188459f227b07ec121ad03d26bd6b301a"),
)
_INTEROP_MATRIX_PROVENANCE = frozenset(sha for _, sha in _INTEROP_SOURCE_REVISIONS) | {
    "51a5e2df113c02bf95c5b94f4809774f6113da53",  # Bear fixture blob
    "5a06813ddee4e8f5e02c9ef45d45f04fc4c4641a",  # Roam fixture blob
    "628cdde0b6f1d90c4722e2bfebb2fd00a5186825",  # Logseq documentation revision
    "839cfc9b047fd01eed677caf77dcce4a3e52e970",  # AFFiNE fixture blob
    "9a8dac3a8751899ceb75992d68d70797e7e13303",  # Tana fixture blob
    "a5001085e0c0758a868fca0a9196bd8ada8b918f",  # Outline fixture blob
    "c75327b79bfd4393473713cafb66cf90be2b131c",  # Docmost documentation revision
    "e5e0c34c85b925c9957773caa995ef690d6ee6b0",  # FastGPT template revision
}


def _mask_interop_provenance(relative: str, text: str) -> str:
    if relative not in {_COMPATIBILITY_MATRIX, _CI_OBSERVATION_SURFACE}:
        return text
    refs = set(_INTEROP_SOURCE_REVISIONS)

    def replace_link(match: re.Match[str]) -> str:
        github_page = match["host"] == "github.com"
        if github_page != bool(match["view"]) or (match["repository"], match["sha"]) not in refs:
            return match[0]
        # Keep JSON text and its provenance fields parseable for the next step.
        return match[0].removesuffix(match["sha"]) + " " * 40

    text = re.sub(
        r"(?<![\w./@-])https://(?P<host>github\.com|raw\.githubusercontent\.com)/"
        r"(?P<repository>[\w.-]+/[\w.-]+)(?P<view>/(?:tree|blob))?/(?P<sha>[0-9a-f]{40})\b",
        replace_link,
        text,
    )
    if relative != _COMPATIBILITY_MATRIX:
        return text

    def replace_field(match: re.Match[str]) -> str:
        return re.sub(
            r"\b[0-9a-f]{40}\b",
            lambda sha: " " * 40 if sha[0] in _INTEROP_MATRIX_PROVENANCE else sha[0],
            match[0],
        )

    return re.sub(
        r'"(?:version_basis|source_version|boundary)"\s*:\s*"(?:[^"\\]|\\.)*"',
        replace_field,
        text,
    )


def _mask_upstream_pins(relative: str, text: str) -> str:
    for repository, sha, surfaces in _UPSTREAM_PINS:
        if relative in surfaces:
            repo = re.escape(repository)
            reference = rf"(?:https://github\.com/{repo}/(?:tree|blob)/|{repo}@){sha}\b"
            text = re.sub(rf"(?<![\w./@-]){reference}", " ", text)
    return text


_CI_OBSERVATION_SCHEMA = "aaos-ci-checkout-observation/v1"
_CI_OBSERVATION_KIND = "github_actions_pr_merge_observation"
_CI_OBSERVATION_QUALIFICATION = (
    "EXTERNAL_RECORDED_OBSERVATION_NOT_LOCAL_OBJECT_OR_PRODUCT_QUALIFICATION"
)


def _mask_ci_observation_values(relative: str, text: str) -> str:
    """Classify only explicit observed checkout/tree occurrences before set union.

    Metadata shape and consistency are checked here; its log hash is a recorded
    evidence identity, not proof that the log was fetched or a product qualified.
    Durable head/base/parents and every occurrence outside these two values stay
    subject to the existing object checks. Locked release paths get no waiver.
    """
    if relative != _CI_OBSERVATION_SURFACE:
        return text

    def require(condition: bool) -> None:
        if not condition:
            raise AssertionError("CI_CHECKOUT_OBSERVATION_INVALID")

    def unique_object(pairs):
        value = {}
        for key, item in pairs:
            require(key not in value)
            value[key] = item
        return value

    masked = list(text)
    seen_jobs: set[tuple[int, int]] = set()
    opening = re.compile(r"^```json[ \t]*\n", re.MULTILINE)
    closing = re.compile(r"^```[ \t]*$", re.MULTILINE)
    for fence in opening.finditer(text):
        end = closing.search(text, fence.end())
        body = text[fence.end():end.start() if end else len(text)]
        intended = "aaos-ci-checkout-observation" in body or '"checkout_merge"' in body
        if not intended:
            continue
        require(end is not None)
        try:
            value = json.loads(body, object_pairs_hook=unique_object)
        except (TypeError, ValueError):
            require(False)
        required = {
            "schema", "source_kind", "repository", "workflow_run_id", "job_id",
            "job_url", "pr_head", "base", "parents", "checkout_merge", "tree",
            "raw_log_sha256", "qualification",
        }
        require(isinstance(value, dict) and set(value) == required)
        require(value["schema"] == _CI_OBSERVATION_SCHEMA)
        require(value["source_kind"] == _CI_OBSERVATION_KIND)
        require(value["repository"] == "DTALEX66/ArcheAxis-Knowledge-OS")
        require(value["qualification"] == _CI_OBSERVATION_QUALIFICATION)
        for key in ("pr_head", "base", "checkout_merge", "tree"):
            require(isinstance(value[key], str)
                    and re.fullmatch(r"[0-9a-f]{40}", value[key]) is not None)
        require(value["base"] != value["pr_head"])
        require(value["parents"] == [value["base"], value["pr_head"]])
        require(isinstance(value["raw_log_sha256"], str)
                and re.fullmatch(r"[0-9a-f]{64}", value["raw_log_sha256"]) is not None)
        for key in ("workflow_run_id", "job_id"):
            require(type(value[key]) is int and value[key] > 0)
        require(value["job_url"] == (
            f"https://github.com/{value['repository']}/actions/runs/"
            f"{value['workflow_run_id']}/job/{value['job_id']}"
        ))
        job_identity = (value["workflow_run_id"], value["job_id"])
        require(job_identity not in seen_jobs)
        seen_jobs.add(job_identity)
        counts = {"checkout_merge": 0, "tree": 0}
        for item in re.finditer(
            r'"(?P<field>checkout_merge|tree)"\s*:\s*"(?P<sha>[0-9a-f]{40})"', body
        ):
            field = item.group("field")
            require(item.group("sha") == value[field])
            counts[field] += 1
            start = fence.end() + item.start("sha")
            stop = fence.end() + item.end("sha")
            masked[start:stop] = " " * (stop - start)
        require(counts == {"checkout_merge": 1, "tree": 1})
    return "".join(masked)


def _checked_promisor_locator(root: Path, relative: str, text: str) -> str:
    """In a blob-filtered checkout verify the retired tree without fetching its payload.

    Only fields of the immutable 217-entry locator have a separate proof. Local
    full checkouts still resolve every object with cat-file. Commit references
    and any other appearance of the same IDs still go through the normal gate.
    """
    from scripts.maintenance import check_repository_governance as governance

    if (root != governance.ROOT or relative != governance.LOCATOR.relative_to(root).as_posix()
            or governance.git("config", "--bool", "--get", "remote.origin.promisor").stdout.strip() != b"true"):
        return text
    if hashlib.sha256(text.encode()).hexdigest() != "9d130acbe52b2f5060b69c118ff31403c7892078993a8822993000e18d1e1a81":
        raise AssertionError("unreviewed archive locator")
    # Require the local pinned archive commit, exact recursive tree and full
    # path/OID/length match against Git Trees metadata, including missing blobs.
    assert governance.main(require_archive=True) == 0, "archive object proof failed"
    locator = json.loads(text)
    for entry in locator["entries"]:
        del entry["git_blob"]
    return json.dumps(locator, ensure_ascii=False)


def _surface_shas(root: Path) -> set[str]:
    """40-hex identifiers the SHA-existence scan must check under ``root``."""
    surfaces = [root / _LOCKED_SURFACES[0]]
    surfaces.extend((root / "docs" / "current").glob("*"))
    surfaces.extend((root / "reports" / "current").glob("*"))
    found: set[str] = set()
    for path in surfaces:
        if not path.is_file():
            continue
        if _receipt_schema_of(path, root) is not None:
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        relative = path.relative_to(root).as_posix()
        scan_text = _checked_promisor_locator(root, relative, text)
        scan_text = _mask_ci_observation_values(relative, scan_text)
        scan_text = _mask_reviewed_sources(relative, scan_text)
        scan_text = _mask_upstream_pins(relative, scan_text)
        scan_text = _mask_interop_provenance(relative, scan_text)
        found.update(set(re.findall(r"\b[0-9a-f]{40}\b", scan_text)) - _external_source_shas(relative, scan_text))
    return found

TASK_IDS = tuple(
    f"AXR-060-{number:03d}"
    for number in (
        1,
        2,
        3,
        101,
        102,
        103,
        201,
        202,
        203,
        204,
        301,
        302,
        303,
        304,
        401,
        402,
        403,
        404,
        501,
        502,
        503,
        601,
        602,
        603,
        604,
        701,
        702,
        703,
        704,
    )
)


def test_axr060_audit_covers_every_task_and_release_blocker_once() -> None:
    text = read_public_text(AUDIT)

    found_tasks = re.findall(r"AXR-060-\d{3}", text)
    assert sorted(found_tasks) == sorted(TASK_IDS)
    for blocker in range(1, 13):
        assert text.count(f"B{blocker:02d}") == 1


def test_axr060_audit_keeps_release_and_product_completion_separate() -> None:
    text = read_public_text(AUDIT)

    assert "整体结论：PARTIAL" in text
    assert "RELEASE_PUBLISHED：PASS" in text
    assert "不等于" in text
    assert "NOT_EXECUTED" in text


def _declared_r5_source_objects() -> set[str]:
    """Source blob identity is not a claim that its commit was released."""
    reuse = json.loads((ROOT / 'docs/history/repository-consolidation-20261019/current/R5-M0-REUSE.json').read_text(encoding='utf-8'))
    base = reuse['baseline_sha']

    def git(*args: str) -> str:
        return subprocess.check_output(['git', '-C', str(ROOT), *args], text=True).strip()

    assert re.fullmatch('[0-9a-f]{40}', base)
    assert git('cat-file', '-t', base) == 'commit'
    declared = {base, git('rev-parse', f'{base}^{{tree}}')}
    state = json.loads((ROOT / 'docs/history/repository-consolidation-20261019/current/R5-STATE.json').read_text(encoding='utf-8'))
    main_snapshot = state['baseline_local_main_sha']
    assert re.fullmatch('[0-9a-f]{40}', main_snapshot)
    assert git('cat-file', '-t', main_snapshot) == 'commit'
    declared.add(main_snapshot)
    # Execution receipts identify tested source, not a release. Require an
    # explicit label and a real commit in this checkout's history.
    execution = (ROOT / 'docs/history/repository-consolidation-20261019/current/R5-EXECUTION.md').read_text(encoding='utf-8')
    for sha in re.findall(r'`tested-source-sha:([0-9a-f]{40})`', execution):
        assert git('cat-file', '-t', sha) == 'commit'
        subprocess.run(
            ['git', '-C', str(ROOT), 'merge-base', '--is-ancestor', sha, 'HEAD'],
            check=True,
        )
        declared.add(sha)

    def visit(value):
        if isinstance(value, dict):
            if value.get('head_blob'):
                path, sha = value['path'], value['head_blob']
                assert re.fullmatch('[0-9a-f]{40}', sha)
                assert git('cat-file', '-t', sha) == 'blob'
                assert git('rev-parse', f'{base}:{path}') == sha
                declared.add(sha)
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)

    visit(reuse)
    disposition = json.loads((ROOT / 'config/governance/path-disposition.json').read_text(encoding='utf-8'))
    measured = disposition['measured']['measured_at_commit']
    assert re.fullmatch('[0-9a-f]{40}', measured)
    assert git('cat-file', '-t', measured) == 'commit'
    declared.add(measured)
    # Historical upstream pin has its own repository and qualification limits.
    # Do not pretend it is a local Git object or a published ArcheAxis commit.
    upstream = (ROOT / 'docs/integrations/DEEPTUTOR_PRODUCT_BASE.md').read_text(encoding='utf-8')
    pins = re.findall(r'^- Commit: `([0-9a-f]{40})`$', upstream, re.MULTILINE)
    assert len(pins) == 1
    declared.update(pins)
    return declared


def test_tracked_current_surfaces_only_reference_declared_release_delta_or_source_objects() -> None:
    releases = [
        json.loads(
            (ROOT / "reports" / "release" / version / "release-evidence.json").read_text(
                encoding="utf-8"
            )
        )
        for version in ("v0.6.9", "v0.6.10", "v0.6.11")
    ]
    allowed_shas = {
        value
        for release in releases
        for value in (
            release["source"]["commit_sha"],
            release["source"].get("tree_sha"),
        )
        if isinstance(value, str)
    }
    delta = read_public_text(ROOT / 'docs/history/repository-consolidation-20261019/current/AXR_060_POST_RELEASE_DELTA_2026-08-24.md')
    delta_release = releases[-2]["source"]
    assert delta_release["commit_sha"] in delta
    assert delta_release["tree_sha"] in delta
    declared_delta_shas = set(re.findall(r"`main@([0-9a-f]{40})`", delta))
    assert declared_delta_shas
    allowed_shas.update(declared_delta_shas)
    r2_reality = read_public_text(ROOT / 'docs/history/repository-consolidation-20261019/current/AXR_CURRENT_REALITY_2026-08-27.md')
    declared_qualification_shas = set(
        re.findall(r"(?:Qualification|Release) baseline[^\n]*`([0-9a-f]{40})`", r2_reality)
    )
    assert declared_qualification_shas
    allowed_shas.update(declared_qualification_shas)
    current_reality = read_public_text(ROOT / 'docs/history/repository-consolidation-20261019/current/CURRENT_REALITY_2026-09-01.md')
    declared_current_shas = set(
        re.findall(r"`(?:main|origin/main)@([0-9a-f]{40})`", current_reality)
    )
    declared_current_shas.update(
        re.findall(r"`historical-sha:([0-9a-f]{40})`", current_reality)
    )
    assert declared_current_shas
    allowed_shas.update(declared_current_shas)
    allowed_shas.update(_declared_r5_source_objects())
    # The branch convergence receipt intentionally records tips from remote
    # branches that are not ancestors of this checkout. Those are audit
    # evidence, not current release claims; validate them as real commit
    # objects before allowing them in the current-surface scan.
    #
    # Some of those branches have since been deliberately deleted from the
    # remote (AAOS-CLOUD-AUDIT-RECONCILIATION-20260923.md records the owner
    # removing 12 merged heads). A deleted branch's tip is then absent from a
    # fresh CI checkout, so it cannot satisfy a strict "must be a real object"
    # assertion here. Resolve that case by asking the remote whether the branch
    # is gone: a deleted tip stays admissible as historical evidence, while a
    # documented merge-base still has to be a real object.
    convergence = ROOT / 'docs/history/repository-consolidation-20261019/current/BRANCH-CONVERGENCE.json'
    if convergence.is_file():
        payload = json.loads(convergence.read_text(encoding="utf-8"))
        # One round trip: a per-branch `ls-remote` costs seconds each and this
        # receipt lists every local branch. Bounded so an unreachable remote
        # cannot hang the suite; a failure is reported, never read as "deleted".
        try:
            remote = subprocess.run(
                ["git", "-C", str(ROOT), "ls-remote", "--heads", "origin"],
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                check=False,
                text=True,
                encoding="utf-8",
                timeout=_REMOTE_TIMEOUT_SECONDS,
            )
        except subprocess.TimeoutExpired:
            pytest.fail(
                "REMOTE_TIMEOUT: git ls-remote exceeded "
                f"{_REMOTE_TIMEOUT_SECONDS}s; cannot classify branch deletion"
            )
        if remote.returncode != 0:
            pytest.fail(
                "REMOTE_UNAVAILABLE: git ls-remote failed with exit "
                f"{remote.returncode}; cannot classify branch deletion"
            )
        # `ls-remote` describes the remote *now*. It can support "the branch is
        # not currently published", which is all this test needs, but it can
        # never establish that the branch once existed or that a tip is genuine.
        live_heads = {
            line.split("\t", 1)[1].strip()
            for line in remote.stdout.splitlines()
            if "\t" in line
        }

        def absent_from_remote(name: str) -> bool:
            return f"refs/heads/{name}" not in live_heads

        for branch in payload.get("branches", []):
            tip = branch.get("tip_sha")
            merge_base = branch.get("merge_base")
            name = branch.get("branch")
            deleted_branch = isinstance(name, str) and absent_from_remote(name)
            for index, sha in enumerate((tip, merge_base)):
                if not isinstance(sha, str) or not re.fullmatch(r"[0-9a-f]{40}", sha):
                    continue
                # index 0 is the tip; only a deleted branch's tip may be absent.
                if deleted_branch and index == 0:
                    # The branch is verifiably gone from the remote, so its tip
                    # is a historical record a fresh checkout cannot contain.
                    # Admit it as evidence; the commit remains readable on the
                    # remote. Nothing else about the surface scan is relaxed.
                    allowed_shas.add(sha)
                    continue
                assert subprocess.run(
                    ["git", "-C", str(ROOT), "cat-file", "-e", f"{sha}^{{commit}}"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    check=False,
                ).returncode == 0
                allowed_shas.add(sha)
    # Current R5 evidence may bind to the checkout HEAD before a delivery
    # commit exists.  Accept that exact local ref; arbitrary undocumented SHAs
    # remain rejected by the surface scan below.
    current_head = subprocess.check_output(
        ["git", "-C", str(ROOT), "rev-parse", "HEAD"], text=True, encoding="utf-8"
    ).strip()
    allowed_shas.add(current_head)
    # Release surfaces are checked unconditionally; only generated receipts in
    # the approved directory may be exempt, and only for an exact schema
    # identifier (see _receipt_schema_of). A body marker alone is not a waiver,
    # so a receipt marker placed inside docs/SYSTEM_BOUNDARY.md changes nothing.
    found = _surface_shas(ROOT)

    # Current evidence surfaces intentionally retain historical receipt SHAs.
    # A retained SHA is admissible when it is a real commit reachable from the
    # current checkout; arbitrary or dangling hashes remain rejected below.
    #
    # `docs/current/` additionally carries the branch-governance audit receipts
    # (BRANCH-CONVERGENCE.json, the AAOS branch/lineage/disposition receipts and
    # R5/R6 execution ledgers). Those legitimately cite tips of branches that
    # were audited and later deliberately deleted from the remote, so a cited
    # object need not be an ancestor of HEAD. The invariant that still holds is
    # the one this test exists for: every cited SHA must resolve to a real
    # object in this repository, so no fabricated or dangling hash can pass.
    # One batch lookup instead of a git process per SHA.
    unresolved = found - allowed_shas
    batch = subprocess.run(
        ["git", "-C", str(ROOT), "cat-file", "--batch-check"],
        input="\n".join(sorted(unresolved)),
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        check=False,
        text=True,
        encoding="utf-8",
    )
    object_kind = {
        parts[0]: parts[1]
        for parts in (line.split() for line in batch.stdout.splitlines())
        if len(parts) >= 2
    }
    # Cited SHAs must resolve to real objects. The audit receipts legitimately
    # cite commits reachable from audited branches rather than from HEAD, so
    # object existence (not HEAD ancestry) is the invariant the receipt surfaces
    # are held to; a fabricated or truncated hash has no object at all.
    #
    # Reachability from HEAD is still enforced where the repository claims it:
    # `_declared_r5_source_objects()` asserts ancestry for every
    # `tested-source-sha` in R5-EXECUTION.md, which is the release-facing claim.
    unreachable = {
        sha for sha in unresolved if object_kind.get(sha) not in {"commit", "tree", "blob"}
    }
    # One owner-deleted historical donor tip has an exact canonical commit body
    # retained in the tracked history archive. It must hash to the original ID;
    # it is never accepted as a release-facing source or checkout ancestor.
    retired = "627e74ffcc2b16e2109ab85c0a8183f1e4a6b21a"
    if retired in unreachable:
        archived = ROOT / "docs/history/retired-refs" / (retired + ".commit")
        raw = archived.read_bytes()
        assert hashlib.sha1(b"commit " + str(len(raw)).encode("ascii") + b"\0" + raw).hexdigest() == retired
        assert re.match(rb"tree [0-9a-f]{40}\nparent [0-9a-f]{40}\n", raw)
        for locked in _LOCKED_SURFACES:
            target = ROOT / locked
            paths = target.rglob("*") if target.is_dir() else [target]
            assert all(retired not in path.read_text(encoding="utf-8", errors="replace") for path in paths if path.is_file())
        unreachable.remove(retired)
    assert unreachable == set(), (
        "current surfaces cite hashes that are not real objects in this repository: "
        f"{sorted(unreachable)}"
    )
    allowed_shas.update(unresolved)

    assert found <= allowed_shas
    assert sorted(path.name for path in (ROOT / "reports" / "current").iterdir()) == [
        "README.md"
    ]


# ── Surface-classification regressions ────────────────────────────────────
#
# These exercise the release-surface / receipt boundary directly against
# isolated fixtures. They must never rely on editing the real current surfaces,
# and they must not be satisfiable by a body marker alone.

_FAKE_FULL_ID = "0123456789abcdef0123456789abcdef01234567"


@pytest.mark.parametrize("relative, prefix, repo, sha", [
    ("docs/current/AAOS-COMPONENT-ADOPTION.md", "| `C059` |", *_COMPONENT_SOURCES["C059"]),
    ("docs/current/AAOS-COMPONENT-ADOPTION.csv", "C060,", *_COMPONENT_SOURCES["C060"]),
    ("docs/current/AAOS-RESEARCH-132-MAPPING.csv", "MUSE-01,", "andymatuschak/orbit", _RESEARCH_REVISION),
    ("docs/current/AAOS-UPSTREAM-FUSION-GAPS.md", "| DeepTutor |", "HKUDS/DeepTutor", _LEARNING_RELEASES["HKUDS/DeepTutor"][1]),
])
def test_upstream_ledger_revisions_have_no_release_authority(relative, prefix, repo, sha):
    row, = [line for line in (ROOT / relative).read_text(encoding="utf-8").splitlines() if line.startswith(prefix)]
    assert sha in row
    assert sha not in _mask_reviewed_sources(relative, row)
    assert sha in _mask_reviewed_sources(relative, row.replace(repo, "wrong/repo"))
    assert _FAKE_FULL_ID in _mask_reviewed_sources(relative, row.replace(sha, _FAKE_FULL_ID))
    assert sha in _mask_reviewed_sources(relative, row + f" release={sha}")
    for locked in _LOCKED_SURFACES:
        assert sha in _mask_reviewed_sources(locked, row)


def test_filtered_locator_requires_exact_record_and_successful_snapshot_proof(monkeypatch):
    from scripts.maintenance import check_repository_governance as governance

    relative = governance.LOCATOR.relative_to(ROOT).as_posix()
    raw = governance.LOCATOR.read_text(encoding="utf-8")
    result = subprocess.CompletedProcess([], 0, stdout=b"true")
    monkeypatch.setattr(governance, "git", lambda *_: result)
    monkeypatch.setattr(governance, "main", lambda *, require_archive: 1 if require_archive else 0)
    with pytest.raises(AssertionError, match="unreviewed archive locator"):
        _checked_promisor_locator(ROOT, relative, raw.replace('"git_blob": "', '"git_blob": "0', 1))
    with pytest.raises(AssertionError, match="archive object proof failed"):
        _checked_promisor_locator(ROOT, relative, raw)
    assert _checked_promisor_locator(ROOT, _LOCKED_SURFACES[0], raw) == raw
    result.stdout = b"false"
    assert _checked_promisor_locator(ROOT, relative, raw) == raw


def _fixture_root(tmp_path: Path, *, boundary: str = "", reports: bool = True) -> Path:
    """Minimal repo-shaped tree with the two locked surfaces."""
    (tmp_path / "docs" / "current").mkdir(parents=True, exist_ok=True)
    boundary_path = tmp_path / _LOCKED_SURFACES[0]
    boundary_path.parent.mkdir(parents=True, exist_ok=True)
    boundary_path.write_text(boundary, encoding="utf-8")
    if reports:
        (tmp_path / "reports" / "current").mkdir(parents=True, exist_ok=True)
        (tmp_path / "reports" / "current" / "README.md").write_text(
            "surface index\n", encoding="utf-8"
        )
    return tmp_path


def test_A_release_surface_is_scanned_even_when_it_carries_a_receipt_marker(
    tmp_path: Path,
) -> None:
    """A receipt marker inside a locked surface must not exempt it."""
    root = _fixture_root(
        tmp_path,
        boundary=(
            "# System boundary\n\n"
            "FROZEN AUDIT SNAPSHOT / NON-AUTHORITY\n\n"
            f"declared: {_FAKE_FULL_ID}\n"
        ),
    )
    assert _FAKE_FULL_ID in _surface_shas(root)
    # The locked path is refused before any marker is even considered.
    assert _receipt_schema_of(root / "docs/SYSTEM_BOUNDARY.md", root) is None


def test_A2_reports_current_is_scanned_even_with_a_receipt_schema(tmp_path: Path) -> None:
    """reports/current/ is locked too: a valid schema there is still not a waiver."""
    root = _fixture_root(tmp_path, boundary="# boundary\n")
    forged = root / "reports" / "current" / "forged.json"
    forged.write_text(
        json.dumps(
            {"schema_version": "aaos-branch-commit-path-audit/v1", "declared": _FAKE_FULL_ID}
        ),
        encoding="utf-8",
    )
    assert _receipt_schema_of(forged, root) is None
    assert _FAKE_FULL_ID in _surface_shas(root)


def test_B_fabricated_full_id_on_a_release_surface_is_visible_to_the_scan(
    tmp_path: Path,
) -> None:
    """A fabricated 40-hex id must reach the scan, which rejects it as no object."""
    root = _fixture_root(tmp_path, boundary=f"# boundary\n\nclaim: {_FAKE_FULL_ID}\n")
    assert _FAKE_FULL_ID in _surface_shas(root)
    probe = subprocess.run(
        ["git", "-C", str(ROOT), "cat-file", "-t", _FAKE_FULL_ID],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        check=False,
        text=True,
        encoding="utf-8",
    )
    assert probe.returncode != 0, "fixture id unexpectedly exists in this repository"


def test_C_field_declaring_a_full_id_rejects_a_truncated_one(tmp_path: Path) -> None:
    """Truncation is a data defect: a short id never satisfies a full-id field."""
    real = "4fc581e7dcde90a30d8e9019f26fdf362bfa5cc9"
    root = _fixture_root(tmp_path, boundary="# boundary\n")
    truncated = real[:39]
    (root / "docs" / "current" / "R6-TRUNCATED.json").write_text(
        json.dumps({"tree_sha": truncated}), encoding="utf-8"
    )
    (root / "docs" / "current" / "R6-FULL.json").write_text(
        json.dumps({"tree_sha": real}), encoding="utf-8"
    )
    scanned = _surface_shas(root)
    # A 39-char value is not a 40-hex identifier and must not be silently
    # promoted into the candidate set; only the full identifier qualifies.
    assert truncated not in scanned
    assert real in scanned
    assert _FAKE_FULL_ID not in scanned


def test_D_legitimate_receipts_are_exempt_by_schema_not_by_prefix(tmp_path: Path) -> None:
    """Approved receipts in the eligible path are exempt; unknown schemas are not."""
    root = _fixture_root(tmp_path, boundary="# boundary\n")
    approved = root / "docs" / "current" / "AAOS-BRANCH-COMMIT-PATH-AUDIT-20260925.json"
    approved.write_text(
        json.dumps(
            {
                "schema_version": "aaos-branch-commit-path-audit/v1",
                "records": [{"tip": _FAKE_FULL_ID}],
            }
        ),
        encoding="utf-8",
    )
    assert _receipt_schema_of(approved, root) == "aaos-branch-commit-path-audit/v1"
    assert _FAKE_FULL_ID not in _surface_shas(root)


def test_E_unknown_aaos_prefixed_schema_is_not_a_waiver(tmp_path: Path) -> None:
    """An arbitrary `aaos-*` prefix must not open a general exemption."""
    root = _fixture_root(tmp_path, boundary="# boundary\n")
    impostor = root / "docs" / "current" / "AAOS-UNREVIEWED-THING.json"
    impostor.write_text(
        json.dumps({"schema_version": "aaos-anything-at-all/v1", "declared": _FAKE_FULL_ID}),
        encoding="utf-8",
    )
    assert _receipt_schema_of(impostor, root) is None
    assert _FAKE_FULL_ID in _surface_shas(root)


def test_E2_marker_only_markdown_outside_the_eligible_path_is_not_a_waiver(
    tmp_path: Path,
) -> None:
    """The markdown marker is an additional condition, never sufficient alone."""
    root = _fixture_root(tmp_path, boundary="# boundary\n")
    (root / "docs").mkdir(exist_ok=True)
    outside = root / "docs" / "FROZEN-NOTE.md"
    outside.write_text(
        f"FROZEN AUDIT SNAPSHOT / NON-AUTHORITY\n\nclaim: {_FAKE_FULL_ID}\n",
        encoding="utf-8",
    )
    assert _receipt_schema_of(outside, root) is None


def test_E3_historical_boundary_is_not_a_current_surface_or_an_eligible_receipt(tmp_path: Path) -> None:
    """Archive lookup must never replace or extend the current release scan."""
    root = _fixture_root(tmp_path, boundary=f"# Current boundary\n{_FAKE_FULL_ID}\n")
    historical_id = "fedcba9876543210fedcba9876543210fedcba98"
    archived = root / "docs/history/repository-consolidation-20261019/root/SYSTEM_BOUNDARY.md"
    archived.parent.mkdir(parents=True, exist_ok=True)
    archived.write_text(
        f"FROZEN AUDIT SNAPSHOT / NON-AUTHORITY\n{historical_id}\n", encoding="utf-8"
    )
    assert _receipt_schema_of(archived, root) is None
    assert _surface_shas(root) == {_FAKE_FULL_ID}


def test_external_source_ids_are_scoped_to_exact_research_bibliographies(tmp_path: Path):
    foreign_id = "fedcba9876543210fedcba9876543210fedcba98"
    url = f"https://github.com/THU-MAIC/OpenMAIC/tree/{foreign_id}"
    root = _fixture_root(tmp_path, boundary=f"# Current boundary\n{foreign_id}\n")
    report = root / "docs/current/AAOS-OPENMAIC-ABSORPTION-20261019.md"
    report.write_text(f"{url}\nAAOS source: {_FAKE_FULL_ID}\n", encoding="utf-8")
    assert _external_source_shas(report.relative_to(root).as_posix(), report.read_text()) == {foreign_id}
    # The local ID remains checked; the same external ID on a locked boundary
    # remains checked too. A similar report name and an AAOS URL get no waiver.
    assert _surface_shas(root) == {_FAKE_FULL_ID, foreign_id}
    assert _external_source_shas("docs/current/other-research.md", url) == set()
    assert _external_source_shas(report.relative_to(root).as_posix(), url.replace("THU-MAIC/OpenMAIC", "DTALEX66/ArcheAxis-Knowledge-OS")) == set()


def test_upstream_pins_only_mask_the_scoped_occurrence(tmp_path: Path):
    root = _fixture_root(tmp_path)
    sha = "628cdde0b6f1d90c4722e2bfebb2fd00a5186825"
    reference = f"logseq/docs@{sha}"
    report = root / _CI_OBSERVATION_SURFACE
    report.write_text(f"{reference}\nhttps://github.com/logseq/docs/blob/{sha}/pages/a.md")
    assert sha not in _surface_shas(root)
    for local_claim in (sha, f"DTALEX66/ArcheAxis-Knowledge-OS@{sha}", f"fork/{reference}"):
        report.write_text(f"{reference}\n{local_claim}")
        assert sha in _surface_shas(root)
    report.write_text(f"logseq/docs@{_FAKE_FULL_ID}")
    assert _FAKE_FULL_ID in _surface_shas(root)
    (root / _LOCKED_SURFACES[0]).write_text(reference)
    assert sha in _surface_shas(root)


def test_interop_provenance_does_not_mask_unscoped_sha_claims(tmp_path: Path):
    root = _fixture_root(tmp_path)
    repository, sha = _INTEROP_SOURCE_REVISIONS[0]
    link = f"https://raw.githubusercontent.com/{repository}/{sha}/fixture.csv"
    report = root / _CI_OBSERVATION_SURFACE
    matrix = root / _COMPATIBILITY_MATRIX
    report.write_text(link, encoding="utf-8")
    matrix.write_text(json.dumps({"version_basis": f"Official source at {sha}"}), encoding="utf-8")
    assert sha not in _surface_shas(root)

    matrix.write_text(json.dumps({"release_sha": sha}), encoding="utf-8")
    assert sha in _surface_shas(root)
    matrix.unlink()
    report.write_text(link.replace(repository, "other/repository"), encoding="utf-8")
    assert sha in _surface_shas(root)
    report.write_text(link, encoding="utf-8")
    (root / _LOCKED_SURFACES[0]).write_text(link, encoding="utf-8")
    assert sha in _surface_shas(root)


def test_reviewed_provenance_matches_current_sources_and_provider_catalog():
    blueprint = (ROOT / _BLUEPRINT).read_text(encoding="utf-8")
    for repo, sha, path in _BLUEPRINT_SOURCES:
        assert blueprint.count(f"](https://github.com/{repo}/blob/{sha}/{path})") == 1
    learning = (ROOT / _LEARNING).read_text(encoding="utf-8")
    assert _mask_learning_releases(learning) != learning
    contract = (ROOT / _HTTP_CONTRACT).read_text(encoding="utf-8")
    assert contract.count(_PROVIDER_CITATION) == 1
    registry = ROOT / "config/model-providers/registry.json"
    catalog = json.loads(registry.read_text(encoding="utf-8"))["catalog"]
    assert catalog["repository"] == "https://github.com/CherryHQ/cherry-studio"
    assert catalog["package_path"] == "packages/provider-registry"
    assert catalog["commit"] == _PROVIDER_COMMIT
    for key in ("package", "version", "license_blob", "license_sha256"):
        assert f"`{catalog[key]}`" in _PROVIDER_CITATION


@pytest.mark.parametrize("repo,sha,path", _BLUEPRINT_SOURCES)
def test_blueprint_links_never_exempt_other_occurrences(tmp_path: Path, repo: str, sha: str, path: str):
    root = _fixture_root(tmp_path)
    report = root / _BLUEPRINT
    link = f"[source](https://github.com/{repo}/blob/{sha}/{path})"
    report.write_text(link, encoding="utf-8")
    assert not _surface_shas(root)
    for extra in (link, f"main@{sha}", link.replace(repo, "other/project"), link.replace(path, "unreviewed")):
        report.write_text(f"{link}\n{extra}", encoding="utf-8")
        assert sha in _surface_shas(root)
    report.write_text(link.replace(sha, _FAKE_FULL_ID), encoding="utf-8")
    assert _FAKE_FULL_ID in _surface_shas(root)
    (root / _LOCKED_SURFACES[0]).write_text(link, encoding="utf-8")
    assert sha in _surface_shas(root)


def test_learning_pin_requires_unique_repository_release_and_field(tmp_path: Path):
    root = _fixture_root(tmp_path)
    report = root / _LEARNING
    rows = [{"repository": repo, "release": version, "commit": sha}
            for repo, (version, sha) in _LEARNING_RELEASES.items()]
    text = json.dumps({"decision": "SUP-047", "upstream": rows})
    report.write_text(text, encoding="utf-8")
    assert not _surface_shas(root)
    for row in rows:
        sha = row["commit"]
        for altered in (
            text.replace(row["repository"], "other/repository"),
            text.replace(row["release"], "v0.0.0"),
            text.replace("SUP-047", "other"),
            text.replace('"commit":', '"release_sha":'),
            text.replace('"commit":', '"commit": "shadow", "commit":'),
            json.dumps({"decision": "SUP-047", "upstream": [row, row]}),
            json.dumps({"decision": "SUP-047", "upstream": rows, "release_sha": sha}),
            text + " trailing data",
        ):
            report.write_text(altered, encoding="utf-8")
            assert sha in _surface_shas(root)
        report.write_text(text.replace(sha, _FAKE_FULL_ID), encoding="utf-8")
        assert _FAKE_FULL_ID in _surface_shas(root)
        assert sha in _mask_reviewed_sources("docs/current/other.json", text)


def test_provider_pin_keeps_license_blob_and_local_release_claims(tmp_path: Path):
    root = _fixture_root(tmp_path)
    report = root / _HTTP_CONTRACT
    report.write_text(_PROVIDER_CITATION, encoding="utf-8")
    assert _surface_shas(root) == {"b2f4df218c7b30f3e5fbe5b4905174c1feee6ce6"}
    for altered in (
        _PROVIDER_CITATION.replace("0.11.3", "0.11.4"),
        _PROVIDER_CITATION.replace("@cherrystudio", "@other"),
        _PROVIDER_CITATION.replace("fixed commit", "release commit"),
        _PROVIDER_CITATION + f"\nmain@{_PROVIDER_COMMIT}",
        _PROVIDER_CITATION + _PROVIDER_CITATION,
    ):
        report.write_text(altered, encoding="utf-8")
        assert _PROVIDER_COMMIT in _surface_shas(root)
    assert _PROVIDER_COMMIT in _mask_reviewed_sources(_BLUEPRINT, _PROVIDER_CITATION)


def test_F_remote_absence_is_a_three_way_classification() -> None:
    """Live heads decide published vs not-published; failure is never 'deleted'.

    `ls-remote` reports the remote as it is now, so the only conclusion it can
    support is "currently not published". The distinction that must stay
    explicit is: published / not currently published / probe failed.
    """
    live_heads = {"refs/heads/main", "refs/heads/feat/kept"}

    def classification(name: str) -> str:
        return "PUBLISHED" if f"refs/heads/{name}" in live_heads else "NOT_PUBLISHED_NOW"

    assert classification("main") == "PUBLISHED"
    assert classification("chore/naming-repo-refs") == "NOT_PUBLISHED_NOW"
    # A probe failure is its own outcome and must never collapse into the above.
    probe_failure = "REMOTE_UNAVAILABLE"
    assert probe_failure not in {classification("main"), classification("gone")}
    assert probe_failure != "NOT_PUBLISHED_NOW"


def test_G_r5_source_and_release_constraints_still_assert_ancestry() -> None:
    """The R5 tested-source ancestry requirement must not have been relaxed."""
    source = (ROOT / "tests" / "test_axr060_completion_audit.py").read_text(encoding="utf-8")
    assert "merge-base" in source and "--is-ancestor" in source
    assert "tested-source-sha:" in source
    declared = _declared_r5_source_objects()
    assert declared, "R5 source objects must still resolve"



def test_retired_tip_is_verified_when_not_in_fresh_clone(monkeypatch):
    original = subprocess.run
    retired = "627e74ffcc2b16e2109ab85c0a8183f1e4a6b21a"
    def without_retired_object(args, *positional, **kwargs):
        result = original(args, *positional, **kwargs)
        if "--batch-check" in args and isinstance(result.stdout, str):
            result.stdout = "\n".join(retired + " missing" if line.startswith(retired + " ") else line for line in result.stdout.splitlines()) + "\n"
        return result
    monkeypatch.setattr(subprocess, "run", without_retired_object)
    test_tracked_current_surfaces_only_reference_declared_release_delta_or_source_objects()


def _ci_observation_fixture_value() -> dict:
    """Synthetic classification metadata; never a real CI/product receipt."""
    return {
        "schema": _CI_OBSERVATION_SCHEMA,
        "source_kind": _CI_OBSERVATION_KIND,
        "repository": "DTALEX66/ArcheAxis-Knowledge-OS",
        "workflow_run_id": 101,
        "job_id": 202,
        "job_url": "https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/101/job/202",
        "pr_head": "1" * 40,
        "base": "2" * 40,
        "parents": ["2" * 40, "1" * 40],
        "checkout_merge": _FAKE_FULL_ID,
        "tree": "fedcba9876543210fedcba9876543210fedcba98",
        "raw_log_sha256": "a" * 64,
        "qualification": _CI_OBSERVATION_QUALIFICATION,
    }


def _ci_observation_fixture_text(value: dict | None = None) -> str:
    return "```json\n" + json.dumps(
        _ci_observation_fixture_value() if value is None else value, indent=2
    ) + "\n```\n"



def test_ci_observation_multiple_independent_jobs_keep_local_value_scope(tmp_path: Path):
    root = _fixture_root(tmp_path)
    first = _ci_observation_fixture_value()
    second = dict(first)
    second.update({
        "workflow_run_id": 303,
        "job_id": 404,
        "job_url": "https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/303/job/404",
        "checkout_merge": "e" * 40,
        "tree": "d" * 40,
    })
    text = _ci_observation_fixture_text(first) + _ci_observation_fixture_text(second)
    (root / _CI_OBSERVATION_SURFACE).write_text(text, encoding="utf-8")
    masked = _mask_ci_observation_values(_CI_OBSERVATION_SURFACE, text)
    assert len(masked) == len(text)
    assert masked.count(" " * 40) == 4
    assert _surface_shas(root) == {first["pr_head"], first["base"]}


def test_ci_observation_masks_only_checkout_tree_values_before_union(tmp_path: Path):
    root = _fixture_root(tmp_path)
    value = _ci_observation_fixture_value()
    text = _ci_observation_fixture_text(value)
    (root / _CI_OBSERVATION_SURFACE).write_text(text, encoding="utf-8")
    masked = _mask_ci_observation_values(_CI_OBSERVATION_SURFACE, text)
    assert len(masked) == len(text)
    assert masked.count(" " * 40) == 2
    assert _surface_shas(root) == {value["pr_head"], value["base"]}


@pytest.mark.parametrize("target", [
    _CI_OBSERVATION_SURFACE, "docs/SYSTEM_BOUNDARY.md", "reports/current/README.md",
])
def test_ci_observation_never_globally_waives_same_missing_primary_id(tmp_path: Path, target: str):
    root = _fixture_root(tmp_path)
    value = _ci_observation_fixture_value()
    (root / _CI_OBSERVATION_SURFACE).write_text(_ci_observation_fixture_text(value), encoding="utf-8")
    with (root / target).open("a", encoding="utf-8") as output:
        output.write(f"primary durable source: {value['checkout_merge']}\n")
    assert value["checkout_merge"] in _surface_shas(root)
    # The same observed value is still rejected when it also claims durable source.
    missing = subprocess.run(
        ["git", "-C", str(ROOT), "cat-file", "-e", value["checkout_merge"]],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False,
    )
    assert missing.returncode != 0


@pytest.mark.parametrize("target", [
    "docs/current/other.md", "docs/SYSTEM_BOUNDARY.md", "reports/current/README.md",
])
def test_ci_observation_exact_block_on_other_or_locked_path_has_no_waiver(tmp_path: Path, target: str):
    root = _fixture_root(tmp_path)
    value = _ci_observation_fixture_value()
    (root / target).write_text(_ci_observation_fixture_text(value), encoding="utf-8")
    assert {value["checkout_merge"], value["tree"]} <= _surface_shas(root)


@pytest.mark.parametrize(("field", "bad"), [
    ("schema", "aaos-ci-checkout-observation/v0"),
    ("source_kind", "durable_source"),
    ("repository", "other/project"),
    ("qualification", "PRODUCT_PASS"),
    ("checkout_merge", "a" * 39),
    ("tree", "g" * 40),
    ("pr_head", None),
    ("parents", ["1" * 40, "2" * 40]),
    ("raw_log_sha256", "a" * 63),
    ("workflow_run_id", True),
    ("job_id", 0),
    ("job_url", "https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/101/job/203"),
])
def test_ci_observation_explicit_invalid_metadata_fails(tmp_path: Path, field: str, bad):
    root = _fixture_root(tmp_path)
    value = _ci_observation_fixture_value()
    value[field] = bad
    (root / _CI_OBSERVATION_SURFACE).write_text(_ci_observation_fixture_text(value), encoding="utf-8")
    with pytest.raises(AssertionError, match="^CI_CHECKOUT_OBSERVATION_INVALID$"):
        _surface_shas(root)


@pytest.mark.parametrize("defect", [
    "missing", "extra", "duplicate", "malformed", "unclosed", "duplicate-job", "escaped-key",
])
def test_ci_observation_invalid_json_shape_is_not_silently_ignored(tmp_path: Path, defect: str):
    root = _fixture_root(tmp_path)
    value = _ci_observation_fixture_value()
    if defect == "missing":
        value.pop("raw_log_sha256")
    if defect == "extra":
        value["installed"] = True
    text = _ci_observation_fixture_text(value)
    if defect == "duplicate":
        text = text.replace('"schema":', '"checkout_merge": "' + _FAKE_FULL_ID + '",\n  "schema":', 1)
    if defect == "malformed":
        text = text.replace('"schema":', '"schema" ', 1)
    if defect == "unclosed":
        text = text.removesuffix("```\n")
    if defect == "duplicate-job":
        text += text
    if defect == "escaped-key":
        text = text.replace('"checkout_merge"', '"checkout\\u005fmerge"')
    (root / _CI_OBSERVATION_SURFACE).write_text(text, encoding="utf-8")
    with pytest.raises(AssertionError, match="^CI_CHECKOUT_OBSERVATION_INVALID$"):
        _surface_shas(root)


def test_ci_observation_marker_or_ordinary_json_never_waives_primary_hash(tmp_path: Path):
    root = _fixture_root(tmp_path)
    text = f'CI observation\n```json\n{{"source": "{_FAKE_FULL_ID}"}}\n```\n'
    (root / _CI_OBSERVATION_SURFACE).write_text(text, encoding="utf-8")
    assert _FAKE_FULL_ID in _surface_shas(root)
