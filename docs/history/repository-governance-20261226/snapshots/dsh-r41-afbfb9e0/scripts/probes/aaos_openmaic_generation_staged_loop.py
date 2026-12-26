"""Run the OpenMAIC generation chain from a staged or installed backend runtime.

This probe starts the runtime's own `start-backend.py` launcher, so the Core
executable, the staged `workers/openmaic` closure, the staged Python capability
routes and the manifest-declared Node identity are exactly what an installation
would launch. It then creates one synthetic source document, generates an
outline through the declared local model, builds one slide scene and one quiz
scene (each with its narration stage), generates a second interactive outline
through the interactive-outlines adapter, builds one interactive scene through
the widget prompt/normalize adapters, restarts the same workspace and reads
every candidate back without rerunning a worker or the model.

The model is a loopback stub with a fixed reply queue; this is not real model
quality evidence and not Owner acceptance. The staged root is a candidate
directory; `--installed-runtime` names an installed package root instead.

For the local November 6 example, restore the retired dependency copies
from the retained stage before running the historical probe.

  python -B .project-local/archives/storage-maintenance-20261204/retired-nov6-actions-stage-dependency-copies-20261204/restore_nov6_actions_stage.py restore actions

Usage:
  python -B scripts/probes/aaos_openmaic_generation_staged_loop.py \
      --root .project-local/rt/staged-20261106-actions \
      --receipt .project-local/runs/<run>/artifacts/openmaic-staged.json
"""
from __future__ import annotations

import argparse
import hashlib
import http.client
import importlib.util
import json
from pathlib import Path
import secrets
import socket
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import time

MODEL = "synthetic-stub-model"
WINDOWS_NODE_SHA256 = "ba4e6d110e8c1592a1ecd390f6b05f3da124b13871a5be62b341a07a853c6c32"
MODEL_REPLIES = [
    json.dumps({
        "languageDirective": "Use Simplified Chinese.",
        "courseTitle": "Synthetic course",
        "outlines": [
            {"id": "o1", "type": "slide", "title": "SYNTHETIC_SLIDE_TITLE",
             "description": "SYNTHETIC_SLIDE_DESCRIPTION", "keyPoints": ["SYNTHETIC_KEY_POINT"],
             "order": 1},
            {"id": "o2", "type": "quiz", "title": "SYNTHETIC_QUIZ_TITLE", "description": "",
             "keyPoints": [], "order": 2,
             "quizConfig": {"questionCount": 1, "difficulty": "easy",
                            "questionTypes": ["single"]}},
        ]}, ensure_ascii=False),
    json.dumps({
        "elements": [{"type": "text", "left": 60, "top": 50, "width": 880, "height": 76,
                      "rotate": 0, "content": "<p>SYNTHETIC_SLIDE_TEXT</p>",
                      "defaultFontName": "Microsoft YaHei", "defaultColor": "#222222"}],
        "background": {"type": "solid", "color": "#ffffff"}}, ensure_ascii=False),
    json.dumps([{"type": "action", "name": "spotlight", "params": {"elementId": "el_1"}},
                {"type": "text", "content": "SYNTHETIC_SLIDE_OPENING"}], ensure_ascii=False),
    json.dumps([{"id": "q1", "type": "single", "question": "SYNTHETIC_QUIZ_QUESTION",
                 "options": [{"label": "Alpha", "value": "A"}, {"label": "Beta", "value": "B"}],
                 "answer": ["A"], "analysis": "SYNTHETIC_ANALYSIS", "points": 5}],
               ensure_ascii=False),
    json.dumps([{"type": "text", "content": "SYNTHETIC_QUIZ_OPENING"}], ensure_ascii=False),
    json.dumps({
        "languageDirective": "Use Simplified Chinese.",
        "courseTitle": "Synthetic interactive course",
        "outlines": [
            {"id": "io1", "type": "interactive", "title": "SYNTHETIC_INTERACTIVE_TITLE",
             "description": "SYNTHETIC_INTERACTIVE_DESCRIPTION",
             "keyPoints": ["SYNTHETIC_INTERACTIVE_KEY_POINT"], "order": 1,
             "widgetType": "diagram",
             "widgetOutline": {"diagramType": "flowchart", "nodeCount": 4}},
        ]}, ensure_ascii=False),
    "<!DOCTYPE html><html><body><main>SYNTHETIC_INTERACTIVE_HTML</main>"
    "<script>const syntheticValue = 1;</script></body></html>",
]


class StubModel(BaseHTTPRequestHandler):
    def do_POST(self) -> None:  # noqa: N802 - stdlib handler name
        length = int(self.headers.get("content-length", "0") or 0)
        if length:
            self.rfile.read(length)
        server = self.server
        with server.lock:  # type: ignore[attr-defined]
            server.calls += 1  # type: ignore[attr-defined]
            index = server.index  # type: ignore[attr-defined]
            if index >= len(server.replies):  # type: ignore[attr-defined]
                self.send_response(500)
                self.send_header("content-type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"error":"unexpected model call"}')
                return
            server.index = index + 1  # type: ignore[attr-defined]
            content = server.replies[index]  # type: ignore[attr-defined]
        payload = json.dumps({
            "model": MODEL,
            "choices": [{"index": 0, "finish_reason": "stop",
                         "message": {"role": "assistant", "content": content}}],
            "usage": {"prompt_tokens": 5, "completion_tokens": 7},
        }).encode("utf-8")
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, *_args) -> None:
        return


class StubServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, replies: list[str]) -> None:
        super().__init__(("127.0.0.1", 0), StubModel)
        self.replies = replies
        self.calls = 0
        self.index = 0
        self.lock = threading.Lock()


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


class Core:
    def __init__(self, launcher, data_root: Path, workspace_name: str | None = None) -> None:
        self.launcher = launcher
        self.data_root = data_root
        self.workspace_name = workspace_name
        self.port = free_port()
        self.child = None
        self.base = ""
        self.token = ""

    def start(self) -> None:
        options = {"workspace_name": self.workspace_name} if self.workspace_name is not None else {}
        self.child, self.base, _receipt, tokens = self.launcher.start(self.data_root, self.port, **options)
        self.token = tokens["human"]

    def stop(self) -> None:
        if self.child is None:
            return
        self.child.terminate()
        try:
            self.child.wait(timeout=15)
        except Exception:
            self.child.kill()
            self.child.wait(timeout=15)
        self.child = None

    def request(self, method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=120)
        payload = None if body is None else json.dumps(body, separators=(",", ":"))
        connection.request(method, path, body=payload, headers={
            "content-type": "application/json",
            "x-archeaxis-launch-token": self.token,
        })
        response = connection.getresponse()
        raw = response.read()
        connection.close()
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            parsed = {"raw": raw.decode("utf-8", "replace")}
        return response.status, parsed


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def expect(step: str, status: int, body: dict, expected: int) -> dict:
    if status != expected:
        raise RuntimeError(f"{step}: expected {expected}, got {status}: {json.dumps(body)[:800]}")
    return body


def snapshot(document: dict) -> dict:
    return {"document_id": document["document_id"], "version": document["version"],
            "content_sha256": document["content_sha256"]}


def create_material(core: Core, run_id: str, text: str) -> tuple[dict, str]:
    """Read the exact saved version before handing its text to the outline worker."""
    if not text.strip():
        raise ValueError("empty synthetic material")
    created = expect("create source document", *core.request(
        "POST", "/api/v1/documents",
        {"create_request_id": f"probe-src-{run_id}", "title": "Synthetic material",
         "editor_json": {"type": "doc", "content": [
             {"type": "paragraph", "content": [{"type": "text", "text": text}]}]}}), 201)
    source = snapshot(created)
    saved = expect("read fixed source document", *core.request(
        "GET", f"/api/v1/documents/{source['document_id']}/versions/{source['version']}"), 200)
    if snapshot(saved) != source or saved["text_projection"] != text:
        raise RuntimeError("material or projected text changed before generation")
    return source, saved["text_projection"]


def check_outline(response: dict, field: str, source: dict, text: str) -> dict:
    doc = response["document"]
    frame = doc["editor_json"]["attrs"][field]["request_frame"]
    if frame.get("source") != source or frame.get("source_text") != text:
        raise RuntimeError("outline did not bind the saved material and its text")
    return snapshot(doc)


def check_selection(response: dict, outline: dict, index: int, source: dict) -> None:
    saved = response["document"]["editor_json"]["attrs"]["archeaxis_openmaic_scene_candidate"]
    meta = saved["derived_metadata"]
    pin = {"document_id": meta["outline_document_id"], "version": meta["outline_document_version"],
           "content_sha256": meta["outline_document_content_sha256"]}
    if pin != outline or meta["outline_index"] != index or json.loads(saved["request_frame"])["source"] != source:
        raise RuntimeError("scene changed its outline, chapter or material")


def scene_receipt(response: dict, route: str) -> dict:
    stored = response["document"]["editor_json"]["attrs"]["archeaxis_openmaic_scene_candidate"]
    scene = stored["worker_document"]["scene"]
    return {
        "scene_route": response["scene_route"],
        "document_id": response["document"]["document_id"],
        "generation_route": response["generation_route"],
        "model_call": response["model_call"],
        "actions_status": response.get("actions_stage", {}).get("status"),
        "action_count": response.get("actions_stage", {}).get("action_count"),
        "action_execution": response.get("actions_stage", {}).get("action_execution"),
        "rendering_authorized": response.get("actions_stage", {}).get("rendering_authorized"),
        "scene_actions": [{"type": a.get("type"), "elementId": a.get("elementId"),
                           "text": a.get("text")} for a in scene.get("actions", [])],
        "scene_type": scene.get("type"),
        "outline_id": stored["derived_metadata"]["outline_id"],
    }


def interactive_scene_receipt(response: dict) -> dict:
    stored = response["document"]["editor_json"]["attrs"]["archeaxis_openmaic_scene_candidate"]
    scene = stored["worker_document"]["scene"]
    normalize = response.get("normalize") or {}
    return {
        "scene_route": response["scene_route"],
        "document_id": response["document"]["document_id"],
        "generation_route": response["generation_route"],
        "model_call": response["model_call"],
        "widget_type": response["widget_type"],
        "html_execution": response["html_execution"],
        "rendering_authorized": response["rendering_authorized"],
        "normalize_status": normalize.get("status"),
        "extraction_strategy": normalize.get("extraction_strategy"),
        "katex_injected": normalize.get("katex_injected"),
        "render_playable": ((response.get("render") or {}).get("report") or {}).get("playable"),
        "scene_type": scene.get("type"),
        "scene_widget_type": (scene.get("content") or {}).get("widgetType"),
        "outline_id": stored["derived_metadata"]["outline_id"],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--receipt", type=Path, required=True)
    parser.add_argument("--run-id", default=secrets.token_hex(6))
    parser.add_argument("--installed-runtime", action="store_true",
                        help="the root is an installed package, not a staged candidate")
    parser.add_argument("--data-root", type=Path,
                        help="workspace root for this probe; defaults to <root>/data, so name an "
                             "external directory to leave an installed package unchanged")
    parser.add_argument("--native-ui-seed", action="store_true",
                        help="Use a fresh owned data root with the same canonical database name as the native app")
    args = parser.parse_args()
    if args.native_ui_seed:
        test_root = Path(__file__).resolve().parents[2] / ".project-local"
        if (not args.installed_runtime or args.data_root is None or args.data_root.exists()
                or not args.data_root.resolve().is_relative_to(test_root.resolve())):
            parser.error("native UI seed requires an installed runtime and a fresh repository-owned data root")

    root = args.root.resolve()
    manifest_path = root / "backend-runtime-manifest.json"
    launcher_path = root / "start-backend.py"
    for required in (manifest_path, launcher_path, root / "core/archeaxis-api.exe"):
        if not required.is_file():
            raise SystemExit(f"runtime member missing: {required}")

    manifest = json.loads(manifest_path.read_bytes())
    core_sha = digest(root / "core/archeaxis-api.exe")
    node_sha = manifest.get("openmaic_scene_build", {}).get("node_sha256")
    node_path = root / "workers/openmaic/node.exe"
    actual_node_sha = digest(node_path) if node_path.is_file() else None

    stub = StubServer(list(MODEL_REPLIES))
    thread = threading.Thread(target=stub.serve_forever, daemon=True)
    thread.start()
    import os
    os.environ["ARCHEAXIS_MACHINE_ENDPOINT"] = f"http://127.0.0.1:{stub.server_address[1]}/v1"
    os.environ["ARCHEAXIS_MACHINE_MODEL"] = MODEL
    os.environ["ARCHEAXIS_MACHINE_PROTOCOL"] = "openai"

    spec = importlib.util.spec_from_file_location("staged_backend_launcher", launcher_path)
    launcher = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(launcher)

    data_root = (args.data_root.resolve() if args.data_root
                 else root / "data" / f"probe-{args.run_id}")
    core = Core(launcher, data_root, "archeaxis.sqlite" if args.native_ui_seed else None)
    installed = args.installed_runtime
    receipt: dict = {
        "schema": "archeaxis.probe/openmaic-generation-staged/v1",
        "run_id": args.run_id,
        "runtime_kind": "INSTALLED_PACKAGE" if installed else "STAGED_CANDIDATE",
        "evidence_level": ("INSTALLED_RUNTIME_REAL_CORE_REAL_NODE_SYNTHETIC_LOOPBACK_MODEL" if installed
                           else "STAGED_BACKEND_RUNTIME_REAL_CORE_REAL_NODE_WORKERS_SYNTHETIC_LOOPBACK_MODEL"),
        "runtime_root": str(root),
        "data_root": str(data_root),
        "manifest_sha256": digest(manifest_path),
        "manifest_version": manifest.get("version"),
        "core_sha256": core_sha,
        "node_sha256": node_sha,
        "actual_node_sha256": actual_node_sha,
        "openmaic_scene_build": manifest.get("openmaic_scene_build"),
        "model": MODEL,
        "boundary": ("Installed package runtime, synthetic material and a loopback stub model. "
                     "Not real model quality, not Owner acceptance, not release publication."
                     if installed else
                     "Staged backend runtime, synthetic material and a loopback stub model. "
                     "Not an installed package, not real model quality, not Owner acceptance."),
    }
    try:
        if node_sha != WINDOWS_NODE_SHA256 or actual_node_sha != WINDOWS_NODE_SHA256:
            raise RuntimeError("packaged OpenMAIC Node does not match the Windows scene worker identity")
        core.start()
        if args.native_ui_seed:
            version = expect("verify canonical database before fixture setup", *core.request("GET", "/api/v1/system/version"), 200)
            if not Path(version["workspace_db"]).samefile(data_root / "archeaxis.sqlite"):
                raise RuntimeError("native UI seed opened the wrong canonical database")
        source, source_text = create_material(core, args.run_id, "SYNTHETIC source material")
        if args.native_ui_seed:
            receipt["native_ui_seed"] = {
                "material": source, "material_text_sha256": hashlib.sha256(source_text.encode()).hexdigest(),
                "scenes": {}}
        outline = expect("generate outline", *core.request(
            "POST", "/api/v1/courses/openmaic/outlines/generate",
            {"create_request_id": f"probe-outline-{args.run_id}",
             "requirement": "Synthetic requirement",
             "source": source, "source_text": source_text, "model": None}), 200)
        outline_pin = check_outline(outline, "archeaxis_openmaic_outline_generate_candidate", source, source_text)
        outline_id = outline_pin["document_id"]
        receipt["outline"] = {
            **outline_pin,
            "generation_route": outline.get("generation_route"),
            "model_call": outline.get("model_call"),
            "outline_count": outline.get("outline_count"),
            "types": [item.get("type") for item in outline.get("outlines", [])],
        }
        scene_pins = {}
        scenes: dict[str, dict] = {}
        for index, (label, route, count) in enumerate((
            ("slide", "slide", 2), ("quiz", "quiz", 1))):
            body = {"create_request_id": f"probe-{label}-{args.run_id}",
                    "outline_document_id": outline_id, "outline": outline_pin, "outline_index": index,
                    "source": source, "model": None}
            response = expect(f"{label} scene", *core.request(
                "POST", "/api/v1/courses/openmaic/scenes/generate", body), 200)
            check_selection(response, outline_pin, index, source)
            scene = scene_receipt(response, route)
            if scene["scene_route"] != route:
                raise RuntimeError(f"{label} route mismatch: {scene}")
            if scene["actions_status"] != "CANDIDATE" or scene["action_count"] != count:
                raise RuntimeError(f"{label} narration was not admitted: {scene}")
            if scene["action_execution"] != "NOT_PERFORMED" or scene["rendering_authorized"] is not False:
                raise RuntimeError(f"{label} narration claims execution or rendering: {scene}")
            if args.native_ui_seed:
                doc = response["document"]
                receipt["native_ui_seed"]["scenes"][label] = {**snapshot(doc), "title": doc["title"]}
            scene_pins[label] = snapshot(response["document"])
            scenes[label] = scene
            receipt.setdefault("steps", []).append({"step": f"{label}_scene", **scene})
        receipt["scenes"] = scenes

        interactive_outline = expect("generate interactive outline", *core.request(
            "POST", "/api/v1/courses/openmaic/outlines/generate-interactive",
            {"create_request_id": f"probe-int-outline-{args.run_id}",
             "requirement": "Synthetic interactive requirement",
             "source": source, "source_text": source_text, "model": None}), 200)
        interactive_pin = check_outline(
            interactive_outline, "archeaxis_openmaic_interactive_outline_generate_candidate", source, source_text)
        interactive_outline_id = interactive_pin["document_id"]
        receipt["interactive_outline"] = {
            **interactive_pin,
            "generation_route": interactive_outline.get("generation_route"),
            "model_call": interactive_outline.get("model_call"),
            "outline_count": interactive_outline.get("outline_count"),
            "types": [item.get("type") for item in interactive_outline.get("outlines", [])],
        }
        if interactive_outline.get("generation_route") != "local_model_interactive_outline":
            raise RuntimeError(f"interactive outline route mismatch: {interactive_outline}")
        if [item.get("type") for item in interactive_outline.get("outlines", [])] != ["interactive"]:
            raise RuntimeError(f"interactive outline admission mismatch: {interactive_outline}")

        interactive_body = {
            "create_request_id": f"probe-interactive-{args.run_id}",
            "outline_document_id": interactive_outline_id, "outline": interactive_pin, "outline_index": 0,
            "source": source, "model": None}
        interactive_response = expect("interactive scene", *core.request(
            "POST", "/api/v1/courses/openmaic/scenes/generate", interactive_body), 200)
        check_selection(interactive_response, interactive_pin, 0, source)
        interactive = interactive_scene_receipt(interactive_response)
        if interactive["scene_route"] != "interactive":
            raise RuntimeError(f"interactive route mismatch: {interactive}")
        if interactive["widget_type"] != "diagram" or interactive["scene_widget_type"] != "diagram":
            raise RuntimeError(f"interactive widget was not carried through: {interactive}")
        if interactive["html_execution"] != "NOT_PERFORMED":
            raise RuntimeError(f"interactive chain claims HTML execution: {interactive}")
        if interactive["rendering_authorized"] is not False:
            raise RuntimeError(f"interactive chain claims rendering authorization: {interactive}")
        if interactive["render_playable"] is not False:
            raise RuntimeError(f"interactive render contract claims playable: {interactive}")
        if interactive["normalize_status"] != "OBSERVED_CANDIDATE":
            raise RuntimeError(f"interactive normalize did not run: {interactive}")
        receipt["interactive"] = interactive
        receipt["steps"].append({"step": "interactive_scene", **interactive})
        receipt["model_call_count"] = stub.calls

        core.stop()
        core.start()
        replay: dict[str, dict] = {}
        for index, label in enumerate(("slide", "quiz")):
            body = {"create_request_id": f"probe-{label}-{args.run_id}",
                    "outline_document_id": outline_id, "outline": outline_pin, "outline_index": index,
                    "source": source, "model": None}
            response = expect(f"{label} replay", *core.request(
                "POST", "/api/v1/courses/openmaic/scenes/generate", body), 200)
            check_selection(response, outline_pin, index, source)
            if response.get("worker_invoked") is not False:
                raise RuntimeError(f"{label} replay reran work: {response}")
            if snapshot(response["document"]) != scene_pins[label]:
                raise RuntimeError(f"{label} replay returned a different candidate")
            replay[label] = {"worker_invoked": False,
                             "document_id": response["document"]["document_id"]}
        outline_replay = expect("interactive outline replay", *core.request(
            "POST", "/api/v1/courses/openmaic/outlines/generate-interactive",
            {"create_request_id": f"probe-int-outline-{args.run_id}",
             "requirement": "Synthetic interactive requirement",
             "source": source, "source_text": source_text, "model": None}), 200)
        if outline_replay.get("worker_invoked") is not False:
            raise RuntimeError(f"interactive outline replay reran work: {outline_replay}")
        if snapshot(outline_replay["document"]) != interactive_pin:
            raise RuntimeError("interactive outline replay returned a different candidate")
        replay["interactive_outline"] = {
            "worker_invoked": False, "document_id": outline_replay["document"]["document_id"]}
        scene_replay = expect("interactive replay", *core.request(
            "POST", "/api/v1/courses/openmaic/scenes/generate", interactive_body), 200)
        check_selection(scene_replay, interactive_pin, 0, source)
        if scene_replay.get("worker_invoked") is not False:
            raise RuntimeError(f"interactive replay reran work: {scene_replay}")
        if snapshot(scene_replay["document"]) != snapshot(interactive_response["document"]):
            raise RuntimeError("interactive replay returned a different candidate")
        replay["interactive"] = {
            "worker_invoked": False, "document_id": scene_replay["document"]["document_id"]}
        receipt["restart_replay"] = replay
        receipt["model_call_after_restart"] = stub.calls
        if stub.calls != receipt["model_call_count"]:
            raise RuntimeError("model was called again during restart replay")
        receipt["ok"] = True
    except Exception as error:  # the receipt keeps the named failure
        receipt["ok"] = False
        receipt["error"] = str(error)
    finally:
        core.stop()
        stub.shutdown()

    args.receipt.parent.mkdir(parents=True, exist_ok=True)
    args.receipt.write_text(json.dumps(receipt, indent=1, ensure_ascii=False) + "\n",
                            encoding="utf-8", newline="\n")
    print(json.dumps({"ok": receipt["ok"], "receipt": str(args.receipt)}, ensure_ascii=False))
    return 0 if receipt["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
