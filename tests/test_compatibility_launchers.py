"""Exercise compatibility commands from outside a checkout without installing dependencies."""

import json
import os
import shutil
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
HELP = Path("scripts/runtime/launcher_help.txt")
LAUNCH = Path("scripts/launch")


class CompatibilityLaunchers(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory(prefix="launcher test ")
        self.addCleanup(temporary.cleanup)
        self.caller = Path(temporary.name)
        self.repo = self.caller / "sample repository"
        (self.repo / HELP).parent.mkdir(parents=True)
        shutil.copyfile(ROOT / HELP, self.repo / HELP)
        (self.repo / LAUNCH).mkdir()
        for name in ("run_all.sh", "run_all.bat", "run_windows.bat", "run_windows.ps1", "ecosystem.config.cjs"):
            self.assertFalse((ROOT / name).exists(), name)
            shutil.copyfile(ROOT / LAUNCH / name, self.repo / LAUNCH / name)

    def invoke(self, name, *args, **options):
        script = str(self.repo / LAUNCH / name)
        if name.endswith(".bat"):
            command = ["cmd.exe", "/d", "/c", script]
        elif name.endswith(".ps1"):
            command = [shutil.which("pwsh") or "pwsh", "-NoProfile", "-File", script]
        else:
            command = ["bash", script]
        return subprocess.run(
            [*command, *args], cwd=self.caller, capture_output=True, text=True,
            encoding="oem" if name.endswith(".bat") else "utf-8", **options
        )

    def test_help_and_unknown_options_never_bootstrap_or_migrate(self):
        scripts = (
            ["run_all.bat", "run_windows.bat", "run_windows.ps1"]
            if os.name == "nt"
            else ["run_all.sh"]
        )
        help_text = (self.repo / HELP).read_text(encoding="utf-8")
        self.assertIn("node scripts/runtime/frontend.mjs build", help_text)
        self.assertIn("npm --prefix frontend run tauri -- build --no-bundle", help_text)
        self.assertIn("Legacy compatibility only", help_text)
        for name in scripts:
            with self.subTest(script=name):
                self.assertIn((LAUNCH / name).as_posix(), help_text)
                help_result = self.invoke(name, "--help")
                self.assertEqual(help_result.returncode, 0, help_result.stderr)
                self.assertEqual(help_result.stdout, help_text)
                bad = self.invoke(name, "--typo")
                self.assertEqual(bad.returncode, 2, bad.stderr)
                self.assertIn("--help", bad.stderr)
                self.assertFalse((self.repo / ".venv").exists())
                self.assertFalse((self.repo / ".project-local").exists())

    @unittest.skipUnless(os.name == "nt", "Windows shell entry points")
    def test_windows_bootstrap_uses_repository_paths_and_propagates_uv_failure(self):
        # The only available uv is a failing recorder. Never create a venv or install packages.
        bin_dir = self.caller / "fixture-bin"
        bin_dir.mkdir()
        (bin_dir / "uv.cmd").write_text(
            '@echo off\n'
            'if /i not "%CD%"=="%EXPECTED_ROOT%" exit /b 92\n'
            'if /i not "%TEMP%"=="%EXPECTED_ROOT%\\.project-local\\task-runtime\\tmp" exit /b 93\n'
            'if /i not "%UV_CACHE_DIR%"=="%EXPECTED_ROOT%\\.project-local\\cache\\uv" exit /b 94\n'
            'if not "%~1"=="venv" exit /b 95\n'
            'exit /b 37\n',
            encoding="ascii",
        )
        env = dict(os.environ, EXPECTED_ROOT=str(self.repo), LOCALAPPDATA=str(self.caller / "profile"))
        env.pop("UV", None)
        env["PATH"] = os.pathsep.join([str(bin_dir), str(Path(os.environ["SystemRoot"]) / "System32")])
        for name in ("run_windows.bat", "run_windows.ps1"):
            with self.subTest(script=name):
                result = self.invoke(name, env=env)
                self.assertEqual(result.returncode, 37, result.stderr)
                self.assertFalse((self.repo / ".venv").exists())
                self.assertFalse((self.caller / ".project-local").exists())

    @unittest.skipUnless(shutil.which("node"), "PM2 configuration requires Node")
    def test_pm2_entries_resolve_repository_without_starting_services(self):
        source = self.repo / LAUNCH / "ecosystem.config.cjs"
        output = subprocess.check_output(
            ["node", "-e", "console.log(JSON.stringify(require(process.argv[1]).apps))", str(source)],
            cwd=self.caller, text=True, encoding="utf-8",
        )
        apps = json.loads(output)
        self.assertEqual([a["args"] for a in apps], ["-m app.runtime_entrypoint core", "scripts/sleep_loop_worker.py"])
        for app in apps:
            self.assertEqual(Path(app["cwd"]), self.repo)
            for field in ("out_file", "error_file"):
                self.assertTrue(Path(app[field]).is_relative_to(self.repo / ".project-local"))

    def test_migration_precedes_service_and_propagates_failures(self):
        # Real shell and subprocesses, with an isolated recorder replacing only dev.py.
        (self.repo / "scripts/runtime/dev.py").write_text(
            'import os, sys\n'
            'assert sys.argv[1:-1] == ["--", "python", "-m", "app.runtime_entrypoint"]\n'
            'with open("calls", "a") as log: print(sys.argv[-1], file=log)\n'
            'sys.exit(int(os.environ[sys.argv[-1].upper() + "_STATUS"]))\n',
            encoding="utf-8",
        )
        if os.name == "nt":
            name, activate = "run_all.bat", self.repo / ".venv/Scripts/activate.bat"
            content = 'set "PATH=%TEST_BIN%;%PATH%"\nexit /b 0\n'
        else:
            name, activate = "run_all.sh", self.repo / ".venv/bin/activate"
            content = 'export PATH="$TEST_BIN:$PATH"\n'
        activate.parent.mkdir(parents=True)
        activate.write_text(content, encoding="utf-8")
        calls = self.repo / "calls"
        for migration, service in ((19, 0), (0, 23), (0, 0)):
            with self.subTest(migration=migration, service=service):
                calls.write_text("", encoding="utf-8")
                env = dict(
                    os.environ,
                    TEST_BIN=str(Path(sys.executable).parent),
                    MIGRATE_STATUS=str(migration),
                    CORE_STATUS=str(service),
                )
                result = self.invoke(name, env=env)
                self.assertEqual(result.returncode, migration or service, result.stderr)
                self.assertIn("Legacy Python HTTP service only", result.stderr)
                expected = ["migrate"] if migration else ["migrate", "core"]
                self.assertEqual(calls.read_text(encoding="utf-8").splitlines(), expected)
