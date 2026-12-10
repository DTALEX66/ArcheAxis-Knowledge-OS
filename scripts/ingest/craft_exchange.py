"""Return a saved scalar collection as a UTF-8 table for Craft's CSV workflow."""

from __future__ import annotations

import argparse
import csv
import io
import json
import sys
from pathlib import Path
from urllib.parse import quote

from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, digest
from shared import core_client

SCHEMA = "archeaxis.craft-collection-csv/v1"
SCALAR_KINDS = frozenset({"date", "number", "text"})


def collection_csv(collection):
    properties = collection["properties"]
    titles = [prop for prop in properties if prop["property_id"] == "title" and prop["kind"] == "text"]
    if len(titles) != 1 or any(prop["kind"] not in SCALAR_KINDS for prop in properties):
        raise ValueError("Craft CSV requires a text title and saved text, number or date properties")
    columns = titles + [prop for prop in properties if prop["property_id"] != "title"]
    names = ["Title", *[prop["name"] for prop in columns[1:]]]
    if len({name.casefold() for name in names}) != len(names):
        raise ValueError("Craft CSV requires distinct column names")
    out = io.StringIO(newline="")
    writer = csv.writer(out)
    writer.writerow(names)
    for record in collection["records"]:
        values = record["values"]
        writer.writerow([values.get(prop["property_id"]) for prop in columns])
    return out.getvalue().encode("utf-8"), names


def export_collection(call, document, version, output):
    if version < 1:
        raise ValueError("select a positive saved collection version")
    snapshot = call("GET", DOCUMENTS + "/" + quote(document, safe="") + "/versions/" + str(version))
    collection = snapshot["editor_json"].get("attrs", {}).get("archeaxis_collection", {})
    if collection.get("schema") != "archeaxis.collection/v1":
        raise ValueError("select a saved collection document")
    data, columns = collection_csv(collection)
    with output.open("xb") as stream:
        try:
            stream.write(data)
        except BaseException:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    return {"schema": SCHEMA, "document_id": document, "version": version, "sha256": digest(data),
            "content_sha256": snapshot["content_sha256"], "records": len(collection["records"]),
            "columns": columns, "scope": "Saved scalar values. Views, media and row references stay in the Core document."}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    export = actions.add_parser("export")
    export.add_argument("--document", required=True)
    export.add_argument("--version", type=int, default=1)
    export.add_argument("--output", type=Path, required=True)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        status, value = core_client.call(args.core, method, route, token, body)
        if status != 200:
            raise CoreError(method, route, status, value)
        return value

    try:
        result = export_collection(call, args.document, args.version, args.output)
    except (OSError, TypeError, ValueError, KeyError, CoreError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
