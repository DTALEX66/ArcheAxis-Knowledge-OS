"""双基线真实浏览器截图与计算样式实测。

复用 scripts/a0_browser_smoke.py 已有的宿主桩、fixture 路由、页面导航与主题切换，
不新建第二条浏览器自动化路径。截图仅用于视觉证据，不是产品数据或验收证据。
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_smoke():
    """Load the existing smoke module so its stub and navigation helpers are reused.

    Loaded by path without touching sys.path: the architecture guard forbids
    sys.path mutation in new scripts.
    """
    path = ROOT / "scripts" / "a0_browser_smoke.py"
    spec = importlib.util.spec_from_file_location("a0_browser_smoke", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def review_baselines(smoke):
    # Keep receipt names stable while sharing the selected window policy.
    default, fullscreen = smoke.DESKTOP_MATRIX
    return {"default-window": default, "fullscreen-1920x1080": fullscreen}

# 逐页覆盖的界面入口。
PAGES = ["01", "02", "03", "06", "08", "13", "17", "18", "19"]

STYLE_PROBE = """
() => {
  const parse = (value) => {
    const m = value.match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const parts = m[1].split(',').map((p) => parseFloat(p));
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  const luminance = ({ r, g, b }) => {
    const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };
  const shell = document.querySelector('.app-shell') || document.body;
  const background = parse(getComputedStyle(shell).backgroundColor);
  const sample = (selector) => {
    const node = document.querySelector(selector);
    if (!node) return null;
    const style = getComputedStyle(node);
    const color = parse(style.color);
    const own = parse(style.backgroundColor);
    const base = own && own.a > 0 ? own : background;
    return {
      selector,
      fontSize: parseFloat(style.fontSize),
      fontWeight: style.fontWeight,
      color: style.color,
      background: style.backgroundColor,
      contrast: color && base ? Number(ratio(color, base).toFixed(2)) : null,
    };
  };
  const focusRing = getComputedStyle(document.documentElement).getPropertyValue('--ax-focus-ring').trim();
  return {
    theme: document.documentElement.dataset.aaosTheme || null,
    rootFontSize: parseFloat(getComputedStyle(document.documentElement).fontSize),
    focusRingToken: focusRing || null,
    body: sample('.app-center p, .app-center'),
    border: (() => {
      const node = document.querySelector('.fusion-rail, .app-center');
      if (!node) return null;
      const style = getComputedStyle(node);
      const border = parse(style.borderTopColor);
      const own = parse(style.backgroundColor);
      const base = own && own.a > 0 ? own : background;
      return border && base ? { color: style.borderTopColor, contrast: Number(ratio(border, base).toFixed(2)) } : null;
    })(),
  };
}
"""


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dist", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    smoke = load_smoke()
    dist = Path(args.dist).resolve(strict=True)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    from playwright.sync_api import sync_playwright

    stub = smoke.host_bridge_stub(documents=[])
    report: dict[str, object] = {
        "fixture_driven": True,
        "note": "截图由 fixture 桩驱动；仅证明布局、层级、字阶、间距、对比度、焦点可见性与空态呈现，不构成产品数据或验收证据。",
        "dist": str(dist),
        "baselines": {},
        "problems": [],
    }

    with smoke.serve_frontend(dist) as frontend, sync_playwright() as playwright:
        browser_options = {"headless": True}
        if os.name == "nt":
            chromium = smoke._declared_tool("ext.toolchains.playwright-chromium", "playwright-chromium")
            if not chromium:
                raise RuntimeError("Declared playwright-chromium executable is missing; no automatic install")
            browser_options["executable_path"] = chromium
        browser = playwright.chromium.launch(**browser_options)
        problems: list[str] = report["problems"]  # type: ignore[assignment]
        try:
            for baseline_id, viewport in review_baselines(smoke).items():
                _, width, height, scale = viewport
                baseline: dict[str, object] = {"viewport": {"width": width, "height": height, "scale": scale}, "themes": {}}
                for theme in smoke.AAOS_THEME_IDS:
                    context = browser.new_context(
                        viewport={"width": width, "height": height},
                        device_scale_factor=scale,
                        reduced_motion="reduce",
                        service_workers="block",
                    )
                    page = context.new_page()
                    page.on("pageerror", lambda error: problems.append(f"pageerror:{error}"))
                    page.on("console", lambda message: problems.append(f"console:{message.text}") if message.type == "error" else None)
                    context.add_init_script(stub)
                    context.route("**/*", lambda route: smoke.route_fixture_request(route, problems))
                    context.route_web_socket("**/*", lambda websocket: None)
                    page.goto(smoke.URL, wait_until="networkidle")
                    smoke.pause_first_use_guide(page)
                    smoke.select_ui_theme(page, theme)
                    shots: dict[str, object] = {}
                    for page_id in PAGES:
                        try:
                            smoke.navigate_ui_page(page, page_id)
                        except Exception as error:  # 记录不可达页面而不是中止整轮取证
                            shots[page_id] = {"error": str(error)[:200]}
                            continue
                        target = out / f"{baseline_id}-{theme}-page{page_id}.png"
                        page.screenshot(path=str(target), full_page=False)
                        shots[page_id] = {"file": target.name, "styles": page.evaluate(STYLE_PROBE)}
                    baseline["themes"][theme] = shots  # type: ignore[index]
                    context.close()
                report["baselines"][baseline_id] = baseline  # type: ignore[index]
        finally:
            browser.close()

    (out / "ui-baseline-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"baselines": list(report["baselines"]), "problems": len(report["problems"]), "out": str(out)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
