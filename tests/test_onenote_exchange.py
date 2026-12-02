"""Targeted tests for the bounded OneNote section exchange contract."""

import base64

import pytest

from scripts.ingest import onenote_exchange as exchange


def xhtml(length=50, body="<p>中文标题</p><p>重复</p><p>重复</p>", media=exchange.MEDIA):
    return (
        '<html xmlns="http://www.w3.org/1999/xhtml"><head>'
        f'<meta name="tk:parsed-by" content="{exchange.PARSER}"/>'
        f'<meta name="Content-Type" content="{media}"/>'
        f'<meta name="Content-Length" content="{length}"/>'
        '<meta name="onenote:buildNumberCreated" content="0x123a"/>'
        f'</head><body>{body}</body></html>'
    ).encode("utf-8")


def test_native_section_paragraphs_preserve_order_and_repetitions():
    assert exchange.parse_xhtml(xhtml(), 50) == (
        ["中文标题", "重复", "重复"], {"buildNumberCreated": "0x123a"},
    )


def test_empty_embedded_markers_are_located_without_becoming_paragraphs():
    positions = []
    paragraphs, _ = exchange.parse_xhtml(
        xhtml(body='<div class="embedded"/><p>正文</p><div class="embedded"/>'),
        50,
        embedded_positions=positions,
    )
    assert paragraphs == ["正文"]
    assert positions == [0, 1]


@pytest.mark.parametrize("input_xml,error", [
    (xhtml(length=49), "intact native OneNote"),
    (xhtml(media="text/html"), "intact native OneNote"),
    (xhtml(body='<p><a href="https://example.invalid/">Markup</a></p>'), "outside plain paragraphs"),
    (xhtml(body="<p>   </p>"), "empty"),
])
def test_unrelated_or_unsupported_converter_output_rejected(input_xml, error):
    with pytest.raises(ValueError, match=error):
        exchange.parse_xhtml(input_xml, 50)


def test_import_pins_original_and_raw_converter_proof(tmp_path, monkeypatch):
    path = tmp_path / "native.one"
    raw = exchange.SECTION_HEADER + b"x" * (50 - len(exchange.SECTION_HEADER))
    path.write_bytes(raw)
    engine = {"version": exchange.TIKA_VERSION, "parser": exchange.PARSER}
    monkeypatch.setattr(exchange, "convert_section", lambda *_: (xhtml(), engine))
    posted = []

    def call(method, route, body):
        assert method == "POST"
        posted.append((route, body))
        if route == "/api/v1/imports":
            data = base64.b64decode(body["content_base64"], validate=True)
            digest = exchange.digest(data)
            return {"source_id": "src-" + digest, "sha256": digest}
        return {"document_id": "one-section", "version": 1}

    result = exchange.import_section(call, path, None, None)
    assert result["paragraph_count"] == 3 and result["engine"] == engine
    assert result["original"]["sha256"] == exchange.digest(raw)
    assert result["tika_xhtml"]["sha256"] == exchange.digest(xhtml())
    document = posted[2][1]
    assert document["source_id"] == result["original"]["source_id"]
    assert document["source_revision"] == result["original"]["sha256"]
    assert [block["attrs"]["block_id"] for block in document["editor_json"]["content"]] == [
        "onenote-paragraph-1", "onenote-paragraph-2", "onenote-paragraph-3",
    ]
    targets = document["editor_json"]["attrs"]["archeaxis_relations"]["relations"]
    assert targets[0]["target"] == {"kind": "source", **result["tika_xhtml"]}


def test_wrong_native_header_never_runs_converter_or_writes_to_core(tmp_path, monkeypatch):
    path = tmp_path / "bad.one"
    path.write_bytes(b"not a native OneNote section")
    def unexpected(*_):
        pytest.fail("an invalid native header must be rejected before any side effect")
    monkeypatch.setattr(exchange, "convert_section", unexpected)
    with pytest.raises(ValueError, match="binary section"):
        exchange.import_section(unexpected, path, None, None)
