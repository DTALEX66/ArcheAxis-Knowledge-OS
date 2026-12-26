"""Source and projection regressions for the bounded AnyBlock v2 exchange."""

import base64
import json

import pytest

from scripts.ingest import anytype_exchange as exchange


def payload(**fields):
    return json.dumps({"formatVersion": "2.0", **fields}).encode()


def sample():
    return {
        "index.json": payload(name="Fixture", manifest={
            "properties": "keys/definitions.json", "files": {"asset": "blobs/data.json"},
        }),
        "keys/definitions.json": payload(properties=[
            {"property": "name", "internal_key": "name", "name": "Name", "format": "text"},
            {"property": "choice-key", "internal_key": "choice-key", "name": "Weather", "format": "select",
             "options": [{"name": "Rain", "internal_key": "rain-key"}, {"name": "Clear", "internal_key": "clear-key"}]},
            {"property": "Created", "internal_key": "created", "name": "Created", "format": "date"},
            {"property": "Links", "internal_key": "related", "name": "Links", "format": "objects"},
        ]),
        "other/not-a-derived-file-name.json": payload(id="ridge", properties={
            "Name": "Ridge", "Weather": ["Rain"], "Created": "2026-03-14T07:12:00-03:00",
            "Links": ["peer", "missing-from-export", "_chat"], "gone-key": 123,
        }, property_internal_keys={"Weather": "choice-key"}, option_ids={"Weather": {"Rain": "rain-key"}},
            blocks=[{"id": "p", "type": "checkbox", "text": "pack lunch", "checked": True},
                    {"id": "f", "type": "file", "object_id": "asset"}]),
        "a-peer.json": payload(id="peer", properties={"Name": "Peer"}, blocks=[
            {"id": "p", "type": "link", "object_id": "ridge"},
        ]),
        "files/meta.anyblock.json": payload(id="asset", kind="file_object"),
        "blobs/data.json": b"[1, 2, 3]\n",
    }


def write_input(root, files):
    for name, raw in files.items():
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(raw)


def memory_core():
    documents, originals = {}, {}

    def call(method, path, body=None):
        if method == "POST" and path == "/api/v1/imports":
            data = base64.b64decode(body["content_base64"], validate=True)
            sha = exchange.digest(data)
            originals[sha] = data
            return {"source_id": sha, "sha256": sha}
        if method == "POST" and path == exchange.DOCUMENTS:
            doc_id = body["create_request_id"]
            view = {"document_id": doc_id, "version": 1, "content_sha256": "digest", **body}
            assert documents.setdefault(doc_id, view) == view
            return view
        pieces = path.split("/")
        if pieces[3] == "sources":
            assert method == "GET" and pieces[5] == "original"
            sha = pieces[4]
            return {"content_base64": base64.b64encode(originals[sha]).decode(), "sha256": sha}
        assert method == "GET" and pieces[3] == "documents" and pieces[5:] == ["versions", "1"]
        return documents[pieces[4]]

    return call, documents


def test_import_keeps_native_ids_and_missing_links_and_exports_exact_directory(tmp_path):
    files = sample()
    source = tmp_path / "source"
    write_input(source, files)
    call, documents = memory_core()
    receipt = exchange.import_bundle(call, source)
    assert exchange.import_bundle(call, source) == receipt
    assert len(documents) == 4 and set(receipt["notes"]) == {"ridge", "peer"}
    assert receipt["attachments"] == {"asset": "blobs/data.json"}
    ridge = documents[receipt["notes"]["ridge"]["document_id"]]["editor_json"]
    native = ridge["attrs"]["anyblock_note"]["native"]
    assert native["properties"]["Weather"] == ["Rain"]
    assert native["properties"]["Created"] == "2026-03-14T07:12:00-03:00"
    assert native["option_ids"]["Weather"]["Rain"] == "rain-key"
    assert native["properties"]["gone-key"] == 123
    assert ridge["content"][0]["attrs"]["anyblock"]["checked"] is True
    attrs = documents[receipt["document_id"]]["editor_json"]["attrs"]
    collection = attrs["archeaxis_collection"]
    ridge_record = next(row for row in collection["records"] if row["record_id"] == "ridge")
    assert ridge_record["values"]["choice-key"] == "Rain"
    assert ridge_record["values"]["created"] == "2026-03-14"
    assert ridge_record["values"]["related"] == [{
        "kind": "document", "version": 1, "document_id": receipt["notes"]["peer"]["document_id"],
    }]
    assert ridge_record["source_payload"]["unbound_properties"]["related"] == [
        {"id": "missing-from-export", "state": "missing"}, {"id": "_chat", "state": "reserved"},
    ]
    block_attrs = documents[receipt["block_links"]["document_id"]]["editor_json"]["attrs"]
    native_links = {row["source_payload"]["block_id"]: row for row in block_attrs["archeaxis_collection"]["records"]}
    assert native_links["f"]["values"]["target"][0]["sha256"] == exchange.digest(files["blobs/data.json"])
    assert native_links["p"]["values"]["target"][0]["document_id"] == receipt["notes"]["ridge"]["document_id"]
    output = tmp_path / "export"
    exchange.export_bundle(call, receipt["document_id"], output)
    assert exchange.read_bundle(output) == files
    with pytest.raises(FileExistsError):
        exchange.export_bundle(call, receipt["document_id"], output)
    assert exchange.read_bundle(output) == files


@pytest.mark.parametrize("manifest", ["../escape", "attachments/CON.txt", "dir\\outside", "/top/file"])
def test_import_rejects_unsafe_paths_before_core_writes(tmp_path, manifest):
    files = sample()
    files["index.json"] = payload(manifest={"properties": manifest})
    write_input(tmp_path, files)

    def never_call(*_):
        pytest.fail("unsafe bundle reached Core")

    with pytest.raises(ValueError, match="unsafe AnyBlock relative path"):
        exchange.import_bundle(never_call, tmp_path)


def test_property_option_identity_conflict_and_multiple_values_do_not_guess():
    _, dictionary, docs, _ = exchange.object_models(sample())
    note = docs["ridge"][1]
    by_key, by_spelling = exchange.definitions(dictionary)
    note["option_ids"]["Weather"]["Rain"] = "unrelated-key"
    _, projected, omitted = exchange.project_properties(note, by_key, by_spelling)
    assert "choice-key" not in projected
    assert omitted["Weather"] == "option_identity_mismatch"
    note["properties"]["Weather"] = ["Rain", "Clear"]
    _, projected, omitted = exchange.project_properties(note, by_key, by_spelling)
    assert "choice-key" not in projected
    assert omitted["Weather"] == "unsupported_select_value"


def test_selected_paragraph_preserves_duplicate_strings_bom_and_number_spelling():
    raw = (b'\xef\xbb\xbf{ "blocks":[{"id":"a","text":"same"},{"id":"b","text":"same"}],'
           b'"n":1.1234567890123456789,"title":"same"}\r\n')
    native = json.loads(raw)
    returned = exchange.replace_native_text(raw, native, native["blocks"][1], "new")
    assert returned == raw.replace(b'"id":"b","text":"same"', b'"id":"b","text":"new"')


@pytest.mark.parametrize("text", ["note **bold**", "<mark>red</mark>", "[link](entry)", "one\ntwo"])
def test_selected_paragraph_rejects_inline_markup_and_multiline(text):
    with pytest.raises(ValueError):
        exchange.literal_paragraph({"type": "paragraph", "content": [{"type": "text", "text": text}]})


def test_selected_paragraph_requires_paired_selection_before_creating_files(tmp_path):
    dest = tmp_path / "output"
    with pytest.raises(ValueError, match="both --note and --version"):
        exchange.export_bundle(None, "bundle", dest, note="object")
    assert not dest.exists()


def test_selected_paragraph_checks_stored_reference_before_loading_edited_version():
    reference = {"kind": "document", "document_id": "expected", "version": 1}
    bundle = {"editor_json": {"attrs": {"archeaxis_collection": {
        "records": [{"record_id": "native", "reference": reference}],
    }}}}

    def read_original(method, path):
        assert method == "GET" and path.endswith("/expected/versions/1")
        return {"document_id": "other", "version": 1}

    with pytest.raises(ValueError, match="original imported note version"):
        exchange.updated_note(read_original, bundle, {}, {"native": ("file", {})}, "native", 2)
