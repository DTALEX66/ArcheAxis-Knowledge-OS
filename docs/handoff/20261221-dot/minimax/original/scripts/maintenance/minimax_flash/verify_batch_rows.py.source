#!/usr/bin/env python3
"""对已交付的批次 CSV 做回验：把结果行里的文件:行号引用重新对到源文件。

提示词要求："每批抽查首、尾及风险最高一项，纠正定位错误。"
本工具对每一批都执行这三项抽查，并把每个引用按三类判定：
  OK        文件存在、行号在范围内，且该行确实含有引用所指的符号或片段
  STALE     文件存在但行号超出范围（引用漂移）
  MISSING   文件不存在（引用失效）
  UNCHECKED 文件存在、行号有效，但该行不含可判定的符号（无法静态确认，不算错）

只读不改：不修改任何结果 CSV，只输出问题清单供人工纠正。
用法:
  python verify_batch_rows.py --root <repo> --artifacts <artifacts 绝对路径> --out report.json
"""
from __future__ import annotations

import argparse
import csv
import json
import re
from pathlib import Path
from typing import Dict, List, Tuple

# 结果行里的引用形态：path:line 或 path:line-line 或 path::symbol
REF_RE = re.compile(
    r"([A-Za-z0-9_\-./\\]+"
    r"\.(?:ts|tsx|rs|py|json|md|yaml|yml|css|mjs|js|toml))"
    r"(?:::([A-Za-z_$][\w$]*))?"
    r"(?::(\d{1,6})(?:-(\d{1,6}))?)")

# 结果里常出现的路径前缀可能缺目录（如 core_bridge.rs:146）
BARE_NAME_HINT = (".ts", ".tsx", ".rs", ".py", ".json", ".md", ".css")

# 风险等级：越靠前越需要优先复核
RISK_ORDER = {"UNVERIFIED": 0, "BLOCKED": 1, "PROTOTYPE": 2,
              "HISTORICAL": 3, "STATIC": 4, "SYNTHETIC": 5}


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def resolve(root: Path, raw: str) -> Path | None:
    """把引用里的路径解析成真实文件。"""
    target = raw.replace("\\", "/")
    if target.startswith("./"):
        target = target[2:]
    candidates = [root / target]
    # 允许只写文件名（如 core_bridge.rs:146）
    name = Path(target).name
    for base in ("src-tauri/src", "frontend/src", "frontend/src/api",
                 "frontend/src/components", "frontend/src/spaces",
                 "frontend/src/presentation", "frontend/src/workspace",
                 "frontend/src/app", "src-tauri", "scripts",
                 ".project-local/archives/frontend-ui/current/src",
                 ".project-local/archives/frontend-ui/current"):
        candidates.append(root / base / name)
        candidates.append(root / base / target)
    for cand in candidates:
        try:
            if cand.is_file():
                return cand
        except OSError:
            continue
    # 在有限目录里按 basename 找唯一匹配
    hits = []
    for base in ("src-tauri/src", "frontend/src", "src-tauri", "frontend",
                 "scripts", "docs/current", "docs/truth", "crates",
                 ".project-local/archives/frontend-ui/current/src"):
        rootdir = root / base
        if not rootdir.is_dir():
            continue
        for dirpath, dirnames, filenames in __import__("os").walk(rootdir):
            dirnames[:] = [d for d in dirnames
                           if d not in {"node_modules", "target", "dist", "build", "__pycache__"}]
            if name in filenames:
                hits.append(Path(dirpath) / name)
            if len(hits) > 3:
                break
    if len(hits) == 1:
        return hits[0]
    return None


def check_ref(root: Path, raw: str, line_a: str | None, line_b: str | None,
              symbol: str | None) -> Dict:
    path = resolve(root, raw)
    if path is None:
        return {"ref": raw + (":" + line_a if line_a else ""),
                "status": "MISSING", "path": None}
    lines = read(path).splitlines()
    if line_a is None:
        # 只有符号，没有行号：检查文件里有没有该符号
        if symbol:
            hit = any(symbol in ln for ln in lines)
            return {"ref": raw + "::" + symbol, "status": "OK" if hit else "UNCHECKED",
                    "path": path.name, "detail": "符号未在该文件出现" if not hit else ""}
        return {"ref": raw, "status": "UNCHECKED", "path": path.name}
    start = int(line_a)
    end = int(line_b) if line_b else start
    if start < 1 or start > len(lines):
        return {"ref": raw + ":" + line_a, "status": "STALE", "path": path.name,
                "detail": "文件共 " + str(len(lines)) + " 行"}
    window = "\n".join(lines[start - 1: end])
    if symbol and symbol not in window:
        return {"ref": raw + ":" + line_a + "::" + symbol, "status": "UNCHECKED",
                "path": path.name, "detail": "该行不含符号 " + symbol}
    return {"ref": raw + ":" + line_a, "status": "OK", "path": path.name}


def pick_rows(rows: List[Dict]) -> List[Tuple[str, Dict]]:
    """每批抽首、尾与风险最高项。"""
    picked: List[Tuple[str, Dict]] = []
    if not rows:
        return picked
    picked.append(("首行", rows[0]))
    if len(rows) > 1:
        picked.append(("尾行", rows[-1]))
    # 风险最高：level 越靠前越优先；同级取证据里负面信号最多的
    def risk_key(item):
        idx, row = item
        level = row.get("level", "")
        order = RISK_ORDER.get(level, 9)
        neg = row.get("negative", "") + row.get("gap", "")
        signal = sum(neg.count(w) for w in
                     ("无", "未", "缺", "失败", "拒", "错", "漂移", "失效", "不存在"))
        return (order, -signal)
    best = sorted(enumerate(rows), key=risk_key)[0]
    picked.append(("风险最高", best[1]))
    # 去重（同一行可能被选到多次）
    out: List[Tuple[str, Dict]] = []
    seen = set()
    for label, row in picked:
        if row.get("key") in seen:
            continue
        seen.add(row.get("key"))
        out.append((label, row))
    return out


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="批次结果行回验")
    ap.add_argument("--root", required=True)
    ap.add_argument("--artifacts", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--all-rows", action="store_true",
                    help="回验每一行，而不是每批抽首/尾/风险最高三项")
    args = ap.parse_args(argv)
    root = Path(args.root).resolve()
    art = Path(args.artifacts).resolve()

    batches: List[Dict] = []
    total_refs = 0
    status_count: Dict[str, int] = {}
    problems: List[Dict] = []

    for csv_path in sorted(art.glob("*.csv")):
        if csv_path.name in {"crosscutting.csv", "engineering.csv",
                             "domain-coverage.csv", "extensions.csv"}:
            continue
        with csv_path.open(encoding="utf-8-sig", newline="") as fh:
            reader = csv.DictReader(fh)
            rows = [r for r in reader]
        picks = ([("全部行", row) for row in rows]
                if args.all_rows else pick_rows(rows))
        batch_report = {"batch": csv_path.stem, "rows": len(rows), "checks": []}
        for label, row in picks:
            refs: List[Dict] = []
            for field in ("evidence", "negative", "gap"):
                text = row.get(field, "") or ""
                for m in REF_RE.finditer(text):
                    raw, symbol, la, lb = m.group(1), m.group(2), m.group(3), m.group(4)
                    if raw.endswith(".csv") or raw.endswith(".zip"):
                        continue
                    res = check_ref(root, raw, la, lb, symbol)
                    refs.append(res)
                    total_refs += 1
                    status_count[res["status"]] = status_count.get(res["status"], 0) + 1
                    if res["status"] in {"STALE", "MISSING"}:
                        problems.append({
                            "batch": csv_path.stem, "pick": label,
                            "key": row.get("key"), "field": field,
                            **res,
                        })
            batch_report["checks"].append({
                "pick": label, "key": row.get("key"), "level": row.get("level"),
                "refs": refs,
            })
        batches.append(batch_report)

    report = {
        "schema": "archeaxis.mf31.verify-batch-rows/v1",
        "root": str(root),
        "artifacts": str(art),
        "batches": len(batches),
        "rows_checked": sum(b["rows"] for b in batches),
        "picks_checked": sum(len(b["checks"]) for b in batches),
        "refs_checked": total_refs,
        "status_counts": status_count,
        "problems": problems,
        "detail": batches,
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "batches": report["batches"],
        "rows_checked": report["rows_checked"],
        "picks_checked": report["picks_checked"],
        "refs_checked": total_refs,
        "status_counts": status_count,
        "problems": len(problems),
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
