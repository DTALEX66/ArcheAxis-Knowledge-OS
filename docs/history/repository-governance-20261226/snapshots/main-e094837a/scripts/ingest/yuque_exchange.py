"""Read a captured public Yuque book TOC and Lake documents without contacting a server."""

import argparse
from html import escape, unescape
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit, urlunsplit

from scripts.ingest.bookstack_exchange import object_keys
from scripts.ingest.notion_exchange import store_source
from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.yuque-public-lake/v1"
LIMIT = 2 * 1024 * 1024
PLAIN_PARAGRAPH = re.compile(
    r"<p\b[^<>]*>(?:<span\b(?P<span>[^<>]*)>(?P<wrapped>[^<>]+)</span>|(?P<bare>[^<>]+))</p>",
    re.IGNORECASE,
)
ID_ATTRIBUTES = re.compile(r"\s*(?:(?:id|data-lake-id)\s*=\s*(?:\"[\w-]+\"|'[\w-]+')\s*)*", re.IGNORECASE)


def read_capture(path):
    with path.open("rb") as stream:
        raw = stream.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("Yuque capture exceeds 2 MiB")
    return raw


def canonical(url, book=False):
    u = urlsplit(url)
    parts = u.path.strip("/").split("/")
    if (
        u.scheme != "https"
        or u.netloc != "www.yuque.com"
        or len(parts) != (2 if book else 3)
        or not all(re.fullmatch(r"[\w-]+", x) for x in parts)
    ):
        raise ValueError("expected a public Yuque book or document URL")
    return urlunsplit((u.scheme, u.netloc, "/" + "/".join(parts), "", ""))


class LakeReader(HTMLParser):
    BLOCKS = {"p", "li", "h1", "h2", "h3", "h4", "h5", "h6"}
    HIDDEN = {"script", "style", "iframe", "object", "template", "noscript", "svg"}

    def __init__(self, content):
        super().__init__(convert_charrefs=True)
        if not content.lower().startswith("<!doctype lake>"):
            raise ValueError("expected Yuque Lake document bytes")
        self.blocks, self.frames, self.hidden, self.cards = [], [], [], []
        self.seen = set()
        self.feed(content)
        self.close()
        self.flush()
        if not self.blocks or len(self.blocks) > 1500:
            raise ValueError("empty or oversized Yuque reading projection")

    def emit(self, tag, native_id, text):
        if not text.strip():
            return None
        key = "yuque-" + (digest(native_id.encode())[:32] if native_id else f"read-{len(self.blocks) + 1}")
        if key in self.seen:
            raise ValueError("ambiguous Yuque section identifier")
        self.seen.add(key)
        heading = re.fullmatch(r"h([1-6])", tag)
        attrs = {"block_id": key, "yuque_anchor": native_id}
        if heading:
            attrs["level"] = int(heading[1])
        self.blocks.append(
            {
                "type": "heading" if heading else "paragraph",
                "attrs": attrs,
                "content": [{"type": "text", "text": text}],
            }
        )
        return key

    def flush(self):
        if self.frames:
            frame = self.frames[-1]
            value = " ".join("".join(frame[2]).split())
            if value:
                self.emit(frame[0], frame[1], value)
                frame[1] = ""
            frame[2].clear()

    def handle_starttag(self, tag, pairs):
        attrs = dict(pairs)
        if tag in self.HIDDEN:
            self.hidden.append(tag)
        if self.hidden:
            return
        if tag in self.BLOCKS:
            self.flush()
            self.frames.append([tag, attrs.get("id") or "", []])
        elif tag == "br" and self.frames:
            self.frames[-1][2].append(" ")
        elif tag == "card":
            kind = attrs.get("name", "")
            encoded = attrs.get("value", "")
            payload = (
                json.loads(unquote(encoded[5:]), object_pairs_hook=object_keys)
                if encoded.startswith("data:")
                else {}
            )
            if not isinstance(payload, dict):
                raise ValueError("unsupported Yuque card payload")
            if kind == "label" and self.frames and isinstance(payload.get("label"), str):
                self.frames[-1][2].append(" " + payload["label"])
                return
            self.flush()
            native_id = payload.get("id", "")
            native_id = native_id if isinstance(native_id, str) else ""
            if kind == "yuque":
                detail = payload.get("detail") or {}
                url = payload.get("url")
                if not isinstance(url, str) or not isinstance(detail, dict):
                    raise ValueError("invalid Yuque linked-document card")
                key = self.emit("p", native_id, str(detail.get("title") or url))
                self.cards.append({"kind": kind, "id": native_id, "block_id": key, "url": url})
            else:
                # Outside the reading profile. Native data remains in the original Lake bytes.
                self.cards.append({"kind": kind, "id": native_id})

    def handle_endtag(self, tag):
        if self.hidden:
            if self.hidden[-1] == tag:
                self.hidden.pop()
            return
        if self.frames and self.frames[-1][0] == tag:
            self.flush()
            self.frames.pop()

    def handle_data(self, data):
        if self.frames and not self.hidden:
            self.frames[-1][2].append(data)


class PlainParagraphLocator(HTMLParser):
    BLOCKED = LakeReader.HIDDEN | {"table", "li", "ul", "ol", "pre", "blockquote", "card"}

    def __init__(self, source, anchor):
        super().__init__(convert_charrefs=False)
        self.source, self.anchor = source, anchor
        self.ancestors, self.matches = [], []
        self.offsets = [0, *(line.end() for line in re.finditer("\n", source))]
        self.feed(source)
        self.close()

    def handle_starttag(self, tag, pairs):
        if tag in self.BLOCKED:
            self.ancestors.append(tag)
        if tag != "p" or ("id", self.anchor) not in pairs:
            return
        self.matches.append(None)
        attrs = dict(pairs)
        if (self.ancestors or len(attrs) != len(pairs) or set(attrs) - {"id", "data-lake-id"}
                or attrs.get("data-lake-id", self.anchor) != self.anchor):
            return
        line, column = self.getpos()
        match = PLAIN_PARAGRAPH.match(self.source, self.offsets[line - 1] + column)
        if match is None:
            return
        wrapped = match.group("span")
        if wrapped is not None and not ID_ATTRIBUTES.fullmatch(wrapped):
            return
        self.matches[-1] = match.span("wrapped" if wrapped is not None else "bare")

    def handle_endtag(self, tag):
        if self.ancestors and self.ancestors[-1] == tag:
            self.ancestors.pop()

    def handle_startendtag(self, tag, pairs):
        return


def replace_saved_paragraph(raw, first, selected):
    original = raw.decode("utf-8")
    reader = LakeReader(original)
    editor, chosen = first["editor_json"], selected["editor_json"]
    marker = editor.get("attrs", {}).get("yuque_page", {})
    if (marker.get("schema") != SCHEMA or marker.get("cards") != reader.cards
            or editor.get("content") != reader.blocks):
        raise ValueError("select a saved Yuque page backed by the original reading projection")
    if (any(first[key] != selected[key] for key in ("title", "source_id", "source_revision"))
            or {k: v for k, v in editor.items() if k != "content"}
            != {k: v for k, v in chosen.items() if k != "content"}
            or len(chosen.get("content", [])) != len(reader.blocks)):
        raise ValueError("Yuque page identity and editor structure must match the original")
    changed = [(before, after) for before, after in zip(reader.blocks, chosen["content"], strict=True) if before != after]
    if not changed:
        return raw, None
    if len(changed) != 1:
        raise ValueError("Yuque page return accepts one ordinary paragraph edit")
    [(before, after)] = changed
    anchor = before["attrs"]["yuque_anchor"]
    runs = after.get("content", [])
    new_text = runs[0].get("text") if isinstance(runs, list) and len(runs) == 1 and isinstance(runs[0], dict) else None
    if (before["type"] != "paragraph" or not re.fullmatch(r"[\w-]+", anchor)
            or not isinstance(new_text, str) or not new_text.isprintable() or new_text != " ".join(new_text.split())
            or len(new_text.encode("utf-8")) > LIMIT
            or after != {**before, "content": [{"type": "text", "text": new_text}]}):
        raise ValueError("select one identified plain Yuque paragraph without format changes")
    matches = PlainParagraphLocator(original, anchor).matches
    if len(matches) != 1 or matches[0] is None:
        raise ValueError("the paragraph is outside the supported native Lake text profile")
    start, end = matches[0]
    if " ".join(unescape(original[start:end]).split()) != before["content"][0]["text"]:
        raise ValueError("native text does not match its saved paragraph")
    updated = original[:start] + escape(new_text, quote=False) + original[end:]
    result = updated.encode("utf-8")
    if len(result) > LIMIT:
        raise ValueError("edited Yuque page exceeds 2 MiB")
    reread = LakeReader(updated)
    if reread.blocks != chosen["content"] or reread.cards != reader.cards:
        raise ValueError("the edited Lake bytes do not reproduce the selected reading projection")
    return result, anchor


def outline(raw):
    rows = json.loads(raw, object_pairs_hook=object_keys)
    if not isinstance(rows, list) or not 1 <= len(rows) <= 2000:
        raise ValueError("select a captured native Yuque book.toc array")
    nodes = {}
    for row in rows:
        uid = row["uuid"]
        if (
            not isinstance(uid, str)
            or not uid
            or uid in nodes
            or row.get("type") not in ("TITLE", "DOC", "LINK")
            or not isinstance(row.get("title"), str)
            or not isinstance(row.get("parent_uuid"), str)
        ):
            raise ValueError("invalid or ambiguous Yuque TOC node")
        nodes[uid] = row
    return nodes


def ancestry(node, nodes):
    seen, parents = {node["uuid"]}, []
    parent = node["parent_uuid"]
    while parent:
        if parent in seen or parent not in nodes:
            raise ValueError("incomplete or circular Yuque TOC parent chain")
        seen.add(parent)
        row = nodes[parent]
        parents.append({"uuid": parent, "title": row["title"]})
        parent = row["parent_uuid"]
    return parents[::-1]


def import_book(call, book_url, toc, documents, redirects=None):
    book_url = canonical(book_url, book=True)
    toc_raw = read_capture(toc)
    nodes = outline(toc_raw)
    if not 1 <= len(documents) <= 64:
        raise ValueError("select 1 to 64 captured public Lake documents")
    aliases, redirect_raw = {}, None
    if redirects:
        redirect_raw = read_capture(redirects)
        entries = json.loads(redirect_raw, object_pairs_hook=object_keys)
        if not isinstance(entries, list) or len(entries) > 256:
            raise ValueError("select a bounded list of recorded Yuque redirects")
        for row in entries:
            old, new = canonical(row["from"]), canonical(row["to"])
            if (
                row.get("status") not in (301, 302, 307, 308)
                or old in aliases
                or old == new
                or not all(url.startswith(book_url + "/") for url in (old, new))
            ):
                raise ValueError("select unique recorded redirects within this Yuque book")
            aliases[old] = new
    plans, ids, book_ids = {}, set(), set()
    for path in documents:
        obj = json.loads(read_capture(path), object_pairs_hook=object_keys)
        doc = obj.get("data", obj)
        if (
            doc.get("_serializer") != "web.doc_detail"
            or type(doc.get("public")) is not int
            or doc["public"] != 1
            or doc.get("format") != "lake"
            or type(doc.get("id")) is not int
            or type(doc.get("book_id")) is not int
            or not isinstance(doc.get("content"), str)
            or not isinstance(doc.get("title"), str)
        ):
            raise ValueError("select the public web.doc_detail business fields of a Lake document")
        url = canonical(book_url + "/" + doc["slug"])
        rows = [
            n
            for n in nodes.values()
            if n["type"] == "DOC" and n.get("doc_id") == doc["id"] and n.get("url") == doc["slug"]
        ]
        if len(rows) != 1 or url in plans or doc["id"] in ids:
            raise ValueError("the document identity does not bind uniquely to the supplied Yuque TOC")
        native = {k: doc[k] for k in ("id", "book_id", "slug", "title", "published_at", "content_updated_at")}
        row = rows[0]
        reader = LakeReader(doc["content"])
        marker = {
            "schema": SCHEMA,
            **native,
            "url": url,
            "toc_uuid": row["uuid"],
            "ancestors": ancestry(row, nodes),
            "cards": reader.cards,
        }
        plans[url] = (doc["content"].encode(), marker, reader.blocks)
        ids.add(doc["id"])
        book_ids.add(doc["book_id"])
    if len(book_ids) != 1 or any(old in plans or new not in plans for old, new in aliases.items()):
        raise ValueError("book or captured redirect target identity is inconsistent")
    fingerprint = digest(
        json.dumps(
            [
                book_url,
                digest(toc_raw),
                digest(redirect_raw or b""),
                [(url, digest(body), marker) for url, (body, marker, _) in sorted(plans.items())],
            ],
            ensure_ascii=False,
            sort_keys=True,
        ).encode()
    )
    source = store_source(call, "yuque-toc.json", toc_raw)
    redirect_source = store_source(call, "yuque-redirects.json", redirect_raw) if redirect_raw else None

    def save(key, title, source, attrs, blocks):
        doc = call(
            "POST",
            DOCUMENTS,
            {
                "create_request_id": "yuque-" + fingerprint + "-" + key,
                "title": title,
                "source_id": source["source_id"],
                "source_revision": source["sha256"],
                "editor_json": {"type": "doc", "attrs": attrs, "content": blocks},
            },
        )
        return {"kind": "document", "document_id": doc["document_id"], "version": doc["version"]}

    docs = {}
    for url, (body, marker, blocks) in plans.items():
        src = store_source(call, str(marker["id"]) + ".lake", body)
        docs[url] = save(str(marker["id"]), marker["title"], src, {"yuque_page": marker}, blocks)
    records = []
    for url, (_, marker, _) in plans.items():
        refs, observed = [], []
        for card in marker["cards"]:
            if card["kind"] != "yuque":
                continue
            try:
                original = canonical(card["url"])
            except ValueError:
                original = None
            target = aliases.get(original, original)
            if target in docs and docs[target] not in refs:
                refs.append(docs[target])
            observed.append(
                {
                    "block_id": card["block_id"],
                    "native_url": card["url"],
                    "captured_target": target if target in docs else None,
                    "via_recorded_redirect": original in aliases,
                }
            )
        records.append(
            {
                "record_id": str(marker["id"]),
                "reference": docs[url],
                "values": {
                    "title": marker["title"],
                    "section": " / ".join(row["title"] for row in marker["ancestors"]),
                    "documents": refs,
                },
                "source_payload": {"cards": observed},
            }
        )
    definition = {
        "schema": "archeaxis.collection/v1",
        "properties": [
            {"property_id": "title", "name": "语雀文档", "kind": "text"},
            {"property_id": "section", "name": "目录章节", "kind": "text"},
            {"property_id": "documents", "name": "关联文档卡片", "kind": "relation"},
        ],
        "records": records,
        "views": [{"view_id": "pages", "name": "已收录文档", "kind": "table"}],
    }
    marker = {
        "schema": SCHEMA,
        "book": book_url,
        "book_id": next(iter(book_ids)),
        "toc_entries": len(nodes),
        "captured": len(plans),
        "redirect_source": redirect_source,
    }
    book = save(
        "book",
        "语雀 · " + book_url.rsplit("/", 1)[-1],
        source,
        {"yuque_book": marker, "archeaxis_collection": definition},
        [],
    )
    return {**book, **marker, "documents": docs, "toc_sha256": digest(toc_raw)}


def export_original(call, document, output):
    doc = call("GET", f"{DOCUMENTS}/{quote(document, safe='')}/versions/1")
    attrs = doc["editor_json"].get("attrs", {})
    if not any(attrs.get(k, {}).get("schema") == SCHEMA for k in ("yuque_book", "yuque_page")):
        raise ValueError("select an imported Yuque book or page")
    raw = original_bytes(call, doc["source_id"], doc["source_revision"])
    with output.open("xb") as stream:
        stream.write(raw)
    return {"document_id": document, "version": 1, "sha256": digest(raw), "bytes": len(raw)}


def export_page(call, document, version, output):
    if version < 1 or output.suffix.lower() != ".lake":
        raise ValueError("select a positive document version and a new .lake file")
    route = f"{DOCUMENTS}/{quote(document, safe='')}/versions/"
    first = call("GET", route + "1")
    if first["editor_json"].get("attrs", {}).get("yuque_page", {}).get("schema") != SCHEMA:
        raise ValueError("select a captured Yuque Lake page")
    selected = first if version == 1 else call("GET", route + str(version))
    original = original_bytes(call, first["source_id"], first["source_revision"])
    result, anchor = replace_saved_paragraph(original, first, selected)
    with output.open("xb") as stream:
        stream.write(result)
    return {"document_id": document, "version": version, "source_revision": first["source_revision"],
            "native_anchor": anchor, "sha256": digest(result), "bytes": len(result)}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    cmds = cli.add_subparsers(dest="action", required=True)
    load = cmds.add_parser("import")
    load.add_argument("--book-url", required=True)
    load.add_argument("--toc", required=True, type=Path)
    load.add_argument("--doc", required=True, action="append", type=Path)
    load.add_argument("--redirects", type=Path)
    out = cmds.add_parser("export")
    out.add_argument("--document", required=True)
    out.add_argument("--output", required=True, type=Path)
    page = cmds.add_parser("export-page")
    page.add_argument("--document", required=True)
    page.add_argument("--version", required=True, type=int)
    page.add_argument("--output", required=True, type=Path)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, path, body=None):
        code, value = core_client.call(args.core, method, path, token, body)
        if code not in (200, 201, 202):
            raise CoreError(method, path, code, value)
        return value

    try:
        if args.action == "import":
            result = import_book(call, args.book_url, args.toc, args.doc, args.redirects)
        elif args.action == "export-page":
            result = export_page(call, args.document, args.version, args.output)
        else:
            result = export_original(call, args.document, args.output)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
