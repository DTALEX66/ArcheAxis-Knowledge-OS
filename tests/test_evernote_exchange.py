from defusedxml import ElementTree

from scripts.ingest import evernote_exchange
from scripts.ingest.evernote_exchange import append_paragraphs, enml_xml, paragraph


def test_annotating_preserves_source_markup_entities_and_cdata():
    original = "<en-note><div style='color:blue'>A&nbsp;B <![CDATA[keep &nbsp;]]></div></en-note>\n"
    updated = append_paragraphs(original, [paragraph("a", "复核 A&B <原件>")])
    assert updated == original.replace("</en-note>", "<div>复核 A&amp;B &lt;原件&gt;</div></en-note>")
    root = ElementTree.fromstring(enml_xml(updated))
    assert root[0].text == "A\u00a0B keep &nbsp;"
    assert root[1].text == "复核 A&B <原件>"


def test_appending_to_empty_enml_preserves_the_note_root_and_line_breaks():
    block = {"type": "paragraph", "content": [
        {"type": "text", "text": "before"}, {"type": "hardBreak"}, {"type": "text", "text": "after"}]}
    body = ElementTree.fromstring(append_paragraphs("<en-note/>", [block]))
    assert body.tag == "en-note"
    assert body[0].text == "before"
    assert body[0][0].tag == "br" and body[0][0].tail == "after"


def test_only_unique_inline_media_with_verified_bytes_becomes_a_relation(monkeypatch):
    fake_sha = "a" * 64
    resources = [
        {"name": "Known", "source_id": "source-known", "sha256": fake_sha, "en_media_hash": "known", "mime": "image/png"},
        {"name": "First", "source_id": "source-first", "sha256": "b" * 64, "en_media_hash": "collision", "mime": "image/png"},
        {"name": "Second", "source_id": "source-second", "sha256": "c" * 64, "en_media_hash": "collision", "mime": "image/png"},
    ]
    body = ('<en-note><en-media hash="known" type="image/png"/><en-media hash="known" type="image/png"/>'
            '<en-media hash="known" type="image/jpeg"/><en-media hash="collision" type="image/png"/></en-note>')

    def render(_args, *, input, **_options):
        return type("Result", (), {"stdout": input, "returncode": 0})()

    monkeypatch.setattr(evernote_exchange.subprocess, "run", render)
    losses = []
    rendered, relations = evernote_exchange.note_markdown(body, resources, losses, "pandoc")
    assert rendered.count("/api/v1/sources/source-known/original") == 2
    assert relations == [{"id": "en-media-" + fake_sha, "kind": "related", "label": "Known",
                          "target": {"kind": "source", "source_id": "source-known", "sha256": fake_sha}}]
    assert losses == ["Unresolved en-media reference known (image/jpeg).",
                      "Unresolved en-media reference collision (image/png)."]
