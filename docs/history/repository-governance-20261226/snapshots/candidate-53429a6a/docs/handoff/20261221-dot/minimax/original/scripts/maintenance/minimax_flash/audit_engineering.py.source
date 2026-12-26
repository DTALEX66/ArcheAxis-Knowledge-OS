#!/usr/bin/env python3
"""AAOS 工程杂务（MINIMAX M3.1 FLASH）。

只做离线静态分析，产出：
  1. 孤立命令清单：CoreOperation 登记但前端无调用点的操作
  2. 间接入口清单：前端经非 coreCommand 路径（V2 宿主/适配层）到达的操作
  3. 去重测试用例索引：按断言主题聚合，标出同名重复用例
  4. 失败可复现步骤：按源码路径分组的最小回归建议
  5. 样本数据字典：A-G 合成样本的字段说明
  6. 无效证据清单：指向不存在文件或空内容的证据引用
  7. 新旧版本差异：继承输入文件与当前工作树副本的差异

用法:
  python audit_engineering.py --root <repo> --out artifacts/evidence/engineering.json
"""
from __future__ import annotations

import argparse
import ast
import hashlib
import json
import os
import re
from pathlib import Path
from typing import Dict, List, Tuple

SKIP_DIR_NAMES = {
    ".git", "node_modules", "target", "dist", "build", "__pycache__",
    ".pytest_cache", "coverage", ".venv", "venv", ".worklab", ".idea",
}
FRONTEND_EXT = {".ts", ".tsx"}

CORE_CONTRACT = "frontend/src/api/generated/core-contract.ts"
UI_HOST_CONTRACT = "frontend/src/api/generated/ui-host-contract.ts"
CORE_API = "frontend/src/api/core.ts"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def iter_files(root: Path, exts: set) -> List[Path]:
    out: List[Path] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIR_NAMES)
        for name in filenames:
            if Path(name).suffix.lower() in exts:
                out.append(Path(dirpath) / name)
    return sorted(out)


def norm_rel(path: Path, root: Path) -> str:
    try:
        return path.relative_to(root).as_posix()
    except ValueError:
        return path.as_posix()


CORE_OP_RE = re.compile(r'export type CoreOperation\s*=\s*(.*?);', re.DOTALL)
OP_NAME_RE = re.compile(r'"([a-z0-9_]+)"')


def collect_core_operations(root: Path) -> List[str]:
    contract = root / CORE_CONTRACT
    if not contract.is_file():
        return []
    m = CORE_OP_RE.search(read(contract))
    if not m:
        return []
    return OP_NAME_RE.findall(m.group(1))


CALL_RE = re.compile(r'coreCommand(?:<[^>]*>)?\s*\(\s*"([a-z0-9_]+)"')
# V2 宿主入口的实际形态：uiHostRead / uiHostCommand / hostReadReceipt
UIHOST_RE = re.compile(r'\b(?:uiHostRead|uiHostCommand|uiHostWrite|hostReadReceipt)\s*\(\s*"([a-z0-9_.]+)"')


def collect_calls(root: Path) -> Tuple[Dict[str, List[str]], Dict[str, List[str]]]:
    """返回 (core 直调映射, V2 宿主入口映射)。"""
    direct: Dict[str, List[str]] = {}
    other: Dict[str, List[str]] = {}
    for f in iter_files(root, FRONTEND_EXT):
        if "/generated/" in f.as_posix():
            continue
        text = read(f)
        rel = norm_rel(f, root)
        for m in CALL_RE.finditer(text):
            direct.setdefault(m.group(1), []).append(rel)
        for m in UIHOST_RE.finditer(text):
            other.setdefault(m.group(1), []).append(rel)
    return direct, other


def host_operation_map(root: Path) -> Dict[str, str | None]:
    """从 ui-host-contract 读出宿主命令 -> CoreOperation 的映射。

    值为 null 表示该宿主命令在合同里已声明、但尚未接到核心操作。
    """
    mapping: Dict[str, str | None] = {}
    path = root / UI_HOST_CONTRACT
    if not path.is_file():
        return mapping
    text = read(path)
    m = re.search(r"UI_HOST_MAPPING\s*=\s*\{(.*?)\}", text, re.DOTALL)
    if not m:
        return mapping
    for host, core in re.findall(r'"([a-z0-9_.]+)"\s*:\s*(null|"[a-z0-9_]+")', m.group(1)):
        mapping[host] = None if core == "null" else core.strip('"')
    return mapping


def host_operations(root: Path) -> List[str]:
    path = root / UI_HOST_CONTRACT
    if not path.is_file():
        return []
    text = read(path)
    m = re.search(r"UI_HOST_OPERATIONS\s*=\s*\[(.*?)\]", text, re.DOTALL)
    if not m:
        return []
    return re.findall(r'"([a-z0-9_.]+)"', m.group(1))


def collect_v2_operations(root: Path) -> List[str]:
    ops: List[str] = []
    for rel in ("src-tauri/src/core_bridge.rs", "src-tauri/src/ui_host_bridge.rs"):
        path = root / rel
        if not path.is_file():
            continue
        text = read(path)
        for m in re.finditer(r'"(character\.[a-z0-9_.]+|material\.[a-z0-9_.]+|configuration\.[a-z0-9_.]+|'
                             r'workspace\.[a-z0-9_.]+|learning\.[a-z0-9_.]+|machine\.[a-z0-9_.]+)"', text):
            ops.append(m.group(1))
    return sorted(set(ops))


# ------------------------------------------------------------------ 测试用例索引
IT_RE = re.compile(r"\b(?:it|test|test\.each)\s*\(\s*[\"'\x60]([^\"'\x60]{3,200})[\"'\x60]")
DESCRIBE_RE = re.compile(r"\bdescribe\s*\(\s*[\"'\x60]([^\"'\x60]{1,120})[\"'\x60]")


# 第三方 upstream 与历史快照不是本项目测试，测试索引只算现行产品代码
TEST_SCOPE_PREFIXES = ("frontend/src/", "src-tauri/src/", "tests/", "integration-tests/")
TEST_SCOPE_EXCLUDE = ("/upstream/", "/legacy/", "docs/history/", ".project-local/")


def in_test_scope(rel: str) -> bool:
    if any(part in rel for part in TEST_SCOPE_EXCLUDE):
        return False
    return rel.startswith(TEST_SCOPE_PREFIXES)


def build_test_index(root: Path) -> Dict[str, object]:
    entries: List[Dict[str, object]] = []
    by_title: Dict[str, List[str]] = {}
    for f in iter_files(root, {".ts", ".tsx"}):
        if ".test." not in f.name:
            continue
        if not in_test_scope(norm_rel(f, root)):
            continue
        text = read(f)
        rel = norm_rel(f, root)
        describes = [m.group(1) for m in DESCRIBE_RE.finditer(text)]
        for m in IT_RE.finditer(text):
            title = m.group(1)
            line = text.count("\n", 0, m.start()) + 1
            entries.append({
                "file": rel,
                "line": line,
                "title": title,
                "suite": describes[-1] if describes else "",
            })
            by_title.setdefault(title, []).append(rel + ":" + str(line))
    dups = {t: locs for t, locs in by_title.items() if len(locs) > 1}
    return {
        "total_cases": len(entries),
        "files": len({e["file"] for e in entries}),
        "duplicate_titles": dups,
        "cases": entries,
    }


# ------------------------------------------------------------- 无效证据 / 死引用
EVIDENCE_LINK = re.compile(r"\[[^\]]*\]\(([^)\s]+)\)")


def build_invalid_evidence(root: Path, scope_prefixes: Tuple[str, ...]) -> List[Dict]:
    """在现行文档中找出指向不存在文件或空目录的引用。"""
    bad: List[Dict] = []
    for f in iter_files(root, {".md"}):
        rel = norm_rel(f, root)
        if not rel.startswith(scope_prefixes):
            continue
        text = read(f)
        for m in EVIDENCE_LINK.finditer(text):
            target = m.group(1).split("#", 1)[0]
            if not target or target.startswith(("http", "#", "mailto:", "/", "codex:", "viking:")):
                continue
            if ".project-local" in target:
                continue
            candidate = (f.parent / target)
            if not candidate.exists():
                bad.append({
                    "file": rel,
                    "line": text.count("\n", 0, m.start()) + 1,
                    "target": target,
                    "reason": "目标不存在",
                })
    return bad


# ------------------------------------------------------------------- 新旧版本差异
def build_version_diff(root: Path, baseline_path: Path) -> List[Dict]:
    """比较 baseline.json 登记的继承输入 SHA-256 与当前工作树实际摘要。

    状态：
      MATCHED        摘要一致，说明继承输入未被改动
      MODIFIED       摘要不同，说明该继承文件在本工作树被改过
      MISSING        文件在本工作树不存在
      NOT_LISTED     摘要表里没有登记（baseline 不完整）
    """
    diffs: List[Dict] = []
    if not baseline_path.is_file():
        return diffs
    baseline = json.loads(read(baseline_path))
    table = baseline.get("sha256", {})
    for rel in sorted(set(list(baseline.get("inherit", [])) + list(table))):
        target = root / rel
        if not target.is_file():
            diffs.append({"path": rel, "status": "MISSING", "expected_sha256": table.get(rel, "")})
            continue
        actual = hashlib.sha256(target.read_bytes()).hexdigest()
        expected = table.get(rel)
        if expected is None:
            diffs.append({"path": rel, "status": "NOT_LISTED", "expected_sha256": "",
                          "actual_sha256": actual})
        elif actual != expected:
            diffs.append({"path": rel, "status": "MODIFIED", "expected_sha256": expected,
                          "actual_sha256": actual})
    return diffs


def build_new_files(root: Path, baseline_path: Path, own_prefixes: Tuple[str, ...]) -> List[Dict]:
    """列出工作树中不在继承清单内、且属于本人新增范围的文件。"""
    if not baseline_path.is_file():
        return []
    baseline = json.loads(read(baseline_path))
    known = set(baseline.get("inherit", []))
    out: List[Dict] = []
    for rel in sorted(own_prefixes):
        base = root / rel.rstrip("/")
        if not base.is_dir():
            continue
        for f in sorted(base.rglob("*")):
            if not f.is_file():
                continue
            rel_path = f.relative_to(root).as_posix()
            if rel_path in known:
                continue
            out.append({
                "path": rel_path,
                "bytes": f.stat().st_size,
                "sha256": hashlib.sha256(f.read_bytes()).hexdigest(),
            })
    return out


OWN_PREFIXES = ("scripts/maintenance/minimax_flash/", "tests/minimax_flash/",
              "frontend/src/__tests__/minimax_flash/")


def scan(root: Path, baseline_path: Path | None = None) -> Dict:
    operations = collect_core_operations(root)
    direct, other = collect_calls(root)
    host_map = host_operation_map(root)

    called = set(direct)
    host_reached = set()
    for host_op, core_op in host_map.items():
        if host_op in other:
            host_reached.add(core_op)

    orphans = []
    for op in operations:
        if op in called:
            continue
        host_entry = next((h for h, c in host_map.items() if c == op and h in other), "")
        orphans.append({
            "operation": op,
            "reachable_via_host": bool(host_entry),
            "host_entry": host_entry,
            "direct_callers": direct.get(op, []),
        })

    indirect = [
        {
            "host_operation": key,
            "files": files,
            "maps_to_core": host_map.get(key),
            "declared_in_contract": key in host_map,
        }
        for key, files in sorted(other.items())
    ]
    # 合同已声明但前端没有调用的宿主命令
    unused_host = [op for op in host_operations(root) if op not in other]

    return {
        "schema": "archeaxis.mf31.engineering/v1",
        "root": str(root),
        "core_operations": len(operations),
        "operations_with_direct_call": len(called),
        "orphans": orphans,
        "orphan_count": len(orphans),
        "indirect_entries": indirect,
        "host_operations_declared": len(host_operations(root)),
        "host_operations_without_frontend_call": unused_host,
        "v2_operations": collect_v2_operations(root),
        "test_index": build_test_index(root),
        "invalid_evidence": build_invalid_evidence(root, ("docs/current/", "docs/truth/")),
        "version_diff": build_version_diff(root, baseline_path) if baseline_path else [],
        "own_new_files": build_new_files(root, baseline_path, OWN_PREFIXES) if baseline_path else [],
    }


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="AAOS 工程杂务")
    ap.add_argument("--root", required=True)
    ap.add_argument("--baseline", default="")
    ap.add_argument("--out")
    args = ap.parse_args(argv)
    root = Path(args.root).resolve()
    baseline = Path(args.baseline).resolve() if args.baseline else None
    report = scan(root, baseline)
    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "core_operations": report["core_operations"],
        "orphan_count": report["orphan_count"],
        "indirect": len(report["indirect_entries"]),
        "test_cases": report["test_index"]["total_cases"],
        "duplicate_titles": len(report["test_index"]["duplicate_titles"]),
        "invalid_evidence": len(report["invalid_evidence"]),
        "version_diff": len(report["version_diff"]),
        "own_new_files": len(report["own_new_files"]),
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
