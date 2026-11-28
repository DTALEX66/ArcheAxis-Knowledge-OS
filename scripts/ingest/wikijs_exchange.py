"""Import locale-prefixed Wiki.js 3 Markdown storage and return original or edited files."""

from __future__ import annotations

import argparse
import json
import ntpath
import posixpath
import re
import stat
import sys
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
    return {"schema": SCHEMA, "manifest": manifest_ref, "index": index, "pages": pages, "files": len(members),
            "losses": LOSSES}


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


def export_tree(call, document, destination, page=None, version=None):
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
    if (page is None) != (version is None) or (version is not None and version < 2):
        raise ValueError("select a page and its saved version of 2 or later for edited return")
    changed = None
    if page is not None:
        member, revised = edited_member(call, index, manifest, files, page, version)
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
    export.add_argument("--version", type=int, help="saved page version, used with --page-document")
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
                  else export_tree(call, args.document, args.output, args.page_document, args.version))
    except (OSError, ValueError, TypeError, KeyError, yaml.YAMLError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
