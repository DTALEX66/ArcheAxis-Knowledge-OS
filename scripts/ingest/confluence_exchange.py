"""Read a bounded Confluence 3.2 build 1810 XML space export through Core."""

from __future__ import annotations

import argparse
import json
import re
import stat
import sys
from io import BytesIO
from pathlib import Path, PurePosixPath
from urllib.parse import quote
from zipfile import BadZipFile, ZipFile

from defusedxml import ElementTree
from defusedxml.common import DefusedXmlException

from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.confluence-3.2-space-xml/v1"
LIMIT_ZIP = 32 * 1024**2
LIMIT_XML = 12 * 1024**2
LIMIT_CONTENT = 48 * 1024**2
LIMIT_MEMBER = 4 * 1024**2
LIMIT_PAGES = 160
ATTACHMENT = re.compile(r"attachments/([0-9]+)/([0-9]+)/([1-9][0-9]*)")
ENTITY_ID = re.compile(r"[1-9][0-9]{0,19}")
HEADING = re.compile(r"h([1-6])\.\s+(.+)")
OPAQUE_BLOCK = re.compile(r"\{(code|noformat)(?::[^{}]+)?\}")
EXTENSIONS = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif"}
LOSSES = (
    "Only the Confluence 3.2 build 1810 Space XML ZIP profile is supported.",
    "Preserves Page, BodyContent, native version numbers, explicit history links, local page links and page attachments.",
    "The editor represents wiki text and simple headings; Confluence macros, plugins, blog posts and space permissions stay in the source archive.",
    "Return provides the original ZIP bytes. No destination server restore, edits to the ZIP or Cloud synchronization are performed.",
)
PROPERTIES = (
    ("title", "Page", "text"),
    ("native-page", "Native entity ID", "text"),
    ("native-version", "Native version", "number"),
    ("current", "Current", "boolean"),
    ("parent", "Parent page", "relation"),
    ("revision-of", "Current page of this revision", "relation"),
    ("links", "Internal page links", "relation"),
)


def scalar(element, key):
    return element.findtext(f"property[@name='{key}']")


def field_ref(element, key):
    return element.findtext(f"property[@name='{key}']/id")


def collection(element, key):
    return [identifier(item.text) for item in element.findall(f"collection[@name='{key}']/element/id")]


def identifier(value):
    if not isinstance(value, str) or not ENTITY_ID.fullmatch(value):
        raise ValueError("expected a Confluence native numeric ID")
    return value


def descriptor(raw):
    fields = {}
    for line in raw.decode("ascii").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        key, equal, value = line.partition("=")
        if not equal or key in fields:
            raise ValueError("invalid Confluence export descriptor")
        fields[key] = value
    if fields.get("exportType") != "space" or fields.get("buildNumber") != "1810":
        raise ValueError("select a Confluence 3.2 build 1810 XML space export")
    return fields


def read_members(raw):
    if not 0 < len(raw) <= LIMIT_ZIP:
        raise ValueError("select a Confluence ZIP up to 32 MiB")
    with ZipFile(BytesIO(raw)) as archive:
        infos = archive.infolist()
        if len(infos) > 512 or sum(item.file_size for item in infos) > LIMIT_CONTENT:
            raise ValueError("Confluence archive exceeds the file count or decoded byte budget")
        files = {}
        keys = set()
        for item in infos:
            name = item.filename.removesuffix("/")
            parts = name.split("/")
            if (any(part in {"", ".", ".."} for part in parts) or re.search(r"[\x00-\x1f\\]", name)
                    or len(name.encode("utf-8")) > 512 or name.casefold() in keys
                    or item.flag_bits & 1 or stat.S_ISLNK(item.external_attr >> 16)
                    or item.orig_filename != item.filename):
                raise ValueError("unsafe or ambiguous Confluence ZIP member")
            maximum = LIMIT_XML if name == "entities.xml" else LIMIT_MEMBER
            if item.file_size > maximum:
                raise ValueError(f"oversized Confluence ZIP member: {name!r}")
            keys.add(name.casefold())
            if not item.is_dir():
                files[name] = archive.read(item)
    return files


def entity_map(root, kind):
    rows = {}
    for item in root.findall(f"object[@class='{kind}']"):
        uid = identifier(item.findtext("id"))
        if uid in rows:
            raise ValueError(f"duplicate Confluence {kind} ID")
        rows[uid] = item
    return rows


def page_metadata(rows, bodies, space_id):
    pages = {}
    for uid, element in rows.items():
        state = scalar(element, "contentStatus")
        if state not in {"current", "historical"}:
            continue
        if field_ref(element, "space") not in {None, space_id}:
            raise ValueError("Confluence page is outside the selected space")
        selected_bodies = collection(element, "bodyContents")
        if len(selected_bodies) != 1 or selected_bodies[0] not in bodies:
            raise ValueError("expected one native BodyContent per supported Confluence page")
        body_id = selected_bodies[0]
        content = bodies[body_id]
        if field_ref(content, "content") != uid or content.find("property[@name='content']").get("class") != "Page":
            raise ValueError("Confluence BodyContent owner does not match its native page")
        body = scalar(content, "body")
        title = scalar(element, "title")
        version = identifier(scalar(element, "version"))
        if (body is None or not body.strip() or len(body.encode()) > 96 * 1024 or not title or len(title.encode()) > 300):
            raise ValueError("unsupported Confluence wiki text or title")
        meta = {"page_id": uid, "body_id": body_id, "native_version": int(version), "status": state,
                "title": title, "parent_id": field_ref(element, "parent"), "position": scalar(element, "position"),
                "created": scalar(element, "creationDate"), "modified": scalar(element, "lastModificationDate")}
        pages[uid] = {"body": body, "metadata": meta, "history": collection(element, "historicalVersions"),
                      "attachments": collection(element, "attachments"), "links": [], "link_rows": []}
    if not 1 <= len(pages) <= LIMIT_PAGES:
        raise ValueError("select a space export with 1 to 160 supported pages")
    owners = {}
    for uid, page in pages.items():
        metadata = page["metadata"]
        seen_versions = set()
        for historical in page["history"]:
            old = pages.get(historical, {}).get("metadata")
            if (metadata["status"] != "current" or old is None or old["status"] != "historical"
                    or historical in owners or old["native_version"] >= metadata["native_version"]
                    or old["native_version"] in seen_versions):
                raise ValueError("ambiguous or missing Confluence historical page")
            owners[historical] = uid
            seen_versions.add(old["native_version"])
    for uid, page in pages.items():
        metadata = page["metadata"]
        if metadata["status"] == "historical" and uid not in owners:
            raise ValueError("historical page lacks an explicit current-page binding")
        metadata["current_page_id"] = owners.get(uid, uid)
        visited = {uid}
        parent = metadata["parent_id"]
        while parent is not None:
            if parent in visited or parent not in pages:
                raise ValueError("broken or cyclic Confluence parent chain")
            visited.add(parent)
            parent = pages[parent]["metadata"]["parent_id"]
    return pages


def inspect_archive(raw):
    files = read_members(raw)
    properties = descriptor(files["exportDescriptor.properties"])
    root = ElementTree.fromstring(files["entities.xml"], forbid_dtd=True, forbid_entities=True, forbid_external=True)
    if root.tag != "hibernate-generic":
        raise ValueError("expected the Confluence serialized space graph")
    spaces = entity_map(root, "Space")
    if len(spaces) != 1:
        raise ValueError("expected a single Confluence space")
    space_id, space_row = next(iter(spaces.items()))
    space_key, space_title = scalar(space_row, "key"), scalar(space_row, "name")
    home = field_ref(space_row, "homePage")
    pages = page_metadata(entity_map(root, "Page"), entity_map(root, "BodyContent"), space_id)
    if not space_key or not space_title or home not in pages or pages[home]["metadata"]["status"] != "current":
        raise ValueError("invalid Confluence space/home identity")
    space = {"id": space_id, "key": space_key, "name": space_title, "home_id": home, "build": properties["buildNumber"]}
    assets, seen = {}, set()
    for uid, row in entity_map(root, "Attachment").items():
        owner = field_ref(row, "content")
        version = identifier(scalar(row, "attachmentVersion"))
        path = "attachments/" + identifier(owner) + "/" + uid + "/" + version
        native_name = scalar(row, "fileName")
        value = files.get(path)
        if (value is None or not native_name or len(native_name.encode()) > 240 or not value
                or not scalar(row, "fileSize") or int(scalar(row, "fileSize")) != len(value)):
            raise ValueError(f"Confluence attachment identity or size mismatch: {path}")
        seen.add(path)
        if owner in pages:
            if uid not in pages[owner]["attachments"]:
                raise ValueError("page and attachment membership disagree")
            assets[uid] = {"page_id": owner, "id": uid, "native_version": int(version),
                           "name": native_name, "path": path, "media_type": scalar(row, "contentType")}
    if seen != {path for path in files if ATTACHMENT.fullmatch(path)}:
        raise ValueError("unbound Confluence native attachment member")
    if set(uid for page in pages.values() for uid in page["attachments"]) != assets.keys():
        raise ValueError("missing declared page attachment")
    titles = {}
    for uid, item in pages.items():
        if item["metadata"]["status"] == "current":
            titles.setdefault(item["metadata"]["title"], []).append(uid)
    for link, row in entity_map(root, "OutgoingLink").items():
        source = field_ref(row, "sourceContent")
        if source not in pages:
            continue
        name, upstream_space = scalar(row, "destinationPageTitle"), scalar(row, "destinationSpaceKey")
        targets = titles.get(name, []) if upstream_space == space_key else []
        target = targets[0] if len(targets) == 1 else None
        pages[source]["link_rows"].append({"id":link,"space":upstream_space,"title":name,"target_id":target})
        if target and target not in pages[source]["links"]:
            pages[source]["links"].append(target)
    return space, pages, assets, files


def editor_blocks(body):
    blocks = []
    code = None
    for index, row in enumerate(body.split("\n"), 1):
        marker = OPAQUE_BLOCK.fullmatch(row.strip())
        heading = HEADING.fullmatch(row) if not code else None
        attrs = {"block_id": f"wiki-line-{index}"}
        if marker:
            code = None if code == marker[1] else marker[1]
        if heading:
            attrs["level"] = int(heading[1])
            row = heading[2]
        if row:
            blocks.append({"type":"heading" if heading else "paragraph","attrs":attrs,
                           "content":[{"type":"text","text":row}]})
    return blocks


def store(call, name, raw):
    result = call("POST", "/api/v1/imports", core_client.import_request(name, raw))
    if result["sha256"] != digest(raw):
        raise ValueError("Core stored bytes that differ from the Confluence input")
    return {key: result[key] for key in ("source_id", "sha256")}


def save(call, archive, key, source, title, attrs, blocks):
    request_id = "confluence-32-" + archive["sha256"] + "-" + key
    result = call("POST", DOCUMENTS, {
        "create_request_id": request_id, "title": title, "source_id": source["source_id"],
        "source_revision": source["sha256"], "editor_json": {"type":"doc","attrs":attrs,"content":blocks},
    })
    return {k: result[k] for k in ("document_id", "version", "content_sha256")}


def import_archive(call, path):
    if path.suffix.lower() != ".zip":
        raise ValueError("select a Confluence Space XML ZIP")
    with path.open("rb") as stream:
        raw = stream.read(LIMIT_ZIP+1)
    space, pages, assets, files = inspect_archive(raw)
    archive = store(call, path.name, raw)
    asset_refs = {}
    for uid, info in assets.items():
        extension = PurePosixPath(info["name"]).suffix or EXTENSIONS.get(info["media_type"], ".bin")
        filename = f"attachment-{uid}{extension}" if re.fullmatch(r"\.[a-zA-Z0-9]{1,12}", extension) else f"attachment-{uid}.bin"
        asset_refs[uid] = store(call, filename, files[info["path"]])
    documents = {}
    for uid, page in pages.items():
        meta = page["metadata"]
        content = store(call, f"confluence-body-{meta['body_id']}.txt", page["body"].encode())
        relations = []
        for attach in page["attachments"]:
            info = assets[attach]
            edge = {"id":"confluence-attachment-"+attach,"kind":"related","label":info["name"],
                    "target":{"kind":"source",**asset_refs[attach]}}
            if info["media_type"] in EXTENSIONS:
                edge["presentation"] = "embed"
            relations.append(edge)
        attrs = {"confluence_page":{"schema":SCHEMA,"space":space,**meta,"archive":archive,
                                    "attachments":[assets[attach] for attach in page["attachments"]],
                                    "native_links":page["link_rows"]},
                 "archeaxis_relations":{"schema":"archeaxis.relations/v1","relations":relations}}
        title = meta["title"] if meta["status"] == "current" else meta["title"]+f" · Confluence v{meta['native_version']}"
        documents[uid] = save(call, archive, uid, content, title, attrs, editor_blocks(page["body"]))

    def reference(uid):
        return {"kind":"document","document_id":documents[uid]["document_id"],"version":1}

    records = []
    for uid, page in pages.items():
        meta = page["metadata"]
        parent = meta["parent_id"]
        values = {"title":meta["title"],"native-page":uid,"native-version":meta["native_version"],
                  "current":meta["status"]=="current","parent":[reference(parent)] if parent else [],
                  "links":[reference(target) for target in page["links"]],
                  "revision-of":[reference(meta["current_page_id"])] if meta["current_page_id"]!=uid else []}
        records.append({"record_id":"confluence-"+uid,"reference":reference(uid),"values":values})
    collection_payload = {"schema":"archeaxis.collection/v1","records":records,
                          "properties":[{"property_id":k,"name":n,"kind":t} for k,n,t in PROPERTIES],
                          "views":[{"view_id":"all","name":"Confluence pages and revisions","kind":"table"}]}
    index = save(call, archive, "index", archive, space["name"] + " · Confluence 3.2", {
        "confluence_archive":{"schema":SCHEMA,"archive":archive,"space":space},"archeaxis_collection":collection_payload,
    }, [])
    return {"schema":SCHEMA,"archive":archive,"index":index,"space":space,"pages":documents,
            "page_attachments":len(asset_refs),"historical_pages":sum(p["metadata"]["status"]=="historical" for p in pages.values()),
            "losses":LOSSES}


def export_archive(call, document, output):
    if output.suffix.lower() != ".zip":
        raise ValueError("choose a new ZIP output")
    indexed = call("GET", DOCUMENTS+"/"+quote(document,safe="")+"/versions/1")
    marker = indexed["editor_json"].get("attrs", {}).get("confluence_archive", {})
    ref = {"source_id":indexed["source_id"],"sha256":indexed["source_revision"]}
    if marker.get("schema") != SCHEMA or marker.get("archive") != ref:
        raise ValueError("select the imported Confluence space index")
    raw = original_bytes(call, ref["source_id"], ref["sha256"])
    inspect_archive(raw)
    with output.open("xb") as stream:
        try:
            stream.write(raw)
        except OSError:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    return {"schema":SCHEMA,"archive":ref,"sha256":digest(raw),"losses":LOSSES}


def main(argv=None, *, session=None):
    parser = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(parser, session)
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("zip", type=Path)
    export = actions.add_parser("export")
    export.add_argument("--document", required=True, help="Confluence space index document ID")
    export.add_argument("--output", required=True, type=Path, help="new ZIP file")
    args = parser.parse_args(argv)
    if not args.core:
        parser.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        status, value = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, value)
        return value

    try:
        result = import_archive(call, args.zip) if args.action == "import" else export_archive(call, args.document, args.output)
    except (OSError, ValueError, TypeError, KeyError, BadZipFile, ElementTree.ParseError, DefusedXmlException) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
