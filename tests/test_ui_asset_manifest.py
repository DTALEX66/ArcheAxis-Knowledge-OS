"""The current UI asset manifest must describe the files that are actually on disk.

Until now nothing read that manifest, so it could keep certifying bytes an earlier round shipped -
the same disease as an unverified receipt. Every claim this test checks is recomputed from the file
it names, and the superseded list is checked the other way round: an asset the manifest says was
replaced must not still be imported by the product.
"""
from __future__ import annotations

import hashlib
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "docs" / "current" / "AAOS-UI-ASSET-MANIFEST-20261007.json"
THEME_SOURCE = ROOT / "frontend" / "src" / "design-system" / "theme.ts"
ASSET_IMPORT = re.compile(r'import\s+\w+\s+from\s+"(\.\./assets/[^"]+)"')


def manifest() -> dict[str, object]:
    return json.loads(MANIFEST.read_text(encoding="utf-8"))


def test_every_manifest_item_matches_the_file_it_names() -> None:
    data = manifest()
    items = data["items"]
    assert isinstance(items, list) and items, "the manifest lists no assets at all"
    drift = []
    for item in items:
        path = ROOT / item["path"]
        if not path.is_file():
            drift.append(f"{item['path']}: missing")
            continue
        blob = path.read_bytes()
        if len(blob) != item["bytes"]:
            drift.append(f"{item['path']}: {item['bytes']} bytes claimed, {len(blob)} present")
        if hashlib.sha256(blob).hexdigest() != item["sha256"]:
            drift.append(f"{item['path']}: sha256 does not match the file")
    assert not drift, drift


def test_the_theme_registry_imports_exactly_the_brand_assets_the_manifest_certifies() -> None:
    imports = {
        (THEME_SOURCE.parent / relative).resolve().relative_to(ROOT).as_posix()
        for relative in ASSET_IMPORT.findall(THEME_SOURCE.read_text(encoding="utf-8"))
    }
    theme_source = THEME_SOURCE.relative_to(ROOT).as_posix()
    certified = {
        item["path"] for item in manifest()["items"] if theme_source in item.get("referenced_by", [])
    }
    assert imports == certified, (sorted(imports), sorted(certified))


def test_silver_brand_and_earlier_vector_have_separate_traceable_sources() -> None:
    items = {item["path"]: item for item in manifest()["items"]}
    source = json.loads((MANIFEST.parent / "AAOS-VISUAL-SOURCE-INDEX.json").read_bytes())
    vector = source["primary_source"]["existing_brand"]
    mobile = json.loads((ROOT / "mobile/assets.manifest.json").read_bytes())["brand"]
    master = items[vector["path"]]
    for key in ("path", "sha256", "bytes"):
        assert master[key] == vector[key]
    assert master['status'] == 'HISTORICAL_ONLY'
    assert master["supersedes"]["status"] == "HISTORICAL_ONLY"
    assert master["supersedes"]["sha256"] != master["sha256"]
    for filename in ("AAOS-glass.png", "AAOS-glass-4K.png"):
        item = items["frontend/src/assets/brand/" + filename]
        assert item["source"] == vector["path"]
        assert item["source_sha256"] == vector["sha256"]
        with Image.open(ROOT / item["path"]) as image:
            assert list(image.size) == item["canvas"]
            assert image.mode == "RGBA"
    brand = source["primary_source"]["silver_brand"]
    assert brand["source_zip_sha256"] == manifest()["logo_master"]["sha256"]
    for kind, expected in (("lockup", (1772, 557)), ("symbol", (639, 545)), ("app_icon", (639, 639))):
        descriptor = brand[kind]
        item = items[descriptor["path"]]
        assert all(item[key] == descriptor[key] for key in ("bytes", "sha256"))
        with Image.open(ROOT / item["path"]) as image:
            assert image.size == expected and image.mode == "RGBA"
        if kind != "app_icon":
            assert item["source_sha256"] == brand["source_zip_sha256"]
            assert "frontend/src/design-system/theme.ts" in item["referenced_by"]
    for descriptor, published in ((brand["app_icon"], mobile), (brand["lockup"], mobile["render"])):
        assert all(published[key] == descriptor[key] for key in ("path", "bytes", "sha256"))
        assert published["media_type"] == "image/png"
    with Image.open(ROOT / brand["symbol"]["path"]) as symbol, Image.open(ROOT / brand["app_icon"]["path"]) as app:
        assert app.crop((0, 47, 639, 592)).tobytes() == symbol.tobytes()
        assert app.crop((0, 0, 639, 47)).getbbox() is None
        assert app.crop((0, 592, 639, 639)).getbbox() is None


def test_a_superseded_asset_is_not_still_referenced_by_the_product() -> None:
    """The manifest's own history claim is only honest if the replaced file really left the surface."""
    retired = [item["path"] for item in manifest().get("superseded", [])]
    assert retired, "the manifest records no superseded asset, so this check is guarding nothing"
    sources = list((ROOT / "frontend" / "src").rglob("*.ts*"))
    hits = [
        f"{path.name} still references {retired_path}"
        for retired_path in retired
        for path in sources
        if Path(retired_path).name in path.read_text(encoding="utf-8")
    ]
    assert not hits, hits


def test_the_logo_master_is_recorded_by_hash_because_the_file_is_not_repo_owned() -> None:
    """The owner archive stays external. Only selected members are application inputs."""
    master = manifest().get("logo_master")
    assert isinstance(master, dict), "the manifest does not say which master the marks were cut from"
    assert re.fullmatch(r"[0-9a-f]{64}", master["sha256"]), master
    assert master["bytes"] > 0 and master["emblem_master_canvas"][0] > 0


def test_native_icon_dimensions_and_all_ico_frames_match_current_png() -> None:
    items = {item["path"]: item for item in manifest()["items"]}
    png_path, ico_path, svg_path = ("src-tauri/icons/icon." + suffix for suffix in ("png", "ico", "svg"))
    with Image.open(ROOT / png_path) as source, Image.open(ROOT / ico_path) as icon:
        source.load()
        assert list(source.size) == items[png_path]["canvas"]
        frames = sorted(icon.ico.sizes())
        assert [list(size) for size in frames] == items[ico_path]["frames"]
        assert frames == [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
        for size in frames:
            actual = icon.ico.getimage(size).convert("RGBA")
            expected = source.convert("RGBA").resize(size, Image.Resampling.LANCZOS)
            assert ImageChops.difference(actual, expected).getbbox(alpha_only=False) is None, size
    vector = ET.parse(ROOT / svg_path).getroot()
    assert [int(vector.attrib[axis]) for axis in ("width", "height")] == items[svg_path]["canvas"]
