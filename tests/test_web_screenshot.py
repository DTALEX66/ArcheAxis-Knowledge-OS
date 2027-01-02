from __future__ import annotations

import errno
import subprocess

import pytest

from app.ingestion import web_screenshot


def test_find_browser_uses_chrome_when_edge_is_not_available(monkeypatch) -> None:
    available = {"google-chrome": "/usr/bin/google-chrome"}
    monkeypatch.setattr(web_screenshot.shutil, "which", available.get)

    assert web_screenshot.find_browser() == "/usr/bin/google-chrome"
    assert web_screenshot.find_edge() == "/usr/bin/google-chrome"


def test_browser_environment_uses_short_project_hermes_root(tmp_path) -> None:
    output = tmp_path / ".project-local" / "task-runtime" / "pytest-tmp" / "deep" / "page.png"

    environment = web_screenshot._browser_environment(output)

    assert environment["TMP"] == str(tmp_path / ".project-local")
    assert environment["TEMP"] == str(tmp_path / ".project-local")
    assert environment["TMPDIR"] == str(tmp_path / ".project-local")


def test_browser_environment_uses_output_parent_outside_project_runtime(monkeypatch) -> None:
    # An earlier test may leave cwd inside the managed pytest runtime.
    output = web_screenshot.Path(web_screenshot.Path.cwd().anchor) / "outside-runtime/page.png"
    monkeypatch.setattr(web_screenshot.Path, "mkdir", lambda *args, **kwargs: None)

    environment = web_screenshot._browser_environment(output)

    assert environment["TMP"] == str(output.parent.resolve())


def test_wait_for_screenshot_allows_edge_child_to_finish(monkeypatch, tmp_path) -> None:
    states = iter((False, True))
    monkeypatch.setattr(web_screenshot, "_has_nonempty_file", lambda _: next(states))
    monkeypatch.setattr(web_screenshot.time, "sleep", lambda _: None)

    assert web_screenshot._wait_for_screenshot(tmp_path / "page.png") is True


def test_capture_scopes_browser_scratch_below_the_development_root(monkeypatch, tmp_path):
    dev = tmp_path / ".project-local"
    output = dev / "runs" / "capture" / "page.png"
    monkeypatch.setattr(web_screenshot, "find_browser", lambda: "browser-under-test")
    scratch = []

    def capture(command, **options):
        temp = web_screenshot.Path(options["env"]["TEMP"])
        assert temp != dev
        if web_screenshot.os.name == "nt":
            assert temp.parent == dev / "task-runtime" / "c"
            assert "--no-sandbox" not in command
        scratch.append(temp)
        (temp / "Importer_0_4").mkdir()
        (temp / "cv_debug.log").write_bytes(b"fixture")
        output.write_bytes(b"fixture screenshot")
        return subprocess.CompletedProcess(command, 0)

    monkeypatch.setattr(web_screenshot.subprocess, "run", capture)
    assert web_screenshot.screenshot_web("http://127.0.0.1/fixture", output)["ok"]
    assert len(scratch) == 1 and not scratch[0].exists()
    assert {item.name for item in dev.iterdir()} == {"runs", "task-runtime"}


def test_screenshot_reports_browser_exit_code_when_no_png_is_written(monkeypatch, tmp_path) -> None:
    """A zero exit code without the requested PNG must remain diagnosable."""
    monkeypatch.setattr(web_screenshot, "find_browser", lambda: "browser-under-test")
    monkeypatch.setattr(
        web_screenshot.subprocess,
        "run",
        lambda *args, **kwargs: subprocess.CompletedProcess(args=args[0], returncode=0, stdout=b"", stderr=b""),
    )
    monkeypatch.setattr(web_screenshot, "_wait_for_screenshot", lambda _: False)
    # Without this the browser profile root walks up to the nearest `.project-local`
    # ancestor -- on CI that is the real development root, so the test creates an
    # unsanctioned `c/` there and fails the layout contract. The sibling tests below
    # patch the same helper for the same reason.
    monkeypatch.setattr(web_screenshot, "_short_temp_root", lambda out: tmp_path)

    with pytest.raises(web_screenshot.WebScreenshotError, match=r"exit_code=0"):
        web_screenshot.screenshot_web("file:///fixture.html", tmp_path / "missing.png")


@pytest.mark.parametrize('error', [subprocess.TimeoutExpired('fixture', 1), KeyboardInterrupt()])
def test_browser_failure_or_cancel_removes_its_profile(monkeypatch, tmp_path, error):
    monkeypatch.setattr(web_screenshot, 'find_browser', lambda: 'browser-under-test')
    monkeypatch.setattr(web_screenshot, '_short_temp_root', lambda out: tmp_path)

    def fail(*args, **kwargs):
        raise error

    monkeypatch.setattr(web_screenshot.subprocess, 'run', fail)
    with pytest.raises(type(error)):
        web_screenshot.screenshot_web('http://127.0.0.1/fixture', tmp_path / 'page.png')
    assert list((tmp_path / 'c').iterdir()) == []


@pytest.mark.parametrize('cleanup_error', [
    PermissionError('synthetic locked profile'),
    OSError(errno.ENOTEMPTY, 'synthetic busy directory'),
])
def test_profile_cleanup_failure_cannot_be_reported_as_success(monkeypatch, tmp_path, cleanup_error):
    monkeypatch.setattr(web_screenshot, 'find_browser', lambda: 'browser-under-test')
    monkeypatch.setattr(web_screenshot, '_short_temp_root', lambda out: tmp_path)
    output = tmp_path / 'page.png'

    def capture(*args, **kwargs):
        output.write_bytes(b'fixture screenshot')
        return subprocess.CompletedProcess(args=args[0], returncode=0, stdout=b'', stderr=b'')

    def locked(path, ignore_errors=False):
        if not ignore_errors:
            raise cleanup_error

    monkeypatch.setattr(web_screenshot.subprocess, 'run', capture)
    monkeypatch.setattr(web_screenshot.shutil, 'rmtree', locked)
    ticks = iter((0.0, 6.0))
    monkeypatch.setattr(web_screenshot.time, 'monotonic', lambda: next(ticks))
    monkeypatch.setattr(web_screenshot, '_wait_for_screenshot', lambda _: True)
    with pytest.raises(web_screenshot.WebScreenshotError, match='profile cleanup'):
        web_screenshot.screenshot_web('http://127.0.0.1/fixture', output)


@pytest.mark.parametrize('error', [
    PermissionError('browser child is releasing its profile'),
    OSError(errno.ENOTEMPTY, 'browser child is finishing directory writes'),
])
def test_profile_cleanup_waits_for_transient_browser_lock(monkeypatch, tmp_path, error):
    profile = tmp_path / 'owned-profile'
    profile.mkdir()
    remove = web_screenshot.shutil.rmtree
    calls = []

    def transient_lock(path):
        calls.append(path)
        if len(calls) == 1:
            raise error
        remove(path)

    monkeypatch.setattr(web_screenshot.shutil, 'rmtree', transient_lock)
    monkeypatch.setattr(web_screenshot.time, 'sleep', lambda _: None)
    web_screenshot._remove_browser_directory(profile)
    assert len(calls) == 2
    assert not profile.exists()


def test_profile_cleanup_recognizes_windows_directory_not_empty(monkeypatch, tmp_path):
    error = OSError('Windows directory still busy')
    error.winerror = 145
    ticks = iter((0.0, 6.0))
    monkeypatch.setattr(web_screenshot.time, 'monotonic', lambda: next(ticks))

    def fail(path):
        raise error

    monkeypatch.setattr(web_screenshot.shutil, 'rmtree', fail)
    with pytest.raises(OSError) as caught:
        web_screenshot._remove_browser_directory(tmp_path)
    assert caught.value is error
    # Both ticks were consumed: failure was classified as retryable, then timed out.
    assert list(ticks) == []


def test_profile_cleanup_retries_while_owned_root_reappears(monkeypatch, tmp_path):
    """A late browser child can recreate the owned root after rmtree returns."""
    profile = tmp_path / 'owned-profile'
    profile.mkdir()
    remove = web_screenshot.shutil.rmtree
    calls = []

    def late_child_writes_root(path):
        calls.append(path)
        if len(calls) == 1:
            remove(path)
            (web_screenshot.Path(path) / 'Variations').mkdir(parents=True)
            (web_screenshot.Path(path) / 'Variations' / 'seed').write_bytes(b'late child')
            return
        remove(path)

    monkeypatch.setattr(web_screenshot.shutil, 'rmtree', late_child_writes_root)
    monkeypatch.setattr(web_screenshot.time, 'sleep', lambda _: None)
    web_screenshot._remove_browser_directory(profile)
    assert len(calls) == 2
    assert not profile.exists()


def test_profile_cleanup_does_not_trust_missing_child_while_root_remains(monkeypatch, tmp_path):
    """FileNotFoundError for a vanished child must not hide a still-owned root."""
    profile = tmp_path / 'owned-profile'
    profile.mkdir()
    remove = web_screenshot.shutil.rmtree
    calls = []

    def missing_child_race(path):
        calls.append(path)
        if len(calls) == 1:
            raise FileNotFoundError('child vanished during traversal')
        remove(path)

    monkeypatch.setattr(web_screenshot.shutil, 'rmtree', missing_child_race)
    monkeypatch.setattr(web_screenshot.time, 'sleep', lambda _: None)
    web_screenshot._remove_browser_directory(profile)
    assert len(calls) == 2
    assert not profile.exists()


def test_profile_cleanup_fails_when_owned_root_is_never_removed(monkeypatch, tmp_path):
    """A root that persists past the deadline must still be reported as a failure."""
    profile = tmp_path / 'owned-profile'
    profile.mkdir()
    ticks = iter((0.0, 6.0))

    def never_removed(path):
        (web_screenshot.Path(path) / 'late-child').write_bytes(b'still writing')

    monkeypatch.setattr(web_screenshot.shutil, 'rmtree', never_removed)
    monkeypatch.setattr(web_screenshot.time, 'monotonic', lambda: next(ticks))
    monkeypatch.setattr(web_screenshot.time, 'sleep', lambda _: None)
    with pytest.raises(OSError) as caught:
        web_screenshot._remove_browser_directory(profile)
    assert 'still exists after cleanup' in str(caught.value)
    assert list(ticks) == []
