"""Exercise fixed ODS/SRT anchors, research history and resumption against a real Core.

Launch through scripts/runtime/dev.py. Provide --fixture P03-audit-fixture-v2.js.
Only the embedded original bytes are read; the JavaScript is never executed.
No direct database writes, external service calls, or browser automation.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import http.client
import json
import os
import sqlite3
import sys
import time
from contextlib import closing, contextmanager
from copy import deepcopy
from pathlib import Path

from real_core_grading_journey import Core

ROOT = Path(__file__).resolve().parents[2]

DOT_SHA = "70d18f39cb84dabaec6ceb3f1b926c64bc6e8f2a9f4e0929897e27508f95fa61"
SRT_SHA = "5853c3de688086fb62b0b6754310a5d593f7723f3916b8b150ec0db6fbc44ac6"
B2 = "西区/r2c2"
PLACE = "/reading-place"


def sha(raw: bytes | str) -> str:
    return hashlib.sha256(raw if isinstance(raw, bytes) else raw.encode()).hexdigest()


class ReadingCore(Core):
    def request(self, method, path, body=None, token=None):
        if not path.endswith("/executions"):
            return super().request(method, path, body, token=token)
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=60)
        try:
            connection.request(
                method,
                path,
                json.dumps(body),
                {
                    "content-type": "application/json",
                    "x-archeaxis-launch-token": token or self.token,
                    "idempotency-key": "execute_" + path.split("/")[-2],
                },
            )
            response = connection.getresponse()
            return response.status, json.loads(response.read())
        finally:
            connection.close()

    def _launch_document(self) -> dict:
        launch = super()._launch_document()
        launch["text_worker"]["routes"] = [
            {
                "capability": "subtitles.structure",
                "script": str(ROOT / "services/python-workers/document/worker_subtitles.py"),
            }
        ]
        return launch


class Journey:
    def __init__(self, core: Core, report: dict):
        self.core = core
        self.report = report

    @contextmanager
    def no_committed_change(self):
        # The same read-only SQLite observer must span both samples. Comparing row
        # counts alone misses updates and a delete followed by an insert.
        uri = (self.core.workspace / "workspace.sqlite").as_uri() + "?mode=ro"
        with closing(sqlite3.connect(uri, uri=True)) as db:
            before = db.execute("PRAGMA data_version").fetchone()
            yield
            assert db.execute("PRAGMA data_version").fetchone() == before

    def fresh_registry(self):
        with self.no_committed_change():
            registry = self.call("GET", "/model-providers")
            assert registry["providers"] and registry["models"]
            for purpose in ("answer", "embedding", "speech"):
                response = self.call(
                    "POST", "/model-providers/resolve", {"purpose": purpose, "lane": "fast"}, 503
                )
                assert response["error"] == "MODEL_CONFIGURATION_UNAVAILABLE"
        self.report["fresh_registry_zero_commits"] = True

    def call(self, method, route, payload=None, expected=200, machine=False):
        status, body = self.core.request(
            method, "/api/v1" + route, payload, token=self.core.machine_token if machine else None
        )
        self.report["steps"].append(
            {
                "method": method,
                "route": route,
                "status": status,
                "actor": "machine" if machine else "human",
            }
        )
        if status not in (expected if isinstance(expected, tuple) else (expected,)):
            raise RuntimeError(
                f"{method} {route}: {status}, expected {expected}, {str(body)[:220]}"
            )
        return body

    def convert(self, name: str, raw: bytes, kind: str) -> tuple:
        imported = self.call(
            "POST",
            "/imports",
            {"name": name, "content_base64": base64.b64encode(raw).decode()},
            202,
        )
        source_id = imported["source_id"]
        assert imported["sha256"] == sha(raw) and not imported["duplicate"]
        job = "p03_ods_job" if kind == "text" else "p03_srt_job"
        self.call("POST", "/jobs", {"job_id": job, "kind": kind, "input_ref": source_id}, 202)
        self.call("POST", f"/jobs/{job}/executions", {"deadline_ms": 30000}, (200, 202))
        deadline = time.monotonic() + 35
        while True:
            result = self.call("GET", f"/jobs/{job}")
            if result["state"] not in {"queued", "running"} or time.monotonic() >= deadline:
                break
            time.sleep(0.25)
        assert result["state"] == "succeeded" and result["input_ref"] == source_id, result
        output = self.call("GET", f"/jobs/{job}/outputs/loss_report")
        assert sha(output["content"]) == output["metadata"]["sha256"]
        return source_id, {"job_id": job, "attempt": result["attempt"]}, output

    def pin(self, sid, revision, locator, quote):
        path = f"/sources/{sid}/anchors"
        body = {"revision": revision, "position": json.dumps(locator), "checksum": sha(quote)}
        self.call("POST", path, {**body, "checksum": "a" * 64}, 400)
        anchor = self.call("POST", path, body, 201)
        assert anchor["location_status"] == "located"
        assert anchor["source_id"] == sid and anchor["source_revision"] == revision
        actual = json.loads(anchor["position"])
        assert {k: actual[k] for k in locator} == locator
        assert actual["checksum"] == sha(quote)
        prev = self.call("GET", PLACE)
        place = {
            "kind": "source",
            "source_id": sid,
            "source_revision": revision,
            "anchor_id": anchor["anchor_id"],
        }
        save = {
            "workspace_id": prev["workspace_id"],
            "restore_epoch": prev["restore_epoch"],
            "expected_revision": prev["revision"],
            "place": place,
        }
        self.call("PUT", PLACE, save, 403, machine=True)
        self.call("PUT", PLACE, {**save, "place": {**place, "source_revision": "b" * 64}}, 422)
        assert self.call("GET", PLACE) == prev
        saved = self.call("PUT", PLACE, save)
        assert saved["place"] == place and saved["status"] == "resumable"
        assert saved["locator"] == {**locator, "checksum": sha(quote)}
        assert saved["revision"] == prev["revision"] + 1
        self.call("PUT", PLACE, save, 409)
        assert self.call("GET", PLACE) == saved
        self.report[locator["type"]] = saved
        return anchor, saved

    def restart(self, saved, anchor, raw):
        self.core.stop()
        self.core.start()
        sid = saved["place"]["source_id"]
        src = f"/sources/{sid}"
        with self.no_committed_change():
            for _ in range(2):
                assert self.call("GET", PLACE) == saved
                assert self.call("GET", src + "/anchors")["anchors"] == [anchor]
                result = self.call("GET", src + "/anchors/" + anchor["anchor_id"] + "/resolve")
                assert result["position"] == anchor["position"] and result["status"] == "CURRENT"
                assert result["source_revision"] == result["current_source_revision"] == sha(raw)
                original = self.call("GET", src + "/original")
                assert original["source_id"] == sid and original["sha256"] == sha(raw)
                assert base64.b64decode(original["content_base64"], validate=True) == raw
        self.report["restarts"].append(
            {
                "source_id": sid,
                "sha256": sha(raw),
                "bytes": len(raw),
                "repeated_reads_without_db_change": True,
            }
        )

    def research(self, anchor, quote):
        revision = anchor["source_revision"]
        citation = {
            "schema": "archeaxis.research-citation/v1",
            "anchor_id": anchor["anchor_id"],
            "source_sha256": revision,
            "read_snapshot_sha256": revision,
            "quote": quote,
            "quote_sha256": sha(quote),
            "anchor_position_sha256": sha(anchor["position"]),
        }
        material = {
            "id": "cell",
            "note": "西区 B2",
            "reference": {"kind": "source", "source_id": anchor["source_id"], "sha256": revision},
            "citation": citation,
        }
        research = {
            "schema": "archeaxis.research/v1",
            "question": "西区 B2 记录了什么？",
            "hypotheses": [],
            "methods": [],
            "experiments": [],
            "counterevidence": [],
            "conclusions": [],
            "unresolved": [],
            "materials": [material],
        }
        doc = {
            "title": "固定单元格复查",
            "editor_json": {
                "type": "doc",
                "content": [],
                "attrs": {"archeaxis_research": research},
            },
        }
        swapped = deepcopy(doc)
        bad = swapped["editor_json"]["attrs"]["archeaxis_research"]["materials"][0]["citation"]
        bad["anchor_position_sha256"] = "f" * 64
        self.call("POST", "/documents", swapped, 400)
        first = self.call("POST", "/documents", doc, 201)
        route = "/documents/" + first["document_id"]
        assert first["version"] == 1 and self.call("GET", route) == first
        for version in (2, 3):
            research["question"] = f"第 {version} 次核对西区 B2"
            update = {"expected_version": version - 1, "editor_json": doc["editor_json"]}
            latest = self.call("PUT", route + "/draft", update)
            assert latest["version"] == version
            self.call("PUT", route + "/draft", update, 409)
            assert self.call("GET", route) == latest
        self.report["research"] = {
            "document_id": first["document_id"],
            "history_version": first["version"],
            "current_version": latest["version"],
            "history_sha256": first["content_sha256"],
            "current_sha256": latest["content_sha256"],
        }
        return route, first, latest

    def history(self, route, first, latest):
        with self.no_committed_change():
            assert self.call("GET", route + "/versions/1") == first
            assert self.call("GET", route) == latest
        for version in (first, latest):
            [material] = version["editor_json"]["attrs"]["archeaxis_research"]["materials"]
            assert (
                material["citation"]["anchor_id"]
                == self.report["format_location"]["place"]["anchor_id"]
            )
            assert material["reference"]["sha256"] == self.report["ods_sha256"]
        self.call("GET", route + "/versions/99", expected=404)
        assert self.call("GET", route) == latest

    def run_ods(self, raw):
        sid, job, loss = self.convert("合成等值双表.ods", raw, "text")
        locations = json.loads(loss["content"])["params"]["format"]["locations"]
        [cell] = [x for x in locations if x["path"] == B2 and x["kind"] == "odf_table_cell"]
        quote = cell["value"]
        assert any(x["path"] == "东区/r2c2" and x["value"] == quote for x in locations)
        assert sha(quote) == "5e067a824f1f43469b2845524856e411fe618912a186bdfff300b8b7bdf3bd92"
        anchor, saved = self.pin(
            sid,
            sha(raw),
            {**job, "type": "format_location", "kind": "odf_table_cell", "path": B2},
            quote,
        )
        versions = self.research(anchor, quote)
        self.restart(saved, anchor, raw)
        self.history(*versions)
        return versions

    def run(self, raw, srt):
        self.core.start()
        self.fresh_registry()
        versions = self.run_ods(raw)
        # The reading-place call has initialized the workspace. Preview only,
        # without granting or invoking any network or model operation.
        selection = {
            "purpose": "answer",
            "lane": "deep",
            "model": "openai/gpt-5",
            "fallback_mode": "explicit",
            "fallback": ["openai/gpt-4o-mini"],
        }
        with self.no_committed_change():
            plan = self.call("POST", "/model-providers/resolve", selection)
            assert plan["model"]["id"] == selection["model"]
            assert plan["fallback"]["mode"] == "explicit" and not plan["fallback"]["attempted"]
            [fallback] = plan["fallback"]["candidates"]
            assert fallback["model_id"] == selection["fallback"][0]
            assert plan["authorization"] == plan["readiness"]["authorization"] == "NOT_GRANTED"
            for channel in ("execution", "readiness"):
                assert plan[channel]["invoked"] is False and plan[channel]["real_calls"] == 0
            self.report["preview"] = {
                k: plan[k] for k in ("authorization", "fallback", "execution")
            }
        sid, job, loss = self.convert("合成月相观测字幕.srt", srt, "subtitles")
        quote = srt.decode("utf-8-sig").splitlines()[6]
        assert srt.count(quote.encode()) == 2
        assert sha(quote) == "36e8ee3ba779df3b26f47ebb59eb8b072c229d2e38d5d90a343e73b371b5cd8a"
        locator = {
            **job,
            "type": "time",
            "cue_index": 1,
            "start_ms": 2500,
            "end_ms": 4500,
            "result_sha256": loss["metadata"]["sha256"],
        }
        # Cue four has the same words. Pairing its index with cue two's time must fail.
        self.call(
            "POST",
            f"/sources/{sid}/anchors",
            {
                "revision": SRT_SHA,
                "position": json.dumps({**locator, "cue_index": 3}),
                "checksum": sha(quote),
            },
            400,
        )
        anchor, saved = self.pin(sid, SRT_SHA, locator, quote)
        self.restart(saved, anchor, srt)
        self.history(*versions)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--core-exe", type=Path, required=True)
    parser.add_argument("--fixture", type=Path, required=True)
    args = parser.parse_args()
    if not __debug__:
        parser.error("This probe requires assertions")
    source = args.fixture.read_text(encoding="utf-8")
    data, _ = json.JSONDecoder().raw_decode(source, source.index("const f=") + len("const f="))
    raw, srt = [
        base64.b64decode(data["originals"][key]["content_base64"], validate=True)
        for key in ("p03_ods", "p03_srt")
    ]
    if len(raw) != 853 or sha(raw) != DOT_SHA or sha(srt) != SRT_SHA:
        parser.error("DOT fixture identity mismatch")
    run = Path(os.environ["ARCHEAXIS_RUN_ROOT"])
    if Path(os.environ["ARCHEAXIS_WORKTREE_ROOT"]) != ROOT:
        parser.error("Run dev.py from the probe's worktree")
    ws = run / "tmp" / "fixed-reading"
    ws.mkdir()
    report = {
        "scope": "Core HTTP + Python workers; synthetic data; no native UI or external calls",
        "fixture_aliases": {"format_location": "p03_ods/west_b2", "time": "p03_srt/cue_2"},
        "core_sha256": sha(args.core_exe.read_bytes()),
        "ods_sha256": sha(raw),
        "srt_sha256": sha(srt),
        "dot_original": True,
        "steps": [],
        "restarts": [],
        "ok": False,
    }
    core = ReadingCore(args.core_exe.resolve(), ws, Path(sys.executable))
    try:
        Journey(core, report).run(raw, srt)
        assert sha(args.core_exe.read_bytes()) == report["core_sha256"]
        report["ok"] = True
    finally:
        core.stop()
        receipt = run / "artifacts" / "fixed-reading.json"
        receipt.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
        print(
            receipt,
            "ok",
            report["ok"],
            "DOT fixture",
            report["dot_original"],
            "steps",
            len(report["steps"]),
        )


if __name__ == "__main__":
    main()
