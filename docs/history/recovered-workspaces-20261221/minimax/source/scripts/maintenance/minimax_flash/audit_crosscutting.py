#!/usr/bin/env python3
"""AAOS 横向杂务批查（MINIMAX M3.1 FLASH）。

只做离线静态检查：不联网、不启动宿主、不写真实库。
默认只扫"现行产品代码"范围（product scope）；历史归档、第三方 upstream、
只读输入归档与本工具自身输出都被排除，避免把历史快照当现状。
每条发现给出准确路径、行号与片段，供主会话按图索骥。

用法:
  python audit_crosscutting.py --root <repo> --out artifacts/evidence/crosscutting.json
  python audit_crosscutting.py --root <repo> --scope all --rules dead-link,stale-line-ref --out ...
  python audit_crosscutting.py --root <repo> --rules test-name-mismatch --scope product
"""
from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path
from typing import Dict, Iterable, List

FRONTEND_EXT = {".ts", ".tsx"}
MARKDOWN_EXT = {".md", ".markdown"}
DOC_EXT = MARKDOWN_EXT | {".csv", ".yaml", ".yml", ".json"}

SKIP_DIR_NAMES = {
    ".git", "node_modules", "target", "dist", "build", "__pycache__",
    ".pytest_cache", "coverage", ".venv", "venv", ".worklab", ".idea",
}

# 现行产品范围：只对这些前缀下的文件做产品级判断
PRODUCT_PREFIXES = (
    "frontend/src/",
    "src-tauri/src/",
    "scripts/",
    "docs/current/",
    "docs/truth/",
    "contracts/",
    "shared/",
    "shared-contracts/",
    "packages/",
)
# 明确排除的历史 / 第三方 / 只读区
EXCLUDE_PREFIXES = (
    "docs/history/",
    "docs/authority/",
    ".project-local/",
    "services/learning-providers/deeptutor/upstream/",
    "services/learning-providers/deeptutor/legacy/",
    "inspiration_research/",
    "Inspiration-Research/",
    "scripts/maintenance/minimax_flash/",
)
ROOT_DOCS = {
    "README.md", "AGENTS.md", "AUTHORITY.md", "PROJECT_CURRENT.md", "CLAUDE.md",
    "SECURITY.md", "CHANGELOG.md", "GEMINI.md",
}

SEVERITY = {
    "dead-link": "P2",
    "external-run-ref": "P3",
    "stale-line-ref": "P2",
    "duplicate-dom-id": "P2",
    "empty-title": "P2",
    "missing-accessible-name": "P2",
    "missing-ui-state": "P3",
    "error-leak-risk": "P1",
    "inconsistent-date-format": "P3",
    "focus-return-missing": "P2",
    "test-name-mismatch": "P2",
    "legacy-term": "P2",
    "filename-case": "P1",
    "disabled-reason": "P3",
    "unit-format": "P3",
}

DOLLAR = chr(36)


def norm_rel(path: Path, root: Path) -> str:
    try:
        return path.relative_to(root).as_posix()
    except ValueError:
        return path.as_posix()


def in_scope(rel: str, scope: str, include_tests: bool) -> bool:
    if scope == "all":
        return True
    for pref in EXCLUDE_PREFIXES:
        if rel.startswith(pref):
            return False
    if rel.startswith(PRODUCT_PREFIXES):
        if not include_tests and ("/__tests__/" in rel or ".test." in rel):
            return False
        return True
    if rel.count("/") == 0 and rel in ROOT_DOCS:
        return True
    return False


def iter_files(root: Path, exts: Iterable[str], scope: str, include_tests: bool) -> List[Path]:
    ext_set = set(exts)
    out: List[Path] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIR_NAMES)
        for name in filenames:
            p = Path(dirpath) / name
            if p.suffix.lower() not in ext_set:
                continue
            if not in_scope(norm_rel(p, root), scope, include_tests):
                continue
            out.append(p)
    return sorted(out)


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def line_of(text: str, pos: int) -> int:
    return text.count("\n", 0, pos) + 1


def is_test_file(path: Path) -> bool:
    return ".test." in path.name or "__tests__" in path.parts


# ------------------------------------------------------------------ dead link
MD_LINK = re.compile(r"\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
LINK_SKIP = re.compile(r"^(https?:|mailto:|tel:|data:|#|viking:|ftp:|codex:|/)")


FENCE = re.compile(r"^(?: {0,3})(`{3,}|~{3,})", re.MULTILINE)
# 指向其他工作树运行根的链接在本树不可解析，单独归类，不算死链
RUN_ROOT_REF = re.compile(r"\.project-local/runs/")


def strip_code_fences(text: str) -> str:
    """把围栏代码块换成等长空白，保持行号不变。"""
    lines = text.split("\n")
    out = list(lines)
    fence_char = None
    for i, line in enumerate(lines):
        m = FENCE.match(line)
        if fence_char is None:
            if m:
                fence_char = m.group(1)[0]
                out[i] = " " * len(line)
            continue
        # 围栏内：整行涂白
        out[i] = " " * len(line)
        stripped = line.strip()
        if stripped.startswith(fence_char * 3):
            fence_char = None
    return "\n".join(out)


def rule_dead_link(root: Path, files: List[Path]) -> List[Dict]:
    found: List[Dict] = []
    for f in files:
        if f.suffix.lower() not in MARKDOWN_EXT:
            continue
        raw = read(f)
        text = strip_code_fences(raw)
        for m in MD_LINK.finditer(text):
            target = m.group(1).strip()
            if not target or LINK_SKIP.match(target):
                continue
            target = target.split("#", 1)[0].split("?", 1)[0]
            if not target:
                continue
            if target.startswith("<") and target.endswith(">"):
                target = target[1:-1]
            if (f.parent / target).exists():
                continue
            if RUN_ROOT_REF.search(target) or ".project-local" in target:
                found.append({
                    "rule": "external-run-ref",
                    "path": norm_rel(f, root),
                    "line": line_of(raw, m.start()),
                    "detail": "链接指向 .project-local 归档/运行产物，本树不可解析（非死链，需主会话核对）: " + target,
                    "snippet": m.group(0)[:200],
                })
                continue
            found.append({
                "rule": "dead-link",
                "path": norm_rel(f, root),
                "line": line_of(raw, m.start()),
                "detail": "链接目标不存在: " + target,
                "snippet": m.group(0)[:200],
            })
    return found


# --------------------------------------------------------------- stale line ref
LINE_REF = re.compile(r"([A-Za-z0-9_\-./\\]+\.(?:ts|tsx|rs|py|json|md|yaml|yml|css))[:：](\d{1,6})\b")


def rule_stale_line_ref(root: Path, files: List[Path]) -> List[Dict]:
    found: List[Dict] = []
    cache: Dict[str, List[str]] = {}
    for f in files:
        if f.suffix.lower() not in DOC_EXT:
            continue
        text = read(f)
        for m in LINE_REF.finditer(text):
            raw, num = m.group(1), int(m.group(2))
            target = raw.replace("\\", "/")
            if target.startswith("./"):
                target = target[2:]
            resolved = None
            for cand in (f.parent / target, root / target):
                try:
                    if cand.is_file():
                        resolved = cand
                        break
                except OSError:
                    continue
            if resolved is None:
                continue
            key = str(resolved)
            if key not in cache:
                cache[key] = read(resolved).splitlines()
            lines = cache[key]
            if num == 0 or num > len(lines):
                found.append({
                    "rule": "stale-line-ref",
                    "path": norm_rel(f, root),
                    "line": line_of(text, m.start()),
                    "detail": "引用 " + target + ":" + str(num) + " 超出文件范围（共 " + str(len(lines)) + " 行）",
                    "snippet": m.group(0),
                })
    return found


# --------------------------------------------------------------------- DOM/TSX
DOM_ID = re.compile(r"""\bid\s*=\s*["']([^"']+)["']""")
EMPTY_TITLE = re.compile(r"""\btitle\s*=\s*(["'])\s*\1""")
BUTTON_BLOCK = re.compile(r"<button\b([^>]*)>(.*?)</button>", re.IGNORECASE | re.DOTALL)
ERROR_RENDER = re.compile(r"\{\s*(?:String\()?([A-Za-z_$][\w$]*)(?:\.message|\.stack)\b")
DATE_FMT = re.compile(r"toLocale(?:Date|Time)String\(\s*(?:,\s*)?[\x60\"']([^\x60\"']{3,40})[\x60\"']")
DATE_FMT_ALT = re.compile(r"toLocale(?:Date|Time)String\(\s*\)")
DIALOG_USE = re.compile(r"<AaosDialog\b|<Dialog\b|<dialog\b", re.IGNORECASE)
DYNAMIC_ID = re.compile("[" + DOLLAR + "{}<>]")


def rule_duplicate_dom_id(root: Path, files: List[Path]) -> List[Dict]:
    found: List[Dict] = []
    for f in files:
        if f.suffix.lower() not in FRONTEND_EXT or is_test_file(f):
            continue
        text = read(f)
        seen: Dict[str, int] = {}
        for m in DOM_ID.finditer(text):
            ident = m.group(1)
            if DYNAMIC_ID.search(ident):
                continue
            ln = line_of(text, m.start())
            if ident in seen:
                found.append({
                    "rule": "duplicate-dom-id",
                    "path": norm_rel(f, root),
                    "line": ln,
                    "detail": "静态 id=" + ident + " 在本文件重复，首次在第 " + str(seen[ident]) + " 行",
                    "snippet": m.group(0),
                })
            else:
                seen[ident] = ln
    return found


def rule_empty_title(root: Path, files: List[Path]) -> List[Dict]:
    found: List[Dict] = []
    for f in files:
        if f.suffix.lower() not in FRONTEND_EXT or is_test_file(f):
            continue
        text = read(f)
        for m in EMPTY_TITLE.finditer(text):
            found.append({
                "rule": "empty-title",
                "path": norm_rel(f, root),
                "line": line_of(text, m.start()),
                "detail": "title 属性为空字符串",
                "snippet": m.group(0),
            })
    return found


def rule_missing_accessible_name(root: Path, files: List[Path]) -> List[Dict]:
    found: List[Dict] = []
    for f in files:
        if f.suffix.lower() not in FRONTEND_EXT or is_test_file(f):
            continue
        text = read(f)
        for m in BUTTON_BLOCK.finditer(text):
            attrs, inner = m.group(1), m.group(2)
            if "aria-label" in attrs or "aria-labelledby" in attrs or "title=" in attrs:
                continue
            plain = re.sub(r"\{[^{}]*\}", "", inner)
            plain = re.sub(r"<[^>]+>", "", plain).strip()
            if plain:
                continue
            if re.search(r"<[A-Z][\w.]*\b", inner):
                continue
            if re.search(r"\{\s*[^}]+\s*\}", inner):
                continue
            found.append({
                "rule": "missing-accessible-name",
                "path": norm_rel(f, root),
                "line": line_of(text, m.start()),
                "detail": "button 无可见文本且无 aria-label/aria-labelledby/title",
                "snippet": m.group(0)[:160],
            })
    return found


def rule_missing_ui_state(root: Path, files: List[Path]) -> List[Dict]:
    found: List[Dict] = []
    for f in files:
        if f.suffix.lower() not in FRONTEND_EXT or is_test_file(f):
            continue
        text = read(f)
        if not re.search(r"await\s+", text):
            continue
        if not re.search(r"useState|useReducer", text):
            continue
        low = text.lower()
        missing = []
        if not re.search(r"loading|pending|busy|skeleton|spinner|加载|正在", low):
            missing.append("loading")
        if not re.search(r"error|失败|错误|异常|reject|failed", low):
            missing.append("error")
        # 只报"既没有加载态也没有错误态"这一类确定缺口；单项缺失多为刻意设计
        if len(missing) >= 2:
            found.append({
                "rule": "missing-ui-state",
                "path": norm_rel(f, root),
                "line": 1,
                "detail": "含异步调用但同时缺少加载态与错误态: " + ",".join(missing),
                "snippet": "",
            })
    return found


CATCH_HEAD = re.compile(r"\bcatch\s*\(\s*([A-Za-z_$][\w$]*)\s*\)")
SANITIZER = re.compile(r"failureMessage|userErrorMessage|materialModelFailureMessage|modelTimeoutMessage|coreFailureReason")


def rule_error_leak(root: Path, files: List[Path]) -> List[Dict]:
    """只报 catch 之后未经脱敏函数就直接上屏的原始 error.message / error.stack。

    业务自造文案（自己写入的 message 字段）与已过 failureMessage 的文案不报。
    """
    found: List[Dict] = []
    for f in files:
        if f.suffix.lower() not in FRONTEND_EXT or is_test_file(f):
            continue
        text = read(f)
        lines = text.split("\n")
        for m in CATCH_HEAD.finditer(text):
            var = m.group(1)
            start = m.end()
            # catch 块到下一个右花括号为止
            end = text.find("}", start)
            body = text[start:end if end != -1 else len(text)]
            if SANITIZER.search(body):
                continue
            for sub in re.finditer(re.escape(var) + r"\.(message|stack)", body):
                abs_line = line_of(text, start + sub.start())
                found.append({
                    "rule": "error-leak-risk",
                    "path": norm_rel(f, root),
                    "line": abs_line,
                    "detail": "catch 之后直接使用 " + var + "." + sub.group(1) + "，未经 failureMessage/userErrorMessage 脱敏",
                    "snippet": lines[abs_line - 1].strip()[:180] if abs_line <= len(lines) else "",
                })
    return found


def rule_date_format(root: Path, files: List[Path]) -> List[Dict]:
    found: List[Dict] = []
    fmts: Dict[str, List[str]] = {}
    for f in files:
        if f.suffix.lower() not in FRONTEND_EXT or is_test_file(f):
            continue
        text = read(f)
        rel = norm_rel(f, root)
        for m in DATE_FMT.finditer(text):
            fmts.setdefault(m.group(1), []).append(rel)
        for _ in DATE_FMT_ALT.finditer(text):
            fmts.setdefault("<locale default>", []).append(rel)
    if len(fmts) > 1:
        for fmt, paths in fmts.items():
            found.append({
                "rule": "inconsistent-date-format",
                "path": paths[0],
                "line": 1,
                "detail": "日期格式混用：" + repr(fmt) + " 见 " + str(len(paths)) + " 处，全仓共 " + str(len(fmts)) + " 种写法",
                "snippet": fmt,
            })
    return found


def rule_focus_return(root: Path, files: List[Path]) -> List[Dict]:
    found: List[Dict] = []
    for f in files:
        if f.suffix.lower() not in FRONTEND_EXT or is_test_file(f):
            continue
        text = read(f)
        if not DIALOG_USE.search(text):
            continue
        if "onCloseAutoFocus" not in text:
            detail = "使用对话框但没有 onCloseAutoFocus，关闭后焦点去向未定义"
        elif ".focus()" not in text:
            detail = "有 onCloseAutoFocus 但未把焦点送回触发元素"
        else:
            continue
        m = DIALOG_USE.search(text)
        found.append({
            "rule": "focus-return-missing",
            "path": norm_rel(f, root),
            "line": line_of(text, m.start()) if m else 1,
            "detail": detail,
            "snippet": (m.group(0) if m else ""),
        })
    return found


# ------------------------------------------------------------------ 测试名核对
IT_TITLE = re.compile(r"\b(?:it|test)\s*\(\s*[\"'\x60]([^\"'\x60]{3,200})[\"'\x60]", re.IGNORECASE)
# Testing Library 的 await findBy/waitFor 找不到即抛出，同样构成断言
ASSERT = re.compile(r"\bexpect\s*\(|await\s+[\w.]*\s*(findBy|waitFor)|\.toThrow\b|\brejects\b", re.IGNORECASE)


def rule_test_name_mismatch(root: Path, files: List[Path]) -> List[Dict]:
    found: List[Dict] = []
    for f in files:
        if ".test." not in f.name:
            continue
        text = read(f)
        titles = list(IT_TITLE.finditer(text))
        for idx, m in enumerate(titles):
            start = m.start()
            end = titles[idx + 1].start() if idx + 1 < len(titles) else len(text)
            block = text[start:end]
            title = m.group(1)
            if not ASSERT.search(block):
                found.append({
                    "rule": "test-name-mismatch",
                    "path": norm_rel(f, root),
                    "line": line_of(text, start),
                    "detail": "用例 " + repr(title) + " 块内既无 expect(...) 也无 await findBy/waitFor，实际没有任何断言",
                    "snippet": title,
                })
    return found


try:
    from .audit_crosscutting_extra import EXTRA_RULES
except ImportError:  # 直接以脚本方式运行时
    import importlib.util as _ilu
    import os as _os
    _spec = _ilu.spec_from_file_location(
        "mf31_crosscutting_extra",
        _os.path.join(_os.path.dirname(_os.path.abspath(__file__)),
                      "audit_crosscutting_extra.py"))
    _mod = _ilu.module_from_spec(_spec)
    _spec.loader.exec_module(_mod)
    EXTRA_RULES = _mod.EXTRA_RULES

RULES = {
    "dead-link": (rule_dead_link, MARKDOWN_EXT),
    "external-run-ref": (rule_dead_link, MARKDOWN_EXT),
    "stale-line-ref": (rule_stale_line_ref, DOC_EXT),
    "duplicate-dom-id": (rule_duplicate_dom_id, FRONTEND_EXT),
    "empty-title": (rule_empty_title, FRONTEND_EXT),
    "missing-accessible-name": (rule_missing_accessible_name, FRONTEND_EXT),
    "missing-ui-state": (rule_missing_ui_state, FRONTEND_EXT),
    "error-leak-risk": (rule_error_leak, FRONTEND_EXT),
    "inconsistent-date-format": (rule_date_format, FRONTEND_EXT),
    "focus-return-missing": (rule_focus_return, FRONTEND_EXT),
    "test-name-mismatch": (rule_test_name_mismatch, FRONTEND_EXT),
}
RULES.update(EXTRA_RULES)
TEST_RULES = {"test-name-mismatch"}


def scan(root: Path, rules: List[str] | None = None, scope: str = "product", include_tests: bool = False) -> Dict:
    selected = list(rules) if rules else list(RULES)
    findings: List[Dict] = []
    scanned: Dict[str, int] = {}
    for name in selected:
        fn, exts = RULES[name]
        # 测试名核对必须能看到测试文件，其余规则默认只看产品源码
        want_tests = include_tests or name in TEST_RULES
        files = iter_files(root, exts, scope, want_tests)
        scanned[name] = len(files)
        findings.extend(fn(root, files))
    findings.sort(key=lambda d: (d["rule"], d["path"], d["line"]))
    counts: Dict[str, int] = {}
    for d in findings:
        counts[d["rule"]] = counts.get(d["rule"], 0) + 1
        d["severity"] = SEVERITY.get(d["rule"], "P3")
    return {
        "schema": "archeaxis.mf31.crosscutting/v1",
        "root": str(root),
        "scope": scope,
        "include_tests": include_tests,
        "rules": selected,
        "scanned_files": scanned,
        "counts": counts,
        "total": len(findings),
        "findings": findings,
    }


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="AAOS 横向杂务批查")
    ap.add_argument("--root", required=True)
    ap.add_argument("--out")
    ap.add_argument("--rules", default="")
    ap.add_argument("--scope", default="product", choices=["product", "all"])
    ap.add_argument("--include-tests", action="store_true")
    args = ap.parse_args(argv)
    root = Path(args.root).resolve()
    rules = [r.strip() for r in args.rules.split(",") if r.strip()] or None
    bad = [r for r in (rules or []) if r not in RULES]
    if bad:
        print("unknown rules: " + repr(bad) + "; available=" + repr(sorted(RULES)))
        return 2
    include_tests = args.include_tests or any(r in TEST_RULES for r in (rules or []))
    report = scan(root, rules, args.scope, include_tests)
    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"total": report["total"], "counts": report["counts"]}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
