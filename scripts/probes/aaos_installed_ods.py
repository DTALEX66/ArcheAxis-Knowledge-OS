"""Installed research journey. Only the original and extraction are seeded."""
from __future__ import annotations

import base64
import hashlib
import io
import json
import zipfile

MEDIA = "application/vnd.oasis.opendocument.spreadsheet"
TITLE = "矿物观察记录"
NAME = "矿物观测.ods"
ADDRESS = "西区/r1c1"
DISPLAY_ADDRESS = "西区 · A1"
VALUE = "石英🌎"


def sample():
    """Equal values on two sheets prevent a text search from proving location."""
    output = io.BytesIO()
    cell = ('<table:table-row><table:table-cell office:value-type="string">'
            f'<text:p>{VALUE}</text:p></table:table-cell></table:table-row>')
    xml = f"""<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.3">
<office:body><office:spreadsheet><table:table table:name="东区">{cell}</table:table>
<table:table table:name="西区">{cell}</table:table></office:spreadsheet></office:body></office:document-content>"""
    with zipfile.ZipFile(output, "w") as archive:
        archive.writestr(zipfile.ZipInfo("mimetype"), MEDIA)
        archive.writestr(zipfile.ZipInfo("content.xml"), xml.encode())
    return output.getvalue()


def _type(j, label, value, tag="input"):
    selector = j.scope(label)
    if label == "引用位置序号":
        selector = j.scope("转换结构引用") + "//input[@type='number']"
    j.enabled(selector)
    j.ui.reveal_selector(selector)
    j.type(label, value, tag=tag)


def _evidence(j, count):
    # The nested list only mounts when its own secondary-rail branch is open.
    rail = j.scope("研究内容导航")
    j.click("文献与证据", rail)
    branch = rail + "//*[@role='group' and @aria-label='文献与证据']"
    j.click(f"文献与批注 · 证据对比 ({count})", branch)
    j.wait("""const roots=[...document.querySelectorAll('[aria-label="研究编辑区"][data-active-pane="evidence"]')]
 .filter(n=>n.getClientRects().length&&!n.closest('[hidden],[inert],[aria-hidden="true"]'));
return roots.length===1&&!!roots[0].querySelector('section[aria-label="材料与原文"]:not([hidden])');""")


def _save(j, source_id):
    j.click("新建研究问题", j.scope("研究专题内容"))
    j.summary("编辑标题")
    _type(j, "研究标题", TITLE)
    _type(j, "研究问题", "西区样本记录了哪种矿物？", "textarea")
    _evidence(j, 0)
    j.click("添加材料或待整理说明")
    _type(j, "待整理材料说明", "西区观测结果", "textarea")
    j.select("原件来源", source_id)
    j.click("添加所选引用")
    j.click("摘录材料 1原文", j.scope("材料与原文"))
    j.text("已读取并核对指纹的原件", NAME)
    _type(j, "引用位置序号", "2")
    j.click("预览所选引用")
    j.text("所选引用预览", ADDRESS)
    j.text("所选引用预览", DISPLAY_ADDRESS)
    j.text("所选引用预览", VALUE)
    j.ui.reveal_selector(j.scope("所选引用预览") + "/pre")
    j.screenshot("installed-ods-preview.png")
    j.click("引用所选结构位置")
    j.text("研究操作状态", "原件引文快照已放入草稿")
    j.ui.click_revealed_selector(j.scope("关闭原件预览"))
    j.click("保存研究草稿")
    j.text("研究操作状态", "研究草稿已保存并读回")
    [created] = [r["response"]["body"] for r in j.observations()
                 if r["operation"] == "document_create" and r["state"] == "returned"
                 and r["response"]["status"] == 201 and r["response"]["body"].get("title") == TITLE]
    assert created["version"] == 1
    return created["document_id"]


def _receipt(j, pin):
    doc = j.read("document_get", {"document_id": pin["document_id"]})
    assert doc["title"] == TITLE and doc["document_id"] == pin["document_id"] and doc["version"] == 1
    [material] = doc["editor_json"]["attrs"]["archeaxis_research"]["materials"]
    source_id, sha = pin["source_id"], pin["sha256"]
    assert material["reference"] == {"kind": "source", "source_id": source_id, "sha256": sha}
    original = j.read("source_original", {"source_id": source_id})
    assert original["source_id"] == source_id and original["sha256"] == sha and original["media_type"] == MEDIA
    assert base64.b64decode(original["content_base64"], validate=True) == sample()
    citation = material["citation"]
    assert citation["source_sha256"] == citation["read_snapshot_sha256"] == sha
    assert citation["quote"] == VALUE and citation["quote_sha256"] == hashlib.sha256(VALUE.encode()).hexdigest()
    result = j.bridge("anchor_resolve", {"source_id": source_id, "anchor_id": citation["anchor_id"]})
    assert result["status"] == "CURRENT" and result["scope"] == "locator_provenance_only"
    assert result["source_id"] == source_id and result["anchor_id"] == citation["anchor_id"]
    assert result["current_source_revision"] == result["source_revision"] == sha
    assert hashlib.sha256(result["position"].encode()).hexdigest() == citation["anchor_position_sha256"]
    position = json.loads(result["position"])
    assert position["type"] == "format_location" and position["kind"] == "odf_table_cell"
    assert position["path"] == ADDRESS and position["checksum"] == citation["quote_sha256"]
    assert position["job_id"] == pin["job_id"] and position["attempt"] == pin["attempt"]
    return {"document_id": doc["document_id"], "version": doc["version"], "content_sha256": doc["content_sha256"],
            "source": material["reference"], "citation": citation, "resolved": result}


def _reveal_cell(j):
    # The same value occurs on two sheets. Bind the visible highlight to the
    # sheet, row header, column header, accessible address and exact cell text.
    label = DISPLAY_ADDRESS + " · " + VALUE
    path = j.scope("原件单元格") + "/table[@aria-label='西区 工作表局部']/tbody/tr/td/mark[@aria-label='" + label + "']"
    j.ui.reveal_selector(path)
    observed = j.js("""const visible=n=>n.getClientRects().length&&!n.closest('[hidden],[aria-hidden="true"],[inert]');
const sheets=[...document.querySelectorAll('article[aria-label="原件单元格"]')].filter(visible);
if(sheets.length!==1)return null;
const marks=[...sheets[0].querySelectorAll(':scope > table > tbody > tr > td > mark')].filter(visible);
if(marks.length!==1)return null;
const m=marks[0],td=m.parentElement,row=td.parentElement,table=row.closest('table');
return [table.getAttribute('aria-label'),row.querySelector(':scope > th[scope="row"]')?.innerText,
 table.tHead.rows[0].cells[td.cellIndex].innerText,m.getAttribute('aria-label'),m.innerText];""")
    assert observed == ["西区 工作表局部", "1", "A", label, VALUE], observed
    j.report.setdefault("sheet_marks", []).append(observed)


def run(j, stage):
    assert stage in ("initial", "restart")
    if stage == "initial":
        raw = sample()
        seed = j.seed("source_import", {"body": {"name": NAME, "content_base64": base64.b64encode(raw).decode()}})
        source_id, job = seed["source_id"], j.tag + "_ods"
        j.seed("job_enqueue", {"body": {"job_id": job, "kind": "text", "input_ref": source_id}})
        j.seed("job_execute", {"job_id": job, "body": {"deadline_ms": 30000}})
        state = j.until(lambda: j.read("jobs_get", {"job_id": job}), lambda row: row["state"] not in {"queued", "running"})
        assert state["state"] == "succeeded" and state["input_ref"] == source_id, state
        pin = j.report["installed_ods"] = {"source_id": source_id, "sha256": hashlib.sha256(raw).hexdigest(),
            "job_id": job, "attempt": state["attempt"], "initialization": "CORE_IMPORT_AND_TEXT_EXTRACTION"}
    pin = j.report["installed_ods"]
    j.ui.page("05", confirm_navigation=True)
    if stage == "initial":
        pin["document_id"] = _save(j, pin["source_id"])
    else:
        j.click("研究文档与版本", j.scope("研究库导航"))
        j.wait("""return !!document.querySelector('[aria-label="研究编辑区"] details.research-document-tools[open]');""")
        j.click("刷新文档列表")
        j.list_button(TITLE + " · 版本 1", "更多文档", j.scope("研究文档列表"))
        _evidence(j, 1)
    j.text("已保存版本的引文快照", VALUE)
    j.click("重新核验引文定位", j.scope("已保存版本的引文快照"))
    j.text("已保存版本的引文快照", "引文定位仍有效")
    j.click("打开原件单元格 " + DISPLAY_ADDRESS, j.scope("已保存版本的引文快照"))
    j.text("已读取并核对指纹的原件", NAME)
    j.text("原件单元格", ADDRESS)
    j.text("原件单元格", DISPLAY_ADDRESS)
    j.text("原件单元格", VALUE)
    _reveal_cell(j)
    j.screenshot(f"installed-ods-{stage}.png")
    pin[stage] = _receipt(j, pin)
    if stage == "restart":
        assert pin["initial"] == pin["restart"], "ODS research pin changed after restart"
    j.ui.click_revealed_selector(j.scope("关闭原件预览"))
