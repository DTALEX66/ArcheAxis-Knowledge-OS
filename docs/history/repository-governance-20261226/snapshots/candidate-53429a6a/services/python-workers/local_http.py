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
