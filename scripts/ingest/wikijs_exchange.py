"""Import locale-prefixed Wiki.js 3 Markdown storage and return original or edited files."""

from __future__ import annotations

import argparse
import json
import ntpath
import posixpath
import re
import stat
import sys
from copy import deepcopy
from pathlib import Path, PurePosixPath, PureWindowsPath
from urllib.parse import quote, unquote, urlsplit

import yaml
from markdown_it import MarkdownIt

from scripts.ingest.obsidian_vault import (
    DOCUMENTS,
    CoreError,
    digest,
    markdown_bytes,
    original_bytes,
)
from shared import core_client

SCHEMA = "archeaxis.wikijs-3-markdown-storage/v1"
GALLERY_SCHEMA = "archeaxis.wikijs-3-gallery/v1"
GALLERY_OPEN = re.compile(r' {0,3}::block-gallery(?:\{([^{}\r\n]*)\})?[ \t]*')
GALLERY_ATTR = re.compile(r'([A-Za-z][A-Za-z0-9]*)="([^"\\<>\r\n]*)"')
GALLERY_IMAGE = re.compile(r'[ \t]*!\[([^\]\\\r\n]*)\]\(([^()\s<>]+)\)[ \t]*')
GALLERY_BARE = re.compile(r'[ \t]*(/[^\s<>]+)[ \t]*')
MAX_FILES = 64
MAX_TOTAL = 8 * 1024 * 1024
MAX_FILE = 2 * 1024 * 1024
MAX_MARKDOWN = 256 * 1024
MAX_FIELDS = 16 * 1024
MAX_REFS = 64
LOCALE = re.compile(r"[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?")
SIZED_IMAGE = re.compile(r"(!\[[^\]\r\n]*\]\(<?[^\s)]+>?)[ \t]+=\d{0,5}x\d{0,5}(?=\))")
MARKDOWN = MarkdownIt("commonmark", {"html": False}).enable("table")
is_reserved = getattr(ntpath, "isreserved", lambda part: PureWindowsPath(part).is_reserved())
LOSSES = (
    "Supports bounded, non-empty locale-prefixed files, Wiki.js 3 YAML Markdown pages and local file references.",
    "Locale and path are the storage identities; a matching ancestor page is a path-derived parent. Missing pages and assets stay unresolved.",
    "Native gallery blocks, database IDs, permissions, navigation configuration and live Wiki.js sync are outside this operation.",
    "Return preserves original files or one selected plain Markdown body. Paths, YAML fields and reference destinations stay fixed.",
)
PROPERTIES = (
    ("title", "Title", "text"),
    ("locale", "Locale", "text"),
    ("path", "Wiki.js page path", "text"),
    ("published", "Published", "boolean"),
    ("parent", "Parent by storage path", "relation"),
    ("links", "Internal page links", "relation"),
)


def encoded(data):
    return json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def validate_paths(names):
    spellings = {}
    files = set()
    for name in names:
        parts = name.split("/")
        if (len(parts) < 2 or len(parts) > 16 or len(name.encode()) > 256
                or not LOCALE.fullmatch(parts[0]) or any(
                    not part or part.startswith(".") or part.endswith((".", " ")) or is_reserved(part)
                    or re.search(r'[\x00-\x1f<>:"|?*\\]', part) for part in parts
                )):
            raise ValueError(f"invalid locale-prefixed Wiki.js storage path: {name!r}")
        if name in files:
            raise ValueError("duplicate Wiki.js storage member")
        files.add(name)
        for pos in range(1, len(parts) + 1):
            prefix = "/".join(parts[:pos])
            if spellings.setdefault(prefix.casefold(), prefix) != prefix:
                raise ValueError("ambiguous case in Wiki.js storage paths")
    if any(parent in files for name in files for parent in map(str, PurePosixPath(name).parents)):
        raise ValueError("a Wiki.js storage file is also used as a directory")
    if not 1 <= len(files) <= MAX_FILES:
        raise ValueError("select a Wiki.js storage tree with 1 to 64 files")


def file_mode(path):
    info = path.lstat()
    if (stat.S_ISLNK(info.st_mode)
            or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
        raise ValueError("select a Wiki.js storage tree without symlinks or reparse points")
    return info.st_mode


def read_tree(root):
    if not stat.S_ISDIR(file_mode(root)):
        raise ValueError("select a Wiki.js storage directory")
    members = {}
    queue = [root]
    total = 0
    folders = 0
    while queue:
        folder = queue.pop()
        for entry in folder.iterdir():
            if entry.name == ".git" and folder == root:
                continue
            mode = file_mode(entry)
            if stat.S_ISDIR(mode):
                folders += 1
                if folders > MAX_FILES * 4 or len(entry.relative_to(root).parts) > 15:
                    raise ValueError("Wiki.js storage tree exceeds the directory budget")
                queue.append(entry)
                continue
            if not stat.S_ISREG(mode) or len(members) == MAX_FILES:
                raise ValueError("Wiki.js storage requires regular files within the file count budget")
            with entry.open("rb") as stream:
                raw = stream.read(MAX_FILE + 1)
            total += len(raw)
            if not 0 < len(raw) <= MAX_FILE or total > MAX_TOTAL:
                raise ValueError("Wiki.js storage exceeds the byte budget or contains empty files")
            members[entry.relative_to(root).as_posix()] = raw
    validate_paths(members)
    return dict(sorted(members.items()))


def parse_page(raw):
    if len(raw) > MAX_MARKDOWN:
        raise ValueError("Wiki.js Markdown exceeds 256 KiB")
    opener, _, rest = raw.decode("utf-8-sig").partition("\n")
    end = re.search(r"(?m)^---\r?(?:\n|\Z)", rest)
    if opener.rstrip("\r") != "---" or not end or len(rest[:end.start()].encode()) > MAX_FIELDS:
        raise ValueError("Wiki.js Markdown requires bounded YAML front matter")
    header = rest[:end.start()]
    if any(isinstance(token, (yaml.tokens.AnchorToken, yaml.tokens.AliasToken, yaml.tokens.TagToken))
           for token in yaml.scan(header, Loader=yaml.BaseLoader)):
        raise ValueError("Wiki.js front matter requires literal fields")
    root = yaml.compose(header, Loader=yaml.BaseLoader)
    if not isinstance(root, yaml.MappingNode):
        raise ValueError("Wiki.js front matter must be a mapping")
    fields = {}
    for key, value in root.value:
        if not isinstance(key, yaml.ScalarNode) or not key.value or key.value in fields:
            raise ValueError("Wiki.js front matter has an invalid or duplicate key")
        if isinstance(value, yaml.ScalarNode):
            fields[key.value] = value.value
        elif isinstance(value, yaml.SequenceNode) and all(isinstance(item, yaml.ScalarNode) for item in value.value):
            fields[key.value] = [item.value for item in value.value]
        else:
            raise ValueError("Wiki.js front matter supports strings and lists of strings")
    if (not isinstance(fields.get("title"), str) or not fields["title"].strip()
            or len(fields["title"].encode()) > 300 or fields.get("editor") != "markdown"
            or fields.get("published") not in ("true", "false") or not isinstance(fields.get("tags"), list)):
        raise ValueError("expected Wiki.js 3 Markdown title, publication flag, tag list and editor")
    fields["published"] = fields["published"] == "true"
    return fields, rest[end.end():]


def references(body):
    # Wiki.js supports an optional size suffix after ordinary image paths.
    normalized = SIZED_IMAGE.sub(r"\1", body)
    for token in MARKDOWN.parse(normalized):
        for child in token.children or []:
            field = {"image": "src", "link_open": "href"}.get(child.type)
            target = child.attrGet(field) if field else None
            if target:
                yield child.type == "image", target


def target_member(path, target, members, locales):
    try:
        url = urlsplit(target)
        if url.scheme or url.netloc or not url.path:
            return None, None
        route = unquote(url.path, errors="strict")
    except (ValueError, UnicodeError):
        return None, "invalid_local_path"
    locale = path.split("/", 1)[0]
    if route.startswith("/"):
        first = route.strip("/").split("/", 1)[0]
        route = route.strip("/") or "home"
        candidate = route if first in locales else locale + "/" + route
        if candidate in locales:
            candidate = posixpath.join(candidate, "home")
    else:
        candidate = posixpath.normpath(posixpath.join(posixpath.dirname(path), route))
        if not candidate.startswith(locale + "/"):
            return None, "invalid_local_path"
    if "\\" in candidate or any(part in {"", ".", ".."} for part in candidate.split("/")):
        return None, "invalid_local_path"
    if candidate in members:
        return candidate, None
    if candidate + ".md" in members:
        return candidate + ".md", None
    return None, "not_in_selected_storage"


def inspect_tree(members):
    notes = {}
    locales = {path.split("/", 1)[0] for path in members}
    for path, raw in members.items():
        if not path.endswith(".md"):
            continue
        fields, body = parse_page(raw)
        locale, _, local = path.partition("/")
        route = local.removesuffix(".md")
        candidates = PurePosixPath(local).parents
        parent = next((candidate for prefix in candidates if str(prefix) != "."
                       and (candidate := f"{locale}/{prefix}.md") in members), None)
        edges = list(dict.fromkeys(references(body)))
        if len(edges) > MAX_REFS:
            raise ValueError("Wiki.js page exceeds the local link budget")
        assets, links, unresolved = [], [], []
        for image, target in edges:
            member, reason = target_member(path, target, members, locales)
            if member and member.endswith(".md") and not image:
                links.append(member)
            elif member and not member.endswith(".md"):
                assets.append((member, image))
            elif member or reason:
                unresolved.append({"target": target, "reason": reason or "not_an_asset"})
        notes[path] = {"locale": locale, "path": route, "parent": parent, "frontmatter": fields,
                       "body": body, "assets": list(dict.fromkeys(assets)),
                       "links": list(dict.fromkeys(links)), "unresolved": unresolved}
    if not notes:
        raise ValueError("select at least one Wiki.js 3 Markdown storage page")
    return notes


def store(call, name, raw):
    result = call("POST", "/api/v1/imports", core_client.import_request(name, raw))
    if result["sha256"] != digest(raw):
        raise ValueError("Wiki.js source SHA differs from input")
    return {key: result[key] for key in ("source_id", "sha256")}


def save(call, source, identity, member, title, attrs, blocks):
    result = call("POST", DOCUMENTS, {
        "create_request_id": "wikijs-storage-v1-" + digest(encoded([identity, member])),
        "title": title, "editor_json": {"type": "doc", "attrs": attrs, "content": blocks},
        "source_id": source["source_id"], "source_revision": source["sha256"],
    })
    return {key: result[key] for key in ("document_id", "version", "content_sha256")}


def gallery_items(body):
    ignored = {line for token in MARKDOWN.parse(body) if token.type in {"fence", "code_block", "blockquote_open"}
               and token.map for line in range(*token.map)}
    group = None
    offset = 0
    group_order = 0
    for number, raw in enumerate(body.splitlines(keepends=True)):
        line = raw.rstrip("\r\n")
        if number in ignored:
            group = None
        elif opening := GALLERY_OPEN.fullmatch(line):
            options = opening[1] or ""
            matches = list(GALLERY_ATTR.finditer(options))
            if GALLERY_ATTR.sub("", options).strip() or len({match[1] for match in matches}) != len(matches):
                group = None
            else:
                group_order += 1
                group = {"order": group_order, "options": dict(match.groups() for match in matches), "items": []}
        elif group is not None:
            image = GALLERY_IMAGE.fullmatch(line)
            bare = GALLERY_BARE.fullmatch(line)
            if line.strip() == "::":
                if group["items"]:
                    yield group
                group = None
            elif image or bare:
                match, slot = (image, 2) if image else (bare, 1)
                start, end = match.span(slot)
                group["items"].append({"target": match[slot], "label": image[1] if image else "",
                                      "start": offset + start, "end": offset + end})
            elif line.strip():
                group = None
        offset += len(raw)


def gallery_collection(notes, sources, page_refs):
    locales = {path.split("/", 1)[0] for path in sources}
    records = []
    for member, note in notes.items():
        for gallery in gallery_items(note["body"]):
            for position, item in enumerate(gallery["items"], 1):
                ident = "gallery-" + digest(encoded([member, gallery["order"], position]))[:32]
                target, reason = target_member(member, item["target"], sources, locales)
                if target and target.endswith(".md"):
                    target, reason = None, "not_an_asset"
                records.append({"record_id": ident, "reference": page_refs[member],
                                "values": {"gallery": gallery["order"], "position": position,
                                           "label": item["label"], "asset": [{"kind": "source", **sources[target]}] if target else []},
                                "source_payload": {"member": member, "native_target": item["target"], "target_member": target,
                                                   "options": gallery["options"], "unresolved_reason": reason}})
    if not 1 <= len(records) <= 128:
        return None
    properties = [{"property_id": key, "name": label, "kind": kind} for key, label, kind in (
        ("gallery", "Gallery order", "number"), ("position", "Image order", "number"),
        ("label", "Image description", "text"), ("asset", "Wiki.js gallery asset", "relation"),
    )]
    return {"schema": "archeaxis.collection/v1", "records": records, "properties": properties,
            "views": [{"view_id": "gallery", "name": "Wiki.js 3 galleries", "kind": "table"}]}


def import_tree(call, directory):
    members = read_tree(directory)
    notes = inspect_tree(members)
    sources = {member: store(call, PurePosixPath(member).name, raw) for member, raw in members.items()}
    manifest = {"schema": SCHEMA, "files": sources}
    manifest_ref = store(call, "wikijs-storage-manifest.json", encoded(manifest))
    identity = digest(encoded({member: ref["sha256"] for member, ref in sources.items()}))
    pages = {}
    for member, note in notes.items():
        attrs = {key: note[key] for key in ("locale", "path", "frontmatter", "unresolved")}
        relations = []
        for target, image in note["assets"]:
            relation = {"id": "wikijs-asset-" + digest(encoded([target, image]))[:24],
                        "kind": "related", "label": target, "target": {"kind": "source", **sources[target]}}
            if image:
                relation["presentation"] = "embed"
            relations.append(relation)
        attrs["member"] = member
        editor_attrs = {"wikijs_page": attrs, "archeaxis_markup": "markdown",
                        "archeaxis_relations": {"schema": "archeaxis.relations/v1", "relations": relations}}
        blocks = [{"type": "paragraph", "attrs": {"block_id": "wikijs-markdown"},
                   "content": [{"type": "text", "text": note["body"]}] if note["body"] else []}]
        pages[member] = save(call, sources[member], identity, member, note["frontmatter"]["title"], editor_attrs, blocks)

    def reference(member):
        return {"kind": "document", "version": 1, "document_id": pages[member]["document_id"]}

    records = []
    for member, note in notes.items():
        fields = note["frontmatter"]
        values = {"title": fields["title"], "locale": note["locale"], "path": note["path"],
                  "published": fields["published"], "links": [reference(target) for target in note["links"]],
                  "parent": [reference(note["parent"])] if note["parent"] else []}
        records.append({"record_id": "wikijs-" + digest(member.encode())[:24], "reference": reference(member),
                        "values": values, "source_payload": {"member": member, "tags": fields["tags"]}})
    collection = {"schema": "archeaxis.collection/v1", "records": records,
                  "properties": [{"property_id": key, "name": label, "kind": kind}
                                 for key, label, kind in PROPERTIES],
                  "views": [{"view_id": "all", "name": "Wiki.js storage pages", "kind": "table"}]}
    index = save(call, manifest_ref, identity, "", "Wiki.js 3 storage index", {
        "wikijs_storage": {"schema": SCHEMA, "manifest": manifest_ref}, "archeaxis_collection": collection,
    }, [])
    report = {"schema": SCHEMA, "manifest": manifest_ref, "index": index, "pages": pages, "files": len(members),
              "losses": LOSSES}
    gallery = gallery_collection(notes, sources, {member: reference(member) for member in notes})
    if gallery is not None:
        marker = {"schema": GALLERY_SCHEMA, "index": index, "manifest": manifest_ref}
        report["galleries"] = save(call, manifest_ref, identity, ["gallery"], "Wiki.js 3 galleries",
                                  {"wikijs_gallery": marker, "archeaxis_collection": gallery}, [])
        report["losses"] = LOSSES[:2] + (
            "Gallery asset order and native options are preserved for simple Markdown image or bare local-path rows.",
            "Unsupported markup is retained in original files. Database IDs, permissions and live sync are outside this operation.",
        ) + LOSSES[3:]
    return report


def page_body(editor):
    blocks = editor["content"]
    if len(blocks) != 1 or blocks[0]["attrs"]["block_id"] != "wikijs-markdown":
        raise ValueError("keep the original Wiki.js Markdown block")
    nodes = blocks[0].get("content") or []
    if not nodes:
        return ""
    if len(nodes) != 1 or not isinstance(nodes[0].get("text"), str) or nodes[0] != {
        "type": "text", "text": nodes[0]["text"],
    }:
        raise ValueError("Wiki.js return requires plain Markdown source text")
    return nodes[0]["text"]


def edited_member(call, index, manifest, files, document, version):
    records = index["editor_json"]["attrs"]["archeaxis_collection"]["records"]
    entries = [
        row["source_payload"]["member"] for row in records
        if row["reference"]["document_id"] == document and row["reference"]["version"] == 1
    ]
    if len(entries) != 1 or entries[0] not in files:
        raise ValueError("select a page from this Wiki.js storage index")
    member = entries[0]
    route = DOCUMENTS + "/" + quote(document, safe="") + "/versions/"
    baseline = call("GET", route + "1")
    selected = call("GET", route + str(version))
    original = manifest["files"][member]
    if any(
        page["source_id"] != original["source_id"] or page["source_revision"] != original["sha256"]
        or page["editor_json"]["attrs"]["wikijs_page"]["member"] != member
        for page in (baseline, selected)
    ):
        raise ValueError("Wiki.js page no longer refers to its original file")
    first, current = baseline["editor_json"], selected["editor_json"]
    raw = files[member]
    fields, body = parse_page(raw)
    if baseline["title"] != fields["title"] or selected["title"] != fields["title"] or page_body(first) != body:
        raise ValueError("Wiki.js return keeps the original title and source projection")
    revised = page_body(current)
    same_shape = {**current, "content": [{**current["content"][0], "content": first["content"][0]["content"]}]}
    if same_shape != first:
        raise ValueError("Wiki.js return preserves Markdown block metadata")
    if list(references(body)) != list(references(revised)):
        raise ValueError("Wiki.js return preserves original reference destinations")
    body_start = len(raw) - len(body.encode("utf-8"))
    result = raw[:body_start] + markdown_bytes(revised, raw[body_start:])
    new_fields, _ = parse_page(result)
    if new_fields != fields:
        raise ValueError("Wiki.js return preserves original front matter")
    return member, result


def edited_gallery_asset(call, index, manifest, files, document, version):
    index_attrs = index["editor_json"]["attrs"]
    refs = {row["source_payload"]["member"]: row["reference"]
            for row in index_attrs["archeaxis_collection"]["records"]}
    sources = manifest["files"]
    notes = inspect_tree(files)
    collection = gallery_collection(notes, sources, refs)
    if collection is None:
        raise ValueError("select a stored Wiki.js gallery collection")
    marker = {"schema": GALLERY_SCHEMA,
              "index": {key: index[key] for key in ("document_id", "version", "content_sha256")},
              "manifest": index_attrs["wikijs_storage"]["manifest"]}
    original = {"type": "doc", "attrs": {"wikijs_gallery": marker, "archeaxis_collection": collection}, "content": []}
    route = DOCUMENTS + "/" + quote(document, safe="") + "/versions/"
    initial = call("GET", route + "1")
    selected = call("GET", route + str(version))
    if initial["editor_json"] != original or any(
        result["document_id"] != document or result["version"] != expected_version
        or result["title"] != "Wiki.js 3 galleries" or result["source_id"] != marker["manifest"]["source_id"]
        or result["source_revision"] != marker["manifest"]["sha256"]
        for result, expected_version in ((initial, 1), (selected, version))
    ):
        raise ValueError("Wiki.js gallery must keep its original storage identity")
    current = selected["editor_json"]
    rows = current["attrs"]["archeaxis_collection"]["records"]
    if len(rows) != len(collection["records"]):
        raise ValueError("Wiki.js gallery return keeps all stored rows")
    changed = [i for i, (old, new) in enumerate(zip(collection["records"], rows)) if old != new]
    if not changed and current == original:
        return None, None, None
    if len(changed) != 1:
        raise ValueError("Wiki.js gallery return changes one asset relation")
    slot = changed[0]
    new_relation = rows[slot]["values"]["asset"]
    allowed = deepcopy(original)
    allowed["attrs"]["archeaxis_collection"]["records"][slot]["values"]["asset"] = new_relation
    if allowed != current:
        raise ValueError("Wiki.js gallery return keeps options, order and other fields")
    row = collection["records"][slot]
    payload = row["source_payload"]
    old_asset = payload["target_member"]
    png = b"\x89PNG\r\n\x1a\n"
    if not old_asset or not old_asset.endswith(".png") or not files[old_asset].startswith(png):
        raise ValueError("select a resolved source PNG in this Wiki.js gallery")
    candidates = [name for name, source in sources.items()
                  if name.endswith(".png") and files[name].startswith(png) and name != old_asset
                  and posixpath.dirname(name) == posixpath.dirname(old_asset)
                  and new_relation == [{"kind": "source", **source}]]
    if len(candidates) != 1:
        raise ValueError("select one uniquely resolved sibling PNG from the retained storage")
    new_asset = candidates[0]
    member = payload["member"]
    body = notes[member]["body"]
    gallery = next(group for group in gallery_items(body) if group["order"] == row["values"]["gallery"])
    item = gallery["items"][row["values"]["position"] - 1]
    url = urlsplit(item["target"])
    if url.query or url.fragment:
        raise ValueError("Wiki.js gallery PNG return requires a plain local path")
    prefix, separator, _ = item["target"].rpartition("/")
    revised_target = prefix + separator + quote(posixpath.basename(new_asset), safe="")
    if target_member(member, revised_target, files, {name.split("/", 1)[0] for name in files}) != (new_asset, None):
        raise ValueError("Wiki.js gallery replacement must resolve to its pinned PNG")
    raw = files[member]
    body_start = len(raw) - len(body.encode("utf8"))
    revised = raw[:body_start] + (body[:item["start"]] + revised_target + body[item["end"]:]).encode("utf8")
    if parse_page(revised)[0] != notes[member]["frontmatter"]:
        raise ValueError("Wiki.js gallery return preserves original front matter")
    return member, revised, {"record_id": row["record_id"], "old_asset": old_asset, "asset": new_asset}


def export_tree(call, document, destination, page=None, version=None, gallery=None):
    index = call("GET", DOCUMENTS + "/" + quote(document, safe="") + "/versions/1")
    marker = index["editor_json"].get("attrs", {}).get("wikijs_storage", {})
    if marker.get("schema") != SCHEMA or marker.get("manifest") != {
        "source_id": index["source_id"], "sha256": index["source_revision"],
    }:
        raise ValueError("select a Wiki.js storage index")
    manifest = json.loads(original_bytes(call, index["source_id"], index["source_revision"]))
    if manifest.get("schema") != SCHEMA or not isinstance(manifest.get("files"), dict):
        raise ValueError("invalid Wiki.js storage manifest")
    validate_paths(manifest["files"])
    files = {}
    total = 0
    for member, source in manifest["files"].items():
        raw = original_bytes(call, source["source_id"], source["sha256"])
        total += len(raw)
        if not 0 < len(raw) <= MAX_FILE or total > MAX_TOTAL:
            raise ValueError("Wiki.js storage manifest exceeds the file byte budget")
        files[member] = raw
    if page is not None and gallery is not None:
        raise ValueError("select one Wiki.js page or gallery collection")
    if ((page is None and gallery is None) != (version is None)) or (version is not None and version < 2):
        raise ValueError("select a page and its saved version of 2 or later for edited return")
    changed = None
    gallery_edit = None
    if page is not None:
        member, revised = edited_member(call, index, manifest, files, page, version)
    elif gallery is not None:
        member, revised, gallery_edit = edited_gallery_asset(call, index, manifest, files, gallery, version)
    else:
        member = None
    if member is not None:
        if total - len(files[member]) + len(revised) > MAX_TOTAL:
            raise ValueError("Wiki.js return exceeds the tree byte budget")
        if revised != files[member]:
            changed = member
            files[member] = revised
    created_dirs, created_files = [destination], []
    destination.mkdir()
    try:
        for name, raw in files.items():
            target = destination.joinpath(*name.split("/"))
            parent = destination
            for part in name.split("/")[:-1]:
                parent /= part
                if parent not in created_dirs:
                    parent.mkdir()
                    created_dirs.append(parent)
            with target.open("xb") as stream:
                created_files.append(target)
                stream.write(raw)
    except OSError:
        for target in reversed(created_files):
            target.unlink()
        for folder in reversed(created_dirs):
            folder.rmdir()
        raise
    report = {"schema": SCHEMA, "document_id": document,
              "files": {member: digest(raw) for member, raw in files.items()}, "losses": LOSSES}
    if page is not None:
        report.update(page_document_id=page, page_version=version, changed_member=changed)
    if gallery is not None:
        report.update(gallery_document_id=gallery, gallery_version=version, changed_member=changed,
                      gallery_asset=gallery_edit, losses=LOSSES[:2] + (
                          "A selected gallery version can change one stored sibling PNG reference. Other storage bytes are retained.",
                          "Database IDs, permissions and live Wiki.js sync are outside this operation.",
                      ))
    return report


def main(argv=None, *, session=None):
    parser = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(parser, session)
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("directory", type=Path)
    export = actions.add_parser("export")
    export.add_argument("--document", required=True, help="Wiki.js storage index document ID")
    export.add_argument("--output", required=True, type=Path, help="new directory")
    export.add_argument("--page-document", help="page document ID for an edited return")
    export.add_argument("--gallery-document", help="gallery collection document ID for a selected PNG return")
    export.add_argument("--version", type=int, help="saved page or gallery version")
    args = parser.parse_args(argv)
    if not args.core:
        parser.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        status, result = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, result)
        return result

    try:
        result = (import_tree(call, args.directory) if args.action == "import"
                  else export_tree(call, args.document, args.output, args.page_document, args.version, args.gallery_document))
    except (OSError, ValueError, TypeError, KeyError, yaml.YAMLError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
