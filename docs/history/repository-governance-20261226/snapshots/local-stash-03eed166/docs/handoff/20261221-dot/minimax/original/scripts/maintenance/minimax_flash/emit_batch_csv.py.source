"""Build one batch result table in the shape the queue checker expects.

Input is the queue (to learn which keys belong to the batch), the evidence file
produced by audit_operations.py and an optional notes file with per-key
narrative. Nothing is invented: a field that has no note is filled from what
the evidence file actually contains, and the result says so.

Usage:
  python -B -I -S -X utf8 scripts/maintenance/minimax_flash/emit_batch_csv.py \
      --queue <任务清单.csv> --batch ALIAS-01 --evidence <evidence.json> \
      --notes <notes.json> --out <ALIAS-01.csv>
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

RESULT_FIELDS = ["key", "id", "level", "evidence", "action", "expected",
                 "negative", "readback", "gap", "owner"]

LEVELS = {"UNVERIFIED", "PROTOTYPE", "STATIC", "SYNTHETIC", "HISTORICAL", "BLOCKED"}

RISKY_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def safe(value: str) -> str:
    """Keep a spreadsheet from treating the value as a formula."""
    text = "" if value is None else str(value)
    text = text.replace("\r\n", " ").replace("\n", " ").replace("\r", " ")
    if text[:1] in RISKY_PREFIXES:
        text = "'" + text
    return text.strip()


def join(parts, limit=6):
    seen = []
    for part in parts:
        if part and part not in seen:
            seen.append(part)
    return "; ".join(seen[:limit])


def command_evidence(record) -> str:
    operation = record["operation"]
    pieces = []
    if record.get("ts_response_type"):
        pieces.append(f"TS 响应类型 frontend/src/api/core.ts -> {record['ts_response_type']}")
    else:
        pieces.append(f"TS 响应类型 frontend/src/api/core.ts 未登记 {operation}")
    adapter = [f"{hit['path']}:{hit['line']}" for hit in record.get("hits", {}).get("ts_api", [])]
    symbols = record.get("adapter_symbols") or {}
    if symbols:
        pieces.append("适配层 " + join(adapter, 3))
    else:
        pieces.append("适配层 无独立适配文件（仅在 api 层出现字符串）")
    symbol_text = join([f"{path}::{'/'.join(names)}" for path, names in symbols.items()], 3)
    if symbol_text:
        pieces.append("导出符号 " + symbol_text)
    consumers = [f"{hit['path']}:{hit['line']}({hit['symbol']})"
                 for hit in record.get("consumer_calls", [])
                 if hit["layer"] == "ts_source"]
    if not consumers:
        consumers = [f"{hit['path']}:{hit['line']}"
                     for hit in record.get("hits", {}).get("ts_source", [])]
    pieces.append("消费者 " + (join(consumers, 4) or "未找到前端调用者"))
    host = record.get("ui_host_route") or {}
    if host.get("keys"):
        host_consumers = [f"{hit['path']}:{hit['line']}"
                          for hit in host.get("consumers", []) if hit["layer"] == "ts_source"]
        pieces.append("V2 宿主映射 " + join(host.get("keys", []), 2)
                      + " → " + join(host.get("wrappers", []), 2)
                      + " → " + (join(host_consumers, 2) or "未找到调用者"))
    rust = [f"core_bridge.rs:{hit['line']} {hit['text'][:70]}"
            for hit in record.get("variant_hits", {}).get("tauri", [])]
    pieces.append("Rust 分派 " + (join(rust, 3) or "未找到"))
    if record.get("test_files"):
        pieces.append("测试 " + join(record["test_files"], 3))
    if record.get("probe_files"):
        pieces.append("探针 " + join(record["probe_files"], 3))
    if record.get("issues"):
        pieces.append("审计标记 " + join(record["issues"], 6))
    return " | ".join(pieces)


def command_defaults(record) -> dict:
    operation = record["operation"]
    consumers = [hit for hit in record.get("consumer_calls", []) if hit["layer"] == "ts_source"]
    adapter = record.get("adapter_symbols") or {}
    action = f"静态追踪 {operation}：TS 适配 → 消费者 → Rust 枚举与分派 → 现有测试与探针"
    expected = (f"{operation} 在 V1 schema 与 TS CoreOperation 联合集中，"
                f"有适配符号 {'/'.join(sorted({n for names in adapter.values() for n in names})) or '（无）'}，"
                f"Rust 侧有枚举行与 HTTP 分派")
    negative = ("同名静态字符串命中不等于调用已到达；无适配符号或无消费者时，"
                "前端不会发出该操作（本行" + ("已确认" if not consumers or not adapter else "未确认") + "）")
    readback = ("已跑 scripts/maintenance/minimax_flash/audit_operations.py 单遍扫描受审源码树并读回真实文件行号；"
                "本行只做静态核对，未跑前端测试、宿主联调或真实模型")
    gap = "未核：真实调用成功回读、失败与取消分支、越权与过期拒绝；需主会话接线后按同一命令补最小真实回读"
    owner = "本人可处理静态复核与最小建议；真实联调、授权与最终验收由主会话处理"
    return {
        "level": "STATIC",
        "evidence": command_evidence(record),
        "action": action,
        "expected": expected,
        "negative": negative,
        "readback": readback,
        "gap": gap,
        "owner": owner,
    }




def entries_defaults(record) -> dict:
    identifier = record.get("id", "")
    source = record.get("source", "")
    group = record.get("group", "")
    issues = record.get("issues", [])
    matrix = record.get("matrix_result") or {}
    state = matrix.get("state", "")
    formal = record.get("formal_file", "")
    formal_status = record.get("formal_status", "")
    candidates = record.get("candidates", [])
    present = record.get("candidates_present_in_formal_file", [])
    baseline = record.get("baseline_hits", [])
    anchors = record.get("source_anchors", [])
    refs = record.get("source_refs", [])
    prototype = record.get("prototype_mark", "")

    evidence = [f"锚点 {record.get('anchor','')}"]
    if baseline:
        evidence.append("Tide 基准 " + "; ".join(
            f"{hit['path']}:{hit['line']}" for hit in baseline[:3]))
    if matrix:
        evidence.append("兼容矩阵 " + identifier + " 状态 " + (state or "未登记"))
        losses = matrix.get("losses") or []
        if isinstance(losses, str):
            losses = [losses]
        if losses:
            evidence.append("记录损失 " + "; ".join(
                str(item)[:90] if not isinstance(item, dict) else
                ", ".join(f"{k}={str(v)[:60]}" for k, v in list(item.items())[:4])
                for item in losses[:3]))
        samples = []
        for item in matrix.get("evidence") or []:
            if isinstance(item, dict):
                samples.append(
                    f"{item.get('observation_id','')}|{str(item.get('source_version',''))[:60]}"
                    f"|独立回读:{'有' if item.get('independent_readback') else '未记录'}")
            else:
                samples.append(str(item)[:90])
        if samples:
            evidence.append("矩阵证据 " + "; ".join(samples[:2]))
    evidence.append(f"正式前端文件 {formal}（{formal_status}）")
    if candidates:
        evidence.append("候选命令 " + " ".join(candidates)
                        + ("；正式文件内命中 " + " ".join(present) if present else "；正式文件内无字面命中"))
    if anchors:
        evidence.append("基准锚点 " + "; ".join(
            f"{item['anchor']}:{'在基准中' if item['found_in_ui_baseline'] else '未在基准中找到'}"
            for item in anchors[:4]))
    if refs:
        evidence.append("来源定位问题 " + "; ".join(
            f"{item['citation']}={item['issue']}" for item in refs[:3]))
    if issues:
        evidence.append("审计标记 " + " ".join(issues))

    if source == "兼容方向":
        level = "UNVERIFIED" if state == "NOT_EXECUTED" else "HISTORICAL"
        expected = (f"{identifier} 在兼容矩阵里有登记，方向 {identifier.split('/')[-1]} 状态 {state or '未登记'}；"
                    "本轮不重跑外部平台，只按矩阵与实现证据核对")
        negative = ("矩阵是历史回执，不是本轮验收；不得把基础格式可读扩成整个平台兼容，"
                    "也不得运行外部软件或安装转换器。"
                    + ("该方向矩阵状态为 NOT_EXECUTED，本轮没有任何执行证据" if state == "NOT_EXECUTED"
                       else "该方向矩阵状态为 PARTIAL，历史证据不得升级为通过"))
        gap = "未核：本轮未运行外部平台，导入、导出、两种往返与增量同步的真实行为未重跑；损失、冲突与重复导入需按矩阵状态另立项"
        owner = "本人可继续整理矩阵证据；真实平台往返与增量同步需另一次授权执行"
    elif prototype:
        level = "PROTOTYPE"
        expected = f"{identifier} 在 03 表自标为原型未实装（标记 {prototype}），正式实现不存在"
        negative = "原型存在不等于正式客户端已实现；不得以演示数组、定时器或假回复充当业务数据"
        gap = "未核：该入口在正式客户端中的真实接线与回读；需要主会话决定是否接线"
        owner = "主会话接线决定；本人可补最小离线核对"
    else:
        level = "STATIC"
        expected = (f"{identifier} 在 Tide-Liquid 基准的 21 个片段中可定位，正式前端文件 {formal} 存在，"
                    "候选命令属于已知核心操作")
        negative = ("候选命令只是排查起点；正式文件里没有字面命中不等于未实现，也不等于已实现，"
                    "静态命中不证明调用已到达")
        gap = "未核：可见回读、失败与取消分支、焦点去向与撤销出口；需按同一对象补最小真实回读"
        owner = "本人可处理静态复核与最小建议；接线与真实回读由主会话"

    return {
        "level": level,
        "evidence": " | ".join(evidence),
        "action": (f"静态对照 03 记录（{source} · 分组 {group}）：锚点在 Tide 基准中的位置、"
                   "正式前端文件、候选命令归属与来源定位可解析性"),
        "expected": expected,
        "negative": negative,
        "readback": ("已跑 scripts/maintenance/minimax_flash/audit_entries.py（535 行、21 个基准片段、"
                     "37 个平台的兼容矩阵）；本行仅静态核对，未跑前端测试或外部平台"),
        "gap": gap,
        "owner": owner,
    }



def legacy_defaults(record, kind) -> dict:
    identifier = record.get("id", "")
    issues = record.get("issues", [])
    if kind == "old":
        basis = record.get("basis", "")
        evidence = [
            f"组 {identifier}",
            f"时机 {record.get('timing','')} / 归属 {record.get('ownership','')}",
            f"更新依据 {basis}",
        ]
        if record.get("p19_refs"):
            evidence.append("P19 引用 " + " ".join(record["p19_refs"][:3]))
        if record.get("sup_refs"):
            evidence.append("SUP 引用 " + " ".join(record["sup_refs"][:3]))
        if record.get("missing_p19"):
            evidence.append("本树无法核对 " + " ".join(record["missing_p19"][:4]))
        if record.get("missing_sup"):
            evidence.append("本树无法核对 " + " ".join(record["missing_sup"]))
        if record.get("flags"):
            evidence.append("需单独处理 " + "、".join(record["flags"]))
        evidence.append("原文待核 " + record.get("pending", "")[:80])
        return {
            "level": "HISTORICAL",
            "evidence": " | ".join(evidence),
            "action": "只读核对 01 表该原组的去向、更新依据与冻结/人工/外部/版本变化项",
            "expected": "该原组有明确归属、时机与下一项验收动作，更新依据可在本仓核对",
            "negative": ("原文的历史已验范围不是本轮通过；更新依据引用的 P19 编号超出 05 表收录的 "
                         "P19-01～P19-24 范围时，只能标未核，不能声称已复核"),
            "readback": "已跑 scripts/maintenance/minimax_flash/audit_legacy.py（01 表 30 行、P19/SUP 交叉引用核对）；未取原回执，未跑任何动作",
            "gap": "该组的下一项验收动作本轮未执行；冻结、人工、外部与版本变化项需分别立项",
            "owner": "本人可整理证据与建议；执行与授权由主会话按现行指针决定",
        }
    if kind == "loop":
        evidence = [
            f"维度 {identifier}（原分组 {record.get('group','')}）",
            f"规范摘录 {record.get('quote_matched',0)}/{record.get('quote_clauses',0)} 句在 "
            "docs/truth/CLOSED_LOOP_DEFINITION.md 逐句命中",
            f"接入分工 {record.get('assignment','')} → 03 表 {record.get('assignment_entry_count',0)} 条入口",
        ]
        if record.get("assignment_entry_ids"):
            evidence.append("03 入口 " + " ".join(record["assignment_entry_ids"][:4]))
        if record.get("command_cross_ids"):
            evidence.append("04 命令 " + " ".join(record["command_cross_ids"][:5]))
        if record.get("entry_cross_count"):
            evidence.append(f"03 表直接提及该编号的入口 {record['entry_cross_count']} 条")
        if issues:
            evidence.append("审计标记 " + " ".join(issues))
        return {
            "level": "STATIC",
            "evidence": " | ".join(evidence),
            "action": "只读核对 06 表该验收维度的规范摘录是否与主合同全文一致，并给出与 03、04 的交叉",
            "expected": "该维度的规范原文在唯一闭环文档中逐句可查，且接入分工能落到 03 表入口与 04 表命令",
            "negative": "摘录一致只证明规范文本没有被改写，不证明对应验收已执行；新界面需补证项逐条未核",
            "readback": "已跑 scripts/maintenance/minimax_flash/audit_legacy.py（06 表 21 行，逐句比对 docs/truth/CLOSED_LOOP_DEFINITION.md）；未执行任何验收动作",
            "gap": "新界面需补证与原验收动作的逐条真实回读未做；跨视图、重启与导出恢复未跑",
            "owner": "本人可继续逐条核对；验收与签收由主会话",
        }
    if kind == "order":
        evidence = [
            f"第 {record.get('order','')} 轮 {record.get('started','')}",
            f"回合 {identifier} 状态 {record.get('status','')}",
            f"后继依据 {record.get('basis','')[:90]}",
        ]
        if record.get("p19_refs"):
            evidence.append("P19 引用 " + " ".join(record["p19_refs"][:3]))
        if record.get("missing_p19"):
            evidence.append("本树无法核对 " + " ".join(record["missing_p19"][:4]))
        if issues:
            evidence.append("审计标记 " + " ".join(issues))
        return {
            "level": "HISTORICAL",
            "evidence": " | ".join(evidence),
            "action": "只读核对 07 表该轮的顺序、状态与后继依据，并与 05 表的 P19 编号交叉",
            "expected": "该轮有唯一回合标识、顺序与状态，且后继依据能指向本树可核的编号",
            "negative": ("只用回合索引，没有索取或上传私有对话；后继依据里的 P19 编号超出 05 表收录的 "
                         "P19-01～P19-24 时，只能标未核"),
            "readback": "已跑 scripts/maintenance/minimax_flash/audit_legacy.py（07 表 21 行，回合 ID 与顺序自检）；未打开原会话",
            "gap": "该轮的最终裁决与替代关系需在主会话对照唯一执行记录核对，本轮未核",
            "owner": "主会话核对最终裁决；本人可继续整理替代关系",
        }
    evidence = [
        f"{record.get('stage','')}/{identifier}",
        f"旧登记摘要 {record.get('old_digest','')[:16]}… / 本机重算 {record.get('recomputed_digest','')[:16]}…",
        f"身份核对 {record.get('identity_verdict','')}",
        f"回执路径 {record.get('receipt','')}",
    ]
    if issues:
        evidence.append("审计标记 " + " ".join(issues))
    return {
        "level": "HISTORICAL",
        "evidence": " | ".join(evidence),
        "action": "只读核对 05 表该回执的阶段归属、摘要一致性与身份核对结论",
        "expected": "该编号在本阶段唯一、旧登记摘要与本机重算一致，且身份核对结论已登记",
        "negative": ("摘要相同只证明回执文件身份一致，不是业务通过；本轮不打开任何原始回执，"
                     "也不访问主工作树的运行目录"),
        "readback": "已跑 scripts/maintenance/minimax_flash/audit_legacy.py（05 表 255 行，摘要与编号自检）；未读取原始回执",
        "gap": "该回执对应的业务动作本轮未重跑；历史 PARTIAL/NOT_EXECUTED 不得升级",
        "owner": "主会话按现行指针重跑；本人可继续整理摘要一致性",
    }

def load_notes(path):
    """One notes file, or a directory of notes files merged by key."""
    if not path:
        return {}
    path = Path(path)
    if path.is_dir():
        merged = {}
        for item in sorted(path.glob("*.json")):
            merged.update(json.loads(item.read_text(encoding="utf-8")))
        return merged
    return json.loads(path.read_text(encoding="utf-8"))


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--queue", required=True, type=Path)
    parser.add_argument("--batch", required=True)
    parser.add_argument("--evidence", required=True, type=Path)
    parser.add_argument("--notes", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(argv)

    with args.queue.open(encoding="utf-8-sig", newline="") as handle:
        queue = [row for row in csv.DictReader(handle) if row["batch"] == args.batch]
    if not queue:
        print(f"no rows for batch {args.batch}", file=sys.stderr)
        return 2
    evidence = json.loads(args.evidence.read_text(encoding="utf-8"))
    kind = evidence.get("kind", "commands")
    records = evidence.get("records", [])
    by_operation = {r["operation"]: r for r in records if "operation" in r}
    by_id = {r["id"]: r for r in records if "id" in r}
    notes = load_notes(args.notes)

    rows = []
    for entry in queue:
        key = entry["key"]
        operation = key.split("/", 1)[1] if "/" in key else key
        record = (by_id.get(entry["id"]) or by_operation.get(operation))
        if not record:
            values = {
                "level": "UNVERIFIED",
                "evidence": f"审计证据文件未收录 {entry['id']}",
                "action": "未能为该键定位到证据位置",
                "expected": "未知",
                "negative": "未知",
                "readback": "未跑",
                "gap": "缺少可靠定位，需重新追踪",
                "owner": "本人可处理",
            }
        elif kind == "entries":
            values = entries_defaults(record)
        elif kind in ("old", "loop", "order", "log"):
            values = legacy_defaults(record, kind)
        else:
            values = command_defaults(record)
        override = notes.get(key) or notes.get(operation) or {}
        if kind == "entries" and record:
            override.setdefault("level", values.get("level", "STATIC"))
        values.update(override)
        level = values.get("level", "UNVERIFIED")
        if level not in LEVELS:
            print(f"bad level for {key}: {level}", file=sys.stderr)
            return 3
        row = {"key": key, "id": entry["id"], "level": level}
        for field in RESULT_FIELDS[3:]:
            row[field] = safe(values.get(field, "") or f"未填（{field}）")
        rows.append(row)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=RESULT_FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    print(f"wrote {len(rows)} rows to {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
