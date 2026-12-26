#!/usr/bin/env python3
"""G 领域：扩展归属、入口、退路、依赖版本与许可依据的可定位性检查。

只登记仓内现有依据，不给法律结论；不访问其他项目、不以文档代替授权。
用法:
  python audit_extensions.py --root <repo> --out artifacts/evidence/extensions.json
"""
from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path
from typing import Dict, List

SKIP_DIR_NAMES = {
    "node_modules", "target", "dist", "build", ".git", "__pycache__",
    ".pytest_cache", ".venv", "venv",
}

# 内置扩展根目录：每个扩展一个
EXTENSION_ROOTS = [
    ("deeptutor", "services/learning-providers/deeptutor"),
    ("openmaic", "services/learning-providers/openmaic"),
    ("python-workers", "services/python-workers"),
    ("desktop-app", "apps/desktop"),
    ("desktop-tauri", "desktop/src-tauri"),
]

MANIFEST_NAMES = ("package.json", "Cargo.toml", "pyproject.toml", "requirements.txt")
LICENSE_NAMES = ("LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING", "NOTICE", "NOTICE.md")
README_NAMES = ("README.md", "README.rst", "README.txt")

# 许可标识：只记录文件里出现的许可证名称，不做法律判断
LICENSE_MARKERS = [
    ("Apache-2.0", "Apache License"),
    ("MIT", "MIT License"),
    ("GPL", "GNU GENERAL PUBLIC LICENSE"),
    ("BSD", "Redistribution and use in source and binary forms"),
    ("ISC", "Permission to use, copy, modify, and/or distribute this software"),
    ("MPL", "Mozilla Public License"),
    ("LGPL", "GNU LESSER GENERAL PUBLIC LICENSE"),
    ("AGPL", "GNU AFFERO GENERAL PUBLIC LICENSE"),
    ("Unlicense", "This is free and unencumbered software released into the public domain"),
]


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def find_files(root: Path, rel: str, names: Sequence) -> List[str]:
    base = root / rel
    if not base.is_dir():
        return []
    out: List[str] = []
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIR_NAMES)
        for name in filenames:
            if name in names:
                out.append(str(Path(dirpath, name).relative_to(root)).replace("\\", "/"))
    return sorted(out)


def detect_license(paths: List[Path]) -> List[str]:
    found: List[str] = []
    for p in paths:
        text = read(p)[:4000]
        for ident, marker in LICENSE_MARKERS:
            if marker.lower() in text.lower() and ident not in found:
                found.append(ident)
    return found


def manifest_versions(root: Path, rel: str) -> List[Dict[str, str]]:
    out: List[Dict[str, str]] = []
    for rel_path in find_files(root, rel, MANIFEST_NAMES):
        p = root / rel_path
        text = read(p)
        version = ""
        m = re.search(r'"version"\s*:\s*"([^"]+)"', text)
        if m:
            version = m.group(1)
        if not version:
            m = re.search(r'(?m)^version\s*=\s*"([^"]+)"', text)
            if m:
                version = m.group(1)
        out.append({"manifest": rel_path, "version": version or "（未声明）"})
    return out


def entry_points(root: Path, rel: str) -> List[str]:
    """扩展在产品代码里的真实入口：谁用 import/路径引用了它。

    只认 import 语句与路径形式的引用，不认正文里出现名字。
    """
    hits: List[str] = []
    import_re = re.compile(
        r'(?:import|from|require|include|use)\s[^\n]{0,120}?' + re.escape(rel))
    # Rust 侧不经 import，而是靠 /api/v1/<ext>/... 路由接入
    route_re = re.compile(r'/api/v1/[a-z0-9_-]+/' + re.escape(rel.split("/")[-1]) + r'[/"\\s]')
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames
                       if d not in SKIP_DIR_NAMES and not d.startswith(".")
                       and d not in {"docs", "reports"}]
        for name in filenames:
            if not name.endswith((".ts", ".tsx", ".rs", ".py", ".mjs", ".json", ".toml", ".yaml", ".yml")):
                continue
            p = Path(dirpath, name)
            rel_path = str(p.relative_to(root)).replace("\\", "/")
            if rel_path.startswith(rel + "/"):
                continue
            text = read(p)
            if import_re.search(text) or route_re.search(text):
                hits.append(rel_path)
    return sorted(set(hits))


def scan(root: Path) -> Dict:
    rows: List[Dict] = []
    root_licenses = find_files(root, ".", LICENSE_NAMES)
    root_license_ids = detect_license([root / p for p in root_licenses])
    for name, rel in EXTENSION_ROOTS:
        base = root / rel
        if not base.is_dir():
            rows.append({
                "extension": name, "path": rel, "present": False,
                "manifest": [], "license_files": [], "license_ids": [],
                "readme": [], "entry_points": [],
                "note": "目录不存在，无法核对",
            })
            continue
        manifests = manifest_versions(root, rel)
        lic_files = find_files(root, rel, LICENSE_NAMES)
        lic_ids = detect_license([root / p for p in lic_files])
        readmes = find_files(root, rel, README_NAMES)
        rows.append({
            "extension": name,
            "path": rel,
            "present": True,
            "manifest": manifests,
            "license_files": lic_files,
            "license_ids": lic_ids,
            "readme": readmes,
            "entry_points": entry_points(root, rel),
            "note": "",
        })
    return {
        "schema": "archeaxis.mf31.extensions/v1",
        "root": str(root),
        "repo_license_files": root_licenses,
        "repo_license_ids": root_license_ids,
        "extensions": rows,
    }


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="G 领域扩展归属与许可可定位性检查")
    ap.add_argument("--root", required=True)
    ap.add_argument("--out")
    args = ap.parse_args(argv)
    root = Path(args.root).resolve()
    report = scan(root)
    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "repo_license_ids": report["repo_license_ids"],
        "extensions": [
            {
                "name": e["extension"],
                "manifest": len(e["manifest"]),
                "license_files": len(e["license_files"]),
                "license_ids": e["license_ids"],
                "entry_points": len(e["entry_points"]),
            }
            for e in report["extensions"]
        ],
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
