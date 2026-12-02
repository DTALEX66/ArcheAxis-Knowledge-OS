import base64
from copy import deepcopy
import io
import json
import tarfile

import pytest

from scripts.ingest import joplin_exchange as jex


def test_shared_tag_edits_preserve_unselected_records_and_attachment(tmp_path, monkeypatch):
    first, second, tag, link1, link2, dangling = (digit * 32 for digit in "123456")
    records = {key + ".md": key.encode() for key in (first, second, tag, link1, link2, dangling)}
    records["resources/" + "a" * 32 + ".png"] = b"original resource bytes"
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w") as archive:
        for name, content in records.items():
            info = tarfile.TarInfo(name)
            info.size = len(content)
            archive.addfile(info, io.BytesIO(content))
    raw = buffer.getvalue()
    revision = jex._digest(raw)
    transform = {"source_id": "source", "raw_sha256": revision, "content": "#inline"}
    notes = [{"id": key, "title": key, "member": key + ".md", "tag_ids": [tag],
              "body_start": 0, "body_end": 7} for key in (first, second)]
    edges = [{"member": key + ".md", "note_id": n, "tag_id": t}
             for key, n, t in ((link1, first, tag), (link2, second, tag), (dangling, first, "unknown"))]
    graph = {"notes": notes, "tags": [{"id": tag, "title": "Review"}], "note_tags": edges}
    monkeypatch.setattr(jex, "read_job", lambda *_: (transform, {"params": {"structure": {"joplin": graph}}}))
    docs = {}
    for note in notes:
        props = jex._note_properties(note, {tag: "Review"})
        docs[note["id"]] = {"source_id": "source", "source_revision": revision, "title": note["title"],
                            "document_id": note["id"],
                            "version": 2, "content_sha256": "document hash", "properties": props,
                            "editor_json": jex._note_editor(note, {tag: "Review"}, "#inline")}
    selected = deepcopy(docs[first])
    selected["version"] = 1

    def read(_, path):
        if path.endswith("/original"):
            return {"content_base64": base64.b64encode(raw).decode()}
        if path == "/api/v1/documents/" + first + "/versions/1":
            return selected
        return docs[path.rsplit("/", 1)[1]]

    def edit(key, labels):
        text_node = docs[key]["editor_json"]["content"][0]["content"][0]
        text_node["text"] = text_node["text"].split("\ntags:")[0] + "\ntags: " + json.dumps(labels, ensure_ascii=False) + "\n---"
        docs[key]["properties"]["tags"] = labels

    edit(first, ["review"])
    same = tmp_path / "same.jex"
    assert jex.export_notes(read, "job", [first], same)["changed_members"] == []
    assert same.read_bytes() == raw

    edit(first, ["资料 Review"])
    edit(second, ["Review", "资料 Review"])
    out = tmp_path / "shared.jex"
    result = jex.export_notes(read, "job", [first, second], out)
    assert result["changed_note_timestamp"] is None
    assert result["removed_members"] == [link1 + ".md"]
    assert len(result["added_members"]) == 3
    with tarfile.open(out) as archive:
        readback = {m.name: archive.extractfile(m).read() for m in archive}
    for name in records.keys() - set(result["removed_members"]):
        assert readback[name] == records[name]
    assert link1 + ".md" not in readback
    added = {name[:-3]: readback[name].decode() for name in result["added_members"]}
    new_tag, = (key for key, text in added.items() if text.startswith("资料 Review\n\n"))
    assert added[new_tag].endswith("type_: 5")
    assert all(text.endswith("type_: 6") for key, text in added.items() if key != new_tag)
    assert all(f"tag_id: {new_tag}\n" in text for key, text in added.items() if key != new_tag)
    assert {line for text in added.values() for line in text.splitlines() if line.startswith("note_id:")} == {
        f"note_id: {first}", f"note_id: {second}"}

    pinned = tmp_path / "pinned.jex"
    result = jex.export_notes(read, "job", [first], pinned, version=1)
    assert result["documents"][first]["version"] == 1
    assert not result["changed_members"] and pinned.read_bytes() == raw
    with pytest.raises(ValueError, match="one --document"):
        jex.export_notes(read, "job", [first, second], tmp_path / "invalid-version.jex", version=1)

    docs[second]["properties"]["joplin_id"] = first
    with pytest.raises(ValueError, match="only native tag relationships"):
        jex.export_notes(read, "job", [first, second], tmp_path / "invalid.jex")
    assert not (tmp_path / "invalid.jex").exists()


@pytest.fixture
def notebook_exchange(monkeypatch):
    note_id, other, root, sub, photo = (digit * 32 for digit in "12345")
    body = "Original [note](:/" + other + ")\n\n![Image](:/" + photo + ")"
    original = (
        b"\xef\xbb\xbfNote 2\r\n\r\n" + body.replace("\n", "\r\n").encode()
        + b"\r\n\r\n" + (
            f"id: {note_id}\r\nparent_id: {sub}\r\ncreated_time: original\r\nupdated_time: old\r\n"
            "unrecognized: preserve exact spacing\r\nuser_updated_time: old\r\ntype_: 1"
        ).encode()
    )
    records = {
        f"{note_id}.md": original, f"{other}.md": b"other note bytes",
        f"{root}.md": b"root notebook bytes", f"{sub}.md": b"sub notebook bytes",
        f"resources/{photo}.png": b"original resource bytes",
    }
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w") as archive:
        for name, data in records.items():
            member = tarfile.TarInfo(name)
            member.size = len(data)
            archive.addfile(member, io.BytesIO(data))
    raw = buffer.getvalue()
    revision = jex._digest(raw)
    note = {"id": note_id, "title": "Note 2", "member": f"{note_id}.md", "tag_ids": [],
            "parent_id": sub, "notebook_path": ["import test", "sub-notebook"],
            "body_start": 0, "body_end": len(body), "created_time": "original",
            "updated_time": "old", "user_updated_time": "old"}
    notebooks = [{"id": root, "title": "import test", "parent_id": ""},
                 {"id": sub, "title": "sub-notebook", "parent_id": root}]
    graph = {"notes": [note], "notebooks": notebooks, "tags": [], "note_tags": []}
    transform = {"source_id": "source", "raw_sha256": revision, "content": body}
    monkeypatch.setattr(jex, "read_job", lambda *_: (transform, {"params": {"structure": {"joplin": graph}}}))
    docs = {version: {"source_id": "source", "source_revision": revision, "title": note["title"],
                      "document_id": note_id, "version": version, "content_sha256": f"snapshot-{version}",
                      "properties": jex._note_properties(note, {}),
                      "editor_json": jex._note_editor(note, {}, body)} for version in (1, 2, 3)}

    def select(version, parent, path, *, tags=None):
        properties = docs[version]["properties"]
        properties.update(joplin_parent_id=parent, joplin_notebook_path=path)
        if tags is not None:
            properties["tags"] = tags
        docs[version]["editor_json"]["content"][0]["content"][0]["text"] = (
            "---\n" + "".join(f"{key}: {json.dumps(value, ensure_ascii=False)}\n"
                              for key, value in properties.items()) + "---"
        )

    def read(_, path):
        if path.endswith("/original"):
            return {"content_base64": base64.b64encode(raw).decode()}
        return docs[int(path.rsplit("/", 1)[1]) if "/versions/" in path else 3]

    return note, root, docs, read, select, records, raw, notebooks


def test_fixed_notebook_move_keeps_native_note_body_and_other_members(tmp_path, notebook_exchange):
    note, root, docs, read, select, records, raw, _ = notebook_exchange
    source = note["member"]
    select(2, root, ["import test"])
    docs[3]["editor_json"]["content"][1]["content"][0]["text"] = "later body must not be selected"
    output = tmp_path / "moved.jex"
    receipt = jex.export_notes(read, "job", [note["id"]], output, version=2)
    assert receipt["documents"][note["id"]]["version"] == 2
    assert receipt["changed_members"] == [source]
    assert receipt["added_members"] == receipt["removed_members"] == []
    assert receipt["notebook_moves"] == [{"joplin_id": note["id"], "previous_parent_id": note["parent_id"],
                                          "parent_id": root, "notebook_path": ["import test"]}]
    with tarfile.open(output) as archive:
        updated = {m.name: archive.extractfile(m).read() for m in archive}
    timestamp = receipt["changed_note_timestamp"].encode()
    wanted = records[source].replace(
        f"parent_id: {note['parent_id']}".encode(), f"parent_id: {root}".encode()
    ).replace(b"updated_time: old", b"updated_time: " + timestamp)
    assert updated == {**records, source: wanted}
    original = tmp_path / "prior.jex"
    assert not jex.export_notes(read, "job", [note["id"]], original, version=1)["changed_members"]
    assert original.read_bytes() == raw


@pytest.mark.parametrize("invalid", ["latest", "unknown", "mismatch", "ambiguous", "missing_path", "unrelated"])
def test_invalid_notebook_move_creates_no_output(tmp_path, notebook_exchange, invalid):
    note, root, docs, read, select, _, _, notebooks = notebook_exchange
    version, parent, path, match = 2, root, ["import test"], "Joplin notebook"
    if invalid == "latest":
        select(3, parent, path)
        version, match = None, "select one --document and --version"
    elif invalid == "unknown":
        select(2, "a"*32, ["unknown"])
    elif invalid == "mismatch":
        select(2, note["parent_id"], path)
    elif invalid == "ambiguous":
        notebooks.append({"id": "a"*32, "title": path[0], "parent_id": ""})
        select(2, parent, path)
    elif invalid == "missing_path":
        select(2, parent, path)
        docs[2]["properties"].pop("joplin_notebook_path")
    else:
        select(2, parent, path)
        docs[2]["properties"]["joplin_created_time"] = "must not be edited"
        match = "only native tag relationships"
    output = tmp_path / "invalid.jex"
    with pytest.raises(ValueError, match=match):
        jex.export_notes(read, "job", [note["id"]], output, version=version)
    assert not output.exists()


def test_move_combines_existing_body_and_tag_writeback(tmp_path, notebook_exchange):
    note, root, docs, read, select, records, _, _ = notebook_exchange
    select(2, root, ["import test"], tags=["review"])
    docs[2]["editor_json"]["content"][1]["content"][0]["text"] = "Explicit body replacement"
    output = tmp_path / "combined.jex"
    receipt = jex.export_notes(read, "job", [note["id"]], output, version=2)
    assert receipt["changed_members"].count(note["member"]) == 1 and len(receipt["added_members"]) == 2
    with tarfile.open(output) as archive:
        updated = {m.name: archive.extractfile(m).read() for m in archive}
    assert b"Explicit body replacement" in updated[note["member"]]
    assert f"parent_id: {root}".encode() in updated[note["member"]]
    assert {name: updated[name] for name in records if name != note["member"]} == {
        name: data for name, data in records.items() if name != note["member"]
    }
