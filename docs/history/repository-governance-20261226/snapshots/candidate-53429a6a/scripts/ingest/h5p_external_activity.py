"""Save and resume a local, external H5P.MultiChoice observation through Core.

Run python -m scripts.ingest.h5p_external_activity --help. The selected capture
and original question parameters must already be imported Core sources. The
knowledge version must have a source anchor on those exact parameter bytes.
The caller supplies the source package digest and subcontent ID from its local
activity. This adapter verifies the parameter and capture bytes against Core.
The package digest and subcontent ID are compared with the caller's selected
identity; verifying the original package is the caller's responsibility.
The capture is an external report, not a verified xAPI statement.

Each attempt names one immutable capture. The capture fields are
official_source_archive_sha256, fixed_extracted_params_sha256,
original_subcontent_id, external_draft_state (answers), and events (one object,
at most one answered choice). Each projected event has verb, object_id,
interaction_type, and result. Keep actor and account details out of this
selected input. Save stores only a local observation and its source references.
Read supplies the contentUserData option for h5p-standalone 3.8.2. Resume
checks the selected local Course Presentation package and MultiChoice 1.9
question against that same observation before returning player options.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import math
from pathlib import Path
import re
import sys
from urllib.parse import quote, urlsplit
from zipfile import BadZipFile, ZipFile

from shared import core_client

RECORDS = "/api/v2/teaching/records"
SCHEMA = "archeaxis.h5p-external-multichoice/v1"
ANSWERED = "http://adlnet.gov/expapi/verbs/answered"
CONTENT_JSON = "content/content.json"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def fixed_material(knowledge, package_sha256, params_sha256, subcontent):
    if not re.fullmatch(r"[a-zA-Z0-9_.:-]{1,256}", knowledge):
        raise ValueError("invalid knowledge version")
    if not all(re.fullmatch(r"[a-f0-9]{64}", value) for value in (package_sha256, params_sha256)):
        raise ValueError("expected a lowercase SHA-256 for both package and parameters")
    if not re.fullmatch(r"[a-zA-Z0-9_.:-]{1,128}", subcontent):
        raise ValueError("invalid H5P subcontent identifier")
    return {"knowledge_id": knowledge, "package_sha256": package_sha256,
            "params_sha256": params_sha256, "subcontent_id": subcontent}


def source_json(call, source, sha):
    if not isinstance(sha, str) or not re.fullmatch("[a-f0-9]{64}", sha):
        raise ValueError("invalid source digest")
    original = call("GET", f"/api/v1/sources/{quote(source, safe='')}/original")
    if original["source_id"] != source or original["sha256"] != sha:
        raise ValueError("Core source identity differs from the selected revision")
    encoded = original["content_base64"]
    if len(encoded) > 2_000_000:
        raise ValueError("external choice capture or parameters exceed size limit")
    data = base64.b64decode(encoded, validate=True)
    if digest(data) != sha:
        raise ValueError("Core source bytes differ from the selected digest")
    value = json.loads(data)
    if not isinstance(value, dict):
        raise ValueError("expected JSON object in selected source")
    return value


def project_answer(event, option_count):
    result = event.get("result")
    if event.get("interaction_type") != "choice" or not isinstance(result, dict):
        raise ValueError("invalid external answered choice")
    response = result.get("response")
    if not isinstance(response, str) or not re.fullmatch(r"[0-9]{1,3}(?:\[,\][0-9]{1,3})*", response):
        raise ValueError("invalid xAPI choice response")
    ids = [int(i) for i in response.split("[,]")]
    if len(set(ids)) != len(ids) or any(i >= option_count for i in ids):
        raise ValueError("xAPI response references an invalid choice")
    fields = {"response": response}
    for key in ("completion", "success"):
        if key in result:
            if type(result[key]) is not bool:
                raise ValueError("invalid external result flag")
            fields[key] = result[key]
    if "score" in result:
        score = result["score"]
        if (not isinstance(score, dict) or not score.keys() <= {"min", "max", "raw", "scaled"}
                or any(type(v) not in (int, float) or not math.isfinite(v) for v in score.values())):
            raise ValueError("invalid external score")
        fields["score"] = score
    if "duration" in result:
        duration = result["duration"]
        if not isinstance(duration, str) or not re.fullmatch(r"P[0-9YMDTHS.W]{1,60}", duration):
            raise ValueError("invalid external result duration")
        fields["duration"] = duration
    return {"verb": ANSWERED, "interaction_type": "choice", "result": fields}


def project(capture, material, params):
    if (capture.get("fixed_extracted_params_sha256") != material["params_sha256"]
            or capture.get("official_source_archive_sha256") != material["package_sha256"]
            or capture.get("original_subcontent_id") != material["subcontent_id"]):
        raise ValueError("external capture material differs from selected activity")
    options = params.get("answers")
    if (not isinstance(options, list) or not 2 <= len(options) <= 256 or not isinstance(params.get("question"), str)
            or not all(isinstance(o, dict) and isinstance(o.get("text"), str) for o in options)):
        raise ValueError("expected H5P.MultiChoice parameters")
    draft = capture.get("external_draft_state")
    choices = draft.get("answers") if isinstance(draft, dict) else None
    if (not isinstance(choices, list) or any(type(i) is not int or not 0 <= i < len(options) for i in choices)
            or len(set(choices)) != len(choices)):
        raise ValueError("invalid external choice draft")
    events = capture.get("events")
    if not isinstance(events, list) or len(events) > 512 or not all(isinstance(e, dict) for e in events):
        raise ValueError("expected one external activity event sequence")
    if events:
        object_id = events[0].get("object_id")
        if not isinstance(object_id, str) or not object_id or any(e.get("object_id") != object_id for e in events):
            raise ValueError("ambiguous external activity event sequence")
    answered = [e for e in events if e.get("verb") == ANSWERED]
    if len(answered) > 1:
        raise ValueError("select a single external submission")
    projected = project_answer(answered[0], len(options)) if answered else None
    return {"external_draft_state": {"answers": choices}, "external_answered": projected}


def observation(call, material, capture_source, capture_sha256, *, package_params=None):
    knowledge = material["knowledge_id"]
    item = call("GET", f"/api/v1/knowledge-items/{quote(knowledge, safe='')}/v3")
    if item["knowledge_id"] != knowledge or not item.get("anchor_id") or not item.get("source_id"):
        raise ValueError("knowledge version requires an exact source anchor")
    params = source_json(call, item["source_id"], material["params_sha256"])
    if package_params is not None and encode(package_params) != encode(params):
        raise ValueError("selected H5P package question differs from retained parameters")
    capture = source_json(call, capture_source, capture_sha256)
    return {"schema": SCHEMA, "material": material, "params_source": item["source_id"],
            "capture_source": capture_source, "capture_sha256": capture_sha256,
            **project(capture, material, params)}


def record_id(material, attempt):
    if not re.fullmatch("[a-zA-Z0-9_.:-]{1,128}", attempt):
        raise ValueError("expected a stable external attempt identifier")
    return "h5p-" + digest(encode([material, attempt]).encode())


def save(call, material, attempt, capture_source, capture_sha256):
    rid = record_id(material, attempt)
    payload = observation(call, material, capture_source, capture_sha256)
    knowledge = material["knowledge_id"]
    receipt = call("POST", RECORDS, {"schema": "archeaxis.teaching-record/v2", "record_id": rid,
        "kind": "observation", "knowledge_id": knowledge, "knowledge_version": knowledge,
        "purpose": "external H5P.MultiChoice activity observation", "scope": "personal", "privacy": "local_only",
        "content": encode(payload), "assisted": True, "producer_kind": "external_material"})
    return {"record_id": rid, "duplicate": receipt["duplicate"], "scoring_status": receipt["item"]["scoring_status"]}


def same_observation(left, expected, *, score=False):
    # Capture scores are finite numbers. JSON producers may serialize the same
    # number as 1 or 1.0; Python booleans must never compare as scores or choices.
    if score and type(expected) in (int, float):
        return type(left) in (int, float) and left == expected
    if type(left) is not type(expected):
        return False
    if isinstance(expected, dict):
        return left.keys() == expected.keys() and all(
            same_observation(left[key], value, score=score or key == "score")
            for key, value in expected.items()
        )
    if isinstance(expected, list):
        return len(left) == len(expected) and all(
            same_observation(item, value) for item, value in zip(left, expected, strict=True)
        )
    return left == expected


def read(call, material, attempt, *, package_params=None):
    rid = record_id(material, attempt)
    item = call("GET", RECORDS + "/" + rid)
    record = item["record"]
    if (item["withdrawn"] or item["scoring_status"] != "not_scored" or record["record_id"] != rid
            or record["kind"] != "observation" or record["privacy"] != "local_only"
            or record["producer_kind"] != "external_material" or record["scope"] != "personal"
            or record["knowledge_id"] != material["knowledge_id"] or record["knowledge_version"] != material["knowledge_id"]):
        raise ValueError("external observation unavailable for this material")
    payload = json.loads(record["content"])
    if not isinstance(payload, dict) or payload.get("material") != material or payload.get("schema") != SCHEMA:
        raise ValueError("external observation material changed")
    expected = observation(call, material, payload["capture_source"], payload["capture_sha256"],
                           package_params=package_params)
    if not same_observation(payload, expected):
        raise ValueError("external observation does not match retained sources")
    draft = expected["external_draft_state"]
    return {"record_id": rid, "material": material, "scoring_status": item["scoring_status"],
            "external_draft_state": draft, "external_answered": expected["external_answered"],
            "contentUserData": [{"state": encode(draft)}]}


def package_question(path, subcontent):
    with path.open("rb") as stream:
        package_sha = hashlib.file_digest(stream, "sha256").hexdigest()
        with ZipFile(stream) as archive:
            entries = [entry for entry in archive.infolist() if entry.filename == CONTENT_JSON]
            if len(entries) != 1 or entries[0].file_size > 2 * 1024 * 1024:
                raise ValueError("expected one bounded H5P content/content.json member")
            content = json.loads(archive.read(entries[0]))
    matches = []
    for slide in content["presentation"]["slides"]:
        for element in slide.get("elements", []):
            action = element.get("action")
            if isinstance(action, dict) and action.get("subContentId") == subcontent:
                matches.append(action)
    if (len(matches) != 1 or matches[0].get("library") != "H5P.MultiChoice 1.9"
            or not isinstance(matches[0].get("params"), dict)):
        raise ValueError("select one identified H5P.MultiChoice 1.9 question in a Course Presentation")
    return package_sha, matches[0]["params"]


def resume(call, path, knowledge, params_sha256, subcontent, attempt):
    package_sha, params = package_question(path, subcontent)
    material = fixed_material(knowledge, package_sha, params_sha256, subcontent)
    record = read(call, material, attempt, package_params=params)
    return {"record_id": record["record_id"], "material": record["material"],
            "scoring_status": record["scoring_status"],
            "player": {"name": "h5p-standalone", "version": "3.8.2",
                       "options": {"saveFreq": 100, "contentUserData": record["contentUserData"]}}}


def main(argv=None, *, session=None):
    parser = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(parser, session)
    commands = parser.add_subparsers(dest="action", required=True)
    for name in ("save", "read", "resume"):
        command = commands.add_parser(name)
        for key in ("knowledge", "params-sha256", "subcontent", "attempt"):
            command.add_argument("--" + key, required=True)
        if name == "resume":
            command.add_argument("--package", type=Path, required=True)
        else:
            command.add_argument("--package-sha256", required=True)
        if name == "save":
            command.add_argument("--capture-source", required=True)
            command.add_argument("--capture-sha256", required=True)
    args = parser.parse_args(argv)
    try:
        base = urlsplit(args.core or "")
        if (base.scheme != "http" or base.hostname not in ("127.0.0.1", "::1") or not base.port
                or base.username or base.password or base.path not in ("", "/") or base.query or base.fragment):
            raise ValueError("select a local Core launch session")
        def call(method, path, body=None):
            status, value = core_client.call(args.core, method, path, token, body)
            if status not in (200, 201):
                raise ValueError(f"Core request returned HTTP {status}")
            return value
        if args.action == "resume":
            result = resume(call, args.package, args.knowledge, args.params_sha256, args.subcontent, args.attempt)
        else:
            material = fixed_material(args.knowledge, args.package_sha256, args.params_sha256, args.subcontent)
            result = (save(call, material, args.attempt, args.capture_source, args.capture_sha256)
                      if args.action == "save" else read(call, material, args.attempt))
    except (ValueError, KeyError, TypeError, AttributeError, OSError, OverflowError, RecursionError, BadZipFile) as error:
        print(str(error) if isinstance(error, ValueError) else "invalid external activity or Core response", file=sys.stderr)
        return 1
    print(encode(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
