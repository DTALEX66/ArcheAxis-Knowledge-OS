from __future__ import annotations

import importlib.util
import shutil
import subprocess
import sys
from pathlib import Path

import pytest


def test_simulated_native_journal_is_explicit_and_rejects_stale_or_frozen_writes():
    """Execute the actual browser stub JS; this is fixture qualification only."""
    smoke = _load_smoke_module()
    node = shutil.which("node")
    assert node is not None, "declared Node runtime required for browser fixture validation"
    script = "import {webcrypto} from 'node:crypto'; import assert from 'node:assert/strict'; globalThis.window={}; if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto});\n"
    script += smoke.host_bridge_stub(stateful_documents=True)
    script += """
const command=(operation,body)=>window.__TAURI__.core.invoke('core_command',{request:{operation,payload:body?{body}:{}}});
const initial=await command('ui_state_read');
assert.equal(initial.status,200);assert.equal(initial.body.schema,'archeaxis.ui-working-state/v1');
assert.deepEqual(initial.body.state.drafts,{});
const {workspace_id,restore_epoch,state_revision}=initial.body;
const state={...initial.body.state,pending_original:{create_request_id:'fixed-request',title:'中文',editor_json:{type:'doc',content:[]}}};
const body={workspace_id,restore_epoch,state_revision,state};
const written=await command('ui_state_write',body);assert.equal(written.status,200);
assert.equal(written.body.state_revision,state_revision+1);assert.match(written.body.pending_document_id,/^doc_req_[a-f0-9]{64}$/);
assert.equal((await command('ui_state_write',body)).status,409);
const changed=structuredClone(body);changed.state_revision=written.body.state_revision;changed.state.pending_original.title='different';
assert.equal((await command('ui_state_write',changed)).status,422);
assert.deepEqual((await command('ui_state_read')).body,written.body);
assert.equal((await command('ui_state_recover',{workspace_id,restore_epoch,state_revision:written.body.state_revision,action:'discard'})).status,409);
const unsupported=await command('ui_state_clear_saved',{workspace_id,restore_epoch,state_revision:written.body.state_revision,document_id:'absent',base_version:1,saved_version:2,content_sha256:'b'.repeat(64)});
assert.equal(unsupported.status,409);console.log('SIMULATED_JOURNAL_FIXTURE_PASS');
"""
    result = subprocess.run([node, "--input-type=module"], input=script, text=True,
                            capture_output=True, timeout=20, encoding="utf-8")
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "SIMULATED_JOURNAL_FIXTURE_PASS"


def test_declared_p16_empty_history_preserves_scope_and_fixed_document():
    """Execute real host-stub JS; never confuse an empty fixture with Core history."""
    smoke = _load_smoke_module()
    node = shutil.which("node")
    assert node is not None
    script = "import {webcrypto} from 'node:crypto'; import assert from 'node:assert/strict'; globalThis.window={}; if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto});\n"
    script += smoke.host_bridge_stub(stateful_documents=True)
    script += """
const call=(operation,payload={})=>window.__TAURI__.core.invoke('core_command',{request:{operation,payload}});
const scope=await call('ui_state_read');
const before=await call('document_get',{document_id:'a0_target_1'});
const result=await call('ingest_batches_list');
assert.equal(result.status,200);
assert.deepEqual(result.body,{schema:'archeaxis.ingest-batches/v1',workspace_id:scope.body.workspace_id,restore_epoch:scope.body.restore_epoch,batches:[],next_cursor:null});
assert.deepEqual(window.__A0_FOLDER_HISTORY_READS__,[{}]);
assert.equal((await call('ingest_batches_list',{cursor:'not-modeled'})).status,409);
assert.equal(window.__A0_FOLDER_HISTORY_READS__.length,1);
assert.deepEqual(await call('document_get',{document_id:'a0_target_1'}),before);
assert.equal(window.__A0_DOCUMENT_FIXTURE__.calls.filter(c=>['document_create','document_draft','source_import','ingest_member_relations_apply'].includes(c.operation)).length,0);
console.log('SIMULATED_P16_HISTORY_SCOPE_PASS');
"""
    result = subprocess.run([node, "--input-type=module"], input=script, text=True,
                            capture_output=True, timeout=20, encoding="utf-8")
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "SIMULATED_P16_HISTORY_SCOPE_PASS"

def _load_smoke_module():
    path = Path(__file__).resolve().parents[1] / "scripts" / "a0_browser_smoke.py"
    spec = importlib.util.spec_from_file_location("a0_browser_smoke_under_test", path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize('empty,background,filtered,rejected', [
    (False, '#111318', True, None),
    (False, '#fff', False, None),
    (False, '#fff', False, 'clipped Chinese wordmark'),
    (False, '#fff', False, 'clipped English wordmark'),
    (False, '#fff', False, 'clipped Emblem wordmark'),
    (False, '#fff', True, 'paint_contrast'),
    (True, '#111318', False, 'sha256'),
])
def test_real_brand_paint_gate_rejects_wrong_or_invisible_glass_png(
    empty, background, filtered, rejected,
):
    """A decoded file is insufficient. Verify actual paint with fractional CSS bounds."""
    smoke = _load_smoke_module()
    asset = smoke.BRAND_ASSET_DIR / 'brand' / 'AAOS-glass.png'
    viewport = smoke.DESKTOP_MATRIX[0 if filtered or empty else 1]
    width, height = (236, 72) if viewport[1] == 1280 else (272, 84)
    # Negative controls clip each region separately, without replacing the file.
    clip = {
        'clipped Chinese wordmark': 'clip-path:polygon(0 0,100% 0,100% 55%,40% 55%,40% 100%,0 100%);',
        'clipped English wordmark': 'clip-path:polygon(0 0,40% 0,40% 55%,100% 55%,100% 100%,0 100%);',
        'clipped Emblem wordmark': 'clip-path:inset(0 0 0 40%);',
    }.get(rejected, '')
    content = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 592 354"/>'
           if empty else asset.read_bytes())
    html = f'''<style>
      :root {{--ax-brand-glow:#fff}}
      body {{margin:0;background:{background}}}
      .fusion-brand {{display:flex;align-items:center;border:0;background:transparent;
        padding:0 8px;height:{height}px;font-size:14px}}
      .aaos-brand-mark {{height:auto;width:{width}px;aspect-ratio:592/158;object-fit:cover;object-position:50% 46%;{clip}transform:translateY(.5px);
        filter:{'brightness(0) invert(1)' if filtered else 'brightness(0)'}}}
      .status-bar-brand {{display:none}}
      </style><button class="fusion-brand" aria-label="ArcheAxis Knowledge 今日工作台">
      <img class="aaos-brand-mark" src="/brand/AAOS-glass.png" alt=""></button>
'''
    with smoke.sync_playwright() as playwright:
        options = {'headless': True}
        if sys.platform == 'win32':
            executable = smoke._declared_tool('ext.toolchains.playwright-chromium', 'playwright-chromium')
            assert executable, 'declared project Chromium required; do not install implicitly'
            options['executable_path'] = executable
        browser = playwright.chromium.launch(**options)
        try:
            page = browser.new_page(**smoke.viewport_options(viewport))
            def fixture(route):
                if route.request.url.endswith('/brand/AAOS-glass.png'):
                    route.fulfill(content_type='image/svg+xml' if empty else 'image/png', body=content)
                else:
                    route.fulfill(content_type='text/html', body=html)
            page.route('**/*', fixture)
            page.goto('https://aaos-fixture.invalid/', wait_until='load')
            if rejected:
                with pytest.raises(AssertionError, match=rejected):
                    smoke.check_brand_identity(page, 'white' if filtered else 'black', viewport[0])
            else:
                result = smoke.check_brand_identity(page, 'white' if filtered else 'black', viewport[0])
                assert result['top_mark']['paint_contrast'] >= 3
                assert result['top_mark']['box'][1] == pytest.approx(width * 158 / 592, abs=.1)
                assert result["top_mark"]["chinese_visible_rows"] >= (11 if width == 236 else 13)
        finally:
            browser.close()


@pytest.mark.parametrize('inner_overflow,inner_height,unreachable', [
    ('auto', 'auto', False),
    ('hidden', '80px', True),
    ('clip', '80px', True),
])
def test_real_browser_reachability_skips_nonoverflowing_auto_but_keeps_clip_barriers(
    inner_overflow, inner_height, unreachable,
):
    """Real layout regression: an auto wrapper is not necessarily the scroller."""
    smoke = _load_smoke_module()
    with smoke.sync_playwright() as playwright:
        options = {'headless': True}
        if sys.platform == 'win32':
            executable = smoke._declared_tool('ext.toolchains.playwright-chromium', 'playwright-chromium')
            assert executable, 'declared project Chromium required; do not install implicitly'
            options['executable_path'] = executable
        browser = playwright.chromium.launch(**options)
        try:
            page = browser.new_page(**smoke.viewport_options(smoke.DESKTOP_MATRIX[0]))
            page.set_content(f'''<style>
                body {{margin:0}}
                .outer {{height:120px;width:300px;overflow:auto}}
                .inner {{overflow:{inner_overflow};height:{inner_height}}}
                #templates {{height:500px;display:flex;flex-direction:column;justify-content:flex-end}}
                button {{height:32px}}
                </style><div class="outer"><div class="inner"><section id="templates">
                <button>模板操作</button></section></div></div>''')
            measured = smoke.measure_geometry(page, {'templates': '#templates'})
            assert bool(measured['unreachableBands']) is unreachable, measured
            if not unreachable:
                button = page.get_by_role('button', name='模板操作')
                button.scroll_into_view_if_needed()
                assert button.evaluate('''e => {const r=e.getBoundingClientRect();
                    return r.y>=0 && r.bottom<=120 && e.contains(document.elementFromPoint(
                        r.x+r.width/2,r.y+r.height/2));}''')
                button.click(timeout=3000)
        finally:
            browser.close()


def _install_vite_entrypoint_fixture(smoke, monkeypatch, tmp_path):
    """Provide the only local prerequisite that Windows start_vite validates."""
    vite = tmp_path / "frontend" / "node_modules" / "vite" / "bin" / "vite.js"
    vite.parent.mkdir(parents=True)
    vite.write_text("// unit-test Vite entrypoint\n", encoding="utf-8")
    monkeypatch.setattr(smoke, "ROOT", tmp_path)
    return vite


def test_windows_starts_vite_with_the_direct_node_entrypoint(monkeypatch, tmp_path):
    """The tracked Node process must be Vite itself, not a transient cmd/npm wrapper."""
    smoke = _load_smoke_module()
    captured: dict[str, object] = {}

    class _Process:
        pid = 4242

        def poll(self):
            return None

    class _Response:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

    def fake_popen(command, **kwargs):
        captured["command"] = command
        captured["kwargs"] = kwargs
        return _Process()

    vite = _install_vite_entrypoint_fixture(smoke, monkeypatch, tmp_path)
    monkeypatch.setattr(smoke.os, "name", "nt")
    monkeypatch.setattr(smoke.shutil, "which", lambda name: "C:/node.exe")
    monkeypatch.setattr(smoke.subprocess, "Popen", fake_popen)
    monkeypatch.setattr(smoke, "urlopen", lambda *_args, **_kwargs: _Response())

    process, log = smoke.start_vite(tmp_path / "vite.log")
    log.close()

    assert process.pid == 4242
    command = captured["command"]
    assert command[0] == "C:/node.exe"
    assert str(vite) in command
    assert "cmd.exe" not in command
    assert "npm" not in command
    assert captured["kwargs"]["cwd"] == smoke.ROOT / "frontend"


def test_windows_readiness_timeout_reclaims_the_started_vite_process(monkeypatch, tmp_path):
    smoke = _load_smoke_module()
    calls: list[tuple[object, object]] = []

    class _Process:
        pid = 4242
        waited = False
        terminated = False

        def poll(self):
            return None

        def wait(self, timeout):
            self.waited = True
            return 0

        def terminate(self):
            self.terminated = True

    process = _Process()
    clocks = iter((0.0, 31.0))

    _install_vite_entrypoint_fixture(smoke, monkeypatch, tmp_path)
    monkeypatch.setattr(smoke.os, "name", "nt")
    monkeypatch.setattr(smoke.shutil, "which", lambda name: "C:/node.exe")
    monkeypatch.setattr(smoke.subprocess, "Popen", lambda *_args, **_kwargs: process)
    monkeypatch.setattr(
        smoke.subprocess,
        "run",
        lambda command, **kwargs: calls.append((command, kwargs)),
    )
    monkeypatch.setattr(smoke, "urlopen", lambda *_args, **_kwargs: (_ for _ in ()).throw(OSError()))
    monkeypatch.setattr(smoke.time, "monotonic", lambda: next(clocks))

    with pytest.raises(RuntimeError, match="readiness timed out"):
        smoke.start_vite(tmp_path / "vite.log")

    assert process.waited
    assert process.terminated
    assert calls == []


def test_browser_smoke_records_the_dirty_candidate_without_writing_the_worktree_index(monkeypatch, tmp_path):
    smoke = _load_smoke_module()
    captured: list[object] = []
    monkeypatch.setattr(smoke, "ROOT", tmp_path)
    source = tmp_path / "frontend/src"
    source.mkdir(parents=True)
    (source / "tracked.ts").write_text("staged candidate", encoding="utf-8")
    untracked = source / "new.ts"
    untracked.write_text("new candidate", encoding="utf-8")

    def fake_check_output(command, **kwargs):
        captured.append(command)
        if command == ["git", "rev-parse", "HEAD"]:
            return "abc123\n"
        if command == ["git", "diff", "HEAD", "--no-ext-diff", "--binary"]:
            return b"diff --git a/a b/a\n"
        if command[:4] == ["git", "ls-files", "-z", "--cached"]:
            return b"frontend/src/tracked.ts\0frontend/src/new.ts\0frontend/src/deleted.ts\0"
        raise AssertionError(command)

    monkeypatch.setattr(smoke.subprocess, "check_output", fake_check_output)
    before = smoke.source_revision()
    assert before["base_commit"] == "abc123"
    assert before["worktree_dirty"] is True
    assert before["worktree_diff_sha256"] == "9e3e63fac9c92100f0f15e616e1abf395028edc8912bebfc42044c65eb17e114"
    assert set(before["files"]) == {"frontend/src/tracked.ts", "frontend/src/new.ts", "frontend/src/deleted.ts"}
    assert before["files"]["frontend/src/deleted.ts"] is None
    untracked.write_text("changed during run", encoding="utf-8")
    assert smoke.source_revision()["source_tree_sha256"] != before["source_tree_sha256"]
    assert all(command[1] in {"rev-parse", "diff", "ls-files"} for command in captured)



def test_context_navigation_is_not_hidden_by_a_phone_override():
    import re

    root = Path(__file__).resolve().parents[1]
    styles = "".join((root / "frontend" / "src" / "design-system" / name).read_text(encoding="utf-8")
                     for name in ("tokens.css", "themes.css"))
    assert not re.search(r"@media \(max-width: \d+px\) \{[^@]*?\.context-subnav \{\s*display: none;", styles, re.S), \
        "a phone block that hides the context strip came back after the owner retired that end"


def test_reading_area_remains_usable_at_each_desktop_review_target():
    gate = _load_smoke_module()
    bands = {"navigation_trigger": 'button[aria-label="全部页面，打开产品导航"]'}
    for viewport in gate.DESKTOP_MATRIX:
        _, width, height, scale = viewport
        assert gate.viewport_options(viewport) == {
            "viewport": {"width": width, "height": height}, "device_scale_factor": scale,
        }
        geometry = {
            "scrollWidth": width, "clientWidth": width,
            "dock": {"y": 8, "bottom": 50}, "rail": {"right": 220, "bottom": 50},
            "header": {"bottom": 58},
            "main": {"x": 0, "y": 58, "right": 280, "bottom": 178, "width": 280, "height": 120},
            "body": {"x": 0, "bottom": 178, "right": 280, "width": 280}, "inspector": 0,
            "bodyPadding": {"left": 0, "right": 0, "top": 0, "bottom": 0, "gap": 0},
            "applicationMenu": {"y": 0, "bottom": 42},
            "applicationDock": {"y": 150, "bottom": 200},
            "devicePixelRatio": scale, "statusBarOverlaps": [], "missingBands": [],
            "landmarkCount": len(bands), "expectedBands": sorted(bands),
            "landmarkOverlaps": [], "clippedBands": [], "unreachableBands": [],
            "unscrollableBands": [], "escapedChildren": [], "motionFast": "0ms",
        }
        assert gate.check_geometry(geometry, width=width, height=height, scale=scale, bands=bands) is geometry
        outside_header = {**geometry, "dock": {"y": 20, "bottom": 62}}
        with pytest.raises(AssertionError):
            gate.check_geometry(outside_header, width=width, height=height, scale=scale, bands=bands)
        geometry["main"]["width"] = geometry["body"]["width"] = 279
        geometry["main"]["right"] = geometry["body"]["right"] = 279
        with pytest.raises(AssertionError):
            gate.check_geometry(geometry, width=width, height=height, scale=scale, bands=bands)


@pytest.mark.parametrize("containing_block", [False, True])
def test_visible_fixed_menu_escapes_only_ordinary_clip_ancestors(containing_block):
    smoke = _load_smoke_module()
    with smoke.sync_playwright() as playwright:
        options = {"headless": True}
        if sys.platform == 'win32':
            options['executable_path'] = smoke._declared_tool('ext.toolchains.playwright-chromium', 'playwright-chromium')
            assert options['executable_path']
        browser = playwright.chromium.launch(**options)
        try:
            page = browser.new_page(**smoke.viewport_options(smoke.DESKTOP_MATRIX[0]))
            transform = "transform:translateZ(0);" if containing_block else ""
            page.set_content(f"""<style>body{{margin:0}} nav{{height:42px;width:250px;overflow:auto;{transform}}}
                .popup{{position:fixed;top:60px;left:20px}}button{{height:38px;width:180px}}</style>
                <nav><section class="popup"><button>固定菜单操作</button></section></nav>""")
            box = smoke.visible_control_box(page.get_by_role('button'))
            assert box['reachable'] is not containing_block, box
            assert (box['height'] >= 24) is not containing_block, box
        finally:
            browser.close()


def test_visible_control_box_counts_paint_containment_even_with_visible_overflow():
    smoke = _load_smoke_module()
    with smoke.sync_playwright() as playwright:
        options = {"headless": True}
        if sys.platform == 'win32':
            options['executable_path'] = smoke._declared_tool('ext.toolchains.playwright-chromium', 'playwright-chromium')
            assert options['executable_path']
        browser = playwright.chromium.launch(**options)
        try:
            page = browser.new_page(**smoke.viewport_options(smoke.DESKTOP_MATRIX[0]))
            page.set_content("""<style>body{margin:0}nav{height:42px;width:250px;contain:paint;overflow:visible}
              .popup{position:fixed;top:20px;left:20px}button{height:38px;width:180px}</style>
              <nav><section class="popup"><button>部分裁剪菜单</button></section></nav>""")
            box = smoke.visible_control_box(page.get_by_role('button'))
            assert box['rawHeight'] == 38 and box['height'] == 22, box
            assert box['reachable'] is True, box  # Center hit alone must not qualify a 24px target.
        finally:
            browser.close()

def test_split_dock_geometry_rejects_erased_inset_clipping_and_lost_stacked_track():
    import copy
    smoke = _load_smoke_module()
    def metric(width, *, x=24, y=120, bottom=500, padding=0, scrollbar=0,
               scroll_height=None, scroll_top=0, overflow="auto"):
        content_width=width-2*padding-scrollbar
        return dict(width=width,x=x,right=x+width,y=y,bottom=bottom,height=bottom-y,
                    paddingLeft=padding,paddingRight=padding,contentLeft=x+padding,
                    contentRight=x+padding+content_width,contentWidth=content_width,
                    clientWidth=width-scrollbar,scrollWidth=width-scrollbar,clientHeight=bottom-y,
                    scrollHeight=bottom-y if scroll_height is None else scroll_height,
                    scrollTop=scroll_top,overflowY=overflow)
    # The raw fixed V1 content extends beyond the inspector's y, but its visible body
    # is independently scrollable and clipped by the reading peer.
    proof=dict(windowWidth=1280,peerCount=2,track="592px",reader=metric(592),
        workspace=metric(592),spread=metric(592,padding=16,overflow="clip"),
        body=metric(560,x=40,y=136,bottom=484,scrollbar=8,scroll_height=1510),
        document=metric(552,x=40,y=136,bottom=1636,overflow="visible"),
        details=metric(592,y=520,bottom=800,padding=16,overflow="clip"),
        inspector=metric(560,x=40,y=540,bottom=780,scrollbar=8),
        host=metric(640,y=90,bottom=800,scroll_height=1200))
    smoke.assert_split_dock_reader_geometry(proof,1280)
    for path, key, value in [
        ("spread","paddingLeft",0),("details","paddingRight",0),
        ("document","right",550),("document","width",500),("body","scrollWidth",700),
        ("details","y",430),("workspace","contentWidth",570),
        ("body","overflowY","visible"),("body","overflowY","hidden"),
        ("spread","overflowY","visible"),("body","bottom",560),
        ("body","scrollHeight",348),("document","bottom",2000),
        ("document","height",2000),("inspector","overflowY","visible"),
        ("inspector","bottom",840),("host","overflowY","hidden"),
        ("host","scrollHeight",710),("body","scrollTop",1200),
        (None,"track","280px 280px"),(None,"body",None),(None,"peerCount",1),
    ]:
        wrong=copy.deepcopy(proof)
        if path is None: wrong[key]=value
        else:wrong[path][key]=value
        try:smoke.assert_split_dock_reader_geometry(wrong,1280)
        except AssertionError:pass
        else:raise AssertionError((path,key,value))


def test_split_dock_fixture_keeps_original_identity_and_adds_long_exact_content_only_for_target():
    smoke = _load_smoke_module()
    node = shutil.which("node")
    assert node is not None
    script = "import {webcrypto} from 'node:crypto'; import assert from 'node:assert/strict'; globalThis.window={}; if(!globalThis.crypto)Object.defineProperty(globalThis,'crypto',{value:webcrypto});\n"
    script += smoke.split_dock_reader_stub()
    script += """
const read=(id)=>window.__TAURI__.core.invoke('core_command',{request:{operation:'document_get',payload:{document_id:id}}});
const first=await read('a0_target_1'), second=await read('a0_target_2');
assert.equal(first.status,200);assert.equal(first.body.document_id,'a0_target_1');assert.equal(first.body.version,1);
assert.equal(first.body.source_id,null);assert.equal(first.body.editor_json.content[0].content[0].text,'绑定历史正文 1 v1');
assert.equal(first.body.editor_json.content.at(-1).content[0].text,'分屏固定正文末尾 · V1');
assert.equal(first.body.editor_json.content.length,16);assert.match(first.body.content_sha256,/^[a-f0-9]{64}$/);
const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(first.body.editor_json)));
assert.equal([...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join(''),first.body.content_sha256);
assert.equal(second.body.editor_json.content.length,1);assert.equal(second.body.text_projection,'绑定历史正文 2 v1');
assert.equal(window.__A0_DOCUMENT_FIXTURE__.calls.filter(c=>c.operation==='document_draft').length,0);
assert.deepEqual(await read('a0_target_1'),first);console.log('SIMULATED_SPLIT_DOCK_FIXED_V1_PASS');
"""
    result=subprocess.run([node,"--input-type=module"],input=script,text=True,capture_output=True,timeout=20,encoding="utf-8")
    assert result.returncode==0,result.stderr
    assert result.stdout.strip()=="SIMULATED_SPLIT_DOCK_FIXED_V1_PASS"


def test_visual_inventory_records_missing_route_without_claiming_qualification(monkeypatch, tmp_path):
    """Unit test of inventory bookkeeping, not browser rendering evidence."""
    smoke = _load_smoke_module()
    monkeypatch.setattr(smoke, "ARTIFACTS", tmp_path)
    monkeypatch.setattr(smoke, "pause_first_use_guide", lambda page: None)
    monkeypatch.setattr(smoke, "select_ui_theme", lambda page, theme: None)

    def navigate(page, page_id):
        page.page_id = page_id
        if page_id == "18":
            raise RuntimeError("fixture route not reachable")

    monkeypatch.setattr(smoke, "navigate_ui_page", navigate)
    # This test intentionally exercises bookkeeping only. Browser interaction
    # is checked separately by the real inventory, not fabricated by FakePage.
    monkeypatch.setattr(smoke, "verify_secondary_overlay_identity",
                        lambda page: {"evidence": "SYNTHETIC_BOOKKEEPING_ONLY"})

    # Synthetic rect observations exercise inventory bookkeeping only.
    def short_geometry(page, page_id):
        surfaces = ([{"owner": "fixture", "marker": "compact", "h": 400, "tail": 200, "items": 3}]
                    if page_id == "02" else [])
        return {"active_views": 1, "semantic_matches": len(surfaces),
                "status": "MEASURED" if surfaces else "NOT_APPLICABLE_NO_SHORT_STATE",
                "compact_surfaces": surfaces, "excluded_long_lists": []}

    monkeypatch.setattr(smoke, "measure_short_surface_geometry", short_geometry)

    class FakePage:
        def set_default_timeout(self, *_):
            pass
        def on(self, *_):
            pass
        def goto(self, *_, **__):
            pass
        def locator(self, *_):
            return self
        def wait_for(self):
            pass
        def wait_for_function(self, *_, **__):
            pass
        def evaluate(self, *_):
            return {"primary_labels": ["工作台", "我的资源", "资料库", "学习库", "研究库", "AI库", "协作"],
                    "visible_primary_count": 7, "primary_columns": 1, "ordered_vertical": True,
                    "all_targets_in_view": True, "all_targets_reachable": True,
                    "header_primary_count": 0, "sidebar_count": 1, "content_clear": True,
                    "no_root_overflow": True, "settings_count": 1, "collapse_count": 1,
                    "settings_fold_aligned": True, "outer_corners": [15] * 8, "active_catalog": False,
                    "blocked_asset_panes": [], "primary_scroll_range": 0,
                    "large_rims": [{"w": 1872, "h": 960, "mode": "css", "tiles": 0, "bytes": 0}]
                    if getattr(self, "page_id", "") == "03" else [], "bad_edge_rims": []}
        def screenshot(self, *, path, **_):
            Path(path).write_bytes(b"synthetic bookkeeping only")

    class FakeContext:
        def new_page(self):
            return FakePage()
        def add_init_script(self, *_):
            pass
        def route(self, *_):
            pass
        def route_web_socket(self, *_):
            pass
        def close(self):
            pass

    class FakeBrowser:
        def new_context(self, **_):
            return FakeContext()

    actual = smoke.capture_page_layout_inventory(FakeBrowser())
    assert actual["expected"] == 92
    assert actual["captured"] == 88
    assert actual["status"] == "PARTIAL"
    assert len([entry for entry in actual["entries"] if "error" in entry]) == 4
    assert len([issue for issue in actual["issues"] if "large optical rim degraded" in issue]) == 4
    assert len([issue for issue in actual["issues"] if "compact surface retained empty tail" in issue]) == 4
    nonshort = next(entry for entry in actual["entries"] if entry["page"] == "07")
    assert nonshort["geometry"]["short_surface_observation"]["status"] == "NOT_APPLICABLE_NO_SHORT_STATE"
    assert {entry["page"] for entry in actual["entries"]} == {f"{i:02d}" for i in range(1, 24)}


def test_sidebar_geometry_rejects_horizontal_duplicates_clipping_and_fold():
    gate = _load_smoke_module()
    geometry = dict(primary_labels=["工作台", "我的资源", "资料库", "学习库", "研究库", "AI库", "协作"],
                    visible_primary_count=7, primary_columns=1, ordered_vertical=True,
                    all_targets_in_view=True, all_targets_reachable=True, header_primary_count=0,
                    sidebar_count=1, content_clear=True, no_root_overflow=True, settings_count=1,
                    collapse_count=1, settings_fold_aligned=True, outer_corners=[15] * 8,
                    active_catalog=True, catalog_gaps=[16] * 4, blocked_asset_panes=[], primary_scroll_range=0)
    gate.require_left_sidebar_geometry(geometry)
    for key, value in {"primary_columns": 2, "visible_primary_count": 8, "header_primary_count": 7,
                       "sidebar_count": 2, "all_targets_in_view": False, "all_targets_reachable": False,
                       "ordered_vertical": False, "content_clear": False, "no_root_overflow": False,
                       "settings_count": 2, "collapse_count": 2, "settings_fold_aligned": False,
                       "blocked_asset_panes": ["固定版本与授权"], "primary_scroll_range": 11,
                       "outer_corners": [0] * 4 + [15, 15, 0, 0], "catalog_gaps": [24, 4, 24, 38]}.items():
        with pytest.raises(AssertionError):
            gate.require_left_sidebar_geometry({**geometry, key: value})



def test_short_surface_geometry_preserves_quantity_and_rejects_bad_marker_or_blank_tail():
    gate = _load_smoke_module()
    surface = {"owner": "fixture short owner", "marker": "compact", "h": 400, "tail": 32, "items": 3}

    def observe(item):
        return {"active_views": 1, "semantic_matches": 1, "status": "MEASURED",
                "compact_surfaces": [item], "excluded_long_lists": []}

    assert gate.short_surface_issues(observe(surface)) == []
    assert gate.short_surface_issues(observe({**surface, "tail": 96})) == []
    assert gate.short_surface_issues(observe({**surface, "h": 1000, "tail": 110})) == []
    for item in ({**surface, "tail": 97}, {**surface, "h": 1000, "tail": 111}):
        assert any("retained empty tail" in x for x in gate.short_surface_issues(observe(item)))
    assert any("no visible compact surface" in x for x in gate.short_surface_issues(observe({**surface, "marker": ""})))
    for item in ({**surface, "items": 0}, {**surface, "h": 0}, {**surface, "tail": float("nan")}, {**surface, "tail": 401}):
        assert any("no valid readable content" in x for x in gate.short_surface_issues(observe(item)))


def test_short_surface_geometry_distinguishes_long_scroll_content_and_natural_background_without_passing_them():
    gate = _load_smoke_module()
    no_state = {"active_views": 1, "semantic_matches": 0, "status": "NOT_APPLICABLE_NO_SHORT_STATE",
                "compact_surfaces": [], "excluded_long_lists": []}
    assert gate.short_surface_issues(no_state) == []
    assert gate.short_surface_issues({**no_state, "active_views": 0})
    assert gate.short_surface_issues({**no_state, "semantic_matches": 1})
    assert gate.short_surface_issues({**no_state, "status": "MEASURED"})
    genuine_long = {"owner": "list", "scroll_owner": "real scroll area", "row_count": 1000,
                    "outside_rows": 960, "scroll_overflow_px": 22000, "overflow_y": "auto"}
    long_only = {"active_views": 1, "semantic_matches": 1, "status": "NOT_APPLICABLE_LONG_LIST",
                 "compact_surfaces": [], "excluded_long_lists": [genuine_long]}
    assert gate.short_surface_issues(long_only) == []
    for invalid in ({"row_count": 2}, {"outside_rows": 0}, {"scroll_overflow_px": 0}, {"overflow_y": "hidden"}):
        assert any("unsupported long-list exclusion" in x for x in gate.short_surface_issues({
            **long_only, "excluded_long_lists": [{**genuine_long, **invalid}]}))
    short = {"owner": "short peer", "marker": "compact", "h": 400, "tail": 200, "items": 2}
    mixed = {**long_only, "status": "MEASURED", "semantic_matches": 2, "compact_surfaces": [short]}
    assert any("retained empty tail" in x for x in gate.short_surface_issues(mixed))
