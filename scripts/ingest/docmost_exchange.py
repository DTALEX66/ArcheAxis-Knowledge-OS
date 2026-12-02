"""Read a Docmost HTML export tree and return its original or a selected plain paragraph edit."""

import argparse
from copy import copy
from html import escape
from io import BytesIO
import json
from pathlib import Path, PurePosixPath
import posixpath
import re
import sys
from urllib.parse import quote, unquote, urlsplit
from zipfile import BadZipFile, ZipFile

from scripts.ingest.bookstack_exchange import BookHtml, object_keys
from scripts.ingest.confluence_exchange import read_members
from scripts.ingest.notion_exchange import paragraph, store_source
from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.docmost-html-zip/v1"
LIMIT = 4 * 1024 * 1024
FILE_ID = r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
NATIVE_ATTACHMENT = re.compile(rf"((?:[^/]+/)*)/files((?:/{FILE_ID}(?:/[^/]+)?)?)")


class PageHTML(BookHtml):
    IGNORE = BookHtml.IGNORE | {"head"}

    def __init__(self, raw):
        self.html = raw.decode("utf-8-sig")
        self.hrefs = []
        self.image_urls = []
        super().__init__(self.html)
        self.feed(self.html)
        self.close()
        self.flush()
        if not self.paragraphs:
            raise ValueError("empty Docmost HTML page")

    def handle_starttag(self, tag, attrs):
        super().handle_starttag(tag, attrs)
        values = dict(attrs)
        href = values.get("href")
        if not self.hidden and tag == "a" and isinstance(href, str):
            self.hrefs.append(href)
        src = values.get("src")
        if not self.hidden and tag == "img" and isinstance(src, str) and src.startswith("files/"):
            self.image_urls.append(src)


def member_path(key):
    name = unquote(key, errors="strict")
    if (quote(name, safe="/-_.!~*'()") != key or any(c in name for c in ("\\", ":", "\x00"))
            or any(part in ("", ".", "..") for part in name.split("/")) or not name.endswith(".html")):
        raise ValueError("invalid native Docmost HTML page path")
    return name


def analyze(raw):
    if not 0 < len(raw) <= LIMIT:
        raise ValueError("select a Docmost ZIP no larger than 4 MiB")
    attachments = set()

    def member_key(name):
        match = NATIVE_ATTACHMENT.fullmatch(name)
        if match is None:
            return name
        # The native exporter starts its attachment path with "/" even inside a page folder.
        member = match[1] + "files" + match[2]
        attachments.add(member)
        return member

    files = read_members(raw, member_key=member_key)
    manifest = json.loads(files["docmost-metadata.json"], object_pairs_hook=object_keys)
    if not isinstance(manifest, dict):
        raise ValueError("Docmost metadata must be a JSON object")
    pages = manifest.get("pages")
    if (manifest.get("source") != "docmost" or not isinstance(manifest.get("version"), str)
            or not isinstance(pages, dict) or not 1 <= len(pages) <= 128):
        raise ValueError("select a native Docmost export with 1 to 128 HTML pages")
    parsed, ids, slugs = {}, set(), set()
    for key, meta in pages.items():
        path = member_path(key)
        uid, slug, parent = meta["pageId"], meta["slugId"], meta["parentPath"]
        if (not isinstance(uid, str) or not uid or not isinstance(slug, str) or not slug or uid in ids or slug in slugs
                or path not in files or len(files[path]) > 256 * 1024):
            raise ValueError("missing, large or ambiguously identified Docmost page")
        if parent is not None and parent not in pages:
            raise ValueError("Docmost parent is absent")
        expected_dir = member_path(parent)[:-5] if parent is not None else ""
        if posixpath.dirname(path) != expected_dir:
            raise ValueError("Docmost parentPath and archive hierarchy differ")
        ids.add(uid)
        slugs.add(slug)
        parser = PageHTML(files[path])
        wanted = (posixpath.join(posixpath.dirname(path), unquote(src)) for src in parser.image_urls)
        parser.attachments = list(dict.fromkeys(member for member in wanted if member in attachments and member in files))
        parsed[path] = parser
    return files, manifest, parsed


def page_editor(key, meta, parser, bundle, attachment_relations=None):
    attrs = {"docmost_page": {"schema": SCHEMA, "native_path": key, "archive_sha256": bundle, "metadata": meta}}
    if attachment_relations:
        attrs["archeaxis_relations"] = attachment_relations
    return {"type": "doc", "attrs": attrs,
            "content": [paragraph(f"docmost-text-{i}", value) for i, value in enumerate(parser.paragraphs, 1)]}


def links(path, parser, docs):
    refs, unresolved = [], []
    for value in parser.hrefs:
        uri = urlsplit(value)
        if uri.scheme or uri.netloc or uri.path.startswith("/"):
            unresolved.append(value)
            continue
        target = posixpath.normpath(posixpath.join(posixpath.dirname(path), unquote(uri.path))) if uri.path else path
        if target in docs:
            if docs[target] not in refs:
                refs.append(docs[target])
        else:
            unresolved.append(value)
    return refs, unresolved


def import_archive(call, path):
    with path.open("rb") as stream:
        raw = stream.read(LIMIT + 1)
    files, manifest, pages = analyze(raw)
    archive = store_source(call, path.name, raw)
    checksum = archive["sha256"]
    attached = dict.fromkeys(member for page in pages.values() for member in page.attachments)
    originals = {name: store_source(call, name, files[name]) for name in attached}

    def save(role, source, title, editor):
        saved = call("POST", DOCUMENTS, {"create_request_id": "docmost-" + digest(json.dumps([checksum, role]).encode()),
                     "source_id": source["source_id"], "source_revision": source["sha256"], "title": title,
                     "editor_json": editor})
        return {"kind": "document", "document_id": saved["document_id"], "version": saved["version"]}

    docs, records = {}, []
    for key, meta in manifest["pages"].items():
        name = member_path(key)
        parser = pages[name]
        source = store_source(call, PurePosixPath(name).name, files[name])
        refs = [{"id": "docmost-file-" + digest(member.encode())[:24], "kind": "related",
                 "label": PurePosixPath(member).name, "target": {"kind": "source", **originals[member]}}
                for member in parser.attachments]
        attachment_relations = {"schema": "archeaxis.relations/v1", "relations": refs} if refs else None
        docs[name] = save(key, source, parser.paragraphs[0][:120],
                          page_editor(key, meta, parser, checksum, attachment_relations))
    for key, meta in manifest["pages"].items():
        name = member_path(key)
        parent = meta["parentPath"]
        resolved, unresolved = links(name, pages[name], docs)
        records.append({"record_id": meta["pageId"], "reference": docs[name], "values": {
            "page": name, "parent": [docs[member_path(parent)]] if parent else [], "links": resolved},
            "source_payload": {"native_path": key, "unresolved_hrefs": unresolved}})
    definition = {"schema": "archeaxis.collection/v1", "properties": [
        {"property_id": "page", "name": "页面路径", "kind": "text"},
        {"property_id": "parent", "name": "上级页面", "kind": "relation"},
        {"property_id": "links", "name": "页面链接", "kind": "relation"}], "records": records,
        "views": [{"view_id": "pages", "name": "Docmost 页面", "kind": "table"}]}
    editor = {"type": "doc", "attrs": {"docmost_export": {"schema": SCHEMA, "version": manifest['version']},
              "archeaxis_collection": definition}, "content": [paragraph("summary", f"Docmost · {len(docs)} 个页面")]}
    return {**save("archive", archive, "Docmost · 页面与链接", editor), "source_revision": checksum, "pages": docs}


def export_archive(call, collection, output, page=None, version=None):
    if (page is None) != (version is None) or (version is not None and (type(version) is not int or version < 2)):
        raise ValueError("select both a native --page ID and its edited --version (2 or higher)")
    def read(key, v):
        return call("GET", f"{DOCUMENTS}/{quote(key, safe='')}/versions/{v}")

    saved = read(collection, 1)
    attrs = saved["editor_json"].get("attrs", {})
    if attrs.get("docmost_export", {}).get("schema") != SCHEMA:
        raise ValueError("select an imported Docmost collection")
    raw = original_bytes(call, saved["source_id"], saved["source_revision"])
    if page is not None:
        files, manifest, pages = analyze(raw)
        selected = [r for r in attrs["archeaxis_collection"]["records"] if r["record_id"] == page]
        if len(selected) != 1:
            raise ValueError("select one native page in this export")
        row = selected[0]
        key = row["source_payload"]["native_path"]
        path, meta = member_path(key), manifest["pages"][key]
        parser = pages[path]
        ref = row["reference"]
        base, edit = read(ref["document_id"], 1), read(ref["document_id"], version)
        attachments = base["editor_json"]["attrs"].get("archeaxis_relations") if parser.attachments else None
        expected = page_editor(key, meta, parser, digest(raw), attachments)
        if (meta["pageId"] != page or ref != {"kind": "document", "document_id": base["document_id"], "version": 1}
                or base["editor_json"] != expected or base["source_revision"] != digest(files[path])
                or edit["version"] != version or any(edit[k] != base[k] for k in ("title", "source_id", "source_revision", "document_id"))):
            raise ValueError("Docmost source or page identity changed")
        nodes = edit["editor_json"]["content"]
        if {**edit["editor_json"], "content": expected["content"]} != expected or len(nodes) != len(expected["content"]):
            raise ValueError("preserve the Docmost page structure")
        changed = [i for i, (a, b) in enumerate(zip(nodes, expected["content"])) if a != b]
        if len(changed) != 1 or changed[0] not in parser.plain_regions:
            raise ValueError("select a version with one changed standalone HTML paragraph")
        i = changed[0]
        value = nodes[i]["content"][0]["text"]
        if not isinstance(value, str) or not value.strip() or nodes[i] != paragraph(f"docmost-text-{i+1}", value):
            raise ValueError("only plain text can be returned to this paragraph")
        start, end = parser.plain_regions[i]
        revised = (parser.html[:start] + escape(value, quote=False) + parser.html[end:]).encode(
            "utf-8-sig" if files[path].startswith(b'\xef\xbb\xbf') else "utf-8")
        if page_editor(key, meta, PageHTML(revised), digest(raw), attachments) != edit["editor_json"]:
            raise ValueError("the edited paragraph cannot be represented by this HTML profile")
        result = BytesIO()
        with ZipFile(BytesIO(raw)) as old, ZipFile(result, "w") as new:
            new.comment = old.comment
            for member in old.infolist():
                new.writestr(copy(member), revised if member.filename == path else old.read(member))
        raw = result.getvalue()
        analyze(raw)
    with output.open("xb") as stream:
        stream.write(raw)
    return {"source_revision": saved["source_revision"], "sha256": digest(raw), "page_id": page, "page_version": version}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("zip", type=Path)
    out = actions.add_parser("export")
    out.add_argument("--document", required=True)
    out.add_argument("--page")
    out.add_argument("--version", type=int)
    out.add_argument("--output", type=Path, required=True)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        code, value = core_client.call(args.core, method, route, token, body)
        if code not in (200, 201, 202):
            raise CoreError(method, route, code, value)
        return value

    try:
        result = import_archive(call, args.zip) if args.action == "import" else export_archive(call, args.document, args.output, args.page, args.version)
    except (OSError, BadZipFile, ValueError, KeyError, TypeError, IndexError, RecursionError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
