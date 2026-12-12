"""Update only manifest-owned program files and recover a partial update."""

import json
import zipfile

import pytest

from scripts.release import apply_backend_update as update


@pytest.fixture
def delivery(tmp_path):
    root = tmp_path / "runtime"
    original = root / "core/archeaxis-api.exe"
    original.parent.mkdir(parents=True)
    original.write_bytes(b"old Core")
    data = root / "data/notes.sqlite"
    data.parent.mkdir()
    data.write_bytes(b"workspace to keep")
    replacement = "core/archeaxis-api.exe"
    added = "shared/exchange/study.py"

    def manifest(files):
        return json.dumps({"schema": "archeaxis.backend-runtime/v1", "files": {
            name: {"bytes": len(body), "sha256": update.digest(body)} for name, body in files.items()
        }}).encode()

    before = manifest({replacement: b"old Core"})
    after = manifest({replacement: b"new Core", added: b"new adapter"})
    (root / update.MANIFEST).write_bytes(before)
    archive = tmp_path / "update.zip"
    with zipfile.ZipFile(archive, "w") as patch:
        patch.writestr(replacement, b"new Core")
        patch.writestr(added, b"new adapter")
        patch.writestr(update.MANIFEST, after)
    backup = tmp_path / "rollback.zip"
    arguments = (root, archive, update.digest(archive.read_bytes()), update.digest(before), update.digest(after), backup)
    return root, original, data, added, before, after, backup, arguments


def test_apply_and_repeatable_rollback(delivery):
    root, original, data, added, before, after, backup, arguments = delivery
    receipt = update.apply_update(*arguments)
    assert original.read_bytes() == b"new Core"
    assert (root / added).read_bytes() == b"new adapter"
    assert (root / update.MANIFEST).read_bytes() == after
    assert receipt["rollback_sha256"] == update.digest(backup.read_bytes())
    result = update.rollback_update(root, backup, receipt["rollback_sha256"])
    assert set(result["restored_members"]) == {"core/archeaxis-api.exe", added}
    assert original.read_bytes() == b"old Core"
    assert not (root / added).exists()
    assert (root / update.MANIFEST).read_bytes() == before
    assert data.read_bytes() == b"workspace to keep"
    assert update.rollback_update(root, backup, receipt["rollback_sha256"])["restored_members"] == []


def test_different_installed_file_stops_before_mutation(delivery):
    root, original, data, added, before, _, backup, arguments = delivery
    original.write_bytes(b"unexpected local file")
    with pytest.raises(ValueError, match="installed member does not match its base"):
        update.apply_update(*arguments)
    assert original.read_bytes() == b"unexpected local file"
    assert data.read_bytes() == b"workspace to keep"
    assert (root / update.MANIFEST).read_bytes() == before
    assert not (root / added).exists() and not backup.exists()


def test_failure_restores_prior_bytes_and_capsule_recovers_a_mixed_state(delivery, monkeypatch):
    root, original, data, added, before, _, backup, arguments = delivery
    replace = update.replace_from

    def interrupted(path, *values):
        if path == root / added:
            raise PermissionError("injected installation write failure")
        return replace(path, *values)

    monkeypatch.setattr(update, "replace_from", interrupted)
    with pytest.raises(PermissionError, match="injected installation write failure") as failure:
        update.apply_update(*arguments)
    assert any("rolled back" in info for info in failure.value.__notes__)
    assert backup.is_file() and original.read_bytes() == b"old Core"
    assert (root / update.MANIFEST).read_bytes() == before
    assert not (root / added).exists()

    original.write_bytes(b"new Core")
    result = update.rollback_update(root, backup, update.digest(backup.read_bytes()))
    assert result["restored_members"] == ["core/archeaxis-api.exe"]
    assert original.read_bytes() == b"old Core"
    assert (root / update.MANIFEST).read_bytes() == before
    assert data.read_bytes() == b"workspace to keep"
