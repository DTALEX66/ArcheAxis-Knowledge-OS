from base64 import b64decode
from copy import deepcopy
from io import BytesIO
from zipfile import ZipFile, ZipInfo

import pytest

from scripts.ingest.affine_exchange import (
    archive_plan,
    encoded,
    import_archive,
    replace_page_member,
    revised_page_bytes,
)
from scripts.ingest.obsidian_vault import DOCUMENTS, digest


def tree_block(ident, flavour, props=None, children=()):
    return {"type": "block", "id": ident, "flavour": "affine:" + flavour, "version": 1,
            "props": props or {}, "children": list(children)}


def page(ident, *children):
    return encoded({
        "type": "page",
        "meta": {"id": ident, "title": ident},
        "blocks": tree_block("root", "page", children=children),
    })


def bundle(files):
    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        for name, data in files.items():
            archive.writestr(name, data)
    return buffer.getvalue()


def test_core_projection_of_linked_page_and_missing_target(tmp_path):
    def link(target):
        return {"insert": " ", "attributes": {"reference": {"type": "LinkedPage", "pageId": target}}}

    delta = [{"insert": "Read "}, link("other"), link("unknown")]
    row = tree_block("paragraph", "paragraph", {
        "text": {"$blocksuite:internal:text$": True, "delta": delta},
    })
    test_zip = tmp_path / "example.bs.zip"
    test_zip.write_bytes(bundle({"a-main.snapshot.json": page("main", row), "b-other.snapshot.json": page("other")}))
    docs = []

    def call(method, route, request):
        assert method == "POST"
        if route == "/api/v1/imports":
            return {"source_id": "input", "sha256": digest(test_zip.read_bytes())}
        assert route == DOCUMENTS
        docs.append(request["editor_json"])
        return {"document_id": str(len(docs)), "version": 1, "content_sha256": str(len(docs))}

    result = import_archive(call, test_zip)
    assert result["workspace_id"] is None
    assert result["blocks"] == 3
    a_root, a_para = docs[0]["content"]
    other_anchor = docs[1]["content"][0]["attrs"]["block_id"]
    assert a_root["attrs"]["block_id"] != other_anchor
    meta = a_para["attrs"]["affine_block"]
    assert meta["id"] == "paragraph" and meta["parent"] == "root" and meta["delta"] == delta
    assert meta["unresolved_pages"] == ["unknown"]
    records = docs[2]["attrs"]["archeaxis_collection"]["records"]
    assert records[1]["values"]["parent"] == [
        {"kind": "document", "document_id": "1", "version": 1, "block_id": a_root["attrs"]["block_id"]}
    ]
    assert records[1]["values"]["linked-pages"] == [
        {"kind": "document", "document_id": "2", "version": 1}
    ]


def test_repeated_block_id_in_one_page_is_rejected():
    raw = bundle({"p.snapshot.json": page("p", tree_block("root", "paragraph"))})
    with pytest.raises(ValueError, match="repeated BlockSuite block"):
        archive_plan(raw)


def test_declared_workspace_order_and_exact_native_ids():
    info = encoded({"type": "info", "id": "workspace", "pageVersion": 2, "workspaceVersion": 2,
                    "pages": [{"id": "p"}, {"id": "page:home"}]})
    workspace, pages, _, _ = archive_plan(bundle(
        {"page:home.snapshot.json": page("page:home"), "p.snapshot.json": page("p"), "info.json": info},
    ))
    assert workspace == "workspace"
    assert list(pages) == ["p", "page:home"]
    with pytest.raises(ValueError, match="IDs disagree"):
        archive_plan(bundle({"p.snapshot.json": page("p"), "info.json": info}))


def test_content_addressed_asset_requires_matching_bytes():
    data = {"page.snapshot.json": page("p"), "assets/HWvCItS78DzPGbwcuaGcfkpVDUvL98IvH5SIK8-AcL8=.blob": b"wrong"}
    with pytest.raises(ValueError, match="native SHA-256"):
        archive_plan(bundle(data))

def test_selected_page_text_return_keeps_other_members_and_zip_attributes(tmp_path):
    paragraph = tree_block("paragraph", "paragraph", {
        "text": {"$blocksuite:internal:text$": True, "delta": [{"insert": "Original text"}]},
    })
    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        archive.comment = b"archive comment"
        archive.writestr("one.snapshot.json", page("one", paragraph))
        entry = ZipInfo("two.snapshot.json")
        archive.writestr(entry, page("two"))
        entry.external_attr = 0
    raw = buffer.getvalue()
    path = tmp_path / "source.zip"
    path.write_bytes(raw)
    documents = []

    def core(method, route, body):
        assert method == "POST"
        if route == "/api/v1/imports":
            return {"source_id": "source", "sha256": digest(b64decode(body["content_base64"]))}
        documents.append(body)
        return {"document_id": str(len(documents)), "version": 1, "content_sha256": "saved"}

    import_archive(core, path)
    original = documents[0]
    revised = deepcopy(original)
    editor = revised["editor_json"]
    editor["content"][1]["content"][0]["text"] = "Edited text"
    marker = editor["attrs"]["affine_page"]
    workspace, pages, _, data = archive_plan(raw)
    member, block_id, body = revised_page_bytes(original, revised, marker, workspace, pages, data)
    returned = replace_page_member(raw, member, body)
    assert (member, block_id) == ("one.snapshot.json", "paragraph")
    assert archive_plan(returned)[1]["one"]["blocks"][block_id]["text"] == "Edited text"
    with ZipFile(BytesIO(raw)) as source, ZipFile(BytesIO(returned)) as archived:
        assert source.namelist() == archived.namelist()
        assert archived.comment == source.comment
        assert archived.read("two.snapshot.json") == source.read("two.snapshot.json")
        assert archived.getinfo("two.snapshot.json").external_attr == 0

    editor["content"][1]["content"][0]["marks"] = [{"type": "bold"}]
    with pytest.raises(ValueError, match="unformatted"):
        revised_page_bytes(original, revised, marker, workspace, pages, data)
