"""SIMULATED pure adapter contracts. Does not launch Core/native UI."""
import copy
import hashlib
import importlib.util
from pathlib import Path

import pytest

PATH = Path(__file__).resolve().parents[1] / "scripts/probes/aaos01_installed_draft_conflict_loop.py"
SPEC = importlib.util.spec_from_file_location("installed_conflict", PATH)
probe = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(probe)
SOURCE = {"commit": "56d5ec83", "patch_sha256": "a" * 64}


class SyntheticHttp:
    def __init__(self):
        self.documents = {}
        self.calls = []
        self.backup_state = None
        self.read = {"schema": "archeaxis.ui-working-state/v1", "workspace_id": "owned",
                     "restore_epoch": "before", "state_revision": 0,
                     "state": {"drafts": {}, "opened_documents": [], "active_document": None,
                               "page_id": None, "pending_original": None, "pending_jobs": {}},
                     "draft_digests": {}, "pending_document_id": None,
                     "recovery_requires_confirmation": False, "recovery_candidates": None}

    def __call__(self, method, path, body, expected):
        self.calls.append((method, path, copy.deepcopy(body), expected))
        if method == "GET" and path == "/api/v1/documents":
            return {"documents": list(self.documents.values()), "next_cursor": None}
        if path == probe.ROUTE:
            if method == "PUT":
                assert probe.basis(self.read) == {key: body[key] for key in probe.basis(self.read)}
                self.read["state"] = copy.deepcopy(body["state"])
                self.read["state_revision"] += 1
                self.read["draft_digests"] = {key: "b" * 64 for key in body["state"]["drafts"]}
            return copy.deepcopy(self.read)
        if method == "POST" and path == "/api/v1/documents":
            identity = "doc" + str(len(self.documents))
            doc = {"document_id": identity, "version": 1, "source_id": None,
                   "title": body["title"], "editor_json": copy.deepcopy(body["editor_json"]),
                   "content_sha256": hashlib.sha256(repr(body["editor_json"]).encode()).hexdigest()}
            self.documents[identity] = doc
            return copy.deepcopy(doc)
        if path.endswith("/draft"):
            identity = path.split("/")[-2]
            doc = self.documents[identity]
            assert body["expected_version"] == doc["version"]
            doc["version"] += 1
            doc["editor_json"] = copy.deepcopy(body["editor_json"])
            doc["content_sha256"] = "c" * 64
            return copy.deepcopy(doc)
        if path == "/api/v1/workspace/backups":
            self.backup_state = copy.deepcopy(self.read["state"])
            return {"backup_id": "d" * 32, "filename": "d" * 32 + ".sqlite", "sha256": "e" * 64}
        return copy.deepcopy(self.documents[path.split("/")[-1]])


def initialized():
    transport = SyntheticHttp()
    fixture = probe.initialize_fixture(transport, owned_fresh_workspace=True, source_identity=SOURCE)
    return transport, fixture


def test_initializer_backup_before_explicit_cas_discard_and_retains_optional_fields():
    transport, fixture = initialized()
    assert fixture["installed_ui"] == "NOT_EXECUTED"
    assert fixture["initialization"] == "SYNTHETIC_INITIALIZATION"
    assert transport.backup_state == fixture["journal_backup_state"]
    assert len(transport.backup_state["drafts"]) == 2
    assert transport.read["state"]["drafts"] == {}
    assert "pending_jobs" in fixture["clean_state"]
    assert fixture["current_a"]["version"] == 2
    assert fixture["drafts"][fixture["documents"]["A"]["document_id"]]["base_version"] == 1
    assert [call[0] for call in transport.calls if call[1] == probe.ROUTE] == ["GET", "PUT", "PUT", "GET"]


def test_existing_workspace_refused_before_mutation():
    transport = SyntheticHttp()
    transport.documents["private"] = {"document_id": "private"}
    with pytest.raises(AssertionError):
        probe.initialize_fixture(transport, owned_fresh_workspace=True, source_identity=SOURCE)
    assert all(call[0] == "GET" for call in transport.calls)


def test_live_discard_cas_refusal_is_not_bypassed():
    transport = SyntheticHttp()
    original = transport.__call__
    writes = []
    def refused(method, path, body, expected):
        if method == "PUT" and path == probe.ROUTE:
            writes.append(body)
            if len(writes) == 2:
                raise AssertionError("actual Core CAS rejection")
        return original(method, path, body, expected)
    with pytest.raises(AssertionError, match="CAS rejection"):
        probe.initialize_fixture(refused, owned_fresh_workspace=True, source_identity=SOURCE)
    assert len(writes) == 2 and len(transport.read["state"]["drafts"]) == 2


@pytest.mark.parametrize("field,value", [("workspace_id", "other"), ("restore_epoch", "wrong"),
    ("draft_digests", {}), ("recovery_requires_confirmation", True)])
def test_journal_identity_or_digest_mismatch_rejected(field, value):
    transport, fixture = initialized()
    read = copy.deepcopy(transport.read)
    read["state"]["drafts"] = fixture["drafts"]
    read["draft_digests"] = {key: "f" * 64 for key in fixture["drafts"]}
    read[field] = value
    with pytest.raises(AssertionError):
        probe.assert_journal(read, fixture["drafts"], "owned", "before")


@pytest.mark.parametrize("field,value", [("version", 4), ("document_id", "different"),
    ("source_id", "different-source"), ("editor_json", probe.editor("wrong", "owned-conflict-A"))])
def test_save_readback_wrong_identity_version_or_body_rejected(field, value):
    _, fixture = initialized()
    original = fixture["documents"]["A"]
    body = fixture["drafts"][original["document_id"]]["editor_json"]
    actual = {**original, "version": 3, "editor_json": body}
    actual[field] = value
    with pytest.raises(AssertionError):
        probe.assert_document(actual, original, 3, body)


def test_ui_bridge_rejects_all_mutations_before_transport():
    calls = []
    read = probe.readonly(lambda *args: calls.append(args))
    for operation in ("document_draft", "ui_state_write", "ui_state_recover", "workspace_backup"):
        with pytest.raises(AssertionError, match="forbids"):
            read(operation, {})
    assert calls == []


def test_installed_source_drift_rejected_before_any_ui_action():
    _, fixture = initialized()
    with pytest.raises(AssertionError, match="baseline drift"):
        probe.run_ui(fixture, ui=None, bridge=None, js=None, wait=None, navigate=None,
            accept_navigation_alert=None, restart=None, screenshot=None,
            host_identity={"installed": True, "source": {"commit": "other"}}, verify_source=None)


@pytest.mark.parametrize("field,value", [("normal_exit", False), ("exit_code", 1),
    ("new_pid", 11), ("new_session", "old"), ("new_portable_root", "other")])
def test_restart_requires_normal_full_exit_fresh_session_same_owned_root(field, value):
    receipt = {"normal_exit": True, "exit_code": 0, "old_pid": 11, "new_pid": 12,
               "old_session": "old", "new_session": "new",
               "old_portable_root": "owned-data", "new_portable_root": "owned-data"}
    probe.assert_restart(receipt)
    receipt[field] = value
    with pytest.raises(AssertionError):
        probe.assert_restart(receipt)


def test_simulated_ui_adapter_preserves_B_and_separates_fixture_from_real_UI_evidence(monkeypatch):
    transport, fixture = initialized()
    observed = copy.deepcopy(transport.read)
    docs = copy.deepcopy(transport.documents)
    a, b = (fixture['documents'][key] for key in ('A', 'B'))
    active = {'document': a}
    actions = []
    comparisons = {'原基准': a['editor_json'], '当前已保存': fixture['current_a']['editor_json'],
                   '我的草稿': fixture['drafts'][a['document_id']]['editor_json']}
    class Controls:
        def click(self, label, scope=''):
            actions.append(('trusted_click_contract', label, scope))
            if label == '确认恢复整个工作区':
                observed.update(restore_epoch='restored', recovery_requires_confirmation=True,
                    recovery_candidates=copy.deepcopy(fixture['journal_backup_state']))
            if label == '保留恢复候选':
                observed.update(state=copy.deepcopy(observed['recovery_candidates']),
                    recovery_requires_confirmation=False, recovery_candidates=None,
                    draft_digests={key:'f'*64 for key in fixture['drafts']})
            if label == '明确保留本稿并按已比较版本保存':
                docs[a['document_id']] = {**docs[a['document_id']], 'version':3,
                    'editor_json':copy.deepcopy(comparisons['我的草稿'])}
                del observed['state']['drafts'][a['document_id']]
                del observed['draft_digests'][a['document_id']]
        def click_selector(self, selector, using):
            actions.append(('trusted_element_contract', selector, using))
            for document in (a, b):
                if '打开文档 ' + document['title'] in selector:
                    active['document'] = document
    def bridge(operation, payload):
        actions.append(('readonly_bridge', operation))
        if operation == 'ui_state_read': return copy.deepcopy(observed)
        if operation == 'workspace_backups': return {'backups':[fixture['backup']]}
        if operation == 'document_get': return copy.deepcopy(docs[payload['document_id']])
        if operation == 'document_version':
            return copy.deepcopy({1:a,2:fixture['current_a'],3:docs[a['document_id']]}[payload['version']])
        raise AssertionError(operation)
    def js(script):
        import json
        if script == probe.READER_DRAFT_OBSERVATION:
            document = active['document']
            return {'page': '03', 'reader_count': 1, 'heading_count': 1, 'editor_count': 1,
                    'title': document['title'],
                    'text': fixture['drafts'][document['document_id']]['editor_json']['content'][0]['content'][0]['text']}
        if 'document-snapshot-text' in script:
            selector = json.loads(script.split("document.querySelector(", 1)[1].rsplit(").textContent", 1)[0])
            return next(value['content'][0]['content'][0]['text'] for label,value in comparisons.items() if label in selector)
        if 'diagnostic-console' in script:
            label = json.loads(script.split('startsWith(', 1)[1].split('))', 1)[0]).removesuffix(' · ')
            if label == '备份详细信息':
                return [json.dumps({'backup': fixture['backup']})]
            return [json.dumps(comparisons[label.removesuffix('结构记录')])]
        return fixture['drafts'][b['document_id']]['editor_json']['content'][0]['content'][0]['text']
    def restart():
        actions.append(('normal_restart_contract',))
        return {'normal_exit':True,'exit_code':0,'old_pid':11,'new_pid':12,
                'old_session':'old','new_session':'new','old_portable_root':'owned','new_portable_root':'owned'}
    def poll_once(read, operation, payload, predicate):
        value=read(operation,payload)
        assert predicate(value)
        return value
    monkeypatch.setattr(probe,'poll',poll_once)
    monkeypatch.setattr(probe,'open_backup_tab',lambda ui:actions.append(('trusted_current_backup_tab_contract',)))
    report=probe.run_ui(fixture, ui=Controls(), bridge=bridge, js=js,
        wait=lambda script: actions.append(('observation_only_wait', script)),
        navigate=lambda page: actions.append(('trusted_sidebar_alert_contract',page)),
        accept_navigation_alert=lambda: actions.append(('native_alert_contract',)),
        restart=restart, screenshot=lambda name: actions.append(('screenshot',name)),
        host_identity={'installed':True,'source':SOURCE}, verify_source=lambda:SOURCE)
    # This is a SIMULATED adapter test, never an actual installed receipt.
    assert report['saved_a']['version']==3 and report['remaining_b']=={b['document_id']:fixture['drafts'][b['document_id']]}
    assert report['owner_acceptance']=='NOT_EXECUTED'
    labels=[action[1] for action in actions if action[0]=='trusted_click_contract']
    assert actions.index(('trusted_current_backup_tab_contract',)) < next(i for i,a in enumerate(actions) if a[:2]==('trusted_click_contract','刷新备份列表'))
    assert labels.index('刷新备份列表') < labels.index('检查此备份') < labels.index('确认恢复整个工作区')
    exact_row = next(action[2] for action in actions if action[:2] == ('trusted_click_contract','检查此备份'))
    assert exact_row.endswith('li[strong="备份 · 尾号 dddddddd"]')
    assert ('trusted_element_contract', exact_row + "//button[@data-diagnostic-label='备份详细信息']", 'xpath') in actions
    assert labels.index('保留恢复候选') < labels.index('保存草稿') < labels.index('读取当前版本并比较（保留草稿）')
    assert labels.count('明确保留本稿并按已比较版本保存')==1
    assert actions.count(('trusted_element_contract','.diagnostic-center button[aria-label="关闭系统与诊断"]','css selector')) == 4
    assert all(action[1] in probe.READS for action in actions if action[0]=='readonly_bridge')
    assert docs[b['document_id']]==b
    assert len(report['reader_observations']) == 2
    assert all(item['status'] == 'PASS' and item['samples'] == 2 for item in report['reader_observations'])


def test_reader_hydration_observation_uses_current_visible_page_and_reader():
    # Actual observer JS against the current App marker, not a parallel page ID.
    import json
    import re
    from tests.dom_harness import evaluate
    app = (PATH.parents[2] / 'frontend/src/app/App.tsx').read_text(encoding='utf-8')
    marker = re.search(r'<div\b[^>]*\bdata-current-page-id=\{uiPageId \?\? ""\}[^>]*>', app)
    assert marker, 'Current App page identity contract changed; update this DOM fixture explicitly'
    opening = marker.group(0).replace('className=', 'class=')
    editor = '<section aria-label="文档草稿编辑器"><div role="textbox" aria-label="文档草稿">B exact\n draft </div></section>'
    old_heading = '<header class="stitch-reader-heading"><h2>Document B</h2></header>'
    title = '<header class="tide-reader-title"><div>独立文档 · V1</div><h2>Document B</h2></header>'
    opening_reader = '<section aria-label="阅读与编辑文档视图">'
    reader = opening_reader + old_heading + editor + '</section>'
    current = opening_reader + '<article aria-label="文档正文与编辑">' + title + editor + '</article></section>'
    for page, body, count in [('03', reader, 1), ('03', current, 1), ('02', reader, 1), ('03', '', 0),
                              ('03', '<aside hidden>' + reader + '</aside>', 0), ('03', reader + reader, 2),
                              ('03', '<aside hidden>' + reader + '</aside>' + current, 1)]:
        markup = opening.replace('{uiPageId ?? ""}', json.dumps(page)) + '</div>' + body
        observed = evaluate(probe.READER_DRAFT_OBSERVATION, markup)
        assert observed['page'] == page and observed['reader_count'] == count
        assert observed['text'] == ('B exact\n draft ' if count == 1 else None)
        assert observed['heading_count'] == (1 if count == 1 else 0)
        assert observed['title'] == ('Document B' if count == 1 else None)
    for extra, expected in [(old_heading, 2), ('<aside hidden>' + old_heading + '</aside>', 1)]:
        markup = opening.replace('{uiPageId ?? ""}', '"03"') + '</div>' + current.replace('<article', extra + '<article')
        observed = evaluate(probe.READER_DRAFT_OBSERVATION, markup)
        assert observed['heading_count'] == expected
        assert observed['title'] == ('Document B' if expected == 1 else None)


def test_reader_hydration_wait_preserves_old_A_and_delayed_exact_B_samples(monkeypatch):
    clock = [0.0]
    monkeypatch.setattr(probe.time, 'monotonic', lambda: clock[0])
    monkeypatch.setattr(probe.time, 'sleep', lambda duration: clock.__setitem__(0, clock[0] + duration))
    document = {'document_id': 'B', 'title': 'Document B'}
    def sample(title, text):
        return {'page': '03', 'reader_count': 1, 'heading_count': 1, 'editor_count': 1, 'title': title, 'text': text}
    old_a = sample('Document A', 'A exact')
    expected = 'B exact\n draft '
    final_b = sample('Document B', expected)
    samples = iter([old_a, sample('Document B', 'A exact'), final_b, final_b])
    evidence = []
    assert probe.wait_for_document_draft(lambda _: next(samples), document, expected, evidence) == final_b
    assert evidence[0]['first_sample'] == old_a
    assert evidence[0]['last_sample'] == evidence[0]['final_stable_sample'] == final_b
    assert evidence[0]['samples'] == 4 and evidence[0]['status'] == 'PASS'


@pytest.mark.parametrize('fault', ['wrong_text', 'wrong_title', 'wrong_page', 'duplicate', 'trailing_space'])
def test_reader_hydration_wait_refuses_persistent_wrong_identity_or_nonexact_text(monkeypatch, fault):
    clock = [0.0]
    monkeypatch.setattr(probe.time, 'monotonic', lambda: clock[0])
    monkeypatch.setattr(probe.time, 'sleep', lambda duration: clock.__setitem__(0, clock[0] + duration))
    sample = {'page': '03', 'reader_count': 1, 'heading_count': 1, 'editor_count': 1,
              'title': 'Document B', 'text': 'B exact'}
    key, value = {'wrong_text': ('text', 'A exact'), 'wrong_title': ('title', 'Document A'),
                  'wrong_page': ('page', '02'), 'duplicate': ('editor_count', 2),
                  'trailing_space': ('text', 'B exact ')}[fault]
    sample[key] = value
    evidence = []
    with pytest.raises(TimeoutError, match='exact draft'):
        probe.wait_for_document_draft(lambda _: sample, {'document_id': 'B', 'title': 'Document B'}, 'B exact', evidence, timeout=0.5)
    assert evidence[0]['status'] == 'FAIL' and evidence[0]['final_stable_sample'] is None
    assert evidence[0]['first_sample'] == evidence[0]['last_sample'] == sample


@pytest.mark.parametrize('fault', ['preview', 'content', 'missing', 'duplicate', 'invalid_json'])
def test_comparison_diagnostics_refuses_wrong_or_ambiguous_payload(fault):
    import json
    from types import SimpleNamespace
    content = probe.editor('owned preview', 'owned-block')
    clicks = []
    def js(script):
        if 'document-snapshot-text' in script:
            return 'wrong preview' if fault == 'preview' else 'owned preview'
        assert 'diagnostic-console' in script
        if fault == 'missing':
            return []
        if fault == 'duplicate':
            return [json.dumps(content), json.dumps(content)]
        if fault == 'invalid_json':
            return ['not JSON']
        return [json.dumps(probe.editor('wrong content', 'other-block'))]
    ui = SimpleNamespace(click_selector=lambda *args: clicks.append(args),
                         click=lambda label: clicks.append(label))
    with pytest.raises((AssertionError, json.JSONDecodeError)):
        probe.assert_comparison_snapshot(ui, js, lambda script: None, '原基准', content)
    assert not any('关闭系统与诊断' in str(item) for item in clicks)
    assert not any('明确保留本稿' in str(item) for item in clicks)


@pytest.mark.parametrize('fault', ['id', 'sha', 'missing', 'duplicate', 'invalid_json', 'ambiguous_suffix'])
def test_backup_row_refuses_wrong_or_ambiguous_identity_before_restore(fault):
    import json
    from types import SimpleNamespace
    _, fixture = initialized()
    backup = fixture['backup']
    other = {**backup, 'backup_id': 'a' * 24 + backup['backup_id'][-8:]}
    backups = [backup, other] if fault == 'ambiguous_suffix' else [backup]
    clicks = []
    def js(script):
        assert 'diagnostic-console' in script
        if fault == 'missing': return []
        if fault == 'duplicate': return [json.dumps({'backup': backup})] * 2
        if fault == 'invalid_json': return ['not JSON']
        value = {**backup}
        if fault == 'id': value['backup_id'] = other['backup_id']
        if fault == 'sha': value['sha256'] = 'a' * 64
        return [json.dumps({'backup': value})]
    ui = SimpleNamespace(click_selector=lambda *args: clicks.append(args))
    with pytest.raises((AssertionError, json.JSONDecodeError)):
        probe.backup_row(ui, js, lambda script: None, backup, backups)
    assert not any('关闭系统与诊断' in str(item) or '确认恢复' in str(item) for item in clicks)
    if fault == 'ambiguous_suffix':
        assert clicks == []
