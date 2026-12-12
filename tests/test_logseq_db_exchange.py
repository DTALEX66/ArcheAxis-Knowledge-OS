"""Regressions for the scoped Logseq DB Build EDN adapter."""

import base64
from copy import deepcopy
from pathlib import Path

import pytest

from scripts.ingest import logseq_db_exchange as exchange

TOP = "10000000-0000-4000-8000-000000000001"
ABSENT = "10000000-0000-4000-8000-000000000002"
PAGE = "10000000-0000-4000-8000-000000000003"
SOURCE = br'''
{:logseq.db.sqlite.export/schema-version {:major 65 :minor 22}
 :logseq.db.sqlite.export/export-type :graph
 :properties
 {:user.property/checked {:block/title "Checked"
                          :db/cardinality :db.cardinality/one
                          :logseq.property/type :checkbox}
  :user.property/ref {:block/title "Evidence"
                      :db/cardinality :db.cardinality/one
                      :logseq.property/type :node}}
 :pages-and-blocks
 [{:page {:block/title "Page" :block/uuid #uuid "10000000-0000-4000-8000-000000000003"}
   :blocks [{:block/title "First" :block/uuid #uuid "10000000-0000-4000-8000-000000000001"
             :build/properties {:user.property/checked true}
             :build/children [{:block/title "Nested"}]}
            {:block/title "Second"
             :build/properties {:user.property/ref [:block/uuid #uuid "10000000-0000-4000-8000-000000000001"]}}
            {:block/title "Unbound"
             :build/properties {:user.property/ref [:block/uuid #uuid "10000000-0000-4000-8000-000000000002"]}}
            {:block/title "Wrong container"
             :build/properties {:user.property/ref #{:block/uuid #uuid "10000000-0000-4000-8000-000000000001"}}}]}
  {:page {:block/title "Library" :build/properties {:logseq.property/built-in? true}}}]}
'''


def test_explicit_uuid_and_outline_anchor_are_distinct():
    _, pages, targets, definitions = exchange.graph_plan(SOURCE)
    assert list(pages) == ["Page"]
    first, nested, second, *_ = pages["Page"]["blocks"]
    assert first["anchor"] == first["native_uuid"] == TOP and targets[TOP] == ("Page", TOP)
    assert nested["native_uuid"] is None and nested["anchor"].startswith("logseq-pos-")
    assert nested["path"] == [0, 0] and nested["parent_anchor"] == TOP
    assert second["path"] == [1]
    assert definitions[":user.property/checked"]["kind"] == "boolean"


@pytest.mark.parametrize("raw", [
    SOURCE.replace(b":minor 22", b":minor 23"),
    SOURCE.replace(b":graph", b":selected-nodes"),
    SOURCE.replace(b":block/uuid #uuid", b":block/uuid"),
    SOURCE.replace(b'"Nested"', b'#foo "Nested"'),
])
def test_unverified_profile_or_uuid_syntax_refused(raw):
    with pytest.raises(ValueError):
        exchange.graph_plan(raw)


def test_edn_source_retry_relations_and_fixed_version_return(tmp_path):
    incoming = tmp_path / "graph.edn"
    original = b"\xef\xbb\xbf; \"Nested\" stays in this comment\r\n" + SOURCE
    incoming.write_bytes(original)
    sha = exchange.digest(original)
    docs = {}
    versions = {}

    def call(method, route, body=None):
        if method == "POST" and route.endswith("/imports"):
            assert base64.b64decode(body["content_base64"]) == original
            return {"source_id": "src", "sha256": sha}
        if method == "POST":
            ident = body["create_request_id"]
            dto = {**body, "document_id": ident, "version": 1, "content_sha256": "digest"}
            assert docs.setdefault(ident, dto) == dto
            return dto
        if route.endswith("/original"):
            return {"sha256": sha, "content_base64": base64.b64encode(original).decode()}
        page_id, _, version = route.rsplit("/", 3)[-3:]
        return docs[page_id] if version == "1" else versions[page_id, version]

    receipt = exchange.import_graph(call, incoming)
    assert exchange.import_graph(call, incoming) == receipt
    assert receipt["original"] == receipt["edn"] and len(docs) == 2
    attrs = docs[receipt["index"]["document_id"]]["editor_json"]["attrs"]
    collection = attrs["archeaxis_collection"]
    first, nested, second, missing, wrong_shape = collection["records"]
    property_id = next(p["property_id"] for p in collection["properties"] if p["name"] == "Evidence")
    assert len(second["values"][property_id]) == 1
    assert second["values"][property_id][0]["block_id"] == first["record_id"] == TOP
    assert nested["values"]["parent"][0]["block_id"] == TOP
    assert missing["values"][property_id] == []
    assert missing["source_payload"]["native_properties"][":user.property/ref"][-1] == ABSENT
    assert missing["source_payload"]["unbound_properties"][":user.property/ref"] == "uuid_target_absent"
    assert property_id not in wrong_shape["values"]
    returned = tmp_path / "original.edn"
    exchange.export_graph(call, receipt["index"]["document_id"], "original", returned)
    assert returned.read_bytes() == original
    with pytest.raises(FileExistsError):
        exchange.export_graph(call, receipt["index"]["document_id"], "edn", returned)

    index_id = receipt["index"]["document_id"]
    page_id = receipt["documents"]["Page"]["document_id"]
    version_two = deepcopy(docs[page_id])
    version_two["version"] = 2
    nodes = version_two["editor_json"]["content"]
    nodes[0]["content"][0]["text"] = "Other saved edit"
    nodes[1]["content"][0]["text"] = '已校对 "Nested"'
    versions[page_id, "2"] = version_two
    edited = tmp_path / "edited.edn"
    selectors = {"page_document": page_id, "version": 2, "block_id": nested["record_id"]}
    report = exchange.export_graph(call, index_id, "edited-edn", edited, **selectors)
    expected = original.replace(b':block/title "Nested"', ':block/title "已校对 \\"Nested\\""'.encode())
    assert edited.read_bytes() == expected
    assert report["changed"] and report["version"] == 2 and report["sha256"] == exchange.digest(expected)
    assert incoming.read_bytes() == original

    nodes[1]["content"][0]["text"] = "[[New relation]]"
    invalid = tmp_path / "invalid.edn"
    with pytest.raises(ValueError, match="without native markup"):
        exchange.export_graph(call, index_id, "edited-edn", invalid, **selectors)
    assert not invalid.exists()

    native_props = nodes[2]["attrs"]["logseq_db"]["native"][":build/properties"]
    native_props[":user.property/ref"] = [":block/uuid", PAGE]
    relationship = tmp_path / "relationship.edn"
    rel_selectors = {**selectors, "block_id": second["record_id"], "property_key": ":user.property/ref"}
    result = exchange.export_graph(call, index_id, "edited-edn", relationship, **rel_selectors)
    expected_ref = f'[:block/uuid #uuid "{TOP}"]'.encode()
    returned_ref = f'[:block/uuid #uuid "{PAGE}"]'.encode()
    assert relationship.read_bytes() == original.replace(expected_ref, returned_ref, 1)
    assert result["changed"] and result["property_key"] == ":user.property/ref"
    native_props[":user.property/ref"][1] = ABSENT
    with pytest.raises(ValueError, match="target in this graph"):
        exchange.export_graph(call, index_id, "edited-edn", invalid, **rel_selectors)
    native_props[":user.property/ref"][1] = PAGE
    nodes[2]["content"][0]["text"] = "Unrelated change"
    with pytest.raises(ValueError, match="other native fields"):
        exchange.export_graph(call, index_id, "edited-edn", invalid, **rel_selectors)


def test_sqlite_wal_guard_runs_before_reader(tmp_path, monkeypatch):
    snapshot = tmp_path / "db.sqlite"
    snapshot.write_bytes(b"SQLite format 3\x00")
    Path(str(snapshot) + "-wal").write_bytes(b"pending transaction")

    def unexpected(*_):
        pytest.fail("a live SQLite graph reached the isolated reader")

    monkeypatch.setattr(exchange, "sqlite_edn", unexpected)
    with pytest.raises(ValueError, match="closed SQLite export"):
        exchange.input_graph(snapshot, snapshot, snapshot, tmp_path)


def test_native_migrated_titleless_journal_and_asset_container(tmp_path):
    enriched = SOURCE.replace(
        b'{:page {:block/title "Library" :build/properties {:logseq.property/built-in? true}}}',
        b'''{:page {:build/journal 20200514}
             :blocks [{:block/title "" :block/link [:block/uuid #uuid "10000000-0000-4000-8000-000000000001"]}]}
            {:page {:block/uuid #uuid "10000000-0000-4000-8000-000000000004"}
             :blocks [{:block/title "Photo" :block/uuid #uuid "10000000-0000-4000-8000-000000000005"
                       :build/tags [:logseq.class/Asset]}]}''',
    )
    _, pages, targets, _ = exchange.graph_plan(enriched)
    assert pages["2020-05-14"]["native"] == {":build/journal": 20200514}
    asset_page, asset_block = targets["10000000-0000-4000-8000-000000000005"]
    assert pages[asset_page]["native"][":block/uuid"] == "10000000-0000-4000-8000-000000000004"
    assert pages[asset_page]["blocks"][0]["anchor"] == asset_block
    with pytest.raises(ValueError):
        exchange.graph_plan(enriched.replace(b"20200514", b"20200230"))
    with pytest.raises(ValueError, match="page title"):
        exchange.graph_plan(enriched.replace(b":logseq.class/Asset", b":logseq.class/Page"))


def test_ordinary_native_links_do_not_change_the_replay_index(tmp_path):
    path = tmp_path / "ordinary.edn"
    path.write_bytes(SOURCE.replace(
        b'{:block/title "Nested"}',
        f'{{:block/title "Nested" :block/link [:block/uuid #uuid "{TOP}"]}}'.encode(),
    ))
    writes = {}

    def call(method, route, body=None):
        assert method == "POST"
        if route.endswith("/imports"):
            return {"source_id": "fixture-source", "sha256": exchange.digest(path.read_bytes())}
        request = body["create_request_id"]
        value = {**body, "document_id": request, "version": 1, "content_sha256": "snapshot"}
        assert writes.setdefault(request, value) == value
        return value

    result = exchange.import_graph(call, path)
    assert exchange.import_graph(call, path) == result
    index = writes[result["index"]["document_id"]]["editor_json"]["attrs"]["archeaxis_collection"]
    assert all(item["property_id"] != "native-links" for item in index["properties"])
    assert all("native-links" not in row["values"] and ":block/link" not in row["source_payload"]["unbound_properties"]
               for row in index["records"])
    raw_page = writes[result["documents"]["Page"]["document_id"]]["editor_json"]["content"]
    assert raw_page[1]["attrs"]["logseq_db"]["native"][":block/link"] == [":block/uuid", TOP]


def test_named_page_and_block_uuid_links_get_a_separate_replayable_index(tmp_path):
    incoming = tmp_path / "ordinary.edn"
    incoming.write_bytes(SOURCE.replace(
        b'{:block/title "Nested"}',
        f'{{:block/title "See [[{PAGE}]] and [[{TOP}]] again [[{TOP}]] or [[{ABSENT}]]"}}'.encode(),
    ).replace(b'"Unbound"', f'"Example `[[{TOP}]]`"'.encode()))
    sha = exchange.digest(incoming.read_bytes())
    legacy_id = "logseq-db-build-v1-" + exchange.digest(exchange.encoded([sha, sha, "index", ""]))
    writes = {legacy_id: {"unchanged": True}}

    def call(method, route, body=None):
        assert method == "POST"
        if route.endswith("/imports"):
            return {"source_id": "fixture-source", "sha256": sha}
        request = body["create_request_id"]
        result = {**body, "document_id": request, "version": 1, "content_sha256": "snapshot"}
        assert writes.setdefault(request, result) == result
        return result

    result = exchange.import_graph(call, incoming)
    assert exchange.import_graph(call, incoming) == result
    assert len(writes) == 3 and writes[legacy_id] == {"unchanged": True}
    index = writes[result["index"]["document_id"]]["editor_json"]["attrs"]["archeaxis_collection"]
    assert any(prop["property_id"] == "native-links" for prop in index["properties"])
    page = {"kind": "document", "document_id": result["documents"]["Page"]["document_id"], "version": 1}
    assert index["records"][1]["values"]["native-links"] == [page, {**page, "block_id": TOP}]
    assert "native-links" not in index["records"][3]["values"]
