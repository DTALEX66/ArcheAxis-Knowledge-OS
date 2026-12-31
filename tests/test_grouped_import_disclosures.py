"""SIMULATED DOM: trusted import/reader disclosure prerequisites, no Host/model."""
import importlib.util
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch

from tests.dom_harness import evaluate

ROOT = Path(os.environ.get("AAOS_PROBE_TEST_ROOT", str(Path(__file__).resolve().parents[1])))


def load_probe():
    spec = importlib.util.spec_from_file_location("grouped_import_disclosures", ROOT / "scripts/probes/aaos01_grouped_owner_loop.py")
    probe = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(probe)
    return probe


class GroupedImportDisclosureTests(unittest.TestCase):
    def test_sidebar_transported_tabs_require_their_own_visible_panel(self):
        probe = load_probe()
        for page, nav, group, text, root, body in (
            ("19", "设置导航", "设置分组", "数据与备份", 'class="stitch-settings"', '<section aria-label="一致备份"></section>'),
            ("15", "资源与扩展", "资源与模板工作区", "接入来源与运行设置", 'aria-label="资源与扩展内容"',
             '<section aria-label="工作区能力设置与连接"><button>刷新工作区能力设置</button></section>'),
        ):
            for mode in ("valid", "wrong_association", "duplicate"):
                with self.subTest(page=page, mode=mode):
                    clicked = []

                    def js(script):
                        tab = (f'<button role="tab" id="trigger" aria-controls="target" '
                               f'aria-selected="{str(bool(clicked)).lower()}"><span>{text}</span></button>')
                        if mode == "duplicate":
                            tab += tab
                        labelled = "other" if mode == "wrong_association" else "trigger"
                        return evaluate(script, (
                            f'<div class="app-shell" data-knowledge-sidebar="true" data-cabin-page="{page}">'
                            f'<main data-current-page-id="{page}"></main>'
                            '<div class="knowledge-current-directory"><div class="aaos-sidebar-rail-carrier">'
                            f'<nav aria-label="{nav}"><div role="tablist" aria-label="{group}">{tab}</div></nav></div></div>'
                            f'<div class="space-view" data-sideglass-active-view="true"><section {root}>'
                            f'<div role="tabpanel" id="target" aria-labelledby="{labelled}"{"" if clicked else " hidden"}>'
                            f'{body}</div></section></div></div>'))

                    class UI:
                        def js(self, script):
                            return js(script)

                        def wait(self, script):
                            assert js(script)

                        def click_revealed_selector(self, xpath):
                            assert js("return document.evaluate(" + json.dumps(xpath) + ",document,null,7,null).snapshotLength===1")
                            clicked.append(xpath)

                    ui = UI()

                    def invoke():
                        if page == "19":
                            return probe.open_backup_settings(ui)
                        return probe.open_resource_settings(ui, js, ui.wait)

                    if mode == "valid":
                        invoke()
                        self.assertEqual(len(clicked), 1)
                        self.assertIn(text, clicked[0])
                    else:
                        with self.assertRaises(AssertionError):
                            invoke()

    def test_resource_settings_requires_real_current_tab_and_unique_enabled_refresh(self):
        probe = load_probe()
        modes = (
            "templates", "already_selected", "already_selected_collapsed_rail",
            "already_selected_expanded_rail", "wrong_page", "missing", "duplicate",
            "disabled_tab", "missing_tab", "duplicate_tab", "failed_open",
            "missing_refresh", "duplicate_refresh", "disabled_refresh", "hidden_refresh",
            "panel_hidden", "wrong_panel", "duplicate_panel", "duplicate_settings",
            "missing_controls", "controls_mismatch",
        )
        for mode in modes:
            with self.subTest(mode=mode):
                state = {
                    "selected": mode not in ("templates", "failed_open"),
                    "rail_expanded": mode in ("already_selected_expanded_rail",),
                }
                clicks = []

                def js(script):
                    selected = state["selected"]
                    expanded = state["rail_expanded"]
                    refresh = '<button>刷新工作区能力设置</button>'
                    if mode == "missing_refresh": refresh = ''
                    if mode == "duplicate_refresh": refresh += refresh
                    if mode == "disabled_refresh": refresh = refresh.replace('<button>', '<button disabled>')
                    if mode == "hidden_refresh": refresh = '<div hidden>' + refresh + '</div>'
                    settings = '<section aria-label="工作区能力设置与连接">' + refresh + '</section>'
                    if mode == "duplicate_settings": settings += settings
                    if mode == "wrong_panel": settings = '<p>其他面板</p>'
                    controls = '' if mode == "missing_controls" else ' aria-controls="probe-resources-panel"'
                    tab = '<button role="tab"' + controls + ' aria-selected="' + str(selected).lower() + '"' + (' disabled' if mode == "disabled_tab" else '') + '>接入来源与运行设置</button>'
                    if mode == "missing_tab": tab = ''
                    if mode == "duplicate_tab": tab += tab
                    rail = '<aside class="sideglass-rail"' + ("" if expanded else " hidden") + '>' + tab + '</aside>'
                    def surface_for(panel_id):
                        panel = '<div id="' + panel_id + '" role="tabpanel"' + (" hidden" if mode == "panel_hidden" else "") + '>' + settings + '</div>'
                        if mode == "duplicate_panel": panel += panel
                        return ('<section aria-label="资源与扩展内容">'
                                '<button class="sideglass-dock-toggle" aria-expanded="' + str(expanded).lower() + '"></button>'
                                + rail + panel + '</section>')

                    panel_id = "other-panel" if mode == "controls_mismatch" else "probe-resources-panel"
                    surface = surface_for(panel_id)
                    markup = '' if mode == "missing" else surface
                    if mode == "duplicate": markup += surface_for("probe-resources-panel-2")
                    markup += '<div hidden>' + surface_for("probe-resources-panel-hidden") + '</div>'
                    page = "03" if mode == "wrong_page" else "15"
                    return evaluate(script, '<main data-current-page-id="' + page + '"></main>' + markup)

                class UI:
                    def click_selector(self, selector, reason=None):
                        clicks.append(selector)
                        assert selector.startswith('.sideglass-dock-toggle[aria-expanded=')
                        state["rail_expanded"] = '"false"' in selector

                    def click_revealed_selector(self, selector):
                        assert "@role='tab'" in selector and "接入来源与运行设置" in selector
                        clicks.append(selector)
                        assert state["rail_expanded"], "tab requires expanded side rail"
                        state["selected"] = mode != "failed_open"

                def wait(script): self.assertTrue(js(script), "Current unique visible resource controls are required")

                if mode in ("templates", "already_selected", "already_selected_collapsed_rail", "already_selected_expanded_rail"):
                    view = probe.open_resource_settings(UI(), js, wait)
                    self.assertTrue(view["refresh_enabled"])
                    self.assertEqual(js(probe.RESOURCE_SETTINGS_OBSERVATION)["refresh_enabled"], True)
                    if mode in ("already_selected", "already_selected_collapsed_rail", "already_selected_expanded_rail"):
                        self.assertEqual(len(clicks), 0, "selected panel must not force the side rail open")
                    else:
                        self.assertEqual(len(clicks), 3, "unselected tab uses real side rail toggle and tab: " + repr(clicks))
                        self.assertEqual(state["rail_expanded"], False)
                        self.assertEqual(state["selected"], True)
                else:
                    with self.assertRaises(AssertionError): probe.open_resource_settings(UI(), js, wait)

    def test_short_context_label_requires_full_ui_diagnostic_and_exact_core_identity(self):
        probe = load_probe()
        expected_id = "knowledge-" + "a" * 64
        for mode in ("correct", "wrong_ui_id", "wrong_core_id", "wrong_provenance", "duplicate_diagnostic"):
            with self.subTest(mode=mode):
                state, actions = {"diagnostic": False}, []
                grant = {"schema": "archeaxis.context-grant/v1", "knowledge_id": expected_id,
                         "state": "candidate", "consumer": "local-machine",
                         "provenance": [{"kind": "knowledge", "knowledge_id": expected_id}]}
                if mode == "wrong_ui_id": grant["knowledge_id"] = "another-knowledge"
                if mode == "wrong_provenance": grant["provenance"][0]["knowledge_id"] = "another-knowledge"
                def js(script):
                    markup = '<section aria-label="项目记忆与上下文内容"><p>固定知识：knowledge…aaaa</p><button data-diagnostic-label="完整上下文授权">状态与诊断</button></section>'
                    if state["diagnostic"]:
                        detail = '<details open><summary>完整上下文授权 · 操作与回执 · synthetic</summary><pre>' + json.dumps(grant) + '</pre></details>'
                        markup += '<section aria-label="诊断控制台">' + detail + (detail if mode == "duplicate_diagnostic" else '') + '</section>'
                    return evaluate(script, markup)
                class UI:
                    def __init__(self): self.js = js
                    def click_revealed_selector(self, selector):
                        assert "data-diagnostic-label='完整上下文授权'" in selector
                        actions.append("open-real-diagnostic")
                        state["diagnostic"] = True
                    def click_revealed(self, label, scope):
                        assert label == "关闭运行诊断" and scope == "//*[@role='dialog']"
                        actions.append("close-real-diagnostic")
                        state["diagnostic"] = False
                def read(operation, payload):
                    self.assertEqual((operation, payload), ("knowledge_get", {"id": expected_id}))
                    return {"knowledge_id": "another-knowledge" if mode == "wrong_core_id" else expected_id, "status": "accepted"}
                def wait(script): self.assertTrue(js(script), "Unique visible current diagnostic required")
                if mode == "correct":
                    probe.assert_ui_grant_knowledge(UI(), read, wait, expected_id)
                else:
                    with self.assertRaises(AssertionError): probe.assert_ui_grant_knowledge(UI(), read, wait, expected_id)
                self.assertEqual(actions, ["open-real-diagnostic", "close-real-diagnostic"])
                self.assertFalse(state["diagnostic"])

    def test_closed_import_opens_real_summary_before_trusted_file_input(self):
        probe = load_probe()
        for initially_open in (False, True):
            state, commands, clicks, evidence = {"open": initially_open}, [], [], []
            def js(script):
                markup = '<main data-current-page-id="16"></main><details class="exchange-folder-import"' + (' open' if state["open"] else '') + '><summary>批量导入文件夹</summary><input type="file" aria-label="选择文件夹"></details>'
                markup += '<section hidden><details class="exchange-folder-import"><summary>旧视图</summary><input type="file" aria-label="选择文件夹"></details></section>'
                return evaluate(script, markup)
            ui = probe.GroupedUI(js, lambda _: None, lambda *_: "file", lambda *args: commands.append(args), evidence)
            def click(selector):
                self.assertTrue(selector.endswith("/summary"))
                self.assertFalse(commands, "No file selection before the visible disclosure opens")
                clicks.append(selector)
                state["open"] = True
            with patch.object(ui, "click_revealed_selector", click):
                ui.upload_directory(ROOT / ".project-local" / "not-created-disclosure-fixture")
            self.assertEqual(len(clicks), 0 if initially_open else 1)
            self.assertEqual([row[1] for row in commands], ["value"])
            self.assertEqual(evidence[0]["action"], "folder_import_disclosure")
            self.assertFalse(evidence[0]["business_completion"])
            self.assertEqual(evidence[1]["action"], "trusted_directory_upload")

    def test_import_refuses_bad_scope_failed_open_and_hidden_or_disabled_input(self):
        probe = load_probe()
        base = '<details class="exchange-folder-import"><summary>批量导入文件夹</summary><input type="file" aria-label="选择文件夹"></details>'
        for mode in ("wrong_page", "missing", "ambiguous", "hidden", "disabled", "no_summary", "failed_open", "input_hidden"):
            with self.subTest(mode=mode):
                state, commands = {"open": False}, []
                def js(script):
                    markup = "" if mode == "missing" else base
                    if state["open"]: markup = markup.replace('<details ', '<details open ')
                    if mode == "ambiguous": markup += markup
                    if mode == "hidden": markup = '<section hidden>' + markup + '</section>'
                    if mode == "disabled": markup = markup.replace('type="file"', 'type="file" disabled')
                    if mode == "input_hidden": markup = markup.replace('type="file"', 'type="file" hidden')
                    if mode == "no_summary": markup = markup.replace('<summary>批量导入文件夹</summary>', '')
                    page = "03" if mode == "wrong_page" else "16"
                    return evaluate(script, '<main data-current-page-id="' + page + '"></main>' + markup)
                ui = probe.GroupedUI(js, lambda _: None, lambda *_: "file", lambda *args: commands.append(args), [])
                def click(_):
                    state["open"] = mode != "failed_open"
                with patch.object(ui, "click_revealed_selector", click), self.assertRaises(AssertionError):
                    ui.upload_directory(ROOT / ".project-local" / "not-created-disclosure-fixture")
                self.assertEqual(commands, [], "Invalid disclosure must not upload any file")

    def test_reader_attributes_open_same_associated_panel_or_fail_closed(self):
        probe = load_probe()
        for mode in ("closed", "open", "failed_open", "wrong_panel", "duplicate_control", "missing_toolbar"):
            state, clicks = {"open": mode == "open"}, []
            def js(script):
                control = '<button aria-controls="metadata" aria-expanded="' + ('true' if state["open"] else 'false') + '">属性与引用</button>'
                if mode == "duplicate_control": control += control
                toolbar_class = "missing-toolbar" if mode == "missing_toolbar" else "stitch-reader-toolbar"
                markup = '<section aria-label="阅读与编辑文档视图"><div class="' + toolbar_class + '">' + control + '</div>'
                panel = '<aside id="metadata"' + ('' if state["open"] else ' hidden') + '>内容详情</aside>'
                return evaluate(script, markup + (panel if mode != "wrong_panel" else '') + '</section>' + (panel if mode == "wrong_panel" else ''))
            class UI:
                def click_revealed_selector(self, selector):
                    clicks.append(selector)
                    state["open"] = mode != "failed_open"
            if mode in ("closed", "open"):
                probe.open_reader_attributes(UI(), js)
                self.assertEqual(len(clicks), 1 if mode == "closed" else 0)
            else:
                with self.assertRaises(AssertionError): probe.open_reader_attributes(UI(), js)
                self.assertEqual(len(clicks), 1 if mode == "failed_open" else 0)


if __name__ == "__main__":
    unittest.main()
