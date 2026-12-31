"""Installed classroom to material journal, without requesting a DeepTutor generation."""

from __future__ import annotations


GOAL = "复习第 1 题：SYNTHETIC_QUIZ_QUESTION"


def _pin(doc):
    return {key: doc[key] for key in ("document_id", "version", "content_sha256")}


def run(j, seeds, stage):
    """The prior quiz history check left the exact submitted question on screen."""
    assert stage in ("initial", "historical")
    initial = stage == "initial"
    owner = j.report["installed_classroom"]["restart"]
    quiz = seeds["scenes"]["quiz"]
    source = seeds["material"]
    assert owner["history"]["activity"]["material"] == _pin(quiz)
    start = len(j.observations())
    scope = j.scope("已生成课件")
    j.click("用学伴复习这道题", j.scope("固定版本课件"))
    pane = j.scope("围绕材料学习与练习")
    field = pane + "//label[contains(.,'本次学习目标')]/textarea"
    j.text("围绕材料学习与练习", f"第 {source['version']} 版")
    j.enabled(field)
    if initial:
        j.text("围绕材料学习与练习", "本版暂无记录，请填写学习目标。")
        j.click("加入本次学习目标", pane)
    else:
        j.text("围绕材料学习与练习", "已读取此材料的学习记录")
        j.text("围绕材料学习与练习", "这是历史材料。学习目标仍保存在本版，开始新练习请打开新版材料。")
    j.ui.reveal_selector(field)
    goal = j.js("return document.evaluate(arguments[0],document,null,9,null).singleNodeValue.value", [field])
    assert goal == GOAL, "The companion must show the saved stem, without the answer or score"
    if initial:
        j.click("保存学习草稿", pane)
        j.text("围绕材料学习与练习", "已保存并读回本次学习记录")
    doc, record = j.journey(source, "purpose")
    assert record["schema"] == "archeaxis.deeptutor-journey/v1"
    assert record["material"] == source and record["purpose"] == goal and record["unknown_requests"] == []
    assert not any(key in record for key in ("pending", "material_grant", "question_grant", "activity", "attempt_id", "candidate", "question"))
    assert all(record[k] == owner[k] for k in ("workspace_id", "restore_epoch"))
    rows = j.observations()[start:]
    [read] = [r for r in rows if r["operation"] == "document_version"]
    assert read["payload"] == {"document_id": source["document_id"], "version": source["version"]}
    assert read["state"] == "returned" and read["response"]["status"] == 200
    assert _pin(read["response"]["body"]) == source
    assert not any(r["operation"].startswith("learning_") or r["operation"].endswith("_generate")
                   or r["operation"] == "document_draft" for r in rows)
    created = [r for r in rows if r["operation"] == "document_create"]
    assert len(created) == int(initial) and doc["version"] == 1
    if initial:
        assert created[0]["state"] == "returned" and created[0]["response"]["status"] == 201
        assert _pin(created[0]["response"]["body"]) == _pin(doc)
    review = j.report.setdefault("classroom_review", {})
    review[stage] = {"journal": _pin(doc), "quiz": _pin(quiz), "material": source, "goal": goal,
                     "workspace_id": record["workspace_id"], "restore_epoch": record["restore_epoch"]}
    if not initial:
        assert review["initial"] == review["historical"], "The historical classroom must reopen the same journal"
    j.ui.reveal_selector(field)
    j.screenshot(f"installed-study-goal-{stage}.png")
    j.click("收起伴学", scope)
