"""R15/F01: the text route reports the structure it can really derive.

The projection stays canonical - text plus line anchors, coverage over lines -
and the format facts for markdown, CSV/TSV, JSON and XML ride in
`loss_receipt.params["format"]`. Two rules make this trustworthy rather than
decorative:

  * the facts must be true for a real sample (headings and links counted where they
    are, a ragged CSV reported as ragged, JSON depth and keys measured);
  * a document that does not parse is still projected as text and the fact says
    `parsed: false` with the reason, so nothing is guessed and nothing is silent.

The last test drives the transport's own route so the declared media type is proven
to reach the worker, not just the function.
"""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
WORKER = REPO / "services" / "python-workers" / "document" / "worker_text.py"
TRANSPORT = REPO / "services" / "python-workers" / "transport" / "text_ndjson.py"

MARKDOWN = """---
tags: [roundtrip]
---

# Index

Read [[atomic]] and [the canvas](vault.canvas).
The diagram is embedded: ![[diagram.png]]

## Why this matters

```python
# not a heading: # still inside a fence
```

- one item
1. numbered item
"""

CSV = """name,qty,note
bolt,4,ok
nut,7,"has, comma"
washer,2
screw,9,extra,field
"""

JSON_DOC = '{"a": {"b": [1, 2, {"c": 3}]}, "d": true}'
XML_DOC = "<vault><note id='1'><title>t</title></note><canvas/></vault>"


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


worker = _load("worker_text_facts", WORKER)
transport = _load("text_ndjson_facts", TRANSPORT)


def _facts(tmp_path: Path, text: str, media_type: str, suffix: str) -> tuple[dict, dict]:
    sample = tmp_path / f"sample{suffix}"
    sample.write_text(text, encoding="utf-8", newline="\n")
    result = worker.extract(str(sample), media_type)
    return result, result["loss_receipt"]["params"]["format"]


@pytest.mark.parametrize("jsonl", [False, True], ids=["json", "jsonl"])
def test_typed_json_locations_keep_the_source_number_spelling(tmp_path, jsonl):
    first = '{"rate":1.20e-2,"flag":false,"note":"12","count":-0}'
    second = '{"rate":0.0120,"flag":null,"ready":true}'
    if jsonl:
        body = first + "\n\n" + second + "\n"
        result, facts = _facts(tmp_path, body, "application/x-ndjson", ".jsonl")
    else:
        body = "[" + first + "," + second + "]"
        result, facts = _facts(tmp_path, body, "application/json", ".json")
    assert result["text"] == body
    rows = facts["locations"]
    assert [row.get("record") for row in rows] == ([1]*4 + [2]*3 if jsonl else [None]*7)
    expected = [("rate", 0.012, "1.20e-2"), ("flag", False, "false"), ("note", "12", None),
                ("count", 0, "-0"), ("rate", 0.012, "0.0120"), ("flag", None, "null"),
                ("ready", True, "true")]
    for index, (row, (field, value, token)) in enumerate(zip(rows, expected, strict=True)):
        prefix = "" if jsonl else ("/0" if index < 4 else "/1")
        assert row["path"] == prefix + "/" + field
        assert type(row["value"]) is type(value) and row["value"] == value
        if token is None:
            assert "source_lexeme" not in row
        else:
            assert row["source_lexeme"] == token


def test_the_projection_contract_is_unchanged_for_every_format(tmp_path):
    for media, suffix, body in [
        ("text/plain", ".txt", "just text\nsecond line\n"),
        ("text/markdown", ".md", MARKDOWN),
        ("text/csv", ".csv", CSV),
        ("text/tab-separated-values", ".tsv", "a\tb\n1\t2\n"),
        ("application/json", ".json", JSON_DOC),
        ("application/xml", ".xml", XML_DOC),
    ]:
        result, _ = _facts(tmp_path, body, media, suffix)
        assert result["engine"] == worker.ENGINE, media
        assert result["text"] == body, media
        structure = result["structure"]
        assert structure and structure[0]["kind"] == "line", media
        assert structure[-1]["char_end"] == len(result["text"]), media
        receipt = result["loss_receipt"]
        assert receipt["covered"] == receipt["total"] == len(structure), media
        assert receipt["coverage"] == 1.0, media
        assert receipt["params"]["media_type"] == media, media


def test_markdown_facts_match_the_document(tmp_path):
    _, facts = _facts(tmp_path, MARKDOWN, "text/markdown", ".md")
    assert facts["format"] == "markdown" and facts["parsed"] is True
    assert facts["frontmatter"] is True
    assert [heading["level"] for heading in facts["headings"]] == [1, 2]
    assert [heading["line"] for heading in facts["headings"]] == [5, 10]
    assert facts["headings"][1]["text"] == "Why this matters"
    # the "# still inside a fence" line is not a heading
    assert all("still inside a fence" not in heading["text"] for heading in facts["headings"])
    assert facts["heading_count"] == 2
    assert facts["wiki_link_count"] == 1
    assert facts["embed_count"] == 1
    assert facts["markdown_link_count"] == 1
    assert facts["code_fence_count"] == 2
    assert facts["list_item_count"] == 2


def test_markdown_reports_an_unclosed_fence_instead_of_guessing(tmp_path):
    _, facts = _facts(tmp_path, "# Title\n\n```\ncode\n", "text/markdown", ".md")
    assert facts["code_fence_count"] == 1
    assert "unclosed" in facts["note"]


def test_markdown_projects_nested_blocks_and_reference_images(tmp_path):
    text = ("---\nA heading\n---\n\n> ## A `quoted` heading\n\n"
            "    - text inside code\n\n![a *drawing*][img]\n\n[img]: train.jpg \"Track list\"\n")
    _, facts = _facts(tmp_path, text, "text/markdown", ".md")
    assert facts["profile"] == "commonmark" and not facts["frontmatter"]
    assert facts["headings"] == [{"line": 2, "level": 2, "text": "A heading"},
                                {"line": 5, "level": 2, "text": "A quoted heading"}]
    assert facts["list_item_count"] == 0 and facts["code_block_count"] == facts["blockquote_count"] == 1
    assert facts["images"] == [{"block_start_line": 9, "src": "train.jpg", "title": "Track list", "alt": "a drawing"}]


def test_markdown_container_fence_and_escaped_link(tmp_path):
    text = "> ~~~~\n> ~~~\n> ~~~~\n\n\\[literal](./x) and [real](./y)\n"
    _, facts = _facts(tmp_path, text, "text/markdown", ".md")
    assert facts["code_fence_count"] == 2 and facts["code_block_count"] == 1 and "note" not in facts
    assert facts["links"] == [{"block_start_line": 5, "href": "./y", "title": None}]


def test_csv_facts_count_rows_columns_and_raggedness(tmp_path):
    _, facts = _facts(tmp_path, CSV, "text/csv", ".csv")
    assert facts["format"] == "csv" and facts["delimiter"] == ","
    assert facts["row_count"] == 5
    assert facts["column_count"] == 4
    assert facts["header"] == ["name", "qty", "note"]
    # row 4 is short and row 5 is long: both are reported, neither is squared off
    assert facts["ragged_rows"] == 2
    assert "ragged" in facts["note"]


def test_tsv_is_read_with_a_tab_delimiter(tmp_path):
    _, facts = _facts(tmp_path, "a\tb\n1\t2\n", "text/tab-separated-values", ".tsv")
    assert facts["format"] == "tsv" and facts["delimiter"] == "\t"
    assert facts["row_count"] == 2 and facts["column_count"] == 2
    assert facts["ragged_rows"] == 0


def test_json_facts_measure_depth_and_keys(tmp_path):
    _, facts = _facts(tmp_path, JSON_DOC, "application/json", ".json")
    assert facts["parsed"] is True and facts["top_level"] == "dict"
    # dict -> dict -> list -> dict: four nested containers, the outermost counting as one
    assert facts["max_depth"] == 4
    assert facts["depth_unit"].startswith("nested containers")
    assert facts["key_count"] == 4  # a, b, c, d
    assert facts["item_count"] == 2


def test_unparsable_json_is_projected_and_reported(tmp_path):
    broken = '{"a": 1,\n"b": }\n'
    result, facts = _facts(tmp_path, broken, "application/json", ".json")
    assert facts["parsed"] is False
    assert "line 2" in facts["error"]
    assert "not guessed at" in facts["note"]
    # the text is still projected and the loss is named
    assert result["text"] == broken
    assert result["structure"][-1]["char_end"] == len(broken)
    assert any("json structure could not be derived" in loss for loss in result["loss_receipt"]["losses"])


def test_xml_facts_report_root_elements_and_depth(tmp_path):
    _, facts = _facts(tmp_path, XML_DOC, "application/xml", ".xml")
    assert facts["parsed"] is True and facts["root"] == "vault"
    assert facts["element_count"] == 4
    assert facts["child_count"] == 2
    # vault -> note -> title: three nested containers
    assert facts["max_depth"] == 3

    _, broken = _facts(tmp_path, "<vault><note></vault>", "text/xml", ".xml")
    assert broken["parsed"] is False and broken["error"]


def test_plain_text_claims_no_format_structure(tmp_path):
    _, facts = _facts(tmp_path, "plain\n", "text/plain", ".txt")
    assert facts["format"] == "plain" and facts["parsed"] is True
    assert "no format-specific structure" in facts["note"]


def test_the_transport_hands_the_declared_media_type_to_the_text_worker(tmp_path):
    """The route must pass what the Core declared, not leave the worker guessing."""
    assert transport.ROUTES["text.extract"].get("media_type_arg") is True
    source = tmp_path / "input"
    source.write_text(CSV, encoding="utf-8", newline="\n")
    route = transport.ROUTES["text.extract"]
    result = transport._run_route(route, source, "text/csv")
    facts = result["loss_receipt"]["params"]["format"]
    assert facts["format"] == "csv" and facts["row_count"] == 5
    assert facts["ragged_rows"] == 2

    # and a route that does not declare the argument is not passed one
    assert "media_type_arg" not in transport.ROUTES["pdf.extract"]


SIYUAN_MEDIA = "application/x-siyuan"
SIYUAN_ROOT = "20261122100000-aaaaaaa"
SIYUAN_HEADING = "20261122100001-bbbbbbb"
SIYUAN_BODY = "20261122100002-ccccccc"
SIYUAN_MISSING = "20261122100003-ddddddd"


def _siyuan_doc(children):
    return {"ID": SIYUAN_ROOT, "Type": "NodeDocument", "Spec": "2",
            "Properties": {"title": "星环笔记"}, "Children": children}


def test_siyuan_text_route_preserves_ids_references_and_attachment_locations(tmp_path):
    heading = {"Type": "NodeHeading", "ID": SIYUAN_HEADING, "HeadingLevel": 2,
               "Children": [{"Type": "NodeText", "Data": "研究"}]}
    body = {"Type": "NodeParagraph", "ID": SIYUAN_BODY, "Children": [
        {"Type": "NodeTextMark", "TextMarkType": "block-ref", "TextMarkBlockRefID": SIYUAN_HEADING,
         "TextMarkTextContent": "已引用"},
        {"Type": "NodeTextMark", "TextMarkType": "block-ref", "TextMarkBlockRefID": SIYUAN_MISSING,
         "TextMarkTextContent": "缺页"},
        {"Type": "NodeImage", "Children": [
            {"Type": "NodeLinkText", "Data": "图"},
            {"Type": "NodeLinkDest", "Data": "assets/图%20一.png"},
        ]},
        {"Type": "NodeTextMark", "TextMarkType": "a", "TextMarkAHref": "assets/%2e%2e/secret.png",
         "TextMarkTextContent": "链接"},
        {"Type": "NodeBlockQueryEmbedScript", "Data": "select * from blocks"},
    ]}
    source = tmp_path / "sha256-content"
    source.write_text(json.dumps(_siyuan_doc([heading, body]), ensure_ascii=False), encoding="utf-8")
    route = transport.ROUTES["text.extract"]
    assert SIYUAN_MEDIA in route["media_types"]
    result = transport._run_route(route, source, SIYUAN_MEDIA)
    assert result["text"] == "星环笔记\n研究\n已引用缺页图链接"
    loss = result["loss_receipt"]
    facts = loss["params"]["format"]
    assert facts["format"] == "siyuan" and facts["document_id"] == SIYUAN_ROOT
    assert facts["blocks"][1] == {"id": SIYUAN_HEADING, "parent_id": SIYUAN_ROOT,
                                  "node_type": "NodeHeading", "heading_level": 2, "char_start": 5, "char_end": 7}
    assert facts["block_references"] == [
        {"source_block_id": SIYUAN_BODY, "target_block_id": SIYUAN_HEADING, "resolution": "present_in_document"},
        {"source_block_id": SIYUAN_BODY, "target_block_id": SIYUAN_MISSING, "resolution": "unbound"},
    ]
    assert facts["attachment_paths"] == [
        {"source_block_id": SIYUAN_BODY, "relative_path": "assets/图%20一.png", "resolution": "unbound"},
        {"source_block_id": SIYUAN_BODY, "relative_path": "assets/%2e%2e/secret.png", "resolution": "invalid_path"},
    ]
    assert loss["params"]["structure"]["extractable_members"] == []
    assert any("without opening or importing" in note for note in loss["losses"])
    assert len(result["structure"]) == 3


def test_siyuan_spec3_linearizes_tabs_with_body_ids(tmp_path):
    body = {"Type": "NodeParagraph", "ID": SIYUAN_BODY,
            "Children": [{"Type": "NodeText", "ID": SIYUAN_ROOT, "Data": "正文"}]}
    item = {"Type": "NodeTabItem", "ID": SIYUAN_HEADING, "TabItemTitle": "条目",
            "Children": [body]}
    tabs = {"Type": "NodeTabs", "ID": SIYUAN_MISSING, "Children": [item]}
    tree = {**_siyuan_doc([tabs]), "Spec": "3"}
    result, facts = _facts(tmp_path, json.dumps(tree, ensure_ascii=False), SIYUAN_MEDIA, ".sy")
    assert result["text"] == "星环笔记\n条目\n正文"
    assert facts["spec"] == "3"
    assert [block["id"] for block in facts["blocks"]] == [SIYUAN_ROOT, SIYUAN_MISSING, SIYUAN_HEADING, SIYUAN_BODY]
    assert facts["blocks"][-1]["parent_id"] == SIYUAN_HEADING
    assert any("linearized" in note for note in result["loss_receipt"]["losses"])
    with pytest.raises(ValueError, match="tabs require Spec 3"):
        _facts(tmp_path, json.dumps({**tree, "Spec": "2"}), SIYUAN_MEDIA, ".sy")


def test_siyuan_preserves_math_escapes_and_table_cell_boundaries(tmp_path):
    prose = {"Type": "NodeParagraph", "ID": SIYUAN_BODY, "Children": [
        {"Type": "NodeText", "Data": "2"},
        {"Type": "NodeBackslash", "Children": [{"Type": "NodeBackslashContent", "Data": "*"}]},
        {"Type": "NodeText", "Data": "3；"},
        {"Type": "NodeTextMark", "TextMarkType": "inline-math",
         "TextMarkInlineMathContent": r"a^2 + b^2 = c^2"},
    ]}

    def row(*values):
        return {"Type": "NodeTableRow", "Children": [
            {"Type": "NodeTableCell", "Children": [{"Type": "NodeText", "Data": value}]}
            for value in values
        ]}

    table = {"Type": "NodeTable", "ID": SIYUAN_HEADING, "Children": [
        {"Type": "NodeTableHead", "Children": [row("甲", "乙", "丙")]},
        row("10", "", "20"), row("a\tb", "c\nd", "e\\f"),
    ]}
    raw = json.dumps(_siyuan_doc([prose, table]), ensure_ascii=False)
    result, _ = _facts(tmp_path, raw, SIYUAN_MEDIA, ".sy")
    assert result["text"] == "星环笔记\n2*3；a^2 + b^2 = c^2\n甲\t乙\t丙\n10\t\t20\n" + "\t".join((r"a\tb", r"c\nd", r"e\\f"))


def test_siyuan_records_media_sources_without_loading_or_rendering_markup(tmp_path):
    audio = {"Type": "NodeAudio", "ID": SIYUAN_BODY,
             "Data": '<audio src="assets/音频&amp;文字.wav"><source src="assets/alternate.ogg"></audio>'}
    video = {"Type": "NodeVideo", "ID": SIYUAN_HEADING, "Data":
             '<source src="assets/outside.mp4"><video src="https://example.invalid/v.mp4">'
             '<source src="assets/%2e%2e/foo.mp4"><source src="assets/local.mp4" /></video>'}
    raw = json.dumps(_siyuan_doc([audio, video]), ensure_ascii=False)
    result, facts = _facts(tmp_path, raw, SIYUAN_MEDIA, ".sy")
    assert result["text"] == "星环笔记"
    assert facts["attachment_paths"] == [
        {"source_block_id": SIYUAN_BODY, "relative_path": "assets/音频&文字.wav", "resolution": "unbound"},
        {"source_block_id": SIYUAN_BODY, "relative_path": "assets/alternate.ogg", "resolution": "unbound"},
        {"source_block_id": SIYUAN_HEADING, "relative_path": "assets/%2e%2e/foo.mp4", "resolution": "invalid_path"},
        {"source_block_id": SIYUAN_HEADING, "relative_path": "assets/local.mp4", "resolution": "unbound"},
    ]
    assert result["loss_receipt"]["params"]["structure"]["extractable_members"] == []


def test_siyuan_keeps_visible_callout_title_and_names_unprojected_subtree(tmp_path):
    children = [
        {"Type": "NodeCallout", "ID": SIYUAN_HEADING, "CalloutTitle": "注意",
         "Children": [{"Type": "NodeParagraph", "ID": SIYUAN_BODY,
                       "Children": [{"Type": "NodeText", "Data": "第一步"}]}]},
        {"Type": "NodeFutureBlock", "ID": SIYUAN_MISSING,
         "Children": [{"Type": "NodeText", "Data": "Separate unsupported subtree"}]},
    ]
    result, facts = _facts(tmp_path, json.dumps(_siyuan_doc(children), ensure_ascii=False), SIYUAN_MEDIA, ".sy")
    assert result["text"] == "星环笔记\n注意\n第一步"
    assert facts["omitted_subtrees"] == 1 and facts["omitted_type_examples"] == ["NodeFutureBlock"]
    assert any("unsupported types" in note for note in result["loss_receipt"]["losses"])


def test_siyuan_uses_declared_mark_type_and_preserves_inline_memo(tmp_path):
    body = {"Type": "NodeParagraph", "ID": SIYUAN_BODY, "Children": [
        {"Type": "NodeTextMark", "TextMarkType": "inline-memo strong", "TextMarkTextContent": "截止期限",
         "TextMarkInlineMemoContent": "在17点前提交"},
        {"Type": "NodeTextMark", "TextMarkType": "text", "TextMarkTextContent": "资料",
         "TextMarkBlockRefID": SIYUAN_ROOT, "TextMarkAHref": "assets/not-a-link.pdf"},
        {"Type": "NodeTextMark", "TextMarkTextContent": "旧数据", "TextMarkBlockRefID": SIYUAN_ROOT},
    ]}
    result, facts = _facts(tmp_path, json.dumps(_siyuan_doc([body]), ensure_ascii=False), SIYUAN_MEDIA, ".sy")
    assert "截止期限资料旧数据" in result["text"]
    assert facts["inline_memos"] == [{"source_block_id": SIYUAN_BODY, "content": "在17点前提交"}]
    assert facts["block_references"] == [] and facts["attachment_paths"] == []
    assert facts["ignored_text_mark_field_count"] == 3
    assert any("corresponding declared" in note for note in result["loss_receipt"]["losses"])


@pytest.mark.parametrize("raw", [
    lambda: b'{"content":"ordinary JSON"}',
    lambda: json.dumps({**_siyuan_doc([]), "Spec": "1"}).encode(),
    lambda: json.dumps({**_siyuan_doc([]), "Spec": "4"}).encode(),
    lambda: json.dumps(_siyuan_doc([{"ID": SIYUAN_ROOT, "Type": "NodeParagraph"}])).encode(),
    lambda: json.dumps(_siyuan_doc([{"ID": SIYUAN_BODY, "Type": "NodeParagraph",
                                     "Properties": {"id": SIYUAN_HEADING}}])).encode(),
    lambda: b'{"ID":"1","ID":"2"}',
    lambda: json.dumps(_siyuan_doc([]), ensure_ascii=False).encode("utf-16"),
])
def test_siyuan_rejects_unsupported_spec_or_invalid_bytes(tmp_path, raw):
    source = tmp_path / "sample.sy"
    source.write_bytes(raw())
    with pytest.raises(ValueError):
        worker.extract(str(source), SIYUAN_MEDIA)


def test_siyuan_tree_declared_as_json_stays_ordinary_json(tmp_path):
    raw = json.dumps(_siyuan_doc([]), ensure_ascii=False)
    result, facts = _facts(tmp_path, raw, "application/json", ".json")
    assert facts["format"] == "json"
    assert result["text"] == raw


CANVAS = """{
  "nodes": [
    {"id": "n-index", "type": "file", "file": "notes/index.md"},
    {"id": "n-atomic", "type": "file", "file": "notes/atomic.md"},
    {"id": "n-note", "type": "text", "text": "custody only"},
    {"id": "n-atomic", "type": "file", "file": "duplicate id"}
  ],
  "edges": [
    {"id": "e-1", "fromNode": "n-index", "toNode": "n-atomic"},
    {"id": "e-2", "fromNode": "n-atomic", "toNode": "n-missing"}
  ]
}
"""

SRT = """1
00:00:01,000 --> 00:00:04,000
The measured value is 6371 km.

2
00:00:05,500 --> 00:00:07,000
Second cue.
"""

VTT = """WEBVTT

00:00:01.000 --> 00:00:03.000
Aligned subtitle line.
"""


def test_a_json_canvas_reports_nodes_edges_and_their_integrity(tmp_path):
    _, facts = _facts(tmp_path, CANVAS, "application/json", ".canvas")
    assert facts["format"] == "json" and facts["parsed"] is True
    canvas = facts["canvas"]
    assert canvas["format"] == "json-canvas"
    assert canvas["node_count"] == 4
    assert canvas["edge_count"] == 2
    assert canvas["node_types"] == {"file": 3, "text": 1}
    # the duplicate id and the edge pointing at a missing node are reported facts
    assert canvas["duplicate_node_ids"] == ["n-atomic"]
    assert canvas["dangling_edges"] == [{"edge": "e-2", "missing": "n-missing"}]
    assert "not ignored" in canvas["note"]


def test_plain_json_without_nodes_and_edges_is_not_called_a_canvas(tmp_path):
    _, facts = _facts(tmp_path, JSON_DOC, "application/json", ".json")
    assert "canvas" not in facts, facts


def test_a_canvas_that_is_not_json_is_reported_as_unparsable(tmp_path):
    _, facts = _facts(tmp_path, '{"nodes": [', "application/json", ".canvas")
    assert facts["parsed"] is False and "canvas" not in facts


def test_srt_cues_are_counted_and_time_bounded(tmp_path):
    # R15/F12 note: a .srt NAME now resolves to the subtitles capability and its own
    # worker. This test exercises the text worker directly with a text/plain declaration,
    # which is the case a document with cues reaches when it is declared as plain text.
    _, facts = _facts(tmp_path, SRT, "text/plain", ".txt")
    assert facts["format"] == "srt" and facts["parsed"] is True
    assert facts["cue_count"] == 2
    assert facts["first_cue_start"] == "00:00:01,000"
    assert facts["last_cue_end"] == "00:00:07,000"
    assert "not by media type" in facts["detected_by"]
    assert "not anchors" in facts["note"]


def test_webvtt_is_recognised_by_its_header(tmp_path):
    _, facts = _facts(tmp_path, VTT, "text/plain", ".txt")
    assert facts["format"] == "webvtt"
    assert facts["cue_count"] == 1
    assert facts["first_cue_start"] == "00:00:01.000"


def test_an_empty_webvtt_document_says_so(tmp_path):
    _, facts = _facts(tmp_path, "WEBVTT\n\n", "text/plain", ".txt")
    assert facts["format"] == "webvtt" and facts["cue_count"] == 0
    assert facts["first_cue_start"] is None
    assert "no cues" in facts["note"]


def test_plain_text_that_only_looks_numbered_is_not_a_subtitle(tmp_path):
    # numbered lines without a time arrow are not cues
    _, facts = _facts(tmp_path, "1\nfirst line\n\n2\nsecond line\n", "text/plain", ".txt")
    assert facts["format"] == "plain", facts


EML = "\n".join(
    [
        "From: sender@example.invalid",
        "To: owner@example.invalid",
        "Subject: Round-trip measured 6371 km",
        "Date: Mon, 14 Sep 2026 10:00:00 +0000",
        "Message-ID: <abc123@example.invalid>",
        "MIME-Version: 1.0",
        'Content-Type: multipart/mixed; boundary="BOUND"',
        "",
        "--BOUND",
        "Content-Type: text/plain; charset=utf-8",
        "",
        "The measured value is 6371 km.",
        "--BOUND",
        "Content-Type: text/html; charset=utf-8",
        "",
        "<p>The measured value is 6371 km.</p>",
        "--BOUND",
        'Content-Type: text/csv; name="data.csv"',
        'Content-Disposition: attachment; filename="data.csv"',
        "",
        "name,qty",
        "bolt,4",
        "--BOUND--",
        "",
    ]
)


def test_a_saved_mail_reports_headers_parts_and_attachments(tmp_path):
    result, facts = _facts(tmp_path, EML, "text/plain", ".eml")
    assert facts["format"] == "eml" and facts["parsed"] is True
    assert facts["detected_by"] == "RFC 822 header shape, not by media type"
    assert facts["headers"]["subject"] == "Round-trip measured 6371 km"
    assert facts["headers"]["message-id"] == "<abc123@example.invalid>"
    assert facts["header_count"] == 5
    assert facts["text_body"] is True and facts["html_body"] is True
    assert facts["attachment_count"] == 1
    assert facts["attachments"][0]["name"] == "data.csv"
    assert facts["attachments"][0]["bytes"] > 0
    assert "NOT extracted" in facts["note"]
    # the message is projected verbatim: facts never become a second addressing scheme
    assert result["text"] == EML
    receipt = result["loss_receipt"]
    assert receipt["covered"] == receipt["total"] == len(result["structure"])


def test_a_file_that_merely_starts_with_from_is_not_a_message(tmp_path):
    _, facts = _facts(tmp_path, "From: hi\n", "text/plain", ".eml")
    assert facts["format"] == "plain", facts
    # two header-shaped lines and a blank line are RFC 822 shaped, and the fact says
    # it was detected rather than declared
    _, two = _facts(tmp_path, "From: hi\nTo: there\n\nbody\n", "text/plain", ".txt")
    assert two["format"] == "eml"
    assert "not by media type" in two["detected_by"]


def test_a_message_that_cannot_be_parsed_is_still_projected(tmp_path):
    broken = "From: a@b.invalid\nSubject: x\n\nContent-Type: multipart/mixed\n" + "\x00" * 4
    result, facts = _facts(tmp_path, broken, "text/plain", ".eml")
    # whatever the parser decides, the text is projected and the receipt stays honest
    assert result["text"] == broken
    assert result["loss_receipt"]["covered"] == result["loss_receipt"]["total"]
    assert facts["format"] in ("eml", "plain")
    if facts["format"] == "eml" and facts["parsed"] is False:
        assert "not guessed at" in facts["note"]
