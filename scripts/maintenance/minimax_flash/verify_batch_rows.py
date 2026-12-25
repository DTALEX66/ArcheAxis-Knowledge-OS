"""Check a frozen queue against its batch CSVs and static source citations.

Only the queue's named batches are inputs. The result records coordinate and
literal symbol checks, not runtime coverage, source identity or business PASS.
Run with python -m scripts.maintenance.minimax_flash.verify_batch_rows.
Old Tide citations require the exact SUP-042 historical checkout; the current Sideglass source does not attest them.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
from collections import Counter
from pathlib import Path, PureWindowsPath

RESULT_FIELDS = "key id level evidence action expected negative readback gap owner".split()
RISK_ORDER = ("UNVERIFIED", "BLOCKED", "PROTOTYPE", "HISTORICAL", "STATIC", "SYNTHETIC")
TIDE = ".project-local/archives/frontend-ui/current/src"
SEARCH_ROOTS = ("src-tauri/src", "frontend/src", "scripts", "crates", "docs/current", "docs/truth", TIDE)
SKIP = {"node_modules", "target", "dist", "build", "__pycache__"}
# Emitted citations include file:1-3, file:1,4, file:1/4, file:1(name),
# file::name/other and file::name:1. Do not infer a symbol from nearby prose.
NAME = r"[A-Za-z_$][\w$]*"
LOCATION = r"[-0-9]+(?:[,/][-0-9]+)*"
REF_RE = re.compile(
    r"(?P<file>(?:[A-Za-z]:)?[\w./\\$-]+\.(?:tsx?|rs|py|json|md|ya?ml|css|m?js|toml|part|html))"
    rf"(?:::(?P<names>{NAME}(?:/{NAME})*)(?::(?P<at>{LOCATION}))?"
    rf"|[:：](?P<lines>{LOCATION})(?:\((?P<name>{NAME})\)|::(?P<after>{NAME}))?)"
)
BAD_REFS = {"MISSING", "OUTSIDE_SCOPE", "AMBIGUOUS", "UNREADABLE", "STALE", "SYMBOL_MISMATCH"}


def read_rows(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle, strict=True)
        fields = reader.fieldnames or []
        if not fields or len(set(fields)) != len(fields):
            raise ValueError(f"{path.name}: missing or duplicate column names")
        rows = list(reader)
        if not rows or any(None in row or None in row.values() for row in rows):
            raise ValueError(f"{path.name}: empty table or malformed row")
        return rows


def read_queue(path: Path) -> dict[str, dict[str, str]]:
    batches: dict[str, dict[str, str]] = {}
    seen = set()
    for row in read_rows(path):
        batch, key, identity = (row.get(k, "") for k in ("batch", "key", "id"))
        if not re.fullmatch(r"[A-Z0-9]+(?:-[A-Z0-9]+)*-\d+", batch):
            raise ValueError("Invalid queue batch name")
        if not key.strip() or not identity.strip() or key in seen:
            raise ValueError(f"{batch}: empty or duplicate queue identity")
        batches.setdefault(batch, {})[key] = identity
        seen.add(key)
    return batches


def local(path: Path) -> bool:
    """Never follow a link or junction to read or search another tree."""
    try:
        return path.resolve() == path
    except (RuntimeError, OSError):
        return False


class Sources:
    def __init__(self, root: Path):
        self.root = root.resolve(strict=True)
        if not self.root.is_dir():
            raise ValueError("Expected a source directory")
        # Tide citations belong to the frozen SUP-042 source, never the new UI.
        # A stand-alone synthetic fixture without a registry retains its original semantics.
        registry = self.root / "docs/current/AAOS-UI-AUTHORITY.json"
        git_marker = self.root / ".git"
        # Missing registry in a real Git checkout (including sparse checkout) cannot
        # select the old prototype. Only standalone non-Git synthetic fixtures can.
        self.legacy_tide = not (git_marker.exists() or git_marker.is_symlink())
        if registry.exists() or registry.is_symlink():
            # Never read a registry reached through a link or junction.
            self.legacy_tide = False
            if local(registry) and registry.is_file():
                try:
                    info = json.loads(registry.read_text(encoding="utf-8"))
                    self.legacy_tide = isinstance(info, dict) and info.get("supersession") == "SUP-042"
                except (OSError, ValueError, TypeError):
                    self.legacy_tide = False
        self.files: dict[str, list[str]] = {}
        self.names: dict[str, list[str]] | None = None

    def _index_names(self) -> dict[str, list[str]]:
        # Basenames can be abbreviated in the producer's core_bridge.rs and
        # workspace.js citations. Search only source roots, never runtime data.
        names: dict[str, list[str]] = {}
        for prefix in SEARCH_ROOTS:
            if prefix == TIDE and not self.legacy_tide:
                continue
            base = self.root / prefix
            if not local(base):
                continue
            for folder, dirs, files in os.walk(base):
                directory = Path(folder)
                dirs[:] = [d for d in dirs if not d.startswith(".") and d not in SKIP
                           and not (directory / d).is_symlink() and local(directory / d)]
                for name in files:
                    rel = (directory / name).relative_to(self.root).as_posix()
                    names.setdefault(name, []).append(rel)
        return names

    def locate(self, raw: str) -> tuple[str | None, str | None]:
        name = raw.replace("\\", "/")
        if not name or PureWindowsPath(name).anchor or ":" in name or ".." in name.split("/"):
            return None, "OUTSIDE_SCOPE"
        name = Path(name).as_posix()
        if not self.legacy_tide and (name == TIDE or name.startswith(TIDE + "/")):
            return None, "OUTSIDE_SCOPE"
        parts = name.removeprefix(TIDE + "/").split("/")
        if any(part.startswith(".") or part in SKIP for part in parts):
            return None, "OUTSIDE_SCOPE"
        if "/" not in name and "/" not in raw.replace("\\", "/"):
            if self.names is None:
                self.names = self._index_names()
            matches = self.names.get(name, [])
            if (self.root / name).is_file():
                matches = [*matches, name]
            if len(matches) > 1:
                return None, "AMBIGUOUS"
            if matches:
                name = matches[0]
        # A wrong explicit path must never silently match another basename.
        path = self.root / name
        if name not in self.files:
            if not local(path):
                return None, "OUTSIDE_SCOPE"
            if not path.is_file():
                return None, "MISSING"
            try:
                self.files[name] = path.read_text(encoding="utf-8-sig").splitlines()
            except (OSError, UnicodeError):
                return None, "UNREADABLE"
        return name, None

    def check(self, raw: str, location: str, symbol: str) -> dict:
        ref = raw + ("::" + symbol if symbol else "") + (":" + location if location else "")
        path, error = self.locate(raw)
        result = {"ref": ref, "path": path}
        if error:
            return {**result, "status": error}
        lines = self.files[path]
        if location:
            if not re.fullmatch(r"[0-9]{1,9}(?:-[0-9]{1,9})?", location):
                return {**result, "status": "STALE"}
            start, _, end = location.partition("-")
            first, last = int(start), int(end or start)
            if not 1 <= first <= last <= len(lines):
                return {**result, "status": "STALE", "file_lines": len(lines)}
            if not symbol:
                return {**result, "status": "RANGE_ONLY"}
            lines = lines[first - 1:last]
        token = re.compile(rf"(?<![\w$]){re.escape(symbol)}(?![\w$])")
        found = any(token.search(line) for line in lines)
        return {**result, "status": "SYMBOL_MATCH" if found else "SYMBOL_MISMATCH"}

    def references(self, row: dict[str, str]) -> list[dict]:
        refs = []
        for field in ("evidence", "negative", "gap"):
            for match in REF_RE.finditer(row[field]):
                names = match["names"] or match["name"] or match["after"] or ""
                for location in re.split("[,/]", match["lines"] or match["at"] or ""):
                    for symbol in names.split("/"):
                        ref = self.check(match["file"], location, symbol)
                        refs.append({"field": field, **ref})
        return refs


def pick_rows(rows: list[dict[str, str]]) -> list[tuple[str, dict[str, str]]]:
    if not rows:
        return []

    def risk(row):
        text = row["negative"] + row["gap"]
        signals = sum(text.count(word) for word in ("无", "未", "缺", "失败", "拒", "错", "漂移", "失效"))
        return RISK_ORDER.index(row["level"]), -signals

    selected = [("首行", rows[0]), ("尾行", rows[-1]), ("风险最高", min(rows, key=risk))]
    picked = {}
    for label, row in selected:
        picked.setdefault(row["key"], (label, row))
    return list(picked.values())


def batch_rows(path: Path, expected: dict[str, str]) -> list[dict[str, str]]:
    if not local(path) or not path.is_file():
        raise ValueError(f"{path.name}: missing or linked batch file")
    rows = read_rows(path)
    if list(rows[0]) != RESULT_FIELDS:
        raise ValueError(f"{path.name}: invalid result columns")
    actual = {row["key"]: row["id"] for row in rows}
    if actual != expected or len(rows) != len(expected):
        raise ValueError(f"{path.name}: missing, unexpected, mismatched or duplicate row")
    for row in rows:
        if row["level"] not in RISK_ORDER or not all(v.strip() for v in row.values()):
            raise ValueError(f"{path.name}: invalid level or empty field for {row['key']}")
    return rows


def verify_batches(root: Path, queue: Path, artifacts: Path, all_rows: bool = False) -> dict:
    sources = Sources(root)
    plan = read_queue(queue)
    folder = artifacts.resolve(strict=True)
    if not folder.is_dir():
        raise ValueError("Expected an artifacts directory")
    batches = []
    problems = []
    errors = []
    counts = Counter()
    no_refs = 0
    for batch, expected in plan.items():
        try:
            rows = batch_rows(folder / (batch + ".csv"), expected)
        except (ValueError, OSError, csv.Error) as exc:
            errors.append({"batch": batch, "reason": str(exc)})
            continue
        checks = []
        picks = [("全部行", row) for row in rows] if all_rows else pick_rows(rows)
        for label, row in picks:
            refs = sources.references(row)
            if not refs:
                no_refs += 1
            for ref in refs:
                counts[ref["status"]] += 1
                if ref["status"] in BAD_REFS:
                    problems.append({"batch": batch, "key": row["key"], "pick": label, **ref})
            checks.append({"pick": label, "key": row["key"], "level": row["level"], "refs": refs})
        batches.append({"batch": batch, "rows": len(rows), "checks": checks})

    return {
        "schema": "archeaxis.mf31.verify-batch-rows/v2",
        "scope": "Explicit source lines and literal symbols in evidence, negative and gap only. "
                 "RANGE_ONLY means in bounds, not semantic verification. Empty refs are unverified.",
        "mode": "all" if all_rows else "sample",
        "expected_batches": len(plan),
        "expected_rows": sum(map(len, plan.values())),
        "batches": len(batches),
        "rows_checked": sum(b["rows"] for b in batches),
        "picks_checked": sum(len(b["checks"]) for b in batches),
        "picks_without_refs": no_refs,
        "refs_checked": sum(counts.values()),
        "status_counts": dict(counts),
        "batch_errors": errors,
        "problems": problems,
        "detail": batches,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--queue", required=True, type=Path)
    parser.add_argument("--artifacts", required=True, type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--all-rows", action="store_true")
    args = parser.parse_args(argv)
    try:
        report = verify_batches(args.root, args.queue, args.artifacts, args.all_rows)
        if args.out:
            from .output import write_json

            write_json(args.out, report)
            summary = {k: v for k, v in report.items() if k not in {"problems", "detail"}}
            print(json.dumps({**summary, "problems": len(report["problems"])}, ensure_ascii=False))
        else:
            print(json.dumps(report, ensure_ascii=False, indent=2))
    except (OSError, ValueError, csv.Error) as exc:
        parser.error(str(exc))
    if report["batch_errors"]:
        return 2
    return int(bool(report["problems"]) or not report["refs_checked"])


if __name__ == "__main__":
    raise SystemExit(main())
