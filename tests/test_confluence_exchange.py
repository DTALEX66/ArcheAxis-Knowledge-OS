from base64 import b64decode
from zipfile import ZipFile

from scripts.ingest.confluence_exchange import export_archive, import_archive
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
    sources, documents = {}, {}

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
        if method == "GET" and route.startswith(DOCUMENTS + "/") and route.endswith("/versions/1"):
            return documents[route.split("/")[-3]]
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
