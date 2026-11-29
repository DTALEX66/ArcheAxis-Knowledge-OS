from base64 import b64decode
from copy import deepcopy
from zipfile import ZipFile

import pytest

from scripts.ingest.confluence_exchange import edited_body, editor_blocks, export_archive, export_page, import_archive
from scripts.ingest.obsidian_vault import DOCUMENTS, digest

# Local XML control following Atlassian's historicalVersions relation. The official
# 3.2 demonstration archive has no historical pages.
SPACE_WITH_HISTORY = """<hibernate-generic>
<object class="Space"><id>10</id><property name="key">fixture</property>
<property name="name">History fixture</property><property name="homePage"><id>20</id></property></object>
<object class="Page"><id>20</id><property name="title">A shared title</property>
<property name="space"><id>10</id></property><property name="version">3</property>
<property name="contentStatus">current</property>
<collection name="bodyContents"><element><id>40</id></element></collection>
<collection name="historicalVersions"><element><id>21</id></element></collection></object>
<object class="Page"><id>21</id><property name="title">A shared title</property>
<property name="space"><id>10</id></property><property name="version">2</property>
<property name="contentStatus">historical</property>
<collection name="bodyContents"><element><id>41</id></element></collection></object>
<object class="BodyContent"><id>40</id><property name="content" class="Page"><id>20</id></property>
<property name="body">Current body</property></object>
<object class="BodyContent"><id>41</id><property name="content" class="Page"><id>21</id></property>
<property name="body">Earlier body</property></object>
</hibernate-generic>"""


def test_native_history_keeps_two_sources_and_returns_the_original_zip(tmp_path):
    incoming = tmp_path / "synthetic-confluence.zip"
    with ZipFile(incoming, "w") as package:
        package.writestr("exportDescriptor.properties", "exportType=space\nbuildNumber=1810\n")
        package.writestr("entities.xml", SPACE_WITH_HISTORY)
    sources, documents, versions = {}, {}, {}

    def call(method, route, request=None):
        if method == "POST" and route == "/api/v1/imports":
            checksum = digest(b64decode(request["content_base64"], validate=True))
            source_id = "source-" + str(len(sources))
            sources[source_id] = {**request, "sha256": checksum}
            return {"source_id": source_id, "sha256": checksum}
        if method == "POST" and route == DOCUMENTS:
            document_id = "document-" + str(len(documents))
            documents[document_id] = request
            return {"document_id": document_id, "content_sha256": document_id, "version": 1}
        if method == "GET" and route.startswith(DOCUMENTS + "/"):
            document, _, version = route.split("/")[-3:]
            return documents[document] if version == "1" else versions[document, int(version)]
        assert method == "GET" and route.startswith("/api/v1/sources/") and route.endswith("/original")
        return sources[route.split("/")[-2]]

    saved = import_archive(call, incoming)
    assert saved["historical_pages"] == 1
    current_id = saved["pages"]["20"]["document_id"]
    earlier_id = saved["pages"]["21"]["document_id"]
    current, earlier = documents[current_id], documents[earlier_id]
    assert earlier_id != current_id
    assert earlier["source_revision"] == digest(b"Earlier body")
    assert current["source_revision"] == digest(b"Current body")
    assert earlier["source_id"] != current["source_id"]
    index_id = saved["index"]["document_id"]
    rows = documents[index_id]["editor_json"]["attrs"]["archeaxis_collection"]["records"]
    records = {entry["values"]["native-page"]: entry["values"] for entry in rows}
    assert records["20"]["native-version"] == 3 and records["20"]["current"] is True
    assert records["21"]["native-version"] == 2 and records["21"]["current"] is False
    assert records["21"]["revision-of"] == [{"kind": "document", "document_id": current_id, "version": 1}]
    returned = tmp_path / "returned.zip"
    assert export_archive(call, index_id, returned)["sha256"] == saved["archive"]["sha256"]
    assert returned.read_bytes() == incoming.read_bytes()

    original_page = tmp_path / "original-page.zip"
    assert export_page(call, current_id, 1, original_page)["changed_blocks"] == []
    assert original_page.read_bytes() == incoming.read_bytes()
    edited = deepcopy(current)
    text = edited["editor_json"]["content"][0]["content"][0]
    text["text"] = "Reviewed & corrected"
    versions[current_id, 2] = edited
    outgoing = tmp_path / "edited-page.zip"
    assert export_page(call, current_id, 2, outgoing)["changed_blocks"] == ["wiki-line-1"]
    with ZipFile(outgoing) as archive:
        expected = SPACE_WITH_HISTORY.replace("Current body", "<![CDATA[Reviewed & corrected]]>")
        assert archive.read("entities.xml") == expected.encode()
    assert import_archive(call, outgoing)["historical_pages"] == 1
    forbidden = tmp_path / "unsupported.zip"
    text["text"] = "[Changed|Page target]"
    with pytest.raises(ValueError, match="only isolated plain wiki paragraphs"):
        export_page(call, current_id, 2, forbidden)
    with pytest.raises(ValueError, match="imported current Confluence page"):
        export_page(call, earlier_id, 1, forbidden)
    assert not forbidden.exists()


def test_plain_paragraph_return_keeps_adjacent_verbatim_blocks():
    body = "{code}\n\nCode line\n\n{code}\n\nPlain paragraph"
    original = {"type": "doc", "content": editor_blocks(body)}
    selected = deepcopy(original)
    selected["content"][-1]["content"][0]["text"] = "Reviewed paragraph"
    assert edited_body(body, original, selected) == (body.replace("Plain paragraph", "Reviewed paragraph"),
                                                     ["wiki-line-7"])
    selected["content"][1]["content"][0]["text"] = "Modified code"
    with pytest.raises(ValueError, match="only isolated plain wiki paragraphs"):
        edited_body(body, original, selected)
