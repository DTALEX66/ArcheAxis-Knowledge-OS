"""Run the original Sideglass capture and dismiss the overlay before testing body controls.

The legacy monitor leaves navigation open after measuring close/open. This used
to be non-overlapping. Keep that pair and its full evidence, then additionally
check the open overlay and its keyboard dismissal. No source archive is edited.
"""

import hashlib
import importlib.util
import sys
from pathlib import Path


def main():
    source = Path(sys.argv.pop(1)).resolve()
    expected = {
        "capture-addon.py": "2a52a1cdfd020c15808b3ad5f72a36dc77149c3c8c78464dec44a110ec0e3cff",
        "capture-probes.js": "605eee726c89d0431c17c86744da93ec57c0bf9461207b5325981ab4c7f3beaf",
    }
    if source.name != "capture-addon.py" or not __debug__:
        raise ValueError("Run with the original capture-addon.py and assertions enabled")
    for name, digest in expected.items():
        if hashlib.sha256((source.parent / name).read_bytes()).hexdigest() != digest:
            raise ValueError(f"Unverified capture input: {name}")
    spec = importlib.util.spec_from_file_location("sideglass_capture", source)
    addon = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(addon)
    original = addon.Monitor.hook

    def capture(self, page, route, key, loop):
        result = original(self, page, route, key, loop)
        if result["status"] != "PASS_TOGGLE_ONLY":
            return result
        rail = page.locator(".space-view[data-sideglass-active-view=true] [data-sideglass-managed-rail]")
        toggle = page.locator("button.sideglass-dock-toggle")
        assert toggle.get_attribute("aria-expanded") == "true"
        assert rail.count() == 1 and rail.is_visible()
        assert rail.evaluate("""el => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.top >= -1 && r.left >= -1 &&
                el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }"""), "the open overlay must be reachable"
        folder = self.out.parent / "overlay"
        folder.mkdir(exist_ok=True)
        raw = page.screenshot(path=folder / f"{'-'.join(key)}-P{route}.jpg", quality=92)
        page.keyboard.press("Escape")
        rail.wait_for(state="hidden", timeout=2500)
        assert toggle.get_attribute("aria-expanded") == "false"
        assert toggle.evaluate("el=>el===document.activeElement")
        assert rail.evaluate("el=>el.inert && el.getAttribute('aria-hidden')==='true'")
        result["overlay_dismissed_with_focus"] = True
        result["overlay_sha256"] = hashlib.sha256(raw).hexdigest()
        return result

    addon.Monitor.hook = capture
    addon.main()


if __name__ == "__main__":
    main()
