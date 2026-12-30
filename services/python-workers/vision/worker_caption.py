#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ArcheAxis vNext vision worker: diagram/scene description (F04 layer 2).

Sends the image to a local vision model over HTTP and returns a structured description separate
from OCR text. This lane NEVER claims OCR accuracy: text is handled by worker_ocr; descriptions are
model output labeled with model + prompt version for reproducibility.

LM Studio over its OpenAI-compatible API is the current local runtime. Automatic discovery never
probes Ollama, including when LM Studio is unavailable or a staged manifest is missing. Explicit
`ARCHEAXIS_CAPTION_ENDPOINT` / `_MODEL` / `_PROTOCOL` remain operator overrides; legacy protocol
support is opt-in only. The resolved model and protocol are carried through to the receipt.

Only models that pass the capability probe are reported as usable.

Usage:
    python worker_caption.py <image-file> [--model NAME]
    python worker_caption.py --probe [--model NAME]
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from http.client import HTTPException
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from local_http import MAX_MODEL_RESPONSE_BYTES, local_urlopen, read_identity_body, preflight_local_model, LocalModelDestinationUnverified

ENGINE = "python-worker-caption"
ENGINE_VERSION = "0.2.0"
# R15/F04: the identity advertised in the sidecar handshake for this route.
WORKER_IDENTITY = "python-worker-caption-ndjson"

# Discovery identifies a service only. The caller must select a model.
OPENAI_BASE = "http://127.0.0.1:1234/v1"

FALLBACK_LANES = [
    {"protocol": "openai", "base": OPENAI_BASE, "model": None, "name": "undeclared-fallback"},
]


def _declared_lanes() -> list[dict]:
    """The caption lanes the capability manifest declares, or the fallback list.

    Resolution is by file path because a worker runs as a standalone script with no package
    import path. A declaration that cannot be read is not treated as "no lanes": it is reported
    by the caller through the same `declared: False` marker this returns, so an unread manifest
    cannot quietly become an unreachable model.
    """
    module_path = Path(__file__).resolve().parent.parent / "tool_paths.py"
    if not module_path.is_file():
        return [dict(lane, declared=False) for lane in FALLBACK_LANES]
    import importlib.util

    spec = importlib.util.spec_from_file_location("worker_caption_tool_paths", module_path)
    if spec is None or spec.loader is None:
        return [dict(lane, declared=False) for lane in FALLBACK_LANES]
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
        lanes = [lane for lane in module.local_runtime_lanes(role="caption")
                 if lane.get("protocol") == "openai"]
    except Exception:  # noqa: BLE001 - an unread declaration must not look like an empty host
        return [dict(lane, declared=False) for lane in FALLBACK_LANES]
    if not lanes:
        return [dict(lane, declared=False) for lane in FALLBACK_LANES]
    return [{**lane, "model": None, "declared": True} for lane in lanes]


PROMPT_TEMPLATE = (
    "Describe this image for a knowledge workspace. "
    "State the dominant text layer briefly, then the structure/entities/diagram "
    "elements, then anything notable. Answer in the language of the dominant "
    "text when detectable, otherwise English. Keep under 200 words. "
    "Do not invent facts; mark uncertainty explicitly."
)
PROMPT_VERSION = "archeaxis.vnext/v1 2026-09-05"


def _env(name: str) -> str:
    return os.environ.get(name, "").strip()


def _endpoint() -> dict:
    """Which vision endpoint to use, and under which protocol.

    Explicit configuration wins; otherwise every lane the capability declaration names is
    probed in declared order and the first that answers is used. The result carries the
    protocol because the request body and the response field differ between them, and a caller
    that assumed one shape would break on the other. When nothing answers, the failure names
    each declared lane and where it came from, instead of pointing at one hardcoded address.
    """
    chosen = _env("ARCHEAXIS_CAPTION_MODEL") or None
    explicit = _env("ARCHEAXIS_CAPTION_ENDPOINT")
    if explicit:
        protocol = _env("ARCHEAXIS_CAPTION_PROTOCOL") or (
            "openai" if explicit.rstrip("/").endswith("/v1") else "ollama")
        return {
            "protocol": protocol,
            "base": explicit.rstrip("/"),
            "model": chosen,
            "discovered": False,
        }
    lanes = [{**lane, "model": chosen} for lane in _declared_lanes()]
    for candidate in lanes:
        try:
            with local_urlopen(
                    f"{candidate['base']}/{'models' if candidate['protocol'] == 'openai' else 'api/tags'}",
                    timeout=3):
                return {key: candidate[key] for key in ("protocol", "base", "model")} | {
                    "discovered": True, "resource": candidate.get("name")}
        except Exception:  # noqa: BLE001 - a candidate that is not running is not an error
            continue
    # Nothing answered: report the first declared lane so the failure names a concrete endpoint,
    # and say which declaration the lanes came from so an unread manifest is visible here.
    first = lanes[0]
    return {"protocol": first["protocol"], "base": first["base"], "model": first["model"],
            "discovered": False, "resource": first.get("name"),
            "declared_lanes": [{"protocol": lane["protocol"], "base": lane["base"],
                                "from_declaration": bool(lane.get("declared"))} for lane in lanes]}


def _installed_models(endpoint: dict) -> list[str]:
    path = "/models" if endpoint["protocol"] == "openai" else "/api/tags"
    try:
        with local_urlopen(f"{endpoint['base']}{path}", timeout=5) as response:
            payload = json.loads(read_identity_body(response, MAX_MODEL_RESPONSE_BYTES).decode("utf-8"))
    except Exception:  # noqa: BLE001
        return []
    if endpoint["protocol"] == "openai":
        return sorted(item.get("id", "") for item in payload.get("data", []))
    return sorted(item.get("name", "") for item in payload.get("models", []))


def probe(model: str | None = None) -> dict:
    endpoint = _endpoint()
    model = model or endpoint["model"]
    installed = _installed_models(endpoint)
    if not installed:
        lanes = endpoint.get("declared_lanes") or [
            {"protocol": endpoint["protocol"], "base": endpoint["base"]}]
        return {
            "capability": False,
            "reason": ("no declared vision lane answered: "
                       + "; ".join(f"{lane['protocol']}@{lane['base']}"
                                    + ("" if lane.get("from_declaration") is not False else " (undeclared fallback)")
                                    for lane in lanes)),
            "engine": ENGINE,
            "endpoint": endpoint["base"],
            "protocol": endpoint["protocol"],
        }
    if not model or not model.strip():
        return {"capability": False, "reason": "MODEL_NOT_SELECTED", "engine": ENGINE,
                "available": installed, "protocol": endpoint["protocol"], "endpoint": endpoint["base"]}
    if model not in installed:
        return {
            "capability": False,
            "reason": f"model {model} not installed",
            "engine": ENGINE,
            "available": installed,
            "endpoint": endpoint["base"],
            "protocol": endpoint["protocol"],
        }
    return {
        "capability": True,
        "engine": ENGINE,
        "engine_version": ENGINE_VERSION,
        "model": model,
        "endpoint": endpoint["base"],
        "protocol": endpoint["protocol"],
        "prompt_version": PROMPT_VERSION,
        "note": "model availability only; description quality is measured separately",
    }


def _call(endpoint: dict, model: str, encoded: str, timeout_s: int, *, receipt: dict | None = None) -> str:
    """One vision request, in whichever protocol the endpoint speaks."""
    max_tokens = min(400, int(_env("ARCHEAXIS_CAPTION_MAX_TOKENS") or 400)) if _env("ARCHEAXIS_CAPTION_FIXED") == "1" else 400
    if endpoint["protocol"] == "openai":
        url = f"{endpoint['base']}/chat/completions"
        body = {
            "model": model,
            "max_tokens": max_tokens,
            "messages": [{
                "role": "user",
                "content": [
                    {"type": "text", "text": PROMPT_TEMPLATE},
                    {"type": "image_url",
                     "image_url": {"url": f"data:{receipt.get('mime', 'image/png') if receipt is not None else 'image/png'};base64,{encoded}"}},
                ],
            }],
        }
    else:
        url = f"{endpoint['base']}/api/generate"
        body = {
            "model": model,
            "prompt": PROMPT_TEMPLATE,
            "images": [encoded],
            "stream": False,
            "options": {"num_predict": max_tokens},
        }
    started = time.monotonic()
    preflight_local_model(endpoint, model, timeout_s, opener=local_urlopen)
    remaining = timeout_s - (time.monotonic()-started)
    if remaining <= 0:
        raise TimeoutError("local metadata consumed request budget")
    request = urllib.request.Request(
        url, data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"}, method="POST")
    with local_urlopen(request, timeout=remaining) as response:
        payload = json.loads(read_identity_body(response, MAX_MODEL_RESPONSE_BYTES).decode("utf-8"))
    if endpoint["protocol"] == "openai":
        message = (payload.get("choices") or [{}])[0].get("message", {})
        # A reasoning-only response is not a final image description.
        text = str(message.get("content") or "").strip()
    else:
        text = str(payload.get("response", "")).strip()
    if receipt is not None:
        receipt.update(actual_model=payload.get("model"), requested_model=model,
                       finish_reason=((payload.get("choices") or [{}])[0].get("finish_reason") if endpoint["protocol"] == "openai" else payload.get("done_reason")))
    return text


class CaptionError(RuntimeError):
    """A safe local-model failure category. Never persist provider text in the job."""

    def __init__(self, code: str, message: str, *, http_status: int | None = None):
        super().__init__(message)
        self.code = code
        self.http_status = http_status


def _connection_failure(error: BaseException) -> CaptionError:
    reason = error.reason if isinstance(error, urllib.error.URLError) else error
    if isinstance(reason, TimeoutError):
        return CaptionError("transport_timeout", "Local vision transport timed out")
    if isinstance(reason, ConnectionError):
        return CaptionError("transport_connection", "Local vision connection was interrupted")
    return CaptionError("transport_failed", "Local vision transport failed")


def describe(image: Path, model: str | None = None, timeout_s: int = 300, *, require_identity: bool = False, endpoint_override: dict | None = None) -> dict:
    if not image.is_file():
        raise ValueError(f"input image not found: {image}")
    # This label follows the supplied suffix; it does not verify image bytes.
    mime_by_suffix = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".bmp": "image/bmp",
        ".tiff": "image/tiff",
    }
    mime = mime_by_suffix.get(image.suffix.lower())
    if mime is None:
        raise ValueError(f"unsupported image extension: {image.suffix}")

    endpoint = endpoint_override if endpoint_override is not None else _endpoint()
    if endpoint.get("protocol") not in {"openai", "ollama"}:
        raise CaptionError("protocol_refused", "Unsupported local vision protocol")
    model = model or endpoint["model"]
    if not model or not model.strip():
        raise CaptionError("model_not_selected", "Select a local vision model before describing an image")
    fixed = _env("ARCHEAXIS_CAPTION_FIXED") == "1"
    if fixed:
        timeout_s = min(timeout_s, int(_env("ARCHEAXIS_CAPTION_TIMEOUT") or 120))
        require_identity = True
    encoded = base64.b64encode(image.read_bytes()).decode("ascii")
    started = time.monotonic()
    trace = {"mime": mime}
    try:
        description = _call(endpoint, model, encoded, timeout_s, receipt=trace)
    except urllib.error.HTTPError as exc:
        raise CaptionError("http_response", "Local vision provider returned an HTTP error",
                           http_status=exc.code) from exc
    except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
        raise _connection_failure(exc) from exc
    except LocalModelDestinationUnverified as exc:
        raise CaptionError("protocol_refused", "Local vision model destination not verified") from exc
    except (HTTPException, ValueError, TypeError, AttributeError, IndexError, KeyError) as exc:
        raise CaptionError("protocol_refused", "Local vision request or response violated the protocol") from exc
    except Exception as exc:  # noqa: BLE001
        raise CaptionError("caption_failed", "Local vision call failed") from exc
    elapsed_s = round(time.monotonic() - started, 2)
    if not description:
        raise CaptionError("response_empty", "Vision model returned an empty description")
    if require_identity and (not isinstance(trace.get("actual_model"), str) or not trace["actual_model"].strip() or trace.get("finish_reason") not in {"stop", "length"}):
        raise CaptionError("response_identity_unverified", "Vision actual model/finish identity unverified")
    if fixed and trace.get("actual_model") != model:
        raise CaptionError("response_identity_unverified", "Vision response does not match the saved model")
    if require_identity:
        trace["completion_state"] = "complete" if trace["finish_reason"] == "stop" else "partial"
    return {
        "engine": ENGINE,
        "engine_version": ENGINE_VERSION,
        "description": description,
        "engine_receipt": trace if require_identity else None,
        "model": model,
        "endpoint": endpoint["base"],
        "protocol": endpoint["protocol"],
        "prompt_version": PROMPT_VERSION,
        "elapsed_s": elapsed_s,
        "loss_receipt": {
            "engine": ENGINE,
            "engine_version": ENGINE_VERSION,
            "params": {
                "model": model,
                "prompt_version": PROMPT_VERSION,
                "endpoint": endpoint["base"],
                "protocol": endpoint["protocol"],
            },
            "loss_note": (
                "description is model output, not OCR; text fidelity is owned by "
                "worker_ocr; uncertainty marked by the model is preserved verbatim"
            ),
        },
    }


def extract(path: str, model: str | None = None) -> dict:
    """R15/F04: the route-contract entry point for a figure description.

    A description is model output, so this is explicit about three things: the endpoint and model
    are resolved first and a missing one is a named failure rather than a raw HTTP error; the
    projection is the description itself, which the receipt labels as model output; and nothing here
    measures quality, because description quality needs a human truth pair rather than a second
    model call.
    """
    fixed = _env("ARCHEAXIS_CAPTION_FIXED") == "1"
    if _env("ARCHEAXIS_CAPTION_BLOCKED"):
        raise CaptionError("model_not_selected", "Visual model is disabled or unbound in settings")
    availability = probe(model)
    if not availability.get("capability"):
        raise ValueError(
            f"vision model {model or availability.get('model')} is not available: "
            f"{availability.get('reason')}"
            + (
                f" (installed: {', '.join(availability.get('available', [])[:8])})"
                if availability.get("available")
                else ""
            )
        )
    result = describe(Path(path), availability["model"], require_identity=True) if fixed else describe(Path(path), availability["model"])
    description = result["description"]
    receipt = dict(result["loss_receipt"])
    receipt["params"] = {
        **receipt.get("params", {}),
        "model": result["model"],
        "prompt_version": result["prompt_version"],
        "elapsed_s": result["elapsed_s"],
        **({"engine_receipt": result["engine_receipt"]} if fixed else {}),
        "authority": "this text is a model description, not extracted content: it is a candidate",
    }
    receipt["loss_note"] = (
        receipt.get("loss_note", "")
        + "; the projection is model output and is labelled as such, so it is a candidate and not a fact about the image"
    ).strip("; ")
    return {
        "engine": ENGINE,
        "engine_version": ENGINE_VERSION,
        "text": description,
        "description": description,
        "model": result["model"],
        # An implementation that describes without naming its endpoint is still a valid answer; the
        # receipt simply does not claim one. Requiring the keys would make every stand-in carry
        # transport detail it has no opinion about.
        **({"endpoint": result["endpoint"]} if result.get("endpoint") else {}),
        **({"protocol": result["protocol"]} if result.get("protocol") else {}),
        "prompt_version": result["prompt_version"],
        "loss_receipt": receipt,
    }


def main() -> int:
    # R15/F04: this worker existed since an earlier slice with no route pointing at it.
    # The sidecar mode is that wiring, with this worker's own identity and capability.
    if "--staging-root" in sys.argv:
        import importlib.util

        # The shared transport sits beside this worker's own category directory, in a
        # source checkout (`services/python-workers/transport/`) and in a staged runtime
        # (`workers/transport/`) alike, so both are tried from this file's location. A
        # fixed parents[3] plus a `services/python-workers/` suffix was correct only for
        # the source layout and left a staged worker unable to start.
        _transport_candidates = (
            Path(__file__).resolve().parent.parent / "transport" / "text_ndjson.py",
            Path(__file__).resolve().parents[2] / "services" / "python-workers" / "transport" / "text_ndjson.py",
        )
        _transport = next((p for p in _transport_candidates if p.is_file()), _transport_candidates[0])
        spec = importlib.util.spec_from_file_location("caption_transport", _transport)
        if spec is None or spec.loader is None:
            print(json.dumps({"error": "transport module is missing", "engine": ENGINE}))
            return 1
        transport = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(transport)
        sidecar = argparse.ArgumentParser(description=__doc__)
        sidecar.add_argument("--staging-root", type=Path, required=True)
        sidecar.add_argument("--artifact-root", type=Path, default=None)
        args = sidecar.parse_args()
        return transport.serve_stdio(
            WORKER_IDENTITY, ["image.caption"], args.staging_root, args.artifact_root
        )

    parser = argparse.ArgumentParser(description="ArcheAxis vision description worker")
    parser.add_argument("input", nargs="?", help="image file")
    parser.add_argument("--model", default=None,
                        help="select a model explicitly or set ARCHEAXIS_CAPTION_MODEL")
    parser.add_argument("--probe", action="store_true")
    args = parser.parse_args()
    if args.probe:
        print(json.dumps(probe(args.model), ensure_ascii=False))
        return 0
    if not args.input:
        print(json.dumps({"error": "usage: worker_caption.py <image-file> [--model NAME]"}))
        return 2
    try:
        out = describe(Path(args.input), args.model)
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        return 1
    print(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
