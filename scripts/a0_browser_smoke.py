#!/usr/bin/env python3
"""Real-browser geometry and theme gate for the formal Tauri/React desktop UI (SUP-022).

This proves the rendered shell in Chromium at desktop viewports; it does not prove the
installed WebView2 host, physical IME, or Owner acceptance, which stay separate Q14 tiers.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import shutil
import socket
import subprocess
import time
import xml.etree.ElementTree as ET
from contextlib import contextmanager
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
from statistics import median
from threading import Thread
from urllib.parse import urlsplit
from urllib.request import urlopen

from PIL import Image
from playwright.sync_api import Route, sync_playwright

if __package__:
    from .browser_color import composite
    from .window_acceptance import DESKTOP_MATRIX
elif __name__ == "__main__":
    from browser_color import composite
    from window_acceptance import DESKTOP_MATRIX
else:
    # File-based probes can load this module without putting scripts/ on sys.path.
    from runpy import run_path

    composite = run_path(str(Path(__file__).with_name("browser_color.py")))["composite"]
    DESKTOP_MATRIX = run_path(str(Path(__file__).with_name("window_acceptance.py")))["DESKTOP_MATRIX"]

ROOT = Path(__file__).resolve().parents[1]


def _recorded(path: Path) -> str:
    """A printable location for an artefact, without assuming where the run root is.

    `relative_to` raises when the artefact sits outside the repository, which is the normal
    case for a linked worktree whose run root the launcher places in the shared
    `.project-local`; a recorded path must never be able to fail a passing gate.
    """
    try:
        return str(path.relative_to(ROOT))
    except ValueError:
        return str(path)

RUN_ROOT = Path(os.environ.get("ARCHEAXIS_RUN_ROOT", ROOT / ".project-local" / "task-runtime"))
RUNTIME = RUN_ROOT / ("runtime" if os.environ.get("ARCHEAXIS_RUN_ROOT") else "")
ARTIFACTS = (RUN_ROOT / "artifacts" / "browser-smoke") if os.environ.get("ARCHEAXIS_RUN_ROOT") else (RUN_ROOT / "browser-smoke")
def browser_smoke_port() -> int:
    """Allocate an ephemeral loopback port so parallel/retry runs cannot collide."""
    configured = os.environ.get("ARCHEAXIS_BROWSER_SMOKE_PORT")
    if configured:
        return int(configured)
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(("127.0.0.1", 0))
        return int(listener.getsockname()[1])


PORT = browser_smoke_port()
URL = f"http://127.0.0.1:{PORT}"
API_PREFIX = "/" + "api"
WORKSPACE_PREFIX = "/" + "workspace"

AAOS_THEME_IDS = ("black", "white")
CHROME_BANDS = {
    "header": ".fusion-header",
    "rail": ".fusion-rail",
    "center": ".app-center",
    "dock": "details.orbit-utilities > summary",
}


def viewport_options(viewport: tuple[str, int, int, float]) -> dict:
    """All A0 browser contexts use the active desktop acceptance policy."""
    if viewport not in DESKTOP_MATRIX:
        raise ValueError(f"Unregistered acceptance viewport: {viewport!r}")
    _, width, height, scale = viewport
    return {"viewport": {"width": width, "height": height}, "device_scale_factor": scale}


def chrome_bands(page):
    trigger = page.get_by_role("button", name="全部页面，打开产品导航", exact=True)
    assert trigger.is_visible(), "missing fusion navigation trigger"
    return dict(CHROME_BANDS)


def console_dimensions(page) -> tuple[float, float]:
    """Use declared console geometry, never infer expected navigation from missing nodes."""
    box = page.locator(".console-window").bounding_box()
    if box is None:
        box = page.locator(".app-shell").bounding_box()
    assert box and box["width"] > 0 and box["height"] > 0, "missing console dimensions"
    return box["width"], box["height"]


def pause_first_use_guide(page) -> None:
    """Enter a fresh workspace through the visible pause action, without faking progress.

    The first-use dialog deliberately hides background landmarks from accessibility
    queries. Every new browser context starts with that real user interaction before
    measuring its business surface; pausing does not mark any guide step complete.
    """
    opened_by_user = False
    guide = page.get_by_role("dialog", name="首次使用引导", exact=True)
    if page.locator("[data-fusion-workspace]").count() and not guide.is_visible():
        # The fusion workspace offers onboarding through the visible utilities menu.
        utility = page.locator("details.orbit-utilities")
        if not utility.evaluate("(node) => node.open"):
            utility.locator(":scope > summary").click()
        utility.get_by_role("button", name="使用引导", exact=True).click()
        opened_by_user = True
    guide.wait_for(state="visible")
    guide.get_by_role("button", name="暂时跳过，暂停并关闭首次使用引导", exact=True).click()
    guide.wait_for(state="hidden")
    if opened_by_user:
        page.wait_for_function("document.activeElement?.matches('[data-fusion-help]')")


def check_menu_text(menu) -> dict[str, object]:
    """Shared production menus must retain readable labels, wrapping and caption hierarchy."""
    result = menu.evaluate("""node => {
      const font = n => parseFloat(getComputedStyle(n).fontSize);
      const visible = n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden';
      return {overflow:node.scrollWidth>node.clientWidth+1,
        labels:[...node.querySelectorAll('.space-rail-item,.space-section-button b,[role=option] b,[role=menuitem],.stitch-menu-popover button')].filter(visible).map(font),
        captions:[...node.querySelectorAll('.space-section-button small,[role=option] small')].filter(visible).map(font),
        rows:[...node.querySelectorAll('.space-section-button')].filter(visible).map(n=>{
          const b=n.querySelector('b').getBoundingClientRect(),s=n.querySelector('small').getBoundingClientRect();return s.y>=b.bottom-1;})};
    }""")
    assert not result['overflow'], result
    assert result['labels'] and min(result['labels']) >= 14, result
    assert not result['captions'] or min(result['captions']) >= 13, result
    assert all(result['rows']), result
    return result


def check_business_controls(page) -> dict[str, object]:
    """Detect nested content that clips actions despite a fitting outer Dock panel."""
    result = page.locator('.app-center').evaluate("""node => {
      const bounds=node.getBoundingClientRect();
      const clipped=[...node.querySelectorAll('.space-view button')]
        .filter(n=>n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden')
        .map(n=>{const r=n.getBoundingClientRect();return {label:n.getAttribute('aria-label')||n.innerText,
          x:r.x,right:r.right,y:r.y,bottom:r.bottom};})
        .filter(r=>r.bottom>bounds.y&&r.y<bounds.bottom&&(r.x<bounds.x-1||r.right>bounds.right+1));
      return {width:node.clientWidth,scrollWidth:node.scrollWidth,clipped};
    }""")
    assert result['scrollWidth'] <= result['width'] + 1, result
    assert not result['clipped'], result
    return result


def check_settings_menu(page) -> list[dict[str, object]]:
    """Require the settings dialog to paint above content, rather than only fit its bounds."""
    popup = page.get_by_role("dialog", name="界面与工具")
    popup.wait_for(state='visible')
    # Let the open transition settle; a control measured mid-animation can report a
    # box the hit test no longer agrees with.
    page.wait_for_timeout(250)
    controls = popup.locator('select,button').all()
    assert controls, 'settings dialog lacks controls'
    for node in controls:
        if node.is_visible():
            node.scroll_into_view_if_needed()
    boxes = [visible_control_box(node) for node in controls]
    assert all(box['reachable'] and box['width'] >= 24 and box['height'] >= 24
               and box['fontSize'] >= 14 for box in boxes), boxes
    return boxes


def check_sidebar_brand_identity(page, node, theme, viewport):
    """Verify both owner PNGs by bytes, decoded geometry and visible paint."""
    shell=page.locator('.app-shell[data-knowledge-sidebar="true"]')
    sidebar=bool(shell.count())
    collapsed=sidebar and shell.get_attribute("data-knowledge-rail-collapsed")=="true"
    name="AAOS-Icon.png" if collapsed else "AAOS-Lockup.png"
    asset=BRAND_ASSET_DIR/"brand"/name
    mark=node.evaluate("""async img=>{
      await img.decode();const bytes=await (await fetch(img.currentSrc)).arrayBuffer();
      const hash=await crypto.subtle.digest('SHA-256',bytes);
      const r=img.getBoundingClientRect(),s=getComputedStyle(img),side=img.closest('.fusion-knowledge-sidebar, .fusion-header').getBoundingClientRect();
      const scale=Math.min(r.width/img.naturalWidth,r.height/img.naturalHeight);
      const w=img.naturalWidth*scale,h=img.naturalHeight*scale,x=r.x+(r.width-w)/2,y=r.y+(r.height-h)/2;
      const clip={x:Math.floor(x),y:Math.floor(y),width:Math.ceil(x+w)-Math.floor(x),height:Math.ceil(y+h)-Math.floor(y)};
      const canvas=document.createElement('canvas');canvas.width=clip.width;canvas.height=clip.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(img,x-clip.x,y-clip.y,w,h);
      const layers=[img,img.parentElement,img.closest('button')].map(el=>{
        const css=getComputedStyle(el);
        return {background:css.backgroundColor,image:css.backgroundImage,shadow:css.boxShadow,
          filter:css.filter,opacity:css.opacity,blend:css.mixBlendMode,clip:css.clipPath,
          guarded:el.hasAttribute('data-aaos-backdrop-guard')||el.hasAttribute('data-aaos-wall-readable')};
      });
      return {layers,sha256:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''),
       decoded:[img.naturalWidth,img.naturalHeight],box:[r.width,r.height],fit:[w,h],clip,
       paint:[s.filter,s.opacity,s.mixBlendMode],
       reference:[...ctx.getImageData(0,0,canvas.width,canvas.height).data],
       contained:s.objectFit==='contain'&&s.objectPosition==='50% 50%'&&x>=side.left&&x+w<=side.right&&y>=side.top&&y+h<=side.bottom};
    }""")
    assert mark["sha256"]==sha256(asset.read_bytes()).hexdigest(),mark["sha256"]
    assert mark["decoded"]==([639,545] if collapsed else [1772,557]),mark["decoded"]
    assert mark["paint"]==["none","1","normal"],("altered silver artwork",theme,viewport,mark["paint"])
    assert mark["contained"] and min(mark["fit"])>=35,(theme,viewport,mark["box"],mark["fit"])
    # The owner chose the supplied transparent logo on the unmodified panel.
    # A colored backing or a theme filter must fail even if it improves contrast.
    clear={"background":"rgba(0, 0, 0, 0)","image":"none","shadow":"none","filter":"none",
           "opacity":"1","blend":"normal","clip":"none","guarded":False}
    assert mark["layers"]==[clear]*3,("brand layer altered",theme,viewport,mark["layers"])
    reference=mark.pop("reference")
    alpha=reference[3::4]
    painted=Image.open(BytesIO(page.screenshot(clip=mark["clip"],scale="css"))).convert("RGB")
    pixels=list(painted.getdata())
    assert len(pixels)==len(alpha)
    def luminance(rgb):
        values=[v/255 for v in rgb]
        linear=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in values]
        return sum(v*w for v,w in zip(linear,(.2126,.7152,.0722),strict=True))
    ink=[luminance(pixel) for pixel,opacity in zip(pixels,alpha,strict=True) if opacity>=200]
    background=[luminance(pixel) for pixel,opacity in zip(pixels,alpha,strict=True) if opacity==0]
    assert ink and background,"sidebar logo lacks opaque or transparent paint"
    backdrop=median(background)
    levels=sorted((median(ink),backdrop))
    mark["paint_contrast"]=(levels[1]+.05)/(levels[0]+.05)
    # Keep the previous mark-only measurements, including any unmet thresholds.
    # Ordinary text and controls still use their existing contrast gates.
    mark["legacy_contrast_met"]=mark["paint_contrast"]>=3
    mark["legacy_region_rows_met"]={}
    mark["opaque_color_error"]={}
    regions=[("emblem",0,1,0,1)] if collapsed else [("emblem",0,.36,0,1),("english",.38,1,0,.46),("chinese",.38,1,.46,1)]
    for name,left,right,top,bottom in regions:
        expected=set();visible=set()
        for i,(pixel,opacity) in enumerate(zip(pixels,alpha,strict=True)):
            y,x=divmod(i,painted.width)
            if opacity<160 or not left<=x/painted.width<=right or not top<=y/painted.height<=bottom:continue
            expected.add(y)
            level=luminance(pixel)
            if (max(level,backdrop)+.05)/(min(level,backdrop)+.05)>=3:visible.add(y)
        assert expected,("missing "+name+" artwork",theme,viewport)
        mark["legacy_region_rows_met"][name]=len(visible)>=math.ceil(len(expected)*.75)
        mark[name+"_visible_rows"]=len(visible)
        mark[name+"_expected_rows"]=len(expected)
        # Compare actual high-alpha pixels with the original PNG painted at its
        # contained size. Ignore the panel contribution near the soft edges.
        differences=[]
        for i,(pixel,opacity) in enumerate(zip(pixels,alpha,strict=True)):
            y,x=divmod(i,painted.width)
            if opacity>=240 and left<=x/painted.width<=right and top<=y/painted.height<=bottom:
                differences.append(max(abs(pixel[k]-reference[i*4+k]) for k in range(3)))
        assert differences,("no high-alpha "+name+" pixels",theme,viewport)
        mark["opaque_color_error"][name]=median(differences)
        assert median(differences)<=32,("altered or occluded "+name,theme,viewport,mark["opaque_color_error"])
    mark["legacy_mark_thresholds_met"]=mark["legacy_contrast_met"] and all(mark["legacy_region_rows_met"].values())
    return {"sidebar_mark":mark,"top_mark":mark} if sidebar else {"top_mark":mark}


def check_brand_identity(page, theme: str, viewport) -> dict[str, object]:
    """Read served artwork bytes, intrinsic ratio and painted contrast in the title bar."""
    svg = BRAND_ASSET_DIR / "brand" / "AAOS-2.svg"
    viewbox = [float(value) for value in ET.fromstring(svg.read_bytes()).attrib['viewBox'].split()]
    node = page.locator(".fusion-brand img")
    assert node.count() == 1 and node.is_visible(), viewport
    if page.locator('.app-shell[data-fusion-workspace]').count():
        return check_sidebar_brand_identity(page,node,theme,viewport)
    # Standalone legacy fixture checks the preserved vector and derivatives.
    mark = node.evaluate("""async img => {
        await img.decode();
        const bytes = await (await fetch(img.currentSrc)).arrayBuffer();
        const hash = await crypto.subtle.digest("SHA-256", bytes);
        const rect = img.getBoundingClientRect();
        return {sha256:Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,"0")).join(""),
          box:[rect.width,rect.height], decoded:[img.naturalWidth,img.naturalHeight]};
    }""")
    high_density = page.evaluate("matchMedia('(min-resolution: 3dppx)').matches")
    png = svg.with_name("AAOS-glass-4K.png" if high_density else "AAOS-glass.png")
    assert mark['sha256'] == sha256(png.read_bytes()).hexdigest(), mark
    assert mark['decoded'] == ([3840, 2160] if high_density else [592, 354]), mark
    size = (page.viewport_size["width"], page.viewport_size["height"])
    expected_width = max(236, min(272, size[0] * .17))
    assert abs(mark['box'][0] - expected_width) <= 1, mark
    assert abs(mark['box'][1] - expected_width * 158 / 592) <= 1, mark
    # Render the same uncropped source in the intended 592×158 painted frame.
    # The SVG is 592×354. Only transparent artboard margins may be cropped.
    assert viewbox == [0, 0, 592, 354], viewbox
    # Compare the served glass PNG against an independent raster of the SVG.
    raster = node.evaluate("""async (img, source) => {
      const vector = new Image();
      vector.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(source);
      await vector.decode();
      const r=img.getBoundingClientRect(), canvas=document.createElement('canvas');
      const clip={x:Math.floor(r.x),y:Math.floor(r.y),
        width:Math.ceil(r.right)-Math.floor(r.x),height:Math.ceil(r.bottom)-Math.floor(r.y)};
      canvas.width=clip.width;canvas.height=clip.height;
      const ctx=canvas.getContext('2d'), height=r.width*354/592;
      ctx.drawImage(vector,r.x-clip.x,r.y-clip.y+(r.height-height)*.46,r.width,height);
      return {clip,alpha:[...ctx.getImageData(0,0,canvas.width,canvas.height).data].filter((_,i)=>i%4===3)};
    }""", svg.read_text(encoding="utf-8"))
    alpha = raster['alpha']
    painted = Image.open(BytesIO(page.screenshot(clip=raster['clip'], scale='css'))).convert('RGB')
    pixel_at = painted.load()
    pixels = [pixel_at[x, y] for y in range(painted.height) for x in range(painted.width)]
    assert len(pixels) == len(alpha), (painted.size, len(alpha))
    def luminance(rgb):
        values = [v / 255 for v in rgb]
        linear = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in values]
        return sum(v * weight for v, weight in zip(linear, (.2126, .7152, .0722), strict=True))
    ink = [luminance(pixel) for pixel, opacity in zip(pixels, alpha, strict=True) if opacity >= 200]
    backdrop = [luminance(pixel) for pixel, opacity in zip(pixels, alpha, strict=True) if opacity == 0]
    assert ink and backdrop, ('SVG has no opaque paint or local backdrop', mark)
    levels = sorted((median(ink), median(backdrop)))
    mark['paint_contrast'] = (levels[1] + .05) / (levels[0] + .05)
    mark['intrinsic_viewbox'] = viewbox
    # Verify the three regions separately. A bright emblem cannot compensate
    # for either wordmark being clipped or rendered in the background colour.
    background = median(backdrop)
    clipped = []
    for name, left, right, top, bottom, required in (
        ("emblem", 0, .39, .06, .94, 25),
        ("english", .41, .96, .33, .54, 7),
        ("chinese", .41, .96, .56, .88, 11 if expected_width == 236 else 13),
    ):
        visible_rows = set()
        for i, (pixel, opacity) in enumerate(zip(pixels, alpha, strict=True)):
            y, x = divmod(i, painted.width)
            if opacity < 160 or not left <= x / painted.width <= right or not top <= y / painted.height <= bottom:
                continue
            level = luminance(pixel)
            if (max(background, level) + .05) / (min(background, level) + .05) >= 3:
                visible_rows.add(y)
        mark[name + "_visible_rows"] = len(visible_rows)
        if len(visible_rows) < required:
            clipped.append(name)
    if len(clipped) == 1:
        raise AssertionError(("clipped " + clipped[0].capitalize() + " wordmark", mark))
    assert mark["paint_contrast"] >= 3, (theme, viewport, mark)
    assert not clipped, ("clipped logo regions", clipped, mark)
    return {"top_mark": mark}


def navigate_ui_page(page, page_id: str) -> None:
    assert re.fullmatch(r"\d{2}", page_id), page_id
    fusion = page.locator('[data-fusion-workspace]')
    if fusion.count():
        rail = fusion.get_by_role('navigation', name='工作区入口', exact=True)
        selector = f'button[data-page-id="{page_id}"]'
        target = rail.locator(selector)
        drawer = page.get_by_role('dialog', name='产品导航', exact=True)
        if not target.count():
            if not rail.get_by_role("button", name="全部页面，打开产品导航", exact=True).is_visible():
                show_status_tools(page)
            rail.get_by_role('button', name='全部页面，打开产品导航', exact=True).click()
            drawer.wait_for(state='visible')
            pages = drawer.locator('details.fusion-all-pages')
            if pages.get_attribute('open') is None:
                pages.locator(':scope > summary').click()
            target = pages.locator(selector)
        assert target.count() == 1, ('missing or duplicate fusion route', page_id)
        target.click()
        drawer.wait_for(state='hidden')
        page.wait_for_function("""id => {
            const shell = document.querySelector('[data-fusion-workspace]');
            const identity = shell?.querySelector('main[aria-label="当前空间内容"] > [data-current-page-id]');
            return location.hash === '#page=' + id && shell?.dataset.cabinPage === id
                && identity?.dataset.currentPageId === id;
        }""", arg=page_id)
        return

    # Every deep link has a guarded application-menu route; the drawer deliberately
    # shows only the daily groups plus the active group's children.
    target = page.get_by_role('navigation', name='应用菜单', exact=True).locator(
        f'button[data-page-id="{page_id}"]')
    assert target.count() == 1, ('missing or duplicate menu route', page_id)
    if not target.is_visible():
        target.locator('xpath=ancestor::details').locator('summary').click()
    target.click()
    page.locator(f'[data-current-page-id="{page_id}"]').wait_for()


def select_ui_theme(page, theme: str) -> None:
    """Use the real masthead toggle without disturbing the current work surface."""
    assert theme in AAOS_THEME_IDS
    if page.locator("html").get_attribute("data-aaos-theme") != theme:
        page.get_by_role("button", name="切换到暗黑主题" if theme == "black" else "切换到纯白主题", exact=True).click()
    page.locator(f'html[data-aaos-theme="{theme}"]').wait_for()


def check_theme_restart(browser, page, viewport, problems):
    """Read an explicit black preference in a new browser context, not a live React tree."""
    assert page.locator("html").get_attribute("data-aaos-theme") == "white"
    select_ui_theme(page, "black")
    preference = "localStorage.getItem('aaos.ui.theme.v1')"
    assert page.evaluate(preference) == "black"
    cold = browser.new_context(**viewport_options(viewport), reduced_motion="reduce",
                               service_workers="block", storage_state=page.context.storage_state())
    try:
        cold.route("**/*", lambda route: route_fixture_request(route, problems))
        cold.route_web_socket("**/*", lambda websocket: None)
        restored = cold.new_page()
        restored.on("pageerror", lambda error: problems.append(f"theme-restart:{error}"))
        restored.on("console", lambda message: problems.append(f"theme-restart:{message.text}")
                    if message.type == "error" else None)
        restored.goto(URL, wait_until="networkidle")
        restored.locator(".app-shell[data-cabin-page]").wait_for()
        assert restored.evaluate(preference) == "black"
        assert restored.locator("html").get_attribute("data-aaos-theme") == "black"
        select_ui_theme(restored, "white")
        assert restored.evaluate(preference) == "white"
    finally:
        cold.close()
    return {"initial": "white", "persisted": "black", "cold_read": "black", "switched_back": "white"}


def check_navigation_drawer(page) -> dict[str, object]:
    trigger = page.get_by_role("button", name="全部页面，打开产品导航")
    if not trigger.is_visible() and page.locator("details.orbit-utilities").count():
        show_status_tools(page)
    if not trigger.is_visible():
        return {"state":"desktop-sidebar", "drawer_required":False}
    trigger.click()
    drawer = page.get_by_role("dialog", name="产品导航")
    drawer.wait_for()
    # Fusion exposes six daily destinations and separate settings. The full
    # drawer retains the original 22 identities and adds personal assets.
    expected = {"01", "02", "06", "05", "13", "15", "17", "19"}
    if page.locator('[data-fusion-workspace]').count():
        expected = {"01", "23", "02", "06", "05", "13", "19"}
        assert drawer.get_by_role("button", name="全部能力与规划", exact=True).is_visible()
        rails = drawer.get_by_role('navigation', name='主空间导航', exact=True)
        daily = rails.locator('ul[aria-label="日常工作流"] button[data-page-id], ul[aria-label="固定入口"] button[data-page-id]')
        pages = drawer.locator('details.fusion-all-pages')
        assert pages.count() == 1
        pages.locator(':scope > summary').click()
        all_ids = pages.locator('button[data-page-id]:visible').evaluate_all(
            '(nodes) => nodes.map(node => node.dataset.pageId)')
        assert len(all_ids) == 23 and set(all_ids) == {f"{number:02}" for number in range(1, 24)}, all_ids
        assert pages.get_by_role("button", name="我的资源", exact=True).get_attribute("data-page-id") == "23"
    else:
        daily = drawer.locator('[data-page-id]')
    actual = daily.evaluate_all('(nodes) => nodes.map(node => node.dataset.pageId)')
    assert len(actual) == len(expected) and set(actual) == expected, actual
    assert page.evaluate("() => !!document.activeElement?.closest('[role=dialog]')"), "drawer autofocus escaped"
    page.keyboard.press("Shift+Tab")
    assert page.evaluate("() => !!document.activeElement?.closest('[role=dialog]')"), "drawer keyboard focus escaped"
    page.keyboard.press("Escape")
    drawer.wait_for(state="detached")
    page.wait_for_timeout(150)
    assert_nav_disclosure_focus(page, trigger)
    return {"state":"PASS", "drawer_required":True, "primary_entry_count":len(expected), "focus_trapped":True}

BRAND_ASSET_DIR = ROOT / "frontend" / "src" / "assets"


HANDSHAKE = {
    "product_id": "archeaxis-workspace",
    "product_name": "ArcheAxis Knowledge",
    "api_contract": "1.x",
    "backend_version": "browser-smoke",
    "source_commit": os.environ.get("GITHUB_SHA", "worktree"),
    "schema_version": 15,
    "runtime_mode": "browser-smoke",
    "workspace_id": "browser-smoke",
    "capabilities": [],
    "migration_state": "ready",
}


def api_payload(url: str) -> dict[str, object]:
    path = urlsplit(url).path
    if path == f"{API_PREFIX}/v1/system/handshake":
        return HANDSHAKE
    if path == f"{WORKSPACE_PREFIX}/api/v1/home":
        return {
            "release": {"version": "candidate", "status": "candidate", "public": False},
            "counts": {"research": {"candidate": 0}, "jobs": {"succeeded": 0}},
            "components": {"api": "available", "database": "available"},
            "capabilities": {"local_url_file_github_intake": "available"},
            "recent_activity": [],
        }
    if path == f"{WORKSPACE_PREFIX}/api/v1/activity":
        return {"items": [], "next_cursor": None}
    if path == f"{WORKSPACE_PREFIX}/api/delivery":
        return {"summary": {"jobs": 0, "outbox": {}, "receipts": {}}}
    if path == f"{WORKSPACE_PREFIX}/api/library":
        return {"items": []}
    if path == f"{WORKSPACE_PREFIX}/api/evidence/anchors":
        return {"count": 0, "items": [], "next_cursor": None}
    if path == f"{WORKSPACE_PREFIX}/api/evidence/bundles":
        return {"items": []}
    if path == f"{WORKSPACE_PREFIX}/api/research":
        return {"items": []}
    if path in {
        f"{WORKSPACE_PREFIX}/api/runtime/knowledge",
        f"{WORKSPACE_PREFIX}/api/runtime/candidates",
    }:
        return {"items": []}
    if path == f"{API_PREFIX}/v1/setup/status":
        return {
            "schema_version": "v1",
            "ready": True,
            "workspace_id": "browser-smoke",
            "workspace_root": "browser-smoke",
            "steps": [{"id": "paths_writable", "state": "ready", "message": "ready", "action_hint": ""}],
        }
    if path == f"{API_PREFIX}/v1/learning/review-queue":
        return {"due_count": 0, "due": []}
    if path == f"{WORKSPACE_PREFIX}/api/status":
        return {
            "schema_version": "v1",
            "observed_at": "2026-08-29T00:00:00Z",
            "release": {"version": "candidate", "status": "candidate", "public": False},
            "components": {},
            "migrations": {},
            "counts": {},
            "capabilities": {},
        }
    return {}


def _declared_tool(resource_id="ext.toolchains.nodejs-lts", name="nodejs-lts") -> str | None:
    """Resolve Node through the project's declared resource index, not an ambient PATH.

    This gate used to need `node` already on PATH, so it died with "Vite requires Node" on a
    host where the sanctioned interpreter exists only under the registered external root -
    the result depended on which shell or agent launched it.
    """
    index = ROOT / "config" / "environment" / "external-resources-index.json"
    if not index.is_file():
        return None
    try:
        document = json.loads(index.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None

    def walk(node: object):
        if isinstance(node, dict):
            if node.get("resource_id") == resource_id or node.get("name") == name:
                yield node
            for value in node.values():
                yield from walk(value)
        elif isinstance(node, list):
            for value in node:
                yield from walk(value)

    for row in walk(document):
        candidates = [row.get("resolved_absolute")]
        candidates += [
            entry.get("resolved")
            for entry in row.get("external_paths", [])
            if isinstance(entry, dict)
        ]
        for candidate in candidates:
            if candidate and Path(candidate).drive.upper() in {"E:","F:"}:
                raise RuntimeError("declared tool is on a protected drive")
            if candidate and Path(candidate).is_file():
                return str(candidate)
    return None

def _declared_node() -> str | None:
    return _declared_tool()


def start_vite(log_path: Path) -> tuple[subprocess.Popen[bytes], object]:
    log = log_path.open("wb")
    node = shutil.which("node") or _declared_node()
    frontend_root = ROOT / "frontend"
    vite = frontend_root / "node_modules" / "vite" / "bin" / "vite.js"
    if not node or not vite.is_file():
        log.close()
        raise RuntimeError(
            "Vite needs Node from PATH or the declared nodejs-lts toolchain "
            f"and frontend/node_modules/vite/bin/vite.js; node found: {bool(node)}; vite present: {vite.is_file()}"
        )
    # Run the Node server directly and apply the fixture-only config on every runner.
    config = log_path.parent / "a0-vite.config.mjs"
    config.write_text("import canonical from " + json.dumps((ROOT / "frontend/vite.config.ts").as_posix())
                      + ";\nexport default env=>{const c=canonical(env);return {...c,server:{...c.server,proxy:{},hmr:false,strictPort:true}}};\n", encoding="utf-8")
    command = [node, str(vite), "--config", str(config), "--host", "127.0.0.1", "--port", str(PORT), "--strictPort"]
    process = subprocess.Popen(
        command,
        cwd=frontend_root,
        stdout=log,
        stderr=subprocess.STDOUT,
    )
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if process.poll() is not None:
            log.flush()
            stop_vite(process, log)
            raise RuntimeError(f"Vite exited before readiness; inspect {log_path}")
        try:
            with urlopen(URL, timeout=1) as response:  # noqa: S310 - fixed loopback URL
                if response.status == 200:
                    return process, log
        except OSError:
            time.sleep(0.2)
    stop_vite(process, log)
    raise RuntimeError(f"Vite readiness timed out; inspect {log_path}")


def stop_vite(process: subprocess.Popen[bytes], log: object) -> None:
    if os.name == "nt":
        # The smoke runner starts Vite's Node process directly.  Prefer its
        # handle over taskkill, which can be blocked by an execution sandbox.
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            subprocess.run(
                ["taskkill.exe", "/PID", str(process.pid), "/T", "/F"],
                check=False,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            process.wait(timeout=5)
    else:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)
    log.close()


def source_revision() -> dict[str, object]:
    """Bind tracked, staged and untracked UI/gate sources without writing the index."""
    base_commit = subprocess.check_output(
        ["git", "rev-parse", "HEAD"], cwd=ROOT, text=True
    ).strip()
    diff = subprocess.check_output(["git", "diff", "HEAD", "--no-ext-diff", "--binary"], cwd=ROOT)
    paths = subprocess.check_output([
        "git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--",
        "frontend/src", "frontend/index.html", "frontend/public", "frontend/vite.config.ts", "frontend/package.json",
        "frontend/package-lock.json", "scripts/a0_browser_smoke.py", "scripts/browser_color.py",
    ], cwd=ROOT).decode("utf-8").split("\0")
    files = {}
    for name in sorted(set(paths) - {""}):
        path = ROOT / name
        if not path.exists():
            files[name] = None  # A tracked deletion is part of the tested tree.
            continue
        for ancestor in (path, *path.parents):
            if ancestor == ROOT:
                break
            if ancestor.is_symlink() or getattr(ancestor.lstat(), "st_file_attributes", 0) & 0x400:
                raise RuntimeError("A0 source reparse point: " + name)
        files[name] = sha256(path.read_bytes()).hexdigest()
    return {
        "base_commit": base_commit,
        "worktree_dirty": bool(diff) or bool(subprocess.check_output(
            ["git", "ls-files", "--others", "--exclude-standard", "frontend/src"], cwd=ROOT)),
        "worktree_diff_sha256": sha256(diff).hexdigest() if diff else None,
        "files": files,
        "source_tree_sha256": sha256(json.dumps(files, sort_keys=True).encode()).hexdigest(),
        "qualification": "local-worktree-candidate-not-exact-SHA-CI",
    }


def route_fixture_request(route: Route, problems: list[str]) -> None:
    """Only this run's loopback server can be reached; API calls never leave the fixture."""
    target = urlsplit(route.request.url)
    if target.scheme != "http" or target.hostname != "127.0.0.1" or target.port != PORT:
        problems.append("blocked-external-request:" + target.scheme + ":" + str(target.hostname))
        route.abort()
    elif target.path.startswith(f"{API_PREFIX}/") or target.path.startswith(f"{WORKSPACE_PREFIX}/api/"):
        route.fulfill(status=200, content_type="application/json", body=json.dumps(api_payload(route.request.url)))
    else:
        route.continue_()


HOST_BRIDGE_STUB_TEMPLATE = """
(() => {
  // Enough of a Tauri host for the formal surfaces to mount. The app decides it is on the desktop
  // host by the presence of `window.__TAURI__.core.invoke`, and the recovery contract decides
  // whether it shows the shell or the recovery screen; nothing here claims to be the native host.
  const bodies = {
    sources_list: { sources: __A0_SOURCES__ },
    documents_list: { documents: __A0_DOCUMENTS__, next_cursor: null, snapshot_count: __A0_DOCUMENTS__.length },
    learning_items: { items: [], count: 0 },
    capabilities_list: { capabilities: [] },
    anchors_list: { anchors: [] },
    source_original: __A0_ORIGINAL__,
    workspace_backups: { backups: [] },
    system_version: { runtime: "archeaxis-api", contract: "0.1.0-outline", schema_version: 1,
                      sqlite_version: "3.51.3" },
  };
  // A declared outage, not a silent one: the named operations answer with this status so the gate
  // can read what the surface claims when a Core read cannot be finished.
  const faults = __A0_FAULTS__;
  __A0_STATEFUL_DOCUMENTS__
  // Explicit SIMULATED journal: new desktop startup must read a valid Core
  // working-state contract. An absent fixture is not a product persistence ACK.
  const copyJournal=value=>JSON.parse(JSON.stringify(value));
  const emptyJournal=()=>({drafts:{},opened_documents:[],active_document:null,page_id:null,pending_original:null});
  let journal={schema:"archeaxis.ui-working-state/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",state_revision:0,
    state:emptyJournal(),draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
  async function journalHash(value) {
    const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
    return [...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,"0")).join("");
  }
  async function journalFixture(operation,payload) {
    if(operation==="ui_state_read")return {status:200,body:copyJournal(journal)};
    if(!["ui_state_write","ui_state_clear_saved","ui_state_recover"].includes(operation))return null;
    const body=payload.body;
    if(!body||body.workspace_id!==journal.workspace_id||body.restore_epoch!==journal.restore_epoch||body.state_revision!==journal.state_revision)
      return {status:409,body:{error:"UI_STATE_CONFLICT",workspace_id:journal.workspace_id,restore_epoch:journal.restore_epoch,state_revision:journal.state_revision}};
    if(operation==="ui_state_recover")return {status:409,body:{error:"NO_SIMULATED_RECOVERY_CANDIDATE"}};
    let state;
    if(operation==="ui_state_write") {
      state=copyJournal(body.state);
      if(journal.state.pending_original&&state.pending_original&&JSON.stringify(journal.state.pending_original)!==JSON.stringify(state.pending_original))return {status:422,body:{error:"FROZEN_ORIGINAL_CHANGED"}};
    } else {
      const draft=journal.state.drafts[body.document_id];
      const saved=window.__A0_DOCUMENT_FIXTURE__?.snapshot().find(doc=>doc.document_id===body.document_id);
      if(!draft||!saved||draft.base_version!==body.base_version||body.saved_version!==body.base_version+1||saved.version!==body.saved_version
        ||journal.draft_digests[body.document_id]!==body.content_sha256||JSON.stringify(saved.editor_json)!==JSON.stringify(draft.editor_json))return {status:409,body:{error:"SIMULATED_CLEAR_REFUSED"}};
      state=copyJournal(journal.state);delete state.drafts[body.document_id];
    }
    const digests={};for(const [id,draft] of Object.entries(state.drafts))digests[id]=await journalHash(JSON.stringify(draft.editor_json));
    journal={...journal,state_revision:journal.state_revision+1,state,draft_digests:digests,
      pending_document_id:state.pending_original?"doc_req_"+await journalHash(state.pending_original.create_request_id):null};
    return {status:200,body:copyJournal(journal)};
  }
  // Explicit empty synthetic batch history for the real P16 read-only control.
  // No folder bytes, registered batch, upload, conversion or real Core here.
  window.__A0_FOLDER_HISTORY_READS__=[];
  window.__TAURI__ = {
    core: {
      invoke: async (command, request) => {
        if (command === "recovery_status") {
          return { state: "ready", safe_mode: false, backend_available: true,
                   message: "browser smoke host", backups: [], external_dev: false };
        }
        if (command === "core_command") {
          const operation = request?.request?.operation;
          if (Object.prototype.hasOwnProperty.call(faults, operation)) {
            return { status: faults[operation], body: {} };
          }
          const journalAnswer=await journalFixture(operation,request?.request?.payload??{});
          if(journalAnswer)return journalAnswer;
          if(operation==="ingest_batches_list") {
            const payload=request?.request?.payload??{};
            if(payload.cursor)return {status:409,body:{error:"NO_SIMULATED_HISTORY_NEXT_PAGE"}};
            window.__A0_FOLDER_HISTORY_READS__.push(structuredClone(payload));
            return {status:200,body:{schema:"archeaxis.ingest-batches/v1",workspace_id:journal.workspace_id,
              restore_epoch:journal.restore_epoch,batches:[],next_cursor:null}};
          }
          if(operation==="source_jobs") {
            const sourceId=request?.request?.payload?.source_id;
            return bodies.sources_list.sources.some(source=>source.source_id===sourceId)
              ? {status:200,body:{source_id:sourceId,jobs:[],jobs_capped:false}}
              : {status:404,body:{error:"SOURCE_NOT_FOUND"}};
          }
          if (documentFixture) {
            const answer = await documentFixture(operation, request?.request?.payload ?? {});
            if (answer) return answer;
          }
          return { status: 200, body: bodies[operation] ?? {} };
        }
        return null;
      },
    },
  };
})();
"""

# The page re-hashes the returned bytes and refuses to open an original whose digest differs,
# so the fixture digest has to be the real one rather than a plausible-looking string.
A0_ORIGINAL_CONTENT = "YTAg6Zeo56aB5qC35p2/5Y6f5Lu277ya5LuF5L6b5a6/5Li75Zue6K+75a+86Iiq5bGC57qn5L2/55So"
A0_SOURCE = {
    "source_id": "src_a0_nav3",
    "source_revision": "sha256:de81c167a8e05757e6fba2e6",
    "sha256": "de81c167a8e05757e6fba2e6123703873fb3d4219cb3a3ef01b55af7cbfb471e",
    "original_name": "a0-nav3-sample.txt",
    "imported_at": "2026-10-08T00:00:00Z",
}
# One saved document, so `documents_list` answers non-empty while `document_get` is out of reach:
# the shape of a partial Core outage, which is the case a template list must not paper over.
A0_DOCUMENT_SUMMARY = {
    "document_id": "doc_a0_unreadable",
    "source_id": None,
    "source_revision": None,
    "title": "a0 读取失败样本",
    "version": 1,
    "content_sha256": A0_SOURCE["sha256"],
}


A0_STATEFUL_DOCUMENTS = r"""
  const current = new Map(), history = new Map(), calls = [];
  const copy = value => structuredClone(value);
  const text = node => node.text ?? (node.content ?? []).map(text).join("\n");
  async function makeDocument(id, title, editor, version) {
    editor = copy(editor);
    editor.content.forEach((node, ordinal) => {node.attrs = {...node.attrs, block_id:node.attrs?.block_id ?? `a0_p${ordinal + 1}`};});
    const projection = text(editor);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(editor)));
    return {document_id:id,source_id:null,source_revision:null,title,version,editor_json:copy(editor),
      text_projection:projection,content_sha256:[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,"0")).join(""),blocks:editor.content.map((node,ordinal)=>({block_id:node.attrs.block_id,kind:node.type,ordinal,node_json:copy(node),text_projection:text(node),codec_status:"known"}))};
  }
  function retain(doc) { current.set(doc.document_id,copy(doc)); history.set(`${doc.document_id}:${doc.version}`,copy(doc)); }
  const ready = Promise.all([1,2,3].map(async n => retain(await makeDocument(`a0_target_${n}`,
    `引用目标 ${n} · 独立历史正文`,{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:`绑定历史正文 ${n} v1`}]}]},1))));
  window.__A0_DOCUMENT_FIXTURE__ = {calls, snapshot:()=>copy([...current.values()]), advance:async()=>{
    await ready;
    for (const n of [1,2,3]) retain(await makeDocument(`a0_target_${n}`,`引用目标 ${n} · 独立历史正文`,
      {type:"doc",content:[{type:"paragraph",content:[{type:"text",text:`当前新正文 ${n} v2`}]}]},2));
  }};
  const documentFixture = async (operation,payload) => {
    await ready; calls.push({operation,payload:copy(payload)});
    if (operation === "documents_list") return {status:200,body:{documents:[...current.values()].map(d=>({
      document_id:d.document_id,source_id:d.source_id,source_revision:d.source_revision,title:d.title,version:d.version,content_sha256:d.content_sha256})),next_cursor:null,snapshot_count:current.size}};
    if (operation === "document_create") {
      const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(payload.body.create_request_id));
      const id="doc_req_"+[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,"0")).join("");
      if(current.has(id)) return {status:201,body:copy(current.get(id))};
      const doc=await makeDocument(id,payload.body.title,payload.body.editor_json,1); retain(doc);
      return {status:201,body:copy(doc)};
    }
    if (operation === "document_draft") {
      const prior=current.get(payload.document_id);
      if (!prior) return {status:404,body:{}};
      if (prior.version !== payload.body.expected_version) return {status:409,body:{}};
      const doc=await makeDocument(prior.document_id,prior.title,payload.body.editor_json,prior.version+1); retain(doc);
      return {status:200,body:copy(doc)};
    }
    if (operation === "document_get" || operation === "document_version") {
      const doc=operation === "document_get" ? current.get(payload.document_id) : history.get(`${payload.document_id}:${payload.version}`);
      return doc ? {status:200,body:copy(doc)} : {status:404,body:{}};
    }
    return null;
  };
"""


def host_bridge_stub(
    *,
    documents: list[dict[str, object]] | None = None,
    failing_operations: dict[str, int] | None = None,
    stateful_documents: bool = False,
    learning_focus_fixture: bool = False,
) -> str:
    import json

    fixture = HOST_BRIDGE_STUB_TEMPLATE
    if learning_focus_fixture:
        key="a0-focus-assessment-item"
        assessment={"item_key":key,"assessment_id":"a0-focus-assessment","knowledge_id":"a0-focus-accepted",
                    "knowledge_version":"a0-focus-accepted","question":"哪条固定证据支持结论？",
                    "content":"合成实验：两份独立记录一致。","source_id":None,"anchor_id":None,
                    "knowledge_state":{"knowledge_id":"a0-focus-accepted","status":"accepted","active":True,"currentness":"current"}}
        focus_bodies={
            "learning_items":{"items":[{"item_key":key,"display_title":"AAOS 聚焦模式实测题","next_review":"2020-01-01T00:00:00Z"}],"count":1},
            "assessment_get":assessment,
            "knowledge_get":{"knowledge_id":assessment["knowledge_id"],"status":"accepted","body":assessment["content"],"version":"1","source_id":None,"anchor_id":None},
            "learning_state":{"item_key":key,"learner":{"assessment":assessment,"references":[{"knowledge_id":assessment["knowledge_id"],"active":True}],"event_count":0,"correct_streak":0,"scheduled_events":0,"unscheduled_events":0},"machine":{"status":"not_recorded"}},
            "learning_history":{"item_key":key,"events":[]},
            "course_list":{"items":[],"next_cursor":None},
        }
        fixture=fixture.replace("    learning_items: { items: [], count: 0 },","    ..."+json.dumps(focus_bodies,ensure_ascii=False)+",",1)
    return (
        fixture.replace("__A0_SOURCES__", json.dumps([A0_SOURCE]))
        .replace("__A0_DOCUMENTS__", json.dumps(documents if documents is not None else []))
        .replace("__A0_FAULTS__", json.dumps(failing_operations or {}))
        .replace("__A0_STATEFUL_DOCUMENTS__", A0_STATEFUL_DOCUMENTS if stateful_documents else "const documentFixture = null;")
        .replace("__A0_ORIGINAL__", json.dumps({
            "source_id": A0_SOURCE["source_id"],
            "name": A0_SOURCE["original_name"],
            "media_type": "text/plain",
            "sha256": A0_SOURCE["sha256"],
            "content_base64": A0_ORIGINAL_CONTENT,
        }))
    )


TEMPLATE_SECTION_SELECTOR = "section[aria-label='学科模板工作区']"
LIVE_REGION_SELECTOR = (
    '[role="status"],[role="alert"],[role="log"],[role="timer"],[role="marquee"],'
    '[aria-live]:not([aria-live="off"])'
)
def template_catalog() -> tuple[list[str], list[str]]:
    """The discipline and template labels the page renders, read from the source it renders from.

    The gate must not pin 28: pinning the number keeps the gate green when a discipline is added
    to `disciplines.ts` and the `<select>` silently stops offering it.
    """
    source = (ROOT / "frontend" / "src" / "templates" / "disciplines.ts").read_text(encoding="utf-8")
    disciplines_block = source.split("export const DISCIPLINES", 1)[1].split("];", 1)[0]
    templates_block = source.split("export const TEMPLATES", 1)[1].split("] as const", 1)[0]

    def labels(block: str) -> list[str]:
        return re.findall(r'\{id:"[^"]+",name:"([^"]+)"', block)

    disciplines, templates = labels(disciplines_block), labels(templates_block)
    assert len(disciplines) == disciplines_block.count('{id:"'), (len(disciplines), disciplines_block.count('{id:"'))
    assert len(templates) == templates_block.count('{id:"'), (len(templates), templates_block.count('{id:"'))
    assert disciplines and templates, (disciplines, templates)
    return disciplines, templates


def live_region_texts(page, scope: str = "") -> list[str]:
    """Every region assistive tech would treat as live, optionally only those inside `scope`."""
    return page.evaluate(
        """({selector, scope}) => [...document.querySelectorAll(selector)]
          .filter((node) => !scope || Boolean(node.closest(scope)))
          .map((node) => node.textContent.trim())""",
        {"selector": LIVE_REGION_SELECTOR, "scope": scope},
    )



def read_navigation_levels(page) -> dict[str, object]:
    """UI-02 in a real layout engine: primary labels, secondary groups, tertiary object path."""
    reveal_product_navigation(page).click()
    drawer = page.get_by_role("dialog", name="产品导航")
    drawer.wait_for()
    # The icon span sits in the same button; only the label span carries text. Selecting the
    # label explicitly is what the requirement is about: a primary entry the user can read.
    # The children disclosure opens only on a child page; the primary and fixed entries are
    # always present, so open it before counting to measure every declared level.
    group = drawer.locator("details.space-rail-group")
    if group.count() == 1 and group.get_attribute("open") is None:
        group.locator("summary").click()
    labels = drawer.get_by_role("navigation", name="主空间导航").locator("[data-page-id]").evaluate_all(
        """nodes => nodes.map((node) => ({ text: node.textContent.trim(),
          width: node.getBoundingClientRect().width }))""")
    assert labels and all(entry["width"] > 8 for entry in labels), labels
    assert [entry["text"] for entry in labels] == [
        "工作台","我的资源","资料库","学习库","研究库","AI库","阅读与编辑",
        "导入导出与互通","版本、来源与历史","设置"
    ],labels
    assert drawer.get_by_role("button",name="全部能力与规划",exact=True).is_visible()
    pages=drawer.locator("details.fusion-all-pages")
    pages.locator(":scope > summary").click()
    graph=pages.get_by_role("button",name="双链与图谱",exact=True)
    assert graph.is_visible() and graph.get_attribute("data-page-id")=="04"
    pages.locator(":scope > summary").click()

    sections = drawer.locator("ul[aria-label='资料库对象导航'] button")
    section_count = sections.count()
    assert section_count == 4, section_count
    widths = [sections.nth(index).bounding_box()["width"] for index in range(section_count)]
    assert all(width > 60 for width in widths), widths

    sections.filter(has_text="来源锚点").first.click()
    page.wait_for_function("() => document.activeElement?.dataset?.section === 'anchors'", timeout=5000)
    focused = page.evaluate("() => document.activeElement?.dataset?.section ?? null")
    assert focused == "anchors", focused

    source_name = A0_SOURCE["original_name"]
    source_button = page.locator('.space-view[data-space-page="02"]').get_by_role(
        "button", name=f"打开原件 {source_name} · {A0_SOURCE['source_revision'][:12]}", exact=True)
    source_button.focus()
    assert source_button.get_attribute("aria-current") == "true", "source focus did not select the original"
    source_button.click()
    title = page.locator('.space-view[data-space-page="03"] .reader-original-title')
    current = title.get_by_role("heading", name=f"来源 {source_name}", exact=True)
    current.wait_for()
    title.get_by_text("系统与诊断", exact=True).click()
    # The object path is the tertiary level of the product navigation, so it lives in
    # that drawer rather than in the page frame.
    def drawer_trail() -> str:
        reveal_product_navigation(page).click()
        panel = page.get_by_role("dialog", name="产品导航")
        panel.wait_for()
        node = panel.locator("nav[aria-label='对象导航路径']")
        node.wait_for()
        text = node.inner_text()
        page.keyboard.press("Escape")
        panel.wait_for(state="detached")
        return text

    # The ordinary trail carries the source's display name and saved-version state.
    # Read the immutable identity through the actual diagnostics action instead.
    receipt_button = title.get_by_role("button", name="查看诊断：原件编号与版本详细信息", exact=True)
    receipt_button.wait_for()
    trail = drawer_trail()
    assert A0_SOURCE["original_name"] in trail and "来源原件" in trail and "已保存原件" in trail, trail
    assert A0_SOURCE["source_id"] not in trail and A0_SOURCE["source_revision"] not in trail, trail
    assert current.get_attribute("aria-current") == "true", "source selection was not retained"
    receipt_button.click()
    diagnostic = page.get_by_role("dialog", name="系统与诊断", exact=True)
    diagnostic.wait_for()
    payload = diagnostic.locator(".diagnostic-console-list details[open] pre")
    assert payload.count() == 1, "the selected source diagnostic payload is not unique"
    source_identity = json.loads(payload.inner_text())
    assert source_identity == {key: A0_SOURCE[key] for key in ("source_id", "source_revision", "sha256")}, source_identity
    diagnostic.get_by_role("button", name="关闭系统与诊断", exact=True).click()
    diagnostic.wait_for(state="detached")
    assert drawer_trail() == trail, "diagnostics changed the selected source"

    page.evaluate("location.hash = 'space=learning'")
    page.get_by_role("heading", name="学习").first.wait_for()
    reveal_product_navigation(page).click()
    learning_drawer = page.get_by_role("dialog", name="产品导航")
    learning_drawer.wait_for()
    assert learning_drawer.get_by_role("button", name="学习库", exact=True).count() == 1, "learning primary entry missing"
    page.keyboard.press("Escape")
    learning_drawer.wait_for(state="detached")
    return {
        "primary_label_count": len(labels),
        "secondary_section_count": section_count,
        "secondary_focused_region": focused,
        "tertiary_trail_display": trail,
        "tertiary_trail_identity": source_identity["source_id"],
        "tertiary_source_diagnostic": source_identity,
        "learning_primary_entry_present": True,
    }


def measure_geometry(page, bands: dict[str, str]) -> dict[str, object]:
    """Measure the named landmark bands the way the engine paints them.

    Two rules, learned the hard way:

    * A band's box is not what the user sees. A tall descendant of a scroll container keeps a
      `getBoundingClientRect` that runs past the container's edge while painting nothing there, so
      comparing raw boxes reports "stacking" for ordinary scrolling. Each band is therefore reduced
      to its visible box by intersecting with every clipping ancestor and with the viewport, and a
      pair only counts as overlapping if those visible boxes intersect and neither paints inside
      the other's own subtree.
    * Clipped is not the same as reachable. A band that is clipped by an ancestor which cannot
      scroll is invisible with no way back, which is worse than overlap - so every clipped band is
      checked against its nearest overflowing scroll ancestor, and one that cannot be scrolled into view is
      reported separately rather than passing as "no overlap".
    """
    return page.evaluate(
        """(selectors) => {
          const VISIBLE_OVERFLOW = 'visible';
          const box = (selector) => {
            const rect = document.querySelector(selector)?.getBoundingClientRect();
            return rect && {x:rect.x,y:rect.y,width:rect.width,height:rect.height,right:rect.right,bottom:rect.bottom};
          };
          const clipBox = (node) => {
            const rect = node.getBoundingClientRect();
            let box = {left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom};
            // A fixed-position band is out of flow: ancestor overflow does not clip it, so
            // intersecting its ancestors would report a real painted overlap as "no overlap".
            if (getComputedStyle(node).position === 'fixed') {
              return {left: Math.max(box.left, 0), top: Math.max(box.top, 0),
                      right: Math.min(box.right, window.innerWidth),
                      bottom: Math.min(box.bottom, window.innerHeight)};
            }
            let ancestor = node.parentElement;
            while (ancestor) {
              const style = getComputedStyle(ancestor);
              if (style.overflowY !== VISIBLE_OVERFLOW || style.overflowX !== VISIBLE_OVERFLOW) {
                const outer = ancestor.getBoundingClientRect();
                box.left = Math.max(box.left, outer.left);
                box.top = Math.max(box.top, outer.top);
                box.right = Math.min(box.right, outer.right);
                box.bottom = Math.min(box.bottom, outer.bottom);
              }
              if (style.position === 'fixed') break;
              ancestor = ancestor.parentElement;
            }
            box.left = Math.max(box.left, 0);
            box.top = Math.max(box.top, 0);
            box.right = Math.min(box.right, window.innerWidth);
            box.bottom = Math.min(box.bottom, window.innerHeight);
            return box;
          };
          const scrollAncestor = (node) => {
            let ancestor = node.parentElement;
            while (ancestor) {
              const style = getComputedStyle(ancestor);
              // An unconstrained auto wrapper grows with its content. Keep looking for
              // the bounded outer scroller instead of reporting that reachable content is lost.
              if (['auto', 'scroll'].includes(style.overflowY)
                  && ancestor.scrollHeight > ancestor.clientHeight) return ancestor;
              if (['hidden', 'clip'].includes(style.overflowY)) return null;
              ancestor = ancestor.parentElement;
            }
            return null;
          };
          const context = document.querySelector('.context-subnav');
          const bar = [...(document.querySelector('.stitch-window-tools')?.children ?? [])];
          const overlaps = [];
          for (let i = 0; i < bar.length; i++) for (let j = i + 1; j < bar.length; j++) {
            const a = clipBox(bar[i]), b = clipBox(bar[j]);
            const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (width > 1 && height > 1) {
              overlaps.push([bar[i].className || bar[i].tagName, bar[j].className || bar[j].tagName, +width.toFixed(1)]);
            }
          }
          const bands = {};
          const missingBands = [];
          for (const [name, selector] of Object.entries(selectors)) {
            const node = document.querySelector(selector);
            if (!node || getComputedStyle(node).display === 'none') {
              missingBands.push(name);
              continue;
            }
            const rect = node.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              bands[name] = {node, rect, visible: clipBox(node)};
            } else missingBands.push(name);
          }
          const contains = (outer, inner) => inner.left >= outer.left - 1
            && inner.top >= outer.top - 1
            && inner.right <= outer.right + 1 && inner.bottom <= outer.bottom + 1;
          const landmarkOverlaps = [];
          const names = Object.keys(bands).sort();
          for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
            const a = bands[names[i]], b = bands[names[j]];
            if (contains(a.visible, b.visible) || contains(b.visible, a.visible)) continue;
            const width = Math.min(a.visible.right, b.visible.right) - Math.max(a.visible.left, b.visible.left);
            const height = Math.min(a.visible.bottom, b.visible.bottom) - Math.max(a.visible.top, b.visible.top);
            if (width <= 2 || height <= 2) continue;
            // The boxes agree; record who actually paints at the crossing so a red names the
            // element to look at instead of a pair of numbers.
            const x = (Math.max(a.visible.left, b.visible.left) + Math.min(a.visible.right, b.visible.right)) / 2;
            const y = (Math.max(a.visible.top, b.visible.top) + Math.min(a.visible.bottom, b.visible.bottom)) / 2;
            const hit = document.elementFromPoint(x, y);
            landmarkOverlaps.push([names[i], names[j], +width.toFixed(1), +height.toFixed(1),
              hit ? `${hit.tagName}.${String(hit.className).slice(0, 32)}` : 'nothing']);
          }
          const clippedBands = names.filter((name) => bands[name].visible.right > window.innerWidth + 1
            || bands[name].visible.left < -1);
          const unreachableBands = [];
          for (const name of names) {
            const band = bands[name];
            const spilled = band.rect.bottom > band.visible.bottom + 1 || band.rect.right > band.visible.right + 1
              || band.rect.top < band.visible.top - 1;
            if (!spilled) continue;
            const scroller = scrollAncestor(band.node);
            if (!scroller || scroller.scrollHeight <= scroller.clientHeight) {
              unreachableBands.push([name, +band.rect.height.toFixed(1), +band.visible.bottom.toFixed(1)]);
            }
          }
          // The band box fitting its own slot says nothing about what is inside it: a landmark can
          // be the clipper, and then its own overflowing content is cut with no way back. That is
          // how a nav row ends mid-label under a dock while every rect still "fits".
          const unscrollableBands = [];
          for (const name of names) {
            const band = bands[name];
            const style = getComputedStyle(band.node);
            if (band.node.scrollHeight > band.node.clientHeight + 1
                && !['auto', 'scroll'].includes(style.overflowY)) {
              unscrollableBands.push([name, band.node.scrollHeight, band.node.clientHeight, style.overflowY]);
            }
          }
          const toolbar = document.querySelector('.stitch-window-tools');
          if (toolbar) {
            const style=getComputedStyle(toolbar);
            for (const [axis, scroll, client, mode] of [
              ["x",toolbar.scrollWidth,toolbar.clientWidth,style.overflowX],
              ["y",toolbar.scrollHeight,toolbar.clientHeight,style.overflowY]
            ]) {
              if (scroll > client + 1 && !['auto','scroll'].includes(mode))
                unscrollableBands.push(["status-tools-"+axis,scroll,client,mode]);
            }
          }
          const escapedChildren = [];
          for (const name of names) {
            const band = bands[name];
            const style = getComputedStyle(band.node);
            for (const child of band.node.children) {
              const rect = child.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) continue;
              // Compare painted child boxes. A band's own scrolling can recover clipped
              // children, but visible overflow still paints over neighbouring landmarks.
              const painted = clipBox(child);
              const spillX = painted.left < band.visible.left - 1 || painted.right > band.visible.right + 1;
              const spillY = painted.top < band.visible.top - 1 || painted.bottom > band.visible.bottom + 1;
              if ((spillX && !['auto', 'scroll'].includes(style.overflowX))
                  || (spillY && !['auto', 'scroll'].includes(style.overflowY))) {
                escapedChildren.push([name, child.className || child.tagName,
                  +rect.width.toFixed(1), +rect.height.toFixed(1)]);
              }
            }
          }
          return {
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            devicePixelRatio: window.devicePixelRatio,
            console: box(document.querySelector(".console-window") ? ".console-window" : ".app-shell"),
            expectedBands: Object.keys(selectors).sort(),
            rail: box('.fusion-rail'),
            dock: box('details.orbit-utilities > summary'),
            main: box('.app-center'),
            body: box('.app-body'),
            bodyPadding: (() => {const node=document.querySelector('.app-body');if(!node)return null;const s=getComputedStyle(node);
              return {left:parseFloat(s.paddingLeft),right:parseFloat(s.paddingRight),
                top:parseFloat(s.paddingTop),bottom:parseFloat(s.paddingBottom),gap:parseFloat(s.columnGap)||0};})(),
            sidebar: box('.fusion-knowledge-sidebar'),
            sidebarLayout: document.querySelector('.app-shell[data-knowledge-sidebar="true"]') !== null,
            header: box('.fusion-header'),
            applicationDock: box('.stitch-workspace-dock'),
            inspector: document.querySelectorAll('.inspector').length,
            context: Boolean(context) && getComputedStyle(context).display !== 'none',
            statusBarOverlaps: overlaps,
            landmarkOverlaps: landmarkOverlaps,
            clippedBands: clippedBands,
            missingBands: missingBands,
            unreachableBands: unreachableBands,
            unscrollableBands: unscrollableBands,
            escapedChildren: escapedChildren,
            landmarkCount: names.length,
            motionFast: getComputedStyle(document.documentElement).getPropertyValue('--ax-motion-fast').trim(),
          };
        }""",
        bands,
    )


def check_geometry(
    geometry: dict[str, object],
    *,
    width: int,
    height: int,
    scale: float,
    bands: dict[str, str],
) -> dict[str, object]:
    """Fail unless every declared band is present, none overlaps, and none escapes the viewport."""
    assert geometry["scrollWidth"] <= geometry["clientWidth"] <= width, geometry
    assert geometry["dock"]["bottom"] <= height + 0.5, geometry
    main = geometry["main"]
    assert geometry["header"]["bottom"] <= main["y"] + 1, geometry
    # SUP-055 ordinary desktop uses a real left column; legacy immersive
    # journeys can still use their explicitly scoped header shell.
    if geometry.get("sidebarLayout"):
        side = geometry["sidebar"]
        assert side and side["right"] <= main["x"] + 1, geometry
        assert geometry["rail"]["right"] <= side["right"] + 1, geometry
        assert geometry["rail"]["bottom"] <= height + 1, geometry
    else:
        assert geometry["rail"]["bottom"] <= main["y"] + 1, geometry
    assert main["width"] >= 280 and main["height"] > 100, geometry
    # The activity panel opens from the masthead. Its trigger stays above the
    # work area and its contents are checked separately while disclosed.
    assert geometry["dock"]["bottom"] <= geometry["header"]["bottom"] + 1, geometry
    assert geometry["body"]["bottom"] <= height + .5, geometry
    # The Stitch shell keeps one related-materials inspector beside the reading column; a second
    # copy would be the legacy surface leaking through, so the count is what the gate can mean.
    assert geometry["inspector"] <= 1, geometry
    if "context" in bands:
        assert geometry["context"], geometry
    assert geometry["devicePixelRatio"] == scale, geometry
    assert not geometry["statusBarOverlaps"], geometry
    assert not geometry["missingBands"], geometry
    assert geometry["landmarkCount"] == len(bands), geometry
    assert geometry["expectedBands"] == sorted(bands), geometry
    assert not geometry["landmarkOverlaps"], geometry
    assert not geometry["clippedBands"], geometry
    # A band that runs past its container is only acceptable if the container can bring it back:
    # clipped-and-unreachable would pass an overlap check while showing the user nothing.
    assert not geometry["unreachableBands"], geometry
    assert not geometry["unscrollableBands"], geometry
    assert not geometry["escapedChildren"], geometry
    assert geometry["motionFast"] == "0ms", geometry
    return geometry


def check_status_accessibility(page) -> dict[str, object]:
    """Rendered status text, targets and actual focus shadows, including alpha composition."""
    layout = page.evaluate("""() => {
      const bar = document.querySelector('.stitch-window-tools').getBoundingClientRect();
      const sidebar = document.querySelector('.app-shell[data-knowledge-sidebar="true"] .fusion-knowledge-sidebar');
      const utility = sidebar?.querySelector('.knowledge-rail-utilities');
      const pill = document.querySelector('details.orbit-utilities > summary') ?? document.querySelector('.stitch-connection-state');
      const rect = pill.getBoundingClientRect();
      const lines = [...pill.childNodes].filter(node=>node.nodeType===Node.TEXT_NODE && node.textContent.trim()).flatMap(node=>{
        const range=document.createRange(); range.selectNodeContents(node); return [...range.getClientRects()].map(r=>r.top);
      });
      return {lines: new Set(lines).size,
        spillsAboveBar: Math.max(0, bar.top - rect.top),
        spillsBelowBar: Math.max(0, rect.bottom - bar.bottom),
        controls: [...document.querySelectorAll('.stitch-window-tools > button, .stitch-window-tools .stitch-window-tool-settings, .fusion-knowledge-sidebar .knowledge-rail-utilities > button')]
          .filter(el => el.checkVisibility())
          .map(el => { const r = el.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
            const owner = utility?.contains(el) ? utility.getBoundingClientRect() : bar;
            return {location:utility?.contains(el) ? 'sidebar-utilities' : 'header', label: el.getAttribute('aria-label'), width: r.width, height: r.height,
              reachable: el.contains(hit), inBar: r.left >= owner.left && r.right <= owner.right
                && r.top >= owner.top && r.bottom <= owner.bottom}; })};
    }""")
    layout["viewport"] = page.viewport_size
    labels = {c["label"] for c in layout["controls"]}
    fusion = bool(page.locator("[data-fusion-workspace]").count())
    assert {"打开全局命令", "设置" if fusion else "界面与工具设置"} <= labels, layout
    sidebar = page.locator('.app-shell[data-knowledge-sidebar="true"]')
    if sidebar.count():
        assert [c["location"] for c in layout["controls"] if c["label"]=="设置"] == ["sidebar-utilities"], layout
        fold_label="展开主侧栏" if sidebar.get_attribute("data-knowledge-rail-collapsed")=="true" else "折叠主侧栏"
        assert len([c for c in layout["controls"] if c["label"]==fold_label]) == 1, layout
        assert page.get_by_role("button", name="设置", exact=True).count()==1, layout
    assert layout["lines"] == 1, layout
    assert layout["spillsAboveBar"] == layout["spillsBelowBar"] == 0, layout
    assert all(c["width"] >= 24 and c["height"] >= 24 and c["reachable"] and c["inBar"]
               for c in layout["controls"]), layout

    def contrast(a, b) -> float:
        def luminance(rgb):
            channels = [v / 255 for v in rgb]
            linear = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in channels]
            return sum(v * weight for v, weight in zip(linear, (0.2126, 0.7152, 0.0722), strict=True))
        levels = sorted((luminance(a), luminance(b)))
        return (levels[1] + 0.05) / (levels[0] + 0.05)

    focus = []
    page.keyboard.press("Tab")  # establish keyboard modality for :focus-visible
    controls = page.locator('.stitch-window-tools > button, .stitch-window-tools .stitch-window-tool-settings, .fusion-knowledge-sidebar .knowledge-rail-utilities > button')
    for index in range(controls.count()):
        control = controls.nth(index)
        # A quarantined diagnostic control is disabled and deliberately unreachable by
        # keyboard, so only live targets carry the focus-indicator requirement.
        if not control.is_visible() or not control.is_enabled():
            continue
        # Re-establish keyboard modality: earlier pointer activity can leave a
        # programmatic focus without a :focus-visible ring on some engines.
        # A programmatic focus can consume the keyboard modality before the engine
        # paints the ring, and a bar-edge control can be reached from only one tab
        # direction. Retry through real keyboard input in both directions; the
        # assertion below still requires a real :focus-visible ring and contrast.
        for attempt in range(2):
            page.keyboard.press("Tab")
            control.focus()
            page.wait_for_timeout(200)
            if control.evaluate("el => el.matches(':focus-visible')"):
                break
            if attempt == 0:
                page.keyboard.press("Tab")
                page.keyboard.press("Shift+Tab")
            else:
                page.keyboard.press("Shift+Tab")
                page.keyboard.press("Tab")
            page.wait_for_timeout(150)
        style = control.evaluate("""el => {
          const s = getComputedStyle(el);
          const barLayers=[];
          for(let parent=el.parentElement;parent;parent=parent.parentElement)
            barLayers.push({color:getComputedStyle(parent).backgroundColor,image:getComputedStyle(parent).backgroundImage});
          return {shadow: s.boxShadow, background: s.backgroundColor, barLayers,
            outline: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1
              ? {width: parseFloat(s.outlineWidth), color: s.outlineColor} : null,
            label: el.getAttribute('aria-label'), visible: el.matches(':focus-visible')};
        }""")
        # Transparent chrome inherits the shell surface. Bound unknown image pixels
        # with both black and white, then composite every ancestor in paint order.
        bars = [(0, 0, 0), (255, 255, 255)]
        for layer in reversed(style["barLayers"]):
            if layer["image"] != "none":
                bars = [(0, 0, 0), (255, 255, 255)]  # Images paint above their layer's background color.
            else:
                bars = [composite(layer["color"], base) for base in bars]
        backgrounds = [composite(style["background"], bar) for bar in bars]
        # Inset shadows are decorative and cannot stand in for an outer focus indicator.
        # A real outline is an equivalent indicator; only `outline: none` is ignored.
        outer = re.split(r",\s*(?![^()]*\))", style["shadow"])
        colors = [re.search(r"rgba?\([^)]*\)", shadow).group(0)
                  for shadow in outer if 'inset' not in shadow and re.search(r"rgba?\([^)]*\)", shadow)]
        if style.get("outline"):
            colors.append(style["outline"]["color"])
        ratios = [contrast(composite(color, bg), bg) for color in colors for bg in (*bars, *backgrounds)]
        # At least one ring must be visible. A faint decorative hairline can sit beside the real
        # indicator, so the strongest colour is what proves the control is findable.
        assert style["visible"] and ratios and max(ratios) >= 3, (style, ratios)
        focus.append({"label": style["label"], "contrast": max(ratios), "shadow": style["shadow"],
                      "outline": style.get("outline")})
    page.evaluate("document.activeElement.blur()")
    if fusion:
        utilities = page.locator("details.orbit-utilities")
        summary = utilities.locator(":scope > summary")
        summary.focus()
        page.keyboard.press("Enter")
        detailed = utilities.get_by_label("界面与工具设置", exact=True)
        detailed.wait_for(state="visible")
        expanded = utilities.locator(".stitch-connection-state[role=status]").evaluate("el=>{const r=el.getBoundingClientRect(), panel=el.parentElement.getBoundingClientRect(), text=document.createRange();text.selectNodeContents(el);return {lines:new Set([...text.getClientRects()].map(i=>i.top)).size, inside:r.top>=panel.top && r.bottom<=panel.bottom && r.left>=panel.left && r.right<=panel.right}}")
        assert expanded["lines"] == 1 and expanded["inside"], expanded
        detailed.focus()
        assert detailed.evaluate("el=>el===document.activeElement")
        page.keyboard.press("Escape")
        page.wait_for_function("() => !document.querySelector('details.orbit-utilities').open")
    return {**layout, "focus": focus}


def check_current_destination(page) -> dict[str, object]:
    """Distinguish current destination from hover and keyboard focus in actual paint styles."""
    rail = page.get_by_role("navigation", name="工作区入口", exact=True)
    sidebar = page.locator('.app-shell[data-knowledge-sidebar="true"]')
    all_current = rail.locator('button[aria-current="page"]')
    if sidebar.count():
        # In SUP-055 the real secondary directory is transported into the
        # primary rail. Its selected business object is independently current.
        # This gate runs on the workbench: both levels must be uniquely current.
        assert sidebar.get_attribute("data-cabin-page") == "01"
        current = rail.locator('.knowledge-primary-list button[data-nav-kind="primary"][aria-current="page"]')
        secondary = rail.locator('.knowledge-current-directory .aaos-sidebar-rail-carrier button[aria-current="page"]')
        current.wait_for()
        secondary.wait_for()
        assert current.count() == secondary.count() == 1 and all_current.count() == 2
        assert current.get_attribute("data-page-id") == "01"
        assert secondary.get_attribute("title") == "今日概览"
        secondary_target = visible_control_box(secondary)
        assert secondary_target["reachable"] and min(secondary_target["width"], secondary_target["height"]) >= 24, secondary_target
    else:
        current = all_current
        current.wait_for()
        assert current.count() == 1
    page.mouse.move(page.viewport_size["width"] - 2, page.viewport_size["height"] // 2)
    page.evaluate("document.activeElement.blur()")
    page.wait_for_function("""el => {
        return el.isConnected && !el.matches(':hover,:focus') && el.getAnimations().every(animation => animation.playState !== 'running');
    }""", arg=current.element_handle())
    style = current.evaluate("""el => {
      const s = getComputedStyle(el);
      return {text: s.color, surface: s.backgroundColor, edge: s.borderTopColor,
        edgeWidth: parseFloat(s.borderTopWidth), edgeStyle: s.borderTopStyle,
        rail: getComputedStyle(el.closest('nav')).backgroundColor};
    }""")

    def luminance(css: str) -> float:
        match = re.fullmatch(r"rgb\((\d+), (\d+), (\d+)\)", css)
        assert match, ("expected an opaque theme color", css)
        channels = [int(value) / 255 for value in match.groups()]
        return sum((v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) * w
                   for v, w in zip(channels, (.2126, .7152, .0722), strict=True))

    def ratio(a: str, b: str) -> float:
        low, high = sorted((luminance(a), luminance(b)))
        return (high + .05) / (low + .05)

    if page.locator('.app-shell[data-knowledge-sidebar="true"]').count():
        assert current.count()==1 and current.get_attribute("data-nav-kind")=="primary", style
        assert not rail.locator(".aaos-nav-lens:visible").count(), "obsolete header lens leaked into sidebar"
        assert current.evaluate("el=>Number(getComputedStyle(el).fontWeight)") >= 600
        box=current.bounding_box()
        icon=current.locator("svg").first.bounding_box()
        assert box and icon and min(icon["width"],icon["height"])>=16
        shot=Image.open(BytesIO(page.screenshot(scale="css"))).convert("RGB")
        def rgb(x,y):
            return "rgb(%d, %d, %d)" % shot.getpixel((round(x),round(y)))
        x=box["x"]+box["width"]*.8
        fill=rgb(x,box["y"]+box["height"]/2)
        top=rgb(x,box["y"]+8)
        text=min(ratio(style["text"],fill),ratio(style["text"],top))
        icon_fill=rgb(icon["x"]+icon["width"]+2,icon["y"]+icon["height"]/2)
        pixels=[rgb(x,y) for x in range(round(icon["x"]),round(icon["x"]+icon["width"]))
                 for y in range(round(icon["y"]),round(icon["y"]+icon["height"]))]
        edge=sorted((ratio(pixel,icon_fill) for pixel in pixels),reverse=True)[11]
        other=rail.locator('.knowledge-primary-list button[data-nav-kind=primary]:not([aria-current="page"])').first
        inactive=other.evaluate("el=>({weight:Number(getComputedStyle(el).fontWeight),background:getComputedStyle(el).backgroundImage,shadow:getComputedStyle(el).boxShadow})")
        selected=current.evaluate("el=>({weight:Number(getComputedStyle(el).fontWeight),background:getComputedStyle(el).backgroundImage,shadow:getComputedStyle(el).boxShadow})")
        assert selected["weight"]>inactive["weight"] and (selected["background"]!=inactive["background"] or selected["shadow"]!=inactive["shadow"]), (selected,inactive)
        style.update({"surface":fill,"rendered_persistent_cue":"sidebar selected row, semibold label and icon"})
    elif page.locator("[data-sideglass-authority]").count():
        # The current destination uses a shared sliding lens, coloured icon
        # and semibold label. The old per-button underline no longer exists.
        lens = rail.locator(".tide-areas > .aaos-nav-lens")
        lens.wait_for()
        box = current.bounding_box()
        assert box and all(abs(lens.bounding_box()[k]-v)<=1 for k,v in box.items()), box
        assert current.evaluate("el=>Number(getComputedStyle(el).fontWeight)") >= 600
        icon = current.locator("svg").first.bounding_box()
        assert icon and min(icon["width"],icon["height"])>=16
        shot = Image.open(BytesIO(page.screenshot(scale="css"))).convert("RGB")
        def rgb(x, y):
            return "rgb(%d, %d, %d)" % shot.getpixel((round(x),round(y)))
        x = box["x"] + box["width"]/2
        fill = rgb(x, box["y"] + box["height"] - 10)
        top = rgb(x, box["y"] + 10)
        text = min(ratio(style["text"],fill),ratio(style["text"],top))
        icon_fill = rgb(icon["x"]+icon["width"]+2,icon["y"]+icon["height"]/2)
        pixels = [rgb(x,y) for x in range(round(icon["x"]),round(icon["x"]+icon["width"]))
                  for y in range(round(icon["y"]),round(icon["y"]+icon["height"]))]
        edge = sorted((ratio(pixel,icon_fill) for pixel in pixels),reverse=True)[11]
        style.update({"surface":fill,"rendered_persistent_cue":"shared selection lens and icon"})
    elif current.locator(".tide-lens").count():
        # r6 paints the current state on a glass lens over a gradient, not on
        # the button itself. Read actual browser pixels for the persistent mark.
        box = current.bounding_box()
        assert box and box["width"] > 32 and box["height"] > 20, box
        shot = Image.open(BytesIO(page.screenshot())).convert("RGB")
        x = round(box["x"]+box["width"]/2)
        y = round(box["y"]+box["height"])
        rgb = lambda pos: "rgb(%d, %d, %d)" % shot.getpixel(pos)
        mark = rgb((x,y-4))
        fill = rgb((x,y-7))
        neighbor = rgb((x+12,y-4))
        top = rgb((x,round(box["y"])+7))
        text = min(ratio(style["text"],fill),ratio(style["text"],top))
        edge = min(ratio(mark,neighbor),ratio(mark,fill))
        cue = current.evaluate("e=>{const s=getComputedStyle(e,'::after');return {width:parseFloat(s.width),rule:parseFloat(s.borderBlockStartWidth)}}")
        assert cue["width"] >= 12 and cue["rule"] >= 2, cue
        style.update({"surface":fill,"rendered_persistent_cue":mark})
    else:
        text = ratio(style["text"], style["surface"])
        assert style["edgeWidth"] >= 1 and style["edgeStyle"] == "solid", style
        edge = min(ratio(style["edge"], style[key]) for key in ("rail", "surface"))
    assert text >= 4.5 and edge >= 3, (style, text, edge)
    for _ in range(30):
        page.keyboard.press("Tab")
        if current.evaluate("el => el === document.activeElement"): break
    focus = current.evaluate("""el => {
      const s = getComputedStyle(el);
      return {visible: el === document.activeElement && el.matches(':focus-visible'),
        color: s.outlineColor, width: parseFloat(s.outlineWidth), style: s.outlineStyle};
    }""")
    outline = ratio(focus["color"], style["surface"])
    assert focus["visible"] and focus["style"] == "solid" and focus["width"] >= 2 and outline >= 3, (focus, outline)
    page.evaluate("document.activeElement.blur()")
    return {"text_contrast": text, "current_edge_contrast": edge, "focus_contrast": outline, "paint": style}


def status_fault_selftest(page, width: int, height: int, scale: float) -> list[dict[str, object]]:
    """Prove the rendered gates reject injected defects and recover after removal."""
    results = []
    def geometry():
        dismiss_status_tools(page)
        return check_geometry(measure_geometry(page, CHROME_BANDS), width=width, height=height,
                              scale=scale, bands=CHROME_BANDS)
    faults = (
        ("status-child-overflow", '.stitch-window-tools', geometry),
        ("navigation-child-overflow", '.fusion-rail', geometry),
        ("pill-wrap", '.stitch-connection-state {white-space:normal!important;width:30px!important;overflow:visible!important}',
         lambda: check_status_accessibility(page)),
        ("compressed-target", '.command-trigger {width:13px!important;min-width:13px!important;max-width:13px!important;flex:0 0 13px!important;padding:0!important;border:0!important;box-sizing:border-box!important}', lambda: check_status_accessibility(page)),
        ("invisible-focus", '.stitch-window-tools button:focus-visible {outline:0!important;box-shadow:none!important}', lambda: check_status_accessibility(page)),
    )
    if page.locator('.app-shell[data-knowledge-sidebar="true"]').count():
        faults += (
            ("missing-sidebar-settings", '.fusion-knowledge-sidebar button[data-nav-kind=settings] {display:none!important}', lambda: check_status_accessibility(page)),
            ("compressed-sidebar-fold", '.fusion-knowledge-sidebar .knowledge-rail-collapse {max-width:13px!important;min-width:0!important}', lambda: check_status_accessibility(page)),
            ("invisible-sidebar-fold-focus", '.fusion-knowledge-sidebar .knowledge-rail-collapse:focus-visible {outline:0!important;box-shadow:none!important}', lambda: check_status_accessibility(page)),
        )
    for name, fault, checker in faults:
        if name.endswith('child-overflow'):
            page.evaluate("""selector => {
              const parent = document.querySelector(selector);
              parent.dataset.savedStyle = parent.getAttribute('style') || '';
              parent.style.overflow = 'visible';
              parent.style.position = 'relative';
              const el = document.createElement('div'); el.id = 'a0-injected-fault';
              el.style.cssText = 'position:absolute;left:10px;top:0;width:80px;height:100vh;background:red';
              parent.appendChild(el);
            }""", fault)
        else:
            page.evaluate("""css => { const el=document.createElement('style');
              el.id='a0-injected-fault'; el.textContent=css; document.head.appendChild(el); }""", fault)
        rejected = False
        try:
            checker()
        except AssertionError:
            rejected = True
        finally:
            dismiss_status_tools(page)
            page.evaluate("""() => {
              document.querySelector('#a0-injected-fault')?.remove();
              for (const el of document.querySelectorAll('[data-saved-style]')) {
                el.setAttribute('style', el.dataset.savedStyle); delete el.dataset.savedStyle;
              }
            }""")
        assert rejected, f'gate accepted injected {name}'
        checker()
        dismiss_status_tools(page)
        results.append({"fault": name, "injected": "FAIL", "removed": "PASS"})
    # Use the actual product labels, including the longer native-host states.
    source = (ROOT / 'frontend/src/components/StatusBar.tsx').read_text(encoding='utf-8')
    block = source.split('const BACKEND_LABELS:', 1)[1].split('};', 1)[0]
    labels = re.findall(r'\b\w+: "([^"]+)"', block, flags=re.MULTILINE)
    assert labels, 'backend labels missing from product source'
    original = page.locator('.stitch-connection-state').inner_text()
    try:
        for label in labels:
            page.locator('.stitch-connection-state').evaluate('(el, text) => el.textContent=text', label)
            check_status_accessibility(page)
            results.append({"backend_label": label, "status": "PASS"})
    finally:
        page.locator('.stitch-connection-state').evaluate('(el, text) => el.textContent=text', original)
    return results


def open_secondary_overlay_for_probe(page):
    """Use the actual secondary overlay on both shells without leaving SUP-055 folded."""
    shell = page.locator('.app-shell[data-knowledge-sidebar="true"]')
    restore_expanded = bool(shell.count() and shell.get_attribute("data-knowledge-rail-collapsed") != "true")
    if restore_expanded:
        carrier = shell.locator('.knowledge-current-directory .aaos-sidebar-rail-carrier')
        carrier.wait_for(state="visible")
        assert carrier.count() == 1
        fold = shell.get_by_role("button", name="折叠主侧栏", exact=True)
        assert fold.count() == 1
        fold.click()
    trigger = page.get_by_role("button", name="呼出左侧导航", exact=True)
    trigger.wait_for(state="visible")
    assert trigger.count() == 1 and trigger.get_attribute("aria-expanded") == "false"
    trigger.click()
    close = page.get_by_role("button", name="收起左侧导航", exact=True)
    close.wait_for(state="visible")
    assert close.count() == 1 and close.get_attribute("aria-expanded") == "true"
    return trigger, restore_expanded


def restore_secondary_probe_shell(page, restore_expanded):
    if not restore_expanded:
        return
    # A selected tab or explicit close must have closed the real overlay before
    # restoring its original expanded rail; later business checks use normal geometry.
    trigger = page.get_by_role("button", name="呼出左侧导航", exact=True)
    trigger.wait_for(state="visible")
    assert trigger.get_attribute("aria-expanded") == "false"
    shell = page.locator('.app-shell[data-knowledge-sidebar="true"]')
    expand = shell.get_by_role("button", name="展开主侧栏", exact=True)
    assert expand.count() == 1
    expand.click()
    carrier = shell.locator('.knowledge-current-directory .aaos-sidebar-rail-carrier')
    carrier.wait_for(state="visible")
    assert carrier.count() == 1 and not trigger.is_visible()


def open_library_page(
    browser,
    problems: list[str],
    *,
    stub: str,
    viewport: tuple[str, int, int, float],
) -> tuple[object, object]:
    """Open the resource page through the formal host rail and navigation drawer.

    The template probes each need their own browsing context (a faulted transport must not leak
    into the geometry run and back), so the shared set-up lives here rather than being copied.
    """
    context = browser.new_context(
        **viewport_options(viewport),
        reduced_motion="reduce",
        service_workers="block",
    )
    page = context.new_page()
    page.on("pageerror", lambda error: problems.append(f"canonical-pageerror:{error}"))
    page.on(
        "console",
        lambda message: problems.append(f"canonical-console:{message.text}")
        if message.type == "error" else None,
    )

    def route_api(route: Route) -> None:
        route_fixture_request(route, problems)

    context.add_init_script(stub)
    context.route("**/*", route_api)
    context.route_web_socket("**/*", lambda websocket: None)
    page.goto(URL, wait_until="networkidle")
    pause_first_use_guide(page)
    navigate_ui_page(page, "15")
    trigger, restore_expanded = open_secondary_overlay_for_probe(page)
    tabs = page.get_by_role("tablist", name="资源与模板工作区", exact=True)
    assert tabs.get_by_role("tab", name="接入来源与运行设置", exact=True).get_attribute("aria-selected") == "true"
    tabs.get_by_role("tab", name="学科模板", exact=True).click()
    page.locator(TEMPLATE_SECTION_SELECTOR).wait_for()
    trigger.wait_for(state="visible")
    restore_secondary_probe_shell(page, restore_expanded)
    return context, page


def read_template_surface(page, label: str) -> dict[str, object]:
    disciplines, templates = template_catalog()
    trigger, restore_expanded = open_secondary_overlay_for_probe(page)
    tab = page.get_by_role("tab", name="学科模板", exact=True)
    assert tab.get_attribute("aria-selected") == "true"
    tab.focus()
    page.keyboard.press("ArrowDown")
    other = page.get_by_role("tab", name="接入来源与运行设置", exact=True)
    page.wait_for_function("document.activeElement?.getAttribute('role') === 'tab' && document.activeElement?.textContent.includes('接入来源')")
    page.keyboard.press("Enter")
    if restore_expanded:
        trigger.wait_for(state="visible")
    if trigger.is_visible():
        trigger.click()
        other.focus()
    assert other.get_attribute("aria-selected") == "true"
    page.keyboard.press("ArrowUp")
    page.wait_for_function("document.activeElement?.textContent === '学科模板'")
    page.keyboard.press("Enter")
    if restore_expanded:
        trigger.wait_for(state="visible")
    if trigger.is_visible():
        trigger.click()
    assert tab.get_attribute("aria-selected") == "true"
    box = visible_control_box(tab)
    assert box["reachable"] and box["height"] >= 24, box
    page.get_by_role("button", name="收起左侧导航", exact=True).click()
    restore_secondary_probe_shell(page, restore_expanded)
    section = page.locator(TEMPLATE_SECTION_SELECTOR)
    section.first.wait_for(state="attached")
    assert section.count() == 1, section.count()
    rect = section.first.bounding_box()
    assert rect and rect["width"] > 200 and rect["height"] > 100, rect

    selects = page.evaluate(
        """(selector) => {
          const root = document.querySelector(selector);
          const read = {};
          for (const node of root.querySelectorAll(":scope > label")) {
            const select = node.querySelector("select");
            if (select) read[node.childNodes[0].textContent.trim()] = [...select.options].map(o => o.textContent.trim());
          }
          return read;
        }""",
        TEMPLATE_SECTION_SELECTOR,
    )
    assert selects.get("学科") == disciplines, selects.get("学科")
    assert selects.get("模板") == templates, selects.get("模板")

    buttons = page.evaluate(
        """(selector) => [...document.querySelectorAll(selector + " > button")].map((b) => ({
          text: b.textContent.trim(), width: +b.getBoundingClientRect().width.toFixed(1), disabled: b.disabled,
        }))""",
        TEMPLATE_SECTION_SELECTOR,
    )
    by_text = {entry["text"]: entry for entry in buttons}
    for name in ("创建学科对象", "重新读取模板集合"):
        assert name in by_text, sorted(by_text)
        assert by_text[name]["width"] > 60, by_text[name]
        assert by_text[name]["disabled"] is False, by_text[name]
    # No selection exists yet, so a save affordance here would advertise an action with no object.
    assert "保存模板属性与关系" not in by_text, by_text

    list_buttons = page.locator("nav[aria-label='已保存模板'] button")
    list_state = page.locator("nav[aria-label='已保存模板'] p")
    assert list_buttons.count() == 0, list_buttons.count()
    assert list_state.count() == 1, list_state.count()
    # Read once and reuse: the disclosure is collapsed below, so a later lookup would time out
    # against a detached element rather than report what the surface said.
    empty_state = list_state.first.inner_text()
    assert "尚无已保存的模板对象" in empty_state, empty_state
    assert list_state.first.get_attribute("role") is None, "the empty list speaks twice"
    text = section.first.inner_text()
    # The count line has to report the read it performed, not a plausible collection.
    assert "已读 0 份文档 · 0 份模板" in text and "结果可能不完整" not in text,text
    assert "无效模板属性不参与集合汇总" not in text, text
    assert live_region_texts(page, TEMPLATE_SECTION_SELECTOR) == [""], live_region_texts(page, TEMPLATE_SECTION_SELECTOR)

    shot = ARTIFACTS / f"canonical-host-templates-{label}.png"
    page.screenshot(path=str(shot), full_page=True)
    return {
        "viewport": label,
        "summary_box": box,
        "expanded_rect": rect,
        "discipline_option_count": len(disciplines),
        "template_options": templates,
        "section_buttons": by_text,
        "saved_template_rows": 0,
        "empty_state": empty_state,
        "screenshot": _recorded(shot),
    }


def read_template_roundtrip(browser, viewport, problems, theme="black") -> dict:
    """Real rendering and interaction over synthetic versioned document commands."""
    context, page = open_library_page(browser, problems, stub=host_bridge_stub(stateful_documents=True), viewport=viewport)
    page.set_default_timeout(8000)
    try:
        select_ui_theme(page, theme)
        section = page.locator(TEMPLATE_SECTION_SELECTOR)
        section.get_by_role("button", name="创建学科对象", exact=True).click()
        section.get_by_text("模板对象与属性已保存并完整读回；内容仍未评估。", exact=True).wait_for()
        for n in [1, 2, 3]:
            section.get_by_label("关系目标", exact=False).select_option(f"a0_target_{n}")
            section.get_by_label("目标块 ID（可空）", exact=True).fill("a0_p1" if n == 1 else "")
            section.get_by_role("button", name="加入版本绑定引用", exact=True).click()
            page.wait_for_function("n => document.querySelector('[aria-label=局部图谱]').children.length === n", arg=n)
        canvas = section.locator('[aria-label="引用式画布"]')
        def check_cards(stage):
            cards = canvas.evaluate("""node => [...node.children].map(card=>{const r=card.getBoundingClientRect();
              return {x:r.x,y:r.y,width:r.width,height:r.height,savedX:parseFloat(card.style.left),savedY:parseFloat(card.style.top)};})""")
            for i, a in enumerate(cards):
                for b in cards[i+1:]:
                    assert not (min(a['x']+a['width'],b['x']+b['width']) > max(a['x'],b['x'])
                                and min(a['y']+a['height'],b['y']+b['height']) > max(a['y'],b['y'])), (stage,"overlapping reference cards",cards)
            for button in canvas.locator("button").all():
                button.scroll_into_view_if_needed()
                assert button.evaluate("""node=>{const r=node.getBoundingClientRect();
                  const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
                  return r.width>=24 && r.height>=24 && (hit===node || node.contains(hit));}"""), (stage,button.inner_text())
            return cards
        check_cards("created")
        for _ in range(2):
            old=canvas.locator(":scope > div").nth(0).evaluate("node=>node.style.top")
            section.get_by_role("button", name="移动引用卡片 1", exact=True).click()
            page.wait_for_function("old=>document.querySelector('[aria-label=引用式画布]').children[0].style.top!==old",arg=old)
        check_cards("first card moved twice")
        for _ in range(12):
            old=canvas.locator(":scope > div").nth(2).evaluate("node=>node.style.top")
            section.get_by_role("button", name="移动引用卡片 3", exact=True).click()
            page.wait_for_function("old=>document.querySelector('[aria-label=引用式画布]').children[2].style.top!==old",arg=old)
        check_cards("last card moved twelve times")
        section.get_by_role("button", name="删除引用 3", exact=True).click()
        page.wait_for_function("() => document.querySelector('[aria-label=局部图谱]').children.length === 2")
        section.get_by_label("关系目标", exact=False).select_option("a0_target_3")
        section.get_by_role("button", name="加入版本绑定引用", exact=True).click()
        page.wait_for_function("() => document.querySelector('[aria-label=局部图谱]').children.length === 3")
        cards=check_cards("removed and added")
        page.evaluate("() => window.__A0_DOCUMENT_FIXTURE__.advance()")
        section.get_by_role("button", name="保存模板属性与关系", exact=True).click()
        section.get_by_text("模板对象与属性已保存并完整读回；内容仍未评估。", exact=True).wait_for()
        page.locator("nav[aria-label='已保存模板'] button").filter(has_text="· v2").wait_for()
        section.locator('[aria-label="局部图谱"] button').first.click()
        aside = section.locator('[aria-label="引用原文"]')
        aside.get_by_text("绑定历史正文 1 v1", exact=True).wait_for()
        assert "当前新正文" not in aside.inner_text(), aside.inner_text()
        _, restore_expanded = open_secondary_overlay_for_probe(page)
        page.get_by_role("tab", name="接入来源与运行设置").click()
        section.wait_for(state="hidden")
        restore_secondary_probe_shell(page, restore_expanded)
        _, restore_expanded = open_secondary_overlay_for_probe(page)
        page.get_by_role("tab", name="学科模板").click()
        restore_secondary_probe_shell(page, restore_expanded)
        page.locator("nav[aria-label='已保存模板'] button").filter(has_text="· v2").click()
        page.wait_for_function("() => document.querySelector('[aria-label=局部图谱]').children.length === 3")
        reloaded=check_cards("reloaded")
        assert [(r["savedX"],r["savedY"]) for r in cards] == [(r["savedX"],r["savedY"]) for r in reloaded], (cards,reloaded)
        audit = page.evaluate("() => ({calls:window.__A0_DOCUMENT_FIXTURE__.calls,documents:window.__A0_DOCUMENT_FIXTURE__.snapshot()})")
        writes=[call for call in audit['calls'] if call['operation'] in ('document_create','document_draft')]
        assert len(writes)==2, writes
        assert writes[1]['payload']['body']['expected_version']==1, writes
        saved=next(doc for doc in audit['documents'] if doc['document_id']==writes[1]['payload']['document_id'])
        refs=saved['editor_json']['attrs']['archeaxis_template']['references']
        assert len(refs)==3 and all(ref['version']==1 for ref in refs), refs
        assert refs[0]['block_id']=='a0_p1', refs
        assert [(r['x'],r['y']) for r in refs]==[(r['savedX'],r['savedY']) for r in reloaded], (refs,reloaded)
        return {"viewport":viewport[0],"theme":theme,"status":"PASS","cards":cards,
                "writes":len(writes),"saved_version":saved['version'],"references":refs,
                "rendering_evidence":"REAL","document_bridge_evidence":"SYNTHETIC"}
    except Exception:
        (ARTIFACTS / "template-roundtrip-failure.json").write_text(json.dumps({
            "text":page.locator("body").inner_text(),"problems":problems,
            "fixture":page.evaluate("() => window.__A0_DOCUMENT_FIXTURE__ ? {calls:window.__A0_DOCUMENT_FIXTURE__.calls,documents:window.__A0_DOCUMENT_FIXTURE__.snapshot()} : null")},ensure_ascii=False,indent=2),encoding="utf-8")
        page.screenshot(path=str(ARTIFACTS / "template-roundtrip-failure.png"),full_page=True)
        raise
    finally:
        context.close()


def read_template_failure(browser, problems: list[str]) -> dict[str, object]:
    """What the surface says when Core cannot finish the read - the only honest answer available.

    `documents_list` names one saved document and `document_get` answers 503 for it, which is a
    partial outage rather than an empty library. A list that then reads "no template objects yet"
    would be a fabricated negative, and a list that renders the document it never retrieved would
    be a fabricated positive.
    """
    context, page = open_library_page(
        browser,
        problems,
        stub=host_bridge_stub(
            documents=[A0_DOCUMENT_SUMMARY],
            failing_operations={"document_get": 503},
        ),
        viewport=DESKTOP_MATRIX[0],
    )
    try:
        section = page.locator(TEMPLATE_SECTION_SELECTOR)
        section.first.wait_for(state="attached")
        page.wait_for_timeout(400)
        assert section.first.get_by_text("模板对象读取失败，请重试。").count() == 1, section.first.inner_text()
        assert page.locator("nav[aria-label='已保存模板'] button").count() == 0, "an unretrieved object was listed"
        empty_state = page.locator("nav[aria-label='已保存模板'] p").first.inner_text()
        assert "当前集合是否为空未知" in empty_state and "已有草稿保留" in empty_state,empty_state
        assert "已读 0 份文档" not in section.first.inner_text(),section.first.inner_text()
        # One event, one region: the failure is announced from the launcher's own status element
        # and from nowhere else on the page.
        spoken = live_region_texts(page, TEMPLATE_SECTION_SELECTOR)
        assert spoken == ["模板对象读取失败，请重试。"], spoken
        assert live_region_texts(page).count("模板对象读取失败，请重试。") == 1, live_region_texts(page)
        shot = ARTIFACTS / f"canonical-host-templates-unreadable-{DESKTOP_MATRIX[0][0]}.png"
        page.screenshot(path=str(shot), full_page=True)
        return {
            "failure_message": "模板对象读取失败，请重试。",
            "listed_rows": 0,
            "empty_state": empty_state,
            "launcher_live_regions": spoken,
            "screenshot": _recorded(shot),
        }
    finally:
        context.close()


def visible_control_box(locator) -> dict[str, object]:
    """Intersect every clipping ancestor before asking which element receives a pointer."""
    return locator.evaluate("""node => {
      const r=node.getBoundingClientRect(), style=getComputedStyle(node);
      let left=Math.max(0,r.left),top=Math.max(0,r.top),right=Math.min(innerWidth,r.right),bottom=Math.min(innerHeight,r.bottom);
      let fixedEscapes=style.position==='fixed';
      for(let a=node.parentElement;a;a=a.parentElement){const s=getComputedStyle(a),b=a.getBoundingClientRect();
        const establishesFixed=s.transform!=='none'||s.perspective!=='none'||s.filter!=='none'
          ||/paint|layout|strict|content/.test(s.contain)||/transform|perspective|filter/.test(s.willChange);
        // Fixed menus escape ordinary scrolling ancestors; transformed/contained parents do clip them.
        if(fixedEscapes&&!establishesFixed)continue;
        fixedEscapes=false;
        const x=b.left+a.clientLeft,y=b.top+a.clientTop;
        if(/auto|scroll|hidden|clip/.test(s.overflowX)||/paint|strict|content/.test(s.contain)){left=Math.max(left,x);right=Math.min(right,x+a.clientWidth)}
        if(/auto|scroll|hidden|clip/.test(s.overflowY)||/paint|strict|content/.test(s.contain)){top=Math.max(top,y);bottom=Math.min(bottom,y+a.clientHeight)}
        if(s.position==='fixed')fixedEscapes=true;}
      const hit=document.elementFromPoint((left+right)/2,(top+bottom)/2);
      // A native control can receive the hit inside its user-agent shadow tree, which
      // Node.contains() does not traverse; the host element is still the same target.
      const root=hit&&hit.getRootNode?hit.getRootNode():null;
      const owner=root&&root.host?root.host:null;
      return {width:Math.max(0,right-left),height:Math.max(0,bottom-top),rawWidth:r.width,rawHeight:r.height,
        lineHeight:Number.isFinite(parseFloat(style.lineHeight)) ? parseFloat(style.lineHeight) : null,fontSize:parseFloat(style.fontSize),
        reachable:!!hit&&(hit===node||node.contains(hit)||(!!owner&&(owner===node||node.contains(owner)))),
        receiver:hit?.outerHTML?.slice(0,180),
        label:node.getAttribute('aria-label')||node.textContent};
    }""")


def show_status_tools(page):
    menu=page.locator("details.orbit-utilities")
    if menu.count() and not menu.evaluate("el=>el.open"):
        menu.locator(":scope > summary").click()
    page.locator("details.orbit-utilities[open] > div").wait_for(state="visible")
    return menu


def dismiss_status_tools(page):
    open_summary=page.locator("details.orbit-utilities[open] > summary")
    if open_summary.is_visible():
        open_summary.click()
    assert page.locator("details.orbit-utilities[open]").count()==0


def reveal_product_navigation(page):
    trigger=page.get_by_role("button",name="全部页面，打开产品导航",exact=True)
    if not trigger.is_visible():
        show_status_tools(page)
    return trigger


def assert_nav_disclosure_focus(page, trigger):
    menu=page.locator("details.orbit-utilities")
    restored=trigger if trigger.is_visible() else menu.locator(":scope > summary")
    assert restored.is_visible() and restored.evaluate("node=>node===document.activeElement"), "drawer did not restore reachable origin focus"


def check_top_navigation_actions(page, *, diagnostics_suspended: bool) -> None:
    """Check persistent settings and disclosure actions without treating them as one control."""
    tools = page.locator('.stitch-window-tools')
    menu = tools.locator('details.orbit-utilities')
    if menu.count():
        direct=page.get_by_role('button', name='设置', exact=True)
        assert direct.count()==1 and direct.is_visible() and direct.is_enabled()
        box=visible_control_box(direct)
        assert box['width']>=24 and box['height']>=24 and box['reachable'],box
        show_status_tools(page)
    try:
        settings = tools.get_by_label('界面与工具设置', exact=True)
        assert settings.count() == 1 and settings.is_visible() and settings.is_enabled(), 'settings action missing'
        diagnostic = tools.get_by_role('button', name='系统与诊断', exact=True)
        assert diagnostic.count() == 1 and diagnostic.is_visible(), 'diagnostic action missing'
        assert diagnostic.is_disabled() == diagnostics_suspended, 'diagnostic action state'
        recheck = tools.get_by_role('button', name='重新检查诊断连接', exact=True)
        assert recheck.count() == int(diagnostics_suspended), 'diagnostic recheck disagrees with quarantine'
        if diagnostics_suspended:
            assert recheck.is_visible() and recheck.is_enabled(), 'diagnostic recheck unavailable'
        actions=[settings,recheck if diagnostics_suspended else diagnostic]
        if menu.count():
            actions.append(page.get_by_role("button",name="全部页面，打开产品导航",exact=True))
        for action in actions:
            # A route change can still be returning focus from its dialog.
            # Require the disclosed control itself to receive a real trial click.
            action.click(trial=True)
            assert action.is_visible() and action.is_enabled()
            box=visible_control_box(action)
            assert box['width']>=24 and box['height']>=24 and box['reachable'],box
    finally:
        if menu.count() and menu.evaluate("el=>el.open"):
            menu.locator(":scope > summary").click()


def check_sidebar_settings_and_fold(page) -> dict:
    """SUP-055: prove actual bottom route, single fold and existing live secondary overlay."""
    shell=page.locator('.app-shell[data-knowledge-sidebar="true"]')
    assert shell.count()==1
    side=shell.locator('.fusion-knowledge-sidebar')
    primary=side.locator('.knowledge-primary-list')
    labels=primary.locator('button[data-nav-kind=primary],section[aria-label="协作与交接"] > button')
    assert labels.count()==7 and labels.evaluate_all("es=>es.map(e=>e.getAttribute('aria-label')||e.textContent.trim())")==["工作台","我的资源","资料库","学习库","研究库","AI库","协作"]
    assert shell.locator('.fusion-header button[data-nav-kind=primary]').count()==0
    settings=side.locator('.knowledge-rail-utilities > button[data-nav-kind=settings]')
    fold=side.locator('.knowledge-rail-utilities > button.knowledge-rail-collapse')
    assert page.get_by_role('button',name='设置',exact=True).count()==settings.count()==fold.count()==1
    assert settings.get_attribute('data-page-id')=='19'
    sb,fb=settings.bounding_box(),fold.bounding_box()
    assert sb and fb and abs(sb["y"]-fb["y"])<=2 and fb["x"]>=sb["x"]+sb["width"]-1,(sb,fb)
    for target in (settings,fold):
        target.click(trial=True)
        box=visible_control_box(target)
        assert box["reachable"] and min(box["width"],box["height"])>=24,box
    prior=shell.get_attribute('data-cabin-page')
    assert prior
    settings.click()
    shell.locator('[data-space-page="19"]').wait_for(state="visible")
    assert shell.get_attribute('data-cabin-page')=="19"
    navigate_ui_page(page,"02")
    shell.locator('[data-space-page="02"]').wait_for(state="visible")
    side.locator(".knowledge-current-directory .aaos-sidebar-rail-carrier").wait_for(state="visible")
    secondary=verify_secondary_overlay_identity(page)
    assert secondary.get("inline_secondary"),secondary
    navigate_ui_page(page,prior)
    shell.locator(f'[data-space-page="{prior}"]').wait_for(state="visible")
    return {"settings_route":"19","primary_count":labels.count(),"secondary":secondary}


def check_shell_pointer_targets(page, *, diagnostics_suspended: bool = False) -> list[dict[str, object]]:
    check_top_navigation_actions(page, diagnostics_suspended=diagnostics_suspended)
    assert page.get_by_role('button', name='打开全局命令', exact=True).is_visible()
    assert (page.get_by_role('button', name='全部页面，打开产品导航', exact=True, include_hidden=True).count()==1)
    targets=[]
    for node in page.locator('.fusion-header button,.fusion-rail button').all():
        if not node.is_visible():
            continue
        node.scroll_into_view_if_needed()
        box=visible_control_box(node)
        assert box['width'] >= 24 and box['height'] >= 24 and box['reachable'], box
        assert abs(box['height']-box['rawHeight']) <= 1 and abs(box['width']-box['rawWidth']) <= 1, box
        targets.append(box)
    assert len(targets) >= 7, targets
    return targets


def check_product_navigation_targets(page) -> dict[str, object]:
    trigger=page.get_by_role('button', name='全部页面，打开产品导航', exact=True)
    if not trigger.is_visible() and page.locator("details.orbit-utilities").count():
        show_status_tools(page)
    if not trigger.is_visible():
        return {'presentation':'sidebar', 'tested':False}
    entries=[]
    for target in ('01','23','02','06','05','13','15','17','19'):
        if not trigger.is_visible():
            show_status_tools(page)
        trigger.click()
        drawer=page.get_by_role('dialog', name='产品导航', exact=True)
        drawer.wait_for()
        drawer.evaluate("el=>Promise.all(el.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations!=Infinity).map(a=>a.finished.catch(()=>null)))")
        check_menu_text(drawer)
        node=drawer.get_by_role('navigation', name='主空间导航', exact=True).locator(f'[data-page-id="{target}"]')
        if not node.count() or not node.is_visible():
            pages=drawer.locator('details.fusion-all-pages')
            pages.locator(':scope > summary').click()
            node=pages.locator(f'[data-page-id="{target}"]')
        node.scroll_into_view_if_needed()
        box=visible_control_box(node)
        close=visible_control_box(drawer.get_by_role('button', name='关闭导航', exact=True))
        assert box['reachable'] and box['height'] >= 24 and box['width'] >= 24, box
        assert close['reachable'] and close['height'] >= 24, close
        node.click()
        drawer.wait_for(state='detached')
        page.locator(f'[data-current-page-id="{target}"]').wait_for()
        content = check_business_controls(page)
        entries.append({'page_id':target,'target':box,'close':close,'content':content})
    if not trigger.is_visible():
        show_status_tools(page)
    trigger.click()
    drawer=page.get_by_role('dialog', name='产品导航', exact=True)
    drawer.get_by_role('button', name='关闭导航', exact=True).click()
    drawer.wait_for(state='detached')
    page.wait_for_timeout(150)
    assert_nav_disclosure_focus(page, trigger)
    return {'presentation':'drawer','tested':True,'entries':entries,'close_restores_focus':True}


def wait_reader_fit(page) -> None:
    # Dockview's ResizeObserver must finish reflowing after the explicit rail toggle.
    # A timeout is a failure: a permanently clipped document never becomes acceptable.
    page.wait_for_function("""() => {
      const card=document.querySelector('.stitch-reader-document')?.getBoundingClientRect();
      const center=document.querySelector('.app-center')?.getBoundingClientRect();
      return card && center && card.left >= center.left && card.right <= center.right;
    }""")



def check_reader_batch_tools(page, reader, editor):
    """P03 fixed reading is retained; the one global folder owner is P16."""
    props=reader.get_by_role("button",name="属性与引用",exact=True)
    assert props.get_attribute("aria-expanded")=="false"
    owner=editor.element_handle()
    assert owner is not None and "绑定历史正文 1 v1" in editor.inner_text()
    before=page.evaluate("window.__A0_DOCUMENT_FIXTURE__.calls.length")
    # An ordinary document has no selected batch, even inside Properties.
    assert reader.locator("input[aria-label='选择文件夹']").count()==0
    assert reader.locator("details.reader-batch-tools").count()==0
    props.click()
    reader.locator(".stitch-reader-details").wait_for(state="visible")
    assert reader.locator("input[aria-label='选择文件夹']").count()==0
    assert reader.locator("details.reader-batch-tools").count()==0
    assert reader.get_by_role("button",name="读取历史批次",include_hidden=True).count()==0
    assert editor.evaluate("(node,old)=>node.isConnected && node===old",owner)
    props.click()
    assert props.get_attribute("aria-expanded")=="false"
    assert "绑定历史正文 1 v1" in editor.inner_text()
    # The original file-picker contract is tested at its real P16 owner;
    # no directory is chosen and no upload or conversion is sent.
    navigate_ui_page(page,"16")
    intake=page.get_by_role("region",name="导入、导出与互通",exact=True)
    batch=intake.locator("details.exchange-folder-import")
    batch.wait_for(state="visible")
    folder=batch.locator("input[aria-label='选择文件夹']")
    assert batch.count()==folder.count()==1
    assert folder.evaluate("(el,owner)=>el.closest('details')===owner",batch.element_handle())
    assert batch.get_attribute("open") is None and not folder.is_visible()
    batch.locator(":scope > summary").click()
    folder.wait_for(state="visible")
    assert folder.evaluate("el=>el.webkitdirectory && el.multiple")
    history=batch.get_by_role("button",name="读取历史批次",exact=True)
    history.wait_for(state="visible");history.scroll_into_view_if_needed()
    history_box=visible_control_box(history)
    assert history_box["reachable"] and history_box["height"]>=24,history_box
    history_before=page.evaluate("window.__A0_FOLDER_HISTORY_READS__.length")
    history.click()
    page.wait_for_function("count=>window.__A0_FOLDER_HISTORY_READS__.length===count+1",arg=history_before)
    page.wait_for_function("()=>[...document.querySelectorAll('.exchange-folder-import button')].some(n=>n.innerText==='读取历史批次'&&!n.disabled)")
    assert page.evaluate("window.__A0_FOLDER_HISTORY_READS__.at(-1)")=={}
    batch.locator(":scope > summary").click()
    folder.wait_for(state="hidden")
    assert batch.get_attribute("open") is None
    # Actual return to the same fixed reading scene; no arbitrary substitute,
    # and no claim the empty fixture restored a persisted real batch.
    navigate_ui_page(page,"03")
    reader.wait_for();editor.wait_for()
    assert "绑定历史正文 1 v1" in editor.inner_text()
    assert reader.locator("details.reader-batch-tools").count()==0
    no_writes=page.evaluate("start=>window.__A0_DOCUMENT_FIXTURE__.calls.slice(start).filter(c=>['source_import','ingest_batch_register','ingest_member_import','ingest_member_enqueue','ingest_member_relations_apply','job_execute','document_draft','document_create'].includes(c.operation))",arg=before)
    assert not no_writes,no_writes
    return {"hidden_by_default":True,"explicit_toggle_tested":True,"document_retained":True,
        "ordinary_reader_has_no_global_batch":True,"global_owner":"P16","history_control":history_box,
        "history_read":"EXPLICIT_EMPTY_SYNTHETIC_HISTORY","authored_writes":no_writes}


def read_semantic_reading(browser, viewport, problems, theme):
    """New 02/03 layout evidence, separate from the legacy import/template regression."""
    context, page = open_library_page(browser, problems,
        stub=host_bridge_stub(stateful_documents=True), viewport=viewport)
    try:
        label = viewport[0]
        select_ui_theme(page, theme)
        navigate_ui_page(page, "02")
        library = page.get_by_role("region", name="知识库文档视图", exact=True)
        library.wait_for()
        row = library.get_by_role("button", name="打开文档 引用目标 1 · 独立历史正文", exact=True)
        row.wait_for()
        library_targets = check_shell_pointer_targets(page)
        # Scroll the real nested surface before checking a row below the fold.
        row.scroll_into_view_if_needed()
        library_row = visible_control_box(row)
        library_shot = ARTIFACTS / f"semantic-library-{theme}-{label}.png"
        page.screenshot(path=str(library_shot), full_page=True)
        assert library_row["reachable"] and library_row["height"] >= 24, library_row
        row.click()
        reader = page.get_by_role("region", name="阅读与编辑文档视图", exact=True)
        reader.wait_for()
        editor = reader.get_by_role("textbox", name="文档草稿")
        editor.wait_for()
        assert "绑定历史正文 1 v1" in editor.inner_text()
        assert reader.locator("details.template-launcher").count() == 0
        assert reader.locator("input[aria-label='导入原件']").count() == 0
        # P16 owns file selection/history; ordinary P03 must not repeat it.
        # The actual return verifies the same fixed document.
        batch_proof=check_reader_batch_tools(page,reader,editor)
        properties = reader.get_by_role('button', name='属性与引用', exact=True)
        details_owner = reader.locator('.stitch-reader-details').element_handle()
        assert details_owner is not None and not reader.locator('.stitch-reader-details').is_visible()
        assert properties.get_attribute('aria-expanded') == 'false', 'reader details opened by default'
        properties.click()
        reader.locator('.stitch-reader-details').wait_for(state='visible')
        assert properties.get_attribute('aria-expanded') == 'true'
        assert details_owner.evaluate("node => node === document.querySelector('.stitch-reader-details')")
        calls = page.evaluate("() => window.__A0_DOCUMENT_FIXTURE__.calls")
        assert any(call["operation"] == "document_get" and
            call["payload"].get("document_id") == "a0_target_1" for call in calls), calls
        assert not any(call["operation"] == "document_draft" for call in calls), calls
        inspector = page.get_by_role("complementary", name="相关资料", exact=True)
        if not inspector.is_visible():
            show_status_tools(page)
            page.get_by_role("button", name="显示相关资料", exact=True).click()
        inspector.wait_for(state="visible")
        dismiss_status_tools(page)
        # Let the inspector finish its reveal and focus handoff before opening
        # the status disclosure again. A transient blur closes that disclosure.
        inspector.evaluate("""async node => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          await Promise.allSettled(node.getAnimations({subtree:true})
            .filter(a=>Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished));
        }""")
        wait_reader_fit(page)
        assert "引用目标 1" in inspector.inner_text()
        geometry = page.evaluate("""() => {
          const rect = selector => { const r=document.querySelector(selector).getBoundingClientRect();
            return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height}; };
          const center = document.querySelector('.stitch-reader-document').closest('.space-view');
          const style = getComputedStyle(center);
          const containerWidth = center.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          const console=document.querySelector(".console-window")||document.querySelector(".app-shell"), size=console.getBoundingClientRect();
          return {width:innerWidth,height:innerHeight,console_width:size.width,console_height:size.height,container_width:containerWidth,document:rect('.stitch-reader-document'),details:rect('.stitch-reader-details'),
            center:rect('.app-center'),body:rect('.app-body'),inspector:rect('.inspector'),
            body_padding:(()=>{const s=getComputedStyle(document.querySelector('.app-body'));
              return {left:parseFloat(s.paddingLeft),right:parseFloat(s.paddingRight),top:parseFloat(s.paddingTop),bottom:parseFloat(s.paddingBottom)};})(),
            scroll_width:document.documentElement.scrollWidth};
        }""")
        doc, details = geometry["document"], geometry["details"]
        assert doc["width"] > 100 and doc["right"] <= geometry["width"] + 1, geometry
        assert details["width"] > 100 and details["right"] <= geometry["width"] + 1, geometry
        # The inspector can change the layout inside the same application window.
        assert doc["right"] <= details["x"] or doc["bottom"] <= details["y"], geometry
        inspector_box = geometry["inspector"]
        assert inspector_box["width"] > 200 and inspector_box["right"] <= geometry["width"] + 1, geometry
        assert geometry["scroll_width"] <= geometry["width"], geometry
        geometry["shell_targets"] = check_shell_pointer_targets(page)
        geometry["library_targets"] = library_targets
        inspector.get_by_role("button", name="关闭相关资料", exact=True).scroll_into_view_if_needed()
        geometry["close_target"] = visible_control_box(inspector.get_by_role("button", name="关闭相关资料", exact=True))
        assert geometry["close_target"]["reachable"], geometry
        inspector.get_by_role("button", name="关闭相关资料", exact=True).click()
        assert inspector.count() == 0
        assert "绑定历史正文 1 v1" in editor.inner_text()
        properties.click()
        reader.locator('.stitch-reader-details').wait_for(state='hidden')
        assert properties.get_attribute('aria-expanded') == 'false'
        assert details_owner.evaluate("node => node === document.querySelector('.stitch-reader-details')")
        assert "绑定历史正文 1 v1" in editor.inner_text(), 'closing properties changed the document'
        show_status_tools(page)
        page.locator(".dock-layout-options > summary").scroll_into_view_if_needed()
        geometry["layout_target"] = visible_control_box(page.locator('.dock-layout-options > summary'))
        assert geometry["layout_target"]["reachable"], geometry
        page.locator('.dock-layout-options > summary').click()
        assert page.locator('.dock-layout-options').get_attribute('open') is not None
        page.locator('.dock-layout-options > summary').click()
        dismiss_status_tools(page)
        # Read the document after returning the available width to the main panel.
        wait_reader_fit(page)
        # Global chrome leaves a shorter reading viewport: use its actual scroll path,
        # retaining the complete paragraph, width, font and four-line visibility assertions.
        para = editor.locator("p").first
        para.scroll_into_view_if_needed()
        para.evaluate("el => el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})")
        geometry["paragraph"] = visible_control_box(editor.locator("p").first)
        geometry["reading_area"] = visible_control_box(editor)
        paragraph, area = geometry["paragraph"], geometry["reading_area"]
        assert paragraph["reachable"] and paragraph["height"] >= paragraph["lineHeight"] - 1, geometry
        assert abs(area["width"] - area["rawWidth"]) <= 1 and area["width"] >= 280, geometry
        assert abs(paragraph["width"] - paragraph["rawWidth"]) <= 1, geometry
        assert area["fontSize"] >= 17 and area["height"] >= min(4 * area["lineHeight"], area["rawHeight"]), geometry
        show_status_tools(page)
        page.get_by_role("button", name="显示相关资料", exact=True).click()
        inspector.wait_for(state="visible")
        dismiss_status_tools(page)
        assert "引用目标 1" in inspector.inner_text()
        # Check the actual rendered reference plane and shared controls, not
        # merely the existence of a CSS selector. The overlay/split owner may
        # differ at the two approved desktop sizes.
        reference=page.locator('.fusion-reference:has(.inspector)')
        material=reference.evaluate("""el => ({image:getComputedStyle(el).backgroundImage,
          color:getComputedStyle(el).backgroundColor, foreground:getComputedStyle(el).color,
          backdrop:getComputedStyle(el).backdropFilter})""")
        assert material["image"] != "none" or material["color"] not in ("transparent", "rgba(0, 0, 0, 0)"), material
        actions=inspector.locator('.inspector-actions button')
        assert actions.count() > 0 and actions.evaluate_all("nodes => nodes.every(n => n.classList.contains('aaos-button'))")
        if page.locator("html").get_attribute("data-aaos-surface-style")=="sideglass":
            assert actions.evaluate_all("nodes=>nodes.every(n => parseFloat(getComputedStyle(n).borderTopLeftRadius)>=12)"), "reference actions missing shared control radius"
            assert material["image"] != "none" and "blur(" in material["backdrop"], material
        extent=editor.evaluate("""el => {
          const r=el.getBoundingClientRect(), body=el.closest('.stitch-reader-body').getBoundingClientRect();
          return {height:r.height, bodyHeight:body.height, viewport:innerHeight};
        }""")
        geometry["editor_extent"]=extent
        assert extent["height"] >= min(extent["bodyHeight"]*.45,extent["viewport"]*.32)-2,extent
        geometry["reference_material"]=material
        reader_shot = ARTIFACTS / f"semantic-reader-{theme}-{label}.png"
        page.screenshot(path=str(reader_shot), full_page=True)
        geometry["status_accessibility"] = check_status_accessibility(page)

        return {"evidence":"SIMULATED_HOST_CORE_FIXTURE", "theme":theme,"viewport":label,
            "document_id":"a0_target_1","new_library":True,"new_reader":True,
            "batch_tools":batch_proof,
            "properties":{"hidden_by_default":True,"explicit_toggle_tested":True,"same_owner_retained":True},
            "geometry":geometry,"library_screenshot":_recorded(library_shot),
            "reader_screenshot":_recorded(reader_shot)}
    finally:
        context.close()


def split_dock_reader_stub() -> str:
    """Long immutable synthetic V1, only for the existing internal split case."""
    stub = host_bridge_stub(stateful_documents=True)
    seed = '{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:`绑定历史正文 ${n} v1`}]}]}'
    extension = ('{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:`绑定历史正文 ${n} v1`}]},'
                 '...(n===1?Array.from({length:14},(_,i)=>({type:"paragraph",'
                 'content:[{type:"text",text:`分屏长文实测 ${i+1}：`+"原固定版本的连续正文。".repeat(5)}]}))'
                 '.concat([{type:"paragraph",content:[{type:"text",text:"分屏固定正文末尾 · V1"}]}]):[])]}')
    assert stub.count(seed) == 1, "Independent split-reader V1 fixture changed"
    return stub.replace(seed, extension, 1)


SPLIT_DOCK_READER_GEOMETRY = """node => {
  const metric = el => {
    if(!el)return null;
    const r=el.getBoundingClientRect(), s=getComputedStyle(el);
    const left=parseFloat(s.paddingLeft), right=parseFloat(s.paddingRight);
    const contentLeft=r.left+el.clientLeft+left;
    const contentWidth=el.clientWidth-left-right;
    return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,
      paddingLeft:left,paddingRight:right,contentLeft,contentRight:contentLeft+contentWidth,contentWidth,
      clientWidth:el.clientWidth,clientHeight:el.clientHeight,scrollWidth:el.scrollWidth,
      scrollHeight:el.scrollHeight,scrollTop:el.scrollTop,overflowY:s.overflowY};
  };
  const workspace=node.querySelector('.stitch-reader-workspace'),spread=workspace?.querySelector(':scope > .stitch-reader-spread');
  const body=spread?.querySelector(':scope > [data-business-scroll-owner="reader-body"]');
  const document=body?.querySelector(':scope > .stitch-reader-document');
  const details=workspace?.querySelector(':scope > .stitch-reader-details');
  const inspector=details?.querySelector(':scope > [data-business-scroll-owner="reader-inspector"]:not([hidden])');
  const host=node.closest('.dock-business-host');
  return {windowWidth:innerWidth,reader:metric(node),workspace:metric(workspace),spread:metric(spread),
    body:metric(body),document:metric(document),details:metric(details),inspector:metric(inspector),
    host:metric(host),peerCount:workspace?.querySelectorAll(':scope > [data-business-glass-frame="peer"]').length??0,
    track:workspace?getComputedStyle(workspace).gridTemplateColumns:null};
}"""


def assert_split_dock_reader_geometry(g, window_width):
    """Preserve full-track reading inside actual frames, not a naked outer-width comparison."""
    assert all(g.get(name) for name in ("reader","workspace","spread","body","document","details","inspector","host","track")), g
    assert g["windowWidth"] == window_width and 220 <= g["reader"]["width"] < window_width, g
    assert g["peerCount"] == 2 and len(g["track"].split()) == 1, g
    assert abs(g["reader"]["contentWidth"] - g["workspace"]["width"]) <= 2, g
    for frame, owner in (("spread", "body"), ("details", "inspector")):
        peer, inner = g[frame], g[owner]
        expected_inset = max(12, min(20, window_width * .0125))
        assert abs(peer["paddingLeft"] - expected_inset) <= 1 and abs(peer["paddingRight"] - expected_inset) <= 1, g
        assert abs(g["workspace"]["contentWidth"] - peer["width"]) <= 2, g
        assert abs(peer["contentWidth"] - inner["width"]) <= 2, g
        assert inner["contentWidth"] >= 220 and inner["scrollWidth"] <= inner["clientWidth"] + 2, g
    assert abs(g["document"]["width"] - g["body"]["contentWidth"]) <= 2, g
    assert abs(g["document"]["x"] - g["body"]["contentLeft"]) <= 2 and abs(g["document"]["right"] - g["body"]["contentRight"]) <= 2, g
    # A long document's raw bottom legitimately exceeds its scroll viewport.
    # Both business peers must clip their own scroll owner, not overlap each other.
    for frame, owner in (("spread", "body"), ("details", "inspector")):
        peer, inner = g[frame], g[owner]
        assert peer["overflowY"] in ("clip", "hidden"), g
        assert inner["overflowY"] in ("auto", "scroll"), g
        assert inner["height"] > 0 and inner["clientHeight"] > 0, g
        assert inner["y"] >= peer["y"] - 1 and inner["bottom"] <= peer["bottom"] + 1, g
        assert 0 <= inner["scrollTop"] <= max(0, inner["scrollHeight"] - inner["clientHeight"]) + 1, g
    body, document, host = g["body"], g["document"], g["host"]
    assert body["scrollHeight"] > body["clientHeight"] + 1, g
    assert document["height"] > body["clientHeight"] and document["height"] <= body["scrollHeight"] + 2, g
    assert body["y"] - 1 <= document["y"] + body["scrollTop"], g
    assert document["bottom"] + body["scrollTop"] <= body["y"] + body["scrollHeight"] + 2, g
    assert g["details"]["y"] >= max(g["spread"]["bottom"], body["bottom"]) - 1, g
    assert host["overflowY"] in ("auto", "scroll") and host["scrollHeight"] > host["clientHeight"], g
    assert 0 <= host["scrollTop"] <= host["scrollHeight"] - host["clientHeight"] + 1, g


def read_split_dock_library(browser, problems, theme):
    """Exercise the user's split panels without changing the application window."""
    viewport = DESKTOP_MATRIX[0]
    context, page = open_library_page(browser, problems,
        stub=split_dock_reader_stub(), viewport=viewport)
    try:
        select_ui_theme(page, theme)
        navigate_ui_page(page, "02")
        # Match the native reopened layout with the real document inspector retained.
        page.get_by_role("region", name="知识库文档视图", exact=True).get_by_role("button",
            name="打开文档 引用目标 1 · 独立历史正文", exact=True).click()
        page.get_by_role("region", name="阅读与编辑文档视图", exact=True).wait_for()
        navigate_ui_page(page, "02")
        show_status_tools(page)
        page.locator("details.dock-layout-options > summary").click()
        page.get_by_role("button", name="左右分栏", exact=True).click()
        dismiss_status_tools(page)
        navigate_ui_page(page, "02")
        library = page.get_by_role("region", name="知识库文档视图", exact=True)
        library.wait_for()
        row = library.get_by_role("button", name="打开文档 引用目标 1 · 独立历史正文", exact=True)
        row.wait_for()
        geometry = library.evaluate("""node => {
          const box = el => { const r=el.getBoundingClientRect();
            return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width}; };
          const panel=node.querySelector('.sideglass-library-body'), style=getComputedStyle(panel);
          return {window_width:innerWidth,library:box(node),
            panel:box(panel), contentWidth:panel.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),
            results:box(node.querySelector('.stitch-library-results')),
            facets:box(node.querySelector('.stitch-library-filters'))};
        }""")
        library_shot = ARTIFACTS / f"split-dock-library-{theme}-{viewport[0]}.png"
        page.screenshot(path=str(library_shot), full_page=True)
        assert geometry["window_width"] == viewport[1], geometry
        assert 220 <= geometry["library"]["width"] < geometry["window_width"], geometry
        # Facets and results share one of the two panes.
        assert geometry["panel"]["width"] >= geometry["library"]["width"] - 2, geometry
        assert geometry["contentWidth"] >= 220, geometry
        assert abs(geometry["contentWidth"] - geometry["results"]["width"]) <= 2, geometry
        assert abs(geometry["facets"]["width"] - geometry["results"]["width"]) <= 2, geometry
        assert geometry["facets"]["bottom"] <= geometry["results"]["y"] + 1, geometry
        if __package__:
            from .probes.aaos01_grouped_owner_loop import GroupedUI
        else:
            from probes.aaos01_grouped_owner_loop import GroupedUI
        scroll_actions = []
        def wheel(_element, action, body):
            if action == "pointer_click":
                page.mouse.click(body["x"], body["y"])
                return
            assert action == "wheel", action
            page.mouse.move(body["x"], body["y"])
            page.mouse.wheel(body["deltaX"], body["deltaY"])
        control = GroupedUI(lambda script:page.evaluate("() => {"+script+"}"),
            lambda script:page.wait_for_function("() => {"+script+"}"),
            lambda using, selector:page.locator("xpath="+selector), wheel, scroll_actions)
        control.click_revealed_selector("//section[@aria-label='知识库文档视图']//button[@aria-label='打开文档 引用目标 1 · 独立历史正文']")
        reader = page.get_by_role("region", name="阅读与编辑文档视图", exact=True)
        editor = reader.get_by_role("textbox", name="文档草稿")
        editor.wait_for()
        # 点击文档后正文异步载入；先等实际正文出现再断言，避免载入竞态造成的假 FAIL。
        # 断言本身不放宽：正文未到达时这里的等待同样会超时失败。
        page.wait_for_function("""() => {
            const r = document.querySelector("[aria-label='阅读与编辑文档视图']");
            const e = r && r.querySelector("[role='textbox'][aria-label='文档草稿']");
            return !!e && e.innerText.includes("绑定历史正文 1 v1");
        }""", timeout=15000)
        assert "绑定历史正文 1 v1" in editor.inner_text()
        assert "分屏固定正文末尾 · V1" in editor.inner_text()
        saved_documents = page.evaluate("() => window.__A0_DOCUMENT_FIXTURE__.snapshot()")
        pinned = [doc for doc in saved_documents if doc["document_id"] == "a0_target_1"]
        assert len(pinned) == 1 and pinned[0]["version"] == 1 and pinned[0]["source_id"] is None
        assert len(pinned[0]["content_sha256"]) == 64
        editor_owner = editor.element_handle()
        assert editor_owner is not None
        properties = reader.get_by_role('button', name='属性与引用', exact=True)
        details_owner = reader.locator('.stitch-reader-details').element_handle()
        assert details_owner is not None and not reader.locator('.stitch-reader-details').is_visible()
        assert properties.get_attribute('aria-expanded') == 'false'
        properties.click()
        reader.locator('.stitch-reader-details').wait_for(state='visible')
        assert properties.get_attribute('aria-expanded') == 'true'
        assert details_owner.evaluate("node => node === document.querySelector('.stitch-reader-details')")
        reader_shot = ARTIFACTS / f"split-dock-reader-{theme}-{viewport[0]}.png"
        page.screenshot(path=str(reader_shot), full_page=True)
        reader_geometry = reader.evaluate(SPLIT_DOCK_READER_GEOMETRY)
        proof_path = ARTIFACTS / f"split-dock-reader-{theme}-{viewport[0]}-geometry.json"
        reach = {}
        def preserve_geometry():
            proof_path.write_text(json.dumps({"initial":reader_geometry,"reach":reach,
                "scroll_actions":scroll_actions},ensure_ascii=False,indent=2),encoding="utf-8")
        # Always keep the actual failed state before checking any new geometry.
        preserve_geometry()
        assert_split_dock_reader_geometry(reader_geometry, viewport[1])
        scope = "//section[@aria-label='阅读与编辑文档视图' and not(ancestor-or-self::*[@hidden])]"
        text_scope = scope+"//*[@role='textbox' and @aria-label='文档草稿']"
        head = text_scope+"//p[normalize-space(.)='绑定历史正文 1 v1']"
        tail = text_scope+"//p[normalize-space(.)='分屏固定正文末尾 · V1']"
        detail_head = scope+"//aside[@aria-label='内容详情']/h3[normalize-space(.)='内容详情']"
        detail_tail = scope+"//aside[@aria-label='内容详情']//summary[normalize-space(.)='围绕此文档提问']"
        for label, selector in (("document_first",head),("document_last",tail),
            ("properties_first",detail_head),("properties_last",detail_tail),("return_document",head)):
            before = len(scroll_actions)
            try:
                result = control.reveal_selector(selector)
                measured = visible_control_box(page.locator("xpath="+selector))
                state = reader.evaluate(SPLIT_DOCK_READER_GEOMETRY)
                reach[label] = {"hit":result,"target":measured,"geometry":state,
                    "trusted_wheels":sum(action["action"]=="trusted_wheel" for action in scroll_actions[before:])}
                assert result["ready"] and measured["reachable"], reach[label]
                assert measured["height"] >= min(24, measured["rawHeight"]) - 1, reach[label]
            finally:
                page.screenshot(path=str(ARTIFACTS / f"split-dock-reader-{theme}-{viewport[0]}-{label}.png"),full_page=True)
                preserve_geometry()
        assert reach["document_last"]["trusted_wheels"] > 0 and reach["return_document"]["trusted_wheels"] > 0, reach
        # Prove trusted wheels actually traversed the reader's own long-text scroll range
        # and the outer split host, not just a neighboring pane or visual hit alone.
        for stage in reach.values():
            assert_split_dock_reader_geometry(stage["geometry"], viewport[1])
        first, last, returned = (reach[label]["geometry"] for label in
                                 ("document_first", "document_last", "return_document"))
        assert last["body"]["scrollTop"] > first["body"]["scrollTop"] + 1, reach
        assert returned["body"]["scrollTop"] < last["body"]["scrollTop"] - 1, reach
        assert abs(returned["body"]["scrollTop"] - first["body"]["scrollTop"]) <= 1, reach
        host_positions = [stage["geometry"]["host"]["scrollTop"] for stage in reach.values()]
        assert max(host_positions) - min(host_positions) > 1, reach
        control.click_revealed_selector(scope+"//button[@aria-label='属性与引用']")
        reader.locator('.stitch-reader-details').wait_for(state='hidden')
        assert properties.get_attribute('aria-expanded') == 'false'
        assert details_owner.evaluate("node => node === document.querySelector('.stitch-reader-details')")
        assert editor.evaluate("(node,old)=>node===old&&node.isConnected",editor_owner)
        assert "绑定历史正文 1 v1" in editor.inner_text() and "分屏固定正文末尾 · V1" in editor.inner_text()
        assert page.evaluate("() => window.__A0_DOCUMENT_FIXTURE__.snapshot()") == saved_documents
        calls = page.evaluate("() => window.__A0_DOCUMENT_FIXTURE__.calls")
        assert any(call["operation"]=="document_get" and call["payload"].get("document_id")=="a0_target_1" for call in calls),calls
        assert not any(call["operation"] in {"document_draft","document_create","document_export",
            "source_import","ingest_batch_register","ingest_member_import","ingest_member_enqueue",
            "ingest_member_relations_apply","job_execute","material_question_create","material_question_answer",
            "conversation_send"} for call in calls), calls
        return {"evidence":"SIMULATED_HOST_CORE_FIXTURE", "theme":theme, "viewport":viewport[0],
            "library_geometry":geometry, "reader_geometry":reader_geometry,
            "properties":{"hidden_by_default":True,"explicit_toggle_tested":True,"same_owner_retained":True},
            "real_split_and_document_click":True, "document_id":"a0_target_1",
            "scroll_actions":scroll_actions,"reach":reach,"document_version":pinned[0]["version"],
            "document_sha256":pinned[0]["content_sha256"],"geometry_file":_recorded(proof_path),
            "library_screenshot":_recorded(library_shot), "reader_screenshot":_recorded(reader_shot)}
    finally:
        context.close()


def check_companion_panel(page):
    trigger = page.locator(".tide-companion-trigger")
    panel = page.locator(".fusion-companion")
    assert not panel.is_visible()
    trigger.press("Enter")
    panel.wait_for()
    page.wait_for_function("Boolean(document.activeElement?.closest('.fusion-companion'))")
    owner = panel.element_handle()
    settings = panel.get_by_role("button", name="知知设置", exact=True)
    settings.click()
    dialog = page.get_by_role("dialog", name="知知设置", exact=True)
    collapse = dialog.get_by_role("button", name="收起萌宠", exact=True)
    collapse.click()
    assert collapse.get_attribute("aria-pressed") == "true"
    dialog.get_by_role("button", name="关闭知知设置").click()
    dialog.wait_for(state="detached")
    page.locator(".fusion-companion .companion-character-header[data-character-view=avatar]").wait_for()
    page.keyboard.press("Escape")
    panel.wait_for(state="hidden")
    assert trigger.evaluate("el => el === document.activeElement")
    trigger.click()
    assert owner.evaluate("el => el === document.querySelector('.fusion-companion')")
    assert panel.locator(".companion-character-header").get_attribute("data-character-view") == "avatar"
    settings.click()
    assert collapse.get_attribute("aria-pressed") == "true"
    dialog.get_by_role("button", name="关闭知知设置").click()
    dialog.wait_for(state="detached")
    panel.get_by_role("button", name="收起伴学", exact=True).click()
    utility = page.locator("details.orbit-utilities")
    summary = utility.locator(":scope > summary")
    if not utility.evaluate("(node) => node.open"):
        summary.click()
    from_menu = utility.locator(".fusion-companion-trigger")
    from_menu.click()
    panel.wait_for()
    page.keyboard.press("Escape")
    panel.wait_for(state="hidden")
    target = from_menu if utility.evaluate("(node) => node.open") else summary
    assert target.evaluate("el => el === document.activeElement"), page.evaluate("""() => ({
        active: document.activeElement?.outerHTML?.slice(0,220),
        utilitiesOpen: document.querySelector('details.orbit-utilities')?.open
    })""")
    return {"ownership_retained": True, "keyboard_open_close": True,
            "presentation_retained": True, "utility_focus_retained": True}


def read_catalog_at_viewport(browser, viewport, problems):
    context, page = open_library_page(browser, problems, stub=host_bridge_stub(), viewport=viewport)
    try:
        return read_template_surface(page, viewport[0])
    finally:
        context.close()


def read_model_settings_surface(browser, viewport, problems):
    """Real P19 frontend with explicitly synthetic saved, non-executing profiles."""
    label, *_ = viewport
    model_config = {
        "schema":"archeaxis.model-configuration/v1", "workspace_id":"a"*32,
        "restore_epoch":"initial", "revision":7,
        "profiles":{
            "fixture-local":{"endpoint":"http://127.0.0.1:11434","protocol":"ollama",
                "model":"fixture-local","credential_ref":None,"max_tokens":512,"timeout_s":20},
            "fixture-cloud":{"endpoint":"https://fixture.invalid/v1","protocol":"openai-buffered",
                "model":"fixture-cloud","credential_ref":None,"max_tokens":512,"timeout_s":30}
        },
        "bindings":[{"purpose":"course","lane":"deep","profile_id":"fixture-local"}]
    }
    stub=host_bridge_stub().replace("    learning_items:", "    model_configuration_get: "
        +json.dumps(model_config)+",\n    learning_items:",1)
    context,page=open_library_page(browser,problems,stub=stub,viewport=viewport)
    try:
        select_ui_theme(page,"white")
        navigate_ui_page(page,"19")
        _, restore_expanded = open_secondary_overlay_for_probe(page)
        page.get_by_role("tab",name="模型与连接",exact=True).click()
        settings=page.get_by_role("region",name="产品模型与用途绑定",exact=True)
        settings.wait_for()
        restore_secondary_probe_shell(page, restore_expanded)
        settings.get_by_role("button",name="读取模型配置",exact=True).click()
        matrix=settings.get_by_role("table")
        matrix.wait_for()
        assert matrix.get_by_role("row").count()==20
        assert settings.get_by_role("heading",name="主模型",exact=True).is_visible()
        assert settings.get_by_role("button",name="保存配置与用途绑定",exact=True).is_disabled()
        directory=ARTIFACTS / f"model-settings-directory-white-{label}.png"
        settings.get_by_role("heading",name="配置目录",exact=True).scroll_into_view_if_needed()
        page.screenshot(path=str(directory))
        checks={}
        consent=settings.get_by_role("checkbox",name="允许本次固定合成文本推理，可能存在未知用量或费用",exact=True)
        consent.scroll_into_view_if_needed()
        assert not consent.is_checked()
        assert settings.get_by_role("button",name="验证固定文本推理",exact=True).is_disabled()
        consent_layout=consent.evaluate("""el=>{const r=el.getBoundingClientRect();
          const l=el.closest('label').getBoundingClientRect();
          return {width:r.width,height:r.height,labelHeight:l.height,labelWidth:l.width,
                  offset:r.left-l.left,topOffset:r.top-l.top};}""")
        assert 16<=consent_layout["width"]<=24 and 16<=consent_layout["height"]<=24,consent_layout
        assert consent_layout["labelHeight"]>=32 and consent_layout["offset"]<=12,consent_layout
        checks["consent_layout"]=consent_layout
        for name in ("学习课程 / 深度","科研分析 / 深度","检索重排 / 快速","本机语音识别","本机语音合成"):
            control=settings.get_by_role("combobox",name=name,exact=True)
            control.scroll_into_view_if_needed()
            box=visible_control_box(control)
            assert box["reachable"] and box["height"] >= 24 and box["width"] >= 72, (name,box)
            checks[name]=box
        main_shot=ARTIFACTS / f"model-settings-main-white-{label}.png"
        settings.get_by_role("heading",name="主模型",exact=True).evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
        page.screenshot(path=str(main_shot))
        matrix_shot=ARTIFACTS / f"model-settings-matrix-white-{label}.png"
        matrix.locator("thead").evaluate("el=>el.scrollIntoView({block:'start',behavior:'instant'})")
        page.screenshot(path=str(matrix_shot))
        audio_shot=ARTIFACTS / f"model-settings-matrix-audio-white-{label}.png"
        settings.get_by_role("combobox",name="本机语音识别",exact=True).evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
        page.screenshot(path=str(audio_shot))
        return {"evidence":"SIMULATED_HOST_CORE_FIXTURE","viewport":label,
                "model_config_revision":7,"read_only":True,"controls":checks,
                "directory":_recorded(directory),"main":_recorded(main_shot),
                "matrix":_recorded(matrix_shot),"audio_matrix":_recorded(audio_shot)}
    finally:
        context.close()


def canonical_host_surface(browser, problems):
    context, page = open_library_page(browser, problems, stub=host_bridge_stub(stateful_documents=True,learning_focus_fixture=True),
                                      viewport=DESKTOP_MATRIX[0])
    try:
        show_status_tools(page)
        page.locator('.stitch-connection-state[data-state="available"]').wait_for()
        dismiss_status_tools(page)
        check_shell_pointer_targets(page)
        show_status_tools(page)
        diagnostic = page.locator(".stitch-window-tools").get_by_role("button", name="系统与诊断", exact=True)
        diagnostic.click()
        dialog = page.get_by_role("dialog", name="系统与诊断", exact=True)
        dialog.get_by_role("button", name="关闭系统与诊断", exact=True).click()
        dialog.wait_for(state="detached")
        page.wait_for_function("document.activeElement?.matches('[data-diagnostic-trigger=true]')")
        navigation = check_product_navigation_targets(page)
        navigate_ui_page(page, "02")
        row = page.get_by_role("button", name="打开文档 引用目标 1 · 独立历史正文", exact=True)
        row.click()
        reader = page.get_by_role("region", name="阅读与编辑文档视图", exact=True)
        editor = reader.get_by_role("textbox", name="文档草稿")
        editor.wait_for()
        assert "绑定历史正文 1 v1" in editor.inner_text()
        batch_proof=check_reader_batch_tools(page,reader,editor)
        owner = editor.element_handle()
        for theme in AAOS_THEME_IDS:
            select_ui_theme(page, theme)
            assert owner.evaluate("el => el.isConnected") and "绑定历史正文 1 v1" in editor.inner_text()
        assert not any(call["operation"] == "document_draft" for call in page.evaluate("window.__A0_DOCUMENT_FIXTURE__.calls"))
        # Source-oriented compatibility entry still exposes original-file imports and the
        # immutable identity behind the selected object's display trail.
        page.evaluate("location.hash = 'space=library'")
        library = page.locator('.space-view[data-space-page="02"] .stitch-library-browser')
        library.get_by_role("heading", name="资料与知识", exact=True).wait_for()
        assert library.get_by_role("button", name="导入原件", exact=True).count() == 1
        assert page.locator('label.content-import[data-section="import"]').count() == 0
        library.get_by_role("button", name="导入原件", exact=True).click()
        intake = page.locator('.space-view[data-space-page="16"] .stitch-exchange-workspace')
        intake.get_by_role("heading", name="导入资料", exact=True).wait_for()
        assert intake.locator('.exchange-choose-file input[type="file"]').count() >= 1
        intake.get_by_role("button", name="返回资料库", exact=True).click()
        library.get_by_role("heading", name="资料与知识", exact=True).wait_for()
        source_navigation = read_navigation_levels(page)
        navigate_ui_page(page,"01")
        page.get_by_role("button",name="AAOS 聚焦模式实测题",exact=True).click()
        page.get_by_role("button",name="继续练习",exact=True).click()
        practice = page.locator(".stitch-learning-review")
        summaries = practice.locator("details.practice-tools > summary")
        practice_tools = summaries.filter(has_text=re.compile(r"^练习方式与草稿$"))
        diagnostic_tools = summaries.filter(has_text=re.compile(r"^技术信息与诊断$"))
        practice_tools.wait_for()
        diagnostic_tools.wait_for()
        assert practice_tools.count() == diagnostic_tools.count() == 1
        if not practice_tools.evaluate("el => el.parentElement.open"):
            practice_tools.click()
        enter_focus = practice.get_by_role("group", name="练习操作", exact=True).get_by_role("button", name="进入聚焦模式", exact=True)
        enter_focus.wait_for()
        # Diagnostics remain a separate disclosure; ordinary practice never relies on
        # opening technical records, and both closures must retain the practice controls.
        receipt = practice.locator('button[data-diagnostic-label="同对象学习身份"]')
        assert not diagnostic_tools.evaluate("el => el.parentElement.open")
        assert not receipt.is_visible()
        diagnostic_tools.click()
        receipt.wait_for()
        assert diagnostic_tools.evaluate("el => el.parentElement.open")
        assert enter_focus.is_visible()
        diagnostic_tools.click()
        receipt.wait_for(state="hidden")
        assert not diagnostic_tools.evaluate("el => el.parentElement.open")
        assert enter_focus.is_visible()
        enter_focus.click()
        assert not page.locator(".fusion-rail").is_visible()
        page.get_by_role("button", name="退出聚焦模式", exact=True).click()
        page.locator(".fusion-rail").wait_for()
        assert enter_focus.evaluate("el => el === document.activeElement")
        return {"navigation": navigation, "reader": "a0_target_1", "folder_affordance": True, "batch_tools":batch_proof,
                "diagnostics_focus_restored": True, "learning_focus_restored": True,
                "source_navigation": source_navigation,
                "semantic_reading": [read_semantic_reading(browser, viewport, problems, theme)
                    for viewport in DESKTOP_MATRIX for theme in AAOS_THEME_IDS],
                "split_dock_reading": [read_split_dock_library(browser, problems, theme) for theme in AAOS_THEME_IDS],
                "template_catalog": [read_catalog_at_viewport(browser, viewport, problems)
                    for viewport in DESKTOP_MATRIX],
                "template_roundtrip": [read_template_roundtrip(browser, viewport, problems, theme)
                    for viewport in DESKTOP_MATRIX for theme in AAOS_THEME_IDS],
                "template_unreadable": read_template_failure(browser, problems),
                "model_settings": [read_model_settings_surface(browser, viewport, problems) for viewport in DESKTOP_MATRIX]}
    finally:
        context.close()


@contextmanager
def serve_frontend(dist):
    if dist is None:
        process, log = start_vite(RUNTIME / "a0-canonical-vite.log")
        try:
            yield {"mode": "vite-development"}
        finally:
            stop_vite(process, log)
    else:
        dist = dist.resolve(strict=True)
        if not (dist / "index.html").is_file():
            raise ValueError(f"Missing built frontend index in {dist}")

        class Handler(SimpleHTTPRequestHandler):
            def log_message(self, *_):
                pass

        def fingerprints():
            return {path.relative_to(dist).as_posix(): sha256(path.read_bytes()).hexdigest()
                    for path in sorted(dist.rglob("*")) if path.is_file()}

        files = fingerprints()
        with ThreadingHTTPServer(("127.0.0.1", PORT), partial(Handler, directory=str(dist))) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                yield {"mode": "production-dist", "directory": str(dist), "files": files}
            finally:
                server.shutdown()
                thread.join()
        assert files == fingerprints(), "Built frontend changed during qualification"


def require_left_sidebar_geometry(geometry: dict) -> None:
    assert geometry["primary_labels"] == ["工作台", "我的资源", "资料库", "学习库", "研究库", "AI库", "协作"], geometry
    assert geometry["visible_primary_count"] == 7 and geometry["primary_columns"] == 1, geometry
    assert geometry["ordered_vertical"] and geometry["all_targets_in_view"] and geometry["all_targets_reachable"], geometry
    assert geometry["header_primary_count"] == 0 and geometry["sidebar_count"] == 1, geometry
    assert geometry["content_clear"] and geometry["no_root_overflow"], geometry
    assert geometry["settings_count"] == 1 and geometry["collapse_count"] == 1 and geometry["settings_fold_aligned"], geometry
    assert not geometry["blocked_asset_panes"], geometry["blocked_asset_panes"]
    assert geometry["primary_scroll_range"] <= 1, geometry["primary_scroll_range"]
    corners = geometry["outer_corners"]
    assert len(corners) == 8 and min(corners) > 0 and max(corners) == min(corners), corners
    # P17 is the bounded catalog. Short pages and scrollable documents
    # intentionally have no bottom-alignment assertion.
    if geometry["active_catalog"]:
        gaps = geometry["catalog_gaps"]
        assert len(gaps) == 4 and min(gaps) > 0 and max(gaps) - min(gaps) <= 1, gaps


def verify_secondary_overlay_identity(page) -> dict:
    """Check existing business controls, not duplicate stand-ins or simulated navigation."""
    directory = page.locator('.knowledge-current-directory .aaos-sidebar-rail-carrier')
    if not directory.count():
        return {"inline_secondary": False, "overlay_identity": "NOT_APPLICABLE_NO_INLINE_CARRIER"}
    assert directory.count() == 1 and directory.is_visible(), "duplicate or invisible inline secondary carrier"
    before = directory.element_handle()
    assert before is not None
    controls = before.query_selector_all('button,[role="tab"],a[href]')
    assert controls, "inline directory has no real controls"
    fold = page.locator('.knowledge-rail-collapse')
    fold.click()
    overlay = page.locator('.fusion-knowledge-sidebar .sideglass-dock-toggle:not([hidden])')
    overlay.wait_for(state='visible')
    assert overlay.get_attribute('aria-expanded') == 'false', "secondary overlay unexpectedly preopened"
    main = page.locator('main[aria-label="当前空间内容"]')
    page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    collapsed_layout = main.bounding_box()
    overlay.click()
    page.wait_for_function("""carrier => carrier.isConnected && !carrier.closest('[inert],[hidden]') && !carrier.closest('.knowledge-current-directory') && carrier.checkVisibility()""", arg=before)
    assert overlay.get_attribute('aria-expanded') == 'true'
    page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    opened_layout = main.bounding_box()
    assert collapsed_layout and opened_layout
    assert all(abs(collapsed_layout[k]-opened_layout[k])<=1 for k in ('x','width')), (collapsed_layout, opened_layout)
    assert all(control.evaluate('(node,carrier)=>node.isConnected && carrier.contains(node)', before) for control in controls), "secondary controls remounted instead of transported"
    assert before.evaluate("""node => Array.from(node.querySelectorAll('button,[role=tab],a[href]')).some(el=>!el.disabled && el.checkVisibility() && el.getBoundingClientRect().width>0)"""), "real overlay controls not reachable"
    overlay.focus()
    page.keyboard.press('Escape')
    assert overlay.get_attribute('aria-expanded') == 'false' and overlay.evaluate('node=>node===document.activeElement'), "secondary overlay Escape did not restore its opener"
    fold.click()
    page.wait_for_function("carrier=>carrier.isConnected && !!carrier.closest('.knowledge-current-directory')", arg=before)
    assert all(control.evaluate('(node,carrier)=>node.isConnected && carrier.contains(node)', before) for control in controls), "inline secondary control identity changed"
    return {"inline_secondary": True, "overlay_identity": "SAME_DOM_CONTROLS", "content_before": collapsed_layout, "content_open": opened_layout, "focus_restored": True}


# Select the currently visible business owner independently of its CSS marker.
# A lost compact rule must not silently turn a short state into a pass;
# the unused natural background outside its owner is not a panel tail.
SHORT_SURFACE_SELECTORS = {
    "02": ['.stitch-library-browser[data-sideglass-dock-frame] .sideglass-library-body:has(> .stitch-library-results[aria-label="已保存内容列表"]):not(:has(> .space-card[aria-label="知识账本"]:not([hidden])))'],
    "03": ['.stitch-reader-page[data-stitch-library="reader"]:is([data-reader-choice-density="confirmed-short"],[data-reader-choice-complete="true"]) > .stitch-reader-empty[data-glass-surface="pane"]'],
    "04": ['.sideglass-learning-body:has(> div:not([hidden]) > .stitch-relations-page > .stitch-relations-chooser[data-compact-directory="true"])'],
    "06": ['.sideglass-learning-body:has(> div:not([hidden]) .stitch-learning-stage:not([hidden]) > .learning-path-overview)'],
    "07": ['.sideglass-learning-body:has(> div:not([hidden]) .stitch-learning-stage:not([hidden]) > .learning-directory[data-compact-directory="true"]:not([hidden])):not(:has(.learning-directory details[open]))'],
    "08": ['.stitch-teaching[data-sideglass-dock-frame] > .sideglass-teaching-body:has(> .sideglass-teaching-overview-scroll)'],
    "11": ['.sideglass-learning-body:has(> div:not([hidden]) > .practice-surface:not([hidden]) > .practice-start[data-compact-directory="true"]):not(:has(.practice-start details[open],[aria-label="同对象练习与复习"]:not([hidden])))'],
    "21": ['.sideglass-learning-body:has(> div:not([hidden]) > .stitch-expression-page[data-compact-directory="true"])'],
    "22": ['.stitch-ai-space > .sideglass-stage-body:not([hidden]):has(.machine-history-workspace:is([data-history-empty="true"],[data-history-unavailable="true"]):not([hidden]))'],
    "23": [
        '.personal-assets .sideglass-stage-body:has(.resource-work .resource-feedback[role="alert"]):not(:has(.resource-scroll > ul))',
        '.personal-assets .sideglass-stage-body:has(.resource-scroll > .resource-empty):not(:has(.resource-filters))',
        '.personal-assets .sideglass-stage-body:has(> .resource-work[data-resource-compact="single-filtered"]):not(:has(.resource-filters))',
    ],
}
SHORT_SURFACE_SELECTORS.update({k: SHORT_SURFACE_SELECTORS["08"] for k in ("09", "10")})
SHORT_SURFACE_SELECTORS["12"] = SHORT_SURFACE_SELECTORS["11"]
SHORT_SURFACE_SELECTORS["20"] = ['.stitch-reader-page[data-stitch-library="history"] > .stitch-reader-empty[data-glass-surface="pane"]']


def measure_short_surface_geometry(page, page_id: str) -> dict:
    """Observe the same restored, painted sidebar state as its screenshot."""
    return page.evaluate("""({id, selectors}) => {
        const present = node => {
            const r = node.getBoundingClientRect();
            return r.width > 0 && r.height > 0 &&
              node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
              !node.closest('[hidden],[inert],[data-sideglass-active-view="false"]');
        };
        const visible = node => {
            const r = node.getBoundingClientRect();
            return present(node) && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
        };
        const views = [...document.querySelectorAll(
            'main[aria-label="当前空间内容"] .space-view[data-space-page="' + id + '"]')].filter(visible);
        const owners = [...new Set(views.flatMap(view => selectors.flatMap(selector =>
            [...view.querySelectorAll(selector)].filter(visible))))];
        const compact_surfaces = [], excluded_long_lists = [];
        for (const owner of owners) {
            const r = owner.getBoundingClientRect(), name = owner.className;
            // A populated list truly scrolling beyond its scrollport is not
            // a short state. Overflow alone does not excuse a clipped small
            // list or an empty panel.
            const long = [owner,...owner.querySelectorAll('*')].filter(visible).map(scroll => {
                const overflowY = getComputedStyle(scroll).overflowY;
                const overflow = scroll.scrollHeight - scroll.clientHeight;
                if (!['auto','scroll'].includes(overflowY) || scroll.clientHeight <= 0 || overflow <= 2)
                    return null;
                const rows = [...scroll.querySelectorAll('li,[role="row"],[role="listitem"]')]
                    .filter(present).filter(row => !row.parentElement.closest('li,[role="row"],[role="listitem"]'));
                const top = scroll.getBoundingClientRect().top + scroll.clientTop;
                const bottom = top + scroll.clientHeight;
                const outside = rows.filter(row => {
                    const b = row.getBoundingClientRect();
                    return b.top < top-2 || b.bottom > bottom+2;
                }).length;
                return rows.length >= 8 && outside > 0 ?
                    {owner:name, scroll_owner:scroll.className, row_count:rows.length,
                     scroll_overflow_px:overflow, outside_rows:outside, overflow_y:overflowY} : null;
            }).find(Boolean);
            if (long) { excluded_long_lists.push(long); continue; }
            const items = [...owner.querySelectorAll('h1,h2,h3,h4,p,li,button,input,select,textarea,summary,[role="alert"],[role="status"]')]
                .filter(visible).filter(item => {
                    const b = item.getBoundingClientRect();
                    return b.top >= r.top-2 && b.bottom <= r.bottom+2 &&
                      b.right > r.left && b.left < r.right;
                });
            const last = Math.max(r.top,...items.map(item=>item.getBoundingClientRect().bottom));
            compact_surfaces.push({owner:name, marker:getComputedStyle(owner).getPropertyValue('--business-flow-density').trim(),
                                   h:r.height, tail:Math.max(0,r.bottom-last), items:items.length});
        }
        return {active_views:views.length, semantic_matches:owners.length,
          status:compact_surfaces.length ? 'MEASURED' : owners.length ? 'NOT_APPLICABLE_LONG_LIST' : 'NOT_APPLICABLE_NO_SHORT_STATE',
          compact_surfaces, excluded_long_lists};
    }""", {"id": page_id, "selectors": SHORT_SURFACE_SELECTORS.get(page_id, [])})


def short_surface_issues(observed: dict) -> list[str]:
    """Retain the original tail threshold; N/A is recorded, never a short-state pass."""
    issues = []
    surfaces = observed["compact_surfaces"]
    long_lists = observed["excluded_long_lists"]
    if observed["active_views"] < 1:
        issues.append("compact state observation had no visible active business view")
    if observed["semantic_matches"] != len(surfaces) + len(long_lists):
        issues.append("compact state owner has no geometry or supported exclusion")
    status = "MEASURED" if surfaces else "NOT_APPLICABLE_LONG_LIST" if long_lists else "NOT_APPLICABLE_NO_SHORT_STATE"
    if observed["status"] != status:
        issues.append("compact state observation status disagrees with evidence")
    for item in long_lists:
        if not (type(item["row_count"]) is int and item["row_count"] >= 8
                and type(item["outside_rows"]) is int and 0 < item["outside_rows"] <= item["row_count"]
                and type(item["scroll_overflow_px"]) in (int, float) and math.isfinite(item["scroll_overflow_px"])
                and item["scroll_overflow_px"] > 2 and item["overflow_y"] in ("auto", "scroll")):
            issues.append(f"compact state unsupported long-list exclusion {item}")
    for surface in surfaces:
        h, tail, items = surface["h"], surface["tail"], surface["items"]
        if surface["marker"] != "compact":
            issues.append(f"compact state had no visible compact surface {surface}")
        if not (type(h) in (int, float) and math.isfinite(h) and h > 0
                and type(tail) in (int, float) and math.isfinite(tail) and 0 <= tail <= h
                and type(items) is int and items > 0):
            issues.append(f"compact surface had no valid readable content {surface}")
        elif tail > max(96, 0.11 * h):
            issues.append(f"compact surface retained empty tail {surface}")
    return issues


def capture_page_layout_inventory(browser) -> dict:
    """Read-only visual inventory, separate from business-journey qualification."""
    inventory = []
    issues: list[str] = []
    # Formal desktop page IDs and only the two approved window sizes.
    page_ids = [f"{number:02d}" for number in range(1, 24)]
    stub = host_bridge_stub(stateful_documents=True, learning_focus_fixture=True)
    for viewport in DESKTOP_MATRIX:
        label, *_ = viewport
        for theme in AAOS_THEME_IDS:
            context = browser.new_context(**viewport_options(viewport),
                                          reduced_motion="reduce", service_workers="block")
            page = context.new_page()
            page.set_default_timeout(5000)
            page.on("pageerror", lambda error: issues.append(f"layout-pageerror:{error}"))
            context.add_init_script(stub)
            context.route("**/*", lambda route: route_fixture_request(route, issues))
            context.route_web_socket("**/*", lambda websocket: None)
            try:
                page.goto(URL, wait_until="networkidle")
                pause_first_use_guide(page)
                select_ui_theme(page, theme)
                for page_id in page_ids:
                    entry = {"viewport": label, "theme": theme, "page": page_id}
                    try:
                        navigate_ui_page(page, page_id)
                        page.locator(f'[data-current-page-id="{page_id}"]').wait_for()
                        # Navigation identity may commit before the actual lazy business page
                        # paints. Reject blank wallpaper-only screenshots, even with a valid hash.
                        page.wait_for_function("""id => {
                          const visible = node => {
                            const r = node.getBoundingClientRect();
                            return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0
                              && r.left < innerWidth && r.top < innerHeight
                              && node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
                          };
                          const views = Array.from(document.querySelectorAll(
                            'main[aria-label="当前空间内容"] .space-view[data-space-page="' + id + '"]'));
                          return views.some(view => visible(view)
                            && Array.from(view.querySelectorAll('h1,h2,h3,button,input,[role="status"]')).some(visible));
                        }""", arg=page_id)
                        page.evaluate("document.fonts.ready")
                        page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
                        geometry = page.evaluate("""() => {
                          const side = document.querySelector('.fusion-knowledge-sidebar');
                          const nav = side?.querySelector('.knowledge-primary-list');
                          const visible = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && !e.closest('[hidden],[inert]');
                          const entries = [...(nav?.querySelectorAll('button[data-nav-kind=primary], section[aria-label="协作与交接"] > button') || [])].filter(visible);
                          const b = entries.map(e=>e.getBoundingClientRect());
                          const rect = node=>node?.getBoundingClientRect();
                          const s=rect(side), m=rect(document.querySelector('main[aria-label="当前空间内容"]'));
                          const settings=[...document.querySelectorAll('button[data-nav-kind=settings]')].filter(visible);
                          const fold=[...document.querySelectorAll('button.knowledge-rail-collapse')].filter(visible);
                          const st=rect(settings[0]), ft=rect(fold[0]);
                          const hit=(e,r)=>{const a=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return !!a && (a===e||e.contains(a));};
                          const rims = [...document.querySelectorAll('[data-sideglass-rim] > .optical-film')]
                            .filter(f=>f.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))
                            .map(f=>{
                              const w=f.clientWidth,h=f.clientHeight;
                              const tiles=[...f.querySelectorAll(':scope > canvas[data-optical-rim-tile]')];
                              const bytes=tiles.reduce((n,c)=>n+c.width*c.height*4,0);
                              return {w,h,mode:f.parentElement.dataset.sideglassRim,tiles:tiles.length,bytes};
                            }).filter(r=>r.w&&r.h);
                          const primaryScroll=nav.closest('.knowledge-rail-scroll');
                          const header=document.querySelector('.app-shell > .fusion-header');
                          const body=document.querySelector('.app-shell > .app-body');
                          const corners=(node,keys)=>node?keys.map(key=>parseFloat(getComputedStyle(node)['border'+key+'Radius'])):[];
                          const top=['TopLeft','TopRight'], bottom=['BottomLeft','BottomRight'];
                          const catalog=[...document.querySelectorAll('.space-view[data-space-page="17"]')].find(visible);
                          const surface=rect(catalog?.querySelector('.aaos-page-content > .sideglass-stage-body'));
                          const host=rect(catalog?.closest('.dock-business-host'));
                          return {primary_labels:entries.map(e=>e.getAttribute('aria-label')||e.textContent.trim()),
                            outer_corners:[...corners(side,[...top,...bottom]),...corners(header,top),...corners(body,bottom)],
                            primary_scroll_range:primaryScroll.scrollHeight-primaryScroll.clientHeight,
                            blocked_asset_panes:[...document.querySelectorAll('[data-business-scroll-owner="ai-asset-pane"]')]
                              .filter(visible).filter(pane=>{
                                const parent=pane.closest('.dock-business-host'), style=getComputedStyle(pane);
                                return parent && parent.scrollHeight>parent.clientHeight+1 && pane.scrollHeight<=pane.clientHeight+1 &&
                                  ['auto','scroll'].includes(style.overflowY) && style.overscrollBehaviorY!=='auto';
                              }).map(pane=>pane.getAttribute('aria-label')),
                            active_catalog:!!catalog,
                            catalog_gaps:surface&&host?[surface.left-host.left,surface.top-host.top,host.right-surface.right,host.bottom-surface.bottom]:[],
                            visible_primary_count:b.length,
                            primary_columns:new Set(b.map(r=>Math.round(r.left))).size,
                            ordered_vertical:b.every((r,i)=>i===0||r.top>=b[i-1].bottom-1),
                            all_targets_in_view:!!s&&b.every(r=>r.width>=24&&r.height>=24&&r.left>=s.left-1&&r.right<=s.right+1&&r.top>=0&&r.bottom<=innerHeight+1),
                            all_targets_reachable:entries.every((e,i)=>hit(e,b[i])),
                            sidebar_count:document.querySelectorAll('.fusion-knowledge-sidebar').length,
                            header_primary_count:[...document.querySelectorAll('.fusion-header .tide-areas button')].filter(visible).length,
                            content_clear:!!s&&!!m&&s.right<=m.left+1,
                            no_root_overflow:document.documentElement.scrollWidth<=innerWidth+1,
                            settings_count:settings.length,collapse_count:fold.length,
                            settings_fold_aligned:!!st&&!!ft&&Math.abs(st.top-ft.top)<=2&&ft.left>=st.right-1&&hit(settings[0],st)&&hit(fold[0],ft),
                            large_rims:rims.filter(r=>r.w*r.h>1300000),
                            bad_edge_rims:rims.filter(r=>r.mode==='edge'&&(r.tiles!==4||r.bytes>7200000))};
                        }""")
                        require_left_sidebar_geometry(geometry)
                        entry["secondary_geometry"] = verify_secondary_overlay_identity(page)
                        page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
                        short = measure_short_surface_geometry(page, page_id)
                        geometry["short_surface_observation"] = short
                        geometry["compact_surfaces"] = short["compact_surfaces"]
                        for issue in short_surface_issues(short):
                            issues.append(f"{label}/{theme}/P{page_id}: {issue}")
                        if geometry["bad_edge_rims"] or any(r["mode"] != "edge" for r in geometry["large_rims"]):
                            issues.append(f"{label}/{theme}/P{page_id}: large optical rim degraded or exceeded bounds {geometry}")
                        target = ARTIFACTS / f"inventory-{label}-{theme}-P{page_id}.png"
                        page.screenshot(path=str(target), full_page=False, animations="disabled")
                        entry.update(file=_recorded(target), sha256=sha256(target.read_bytes()).hexdigest(),
                                     geometry=geometry)
                    except Exception as error:
                        entry["error"] = str(error)[:240]
                    inventory.append(entry)
            except Exception as error:
                issues.append(f"{label}/{theme}: {str(error)[:240]}")
            finally:
                context.close()
    expected = len(DESKTOP_MATRIX) * len(AAOS_THEME_IDS) * len(page_ids)
    captured = sum("file" in entry for entry in inventory)
    return {
        "evidence": "SIMULATED_HOST_CORE_FIXTURE",
        "scope": "visible route entry only; not all object states or functional qualification",
        "expected": expected, "captured": captured,
        "status": "CAPTURED" if captured == expected and not issues else "PARTIAL",
        "entries": inventory, "issues": issues,
    }


def main(dist: Path | None = None) -> None:
    RUNTIME.mkdir(parents=True, exist_ok=True)
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    revision_before = source_revision()
    errors: list[str] = []
    viewports: dict[str, object] = {}
    themes: dict[str, object] = {}
    canonical_problems: list[str] = []
    canonical: dict[str, object] = {}
    with serve_frontend(dist) as frontend, sync_playwright() as playwright:
        # Show the same native scroll affordance as the desktop client in
        # recorded evidence. Playwright hides it in headless mode by default.
        browser_options = {"headless": True, "ignore_default_args": ["--hide-scrollbars"]}
        if os.name == "nt":
            chromium = _declared_tool("ext.toolchains.playwright-chromium","playwright-chromium")
            if not chromium:
                raise RuntimeError("Declared playwright-chromium executable is missing; no automatic install")
            declared_build = next((p for p in Path(chromium).parts if p.startswith("chromium-")),None)
            expected_build = next((p for p in Path(playwright.chromium.executable_path).parts if p.startswith("chromium-")),None)
            if not declared_build or declared_build!=expected_build:
                raise RuntimeError("Declared Chromium build does not match this Playwright runtime")
            browser_options["executable_path"] = chromium
        browser = playwright.chromium.launch(**browser_options)
        for viewport in DESKTOP_MATRIX:
            label, width, height, scale = viewport
            context = browser.new_context(
                **viewport_options(viewport),
                reduced_motion="reduce",
                service_workers="block",
            )
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(f"pageerror:{error}"))
            page.on(
                "console",
                lambda message: errors.append(f"console:{message.text}")
                if message.type == "error" else None,
            )

            def route_api(route: Route) -> None:
                route_fixture_request(route, errors)

            context.route("**/*", route_api)
            context.route_web_socket("**/*", lambda websocket: None)
            page.goto(URL, wait_until="networkidle")
            pause_first_use_guide(page)
            page.get_by_role("heading", name="今日工作台", exact=True).first.wait_for()
            assert page.locator(".fusion-workspace").count() == 1
            theme_restart = check_theme_restart(browser, page, viewport, errors)
            companion = check_companion_panel(page)
            drawer_result = check_navigation_drawer(page)
            accessibility = {}
            brand_identity = {}
            shell_targets = {}
            current_destination = {}
            for theme in AAOS_THEME_IDS:
                select_ui_theme(page, theme)
                open_utility=page.locator("details.orbit-utilities[open] > summary")
                if open_utility.is_visible():
                    open_utility.click()
                assert page.locator("details.orbit-utilities[open]").count() == 0
                geometry = check_geometry(measure_geometry(page, CHROME_BANDS),
                    width=width, height=height, scale=scale, bands=CHROME_BANDS)
                accessibility[theme] = check_status_accessibility(page)
                current_destination[theme] = check_current_destination(page)
                brand_identity[theme] = check_brand_identity(page, theme, label)
                shell_targets[theme] = check_shell_pointer_targets(page, diagnostics_suspended=True)
                if label == DESKTOP_MATRIX[0][0]:
                    shot = ARTIFACTS / f"canonical-theme-{theme}-{label}.png"
                    page.screenshot(path=str(shot))
                    themes[theme] = {"brand": brand_identity[theme], "screenshot": _recorded(shot)}
            sidebar_behavior=check_sidebar_settings_and_fold(page) if page.locator('.app-shell[data-knowledge-sidebar="true"]').count() else None
            select_ui_theme(page, "black")
            faults = status_fault_selftest(page, width, height, scale) if viewport == DESKTOP_MATRIX[0] else []

            page.get_by_role("button", name="打开全局命令").click()
            page.get_by_role("dialog", name="全局命令").wait_for()
            check_menu_text(page.locator('.command-palette'))
            page.get_by_role("button", name="关闭全局命令").click()
            # Focus contract, measured in the browser rather than in jsdom: closing
            # with Escape returns focus to the trigger that opened it, and Ctrl+K
            # lands the caret in the search field.
            page.get_by_role("button", name="打开全局命令").click()
            page.get_by_role("dialog", name="全局命令").wait_for()
            page.keyboard.press("Escape")
            page.get_by_role("dialog", name="全局命令").wait_for(state="detached")
            # Radix restores focus on the next frame, so read it after a settle rather
            # than in the same tick as the detach.
            page.wait_for_timeout(200)
            restored = page.evaluate(
                "() => { const el = document.activeElement;"
                " return el && {tag: el.tagName, label: el.getAttribute('aria-label'), cls: el.className}; }"
            )
            assert restored == {"tag": "BUTTON", "label": "打开全局命令", "cls": "command-trigger"}, restored
            page.keyboard.press("Control+k")
            page.get_by_role("dialog", name="全局命令").wait_for()
            page.wait_for_timeout(200)
            opened = page.evaluate(
                "() => { const el = document.activeElement; return el && {tag: el.tagName, label: el.getAttribute('aria-label')}; }"
            )
            assert opened == {"tag": "INPUT", "label": "搜索空间或命令"}, opened
            page.keyboard.press("Escape")
            page.get_by_role("dialog", name="全局命令").wait_for(state="detached")
            page.evaluate("location.hash = 'space=learning'")
            journey = page.locator('.space-view[data-space-page="06"]')
            journey.get_by_role("heading", name="学习路径", exact=True).first.wait_for()
            journey.get_by_role("region", name="学习路径内容", exact=True).wait_for()
            learning_panel = journey.get_by_role("tabpanel", name="继续学习", exact=True)
            learning_panel.wait_for()
            if page.locator('.app-shell[data-knowledge-sidebar="true"]').count():
                # SUP-055 transports the existing learning tabs into the current
                # sidebar directory. The business panel stays in the journey.
                carrier = page.locator('.fusion-knowledge-sidebar .knowledge-current-directory .aaos-sidebar-rail-carrier')
                carrier.wait_for(state="visible")
                assert carrier.count() == 1
                current_tab = carrier.get_by_role("tab", name="继续学习", exact=True)
                current_tab.wait_for()
                assert current_tab.count() == 1 and learning_panel.count() == 1
                assert current_tab.get_attribute("data-learning-library-tab") == "continue"
                assert current_tab.get_attribute("aria-selected") == "true"
                tablist = current_tab.locator('xpath=ancestor::*[@role="tablist"][1]')
                assert tablist.locator('[role="tab"][aria-selected="true"]').count() == 1
                assert current_tab.get_attribute("aria-controls") == learning_panel.get_attribute("id")
                assert learning_panel.get_attribute("aria-labelledby") == current_tab.get_attribute("id")
                target = visible_control_box(current_tab)
                assert target["reachable"] and min(target["width"],target["height"]) >= 24, target
                assert journey.locator('[data-learning-library-tab="continue"][aria-selected="true"]').count() == 0
            else:
                assert journey.locator('[data-learning-library-tab="continue"][aria-selected="true"]').count() == 1
            assert page.get_by_role("button", name="视觉课件").count() == 0
            assert page.get_by_role("button", name="空间记忆").count() == 0
            activity = show_status_tools(page).get_by_role("region", name="活动与发送状态")
            activity.wait_for()
            assert activity.get_by_role("button", name="任务与记录", exact=True).is_visible()
            activity.locator("details > summary").click()
            assert activity.get_by_role("button", name="发送下一条", exact=True).is_visible()
            assert page.get_by_role("button", name="取消投递（不可用）").count() == 0

            screenshot = ARTIFACTS / f"canonical-shell-{label}.png"
            page.screenshot(path=str(screenshot), full_page=True)
            viewports[label] = {
                "geometry": geometry,
                "theme_restart": theme_restart,
                "navigation_drawer": drawer_result,
                "companion_panel": companion,
                "status_accessibility": accessibility,
                "brand_identity": brand_identity,
                "shell_targets": shell_targets,
                "current_destination": current_destination,
                "status_fault_selftest": faults,"sidebar_behavior":sidebar_behavior,
                "screenshot": _recorded(screenshot),
            }
            context.close()
        canonical = canonical_host_surface(browser, canonical_problems)
        layout_inventory = capture_page_layout_inventory(browser)
        browser.close()

    assert not errors, errors
    assert not canonical_problems, canonical_problems
    revision = source_revision()
    assert revision_before["base_commit"] == revision["base_commit"] and revision_before["source_tree_sha256"] == revision["source_tree_sha256"], "A0 source changed during browser qualification"
    report = {
        "schema": "archeaxis/canonical-browser-smoke/v7",
        "status": "PASS",
        "layout_contract": "AAOS-FUSION-WORKSPACE-SUP-037/038/055",
        "evidence": "SIMULATED_HOST_CORE_FIXTURE",
        "source_revision": revision,
        "source_before": revision_before,
        "frontend": frontend,
        "source_consistent": True,
        "network": "owned-loopback-only; fixture API; service-workers blocked; WebSockets mocked; Vite proxy disabled",
        "errors": errors,
        "viewports": viewports,
        "themes": themes,
        "canonical_host_surface": canonical,
        "canonical_host_problems": canonical_problems,
        "visual_route_inventory": layout_inventory,
    }
    output = ARTIFACTS / "canonical-browser-smoke.json"
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
    print(json.dumps({"status": report["status"], "evidence": report["evidence"], "viewports": len(viewports), "source_consistent": True, "report": str(output)}, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dist", type=Path, help="Serve this prebuilt frontend instead of starting Vite")
    main(parser.parse_args().dist)
