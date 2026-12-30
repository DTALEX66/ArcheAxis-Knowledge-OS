"""Synthetic loopback servers prove image requests cannot follow redirects."""
import base64
import importlib.util
import io
import json
import threading
from urllib.error import HTTPError, URLError
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest


def load_caption():
    path = Path(__file__).resolve().parents[1] / "services/python-workers/vision/worker_caption.py"
    spec = importlib.util.spec_from_file_location("caption_local_transport_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("base", ["http://example.com/v1", "https://127.0.0.1/v1", "http://user:password@127.0.0.1/v1", "http://127.0.0.1/v1#fragment", "http://127.0.0.1.evil.invalid/v1"])
def test_private_image_endpoint_refused_before_open(base, monkeypatch):
    caption = load_caption()
    calls = []
    monkeypatch.setattr(caption.urllib.request, "build_opener", lambda *args: calls.append(args))
    with pytest.raises(ValueError):
        caption._call({"base": base, "protocol": "openai"}, "synthetic-model", "c3ludGhldGlj", 2)
    assert calls == []


@pytest.mark.parametrize("status", [301, 302, 303, 307, 308])
@pytest.mark.parametrize("method", ["GET", "POST"])
def test_caption_redirect_and_inherited_proxy_never_receive_image(status, method, monkeypatch):
    caption = load_caption()
    counts = {"source": 0, "target": 0}

    class Target(BaseHTTPRequestHandler):
        def do_GET(self):
            counts["target"] += 1
            self.send_response(200); self.end_headers(); self.wfile.write(b"{}")
        do_POST = do_GET
        def log_message(self, *args):
            pass

    target = ThreadingHTTPServer(("127.0.0.1", 0), Target)

    class Source(BaseHTTPRequestHandler):
        def do_GET(self):
            counts["source"] += 1
            if self.command == "POST":
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                assert body["messages"][0]["content"][1]["image_url"]["url"].endswith("c3ludGhldGlj")
            self.send_response(status)
            self.send_header("Location", f"http://127.0.0.1:{target.server_port}/sink")
            self.end_headers()
        do_POST = do_GET
        def log_message(self, *args):
            pass

    source = ThreadingHTTPServer(("127.0.0.1", 0), Source)
    threads = [threading.Thread(target=s.serve_forever, daemon=True) for s in (source, target)]
    for thread in threads:
        thread.start()
    monkeypatch.setenv("HTTP_PROXY", "http://127.0.0.1:1")
    monkeypatch.setenv("ALL_PROXY", "http://127.0.0.1:1")
    monkeypatch.setenv("NO_PROXY", "")
    endpoint = {"base": f"http://127.0.0.1:{source.server_port}/v1", "protocol": "openai"}
    try:
        if method == "POST":
            with pytest.raises(ValueError, match="redirect"):
                caption._call(endpoint, "synthetic-model", "c3ludGhldGlj", 2)
        else:
            assert caption._installed_models(endpoint) == []
        assert counts == {"source": 1, "target": 0}
    finally:
        for server in (source, target):
            server.shutdown(); server.server_close()
        for thread in threads:
            thread.join(timeout=2)
            assert not thread.is_alive()


def test_reasoning_only_is_not_a_description(monkeypatch):
    caption = load_caption()

    class Response(io.BytesIO):
        def __init__(self):
            super().__init__(json.dumps({"choices": [{"message": {"content": "", "reasoning_content": "synthetic internal reasoning"}}]}).encode())
        def read(self, size=-1):
            assert size == caption.MAX_MODEL_RESPONSE_BYTES + 1
            return super().read(size)

    monkeypatch.setattr(caption, "local_urlopen", lambda *args, **kwargs: Response())
    assert caption._call({"base": "http://127.0.0.1/v1", "protocol": "openai"}, "synthetic-model", "c3ludGhldGlj", 2) == ""


@pytest.mark.parametrize(("failure", "code", "status"), [
    (TimeoutError("synthetic timeout"), "transport_timeout", None),
    (URLError(ConnectionResetError("synthetic reset")), "transport_connection", None),
    (URLError("synthetic unresolved transport"), "transport_failed", None),
    (HTTPError("http://127.0.0.1/v1", 503, "private response text", None, None), "http_response", 503),
    (ValueError("synthetic bad response"), "protocol_refused", None),
])
def test_caption_records_failure_class_without_retry_or_provider_text(tmp_path, monkeypatch, failure, code, status):
    caption = load_caption()
    image = tmp_path / "selected.jpg"
    image.write_bytes(b"synthetic marker")
    calls = []

    def fail(*args, **kwargs):
        calls.append(True)
        raise failure

    monkeypatch.setattr(caption, "local_urlopen", fail)
    endpoint = {"base": "http://127.0.0.1/v1", "protocol": "openai", "model": "synthetic-model"}
    with pytest.raises(caption.CaptionError) as seen:
        caption.describe(image, require_identity=True, endpoint_override=endpoint)
    assert calls == [True]
    assert (seen.value.code, seen.value.http_status) == (code, status)
    assert "private response text" not in str(seen.value)


@pytest.mark.parametrize(("description","metadata","code"), [
    ("", {}, "response_empty"),
    ("text", {"actual_model":"", "finish_reason":"stop"}, "response_identity_unverified"),
    ("text", {"actual_model":"synthetic-model", "finish_reason":"unknown"}, "response_identity_unverified"),
])
def test_caption_empty_or_missing_identity_remain_distinct_terminal_states(tmp_path, monkeypatch, description, metadata, code):
    caption = load_caption()
    image = tmp_path / "selected.jpg"
    image.write_bytes(b"synthetic marker")

    def call(*args, receipt=None, **kwargs):
        receipt.update(metadata)
        return description

    monkeypatch.setattr(caption, "_call", call)
    endpoint = {"base": "http://127.0.0.1/v1", "protocol": "openai", "model": "synthetic-model"}
    with pytest.raises(caption.CaptionError) as seen:
        caption.describe(image, require_identity=True, endpoint_override=endpoint)
    assert seen.value.code == code


@pytest.mark.parametrize(
    ("suffix", "expected_mime", "raw"),
    [
        (".png", "image/png", b"\x89PNG\r\n\x1a\nSYNTHETIC"),
        (".jpg", "image/jpeg", b"\xff\xd8\xffSYNTHETIC"),
        (".jpeg", "image/jpeg", b"\xff\xd8\xffSYNTHETIC"),
        (".webp", "image/webp", b"RIFF\x00\x00\x00\x00WEBPSYNTHETIC"),
        (".bmp", "image/bmp", b"BMSYNTHETIC"),
        (".tiff", "image/tiff", b"II\x2a\x00SYNTHETIC"),
    ],
)
@pytest.mark.parametrize("require_identity", [False, True])
def test_openai_image_mime_matches_declared_suffix_and_preserves_bytes(
    tmp_path, monkeypatch, suffix, expected_mime, raw, require_identity
):
    # These are synthetic marker bytes, not valid images: this tests transport
    # labeling and exact bytes, not MIME sniffing or image decoding.
    caption = load_caption()
    image = tmp_path / ("synthetic" + suffix)
    image.write_bytes(raw)
    calls = []

    class Response(io.BytesIO):
        def __init__(self):
            super().__init__(json.dumps({
                "model": "synthetic-model",
                "choices": [{"message": {"content": "synthetic description"}, "finish_reason": "stop"}],
            }).encode("utf-8"))

        def read(self, size=-1):
            assert size == caption.MAX_MODEL_RESPONSE_BYTES + 1
            return super().read(size)

    def capture(request, **kwargs):
        calls.append((request, kwargs))
        return Response()

    monkeypatch.setattr(caption, "local_urlopen", capture)
    endpoint = {"base": "http://127.0.0.1:1234/v1", "protocol": "openai", "model": "synthetic-model"}
    result = caption.describe(image, "synthetic-model", require_identity=require_identity, endpoint_override=endpoint)

    assert result["description"] == "synthetic description"
    assert len(calls) == 1
    request, _ = calls[0]
    assert request.full_url == "http://127.0.0.1:1234/v1/chat/completions"
    assert request.get_method() == "POST"
    body = json.loads(request.data)
    assert body["model"] == "synthetic-model"
    data_url = body["messages"][0]["content"][1]["image_url"]["url"]
    assert data_url == f"data:{expected_mime};base64,{base64.b64encode(raw).decode('ascii')}"
    if require_identity:
        assert result["engine_receipt"]["mime"] == expected_mime
        assert result["engine_receipt"]["actual_model"] == "synthetic-model"
        assert result["engine_receipt"]["completion_state"] == "complete"
    else:
        assert result["engine_receipt"] is None

def test_inventory_does_not_choose_or_send_an_image(tmp_path, monkeypatch):
    caption = load_caption()
    endpoint = {"base": "http://127.0.0.1:1234/v1", "protocol": "openai", "model": None}
    monkeypatch.setattr(caption, "_endpoint", lambda: endpoint)
    monkeypatch.setattr(caption, "_installed_models", lambda _: ["custom/vision"])
    monkeypatch.setattr(caption, "_call", lambda *a, **k: pytest.fail("image sent without selection"))
    assert caption.probe()["reason"] == "MODEL_NOT_SELECTED"
    image = tmp_path / "input.jpg"
    image.write_bytes(b"synthetic")
    with pytest.raises(caption.CaptionError) as error:
        caption.describe(image)
    assert error.value.code == "model_not_selected"
    assert caption.probe("custom/vision")["capability"] is True

@pytest.mark.parametrize("protocol,base",[("ollama","http://127.0.0.1:11434"),("openai","http://127.0.0.1:11434/v1")])
def test_remote_metadata_prevents_image_upload(monkeypatch,protocol,base):
    import io,json
    caption=load_caption()
    calls=[]
    def transport(request,timeout):
        calls.append(request)
        assert isinstance(request,str) and request.endswith("/api/tags")
        return io.BytesIO(json.dumps({"models":[{"name":"synthetic-model","size":10,"digest":"a"*64,"remote_model":"remote"}]}).encode())
    monkeypatch.setattr(caption,"local_urlopen",transport)
    with pytest.raises(ValueError):
        caption._call({"base":base,"protocol":protocol},"synthetic-model","c3ludGhldGlj",2)
    assert len(calls)==1


def test_core_fixed_visual_identity_and_budget_never_accepts_another_model(tmp_path,monkeypatch):
    caption = load_caption()
    image=tmp_path/"fixture.png";image.write_bytes(b"synthetic")
    monkeypatch.setenv("ARCHEAXIS_CAPTION_FIXED","1")
    monkeypatch.setenv("ARCHEAXIS_CAPTION_MAX_TOKENS","128")
    monkeypatch.setenv("ARCHEAXIS_CAPTION_TIMEOUT","5")
    calls=[]
    def fake(req,timeout):
        body=json.loads(req.data);calls.append((body["model"],body["max_tokens"],timeout))
        return io.BytesIO(json.dumps({"model":"other-model","choices":[{"message":{"content":"description"},"finish_reason":"stop"}]}).encode())
    monkeypatch.setattr(caption,"local_urlopen",fake)
    with pytest.raises(caption.CaptionError,match="saved model"):
        caption.describe(image,model="fixed",endpoint_override={"base":"http://127.0.0.1:1234/v1","protocol":"openai","model":"fixed"})
    assert len(calls)==1 and calls[0][:2]==("fixed",128) and 0<calls[0][2]<=5
