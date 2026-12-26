"""B05 real Obsidian Vault <-> AAOS roundtrip against a real Core process.

This probe does not fake the transport.  It spawns the built release Core
(``archeaxis-api.exe`` with a declared text worker so the full HTTP router is
mounted), imports a synthetic but valid Vault of real files through the tracked
``scripts.ingest.obsidian_vault`` CLI, and then drives:

* two external edit rounds (edit Chinese/Markdown/formula notes, add a note and
  a PNG attachment, rename a note, delete a same-named note, keep duplicate
  bytes as separate paths);
* an AAOS-side edit through the real Core HTTP draft API and an AAOS-created
  document attached at a new Vault path with ``sync --add-document``;
* a whole-file conflict in each direction (``vault`` and ``aaos`` selection),
  including repeated scans proving the conflict is stable and silent overwrite
  does not happen;
* idempotent repeats, invalid-input refusals, old-version/source readback, and
  a cursor-based export that is re-imported into a fresh Core workspace.

Exit codes: 0 every check passed; 1 a check failed; 2 blocked (no Core binary,
no interpreter with markdown-it-py, or the Core did not become ready).
All raw output stays inside the run's ``.project-local`` directory; the tracked
handoff document only quotes sanitized readings from the JSON receipt.
"""

from __future__ import annotations

import argparse
import base64
import contextlib
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import time
import traceback
import urllib.error
import urllib.request
import zlib
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))
FIXTURE = Path(__file__).resolve().parent / "fixtures" / "b05-obsidian-vault"
CORE_BINARY = REPO / ".project-local" / "build" / "cargo" / "release" / "archeaxis-api.exe"
WORKER_SCRIPT = REPO / "services" / "python-workers" / "transport" / "text_ndjson.py"
SCHEMA = "archeaxis.b05-obsidian-roundtrip/v1"
TOKEN = "e" * 64
SESSION = "f" * 32
FINAL_FILES = [
    "AAOS新文档.md",
    "B/同名.md",
    "Index.md",
    "研究/副本.md",
    "研究/中文数学.md",
    "研究/任务.md",
    "研究/新笔记.md",
    "研究/重复.md",
    "资料/参考新版.md",
    "附件/图1.png",
    "附件/图2.png",
]


class BlockedError(Exception):
    """The environment cannot run the real probe (named, never a silent pass)."""


class CheckFailedError(AssertionError):
    """A real reading contradicted the expected contract."""


class Probe:
    def __init__(self, args: argparse.Namespace) -> None:
        self.args = args
        self.workdir = Path(args.workdir).resolve()
        self.vault = self.workdir / "vault"
        self.python = Path(args.python).resolve()
        self.binary = Path(args.core_binary).resolve()
        self.token = TOKEN
        self.session = SESSION
        self.base = ""
        self.child: subprocess.Popen | None = None
        self.core_db = self.workdir / "core.sqlite"
        self.receipts: dict[str, object] = {}
        self.checks: list[dict] = []
        self.readings: dict[str, object] = {}
        self.losses: list[str] = []
        self.limitations: list[str] = []
        self.doc_ids: dict[str, str] = {}
        self.initial_versions: dict[str, int] = {}
        self.initial_markdown: dict[str, str] = {}
        self.cli_log: list[dict] = []

    # ------------------------------------------------------------------ checks
    def check(self, condition: object, label: str, detail: object = None) -> None:
        ok = bool(condition)
        entry: dict = {"check": label, "ok": ok}
        if detail is not None:
            entry["detail"] = detail
        self.checks.append(entry)
        if not ok:
            raise CheckFailedError(f"{label}: {detail!r}"[:2000])

    # -------------------------------------------------------------------- HTTP
    def call(self, method: str, path: str, body: dict | None = None, *, expect: int | None = None):
        data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        request = urllib.request.Request(
            self.base + path,
            data=data,
            method=method,
            headers={"Content-Type": "application/json", "x-archeaxis-launch-token": self.token},
        )
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(request, timeout=60) as response:
                status, raw = response.status, response.read()
        except urllib.error.HTTPError as error:
            status, raw = error.code, error.read()
        text = raw.decode("utf-8", "replace")
        try:
            value = json.loads(text)
        except json.JSONDecodeError:
            value = text
        if expect is not None and status != expect:
            raise CheckFailedError(f"{method} {path} returned {status}, expected {expect}: {str(value)[:400]}")
        return status, value

    # --------------------------------------------------------------------- CLI
    def cli(self, args: list[str], *, expected: int = 0, label: str = ""):
        env = dict(os.environ)
        env.update(
            {
                "ARCHEAXIS_CORE_TOKEN": self.token,
                "PYTHONUTF8": "1",
                "PYTHONPATH": str(REPO),
                "PYTHONDONTWRITEBYTECODE": "1",
                "NO_PROXY": "127.0.0.1,localhost",
                "no_proxy": "127.0.0.1,localhost",
            }
        )
        command = [str(self.python), "-m", "scripts.ingest.obsidian_vault", "--core", self.base, *args]
        proc = subprocess.run(command, cwd=str(REPO), env=env, capture_output=True, text=True,
                              encoding="utf-8", timeout=300)
        entry = {"label": label, "args": args, "exit": proc.returncode,
                 "stdout_tail": proc.stdout[-600:], "stderr_tail": proc.stderr[-600:]}
        self.cli_log.append(entry)
        if proc.returncode != expected:
            raise CheckFailedError(
                f"CLI {label or args[:1]} exited {proc.returncode}, expected {expected}; "
                f"stderr={proc.stderr[-900:]!r}; stdout={proc.stdout[-500:]!r}"
            )
        value = None
        if proc.stdout.strip():
            try:
                value = json.loads(proc.stdout)
            except json.JSONDecodeError:
                value = proc.stdout
        return value, proc

    # -------------------------------------------------------------------- core
    def launch_core(self, db: Path, *, worker: bool = True) -> None:
        if self.child is not None and self.child.poll() is None:
            self.stop_core()
        self.core_db = db
        db_parent = db.parent
        db_parent.mkdir(parents=True, exist_ok=True)
        self.worker = worker
        launch = {"launch_token": self.token, "session_id": self.session}
        if worker:
            self.staging = db_parent / "worker-staging"
            self.staging.mkdir(parents=True, exist_ok=True)
            launch["text_worker"] = {
                "python": str(self.python),
                "script": str(WORKER_SCRIPT),
                "staging": str(self.staging),
            }
        self.child = subprocess.Popen(
            [str(self.binary), str(db), "0"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
        )
        assert self.child.stdin is not None and self.child.stdout is not None
        self.child.stdin.write(json.dumps(launch) + "\n")
        self.child.stdin.flush()
        self.child.stdin.close()
        deadline = time.time() + 30
        line = ""
        while time.time() < deadline:
            line = self.child.stdout.readline()
            if "127.0.0.1:" in line or not line:
                break
        if "127.0.0.1:" not in line:
            stderr = self.child.stderr.read() if self.child.stderr else ""
            raise BlockedError(f"Core did not report readiness: {line[:200]!r} stderr={stderr[-500:]!r}")
        port = line.split("127.0.0.1:", 1)[1].split()[0].strip()
        self.base = f"http://127.0.0.1:{port}"
        status, version = self.call("GET", "/api/v1/system/version")
        if status != 200 or not isinstance(version, dict):
            raise BlockedError(f"Core version endpoint unavailable: {status} {version}")

    def stop_core(self) -> None:
        child, self.child = self.child, None
        if child is None:
            return
        try:
            if child.poll() is None:
                request = urllib.request.Request(
                    self.base + "/api/v1/system/shutdown",
                    data=json.dumps({"session_id": self.session}).encode("utf-8"),
                    method="POST",
                    headers={
                        "Content-Type": "application/json",
                        "x-archeaxis-launch-token": self.token,
                        "x-archeaxis-actor": "human",
                    },
                )
                opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
                try:
                    with opener.open(request, timeout=10) as response:
                        response.read()
                except (urllib.error.URLError, OSError):
                    pass
                try:
                    child.wait(timeout=20)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait(timeout=10)
        finally:
            for stream in (child.stdout, child.stderr):
                if stream is not None:
                    with contextlib.suppress(OSError):
                        stream.close()

    # -------------------------------------------------------------- documents
    def doc(self, doc_id: str) -> dict:
        status, value = self.call("GET", "/api/v1/documents/" + doc_id)
        if status != 200:
            raise CheckFailedError(f"GET document {doc_id} -> {status}: {str(value)[:300]}")
        return value

    def doc_markdown(self, document: dict) -> str:
        from scripts.ingest import obsidian_vault as vault

        return vault._markdown(document["editor_json"])

    def doc_version_markdown(self, doc_id: str, version: int) -> str:
        status, value = self.call("GET", f"/api/v1/documents/{doc_id}/versions/{version}")
        if status != 200:
            raise CheckFailedError(f"GET document {doc_id} version {version} -> {status}: {str(value)[:300]}")
        return self.doc_markdown(value)

    def relations(self, doc_id: str) -> dict:
        status, value = self.call("GET", f"/api/v1/documents/{doc_id}/relations")
        if status != 200:
            raise CheckFailedError(f"GET relations {doc_id} -> {status}: {str(value)[:300]}")
        return value

    def source_original(self, source_id: str, sha256: str) -> bytes:
        status, value = self.call("GET", f"/api/v1/sources/{source_id}/original")
        if status != 200:
            raise CheckFailedError(f"GET source original {source_id} -> {status}: {str(value)[:300]}")
        raw = base64.b64decode(value["content_base64"], validate=True)
        if value["sha256"] != sha256 or sha256_of(raw) != sha256:
            raise CheckFailedError(f"source original for {source_id} differs from its revision")
        return raw

    # ------------------------------------------------------------- vault files
    def write(self, name: str, text: str) -> bytes:
        raw = text.encode("utf-8")
        self.write_bytes(name, raw)
        return raw

    def write_bytes(self, name: str, raw: bytes) -> None:
        target = self.vault.joinpath(*name.split("/"))
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(raw)

    def read(self, name: str) -> bytes:
        return self.vault.joinpath(*name.split("/")).read_bytes()

    def snapshot(self) -> dict[str, str]:
        result = {}
        for path in sorted(self.vault.rglob("*")):
            if path.is_file():
                relative = path.relative_to(self.vault).as_posix()
                if relative.startswith(".aaos-sync/") or relative.startswith(".obsidian/"):
                    continue
                result[relative] = sha256_of(path.read_bytes())
        return result

    def cursor(self) -> dict:
        return json.loads((self.vault / ".aaos-sync" / "cursor.json").read_text(encoding="utf-8"))

    def actions_by_path(self, result: dict) -> dict[str, dict]:
        return {row.get("path"): row for row in result.get("actions", []) if row.get("path")}

    # --------------------------------------------------------------- phases
    def phase_import_and_initial_sync(self) -> None:
        self.vault.mkdir(parents=True)
        for source in sorted(FIXTURE.rglob("*")):
            if source.is_file():
                relative = source.relative_to(FIXTURE)
                target = self.vault / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, target)
        # Re-create the second attachment used by the external edit round; it is
        # not part of the initial Vault and is written from deterministic bytes.
        self.extra_png = make_png2()

        initial = self.snapshot()
        self.readings["initial_files"] = len(initial)
        self.check(len(initial) == 9, "initial fixture has 8 notes and 1 PNG",
                   {"files": sorted(initial)})

        receipt, _ = self.cli(["import", str(self.vault), "--receipt", str(self.workdir / "import-receipt.json")],
                              label="import")
        self.receipts["import"] = receipt
        self.check(isinstance(receipt, dict) and receipt.get("schema") == "archeaxis.vault-exchange/v1",
                   "import receipt schema", receipt.get("schema") if isinstance(receipt, dict) else None)
        self.check(receipt["members"] == 9, "import covers 9 Vault members", receipt["members"])
        self.check(len(receipt["documents"]) == 8, "import creates 8 note documents", len(receipt["documents"]))
        self.check(receipt["source_only"] == [], "import keeps no source-only note", receipt["source_only"])
        self.check(any(item.startswith(".obsidian") for item in receipt["excluded"]),
                   "import excludes Obsidian app state from members", receipt["excluded"])
        self.check(receipt["link_omissions"] == {}, "import reports no link omissions", receipt["link_omissions"])
        self.check(receipt.get("native_property_types", {}).get("研究/任务.md") ==
                   {"title": "text", "done": "checkbox", "due": "date"},
                   "Obsidian property type declarations are retained on the note",
                   receipt.get("native_property_types", {}).get("研究/任务.md"))
        index_links = receipt["original_links"]["Index.md"]
        resolved = [row["target"] for row in index_links if row["status"] == "resolved_reference"]
        missing = [row["target"] for row in index_links if row["reason"] == "missing_target"]
        self.check(resolved == ["研究/中文数学", "资料/参考资料"],
                   "Index wikilinks resolve to the two existing notes", index_links)
        self.check(missing == ["待补条目"], "Index missing wikilink is reported, not dropped", index_links)
        self.check([row["status"] for row in receipt["original_links"]["研究/中文数学.md"]] == ["resolved_reference"],
                   "Chinese math note resolves its Index backlink", receipt["original_links"]["研究/中文数学.md"])

        self.doc_ids = dict(receipt["documents"])
        # Read every imported document back from Core.
        for name in sorted(self.doc_ids):
            document = self.doc(self.doc_ids[name])
            self.initial_versions[name] = document["version"]
            original = (FIXTURE / name).read_text(encoding="utf-8")
            self.initial_markdown[name] = original
            markdown = self.doc_markdown(document)
            self.check(markdown == original, f"Core stores the complete Markdown for {name}",
                       {"stored_sha": sha256_of(markdown.encode("utf-8")), "source_sha": sha256_of(original.encode("utf-8"))})
            self.check(document["source_revision"] == sha256_of(original.encode("utf-8")),
                       f"document {name} is pinned to its original source revision")
            self.check(document["metadata_status"] == "COMPLETE", f"{name} metadata readback is complete",
                       document["metadata_status"])
        self.check(self.doc(self.doc_ids["Index.md"])["properties"].get("tags") == ["知识管理", "数学"],
                   "Chinese frontmatter tags read back as properties")
        task_doc = self.doc(self.doc_ids["研究/任务.md"])
        self.check(task_doc["properties"].get("done") is False and task_doc["properties"].get("due") == "2026-12-25",
                   "typed properties (checkbox/date) read back with their values", task_doc["properties"])
        math_import_blocks = self.doc(self.doc_ids["研究/中文数学.md"])["blocks"]
        block_ids = [block["block_id"] for block in math_import_blocks]
        self.check(any(block_id.startswith("vault-block-") for block_id in block_ids),
                   "named block ^def-001 is projected with a stable block id", block_ids)
        self.check(any(block["block_id"].startswith("vault-block-")
                       and block.get("node_json", {}).get("attrs", {}).get("obsidian_block_suffix") == " ^def-001"
                       and block.get("text_projection") == "被引用的定义块。"
                       for block in math_import_blocks),
                   "named block keeps its Obsidian suffix attribute and text",
                   [{"id": block["block_id"], "attrs": block.get("node_json", {}).get("attrs", {}),
                     "text": block.get("text_projection")} for block in math_import_blocks])
        formula = "\\int_0^1 x^2 \\, dx = \\frac{1}{3}"
        self.check(formula in self.doc_markdown(self.doc(self.doc_ids["Index.md"])),
                   "display LaTeX formula survives import byte-for-byte")
        self.check("$E = mc^2$" in self.doc_markdown(self.doc(self.doc_ids["Index.md"])),
                   "inline LaTeX formula survives import")
        self.check(self.doc_markdown(self.doc(self.doc_ids["研究/重复.md"])) ==
                   self.doc_markdown(self.doc(self.doc_ids["研究/副本.md"])),
                   "duplicate-byte notes remain two separate documents with equal Markdown")
        self.check(self.doc_ids["研究/重复.md"] != self.doc_ids["研究/副本.md"],
                   "duplicate content does not collapse two Vault paths into one document")
        attachment = self.read("附件/图1.png")
        self.check(attachment == make_png1(), "fixture PNG is the intended synthetic image")
        self.check(not any(name.startswith("附件/") for name in self.doc_ids),
                   "attachments are stored as sources, not note documents")

        # First sync with the import receipt, then an immediate repeat.
        first, _ = self.cli(["sync", str(self.vault), "--receipt", str(self.workdir / "import-receipt.json")],
                            label="first sync")
        self.receipts["first_sync"] = first
        self.check(first["actions"] == [] and first["unchanged"] == 9,
                   "first sync converges all 9 members without writes",
                   {"actions": first["actions"], "unchanged": first["unchanged"]})
        self.check(not first["conflicts"] and not first["retry"] and not first["issues"],
                   "first sync reports no conflict, retry or issue",
                   {"conflicts": first["conflicts"], "retry": first["retry"], "issues": first["issues"]})
        cursor = self.cursor()
        self.check(len(cursor["files"]) == 9 and cursor["schema"] == "archeaxis.vault-sync/v1",
                   "sync cursor records the nine connected members", len(cursor["files"]))
        self.check(cursor["files"]["附件/图1.png"]["doc"] is None,
                   "cursor keeps the attachment as a source-only member")
        self.check(cursor["files"]["研究/中文数学.md"]["version"] == 2,
                   "cursor records the post-relation document version",
                   cursor["files"]["研究/中文数学.md"]["version"])

        second, _ = self.cli(["sync", str(self.vault)], label="idempotent sync 1")
        self.check(second["actions"] == [] and second["unchanged"] == 9,
                   "second sync is idempotent (no actions, 9 unchanged)",
                   {"actions": second["actions"], "unchanged": second["unchanged"]})
        self.check(self.cursor() == cursor, "idempotent second sync leaves the cursor unchanged")

        self.readings["import"] = {
            "members": receipt["members"], "documents": len(receipt["documents"]),
            "excluded": receipt["excluded"], "link_omissions": receipt["link_omissions"],
            "initial_versions": self.initial_versions,
            "index_link_status": [{k: row.get(k) for k in ("target", "status", "reason")} for row in index_links],
        }

    def phase_external_round(self) -> None:
        # 1. External edit to the Chinese math note (block ^def-001 must survive).
        math_text = (
            "---\n"
            "title: 中文数学笔记（外部修订）\n"
            "tags: [数学, 公式]\n"
            "---\n"
            "\n"
            "# 中文数学笔记\n"
            "\n"
            "勾股定理（外部修订）：$a^2 + b^2 = c^2$。\n"
            "\n"
            "新增行内公式 $\\sin^2\\theta + \\cos^2\\theta = 1$。\n"
            "\n"
            "$$\n"
            "\\frac{a}{b} = \\frac{\\sin A}{\\sin B}\n"
            "$$\n"
            "\n"
            "被引用的定义块。 ^def-001\n"
            "\n"
            "返回 [[Index]]。\n"
        )
        math_raw = self.write("研究/中文数学.md", math_text)
        # 2. External edit to Index.md: the moved note is re-linked, a new note and
        #    the same-named B note are linked; the missing target stays reported.
        index_text = (
            "---\n"
            "title: 星环索引\n"
            "tags: [知识管理, 数学]\n"
            "---\n"
            "\n"
            "# 星环索引\n"
            "\n"
            "这是 Obsidian 与 AAOS 的互通样本，包含中文、公式与双链。\n"
            "\n"
            "行内公式 $E = mc^2$ 与块级公式：\n"
            "\n"
            "$$\n"
            "\\int_0^1 x^2 \\, dx = \\frac{1}{3}\n"
            "$$\n"
            "\n"
            "引用 [[研究/中文数学]] 与 [[资料/参考新版|参考资料别名]]、[[研究/新笔记]]、[[B/同名]]，以及不存在的 [[待补条目]]。\n"
            "\n"
            "索引说明块。 ^index-block\n"
            "\n"
            "尾注段落（外部修订）：双向链接与增量同步的真实样本。\n"
        )
        index_raw = self.write("Index.md", index_text)
        # 3. New external note with wikilinks, a named block, and a missing target.
        new_note_text = (
            "---\n"
            "tags: [新增]\n"
            "---\n"
            "\n"
            "# 新笔记\n"
            "\n"
            "外部新增的笔记，指向 [[中文数学]]、[[B/同名]] 与 [[待补条目]]。\n"
            "\n"
            "新块定义。 ^new-block\n"
            "\n"
            "返回 [[Index]]。\n"
        )
        self.write("研究/新笔记.md", new_note_text)
        # 4. New PNG attachment (relative path).
        self.write_bytes("附件/图2.png", self.extra_png)
        # 5. Rename a note by moving its path (content unchanged).
        old_path = self.vault / "资料" / "参考资料.md"
        new_path = self.vault / "资料" / "参考新版.md"
        old_path.rename(new_path)
        # 6. Delete one of two same-named notes; the document must be retained.
        (self.vault / "A" / "同名.md").unlink()

        deleted_doc = self.doc_ids["A/同名.md"]
        result, _ = self.cli(["sync", str(self.vault)], label="external round")
        self.receipts["external_round"] = result
        self.check(result["conflicts"] == {} and result["retry"] == [] and result["issues"] == {},
                   "external round has no conflict, retry or issue",
                   {"conflicts": result["conflicts"], "retry": result["retry"], "issues": result["issues"]})
        actions = self.actions_by_path(result)
        self.check(actions.get("研究/中文数学.md", {}).get("action") == "pulled",
                   "external edit pulls into the same math document", actions.get("研究/中文数学.md"))
        self.check(actions.get("Index.md", {}).get("action") == "pulled",
                   "external Index edit pulls into the same Index document", actions.get("Index.md"))
        self.check(actions.get("研究/新笔记.md", {}).get("action") == "added_from_vault",
                   "new external note is added as a document", actions.get("研究/新笔记.md"))
        self.check(actions.get("附件/图2.png", {}).get("action") == "added_from_vault",
                   "new external attachment is added as a source-only member", actions.get("附件/图2.png"))
        self.check(actions.get("资料/参考新版.md", {}).get("action") == "renamed"
                   and actions["资料/参考新版.md"].get("from") == "资料/参考资料.md",
                   "content-preserving rename is bound as a rename", actions.get("资料/参考新版.md"))
        self.check(actions.get("A/同名.md", {}).get("action") == "removed_from_vault"
                   and actions["A/同名.md"].get("retained_document") == deleted_doc,
                   "deleted same-named note is detached and its document retained", actions.get("A/同名.md"))
        self.check("研究/重复.md" not in actions and "研究/副本.md" not in actions,
                   "duplicate-byte notes are untouched by the unrelated rename/delete")

        # Core state after the external round.
        math_id = self.doc_ids["研究/中文数学.md"]
        index_id = self.doc_ids["Index.md"]
        math_doc = self.doc(math_id)
        self.check(math_doc["version"] == self.initial_versions["研究/中文数学.md"] + 1,
                   "math document version advances by one", math_doc["version"])
        self.check(self.doc_markdown(math_doc) == math_text, "Core now stores the external math Markdown")
        self.check(self.doc_version_markdown(math_id, 1) == self.initial_markdown["研究/中文数学.md"],
                   "math document version 1 still returns the original imported Markdown")
        self.check(self.doc_version_markdown(math_id, 2) == self.initial_markdown["研究/中文数学.md"],
                   "math document version 2 (post-relation) keeps the original Markdown")
        math_blocks = [block["block_id"] for block in math_doc["blocks"]]
        self.check(any(block_id.startswith("vault-block-") for block_id in math_blocks),
                   "external edit preserves the named ^def-001 block identity", math_blocks)
        self.check(any(block["block_id"].startswith("vault-block-")
                       and block.get("node_json", {}).get("attrs", {}).get("obsidian_block_suffix") == " ^def-001"
                       and block.get("text_projection") == "被引用的定义块。"
                       for block in math_doc["blocks"]),
                   "named block keeps its Obsidian suffix attribute after the external edit",
                   [{"id": block["block_id"], "attrs": block.get("node_json", {}).get("attrs", {}),
                     "text": block.get("text_projection")} for block in math_doc["blocks"]])
        index_doc = self.doc(index_id)
        self.check(index_doc["version"] == self.initial_versions["Index.md"] + 1,
                   "Index document version advances by one", index_doc["version"])
        self.check(self.doc_markdown(index_doc) == index_text, "Core now stores the external Index Markdown")
        self.check(self.doc_version_markdown(index_id, 1) == self.initial_markdown["Index.md"],
                   "Index version 1 still returns the original imported Markdown")
        self.check(self.doc_markdown(self.doc(deleted_doc)) == self.initial_markdown["A/同名.md"],
                   "deleted note document stays readable with its original Markdown")
        renamed_id = self.doc_ids["资料/参考资料.md"]
        renamed_doc = self.doc(renamed_id)
        self.check(renamed_doc["version"] == self.initial_versions["资料/参考资料.md"],
                   "rename keeps the original document and its version", renamed_doc["version"])
        self.check(self.doc_markdown(renamed_doc) ==
                   (FIXTURE / "资料" / "参考资料.md").read_text(encoding="utf-8"),
                   "renamed document keeps the reference Markdown")

        # Links projected on the pulled Index note.
        index_actions = actions["Index.md"]
        projection = index_actions.get("link_projection", {})
        self.readings["index_link_projection_after_external_round"] = projection
        statuses = {row.get("target"): (row.get("status"), row.get("reason")) for row in projection.get("links", [])}
        self.check(statuses.get("研究/中文数学", (None,))[0] == "resolved_reference",
                   "Index -> math wikilink stays resolved after the external edit", statuses)
        self.check(statuses.get("资料/参考新版", (None,))[0] == "resolved_reference",
                   "Index -> renamed reference resolves through the move witness", statuses)
        self.check(statuses.get("研究/新笔记", (None,))[0] == "resolved_reference",
                   "Index -> newly added late note resolves in the same sync", statuses)
        self.check(statuses.get("B/同名", (None,))[0] == "resolved_reference",
                   "Index -> B/同名 resolves the same-named note by path", statuses)
        self.check(statuses.get("待补条目", (None,))[1] == "missing_target",
                   "Index -> missing target stays reported as missing", statuses)
        self.check("only_same_batch_connected_wikilinks_and_verified_named_blocks_or_plain_atx_heading_sections"
                   in (projection.get("loss") or []),
                   "Core returns an explicit loss list for the Vault link projection", projection.get("loss"))

        # New note projection: the same sync must index its own links.
        new_id = actions["研究/新笔记.md"]["document_id"]
        self.doc_ids["研究/新笔记.md"] = new_id
        new_doc = self.doc(new_id)
        self.check(new_doc["version"] >= 1, "new external note got a document", new_doc["version"])
        new_relations = self.relations(new_id)
        self.readings["new_note_relations_after_external_round"] = {
            "center_version": new_relations.get("center", {}).get("version"),
            "edges": [
                {"direction": edge.get("direction"), "origin": edge.get("origin"),
                 "target": (edge.get("relation") or {}).get("target", {}).get("document_id"),
                 "label": (edge.get("relation") or {}).get("label")}
                for edge in new_relations.get("edges", [])
            ],
        }
        self.readings["new_note_attrs"] = sorted(new_doc["editor_json"].get("attrs", {}).keys())
        new_edges = [edge for edge in new_relations.get("edges", []) if edge.get("direction") == "outgoing"]
        targets = {(edge.get("relation") or {}).get("target", {}).get("document_id") for edge in new_edges}
        self.check(self.doc_ids["研究/中文数学.md"] in targets or self.doc_ids["Index.md"] in targets,
                   "new late note's wikilinks are projected to real Core relations in the same sync",
                   self.readings["new_note_relations_after_external_round"])

        # Attachment and cursor state.
        cursor = self.cursor()
        files = cursor["files"]
        self.check(files["附件/图2.png"]["doc"] is None and files["附件/图2.png"]["common"] == sha256_of(self.extra_png),
                   "new attachment is retained as an immutable source in the cursor")
        self.check(self.source_original(files["附件/图2.png"]["blob"]["source_id"],
                                        files["附件/图2.png"]["blob"]["sha256"]) == self.extra_png,
                   "attachment source readback returns the exact PNG bytes")
        self.check(files["A/同名.md"].get("detached") is True, "deleted note is marked detached in the cursor")
        self.check(files["资料/参考新版.md"]["doc"] == renamed_id,
                   "renamed path keeps the original document binding in the cursor")
        self.check(files["资料/参考新版.md"].get("move_proof", {}).get("current_path") == "资料/参考新版.md",
                   "cursor keeps the verified move witness for the renamed note",
                   files["资料/参考新版.md"].get("move_proof"))
        self.check(files["Index.md"]["version"] == index_doc["version"]
                   and files["Index.md"]["common"] == sha256_of(index_raw),
                   "Index cursor points at the new common bytes and document version",
                   {"version": files["Index.md"]["version"], "common": files["Index.md"]["common"]})
        self.check(files["研究/中文数学.md"]["common"] == sha256_of(math_raw),
                   "math cursor common bytes equal the external file bytes")
        self.check(files["研究/新笔记.md"].get("late_note_indexed") is True,
                   "new note is marked as a verified late note in the cursor",
                   files["研究/新笔记.md"].get("late_note_indexed"))
        cached_missing = {
            name: [link["target"] for link in files[name].get("unresolved_wikilinks", {}).get("links", [])]
            for name in ("研究/中文数学.md", "Index.md", "研究/新笔记.md")
        }
        self.readings["cached_missing_wikilinks_after_external_round"] = cached_missing
        self.check(cached_missing["研究/中文数学.md"] == [],
                   "no unresolved wikilinks are cached for the math note", cached_missing)
        self.check(cached_missing["Index.md"] == ["待补条目"],
                   "Index caches only the genuinely missing target", cached_missing)
        self.check(cached_missing["研究/新笔记.md"] == ["待补条目"],
                   "new note caches only its genuinely missing target", cached_missing)

        # Disk bytes of the Vault are untouched by the pull.
        self.check(sha256_of(self.read("研究/中文数学.md")) == sha256_of(math_raw),
                   "external math file bytes remain intact after the pull")
        self.check(sha256_of(self.read("Index.md")) == sha256_of(index_raw),
                   "external Index file bytes remain intact after the pull")

        # Idempotent repeat after the external round.
        repeat, _ = self.cli(["sync", str(self.vault)], label="idempotent sync 2")
        self.check(len(self.snapshot()) == 10, "connected Vault now has ten files after the external round",
                   sorted(self.snapshot()))
        self.check(repeat["actions"] == [] and repeat["unchanged"] == 11,
                   "sync immediately after the external round is idempotent (10 files + 1 detached no-op)",
                   {"actions": repeat["actions"], "unchanged": repeat["unchanged"]})
        self.check(repeat["conflicts"] == {} and repeat["retry"] == [] and repeat["issues"] == {},
                   "idempotent repeat has no conflict, retry or issue")

        self.readings["external_round"] = {
            "actions": [
                {"path": row.get("path"), "action": row.get("action"), "from": row.get("from"),
                 "version": row.get("version"), "document_id": row.get("document_id")}
                for row in result["actions"]
            ],
            "unchanged": result["unchanged"],
            "cursor_files": len(files),
            "index_version": index_doc["version"], "math_version": math_doc["version"],
            "new_note_version": new_doc["version"],
            "renamed_document": renamed_id,
        }

    def phase_aaos_round(self) -> None:
        from scripts.ingest import obsidian_vault as vault

        # AAOS-side edit of an existing note through the real draft API.
        task_id = self.doc_ids["研究/任务.md"]
        task_doc = self.doc(task_id)
        editor = deepcopy(task_doc["editor_json"])
        last = editor["content"][-1]
        self.check(last["type"] == "paragraph", "task note ends with a paragraph block",
                   [block["type"] for block in editor["content"]])
        last["content"][-1]["text"] = last["content"][-1]["text"] + "\n\nAAOS 追加段落，含公式 $\\alpha^2 + \\beta^2 = 1$。\n"
        status, saved = self.call("PUT", f"/api/v1/documents/{task_id}/draft",
                                  {"expected_version": task_doc["version"], "editor_json": editor},
                                  expect=200)
        self.check(saved["version"] == task_doc["version"] + 1, "AAOS draft edit advances the task document",
                   saved["version"])
        task_markdown = vault._markdown(saved["editor_json"])
        self.check("AAOS 追加段落" in task_markdown and "$\\alpha^2 + \\beta^2 = 1$" in task_markdown,
                   "AAOS draft edit stores the appended paragraph and formula")
        self.check("---\ntitle: 任务\ndone: false\ndue: 2026-12-25\n---" in task_markdown,
                   "AAOS draft edit keeps the Obsidian frontmatter bytes")
        self.check(saved["editor_json"]["attrs"].get("obsidian_path") == "研究/任务.md",
                   "AAOS draft edit keeps the Vault connection attributes")

        # An AAOS-created document to be pushed to a new Vault path.
        new_text = (
            "# AAOS 新文档\n"
            "\n"
            "从 AAOS 推到 Vault 的样本，含 [[Index]] 与 [[研究/中文数学]]。\n"
            "\n"
            "公式 $e^{i\\pi} + 1 = 0$ 保持不变。\n"
        )
        aaos_editor = {
            "type": "doc",
            "attrs": {},
            "content": [{"type": "paragraph", "content": [{"type": "text", "text": new_text}]}],
        }
        status, created = self.call("POST", "/api/v1/documents",
                                    {"create_request_id": "b05-aaos-new-20261225",
                                     "title": "AAOS 新文档", "editor_json": aaos_editor},
                                    expect=201)
        aaos_new_id = created["document_id"]
        self.check(created["version"] == 1 and vault._markdown(created["editor_json"]) == new_text,
                   "AAOS-created document stores its Markdown verbatim", created["version"])

        result, _ = self.cli(["sync", str(self.vault), "--add-document", "AAOS新文档.md", aaos_new_id],
                             label="AAOS round")
        self.receipts["aaos_round"] = result
        self.check(result["conflicts"] == {} and result["retry"] == [] and result["issues"] == {},
                   "AAOS round has no conflict, retry or issue",
                   {"conflicts": result["conflicts"], "retry": result["retry"], "issues": result["issues"]})
        actions = self.actions_by_path(result)
        self.check(actions.get("研究/任务.md", {}).get("action") == "pushed",
                   "AAOS edit is pushed to the connected Vault file", actions.get("研究/任务.md"))
        self.check(actions.get("AAOS新文档.md", {}).get("action") == "pushed",
                   "AAOS-created document is pushed to its new Vault path", actions.get("AAOS新文档.md"))
        self.check(sha256_of(self.read("研究/任务.md")) == sha256_of(task_markdown.encode("utf-8")),
                   "pushed task file bytes equal the AAOS document Markdown")
        self.check(self.read("AAOS新文档.md").decode("utf-8") == new_text,
                   "pushed AAOS document file equals the AAOS Markdown")
        self.check(self.doc(task_id)["version"] == saved["version"],
                   "push does not create another Core version for the AAOS-edited note")
        self.check(self.doc_version_markdown(task_id, task_doc["version"]) == self.initial_markdown["研究/任务.md"],
                   "task document version 1 remains readable with the original Markdown")
        cursor = self.cursor()
        files = cursor["files"]
        self.check(files["研究/任务.md"]["version"] == saved["version"]
                   and files["研究/任务.md"]["common"] == sha256_of(task_markdown.encode("utf-8")),
                   "cursor advances the task note to the AAOS version and Markdown bytes")
        self.check(files["AAOS新文档.md"]["doc"] == aaos_new_id
                   and files["AAOS新文档.md"]["common"] == sha256_of(new_text.encode("utf-8")),
                   "cursor binds the new Vault path to the AAOS-created document")
        self.doc_ids["AAOS新文档.md"] = aaos_new_id

        repeat, _ = self.cli(["sync", str(self.vault)], label="idempotent sync 3")
        self.check(len(self.snapshot()) == 11, "connected Vault now has eleven files after adding the AAOS note",
                   sorted(self.snapshot()))
        self.check(repeat["actions"] == [] and repeat["unchanged"] == 12,
                   "sync after the AAOS round is idempotent (11 files + 1 detached no-op)",
                   {"actions": repeat["actions"], "unchanged": repeat["unchanged"]})
        self.check(repeat["conflicts"] == {} and repeat["retry"] == [] and repeat["issues"] == {},
                   "idempotent repeat after AAOS round has no conflict, retry or issue")

        aaos_relations = self.relations(aaos_new_id)
        self.readings["aaos_created_document_relations"] = {
            "center_version": aaos_relations.get("center", {}).get("version"),
            "edge_count": len(aaos_relations.get("edges", [])),
            "origins": sorted({edge.get("origin") for edge in aaos_relations.get("edges", [])}),
        }
        if not aaos_relations.get("edges"):
            self.losses.append(
                "AAOS-created notes attached with --add-document keep [[wikilinks]] as literal Markdown; "
                "no Core document relation is derived for them until they pass through a Vault import/pull projection."
            )

        self.readings["aaos_round"] = {
            "actions": [{"path": row.get("path"), "action": row.get("action"), "version": row.get("version")}
                        for row in result["actions"]],
            "unchanged": result["unchanged"],
            "task_version": saved["version"], "aaos_new_document": aaos_new_id,
            "task_pushed_sha256": sha256_of(self.read("研究/任务.md")),
            "aaos_new_pushed_sha256": sha256_of(self.read("AAOS新文档.md")),
        }

    def phase_conflicts(self) -> None:
        from scripts.ingest import obsidian_vault as vault

        # Conflict 1: both sides edit the same note; resolve with the Vault bytes.
        b_id = self.doc_ids["B/同名.md"]
        before_b = self.doc(b_id)
        b_external = "# 同名（B）\n\n同名文件 B 的内容，与 A 不同。\n\n外部在冲突轮追加的内容。\n"
        self.write("B/同名.md", b_external)
        editor = deepcopy(before_b["editor_json"])
        last = editor["content"][-1]
        last["content"][-1]["text"] = last["content"][-1]["text"] + "\nAAOS 在冲突轮追加的内容。\n"
        status, b_aaos = self.call("PUT", f"/api/v1/documents/{b_id}/draft",
                                   {"expected_version": before_b["version"], "editor_json": editor}, expect=200)
        b_aaos_markdown = vault._markdown(b_aaos["editor_json"])
        self.check(b_aaos_markdown ==
                   "# 同名（B）\n\n同名文件 B 的内容，与 A 不同。\n\nAAOS 在冲突轮追加的内容。\n",
                   "AAOS conflict-side Markdown is the expected text", b_aaos_markdown)

        first, _ = self.cli(["sync", str(self.vault)], expected=2, label="conflict scan 1")
        self.receipts["conflict_scan_1"] = first
        self.check(set(first["conflicts"]) == {"B/同名.md"},
                   "a two-sided edit on B/同名.md is reported as a conflict",
                   list(first["conflicts"]))
        conflict = first["conflicts"]["B/同名.md"]
        conflict_id = conflict["conflict_id"]
        self.check(conflict["common_sha256"] == sha256_of(self.initial_markdown["B/同名.md"].encode("utf-8")),
                   "conflict records the last common bytes", conflict["common_sha256"])
        self.check(conflict["vault_sha256"] == sha256_of(b_external.encode("utf-8")),
                   "conflict records the external Vault bytes", conflict["vault_sha256"])
        self.check(conflict["aaos_sha256"] == sha256_of(b_aaos_markdown.encode("utf-8")),
                   "conflict records the AAOS Markdown bytes", conflict["aaos_sha256"])
        self.check(conflict["document_id"] == b_id and conflict["version"] == b_aaos["version"],
                   "conflict is bound to the current document version")
        self.check(not any(row.get("path") == "B/同名.md" for row in first["actions"]),
                   "conflict scan performs no action for the conflicting note", first["actions"])
        self.check(self.read("B/同名.md").decode("utf-8") == b_external,
                   "conflict scan does not overwrite the external file")
        self.check(self.doc_markdown(self.doc(b_id)) == b_aaos_markdown,
                   "conflict scan does not overwrite the AAOS document")
        self.check(conflict.get("vault_source", {}).get("sha256") == conflict["vault_sha256"],
                   "conflict keeps the losing external bytes as a source", conflict.get("vault_source"))

        # Repeat without resolving: same conflict id and still no overwrite.
        second, _ = self.cli(["sync", str(self.vault)], expected=2, label="conflict scan 2")
        self.check(set(second["conflicts"]) == {"B/同名.md"}
                   and second["conflicts"]["B/同名.md"]["conflict_id"] == conflict_id,
                   "repeated scan reports the same stable conflict id",
                   second["conflicts"].get("B/同名.md", {}).get("conflict_id"))
        self.check(not any(row.get("path") == "B/同名.md" for row in second["actions"]),
                   "repeated conflict scan still performs no write for the note")
        self.check(self.doc(b_id)["version"] == b_aaos["version"]
                   and self.read("B/同名.md").decode("utf-8") == b_external,
                   "repeated conflict scan leaves both sides untouched")

        resolved, _ = self.cli(["sync", str(self.vault), "--resolve", "B/同名.md", "vault", conflict_id],
                               label="resolve B with vault")
        self.receipts["resolve_vault"] = resolved
        resolved_actions = self.actions_by_path(resolved)
        self.check(resolved["conflicts"] == {} and resolved["retry"] == [] and resolved["issues"] == {},
                   "vault-side resolution clears the conflict", resolved["conflicts"])
        self.check(resolved_actions.get("B/同名.md", {}).get("action") == "pulled",
                   "vault-side resolution applies a pull to the same document",
                   resolved_actions.get("B/同名.md"))
        b_after = self.doc(b_id)
        self.check(self.doc_markdown(b_after) == b_external,
                   "vault-side resolution writes the external Markdown into Core")
        self.check(b_after["version"] == b_aaos["version"] + 1,
                   "vault-side resolution advances the document version by one", b_after["version"])
        self.check(self.doc_version_markdown(b_id, b_aaos["version"]) == b_aaos_markdown,
                   "the losing AAOS version stays readable in version history")
        self.check(self.doc_version_markdown(b_id, 1) == self.initial_markdown["B/同名.md"],
                   "B version 1 stays readable with the original Markdown")
        self.check(self.cursor()["conflicts"] == {}, "cursor clears the resolved conflict")
        self.check(sha256_of(self.read("B/同名.md")) == sha256_of(b_external.encode("utf-8")),
                   "vault-side resolution keeps the external file bytes")
        settle, _ = self.cli(["sync", str(self.vault)], label="post resolve vault scan")
        self.check(settle["actions"] == [] and settle["conflicts"] == {},
                   "sync after vault-side resolution converges without actions",
                   {"actions": settle["actions"], "conflicts": settle["conflicts"]})

        # Conflict 2: both sides edit the duplicate-content note; resolve with AAOS.
        copy_id = self.doc_ids["研究/副本.md"]
        before_copy = self.doc(copy_id)
        copy_external = "# 重复内容\n\n两份文件字节完全相同，用于验证稳定映射。\n\n外部在冲突轮改写副本。\n"
        self.write("研究/副本.md", copy_external)
        editor = deepcopy(before_copy["editor_json"])
        last = editor["content"][-1]
        last["content"][-1]["text"] = last["content"][-1]["text"] + "\nAAOS 在冲突轮改写副本。\n"
        status, copy_aaos = self.call("PUT", f"/api/v1/documents/{copy_id}/draft",
                                      {"expected_version": before_copy["version"], "editor_json": editor}, expect=200)
        copy_aaos_markdown = vault._markdown(copy_aaos["editor_json"])

        scan, _ = self.cli(["sync", str(self.vault)], expected=2, label="conflict scan copy")
        self.check(set(scan["conflicts"]) == {"研究/副本.md"},
                   "a second two-sided edit is reported as a conflict", list(scan["conflicts"]))
        copy_conflict = scan["conflicts"]["研究/副本.md"]
        self.check(not any(row.get("path") == "研究/副本.md" for row in scan["actions"]),
                   "second conflict scan performs no action for the conflicting note")
        self.check(self.read("研究/副本.md").decode("utf-8") == copy_external
                   and self.doc_markdown(self.doc(copy_id)) == copy_aaos_markdown,
                   "second conflict leaves both sides untouched")

        resolved_aaos, _ = self.cli(
            ["sync", str(self.vault), "--resolve", "研究/副本.md", "aaos", copy_conflict["conflict_id"]],
            label="resolve copy with aaos")
        self.receipts["resolve_aaos"] = resolved_aaos
        aaos_actions = self.actions_by_path(resolved_aaos)
        self.check(resolved_aaos["conflicts"] == {} and resolved_aaos["retry"] == [] and resolved_aaos["issues"] == {},
                   "AAOS-side resolution clears the conflict", resolved_aaos["conflicts"])
        self.check(aaos_actions.get("研究/副本.md", {}).get("action") == "pushed",
                   "AAOS-side resolution pushes the AAOS Markdown to the Vault file",
                   aaos_actions.get("研究/副本.md"))
        self.check(self.read("研究/副本.md").decode("utf-8") == copy_aaos_markdown,
                   "AAOS-side resolution writes exactly the AAOS Markdown into the external file")
        self.check(self.doc(copy_id)["version"] == copy_aaos["version"] and
                   self.doc_markdown(self.doc(copy_id)) == copy_aaos_markdown,
                   "AAOS-side resolution keeps the AAOS document version and content")
        self.check(self.doc_version_markdown(copy_id, before_copy["version"]) ==
                   self.initial_markdown["研究/副本.md"],
                   "copy version 1 stays readable with the original Markdown")
        self.check(self.doc_markdown(self.doc(self.doc_ids["研究/重复.md"])) ==
                   self.initial_markdown["研究/重复.md"],
                   "the duplicate-byte sibling stays independent after the resolved copy conflict")
        losing_source = copy_conflict.get("vault_source") or {}
        self.check(losing_source.get("sha256") == copy_conflict["vault_sha256"],
                   "AAOS-side resolution keeps the losing external bytes as a source")
        self.check(self.source_original(losing_source["source_id"], losing_source["sha256"]) ==
                   copy_external.encode("utf-8"),
                   "losing external bytes are retrievable from immutable source storage")
        settle2, _ = self.cli(["sync", str(self.vault)], label="post resolve aaos scan")
        self.check(settle2["actions"] == [] and settle2["conflicts"] == {} and settle2["unchanged"] == 12,
                   "sync after AAOS-side resolution converges without actions",
                   {"actions": settle2["actions"], "conflicts": settle2["conflicts"],
                    "unchanged": settle2["unchanged"]})

        self.readings["conflicts"] = {
            "vault_choice": {
                "path": "B/同名.md", "conflict_id": conflict_id,
                "common": conflict["common_sha256"], "vault": conflict["vault_sha256"],
                "aaos": conflict["aaos_sha256"], "vault_source": conflict.get("vault_source"),
                "resolved_version": b_after["version"], "losing_version_readable": b_aaos["version"],
            },
            "aaos_choice": {
                "path": "研究/副本.md", "conflict_id": copy_conflict["conflict_id"],
                "common": copy_conflict["common_sha256"], "vault": copy_conflict["vault_sha256"],
                "aaos": copy_conflict["aaos_sha256"], "vault_source": copy_conflict.get("vault_source"),
                "vault_file_sha256": sha256_of(self.read("研究/副本.md")),
            },
        }

    def phase_negative(self) -> None:
        # 1. Resolving a path that was never a reported conflict.
        _, proc = self.cli(["sync", str(self.vault), "--resolve", "不存在.md", "vault", "0" * 64],
                           expected=1, label="reject unknown conflict resolution")
        self.check("only a previously reported conflict can be resolved" in proc.stderr,
                   "unknown conflict resolution is refused with the documented reason", proc.stderr[-300:])
        before = self.snapshot()
        # 2. A path traversal add-document request is refused before creating any file.
        bad, proc = self.cli(["sync", str(self.vault), "--add-document", "../逃逸.md",
                              self.doc_ids["Index.md"]], expected=1, label="reject traversal add-document")
        self.check("invalid Vault file path" in proc.stderr,
                   "add-document refuses a path traversal", proc.stderr[-300:])
        self.check(not (self.workdir / "逃逸.md").exists() and self.snapshot() == before,
                   "refused add-document writes nothing inside or outside the Vault")
        # 3. --add-document cannot hijack an already connected path.
        hijack, proc = self.cli(["sync", str(self.vault), "--add-document", "Index.md",
                                 self.doc_ids["研究/任务.md"]], expected=1, label="reject occupied path")
        self.check("choose an unused Markdown path and document" in proc.stderr,
                   "add-document refuses an occupied path or already attached document", proc.stderr[-300:])
        self.check(self.snapshot() == before, "refused occupied-path add-document changes no file")
        # 4. A malformed Obsidian property type registry is refused (and recovered).
        types_path = self.vault / ".obsidian" / "types.json"
        original_types = types_path.read_bytes()
        try:
            types_path.write_text("{not valid json", encoding="utf-8")
            _, proc = self.cli(["sync", str(self.vault)], expected=1, label="reject malformed property registry")
            self.check("Obsidian property type registry is not valid JSON" in proc.stderr,
                       "malformed Obsidian property type registry is refused", proc.stderr[-300:])
            self.check(self.snapshot() == before, "refused malformed registry changes no Vault note")
        finally:
            types_path.write_bytes(original_types)
        recovered, _ = self.cli(["sync", str(self.vault)], label="sync after registry recovery")
        self.check(recovered["actions"] == [] and recovered["unchanged"] == 12
                   and recovered["conflicts"] == {} and recovered["retry"] == [] and recovered["issues"] == {},
                   "sync converges again after the property registry is restored",
                   {"actions": recovered["actions"], "unchanged": recovered["unchanged"]})
        # 5. Core refuses a stale draft write instead of silently overwriting.
        task_id = self.doc_ids["研究/任务.md"]
        current = self.doc(task_id)
        stale_editor = deepcopy(current["editor_json"])
        stale_editor["content"][-1]["content"][-1]["text"] = stale_editor["content"][-1]["content"][-1]["text"] + "\n不应写入的过期编辑。\n"
        status, refusal = self.call("PUT", f"/api/v1/documents/{task_id}/draft",
                                    {"expected_version": current["version"] - 1, "editor_json": stale_editor})
        self.check(status == 409, "Core refuses a stale draft write with 409", {"status": status, "body": refusal})
        after = self.doc(task_id)
        self.check(after["version"] == current["version"] and self.doc_markdown(after) == self.doc_markdown(current),
                   "stale draft write leaves the current task document unchanged")

        self.readings["negative"] = {
            "unknown_resolution_exit": 1,
            "path_traversal_exit": 1,
            "occupied_path_exit": 1,
            "malformed_property_registry_exit": 1,
            "stale_draft_status": status,
            "recovered_unchanged": recovered["unchanged"],
        }

    def phase_export_and_fresh_import(self) -> None:
        exported_dir = self.workdir / "exported-vault"
        export_receipt_path = self.workdir / "export-receipt.json"
        exported, _ = self.cli(
            ["export", "--receipt", str(self.vault / ".aaos-sync" / "cursor.json"),
             "--output", str(exported_dir), "--save-receipt", str(export_receipt_path)],
            label="export synced vault")
        self.receipts["export"] = exported
        self.check(exported.get("schema") == "archeaxis.vault-sync-export/v1",
                   "cursor export uses the synced export schema", exported.get("schema"))
        exported_paths = sorted(row["path"] for row in exported["files"])
        self.check(exported_paths == sorted(FINAL_FILES),
                   "export contains exactly the eleven surviving Vault files",
                   {"exported": exported_paths, "expected": sorted(FINAL_FILES)})
        self.check("A/同名.md" not in exported_paths,
                   "detached note is not written into the rebuilt Vault")
        current = self.snapshot()
        self.check(set(current) == set(FINAL_FILES), "connected Vault has the eleven expected files",
                   sorted(current))
        for row in exported["files"]:
            name = row["path"]
            data = exported_dir.joinpath(*name.split("/")).read_bytes()
            self.check(sha256_of(data) == row["sha256"] == current[name],
                       f"exported {name} matches the connected Vault bytes",
                       {"export": row["sha256"], "vault": current[name]})
        types_file = exported_dir / ".obsidian" / "types.json"
        self.check(types_file.is_file(), "export rebuilds the Obsidian property type registry")
        exported_types = json.loads(types_file.read_text(encoding="utf-8"))["types"]
        self.check(all(exported_types.get(k) == v for k, v in
                       {"title": "text", "done": "checkbox", "due": "date"}.items()),
                   "exported property types keep the declared kinds", exported_types)
        self.check(exported.get("conflicts") == {},
                   "export receipt records no unresolved conflict", exported.get("conflicts"))
        self.readings["export"] = {
            "schema": exported["schema"], "files": len(exported["files"]),
            "native_property_types": exported.get("native_property_types"),
            "workspace_id": exported["workspace_id"], "restore_epoch": exported["restore_epoch"],
        }

        # Re-import the rebuilt Vault into a fresh Core workspace: AAOS -> folder -> AAOS.
        self.stop_core()
        fresh_db = self.workdir / "fresh-core.sqlite"
        self.launch_core(fresh_db)
        status, version = self.call("GET", "/api/v1/system/version")
        self.check(status == 200 and version["workspace_db"].endswith("fresh-core.sqlite"),
                   "fresh Core workspace is a different database", version.get("workspace_db", "")[-80:])
        fresh_receipt, _ = self.cli(
            ["import", str(exported_dir), "--receipt", str(self.workdir / "fresh-import-receipt.json")],
            label="fresh import of exported vault")
        self.receipts["fresh_import"] = fresh_receipt
        self.check(fresh_receipt["schema"] == "archeaxis.vault-exchange/v1",
                   "fresh import produces a Vault exchange receipt", fresh_receipt.get("schema"))
        self.check(fresh_receipt["members"] == 11 and len(fresh_receipt["documents"]) == 9,
                   "fresh import creates nine notes and keeps two attachments as sources",
                   {"members": fresh_receipt["members"], "documents": len(fresh_receipt["documents"])})
        self.check(fresh_receipt["excluded"] and any(item.startswith(".obsidian") for item in fresh_receipt["excluded"]),
                   "fresh import excludes .obsidian from members and reads types separately",
                   fresh_receipt["excluded"])
        self.check(fresh_receipt.get("native_property_types", {}).get("研究/任务.md") ==
                   {"title": "text", "done": "checkbox", "due": "date"},
                   "fresh import rebuilds the same property type declarations",
                   fresh_receipt.get("native_property_types", {}).get("研究/任务.md"))
        for name in sorted(fresh_receipt["documents"]):
            document = self.doc(fresh_receipt["documents"][name])
            expected = exported_dir.joinpath(*name.split("/")).read_text(encoding="utf-8")
            self.check(self.doc_markdown(document) == expected,
                       f"fresh Core rebuilds {name} from the exported Markdown")
            self.check(document["source_revision"] == sha256_of(expected.encode("utf-8")),
                       f"fresh document {name} is pinned to its exported source bytes")
        for name in ("附件/图1.png", "附件/图2.png"):
            self.check(exported_dir.joinpath(*name.split("/")).read_bytes() == self.read(name),
                       f"exported attachment {name} is byte-identical to the connected Vault")
            self.check(fresh_receipt["documents"].get(name) is None,
                       f"fresh import keeps {name} as a source-only attachment")
        fresh_links = fresh_receipt["original_links"]
        resolved_index = sorted(row["target"] for row in fresh_links["Index.md"]
                                if row["status"] == "resolved_reference")
        self.check(resolved_index == sorted(["研究/中文数学", "资料/参考新版", "研究/新笔记", "B/同名"]),
                   "fresh import resolves all four Index wikilinks after the rebuild", resolved_index)
        missing_index = [row["target"] for row in fresh_links["Index.md"] if row.get("reason") == "missing_target"]
        self.check(missing_index == ["待补条目"], "fresh import still reports the missing Index target", missing_index)
        resolved_new = sorted(row["target"] for row in fresh_links["研究/新笔记.md"]
                              if row["status"] == "resolved_reference")
        self.check(resolved_new == sorted(["中文数学", "B/同名", "Index"]),
                   "fresh import resolves the new note's three wikilinks", resolved_new)
        resolved_aaos = sorted(row["target"] for row in fresh_links["AAOS新文档.md"]
                               if row["status"] == "resolved_reference")
        self.check(resolved_aaos == sorted(["Index", "研究/中文数学"]),
                   "fresh import resolves the AAOS-created document's wikilinks", resolved_aaos)
        self.check(any("AAOS 追加段落" in self.doc_markdown(self.doc(fresh_receipt["documents"]["研究/任务.md"]))
                       for _ in [0]),
                   "fresh Core carries the AAOS-edited text through export and re-import")
        self.check("外部在冲突轮追加的内容" in self.doc_markdown(self.doc(fresh_receipt["documents"]["B/同名.md"])),
                   "fresh Core carries the vault-resolved conflict text")
        self.check("AAOS 在冲突轮改写副本" in self.doc_markdown(self.doc(fresh_receipt["documents"]["研究/副本.md"])),
                   "fresh Core carries the AAOS-resolved conflict text")
        self.readings["fresh_import"] = {
            "members": fresh_receipt["members"], "documents": len(fresh_receipt["documents"]),
            "index_resolved": resolved_index, "index_missing": missing_index,
            "new_note_resolved": resolved_new, "aaos_document_resolved": resolved_aaos,
        }
        self.stop_core()

    def phase_workerless_import(self) -> None:
        """The Vault CLI on the other supported launch shape: no text worker declared."""
        self.stop_core()
        self.launch_core(self.workdir / "workerless-core.sqlite", worker=False)
        status, version = self.call("GET", "/api/v1/system/version")
        self.check(status == 200 and version["workspace_db"].endswith("workerless-core.sqlite"),
                   "worker-less Core workspace is a third database", version.get("workspace_db", "")[-80:])
        # Runtime-only routes must stay absent, proving this really is the projection router.
        absent_status, _ = self.call("GET", "/api/v1/jobs/absent")
        self.check(absent_status == 404, "worker-less launch still has no runtime-only job routes",
                   absent_status)
        # R14 used to be 404 here; the Vault CLI calls it first, so import could not start.
        classify_status, classified = self.call(
            "POST", "/api/v1/vault/members",
            {"members": ["研究/中文数学.md", "附件/图1.png", ".obsidian/types.json"]})
        self.check(classify_status == 200 and isinstance(classified, dict)
                   and classified.get("schema") == "archeaxis.vault-members/v1",
                   "worker-less Core serves R14 vault member classification", classify_status)
        self.check(classified.get("importable") == 2 and classified.get("excluded_as_application_state") == 1,
                   "worker-less R14 classifies two importable members and one app-state member",
                   {key: classified.get(key) for key in ("importable", "excluded_as_application_state")})

        workerless_vault = self.workdir / "workerless-vault"
        shutil.copytree(FIXTURE, workerless_vault)
        receipt, _ = self.cli(
            ["import", str(workerless_vault), "--receipt", str(self.workdir / "workerless-import-receipt.json")],
            label="workerless import")
        self.check(isinstance(receipt, dict) and receipt.get("schema") == "archeaxis.vault-exchange/v1",
                   "worker-less Core completes a real Vault import through the CLI",
                   receipt.get("schema") if isinstance(receipt, dict) else receipt)
        self.check(receipt["members"] == 9 and len(receipt["documents"]) == 8,
                   "worker-less import creates eight notes from nine members",
                   {"members": receipt["members"], "documents": len(receipt["documents"])})
        resolved = [row["target"] for row in receipt["original_links"]["Index.md"]
                    if row["status"] == "resolved_reference"]
        self.check(resolved == ["研究/中文数学", "资料/参考资料"],
                   "worker-less import resolves both existing Index wikilinks", resolved)
        first, _ = self.cli(["sync", str(workerless_vault),
                             "--receipt", str(self.workdir / "workerless-import-receipt.json")],
                            label="workerless first sync")
        self.check(first["actions"] == [] and first["unchanged"] == 9
                   and not first["conflicts"] and not first["retry"] and not first["issues"],
                   "worker-less Core completes the first sync without conflict, retry or issue",
                   {"actions": first["actions"], "unchanged": first["unchanged"]})
        second, _ = self.cli(["sync", str(workerless_vault)], label="workerless idempotent sync")
        self.check(second["actions"] == [] and second["unchanged"] == 9,
                   "worker-less sync is idempotent", {"actions": second["actions"], "unchanged": second["unchanged"]})
        self.readings["workerless"] = {
            "vault_members_status": classify_status,
            "importable": classified.get("importable"),
            "excluded_as_application_state": classified.get("excluded_as_application_state"),
            "jobs_route_status": absent_status,
            "import_members": receipt["members"], "import_documents": len(receipt["documents"]),
            "first_sync_unchanged": first["unchanged"], "second_sync_unchanged": second["unchanged"],
        }
        self.stop_core()

    def run(self) -> int:
        if not self.binary.is_file():
            raise BlockedError(f"built Core binary is absent: {self.binary}")
        if not WORKER_SCRIPT.is_file():
            raise BlockedError(f"text worker script is absent: {WORKER_SCRIPT}")
        if not FIXTURE.is_dir():
            raise BlockedError(f"Vault fixture is absent: {FIXTURE}")
        self.workdir.mkdir(parents=True, exist_ok=False)
        started = datetime.now(timezone.utc).isoformat()
        # Bind the evidence to the exact bytes that were executed: the shared build path can be
        # rebuilt by another task while this probe runs, so keep a tested copy beside the receipt.
        executed_binary = self.binary.read_bytes()
        executed_binary_sha = sha256_of(executed_binary)
        tested_copy = self.workdir / "archeaxis-api.tested.exe"
        tested_copy.write_bytes(executed_binary)
        failure = None
        try:
            self.launch_core(self.core_db)
            self.phase_import_and_initial_sync()
            self.phase_external_round()
            self.phase_aaos_round()
            self.phase_conflicts()
            self.phase_negative()
            self.phase_export_and_fresh_import()
            self.phase_workerless_import()
        except CheckFailedError as error:
            failure = f"CHECK_FAILED: {error}"
            self.limitations.append(failure)
        except BlockedError as error:
            failure = f"BLOCKED: {error}"
            self.limitations.append(failure)
        except Exception as error:  # noqa: BLE001 - evidence capture must keep the traceback
            failure = f"ERROR: {type(error).__name__}: {error}"
            self.limitations.append(failure)
            traceback.print_exc()
        finally:
            with contextlib.suppress(Exception):
                self.stop_core()
        still_sha = sha256_of(self.binary.read_bytes()) if self.binary.is_file() else None
        stable_binary = still_sha == executed_binary_sha
        if not stable_binary:
            self.limitations.append(
                "the shared release binary path changed while the probe ran; the receipt is bound to "
                + "archeaxis-api.tested.exe and the recorded executed sha256 only"
            )
        self.readings["executed_binary"] = {
            "sha256": executed_binary_sha, "bytes": len(executed_binary),
            "shared_path_sha256_after_run": still_sha, "stable_during_run": stable_binary,
            "tested_copy": rel_to_repo(tested_copy),
        }
        ok = failure is None and all(item["ok"] for item in self.checks) and len(self.checks) > 0
        result = {
            "schema": SCHEMA,
            "generated_at": started,
            "ok": ok,
            "failure": failure,
            "platform": "Obsidian Vault (synthetic real files; Obsidian application not launched)",
            "direction": ["external_aaos_external", "aaos_external_aaos", "incremental_sync"],
            "entry": "built release archeaxis-api.exe + scripts/ingest/obsidian_vault.py CLI (import/sync/export)",
            "candidate": {
                "source_commit": git_head(),
                "source_tree": git_tree(),
                "core_binary": {"path": rel_to_repo(self.binary), "bytes": len(executed_binary),
                                "sha256": executed_binary_sha,
                                "tested_copy": rel_to_repo(tested_copy)},
                "python": rel_to_repo(self.python) if str(self.python).startswith(str(REPO)) else str(self.python),
                "python_version": sys.version.split()[0],
                "text_worker": rel_to_repo(WORKER_SCRIPT),
            },
            "workdir": rel_to_repo(self.workdir) if str(self.workdir).startswith(str(REPO)) else str(self.workdir),
            "checks": self.checks,
            "check_count": len(self.checks),
            "checks_passed": sum(1 for item in self.checks if item["ok"]),
            "readings": self.readings,
            "cli": self.cli_log,
            "losses": self.losses,
            "limitations": self.limitations,
        }
        (self.workdir / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n",
                                                  encoding="utf-8")
        print(json.dumps({"ok": ok, "check_count": len(self.checks),
                          "checks_passed": result["checks_passed"], "failure": failure,
                          "result": rel_to_repo(self.workdir / "result.json")}, ensure_ascii=False))
        if failure and failure.startswith("BLOCKED"):
            return 2
        return 0 if ok else 1


# ------------------------------------------------------------------- helpers
def sha256_of(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def rel_to_repo(path: Path) -> str:
    try:
        return Path(path).resolve().relative_to(REPO).as_posix()
    except ValueError:
        return str(path)


def git_head() -> str:
    return subprocess.run(["git", "-C", str(REPO), "rev-parse", "HEAD"], capture_output=True, text=True,
                          encoding="utf-8").stdout.strip()


def git_tree() -> str:
    return subprocess.run(["git", "-C", str(REPO), "rev-parse", "HEAD^{tree}"], capture_output=True, text=True,
                          encoding="utf-8").stdout.strip()


def _png_chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def _png(width: int, height: int, rows: list[bytes]) -> bytes:
    raw = b"".join(b"\x00" + row for row in rows)
    return (b"\x89PNG\r\n\x1a\n"
            + _png_chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + _png_chunk(b"IDAT", zlib.compress(raw, 9)) + _png_chunk(b"IEND", b""))


def make_png1() -> bytes:
    return _png(16, 16, [bytes((220, 60, 40)) * 16 for _ in range(16)])


def make_png2() -> bytes:
    rows = [b"".join(bytes((30 + x * 12, 90 + y * 8, 160)) for x in range(16)) for y in range(16)]
    return _png(16, 16, rows)


def choose_python() -> Path | None:
    """Return an interpreter that can import markdown-it-py (a declared dependency)."""
    candidates = [Path(sys.executable)]
    build_root = REPO / ".project-local" / "build"
    if build_root.is_dir():
        candidates.extend(sorted(build_root.glob("*/venv/Scripts/python.exe")))
    env_python = os.environ.get("ARCHEAXIS_PYTHON")
    if env_python:
        candidates.insert(0, Path(env_python))
    for candidate in candidates:
        if not candidate.is_file():
            continue
        probe = subprocess.run([str(candidate), "-c", "import markdown_it, yaml"],
                               capture_output=True, text=True, timeout=60)
        if probe.returncode == 0:
            return candidate
    return None


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        with contextlib.suppress(Exception):
            stream.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workdir", type=Path, required=True,
                        help="a new directory for the Vault, Core databases and raw receipts")
    parser.add_argument("--core-binary", type=Path, default=CORE_BINARY)
    parser.add_argument("--python", type=Path, default=None,
                        help="interpreter used for the Vault CLI and text worker (needs markdown-it-py)")
    args = parser.parse_args(argv)
    chosen = args.python or choose_python()
    if chosen is None:
        print(json.dumps({"ok": False, "blocked": "no interpreter with markdown-it-py; "
                          "install project dependencies or pass --python"}, ensure_ascii=False))
        return 2
    args.python = chosen
    probe = Probe(args)
    try:
        return probe.run()
    except BlockedError as error:
        print(json.dumps({"ok": False, "blocked": str(error)}, ensure_ascii=False))
        return 2
    except FileExistsError as error:
        print(json.dumps({"ok": False, "blocked": f"workdir already exists: {error}"}, ensure_ascii=False))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
