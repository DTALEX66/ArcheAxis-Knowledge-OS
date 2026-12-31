"""Classify the one ordinary, existing real-process Mac CI test.

The runner captures its test output privately. This helper publishes only
fixed status/count information, never raw logs, paths, credentials or data.
A zero test exit is necessary but not sufficient for a passing receipt.
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from scripts.runtime import macos_ci_startup_preflight as preflight

TEST = "acknowledged_objects_survive_response_then_normal_exit_and_reopen"
MAX_LOG_BYTES = 1024 * 1024
PASS_LINE = re.compile(rb"^test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; 1 filtered out; finished in [0-9]+(?:\.[0-9]+)?s$", re.MULTILINE)


def evaluate(exit_code: int, data: bytes) -> dict:
    receipt = {"status": "FAILED", "category": "NORMAL_CORE_TEST_FAILED",
               "test_process_exit_code": exit_code, "normal_core_exit_codes": None,
               "native_qualification": "NOT_RUN",
               "worker_execution": "NOT_RUN", "release": "NOT_RUN"}
    if len(data) > MAX_LOG_BYTES:
        receipt["category"] = "NORMAL_TEST_LOG_LIMIT"
    elif exit_code == 0:
        # The selected original test asserts two normal child exits, and
        # exact document/source readback after the second process starts.
        selected = b"test " + TEST.encode("ascii") + b" ... ok"
        lines = data.splitlines()
        if lines.count(selected) == 1 and len(PASS_LINE.findall(data)) == 1 and not any(
                line.startswith(b"test result: FAILED") or line.endswith(b" ... FAILED")
                for line in lines):
            receipt.update(status="PASSED", category="NORMAL_READBACK_AND_TWO_CLEAN_EXITS",
                           normal_core_exit_codes=[0, 0])
        else:
            receipt["category"] = "NORMAL_TEST_RECEIPT_MISMATCH"
    else:
        # Existing test's bounded normal-startup diagnostic may be present.
        # Different lines or multiple conflicting readiness failures are not
        # guessed. Input and captured paths are never emitted.
        diagnostics = [line.split(b"Core readiness Disconnected:", 1)[1].strip()
                       for line in data.splitlines() if line.startswith(b"Core readiness Disconnected:")]
        timeouts = [line for line in data.splitlines() if line.startswith(b"Core readiness Timeout:")]
        if len(diagnostics) == 1 and not timeouts:
            receipt["category"] = preflight.classify(exit_code, diagnostics[0])["category"]
        elif len(timeouts) == 1 and not diagnostics:
            receipt["category"] = "READINESS_TIMEOUT"
        elif diagnostics or timeouts:
            receipt["category"] = "STARTUP_DIAGNOSTIC_AMBIGUOUS"
        # Failure of the parent test does not prove a particular child code.
    return receipt


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exit-code", type=int, required=True)
    parser.add_argument("--log", type=Path, required=True)
    args = parser.parse_args()
    try:
        with args.log.open("rb") as stream:
            result = evaluate(args.exit_code, stream.read(MAX_LOG_BYTES + 1))
    except OSError:
        result = {"status": "FAILED", "category": "NORMAL_TEST_LOG_UNAVAILABLE",
                  "test_process_exit_code": args.exit_code, "normal_core_exit_codes": None,
                  "native_qualification": "NOT_RUN", "worker_execution": "NOT_RUN", "release": "NOT_RUN"}
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result["status"] == "PASSED" else 1


if __name__ == "__main__":
    raise SystemExit(main())
