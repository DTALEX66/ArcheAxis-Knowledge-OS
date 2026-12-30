"""Bounded, read-only semantic ranking.

Embeddings use cosine similarity. Qwen reranking uses the first-position yes/no
logprobs exposed by Responses; generated text is never interpreted as a score.
The optional Core-owned local classifier supplies pooled probabilities.
"""
from __future__ import annotations

import json
import math
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

SCHEMA = "archeaxis.semantic-ranking/v1"
ENGINE_VERSION = "0.2.0"
BASE = "http://127.0.0.1:1234"
EMBED_MODEL = "text-embedding-qwen3-embedding-0.6b"
# The identity advertised in the sidecar handshake for this route.
WORKER_IDENTITY = "python-worker-semantic-ranking-ndjson"
RERANK_MODEL = "qwen3-reranker-0.6b"
CLASSIFIER_PROTOCOL = "qwen-classifier-pooled-yes/v1"
CLASSIFIER_RUNTIME = "b12948"
CLASSIFIER_MODEL_SHA256 = "eae89db7f8d56fcead26125f6e3ddabf6ad1702d9d4c23d3d69a7059c4c4d64d"
MAX_BYTES = 256_000
MAX_RESPONSE = 4_000_000
TOTAL_TIMEOUT = 30.0
RERANK_SYSTEM = ('Judge whether the Document meets the requirements based on the Query '
                 'and the Instruct provided. Note that the answer can only be "yes" or "no".')
RERANK_INSTRUCTION = "Given a web search query, retrieve relevant passages that answer the query"


class Unavailable(ValueError):
    pass


def http(path: str, payload: dict | None = None, *, timeout: float = 15,
         base: str = BASE, token: str | None = None) -> dict:
    # A classifier may have a private per-process token. No proxy or redirect.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            raise Unavailable("endpoint redirect refused")

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    headers = {"Content-Type": "application/json"}
    if token is not None:
        headers["Authorization"] = "Bearer " + token
    request = urllib.request.Request(
        base + path, data=None if payload is None else json.dumps(payload).encode(), headers=headers,
    )
    deadline = time.monotonic() + timeout
    with opener.open(request, timeout=timeout) as response:
        chunks = []
        size = 0
        while size <= MAX_RESPONSE:
            if time.monotonic() >= deadline:
                raise Unavailable("endpoint exceeded total budget")
            chunk = response.read1(min(65536, MAX_RESPONSE + 1 - size))
            if not chunk:
                break
            chunks.append(chunk)
            size += len(chunk)
        raw = b"".join(chunks)
    if time.monotonic() > deadline:
        raise Unavailable("endpoint exceeded total budget")
    if len(raw) > MAX_RESPONSE:
        raise Unavailable("response exceeds bound")
    value = json.loads(raw)
    if not isinstance(value, dict) or value.get("error") is not None:
        raise Unavailable("endpoint returned invalid response or error")
    return value


def validate(request: dict) -> tuple[str, list[dict]]:
    if not isinstance(request, dict) or request.get("schema") != SCHEMA:
        raise ValueError("invalid schema")
    query, candidates = request.get("query"), request.get("candidates")
    if not isinstance(query, str) or not query.strip() or len(query) > 2048:
        raise ValueError("query must be nonblank and at most 2048 characters")
    if not isinstance(candidates, list) or not 1 <= len(candidates) <= 16:
        raise ValueError("expected 1..16 candidates")
    seen = set()
    for entry in candidates:
        if not isinstance(entry, dict) or entry.get("status") != "accepted":
            raise ValueError("only accepted candidates may be ranked")
        for key in ("knowledge_id", "knowledge_version", "body"):
            text = entry.get(key)
            bound = 8192 if key == "body" else 256
            if not isinstance(text, str) or not text.strip() or len(text) > bound:
                raise ValueError("invalid candidate " + key)
        if entry["knowledge_id"] in seen:
            raise ValueError("duplicate knowledge_id")
        seen.add(entry["knowledge_id"])
    if len(json.dumps(request).encode()) > MAX_BYTES:
        raise ValueError("request exceeds byte bound")
    return query, candidates


def vectors(response: dict, count: int, expected_model: str = EMBED_MODEL) -> list[list[float]]:
    if response.get("model") != expected_model:
        raise Unavailable("embedding model mismatch")
    data = response.get("data")
    if not isinstance(data, list) or len(data) != count:
        raise Unavailable("embedding row count mismatch")
    ordered = {}
    dimension = None
    for entry in data:
        if not isinstance(entry, dict):
            raise Unavailable("invalid embedding row")
        index, vector = entry.get("index"), entry.get("embedding")
        if type(index) is not int or not 0 <= index < count or index in ordered:
            raise Unavailable("invalid embedding index")
        if not isinstance(vector, list) or not 1 <= len(vector) <= 4096:
            raise Unavailable("invalid embedding dimensions")
        if dimension is not None and dimension != len(vector):
            raise Unavailable("embedding dimension mismatch")
        dimension = len(vector)
        if any(type(x) not in (int, float) or not math.isfinite(x) for x in vector):
            raise Unavailable("nonfinite embedding")
        norm = math.hypot(*vector)
        if not math.isfinite(norm) or norm == 0:
            raise Unavailable("invalid embedding norm")
        ordered[index] = [x / norm for x in vector]
    return [ordered[i] for i in range(count)]


def bound_base(selection, name):
    """The Core resolves settings, the worker independently limits destinations."""
    fields = {"profile_id", "configuration_sha256", "model", "protocol", "endpoint", "context_tokens", "timeout_s"}
    if type(selection) is not dict or set(selection) != fields:
        raise ValueError("invalid selected search model")
    protocol, endpoint, model = selection["protocol"], selection["endpoint"], selection["model"]
    if (protocol not in (("openai", "ollama") if name == "embedding" else ("openai",))
            or type(model) is not str or not 0 < len(model.encode()) <= 256
            or model.strip() != model or not model.isprintable()
            or type(endpoint) is not str
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", selection["profile_id"])
            or not re.fullmatch(r"[0-9a-f]{64}", selection["configuration_sha256"])
            or type(selection["context_tokens"]) is not int or not 512 <= selection["context_tokens"] <= 2097152
            or type(selection["timeout_s"]) is not int or not 1 <= selection["timeout_s"] <= 120):
        raise ValueError("unsupported selected search model")
    base = endpoint.removesuffix("/v1") if protocol == "openai" else endpoint
    match = re.fullmatch(r"http://(?:127\.0\.0\.1|\[::1\]):([0-9]{1,5})", base)
    if not match or not 1 <= int(match[1]) <= 65535:
        raise ValueError("selected search model requires local loopback")
    return base


def loaded_model(selection, call):
    """Inventory alone never permits a call that would implicitly load a model."""
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from local_http import reject_known_cloud_model, ollama_local_metadata, ollama_metadata_base
    expected = selection["model"]
    reject_known_cloud_model(expected)
    if ollama_metadata_base(selection["endpoint"], selection["protocol"]) is not None:
        ollama_local_metadata(call("/api/tags"), expected)
    if selection["protocol"] == "ollama":
        entries = call("/api/ps").get("models")
        found = [row for row in entries or [] if isinstance(row, dict)
                 and row.get("model", row.get("name")) == expected]
    else:
        entries = call("/api/v1/models").get("models")
        found = [instance for row in entries or [] if isinstance(row, dict)
                 for instance in row.get("loaded_instances") or []
                 if isinstance(instance, dict) and instance.get("id") == expected]
    if len(found) != 1:
        raise Unavailable("selected model is not loaded or is ambiguous")


def embedding_rows(encoded, candidates):
    rows = []
    for candidate, vector in zip(candidates, encoded[1:], strict=True):
        score = math.fsum(a * b for a, b in zip(encoded[0], vector, strict=True))
        rows.append({"knowledge_id": candidate["knowledge_id"], "knowledge_version": candidate["knowledge_version"],
                     "score": max(-1.0, min(1.0, score))})
    return sorted(rows, key=lambda r: (-r["score"], r["knowledge_id"]))


def bound_vectors(selection, query, candidates, call):
    texts = [query] + [row["body"] for row in candidates]
    if any(len(text.encode()) > selection["context_tokens"] for text in texts):
        raise Unavailable("selected embedding context is too small")
    model = selection["model"]
    if selection["protocol"] == "ollama":
        response = call("/api/embed", {"model": model, "input": texts, "truncate": False})
        rows = response.get("embeddings")
        if not isinstance(rows, list):
            raise Unavailable("invalid Ollama embeddings")
        response = {"model": response.get("model"),
                    "data": [{"index": i, "embedding": row} for i, row in enumerate(rows)]}
    else:
        response = call("/v1/embeddings", {"model": model, "input": texts})
    return vectors(response, len(texts), expected_model=model)


def selected_call(selection, base, transport, deadline):
    end = min(deadline, time.monotonic() + selection["timeout_s"])

    def call(path, payload=None):
        remaining = end - time.monotonic()
        if remaining <= 0:
            raise Unavailable("selected search model timed out")
        if path == "/v1/responses" and len(json.dumps(payload).encode()) + 1 > selection["context_tokens"]:
            raise Unavailable("selected rerank context is too small")
        response = transport(path, payload, base=base, timeout=min(15, remaining))
        if time.monotonic() >= end:
            raise Unavailable("selected search model timed out")
        return response

    return call


def rank_selected(request, query, candidates, transport):
    """Compute fresh vectors and scores, without using or migrating any index."""
    selected = request["query_models"]
    if (type(selected) is not dict or set(selected) != {"embedding", "rerank"}
            or not any(v is not None for v in selected.values())
            or ("classifier" in request and selected["rerank"] is not None)):
        raise ValueError("invalid query-time model selection")
    bases = {k: bound_base(v, k) for k, v in selected.items() if v is not None}
    if len({v["configuration_sha256"] for v in selected.values() if v is not None}) != 1:
        raise ValueError("mixed model configurations")
    deadline = time.monotonic() + TOTAL_TIMEOUT
    embedding = {"status": "UNAVAILABLE", "model": None, "model_version": "UNVERIFIED", "reason": "NOT_BOUND"}
    reranker = {**embedding, "rank": [], "verification": "UNVERIFIED", "protocol": "qwen-yes-no-first-token-logprobs/v1"}
    result = {"schema": SCHEMA, "query_models": selected, "engine_version": ENGINE_VERSION,
              "embedding": embedding, "embedding_rank": [], "reranker": reranker}
    for name, output in (("embedding", embedding), ("rerank", reranker)):
        selection = selected[name]
        if selection is None:
            continue
        call = selected_call(selection, bases[name], transport, deadline)
        output.update(model=selection["model"], endpoint=selection["endpoint"])
        try:
            loaded_model(selection, call)
            if name == "embedding":
                encoded = bound_vectors(selection, query, candidates, call)
                result["embedding_rank"] = embedding_rows(encoded, candidates)
                output.update(dimensions=len(encoded[0]), protocol=selection["protocol"] + "-embeddings")
            else:
                scores = []
                score_candidates(query, candidates, call, selection["model"], scores)
                output.update(verification="VERIFIED_RESPONSE", rank=scores)
            output.update(status="AVAILABLE")
            del output["reason"]
        except (OSError, ValueError, OverflowError, TypeError, urllib.error.URLError):
            # Never include an upstream body or silently invoke an older lane.
            output.update(reason="SELECTED_MODEL_UNAVAILABLE")
    if "classifier" in request:
        result["reranker"] = classifier_rank(request["classifier"], query, candidates, deadline)
    available = [result[k]["status"] == "AVAILABLE" for k in ("embedding", "reranker")]
    result["status"] = "AVAILABLE" if all(available) else "PARTIAL" if any(available) else "UNAVAILABLE"
    return result


def rank(request: dict, transport=http) -> dict:
    query, candidates = validate(request)
    if "query_models" in request:
        return rank_selected(request, query, candidates, transport)
    result = {
        "schema": SCHEMA, "status": "UNAVAILABLE", "embedding_rank": [],
        "embedding": {"status": "UNAVAILABLE", "model": EMBED_MODEL,
                      "endpoint": BASE + "/v1/embeddings", "model_version": "UNVERIFIED"},
        "reranker": {"status": "UNAVAILABLE", "model": RERANK_MODEL,
                     "endpoint": BASE + "/v1/responses", "model_version": "UNVERIFIED", "rank": [],
                     "verification": "UNVERIFIED",
                     "protocol": "qwen-yes-no-first-token-logprobs/v1"},
        "engine_version": ENGINE_VERSION,
    }
    deadline = time.monotonic() + TOTAL_TIMEOUT
    classifier_selected = "classifier" in request
    def call(path, payload=None):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise Unavailable("semantic ranking deadline exceeded")
        response = (transport(path, payload, timeout=min(15, remaining))
                    if transport is http else transport(path, payload))
        if time.monotonic() > deadline:
            raise Unavailable("semantic ranking deadline exceeded")
        return response
    models = []
    try:
        models = call("/api/v0/models").get("data")
        if not isinstance(models, list):
            models = []
            raise Unavailable("invalid model inventory")
    except (OSError, ValueError, urllib.error.URLError) as error:
        result["embedding"]["reason"] = str(error)[:256]
        if not classifier_selected:
            result["reranker"]["reason"] = str(error)[:256]
            return result
    try:
        model = next((m for m in models if isinstance(m, dict) and m.get("id") == EMBED_MODEL), None)
        if model is None or model.get("state") != "loaded":
            raise Unavailable("embedding model is not already loaded; JIT loading forbidden")
        response = call("/v1/embeddings", {"model": EMBED_MODEL, "input": [query] + [c["body"] for c in candidates]})
        encoded = vectors(response, len(candidates) + 1)
        result["embedding_rank"] = embedding_rows(encoded, candidates)
        result["embedding"].update(status="AVAILABLE", dimensions=len(encoded[0]),
                                   quantization=model.get("quantization", "UNVERIFIED"),
                                   protocol="openai-embeddings")
        result["status"] = "PARTIAL"
    except (OSError, ValueError, urllib.error.URLError) as error:
        result["embedding"]["reason"] = str(error)[:256]
    if classifier_selected:
        result["reranker"] = classifier_rank(request["classifier"], query, candidates, deadline)
    else:
        token_rerank(result["reranker"], models, query, candidates, call)
    available = [result["embedding"]["status"] == "AVAILABLE", result["reranker"]["status"] == "AVAILABLE"]
    result["status"] = "AVAILABLE" if all(available) else "PARTIAL" if any(available) else "UNAVAILABLE"
    return result


def score_candidates(query, candidates, call, model, partial_scores):
    for candidate in candidates:
        response = call("/v1/responses", {
            "model": model, "instructions": RERANK_SYSTEM,
            "input": f"<Instruct>: {RERANK_INSTRUCTION}\n<Query>: {query}\n<Document>: {candidate['body']}",
            "max_output_tokens": 1, "temperature": 1,
            "reasoning": {"effort": "none"}, "include": ["message.output_text.logprobs"],
            "top_logprobs": 20, "store": False, "stream": False,
        })
        score, evidence = rerank_score(response, expected_model=model)
        partial_scores.append({"knowledge_id": candidate["knowledge_id"],
                               "knowledge_version": candidate["knowledge_version"],
                               "score": score, **evidence})
    partial_scores.sort(key=lambda r: (-r["score"], r["knowledge_id"]))


def token_rerank(result: dict, models: list, query: str, candidates: list[dict], call) -> None:
    partial_scores = []
    try:
        reranker = next((m for m in models if isinstance(m, dict) and m.get("id") == RERANK_MODEL), None)
        if reranker is None or reranker.get("state") != "loaded":
            raise Unavailable("reranker model is not already loaded; JIT loading forbidden")
        score_candidates(query, candidates, call, RERANK_MODEL, partial_scores)
        result.update(status="AVAILABLE", verification="VERIFIED_RESPONSE",
                      rank=partial_scores, quantization=reranker.get("quantization", "UNVERIFIED"))
    except (OSError, ValueError, urllib.error.URLError) as error:
        result.update(reason=str(error)[:256], partial_scores=partial_scores)


def classifier_rank(selection: object, query: str, candidates: list[dict], deadline: float) -> dict:
    result = {"status": "UNAVAILABLE", "model": RERANK_MODEL, "model_version": "UNVERIFIED",
              "protocol": CLASSIFIER_PROTOCOL, "rank": [], "verification": "UNVERIFIED"}
    if isinstance(selection, dict) and set(selection) == {"unavailable"}:
        reason = selection["unavailable"]
        if isinstance(reason, str) and reason in {
            "CLASSIFIER_NOT_REGISTERED", "CLASSIFIER_BUSY", "CLASSIFIER_PLATFORM_UNAVAILABLE",
            "CLASSIFIER_RESOURCE_MISSING", "CLASSIFIER_RESOURCE_INVALID", "CLASSIFIER_RESOURCE_MISMATCH",
            "CLASSIFIER_LOCK_INVALID", "CLASSIFIER_STARTUP_TIMEOUT", "CLASSIFIER_START_FAILED",
            "CLASSIFIER_SESSION_UNAVAILABLE",
        }:
            result["reason"] = reason
            return result
    if not isinstance(selection, dict) or set(selection) != {"port", "token"}:
        raise ValueError("invalid Core classifier selection")
    port, token = selection["port"], selection["token"]
    if (type(port) is not int or not 1 <= port <= 65535 or not isinstance(token, str)
            or len(token) != 48 or not all(c in "0123456789abcdef" for c in token)):
        raise ValueError("invalid Core classifier session")
    result.update(model_version=CLASSIFIER_MODEL_SHA256, runtime_version=CLASSIFIER_RUNTIME)
    base = f"http://127.0.0.1:{port}"
    try:
        # A bound llama.cpp listener may still be loading its model. The health
        # exchange contains no query or candidate. POST the classified batch once.
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise Unavailable("classifier readiness timeout")
            try:
                health = http("/health", timeout=min(1.0, remaining), base=base, token=token)
                if health.get("status") != "ok":
                    raise Unavailable("classifier not ready")
                break
            except urllib.error.HTTPError as error:
                if error.code != 503:
                    raise
            time.sleep(min(0.1, max(0.0, deadline - time.monotonic())))
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise Unavailable("classifier request budget exhausted")
        response = http("/v1/rerank", {"model": RERANK_MODEL, "query": query,
                        "documents": [c["body"] for c in candidates], "top_n": len(candidates)},
                        timeout=remaining, base=base, token=token)
        result.update(status="AVAILABLE", verification="VERIFIED_RESPONSE",
                      rank=classifier_rows(response, candidates))
    except (OSError, ValueError, urllib.error.URLError):
        # Never copy endpoint URLs, credentials, or provider-supplied error text.
        result["reason"] = "CLASSIFIER_RESPONSE_UNAVAILABLE"
    return result


def classifier_rows(response: dict, candidates: list[dict]) -> list[dict]:
    rows = response.get("results")
    if response.get("model") != RERANK_MODEL or not isinstance(rows, list) or len(rows) != len(candidates):
        raise Unavailable("invalid classifier response identity or row count")
    normalized = []
    seen = set()
    for row in rows:
        if not isinstance(row, dict):
            raise Unavailable("invalid classifier result")
        index, score = row.get("index"), row.get("relevance_score")
        if type(index) is not int or not 0 <= index < len(candidates) or index in seen:
            raise Unavailable("invalid classifier index")
        if type(score) not in (int, float) or not math.isfinite(score) or not 0 <= score <= 1:
            raise Unavailable("invalid classifier probability")
        seen.add(index)
        candidate = candidates[index]
        normalized.append({"knowledge_id": candidate["knowledge_id"],
                           "knowledge_version": candidate["knowledge_version"], "score": score,
                           "score_kind": CLASSIFIER_PROTOCOL})
    return sorted(normalized, key=lambda row: (-row["score"], row["knowledge_id"]))


def rerank_score(response: dict, expected_model: str = RERANK_MODEL) -> tuple[float, dict]:
    """Require exact yes/no from the same first output-token distribution."""
    if not isinstance(response, dict) or response.get("model") != expected_model:
        raise Unavailable("reranker model mismatch")
    if response.get("status") != "completed" or response.get("error") is not None:
        raise Unavailable("reranker response did not complete")
    usage = response.get("usage")
    if not isinstance(usage, dict) or not isinstance(usage.get("output_tokens_details"), dict):
        raise Unavailable("reranker reasoning usage unavailable")
    reasoning = usage["output_tokens_details"].get("reasoning_tokens")
    if type(reasoning) is not int or reasoning != 0 or usage.get("output_tokens") != 1:
        raise Unavailable("reranker first-token position consumed by reasoning")
    output = response.get("output")
    if not isinstance(output, list):
        raise Unavailable("reranker output unavailable")
    positions = []
    for message in output:
        if (not isinstance(message, dict) or message.get("type") != "message"
                or message.get("role") != "assistant" or message.get("status") != "completed"):
            raise Unavailable("reranker output contains non-message positions")
        content = message.get("content")
        if not isinstance(content, list):
            raise Unavailable("invalid reranker content")
        for item in content:
            if not isinstance(item, dict) or item.get("type") != "output_text" or not isinstance(item.get("logprobs"), list):
                raise Unavailable("reranker output logprobs unavailable")
            positions.extend(item["logprobs"])
    if len(positions) != 1 or not isinstance(positions[0], dict):
        raise Unavailable("reranker requires exactly one first-token position")
    token = positions[0]
    if token.get("token") not in ("yes", "no"):
        raise Unavailable("reranker generated a non-exact yes/no token")
    choices = token.get("top_logprobs")
    if not isinstance(choices, list):
        raise Unavailable("reranker top_logprobs unavailable")
    probabilities = {}
    for choice in choices:
        if not isinstance(choice, dict):
            raise Unavailable("invalid reranker logprob entry")
        if choice.get("token") in ("yes", "no"):
            name, value = choice["token"], choice.get("logprob")
            if name in probabilities or type(value) not in (int, float) or not math.isfinite(value) or value > 0:
                raise Unavailable("invalid exact-token logprob")
            probabilities[name] = value
    if set(probabilities) != {"yes", "no"}:
        raise Unavailable("reranker missing exact yes/no logprobs; no substitute permitted")
    selected = token.get("logprob")
    if (type(selected) not in (int, float) or not math.isfinite(selected)
            or selected != probabilities[token["token"]]):
        raise Unavailable("reranker generated-token probability mismatch")
    difference = probabilities["yes"] - probabilities["no"]
    score = (1 / (1 + math.exp(-difference)) if difference >= 0
             else math.exp(difference) / (1 + math.exp(difference)))
    return score, {"yes_logprob": probabilities["yes"], "no_logprob": probabilities["no"],
                   "reasoning_tokens": 0}


def main() -> int:
    if sys.argv[1:] == ["--hello"]:
        print(json.dumps({"schema": "archeaxis.derived-worker-hello/v1",
                          "capability": "search.semantic", "version": 1}))
        return 0
    # Sidecar mode is this route's wiring, exactly as machine.answer does it: the launch declares
    # the capability, and the packaging readiness check starts the worker with --staging-root and
    # requires the transport hello. Without this branch the route is served (the Core reaches it
    # through its own derived route) but can never be reported ready, so a runtime that declares
    # it fails its own readiness check while the feature works.
    if "--staging-root" in sys.argv:
        import argparse
        import importlib.util
        from pathlib import Path

        candidates = (
            Path(__file__).resolve().parent.parent / "transport" / "text_ndjson.py",
            Path(__file__).resolve().parents[2] / "services" / "python-workers" / "transport"
            / "text_ndjson.py",
        )
        transport_path = next((p for p in candidates if p.is_file()), candidates[0])
        spec = importlib.util.spec_from_file_location("search.semantic_transport", transport_path)
        if spec is None or spec.loader is None:
            print(json.dumps({"error": "transport module is missing"}))
            return 1
        transport = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(transport)
        sidecar = argparse.ArgumentParser(description=__doc__)
        sidecar.add_argument("--staging-root", type=Path, required=True)
        sidecar.add_argument("--artifact-root", type=Path, default=None)
        args = sidecar.parse_args()
        return transport.serve_stdio(WORKER_IDENTITY, ["search.semantic"], args.staging_root,
                                     args.artifact_root)
    try:
        raw = sys.stdin.buffer.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("request exceeds byte bound")
        result = rank(json.loads(raw))
    except (ValueError, TypeError) as error:
        result = {"schema": SCHEMA, "status": "INVALID_REQUEST", "reason": str(error)[:256]}
    print(json.dumps(result, allow_nan=False, ensure_ascii=False))
    return 0 if result["status"] == "AVAILABLE" else 2


if __name__ == "__main__":
    raise SystemExit(main())
