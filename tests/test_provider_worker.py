"""Isolated protocol and consent tests. Synthetic responses are not model qualifications."""
import copy
import hashlib
import importlib.util
import io
import json
import socket
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest


WORKER = Path(__file__).resolve().parents[1] / "services/python-workers/machine/provider_worker.py"
spec = importlib.util.spec_from_file_location("tested_provider_worker", WORKER)
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)
wire = worker.wire
MODEL = "model-test"
PROTOCOLS = ("openai", "openai-buffered", "openai-responses", "anthropic", "gemini", "ollama")
ENDPOINTS = {"openai": "http://127.0.0.1:1234", "ollama": "http://[::1]:11434"}
CLOUD = "https://models.synthetic.dev"
SAMPLE = b"synthetic-authority-test-only"
REFERENCE = "aak_cred_" + "a"*32
REQUEST = {"workspace_id": "1"*32, "restore_epoch": "initial", "revision": 3,
           "profile_id": "model1", "operation": "inference", "request_id": "req1",
           "external_confirmed": True, "usage_confirmed": True}


@pytest.fixture(autouse=True)
def no_real_connections(monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail("provider tests may not contact real services")
    monkeypatch.setattr(socket, "getaddrinfo", forbidden)
    monkeypatch.setattr(socket, "create_connection", forbidden)
    monkeypatch.setattr(socket.socket, "connect", forbidden)


def frame(protocol="openai-buffered", feature="text", *, private=False):
    local = protocol in ENDPOINTS and not private
    auth = worker.AUTH.get(protocol, "none")
    endpoint = "https://192.168.0.5:8443/v1" if private else ENDPOINTS.get(protocol, CLOUD)
    profile = {"protocol": protocol, "endpoint": endpoint, "credential_ref": None if auth == "none" else REFERENCE}
    provider = {**profile, "name": "Provider", "destination": "local" if local else "self_hosted" if private else "cloud",
                "auth": auth}
    return {"schema": "archeaxis.model-probe/v1", "request": {**REQUEST, "feature": feature},
            "profile": {**profile, "model": MODEL, "timeout_s": 9, "max_tokens": 512}, "provider": provider,
            "options": {"provider_id": "p1", "name": "Model", "context_tokens": 4096, "concurrency": 1,
                        "capabilities": ["text", "tools", "stream", "structured"], "parameters": {"temperature": 0.2}}}


def material(protocol="openai-buffered", research=True, **kw):
    cfg = frame(protocol, **kw)
    text = "Fixed research note·样本"
    digest = hashlib.sha256(text.encode()).hexdigest()
    reference = {"kind": "document", "document_id": "doc1", "version": 7, "content_sha256": "f"*64, "block_id": None}
    proof = {"material": reference, "selection": None, "provenance": {"source_id": None, "source_revision": None},
             "context_sha256": digest, "bytes": len(text.encode()), "authority": "unverified_material"}
    identity = {"workspace_id": REQUEST["workspace_id"], "restore_epoch": "initial"}
    resolved = {**identity, "schema": "archeaxis.resolved-model/v1", "profile_id": REQUEST["profile_id"],
                "configuration_revision": REQUEST["revision"], "configuration_sha256": "c"*64,
                "purpose": "research" if research else "material", "lane": "fast", "profile": cfg["profile"],
                "options": cfg["options"], "provider": copy.deepcopy(cfg["provider"])}
    req = {"request_id": "req2", "question": "Explain this item", "material": dict(reference),
           "model_configuration": resolved, "purpose": "Study the selected passage", "model": MODEL,
           "cloud_upload_confirmed": True, "cloud_unknown_cost_confirmed": True, "execution_mode": "async",
           "max_tokens": 128, "timeout_s": 8, "selection": None, "preview": False, "confirmed_plan_sha256": None}
    if research:
        req["model_purpose"] = "research"
    plan = {**identity, "schema": "archeaxis.material-question-plan/v1", "request": req, "context": proof,
            "destination_candidates": [cfg["profile"]["endpoint"]],
            "destination": worker.SCOPE[cfg["provider"]["destination"]]}
    return {"plan": plan, "context": text, "provider": cfg["provider"]}


def response(protocol, feature="text", text="OK"):
    if feature == "structured":
        text = '{"answer":"OK"}'
    tool = feature == "tools"
    action = {"name": "ack", "arguments": '{"answer":"OK"}'}
    if protocol in wire.CHAT:
        message = {"tool_calls": [{"function": action, "type": "function"}]} if tool else {"content": text}
        return {"model": MODEL, "choices": [{"message": message, "finish_reason": "tool_calls" if tool else "stop"}],
                "usage": {"prompt_tokens": 2, "completion_tokens": 3}}
    if protocol == "openai-responses":
        output = {**action, "type": "function_call"} if tool else {
            "role": "assistant", "type": "message", "content": [{"type": "output_text", "text": text}]}
        return {"model": MODEL, "output": [output], "status": "completed", "usage": {"input_tokens": 2, "output_tokens": 3}}
    if protocol == "anthropic":
        block = {"type": "tool_use", "name": "ack", "input": {"answer": "OK"}} if tool else {"type": "text", "text": text}
        return {"model": MODEL, "stop_reason": "tool_use" if tool else "end_turn", "content": [block],
                "usage": {"input_tokens": 2, "output_tokens": 3}}
    if protocol == "gemini":
        part = {"functionCall": {"name": "ack", "args": {"answer": "OK"}}} if tool else {"text": text}
        return {"modelVersion": MODEL, "candidates": [{"finishReason": "STOP", "content": {"parts": [part]}}],
                "usageMetadata": {"promptTokenCount": 2, "candidatesTokenCount": 3}}
    message = {"tool_calls": [{"function": {"name": "ack", "arguments": {"answer": "OK"}}}]} if tool else {"content": text}
    return {"model": MODEL, "message": message, "done": True, "done_reason": "stop", "prompt_eval_count": 2, "eval_count": 3}


def events(protocol, partial=False):
    if protocol in wire.CHAT:
        parts = [{"model": MODEL, "choices": [{"delta": {"content": "OK"}, "finish_reason": "stop"}]}, "[DONE]"]
    elif protocol == "openai-responses":
        parts = [{"type": "response.created", "response": {"model": MODEL}},
                 {"type": "response.output_text.delta", "delta": "OK"},
                 {"type": "response.completed", "response": response(protocol)}]
    elif protocol == "anthropic":
        parts = [{"type": "message_start", "message": {"model": MODEL}},
                 {"type": "content_block_start", "content_block": {"type": "text"}},
                 {"type": "content_block_delta", "delta": {"type": "text_delta", "text": "OK"}},
                 {"type": "content_block_stop"}, {"type": "message_delta", "delta": {"stop_reason": "end_turn"}},
                 {"type": "message_stop"}]
    elif protocol == "gemini":
        first = response(protocol, text="O")
        del first["candidates"][0]["finishReason"]
        parts = [first, response(protocol, text="K")]
    else:
        parts = [{"model": MODEL, "message": {"content": "O"}, "done": False}, response(protocol, text="K")]
    if partial:
        parts.pop()
    if protocol == "ollama":
        return b"".join(wire.encoded(p)+b"\n" for p in parts)
    return b"".join(b"data: " + (b"[DONE]" if p == "[DONE]" else wire.encoded(p)) + b"\r\n\r\n" for p in parts)


class Exchange:
    def __init__(self, *replies):
        self.replies = list(replies)
        self.calls, self.refs = [], []
        self.preflights=[]
        self.preflight=False
        self.local_metadata={"models":[{"name":MODEL,"size":1000,"digest":"a"*64}]}
        self.secret = bytearray(SAMPLE)
        self.cancel = False
        self.status = 200

    def resolve(self, reference):
        self.refs.append(reference)
        return self.secret

    def send(self, conn, url, body, headers, media, remaining):
        assert 0 < remaining <= 9
        if self.preflight and url.endswith("/api/tags") and body is None:
            self.preflights.append((url,body,dict(headers)))
            return SimpleNamespace(status=200,url=url,headers={"content-type":media},body=wire.encoded(self.local_metadata))
        self.calls.append((url, json.loads(body) if body else None, dict(headers)))
        reply = self.replies.pop(0)
        body = reply if type(reply) is bytes else wire.encoded(reply)
        return SimpleNamespace(status=self.status, url=url, headers={"content-type": media}, body=body)

    def run(self, payload):
        request=payload.get("request",{})
        self.preflight=(payload.get("profile",{}).get("protocol")=="ollama" and request.get("operation")=="inference") or (payload.get("plan",{}).get("request",{}).get("model_configuration",{}).get("profile",{}).get("protocol")=="ollama")
        return worker.run(io.BytesIO(wire.encoded(payload)), send=self.send, resolver=self.resolve,
                          cancelled=lambda: self.cancel)


@pytest.mark.parametrize("protocol", PROTOCOLS)
@pytest.mark.parametrize("feature", ["text", "structured", "tools", "stream"])
def test_probe_validates_the_selected_feature_and_reports_only_observed_fields(protocol, feature):
    exchange = Exchange(events(protocol) if feature == "stream" else response(protocol, feature))
    receipt = exchange.run(frame(protocol, feature))
    assert receipt["status"] == "INFERENCE_PASSED" and receipt["observed_model"] == MODEL
    assert receipt["models"] == [] and SAMPLE not in wire.encoded(receipt) and "answer" not in receipt
    assert len(exchange.calls) == 1
    url, body, headers = exchange.calls[0]
    assert "Reply with OK." in str(body) and "0.2" in str(body)
    assert SAMPLE.decode() not in url + str(body) and REFERENCE not in str(body)
    if protocol not in ENDPOINTS:
        assert exchange.refs == [REFERENCE] and not any(exchange.secret)
        assert SAMPLE.decode() in str(headers)
    else:
        assert not exchange.refs and "Authorization" not in headers
    if feature != "stream":
        assert receipt["usage"] == {"input_tokens": 2, "output_tokens": 3}
    if feature == "structured":
        assert "answer" in str(body) and "tools" not in body
    if feature == "tools":
        assert "ack" in str(body["tools"])
    if protocol == "gemini":
        assert url.startswith(CLOUD + "/v1beta/models/" + MODEL + ":") and "x-goog-api-key" in headers
    elif protocol == "anthropic":
        assert url == CLOUD + "/v1/messages" and "anthropic-version" in headers
    else:
        suffix = {"ollama": "/api/chat", "openai-responses": "/v1/responses"}.get(protocol, "/v1/chat/completions")
        assert url == ENDPOINTS.get(protocol, CLOUD) + suffix


@pytest.mark.parametrize("protocol", PROTOCOLS)
def test_provisional_stream_content_cannot_pass_without_a_clean_terminal_event(protocol):
    exchange = Exchange(events(protocol, partial=True))
    with pytest.raises(worker.ProviderError, match="INCOMPLETE"):
        exchange.run(frame(protocol, "stream"))


@pytest.mark.parametrize("protocol", PROTOCOLS)
@pytest.mark.parametrize("research", [False, True])
def test_material_and_research_use_only_the_approved_content(protocol, research):
    arg = material(protocol, research)
    exchange = Exchange(response(protocol, text="Candidate"))
    receipt = exchange.run(arg)
    assert receipt["answer"] == "Candidate" and receipt["authority"] == "candidate"
    assert receipt["grants_knowledge_acceptance"] is False and receipt["cost_status"] == "UNKNOWN"
    assert receipt["plan_sha256"] == hashlib.sha256(wire.encoded(arg["plan"])).hexdigest()
    body = wire.encoded(exchange.calls[0][1]).decode()
    assert arg["context"] in body and arg["plan"]["request"]["question"] in body
    assert "doc1" not in body and "context_sha256" not in body and REQUEST["workspace_id"] not in body


@pytest.mark.parametrize("field", ["purpose", "profile", "provider", "consent", "fee", "material", "context",
                                    "destination", "preview", "async", "scope", "timeout", "selection", "feature"])
def test_mismatched_material_is_refused_before_resolving_credentials(field):
    payload = material()
    plan, req = payload["plan"], payload["plan"]["request"]
    config = req["model_configuration"]
    if field == "purpose":
        config["purpose"] = "material"
    elif field == "profile":
        config["profile"]["model"] = "other"
    elif field == "provider":
        payload["provider"]["endpoint"] = CLOUD + "/changed"
    elif field == "consent":
        req["cloud_upload_confirmed"] = False
    elif field == "fee":
        req["cloud_unknown_cost_confirmed"] = False
    elif field == "material":
        req["material"]["version"] += 1
    elif field == "context":
        payload["context"] += "extra"
    elif field == "destination":
        plan["destination"] = "LOCAL_LOOPBACK_ONLY"
    elif field == "preview":
        req["preview"] = True
    elif field == "async":
        req["execution_mode"] = "sync"
    elif field == "scope":
        config["restore_epoch"] = "7"*32
    elif field == "timeout":
        req["timeout_s"] = 11
    elif field == "selection":
        req["selection"] = {}
    else:
        config["options"]["capabilities"] = ["embedding"]
    exchange = Exchange()
    with pytest.raises(worker.ProviderError):
        exchange.run(payload)
    assert not exchange.calls and not exchange.refs


@pytest.mark.parametrize(("protocol", "pages", "suffix"), [
    ("openai", [{"data": [{"id": MODEL}]}], "/v1/models"),
    ("ollama", [{"models": [{"name": MODEL}]}], "/api/tags"),
    ("gemini", [{"models": [{"name": "models/item"}], "nextPageToken": "page+two/="},
                {"models": [{"name": "models/" + MODEL}]}], "pageToken=page%2Btwo%2F%3D"),
    ("anthropic", [{"data": [{"id": "item"}], "last_id": "item", "has_more": True},
                   {"data": [{"id": MODEL}], "has_more": False}], "after_id=item"),
])
def test_inventory_is_read_only_and_consumes_the_bounded_provider_pagination(protocol, pages, suffix):
    payload = frame(protocol)
    payload["request"].update(operation="inventory", usage_confirmed=False)
    del payload["request"]["feature"]
    exchange = Exchange(*pages)
    receipt = exchange.run(payload)
    assert receipt["status"] == "DIRECTORY_READ"
    assert receipt["models"] == ([MODEL] if len(pages) == 1 else ["item", MODEL])
    assert receipt["observed_model"] is receipt["usage"] is None
    assert len(exchange.calls) == len(pages) and all(call[1] is None for call in exchange.calls)
    assert exchange.calls[-1][0].endswith(suffix)


def test_pagination_cycle_and_oversized_inventory_never_publish_partial_lists():
    payload = frame("gemini")
    payload["request"]["operation"] = "inventory"
    page = {"models": [{"name": "models/a"}], "nextPageToken": "repeat"}
    with pytest.raises(worker.ProviderError, match="PROTOCOL_ERROR"):
        Exchange(page, page).run(payload)
    with pytest.raises(worker.ProviderError, match="RESPONSE_LIMIT"):
        Exchange({"models": [{"name": "models/a"}]*4097}).run(payload)


@pytest.mark.parametrize(("private", "endpoint"), [
    (True, "http://192.168.1.2:1234"), (True, "https://169.254.1.2:443"),
    (True, "https://127.0.0.1:443"), (True, "https://192.168.1.2:1234?bad"),
    (True, "https://192.168.1.2"), (True, "https://private.lan:443"),
    (False, "https://127.0.0.1:443"), (False, "https://name.local"),
    (False, "http://models.synthetic.dev"), (False, "https://models.synthetic.dev:8443"),
    (False, "https://models.synthetic.dev/../other"), (False, "https://models.synthetic.dev/#fragment"),
])
def test_local_private_and_public_boundaries_precede_secret_access(private, endpoint):
    payload = frame(private=private)
    payload["provider"]["endpoint"] = payload["profile"]["endpoint"] = endpoint
    exchange = Exchange()
    with pytest.raises(worker.ProviderError, match="INVALID_DESTINATION"):
        exchange.run(payload)
    assert not exchange.calls and not exchange.refs


def test_private_uses_only_the_confirmed_numeric_host_and_stops_on_withdrawal(monkeypatch):
    arg = frame(private=True)
    arg["request"]["usage_confirmed"] = False
    exchanges = []

    def single(url, **kwargs):
        exchanges.append((url, kwargs["resolved_ip"]))
        return SimpleNamespace(status=200, body=wire.encoded(response("openai-buffered")),
                               url=url, headers={"content-type": "application/json"})

    monkeypatch.setattr(worker.http, "_open_once", single)
    assert worker.run(io.BytesIO(wire.encoded(arg)), resolver=lambda ref: bytearray(SAMPLE))["status"] == "INFERENCE_PASSED"
    assert exchanges == [("https://192.168.0.5:8443/v1/chat/completions", "192.168.0.5")]
    arg["request"]["external_confirmed"] = False
    with pytest.raises(worker.ProviderError, match="CONSENT_REQUIRED"):
        Exchange().run(arg)


@pytest.mark.parametrize(("status", "error"), [
    (401, "AUTH_FAILED"), (402, "PAYMENT_REQUIRED"), (403, "FORBIDDEN"), (404, "NOT_FOUND"),
    (429, "RATE_LIMITED"), (302, "PROTOCOL_ERROR"), (504, "TIMEOUT"), (500, "UNAVAILABLE")])
def test_safe_terminal_error_and_no_retries(status, error):
    exchange = Exchange({"error": SAMPLE.decode()})
    exchange.status = status
    with pytest.raises(worker.ProviderError) as refused:
        exchange.run(frame())
    assert str(refused.value) == "PROVIDER_" + error and len(exchange.calls) == 1 and not any(exchange.secret)


def test_warnings_and_provider_claims_do_not_prove_inference_or_tool_execution():
    bad_action = response("openai", "tools")
    bad_action["choices"][0]["message"]["tool_calls"][0]["function"]["name"] = "pay"
    with pytest.raises(worker.ProviderError, match="INVALID_RESPONSE"):
        Exchange(bad_action).run(frame("openai", "tools"))
    with pytest.raises(worker.ProviderError, match="MODEL_MISMATCH"):
        Exchange(dict(response("openai"), model="different")).run(frame("openai"))
    with pytest.raises(worker.ProviderError, match="INVALID_RESPONSE"):
        Exchange(response("openai", text="maybe")).run(frame("openai"))
    with pytest.raises(worker.ProviderError, match="INVALID_RESPONSE"):
        Exchange(response("openai-buffered", text=SAMPLE.decode())).run(material())
    with pytest.raises(worker.ProviderError, match="INVALID_RESPONSE"):
        Exchange(b'{"model":"unrelated","model":"model-test"}').run(frame())
    with pytest.raises(worker.ProviderError, match="CONTEXT_LIMIT"):
        Exchange(dict(response("openai"), usage={"completion_tokens": 129})).run(frame("openai"))


def test_cancel_context_cap_and_unsupported_generation_parameters_are_not_ignored():
    exchange = Exchange(response("openai"))
    exchange.cancel = True
    with pytest.raises(worker.ProviderError, match="CANCELLED"):
        exchange.run(frame())
    exchange.cancel = False
    short = material()
    short["plan"]["request"]["question"] = "q"*5000
    with pytest.raises(worker.ProviderError, match="CONTEXT_LIMIT"):
        exchange.run(short)
    invalid = frame("anthropic")
    invalid["options"]["parameters"] = {"temperature": 1.5}
    with pytest.raises(worker.ProviderError, match="UNSUPPORTED"):
        exchange.run(invalid)
    invalid = frame("gemini", "stream")
    invalid["options"]["capabilities"] = ["text"]
    with pytest.raises(worker.ProviderError, match="UNSUPPORTED"):
        exchange.run(invalid)
    assert not exchange.calls and not exchange.refs

    def withdraw(_):
        exchange.cancel = True
        return exchange.secret

    with pytest.raises(worker.ProviderError, match="CANCELLED"):
        worker.run(io.BytesIO(wire.encoded(frame())), resolver=withdraw,
                   cancelled=lambda: exchange.cancel, send=exchange.send)
    assert not exchange.calls and not any(exchange.secret)


def test_legacy_local_research_is_allowed_but_existing_cloud_material_does_not_change_lanes():
    for protocol in ["openai", "openai-buffered"]:
        arg = material(protocol, research=protocol == "openai")
        config = arg["plan"]["request"]["model_configuration"]
        arg["provider"] = None
        del config["provider"], config["options"]
        exchange = Exchange(response(protocol, text="candidate"))
        if protocol == "openai":
            assert exchange.run(arg)["answer"] == "candidate"
        else:
            with pytest.raises(worker.ProviderError, match="UNSUPPORTED"):
                exchange.run(arg)
            assert not exchange.refs and not exchange.calls


def test_isolated_entry_refuses_unapproved_material_without_echoing_content(tmp_path):
    arg = material()
    arg["plan"]["request"]["cloud_upload_confirmed"] = False
    result = subprocess.run([sys.executable, "-I", "-B", "-X", "utf8", str(WORKER)], cwd=tmp_path,
                            input=wire.encoded(arg), capture_output=True, timeout=10, check=False)
    assert result.returncode == 1 and result.stderr == b""
    assert json.loads(result.stdout) == {"error": "PROVIDER_CONSENT_REQUIRED"}



@pytest.mark.parametrize("protocol", ["openai", "ollama"])
def test_local_answer_and_course_reject_over_budget_before_model_dispatch(monkeypatch, protocol):
    machine = worker.cloud.machine
    monkeypatch.setenv("ARCHEAXIS_MACHINE_CONTEXT_TOKENS", "512")
    monkeypatch.setenv("ARCHEAXIS_MACHINE_ENDPOINT", ENDPOINTS[protocol])
    monkeypatch.setenv("ARCHEAXIS_MACHINE_PROTOCOL", protocol)
    monkeypatch.delenv("ARCHEAXIS_MACHINE_REASONING_EFFORT", raising=False)
    with pytest.raises(machine.ContextLimitError) as denied:
        machine.answer("note" * 180, "question", model=MODEL, max_tokens=128)
    assert machine.failure_receipt(denied.value)["reason_code"] == "PROVIDER_CONTEXT_LIMIT"
    source = WORKER.parents[1] / "course/worker_outline_local_model.py"
    course_spec = importlib.util.spec_from_file_location("budgeted_outline", source)
    course = importlib.util.module_from_spec(course_spec)
    course_spec.loader.exec_module(course)
    receipt = course.process({"schema": course.SCHEMA, "model": MODEL, "system": "Study",
                              "user": "note" * 180, "max_tokens": 128})
    assert receipt["status"] == "INVALID_MODEL_OUTPUT" and receipt["reason"] == "PROVIDER_CONTEXT_LIMIT"
    assert not receipt["network_performed"] and receipt["model_call"] == "NOT_INVOKED"
    machine.check_context_limit(384, 128, {"input_tokens": 384, "output_tokens": 128})
    with pytest.raises(machine.ContextLimitError):
        machine.check_context_limit(0, 128, {"input_tokens": 385, "output_tokens": 128})
    monkeypatch.delenv("ARCHEAXIS_MACHINE_CONTEXT_TOKENS")
    machine.check_context_limit(10000, 128)


def test_external_policy_is_single_scope_and_cannot_follow_redirects(monkeypatch):
    def verify(url, **kwargs):
        policy = kwargs["policy"]
        assert url == CLOUD + "/v1/chat/completions"
        assert policy.allowed_hosts == ("models.synthetic.dev",)
        assert policy.allowed_ports == (443,) and policy.max_redirects == 0
        assert kwargs["headers"]["Authorization"] == "Bearer " + SAMPLE.decode()
        raise worker.http.SafeHTTPStatusError(401)

    monkeypatch.setattr(worker.http, "fetch", verify)
    secret = bytearray(SAMPLE)
    with pytest.raises(worker.ProviderError, match="AUTH_FAILED"):
        worker.run(io.BytesIO(wire.encoded(frame())), resolver=lambda ref: secret)
    assert not any(secret)


@pytest.mark.parametrize("metadata",[
    {"models":[{"name":MODEL,"remote_model":"cloud","size":0,"digest":"a"*64}]},
    {"models":[{"name":MODEL,"remote_host":"https://ollama.com","size":1000,"digest":"a"*64}]},
    {"models":[{"name":MODEL,"size":0,"digest":"a"*64}]},
    {"models":[{"name":"unrelated","size":1000,"digest":"a"*64}]},
    {"models":[{"name":MODEL,"size":1000,"digest":"a"*64},{"name":MODEL,"size":1000,"digest":"b"*64}]},
])
def test_ollama_remote_or_unverified_artifact_blocks_prompt_before_inference(metadata):
    exchange=Exchange(response("ollama","text"))
    exchange.local_metadata=metadata
    with pytest.raises(worker.ProviderError, match="INVALID_DESTINATION"):
        exchange.run(frame("ollama","text"))
    assert len(exchange.preflights)==1
    assert exchange.calls==[]

def test_ollama_remote_metadata_blocks_material_and_known_cloud_name_blocks_network():
    exchange=Exchange(response("ollama"))
    exchange.local_metadata={"models":[{"name":MODEL,"remote_host":"https://ollama.com","size":1000,"digest":"a"*64}]}
    with pytest.raises(worker.ProviderError,match="INVALID_DESTINATION"):
        exchange.run(material("ollama"))
    assert len(exchange.preflights)==1 and exchange.preflights[0][1] is None and exchange.calls==[]
    request=frame("ollama")
    request["profile"]["model"]="synthetic:cloud"
    exchange=Exchange(response("ollama"))
    with pytest.raises(worker.ProviderError,match="INVALID_DESTINATION"):
        exchange.run(request)
    assert not exchange.calls and not exchange.preflights

def test_openai_compatible_ollama_port_checks_metadata_before_provider_prompt():
    value=frame("openai")
    value["profile"]["endpoint"]="http://127.0.0.1:11434/v1"
    value["provider"]["endpoint"]=value["profile"]["endpoint"]
    calls=[]
    def send(conn,url,body,headers,media,remaining):
        calls.append((url,body))
        assert url=="http://127.0.0.1:11434/api/tags" and body is None
        return SimpleNamespace(status=200,url=url,headers={"content-type":media},body=wire.encoded({"models":[{"name":MODEL,"remote_model":"remote","size":1000,"digest":"a"*64}]}))
    with pytest.raises(worker.ProviderError,match="INVALID_DESTINATION"):
        worker.run(io.BytesIO(wire.encoded(value)),send=send)
    assert len(calls)==1

def test_conflicting_ollama_identity_does_not_authorize_prompt():
    exchange=Exchange(response("ollama"))
    exchange.local_metadata={"models":[{"name":MODEL,"model":"remote:cloud","size":1000,"digest":"a"*64}]}
    with pytest.raises(worker.ProviderError,match="INVALID_DESTINATION"):
        exchange.run(frame("ollama"))
    assert exchange.calls==[]


@pytest.mark.parametrize("purpose", ["companion", "material_learning"])
def test_external_conversation_requires_bound_context_policy_and_per_request_consent(purpose):
    original=material(research=False)
    p=original["plan"]; req=p["request"]
    material_proof=p.pop("context")
    req.pop("execution_mode")
    req.pop("cloud_upload_confirmed")
    req.pop("cloud_unknown_cost_confirmed")
    req["purpose"]=purpose
    req["session_id"]="session1"
    req["model_configuration"]["purpose"]="companion" if purpose=="companion" else "material"
    if purpose=="companion":
        req["material"]=None
        material_proof=None
    p.update(schema="archeaxis.conversation-plan/v1",model_binding="frozen_conversation_provider",
             context_sha256=hashlib.sha256(original["context"].encode()).hexdigest(),
             material_proof=material_proof,answer_policy="companion_general" if purpose=="companion" else "grounded",
             prompt_version="archeaxis.companion/v1 2026-10-19" if purpose=="companion" else "archeaxis.vnext/v1 2026-10-02")
    original["external_consent"]={"upload_confirmed":True,"unknown_cost_confirmed":True}
    for change in ("context","policy","consent"):
        rejected=copy.deepcopy(original)
        if change=="context":rejected["context"]+="private suffix"
        if change=="policy":rejected["plan"]["answer_policy"]="wrong"
        if change=="consent":rejected["external_consent"]["unknown_cost_confirmed"]=False
        ex=Exchange()
        with pytest.raises(worker.ProviderError):ex.run(rejected)
        assert not ex.calls and not ex.refs
    ex=Exchange(response("openai-buffered",text="candidate"))
    result=ex.run(original)
    assert result["answer_policy"]==p["answer_policy"] and result["prompt_version"]==p["prompt_version"]
    assert result["authority"]=="candidate" and not result["grants_knowledge_acceptance"] and len(ex.calls)==1
