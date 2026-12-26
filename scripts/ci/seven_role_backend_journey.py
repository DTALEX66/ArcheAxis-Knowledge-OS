"""Seven-role backend journey against one real Rust Core release process.

Roles (from the AAOS owner requirements / H01-H07 validation matrix):

* student        - synthetic textbook claim -> anchored knowledge -> assessment ->
                   FSRS review, replay, conflict -> restart readback
* industry       - fixed synthetic SOP V1/V2 pinned document + anchored risk clause ->
                   stale write and unknown version refusal -> restart readback
* expert         - two rival synthetic evidence documents, review accept/reject, and
                   an adopted AI asset context packet whose grant is revoked
* scholar        - research document V1/V2, V1-pinned research knowledge, wrong
                   revision refused, V2 candidate kept separate
* scientist      - fixed synthetic CSV dataset, independent driver-side
                   recomputation, anchored observation (no Core simulation endpoint)
* engineer       - synthetic incident log -> anchored diagnosis -> controlled machine
                   answer, human correction, accept, retest, readback; spec V1/V2
* designer       - synthetic canvas source, source-bound canvas V1/V2 edits, export
                   round-trip, stale source revision refusal

Everything runs through real Core HTTP against one isolated workspace and synthetic
legal fixtures. The machine-answer worker is a deterministic local fixture, never a
model. No network, paid service, real data, real device, professional software or
Tauri host is used.

Reuse: the Core launcher is imported from ``real_core_grading_journey.py`` so this
script only adds the seven role paths and the restart probe set.

Usage (through the canonical environment router):

  <ci-python> -B scripts/runtime/dev.py --run-id <run> --preserve-run -- \
      <ci-python> -B scripts/ci/seven_role_backend_journey.py \
      --core-exe .project-local/build/cargo/release/archeaxis-api.exe \
      --workspace-dir .project-local/runs/<identity>/<run>/artifacts/workspace \
      --python <ci-python> \
      --receipt .project-local/runs/<identity>/<run>/artifacts/seven-role-receipt.json

Exit 0 only when every role leg and every restart probe succeeded. A failed leg
records the exact role/label/status in the receipt and exits 1; nothing is skipped
or softened to a pass.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import http.client
import json
import os
import platform
import re
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import real_core_grading_journey as grading  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
CoreFailure = grading.CoreFailure

BOUNDARY = (
    "Real Rust Core release process over real HTTP with synthetic fixtures. "
    "Machine answers and reviews are deterministic fixtures, not a real model or a "
    "real human. Not the Tauri host, not an installed package, not real user data, "
    "not Owner acceptance and not a claim that all seven professional workflows are "
    "product-complete."
)

MACHINE_WORKER = '''"""Deterministic synthetic machine-answer fixture for the seven-role journey.

Reads the frozen context file Core passes as argv[1]. It never calls a model.
"""
import json
import sys
from pathlib import Path

context = Path(sys.argv[1]).read_text(encoding="utf-8")
if "SYNTHETIC_SPEC_V2" in context:
    answer = "SYNTHETIC_ENGINEER_DIAGNOSIS_V2"
else:
    answer = "SYNTHETIC_ENGINEER_DIAGNOSIS_V1"
print(json.dumps({"answer": answer, "model": "synthetic/seven-role-fixture"}))
'''

STUDENT_TEXTBOOK = (
    "# Student synthetic textbook\n\n"
    "STUDENT_TEXTBOOK_CLAIM: cells are the basic unit of life.\n\n"
    "Practice item: Which structure is the basic unit of life?\n"
).encode("utf-8")

SOP_V1 = (
    "# Synthetic industry SOP V1\n\n"
    "SOP_V1_RISK_RULE: On a pressure alarm, isolate the line before resetting.\n\n"
    "Scope: north-bay synthetic unit.\n"
).encode("utf-8")

EXPERT_EVIDENCE_A = (
    "# Synthetic expert evidence A\n\n"
    "EXPERT_EVIDENCE_A: the synthetic sample contains 12 units.\n"
).encode("utf-8")

EXPERT_EVIDENCE_B = (
    "# Synthetic expert counterexample B\n\n"
    "EXPERT_COUNTEREXAMPLE_B: under the alternate count the synthetic sample contains 13 units.\n"
).encode("utf-8")

RESEARCH_CITED = (
    "# Synthetic research source C\n\n"
    "SCHOLAR_CITED_CLAIM: the synthetic intervention reduced the marker by 4 units.\n"
).encode("utf-8")

RESEARCH_UNRELATED = (
    "# Synthetic research source U\n\n"
    "SCHOLAR_UNRELATED_CLAIM: the synthetic control group stayed at baseline.\n"
).encode("utf-8")

SCIENTIST_DATASET = (
    "# Synthetic safe experiment dataset\n\n"
    "```csv\n"
    "sample_id,group,value\n"
    "S1,control,10\n"
    "S2,control,12\n"
    "S3,treatment,14\n"
    "S4,treatment,16\n"
    "```\n"
).encode("utf-8")

ENGINEER_LOG = (
    "# Synthetic incident log\n\n"
    "FAULT_CODE=SYNTHETIC-07\n"
    "SYMPTOM: the pump reports a synthetic pressure spike.\n"
    "RECOVERY_STEP_V1: retry the controller once.\n"
).encode("utf-8")

DESIGNER_CANVAS = {
    "plugin:root": {"opaque": [True, "synthetic"]},
    "nodes": [
        {"id": "first", "type": "text", "x": -10, "y": 15, "width": 200,
         "height": 100, "text": "Synthetic design headline", "plugin:node": {"preserve": True}},
        {"id": "second", "type": "text", "x": 300, "y": 0, "width": 200,
         "height": 100, "text": "Synthetic accessibility note"},
    ],
    "edges": [{"id": "edge", "fromNode": "first", "toNode": "second",
               "fromSide": "right", "toSide": "left", "plugin:edge": [1, 2]}],
}


class RoleCore(grading.Core):
    """The shared real-Core launcher plus a synthetic machine-answer route."""

    def __init__(self, exe: Path, workspace: Path, python: Path,
                 machine_worker: Path) -> None:
        super().__init__(exe, workspace, python)
        self.machine_worker = machine_worker
        self.session_id: str | None = None

    def _launch_document(self) -> dict:
        document = super()._launch_document()
        document["text_worker"]["routes"].append(
            {"capability": "machine.answer", "script": str(self.machine_worker)}
        )
        self.session_id = document["session_id"]
        return document


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def file_identity(path: Path) -> dict:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return {
        "relative_path": str(path.resolve().relative_to(ROOT)),
        "bytes": path.stat().st_size,
        "sha256": digest.hexdigest(),
        "mtime_unix": int(path.stat().st_mtime),
    }


def build_binding(path: Path, core_sha256: str) -> dict:
    """Bind the executed binary to its dev.py --qualify-core-build receipt.

    Other work in the same worktree may legitimately change after a build; the
    binary has to answer to the receipt that hashed it, and the difference between
    the build-time patch and the journey-time environment stays visible.
    """
    data = json.loads(path.read_text(encoding="utf-8"))
    artifact = (data.get("core_build") or {}).get("artifact") or {}
    return {
        "receipt": str(path.resolve().relative_to(ROOT)),
        "receipt_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "build_status": data.get("status"),
        "build_exit_code": data.get("exit_code"),
        "build_source_commit": data.get("source_commit"),
        "build_source_tree": data.get("source_tree"),
        "build_dirty": data.get("dirty"),
        "build_source_patch_sha256": data.get("source_patch_sha256"),
        "artifact": artifact,
        "artifact_matches_executed_binary": artifact.get("sha256") == core_sha256,
    }


def source_identity() -> dict:
    return {
        "commit": os.environ.get("ARCHEAXIS_SOURCE_COMMIT", ""),
        "tree": os.environ.get("ARCHEAXIS_SOURCE_TREE", ""),
        "dirty": os.environ.get("ARCHEAXIS_SOURCE_DIRTY", ""),
        "patch_sha256": os.environ.get("ARCHEAXIS_SOURCE_PATCH_SHA256", ""),
        "worktree_root": os.environ.get("ARCHEAXIS_WORKTREE_ROOT", ""),
        "run_id": os.environ.get("ARCHEAXIS_RUN_ID", ""),
    }


def stable_digest(payload: object) -> str:
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True, ensure_ascii=False,
                   separators=(",", ":")).encode("utf-8")
    ).hexdigest()


def request_headers(core: RoleCore, method: str, path: str, body: dict | None,
                    token: str | None, headers: dict[str, str]) -> tuple[int, dict]:
    """Core.request with extra headers (the job execution route needs a key)."""
    connection = http.client.HTTPConnection("127.0.0.1", core.port, timeout=90)
    payload = None if body is None else json.dumps(body, separators=(",", ":"))
    merged = {"content-type": "application/json",
              "x-archeaxis-launch-token": token or core.token, **headers}
    try:
        connection.request(method, path, body=payload, headers=merged)
        response = connection.getresponse()
        raw = response.read()
        status = response.status
    finally:
        connection.close()
    try:
        parsed = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        parsed = {"raw": raw.decode("utf-8", "replace")}
    return status, parsed


def utf16_span(content: str, quote: str) -> tuple[int, int]:
    index = content.index(quote)
    start = len(content[:index].encode("utf-16-le")) // 2
    end = start + len(quote.encode("utf-16-le")) // 2
    return start, end


def text_editor(text: str) -> dict:
    return {"type": "doc",
            "content": [{"type": "paragraph",
                         "content": [{"type": "text", "text": text}]}]}


def run_journey(core: RoleCore, receipt: dict) -> dict:
    steps: list[dict] = receipt["steps"]
    roles: dict[str, dict] = receipt["roles"]
    restart_probes: list[dict] = []
    token_for = {"human": core.token, "machine": core.machine_token}
    current: dict = {}

    def begin(role_id: str, name: str, task: str, limitations: list[str]) -> dict:
        nonlocal current
        current = {
            "role": role_id,
            "name": name,
            "task": task,
            "status": "RUNNING",
            "evidence_level": "REAL_CORE_PROCESS_HTTP_SYNTHETIC_FIXTURES",
            "checks": {},
            "ids": {},
            "limitations": limitations,
        }
        roles[role_id] = current
        return current

    def call(role_id: str, label: str, method: str, path: str,
             body: dict | None = None, token: str | None = None,
             expect: int | None = None, headers: dict[str, str] | None = None,
             ) -> tuple[int, dict]:
        if headers:
            status, payload = request_headers(core, method, path, body, token, headers)
        else:
            status, payload = core.request(method, path, body, token)
        steps.append({"role": role_id, "label": label, "method": method,
                      "path": path, "status": status})
        if expect is not None and status != expect:
            raise CoreFailure(
                f"{role_id}/{label}: expected {expect}, got {status}: "
                f"{json.dumps(payload, ensure_ascii=False)[:700]}"
            )
        return status, payload

    def check(key: str, condition: bool, detail: object = None) -> None:
        current["checks"][key] = {"ok": bool(condition)}
        if detail is not None:
            current["checks"][key]["detail"] = detail
        if not condition:
            raise CoreFailure(f"{current['role']}: check failed: {key} ({detail})")

    def probe(role_id: str, label: str, path: str, token_name: str = "human") -> dict:
        status, payload = call(role_id, "baseline " + label, "GET", path,
                               token=token_for[token_name], expect=200)
        restart_probes.append({"role": role_id, "label": label, "path": path,
                               "token": token_name, "baseline": payload,
                               "baseline_sha256": stable_digest(payload)})
        return payload

    def import_source(role_id: str, label: str, name: str, content: bytes) -> dict:
        status, source = call(role_id, label + " import", "POST", "/api/v1/imports",
                              {"name": name,
                               "content_base64": base64.b64encode(content).decode("ascii")},
                              expect=202)
        if not source.get("source_id") or source.get("sha256") != sha256_bytes(content):
            raise CoreFailure(f"{role_id}: imported source identity mismatch: {source}")
        current["ids"][label + "_source_id"] = source["source_id"]
        current["ids"][label + "_source_sha256"] = source["sha256"]
        return source

    def transform(role_id: str, label: str, source: dict,
                  kind: str = "text") -> tuple[str, dict]:
        job_id = f"{label}-{uuid.uuid4().hex[:12]}"
        call(role_id, label + " enqueue", "POST", "/api/v1/jobs",
             {"job_id": job_id, "kind": kind, "input_ref": source["source_id"]},
             expect=202)
        call(role_id, label + " execute", "POST",
             f"/api/v1/jobs/{job_id}/executions", {"deadline_ms": 30000},
             expect=202, headers={"idempotency-key": job_id})
        deadline = time.monotonic() + 60
        state = ""
        while time.monotonic() < deadline:
            status, job = call(role_id, label + " poll", "GET",
                               f"/api/v1/jobs/{job_id}", expect=200)
            state = job.get("state", "")
            if state in {"succeeded", "failed", "cancelled", "rejected"}:
                break
            time.sleep(0.2)
        if state != "succeeded":
            raise CoreFailure(f"{role_id}/{label}: worker job ended state={state}")
        status, result = call(role_id, label + " transform readback", "GET",
                              f"/api/v1/sources/{source['source_id']}/jobs/{job_id}/transform",
                              expect=200)
        if not result.get("transform_id") or not str(result.get("content", "")).strip():
            raise CoreFailure(f"{role_id}/{label}: transform readback empty: {result}")
        current["ids"][label + "_job_id"] = job_id
        current["ids"][label + "_transform_id"] = result["transform_id"]
        return job_id, result

    def knowledge_from_span(role_id: str, label: str, source: dict, job_id: str,
                            transformed: dict, quote: str, body: str,
                            knowledge_type: str = "OBSERVATION") -> dict:
        content = transformed["content"]
        if quote not in content:
            raise CoreFailure(f"{role_id}/{label}: quote not present in transform: {quote!r}")
        start, end = utf16_span(content, quote)
        status, created = call(
            role_id, label + " from-transform", "POST",
            "/api/v1/knowledge-items/from-transform",
            {"knowledge_type": knowledge_type, "body": body,
             "source_id": source["source_id"], "job_id": job_id,
             "transform_id": transformed["transform_id"],
             "selection_start_utf16": start, "selection_end_utf16": end,
             "quote": quote},
            expect=201,
        )
        if created.get("status") != "candidate" or not created.get("anchor_id"):
            raise CoreFailure(f"{role_id}/{label}: candidate/anchor missing: {created}")
        current["ids"][label + "_knowledge_id"] = created["knowledge_id"]
        current["ids"][label + "_anchor_id"] = created["anchor_id"]
        return created

    def accept_versioned(role_id: str, label: str, knowledge_id: str) -> dict:
        status, before = call(role_id, label + " v3 before review", "GET",
                              f"/api/v1/knowledge-items/{knowledge_id}/v3",
                              expect=200)
        review = {"action": "accepted", "reviewer": "SYNTHETIC_REVIEW_FIXTURE",
                  "note": "Synthetic review fixture for the seven-role backend journey; "
                          "not a real human or Owner decision.",
                  "expected_version": before["version"]}
        status, accepted = call(role_id, label + " versioned review", "POST",
                                f"/api/v1/knowledge/{knowledge_id}/review/versioned",
                                review, expect=200)
        status, stale = call(role_id, label + " stale review refused", "POST",
                             f"/api/v1/knowledge/{knowledge_id}/review/versioned",
                             review, expect=409)
        status, after = call(role_id, label + " v3 after review", "GET",
                             f"/api/v1/knowledge-items/{knowledge_id}/v3",
                             expect=200)
        check(label + "_accepted", after.get("status") == "accepted"
              and after.get("body") == before.get("body")
              and accepted.get("version") != before.get("version"),
              {"before_version": before.get("version"),
               "accepted_version": accepted.get("version"),
               "stale_current_version": stale.get("current_version")})
        return after

    def document_from_source(role_id: str, label: str, title: str, source: dict,
                             editor: dict) -> dict:
        status, created = call(role_id, label + " create", "POST", "/api/v1/documents",
                               {"create_request_id": label + "-" + uuid.uuid4().hex[:12],
                                "title": title, "source_id": source["source_id"],
                                "source_revision": source["sha256"],
                                "editor_json": editor},
                               expect=201)
        current["ids"][label + "_document_id"] = created["document_id"]
        return created

    # ------------------------------------------------------------------ student
    begin("student", "学生",
          "synthetic textbook anchor -> accepted knowledge -> assessment -> FSRS review "
          "-> replay/conflict -> restart readback",
          ["No real learner, diagnosis, 7/30-day retention, hint ladder or blind transfer.",
           "DeepTutor practice-grade is covered separately by real_core_grading_journey.py."])
    student_source = import_source("student", "textbook", "student-textbook.md",
                                   STUDENT_TEXTBOOK)
    student_job, student_transform = transform("student", "textbook", student_source)
    student_claim = knowledge_from_span(
        "student", "claim", student_source, student_job, student_transform,
        "cells are the basic unit of life",
        "SYNTHETIC_TEXTBOOK_OBSERVATION: cells are the basic unit of life.",
    )
    student_kid = student_claim["knowledge_id"]
    student_before = call("student", "claim v3", "GET",
                          f"/api/v1/knowledge-items/{student_kid}/v3", expect=200)[1]
    status, _ = call("student", "machine review refused", "POST",
                     f"/api/v1/knowledge/{student_kid}/review/versioned",
                     {"action": "accepted", "reviewer": "machine",
                      "expected_version": student_before["version"]},
                     token=core.machine_token)
    check("machine_review_refused", status == 403, {"status": status})
    accept_versioned("student", "claim", student_kid)
    anchor_resolve = probe("student", "claim anchor resolve",
                           f"/api/v1/sources/{student_source['source_id']}/anchors/"
                           f"{student_claim['anchor_id']}/resolve")
    check("anchor_current", anchor_resolve.get("status") == "CURRENT",
          {"status": anchor_resolve.get("status"),
           "reason": anchor_resolve.get("reason")})

    item_key = "student-card-" + uuid.uuid4().hex[:10]
    call("student", "learning reference", "POST",
         f"/api/v1/learning/items/{item_key}/references",
         {"knowledge_id": student_kid}, expect=201)
    status, assessment = call("student", "assessment", "POST",
                              f"/api/v1/learning/items/{item_key}/assessment",
                              {"knowledge_id": student_kid}, expect=201)
    check("assessment_binds_anchor",
          assessment.get("source_id") == student_source["source_id"]
          and assessment.get("anchor_id") == student_claim["anchor_id"],
          {"source_id": assessment.get("source_id"),
           "anchor_id": assessment.get("anchor_id")})
    answer = "SYNTHETIC_STUDENT_ANSWER: cells are the basic unit of life."
    review_body = {
        "item_key": item_key,
        "client_event_id": "student-review-" + uuid.uuid4().hex[:10],
        "correct": True, "rating": 3, "answer": answer,
        "assessment_id": assessment["assessment_id"],
        "knowledge_version": assessment["knowledge_version"],
        "now": "2026-12-25T12:00:00+00:00",
    }
    status, first_review = call("student", "FSRS review", "POST",
                                "/api/v1/learning/reviews", review_body, expect=201)
    check("fsrs_schedule",
          first_review.get("schedule_authority") == "fsrs"
          and bool(first_review.get("next_review"))
          and bool(first_review.get("schedule_state")),
          {"schedule_authority": first_review.get("schedule_authority"),
           "next_review": first_review.get("next_review")})
    status, replay = call("student", "review replay", "POST",
                          "/api/v1/learning/reviews", review_body, expect=200)
    check("review_replay_deduplicated",
          replay.get("duplicate") is True
          and replay.get("event_id") == first_review.get("event_id"))
    conflict = dict(review_body)
    conflict["answer"] = "SYNTHETIC_STUDENT_CONFLICT_ANSWER"
    status, _ = call("student", "conflicting replay refused", "POST",
                     "/api/v1/learning/reviews", conflict, expect=409)
    check("conflicting_replay_refused", status == 409, {"status": status})
    learning_state = call("student", "learning state", "GET",
                          f"/api/v1/learning/items/{item_key}/state", expect=200)[1]
    learner = learning_state.get("learner", {})
    next_review_after = learning_state.get("next_review") or learner.get("next_review")
    check("learning_state_after_replay",
          learner.get("event_count") == 1
          and (learner.get("latest_review") or {}).get("answer") == answer
          and next_review_after == first_review.get("next_review"),
          {"event_count": learner.get("event_count"),
           "next_review": next_review_after})
    current["ids"]["student_item_key"] = item_key
    probe("student", "claim v3", f"/api/v1/knowledge-items/{student_kid}/v3")
    probe("student", "learning state", f"/api/v1/learning/items/{item_key}/state")
    probe("student", "learning history", f"/api/v1/learning/events/{item_key}")
    probe("student", "assessment", f"/api/v1/learning/items/{item_key}/assessment")
    current["status"] = "PASS_BACKEND_SYNTHETIC"

    # ----------------------------------------------------------------- industry
    begin("industry", "行业从业者",
          "fixed synthetic SOP V1 -> anchored risk clause -> pinned document V1/V2 -> "
          "stale/unknown version refusal -> restart readback",
          ["No real SOP application to a new fault scenario, no human rubric scoring.",
           "The V1/V2 readback is document revision isolation, not verified operational transfer."])
    sop_source = import_source("industry", "sop", "synthetic-sop-v1.md", SOP_V1)
    sop_job, sop_transform = transform("industry", "sop", sop_source)
    sop_clause = knowledge_from_span(
        "industry", "risk-clause", sop_source, sop_job, sop_transform,
        "On a pressure alarm, isolate the line before resetting.",
        "SYNTHETIC_SOP_V1 clause: on a pressure alarm, isolate the line before resetting.",
    )
    status, _ = call("industry", "accept risk clause", "POST",
                     f"/api/v1/knowledge-items/{sop_clause['knowledge_id']}/review-decisions",
                     {"action": "accepted", "reviewer": "SYNTHETIC_INDUSTRY_FIXTURE",
                      "note": "synthetic SOP clause review fixture"}, expect=200)
    status, sop_knowledge = call("industry", "clause v3", "GET",
                                 f"/api/v1/knowledge-items/{sop_clause['knowledge_id']}/v3",
                                 expect=200)
    check("risk_clause_accepted", sop_knowledge.get("status") == "accepted")
    sop_document = document_from_source(
        "industry", "sop-document", "Synthetic SOP pinned document", sop_source,
        text_editor("SOP V1: on a pressure alarm, isolate the line before resetting."),
    )
    sop_doc_id = sop_document["document_id"]
    status, sop_v2 = call("industry", "SOP V2 draft", "PUT",
                          f"/api/v1/documents/{sop_doc_id}/draft",
                          {"expected_version": 1,
                           "editor_json": text_editor(
                               "SOP V2: on a pressure alarm, isolate the line, notify the "
                               "shift lead, then reset.")}, expect=200)
    check("sop_v2_created", sop_v2.get("version") == 2
          and sop_v2.get("content_sha256") != sop_document.get("content_sha256"))
    status, sop_v1_read = call("industry", "SOP V1 readback", "GET",
                               f"/api/v1/documents/{sop_doc_id}/versions/1", expect=200)
    check("sop_v1_unchanged", sop_v1_read == sop_document)
    status, sop_current = call("industry", "SOP current readback", "GET",
                               f"/api/v1/documents/{sop_doc_id}", expect=200)
    check("sop_current_is_v2", sop_current == sop_v2)
    status, _ = call("industry", "stale SOP write refused", "PUT",
                     f"/api/v1/documents/{sop_doc_id}/draft",
                     {"expected_version": 1,
                      "editor_json": text_editor("stale overwrite must not land")})
    check("stale_sop_write_refused", status == 409, {"status": status})
    status, _ = call("industry", "unknown SOP version refused", "GET",
                     f"/api/v1/documents/{sop_doc_id}/versions/99")
    check("unknown_version_refused", status in (404, 422), {"status": status})
    probe("industry", "SOP V1", f"/api/v1/documents/{sop_doc_id}/versions/1")
    probe("industry", "SOP V2", f"/api/v1/documents/{sop_doc_id}")
    probe("industry", "risk clause v3",
          f"/api/v1/knowledge-items/{sop_clause['knowledge_id']}/v3")
    current["status"] = "PASS_BACKEND_SYNTHETIC"

    # ------------------------------------------------------------------- expert
    begin("expert", "专家",
          "two rival synthetic evidence documents, review accept/reject, adopted AI asset "
          "context packet under a granted/revoked version-bound grant",
          ["No real expert, blind scoring, independent citation audit or adversarial reasoning.",
           "The packet is PREPARED_NOT_SENT_TO_PEER with NOT_EXECUTED model/tool receipts."])
    evidence_a = import_source("expert", "evidence-a", "expert-evidence-a.md", EXPERT_EVIDENCE_A)
    evidence_b = import_source("expert", "evidence-b", "expert-counterexample-b.md",
                               EXPERT_EVIDENCE_B)
    job_a, transform_a = transform("expert", "evidence-a", evidence_a)
    job_b, transform_b = transform("expert", "evidence-b", evidence_b)
    claim_a = knowledge_from_span(
        "expert", "claim-a", evidence_a, job_a, transform_a,
        "the synthetic sample contains 12 units",
        "EXPERT CLAIM A: the synthetic sample contains 12 units.",
        "FACTUAL_CLAIM",
    )
    counter_b = knowledge_from_span(
        "expert", "counter-b", evidence_b, job_b, transform_b,
        "the synthetic sample contains 13 units",
        "EXPERT COUNTEREXAMPLE B: under the alternate count the synthetic sample "
        "contains 13 units.",
        "FACTUAL_CLAIM",
    )
    call("expert", "accept claim A", "POST",
         f"/api/v1/knowledge-items/{claim_a['knowledge_id']}/review-decisions",
         {"action": "accepted", "reviewer": "SYNTHETIC_EXPERT_FIXTURE",
          "note": "synthetic expert accepted the primary claim fixture"}, expect=200)
    call("expert", "reject counterexample B", "POST",
         f"/api/v1/knowledge-items/{counter_b['knowledge_id']}/review-decisions",
         {"action": "rejected", "reviewer": "SYNTHETIC_EXPERT_FIXTURE",
          "note": "synthetic expert recorded the counterexample as rejected for adoption"},
         expect=200)
    expert_a = call("expert", "claim A v3", "GET",
                    f"/api/v1/knowledge-items/{claim_a['knowledge_id']}/v3", expect=200)[1]
    expert_b = call("expert", "counter B v3", "GET",
                    f"/api/v1/knowledge-items/{counter_b['knowledge_id']}/v3", expect=200)[1]
    check("expert_review_verdicts",
          expert_a.get("status") == "accepted" and expert_b.get("status") == "rejected",
          {"a": expert_a.get("status"), "b": expert_b.get("status")})

    # Adopt an AI asset under an explicit rubric, then grant a purpose/consumer-bound
    # context packet and prove revocation blocks a fresh packet while the audit stays.
    purpose = "SYNTHETIC expert asset applicability"
    consumer = "manual-context-packet"
    status, rubric = call("expert", "rubric create", "POST", "/api/v1/machine/rubrics",
                          {"schema": "archeaxis.machine-rubric/v1",
                           "request_id": "expert-rubric-" + uuid.uuid4().hex[:10],
                           "title": "Synthetic expert rubric",
                           "purpose": purpose,
                           "criteria": [{"criterion_id": "fit", "label": "Fit",
                                         "expectation": "synthetic expert observed fit"}],
                           "sources": []}, expect=201)
    asset_attrs = {
        "schema": "archeaxis.ai-asset/v1", "kind": "rule",
        "content": {"inert_text": "SYNTHETIC_EXPERT_RULE_CONTENT",
                    "unknown": {"command": "never execute"}},
        "purpose": purpose, "scope": [], "provenance": [], "expires_at": None,
        "state": "candidate", "members": [], "conflicts": [], "revises": None,
        "review": None, "source_payload": {"preserved": "exact-inert-bytes"},
    }
    status, asset_candidate = call(
        "expert", "asset candidate create", "POST", "/api/v1/documents",
        {"create_request_id": "expert-asset-" + uuid.uuid4().hex[:10],
         "title": "Synthetic expert AI asset",
         "editor_json": {"type": "doc", "content": [],
                         "attrs": {"archeaxis_ai_asset": asset_attrs}}}, expect=201)
    asset_editor = json.loads(json.dumps(asset_candidate["editor_json"]))
    asset_editor["attrs"]["archeaxis_ai_asset"]["state"] = "adopted"
    asset_editor["attrs"]["archeaxis_ai_asset"]["review"] = {
        "asset": {"document_id": asset_candidate["document_id"],
                  "version": asset_candidate["version"],
                  "content_sha256": asset_candidate["content_sha256"]},
        "rubric": {"document_id": rubric["document_id"],
                   "version": rubric["version"],
                   "content_sha256": rubric["content_sha256"]},
        "reviewer": "SYNTHETIC_EXPERT_FIXTURE",
        "basis": "synthetic fixture observation only",
        "judgments": [{"criterion_id": "fit", "outcome": "passed",
                       "basis": "synthetic expert observed fit"}],
        "outcome": "passed",
    }
    status, asset = call("expert", "asset adopt", "PUT",
                         f"/api/v1/documents/{asset_candidate['document_id']}/draft",
                         {"expected_version": asset_candidate["version"],
                          "editor_json": asset_editor}, expect=200)
    check("asset_adopted", asset.get("version") == 2)
    asset_snapshot = {"document_id": asset["document_id"], "version": asset["version"],
                      "content_sha256": asset["content_sha256"]}
    grant_attrs = {
        "schema": "archeaxis.asset-context-grant/v1", "asset": asset_snapshot,
        "purpose": purpose, "consumer": consumer, "operations": ["read_packet"],
        "authorization_basis": "explicit SYNTHETIC expert fixture grant",
        "expires_at": None, "state": "granted",
    }
    status, grant = call(
        "expert", "grant create", "POST", "/api/v1/documents",
        {"create_request_id": "expert-grant-" + uuid.uuid4().hex[:10],
         "title": "Synthetic expert asset context grant",
         "editor_json": {"type": "doc", "content": [],
                         "attrs": {"archeaxis_asset_context_grant": grant_attrs}}},
        expect=201)
    packet_request = {
        "request_id": "expert-packet-" + uuid.uuid4().hex[:10],
        "asset": asset_snapshot,
        "grant": {"document_id": grant["document_id"], "version": grant["version"],
                  "content_sha256": grant["content_sha256"]},
        "purpose": purpose, "consumer": consumer, "operation": "read_packet",
    }
    status, packet = call("expert", "context packet prepare", "POST",
                          "/api/v1/ai/context-packets", packet_request, expect=200)
    receipt_fields = packet.get("receipt", {})
    check("context_packet_prepared_not_sent",
          packet.get("duplicate") is False
          and receipt_fields.get("delivery_status") == "PREPARED_NOT_SENT_TO_PEER"
          and receipt_fields.get("model_execution") == "NOT_EXECUTED"
          and receipt_fields.get("tool_execution") == "NOT_EXECUTED",
          {"delivery_status": receipt_fields.get("delivery_status"),
           "model_execution": receipt_fields.get("model_execution"),
           "tool_execution": receipt_fields.get("tool_execution")})
    status, packet_retry = call("expert", "context packet exact retry", "POST",
                                "/api/v1/ai/context-packets", packet_request, expect=200)
    check("context_packet_retry_deduplicated",
          packet_retry.get("duplicate") is True
          and packet_retry.get("receipt") == receipt_fields)
    audit_task_id = packet.get("audit_task_id")
    if not audit_task_id:
        raise CoreFailure("expert: context packet audit task id missing")
    current["ids"]["expert_audit_task_id"] = audit_task_id
    audit = call("expert", "audit task read", "GET",
                 f"/api/v1/machine/tasks/{audit_task_id}", expect=200)[1]
    check("audit_receipt_matches_packet",
          json.loads(audit.get("conditions", "{}")) == receipt_fields
          and audit.get("scope") == "runtime.context.packet"
          and audit.get("model_version") == "NOT_RUN_CONTEXT_PACKET"
          and audit.get("outcome") == "unmeasured")
    revoked_editor = json.loads(json.dumps(grant["editor_json"]))
    revoked_editor["attrs"]["archeaxis_asset_context_grant"]["state"] = "revoked"
    status, revoked_grant = call(
        "expert", "grant revoke", "PUT",
        f"/api/v1/documents/{grant['document_id']}/draft",
        {"expected_version": grant["version"], "editor_json": revoked_editor},
        expect=200)
    check("grant_revoked_version", revoked_grant.get("version") == 2)
    status, denied = call("expert", "revoked grant packet refused", "POST",
                          "/api/v1/ai/context-packets", packet_request)
    check("revoked_grant_refused", status == 403, {"status": status})
    audit_after = call("expert", "audit task read after revoke", "GET",
                       f"/api/v1/machine/tasks/{audit_task_id}", expect=200)[1]
    check("audit_unchanged_after_revoke", audit_after == audit)
    probe("expert", "claim A v3", f"/api/v1/knowledge-items/{claim_a['knowledge_id']}/v3")
    probe("expert", "counter B v3", f"/api/v1/knowledge-items/{counter_b['knowledge_id']}/v3")
    probe("expert", "adopted asset v2",
          f"/api/v1/documents/{asset['document_id']}/versions/2")
    probe("expert", "revoked grant v2",
          f"/api/v1/documents/{grant['document_id']}/versions/2")
    probe("expert", "context packet audit", f"/api/v1/machine/tasks/{audit_task_id}")
    current["status"] = "PASS_BACKEND_SYNTHETIC"

    # ------------------------------------------------------------------ scholar
    begin("scholar", "学者",
          "research document V1/V2, V1-pinned research knowledge, wrong revision refusal, "
          "separate V2 candidate, restart readback",
          ["No real external literature, public search, peer review or semantic truth check.",
           "Research evidence is synthetic; V1/V2 isolation is a protocol/readback result."])
    cited = import_source("scholar", "cited", "scholar-cited.txt", RESEARCH_CITED)
    unrelated = import_source("scholar", "unrelated", "scholar-unrelated.txt",
                              RESEARCH_UNRELATED)
    cited_job, cited_transform = transform("scholar", "cited", cited)
    unrelated_job, unrelated_transform = transform("scholar", "unrelated", unrelated)
    current["ids"]["scholar_unrelated_job_id"] = unrelated_job
    current["ids"]["scholar_unrelated_transform_id"] = unrelated_transform["transform_id"]
    cited_ref = {"kind": "source", "source_id": cited["source_id"],
                 "sha256": cited["sha256"]}
    unrelated_ref = {"kind": "source", "source_id": unrelated["source_id"],
                     "sha256": unrelated["sha256"]}
    research = {
        "schema": "archeaxis.research/v1",
        "question": "Which synthetic source supports the synthetic marker claim?",
        "materials": [{"id": "cited", "note": "used in the conclusion",
                       "reference": cited_ref},
                      {"id": "unrelated", "note": "material collection only",
                       "reference": unrelated_ref}],
        "hypotheses": [], "methods": [], "experiments": [], "counterevidence": [],
        "unresolved": [],
        "conclusions": [{"id": "conclusion", "text": "Original synthetic observation",
                         "sources": [cited_ref], "basis": []}],
    }
    research_editor = {"type": "doc", "attrs": {"archeaxis_research": research},
                       "content": [{"type": "paragraph",
                                    "content": [{"type": "text",
                                                 "text": "Research V1 synthetic observation."}]}]}
    status, research_v1 = call("scholar", "research document V1", "POST",
                               "/api/v1/documents",
                               {"create_request_id": "scholar-research-" + uuid.uuid4().hex[:10],
                                "title": "Synthetic scholar research document",
                                "editor_json": research_editor}, expect=201)
    research_id = research_v1["document_id"]
    research_v2_editor = json.loads(json.dumps(research_editor))
    research_v2_editor["attrs"]["archeaxis_research"]["conclusions"][0]["text"] = (
        "Refined synthetic observation")
    research_v2_editor["content"] = [{"type": "paragraph",
                                      "content": [{"type": "text",
                                                   "text": "Research V2 refined synthetic observation."}]}]
    status, research_v2 = call("scholar", "research document V2", "PUT",
                               f"/api/v1/documents/{research_id}/draft",
                               {"expected_version": 1,
                                "editor_json": research_v2_editor}, expect=200)
    check("research_v2_created", research_v2.get("version") == 2
          and research_v2.get("content_sha256") != research_v1.get("content_sha256"))

    def research_origin(version: dict) -> dict:
        return {"document_id": research_id, "version": version["version"],
                "content_sha256": version["content_sha256"],
                "conclusion_id": "conclusion"}

    quote = "the synthetic intervention reduced the marker by 4 units"
    start, end = utf16_span(cited_transform["content"], quote)
    selection = {
        "knowledge_type": "FACTUAL_CLAIM",
        "body": "SCHOLAR SYNTHETIC CLAIM: the synthetic intervention reduced the "
                "marker by 4 units (research V1 pinned).",
        "source_id": cited["source_id"], "job_id": cited_job,
        "transform_id": cited_transform["transform_id"],
        "selection_start_utf16": start, "selection_end_utf16": end, "quote": quote,
    }
    # The pinned version is V1 but carries the V2 content hash: the Core must refuse
    # this mismatched pin before writing any row (the test in knowledge_v3_projection).
    wrong_origin = research_origin(research_v1)
    wrong_origin["content_sha256"] = research_v2["content_sha256"]
    wrong_hash = dict(selection)
    wrong_hash["research_origin"] = wrong_origin
    status, _ = call("scholar", "wrong research revision refused", "POST",
                     "/api/v1/knowledge-items/from-research-transform", wrong_hash)
    check("wrong_revision_refused", status == 400, {"status": status})
    v1_selection = dict(selection)
    v1_selection["research_origin"] = research_origin(research_v1)
    status, first_research = call("scholar", "research V1 knowledge", "POST",
                                  "/api/v1/knowledge-items/from-research-transform",
                                  v1_selection, expect=201)
    check("v1_origin_pinned",
          first_research.get("research_origin") == research_origin(research_v1)
          and first_research.get("status") == "candidate")
    first_research_id = first_research["knowledge_id"]
    current["ids"]["scholar_v1_knowledge_id"] = first_research_id
    current["ids"]["scholar_v1_anchor_id"] = first_research["anchor_id"]
    status, first_v3 = call("scholar", "V1 knowledge v3", "GET",
                            f"/api/v1/knowledge-items/{first_research_id}/v3", expect=200)
    check("v3_research_origin",
          first_v3.get("research_origin") == research_origin(research_v1)
          and first_v3.get("source_id") == cited["source_id"]
          and first_v3.get("anchor_id") == first_research["anchor_id"]
          and first_v3.get("requires_human_review") is True)
    call("scholar", "accept V1 research knowledge", "POST",
         f"/api/v1/knowledge-items/{first_research_id}/review-decisions",
         {"action": "accepted", "reviewer": "SYNTHETIC_SCHOLAR_FIXTURE",
          "note": "synthetic research V1 fixture review"}, expect=200)
    status, first_after = call("scholar", "V1 knowledge after accept", "GET",
                               f"/api/v1/knowledge-items/{first_research_id}/v3",
                               expect=200)
    check("v1_knowledge_accepted", first_after.get("status") == "accepted")
    status, retry = call("scholar", "V1 research retry", "POST",
                         "/api/v1/knowledge-items/from-research-transform",
                         v1_selection, expect=201)
    check("research_retry_same_identity",
          retry.get("knowledge_id") == first_research_id
          and retry.get("anchor_id") == first_research["anchor_id"]
          and retry.get("status") == "accepted")
    v2_selection = dict(selection)
    v2_selection["research_origin"] = research_origin(research_v2)
    v2_selection["body"] = ("SCHOLAR SYNTHETIC CLAIM: the synthetic intervention reduced "
                            "the marker by 4 units (research V2 pinned candidate).")
    status, second_research = call("scholar", "research V2 knowledge", "POST",
                                   "/api/v1/knowledge-items/from-research-transform",
                                   v2_selection, expect=201)
    check("v2_candidate_separate",
          second_research.get("knowledge_id") != first_research_id
          and second_research.get("research_origin") == research_origin(research_v2))
    second_v3 = call("scholar", "V2 knowledge v3", "GET",
                     f"/api/v1/knowledge-items/{second_research['knowledge_id']}/v3",
                     expect=200)[1]
    check("v2_candidate_status", second_v3.get("status") == "candidate"
          and second_v3.get("research_origin") == research_origin(research_v2))
    first_unchanged = call("scholar", "V1 knowledge unchanged", "GET",
                           f"/api/v1/knowledge-items/{first_research_id}/v3",
                           expect=200)[1]
    check("v1_unchanged_after_v2", first_unchanged == first_after)
    current["ids"]["scholar_v2_knowledge_id"] = second_research["knowledge_id"]
    current["ids"]["scholar_research_document_id"] = research_id
    probe("scholar", "research V1", f"/api/v1/documents/{research_id}/versions/1")
    probe("scholar", "research V2 current", f"/api/v1/documents/{research_id}")
    probe("scholar", "V1 knowledge v3",
          f"/api/v1/knowledge-items/{first_research_id}/v3")
    probe("scholar", "V2 knowledge v3",
          f"/api/v1/knowledge-items/{second_research['knowledge_id']}/v3")
    current["status"] = "PASS_BACKEND_SYNTHETIC"

    # ---------------------------------------------------------------- scientist
    begin("scientist", "科学家",
          "fixed synthetic CSV dataset -> real text-worker transform -> independent "
          "driver-side recomputation -> anchored observation -> restart readback",
          ["No Core scientific simulation, recomputation, unit or seed engine exists; "
           "recomputation happens in the journey driver, not inside the product.",
           "No real scientific experiment, independent reviewer or 7/30-day transfer."])
    dataset_source = import_source("scientist", "dataset", "synthetic-experiment.md",
                                   SCIENTIST_DATASET)
    dataset_job, dataset_transform = transform("scientist", "dataset", dataset_source)
    content = dataset_transform["content"]
    rows = []
    for line in content.splitlines():
        match = re.fullmatch(r"(S\d+),(control|treatment),(\d+)", line.strip())
        if match:
            rows.append((match.group(1), match.group(2), int(match.group(3))))
    if len(rows) != 4:
        raise CoreFailure(f"scientist: fixed CSV rows not parsed from Core transform: {rows}")
    control = [value for _, group, value in rows if group == "control"]
    treatment = [value for _, group, value in rows if group == "treatment"]
    control_mean_1 = sum(control) / len(control)
    treatment_mean_1 = sum(treatment) / len(treatment)
    control_mean_2 = sum(sorted(control)) / len(control)
    treatment_mean_2 = sum(sorted(treatment)) / len(treatment)
    difference_1 = treatment_mean_1 - control_mean_1
    difference_2 = treatment_mean_2 - control_mean_2
    check("independent_recompute_consistent",
          control_mean_1 == control_mean_2 == 11.0
          and treatment_mean_1 == treatment_mean_2 == 15.0
          and difference_1 == difference_2 == 4.0,
          {"control_mean": control_mean_1, "treatment_mean": treatment_mean_1,
           "difference": difference_1, "rows": len(rows)})
    current["recompute"] = {"driver_side_only": True, "rows": len(rows),
                            "control_mean": control_mean_1,
                            "treatment_mean": treatment_mean_1,
                            "difference": difference_1}
    quote = "S2,control,12"
    sci_claim = knowledge_from_span(
        "scientist", "dataset-observation", dataset_source, dataset_job,
        dataset_transform, quote,
        "SYNTHETIC EXPERIMENT OBSERVATION: fixed CSV rows support control mean 11, "
        "treatment mean 15, difference +4 (driver-side independent recomputation).",
    )
    status, _ = call("scientist", "accept dataset observation", "POST",
                     f"/api/v1/knowledge-items/{sci_claim['knowledge_id']}/review-decisions",
                     {"action": "accepted", "reviewer": "SYNTHETIC_SCIENTIST_FIXTURE",
                      "note": "synthetic observation fixture review"}, expect=200)
    sci_v3 = call("scientist", "dataset observation v3", "GET",
                  f"/api/v1/knowledge-items/{sci_claim['knowledge_id']}/v3",
                  expect=200)[1]
    check("scientist_observation_anchored",
          sci_v3.get("status") == "accepted"
          and sci_v3.get("anchor_id") == sci_claim["anchor_id"]
          and sci_v3.get("source_id") == dataset_source["source_id"])
    bad_selection = {
        "knowledge_type": "OBSERVATION",
        "body": "MUST_NOT_EXIST: bad quote selection",
        "source_id": dataset_source["source_id"],
        "job_id": dataset_job,
        "transform_id": dataset_transform["transform_id"],
        "selection_start_utf16": 0, "selection_end_utf16": 5,
        "quote": "NOT_PRESENT_IN_DATASET",
    }
    status, _ = call("scientist", "bad quote refused", "POST",
                     "/api/v1/knowledge-items/from-transform", bad_selection)
    check("bad_quote_refused", status == 400, {"status": status})
    probe("scientist", "dataset observation v3",
          f"/api/v1/knowledge-items/{sci_claim['knowledge_id']}/v3")
    probe("scientist", "dataset transform readback",
          f"/api/v1/sources/{dataset_source['source_id']}/jobs/{dataset_job}/transform")
    current["ids"]["scientist_dataset_source_id"] = dataset_source["source_id"]
    current["ids"]["scientist_observation_id"] = sci_claim["knowledge_id"]
    current["status"] = "PASS_BACKEND_SYNTHETIC_WITH_GAPS"

    # ---------------------------------------------------------------- engineer
    begin("engineer", "工程师",
          "synthetic incident log -> anchored diagnosis -> controlled machine answer, "
          "human correction, accepted successor, retest readback; spec V1/V2",
          ["The machine worker is a deterministic fixture, not a real model; no real "
           "tool/test execution or dependency lock verification.",
           "V1/V2 document isolation is covered; independent verification of a V2 result "
           "is not established."])
    incident_source = import_source("engineer", "incident", "synthetic-incident.md",
                                    ENGINEER_LOG)
    incident_job, incident_transform = transform("engineer", "incident", incident_source)
    diagnosis = knowledge_from_span(
        "engineer", "incident-diagnosis", incident_source, incident_job,
        incident_transform, "FAULT_CODE=SYNTHETIC-07",
        "SYNTHETIC INCIDENT OBSERVATION: FAULT_CODE=SYNTHETIC-07 with a synthetic "
        "pressure spike; recovery requires isolating the line before retry.",
    )
    status, _ = call("engineer", "accept incident diagnosis", "POST",
                     f"/api/v1/knowledge-items/{diagnosis['knowledge_id']}/review-decisions",
                     {"action": "accepted", "reviewer": "SYNTHETIC_ENGINEER_FIXTURE",
                      "note": "synthetic incident observation fixture review"}, expect=200)
    # R19c: every machine consumption must carry an explicit, current context grant
    # pinned to the knowledge document. It is created through the real documents route.
    engineer_purpose = "synthetic engineer diagnosis"

    def engineer_grant(role_id: str, label: str, knowledge_id: str) -> dict:
        status, grant = call(role_id, label + " context grant create", "POST",
                             "/api/v1/documents",
                             {"create_request_id": label + "-" + uuid.uuid4().hex[:10],
                              "title": "Synthetic engineer context grant " + label,
                              "editor_json": {"type": "doc", "content": [],
                                              "attrs": {"archeaxis_context_grant": {
                                                  "schema": "archeaxis.context-grant/v1",
                                                  "state": "granted",
                                                  "purpose": engineer_purpose,
                                                  "consumer": "local-machine",
                                                  "knowledge_id": knowledge_id,
                                                  "operations": ["answer", "retest"],
                                                  "authorization_basis":
                                                      "explicit SYNTHETIC engineer fixture grant",
                                                  "provenance": [], "expires_at": None}}}},
                             expect=201)
        return {"document_id": grant["document_id"], "version": grant["version"],
                "content_sha256": grant["content_sha256"],
                "purpose": engineer_purpose}

    question = "Which synthetic recovery applies to FAULT_CODE=SYNTHETIC-07?"
    diagnosis_grant = engineer_grant("engineer", "diagnosis", diagnosis["knowledge_id"])
    status, answered = call("engineer", "controlled machine answer", "POST",
                            "/api/v1/machine/answers",
                            {"knowledge_id": diagnosis["knowledge_id"],
                             "question": question,
                             "context_grant": diagnosis_grant}, expect=200)
    answer_id = answered.get("answer_id")
    machine_answer = (answered.get("answer") or {}).get("answer", "")
    check("controlled_worker_answered",
          bool(answer_id) and machine_answer == "SYNTHETIC_ENGINEER_DIAGNOSIS_V1",
          {"answer_id": answer_id, "answer": machine_answer,
           "model": (answered.get("answer") or {}).get("model")})
    corrected_answer = "SYNTHETIC_SPEC_V2: isolate the line, retry the controller once, " \
                       "then verify the synthetic pressure is stable."
    status, corrected = call(
        "engineer", "human correction of machine answer", "POST",
        "/api/v1/machine/corrections",
        {"answer_id": answer_id, "knowledge_id": diagnosis["knowledge_id"],
         "question": question, "machine_answer": machine_answer,
         "corrected_answer": corrected_answer,
         "error_note": "synthetic fixture answered V1 while the accepted spec is V2",
         "reviewer": "SYNTHETIC_ENGINEER_FIXTURE"}, expect=200)
    failed_task = corrected.get("failed_task_id")
    successor_id = corrected.get("correction_candidate_id")
    if not failed_task or not successor_id or successor_id == diagnosis["knowledge_id"]:
        raise CoreFailure(f"engineer: correction identity missing: {corrected}")
    current["ids"]["engineer_failed_task_id"] = failed_task
    current["ids"]["engineer_successor_id"] = successor_id
    call("engineer", "accept correction successor", "POST",
         f"/api/v1/knowledge-items/{successor_id}/review-decisions",
         {"action": "accepted", "reviewer": "SYNTHETIC_ENGINEER_FIXTURE",
          "note": "synthetic V2 successor acceptance fixture"}, expect=200)
    successor_v3 = call("engineer", "successor v3", "GET",
                        f"/api/v1/knowledge-items/{successor_id}/v3", expect=200)[1]
    check("successor_accepted_body",
          successor_v3.get("status") == "accepted"
          and corrected_answer in successor_v3.get("body", ""))
    successor_grant = engineer_grant("engineer", "successor", successor_id)
    status, retest = call("engineer", "retest after correction", "POST",
                          "/api/v1/machine/retests",
                          {"retest_of": failed_task, "knowledge_id": successor_id,
                           "question": question,
                           "context_grant": successor_grant}, expect=200)
    retest_task = retest.get("retest_task_id")
    if not retest_task:
        raise CoreFailure(f"engineer: retest task missing: {retest}")
    check("retest_links_failure_and_successor",
          retest.get("retest_of") == failed_task
          and str(retest.get("knowledge_id", "")).split("@", 1)[0] == successor_id)
    retest_readback = call("engineer", "retest task readback", "GET",
                           f"/api/v1/machine/tasks/{retest_task}",
                           token=core.machine_token, expect=200)[1]
    check("retest_readback_identity",
          retest_readback.get("task_id") == retest_task
          and retest_readback.get("retest_of") == failed_task
          and str(retest_readback.get("knowledge_version", "")).split("@", 1)[0]
          == successor_id,
          {"task_id": retest_readback.get("task_id"),
           "retest_of": retest_readback.get("retest_of")})
    current["ids"]["engineer_retest_task_id"] = retest_task

    spec_document = document_from_source(
        "engineer", "spec-document", "Synthetic recovery spec pinned document",
        incident_source,
        text_editor("SYNTHETIC_SPEC_V1: retry the controller once after the pressure alarm."),
    )
    spec_id = spec_document["document_id"]
    status, spec_v2 = call("engineer", "spec V2 draft", "PUT",
                           f"/api/v1/documents/{spec_id}/draft",
                           {"expected_version": 1,
                            "editor_json": text_editor(corrected_answer)}, expect=200)
    check("engineer_spec_v2",
          spec_v2.get("version") == 2
          and spec_v2.get("content_sha256") != spec_document.get("content_sha256"))
    status, spec_v1_read = call("engineer", "spec V1 readback", "GET",
                                f"/api/v1/documents/{spec_id}/versions/1", expect=200)
    check("engineer_spec_v1_unchanged", spec_v1_read == spec_document)
    status, _ = call("engineer", "stale spec write refused", "PUT",
                     f"/api/v1/documents/{spec_id}/draft",
                     {"expected_version": 1,
                      "editor_json": text_editor("stale spec overwrite")})
    check("engineer_stale_spec_refused", status == 409, {"status": status})
    probe("engineer", "incident diagnosis v3",
          f"/api/v1/knowledge-items/{diagnosis['knowledge_id']}/v3")
    probe("engineer", "correction successor v3",
          f"/api/v1/knowledge-items/{successor_id}/v3")
    probe("engineer", "failed task readback", f"/api/v1/machine/tasks/{failed_task}",
          token_name="machine")
    probe("engineer", "retest task readback", f"/api/v1/machine/tasks/{retest_task}",
          token_name="machine")
    probe("engineer", "spec V1", f"/api/v1/documents/{spec_id}/versions/1")
    probe("engineer", "spec V2", f"/api/v1/documents/{spec_id}")
    current["status"] = "PASS_BACKEND_SYNTHETIC"

    # ---------------------------------------------------------------- designer
    begin("designer", "设计师",
          "synthetic canvas source -> source-bound canvas V1/V2 edits -> canvas export "
          "round-trip -> stale source revision refusal -> restart readback",
          ["No real design work, visual/accessibility review, design software or native "
           "canvas editor; only backend canvas state and export round-trip.",
           "Canvas export is two text nodes with positions/sizes; no screenshot/DPI/a11y judgement."])
    designer_bytes = json.dumps(DESIGNER_CANVAS, separators=(",", ":")).encode("utf-8")
    designer_source = import_source("designer", "canvas", "synthetic-design.canvas",
                                    designer_bytes)
    designer_editor = {"type": "doc", "content": [
        {"type": "paragraph", "attrs": {"canvas_node_id": "first"},
         "content": [{"type": "text", "text": "Synthetic design headline"}]},
        {"type": "paragraph", "attrs": {"canvas_node_id": "second"},
         "content": [{"type": "text", "text": "Synthetic accessibility note"}]},
    ]}
    designer_doc = document_from_source(
        "designer", "canvas-document", "Synthetic designer canvas", designer_source,
        designer_editor)
    designer_id = designer_doc["document_id"]
    designer_changed = json.loads(json.dumps(designer_doc["editor_json"]))
    designer_attrs = designer_changed.setdefault("attrs", {})
    designer_attrs["archeaxis_canvas_positions"] = {
        "schema": "archeaxis.canvas-positions/v1",
        "source_id": designer_source["source_id"],
        "source_revision": designer_source["sha256"],
        "positions": [{"node_id": "first", "x": -40, "y": 15}],
    }
    designer_attrs["archeaxis_canvas_node_sizes"] = {
        "schema": "archeaxis.canvas-node-sizes/v1",
        "source_id": designer_source["source_id"],
        "source_revision": designer_source["sha256"],
        "sizes": [{"node_id": "first", "width": 360, "height": 120}],
    }
    status, designer_v2 = call("designer", "canvas V2 draft", "PUT",
                               f"/api/v1/documents/{designer_id}/draft",
                               {"expected_version": 1,
                                "editor_json": designer_changed}, expect=200)
    check("designer_canvas_v2", designer_v2.get("version") == 2)
    status, designer_export = call("designer", "canvas export", "GET",
                                   f"/api/v1/documents/{designer_id}/export?format=canvas",
                                   expect=200)
    files = {item.get("path"): item.get("content") for item in designer_export.get("files", [])}
    raw_export = files.get("document.canvas")
    if not raw_export:
        raise CoreFailure(f"designer: canvas export file missing: keys={list(files)}")
    exported = json.loads(raw_export)
    exported_nodes = {node["id"]: node for node in exported.get("nodes", [])}
    check("canvas_export_merges_edits_and_preserves_unknowns",
          exported.get("plugin:root") == DESIGNER_CANVAS["plugin:root"]
          and exported_nodes["first"]["x"] == -40
          and exported_nodes["first"]["width"] == 360
          and exported_nodes["first"].get("plugin:node") == {"preserve": True}
          and exported_nodes["second"]["text"] == "Synthetic accessibility note"
          and exported.get("edges", [{}])[0].get("plugin:edge") == [1, 2],
          {"node_ids": sorted(exported_nodes), "format": designer_export.get("format")})
    check("canvas_export_format", designer_export.get("format") == "canvas")
    status, designer_v1_read = call("designer", "canvas V1 readback", "GET",
                                    f"/api/v1/documents/{designer_id}/versions/1",
                                    expect=200)
    check("designer_canvas_v1_unchanged", designer_v1_read == designer_doc)
    bad_editor = json.loads(json.dumps(designer_changed))
    bad_editor["attrs"]["archeaxis_canvas_positions"]["source_revision"] = "f" * 64
    status, _ = call("designer", "stale source revision canvas refused", "PUT",
                     f"/api/v1/documents/{designer_id}/draft",
                     {"expected_version": 2, "editor_json": bad_editor})
    check("stale_canvas_source_refused", status == 400, {"status": status})
    status, _ = call("designer", "stale canvas expected_version refused", "PUT",
                     f"/api/v1/documents/{designer_id}/draft",
                     {"expected_version": 1, "editor_json": designer_changed})
    check("stale_canvas_version_refused", status == 409, {"status": status})
    probe("designer", "canvas V1", f"/api/v1/documents/{designer_id}/versions/1")
    probe("designer", "canvas V2", f"/api/v1/documents/{designer_id}")
    probe("designer", "canvas export",
          f"/api/v1/documents/{designer_id}/export?format=canvas")
    current["ids"]["designer_canvas_document_id"] = designer_id
    current["status"] = "PASS_BACKEND_SYNTHETIC"

    # --------------------------------------------------------- restart readback
    before_restart = {
        "roles": {role_id: entry["status"] for role_id, entry in roles.items()},
        "probe_count": len(restart_probes),
    }
    core.stop()
    core.start(timeout=60.0)
    steps.append({"role": "restart", "label": "Core restarted on same workspace",
                  "method": "PROCESS", "path": "", "status": 200})
    status, version_after = core.request("GET", "/api/v1/system/version")
    if status != 200:
        raise CoreFailure(f"restart: system version read failed: {status}")
    restarted: list[dict] = []
    for item in restart_probes:
        status, payload = core.request("GET", item["path"], token=token_for[item["token"]])
        digest = stable_digest(payload)
        equal = status == 200 and digest == item["baseline_sha256"] and payload == item["baseline"]
        restarted.append({"role": item["role"], "label": item["label"],
                          "status": status, "equal": equal,
                          "baseline_sha256": item["baseline_sha256"],
                          "after_sha256": digest})
        if not equal:
            raise CoreFailure(
                f"restart readback changed for {item['role']}/{item['label']}: {status}"
            )
    restart_result = {"probes": restarted,
                      "equal_count": len(restarted),
                      "total": len(restart_probes),
                      "all_equal": all(item["equal"] for item in restarted),
                      "schema_version_info": version_after.get("runtime")}
    # Graceful human shutdown of the restarted Core so the SQLite WAL is drained and
    # no synthetic Core process is left running after the journey.
    status, shutdown = core.request("POST", "/api/v1/system/shutdown",
                                    {"session_id": core.session_id})
    if status != 202 or shutdown.get("state") != "draining":
        raise CoreFailure(f"restart: graceful shutdown not accepted: {status} {shutdown}")
    process = core.proc
    assert process is not None
    try:
        exit_code = process.wait(timeout=30)
    except Exception as error:  # noqa: BLE001 - recorded as the observed failure
        core.stop()
        raise CoreFailure(f"restart: Core did not exit after graceful shutdown: {error}") from error
    core.proc = None
    steps.append({"role": "restart", "label": "graceful shutdown after restart readback",
                  "method": "PROCESS", "path": "", "status": exit_code})
    if exit_code != 0:
        raise CoreFailure(f"restart: graceful shutdown exited with {exit_code}")
    restart_result["graceful_exit_code"] = exit_code
    return {"restart": restart_result, "before_restart": before_restart}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--core-exe", required=True, type=Path)
    parser.add_argument("--workspace-dir", required=True, type=Path)
    parser.add_argument("--python", type=Path, default=None)
    parser.add_argument("--receipt", type=Path, default=None)
    parser.add_argument("--build-receipt", type=Path, default=None,
                        help="optional dev.py --qualify-core-build execution.json to bind")
    args = parser.parse_args(argv)

    core_exe = args.core_exe.resolve()
    workspace = args.workspace_dir.resolve()
    python = (args.python or Path(sys.executable)).resolve()
    if not core_exe.is_file():
        print(f"core binary not found: {core_exe}", file=sys.stderr)
        return 2
    if not python.is_file():
        print(f"python interpreter not found: {python}", file=sys.stderr)
        return 2
    workspace.mkdir(parents=True, exist_ok=True)
    machine_worker = workspace / "synthetic_machine_answer.py"
    machine_worker.write_text(MACHINE_WORKER, encoding="utf-8")

    receipt: dict = {
        "schema": "aaos.seven-role-backend-journey/v1",
        "executed_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "status": "RUNNING",
        "evidence_level": "REAL_CORE_PROCESS_HTTP_SYNTHETIC_FIXTURES",
        "core_exe": file_identity(core_exe),
        "core_build_binding": (build_binding(args.build_receipt, file_identity(core_exe)["sha256"])
                               if args.build_receipt is not None else None),
        "source": source_identity(),
        "environment": {
            "python": str(python),
            "python_version": platform.python_version(),
            "platform": platform.platform(),
            "archeaxis_python": os.environ.get("ARCHEAXIS_PYTHON", ""),
        },
        "workspace_db": str((workspace / "workspace.sqlite").resolve().relative_to(ROOT)),
        "workspace": str(workspace.relative_to(ROOT)),
        "fixtures": {
            "student_textbook_sha256": sha256_bytes(STUDENT_TEXTBOOK),
            "industry_sop_v1_sha256": sha256_bytes(SOP_V1),
            "expert_evidence_a_sha256": sha256_bytes(EXPERT_EVIDENCE_A),
            "expert_evidence_b_sha256": sha256_bytes(EXPERT_EVIDENCE_B),
            "scholar_cited_sha256": sha256_bytes(RESEARCH_CITED),
            "scholar_unrelated_sha256": sha256_bytes(RESEARCH_UNRELATED),
            "scientist_dataset_sha256": sha256_bytes(SCIENTIST_DATASET),
            "engineer_log_sha256": sha256_bytes(ENGINEER_LOG),
            "designer_canvas_sha256": sha256_bytes(
                json.dumps(DESIGNER_CANVAS, separators=(",", ":")).encode("utf-8")),
            "machine_worker_sha256": sha256_bytes(MACHINE_WORKER.encode("utf-8")),
        },
        "steps": [],
        "roles": {},
        "boundary": BOUNDARY,
    }
    core = RoleCore(core_exe, workspace, python, machine_worker)
    try:
        core.start(timeout=60.0)
        receipt["steps"].append({"role": "setup", "label": "Core cold start ready",
                                 "method": "PROCESS", "path": "", "status": 200})
        status, version = core.request("GET", "/api/v1/system/version")
        if status != 200:
            raise CoreFailure(f"system version read failed: {status}")
        receipt["system_version"] = {
            "runtime": version.get("runtime"), "sqlite_version": version.get("sqlite_version")}
        result = run_journey(core, receipt)
        receipt["restart"] = result["restart"]
        receipt["before_restart"] = result["before_restart"]
        receipt["status"] = "PASS_BACKEND_SYNTHETIC_WITH_GAPS"
    except Exception as error:  # noqa: BLE001 - recorded as the observed failure
        receipt["status"] = "FAIL"
        receipt["error"] = f"{type(error).__name__}: {error}"
        for entry in (receipt.get("roles") or {}).values():
            if entry.get("status") == "RUNNING":
                entry["status"] = "FAIL"
        try:
            core.stop()
        except Exception as cleanup:  # noqa: BLE001
            receipt["cleanup_error"] = str(cleanup)
    finally:
        try:
            core.stop()
        except Exception as cleanup:  # noqa: BLE001
            receipt["cleanup_error"] = str(cleanup)
        db = workspace / "workspace.sqlite"
        receipt["workspace_db_exists"] = db.is_file()
        receipt["workspace_db_bytes"] = db.stat().st_size if db.is_file() else 0
        receipt["ended_at"] = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
        text = json.dumps(receipt, ensure_ascii=False, indent=2) + "\n"
        if args.receipt is not None:
            args.receipt.parent.mkdir(parents=True, exist_ok=True)
            args.receipt.write_text(text, encoding="utf-8")
        print(json.dumps({
            "status": receipt["status"],
            "receipt": str(args.receipt) if args.receipt else None,
            "roles": {role_id: entry.get("status") for role_id, entry in
                      (receipt.get("roles") or {}).items()},
            "restart_probes": (receipt.get("restart") or {}).get("equal_count"),
            "error": receipt.get("error"),
        }, ensure_ascii=False))
    return 0 if receipt["status"] == "PASS_BACKEND_SYNTHETIC_WITH_GAPS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
