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
    namespace = {"visible_control_box": lambda node: node.box}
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


MISSING = SimpleNamespace(count=lambda: 0)


def fixture(suspended):
    nodes = {"运行诊断": Node("运行诊断", disabled=suspended)}
    if suspended:
        nodes["重新检查诊断连接"] = Node("重新检查诊断连接")
    tools = SimpleNamespace(get_by_role=lambda _role, *, name, exact: nodes.get(name, MISSING))
    page = SimpleNamespace(locator=lambda _selector: tools,
                           get_by_label=lambda _label, exact: Node("界面与工具设置"))
    return page, nodes


@pytest.mark.parametrize("suspended", [True, False])
def test_diagnostics_match_working_state(suspended):
    page, nodes = fixture(suspended)
    check_actions()(page, diagnostics_suspended=suspended)
    nodes["运行诊断"].disabled = not suspended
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
