from pathlib import Path

import pytest

from scripts.ingest.wikijs_exchange import inspect_tree, parse_page, read_tree


def page(body="", *, published="true"):
    return f"""---
title: Editing
description: Tools
published: {published}
date: '2026-11-20T08:35:20.862Z'
tags:
  - user-guide
  - editing
editor: markdown
dateCreated: '2026-08-11T05:34:05.278Z'
---

{body}
""".encode()


def test_native_paths_metadata_and_explicit_local_references():
    tree = {
        "en/editors.md": page(),
        "en/editors/markdown.md": page(
            """[Related](/fr/editors#section)
[Missing](/missing)
[Outside](../../outside.txt)
![Screenshot](images/file%20manager.png =500x)
`![Code sample](images/none.png =10x10)`
[Web](https://example.com/image.png)
""",
            published="false",
        ),
        "en/editors/images/file manager.png": b"image",
        "fr/editors.md": page(),
    }
    item = inspect_tree(tree)["en/editors/markdown.md"]
    assert item["locale"] == "en"
    assert item["path"] == "editors/markdown"
    assert item["parent"] == "en/editors.md"
    assert item["links"] == ["fr/editors.md"]
    assert item["assets"] == [("en/editors/images/file manager.png", True)]
    assert item["unresolved"] == [
        {"target": "/missing", "reason": "not_in_selected_storage"},
        {"target": "../../outside.txt", "reason": "invalid_local_path"},
    ]
    assert item["frontmatter"]["published"] is False
    assert item["frontmatter"]["tags"] == ["user-guide", "editing"]
    assert item["frontmatter"]["dateCreated"] == "2026-08-11T05:34:05.278Z"
    assert "=500x" in item["body"]


@pytest.mark.parametrize(
    ("replacement", "message"),
    [
        (b"title: Editing\ntitle: other", "duplicate"),
        (b"title: &anchor Editing", "literal"),
        (b"title:\n  nested: Editing", "supports strings"),
    ],
)
def test_front_matter_rejects_ambiguous_metadata(replacement, message):
    with pytest.raises(ValueError, match=message):
        parse_page(page().replace(b"title: Editing", replacement))


def test_tree_preserves_file_bytes_and_checks_locale(tmp_path: Path):
    locale = tmp_path / "en"
    locale.mkdir()
    raw = page("Markdown").replace(b"\n", b"\r\n")
    (locale / "home.md").write_bytes(raw)
    (locale / "asset.bin").write_bytes(b"\x00\xff\r\n")
    assert read_tree(tmp_path) == {"en/asset.bin": b"\x00\xff\r\n", "en/home.md": raw}
    (tmp_path / "other.md").write_bytes(raw)
    with pytest.raises(ValueError, match="locale-prefixed"):
        read_tree(tmp_path)
