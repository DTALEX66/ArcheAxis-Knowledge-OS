"""Prepare the Python runtime embedded in the Windows desktop bundle."""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

from desktop.scripts.stage_runtime import runtime_inputs, stage_runtime
from scripts.release import runtime_growth as growth
from scripts.release.ci_runtime_checkpoint import EXPORT
from scripts.runtime import dev as runtime_paths
from scripts.runtime.build_timing import BuildTimings


def _load_tool_paths(repository: Path):
    """The shared capability resolver, loaded by path (it is a worker-side module)."""
    path = repository / "services" / "python-workers" / "tool_paths.py"
    if not path.is_file():
        return None
    spec = importlib.util.spec_from_file_location("bundle_tool_paths", path)
    if spec is None or spec.loader is None:
        return None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def declared_asr_model(repository: Path) -> Path | None:
    """The transcript model the capability declaration names on this host, or None.

    Packaging copies an explicit donor. Resolving the declared one here is what makes the
    canonical build ship a model without a second hardcoded path in the build script; a host
    without it prints a named reason instead of producing a candidate that looks complete.
    """
    module = _load_tool_paths(repository)
    if module is None:
        print("asr model: tool_paths.py is missing; this candidate ships no transcript model",
              file=sys.stderr)
        return None
    try:
        resolved = module.tool_path("faster-whisper-base")
    except Exception as exc:  # noqa: BLE001 - a build reports what it could not resolve
        print(f"asr model: the declared donor did not resolve ({type(exc).__name__}: {exc}); "
              "this candidate ships no transcript model", file=sys.stderr)
        return None
    return Path(resolved)


def asr_model_name(donor: Path) -> str:
    """The directory name the model is bundled under, from an HF cache layout when it has one.

    A Hugging Face snapshot directory is named by commit sha; the model's own name is in the
    cache entry above it. Using the sha as the bundled name would make the identity unreadable
    and defeat the worker's preference order.
    """
    for part in reversed(donor.parts):
        if part.startswith("models--"):
            pieces = [piece for piece in part[len("models--"):].split("--") if piece]
            if pieces:
                return pieces[-1]
    return donor.name


def prepare_backend_candidate(*, repository: Path, destination: Path, core: Path,
                              asr_model: Path | None = None, vc_runtime: Path | None = None,
                              webview2_runtime: Path | None = None, webview2_manifest: Path | None = None,
                              openmaic_node_dir: Path | None = None,
                              openmaic_node: Path | None = None, openmaic_node_sha256: str | None = None,
                              openmaic_node_license: Path | None = None, lmstudio_sdk_dir: Path | None = None,
                              storage_context=None, storage_generated_bytes=None) -> Path:
    """Prepare locked Python directly in the authoritative fresh backend root."""
    resolved = resolve_openmaic_donor(openmaic_node_dir, openmaic_node,
                                      openmaic_node_sha256, openmaic_node_license)
    if resolved is not None:
        openmaic_node, openmaic_node_sha256, openmaic_node_license = resolved
    repository = runtime_paths.safe_path(repository)
    storage_generated_bytes = growth.generated_bytes(storage_context, storage_generated_bytes)
    destination = runtime_paths.safe_path(destination)
    core = runtime_paths.safe_path(core)
    if asr_model is not None:
        asr_model = runtime_paths.safe_path(asr_model)
    if destination.exists():
        raise RuntimeError(f"candidate destination already exists: {destination}")
    vc_runtime = resolve_vc_runtime(vc_runtime)
    environment = runtime_build_environment(repository)
    staged_python = destination / "runtime/python.exe"
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repository, text=True).strip()
    tree = subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], cwd=repository, text=True).strip()
    version = json.loads((repository / "frontend/package.json").read_text(encoding="utf-8"))["version"]
    command = [
        "--core", str(core.resolve()), "--runtime", str(staged_python.parent),
        "--workers", str(repository / "services/python-workers"),
        "--shared", str(repository / "shared/learning_scheduler.py"),
        "--out", str(destination), "--version", version,
        "--source-commit", commit, "--source-tree", tree,
        "--vc-runtime", str(vc_runtime),
    ]
    if (webview2_runtime is None) != (webview2_manifest is None):
        raise ValueError("fixed WebView2 requires a runtime and a pinned manifest")
    if webview2_runtime is not None:
        command += ["--webview2-runtime", str(runtime_paths.safe_path(webview2_runtime)),
                    "--webview2-manifest", str(runtime_paths.safe_path(webview2_manifest))]
    if asr_model is not None:
        command += ["--asr-model", str(Path(asr_model).resolve()),
                    "--asr-model-name", asr_model_name(Path(asr_model))]
    if openmaic_node is not None:
        command += ["--openmaic-node", str(openmaic_node), "--openmaic-node-sha256", openmaic_node_sha256,
                    "--openmaic-node-license", str(openmaic_node_license)]
    if lmstudio_sdk_dir is not None:
        command += ["--lmstudio-sdk-dir", str(runtime_paths.safe_path(lmstudio_sdk_dir))]
    if storage_generated_bytes is not None:
        command += ["--storage-generated-bytes", str(storage_generated_bytes)]
    if storage_context is not None:
        command += ["--run-id", storage_context["paths"]["run"].name,
                    "--storage-purpose", storage_context["purpose"], "--storage-sharing", storage_context["sharing"],
                    "--storage-retention-reason", storage_context["retention_reason"]]
        if "ci_checkpoint" in storage_context:
            command += ["--ci-runtime-checkpoint", str(storage_context["ci_checkpoint"])]
    authority = _backend_stager(repository)
    timings = BuildTimings(Path(environment["ARCHEAXIS_RUN_ROOT"]) / "artifacts", environment)
    with timings.stage("backend-runtime-in-place") as measured:
        measured["destination"] = str(destination)
        result = authority.main(command, _runtime_environment=environment,
            _runtime_preparer=lambda root: prepare_bundle_runtime(
                repository=repository, destination=root,
                _backend_in_place=True, _environment=environment))
        if result != 0:
            raise RuntimeError("authoritative in-place backend staging failed")
    clear_cached_bundle_resources(repository=repository)
    return destination / "runtime/python.exe"


def _backend_stager(repository: Path):
    spec = importlib.util.spec_from_file_location("desktop_backend_stager",
        repository / "scripts/release/stage_backend_runtime.py")
    authority = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(authority)
    return authority


def resolve_vc_runtime(explicit: Path | None = None) -> Path:
    """Builder-only official VS discovery; the stager never searches for donors."""
    spec = importlib.util.spec_from_file_location("desktop_vc_authority",
        Path(__file__).resolve().parents[2] / "scripts/release/stage_backend_runtime.py")
    authority = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(authority)
    def validated(path):
        path = Path(os.path.abspath(path))
        authority.validate_cpp_runtime(path)
        return path
    selected = explicit or os.environ.get("ARCHEAXIS_VC_RUNTIME_DIR")
    if selected:
        return validated(selected)
    program_files = os.environ.get("ProgramFiles(x86)")  # noqa: SIM112 - preserve the published Windows key
    if not program_files:
        raise RuntimeError("VC runtime donor unavailable; pass --vc-runtime or ARCHEAXIS_VC_RUNTIME_DIR")
    vswhere = Path(program_files) / "Microsoft Visual Studio/Installer/vswhere.exe"
    authority.reject_links_along(vswhere)
    if not vswhere.is_file():
        raise RuntimeError("official vswhere missing; pass an explicit VC runtime donor")
    result = subprocess.run([str(vswhere), "-latest", "-products", "*", "-requires",
                             "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath"],
                            check=True, capture_output=True, text=True, encoding="utf-8-sig", timeout=30)
    installations = [line.strip() for line in result.stdout.splitlines() if line.strip()]
    if len(installations) != 1 or not Path(installations[0]).is_absolute():
        raise RuntimeError("official vswhere did not return one absolute installationPath")
    vc = Path(installations[0]) / "VC"
    version_file = vc / "Auxiliary/Build/Microsoft.VCRedistVersion.default.txt"
    authority.reject_links_along(version_file)
    if version_file.stat().st_nlink != 1:
        raise RuntimeError("linked official VC Redist version file")
    version = version_file.read_text(encoding="utf-8-sig").strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise RuntimeError("invalid official VC Redist default version")
    return validated(vc / "Redist/MSVC" / version / "x64/Microsoft.VC143.CRT")


def resolve_openmaic_donor(node_dir: Path | None = None, node: Path | None = None,
                           node_sha256: str | None = None,
                           node_license: Path | None = None) -> tuple[Path, str, Path] | None:
    """Resolve the OpenMAIC Node donor from a distribution directory or an explicit trio.

    A Node distribution directory is the shipped layout (``node.exe`` and its
    ``LICENSE`` side by side), so the build names one directory instead of three
    values a caller could mismatch. Supplying both forms, a mismatched digest or a
    missing member is refused rather than silently dropping the provider.
    """
    explicit = (node, node_sha256, node_license)
    if node_dir is not None:
        if any(value is not None for value in explicit):
            raise ValueError("use either --openmaic-node-dir or the explicit Node file, SHA-256 and license")
        node_dir = Path(os.path.abspath(node_dir))
        node, node_sha256, node_license = node_dir / "node.exe", None, node_dir / "LICENSE"
    elif any(value is not None for value in explicit) and not all(
            value is not None for value in explicit):
        raise ValueError("OpenMAIC requires the Node file, SHA-256 and license together")
    if node is None:
        return None
    for member in (node, node_license):
        member = Path(member)
        if not member.is_file():
            raise ValueError(f"OpenMAIC donor file is missing: {member.name}")
        if member.stat().st_nlink != 1:
            raise ValueError(f"OpenMAIC donor is not an independent file: {member.name}")
    observed = hashlib.sha256(Path(node).read_bytes()).hexdigest()
    if node_sha256 is not None and node_sha256 != observed:
        raise ValueError("OpenMAIC Node SHA-256 does not match the selected file")
    return Path(node), observed, Path(node_license)


def clear_cached_bundle_resources(*, repository: Path) -> None:
    """Remove only cached Tauri resources, never binaries, deps or user data."""
    target_text = os.environ.get("CARGO_TARGET_DIR")
    if not target_text:
        return
    target_text = os.environ.get("ARCHEAXIS_CARGO_TAURI_TARGET_DIR", target_text)
    target = Path(target_text).resolve()
    common = Path(subprocess.check_output(
        ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
        cwd=repository, text=True,
    ).strip()).parent
    if not any(target.is_relative_to(root / ".project-local") for root in (repository, common)):
        raise RuntimeError(f"refusing resource cleanup outside project-local target: {target}")
    spec = importlib.util.spec_from_file_location("bundle_stager", repository / "scripts/release/stage_backend_runtime.py")
    assert spec and spec.loader
    stager = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(stager)
    for name in ("runtime", "core", "workers", "shared", *CANDIDATE_ROOT_FILES):
        path = target / "release" / name
        stager.reject_links_along(path)
        if path.is_dir():
            stager.reject_nested_links(path)
            print(f"remove cached resource: {path}")
            shutil.rmtree(stager.filesystem_path(path))
        elif path.is_file():
            print(f"remove cached resource: {path}")
            stager.filesystem_path(path).unlink()


def _run(command: list[str], *, cwd: Path, env: dict[str, str], stage: str, timings: BuildTimings) -> None:
    with timings.stage(stage):
        subprocess.run(command, cwd=cwd, env=env, check=True)


def runtime_build_environment(repository: Path) -> dict[str, str]:
    """Share the owner's uv cache and isolate wheel-build discovery in this run."""
    repository = runtime_paths.safe_path(repository)
    inherited_root = os.environ.get("ARCHEAXIS_WORKTREE_ROOT")
    if inherited_root and runtime_paths.safe_path(Path(inherited_root)) != repository:
        raise RuntimeError("runtime preparation inherited a foreign worktree")
    inherited_run = os.environ.get("ARCHEAXIS_RUN_ROOT")
    paths = runtime_paths.layout(repository, Path(inherited_run).name if inherited_run else None)
    if inherited_run and runtime_paths.safe_path(Path(inherited_run)) != paths["run"]:
        raise RuntimeError("runtime preparation inherited a foreign run")
    env = os.environ.copy()
    if inherited_run:
        if not paths["run"].is_dir() or not paths["tmp"].is_dir():
            raise RuntimeError("runtime preparation inherited an unallocated run")
        env.update(runtime_paths.environment(paths))
    else:
        env.update(runtime_paths.prepare(paths))
    # This is a build environment, not the developer-owned root .venv, and not
    # another per-checkout dependency cache. Concurrent runs share uv's locked
    # cache while keeping their wheel build discovery separate.
    env["UV_PROJECT_ENVIRONMENT"] = str(paths["tmp"] / "runtime-build-venv")
    return env


def prepare_bundle_runtime(*, repository: Path, destination: Path,
                           _backend_in_place: bool = False, _environment: dict | None = None,
                           storage_context=None, storage_generated_bytes=None) -> Path:
    if sys.version_info[:2] != (3, 12):
        raise RuntimeError(
            "请使用 Python 3.12 制备桌面运行时；当前执行解释器为 "
            f"Python {sys.version_info[0]}.{sys.version_info[1]}。"
        )
    repository = runtime_paths.safe_path(repository)
    destination = runtime_paths.safe_path(destination)
    storage_generated_bytes = growth.generated_bytes(storage_context, storage_generated_bytes)
    uv = shutil.which("uv")
    if uv is None:
        raise RuntimeError("uv is required to prepare the desktop runtime")

    env = dict(_environment) if _backend_in_place and _environment is not None else runtime_build_environment(repository)
    if storage_generated_bytes is None and growth._batch.get() is None:
        raise ValueError("runtime generation requires explicit storage_generated_bytes and storage declarations")
    binding = growth.interpreter_source()
    inputs = runtime_inputs(Path(binding["physical_root"]), interpreter_binding=binding)
    total = sum(value["bytes"] for value in inputs.values())
    if storage_generated_bytes is not None:
        if type(storage_generated_bytes) is not int or storage_generated_bytes <= 0:
            raise ValueError("runtime generation requires a positive byte estimate")
        total += storage_generated_bytes
    with growth.batch(destination, inputs, total, storage_context, unknown_output=True, interpreter_binding=binding):
        return _prepare_runtime(repository, destination, _backend_in_place, env, uv, binding)


def _prepare_runtime(repository, destination, _backend_in_place, env, uv, binding):
    if _backend_in_place:
        # This build process only: uv's shared cache must not hardlink the final runtime.
        env["UV_LINK_MODE"] = "copy"
    timings = BuildTimings(Path(env["ARCHEAXIS_RUN_ROOT"]) / "artifacts", env)
    with timings.stage("python-copy") as copy:
        copy["source_binding"] = binding
        staged_python = (stage_runtime(repository=repository, destination=destination, _backend_in_place=True)
                         if _backend_in_place else stage_runtime(repository=repository, destination=destination))
        copy["bytes"] = sum(path.stat().st_size for path in growth.native(staged_python.parent).rglob("*") if path.is_file())
    preparation = (Path(env["ARCHEAXIS_RUN_ROOT"]) / "artifacts/python-preparation"
                   if _backend_in_place else destination)
    if _backend_in_place:
        growth.native(preparation).mkdir(exist_ok=False)
    requirements = preparation / "requirements.locked.txt"
    wheels = preparation / "wheels"
    # The pinned setuptools backend builds in place even when uv's wheel output
    # and isolated environment are routed elsewhere. Its command options must
    # also route egg_info and build intermediates; otherwise root drift returns.
    wheel_build = runtime_paths.safe_path(Path(env["UV_PROJECT_ENVIRONMENT"]).parent / "setuptools")
    egg_base = wheel_build / "egg-info"
    build_base = wheel_build / "build"
    growth.native(egg_base).mkdir(parents=True, exist_ok=True)
    growth.native(build_base).mkdir(parents=True, exist_ok=True)
    settings = ["--config-setting=--global-option=" + option for option in (
        "egg_info", "--egg-base=" + str(egg_base),
        "build", "--build-base=" + str(build_base),
    )]

    _run(
        [
            uv,
            *EXPORT,
            "--output-file",
            str(requirements),
        ],
        cwd=repository,
        env=env,
        stage="dependency-export", timings=timings,
    )
    growth.verify_requirements(requirements)
    _run(
        [
            uv,
            "pip",
            "install",
            "--break-system-packages",
            "--python",
            str(staged_python),
            "--require-hashes",
            "--requirement",
            str(requirements),
        ],
        cwd=repository,
        env=env,
        stage="dependency-install", timings=timings,
    )
    _run(
        [uv, "build", "--quiet", "--python", str(staged_python), "--wheel", "--out-dir", str(wheels), *settings],
        cwd=repository,
        env=env,
        stage="wheel-build", timings=timings,
    )
    built_wheels = tuple(growth.plain(path) for path in growth.native(wheels).glob("archeaxis_workspace-*.whl"))
    if len(built_wheels) != 1:
        raise RuntimeError(f"expected exactly one Cognitive-OS wheel, found {len(built_wheels)}")
    _run(
        [
            uv,
            "pip",
            "install",
            "--break-system-packages",
            "--python",
            str(staged_python),
            "--no-deps",
            str(built_wheels[0]),
        ],
        cwd=repository,
        env=env,
        stage="wheel-install", timings=timings,
    )
    _run(
        [
            str(staged_python),
            "-I",
            *(["-B"] if _backend_in_place else []),
            "-c",
            "import app.runtime_entrypoint, fastapi, uvicorn; "
            "from fsrs import Card, Rating, Scheduler, State; print('installed runtime imports passed')",
        ],
        cwd=destination,
        env=env,
        stage="runtime-import-check", timings=timings,
    )
    return staged_python


CANDIDATE_ROOT_FILES = (
    "worker-profile.json",
    "start-backend.py",
    "start-backend.cmd",
    "backend-runtime-manifest.json",
)


def install_core(
    *,
    destination: Path,
    core: Path,
    workers: Path | None = None,
    candidate_root: Path | None = None,
    storage_context=None,
) -> Path:
    """Place a built canonical Core, and optionally its workers, beside the runtime.

    A bundle resource map can only name directories that exist when the bundle is built,
    and this script otherwise prepares the Python runtime alone. Without a Core in the
    staged tree the shell's discovery finds nothing and keeps the legacy entrypoint,
    silently - so putting one here is what actually changes which backend ships.
    """
    repository = storage_context["paths"]["root"] if storage_context is not None else None
    inputs = {growth.plain(core): growth.core_row(core, repository=repository)}
    if workers is not None:
        inputs.update(growth.snapshot(workers, shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo")))
    if candidate_root is not None:
        for name in CANDIDATE_ROOT_FILES:
            inputs[growth.plain(candidate_root / name)] = growth.row(candidate_root / name)
    with growth.batch(destination, inputs, sum(value["bytes"] for value in inputs.values()), storage_context):
        return _install_core(destination=destination, core=core, workers=workers, candidate_root=candidate_root)


def _install_core(*, destination, core, workers=None, candidate_root=None):
    if not core.is_file():
        raise RuntimeError(f"core executable is missing: {core}")
    staged = destination / "core"
    staged.mkdir(parents=True, exist_ok=True)
    growth.copy2(core, staged / core.name)
    if workers is not None:
        if not workers.is_dir():
            raise RuntimeError(f"workers directory is missing: {workers}")
        growth.copytree(
            workers,
            destination / "workers",
            dirs_exist_ok=True,
            ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo"),
        )
    if candidate_root is not None:
        # These sit at the candidate root, not inside a directory, so a resource map that
        # names directories cannot carry them. The Core reads its scheduler interpreter from
        # the worker profile, so a bundle without it starts a Core that cannot resolve its
        # worker and does not stay up.
        for name in CANDIDATE_ROOT_FILES:
            source = candidate_root / name
            if not source.is_file():
                raise RuntimeError(f"candidate root is missing {name}: {source}")
            growth.copy2(source, destination / name)
    return staged / core.name


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    # Not required by the parser: the Core-only path never touches the repository, and the
    # runtime path needs it. Requiring it here would force a repository just to copy one file.
    parser.add_argument("--repository", type=Path)
    parser.add_argument("--destination", type=Path, required=True)
    parser.add_argument("--core", type=Path,
                        help="built canonical Core to place beside the runtime")
    parser.add_argument("--backend-candidate", action="store_true",
                        help="delegate the complete runtime to the authoritative backend stager")
    parser.add_argument("--core-only", action="store_true",
                        help="place the Core and workers only; do not reinstall the runtime")
    parser.add_argument("--workers", type=Path,
                        help="workers tree to place beside the runtime")
    parser.add_argument("--candidate-root", type=Path,
                        help="candidate root holding the worker profile and launcher files")
    parser.add_argument("--asr-model", type=Path,
                        help="explicit transcript model directory to bundle inside runtime/models/asr; "
                             "defaults to the model the capability declaration names")
    parser.add_argument("--vc-runtime", type=Path,
                        help="explicit reviewed x64 VC donor; defaults to build-local environment or official VS registration")
    parser.add_argument("--webview2-runtime", type=Path, help="unmodified offline Microsoft Fixed Version directory")
    parser.add_argument("--webview2-manifest", type=Path, help="reviewed SHA-256 inventory of the fixed runtime")
    parser.add_argument("--openmaic-node-dir", type=Path,
                        help="local Node distribution directory (node.exe and LICENSE) to stage OpenMAIC")
    parser.add_argument("--openmaic-node", type=Path, help="explicit local Node executable for OpenMAIC")
    parser.add_argument("--openmaic-node-sha256", help="expected lowercase SHA-256 of that Node executable")
    parser.add_argument("--openmaic-node-license", type=Path, help="explicit Node license file")
    parser.add_argument("--lmstudio-sdk-dir", type=Path,
                        help="prepared locked LM Studio SDK installation to include with the app-local Node runtime")
    parser.add_argument("--run-id")
    parser.add_argument("--storage-purpose")
    parser.add_argument("--storage-sharing")
    parser.add_argument("--storage-retention-reason")
    parser.add_argument("--storage-generated-bytes", type=int,
                        help="positive projected generated bytes for uv/build; always checked against fixed checkpoint")
    parser.add_argument("--ci-runtime-checkpoint", type=Path,
                        help="explicit singleton checkpoint initialized for this isolated CI job; not a local override")
    args = parser.parse_args()
    openmaic = (args.openmaic_node_dir, args.openmaic_node, args.openmaic_node_sha256,
                args.openmaic_node_license)
    if args.webview2_runtime is not None or args.webview2_manifest is not None:
        if not args.backend_candidate or args.webview2_runtime is None or args.webview2_manifest is None:
            parser.error("fixed WebView2 requires --backend-candidate, --webview2-runtime and --webview2-manifest")
    if args.lmstudio_sdk_dir is not None and not (args.backend_candidate and any(openmaic)):
        parser.error("--lmstudio-sdk-dir requires a backend candidate with an OpenMAIC Node donor")
    if any(value is not None for value in openmaic):
        if not args.backend_candidate:
            parser.error("OpenMAIC inputs require --backend-candidate")
        if args.openmaic_node_dir is not None and any(
                value is not None for value in openmaic[1:]):
            parser.error("use either --openmaic-node-dir or the explicit Node file, SHA-256 and license")
        if args.openmaic_node_dir is None and not all(
                value is not None for value in openmaic[1:]):
            parser.error("OpenMAIC requires --openmaic-node, --openmaic-node-sha256 and --openmaic-node-license")
    if args.workers is not None and args.core is None:
        parser.error("--workers requires --core")
    if args.core_only and args.core is None:
        parser.error("--core-only requires --core")
    if not args.core_only and args.repository is None:
        parser.error("--repository is required unless --core-only is given")
    if args.repository is not None:
        args.repository = runtime_paths.safe_path(args.repository)
    destination = runtime_paths.safe_path(args.destination)
    context = None
    if args.run_id:
        context = {"paths": runtime_paths.layout(args.repository or Path(__file__).resolve().parents[2], args.run_id), "purpose": args.storage_purpose,
                   "sharing": args.storage_sharing, "retention_reason": args.storage_retention_reason}
    if args.ci_runtime_checkpoint is not None:
        if context is None or args.core_only:
            parser.error("--ci-runtime-checkpoint requires --run-id and a runtime generation path")
        context["ci_checkpoint"] = args.ci_runtime_checkpoint
    if args.backend_candidate:
        if args.core is None or args.repository is None or args.core_only:
            parser.error("--backend-candidate requires --repository and --core, without --core-only")
        print(prepare_backend_candidate(
            repository=args.repository, destination=destination, core=args.core,
            vc_runtime=args.vc_runtime,
            webview2_runtime=args.webview2_runtime, webview2_manifest=args.webview2_manifest,
            openmaic_node_dir=args.openmaic_node_dir,
            openmaic_node=args.openmaic_node, openmaic_node_sha256=args.openmaic_node_sha256,
            openmaic_node_license=args.openmaic_node_license,
            lmstudio_sdk_dir=args.lmstudio_sdk_dir,
            storage_context=context, storage_generated_bytes=args.storage_generated_bytes,
            asr_model=args.asr_model or declared_asr_model(args.repository)))
        return 0
    # Placing the Core beside an already-prepared runtime must not reinstall the runtime:
    # the install resolves and builds the whole locked dependency set, and a packaging step
    # that only needs to copy one executable should not pay for that or risk changing it.
    if args.core_only:
        print(install_core(
            destination=destination,
            core=args.core,
            workers=args.workers,
            candidate_root=args.candidate_root,
            storage_context=context,
        ))
        return 0
    staged_python = prepare_bundle_runtime(repository=args.repository, destination=destination,
        storage_context=context, storage_generated_bytes=args.storage_generated_bytes)
    if args.core is not None:
        install_core(destination=destination, core=args.core, workers=args.workers, storage_context=context)
    print(staged_python)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except growth.portable.GrowthReviewRequiredError as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(2) from error
