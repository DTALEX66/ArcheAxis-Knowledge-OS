from pathlib import Path

import pytest

from scripts.maintenance.minimax_flash.audit_entries import audit_entries
from scripts.maintenance.minimax_flash.audit_operations import MemoryIndex
from scripts.maintenance.minimax_flash.output import write_json


def test_generated_room_matches_index_and_detects_wrong_route():
    row = {"编号": "NEW-01", "来源": "调研补充", "标题": "我的视图", "锚点": "#entry=NEW-01",
           "来源定位": "U40", "新版所属环节": "资料库", "画面行为": "恢复筛选"}
    index = {"NEW-01": {"编号": "NEW-01", "来源": "调研补充", "标题": "我的视图",
                        "当前页片段": "#entry=NEW-01", "原锚点或版本": "U40",
                        "所属环节": "资料库", "具体内容": "恢复筛选"}}
    assert not audit_entries([row], MemoryIndex({}), index, {})[0]["issues"]
    bad = dict(row, 来源定位="U41", 标题="错误的视图", 锚点="#direction=NEW-01")
    flags = audit_entries([row, bad], MemoryIndex({}), index, {})[1]["issues"]
    assert {"ROOM_MISMATCH", "DUPLICATE_ID", "INDEX_MISMATCH_标题", "ANCHOR_DIRECTION_MISMATCH"} <= set(flags)
    assert "ENTRY_NOT_IN_UI_INDEX" in audit_entries([row], MemoryIndex({}), {}, {})[0]["issues"]


def test_audit_output_is_isolated_and_never_clobbers(tmp_path, monkeypatch):
    monkeypatch.setenv("ARCHEAXIS_RUN_ROOT", str(tmp_path))
    (tmp_path / "artifacts").mkdir()
    write_json(Path("review.json"), {"ok": True})
    with pytest.raises(FileExistsError):
        write_json(Path("review.json"), {})
    with pytest.raises(ValueError):
        write_json(Path("../outside.json"), {})
    assert not (tmp_path / "outside.json").exists()
