"""Real candidate Tauri WebDriver engineering probe; no installed/human signoff."""

from __future__ import annotations

import argparse
import base64
import ctypes
import hashlib
import http.client
import io
import json
import os
import re
import socket
import subprocess
import sys
import time
import traceback
import uuid
from contextlib import suppress
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from aaos01_office_runtime_loop import REPO, identity, load
from native_tcp_listeners import tcp_listener_rows

# A positive floor for the owned-exit wait when confirmation used the whole
# shared budget. It is an observation window, not an extra budget grant.
# 0.5s was measured too short: the installed journey at 41767729062 still had a
# live host after 0.5s and exited on the cleanup retry, so a consumed budget needs
# a window a real exit can finish in. 5.0s was still too short on the full CI run
# at f1d64b26 (41826675383) where the host teardown under load exceeded it; the
# floor stays bounded and independent of the shared budget field.
MIN_EXIT_OBSERVATION_SECONDS = 10.0


class _GroupedJourneyCompleteError(Exception):
    """Internal branch completion; never bypasses the shared finally checks."""


class WebDriverProtocolError(RuntimeError):
    def __init__(self, value):
        self.value = value
        super().__init__(value)


def validate_owned_close_confirmation(identity, observed):
    """Fail closed before acting on this synthetic journey's native prompt."""
    assert identity and identity.get("pid") and identity.get("created"), "Owned launch identity missing"
    assert observed["pid"] == identity["pid"] and observed["created"] == identity["created"], "Native confirmation process identity mismatch"
    assert observed["class"] == "#32770" and observed["visible"], "Native confirmation window missing"
    assert observed["owner"] in observed["main_windows"] and observed["owner"], "Native confirmation owner mismatch"
    assert observed["title"] == "确认退出星环知识系统", "Unknown native confirmation title"
    expected = "还有未保存的草稿。\n\n选择“是”将放弃尚未保存的页面内容并退出。\n选择“否”返回保存或保留文字。"
    assert expected in [text.replace("\r\n", "\n") for text in observed["text"]], "Unknown native confirmation text"
    assert observed["default_button_id"] == 7, "Native confirmation must default to NO"
    for number in (6, 7):
        button = observed["buttons"][str(number)]
        assert button["hwnd"] and button["pid"] == identity["pid"], "Native confirmation button ownership mismatch"
        assert button["class"] == "Button" and button["id"] == number and button["is_child"], "Native confirmation button identity mismatch"


def observe_owned_close_confirmation(owned, identity, host):
    """Read only this launch's Win32 metadata; never inspect foreign dialogs."""
    from ctypes import wintypes

    rows = [row for row in native_process_rows() if row["pid"] == identity["pid"]]
    if not rows:
        # A clean exit can finish between poll() and this metadata snapshot.
        # Missing metadata permits no window action; only the held Popen's exit
        # can qualify that case. A still-live or recycled PID remains a failure.
        assert host.poll() is not None, "Live owned host identity unavailable"
        return None
    assert len(rows) == 1 and rows[0]["created"] == identity["created"], "Owned host creation identity changed"
    user = owned.user
    user.GetWindow.argtypes = [wintypes.HWND, wintypes.UINT]
    user.GetWindow.restype = wintypes.HWND
    user.GetDlgItem.argtypes = [wintypes.HWND, ctypes.c_int]
    user.GetDlgItem.restype = wintypes.HWND
    user.GetDlgCtrlID.argtypes = [wintypes.HWND]
    user.GetDlgCtrlID.restype = ctypes.c_int
    user.IsChild.argtypes = [wintypes.HWND, wintypes.HWND]
    user.IsChild.restype = wintypes.BOOL
    user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    user.GetWindowTextW.restype = ctypes.c_int
    user.SendMessageTimeoutW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM,
        wintypes.LPARAM, wintypes.UINT, wintypes.UINT, ctypes.POINTER(ctypes.c_size_t)]
    user.SendMessageTimeoutW.restype = wintypes.LPARAM
    windows = owned.list()
    dialogs = [row for row in windows if row["class"] == "#32770" and row["visible"]]
    if not dialogs:
        return None
    assert len(dialogs) == 1, "Ambiguous owned native confirmation"
    dialog = dialogs[0]
    hwnd = dialog["hwnd"]
    title = ctypes.create_unicode_buffer(512)
    user.GetWindowTextW(hwnd, title, len(title))
    pid = wintypes.DWORD()
    user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    default = ctypes.c_size_t()
    assert user.SendMessageTimeoutW(hwnd, 0x0400, 0, 0, 2, 1000, ctypes.byref(default)), "Native default-button query failed"
    assert default.value >> 16 == 0x534B, "Native default-button identity missing"
    children = []
    user.EnumChildWindows.argtypes = [wintypes.HWND, owned.callback, wintypes.LPARAM]
    user.EnumChildWindows.restype = wintypes.BOOL

    @owned.callback
    def collect(child, _):
        text = ctypes.create_unicode_buffer(2048)
        user.GetWindowTextW(child, text, len(text))
        if text.value:
            children.append(text.value)
        return True

    # Microsoft documents EnumChildWindows' return value as "not used":
    # https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-enumchildwindows
    # The earlier nonzero-return assert was newly introduced by this patch,
    # not a valid Win32 success contract. Require observed child text instead;
    # exact prompt/default-NO/child-button/PID/creation checks remain mandatory.
    user.EnumChildWindows(hwnd, collect, 0)
    assert children, "Native confirmation children were not observed"
    buttons = {}
    for number in (6, 7):
        button = user.GetDlgItem(hwnd, number)
        owner = wintypes.DWORD()
        user.GetWindowThreadProcessId(button, ctypes.byref(owner))
        name = ctypes.create_unicode_buffer(64)
        user.GetClassNameW(button, name, len(name))
        buttons[str(number)] = {"hwnd": int(button or 0), "pid": owner.value,
            "class": name.value, "id": user.GetDlgCtrlID(button), "is_child": bool(user.IsChild(hwnd, button))}
    return {"hwnd": hwnd, "pid": pid.value, "created": identity["created"],
        "class": dialog["class"], "visible": dialog["visible"],
        "owner": int(user.GetWindow(hwnd, 4) or 0),
        "main_windows": [row["hwnd"] for row in windows if row["class"] == "Tauri Window"],
        "title": title.value, "text": children, "default_button_id": default.value & 0xFFFF,
        "buttons": buttons}


def confirm_synthetic_close(host, identity, record, timeout, observe, choose):
    """One scoped YES only for known synthetic drafts, inside the same 15s budget."""
    assert identity and identity.get("pid") == host.pid and identity.get("created"), "Owned launch identity missing"
    deadline = time.monotonic() + timeout
    while host.poll() is None and time.monotonic() < deadline:
        observed = observe()
        if observed is not None:
            record["native_confirmation"] = {"observation": observed, "chosen_button_id": 6,
                "authorization": "EXPLICIT_SYNTHETIC_JOURNEY_ONLY", "posted": False}
            validate_owned_close_confirmation(identity, observed)
            assert choose(observed), "Owned native YES message failed"
            record["native_confirmation"].update(posted=True, action="OWNED_BUTTON_BM_CLICK_NOT_PHYSICAL_INPUT")
            break
        time.sleep(.05)
    # The remaining-time subtraction can round a hair above the shared budget when
    # the host has already exited (deadline = t0 + budget may round up while t0 is
    # subtracted again). Never return more than the budget the caller declared.
    return max(0.0, min(timeout, deadline - time.monotonic()))


def confirm_owned_synthetic_close(host, identity, record, timeout):
    native = load("synthetic_close_owned_windows", REPO / "scripts/probes/aaos_native_menu_exit.py")
    owned = native.OwnedWindows(host.pid)

    def observe():
        return observe_owned_close_confirmation(owned, identity, host)

    def choose(observed):
        # Recheck HWND/owner/text/default/buttons and PID creation immediately
        # before the targeted message. A stale or unknown dialog is never accepted.
        current = observe()
        validate_owned_close_confirmation(identity, current)
        assert current == observed, "Native confirmation changed before selection"
        return bool(owned.user.PostMessageW(current["buttons"]["6"]["hwnd"], 0x00F5, 0, 0))

    return confirm_synthetic_close(host, identity, record, timeout, observe, choose)


def read_owned_core_shutdown_report(work):
    """Read one bounded, allowlisted file from this synthetic journey only."""
    path = work / "data" / "core-shutdown-result.json"
    try:
        for item in (work, path.parent, path):
            # lstat reparse metadata also works on the supported Python 3.11.
            if item.is_symlink() or getattr(item.lstat(), "st_file_attributes", 0) & 0x400:
                return {"status": "REFUSED_LINK"}
        with path.open("rb") as stream:
            raw = stream.read(16385)
    except FileNotFoundError:
        return {"status": "MISSING"}
    except OSError as error:
        return {"status": "READ_ERROR", "error_type": type(error).__name__}
    if len(raw) > 16384:
        return {"status": "TOO_LARGE", "limit_bytes": 16384}
    result = {"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}
    try:
        value = json.loads(raw)
    except (UnicodeDecodeError, ValueError):
        return dict(result, status="INVALID_JSON")
    if not (isinstance(value, dict) and all(key in value for key in ("pid", "method", "outcome",
            "request_acknowledged", "forced_attempted", "return_code", "wait_reaped", "elapsed_ms"))
            and type(value.get("pid")) is int and 0 < value["pid"] < 2 ** 32
            and type(value.get("method")) is str and value["method"] in {"session_http", "legacy_stdio"}
            and type(value.get("outcome")) is str and value["outcome"] in {"UNKNOWN", "ALREADY_EXITED", "FORCED", "GRACEFUL", "ERROR"}
            and all(type(value.get(key)) is bool for key in ("request_acknowledged", "forced_attempted", "wait_reaped"))
            and (value.get("return_code") is None or (type(value["return_code"]) is int and -(2 ** 31) <= value["return_code"] < 2 ** 31))
            and type(value.get("elapsed_ms")) is int and 0 <= value["elapsed_ms"] < 2 ** 64):
        return dict(result, status="INVALID_SCHEMA")
    return dict(result, status="READ_OK", attribution="FILE_SNAPSHOT_ONLY_MAY_PREDATE_THIS_HOST_EXIT",
                report={key: value[key] for key in ("pid", "method", "outcome", "request_acknowledged",
                    "forced_attempted", "return_code", "wait_reaped", "elapsed_ms")})


def read_owned_host_close_trace(work, launch_identity):
    """Bounded passive diagnostics, attributed to this held Host launch only."""
    path = work / "data" / "host-close-trace.json"
    limit = 32768
    try:
        for item in (*reversed(path.parents), path):
            if item.is_symlink() or getattr(item.lstat(), "st_file_attributes", 0) & 0x400:
                return {"status": "REFUSED_LINK"}
        with path.open("rb") as stream:
            raw = stream.read(limit + 1)
    except FileNotFoundError:
        return {"status": "MISSING"}
    except OSError as error:
        return {"status": "READ_ERROR", "error_type": type(error).__name__}
    if len(raw) > limit:
        return {"status": "TOO_LARGE", "limit_bytes": limit}
    result = {"bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}
    try:
        value = json.loads(raw)
    except (UnicodeDecodeError, ValueError):
        return dict(result, status="INVALID_JSON")
    if not (isinstance(value, dict) and value.get("schema") == "archeaxis/host-close-trace/v1"
            and type(value.get("host_pid")) is int
            and type(value.get("host_trace_started_unix_ms")) is int
            and isinstance(value.get("events"), list) and len(value["events"]) <= 64):
        return dict(result, status="INVALID_SCHEMA")
    if value["host_pid"] != launch_identity["pid"]:
        return dict(result, status="FOREIGN_HOST")
    # Windows process creation timestamps are 100 ns ticks since 1601, whereas
    # the Rust trace marker uses Unix milliseconds. Preserve millisecond precision.
    created = launch_identity["created"]
    if type(created) is not int or created < 116444736000000000:
        return dict(result, status="INVALID_LAUNCH_IDENTITY")
    if value["host_trace_started_unix_ms"] < created // 10000 - 11644473600000:
        return dict(result, status="STALE_HOST_TRACE")
    fields = {
        "EXIT_COMMAND": {}, "CLOSE_EVENT": {}, "ALREADY_EXITING": {},
        "FRONTEND_CHECK_REQUESTED": {"fresh": bool},
        "FALLBACK_CONFIRMATION": {}, "FRONTEND_RESPONSE": {"dirty": bool},
        "CONFIRMATION_STARTED": {"unresponsive": bool},
        "CONFIRMATION_RETURNED": {"accepted": bool, "yes": bool},
        "BACKEND_EXIT_REQUESTED": {},
        "BACKEND_EXIT_RETURNED": {"core_pid": int, "outcome": str, "return_code": int},
        "APP_EXIT_REQUESTED": {"exit_code": int},
        "APP_EXIT_DISPATCH_RETURNED": {"exit_code": int},
        "RUN_EXIT_REQUESTED_ENTER": {"exit_code": int},
        "RUN_EXIT_REQUESTED_RETURN": {"exit_code": int},
        "RUN_EXIT_ENTER": {},
    }
    events = []
    for event in value["events"]:
        if not (isinstance(event, dict) and isinstance(event.get("stage"), str)
                and type(event.get("elapsed_ms")) is int and 0 <= event["elapsed_ms"] < 2 ** 64
                and isinstance(event.get("detail"), dict)
                and (event.get("request_id") is None or (isinstance(event["request_id"], str)
                    and re.fullmatch(r"close-[0-9]{1,20}", event["request_id"])))):
            return dict(result, status="INVALID_SCHEMA")
        stage = event["stage"]
        if stage not in fields:
            continue
        detail = {}
        for key, kind in fields[stage].items():
            item = event["detail"].get(key)
            if stage in {"APP_EXIT_DISPATCH_RETURNED", "RUN_EXIT_REQUESTED_ENTER", "RUN_EXIT_REQUESTED_RETURN"}:
                if key in event["detail"] and (item is None or (type(item) is int and item in {0, 1})):
                    detail[key] = item
                continue
            if type(item) is kind:
                if kind is str and item not in {"UNKNOWN", "ALREADY_EXITED", "FORCED", "GRACEFUL", "ERROR", "NO_OWNED_CORE"}:
                    continue
                if kind is int and not -(2 ** 31) <= item < 2 ** 32:
                    continue
                detail[key] = item
        events.append({"stage": stage, "request_id": event.get("request_id"),
                       "elapsed_ms": event["elapsed_ms"], "detail": detail})
    return dict(result, status="READ_OK", host_pid=value["host_pid"],
                host_trace_started_unix_ms=value["host_trace_started_unix_ms"], events=events)


def owned_exit_timeout_snapshot(host, launch_identity, work):
    """Passive snapshot before cleanup retries; no IPC, window text or actions."""
    result = {"stage": "AFTER_WAIT_TIMEOUT_BEFORE_CLEANUP_RETRY",
              "launch_identity": dict(launch_identity), "popen_exit_code": host.poll()}
    try:
        rows = [row for row in native_process_rows() if row["pid"] == launch_identity["pid"]]
        result["observed_processes"] = [{"pid": row["pid"], "created": row["created"]} for row in rows]
        result["same_creation_observed"] = len(rows) == 1 and rows[0]["created"] == launch_identity["created"]
        if result["same_creation_observed"]:
            native = load("exit_timeout_owned_windows", REPO / "scripts/probes/aaos_native_menu_exit.py")
            windows = native.OwnedWindows(host.pid).list()
            result["windows"] = [{key: row[key] for key in ("hwnd", "class", "visible", "thread")}
                                 for row in windows[:64]]
            result["windows_truncated"] = len(windows) > 64
    except (OSError, RuntimeError, ValueError) as error:
        result["window_snapshot_error_type"] = type(error).__name__
    result["core_shutdown_result"] = read_owned_core_shutdown_report(work)
    result["host_close_trace"] = read_owned_host_close_trace(work, launch_identity)
    return result


def request_owned_product_exit(host, launch_identity, live_rows, request_exit, receipt, *, confirm_synthetic=None, diagnose_timeout=None, nudge_exit=None):
    """Exit ACK may disappear with WebView; only this owned process's exit 0 qualifies."""
    assert launch_identity and launch_identity["pid"] == host.pid, "Owned launch identity missing"
    assert any(row["pid"] == host.pid and row["created"] == launch_identity["created"]
               for row in live_rows), "Owned host creation identity changed"
    assert host.poll() is None, "Owned host exited before requested product exit"
    record = {"pid": host.pid, "created": launch_identity["created"], "requested": True}
    receipt.setdefault("requested_product_exits", []).append(record)
    record["attempt_number"] = len(receipt["requested_product_exits"])
    request_started = time.monotonic()
    try:
        reply = request_exit()
    except OSError as error:
        record.update(ack="TRANSPORT_CLOSED", error_type=type(error).__name__)
    except WebDriverProtocolError as error:
        message = error.value.get("message")
        detached_on_exit = error.value.get("error") == "target frame detached" and isinstance(message, str) and re.fullmatch(
            r"target frame detached\n  \(failed to check if window was closed: "
            r"disconnected: Unable to receive message from renderer\)"
            r"(?:\n  \(Session info: MicrosoftEdge=\d+\.\d+\.\d+\.\d+\))?", message)
        if error.value.get("error") not in {"no such window", "invalid session id"} and not detached_on_exit:
            raise
        record.update(ack="TRANSPORT_CLOSED", error_type=error.value["error"])
    else:
        if reply is None:
            record["ack"] = "MISSING_ON_EXIT"
        else:
            assert isinstance(reply, dict) and reply.get("ok") is True and "value" in reply, reply
            record["ack"] = "CONFIRMED"
    record["ack_elapsed_ms"] = round((time.monotonic() - request_started) * 1000, 3)
    timeout = 15
    record["shared_exit_budget_seconds"] = timeout
    confirmation_started = time.monotonic()
    try:
        if confirm_synthetic is not None:
            timeout = confirm_synthetic(record, timeout)
            assert 0 <= timeout <= 15, "Native confirmation exceeded the original exit budget"
    finally:
        record["confirmation_observation"] = {
            "enabled": confirm_synthetic is not None,
            "elapsed_ms": round((time.monotonic() - confirmation_started) * 1000, 3),
            "owned_yes_posted": record.get("native_confirmation", {}).get("posted") is True}
    # No native dialog appeared and the host is still alive: the product already ran
    # its app-exit sequence but the WebView2/WebDriver session kept the process open.
    # Installed runs 41826675383 and 41837406520 ended only when another WebDriver
    # command arrived; run 41847524167 deleted the session instead, lost the ability
    # to send any further command (invalid session id) and still timed out. Keep the
    # session and re-invoke the same product exit as a recorded harness nudge (never
    # after an owned YES), then let the bounded wait judge the process exit.
    if nudge_exit is not None and host.poll() is None and not record["confirmation_observation"]["owned_yes_posted"]:
        nudge_started = time.monotonic()
        try:
            reply = nudge_exit()
            record["exit_nudge"] = {
                "status": "CONFIRMED" if isinstance(reply, dict) and reply.get("ok") is True else "UNEXPECTED_REPLY",
                "elapsed_ms": round((time.monotonic() - nudge_started) * 1000, 3)}
        except Exception as error:
            # The nudge only wakes the attached session. The owned process exit stays
            # the qualification, so a failed nudge is recorded and the wait still runs.
            record["exit_nudge"] = {
                "status": "FAILED", "error_type": type(error).__name__,
                "elapsed_ms": round((time.monotonic() - nudge_started) * 1000, 3)}
    # A confirmation that consumed the whole shared budget must not turn this into
    # wait(0.0): that fails instantly without observing anything and used to be
    # reported as if the owned host had failed to exit. Keep the budget field
    # intact, record that it was exhausted, and give the wait a bounded fallback
    # window so a real exit can still finish and the overrun stays visible.
    record["budget_exhausted_by_confirmation"] = timeout <= 0
    wait_timeout = timeout if timeout > 0 else MIN_EXIT_OBSERVATION_SECONDS
    if timeout <= 0:
        record["wait_timeout_floor_seconds"] = MIN_EXIT_OBSERVATION_SECONDS
    record["wait_timeout_seconds"] = wait_timeout
    wait_started = time.monotonic()
    try:
        code = host.wait(timeout=wait_timeout)
    except subprocess.TimeoutExpired:
        record["wait_result"] = "TIMEOUT"
        record["wait_elapsed_ms"] = round((time.monotonic() - wait_started) * 1000, 3)
        record["request_to_timeout_ms"] = round((time.monotonic() - request_started) * 1000, 3)
        if diagnose_timeout is not None:
            observation_started = time.monotonic()
            try:
                record["timeout_snapshot"] = diagnose_timeout()
            except Exception as error:
                record["timeout_snapshot_error_type"] = type(error).__name__
            record["timeout_snapshot_elapsed_ms"] = round((time.monotonic() - observation_started) * 1000, 3)
        raise  # Preserve the first timeout; finally cleanup is a separate attempt.
    record["wait_result"] = "RETURNED"
    record["wait_elapsed_ms"] = round((time.monotonic() - wait_started) * 1000, 3)
    record["request_to_wait_return_ms"] = round((time.monotonic() - request_started) * 1000, 3)
    exited = code == 0 and host.poll() == 0
    receipt.setdefault("host_shutdowns", []).append({
        "pid": host.pid, "created": launch_identity["created"], "ack": record["ack"],
        "exited": exited, "exit_code": code, "method": "product_exit_application_attached_observer"})
    assert exited, "Owned host did not exit normally with product exit code 0"


def click_current_element(request, find, session, selector):
    """Only retry explicit stale-before-click refusal; never replay unknown ACK."""
    for attempt in range(3):
        element = find("xpath", selector)
        try:
            return request("POST", f"/session/{session}/element/{element}/click", {})
        except WebDriverProtocolError as error:
            if error.value.get("error") != "stale element reference" or attempt == 2:
                raise


def accept_native_alert(request, session, evidence):
    try:
        text = request("GET", f"/session/{session}/alert/text")
    except WebDriverProtocolError as error:
        if error.value.get("error") != "no such alert":
            raise
        evidence.append({"action": "native_alert_absent", "error": "no such alert"})
        return
    assert isinstance(text, str) and text, "Native confirm identity missing"
    request("POST", f"/session/{session}/alert/accept", {})
    evidence.append({"action": "trusted_native_alert_accept", "text": text})


def validate_conflict_branch(args):
    if args.installed_draft_conflict_loop:
        assert args.installer is not None, "Installed conflict requires parent-verified installer"
        assert not any((args.grouped_common_owner_loop, args.synthetic_course_loop,
                        args.synthetic_template_pagination, args.grouped_run_ai,
                        args.grouped_authored_intervention)), "Conflict branch cannot mix other fixtures"


def trusted_grouped_element_command(request, session, element_id, action, body):
    if action == "pointer_click":
        return request("POST", f"/session/{session}/actions", {"actions":[{
            "type":"pointer", "id":"grouped-owned-pointer", "parameters":{"pointerType":"mouse"},
            "actions":[{"type":"pointerMove", "origin":"viewport", "duration":0, **body},
                       {"type":"pointerDown", "button":0}, {"type":"pointerUp", "button":0}]}]})
    if action == "wheel":
        return request("POST", f"/session/{session}/actions", {"actions":[{
            "type":"wheel", "id":"grouped-owned-scroll", "actions":[{
                "type":"scroll", "origin":"viewport", "duration":100, **body}]}]})
    return request("POST", f"/session/{session}/element/{element_id}/{action}", body)

def navigate_rendered_product_page(ui, js, wait, page, accept_navigation_alert):
    """Restored routes may have no hash; observe the page and use visible navigation."""
    assert re.fullmatch(r"\d{2}", page), "Invalid product page"
    observed = js(r"""
const visible=n=>!!n&&n.getClientRects().length>0&&
 !n.closest('[hidden],[aria-hidden="true"],[inert]')&&
 getComputedStyle(n).visibility==='visible';
const pages=[...document.querySelectorAll('[aria-label="当前页面"][data-current-page-id]')].filter(visible);
const drawer=visible(document.querySelector('button[aria-label="打开产品导航"]'));
const sidebar=visible(document.querySelector('.navigation-sidebar'));
const menu=visible(document.querySelector('nav.stitch-workspace-menu[aria-label="应用菜单"]'))&&visible(document.querySelector('nav.stitch-workspace-dock[aria-label="工作空间快捷导航"]'));
const fused=document.querySelector('.app-shell[data-fusion-workspace]');
const fusedRail=fused?.querySelector('nav.fusion-rail[aria-label="工作区入口"]');
const identity=[...document.querySelectorAll('.stitch-page-identity[data-current-page-id]')].filter(visible);
const fusions=fused&&visible(fusedRail)?[...fused.querySelectorAll('main > [data-current-page-id]')].filter(visible):[];
return {page:fusions.length===1?fusions[0].dataset.currentPageId:identity.length===1?identity[0].dataset.currentPageId:pages.length===1?pages[0].getAttribute('data-current-page-id'):null,
 mode:visible(fusedRail)?'fusion':menu?'menu':drawer?'drawer':sidebar?'sidebar':null};
""")
    if observed["page"] == page:
        return
    assert observed["mode"] in {"fusion", "menu", "drawer", "sidebar"}, "No visible product navigation"
    if observed["mode"] in {"fusion", "menu"}:
        ui.accept_navigation_alert = accept_navigation_alert
        ui.page(page, confirm_navigation=True)
        return
    if observed["mode"] == "drawer":
        ui.click_selector('button[aria-label="打开产品导航"]', "css selector")
        scope = ".ui-navigation-drawer"
    else:
        scope = ".navigation-sidebar"
    selector = f'{scope} button[data-page-id="{page}"]'
    wait("const n=document.querySelector(" + json.dumps(selector) + ");"
         "if(!n||n.disabled||!n.getClientRects().length||n.closest('[hidden],[aria-hidden=\"true\"],[inert]'))return false;"
         "for(let a=n;a;a=a.parentElement){const s=getComputedStyle(a);"
         "if(s.display==='none'||s.visibility!=='visible')return false;}return true;")
    ui.click_selector(selector, "css selector")
    accept_navigation_alert()
    wait("return [...document.querySelectorAll('[aria-label=\"当前页面\"][data-current-page-id]')]"
         ".filter(n=>n.getClientRects().length>0).some(n=>n.getAttribute('data-current-page-id')==="
         + json.dumps(page) + ")")


def qualify_candidate_build(candidate, environment, host_identity, core_identity, manifest_identity, committed_paths):
    """Bind unchanged product bytes while permitting only this exact probe-only commit delta."""
    allowed = frozenset({
        "scripts/probes/aaos01_grouped_owner_loop.py",
        "scripts/probes/aaos01_tauri_webdriver_loop.py",
        "tests/test_native_navigation_entry.py",
        "tests/test_grouped_native_owner_probe.py",
    })
    assert candidate.get("status") == "PASS" and candidate.get("source_consistent") is True, "Unqualified candidate build"
    build = {"commit": candidate["source_commit"], "tree": candidate["source_tree"], "patch_sha256": candidate["source_patch_sha256"]}
    current = {"commit": environment["ARCHEAXIS_SOURCE_COMMIT"], "tree": environment["ARCHEAXIS_SOURCE_TREE"], "patch_sha256": environment["ARCHEAXIS_SOURCE_PATCH_SHA256"]}
    assert all(re.fullmatch(r"[a-f0-9]{40}", row[key]) for row in (build, current) for key in ("commit", "tree")), "Invalid compiled source identity"
    assert build["patch_sha256"] == current["patch_sha256"], "Candidate source mismatch"
    assert candidate["source_patch_sha256_after"] == build["patch_sha256"], "Candidate source changed during build"
    assert isinstance(committed_paths, list) and all(isinstance(path, str) for path in committed_paths), "Invalid committed source delta"
    if build["commit"] == current["commit"]:
        assert build["tree"] == current["tree"] and not committed_paths, "Same commit has inconsistent tree or delta"
    else:
        assert set(committed_paths).issubset(allowed), "Compiled product source changed outside exact probe/test allowance"
    assert host_identity["sha256"] == candidate["host_sha256"], "Candidate host mismatch"
    assert core_identity["sha256"] == candidate["core_sha256"], "Candidate Core mismatch"
    assert manifest_identity["sha256"] == candidate["backend_manifest_sha256"], "Candidate runtime manifest mismatch"
    return {
        "status": "PASS", "policy": "same-full-patch-and-exact-probe-only-commit-delta/v1",
        "build_source": build, "probe_source": current,
        "committed_changed_paths": sorted(set(committed_paths)), "allowed_probe_paths": sorted(allowed),
        "host_sha256": host_identity["sha256"], "core_sha256": core_identity["sha256"],
        "runtime_manifest": manifest_identity,
    }


NATIVE_FRONTEND_OBSERVATION_JS = r"""
const protocol = location.protocol;
const url = ['http:', 'https:', 'tauri:'].includes(protocol)
  ? protocol+'//'+location.host+location.pathname
  : protocol === 'about:' ? 'about:blank' : protocol;
return {
  url,
  document_state: document.readyState,
  bridge_ready: typeof window.__TAURI__?.core?.invoke === 'function',
  root_ready: !!document.querySelector('.app-shell[data-fusion-workspace],.app-shell[data-stitch-workspace]')
};
"""


def wait_for_native_frontend(js, launch_attempt, *, timeout=30):
    """Observe startup only; never call, replay or suppress a business command."""
    began = time.monotonic()
    evidence = {"status": "WAITING", "timeout_seconds": timeout}
    launch_attempt["frontend_readiness"] = evidence
    while True:
        try:
            observed = js(NATIVE_FRONTEND_OBSERVATION_JS)
        except BaseException:
            evidence.update(status="ERROR", seconds=time.monotonic() - began)
            raise
        evidence.update(last_observation=observed, seconds=time.monotonic() - began)
        if (observed["bridge_ready"] is True and observed["root_ready"] is True
                and observed["document_state"] in {"interactive", "complete"}):
            evidence["status"] = "PASS"
            return observed
        remaining = timeout - (time.monotonic() - began)
        if remaining <= 0:
            evidence["status"] = "TIMEOUT"
            raise TimeoutError("Owned native frontend startup readiness deadline")
        time.sleep(min(.15, remaining))


def verify_default_native_viewport(js, launch_attempt, required):
    """Measure the real installed WebView; never resize/emulate its viewport."""
    observed = js(r"""
const v=document.defaultView,s=v.screen;
return {
  logical_client:{width:v.innerWidth,height:v.innerHeight},
  outer_css:{width:v.outerWidth,height:v.outerHeight},
  screen_css:{width:s.width,height:s.height},
  available_screen_css:{width:s.availWidth,height:s.availHeight},
  device_pixel_ratio:v.devicePixelRatio
};
""")
    evidence = {
        "scope": "NATIVE_DEFAULT_VIEWPORT_PRECONDITION_ONLY",
        "required_logical_client": {"width": required[0], "height": required[1]},
        # Match the formal host's normal-window decoration/taskbar margins
        # (src-tauri/src/main.rs: startup_window_size).
        "required_startup_work_area": {"width": required[0] + 64, "height": required[1] + 96},
        "measurement": observed,
        "status": "INVALID_MEASUREMENT",
    }
    launch_attempt["default_viewport"] = evidence
    client = observed.get("logical_client", {}) if isinstance(observed, dict) else {}
    width, height = client.get("width"), client.get("height")
    if type(width) is not int or type(height) is not int or width <= 0 or height <= 0:
        raise RuntimeError("Installed native viewport measurement invalid")
    if width < required[0] or height < required[1]:
        available = observed.get("available_screen_css", {})
        work_width, work_height = available.get("width"), available.get("height")
        if (type(work_width) is not int or type(work_height) is not int
                or work_width <= 0 or work_height <= 0):
            evidence["status"] = "VIEWPORT_UNAVAILABLE_UNCLASSIFIED"
        elif work_width < required[0] + 64 or work_height < required[1] + 96:
            evidence["status"] = "ENVIRONMENT_VIEWPORT_UNAVAILABLE"
        else:
            # Sufficient observed screen area but a too-small actual WebView
            # must remain a distinct window/probe failure, not a runner excuse.
            evidence["status"] = "NATIVE_VIEWPORT_MISMATCH"
        raise RuntimeError(
            f"Installed default viewport {evidence['status']}: actual {width}x{height}, "
            f"requires at least {required[0]}x{required[1]} logical client pixels; "
            "see actual screen/work-area measurement (SUP-043/SUP-049)"
        )
    evidence["status"] = "PASS"
    return evidence


def verify_installed_brand(js, wait, click, screenshot, phase, window):
    """Check the shipped lockup and symbol by real rail/theme clicks, then restore the initial state."""
    sample = r"""
const shell=document.querySelector('.app-shell[data-knowledge-sidebar="true"]');
const rail=shell?.querySelector('aside.fusion-knowledge-sidebar[aria-label="主侧栏"]');
const images=rail?.querySelectorAll('.knowledge-brand-row > button.fusion-brand picture img.aaos-brand-mark');
const img=images?.length===1?images[0]:null;
const control=rail?.querySelector('button.knowledge-rail-collapse');
if(!img||!control||!img.currentSrc)return null;
const button=img.closest('button'), r=img.getBoundingClientRect(), box=rail.getBoundingClientRect();
const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
const visible=button.contains(hit)&&r.left>=Math.max(0,box.left)-0.5&&r.top>=Math.max(0,box.top)-0.5&&
 r.right<=Math.min(innerWidth,box.right)+0.5&&r.bottom<=Math.min(innerHeight,box.bottom)+0.5&&
 img.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&!img.closest('[hidden],[inert],[aria-hidden="true"]');
const collapsed=shell.dataset.knowledgeRailCollapsed==='true';
const style=getComputedStyle(img);
const transparent=[img,img.parentElement,button].every(el=>{
 const s=getComputedStyle(el);
 return s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.backgroundImage==='none'&&s.boxShadow==='none'&&
   s.filter==='none'&&s.opacity==='1'&&s.mixBlendMode==='normal'&&s.clipPath==='none'&&
   !el.hasAttribute('data-aaos-wall-readable')&&!el.hasAttribute('data-aaos-backdrop-guard');
});
return {theme:document.documentElement.dataset.aaosTheme,collapsed,visible,transparent,fit:style.objectFit,
 paint:[style.filter,style.opacity,style.mixBlendMode],
 button:!control.disabled&&control.getAttribute('aria-expanded')===String(!collapsed)?control.getAttribute('aria-label'):null,
 decoded:img.complete&&img.naturalWidth>0&&img.naturalHeight>0,natural:[img.naturalWidth,img.naturalHeight],
 asset:new URL(img.currentSrc).pathname.split('/').pop(),size:[r.width,r.height],position:[r.x,r.y],
 client:[innerWidth,innerHeight],page:shell.dataset.cabinPage};
"""
    rows = []
    for theme, collapsed, trigger in (("black", False, None), ("black", True, "折叠主侧栏"),
                                      ("white", True, "切换到纯白主题"), ("white", False, "展开主侧栏"),
                                      ("black", False, "切换到暗黑主题")):
        if trigger:
            click(f"//button[@aria-label='{trigger}']")
        expected = [639, 545] if collapsed else [1772, 557]
        asset = "AAOS-Icon" if collapsed else "AAOS-Lockup"
        wait("const s=(()=>{" + sample + "})();return !!s&&s.visible&&s.decoded&&s.theme===" +
             json.dumps(theme) + "&&s.collapsed===" + json.dumps(collapsed) +
             "&&s.natural[0]===" + str(expected[0]) + "&&s.natural[1]===" + str(expected[1]) + ";")
        value = js(sample)
        if not (value and value["theme"] == theme and value["collapsed"] is collapsed
                and value["button"] == ("展开主侧栏" if collapsed else "折叠主侧栏")
                and value["decoded"] is True and value["visible"] is True and value["fit"] == "contain"
                and value.get("paint") == ["none", "1", "normal"] and value.get("transparent") is True
                and value["natural"] == expected and min(value["size"]) > 0
                and re.fullmatch(asset + r"(?:-[\w-]+)?\.png", value["asset"])
                and value["client"] == window["client"] and value["page"] == window["page"]):
            raise RuntimeError(f"Installed sidebar mark mismatch: {phase} {theme} {asset}: {value}")
        rows.append(value)
        if len(rows) <= 4:
            width, height = window["client"]
            suffix = "" if len(rows) == 1 else f"-{theme}-{asset}"
            screenshot(f"installed-{phase}-{width}x{height}{suffix}.png")
    return rows


def verify_installed_viewports(js, wait, click, screenshot, launch_attempt, authority):
    """Drive the product's own fullscreen control and read back the real native window."""
    evidence = {"status": "INCOMPLETE", "observations": []}
    launch_attempt["installed_viewports"] = evidence
    for phase, fullscreen in (("default", False), ("fullscreen", True), ("restored", False)):
        width, height = authority.FULLSCREEN_VIEWPORT if fullscreen else authority.DEFAULT_VIEWPORT
        expected_label = "退出全屏" if fullscreen else "进入全屏"
        if phase != "default":
            trigger = "进入全屏" if fullscreen else "退出全屏"
            click(f"//button[@aria-label='{trigger}']")
        wait(f"""
const buttons=document.querySelectorAll('button[aria-label="{expected_label}"]');
const b=buttons[0],r=b?.getBoundingClientRect();
return buttons.length===1&&!b.disabled&&r.width>0&&r.height>0&&
  b.getAttribute('aria-pressed')==='{str(fullscreen).lower()}'&&
  innerWidth==={width}&&innerHeight==={height};
""")
        observed = js(r"""
const w=window.__TAURI__.window.getCurrentWindow();
return Promise.all([w.isFullscreen(),w.isMaximized(),w.isMinimized(),w.isVisible(),
  w.innerSize(),w.scaleFactor(),w.outerPosition()]).then(([full,maximized,minimized,visible,size,scale,pos])=>({
  full,maximized,minimized,visible,scale,position:[pos.x,pos.y],physical:[size.width,size.height],
  screen:[screen.width,screen.height],client:[innerWidth,innerHeight],dpr:devicePixelRatio,
  page:document.querySelector('main[aria-label="当前空间内容"] > [data-current-page-id]')?.dataset.currentPageId
}));
""")
        evidence["observations"].append({"phase": phase, "window": observed})
        if not (observed["full"] is fullscreen and observed["visible"] is True
                and observed["minimized"] is False and (fullscreen or observed["maximized"] is False)
                and observed["screen"] == list(authority.FULLSCREEN_VIEWPORT)
                and observed["client"] == [width, height] and observed["dpr"] == observed["scale"] > 0
                and observed["physical"] == [round(n * observed["scale"]) for n in (width, height)]
                and observed.get("page") and observed["page"] == evidence["observations"][0]["window"]["page"]):
            raise RuntimeError(f"Installed {phase} window failed native/CSS readback")
        if phase == "restored":
            if observed["position"] != evidence["observations"][0]["window"]["position"]:
                raise RuntimeError("Fullscreen exit did not restore the installed window position")
        else:
            evidence["observations"][-1]["brand"] = verify_installed_brand(
                js, wait, click, screenshot, phase, observed)
    evidence["status"] = "PASS"


def compatible_edge_versions(driver_version: str, runtime_version: str) -> bool:
    """Microsoft requires matching major/minor/build; patch updates are compatible.

    https://learn.microsoft.com/en-us/microsoft-edge/webdriver-chromium/
    """
    driver = re.fullmatch(r"Microsoft Edge WebDriver (\d+\.\d+\.\d+\.\d+)(?: \([^\r\n]+\))?", driver_version)
    runtime = re.fullmatch(r"Edg/(\d+\.\d+\.\d+\.\d+)", runtime_version)
    return bool(driver and runtime and driver[1].split(".")[:3] == runtime[1].split(".")[:3])


def confirm_restored_working_state(bridge, ui_click, wait, js, *, prepare_navigation=None):
    """Explicit rendered-UI decision; never bypass the post-restore journal fence."""
    before = bridge("ui_state_read")
    assert before["schema"] == "archeaxis.ui-working-state/v1"
    if before["recovery_requires_confirmation"] is False:
        if prepare_navigation is not None:
            prepare_navigation()
        return {"decision": "NOT_REQUIRED", "workspace_id": before["workspace_id"], "restore_epoch": before["restore_epoch"]}
    assert before["recovery_requires_confirmation"] is True
    assert isinstance(before["recovery_candidates"], dict)
    wait("return [...document.querySelectorAll('button')].some(b=>b.textContent==='保留恢复候选')")
    # Observe the UI's real invoke responses without changing arguments or results.
    js("""const original=window.__TAURI__,invoke=original.core.invoke;
window.__aaosRecoveryOriginal=original;
window.__aaosRecoveryObservation={seq:0,pending:0,events:[],replies:[]};
const observed=async function(command,args){
 const operation=args?.request?.operation;
 if(command!=='core_command'||!['ui_state_recover','ui_state_write'].includes(operation))return invoke(command,args);
 const o=window.__aaosRecoveryObservation,b=args?.request?.payload?.body??{},id=++o.seq;
 const basis={workspace_id:b.workspace_id,restore_epoch:b.restore_epoch,state_revision:b.state_revision};
 o.pending++;o.events.push({id,phase:'dispatch',operation,basis:structuredClone(basis)});
 try{const value=await invoke(command,args);o.replies.push({id,operation,value:structuredClone(value)});
 o.events.push({id,phase:'ack',operation,status:value?.status});return value;
 }catch(error){o.events.push({id,phase:'unknown',operation,error_kind:'INVOKE_REJECTED'});throw error;
 }finally{o.pending--;o.seq++;o.events.push({id,phase:'settled',operation});}
};
window.__TAURI__={...original,core:{...original.core,invoke:observed}};
if(window.__TAURI__.core.invoke!==observed)throw new Error('Recovery observer installation refused');""")
    def safe_summary(value):
        return {key: value.get(key) for key in ("workspace_id", "restore_epoch", "state_revision", "recovery_requires_confirmation")}

    def differences(left, right, path="", result=None):
        result = [] if result is None else result
        if len(result) >= 40 or left == right:
            return result
        if isinstance(left, dict) and isinstance(right, dict):
            for key in sorted(set(left) | set(right)):
                differences(left.get(key), right.get(key), path + "/" + str(key), result)
        else:
            result.append(path or "/")
        return result

    def expected_from(observation):
        assert observation["pending"] == 0
        assert not any(event["phase"] == "unknown" for event in observation["events"]), {"recovery_events": observation["events"]}
        replies = observation["replies"]
        recovery = [row["value"] for row in replies if row["operation"] == "ui_state_recover"]
        assert len(recovery) == 1 and recovery[0]["status"] == 200, {"observed_operations": [row["operation"] for row in replies], "recovery_statuses": [row["status"] for row in recovery]}
        acknowledged = recovery[0]["body"]
        assert acknowledged["workspace_id"] == before["workspace_id"]
        assert acknowledged["restore_epoch"] == before["restore_epoch"]
        assert acknowledged["state_revision"] == before["state_revision"] + 1
        assert acknowledged["state"] == before["recovery_candidates"], {"state_difference_paths": differences(acknowledged["state"], before["recovery_candidates"])}
        assert acknowledged["recovery_requires_confirmation"] is False
        assert acknowledged["recovery_candidates"] is None
        expected = acknowledged
        for row in replies:
            if row["operation"] != "ui_state_write":
                continue
            assert 200 <= row["value"]["status"] < 300
            saved = row["value"]["body"]
            assert saved["workspace_id"] == before["workspace_id"]
            assert saved["restore_epoch"] == before["restore_epoch"]
            assert saved["recovery_requires_confirmation"] is False
            assert saved["recovery_candidates"] is None
            assert saved["state_revision"] == expected["state_revision"] + 1
            assert {k:v for k,v in saved["state"].items() if k != "page_id"} == {k:v for k,v in expected["state"].items() if k != "page_id"}, {"state_difference_paths": differences(saved["state"], expected["state"])}
            expected = saved
        return acknowledged, expected

    samples = []
    try:
        ui_click("保留恢复候选")
        # The draft-state banner only exists while a draft or recovery state does; the
        # workspace busy flag and identity are the real hydration barrier.
        wait("return document.querySelector('.app-body')?.getAttribute('aria-busy')==='false'&&!!document.querySelector('[data-current-page-id]')")
        # Busy=false proves scene hydration, not the later journal ACK. Observe a
        # stable read cut; mutations are never repeated to repair an observation.
        for _ in range(20):
            wait("return window.__aaosRecoveryObservation.pending===0&&window.__aaosRecoveryObservation.events.some(e=>e.operation==='ui_state_recover'&&e.phase==='settled')")
            left = js("return structuredClone(window.__aaosRecoveryObservation)")
            if left["pending"]:
                continue
            acknowledged, expected = expected_from(left)
            after = bridge("ui_state_read")
            right = js("return structuredClone(window.__aaosRecoveryObservation)")
            samples.append({"left_seq": left["seq"], "right_seq": right["seq"], "pending": right["pending"], "after": safe_summary(after), "expected": safe_summary(expected)})
            if left["seq"] != right["seq"] or right["pending"]:
                continue
            observed = right["replies"]
            assert after == expected, {"before": safe_summary(before), "after": safe_summary(after), "expected": safe_summary(expected), "difference_paths": differences(after, expected), "events": right["events"], "samples": samples}
            break
        else:
            raise AssertionError({"recovery_observation": "NO_STABLE_READ_CUT", "samples": samples})
    except Exception as error:
        # Failure evidence contains identities, paths and event ordering, never
        # journal bodies, prompt text, tokens or original material.
        try:
            last = js("return structuredClone(window.__aaosRecoveryObservation)")
            diagnostic = {"seq": last["seq"], "pending": last["pending"], "events": last["events"],
                          "replies": [{"operation": row["operation"], "status": row["value"].get("status"), "body": safe_summary(row["value"].get("body", {}))} for row in last["replies"]]}
        except Exception:
            diagnostic = {"observation": "UNAVAILABLE"}
        raise AssertionError({"recovery_observation": "FAILED_NO_REPLAY", "cause_kind": type(error).__name__,
                              "detail": error.args[0] if error.args and isinstance(error.args[0], dict) else None,
                              "samples": samples, "observer": diagnostic}) from error
    finally:
        js("window.__TAURI__=window.__aaosRecoveryOriginal;delete window.__aaosRecoveryOriginal;delete window.__aaosRecoveryObservation;")
    assert after["workspace_id"] == before["workspace_id"]
    assert after["restore_epoch"] == before["restore_epoch"]
    assert after["recovery_requires_confirmation"] is False
    assert after["recovery_candidates"] is None
    if prepare_navigation is not None:
        prepare_navigation()
    return {"decision": "EXPLICIT_UI_PRESERVE", "before": before, "acknowledged": acknowledged, "subsequent_ui_writes": observed, "after": after, "stable_read_samples": samples}


def navigate_compatibility_space(js, wait, space: str) -> None:
    """Exercise the declared public legacy route; never infer new-page coverage."""
    # A live bridge is not the UI journal hydration barrier. A restored scene can
    # otherwise replace a hash written immediately after reopening the window.
    # The reference home hides the verbose ready-only notice, while recovery and
    # errors stay visible. Await the real hydrated state, not decorative copy.
    wait("return document.querySelector('.app-body')?.getAttribute('aria-busy')==='false'&&!!document.querySelector('[data-current-page-id]')")
    page_id, owner = {
        "library": ("02", ".stitch-library-browser"),
        "vault": ("02", ".stitch-library-browser"),
        "workspace": ("01", ".orbit-workbench"),
    }[space]
    js("window.location.hash=arguments[0]", ["space=" + space])
    active = f'.space-view[data-sideglass-active-view="true"][data-space-page="{page_id}"] {owner}'
    wait("return location.hash===" + json.dumps("#space=" + space)
         + " && document.querySelector('main > [data-current-page-id]')?.dataset.currentPageId===" + json.dumps(page_id)
         + " && [...document.querySelectorAll(" + json.dumps(active) + ")].filter(n=>n.getClientRects().length"
         + "&&!n.closest('[hidden],[inert],[aria-hidden=true]')&&n.getBoundingClientRect().width>0).length===1")


def xpath_literal(value: str) -> str:
    if "'" not in value:
        return "'" + value + "'"
    if '"' not in value:
        return '"' + value + '"'
    return "concat(" + ',"\'",'.join("'" + part + "'" for part in value.split("'")) + ")"


def library_object_navigation_scope(js, wait, ui_click, *, click_xpath=None):
    """Open the live product drawer through its actual disclosure, never a hidden copy."""
    # WebView2 may report client rects inside a closed details. Its summary
    # is the only entry then. The same mast can already be open on re-entry.
    observation = r"""
const visible=n=>!!n && n.getClientRects().length>0 && !n.disabled &&
 !n.closest('[hidden],[aria-hidden="true"],[inert],[aria-disabled="true"]') &&
 getComputedStyle(n).visibility==='visible' && getComputedStyle(n).pointerEvents!=='none';
const actionable=n=>{
 if(!visible(n))return false;
 const r=n.getBoundingClientRect(),v=document.defaultView;
 const x=r.left+r.width/2,y=r.top+r.height/2;
 if(!(r.width>0&&r.height>0&&x>=0&&y>=0&&x<v.innerWidth&&y<v.innerHeight))return false;
 const hit=document.elementFromPoint(x,y);
 return !!hit&&(hit===n||n.contains(hit));
};
const fusions=document.querySelectorAll('.app-shell[data-fusion-workspace]');
if(!fusions.length)return {trigger:visible(document.querySelector('button[aria-label="全部页面，打开产品导航"]'))||
 visible(document.querySelector('button[aria-label="打开产品导航"]'))};
const fusion=fusions.length===1?fusions[0]:null;
const rails=fusion?.querySelectorAll('nav.fusion-rail[aria-label="工作区入口"]');
const rail=rails?.length===1?rails[0]:null;
const centers=rail?.querySelectorAll('details.orbit-utilities[data-workspace-status-center]');
const center=centers?.length===1?centers[0]:null;
const buttons=rail?.querySelectorAll('button[aria-label="全部页面，打开产品导航"]');
const button=buttons?.length===1?buttons[0]:null;
const summaries=center?.querySelectorAll(':scope > summary[aria-keyshortcuts="Control+Alt+J"]');
const summary=summaries?.length===1?summaries[0]:null;
// The desktop sidebar keeps the real product-navigation button directly in
// its rail; the independent workspace-status disclosure is in the header.
const direct=visible(rail)&&!!button&&centers?.length===0&&!button.closest('details');
if(direct)return {fusion:true,mode:'direct',opened:false,trigger:visible(button),
 actionable:actionable(button),ready:actionable(button)};
const owned=visible(rail)&&visible(summary)&&button?.closest('details')===center;
return {fusion:true,mode:'disclosed',opened:!!center?.open,trigger:!!owned&&(!center.open||visible(button)),
 actionable:!!owned&&(center.open?actionable(button):actionable(summary)),
 ready:!!owned&&center.open&&actionable(button)&&!button.closest('details:not([open])')};
"""
    observed = js(observation)
    assert observed["trigger"], "Compact object navigation has no visible product navigation trigger"
    # Radix unmounts the previous drawer; never dispatch the trigger under a closing overlay.
    wait("return !document.querySelector('.ui-navigation-drawer')")
    if observed.get("fusion"):
        # Rects alone may describe a control beyond the actual client area.
        # Re-observe after any closing drawer, and fail before dispatching input.
        observed = js(observation)
        assert observed["trigger"] and observed["actionable"], "Product navigation control is not hit-reachable in the actual viewport"
        assert click_xpath is not None, "Native disclosure control unavailable"
        rail = ("//*[@data-fusion-workspace and contains(concat(' ',normalize-space(@class),' '),' app-shell ')]"
                "//nav[@aria-label='工作区入口' and contains(concat(' ',normalize-space(@class),' '),' fusion-rail ')]")
        if observed["mode"] == "direct":
            wait("const nav=(()=>{" + observation + "})();return nav.mode==='direct'&&nav.ready===true")
            click_xpath(rail + "//button[@aria-label='全部页面，打开产品导航' and not(ancestor::details)]")
        else:
            assert observed["mode"] == "disclosed", "Unknown product navigation owner"
            owner = rail + "//details[@data-workspace-status-center]"
            if not observed["opened"]:
                click_xpath(owner + "[not(@open)]/summary[@aria-keyshortcuts='Control+Alt+J']")
            wait("const nav=(()=>{" + observation + "})();return nav.mode==='disclosed'&&nav.ready===true")
            click_xpath(owner + "[@open]//button[@aria-label='全部页面，打开产品导航']")
    else:
        ui_click("全部页面")
    wait("""const drawer=document.querySelector('.ui-navigation-drawer');
return !!drawer&&drawer.getClientRects().length>0&&
drawer.querySelectorAll('ul[aria-label="资料库对象导航"] button').length===4;""")
    return "//*[@role='dialog' and contains(@class,'ui-navigation-drawer')]//ul[@aria-label='资料库对象导航']"


def activity_center_state(expanded: bool) -> str:
    """Identify both the active disclosure and its real embedded activity owner."""
    return "const expected=" + json.dumps(expanded) + r""";
const centers=document.querySelectorAll('details[data-workspace-status-center]');
if(centers.length!==1)return false;
const center=centers[0];
const summaries=center.querySelectorAll(':scope > summary[aria-keyshortcuts="Control+Alt+J"]');
const activities=center.querySelectorAll('section.workspace-activity-summary[aria-label="资料处理状态"]');
const visible=n=>!!n&&n.getClientRects().length>0&&getComputedStyle(n).visibility==='visible'&&
 !n.closest('[hidden],[inert],[aria-hidden="true"]');
return center.open===expected && summaries.length===1 && visible(summaries[0]) &&
 activities.length===1 && !!activities[0].querySelector('[role="status"]') &&
 (!expected || visible(activities[0]));
"""


def unconfigured_check_report(label: str) -> str:
    assert label in ("识别忠实度", "专业依据")
    return "const label=" + json.dumps(label) + r""";
const panel=document.querySelector('section[aria-label="内容核验"]');
const dimension=panel?.querySelector('section[aria-label="'+label+'"]');
return [...(panel?.querySelectorAll(':scope > [role="status"]')??[])].some(n=>
 n.textContent==='执行回执未确认，请先读回版本记录。正文仍可保存。') &&
 [...(dimension?.querySelectorAll('button')??[])].some(b=>!b.disabled&&b.textContent==='明确执行核验');
"""


def navigation_button_selector(text: str, scope: str = "") -> str:
    if scope == "//ul[@aria-label='复习队列']":
        return f"{scope}//button[@data-learning-item-key={xpath_literal(text)} and not(ancestor-or-self::*[@hidden])]"
    # Object-navigation buttons contain a label and description. Match the exact
    # label child and click its actual parent button, rather than widening all labels.
    if scope.endswith("//ul[@aria-label='资料库对象导航']"):
        return f"{scope}//button[b[normalize-space(.)='{text}']]"
    return f"{scope}//button[normalize-space(.)='{text}']"


def probe_environment():
    launcher = load("native_probe_paths", REPO / "scripts/runtime/dev.py")
    paths = launcher.layout(REPO, "webdriver-" + uuid.uuid4().hex[:12])
    env = dict(os.environ)
    env.update(launcher.prepare(paths))
    return paths, env, launcher


def installation_limitation(installer) -> str:
    """The limitation this run can honestly state about installation.

    This probe never establishes installation -- a parent verifier does that. Calling the
    executable a candidate is false once `--installer` records that a parent supplied the
    installed host, and stating it there produced a receipt whose `limitations[0]` directly
    contradicted its own `installation_context` and `host.path`.
    """
    if installer is not None:
        return (
            "This probe does not itself establish installation; the parent installer verifier "
            "supplied the installed host and this receipt hashes that installer"
        )
    return "Candidate executable, not NSIS installed journey"



def owned_process_rows(rows, root_pid):
    """Reject recycled parent PIDs using observed creation times."""
    indexed = {row["pid"]: row for row in rows}
    if root_pid not in indexed:
        raise RuntimeError("Owned driver identity unavailable")
    owned = {root_pid}
    changed = True
    while changed:
        changed = False
        for row in rows:
            parent = indexed.get(row["parent_pid"])
            if parent and parent["pid"] in owned and row["created"] >= parent["created"] and row["pid"] not in owned:
                owned.add(row["pid"])
                changed = True
    return [indexed[pid] for pid in sorted(owned)]


def native_process_rows():
    """Win32 metadata snapshot, without CIM, command lines or profile contents."""
    from ctypes import wintypes

    class Entry(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("usage", wintypes.DWORD),
                    ("pid", wintypes.DWORD), ("heap", ctypes.c_size_t),
                    ("module", wintypes.DWORD), ("threads", wintypes.DWORD),
                    ("parent", wintypes.DWORD), ("priority", wintypes.LONG),
                    ("flags", wintypes.DWORD), ("name", wintypes.WCHAR * 260)]

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateToolhelp32Snapshot.restype = ctypes.c_void_p
    kernel.OpenProcess.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    snapshot = kernel.CreateToolhelp32Snapshot(2, 0)
    if snapshot == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    rows = []
    entry = Entry()
    entry.size = ctypes.sizeof(entry)
    try:
        found = kernel.Process32FirstW(ctypes.c_void_p(snapshot), ctypes.byref(entry))
        while found:
            handle = kernel.OpenProcess(0x1000, False, entry.pid)
            if handle:
                try:
                    created, exited, system, user = (wintypes.FILETIME() for _ in range(4))
                    if kernel.GetProcessTimes(ctypes.c_void_p(handle), ctypes.byref(created), ctypes.byref(exited), ctypes.byref(system), ctypes.byref(user)):
                        rows.append({"pid": entry.pid, "parent_pid": entry.parent, "name": entry.name,
                                     "created": (created.dwHighDateTime << 32) | created.dwLowDateTime})
                finally:
                    kernel.CloseHandle(handle)
            found = kernel.Process32NextW(ctypes.c_void_p(snapshot), ctypes.byref(entry))
    finally:
        kernel.CloseHandle(snapshot)
    return rows


def profile_metadata(paths):
    return [{"path": str(path), "exists": path.exists(),
             "ebwebview_exists": (path / "EBWebView").exists(),
             "devtools_active_port_exists": (path / "DevToolsActivePort").exists(),
             "ebwebview_devtools_active_port_exists": (path / "EBWebView" / "DevToolsActivePort").exists()}
            for path in paths]


def process_elevation(pid):
    """Read the elevation boolean of an already-owned process, not token data."""
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    security = ctypes.WinDLL("advapi32", use_last_error=True)
    kernel.OpenProcess.restype = ctypes.c_void_p
    kernel.CloseHandle.argtypes = [ctypes.c_void_p]
    security.OpenProcessToken.argtypes = [ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE)]
    security.GetTokenInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]
    process_handle = kernel.OpenProcess(0x1000, False, pid)
    if not process_handle:
        return {"elevation_verified": False, "error": ctypes.get_last_error()}
    access_handle = wintypes.HANDLE()
    try:
        if not security.OpenProcessToken(process_handle, 0x0008, ctypes.byref(access_handle)):
            return {"elevation_verified": False, "error": ctypes.get_last_error()}
        elevated, returned = wintypes.DWORD(), wintypes.DWORD()
        if not security.GetTokenInformation(access_handle, 20, ctypes.byref(elevated), ctypes.sizeof(elevated), ctypes.byref(returned)):
            return {"elevation_verified": False, "error": ctypes.get_last_error()}
        return {"elevation_verified": True, "elevated": bool(elevated.value)}
    finally:
        if access_handle:
            kernel.CloseHandle(access_handle)
        kernel.CloseHandle(process_handle)



def wait_owned_descendant_drain(records, *, timeout=15.0, interval=.2,
                                snapshot=None, monotonic=None, sleep=None):
    """Observe only PID + creation identities; do not stop or exempt processes."""
    snapshot = snapshot or native_process_rows
    monotonic = monotonic or time.monotonic
    sleep = sleep or time.sleep
    owned = {(row["pid"], row["created"]) for row in records}
    started = monotonic()
    deadline = started + timeout
    samples = 0
    while True:
        current = snapshot()
        samples += 1
        remaining = [row for row in current if (row["pid"], row["created"]) in owned]
        now = monotonic()
        if not remaining or now >= deadline:
            return {"remaining": remaining, "samples": samples,
                    "elapsed_seconds": round(now-started, 3), "timeout_seconds": timeout}
        sleep(min(interval, deadline-now))


def owned_cdp_listener_rows(cdp_port, owned, *, snapshot=None, observe=None):
    """Verify loopback/ownership and recheck each listener's creation identity."""
    snapshot = snapshot or native_process_rows
    observe = observe or tcp_listener_rows
    listeners = observe(ports=(cdp_port,))
    indexed = {row["pid"]: row["created"] for row in owned}
    if not listeners or any(row["LocalAddress"] not in ("127.0.0.1", "::1")
                            or row["OwningProcess"] not in indexed for row in listeners):
        raise RuntimeError("Unowned CDP listener")
    after = {row["pid"]: row["created"] for row in snapshot()}
    if any(after.get(row["OwningProcess"]) != indexed[row["OwningProcess"]] for row in listeners):
        raise RuntimeError("CDP listener process creation identity changed during observation")
    return listeners


def owned_attach_diagnostics(root_pid, root_created, cdp_port, folders):
    """Owned metadata only; never persist complete command lines or environment."""
    rows = native_process_rows()
    root = next((row for row in rows if row["pid"] == root_pid), None)
    if root is None or root["created"] != root_created:
        raise RuntimeError("Owned attach root missing or PID creation mismatch")
    owned = owned_process_rows(rows, root_pid)
    ids = ",".join(str(row["pid"]) for row in owned)
    script = (
        "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $ids=@(" + ids + "); "
        "$processes=@(Get-CimInstance Win32_Process -Filter ("
        "$ids.ForEach({ 'ProcessId=' + $_ }) -join ' OR ') | ForEach-Object { "
        "$cmd=$_.CommandLine; $allowed=$_.Name -in @('ArcheAxis.exe','archeaxis-api.exe','python.exe','pythonw.exe','msedgewebview2.exe'); "
        "[pscustomobject]@{pid=$_.ProcessId; executable_path=if($allowed){$_.ExecutablePath}else{$null}; "
        "command_metadata_available=($null -ne $cmd); "
        "debug_port_matches=($cmd -match '--remote-debugging-port=" + str(cdp_port) + "(?:[^0-9]|$)'); "
        "debug_address_loopback=($cmd -match '--remote-debugging-address=127\\.0\\.0\\.1(?:[^0-9.]|$)'); "
        "has_user_data_dir=($cmd -match '--user-data-dir(?:=|\\s)') } }); "
        "@{processes=$processes} | ConvertTo-Json -Depth 5 -Compress"
    )
    result = subprocess.run(["powershell.exe", "-NoProfile", "-Command", script],
                            capture_output=True, text=True, encoding="utf-8", errors="replace", check=True, timeout=15)
    metadata = json.loads(result.stdout)
    metadata["loopback_listeners"] = [row for row in tcp_listener_rows(
        ports=(cdp_port,), pids=(row["pid"] for row in owned))
        if row["LocalAddress"] in ("127.0.0.1", "::1")]
    after = {row["pid"]: row for row in native_process_rows()}
    if any(row["pid"] not in after or after[row["pid"]]["created"] != row["created"] for row in owned):
        raise RuntimeError("Owned attach process identity changed during metadata collection")
    indexed = {row["pid"]: row for row in owned}
    if {row["pid"] for row in metadata["processes"]} != set(indexed):
        raise RuntimeError("Incomplete owned attach process metadata")
    for row in metadata["processes"]:
        row.update({"created": indexed[row["pid"]]["created"], "name": indexed[row["pid"]]["name"]})
    from ctypes import wintypes
    user = ctypes.WinDLL("user32", use_last_error=True)
    callback_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user.EnumWindows.argtypes = [callback_type, wintypes.LPARAM]
    user.IsWindowVisible.argtypes = [wintypes.HWND]
    user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    windows = []
    @callback_type
    def inspect_window(hwnd, _):
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value in indexed and user.IsWindowVisible(hwnd):
            name = ctypes.create_unicode_buffer(256)
            user.GetClassNameW(hwnd, name, len(name))
            windows.append({"hwnd": int(hwnd), "pid": pid.value,
                            "created": indexed[pid.value]["created"], "class_name": name.value})
        return True
    if not user.EnumWindows(inspect_window, 0):
        raise ctypes.WinError(ctypes.get_last_error())
    profiles = []
    def walk_failed(error):
        raise error
    for folder in folders:
        count = 0
        truncated = False
        if folder.exists():
            for _, directories, files in os.walk(folder, followlinks=False, onerror=walk_failed):
                directories[:] = [name for name in directories
                                  if not (Path(_) / name).is_symlink() and not (Path(_) / name).is_junction()]
                count += len(files)
                if count >= 10000:
                    truncated = True
                    break
        profiles.append({"path": str(folder), "exists": folder.is_dir(),
                         "file_count": count, "count_truncated": truncated})
    return {"collection_verified": True, "owned_processes": owned,
            "process_metadata": metadata["processes"], "visible_windows": windows,
            "loopback_listeners": metadata["loopback_listeners"], "profiles": profiles}



def loopback_urlopen(request, *, timeout):
    """This probe permits HTTP only to its explicit local loopback listeners."""
    url = request.full_url if isinstance(request, Request) else request
    parsed = urlsplit(url)
    if parsed.scheme != "http" or parsed.hostname != "127.0.0.1" or parsed.username or parsed.password:
        raise ValueError("Non-loopback probe HTTP target rejected")
    class LoopbackRedirectHandler(HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            target = urlsplit(newurl)
            if target.scheme != "http" or target.hostname != "127.0.0.1" or target.username or target.password:
                raise ValueError("Non-loopback probe HTTP redirect rejected")
            return super().redirect_request(req, fp, code, msg, headers, newurl)
    return build_opener(ProxyHandler({}), LoopbackRedirectHandler()).open(request, timeout=timeout)



class OwnedWebDriverTransport:
    """One numeric-loopback connection; never redirect or replay a command."""
    def __init__(self, port):
        if isinstance(port, bool) or not isinstance(port, int) or not 1 <= port <= 65535:
            raise ValueError("Invalid owned WebDriver port")
        self.port = port
        self.connection = http.client.HTTPConnection("127.0.0.1", port)

    def open(self, request, *, timeout):
        target = urlsplit(request.full_url)
        if target.scheme != "http" or target.hostname != "127.0.0.1" or target.port != self.port or target.username or target.password or target.fragment:
            raise ValueError("Foreign WebDriver destination rejected")
        self.connection.timeout = timeout
        if self.connection.sock is not None:
            self.connection.sock.settimeout(timeout)
        try:
            path = target.path + ("?" + target.query if target.query else "")
            self.connection.request(request.get_method(), path, body=request.data, headers=dict(request.header_items()))
            response = self.connection.getresponse()
            expected_length = response.length
            raw = response.read(16 * 1024 * 1024 + 1)
            if expected_length is not None and len(raw) < expected_length:
                raise http.client.IncompleteRead(raw, expected_length - len(raw))
            status, reason, headers = response.status, response.reason, response.headers
            response.close()
            if len(raw) > 16 * 1024 * 1024:
                raise ValueError("WebDriver response exceeds bounded transport")
            if status >= 300:
                raise HTTPError(request.full_url, status, reason, headers, io.BytesIO(raw))
            return io.BytesIO(raw)
        except BaseException:
            self.connection.close()
            raise  # Even a read timeout may hide an applied command; never replay.

    def close(self):
        self.connection.close()


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def archive_member_job_id(parent_job, member_file):
    legacy = parent_job + "-member-" + member_file
    if len(legacy.encode("utf-8")) <= 200 and all(character.isascii() and (character.isalnum() or character in "-_.") for character in legacy):
        return legacy
    identity = "archeaxis.archive-member/v1\0" + parent_job + "\0" + member_file
    return "member-" + hashlib.sha256(identity.encode("utf-8")).hexdigest()


def ui_original_import_loop(bridge, ui_type, wait, manifest, repo):
    """Real file input writes; bridge only reads identity and original bytes.

    Explicit synthetic fixture manifest, never arbitrary private material discovery.
    Conversion, recognition fidelity and formal admission are separate evidence.
    """
    entries = json.loads(manifest.read_text(encoding="utf-8"))
    assert entries["materials"] == "SYNTHETIC_AUTHORED"
    assert len(entries["files"]) == 18
    proofs = []
    names = set()
    for entry in entries["files"]:
        path = Path(entry["path"]).resolve()
        assert path.is_relative_to((repo / ".project-local").resolve())
        assert path.name not in names
        names.add(path.name)
        raw = path.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        assert digest == entry["sha256"] and len(raw) == entry["bytes"]
        assert 0 < len(raw) <= 64 * 1024 * 1024
        ui_type('input[type="file"][aria-label="导入原件"]', str(path))
        wait("const r=document.querySelector('[aria-label=\"导入结果\"]');return !!r&&r.textContent.includes(" + json.dumps(path.name) + ")&&r.textContent.includes('原件已保留；转换尚未执行')")
        sources = bridge("sources_list")["sources"]
        matches = [s for s in sources if s["original_name"] == path.name and s["sha256"] == digest]
        assert len(matches) == 1
        source = matches[0]
        original = bridge("source_original", {"source_id": source["source_id"]})
        assert base64.b64decode(original["content_base64"], validate=True) == raw
        assert original["sha256"] == digest
        proofs.append({"format": entry["format"], "source_id": source["source_id"], "name": path.name,
                       "sha256": digest, "bytes": len(raw), "scope": "UI_ORIGINAL_IMPORT_ONLY"})
    return proofs


def ui_original_import_readback(bridge, proofs):
    for proof in proofs:
        original = bridge("source_original", {"source_id": proof["source_id"]})
        raw = base64.b64decode(original["content_base64"], validate=True)
        assert hashlib.sha256(raw).hexdigest() == proof["sha256"] == original["sha256"]
        assert len(raw) == proof["bytes"]
        if "ui_conversion" in proof:
            conversion = proof["ui_conversion"]
            assert bridge("jobs_get", {"job_id": conversion["job_id"]})["state"] == "succeeded"
            for kind, digest in conversion["output_hashes"].items():
                output = bridge("job_output", {"job_id": conversion["job_id"], "kind": kind})
                assert hashlib.sha256(output["content"].encode("utf-8")).hexdigest() == digest == output["metadata"]["sha256"]
            conversion["host_restart_output_readback"] = "PASS"
        if "ui_ocr_pages" in proof:
            ui_original_import_readback(bridge, proof["ui_ocr_pages"])
            pages = bridge("source_pages", {"source_id": proof["source_id"]})
            if proof.get("ui_page_relation_superseded"):
                keys = ("page", "source_id", "sha256", "origin_ref")
                assert [{key: row[key] for key in keys} for row in pages["pages"]] == [{key: row[key] for key in keys} for row in proof["ui_ocr_page_relation"]["pages"]]
            else:
                assert pages == proof["ui_ocr_page_relation"]
        if "ui_structure_citation" in proof:
            citation = proof["ui_structure_citation"]
            assert bridge("anchor_resolve", {"source_id": proof["source_id"], "anchor_id": citation["anchor"]["anchor_id"]}) == citation["resolution"]
        if "ui_text_citation" in proof:
            citation = proof["ui_text_citation"]
            assert bridge("anchor_resolve", {"source_id": proof["source_id"], "anchor_id": citation["anchor"]["anchor_id"]}) == citation["resolution"]
        if "ui_partial_text_citation" in proof:
            citation = proof["ui_partial_text_citation"]
            assert bridge("anchor_resolve", {"source_id": proof["source_id"], "anchor_id": citation["anchor"]["anchor_id"]}) == citation["resolution"]
        proof["host_restart_original_readback"] = "PASS"


def original_context_script(name, selector, expression="true"):
    """Observe one committed, visible original context; never dispatch input."""
    return """return (()=>{
const visible=node=>!!node&&node.getClientRects().length>0&&
 !node.closest('[hidden],[aria-hidden="true"],[inert]')&&
 Array.from((function*(n){for(;n;n=n.parentElement)yield n;})(node)).every(n=>{
  const s=getComputedStyle(n);return s.display!=='none'&&s.visibility!=='hidden'&&s.visibility!=='collapse';});
const roots=[...document.querySelectorAll('.canonical-library')].filter(visible);
if(roots.length!==1)return null;
const root=roots[0],nav=root.querySelector(':scope > nav[aria-label="保留原件"]');
if(!visible(nav))return null;
const selected=[...nav.querySelectorAll('button[aria-current="true"]')].filter(visible);
const content=root.querySelector(':scope > .canonical-content');
const titles=content?[...content.querySelectorAll(':scope > h4')].filter(visible):[];
const expected=""" + json.dumps(name, ensure_ascii=False) + """;
if(selected.length!==1||selected[0].textContent.trim()!==expected||
 titles.length!==1||titles[0].textContent.trim()!==expected)return null;
const targets=[...content.querySelectorAll(""" + json.dumps(selector) + """)].filter(visible);
if(targets.length!==1)return null;
const s=targets[0];return (""" + expression + """);
})();"""


def original_content_xpath(name):
    # These names are verified Windows fixture basenames, which cannot contain a double quote.
    assert '"' not in name
    literal = json.dumps(name, ensure_ascii=False)
    return ("//div[contains(concat(' ',normalize-space(@class),' '),' canonical-library ')]"
            "/div[contains(concat(' ',normalize-space(@class),' '),' canonical-content ')]"
            f"[h4[normalize-space(.)={literal}]]")


def ui_original_text_citations(bridge, ui_click, ui_type, wait, proofs, js, ui_select_emoji):
    """Trusted Ctrl+A selection; Core bridge reads only. Full original scope."""
    for proof in proofs:
        if proof["format"] not in {"txt", "md"}:
            continue
        ui_click(proof["name"], "//nav[@aria-label='保留原件']")
        wait(original_context_script(proof["name"], '[aria-label="原件文本范围引用"]', "!!s.querySelector('textarea')"))
        citation_scope = original_content_xpath(proof["name"]) + "//section[@aria-label='原件文本范围引用']"
        raw = base64.b64decode(bridge("source_original", {"source_id": proof["source_id"]})["content_base64"], validate=True)
        assert hashlib.sha256(raw).hexdigest() == proof["sha256"]
        if raw.startswith("\ufeff甲\r\n😀乙\r\n".encode("utf-8")):
            previous = {row["anchor_id"] for row in bridge("anchors_list", {"source_id": proof["source_id"]})["anchors"]}
            # Read-only text supports pointer ranges; caret-navigation keys may
            # only scroll. Exercise the user's actual drag-selection operation.
            ui_select_emoji()
            try:
                wait("return document.querySelector('[aria-label=\"原件文本范围引用\"]')?.textContent.includes('所选原文：😀')")
            except TimeoutError as exc:
                state = js("const a=document.querySelector('[aria-label=\"原件文本范围引用\"] textarea');return a?{focused:document.activeElement===a,start:a.selectionStart,end:a.selectionEnd,selected:a.value.slice(a.selectionStart,a.selectionEnd).slice(0,16),keys:window.__originalSelectionKeys,pointer:window.__originalSelectionPointer}:null")
                raise AssertionError({"partial_original_selection": state}) from exc
            ui_click("引用所选原文", citation_scope)
            wait("return document.querySelector('[aria-label=\"原件文本范围引用\"]')?.textContent.includes('已引用并解析')")
            added = [row for row in bridge("anchors_list", {"source_id": proof["source_id"]})["anchors"] if row["anchor_id"] not in previous]
            assert len(added) == 1
            anchor = added[0]
            position = json.loads(anchor["position"])
            assert position["start"] == 8 and position["end"] == 12 and position["checksum"] == hashlib.sha256("😀".encode()).hexdigest()
            resolution = bridge("anchor_resolve", {"source_id": proof["source_id"], "anchor_id": anchor["anchor_id"]})
            assert resolution["status"] == "CURRENT" and resolution["scope"] == "locator_provenance_only"
            proof["ui_partial_text_citation"] = {"anchor": anchor, "resolution": resolution, "selection_scope": "EMOJI_AFTER_BOM_CHINESE_CRLF_TRUSTED_POINTER"}
        previous = {row["anchor_id"] for row in bridge("anchors_list", {"source_id": proof["source_id"]})["anchors"]}
        ui_type('[aria-label="原件文本范围引用"] textarea', "\ue009a\ue000")
        wait("return ![...document.querySelectorAll('[aria-label=\"原件文本范围引用\"] button')].find(b=>b.textContent==='引用所选原文')?.disabled")
        ui_click("引用所选原文", citation_scope)
        wait("return document.querySelector('[aria-label=\"原件文本范围引用\"]')?.textContent.includes('已引用并解析')")
        added = [row for row in bridge("anchors_list", {"source_id": proof["source_id"]})["anchors"] if row["anchor_id"] not in previous]
        assert len(added) == 1
        anchor = added[0]
        position = json.loads(anchor["position"])
        assert position["type"] == "text" and position["start"] == 0 and position["end"] == len(raw) and position["checksum"] == hashlib.sha256(raw).hexdigest()
        resolution = bridge("anchor_resolve", {"source_id": proof["source_id"], "anchor_id": anchor["anchor_id"]})
        assert resolution["status"] == "CURRENT" and resolution["scope"] == "locator_provenance_only"
        proof["ui_text_citation"] = {"anchor": anchor, "resolution": resolution, "selection_scope": "WHOLE_ORIGINAL_TRUSTED_KEYS"}


def ui_format_conversion_loop(bridge, ui_click, wait, js, proofs, navigate=True, scope="//section[@aria-label='真实转换产物']", citations=False):
    """Execute through rendered controls; verify persisted outputs independently."""
    selector = '[aria-label="PDF 页面识别回写"] [aria-label="真实转换产物"]' if not navigate else '[aria-label="真实转换产物"]'
    for proof in proofs:
        action_scope = scope
        if navigate:
            ui_click(proof["name"], "//nav[@aria-label='保留原件']")
            selector = ':scope > .canonical-reading > div > section[aria-label="真实转换产物"]'
            action_scope = (original_content_xpath(proof["name"]) +
                            "/div[contains(concat(' ',normalize-space(@class),' '),' canonical-reading ')]"
                            "/div/section[@aria-label='真实转换产物']")

        def observe(expression):
            if navigate:
                return original_context_script(proof["name"], selector, expression)
            return "const s=document.querySelector(" + json.dumps(selector) + ");return !!s&&(" + expression + ");"

        wait(observe("true"))
        before = {row["job_id"] for row in bridge("source_jobs", {"source_id": proof["source_id"]})["jobs"]}
        label = js(observe("[...s.querySelectorAll('button')].find(b=>['执行真实内容转换','执行真实语音转写','执行真实视频分析','整体执行'].includes(b.textContent))?.textContent"))
        assert label, f"No content conversion control: {proof['format']}"
        ui_click(label, action_scope)
        wait(observe("[...s.querySelectorAll('[role=status]')].some(p=>p.textContent.includes('转换已完成')||p.textContent.includes('PDF 文字层处理已完成'))"), seconds=900)
        listing = bridge("source_jobs", {"source_id": proof["source_id"]})["jobs"]
        added = [row for row in listing if row["job_id"] not in before]
        assert len(added) == 1 and added[0]["state"] == "succeeded"
        job = added[0]["job_id"]
        outputs = {kind: bridge("job_output", {"job_id": job, "kind": kind}) for kind in ("text", "document_structure", "loss_report")}
        hashes = {}
        for kind, output in outputs.items():
            raw = output["content"].encode("utf-8")
            digest = hashlib.sha256(raw).hexdigest()
            assert digest == output["metadata"]["sha256"] and len(raw) == output["metadata"]["byte_length"]
            hashes[kind] = digest
        text = outputs["text"]["content"]
        scan = proof["format"] == "pdf-scanned"
        assert not text.strip() if scan else text.strip()
        if not scan:
            assert js(observe("s.querySelector('[aria-label=\"Core 提取正文\"]')?.textContent")) == text
        anchors = json.loads(outputs["document_structure"]["content"])
        assert (scan or anchors) and all(0 <= row["char_start"] < row["char_end"] <= len(text) for row in anchors)
        loss = json.loads(outputs["loss_report"]["content"])
        quality = bridge("job_quality", {"job_id": job})
        assert loss["loss_note"].strip() and quality["state"] == "succeeded"
        assert quality["engine"] == loss["engine"] and quality["engine_version"] == loss["engine_version"]
        proof["ui_conversion"] = {"job_id": job, "output_hashes": hashes, "anchors": len(anchors), "scope": "ACTUAL_UI_CONTENT_JOB_NOT_FULL_FIDELITY"}
        if citations and proof["format"] in {"csv", "json", "docx", "xlsx", "pptx", "html", "canvas", "srt", "vtt", "png", "jpeg", "pdf-text", "pdf-page-ocr"}:
            previous = {row["anchor_id"] for row in bridge("anchors_list", {"source_id": proof["source_id"]})["anchors"]}
            ui_click("预览所选引用", action_scope)
            wait(observe("!!s.querySelector('[aria-label=\"所选引用预览\"]')"))
            assert {row["anchor_id"] for row in bridge("anchors_list", {"source_id": proof["source_id"]})["anchors"]} == previous
            ui_click("引用所选结构位置", action_scope)
            wait(observe("s.querySelector('[aria-label=\"转换结构引用\"]')?.textContent.includes('引用已保存并解析')"))
            added = [row for row in bridge("anchors_list", {"source_id": proof["source_id"]})["anchors"] if row["anchor_id"] not in previous]
            assert len(added) == 1
            anchor = added[0]
            position = json.loads(anchor["position"])
            assert anchor["source_revision"] == proof["sha256"] and position["job_id"] == job and position["attempt"] == bridge("jobs_get", {"job_id": job})["attempt"]
            resolution = bridge("anchor_resolve", {"source_id": proof["source_id"], "anchor_id": anchor["anchor_id"]})
            assert resolution["status"] == "CURRENT" and resolution["scope"] == "locator_provenance_only"
            proof["ui_structure_citation"] = {"anchor": anchor, "resolution": resolution}
        if scan:
            assert loss["params"]["pages_without_text"] == [1, 2]
            ui_click("读取页面与识别文本", "//section[@aria-label='PDF 页面识别回写']")
            pages = bridge("source_pages", {"source_id": proof["source_id"]})
            assert pages["page_count"] == 2
            proof["ui_ocr_pages"] = []
            for page in pages["pages"]:
                ui_click(f"第 {page['page']} 页 · {page['original_name']}", "//section[@aria-label='PDF 页面识别回写']")
                ui_click("处理此页识别文本", "//section[@aria-label='PDF 页面识别回写']")
                wait("return !!document.querySelector('[aria-label=\"PDF 页面识别回写\"] [aria-label=\"真实转换产物\"]')")
                original = bridge("source_original", {"source_id": page["source_id"]})
                raw = base64.b64decode(original["content_base64"], validate=True)
                assert hashlib.sha256(raw).hexdigest() == page["sha256"] == original["sha256"]
                child = {"format": "pdf-page-ocr", "name": page["original_name"], "source_id": page["source_id"], "sha256": page["sha256"], "bytes": len(raw)}
                proof["ui_ocr_pages"].append(child)
                ui_format_conversion_loop(bridge, ui_click, wait, js, [child], navigate=False, scope="//section[@aria-label='PDF 页面识别回写']//section[@aria-label='真实转换产物']", citations=citations)
            ui_click("读取页面与识别文本", "//section[@aria-label='PDF 页面识别回写']")
            relation = bridge("source_pages", {"source_id": proof["source_id"]})
            assert relation["recognised_count"] == relation["page_count"] == 2
            assert all(page["text"] and page["recognised"] for page in relation["pages"])
            proof["ui_ocr_page_relation"] = relation


def verify_ui_reparse(bridge, first, second):
    """Independent executions preserve old outputs; never require identical OCR."""
    assert len(first) == len(second) == 18
    for old, new in zip(first, second, strict=True):
        assert all(old[key] == new[key] for key in ("format", "source_id", "sha256", "bytes"))
        assert old["ui_conversion"]["job_id"] != new["ui_conversion"]["job_id"]
        for kind, digest in old["ui_conversion"]["output_hashes"].items():
            output = bridge("job_output", {"job_id": old["ui_conversion"]["job_id"], "kind": kind})
            assert hashlib.sha256(output["content"].encode("utf-8")).hexdigest() == digest == output["metadata"]["sha256"]
        if "ui_ocr_pages" in old:
            assert len(old["ui_ocr_pages"]) == len(new["ui_ocr_pages"]) == 2
            for before, after in zip(old["ui_ocr_pages"], new["ui_ocr_pages"], strict=True):
                assert before["source_id"] == after["source_id"] and before["sha256"] == after["sha256"]
                assert before["ui_conversion"]["job_id"] != after["ui_conversion"]["job_id"]
                for kind, digest in before["ui_conversion"]["output_hashes"].items():
                    output = bridge("job_output", {"job_id": before["ui_conversion"]["job_id"], "kind": kind})
                    assert hashlib.sha256(output["content"].encode("utf-8")).hexdigest() == digest == output["metadata"]["sha256"]


def installed_format_import_loop(bridge, repo, proofs):
    """Public fixtures through the installed host's finite authenticated bridge.

    A candidate caller remains candidate evidence; installation context is supplied
    by the existing installer verifier, never inferred from this helper.
    """
    import io
    import tarfile

    csv = b"key,value\ninstalled-format-value,37\n"
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w") as archive:
        member = tarfile.TarInfo("notes/known.csv")
        member.size = len(csv)
        archive.addfile(member, io.BytesIO(csv))
    light = load("installed_epub_public_fixture", repo / "scripts/probes/aaos01_light_format_loop.py")
    samples = [
        ("g3-known.epub", "text", light.samples()["epub"], "Chapter body 42"),
        ("g3-known.xlsx", "office", (repo / "tests/fixtures/golden/golden-xlsx-anchor.xlsx").read_bytes(), "Sheet evidence anchor"),
        ("g3-known.pptx", "office", (repo / "tests/fixtures/golden/golden-pptx-anchor.pptx").read_bytes(), "Slide evidence anchor"),
        ("g3-known.csv", "text", csv, "installed-format-value"),
        ("g3-known.tar", "archive", buffer.getvalue(), "notes/known.csv"),
    ]

    def execute(job):
        bridge("job_execute", {"job_id": job, "body": {"deadline_ms": 120000}})
        deadline = time.monotonic() + 130
        while time.monotonic() < deadline:
            state = bridge("jobs_get", {"job_id": job})
            if state["state"] in ("succeeded", "failed", "rejected", "cancelled"):
                assert state["state"] == "succeeded", f"Installed format job failed: {job}"
                return
            time.sleep(0.15)
        raise TimeoutError(f"Installed format job deadline: {job}")

    def snapshot(source_id, job):
        original = bridge("source_original", {"source_id": source_id})
        data = base64.b64decode(original["content_base64"], validate=True)
        assert hashlib.sha256(data).hexdigest() == original["sha256"]
        outputs = {kind: bridge("job_output", {"job_id": job, "kind": kind})
                   for kind in ("text", "document_structure", "loss_report")}
        for output in outputs.values():
            assert hashlib.sha256(output["content"].encode()).hexdigest() == output["metadata"]["sha256"]
            assert len(output["content"].encode()) == output["metadata"]["byte_length"]
        anchors = json.loads(outputs["document_structure"]["content"])
        loss = json.loads(outputs["loss_report"]["content"])
        assert anchors and all(item["char_end"] > item["char_start"] for item in anchors)
        assert loss["loss_note"].strip()
        quality = bridge("job_quality", {"job_id": job})
        assert quality["state"] == "succeeded" and quality["engine"] == loss["engine"]
        assert quality["engine_version"] == loss["engine_version"]
        return {"source_id": source_id, "job_id": job, "original": original,
                "outputs": outputs, "quality": quality}

    for name, kind, content, expected in samples:
        imported = bridge("source_import", {"body": {"name": name, "content_base64": base64.b64encode(content).decode()}})
        assert imported["sha256"] == hashlib.sha256(content).hexdigest()
        job = "g3-format-" + uuid.uuid4().hex
        bridge("job_enqueue", {"body": {"job_id": job, "kind": kind, "input_ref": imported["source_id"]}})
        execute(job)
        proof = snapshot(imported["source_id"], job)
        assert expected in proof["outputs"]["text"]["content"]
        loss = json.loads(proof["outputs"]["loss_report"]["content"])
        if name.endswith("xlsx") or name.endswith("pptx"):
            locators = loss["params"]["worker_structure"]
            assert locators
            if name.endswith("xlsx"):
                assert loss["params"]["engine"] == "openpyxl"
                assert locators[0]["kind"] == "sheet_row"
                assert locators[0]["path"][0].startswith("sheet-")
                assert any(row["path"][0] == "sheet-Evidence" and "A1=Sheet evidence anchor" in proof["outputs"]["text"]["content"][row["char_start"]:row["char_end"]] for row in locators)
            else:
                assert loss["params"]["engine"] == "python-pptx"
                assert locators[0]["kind"] == "slide" and locators[0]["path"][0] == "slide-1"
                assert any(row["path"][0] == "slide-1" and "Slide evidence anchor" in proof["outputs"]["text"]["content"][row["char_start"]:row["char_end"]] for row in locators)
        if name.endswith("csv"):
            facts = loss["params"]["format"]
            assert facts["format"] == "csv" and facts["parsed"] is True
            assert any(row["row"] == 2 and row["column"] == 2 and row["value"] == "37" for row in facts["locations"])
        if name.endswith("epub"):
            facts = loss["params"]["format"]
            assert facts["format"] == "epub" and facts["parsed"] is True
            assert facts["toc"][0] == {
                "href": "chapter.xhtml", "title": "Golden", "target_path": "OEBPS/chapter.xhtml",
            }, facts["toc"]
            rows = [row for row in facts["locations"] if row["value"] == "Chapter body 42"]
            assert len(rows) == 1
            row = rows[0]
            assert row["kind"] == "epub_chapter_paragraph" and row["path"] == "OEBPS/chapter.xhtml"
            assert row["chapter"] == 1 and row["paragraph"] == 2
            state = bridge("jobs_get", {"job_id": job})
            assert state["input_ref"] == imported["source_id"] and state["attempt"] >= 1
            proof["epub_position"] = {"type": "epub", "job_id": job,
                "attempt": state["attempt"], "result_sha256": proof["outputs"]["loss_report"]["metadata"]["sha256"],
                "path": row["path"], "chapter": row["chapter"], "paragraph": row["paragraph"]}
            proof["epub_value"] = row["value"]
            proof["scope"] = "CHAPTER_PARAGRAPH_NOT_VISUAL_PAGINATION"
        proofs.append(proof)
        if kind == "archive":
            declared = loss["params"]["structure"]["extractable_members"]
            assert len(declared) == 1 and declared[0]["name"] == "notes/known.csv", \
                {"route_media_type": loss["params"].get("media_type"), "declared": declared,
                 "member_dir_requested": loss["params"].get("attachment_extraction")}
            assert declared[0]["sha256"] == hashlib.sha256(csv).hexdigest()
            # Reuse finite source list/jobs: no token access or arbitrary HTTP/file API.
            matches = [item for item in bridge("sources_list")["sources"] if item["sha256"] == declared[0]["sha256"]]
            assert len(matches) == 1
            member_source = matches[0]["source_id"]
            member_job = archive_member_job_id(job, declared[0]["file"])
            candidates = bridge("source_jobs", {"source_id": member_source})["jobs"]
            assert any(item["job_id"] == member_job and item["kind"] == "text" for item in candidates), "Core automatic member job missing"
            execute(member_job)
            child = snapshot(member_source, member_job)
            assert "installed-format-value" in child["outputs"]["text"]["content"]
            members = bridge("source_members", {"source_id": imported["source_id"]})
            assert members["container_source_id"] == imported["source_id"]
            assert members["member_count"] == len(members["members"])
            assert members["readable_count"] + members["custody_only_count"] == members["member_count"]
            matches = [item for item in members["members"] if item["member"] == declared[0]["name"]]
            assert len(matches) == 1
            member = matches[0]
            assert member["source_id"] == member_source and member["sha256"] == declared[0]["sha256"]
            assert member["origin_ref"] == imported["source_id"] + "#" + declared[0]["name"]
            assert member["readable"] is True
            # job_id is the earliest source job, not necessarily this archive's child;
            # exact automatic child identity was already asserted through source_jobs.
            child["container_source_id"] = imported["source_id"]
            child["source_members"] = members
            child["parent_archive_job"] = job
            proofs.append(child)
    return proofs


def installed_format_readback(bridge, proofs):
    for proof in proofs:
        if "source_members" in proof:
            assert bridge("source_members", {"source_id": proof["container_source_id"]}) == proof["source_members"]
        assert bridge("source_original", {"source_id": proof["source_id"]}) == proof["original"]
        assert bridge("jobs_get", {"job_id": proof["job_id"]})["state"] == "succeeded"
        assert bridge("job_quality", {"job_id": proof["job_id"]}) == proof["quality"]
        for kind, value in proof["outputs"].items():
            assert bridge("job_output", {"job_id": proof["job_id"], "kind": kind}) == value


def installed_epub_reader(bridge, js, wait, ui_click, proof, *, cite, click_xpath, ui_type):
    """Use the formal P02 list and P03 Reader. Restore a citation, not a page number."""
    visible = """
const visible=n=>!!n&&n.getClientRects().length>0&&!n.disabled&&
 !n.closest('[hidden],[inert],[aria-hidden="true"]')&&
 !n.parentElement?.closest('details:not([open])')&&getComputedStyle(n).visibility==='visible';
"""
    def ready(selector, condition="true"):
        wait(visible + "const nodes=document.querySelectorAll(" + json.dumps(selector) + ");"
             "const n=nodes[0];return nodes.length===1&&visible(n)&&(" + condition + ");")

    wait("return document.querySelector('.app-body')?.getAttribute('aria-busy')==='false'"
         "&&!!document.querySelector('[data-current-page-id]')")
    active = '[data-sideglass-active-view="true"]'
    rail = 'nav.fusion-rail[aria-label="工作区入口"]'
    for page in ("01", "02"):
        ready(rail + f' button[data-page-id="{page}"]')
        click_xpath(f"//nav[@aria-label='工作区入口']//button[@data-page-id='{page}']")
        ready(active + f'[data-space-page="{page}"]')

    library = active + '[data-space-page="02"] [data-stitch-library="library"]'
    list_xpath = "//*[@data-sideglass-active-view='true' and @data-space-page='02']//*[@data-stitch-library='library']"
    # Explicit object navigation leaves the retained full-originals view;
    # this keyboard journey intentionally tests the loaded-document filter.
    ui_click("已保存文档", library_object_navigation_scope(js, wait, ui_click, click_xpath=click_xpath))
    search = library + ' input[aria-label="筛选已加载文档标题与来源"]'
    ready(search)
    if js("return [...document.querySelectorAll(arguments[0])].some(b=>b.textContent.trim()==='清除全部筛选')",
          [library + " .stitch-library-results button"]):
        ui_click("清除全部筛选", list_xpath)
    ready(search, "n.value===''")
    name = "g3-known.epub"
    original = proof["original"]
    assert original["source_id"] == proof["source_id"] and original["name"] == name
    assert hashlib.sha256(base64.b64decode(original["content_base64"], validate=True)).hexdigest() == original["sha256"]
    label = "打开原件 " + name + " · " + original["sha256"][:12]
    source = library + ' section[aria-label="原件"] button[data-open-row][aria-label="' + label + '"]'
    # More than five imports put earlier originals in a closed disclosure.
    # Filter using the real field, navigate with the keyboard, then click the exact result.
    ui_type(search, name)
    ready(search, "n.value===" + json.dumps(name))
    ready(source)
    ui_type(search, "\ue015")  # WebDriver ArrowDown
    ready(source, "document.activeElement===n")
    click_xpath(list_xpath + "//section[@aria-label='原件']//button[@data-open-row and @aria-label=" + xpath_literal(label) + "]")

    reader = active + '[data-space-page="03"] [data-stitch-library="reader"] [aria-label="同源知识整理"]'
    reader_xpath = ("//*[@data-sideglass-active-view='true' and @data-space-page='03']"
                    "//*[@data-stitch-library='reader']//*[@aria-label='同源知识整理']")
    ready(reader + " .reader-original-title h3", "n.textContent.trim()===" + json.dumps("来源 " + name))
    ui_click("解析原件并整理为知识候选", reader_xpath)
    position = proof["epub_position"]
    assert proof["epub_value"] == "Chapter body 42" and position["job_id"] == proof["job_id"]
    assert position["result_sha256"] == proof["outputs"]["loss_report"]["metadata"]["sha256"]
    caption = f"第 {position['chapter']} 章 / 段落 {position['paragraph']} · {position['path']}"
    paragraphs = reader + " p[data-epub-focused]"
    wait(visible + "const nodes=[...document.querySelectorAll(" + json.dumps(paragraphs) + ")];"
         "return nodes.filter(n=>visible(n)&&n.textContent==='Chapter body 42'&&"
         "n.previousElementSibling?.textContent.trim()===" + json.dumps(caption) + "&&"
         "n.closest('section')?.querySelector('h2')?.textContent==='EPUB 章节段落').length===1;")
    scope = reader_xpath + "//p[@data-epub-focused and normalize-space(.)='Chapter body 42']/parent::div"
    before = bridge("anchors_list", {"source_id": proof["source_id"]})["anchors"]
    if cite:
        ui_click("引用 EPUB 段落", scope)
        wait(visible + "return [...document.querySelectorAll(" + json.dumps(reader + ' [role="status"]') + ")]"
             ".some(n=>visible(n)&&n.textContent.includes('段落与解析回执关联已校验'));")
    anchors = bridge("anchors_list", {"source_id": proof["source_id"]})["anchors"]
    candidates = [a for a in anchors if all(json.loads(a["position"]).get(k) == v for k, v in position.items())]
    assert len(candidates) == 1
    anchor = candidates[0]
    assert anchor["source_id"] == proof["source_id"] and anchor["source_revision"] == original["sha256"]
    assert anchor["location_status"] == "located"
    assert json.loads(anchor["position"])["checksum"] == hashlib.sha256(proof["epub_value"].encode()).hexdigest()
    resolved = bridge("anchor_resolve", {"source_id": proof["source_id"], "anchor_id": anchor["anchor_id"]})
    assert resolved["status"] == "CURRENT" and resolved["scope"] == "locator_provenance_only"
    assert resolved["source_revision"] == resolved["current_source_revision"] == original["sha256"]
    assert all(resolved[k] == anchor[k] for k in ("source_id", "anchor_id", "position"))
    if cite:
        assert anchor["anchor_id"] not in {a["anchor_id"] for a in before}
        proof["epub_anchor"] = anchor
        proof["epub_resolution"] = resolved
        ui_click("定位 EPUB 段落", scope)
    else:
        assert proof["epub_anchor"] == anchor and anchor in before
        assert proof["epub_resolution"] == resolved
        saved = reader + " .reader-original-title details[data-section=anchors]"
        saved_xpath = reader_xpath + "//details[@data-section='anchors']"
        ready(saved)
        if not js("return document.querySelector(arguments[0]).open", [saved]):
            click_xpath(saved_xpath + "/summary")
        ready(saved, "n.open&&[...n.querySelectorAll('button')].filter(b=>visible(b)&&b.textContent.trim()==='来源引用').length===1")
        ui_click("来源引用", saved_xpath)

    focused = reader + ' p[data-epub-focused="true"]'
    ready(focused, "document.activeElement===n&&n.textContent==='Chapter body 42'")
    assert js("return document.querySelector(arguments[0]).textContent", [focused]) == proof["epub_value"]
    assert bridge("anchors_list", {"source_id": proof["source_id"]})["anchors"] == anchors


def installed_remaining_matrix(bridge, bridge_status, repo, records):
    """Existing canonical fixtures only; missing actual engines fail rather than skip."""
    import io
    import zipfile

    light = load("installed_matrix_canonical_samples", repo / "scripts/probes/aaos01_light_format_loop.py")
    public = light.samples()
    cases = [(extension, "A", name, kind, (repo / "tests/fixtures/golden" / name).read_bytes(), expected, False)
             for extension, (name, kind, expected) in light.A_SAMPLES.items()
             if extension not in {"xlsx", "pptx"}]
    cases += [(extension, "B", "g3-matrix." + extension, "text", content, "Golden", False)
              for extension, content in public.items()
              if extension not in {"csv", "epub"} and not extension.startswith("corrupt_")]
    cases += [(extension.removeprefix("corrupt_"), "B", "g3-negative." + extension.removeprefix("corrupt_"), "text", content, None, True)
              for extension, content in public.items() if extension.startswith("corrupt_")]
    matrix_deadline = time.monotonic() + 900

    raw_bridge, raw_status = bridge, bridge_status

    def bounded_call(call, operation, payload):
        if time.monotonic() >= matrix_deadline:
            raise TimeoutError("Installed G3 aggregate deadline before finite read/write")
        result = call(operation, payload)
        if time.monotonic() >= matrix_deadline:
            raise TimeoutError("Installed G3 aggregate deadline after finite read/write")
        return result

    def bridge(operation, payload):
        return bounded_call(raw_bridge, operation, payload)

    def bridge_status(operation, payload):
        return bounded_call(raw_status, operation, payload)

    def execute(job, failed=False):
        if time.monotonic() >= matrix_deadline:
            raise TimeoutError("Installed G3 aggregate 900-second deadline")
        bridge("job_execute", {"job_id": job, "body": {"deadline_ms": 30000}})
        deadline = min(matrix_deadline, time.monotonic() + 35)
        while time.monotonic() < deadline:
            state = bridge("jobs_get", {"job_id": job})
            if state["state"] in {"succeeded", "failed", "rejected", "cancelled"}:
                assert state["state"] == ("failed" if failed else "succeeded"), state
                return state
            time.sleep(0.15)
        raise TimeoutError("Installed matrix job deadline: " + job)

    def snapshot(source_id, job, state, failed=False):
        original = bridge("source_original", {"source_id": source_id})
        raw = base64.b64decode(original["content_base64"], validate=True)
        assert original["source_id"] == source_id and hashlib.sha256(raw).hexdigest() == original["sha256"]
        assert state["job_id"] == job and state["input_ref"] == source_id
        quality = bridge("job_quality", {"job_id": job})
        assert quality["state"] == state["state"]
        proof = {"source_id": source_id, "job_id": job, "original": original, "state": state, "quality": quality, "failed": failed}
        if failed:
            assert "AAK-WORKER-003" in str(state.get("error")), state
            statuses = {kind: bridge_status("job_output", {"job_id": job, "kind": kind})
                        for kind in ("text", "document_structure", "loss_report")}
            assert all(reply["status"] == 404 for reply in statuses.values()), statuses
            proof["missing_outputs"] = statuses
            proof["scope"] = "EXPECTED_MALFORMED_INPUT_FAILURE_NO_SUCCESS_OUTPUT"
        else:
            outputs = {kind: bridge("job_output", {"job_id": job, "kind": kind})
                       for kind in ("text", "document_structure", "loss_report")}
            for kind, output in outputs.items():
                raw = output["content"].encode("utf-8")
                assert output["metadata"]["kind"] == kind
                assert output["metadata"]["byte_length"] == len(raw)
                assert output["metadata"]["sha256"] == hashlib.sha256(raw).hexdigest()
            loss = json.loads(outputs["loss_report"]["content"])
            assert quality["engine"] == loss["engine"] and quality["engine_version"] == loss["engine_version"]
            assert loss["engine"] and loss["engine_version"] and loss["loss_note"]
            proof["outputs"] = outputs
        return proof

    for extension, wave, name, kind, content, expected, corrupt in cases:
        record = {"format": extension, "wave": wave, "name": name, "corrupt": corrupt,
                  "input": {"sha256": hashlib.sha256(content).hexdigest(), "bytes": len(content)}, "stage": "importing"}
        records.append(record)  # preserve the exact failing row in the parent receipt
        payload = {"body": {"name": name, "content_base64": base64.b64encode(content).decode()}}
        assert len(json.dumps(payload["body"]).encode()) <= 8 * 1024 * 1024
        imported = bridge("source_import", payload)
        assert imported["sha256"] == record["input"]["sha256"]
        job = "g3-matrix-" + uuid.uuid4().hex
        record.update(source_id=imported["source_id"], job_id=job, stage="executing")
        bridge("job_enqueue", {"body": {"job_id": job, "kind": kind, "input_ref": imported["source_id"]}})
        state = execute(job, corrupt)
        proof = snapshot(imported["source_id"], job, state, corrupt)
        record["proof"] = proof
        if not corrupt:
            outputs = proof["outputs"]
            canonical = {"format": extension, "wave": wave, "expected_text": expected,
                         "input": record["input"], "snapshot": {"job": {"body": state},
                         **{key: {"status": 200, "body": value} for key, value in outputs.items()},
                         "quality": {"status": 200, "body": proof["quality"]}}}
            light.check(canonical)  # reuse all canonical format-specific locator/structure assertions
            record["scope"] = "HEADER_PROBE_ONLY_NO_DECODE_ASR_TIME_RANGE" if kind == "media" else "REAL_FINITE_HOST_JOB_OUTPUT_LOCATOR_LOSS_NOT_VISUAL_READER"
            record["native_locations"] = canonical.get("native_locations")
            if extension == "zip":
                with zipfile.ZipFile(io.BytesIO(content)) as archive:
                    members_bytes = {member: archive.read(member) for member in archive.namelist() if not member.endswith("/")}
                members = bridge("source_members", {"source_id": imported["source_id"]})
                assert members["member_count"] == len(members_bytes)
                declared = json.loads(outputs["loss_report"]["content"])["params"]["structure"]["extractable_members"]
                children = []
                record["children"] = children
                for member in members["members"]:
                    raw = members_bytes[member["member"]]
                    assert member["sha256"] == hashlib.sha256(raw).hexdigest()
                    assert member["origin_ref"] == imported["source_id"] + "#" + member["member"]
                    descriptor = next(item for item in declared if item["name"] == member["member"])
                    child_job = archive_member_job_id(job, descriptor["file"])
                    queued = bridge("source_jobs", {"source_id": member["source_id"]})["jobs"]
                    assert any(item["job_id"] == child_job and item["state"] == "queued" for item in queued)
                    child = snapshot(member["source_id"], child_job, execute(child_job))
                    assert base64.b64decode(child["original"]["content_base64"], validate=True) == raw
                    assert child["outputs"]["text"]["content"].strip()
                    children.append(child)
                record["source_members"] = bridge("source_members", {"source_id": imported["source_id"]})
                assert all(member["readable"] for member in record["source_members"]["members"])
        record["stage"] = "verified_before_full_restart"
    assert len(records) == 21 and sum(record["corrupt"] for record in records) == 4


def installed_remaining_readback(bridge, bridge_status, records):
    readback_deadline = time.monotonic() + 180
    raw_bridge, raw_status = bridge, bridge_status

    def bounded_read(call, operation, payload):
        if time.monotonic() >= readback_deadline:
            raise TimeoutError("Installed matrix 180-second restart readback deadline")
        result = call(operation, payload)
        if time.monotonic() >= readback_deadline:
            raise TimeoutError("Installed matrix restart readback transport exceeded deadline")
        return result

    def bridge(operation, payload):
        return bounded_read(raw_bridge, operation, payload)

    def bridge_status(operation, payload):
        return bounded_read(raw_status, operation, payload)

    for record in records:
        proofs = [record["proof"], *record.get("children", [])]
        for proof in proofs:
            assert bridge("source_original", {"source_id": proof["source_id"]}) == proof["original"]
            assert bridge("jobs_get", {"job_id": proof["job_id"]}) == proof["state"]
            assert bridge("job_quality", {"job_id": proof["job_id"]}) == proof["quality"]
            for kind, output in proof.get("outputs", {}).items():
                assert bridge("job_output", {"job_id": proof["job_id"], "kind": kind}) == output
            for kind, missing in proof.get("missing_outputs", {}).items():
                assert bridge_status("job_output", {"job_id": proof["job_id"], "kind": kind}) == missing
        if "source_members" in record:
            assert bridge("source_members", {"source_id": record["source_id"]}) == record["source_members"]
        record["stage"] = "verified_after_full_host_restart"


def synthetic_course_loop(bridge, bridge_status, js, wait, ui_click, ui_type, screenshot):
    """Real native transport/rendering using authored data; never human signoff."""
    text = "SYNTHETIC course lesson evidence 20261009."
    source = bridge("source_import", {"body": {"name": "synthetic-course.txt", "content_base64": base64.b64encode(text.encode()).decode()}})
    job_id = "synthetic_course_" + uuid.uuid4().hex
    bridge("job_enqueue", {"body": {"job_id": job_id, "kind": "text", "input_ref": source["source_id"]}})
    bridge("job_execute", {"job_id": job_id, "body": {"deadline_ms": 30000}})
    execution = bridge("jobs_get", {"job_id": job_id})
    deadline = time.monotonic() + 40
    while execution["state"] in {"queued", "running"} and time.monotonic() < deadline:
        time.sleep(0.15)
        execution = bridge("jobs_get", {"job_id": job_id})
    assert execution["state"] == "succeeded", execution
    transform = bridge("source_job_transform", {"source_id": source["source_id"], "job_id": job_id})
    content = transform["content"]
    knowledge = bridge("knowledge_from_transform", {"body": {"knowledge_type": "FACTUAL_CLAIM", "body": content,
        "source_id": source["source_id"], "job_id": job_id, "transform_id": transform["transform_id"],
        "selection_start_utf16": 0, "selection_end_utf16": len(content.encode("utf-16-le")) // 2, "quote": content}})
    kid = knowledge["knowledge_id"]
    unaccepted = bridge_status("course_from_knowledge", {"body": {"knowledge_id": kid}})
    missing = bridge_status("course_get", {"course_id": "course-not-present"})
    assert unaccepted["status"] == 409 and missing["status"] == 404
    detail = bridge("knowledge_get", {"id": kid})
    bridge("knowledge_review", {"id": kid, "body": {"action": "accepted", "reviewer": "SYNTHETIC_TEST_ACTOR_NOT_HUMAN_SIGNOFF",
        "note": "Isolated authored fixture; no human acceptance evidence", "expected_version": detail["version"]}})
    ui_click("知识库")
    wait("return !!document.querySelector('form label input')")
    ui_type("form label input", "SYNTHETIC course lesson evidence")
    ui_click("搜索")
    result = bridge("search", {"q": "SYNTHETIC course lesson evidence"})
    head = next(item["head"] for item in result["items"] if item["knowledge_id"] == kid)
    wait("return [...document.querySelectorAll('button')].some(b=>b.textContent===" + json.dumps(head) + ")")
    ui_click(head)
    wait("return !!document.querySelector('[aria-label=\"课程与课时\"]')")
    ui_click("从当前知识生成课程与课时")
    wait("return document.querySelector('[aria-label=\"课程候选课时\"]')?.textContent.includes('SYNTHETIC course lesson evidence')")
    geometry = js("const article=document.querySelector('[aria-label=\"课程候选课时\"]'),pre=article.querySelector('pre');return {article_client:article.clientWidth,article_scroll:article.scrollWidth,pre_client:pre.clientWidth,pre_scroll:pre.scrollWidth,white_space:getComputedStyle(pre).whiteSpace};")
    assert geometry["article_scroll"] <= geometry["article_client"] + 2 and geometry["pre_scroll"] <= geometry["pre_client"] + 2, geometry
    js("document.querySelector('[aria-label=\"课程候选课时\"]').scrollIntoView({block:'center'});")
    screenshot("synthetic-course-lesson.png")
    # Idempotent Core re-read supplies canonical identities without reading private UI state.
    created = bridge("course_from_knowledge", {"body": {"knowledge_id": kid}})
    course_id = created["course"]["manifest"]["manifest_id"]
    suggested = created["suggested_learning_item"]
    key = suggested["item_key"]
    assert len(key) == 159 and created["course"]["status"] == "candidate" and created["human_review_required"] is True
    ui_click("由课程课时建立学习问题")
    wait("return [...document.querySelectorAll('ul[aria-label=\"复习队列\"] button[data-learning-item-key]')].some(b=>b.getAttribute('data-learning-item-key')===" + json.dumps(key) + ")")
    ui_click(key, "//ul[@aria-label='复习队列']")
    wait("return [...document.querySelectorAll('label')].some(l=>l.textContent.includes('本次答案'))")
    assessment = bridge("assessment_get", {"item_key": key})
    state = bridge("learning_state", {"item_key": key})
    assert assessment["item_key"] == key and assessment["knowledge_id"] == kid and assessment["knowledge_version"] == kid
    assert state["item_key"] == key and state["learner"]["assessment"]["assessment_id"] == assessment["assessment_id"]
    history = bridge("learning_history", {"item_key": key})
    return {"status": "PASS", "fixture_data": "SYNTHETIC_AUTHORED", "review_actor": "SYNTHETIC_TEST_ACTOR_NOT_HUMAN_SIGNOFF",
        "human_signoff": False, "runtime_evidence": "REAL_NATIVE_HOST_CORE_WORKER", "knowledge_id": kid, "course_id": course_id,
        "item_key": key, "assessment": assessment, "learning_history": history, "lesson_geometry": geometry,
        "negative_unaccepted_status": unaccepted["status"], "negative_missing_status": missing["status"]}


def synthetic_template_pagination(bridge, js, wait, ui_click, screenshot, *, click_xpath):
    """501 authored objects through the real finite bridge and canonical writer."""
    baseline = bridge("documents_list")["snapshot_count"]
    metadata = {"schema":"archeaxis.template/v1","template_id":"T1","discipline_id":"math",
        "fields":{"status":"unevaluated"},"references":[],"learning_item_key":None}
    created = {}
    for index in range(501):
        value = bridge("document_create", {"body":{"title":f"SYNTHETIC 分页对象 {index:03}",
            "editor_json":{"type":"doc","attrs":{"archeaxis_template":metadata},"content":[{"type":"paragraph","content":[{"type":"text","text":f"Authored pagination fixture {index}"}]}]}}})
        created[value["document_id"]] = value
    first = bridge("documents_list")
    assert first["snapshot_count"] == baseline + 501 and len(first["documents"]) == 500
    extra = bridge("document_create", {"body":{"title":"SYNTHETIC 并发新增普通文档","editor_json":{"type":"doc","content":[]}}})
    second = bridge("documents_list", {"cursor":first["next_cursor"]})
    assert second["snapshot_count"] == first["snapshot_count"] and second["next_cursor"] is None
    rows = first["documents"] + second["documents"]
    ids = {row["document_id"] for row in rows}
    assert len(rows) == len(ids) == baseline + 501 and extra["document_id"] not in ids and set(created).issubset(ids)
    target = next(created[row["document_id"]] for row in first["documents"] if row["document_id"] in created)
    linker = next(created[row["document_id"]] for row in second["documents"] if row["document_id"] in created)
    editor = json.loads(json.dumps(linker["editor_json"]))
    editor["attrs"]["archeaxis_template"]["references"] = [{"document_id":target["document_id"],"version":1,"block_id":None,"relation":"supports","x":20,"y":20}]
    saved = bridge("document_draft", {"document_id":linker["document_id"],"body":{"expected_version":1,"editor_json":editor}})
    assert saved["version"] == 2
    ui_click("资料库")
    click_xpath("//details[@class='template-launcher' and not(@open)]/summary")
    wait("return document.querySelector('[aria-label=\"已保存模板\"]')?.querySelectorAll('button').length===501", seconds=60)
    ui_click(target["title"] + " · v1", "//nav[@aria-label='已保存模板']")
    wait("return document.querySelector('[aria-label=\"反向引用\"]')?.textContent.includes(" + json.dumps(linker["title"]) + ")")
    wait("return document.querySelector('[aria-label=\"学科模板工作区\"]')?.textContent.includes('当前学科集合 501 个对象，1 条关系')")
    js("document.querySelector('[aria-label=\"反向引用\"]').scrollIntoView({block:'center'});")
    screenshot("synthetic-template-cross-page.png")
    return {"status":"PASS","fixture_data":"SYNTHETIC_AUTHORED","runtime_evidence":"REAL_NATIVE_HOST_CORE",
        "human_signoff":False,"authored_count":501,"snapshot_count":len(ids),"refresh_count":baseline+502,
        "excluded_concurrent_document":extra["document_id"],"target":target,"linker":saved,
        "page_sizes":[len(first["documents"]),len(second["documents"])],"cross_page_backlink":"PASS","relation_total":1}


def independent_material_mode(parser, args):
    mode = "recovery" if args.material_companion_recovery_loop else "cancel" if args.material_companion_cancel_loop else None
    if mode is None:
        if args.material_companion_actual_model or args.material_companion_model:
            parser.error("independent material/companion options require an explicit independent mode")
        return None
    if not args.material_companion_actual_model or not args.material_companion_model:
        parser.error("independent material/companion requires explicit --material-companion-actual-model and --material-companion-model")
    if not re.fullmatch(r"[A-Za-z0-9_.:/@+-]{1,256}", args.material_companion_model):
        parser.error("invalid independent material/companion model identity")
    if any((args.grouped_common_owner_loop, args.grouped_run_ai, args.grouped_authored_intervention,
            args.grouped_model, args.grouped_save_deep_binding, args.grouped_material_companion_loop,
            args.grouped_material_companion_cancel, args.grouped_max_tokens, args.require_actual_ai_loop,
            args.grouped_pointer_navigation, args.grouped_review_ack_loss, args.grouped_multi_review_ack_loss,
            args.grouped_machine_ack_loss, args.grouped_machine_cancel, args.closure_features,
            args.closure_downloads, args.synthetic_course_loop, args.synthetic_template_pagination,
            args.installed_draft_conflict_loop, args.character_memory_loop, args.configuration_plan_loop,
            args.be10_handoff_reader_loop, args.ui_import_manifest, args.ui_format_conversion, args.ui_format_reparse,
            args.ui_format_citations, args.ui_original_text_citations, args.installer)):
        parser.error("independent material/companion cannot mix other journeys or installer qualification")
    if any(os.environ.get(key) == "1" for key in ("AAOS01_TEACHING_DRAFT_ONLY", "AAOS01_LEARNING_DRAFT_ONLY")):
        parser.error("independent material/companion cannot mix draft isolation modes")
    return mode


def independent_element_command(request, session, element_id, action, body):
    if action == "pointer_click":
        return request("POST", f"/session/{session}/actions", {"actions":[{
            "type":"pointer", "id":"independent-owned-pointer", "parameters":{"pointerType":"mouse"},
            "actions":[{"type":"pointerMove", "origin":"viewport", "duration":0, **body},
                       {"type":"pointerDown", "button":0}, {"type":"pointerUp", "button":0}]}]})
    if action == "wheel":
        return request("POST", f"/session/{session}/actions", {"actions":[{
            "type":"wheel", "id":"independent-owned-scroll", "actions":[{
                "type":"scroll", "origin":"viewport", "duration":100, **body}]}]})
    return request("POST", f"/session/{session}/element/{element_id}/{action}", body)


def run_material_independent_branch(*, mode, selected_model, grouped, js, wait, element, command, bridge, restart, screenshot, accept_navigation_alert, receipt):
    actions = []
    section = receipt["material_companion_independent"] = {"actions": actions}
    ui = grouped.GroupedUI(js, wait, element, command, actions, accept_navigation_alert)
    helper = load("independent_material_native_journey", REPO / "scripts/probes/aaos01_material_independent_loop.py")
    material = load("independent_material_controls", REPO / "scripts/probes/aaos01_material_companion_loop.py")
    helper.run(mode=mode, ui=ui, read=grouped.readonly_bridge(bridge), js=js, wait=wait,
               restart=restart, screenshot=screenshot, grouped=grouped, material=material,
               selected_model=selected_model, report=section)
    return section["engineering_status"] == "PASS"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", type=Path, required=True)
    parser.add_argument("--driver", type=Path)
    parser.add_argument("--native-driver", type=Path)
    parser.add_argument("--build-receipt", type=Path, help="Bind a candidate to its current source and host/Core hashes")
    parser.add_argument("--configuration-plan-loop", action="store_true", help="Explicit isolated BE08 native configuration and read-only plan journey; no installer or model execution")
    parser.add_argument("--be10-handoff-reader-loop", action="store_true", help="Isolated page-16 pinned reader with synthetic UI note, actual Core read-only handoff, no receiver or model")
    parser.add_argument("--character-memory-loop", action="store_true", help="Explicit independent BE06 synthetic memory UI, cold reopen and owned local JSON download; no model or installed claim")
    parser.add_argument("--ui-import-manifest", type=Path, help="Explicit 18-format synthetic fixture identities for actual file input qualification")
    parser.add_argument("--ui-format-conversion", action="store_true", help="Execute actual UI content controls for explicit synthetic import manifest")
    parser.add_argument("--ui-format-reparse", action="store_true", help="Independent second actual UI conversion; preserve first job outputs")
    parser.add_argument("--ui-format-citations", action="store_true", help="Actual supported structure citation controls with restart resolution")
    parser.add_argument("--ui-original-text-citations", action="store_true", help="Actual TXT/MD original Ctrl+A selection, byte range and restart resolution")
    parser.add_argument("--installed-openmaic-ui-receipt", type=Path,
                        help="Independent installed OpenMAIC loopback generation, native fixed scene reading, position and quiz submission with cold reopening")
    parser.add_argument("--installed-source-binding", nargs=2, metavar=("IDENTITY", "SHA256"),
                        help="Local pinned installer identity for the installed build readback")
    parser.add_argument("--installed-draft-conflict-loop", action="store_true", help="Independent installed synthetic initialization + trusted UI 409 recovery; no Owner qualification")
    parser.add_argument("--grouped-common-owner-loop", action="store_true", help="Current grouped UI authored TXT/MD journey; bridge reads only, no Owner signoff")
    parser.add_argument("--verify-installed-viewports", action="store_true",
                        help="Verify the installed default, real fullscreen and restored window")
    parser.add_argument("--grouped-pointer-navigation", action="store_true", help="Observe one native pointer navigation after restart, without keyboard substitution")
    parser.add_argument("--grouped-review-ack-loss", action="store_true", help="Synthetic ACK loss after real review persistence, with two cold restarts")
    parser.add_argument("--grouped-multi-review-ack-loss", action="store_true", help="Two native UI review journals, explicit selection and independent exact-body recovery")
    parser.add_argument("--grouped-machine-ack-loss", action="store_true", help="Discard one actual answer ACK, cold restart and recover exact history without inference")
    parser.add_argument("--grouped-machine-cancel", action="store_true", help="Explicit actual model route UI cancellation, durable local-worker audit/clear, cold restart and fresh normal answer; provider stop remains unknown")
    parser.add_argument("--closure-features", action="store_true", help="Explicit current grouped native responsibilities and document package reimport qualification with synthetic material")
    parser.add_argument("--closure-downloads", action="store_true", help="Opt-in owned WebView download to isolated journey directory and trusted file reimport; requires closure features")
    parser.add_argument("--grouped-authored-intervention", action="store_true", help="Explicit identity-bound engineering intervention/adoption and independent actual-model retest; not Owner or independent model-error adjudication")
    parser.add_argument("--grouped-run-ai", "--actual-model", action="store_true", help="Opt-in existing actual model route only; no model/provider changes or fabricated errors")
    parser.add_argument("--grouped-model", help="Explicit already-authorized local model choice through the formal UI; no endpoint or global configuration change")
    parser.add_argument("--grouped-save-binding-lane", choices=("fast", "deep"), help="Save explicit answer/retest lane through formal configuration UI, verify frozen requests and cold reopen")
    parser.add_argument("--grouped-save-deep-binding", action="store_true", help="Save answer/retest DEEP bindings through UI on the fresh synthetic workspace; require frozen binding receipts and cold reopen")
    parser.add_argument("--grouped-material-companion-loop", action="store_true", help="Extend saved-DEEP actual-model journey to material/companion UI calls, readonly receipts and cold/restore reopen on the synthetic workspace")
    parser.add_argument("--grouped-material-companion-cancel", action="store_true", help="After the material/companion journey, cancel one admitted request per purpose through UI and verify cold readback; provider stop remains UNKNOWN")
    parser.add_argument("--grouped-max-tokens", type=int, choices=[2048,4096], help="Explicit per-task output budget through the formal UI")
    parser.add_argument("--require-actual-ai-loop", action="store_true", help="Require actual answer, adopted engineering correction, independent retest and restore refusal; no Owner or accuracy qualification")
    parser.add_argument("--synthetic-course-loop", action="store_true", help="Explicit authored fixture with synthetic review actor; never human signoff")
    parser.add_argument("--synthetic-template-pagination", action="store_true", help="501 authored template objects; real Core pagination and UI, no human signoff")
    parser.add_argument(
        "--session-timeout",
        type=int,
        default=120,
        help="Bounded cold WebView2 handshake timeout; failure remains nonzero",
    )
    parser.add_argument(
        "--installer",
        type=Path,
        help="Exact parent-verified NSIS installer identity; does not itself establish installation",
    )
    independent_modes = parser.add_mutually_exclusive_group()
    independent_modes.add_argument("--v3-consumer-loop", action="store_true", help="Independent incremental DeepTutor/OpenMAIC/Canvas/L0/X8 trusted native UI journey with owned synthetic loopback model; never the inherited grouped/format loops")
    parser.add_argument("--v3-seed-receipt", type=Path, help="Explicit project-owned native-seed.json from the same candidate; restored only through Core maintenance")
    parser.add_argument("--v3-seed-receipt-sha256", help="Exact SHA-256 of --v3-seed-receipt; both options required together")
    independent_modes.add_argument("--material-companion-recovery-loop", action="store_true", help="Independent actual material/companion, cold and backup recovery on fresh synthetic data; no answer/retest qualification")
    independent_modes.add_argument("--material-companion-cancel-loop", action="store_true", help="Independent admitted material/companion UI cancel and cold recovery; no prior successful generation or provider-stop claim")
    parser.add_argument("--material-companion-actual-model", action="store_true", help="Explicit actual model opt-in only for an independent material/companion mode")
    parser.add_argument("--material-companion-model", help="Explicit authorized local model for independent material/companion; no global provider changes")
    args = parser.parse_args()
    if args.verify_installed_viewports and not (args.installer and args.grouped_common_owner_loop):
        parser.error("installed viewport checks require the installed grouped journey")
    if bool(args.v3_seed_receipt) != bool(args.v3_seed_receipt_sha256):
        parser.error("V3 seed receipt and its explicit SHA-256 are required together")
    if args.v3_seed_receipt and not args.v3_consumer_loop:
        parser.error("V3 seed restore requires --v3-consumer-loop")
    if args.v3_consumer_loop:
        common = {"host", "driver", "native_driver", "build_receipt", "session_timeout", "installer",
                  "v3_consumer_loop", "v3_seed_receipt", "v3_seed_receipt_sha256"}
        if any(value for key, value in vars(args).items() if key not in common):
            parser.error("V3 consumers cannot mix any inherited journey or model-selection options")
        if not args.build_receipt:
            parser.error("V3 consumers require an exact candidate --build-receipt")
        if any(os.environ.get(key) == "1" for key in ("AAOS01_TEACHING_DRAFT_ONLY", "AAOS01_LEARNING_DRAFT_ONLY")):
            parser.error("V3 consumers cannot mix inherited draft isolation modes")
    if args.installed_source_binding and not args.installed_openmaic_ui_receipt:
        parser.error("source binding requires the installed OpenMAIC journey")
    if args.installed_openmaic_ui_receipt:
        common = {"host", "driver", "native_driver", "session_timeout", "installer",
                  "installed_openmaic_ui_receipt", "installed_source_binding"}
        if not args.installer or any(value for key, value in vars(args).items() if key not in common):
            parser.error("installed OpenMAIC UI must bind the installer and cannot mix other journeys or model options")
        if any(os.environ.get(key) == "1" for key in ("AAOS01_TEACHING_DRAFT_ONLY", "AAOS01_LEARNING_DRAFT_ONLY")):
            parser.error("installed OpenMAIC UI cannot mix inherited draft isolation modes")
    material_mode = independent_material_mode(parser, args)
    assert not args.ui_original_text_citations or args.ui_import_manifest is not None, "Original text citations require synthetic import manifest"
    assert not args.ui_format_citations or (args.ui_format_conversion and args.ui_import_manifest is not None), "UI citations require explicit synthetic import and conversion"
    assert not args.ui_format_reparse or (args.ui_format_conversion and args.ui_import_manifest is not None), "UI reparse requires explicit synthetic import and conversion"
    if args.require_actual_ai_loop and not (args.grouped_common_owner_loop and args.grouped_run_ai and args.grouped_authored_intervention):
        parser.error("required actual AI loop requires --grouped-common-owner-loop, --actual-model and --grouped-authored-intervention")
    if not 45 <= args.session_timeout <= 180:
        parser.error("session timeout must be between 45 and 180 seconds")
    if args.grouped_authored_intervention and not args.grouped_run_ai:
        parser.error("authored intervention requires explicit --actual-model")
    if args.grouped_run_ai and not args.grouped_common_owner_loop:
        parser.error("grouped AI requires the grouped journey branch")
    if args.grouped_machine_cancel and (not args.grouped_run_ai or not args.grouped_common_owner_loop or args.grouped_machine_ack_loss):
        parser.error("machine cancellation requires the actual-model grouped journey and cannot mix answer ACK loss")
    if args.closure_downloads and not args.closure_features:
        parser.error("--closure-downloads requires --closure-features")
    if args.closure_features and not args.grouped_common_owner_loop:
        parser.error("closure features require the grouped native journey")
    if args.grouped_model and not args.grouped_run_ai:
        parser.error("explicit local selection requires an actual-model grouped journey")
    if args.grouped_save_deep_binding and args.grouped_save_binding_lane not in (None, "deep"):
        parser.error("legacy DEEP flag conflicts with explicit FAST lane")
    if args.grouped_save_binding_lane:
        args.grouped_save_deep_binding = True
    if args.grouped_material_companion_loop and args.grouped_save_binding_lane == "fast":
        parser.error("material/companion qualification remains DEEP-only")
    if args.grouped_save_deep_binding and (not args.require_actual_ai_loop or not args.grouped_model or args.grouped_machine_ack_loss or args.grouped_machine_cancel):
        parser.error("saved binding requires explicit model and required actual AI loop; separate ACK-loss/cancellation qualification")
    if args.grouped_max_tokens and not args.grouped_run_ai:
        parser.error("explicit output budget requires an actual-model grouped journey")
    if args.grouped_material_companion_loop and not args.grouped_save_deep_binding:
        parser.error("material/companion requires --grouped-save-deep-binding and its actual-model requirements")
    if args.grouped_material_companion_cancel and not args.grouped_material_companion_loop:
        parser.error("material/companion cancellation requires --grouped-material-companion-loop")
    if args.grouped_common_owner_loop and (args.synthetic_course_loop or args.synthetic_template_pagination):
        parser.error("grouped qualification cannot mix compatibility fixtures")
    validate_conflict_branch(args)
    if args.character_memory_loop and any((args.grouped_common_owner_loop, args.installed_draft_conflict_loop, args.synthetic_course_loop, args.synthetic_template_pagination, args.ui_import_manifest, args.installer, args.grouped_pointer_navigation, args.grouped_review_ack_loss, args.grouped_multi_review_ack_loss, args.grouped_machine_ack_loss)):
        parser.error("character-memory candidate qualification cannot mix other journeys or installer qualification")
    if args.configuration_plan_loop and any((args.character_memory_loop, args.grouped_common_owner_loop, args.installed_draft_conflict_loop, args.synthetic_course_loop, args.synthetic_template_pagination, args.ui_import_manifest, args.installer, args.grouped_pointer_navigation, args.grouped_review_ack_loss, args.grouped_multi_review_ack_loss, args.grouped_machine_ack_loss, args.grouped_run_ai)):
        parser.error("configuration-plan candidate qualification cannot mix other journeys, models or installer qualification")
    if args.be10_handoff_reader_loop and any((args.configuration_plan_loop, args.character_memory_loop, args.grouped_common_owner_loop, args.installed_draft_conflict_loop, args.synthetic_course_loop, args.synthetic_template_pagination, args.ui_import_manifest, args.ui_format_conversion, args.ui_format_reparse,
            args.ui_format_citations, args.ui_original_text_citations, args.installer,
            args.grouped_run_ai, args.grouped_model, args.grouped_save_deep_binding,
            args.grouped_pointer_navigation, args.grouped_review_ack_loss, args.grouped_multi_review_ack_loss,
            args.grouped_machine_ack_loss, args.grouped_machine_cancel, args.closure_features,
            args.closure_downloads, args.grouped_material_companion_loop,
            args.grouped_material_companion_cancel, args.grouped_authored_intervention,
            args.grouped_max_tokens, args.require_actual_ai_loop, material_mode)):
        parser.error("BE10 page-16 reader cannot mix other journeys, model calls or installer qualification")
    host = args.host.resolve()
    tools = REPO / ".project-local/task-runtime/aaos01-tools"
    driver = (args.driver or tools / "tauri-driver-2.1.0/bin/tauri-driver.exe").resolve()
    edge = (args.native_driver or tools / "edge-154.0.4258.48/msedgedriver.exe").resolve()
    paths, env, run_owner = probe_environment()
    compiled_binding = {"status": "UNVERIFIED", "reason": "Candidate build binding not supplied; installation is qualified only by its parent verifier"}
    if args.build_receipt:
        launcher = load("native_probe_binding", REPO / "scripts/runtime/dev.py")
        receipt_path = launcher.safe_path(args.build_receipt)
        receipt_path.relative_to(paths["dev"])
        candidate = json.loads(receipt_path.read_text(encoding="utf-8"))
        build_commit = candidate.get("source_commit")
        assert isinstance(build_commit, str) and re.fullmatch(r"[a-f0-9]{40}", build_commit), "Invalid candidate source commit"
        build_tree = subprocess.check_output(["git", "rev-parse", build_commit + "^{tree}"], cwd=REPO, text=True, encoding="utf-8").strip()
        assert build_tree == candidate["source_tree"], "Candidate build tree mismatch"
        committed_paths = (subprocess.check_output(["git", "diff", build_commit + "..HEAD", "--name-only", "--no-renames"], cwd=REPO, text=True, encoding="utf-8").splitlines()
                           if build_commit != env["ARCHEAXIS_SOURCE_COMMIT"] else [])
        compiled_binding = qualify_candidate_build(candidate, env, identity(host),
            identity(host.parent / "core/archeaxis-api.exe"), identity(host.parent / "backend-runtime-manifest.json"), committed_paths)
        compiled_binding["build_receipt"] = identity(receipt_path)
    work = paths["tmp"] / "journey"
    work.mkdir(parents=True)
    native_log = work / "native-driver.log"
    wrapper = work / "native-driver.cmd"
    # Tauri forwards only its owned --port/--host arguments. The native driver
    # otherwise discards diagnostics; capture them in this probe's own root.
    wrapper.write_text(
        '@echo off\r\n"'
        + str(edge).replace("%", "%%")
        + '" --log-level=INFO --log-path="'
        + str(native_log).replace("%", "%%")
        + '" %*\r\nexit /b %ERRORLEVEL%\r\n',
        encoding="utf-8",
    )
    port, native = free_port(), free_port()
    for key in (
        "ARCHEAXIS_DEV_EXTERNAL_BACKEND",
        "ARCHEAXIS_WEBDRIVER_CDP_PORT",
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        "WEBVIEW2_USER_DATA_FOLDER",
    ):
        env.pop(key, None)
    env["ARCHEAXIS_PORTABLE_ROOT"] = str(work / "data")
    if args.installed_openmaic_ui_receipt:
        for key in tuple(env):
            if key.startswith("ARCHEAXIS_MACHINE_"):
                env.pop(key)
    receipt = {
        "ok": False,
        "evidence_level": "REAL_TAURI_WEBDRIVER_CANDIDATE",
        "host": identity(host),
        "driver": identity(driver),
        "edge": identity(edge),
        "data_root": str(work / "data"),
        "steps": [],
        "run_root": str(paths["run"]),
        "source_patch_sha256": env["ARCHEAXIS_SOURCE_PATCH_SHA256"],
        "compiled_source_binding": compiled_binding,
        "conditions": {
            "new_session_timeout_seconds": args.session_timeout,
            "ordinary_request_timeout_seconds": 45,
            "proxy_environment_present": any(key.lower() in ("http_proxy", "https_proxy", "all_proxy", "no_proxy") for key in os.environ),
            "local_http_transport": "explicit_loopback_no_proxy",
            "cdp_arguments_transport": "validated_port_via_native_webview_api",
            "webview_user_data_folder": str(work / "webview"),
            "webview_user_data_folder_owner": "Owned host per-process WEBVIEW2_USER_DATA_FOLDER",
            "webview_user_data_folder_strategy": "Fresh session-N profile per launch; canonical product data root unchanged",
        },
        "limitations": [
            installation_limitation(args.installer),
            "Programmatic Chinese text, not physical native IME",
            "No human signoff; optional authored course fixture uses an explicitly synthetic review actor only",
            "One engineering run, not whole UI P95 acceptance",
        ],
    }
    if args.installer:
        receipt["installer"] = identity(args.installer.resolve())
        receipt["installation_context"] = (
            "Parent installer verifier supplies installed host; this probe hashes installer only"
        )
    session = None
    process = None
    owned_host = None
    owned_host_records = []
    attach_ports = []
    owned_tree_collection_verified = False
    v3_model = None
    log = (work / "driver.log").open("wb")

    driver_transport = OwnedWebDriverTransport(port)

    def request(method, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        req = Request(
            f"http://127.0.0.1:{port}" + path,
            data=data,
            method=method,
            headers={"Content-Type": "application/json"},
        )
        try:
            timeout = args.session_timeout if method == "POST" and path == "/session" else 45
            with driver_transport.open(req, timeout=timeout) as response:
                value = json.load(response)["value"]
        except HTTPError as error:
            body = error.read().decode("utf-8", "replace")
            try:
                protocol = json.loads(body)["value"]
            except (ValueError, KeyError, TypeError):
                raise RuntimeError(f"WebDriver {method} {path}: {body}") from error
            if isinstance(protocol, dict) and protocol.get("error"):
                raise WebDriverProtocolError(protocol) from error
            raise RuntimeError(f"WebDriver {method} {path}: {body}") from error
        # Successful script results are arbitrary JSON, including application
        # objects with an "error" field. Protocol failures use the HTTP error
        # branch above; keep malformed error checks for non-script commands.
        if isinstance(value, dict) and value.get("error") and not path.endswith(("/execute/sync", "/execute/async")):
            raise WebDriverProtocolError(value)
        return value

    def js(script, arguments=None):
        return request(
            "POST", f"/session/{session}/execute/sync", {"script": script, "args": arguments or []}
        )

    def ui_element(using, selector):
        value = request("POST", f"/session/{session}/element", {"using": using, "value": selector})
        return value["element-6066-11e4-a52e-4f735466cecf"]

    def ui_click_xpath(selector):
        click_current_element(request, ui_element, session, selector)
        receipt.setdefault("ui_selectors", []).append({"action": "click", "selector": selector})

    def ui_click(text, scope=""):
        if not scope and text in {"资料库", "知识库"}:
            space = {"资料库": "library", "知识库": "vault"}[text]
            navigate_compatibility_space(js, wait, space)
            receipt.setdefault("ui_selectors", []).append({"action": "public_compatibility_route", "hash": "#space=" + space, "new_page_qualification": False})
            return
        ui_click_xpath(navigation_button_selector(text, scope))

    def ui_type(selector, text):
        element = ui_element("css selector", selector)
        # Read-only selection controls can lose focus while citation save disables
        # them. Restore focus with a native click before sending navigation keys.
        if js("return !!document.querySelector(" + json.dumps(selector) + ")?.matches('textarea[readonly]')"):
            request("POST", f"/session/{session}/element/{element}/click", {})
            js("const a=document.querySelector(" + json.dumps(selector) + ");window.__originalSelectionKeys=[];if(!a.dataset.keyTrace){a.dataset.keyTrace='1';a.addEventListener('keyup',e=>setTimeout(()=>{if(window.__originalSelectionKeys.length<64)window.__originalSelectionKeys.push({key:e.key,trusted:e.isTrusted,ctrl:e.ctrlKey,shift:e.shiftKey,start:a.selectionStart,end:a.selectionEnd});},20));}")
            actions, held = [], []
            for key in text:
                if key == "\ue000":
                    actions.extend({"type": "keyUp", "value": modifier} for modifier in reversed(held))
                    held.clear()
                elif key in {"\ue008", "\ue009", "\ue00a", "\ue03d"}:
                    actions.append({"type": "keyDown", "value": key})
                    held.append(key)
                else:
                    actions.extend([{"type": "keyDown", "value": key}, {"type": "keyUp", "value": key}])
                # Allow the WebView select/key-up handlers to finish before the
                # next caret movement; a zero-duration burst can restore an old
                # controlled-input selection between queued events.
                actions.append({"type": "pause", "duration": 80})
            actions.extend({"type": "keyUp", "value": modifier} for modifier in reversed(held))
            try:
                request("POST", f"/session/{session}/actions", {"actions": [{"type": "key", "id": "original-selection-keyboard", "actions": actions}]})
            finally:
                request("DELETE", f"/session/{session}/actions")
        else:
            request("POST", f"/session/{session}/element/{element}/value", {"text": text})
        receipt.setdefault("ui_selectors", []).append({"action": "type", "selector": selector})

    def ui_select_emoji():
        selector = '[aria-label="原件文本范围引用"] textarea'
        element = ui_element("css selector", selector)
        request("POST", f"/session/{session}/element/{element}/click", {})
        metrics = js("const a=document.querySelector(" + json.dumps(selector) + ");a.scrollIntoView({block:'center'});a.scrollTop=0;const r=a.getBoundingClientRect(),s=getComputedStyle(a),c=document.createElement('canvas').getContext('2d');c.font=s.fontSize+' '+s.fontFamily;const line=parseFloat(s.lineHeight)||parseFloat(s.fontSize)*1.2;return {x:Math.round(r.left+parseFloat(s.borderLeftWidth)+parseFloat(s.paddingLeft)),y:Math.round(r.top+parseFloat(s.borderTopWidth)+parseFloat(s.paddingTop)+line*1.5),width:Math.ceil(c.measureText('😀').width)}")
        js("window.__originalSelectionPointer=" + json.dumps(metrics) + ";const a=document.querySelector(" + json.dumps(selector) + ");for(const name of ['pointerdown','pointerup'])a.addEventListener(name,e=>{window.__originalSelectionPointer[name]={x:e.clientX,y:e.clientY,trusted:e.isTrusted,disabled:a.disabled,prevented:e.defaultPrevented};setTimeout(()=>{window.__originalSelectionPointer[name].prevented=e.defaultPrevented;},0);},{once:true});")
        js("window.addEventListener('pointerup',e=>{window.__originalSelectionPointer.windowUp={x:e.clientX,y:e.clientY,tag:e.target.tagName,trusted:e.isTrusted};},{once:true});")
        js("const a=document.querySelector(" + json.dumps(selector) + ");window.__originalSelectionPointer.events=[];for(const name of ['mousedown','mousemove','mouseup','pointercancel','lostpointercapture','dragstart','dragend','drop','select','selectionchange'])window.addEventListener(name,e=>{const trace=window.__originalSelectionPointer.events;if(trace.length<48)trace.push({event:name,tag:e.target?.tagName,trusted:e.isTrusted,prevented:e.defaultPrevented,connected:a.isConnected,disabled:a.disabled,start:a.selectionStart,end:a.selectionEnd,x:e.clientX,y:e.clientY});}, {capture:true});")
        origin = "viewport"
        actions = [{"type": "pointerMove", "origin": origin, "x": metrics["x"], "y": metrics["y"], "duration": 100}, {"type": "pointerDown", "button": 0}, {"type": "pause", "duration": 100}, {"type": "pointerMove", "origin": origin, "x": metrics["x"] + metrics["width"], "y": metrics["y"], "duration": 300}, {"type": "pointerUp", "button": 0}]
        try:
            request("POST", f"/session/{session}/actions", {"actions": [{"type": "pointer", "id": "original-selection-mouse", "parameters": {"pointerType": "mouse"}, "actions": actions}]})
        finally:
            request("DELETE", f"/session/{session}/actions")
        receipt.setdefault("ui_selectors", []).append({"action": "trusted_pointer_drag", "selector": selector, "target": "second-line-emoji"})

    def bridge(operation, payload=None):
        value = request(
            "POST",
            f"/session/{session}/execute/async",
            {
                "script": "const cb=arguments[arguments.length-1];window.__TAURI__.core.invoke('core_command',{request:{operation:arguments[0],payload:arguments[1]}}).then(v=>cb({ok:true,value:v}),e=>cb({ok:false,error:String(e)}));",
                "args": [operation, payload or {}],
            },
        )
        if not value["ok"]:
            raise RuntimeError({"operation": operation, "job_id": (payload or {}).get("job_id"), "error": value.get("error")})
        reply = value["value"]
        assert 200 <= reply["status"] < 300, reply
        return reply["body"]

    def bridge_status(operation, payload):
        value = request("POST", f"/session/{session}/execute/async", {
            "script": "const cb=arguments[arguments.length-1];window.__TAURI__.core.invoke('core_command',{request:{operation:arguments[0],payload:arguments[1]}}).then(v=>cb({ok:true,value:v}),e=>cb({ok:false,error:String(e)}));",
            "args": [operation, payload],
        })
        assert value["ok"], value
        return value["value"]

    def native_command(command, payload=None):
        value = request(
            "POST",
            f"/session/{session}/execute/async",
            {
                "script": "const cb=arguments[arguments.length-1];window.__TAURI__.core.invoke(arguments[0],arguments[1]).then(v=>cb({ok:true,value:v}),e=>cb({ok:false,error:String(e)}));",
                "args": [command, payload or {}],
            },
        )
        assert value["ok"], value
        return value["value"]

    def wait(script, seconds=30):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            if js(script):
                return
            time.sleep(0.15)
        raise TimeoutError("Window assertion deadline: " + script)

    def screenshot(name):
        content = base64.b64decode(request("GET", f"/session/{session}/screenshot"))
        assert content.startswith(b"\x89PNG") and len(content) > 100
        (work / name).write_bytes(content)
        receipt.setdefault("screenshots", []).append(identity(work / name))

    def launch():
        nonlocal session, owned_host, owned_tree_collection_verified
        began = time.monotonic()
        folder = work / "webview" / f"session-{len(receipt.get('launch_attempts', [])) + 1}"
        folder.mkdir(parents=True, exist_ok=False)
        cdp_port = free_port()
        attach_ports.append(cdp_port)
        host_env = dict(env)
        host_env["WEBVIEW2_USER_DATA_FOLDER"] = str(folder)
        host_env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = f"--remote-debugging-port={cdp_port} --remote-debugging-address=127.0.0.1"
        host_env["ARCHEAXIS_WEBDRIVER_CDP_PORT"] = str(cdp_port)
        owned_host = subprocess.Popen([str(host)], cwd=host.parent, env=host_env)
        receipt.setdefault("owned_host_pids", []).append(owned_host.pid)
        root_identity = next((row for row in native_process_rows() if row["pid"] == owned_host.pid), None)
        if root_identity is None:
            raise RuntimeError("Owned attach host creation identity unavailable")
        owned_host_records.append(root_identity)
        receipt.setdefault("launch_attempts", []).append({"user_data_folder": str(folder), "host_pid": owned_host.pid, "host_created": root_identity["created"], "mode":"owned_prelaunch_attach"})
        deadline = began + 40
        while True:
            if owned_host.poll() is not None:
                raise RuntimeError("Owned host exited before CDP")
            try:
                with loopback_urlopen(f"http://127.0.0.1:{cdp_port}/json/version", timeout=1) as response:
                    version = json.load(response)
                break
            except OSError as connection_error:
                nested_reason = getattr(connection_error, "reason", None)
                receipt["launch_attempts"][-1]["last_cdp_connection_error"] = {
                    "type": type(connection_error).__name__, "errno": getattr(connection_error, "errno", None),
                    "reason_type": type(nested_reason).__name__ if nested_reason is not None else None,
                    "reason_errno": getattr(nested_reason, "errno", None)}
                if time.monotonic() >= deadline:
                    try:
                        diagnostic = owned_attach_diagnostics(owned_host.pid, root_identity["created"], cdp_port, [folder, work / "data"])
                        owned_host_records.extend(diagnostic["owned_processes"])
                        owned_tree_collection_verified = True
                        receipt["launch_attempts"][-1]["timeout_diagnostics"] = diagnostic
                    except BaseException as diagnostic_error:
                        receipt["launch_attempts"][-1]["timeout_diagnostics"] = {
                            "collection_verified": False, "error_type": type(diagnostic_error).__name__,
                            "traceback": traceback.format_exc()}
                    raise TimeoutError("Owned attach CDP unavailable after 40 seconds") from None
                time.sleep(.2)
        edge_version = subprocess.check_output([str(edge), "--version"], text=True, timeout=10).strip()
        assert compatible_edge_versions(edge_version, version["Browser"]), "Runtime/driver version mismatch"
        receipt.setdefault("driver_compatibility", []).append({
            "driver": edge_version, "runtime": version["Browser"],
            "rule": "matching first three components; patch may differ",
            "source": "https://learn.microsoft.com/en-us/microsoft-edge/webdriver-chromium/",
        })
        owned = owned_process_rows(native_process_rows(), owned_host.pid)
        owned_host_records.extend(owned)
        owned_tree_collection_verified = True
        listeners = owned_cdp_listener_rows(cdp_port, owned)
        receipt["launch_attempts"][-1].update({"owned_processes":owned,"cdp_version":version["Browser"],"listeners":listeners,"listener_process_identities":[row for row in owned if row["pid"] in {item["OwningProcess"] for item in listeners}]})
        result = request("POST", "/session", {"capabilities":{"alwaysMatch":{"browserName":"webview2","unhandledPromptBehavior":"ignore","ms:edgeChromium":True,"ms:edgeOptions":{"debuggerAddress":f"127.0.0.1:{cdp_port}"}}}})
        session = result["sessionId"]
        assert request("GET", f"/session/{session}/window/handles"), "Actual WebDriver window missing"
        request("POST", f"/session/{session}/timeouts", {"script":30000})
        wait_for_native_frontend(js, receipt["launch_attempts"][-1])
        if args.installer:
            window_authority = load("native_window_authority", REPO / "scripts/window_acceptance.py")
            verify_default_native_viewport(js, receipt["launch_attempts"][-1],
                                           window_authority.DEFAULT_VIEWPORT)
        launch_navigation = load("launch_rendered_navigation", REPO / "scripts/probes/aaos01_grouped_owner_loop.py")
        navigation_evidence = receipt.setdefault("navigation_entry", [])
        launch_controls = launch_navigation.GroupedUI(js, wait, ui_element,
            lambda element_id, action, body: trusted_grouped_element_command(request, session, element_id, action, body), navigation_evidence)
        if args.grouped_common_owner_loop or args.installed_draft_conflict_loop or args.character_memory_loop or args.configuration_plan_loop or args.be10_handoff_reader_loop or material_mode or args.v3_consumer_loop or getattr(args, "installed_openmaic_ui_receipt", None):
            receipt["navigation_scope"] = {"launch": "CURRENT_GROUPED_PAGE_ENTRY", "persisted_behavior": "CURRENT_GROUPED_NATIVE_UI", "compatibility": "NOT_EXECUTED"}
            if args.v3_consumer_loop or getattr(args, "installed_openmaic_ui_receipt", None):
                recovery = confirm_restored_working_state(bridge, ui_click, wait, js,
                    prepare_navigation=lambda: launch_navigation.prepare_rendered_navigation(launch_controls, navigation_evidence, fresh_profile=True))
                receipt.setdefault("launch_working_state_recovery", []).append(recovery)
            else:
                launch_navigation.prepare_rendered_navigation(launch_controls, navigation_evidence, fresh_profile=True)
        else:
            receipt["navigation_scope"] = {"launch": "CURRENT_GROUPED_PAGE_ENTRY", "persisted_behavior": "DECLARED_LEGACY_COMPATIBILITY_ROUTES", "new_layout_coverage": "SEPARATE_BROWSER_SMOKE"}
            # Restored-state confirmation can defer the guide's auto-open. Pause
            # it through the existing trusted UI only after the journal fence.
            recovery = confirm_restored_working_state(
                bridge, ui_click, wait, js,
                prepare_navigation=lambda: launch_navigation.prepare_rendered_navigation(launch_controls, navigation_evidence, fresh_profile=True),
            )
            receipt.setdefault("launch_working_state_recovery", []).append(recovery)
            navigate_compatibility_space(js, wait, "library")
        wait("const brand=document.querySelector('.fusion-brand img, .stitch-brand img, .stitch-brand svg'),r=brand?.getBoundingClientRect(),decoded=!brand||brand.tagName.toLowerCase()!=='img'||(brand.complete&&brand.naturalWidth>0&&brand.naturalHeight>0);const images=[...document.images].filter(n=>[...n.getClientRects()].some(r=>r.width>0&&r.height>0)&&!n.closest('[hidden],[aria-hidden=\"true\"],[inert]')&&Array.from((function*(x){for(;x;x=x.parentElement)yield x;})(n)).every(x=>{const s=getComputedStyle(x);return s.display!=='none'&&s.visibility!=='hidden'&&s.visibility!=='collapse';}));return !!r&&r.width>0&&r.height>0&&decoded&&images.every(n=>n.complete&&n.naturalWidth>0&&n.naturalHeight>0)")
        receipt.setdefault("brand_images", []).append(js("const brand=document.querySelector('.fusion-brand img, .stitch-brand img, .stitch-brand svg'),r=brand.getBoundingClientRect();return {brand:{kind:brand.tagName.toLowerCase(),width:r.width,height:r.height},visibleImages:[...document.images].filter(n=>[...n.getClientRects()].some(r=>r.width>0&&r.height>0)&&!n.closest('[hidden],[aria-hidden=\"true\"],[inert]')&&Array.from((function*(x){for(;x;x=x.parentElement)yield x;})(n)).every(x=>{const s=getComputedStyle(x);return s.display!=='none'&&s.visibility!=='hidden'&&s.visibility!=='collapse';})).map(n=>({className:n.className,width:n.naturalWidth,height:n.naturalHeight}))}"))
        receipt.setdefault("launches", []).append({"seconds":time.monotonic()-began,"capabilities":result["capabilities"],"user_data_folder":str(folder)})
        version = bridge("system_version")
        assert isinstance(version, dict)
        receipt["system_version"] = version
        if args.verify_installed_viewports and len(receipt["launches"]) == 1:
            verify_installed_viewports(js, wait, ui_click_xpath, screenshot,
                                       receipt["launch_attempts"][-1], window_authority)
        owned_host_records.extend(owned_process_rows(native_process_rows(), owned_host.pid))
        receipt.setdefault("windows", []).append(js("return {title:document.title,url:location.href,text:document.body.innerText}"))

    def close_session():
        nonlocal session, owned_host, owned_tree_collection_verified
        assert owned_host is not None, "Owned host identity missing"
        pid = owned_host.pid
        live_rows = native_process_rows()
        owned_host_records.extend(owned_process_rows(live_rows, pid))
        owned_tree_collection_verified = True
        launch_identity = next((row for row in reversed(receipt["launch_attempts"])
                                if row["host_pid"] == pid), None)
        identity_record = ({"pid": pid, "created": launch_identity["host_created"]}
                           if launch_identity else None)
        def invoke_product_exit():
            return request("POST", f"/session/{session}/execute/async", {
                "script": "const cb=arguments[arguments.length-1];window.__TAURI__.core.invoke('exit_application').then(v=>cb({ok:true,value:v}),e=>cb({ok:false,error:String(e)}));",
                "args": []})

        request_owned_product_exit(owned_host, identity_record, live_rows,
            invoke_product_exit, receipt,
            confirm_synthetic=lambda record, timeout: confirm_owned_synthetic_close(
                owned_host, identity_record, record, timeout),
            diagnose_timeout=lambda: owned_exit_timeout_snapshot(owned_host, identity_record, work),
            nudge_exit=invoke_product_exit)
        if session:
            # Host has already verifiably exited with code 0.
            with suppress(OSError, RuntimeError):
                request("DELETE", f"/session/{session}")
        session = None
        owned_host = None

    try:
        if args.installed_openmaic_ui_receipt:
            receipt_dir = (REPO / ".project-local/task-runtime/aaos01-webdriver").resolve()
            target = args.installed_openmaic_ui_receipt.resolve()
            if not target.is_relative_to(receipt_dir) or target.name != "openmaic-installed.json" or target.exists():
                raise ValueError("OpenMAIC fixture receipt must use the fresh installed lifecycle evidence scope")
            subprocess.run([sys.executable, "-B", str(REPO / "scripts/probes/aaos_openmaic_generation_staged_loop.py"),
                "--root", str(host.parent), "--data-root", str(work / "data"), "--receipt", str(target),
                "--installed-runtime", "--native-ui-seed"], cwd=REPO, check=True, timeout=480)
            generated = json.loads(target.read_bytes())
            if not generated.get("ok") or generated.get("model_call_count") != generated.get("model_call_after_restart"):
                raise RuntimeError("OpenMAIC installed generation and cold replay receipt invalid")
            if not Path(generated["data_root"]).samefile(work / "data"):
                raise RuntimeError("OpenMAIC fixture uses a different workspace")
        if args.v3_consumer_loop:
            v3 = load("v3_consumer_native", REPO / "scripts/probes/aaos_v3_consumer_native.py")
            v3_seed = v3.load_seed(args.v3_seed_receipt, args.v3_seed_receipt_sha256, REPO,
                host.parent / "core/archeaxis-api.exe",
                {"commit": env["ARCHEAXIS_SOURCE_COMMIT"], "patch_sha256": env["ARCHEAXIS_SOURCE_PATCH_SHA256"]}) if args.v3_seed_receipt else None
            v3_model = v3.ControlledModel()
            # Owned child launch environment only; global product/provider settings stay intact.
            env.update(v3_model.start())
            receipt["v3_model_scope"] = {"route": "OWNED_LOOPBACK_SYNTHETIC", "global_environment_mutated": False,
                "model": v3.MODEL, "owner_acceptance": False}
        process = subprocess.Popen(
            [
                str(driver),
                "--port",
                str(port),
                "--native-port",
                str(native),
                "--native-driver",
                str(wrapper),
            ],
            env=env,
            cwd=work,
            stdout=log,
            stderr=subprocess.STDOUT,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        receipt["owned_driver_pid"] = process.pid
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError("Owned driver exited")
            try:
                request("GET", "/status")
                break
            except OSError:
                time.sleep(0.2)
        else:
            raise TimeoutError("Owned WebDriver readiness")
        if args.installed_draft_conflict_loop:
            conflict = load("installed_draft_conflict", REPO / "scripts/probes/aaos01_installed_draft_conflict_loop.py")
            installed_launcher = load("installed_conflict_launcher", host.parent / "start-backend.py")
            source_dev = load("installed_conflict_source", REPO / "scripts/runtime/dev.py")
            def conflict_source():
                _, patch = source_dev.worktree_identity(REPO)
                return {"commit": source_dev.git(REPO, "rev-parse", "HEAD"), "patch_sha256": patch}
            init_child = None
            receipt["installed_draft_conflict_loop"] = {"status": "IN_PROGRESS", "initialization": "SYNTHETIC_INITIALIZATION"}
            initialization = receipt["installed_draft_conflict_loop"]
            try:
                init_child, init_base, init_launch, init_tokens = installed_launcher.start(work / "data", installed_launcher.free_port(), workspace_name="archeaxis.sqlite")
                initialization["launcher"] = {"path": identity(host.parent / "start-backend.py"), "pid": init_child.pid, "core": identity(host.parent / "core/archeaxis-api.exe"), "workspace": init_launch["workspace"]}
                initialization["http_calls"] = []
                def init_http(method, path, body, expected):
                    status, result = installed_launcher.call(init_base, method, path, body, tokens=init_tokens, role="human")
                    initialization["http_calls"].append({"method": method, "path": path, "status": status, "result": result})
                    assert status == expected, {"path": path, "status": status, "expected": expected}
                    return result
                version = init_http("GET", "/api/v1/system/version", None, 200)
                assert Path(version["workspace_db"]).samefile(work / "data/archeaxis.sqlite")
                fixture = conflict.initialize_fixture(init_http, owned_fresh_workspace=True, source_identity=conflict_source())
                initialization["fixture"] = fixture
            finally:
                if init_child is not None:
                    init_code = installed_launcher.stop(init_child)
                    initialization["initializer_exit"] = {"method": "EXISTING_OWNED_LAUNCHER_TERMINATE_REAP", "exit_code": init_code, "stopped": init_child.poll() is not None, "graceful_exit": "NOT_CLAIMED"}
                    assert init_child.poll() is not None, "Initialization Core remained live"
        launch()
        if args.installed_openmaic_ui_receipt:
            v3 = load("installed_openmaic_readers", REPO / "scripts/probes/aaos_v3_consumer_native.py")
            grouped = load("installed_openmaic_trusted_controls", REPO / "scripts/probes/aaos01_grouped_owner_loop.py")
            section = receipt["installed_openmaic_ui"] = {"ui_actions": []}
            def openmaic_command(element_id, action, body):
                return trusted_grouped_element_command(request, session, element_id, action, body)
            def openmaic_restart():
                old_pid, old_session = owned_host.pid, session
                previous_ports = list(attach_ports)
                close_session()
                shutdown = receipt["host_shutdowns"][-1]
                drained = wait_owned_descendant_drain(owned_host_records, timeout=8)
                assert not drained["remaining"] and not tcp_listener_rows(ports=previous_ports)
                launch()
                return {"old_pid": old_pid, "new_pid": owned_host.pid, "old_session": old_session,
                        "new_session": session, "normal_exit": shutdown["exited"],
                        "exit_code": shutdown["exit_code"], "portable_root": str(work / "data")}
            controls = grouped.GroupedUI(js, wait, ui_element, openmaic_command, section["ui_actions"],
                lambda: accept_native_alert(request, session, section["ui_actions"]))
            journey = v3.Journey(ui=controls, bridge=bridge, js=js, wait=wait, restart=openmaic_restart,
                screenshot=screenshot, work=work, report=section, model=None)
            seeds = generated["native_ui_seed"]
            v3.installed_classroom(journey, seeds)
            v3.installed_reading(journey, seeds)
            # Distinguish candidates sharing a product version from the running host.
            source = v3.installed_source_binding(host, env, *args.installed_source_binding) if args.installed_source_binding else None
            v3.installed_build_identity(journey, env["ARCHEAXIS_SOURCE_COMMIT"], source=source)
            close_session()
            section.update(status="PASS", source=seeds["material"], fixed_scenes=seeds["scenes"],
                generation_scope="INSTALLED_CORE_NODE_SYNTHETIC_LOOPBACK",
                displayed_scope="NATIVE_SAFE_SLIDE_AND_QUIZ_READER",
                interactive_html_executed=False, owner_acceptance=False)
            receipt["ok"] = True
            raise _GroupedJourneyCompleteError()
        if args.v3_consumer_loop:
            grouped = load("v3_trusted_controls", REPO / "scripts/probes/aaos01_grouped_owner_loop.py")
            section = receipt["v3_consumers"] = {"ui_actions": []}
            def v3_command(element_id, action, body):
                return trusted_grouped_element_command(request, session, element_id, action, body)
            def v3_close():
                previous_ports = list(attach_ports)
                close_session()
                # Same-creation ownership only, no broad process-name cleanup.
                drained = wait_owned_descendant_drain(owned_host_records, timeout=8)
                section.setdefault("between_launch_cleanup", []).append(drained)
                assert not drained["remaining"], "Owned host descendants survived normal shutdown"
                assert not tcp_listener_rows(ports=previous_ports), "Owned host CDP port remained live"
            def v3_restart():
                old_pid, old_session = owned_host.pid, session
                v3_close()
                shutdown = receipt["host_shutdowns"][-1]
                launch()
                return {"old_pid": old_pid, "new_pid": owned_host.pid, "old_session": old_session,
                    "new_session": session, "normal_exit": shutdown["exited"], "exit_code": shutdown["exit_code"],
                    "portable_root": str(work / "data")}
            controls = grouped.GroupedUI(js, wait, ui_element, v3_command, section["ui_actions"],
                lambda: accept_native_alert(request, session, section["ui_actions"]))
            if v3_seed:
                v3.restore_seed(v3_seed, read=bridge, close=v3_close, launch=launch,
                    core=host.parent / "core/archeaxis-api.exe", work=work, env=env, report=section)
            v3.run(ui=controls, bridge=bridge, js=js, wait=wait, restart=v3_restart,
                screenshot=screenshot, work=work, report=section, model=v3_model, seed=v3_seed)
            receipt["steps"].append("Incremental V3 native consumers only; seed writes separately recorded; no inherited grouped/18-format loop or Owner acceptance")
            v3_close()
            receipt["ok"] = section["status"] == "PASS"
            raise _GroupedJourneyCompleteError()
        if args.installed_draft_conflict_loop:
            grouped = load("conflict_trusted_controls", REPO / "scripts/probes/aaos01_grouped_owner_loop.py")
            evidence = initialization.setdefault("ui_actions", [])
            def conflict_command(element_id, action, body):
                return trusted_grouped_element_command(request, session, element_id, action, body)
            controls = grouped.GroupedUI(js, wait, ui_element, conflict_command, evidence)
            def accept_conflict_alert():
                accept_native_alert(request, session, evidence)
            controls.accept_navigation_alert = accept_conflict_alert
            def conflict_navigate(page):
                controls.page(page, confirm_navigation=True)
            def conflict_restart():
                old_pid, old_session = owned_host.pid, session
                close_session()
                shutdown = receipt["host_shutdowns"][-1]
                launch()
                return {"normal_exit": shutdown["exited"], "exit_code": shutdown["exit_code"], "old_pid": old_pid, "new_pid": owned_host.pid, "old_session": old_session, "new_session": session, "old_portable_root": str(work / "data"), "new_portable_root": str(work / "data")}
            initialization["ui_result"] = conflict.run_ui(fixture, ui=controls, bridge=bridge, js=js, wait=wait, navigate=conflict_navigate, accept_navigation_alert=accept_conflict_alert, restart=conflict_restart, screenshot=screenshot, host_identity={"installed": True, "source": conflict_source(), "host": receipt["host"], "installer": receipt["installer"]}, verify_source=conflict_source)
            initialization["status"] = initialization["ui_result"]["status"]
            close_session()
            receipt["ok"] = initialization["status"] == "PASS"
            raise _GroupedJourneyCompleteError()
        if args.configuration_plan_loop:
            grouped = load("plan_trusted_controls", REPO / "scripts/probes/aaos01_grouped_owner_loop.py")
            plans = load("plan_native_journey", REPO / "scripts/probes/aaos01_configuration_plan_loop.py")
            actions = []
            def plan_command(element_id, action, body):
                return request("POST", f"/session/{session}/element/{element_id}/{action}", body)
            def plan_restart():
                close_session()
                launch()
            controls = grouped.GroupedUI(js, wait, ui_element, plan_command, actions)
            receipt["configuration_plan_loop"] = {"ui_actions":actions}
            plans.run(ui=controls, bridge=bridge, js=js, wait=wait, restart=plan_restart, screenshot=screenshot, report=receipt["configuration_plan_loop"])
            receipt["steps"].append("BE08 finite product configuration and read-only plan UI; no installation, model or Owner qualification")
            close_session()
            receipt["ok"] = receipt["configuration_plan_loop"]["status"] == "PASS"
            raise _GroupedJourneyCompleteError()
        if args.be10_handoff_reader_loop:
            grouped = load("handoff_trusted_controls", REPO / "scripts/probes/aaos01_grouped_owner_loop.py")
            handoff = load("handoff_native_journey", REPO / "scripts/probes/aaos01_handoff_native_loop.py")
            actions = []
            def handoff_command(element_id, action, body):
                if action == "pointer_click":
                    return request("POST", f"/session/{session}/actions", {"actions":[{
                        "type":"pointer", "id":"handoff-owned-pointer", "parameters":{"pointerType":"mouse"},
                        "actions":[{"type":"pointerMove", "origin":"viewport", "duration":0, **body},
                                   {"type":"pointerDown", "button":0}, {"type":"pointerUp", "button":0}]}]})
                if action == "wheel":
                    return request("POST", f"/session/{session}/actions", {"actions":[{
                        "type":"wheel", "id":"handoff-owned-scroll",
                        "actions":[{"type":"scroll", "origin":"viewport", "duration":100, **body}]}]})
                return request("POST", f"/session/{session}/element/{element_id}/{action}", body)
            def handoff_restart():
                close_session()
                launch()
            controls = grouped.GroupedUI(js, wait, ui_element, handoff_command, actions)
            receipt["be10_handoff_reader_loop"] = {"ui_actions": actions}
            handoff.run(ui=controls, bridge=bridge, js=js, wait=wait,
                        restart=handoff_restart, screenshot=screenshot,
                        report=receipt["be10_handoff_reader_loop"])
            receipt["steps"].append("BE10 native page-16 pinned reader; fresh synthetic UI note; Core read-only during handoff; no external receiver or OS URI")
            close_session()
            receipt["ok"] = receipt["be10_handoff_reader_loop"]["status"] == "PASS"
            raise _GroupedJourneyCompleteError()
        if args.character_memory_loop:
            grouped = load("memory_trusted_controls", REPO / "scripts/probes/aaos01_grouped_owner_loop.py")
            memory = load("memory_native_journey", REPO / "scripts/probes/aaos01_character_memory_loop.py")
            actions = []
            def memory_command(element_id, action, body):
                return request("POST", f"/session/{session}/element/{element_id}/{action}", body)
            def memory_restart():
                close_session()
                launch()
            def memory_download(directory):
                directory = Path(directory).resolve()
                directory.relative_to(work.resolve())
                directory.mkdir(parents=True, exist_ok=False)
                request("POST", f"/session/{session}/ms/cdp/execute", {"cmd":"Browser.setDownloadBehavior","params":{"behavior":"allow","downloadPath":str(directory)}})
            controls = grouped.GroupedUI(js, wait, ui_element, memory_command, actions)
            receipt["character_memory_loop"] = {"ui_actions":actions}
            memory.run(ui=controls, bridge=bridge, js=js, wait=wait, restart=memory_restart, download_control=memory_download, work=work, screenshot=screenshot, report=receipt["character_memory_loop"])
            receipt["steps"].append("BE06 explicit memory UI and current-store readback only; no model, Owner or installer qualification")
            close_session()
            receipt["ok"] = receipt["character_memory_loop"]["status"] == "PASS"
            raise _GroupedJourneyCompleteError()
        if material_mode:
            grouped = load("independent_material_trusted_controls", REPO / "scripts/probes/aaos01_grouped_owner_loop.py")
            def material_command(element_id, action, body):
                return independent_element_command(request, session, element_id, action, body)
            def material_restart():
                close_session()
                launch()
            def material_accept_navigation_alert():
                try:
                    text = request("GET", f"/session/{session}/alert/text")
                except WebDriverProtocolError as error:
                    if error.value.get("error") != "no such alert":
                        raise
                    receipt["steps"].append("Owned material navigation required no native confirmation")
                    return
                assert text == "草稿尚未保存，请先保留文字。仍要离开吗？", "Unexpected material navigation confirmation"
                request("POST", f"/session/{session}/alert/accept", {})
                receipt["steps"].append("Trusted confirmation to leave only an owned synthetic material draft")
            receipt["ok"] = run_material_independent_branch(
                mode=material_mode, selected_model=args.material_companion_model, grouped=grouped,
                js=js, wait=wait, element=ui_element, command=material_command, bridge=bridge,
                restart=material_restart, screenshot=screenshot,
                accept_navigation_alert=material_accept_navigation_alert, receipt=receipt)
            receipt["steps"].append("Independent material/companion " + material_mode + "; no full grouped AI chain or Owner qualification")
            close_session()
            raise _GroupedJourneyCompleteError()
        if args.grouped_common_owner_loop:
            grouped = load("grouped_native_owner_journey", REPO / "scripts/probes/aaos01_grouped_owner_loop.py")
            def grouped_element_command(element_id, action, body):
                return trusted_grouped_element_command(request, session, element_id, action, body)
            def grouped_restart():
                close_session()
                launch()
            def grouped_download_control(directory):
                directory = Path(directory).resolve()
                directory.relative_to(work.resolve())
                directory.mkdir(parents=True, exist_ok=False)
                request("POST", f"/session/{session}/ms/cdp/execute", {
                    "cmd": "Browser.setDownloadBehavior",
                    "params": {"behavior": "allow", "downloadPath": str(directory)},
                })
            def grouped_accept_navigation_alert():
                try:
                    text=request("GET",f"/session/{session}/alert/text")
                except WebDriverProtocolError as error:
                    if error.value.get('error')!='no such alert':
                        raise
                    receipt['steps'].append('Native navigation completed without a confirmation; no acceptance claim')
                    return
                assert text=="草稿尚未保存，请先保留文字。仍要离开吗？", 'Unexpected navigation confirmation'
                request("POST",f"/session/{session}/alert/accept",{})
                receipt['steps'].append('Trusted native confirmation to leave a Core-retained review journal')
            receipt["grouped_common_owner_loop"] = {}
            grouped.run_grouped_loop(
                bridge=bridge, js=js, wait=wait, element=ui_element,
                command=grouped_element_command, work=work, screenshot=screenshot,
                restart=grouped_restart, run_ai=args.grouped_run_ai,
                authored_intervention=args.grouped_authored_intervention,
                report=receipt["grouped_common_owner_loop"],
                require_actual_ai_loop=args.require_actual_ai_loop,
                pointer_navigation=args.grouped_pointer_navigation,
                review_ack_loss=args.grouped_review_ack_loss,
                multi_review_ack_loss=args.grouped_multi_review_ack_loss,
                machine_ack_loss=args.grouped_machine_ack_loss,
                machine_cancel=args.grouped_machine_cancel,
                closure_features=args.closure_features,
                download_control=grouped_download_control if args.closure_downloads else None,
                selected_model=args.grouped_model,
                selected_max_tokens=args.grouped_max_tokens,
                save_deep_binding=args.grouped_save_deep_binding,
                saved_binding_lane=args.grouped_save_binding_lane or "deep",
                material_companion_loop=args.grouped_material_companion_loop,
                material_companion_cancel=args.grouped_material_companion_cancel,
                accept_navigation_alert=grouped_accept_navigation_alert,
            )
            receipt["steps"].append("Current grouped UI authored same-object engineering journey; see explicit partial/NOT_EXECUTED stages")
            close_session()
            receipt["ok"] = receipt["grouped_common_owner_loop"]["engineering_status"] == "PASS"
            raise _GroupedJourneyCompleteError
        # Object navigation uses the formal owner, including P20 for versions.
        # Empty object groups must be reachable without writing a placeholder.
        empty_sources = bridge("sources_list")
        empty_documents = bridge("documents_list")
        for label, region, section, owner in [
            ("来源锚点", "来源锚点", "anchors", "02"), ("文档版本", "文档版本导航", "versions", "20"),
            ("已保存文档", "已保存文档", "documents", "02"), ("来源原件", "全部原件", "sources", "02"),
        ]:
            object_scope = library_object_navigation_scope(js, wait, ui_click, click_xpath=ui_click_xpath)
            ui_click(label, object_scope)
            wait(f"const el=document.activeElement;return el?.getAttribute('aria-label')==={json.dumps(region)}"
                 f"&&el.dataset.section==={json.dumps(section)}&&el.getClientRects().length>0"
                 f"&&el.closest('.space-view[data-sideglass-active-view=true]')?.dataset.spacePage==={json.dumps(owner)}")
        assert bridge("sources_list") == empty_sources
        assert bridge("documents_list") == empty_documents
        receipt["library_object_navigation"] = {"sections": 4, "actual_focus_verified": True, "sources_unchanged": True, "documents_unchanged": True}
        content = "中文 WebDriver 原文证据 Golden native window 42.\n".encode()
        imported = bridge(
            "source_import",
            {
                "body": {
                    "name": "WebDriver证据.txt",
                    "content_base64": base64.b64encode(content).decode(),
                }
            },
        )
        assert imported["sha256"] == hashlib.sha256(content).hexdigest()
        original = bridge("source_original", {"source_id": imported["source_id"]})
        concurrent = request(
            "POST",
            f"/session/{session}/execute/async",
            {
                "script": "const cb=arguments[arguments.length-1],id=arguments[0];Promise.all(Array.from({length:8},()=>Promise.all(['source_original','anchors_list'].map(operation=>window.__TAURI__.core.invoke('core_command',{request:{operation,payload:{source_id:id}}}))))).then(value=>cb({ok:true,value}),error=>cb({ok:false,error:String(error)}));",
                "args": [imported["source_id"]],
            },
        )
        receipt["concurrent_source_reads"] = concurrent
        assert concurrent["ok"], concurrent
        assert len(concurrent["value"]) == 8
        for source_reply, anchor_reply in concurrent["value"]:
            assert source_reply["status"] == anchor_reply["status"] == 200
            assert source_reply["body"]["sha256"] == imported["sha256"]
            assert base64.b64decode(source_reply["body"]["content_base64"]) == content
            assert anchor_reply["body"]["anchors"] == []
        receipt["read_diagnostics"] = {
            "import": imported,
            "original": original,
            "sources": bridge("sources_list"),
            "anchors": bridge("anchors_list", {"source_id": imported["source_id"]}),
            "crypto_available": js(
                "return {secure:isSecureContext,subtle:!!globalThis.crypto?.subtle}"
            ),
        }
        assert base64.b64decode(original["content_base64"]) == content
        navigate_compatibility_space(js, wait, "workspace")
        time.sleep(0.2)
        navigate_compatibility_space(js, wait, "library")
        # The dock may retain other views. Match the active product page and its
        # actual controls; use WebDriver for every disclosure, edit and click.
        library_css = '[data-space-page="02"][data-sideglass-active-view="true"] [data-stitch-library="library"]'
        reader_css = '[data-space-page="03"][data-sideglass-active-view="true"] [data-stitch-library="reader"]'
        library_path = "//*[@data-space-page='02' and @data-sideglass-active-view='true']//*[@data-stitch-library='library']"
        reader_path = "//*[@data-space-page='03' and @data-sideglass-active-view='true']//*[@data-stitch-library='reader']"

        def wait_active_control(selector, expected=None):
            wait("const [selector,expected]=" + json.dumps([selector, expected]) + r""";
const matches=[...document.querySelectorAll(selector)].filter(n=>expected===null||n.textContent===expected);
const n=matches[0];
return matches.length===1 && n.getClientRects().length>0 && !n.disabled &&
 !n.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"],details:not([open])') &&
 getComputedStyle(n).visibility==='visible';""")

        source_label = "打开原件 WebDriver证据.txt · " + imported["sha256"][:12]
        ui_click("来源原件", library_object_navigation_scope(js, wait, ui_click, click_xpath=ui_click_xpath))
        sources = 'section[data-section="sources"][aria-label="全部原件"]'
        wait_active_control(f'{library_css} {sources} button[data-open-row][aria-label="{source_label}"]', "打开原件")
        ui_click_xpath(library_path + "//section[@data-section='sources' and @aria-label='全部原件']"
                       + f"//button[@data-open-row and @aria-label={xpath_literal(source_label)} and normalize-space(.)='打开原件']")
        original_body = reader_css + ' pre[aria-label="并排原件正文"]'
        wait_active_control(original_body, content.decode("utf-8"))
        assert js("return document.querySelector(arguments[0]).textContent", [original_body]) == content.decode("utf-8")
        created = bridge(
            "document_create",
            {
                "body": {
                    "source_id": imported["source_id"],
                    "source_revision": imported["sha256"],
                    "title": "WebDriver中文持久化",
                    "editor_json": {"type": "doc", "content": []},
                }
            },
        )
        editor = {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [
                        {"type": "text", "text": "中文 WebDriver 保存与重启读回 Golden 42"}
                    ],
                }
            ],
        }
        saved = bridge(
            "document_draft",
            {
                "document_id": created["document_id"],
                "body": {"expected_version": created["version"], "editor_json": editor},
            },
        )
        assert saved["text_projection"] == "中文 WebDriver 保存与重启读回 Golden 42", saved
        # Canonical writer assigns stable block IDs; compare its persisted form.
        editor = saved["editor_json"]
        receipt["document"] = saved
        screenshot("saved.png")
        close_session()
        launch()
        reread = bridge("document_get", {"document_id": saved["document_id"]})
        assert reread["editor_json"] == editor and reread["version"] == saved["version"]
        original_again = bridge("source_original", {"source_id": imported["source_id"]})
        assert original_again == original
        backup = bridge("workspace_backup", {"body": {}})
        assert backup["bytes"] > 0 and imported["sha256"] in backup["source_sha_list"]
        backups = bridge("workspace_backups")
        assert any(item["backup_id"] == backup["backup_id"] for item in backups["backups"])
        receipt["backup"] = backup
        changed = bridge(
            "document_draft",
            {
                "document_id": saved["document_id"],
                "body": {
                    "expected_version": saved["version"],
                    "editor_json": {
                        "type": "doc",
                        "content": [
                            {
                                "type": "paragraph",
                                "content": [
                                    {"type": "text", "text": "after backup temporary revision"}
                                ],
                            }
                        ],
                    },
                },
            },
        )
        assert changed["version"] > saved["version"]
        recovery = native_command("recovery_status")
        receipt["recovery_before_restore"] = recovery
        restored = native_command("restore_backup", {"name": backup["filename"]})
        receipt["restore_command_receipt"] = restored
        assert restored["status"] == "restored"
        ready = native_command("retry_backend")
        receipt["retry_command_receipt"] = ready
        assert ready == {"ready": True}, ready
        identity_after_retry = bridge("system_version")
        receipt["system_version_after_retry"] = identity_after_retry
        assert identity_after_retry.get("runtime") == "archeaxis-api", identity_after_retry
        after_restore = bridge("document_get", {"document_id": saved["document_id"]})
        assert (
            after_restore["version"] == saved["version"] and after_restore["editor_json"] == editor
        )
        assert bridge("source_original", {"source_id": imported["source_id"]}) == original
        receipt["native_restore"] = {
            "receipt": restored,
            "changed_version": changed["version"],
            "restored_version": after_restore["version"],
            "cas_equal": True,
            "scope": "Only this fresh product data root; not independent restore",
        }
        screenshot("restart.png")
        receipt["steps"] = [
            "Real Tauri WebDriver session/window",
            "UI same-space source/document/anchor/version navigation focuses actual regions without creating objects",
            "Finite system_version bridge",
            "Import/read original bytes and rendered Chinese reader",
            "Finite bridge document save",
            "Session close/relaunch persisted document",
            "Product consistent backup and list readback",
            "Native backup restore/retry and actual version rollback with original CAS readback",
        ]
        # New product-principles journey: every mutation below uses rendered UI.
        # Finite bridge reads verify canonical persistence; they do not perform writes.
        # The preceding recovery mutation deliberately used the native command;
        # reopen its window to obtain a fresh UI readiness handshake as well.
        close_session()
        launch()
        receipt["explicit_working_state_recovery"] = confirm_restored_working_state(bridge, ui_click, wait, js)
        navigate_compatibility_space(js, wait, "library")
        tools_css = library_css + ' [role="group"][aria-label="资料库操作"]'
        tools_path = library_path + "//*[@role='group' and @aria-label='资料库操作']"
        draft_css = reader_css + ' section[aria-label="文档草稿编辑器"]'
        editor_selector = draft_css + ' .tiptap[role="textbox"][aria-label="文档草稿"][contenteditable="true"]'
        title_selector = reader_css + ' article[aria-label="文档正文与编辑"] .tide-reader-title > h2'
        save_path = reader_path + "//section[@aria-label='文档草稿编辑器']//nav[@aria-label='草稿工具栏']"

        def wait_note(text):
            wait_active_control(title_selector, "原创笔记")
            wait_active_control(editor_selector, text)
            wait_active_control(draft_css + ' nav[aria-label="草稿工具栏"] button[data-guide="document-save"]', "保存草稿")
            assert js("return document.querySelector(arguments[0]).textContent", [editor_selector]) == text

        wait_active_control(tools_css + " button", "新建笔记")
        before_ids = {item["document_id"] for item in bridge("documents_list")["documents"]}
        ui_click("新建笔记", tools_path)
        wait_note("")
        ordinary_text = "原创未核验内容 Golden ordinary note 731"
        ui_type(editor_selector, ordinary_text)
        wait_note(ordinary_text)
        ui_click("保存草稿", save_path)
        deadline = time.monotonic() + 30
        ordinary = None
        while time.monotonic() < deadline:
            new_documents = [item for item in bridge("documents_list")["documents"] if item["document_id"] not in before_ids]
            if len(new_documents) == 1:
                ordinary = bridge("document_get", {"document_id": new_documents[0]["document_id"]})
                if ordinary["text_projection"] == ordinary_text:
                    break
            time.sleep(0.15)
        assert ordinary and ordinary["text_projection"] == ordinary_text
        # Let the editor's existing 900 ms autosave settle before fixing the
        # version used for restart equality and the later check records.
        time.sleep(1.2)
        ordinary = bridge("document_get", {"document_id": ordinary["document_id"]})
        assert ordinary["text_projection"] == ordinary_text
        assert ordinary["title"] == "原创笔记"
        assert ordinary["source_id"] is None and ordinary["source_revision"] is None
        assert not js("return [...document.querySelectorAll('button')].some(b=>b.textContent==='引用当前页')")
        receipt["ordinary_document_saved"] = ordinary
        receipt["steps"].append("UI original note without source/review/model prerequisites saved by canonical writer")
        close_session()
        launch()
        navigate_compatibility_space(js, wait, "library")
        ui_click("已保存文档", library_object_navigation_scope(js, wait, ui_click, click_xpath=ui_click_xpath))
        saved_list = library_css + ' nav[data-section="documents"][aria-label="已保存文档"]'
        open_note = saved_list + ' button[data-open-row][data-context-command="read"][aria-label="打开文档 原创笔记"]'
        wait_active_control(open_note, "打开文档")
        assert js("""const card=document.querySelector(arguments[0]).closest('article[data-context-surface="document-card"]');
return card?.querySelector('h4')?.textContent==='原创笔记' &&
 card.querySelector('.stitch-document-kind')?.textContent==='文档' &&
 card.querySelector('.stitch-document-version')?.textContent==='v'+arguments[1];""", [open_note, ordinary["version"]])
        ui_click_xpath(library_path + "//nav[@data-section='documents' and @aria-label='已保存文档']"
                       + "//button[@data-open-row and @data-context-command='read' and @aria-label='打开文档 原创笔记' and normalize-space(.)='打开文档']")
        wait_note(ordinary_text)
        persisted = bridge("document_get", {"document_id": ordinary["document_id"]})
        assert persisted == ordinary
        # Actual WebDriver trusted keyboard input; no synthetic dispatchEvent.
        editor = ui_element("css selector", editor_selector)
        request("POST", f"/session/{session}/element/{editor}/click", {})
        wait("return document.activeElement?.matches(" + json.dumps(editor_selector) + ")")
        wait(activity_center_state(False))
        js("""window.__shortcutProof={calls:[],events:[]};
          window.__shortcutOriginalInvoke=window.__TAURI_INTERNALS__.invoke;
          window.__TAURI_INTERNALS__.invoke=function(command,args,...rest){
            window.__shortcutProof.calls.push({command,operation:args?.request?.operation??null});
            return window.__shortcutOriginalInvoke.call(this,command,args,...rest);
          };
          window.__shortcutKeyObserver=e=>{if(e.key.toLowerCase()==='j')window.__shortcutProof.events.push({trusted:e.isTrusted,ctrl:e.ctrlKey,alt:e.altKey});};
          window.addEventListener('keydown',window.__shortcutKeyObserver);""")
        try:
            for expected in (True, False):
                request("POST", f"/session/{session}/actions", {"actions": [{"type": "key", "id": "dock-shortcut", "actions": [
                    {"type": "keyDown", "value": "\ue009"}, {"type": "keyDown", "value": "\ue00a"},
                    {"type": "keyDown", "value": "j"}, {"type": "keyUp", "value": "j"},
                    {"type": "keyUp", "value": "\ue00a"}, {"type": "keyUp", "value": "\ue009"}]}]})
                wait(activity_center_state(expected))
                active = request("GET", f"/session/{session}/element/active")
                assert active["element-6066-11e4-a52e-4f735466cecf"] == editor, "Shortcut changed the focused editor"
                assert js("return document.activeElement?.matches(arguments[0])", [editor_selector]) is True
                assert js("return document.querySelector(arguments[0]).textContent", [editor_selector]) == ordinary_text
            shortcut = js("return window.__shortcutProof")
            assert len(shortcut["events"]) == 2 and all(event == {"trusted": True, "ctrl": True, "alt": True} for event in shortcut["events"])
            allowed_reads = {"sources_list", "source_jobs", "documents_list", "document_get", "system_version"}
            assert all((call["command"] == "core_command" and call["operation"] in allowed_reads) or (call["command"] == "recovery_status" and call["operation"] is None) for call in shortcut["calls"]), "Shortcut issued a mutation or unexpected native command"
        finally:
            js("window.__TAURI_INTERNALS__.invoke=window.__shortcutOriginalInvoke;window.removeEventListener('keydown',window.__shortcutKeyObserver);delete window.__shortcutOriginalInvoke;delete window.__shortcutKeyObserver;delete window.__shortcutProof;")
            request("DELETE", f"/session/{session}/actions")
        assert bridge("document_get", {"document_id": ordinary["document_id"]}) == persisted
        receipt["native_activity_shortcut"] = {"owner": "embedded_workspace_status_center", "trusted_key_events": 2, "expanded_then_collapsed": True, "editor_focus_preserved": True, "text_unchanged": True, "no_api_write": True, "persisted_version_unchanged": True}
        receipt["steps"].append("Trusted native Ctrl+Alt+J expands/collapses the status center with embedded activity without losing editor focus or issuing API writes")
        receipt["steps"].append("UI original note close/relaunch readback equals persisted version")
        navigate_compatibility_space(js, wait, "vault")
        wait_active_control(tools_css + " button", "浏览知识账本")
        ui_click("浏览知识账本", tools_path)
        wait_active_control(tools_css + ' button[aria-expanded="true"]', "关闭知识账本")
        ledger_css = library_css + ' section[aria-label="知识账本"]:not([hidden])'
        ledger_path = library_path + "//section[@aria-label='知识账本' and not(@hidden)]"
        search_form = ledger_css + ' form[data-section="search"]'
        search_selector = search_form + " label input"
        wait_active_control(search_selector)
        assert js("return document.querySelector(arguments[0]).closest('label').textContent.trim()", [search_selector]) == "搜索内容"
        search_input = ui_element("css selector", search_selector)
        request("POST", f"/session/{session}/element/{search_input}/value", {"text": "ordinary note 731"})
        assert js("return document.querySelector(arguments[0]).value", [search_selector]) == "ordinary note 731"
        ui_click("搜索", ledger_path + "//form[@data-section='search']")
        result_title = f"原创笔记 · 版本 {ordinary['version']}"
        wait_active_control(ledger_css + ' ul[aria-label="普通文档列表"] button', result_title)
        ui_click(result_title, ledger_path + "//ul[@aria-label='普通文档列表']")
        wait_note(ordinary_text)

        auxiliary = reader_css + ' [role="group"][aria-label="阅读辅助视图"]'
        wait_active_control(auxiliary + " button[aria-controls]", "属性与引用")
        if not js("""return [...document.querySelectorAll(arguments[0])].some(
            n=>n.textContent==='属性与引用' && n.getAttribute('aria-expanded')==='true')""", [auxiliary + " button"]):
            ui_click("属性与引用", reader_path + "//*[@role='group' and @aria-label='阅读辅助视图']")
        wait_active_control(auxiliary + ' button[aria-expanded="true"]', "属性与引用")
        inspector = reader_css + ' aside[aria-label="内容详情"]:not([hidden]) [aria-label="内容详情滚动区域"]:not([hidden])'
        inspector_path = (reader_path + "//aside[@aria-label='内容详情' and not(@hidden)]"
                          + "//*[@aria-label='内容详情滚动区域' and not(@hidden)]")
        wait_active_control(inspector)
        check_css = inspector + ' details > section[aria-label="内容核验"]'
        check_path = inspector_path + "//details[@open]/section[@aria-label='内容核验']"
        if not js("return document.querySelector(arguments[0])?.parentElement.open", [check_css]):
            ui_click_xpath(inspector_path + "//details[not(@open)]/summary[normalize-space(.)='依据与修订记录']")
        wait_active_control(check_css)
        assert js("return document.querySelector(arguments[0]).textContent", [editor_selector]) == ordinary_text
        assert not js("return [...document.querySelectorAll('button')].some(b=>b.textContent==='接受当前候选')")
        receipt["steps"].append("UI search finds ordinary unverified document and opens existing editor without knowledge acceptance")
        for label, cloud_button, manual_summary in (
            ("识别忠实度", "申请识别云端核验", "手动记录识别核验"),
            ("专业依据", "申请专业云端核验", "手动记录专业核验"),
        ):
            scope = check_path + f"//section[@aria-label='{label}']"
            dimension_css = check_css + f' section[aria-label="{label}"]'
            summary = ui_element("xpath", f"{scope}//summary[normalize-space(.)='{manual_summary}']")
            request("POST", f"/session/{session}/element/{summary}/click", {})
            wait_active_control(dimension_css + " button", "明确提交手动核验记录")
            ui_click("明确提交手动核验记录", scope)
            wait("return document.querySelector(" + json.dumps(dimension_css) + ").textContent.includes('不确定 · 手动记录')")
            if label == "专业依据":
                query_details = ui_element("xpath", check_path + "//summary[normalize-space(.)='补充核验位置与依据']")
                request("POST", f"/session/{session}/element/{query_details}/click", {})
                query_input = check_css + ' details[open] label input[maxlength="1000"]'
                wait_active_control(query_input)
                ui_type(query_input, "synthetic public document governance evidence")
            wait_active_control(dimension_css + " button", cloud_button)
            ui_click(cloud_button, scope)
            wait("return document.querySelector(" + json.dumps(dimension_css) + ").textContent.includes('等待核验 · 云端尚未执行')")
        checks = bridge("document_checks", {"document_id": ordinary["document_id"], "version": ordinary["version"]})
        for dimension in ("recognition_fidelity", "professional_basis"):
            entries = [item for item in checks["checks"] if item["dimension"] == dimension]
            assert any(item["provider_mode"] == "manual" and item["status"] == "uncertain" for item in entries)
            cloud = [item for item in entries if item["provider_mode"] == "cloud"]
            assert cloud and all(item["status"] == "pending" and not item["execution_verified"] and item["execution_state"] == "not_executed" for item in cloud)
        receipt["ordinary_document_checks"] = checks
        receipt["steps"].append("UI separately records both manual uncertain checks and cloud pending requests; cloud remains not executed")
        for label in ("识别忠实度", "专业依据"):
            scope = check_path + f"//section[@aria-label='{label}']"
            wait_active_control(check_css + f' section[aria-label="{label}"] button', "明确执行核验")
            ui_click("明确执行核验", scope)
            wait(unconfigured_check_report(label))
            attempted = bridge("document_checks", {"document_id": ordinary["document_id"], "version": ordinary["version"]})
            assert attempted == checks, "Unconfigured preview created an attempt or changed saved annotations"
            assert not js("return !!document.querySelector('[aria-label=\"本次外发确认\"]')"), "Unconfigured preview fabricated a destination plan"
            assert bridge("document_get", {"document_id": ordinary["document_id"]}) == ordinary
        receipt["ordinary_document_unconfigured_previews"] = {"checks_unchanged": True, "attempts_created": 0}
        receipt["steps"].append("UI unconfigured previews fail without attempts, fabricated plans, cloud success or human approval; saved annotations remain intact")
        ui_type(check_css + ' > label textarea', "工程样板修订理由，不构成知识认可")
        revision_button = ui_element("xpath", f"({check_path}//button[normalize-space(.)='用于下一次修订'])[1]")
        request("POST", f"/session/{session}/element/{revision_button}/click", {})
        wait_active_control(check_css + ' > [role="status"]', "修订理由已选定，将随下一次正文保存记录。")
        wait_note(ordinary_text)
        ui_click("保存草稿", save_path)
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            revised = bridge("document_get", {"document_id": ordinary["document_id"]})
            if revised["version"] > ordinary["version"] and revised.get("revision_basis"):
                break
            time.sleep(0.15)
        assert revised["text_projection"] == ordinary_text
        assert revised["revision_basis"]["rationale"] == "工程样板修订理由，不构成知识认可"
        assert revised["revision_basis"]["reference_version"] == ordinary["version"]
        receipt["ordinary_document_revision"] = revised
        receipt["steps"].append("UI explicitly selected revision basis persists with next ordinary document save")
        screenshot("ordinary-checks.png")
        format_proofs=receipt["format_proofs"]=[]
        if args.ui_import_manifest is not None:
            ui_click("资料库")
            receipt["ui_original_import_proofs"] = ui_original_import_loop(bridge, ui_type, wait, args.ui_import_manifest, REPO)
            receipt["steps"].append("18 synthetic originals imported through actual file input; byte identities preserved, no conversion or admission claim")
            if args.ui_format_conversion:
                ui_format_conversion_loop(bridge, ui_click, wait, js, receipt["ui_original_import_proofs"], citations=args.ui_format_citations)
                if args.ui_format_reparse:
                    second = [{key: proof[key] for key in ("format", "source_id", "name", "sha256", "bytes")} for proof in receipt["ui_original_import_proofs"]]
                    receipt["ui_reparse_proofs"] = second
                    ui_format_conversion_loop(bridge, ui_click, wait, js, second, citations=args.ui_format_citations)
                    verify_ui_reparse(bridge, receipt["ui_original_import_proofs"], second)
                    for proof in receipt["ui_original_import_proofs"]:
                        if "ui_ocr_page_relation" in proof:
                            proof["ui_page_relation_superseded"] = True
                    receipt["steps"].append("Independent second actual UI conversion preserves all first job output hashes; no deterministic recognition claim")
        if args.ui_original_text_citations:
            ui_original_text_citations(bridge, ui_click, ui_type, wait, receipt["ui_original_import_proofs"], js, ui_select_emoji)
        installed_format_import_loop(bridge,REPO,format_proofs)
        epub_proof = next(proof for proof in format_proofs if "epub_position" in proof)
        installed_epub_reader(bridge, js, wait, ui_click, epub_proof, cite=True,
                              click_xpath=ui_click_xpath, ui_type=ui_type)
        receipt["steps"].append("Actual EPUB Reader chapter/paragraph, UI citation, source revision and persisted result-bound locator; no visual pagination claim")
        receipt["steps"].append("Known XLSX/PPTX/CSV/TAR through finite installed/candidate host bridge with actual worker, locators, loss and automatic TAR member")
        matrix_proofs = receipt["matrix_proofs"] = []
        installed_remaining_matrix(bridge, bridge_status, REPO, matrix_proofs)
        receipt["steps"].append("Remaining canonical A/B format rows and four malformed inputs use real host jobs; media probe only, missing engines fail")
        if args.synthetic_course_loop:
            receipt["synthetic_course_loop"] = synthetic_course_loop(bridge, bridge_status, js, wait, ui_click, ui_type, screenshot)
            receipt["steps"].append("SYNTHETIC authored knowledge review fixture; REAL native course/lesson/long-key learning; no human signoff")
        if args.synthetic_template_pagination:
            receipt["synthetic_template_pagination"] = synthetic_template_pagination(bridge, js, wait, ui_click, screenshot, click_xpath=ui_click_xpath)
            receipt["steps"].append("501 SYNTHETIC authored templates use real Core pagination, concurrent insertion boundary and native cross-page backlinks")
        close_session()
        launch()
        if args.synthetic_course_loop:
            proof = receipt["synthetic_course_loop"]
            course = bridge("course_get", {"course_id": proof["course_id"]})
            state = bridge("learning_state", {"item_key": proof["item_key"]})
            assert course["stale"] is False and course["status"] == "candidate" and course["human_review_required"] is True
            assert state["learner"]["assessment"]["assessment_id"] == proof["assessment"]["assessment_id"]
            proof["native_restart_readback"] = "PASS"
        if args.synthetic_template_pagination:
            proof = receipt["synthetic_template_pagination"]
            assert bridge("document_version", {"document_id":proof["linker"]["document_id"],"version":2}) == proof["linker"]
            assert bridge("documents_list")["snapshot_count"] == proof["refresh_count"]
            ui_click("资料库")
            ui_click_xpath("//details[@class='template-launcher' and not(@open)]/summary")
            wait("return document.querySelector('[aria-label=\"已保存模板\"]')?.querySelectorAll('button').length===501", seconds=60)
            ui_click(proof["target"]["title"] + " · v1", "//nav[@aria-label='已保存模板']")
            wait("return document.querySelector('[aria-label=\"反向引用\"]')?.textContent.includes(" + json.dumps(proof["linker"]["title"]) + ")")
            proof["native_restart_readback"] = "PASS"
        installed_format_readback(bridge,format_proofs)
        ui_original_import_readback(bridge, receipt.get("ui_original_import_proofs", []))
        ui_original_import_readback(bridge, receipt.get("ui_reparse_proofs", []))
        if receipt.get("ui_reparse_proofs"):
            verify_ui_reparse(bridge, receipt["ui_original_import_proofs"], receipt["ui_reparse_proofs"])
        installed_remaining_readback(bridge, bridge_status, matrix_proofs)
        receipt["steps"].append("Full host restart reads every host matrix source/output/quality/origin and negative error state from Core")
        installed_epub_reader(bridge, js, wait, ui_click, epub_proof, cite=False,
                              click_xpath=ui_click_xpath, ui_type=ui_type)
        receipt["steps"].append("Full host restart restores actual EPUB Reader and persisted reference navigation to known paragraph")
        receipt["steps"].append("Full host close/relaunch preserves known format originals, worker outputs, locators and loss byte hashes")
        close_session()
        receipt["ok"] = True
    except _GroupedJourneyCompleteError:
        pass  # Both branches retain the same mandatory cleanup/final source binding.
    except BaseException as error:
        receipt["ok"] = False
        receipt["error"] = f"{type(error).__name__}: {error}"
        receipt["traceback"] = traceback.format_exc()
        if process and process.poll() is None:
            # Metadata only; no command lines, credentials or shared processes.
            try:
                receipt["owned_failure_processes"] = owned_process_rows(native_process_rows(), process.pid)
            except (OSError, RuntimeError) as diagnostic_error:
                receipt["owned_failure_processes"] = "diagnostic collection failed"
                receipt["diagnostic_error"] = type(diagnostic_error).__name__
        if session:
            if args.installed_openmaic_ui_receipt and "installed_openmaic_ui" in receipt:
                section = receipt["installed_openmaic_ui"]
                section["status"] = "FAIL"
                try:
                    section["failure_ui_operation_receipts"] = js("return window.__v3NativeObserver??[]")
                except Exception as capture_error:
                    section["observation_error"] = type(capture_error).__name__
            try:
                if args.v3_consumer_loop:
                    receipt.setdefault("v3_consumers", {})["failure_ui_operation_receipts"] = js("return window.__v3NativeObserver??[]")
                screenshot("failure.png")
            except BaseException as capture_error:
                receipt["screenshot_error"] = str(capture_error)
    finally:
        if v3_model is not None:
            try:
                v3_model.close()
                receipt["v3_model_cleanup"] = {"stopped": True, "calls": v3_model.calls}
            except BaseException as error:
                receipt["ok"] = False
                receipt["v3_model_cleanup"] = {"stopped": False, "error": type(error).__name__}
        if owned_host is not None:
            try:
                close_session()
            except BaseException as error:
                receipt["ok"] = False
                receipt["owned_host_cleanup_error"] = type(error).__name__
                try:
                    cleanup = load("attach_cleanup", REPO / "scripts/runtime/dev.py")
                    cleanup.stop_owned_process(owned_host)
                    owned_host.wait(timeout=15)
                except BaseException as cleanup_error:
                    receipt["owned_host_forced_cleanup_error"] = type(cleanup_error).__name__
                    receipt["owned_host_forced_cleanup_traceback"] = traceback.format_exc()
        if session:
            try:
                request("DELETE", f"/session/{session}")
            except BaseException:
                receipt["ok"] = False
        if process and process.poll() is None:
            launcher = load("webdriver_dev", REPO / "scripts/runtime/dev.py")
            try:
                launcher.stop_owned_process(process)
                process.wait(timeout=15)
                receipt["owned_process_cleanup"] = True
            except (OSError, RuntimeError, subprocess.TimeoutExpired) as cleanup_error:
                receipt["owned_process_cleanup"] = False
                receipt["cleanup_error"] = type(cleanup_error).__name__
                receipt["ok"] = False
        try:
            receipt["owned_identity_collection_verified"] = owned_tree_collection_verified
            if receipt.get("owned_host_pids") and not owned_tree_collection_verified:
                raise RuntimeError("Owned attach process tree was never identity-verified")
            receipt["owned_cleanup_readback_stage"] = "process_identity_drain"
            drain = wait_owned_descendant_drain(owned_host_records)
            receipt["owned_descendant_drain"] = drain
            remaining = [row["pid"] for row in drain["remaining"]]
            receipt["remaining_same_creation_owned_hosts"] = sorted(set(remaining))
            if remaining:
                raise RuntimeError("Owned host descendants remained after cleanup")
            receipt["owned_cleanup_readback_stage"] = "port_listeners"
            listeners = tcp_listener_rows(ports=attach_ports + [port, native])
            receipt["remaining_owned_port_listeners"] = listeners
            if listeners:
                raise RuntimeError("Owned attach/driver ports remained listening after cleanup")
            receipt["owned_ports_released"] = True
        except (OSError, RuntimeError, subprocess.SubprocessError, ValueError) as error:
            receipt["owned_cleanup_readback_error"] = type(error).__name__
            receipt["ok"] = False
        driver_transport.close()
        log.close()
        receipt["driver_log"] = identity(work / "driver.log")
        if native_log.is_file():
            receipt["native_driver_log"] = identity(native_log)
        _, after = run_owner.worktree_identity(REPO)
        receipt["source_commit"] = env["ARCHEAXIS_SOURCE_COMMIT"]
        receipt["source_commit_after"] = run_owner.git(REPO, "rev-parse", "HEAD")
        receipt["source_consistent"] = (after == receipt["source_patch_sha256"]
                                        and receipt["source_commit"] == receipt["source_commit_after"])
        if not receipt["source_consistent"]:
            receipt["ok"] = False
        path = work / "receipt.json"
        path.write_text(json.dumps(receipt, ensure_ascii=False, indent=2), encoding="utf-8")
        # Only the module that reserved this run owns its pending lease.
        # A second import leaves the original atexit handler to cancel it.
        run_owner.settle_run(paths, exit_code=0 if receipt["ok"] else 1,
                             source_consistent=receipt["source_consistent"],
                             record={"receipt": str(path), "evidence_level": receipt["evidence_level"]})
        print(
            json.dumps(
                {"ok": receipt["ok"], "receipt": str(path), "error": receipt.get("error"),
                 "cleanup_error": receipt.get("owned_cleanup_readback_error"),
                 "cleanup_stage": receipt.get("owned_cleanup_readback_stage"),
                 "remaining_owned": receipt.get("remaining_same_creation_owned_hosts")},
                ensure_ascii=False,
            )
        )
    return 0 if receipt["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
