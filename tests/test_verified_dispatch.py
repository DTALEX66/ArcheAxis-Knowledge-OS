"""Unit fixtures for the opt-in review lane. These are not model trial scores."""
import copy
import importlib.util
from pathlib import Path

import pytest


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


ROOT = Path(__file__).resolve().parents[1]
MACHINE = ROOT / "services/python-workers/machine"
worker = load("allocation_worker", MACHINE / "worker_machine_answer.py")
tool = load("allocation", MACHINE / "verified_dispatch.py")

CONTEXT = (
    "Whole order policy. Filter to approved=Y. Descending priority, then smaller arrival, "
    "then alphabetical ID. Cost = 3 + pages * copies. Include an exact fit. "
    "Skip an unaffordable order and continue. Never split or revisit an order.\n"
)
BATCH = (
    "Budget: 17 sheets\nID,approved,priority,arrival,pages,copies\n"
    "EAST,Y,2,7,2,2\nDENIED,N,9,0,1,1\nSOUTH,Y,9,2,9,2\n"
    "WEST,Y,2,7,1,3\nNORTH,Y,2,1,2,1\nTAIL,Y,1,1,1,2"
)
GRANT = {"document_id": "grant-demo", "version": 2, "content_sha256": "a" * 64,
         "purpose": "unit test only"}
BOUND = tool.Binding("k-demo", tool.sha(CONTEXT), GRANT, "model-demo", 3)
REVIEW = {**dict.fromkeys(tool.FLAGS, True), "setup_per_order": 3,
          "cost_quote": "3 + pages * copies",
          "explanation": "Skip the first order because it exceeds the budget. Keep checking later ones."}


def candidate(text, question, *, review=False):
    proof = {"knowledge_id": BOUND.knowledge_id, "purpose": GRANT["purpose"],
             "schema": "archeaxis.context-grant/v1", "consumer": "local-machine",
             "operations": ["answer"], "state": "granted", "expires_at": None}
    record = {
        "schema": "archeaxis.machine-answer/v1", "authority": "candidate",
        "answer_id": "review-demo" if review else "first-demo",
        "knowledge_id": BOUND.knowledge_id, "question": question,
        "context_authorization": {**GRANT, "authorization": proof, "checked_at": 30,
                                  "current_permission_valid": True, "operation": "answer"},
        "request": {"context_grant": dict(GRANT), "knowledge_id": BOUND.knowledge_id,
                    "question": question, "context_sha256": BOUND.context_sha256},
        "answer": {"answer": text, "text": text, "answer_policy": "grounded",
                   "finish_reason": "stop", "answer_source": "content", "truncated": False,
                   "model": BOUND.model, "requested_model": BOUND.model, "observed_model": BOUND.model},
    }
    if review:
        record["request"]["response_format"] = tool.REVIEW_FORMAT
        record["answer"].update(response_format=tool.REVIEW_FORMAT, format_validation="VALID")
    return record


def pair():
    solo = candidate("incorrect model candidate", BATCH)
    request = tool.prepare(solo, BOUND, BATCH)
    payload = tool.read_review(CONTEXT, request, "grounded", tool.REVIEW_FORMAT)
    answer = candidate(tool.encode(REVIEW), request, review=True)
    answer["answer"]["verified_dispatch"] = tool.receipt(CONTEXT, payload, tool.encode(REVIEW))
    return solo, answer


def test_whole_order_replay_with_ties_exclusion_skip_and_exact_fit():
    budget, rows = tool.read_batch(BATCH)
    ledger = tool.allocate(budget, rows, 3)
    assert ledger == {"events": [
        {"id": "SOUTH", "cost": 21, "selected": False, "balance": 17},
        {"id": "NORTH", "cost": 5, "selected": True, "balance": 12},
        {"id": "EAST", "cost": 7, "selected": True, "balance": 5},
        {"id": "WEST", "cost": 6, "selected": False, "balance": 5},
        {"id": "TAIL", "cost": 5, "selected": True, "balance": 0},
    ], "remaining": 0}
    tool.verify(budget, rows, 3, ledger)
    assert tool.allocate(0, rows, 7)["remaining"] == 0
    assert tool.allocate(18, [row for row in rows if not row.approved], 3) == {
        "events": [], "remaining": 18}


@pytest.mark.parametrize("mutation", ["missing", "duplicate", "denied", "order", "price",
                                       "skip", "balance", "final", "boolean"])
def test_independent_validator_rejects_bad_ledgers(mutation):
    budget, rows = tool.read_batch(BATCH)
    ledger = tool.allocate(budget, rows, 3)
    lines = ledger["events"]
    if mutation == "missing":
        lines.pop()
    elif mutation == "duplicate":
        lines[2]["id"] = lines[1]["id"]
    elif mutation == "denied":
        lines[0]["id"] = "DENIED"
    elif mutation == "order":
        lines[2], lines[3] = lines[3], lines[2]
    elif mutation == "price":
        lines[0]["cost"] += 1  # Still too expensive; a final balance check alone misses this.
    elif mutation == "skip":
        lines[4].update(selected=False, balance=5)
        ledger["remaining"] = 5
    elif mutation == "balance":
        lines[0]["balance"] = 11
    elif mutation == "boolean":
        ledger["remaining"] = False
    else:
        ledger["remaining"] = 3
    with pytest.raises(ValueError):
        tool.verify(budget, rows, 3, ledger)


@pytest.mark.parametrize(("old", "new"), [
    ("Budget: 17 sheets", "estimate about 17 sheets"),
    ("Budget: 17 sheets", "Budget: 17 sheets. Budget: 20 sheets"),
    ("Budget: 17 sheets", "Budget: 17 sheets except weekends"),
    ("17 sheets", "-17 sheets"), ("17 sheets", "17.5 sheets"),
    ("approved", "priority"), ("DENIED,N", "DENIED,yes"), ("TAIL,Y", "EAST,Y"),
    ("EAST,Y", "=EAST,Y"), ("9,2,9,2", "9,2,0,2"), ("9,2,9,2", "9,2,2e4,2"),
    ("9,2,9,2", "9,2,1000001,2"), ("9,2,9,2", "9,2,9,2,1"),
])
def test_no_guessing_missing_or_ambiguous_constraints(old, new):
    with pytest.raises(ValueError):
        tool.read_batch(BATCH.replace(old, new))


@pytest.mark.parametrize("field", ["task", "model", "grant", "knowledge", "context", "expired",
                                  "revoked", "missing", "version", "scope", "operation", "duplicate",
                                  "invalid_clock", "asset", "format", "result"])
def test_no_consumption_on_identity_authorization_or_readback_drift(field):
    solo, review = pair()
    authorization = review["context_authorization"]
    if field == "task":
        solo["answer_id"] = "different"
    elif field == "model":
        review["answer"]["observed_model"] = "changed"
    elif field == "grant":
        review["request"]["context_grant"]["purpose"] = "different"
    elif field == "knowledge":
        solo["knowledge_id"] = "other"
    elif field == "context":
        review["request"]["context_sha256"] = "b" * 64
    elif field == "expired":
        authorization["current_permission_valid"] = False
    elif field == "invalid_clock":
        authorization["authorization"]["expires_at"] = 30
    elif field == "revoked":
        authorization["authorization"]["state"] = "revoked"
    elif field == "missing":
        del solo["context_authorization"]
    elif field == "version":
        authorization["version"] = 1
    elif field == "scope":
        authorization["authorization"]["operations"] = ["retest"]
    elif field == "operation":
        authorization["operation"] = "retest"
    elif field == "duplicate":
        review["answer_id"] = solo["answer_id"]
    elif field == "asset":
        review["request"]["asset_context"] = {}
    elif field == "format":
        review["answer"]["format_validation"] = "INVALID"
    else:
        review["answer"]["verified_dispatch"]["ledger"]["remaining"] = 1
    with pytest.raises(ValueError):
        tool.consume(solo, review, BOUND, BATCH, CONTEXT)


@pytest.mark.parametrize("bad", [{"setup_per_order": 2}, {"exact_fit": False}, {"id_ascending": False},
                                {"cost_quote": "made-up pages times copies"}, {"explanation": " "},
                                {"applicable": False}, {"approved_only": 1}])
def test_unsubstantiated_model_interpretation_is_not_a_success(bad):
    solo, review = pair()
    payload = tool.read_review(CONTEXT, review["question"], "grounded", tool.REVIEW_FORMAT)
    text = tool.encode({**REVIEW, **bad})
    result = tool.receipt(CONTEXT, payload, text)
    assert result["status"] == "REVIEW_REQUIRED" and "ledger" not in result
    review["answer"].update(answer=text, text=text, verified_dispatch=result)
    with pytest.raises(ValueError):
        tool.consume(solo, review, BOUND, BATCH, CONTEXT)


def test_worker_only_activates_on_bound_explicit_second_request(tmp_path, monkeypatch):
    solo, review = pair()
    before = copy.deepcopy(solo)
    path = tmp_path / "rule.txt"
    path.write_bytes(CONTEXT.encode())
    calls = []
    monkeypatch.setattr(worker, "_endpoint", lambda: {"base": worker.OPENAI_BASE, "protocol": "openai"})
    monkeypatch.setattr(worker, "_env", lambda _: "")

    def call(endpoint, model, prompt, timeout, tokens, response_format=None):
        calls.append(prompt)
        return (tool.encode(REVIEW) if response_format else "unchanged", "stop", model, "content")

    monkeypatch.setattr(worker, "_call", call)
    ordinary = worker.extract(path, BATCH, model=BOUND.model)
    assert ordinary["answer"] == "unchanged" and "verified_dispatch" not in ordinary
    request = review["question"]
    for invalid in [request + "\n", request.replace("SOUTH", "DIFFERENT"),
                    request.replace('"remaining":0', '"remaining":42'),
                    request.replace(BOUND.context_sha256, "c" * 64)]:
        with pytest.raises(ValueError):
            worker.extract(path, invalid, model=BOUND.model, response_format=tool.REVIEW_FORMAT)
    with pytest.raises(ValueError):
        worker.extract(path, request, model=BOUND.model, answer_policy="companion_general",
                       response_format=tool.REVIEW_FORMAT)
    with pytest.raises(ValueError):
        worker.extract(path, request, model=BOUND.model)
    assert len(calls) == 1
    review["answer"] = worker.extract(path, request, model=BOUND.model, response_format=tool.REVIEW_FORMAT)
    assert len(calls) == 2 and "incorrect model candidate" not in calls[-1]
    assert all(value not in calls[-1] for value in (BOUND.context_sha256, "candidate_sha256", BATCH))
    assert "SOUTH 21 skip" in calls[-1] and "TAIL 5 take" in calls[-1]
    assert review["answer"]["verified_dispatch"]["projection"] == "policy-review/v2"
    assert review["answer"]["answer"] == review["answer"]["text"] == tool.encode(REVIEW)
    assert tool.consume(solo, review, BOUND, BATCH, CONTEXT)["remaining"] == 0
    assert solo == before
    assert review["answer"]["loss_receipt"]["params"]["authority"] == "candidate"


@pytest.mark.parametrize("change", [
    ("3 +", "13 +"), ("approved=Y", "approved=N"), ("Descending priority", "Ascending priority"),
    ("exact fit", "approximation"), ("continue", "stop"), ("* copies", "/ copies"),
    ("policy.", "policy. Charge a surcharge."), ("alphabetical ID", "reverse ID"),
])
def test_nonmatching_policy_cannot_activate_tool_even_under_a_new_digest(change):
    context = CONTEXT.replace(*change)
    assert context != CONTEXT
    binding = BOUND._replace(context_sha256=tool.sha(context))
    solo = candidate("candidate", BATCH)
    solo["request"]["context_sha256"] = binding.context_sha256
    with pytest.raises(ValueError):
        review = tool.prepare(solo, binding, BATCH)
        tool.read_review(context, review, "grounded", tool.REVIEW_FORMAT)


@pytest.mark.parametrize("drift", ["in_flight", "extra", "changed", "retest", "terminal", "attempt"])
def test_recovery_claim_accepts_only_a_bound_terminal_failure(drift):
    trial = load("dispatch_trial", ROOT / "scripts/probes/verified_dispatch_trial.py")
    completed = [{"answer_id": f"answer-{i}", "request": {"question": str(i)}} for i in range(4)]
    common = {"schema": "archeaxis.machine-execution-claim/v1", "attempt": 1, "max_attempts": 3}
    claims = {"machine_execution_claim_" + tool.sha(item["answer_id"]):
              {**common, "state": "IN_FLIGHT", "request_sha256": tool.sha(tool.encode(item["request"]))}
              for item in completed[:3]}
    retest = completed[3]
    retest["request"].update(retest_of="previous", response_format_sha256="f" * 64)
    retest.update(retest_of="previous", execution_request={"timeout_s": 120, "request": dict(retest["request"])})
    core = {"operation": "retest", "request": {
        "question": "3", "retest_of": "previous", "timeout_s": 120,
        "asset_context_grant": None, "client_request_id": None,
    }}
    key = "machine_execution_claim_" + tool.sha("retest_input_" + tool.sha(tool.encode(core)))
    claims[key] = {**common, "state": "IN_FLIGHT",
                   "request_sha256": tool.sha(tool.encode(retest["execution_request"]))}
    retry_id = "answer_req_" + tool.sha("dispatch-review-original")
    failure = {"schema": "archeaxis.machine-execution-failed/v1", "operation": "answer",
               "reason_code": "machine failure: MODEL_CALL_TIMEOUT", "answer_published": False,
               "attempt": 1, "max_attempts": 3, "client_request_id": "dispatch-review-original",
               "request_sha256": "c" * 64, "audit_task_id": "failure_" + tool.sha(retry_id + ":1")}
    retry = {**common, "state": "KNOWN_FAILURE", "request_sha256": failure["request_sha256"],
             "terminal_task_id": failure["audit_task_id"]}
    claims["machine_execution_claim_" + tool.sha(retry_id)] = retry
    trial.check_claims(claims, completed, failure)
    if drift == "in_flight":
        retry["state"] = "IN_FLIGHT"
    elif drift == "extra":
        claims["extra"] = copy.copy(retry)
    elif drift == "changed":
        completed[0]["request"]["question"] = "another"
    elif drift == "retest":
        retest["request"]["retest_of"] = "someone-else"
    elif drift == "terminal":
        retry["terminal_task_id"] = "unrelated"
    else:
        retry["attempt"] = 2
    with pytest.raises(ValueError):
        trial.check_claims(claims, completed, failure)
