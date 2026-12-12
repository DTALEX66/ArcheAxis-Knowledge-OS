import base64
from copy import deepcopy
import json
from urllib.parse import unquote

import pytest

from scripts.ingest import obsidian_sync as sync
from scripts.ingest import obsidian_vault as vault


@pytest.mark.parametrize("racing_writer", [False, True], ids=["resume-staged-write", "retain-intervening-edit"])
def test_resume_after_the_original_was_moved_aside(tmp_path, racing_writer):
    directory = tmp_path / ".aaos-sync"
    directory.mkdir()
    expected, wanted, intervening = b"original", b"from AAOS", b"edited in Vault"
    (directory / "previous").write_bytes(intervening if racing_writer else expected)
    (directory / "next").write_bytes(wanted)
    sync.write_json(directory / "pending.json", {"path": "Note.md", "previous": vault.digest(expected),
                                                 "next": vault.digest(wanted)})
    captured = []

    def capture(method, path, body):
        assert (method, path) == ("POST", "/api/v1/imports")
        data = base64.b64decode(body["content_base64"], validate=True)
        captured.append(data)
        return {"source_id": "captured", "sha256": vault.digest(data)}

    result = sync.finish_write(capture, tmp_path, directory, "batch")
    assert result["installed"] == (not racing_writer)
    assert (tmp_path / "Note.md").read_bytes() == (intervening if racing_writer else wanted)
    assert captured == ([intervening] if racing_writer else [])
    assert list(directory.iterdir()) == []


def test_two_external_edits_preserve_the_intervening_cited_heading():
    def block(kind, text, **attrs):
        return {"type": kind, "attrs": attrs, "content": [{"type": "text", "text": text}]}

    heading = block("heading", "历史引文", level=2, block_id="cited")
    editor = {"type": "doc", "attrs": {"title": "资料"}, "content": [
        block("paragraph", "first"), heading, block("paragraph", "last"),
    ]}
    change = "replacement\n\n## 历史引文\n\nnew ending"
    source = {"source_id": "latest", "sha256": vault.digest(change.encode())}
    updated = sync.updated_editor(editor, change, source)
    assert updated["content"][1] == heading
    assert updated["attrs"] == {"title": "资料", "obsidian_sync_source": source}
    assert vault._markdown(updated) == change


def test_move_with_an_identical_surviving_note_keeps_the_existing_bindings():
    digest = vault.digest(b"same text")
    files = {"First.md": {"common": digest, "doc": "first"}, "Second.md": {"common": digest, "doc": "second"}}
    actions = []
    sync.bind_moves(files, {"Second.md": digest, "New.md": digest}, set(), actions)
    assert not actions
    assert {p: row["doc"] for p, row in files.items()} == {"First.md": "first", "Second.md": "second"}


def test_move_and_edit_without_an_observed_baseline_never_claims_an_old_identity():
    original = {"common": vault.digest(b"old bytes"), "doc": "first"}
    files = {"First.md": original.copy()}
    actions = []
    sync.bind_moves(files, {"New.md": vault.digest(b"new bytes")}, set(), actions)
    assert actions == [] and files == {"First.md": original}


class VaultCore:
    """Stateful transport for the real Python sync entrypoint and two write routes."""

    batch = "vault-fixed"
    scope = {"workspace_id": "a" * 32, "restore_epoch": "initial"}
    original_index = b"Before [[Old]]"
    changed_index = b"After [[New]]"
    manual_link = {"id": "human-link", "kind": "related", "label": "Manual relationship",
                   "target": {"kind": "document", "document_id": "doc-old", "version": 1}}

    def __init__(self, root, source_only=()):
        self.root = root
        self.files = {
            "Index.md": self.original_index, "Old.md": b"The old note", "New.md": b"The new note",
            "Gone.md": b"A note removed from the Vault", "OriginalName.md": b"A separately moved note",
            "assets/Pic.png": b"opaque test image bytes",
        }
        self.docs, self.versions, self.originals, self.calls = {}, {}, {}, []
        self.members, self.documents = [], {}
        self.lose_ack = False
        for ordinal, (name, raw) in enumerate(self.files.items()):
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(raw)
            source = self.remember_source(raw)
            member = {"ordinal": ordinal, "relative_path": name, "byte_length": len(raw),
                      "source_id": source["source_id"], "source_revision": source["sha256"],
                      "disposition": "imported"}
            self.members.append(member)
            if name.endswith(".md") and name not in source_only:
                doc_id = "doc-" + path.stem.lower()
                self.documents[name] = doc_id
                self.add_document(doc_id, name, raw, source)
        self.add_document("doc-loose", "Loose.md", b"An existing note outside this manifest", None)
        index = self.docs["doc-index"]
        editor = deepcopy(index["editor_json"])
        editor["attrs"]["archeaxis_relations"] = {"schema": "archeaxis.relations/v1", "relations": [
            self.manual_link, self.original_link("doc-old"),
        ]}
        self.save("doc-index", editor)

    def remember_source(self, data, origin=None):
        sha = vault.digest(data)
        source_id = "src-" + (vault.digest(f"{origin}/{sha}".encode()) if origin else sha)[:24]
        self.originals[source_id] = data
        return {"source_id": source_id, "sha256": sha}

    def add_document(self, doc_id, name, raw, source):
        self.docs[doc_id] = {"document_id": doc_id, "title": name, "version": 0,
                             "source_id": source["source_id"] if source else None,
                             "source_revision": source["sha256"] if source else None}
        attrs = {"obsidian_batch": self.batch, "obsidian_path": name} if source else {}
        self.save(doc_id, {"type": "doc", "attrs": attrs,
                          "content": [vault.literal_paragraph(raw.decode(), block_id="vault-markdown")]})

    def save(self, doc_id, editor):
        doc = {**self.docs[doc_id], "version": self.docs[doc_id]["version"] + 1,
               "editor_json": deepcopy(editor), "content_sha256": vault.digest(json.dumps(editor, sort_keys=True).encode())}
        self.docs[doc_id] = doc
        self.versions[doc_id, doc["version"]] = doc
        return deepcopy(doc)

    def original_link(self, doc_id):
        return {"id": "bound-vault-link-" + doc_id, "kind": "related", "label": "Vault note declaration",
                "target": {"kind": "document", "document_id": doc_id, "version": 1}}

    @property
    def receipt(self):
        return {"schema": "archeaxis.vault-exchange/v1", **self.scope,
                "batch_id": self.batch, "documents": self.documents}

    @property
    def atomic_route(self):
        return f"{vault.BATCHES}/{self.batch}/members/0/relations"

    def __call__(self, method, route, body=None):
        self.calls.append((method, route, deepcopy(body)))
        if (method, route) == ("GET", vault.BATCHES + "?limit=1"):
            return self.scope.copy()
        if (method, route) == ("GET", f"{vault.BATCHES}/{self.batch}?limit=200"):
            return {**self.scope, "complete": True, "members": deepcopy(self.members), "next_ordinal": None}
        if (method, route) == ("GET", vault.DOCUMENTS):
            return {"documents": deepcopy(list(self.docs.values())), "next_cursor": None}
        if (method, route) == ("POST", "/api/v1/vault/members"):
            return {"members": [{"member": path, "role": "note" if path.endswith(".md") else "attachment",
                                  "disposition": "import_as_source"} for path in body["members"]]}
        if (method, route) == ("POST", "/api/v1/imports"):
            return self.remember_source(base64.b64decode(body["content_base64"], validate=True), body["origin_ref"])
        if method == "GET" and route.startswith("/api/v1/sources/") and route.endswith("/original"):
            data = self.originals[unquote(route.split("/")[-2])]
            return {"sha256": vault.digest(data), "content_base64": base64.b64encode(data).decode()}
        if (method, route) == ("PUT", self.atomic_route):
            before = self.docs["doc-index"]
            assert body["expected_version"] == before["version"] and body["content_sha256"] == before["content_sha256"]
            editor = deepcopy(body["vault_pull"]["editor_json"])
            relations = editor["attrs"]["archeaxis_relations"]["relations"]
            previous, replacement = self.original_link("doc-old"), self.original_link("doc-new")
            relations[:] = [replacement if relation == previous else relation for relation in relations]
            document = self.save("doc-index", editor)
            if self.lose_ack:
                self.lose_ack = False
                raise TimeoutError("simulated ACK lost after Core committed")
            return {"document": document, "removed_relations": 1,
                    "loss": ["only_same_batch_connected_wikilinks_without_fragments"],
                    "links": [{"ordinal": 0, "target": "New", "target_ordinal": 2,
                               "status": "resolved_reference", "relation_id": replacement["id"]}]}
        if route.startswith(vault.DOCUMENTS + "/"):
            doc_id, *suffix = route.removeprefix(vault.DOCUMENTS + "/").split("/")
            doc_id = unquote(doc_id)
            if method == "GET":
                return deepcopy(self.versions[doc_id, int(suffix[1])] if suffix else self.docs[doc_id])
            if method == "PUT" and suffix == ["draft"]:
                assert doc_id != "doc-index", "manifest-backed Vault pull must use one atomic relations request"
                assert body["expected_version"] == self.docs[doc_id]["version"]
                return self.save(doc_id, body["editor_json"])
        raise AssertionError((method, route, body))


def initialized_vault(root, source_only=()):
    core = VaultCore(root, source_only)
    initial = sync.sync_vault(core, root, receipt=core.receipt, additions={"Loose.md": "doc-loose"})
    assert not initial["conflicts"] and not initial["retry"] and not initial["issues"]
    assert (root / "Loose.md").read_bytes() == b"An existing note outside this manifest"
    assert core.docs["doc-index"]["version"] == 2
    core.calls.clear()
    return core


def read_cursor(root):
    return json.loads((root / ".aaos-sync/cursor.json").read_text(encoding="utf8"))


def test_manifest_note_retarget_is_atomic_and_keeps_mixed_vault_bindings(tmp_path):
    core = initialized_vault(tmp_path)
    before = deepcopy(core.docs["doc-index"])
    (tmp_path / "Index.md").write_bytes(core.changed_index)
    (tmp_path / "Gone.md").unlink()
    (tmp_path / "OriginalName.md").rename(tmp_path / "Moved.md")
    (tmp_path / "Loose.md").write_bytes(b"A standalone edit")

    result = sync.sync_vault(core, tmp_path)
    assert not result["conflicts"] and not result["retry"] and not result["issues"]
    actions = {row["path"]: row for row in result["actions"]}
    assert actions["Gone.md"]["action"] == "removed_from_vault"
    assert actions["Moved.md"] == {"action": "renamed", "from": "OriginalName.md", "path": "Moved.md",
                                   "match": "unique_file_digest"}
    assert actions["Index.md"]["action"] == "pulled" and actions["Index.md"]["version"] == 3
    assert actions["Index.md"]["link_projection"]["links"][0]["target_ordinal"] == 2
    assert actions["Index.md"]["link_projection"]["removed_relations"] == 1
    assert actions["Index.md"]["link_projection"]["loss"] == ["only_same_batch_connected_wikilinks_without_fragments"]
    assert "link_projection" not in actions["Loose.md"]
    assert actions["Loose.md"]["action"] == "pulled" and actions["Loose.md"]["version"] == 2
    assert sum(route == f"{vault.BATCHES}/{core.batch}?limit=200" for _, route, _ in core.calls) == 1
    [request] = [body for method, route, body in core.calls if (method, route) == ("PUT", core.atomic_route)]
    assert {key: request[key] for key in core.scope} == core.scope
    assert request["targets"] == []
    assert {key: request[key] for key in ("source_id", "source_revision", "document_id", "content_sha256")} == {
        key: before[key] for key in ("source_id", "source_revision", "document_id", "content_sha256")}
    assert request["expected_version"] == before["version"]
    payload = request["vault_pull"]
    assert sorted(payload["visible_ordinals"]) == [0, 1, 2, 4, 5]
    [proof] = payload["moved_members"]
    assert proof["ordinal"] == 4 and proof["current_path"] == "Moved.md"
    assert proof["proof_sha256"] == core.members[4]["source_revision"]
    assert core.originals[proof["proof_source_id"]] == core.files["OriginalName.md"]
    assert proof["proof_source_id"] != core.members[4]["source_id"]
    assert any(method == "POST" and route == "/api/v1/imports" and payload["origin_ref"] == f"vault/{core.batch}/Moved.md"
               for method, route, payload in core.calls)
    source = actions["Index.md"]["source"]
    assert payload["source_id"] == source["source_id"] and payload["source_revision"] == source["sha256"]
    assert payload["source_revision"] == vault.digest(core.changed_index)
    assert payload["revision_basis"]["reference_version"] == 2
    assert vault._markdown(payload["editor_json"]) == core.changed_index.decode()
    assert payload["editor_json"]["attrs"]["obsidian_sync_source"] == source
    assert core.originals[before["source_id"]] == core.original_index
    assert core.versions["doc-index", 2] == before
    relations = core.docs["doc-index"]["editor_json"]["attrs"]["archeaxis_relations"]["relations"]
    assert core.manual_link in relations and core.original_link("doc-new") in relations
    assert core.original_link("doc-old") not in relations
    assert [route for method, route, _ in core.calls if method == "PUT" and route.endswith("/draft")] == [
        vault.DOCUMENTS + "/doc-loose/draft"]
    cursor = read_cursor(tmp_path)
    assert cursor["files"]["Index.md"]["version"] == 3 and cursor["files"]["Index.md"]["common"] == source["sha256"]
    assert cursor["files"]["Moved.md"]["doc"] == "doc-originalname"
    assert cursor["files"]["Moved.md"]["move_proof"] == proof
    assert cursor["files"]["assets/Pic.png"]["doc"] is None
    assert (tmp_path / "assets/Pic.png").read_bytes() == core.files["assets/Pic.png"]


def test_lost_atomic_pull_ack_converges_from_current_document_without_replay(tmp_path):
    core = initialized_vault(tmp_path)
    baseline = read_cursor(tmp_path)
    core.lose_ack = True
    (tmp_path / "Index.md").write_bytes(core.changed_index)

    with pytest.raises(TimeoutError, match="ACK lost"):
        sync.sync_vault(core, tmp_path)
    assert read_cursor(tmp_path) == baseline
    assert core.docs["doc-index"]["version"] == 3
    committed = deepcopy(core.docs["doc-index"])

    result = sync.sync_vault(core, tmp_path)
    assert not result["conflicts"] and not result["retry"] and not result["issues"]
    assert result["actions"] == [{"path": "Index.md", "action": "converged"}]
    assert core.docs["doc-index"] == committed
    saved = read_cursor(tmp_path)["files"]["Index.md"]
    assert saved["version"] == 3 and saved["common"] == vault.digest(core.changed_index)
    assert saved["blob"] == committed["editor_json"]["attrs"]["obsidian_sync_source"]
    assert not sync.sync_vault(core, tmp_path)["actions"]
    assert [(method, path) for method, path, _ in core.calls if method == "PUT" or path == core.atomic_route] == [
        ("PUT", core.atomic_route)]


def test_target_move_and_later_referrer_move_use_verified_paths_without_rebinding_originals(tmp_path):
    core = initialized_vault(tmp_path)
    (tmp_path / "New.md").rename(tmp_path / "Renamed.md")
    (tmp_path / "assets/Pic.png").rename(tmp_path / "assets/Renamed.png")
    (tmp_path / "Index.md").write_bytes(b"After [[Renamed]]")
    changed = sync.sync_vault(core, tmp_path)
    assert not changed["conflicts"] and not changed["retry"]
    first = next(body["vault_pull"] for method, route, body in core.calls if (method, route) == ("PUT", core.atomic_route))
    [target_proof] = first["moved_members"]
    assert target_proof["current_path"] == "Renamed.md" and target_proof["ordinal"] == 2
    assert target_proof["proof_sha256"] == core.members[2]["source_revision"]
    assert first["visible_ordinals"] == list(range(len(core.members) - 1))
    assert "move_proof" not in read_cursor(tmp_path)["files"]["assets/Renamed.png"]

    (tmp_path / "moved").mkdir()
    (tmp_path / "Index.md").rename(tmp_path / "moved/Now.md")
    core.calls.clear()
    change = sync.sync_vault(core, tmp_path)
    assert change["actions"][0]["action"] == "renamed"
    assert not any(method == "PUT" for method, _, _ in core.calls)
    referrer_proof = read_cursor(tmp_path)["files"]["moved/Now.md"]["move_proof"]
    assert referrer_proof["proof_sha256"] == vault.digest(b"After [[Renamed]]")

    (tmp_path / "moved/Now.md").write_bytes(b"After [[../Renamed]]")
    core.calls.clear()
    core.lose_ack = True
    with pytest.raises(TimeoutError, match="ACK lost"):
        sync.sync_vault(core, tmp_path)
    [request] = [body for method, route, body in core.calls if (method, route) == ("PUT", core.atomic_route)]
    payload = request["vault_pull"]
    assert payload["moved_members"] == [referrer_proof, target_proof]
    assert payload["revision_basis"]["position"]["vault_path"] == "moved/Now.md"
    assert payload["editor_json"]["attrs"]["obsidian_path"] == "Index.md"
    assert request["source_id"] == core.members[0]["source_id"] and request["document_id"] == "doc-index"
    assert not any(method == "PUT" and route.endswith("/draft") for method, route, _ in core.calls)
    synced = sync.sync_vault(core, tmp_path)
    assert synced["actions"] == [{"path": "moved/Now.md", "action": "converged"}]
    assert len([body for method, route, body in core.calls if (method, route) == ("PUT", core.atomic_route)]) == 1

    cursor = read_cursor(tmp_path)
    exported_vault = tmp_path.with_name(tmp_path.name + "-reopened")
    receipt = sync.export_synced(core, cursor, exported_vault)
    exported = {row["path"]: row for row in receipt["files"]}
    assert exported["moved/Now.md"]["move_proof"] == referrer_proof
    assert exported["Renamed.md"]["move_proof"] == target_proof
    reopened = sync.initial_state(core, receipt, core.scope)["files"]
    assert reopened["moved/Now.md"]["move_proof"] == referrer_proof
    assert (exported_vault / "moved/Now.md").read_bytes() == b"After [[../Renamed]]"

    (tmp_path / "Renamed.md").rename(tmp_path / "New.md")
    assert sync.sync_vault(core, tmp_path)["actions"][0]["action"] == "renamed"
    restored = read_cursor(tmp_path)["files"]["New.md"]
    assert restored["doc"] == "doc-new" and "move_proof" not in restored


def test_legacy_moved_note_with_no_observed_baseline_keeps_previous_links(tmp_path):
    core = initialized_vault(tmp_path)
    before = deepcopy(core.docs["doc-index"])
    cursor = read_cursor(tmp_path)
    cursor["files"]["MovedIndex.md"] = cursor["files"].pop("Index.md")
    sync.write_json(tmp_path / ".aaos-sync/cursor.json", cursor)
    (tmp_path / "Index.md").rename(tmp_path / "MovedIndex.md")
    edited = b"Before now points to [[New]]"
    (tmp_path / "MovedIndex.md").write_bytes(edited)

    result = sync.sync_vault(core, tmp_path)
    assert result["retry"] == ["MovedIndex.md"]
    assert "no verified move baseline" in result["issues"]["MovedIndex.md"]["reason"]
    assert not any(method == "PUT" for method, _, _ in core.calls)
    assert core.docs["doc-index"] == before and read_cursor(tmp_path)["files"] == cursor["files"]
    assert (tmp_path / "MovedIndex.md").read_bytes() == edited


def test_unresolvable_moved_aliases_do_not_block_a_separate_connected_note(tmp_path):
    core = initialized_vault(tmp_path, source_only={"OriginalName.md"})
    (tmp_path / "OriginalName.md").rename(tmp_path / "SourceOnly.md")
    (tmp_path / "New.md").rename(tmp_path / "Percent%.md")
    (tmp_path / "Index.md").write_bytes(b"Body changed [[Old]]")

    result = sync.sync_vault(core, tmp_path)
    assert not result["retry"] and not result["conflicts"] and not result["issues"]
    [payload] = [body["vault_pull"] for method, route, body in core.calls if (method, route) == ("PUT", core.atomic_route)]
    assert payload["visible_ordinals"] == [0, 1, 3, 5] and "moved_members" not in payload
    assert vault._markdown(payload["editor_json"]) == "Body changed [[Old]]"
    cursor = read_cursor(tmp_path)["files"]
    assert cursor["SourceOnly.md"]["doc"] is None and "move_proof" not in cursor["SourceOnly.md"]
    assert cursor["Percent%.md"]["doc"] == "doc-new" and "move_proof" not in cursor["Percent%.md"]
