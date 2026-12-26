"""Exchange bounded Confluence 3.2 build 1810 XML space exports through Core."""

from __future__ import annotations

import argparse
import json
import re
import stat
import sys
from io import BytesIO
from pathlib import Path, PurePosixPath
from urllib.parse import quote
from xml.parsers import expat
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
BODY_PROPERTY = re.compile(rb"<property\s+name=(['\"])body\1\s*>")
EXTENSIONS = {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif"}
LOSSES = (
    "Only the Confluence 3.2 build 1810 Space XML ZIP profile is supported.",
    "Preserves Page, BodyContent, native version numbers, explicit history links, local page links and page attachments.",
    "The editor represents wiki text and simple headings; Confluence macros, plugins, blog posts and space permissions stay in the source archive.",
    "Space index export returns the original ZIP. Page export can return isolated plain wiki paragraphs in a new ZIP.",
    "A page export retains native version and history metadata. Destination server restore and Cloud synchronization are unverified.",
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


def read_members(raw, *, member_key=None):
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
            if member_key is not None:
                name = member_key(name)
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


def write_archive(output, raw):
    if output.suffix.lower() != ".zip":
        raise ValueError("choose a new ZIP output")
    with output.open("xb") as stream:
        try:
            stream.write(raw)
        except OSError:
            stream.close()
            output.unlink(missing_ok=True)
            raise


def export_archive(call, document, output):
    indexed = call("GET", DOCUMENTS+"/"+quote(document,safe="")+"/versions/1")
    marker = indexed["editor_json"].get("attrs", {}).get("confluence_archive", {})
    ref = {"source_id":indexed["source_id"],"sha256":indexed["source_revision"]}
    if marker.get("schema") != SCHEMA or marker.get("archive") != ref:
        raise ValueError("select the imported Confluence space index")
    raw = original_bytes(call, ref["source_id"], ref["sha256"])
    inspect_archive(raw)
    write_archive(output, raw)
    return {"schema":SCHEMA,"archive":ref,"sha256":digest(raw),"losses":LOSSES}


def plain_paragraph(text):
    return (bool(text) and text == text.strip() and text.isprintable()
            and re.search(r"[\[\]{}|*_+!^~\\<>]", text) is None
            and re.match(r"(?:[-#;:]|(?:bq|h[1-6])\.)", text) is None)


def verbatim_lines(lines):
    active = None
    blocked = set()
    for index, line in enumerate(lines):
        if active is not None:
            blocked.add(index)
        for marker in OPAQUE_BLOCK.finditer(line):
            blocked.add(index)
            kind = marker[1]
            if active == kind:
                active = None
            elif active is None:
                active = kind
    return blocked


def edited_body(body, original, selected):
    baseline = editor_blocks(body)
    saved = selected.get("content", [])
    if (baseline != original.get("content") or len(saved) != len(baseline)
            or {k: v for k, v in selected.items() if k != "content"}
            != {k: v for k, v in original.items() if k != "content"}):
        raise ValueError("Confluence page metadata and wiki block order must match the imported page")
    lines = body.split("\n")
    changed = []
    verbatim = verbatim_lines(lines)
    for old, new in zip(baseline, saved, strict=True):
        if old == new:
            continue
        block_id = old["attrs"]["block_id"]
        index = int(block_id.removeprefix("wiki-line-")) - 1
        replacement = new.get("content") if isinstance(new, dict) else None
        node = replacement[0] if isinstance(replacement, list) and len(replacement) == 1 else None
        text = node.get("text") if isinstance(node, dict) else None
        isolated = (index == 0 or not lines[index - 1].strip()) and (
            index == len(lines) - 1 or not lines[index + 1].strip())
        if (old["type"] != "paragraph" or not isolated or index in verbatim
                or not plain_paragraph(lines[index]) or not isinstance(text, str) or not plain_paragraph(text)
                or new != {**old, "content": [{"type": "text", "text": text}]}):
            raise ValueError("Confluence page export accepts only isolated plain wiki paragraphs")
        lines[index] = text
        changed.append(block_id)
    return "\n".join(lines), changed


def replace_body_xml(xml, body_id, text):
    # Expat reports byte offsets for the already validated UTF-8 source XML.
    # Replace only this BodyContent property, leaving every other XML byte untouched.
    xml.decode("utf-8")
    parser = expat.ParserCreate("UTF-8")
    stack, matches = [], []
    selected_id = None
    body_span = None

    def start(name, attrs):
        stack.append((name, attrs, parser.CurrentByteIndex))

    def end(_name):
        nonlocal selected_id, body_span
        if len(stack) < 2 or stack[1][0] != "object" or stack[1][1].get("class") != "BodyContent":
            stack.pop()
            return
        if len(stack) == 3:
            name, attrs, start_offset = stack[-1]
            stop = parser.CurrentByteIndex
            if name == "id":
                selected_id = xml[xml.index(b">", start_offset, stop) + 1:stop]
            if name == "property" and attrs.get("name") == "body":
                opening = BODY_PROPERTY.match(xml, start_offset)
                if opening:
                    body_span = (opening.end(), stop)
        elif len(stack) == 2:
            if selected_id == body_id.encode("ascii") and body_span is not None:
                matches.append(body_span)
            selected_id, body_span = None, None
        stack.pop()

    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.Parse(xml, True)
    if len(matches) != 1:
        raise ValueError("could not locate the exact native Confluence BodyContent property")
    start_offset, stop = matches[0]
    replacement = text.encode("utf-8").replace(b"]]>", b"]]]]><![CDATA[>")
    return xml[:start_offset] + b"<![CDATA[" + replacement + b"]]>" + xml[stop:]


def export_page(call, document, version, output):
    route = DOCUMENTS + "/" + quote(document, safe="") + "/versions/"
    first = call("GET", route + "1")
    selected = first if version == 1 else call("GET", route + str(version))
    original_editor = first["editor_json"]
    marker = original_editor.get("attrs", {}).get("confluence_page", {})
    if (marker.get("schema") != SCHEMA or marker.get("status") != "current"
            or any(first[k] != selected[k] for k in ("title", "source_id", "source_revision"))):
        raise ValueError("select a saved version of an imported current Confluence page")
    source = marker["archive"]
    raw = original_bytes(call, source["source_id"], source["sha256"])
    space, pages, assets, files = inspect_archive(raw)
    page = pages[marker["page_id"]]
    body = page["body"]
    native_marker = {"schema": SCHEMA, "space": space, **page["metadata"], "archive": source,
                     "attachments": [assets[attachment] for attachment in page["attachments"]],
                     "native_links": page["link_rows"]}
    if (marker != native_marker or page["metadata"]["status"] != "current" or first["title"] != marker["title"]
            or first["source_revision"] != digest(body.encode("utf-8"))):
        raise ValueError("the stored page does not match the native Confluence source")
    updated, changes = edited_body(body, original_editor, selected["editor_json"])
    if changes:
        xml = replace_body_xml(files["entities.xml"], marker["body_id"], updated)
        buffer = BytesIO()
        with ZipFile(BytesIO(raw)) as original, ZipFile(buffer, "w") as returned:
            returned.comment = original.comment
            for info in original.infolist():
                content = xml if info.filename == "entities.xml" else original.read(info)
                returned.writestr(info, content)
        raw = buffer.getvalue()
        _, restored, _, _ = inspect_archive(raw)
        if restored[marker["page_id"]]["body"] != updated:
            raise ValueError("Confluence output failed native body verification")
    write_archive(output, raw)
    return {"schema": SCHEMA, "document_id": document, "version": version, "page_id": marker["page_id"],
            "body_id": marker["body_id"], "changed_blocks": changes, "sha256": digest(raw), "losses": LOSSES}


def main(argv=None, *, session=None):
    parser = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(parser, session)
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("zip", type=Path)
    export = actions.add_parser("export")
    export.add_argument("--document", required=True, help="Confluence space index document ID")
    export.add_argument("--output", required=True, type=Path, help="new ZIP file")
    page_export = actions.add_parser("export-page")
    page_export.add_argument("--document", required=True, help="imported current Confluence page document ID")
    page_export.add_argument("--version", required=True, type=int, help="saved AAOS document version")
    page_export.add_argument("--output", required=True, type=Path, help="new ZIP file")
    args = parser.parse_args(argv)
    if not args.core or (args.action == "export-page" and args.version < 1):
        parser.error("select a Core endpoint and a positive version for page export")

    def call(method, route, body=None):
        status, value = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, value)
        return value

    try:
        if args.action == "import":
            result = import_archive(call, args.zip)
        elif args.action == "export-page":
            result = export_page(call, args.document, args.version, args.output)
        else:
            result = export_archive(call, args.document, args.output)
    except (OSError, ValueError, TypeError, KeyError, BadZipFile, ElementTree.ParseError,
            DefusedXmlException, expat.ExpatError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
