"""SIMULATED probe guard checks. No host, browser, model or business database."""

import ast
import copy
import html
import os
from tests.dom_harness import evaluate, reader_dom
import hashlib
import importlib.util
import json
import shutil
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(os.environ.get("AAOS_PROBE_TEST_ROOT", str(Path(__file__).resolve().parents[1])))


def load_probe():
    path = ROOT / "scripts/probes/aaos01_grouped_owner_loop.py"
    spec = importlib.util.spec_from_file_location("grouped_native_probe_contract", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    contract = module.ai_receipt_contract
    def configured_contract():
        # Restoring patch.dict(os.environ) clears and rewrites every variable.
        # Windows drops empty values on rewrite, breaking inherited Git settings.
        # Substitute the probe's Python view without mutating the process environment.
        with patch.object(module, "os", wraps=os) as scoped_os:
            scoped_os.environ = {**os.environ, "ARCHEAXIS_MACHINE_MODEL": "chosen-local"}
            return contract()
    module.ai_receipt_contract = configured_contract
    return module


def pointer_ready(x=30, y=40):
    return {"hit": True, "disabled": False, "stable": True, "armed": True,
            "count": 1, "point": {"x": x, "y": y}}


def pointer_proof():
    return {"overflow": 0, "events": [
        {"type": kind, "trusted": True, "target": True, "button": 0}
        for kind in ("pointerdown", "pointerup", "click")]}


class GroupedNativeProbeTests(unittest.TestCase):
    def test_model_fixture_does_not_rewrite_the_process_environment(self):
        probe = load_probe()
        with patch.object(os.environ, "clear", side_effect=AssertionError("process environment reset")):
            _, identities = probe.ai_receipt_contract()
        self.assertEqual(identities[0]["model"], "chosen-local")

    def test_restored_original_diagnostic_rejects_wrong_knowledge_body_or_grant(self):
        probe = load_probe()
        grant = {"knowledge_id":"original-k", "purpose":"answer"}
        document = {"document_id":"grant-doc", "version":1, "content_sha256":"a"*64,
                    "editor_json":{"attrs":{"archeaxis_context_grant":grant}}}
        knowledge = {"knowledge_id":"original-k", "body":"original body", "version":"original-k@v1"}
        selection = {"document":document, "grant":grant, "snapshot":probe.grant_snapshot(document), "knowledge":knowledge, "current":True}
        probe.assert_restored_original_selection(selection, document, knowledge)
        for field in ('knowledge_id', 'body'):
            wrong = copy.deepcopy(selection); wrong['knowledge'][field] = 'other'
            with self.assertRaises(AssertionError):
                probe.assert_restored_original_selection(wrong, document, knowledge)
        wrong = copy.deepcopy(selection); wrong['snapshot']['version'] = 2
        with self.assertRaises(AssertionError):
            probe.assert_restored_original_selection(wrong, document, knowledge)

    def test_native_option_click_reveals_select_and_verifies_selection(self):
        probe = load_probe()
        selector = "//select[@id='profile']/option[@value='local']"
        for mode in ('success', 'disabled', 'not_selected', 'wrong_value'):
            commands, reveals, evidence = [], [], []
            def observe(script):
                disabled = ' disabled' if mode == 'disabled' else ''
                selected = bool(commands) and mode != 'not_selected'
                markup = '<select id="profile"' + disabled + '><option value="other">Other</option><option value="local"' + (' selected' if selected else '') + '>Local</option></select>'
                value = evaluate(script, markup)
                if mode == 'wrong_value' and commands:
                    value['parent_value'] = 'other'
                return value
            ui = probe.GroupedUI(observe, lambda _: None, lambda *_: 'option', lambda *args: commands.append(args), evidence)
            with patch.object(ui, 'reveal_selector', lambda value: reveals.append(value)):
                if mode == 'success':
                    ui.click_selector(selector)
                    self.assertEqual(evidence[-1]['action'], 'trusted_native_option_click')
                    self.assertEqual(evidence[-1]['selected_value'], 'local')
                else:
                    with self.assertRaises(AssertionError):
                        ui.click_selector(selector)
                    self.assertFalse(evidence)
            self.assertEqual(reveals, ['(' + selector + ')/ancestor::select[1]'])
            self.assertEqual(commands, [] if mode == 'disabled' else [('option', 'click', {})])

    def test_regular_xpath_button_keeps_pointer_path(self):
        probe = load_probe()
        ui = probe.GroupedUI(lambda _: None, lambda _: None, lambda *_: None, lambda *_: None, [])
        with patch.object(ui, 'click_revealed_selector') as pointer, patch.object(ui, 'click_native_option') as option:
            ui.click_selector("//button[@id='save']")
        pointer.assert_called_once_with("//button[@id='save']")
        option.assert_not_called()

    def test_initial_grouped_review_selects_authored_normal_rating_once(self):
        probe = load_probe()
        tree = ast.parse((ROOT / "scripts/probes/aaos01_grouped_owner_loop.py").read_text(encoding="utf-8"))
        journey = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "run_grouped_loop")
        history_index = next(index for index, node in enumerate(journey.body)
                             if isinstance(node, ast.Assign) and any(isinstance(target, ast.Name) and target.id == "history_before" for target in node.targets))
        selection = ast.Module(body=[journey.body[history_index - 1]], type_ignores=[])
        commands, reveals, evidence = [], [], []

        def observe(script):
            options = '<option value="">选择本次难度</option><option value="1">忘记</option><option value="2">困难</option><option value="3"' + (' selected' if commands else '') + '>一般</option><option value="4">轻松</option>'
            return evaluate(script, '<section aria-label="同对象练习与复习"><section aria-label="练习与复习" data-pinned="true"><label>自评难度 <select aria-label="学习者自评">' + options + '</select></label></section></section>')

        ui = probe.GroupedUI(observe, lambda _: None, lambda *_: "rating-option",
                             lambda *args: commands.append(args), evidence)
        with patch.object(ui, "reveal_selector", lambda value: reveals.append(value)), \
             patch.object(ui, "click_revealed_selector", side_effect=AssertionError("Native rating must use option semantics")):
            exec(compile(selection, "<initial grouped review selection>", "exec"),
                 {"ui": ui, "PINNED_PRACTICE_SCOPE": probe.PINNED_PRACTICE_SCOPE})
        self.assertEqual(commands, [("rating-option", "click", {})])
        self.assertEqual(evidence[-1]["action"], "trusted_native_option_click")
        self.assertEqual(evidence[-1]["selected_value"], "3")
        self.assertEqual(len(reveals), 1)
        self.assertIn("ancestor::select[1]", reveals[0])

    def test_grouped_learning_reads_only_actual_pinned_p11_item_key(self):
        probe = load_probe()
        key = "course:created-course:artifact:actual-lesson"
        actions = []
        from types import SimpleNamespace
        ui = SimpleNamespace(click_revealed_selector=lambda selector: actions.append(("trusted", selector)),
                             open_learning_disclosure=lambda kind: actions.append(("disclosure", kind)))
        def read(script):
            self.assertIn('section[aria-label="同对象练习与复习"]', script)
            self.assertIn('input[readonly]', script)
            return key
        with patch.object(probe, "pinned_practice_disclosure",
                          side_effect=lambda _, title, page: actions.append(("pinned", title, page))):
            self.assertEqual(probe.read_pinned_practice_key(ui, read, lambda script: actions.append(("wait", script))), key)
        self.assertEqual(actions[0], ("trusted", probe.LEARNING_PATH_SCOPE + "//button[contains(concat(' ',normalize-space(@class),' '),' learning-path-primary ') and normalize-space(.)='继续练习']"))
        self.assertIn(("pinned", "练习方式与草稿", "11"), actions)
        self.assertIn(("disclosure", "manual"), actions)
        self.assertEqual([kind for kind, *_ in actions].count("trusted"), 2)
        for invalid in (None, "", "manual:item", "course:missing-artifact"):
            with patch.object(probe, "pinned_practice_disclosure"), self.assertRaises(AssertionError):
                probe.read_pinned_practice_key(ui, lambda _: invalid, lambda _: None)

    def test_grouped_review_title_uses_real_p12_list_and_keeps_original_readback(self):
        probe = load_probe()
        from types import SimpleNamespace
        key = "course:actual:artifact:fixed"
        title = {"display_title": "grouped-owner.txt"}
        assessment = {"item_key": key, "question": "Original question"}
        history = {"item_key": key, "count": 1}
        geometry = {"page": "12", "lists": 1, "count": 1, "label": title["display_title"],
                    "width": 400, "scrollWidth": 398, "clientWidth": 398,
                    "queueWidth": 400, "queueScrollWidth": 400}
        def exercise(fault=None):
            actions, reads = [], []
            measured = dict(geometry)
            if fault == "duplicate": measured["count"] = 2
            if fault == "wrong_title": measured["label"] = key
            if fault == "overflow": measured["scrollWidth"] = 399
            if fault == "wrong_page": measured["page"] = "06"
            ui = SimpleNamespace(click_revealed_selector=lambda selector: actions.append(("click", selector)),
                                 reveal_selector=lambda selector: actions.append(("hit", selector)))
            def read(operation, payload):
                self.assertEqual(payload, {"item_key": key})
                reads.append(operation)
                if operation == "assessment_get": return assessment
                if operation == "learning_history": return {**history, "count": 2} if fault == "changed_history" else history
                self.fail(operation)
            def js(script):
                self.assertIn('section[aria-label="选择练习"]', script)
                self.assertIn("dataset.learningItemKey===key", script)
                return measured
            call = lambda: probe.verify_current_review_list_title(ui, read, js, lambda script: None,
                                                                   key, title, assessment, history)
            if fault:
                with self.assertRaises(AssertionError): call()
                if fault != "changed_history":
                    self.assertEqual([kind for kind, *_ in actions].count("click"), 1)
                    self.assertEqual(reads, [])
            else:
                self.assertEqual(call(), geometry)
                self.assertEqual([kind for kind, *_ in actions], ["click", "hit", "click"])
                self.assertIn("返回练习列表", actions[0][1])
                self.assertEqual(actions[1][1], actions[2][1])
                self.assertIn("@data-learning-item-key=", actions[2][1])
                self.assertNotIn("复习队列", actions[2][1])
                self.assertEqual(reads, ["assessment_get", "learning_history"])
        for fault in (None, "duplicate", "wrong_title", "overflow", "wrong_page", "changed_history"):
            with self.subTest(fault=fault): exercise(fault)

    def test_saved_model_configuration_scope_matches_current_panel_and_rejects_ambiguity(self):
        probe = load_probe()
        panel = '<div class="card"><h2>产品模型与用途绑定</h2><button>读取模型配置</button><p role="status">已读取版本 1</p></div>'
        hidden = '<section hidden>' + panel + '</section>'
        unrelated = '<div><h2>其他配置</h2><p>已读取版本 1</p></div>'
        for markup, expected in [(panel + hidden + unrelated, True), (panel + panel, False),
                                 (hidden + unrelated, False), (panel.replace('已读取版本 1', '读取失败'), False)]:
            with self.subTest(markup=markup):
                self.assertEqual(evaluate(probe.model_configuration_status_observation('已读取版本 1'), markup), expected)
        selector = probe.button_selector('读取模型配置', probe.MODEL_CONFIGURATION_SCOPE)
        script = 'return document.evaluate(' + json.dumps(selector) + ',document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null).snapshotLength;'
        self.assertEqual(evaluate(script, panel + hidden + unrelated), 1)

    def test_saved_binding_probe_refuses_existing_configuration_before_ui_writes(self):
        probe = load_probe()
        class UI:
            def __getattr__(self, name):
                raise AssertionError('Existing workspace must not be edited')
        existing = {'revision': 1, 'profiles': {'owned': {}}, 'bindings': []}
        with self.assertRaisesRegex(AssertionError, 'fresh isolated'):
            probe.save_deep_model_binding(UI(), lambda *a: existing, lambda *a: None, {}, 'aaos-deep-27b-mtp')

    def test_model_advanced_disclosure_opens_by_trusted_summary_and_keeps_open_state(self):
        probe = load_probe()
        for initially_open in (False, True):
            state, clicks, evidence = {"open": initially_open}, [], []
            def observe(script):
                panel = '<div><h2>产品模型与用途绑定</h2><details class="model-advanced" ' + ('open' if state["open"] else '') + '><summary>' + probe.MODEL_ADVANCED_SUMMARY + '</summary><fieldset><label>本地服务地址 <input></label></fieldset></details></div>'
                return evaluate(script, '<main data-current-page-id="19"></main>' + panel + '<aside hidden>' + panel + '</aside>')
            def wait(script):
                self.assertTrue(observe(script), "Disclosure must be open before field interaction")
            def click(selector):
                clicks.append(selector)
                self.assertEqual(selector, probe.MODEL_ADVANCED_DETAILS_SCOPE + '/summary')
                state["open"] = True
            ui = probe.GroupedUI(observe, wait, lambda *_: "node", lambda *_: None, evidence)
            with patch.object(ui, 'click_revealed_selector', click):
                ui.open_model_advanced_configuration()
            self.assertEqual(len(clicks), 0 if initially_open else 1)
            self.assertEqual(evidence[-1]['decision'], 'ALREADY_OPEN' if initially_open else 'OPENED_BY_RENDERED_UI')
            self.assertFalse(evidence[-1]['business_completion'])

    def test_model_advanced_disclosure_rejects_wrong_page_missing_hidden_or_ambiguous_controls(self):
        probe = load_probe()
        panel = '<div><h2>产品模型与用途绑定</h2><details class="model-advanced"><summary>' + probe.MODEL_ADVANCED_SUMMARY + '</summary><input></details></div>'
        for page, markup in [('03', panel), ('19', ''), ('19', '<aside hidden>' + panel + '</aside>'),
                             ('19', panel + panel), ('19', panel.replace(probe.MODEL_ADVANCED_SUMMARY, '其他设置')),
                             ('19', panel.replace('<summary>', '<summary hidden>')),
                             ('19', panel.replace('</details>', '</details><details class="model-advanced"><summary>重复</summary></details>'))]:
            with self.subTest(page=page, markup=markup):
                ui = probe.GroupedUI(lambda script: evaluate(script, '<main data-current-page-id="' + page + '"></main>' + markup), lambda _: None, lambda *_: None, lambda *_: None, [])
                with patch.object(ui, 'click_revealed_selector') as click, self.assertRaisesRegex(AssertionError, 'model advanced disclosure'):
                    ui.open_model_advanced_configuration()
                click.assert_not_called()

    def test_model_advanced_disclosure_refuses_click_that_did_not_open_it(self):
        probe = load_probe()
        ui = probe.GroupedUI(lambda _: {"page": "19", "panels": 1, "count": 1, "summary": True, "open": False, "enabled": False}, lambda _: None, lambda *_: None, lambda *_: None, [])
        with patch.object(ui, 'click_revealed_selector') as click, self.assertRaisesRegex(AssertionError, 'did not open'):
            ui.open_model_advanced_configuration()
        click.assert_called_once_with(probe.MODEL_ADVANCED_DETAILS_SCOPE + '/summary')
        self.assertFalse(ui.evidence)

    def test_model_advanced_disclosure_waits_for_enabled_fields_after_load(self):
        probe = load_probe()
        for fieldset in ('<fieldset disabled><input></fieldset>', '', '<fieldset><input></fieldset><fieldset></fieldset>'):
            markup = '<main data-current-page-id="19"></main><div><h2>产品模型与用途绑定</h2><details class="model-advanced" open><summary>' + probe.MODEL_ADVANCED_SUMMARY + '</summary>' + fieldset + '</details></div>'
            ui = probe.GroupedUI(lambda script: evaluate(script, markup), lambda _: None, lambda *_: None, lambda *_: None, [])
            with self.subTest(fieldset=fieldset), patch.object(ui, 'click_revealed_selector') as click, self.assertRaisesRegex(AssertionError, 'editable fields'):
                ui.open_model_advanced_configuration()
            click.assert_not_called()
            self.assertFalse(ui.evidence)

    def test_saved_binding_waits_for_load_and_opens_advanced_before_all_fields_and_bindings(self, lane="deep"):
        probe = load_probe()
        actions, state = [], {"loaded": False, "open": False, "saved": False}
        before = {"revision": 0, "profiles": {}, "bindings": [], "workspace_id": "isolated", "restore_epoch": "initial"}
        profile = {"endpoint": "http://127.0.0.1:1234/v1", "protocol": "openai", "model": "authorized-model", "credential_ref": None, "max_tokens": 4096, "timeout_s": 120}
        purposes = ("answer", "retest") if lane == "fast" else ("answer", "retest", "material", "companion")
        after = {**before, "revision": 1, "profiles": {"local": profile}, "bindings": [{"purpose": purpose, "lane": lane, "profile_id": "local"} for purpose in purposes]}
        class UI:
            def page(self, page):
                assert page == '19'
            def click_revealed(self, label, scope):
                if label == '读取模型配置':
                    state['loaded'] = True
                else:
                    assert state['open'], 'Advanced action attempted while collapsed'
                if label == '保存配置与用途绑定':
                    state['saved'] = True
                actions.append(label)
            def open_model_advanced_configuration(self):
                assert state['loaded'] and actions[-1] == 'wait_loaded'
                state['open'] = True
                actions.append('advanced_open')
            def type(self, label, value, **_):
                assert state['open'], 'Hidden advanced field must not be typed'
                actions.append(label)
            def reveal_selector(self, selector):
                assert state['open']
                actions.append(selector)
            def click_selector(self, selector):
                assert state['open']
                actions.append(selector)
        def read(operation, args=None):
            if operation == 'model_configuration_get':
                return after if state['saved'] else before
            if operation == 'machine_tasks_list':
                return {"items": [], "next_cursor": None}
            assert operation == 'model_configuration_resolve' and state['saved']
            assert args['body']['lane'] == lane
            return {"purpose": args['body']['purpose'], "lane": lane, "profile_id": "local", "profile": profile, "configuration_revision": 1, "workspace_id": "isolated", "restore_epoch": "initial"}
        def wait(script):
            if script == probe.model_configuration_status_observation('已读取版本 0'):
                actions.append('wait_loaded')
        stage = {}
        probe.save_deep_model_binding(UI(), read, wait, stage, 'authorized-model', purposes, budget=4096, lane=lane)
        self.assertLess(actions.index('advanced_open'), actions.index('本地服务地址'))
        self.assertEqual(stage['saved_deep_binding']['configuration'], after)
        self.assertEqual(stage['saved_deep_binding']['configuration_inference_calls'], 0)
        for purpose in purposes:
            label = {"answer": "AI 回答", "retest": "AI 复测", "material": "材料问答", "companion": "日常陪伴"}[purpose]
            expected = label + (" / 快速" if lane == "fast" else " / 深度")
            self.assertTrue(any(expected in action for action in actions))

    def test_fast_binding_uses_formal_ui_and_matching_resolved_profile(self):
        self.test_saved_binding_waits_for_load_and_opens_advanced_before_all_fields_and_bindings(lane="fast")

    def test_saved_binding_receipt_rejects_stale_purpose_profile_epoch_or_budget(self):
        probe = load_probe()
        resolved = {'schema': 'archeaxis.resolved-model/v1', 'configuration_revision': 1,
                    'configuration_sha256': 'a'*64, 'workspace_id': 'w', 'restore_epoch': 'initial',
                    'purpose': 'answer', 'lane': 'deep', 'profile_id': 'local',
                    'profile': {'model': 'aaos-deep-27b-mtp', 'endpoint': 'http://127.0.0.1:1234/v1',
                                'protocol': 'openai', 'max_tokens': 1024, 'timeout_s': 120, 'credential_ref': None}}
        saved = {'resolved': {'answer': resolved}}
        value = {'request': {'model_configuration': resolved, 'resolved_model': resolved,
                            'model': resolved['profile']['model'], 'max_tokens': 1024, 'timeout_s': 120}}
        probe.assert_saved_model_request(value, saved, 'answer')
        for key, wrong in [('purpose', 'retest'), ('lane', 'fast'), ('configuration_revision', 0), ('restore_epoch', 'old'),
                           ('profile_id', 'other'), ('configuration_sha256', 'b'*64)]:
            bad = copy.deepcopy(value); bad['request']['model_configuration'][key] = wrong
            with self.subTest(key=key), self.assertRaises(AssertionError):
                probe.assert_saved_model_request(bad, saved, 'answer')
        bad = copy.deepcopy(value); bad['request']['max_tokens'] = 2048
        with self.assertRaises(AssertionError): probe.assert_saved_model_request(bad, saved, 'answer')

    def test_saved_binding_budget_accepts_matching_profile_and_rejects_mismatch(self):
        probe = load_probe()
        for purpose in ("answer", "retest"):
            for budget in (1024, 2048, 4096):
                resolved = {"purpose": purpose, "lane": "deep",
                            "profile": {"model": "authorized-model", "max_tokens": budget, "timeout_s": 120}}
                saved = {"resolved": {purpose: copy.deepcopy(resolved)}}
                request = {"model_configuration": copy.deepcopy(resolved), "model": "authorized-model",
                           "max_tokens": budget, "timeout_s": 120}
                value = {"request": request}
                if purpose == "retest":
                    value["execution_request"] = {"resolved_model": copy.deepcopy(resolved)}
                else:
                    request["resolved_model"] = copy.deepcopy(resolved)
                with self.subTest(purpose=purpose, budget=budget):
                    probe.assert_saved_model_request(value, saved, purpose)
                    wrong = copy.deepcopy(value)
                    wrong["request"]["max_tokens"] = 2048 if budget == 1024 else 1024
                    with self.assertRaises(AssertionError):
                        probe.assert_saved_model_request(wrong, saved, purpose)

    def test_saved_binding_rejects_unsupported_probe_budget_before_io(self):
        probe = load_probe()
        def no_io(*args):
            raise RuntimeError("Unexpected product IO")
        for budget in (None, True, 0, 1025, 8192):
            with self.subTest(budget=budget), self.assertRaisesRegex(AssertionError, "Unsupported probe output budget"):
                probe.save_deep_model_binding(None, no_io, no_io, {}, "authorized-model", budget=budget)

    def test_saved_binding_retest_requires_executor_binding_not_only_request_selection(self):
        probe = load_probe()
        resolved = {'purpose':'retest','lane':'deep','profile':{'model':'aaos-deep-27b-mtp','max_tokens':1024,'timeout_s':120}}
        saved = {'resolved':{'retest':resolved}}
        value = {'request':{'model_configuration':resolved,'model':'aaos-deep-27b-mtp','max_tokens':1024,'timeout_s':120},
                 'execution_request':{'resolved_model':resolved}}
        probe.assert_saved_model_request(value, saved, 'retest')
        wrong = copy.deepcopy(value); wrong['execution_request']['resolved_model']['lane'] = 'fast'
        with self.assertRaises(AssertionError): probe.assert_saved_model_request(wrong, saved, 'retest')

    def test_saved_configuration_reopen_allows_only_current_restore_epoch_change(self):
        probe = load_probe()
        saved = {'schema':'archeaxis.model-configuration/v1','revision':1,'profiles':{'local':{'model':'selected'}},
                 'bindings':[{'purpose':'answer','lane':'deep','profile_id':'local'}], 'workspace_id':'w','restore_epoch':'initial'}
        class UI:
            def page(self, *_): pass
            def click_revealed(self, *_): pass
        for restored in (False, True):
            current = {**copy.deepcopy(saved),'restore_epoch':'restored' if restored else 'initial'}
            def read(op, *_): return current if op == 'model_configuration_get' else {'restore_epoch':'restored'}
            stage = {'saved_deep_binding':{'configuration':saved}}
            probe.read_saved_model_configuration(UI(), read, lambda *_:None, stage, restored=restored)
            for field in ('revision','profiles','bindings','workspace_id','restore_epoch'):
                bad = {**current,field:'wrong'}
                def bad_read(op, *_): return bad if op == 'model_configuration_get' else {'restore_epoch':'restored'}
                with self.subTest(restored=restored,field=field), self.assertRaises(AssertionError):
                    probe.read_saved_model_configuration(UI(),bad_read,lambda *_:None,stage,restored=restored)

    def test_fast_saved_resolution_cold_and_restore_identity_fences(self):
        probe = load_probe()
        profile = {'endpoint':'http://127.0.0.1:1234/v1','protocol':'openai','model':'authorized-fast',
                   'credential_ref':None,'max_tokens':2048,'timeout_s':120}
        saved = {'schema':'archeaxis.model-configuration/v1','revision':1,'profiles':{'local':profile},
                 'bindings':[{'purpose':'answer','lane':'fast','profile_id':'local'}],
                 'workspace_id':'isolated','restore_epoch':'initial'}
        resolution = {'schema':'archeaxis.resolved-model/v1','workspace_id':'isolated','restore_epoch':'initial',
                      'configuration_revision':1,'configuration_sha256':'a'*64,'purpose':'answer',
                      'lane':'fast','profile_id':'local','profile':profile}
        class UI:
            def page(self, *_): pass
            def click_revealed(self, *_): pass
        def exercise(restored, mutation=None):
            current = copy.deepcopy(saved)
            resolved = copy.deepcopy(resolution)
            if restored:
                current['restore_epoch'] = resolved['restore_epoch'] = 'restored'
                resolved['configuration_sha256'] = 'b'*64
            if mutation:
                mutation(resolved)
            def read(operation, payload=None):
                if operation == 'model_configuration_get': return current
                if operation == 'ui_state_read': return {'restore_epoch':'restored'}
                self.assertEqual(operation, 'model_configuration_resolve')
                self.assertEqual(payload, {'body':{'purpose':'answer','lane':'fast'}})
                return resolved
            stage = {'saved_deep_binding':{'lane':'fast','configuration':saved,'resolved':{'answer':resolution}}}
            probe.read_saved_model_configuration(UI(),read,lambda *_:None,stage,restored=restored)
            key = 'restore_readback' if restored else 'cold_reopen'
            self.assertEqual(stage['saved_deep_binding'][key]['resolved']['answer'], resolved)
        for restored in (False, True):
            with self.subTest(restored=restored, mutation='none'):
                exercise(restored)
            for field, wrong in [('configuration_revision',2),('purpose','retest'),('lane','deep'),
                                 ('profile_id','other'),('workspace_id','other'),('restore_epoch','stale'),
                                 ('schema','unknown')]:
                with self.subTest(restored=restored,field=field), self.assertRaises(AssertionError):
                    exercise(restored, lambda value, field=field, wrong=wrong: value.update({field:wrong}))
            for field, wrong in [('model','different'),('max_tokens',4096),('timeout_s',60),
                                 ('endpoint','http://127.0.0.1:9999/v1'),('credential_ref','changed')]:
                with self.subTest(restored=restored,profile_field=field), self.assertRaises(AssertionError):
                    exercise(restored, lambda value, field=field, wrong=wrong: value['profile'].update({field:wrong}))
        for digest in ('a'*64, 'invalid'):
            with self.subTest(restored=True,digest=digest), self.assertRaises(AssertionError):
                exercise(True, lambda value, digest=digest: value.update(configuration_sha256=digest))
        with self.assertRaises(AssertionError):
            exercise(False, lambda value: value.update(configuration_sha256='b'*64))

    def test_restore_refusal_digest_binds_current_saved_model_and_effective_budget(self):
        probe = load_probe()
        document = {'document_id':'d','version':1,'content_sha256':'a'*64,
                    'editor_json':{'attrs':{'archeaxis_context_grant':{'purpose':'p'}}}}
        binding = {'purpose':'answer','lane':'deep','restore_epoch':'restored',
                   'profile':{'model':'aaos-deep-27b-mtp','max_tokens':1024,'timeout_s':120}}
        request = {'operation':'answer','request':{'knowledge_id':'k','question':'q','max_tokens':1024,'timeout_s':120,
                   'context_grant':probe.grant_snapshot(document),'asset_context_grant':None,'client_request_id':'machine_new',
                   'retest_of':None,'model':'aaos-deep-27b-mtp','model_configuration':binding}}
        receipt = {'schema':'archeaxis.context-admission-refusal/v1','reason_code':'RESTORED_GRANT_FENCED',
                   'execution_state':'NOT_EXECUTED','execution_scope':'CURRENT_INVOCATION','prior_request_execution':'UNVERIFIED',
                   'answer_published':False,'operation':'answer','knowledge_id':'k','retest_of':None,
                   'client_request_id':'machine_new','grant':{k:document[k] for k in ('document_id','version','content_sha256')},
                   'request_sha256':hashlib.sha256(json.dumps(request,sort_keys=True,separators=(',',':')).encode()).hexdigest()}
        probe.restored_admission_receipt(receipt,document,'k','q',binding)
        for key, value in [('max_tokens',2048),('model','other')]:
            wrong = copy.deepcopy(binding); wrong['profile'][key] = value
            with self.subTest(key=key), self.assertRaises(AssertionError):
                probe.restored_admission_receipt(receipt,document,'k','q',wrong)
        with self.assertRaises(AssertionError): probe.restored_admission_receipt(receipt,document,'k','q')

    def test_inventory_retries_only_reads_and_retains_failure_observations(self):
        probe = load_probe()
        for succeed in (True, False):
            texts = iter(["清单读取未确认；模型数量与可用性未知。"] * 2 +
                         ["清单已读取，共 6 项；声明模型已列出。" if succeed else "清单读取未确认；模型数量与可用性未知。"])
            clicks, proof = [], {}
            class UI:
                def click_revealed(self, label, clicks=clicks):
                    clicks.append(label)
                def js(self, script, texts=texts):
                    return next(texts)
            with self.subTest(succeed=succeed), patch.object(probe.time, "sleep", lambda _: None):
                if succeed:
                    self.assertIn("共 6 项", probe.read_local_model_inventory(UI(), lambda *a, **kw: None, proof, "initial"))
                else:
                    with self.assertRaisesRegex(AssertionError, "remains unverified"):
                        probe.read_local_model_inventory(UI(), lambda *a, **kw: None, proof, "initial")
            self.assertEqual(clicks, ["探测本地模型清单"] * 3)
            self.assertEqual(len(proof["inventory_observations"]), 3)
            self.assertTrue(all(row["inference_retried"] is False for row in proof["inventory_observations"]))

    def test_reveal_observer_scrolls_horizontal_table_but_refuses_hidden_overflow(self):
        probe = load_probe()
        scripts = []
        def js(script):
            scripts.append(script)
            return {"ready": True, "disabled": False}
        probe.GroupedUI(js, lambda _: None, lambda *_: "node", lambda *_: None, []).reveal_selector("//button")
        harness = r"""
const nav={parentElement:null,clientLeft:0,clientTop:0,clientWidth:217,clientHeight:400,
 scrollWidth:500,scrollHeight:400,scrollLeft:0,scrollTop:0,
 getBoundingClientRect:()=>({left:322,right:539,top:100,bottom:500})};
const target={parentElement:nav,matches:()=>false,closest:()=>null,getBoundingClientRect:()=>({left:640,right:688,top:200,bottom:240,width:48,height:40}),contains:n=>n===target};
nav.contains=n=>n===nav||n===target;
const innerWidth=1000,innerHeight=700;
const document={evaluate:()=>({singleNodeValue:target}),elementFromPoint:x=>x>=322&&x<539?nav:null};
const XPathResult={FIRST_ORDERED_NODE_TYPE:1};
let overflow='auto';const getComputedStyle=()=>({overflowX:overflow,overflowY:'auto'});
const observe=new Function('document','XPathResult','innerWidth','innerHeight','getComputedStyle',SOURCE);
const observeNow=()=>observe(document,XPathResult,innerWidth,innerHeight,getComputedStyle);
const scroll=observeNow();overflow='hidden';const hidden=observeNow();
console.log(JSON.stringify({scroll,hidden}));
""".replace("SOURCE", json.dumps(scripts[0]))
        result = subprocess.run([shutil.which("node") or "node", "-e", harness], capture_output=True, text=True, check=True)
        proof = json.loads(result.stdout)
        self.assertEqual(proof["scroll"]["wheel"]["deltaX"], 240)
        self.assertEqual(proof["scroll"]["wheel"]["deltaY"], 0)
        self.assertNotIn("wheel", proof["hidden"])

    def test_pinned_question_separates_exact_text_from_one_identified_status_cue(self):
        script = "const Node=document.defaultView.Node;" + load_probe().PINNED_QUESTION_JS
        script += "return [...document.querySelectorAll('p')].map(questionText);"
        cue = '<span class="practice-save-cue" aria-hidden="true">已保存</span>'
        observed = evaluate(script, f'<p>原题</p><p>原题{cue}</p><p>原题{cue}{cue}</p>'
                            '<p>原题<span>相似提示</span></p><p>原题已保存</p>')
        self.assertEqual(observed, ["原题", "原题", None, None, "原题已保存"])

    def test_reveal_fractional_clip_edge_uses_real_wheel_and_keeps_hit_requirement(self):
        probe = load_probe()
        scripts = []
        probe.GroupedUI(lambda script: scripts.append(script) or {"ready": True, "disabled": False},
                        lambda _: None, lambda *_: "node", lambda *_: None, []).reveal_selector("//button")
        harness = r"""
const observe=new Function('document','XPathResult','innerWidth','innerHeight','getComputedStyle',SOURCE);
const result={};
for(const scene of ['bottom','top','blocked','at-end','hidden','disabled','hit','sticky']){
 let cy=scene==='top'?181.3:scene==='blocked'?600:scene==='sticky'?900:957.1;
 const panel={parentElement:null,clientLeft:0,clientTop:0,clientWidth:1171,clientHeight:776,
  scrollWidth:1171,scrollHeight:2000,scrollLeft:0,scrollTop:scene==='at-end'?1224:400,
  getBoundingClientRect:()=>({left:82,right:1253,top:181.2,bottom:957.2})};
 const target={parentElement:panel,matches:()=>scene==='disabled',closest:()=>null,
  getBoundingClientRect:()=>({left:100,right:250,top:cy-20,bottom:cy+20,width:150,height:40}),contains:n=>n===target};
 panel.contains=n=>n===panel||n===target;
 const main={};
 const document={evaluate:()=>({singleNodeValue:target}),elementFromPoint:(x,y)=>{
  if(scene==='sticky'&&y>880)return {closest:s=>s==='.document-save-status'?main:null};
  if(x===175&&Math.abs(y-cy)<1e-6)return scene==='hit'||(scene!=='blocked'&&cy>182.2&&cy<956.2)?target:main;
  return y>181.2&&y<957.2?panel:main;
 }};
 const getComputedStyle=()=>({overflowX:'visible',overflowY:scene==='hidden'?'hidden':'auto'});
 const read=()=>observe(document,{FIRST_ORDERED_NODE_TYPE:1},1920,1080,getComputedStyle);
 const before=read();
 if(before.wheel){cy-=before.wheel.deltaY;panel.scrollTop+=before.wheel.deltaY;}
 result[scene]={before,after:read()};
}
console.log(JSON.stringify(result));
""".replace("SOURCE", json.dumps(scripts[0]))
        result = subprocess.run([shutil.which("node") or "node", "-e", harness], capture_output=True, text=True, check=True)
        proof = json.loads(result.stdout)
        for scene, direction in (("bottom", 240), ("top", -240), ("sticky", 240)):
            self.assertFalse(proof[scene]["before"]["ready"])
            self.assertEqual(proof[scene]["before"]["wheel"]["deltaY"], direction)
            self.assertTrue(proof[scene]["after"]["ready"])
        for scene in ("blocked", "at-end", "hidden", "disabled"):
            self.assertFalse(proof[scene]["before"]["ready"])
            self.assertNotIn("wheel", proof[scene]["before"])
        self.assertTrue(proof["hit"]["before"]["ready"])
        self.assertNotIn("wheel", proof["hit"]["before"])

    def test_reveal_outer_split_host_avoids_nested_wheel_interception(self):
        probe = load_probe()
        scripts = []
        probe.GroupedUI(lambda script: scripts.append(script) or {"ready": True, "disabled": False},
                        lambda _: None, lambda *_: "node", lambda *_: None, []).reveal_selector("//button")
        # Same scroll/clip arrangement as the failed synthetic split Dock: outer host
        # is at scrollTop=797, the document is above the viewport, its sibling
        # inspector at its own top intercepts the host-center wheel.
        harness = r"""
const observe=new Function('document','XPathResult','innerWidth','innerHeight','getComputedStyle',SOURCE);
const result={};
for(const scene of ['contained-at-top','scrollable-sibling','autochain-at-top','fully-covered']){
 const host={parentElement:null,clientLeft:0,clientTop:0,clientWidth:625,clientHeight:677,
  scrollWidth:625,scrollHeight:1474,scrollLeft:0,scrollTop:797,
  getBoundingClientRect:()=>({left:0,right:640,top:123,bottom:800})};
 const body={parentElement:host,clientLeft:0,clientTop:0,clientWidth:548,clientHeight:526,
  scrollWidth:548,scrollHeight:1997,scrollLeft:0,scrollTop:0,
  getBoundingClientRect:()=>({left:41,right:599,top:-319+797-host.scrollTop,bottom:207+797-host.scrollTop})};
 const target={parentElement:body,matches:()=>false,closest:()=>null,contains:n=>n===target,
  getBoundingClientRect:()=>({left:41,right:585,top:-319+797-host.scrollTop,bottom:-279+797-host.scrollTop,width:544,height:40})};
 const inspector={parentElement:host,clientLeft:0,clientTop:0,clientWidth:548,clientHeight:497,
  scrollWidth:548,scrollHeight:625,scrollLeft:0,scrollTop:scene==='scrollable-sibling'?40:0};
 host.contains=n=>[host,body,target,inspector].includes(n);body.contains=n=>[body,target].includes(n);
 const getComputedStyle=n=>({overflowX:'visible',overflowY:'auto',
  overscrollBehaviorY:n===inspector&&scene!=='scrollable-sibling'&&scene!=='autochain-at-top'?'contain':'auto'});
 const document={evaluate:()=>({singleNodeValue:target}),elementFromPoint:(x,y)=>{
  const b=target.getBoundingClientRect();
  if(x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom&&y>=123)return target;
  if(scene==='fully-covered'||(x>=41&&x<=599&&y>=286))return inspector;
  return host;
 }};
 const read=()=>observe(document,{FIRST_ORDERED_NODE_TYPE:1},1280,800,getComputedStyle);
 const first=read();
 const actions=[];
 for(let i=0;i<5;i++){
  const v=read();if(!v.wheel)break;
  const origin=document.elementFromPoint(v.wheel.x,v.wheel.y);
  actions.push(origin===inspector?'inspector':'host');
  if(origin===host||(origin===inspector&&scene==='autochain-at-top'))
   host.scrollTop=Math.max(0,host.scrollTop+v.wheel.deltaY);
 }
 result[scene]={first,after:read(),actions,hostY:host.scrollTop,inspectorY:inspector.scrollTop};
}
console.log(JSON.stringify(result));
""".replace("SOURCE", json.dumps(scripts[0]))
        result = subprocess.run([shutil.which("node") or "node", "-e", harness], capture_output=True, text=True, check=True)
        proof = json.loads(result.stdout)
        for scene in ("contained-at-top", "scrollable-sibling", "autochain-at-top"):
            self.assertEqual(proof[scene]["first"]["wheel"]["deltaY"], -240)
            self.assertTrue(proof[scene]["after"]["ready"], proof[scene])
            self.assertLess(proof[scene]["hostY"], 797)
        for scene in ("contained-at-top", "scrollable-sibling"):
            self.assertLess(proof[scene]["first"]["wheel"]["x"], 41)
            self.assertEqual(set(proof[scene]["actions"]), {"host"})
        self.assertEqual(proof["scrollable-sibling"]["inspectorY"], 40)
        self.assertEqual(proof["autochain-at-top"]["first"]["wheel"]["x"], 320)
        self.assertFalse(proof["fully-covered"]["first"]["ready"])
        self.assertNotIn("wheel", proof["fully-covered"]["first"])
        self.assertEqual(proof["fully-covered"]["actions"], [])
        self.assertEqual(proof["fully-covered"]["hostY"], 797)

    def test_pointer_observer_reads_semantic_page_identity_instead_of_old_title(self):
        probe = load_probe()
        scripts = []
        trace = {"events": [{"type": kind, "phase": "capture", "trusted": True, "targetPage": "06"}
                            for kind in ("pointerdown", "pointerup", "click")],
                 "samples": [{"phase": "click+1000", "hashPage": "06", "renderPage": "06", "currentPages": ["06"]}]}
        def js(script):
            scripts.append(script)
            return trace if script.startswith("return {events:") else None
        ui = probe.GroupedUI(js, lambda _: None, lambda *_: "node", lambda *_: None, [])
        ui.pointer_page("06")
        # Execute the actual observer against the current semantic DOM contract.
        # The obsolete display label deliberately disagrees with the rendered ID.
        harness = """
const button={dataset:{pageId:'06'},getBoundingClientRect:()=>({x:0,y:0,width:40,height:20})};
const root={querySelectorAll:()=>[button]};
const document={querySelector:s=>s==='.stitch-workspace-dock'?root:s==='.ui-page-heading'?{dataset:{currentPageId:'06'}}:s==='.ui-page-heading small'?{textContent:'UI / 20'}:s.includes('button')?button:null};
const location={hash:'#page=06'},window={addEventListener:()=>{},removeEventListener:()=>{}};
eval(OBSERVER);
console.log(JSON.stringify(window.__aaosNavPointerProbe.samples[0]));
""".replace("OBSERVER", json.dumps(scripts[0]))
        result = subprocess.run([shutil.which("node") or "node", "-e", harness], capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(result.stdout)["renderPage"], "06")

    def test_revealed_click_is_one_pointer_click_after_hit_testing(self):
        probe = load_probe()
        commands, evidence = [], []
        values = iter([{"ready":True,"disabled":False,"point":{"x":30,"y":40}}, pointer_ready(), pointer_proof()])
        ui = probe.GroupedUI(lambda _:next(values), lambda _:None,
            lambda *_:"node", lambda *args:commands.append(args), evidence)
        ui.click_revealed_selector("//button[@id='target']")
        self.assertEqual(commands, [(None,"pointer_click",{"x":30,"y":40})])
        self.assertIs(evidence[-1]["disabled"], False)

    def test_revealed_click_refuses_native_fieldset_and_aria_disabled_targets(self):
        probe = load_probe()
        for markup in [
            '<button id="target" disabled>Save</button>',
            '<fieldset disabled><button id="target">Save</button></fieldset>',
            '<button id="target" aria-disabled="true">Save</button>',
            '<div aria-disabled="TRUE"><button id="target">Save</button></div>',
        ]:
            with self.subTest(markup=markup):
                commands, evidence, samples = [], [], []
                def observe(script):
                    if not samples:
                        samples.append(evaluate(script, markup))
                    return samples[0]
                ui = probe.GroupedUI(observe, lambda _: None,
                    lambda *_: "node", lambda *args: commands.append(args), evidence)
                # Replace this probe's clock reference, not the shared time module:
                # subprocess.run's POSIX timeout wait can also call time.sleep.
                with patch.object(probe, "time") as probe_time:
                    sleep = probe_time.sleep
                    with self.assertRaisesRegex(TimeoutError, "Target remains disabled"):
                        ui.click_revealed_selector("//button[@id='target']")
                self.assertEqual(commands, [])
                self.assertEqual(sleep.call_args_list, [unittest.mock.call(.15)] * 5)
                self.assertEqual(evidence[-1]["action"], "target_disabled")
                self.assertIs(evidence[-1]["observation"]["disabled"], True)

    def test_revealed_click_observes_temporary_disabled_state_then_clicks_once(self):
        probe = load_probe()
        commands, evidence = [], []
        values = iter([{"ready": False, "disabled": True},
                       {"ready": True, "disabled": False, "point": {"x": 30, "y": 40}},
                       pointer_ready(), pointer_proof()])
        ui = probe.GroupedUI(lambda _: next(values), lambda _: None, lambda *_: "node",
            lambda *args: commands.append(args), evidence)
        with patch.object(probe.time, "sleep") as sleep:
            ui.click_revealed_selector("//button[@id='target']")
        sleep.assert_called_once_with(.15)
        self.assertEqual(commands, [(None, "pointer_click", {"x": 30, "y": 40})])
        self.assertEqual(evidence[0]["action"], "wait_for_target_enabled")
        self.assertIs(evidence[-1]["disabled"], False)

    def test_revealed_click_refuses_disable_after_layout_before_pointer(self):
        probe = load_probe()
        for markup in ['<button id="target" disabled>Save</button>',
                       '<div aria-disabled="true"><button id="target">Save</button></div>']:
            with self.subTest(markup=markup):
                commands, evidence, observations = [], [], []
                def observe(script):
                    observations.append(script)
                    if len(observations) % 2 == 1:
                        return {"ready": True, "disabled": False, "point": {"x": 30, "y": 40}}
                    return {"hit": False, "disabled": True, "count": 1, "stable": False}
                ui = probe.GroupedUI(observe, lambda _: None, lambda *_: "node",
                    lambda *args: commands.append(args), evidence)
                with patch.object(probe.time, "sleep") as sleep, self.assertRaisesRegex(TimeoutError, "remained disabled"):
                    ui.click_revealed_selector("//button[@id='target']")
                self.assertEqual(commands, [])
                self.assertEqual(len(observations), 6)
                self.assertEqual(sleep.call_count, 3)
                self.assertTrue(all(0 < call.args[0] <= .15 for call in sleep.call_args_list))
                self.assertEqual(evidence[-1]["action"], "target_pointer_readiness")
                self.assertIs(evidence[-1]["observation"]["disabled"], True)

    def test_revealed_click_rechecks_temporary_pointer_disable_without_replaying_action(self):
        probe = load_probe()
        commands = []
        values = iter([{"ready": True, "disabled": False, "point": {"x": 10, "y": 20}},
                       {"hit": False, "disabled": True},
                       {"ready": True, "disabled": False, "point": {"x": 30, "y": 40}},
                       pointer_ready(), pointer_proof()])
        ui = probe.GroupedUI(lambda _: next(values), lambda _: None, lambda *_: "node",
            lambda *args: commands.append(args), [])
        with patch.object(probe.time, "sleep") as sleep:
            ui.click_revealed_selector("//button[@id='target']")
        self.assertEqual(sleep.call_count, 1)
        self.assertTrue(0 < sleep.call_args.args[0] <= .15)
        self.assertEqual(commands, [(None, "pointer_click", {"x": 30, "y": 40})])

    def test_reveal_uses_bounded_wheel_input_without_clicking_or_mutating_dom(self):
        probe = load_probe()
        commands, evidence = [], []
        values = iter([{"ready":False,"wheel":{"x":30,"y":40,"deltaX":0,"deltaY":240}}, {"ready":True,"disabled":False}])
        ui = probe.GroupedUI(lambda _:next(values), lambda _:None, lambda *_:"node",
            lambda *args:commands.append(args), evidence)
        with patch.object(probe.time, "sleep", lambda _:None):
            ui.reveal_selector("//button[@id='target']")
        self.assertEqual(commands, [(None,"wheel",{"x":30,"y":40,"deltaX":0,"deltaY":240})])
        self.assertEqual(evidence[-1]["action"], "target_visible_and_hit_tested")

    def test_reveal_refuses_unreachable_target_and_stops_bounded_scroll(self):
        probe = load_probe()
        for observation, failure, expected_calls in [
            ({"ready":False,"reason":"covered"}, AssertionError, 0),
            ({"ready":False,"wheel":{"x":30,"y":40,"deltaX":0,"deltaY":240}}, TimeoutError, 16),
        ]:
            commands = []
            ui = probe.GroupedUI(lambda _:observation, lambda _:None, lambda *_:"node",
                lambda *args:commands.append(args), [])
            with patch.object(probe.time, "sleep", lambda _:None), self.assertRaises(failure):
                ui.reveal_selector("//button[@id='target']")
            self.assertEqual(len(commands), expected_calls)

    def test_reveal_waits_for_retained_panel_layout_before_trusted_click(self):
        probe = load_probe()
        commands, evidence = [], []
        values = iter([
            {"ready": False, "reason": "No reachable scroll container", "target": {"x": 1043, "y": 679}},
            {"ready": True, "disabled": False, "point": {"x": 770, "y": 679}},
            pointer_ready(770, 679), pointer_proof(),
        ])
        ui = probe.GroupedUI(lambda _: next(values), lambda _: None, lambda *_: "node",
            lambda *args: commands.append(args), evidence)
        with patch.object(probe.time, "sleep", lambda _: None):
            ui.click_revealed_selector("//button[@id='restored-document']")
        self.assertEqual(commands, [(None, "pointer_click", {"x": 770, "y": 679})])
        self.assertTrue(any(row["action"] == "wait_for_target_layout" for row in evidence))

    def test_click_rechecks_the_point_instead_of_using_a_stale_coordinate(self):
        probe = load_probe()
        commands = []
        values = iter([
            {"ready": True, "disabled": False, "point": {"x": 10, "y": 20}}, {"hit": False, "disabled": False},
            {"ready": True, "disabled": False, "point": {"x": 30, "y": 40}}, pointer_ready(), pointer_proof(),
        ])
        ui = probe.GroupedUI(lambda _: next(values), lambda _: None, lambda *_: "node",
            lambda *args: commands.append(args), [])
        with patch.object(probe.time, "sleep", lambda _: None):
            ui.click_revealed_selector("//button[@id='moving']")
        self.assertEqual(commands, [(None, "pointer_click", {"x": 30, "y": 40})])

    def test_pointer_actionability_observes_two_frames_same_node_box_scroll_and_hit(self):
        probe = load_probe()
        # Execute the actual observation script with deterministic frame/geometry
        # fixtures. This is simulated event evidence, not a browser/Host verdict.
        harness = r"""
const script=SCRIPT;
(async()=>{const result=[];
for(const scene of ['stable','moving','node-changed','scroll-changed','hidden','duplicate','disabled','aria-disabled','covered','frame-stalled']){
 let frame=0;const listeners=new Map(),window={},late=[];
 const parent={parentElement:null,getClientRects:()=>[{}],closest:()=>null,
  get scrollTop(){return scene==='scroll-changed'?frame:0;},scrollLeft:0};
 const make=()=>({parentElement:parent,getClientRects:()=>scene==='hidden'?[]:[{}],
  closest:s=>s.includes('aria-disabled')&&scene==='aria-disabled'?parent:null,
  matches:()=>scene==='disabled',contains(n){return n===this;},
  getBoundingClientRect(){const top=scene==='moving'?10+frame:10;return {left:10,top,right:50,bottom:top+20,width:40,height:20};}});
 const original=make(),replacement=make();
 const node=()=>scene==='node-changed'&&frame===2?replacement:original;
 const document={evaluate:()=>({snapshotLength:scene==='duplicate'?2:1,snapshotItem:()=>node()}),
  elementFromPoint:()=>scene==='covered'?{}:node(),
  addEventListener:(kind,fn)=>listeners.set(kind,fn),removeEventListener:kind=>listeners.delete(kind)};
 const run=new Function('document','window','getComputedStyle','XPathResult','requestAnimationFrame','innerWidth','innerHeight',script);
 const facts=await run(document,window,()=>({display:'block',visibility:'visible'}),{ORDERED_NODE_SNAPSHOT_TYPE:7},cb=>{if(scene==='frame-stalled'){late.push(cb);return 1;}frame++;cb();},800,600);
 const frames_before_late=frame;late.forEach(cb=>cb());
 let proof=null;if(facts.armed){for(const type of ['pointerdown','pointerup','click'])listeners.get(type)({type,isTrusted:true,target:node(),button:0,clientX:30,clientY:20});proof=window.__aaosTargetPointerProbe.finish();}
 result.push({scene,frame,frames_before_late,facts,proof,listeners:listeners.size,observer_removed:!window.__aaosTargetPointerProbe});
}console.log(JSON.stringify(result));})().catch(e=>{console.error(e);process.exit(1)});
""".replace("SCRIPT", json.dumps(probe.pointer_actionability_script("//button[@id='target']")))
        result = subprocess.run([shutil.which("node") or "node", "-e", harness], capture_output=True,
                                text=True, encoding="utf-8", check=True)
        for row in json.loads(result.stdout):
            with self.subTest(scene=row["scene"]):
                self.assertEqual(row["frame"], 0 if row["scene"] == "frame-stalled" else 2)
                self.assertTrue(row["observer_removed"])
                self.assertEqual(row["listeners"], 0)
                if row["scene"] == "stable":
                    self.assertTrue(row["facts"]["armed"])
                    probe.assert_pointer_delivery(row["proof"])
                else:
                    self.assertFalse(row["facts"].get("armed", False))

    def test_unstable_pre_pointer_samples_share_three_original_attempts_without_input(self):
        probe = load_probe()
        for change in ({"stable": False}, {"count": 2}, {"disabled": True}, {"hit": False}):
            with self.subTest(change=change):
                commands, evidence = [], []
                values = iter(sum(([{"ready": True, "disabled": False}, {**pointer_ready(), **change}] for _ in range(3)), []))
                ui = probe.GroupedUI(lambda _: next(values), lambda _: None, lambda *_: "node",
                                     lambda *args: commands.append(args), evidence)
                with patch.object(probe.time, "sleep") as sleep, self.assertRaises(TimeoutError):
                    ui.click_revealed_selector("//button[@id='target']")
                self.assertEqual(commands, [])
                self.assertEqual(sleep.call_count, 3)

    def test_post_pointer_unknown_or_wrong_events_never_replays_a_possible_write(self):
        probe = load_probe()
        variants = [None, {"overflow": 0, "events": []}, {"overflow": 1, "events": pointer_proof()["events"]}]
        variants.append({"overflow": 0, "events": pointer_proof()["events"] + [pointer_proof()["events"][-1]]})
        for field in ("trusted", "target"):
            proof = pointer_proof(); proof["events"][2][field] = False; variants.append(proof)
        for proof in variants:
            with self.subTest(proof=proof):
                commands, evidence = [], []
                values = iter([{"ready": True, "disabled": False, "point": {"x": 10, "y": 20}}, pointer_ready(), proof])
                ui = probe.GroupedUI(lambda _: next(values), lambda _: None, lambda *_: "node",
                                     lambda *args: commands.append(args), evidence)
                with self.assertRaisesRegex(AssertionError, "not replayed"):
                    ui.click_revealed_selector("//button[@id='save']")
                self.assertEqual(commands, [(None, "pointer_click", {"x": 30, "y": 40})])
                self.assertEqual(evidence[-1]["action"], "trusted_pointer_delivery")
                self.assertTrue(evidence[-1]["command_completed"])

    def test_pointer_transport_error_keeps_original_exception_and_does_not_replay(self):
        probe = load_probe()
        commands, evidence = [], []
        reason = RuntimeError("unknown delivery")
        values = iter([{"ready": True, "disabled": False}, pointer_ready(), None])
        def command(*args):
            commands.append(args)
            raise reason
        ui = probe.GroupedUI(lambda _: next(values), lambda _: None, lambda *_: "node", command, evidence)
        with self.assertRaises(RuntimeError) as caught:
            ui.click_revealed_selector("//button[@id='save']")
        self.assertIs(caught.exception, reason)
        self.assertEqual(len(commands), 1)
        self.assertFalse(evidence[-1]["command_completed"])

    def test_reader_source_tools_opens_current_stitch_disclosure_before_candidate(self):
        probe = load_probe()
        for initially_open in (False, True):
            state, clicks = {"open": initially_open}, []

            def observe(script):
                markup = '<section class="stitch-reader-page" aria-label="阅读与编辑文档视图"><details class="reader-source-tools" ' + ('open' if state["open"] else '') + '><summary>整理关联来源</summary><button>整理此来源为知识候选</button></details></section>'
                markup += '<div hidden><section aria-label="阅读与编辑文档视图"><details class="reader-source-tools"><summary>旧实例</summary></details></section></div>'
                return evaluate(script, markup)

            ui = probe.GroupedUI(observe, lambda _: None, lambda *_: "node", lambda *_: None, [])

            def click(selector):
                clicks.append(selector)
                if selector.endswith("/summary"):
                    state["open"] = True
                else:
                    self.assertTrue(state["open"], "Cannot click a collapsed source tool")

            with patch.object(ui, "click_revealed_selector", click):
                ui.open_reader_source_tools()
            self.assertEqual(len(clicks), 1 if initially_open else 2)
            self.assertIn("解析原件并整理为知识候选", clicks[-1])

    def test_reader_source_tools_refuses_failed_or_ambiguous_disclosure(self):
        probe = load_probe()
        for values, expected_clicks in [
            ([[{"open": False, "summary": True}], [{"open": False, "summary": True}]], 1),
            ([[{"open": False, "summary": True}] * 2], 0),
            ([[{"open": False, "summary": False}]], 0),
        ]:
            observations, clicks = iter(values), []
            ui = probe.GroupedUI(lambda _: next(observations), lambda _: None, lambda *_: "node", lambda *_: None, [])
            with patch.object(ui, "click_revealed_selector", lambda selector: clicks.append(selector)), self.assertRaises(AssertionError):
                ui.open_reader_source_tools()
            self.assertEqual(len(clicks), expected_clicks)

    def test_page_navigation_uses_current_stitch_menu_without_legacy_drawer(self):
        probe = load_probe()
        clicks, commands = [], []
        scope = 'nav.stitch-workspace-menu[aria-label="应用菜单"] .stitch-menus > details:nth-of-type(1)'
        # SIMULATED rendered menu; actual DOM readiness rejection is tested separately.
        ready = dict(open=True, summaryFocused=True, index=0, targetVisible=True,
            targetEnabled=True, hit=True, blockers=[], contentVisibility="visible",
            opacity="1", runningAnimations=0, ready=True)
        budgets = [30]
        def wait(script, seconds=30):
            if script.startswith("return !!document.querySelector("):
                selector = json.loads(script.removeprefix("return !!document.querySelector(")[:-1])
                self.assertIn(selector, [scope + ' button[data-page-id="03"]', scope + ' > summary'])
                return
            self.assertGreater(seconds, 0)
            self.assertLessEqual(seconds, budgets[-1])
            budgets.append(seconds)
            if script.endswith("})().ready;"):
                self.assertTrue(ready["ready"])
            else:
                self.assertTrue(script.startswith("return location.hash"))
        ui = probe.GroupedUI(lambda script: {"page":"01","mode":"menu","scope":scope,"opened":False} if "const requested=" in script else "#page=01" if script == "return location.hash" else ready if "summaryFocused:" in script else "document.activeElement===n" in script,
            wait, lambda _using, selector: selector, lambda *args: commands.append(args), [])
        with patch.object(ui, "click_selector", lambda *args: clicks.append(args)):
            ui.page("03")
        self.assertEqual(len(clicks), 1)
        self.assertEqual(scope + ' > summary', clicks[0][0])
        self.assertEqual(commands[-1][1:], ("value", {"text": "\ue007"}))
        self.assertIn('.stitch-workspace-menu', commands[-1][0])

    def test_type_replaces_react_controlled_value_instead_of_appending_after_clear(self):
        probe = load_probe()
        expected = "http://127.0.0.1:1234/v1"
        field = {"value": expected, "selected": False}
        commands = []

        def command(element, operation, payload):
            commands.append(operation)
            if operation == "clear":
                # 模拟 React 在 WebDriver clear 后重绘旧受控值。
                field["value"] = expected
            if operation == "value":
                if payload["text"] == "\ue009a\ue000":
                    field["selected"] = True
                else:
                    field["value"] = payload["text"] if field["selected"] else field["value"] + payload["text"]
                    field["selected"] = False

        def wait(script):
            if 'Object.is(n.value,' in script:
                self.assertEqual(field["value"], expected)

        ui = probe.GroupedUI(lambda _: None, wait, lambda *_: "endpoint", command, [])
        ui.type("本地服务地址", expected)
        self.assertEqual(field["value"], expected)
        self.assertNotIn("clear", commands)

    def test_review_navigation_requires_the_exact_retained_unsubmitted_draft(self):
        probe = load_probe()
        pin = dict(item_key="course:c1:artifact:a1", assessment_id="a1", knowledge_version="k1", knowledge_id="k1", source_id="s1", anchor_id="r1")
        draft = {key: pin[key] for key in ("item_key", "assessment_id", "knowledge_version")}
        draft.update(answer="  answer\n", answer_revealed=True, checked_correct=None, rating=None)
        for lose_draft in (False, True):
            state = dict(workspace_id="w1", restore_epoch="e1", recovery_requires_confirmation=False, state=dict(learning_drafts={"a1": draft}, pending_reviews={}))
            actions = []
            class UI:
                def page(self, page_id, confirm_navigation=False):
                    actions.append((page_id, confirm_navigation))
                    if lose_draft:
                        state["state"]["learning_drafts"] = {}
            def read(operation, payload=None):
                return copy.deepcopy({"ui_state_read": state, "assessment_get": pin, "learning_history": {"count": 0, "events": []}}[operation])
            with self.subTest(lose_draft=lose_draft):
                if lose_draft:
                    with self.assertRaises(AssertionError):
                        probe.navigate_retained_review(UI(), read, pin, draft["answer"])
                else:
                    self.assertEqual(probe.navigate_retained_review(UI(), read, pin, draft["answer"])["status"], "PASS")
                self.assertEqual(actions, [("12", True)])

    def test_delayed_navigation_confirmation_never_replays_the_action(self):
        probe = load_probe()
        actions = []
        # SIMULATED ready menu isolates delayed alert handling from DOM rendering.
        ready = dict(open=True, summaryFocused=True, index=0, targetVisible=True,
            targetEnabled=True, hit=True, blockers=[], contentVisibility="visible",
            opacity="1", runningAnimations=0, ready=True)
        budgets = [30]
        class Alert(Exception):
            value = {"error": "unexpected alert open"}
        def wait(script, seconds=30):
            if script.startswith("return !!document.querySelector("):
                selector = json.loads(script.removeprefix("return !!document.querySelector(")[:-1])
                self.assertIn(selector, [scope + ' button[data-page-id="12"]', scope + ' > summary'])
                return
            self.assertGreater(seconds, 0)
            self.assertLessEqual(seconds, budgets[-1])
            budgets.append(seconds)
            if script.endswith("})().ready;"):
                self.assertTrue(ready["ready"])
                return
            self.assertTrue(script.startswith("return location.hash"))
            actions.append("observe")
            if actions.count("observe") == 1:
                raise Alert()
        scope = 'nav.stitch-workspace-menu[aria-label="应用菜单"] .stitch-menus > details:nth-of-type(1)'
        ui = probe.GroupedUI(lambda script: {"page":"11","mode":"menu","scope":scope,"opened":True} if "const requested=" in script else "#page=11" if script == "return location.hash" else ready if "summaryFocused:" in script else True, wait, lambda selector, using: "element", lambda *args: actions.append("activate"), [], lambda: actions.append("confirm"))
        ui.page("12", confirm_navigation=True)
        self.assertEqual(actions, ["activate", "activate", "confirm", "observe", "confirm", "observe"])

    def test_cancel_ui_ack_does_not_imply_a_terminal_or_provider_stop(self):
        probe=load_probe();actions=[]
        class UI:
            def click(self,label): actions.append(label)
            def js(self,source): return "本地 worker 取消请求已接收；尚未确认停止"
        report=probe.request_owned_machine_cancellation(UI(),lambda source:None,{})
        self.assertEqual(actions,["请求取消本次本地生成"])
        self.assertTrue(report["cancel_requested"])
        self.assertFalse(report["terminal_verified"])
        self.assertEqual(report["provider_stop_state"],"UNKNOWN")
        self.assertEqual(report["execution_state"],"UNKNOWN")

    def test_cancel_terminal_requires_the_separate_audit_ui_observation(self):
        probe=load_probe()
        class UI:
            def click(self,label): self.label=label
            def js(self,source): return "Core 已确认第 1 次尝试的本地 worker 取消审计；可结束请求并保留草稿"
        report=probe.confirm_owned_machine_cancellation(UI(),lambda source:None,{})
        self.assertTrue(report["terminal_verified"])
        self.assertEqual(report["local_worker_terminal"],"CANCELLED_LOCAL_WORKER")
        self.assertEqual(report["provider_stop_state"],"UNKNOWN")

    def test_trusted_pending_review_navigation_confirms_child_without_replaying_input(self):
        probe=load_probe();actions=[]
        # SIMULATED menu readiness keeps the trusted action/confirmation order explicit.
        ready = dict(open=True, summaryFocused=True, index=0, targetVisible=True,
            targetEnabled=True, hit=True, blockers=[], contentVisibility="visible",
            opacity="1", runningAnimations=0, ready=True)
        budgets = [30]
        def wait(source, seconds=30):
            self.assertGreater(seconds, 0)
            self.assertLessEqual(seconds, budgets[-1])
            budgets.append(seconds)
            if source.endswith("})().ready;"):
                self.assertTrue(ready["ready"])
            else:
                self.assertTrue(source.startswith("return location.hash"))
        def js(source):
            return {'page':'19','mode':'menu','scope':'nav.stitch-workspace-menu[aria-label="应用菜单"] .stitch-menus > details:nth-of-type(7)','opened':False} if 'const requested=' in source else '#page=19' if source=='return location.hash' else ready if 'summaryFocused:' in source else 'document.activeElement===n' in source
        ui=probe.GroupedUI(js,wait,lambda *args:'node',lambda *args:actions.append('child'),[],lambda:actions.append('confirm'))
        ui.find=lambda *args:'node'
        ui.click_selector=lambda *args:actions.append('parent')
        ui.page('12',confirm_navigation=True)
        # Disclosure does not navigate or open an alert; Tab then Enter precede confirmation.
        self.assertEqual(actions,['parent','child','child','confirm'])

    def test_machine_ack_qualification_rejects_missing_model_and_unfinished_inference_attempt(self):
        probe=load_probe()
        good={"status":"EXECUTED_CANDIDATE_NOT_EVALUATED","machine_ack_recovery":{"status":"PASS","cold_restart":True,"task_unchanged":True,"recovery_inference_calls":0,"initial":{"faults":1,"rows":[{"operation":"machine_answer","completed":True}]},"recovery":{"rows":[{"operation":"ui_state_clear_machine","completed":True}]}}}
        probe.require_machine_ack_recovery(good)
        for change in ('missing','model','attempt','unfinished'):
            candidate=copy.deepcopy(good)
            if change=='missing':candidate.pop('machine_ack_recovery')
            elif change=='model':candidate['status']='UNVERIFIED'
            elif change=='attempt':candidate['machine_ack_recovery']['recovery']['rows'].append({'operation':'machine_answer','completed':False,'status':None})
            else:candidate['machine_ack_recovery']['initial']['rows'][0]['completed']=False
            with self.subTest(change=change),self.assertRaises(AssertionError):probe.require_machine_ack_recovery(candidate)
    def test_selected_retest_failure_preserves_missing_task_instead_of_keyerror(self):
        probe = load_probe()
        self.assertFalse(probe.selected_retest_binding({"retest": "NOT_EXECUTED"}, "m1"))
        task = {"conditions": json.dumps({"request": {"model": "m1"}, "answer": {"model": "m1", "requested_model": "m1"}})}
        self.assertTrue(probe.selected_retest_binding({"retest_task": task}, "m1"))
        with self.assertRaises(AssertionError):
            probe.selected_retest_binding({"retest_task": task}, "m2")

    def test_metering_keeps_unknown_and_rejects_invented_or_invalid_counts(self):
        probe=load_probe()
        base={"cost":None,"cost_status":"UNKNOWN","usage":None,"usage_status":"UNKNOWN"}
        self.assertEqual(probe.assert_reported_metering(base)["usage"],None)
        self.assertEqual(probe.assert_reported_metering({**base,"usage_status":"REPORTED","usage":{"output_tokens":0}})["usage"],{"output_tokens":0})
        for values in ({"cost":0},{"usage_status":"REPORTED","usage":{}},{"usage_status":"REPORTED","usage":{"input_tokens":True}}):
            with self.assertRaises(AssertionError):probe.assert_reported_metering({**base,**values})
    def test_retest_retry_requires_explicit_503_and_retained_payload(self):
        probe = load_probe()
        observed = {"status": "OBSERVED", "retest_incomplete": True, "same_request_retry": True, "unknown": False, "retest_withheld": False, "retest_refused": False, "failure": {"phase": "invoke", "status": 503, "code": "unavailable"}}
        self.assertTrue(probe.retryable_retest_failure(observed))
        for key, value in (("unknown", True), ("retest_withheld", True), ("retest_refused", True), ("same_request_retry", False), ("failure", {"phase": "invoke", "status": None, "code": "offline"}), ("failure", {"phase": "task_readback", "status": 503, "code": "unavailable"})):
            with self.subTest(key=key, value=value):
                self.assertFalse(probe.retryable_retest_failure({**observed, key: value}))

    def test_pointer_proof_rejects_neighbour_untrusted_and_route_rebound(self):
        probe=load_probe()
        trace={"events":[{"type":kind,"phase":"capture","trusted":True,"targetPage":"06"} for kind in ("pointerdown","pointerup","click")],"samples":[{"phase":"click+1000","hashPage":"06","renderPage":"06","currentPages":["06"]}]}
        probe.assert_pointer_navigation(trace,"06")
        for field,value in (("targetPage","13"),("trusted",False)):
            wrong=copy.deepcopy(trace);wrong["events"][-1][field]=value
            with self.assertRaises(AssertionError):probe.assert_pointer_navigation(wrong,"06")
        wrong=copy.deepcopy(trace);wrong["samples"][0]["renderPage"]="13"
        with self.assertRaises(AssertionError):probe.assert_pointer_navigation(wrong,"06")

    def test_native_click_retries_only_explicit_stale_refusal(self):
        source = (ROOT / "scripts/probes/aaos01_tauri_webdriver_loop.py").read_text(encoding="utf-8")
        nodes = [node for node in ast.parse(source).body if isinstance(node, (ast.FunctionDef, ast.ClassDef)) and node.name in {"WebDriverProtocolError", "click_current_element"}]
        namespace = {}
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "native_click", "exec"), namespace)
        for error, failures, expected in (("stale element reference", 1, 2), ("stale element reference", 3, 3), ("timeout", 1, 1), ("unknown error", 1, 1)):
            with self.subTest(error=error, failures=failures):
                calls = []; finds = []
                def find(*args):
                    finds.append(args)
                    return str(len(finds))
                def request(*args):
                    calls.append(args)
                    if len(calls) <= failures: raise namespace["WebDriverProtocolError"]({"error": error})
                    return "clicked"
                if error == "stale element reference" and failures == 1:
                    self.assertEqual(namespace["click_current_element"](request, find, "session", "selector"), "clicked")
                else:
                    with self.assertRaises(namespace["WebDriverProtocolError"]): namespace["click_current_element"](request, find, "session", "selector")
                self.assertEqual(len(calls), expected)
                self.assertEqual(len(finds), expected)

    def test_ui_original_restart_readback_rejects_changed_bytes(self):
        import base64
        source = (ROOT / "scripts/probes/aaos01_tauri_webdriver_loop.py").read_text(encoding="utf-8")
        node = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef) and n.name == "ui_original_import_readback")
        namespace = {"base64": base64, "hashlib": hashlib}
        exec(compile(ast.Module(body=[node], type_ignores=[]), "original_readback", "exec"), namespace)
        raw = b"synthetic retained original"
        digest = hashlib.sha256(raw).hexdigest()
        for changed in (False, True):
            with self.subTest(changed=changed):
                proofs = [{"source_id": "source", "sha256": digest, "bytes": len(raw)}]
                def bridge(operation, payload):
                    self.assertEqual(operation, "source_original")
                    self.assertEqual(payload, {"source_id": "source"})
                    return {"sha256": digest, "content_base64": base64.b64encode(raw + (b" changed" if changed else b"")).decode()}
                if changed:
                    with self.assertRaises(AssertionError): namespace[node.name](bridge, proofs)
                    self.assertNotIn("host_restart_original_readback", proofs[0])
                else:
                    namespace[node.name](bridge, proofs)
                    self.assertEqual(proofs[0]["host_restart_original_readback"], "PASS")

    def test_recovery_observer_requires_exact_ack_and_only_scene_followup(self):
        source = (ROOT / "scripts/probes/aaos01_tauri_webdriver_loop.py").read_text(encoding="utf-8")
        node = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef) and n.name == "confirm_restored_working_state")
        namespace = {}
        exec(compile(ast.Module(body=[node], type_ignores=[]), "recovery_observer", "exec"), namespace)
        run = namespace[node.name]
        candidate = {"drafts": {}, "opened_documents": [], "active_document": None, "page_id": None, "pending_original": None}
        before = {"schema": "archeaxis.ui-working-state/v1", "workspace_id": "workspace", "restore_epoch": "epoch", "state_revision": 4, "state": {}, "recovery_candidates": candidate, "recovery_requires_confirmation": True}
        ack = {**before, "state_revision": 5, "state": candidate, "recovery_candidates": None, "recovery_requires_confirmation": False}
        after = {**ack, "state_revision": 6, "state": {**candidate, "page_id": "01"}}
        for mutation in (None, "ack_revision", "ack_content", "followup_content", "after_identity"):
            with self.subTest(mutation=mutation):
                a, last = copy.deepcopy(ack), copy.deepcopy(after)
                if mutation == "ack_revision": a["state_revision"] = 6
                if mutation == "ack_content": a["state"]["drafts"] = {"lost": {}}
                if mutation == "followup_content": last["state"]["drafts"] = {"unexpected": {}}
                if mutation == "after_identity": last["workspace_id"] = "different"
                observed = [{"operation": "ui_state_recover", "value": {"status": 200, "body": a}}, {"operation": "ui_state_write", "value": {"status": 200, "body": last}}]
                reads = iter([copy.deepcopy(before), last]); actions = []
                def js(script):
                    actions.append(script)
                    return {"seq": 4, "pending": 0, "events": [], "replies": observed} if script == "return structuredClone(window.__aaosRecoveryObservation)" else None
                invoke = lambda: run(lambda *_: next(reads), actions.append, lambda *_: None, js)
                if mutation is None:
                    self.assertEqual(invoke()["acknowledged"], ack)
                else:
                    with self.assertRaises(AssertionError): invoke()
                self.assertIn("保留恢复候选", actions)
                self.assertTrue(any("delete window.__aaosRecoveryOriginal" in action for action in actions))

    def test_timeout_diagnostic_retains_reason_without_automatic_unknown_retry(self):
        probe = load_probe()

        class UI:
            def js(self, script):
                if "dataset.retestFailure" in script:
                    return json.dumps({"phase": "invoke", "status": 503, "code": "unavailable",
                                       "reason_code": "MODEL_CALL_TIMEOUT", "private_question": "PRIVATE",
                                       "diagnostics": {"elapsed_s": 118.03}})
                return {"panel_present": True, "answer_visible": True, "retest_visible": False,
                        "unknown": True, "retest_incomplete": True, "retest_refused": False,
                        "retest_withheld": False, "same_request_retry": True}

        observed = probe.machine_ui_diagnostic(UI())
        self.assertEqual(observed["failure"], {"phase": "invoke", "status": 503, "code": "unavailable",
                                              "reason_code": "MODEL_CALL_TIMEOUT"})
        self.assertFalse(probe.retryable_retest_failure(observed))
        self.assertNotIn("PRIVATE", json.dumps(observed))
        self.assertNotIn("diagnostics", observed["failure"])

    def test_machine_diagnostic_is_bounded_and_does_not_copy_private_text(self):
        probe = load_probe()
        keys = ("panel_present", "answer_visible", "retest_visible", "unknown",
                "retest_incomplete", "retest_refused", "retest_withheld", "same_request_retry")
        class UI:
            def js(self, script):
                return {**dict.fromkeys(keys, True), "private_question": "must not copy"}
        result = probe.machine_ui_diagnostic(UI())
        self.assertEqual(set(result), {"status", *keys})
        self.assertEqual(result["status"], "OBSERVED")
        class Invalid:
            def js(self, script):
                return {"panel_present": "true"}
        self.assertEqual(probe.machine_ui_diagnostic(Invalid()), {"status": "INVALID_OBSERVATION"})

    def test_frozen_job_journal_binds_all_original_fields_and_refuses_old_restore_epoch(self):
        frozen = {"job_id": "job", "request_id": "request", "body": {"deadline_ms": 60000, "split": False, "words": False}}
        entry = {**frozen, "source_id": "source", "source_revision": "a" * 64, "kind": "text", "surface": "manual", "mode": "single", "relative": None, "origin_restore_epoch": "initial"}
        read = {"schema": "archeaxis.ui-working-state/v1", "restore_epoch": "initial", "recovery_requires_confirmation": False, "state": {"pending_jobs": {"request": entry}}}
        self.assertEqual(self.probe.frozen_job_journal(read, frozen, "source", "a" * 64, "text"), entry)
        for field in ("job_id", "source_id", "source_revision", "kind", "body", "origin_restore_epoch"):
            bad = copy.deepcopy(read)
            bad["state"]["pending_jobs"]["request"][field] = "wrong"
            with self.assertRaises(AssertionError):
                self.probe.frozen_job_journal(bad, frozen, "source", "a" * 64, "text")

    def setUp(self):
        self.probe = load_probe()

    def test_review_requires_new_persisted_bound_answer_and_matching_projection(self):
        pin = {"item_key": "course:one:artifact:two", "assessment_id": "assessment", "knowledge_version": "knowledge"}
        before = {"item_key": pin["item_key"], "count": 0, "events": []}
        event = {"event_id": 7, "kind": "review", "next_review": None,
                 "outcome": json.dumps({"answer": "answer", "assessment_id": "assessment", "outcome": "correct",
                                        "review_evidence": {"knowledge_version": "knowledge"}})}
        after = {"item_key": pin["item_key"], "count": 1, "events": [event]}
        state = {"item_key": pin["item_key"], "learner": {"event_count": 1, "latest_review": {
            "event_id": 7, "kind": "review", "next_review": None, "answer": "answer", "assessment_id": "assessment"}}}
        self.probe.assert_review_readback(before, after, state, pin, " answer ")
        for target, field, value in (("history", "count", 0), ("state", "event_count", 0),
                                     ("latest", "answer", "wrong"), ("latest", "assessment_id", "wrong"),
                                     ("latest", "event_id", 8)):
            bad_history, bad_state = copy.deepcopy(after), copy.deepcopy(state)
            obj = bad_history if target == "history" else bad_state["learner"] if target == "state" else bad_state["learner"]["latest_review"]
            obj[field] = value
            with self.subTest(target=target, field=field), self.assertRaises(AssertionError):
                self.probe.assert_review_readback(before, bad_history, bad_state, pin, "answer")
        with self.assertRaises(AssertionError):
            self.probe.assert_review_readback(after, after, state, pin, "answer")
        for field, value in (("answer", "wrong"), ("assessment_id", "wrong"), ("outcome", "incorrect"),
                             ("review_evidence", {"knowledge_version": "wrong"})):
            bad = copy.deepcopy(after)
            outcome = json.loads(bad["events"][-1]["outcome"])
            outcome[field] = value
            bad["events"][-1]["outcome"] = json.dumps(outcome)
            with self.subTest(outcome=field), self.assertRaises(AssertionError):
                self.probe.assert_review_readback(before, bad, state, pin, "answer")
        prior = {"item_key": pin["item_key"], "count": 1, "events": [{**event, "event_id": 6}]}
        changed = {"item_key": pin["item_key"], "count": 2, "events": [{**event, "event_id": 5}, event]}
        with self.assertRaises(AssertionError):
            self.probe.assert_review_readback(prior, changed, state, pin, "answer")

    def test_mutations_refused(self):
        operations = [
            "source_import",
            "document_create",
            "document_draft",
            "anchor_create",
            "knowledge_from_transform",
            "knowledge_review",
            "course_from_knowledge",
            "learning_reference",
            "assessment_create",
            "learning_review",
            "machine_answer",
            "machine_correction",
            "machine_retest",
            "job_execute",
            "job_enqueue",
            "workspace_backup",
            "ui_state_write",
            "ui_state_recover",
            "capability_set_enabled",
        ]
        for operation in operations:
            with self.subTest(operation=operation):
                calls = []
                read = self.probe.readonly_bridge(
                    lambda op, payload, calls=calls: calls.append((op, payload))
                )
                with self.assertRaisesRegex(ValueError, "forbids bridge mutation"):
                    read(operation, {"body": {}})
                self.assertEqual(calls, [])

    def test_read_identity_preserved(self):
        calls = []
        read = self.probe.readonly_bridge(
            lambda op, payload, calls=calls: (
                calls.append((op, payload)) or {"document_id": payload["document_id"]}
            )
        )
        self.assertEqual(read("document_get", {"document_id": "exact"}), {"document_id": "exact"})
        self.assertEqual(calls, [("document_get", {"document_id": "exact"})])

    def test_assessment_same_object(self):
        pin = {
            "item_key": "course:c:artifact:a",
            "assessment_id": "assessment",
            "knowledge_id": "knowledge",
            "knowledge_version": "knowledge",
            "source_id": "source",
            "anchor_id": "anchor",
        }
        self.probe.assert_assessment(dict(pin), pin)
        for field in pin:
            with self.subTest(field=field), self.assertRaisesRegex(AssertionError, field):
                self.probe.assert_assessment({**pin, field: "another"}, pin)

    def test_learning_queue_selector_uses_identity_with_same_titles_and_hidden_views(self):
        from lxml import etree
        tree = etree.Element("ul", {"aria-label": "复习队列"})
        key = "course:one'quoted\"name:artifact:exact"
        first = etree.SubElement(tree, "button", {"data-learning-item-key": key})
        first.text = "同名学习主题"
        etree.SubElement(tree, "button", {"data-learning-item-key": "other"}).text = first.text
        hidden = etree.SubElement(tree, "li", {"hidden": ""})
        etree.SubElement(hidden, "button", {"data-learning-item-key": key}).text = first.text
        selector = self.probe.button_selector(key, "//ul[@aria-label='复习队列']")
        self.assertEqual(tree.xpath(selector), [first])
        self.assertIn("@data-learning-item-key", selector)

    def test_selectors_quote_and_hidden_boundary(self):
        self.assertTrue(self.probe.xpath_literal("one'quoted\"name").startswith("concat("))
        self.assertIn("ancestor-or-self::*[@hidden]", self.probe.button_selector("保存草稿"))
        self.assertTrue(
            self.probe.label_selector("学习项目键").endswith(
                "/input[not(ancestor-or-self::*[@hidden])]"
            )
        )
        with self.assertRaises(AssertionError):
            self.probe.one(
                [{"id": "same"}, {"id": "same"}], lambda row: row["id"] == "same", "duplicate"
            )

    def test_webdriver_only_interactions(self):
        commands, observations, actions = [], [], []
        def observe(script):
            observations.append(script)
            if script.startswith("return window.__aaosTargetPointerProbe"):
                return pointer_proof()
            if "requestAnimationFrame" in script:
                return pointer_ready()
            return {"ready": True, "disabled": False, "hit": True, "point": {"x": 30, "y": 40}}
        ui = self.probe.GroupedUI(
            observe,
            lambda script, **_: observations.append(script),
            lambda using, selector: "actual-element",
            lambda element, action, body: commands.append((element, action, body)),
            actions,
        )
        ui.click("保存草稿")
        ui.type("知识候选正文", "authored fixture", "textarea")
        ui.keys(self.probe.label_selector("选择实际引文", "textarea"), "\ue009\ue008\ue010\ue000")
        folder = ROOT / ".project-local" / "artifacts" / "unittest-fixture-no-files-written"
        with patch.object(ui, "open_folder_import") as disclosure:
            ui.upload_directory(folder)
        disclosure.assert_called_once_with()
        self.assertEqual(
            [row[1] for row in commands],
            ["pointer_click", "click", "value", "value", "pointer_click", "value", "value"],
        )
        self.assertIsNone(commands[0][0])
        self.assertTrue(
            all(row[0] == "actual-element" for row in commands if row[1] not in {"pointer_click", "wheel"})
        )
        self.assertTrue(all(row[0] is None for row in commands if row[1] in {"pointer_click", "wheel"}))
        self.assertEqual(commands[-1][2]["text"], str(folder.resolve()))
        self.assertFalse(
            any(
                ".click(" in script or "dispatchEvent(" in script or ".value=" in script
                for script in observations
            )
        )
        self.assertEqual(
            {row["action"] for row in actions},
            {"target_visible_and_hit_tested", "target_pointer_readiness", "trusted_pointer_delivery", "trusted_visible_pointer_click", "trusted_type", "trusted_keys", "trusted_directory_upload"},
        )

    def test_unconfirmed_route_never_grants_or_invokes(self):
        class ForbiddenUI:
            def __getattr__(self, _):
                raise AssertionError("No UI model/grant mutation allowed without confirmed route")

        for enabled, health in [(False, "healthy"), (True, "declared"), (True, "worker_missing")]:
            with self.subTest(enabled=enabled, health=health):
                calls = []

                def read(op, calls=calls, enabled=enabled, health=health):
                    calls.append(op)
                    return {
                        "capabilities": [
                            {"capability": "machine.answer", "enabled": enabled, "health": health}
                        ]
                    }

                stage = self.probe.run_ai_stage(ForbiddenUI(), read, None, None, {}, {}, True)
                self.assertEqual(
                    [stage["status"], stage["correction"], stage["retest"]], ["NOT_EXECUTED"] * 3
                )
                self.assertEqual(calls, ["capabilities_list"])

    def test_quote_selection_requires_native_range_and_react_display(self):
        text = "中文🌌\n尾行\n"
        proof = {
            "focused": True,
            "value": text,
            "start": 0,
            "end": len(text.encode("utf-16-le")) // 2,
            "displayed": "已选引文：" + text,
        }
        self.probe.assert_quote_selection(proof, text)
        for field, wrong in [
            ("focused", False),
            ("start", 1),
            ("end", proof["end"] - 1),
            ("value", text.rstrip()),
            ("displayed", "已选引文："),
        ]:
            with self.subTest(field=field), self.assertRaises(AssertionError):
                self.probe.assert_quote_selection({**proof, field: wrong}, text)
        commands, scripts, result = [], [], {}
        def observe(script):
            if script.startswith("return window.__aaosTargetPointerProbe"):
                return pointer_proof()
            if "requestAnimationFrame" in script:
                return pointer_ready(3, 4)
            return {"ready": True, "disabled": False, "hit": True, "point": {"x": 3, "y": 4}} if "elementFromPoint" in script else proof
        ui = self.probe.GroupedUI(
            observe,
            lambda script: scripts.append(script),
            lambda *_: "quote",
            lambda element, action, body: commands.append((action, body)),
            [],
        )
        self.probe.select_full_quote(
            ui, lambda _: proof, lambda script: scripts.append(script), text, result
        )
        self.assertEqual(commands, [("pointer_click", {"x": 3, "y": 4}), ("value", {"text": "\ue009a\ue000"})])
        self.assertEqual(result["quote_selection"]["status"], "PASS")
        self.assertFalse(
            any(
                token in script
                for script in scripts
                for token in ["setSelectionRange(", "dispatchEvent(", ".focus("]
            )
        )
        failed = {}

        def timeout(_):
            raise TimeoutError("native selection missing")

        with self.assertRaises(TimeoutError):
            self.probe.select_full_quote(ui, lambda _: {**proof, "end": 0}, timeout, text, failed)
        self.assertEqual(failed["quote_selection"]["status"], "FAIL")
        self.assertEqual(failed["quote_selection"]["selection"]["end"], 0)

    def test_answer_does_not_become_correctness_claim(self):
        task = {
            "scope": "runtime.answer",
            "outcome": "unmeasured",
            "conditions": json.dumps(
                {"answer": {**self.probe.ai_receipt_contract()[1][0], "answer": "correct answer"}}
            ),
        }
        self.assertEqual(self.probe.inference_status(task), "EXECUTED_CANDIDATE_NOT_EVALUATED")
        self.assertEqual(
            self.probe.inference_status(
                {**task, "conditions": json.dumps({"answer": {"model": "SIMULATED-model"}})}
            ),
            "UNVERIFIED",
        )
        self.assertEqual(self.probe.inference_status({**task, "outcome": "failed"}), "NOT_EXECUTED")

    def test_harness_separate_branch_retains_finally(self):
        source = (ROOT / "scripts/probes/aaos01_tauri_webdriver_loop.py").read_text(
            encoding="utf-8"
        )
        tree = ast.parse(source)
        main = next(
            node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "main"
        )
        branch = next(
            node
            for node in ast.walk(main)
            if isinstance(node, ast.If)
            and ast.unparse(node.test) == "args.grouped_common_owner_loop"
            and any(isinstance(child, ast.Raise) for child in node.body)
        )
        code = ast.unparse(branch)
        self.assertIn("run_grouped_loop", code)
        for forbidden in [
            "navigate_compatibility_space",
            "synthetic_course_loop(",
            "native_command(",
        ]:
            self.assertNotIn(forbidden, code)
        self.assertIn("grouped_run_ai", code)
        self.assertIn("report=receipt['grouped_common_owner_loop']", code)
        self.assertIn("compatibility fixtures", source)
        enclosing = next(
            node for node in ast.walk(main) if isinstance(node, ast.Try) and branch in node.body
        )
        self.assertTrue(enclosing.finalbody)
        self.assertTrue(
            any(
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Name)
                and node.func.id == "close_session"
                for node in ast.walk(enclosing)
            )
        )

    def test_declared_route_with_explicit_optin_attempts_ui_without_claiming_model_health(self):
        class FirstUIActionError(Exception):
            pass

        class ActualUI:
            def page(self, page):
                if page != "13":
                    raise AssertionError("wrong page")
                raise FirstUIActionError

        capability = {
            "capability": "machine.answer",
            "enabled": True,
            "registered": True,
            "health": "declared",
            "provider": {"worker_present": True, "interpreter_present": True},
        }
        with self.assertRaises(FirstUIActionError):
            self.probe.run_ai_stage(
                ActualUI(),
                lambda op, *_: (
                    {"capabilities": [capability]}
                    if op == "capabilities_list"
                    else {"knowledge_id": "exact", "status": "accepted"}
                ),
                None,
                None,
                {"knowledge_id": "exact"},
                {},
                True,
            )
        # No explicit opt-in means no route or grant is consulted.
        self.assertEqual(
            self.probe.run_ai_stage(None, None, None, None, {}, {}, False)["status"], "NOT_EXECUTED"
        )

    def test_persisted_task_conditions_requires_exact_json_text(self):
        self.assertEqual(
            self.probe.task_conditions({"conditions": '{"answer_id":"exact"}'}),
            {"answer_id": "exact"},
        )
        for invalid in [{"answer_id": "exact"}, None, "[]", "null", "bad-json"]:
            with (
                self.subTest(invalid=invalid),
                self.assertRaises((AssertionError, json.JSONDecodeError)),
            ):
                self.probe.task_conditions({"conditions": invalid})

    def ai_fixture(self):
        grant = {
            "document_id": "original-grant",
            "version": 1,
            "content_sha256": "a" * 64,
            "purpose": "original",
        }
        original = {
            "schema": "archeaxis.machine-answer/v1",
            "answer_id": "answer",
            "knowledge_id": "original-knowledge",
            "question": "question",
            "answer": {
                "answer": "A correct actual-answer-shaped test value",
                **self.probe.ai_receipt_contract()[1][0],
            },
            "authority": "candidate",
            "request": {"context_grant": grant, "knowledge_id": "original-knowledge", "question": "question", "context_sha256": hashlib.sha256(b"Original accepted body").hexdigest()},
        }
        task = {
            "task_id": "answer",
            "scope": "runtime.answer",
            "outcome": "unmeasured",
            "knowledge_version": "original-knowledge@v1",
            "model_version": self.probe.ai_receipt_contract()[1][0]["model"],
            "retest_of": None,
            "conditions": json.dumps(original),
        }
        authored = {
            "actor": "ENGINEERING_AUTHORED_INTERVENTION_NOT_OWNER",
            "body": "Authored clarification",
            "note": "Not independent model-error evidence",
        }
        correction = {
            "answer_id": "answer",
            "failed_task_id": "evaluation_answer",
            "corrects_knowledge_id": "original-knowledge",
            "question": "question",
            "machine_answer": original["answer"]["answer"],
            "corrected_answer": authored["body"],
            "error_note": authored["note"],
            "reviewer": authored["actor"],
            "correction_candidate_id": "corrected-knowledge",
        }
        failed = {
            "task_id": "evaluation_answer",
            "scope": "runtime.evaluation.failed",
            "outcome": "failed",
            "conditions": json.dumps({**original, "correction": correction}),
        }
        candidate = {
            "knowledge_id": "corrected-knowledge",
            "body": authored["body"],
            "source_id": None,
            "anchor_id": None,
            "status": "candidate",
        }
        return grant, original, task, authored, failed, candidate

    def test_original_task_and_corrected_lineage_preserve_correct_answer(self):
        grant, original, task, authored, failed, candidate = self.ai_fixture()
        self.assertEqual(
            self.probe.assert_inference_task(task, "original-knowledge", "question", grant),
            original,
        )
        self.probe.assert_correction_lineage(original, failed, candidate, authored)
        self.assertIn("correct actual", original["answer"]["answer"])
        self.assertEqual(self.probe.inference_status(task), "EXECUTED_CANDIDATE_NOT_EVALUATED")
        for field in [
            "answer_id",
            "corrects_knowledge_id",
            "question",
            "machine_answer",
            "corrected_answer",
            "error_note",
            "reviewer",
            "correction_candidate_id",
        ]:
            changed = copy.deepcopy(failed)
            body = json.loads(changed["conditions"])
            body["correction"][field] = "another"
            changed["conditions"] = json.dumps(body)
            with self.subTest(field=field), self.assertRaises(AssertionError):
                self.probe.assert_correction_lineage(original, changed, candidate, authored)
        for field in ["source_id", "anchor_id"]:
            with self.subTest(field=field), self.assertRaises(AssertionError):
                self.probe.assert_correction_lineage(
                    original, failed, {**candidate, field: "invented-source"}, authored
                )

    def test_retest_requires_new_exact_grant_and_failed_ancestor(self):
        grant, original, task, _, failed, candidate = self.ai_fixture()
        new_grant = {**grant, "document_id": "independent-retest-grant", "purpose": "retest"}
        retest = {
            **original,
            "schema": "archeaxis.machine-retest/v1",
            "answer_id": "retest",
            "retest_task_id": "retest",
            "knowledge_id": "corrected-knowledge",
            "retest_of": "evaluation_answer",
            "request": {"knowledge_id": "corrected-knowledge", "question": "question", "retest_of": "evaluation_answer", "max_tokens": 2048, "context_grant": new_grant},
            "prior": {"conditions": json.loads(failed["conditions"])},
        }
        retest["execution_request"] = {"schema": "archeaxis.machine-retest-execution/v1",
            "request": copy.deepcopy(retest["request"]),
            "context_sha256": hashlib.sha256(candidate["body"].encode("utf-8")).hexdigest()}
        proof = {
            **task,
            "task_id": "retest",
            "scope": "runtime.retest",
            "knowledge_version": "corrected-knowledge@v1",
            "retest_of": "evaluation_answer",
            "conditions": json.dumps(retest),
        }
        self.probe.assert_inference_task(
            proof, "corrected-knowledge", "question", new_grant, "runtime.retest"
        )
        self.assertEqual(self.probe.inference_status(proof), "EXECUTED_CANDIDATE_NOT_EVALUATED")
        binding = self.probe.receipt_binding(proof, {**candidate, "status": "accepted"}, "question", new_grant, prior_failed_task=failed)
        self.assertEqual(binding["status"], "RECEIPT_BINDINGS_VALIDATED")
        with self.assertRaises(AssertionError):
            self.probe.assert_inference_task(
                proof, "corrected-knowledge", "question", grant, "runtime.retest"
            )
        with self.assertRaises(AssertionError):
            self.probe.assert_inference_task(
                {**proof, "retest_of": "other-failure"},
                "corrected-knowledge",
                "question",
                new_grant,
                "runtime.retest",
            )

    def test_authored_intervention_requires_explicit_actual_model(self):
        with self.assertRaisesRegex(AssertionError, "actual-model"):
            self.probe.run_ai_stage(None, None, None, None, {}, {}, False, True)
        source = (ROOT / "scripts/probes/aaos01_tauri_webdriver_loop.py").read_text(
            encoding="utf-8"
        )
        self.assertIn("args.grouped_authored_intervention and not args.grouped_run_ai", source)
        self.assertIn("authored_intervention=args.grouped_authored_intervention", source)

    def test_restored_old_grant_refusal_observed_only_through_ui_without_new_task(self):
        grant, original, task, _, _, _ = self.ai_fixture()
        document = {
            **grant,
            "title": "original",
            "editor_json": {"attrs": {"archeaxis_context_grant": {"purpose": "original", "knowledge_id": "original-knowledge"}}},
        }
        stage = {
            "original_grant": document,
            "original_answer": original,
            "status": "EXECUTED_CANDIDATE_NOT_EVALUATED",
            "knowledge_before": {"knowledge_id": "original-knowledge", "status": "accepted", "body": "original body"},
        }
        actions, reads, waits = [], [], []

        normalized = {"operation": "answer", "request": {
            "knowledge_id": "original-knowledge", "question": "question", "max_tokens": 2048, "timeout_s": 120,
            "context_grant": self.probe.grant_snapshot(document), "asset_context_grant": None,
            "client_request_id": "machine_new_fixture", "retest_of": None,
        }}
        receipt = {"schema": "archeaxis.context-admission-refusal/v1", "reason_code": "RESTORED_GRANT_FENCED",
            "execution_state": "NOT_EXECUTED", "execution_scope": "CURRENT_INVOCATION", "prior_request_execution": "UNVERIFIED",
            "answer_published": False, "operation": "answer", "knowledge_id": "original-knowledge", "retest_of": None,
            "client_request_id": "machine_new_fixture", "grant": {k: document[k] for k in ("document_id", "version", "content_sha256")},
            "request_sha256": hashlib.sha256(json.dumps(normalized, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()}

        class UI:
            def js(self, script):
                if "原知识授权详细信息 ·" in script:
                    return {"document": copy.deepcopy(document),
                            "grant": copy.deepcopy(document["editor_json"]["attrs"]["archeaxis_context_grant"]),
                            "snapshot": self_probe.grant_snapshot(document),
                            "knowledge": copy.deepcopy(stage["knowledge_before"]), "current": True}
                self_script = script
                assert "contextAdmissionRefusal" in self_script
                return copy.deepcopy(receipt)

            def page(self, page):
                actions.append(("page", page))

            def click(self, label):
                actions.append(("click", label))

            def click_revealed_selector(self, selector):
                actions.append(("click_selector", selector))

            def click_revealed(self, label, scope):
                actions.append(("click", label))

            def type(self, label, text, tag):
                actions.append(("type", label, text, tag))

        def read(op, payload=None):
            reads.append((op, payload))
            if op == "machine_tasks_list":
                return {"items": [{"task_id": "answer"}], "next_cursor": None}
            if op == "machine_task_get":
                return copy.deepcopy(task)
            if op == "document_get":
                return copy.deepcopy(document)
            if op == "knowledge_get":
                return copy.deepcopy(stage["knowledge_before"])
            if op == "capabilities_list":
                return {
                    "capabilities": [
                        {"capability": "machine.answer", "enabled": True, "registered": True}
                    ]
                }
            raise AssertionError("Unexpected write or read " + op)

        self_probe = self.probe
        observed = self.probe.restored_grant_refusal(
            UI(), read, lambda script, **_: waits.append(script), stage
        )
        self.assertEqual(observed["status"], "PASS")
        self.assertTrue(observed["tasks_unchanged"])
        self.assertEqual(observed["exact_core_reason"], "RESTORED_GRANT_FENCED")
        self.assertEqual(observed["execution_scope"], "CURRENT_INVOCATION")
        self.assertEqual(observed["prior_request_execution"], "UNVERIFIED")
        for field in ("reason_code", "execution_scope", "prior_request_execution", "knowledge_id", "request_sha256", "grant"):
            bad = {**receipt, field: "mismatch"}
            with self.assertRaises(AssertionError):
                self.probe.restored_admission_receipt(bad, document, "original-knowledge", "question")
        with self.assertRaises(AssertionError):
            self.probe.restored_admission_receipt(None, document, "original-knowledge", "question")
        self.assertIn(("type", "实际问题", "question", "textarea"), actions)
        self.assertIn(("click", "执行本地机器回答"), actions)
        self.assertTrue(any("本地知识库明确拒绝此回答请求" in script for script in waits))
        self.assertTrue(all(op in self.probe.READ_OPERATIONS for op, _ in reads))
        self.assertEqual(
            self.probe.restored_grant_refusal(None, None, None, {})["status"], "NOT_EXECUTED"
        )
        task_reads = [0]

        def changed_task_read(op, payload=None):
            value = read(op, payload)
            if op == "machine_task_get":
                task_reads[0] += 1
                if task_reads[0] > 1:
                    return {**value, "model_version": "changed-after-request"}
            return value

        with self.assertRaisesRegex(AssertionError, "created/changed"):
            self.probe.restored_grant_refusal(UI(), changed_task_read, lambda *_, **__: None, stage)

        with self.assertRaisesRegex(AssertionError, "partial page"):
            self.probe.machine_tasks(lambda *_: {"items": [], "next_cursor": "next-page"})

    def test_simulated_full_helper_actual_shaped_answer_adoption_new_grant_retest(self):
        self.exercise_simulated_ai(False)
        self.exercise_simulated_ai(True)

    def test_grouped_rejects_undeclared_stub_mock_and_wrong_frozen_request(self):
        for mutation in ("undeclared_model", "stub_model", "mock_model", "wrong_original_request"):
            with self.subTest(mutation=mutation):
                self.exercise_simulated_ai(True, mutation)

    def test_grouped_retest_without_exact_execution_body_is_unverified(self):
        for mutation in ("missing_retest_context", "wrong_retest_body"):
            with self.subTest(mutation=mutation):
                self.exercise_simulated_ai(True, mutation)

    def exercise_simulated_ai(self, intervention, mutation=None, selected_max_tokens=None, save_deep_binding=False):
        docs, tasks, actions, reads, fields = {}, {}, [], [], {}
        knowledge = {
            "knowledge_id": "original-knowledge",
            "body": "Preserved original bytes differ from document revisions",
            "status": "accepted",
        }
        candidate = {}
        bound = [knowledge["knowledge_id"]]
        probe = self.probe
        saved_configuration = {}
        def save_binding(ui, read, wait, stage, model, purposes, *, budget=1024):
            profile = {"model":model,"max_tokens":budget,"timeout_s":120}
            saved_configuration.update(resolved={p:{"purpose":p,"lane":"deep","profile":profile} for p in purposes})
            stage["saved_deep_binding"] = copy.deepcopy(saved_configuration)

        class UI:
            diagnostic_open = False

            def page(self, page):
                actions.append(("page", page))

            def click_revealed(self, label, scope=""):
                actions.append(("revealed_click", label, scope))
                if label == "关闭运行诊断":
                    assert self.diagnostic_open and scope == "//*[@role='dialog']"
                    self.diagnostic_open = False

            def click_revealed_selector(self, selector):
                assert selector == "//section[@aria-label='项目记忆与上下文内容' and not(ancestor-or-self::*[@hidden])]//button[@data-diagnostic-label='完整上下文授权']"
                actions.append(("diagnostic_click", selector))
                self.diagnostic_open = True

            def js(self, script):
                if script == probe.CONTEXT_GRANT_DIAGNOSTIC_OBSERVATION:
                    assert self.diagnostic_open
                    return {"schema": "archeaxis.context-grant/v1", "knowledge_id": bound[0],
                            "state": "candidate", "consumer": "local-machine",
                            "provenance": [{"kind": "knowledge", "knowledge_id": bound[0]}]}
                assert '本地模型清单探测结果' in script
                return '清单已读取，共 1 项；声明模型已列出。加载状态未知，推理尚未验证。'

            def click_selector(self, selector):
                actions.append(("checkbox", selector))
                fields["operation"] = "retest" if "允许本地复测" in selector else "answer"

            def type(self, label, text, tag="input", scope=""):
                actions.append(("type", label, tag, scope))
                fields[label] = text

            def click(self, label, scope=""):
                actions.append(("click", label, scope))
                if label == "明确授权并保存":
                    ident = "grant-" + str(len(docs) + 1)
                    grant = {
                        "purpose": fields["用途"],
                        "consumer": "local-machine",
                        "operations": [fields["operation"]],
                        "state": "granted",
                        "knowledge_id": bound[0],
                    }
                    docs[ident] = {
                        "document_id": ident,
                        "title": fields["用途"],
                        "version": 1,
                        "content_sha256": "a" * 64,
                        "editor_json": {"attrs": {"archeaxis_context_grant": grant}},
                    }
                elif label == "执行本地机器回答":
                    body = {
                        "schema": "archeaxis.machine-answer/v1",
                        "answer_id": "actual-shaped-answer",
                        "question": fields["实际问题"],
                        "knowledge_id": knowledge["knowledge_id"],
                        "authority": "candidate",
                        "answer": {
                            **probe.ai_receipt_contract()[1][0],
                            "answer": "A correct explanation; no actual error claimed",
                            "usage": None, "usage_status":"UNKNOWN", "cost":None, "cost_status":"UNKNOWN",
                            "finish_reason": "stop",
                            "truncated": False,
                        },
                        "request": {
                            "knowledge_id": knowledge["knowledge_id"],
                            "question": fields["实际问题"],
                            "context_grant": probe.grant_snapshot(docs["grant-1"]),
                            "context_sha256": hashlib.sha256(
                                knowledge["body"].encode()
                            ).hexdigest(),
                        },
                    }
                    if selected_max_tokens is not None:
                        body["request"]["max_tokens"] = saved_configuration["resolved"]["answer"]["profile"]["max_tokens"] if save_deep_binding else selected_max_tokens
                    if save_deep_binding:
                        resolved = saved_configuration["resolved"]["answer"]
                        body["answer"].update(requested_model=resolved["profile"]["model"], observed_model=resolved["profile"]["model"], answer_source="content")
                        body["request"].update(model_configuration=copy.deepcopy(resolved),resolved_model=copy.deepcopy(resolved),model=resolved["profile"]["model"],timeout_s=120)
                    if mutation in ("undeclared_model", "stub_model", "mock_model"):
                        body["answer"]["model"] = {"undeclared_model": "configured-model", "stub_model": "local-stub", "mock_model": "mock-qwen"}[mutation]
                    if mutation == "wrong_original_request":
                        body["request"]["knowledge_id"] = "other-knowledge"
                    tasks[body["answer_id"]] = {
                        "task_id": body["answer_id"],
                        "scope": "runtime.answer",
                        "outcome": "unmeasured",
                        "knowledge_version": knowledge["knowledge_id"] + "@v1",
                        "model_version": body["answer"]["model"],
                        "retest_of": None,
                        "conditions": json.dumps(body),
                    }
                elif label == "记录使用者纠正候选":
                    original = json.loads(tasks["actual-shaped-answer"]["conditions"])
                    candidate.update(
                        knowledge_id="corrected-knowledge",
                        body=fields["正确答案"],
                        status="candidate",
                        source_id=None,
                        anchor_id=None,
                    )
                    correction = {
                        "answer_id": original["answer_id"],
                        "failed_task_id": "evaluation_" + original["answer_id"],
                        "corrects_knowledge_id": original["knowledge_id"],
                        "question": original["question"],
                        "machine_answer": original["answer"]["answer"],
                        "corrected_answer": fields["正确答案"],
                        "error_note": fields["具体错误依据"],
                        "reviewer": fields["纠正提交者"],
                        "correction_candidate_id": candidate["knowledge_id"],
                    }
                    tasks[correction["failed_task_id"]] = {
                        "task_id": correction["failed_task_id"],
                        "scope": "runtime.evaluation.failed",
                        "outcome": "failed",
                        "conditions": json.dumps({**original, "correction": correction}),
                    }
                elif label == "接受纠正知识":
                    candidate["status"] = "accepted"
                elif label == "为此纠正知识建立独立复测授权":
                    bound[0] = candidate["knowledge_id"]
                elif label == "以已接受纠正知识运行独立复测":
                    original = json.loads(tasks["actual-shaped-answer"]["conditions"])
                    failed_id = "evaluation_" + original["answer_id"]
                    body = {
                        **original,
                        "schema": "archeaxis.machine-retest/v1",
                        "answer_id": "actual-shaped-retest",
                        "retest_task_id": "actual-shaped-retest",
                        "knowledge_id": candidate["knowledge_id"],
                        "retest_of": failed_id,
                        "request": {"knowledge_id": candidate["knowledge_id"], "question": original["question"],
                                    "retest_of": failed_id, "max_tokens": 2048,
                                    "context_grant": probe.grant_snapshot(docs["grant-2"])},
                        "prior": {"conditions": json.loads(tasks[failed_id]["conditions"])},
                    }
                    body["execution_request"] = {"schema": "archeaxis.machine-retest-execution/v1",
                        "request": copy.deepcopy(body["request"]),
                        "context_sha256": hashlib.sha256(candidate["body"].encode("utf-8")).hexdigest()}
                    if mutation == "missing_retest_context":
                        del body["execution_request"]
                    if mutation == "wrong_retest_body":
                        body["execution_request"]["context_sha256"] = hashlib.sha256(knowledge["body"].encode("utf-8")).hexdigest()
                    tasks[body["answer_id"]] = {
                        "task_id": body["answer_id"],
                        "scope": "runtime.retest",
                        "outcome": "unmeasured",
                        "knowledge_version": candidate["knowledge_id"] + "@v1",
                        "model_version": body["answer"]["model"],
                        "retest_of": failed_id,
                        "conditions": json.dumps(body),
                    }

        def read(op, payload=None):
            self.assertIn(op, probe.READ_OPERATIONS)
            reads.append(op)
            payload = payload or {}
            if op == "machine_configuration":
                return {"schema":"archeaxis.machine-configuration/v1","availability":"CONFIGURED_UNVERIFIED","network_performed":False,"inference_status":"NOT_EXECUTED","loaded_status":"UNKNOWN","model_identity":None,"usage":None,"cost":None}
            if op == "capabilities_list":
                return {
                    "capabilities": [
                        {
                            "capability": "machine.answer",
                            "enabled": True,
                            "registered": True,
                            "health": "declared",
                            "provider": {
                                "worker_present": True,
                                "interpreter_present": True,
                            },
                        }
                    ]
                }
            if op == "knowledge_get":
                return copy.deepcopy(
                    knowledge if payload["id"] == knowledge["knowledge_id"] else candidate
                )
            if op == "machine_contexts_list":
                return {
                    "items": [
                        {k: d[k] for k in ["document_id", "title", "version", "content_sha256"]}
                        for d in docs.values()
                    ],
                    "next_cursor": None,
                }
            if op == "document_get":
                return copy.deepcopy(docs[payload["document_id"]])
            if op == "machine_tasks_list":
                return {"items": [{"task_id": key} for key in tasks], "next_cursor": None}
            if op == "machine_task_get":
                return copy.deepcopy(tasks[payload["task_id"]])
            raise AssertionError("Unexpected op " + op)

        result = {}
        with patch.object(probe, "save_deep_model_binding", save_binding), patch.object(probe, "select_saved_deep_lane", lambda *_:None):
            stage = probe.run_ai_stage(
                UI(), read, lambda _: "", lambda *_, **__: None,
                {"knowledge_id": knowledge["knowledge_id"]}, result, True, intervention,
                selected_model=probe.ai_receipt_contract()[1][0]["model"] if save_deep_binding else None,
                selected_max_tokens=selected_max_tokens, save_deep_binding=save_deep_binding,
            )
        if mutation in ("undeclared_model", "stub_model", "mock_model", "wrong_original_request"):
            self.assertEqual(stage["status"], "UNVERIFIED")
            self.assertEqual(stage["receipt_binding"]["status"], "UNVERIFIED")
            self.assertEqual(stage["correction"], "NOT_EXECUTED")
            self.assertFalse(any(action[1] == "记录使用者纠正候选" for action in actions))
            return
        self.assertEqual(stage["status"], "EXECUTED_CANDIDATE_NOT_EVALUATED")
        self.assertEqual(stage["receipt_binding"]["status"], "RECEIPT_BINDINGS_VALIDATED")
        self.assertEqual(stage["receipt_binding"]["actual_model_execution"], "NOT_PROVEN_BY_RECEIPT_HELPER")
        self.assertIn(("type", "实际问题", "textarea", ""), actions)
        self.assertEqual(
            json.loads(tasks["actual-shaped-answer"]["conditions"])["answer"]["answer"],
            "A correct explanation; no actual error claimed",
        )
        if intervention:
            self.assertEqual(
                stage["correction"], "EXECUTED_AUTHORED_INTERVENTION_NOT_INDEPENDENT_ERROR"
            )
            self.assertEqual(stage["retest"], "UNVERIFIED" if mutation in ("missing_retest_context", "wrong_retest_body") else "EXECUTED_CANDIDATE_NOT_EVALUATED")
            self.assertEqual(stage["retest_receipt_binding"]["status"], "UNVERIFIED" if mutation in ("missing_retest_context", "wrong_retest_body") else "RECEIPT_BINDINGS_VALIDATED")
            self.assertFalse(stage["authored_intervention"]["independent_error_adjudication"])
            self.assertIn("not independent model-failure evidence", stage["semantic_limitation"])
            self.assertNotEqual(
                stage["original_grant"]["document_id"], stage["retest_grant"]["document_id"]
            )
            self.assertEqual(len(result["actual_tasks"]), 3)
        else:
            self.assertEqual(stage["correction"], "NOT_EXECUTED")
            self.assertEqual(stage["retest"], "NOT_EXECUTED")
            self.assertEqual(len(tasks), 1)
            self.assertFalse(any(action[1] == "记录使用者纠正候选" for action in actions))

        return result

    def test_required_actual_ai_chain_revalidates_tasks_and_rejects_incomplete_execution(self):
        result = self.exercise_simulated_ai(True)
        result["restored_grant_refusal"] = {"status": "PASS"}
        result["capability_toggle"] = {"status": "PASS"}
        # Explicit SIMULATED observation for this strict-gate fixture only.
        for task in (result["ai_progress"]["task"], result["ai_progress"]["retest_task"]):
            conditions = json.loads(task["conditions"])
            answer = conditions["answer"]
            answer.update(requested_model=answer["model"], observed_model=answer["model"],
                          answer_source={"openai": "content", "ollama": "response"}[answer["protocol"]])
            task["conditions"] = json.dumps(conditions)
        self.probe.assert_actual_ai_chain(result)
        for task_key in ("task", "retest_task"):
            for key, changed in (("observed_model", None), ("observed_model", "different"), ("requested_model", None), ("answer_source", "reasoning_content")):
                bad = copy.deepcopy(result)
                task = bad["ai_progress"][task_key]
                conditions = json.loads(task["conditions"])
                conditions["answer"][key] = changed
                task["conditions"] = json.dumps(conditions)
                with self.subTest(task=task_key, field=key, value=changed), self.assertRaises(AssertionError):
                    self.probe.assert_actual_ai_chain(bad)
        for field in ("status", "retest"):
            bad = copy.deepcopy(result)
            bad["ai_progress"][field] = "NOT_EXECUTED"
            with self.subTest(field=field), self.assertRaises(AssertionError):
                self.probe.assert_actual_ai_chain(bad)
        for key, value in (("truncated", True), ("finish_reason", "length"), ("finish_reason", None), ("model", "mock")):
            bad = copy.deepcopy(result)
            task = bad["ai_progress"]["retest_task"]
            conditions = json.loads(task["conditions"])
            conditions["answer"][key] = value
            task["conditions"] = json.dumps(conditions)
            with self.subTest(key=key, value=value), self.assertRaises(AssertionError):
                self.probe.assert_actual_ai_chain(bad)
        for field in ("restored_grant_refusal", "capability_toggle"):
            bad = copy.deepcopy(result)
            bad[field]["status"] = "NOT_EXECUTED"
            with self.subTest(field=field), self.assertRaises(AssertionError):
                self.probe.assert_actual_ai_chain(bad)

    def capability_fixture(self):
        frozen = {
            "job_id": "read_exact",
            "request_id": "read_run_exact",
            "body": {"deadline_ms": 60000, "split": False, "words": False},
        }
        refused = {
            "job_id": "read_exact",
            "input_ref": "source-exact",
            "kind": "text",
            "state": "queued",
            "attempt": None,
            "request_id": None,
            "attempts": [],
            "attempts_capped": False,
        }
        succeeded = {
            **refused,
            "state": "succeeded",
            "attempt": 1,
            "request_id": "read_run_exact",
            "attempts": [
                {
                    "attempt": 1,
                    "request_id": "read_run_exact",
                    "state": "succeeded",
                    "budget": {**frozen["body"], "capability": "text.extract"},
                    "steps": {
                        "durable_claim": "RECORDED",
                        "worker_response_commit": "RECORDED",
                        "terminal_write": "RECORDED",
                    },
                    "checkpoint": {"status": "CORE_COMMITTED"},
                }
            ],
        }
        return frozen, refused, succeeded

    def test_refusal_empty_attempts_and_retry_full_identity_negative_guards(self):
        frozen, refused, succeeded = self.capability_fixture()
        self.probe.assert_unadmitted(refused, frozen["job_id"], "source-exact")
        self.probe.assert_single_attempt(succeeded, frozen, "source-exact")
        for field, changed in [
            ("attempt", 1),
            ("request_id", "consumed"),
            ("state", "running"),
            ("attempts", [succeeded["attempts"][0]]),
            ("input_ref", "another-source"),
            ("attempts_capped", True),
        ]:
            with self.subTest(refusal=field), self.assertRaises(AssertionError):
                self.probe.assert_unadmitted(
                    {**refused, field: changed}, frozen["job_id"], "source-exact"
                )
        for field, changed in [
            ("request_id", "another-request"),
            ("attempt", 2),
            ("state", "failed"),
            ("input_ref", "another-source"),
            ("attempts_capped", True),
            ("attempts", succeeded["attempts"] * 2),
        ]:
            with self.subTest(retry=field), self.assertRaises(AssertionError):
                self.probe.assert_single_attempt(
                    {**succeeded, field: changed}, frozen, "source-exact"
                )
        changed = copy.deepcopy(succeeded)
        changed["attempts"][0]["budget"]["split"] = True
        with self.assertRaises(AssertionError):
            self.probe.assert_single_attempt(changed, frozen, "source-exact")
        text = "Authored source text\n"
        output = {
            "content": text,
            "metadata": {
                "kind": "text",
                "sha256": hashlib.sha256(text.encode()).hexdigest(),
                "byte_length": len(text.encode()),
            },
        }
        self.probe.assert_text_output(output, text)
        with self.assertRaises(AssertionError):
            self.probe.assert_text_output({**output, "content": "other"}, text)
        with self.assertRaises(AssertionError):
            self.probe.assert_text_output(
                {**output, "metadata": {**output["metadata"], "sha256": "bad"}}, text
            )

    def test_simulated_native_capability_controls_recover_exact_frozen_request(self):
        result, actions, restarts = self.exercise_capability_probe()
        self.assertEqual(result["after_enable"]["receipt_buttons"], ["未受理请求与能力记录"])
        self.assertEqual(result["after_enable_refusal"]["proof"]["admission_state"], "NOT_ADMITTED")
        self.assertEqual(result["after_enable_refusal"]["attempt"]["request_id"], result["frozen"]["request_id"])
        self.assertEqual(
            [
                result[key]
                for key in [
                    "status",
                    "execution_refusal",
                    "frozen_intent_restart",
                    "enable_without_execution",
                    "same_request_retry",
                    "host_restart_result",
                ]
            ],
            ["PASS"] * 6,
        )
        self.assertEqual(restarts, [False, False, True])
        enable_index = actions.index(
            ("click", "启用文字解析", "//section[@aria-label='处理能力恢复']")
        )
        retries = [i for i, action in enumerate(actions) if action ==
                   ("click", "重试上次处理", "//section[@aria-label='真实转换产物']")]
        self.assertEqual(len(retries), 2)
        self.assertLess(retries[0], enable_index, "disabled same-key proof refresh is a separate action")
        retry_index = retries[1]
        self.assertGreater(retry_index, enable_index)
        self.assertFalse(any(action[0] == "page" for action in actions[enable_index:retry_index]))

    def test_simulated_p15_radix_panel_state_and_error_attribution(self):
        # Correct panel already selected with collapsed rail: never force the rail open.
        _, actions, _ = self.exercise_capability_probe(state_overrides={"rail_expanded": False, "resource_settings": True})
        self.assertFalse(any(".sideglass-dock-toggle" in str(action) for action in actions))
        self.assertFalse(any("@role='tab'" in str(action) for action in actions))
        self.assertIn(("click", "刷新工作区能力设置", ""), actions)

        # Unselected tab with collapsed rail: use the real rail toggle and tab, restore rail.
        _, actions, _ = self.exercise_capability_probe(state_overrides={"rail_expanded": False, "resource_settings": False})
        self.assertIn(('selector', '.sideglass-dock-toggle[aria-expanded="false"]'), actions)
        self.assertIn(('selector', '.sideglass-dock-toggle[aria-expanded="true"]'), actions)
        self.assertTrue(any("@role='tab'" in str(action) and "接入来源与运行设置" in str(action) for action in actions))
        toggle_indices = [i for i, action in enumerate(actions) if ".sideglass-dock-toggle" in str(action)]
        tab_indices = [i for i, action in enumerate(actions) if "@role='tab'" in str(action)]
        self.assertEqual(len(toggle_indices), 2)
        self.assertLess(toggle_indices[0], tab_indices[0])
        self.assertLess(tab_indices[0], toggle_indices[1])

        # Correct panel selected with expanded rail: no toggle required.
        _, actions, _ = self.exercise_capability_probe(state_overrides={"rail_expanded": True, "resource_settings": True})
        self.assertFalse(any(".sideglass-dock-toggle" in str(action) for action in actions))

        # Negative cases: panel identity, collapsed-hidden panel and duplicate targets.
        for overrides in (
            {"dom_panel_id": "other-panel"},
            {"wrong_panel": True},
            {"panel_hidden": True},
            {"duplicate_tab": True},
            {"duplicate_panel": True},
            {"duplicate_settings": True},
            {"duplicate_refresh": True},
        ):
            with self.subTest(overrides=overrides):
                with self.assertRaises(AssertionError):
                    self.exercise_capability_probe(state_overrides=overrides)

        # Errors and duplicate buttons outside the bound panel must not be mistaken for the panel.
        _, actions, _ = self.exercise_capability_probe(
            state_overrides={"foreign_disable": True, "foreign_refresh": True, "alert_text": "能力变更未确认"}
        )
        disable_actions = [action for action in actions if "禁用文字解析" in str(action)]
        self.assertEqual(len(disable_actions), 1)
        self.assertIn("@id='probe-resources-panel'", disable_actions[0][1])
        self.assertIn(("click", "刷新工作区能力设置", ""), actions)

    def test_simulated_enable_must_not_autoexecute_and_retry_cannot_change_identity(self):
        with self.assertRaisesRegex(AssertionError, "automatically"):
            self.exercise_capability_probe(autoexecute=True)
        with self.assertRaises(AssertionError):
            self.exercise_capability_probe(wrong_retry=True)
        with self.assertRaises(AssertionError):
            self.exercise_capability_probe(wrong_budget=True)
        with self.assertRaisesRegex(AssertionError, "Restart silently executed"):
            self.exercise_capability_probe(restart_execute=True)
        with self.assertRaises(AssertionError):
            self.exercise_capability_probe(changed_journal=True)

    def test_refusal_and_restored_receipts_must_bind_same_request_and_budget(self):
        result, _, _ = self.exercise_capability_probe()
        self.assertEqual(result["status"], "PASS")
        self.assertEqual(result["frozen"]["body"], {"deadline_ms": 60000, "split": False, "words": False})
        with self.assertRaisesRegex(AssertionError, "NOT_ADMITTED text.extract proof"):
            self.exercise_capability_probe(bad_refusal_proof=True)
        with self.assertRaises(AssertionError):
            self.exercise_capability_probe(refusal_budget_ms=1000)
        with self.assertRaisesRegex(AssertionError, "Refusal attempt identity differs"):
            self.exercise_capability_probe(refusal_attempt_mismatch=True)
        with self.assertRaisesRegex(AssertionError, "Restored receipt changed"):
            self.exercise_capability_probe(restored_receipt_tamper=True)
        with self.assertRaises(AssertionError):
            self.exercise_capability_probe(duplicate_refusal_button=True)

    def exercise_capability_probe(self, autoexecute=False, wrong_retry=False, wrong_budget=False, restart_execute=False, changed_journal=False, bad_refusal_proof=False, refusal_budget_ms=None, refusal_attempt_mismatch=False, restored_receipt_tamper=False, duplicate_refusal_button=False, state_overrides=None):
        frozen, refused, succeeded = self.capability_fixture()
        # Match the native UUID-shaped request text; pure tests never execute a host or model.
        frozen["request_id"] = "read_run_1234-abcd"
        succeeded["request_id"] = frozen["request_id"]
        succeeded["attempts"][0]["request_id"] = frozen["request_id"]
        state = {
            "enabled": True,
            "new_job": False,
            "status": copy.deepcopy(refused),
            "page": "#page=06",
            "finished": False,
            "hydrated": False,
            "journal": None,
            "diagnostic": False,
            "diagnostic_label": None,
            "resource_settings": True,
            "rail_expanded": False,
            "panel_id": "probe-resources-panel",
        }
        state.update(state_overrides or {})
        actions, restarts = [], []
        text = "Authored source text\n"
        output = {
            "content": text,
            "metadata": {
                "kind": "text",
                "sha256": hashlib.sha256(text.encode()).hexdigest(),
                "byte_length": len(text.encode()),
            },
        }
        document = {
            "title": "source.txt",
            "document_id": "document-exact",
            "source_revision": "a" * 64,
            "source_id": "source-exact", "version": 1,
            "content_sha256": hashlib.sha256(text.encode()).hexdigest(),
            "text_projection": text,
            "editor_json": {"type": "doc", "content": [
                {"type": "paragraph", "attrs": {"block_id": "block-exact"}, "content": [
                    {"type": "text", "text": text.removesuffix("\n")}, {"type": "hardBreak"},
                ]},
            ]},
        }
        transform = {
            "source_id": "source-exact",
            "job_id": frozen["job_id"],
            "raw_sha256": document["source_revision"],
            "content": text,
        }
        quality = {
            "job_id": frozen["job_id"],
            "state": "succeeded",
            "engine": "actual-shaped-test-engine",
        }

        class UI:
            def page(self, page):
                state["page"] = "#page=" + page
                actions.append(("page", page))

            def click_selector(self, selector, reason=None):
                actions.append(("selector", selector))
                if selector == '.diagnostic-center button[aria-label="关闭系统与诊断"]':
                    state["diagnostic"] = False
                    state["diagnostic_label"] = None
                elif selector == '.sideglass-dock-toggle[aria-expanded="false"]':
                    assert state["rail_expanded"] is False, "side rail toggle state mismatch"
                    state["rail_expanded"] = True
                elif selector == '.sideglass-dock-toggle[aria-expanded="true"]':
                    assert state["rail_expanded"] is True, "side rail toggle state mismatch"
                    state["rail_expanded"] = False
                elif "@role='tab'" in selector and "接入来源与运行设置" in selector:
                    assert state["page"] == "#page=15"
                    assert state["rail_expanded"] is True, "tab requires the real expanded side rail"
                    state["resource_settings"] = True
                elif "data-diagnostic-label='文档与来源详细信息'" in selector or "文档与来源详细信息：文档与来源详细信息" in selector:
                    state["diagnostic"] = True
                    state["diagnostic_label"] = "文档与来源详细信息"
                elif "data-diagnostic-label='未受理请求与能力记录'" in selector:
                    self_test.assertIsNotNone(state["journal"])
                    self_test.assertTrue(
                        state.get("refreshed_refusal") if state["hydrated"] else not state["enabled"],
                        "Refusal recovery panel requires actual refusal of an explicit request",
                    )
                    state["diagnostic"] = True
                    state["diagnostic_label"] = "未受理请求与能力记录"
                elif "data-diagnostic-label='上次处理请求详情'" in selector:
                    self_test.assertIsNotNone(state["journal"])
                    self_test.assertTrue(state["hydrated"], "Last-request receipt button requires restored attempt")
                    state["diagnostic"] = True
                    state["diagnostic_label"] = "上次处理请求详情"
                elif "summary[normalize-space(.)='系统与诊断']" in selector and selector.endswith("/summary"):
                    pass
                elif "禁用文字解析" in selector:
                    state["enabled"] = False
                elif selector == "//*[@data-recovery-request=" + self_test.probe.xpath_literal(frozen["request_id"]) + "]//button[@data-recovery-action='restore']":
                    self_test.assertIsNotNone(state["journal"])
                    self_test.assertEqual(state["journal"]["request_id"], frozen["request_id"])
                    state["hydrated"] = True
                elif "打开文档" in selector:
                    assert state["page"] == "#page=02", "document selection requires library page"
                    state["page"] = "#page=03"
                else:
                    raise AssertionError("unexpected selector")

            def click_revealed_selector(self, selector):
                self.click_selector(selector)

            def open_reader_source_tools(self):
                self.click("整理此来源为知识候选")

            def click_revealed(self, label, scope=""):
                self.click(label, scope)

            def click(self, label, scope=""):
                actions.append(("click", label, scope))
                if label == "刷新工作区能力设置":
                    assert state.get("resource_settings"), "Capability refresh requires the real resource settings panel"
                elif label == "执行真实内容转换":
                    state["new_job"] = True
                    state["journal"] = {**copy.deepcopy(frozen), "source_id": "source-exact",
                        "source_revision": document["source_revision"], "kind": "text",
                        "surface": "manual", "mode": "single", "relative": None,
                        "origin_restore_epoch": "initial"}
                elif label == "启用文字解析":
                    state["enabled"] = True
                    if autoexecute:
                        state["status"] = copy.deepcopy(succeeded)
                elif label == "重试上次处理":
                    self_test.assertTrue(state["hydrated"], "retry needs explicit restored scene")
                    if not state["enabled"]:
                        self_test.assertEqual(state["status"], refused)
                        state["refreshed_refusal"] = True
                        return  # Fresh bound NOT_ADMITTED, still no durable attempt.
                    state["status"] = copy.deepcopy(succeeded)
                    if wrong_budget:
                        state["status"]["attempts"][0]["budget"]["deadline_ms"] = 1
                    if wrong_retry:
                        state["status"]["request_id"] = "another-request"
                    state["finished"] = True
                elif label == "关闭运行诊断":
                    state["diagnostic"] = False
                elif label not in {"刷新工作区能力设置", "整理此来源为知识候选"}:
                    raise AssertionError("unexpected click " + label)

        self_test = self
        def read(op, payload=None):
            self.assertIn(op, self.probe.READ_OPERATIONS)
            if op == "ui_state_read":
                self.assertIsNotNone(state["journal"])
                return {"schema": "archeaxis.ui-working-state/v1", "workspace_id": "b" * 32,
                    "restore_epoch": "initial", "state_revision": 1,
                    "state": {"drafts": {}, "opened_documents": [], "active_document": None,
                        "page_id": "03", "pending_jobs": {frozen["request_id"]: copy.deepcopy(state["journal"])}},
                    "draft_digests": {}, "pending_document_id": None,
                    "recovery_requires_confirmation": False, "recovery_candidates": None}
            if op == "capabilities_list":
                return {
                    "capabilities": [{"capability": "text.extract", "enabled": state["enabled"]}]
                }
            if op == "source_jobs":
                return {
                    "source_id": "source-exact",
                    "jobs_capped": False,
                    "jobs": [{"job_id": "folder-original"}]
                    + (
                        [{"job_id": frozen["job_id"], "state": state["status"]["state"]}]
                        if state["new_job"]
                        else []
                    ),
                }
            if op == "job_execution_status":
                return copy.deepcopy(state["status"])
            if op == "job_output":
                return copy.deepcopy(output)
            if op == "job_quality":
                return copy.deepcopy(quality)
            if op == "source_job_transform":
                return copy.deepcopy(transform)
            if op == "document_get":
                return copy.deepcopy(document)
            raise AssertionError("unexpected operation")

        def resource_dom():
            selected = state.get("resource_settings", False)
            expanded = state.get("rail_expanded", False)
            panel_id = state.get("panel_id", "probe-resources-panel")
            rail = '<aside class="sideglass-rail"' + ("" if expanded else " hidden") + '><button role="tab" aria-controls="' + panel_id + '" aria-selected="' + str(selected).lower() + '">接入来源与运行设置</button>'
            if state.get("duplicate_tab"):
                rail += '<button role="tab" aria-controls="' + panel_id + '" aria-selected="false">接入来源与运行设置</button>'
            rail += '</aside>'
            toggle = '<button class="sideglass-dock-toggle" aria-expanded="' + str(expanded).lower() + '"></button>'
            settings = ('<section aria-label="工作区能力设置与连接">'
                        '<button>刷新工作区能力设置</button>'
                        '<button aria-label="禁用文字解析">禁用文字解析</button>')
            if state.get("alert_text"):
                settings += '<p role="alert">' + state["alert_text"] + '</p>'
            settings += '</section>'
            if state.get("duplicate_settings"):
                settings += '<section aria-label="工作区能力设置与连接"><button>刷新工作区能力设置</button></section>'
            if state.get("duplicate_refresh"):
                settings = settings.replace('<button>刷新工作区能力设置</button>',
                                            '<button>刷新工作区能力设置</button><button>刷新工作区能力设置</button>', 1)
            dom_panel_id = state.get("dom_panel_id", panel_id)
            panel = '<div id="' + dom_panel_id + '" role="tabpanel"' + (" hidden" if state.get("panel_hidden") else "") + '>'
            panel += "" if state.get("wrong_panel") else settings
            panel += '</div>'
            if state.get("duplicate_panel"):
                panel += '<div id="' + dom_panel_id + '" role="tabpanel">' + settings + '</div>'
            foreign = ''
            if state.get("foreign_refresh"):
                foreign += '<section aria-label="工作区能力设置与连接"><button>刷新工作区能力设置</button></section>'
            if state.get("foreign_disable"):
                foreign += '<button aria-label="禁用文字解析">禁用文字解析</button>'
            return ('<main data-current-page-id="' + state["page"].removeprefix("#page=") + '"></main>'
                    '<section aria-label="资源与扩展内容">' + toggle + rail + panel + foreign + '</section>')

        def conversion_dom():
            markup = '<section aria-label="真实转换产物"><section aria-label="引文与知识候选"><details><summary>查看提取正文</summary><pre aria-label="Core 提取正文">' + html.escape(text) + '</pre></details></section>'
            if state["journal"] is not None and not state["finished"]:
                markup += '<p>已保留本次处理请求；单次处理上限 约 1 分 0 秒。检查或重试时沿用已保存的请求信息。</p>'
                markup += '<button>重试上次处理</button>'
                if not state["hydrated"] or state.get("refreshed_refusal"):
                    refusal_button = '<button data-diagnostic-label="未受理请求与能力记录" aria-label="查看诊断：未受理请求与能力记录">查看诊断</button>'
                    if duplicate_refusal_button:
                        refusal_button += refusal_button
                    markup += ('<section aria-label="处理能力恢复"><p>本地服务已确认本次处理请求未受理，当时“文字解析”未启用。'
                               '如需继续，请先启用，再手动重试原任务；启用仅改变当前工作区设置，不会自动执行。</p>'
                               '<button>启用文字解析</button>' + refusal_button + '</section>')
                else:
                    markup += '<button data-diagnostic-label="上次处理请求详情" aria-label="查看诊断：上次处理请求详情">查看诊断</button>'
            markup += '</section>'
            if state["diagnostic"] and state["diagnostic_label"] != "文档与来源详细信息":
                label = state["diagnostic_label"]
                if label == "未受理请求与能力记录":
                    budget = {"deadline_ms": refusal_budget_ms if refusal_budget_ms is not None else 60000, "split": False, "words": False}
                    proof = {
                        "schema": "archeaxis.job-admission-refusal/v1",
                        "code": "AAK-CAP-001",
                        "job_id": frozen["job_id"],
                        "request_id": frozen["request_id"],
                        "budget": budget,
                        "admission_state": "ADMITTED" if bad_refusal_proof else "NOT_ADMITTED",
                        "request_consumed": False,
                        "active_execution": False,
                        "enabled": False,
                        "same_request_retry_allowed": True,
                        "input_ref": "source-exact",
                        "kind": "text",
                        "capability": "text.extract",
                    }
                    attempt = {
                        "job_id": frozen["job_id"],
                        "request_id": "read_run_wrong" if refusal_attempt_mismatch else frozen["request_id"],
                        "source_id": "source-exact",
                        "source_revision": document["source_revision"],
                        "kind": "text",
                        "mode": "single",
                    }
                    payload = {"proof": proof, "attempt": attempt}
                else:
                    payload = {
                        "request_id": frozen["request_id"],
                        "job_id": frozen["job_id"],
                        "deadline_ms": 1000 if restored_receipt_tamper else 60000,
                    }
                markup += ('<div role="dialog" class="diagnostic-center"><section class="diagnostic-console" aria-label="诊断控制台"><ul>'
                           '<li data-diagnostic-selected="true"><details open><summary>' + html.escape(label) + ' · 运行操作 · synthetic</summary><pre>'
                           + html.escape(json.dumps(payload)) + '</pre></details></li></ul></section></div>')
            return markup

        def is_conversion_script(script):
            has_root = "真实转换产物" in script or json.dumps("真实转换产物")[1:-1] in script
            return (has_root and "资源与扩展内容" not in script) or "li[data-diagnostic-selected=true]" in script or ".diagnostic-center" in script

        def js(script):
            if "资源与扩展内容" in script:
                return evaluate(script, resource_dom())
            if is_conversion_script(script):
                return evaluate(script.replace("page:location.hash", "page:" + json.dumps(state["page"])), conversion_dom())
            if script.startswith("const visible=n") or script.startswith("const rows="):
                return evaluate(script, reader_dom(document, diagnostic=state.get("diagnostic", False)))
            return text

        def restart():
            restarts.append(state["enabled"])
            state["hydrated"] = False
            state["diagnostic"] = False
            state["diagnostic_label"] = None
            state["page"] = ""
            if state["journal"] is not None and not state["finished"]:
                if restart_execute:
                    state["status"] = copy.deepcopy(succeeded)
                if changed_journal:
                    state["journal"]["body"]["deadline_ms"] = 1

        def wait(script, *args, **kwargs):
            if "资源与扩展内容" in script:
                assert js(script), "Rendered resource settings predicate failed"
            elif is_conversion_script(script):
                assert evaluate(script, conversion_dom()), "Rendered conversion predicate failed"
            elif "data-current-page-id" in script or "诊断控制台" in script:
                assert evaluate(script, reader_dom(document, diagnostic=state.get("diagnostic", False))), "Rendered reader predicate failed; business page does not expose raw ID"
            if script == "return location.hash==='#page=03'":
                assert state["page"] == "#page=03", "hydrated scene needs real same-page URL navigation"

        with patch.object(self.probe.time, "sleep", lambda _: None):
            result = self.probe.capability_refusal_recovery(
                UI(),
                read,
                js,
                wait,
                restart,
                {"source_id": "source-exact"},
                document,
                text,
            )
        return result, actions, restarts

    def test_full_dom_range_including_lf_not_rendered_selection_serialization(self):
        text = "Line one.\nLine two.\n"
        proof = {
            "region_count": 1,
            "focused": True,
            "node_type": 3,
            "child_nodes": 1,
            "range_count": 1,
            "start_same": True,
            "end_same": True,
            "start_offset": 0,
            "end_offset": len(text),
            "node_length": len(text),
            "source_text": text,
            "node_text": text,
            "range_text": text,
            "cloned_text": text,
            "rendered_selection": text[:-1],
        }
        self.probe.assert_full_text_selection(proof, text)
        # A missing final LF in the DOM range is still a real failure, not trimmed away.
        for field, value in [
            ("focused", False),
            ("region_count", 2),
            ("range_count", 2),
            ("start_same", False),
            ("end_same", False),
            ("start_offset", 1),
            ("end_offset", len(text) - 1),
            ("node_length", len(text) - 1),
            ("source_text", text[:-1]),
            ("node_text", text[:-1]),
            ("range_text", text[:-1]),
            ("cloned_text", text[:-1]),
        ]:
            with self.subTest(field=field), self.assertRaises(AssertionError):
                self.probe.assert_full_text_selection({**proof, field: value}, text)
        script = self.probe.full_text_selection_wait_script(text)
        self.assertIn("document.activeElement===region", script)
        self.assertIn("range?.startContainer===node", script)
        self.assertIn("range?.endContainer===node", script)
        self.assertIn("proof.end_offset===proof.node_length", script)
        self.assertIn("proof.range_text===", script)
        self.assertIn("proof.cloned_text===", script)
        self.assertNotIn(".trim(", script)
        self.assertNotIn("proof.rendered_selection===", script)
        self.assertNotIn(".focus(", script)
        self.assertNotIn("addRange(", script)
        self.assertNotIn("removeAllRanges(", script)
        astral = "Astral \U0001f30c\n"
        self.probe.assert_full_text_selection(
            {
                **proof,
                "source_text": astral,
                "node_text": astral,
                "range_text": astral,
                "cloned_text": astral,
                "node_length": len(astral.encode("utf-16-le")) // 2,
                "end_offset": len(astral.encode("utf-16-le")) // 2,
            },
            astral,
        )


class NativeDraftNavigationDialogTests(unittest.TestCase):
    """Actual grouped probe JS against the observed DOM shape; only transport is simulated."""

    DIALOG = '''<section role="alertdialog" class="aaos-dialog aaos-confirm-dialog">
      <h2>草稿尚未保存</h2><p>离开前请先保存或复制内容。</p>
      <div class="draft-origins"><p>阅读与编辑 · 有 2 份文档草稿</p></div>
      <div class="aaos-dialog-actions"><button>留在本页</button><button>仍然离开</button></div>
    </section>'''

    @staticmethod
    def workspace(page):
        return f'''<div class="app-shell" data-fusion-workspace="true" data-cabin-page="{page}">
        <nav class="fusion-rail" aria-label="工作区入口"><button data-page-id="02">资料库</button>
        <button aria-label="全部页面，打开产品导航">全部页面</button></nav>
        <main aria-label="当前空间内容"><div data-current-page-id="{page}"><h1>当前空间</h1></div>
        <section class="dock-workspace" aria-label="自由布局工作区"></section></main></div>'''

    def exercise(self, dialog, allow, *, late=False, expect_success=False):
        probe = load_probe()
        page = "19"
        markup = self.workspace(page)
        pending = False
        actions = []
        evidence = []
        def js(script):
            return evaluate(script.replace("location.hash", json.dumps("#page="+page)), markup)
        def wait(script, seconds=30):
            nonlocal markup, pending
            self.assertLessEqual(seconds,30)
            if not js(script) and pending:
                markup = '<div aria-hidden="true">'+self.workspace("19")+'</div>'+dialog
                pending = False
            if not js(script): raise TimeoutError("target route remains blocked")
        ui = probe.GroupedUI(js, wait, lambda *_: "node", lambda *_: self.fail("unexpected low-level replay"), evidence, lambda:actions.append("native callback: no such alert"))
        def click(selector, using="xpath"):
            nonlocal page, markup, pending
            if using == "css selector":
                self.assertEqual(selector, '[data-fusion-workspace] nav.fusion-rail[aria-label="工作区入口"] button[data-page-id="02"]')
                actions.append("target navigation")
                if late: pending = True
                else: markup='<div aria-hidden="true">'+self.workspace("19")+'</div>'+dialog
            else:
                count = evaluate('return document.evaluate('+json.dumps(selector)+',document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null).snapshotLength;',markup)
                self.assertEqual(count,1)
                label = evaluate('return document.evaluate('+json.dumps(selector)+',document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue.textContent.trim()',markup)
                self.assertEqual(label,"仍然离开")
                actions.append("scoped trusted click")
                page="02";markup=self.workspace(page)
        ui.click_selector = click
        ui.click_revealed_selector = lambda selector:click(selector,"xpath")
        if expect_success:
            ui.page("02",confirm_navigation=allow)
            self.assertEqual(page,"02")
            self.assertEqual(actions,["target navigation","native callback: no such alert","scoped trusted click"])
            self.assertEqual(sum(row["action"]=="trusted_dom_navigation_confirm" for row in evidence),1)
        else:
            with self.assertRaises(TimeoutError):ui.page("02",confirm_navigation=allow)
            self.assertEqual(page,"19")
            self.assertNotIn("scoped trusted click",actions)
            self.assertEqual(actions.count("target navigation"),1)
            self.assertEqual(actions.count("native callback: no such alert"),int(allow))

    def test_exact_dom_draft_guard_with_explicit_navigation_confirmation(self):
        self.exercise(self.DIALOG, True, expect_success=True)
        self.exercise(self.DIALOG, True, late=True, expect_success=True)

    def test_dom_draft_guard_not_confirmed_without_explicit_opt_in(self):
        self.exercise(self.DIALOG,False)

    def test_foreign_ambiguous_hidden_or_disabled_dialog_never_accepted(self):
        for dialog in [
            self.DIALOG.replace("草稿尚未保存","其他操作"),
            self.DIALOG.replace("仍然离开","仍然删除"),
            self.DIALOG+self.DIALOG,
            self.DIALOG+'<section role="dialog">另一弹窗</section>',
            self.DIALOG.replace('<button>仍然离开','<button disabled>仍然离开'),
            self.DIALOG.replace('<button>留在本页','<button hidden>留在本页'),
        ]:
            with self.subTest(dialog=dialog):self.exercise(dialog,True)
