"""Stage a complete backend runtime root with measured bytes and asserted provenance.

The repository already defines how the backend is distributed, and it is not one
Python wheel. `scripts/release/assemble_green_candidate.py` and
`scripts/release/verify_green_candidate.py` fix the runtime layout as sibling
components:

    core/archeaxis-api.exe     the canonical writer
    runtime/python.exe         the interpreter the workers run under
    workers/**                 services/python-workers content
    worker-profile.json        archeaxis.worker-profile/v1 (python, script, staging)
    data/                      workspace, objects and staging

The Tauri desktop bundles this runtime. It can also be tested independently.
This script stages only the backend components, using the same layout, the same
profile schema and the same environment names the desktop supervisor already reads,
so it adds no second architecture.

It never downloads anything: the interpreter and every dependency come from
locations that are already registered and approved on this host, and each one is
recorded by version and content hash in the manifest.
"""

from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import importlib.util
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import zipfile
from datetime import datetime, timezone
from importlib import metadata
from pathlib import Path, PurePosixPath

if "scripts.release.runtime_growth" in sys.modules:
    growth = sys.modules["scripts.release.runtime_growth"]
else:
    _growth_spec = importlib.util.spec_from_file_location("backend_runtime_growth", Path(__file__).with_name("runtime_growth.py"))
    growth = importlib.util.module_from_spec(_growth_spec)
    _growth_spec.loader.exec_module(growth)

_worker_routes_spec = importlib.util.spec_from_file_location(
    "stage_worker_routes", Path(__file__).with_name("worker_routes.py")
)
assert _worker_routes_spec and _worker_routes_spec.loader
worker_routes = importlib.util.module_from_spec(_worker_routes_spec)
_worker_routes_spec.loader.exec_module(worker_routes)

_openmaic_closure_spec = importlib.util.spec_from_file_location(
    "stage_openmaic_closure", Path(__file__).with_name("openmaic_closure.py")
)
assert _openmaic_closure_spec and _openmaic_closure_spec.loader
openmaic_closure = importlib.util.module_from_spec(_openmaic_closure_spec)
_openmaic_closure_spec.loader.exec_module(openmaic_closure)

# The body of the build-time fetcher is not called during staging. Reuse its exact
# model pins and public provenance declarations rather than duplicate them.
_asr_model_spec = importlib.util.spec_from_file_location(
    "stage_pinned_asr_model", Path(__file__).with_name("fetch_asr_model.py")
)
assert _asr_model_spec and _asr_model_spec.loader
pinned_asr_model = importlib.util.module_from_spec(_asr_model_spec)
_asr_model_spec.loader.exec_module(pinned_asr_model)

PROFILE_SCHEMA = "archeaxis.worker-profile/v1"
MANIFEST_SCHEMA = "archeaxis.backend-runtime/v1"
runtime_resources = growth.portable.runtime_resources
LMSTUDIO_DIRECTORY = runtime_resources.LMSTUDIO_DIRECTORY
TEXT_WORKER_RELATIVE = "workers/transport/text_ndjson.py"
SCHEDULER_WORKER_RELATIVE = "workers/learning/worker_schedule.py"
ANKI_DONORS = ("shared/compat/__init__.py", "shared/compat/anki_package.py",
               "shared/compat/import_session.py")
PDF_PROJECTION_DONORS = (
    "app/__init__.py",
    "app/ingestion/__init__.py",
    "app/ingestion/pdf_geometry_contract.py",
    "app/ingestion/pdfium_plumber_adapter.py",
    "app/ingestion/pdf_ocr_projection.py",
)
COURSE_DONORS = ("app/contracts/courseware_v1.py", "app/contracts/general_learning_v1.py",
                "shared/approved_paths.py", "shared/obsidian_projection.py",
                "app/adapters/courseware_lesson.py")
# Pydantic 2 and its locked runtime dependencies. A fresh desktop wheel build
# installs these with uv. A prebuilt interpreter can obtain missing distributions
# from the same explicit --dep-source used by the other packaged workers.
COURSE_DISTRIBUTIONS = ("pydantic", "pydantic-core", "annotated-types",
                        "typing-extensions", "typing-inspection")

MCP_DIRECTORY = "shared/mcp"
MCP_ENTRY = "scripts/mcp/launch_installed_mcp.py"
MCP_FILES = (MCP_ENTRY, "scripts/mcp/archeaxis_mcp_server.py", "shared/mcp_surface.py", "shared/core_client.py")
# This Windows closure was resolved against the retained MCP 1.30.0 installation.
# Keep the version of the actual donor when the developer environment advances.
MCP_DISTRIBUTIONS = {
    "annotated-types": "0.7.0", "anyio": "4.14.2", "attrs": "26.1.0", "certifi": "2026.10.19",
    "cffi": "2.1.0", "click": "8.4.2", "colorama": "0.4.6", "cryptography": "49.0.0",
    "h11": "0.16.0", "httpcore": "1.0.9", "httpx": "0.28.1", "httpx-sse": "0.4.3", "idna": "3.18",
    "jsonschema": "4.26.0", "jsonschema-specifications": "2025.9.1", "mcp": "1.30.0", "pycparser": "3.0",
    "pydantic": "2.13.4", "pydantic-core": "2.46.4", "pydantic-settings": "2.15.0", "pyjwt": "2.13.0",
    "python-dotenv": "1.2.2", "python-multipart": "0.0.32", "pywin32": "312", "referencing": "0.37.0",
    "rpds-py": "2026.6.3", "sse-starlette": "3.4.11", "starlette": "1.3.1", "typing-extensions": "4.16.0",
    "typing-inspection": "0.4.2", "uvicorn": "0.51.0",
}

DOCUMENT_CHECK_SCRIPT = "machine/document_check.py"
DOCUMENT_CHECK_PACKAGES = ("beautifulsoup4", "trafilatura", "litellm")
DOCUMENT_CHECK_PROBE = """import os
os.environ['LITELLM_LOCAL_MODEL_COST_MAP'] = 'True'
from litellm import completion
from bs4 import BeautifulSoup
from trafilatura import extract
text = 'Packaged article text is available for document checking. ' * 8
html = '<html><body><main><article><p>' + text + '</p></article></main></body></html>'
link = BeautifulSoup('<a class="result-link" href="/article">Article</a>', 'html.parser').select_one('a.result-link')
if link is None or link.get('href') != '/article' or 'Packaged article text' not in (extract(html) or ''):
    raise RuntimeError('search-result selector or article extraction failed')
"""

# A directory application loaded by the bundled interpreter. Its namespace and
# private dependencies stay out of the Core worker interpreter's import path.
EXCHANGE_SUPPORT_FILES = (
    "shared/__init__.py",
    "shared/core_client.py",
    "app/adapters/anki_zotero.py",
    "scripts/ingest/appflowy_folder.cjs",
    "scripts/ingest/logseq_outline.py",
    "scripts/ingest/logseq_parser.cjs",
    "scripts/ingest/obsidian_sync.py",
    "shared/json_canvas.py",
    "scripts/ingest/zotero_public.py",
    "scripts/ingest/directory_batch.py",
    "scripts/runtime/dev.py",
    "pyproject.toml",
)
EXCHANGE_DISTRIBUTIONS = ("markdown-it-py", "mdurl", "defusedxml", "pyyaml", "protobuf")

# The detector's four repository-owned inputs are fixed identities, not a
# directory search or a request-selected model. Updating them requires review.
DETECTOR_SOURCE = Path(__file__).resolve().parents[2]
DETECTOR_FILES = {
    "shared/file_detection.py": {"bytes": 7449, "sha256": "9c91f6efa77a2344e5f0c1ce09a63a077f098b0f76a2f949fbba46408df49f7c"},
    "shared/models/magika/model.onnx": {"bytes": 3163428, "sha256": "0c9bf7255c5a68e8e74c878005989b5ea7682c15d46f42fbb0198cfe5eeea38c"},
    "shared/models/magika/config.min.json": {"bytes": 2075, "sha256": "a387462c2421f189c50a79a711f46c7992ab814ef0b5a6c3d8afe74949526251"},
    "shared/models/magika/LICENSE": {"bytes": 11358, "sha256": "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"},
}

# This is a private one-shot protocol, not an ordinary NDJSON worker.  The Core
# must explicitly intercept this capability; the closure is staged only when
# every selected byte matches this finite, reviewed DeepTutor 1.7.1 set.
PRACTICE_CAPABILITY = "deeptutor.practice.import"
# The single-question candidate route is the same private one-shot protocol
# family: Core intercepts this capability and resolves the worker as the
# practice worker's pinned sibling, so it is never a generic NDJSON route.
QUESTION_TURN_CAPABILITY = "deeptutor.question.turn"
# The teaching-feedback route runs the donor's selected teaching rules over a
# caller-declared profile snapshot. It is the same private one-shot family.
TEACHING_FEEDBACK_CAPABILITY = "deeptutor.teaching.feedback"
PRACTICE_DIRECTORY = "workers/deeptutor"
PRACTICE_SCRIPT = f"{PRACTICE_DIRECTORY}/practice_host_worker.py"
QUESTION_TURN_SCRIPT = f"{PRACTICE_DIRECTORY}/question_turn_worker.py"
TEACHING_FEEDBACK_SCRIPT = f"{PRACTICE_DIRECTORY}/teaching_feedback_worker.py"
PRACTICE_FILES = {
    "practice_host_worker.py": {"bytes": 11888, "sha256": "af186a32b2a98c248f28b447edbf9fb27399c1873fa93bd29bcda557a173b6d1"},
    "practice_candidate_document.py": {"bytes": 17679, "sha256": "219e04721d662198b1fa1169c4be8e3acc63be24e3c7595d3e01847d1c2ead17"},
    "candidate_document.py": {"bytes": 23478, "sha256": "96ad414a1d35e842ad42362ea6ba1327ab7dfd8b3bb06d6e5bab39073a25953c"},
    "practice_import.py": {"bytes": 47396, "sha256": "fd8e8bbdf0700b84995f8b83fcd22b40770112e9414d2ea1c29cf65cf364a477"},
    # The formal grading route runs these two files from the same staged practice
    # directory and pins their identity again in Rust. Staging the import worker
    # without them would leave grading fail-closed at 503 in an install.
    "grade_worker.py": {"bytes": 12186, "sha256": "30d0a8e3f88a00186af0162f20953f14070cdc51ef42be4dca0e9948cb787b0e"},
    "upstream/answers.py": {"bytes": 1538, "sha256": "fdfbaee6cd0fa2c0f31de9a792e220e6989434fc1f44359db3e6afc62cd2472f"},
    "upstream/importing.py": {"bytes": 8880, "sha256": "9ee4dd1abfa150fd81c3e3e31e2321761bab05509f6e4a5fca555ede2bbfd260"},
    "LICENSE": {"bytes": 11408, "sha256": "cd2f54e1e5066644023203dcbd956776a9f4ef6eb8b6225afe1ffa2d380fede4"},
    # The question-turn route captures DeepTutor's original single-question prompt
    # and replays the model reply through the same pinned worker. Its own prompt
    # sources are byte-preserved beside it; a missing file is a named unavailable
    # route rather than a second implementation.
    "question_turn_worker.py": {"bytes": 24499, "sha256": "e77a572778a1738195684dcaa672c7e68afc316a8ac7e6312f9ae4eb6f958570"},
    "question_normalizer.py": {"bytes": 15801, "sha256": "dc60e865e27bb9316dce09bf94ec55a0420503acd2aa31c577557693a81a92a3"},
    "upstream/question_pipeline.py": {"bytes": 93738, "sha256": "b0e11748806225b286cff92a2dbf2f5722aa4538c8dc42138fa81def42cc392f"},
    "upstream/question_pipeline.en.yaml": {"bytes": 25482, "sha256": "148ccde0f60f2d96724e1cbaa3db1f4bc676e87ed086bda1dac1bcdc27f2ae89"},
    "upstream/question_pipeline.zh.yaml": {"bytes": 22946, "sha256": "ef14102e36f9c156528336b48112a3e8336269fdea5a3517119c651707a8ae58"},
    "upstream/question_language.py": {"bytes": 4860, "sha256": "7ef192bca1cc8d91c838a4601847a2b40d09becca704e5f74ed65af855f55ce3"},
    # The teaching-feedback route executes only the selected donor teaching
    # rules. Both pinned source modules ship beside it; a missing member makes
    # that route a named unavailable capability, never a second implementation.
    "teaching_feedback_worker.py": {"bytes": 17480, "sha256": "5d6ba09ae79fe8a3847dd79e27b562e214965b6ec36e6c521b03bde74abb8163"},
    "upstream/teaching.py": {"bytes": 8374, "sha256": "79839b2d29c16146ba4ca6eba438941eacdd8cef2920ebca81e8541305013b4b"},
    "upstream/learning_models.py": {"bytes": 31784, "sha256": "97d4cd701700c31aaf421900fa3b403ac1b5fe334e70d884a5159d998c4b8507"},
}
MAX_WORKER_ROUTES_BYTES = 256 * 1024

# OpenMAIC is a separate Node process, never a Python worker route. The staged
# closure is the scene builder plus every adapter Core can resolve as its fixed
# sibling, generated from `openmaic_closure.py` rather than written by hand.
OPENMAIC_DIRECTORY = "workers/openmaic"
# The scene builder's own five files stay hard-coded so a closure edit cannot
# quietly drop them; the rest of the selected closure comes from the generated
# manifest, which is rechecked byte-for-byte like every other staged input.
OPENMAIC_CORE_FILES = {
    "scene-build-worker.mjs": {"bytes": 7315, "sha256": "c4a2dad9c96ebd13aa20827410227d2650cda0dac80e3a3927968d1e024779e9"},
    "vendor/generation-0.3.28/scene-builder.ts": {"bytes": 3082, "sha256": "e550ed528f9a017ea0fa1f9cc4a01f7eb22d541d5ada067967d3434393d1bf0a"},
    "vendor/generation-0.3.28/nanoid.mjs": {"bytes": 389, "sha256": "d5d678dfcecc9a4c0f4dae6555c30b4d0ef41a87b00d4d16d744f31ddae6c16e"},
    "vendor/generation-0.3.28/LICENSE": {"bytes": 1065, "sha256": "ba252563743227138231604c9138dd400faca5a10c3cf206b466e5466c565a19"},
    "vendor/generation-0.3.28/UPSTREAM.md": {"bytes": 1134, "sha256": "83962cee94daba3596fba378867756981c87a8bd7839ced586510643c113d579"},
}
OPENMAIC_FILES = openmaic_closure.load()
for relative, identity in OPENMAIC_CORE_FILES.items():
    if OPENMAIC_FILES.get(relative) != identity:
        raise ValueError(f"OpenMAIC runtime closure dropped a core file: {relative}")
OPENMAIC_NODE_MAX_BYTES = 512 * 1024 * 1024
OPENMAIC_LICENSE_MAX_BYTES = 1_000_000

# The transcript model a candidate ships beside its own interpreter. It sits under `runtime/`
# because that directory is already a declared bundle resource, so the model travels with the
# interpreter instead of needing a second resource mapping, a machine-level model library or a
# download on first use. `worker_transcribe.py` scans exactly this relative location.
ASR_MODEL_ROOT = "runtime/models/asr"
ASR_MODEL_IDENTITY = "aaos-model.json"
ASR_MODEL_REQUIRED = ("model.bin", "config.json")
ASR_MODEL_NAME = re.compile(r"^[a-z0-9][a-z0-9._-]*$")

# Capability -> worker scripts that implement it, in preference order, relative to
# the staged root. Each of these workers advertises the capability itself and
# refuses anything it did not advertise, so the Core can only dispatch a route that
# a real worker serves. Only the first *existing* path is declared: the profile
# states what this runtime actually ships, and a capability with no worker present is
# left out rather than declared and then failing at job time.
# Loaded from services/python-workers/routes.json - the single mapping. See worker_routes.py for
# why the three hand-written copies were removed.
ROUTE_SCRIPTS: dict[str, tuple[str, ...]] = worker_routes.load(prefix="workers/")
PRIVATE_NAMES = set([".git", ".codex", ".dsh", ".zcode", ".hermes", ".openhuman", ".claude", ".agents", ".agent", ".cursor", ".continue", ".aider", ".gemini", ".opencode", ".openhands", ".cline", ".roo", ".kilocode", ".windsurf", ".copilot", ".ssh", ".aws", ".azure", ".gnupg", "agent-private", "private-agent-state", "sessions", "memories", "keychain", "credentials", "auth", "browser-data", ".npmrc", ".pypirc", ".netrc"])


def filesystem_path(path: Path) -> Path:
    """Use extended paths for Windows file I/O only, never in launch contracts."""
    absolute = os.path.abspath(path)
    return Path("\\\\?\\" + absolute) if os.name == "nt" and not absolute.startswith("\\\\") else Path(absolute)


def ordinary_path(path: Path) -> Path:
    raw = str(path)
    return Path(raw[4:] if raw.startswith("\\\\?\\") else raw)


def present_routes(root: Path) -> list[dict[str, str]]:
    """Declare the capability routes this staged tree can actually serve.

    Only a capability whose worker script is present is declared. A route that named
    an absent script would make the Core refuse the whole profile, and a route
    declared without a worker would fail at job time instead of at packaging time.
    """
    declared: list[dict[str, str]] = []
    for capability in sorted(ROUTE_SCRIPTS):
        for relative in ROUTE_SCRIPTS[capability]:
            if filesystem_path(root / relative).is_file():
                declared.append({"capability": capability, "script": relative})
                break
    return declared


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with filesystem_path(path).open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def stage_pdf_projection(root: Path, sources: dict[str, Path], inputs: dict) -> None:
    """Copy just the pinned PDF helpers, with the same checks in a focused stage."""
    if sources and set(sources) != set(PDF_PROJECTION_DONORS):
        raise ValueError("incomplete PDF projection support set")
    for relative, donor in sources.items():
        destination = root / "workers/document/pdf_support" / relative
        if filesystem_path(destination).exists():
            raise ValueError("refusing to overwrite staged PDF projection donor")
        filesystem_path(destination.parent).mkdir(parents=True, exist_ok=True)
        growth.copy2(donor, destination)
        if growth.row(destination) != inputs[growth.plain(donor)] or growth.row(donor) != inputs[growth.plain(donor)]:
            raise ValueError("PDF projection helper bytes differ from the planned donor")


def present_worker_script(workers: Path, capability: str) -> Path | None:
    """Use the same route candidates as the staged profile, against its input tree."""
    for relative in ROUTE_SCRIPTS[capability]:
        parts = PurePosixPath(relative).parts
        if len(parts) < 2 or parts[0] != "workers" or ".." in parts:
            raise ValueError(f"invalid route declaration for {capability}")
        script = Path(*parts[1:])
        if filesystem_path(workers / script).is_file():
            return script
    return None


def detector_source_rows() -> dict[str, dict[str, object]]:
    """Verify exactly the reviewed detector implementation, model, config and licence."""
    rows = {}
    for relative, expected in DETECTOR_FILES.items():
        source = DETECTOR_SOURCE / relative
        try:
            reject_reparse(source)
            observed = growth.row(source)
        except (OSError, ValueError) as error:
            raise ValueError(f"detector donor unavailable: {relative}") from error
        if observed != expected:
            raise ValueError(f"detector donor identity mismatch: {relative}")
        rows[relative] = observed
    return rows


def stage_detector(root: Path, expected: dict[str, dict[str, object]]) -> None:
    """Copy only reviewed, planned inputs; verify both donor and destination."""
    if detector_source_rows() != expected:
        raise ValueError("detector donor changed after planning")
    for relative, identity in expected.items():
        source, target = DETECTOR_SOURCE / relative, root / relative
        filesystem_path(target.parent).mkdir(parents=True, exist_ok=True)
        growth.copy2(source, target)
        if growth.row(source) != identity or growth.row(target) != identity:
            raise ValueError(f"detector copy identity mismatch: {relative}")


def practice_source_rows(repository: Path) -> dict[str, dict[str, object]] | None:
    """Select the optional private provider only when its complete pin matches.

    An absent, unqualified or unreadable optional provider leaves ordinary
    staging available. Once selected in the copy plan, any later change fails
    the staging run instead of silently changing the selected provider.
    """
    source_root = repository / "services/learning-providers/deeptutor"
    rows = {}
    try:
        for relative, expected in PRACTICE_FILES.items():
            observed = growth.row(source_root / relative)
            if observed != expected:
                return None
            rows[relative] = observed
    except (OSError, ValueError):
        return None
    return rows


def practice_routes_payload(source: Path, expected: dict[str, object] | None) -> bytes | None:
    """Prepare the staged routes file from its already-planned exact bytes."""
    if expected is None or expected["bytes"] > MAX_WORKER_ROUTES_BYTES:
        return None
    with filesystem_path(source).open("rb") as stream:
        raw = stream.read(int(expected["bytes"]) + 1)
    if len(raw) != expected["bytes"] or hashlib.sha256(raw).hexdigest() != expected["sha256"]:
        raise ValueError("worker routes changed during practice planning")

    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("duplicate worker routes field")
            result[key] = value
        return result

    try:
        document = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    except (UnicodeError, ValueError):
        return None
    if not isinstance(document, dict) or document.get("schema") != "archeaxis.worker-routes/v1":
        return None
    routes = document.get("routes")
    if not isinstance(routes, dict) or not routes:
        return None
    if PRACTICE_CAPABILITY in routes:
        raise ValueError("private practice route is already present in worker source")
    if QUESTION_TURN_CAPABILITY in routes:
        raise ValueError("private question-turn route is already present in worker source")
    if TEACHING_FEEDBACK_CAPABILITY in routes:
        raise ValueError("private teaching-feedback route is already present in worker source")
    if any(not isinstance(name, str) or not isinstance(scripts, list) or not scripts
           or any(not isinstance(script, str) for script in scripts)
           for name, scripts in routes.items()):
        return None
    routes[PRACTICE_CAPABILITY] = [PRACTICE_SCRIPT.removeprefix("workers/")]
    routes[QUESTION_TURN_CAPABILITY] = [QUESTION_TURN_SCRIPT.removeprefix("workers/")]
    routes[TEACHING_FEEDBACK_CAPABILITY] = [TEACHING_FEEDBACK_SCRIPT.removeprefix("workers/")]
    payload = (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    return payload if len(payload) <= MAX_WORKER_ROUTES_BYTES else None


def stage_practice_provider(root: Path, plan: dict) -> None:
    """Copy the selected private closure and publish its staged route map."""
    repository = plan["repository"]
    if practice_source_rows(repository) != plan["files"]:
        raise ValueError("private practice provider changed after planning")
    source_root = repository / "services/learning-providers/deeptutor"
    target_root = growth.safe(root / PRACTICE_DIRECTORY)
    filesystem_path(target_root).mkdir(parents=True, exist_ok=False)
    for relative, identity in plan["files"].items():
        source = source_root / relative
        target = target_root / relative
        filesystem_path(growth.safe(target.parent)).mkdir(parents=True, exist_ok=True)
        growth.copy2(source, target)
        if growth.row(source) != identity or growth.row(target) != identity:
            raise ValueError(f"private practice provider copy changed: {relative}")

    write_planned_routes(root, plan)
    if practice_source_rows(repository) != plan["files"]:
        raise ValueError("private practice provider changed during staging")


def write_planned_routes(root: Path, plan: dict) -> None:
    routes = growth.safe(root / "workers/routes.json")
    if growth.row(routes) != plan["routes_original"]:
        raise ValueError("staged worker routes changed before route registration")
    payload = plan["routes_payload"]
    with filesystem_path(routes).open("r+b") as stream:
        if stream.write(payload) != len(payload):
            raise OSError("short staged worker routes write")
        stream.truncate()
    if growth.row(routes) != {"bytes": len(payload), "sha256": hashlib.sha256(payload).hexdigest()}:
        raise ValueError("staged worker routes differ from plan")


def verify_openmaic_plan(plan: dict, root: Path | None = None) -> None:
    """Recheck every selected input and, when present, its independent copy."""
    for relative, item in plan["files"].items():
        if growth.row(item["source"]) != item["identity"]:
            raise ValueError(f"OpenMAIC input changed after planning: {relative}")
        if root is not None and growth.row(root / OPENMAIC_DIRECTORY / relative) != item["identity"]:
            raise ValueError(f"OpenMAIC staged input changed: {relative}")


def stage_openmaic_provider(root: Path, plan: dict) -> None:
    """Copy the planned worker closure into a new private provider folder."""
    verify_openmaic_plan(plan)
    target_root = growth.safe(root / OPENMAIC_DIRECTORY)
    filesystem_path(target_root).mkdir(parents=True, exist_ok=False)
    for relative, item in plan["files"].items():
        target = target_root / relative
        filesystem_path(growth.safe(target.parent)).mkdir(parents=True, exist_ok=True)
        growth.copy2(item["source"], target)
        if growth.row(target) != item["identity"] or growth.row(item["source"]) != item["identity"]:
            raise ValueError(f"OpenMAIC input or copy changed: {relative}")
    verify_openmaic_plan(plan, root)


# Approved x64 runtime donors already included in the selected Python runtime.
# The desktop runtime comes from the build interpreter, so a developer donor and the
# CI tool-cache donor carry different-but-official Microsoft VC redist builds. Approval
# is therefore a reviewed set of exact identities per file: an unrecognised byte
# sequence still fails closed and prints the observed identity for review, so accepting
# a new donor stays a release maintenance action rather than discovery at build time.
APP_LOCAL_VC_RUNTIME: dict[str, tuple[dict[str, object], ...]] = {
    "vcruntime140.dll": (
        {"version": "14.44.35211", "bytes": 124544,
         "sha256": "d5e4d9a3e835fa679450145d6a7d94e36573a509317111904d9b3712c30d9066"},
        {"version": "14.42.34438", "bytes": 120400,
         "sha256": "052ad6a20d375957e82aa6a3c441ea548d89be0981516ca7eb306e063d5027f4"},
    ),
    "vcruntime140_1.dll": (
        {"version": "14.44.35211", "bytes": 49792,
         "sha256": "1f2d41c4aa5db0bc33ebf7b66d72943a817d7ce6cbe880502a9403823633093f"},
        {"version": "14.42.34438", "bytes": 49776,
         "sha256": "6a99bc0128e0c7d6cbbf615fcc26909565e17d4ca3451b97f8987f9c6acbc6c8"},
    ),
}

# Public Microsoft Fixed Version package selected for offline desktop packaging.
# This is separate from the Python donor; updating it requires reviewing the
# original CAB, complete extracted inventory, signatures and Microsoft terms.
FIXED_WEBVIEW2 = {
    "version": "156.0.4314.42", "architecture": "x64",
    "cab_sha256": "cb4612ce79a62a0be094301a72f73cf91bb250f5e83dc51886f66a083fc0694f",
    "manifest_sha256": "0c13ae51078ed46fb68008a28cd35c0f65e1f51a8197e42cbc668abfb370c573",
}


def validate_fixed_webview2(source: Path, manifest: Path) -> dict:
    validate_tree(source)
    reject_reparse(manifest)
    info = filesystem_path(manifest).lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or sha256(manifest) != FIXED_WEBVIEW2["manifest_sha256"]:
        raise ValueError("fixed WebView2 manifest identity mismatch")
    data = json.loads(manifest.read_text(encoding="utf-8"))
    if (data.get("schema") != "archeaxis.official-fixed-runtime-files/v1"
            or data.get("version") != FIXED_WEBVIEW2["version"]
            or data.get("architecture") != FIXED_WEBVIEW2["architecture"]):
        raise ValueError("fixed WebView2 package identity mismatch")
    files = {}
    for row in data["files"]:
        name = row["path"]
        parsed = PurePosixPath(name)
        if (not name or "\\" in name or ":" in name or parsed.is_absolute()
                or parsed.as_posix() != name or any(p in {".", ".."} for p in parsed.parts)
                or name.casefold() in {p.casefold() for p in files}):
            raise ValueError("unsafe fixed WebView2 member")
        path = source / name
        reject_reparse(path)
        info = filesystem_path(path).lstat()
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                or info.st_size != row["bytes"] or sha256(path) != row["sha256"]):
            raise ValueError("fixed WebView2 member identity mismatch")
        files[name] = {"bytes": row["bytes"], "sha256": row["sha256"]}
    actual = {ordinary_path(p).relative_to(source).as_posix()
              for p in filesystem_path(source).rglob("*") if p.is_file()}
    # An earlier physical stage stores the pinned inventory beside the payload.
    # Only accept the exact manifest checked above, never an unrelated extra file.
    expected = set(files)
    if manifest == source / "aaos-fixed-runtime-manifest.json":
        expected.add("aaos-fixed-runtime-manifest.json")
    if actual != expected or not {"msedgewebview2.exe", "msedge.dll"}.issubset(files):
        raise ValueError("fixed WebView2 inventory mismatch")
    return files


def stage_fixed_webview2(source: Path, manifest: Path, root: Path) -> dict:
    files = validate_fixed_webview2(source, manifest)
    target = root / "runtime" / "webview2"
    reject_reparse(target)
    if target.exists():
        raise ValueError("refusing fixed WebView2 overwrite")
    target.mkdir()
    for name, row in files.items():
        destination = target / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        growth.copy2(filesystem_path(source / name), filesystem_path(destination))
        if destination.stat().st_size != row["bytes"] or sha256(destination) != row["sha256"]:
            raise ValueError("fixed WebView2 copy identity mismatch")
    growth.copy2(manifest, target / "aaos-fixed-runtime-manifest.json")
    if sha256(target / "aaos-fixed-runtime-manifest.json") != FIXED_WEBVIEW2["manifest_sha256"]:
        raise ValueError("fixed WebView2 copied manifest identity mismatch")
    return {**FIXED_WEBVIEW2, "path": "runtime/webview2", "files": len(files),
            "distribution": "Microsoft Fixed Version; application publisher maintains security updates"}


def validate_app_local_vc_runtime(runtime: Path) -> dict[str, dict[str, object]]:
    """Return the observed identity of each approved donor file, or fail closed."""
    observed: dict[str, dict[str, object]] = {}
    for name, approved in APP_LOCAL_VC_RUNTIME.items():
        donor = runtime / name
        reject_reparse(donor)
        try:
            info = filesystem_path(donor).lstat()
        except FileNotFoundError as error:
            raise ValueError(f"required app-local VC runtime missing: {name}") from error
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError(f"app-local VC runtime is not an independent regular file: {name}")
        identity = {"bytes": info.st_size, "sha256": sha256(donor)}
        match = next((row for row in approved
                      if identity == {"bytes": row["bytes"], "sha256": row["sha256"]}), None)
        if match is None:
            raise ValueError(f"app-local VC runtime identity mismatch: {name} observed {identity}")
        observed[name] = {**identity, "version": match["version"]}
    return observed


APP_LOCAL_CPP_COHORTS = ({
    "vcruntime140.dll": {**APP_LOCAL_VC_RUNTIME["vcruntime140.dll"][0]},
    "vcruntime140_1.dll": {**APP_LOCAL_VC_RUNTIME["vcruntime140_1.dll"][0]},
    "msvcp140.dll": {"version": "14.44.35211", "bytes": 557728,
                     "sha256": "0f885b509a685d2bbfa652fed26b5fb31d88fbdab0a978c641d1c7b8aa460aa9"},
    "msvcp140_1.dll": {"version": "14.44.35211", "bytes": 35952,
                       "sha256": "bfad5aef4c63a669e3c140655cdfdf395b6c979b400a447bd5dcb65ed8826c3d"},
},)


def validate_cpp_runtime(source: Path) -> dict:
    """A complete reviewed x64 cohort; no system/PATH fallback or mixed versions."""
    observed = {}
    for name in APP_LOCAL_CPP_COHORTS[0]:
        path = source / name
        reject_links_along(path)
        try:
            info = filesystem_path(path).lstat()
        except FileNotFoundError as error:
            raise ValueError(f"required app-local C++ runtime missing: {name}") from error
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError(f"app-local C++ runtime is not an independent regular file: {name}")
        observed[name] = {"bytes": info.st_size, "sha256": sha256(path)}
    for cohort in APP_LOCAL_CPP_COHORTS:
        if all(observed[name] == {k: row[k] for k in ("bytes", "sha256")}
               for name, row in cohort.items()):
            return {name: dict(row) for name, row in cohort.items()}
    raise ValueError(f"app-local C++ runtime cohort identity mismatch: {observed}")


def stage_app_local_vc_runtime(runtime: Path, root: Path, vc_runtime: Path | None = None,
                               *, _runtime_in_place: bool = False) -> dict:
    if _runtime_in_place and (runtime != root / "runtime" or vc_runtime is None):
        raise ValueError("in-place VC update requires its final runtime and explicit donor")
    original = validate_app_local_vc_runtime(runtime)
    source = vc_runtime if vc_runtime is not None else runtime
    observed = validate_cpp_runtime(source)
    for donor in (runtime, source):
        if root.absolute() == donor.absolute() or root.absolute().is_relative_to(donor.absolute()):
            raise ValueError("runtime output must be independent of its donor")
    for name in APP_LOCAL_VC_RUNTIME:
        for directory in (root, root / "core"):
            target = directory / name
            reject_links_along(target)
            if filesystem_path(target).exists():
                raise ValueError(f"refusing app-local VC runtime overwrite: {name}")
    target_runtime = root / "runtime"
    reject_links_along(target_runtime)
    filesystem_path(target_runtime).mkdir(exist_ok=True)
    for name, identity in observed.items():
        target = target_runtime / name
        reject_links_along(target)
        if filesystem_path(target).exists():
            info = filesystem_path(target).lstat()
            expected = original.get(name, observed[name])
            if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                    or info.st_size != expected["bytes"] or sha256(target) != expected["sha256"]):
                raise ValueError(f"app-local C++ runtime replacement identity mismatch: {name}")
        growth.copy2(filesystem_path(source / name), filesystem_path(target))
        if filesystem_path(target).stat().st_size != identity["bytes"] or sha256(target) != identity["sha256"]:
            raise ValueError(f"app-local VC runtime copy mismatch: {name}")
    for name in APP_LOCAL_VC_RUNTIME:
        identity = observed[name]
        for directory in (root, root / "core"):
            target = directory / name
            reject_reparse(target)
            if target.exists():
                raise ValueError(f"refusing app-local VC runtime overwrite: {name}")
            growth.copy2(filesystem_path(source / name), filesystem_path(target))
            if filesystem_path(target).stat().st_size != identity["bytes"] or sha256(target) != identity["sha256"]:
                raise ValueError(f"app-local VC runtime copy mismatch: {name}")
    versions = sorted({str(row["version"]) for row in observed.values()})
    expected_runtime = ({name: observed[name] for name in original} if _runtime_in_place else original)
    if validate_app_local_vc_runtime(runtime) != expected_runtime or validate_cpp_runtime(source) != observed:
        raise ValueError("app-local C++ runtime donor changed during staging")
    return {"version": versions[0] if len(versions) == 1 else "+".join(versions),
            "architecture": "x64", "source": "explicit VC runtime" if vc_runtime is not None else "complete selected Python runtime",
            "donor_path": str(source.absolute()), "original_python_members": original,
            "members": {name: {**row, "install_locations": (["runtime/", ".", "core/"]
                       if name in APP_LOCAL_VC_RUNTIME else ["runtime/"])} for name, row in observed.items()},
            "maintenance": "Application publisher must update and redistribute these app-local files."}


def asr_model_licence(name: str, files: dict[str, dict[str, object]]) -> dict:
    """Only the entire pinned file identity admits the official converted-model card.

    Staging can still record an alternative explicitly supplied model. Its name,
    missing members or altered bytes never inherit a known model's asset terms.
    Model identity and release notice/terms completion are separate evidence.
    """
    if name == "faster-whisper-base" and files == pinned_asr_model.FILES:
        return {
            **pinned_asr_model.LICENSE,
            "evidence": "VERIFIED_OFFICIAL_SNAPSHOT_4_OF_4",
        }
    if name.startswith("faster-whisper-"):
        return {
            "code_license": "MIT",
            "asset_license": "UNCONFIRMED",
            "source_url": None,
            "evidence": "PINNED_SNAPSHOT_MISMATCH" if name == "faster-whisper-base" else "UNPINNED_MODEL_NAME",
        }
    return {
        "code_license": "UNCONFIRMED",
        "asset_license": "UNCONFIRMED",
        "source_url": None,
        "evidence": "NOT_READ",
    }


def stage_asr_model(model: Path, root: Path, name: str | None = None,
                    license_override: str | None = None) -> dict:
    """Copy a transcript model into the runtime and record the exact identity shipped.

    The donor is an explicit directory - nothing is downloaded and nothing is searched for.
    Files are copied byte for byte with their SHA-256, a real CTranslate2 layout is required
    (`model.bin` and `config.json`), and a name that could escape the target directory is
    refused. The identity record is written beside the weights so the worker can report which
    model and which licence an installed product is actually running.
    """
    model = Path(os.path.abspath(model))
    reject_reparse(model)
    if not filesystem_path(model).is_dir():
        raise ValueError(f"ASR model donor is not a directory: {model}")
    declared_name = (name or model.name).strip()
    if not ASR_MODEL_NAME.fullmatch(declared_name):
        raise ValueError(f"ASR model name is not a safe directory name: {declared_name!r}")
    for required in ASR_MODEL_REQUIRED:
        if not filesystem_path(model / required).is_file():
            raise ValueError(f"ASR model donor has no {required}: {model}")
    target = root / Path(ASR_MODEL_ROOT) / declared_name
    if filesystem_path(target).exists():
        raise ValueError(f"refusing ASR model overwrite: {target}")
    filesystem_path(target).mkdir(parents=True)
    files: dict[str, dict[str, object]] = {}
    for source in sorted(ordinary_path(path) for path in filesystem_path(model).iterdir()):
        if not filesystem_path(source).is_file():
            # A CTranslate2 directory is flat; a nested tree is a different asset shape and is
            # not copied silently as if it were one.
            continue
        reject_links_along(source)
        destination = target / source.name
        growth.copy2(filesystem_path(source), filesystem_path(destination))
        files[source.name] = {"bytes": filesystem_path(destination).stat().st_size, "sha256": sha256(destination)}
    licence = asr_model_licence(declared_name, files)
    if license_override:
        licence["asset_license"] = license_override
        licence["evidence"] = "ASSERTED_BY_CALLER"
    identity = {
        "schema": "archeaxis.asr-model/v1",
        "name": declared_name,
        "engine": "faster-whisper",
        "required_files": list(ASR_MODEL_REQUIRED),
        "files": files,
        "license": licence,
        "donor_directory": str(model),
        "bundled_location": f"{ASR_MODEL_ROOT}/{declared_name}",
        "note": "copied from an explicit donor; no download and no search was performed",
    }
    filesystem_path(target / ASR_MODEL_IDENTITY).write_text(
        json.dumps(identity, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    return {"status": "BUNDLED", **identity}


def packager_identity() -> str:
    """The commit of the tooling that decided this layout, dirty state included.

    An uncommitted stager or launcher means the artifact used logic no commit
    describes, which is the condition this field exists to expose.
    """
    directory = Path(__file__).resolve().parent
    inputs = [str(directory / name) for name in ("stage_backend_runtime.py", "backend_launcher.py", "fetch_asr_model.py")]
    try:
        commit = subprocess.run(["git", "-C", str(directory), "rev-parse", "HEAD"],
                                capture_output=True, text=True, check=True).stdout.strip()
        dirty = subprocess.run(["git", "-C", str(directory), "status", "--porcelain",
                                "--", *inputs],
                               capture_output=True, text=True, check=True).stdout.strip()
        tracked = subprocess.run(["git", "-C", str(directory), "ls-files", "--error-unmatch",
                                  "--", *inputs], capture_output=True, text=True, check=False)
    except (OSError, subprocess.CalledProcessError):
        return ""
    return f"{commit}+dirty" if dirty or tracked.returncode else commit


def reject_reparse(path: Path) -> None:
    """A staged runtime must not follow a link out of its own tree."""
    raw = str(path).replace("\\", "/").lower()
    if raw.startswith(("e:", "//")) or ".." in raw.split("/"):
        raise ValueError("unsafe staging path")
    path = Path(os.path.abspath(path))
    full = str(path).replace("\\", "/").lower()
    if full.startswith(("e:", "//")) or any(part in PRIVATE_NAMES or part.startswith(".env") for part in full.split("/")) or "/.project-local/agents/" in full:
        raise ValueError("protected staging path")
    for part in (*reversed(path.parents), path):
        try:
            info = filesystem_path(part).lstat()
        except (FileNotFoundError, NotADirectoryError):
            continue
        if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
            raise ValueError("linked staging path rejected")


def validate_tree(source: Path) -> None:
    reject_reparse(source)
    if filesystem_path(source).is_dir():
        for entry in filesystem_path(source).iterdir():
            validate_tree(ordinary_path(entry))


def validate_runtime_tree(source: Path) -> None:
    """Allow recorded upstream package files, while rejecting private extras/links.

    Runtime roots and stdlib still face the full path rule. Only paths listed in
    an installed distribution's RECORD (and their parent directories) bypass
    package-internal name checks, as copy_distribution already does.
    """
    reject_reparse(source)
    source = Path(os.path.abspath(source))
    packages = source / "Lib" / "site-packages"
    allowed: set[Path] = set()
    if filesystem_path(packages).is_dir():
        reject_reparse(packages)
        reject_nested_links(packages)
        for native_info in filesystem_path(packages).glob("*.dist-info"):
            info = ordinary_path(native_info)
            reject_reparse(info)
            record = info / "RECORD"
            if not filesystem_path(record).is_file():
                continue
            for row in csv.reader(filesystem_path(record).read_text(encoding="utf-8").splitlines()):
                if not row or not row[0]:
                    continue
                relative = Path(row[0])
                if not relative.parts:
                    continue
                if relative.is_absolute() or relative.drive or ".." in relative.parts:
                    continue  # Scripts outside site-packages keep the full rule.
                member = packages / relative
                # A top-level private name never becomes an approved donor.
                reject_reparse(packages / relative.parts[0])
                allowed.add(member)
                allowed.update(parent for parent in member.parents if parent.is_relative_to(packages))

    def visit(path: Path) -> None:
        if path in allowed:
            reject_links_along(path)
        else:
            reject_reparse(path)
        if filesystem_path(path).is_dir():
            for entry in filesystem_path(path).iterdir():
                visit(ordinary_path(entry))

    visit(source)


def reject_nested_links(member: Path) -> None:
    """Reject links anywhere inside a distribution, without re-judging its module names.

    A distribution's own tree is upstream code. Names inside it that collide with the
    protected set - fastapi ships a directory called `.agents`, litellm ships `auth`
    directories - are modules of that package, not agent state or credentials. The
    protected-name rule still applies to the entry itself and to every path above it,
    which is where private state would actually sit; inside a distribution only the
    link rule is meaningful, because a link is what could leave the staged tree.
    """
    for dirpath, dirnames, filenames in os.walk(filesystem_path(member)):
        for entry in (*dirnames, *filenames):
            full = Path(dirpath) / entry
            try:
                info = full.lstat()
            except OSError:
                continue
            if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
                raise ValueError("linked staging path rejected")


def reject_links_along(path: Path) -> None:
    """Reject a link on any component of an absolute path, without judging its names.

    This is the link half of the path rule, which stays meaningful for upstream files;
    the name half is only meaningful at a root location. Judging a package's internals by
    name re-rejects modules that legitimately share a protected name.
    """
    resolved = Path(os.path.abspath(path))
    for part in (*reversed(resolved.parents), resolved):
        try:
            info = filesystem_path(part).lstat()
        except (FileNotFoundError, NotADirectoryError):
            continue
        if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400:
            raise ValueError("linked staging path rejected")


def copy_distribution_tree(source: Path, target: Path) -> None:
    """Copy one distribution directory, checking links but not its module names.

    Its entry has already faced the full rule, so re-judging every nested name here
    would only re-reject upstream modules that happen to share a protected name.
    """
    reject_nested_links(source)
    growth.copytree(filesystem_path(source), filesystem_path(target), dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo"))


def copy_tree(source: Path, target: Path) -> None:
    validate_tree(source)
    validate_tree(target)
    growth.copytree(filesystem_path(source), filesystem_path(target), dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo"))


def canonical_distribution_name(name: str) -> str:
    """The normalisation the packaging tooling itself uses for comparison.

    Runs of dashes, underscores and dots are equivalent, and case is ignored. Without
    this, a distribution declared as `typing-extensions` and installed as
    `typing_extensions` would not be recognised as the same thing.
    """
    return re.sub(r"[-_.]+", "-", name).lower()


def distribution_files(name: str, site_packages: Path) -> list[Path] | None:
    """The files a distribution actually installed, from its own RECORD.

    A distribution's name is not the name of the module or directory it installs, and
    guessing from the name - as matching a directory called after it does - both misses
    single-module distributions and drags in entries that only look similar. The RECORD
    the installer wrote is the authoritative statement of what belongs to it, so the
    declared name is resolved through the distribution metadata instead.

    Returns None when no matching distribution is installed, and None when it is
    installed but recorded no RECORD, so the caller can fall back deliberately.
    """
    wanted = canonical_distribution_name(name)
    for dist_info in sorted(site_packages.glob("*.dist-info")):
        metadata = dist_info / "METADATA"
        if not metadata.is_file():
            continue
        declared = None
        for line in metadata.read_text(encoding="utf-8", errors="replace").splitlines():
            if line.startswith("Name:"):
                declared = line.split(":", 1)[1].strip()
                break
        if declared is None or canonical_distribution_name(declared) != wanted:
            continue
        record = dist_info / "RECORD"
        if not record.is_file():
            return None
        installed = []
        for line in record.read_text(encoding="utf-8", errors="replace").splitlines():
            relative = line.split(",", 1)[0].strip()
            if relative:
                installed.append(site_packages / relative.replace("/", os.sep))
        return installed
    return None


def reader_dependency_additions(workers: Path, runtime: Path, source: Path | None,
                                dependencies: list[str]) -> list[str]:
    """Bind native document readers to the interpreter that will execute them."""
    installed = runtime / "Lib/site-packages"
    selected = {canonical_distribution_name(name) for name in dependencies}
    missing = []
    reader_dependencies = [("document/worker_light_formats.py", "striprtf")]
    reader_dependencies.extend(
        (script.removeprefix("workers/"), "xlrd") for script in ROUTE_SCRIPTS["office.structure"]
    )
    for worker, dependency in reader_dependencies:
        if ((workers / worker).is_file() and dependency not in selected
                and distribution_files(dependency, installed) is None):
            if source is None or distribution_files(dependency, source) is None:
                raise ValueError(f"{worker} needs {dependency} in the bundled runtime or --dep-source")
            missing.append(dependency)
            selected.add(dependency)
    return missing


def copy_distribution(name: str, site_packages: Path, target_site_packages: Path) -> dict:
    """Copy one installed distribution byte for byte.

    A distribution is not always a package directory: `typing_extensions` installs a
    single `typing_extensions.py` module, and matching only on directory names copied
    its dist-info while silently leaving the module behind - which surfaced later as
    `ModuleNotFoundError` from the worker instead of here.
    """
    wanted = name.replace("-", "_").replace("_", "").lower()

    def key(entry_name: str) -> str:
        stem = entry_name.split("-")[0]
        if stem.endswith((".py", ".pyi")):
            stem = stem.rsplit(".", 1)[0]
        return stem.replace("_", "").lower()

    reject_reparse(site_packages)
    # The RECORD is authoritative, so prefer it over matching names. A distribution's name
    # is not the name it imports as - pymupdf installs `fitz`, and copying only entries
    # named after the distribution leaves that behind, which surfaces later as a
    # ModuleNotFoundError from the worker rather than here.
    recorded = distribution_files(name, site_packages)
    if recorded is not None:
        resolved_root = site_packages.resolve()
        chosen: list[tuple[Path, Path]] = []
        for path in recorded:
            try:
                resolved = path.resolve()
            except OSError:
                continue
            # A recorded path may sit outside the package root, and a `..` in one must
            # not be followed out of the tree. Only files inside it are staged; console
            # scripts are not importable modules and do not belong in a package directory.
            if not resolved.is_relative_to(resolved_root) or not resolved.is_file():
                continue
            chosen.append((resolved, resolved.relative_to(resolved_root)))
        if not chosen:
            raise ValueError(f"dependency {name} records no files inside {site_packages}")
        target_site_packages.mkdir(parents=True, exist_ok=True)
        reject_reparse(target_site_packages)
        staged_files: list[str] = []
        for source, relative in chosen:
            reject_links_along(source)
            destination = target_site_packages / relative
            reject_links_along(destination)
            destination.parent.mkdir(parents=True, exist_ok=True)
            growth.copy2(source, destination)
            staged_files.append(relative.as_posix())
        return {"name": name, "members": sorted(staged_files)}
    members = [entry for entry in sorted(site_packages.iterdir()) if key(entry.name) == wanted]
    if not members:
        raise ValueError(f"dependency not present in {site_packages}: {name}")
    for member in members:
        # The entry itself still faces the full rule, so a distribution named after a
        # protected path is refused. Inside it, only links are rejected: its own module
        # names are upstream code and are not re-judged.
        reject_reparse(member)
        reject_nested_links(member)
    reject_reparse(target_site_packages)
    has_module = any(entry.is_file() or (entry.is_dir() and not entry.name.endswith(".dist-info"))
                     for entry in members)
    if not has_module:
        raise ValueError(f"dependency {name} has metadata but no importable member in "
                         f"{site_packages}")
    target_site_packages.mkdir(parents=True, exist_ok=True)
    copied: list[str] = []
    for member in members:
        destination = target_site_packages / member.name
        reject_reparse(destination)
        if member.is_dir():
            copy_distribution_tree(member, destination)
        else:
            growth.copy2(member, destination)
        copied.append(member.name)
    # The RECORD the installer wrote is the authoritative statement of what belongs to a
    # distribution, and matching by name is only a guess at it. Cross-check the two, so a
    # distribution that installs a module outside the directory named after it is reported
    # here rather than surfacing later as a ModuleNotFoundError from the worker.
    recorded = distribution_files(name, site_packages)
    if recorded is not None:
        # A RECORD may name files outside the package root - fastapi records a console
        # script under the environment's Scripts directory. Those are not importable
        # modules, must not be staged into a package directory, and resolving them is how
        # a `..` in a recorded path would otherwise be followed out of the tree.
        resolved_root = site_packages.resolve()
        expected: set[str] = set()
        for path in recorded:
            try:
                resolved = path.resolve()
            except OSError:
                continue
            if not resolved.is_relative_to(resolved_root):
                continue
            expected.add(resolved.relative_to(resolved_root).as_posix())
        staged: set[str] = set()
        for member in members:
            if member.is_dir():
                for entry in member.rglob("*"):
                    if entry.is_file() and "__pycache__" not in entry.parts:
                        staged.add(entry.relative_to(site_packages).as_posix())
            else:
                staged.add(member.relative_to(site_packages).as_posix())
        missing = sorted(
            [
                recorded_name
                for recorded_name in expected
                if recorded_name not in staged
                and not recorded_name.endswith((".pyc", ".pyo"))
            ]
        )
        if missing:
            raise ValueError(
                f"dependency {name} records files that were not staged: {missing[:5]}"
            )
    return {"name": name, "members": sorted(copied)}


def exchange_sources(repository: Path) -> dict[str, Path]:
    """Use the launcher's registry without importing or scanning the donor checkout."""
    ingest = repository / "scripts/ingest"
    registry = ingest / "exchange_formats.json"
    formats = json.loads(registry.read_text(encoding="utf-8"), object_pairs_hook=_exchange_registry)
    if not isinstance(formats, dict) or not formats:
        raise ValueError("expected a nonempty knowledge exchange registry")
    sources = {"__main__.py": ingest / "packaged_exchange.py", registry.name: registry}
    sources.update({name: repository / name for name in EXCHANGE_SUPPORT_FILES})
    for module in formats.values():
        sources[f"scripts/ingest/{module}.py"] = ingest / f"{module}.py"
    return sources


def _exchange_registry(pairs):
    formats = {}
    for key, module in pairs:
        if key in formats or not re.fullmatch(r"[a-z][a-z0-9-]*", key):
            raise ValueError(f"invalid or duplicate exchange format: {key}")
        if not isinstance(module, str) or not re.fullmatch(r"[a-z][a-z0-9_]*", module):
            raise ValueError(f"invalid exchange module for {key}")
        formats[key] = module
    return formats


def exchange_dependencies(runtime: Path, runtime_additions) -> list[str]:
    site = runtime / "Lib/site-packages"
    selected = {canonical_distribution_name(name) for name in runtime_additions}
    return [name for name in EXCHANGE_DISTRIBUTIONS
            if name not in selected and distribution_files(name, site) is None]


def locked_document_check_packages(repository: Path, runtime: Path) -> dict[str, str]:
    """Let the build's uv resolve extras and Windows markers from the existing lock."""
    python_version = subprocess.check_output(
        [str(runtime / "python.exe"), "-I", "-B", "-c", "import platform; print(platform.python_version())"],
        text=True, timeout=30,
    ).strip()
    command = ["uv", "tree", "--frozen", "--offline", "--no-python-downloads", "--no-default-groups",
               "--python-platform", "x86_64-pc-windows-msvc", "--python-version", python_version,
               "--format", "json"]
    for name in DOCUMENT_CHECK_PACKAGES:
        command.extend(("--package", name))
    graph = json.loads(subprocess.check_output(command, cwd=repository, timeout=60))
    locked = {node["name"]: node["version"] for node in graph["resolution"].values() if node["kind"] == "package"}
    if not set(DOCUMENT_CHECK_PACKAGES).issubset(locked):
        raise ValueError("project lock does not include the document check dependencies")
    return locked


def document_check_additions(locked: dict[str, str], runtime: Path, source: Path | None, selected) -> list[str]:
    """Reuse matching bundled packages and copy missing ones from the chosen donor."""
    def versions(site):
        found = {}
        if site is not None:
            for dist in metadata.distributions(path=[str(site)]):
                name = canonical_distribution_name(dist.metadata.get("Name", ""))
                if name in locked:
                    found.setdefault(name, set()).add(dist.version)
        return found

    installed = versions(runtime / "Lib/site-packages")
    donors = versions(source)
    selected = {canonical_distribution_name(name) for name in selected}
    additions = []
    for name, version in locked.items():
        if name in installed and installed[name] != {version}:
            raise ValueError(f"document check needs a clean runtime or one with {name}=={version}; "
                             f"found {sorted(installed[name])}")
        if name in selected or name not in installed:
            if donors.get(name) != {version} or distribution_files(name, source) is None:
                raise ValueError(f"document check needs {name}=={version} with a RECORD in --dep-source")
            if name not in selected:
                additions.append(name)
    return additions


def stage_exchange_client(root: Path, sources: dict[str, Path], dependencies: list[str], dep_source: Path | None):
    target = root / "shared/exchange"
    filesystem_path(target).mkdir(parents=True)
    for name, source in sources.items():
        member = target / name
        filesystem_path(member.parent).mkdir(parents=True, exist_ok=True)
        growth.copy2(source, member)
    if dependencies and dep_source is None:
        raise ValueError("knowledge exchange needs a source for missing Python distributions")
    return [copy_distribution(name, dep_source, target) for name in dependencies]


def plan_installed_mcp(repository: Path, runtime: Path, dep_source: Path | None) -> dict:
    """Pin project sources and missing Windows distribution members for an opt-in MCP installation."""
    def distributions(site):
        found = {}
        if site is None:
            return found
        reject_reparse(site)
        for dist in metadata.distributions(path=[str(site)]):
            name = canonical_distribution_name(dist.name)
            if name in MCP_DISTRIBUTIONS:
                if name in found:
                    raise ValueError(f"MCP runtime has duplicate distributions for {name}")
                found[name] = dist
        return found

    installed = distributions(runtime / "Lib/site-packages")
    donors = distributions(dep_source)
    files = {}
    additions = {}

    def add(member, source, record=None):
        if member.casefold() in reserved:
            raise ValueError(f"MCP installation collides with an existing runtime member: {member}")
        identity = growth.row(source)
        if record is not None:
            digest = base64.urlsafe_b64encode(bytes.fromhex(identity["sha256"])).decode().rstrip("=")
            if ((record.hash and (record.hash.mode, record.hash.value) != ("sha256", digest))
                    or (record.size is not None and record.size != identity["bytes"])):
                raise ValueError(f"MCP dependency member does not match its RECORD: {member}")
        reserved.add(member.casefold())
        files[member] = (source, identity)

    reserved = set()
    site = runtime / "Lib/site-packages"
    for name, version in MCP_DISTRIBUTIONS.items():
        dist = installed.get(name) or donors.get(name)
        if dist is None or dist.version != version or dist.files is None:
            raise ValueError(f"MCP requires {name}=={version} with RECORD in the runtime or explicit --dep-source")
        if name in installed:
            continue
        additions[name] = version
        for relative in dist.files:
            if (relative.is_absolute() or ".." in relative.parts or "__pycache__" in relative.parts
                    or relative.suffix in {".pyc", ".pyo"}):
                continue
            source = dist.locate_file(relative)
            reject_links_along(source)
            if not source.is_file() or (site / relative).exists():
                raise ValueError(f"MCP dependency member is missing or already exists: {relative}")
            add(f"runtime/Lib/site-packages/{relative.as_posix()}", source, relative)
    for relative in MCP_FILES:
        source = repository / relative
        reject_reparse(source)
        add(f"{MCP_DIRECTORY}/{relative}", source)
    return {"files": files, "additions": additions, "distributions": dict(MCP_DISTRIBUTIONS)}


def stage_installed_mcp(root: Path, plan: dict) -> dict:
    """Copy the planned additions into a new runtime or an empty update overlay."""
    staged = {}
    for name, (source, expected) in sorted(plan["files"].items()):
        destination = root / name
        reject_links_along(destination)
        if destination.exists():
            raise ValueError(f"MCP staging would replace an existing member: {name}")
        filesystem_path(destination.parent).mkdir(parents=True, exist_ok=True)
        growth.copy2(source, destination, identity=expected)
        staged[name] = expected
    return {"status": "INCLUDED", "entrypoint": f"{MCP_DIRECTORY}/{MCP_ENTRY}", "transport": "stdio",
            "sdk_version": plan["distributions"]["mcp"], "distributions": plan["distributions"],
            "added_distributions": plan["additions"], "files": staged}


def write_launcher(root: Path) -> Path:
    """The formal entry point: it resolves everything from the runtime root.

    It does not export ARCHEAXIS_PYTHON; the Core reads the interpreter out of
    worker-profile.json. A developer shell's stale variables are removed by
    start-backend.py so a broken runtime cannot be masked by the environment.
    """
    launcher = root / "start-backend.cmd"
    launcher.write_text(
        "@echo off\r\n"
        "rem Formal backend launcher for a staged runtime. Everything it needs is\r\n"
        "rem resolved from this directory; no checkout, virtualenv or manual\r\n"
        "rem interpreter configuration is involved.\r\n"
        "setlocal\r\n"
        "set PYTHONPATH=\r\n"
        "set PYTHONHOME=\r\n"
        "set PYTHONNOUSERSITE=1\r\n"
        "rem cmd.exe answers 9009 for a missing program, which names nothing. Check the\r\n"
        "rem interpreter here so a broken runtime says which component is missing.\r\n"
        'if not exist \"%~dp0runtime\\python.exe\" (\r\n'
        "  echo {\"ok\": false, \"failure\": \"runtime interpreter is missing: %~dp0runtime\\python.exe\"}\r\n"
        "  exit /b 2\r\n"
        ")\r\n"
        'if not exist \"%~dp0start-backend.py\" (\r\n'
        "  echo {\"ok\": false, \"failure\": \"launcher script is missing: %~dp0start-backend.py\"}\r\n"
        "  exit /b 2\r\n"
        ")\r\n"
        'if "%~1"=="exchange" goto exchange\r\n'
        '"%~dp0runtime\\python.exe" "%~dp0start-backend.py" %*\r\n'
        "exit /b %ERRORLEVEL%\r\n"
        ":exchange\r\n"
        'if not exist "%~dp0shared\\exchange\\__main__.py" (\r\n'
        "  echo Knowledge exchange is missing from this backend package. 1>&2\r\n"
        "  exit /b 2\r\n"
        ")\r\n"
        '"%~dp0runtime\\python.exe" -I -B -X utf8 "%~dp0shared\\exchange" %*\r\n'
        "exit /b %ERRORLEVEL%\r\n",
        encoding="utf-8", newline="\r\n")
    return launcher


def stage_capability_manifest(root: Path, external_root: Path | None) -> dict:
    """Carry declared tools with the workers resource; pin only declared OCR paths.

    No directory search or external bytes are copied. A local candidate may record
    its explicitly selected shared root; portable CI candidates keep declarations.
    """
    source = Path(__file__).resolve().parents[2] / "config/environment/capability-requirements.yaml"
    reject_reparse(source)
    text = source.read_text(encoding="utf-8")
    measured = {}
    if external_root is not None:
        external_root = Path(os.path.abspath(external_root))
        reject_reparse(external_root)
        if not external_root.is_dir():
            raise ValueError("declared external tool root does not exist")
        for name, relative in {
            "tesseract": "10-toolchains/scoop/apps/tesseract/current/tesseract.exe",
            "tesseract-languages": "10-toolchains/scoop/apps/tesseract-languages/current",
        }.items():
            declared = external_root / relative
            if not declared.exists():
                measured[name] = {"status": "MISSING", "declared_path": relative}
                continue
            resolved = declared.resolve()
            try:
                pinned = resolved.relative_to(external_root).as_posix()
            except ValueError as error:
                raise ValueError("declared OCR path resolves outside selected external root") from error
            text = text.replace('"' + relative + '"', '"' + pinned + '"')
            entry = {"status": "PATH_RESOLVED_NOT_RUNTIME_VERIFIED", "path": str(resolved),
                     "relative_path": pinned}
            witness = resolved if resolved.is_file() else resolved / "eng.traineddata"
            if witness.is_file():
                entry["witness_sha256"] = sha256(witness)
            measured[name] = entry
        text += "\nartifact_external_root: " + json.dumps(str(external_root)) + "\n"
    target = root / "workers/capability-requirements.yaml"
    filesystem_path(target).write_text(text, encoding="utf-8", newline="\n")
    return {"source_sha256": sha256(source), "artifact_path": "workers/capability-requirements.yaml",
            "artifact_sha256": sha256(target), "external_root": str(external_root) if external_root else None,
            "ocr_paths": measured}


def prepared_runtime_snapshot(runtime: Path) -> dict:
    """Measured in-memory input map; the existing final manifest remains authoritative."""
    validate_runtime_tree(runtime)
    files = {}
    def fail(error):
        raise error
    for directory, dirs, names in os.walk(filesystem_path(runtime), followlinks=False, onerror=fail):
        for name in dirs:
            reject_links_along(ordinary_path(Path(directory) / name))
        for name in names:
            path = ordinary_path(Path(directory) / name)
            reject_links_along(path)
            info = filesystem_path(path).lstat()
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                raise ValueError("prepared runtime requires independent regular files")
            files[path.relative_to(runtime).as_posix()] = {"bytes": info.st_size, "sha256": sha256(path)}
    if not files:
        raise ValueError("prepared runtime is empty")
    return files


def _same_live_producer(dev, paths, before: bytes, after: bytes, current: dict) -> bool:
    """Only dev.heartbeat's two synchronized UTC timestamps may advance.

    Pin the original bytes, including field order and whitespace. Re-render the
    original with exactly the producer's two timestamp edits and require byte
    equality, an active registered lease and a live holder at the point of use.
    """
    if before == after:
        return True

    def encoded(value):
        return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")

    original = json.loads(before)
    if not isinstance(original, dict) or encoded(original) != before:
        return False
    try:
        pid = original["pid"]
        lease = original["lease"]
        old = original["heartbeat"]["at"]
        stamp = current["heartbeat"]["at"]
        start = datetime.fromisoformat(old)
        end = datetime.fromisoformat(stamp)
        if (type(pid) is not int or pid <= 0 or original["status"] != "active"
                or original["heartbeat"]["pid"] != pid or lease["holder_pid"] != pid
                or lease["state"] != "active" or lease["heartbeat_at"] != old
                or not isinstance(lease["id"], str) or not lease["id"]
                or start.tzinfo != timezone.utc or end.tzinfo != timezone.utc
                or start.isoformat() != old or end.isoformat() != stamp
                or not start < end <= datetime.now(timezone.utc)):
            return False
    except (KeyError, TypeError, ValueError):
        return False
    original["heartbeat"]["at"] = lease["heartbeat_at"] = stamp
    if encoded(original) != after:
        return False
    if "ci_runtime_job" in current:
        dev.validate_active_ci_runtime(paths, current)
    entry = dev.read_ledger(paths)["runs"].get(dev.run_key(paths))
    return (isinstance(entry, dict) and entry.get("lease_id") == lease["id"]
            and entry.get("lease_state") == "active" and entry.get("automatic_deletion") is False
            and all(entry.get(key) == current.get(key) for key in (
                "pid", "status", "run_id", "worktree_root", "source_owner", "storage_owner",
                "source_commit", "source_tree", "source_patch_sha256"))
            and dev.process_state(pid) == "alive")


def prepared_context(root: Path, runtime: Path, environment: dict, *, previous=None) -> tuple:
    """Only the current producer's fresh output; never an existing runtime adoption."""
    if not isinstance(environment, dict):
        raise ValueError("prepared runtime requires its canonical build environment")
    repository = Path(environment.get("ARCHEAXIS_WORKTREE_ROOT", ""))
    if not repository.is_absolute():
        raise ValueError("prepared runtime has no canonical worktree")
    spec = importlib.util.spec_from_file_location("prepared_runtime_paths",
        Path(__file__).resolve().parents[1] / "runtime/dev.py")
    paths_module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(paths_module)
    run = Path(environment.get("ARCHEAXIS_RUN_ROOT", ""))
    paths = paths_module.layout(repository, run.name)
    if run != paths["run"] or (os.environ.get("ARCHEAXIS_RUN_ROOT") and
            os.environ["ARCHEAXIS_RUN_ROOT"] != str(run)):
        raise ValueError("prepared runtime has a foreign run")
    inherited_worktree = os.environ.get("ARCHEAXIS_WORKTREE_ROOT")
    if inherited_worktree and inherited_worktree != str(repository):
        raise ValueError("prepared runtime has a foreign worktree")
    meta_path = paths_module.safe_path(run / "run-metadata.json")
    info = meta_path.stat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError("prepared runtime owner must be an independent regular file")
    raw = meta_path.read_bytes()
    metadata = json.loads(raw.decode("utf-8"))
    if not isinstance(metadata, dict):
        raise ValueError("invalid prepared runtime owner")
    if previous is not None and (previous[0] != meta_path or not _same_live_producer(
            paths_module, paths, previous[1], raw, metadata)):
        raise ValueError("prepared runtime canonical owner changed")
    if (metadata.get("schema") != "aaos.run-retention/v1"
            or metadata.get("owner") != "ArcheAxis-Knowledge-OS"
            or metadata.get("worktree_root") != str(repository)
            or metadata.get("run_id") != run.name
            or metadata.get("source_commit") != environment.get("ARCHEAXIS_SOURCE_COMMIT")
            or metadata.get("source_patch_sha256") != environment.get("ARCHEAXIS_SOURCE_PATCH_SHA256")):
        raise ValueError("prepared runtime canonical ownership/source differs")
    paths_module.safe_path(root)
    if (root != paths["dev"] / "rt" and not root.is_relative_to(paths["artifacts"])):
        raise ValueError("prepared runtime output is outside its caller artifacts or formal rt")
    if root == paths["artifacts"] or runtime != root / "runtime":
        raise ValueError("prepared runtime output layout differs")
    return meta_path, raw


def expected_model_members(model: Path, name: str | None) -> dict:
    """Exact flat explicit donor files, pinned before the existing ASR copy."""
    declared = (name or model.name).strip()
    if not ASR_MODEL_NAME.fullmatch(declared):
        raise ValueError("unsafe prepared ASR model name")
    rows = {}
    for source in sorted(ordinary_path(path) for path in filesystem_path(model).iterdir()):
        reject_reparse(source)
        if filesystem_path(source).is_file():
            info = filesystem_path(source).lstat()
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                raise ValueError("prepared ASR donor requires independent regular files")
            rows[source.name] = {"bytes": info.st_size, "sha256": sha256(source)}
    return rows


def lmstudio_sdk_plan(donor: Path) -> dict:
    """Validate the offline npm installation against the published tarball members."""
    donor = growth.safe(donor)
    modules = donor / "node_modules"
    validate_tree(modules)
    config = Path(__file__).resolve().parents[2] / "config/model-profiles/lm-studio-sdk"
    lock = json.loads((config / "package-lock.json").read_bytes())["packages"]
    files = {}
    for package, locked in lock.items():
        if not package:
            continue
        info = json.loads(filesystem_path(donor / package / "package.json").read_bytes())
        if info["name"] != package.removeprefix("node_modules/") or info["version"] != locked["version"]:
            raise ValueError(f"LM Studio SDK dependency version mismatch: {package}")
    for path in filesystem_path(modules).rglob("*"):
        if not path.is_file():
            continue
        source = ordinary_path(path)
        name = source.relative_to(donor).as_posix()
        if name != "node_modules/.package-lock.json":  # npm's machine-generated inventory
            files[name] = (source, growth.row(source))
    rows = {name: row for name, (_, row) in files.items()}
    if runtime_resources.npm_tree_digest(rows) != runtime_resources.LMSTUDIO_NPM_TREE:
        raise ValueError("LM Studio SDK files differ from the locked npm tarballs")
    for name in ("package.json", "package-lock.json"):
        files[name] = (config / name, growth.row(config / name))
    return files


def stage_lmstudio_sdk(root: Path, files: dict) -> None:
    target = root / LMSTUDIO_DIRECTORY
    filesystem_path(target).mkdir(parents=True, exist_ok=False)
    for name, (source, expected) in files.items():
        destination = target / name
        filesystem_path(destination.parent).mkdir(parents=True, exist_ok=True)
        growth.copy2(source, destination, identity=expected)


SEMANTIC_CLASSIFIER_DIRECTORY = "runtime/semantic-classifier"
SEMANTIC_CLASSIFIER_SCHEMA = "archeaxis.semantic-classifier-runtime/v1"
SEMANTIC_CLASSIFIER_NOTICE = "LICENSE-llama.cpp"


def semantic_classifier_plan(repository: Path, archive: Path, model: Path, notice: Path) -> dict:
    """Authorize only the explicit, pinned Windows classifier closure and read-only model."""
    lock_path = repository / "config/model-profiles/semantic-classifier-win-x64.lock.json"
    locked = json.loads(lock_path.read_bytes())
    if (locked["release"] != "b12948" or len(locked["files"]) != 31
            or not all(re.fullmatch(r"[A-Za-z0-9._-]+", name) and name not in (".", "..")
                       for name in locked["files"])
            or not {"llama-server.exe", "LICENSE-LLVM-OpenMP"} <= locked["files"].keys()):
        raise ValueError("semantic classifier lock is not the expected Windows closure")
    if not all(path.is_absolute() for path in (archive, model, notice)) or model.suffix.lower() != ".gguf":
        raise ValueError("semantic classifier requires explicit absolute local archive, GGUF, and notice paths")
    for path in (archive, model, notice):
        reject_links_along(path)
    archive, model, notice = (growth.plain(path) for path in (archive, model, notice))
    observed = {path: growth.row(path) for path in (archive, model, notice)}
    if (observed[archive]["sha256"] != locked["archive_sha256"] or observed[model] != locked["model"]
            or observed[notice] != locked["license"]):
        raise ValueError("semantic classifier supplied bytes do not match the release, model, or license pin")
    with zipfile.ZipFile(filesystem_path(archive)) as bundle:
        info = bundle.infolist()
        selected = [entry for entry in info if entry.filename in locked["files"]]
        if (len(selected) != len(locked["files"]) or len({entry.filename for entry in selected}) != len(selected)
                or any(entry.is_dir() or entry.file_size != locked["files"][entry.filename]["bytes"] for entry in selected)):
            raise ValueError("semantic classifier archive member inventory differs from lock")
    return {
        "archive": archive, "notice": notice, "inputs": observed,
        "files": {**locked["files"], SEMANTIC_CLASSIFIER_NOTICE: locked["license"]},
        "registration": {"schema": SEMANTIC_CLASSIFIER_SCHEMA, "runtime_directory": SEMANTIC_CLASSIFIER_DIRECTORY,
                         "model": {"path": str(model), **locked["model"]}},
    }


def stage_semantic_classifier(root: Path, classifier: dict) -> None:
    archive = classifier["archive"]
    files = classifier["files"]
    if growth.row(archive) != classifier["inputs"][archive]:
        raise ValueError("semantic classifier archive changed after planning")
    destination = root / SEMANTIC_CLASSIFIER_DIRECTORY
    filesystem_path(destination).mkdir(parents=True, exist_ok=False)
    with zipfile.ZipFile(filesystem_path(archive)) as bundle:
        for name, expected in files.items():
            target = destination / name
            if name == SEMANTIC_CLASSIFIER_NOTICE:
                growth.copy2(classifier["notice"], target, identity=expected)
                continue
            with bundle.open(name) as source, filesystem_path(target).open("xb") as output:
                shutil.copyfileobj(source, output)
            if growth.row(target) != expected:
                raise ValueError(f"semantic classifier staged member differs from lock: {name}")


def runtime_copy_plan(args, in_place=False, *, repository=None):
    """Enumerate only actual selected donors, never an entire dependency source."""
    inputs = {}
    total = 0
    # A caller may omit repository in a direct unit test. Infer it only from the
    # canonical services/python-workers layout, never from this module's own
    # checkout when the worker donor belongs to a different fixture/worktree.
    if repository is not None:
        provider_repository = Path(repository).absolute()
    elif args.workers.name == "python-workers" and args.workers.parent.name == "services":
        provider_repository = args.workers.absolute().parent.parent
    else:
        provider_repository = None
    validate_tree(args.workers)
    if not in_place:
        validate_runtime_tree(args.runtime)
    ignored = shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo")
    def add(path, copies=1, *, upstream=False):
        nonlocal total
        path = growth.plain(path)
        (reject_links_along if upstream else reject_reparse)(path)
        identity = growth.row(path)
        inputs[path] = identity
        total += copies * identity["bytes"]
    def tree(path, ignore=ignored, *, validate=None, interpreter_binding=None):
        nonlocal total
        rows = growth.snapshot(path, ignore, validate=validate, interpreter_binding=interpreter_binding)
        inputs.update(rows)
        total += sum(value["bytes"] for value in rows.values())
    if in_place:
        args._interpreter_binding = growth.interpreter_source()
        source = Path(args._interpreter_binding["physical_root"])
    else:
        source = args.runtime
    tree(source, growth.base_python_ignore(source) if in_place else ignored,
         validate=reject_reparse if in_place else None,
         interpreter_binding=args._interpreter_binding if in_place else None)
    tree(args.workers, shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo"))
    args._pdf_projection_sources = {}
    if (args.workers / "document/pdf_projection_loader.py").is_file():
        if provider_repository is None:
            raise ValueError("PDF projection needs the repository containing its canonical helpers")
        if (args.workers / "document/pdf_support").exists():
            raise ValueError("PDF projection staging donor must not have a preexisting support copy")
        for relative in PDF_PROJECTION_DONORS:
            donor = provider_repository / relative
            add(donor)
            args._pdf_projection_sources[relative] = donor
    if not in_place and (args.workers / DOCUMENT_CHECK_SCRIPT).is_file():
        locked = locked_document_check_packages(repository or DETECTOR_SOURCE, args.runtime)
        args.dep.extend(document_check_additions(locked, args.runtime, args.dep_source, args.dep))
    if not in_place:
        args.dep.extend(reader_dependency_additions(args.workers, args.runtime, args.dep_source, args.dep))
        if (args.workers / "learning/worker_schedule.py").is_file():
            installed = args.runtime / "Lib/site-packages"
            selected = {canonical_distribution_name(name) for name in args.dep}
            for name in ("fsrs", "typing-extensions"):
                if name in selected or distribution_files(name, installed) is not None:
                    continue
                if args.dep_source is None or distribution_files(name, args.dep_source) is None:
                    raise ValueError(f"learning scheduler needs {name} in the bundled runtime or --dep-source")
                args.dep.append(name)
    if (args.workers / "document/worker_text.py").is_file() and args.dep_source is not None and not in_place:
        # Minimal older interpreters can still project text. Add the CommonMark reader
        # when the selected dependency source and target together supply its closure.
        installed = args.runtime / "Lib/site-packages"
        selected = {canonical_distribution_name(name) for name in args.dep}
        missing = [name for name in ("markdown-it-py", "mdurl")
                   if name not in selected and distribution_files(name, installed) is None]
        if all(distribution_files(name, args.dep_source) is not None for name in missing):
            args.dep.extend(missing)
    args._anki_sources = {}
    args._anki_script = present_worker_script(args.workers, "archive.inventory")
    if args._anki_script is not None:
        if provider_repository is None:
            raise ValueError("archive.inventory needs the repository containing its Anki reader")
        for relative in ANKI_DONORS:
            donor = provider_repository / relative
            add(donor)
            args._anki_sources[relative] = donor
        if args.dep_source is not None and not in_place:
            # The target can use a different Python minor than the build host.
            native_zstd = subprocess.run([str(args.runtime / "python.exe"), "-I", "-B", "-c",
                                          "from compression import zstd"], capture_output=True, timeout=30)
            if native_zstd.returncode != 0:
                name = "backports-zstd"
                if name not in args.dep and distribution_files(name, args.runtime / "Lib/site-packages") is None:
                    args.dep.append(name)
    args._exchange_sources = {}
    args._exchange_deps = []
    if args._anki_sources and (args.workers / "document/worker_text.py").is_file():
        args._exchange_sources = exchange_sources(provider_repository)
        for donor in args._exchange_sources.values():
            add(donor)
        if not in_place:
            args._exchange_deps = exchange_dependencies(args.runtime, args.dep)
            for name in args._exchange_deps:
                if args.dep_source is None or distribution_files(name, args.dep_source) is None:
                    raise ValueError(f"knowledge exchange needs {name} in the bundled runtime or --dep-source")
    args._course_sources = {}
    args._course_script = present_worker_script(args.workers, "course.general")
    if args._course_script is not None:
        if provider_repository is None:
            raise ValueError("course.general needs the repository containing its course contracts")
        for relative in COURSE_DONORS:
            donor = provider_repository / relative
            add(donor)
            args._course_sources[relative] = donor
        if args.dep_source is not None and not in_place:
            installed = args.runtime / "Lib/site-packages"
            selected = {canonical_distribution_name(name) for name in args.dep}
            for name in COURSE_DISTRIBUTIONS:
                if name not in selected and distribution_files(name, installed) is None:
                    args.dep.append(name)
    args._practice_plan = None
    practice_rows = practice_source_rows(provider_repository) if provider_repository is not None else None
    if practice_rows is not None:
        route_source = growth.plain(args.workers / "routes.json")
        route_original = inputs.get(route_source)
        payload = practice_routes_payload(route_source, route_original)
        if payload is not None:
            try:
                filesystem_path(args.workers / "deeptutor").lstat()
            except FileNotFoundError:
                pass
            else:
                raise ValueError("private practice output conflicts with worker donor")
            for relative, identity in practice_rows.items():
                donor = provider_repository / "services/learning-providers/deeptutor" / relative
                add(donor)
                if inputs[growth.plain(donor)] != identity:
                    raise ValueError(f"private practice provider changed during planning: {relative}")
            args._practice_plan = {"repository": provider_repository, "files": practice_rows,
                                   "routes_source": route_source, "routes_original": route_original,
                                   "routes_payload": payload}
            # The source routes file is copied first and then rewritten in the
            # fresh output; count the full generated replacement conservatively.
            total += len(payload)
    args._openmaic_plan = None
    node = getattr(args, "openmaic_node", None)
    node_sha = getattr(args, "openmaic_node_sha256", None)
    node_license = getattr(args, "openmaic_node_license", None)
    supplied = (node is not None, node_sha is not None, node_license is not None)
    if any(supplied):
        if not all(supplied):
            raise ValueError("OpenMAIC requires an explicit Node file, SHA-256, and Node license")
        if not re.fullmatch(r"[a-f0-9]{64}", node_sha):
            raise ValueError("OpenMAIC Node SHA-256 must be 64 lowercase hexadecimal characters")
        if provider_repository is None:
            raise ValueError("OpenMAIC requires an explicit provider repository")
        node, node_license = growth.safe(node), growth.safe(node_license)
        reject_reparse(node)
        reject_reparse(node_license)
        if node == node_license:
            raise ValueError("OpenMAIC Node and license must be separate files")
        for source, limit in ((node, OPENMAIC_NODE_MAX_BYTES), (node_license, OPENMAIC_LICENSE_MAX_BYTES)):
            size = filesystem_path(source).stat().st_size
            if size <= 0 or size > limit:
                raise ValueError("OpenMAIC Node or license size is out of bounds")
        try:
            filesystem_path(args.workers / "openmaic").lstat()
        except FileNotFoundError:
            pass
        else:
            raise ValueError("OpenMAIC output conflicts with worker donor")
        source_root = provider_repository / "services/learning-providers/openmaic"
        sources = {name: source_root / name for name in OPENMAIC_FILES}
        sources.update({"node.exe": node, "NODE-LICENSE": node_license})
        selected = {}
        for relative, source in sources.items():
            add(source)
            identity = inputs[growth.plain(source)]
            expected = OPENMAIC_FILES.get(relative)
            if (expected is not None and identity != expected) or (relative == "node.exe" and identity["sha256"] != node_sha):
                raise ValueError(f"OpenMAIC input identity mismatch: {relative}")
            selected[relative] = {"source": growth.plain(source), "identity": identity}
        args._openmaic_plan = {"files": selected, "node_sha256": node_sha}
    args._lmstudio_plan = None
    args._sdk_routes = None
    if getattr(args, "lmstudio_sdk_dir", None) is not None:
        if args._openmaic_plan is None:
            raise ValueError("LM Studio SDK requires the selected app-local OpenMAIC Node runtime")
        for name in ("worker_machine_answer.py", "worker_machine_fast_local.py",
                     "worker_machine_bundled.py", "lmstudio_structured.mjs"):
            if not (args.workers / "machine" / name).is_file():
                raise ValueError(f"LM Studio SDK requires the machine worker member {name}")
        if (args.workers / "machine/lmstudio-sdk").exists():
            raise ValueError("LM Studio SDK output conflicts with the worker donor")
        args._lmstudio_plan = lmstudio_sdk_plan(args.lmstudio_sdk_dir)
        route_source = growth.plain(args.workers / "routes.json")
        original = inputs.get(route_source)
        if original is None or original["bytes"] > MAX_WORKER_ROUTES_BYTES:
            raise ValueError("Bundled SDK requires a native worker route map")
        with filesystem_path(route_source).open("rb") as incoming:
            raw = incoming.read(original["bytes"] + 1)
        if len(raw) != original["bytes"] or hashlib.sha256(raw).hexdigest() != original["sha256"]:
            raise ValueError("Bundled SDK route map changed during planning")
        if args._practice_plan is not None:
            raw = args._practice_plan["routes_payload"]
        worker_root = growth.plain(args.workers)
        available = {source.relative_to(worker_root).as_posix() for source in inputs
                     if source.is_relative_to(worker_root)}
        if args._practice_plan is not None:
            available.update(f"deeptutor/{name}" for name in args._practice_plan["files"])
        document, profile_routes = runtime_resources.bundled_machine_routes(json.loads(raw), available)
        payload = (json.dumps(document, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        if len(payload) > MAX_WORKER_ROUTES_BYTES:
            raise ValueError("Bundled SDK route map exceeds size limit")
        args._sdk_routes = {"routes_original": original, "routes_payload": payload, "profile_routes": profile_routes,
                            "routes_source": route_source}
        if args._practice_plan is not None:
            args._practice_plan["routes_payload"] = payload
        total += len(payload)
        for source, identity in args._lmstudio_plan.values():
            inputs[growth.plain(source)] = identity
            total += identity["bytes"]
    classifier_inputs = tuple(getattr(args, f"semantic_classifier_{name}", None)
                              for name in ("archive", "model", "license"))
    args._semantic_classifier_plan = None
    if any(classifier_inputs):
        if not all(classifier_inputs) or provider_repository is None:
            raise ValueError("semantic classifier staging requires the archive, model, license, and project lock")
        if not present_worker_script(args.workers, "search.semantic"):
            raise ValueError("semantic classifier staging requires the registered semantic search worker")
        classifier = semantic_classifier_plan(provider_repository, *classifier_inputs)
        inputs.update(classifier["inputs"])
        total += sum(member["bytes"] for member in classifier["files"].values())
        args._semantic_classifier_plan = classifier
    args._detector_plan = detector_source_rows() if present_worker_script(args.workers, "document.detect") else None
    if args._detector_plan is not None:
        for relative, identity in args._detector_plan.items():
            donor = DETECTOR_SOURCE / relative
            add(donor)
            if inputs[growth.plain(donor)] != identity:
                raise ValueError(f"detector donor changed during planning: {relative}")
    core = growth.plain(args.core)
    args._core_input = growth.core_row(core, repository=repository)
    inputs[core] = args._core_input
    total += args._core_input["bytes"]
    add(args.shared or args.workers.parent.parent / "shared/learning_scheduler.py")
    repository = Path(__file__).resolve().parents[2]
    for path in (repository / "shared/safe_http.py", repository / "shared-contracts/adapters/llm/litellm_adapter.py",
                 Path(__file__).with_name("backend_launcher.py")):
        add(path)
    vc = args.vc_runtime or args.runtime
    for name in APP_LOCAL_CPP_COHORTS[0]:
        add(vc / name, 3 if name in APP_LOCAL_VC_RUNTIME else 1)
    if args.asr_model:
        reject_reparse(args.asr_model)
        for member in (ordinary_path(path) for path in filesystem_path(args.asr_model).iterdir()):
            if filesystem_path(member).is_file():
                add(member, upstream=True)
    if bool(args.webview2_runtime) != bool(getattr(args, "webview2_manifest", None)):
        raise ValueError("fixed WebView2 requires both the runtime and its pinned manifest")
    args._fixed_members = {}
    if args.webview2_runtime:
        members = validate_fixed_webview2(args.webview2_runtime.absolute(), args.webview2_manifest.absolute())
        args._fixed_members = {f"webview2/{name}": row for name, row in members.items()}
        args._fixed_members["webview2/aaos-fixed-runtime-manifest.json"] = {
            "bytes": args.webview2_manifest.stat().st_size, "sha256": FIXED_WEBVIEW2["manifest_sha256"]}
        tree(args.webview2_runtime, None)
        if args.webview2_manifest.absolute() != args.webview2_runtime.absolute() / "aaos-fixed-runtime-manifest.json":
            add(args.webview2_manifest)
    args._mcp_plan = None
    if getattr(args, "include_mcp", False):
        if in_place:
            raise ValueError("--include-mcp requires a prebuilt Windows runtime and its approved dependency inventory")
        if provider_repository is None:
            raise ValueError("--include-mcp requires the repository containing the MCP entrypoint")
        args._mcp_plan = plan_installed_mcp(provider_repository, args.runtime, args.dep_source)
        args.dep = [name for name in args.dep if canonical_distribution_name(name) not in MCP_DISTRIBUTIONS]
        for source, identity in args._mcp_plan["files"].values():
            inputs[growth.plain(source)] = identity
            total += identity["bytes"]
    for name in [*args.dep, *args._exchange_deps]:
        if args.dep_source is None:
            raise ValueError("--dep requires --dep-source")
        reject_reparse(args.dep_source)
        recorded = distribution_files(name, args.dep_source)
        if recorded is not None:
            for path in recorded:
                resolved = path.resolve()
                if resolved.is_relative_to(args.dep_source.resolve()) and resolved.is_file():
                    add(resolved, upstream=True)
        else:
            wanted = name.replace("-", "_").replace("_", "").lower()
            for member in args.dep_source.iterdir():
                stem = member.name.split("-")[0]
                if stem.endswith((".py", ".pyi")):
                    stem = stem.rsplit(".", 1)[0]
                if stem.replace("_", "").lower() == wanted:
                    reject_reparse(member)
                    reject_nested_links(member)
                    tree(member, shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo")) if member.is_dir() else add(member)
    return inputs, total


def main(argv: list[str] | None = None, *, _runtime_preparer=None, _runtime_environment: dict | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--core", required=True, type=Path)
    parser.add_argument("--runtime", required=True, type=Path,
                        help="portable interpreter directory containing python.exe")
    parser.add_argument("--webview2-runtime", type=Path,
                        help="explicit approved Microsoft Fixed Version directory; desktop packaging only")
    parser.add_argument("--webview2-manifest", type=Path,
                        help="complete pinned extracted inventory for --webview2-runtime")
    parser.add_argument("--workers", required=True, type=Path)
    parser.add_argument("--vc-runtime", type=Path,
                        help="explicit reviewed x64 VC three-file donor; otherwise --runtime must contain the complete cohort")
    parser.add_argument("--external-root", type=Path,
                        help="explicit existing local shared tool root; referenced, never bundled")
    parser.add_argument("--shared", type=Path,
                        help="scheduler donor; defaults to <workers>/../shared/learning_scheduler.py")
    parser.add_argument("--dep-source", type=Path,
                        help="site-packages the approved dependencies are copied from")
    parser.add_argument("--include-mcp", action="store_true",
                        help="stage the pinned Windows MCP stdio entrypoint and dependencies")
    parser.add_argument("--dep", action="append", default=[],
                        help="distribution name to stage into the runtime (repeatable)")
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--version", required=True)
    parser.add_argument("--source-commit", required=True)
    parser.add_argument("--source-tree", required=True)
    parser.add_argument("--runtime-commit",
                        help="commit the Core/workers were built from; defaults to --source-commit")
    parser.add_argument("--runtime-tree")
    parser.add_argument("--packager-commit",
                        help="asserted tooling commit (recorded separately from detected Git identity)")
    parser.add_argument("--archive", type=Path, help="also write a zip beside the root")
    parser.add_argument("--asr-model", type=Path,
                        help=f"explicit transcript model directory copied to {ASR_MODEL_ROOT}/<name>; "
                             "nothing is downloaded or searched for")
    parser.add_argument("--asr-model-name",
                        help="directory name under the ASR model root; defaults to the donor's own name")
    parser.add_argument("--asr-model-license",
                        help="licence text asserted for a donor whose upstream terms are not recognised by name")
    parser.add_argument("--lmstudio-sdk-dir", type=Path,
                        help="offline installation of the locked LM Studio JS SDK; reuses the selected OpenMAIC Node")
    parser.add_argument("--semantic-classifier-archive", type=Path,
                        help="explicit official Windows CPU archive for the optional semantic classifier")
    parser.add_argument("--semantic-classifier-model", type=Path,
                        help="explicit local pinned GGUF model; referenced in the local manifest, never copied")
    parser.add_argument("--semantic-classifier-license", type=Path,
                        help="pinned llama.cpp MIT notice for the optional runtime")
    parser.add_argument("--openmaic-node", type=Path,
                        help="explicit local Node executable for the optional OpenMAIC worker")
    parser.add_argument("--openmaic-node-sha256",
                        help="expected lowercase SHA-256 of the explicitly supplied Node executable")
    parser.add_argument("--openmaic-node-license", type=Path,
                        help="explicit local Node licence file copied alongside the executable")
    parser.add_argument("--run-id")
    parser.add_argument("--storage-purpose")
    parser.add_argument("--storage-sharing")
    parser.add_argument("--storage-retention-reason")
    parser.add_argument("--storage-generated-bytes", type=int,
                        help="positive estimate of generated final-runtime bytes; always reviewed, not a hard quota; shared uv cache measured post")
    parser.add_argument("--ci-runtime-checkpoint", type=Path,
                        help="explicit fixed checkpoint for the exact isolated CI job and formal runtime")
    args = parser.parse_args(argv)
    # Reject a linked/reparse output ancestor before exists() traverses it;
    # Windows untrusted mount points otherwise raise a raw OSError instead of
    # the structured linked-path rejection.
    reject_reparse(args.out)
    if args.out.exists():
        raise ValueError("refusing to overwrite an existing runtime root")
    repository = (Path(_runtime_environment["ARCHEAXIS_WORKTREE_ROOT"]) if _runtime_environment is not None
                  else growth.portable.REPO)
    inputs, total = runtime_copy_plan(args, _runtime_preparer is not None, repository=repository)
    if args.archive:
        if args.archive.absolute().parent != args.out.absolute().parent:
            raise ValueError("runtime archive must be beside its reviewed output root")
        total *= 2  # Conservative uncompressed archive estimate; post records actual allocation.
    context = None
    if args.run_id:
        context = {"paths": growth.portable.dev.layout(repository, args.run_id), "purpose": args.storage_purpose,
                   "sharing": args.storage_sharing, "retention_reason": args.storage_retention_reason}
    if args.ci_runtime_checkpoint is not None:
        if context is None or _runtime_preparer is None:
            raise ValueError("CI checkpoint requires a run and the canonical generation callback")
        context["ci_checkpoint"] = args.ci_runtime_checkpoint
    generated = growth.generated_bytes(context, args.storage_generated_bytes)
    if _runtime_preparer is not None and (type(generated) is not int or generated <= 0):
        raise ValueError("in-place generation requires explicit positive --storage-generated-bytes")
    if generated is not None:
        if generated <= 0:
            raise ValueError("storage generated bytes must be positive")
        total += generated
    with growth.batch(args.out.absolute(), inputs, total, context, unknown_output=_runtime_preparer is not None,
                      interpreter_binding=getattr(args, "_interpreter_binding", None)):
        return _stage(args, inputs=inputs, _runtime_preparer=_runtime_preparer, _runtime_environment=_runtime_environment)


def _stage(args, *, inputs: dict, _runtime_preparer=None, _runtime_environment=None):
    detector_plan = getattr(args, "_detector_plan", None)
    practice_plan = getattr(args, "_practice_plan", None)
    openmaic_plan = getattr(args, "_openmaic_plan", None)
    mcp_plan = getattr(args, "_mcp_plan", None)
    classifier = getattr(args, "_semantic_classifier_plan", None)
    if openmaic_plan is not None:
        verify_openmaic_plan(openmaic_plan)
    if practice_plan is not None and practice_source_rows(practice_plan["repository"]) != practice_plan["files"]:
        raise ValueError("private practice provider changed after planning")
    if (present_worker_script(args.workers, "document.detect") is not None) != (detector_plan is not None):
        raise ValueError("detector route changed after planning")
    if detector_plan is not None and detector_source_rows() != detector_plan:
        raise ValueError("detector donor changed after planning")
    if bool(args.webview2_runtime) != bool(args.webview2_manifest):
        raise ValueError("fixed WebView2 requires both runtime and manifest")
    if args.webview2_runtime:
        validate_fixed_webview2(args.webview2_runtime.absolute(), args.webview2_manifest.absolute())

    detected_packager_commit = packager_identity()
    packager_commit = detected_packager_commit or args.packager_commit
    if not packager_commit:
        raise ValueError("packager commit is unknown; pass --packager-commit so the "
                         "artifact records which staging logic produced it")

    shared_donor = args.shared or args.workers.parent.parent / "shared" / "learning_scheduler.py"
    for candidate in (args.core, args.runtime, args.workers, shared_donor, args.out,
                      args.dep_source, args.archive, args.asr_model):
        if candidate is not None:
            reject_reparse(candidate)
    # Preflight all recursive donors before producing even a partial output root.
    #
    # The dependency source is deliberately NOT scanned recursively. It is a shared
    # site-packages holding every installed distribution, most of them irrelevant to
    # this slice, and judging each of their internal module names reads upstream code
    # as if it were private state - litellm ships `auth` directories, fastapi ships
    # `.agents`, and neither holds a credential. Only the distributions actually being
    # copied are inspected, each at copy time, where its own tree is known to be the
    # thing being staged. The source root itself still faces the full rule above.
    prepared_files = None
    prepared_owner = None
    if _runtime_preparer is not None:
        if args.vc_runtime is None or args.dep or args.archive:
            raise ValueError("in-place producer supports explicit VC and optional ASR/OpenMAIC/fixed WebView2 inputs")
        root = args.out.absolute()
        prepared_owner = prepared_context(root, args.runtime, _runtime_environment)
        if root.exists():
            raise ValueError("refusing to overwrite an existing runtime root")
        validate_tree(args.workers)
        validate_cpp_runtime(args.vc_runtime)
        if not args.core.is_file() or not shared_donor.is_file():
            raise ValueError("in-place Core or scheduler donor is missing")
        root.mkdir(parents=True, exist_ok=False)
        returned = _runtime_preparer(root)
        if (returned != root / "runtime/python.exe"
                or {path.name for path in root.iterdir()} != {"runtime"}):
            raise ValueError("prepared runtime layout changed")
        prepared_owner = prepared_context(root, args.runtime, _runtime_environment, previous=prepared_owner)
        prepared_files = prepared_runtime_snapshot(args.runtime)
    validate_runtime_tree(args.runtime)
    validate_app_local_vc_runtime(args.runtime)
    validate_cpp_runtime(args.vc_runtime if args.vc_runtime is not None else args.runtime)
    validate_tree(args.workers)
    if not shared_donor.is_file():
        raise ValueError(f"scheduler donor is missing: {shared_donor}")
    if not args.core.is_file():
        raise ValueError("Core executable is missing")
    if args.dep and args.dep_source is None:
        raise ValueError("--dep requires --dep-source")
    if args.archive and args.archive.exists():
        raise ValueError("refusing to overwrite an existing archive")
    root = args.out.absolute()
    for donor in (args.runtime, args.vc_runtime):
        if donor is not None and (root == donor.absolute() or root.is_relative_to(donor.absolute())):
            raise ValueError("runtime output must be independent of its donor")
    if root.exists() and prepared_files is None:
        raise ValueError(f"refusing to overwrite an existing runtime root: {root}")
    if not (args.runtime / "python.exe").is_file():
        raise ValueError(f"runtime has no python.exe: {args.runtime}")
    if not (args.workers / "transport" / "text_ndjson.py").is_file():
        raise ValueError(f"workers has no transport/text_ndjson.py: {args.workers}")

    (root / "core").mkdir(parents=True)
    growth.copy2(args.core, root / "core" / "archeaxis-api.exe")
    if prepared_files is None:
        growth.copytree(filesystem_path(args.runtime), filesystem_path(root / "runtime"),
                        ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo"))
        app_local_vc = stage_app_local_vc_runtime(args.runtime, root, args.vc_runtime)
    else:
        if prepared_runtime_snapshot(args.runtime) != prepared_files:
            raise ValueError("prepared runtime changed before component staging")
        vc_expected = validate_cpp_runtime(args.vc_runtime)
        app_local_vc = stage_app_local_vc_runtime(args.runtime, root, args.vc_runtime, _runtime_in_place=True)
        prepared_files.update({name: {key: row[key] for key in ("bytes", "sha256")}
                               for name, row in vc_expected.items()})
    if classifier is not None:
        stage_semantic_classifier(root, classifier)
        if prepared_files is not None:
            prepared_files.update({f"semantic-classifier/{name}": identity
                                   for name, identity in classifier["files"].items()})
    app_local_webview2 = (stage_fixed_webview2(args.webview2_runtime.absolute(),
                         args.webview2_manifest.absolute(), root) if args.webview2_runtime else None)
    if prepared_files is not None and app_local_webview2:
        prepared_files.update(args._fixed_members)
    copy_tree(args.workers, root / "workers")
    stage_pdf_projection(root, args._pdf_projection_sources, inputs)
    for relative, donor in args._course_sources.items():
        destination = root / "workers/course/donors" / relative
        filesystem_path(destination.parent).mkdir(parents=True, exist_ok=True)
        growth.copy2(donor, destination)
    if practice_plan is not None:
        stage_practice_provider(root, practice_plan)
    if openmaic_plan is not None:
        stage_openmaic_provider(root, openmaic_plan)
    lmstudio_plan = getattr(args, "_lmstudio_plan", None)
    if lmstudio_plan is not None:
        stage_lmstudio_sdk(root, lmstudio_plan)
        if practice_plan is None:
            write_planned_routes(root, args._sdk_routes)
    capability_manifest = stage_capability_manifest(root, args.external_root)
    # The transcript model travels with the runtime, which is already a bundle resource: an
    # installed machine needs no shared model library and no first-run download. When no donor
    # is supplied the gap is recorded by name rather than left to be discovered at job time.
    asr_expected = (expected_model_members(args.asr_model, args.asr_model_name)
                    if prepared_files is not None and args.asr_model is not None else None)
    asr_model = (stage_asr_model(args.asr_model, root, args.asr_model_name, args.asr_model_license)
                 if args.asr_model is not None else {
                     "status": "MISSING",
                     "bundled_location": ASR_MODEL_ROOT,
                     "reason": "no --asr-model donor was supplied; this candidate ships no transcript "
                               "model, so media.transcribe / media.video fail by name until one is "
                               "bundled (nothing is downloaded at run time)",
                 })
    if asr_expected is not None:
        if asr_model["files"] != asr_expected or expected_model_members(args.asr_model, args.asr_model_name) != asr_expected:
            raise ValueError("prepared ASR donor or copy changed")
        relative = asr_model["bundled_location"].removeprefix("runtime/") + "/"
        prepared_files.update({relative + name: row for name, row in asr_expected.items()})
        identity = {key: value for key, value in asr_model.items() if key != "status"}
        encoded = (json.dumps(identity, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
        prepared_files[relative + ASR_MODEL_IDENTITY] = {"bytes": len(encoded), "sha256": hashlib.sha256(encoded).hexdigest()}
    (root / "data").mkdir()

    # The scheduler worker imports the repository's shared donor rather than carrying a
    # copy, and assemble_green_candidate stages exactly this one file at this exact
    # relative path; the worker resolves it as <root>/shared/learning_scheduler.py.
    # Without it the worker starts and then reports FileNotFoundError, which reads like
    # a broken worker instead of a missing component.
    (root / "shared").mkdir()
    for relative, donor in args._anki_sources.items():
        destination = root / relative
        filesystem_path(destination.parent).mkdir(parents=True, exist_ok=True)
        growth.copy2(donor, destination)
    growth.copy2(shared_donor, root / "shared" / "learning_scheduler.py")
    # Stateless document-check donors, staged from the same authority source tree.
    source_root = Path(__file__).resolve().parents[2]
    for relative, name in (("shared/safe_http.py", "safe_http.py"),
                           ("shared-contracts/adapters/llm/litellm_adapter.py", "llm_adapter.py")):
        donor = source_root / relative
        if not donor.is_file():
            raise ValueError(f"document-check donor is missing: {relative}")
        growth.copy2(donor, root / "shared" / name)

    if detector_plan is not None:
        stage_detector(root, detector_plan)


    site_packages = root / "runtime" / "Lib" / "site-packages"
    dependencies = []
    if args.dep:
        if args.dep_source is None:
            raise ValueError("--dep requires --dep-source")
        for name in args.dep:
            dependencies.append(copy_distribution(name, args.dep_source, site_packages))

    mcp = None
    if mcp_plan is not None:
        mcp = stage_installed_mcp(root, mcp_plan)
        check = subprocess.run([str(root / "runtime/python.exe"), "-I", "-B", "-c",
                                "import win32event; from mcp.server import Server; "
                                "from mcp.server.stdio import stdio_server; "
                                "from importlib.metadata import version; print(version('mcp'))"],
                               cwd=root, capture_output=True, text=True, timeout=30)
        if check.returncode or check.stdout.strip() != mcp["sdk_version"]:
            raise ValueError("Bundled MCP cannot load its pinned Windows SDK: " + check.stderr.strip()[-600:])

    if prepared_files is None and (root / SCHEDULER_WORKER_RELATIVE).is_file():
        check = subprocess.run([str(root / "runtime/python.exe"), "-I", "-B", "-c",
                                "from fsrs import Card, Rating, Scheduler, State"], cwd=root,
                               capture_output=True, text=True, timeout=30)
        if check.returncode:
            raise ValueError("Bundled learning scheduler cannot load FSRS: " + check.stderr.strip()[-600:])

    if (root / "workers" / DOCUMENT_CHECK_SCRIPT).is_file():
        check = subprocess.run([str(root / "runtime/python.exe"), "-I", "-B", "-c", DOCUMENT_CHECK_PROBE],
                               cwd=root, capture_output=True, text=True, timeout=45)
        if check.returncode:
            raise ValueError("Bundled document check cannot load its readers and model client: " + check.stderr.strip()[-600:])

    exchange_packages = []
    if args._exchange_sources:
        exchange_packages = stage_exchange_client(root, args._exchange_sources, args._exchange_deps, args.dep_source)
        check = subprocess.run([str(root / "runtime/python.exe"), "-I", "-B",
                                str(root / "shared/exchange"), "--check-runtime"],
                               cwd=root, capture_output=True, text=True, timeout=30)
        if check.returncode:
            raise ValueError("Bundled knowledge exchange cannot load its clients: " + check.stderr.strip()[-600:])

    if args._anki_sources:
        check = subprocess.run([str(root / "runtime/python.exe"), "-I", "-B",
                                str(root / "workers" / args._anki_script), "--check-anki-runtime"],
                               cwd=root, capture_output=True, text=True, timeout=30)
        if check.returncode != 0 or check.stdout.strip() != "Anki reader ready":
            raise ValueError("Anki archive reader cannot load its collection reader or Zstandard decoder. "
                             "Provide --dep-source for the bundled Python version. " + check.stderr.strip()[-600:])
    if args._course_sources:
        course_check = subprocess.run(
            [str(root / "runtime/python.exe"), "-I", "-B", str(root / "workers" / args._course_script),
             "--check-runtime"], cwd=root, capture_output=True, text=True, timeout=30,
        )
        if course_check.returncode != 0 or course_check.stdout.strip() != "course.general ready":
            raise ValueError("course.general cannot load its bundled course contracts and Pydantic. "
                             "For a prebuilt interpreter, provide --dep-source for its Python version. "
                             + course_check.stderr.strip()[-600:])

    profile = {
        "schema": PROFILE_SCHEMA,
        "python": "runtime/python.exe",
        "script": TEXT_WORKER_RELATIVE,
        "staging": "data/worker-staging",
    }
    if lmstudio_plan is not None:
        declared_routes = args._sdk_routes["profile_routes"]
    else:
        declared_routes = present_routes(root)
    if practice_plan is not None and lmstudio_plan is None:
        declared_routes.append({"capability": PRACTICE_CAPABILITY, "script": PRACTICE_SCRIPT})
        declared_routes.append(
            {"capability": QUESTION_TURN_CAPABILITY, "script": QUESTION_TURN_SCRIPT}
        )
        declared_routes.append(
            {"capability": TEACHING_FEEDBACK_CAPABILITY, "script": TEACHING_FEEDBACK_SCRIPT}
        )
        declared_routes.sort(key=lambda route: route["capability"])
    if any(route["capability"] == "document.detect" for route in declared_routes) != (detector_plan is not None):
        raise ValueError("staged detector route differs from the copy plan")
    if declared_routes:
        profile["routes"] = declared_routes
    profile_path = root / "worker-profile.json"
    profile_path.write_text(json.dumps(profile, indent=2) + "\n", encoding="utf-8", newline="\n")
    launcher = write_launcher(root)
    # The formal launcher is part of the artifact, so a candidate cannot be rebuilt
    # with different startup logic and still look identical.
    growth.copy2(Path(__file__).resolve().parent / "backend_launcher.py",
                 root / "start-backend.py")

    # Inspect before inventory, without writing startup bytecode into the runtime.
    # A late probe used to add files after their hashes had already been recorded.
    inspected = subprocess.run(
        [str(root / "runtime" / "python.exe"), "-I", "-B", "-c",
         "import sys;print(sys.version.split()[0])"],
        cwd=root, capture_output=True, text=True, encoding="utf-8", check=True, timeout=30,
    )
    runtime_version = inspected.stdout.strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", runtime_version):
        raise ValueError("staged interpreter did not report a valid Python version")

    if prepared_files is not None:
        expected_root = {"runtime", "core", "workers", "shared", "data", "worker-profile.json",
                         "start-backend.py", "start-backend.cmd", *APP_LOCAL_VC_RUNTIME}
        if {path.name for path in root.iterdir()} != expected_root:
            raise ValueError("unexpected member in prepared backend root")
        if prepared_runtime_snapshot(args.runtime) != prepared_files:
            raise ValueError("prepared runtime changed during staging")
        prepared_context(root, args.runtime, _runtime_environment, previous=prepared_owner)
    files: dict[str, dict[str, object]] = {}
    for path in sorted(ordinary_path(p) for p in filesystem_path(root).rglob("*") if p.is_file()):
        relative = path.relative_to(root).as_posix()
        files[relative] = {"bytes": filesystem_path(path).stat().st_size, "sha256": sha256(path)}
    if any(files.get("runtime/" + name) != row for name, row in args._fixed_members.items()):
        raise ValueError("fixed WebView2 staged manifest mismatch")
    if detector_plan is not None and (
        detector_source_rows() != detector_plan or any(files.get(name) != row for name, row in detector_plan.items())
    ):
        raise ValueError("detector inputs or staged manifest inventory changed")
    if practice_plan is not None:
        routes_payload = practice_plan["routes_payload"]
        routes_identity = {"bytes": len(routes_payload), "sha256": hashlib.sha256(routes_payload).hexdigest()}
        if (practice_source_rows(practice_plan["repository"]) != practice_plan["files"]
                or growth.row(practice_plan["routes_source"]) != practice_plan["routes_original"]
                or files.get("workers/routes.json") != routes_identity
                or any(files.get(f"{PRACTICE_DIRECTORY}/{name}") != row
                       for name, row in practice_plan["files"].items())):
            raise ValueError("private practice provider or staged manifest inventory changed")
    if openmaic_plan is not None:
        verify_openmaic_plan(openmaic_plan, root)
        if any(files.get(f"{OPENMAIC_DIRECTORY}/{name}") != item["identity"]
               for name, item in openmaic_plan["files"].items()):
            raise ValueError("OpenMAIC staged manifest inventory changed")
    if lmstudio_plan is not None and any(
        files.get(f"{LMSTUDIO_DIRECTORY}/{name}") != identity
        for name, (_, identity) in lmstudio_plan.items()
    ):
        raise ValueError("LM Studio SDK staged manifest inventory changed")
    if mcp is not None and any(files.get(name) != identity for name, identity in mcp["files"].items()):
        raise ValueError("MCP staged manifest inventory changed")
    if classifier is not None:
        if any(files.get(f"{SEMANTIC_CLASSIFIER_DIRECTORY}/{name}") != identity
               for name, identity in classifier["files"].items()):
            raise ValueError("semantic classifier manifest inventory changed")
        model = Path(classifier["registration"]["model"]["path"])
        if growth.row(model) != classifier["inputs"][model]:
            raise ValueError("semantic classifier model changed after planning")

    manifest = {
        "schema": MANIFEST_SCHEMA,
        "lmstudio_sdk": runtime_resources.lmstudio_sdk_manifest(lmstudio_plan is not None,
                                                              automatic=lmstudio_plan is not None),
        "version": args.version,
        # Two identities, kept apart on purpose. The staging tool decides which
        # components exist, where they sit and which dependencies are copied, so
        # treating a change to it as "documentation" is exactly how a candidate ends
        # up assembled by logic nobody tested.
        "runtime_source": {
            "commit": args.runtime_commit or args.source_commit,
            "tree": args.runtime_tree or args.source_tree,
            "evidence": "ASSERTED_NOT_VERIFIED",
            "note": "caller-declared build provenance; not verified against the supplied Core or workers",
        },
        "packager_source": {
            "commit": packager_commit,
            "asserted_commit": args.packager_commit,
            "evidence": "GIT_CHECKOUT_OBSERVED" if detected_packager_commit else "ASSERTED_NOT_VERIFIED",
            "inputs_sha256": {
                "stage_backend_runtime.py": sha256(Path(__file__)),
                "fetch_asr_model.py": sha256(Path(__file__).with_name("fetch_asr_model.py")),
                "backend_launcher.py": files["start-backend.py"]["sha256"],
            },
            "note": "detected tooling checkout HEAD and dirty state; byte hashes identify actual inputs",
        },
        "built_from": {"source_commit": args.source_commit, "source_tree": args.source_tree,
                       "evidence": "ASSERTED_NOT_VERIFIED"},
        "components": [
            {"component": "core", "path": "core/archeaxis-api.exe",
             "sha256": files["core/archeaxis-api.exe"]["sha256"],
             "install_location": "core/", "protocol": "archeaxis.desktop-launch/v2 over stdin, HTTP on 127.0.0.1",
             "version": args.version},
            {"component": "python-runtime", "path": "runtime/python.exe",
             "sha256": files["runtime/python.exe"]["sha256"], "install_location": "runtime/",
             "protocol": "subprocess", "version": runtime_version},
            {"component": "python-workers", "path": "workers/",
             "files": sum(1 for name in files if name.startswith("workers/")),
             "install_location": "workers/", "protocol": "archeaxis.sidecar-protocol over NDJSON",
             "version": args.version},
            {"component": "worker-profile", "path": "worker-profile.json",
             "sha256": files["worker-profile.json"]["sha256"], "install_location": ".",
             "protocol": PROFILE_SCHEMA, "version": "1"},
            {"component": "asr-model",
             "path": asr_model.get("bundled_location"),
             "status": asr_model["status"],
             "install_location": "runtime/",
             "version": asr_model.get("name"),
             "files": len(asr_model.get("files") or {}),
             "license": asr_model.get("license"),
             "note": asr_model.get("reason") or "shipped with the runtime; discovered by the transcribe worker"},
        ],
        "dependencies": dependencies,
        **({"semantic_classifier": classifier["registration"]} if classifier else {}),
        **({"installed_mcp": {key: value for key, value in mcp.items() if key != "files"}} if mcp else {}),
        "knowledge_exchange": {
            "status": "INCLUDED" if args._exchange_sources else "NOT_INCLUDED",
            "path": "shared/exchange" if args._exchange_sources else None,
            "private_distributions": [p["name"] for p in exchange_packages],
        },
        "deeptutor_practice_import": {
            "status": "INCLUDED" if practice_plan is not None else "NOT_INCLUDED",
            "protocol": "private one-shot; Core-controlled only",
            "provider_version": "1.7.1",
            "route": PRACTICE_CAPABILITY if practice_plan is not None else None,
        },
        "openmaic_scene_build": {
            "status": "INCLUDED" if openmaic_plan is not None else "NOT_INCLUDED",
            "node_sha256": openmaic_plan["node_sha256"] if openmaic_plan is not None else None,
        },
        "asr_model": asr_model,
        "capability_manifest": capability_manifest,
        "app_local_vc_runtime": app_local_vc,
        "app_local_webview2": app_local_webview2,
        "startup_order": [
            "1. set ARCHEAXIS_WORKER_PROFILE to <root>/worker-profile.json",
            "2. launch core/archeaxis-api.exe with the workspace db and port",
            "3. write the archeaxis.desktop-launch/v2 launch JSON on stdin, including text_worker",
            "4. the Core resolves its scheduler interpreter from worker-profile.json",
        ],
        "health_check": {
            "core_readiness": "stdout line 'archeaxis-api ready on http://127.0.0.1:<port>'",
            "first_exchange": "GET /api/v1/system/version",
            "scheduler": "POST /api/v1/learning/reviews reports schedule_authority",
        },
        "shutdown": "close stdin and terminate the Core process; the workspace writer lock is released on exit",
        "data_root": "data/ (created empty; the workspace database and objects live here)",
        "rollback_scope": "delete this runtime root; it is self-contained and writes only under data/",
        "manual_environment_required": False,
        "files": files,
    }
    if "cargo_core" in args._core_input:
        manifest["core_input"] = args._core_input
    if prepared_files is not None:
        manifest["runtime_preparation"] = {"mechanism": "FRESH_OWNED_IN_PLACE_CALLBACK",
            "interpreter_binding": args._interpreter_binding,
            "run_root": _runtime_environment["ARCHEAXIS_RUN_ROOT"],
            "host_runtime_tree_copies": 1, "intermediate_runtime_tree_copies": 0}
    runtime_resources.verify_lmstudio_sdk_contract(manifest, files)
    manifest_path = root / "backend-runtime-manifest.json"
    filesystem_path(manifest_path).write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
                                              encoding="utf-8", newline="\n")
    if lmstudio_plan is not None:
        recorded = json.loads(filesystem_path(manifest_path).read_bytes())
        sdk_routes = args._sdk_routes
        payload = sdk_routes["routes_payload"]
        planned = {"bytes": len(payload), "sha256": hashlib.sha256(payload).hexdigest()}
        if (growth.row(sdk_routes["routes_source"]) != sdk_routes["routes_original"]
                or recorded["files"].get("workers/routes.json") != planned
                or growth.row(root / "workers/routes.json") != planned
                or growth.row(profile_path) != recorded["files"].get("worker-profile.json")
                or recorded.get("lmstudio_sdk") != manifest["lmstudio_sdk"]):
            raise ValueError("Bundled SDK final route declaration changed")
        runtime_resources.verify_worker_contract(root, recorded["files"], recorded)
    if detector_plan is not None:
        recorded = json.loads(filesystem_path(manifest_path).read_text(encoding="utf-8"))
        if (any(recorded.get("files", {}).get(name) != row or growth.row(root / name) != row
                for name, row in detector_plan.items()) or detector_source_rows() != detector_plan):
            raise ValueError("detector final manifest or staged bytes changed")
    if practice_plan is not None:
        recorded = json.loads(filesystem_path(manifest_path).read_text(encoding="utf-8"))
        final_files = {f"{PRACTICE_DIRECTORY}/{name}": row for name, row in practice_plan["files"].items()}
        routes_payload = practice_plan["routes_payload"]
        final_files["workers/routes.json"] = {
            "bytes": len(routes_payload), "sha256": hashlib.sha256(routes_payload).hexdigest()}
        if (practice_source_rows(practice_plan["repository"]) != practice_plan["files"]
                or growth.row(practice_plan["routes_source"]) != practice_plan["routes_original"]
                or any(recorded.get("files", {}).get(name) != row or growth.row(root / name) != row
                       for name, row in final_files.items())):
            raise ValueError("private practice final manifest or staged bytes changed")
    if openmaic_plan is not None:
        recorded = json.loads(filesystem_path(manifest_path).read_text(encoding="utf-8"))
        verify_openmaic_plan(openmaic_plan, root)
        if (recorded.get("openmaic_scene_build") != manifest["openmaic_scene_build"]
                or any(recorded.get("files", {}).get(f"{OPENMAIC_DIRECTORY}/{name}") != item["identity"]
                       for name, item in openmaic_plan["files"].items())):
            raise ValueError("OpenMAIC final manifest changed")

    archive_path = None
    if args.archive:
        archive_path = args.archive.absolute()
        with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for path in sorted(p for p in filesystem_path(root).rglob("*") if p.is_file()):
                member = ordinary_path(path)
                relative = member.relative_to(root).as_posix()
                identity = files.get(relative) if relative != "backend-runtime-manifest.json" else growth.row(member)
                if identity is None:
                    raise ValueError("unplanned runtime archive member")
                with path.open("rb") as incoming, archive.open((Path(root.name) / relative).as_posix(), "w") as outgoing:
                    remaining = identity["bytes"]
                    digest = hashlib.sha256()
                    while remaining:
                        chunk = incoming.read(min(remaining, 1024 * 1024))
                        if not chunk:
                            raise ValueError("runtime archive source shorter than planned")
                        digest.update(chunk)
                        outgoing.write(chunk)
                        remaining -= len(chunk)
                    if incoming.read(1) or digest.hexdigest() != identity["sha256"]:
                        raise ValueError("runtime archive source changed; partial archive retained")

    print(json.dumps({
        "root": str(root), "manifest": str(manifest_path), "launcher": str(launcher),
        "archive": str(archive_path) if archive_path else None,
        "files": len(files),
        "manifest_sha256": sha256(manifest_path),
    }, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except growth.portable.GrowthReviewRequiredError as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(2) from error
