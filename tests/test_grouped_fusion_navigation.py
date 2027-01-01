"""Exercise the native probe against the production fusion DOM contract."""
import importlib.util
import json
import os
from pathlib import Path
from unittest.mock import Mock
import pytest
from tests.dom_harness import evaluate

ROOT = Path(os.environ.get('AAOS_PROBE_TEST_ROOT', str(Path(__file__).resolve().parents[1])))
spec = importlib.util.spec_from_file_location('fusion_probe', ROOT/'scripts/probes/aaos01_grouped_owner_loop.py')
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)

def shell(page='01', *, mounted=True):
    workspace='<section class="dock-workspace" aria-label="自由布局工作区"></section>' if mounted else ''
    return f"""<div class="app-shell" data-fusion-workspace="true" data-cabin-page="{page}">
    <nav class="fusion-rail" aria-label="工作区入口"><button data-page-id="02">资料与知识</button>
    <button aria-label="全部页面，打开产品导航">全部页面</button></nav>
    <main aria-label="当前空间内容"><div class="sr-only" data-current-page-id="{page}"><h1>当前工作区</h1></div>
    {workspace}</main></div>"""

def test_fresh_fusion_does_not_wait_for_absent_guide():
    ui=Mock()
    ui.js.side_effect=lambda script:evaluate(script,shell())
    ui.wait.side_effect=lambda script,seconds:assert_observation(evaluate(script,shell()))
    evidence=[]
    probe.prepare_rendered_navigation(ui,evidence,fresh_profile=True)
    ui.click_selector.assert_not_called()
    assert evidence[-1]['mode']=='fusion' and evidence[-1]['page']=='01'

def test_fresh_fusion_waits_for_restore_without_requiring_a_guide():
    busy=shell().replace('<main ', '<main class="app-body" aria-busy="true" ')
    ready=busy.replace('aria-busy="true"', 'aria-busy="false"')
    ui=Mock()
    def wait(script, seconds):
        if 'observed.guide' in script:
            assert not evaluate(script, busy)
            assert evaluate(script, ready)
        else:
            assert evaluate(script, busy)
    ui.wait.side_effect=wait
    ui.js.side_effect=lambda script:evaluate(script, ready)
    evidence=[]
    probe.prepare_rendered_navigation(ui,evidence,fresh_profile=True)
    assert evidence[-1]['mode']=='fusion' and evidence[-1]['page']=='01'
    assert evidence[0]['decision']=='NOT_PRESENT'
    ui.click_selector.assert_not_called()

def assert_observation(value):
    assert value

@pytest.mark.parametrize('markup', [shell(mounted=False), shell()+'<div role="dialog">Blocked</div>', shell().replace('data-fusion-workspace','inert data-fusion-workspace')])
def test_fusion_rejects_unready_or_blocked_workspace(markup):
    view=evaluate(probe.product_navigation_observation('02'),markup)
    assert view['mode'] is None and view['page'] is None

def test_fusion_rejects_mismatching_semantic_identity():
    view=evaluate(probe.product_navigation_observation('02'),shell().replace('data-cabin-page="01"','data-cabin-page="11"'))
    assert view['page'] is None and view['mode'] is None

@pytest.mark.parametrize('target',['02','11'])
@pytest.mark.parametrize('mast', ['direct','closed','open'])
def test_fusion_navigates_by_trusted_click_then_checks_route_and_identity(target, mast):
    drawer='<section role="dialog" class="ui-navigation-drawer"><h2>产品导航</h2><details class="fusion-all-pages"><summary>所有页面</summary><button data-page-id="11">回顾</button></details></section>'
    current=shell()
    if mast!='direct':
        all_pages='<button aria-label="全部页面，打开产品导航">全部页面</button>'
        details='<details class="orbit-utilities" data-workspace-status-center' + (' open' if mast=='open' else '') + '>'
        current=current.replace(all_pages, details+'<summary aria-keyshortcuts="Control+Alt+J">本机空间</summary>'+all_pages+'</details>')
    clicks=[]
    def js(script):
        if script=='return location.hash': return '#page=01'
        return evaluate(script,current)
    def wait(script,seconds=30):
        if script.startswith('return location.hash==='):
            assert '#page='+target in script
            assert current==shell(target)
            assert_observation(evaluate(script.replace('location.hash','"#page='+target+'"'),current))
        else: assert_observation(js(script))
    def click(selector,using):
        nonlocal current
        assert using=='css selector'
        clicks.append(selector)
        if selector.endswith('summary[aria-keyshortcuts="Control+Alt+J"]'):
            assert mast=='closed' and target=='11'
            current=current.replace('<details class="orbit-utilities"','<details open class="orbit-utilities"')
        elif selector.endswith('button[aria-label="全部页面，打开产品导航"]'):
            assert evaluate('return document.querySelector('+json.dumps(selector)+').getClientRects().length===1', current)
            current+=drawer
        elif selector.endswith(' > summary'): current=current.replace('<details ','<details open ')
        else:
            assert selector.endswith(f'button[data-page-id="{target}"]')
            assert_observation(evaluate('return !!document.querySelector('+json.dumps(selector)+')',current))
            current=shell(target)
    ui=probe.GroupedUI(js,wait,Mock(),Mock(),[])
    ui.click_selector=click
    ui.page(target)
    assert len(clicks)==(1 if target=='02' else 4 if mast=='closed' else 3)
    assert ui.evidence[-1]['action']=='trusted_fusion_navigation_click'
