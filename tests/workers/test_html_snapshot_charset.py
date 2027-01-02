"""Focused existing html.structure charset regression; no network or model tests.

Uses the real worker and transport route. Anonymous memfd on Linux or an
isolated synthetic temporary file elsewhere. No original material or artifacts.
"""
from __future__ import annotations

import base64
import contextlib
import hashlib
import importlib.abc
import importlib.machinery
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
WORKER = "services/python-workers/web/worker_html.py"
TRANSPORT = "services/python-workers/transport/text_ndjson.py"


def _source(name):
    override = globals().get("_SOURCE_OVERRIDES", {})
    return override[name] if name in override else (ROOT / name).read_text(encoding="utf-8")


def _load(name, source, filename):
    module = types.ModuleType(name)
    module.__file__ = str(ROOT / filename)
    exec(compile(source, module.__file__, "exec"), module.__dict__)
    return module


class _WorkerLoader(importlib.abc.Loader):
    def create_module(self, spec):
        return None

    def exec_module(self, module):
        module.__file__ = str(ROOT / WORKER)
        exec(compile(_source(WORKER), module.__file__, "exec"), module.__dict__)


@contextlib.contextmanager
def _synthetic_file(raw):
    if hasattr(os, "memfd_create") and Path("/proc/self/fd").is_dir():
        fd = os.memfd_create("aaos-charset-fixture", flags=0)
        try:
            os.write(fd, raw)
            yield Path(f"/proc/self/fd/{fd}")
        finally:
            os.close(fd)
    else:
        with tempfile.TemporaryDirectory(prefix="aaos-html-charset-") as directory:
            file = Path(directory) / "synthetic-snapshot"
            file.write_bytes(raw)
            yield file


def _run_route(raw, media_type):
    transport = _load("transport_charset_fixture", _source(TRANSPORT), TRANSPORT)
    # In-memory source loader replaces file materialization only. The actual
    # transport's routing, media-type forwarding, error mapping and contract
    # projection execute unchanged.
    original_spec = transport.importlib.util.spec_from_file_location
    def route_spec(name, location, *args, **kwargs):
        if name == "route_worker" and Path(location).name == "worker_html.py":
            return importlib.machinery.ModuleSpec("route_worker", _WorkerLoader())
        return original_spec(name, location, *args, **kwargs)
    with _synthetic_file(raw) as source, patch.object(transport.importlib.util, "spec_from_file_location", side_effect=route_spec):
        result = transport._run_route(transport.ROUTES["html.structure"], source, media_type)
    return transport, result


def _assert_result(case, raw, media_type, text, encoding, source):
    _, result = _run_route(raw, media_type)
    params = result["loss_receipt"]["params"]
    case.assertIn(text, result["text"])
    case.assertNotIn("\ufffd", result["text"])
    case.assertEqual(params["encoding"], encoding)
    case.assertEqual(params["encoding_source"], source)
    case.assertEqual(params["source_sha256"], hashlib.sha256(raw).hexdigest())
    receipt = params["worker_output"]["format_execution_receipt"]
    case.assertEqual(receipt["original"]["sha256"], hashlib.sha256(raw).hexdigest())
    case.assertTrue(receipt["original"]["retained"])
    for anchor in result["structure"]:
        case.assertTrue(result["text"][anchor["char_start"]:anchor["char_end"]].strip())
    return result


class TestHtmlSnapshotCharset(unittest.TestCase):
    def test_declared_gbk_reaches_real_sidecar_worker(self):
        raw = '<html><body><p>中文原始资料</p></body></html>'.encode("gbk")
        _assert_result(self, raw, "text/html; charset=GBK", "中文原始资料", "gbk", "media_type")

    def test_meta_gb18030_in_bounded_prefix(self):
        raw = '<html><head><meta charset="gb18030"></head><body><p>中文资料𠀀</p></body></html>'.encode("gb18030")
        _assert_result(self, raw, "text/html", "中文资料𠀀", "gb18030", "html_meta")

    def test_meta_http_equiv_and_quoted_header(self):
        raw = '<html><head><meta http-equiv="Content-Type" content="text/html; charset=gbk"></head><body><p>中文资料</p></body></html>'.encode("gbk")
        _assert_result(self, raw, "text/html", "中文资料", "gbk", "html_meta")
        _assert_result(self, raw, 'application/xhtml+xml; charset="gbk"', "中文资料", "gbk", "media_type")

    def test_utf8_bom_and_utf16_bom(self):
        raw = '<p>中文</p>'.encode("utf-8-sig")
        _assert_result(self, raw, "text/html; charset=utf-8", "中文", "utf-8-sig", "bom")
        raw = '<p>中文</p>'.encode("utf-16")
        _assert_result(self, raw, "text/html", "中文", "utf-16", "bom")

    def test_comment_and_script_fake_meta_are_not_declarations(self):
        raw = '<!-- <meta charset="unknown"> --><script>const x="<meta charset=unknown>"</script><p>中文</p>'.encode("utf-8")
        _assert_result(self, raw, "text/html", "中文", "utf-8-sig", "utf8_default")

    def test_undeclared_invalid_utf8_reports_actual_decoding_loss(self):
        raw = b"<p>bad \xff byte</p>"
        _, result = _run_route(raw, "text/html")
        self.assertIn("\ufffd", result["text"])
        receipt = result["loss_receipt"]
        self.assertEqual(receipt["params"]["encoding"], "utf-8-replace")
        loss = "undeclared HTML bytes were not UTF-8; replacement characters introduced"
        self.assertIn(loss, receipt["losses"])
        self.assertIn(loss, receipt["params"]["worker_output"]["format_execution_receipt"]["loss"]["notes"])
        self.assertEqual(receipt["params"]["source_sha256"], hashlib.sha256(raw).hexdigest())

    def test_explicit_unsupported_conflicting_and_invalid_bytes_rejected(self):
        bad = [
            (b"<p>text</p>", "text/html; charset=base64"),
            (b"<p>text</p>", "text/html; charset=utf-8; charset=gbk"),
            (b"<p>text</p>", "text/html; charset*=utf-8''gbk"),
            (b"<p>\xff</p>", "text/html; charset=utf-8"),
            ('<p>中文</p>'.encode("utf-8-sig"), "text/html; charset=gbk"),
            (b'<meta charset="gbk"><meta charset="utf-8"><p>text</p>', "text/html"),
            (b'<meta charset="base64"><p>text</p>', "text/html"),
        ]
        for raw, media_type in bad:
            with self.subTest(media_type=media_type, raw_hash=hashlib.sha256(raw).hexdigest()):
                with self.assertRaises(ValueError) as caught:
                    _run_route(raw, media_type)
                self.assertEqual(getattr(caught.exception, "code", None), "AAK-VAL-002")
                self.assertNotIn(str(ROOT), str(caught.exception))

    def test_mhtml_parameterized_route_keeps_mime_root_distinct(self):
        html = '<p>原MHTML根</p>'.encode("gb18030")
        raw = (b'MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="Q"; type="text/html"; start="<root>"\r\n\r\n'
               b'--Q\r\nContent-Type: text/html; charset=gb18030\r\nContent-Transfer-Encoding: base64\r\nContent-ID: <root>\r\n\r\n'
               + base64.b64encode(html) + b'\r\n--Q--\r\n')
        _, result = _run_route(raw, 'multipart/related; boundary="ignored-outside"')
        params = result["loss_receipt"]["params"]
        self.assertIn("原MHTML根", result["text"])
        self.assertEqual(params["mhtml"]["root"]["decoded_sha256"], hashlib.sha256(html).hexdigest())
        self.assertNotIn("encoding_source", params)
        self.assertEqual(params["source_sha256"], hashlib.sha256(raw).hexdigest())


if __name__ == "__main__":
    unittest.main(verbosity=2)
