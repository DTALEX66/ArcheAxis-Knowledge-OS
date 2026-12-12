"""Import a WeKnora FAQ JSON, look up an exact question, or return the original file."""

import argparse
import json
import sys
from pathlib import Path
from urllib.parse import quote

from scripts.ingest.notion_exchange import paragraph, store_source
from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.weknora-faq-json/v1"
MAX_BYTES = 512 * 1024
LIST_FIELDS = ("similar_questions", "negative_questions", "answers")
OPTIONS = ("tag_id", "tag_name", "is_enabled", "is_recommended", "answer_strategy")


def unique_fields(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("duplicate WeKnora JSON property")
    return obj


def project(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError("WeKnora FAQ JSON exceeds 512 KiB")
    entries = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_fields)
    if not isinstance(entries, list) or not 1 <= len(entries) <= 500:
        raise ValueError("select a WeKnora FAQ JSON array with 1 to 500 entries")
    content, index = [], []
    seen_ids = set()
    for number, entry in enumerate(entries, 1):
        if not isinstance(entry, dict) or set(entry) - {"id", "standard_question", *LIST_FIELDS, *OPTIONS}:
            raise ValueError("unrecognized fields in the WeKnora FAQ entry")
        # WeKnora 0.9.1 exports Chunk.SeqID as a Go int64. It identifies
        # an entry within this file, never an AAOS document or block.
        if "id" in entry:
            seq = entry["id"]
            if type(seq) is not int or not 0 < seq < 2**63 or seq in seen_ids:
                raise ValueError("expected a unique positive WeKnora entry ID in the int64 range")
            seen_ids.add(seq)
        question = entry.get("standard_question")
        if not isinstance(question, str) or not question.strip():
            raise ValueError("each WeKnora entry needs a standard question")
        for field in LIST_FIELDS:
            values = entry.get(field, [])
            if not isinstance(values, list) or any(not isinstance(val, str) or not val.strip() for val in values):
                raise ValueError(f"{field} must contain nonempty text strings")
        if not entry.get("answers"):
            raise ValueError("each WeKnora FAQ needs an answer")
        if (not isinstance(entry.get("tag_name", ""), str) or type(entry.get("tag_id", 0)) is not int
                or not all(isinstance(entry.get(k, True), bool) for k in ("is_enabled", "is_recommended"))
                or entry.get("answer_strategy", "random") not in ("all", "random")):
            raise ValueError("invalid WeKnora tag, state or answer strategy")
        prefix = f"faq-{number}"
        ids = [f"{prefix}-answer-{i}" for i in range(1, len(entry["answers"]) + 1)]
        group = {k: entry[k] for k in (*OPTIONS, "standard_question", "similar_questions", "negative_questions") if k in entry}
        if "id" in entry:
            # The editor crosses a JavaScript boundary. Preserve all 63 bits.
            group["source_entry_id"] = str(entry["id"])
        group["answer_blocks"] = ids
        index.append(group)
        content.append(paragraph(prefix + "-question", question))
        for field, label in (("similar_questions", "相似问法"), ("negative_questions", "反例问法")):
            for i, text_value in enumerate(entry.get(field, []), 1):
                content.append(paragraph(f"{prefix}-{field}-{i}", f"{label} · {text_value}"))
        content.extend(paragraph(key, answer) for key, answer in zip(ids, entry["answers"]))
    editor = {"type": "doc", "attrs": {"weknora_faq": {"schema": SCHEMA, "entries": index}}, "content": content}
    if len(content) > 1500 or len(json.dumps(editor, ensure_ascii=False).encode()) > 768 * 1024:
        raise ValueError("WeKnora FAQ exceeds the document projection limit")
    return editor


def import_faq(call, path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    editor = project(raw)
    source = store_source(call, path.name, raw)
    first = editor["attrs"]["weknora_faq"]["entries"][0]["standard_question"]
    doc = call("POST", DOCUMENTS, {"create_request_id": "weknora-faq-v1-" + source["sha256"],
               "title": "WeKnora FAQ · " + first[:120], "source_id": source["source_id"],
               "source_revision": source["sha256"], "editor_json": editor})
    return {"document_id": doc["document_id"], "version": doc["version"], "source_id": source["source_id"],
            "source_revision": source["sha256"], "entries": len(editor["attrs"]["weknora_faq"]["entries"])}


def imported_snapshot(call, document):
    doc = call("GET", f"{DOCUMENTS}/{quote(document, safe='')}/versions/1")
    marker = doc["editor_json"].get("attrs", {}).get("weknora_faq", {})
    if marker.get("schema") != SCHEMA:
        raise ValueError("select an imported WeKnora FAQ document")
    raw = original_bytes(call, doc["source_id"], doc["source_revision"])
    if project(raw) != doc["editor_json"]:
        raise ValueError("the pinned WeKnora reading document differs from the original JSON")
    return doc, raw


def lookup(doc, question):
    if not question.strip():
        raise ValueError("enter a WeKnora question or exact alias")
    editor = doc["editor_json"]
    blocks = {b["attrs"]["block_id"]: b["content"][0]["text"] for b in editor["content"]}
    matches = []
    for entry in editor["attrs"]["weknora_faq"]["entries"]:
        if not entry.get("is_enabled", True) or question in entry.get("negative_questions", []):
            continue
        if question != entry["standard_question"] and question not in entry.get("similar_questions", []):
            continue
        answers = [{"text": blocks[key], "reference": {"kind": "document", "document_id": doc["document_id"],
                    "version": doc["version"], "block_id": key}} for key in entry["answer_blocks"]]
        matches.append({"standard_question": entry["standard_question"], "answers": answers,
                        **{k: entry[k] for k in (*OPTIONS, "source_entry_id") if k in entry}})
    return {"mode": "exact_question_or_alias", "matches": matches}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("json", type=Path)
    find = actions.add_parser("lookup", help="return all candidate answers for an exact native question or alias")
    find.add_argument("--document", required=True)
    find.add_argument("--question", required=True)
    out = actions.add_parser("export", help="return the originally imported JSON bytes")
    out.add_argument("--document", required=True)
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
        if args.action == "import":
            result = import_faq(call, args.json)
        else:
            doc, raw = imported_snapshot(call, args.document)
            if args.action == "lookup":
                result = lookup(doc, args.question)
            else:
                with args.output.open("xb") as stream:
                    stream.write(raw)
                result = {"source_revision": digest(raw), "bytes": len(raw), "version": doc["version"]}
    except (OSError, ValueError, KeyError, TypeError, RecursionError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
