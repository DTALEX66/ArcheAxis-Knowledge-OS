"""Synthetic, offline tests of the two asset openers. No runtime qualification."""
import hashlib
import importlib.util
import io
from pathlib import Path
from types import SimpleNamespace
import urllib.error
import urllib.request

import pytest

CI = Path(__file__).absolute().parents[1] / "scripts" / "ci"
URL = "https://raw.githubusercontent.com/fixture/pinned/asset"
DATA = b"synthetic identity only"
SHA = hashlib.sha256(DATA).hexdigest()


class Response(io.BytesIO):
    def geturl(self):
        return URL


@pytest.fixture(params=("prepare_windows_ocr", "prepare_common_asr"))
def opener(request, monkeypatch, tmp_path):
    path = CI / (request.param + ".py")
    spec = importlib.util.spec_from_file_location(request.param, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    calls, waits, failures = [], [], []
    clock = SimpleNamespace(now=0)

    def sleep(seconds):
        waits.append(seconds)
        clock.now += seconds

    def fetch(req, timeout):
        calls.append((req.full_url, req.get_method(), timeout))
        if failures:
            code, retry, elapsed = failures.pop(0)
            clock.now += elapsed
            headers = {} if retry is None else {"Retry-After": retry}
            raise urllib.error.HTTPError(req.full_url, code, "synthetic", headers, io.BytesIO())
        return Response(DATA)

    monkeypatch.setattr(module._http, "time", SimpleNamespace(monotonic=lambda: clock.now, sleep=sleep))
    monkeypatch.setattr(urllib.request, "urlopen", fetch)

    def get(name="asset", digest=SHA):
        target = tmp_path / name
        if request.param == "prepare_windows_ocr":
            module.download(URL + name, target, digest, len(DATA))
        else:
            module.download(URL + name, target, {"bytes": len(DATA), "sha256": digest})
        return target.read_bytes()

    return get, calls, waits, failures


def test_retries_only_unopened_asset_with_original_url_and_one_timeout(opener):
    get, calls, waits, failures = opener
    assert get("first") == DATA
    failures.extend([(503, None, 1), (429, "3", 1)])
    assert get("second") == DATA
    assert not failures and waits == [1, 3]
    assert calls == [(URL+"first", "GET", 60), (URL+"second", "GET", 60),
                     (URL+"second", "GET", 58), (URL+"second", "GET", 54)]


@pytest.mark.parametrize("faults,delays", [
    ([(502, None, 0), (504, None, 0), (503, None, 0)], [1, 2]),
    ([(404, None, 0)], []),
    ([(403, None, 0)], []),
    ([(429, "30", 0)], []),
    ([(503, "unknown", 0)], []),
    ([(503, None, 59)], []),
])
def test_exhaustion_and_permanent_or_unserviceable_errors_fail_closed(opener, tmp_path, faults, delays):
    get, calls, waits, failures = opener
    failures.extend(faults)
    with pytest.raises(urllib.error.HTTPError) as error:
        get()
    assert error.value.code == faults[-1][0] and error.value.closed
    assert not failures and len(calls) == len(faults) and waits == delays
    assert not (tmp_path / "asset").exists()


def test_hash_mismatch_never_retries(opener):
    get, calls, waits, _ = opener
    with pytest.raises(ValueError, match="SHA mismatch"):
        get(digest="0" * 64)
    assert len(calls) == 1 and not waits


def test_interrupted_stream_never_reopens_or_overwrites(opener, tmp_path, monkeypatch):
    get, calls, waits, _ = opener
    def interrupt(self, size):
        if self.tell():
            raise urllib.error.HTTPError(URL, 503, "synthetic", {}, io.BytesIO())
        return io.BytesIO.read(self, 1)
    monkeypatch.setattr(Response, "read", interrupt)
    with pytest.raises(urllib.error.HTTPError):
        get()
    assert len(calls) == 1 and not waits
    assert (tmp_path / "asset").read_bytes() == DATA[:1]
