'''The Anki reader keeps the source's scheduling the source's, and never launders it into a review.

W27/Q36: a foreign collection's scheduling must not be presented as human review. The reader lives
in the compatibility kernel rather than an adapter because it opens SQLite, and the modules allowed
to do that are inventoried on purpose - this file adds no owner.
'''

from __future__ import annotations

import csv
import json
import sqlite3
import zipfile
from pathlib import Path

import pytest

from shared.compat.import_session import read_anki_package

FIXTURE = Path(__file__).resolve().parents[1] / 'tests/fixtures/anki-apkg/review.apkg'


def test_it_reads_the_fields_the_way_anki_stored_them() -> None:
    units = read_anki_package(FIXTURE)
    assert len(units) == 1
    assert units[0]['fields'] == ['front', 'back'], units[0]
    assert units[0]['note_type'] == 'Basic', units[0]
    assert units[0]['tags'] == []


def test_it_reads_the_scheduling_the_collection_recorded() -> None:
    card = read_anki_package(FIXTURE)[0]['cards'][0]
    assert card['state'] == 'review' and card['queue'] == 'review', card
    assert card['interval_days'] == 4, card
    assert card['ease_per_mille'] == 2500, card
    assert card['reviews'] == 3 and card['lapses'] == 0, card


def test_the_scheduling_is_marked_as_the_sources_and_not_a_review_here() -> None:
    unit = read_anki_package(FIXTURE)[0]
    assert unit['scheduling_origin'] == 'imported_from_source', unit
    assert unit['authority_effect'] == 'candidate_or_measurement_only', unit
    rendered = json.dumps(unit)
    for claim in ('reviewed_by', 'graded_by', 'correct', 'mastery', 'score'):
        assert claim not in rendered, f'importing must not assert {claim}: {rendered}'


def test_an_unanswered_card_reports_no_interval_rather_than_zero(tmp_path: Path) -> None:
    with zipfile.ZipFile(FIXTURE) as container:
        payload = container.read('collection.anki2')
        media = container.read('media')
        blob = container.read('0')
    connection = sqlite3.connect(':memory:')
    connection.deserialize(payload)
    connection.execute('UPDATE cards SET type=0, queue=0, ivl=0, factor=0, reps=0')
    connection.commit()
    patched = connection.serialize()
    connection.close()
    scratch = tmp_path / 'unanswered.apkg'
    with zipfile.ZipFile(scratch, 'w') as container:
        container.writestr('collection.anki2', patched)
        container.writestr('media', media)
        container.writestr('0', blob)
    card = read_anki_package(scratch)[0]['cards'][0]
    assert card['state'] == 'new', card
    assert card['interval_days'] is None, card
    assert card['ease_per_mille'] is None, card


def test_a_file_that_is_not_a_package_is_refused(tmp_path: Path) -> None:
    broken = tmp_path / 'broken.apkg'
    broken.write_bytes(b'not a zip at all')
    with pytest.raises(ValueError, match='unreadable package'):
        read_anki_package(broken)


def test_a_zip_without_a_collection_is_refused(tmp_path: Path) -> None:
    empty = tmp_path / 'empty.apkg'
    with zipfile.ZipFile(empty, 'w') as container:
        container.writestr('media', '{}')
    with pytest.raises(ValueError, match='no collection.anki2'):
        read_anki_package(empty)


def test_the_reader_adds_no_new_sqlite_owner() -> None:
    '''It was deliberately moved behind an owner that is already on the list.'''
    import importlib.util

    script = Path(__file__).resolve().parents[1] / 'scripts/ci/audit_first_wave_owners.py'
    spec = importlib.util.spec_from_file_location('owner_audit_under_test', script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    owners = module.audit_sqlite_connection_owners(Path(__file__).resolve().parents[1])
    assert 'shared/compat/import_session.py' in owners, 'the reader lives behind a sanctioned owner'
    assert 'app/adapters/anki_zotero.py' not in owners, (
        'an adapter must not open a database; the reader belongs in the compatibility kernel')


def test_the_reader_declares_what_it_does_not_carry() -> None:
    '''An imported unit must not read as the whole of what the source collection knew.'''
    unit = read_anki_package(FIXTURE)[0]
    not_carried = ' '.join(unit['not_carried'])
    assert 'deck_options' in not_carried, unit
    assert 'deck_names' in not_carried, unit


def test_edited_field_export_matches_the_native_type_after_display_name_collision(tmp_path, monkeypatch):
    from scripts.ingest import anki_exchange

    note = {"guid": "#native", "note_type": "Basic", "note_type_id": 123, "fields": ["front", "back"]}
    transform = {"source_id": "source", "raw_sha256": "a" * 64}
    loss = {"params": {"structure": {"anki": {"notes": [note]}}}}
    monkeypatch.setattr(anki_exchange.core_client, "archive_job_result", lambda *_: (transform, loss))
    values = ['改了首字段 <b>HTML</b>', '含有制表符\t和"引号"']
    editor = {"attrs": {"anki_guid": note["guid"]}, "content": [
        {"type": "paragraph", "attrs": {"block_id": f"anki-field-{i}"}, "content": [{"type": "text", "text": text}]}
        for i, text in enumerate(values)]}
    doc = {"editor_json": editor, "source_id": "source", "source_revision": transform["raw_sha256"], "version": 2}
    output = tmp_path / "updated.txt"
    anki_exchange.export_fields(lambda *_: doc, "job", ["doc"], output)
    with output.open(encoding="utf-8", newline="") as handle:
        assert list(csv.reader((line for line in handle if not line.startswith("#")), delimiter="\t")) == [
            ["#native", "123", *values]]


def test_template_source_preserves_both_roles_browser_overrides_and_css():
    from shared.compat import anki_package
    from shared.compat.import_session import read_anki_collection

    with zipfile.ZipFile(FIXTURE) as archive:
        _, _, payload = anki_package.collection_bytes(archive)
    with sqlite3.connect(':memory:') as conn:
        conn.deserialize(payload)
        models = json.loads(conn.execute('SELECT models FROM col').fetchone()[0])
        template = models["1"]["tmpls"][0]
        template.update(bqfmt="<pre>{{Back}}</pre>", bafmt="浏览\r\n{{Front}}")
        conn.execute('UPDATE col SET models=?', (json.dumps(models),))
        conn.commit()
        model = read_anki_collection(conn.serialize())["note_types"][1]
    assert model["card_formats"][0] == {key: template[key] for key in ("qfmt", "afmt", "bqfmt", "bafmt")}
    assert model["css"] == models["1"]["css"]
    # Equivalent native protobuf Template.Config with a future scalar field.
    data = bytearray()
    for field, name in enumerate(("qfmt", "afmt", "bqfmt", "bafmt"), start=1):
        value = template[name].encode()
        data.extend(bytes([field * 8 + 2, len(value)]) + value)
    assert anki_package.card_formats(bytes(data) + b'\x38\x01') == model["card_formats"][0]


def test_basic_template_preview_keeps_field_markup_literal_and_bounds_expansion():
    from scripts.ingest.anki_exchange import _expand_format

    value = '<img src="example.png"> {{Back}}'
    assert _expand_format("{{ Front }}", {"Front": value, "Back": "answer"}) == value
    for expression in ("{{cloze:Text}}", "{{Missing}}"):
        with pytest.raises(ValueError, match="unsupported"):
            _expand_format(expression, {"Front": value})
    with pytest.raises(ValueError, match="limit"):
        _expand_format("{{Front}}{{Front}}", {"Front": "x" * 40000})

def test_conditional_sections_handle_native_blank_markup_and_literal_values():
    from scripts.ingest.anki_exchange import _expand_format

    source = "{{#Front}}{{^Extra}}{{Front}}{{/Extra}}{{/Front}}{{#Extra}}note{{/Extra}}"
    assert _expand_format(source, {"Front": "{{Extra}}", "Extra": " <DIV> <br /> </div>"}) == "{{Extra}}"
    assert _expand_format(source, {"Front": "", "Extra": '<img src="x">'}) == "note"
    for invalid in ("{{#Front}}", "{{/Front}}", "{{#Front}}{{/Extra}}"):
        with pytest.raises(ValueError, match="section"):
            _expand_format(invalid, {"Front": "", "Extra": ""})


def test_cloze_preview_respects_selected_number_and_side():
    from scripts.ingest.anki_exchange import _expand_format

    source = "{{cloze:Text}}"
    values = {"Text": "A {{c1::<b>x</b>::提示}} B {{c3::y}}"}
    one = _expand_format(source, values, cloze_number=1)
    assert one == ('A <span class="cloze" data-cloze="&lt;b&gt;x&lt;&#x2F;b&gt;" data-ordinal="1">[提示]</span>'
                   ' B <span class="cloze-inactive" data-ordinal="3">y</span>')
    assert _expand_format(source, values, cloze_number=3, answer=True) == (
        'A <span class="cloze-inactive" data-ordinal="1"><b>x</b></span> B <span class="cloze" data-ordinal="3">y</span>')
    with pytest.raises(ValueError, match="no visible deletion"):
        _expand_format(source, values, cloze_number=2)
    for unsupported in ("{{c1::before {{c2::nested}}}}", "{{c1,2::shared}}", "{{c1::missing end"):
        with pytest.raises(ValueError, match="unsupported|unclosed"):
            _expand_format(source, {"Text": unsupported}, cloze_number=1)


def test_preview_card_reads_only_media_verified_for_the_selected_version(tmp_path, monkeypatch):
    import base64
    from hashlib import sha256

    from scripts.ingest import anki_exchange

    name = "示意图.png"
    with zipfile.ZipFile(FIXTURE) as package:
        image = package.read("0")
    digest = sha256(image).hexdigest()
    transform = {"source_id": "archive", "raw_sha256": "archive_revision"}
    note = {"guid": "native", "note_type_id": 1, "fields": ["front", "back"]}
    structure = {
        "anki": {
            "notes": [note],
            "note_types": {"1": {"kind": 0, "fields": {"0": "Front", "1": "Back"},
                                 "templates": {"0": "Basic"},
                                 "card_formats": {"0": {"qfmt": "{{Front}}", "afmt": "{{FrontSide}}{{Back}}"}}}},
            "media": [{"name": n} for n in (name, "collision.png", "collision.png", "unbound.png")],
        },
        "extractable_members": [{"name": n, "sha256": digest, "bytes": len(image)}
                                for n in (name, "unbound.png")],
    }
    monkeypatch.setattr(anki_exchange.core_client, "archive_job_result",
                        lambda *args: (transform, {"params": {"structure": structure}}))
    markup = '<img src="./%E7%A4%BA%E6%84%8F%E5%9B%BE.png">'
    answer = (f'<img src="{name}"><img src="collision.png"><img src="unbound.png">'
              '<img src="missing.png"><img src="../outside.png"><img src="https://example.invalid/remote.png">')
    selected = {"document_id": "card", "version": 2, "source_id": "archive", "source_revision": "archive_revision",
                "editor_json": {"attrs": {"anki_guid": "native"}, "content": [
                    {"type": "paragraph", "attrs": {"block_id": f"anki-field-{i}"},
                     "content": [{"type": "text", "text": value}]} for i, value in enumerate((markup, answer))]}}

    def call(method, path):
        assert method == "GET"
        return {
            "/api/v1/documents/card/versions/2": selected,
            "/api/v1/documents/card/versions/1": {"editor_json": {"attrs": {"anki_guid": "native"}}},
            "/api/v1/sources/archive/members": {"container_source_id": "archive", "members": [
                {"member": name, "source_id": "image", "sha256": digest},
                {"member": "unbound.png", "source_id": "other", "sha256": "stale"}]},
            "/api/v1/sources/image/original": {"sha256": digest, "content_base64": base64.b64encode(image).decode()},
        }[path]

    output = tmp_path / "saved-card.png"
    result = anki_exchange.preview_card(call, "job", "card", 2, 0, media_name=name, media_output=output)
    expected = {"name": name, "sides": ["question", "answer"], "source_id": "image", "sha256": digest, "bytes": len(image)}
    assert (result["mode"], result["question"], result["answer"]) == ("literal_markup", markup, markup + answer)
    assert result["media"] == [expected] and result["media_export"] == {**expected, "file": str(output)}
    assert output.read_bytes() == image
    assert {row.get("name", row.get("src")): row["reason"] for row in result["media_omissions"]} == {
        "collision.png": "media_ambiguous", "unbound.png": "media_member_unverified", "missing.png": "media_not_in_archive",
        "../outside.png": "unsupported_image_source", "https://example.invalid/remote.png": "unsupported_image_source",
    }
    with pytest.raises(FileExistsError):
        anki_exchange.preview_card(call, "job", "card", 2, 0, media_name=name, media_output=output)
    assert output.read_bytes() == image
