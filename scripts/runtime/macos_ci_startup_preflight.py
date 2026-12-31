"""Prepare only trusted, disposable Mac CI startup prerequisites.

This helper does not launch Core, read a launch document, start a provider,
grant authority, run integration tests, trigger CI, or package an application.
The historical one-off workflow is intentionally not changed. Use preparation
only in a separately approved Mac runner invocation.
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import stat
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping

PYTHON_VERSION = (3, 12, 10)
MAX_DIAGNOSTIC_BYTES = 2048


class Refused(RuntimeError):
    """Constant, non-secret setup refusal category."""

    def __init__(self, category: str):
        super().__init__(category)
        self.category = category


def _refuse(category: str) -> None:
    raise Refused(category)


def _explicit(raw: str | Path) -> Path:
    value = os.fspath(raw)
    path = Path(value)
    if (not path.is_absolute() or path.anchor != "/" or path == Path("/")
            or ".." in path.parts or "\\" in value
            or not value.isprintable()):
        _refuse("EXPLICIT_LOCAL_PATH_REQUIRED")
    return path


def _checked(path: Path, *, directory: bool, owned: bool = False,
             mode_private: bool = False) -> os.stat_result:
    """Check all ancestors before the leaf; never resolve an arbitrary path."""
    path = _explicit(path)
    for ancestor in reversed(path.parents):
        info = ancestor.lstat()
        if not stat.S_ISDIR(info.st_mode):
            _refuse("NON_DIRECTORY_OR_LINK_ANCESTOR")
        # A shared ancestor may be sticky (for example a system temp
        # directory); a non-sticky writable ancestor cannot own the setup
        # boundary reliably.
        if info.st_mode & 0o022 and not info.st_mode & stat.S_ISVTX:
            _refuse("WRITABLE_UNPROTECTED_ANCESTOR")
    info = path.lstat()
    if (directory and not stat.S_ISDIR(info.st_mode)) or (
            not directory and not stat.S_ISREG(info.st_mode)):
        _refuse("REAL_DIRECTORY_REQUIRED" if directory else "REAL_FILE_REQUIRED")
    if owned and info.st_uid != os.geteuid():
        _refuse("RUNNER_OWNERSHIP_REQUIRED")
    if owned and (stat.S_IMODE(info.st_mode) & 0o022):
        _refuse("RUNNER_PATH_NOT_EXCLUSIVELY_WRITABLE")
    if mode_private and stat.S_IMODE(info.st_mode) != 0o700:
        _refuse("PRIVATE_TEMP_MODE_REQUIRED")
    return info


def _under(root: Path, child: Path) -> bool:
    return child != root and child.is_relative_to(root)


@dataclass(frozen=True)
class RuntimeIdentity:
    system: str
    machine: str
    mac_release: str
    python_version: tuple[int, int, int]
    executable: Path

    @staticmethod
    def current() -> "RuntimeIdentity":
        return RuntimeIdentity(platform.system(), platform.machine(),
                               platform.mac_ver()[0], tuple(sys.version_info[:3]),
                               Path(sys.executable))


@dataclass(frozen=True)
class StartupPlan:
    python: Path
    runner_temp: Path
    github_env: Path


def _official_python(location: Path, executable: Path) -> Path:
    """Resolve only the verified running interpreter's leaf within setup-python.

    The installation directory and the executable's original parent must
    themselves be real directories. The resulting entity must stay within
    the official installation. No caller-supplied application/data path is
    resolved by this function.
    """
    location, executable = _explicit(location), _explicit(executable)
    _checked(location, directory=True)
    if not _under(location, executable):
        _refuse("PYTHON_NOT_WITHIN_SETUP_INSTALLATION")
    _checked(executable.parent, directory=True)
    link = executable.lstat()
    if not (stat.S_ISREG(link.st_mode) or stat.S_ISLNK(link.st_mode)):
        _refuse("PYTHON_EXECUTABLE_KIND_INVALID")
    entity = executable.resolve(strict=True)
    if not _under(location, entity):
        _refuse("PYTHON_ENTITY_OUTSIDE_SETUP_INSTALLATION")
    _checked(entity, directory=False)
    if not os.access(entity, os.X_OK):
        _refuse("PYTHON_NOT_EXECUTABLE")
    return entity


def plan(environment: Mapping[str, str], identity: RuntimeIdentity) -> StartupPlan:
    if (environment.get("GITHUB_ACTIONS") != "true"
            or environment.get("RUNNER_OS") != "macOS"
            or environment.get("RUNNER_ARCH") != "ARM64"
            or identity.system != "Darwin" or identity.machine != "arm64"
            or identity.mac_release.split(".", 1)[0] != "15"
            or identity.python_version != PYTHON_VERSION):
        _refuse("PINNED_MAC_CI_IDENTITY_REQUIRED")
    required = ("pythonLocation", "RUNNER_TEMP", "GITHUB_ENV")
    if any(not environment.get(name) for name in required):
        _refuse("RUNNER_SETUP_ENVIRONMENT_MISSING")
    python_root = _explicit(environment["pythonLocation"])
    runner_temp = _explicit(environment["RUNNER_TEMP"])
    github_env = _explicit(environment["GITHUB_ENV"])
    # A runner-declared temp root is admission-checked as spelled; there is no
    # arbitrary caller path resolution or store-path policy exception.
    _checked(runner_temp, directory=True, owned=True)
    if python_root.is_relative_to(runner_temp) or runner_temp.is_relative_to(python_root):
        _refuse("RUNNER_TEMP_AND_PYTHON_MUST_BE_DISJOINT")
    if not _under(runner_temp, github_env):
        _refuse("ENV_FILE_OUTSIDE_RUNNER_TEMP")
    _checked(github_env, directory=False, owned=True)
    python = _official_python(python_root, identity.executable)
    return StartupPlan(python, runner_temp, github_env)


def _publish_environment(plan: StartupPlan, temporary: Path) -> None:
    """Append exactly the fixed, non-secret settings to the runner's file."""
    if not _under(plan.runner_temp, plan.github_env) or not _under(plan.runner_temp, temporary):
        _refuse("RUNNER_BOUNDARY_CHANGED")
    _checked(plan.runner_temp, directory=True, owned=True)
    _checked(temporary, directory=True, owned=True, mode_private=True)
    _checked(plan.python, directory=False)
    before = _checked(plan.github_env, directory=False, owned=True)
    # The inherited environment file is a real regular file; fail closed
    # if it changes identity between the check and opened descriptor.
    flags = os.O_WRONLY | os.O_APPEND | os.O_NOFOLLOW
    fd = os.open(plan.github_env, flags)
    with os.fdopen(fd, "ab") as stream:
        opened = os.fstat(stream.fileno())
        if (not stat.S_ISREG(opened.st_mode)
                or (opened.st_dev, opened.st_ino) != (before.st_dev, before.st_ino)
                or opened.st_uid != os.geteuid()
                or (stat.S_IMODE(opened.st_mode) & 0o022)):
            _refuse("ENV_FILE_IDENTITY_CHANGED")
        python = str(_explicit(plan.python))
        temp = str(_explicit(temporary))
        stream.write(f"\nARCHEAXIS_PYTHON={python}\nTMPDIR={temp}\n".encode("utf-8"))
        stream.flush()


def prepare(environment: Mapping[str, str], identity: RuntimeIdentity) -> dict:
    selected = plan(environment, identity)
    # Mode 0700 and random unique name are provided by mkdtemp. It is left
    # within the short-lived runner-owned root for the runner's own cleanup.
    temporary = Path(tempfile.mkdtemp(prefix="aaos-core-", dir=selected.runner_temp))
    _publish_environment(selected, temporary)
    return {"status": "CI_STARTUP_ENVIRONMENT_PREPARED", "native_qualification": "NOT_RUN",
            "launch_authorized": False, "worker_execution": "NOT_RUN"}


# Only exact, ordinary process-startup categories. Never echo stderr, input
# lines, credentials, commands, host paths, or launch documents.
_STARTUP_MESSAGES = {
    b"failed to open workspace": "WORKSPACE_OPEN_FAILED",
    b"failed to initialize execution workspace": "WORKER_WORKSPACE_INIT_FAILED",
    b"document check configuration unavailable": "WORKER_CONFIGURATION_UNAVAILABLE",
    b"workspace identity unavailable": "WORKSPACE_IDENTITY_UNAVAILABLE",
}


def classify(exit_code: int | None, stderr: bytes) -> dict:
    """Describe an otherwise authorized normal readiness failure, not launch."""
    if exit_code is None:
        category = "READINESS_TIMEOUT"
    elif len(stderr) > MAX_DIAGNOSTIC_BYTES:
        category = "STARTUP_DIAGNOSTIC_LIMIT"
    else:
        lines = {line.strip() for line in stderr.splitlines() if line.strip()}
        categories = {_STARTUP_MESSAGES[line] for line in lines if line in _STARTUP_MESSAGES}
        if len(categories) == 1:
            category = categories.pop()
        elif categories:
            category = "STARTUP_DIAGNOSTIC_AMBIGUOUS"
        elif not lines:
            category = "STARTUP_DIAGNOSTIC_EMPTY"
        else:
            category = "STARTUP_DIAGNOSTIC_UNCLASSIFIED"
    return {"status": "NORMAL_STARTUP_FAILED", "category": category,
            "exit_code": exit_code, "native_qualification": "NOT_RUN",
            "launch_authorized": False}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("check", help="Read-only validation of known runner setup.")
    sub.add_parser("prepare", help="Publish fixed settings for a separately approved new runner.")
    failure = sub.add_parser("classify", help="Classify a normal startup failure without echoing input.")
    failure.add_argument("--exit-code", type=int)
    args = parser.parse_args()
    try:
        if args.action == "classify":
            result = classify(args.exit_code, sys.stdin.buffer.read(MAX_DIAGNOSTIC_BYTES + 1))
        elif args.action == "check":
            plan(os.environ, RuntimeIdentity.current())
            result = {"status": "READ_ONLY_STARTUP_PREFLIGHT_OK",
                      "native_qualification": "NOT_RUN", "launch_authorized": False}
        else:
            result = prepare(os.environ, RuntimeIdentity.current())
        print(json.dumps(result, ensure_ascii=False))
        # A classifier must not accidentally turn a failed readiness probe
        # into a green CI command, even if the failure category is known.
        return 1 if args.action == "classify" else 0
    except Refused as err:
        print(json.dumps({"status": "SETUP_REFUSED", "category": err.category,
                          "native_qualification": "NOT_RUN", "launch_authorized": False}))
        return 2
    except OSError:
        print(json.dumps({"status": "SETUP_REFUSED", "category": "RUNNER_PATH_IO_ERROR",
                          "native_qualification": "NOT_RUN", "launch_authorized": False}))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
