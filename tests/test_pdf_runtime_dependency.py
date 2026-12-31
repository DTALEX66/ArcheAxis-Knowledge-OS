"""Input-free dependency hello and version-bound PDF receipts, no model/service."""

import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from tests.golden_pdf_fixture import build_text_pdf

DEPENDENCY = "pypdfium2+pdfplumber+pdfminer-six"
VERSION = "5.12.1+152.0.7947.0+0.11.10+20260107+geometry.1"
ROOT = Path(__file__).resolve().parents[1]
WORKER = ROOT / "services/python-workers/document/worker_pdf.py"


def hello(mode):
    # Faults are negative controls in a child only. The healthy path imports
    # the actual wheels, and the missing case runs with site packages disabled.
    program = r"""
import runpy, sys
mode, worker, staging = sys.argv[1:]
if mode not in ("missing", "real"):
    import pypdfium2
    if mode == "broken":
        del pypdfium2.PDFIUM_INFO
    elif mode == "wrong-module":
        del pypdfium2.PdfDocument
    elif mode == "unversioned":
        pypdfium2.PYPDFIUM_INFO = ""
    elif mode.startswith("version:"):
        pypdfium2.PYPDFIUM_INFO = mode[8:]
sys.argv = [worker, '--staging-root', staging]
runpy.run_path(worker, run_name='__main__')
"""
    with tempfile.TemporaryDirectory() as d:
        out = subprocess.run(
            [sys.executable, "-B", *(["-I", "-S"] if mode == "missing" else []), "-c", program, mode, str(WORKER), d],
            input=b"",
            capture_output=True,
            timeout=10,
        )
        frames = [json.loads(line) for line in out.stdout.splitlines()]
        import jsonschema

        schema = json.loads(
            (ROOT / "packages/contracts/v1/worker-protocol.schema.json").read_text(encoding="utf-8")
        )
        jsonschema.Draft202012Validator(schema["$defs"]["hello"]).validate(frames[0])
        return frames[0]


class PdfDependencyTests(unittest.TestCase):
    def assert_observed(self, mode, status):
        value = hello(mode)
        self.assertEqual(value["type"], "hello")
        self.assertEqual(
            value.get("runtime_dependency"), {"name": DEPENDENCY, "status": status, "version": None}
        )
        # A route is a declaration, never proof that its required engine works.
        self.assertIn("pdf.extract", value["capabilities"])

    def test_missing_dependency_is_not_healthy_hello(self):
        self.assert_observed("missing", "MISSING")

    def test_native_import_failure_is_distinct(self):
        self.assert_observed("broken", "IMPORT_FAILED")

    def test_missing_version_is_distinct_without_opening_document(self):
        self.assert_observed("unversioned", "VERSION_UNKNOWN")

    def test_absent_native_document_api_is_not_a_working_engine(self):
        self.assert_observed("wrong-module", "IMPORT_FAILED")

    def test_expected_ocr_lock_is_the_candidate_lock(self):
        import hashlib
        from app.ingestion.ocr_adapter import EXPECTED_OCR_LOCK_SHA256

        self.assertEqual(EXPECTED_OCR_LOCK_SHA256, hashlib.sha256((ROOT / "uv.lock").read_bytes()).hexdigest())

    def test_real_hello_observes_version_but_executes_no_document(self):
        value = hello("real")
        self.assertEqual(
            value["runtime_dependency"],
            {"name": DEPENDENCY, "status": "AVAILABLE", "version": VERSION},
        )

    def test_schema_worker_and_core_share_absolute_version_boundary(self):
        import jsonschema

        schema = json.loads(
            (ROOT / "packages/contracts/v1/worker-protocol.schema.json").read_text(encoding="utf-8")
        )
        validator = jsonschema.Draft202012Validator(schema["$defs"]["hello"])
        for version in ("1.0\n", "1" * 64 + "\n"):
            with self.subTest(version=repr(version)):
                value = hello("version:" + version)
                self.assertEqual(value["runtime_dependency"]["status"], "VERSION_UNKNOWN")
                value["runtime_dependency"] = {
                    "name": DEPENDENCY,
                    "status": "AVAILABLE",
                    "version": version,
                }
                self.assertTrue(list(validator.iter_errors(value)))
                value["runtime_dependency"]["name"] = "pymupdf"
                value["worker"]["name"] = "python-worker-pdf-ndjson"
                self.assertTrue(list(validator.iter_errors(value)))

    def test_file_receipt_has_actual_loaded_engine_version(self):
        spec = importlib.util.spec_from_file_location("pdf_dependency_test_worker", WORKER)
        worker = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(worker)
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "controlled.pdf"
            path.write_bytes(build_text_pdf(["Controlled PDF 6371 km"]))
            result = worker.extract(str(path))
        self.assertIn("6371 km", result["text"])
        self.assertEqual(result["engine_version"], VERSION)
        self.assertEqual(result["loss_receipt"]["engine_version"], VERSION)
        self.assertEqual(
            result["loss_receipt"]["params"]["runtime_dependency"],
            {"name": DEPENDENCY, "status": "AVAILABLE", "version": VERSION},
        )


if __name__ == "__main__":
    unittest.main()
