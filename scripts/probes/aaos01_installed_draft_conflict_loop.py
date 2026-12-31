"""Independent installed document-conflict journey adapter.

The shared native harness must call initialize_fixture using its owned Core HTTP
human session BEFORE host launch, stop that Core normally, then run_ui using
trusted WebDriver controls. This file does not launch/install a host, write SQL,
mutate a native bridge, claim physical IME, or qualify the Owner nine-step loop.
"""
from __future__ import annotations

import copy
import importlib.util
import json
import re
import time
from pathlib import Path

ROUTE = "/api/v1/workspace/ui-state"
READS = frozenset({"ui_state_read", "document_get", "document_version", "workspace_backups"})
EDITOR = '[aria-label="文档草稿编辑器"] [role="textbox"][aria-label="文档草稿"]'
READER_DRAFT_OBSERVATION = r"""
const visible=n=>!!n&&n.getClientRects().length>0&&!n.closest('[hidden],[aria-hidden="true"],[inert]')&&
 Array.from((function*(x){for(;x;x=x.parentElement)yield x;})(n)).every(x=>{
 const s=getComputedStyle(x);return s.display!=='none'&&s.visibility!=='hidden'&&s.visibility!=='collapse';});
const pages=[...document.querySelectorAll('[data-current-page-id]')].filter(visible);
const readers=[...document.querySelectorAll('section[aria-label="阅读与编辑文档视图"]')].filter(visible);
const headings=readers.length===1?[...readers[0].querySelectorAll(
 '.stitch-reader-heading h2, article[aria-label="文档正文与编辑"] .tide-reader-title > h2')].filter(visible):[];
const editors=readers.length===1?[...readers[0].querySelectorAll('[aria-label="文档草稿编辑器"] [role="textbox"][aria-label="文档草稿"]')].filter(visible):[];
return {page:pages.length===1?pages[0].getAttribute('data-current-page-id'):null,reader_count:readers.length,
 heading_count:headings.length,title:headings.length===1?headings[0].textContent:null,
 editor_count:editors.length,text:editors.length===1?editors[0].textContent:null};"""


def wait_for_document_draft(js, document, expected_text, evidence, *, timeout=30, confirm_pending=None):
    """Observe exact authored identity/content twice; never change the document."""
    record = {"action": "reader_document_hydration", "document_id": document["document_id"],
              "expected_title": document["title"], "expected_text": expected_text,
              "status": "IN_PROGRESS", "samples": 0, "first_sample": None,
              "last_sample": None, "final_stable_sample": None}
    evidence.append(record)
    deadline = time.monotonic() + timeout
    previous = None
    confirmed = False
    while time.monotonic() < deadline:
        sample = js(READER_DRAFT_OBSERVATION)
        record["samples"] += 1
        if record["first_sample"] is None:
            record["first_sample"] = copy.deepcopy(sample)
        record["last_sample"] = copy.deepcopy(sample)
        matches = (isinstance(sample, dict) and sample.get("page") == "03" and
                   sample.get("reader_count") == sample.get("heading_count") == sample.get("editor_count") == 1 and
                   sample.get("title") == document["title"] and sample.get("text") == expected_text)
        if matches and sample == previous:
            record.update(status="PASS", final_stable_sample=copy.deepcopy(sample))
            return sample
        previous = copy.deepcopy(sample) if matches else None
        if (confirm_pending is not None and not confirmed and not matches
                and isinstance(sample, dict) and sample.get("reader_count") == 0):
            confirmed = confirm_pending()
        time.sleep(0.15)
    record["status"] = "FAIL"
    raise TimeoutError("Visible target document and exact draft did not hydrate stably: " + document["document_id"])


def basis(read):
    return {key: read[key] for key in ("workspace_id", "restore_epoch", "state_revision")}


def editor(text, block):
    return {"type": "doc", "content": [{"type": "paragraph", "attrs": {"block_id": block},
            "content": [{"type": "text", "text": text}]}]}


def assert_journal(read, expected, workspace, epoch=None):
    assert read["schema"] == "archeaxis.ui-working-state/v1"
    assert read["workspace_id"] == workspace
    if epoch is not None:
        assert read["restore_epoch"] == epoch
    assert read["recovery_requires_confirmation"] is False and read["recovery_candidates"] is None
    assert read["state"]["drafts"] == expected
    assert set(read["draft_digests"]) == set(expected)
    assert all(re.fullmatch(r"[0-9a-f]{64}", digest) for digest in read["draft_digests"].values())
    assert read["state"]["pending_original"] is None
    assert not read["state"].get("pending_jobs"), "Unexpected pending business request"


def assert_document(actual, original, version, content):
    assert actual["document_id"] == original["document_id"]
    assert actual["title"] == original["title"] and actual["source_id"] is None
    assert actual["version"] == version and actual["editor_json"] == content
    assert re.fullmatch(r"[0-9a-f]{64}", actual["content_sha256"])


def initialize_fixture(http, *, owned_fresh_workspace, source_identity):
    """http(method,path,body,expected) uses real Core HTTP, not the UI bridge.

    Caller must supply the owned launcher/candidate/source receipt, normally stop
    initialization Core, and launch installed host on the SAME portable data root.
    Pure tests supply SIMULATED transports and are never execution receipts.
    """
    assert owned_fresh_workspace is True, "No authorization for an existing user workspace"
    assert source_identity["commit"] and source_identity["patch_sha256"]
    listing = http("GET", "/api/v1/documents", None, 200)
    assert listing["documents"] == [] and listing["next_cursor"] is None
    initial = http("GET", ROUTE, None, 200)
    assert_journal(initial, {}, initial["workspace_id"])
    assert initial["state"]["opened_documents"] == []
    docs = {}
    drafts = {}
    for name in ("A", "B"):
        saved = editor(f"Installed conflict {name} saved v1", f"owned-conflict-{name}")
        doc = http("POST", "/api/v1/documents", {"title": f"Installed-conflict-owned-{name}",
                   "editor_json": saved}, 201)
        assert_document(doc, doc, 1, saved)
        docs[name] = doc
        drafts[doc["document_id"]] = {"base_version": 1,
            "editor_json": editor(f"Installed independent {name} unsaved", f"owned-conflict-{name}")}
    remote = editor("Installed conflict A other saved v2", "owned-conflict-A")
    current_a = http("PUT", f"/api/v1/documents/{docs['A']['document_id']}/draft",
                     {"expected_version": 1, "editor_json": remote}, 200)
    assert_document(current_a, docs["A"], 2, remote)
    state = copy.deepcopy(initial["state"])
    state.update(drafts=drafts, opened_documents=[doc["document_id"] for doc in docs.values()],
                 active_document=docs["A"]["document_id"], page_id="19")
    journal = http("PUT", ROUTE, {**basis(initial), "state": state}, 200)
    assert_journal(journal, drafts, initial["workspace_id"], initial["restore_epoch"])
    assert journal["state"] == state
    backup = http("POST", "/api/v1/workspace/backups", {}, 201)
    assert re.fullmatch(r"[0-9a-f]{32}", backup["backup_id"])
    assert backup["filename"] == backup["backup_id"] + ".sqlite"
    assert re.fullmatch(r"[0-9a-f]{64}", backup["sha256"])
    # Legal explicit CAS discards only the owned fixture's live working state.
    # The immutable backup retains both drafts; restore UI cannot run dirty.
    clean = copy.deepcopy(initial["state"])
    clean["page_id"] = "19"
    discarded = http("PUT", ROUTE, {**basis(journal), "state": clean}, 200)
    assert discarded["state"] == clean
    confirmed = http("GET", ROUTE, None, 200)
    assert confirmed == discarded
    assert_journal(confirmed, {}, initial["workspace_id"], initial["restore_epoch"])
    for name, doc in docs.items():
        readback = http("GET", f"/api/v1/documents/{doc['document_id']}", None, 200)
        assert readback == (current_a if name == "A" else doc)
    return {"initialization": "SYNTHETIC_INITIALIZATION", "source": source_identity,
            "workspace_id": initial["workspace_id"], "initial_epoch": initial["restore_epoch"],
            "documents": docs, "current_a": current_a, "drafts": drafts,
            "backup": backup, "journal_backup_state": state, "clean_state": clean,
            "owner_acceptance": "NOT_EXECUTED", "installed_ui": "NOT_EXECUTED"}


def readonly(bridge):
    def read(operation, payload=None):
        assert operation in READS, "Installed conflict probe forbids native bridge writes"
        return bridge(operation, payload or {})
    return read


def poll(read, operation, payload, predicate, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = read(operation, payload)
        if predicate(result):
            return result
        time.sleep(0.1)
    raise AssertionError(f"Core readback timed out: {operation}")


def assert_restart(receipt):
    assert receipt["normal_exit"] is True and receipt["exit_code"] == 0
    assert receipt["old_pid"] != receipt["new_pid"]
    assert receipt["old_session"] != receipt["new_session"]
    assert receipt["old_portable_root"] == receipt["new_portable_root"]


def grouped_navigation():
    path = Path(__file__).with_name("aaos01_grouped_owner_loop.py")
    spec = importlib.util.spec_from_file_location("conflict_backup_navigation", path)
    assert spec is not None and spec.loader is not None
    grouped = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(grouped)
    return grouped


def open_backup_tab(ui):
    """Reuse the current P19 tab/rail ownership gate from the grouped probe."""
    grouped_navigation().open_backup_settings(ui)


def confirm_document_leave_guard(ui, js, read, fixture, expected_drafts, epoch, document_id):
    """Only resolve the known leave dialog for this already requested document."""
    grouped = grouped_navigation()
    guard = js(grouped.DRAFT_NAVIGATION_CONFIRM_OBSERVATION)
    if not guard.get("ready"):
        return False
    assert guard["count"] == 1, "Document leave guard is ambiguous"
    # The actual restored workspace must still hold the exact expected drafts.
    assert_journal(read("ui_state_read"), expected_drafts, fixture["workspace_id"], epoch)
    count_line = "阅读与编辑 · 有 " + str(len(expected_drafts)) + " 份文档草稿"
    count_matches = js(grouped.VISIBLE_NAVIGATION_JS + r"""
const dialogs=[...document.querySelectorAll('[role="alertdialog"].aaos-confirm-dialog')].filter(visible);
const lines=dialogs.length===1?[...dialogs[0].querySelectorAll('.draft-origins > p')].filter(visible):[];
return lines.map(n=>n.innerText.trim()).filter(x=>x.startsWith('阅读与编辑 · 有 '));""")
    assert count_matches == [count_line], "Visible leave guard does not match the restored document drafts"
    ui.click_revealed_selector(grouped.DRAFT_NAVIGATION_CONFIRM_SELECTOR)
    ui.evidence.append({"action": "trusted_dom_document_navigation_confirm", "document_id": document_id,
                        "draft_count": len(expected_drafts), "title": "草稿尚未保存", "decision": "仍然离开"})
    return True


def selected_diagnostic_payload(js, wait, label):
    """Read exactly the selected open record, not a prior record with the same label."""
    records = "[...document.querySelectorAll('.diagnostic-center .diagnostic-console li[data-diagnostic-selected=true] > details[open]')]"
    selected = records + ".filter(n=>n.querySelector('summary')?.textContent.startsWith(" + json.dumps(label + " · ") + "))"
    wait("return " + selected + ".length===1 && !!" + selected + "[0].querySelector('pre')")
    actual = js("return " + selected + ".map(n=>n.querySelector('pre').textContent)")
    assert len(actual) == 1, "Diagnostic identity missing or ambiguous: " + label
    return json.loads(actual[0])


def close_diagnostic(ui, wait):
    ui.click_selector('.diagnostic-center button[aria-label="关闭系统与诊断"]', "css selector")
    wait("return !document.querySelector('.diagnostic-center')")


RESTORE_CANDIDATE_OBSERVATION = r"""
const visible=n=>!!n&&n.getClientRects().length>0&&!n.closest('[hidden],[aria-hidden="true"],[inert]')&&
 Array.from((function*(x){for(;x;x=x.parentElement)yield x;})(n)).every(x=>{
 const s=getComputedStyle(x);return s.display!=='none'&&s.visibility!=='hidden'&&s.visibility!=='collapse';});
const dialogs=[...document.querySelectorAll('.workspace-working-dialog[role="dialog"]')].filter(visible);
const buttons=dialogs.length===1?[...dialogs[0].querySelectorAll('button')].filter(n=>
 n.textContent.trim()==='保留恢复候选'&&visible(n)&&!n.disabled&&!n.closest('[aria-disabled="true"]')):[];
// The recovery modal owns focus. Its background status center is intentionally
// closed/inert to interaction, but its actual semantic status must say confirmed.
const summaries=[...document.querySelectorAll('details[data-workspace-status-center] > summary')];
const parts=summaries.length===1?(summaries[0].getAttribute('aria-label')??'').split('；'):[];
return dialogs.length===1&&buttons.length===1&&parts.includes('工作区恢复已确认')&&!parts.includes('工作区恢复待核对');
"""
RESTORE_CENTER = 'details[data-workspace-status-center]'
RESTORE_CENTER_OPEN = "return document.querySelector(" + json.dumps(RESTORE_CENTER) + ").open"
RESTORE_CENTER_READY = r"""
const visible=n=>!!n&&n.getClientRects().length>0&&!n.closest('[hidden],[aria-hidden="true"],[inert]')&&
 getComputedStyle(n).visibility==='visible';
const centers=[...document.querySelectorAll('details[data-workspace-status-center]')].filter(visible);
return ![...document.querySelectorAll('.workspace-working-dialog[role="dialog"]')].some(visible)&&
 centers.length===1&&visible(centers[0].querySelector(':scope > summary'));
"""
RESTORE_RESULT_OBSERVATION = r"""
const center=document.querySelector('details[data-workspace-status-center][open]');
const visible=n=>!!n&&n.getClientRects().length>0&&!n.closest('[hidden],[aria-hidden="true"],[inert]')&&
 getComputedStyle(n).visibility==='visible';
const notices=[...(center?.querySelectorAll('.workspace-status-overview p[role="status"]')??[])].filter(n=>
 visible(n)&&n.textContent.includes('整个工作区已恢复，并已重新打开确认'));
const buttons=notices.length===1?[...notices[0].querySelectorAll('button[data-diagnostic-label="恢复工作区结果"]')].filter(n=>
 visible(n)&&!n.disabled&&!n.closest('[aria-disabled="true"]')):[];
return !!center&&visible(center)&&notices.length===1&&buttons.length===1;
"""


def assert_restore_result(ui, js, wait, backup):
    """After explicit draft choice, verify the original success text and full selected receipt."""
    wait(RESTORE_CENTER_READY)
    if not js(RESTORE_CENTER_OPEN):
        ui.click_selector(RESTORE_CENTER + ' > summary', "css selector")
    wait(RESTORE_RESULT_OBSERVATION)
    ui.click_selector(RESTORE_CENTER + '[open] .workspace-status-overview p[role="status"] button[data-diagnostic-label="恢复工作区结果"]', "css selector")
    actual = selected_diagnostic_payload(js, wait, "恢复工作区结果")
    assert isinstance(actual, dict) and actual.get("operation") == "workspace_restore_confirm"
    assert actual.get("backup_id") == backup["backup_id"] and actual.get("sha256") == backup["sha256"], "Restored backup identity/SHA mismatch"
    assert actual.get("result") == "restored_and_restarted", "Restore or restart result not confirmed"
    assert isinstance(actual.get("at"), str) and actual["at"], "Restore result timestamp missing"
    close_diagnostic(ui, wait)
    wait(RESTORE_CENTER_READY)
    if js(RESTORE_CENTER_OPEN):
        ui.click_selector(RESTORE_CENTER + ' > summary', "css selector")
    wait("return document.querySelector(" + json.dumps(RESTORE_CENTER) + ").open===false")
    return actual


def backup_row(ui, js, wait, backup, backups):
    """Use the exact visible owned backup row and verify full identity before restore."""
    suffix = backup["backup_id"][-8:]
    assert [item for item in backups if item["backup_id"].endswith(suffix)] == [backup], "Backup suffix is ambiguous or unavailable"
    label = json.dumps("备份 · 尾号 " + suffix, ensure_ascii=False)
    row = "//section[@aria-label='一致备份']//li[strong=" + label + "]"
    wait("const nodes=document.evaluate(" + json.dumps(row) +
         ",document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null);"
         "const n=nodes.snapshotItem(0);return nodes.snapshotLength===1&&n.getClientRects().length>0"
         "&&!n.closest('[hidden],[inert],[aria-hidden=true]')&&getComputedStyle(n).visibility==='visible';")
    ui.click_selector(row + "//button[@data-diagnostic-label='备份详细信息']", "xpath")
    actual = selected_diagnostic_payload(js, wait, "备份详细信息")
    assert isinstance(actual, dict) and actual.get("backup") == backup, "Backup diagnostic identity/SHA mismatch"
    close_diagnostic(ui, wait)
    return row


def assert_comparison_snapshot(ui, js, wait, label, content):
    """Read the owned fixture's preview and exact payload through the real UI."""
    scope = '[aria-label="文档版本冲突恢复"] section[aria-label="' + label + '"]'
    preview = scope + ' pre.document-snapshot-text'
    wait("return !!document.querySelector(" + json.dumps(preview) + ")")
    text = js("return document.querySelector(" + json.dumps(preview) + ").textContent")
    # This fixture deliberately has one paragraph; a correct raw receipt cannot
    # substitute for a wrong or missing human-readable comparison.
    assert text == content["content"][0]["content"][0]["text"], "Comparison preview mismatch: " + label
    # A sticky save status can cover the structure button after automatic scrolling.
    # Use genuine wheel input, wait for a stable elementFromPoint hit, then click.
    button = ("//*[@aria-label='文档版本冲突恢复']//section[@aria-label='" + label +
              "']//button[@data-diagnostic-label='" + label + "结构记录']")
    ui.click_revealed_selector(button)
    # 原始结构仍在统一诊断中逐字比较，不恢复正文中的工程数据。
    assert selected_diagnostic_payload(js, wait, label + "结构记录") == content, "Comparison identity/content mismatch: " + label
    close_diagnostic(ui, wait)


def run_ui(fixture, *, ui, bridge, js, wait, navigate, accept_navigation_alert, restart,
           screenshot, host_identity, verify_source):
    """Trusted ui.click/click_selector only; js/wait are DOM observations.

    navigate(page) must use WebDriver sidebar click, GET alert text + POST accept
    when the unsaved guard appears, then observe hash. accept_navigation_alert()
    does that after the actual document button click (never JS window.confirm).
    restart() performs normal whole-host exit + fresh WebDriver session on the
    same portable root. Host identity/exit/source-consistency receipts belong to
    the caller, and are prerequisites for classifying an actual run as installed.
    """
    assert host_identity.get("installed") is True
    assert host_identity.get("source") == fixture["source"], "Source baseline drift"
    read = readonly(bridge)
    observation_evidence = getattr(ui, "evidence", [])
    a, b = (fixture["documents"][key] for key in ("A", "B"))
    before = read("ui_state_read")
    assert_journal(before, {}, fixture["workspace_id"], fixture["initial_epoch"])
    navigate("19")
    open_backup_tab(ui)
    ui.click("刷新备份列表", "//section[@aria-label='一致备份']")
    backups = read("workspace_backups")["backups"]
    assert [item for item in backups if item["backup_id"] == fixture["backup"]["backup_id"]] == [fixture["backup"]]
    row = backup_row(ui, js, wait, fixture["backup"], backups)
    ui.click("检查此备份", row)
    ui.click("确认恢复整个工作区", "//div[@aria-label='确认恢复整个工作区']")
    # The original success message lives inside a folded status center while
    # recovery owns a modal. First require the live modal and confirmed status;
    # do not treat an uncertain recovery or a missing confirmation as success.
    wait(RESTORE_CANDIDATE_OBSERVATION)
    candidate = read("ui_state_read")
    assert candidate["workspace_id"] == fixture["workspace_id"]
    assert candidate["restore_epoch"] != fixture["initial_epoch"]
    assert candidate["recovery_requires_confirmation"] is True
    assert candidate["recovery_candidates"] == fixture["journal_backup_state"]
    assert candidate["state"]["drafts"] == {}, "Restore candidates applied without consent"
    observation_evidence.append({"action":"restore_candidate_readback", "workspace_id":candidate["workspace_id"],
        "restore_epoch":candidate["restore_epoch"], "candidate_count":len(candidate["recovery_candidates"]["drafts"]),
        "matches_fixed_backup_state":True, "unapplied_drafts_empty":True})
    screenshot("installed-restore-candidates-before-choice.png")
    ui.click("保留恢复候选", "//*[@role='dialog' and contains(@class,'workspace-working-dialog')]")
    recovered = poll(read, "ui_state_read", {}, lambda value: not value["recovery_requires_confirmation"])
    assert recovered["state"] == candidate["recovery_candidates"]
    assert_journal(recovered, fixture["drafts"], fixture["workspace_id"], candidate["restore_epoch"])
    # The modal is now legitimately resolved. Read the full existing success
    # text and matching restore/restart identity through the real status UI.
    result = assert_restore_result(ui, js, wait, fixture["backup"])
    assert_journal(read("ui_state_read"), fixture["drafts"], fixture["workspace_id"], candidate["restore_epoch"])
    observation_evidence.append({"action":"restore_success_diagnostic_readback", "receipt":copy.deepcopy(result),
        "retained_journal_confirmed":True})
    reader_observations = []
    def open_doc(doc, expected_drafts):
        navigate("02")
        ui.click_selector('[aria-label="打开文档 ' + doc["title"] + '"]', "css selector")
        before_alert = len(observation_evidence)
        accept_navigation_alert()
        native_absent = (len(observation_evidence) > before_alert
                         and observation_evidence[-1].get("action") == "native_alert_absent"
                         and observation_evidence[-1].get("error") == "no such alert")
        expected_text = expected_drafts[doc["document_id"]]["editor_json"]["content"][0]["content"][0]["text"]
        confirm_pending = (lambda: confirm_document_leave_guard(
            ui, js, read, fixture, expected_drafts, recovered["restore_epoch"], doc["document_id"])
            if native_absent else False)
        # The route changes before document_get resolves. The old editor may still
        # exist; bind both title and exact draft to the same visible reader.
        observed = wait_for_document_draft(js, doc, expected_text, observation_evidence,
                                           confirm_pending=confirm_pending if native_absent else None)
        reader_observations.append(copy.deepcopy(observation_evidence[-1]))
        return observed
    open_doc(a, fixture["drafts"])
    # The restored draft and its reader banner settle after hydration. Require the
    # real save control to be enabled and its box stable before pointer input, so
    # a click cannot land beside it or on a temporarily disabled button.
    wait("const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='保存草稿');"
         "if(!b||b.disabled||!b.getClientRects().length||b.closest('[hidden],[inert]'))return false;"
         "const r=b.getBoundingClientRect();const p=window.__conflictSaveBox;"
         "window.__conflictSaveBox=[r.x,r.y,r.width,r.height];"
         "return !!p&&p[0]===r.x&&p[1]===r.y&&p[2]===r.width&&p[3]===r.height")
    ui.click("保存草稿")
    wait("return !!document.querySelector('[aria-label=\"文档版本冲突恢复\"]')")
    assert read("document_get", {"document_id": a["document_id"]}) == fixture["current_a"]
    assert_journal(read("ui_state_read"), fixture["drafts"], fixture["workspace_id"], recovered["restore_epoch"])
    ui.click("读取当前版本并比较（保留草稿）")
    expected = {"原基准": a["editor_json"], "当前已保存": fixture["current_a"]["editor_json"],
                "我的草稿": fixture["drafts"][a["document_id"]]["editor_json"]}
    for label, content in expected.items():
        assert_comparison_snapshot(ui, js, wait, label, content)
    screenshot("installed-document-three-way-conflict.png")
    ui.click_revealed("明确保留本稿并按已比较版本保存")
    remaining = {b["document_id"]: fixture["drafts"][b["document_id"]]}
    journal = poll(read, "ui_state_read", {}, lambda value: set(value["state"]["drafts"]) == {b["document_id"]})
    assert_journal(journal, remaining, fixture["workspace_id"], recovered["restore_epoch"])
    saved_a = read("document_get", {"document_id": a["document_id"]})
    assert_document(saved_a, a, 3, expected["我的草稿"])
    assert read("document_get", {"document_id": b["document_id"]}) == b
    for version, body in ((1, a), (2, fixture["current_a"]), (3, saved_a)):
        assert read("document_version", {"document_id": a["document_id"], "version": version}) == body
    screenshot("installed-A-saved-B-independent.png")
    restart_receipt = restart()
    assert_restart(restart_receipt)
    assert_journal(read("ui_state_read"), remaining, fixture["workspace_id"], recovered["restore_epoch"])
    assert read("document_get", {"document_id": a["document_id"]}) == saved_a
    assert read("document_get", {"document_id": b["document_id"]}) == b
    stable_b = open_doc(b, remaining)
    text = stable_b["text"]
    assert text == remaining[b["document_id"]]["editor_json"]["content"][0]["content"][0]["text"]
    assert_journal(read("ui_state_read"), remaining, fixture["workspace_id"], recovered["restore_epoch"])
    assert read("document_get", {"document_id": b["document_id"]}) == b
    screenshot("installed-B-restored-after-host-restart.png")
    final_source = verify_source()
    assert final_source == fixture["source"], "Source changed during installed journey"
    return {"status": "PASS", "initialization": "SYNTHETIC_INITIALIZATION",
            "installed_ui": "TRUSTED_WEBDRIVER_CONTROLS", "owner_acceptance": "NOT_EXECUTED",
            "source": fixture["source"], "host": host_identity, "saved_a": saved_a,
            "remaining_b": remaining, "restart_readback": True, "restart_receipt": restart_receipt,
            "reader_observations": reader_observations,
            "final_source": final_source,
            "limits": ["No UI creation of the initialized drafts", "No physical IME qualification",
                       "No complete Owner nine-step qualification", "No permanent pre-merge draft archive",
                       "Permission refusal/late input require separate existing regression evidence"]}
