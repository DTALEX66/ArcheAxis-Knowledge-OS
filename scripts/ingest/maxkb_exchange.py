"""Read a MaxKB simplified-Chinese QA CSV and return its original or selected answer edits."""

import argparse
import codecs
import csv
import io
import json
import sys
from pathlib import Path
from urllib.parse import quote

from scripts.ingest.notion_exchange import paragraph, read_table, store_source
from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.maxkb-qa-csv/v1"
MAX_BYTES = 512 * 1024


def parse(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError("MaxKB QA CSV exceeds 512 KiB")
    headers, rows = read_table(raw)
    columns = {}
    for field, prefix in (("title", "分段标题"), ("answer", "分段内容"), ("questions", "问题")):
        matching = [i for i, name in enumerate(headers) if name.startswith(prefix)]
        if len(matching) != 1:
            raise ValueError("select a simplified-Chinese MaxKB QA CSV with three distinct native columns")
        columns[field] = matching[0]
    if len(headers) != 3 or not rows:
        raise ValueError("select three native QA columns and at least one paragraph")
    blocks, questions = [], []
    for number, row in enumerate(rows, 1):
        title, answer = row[columns["title"]], row[columns["answer"]]
        aliases = [q for q in row[columns["questions"]].replace("\r\n", "\n").replace("\r", "\n").split("\n") if q.strip()]
        if len(title) > 255 or any(len(q) > 255 for q in aliases) or not answer.strip():
            raise ValueError("MaxKB needs a nonempty answer and titles and questions within its 255-character limit")
        key = f"answer-{number}"
        block = paragraph(key, answer.replace("\r\n", "\n").replace("\r", "\n"))
        block["attrs"]["maxkb_title"] = title
        blocks.append(block)
        for i, question in enumerate(aliases, 1):
            questions.append({"record_id": f"question-{number}-{i}", "answer_block": key,
                              "values": {"section": title, "question": question}})
    if len(questions) > 500:
        raise ValueError("MaxKB question collection exceeds 500 records")
    return headers, rows, columns, blocks, questions


def import_qa(call, path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    _, _, _, blocks, questions = parse(raw)
    source = store_source(call, path.name, raw)

    def save(role, title, attrs, content):
        doc = call("POST", DOCUMENTS, {"create_request_id": f"maxkb-qa-v1-{role}-{source['sha256']}",
            "source_id": source["source_id"], "source_revision": source["sha256"], "title": title,
            "editor_json": {"type": "doc", "attrs": attrs, "content": content}})
        return {"kind": "document", "document_id": doc["document_id"], "version": doc["version"]}

    # Titles refer to the same fixed source regardless of the local filename chosen on reimport.
    answers = save("answers", "MaxKB 问答分段", {"maxkb_qa_answers": SCHEMA}, blocks)
    records = [{"record_id": q["record_id"], "values": q["values"],
                "reference": {**answers, "block_id": q["answer_block"]}} for q in questions]
    collection = {"schema": "archeaxis.collection/v1", "properties": [
        {"property_id": "section", "name": "分段标题", "kind": "text"},
        {"property_id": "question", "name": "问题", "kind": "text"}], "records": records,
        "views": [{"view_id": "questions", "name": "问题与分段", "kind": "table"}]}
    saved = save("questions", "MaxKB 问题与分段", {"maxkb_qa": {"schema": SCHEMA, "answers": answers},
                 "archeaxis_collection": collection}, [paragraph("summary", f"{len(blocks)} 个分段，{len(records)} 个问题")])
    return {**saved, "answers": answers, "source_revision": source["sha256"], "paragraphs": len(blocks), "questions": len(records)}


def export_qa(call, document, destination, version=None):
    def read(doc_id, v):
        return call("GET", f"{DOCUMENTS}/{quote(doc_id, safe='')}/versions/{v}")

    collection = read(document, 1)
    marker = collection["editor_json"].get("attrs", {}).get("maxkb_qa", {})
    if marker.get("schema") != SCHEMA:
        raise ValueError("select the imported MaxKB QA collection")
    raw = original_bytes(call, collection["source_id"], collection["source_revision"])
    if version is not None:
        if type(version) is not int or version < 1:
            raise ValueError("select a positive answer document version")
        headers, rows, columns, expected, _ = parse(raw)
        ref = marker["answers"]
        base = read(ref["document_id"], 1)
        initial = {"type": "doc", "attrs": {"maxkb_qa_answers": SCHEMA}, "content": expected}
        if (ref != {"kind": "document", "document_id": base["document_id"], "version": 1}
                or base["source_id"] != collection["source_id"] or base["source_revision"] != digest(raw)
                or base["editor_json"] != initial):
            raise ValueError("the pinned original answer document does not match the MaxKB CSV")
        pinned = base if version == 1 else read(ref["document_id"], version)
        editor = pinned["editor_json"]
        if (pinned["source_id"] != collection["source_id"] or pinned["source_revision"] != digest(raw)
                or pinned["document_id"] != ref["document_id"] or pinned["version"] != version
                or pinned["title"] != base["title"] or {**editor, "content": expected} != initial
                or len(editor["content"]) != len(expected)):
            raise ValueError("selected version differs from its imported MaxKB answer identity")
        if editor["content"] != expected:
            for row, block, original in zip(rows, editor["content"], expected):
                content = block.get("content", [])
                if len(content) != 1 or set(content[0]) != {"type", "text"} or content[0]["type"] != "text":
                    raise ValueError("MaxKB CSV supports a single plain text answer per paragraph")
                value = content[0]["text"]
                if not isinstance(value, str) or not value.strip() or block != {**original, "content": [{"type": "text", "text": value}]}:
                    raise ValueError("keep the original MaxKB answer block IDs, order and text type")
                if block != original:
                    row[columns["answer"]] = value
            output = io.StringIO(newline="")
            csv.writer(output).writerows([headers, *rows])
            raw = output.getvalue().encode("utf-8-sig" if raw.startswith(codecs.BOM_UTF8) else "utf-8")
            parse(raw)  # Enforce the same limits before publishing any edited bytes.
    with destination.open("xb") as stream:
        stream.write(raw)
    return {"source_revision": collection["source_revision"], "sha256": digest(raw), "bytes": len(raw),
            "answer_version": version}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("csv", type=Path)
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True)
    outgoing.add_argument("--answer-version", type=int)
    outgoing.add_argument("--output", type=Path, required=True)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        code, response = core_client.call(args.core, method, route, token, body)
        if code not in (200, 201, 202):
            raise CoreError(method, route, code, response)
        return response

    try:
        receipt = import_qa(call, args.csv) if args.action == "import" else export_qa(call, args.document, args.output, args.answer_version)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(json.dumps(receipt, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
