"""Light tests for OCR adapter auto-configuration (TESSDATA fix)."""
from __future__ import annotations

from app.ingestion import ocr_adapter
from app.ingestion.ocr_adapter import _detect_language, _quality, configure_tesseract


def test_detect_language():
    assert "zh" in _detect_language("中文内容")
    assert "eng" in _detect_language("english words")
    assert "unknown" in _detect_language("12345")


def test_quality_ratio():
    assert _quality("正常文本") > 0.5
    assert _quality("") == 0.0


def test_configure_tesseract_resolves_paths():
    binary, tessdata = configure_tesseract()
    # on this machine both resolve; CI without tesseract may return empty —
    # the fix is that the resolver never raises and picks valid tessdata
    assert isinstance(binary, str)
    assert isinstance(tessdata, str)
    if binary:
        import os
        assert os.path.exists(binary)


def test_resolve_tesseract_skips_untrusted_mount_point(monkeypatch, tmp_path):
    """WinError 448 on a candidate must not abort binary resolution."""
    blocked = "D:/untrusted-mount/tesseract.exe"
    usable = str(tmp_path / "tesseract.exe")
    (tmp_path / "tesseract.exe").write_bytes(b"stub")
    monkeypatch.setenv("TESSERACT_CMD", blocked)
    monkeypatch.setattr(ocr_adapter, "_external_roots", lambda: ())
    monkeypatch.setattr("shutil.which", lambda _name: usable)
    monkeypatch.setattr(ocr_adapter, "_is_usable_tesseract", lambda candidate: candidate == usable)

    def guarded_native_path(value):
        if str(value).startswith("D:/untrusted-mount"):
            raise OSError(448, "untrusted mount point")
        return value

    monkeypatch.setattr(ocr_adapter, "native_path", guarded_native_path)
    assert ocr_adapter._resolve_tesseract() == usable


def test_configure_tesseract_skips_untrusted_tessdata(monkeypatch):
    """An untrusted TESSDATA_PREFIX is skipped rather than crashing at import."""
    monkeypatch.setenv("TESSDATA_PREFIX", "D:/untrusted-mount/tessdata")
    monkeypatch.setenv("TESSERACT_CMD", "")
    monkeypatch.setattr(ocr_adapter, "_external_roots", lambda: ())
    monkeypatch.setattr(ocr_adapter, "_resolve_tesseract", lambda: "")

    def guarded_native_path(value):
        if str(value).startswith("D:/untrusted-mount"):
            raise OSError(448, "untrusted mount point")
        return value

    monkeypatch.setattr(ocr_adapter, "native_path", guarded_native_path)
    binary, tessdata = configure_tesseract()
    assert binary == ""
    assert isinstance(tessdata, str)
