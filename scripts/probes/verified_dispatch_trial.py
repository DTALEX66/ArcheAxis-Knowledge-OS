"""Read-only identity check for the interrupted, preserved whole-order trial.

No runtime setup, new requests, recovery writes or model-specific acceptance.
"""
from __future__ import annotations

import hashlib
import json


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def check_claims(claims, completed, failure):
    """Allow precisely one terminal Core failure plus the four durable answers.

    Successful operations can keep their original claim marker. Require the
    matching, separately stored task and exact request hash for each of them.
    """
    require(failure.get("schema") == "archeaxis.machine-execution-failed/v1"
            and failure.get("reason_code") == "machine failure: MODEL_CALL_TIMEOUT"
            and failure.get("operation") == "answer" and failure.get("answer_published") is False
            and failure.get("attempt") == 1 and failure.get("max_attempts") == 3
            and failure.get("client_request_id") == "dispatch-review-original",
            "no known terminal first review timeout")
    expected = {}
    for body in completed:
        request_hash = sha(encode(body.get("execution_request", body["request"])))
        ident = body["answer_id"]
        if "retest_of" in body:
            # Core binds a retest to context_refusal::retest_request, independent
            # of the mutable context's execution fingerprint (colearning.rs).
            request = dict(body["request"])
            request.pop("response_format_sha256", None)
            request.setdefault("asset_context_grant", None)
            request.update(client_request_id=None, timeout_s=body["execution_request"]["timeout_s"])
            ident = "retest_input_" + sha(encode({"operation": "retest", "request": request}))
        expected["machine_execution_claim_" + sha(ident)] = request_hash
    retry_id = "answer_req_" + sha(failure["client_request_id"])
    retry_key = "machine_execution_claim_" + sha(retry_id)
    require(len(expected) == 4 and set(claims) == set(expected) | {retry_key}
            and all(claim.get("schema") == "archeaxis.machine-execution-claim/v1"
                    and claim.get("attempt") == 1 and claim.get("max_attempts") == 3
                    for claim in claims.values()), "unknown prior execution")
    for key, fingerprint in expected.items():
        require(claims[key].get("state") == "IN_FLIGHT" and claims[key].get("request_sha256") == fingerprint,
                "unbound prior completion")
    retry = claims[retry_key]
    require(retry.get("state") == "KNOWN_FAILURE" and retry.get("request_sha256") == failure["request_sha256"]
            and retry.get("terminal_task_id") == failure["audit_task_id"] == "failure_" + sha(retry_id + ":1"),
            "in-flight or unconfirmed request cannot be resumed")
