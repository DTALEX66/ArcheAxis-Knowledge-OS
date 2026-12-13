"""The packaged client must resolve its adapters when launched outside a checkout."""

import json
import subprocess
import sys
from pathlib import Path

from scripts.release import stage_backend_runtime as stage

ROOT = Path(__file__).resolve().parents[1]


def test_exchange_is_a_runnable_bundled_resource(tmp_path):
    product = tmp_path / "AAOS"
    sources = stage.exchange_sources(ROOT)
    stage.stage_exchange_client(product, sources, [], None)
    app = product / "shared/exchange"
    for name, donor in sources.items():
        assert (app / name).read_bytes() == donor.read_bytes()
    resources = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))["bundle"]["resources"]
    assert "shared" in resources.values()
    assert '"%~dp0shared\\exchange" %*' in stage.write_launcher(product).read_text(encoding="utf-8")
    command = [sys.executable, "-I", "-B", str(app)]
    check = subprocess.run([*command, "--check-runtime"], cwd=tmp_path, capture_output=True, text=True, check=True)
    assert check.stdout.split() == [
        "affine", "anki", "anytype", "apple-notes", "appflowy", "bear", "bookstack", "capacities", "confluence",
        "craft", "dify", "docmost", "evernote", "fastgpt", "feishu", "git", "h5p-observation", "heptabase", "joplin",
        "logseq", "logseq-db", "maxkb", "notion", "obsidian",
        "onenote", "outline", "ragflow", "remnote", "roam", "siyuan", "tana", "trilium", "weknora", "wikijs", "yuque", "zotero",
    ]
    help_result = subprocess.run([*command, "exchange", "notion", "export", "--help"], cwd=tmp_path,
                                 capture_output=True, text=True, check=True)
    assert "--document" in help_result.stdout and "--output" in help_result.stdout


def test_registry_drives_staging_without_loading_unlisted_code(tmp_path):
    ingest = tmp_path / "scripts/ingest"
    ingest.mkdir(parents=True)
    (ingest / "exchange_formats.json").write_text('{"sample":"sample_exchange"}', encoding="utf-8")
    for name in ("sample_exchange", "unlisted"):
        (ingest / f"{name}.py").write_text("raise RuntimeError()", encoding="utf-8")
    sources = stage.exchange_sources(tmp_path)
    assert sources["scripts/ingest/sample_exchange.py"] == ingest / "sample_exchange.py"
    assert "scripts/ingest/unlisted.py" not in sources


def test_registry_rejects_ambiguous_and_unsafe_names(tmp_path):
    import pytest

    registry = tmp_path / "scripts/ingest/exchange_formats.json"
    registry.parent.mkdir(parents=True)
    for payload in ('{"a":"../a"}', '{"a":"b","a":"c"}', '{"a":1}', '[]', '{}'):
        registry.write_text(payload, encoding="utf-8")
        with pytest.raises(ValueError):
            stage.exchange_sources(tmp_path)


def test_knowledge_help_covers_bundled_file_adapters():
    import re

    help_text = (ROOT / "frontend/src/components/KnowledgeFileHelp.tsx").read_text(encoding="utf-8")
    rows = help_text.split("const formats = [", 1)[1].split("] as const", 1)[0]
    keys = re.findall(r'^\s*\[\s*"([a-z0-9-]+)"', rows, re.MULTILINE)
    registry = json.loads((ROOT / "scripts/ingest/exchange_formats.json").read_text(encoding="utf-8"))
    # H5P is a learning activity. Single Markdown / Canvas files use the original reader.
    assert len(set(keys)) == len(keys)
    assert set(keys) == (set(registry) - {"h5p-observation"}) | {"markdown", "canvas"}
