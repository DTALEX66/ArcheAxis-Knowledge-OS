"""Import FastGPT typed dataset CSVs and return selected custom index or metadata changes."""

import argparse
import json
import math
import sys
from pathlib import Path
from urllib.parse import quote

from scripts.ingest.notion_exchange import csv_bytes, paragraph, read_table, store_source
from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.fastgpt-dataset-csv/v1"
MAX_BYTES = 512 * 1024


def metadata_object(cell):
    if not cell.strip():
        return None

    def fields(pairs):
        result = dict(pairs)
        if len(result) != len(pairs) or "__proto__" in result:
            raise ValueError("FastGPT metadata needs unambiguous JSON object keys")
        return result

    def integer(value):
        number = int(value)
        if abs(number) > 2**53 - 1:
            raise ValueError("FastGPT metadata integer exceeds the exact JavaScript range")
        return number

    def decimal(value):
        number = float(value)
        if not math.isfinite(number):
            raise ValueError("FastGPT metadata needs finite numbers")
        return number

    obj = json.loads(cell, object_pairs_hook=fields, parse_int=integer, parse_float=decimal, parse_constant=decimal)
    if not isinstance(obj, dict):
        raise ValueError("FastGPT metadata must be a JSON object")
    return obj


def parse(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError("FastGPT CSV exceeds 512 KiB")
    headers, rows = read_table(raw)
    roles = [h.strip().lower() for h in headers]
    if (not rows or roles.count("q") != 1 or roles.count("a") != 1 or roles.count("metadata") > 1
            or set(roles) - {"q", "a", "index", "indexes", "metadata"}):
        raise ValueError("select a populated FastGPT q/a/index/metadata template CSV")
    indexes = [i for i, role in enumerate(roles) if role in ("index", "indexes")]
    if "metadata" not in roles and len(indexes) == 1 and indexes[0] != len(roles) - 1:
        raise ValueError("a lone legacy index without metadata must be the final column")
    data = []
    for row in rows:
        question, answer = row[roles.index("q")], row[roles.index("a")]
        if not question and not answer:
            raise ValueError("a FastGPT entry needs content in q or a")
        info = metadata_object(row[roles.index("metadata")]) if "metadata" in roles else None
        data.append({"q": question, "a": answer, "indexes": [row[i].strip() for i in indexes if row[i].strip()], "metadata": info})
    return headers, roles, rows, data


def row_editor(data):
    return {"type": "doc", "attrs": {"fastgpt_dataset_rows": SCHEMA}, "content": [
        paragraph(f"chunk-{i}", "\n".join(v for v in (row["q"], row["a"]) if v)) for i, row in enumerate(data, 1)]}


def collection_editor(headers, rows, ref):
    properties = [{"property_id": f"column-{i}", "name": header, "kind": "text"} for i, header in enumerate(headers)]
    records = [{"record_id": f"chunk-{i}", "reference": {**ref, "block_id": f"chunk-{i}"},
                "values": {p["property_id"]: cell for p, cell in zip(properties, row)}} for i, row in enumerate(rows, 1)]
    definition = {"schema": "archeaxis.collection/v1", "properties": properties, "records": records,
                  "views": [{"view_id": "entries", "name": "FastGPT 知识条目", "kind": "table"}]}
    return {"type": "doc", "attrs": {"fastgpt_dataset": {"schema": SCHEMA, "rows": ref}, "archeaxis_collection": definition},
            "content": [paragraph("summary", f"FastGPT · {len(rows)} 条知识") ]}


def import_dataset(call, path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    headers, _, rows, data = parse(raw)
    source = store_source(call, path.name, raw)

    def save(role, title, editor):
        saved = call("POST", DOCUMENTS, {"create_request_id": f"fastgpt-dataset-v1-{role}-{source['sha256']}",
                     "title": title, "source_id": source["source_id"], "source_revision": source["sha256"], "editor_json": editor})
        return {"kind": "document", "document_id": saved["document_id"], "version": saved["version"]}

    ref = save("rows", "FastGPT · 知识内容", row_editor(data))
    saved = save("dataset", "FastGPT · 索引与元数据", collection_editor(headers, rows, ref))
    return {**saved, "source_id": source["source_id"], "source_revision": source["sha256"], "rows": ref, "entries": len(rows)}


def selected_dataset(call, doc_id, version):
    if type(version) is not int or version < 1:
        raise ValueError("select a positive dataset version")
    def read(key, v):
        return call("GET", f"{DOCUMENTS}/{quote(key, safe='')}/versions/{v}")

    original = read(doc_id, 1)
    base = original["editor_json"]
    marker = base.get("attrs", {}).get("fastgpt_dataset", {})
    if marker.get("schema") != SCHEMA:
        raise ValueError("select an imported FastGPT dataset collection")
    raw = original_bytes(call, original["source_id"], original["source_revision"])
    headers, roles, source_rows, data = parse(raw)
    ref = marker["rows"]
    body = read(ref["document_id"], 1)
    if (ref != {"kind": "document", "document_id": body["document_id"], "version": 1}
            or body["source_id"] != original["source_id"] or body["source_revision"] != digest(raw)
            or body["editor_json"] != row_editor(data) or base != collection_editor(headers, source_rows, ref)):
        raise ValueError("the pinned FastGPT collection differs from its original CSV")
    selected = original if version == 1 else read(doc_id, version)
    if (selected["version"] != version or any(selected[k] != original[k] for k in ("document_id", "title", "source_id", "source_revision"))):
        raise ValueError("the selected version changed its FastGPT dataset identity")
    definition = selected["editor_json"]["attrs"]["archeaxis_collection"]
    initial = base["attrs"]["archeaxis_collection"]
    returned = csv_bytes(raw, initial, definition)
    _, _, selected_rows, selected_data = parse(returned)
    if selected["editor_json"] != collection_editor(headers, selected_rows, ref):
        raise ValueError("preserve the original FastGPT columns, row identities and reading fields")
    if any(old[role] != new[role] for old, new in zip(data, selected_data) for role in ("q", "a")):
        raise ValueError("only FastGPT custom indexes and metadata can change in this profile")
    return selected, selected_data, returned


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("csv", type=Path)
    lookup = actions.add_parser("lookup", help="resolve an exact native custom index")
    lookup.add_argument("--index", required=True)
    out = actions.add_parser("export", help="return CSV at the selected dataset version")
    out.add_argument("--output", type=Path, required=True)
    for command in (lookup, out):
        command.add_argument("--document", required=True)
        command.add_argument("--version", type=int, default=1)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        code, value = core_client.call(args.core, method, route, token, body)
        if code not in (200, 201, 202):
            raise CoreError(method, route, code, value)
        return value

    try:
        if args.action == "import":
            result = import_dataset(call, args.csv)
        else:
            doc, data, raw = selected_dataset(call, args.document, args.version)
            if args.action == "lookup":
                records = doc["editor_json"]["attrs"]["archeaxis_collection"]["records"]
                result = {"version": doc["version"], "matches": [{**item, "reference": record["reference"]}
                         for item, record in zip(data, records) if args.index in item["indexes"]]}
            else:
                with args.output.open("xb") as out_file:
                    out_file.write(raw)
                result = {"version": doc["version"], "source_revision": doc["source_revision"], "sha256": digest(raw)}
    except (OSError, ValueError, KeyError, TypeError, RecursionError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
