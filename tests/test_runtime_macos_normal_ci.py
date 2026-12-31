"""Synthetic normal startup result contracts; never starts Core or CI."""
import json
import unittest

from scripts.runtime import macos_normal_ci_result as result


def passing_log():
    return (b"running 1 test\n" + b"test " + result.TEST.encode("ascii") +
            b" ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 1 filtered out; finished in 0.12s\n")


class TestOrdinaryResult(unittest.TestCase):
    def test_reports_only_expected_test_and_clean_exit(self):
        report = result.evaluate(0, passing_log())
        self.assertEqual(report["status"], "PASSED")
        self.assertEqual(report["normal_core_exit_codes"], [0, 0])
        self.assertEqual(report["native_qualification"], "NOT_RUN")
        self.assertEqual(report["worker_execution"], "NOT_RUN")

    def test_zero_exit_without_exact_test_or_count_is_failure(self):
        for data in [b"", passing_log().replace(b"1 filtered out", b"2 filtered out"),
                     passing_log().replace(result.TEST.encode("ascii"), b"unrelated"),
                     passing_log() + b"test other ... FAILED\n",
                     passing_log() + passing_log()]:
            with self.subTest(data=data):
                self.assertEqual(result.evaluate(0, data)["status"], "FAILED")

    def test_nonzero_exit_remains_failure_even_with_pass_text(self):
        report = result.evaluate(1, passing_log())
        self.assertEqual(report["status"], "FAILED")
        self.assertIsNone(report["normal_core_exit_codes"])
        self.assertEqual(report["test_process_exit_code"], 1)

    def test_allowlisted_normal_readiness_failure(self):
        report = result.evaluate(101, b"Core readiness Disconnected: failed to open workspace\n")
        self.assertEqual(report["category"], "WORKSPACE_OPEN_FAILED")
        self.assertIsNone(report["normal_core_exit_codes"])
        self.assertEqual(report["test_process_exit_code"], 101)

    def test_timeout_and_unknown_evidence_not_disclosed(self):
        report = result.evaluate(101, b"Core readiness Timeout: synthetic private message\n")
        self.assertEqual(report["category"], "READINESS_TIMEOUT")
        self.assertNotIn("synthetic private message", json.dumps(report))
        unknown = result.evaluate(101, b"Core readiness Disconnected: synthetic private message\n")
        self.assertEqual(unknown["category"], "STARTUP_DIAGNOSTIC_UNCLASSIFIED")
        self.assertNotIn("synthetic private message", json.dumps(unknown))

    def test_bounded_and_ambiguous_diagnostics(self):
        self.assertEqual(result.evaluate(0, b"x" * (result.MAX_LOG_BYTES + 1))["category"],
                         "NORMAL_TEST_LOG_LIMIT")
        lines = (b"Core readiness Disconnected: failed to open workspace\n"
                 b"Core readiness Timeout: synthetic private message\n")
        self.assertEqual(result.evaluate(101, lines)["category"], "STARTUP_DIAGNOSTIC_AMBIGUOUS")
