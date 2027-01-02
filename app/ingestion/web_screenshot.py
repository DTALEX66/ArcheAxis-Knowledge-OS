"""Web screenshot through a locally installed Chromium-family browser.

Covers the capture->screenshot step of the web full chain: raw HTML +
extracted text + visual screenshot (PNG) which can feed OCR / VLM.
"""

from __future__ import annotations

import errno
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Any

from shared.paths import native_path, ordinary_path


def _edge_candidates() -> tuple[Path, ...]:
    roots = (os.environ.get("PROGRAMFILES(X86)", ""), os.environ.get("PROGRAMFILES", ""))
    return tuple(
        Path(root) / "Microsoft" / "Edge" / "Application" / "msedge.exe" for root in roots if root
    )


class WebScreenshotError(ValueError):
    """Raised when screenshot fails."""


_BROWSER_COMMANDS = (
    "msedge",
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
)
SCREENSHOT_READY_TIMEOUT_SECONDS = 8.0
SCREENSHOT_READY_POLL_SECONDS = 0.1


def find_browser() -> str:
    """Find a Chromium-family browser without depending on one OS vendor."""
    for command in _BROWSER_COMMANDS:
        from_path = shutil.which(command)
        if from_path:
            return from_path
    for candidate in _edge_candidates():
        if Path(native_path(candidate)).is_file():
            return str(candidate)
    raise WebScreenshotError("no supported Chromium-family browser was found")


def find_edge() -> str:
    """Compatibility alias for callers that used the original Edge-only API."""
    return find_browser()


def _short_temp_root(out: Path) -> Path:
    """Return the nearest project-owned short root for Chromium sockets."""
    resolved = out.resolve()
    for parent in resolved.parents:
        if parent.name == ".project-local":
            return parent
    return out.parent.resolve()


def _browser_temp_root(out: Path) -> tuple[Path, Path | None]:
    """Choose a socket-safe root and return an optional ephemeral cleanup root."""
    project_root = _short_temp_root(out)
    if project_root.name == ".project-local":
        project_root = project_root / "task-runtime"
        anchor = project_root / "c"
        if anchor.resolve() != anchor:
            raise WebScreenshotError("browser profile anchor is redirected")
    # Keep the project-owned profile anchor present even when the actual
    # Chromium socket must use a shorter ephemeral root; cleanup tests and
    # operators can then verify the project anchor is empty after failure.
    Path(native_path(project_root / "c")).mkdir(parents=True, exist_ok=True)
    # Chromium's Unix singleton socket has a hard path limit.  Hosted runners
    # can exceed it even after trimming to .project-local.  Keep the screenshot
    # and receipts in the project, while placing only the disposable browser
    # profile/socket in a short OS temp directory when required.
    # Chromium's singleton socket limit is independent of the project output
    # path.  Hosted POSIX runners can still resolve TMPDIR/profile paths
    # through their long workspace, so always isolate the disposable browser
    # profile in a short ephemeral root there.  The project-owned ``c`` anchor
    # remains for cleanup/evidence; screenshots and receipts stay in-project.
    if os.name != "nt":
        # ``tempfile`` otherwise inherits the CI TMPDIR, which this project
        # intentionally routes under the long `.project-local/runs/...` path.
        # Pin the disposable browser root to POSIX /tmp so the socket path is
        # actually short.
        posix_tmp = Path(os.sep) / "tmp"
        short_root = Path(tempfile.mkdtemp(prefix="aa-browser-", dir=native_path(posix_tmp)))
        return short_root, short_root
    return project_root, None


def _browser_environment(out: Path, temp_root: Path | None = None) -> dict[str, str]:
    """Keep Chromium's singleton socket + temp below its path-length limit.

    GitHub-hosted runner workspaces are ~70 chars long; Chromium's
    process-singleton socket lives under the user-data dir / TMPDIR and
    FATALs once the path exceeds ~108 chars (Unix). Point TMP/TEMP/TMPDIR
    at the project's short ``.project-local`` root and hand Chrome a short, unique
    ``--user-data-dir`` there. This avoids both the Unix socket limit and any
    project-data spill to the host temp directory.
    """
    environment = os.environ.copy()
    sys_temp = str(temp_root or _short_temp_root(out))
    for name in ("TMP", "TEMP", "TMPDIR"):
        environment[name] = sys_temp
    # Chromium may place its process-singleton socket under the runtime
    # directory instead of TMPDIR.  In CI that variable points at the long
    # project run root, so keep the browser-only runtime namespace short too.
    if os.name != "nt":
        environment["XDG_RUNTIME_DIR"] = sys_temp
        # Keep fallback profile/config resolution short for Chromium builds
        # that consult HOME/XDG config before honoring user-data-dir.
        environment["HOME"] = sys_temp
        environment["XDG_CONFIG_HOME"] = sys_temp
        environment["XDG_CACHE_HOME"] = sys_temp
        environment["XDG_STATE_HOME"] = sys_temp
    return environment


def _has_nonempty_file(path: Path) -> bool:
    try:
        return Path(native_path(path)).is_file() and path.stat().st_size > 0
    except OSError:
        return False


def _wait_for_screenshot(path: Path) -> bool:
    """Allow Chromium launchers to hand capture to a child before cleanup."""

    deadline = time.monotonic() + SCREENSHOT_READY_TIMEOUT_SECONDS
    while True:
        if _has_nonempty_file(path):
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(SCREENSHOT_READY_POLL_SECONDS)


def _remove_browser_directory(path: str | Path) -> None:
    """Allow owned Chromium children a bounded interval to release file handles.

    A late child process can write into the owned profile after ``rmtree`` has
    returned, so a successful removal call alone does not prove the owned root
    is gone.  The same bounded interval keeps retrying until the owned root
    itself disappears; a root that still exists at the deadline is an error.
    """
    deadline = time.monotonic() + 5.0
    while True:
        try:
            shutil.rmtree(path)
        except FileNotFoundError:
            pass
        except OSError as error:
            retryable = (isinstance(error, PermissionError)
                         or error.errno == errno.ENOTEMPTY
                         or getattr(error, "winerror", None) == 145)
            if not retryable:
                raise
            if time.monotonic() >= deadline:
                raise
            time.sleep(SCREENSHOT_READY_POLL_SECONDS)
            continue
        if not Path(native_path(path)).exists():
            return
        if time.monotonic() >= deadline:
            raise OSError(
                errno.ENOTEMPTY, "owned browser directory still exists after cleanup", str(path)
            )
        time.sleep(SCREENSHOT_READY_POLL_SECONDS)


def screenshot_web(url: str, out_path: str | Path, *, width: int = 1280) -> dict[str, Any]:
    """Headless screenshot of a URL into a PNG file.

    Returns: {"ok", "path", "bytes", "engine": "<browser>-headless"}
    """
    browser = find_browser()
    out = Path(out_path)
    Path(native_path(out.parent)).mkdir(parents=True, exist_ok=True)
    browser_root, ephemeral_root = _browser_temp_root(out)
    profile_root = browser_root / "c"
    Path(native_path(profile_root)).mkdir(parents=True, exist_ok=True)
    profile = tempfile.mkdtemp(prefix="p-", dir=native_path(profile_root))
    try:
        # Edge also creates importer directories and diagnostic logs in TEMP.
        # Bind them to this capture's profile so the same cleanup owns both.
        temp_root = ordinary_path(profile) if os.name == "nt" else browser_root
        proc = subprocess.run(
            [
                browser,
                "--headless",
                "--disable-gpu",
                *([] if os.name == "nt" else ["--no-sandbox"]),
                f"--user-data-dir={profile}",
                f"--window-size={width},800",
                f"--screenshot={out}",
                url,
            ],
            capture_output=True,
            timeout=60,
            env=_browser_environment(out, temp_root),
        )
        if not _wait_for_screenshot(out):
            stderr = proc.stderr.decode(errors="replace").strip()[:200]
            detail = stderr or "browser exited without writing a PNG"
            raise WebScreenshotError(f"screenshot failed (exit_code={proc.returncode}): {detail}")
    finally:
        try:
            _remove_browser_directory(profile)
        except FileNotFoundError:
            pass
        except OSError as error:
            raise WebScreenshotError(
                f"browser profile cleanup failed: {profile}: {error}"
            ) from error
        if Path(native_path(profile)).exists():
            raise WebScreenshotError(f"browser profile cleanup incomplete: {profile}")
        if ephemeral_root is not None:
            try:
                _remove_browser_directory(ephemeral_root)
            except OSError as error:
                raise WebScreenshotError(
                    f"browser temp cleanup failed: {ephemeral_root}: {error}"
                ) from error
    return {
        "ok": True,
        "path": str(out),
        "bytes": out.stat().st_size,
        "engine": f"{Path(browser).name}-headless",
    }
