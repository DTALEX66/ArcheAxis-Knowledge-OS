"""Synthetic filesystem/environment contracts; no real Mac or Core execution."""
from dataclasses import replace
from pathlib import Path
import tempfile
import unittest
import json
import os
import stat
import subprocess
import sys

from scripts.runtime import macos_ci_startup_preflight as helper


@unittest.skipUnless(os.name == "posix", "POSIX-only test-fixture semantics")
class MacStartupPreflightTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.python_root = self.root / "python-install"
        self.python_root.mkdir()
        self.bin = self.python_root / "bin"
        self.bin.mkdir()
        self.entity = self.bin / "python3.12"
        self.entity.write_bytes(b"synthetic executable; not started")
        self.entity.chmod(0o700)
        self.python = self.bin / "python"
        self.python.symlink_to("python3.12")
        self.runner = self.root / "runner"
        self.runner.mkdir(mode=0o700)
        self.env_file = self.runner / "env"
        self.env_file.write_text("EXISTING=unchanged\n", encoding="utf-8")
        self.env_file.chmod(0o600)
        self.env = {"GITHUB_ACTIONS": "true", "RUNNER_OS": "macOS", "RUNNER_ARCH": "ARM64",
                    "pythonLocation": str(self.python_root), "RUNNER_TEMP": str(self.runner),
                    "GITHUB_ENV": str(self.env_file)}
        self.identity = helper.RuntimeIdentity("Darwin", "arm64", "15.5", (3, 12, 10), self.python)

    def test_read_only_plan_no_changes(self):
        before = self.env_file.read_bytes()
        result = helper.plan(self.env, self.identity)
        self.assertEqual(result.python, self.entity)
        self.assertEqual(result.runner_temp, self.runner)
        self.assertEqual(self.env_file.read_bytes(), before)
        self.assertEqual(list(self.runner.iterdir()), [self.env_file])

    def test_prepare_fixed_values_only_private_temp_and_existing_env_retained(self):
        receipt = helper.prepare(self.env, self.identity)
        self.assertEqual(receipt["status"], "CI_STARTUP_ENVIRONMENT_PREPARED")
        self.assertFalse(receipt["launch_authorized"])
        self.assertEqual(receipt["worker_execution"], "NOT_RUN")
        lines = self.env_file.read_text().splitlines()
        self.assertIn("EXISTING=unchanged", lines)
        self.assertIn(f"ARCHEAXIS_PYTHON={self.entity}", lines)
        temporary = Path(next(line.split("=", 1)[1] for line in lines if line.startswith("TMPDIR=")))
        self.assertEqual(temporary.parent, self.runner)
        self.assertEqual(stat.S_IMODE(temporary.stat().st_mode), 0o700)
        self.assertEqual(list(temporary.iterdir()), [])

    def test_mismatched_identity_refused_without_mutation(self):
        for changed in [replace(self.identity, system="Linux"), replace(self.identity, machine="x86_64"),
                        replace(self.identity, mac_release="14.7"), replace(self.identity, python_version=(3, 12, 11))]:
            with self.subTest(changed=changed):
                with self.assertRaises(helper.Refused):
                    helper.prepare(self.env, changed)
        self.assertEqual(list(self.runner.iterdir()), [self.env_file])
        self.assertEqual(self.env_file.read_text(), "EXISTING=unchanged\n")

    def test_missing_declared_runner_fields_refused(self):
        for field in ("pythonLocation", "RUNNER_TEMP", "GITHUB_ENV"):
            env = dict(self.env)
            del env[field]
            with self.assertRaises(helper.Refused):
                helper.plan(env, self.identity)

    def test_real_runner_root_required_not_alias(self):
        alias = self.root / "runner-alias"
        alias.symlink_to(self.runner, target_is_directory=True)
        env = {**self.env, "RUNNER_TEMP": str(alias), "GITHUB_ENV": str(alias / "env")}
        with self.assertRaises(helper.Refused):
            helper.prepare(env, self.identity)
        self.assertEqual(list(self.runner.iterdir()), [self.env_file])

    def test_environment_file_must_be_real_and_inside_runner(self):
        foreign = self.root / "foreign"
        foreign.write_text("unchanged")
        alias = self.runner / "env-alias"
        alias.symlink_to(foreign)
        for target in (foreign, alias):
            with self.subTest(target=target):
                with self.assertRaises(helper.Refused):
                    helper.prepare({**self.env, "GITHUB_ENV": str(target)}, self.identity)
        self.assertEqual(foreign.read_text(), "unchanged")

    def test_python_installation_has_real_entity_within_official_root(self):
        outside = self.root / "other-interpreter"
        outside.write_bytes(b"not executed")
        outside.chmod(0o700)
        foreign_link = self.bin / "other"
        foreign_link.symlink_to(outside)
        with self.assertRaises(helper.Refused):
            helper.plan(self.env, replace(self.identity, executable=foreign_link))
        with self.assertRaises(helper.Refused):
            helper.plan(self.env, replace(self.identity, executable=outside))

    def test_nonprivate_runner_path_refused(self):
        self.runner.chmod(0o777)
        with self.assertRaises(helper.Refused):
            helper.plan(self.env, self.identity)
        self.runner.chmod(0o700)

    def test_classifier_cli_reports_failure_exit_without_raw_diagnostic(self):
        result = subprocess.run([sys.executable, "-B", str(Path(helper.__file__)),
                                 "classify", "--exit-code", "1"],
                                input=b"failed to open workspace\nprivate synthetic output",
                                capture_output=True, check=False)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(json.loads(result.stdout)["category"], "WORKSPACE_OPEN_FAILED")
        self.assertNotIn(b"private synthetic output", result.stdout + result.stderr)

    def test_report_known_category_only_not_raw_input(self):
        result = helper.classify(1, b"failed to open workspace\nsynthetic private diagnostic")
        self.assertEqual(result["category"], "WORKSPACE_OPEN_FAILED")
        self.assertNotIn("synthetic private diagnostic", json.dumps(result))
        self.assertFalse(result["launch_authorized"])

    def test_unknown_and_bounded_diagnostics_no_sensitive_echo(self):
        for stderr, expected in [(b"unrecognized synthetic output", "STARTUP_DIAGNOSTIC_UNCLASSIFIED"),
                                 (b"", "STARTUP_DIAGNOSTIC_EMPTY"),
                                 (b"x" * (helper.MAX_DIAGNOSTIC_BYTES + 1), "STARTUP_DIAGNOSTIC_LIMIT")]:
            with self.subTest(expected=expected):
                result = helper.classify(2, stderr)
                self.assertEqual(result["category"], expected)
                self.assertEqual(result["exit_code"], 2)
                self.assertEqual(set(result), {"status", "category", "exit_code",
                                              "native_qualification", "launch_authorized"})
        self.assertEqual(helper.classify(None, b"")["category"], "READINESS_TIMEOUT")


if __name__ == "__main__":
    unittest.main()
