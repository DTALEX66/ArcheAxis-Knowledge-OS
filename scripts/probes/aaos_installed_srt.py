"""Exercise an installed SRT original through real import, citation and cold navigation."""
from __future__ import annotations

import base64
import hashlib
import json

# Duplicate text and overlapping times make a first-match jump observably wrong.
QUOTE = "轨道🌒"
LABEL = "字幕 2 · 00:00:02.500 – 00:00:04.500"
RAW = ("7\r\n00:00:01,000 --> 00:00:03,000\r\n轨道🌒\r\n\r\n"
       "9\r\n00:00:02,500 --> 00:00:04,500\r\n轨道🌒\r\n\r\n"
       "12\r\n00:00:04,500 --> 00:00:06,000\r\n<i>相位 &amp; 周期</i>\r\n").encode("utf-8-sig")
REVISION = hashlib.sha256(RAW).hexdigest()


def _response(row):
    assert row["state"] == "returned" and 200 <= row["response"]["status"] < 300, row
    return row["response"]["body"]


def _open(j, initial, name, start):
    j.ui.page("16", confirm_navigation=True)
    j.click("原件与转换", j.scope("导入导出区域"))
    if initial:
        path = j.work / name
        with path.open("xb") as output:
            output.write(RAW)
        selector = j.scope("导入一份原件") + "//input[@type='file' and @aria-label='导入原件']"
        j.ui.command(j.ui.find(selector), "value", {"text": str(path), "value": list(str(path))})
        j.report.setdefault("ui_file_inputs", []).append({"path": str(path), "sha256": REVISION})
        j.text("导入一份原件", "已确认原件：" + name)
        scope = j.scope("导入一份原件")
        j.enabled(scope + "//button[normalize-space(.)='查看文件与解析结果']")
        # P16 now verifies the just-imported bytes in its detail pane. The
        # reader still has to read the same source independently after entry.
        j.click("查看文件与解析结果", scope)
        j.text("原件及转换详情", name)
        j.text("原件及转换详情", f"原文件校验通过 · {len(RAW)} 字节")
        preview = [r for r in j.observations()[start:] if r["operation"] == "source_original"]
        assert preview and _response(preview[-1])["sha256"] == REVISION
        j.screenshot("installed-srt-receipt.png")
    else:
        j.click(name, j.scope("原件目录列表"))
        j.text("原件及转换详情", name)
    reader_start = len(j.observations())
    j.click("阅读此原件与整理知识候选", j.scope("原件及转换详情"))
    j.wait("""
const nodes=[...document.querySelectorAll('[aria-label="阅读与编辑文档视图"] pre[aria-label="并排原件正文"]')]
 .filter(n=>n.getClientRects().length&&!n.closest('[hidden],[aria-hidden="true"],[inert]'));
return nodes.length===1&&nodes[0].childElementCount===0&&nodes[0].textContent===
""" + json.dumps(RAW.decode("utf-8-sig")) + ";")
    j.ui.reveal_selector(j.scope("并排原件正文"))
    j.screenshot("installed-srt-original-" + ("initial" if initial else "restart") + ".png")
    rows = j.observations()[start:]
    reads = [r for r in rows if r["operation"] == "source_original"]
    assert reads and any(r["operation"] == "source_original" for r in j.observations()[reader_start:])
    original = _response(reads[-1])
    assert all(r["payload"]["source_id"] == original["source_id"] and _response(r) == original for r in reads)
    assert original["name"] == name and original["media_type"] == "application/x-subrip"
    assert original["sha256"] == REVISION and base64.b64decode(original["content_base64"], validate=True) == RAW
    if initial:
        [imported] = [_response(r) for r in rows if r["operation"] == "source_import"]
        assert imported["source_id"] == original["source_id"] and imported["sha256"] == REVISION
        assert not imported["duplicate"]
    assert not any(r["operation"] in {"job_enqueue", "job_execute", "anchor_create"} for r in rows)
    return original["source_id"]


def _cite(j):
    j.click("解析原件并整理为知识候选")
    j.click("执行真实内容转换")
    scope = j.scope("转换结构引用")
    j.ui.reveal_selector(scope + "//label[normalize-space(.)='引用位置序号']/input")
    j.type("引用位置序号", "2", scope=scope)
    j.click("预览所选引用", scope)
    j.text("所选引用预览", LABEL)
    j.text("所选引用预览", QUOTE)
    j.text("转换结构引用", "尚未保存引用")
    j.click("引用此字幕段", scope)
    j.text("转换结构引用", LABEL + "已保存并解析。")


def run(j, stage):
    """Use the caller's installed process, workspace and genuine restart boundary."""
    assert stage in {"initial", "restart"}
    stages = j.report.setdefault("installed_srt", {})
    initial = stage == "initial"
    name = j.tag + "-orbit.srt" if initial else stages["initial"]["name"]
    start = len(j.observations())
    source_id = _open(j, initial, name, start)
    source = {"source_id": source_id}
    if initial:
        assert not j.read("anchors_list", source)["anchors"]
        _cite(j)
    [anchor] = j.read("anchors_list", source)["anchors"]
    assert anchor["location_status"] == "located" and anchor["source_revision"] == REVISION
    assert anchor["source_id"] == source_id
    address = {**source, "anchor_id": anchor["anchor_id"]}
    before = len(j.observations())
    target = j.scope("原件引用定位") + "//button[@aria-label='" + LABEL + "']"
    j.enabled(target)
    j.ui.click_revealed_selector(target)
    j.wait(f"""
const n=document.activeElement, mark=n?.querySelector('mark'), r=mark?.getBoundingClientRect();
return n?.getAttribute('aria-label')==='已定位字幕段' &&
 n.querySelector('h5')?.textContent==={json.dumps(LABEL)} && mark?.textContent==={json.dumps(QUOTE)} &&
 r.width>0 && r.height>0 && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===mark;
""")
    j.screenshot(f"installed-srt-cue-{stage}.png")
    rows = j.observations()
    [resolved] = [_response(r) for r in rows[before:] if r["operation"] == "anchor_resolve" and r["payload"] == address]
    assert resolved == j.read("anchor_resolve", address)
    assert resolved["status"] == "CURRENT" and resolved["scope"] == "locator_provenance_only"
    assert resolved["source_revision"] == resolved["current_source_revision"] == REVISION
    assert resolved["position"] == anchor["position"]
    position = json.loads(anchor["position"])
    assert position["type"] == "time" and position["cue_index"] == 1
    assert (position["start_ms"], position["end_ms"]) == (2500, 4500)
    assert position["checksum"] == hashlib.sha256(QUOTE.encode()).hexdigest()
    job = j.read("jobs_get", {"job_id": position["job_id"]})
    assert job["input_ref"] == source_id and job["state"] == "succeeded" and job["attempt"] == position["attempt"]
    for operation in ("source_import", "job_enqueue", "job_execute", "anchor_create"):
        writes = [_response(r) for r in rows[start:] if r["operation"] == operation]
        assert len(writes) == int(initial), (stage, operation, writes)
        if initial and operation == "anchor_create":
            assert writes[0]["anchor_id"] == anchor["anchor_id"]
    assert j.read("anchors_list", source)["anchors"] == [anchor]
    stages[stage] = {**address, "name": name, "source_revision": REVISION, "position": position,
                     "focused_cue": LABEL, "quote": QUOTE, "inert_original_matches": True}
    if not initial:
        assert stages[stage] == stages["initial"], "Installed SRT source or citation changed across restart"
