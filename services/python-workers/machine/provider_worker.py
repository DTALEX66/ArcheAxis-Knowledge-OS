"""One isolated Core-owned model probe or confirmed, version-bound material operation.

No public listener, environment credentials, SDK defaults, discovery, redirects,
automatic retry, provider fallback, tool execution or writes. Core owns the
journal, current permission checks, concurrency, cancellation and publication.
"""
import hashlib
import importlib.util
import ipaddress
import re
import sys
import time
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlsplit
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from local_http import LocalModelDestinationUnverified, reject_known_cloud_model, ollama_local_metadata, ollama_metadata_base


def sibling(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


wire = sibling("provider_protocol")
vault = sibling("material_cloud_worker")
cloud = vault.cloud
http = cloud.http
ProviderError = wire.ProviderError
MAX_REPLY = 1024 * 1024
MAX_INPUT = 256 * 1024
MAX_COUNT = 2**53 - 1
FEATURES = {"text", "stream", "structured", "tools"}
CAPABILITIES = FEATURES | {"reasoning", "vision", "ocr", "embedding", "rerank", "speech_input", "speech_output"}
AUTH = {"openai-buffered": "bearer", "openai-responses": "bearer",
        "anthropic": "x-api-key", "gemini": "x-goog-api-key"}
SCOPE = {"local": "LOCAL_LOOPBACK_ONLY", "self_hosted": "PRIVATE_NETWORK", "cloud": "PUBLIC_HTTPS"}
PRIVATE = tuple(ipaddress.ip_network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"))


def require(ok, code="INVALID_REQUEST"):
    wire.require(ok, code)


def keys(value, required, optional=""):
    mandatory = set(required.split())
    require(type(value) is dict and mandatory <= set(value) <= mandatory | set(optional.split()))


def address(endpoint, protocol, destination, auth, legacy):
    code = "INVALID_DESTINATION"
    require(type(endpoint) is str and 0 < len(endpoint) <= 256 and endpoint.isascii()
            and endpoint.isprintable() and not endpoint.endswith("/")
            and not any(c in endpoint for c in " @\\%?#"), code)
    try:
        parsed = urlsplit(endpoint)
        host, port = parsed.hostname, parsed.port
        require(host and not parsed.username and not parsed.password and port != 0
                and all(re.fullmatch("[A-Za-z0-9_-]+", part) for part in parsed.path.split("/")[1:]), code)
        if destination == "cloud":
            cloud._endpoint(endpoint)
            require(parsed.scheme == "https" and port in (None, 443)
                    and host.rsplit(".", 1)[-1] not in ("lan", "home", "arpa", "test", "invalid", "example", "onion")
                    and host not in ("example.com", "example.net", "example.org")
                    and re.search(r"\.[a-z]{2,63}$", host), code)
        else:
            ip = ipaddress.ip_address(host)
            require(port and parsed.netloc == (f"[{host}]:{port}" if ip.version == 6 else f"{host}:{port}"), code)
            if destination == "local":
                require(host in ("127.0.0.1", "::1") and parsed.scheme == "http", code)
            else:
                require(destination == "self_hosted" and any(ip in net for net in PRIVATE)
                        and (parsed.scheme == "https" or (parsed.scheme == "http" and auth == "none")), code)
    except ValueError:
        raise ProviderError(code) from None
    if parsed.path or legacy or protocol == "ollama":
        return endpoint
    return endpoint + ("/v1beta" if protocol == "gemini" else "/v1")


def configuration(profile, provider, options):
    keys(profile, "protocol endpoint credential_ref model max_tokens timeout_s")
    protocol = profile["protocol"]
    ref = profile["credential_ref"]
    legacy = options is None
    if legacy:
        require(provider is None and protocol in ("openai", "ollama", "openai-buffered"))
        dest, auth = ("cloud", "bearer") if protocol == "openai-buffered" else ("local", "none")
        capabilities, parameters, limit = ["text"], {}, None
    else:
        keys(options, "provider_id name context_tokens concurrency capabilities parameters")
        keys(provider, "name destination protocol endpoint auth credential_ref")
        require(all(profile[k] == provider[k] for k in ("endpoint", "credential_ref", "protocol")))
        dest, auth = provider["destination"], provider["auth"]
        capabilities, parameters, limit = options["capabilities"], options["parameters"], options["context_tokens"]
        require(cloud._token(options["provider_id"]) and cloud._integer(limit, 512, 2097152)
                and limit > profile["max_tokens"]
                and cloud._integer(options["concurrency"], 1, 8)
                and all(type(v) is str and v.isprintable() and v.strip() == v and 0 < len(v.encode()) <= 128
                        for v in (options["name"], provider["name"]))
                and type(capabilities) is list and 0 < len(capabilities) == len(set(capabilities))
                and set(capabilities) <= CAPABILITIES)
        keys(parameters, "", "temperature top_p")
        require(len(parameters) <= 1, "UNSUPPORTED")
        for key, value in parameters.items():
            maximum = 1 if key == "top_p" or protocol == "anthropic" else 2
            require(type(value) in (int, float) and 0 <= value <= maximum, "UNSUPPORTED")
    if dest == "local":
        require(protocol in ("openai", "ollama", "openai-responses") and auth == "none")
    elif dest == "self_hosted":
        require((protocol in AUTH and auth in ("none", AUTH[protocol])) or (protocol == "ollama" and auth == "none"))
    else:
        require(dest == "cloud" and protocol in AUTH and auth == AUTH[protocol])
    require((ref is None if auth == "none" else type(ref) is str and re.fullmatch(r"aak_cred_[a-f0-9]{32}", ref))
            and wire.model_id(profile["model"], protocol)
            and cloud._integer(profile["max_tokens"], 128, 4096)
            and cloud._integer(profile["timeout_s"], 1, 60 if dest == "cloud" else 120))
    base = address(profile["endpoint"], protocol, dest, auth, legacy)
    return SimpleNamespace(profile=profile, protocol=protocol, base=base, auth=auth, destination=dest,
                           capabilities=capabilities, parameters=parameters, limit=limit, legacy=legacy)


def scope_valid(workspace, epoch, revision, profile_id, request_id):
    require(re.fullmatch(r"[a-f0-9]{32}", workspace)
            and (epoch == "initial" or re.fullmatch(r"[a-f0-9]{32}", epoch))
            and cloud._integer(revision, 1, MAX_COUNT) and cloud._token(profile_id) and cloud._token(request_id))


def authorize(connection, upload, fee, inference):
    require(type(upload) is bool and type(fee) is bool)
    require((connection.destination == "local" or upload)
            and (connection.destination != "cloud" or not inference or fee), "CONSENT_REQUIRED")


def probe(frame):
    keys(frame, "schema request profile provider options")
    require(frame["schema"] == "archeaxis.model-probe/v1")
    req = frame["request"]
    keys(req, "workspace_id restore_epoch revision profile_id operation request_id external_confirmed usage_confirmed",
         "feature")
    scope_valid(req["workspace_id"], req["restore_epoch"], req["revision"], req["profile_id"], req["request_id"])
    conn = configuration(frame["profile"], frame["provider"], frame["options"])
    require(req["operation"] in ("inventory", "inference"))
    inventory = req["operation"] == "inventory"
    authorize(conn, req["external_confirmed"], req["usage_confirmed"], not inventory)
    feature = req.get("feature", "text")
    require(feature in FEATURES and (feature == "text" if inventory else feature in conn.capabilities), "UNSUPPORTED")
    return conn, req, inventory, feature, "Reply with OK.", 128, conn.profile["timeout_s"]


def material(frame):
    keys(frame, "plan context provider")
    plan = frame["plan"]
    req = plan["request"]
    keys(req, "request_id material selection question purpose model model_configuration execution_mode "
         "max_tokens timeout_s preview confirmed_plan_sha256",
         "model_purpose cloud_upload_confirmed cloud_unknown_cost_confirmed")
    require(type(req["purpose"]) is str and req["purpose"].strip() and len(req["purpose"].encode()) <= 1024)
    config = req["model_configuration"]
    keys(config, "schema workspace_id restore_epoch configuration_revision configuration_sha256 purpose lane profile_id profile",
         "options provider")
    scope_valid(config["workspace_id"], config["restore_epoch"], config["configuration_revision"],
                config["profile_id"], req["request_id"])
    require(config["schema"] == "archeaxis.resolved-model/v1" and cloud._sha(config["configuration_sha256"])
            and config["purpose"] == req.get("model_purpose", "material") in ("research", "material")
            and config["lane"] in ("fast", "deep") and config.get("provider") == frame["provider"])
    conn = configuration(config["profile"], frame["provider"], config.get("options"))
    require(not conn.legacy or (config["purpose"] == "research" and conn.destination == "local"), "UNSUPPORTED")
    require("text" in conn.capabilities, "UNSUPPORTED")
    require(plan["schema"] == "archeaxis.material-question-plan/v1"
            and plan["workspace_id"] == config["workspace_id"] and plan["restore_epoch"] == config["restore_epoch"]
            and plan["destination"] == SCOPE[conn.destination]
            and plan["destination_candidates"] == [conn.profile["endpoint"]]
            and req["execution_mode"] == "async" and req["preview"] is False
            and req["confirmed_plan_sha256"] is None and req["model"] == conn.profile["model"]
            and cloud._integer(req["max_tokens"], 128, conn.profile["max_tokens"])
            and cloud._integer(req["timeout_s"], 1, conn.profile["timeout_s"])
            and req["material"] == plan["context"]["material"] and req["selection"] == plan["context"]["selection"])
    authorize(conn, req.get("cloud_upload_confirmed", False), req.get("cloud_unknown_cost_confirmed", False), True)
    cloud.validate_material(plan["context"], frame["context"], req["question"])
    prompt, _ = cloud.machine.answer_prompt(frame["context"], req["question"], "grounded")
    return conn, req, False, "text", prompt, req["max_tokens"], req["timeout_s"]



def conversation(frame):
    """Separate admission shape; an arbitrary material plan is not a conversation."""
    keys(frame,"plan context provider external_consent")
    plan=frame["plan"]
    req=plan["request"]
    keys(req,"session_id request_id purpose material selection question model model_configuration max_tokens timeout_s preview confirmed_plan_sha256")
    config=req["model_configuration"]
    keys(config,"schema workspace_id restore_epoch configuration_revision configuration_sha256 purpose lane profile_id profile","options provider")
    scope_valid(config["workspace_id"],config["restore_epoch"],config["configuration_revision"],config["profile_id"],req["request_id"])
    require(cloud._token(req["session_id"]) and config["schema"]=="archeaxis.resolved-model/v1" and cloud._sha(config["configuration_sha256"])
            and config["lane"] in ("fast","deep") and config.get("provider")==frame["provider"])
    purpose=req["purpose"]
    require(purpose in ("companion","material_learning") and config["purpose"]==("companion" if purpose=="companion" else "material"))
    policy="companion_general" if purpose=="companion" else "grounded"
    require((purpose=="companion" and req["material"] is None and req["selection"] is None and plan["material_proof"] is None)
            or (purpose=="material_learning" and isinstance(plan["material_proof"],dict) and plan["material_proof"]["material"]==req["material"]
                and plan["material_proof"]["selection"]==req["selection"]))
    conn=configuration(config["profile"],frame["provider"],config.get("options"))
    require(not conn.legacy and conn.destination!="local" and "text" in conn.capabilities,"UNSUPPORTED")
    context=frame["context"]
    require(type(context) is str and 0<len(context.encode())<=128000 and hashlib.sha256(context.encode()).hexdigest()==plan["context_sha256"]
            and type(req["question"]) is str and req["question"].strip() and len(req["question"].encode())<=8192)
    require(plan["schema"]=="archeaxis.conversation-plan/v1" and plan["model_binding"]=="frozen_conversation_provider"
            and plan["workspace_id"]==config["workspace_id"] and plan["restore_epoch"]==config["restore_epoch"]
            and plan["destination"]==SCOPE[conn.destination] and plan["destination_candidates"]==[conn.profile["endpoint"]]
            and plan["answer_policy"]==policy and req["preview"] is False and req["confirmed_plan_sha256"] is None
            and req["model"]==conn.profile["model"] and cloud._integer(req["max_tokens"],128,conn.profile["max_tokens"])
            and cloud._integer(req["timeout_s"],1,conn.profile["timeout_s"]))
    consent=frame["external_consent"]
    keys(consent,"upload_confirmed unknown_cost_confirmed")
    authorize(conn,consent["upload_confirmed"],consent["unknown_cost_confirmed"],True)
    prompt,version=cloud.machine.answer_prompt(context,req["question"],policy,plan["prompt_version"])
    return conn,req,False,"text",prompt,req["max_tokens"],req["timeout_s"],policy,version


def transport(conn, url, body, headers, media, remaining):
    """Public DNS uses the existing pinned, public-only SafeHTTP policy.

    A local/private configuration already has a checked numeric address. Use
    only that address with the same single-connection primitive and TLS checks.
    No resolver service, proxy, redirect, default host or credential fallback.
    """
    method = "GET" if body is None else "POST"
    host = urlsplit(conn.base).hostname
    if conn.destination == "cloud":
        policy = http.SafeHTTPPolicy(timeout=min(remaining, 60), max_bytes=MAX_REPLY,
                                     allowed_hosts=(host,), allowed_ports=(443,), max_redirects=0,
                                     allowed_content_types=(media,))
        return http.fetch(url, method=method, body=body, headers=headers, policy=policy)
    return http._open_once(url, method=method, body=body, headers=headers, resolved_ip=host,
                           timeout=remaining, deadline=time.monotonic()+remaining, max_bytes=MAX_REPLY)


def bad_status(status):
    code = {400: "PROTOCOL_ERROR", 401: "AUTH_FAILED", 402: "PAYMENT_REQUIRED",
            403: "FORBIDDEN", 404: "NOT_FOUND", 405: "UNSUPPORTED",
            408: "TIMEOUT", 410: "NOT_FOUND", 413: "CONTEXT_LIMIT", 415: "UNSUPPORTED",
            422: "UNSUPPORTED", 429: "RATE_LIMITED", 504: "TIMEOUT"}
    raise ProviderError(code.get(status, "UNAVAILABLE" if status >= 500 else "PROTOCOL_ERROR"))


def request(conn, path, body, headers, media, remaining, send):
    url = conn.base + path
    try:
        response = send(conn, url, body, headers, media, remaining)
    except http.SafeHTTPStatusError as exc:
        bad_status(exc.status_code)
    except TimeoutError:
        raise ProviderError("TIMEOUT") from None
    except http.SafeHTTPError as exc:
        message = str(exc)
        if isinstance(exc.__cause__, TimeoutError) or message.startswith(("DNS resolution timed out", "HTTP total timeout")):
            raise ProviderError("TIMEOUT") from None
        if message.startswith("response exceeds"):
            raise ProviderError("RESPONSE_LIMIT") from None
        if message.startswith(("Content-Type", "redirect")):
            raise ProviderError("PROTOCOL_ERROR") from None
        raise ProviderError("NETWORK_FAILURE") from None
    except Exception:
        raise ProviderError("NETWORK_FAILURE") from None
    require(response.url == url, "INVALID_DESTINATION")
    if not 200 <= response.status < 300:
        bad_status(response.status)
    require(type(response.body) is bytes and len(response.body) <= MAX_REPLY, "RESPONSE_LIMIT")
    require(response.headers.get("content-type", "").split(";", 1)[0].strip().lower() == media
            and response.headers.get("content-encoding", "identity").lower() == "identity", "PROTOCOL_ERROR")
    length = response.headers.get("content-length")
    if length is not None:
        require(length == str(len(response.body)) and "transfer-encoding" not in response.headers, "INCOMPLETE")
    return response.body


def require_ollama_local_model(conn, remaining, send):
    """Metadata only, before the material/prompt transmission."""
    try:
        reject_known_cloud_model(conn.profile["model"])
        data = request(conn, "/api/tags", None, {"Accept": "application/json"},
                       "application/json", remaining(), send)
        ollama_local_metadata(wire.parsed(data), conn.profile["model"])
    except LocalModelDestinationUnverified:
        raise ProviderError("INVALID_DESTINATION") from None


def collect(protocol, fetch, secret):
    models, cursors = set(), set()
    cursor, size = None, 0
    for _ in range(32):
        raw = fetch(wire.directory_path(protocol, cursor))
        size += len(raw)
        require(size <= 4 * MAX_REPLY, "RESPONSE_LIMIT")
        names, cursor = wire.directory_page(protocol, wire.parsed(raw))
        if cursor and secret is not None:
            require(secret.decode("ascii") not in cursor, "INVALID_RESPONSE")
        models.update(names)
        require(len(models) <= 4096, "RESPONSE_LIMIT")
        if cursor is None:
            return sorted(models)
        require(cursor not in cursors, "PROTOCOL_ERROR")
        cursors.add(cursor)
    raise ProviderError("RESPONSE_LIMIT")


def authorize_header(conn, headers, resolver):
    if conn.auth == "none":
        return None
    try:
        secret = resolver(conn.profile["credential_ref"])
    except Exception:
        raise ProviderError("CREDENTIAL_UNAVAILABLE") from None
    if type(secret) is not bytearray or not 0 < len(secret) <= 2560 or not all(33 <= c <= 126 for c in secret):
        if type(secret) is bytearray:
            secret[:] = b"\0" * len(secret)
        raise ProviderError("CREDENTIAL_UNAVAILABLE")
    if conn.auth == "bearer":
        headers["Authorization"] = "Bearer " + secret.decode("ascii")
    else:
        headers[conn.auth] = secret.decode("ascii")
    return secret


def run(stream, *, resolver=vault.read_product_credential, send=transport, cancelled=lambda: False):
    started = time.monotonic()
    raw = stream.read(MAX_INPUT + 1)
    require(len(raw) <= MAX_INPUT)
    frame = wire.parsed(raw, "INVALID_REQUEST")
    try:
        diagnostic = "schema" in frame
        conversation_route=not diagnostic and frame.get("plan",{}).get("schema")=="archeaxis.conversation-plan/v1"
        if conversation_route:
            conn,req,inventory,feature,prompt,tokens,timeout,policy,version=conversation(frame)
        else:
            conn, req, inventory, feature, prompt, tokens, timeout = probe(frame) if diagnostic else material(frame)
    except ProviderError:
        raise
    except Exception:
        raise ProviderError("INVALID_REQUEST") from None
    deadline = started + timeout
    protocol = conn.protocol
    streaming = feature == "stream"
    media = "application/json"
    headers = {}
    if protocol == "anthropic":
        headers["anthropic-version"] = "2023-06-01"
    body = None
    if not inventory:
        path, body = wire.generation(protocol, conn.profile["model"], prompt, tokens, conn.parameters,
                                     feature, conn.legacy)
        # Conservative preflight only. Do not report an estimated token count,
        # trim material, retry at a smaller budget, or assume a tokenizer.
        require(len(body) <= 192000 and (conn.limit is None or len(body)+tokens <= conn.limit), "CONTEXT_LIMIT")
        headers["Content-Type"] = "application/json"
        if streaming:
            media = "application/x-ndjson" if protocol == "ollama" else "text/event-stream"
    headers["Accept"] = media

    def remaining():
        require(not cancelled(), "CANCELLED")
        left = deadline - time.monotonic()
        require(left > 0, "TIMEOUT")
        return left

    def fetch(suffix):
        result = request(conn, suffix, body, headers, media, remaining(), send)
        remaining()
        return result

    remaining()
    secret = authorize_header(conn, headers, resolver)
    try:
        models, observed, usage = [], None, None
        if inventory:
            models = collect(protocol, fetch, secret)
        else:
            if conn.destination != "cloud":
                try:
                    reject_known_cloud_model(conn.profile["model"])
                except LocalModelDestinationUnverified:
                    raise ProviderError("INVALID_DESTINATION") from None
                metadata_base = ollama_metadata_base(conn.profile["endpoint"], protocol)
                if metadata_base is not None:
                    metadata_conn = SimpleNamespace(**{**vars(conn), "base": metadata_base})
                    require_ollama_local_model(metadata_conn, remaining, send)
            data = fetch(path)
            result = wire.decode_stream(protocol, data) if streaming else wire.decode(protocol, wire.parsed(data), feature)
            answer, reason, observed, usage = result
            require(observed == conn.profile["model"], "MODEL_MISMATCH")
            if usage:
                reported = usage.get("output_tokens", 0)
                total = max(usage.get("total_tokens", 0), usage.get("input_tokens", 0)+reported)
                require(reported <= tokens and (conn.limit is None or total <= conn.limit), "CONTEXT_LIMIT")
            if diagnostic:
                require(reason == "stop", "INCOMPLETE")
                require(answer.strip() == "OK", "INVALID_RESPONSE")
        if diagnostic:
            receipt = {"operation": req["operation"], "profile_id": req["profile_id"], "revision": req["revision"],
                       "status": "DIRECTORY_READ" if inventory else "INFERENCE_PASSED",
                       "models": models, "observed_model": observed, "usage": usage}
        else:
            receipt = {"activation": "REQUEST_AUTHORIZED", "evidence_scope": "PROVIDER_RESPONSE",
                       "plan_sha256": hashlib.sha256(wire.encoded(frame["plan"])).hexdigest(),
                       "answer": answer, "authority": "candidate", "grants_knowledge_acceptance": False,
                       "requested_model": conn.profile["model"], "observed_model": observed,
                       "model": observed, "endpoint": conn.profile["endpoint"], "protocol": protocol,
                       "finish_reason": reason, "truncated": reason == "length", "usage": usage,
                       "usage_status": "REPORTED" if usage else "UNKNOWN", "cost": None,
                       "cost_status": "UNKNOWN", "provider_stop_state": "UNKNOWN"}
        if conversation_route:
            receipt.update(answer_policy=policy,prompt_version=version)
        require(len(wire.encoded(receipt)) < MAX_REPLY, "RESPONSE_LIMIT")
        if secret is not None:
            forbidden = secret.decode("ascii")
            require(all(forbidden not in value for value in (models if inventory else [observed, answer])),
                    "INVALID_RESPONSE")
        remaining()
        return receipt
    except ProviderError:
        raise
    except Exception:
        raise ProviderError("INVALID_RESPONSE") from None
    finally:
        headers.clear()
        if secret is not None:
            secret[:] = b"\0" * len(secret)


def main():
    try:
        result = run(sys.stdin.buffer)
    except ProviderError as exc:
        result = {"error": exc.code}
    except Exception:
        result = {"error": "PROVIDER_INVALID_REQUEST"}
    sys.stdout.buffer.write(wire.encoded(result) + b"\n")
    return int("error" in result)


if __name__ == "__main__":
    sys.exit(main())
