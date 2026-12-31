"""SIMULATED DOM; actual probe JS, no Host, model or business storage."""
import ast
import importlib.util
import json
import os
import re
from unittest.mock import Mock
from pathlib import Path
from types import SimpleNamespace

import pytest

from tests.dom_harness import evaluate

ROOT = Path(os.environ.get("AAOS_PROBE_TEST_ROOT", str(Path(__file__).resolve().parents[1])))
SOURCE = ROOT / "scripts/probes/aaos01_grouped_owner_loop.py"
SPEC = importlib.util.spec_from_file_location("native_navigation_entry_probe", SOURCE)
assert SPEC and SPEC.loader
probe = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(probe)

MENU = '''<nav class="stitch-workspace-menu" aria-label="应用菜单"><div class="stitch-menus">
<details><summary>文件</summary><div><button data-page-id="02">知识库</button><button data-page-id="03">阅读</button></div></details>
<details><summary>知识</summary><div><button data-page-id="03">阅读</button></div></details>
<button aria-label="全部页面，打开产品导航">全部页面</button></div></nav>
<nav class="stitch-workspace-dock" aria-label="工作空间快捷导航"><button data-page-id="01">工作台</button></nav>'''
IDENTITY = '<div class="stitch-page-identity" data-current-page-id="01"><h1>工作台</h1></div>'
GUIDE = '''<section role="dialog" class="first-use-guide"><h2>首次使用引导</h2>
<button aria-label="暂时跳过，暂停并关闭首次使用引导">暂时跳过</button>
<label><input type="checkbox">我已核对这一步（手动记录）</label></section>'''


def shell(content=MENU, *, hidden=False):
    if content == MENU:
        menu, dock = content.split('<nav class="stitch-workspace-dock"', 1)
        inner = menu + '<section class="console-window"><div class="app-shell" data-stitch-workspace>' + IDENTITY + '<section class="dock-workspace" aria-label="自由布局工作区"></section></div></section>' + '<nav class="stitch-workspace-dock"' + dock
    else:
        inner = '<div class="app-shell" data-stitch-workspace>' + IDENTITY + content + '</div>'
    # Actual App: menu, ConsoleWindow and Dock are siblings; Radix hides their root.
    return '<div id="root"' + (' aria-hidden="true"' if hidden else '') + '>' + inner + '</div>'


class ObservedUI:
    def __init__(self, markup):
        self.markup = markup
        self.clicks = []

    def js(self, script):
        return evaluate(script, self.markup)

    def wait(self, script, seconds=30):
        assert self.js(script), script

    def click_selector(self, selector):
        count = evaluate('return document.evaluate(' + json.dumps(selector) + ',document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null).snapshotLength;', self.markup)
        assert count == 1
        self.clicks.append(selector)
        self.markup = self.markup.replace(GUIDE, '').replace(' aria-hidden="true"', '')


def test_first_guide_is_paused_by_one_real_ui_action_without_completion():
    ui, evidence = ObservedUI(shell(hidden=True) + GUIDE), []
    probe.prepare_rendered_navigation(ui, evidence)
    assert len(ui.clicks) == 1 and "暂时跳过" in ui.clicks[0]
    assert evidence[0] == {"action":"first_use_guide_pause", "decision":"PAUSED_BY_RENDERED_UI", "business_completion":False, "guide_steps_marked_complete":False}
    assert evidence[-1]["mode"] == "menu" and evidence[-1]["page"] == "01"
    assert 'localStorage.setItem' not in SOURCE.read_text()
    assert re.search(r'location\.hash\s*=(?!=)', SOURCE.read_text()) is None


def test_startup_uses_the_real_menu_console_dock_sibling_topology():
    markup = shell()
    assert evaluate("return document.querySelector('.app-shell').querySelectorAll('nav').length;", markup) == 0
    assert evaluate("return document.querySelectorAll('#root > nav').length;", markup) == 2
    ui, evidence = ObservedUI(markup + GUIDE), []
    probe.prepare_rendered_navigation(ui, evidence)
    assert len(ui.clicks) == 1 and evidence[-1]['mode'] == 'menu'


def test_returning_user_needs_no_guide_action_but_navigation_is_still_required():
    ui, evidence = ObservedUI(shell()), []
    probe.prepare_rendered_navigation(ui, evidence)
    assert ui.clicks == [] and evidence[0]["decision"] == "NOT_PRESENT"
    with pytest.raises(AssertionError):
        probe.prepare_rendered_navigation(ObservedUI(shell('')), [])


@pytest.mark.parametrize('between_wait_and_observation', [False, True])
def test_guide_appearing_after_shell_mount_is_still_paused(between_wait_and_observation):
    """SIMULATED hydration race; actual observation JS and trusted-action path."""
    class DelayedGuideUI(ObservedUI):
        def __init__(self):
            super().__init__(shell(hidden=not between_wait_and_observation))
            self.hydrated = False
            self.pending_samples = 0

        def wait(self, script, seconds=30):
            if 'const observed=' in script and not self.hydrated:
                # The first branch is the actual ngroup2 ordering: no guide at
                # shell mount, then it opens while visible navigation is pending.
                assert self.js(script) is between_wait_and_observation
                self.pending_samples += 1
                self.markup = shell(hidden=True) + GUIDE
                self.hydrated = True
            super().wait(script, seconds)

    ui, evidence = DelayedGuideUI(), []
    probe.prepare_rendered_navigation(ui, evidence)
    assert ui.pending_samples == 1 and len(ui.clicks) == 1
    assert evidence[0]['decision'] == 'PAUSED_BY_RENDERED_UI'
    assert evidence[0]['guide_steps_marked_complete'] is False
    assert evidence[-1]['mode'] == 'menu' and evidence[-1]['page'] == '01'
    assert GUIDE not in ui.markup


def test_fresh_home_profile_requires_its_actual_guide_even_when_navigation_is_visible():
    class FreshProfileUI(ObservedUI):
        def wait(self, script, seconds=30):
            if 'const observed=' in script and not self.clicks:
                assert not self.js(script), 'Fresh home must not accept a pre-guide navigation frame'
                self.markup = shell(hidden=True) + GUIDE
            super().wait(script, seconds)

    ui, evidence = FreshProfileUI(shell()), []
    probe.prepare_rendered_navigation(ui, evidence, fresh_profile=True)
    assert len(ui.clicks) == 1 and evidence[0]['decision'] == 'PAUSED_BY_RENDERED_UI'


def test_fresh_nonhome_profile_may_be_ready_without_a_guide():
    ui, evidence = ObservedUI(shell().replace('data-current-page-id="01"', 'data-current-page-id="03"')), []
    probe.prepare_rendered_navigation(ui, evidence, fresh_profile=True)
    assert ui.clicks == [] and evidence[0]['decision'] == 'NOT_PRESENT'
    assert evidence[-1]['page'] == '03'


def test_shell_and_navigation_waits_share_one_thirty_second_deadline(monkeypatch):
    clock = iter([10.0, 10.5, 11.0, 11.5])
    monkeypatch.setattr(probe.time, 'monotonic', lambda: next(clock))
    class BudgetUI(ObservedUI):
        def __init__(self):
            super().__init__(shell())
            self.budgets = []
        def wait(self, script, seconds=30):
            self.budgets.append(seconds)
            super().wait(script, seconds)
    ui = BudgetUI()
    probe.prepare_rendered_navigation(ui, [])
    assert ui.budgets == [29.5, 28.5]


@pytest.mark.parametrize('markup', [
    shell().replace('<section class="dock-workspace" aria-label="自由布局工作区"></section>', ''),
    shell() + '<section role="dialog"><h2>未知阻挡对话</h2></section>',
])
def test_current_navigation_requires_hydrated_business_surface_and_no_blocking_dialog(markup):
    ui = ObservedUI(markup)
    with pytest.raises(AssertionError):
        probe.prepare_rendered_navigation(ui, [])
    assert ui.clicks == []


def test_navigation_is_rechecked_if_guide_opens_after_prior_ready_observation():
    ui, evidence = ObservedUI(shell()), []
    probe.prepare_rendered_navigation(ui, evidence)
    assert evidence[0]['decision'] == 'NOT_PRESENT'
    ui.markup = shell(hidden=True) + GUIDE
    def js(script):
        return '#page=01' if script == 'return location.hash' else ui.js(script)
    grouped = probe.GroupedUI(js, ui.wait, Mock(), Mock(), evidence)
    grouped.click_selector = ui.click_selector
    grouped.page('01')
    assert len(ui.clicks) == 1 and evidence[-2]['decision'] == 'PAUSED_BY_RENDERED_UI'
    assert grouped.element.call_count == grouped.command.call_count == 0


@pytest.mark.parametrize('guide', [GUIDE + GUIDE, GUIDE.replace('>暂时跳过</button>', '>其他</button>'), GUIDE.replace('>首次使用引导</h2>', '>未知对话</h2>')])
def test_delayed_unrecognized_guide_is_rejected_without_any_click(guide):
    class DelayedUnknownGuideUI(ObservedUI):
        def wait(self, script, seconds=30):
            if 'const observed=' in script:
                self.markup = shell(hidden=True) + guide
            super().wait(script, seconds)

    ui = DelayedUnknownGuideUI(shell(hidden=True))
    with pytest.raises(AssertionError):
        probe.prepare_rendered_navigation(ui, [])
    assert ui.clicks == []


@pytest.mark.parametrize('guide', [GUIDE + GUIDE, GUIDE.replace('>暂时跳过</button>', '>其他</button>'), GUIDE.replace('>首次使用引导</h2>', '>未知对话</h2>')])
def test_ambiguous_or_unrecognized_pause_dialog_is_not_bypassed(guide):
    ui = ObservedUI(shell() + guide)
    with pytest.raises(AssertionError):
        probe.prepare_rendered_navigation(ui, [])
    assert ui.clicks == []


def test_duplicate_menu_pages_resolve_to_one_actual_group_without_hash_navigation():
    observed = evaluate(probe.product_navigation_observation('03'), shell())
    assert observed['mode'] == 'menu' and observed['scope'].endswith('details:nth-of-type(1)')
    selector = observed['scope'] + ' button[data-page-id="03"]'
    assert evaluate('return document.querySelectorAll(' + json.dumps(selector) + ').length;', shell()) == 1
    assert evaluate(probe.product_navigation_observation('22'), shell())['scope'] is None


@pytest.mark.parametrize('condition,ready', [
    ('unrendered', False), ('hidden', False), ('animating', False),
    ('occluded', False), ('closed', False), ('unknown-modal', False), ('ready', True),
])
def test_menu_readiness_uses_actual_rendering_and_rejects_blockers(condition, ready):
    """SIMULATED rendering primitives; execute the production observation JS."""
    scope = 'nav.stitch-workspace-menu .stitch-menus > details:nth-of-type(1)'
    markup = shell().replace('<details>', '<details open>', 1)
    if condition == 'closed':
        markup = markup.replace('<details open>', '<details>', 1)
    if condition == 'hidden':
        markup = markup.replace('data-page-id="03">阅读', 'data-page-id="03" hidden>阅读', 1)
    if condition == 'unknown-modal':
        markup += '<section role="dialog"><h2>未知阻挡对话</h2></section>'
    prelude = "const condition=" + json.dumps(condition) + ";const scope=" + json.dumps(scope) + ";" + r"""
const target=document.querySelector(scope+' button[data-page-id="03"]');
const menu=document.querySelector(scope);
const computed=getComputedStyle;getComputedStyle=(node,pseudo)=>pseudo?{contentVisibility:'visible',opacity:'1'}:computed(node);
document.defaultView.HTMLElement.prototype.getBoundingClientRect=function(){return {x:10,y:10,width:100,height:30};};
document.defaultView.HTMLElement.prototype.checkVisibility=function(){return this.getClientRects().length>0;};
menu.getAnimations=()=>condition==='animating'?[{playState:'running'}]:[];
if(condition==='unrendered')target.getClientRects=()=>[];
document.elementFromPoint=()=>condition==='occluded'?document.body:target;
menu.querySelector('summary').focus();
"""
    # Keep the fixture's rendering handles separate from the observation's locals.
    observed = evaluate(prelude + 'return (()=>{' + probe.menu_navigation_observation(scope, '03') + '})();', markup)
    assert observed['ready'] is ready
    assert observed['summaryFocused'] is True and observed['index'] == 1
    if condition == 'unknown-modal':
        assert observed['blockers'][0]['text'] == '未知阻挡对话'


@pytest.mark.parametrize('exact_focus', [True, False])
def test_native_menu_wait_precedes_tabs_and_preserves_exact_focus_failure(exact_focus, monkeypatch):
    scope = 'nav.stitch-workspace-menu .stitch-menus > details:nth-of-type(1)'
    observed_script = probe.menu_navigation_observation(scope, '03')
    observed = {'ready': True, 'summaryFocused': True, 'index': 1, 'active': {'tag': 'SUMMARY', 'text': '文件'}}
    history, evidence, budgets = [], [], []
    navigation = {'mode': 'menu', 'scope': scope, 'opened': False, 'page': '01'}
    def js(script):
        if script == probe.product_navigation_observation('03'):
            return navigation
        if script == 'return location.hash':
            return '#page=01'
        if script == observed_script:
            return observed
        if 'document.activeElement===n && n.dataset.pageId===' in script:
            observed['active'] = {'tag': 'BUTTON' if exact_focus else 'SUMMARY', 'page': '03' if exact_focus else None, 'text': '阅读' if exact_focus else '学习'}
            return exact_focus
        raise AssertionError('Unexpected observation: ' + script)
    def wait(script, seconds=30):
        budgets.append(seconds)
        history.append('menu-ready' if script.endswith('})().ready;') else 'page-readback')
    def command(element, action, body):
        assert 'menu-ready' in history, 'Native keys must not race rendering'
        history.append(body['text'])
    ticks = iter([10.0, 10.5, 11.0])
    monkeypatch.setattr(probe.time, 'monotonic', lambda: next(ticks))
    ui = probe.GroupedUI(js, wait, Mock(), command, evidence)
    ui.find = lambda selector, using='xpath': selector
    ui.click_selector = lambda *args: history.append('summary-click')
    if exact_focus:
        ui.page('03')
        assert history == ['summary-click', 'menu-ready', '\ue004' * 2, '\ue007', 'page-readback']
        assert budgets == [29.5, 29.0]
    else:
        with pytest.raises(AssertionError, match='Native Tab did not focus the exact navigation target'):
            ui.page('03')
        assert history == ['summary-click', 'menu-ready', '\ue004' * 2]
        assert evidence[-1]['action'] == 'navigation_focus_failure'
        assert evidence[-1]['observed']['active']['text'] == '学习'


def test_unready_menu_records_actual_state_without_sending_native_keys():
    scope = 'nav.stitch-workspace-menu .stitch-menus > details:nth-of-type(1)'
    observed_script = probe.menu_navigation_observation(scope, '03')
    observed = {'ready': False, 'open': True, 'contentVisibility': 'hidden', 'active': {'tag': 'SUMMARY', 'text': '文件'}}
    evidence, command = [], Mock()
    def js(script):
        if script == probe.product_navigation_observation('03'):
            return {'mode': 'menu', 'scope': scope, 'opened': False, 'page': '01'}
        if script == 'return location.hash':
            return '#page=01'
        if script == observed_script:
            return observed
        raise AssertionError('Unexpected observation: ' + script)
    ui = probe.GroupedUI(js, Mock(side_effect=TimeoutError('Menu remains hidden')), Mock(), command, evidence)
    ui.find = lambda *args: 'unactivated'
    ui.click_selector = Mock()
    with pytest.raises(TimeoutError, match='Menu remains hidden'):
        ui.page('03')
    command.assert_not_called()
    assert evidence[-1] == {'action': 'navigation_menu_not_ready', 'page_id': '03', 'observed': observed}


@pytest.mark.parametrize('content,mode', [('<button aria-label="打开产品导航">全部页面</button>', 'drawer'), ('<nav class="navigation-sidebar"><button data-page-id="03">阅读</button></nav>', 'sidebar')])
def test_legacy_navigation_is_used_only_when_actually_present(content, mode):
    ui, evidence = ObservedUI(shell(content)), []
    probe.prepare_rendered_navigation(ui, evidence)
    assert evidence[-1]['mode'] == mode
    assert evaluate(probe.product_navigation_observation('03'), shell(content, hidden=True))['mode'] is None


def test_main_harness_prepares_navigation_instead_of_waiting_for_removed_exact_trigger():
    source = (ROOT / 'scripts/probes/aaos01_tauri_webdriver_loop.py').read_text()
    tree = ast.parse(source)
    main = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == 'main')
    launch = next(node for node in main.body if isinstance(node, ast.FunctionDef) and node.name == 'launch')
    assert any(isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == 'prepare_rendered_navigation' for node in ast.walk(launch))
    assert not any(isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'wait' and any(isinstance(arg, ast.Constant) and 'stitch-workspace-menu button[aria-label="打开产品导航"]' in str(arg.value) for arg in node.args) for node in ast.walk(launch))


def harness_helper(name):
    source = (ROOT / 'scripts/probes/aaos01_tauri_webdriver_loop.py').read_text()
    tree = ast.parse(source)
    nodes = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name]
    if name == "verify_installed_viewports":
        nodes += [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "verify_installed_brand"]
    # The exit helper reads a module-level floor, so the executed subset carries it.
    nodes += [node for node in tree.body if isinstance(node, ast.Assign)
              and any(getattr(target, 'id', None) == 'MIN_EXIT_OBSERVATION_SECONDS'
                      for target in node.targets)]
    namespace = {'json': json, 're': re}
    exec(compile(ast.Module(body=nodes, type_ignores=[]), '<navigation-helper>', 'exec'), namespace)
    return namespace[name]


def recovery_observation(replies, *, seq=2, pending=0, events=None):
    return {'seq': seq, 'pending': pending, 'events': events or [], 'replies': replies}


@pytest.mark.parametrize('recovery_status', [200, 409])
def test_guide_deferred_by_restore_confirmation_is_paused_only_after_valid_ack(recovery_status):
    """SIMULATED delayed guide; execute the actual journal fence and pause helper."""
    restore_dialog = '<section role="dialog"><button>保留恢复候选</button></section>'
    ui = ObservedUI('<div class="app-body" aria-busy="false">' + shell() + '</div>' + restore_dialog)
    evidence, events = [], []
    assert ui.clicks == []
    candidate = {'page_id': '01', 'drafts': {'research': 'SYNTHETIC retained original'}}
    before = dict(schema='archeaxis.ui-working-state/v1', workspace_id='synthetic-workspace',
                  restore_epoch='synthetic-epoch', state_revision=3,
                  recovery_requires_confirmation=True, recovery_candidates=candidate)
    acknowledged = {**before, 'state_revision': 4, 'state': candidate,
                    'recovery_requires_confirmation': False, 'recovery_candidates': None}
    reads = iter([before, acknowledged])

    def bridge(operation):
        assert operation == 'ui_state_read'
        value = next(reads)
        events.append('read-confirmed' if value is acknowledged else 'read-pending')
        return value

    def click(label):
        assert label == '保留恢复候选'
        events.append('preserve')
        # The real guide waits for the other dialog to close before auto-opening.
        ui.markup = ui.markup.replace(restore_dialog, GUIDE)

    def js(script):
        if script == 'return structuredClone(window.__aaosRecoveryObservation)':
            return recovery_observation([{'operation': 'ui_state_recover',
                     'value': {'status': recovery_status, 'body': acknowledged}}])

    def recovery_wait(script):
        if 'window.__aaosRecoveryObservation' not in script:
            ui.wait(script)

    def prepare():
        assert events == ['read-pending', 'preserve', 'read-confirmed']
        probe.prepare_rendered_navigation(ui, evidence)
        events.append('guide-paused')

    confirm = harness_helper('confirm_restored_working_state')
    if recovery_status != 200:
        with pytest.raises(AssertionError):
            confirm(bridge, click, recovery_wait, js, prepare_navigation=prepare)
        assert ui.clicks == [] and GUIDE in ui.markup
        return
    result = confirm(bridge, click, recovery_wait, js, prepare_navigation=prepare)
    assert result['decision'] == 'EXPLICIT_UI_PRESERVE'
    assert result['after']['state'] == candidate
    assert events[-1] == 'guide-paused'
    assert len(ui.clicks) == 1 and '暂时跳过' in ui.clicks[0]
    assert evidence[-2]['decision'] == 'PAUSED_BY_RENDERED_UI'
    assert evidence[-2]['guide_steps_marked_complete'] is False
    assert GUIDE not in ui.markup and evidence[-1]['mode'] == 'menu'


@pytest.mark.parametrize('recovery_status', [200, 409])
def test_actual_plain_launch_confirms_recovery_before_hydrated_guide_preparation(recovery_status):
    """SIMULATED native adapters; execute launch's actual orchestration and fences."""
    source = (ROOT / 'scripts/probes/aaos01_tauri_webdriver_loop.py').read_text()
    main = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef) and n.name == 'main')
    launch = next(n for n in main.body if isinstance(n, ast.FunctionDef) and n.name == 'launch')
    start = next(i for i, n in enumerate(launch.body) if isinstance(n, ast.Assign)
                 and any(isinstance(t, ast.Name) and t.id == 'launch_navigation' for t in n.targets))
    # Include every actual statement between navigation adapter construction and
    # the later branding check. An unconditional readiness wait ahead of the
    # recovery fence therefore fails against this unhydrated pending scene.
    end = next(i for i, n in enumerate(launch.body[start:], start)
               if isinstance(n, ast.Expr) and isinstance(n.value, ast.Call)
               and isinstance(n.value.func, ast.Name) and n.value.func.id == 'wait'
               and any(isinstance(a, ast.Constant) and 'const brand=' in str(a.value) for a in n.value.args))
    events, receipt = [], {}
    pending = '<section role="dialog"><button>保留恢复候选</button></section>'
    unhydrated = shell().replace('<section class="dock-workspace" aria-label="自由布局工作区"></section>', '')

    class LaunchUI(ObservedUI):
        def click_selector(self, selector):
            assert events == ['read-pending', 'preserve', 'read-confirmed']
            super().click_selector(selector)
            events.append('guide-paused')

    ui = LaunchUI('<div class="app-body" aria-busy="false">' + unhydrated + '</div>' + pending)
    candidate = {'page_id': '01', 'drafts': {'research': 'SYNTHETIC retained original'}}
    before = dict(schema='archeaxis.ui-working-state/v1', workspace_id='synthetic-workspace',
                  restore_epoch='synthetic-epoch', state_revision=3,
                  recovery_requires_confirmation=True, recovery_candidates=candidate)
    acknowledged = {**before, 'state_revision': 4, 'state': candidate,
                    'recovery_requires_confirmation': False, 'recovery_candidates': None}
    reads = iter([before, acknowledged])

    def bridge(operation):
        assert operation == 'ui_state_read'
        value = next(reads)
        events.append('read-confirmed' if value is acknowledged else 'read-pending')
        return value

    def click(label):
        assert label == '保留恢复候选' and events == ['read-pending']
        events.append('preserve')
        ui.markup = '<div class="app-body" aria-busy="false">' + shell(hidden=True) + '</div>' + GUIDE

    def js(script):
        if script == 'return structuredClone(window.__aaosRecoveryObservation)':
            return recovery_observation([{'operation': 'ui_state_recover', 'value': {'status': recovery_status, 'body': acknowledged}}])
        if 'window.__aaosRecovery' in script:
            return None  # Adapter for the real recovery-response observer only.
        return ui.js(script)

    def compatibility(js, wait, space):
        assert space == 'library' and events[-1] == 'guide-paused'
        events.append('compatibility-navigation')

    def recovery_wait(script):
        if 'window.__aaosRecoveryObservation' not in script:
            ui.wait(script)

    adapter = SimpleNamespace(GroupedUI=lambda *a: ui, prepare_rendered_navigation=probe.prepare_rendered_navigation)
    namespace = dict(REPO=ROOT, receipt=receipt, js=js, wait=recovery_wait, bridge=bridge,
                     ui_click=click, ui_element=Mock(), trusted_grouped_element_command=Mock(),
                     load=lambda name, path: adapter, request=Mock(), session='SIMULATED',
                     args=SimpleNamespace(**{key: False for key in ('grouped_common_owner_loop',
                          'installed_draft_conflict_loop', 'character_memory_loop',
                          'configuration_plan_loop', 'be10_handoff_reader_loop', 'v3_consumer_loop')}),
                     material_mode=False,
                     confirm_restored_working_state=harness_helper('confirm_restored_working_state'),
                     navigate_compatibility_space=compatibility)
    code = compile(ast.Module(body=launch.body[start:end], type_ignores=[]), '<actual-launch-navigation>', 'exec')
    if recovery_status != 200:
        with pytest.raises(AssertionError):
            exec(code, namespace)
        assert events == ['read-pending', 'preserve']
        assert ui.clicks == [] and receipt['navigation_entry'] == []
        assert 'launch_working_state_recovery' not in receipt
    else:
        exec(code, namespace)
        assert events == ['read-pending', 'preserve', 'read-confirmed', 'guide-paused', 'compatibility-navigation']
        assert receipt['launch_working_state_recovery'][0]['after']['state'] == candidate
        assert receipt['navigation_entry'][0]['decision'] == 'PAUSED_BY_RENDERED_UI'
        assert receipt['navigation_entry'][-1]['mode'] == 'menu'


def test_rendered_page_helper_uses_current_native_menu_navigation_and_rejects_missing_ui():
    navigate = harness_helper('navigate_rendered_product_page')
    actions = []
    class UI:
        def page(self, page, confirm_navigation=False):
            actions.append((page, confirm_navigation))
    ui = UI()
    accept = lambda: None
    navigate(ui, lambda source: evaluate(source, shell()), lambda source: None, '03', accept)
    assert actions == [('03', True)] and ui.accept_navigation_alert is accept
    with pytest.raises(AssertionError, match='No visible product navigation'):
        navigate(ui, lambda source: evaluate(source, shell('')), lambda source: None, '03', accept)


def test_rendered_page_helper_recognizes_fusion_rail_and_current_page():
    navigate = harness_helper('navigate_rendered_product_page')
    actions = []

    class UI:
        def page(self, page, confirm_navigation=False):
            actions.append((page, confirm_navigation))

    ui = UI()
    accept = lambda: None
    markup = '''<div class="app-shell fusion-workspace" data-fusion-workspace="true" data-cabin-page="05">
      <nav class="fusion-rail" aria-label="工作区入口"><button data-page-id="05">研究</button></nav>
      <main><div class="sr-only" data-current-page-id="05">研究</div></main>
    </div>'''
    observe = lambda source: evaluate(source, markup)
    navigate(ui, observe, lambda _: None, '05', accept)
    assert actions == []
    navigate(ui, observe, lambda _: None, '07', accept)
    assert actions == [('07', True)] and ui.accept_navigation_alert is accept


@pytest.mark.parametrize('race', ['old_read_new_ack', 'commit_before_ack'])
def test_recovery_sampling_retries_only_reads_across_ack_races(race):
    """Actual helper; deterministic synthetic commit/ACK interleavings, no Host."""
    before, recovered, saved = recovery_fixture()
    recover_reply = {'operation': 'ui_state_recover', 'value': {'status': 200, 'body': recovered}}
    write_reply = {'operation': 'ui_state_write', 'value': {'status': 200, 'body': saved}}
    old = recovery_observation([recover_reply])
    pending = recovery_observation([recover_reply], seq=3, pending=1)
    complete = recovery_observation([recover_reply, write_reply], seq=4)
    snapshots = iter([old, complete, complete, complete] if race == 'old_read_new_ack'
                     else [pending, complete, complete])
    reads = iter([before, recovered, saved] if race == 'old_read_new_ack' else [before, saved])
    operations, clicks, waits = [], [], []
    def bridge(op):
        operations.append(op)
        return next(reads)
    def js(script):
        if script == 'return structuredClone(window.__aaosRecoveryObservation)':
            return next(snapshots)
    result = harness_helper('confirm_restored_working_state')(bridge, clicks.append, waits.append, js)
    assert clicks == ['保留恢复候选']
    assert set(operations) == {'ui_state_read'}
    assert len(operations) == (3 if race == 'old_read_new_ack' else 2)
    assert result['after'] == saved
    assert result['acknowledged'] == recovered
    if race == 'old_read_new_ack':
        assert result['stable_read_samples'][0]['left_seq'] != result['stable_read_samples'][0]['right_seq']


def recovery_fixture():
    state = {'page_id': '01', 'drafts': {'synthetic-doc': {'base_version': 2,
             'editor_json': {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [
                 {'type': 'text', 'text': 'SYNTHETIC_BODY_MUST_NOT_ENTER_ERROR'}]}]}}},
             'pending_machine': {}, 'opened_documents': ['synthetic-doc'], 'active_document': 'synthetic-doc'}
    before = dict(schema='archeaxis.ui-working-state/v1', workspace_id='synthetic-workspace',
                  restore_epoch='synthetic-epoch', state_revision=3, state={},
                  recovery_requires_confirmation=True, recovery_candidates=state)
    recovered = {**before, 'state_revision': 4, 'state': state,
                 'recovery_requires_confirmation': False, 'recovery_candidates': None}
    saved = {**recovered, 'state_revision': 5, 'state': {**state, 'page_id': '03'}}
    return before, recovered, saved


def test_actual_recovery_observer_tracks_dispatch_and_clones_only_identity_basis():
    """Execute real observer JS with an unresolved synthetic native Promise."""
    tree = ast.parse((ROOT / 'scripts/probes/aaos01_tauri_webdriver_loop.py').read_text())
    confirm = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'confirm_restored_working_state')
    install = next(n.args[0].value for n in ast.walk(confirm) if isinstance(n, ast.Call)
                   and isinstance(n.func, ast.Name) and n.func.id == 'js' and n.args
                   and isinstance(n.args[0], ast.Constant) and 'const observed=async function' in str(n.args[0].value))
    result = evaluate("const window={__TAURI__:{core:{invoke:()=>new Promise(()=>{})}}};" + install + """
const body={workspace_id:'synthetic-workspace',restore_epoch:'synthetic-epoch',state_revision:3,
 state:{drafts:{private:'SYNTHETIC_NOT_FOR_OBSERVER'}}};
window.__TAURI__.core.invoke('core_command',{request:{operation:'ui_state_write',payload:{body}}});
body.workspace_id='changed-after-dispatch';body.state_revision=99;
return window.__aaosRecoveryObservation;
""", '')
    assert result['pending'] == 1 and result['replies'] == []
    assert result['events'] == [{'id': 1, 'phase': 'dispatch', 'operation': 'ui_state_write',
                                'basis': {'workspace_id': 'synthetic-workspace', 'restore_epoch': 'synthetic-epoch', 'state_revision': 3}}]
    assert 'SYNTHETIC_NOT_FOR_OBSERVER' not in json.dumps(result)


@pytest.mark.parametrize('fault', ['read_content', 'ack_content', 'epoch', 'revision', 'non2xx', 'unknown', 'never_settled'])
def test_recovery_sampling_preserves_strict_fences_and_redacts_failure(fault):
    before, recovered, saved = recovery_fixture()
    saved = json.loads(json.dumps(saved))
    after = json.loads(json.dumps(saved))
    status, events = 200, []
    if fault == 'read_content':
        after['state']['drafts'] = {}
    elif fault == 'ack_content':
        saved['state']['drafts'] = {}
        after = saved
    elif fault == 'epoch':
        saved['restore_epoch'] = 'wrong-epoch'
    elif fault == 'revision':
        saved['state_revision'] += 1
    elif fault == 'non2xx':
        status = 409
    elif fault == 'unknown':
        events = [{'phase': 'unknown', 'operation': 'ui_state_write', 'error_kind': 'INVOKE_REJECTED'}]
    observation = recovery_observation([
        {'operation': 'ui_state_recover', 'value': {'status': 200, 'body': recovered}},
        {'operation': 'ui_state_write', 'value': {'status': status, 'body': saved}}],
        seq=4, pending=1 if fault == 'never_settled' else 0, events=events)
    operations, clicks = [], []
    def bridge(op):
        operations.append(op)
        return before if len(operations) == 1 else after
    def js(script):
        if script == 'return structuredClone(window.__aaosRecoveryObservation)':
            return observation
    with pytest.raises(AssertionError) as raised:
        harness_helper('confirm_restored_working_state')(bridge, clicks.append, lambda script: None, js)
    diagnostic = str(raised.value)
    assert 'FAILED_NO_REPLAY' in diagnostic
    assert 'SYNTHETIC_BODY_MUST_NOT_ENTER_ERROR' not in diagnostic
    assert clicks == ['保留恢复候选']
    assert set(operations) == {'ui_state_read'}
    if fault in {'read_content', 'ack_content'}:
        assert '/drafts' in diagnostic


def test_library_object_navigation_recognizes_exact_current_all_pages_label():
    open_scope = harness_helper('library_object_navigation_scope')
    markup, actions = [shell()], []
    def wait(source):
        assert evaluate(source, markup[0])
    def click(label):
        actions.append(label)
        markup[0] += '<section role="dialog" class="ui-navigation-drawer"><ul aria-label="资料库对象导航">' + '<li><button>对象</button></li>' * 4 + '</ul></section>'
    scope = open_scope(lambda source: evaluate(source, markup[0]), wait, click)
    assert actions == ['全部页面']
    assert scope.endswith("//ul[@aria-label='资料库对象导航']")


def status_mast(*, opened=False):
    return ('<div class="app-shell" data-fusion-workspace><nav class="fusion-rail" aria-label="工作区入口">'
            '<details class="orbit-utilities" data-workspace-status-center' + (' open' if opened else '') + '>'
            '<summary aria-keyshortcuts="Control+Alt+J">本机空间</summary><div>'
            '<section class="workspace-activity-summary" aria-label="资料处理状态"><p role="status">就绪</p></section>'
            '<button aria-label="全部页面，打开产品导航">全部页面</button></div></details></nav></div>')


def evaluate_mast(script, markup, *, summary_x=20, button_x=160, occluded=False):
    """SIMULATED viewport geometry; execute the real probe observer."""
    settings = json.dumps({"summary": summary_x, "button": button_x, "occluded": occluded})
    prefix = "const fixture=" + settings + r""";
const v=document.defaultView;
Object.defineProperty(v,'innerWidth',{value:1280});
Object.defineProperty(v,'innerHeight',{value:800});
const summary=document.querySelector('summary[aria-keyshortcuts="Control+Alt+J"]');
const button=document.querySelector('button[aria-label="全部页面，打开产品导航"]');
v.HTMLElement.prototype.getBoundingClientRect=function(){
 const left=this===summary?fixture.summary:this===button?fixture.button:0;
 return {left,top:10,width:100,height:30};
};
document.elementFromPoint=(x,y)=>fixture.occluded?document.body:
 x>=fixture.summary&&x<fixture.summary+100?summary:
 x>=fixture.button&&x<fixture.button+100?button:document.body;
"""
    return evaluate("{" + prefix + "}" + script, markup)


@pytest.mark.parametrize("opened", [False, True])
def test_library_object_navigation_opens_the_mast_once_before_the_exact_drawer_trigger(opened):
    open_scope = harness_helper('library_object_navigation_scope')
    markup = status_mast(opened=opened) + '<button hidden>全部页面</button>'
    clicks = []

    def click(selector):
        nonlocal markup
        assert evaluate("const n=document.evaluate(" + json.dumps(selector) +
                        ",document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null);"
                        "return n.snapshotLength===1 && !!n.snapshotItem(0).getClientRects().length;", markup)
        clicks.append(selector)
        if '/summary[' in selector:
            assert not opened
            markup = status_mast(opened=True)
        else:
            assert "[@open]//button[@aria-label='全部页面，打开产品导航']" in selector
            markup += ('<section role="dialog" class="ui-navigation-drawer"><ul aria-label="资料库对象导航">' +
                       '<li><button>对象</button></li>' * 4 + '</ul></section>')

    def wait(script):
        assert evaluate_mast(script, markup)

    scope = open_scope(lambda script: evaluate_mast(script, markup), wait, pytest.fail, click_xpath=click)
    assert len(clicks) == (1 if opened else 2)
    assert scope.endswith("//ul[@aria-label='资料库对象导航']")


def test_library_object_navigation_never_replays_a_refused_mast_click():
    open_scope = harness_helper('library_object_navigation_scope')
    clicks = []

    def denied(selector):
        clicks.append(selector)
        raise RuntimeError("element not interactable")

    with pytest.raises(RuntimeError, match="element not interactable"):
        open_scope(lambda script: evaluate_mast(script, status_mast()), lambda script: None, pytest.fail,
                   click_xpath=denied)
    assert len(clicks) == 1 and '/summary[' in clicks[0]


@pytest.mark.parametrize("opened,fixture", [
    (False, {"summary_x": 1300}),
    (False, {"occluded": True}),
    (True, {"button_x": 1300}),
    (True, {"occluded": True}),
])
def test_library_object_navigation_rejects_unreachable_control_before_input(opened, fixture):
    open_scope = harness_helper('library_object_navigation_scope')
    clicks = []
    observe = lambda script: evaluate_mast(script, status_mast(opened=opened), **fixture)
    with pytest.raises(AssertionError, match="not hit-reachable"):
        open_scope(observe, lambda script: None, pytest.fail, click_xpath=clicks.append)
    assert clicks == []


def direct_sidebar(*, hidden=False, disabled=False, duplicate_button=False, duplicate_rail=False):
    """Current 1280/1920 sidebar: navigation is direct; status lives in the header."""
    button = ('<button aria-label="全部页面，打开产品导航"' +
              (' hidden' if hidden else '') + (' disabled' if disabled else '') + '>全部页面</button>')
    rail = ('<nav class="fusion-rail knowledge-vertical-rail" aria-label="工作区入口">'
            '<div class="knowledge-rail-utilities">' + button + (button if duplicate_button else '') +
            '</div></nav>')
    return ('<div class="app-shell fusion-workspace" data-fusion-workspace data-knowledge-sidebar="true">'
            '<aside class="fusion-knowledge-sidebar">' + rail + (rail if duplicate_rail else '') + '</aside>'
            '<header class="fusion-header"><details class="orbit-utilities" data-workspace-status-center>'
            '<summary aria-keyshortcuts="Control+Alt+J">本机空间</summary></details></header></div>')


def test_library_object_navigation_uses_direct_sidebar_control_without_mast():
    open_scope = harness_helper('library_object_navigation_scope')
    markup = direct_sidebar()
    clicks = []

    def click(selector):
        nonlocal markup
        assert evaluate("const n=document.evaluate(" + json.dumps(selector) +
                        ",document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null);"
                        "return n.snapshotLength===1 && !!n.snapshotItem(0).getClientRects().length;", markup)
        clicks.append(selector)
        assert "not(ancestor::details)" in selector and "/summary" not in selector
        markup += ('<section role="dialog" class="ui-navigation-drawer"><ul aria-label="资料库对象导航">' +
                   '<li><button>对象</button></li>' * 4 + '</ul></section>')

    def wait(script):
        assert evaluate_mast(script, markup)

    scope = open_scope(lambda script: evaluate_mast(script, markup), wait, pytest.fail, click_xpath=click)
    assert len(clicks) == 1
    assert scope.endswith("//ul[@aria-label='资料库对象导航']")


@pytest.mark.parametrize("flags,geometry,reason", [
    ({"hidden": True}, {}, "no visible"),
    ({"disabled": True}, {}, "no visible"),
    ({"duplicate_button": True}, {}, "no visible"),
    ({"duplicate_rail": True}, {}, "no visible"),
    ({}, {"button_x": 1300}, "not hit-reachable"),
    ({}, {"occluded": True}, "not hit-reachable"),
])
def test_library_object_navigation_direct_sidebar_rejects_invalid_target(flags, geometry, reason):
    open_scope = harness_helper('library_object_navigation_scope')
    clicks = []
    markup = direct_sidebar(**flags)
    with pytest.raises(AssertionError, match=reason):
        open_scope(lambda script: evaluate_mast(script, markup, **geometry),
                   lambda script: None, pytest.fail, click_xpath=clicks.append)
    assert clicks == []


@pytest.mark.parametrize("width,height,work_width,work_height,expected", [
    (1280, 800, 1920, 1032, "PASS"),
    (1600, 900, 1920, 1032, "PASS"),
    (960, 624, 1024, 720, "ENVIRONMENT_VIEWPORT_UNAVAILABLE"),
    (1280, 624, 1600, 720, "ENVIRONMENT_VIEWPORT_UNAVAILABLE"),
    (960, 624, 1920, 1032, "NATIVE_VIEWPORT_MISMATCH"),
    (1280, 799, 1344, 896, "NATIVE_VIEWPORT_MISMATCH"),
    (960, 624, 0, 0, "VIEWPORT_UNAVAILABLE_UNCLASSIFIED"),
    (0, 800, 1920, 1032, "INVALID_MEASUREMENT"),
])
def test_installed_default_viewport_uses_actual_measurement_without_input(
        width, height, work_width, work_height, expected):
    verify = harness_helper('verify_default_native_viewport')
    attempt, observations = {}, []
    def observe(script):
        # Execute the actual read-only observer with mocked DOM screen values,
        # never substitute these for the native qualification receipt.
        prefix = "const v=document.defaultView;"
        # The observer declares v itself, so put the mock in its own block.
        prefix = "{"+prefix+f"Object.defineProperty(v,'innerWidth',{{value:{width}}});" \
            + f"Object.defineProperty(v,'innerHeight',{{value:{height}}});" \
            + f"Object.defineProperty(v.screen,'availWidth',{{value:{work_width}}});" \
            + f"Object.defineProperty(v.screen,'availHeight',{{value:{work_height}}});}}"
        result = evaluate(prefix + script, "")
        observations.append(result)
        return result
    if expected == "PASS":
        verify(observe, attempt, (1280, 800))
    else:
        with pytest.raises(RuntimeError, match="viewport"):
            verify(observe, attempt, (1280, 800))
    assert len(observations) == 1
    evidence = attempt["default_viewport"]
    assert evidence["status"] == expected
    assert evidence["scope"] == "NATIVE_DEFAULT_VIEWPORT_PRECONDITION_ONLY"
    assert evidence["measurement"]["logical_client"] == {"width": width, "height": height}
    assert evidence["required_startup_work_area"] == {"width":1344,"height":896}
    assert evidence["measurement"]["available_screen_css"] == {"width": work_width, "height": work_height}


@pytest.mark.parametrize("phase,change", [
    (None, {}), (0, {"maximized": True}), (1, {"full": False}),
    (1, {"client": [1280, 800]}), (1, {"physical": [1280, 800]}),
    (1, {"dpr": 1.25}), (1, {"page": "04"}), (2, {"position": [0, 0]}),
])
def test_installed_viewports_require_actual_fullscreen_and_reversible_geometry(phase, change):
    verify = harness_helper("verify_installed_viewports")
    policy = SimpleNamespace(DEFAULT_VIEWPORT=(1280, 800), FULLSCREEN_VIEWPORT=(1920, 1080))
    normal = dict(full=False, maximized=False, minimized=False, visible=True, page="01",
                  dpr=1, scale=1, position=[120, 80], physical=[1280, 800],
                  client=[1280, 800], screen=[1920, 1080])
    windows = [normal.copy(), dict(normal, full=True, position=[0, 0],
                                  physical=[1920, 1080], client=[1920, 1080]), normal.copy()]
    if phase is not None:
        windows[phase].update(change)
    clicks, shots, attempt = [], [], {}

    def observe(script):
        assert "w.isFullscreen()" in script and "w.innerSize()" in script
        assert "setFullscreen" not in script
        return windows.pop(0)

    # This test isolates window geometry. Logo evidence is tested independently.
    brand = Mock(return_value=[{"proof": True}])
    verify.__globals__["verify_installed_brand"] = brand
    args = (observe, Mock(), clicks.append, shots.append, attempt, policy)
    if phase is not None:
        with pytest.raises(RuntimeError):
            verify(*args)
        assert attempt["installed_viewports"]["status"] == "INCOMPLETE"
        return
    verify(*args)
    assert attempt["installed_viewports"]["status"] == "PASS"
    assert clicks == ["//button[@aria-label='进入全屏']", "//button[@aria-label='退出全屏']"]
    assert [c.args[-2] for c in brand.call_args_list] == ["default", "fullscreen"]
    assert [row.get("brand") for row in attempt["installed_viewports"]["observations"]] == [
        brand.return_value, brand.return_value, None]


@pytest.mark.parametrize("change", [
    {}, {"theme": "white"}, {"collapsed": True}, {"natural": [639, 545]}, {"fit": "cover"},
    {"visible": False}, {"decoded": False}, {"asset": "AAOS-glass.png"}, {"client": [800, 600]},
    {"page": "02"}, {"button": "展开主侧栏"}, {"size": [0, 0]},
    {"paint": ["brightness(0.5)", "1", "normal"]}, {"paint": ["none", "0.6", "normal"]},
    {"paint": ["none", "1", "multiply"]}, {"paint": None}, {"transparent": False}, {"transparent": None},
])
def test_installed_brand_requires_two_assets_and_fresh_windows_black_default(change):
    verify = harness_helper("verify_installed_brand")
    window = {"client": [1280, 800], "page": "01"}
    clicks, shots, states = [], [], []
    for theme, compact in [("black", False), ("black", True), ("white", True),
                           ("white", False), ("black", False)]:
        states.append(dict(window, theme=theme, collapsed=compact, fit="contain", visible=True, decoded=True,
                           paint=["none", "1", "normal"], transparent=True,
                           size=[44, 44] if compact else [160, 56], natural=[639, 545] if compact else [1772, 557],
                           asset=("AAOS-Icon" if compact else "AAOS-Lockup") + "-Um9_P.png",
                           button="展开主侧栏" if compact else "折叠主侧栏"))
    states[0].update(change)

    def observe(script):
        assert "elementFromPoint" in script and "naturalWidth" in script and "getBoundingClientRect" in script
        assert ".click()" not in script and "setAttribute" not in script
        return states.pop(0)

    args = (observe, Mock(), clicks.append, shots.append, "default", window)
    if change:
        with pytest.raises(RuntimeError):
            verify(*args)
        assert not clicks and not shots
        return
    rows = verify(*args)
    assert len(rows) == 5 and rows[0] == rows[-1]
    assert clicks == [f"//button[@aria-label='{label}']" for label in
                      ["折叠主侧栏", "切换到纯白主题", "展开主侧栏", "切换到暗黑主题"]]
    assert shots[0] == "installed-default-1280x800.png" and len(set(shots)) == len(shots) == 4


def test_activity_shortcut_checks_the_unique_visible_center_and_real_embedded_owner():
    observe = harness_helper('activity_center_state')
    assert evaluate(observe(False), status_mast())
    assert not evaluate(observe(True), status_mast())
    assert evaluate(observe(True), status_mast(opened=True))
    assert not evaluate(observe(True), status_mast(opened=True).replace("资料处理状态", "副本"))
    assert not evaluate(observe(False), status_mast() * 2)


def test_unconfigured_check_waits_for_current_dimension_and_enabled_action():
    observe = harness_helper('unconfigured_check_report')
    body = ('<section aria-label="内容核验"><section aria-label="专业依据"><button>明确执行核验</button></section>'
            '<p role="status">执行回执未确认，请先读回版本记录。正文仍可保存。</p></section>')
    assert evaluate(observe("专业依据"), body)
    assert not evaluate(observe("识别忠实度"), body)
    assert not evaluate(observe("专业依据"), body.replace("<button>", "<button disabled>"))


def binding_fixture():
    build = dict(status='PASS', source_consistent=True, source_commit='a'*40, source_tree='b'*40,
                 source_patch_sha256='f'*64, source_patch_sha256_after='f'*64,
                 host_sha256='1'*64, core_sha256='2'*64, backend_manifest_sha256='3'*64)
    env = dict(ARCHEAXIS_SOURCE_COMMIT='c'*40, ARCHEAXIS_SOURCE_TREE='d'*40, ARCHEAXIS_SOURCE_PATCH_SHA256='f'*64)
    return build, env, {'sha256':'1'*64}, {'sha256':'2'*64}, {'sha256':'3'*64}


def test_compiled_binding_keeps_both_source_identities_and_accepts_exact_probe_only_commit_delta():
    qualify = harness_helper('qualify_candidate_build')
    paths = ['scripts/probes/aaos01_grouped_owner_loop.py', 'scripts/probes/aaos01_tauri_webdriver_loop.py',
             'tests/test_native_navigation_entry.py', 'tests/test_grouped_native_owner_probe.py']
    result = qualify(*binding_fixture(), paths)
    assert result['status'] == 'PASS'
    assert result['build_source']['commit'] == 'a'*40 and result['probe_source']['commit'] == 'c'*40
    assert result['build_source']['patch_sha256'] == result['probe_source']['patch_sha256'] == 'f'*64
    assert result['committed_changed_paths'] == result['allowed_probe_paths'] == sorted(paths)
    assert result['runtime_manifest']['sha256'] == '3'*64


@pytest.mark.parametrize('path', ['frontend/src/app/App.tsx', 'src-tauri/src/main.rs', 'services/python-workers/worker.py', 'docs/current/progress.md', 'tests/unrelated.py'])
def test_compiled_binding_refuses_any_other_committed_path(path):
    with pytest.raises(AssertionError, match='outside exact probe/test allowance'):
        harness_helper('qualify_candidate_build')(*binding_fixture(), [path])


@pytest.mark.parametrize('change', ['dirty', 'host', 'core', 'manifest', 'build-dirty', 'same-commit-tree'])
def test_compiled_binding_never_waives_patch_binary_or_manifest_mismatch(change):
    build, env, host, core, manifest = binding_fixture()
    if change == 'dirty':
        env['ARCHEAXIS_SOURCE_PATCH_SHA256'] = '0'*64
    elif change == 'build-dirty':
        build['source_patch_sha256_after'] = '0'*64
    elif change == 'same-commit-tree':
        env['ARCHEAXIS_SOURCE_COMMIT'] = build['source_commit']
    else:
        {'host': host, 'core': core, 'manifest': manifest}[change]['sha256'] = '0'*64
    with pytest.raises(AssertionError):
        harness_helper('qualify_candidate_build')(build, env, host, core, manifest, [])


def test_same_commit_binding_still_requires_matching_tree_and_unchanged_full_patch():
    build, env, host, core, manifest = binding_fixture()
    env.update(ARCHEAXIS_SOURCE_COMMIT=build['source_commit'], ARCHEAXIS_SOURCE_TREE=build['source_tree'])
    result = harness_helper('qualify_candidate_build')(build, env, host, core, manifest, [])
    assert result['status'] == 'PASS' and result['committed_changed_paths'] == []


def native_close_fixture():
    """SIMULATED Win32 observation; no actual HWND or native acceptance claim."""
    return {"hwnd": 101, "pid": 12, "created": 77, "class": "#32770", "visible": True,
        "owner": 100, "main_windows": [100], "title": "确认退出星环知识系统",
        "text": ["还有未保存的草稿。\n\n选择“是”将放弃尚未保存的页面内容并退出。\n选择“否”返回保存或保留文字。", "是(&Y)", "否(&N)"],
        "default_button_id": 7, "buttons": {
            str(number): {"hwnd": 200 + number, "pid": 12, "class": "Button", "id": number, "is_child": True}
            for number in (6, 7)}}


def test_synthetic_close_prompt_matches_product_and_never_accepts_unresponsive_fallback():
    source = (ROOT / 'src-tauri/src/main.rs').read_text(encoding='utf-8')
    branch = source.split('let message = if unresponsive {', 1)[1].split('};', 1)[0]
    variants = re.findall(r'"(?:\\.|[^"\\])*"', branch)
    assert len(variants) == 2
    fallback, acknowledged = [json.loads(value) for value in variants]
    observed = native_close_fixture()
    assert observed['text'][0] == acknowledged
    validate = harness_helper('validate_owned_close_confirmation')
    validate({'pid': 12, 'created': 77}, observed)
    for rejected in (fallback, '还有未保存的草稿。\n\n选择“是”将放弃未保存的页面内容并退出。\n选择“否”返回并保留全部草稿。'):
        observed['text'][0] = rejected
        with pytest.raises(AssertionError, match='Unknown native confirmation text'):
            validate({'pid': 12, 'created': 77}, observed)


def synthetic_close_controller():
    controller = harness_helper('confirm_synthetic_close')
    clock = Mock()
    elapsed = [0.0]
    clock.monotonic.side_effect = lambda: elapsed[0]
    clock.sleep.side_effect = lambda seconds: elapsed.__setitem__(0, elapsed[0] + seconds)
    controller.__globals__.update(time=clock, validate_owned_close_confirmation=harness_helper('validate_owned_close_confirmation'))
    return controller


def test_synthetic_confirmation_never_returns_more_than_the_shared_budget():
    # An already-exited host makes the loop skip; deadline = t0 + 15 can round up by
    # one float ulp, so computing deadline - t0 can return 15.000000000000002 and
    # trip the request_owned_product_exit assertion as an "exceeded exit budget".
    controller = harness_helper('confirm_synthetic_close')
    clock = Mock()
    clock.monotonic.return_value = 1.1
    clock.sleep.side_effect = lambda seconds: None
    controller.__globals__.update(time=clock, validate_owned_close_confirmation=harness_helper('validate_owned_close_confirmation'))
    host = Mock()
    host.pid = 12
    host.poll.return_value = 0
    remaining = controller(host, {'pid': 12, 'created': 77}, {}, 15,
                           lambda: None, lambda observed: True)
    assert 0 <= remaining <= 15
    assert remaining == 15


@pytest.mark.parametrize('change', ['foreign-pid', 'recycled-pid', 'unknown-title', 'unknown-text',
    'fallback-only', 'default-yes', 'foreign-owner', 'foreign-button', 'wrong-button-id',
    'not-a-button', 'not-a-child', 'hidden-dialog'])
def test_synthetic_restart_never_accepts_an_unknown_or_foreign_native_dialog(change):
    observed = native_close_fixture()
    if change == 'foreign-pid':
        observed['pid'] = 13
    elif change == 'recycled-pid':
        observed['created'] = 78
    elif change == 'unknown-title':
        observed['title'] = 'Unknown application'
    elif change == 'unknown-text':
        observed['text'][0] = 'Approve an unrelated operation'
    elif change == 'fallback-only':
        observed['text'][0] = '编辑器未响应退出检查，可能存在未保存文字。'
    elif change == 'default-yes':
        observed['default_button_id'] = 6
    elif change == 'foreign-owner':
        observed['owner'] = 999
    elif change == 'foreign-button':
        observed['buttons']['6']['pid'] = 13
    elif change == 'wrong-button-id':
        observed['buttons']['6']['id'] = 1
    elif change == 'not-a-button':
        observed['buttons']['6']['class'] = 'Static'
    elif change == 'not-a-child':
        observed['buttons']['6']['is_child'] = False
    else:
        observed['visible'] = False
    choose, record = Mock(), {}
    with pytest.raises(AssertionError):
        synthetic_close_controller()(Mock(pid=12, poll=Mock(return_value=None)),
            {'pid': 12, 'created': 77}, record, 15, lambda: observed, choose)
    choose.assert_not_called()
    assert record['native_confirmation']['posted'] is False


@pytest.mark.parametrize('identity', [None, {}, {'pid': 12}, {'pid': 13, 'created': 77}])
def test_native_confirmation_requires_the_same_owned_launch_before_observation(identity):
    observe, choose = Mock(), Mock()
    with pytest.raises(AssertionError):
        synthetic_close_controller()(Mock(pid=12), identity, {}, 15, observe, choose)
    observe.assert_not_called()
    choose.assert_not_called()


def test_known_synthetic_draft_prompt_records_raw_default_no_before_one_scoped_yes():
    observed, record, choose = native_close_fixture(), {}, Mock(return_value=True)
    remaining = synthetic_close_controller()(Mock(pid=12, poll=Mock(return_value=None)),
        {'pid': 12, 'created': 77}, record, 15, lambda: observed, choose)
    choose.assert_called_once_with(observed)
    assert 0 <= remaining <= 15
    confirmation = record['native_confirmation']
    assert confirmation['observation'] == observed and confirmation['observation']['default_button_id'] == 7
    assert confirmation['chosen_button_id'] == 6 and confirmation['posted'] is True
    assert confirmation['authorization'] == 'EXPLICIT_SYNTHETIC_JOURNEY_ONLY'


def test_normal_synthetic_exit_without_native_prompt_never_posts_a_selection():
    observe, choose, record = Mock(return_value=None), Mock(), {}
    remaining = synthetic_close_controller()(Mock(pid=12, poll=Mock(side_effect=[None, 0])),
        {'pid': 12, 'created': 77}, record, 15, observe, choose)
    observe.assert_called_once_with()
    choose.assert_not_called()
    assert record == {} and 0 < remaining < 15


@pytest.mark.parametrize('rows,exit_code,accepted', [
    ([], 0, True), ([], None, False),
    ([{'pid': 12, 'created': 78}], 0, False),
    ([{'pid': 12, 'created': 78}], None, False),
])
def test_native_snapshot_exit_race_never_authorizes_a_live_or_recycled_process(rows, exit_code, accepted):
    observe = harness_helper('observe_owned_close_confirmation')
    observe.__globals__['native_process_rows'] = lambda: rows
    owned, host = Mock(), Mock(poll=Mock(return_value=exit_code))
    if accepted:
        assert observe(owned, {'pid': 12, 'created': 77}, host) is None
    else:
        with pytest.raises(AssertionError):
            observe(owned, {'pid': 12, 'created': 77}, host)
    assert owned.mock_calls == []


def test_missing_confirmation_uses_up_original_budget_without_automatic_approval():
    choose = Mock()
    remaining = synthetic_close_controller()(Mock(pid=12, poll=Mock(return_value=None)),
        {'pid': 12, 'created': 77}, {}, 15, lambda: None, choose)
    assert remaining == 0
    choose.assert_not_called()


def test_confirmed_exit_ack_still_requires_zero_exit_with_only_remaining_budget():
    import subprocess
    exit_owned = harness_helper('request_owned_product_exit')
    exit_owned.__globals__.update(time=probe.time, subprocess=subprocess)
    host = Mock(pid=12, poll=Mock(side_effect=[None, 0]), wait=Mock(return_value=0))
    send, confirm = Mock(return_value={'ok': True, 'value': None}), Mock(return_value=11.5)
    receipt = {}
    exit_owned(host, {'pid': 12, 'created': 77}, [{'pid': 12, 'created': 77}], send,
        receipt, confirm_synthetic=confirm)
    send.assert_called_once_with()
    confirm.assert_called_once_with(receipt['requested_product_exits'][0], 15)
    host.wait.assert_called_once_with(timeout=11.5)
    assert receipt['host_shutdowns'][0]['exit_code'] == 0
    host.poll.return_value = None
    host.poll.side_effect = None
    host.wait.side_effect = subprocess.TimeoutExpired('owned', 10.0)
    with pytest.raises(subprocess.TimeoutExpired):
        exit_owned(host, {'pid': 12, 'created': 77}, [{'pid': 12, 'created': 77}], send,
            {}, confirm_synthetic=lambda record, seconds: 0)
    # A consumed budget waits on the positive floor instead of wait(0.0).
    host.wait.assert_called_with(timeout=10.0)
