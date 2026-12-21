"""横向杂务的补充规则：旧术语、文件名大小写、禁用原因、单位格式。

与 audit_crosscutting.py 同风格：只做离线静态检查，每条给准确路径与行号。
被 audit_crosscutting.py 导入后一起注册。
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Dict, List

FRONTEND_EXT = {".ts", ".tsx"}

# 界面文案里不应出现的内部标识词。
# 产品术语表在 frontend/src/presentation/labels.ts（stateLabel 等）。
LEGACY_TERMS = [
    "DTO", "Rust", "SQLite", "Traceback", "TypeError", "ReferenceError",
    "SyntaxError", "HTTPError", "Exception",
]

# 明显是代码标识符而非界面文案的行，按这个排除
CODE_LINE = re.compile(
    r"(import\s|export\s|interface\s|type\s|const\s|let\s|function\s|class\s|"
    r"as const|keyof|Record<|implements|extends\s|type\s)")

DISABLED_BUTTON = re.compile(r"<button\b([^>]*)>", re.IGNORECASE)
IMPORT_SPEC = re.compile(r'(?:from|import)\s+["\']([^"\']+)["\']')
UNIT_PATTERN = re.compile(
    r"(\d[\d,.]*)\s*(GB|MB|KB|TB|ms|秒|分钟|小时|页|字|条|次)", re.IGNORECASE)

REASON_HINT = re.compile(r"因为|由于|请先|需要|尚未|无法|不能|未|先|缺少|不可")


def is_test_file(path: Path) -> bool:
    return ".test." in path.name or "__tests__" in path.parts


def norm_rel(path: Path, root: Path) -> str:
    try:
        return path.relative_to(root).as_posix()
    except ValueError:
        return path.as_posix()


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def rule_legacy_term(root: Path, files: List[Path]) -> List[Dict]:
    """界面文案里出现内部标识词。

    判据收紧到"真正会显示给用户的文案"：
      - 只看 .tsx 的 JSX 文本节点与中文串字面量；
      - 排除注释行、生成文件（generated/）与资源目录里的说明文字；
      - 排除类型/导入/键名等代码位置。
    """
    found: List[Dict] = []
    for f in files:
        if f.suffix.lower() != ".tsx" or is_test_file(f):
            continue
        if "/generated/" in f.as_posix() or "/api/" in f.as_posix():
            continue
        text = read(f)
        for idx, raw in enumerate(text.split("\n")):
            stripped = raw.strip()
            if not stripped or stripped.startswith("//") or stripped.startswith("*"):
                continue
            if CODE_LINE.search(raw):
                continue
            # 只在中文字符串字面量或 JSX 文本里找
            cn = re.search(r"[\x4e00-\x9fff]", raw)
            jsx_text = stripped.startswith(">") or re.search(r">[^<>]*[\x4e00-\x9fff]", raw)
            if not (cn or jsx_text):
                continue
            for term in LEGACY_TERMS:
                if not re.search(r"(?<![A-Za-z0-9_])" + re.escape(term) + r"(?![A-Za-z0-9_])", raw):
                    continue
                found.append({
                    "rule": "legacy-term",
                    "path": norm_rel(f, root),
                    "line": idx + 1,
                    "detail": "界面文案里出现内部标识词 " + term
                              + "，应改用产品术语表的中文说法",
                    "snippet": stripped[:180],
                })
                break
    return found


def rule_filename_case(root: Path, files: List[Path]) -> List[Dict]:
    """import 路径的大小写与真实文件名不一致（Windows 不报错，Linux 会失败）。"""
    found: List[Dict] = []
    seen = set()
    for f in files:
        if f.suffix.lower() not in FRONTEND_EXT or is_test_file(f):
            continue
        text = read(f)
        for m in IMPORT_SPEC.finditer(text):
            spec = m.group(1)
            if not spec.startswith("."):
                continue
            if (f.parent / spec).resolve().is_file():
                continue
            parts = spec.split("/")
            probe = f.parent
            actual: List[str] = []
            broken = False
            for part in parts:
                if part in ("", "."):
                    continue
                if part == "..":
                    probe = probe.parent
                    continue
                if not probe.is_dir():
                    broken = True
                    break
                match = next((c for c in sorted(probe.iterdir())
                              if c.name.lower() == part.lower()), None)
                if match is None:
                    broken = True
                    break
                actual.append(match.name)
                probe = match
            if broken or not actual:
                continue
            wanted = "/".join(p for p in parts if p not in ("", ".", ".."))
            got = "/".join(actual)
            if wanted == got:
                continue
            key = (norm_rel(f, root), spec)
            if key in seen:
                continue
            seen.add(key)
            found.append({
                "rule": "filename-case",
                "path": norm_rel(f, root),
                "line": text.count("\n", 0, m.start()) + 1,
                "detail": "导入路径大小写与真实文件不一致: " + spec + " → 实际 " + got,
                "snippet": m.group(0)[:160],
            })
    return found


# 取出 disabled={...} 里的完整表达式（花括号可能嵌套，用深度计数）
DISABLED_EXPR = re.compile(r"disabled\s*=\s*\{")
# 这些禁用条件属于"操作进行中 / 已有变更 / 视图限制"，用户不需要被解释。
TRANSIENT_WORDS = (
    "busy", "pending", "saving", "loading", "unchanged", "locked", "lock.current",
    "exportLock", "addingMedia", "readonly", "disabled", "inFlight", "submitting",
    "paused", "reading", "resolving", "running", "streaming", "journalPending",
    "blocked.current", "savingRef", "saving.current",
)
# 真正需要解释的：因数据缺失、能力未开通、尚未选择内容而禁用。
NEEDS_EXPLANATION = (
    "?", "&&", "||", "length", "null", "undefined", "hasNo", "noModel",
    "missing", "notReady", "canAdd", "allowed", "eligible", "!", "empty",
)


def disabled_expression(attrs: str) -> str:
    """取 disabled={...} 内的表达式文本（支持一层嵌套）。"""
    m = DISABLED_EXPR.search(attrs)
    if not m:
        return ""
    start = m.end()
    depth = 1
    out = []
    i = start
    while i < len(attrs) and depth > 0:
        ch = attrs[i]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                break
        out.append(ch)
        i += 1
    return "".join(out)


def is_transient_disable(expr: str) -> bool:
    """只看单个状态量（busy/locked/...），不含条件组合。"""
    stripped = expr.strip()
    if any(op in stripped for op in ("||", "&&", "?", ":")):
        return False
    return any(word in stripped for word in TRANSIENT_WORDS) or bool(
        re.match(r"^[A-Za-z_$][\w$.]*\s*(<=|>=|<|>)\s*[\d.]+$", stripped))


def rule_disabled_reason(root: Path, files: List[Path]) -> List[Dict]:
    """因数据/能力缺失而禁用的按钮，附近应有原因说明。

    排除"操作进行中"这类瞬时禁用——那种禁用不需要向用户解释。
    """
    found: List[Dict] = []
    for f in files:
        if f.suffix.lower() not in FRONTEND_EXT or is_test_file(f):
            continue
        lines = read(f).split("\n")
        for idx, raw in enumerate(lines):
            m = DISABLED_BUTTON.search(raw)
            if not m or "disabled" not in m.group(1):
                continue
            attrs = m.group(1)
            if "title=" in attrs or "aria-describedby" in attrs or "aria-disabled" in attrs:
                continue
            expr = disabled_expression(attrs)
            if not expr:
                continue
            # 视图边界类（如缩放已达上限）不需要解释
            if re.match(r"^[A-Za-z_$][\w$.]*\s*(<=|>=|<|>)\s*[\d.]+$", expr.strip()):
                continue
            # 组合表达式里若每一项都是瞬时状态量，同样不需要解释
            parts = [p.strip() for p in re.split(r"\|\||&&", expr) if p.strip()]
            if parts and all(is_transient_disable(p) for p in parts):
                continue
            if is_transient_disable(expr):
                continue
            # 只有含"数据/能力缺失"类条件的组合才需要看是否有原因说明
            if not any(token in expr for token in NEEDS_EXPLANATION):
                continue
            window = "\n".join(lines[max(0, idx - 6): idx + 7])
            if REASON_HINT.search(window):
                continue
            found.append({
                "rule": "disabled-reason",
                "path": norm_rel(f, root),
                "line": idx + 1,
                "detail": "按钮因数据/能力缺失而禁用，但附近没有说明原因，也没有 title/aria-describedby",
                "snippet": raw.strip()[:180],
            })
    return found


def rule_unit_format(root: Path, files: List[Path]) -> List[Dict]:
    """同一个数值+同一个单位出现多种写法（如 300字 与 300 字）。

    不同数值的同单位写法不算冲突（"1024 字" 与 "300 字" 是正常的多处阈值）。
    """
    found: List[Dict] = []
    # key: (数值归一, 单位小写) -> {写法: [位置]}
    forms: Dict[tuple, Dict[str, List[str]]] = {}
    for f in files:
        if f.suffix.lower() not in FRONTEND_EXT or is_test_file(f):
            continue
        text = read(f)
        rel = norm_rel(f, root)
        for m in UNIT_PATTERN.finditer(text):
            number = m.group(1).replace(",", "")
            unit = m.group(2).lower()
            form = m.group(0)
            slot = forms.setdefault((number, unit), {})
            slot.setdefault(form, []).append(
                rel + ":" + str(text.count("\n", 0, m.start()) + 1))
    for (number, unit), slot in sorted(forms.items()):
        if len(slot) < 2:
            continue
        first_form = sorted(slot)[0]
        first_at = slot[first_form][0]
        found.append({
            "rule": "unit-format",
            "path": first_at.split(":")[0],
            "line": int(first_at.split(":")[1]),
            "detail": "数值 " + number + " 与单位 " + unit + " 存在多种写法: "
                      + "、".join(sorted(slot)),
            "snippet": "；".join(sorted(slot)),
        })
    return found


EXTRA_RULES = {
    "legacy-term": (rule_legacy_term, FRONTEND_EXT),
    "filename-case": (rule_filename_case, FRONTEND_EXT),
    "disabled-reason": (rule_disabled_reason, FRONTEND_EXT),
    "unit-format": (rule_unit_format, FRONTEND_EXT),
}
