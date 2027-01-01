"""One project-local development environment for shell, CI and pytest callers.

This is environment routing and evidence, not an operating-system sandbox.
Never changes HOME, provider configuration, product workspaces or toolchain homes.
"""

from __future__ import annotations

import argparse
import atexit
import hashlib
import json
import os
import re
import signal
import stat
import subprocess
import sys
import threading
import time
import uuid
from contextlib import contextmanager, suppress
from datetime import datetime, timezone
from pathlib import Path


def git(root: Path, *args: str) -> str:
    return subprocess.check_output(
        ["git", "-C", str(root), *args], text=True, encoding="utf-8"
    ).strip()


def safe_path(path: Path) -> Path:
    """Reject links/junctions before resolving; never follow a redirected ancestor."""
    raw = os.fspath(path)
    # POSIX treats Windows drive and UNC/verbatim paths as relative. Check
    # their original spelling before abspath prepends the working directory.
    if raw.startswith("\\\\") or re.match(r"^[EF]:[\\/]", raw, flags=re.IGNORECASE):
        raise ValueError("protected drive or UNC development root")
    path = Path(os.path.abspath(path))
    if path.drive.upper() in {"E:", "F:"} or str(path).startswith("\\\\"):
        raise ValueError("protected drive or UNC development root")
    for part in (*reversed(path.parents), path):
        try:
            info = part.lstat()
        except FileNotFoundError:
            continue
        if stat.S_ISLNK(info.st_mode) or (
            getattr(info, "st_file_attributes", 0)
            & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)
        ):
            raise ValueError(f"linked development path rejected: {part}")
    return path


def owners(root: Path) -> tuple[Path, Path]:
    """Return (storage_owner, source_owner) for an exact Git worktree root.

    ``storage_owner`` is the canonical project root beside the Git common
    directory. All shared development storage (runs, caches, checkpoints and
    evidence) belongs to that root. ``source_owner`` is the real checkout whose
    HEAD/tree/dirty fingerprint and run identity are being measured; a linked
    worktree is therefore a distinct source of one shared project.
    """
    root = safe_path(root)
    if Path(git(root, "rev-parse", "--show-toplevel")).resolve() != root.resolve():
        raise ValueError("caller must name the exact Git worktree root")
    common = Path(git(root, "rev-parse", "--path-format=absolute", "--git-common-dir"))
    return safe_path(common.parent), root


def layout(root: Path, run_id: str | None = None) -> dict[str, Path]:
    root = safe_path(root)
    owner, source_owner = owners(root)
    default = owner / ".project-local"
    dev = safe_path(Path(os.environ.get("ARCHEAXIS_DEV_ROOT", str(default))))
    # External-root adoption requires a separate reviewed ownership configuration.
    if dev != default:
        raise ValueError("ARCHEAXIS_DEV_ROOT must equal this project's .project-local")
    ignored = subprocess.run(
        ["git", "-C", str(owner), "check-ignore", "-q", "--", ".project-local/"],
        check=False,
    )
    if ignored.returncode:
        raise ValueError("development root must be Git-ignored before use")
    identity = hashlib.sha256(str(root).casefold().encode()).hexdigest()[:10]
    run_id = run_id or uuid.uuid4().hex[:12]
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", run_id):
        raise ValueError("invalid run ID")
    run = dev / "runs" / identity / run_id
    paths = {"root": root, "source_owner": source_owner, "storage_owner": owner,
             "dev": dev, "run": run,
             "tmp": run / "tmp", "logs": run / "logs",
             "artifacts": run / "artifacts", "cache": dev / "cache",
             "build": dev / "build" / identity}
    paths["frontend_dist"] = paths["artifacts"] / "frontend-dist"
    paths["tauri_config"] = paths["tmp"] / "tauri-build.json"
    # Main checkout shares the checked-in bare Cargo target; linked worktrees
    # retain independent outputs. Historical caches require an explicit reviewed
    # cleanup manifest; preservation does not exempt them from storage budgets.
    paths["cargo_build"] = (dev / "build" / "cargo" if root == owner
                            else paths["build"] / "cargo")
    paths["tauri_build"] = (dev / "build" / "tauri" if root == owner
                            else paths["build"] / "tauri")
    for path in paths.values():
        safe_path(path)
    return paths


def _indexed_external_root(repo_root: Path | None) -> str:
    """The root the tracked index records, when that path actually exists.

    The operator's environment stays authoritative. This is only a fallback, so a host
    whose root is recorded but not exported stops silently skipping the tests that need
    it -- nine tool-backed format cases were being skipped here for exactly that reason.
    A recorded path that is not a directory is ignored, so CI is unaffected.
    """
    if repo_root is None:
        return ""
    index = repo_root / "config" / "environment" / "external-resources-index.json"
    try:
        recorded = json.loads(index.read_text(encoding="utf-8")).get("external_root")
    except (OSError, ValueError):
        return ""
    if isinstance(recorded, str) and recorded.strip() and Path(recorded).is_dir():
        return recorded.strip()
    return ""


def _declared_resolver(repo_root: Path | None):
    """The worker tool resolver, loaded by file path from the tree being launched.

    `services/python-workers/tool_paths.py` is the single place the declaration is read.
    This loader used to derive tool paths itself, and named a Rust root
    (`toolchains/rust`) that the manifest (`10-toolchains/cargo/bin/rustc.exe`) and
    `scripts/ci/cargo_test.bat` (`RUSTUP_HOME` under `ARCHEAXIS_RUST_TOOLCHAINS`) did not
    name — three roots for one tool, and only the ones nobody declared were the ones that
    actually worked. Reading the declaration is now the only way discovery happens, so a
    path that is not declared cannot be exported by accident.
    """
    root = repo_root or Path(__file__).resolve().parents[2]
    module_path = root / "services" / "python-workers" / "tool_paths.py"
    if not module_path.is_file():
        return None
    import importlib.util

    spec = importlib.util.spec_from_file_location("dev_tool_paths", module_path)
    if spec is None or spec.loader is None:
        return None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# Variables a resource may need for *its own* child process but that must never be set on
# every child this launcher spawns. `HOME` is the live case: antiword only finds its character
# maps in `$HOME/.antiword`, so the mapping directory's parent is handed to that engine by the
# conversion worker, and the docstring rule "never changes HOME" still holds here.
GLOBAL_ENV_DENYLIST = frozenset({
    "HOME", "USERPROFILE", "PATH", "TMP", "TEMP", "TMPDIR", "HOMEDRIVE", "HOMEPATH",
    # `CARGO_HOME` is the dependency cache this launcher routes to the project's own cache
    # directory a few lines below, and `scripts/ci/cargo_test.bat` derives the toolchain's
    # CARGO_HOME from `ARCHEAXIS_RUST_TOOLCHAINS` on its own. Exporting the declared value here
    # would silently move every Rust build onto the shared registry, so the declaration stays
    # available to probes and consumers while the launcher keeps its own cache routing.
    "CARGO_HOME",
})

# Resources whose consumers look them up by bare name (a worker calling `tesseract`, a shell
# calling `cargo`), so their declared directory belongs first on the child PATH.
# Promote existing entries too: a stale shim earlier on PATH must not shadow them.
PATH_LOOKUP_RESOURCES = ("tesseract", "ffmpeg")


def external_toolchain(repo_root: Path | None = None, run_tmp: Path | None = None) -> dict[str, str]:
    """Environment for the declared external toolchain, read from the declaration.

    `ARCHEAXIS_MSVC_VCVARS` and `ARCHEAXIS_RUST_TOOLCHAINS` are what the tracked Rust
    entry point `scripts/ci/cargo_test.bat` reads, and the OCR workers need tesseract
    on `PATH` with a `TESSDATA_PREFIX` that exists. This host has all of them under the
    registered external root, but nothing wired them together, so `cargo test` failed
    with ``linker `link.exe` not found`` and an OCR worker failed with
    ``AAK-WORKER-003`` even though every tool was installed. Discovery is deliberately
    conditional: with no registered root, or with a path that does not exist, nothing
    is set and CI is unaffected. A variable that is already set always wins, except
    `PATH`, where declared native directories are promoted without duplicate entries.
    """
    root_text = ""
    for name in ("OS_EXTERNAL_CONFIG", "ARCHEAXIS_EXTERNAL_ROOT"):
        root_text = os.environ.get(name, "").strip()
        if root_text:
            break
    if not root_text:
        root_text = _indexed_external_root(repo_root)
    if not root_text:
        return {}
    root = Path(root_text)
    if not root.is_dir():
        return {}
    discovered: dict[str, str] = {}
    # Give the child the root variable as well: the worker tool resolver reads it to locate
    # a declared ffmpeg, and without it the windowed and OCR cases skip rather than run.
    if not os.environ.get("ARCHEAXIS_EXTERNAL_ROOT", "").strip():
        discovered["ARCHEAXIS_EXTERNAL_ROOT"] = str(root)
    resolver = _declared_resolver(repo_root)
    if resolver is None:
        # No resolver to read the declaration with: the root is still correct to export, and
        # nothing else may be invented. A run tree without `services/python-workers/tool_paths.py`
        # gets a named root and no tool bindings, rather than a guessed layout.
        return discovered

    def usable(variable: str, value: str) -> bool:
        """An inherited value counts only when the location it names really exists."""
        if variable in {"ARCHEAXIS_MSVC_VCVARS"}:
            return Path(value).is_file()
        return bool(value.strip()) and (Path(value).is_file() or Path(value).is_dir())

    for name in resolver.declared_names():
        for variable, value in resolver.required_environment(name, root=root).items():
            if variable in GLOBAL_ENV_DENYLIST:
                continue
            inherited = os.environ.get(variable, "").strip()
            if inherited and usable(variable, inherited):
                continue
            discovered[variable] = value

    msvc = resolver.declared_location("msvc", root=root)
    if msvc and not Path(os.environ.get("ARCHEAXIS_MSVC_VCVARS", "")).is_file():
        discovered["ARCHEAXIS_MSVC_VCVARS"] = msvc

    # One Rust binding, shared with the manifest and cargo_test.bat: the declared rustc/cargo
    # live in `<root>/toolchains/rust/cargo/bin`, `RUSTUP_HOME` comes from the declaration, and
    # `ARCHEAXIS_RUST_TOOLCHAINS` is the directory holding both `cargo/` and `rustup/` — exactly
    # the contract cargo_test.bat:45-53 expands into `%ARCHEAXIS_RUST_TOOLCHAINS%\cargo` and
    # `\rustup`. `RUSTUP_HOME` is not decoration: without it the declared rustc dies with
    # ``Missing manifest in toolchain`` while the neighbouring cargo proxy quietly answers a
    # *different* version from the host default.
    rust_location = resolver.declared_location("rust", root=root)
    rust_rustup = discovered.get("RUSTUP_HOME") or os.environ.get("RUSTUP_HOME", "").strip()
    if rust_location and rust_rustup:
        common = Path(rust_location).parents[2]          # <root>/toolchains/rust (holds cargo/ and rustup/)
        if (Path(rust_rustup).parent == common
                and (common / "cargo" / "bin" / "cargo.exe").is_file()):
            inherited_rust = os.environ.get("ARCHEAXIS_RUST_TOOLCHAINS", "").strip()
            if not (inherited_rust and (Path(inherited_rust) / "cargo" / "bin" / "cargo.exe").is_file()):
                discovered["ARCHEAXIS_RUST_TOOLCHAINS"] = str(common)

    existing_path = os.environ.get("PATH", "")
    # The scoop shims on this host are stale - they point at a sibling `toolchains`
    # tree that does not exist, so a shim is present but cannot start its target. The
    # application trees themselves are intact, so expose those instead of the shims.
    declared_directories: list[str] = []
    for name in PATH_LOOKUP_RESOURCES:
        located = resolver.declared_location(name, root=root)
        if located:
            declared_directories.append(str(Path(located).parent))
    if rust_location:
        cargo_bin = str(Path(rust_location).parent)
        if (Path(cargo_bin) / "cargo.exe").is_file():
            declared_directories.append(cargo_bin)
    if declared_directories:
        def path_key(value: str) -> str:
            return os.path.normcase(os.path.normpath(value))

        prepend: list[str] = []
        declared_keys: set[str] = set()
        for directory in declared_directories:
            key = path_key(directory)
            if key not in declared_keys:
                prepend.append(directory)
                declared_keys.add(key)
        tail = [entry for entry in existing_path.split(os.pathsep)
                if path_key(entry) not in declared_keys] if existing_path else []
        child_path = os.pathsep.join([*prepend, *tail])
        if child_path != existing_path:
            discovered["PATH"] = child_path

    # The resource probe sample (a rendered OCR image the engine reads back) belongs to this
    # run, not to the machine temp, so a verification step cannot leave task-scoped residue.
    probe_tmp = run_tmp if run_tmp is not None else os.environ.get("ARCHEAXIS_RUN_TMP", "").strip()
    if probe_tmp:
        directory = Path(probe_tmp) if isinstance(probe_tmp, str) else probe_tmp
        # An explicitly named run directory is created by the consumer (`mkdir(parents=True)`),
        # so it is not required to exist yet here; an inherited string is checked.
        if (run_tmp is not None or directory.is_dir()) and not os.environ.get(
                "ARCHEAXIS_RESOURCE_PROBE_WORKDIR", ""):
            discovered["ARCHEAXIS_RESOURCE_PROBE_WORKDIR"] = str(directory / "resource-probe")

    return discovered


PRIVATE_SOURCE_PARTS = frozenset({
    '.codex', '.dsh', '.hermes', '.zcode', '.ssh', '.aws', '.azure',
    '.gnupg', '.claude', '.agents', '.npmrc', '.pypirc', '.netrc', '.hilo',
    'credentials', 'keychain', 'agent-private', 'private-agent-state',
})


# Example templates are public by definition: they carry key names and empty or
# placeholder values, never a usable credential. The complete donor snapshots
# absorbed on 2026-11-05 include their upstream `.env.example`; a value-bearing
# file such as `.env`, `.env.local` or `.env.production` stays protected by the
# `.env*` rule below and is still refused before any read.
PUBLIC_ENV_TEMPLATES = frozenset({'.env.example'})


def private_source_path(relative: Path) -> bool:
    """Path spelling only; never stat/read protected state to classify it."""
    return relative.as_posix().casefold() == 'test-results.log' or any(
        part.casefold() in PRIVATE_SOURCE_PARTS
        or (part.casefold().startswith('.env')
            and part.casefold() not in PUBLIC_ENV_TEMPLATES) for part in relative.parts)


def _private_diff_exclusions() -> tuple[str, ...]:
    # Exclude before Git constructs a binary diff, not after reading its output.
    return (':(top,icase,exclude)test-results.log',) + tuple(
                 pattern for part in sorted(PRIVATE_SOURCE_PARTS | {'.env*'})
                 for pattern in (f':(glob,icase,exclude)**/{part}',
                                 f':(glob,icase,exclude)**/{part}/**'))


def worktree_identity(root: Path) -> tuple[bool, str]:
    """Identity of public working source; private runtime state is not source.

    Keep all Git access behind git() so callers can stub that single boundary.
    Tracked protected paths are an error: neither read nor silently qualify them.
    Untracked .hilo runtime files are excluded without opening them. Other
    protected untracked paths keep the existing explicit refusal behavior.
    """
    tracked = filter(None, git(root, 'ls-files', '--cached', '-z').split('\0'))
    for name in tracked:
        relative = Path(name)
        if relative.is_absolute() or '..' in relative.parts or private_source_path(relative):
            raise ValueError('protected source path cannot be included in run identity')
        # Reject tracked reparse points before Git can inspect working bytes.
        safe_path(root / relative)
    names = sorted(filter(None, git(root, 'ls-files', '--others',
                                    '--exclude-standard', '-z').split('\0')))
    public_files = []
    for name in names:
        relative = Path(name)
        if relative.is_absolute() or '..' in relative.parts:
            raise ValueError('protected source path cannot be included in run identity')
        if private_source_path(relative):
            if any(part.casefold() == '.hilo' for part in relative.parts):
                continue
            raise ValueError('protected source path cannot be included in run identity')
        path = safe_path(root / relative)
        path.relative_to(root.absolute())
        public_files.append((name, path))
    diff = git(root, 'diff', 'HEAD', '--binary', '--', '.', *_private_diff_exclusions())
    digest = hashlib.sha256()
    digest.update(diff.encode('utf-8', 'surrogateescape'))
    for name, path in public_files:
        digest.update(name.encode('utf-8', 'surrogateescape'))
        if path.is_file():
            digest.update(str(path.stat().st_size).encode('ascii'))
            with path.open('rb') as source:
                for block in iter(lambda: source.read(1024 * 1024), b''):
                    digest.update(block)
    return bool(diff) or bool(public_files), digest.hexdigest()


def pytest_basetemp(paths: dict[str, Path]) -> Path:
    """Pytest scratch belongs to task-runtime, not to run evidence.

    `tmp_path` fixtures accumulate for the whole suite. Putting them under
    `runs/` made the `runs` growth budget measure mostly disposable test
    scratch (the full Python suite exceeded 2 GB) and blocked the layout
    contract. The suite's TMP/TEMP and pycache already sit inside the launcher
    run, so callers that require output inside `ARCHEAXIS_RUN_ROOT` declare it
    explicitly instead of inheriting pytest's placement. The complete launcher
    identity prevents two linked worktrees using the same run ID from sharing
    a basetemp, which pytest treats as disposable.
    """
    dev_root = safe_path(paths["dev"])
    run = safe_path(paths["run"])
    parts = run.relative_to(dev_root).parts
    if (len(parts) != 3 or parts[0] != "runs"
            or not re.fullmatch(r"[0-9a-f]{10}", parts[1])
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", parts[2])):
        raise ValueError("invalid pytest run identity")
    return safe_path(dev_root / "task-runtime" / "pytest-tmp" / f"basetemp-{parts[1]}-{parts[2]}")


def new_pytest_basetemp(paths: dict[str, Path]) -> Path:
    """Do not hand an existing directory (including abandoned scratch) to pytest."""
    path = pytest_basetemp(paths)
    try:
        path.lstat()
    except FileNotFoundError:
        return path
    raise ValueError("pytest basetemp already exists; preserve it and use a fresh run ID")


def pytest_scratch_receipt(paths: dict[str, Path], path: Path) -> dict:
    return {"planned_path": path.relative_to(paths["dev"]).as_posix(),
            "retention": "REVIEW_ONLY",
            "automatic_deletion": False}


def _framework_alias_target(executable: Path, framework: Path, version: str) -> Path:
    """Resolve only known aliases of our already-running framework interpreter.

    The production caller fixes the versioned framework root. This helper
    never accepts a user-supplied search path or arbitrary environment value.
    """
    bin_dir = framework / "bin"
    leaf = framework / "Resources/Python.app/Contents/MacOS/Python"
    aliases = {bin_dir / name for name in ("python", "python3", f"python{version}")}
    allowed = aliases | {leaf}
    if executable not in aliases:
        raise ValueError("unexpected framework Python alias")
    seen = set()
    target = executable
    while True:
        safe_path(target.parent)
        if target in seen or target not in allowed:
            raise ValueError("framework Python alias escaped or looped")
        seen.add(target)
        if not target.is_symlink():
            break
        link = target.readlink()
        if link.is_absolute():
            candidate = link
        elif target.parent == bin_dir and link.as_posix() in {
            "python", "python3", f"python{version}",
            "../Resources/Python.app/Contents/MacOS/Python",
        }:
            candidate = Path(os.path.abspath(target.parent / link))
        else:
            raise ValueError("unexpected framework Python link target")
        if candidate not in allowed:
            raise ValueError("framework Python link escaped versioned root")
        target = candidate
    target = safe_path(target)
    if not target.is_file() or not os.access(target, os.X_OK) or not os.path.samefile(executable, target):
        raise ValueError("framework Python target is not the running executable")
    return target


_FRONTEND_PYTHON_IDENTITY_CODE = (
    "import json,os,sys,sysconfig;"
    "print(json.dumps({'executable':sys.executable,'version':list(sys.version_info),"
    "'implementation':sys.implementation.name,'cache_tag':sys.implementation.cache_tag,"
    "'abiflags':getattr(sys,'abiflags',''),'machine':os.uname().machine,"
    "'prefix':sys.prefix,'base_prefix':sys.base_prefix,'exec_prefix':sys.exec_prefix,"
    "'base_exec_prefix':sys.base_exec_prefix,'paths':{k:sysconfig.get_path(k)"
    " for k in ('stdlib','platstdlib','purelib','platlib','scripts')}}))"
)


def _framework_python_identity(target: Path) -> None:
    """Refuse a canonical spelling if it changes the launched Python context."""
    import sysconfig

    expected = {
        "executable": str(target), "version": list(sys.version_info),
        "implementation": sys.implementation.name,
        "cache_tag": sys.implementation.cache_tag,
        "abiflags": getattr(sys, "abiflags", ""), "machine": os.uname().machine,
        "prefix": sys.prefix, "base_prefix": sys.base_prefix,
        "exec_prefix": sys.exec_prefix, "base_exec_prefix": sys.base_exec_prefix,
        "paths": {k: sysconfig.get_path(k)
                  for k in ("stdlib", "platstdlib", "purelib", "platlib", "scripts")},
    }
    try:
        actual = json.loads(subprocess.check_output(
            [str(target), "-I", "-B", "-c", _FRONTEND_PYTHON_IDENTITY_CODE],
            text=True, encoding="utf8", timeout=15, stderr=subprocess.DEVNULL))
    except (OSError, subprocess.SubprocessError, ValueError) as error:
        raise ValueError("canonical framework Python identity unavailable") from error
    if actual != expected:
        raise ValueError("canonical framework Python changed interpreter identity")


def frontend_python_executable() -> str:
    # Never flatten venv links: invoking their base Python can change installed
    # dependency resolution. Non-framework and other OS paths also keep the
    # original behavior; Node's strict path validation remains unchanged.
    executable = sys.executable
    if (sys.platform != "darwin" or sys.prefix != sys.base_prefix
            or sys.implementation.name != "cpython"):
        return executable
    version = f"{sys.version_info.major}.{sys.version_info.minor}"
    framework = Path("/Library/Frameworks/Python.framework/Versions") / version
    raw = Path(executable)
    if (Path(sys.base_prefix) != framework or raw.parent != framework / "bin"
            or raw.name not in {"python", "python3", f"python{version}"}):
        return executable
    safe_path(raw.parent)
    if not raw.is_symlink():
        return executable
    physical = _framework_alias_target(raw, framework, version)
    _framework_python_identity(physical)
    return str(physical)


def environment(paths: dict[str, Path]) -> dict[str, str]:
    cache, build = paths["cache"], paths["build"]
    dirty, patch_sha256 = worktree_identity(paths["root"])
    result = {
        "ARCHEAXIS_DEV_ROOT": str(paths["dev"]),
        "ARCHEAXIS_RUN_ROOT": str(paths["run"]),
        "ARCHEAXIS_SOURCE_COMMIT": git(paths["root"], "rev-parse", "HEAD"),
        "ARCHEAXIS_SOURCE_TREE": git(paths["root"], "rev-parse", "HEAD^{tree}"),
        # Must travel with the commit: a consumer that reads only the commit cannot
        # tell a committed qualification from a local working state.
        "ARCHEAXIS_SOURCE_DIRTY": "1" if dirty else "0",
        "ARCHEAXIS_SOURCE_PATCH_SHA256": patch_sha256,
        "ARCHEAXIS_WORKTREE_ROOT": str(paths["root"]),
        "ARCHEAXIS_SOURCE_OWNER": str(paths.get("source_owner", paths["root"])),
        "ARCHEAXIS_STORAGE_OWNER": str(paths.get("storage_owner", paths["root"])),
        "ARCHEAXIS_RUN_ID": paths["run"].name,
        "ARCHEAXIS_PYTHON": frontend_python_executable(),
        "VNEXT_RECEIPT_OUT": str(paths["artifacts"] / "vnext-journey.json"),
        "ARCHEAXIS_BUILD_ROOT": str(build),
        "ARCHEAXIS_FRONTEND_DIST": str(paths["frontend_dist"]),
        "ARCHEAXIS_TAURI_CONFIG": str(paths["tauri_config"]),
        "TMP": str(paths["tmp"]), "TEMP": str(paths["tmp"]),
        "TMPDIR": str(paths["tmp"]),
        # An absolute Python script gets its own directory as ``sys.path[0]``;
        # expose the exact checkout root so imports such as ``shared`` and
        # ``app`` do not depend on an editable install or the caller's cwd.
        # Replace, rather than append to, an inherited PYTHONPATH so stale
        # checkouts and foreign modules cannot mask the current source tree.
        "PYTHONPATH": str(paths["root"]),
        "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1",
        "PYTHONIOENCODING": "utf-8",
        "PYTHONPYCACHEPREFIX": str(paths["run"] / "pycache"),
        "UV_CACHE_DIR": str(cache / "uv"),
        "UV_PROJECT_ENVIRONMENT": str(build / "venv"),
        "PIP_CACHE_DIR": str(cache / "pip"),
        "npm_config_cache": str(cache / "npm"),
        "PLAYWRIGHT_BROWSERS_PATH": str(cache / "playwright"),
        "CARGO_TARGET_DIR": str(paths["cargo_build"]),
        "ARCHEAXIS_CARGO_CORE_TARGET_DIR": str(paths["cargo_build"]),
        "ARCHEAXIS_CARGO_TAURI_TARGET_DIR": str(paths["tauri_build"]),
        # Retain reusable compiled dependencies, without accumulating per-edit
        # incremental object archives in this project's long-lived worktrees.
        "CARGO_INCREMENTAL": "0",
        "CARGO_HOME": str(cache / "cargo"),
        "NUGET_PACKAGES": str(cache / "nuget"),
        "NUGET_HTTP_CACHE_PATH": str(cache / "nuget-http"),
        "NUGET_PLUGINS_CACHE_PATH": str(cache / "nuget-plugins"),
        "NUGET_SCRATCH": str(paths["tmp"] / "nuget-scratch"),
        "DOTNET_CLI_HOME": str(paths["run"] / "dotnet"),
        "DOTNET_CLI_TELEMETRY_OPTOUT": "1",
        "DOTNET_SKIP_FIRST_TIME_EXPERIENCE": "1",
        "DOTNET_GENERATE_ASPNET_CERTIFICATE": "false",
        "DOTNET_CLI_UI_LANGUAGE": "en-US",
        "MSBUILDTERMINALLOGGER": "off",
    }
    for name, value in result.items():
        if name.endswith(("_DIR", "_ROOT", "_PATH", "_HOME", "_PACKAGES")) or name in (
            "TMP", "TEMP", "TMPDIR", "PYTHONPYCACHEPREFIX", "npm_config_cache",
            "UV_PROJECT_ENVIRONMENT",
            "NUGET_SCRATCH",
        ):
            safe_path(Path(value))
    # Applied after the validation above: the registered external root is a real
    # absolute path outside the checkout, and an already-set operator value wins.
    result.update(external_toolchain(paths["root"], paths["tmp"]))
    return result


def tauri_overlay(paths: dict[str, Path]) -> dict[str, dict[str, str]]:
    """Tauri parses a Windows drive path as a URL; use a directory-relative spelling."""
    directory = os.path.relpath(paths["frontend_dist"], paths["root"] / "src-tauri")
    if Path(directory).is_absolute() or ":" in directory:
        raise ValueError("Tauri frontend directory must be relative to its manifest")
    return {"build": {"frontendDist": directory.replace(os.sep, "/")}}


RUN_RETENTION_SCHEMA = "aaos.run-retention/v1"
RUN_LEDGER_SCHEMA = "aaos.run-ledger/v1"
_THREAD_LOCKS: dict[str, threading.Lock] = {}
_THREAD_LOCKS_GUARD = threading.Lock()
_PENDING_RUNS: dict[str, dict[str, Path]] = {}


def _utcnow() -> str:
    return datetime.now(timezone.utc).isoformat()


def atomic_write_json(path: Path, value) -> Path:
    """Replace one JSON file atomically; never write a partial shared ledger/index."""
    target = safe_path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(f".{target.name}.{os.getpid()}.{uuid.uuid4().hex}.tmp")
    try:
        with temporary.open("x", encoding="utf-8", newline="\n") as output:
            json.dump(value, output, ensure_ascii=False, indent=2)
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, target)
    finally:
        with suppress(FileNotFoundError):
            temporary.unlink()
    return target


@contextmanager
def file_lock(path: Path, *, timeout: float = 30.0):
    """Serialise a project-local JSON transaction with OS file locks and threads."""
    path = safe_path(path)
    key = os.path.normcase(str(path))
    with _THREAD_LOCKS_GUARD:
        thread_lock = _THREAD_LOCKS.setdefault(key, threading.Lock())
    deadline = time.monotonic() + timeout
    with thread_lock:
        while True:
            try:
                path.parent.mkdir(parents=True, exist_ok=True)
                handle = path.open("a+b")
                break
            except (PermissionError, FileExistsError):
                # Windows can transiently refuse creating a shared lock file while
                # sibling processes create the same parent directory and file.
                if os.name != "nt" or time.monotonic() >= deadline:
                    raise
                time.sleep(0.01)
        with handle:
            if os.fstat(handle.fileno()).st_size == 0:
                handle.write(b"\0")
                handle.flush()
            if os.name == "nt":
                import msvcrt
                while True:
                    handle.seek(0)
                    try:
                        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                        break
                    except OSError:
                        if time.monotonic() >= deadline:
                            raise TimeoutError(f"timed out waiting for lock {path}")
                        time.sleep(0.01)
                try:
                    yield
                finally:
                    handle.seek(0)
                    msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                while True:
                    try:
                        fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                        break
                    except OSError:
                        if time.monotonic() >= deadline:
                            raise TimeoutError(f"timed out waiting for lock {path}")
                        time.sleep(0.01)
                try:
                    yield
                finally:
                    fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


def _windows_pid_state(pid: int, kernel, last_error) -> str:
    """Windows wait result is authoritative; failure isn't evidence of exit."""
    # SYNCHRONIZE is sufficient for a zero-time wait, without process mutation.
    handle = kernel.OpenProcess(0x00100000, False, pid)
    if not handle:
        return "dead" if last_error() == 87 else "unknown"
    try:
        result = kernel.WaitForSingleObject(handle, 0)
        if result == 0:
            return "dead"
        if result == 258:
            return "alive"
        return "unknown"
    finally:
        kernel.CloseHandle(handle)


def process_state(pid) -> str:
    """Return alive/dead/unknown without modifying or terminating processes."""
    if type(pid) is not int or pid <= 0:
        return "unknown"
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel.OpenProcess.restype = wintypes.HANDLE
        kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        kernel.WaitForSingleObject.restype = wintypes.DWORD
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        return _windows_pid_state(pid, kernel, ctypes.get_last_error)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return "dead"
    except (PermissionError, OverflowError, OSError):
        return "unknown"
    return "alive"


def _ledger_owner(paths: dict[str, Path]) -> str:
    return str(paths.get("storage_owner", paths["root"]))


def run_key(paths: dict[str, Path]) -> str:
    return paths["run"].relative_to(paths["dev"]).as_posix()


def task_runtime_directory(paths: dict[str, Path]) -> Path:
    return safe_path(paths["dev"] / "task-runtime")


def ledger_path(paths: dict[str, Path]) -> Path:
    return task_runtime_directory(paths) / "run-ledger.json"


def _new_ledger(paths: dict[str, Path]) -> dict:
    return {"schema": RUN_LEDGER_SCHEMA, "owner": _ledger_owner(paths), "runs": {}}


def read_ledger(paths: dict[str, Path]) -> dict:
    path = ledger_path(paths)
    if not path.exists():
        return _new_ledger(paths)
    value = json.loads(safe_path(path).read_text(encoding="utf-8"))
    if (not isinstance(value, dict) or value.get("schema") != RUN_LEDGER_SCHEMA
            or not isinstance(value.get("runs"), dict)):
        raise ValueError("invalid project run ledger")
    if value.get("owner") != _ledger_owner(paths):
        raise ValueError("run ledger belongs to another project storage owner")
    return value


@contextmanager
def ledger_transaction(paths: dict[str, Path]):
    """Read-modify-write the shared owner ledger under an OS file lock."""
    directory = task_runtime_directory(paths)
    lock = directory / "run-ledger.lock"
    with file_lock(lock):
        ledger = read_ledger(paths)
        yield ledger
        ledger["updated_at"] = _utcnow()
        atomic_write_json(ledger_path(paths), ledger)


def _run_metadata(paths: dict[str, Path]) -> dict | None:
    path = paths["run"] / "run-metadata.json"
    try:
        raw = safe_path(path).read_bytes()
    except FileNotFoundError:
        return None
    return json.loads(raw)


def _register_run(paths: dict[str, Path], metadata: dict) -> None:
    if "dev" not in paths:
        return
    key = run_key(paths)
    with ledger_transaction(paths) as ledger:
        ledger["runs"][key] = {
            "run_id": metadata["run_id"],
            "worktree_root": metadata["worktree_root"],
            "source_owner": metadata["source_owner"],
            "storage_owner": metadata["storage_owner"],
            "task": metadata["task"],
            "status": "active",
            "retention": metadata["retention"],
            "automatic_deletion": False,
            "exit_code": None,
            "pid": metadata["pid"],
            "lease_id": metadata["lease"]["id"],
            "lease_state": "active",
            "created_at": metadata["created_at"],
            "heartbeat_at": metadata["heartbeat"]["at"],
            "finished_at": None,
            "source_commit": metadata["source_commit"],
            "source_tree": metadata.get("source_tree"),
            "source_patch_sha256": metadata["source_patch_sha256"],
        }
        if "pytest_scratch" in metadata:
            ledger["runs"][key]["pytest_scratch"] = metadata["pytest_scratch"]
    _PENDING_RUNS[key] = dict(paths)


def prepare(paths: dict[str, Path], *, pytest_only: bool = False,
            task: str = "dev command", regenerable: bool = True,
            pytest_scratch: Path | None = None) -> dict[str, str]:
    if pytest_scratch is not None and pytest_scratch != new_pytest_basetemp(paths):
        raise ValueError("pytest scratch does not belong to this launcher run")
    values = environment(paths)
    # A linked checkout can live on a different drive from the shared run root.
    # Pytest needs the run directory, not a Tauri manifest. Builds must still
    # validate the relative directory before allocating an otherwise empty run.
    if pytest_only and paths["root"].drive.casefold() != paths["frontend_dist"].drive.casefold():
        overlay = None
        values.pop("ARCHEAXIS_TAURI_CONFIG", None)
        values.pop("ARCHEAXIS_FRONTEND_DIST", None)
    else:
        overlay = tauri_overlay(paths)
    # Exclusive run allocation prevents two callers from sharing writable results.
    paths["run"].mkdir(parents=True, exist_ok=False)
    for key in ("tmp", "logs", "artifacts", "cache", "build"):
        paths[key].mkdir(parents=True, exist_ok=True)
    if overlay is not None:
        with paths["tauri_config"].open("x", encoding="utf-8", newline="\n") as output:
            json.dump(overlay, output)
            output.write("\n")
    # Every new run has an explicit task, lease and active lifecycle record in
    # the shared owner ledger. Old/unclassified directories remain preserved.
    now = _utcnow()
    lease_id = uuid.uuid4().hex
    metadata = {
        "schema": RUN_RETENTION_SCHEMA,
        "owner": "ArcheAxis-Knowledge-OS",
        "worktree_root": str(paths["root"]),
        "source_owner": str(paths.get("source_owner", paths["root"])),
        "storage_owner": str(paths.get("storage_owner", paths["root"])),
        "run_id": paths["run"].name,
        "created_at": now,
        "source_commit": values["ARCHEAXIS_SOURCE_COMMIT"],
        "source_tree": values.get("ARCHEAXIS_SOURCE_TREE"),
        "source_dirty": values.get("ARCHEAXIS_SOURCE_DIRTY") == "1",
        "source_patch_sha256": values["ARCHEAXIS_SOURCE_PATCH_SHA256"],
        "class": "run-evidence",
        "task": {"name": str(task)[:200], "regenerable": bool(regenerable)},
        "status": "active",
        "retention": "ACTIVE_LEASE",
        "review_after_days": 14,
        "automatic_deletion": False,
        "pid": os.getpid(),
        "lease": {
            "id": lease_id,
            "holder_pid": os.getpid(),
            "holder_host": os.environ.get("COMPUTERNAME") or os.environ.get("HOSTNAME") or "local",
            "state": "active",
            "acquired_at": now,
            "heartbeat_at": now,
        },
        "heartbeat": {"at": now, "pid": os.getpid()},
    }
    if pytest_scratch is not None:
        metadata["pytest_scratch"] = pytest_scratch_receipt(paths, pytest_scratch)
    with (paths["run"] / "run-metadata.json").open("x", encoding="utf-8", newline="\n") as output:
        json.dump(metadata, output, ensure_ascii=False, indent=2)
        output.write("\n")
    _register_run(paths, metadata)
    return values



def _ci_runtime_identity(paths: dict[str, Path], *, inherited: bool) -> dict:
    """The same explicit hosted-job trust boundary as CI checkpoint, not a local lease."""
    root = paths["root"]
    if (os.environ.get("GITHUB_ACTIONS") != "true"
            or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted"
            or os.environ.get("GITHUB_REPOSITORY") != "DTALEX66/ArcheAxis-Knowledge-OS"
            or safe_path(Path(os.environ.get("GITHUB_WORKSPACE", ""))) != root
            or paths["storage_owner"] != root or paths["source_owner"] != root
            or not (root / ".git").is_dir()
            or Path(git(root, "rev-parse", "--path-format=absolute", "--git-common-dir")) != root / ".git"
            or git(root, "worktree", "list", "--porcelain").count("worktree ") != 1):
        raise ValueError("CI runtime handoff requires the exact primary hosted checkout")
    job = {key: os.environ.get(key, "") for key in
           ("GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "GITHUB_JOB")}
    if (not re.fullmatch(r"[0-9]+", job["GITHUB_RUN_ID"])
            or not re.fullmatch(r"[1-9][0-9]*", job["GITHUB_RUN_ATTEMPT"])
            or job["GITHUB_JOB"] not in {"green-candidate-vnext", "desktop-fast", "desktop-build"}):
        raise ValueError("CI runtime handoff job identity is missing or not eligible")
    runner_temp = safe_path(Path(os.environ.get("RUNNER_TEMP", "")))
    env_file = safe_path(Path(os.environ.get("GITHUB_ENV", "")))
    if runner_temp.is_relative_to(root) or not env_file.is_relative_to(runner_temp):
        raise ValueError("CI runner command file must be outside the checkout")
    info = env_file.stat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError("CI runner command file must be independent and regular")
    dirty, patch = worktree_identity(root)
    head = git(root, "rev-parse", "HEAD")
    tree = git(root, "rev-parse", "HEAD^{tree}")
    if dirty or head != os.environ.get("GITHUB_SHA"):
        raise ValueError("CI runtime handoff requires clean exact-job source")
    if inherited:
        expected = {"ARCHEAXIS_RUN_ROOT": str(paths["run"]),
                    "ARCHEAXIS_RUN_ID": paths["run"].name,
                    "ARCHEAXIS_WORKTREE_ROOT": str(root),
                    "ARCHEAXIS_SOURCE_OWNER": str(root),
                    "ARCHEAXIS_STORAGE_OWNER": str(root),
                    "ARCHEAXIS_SOURCE_COMMIT": head,
                    "ARCHEAXIS_SOURCE_TREE": tree,
                    "ARCHEAXIS_SOURCE_DIRTY": "0",
                    "ARCHEAXIS_SOURCE_PATCH_SHA256": patch}
        if any(os.environ.get(key) != value for key, value in expected.items()):
            raise ValueError("CI runtime handoff differs from inherited run/source identity")
    return {"schema": "aaos.ci-runtime-handoff/v1",
            "repository": os.environ["GITHUB_REPOSITORY"], "job": job,
            "storage_owner": str(root), "source_owner": str(root),
            "run_id": paths["run"].name, "run": str(paths["run"]),
            "source_commit": head, "source_tree": tree, "source_patch_sha256": patch}


def _ci_binding(metadata, entry, identity, phase, state, lease_state):
    lease = metadata.get("lease", {}) if isinstance(metadata, dict) else {}
    exact = {"run_id": identity["run_id"], "source_owner": identity["source_owner"],
             "storage_owner": identity["storage_owner"],
             "worktree_root": identity["source_owner"],
             "source_commit": identity["source_commit"],
             "source_tree": identity["source_tree"],
             "source_patch_sha256": identity["source_patch_sha256"],
             "status": state, "ci_runtime_job": identity, "ci_runtime_phase": phase}
    return (isinstance(metadata, dict) and isinstance(entry, dict)
            and metadata.get("schema") == RUN_RETENTION_SCHEMA
            and all(metadata.get(key) == value and entry.get(key) == value
                    for key, value in exact.items())
            and metadata.get("source_dirty") is False
            and isinstance(lease, dict) and isinstance(lease.get("id"), str)
            and bool(lease["id"]) and lease.get("id") == entry.get("lease_id")
            and lease.get("state") == lease_state and entry.get("lease_state") == lease_state
            and metadata.get("automatic_deletion") is False
            and entry.get("automatic_deletion") is False)


def reserve_ci_runtime(paths: dict[str, Path], identity: dict) -> None:
    """Publish a dormant handoff only after writing the runner command file."""
    if identity != _ci_runtime_identity(paths, inherited=False):
        raise ValueError("CI runtime handoff source changed while publishing paths")
    key = run_key(paths)
    if key not in _PENDING_RUNS:
        raise ValueError("CI runtime reservation is not owned by this initializer")
    with ledger_transaction(paths) as ledger:
        metadata = _run_metadata(paths)
        entry = ledger["runs"].get(key)
        if (not isinstance(metadata, dict) or not isinstance(entry, dict)
                or metadata.get("ci_runtime_job") is not None or entry.get("ci_runtime_job") is not None
                or metadata.get("status") != "active" or entry.get("status") != "active"
                or metadata.get("pid") != os.getpid() or entry.get("pid") != os.getpid()
                or metadata.get("lease", {}).get("holder_pid") != os.getpid()):
            raise ValueError("CI runtime reservation did not originate in this initializer")
        metadata.update(ci_runtime_job=identity, ci_runtime_phase="reserved")
        entry.update(ci_runtime_job=identity, ci_runtime_phase="reserved")
        if not _ci_binding(metadata, entry, identity, "reserved", "active", "active"):
            raise ValueError("CI runtime reservation source or lease differs")
        # No active process exists between runner steps; not GC scratch or PASS.
        stamp = _utcnow()
        fields = {"status": "ci_reserved", "retention": "CI_JOB_RESERVED", "pid": None}
        metadata.update(fields)
        entry.update(fields)
        metadata["lease"].update(state="reserved", holder_pid=None, heartbeat_at=stamp)
        metadata["heartbeat"] = {"at": stamp, "pid": None}
        entry.update(lease_state="reserved", heartbeat_at=stamp)
        atomic_write_json(paths["run"] / "run-metadata.json", metadata)
    _PENDING_RUNS.pop(key, None)


def claim_ci_runtime(paths: dict[str, Path]) -> dict[str, str]:
    """Acquire the dormant exact-job reservation once with a live launcher PID."""
    identity = _ci_runtime_identity(paths, inherited=True)
    key = run_key(paths)
    values = environment(paths)
    with ledger_transaction(paths) as ledger:
        metadata = _run_metadata(paths)
        entry = ledger["runs"].get(key)
        if (not _ci_binding(metadata, entry, identity, "reserved", "ci_reserved", "reserved")
                or metadata.get("pid") is not None or entry.get("pid") is not None
                or metadata["lease"].get("holder_pid") is not None):
            raise ValueError("CI runtime reservation is foreign, consumed or terminal")
        stamp = _utcnow()
        _PENDING_RUNS[key] = dict(paths)
        fields = {"ci_runtime_phase": "claimed", "status": "active",
                  "retention": "ACTIVE_LEASE", "pid": os.getpid()}
        metadata.update(fields)
        entry.update(fields)
        metadata["lease"].update(state="active", holder_pid=os.getpid(),
                                 acquired_at=stamp, heartbeat_at=stamp)
        metadata["heartbeat"] = {"at": stamp, "pid": os.getpid()}
        entry.update(lease_state="active", heartbeat_at=stamp)
        atomic_write_json(paths["run"] / "run-metadata.json", metadata)
    return values


def validate_active_ci_runtime(paths: dict[str, Path], metadata: dict) -> None:
    """Formal storage/checkpoint consumption requires a live exact-job producer."""
    identity = _ci_runtime_identity(paths, inherited=True)
    entry = read_ledger(paths)["runs"].get(run_key(paths))
    if (not _ci_binding(metadata, entry, identity, "claimed", "active", "active")
            or metadata.get("pid") != entry.get("pid")
            or metadata["lease"].get("holder_pid") != metadata.get("pid")
            or process_state(metadata.get("pid")) != "alive"):
        raise ValueError("CI runtime handoff is not owned by a live exact-job producer")


def cancel_ci_runtime(paths: dict[str, Path]) -> None:
    """Always-run finalizer; only an unclaimed reservation is cancelled."""
    identity = _ci_runtime_identity(paths, inherited=True)
    key = run_key(paths)
    with ledger_transaction(paths) as ledger:
        metadata = _run_metadata(paths)
        entry = ledger["runs"].get(key)
        if not isinstance(metadata, dict) or not isinstance(entry, dict):
            raise ValueError("CI runtime finalization lacks a canonical reservation")
        if (metadata.get("ci_runtime_job") == identity and entry.get("ci_runtime_job") == identity
                and metadata.get("status") == entry.get("status")
                and metadata.get("status") in {"finished", "failed", "cancelled"}
                and metadata.get("lease", {}).get("state") == entry.get("lease_state") == "released"):
            return
        if not _ci_binding(metadata, entry, identity, "reserved", "ci_reserved", "reserved"):
            raise ValueError("CI runtime finalizer cannot release a foreign or live producer")
        stamp = _utcnow()
        fields = {"status": "cancelled", "retention": "DIAGNOSTIC_PRESERVE",
                  "automatic_deletion": False, "exit_code": 1,
                  "source_consistent": False, "receipt_status": "CI_PRODUCER_NOT_STARTED",
                  "finished_at": stamp, "ci_runtime_phase": "cancelled"}
        metadata.update(fields)
        entry.update(fields)
        metadata["lease"].update(state="released", released_at=stamp, heartbeat_at=stamp)
        metadata["heartbeat"] = {"at": stamp, "pid": None}
        entry.update(lease_state="released", heartbeat_at=stamp)
        atomic_write_json(paths["run"] / "run-metadata.json", metadata)


def heartbeat(paths: dict[str, Path], *, pid: int | None = None) -> None:
    """Refresh the active run heartbeat; never revive a terminal run."""
    metadata = _run_metadata(paths)
    if metadata is None or metadata.get("status") != "active":
        return
    now = _utcnow()
    pid = os.getpid() if pid is None else pid
    metadata["heartbeat"] = {"at": now, "pid": pid}
    lease = metadata.get("lease")
    if isinstance(lease, dict):
        lease["heartbeat_at"] = now
    atomic_write_json(paths["run"] / "run-metadata.json", metadata)
    if "dev" in paths:
        key = run_key(paths)
        with ledger_transaction(paths) as ledger:
            entry = ledger["runs"].get(key)
            if entry is not None and entry.get("status") == "active":
                entry["heartbeat_at"] = now


def summarize_output(log_path: Path) -> dict | None:
    """Small, deterministic summary; the full execution.log is retained in place."""
    path = safe_path(log_path)
    if not path.is_file():
        return None
    digest = hashlib.sha256()
    size = 0
    lines = 0
    tail = b""
    with path.open("rb") as source:
        while True:
            chunk = source.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
            size += len(chunk)
            lines += chunk.count(b"\n")
            tail = (tail + chunk)[-2048:]
    return {"path": str(path), "bytes": size, "lines": lines,
            "sha256": digest.hexdigest(),
            "tail": tail.decode("utf-8", errors="replace"),
            "tail_truncated": size > len(tail)}


def lifecycle_fields(paths: dict[str, Path], record: dict) -> dict:
    """Classify the terminal run state without granting age-based deletion."""
    consistent = record.get("source_consistent") is True
    exit_code = record.get("exit_code")
    if record.get("cancelled"):
        state = "cancelled"
    elif consistent and exit_code == 0:
        state = "finished"
    else:
        state = "failed"
    metadata = None
    try:
        metadata = _run_metadata(paths)
    except (OSError, ValueError):
        metadata = None
    task = metadata.get("task") if isinstance(metadata, dict) else None
    regenerable = isinstance(task, dict) and task.get("regenerable") is True
    if state == "finished" and regenerable:
        retention, automatic = "REGENERABLE_RUN_SCRATCH", True
    elif state == "finished":
        retention, automatic = "RETAINED_PRESERVE", False
    else:
        retention, automatic = "DIAGNOSTIC_PRESERVE", False
    return {"run_state": state, "retention": retention,
            "automatic_deletion": automatic}


def close_run(paths: dict[str, Path], record: dict) -> None:
    """Write terminal metadata and release the lease; artifacts stay untouched."""
    metadata = _run_metadata(paths)
    if metadata is None:
        return
    now = _utcnow()
    state = record["run_state"]
    metadata.update(status=state, retention=record["retention"],
                    automatic_deletion=bool(record["automatic_deletion"]),
                    finished_at=now, exit_code=record.get("exit_code"),
                    receipt_status=record.get("status"),
                    source_consistent=record.get("source_consistent"),
                    pid=record.get("pid", os.getpid()),
                    child_pid=record.get("child_pid"),
                    output=record.get("output_summary"))
    metadata["heartbeat"] = {"at": now, "pid": record.get("pid", os.getpid())}
    lease = metadata.get("lease")
    if isinstance(lease, dict):
        lease.update(state="released", released_at=now, heartbeat_at=now)
    atomic_write_json(paths["run"] / "run-metadata.json", metadata)
    if "dev" in paths:
        key = run_key(paths)
        with ledger_transaction(paths) as ledger:
            entry = ledger["runs"].get(key)
            if entry is None:
                entry = {}
                ledger["runs"][key] = entry
            entry.update(status=state, retention=record["retention"],
                         automatic_deletion=bool(record["automatic_deletion"]),
                         exit_code=record.get("exit_code"), finished_at=now,
                         heartbeat_at=now, pid=record.get("pid", os.getpid()),
                         child_pid=record.get("child_pid"),
                         lease_state="released",
                         receipt_status=record.get("status"),
                         source_consistent=record.get("source_consistent"),
                         output=record.get("output_summary"))
    _PENDING_RUNS.pop(run_key(paths), None)


def settle_run(paths: dict[str, Path], *, exit_code: int, source_consistent: bool,
               record: dict | None = None, cancelled: bool = False) -> dict:
    """Close a directly invoked producer run with its real outcome.

    Producers such as frontend.py and local_verify.py call ``prepare`` themselves
    and do not pass through ``main``. They must call this helper in ``finally``;
    it records the same terminal metadata, output summary and released lease.
    """
    value = dict(record or {})
    value.update(exit_code=exit_code, source_consistent=source_consistent)
    if cancelled:
        value["cancelled"] = True
    if value.get("status") is None:
        value["status"] = "INVALIDATED" if not source_consistent else (
            "LOCAL_PASS" if exit_code == 0 else "FAIL")
    value.setdefault("output_summary", summarize_output(paths["logs"] / "execution.log"))
    value.update(lifecycle_fields(paths, value))
    value.setdefault("ended_at", _utcnow())
    close_run(paths, value)
    return value


@atexit.register
def _settle_unfinished_runs() -> None:
    """Normal interpreter exit without explicit producer settlement is not PASS.

    This covers exploratory/direct callers that have not adopted the context.
    A hard crash cannot run atexit; the owner PID check in ``reap-leases`` then
    marks the still-active lease expired for review. Neither path deletes data.
    """
    for key, paths in list(_PENDING_RUNS.items()):
        try:
            metadata = _run_metadata(paths)
            if not isinstance(metadata, dict) or metadata.get("status") != "active":
                continue
            settle_run(paths, exit_code=1, source_consistent=False,
                       record={"status": "UNSETTLED_PROCESS_EXIT", "cancelled": True},
                       cancelled=True)
        except Exception:
            # Process exit must not hide the producer's original outcome.
            continue


def write_env_file(destination: Path, values: dict[str, str]) -> Path:
    """Persist a run's environment for a later step of the *same* run.

    CI learns the run identity through the runner-owned `GITHUB_ENV` file. A local
    shell has no equivalent, so a caller that must hand one run's identity to a
    following gate (for example `scripts/ci/check_vnext_receipt.py`) had to
    reconstruct `ARCHEAXIS_RUN_ROOT`/`VNEXT_RECEIPT_OUT`/`ARCHEAXIS_SOURCE_COMMIT`
    by hand - or fake `GITHUB_ACTIONS`. Writing the same mapping this launcher
    already computes keeps the two paths from drifting, and the gate keeps every
    identity check it had. An empty `destination` is a caller error, not a silent
    no-op, because `Path("")` is `Path(".")`.
    """
    target = safe_path(destination)
    target.parent.mkdir(parents=True, exist_ok=True)
    lines = []
    for name, value in values.items():
        if "\n" in value or "\r" in value:
            raise ValueError(f"invalid environment value for {name}")
        lines.append(f"{name}={value}\n")
    # Exclusive creation: a stale file from an earlier run must not be mistaken for
    # this run's identity, and silently overwriting would hide that mistake.
    with open(target, "x", encoding="utf-8", newline="\n") as output:
        output.writelines(lines)
    return target


def read_env_file(source: Path) -> dict[str, str]:
    """Read a `NAME=VALUE` file written by :func:`write_env_file`.

    Kept here (rather than only inside a consumer) so the local operator flow has
    one reader, while `scripts/ci/check_vnext_receipt.py` stays import-free: CI runs
    that gate as a script, so `sys.path[0]` is `scripts/ci` and a repository import
    would fail there. `tests/runtime-paths/test_vnext_receipt.py` pins the two
    implementations together.
    """
    mapping: dict[str, str] = {}
    for line in safe_path(source).read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        name, separator, value = line.partition("=")
        if not separator or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", name):
            raise ValueError(f"invalid environment line: {name[:40]!r}")
        mapping[name] = value
    return mapping


def pytest_environment(root: Path) -> Path:
    inherited = os.environ.get("ARCHEAXIS_RUN_ROOT")
    if inherited:
        run = safe_path(Path(inherited))
        expected = layout(root)
        if run.parent != expected["run"].parent or not run.is_dir():
            raise ValueError("pytest run belongs to a different worktree")
        return run
    paths = layout(root)
    os.environ.update(prepare(paths, pytest_only=True))
    return paths["run"]


def artifact_directory(root: Path, namespace: str) -> Path:
    """Allocate one unique artifact directory inside the validated current run."""
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", namespace):
        raise ValueError("invalid artifact namespace")
    run = pytest_environment(root)
    directory = safe_path(run / "artifacts" / namespace / uuid.uuid4().hex)
    directory.mkdir(parents=True, exist_ok=False)
    return directory


def state_path(root: Path, namespace: str, filename: str) -> Path:
    """Route persistent development metadata without allocating or writing a run."""
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}", namespace):
        raise ValueError("invalid state namespace")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}", filename):
        raise ValueError("invalid state filename")
    paths = layout(root)
    identity = paths["run"].parent.name
    return safe_path(paths["dev"] / "state" / identity / namespace / filename)


def stop_owned_process(child: subprocess.Popen) -> None:
    """Stop only the live process tree created by this launcher, then reap it."""
    if child.poll() is not None:
        return
    if os.name == "nt":
        result = subprocess.run(
            ["taskkill.exe", "/PID", str(child.pid), "/T", "/F"],
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            creationflags=subprocess.CREATE_NO_WINDOW, timeout=15, check=False,
        )
        if result.returncode and child.poll() is None:
            raise RuntimeError("owned process tree cleanup failed")
    else:
        with suppress(ProcessLookupError):
            os.killpg(child.pid, signal.SIGKILL)
    child.wait(timeout=15)


def _prepare_child_command(command: list[str]) -> list[str]:
    """Make Windows batch entry points executable without enabling a shell."""
    if os.name == "nt" and command and Path(command[0]).suffix.lower() in {".bat", ".cmd"}:
        # Passing the executable and arguments as separate items lets the
        # Windows process builder quote the /c command correctly, including
        # paths with spaces, without enabling shell expansion globally.
        batch_command = [command[0].replace('/', '\\'), *command[1:]]
        return ["cmd.exe", "/d", "/c", *batch_command]
    return command


def configure_console_streams() -> None:
    """Keep UTF-8 child output lossless even when this launcher started in GBK."""
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            reconfigure(encoding="utf-8")


def core_build_command(root: Path) -> list[str]:
    """The only command eligible for a measured Core release qualification."""
    return [str(safe_path(root / "scripts/ci/cargo_test.bat")),
            "build", "--release", "--locked", "--offline", "-p", "archeaxis-api"]


def build_file_identity(path: Path) -> dict:
    path = safe_path(path)
    if not path.is_file():
        raise ValueError(f"build output is missing: {path}")
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    return {"path": str(path), "bytes": path.stat().st_size, "sha256": digest}


def read_core_build(receipt: Path, paths: dict[str, Path], env: dict[str, str]) -> dict:
    """Consume an output hash captured by the runner, never infer an old build."""
    receipt = safe_path(receipt)
    if (receipt.name != "execution.json" or receipt.parent.name != "artifacts"
            or receipt.parent.parent.parent != paths["run"].parent):
        raise ValueError("Core build receipt is outside this worktree's runs")
    value = json.loads(receipt.read_text(encoding="utf-8"))
    run = safe_path(Path(value.get("run_root", "")))
    expected = layout(paths["root"], run.name)
    if run != expected["run"] or receipt != run / "artifacts/execution.json":
        raise ValueError("Core build receipt has foreign run ownership")
    if (value.get("status") != "LOCAL_PASS" or value.get("exit_code") != 0
            or value.get("child_exit_code") != 0 or value.get("source_consistent") is not True
            or value.get("command") != core_build_command(paths["root"])
            or value.get("worktree_root") != str(paths["root"])
            or value.get("source_commit") != env["ARCHEAXIS_SOURCE_COMMIT"]
            or value.get("source_commit_after") != env["ARCHEAXIS_SOURCE_COMMIT"]
            or value.get("source_tree") != env["ARCHEAXIS_SOURCE_TREE"]
            or value.get("source_patch_sha256") != env["ARCHEAXIS_SOURCE_PATCH_SHA256"]
            or value.get("source_patch_sha256_after") != env["ARCHEAXIS_SOURCE_PATCH_SHA256"]):
        raise ValueError("Core receipt does not qualify this source and release command")
    qualification = value.get("core_build", {})
    if qualification.get("schema") != "archeaxis.core-build/v1":
        raise ValueError("Core receipt lacks a contemporaneous output hash")
    actual = build_file_identity(paths["cargo_build"] / "release/archeaxis-api.exe")
    if qualification.get("artifact") != actual:
        raise ValueError("Core output differs from its completed build")
    return actual


def main() -> int:
    configure_console_streams()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--run-id")
    parser.add_argument("--pytest", action="store_true")
    parser.add_argument("--full", action="store_true")
    parser.add_argument("--qualify-core-build", action="store_true",
                        help="record the output hash of the fixed offline locked Core release build")
    parser.add_argument("--github-env", action="store_true",
                        help="register paths through the GitHub runner environment file")
    phases = parser.add_mutually_exclusive_group()
    phases.add_argument("--reserve-ci-runtime", action="store_true")
    phases.add_argument("--claim-ci-runtime", action="store_true")
    phases.add_argument("--cancel-ci-runtime", action="store_true")
    parser.add_argument("--env-file", type=Path,
                        help="also write this run's environment to a NAME=VALUE file for a "
                             "later step of the same run (local equivalent of --github-env)")
    parser.add_argument("--require-worktree", type=Path,
                        help="refuse to run unless the resolved Git worktree root is exactly "
                             "this path; makes 'ran against the wrong checkout' impossible "
                             "instead of a convention")
    parser.add_argument("--task", help="explicit task name recorded in the run lifecycle ledger")
    parser.add_argument("--preserve-run", action="store_true",
                        help="record this run as non-regenerable; scratch is never auto-eligible")
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    try:
        paths = layout(args.root, args.run_id)
        if args.require_worktree is not None:
            required = safe_path(args.require_worktree)
            if paths["root"].resolve() != required.resolve():
                raise ValueError(
                    f"worktree guard: resolved root {paths['root']} is not the required "
                    f"{required}")
        env = dict(os.environ)
        basetemp = new_pytest_basetemp(paths) if args.pytest else None
        if args.reserve_ci_runtime and (not args.github_env or args.command or args.pytest or args.env_file):
            raise ValueError("CI runtime reservation is only a job environment initialization")
        if args.claim_ci_runtime or args.cancel_ci_runtime:
            if (not args.run_id or args.github_env or args.pytest or args.env_file
                    or args.qualify_core_build or (args.cancel_ci_runtime and args.command)
                    or (args.claim_ci_runtime and args.command in ([], ["--"]))):
                raise ValueError("CI runtime handoff requires its explicit original run and producer phase")
            if args.cancel_ci_runtime:
                cancel_ci_runtime(paths)
                return 0
            prepared = claim_ci_runtime(paths)
        else:
            identity = _ci_runtime_identity(paths, inherited=False) if args.reserve_ci_runtime else None
            pytest_only = args.pytest and not args.github_env and args.env_file is None
            prepared = prepare(paths, pytest_only=pytest_only,
                               task=args.task or ("CI locked runtime producer" if args.reserve_ci_runtime
                                                  else "pytest" if args.pytest else "dev command"),
                               regenerable=not (args.preserve_run or args.reserve_ci_runtime),
                               pytest_scratch=basetemp)
        if "ARCHEAXIS_TAURI_CONFIG" not in prepared:
            env.pop("ARCHEAXIS_TAURI_CONFIG", None)
            env.pop("ARCHEAXIS_FRONTEND_DIST", None)
        env.update(prepared)
        if args.github_env:
            # GITHUB_ENV is the runner-owned environment API, not project storage.
            # Never inspect its existing content or any authentication variables.
            destination = os.environ.get("GITHUB_ENV")
            if not destination or os.environ.get("GITHUB_ACTIONS") != "true":
                raise ValueError("--github-env requires the GitHub Actions runner")
            with open(destination, "a", encoding="utf-8") as output:
                for name, value in environment(paths).items():
                    if "\n" in value or "\r" in value:
                        raise ValueError("invalid environment path")
                    output.write(f"{name}={value}\n")
            if args.reserve_ci_runtime:
                reserve_ci_runtime(paths, identity)
            print(f"[dev] GitHub environment initialized: {paths['run']}")
            for name in ("CARGO_HOME", "CARGO_TARGET_DIR", "ARCHEAXIS_CARGO_TAURI_TARGET_DIR", "UV_CACHE_DIR"):
                print(f"[dev] {name}={env[name]}")
            return 0
        if args.env_file is not None:
            # Recorded before the child starts so a run that fails or is cancelled
            # still leaves the identity its own receipts must be checked against.
            write_env_file(args.env_file, environment(paths))
            print(f"[dev] environment file written: {args.env_file}", flush=True)
        command = args.command
        if command[:1] == ["--"]:
            command = command[1:]
        if args.pytest:
            targets = ["tests", "knowledge_base/tests", "integration-tests"] if args.full else ["tests"]
            if any((paths["root"] / arg.split("::")[0]).exists()
                   for arg in command if not arg.startswith("-")):
                targets = []
            if any(arg.startswith("--basetemp") for arg in command):
                raise ValueError("basetemp is owned by the development launcher")
            # Check again after the run is allocated and before starting the child.
            # No existing scratch is ever handed to pytest for its own cleanup.
            basetemp = new_pytest_basetemp(paths)
            basetemp.parent.mkdir(parents=True, exist_ok=True)
            command = [sys.executable, "-m", "pytest", *targets,
                       f"--basetemp={basetemp}",
                       "-o", f"cache_dir={paths['run'] / 'pytest-cache'}", *command]
        if not command:
            raise ValueError("a child command or --pytest is required")
        if args.qualify_core_build:
            if command != core_build_command(paths["root"]):
                raise ValueError("Core qualification requires the exact canonical release command")
            # The tracked batch runner honors this override before CARGO_TARGET_DIR.
            env["ARCHEAXIS_CARGO_TARGET_DIR"] = str(paths["cargo_build"])
            env["CARGO_TARGET_DIR"] = str(paths["cargo_build"])
        started = datetime.now(timezone.utc).isoformat()
        started_tick = time.perf_counter()
        dirty, patch_sha256 = worktree_identity(paths["root"])
        record = {"source_commit": git(paths["root"], "rev-parse", "HEAD"),
                  "source_tree": git(paths["root"], "rev-parse", "HEAD^{tree}"),
                  # `dirty` used to be a bare boolean nobody consumed. It is now the
                  # discriminator the receipt gate binds against, so a run that tested
                  # HEAD plus uncommitted edits can no longer present itself as a
                  # committed-SHA qualification.
                  "dirty": dirty, "source_patch_sha256": patch_sha256,
                  "worktree_root": str(paths["root"]),
                  "pid": os.getpid(),
                  "started_at": started, "run_root": str(paths["run"]),
                  "executable": command[0], "argument_count": len(command) - 1,
                  "command": command,
                  "python": sys.version, "boundary": "environment-routing-not-sandbox"}
        if basetemp is not None:
            record["pytest_scratch"] = pytest_scratch_receipt(paths, basetemp)
        print(f"[dev] run={paths['run']}", flush=True)
        code = 1
        child = None
        try:
            # No shell expansion or visible console for helper processes on Windows.
            child = subprocess.Popen(
                _prepare_child_command(command), cwd=paths["root"], env=env,
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                text=True, encoding="utf-8", errors="replace",
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                start_new_session=os.name != "nt",
            )
            child_pid = getattr(child, "pid", None)
            record["child_pid"] = child_pid if isinstance(child_pid, int) else None
            assert child.stdout is not None
            last_heartbeat = time.monotonic()
            with (paths["logs"] / "execution.log").open("x", encoding="utf-8") as log:
                for line in child.stdout:
                    log.write(line)
                    log.flush()
                    print(line, end="", flush=True)
                    if time.monotonic() - last_heartbeat >= 10:
                        try:
                            heartbeat(paths)
                        except (OSError, ValueError, TimeoutError):
                            pass
                        last_heartbeat = time.monotonic()
            code = child.wait()
        except BaseException as exc:
            if isinstance(exc, KeyboardInterrupt):
                code = 130
                record["cancelled"] = True
            if child is not None:
                try:
                    stop_owned_process(child)
                    record["owned_process_cleanup"] = "completed"
                except (OSError, RuntimeError, subprocess.TimeoutExpired) as cleanup_error:
                    record["owned_process_cleanup"] = "failed"
                    code = 1
                    raise RuntimeError("owned process cleanup failed; inspect the run") from cleanup_error
            if not isinstance(exc, KeyboardInterrupt):
                raise
        finally:
            if child is not None and child.stdout is not None:
                child.stdout.close()
            record["child_exit_code"] = code
            if args.qualify_core_build and code == 0:
                try:
                    record["core_build"] = {
                        "schema": "archeaxis.core-build/v1",
                        "artifact": build_file_identity(paths["cargo_build"] / "release/archeaxis-api.exe"),
                    }
                except (OSError, ValueError) as error:
                    code = 2
                    record["qualification_error"] = str(error)
            after_head = git(paths["root"], "rev-parse", "HEAD")
            _, after_patch = worktree_identity(paths["root"])
            consistent = (after_head == record["source_commit"]
                          and after_patch == record["source_patch_sha256"])
            record.update(source_commit_after=after_head, source_patch_sha256_after=after_patch,
                          source_consistent=consistent,
                          status="INVALIDATED" if not consistent else "LOCAL_PASS" if code == 0 else "FAIL",
                          log=str(paths["logs"] / "execution.log"))
            if not consistent:
                code = 3
                record.pop("core_build", None)
            try:
                record["output_summary"] = summarize_output(paths["logs"] / "execution.log")
            except (OSError, ValueError):
                record["output_summary"] = None
            record.update(exit_code=code, ended_at=datetime.now(timezone.utc).isoformat(),
                          seconds=time.perf_counter() - started_tick)
            record.update(lifecycle_fields(paths, record))
            execution_receipt = paths["artifacts"] / "execution.json"
            atomic_write_json(execution_receipt, record)
            try:
                close_run(paths, record)
            except (OSError, ValueError, KeyError, TimeoutError) as lifecycle_error:
                # The execution receipt is already durable; never mask the child's
                # original exception because heartbeat/ledger bookkeeping failed.
                record["lifecycle_error"] = {"type": type(lifecycle_error).__name__,
                                             "message": str(lifecycle_error)}
                atomic_write_json(execution_receipt, record)
                print(f"[dev] lifecycle finalization failed: {lifecycle_error}", file=sys.stderr)
        return code
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        print(f"development environment failed: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
