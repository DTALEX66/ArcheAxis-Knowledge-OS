"""Wire formats for the Core-owned provider process. No I/O, discovery or credentials.

The four diagnostics exercise exactly one selected feature. Tool calls are
parsed only for the fixed acknowledgement; no callable or executor is exposed.
"""
import json
import math
import re
from urllib.parse import urlencode


class ProviderError(ValueError):
    def __init__(self, code):
        self.code = "PROVIDER_" + code
        super().__init__(self.code)


def require(ok, code="INVALID_RESPONSE"):
    if not ok:
        raise ProviderError(code)


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False, separators=(",", ":")).encode()


def parsed(raw, code="INVALID_RESPONSE"):
    def unique(pairs):
        obj = dict(pairs)
        require(len(obj) == len(pairs), code)
        return obj

    def invalid(_):
        raise ProviderError(code)

    try:
        return json.loads(raw.decode("utf-8") if isinstance(raw, bytes) else raw,
                          object_pairs_hook=unique, parse_constant=invalid,
                          parse_float=lambda s: float(s) if math.isfinite(float(s)) else invalid(s))
    except (ValueError, TypeError, RecursionError):
        raise ProviderError(code) from None


def only(items):
    require(type(items) is list and len(items) == 1 and type(items[0]) is dict)
    return items[0]


def model_id(name, protocol):
    return (type(name) is str and name and name.strip() == name and len(name.encode()) <= 256
            and name.isprintable() and (protocol != "gemini" or
            re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]*", name) is not None))


def directory_path(protocol, cursor):
    if protocol == "ollama":
        return "/api/tags"
    if protocol == "gemini":
        return "/models?" + urlencode({"pageSize": 256, **({"pageToken": cursor} if cursor else {})})
    if protocol == "anthropic":
        return "/models?" + urlencode({"limit": 256, **({"after_id": cursor} if cursor else {})})
    return "/models"


def directory_page(protocol, response):
    """Only read bounded scalar IDs. A pagination cursor is data, never a URL."""
    require(type(response) is dict and "error" not in response)
    native = protocol in ("ollama", "gemini")
    rows = response.get("models" if native else "data")
    require(type(rows) is list)
    require(len(rows) <= 4096, "RESPONSE_LIMIT")
    names = []
    for item in rows:
        require(type(item) is dict)
        name = item.get("name" if native else "id")
        if protocol == "gemini":
            require(type(name) is str and name.startswith("models/"))
            name = name[7:]
        require(model_id(name, protocol))
        names.append(name)
    cursor = None
    if protocol == "gemini":
        require(type(response.get("nextPageToken", "")) is str)
        cursor = response.get("nextPageToken") or None
    elif protocol == "anthropic":
        require(type(response.get("has_more")) is bool)
        if response["has_more"]:
            cursor = response.get("last_id")
            require(names and cursor == names[-1])
    else:
        require(not response.get("has_more") and not response.get("nextPageToken")
                and not response.get("next"), "UNSUPPORTED")
    if cursor is not None:
        require(names and type(cursor) is str and cursor.isprintable() and 0 < len(cursor.encode()) <= 1024)
    return names, cursor


ACK = {"answer": "OK"}
SCHEMA = {"type": "object", "properties": {"answer": {"type": "string", "enum": ["OK"]}},
          "required": ["answer"], "additionalProperties": False}
TOOL = {"name": "ack", "description": "Acknowledge the request with answer OK.", "parameters": SCHEMA}
FORMAT = {"name": "acknowledgement", "schema": SCHEMA, "strict": True}
CHAT = ("openai", "openai-buffered")


def generation(protocol, model, prompt, tokens, parameters, feature, legacy=False):
    """Build a single request, without silent protocol or feature fallbacks."""
    stream = feature == "stream"
    structured = feature == "structured"
    tools = feature == "tools"
    body = {"model": model, "stream": stream, "messages": [{"role": "user", "content": prompt}]}
    if protocol in CHAT:
        path = "/chat/completions"
        body.update(parameters)
        body["max_tokens" if legacy or protocol == "openai" else "max_completion_tokens"] = tokens
        if structured:
            body["response_format"] = {"type": "json_schema", "json_schema": FORMAT}
        if tools:
            body.update(tools=[{"type": "function", "function": dict(TOOL, strict=True)}],
                        tool_choice={"type": "function", "function": {"name": "ack"}})
        if stream:
            body["stream_options"] = {"include_usage": True}
    elif protocol == "openai-responses":
        path = "/responses"
        body = {"model": model, "input": prompt, "max_output_tokens": tokens,
                "store": False, "stream": stream, **parameters}
        if structured:
            body["text"] = {"format": dict(FORMAT, type="json_schema")}
        if tools:
            body.update(tools=[dict(TOOL, type="function", strict=True)],
                        tool_choice={"type": "function", "name": "ack"})
    elif protocol == "anthropic":
        path = "/messages"
        body.update(max_tokens=tokens, **parameters)
        if structured:
            body["output_config"] = {"format": {"type": "json_schema", "schema": SCHEMA}}
        if tools:
            body.update(tools=[{"name": "ack", "description": TOOL["description"], "input_schema": SCHEMA}],
                        tool_choice={"type": "tool", "name": "ack"})
    elif protocol == "gemini":
        require(model_id(model, protocol), "INVALID_REQUEST")
        path = f"/models/{model}:" + ("streamGenerateContent?alt=sse" if stream else "generateContent")
        config = {"maxOutputTokens": tokens, **{"topP" if k == "top_p" else k: v for k, v in parameters.items()}}
        body = {"contents": [{"role": "user", "parts": [{"text": prompt}]}], "generationConfig": config}
        if structured:
            config.update(responseMimeType="application/json", responseJsonSchema=SCHEMA)
        if tools:
            function = {"name": "ack", "description": TOOL["description"], "parametersJsonSchema": SCHEMA}
            body.update(tools=[{"functionDeclarations": [function]}],
                        toolConfig={"functionCallingConfig": {"mode": "ANY", "allowedFunctionNames": ["ack"]}})
    elif protocol == "ollama":
        path = "/api/chat"
        body["options"] = dict(parameters, num_predict=tokens)
        if structured:
            body["format"] = SCHEMA
        if tools:
            body["tools"] = [{"type": "function", "function": TOOL}]
    else:
        raise ProviderError("UNSUPPORTED")
    return path, encoded(body)


def usage(payload, protocol):
    if protocol == "ollama":
        raw, fields = payload, ("prompt_eval_count", "eval_count", None)
    elif protocol == "gemini":
        raw = payload.get("usageMetadata")
        fields = ("promptTokenCount", "candidatesTokenCount", "totalTokenCount")
    else:
        raw = payload.get("usage")
        fields = (("prompt_tokens", "completion_tokens", "total_tokens") if protocol in CHAT
                  else ("input_tokens", "output_tokens", "total_tokens"))
    if raw is None:
        return None
    require(type(raw) is dict)
    result = {}
    for name, field in zip(("input_tokens", "output_tokens", "total_tokens"), fields, strict=True):
        if field and field in raw:
            n = raw[field]
            require(type(n) is int and 0 <= n <= 2**53-1)
            result[name] = n
    return result or None


def ack(name, args):
    require(name == "ack" and args == ACK)
    return "OK"


def valid(payload):
    require(type(payload) is dict and payload.get("error") is None)
    return payload


def observed(payload, protocol):
    identity = payload.get("modelVersion" if protocol == "gemini" else "model")
    require(model_id(identity, protocol), "MODEL_MISMATCH")
    return identity


def decode(protocol, payload, feature):
    """Return candidate text, stop reason, observed identity and reported usage."""
    model = observed(valid(payload), protocol)
    tool = feature == "tools"
    reason = "stop"
    if protocol in CHAT:
        choice = only(payload["choices"])
        message = choice["message"]
        require(message.get("role", "assistant") == "assistant" and not message.get("refusal"))
        if tool:
            require(choice["finish_reason"] == "tool_calls" and not message.get("content"))
            call = only(message["tool_calls"])
            require(call["type"] == "function")
            action = call["function"]
            text = ack(action["name"], parsed(action["arguments"]))
        else:
            require(not message.get("tool_calls") and not message.get("function_call"))
            text, reason = message["content"], choice["finish_reason"]
    elif protocol == "openai-responses":
        require(payload.get("status") == "completed", "INCOMPLETE")
        output = only([o for o in payload["output"] if o["type"] != "reasoning"])
        if tool:
            require(output["type"] == "function_call")
            text = ack(output["name"], parsed(output["arguments"]))
        else:
            require(output["type"] == "message" and output["role"] == "assistant")
            content = only(output["content"])
            require(content["type"] == "output_text")
            text = content["text"]
    elif protocol == "anthropic":
        block = only([b for b in payload["content"] if b["type"] not in ("thinking", "redacted_thinking")])
        if tool:
            require(payload["stop_reason"] == "tool_use" and block["type"] == "tool_use")
            text = ack(block["name"], block["input"])
        else:
            require(block["type"] == "text" and payload["stop_reason"] in ("end_turn", "max_tokens"), "INCOMPLETE")
            reason = "length" if payload["stop_reason"] == "max_tokens" else "stop"
            text = block["text"]
    elif protocol == "gemini":
        candidate = only(payload["candidates"])
        require(candidate["finishReason"] in ("STOP", "MAX_TOKENS"), "INCOMPLETE")
        reason = "stop" if candidate["finishReason"] == "STOP" else "length"
        part = only([p for p in candidate["content"]["parts"] if p.get("thought") is not True])
        if tool:
            action = part["functionCall"]
            text = ack(action["name"], action["args"])
        else:
            require("functionCall" not in part)
            text = part["text"]
    else:
        require(protocol == "ollama" and payload["done"] is True, "INCOMPLETE")
        reason, message = payload["done_reason"], payload["message"]
        if tool:
            action = only(message["tool_calls"])["function"]
            text = ack(action["name"], action["arguments"])
        else:
            require(not message.get("tool_calls"))
            text = message["content"]
    require(reason in ("stop", "length"), "INCOMPLETE")
    require(type(text) is str and text.strip() and "\0" not in text and len(text.encode()) <= 64000)
    if feature == "structured":
        require(parsed(text) == ACK)
        text = "OK"
    return text, reason, model, usage(payload, protocol)


def stream_frames(raw, protocol):
    """Parse a bounded response, treating all deltas as provisional."""
    text = raw.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")
    if protocol == "ollama":
        for line in text.split("\n"):
            if line:
                yield valid(parsed(line))
        return
    data, name = [], None
    for line in text.split("\n"):
        if not line:
            if data:
                value = "\n".join(data)
                if value == "[DONE]" and protocol in CHAT:
                    require(name in (None, "message"))
                    yield None
                else:
                    event = valid(parsed(value))
                    require(name in (None, "message", event.get("type")))
                    yield event
            data, name = [], None
        elif line.startswith("data:"):
            data.append(line[5:].removeprefix(" "))
        elif line.startswith("event:"):
            require(name is None)
            name = line[6:].strip()
        elif not line.startswith((":", "id:", "retry:")):
            raise ProviderError("PROTOCOL_ERROR")
    require(not data and not name, "INCOMPLETE")


def decode_stream(protocol, raw):
    """Only the fixed inference probe can stream. No partial output reaches Core."""
    parts, counts = [], {}
    model = stop = None
    closed = block = started = False
    for index, event in enumerate(stream_frames(raw, protocol)):
        require(index < 8192, "RESPONSE_LIMIT")
        require(not closed)
        if event is None:
            require(protocol in CHAT and stop == "stop" and model, "INCOMPLETE")
            closed = True
            continue
        kind = event.get("type")
        root = event
        if protocol == "openai-responses":
            if kind == "response.output_text.delta":
                require(started and type(event["delta"]) is str)
                parts.append(event["delta"])
            elif kind == "response.completed":
                final = decode(protocol, event["response"], "stream")
                require(started and model == final[2], "MODEL_MISMATCH")
                require(parts and final[0] == "".join(parts))
                closed, stop, model = True, final[1], final[2]
                counts = final[3] or {}
            elif kind == "response.created":
                require(not started)
                started = True
                model = observed(event["response"], protocol)
            else:
                require(kind in ("response.in_progress", "response.output_item.added", "response.output_item.done",
                                 "response.content_part.added", "response.content_part.done", "response.output_text.done"),
                        "INCOMPLETE")
            continue
        if protocol == "anthropic":
            if kind == "ping":
                continue
            if kind == "message_start":
                require(not started)
                root = event["message"]
                model = observed(root, protocol)
                started = True
            elif kind == "content_block_start":
                require(started and not block and not stop and event["content_block"]["type"] == "text")
                block = True
                parts.append(event["content_block"].get("text", ""))
            elif kind == "content_block_delta":
                require(block and event["delta"]["type"] == "text_delta")
                parts.append(event["delta"]["text"])
            elif kind == "content_block_stop":
                require(block)
                block = False
            elif kind == "message_delta":
                require(started and not block and not stop and event["delta"]["stop_reason"] == "end_turn",
                        "INCOMPLETE")
                stop = "stop"
            elif kind == "message_stop":
                require(stop and not block, "INCOMPLETE")
                closed = True
            else:
                raise ProviderError("INCOMPLETE")
        else:
            current = observed(event, protocol)
            require(model in (None, current), "MODEL_MISMATCH")
            model = current
            if protocol in CHAT:
                if event["choices"]:
                    require(stop is None)
                    choice = only(event["choices"])
                    delta = choice["delta"]
                    require(not delta.get("tool_calls") and not delta.get("refusal") and not delta.get("function_call"))
                    parts.append(delta.get("content") or "")
                    stop = choice.get("finish_reason")
                else:
                    require(stop == "stop" and event.get("usage"))
            elif protocol == "gemini":
                choice = only(event["candidates"])
                for part in choice.get("content", {}).get("parts", []):
                    require("functionCall" not in part)
                    if part.get("thought") is not True:
                        parts.append(part["text"])
                if choice.get("finishReason") is not None:
                    require(choice["finishReason"] == "STOP", "INCOMPLETE")
                    closed, stop = True, "stop"
            else:
                require(protocol == "ollama" and type(event["done"]) is bool and not event["message"].get("tool_calls"))
                parts.append(event["message"]["content"])
                if event["done"]:
                    closed, stop = True, event["done_reason"]
        counts.update(usage(root, protocol) or {})
    require(closed and stop == "stop" and parts and model, "INCOMPLETE")
    return "".join(parts), stop, model, counts or None
