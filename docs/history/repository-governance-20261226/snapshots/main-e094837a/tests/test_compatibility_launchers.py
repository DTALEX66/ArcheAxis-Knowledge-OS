"""Exercise root compatibility commands without installing dependencies or touching a workspace."""

import os
import shutil
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
HELP = Path("scripts/runtime/launcher_help.txt")


class CompatibilityLaunchers(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory(prefix="launcher test ")
        self.addCleanup(temporary.cleanup)
        self.caller = Path(temporary.name)
        self.repo = self.caller / "sample repository"
        (self.repo / HELP).parent.mkdir(parents=True)
        shutil.copyfile(ROOT / HELP, self.repo / HELP)
        for name in ("run_all.sh", "run_all.bat", "run_windows.bat", "run_windows.ps1"):
            shutil.copyfile(ROOT / name, self.repo / name)

    def invoke(self, name, *args, **options):
        script = str(self.repo / name)
        if name.endswith(".bat"):
            command = ["cmd.exe", "/d", "/c", script]
        elif name.endswith(".ps1"):
            command = ["pwsh", "-NoProfile", "-File", script]
        else:
            command = ["bash", script]
        return subprocess.run(
            [*command, *args], cwd=self.caller, capture_output=True, text=True, **options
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
                help_result = self.invoke(name, "--help")
                self.assertEqual(help_result.returncode, 0, help_result.stderr)
                self.assertEqual(help_result.stdout, help_text)
                bad = self.invoke(name, "--typo")
                self.assertEqual(bad.returncode, 2, bad.stderr)
                self.assertIn("--help", bad.stderr)
                self.assertFalse((self.repo / ".venv").exists())
                self.assertFalse((self.repo / ".project-local").exists())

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
