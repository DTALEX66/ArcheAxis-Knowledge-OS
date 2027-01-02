"""Bounded saved-HTML charset policy, no network or source mutation.

Same decision table as the existing html.structure charset candidate:
explicit header/BOM/meta, strict supported codecs, undeclared UTF-8 loss.
"""
from __future__ import annotations

import re
from email.message import Message
from html.parser import HTMLParser


# Plain HTML snapshots use the same bounded, explicit charset family as the
# existing text worker. Never run arbitrary Python codecs selected by input.
class HTMLCharsetError(ValueError):
    """An explicit HTML charset declaration cannot be safely applied."""


_HTML_CHARSETS = {
    "utf-8": "utf-8", "utf8": "utf-8",
    "utf-16": "utf-16", "utf16": "utf-16",
    "utf-16le": "utf-16-le", "utf-16-le": "utf-16-le", "utf16le": "utf-16-le",
    "utf-16be": "utf-16-be", "utf-16-be": "utf-16-be", "utf16be": "utf-16-be",
    "gbk": "gbk", "cp936": "gbk", "gb2312": "gb2312", "gb18030": "gb18030",
    "windows-1252": "cp1252", "cp1252": "cp1252",
    "iso-8859-1": "iso-8859-1", "latin1": "iso-8859-1", "latin-1": "iso-8859-1",
    "us-ascii": "ascii", "ascii": "ascii",
}
_HTML_META_SCAN_BYTES = 4096


def _charset_value(value: str) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", value.strip()):
        raise HTMLCharsetError("invalid HTML charset declaration")
    codec = _HTML_CHARSETS.get(value.strip().lower())
    if codec is None:
        raise HTMLCharsetError("unsupported HTML charset declaration")
    return codec


def _media_charset(media_type: str | None) -> str | None:
    if not media_type:
        return None
    if len(media_type) > 2048 or "\r" in media_type or "\n" in media_type:
        raise HTMLCharsetError("invalid HTML media type declaration")
    message = Message()
    message["Content-Type"] = media_type
    parameters = message.get_params(header="content-type") or []
    if not parameters or str(parameters[0][0]).lower() not in {"text/html", "application/xhtml+xml"}:
        return None
    declared = [value for name, value in parameters[1:] if name.lower() == "charset"]
    if len(declared) > 1:
        raise HTMLCharsetError("multiple HTML charset declarations")
    return _charset_value(declared[0]) if declared else None


class _MetaCharset(HTMLParser):
    """Read a bounded ASCII-compatible prefix, without treating comments/scripts as tags."""
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.declarations: list[str] = []

    def handle_starttag(self, tag, attrs) -> None:
        if tag != "meta":
            return
        direct = [value for key, value in attrs if key == "charset"]
        if len(direct) > 1:
            raise HTMLCharsetError("multiple HTML meta charset declarations")
        if direct:
            self.declarations.append(_charset_value(direct[0]))
        values = dict(attrs)
        if (values.get("http-equiv") or "").strip().lower() == "content-type":
            codec = _media_charset(values.get("content"))
            if codec:
                self.declarations.append(codec)


def _meta_charset(raw: bytes) -> str | None:
    parser = _MetaCharset()
    # Latin-1 is used only for the ASCII tag scan, not the document decoding.
    parser.feed(raw[:_HTML_META_SCAN_BYTES].decode("latin-1"))
    parser.close()
    codecs = set(parser.declarations)
    if len(codecs) > 1:
        raise HTMLCharsetError("conflicting HTML meta charset declarations")
    return next(iter(codecs), None)


def decode_html_snapshot(raw: bytes, media_type: str | None) -> tuple[str, str, str, str | None]:
    declared = _media_charset(media_type)
    if raw.startswith((b"\xff\xfe\x00\x00", b"\x00\x00\xfe\xff")):
        raise HTMLCharsetError("unsupported HTML UTF-32 BOM")
    if raw.startswith(b"\xef\xbb\xbf"):
        codec, allowed, source = "utf-8-sig", {"utf-8"}, "bom"
    elif raw.startswith(b"\xff\xfe"):
        codec, allowed, source = "utf-16", {"utf-16", "utf-16-le"}, "bom"
    elif raw.startswith(b"\xfe\xff"):
        codec, allowed, source = "utf-16", {"utf-16", "utf-16-be"}, "bom"
    else:
        codec = declared or _meta_charset(raw)
        source = "media_type" if declared else "html_meta"
        allowed = set()
    if codec:
        if allowed and declared and declared not in allowed:
            raise HTMLCharsetError("HTML charset conflicts with byte-order mark")
        try:
            return raw.decode(codec, "strict"), codec, source, None
        except UnicodeDecodeError as error:
            raise HTMLCharsetError("HTML bytes are invalid for declared charset or BOM") from error
    # Preserve the existing undeclared UTF-8 fallback, but record the observed
    # replacement loss instead of pretending the snapshot decoded faithfully.
    try:
        return raw.decode("utf-8-sig"), "utf-8-sig", "utf8_default", None
    except UnicodeDecodeError:
        return (raw.decode("utf-8", errors="replace"), "utf-8-replace", "utf8_default",
                "undeclared HTML bytes were not UTF-8; replacement characters introduced")
