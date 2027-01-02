"""SYNTHETIC action contracts; actual pointer qualification remains the browser gate."""
import ast
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[1]


def check_actions():
    path = ROOT / "scripts/a0_browser_smoke.py"
    node = next(node for node in ast.parse(path.read_text(encoding="utf-8")).body
                if isinstance(node, ast.FunctionDef) and node.name == "check_top_navigation_actions")
    namespace = {"visible_control_box": lambda node: node.box,
                 "show_status_tools": lambda page: page.summary.click()}
    exec(compile(ast.Module(body=[node], type_ignores=[]), str(path), "exec"), namespace)
    return namespace["check_top_navigation_actions"]


class Node:
    def __init__(self, name, *, disabled=False, visible=True):
        self.name, self.disabled, self.visible = name, disabled, visible
        self.box = {"width": 32, "height": 32, "rawWidth": 32, "rawHeight": 32, "reachable": True}

    def count(self):
        return 1

    def is_visible(self):
        return self.visible

    def is_disabled(self):
        return self.disabled

    def is_enabled(self):
        return not self.disabled

    def click(self, *, trial):
        assert trial and self.is_enabled() and self.is_visible() and self.box["reachable"]


MISSING = SimpleNamespace(count=lambda: 0)


def fixture(suspended):
    nodes = {name: Node(name) for name in ("设置", "界面与工具设置", "全部页面，打开产品导航")}
    nodes["系统与诊断"] = Node("系统与诊断", disabled=suspended)
    if suspended:
        nodes["重新检查诊断连接"] = Node("重新检查诊断连接")

    menu = SimpleNamespace(open=False, count=lambda: 1)
    summary = SimpleNamespace(click=lambda: setattr(menu, "open", not menu.open))
    menu.evaluate = lambda _expression: menu.open
    menu.locator = lambda selector: {":scope > summary": summary}[selector]

    def action(name, exact):
        assert exact and menu.open
        assert name not in {"设置", "全部页面，打开产品导航"}
        return nodes.get(name, MISSING)

    def persistent(role, *, name, exact):
        assert role == "button" and exact
        assert name in {"设置", "全部页面，打开产品导航"}
        assert menu.open == (name == "全部页面，打开产品导航")
        return nodes.get(name, MISSING)

    tools = SimpleNamespace(
        locator=lambda selector: {"details.orbit-utilities": menu}[selector],
        get_by_role=lambda role, *, name, exact: action(name, exact) if role == "button" else MISSING,
        get_by_label=action,
    )
    page = SimpleNamespace(locator=lambda selector: {".stitch-window-tools": tools}[selector],
                           get_by_role=persistent, menu=menu, summary=summary)
    return page, nodes


@pytest.mark.parametrize("suspended", [True, False])
def test_diagnostics_match_working_state(suspended):
    page, nodes = fixture(suspended)
    check_actions()(page, diagnostics_suspended=suspended)
    assert not page.menu.open
    nodes["系统与诊断"].disabled = not suspended
    with pytest.raises(AssertionError):
        check_actions()(page, diagnostics_suspended=suspended)


@pytest.mark.parametrize("defect", ["missing", "disabled", "hidden"])
def test_quarantine_preserves_available_recheck(defect):
    page, nodes = fixture(True)
    if defect == "missing":
        nodes.pop("重新检查诊断连接")
    elif defect == "disabled":
        nodes["重新检查诊断连接"].disabled = True
    else:
        nodes["重新检查诊断连接"].visible = False
    with pytest.raises(AssertionError):
        check_actions()(page, diagnostics_suspended=True)
    assert not page.menu.open


@pytest.mark.parametrize("name", ["设置", "界面与工具设置", "系统与诊断", "全部页面，打开产品导航"])
def test_navigation_rejects_covered_controls(name):
    page, nodes = fixture(False)
    nodes[name].box["reachable"] = False
    with pytest.raises(AssertionError):
        check_actions()(page, diagnostics_suspended=False)
    assert not page.menu.open
