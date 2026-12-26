"""Import a OneNote section and return its original file or saved readable text."""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import quote
from xml.etree.ElementTree import ParseError

from defusedxml import ElementTree
from defusedxml.common import DefusedXmlException

from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.onenote-section-text/v1"
MEDIA = "application/onenote; format=one"
PARSER = "org.apache.tika.parser.microsoft.onenote.OneNoteParser"
TIKA_VERSION = "Apache Tika 4.1.0"
SECTION_HEADER = bytes.fromhex("e4525c7b8cd8a74daeb15378d02996d3")
XHTML = "{http://www.w3.org/1999/xhtml}"
MAX_SOURCE = 16 * 1024 * 1024
MAX_XHTML = 2 * 1024 * 1024
MAX_PARAGRAPHS = 2000
TIKA_CONFIG = {
    "parsers": [{"one-note-parser": {}}],
    "text-recognizers": [],
    "parse-context": {
        "embedded-limits": {"maxDepth": 0},
        "output-limits": {"writeLimit": 100000, "throwOnWriteLimit": True},
    },
}
LOSSES = (
    "Paragraph positions refer to the extracted section stream. Native page boundaries and IDs are unavailable.",
    "Paragraphs are kept in parser order, including repetitions. The stream does not distinguish revisions.",
    "No ink, images, attachments, formatting, links, page layout, notebook hierarchy, sync or OneNote writeback.",
)


def read_one(path):
    if path.suffix.lower() != ".one":
        raise ValueError("select one native OneNote .one section")
    with path.open("rb") as stream:
        raw = stream.read(MAX_SOURCE + 1)
    if not raw.startswith(SECTION_HEADER) or len(raw) > MAX_SOURCE:
        raise ValueError("input is not a supported OneNote binary section of at most 16 MiB")
    return raw


def parse_xhtml(raw, expected_bytes, *, embedded_positions=None):
    if not 0 < len(raw) <= MAX_XHTML:
        raise ValueError("OneNote XHTML projection is empty or exceeds 2 MiB")
    root = ElementTree.fromstring(raw)
    if root.tag != XHTML + "html":
        raise ValueError("the converter did not return XHTML")
    meta = {}
    for result in root.findall(f"{XHTML}head/{XHTML}meta"):
        name, value = result.get("name", ""), result.get("content", "")
        meta.setdefault(name, []).append(value)
    if (meta.get("Content-Type") != [MEDIA] or PARSER not in meta.get("tk:parsed-by", [])
            or meta.get("Content-Length") != [str(expected_bytes)]
            or any("exception" in name.casefold() or "truncated" in name.casefold() for name in meta)):
        raise ValueError("Tika did not provide an intact native OneNote section projection")
    body = root.find(XHTML + "body")
    if body is None or (body.text or "").strip():
        raise ValueError("Tika OneNote output is not a supported section paragraph stream")
    paragraphs = []
    markers = []
    for element in body:
        if (element.tag == XHTML + "div" and element.attrib == {"class": "embedded"}
                and not len(element) and not (element.text or "").strip() and not (element.tail or "").strip()):
            markers.append(len(paragraphs))
            if len(markers) > MAX_PARAGRAPHS:
                raise ValueError("Tika OneNote section exceeds the embedded marker budget")
            continue
        if element.tag != XHTML + "p" or len(element) or (element.tail or "").strip():
            raise ValueError("Tika OneNote output contains content outside plain paragraphs")
        value = element.text or ""
        if value.strip():
            paragraphs.append(value)
    if not 1 <= len(paragraphs) <= MAX_PARAGRAPHS or sum(len(p.encode("utf-8")) for p in paragraphs) > 256 * 1024:
        raise ValueError("Tika OneNote section text is empty or exceeds the paragraph budget")
    native = {}
    for name in ("buildNumberCreated", "buildNumberLastWroteToFile", "nFileVersionGeneration"):
        value = meta.get("onenote:" + name, [])
        if len(value) == 1 and re.fullmatch(r"0x[0-9a-f]{1,16}", value[0], re.I):
            native[name] = value[0]
    if embedded_positions is not None:
        embedded_positions.extend(markers)
    return paragraphs, native


def tika_process(java, jar, tmp, args):
    environment = {key: val for key, val in os.environ.items() if key.upper() not in {
        "ARCHEAXIS_CORE_TOKEN", "JAVA_TOOL_OPTIONS", "JDK_JAVA_OPTIONS", "_JAVA_OPTIONS",
    }}
    command = [str(java), "-Xmx384m", "-Dfile.encoding=UTF-8", "-Djava.io.tmpdir=" + str(tmp),
               "-jar", str(jar), *args]
    run = subprocess.run(command, cwd=tmp, stdin=subprocess.DEVNULL, capture_output=True,
                         timeout=45, check=False, env=environment)
    if run.returncode != 0:
        message = next((line.strip() for line in run.stderr.decode("utf-8", "replace").splitlines()
                        if "Exception" in line or "ERROR" in line), f"exit {run.returncode}")
        raise ValueError("Tika OneNote reader failed: " + message[:320])
    return run.stdout


def convert_section(raw, java, jar, staging):
    java = java.resolve(strict=True)
    jar = jar.resolve(strict=True)
    if not java.is_file() or not jar.is_file():
        raise ValueError("select the Java executable and Apache Tika application JAR")
    parser_jar = jar.parent / "lib/tika-parser-microsoft-module-4.1.0.jar"
    if not parser_jar.is_file():
        raise ValueError("select the Tika 4.1.0 application distribution with its Microsoft parser module")
    with tempfile.TemporaryDirectory(prefix="aaos-onenote-", dir=staging) as folder:
        tmp = Path(folder)
        version = tika_process(java, jar, tmp, ["--version"]).decode("utf-8").strip()
        if version != TIKA_VERSION:
            raise ValueError("the OneNote section adapter requires Apache Tika 4.1.0")
        config = tmp / "section-reader.json"
        config.write_text(json.dumps(TIKA_CONFIG), encoding="utf-8")
        native_input = tmp / "section.one"
        native_input.write_bytes(raw)
        xhtml = tika_process(java, jar, tmp, [f"--config={config}", "--xml", str(native_input)])
    return xhtml, {"name": "apache-tika", "version": version, "parser": PARSER,
                   "java_sha256": digest(java.read_bytes()), "launcher_sha256": digest(jar.read_bytes()),
                   "microsoft_parser_sha256": digest(parser_jar.read_bytes())}


def store(call, name, raw):
    response = call("POST", "/api/v1/imports", core_client.import_request(name, raw))
    if response["sha256"] != digest(raw):
        raise ValueError("Core stored bytes that differ from the OneNote input")
    return {key: response[key] for key in ("source_id", "sha256")}


def import_section(call, path, java, jar, staging=None):
    raw = read_one(path)
    xhtml, engine = convert_section(raw, java, jar, staging)
    embedded_positions = []
    paragraphs, native = parse_xhtml(xhtml, len(raw), embedded_positions=embedded_positions)
    original = store(call, path.name, raw)
    projection = store(call, path.stem + ".tika.xhtml", xhtml)
    proof = {"schema": SCHEMA, "original": original, "tika_xhtml": projection,
             "engine": engine, "native_header_metadata": native,
             "position_scope": "EXTRACTED_SECTION_PARAGRAPH_ORDINAL", "losses": LOSSES}
    if embedded_positions:
        proof["embedded_placeholders"] = {
            "position_scope": "TIKA_XHTML_AFTER_READABLE_PARAGRAPH_ORDINAL",
            "positions": embedded_positions,
            "content_extracted": False,
        }
    content = [{"type": "paragraph", "attrs": {"block_id": f"onenote-paragraph-{ordinal}"},
                "content": [{"type": "text", "text": value}]}
               for ordinal, value in enumerate(paragraphs, 1)]
    link = {"id": "onenote-xhtml-proof", "kind": "related", "label": "OneNote section extraction XHTML",
            "target": {"kind": "source", **projection}}
    editor = {"type": "doc", "attrs": {"onenote_section": proof,
              "archeaxis_relations": {"schema": "archeaxis.relations/v1", "relations": [link]}}, "content": content}
    request = digest(json.dumps([path.name, original, projection, engine], sort_keys=True).encode("utf-8"))
    saved = call("POST", DOCUMENTS, {"title": path.stem, "create_request_id": "onenote-section-v1-" + request,
                 "source_id": original["source_id"], "source_revision": original["sha256"], "editor_json": editor})
    return {**proof, "document_id": saved["document_id"], "version": saved["version"],
            "paragraph_count": len(paragraphs)}


def export_section(call, document, version, kind, output):
    if version < 1 or (kind == "original" and version != 1):
        raise ValueError("select version 1 for the native OneNote section, or Markdown for a saved edit")
    route = DOCUMENTS + "/" + quote(document, safe="") + "/versions/"
    pinned = call("GET", route + "1")
    proof = pinned["editor_json"].get("attrs", {}).get("onenote_section", {})
    if proof.get("schema") != SCHEMA:
        raise ValueError("select a saved document imported from a native OneNote section")
    original = proof["original"]
    selected = pinned if version == 1 else call("GET", route + str(version))
    if (selected["source_id"], selected["source_revision"]) != (original["source_id"], original["sha256"]):
        raise ValueError("selected OneNote version does not match the imported section")
    if kind == "original":
        result = original_bytes(call, original["source_id"], original["sha256"])
        if not result.startswith(SECTION_HEADER) or len(result) > MAX_SOURCE:
            raise ValueError("saved original is not a supported OneNote section")
    else:
        result = (selected["text_projection"].rstrip("\n") + "\n").encode("utf-8")
    with output.open("xb") as stream:
        try:
            stream.write(result)
        except BaseException:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    return {"schema": SCHEMA, "document_id": document, "version": version, "format": kind,
            "source_revision": original["sha256"], "sha256": digest(result)}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    command = actions.add_parser("import")
    command.add_argument("section", type=Path)
    command.add_argument("--java", required=True, type=Path)
    command.add_argument("--tika-jar", required=True, type=Path)
    command.add_argument("--staging-dir", type=Path, help="existing directory for temporary local conversion")
    exporter = actions.add_parser("export")
    exporter.add_argument("--document", required=True)
    exporter.add_argument("--version", type=int, default=1)
    exporter.add_argument("--format", choices=("original", "markdown"), default="original")
    exporter.add_argument("--output", type=Path, required=True)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        status, value = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, value)
        return value

    try:
        if args.action == "import":
            result = import_section(call, args.section, args.java, args.tika_jar, args.staging_dir)
        else:
            result = export_section(call, args.document, args.version, args.format, args.output)
    except (OSError, ValueError, KeyError, TypeError, CoreError, ParseError, DefusedXmlException,
            subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
