from copy import deepcopy
import json

from scripts.ingest import obsidian_sync as sync
from scripts.ingest import obsidian_vault as vault

NOTE = 'Typed.md'
RAW = b'---\ndue: 2026-12-03\n---\n\nExisting body.'
CONNECTION = ('workspace', 'restore', 'batch')


class TypedNote:
    def __init__(self, root):
        self.root = root
        (root / NOTE).write_bytes(RAW)
        self.registry = root / vault.PROPERTY_TYPES_PATH
        self.registry.parent.mkdir()
        self.row = {'doc': 'typed', 'version': 1, 'common': vault.digest(RAW), 'property_types': {'due': 'date'}}
        self.versions = [{ 'document_id': 'typed', 'version': 1, 'content_sha256': 'version-1',
                          'editor_json': sync.editor_with_property_types(
                              {'type': 'doc', 'attrs': {'unrelated': 'kept'}, 'content': [vault.literal_paragraph(RAW.decode())]},
                              self.row['property_types']) }]
        self.fail_once = False

    def choose(self, declarations):
        self.registry.write_text(json.dumps({'types': declarations}), encoding='utf8')
        self.external = declarations

    def call(self, method, path, body=None):
        current = self.versions[-1]
        if method == 'GET':
            return deepcopy(current)
        assert method == 'PUT' and path == '/api/v1/documents/typed/draft'
        assert body['expected_version'] == current['version']
        if self.fail_once:
            self.fail_once = False
            raise vault.CoreError(method, path, 409, {'code': 'VERSION_CHANGED'})
        saved = {**current, 'version': current['version'] + 1, 'content_sha256': f'version-{current["version"] + 1}',
                 'editor_json': body['editor_json']}
        self.versions.append(saved)
        return deepcopy(saved)

    def sync(self, conflict=None, decision=None):
        return sync.reconcile_property_types(self.call, self.root, CONNECTION, NOTE, self.row,
                                             self.external, conflict or {}, decision)


def test_property_only_pull_preserves_original_bytes_and_clear_is_idempotent(tmp_path):
    item = TypedNote(tmp_path)
    item.choose({'due': 'text'})
    original = deepcopy(item.versions[0])
    assert item.sync()['action'] == 'property_types_pulled'
    assert item.versions[0] == original
    assert item.versions[1]['editor_json']['content'] == original['editor_json']['content']
    assert item.versions[1]['editor_json']['attrs']['unrelated'] == 'kept'
    assert (tmp_path / NOTE).read_bytes() == RAW
    assert item.sync()['action'] == 'unchanged'
    item.choose({})
    assert item.sync()['version'] == 3
    assert vault.PROPERTY_TYPES_ATTR not in item.versions[-1]['editor_json']['attrs']
    assert item.sync()['action'] == 'unchanged' and len(item.versions) == 3


def test_conflict_uses_current_fingerprint_and_only_explicit_vault_choice_writes(tmp_path):
    item = TypedNote(tmp_path)
    item.choose({'due': 'text'})
    item.versions[0]['editor_json'] = sync.editor_with_property_types(item.versions[0]['editor_json'], {'due': 'datetime'})
    conflict = item.sync()
    assert (conflict['action'], conflict['common'], conflict['vault'], conflict['aaos']) == (
        'conflict', {'due': 'date'}, {'due': 'text'}, {'due': 'datetime'})
    assert item.sync(conflict, ('vault', 'stale'))['resolution_status'] == 'stale'
    assert item.sync(conflict, ('aaos', conflict['conflict_id']))['resolution_status'] == 'export_required'
    assert len(item.versions) == 1 and vault._read_property_types(tmp_path) == {'due': 'text'}
    item.fail_once = True
    assert item.sync(conflict, ('vault', conflict['conflict_id']))['action'] == 'retry'
    assert item.sync(conflict, ('vault', conflict['conflict_id']))['action'] == 'property_types_pulled'
    assert item.sync()['action'] == 'unchanged' and len(item.versions) == 2


def test_lost_ack_exposed_as_convergence_without_another_save(tmp_path):
    item = TypedNote(tmp_path)
    item.choose({'due': 'text'})
    item.versions[0]['editor_json'] = sync.editor_with_property_types(item.versions[0]['editor_json'], {'due': 'text'})
    assert item.sync()['action'] == 'property_types_converged'
    assert item.row['property_types'] == {'due': 'text'} and len(item.versions) == 1
