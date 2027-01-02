"""SDK response authority across LiteLLM legacy and current refusal shapes."""
from __future__ import annotations

import base64
import hashlib
import importlib.util
import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
REFUSAL = "synthetic provider refusal - not for publication"
VERDICT = '{"status":"faithful","basis":"fixture comparison"}'


def load(relative: str, name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def response(message, *, object_style=False):
    if object_style:
        return SimpleNamespace(
            model="provider/actual",
            choices=[SimpleNamespace(message=message, finish_reason="stop")],
            usage=SimpleNamespace(total_tokens=12),
        )
    return {
        "model": "provider/actual",
        "choices": [{"message": message, "finish_reason": "stop"}],
        "usage": {"total_tokens": 12},
    }


class LiteLLMRefusalContract(unittest.TestCase):
    def setUp(self):
        self.adapter = load("shared-contracts/adapters/llm/litellm_adapter.py", "refusal_adapter_fixture")
        self.worker = load("services/python-workers/machine/document_check.py", "refusal_worker_fixture")

    def check_worker(self, mocked_response, *, refused):
        original = b"Synthetic original"
        request = {
            "schema": "archeaxis.document-check.request/v1",
            "attempt_id": "attempt",
            "request_check_id": "check",
            "document_id": "doc",
            "version": 1,
            "content_sha256": "a" * 64,
            "dimension": "recognition_fidelity",
            "text": original.decode(),
            "original": {
                "media_type": "text/plain",
                "sha256": hashlib.sha256(original).hexdigest(),
                "content_base64": base64.b64encode(original).decode(),
            },
            "recognition": {"job_id": "job", "result_sha256": "b" * 64, "text": original.decode()},
            "config": {
                "provider": "openai",
                "model": "openai/explicit",
                "credential_ref": "aak_cred_" + "c" * 32,
                "endpoint": None,
                "max_tokens": 512,
                "timeout_seconds": 10,
                "search_limit": 1,
            },
        }
        calls = []

        def completion(**kwargs):
            calls.append(kwargs)
            return mocked_response

        with (
            patch.dict(sys.modules, {"litellm": SimpleNamespace(completion=completion)}),
            patch.object(self.worker, "donor", return_value=self.adapter) as donor,
            patch.object(self.worker, "read_product_credential", return_value=bytearray(b"fixture-only")),
            patch.object(self.worker, "authorize_dispatch") as dispatch,
        ):
            result = self.worker.execute(request)
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0]["timeout"], 10)
        self.assertEqual(calls[0]["num_retries"], 0)
        self.assertEqual(calls[0]["model"], "openai/explicit")
        donor.assert_called_once_with("llm_adapter")
        dispatch.assert_called_once()
        if refused:
            self.assertEqual(result["outcome"], "failed", "refused output is not a verdict")
            self.assertEqual(result["status"], "failed")
            self.assertEqual(result["reason"], "provider_call_failed")
            self.assertEqual(result["raw_response"], "")
            self.assertEqual(result["basis"], "")
            self.assertIsNone(result["engine_receipt"])
            self.assertNotIn(REFUSAL, json.dumps(result))
        else:
            self.assertEqual(result["outcome"], "succeeded")
            self.assertEqual(result["status"], "faithful")
            self.assertEqual(result["raw_response"], VERDICT)
            self.assertEqual(result["engine_receipt"]["finish_reason"], "stop")
            self.assertEqual(result["engine_receipt"]["model"], "provider/actual")

    def test_legacy_nested_dictionary_refusal_blocks_verdict(self):
        self.check_worker(response({"content": VERDICT, "provider_specific_fields": {"refusal": REFUSAL}}), refused=True)

    def test_legacy_nested_object_refusal_blocks_verdict(self):
        message = SimpleNamespace(content=VERDICT, provider_specific_fields={"refusal": REFUSAL})
        self.check_worker(response(message, object_style=True), refused=True)

    def test_lts_top_level_dictionary_refusal_blocks_verdict(self):
        self.check_worker(response({"content": VERDICT, "refusal": REFUSAL}), refused=True)

    def test_lts_top_level_object_refusal_blocks_verdict(self):
        self.check_worker(response(SimpleNamespace(content=VERDICT, refusal=REFUSAL), object_style=True), refused=True)

    def test_absent_refusal_preserves_valid_verdict(self):
        self.check_worker(response({"content": VERDICT}), refused=False)

    def test_null_refusal_preserves_valid_verdict(self):
        self.check_worker(response({"content": VERDICT, "refusal": None}), refused=False)

    def test_empty_refusal_preserves_valid_verdict(self):
        self.check_worker(response({"content": VERDICT, "provider_specific_fields": {"refusal": ""}}), refused=False)

    def test_direct_adapter_preserves_exception(self):
        def completion(**kwargs):
            raise TimeoutError("fixture timeout")
        with patch.dict(sys.modules, {"litellm": SimpleNamespace(completion=completion)}):
            with self.assertRaises(TimeoutError):
                self.adapter.complete("fixture", model="openai/explicit", timeout=10, num_retries=0)


if __name__ == "__main__":
    unittest.main()
