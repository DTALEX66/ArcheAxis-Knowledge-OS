"""Raw-first HTTP HTML charset boundary; no network, browser, OCR or source writes."""
from __future__ import annotations

import base64
import hashlib
import sys
import types
import unittest
from unittest.mock import patch

from app.ingestion.web import capture_web
from shared.safe_http import SafeHTTPResponse


class _MemoryOriginalStore:
    def __init__(self):
        self.writes = []

    def store_original(self, raw, name, *, mime_type):
        self.writes.append((raw, name, mime_type))
        return types.SimpleNamespace(sha256=hashlib.sha256(raw).hexdigest())


class TestWebCaptureCharset(unittest.TestCase):
    def capture(self, raw, content_type, donor=None):
        store = _MemoryOriginalStore()
        calls = []
        def fetch_once(url, policy):
            calls.append(url)
            if len(calls) > 1:
                raise AssertionError("capture must not fetch more than once")
            return SafeHTTPResponse("https://example.invalid/final", 200,
                                    {"Content-Type": content_type, "ETag": "fixture-r1"}, raw)
        if donor is not None:
            def extract(html, **kwargs):
                self.assertEqual(store.writes, [(raw, "https://example.invalid/final", "text/html")])
                return donor(html, **kwargs)
            module = types.SimpleNamespace(extract=extract)
        else:
            module = None
        with patch.dict(sys.modules, {"trafilatura": module}):
            result = capture_web("https://example.invalid/start", raw_fetcher=fetch_once, raw_store=store)
        self.assertEqual(calls, ["https://example.invalid/start"])
        self.assertEqual(store.writes, [(raw, "https://example.invalid/final", "text/html")])
        self.assertEqual(base64.b64decode(result["raw"]), raw)
        self.assertEqual(result["receipt"]["raw_hash"], hashlib.sha256(raw).hexdigest())
        self.assertEqual(result["receipt"]["raw_bytes"], len(raw))
        self.assertEqual(result["receipt"]["text_chars"], len(result["text"]))
        self.assertEqual(result["receipt"]["final_url"], "https://example.invalid/final")
        self.assertEqual(result["receipt"]["etag"], "fixture-r1")
        return result

    def test_gbk_transport_header_recovers_actual_chinese(self):
        raw = "<html><body>中文网页原件</body></html>".encode("gbk")
        result = self.capture(raw, "text/html; charset=GBK")
        self.assertIn("中文网页原件", result["text"])
        self.assertNotIn("\ufffd", result["text"])
        self.assertEqual(result["decoding"], {"encoding": "gbk", "encoding_source": "media_type", "status": "decoded"})
        self.assertEqual(result["receipt"]["engine"], "safe-http+raw")

    def test_meta_gb18030_and_utf16_bom_recover_without_external_fetch(self):
        raw = '<meta charset="gb18030"><p>中文𠀀</p>'.encode("gb18030")
        result = self.capture(raw, "text/html")
        self.assertIn("中文𠀀", result["text"])
        self.assertEqual(result["decoding"]["encoding_source"], "html_meta")
        result = self.capture("<p>中文</p>".encode("utf-16"), "text/html")
        self.assertIn("中文", result["text"])
        self.assertEqual(result["decoding"]["encoding_source"], "bom")

    def test_decoded_snapshot_reaches_optional_extractor_only_after_original_retained(self):
        calls = []
        def donor(html, **_kwargs):
            calls.append(html)
            self.assertIn("中文网页原件", html)
            self.assertNotIn("\ufffd", html)
            return "中文网页原件"
        raw = "<html><body>中文网页原件</body></html>".encode("gbk")
        result = self.capture(raw, "text/html; charset=gbk", donor=donor)
        self.assertEqual(result["text"], "中文网页原件")
        self.assertEqual(len(calls), 1)
        # This donor is a fixture; no claim of actual Trafilatura runtime.
        self.assertEqual(result["loss_report"]["status"], "not_assessed")

    def test_explicit_unsupported_conflicting_and_malformed_charset_keeps_raw_without_text(self):
        calls = []
        def donor(*_, **__):
            calls.append(True)
            raise AssertionError("undecodable body must not reach extraction")
        cases = [(b"<p>text</p>", "text/html; charset=base64"),
                 (b"<p>text</p>", "text/html; charset=gbk; charset=utf-8"),
                 (b"<p>\xff</p>", "text/html; charset=utf-8"),
                 ("<p>中文</p>".encode("utf-8-sig"), "text/html; charset=gbk"),
                 (b'<meta charset="gbk"><meta charset="utf-8"><p>text</p>', "text/html")]
        for raw, media_type in cases:
            with self.subTest(media_type=media_type, raw_hash=hashlib.sha256(raw).hexdigest()):
                result = self.capture(raw, media_type, donor=donor)
                self.assertEqual(result["text"], "")
                self.assertEqual(result["receipt"]["text_chars"], 0)
                self.assertEqual(result["decoding"]["status"], "unsupported")
                self.assertIsNone(result["decoding"]["encoding"])
                self.assertEqual(result["loss_report"]["status"], "degraded")
                self.assertIn("HTML not decoded; no extracted text; original bytes retained", result["loss_report"]["warnings"])
        self.assertEqual(calls, [])

    def test_undeclared_non_utf8_loss_is_explicit_raw_display_not_extraction(self):
        calls = []
        def donor(*_, **__):
            calls.append(True)
            raise AssertionError("lossy body must not reach extraction")
        result = self.capture(b"<p>bad \xff byte</p>", "text/html", donor=donor)
        self.assertIn("\ufffd", result["text"])
        self.assertEqual(result["decoding"]["status"], "degraded")
        self.assertEqual(result["decoding"]["encoding"], "utf-8-replace")
        self.assertIn("undeclared HTML bytes were not UTF-8; replacement characters introduced",
                      result["loss_report"]["warnings"])
        self.assertEqual(calls, [])

    def test_existing_utf8_fallback_loss_report_preserved(self):
        result = self.capture(b"<html><body>normal original</body></html>", "text/html; charset=utf-8")
        self.assertEqual(result["loss_report"], {"status": "degraded", "warnings": ["content extraction unavailable; raw HTML retained"]})
        self.assertIn("normal original", result["text"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
