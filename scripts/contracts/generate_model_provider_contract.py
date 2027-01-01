#!/usr/bin/env python3
"""Generate the R3 registry, strict TypeScript DTO and connection preset hints.

Inputs (tracked, fixed):
  - config/model-providers/upstream/**        vendored MIT @cherrystudio/provider-registry files
  - config/model-providers/LICENSE            vendored MIT license (sha256 verified here)
  - packages/contracts/v1/model-provider.schema.json

Outputs:
  - config/model-providers/registry.json      curated read-only snapshot (price/endpoint/documentation-URL fields dropped, no credentials)
  - packages/contracts/generated/model-provider-contract.ts   types + strict runtime validator
  - frontend/src/api/generated/model-connection-presets.ts    official base URLs and setup guidance
The curated selection (providers, models, purposes, SDK pins) is the constant table below;
the upstream blobs and SHA-256 values are verified against the pinned commit before writing,
so the snapshot is recomputable from the vendored files. The unmodified vendored upstream raw
files contain historical public catalog data, including historical public price fields and
endpoint/documentation URLs; the generated runtime snapshot drops all of those fields. Nothing
here is a real-time price, contains a personal credential or issues a request.

Usage:
    python scripts/contracts/generate_model_provider_contract.py
    python scripts/contracts/generate_model_provider_contract.py --check
"""

import argparse
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
import generate_benchmark_contract as bench  # reuse the reviewed schema->TS generator

SCHEMA = "packages/contracts/v1/model-provider.schema.json"
REGISTRY = "config/model-providers/registry.json"
TARGET = "packages/contracts/generated/model-provider-contract.ts"
UPSTREAM = "config/model-providers/upstream"

COMMIT = "6db105e3e575aae1e969d04e8d0c827e26f1f48a"
LICENSE_BLOB = "b2f4df218c7b30f3e5fbe5b4905174c1feee6ce6"
LICENSE_SHA256 = "7f87440f001716646259295ac197ef608a541a8eb099c26e4e159a2f95080438"

# Real upstream paths -> pinned Git blob (matches reports/history/aaos-model-provider-reuse-20261225.md).
# R4: eight real upstream source paths; the root providers.json is NOT an upstream path.
VENDORED = {
    "package.json": "eba871110ac1ffae0e8816ecc49d6c37080b6156",
    "data/providers.json": "b8c915daf96917b7480865d4117818d0886b8b4e",
    "data/models.json": "f857e8fffc07a6afab8e92fb6155e2b726334eec",
    "data/provider-models.json": "00ce1b9d6223aebdc7cf9696db2b920c500e1e69",
    "src/registry.ts": "e8115c09af06df1f33a4c64457c935891b5819a3",
    "src/registry-loader.ts": "38e8efba4c4587498ec835081660bba830f28f7f",
    "src/schemas/provider.ts": "c6c64189bbb0d015dba3d023efc5aa8d91d54131",
    "src/schemas/model.ts": "9ff0cce146caf46914b7a1f1b2966cdfe364bc09",
}

# The ninth vendored source component is a local byte-identical derivative, not an upstream path.
LOCAL_DUPLICATE = {
    "path": "providers.json",
    "vendored_as": "upstream/providers.json",
    "local_duplicate_of": "data/providers.json",
    "note": "Local byte-identical copy of data/providers.json kept for path compatibility; not a distinct upstream path and never counted in source_files.",
}

RESEARCH = "reports/history/aaos-model-provider-reuse-20261225.md"

# Official SDK pins: metadata only. installed means THIS pinned version is present; the Python
# pins are not installed in this slice. @lmstudio/sdk 2.0.0 is the existing worker channel only.
SDK_PINS = {
    "openai": {
        "name": "openai", "language": "python", "version": "3.76.1", "license": "Apache-2.0",
        "upstream_commit": "81c165b9793f72bc6d5f1d55ba318b2adde8a27f",
        "installed": False, "installation_evidence": None,
        "license_evidence": f"{RESEARCH} §3: openai-python v3.76.1, Apache-2.0, pinned commit; license text not vendored in this slice",
    },
    "anthropic": {
        "name": "anthropic", "language": "python", "version": "2.25.0", "license": "Apache-2.0",
        "upstream_commit": "d95e7cfb36b3e0096bb969283ec6e069e849c8b1",
        "installed": False, "installation_evidence": None,
        "license_evidence": f"{RESEARCH} §3: anthropic-sdk-python v2.25.0, Apache-2.0, pinned commit; license text not vendored in this slice",
    },
    "gemini": {
        "name": "google-genai", "language": "python", "version": "3.12.0", "license": "Apache-2.0",
        "upstream_commit": "fbf8b6b61fd370863164474307e48c71bcbc0962",
        "installed": False, "installation_evidence": None,
        "license_evidence": f"{RESEARCH} §3: python-genai v3.12.0, Apache-2.0, pinned commit; license text not vendored in this slice",
    },
    "ollama": {
        "name": "ollama", "language": "python", "version": "0.6.5", "license": "MIT",
        "upstream_commit": "e49895cccdcb4d97550563519482d78baadf2cbc",
        "installed": False, "installation_evidence": None,
        "license_evidence": f"{RESEARCH} §3: ollama-python v0.6.5, MIT, pinned commit; license text not vendored in this slice",
    },
    "lmstudio": {
        "name": "@lmstudio/sdk", "language": "node", "version": "2.0.0", "license": "MIT",
        "upstream_commit": None, "installed": False,
        "installation_evidence": None,
        "license_evidence": f"{RESEARCH} §3 and config/model-profiles/lm-studio.json: @lmstudio/sdk 2.0.0, MIT; existing worker channel retained, ignored package dir absent in this checkout",
    },
    "local-kokoro": None,
}

# Selected providers. kind/execution describe reality: nothing is wired to the new resolver.
PROVIDERS = [
    {
        "id": "openai", "display_name": "OpenAI", "kind": "cloud", "catalog_provider_id": "openai",
        "license": "Apache-2.0", "adapter": "python-openai-sdk", "execution": "NOT_WIRED",
        "notes": "Catalog candidate only; official SDK 3.76.1 pin not installed, no credential, endpoint or call.",
    },
    {
        "id": "anthropic", "display_name": "Anthropic", "kind": "cloud", "catalog_provider_id": "anthropic",
        "license": "Apache-2.0", "adapter": "python-anthropic-sdk", "execution": "NOT_WIRED",
        "notes": "Catalog candidate only; official SDK 2.25.0 pin not installed, no credential, endpoint or call.",
    },
    {
        "id": "gemini", "display_name": "Google Gemini", "kind": "cloud", "catalog_provider_id": "gemini",
        "license": "Apache-2.0", "adapter": "python-google-genai-sdk", "execution": "NOT_WIRED",
        "notes": "Catalog candidate only (catalog provider id gemini); official google-genai 3.12.0 pin not installed, no credential, endpoint or call.",
    },
    {
        "id": "ollama", "display_name": "Ollama", "kind": "local", "catalog_provider_id": "ollama",
        "license": "MIT", "adapter": "python-ollama-sdk", "execution": "NOT_WIRED",
        "notes": "Catalog candidate only; official ollama 0.6.5 pin not installed. Existing loopback HTTP paths are not wired to this resolver.",
    },
    {
        "id": "lmstudio", "display_name": "LM Studio", "kind": "local", "catalog_provider_id": "lmstudio",
        "license": "MIT", "adapter": "existing-lmstudio-node-sdk", "execution": "EXISTING_CHANNEL_NOT_WIRED",
        "notes": "Existing @lmstudio/sdk 2.0.0 worker channel retained unchanged; this resolver lists candidate models and never loads or calls them.",
    },
    {
        "id": "local-kokoro", "display_name": "Local Kokoro voice", "kind": "local", "catalog_provider_id": None,
        "license": "LicenseRef-AAOS-Local-Channel", "adapter": "existing-local-kokoro", "execution": "EXISTING_CHANNEL_NOT_WIRED",
        "notes": "Existing local Kokoro channel in src-tauri/src/xiaoqi_voice.rs; no external SDK, no network, not invoked by this resolver.",
    },
]

# (provider_id, upstream model id) selected from vendored data/models.json.
CHERRY_MODELS = [
    ("openai", "gpt-5"),
    ("openai", "gpt-4o-mini"),
    ("openai", "text-embedding-3-small"),
    ("anthropic", "claude-sonnet-4-5"),
    ("gemini", "gemini-2-5-flash"),
    ("gemini", "gemini-2-5-pro"),
]

# Existing local identities retained verbatim from current repository files. They are not
# upstream Cherry catalog entries and are marked as such.
LOCAL_MODELS = [
    {
        "id": "lmstudio/qwen3.5-4b", "provider_id": "lmstudio", "model_id": "qwen3.5-4b",
        "display_name": "qwen3.5-4b (existing local FAST profile)",
        "source": "config/model-profiles/lm-studio.json", "capabilities": ["text"],
        "context_window": 4096, "max_output_tokens": None, "qualification": "EXISTING_LOCAL_CHANNEL",
    },
    {
        "id": "lmstudio/qwen3.8-27b", "provider_id": "lmstudio", "model_id": "qwen3.8-27b",
        "display_name": "qwen3.8-27b (existing local deep-mtp profile)",
        "source": "config/model-profiles/lm-studio.json", "capabilities": ["text"],
        "context_window": 2048, "max_output_tokens": None, "qualification": "EXISTING_LOCAL_CHANNEL",
    },
    {
        "id": "lmstudio/text-embedding-qwen3-embedding-0.6b", "provider_id": "lmstudio",
        "model_id": "text-embedding-qwen3-embedding-0.6b",
        "display_name": "qwen3 embedding 0.6b (existing fixed identity)",
        "source": "crates/archeaxis-api/src/runtime/semantic.rs", "capabilities": ["embedding"],
        "context_window": None, "max_output_tokens": None, "qualification": "EXISTING_FIXED_IDENTITY",
    },
    {
        "id": "local-kokoro/kokoro-v1_1-zh", "provider_id": "local-kokoro", "model_id": "kokoro-v1_1-zh",
        "display_name": "Kokoro v1.1 zh (existing local voice)",
        "source": "src-tauri/src/xiaoqi_voice.rs", "capabilities": ["speech"],
        "context_window": None, "max_output_tokens": None, "qualification": "EXISTING_LOCAL_CHANNEL",
    },
]

# One capability per purpose; route defaults are candidates, not authorization or execution.
PURPOSES = [
    {"purpose": "answer", "capability": "text",
     "routes": {"fast": "lmstudio/qwen3.5-4b", "deep": "openai/gpt-5"}},
    {"purpose": "retest", "capability": "text",
     "routes": {"fast": "lmstudio/qwen3.5-4b", "deep": "openai/gpt-5"}},
    {"purpose": "material", "capability": "text",
     "routes": {"fast": "lmstudio/qwen3.5-4b", "deep": "anthropic/claude-sonnet-4-5"}},
    {"purpose": "document_check", "capability": "text",
     "routes": {"fast": "gemini/gemini-2-5-flash", "deep": "gemini/gemini-2-5-pro"}},
    {"purpose": "embedding", "capability": "embedding",
     "routes": {"fast": "lmstudio/text-embedding-qwen3-embedding-0.6b",
                "deep": "lmstudio/text-embedding-qwen3-embedding-0.6b"}},
    {"purpose": "companion", "capability": "text",
     "routes": {"fast": "lmstudio/qwen3.5-4b", "deep": "anthropic/claude-sonnet-4-5"}},
    {"purpose": "speech", "capability": "speech",
     "routes": {"fast": "local-kokoro/kokoro-v1_1-zh", "deep": "local-kokoro/kokoro-v1_1-zh"}},
]

ALLOWED_LICENSES = ["Apache-2.0", "MIT", "LicenseRef-AAOS-Local-Channel"]


def git_blob(data: bytes) -> str:
    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data).hexdigest()


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def capabilities_of(model: dict) -> list:
    upstream = model.get("capabilities", [])
    if "embedding" in upstream:
        return ["embedding"]
    out = ["text"]
    if "image" in model.get("inputModalities", []):
        out.append("vision")
    if "structured-output" in upstream:
        out.append("structured_output")
    if "function-call" in upstream:
        out.append("tool_use")
    return out


def build_registry(root: Path) -> dict:
    upstream = root / UPSTREAM
    license_bytes = (root / "config/model-providers/LICENSE").read_bytes()
    assert sha256(license_bytes) == LICENSE_SHA256, "vendored LICENSE sha256 drifted from pinned value"
    assert git_blob(license_bytes) == LICENSE_BLOB, "vendored LICENSE blob drifted from pinned value"

    source_files = []
    for rel, expected_blob in VENDORED.items():
        path = upstream / rel
        data = path.read_bytes()
        actual = git_blob(data)
        assert actual == expected_blob, (
            f"vendored {rel} blob {actual} != pinned {expected_blob} (commit {COMMIT})")
        source_files.append({
            "path": rel, "blob": actual, "sha256": sha256(data),
            "vendored_as": "upstream/" + rel,
        })

    duplicate_rel = LOCAL_DUPLICATE["local_duplicate_of"]
    duplicate_pin = next(item for item in source_files if item["path"] == duplicate_rel)
    duplicate_bytes = (upstream / LOCAL_DUPLICATE["path"]).read_bytes()
    duplicate_blob = git_blob(duplicate_bytes)
    duplicate_sha256 = sha256(duplicate_bytes)
    assert duplicate_blob == duplicate_pin["blob"] and duplicate_sha256 == duplicate_pin["sha256"], (
        "local providers.json duplicate must be byte-identical to data/providers.json")
    assert duplicate_pin["vendored_as"] != LOCAL_DUPLICATE["vendored_as"]
    assert LOCAL_DUPLICATE["path"] not in VENDORED
    local_duplicates = [{
        "path": LOCAL_DUPLICATE["path"],
        "vendored_as": LOCAL_DUPLICATE["vendored_as"],
        "local_duplicate_of": duplicate_rel,
        "blob": duplicate_blob,
        "sha256": duplicate_sha256,
        "note": LOCAL_DUPLICATE["note"],
    }]

    upstream_models = {
        m["id"]: m
        for m in json.loads((upstream / "data/models.json").read_text(encoding="utf-8"))["models"]
    }
    models = []
    for provider_id, model_id in CHERRY_MODELS:
        item = upstream_models.get(model_id)
        assert item is not None, f"selected model {model_id} is absent from the vendored upstream data"
        assert item.get("ownedBy") == provider_id or (provider_id == "gemini" and item.get("ownedBy") == "google"), (
            f"selected model {model_id} is owned by {item.get('ownedBy')}, not {provider_id}")
        models.append({
            "id": f"{provider_id}/{model_id}",
            "provider_id": provider_id,
            "model_id": model_id,
            "display_name": item.get("name") or model_id,
            "source": "cherry:data/models.json",
            "capabilities": capabilities_of(item),
            "context_window": item.get("contextWindow"),
            "max_output_tokens": item.get("maxOutputTokens"),
            "qualification": "NOT_QUALIFIED",
        })
    models.extend(json.loads(json.dumps(LOCAL_MODELS)))

    return {
        "schema": "archeaxis.model-provider-registry/v1",
        "registry_id": "aaos-model-provider-registry/cherry-6db105e3+local",
        "catalog": {
            "package": "@cherrystudio/provider-registry",
            "version": "0.11.3",
            "repository": "https://github.com/CherryHQ/cherry-studio",
            "commit": COMMIT,
            "package_path": "packages/provider-registry",
            "license": "MIT",
            "license_file": "LICENSE",
            "license_blob": LICENSE_BLOB,
            "license_sha256": LICENSE_SHA256,
            "source_files": source_files,
            "local_duplicates": local_duplicates,
        },
        "policy": {
            "read_only": True,
            "auto_enable": False,
            "auto_authorize": False,
            "credentials_included": False,
            "real_prices": False,
            "real_calls": False,
            "implicit_fallback": False,
            "notes": [
                "Catalog metadata only: the generated snapshot drops upstream price, credential, endpoint and account fields. Historical research price information in the source materials is not a real-time price; this registry declares no prices and makes no cost promise.",
                "The vendored upstream raw files (upstream/) include historical public catalog data: historical public price fields and endpoint/documentation URLs. They are kept only for provenance and recomputation; the generated runtime snapshot drops price, endpoint and documentation URL fields.",
                "Official repository/documentation links are provenance only, not API keys or credentials. The registry contains no secrets, grants no call authorization, and any outbound call still needs the existing per-call owner grant and credential.",
                "The registry and resolver never enable, authorize or invoke a model. Real calls: 0; cloud use needs separate per-call owner authorization.",
                "Only the pinned SDK versions in sdk_pins are accepted; installed means that exact pinned version is present. No pinned SDK is confirmed installed in this checkout; the existing LM Studio worker's ignored package directory is absent, so every installed flag is false.",
                "Default routing names one provider. Implicit cross-provider fallback is refused; explicit candidates are listed but never attempted by this resolver.",
                "Embedding index identity = fixed model on local LM Studio OpenAI-compatible endpoint (v1 protocol openai, http://127.0.0.1:1234/v1, no credential). preserved=true requires every existing v1 embedding binding to match that complete identity; no persistent vector index exists or is migrated.",
                "R4: catalog.source_files pins the eight real upstream paths; the root providers.json is recorded separately under local_duplicates as a byte-identical copy of data/providers.json. LICENSE is vendored separately as license_file and is not a source component.",
                "document_check worker configuration and the existing local Kokoro voice channel are not wired to this resolver.",
                "Only the MIT provider-registry package data is vendored; the Cherry Studio application (AGPL-3.0) is not copied.",
            ],
        },
        "allowed_licenses": ALLOWED_LICENSES,
        "sdk_pins": SDK_PINS,
        "providers": PROVIDERS,
        "models": models,
        "purposes": PURPOSES,
    }


CONNECTION_PRESETS = "frontend/src/api/generated/model-connection-presets.ts"


def build_connection_presets(root: Path) -> list[dict[str, str]]:
    """Project only reviewed connection hints. No model IDs, credentials, routes or grants."""
    from urllib.parse import urlsplit

    raw = (root / UPSTREAM / "data/providers.json").read_bytes()
    if git_blob(raw) != VENDORED["data/providers.json"]:
        raise ValueError("unexpected provider catalog blob")
    providers = {entry["id"]: entry for entry in json.loads(raw)["providers"]}
    rows = []

    def base(key: str, suffix: str = "", family: str = "openai-chat-completions") -> str:
        endpoint = providers[key]["endpointConfigs"][family]["baseUrl"].rstrip("/")
        return endpoint.replace("http://localhost:", "http://127.0.0.1:") + suffix

    def add(key: str, name: str, endpoint: str, source: str, setup: str, *,
            destination: str = "cloud", protocol: str = "openai-buffered", auth: str = "bearer"):
        for url in (source, endpoint):
            if not url:
                continue
            parsed = urlsplit(url)
            local_url = url == endpoint and destination == "local"
            if (not parsed.hostname or parsed.username is not None or parsed.query or parsed.fragment
                    or parsed.scheme != ("http" if local_url else "https")
                    or (local_url and (parsed.hostname != "127.0.0.1" or not parsed.port))
                    or (url == endpoint and (destination == "self_hosted" or url.endswith("/")))):
                raise ValueError(f"unsafe preset address for {key}")
        if not source or (protocol == "unsupported" and endpoint):
            raise ValueError(f"missing source or executable unsupported protocol for {key}")
        rows.append({"id": key, "name": name, "destination": destination, "protocol": protocol,
                     "endpoint": endpoint, "auth": auth, "setup": setup, "source": source})

    # Fixed local runtime addresses are loopback suggestions, never discovery targets.
    def local(key: str, name: str, endpoint: str, source: str, setup: str, protocol: str = "openai"):
        add(key, name, endpoint, source, setup, destination="local", protocol=protocol, auth="none")

    local("lmstudio", "LM Studio", base("lmstudio", "/v1"),
          "https://lmstudio.ai/docs/developer/openai-compat",
          "Windows、macOS 或 Linux。启动本机 API 服务后，选择你已加载的模型。")
    local("ollama", "Ollama", base("ollama", family="ollama-chat"),
          "https://docs.ollama.com/api/introduction",
          "Windows、macOS 或 Linux。运行本机 Ollama 服务，使用已安装的本地模型。", "ollama")
    local("llama-cpp", "llama.cpp", "http://127.0.0.1:8080/v1",
          "https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md",
          "Windows、macOS 或 Linux。用自备 GGUF 权重启动 llama-server，核对服务端口。")
    local("vllm", "vLLM", "http://127.0.0.1:8000/v1",
          "https://docs.vllm.ai/en/stable/serving/online_serving/",
          "在 Linux 上启动兼容服务。Windows 可使用 WSL，需确认本机可访问映射端口。")
    local("sglang", "SGLang", "http://127.0.0.1:30000/v1",
          "https://docs.sglang.io/docs/get-started/quickstart",
          "在支持的 Linux 和 GPU 环境部署。使用容器时，将服务端口映射到本机回环地址。")
    local("xinference", "Xinference", "http://127.0.0.1:9997/v1",
          "https://inference.readthedocs.io/en/stable/user_guide/client_api.html",
          "Windows、macOS 或 Linux。启动服务和模型实例，使用实际分配的模型 UID。")
    local("localai", "LocalAI", "http://127.0.0.1:8080/v1",
          "https://localai.io/docs/start/quickstart/",
          "Linux、macOS 或 Windows 容器。先加载自备模型，避免与其他本机服务共用端口。")
    local("docker-model-runner", "Docker Model Runner", "http://127.0.0.1:12434",
          "https://docs.docker.com/ai/model-runner/api-reference/",
          "在支持的 Windows、macOS 或 Linux 环境启用 Model Runner 的主机 TCP 访问，使用 Ollama 兼容接口。",
          "ollama")

    # Official regional endpoints override historical or brand-specific catalog URLs.
    add("deepseek", "DeepSeek", base("deepseek"), "https://api-docs.deepseek.com/",
        "使用开放平台的 Chat Completions 接口，核对账号已开通的模型。")
    add("dashscope", "阿里百炼 / 千问", "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope/",
        "示例为北京公共地址。优先填写业务空间专属地址，密钥与地域须匹配。")
    add("hunyuan", "腾讯混元 / TokenHub", base("tokenhub"),
        "https://cloud.tencent.com/document/product/1823/135872",
        "从腾讯云大模型服务平台选择已开通的混元模型，使用 TokenHub 的兼容接口。")
    add("doubao", "火山方舟 / 豆包", base("doubao"),
        "https://docs.volcengine.com/docs/ark/compatible-with-openai-sdk",
        "核对方舟地域。模型栏按控制台要求填写模型 ID 或推理接入点 ID。")
    add("zhipu", "智谱 GLM", base("zhipu"),
        "https://docs.bigmodel.cn/cn/guide/develop/openai/introduction",
        "使用智谱开放平台通用接口，专用套餐的服务地址和权限需单独确认。")
    add("moonshot", "Kimi / 月之暗面", base("moonshot", "/v1"),
        "https://platform.moonshot.cn/docs/guide/start-using-kimi-api",
        "使用国内开放平台的 Chat Completions 接口，区分开发者账户与个人订阅。")
    add("minimax", "MiniMax", "https://api.minimax.cn/v1",
        "https://platform.minimaxi.com/docs/api-reference/text-openai-api",
        "使用国内开放平台当前的 OpenAI 兼容地址，核对密钥所属服务区。")
    add("baidu-cloud", "百度千帆", base("baidu-cloud"),
        "https://cloud.baidu.com/doc/qianfan-api/s/Vmwbk715n",
        "使用千帆 v2 对话接口，核对该账户的模型服务权限。")
    add("spark", "讯飞星火", "https://spark-api-open.xf-yun.com/v1",
        "https://www.xfyun.cn/doc/spark/HTTP%E8%B0%83%E7%94%A8%E6%96%87%E6%A1%A3.html",
        "选择已开通的 HTTP 对话服务，使用对应的 API 密码。WebSocket 签名服务需单独适配。")
    add("silicon", "硅基流动 / SiliconFlow", base("silicon"),
        "https://docs.siliconflow.cn/docs/userguide/capabilities/text-generation",
        "选择国内站已开放的文本模型，按服务端目录填写完整模型标识。")
    add("stepfun", "阶跃星辰 / StepFun", base("stepfun", "/v1"),
        "https://platform.stepfun.com/docs/zh/quickstart/overview",
        "从阶跃星辰开放平台获取可用的对话模型标识。")
    add("modelscope", "魔搭 / ModelScope", base("modelscope"),
        "https://modelscope.cn/docs/model-service/API-Inference/intro",
        "确认模型提供 API 推理服务，使用账号获准的模型标识和访问凭证。")

    openai = base("openai", "/v1", "openai-responses")
    chat_doc = "https://platform.openai.com/docs/api-reference/chat/create"
    add("openai", "OpenAI · Chat Completions", openai, chat_doc,
        "选择支持 Chat Completions 的模型。确认 API 项目与权限。")
    add("openai-responses", "OpenAI · Responses", openai,
        "https://platform.openai.com/docs/guides/migrate-to-responses",
        "选择支持 Responses 的模型，核对该协议的输入和工具能力。", protocol="openai-responses")
    add("anthropic", "Anthropic / Claude", base("anthropic", family="anthropic-messages"),
        "https://platform.claude.com/docs/en/api/messages/create",
        "使用原生 Messages API 和对应的开发者密钥。", protocol="anthropic", auth="x-api-key")
    add("gemini", "Google Gemini", base("gemini", family="google-generate-content"),
        "https://ai.google.dev/api/generate-content",
        "使用 Gemini API 的原生内容生成接口。Vertex AI 部署单独配置。", protocol="gemini", auth="x-goog-api-key")
    add("grok", "xAI / Grok", base("grok", "/v1"),
        "https://docs.x.ai/developers/rest-api-reference/inference/chat-completions",
        "核对账号与模型是否支持 Chat Completions。")
    add("mistral", "Mistral AI", base("mistral", "/v1"),
        "https://docs.mistral.ai/api/endpoint/chat",
        "在开发者平台确认可用的对话模型和 API 权限。")
    add("cohere", "Cohere", "https://api.cohere.ai/compatibility/v1",
        "https://docs.cohere.com/docs/compatibility-api",
        "使用 OpenAI 兼容接口。Cohere 原生 Chat 请求格式另有要求。")
    for key, name, source, setup in (
        ("azure-openai", "Azure OpenAI",
         "https://learn.microsoft.com/en-us/azure/ai-foundry/openai/api-version-lifecycle",
         "需按 Azure 资源和部署名核对专属域名及认证方式。暂未适配部署身份。"),
        ("aws-bedrock", "AWS Bedrock",
         "https://docs.aws.amazon.com/bedrock/latest/userguide/inference-api.html",
         "需选择 AWS 区域和推理接口。暂未适配 IAM 签名与 Bedrock 原生请求。"),
        ("vertexai", "Google Vertex AI",
         "https://cloud.google.com/vertex-ai/generative-ai/docs/migrate/openai/overview",
         "需绑定 Google Cloud 项目与地域。暂未适配项目身份和访问令牌刷新。"),
    ):
        if key not in providers:
            raise ValueError(f"missing managed provider {key}")
        add(key, name, "", source, setup, protocol="unsupported", auth="unsupported")
    add("groq", "Groq", base("groq", "/v1"), "https://console.groq.com/docs/openai",
        "选择 GroqCloud 提供的兼容模型，核对服务支持的参数。")
    add("together", "Together AI", base("together", "/v1"),
        "https://docs.together.ai/docs/inference/openai-compatibility",
        "按平台要求填写模型标识或专属部署名称。")
    add("fireworks", "Fireworks AI", base("fireworks", "/v1"),
        "https://docs.fireworks.ai/tools-sdks/openai-compatibility",
        "使用推理服务地址，填写完整模型路径或部署标识。")
    add("deepinfra", "DeepInfra", "https://api.deepinfra.com/v1/openai",
        "https://deepinfra.com/docs/openai_api",
        "使用兼容对话接口，填写含所属组织的完整模型标识。")
    add("nvidia", "NVIDIA NIM", base("nvidia", "/v1"),
        "https://docs.api.nvidia.com/nim/reference/llm-apis",
        "示例为 NVIDIA 托管服务。私有部署请按实际网络范围配置。")
    add("cerebras", "Cerebras", base("cerebras"),
        "https://inference-docs.cerebras.ai/resources/openai",
        "根据推理平台开放的模型和参数配置对话服务。")
    add("huggingface", "Hugging Face Inference Providers", base("huggingface"),
        "https://huggingface.co/docs/inference-providers/en/tasks/chat-completion",
        "路由可能转交其他推理供应商。请先确认最终服务方和数据范围。")

    add("openrouter", "OpenRouter", base("openrouter"), "https://openrouter.ai/docs/quickstart",
        "使用聚合路由前，核对下游供应商、材料处理范围与费用。")
    add("openai-compatible", "OpenAI 兼容网关", "", chat_doc,
        "手填公网 HTTPS 基址，核对 Bearer 认证及下游数据去向。请勿附加请求路径。")
    add("litellm", "LiteLLM 私有网关", "", "https://docs.litellm.ai/docs/proxy/quick_start",
        "连接自行部署的 HTTPS 网关，填写专用网络地址、明确端口和网关模型别名。",
        destination="self_hosted")
    add("private", "私有模型服务", "", chat_doc,
        "仅在可信私网填写明确的 IP 和端口。明文 HTTP 仅限无凭证服务，核对实际兼容路径。",
        destination="self_hosted", auth="none")
    return rows


def connection_presets_ts(root: Path) -> str:
    rows = build_connection_presets(root)
    if len({row["id"] for row in rows}) != len(rows):
        raise ValueError("duplicate model connection preset")
    content = (
        "// GENERATED by scripts/contracts/generate_model_provider_contract.py. Do not hand edit.\n"
        f"// Cherry provider-registry (MIT) @ {COMMIT}. See config/model-providers/NOTICE.md.\n"
        "// Connection hints only. No saved models, authorizations or live checks.\n"
        "export type ModelConnectionPreset = Readonly<{\n"
        "  id: string; name: string; destination: 'local' | 'self_hosted' | 'cloud';\n"
        "  protocol: 'openai' | 'ollama' | 'openai-buffered' | 'openai-responses' | 'anthropic' | 'gemini' | 'unsupported';\n"
        "  endpoint: string; auth: 'none' | 'bearer' | 'x-api-key' | 'x-goog-api-key' | 'unsupported';\n"
        "  setup: string; source: string;\n"
        "}>;\n"
    )
    return (content + "export const MODEL_CONNECTION_PRESETS = "
            + json.dumps(rows, ensure_ascii=False, indent=2)
            + " as const satisfies readonly ModelConnectionPreset[];\n")


def ts_runtime() -> str:
    runtime = bench.RUNTIME
    runtime = runtime.replace("BenchmarkDtoByName", "ModelProviderDtoByName")
    runtime = runtime.replace("assertBenchmarkDto", "assertModelProviderDto")
    runtime = runtime.replace("Invalid B04 benchmark contract", "Invalid model-provider contract")
    return runtime


def generate(root: Path) -> tuple:
    schema_path = root / SCHEMA
    schema_raw = schema_path.read_bytes()
    schema = json.loads(schema_raw)
    definitions = schema["$defs"]
    for node in definitions.values():
        bench.verify_keywords(node)
        if isinstance(node, dict) and "$ref" in node and not node["$ref"].startswith("#/$defs/"):
            raise ValueError("Only local $defs references are supported")

    from jsonschema import Draft202012Validator
    Draft202012Validator.check_schema(schema)
    registry = build_registry(root)
    validator = Draft202012Validator({"$schema": schema["$schema"], "$defs": definitions,
                                      "$ref": "#/$defs/Registry"})
    errors = sorted(validator.iter_errors(registry), key=lambda e: list(e.absolute_path))
    if errors:
        raise SystemExit("generated registry violates model-provider.schema.json: "
                         + repr([(list(e.absolute_path), e.message) for e in errors[:5]]))

    registry_text = json.dumps(registry, ensure_ascii=False, indent=2) + "\n"

    content = (
        f"// GENERATED from {SCHEMA}. Do not hand edit.\n"
        f"// Schema SHA256: {hashlib.sha256(schema_raw).hexdigest()}\n"
        f"// Registry SHA256: {hashlib.sha256(registry_text.encode('utf-8')).hexdigest()}\n"
        f"// Source catalog: @cherrystudio/provider-registry 0.11.3 @ {COMMIT} (MIT); snapshot drops price/endpoint/documentation-url fields; no calls.\n"
    )
    content += "\n".join(
        "export type " + name + " = " + bench.ts(node) + ";"
        for name, node in definitions.items()
    ) + "\n"
    content += "export type ModelProviderDtoByName = { " + "; ".join(
        name + ": " + name for name in definitions
    ) + " };\n"
    content += "const definitions: Record<string,Schema> = " + json.dumps(
        definitions, ensure_ascii=False, separators=(",", ":")
    ) + ";\n"
    content += ts_runtime()
    return registry_text, content


def main(argv=None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    root = args.root.resolve()
    registry_text, ts_text = generate(root)
    outputs = {REGISTRY: registry_text, TARGET: ts_text, CONNECTION_PRESETS: connection_presets_ts(root)}
    drift = [name for name, text in outputs.items()
             if not (root / name).is_file() or (root / name).read_text(encoding="utf-8") != text]
    if args.check:
        if drift:
            print("model-provider contract drift: " + ", ".join(drift), file=sys.stderr)
            return 1
        print("model-provider registry, DTO and connection presets are current")
        return 0
    for name in drift:
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(outputs[name], encoding="utf-8", newline="\n")
        print("wrote " + name)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
