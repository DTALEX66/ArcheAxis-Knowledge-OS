import json

import pytest

from scripts.ingest import obsidian_vault as vault


def test_only_declared_properties_used_by_a_note_are_carried(tmp_path):
    registry = tmp_path / vault.PROPERTY_TYPES_PATH
    registry.parent.mkdir()
    registry.write_text(json.dumps({"types": {"Due": "date", "active": "checkbox", "time": "datetime",
                                               "notes": "text", "unused": "text", "tags": "tags"},
                                    "unrelated": {"setting": True}}), encoding="utf8")
    markdown = '---\r\ndue: 2026-12-03\r\nactive: false\r\ntime: 2026-12-03T09:45\r\nnotes: "#plain"\r\n---\r\nBody'
    types = vault._note_property_types(markdown, vault._read_property_types(tmp_path))
    assert types == {"due": "date", "active": "checkbox", "time": "datetime", "notes": "text"}
    stored = {"editor_json": {"attrs": {vault.PROPERTY_TYPES_ATTR: {"schema": vault.PROPERTY_TYPES_SCHEMA, "types": types}}}}
    remaining = {}
    vault._include_exported_property_types(remaining, stored, markdown.replace('active: false\r\n', '').encode())
    assert dict(remaining.values()) == {"due": "date", "time": "datetime", "notes": "text"}


def test_conflicting_case_insensitive_types_are_rejected_even_when_the_value_is_a_string():
    markdown = '---\nfollowup: 2026-12-03\n---\n'
    with pytest.raises(ValueError, match="conflicting Obsidian property types"):
        vault._note_property_types(markdown, {"Followup": "date", "followup": "text"})


def test_duplicate_registry_entries_are_rejected_before_vault_import(tmp_path):
    registry = tmp_path / vault.PROPERTY_TYPES_PATH
    registry.parent.mkdir()
    registry.write_text('{"types":{"a":"date","a":"text"}}', encoding="utf8")
    with pytest.raises(ValueError, match="duplicate Obsidian property type declaration"):
        vault._read_property_types(tmp_path)


def test_selected_note_export_uses_current_types_with_unchanged_markdown(tmp_path):
    markdown = "---\ndue: 2026-12-03\nlabel: plain\n---\nBody"
    raw = markdown.encode()
    member = {"source_id": "source", "source_revision": vault.digest(raw), "relative_path": "Note.md"}
    source = {key: member[key] for key in ("source_id", "source_revision")}

    def document(version, types):
        return {**source, "version": version, "content_sha256": str(version),
                "editor_json": {"type": "doc", "content": [vault.literal_paragraph(markdown)],
                                "attrs": {vault.PROPERTY_TYPES_ATTR: {
                                    "schema": vault.PROPERTY_TYPES_SCHEMA, "types": types}}}}

    original = document(1, {"due": "date", "label": "text"})
    latest = document(2, {"due": "text"})
    responses = {f"{vault.DOCUMENTS}/note/versions/1": original, f"{vault.DOCUMENTS}/note": latest}
    types = {}
    data, version = vault._edited_note(lambda method, route: responses[route], "note", member, raw, types)
    assert data == raw and version["version"] == 2
    registry = vault._write_exported_property_types(tmp_path, types)
    exported = (tmp_path / registry["path"]).read_bytes()
    assert json.loads(exported) == {"types": {"due": "text"}}
    assert registry["sha256"] == vault.digest(exported)
