"""Local model transport: numeric loopback, no proxies or redirects."""
import ipaddress
import urllib.parse
import urllib.request


class NoLocalRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Local model redirects are refused")


def local_urlopen(request, timeout):
    url = request.full_url if isinstance(request, urllib.request.Request) else request
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "http" or parsed.username or parsed.password or parsed.fragment:
        raise ValueError("Invalid local model endpoint")
    host = "127.0.0.1" if parsed.hostname == "localhost" else parsed.hostname
    try:
        if not ipaddress.ip_address(host).is_loopback:
            raise ValueError("Remote model endpoint refused")
    except (ValueError, TypeError) as error:
        raise ValueError("Numeric loopback model endpoint required") from error
    port = parsed.port
    netloc = (f"[{host}]" if ":" in host else host) + (f":{port}" if port is not None else "")
    canonical = urllib.parse.urlunsplit(("http", netloc, parsed.path, parsed.query, ""))
    if isinstance(request, urllib.request.Request):
        request = urllib.request.Request(canonical, data=request.data, headers=dict(request.header_items()), method=request.get_method())
    else:
        request = canonical
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), NoLocalRedirect()).open(request, timeout=timeout)


MAX_MODEL_RESPONSE_BYTES = 4 * 1024 * 1024


def read_identity_body(response, limit, measurements=None):
    """Read the local provider body once. urllib doesn't decompress Content-Encoding.

    Refuse encoded responses before reading so there is only one byte budget.
    The caller owns the response context and closes it on every failure.
    """
    headers = getattr(response, "headers", None)
    declared_length = None
    if headers is not None:
        encodings = headers.get_all("Content-Encoding", [])
        if len(encodings) > 1 or (encodings and encodings[0].strip().lower() != "identity"):
            raise ValueError("Local model response encoding is unsupported")
        lengths = headers.get_all("Content-Length", [])
        if lengths:
            # A sized HTTPResponse.read() may return a complete-looking JSON
            # prefix when the peer disconnects before its advertised length.
            # Never publish that prefix as a completed model response.
            if len(lengths) != 1 or headers.get_all("Transfer-Encoding", []):
                raise ValueError("Local model response framing is ambiguous")
            length = lengths[0].strip()
            if not length.isascii() or not length.isdecimal():
                raise ValueError("Local model response length is invalid")
            declared_length = int(length)
            if declared_length > limit:
                raise ValueError("Local model response exceeds size limit")
    raw = response.read(limit + 1)
    if measurements is not None:
        measurements["response_bytes"] = len(raw)
    if len(raw) > limit:
        raise ValueError("Local model response exceeds size limit")
    if declared_length is not None and len(raw) != declared_length:
        raise ValueError("Local model response length is incomplete")
    return raw


class LocalModelDestinationUnverified(ValueError):
    """Refused before supplying material to a declared local model."""


def reject_known_cloud_model(model):
    # The model label is an additional refusal signal, never proof of locality.
    last = model.rsplit("/", 1)[-1].lower() if isinstance(model, str) else ""
    if not last or last == "cloud" or last.endswith((":cloud", "-cloud")):
        raise LocalModelDestinationUnverified("Remote or unverifiable model destination")


def ollama_local_metadata(payload, model):
    """Verify exact on-disk Ollama model evidence without releasing any prompt.
    Source: official Ollama API ModelSummary remote_host/remote_model/size/digest.
    """
    import re
    reject_known_cloud_model(model)
    if not isinstance(payload, dict) or not isinstance(payload.get("models"), list):
        raise LocalModelDestinationUnverified("Invalid Ollama inventory metadata")
    aliases = {model}
    if ":" not in model.rsplit("/", 1)[-1]:
        aliases.add(model + ":latest")
    candidates = [item for item in payload["models"] if isinstance(item, dict)
                  and any(isinstance(item.get(k), str) and item[k] in aliases for k in ("name", "model"))]
    if len(candidates) != 1:
        raise LocalModelDestinationUnverified("Ollama model evidence unavailable or ambiguous")
    item = candidates[0]
    # Both supplied identity fields must refer to the same selected alias.
    identities = [item[k] for k in ("name","model") if k in item]
    if any(not isinstance(value,str) or value not in aliases for value in identities):
        raise LocalModelDestinationUnverified("Ollama model metadata identity mismatch")
    # Missing optional remote fields are allowed for older local models. An
    # actual positive on-disk artifact and a digest are still required.
    if (item.get("remote_host") or item.get("remote_model") or type(item.get("size")) is not int
            or item["size"] <= 0 or not isinstance(item.get("digest"), str)
            or not re.fullmatch(r"(?:sha256:)?[a-f0-9]{64}", item["digest"])):
        raise LocalModelDestinationUnverified("Ollama remote or unverified model artifact")
    return True


def ollama_metadata_base(base, protocol):
    """Native Ollama or known local Ollama-compatible ports only.
    Arbitrary OpenAI gateways cannot be proved offline by the port/protocol.
    """
    parsed = urllib.parse.urlsplit(base)
    if protocol == "ollama":
        return base.rstrip("/")
    if protocol in ("openai", "openai-buffered", "openai-responses") and parsed.port in (11434, 12434) and parsed.path.rstrip("/") in ("", "/v1"):
        return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, "", "", ""))
    return None


def preflight_local_model(endpoint, model, timeout, *, opener=None):
    """Run a no-material metadata check where the protocol identifies Ollama.
    Returns whether an Ollama metadata check occurred; never returns an
    assertion that a generic local OpenAI-compatible process cannot forward.
    """
    import json
    if opener is None:
        opener = local_urlopen
    reject_known_cloud_model(model)
    local_base = ollama_metadata_base(endpoint["base"], endpoint["protocol"])
    if local_base is None:
        return False
    if not timeout > 0:
        raise TimeoutError("Local metadata budget expired")
    try:
        with opener(local_base + "/api/tags", timeout=min(5, timeout)) as response:
            payload = json.loads(read_identity_body(response, MAX_MODEL_RESPONSE_BYTES).decode("utf-8"))
    except (ValueError, OSError, TypeError, AttributeError) as error:
        raise LocalModelDestinationUnverified("Ollama local model metadata unavailable") from error
    return ollama_local_metadata(payload, model)
