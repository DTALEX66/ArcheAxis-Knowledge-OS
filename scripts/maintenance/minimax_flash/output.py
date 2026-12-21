"""Emit one new JSON receipt under this invocation's isolated artifacts."""
from __future__ import annotations

import json
import os
from pathlib import Path


def write_json(path: Path, data: object) -> None:
    run = os.environ.get("ARCHEAXIS_RUN_ROOT")
    if not run:
        raise ValueError("Use scripts/runtime/dev.py with a fresh run ID")
    artifacts = Path(run).resolve(strict=True) / "artifacts"
    path = Path(path)
    if not path.is_absolute():
        path = artifacts / path
    if (artifacts.resolve(strict=True) != artifacts or path.parent != artifacts
            or path.suffix != ".json" or ":" in path.name or path.resolve() != path):
        raise ValueError("Expected a new JSON file directly inside this run's artifacts")
    text = json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False)
    with path.open("x", encoding="utf-8", newline="\n") as stream:
        stream.write(text + "\n")
