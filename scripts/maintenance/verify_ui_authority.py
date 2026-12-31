"""Verify the sole current UI reference and production source routing; no runtime claims."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
REGISTRY = "docs/current/AAOS-UI-AUTHORITY.json"
BASE = "c367786f73b24e6843622601f8d027109e6ae30d"
LEGACY_TAR = "workspace/intake/20261221-ui-authority/dot/tide-liquid-r6.tar.xz"

def require(condition, detail):
    if not condition:
        raise ValueError(str(detail))

def local(root, name):
    require(isinstance(name, str) and name and not Path(name).is_absolute()
            and ".." not in Path(name).parts and "\\" not in name and ":" not in name, name)
    path = root / name
    require(path.resolve() == path and path.is_relative_to(root), name)
    require(path.is_file(), f"missing {name}")
    return path

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()

def exact(root, descriptor):
    path = local(root, descriptor["path"])
    require(path.stat().st_size == descriptor["bytes"] and digest(path) == descriptor["sha256"],
            f"reference fingerprint mismatch: {descriptor['path']}")
    return path

def has_static_side_effect_import(text, source):
    # Lex comments and quoted/template literals as whole units so a matching
    # string, commented-out import, or nested/dynamic import cannot qualify.
    tokens = list(re.finditer(
        r'''//[^\r\n]*|/\*[\s\S]*?\*/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|[A-Za-z_$][\w$]*|[^\s]''',
        text))
    depth = 0
    for i, tok in enumerate(tokens):
        value = tok.group()
        if value.startswith("//") or value.startswith("/*"):
            continue
        if value in ("(", "{", "["):
            depth += 1
        elif value in (")", "}", "]"):
            depth -= 1
        if value != "import" or depth != 0:
            continue
        if text[text.rfind("\n", 0, tok.start())+1:tok.start()].strip():
            continue
        next_token = next((t for t in tokens[i+1:] if not t.group().startswith(("//","/*"))), None)
        if next_token is None or next_token.group() not in ('"' + source + '"', "'" + source + "'"):
            continue
        end = text.find("\n", next_token.end())
        tail = text[next_token.end():len(text) if end < 0 else end]
        if re.fullmatch(r"\s*;?\s*(?://[^\r\n]*)?", tail):
            return True
    return False


def git_blob(path):
    raw = path.read_bytes()
    return hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()


# a67ba739 updated learning page labels after the external design inventory
# was frozen. Check both the live bytes and the exact archived representation.
PLACEMENT = "docs/current/AAOS-CAPABILITY-INTERFACE-PLACEMENT.json"
CATALOG = "frontend/src/spaces/capabilityTaskGroups.ts"
BASE_MAP = (876709, "aa00f1ec2bde95f9f6209a696307069e366b381bc2316ab9f9154107fa8f01e2")
LIVE_MAP = (877263, "6f79d31e4c4486f8ed01233139aec19783f7ad32ec2e0b74d0c013a47a07ae6e")
LEARNING_PAGES = {
    "P08": ("教学需求", "学习目标与资料", {
        "CAP-0060#2": "课程目标与先修",
        "CAP-0060#5": "新建/编辑明确教学需求",
        "UI-08": "教学需求",
    }),
    "P09": ("表达方案", "讲解方案与预览", {
        "CAP-0060#6": "表达方案候选/审阅",
        "BLUE-3": "增强新课提示词研究参考，不冒已接生成器",
        "UI-09": "表达方案审阅",
    }),
    "P10": ("交付与版本", "学习内容与版本", {
        "CAP-0060#7": "试学、登记、交付来源、版本和用途",
        "CAP-0060#12": "保存、迁出交付，P16导出资格",
        "BLUE-12": "试学、登记、交付来源、版本和用途",
        "UI-10": "交付与版本",
    }),
}


def verify_learning_presentation(root, item, index, manifest):
    nav = index["navigation"]
    current = nav["placement_catalog"]
    require(item["path"] == current["path"] == PLACEMENT
            and item["archive_id"] == "02" and item["member"] == "13 静态复排材料/work/map.json"
            and (item["bytes"], item["sha256"]) == BASE_MAP
            and (current["bytes"], current["sha256"]) == LIVE_MAP,
            "unreviewed historical or current placement identity")
    placement = read(exact(root, current))
    baseline = placement["canonical_source"]
    live = nav["current_canonical_source"]
    pins = manifest["baseline_design_audit"]["git_blob_identities"]
    require(baseline["path"] == live["path"] == CATALOG
            and {"path": CATALOG, "sha": baseline["git_blob"]} in pins,
            "historical capability source binding")
    # Revert only the reviewed 26 display strings for a digest comparison.
    # Preserve all other values, key order, row order, and trailing LF.
    count = 0
    for row in placement["entries"]:
        page = row["landingPage"]
        if page not in LEARNING_PAGES:
            continue
        old, new, contexts = LEARNING_PAGES[page]
        ident = row["id"]
        require(ident in contexts and row["navigationSecondary"] == f"学习内容与进阶编辑 / {new}",
                "unknown learning placement or navigation")
        row["navigationSecondary"] = f"手工教学 / {old}"
        row["displayContext"] = contexts[ident]
        count += 2
        if ident == "UI-" + page[1:]:
            for key in ("leafDisplay", "actualDirectoryAction"):
                require(row[key].count(new) == 1, "learning label missing")
                row[key] = row[key].replace(new, old)
                count += 1
    raw = (json.dumps(placement, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    require(count == 26 and (len(raw), hashlib.sha256(raw).hexdigest()) == BASE_MAP,
            "unreviewed change outside of 26 learning presentation values")


def verify_final_visual_delivery(root, index, info):
    """Check the owner-confirmed external reference inventory, not visual runtime."""
    ref = index["final_design_delivery"]
    require(ref["path"] == "docs/current/AAOS-SIDEGLASS-FINAL-DESIGN-MANIFEST.json"
            and ref["final_images"] == 230, "single final visual child index")
    manifest_path = exact(root, ref)
    raw = manifest_path.read_text(encoding="utf-8")
    # Derive the local parent prefix instead of embedding a machine path in
    # source; JSON doubles backslashes, so match its encoded form.
    private_root = json.dumps(str(root.resolve().parent.parent))[1:-1]
    private_fragments = ("libfile_fde3_", "/work" + "space/" + "scratch/", private_root)
    require(not any(fragment in raw for fragment in private_fragments),
            "private locator in public visual manifest")
    manifest = json.loads(raw)
    require(manifest["schema"] == "aaos.sideglass-final-design-manifest/v1"
            and manifest["authority"] == REGISTRY
            and manifest["decision"] == info["supersession"]
            and manifest["baseline_commit"] == BASE
            and manifest["role"] == "OWNER_CONFIRMED_CURRENT_VISUAL_REFERENCE_NOT_PRODUCT_ACCEPTANCE"
            and manifest["reference_status"] == "INDEPENDENT_ARCHIVE_INTEGRITY_VERIFIED",
            "final visual identity")
    h = lambda value: isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value)
    archives = manifest["archives"]
    require(len(archives) == len({item["id"] for item in archives}) == 2
            and all(h(a["sha256"]) and type(a["bytes"]) is int and a["bytes"] > 0 for a in archives)
            and len({a["sha256"] for a in archives}) == 2
            and all(a["members"] == a["verified_crc_members"]
                    and a["images"] == a["verified_sha_dimensions_main_images"] for a in archives)
            and {a["id"]:a["images"] for a in archives} == {"01":102,"02":128}, "two exact external archive identities")
    ids = {i["id"] for i in archives}
    def member_name(value):
        return (isinstance(value, str) and value and not value.startswith("/")
                and not any(x in value for x in (":", "\\", "\0", "\r", "\n"))
                and ".." not in value.split("/"))
    images = manifest["images"]
    require(manifest["final_images"] == len(images) ==
            len({(i["archive_id"], i["member"]) for i in images}) ==
            len({i["screen_id"] for i in images}) == len({i["sha256"] for i in images}) == 230, "230 distinct final visual members")
    require(all(i["archive_id"] in ids and member_name(i["member"])
                and h(i["sha256"]) and type(i["bytes"]) is int and i["bytes"] > 0
                and i["responsibility"] in {"GLOBAL", "GLOBAL-COLLAB", "Q", *(f"P{i:02d}" for i in range(1,23))}
                and (i["width"],i["height"]) in ((3200,1920),(3840,2160),(1920,1080))
                for i in images), "invalid final visual descriptor")
    require(Counter(i["archive_id"] for i in images) == Counter({"01":102,"02":128})
            and Counter((i["width"],i["height"]) for i in images)==Counter({(3200,1920):12,(3840,2160):90,(1920,1080):128}), "final design canvas and archive group counts")
    require(all(i["archive_id"] in ids and member_name(i["member"])
                and h(i["sha256"]) and type(i["bytes"]) is int and i["bytes"] > 0
                for i in manifest["source_entries"]), "invalid final source descriptor")
    sources=manifest["source_entries"]
    aux=manifest["auxiliary_raster_entries"]
    require(all(i["archive_id"] in ids and member_name(i["member"])
                and h(i["sha256"]) and type(i["bytes"]) is int and i["bytes"] > 0 for i in aux),
            "invalid auxiliary raster descriptor")
    all_members=images+sources+aux
    require(len({(i["archive_id"],i["member"]) for i in all_members}) == len(all_members) == 402
            and all(a["members"] == sum(x["archive_id"]==a["id"] for x in all_members)
                    and a["excluded_other_raster_members"] == sum(x["archive_id"]==a["id"] for x in aux)
                    for a in archives), "archive-member accounting")
    checks=manifest["second_archive_independent_source_checks"]
    require(checks["duplicate_audit_files_exact"]==8 and checks["frozen_git_snapshots_exact"]==6
            and checks["map_unique"]==535 and checks["map_csv_fields"]==18 and checks["map_csv_mismatch_count"]==0
            and checks["leaf_execution_qualified"]==0 and checks["loc535_exact"] and checks["plans230_exact"]
            and checks["family16_exact"] and checks["background_original_matches"], "independent second archive source check")
    equivalents=manifest["byte_identical_current_inputs"]
    expected={index["primary_source"]["approved_wallpaper"]["path"],index["navigation"]["placement_catalog"]["path"],
              *(i["path"] for i in index["reference_inputs"])}
    require(len(equivalents)==len(expected)==5 and {i["path"] for i in equivalents}==expected,
            "exact current equivalent material links")
    for item in equivalents:
        counterpart=next((i for i in all_members if i["archive_id"]==item["archive_id"] and i["member"]==item["member"]),None)
        require(counterpart and counterpart["sha256"]==item["sha256"] and counterpart["bytes"]==item["bytes"],
                "archive current material mismatch")
        if item["path"] == PLACEMENT:
            verify_learning_presentation(root, item, index, manifest)
        else:
            exact(root,item)
    a=manifest["baseline_design_audit"]
    require(a["capability_rows"] == 535 and a["fields_compared"] == 9 and a["capability_field_mismatches"] == 0
            and a["page_rows"] == 22 and a["page_fields_compared"] == 5 and a["page_field_mismatches"] == 0
            and a["missing_visual_references"] == 0
            and len(a["git_blob_identities"]) == len({i["path"] for i in a["git_blob_identities"]}) == 28
            and all(member_name(i["path"]) and re.fullmatch("[0-9a-f]{40}",i["sha"]) for i in a["git_blob_identities"])
            and h(a["receipt_sha256"]), "c367 design audit scope")
    require(set(manifest["history"]) == {"SUP-042","71","101"}, "historical visual selection boundaries")
    boundary = manifest["boundaries"]
    require(boundary["formal_pages"] == 22 and boundary["capability_entries"] == 535
            and boundary["runtime_or_visual_acceptance"] == "NOT_ASSERTED"
            and boundary["approved_wallpaper_sha256"] == info["visual_input_sha256"], "final reference qualification boundary")
    companion = manifest["companion"]
    require(companion["target_path"] == "frontend/src/assets/sideglass/qi-mascot-v1.png"
            and companion["original_approved_sha256"] == "bc55d0fd70709012bba1435dd421b22b04162a08dad11bdabded4358472d2254"
            and companion["appearance"] == "NEW_MASCOT_WITHOUT_RING_LOGO"
            and companion["display_name"] == "知知", "owner-selected mascot identity")
    require(companion["previous"]["commit"] == BASE
            and companion["previous"]["path"] == "frontend/src/assets/tide/qi.png"
            and companion["previous"]["git_blob"] == "558552f47e2352ee153c37afaabe314fbee4f6e7"
            and companion["previous"]["sha256"] == "c1ff62d2f641119631ab380272e99cbdd1257c1830e03708138fe2e1eae486e7"
            and companion["previous"]["role"] == "HISTORICAL_OLD_PORTRAIT_NOT_CURRENT_VISUAL_TARGET",
            "historical portrait recovery identity")
    settings = companion["settings"]
    require(settings["presentation"] == "INDEPENDENT_FLOATING_PANEL"
            and settings["display_modes"] == ["半身","全幅","收起形象"] and settings["close"] == "×"
            and settings["separate_route"] is False and settings["complex_settings_page"] is False,
            "companion three-option presentation contract")
    target = root / companion["target_path"]
    observed = companion.get("observed_asset")
    if observed:
        require(observed["path"] == companion["target_path"]
                and observed["sha256"] == companion["original_approved_sha256"], "observed mascot source identity")
        exact(root, observed)
        asset_status = "PRESENT_EXACT_SOURCE; BEHAVIOR_NOT_ASSERTED"
    elif target.exists():
        require(digest(local(root, companion["target_path"])) == companion["original_approved_sha256"],
                "unexpected mascot asset bytes")
        asset_status = "PRESENT_EXACT_UNREGISTERED; BEHAVIOR_NOT_ASSERTED"
    else:
        asset_status = "PENDING_IMPLEMENTATION"
    return {"reference_manifest_integrity":"PASS", "external_archive_identities":len(archives),
            "reference_image_descriptors":len(images), "external_bytes_rechecked_here":False,
            "mascot_asset_status":asset_status, "runtime_or_visual_acceptance":"NOT_ASSERTED"}


def verify_execution_scope(root, control, info):
    """Follow the selected overlay, including its inherited UI and desktop decisions."""
    current = control["owner_scope_current"]
    name = "owner_final_integration_20261230"
    ref = "#/execution_control/" + name
    execution = control["execution_control"][name]
    placement = control["execution_control"]["owner_ui_placement_20261229"]
    inherited = "#/execution_control/owner_ui_placement_20261229"
    scope = info["execution_scope"]
    require(current["latest_execution_overlay"] == "execution_control." + name
            and current["execution_state_ref"] == control["current_delivery_request"]["scope"] == ref
            and execution["previous"] == current["ui_rules_ref"] == inherited
            and placement["retired_by"] == ref
            and current["supersession"] == execution["execution_supersession"] == scope["decision"] == "SUP-054"
            and execution["authority"] == current["authority"] == scope["authority"]
            and execution["authority"].endswith("#owner-final-integration-20261230")
            and execution["phase_order"] == ["targeted_ui", "archive_and_sync", "remaining_gates"]
            and execution["progress_ref"] == control["active_progress"] + "#final-integration-20261230"
            and scope["retired_tasks"] == "ARCHIVE_ONLY", "current integration decision")
    require(placement["execution_supersession"] == scope["ui_rules"] == "SUP-053"
            and placement["authority"].endswith("#owner-ui-placement-20261229")
            and all(placement[k] == execution[k] for k in (
                "design", "supersession", "navigation_ref", "navigation_increment", "brand_source",
                "window_acceptance", "desktop_policy_ref", "tooling", "retired_tooling")),
            "inherited UI placement execution scope")
    policy = control["native_window_policy"]
    override = control["window_review_override"]
    require(current["window_acceptance_ref"] == "#/native_window_policy"
            and override["targets"] == execution["window_acceptance"] == "#/native_window_policy/acceptance_viewports"
            and scope["viewports"] == "docs/current/AAOS-ACTIVE-EXECUTION.json" + override["targets"]
            and override["supersession"] == "SUP-049" and override["restores"] == "SUP-043"
            and policy["acceptance_viewports"] == [
                {"mode": "default", "width": 1280, "height": 800},
                {"mode": "fullscreen", "width": 1920, "height": 1080}]
            and all(type(row[key]) is int for row in policy["acceptance_viewports"] for key in ("width", "height")),
            "only the two registered desktop clients")
    shell = current["sidebar_shell_override"]
    shell_registry = info["shell_override"]
    require(shell["decision"] == shell_registry["decision"] == "SUP-055"
            and shell["authority"] == shell_registry["authority"]
            and shell["qualification"] == shell_registry["qualification"] == "ISOLATED_CANDIDATE_NOT_ACCEPTED_NO_NEW_GRANT"
            and shell["orientation"] == policy["primary_navigation_orientation"] == "vertical_left"
            and shell["columns"] == policy["primary_navigation_columns"] == 1
            and shell_registry["active_pointer"] == "docs/current/AAOS-ACTIVE-EXECUTION.json" + policy["shell_override_ref"]
            and policy["shell_override_ref"] == "#/owner_scope_current/sidebar_shell_override", "candidate shell scope")
    document, anchor = shell["authority"].split("#")
    require(f'id="{anchor}"' in local(root, document).read_text(encoding="utf-8"), "candidate shell authority anchor")
    # Entry pages are read without the archived receipts. Do not let a stale
    # free-text exception silently add a viewport next to the correct pair.
    for path in ("PROJECT_CURRENT.md", "AGENTS.md", "AUTHORITY.md", control["handoff"]):
        text = local(root, path).read_text(encoding="utf-8")
        require("SUP-054" in text and "1280×800" in text and "1920×1080" in text
                and set(re.findall(r"(?<![0-9])(\d{3,4})\s*[×xX]\s*(\d{3,4})(?![0-9])", text))
                <= {("1280", "800"), ("1920", "1080")}, f"desktop scope in {path}")
    for path in (execution["authority"], placement["authority"], execution["progress_ref"]):
        document, anchor = path.split("#")
        require(f'id="{anchor}"' in local(root, document).read_text(encoding="utf-8"), path)


def verify(root=ROOT, reference_only=False, history=False):
    root = root.resolve()
    info = read(local(root, REGISTRY))
    control = read(local(root, "docs/current/AAOS-ACTIVE-EXECUTION.json"))
    contract = read(local(root, "config/product/UI_CONTRACT_V2.json"))
    design = contract["uiDesignAuthority"]
    require(info["schema"] == "aaos.ui-authority/v2" and info["supersession"] == "SUP-044"
            and info["version"] == "20261225-sideglass-owner", "not current Sideglass authority")
    require(control["ui_design_authority"] == design["registry"] == REGISTRY, "routing")
    selected = control["owner_scope_current"]["latest_execution_overlay"].split(".")[-1]
    require(design["decision"] == control["execution_control"][selected]["supersession"] == info["supersession"], "decision")
    require(control["execution_control"][selected]["design"] == REGISTRY, "execution design")
    for file in control["design_overlays"]:
        scope = read(local(root, file))["ui_design_scope"]
        require(scope["role"] == "reference_only" and scope["current"] == REGISTRY, file)
    index_path = local(root, info["source_index"])
    require(digest(index_path) == info["source_index_sha256"], "visual index fingerprint")
    index = read(index_path)
    require(index["schema"] == "aaos.visual-source-index/v1" and index["decision"] == "SUP-044"
            and index["baseline_commit"] == BASE, "visual input identity")
    require(index["primary_source"]["entry"] == info["entry"] == "frontend/src/main.tsx", "formal entry")
    source = index["primary_source"]
    require(index["primary_source"]["layout_style"] == contract["visualProjection"]["activeLayoutSource"], "layout routing")
    require(source["shell_override_style"] == contract["visualProjection"]["activeShellOverrideSource"]
            and contract["visualProjection"]["shellDecision"] == info["shell_override"]["decision"], "shell routing")
    require(source["approved_wallpaper"]["path"] == info["visual_input"]
            and source["approved_wallpaper"]["sha256"] == info["visual_input_sha256"]
            and source["approved_wallpaper"]["bytes"] == info["visual_input_bytes"], "visual input binding")
    wallpaper = exact(root, source["approved_wallpaper"])
    with wallpaper.open("rb") as file:
        header = file.read(24)
    require(header[:8] == b"\x89PNG\r\n\x1a\n" and header[12:16] == b"IHDR"
            and struct.unpack(">II", header[16:24]) ==
                (source["approved_wallpaper"]["width"], source["approved_wallpaper"]["height"]) == (1672, 941), "exact wallpaper dimensions")
    exact(root, source["existing_brand"])  # historical vector, retained unmodified
    for role, size in (("symbol", (639, 545)), ("lockup", (1772, 557)), ("app_icon", (639, 639))):
        png = exact(root, source["silver_brand"][role])
        with png.open("rb") as stream:
            header = stream.read(26)
        require(header[:8] == b"\x89PNG\r\n\x1a\n" and header[12:16] == b"IHDR"
                and struct.unpack(">II", header[16:24]) == size and header[25] == 6, f"silver brand {role}")
    final_delivery=verify_final_visual_delivery(root,index,info)
    for item in index["reference_inputs"]:
        require(item["role"] == "EXACT_OWNER_VISUAL_SOURCE_REFERENCE_ONLY_NOT_RUNTIME_IMPORT", "donor reference boundary")
        exact(root, item)
    require(len(index["reference_inputs"]) == len({v["path"] for v in index["reference_inputs"]}) == 3, "reference input count")
    require(index["navigation"]["daily"] == ["工作台","资料库","学习库","研究库","AI 库"]
            and index["navigation"]["global_read_only"] == ["协作"]
            and index["navigation"]["independent_tools"] == ["设置","知知"], "primary/global navigation")
    pages = index["navigation"]["page_responsibilities"]
    require([p["id"] for p in pages] == [f"P{i:02d}" for i in range(1, 23)], "22 page identities")
    placement = read(exact(root, index["navigation"]["placement_catalog"]))
    require(placement["schema"] == "aaos.capability-interface-placement/v1" and placement["baseline_commit"] == BASE, "placement identity")
    entries = placement["entries"]
    require(len(entries) == len({e["id"] for e in entries}) == 535, "535 unique capability positions")
    require(Counter(e["entryState"] for e in entries) == Counter({"SOURCE_REGISTERED":350,"PARTIAL":104,"NOT_EXECUTED":81}), "status distribution")
    require({e["landingPage"] for e in entries} == {"GLOBAL-COLLAB", *(p["id"] for p in pages)}, "coverage positions")
    require(len({(e["originalIndexArea"],e["originalIndexStep"]) for e in entries if e["entryState"]=="SOURCE_REGISTERED"})==38, "38 source groups")
    require(all(e["catalogRow"] in range(1,7) and e["actualLeafExecutionQualified"] is False for e in entries), "directory or execution claim")
    require(placement["coverage"]["currentP18FamilyDetailLinks"] == 186
            and placement["coverage"]["currentP17OnlyNoPerRowDetails"] == 327
            and placement["coverage"]["currentRowPageLinks"] == 21, "directory action boundaries")
    # SUP-048 extends the live router without mutating the selected reference
    # or changing a single one of its original capability destinations.
    base_pages = len(pages)
    increment = info.get("navigation_increment", {})
    require(increment.get("decision") == "SUP-048"
            and increment.get("page") == {"id": "P23", "label": "我的资源", "space": "my-assets"},
            "personal resource page identity")
    desktop = increment.get("desktop_policy", {})
    policy = control["native_window_policy"]
    execution = control["execution_control"][selected]
    # The current task inherits the two-window decision, not its old execution grant.
    window_scope = control["execution_control"]["owner_desktop_correction_20261228"]
    verify_execution_scope(root, control, info)
    require(execution.get("execution_supersession") == "SUP-054"
            and control["owner_scope_current"]["execution_state_ref"] == "#/execution_control/" + selected
            and execution.get("desktop_policy_ref") == "#/execution_control/owner_desktop_correction_20261228"
            and execution["authority"].endswith("#owner-final-integration-20261230")
            and execution["window_acceptance"] == window_scope["window_acceptance"]
            and execution["navigation_ref"] == window_scope["navigation_ref"]
            and execution["brand_source"] == window_scope["brand_source"]
            and execution["tooling"] == ["Codex", "Open Design"]
            and execution["retired_tooling"] == ["Rive", "OpenMotion"], "UI placement execution scope")
    require(desktop.get("decision") == policy.get("correction") == window_scope.get("execution_supersession") == "SUP-049"
            and desktop.get("window_scope") == policy["acceptance_decision"] == "SUP-043"
            and policy.get("primary_navigation_orientation") == desktop.get("primary_navigation_orientation") == "vertical_left"
            and policy.get("primary_navigation_columns") == desktop.get("primary_navigation_columns") == 1
            and "primary_navigation_rows" not in policy and "primary_rows" not in desktop
            and desktop.get("retired_forms") == "ARCHIVE_ONLY"
            and desktop["authority"] == window_scope["authority"] == policy.get("authority")
            and execution.get("navigation_increment") == increment["decision"]
            and policy.get("other_size_acceptance") == "RETIRED"
            and "recovery_review_20261227" not in policy, "current window and navigation decision")
    primary = ["工作台", "我的资源", "资料库", "学习库", "研究库", "AI库", "协作"]
    primary_ids = ["01", "23", "02", "06", "05", "13", "GLOBAL-COLLAB"]
    require(increment.get("desktop") == primary and increment.get("desktop_page_ids") == primary_ids
            and increment.get("secondary") == ["全部资源", "最近使用", "我的收藏", "我的集合", "智能视图"]
            and increment.get("mobile") == ["工作台", "我的资源", "资料库", "收集"]
            and increment.get("space_routes") == {"library": "02", "intake": "16", "exchange": "16"},
            "personal resource entry ordering")
    for key in ("mapping", "intake"):
        exact(root, increment[key])
    future = read(exact(root, increment["future"]))
    require(future["status"] == "PLANNED_NOT_INTEGRATED" and future["summary"]["total"] == 26
            and [item["id"] for item in future["items"]] == [f"F{i:02d}" for i in range(1, 27)]
            and all(item["landing_page"] in {"GLOBAL-COLLAB", *(p["id"] for p in pages)} for item in future["items"]),
            "future slots must retain their existing destinations")
    pages = [*pages, increment["page"]]
    old = info["previous_authority"]
    require(old["commit"] == BASE and old["decision"] == "SUP-042" and digest(local(root, old["path"])) == old["sha256"], "previous authority")
    legacy = read(local(root, old["path"]))
    require(legacy["version"] == old["version"] and legacy["sha256"] == old["entry_sha256"]
            and legacy["snapshot_sha256"] == old["snapshot_sha256"], "legacy identity preserved")
    archive = local(root, info["archive"])
    require(digest(archive)==info["archive_sha256"], "retirement index fingerprint")
    retired = read(archive)
    require(retired["base_commit"] == BASE and retired["retire_before_switch"][0]["path"] == LEGACY_TAR, "retirement record")
    local(root, info["intake"])
    result = {"version": info["version"], "reference_integrity":"PASS", "pages":len(pages), "baseline_pages":base_pages, "future_slots":26,
              "unique_discovery_entries":len(entries), "runtime_or_visual_acceptance":"NOT_ASSERTED",
              "final_visual_reference":final_delivery}
    if not reference_only:
        for key in ("entry","app","layout_style","router","workspace_rail"):
            local(root, source[key])
        main = local(root, source["entry"]).read_text(encoding="utf-8")
        entry_rel = str(Path(source["layout_style"]).relative_to(Path(source["entry"]).parent)).replace("\\","/")
        require(has_static_side_effect_import(main, "./"+entry_rel), "Sideglass css has no real static side-effect import in formal entry")
        shell_rel = str(Path(source["shell_override_style"]).relative_to(Path(source["entry"]).parent)).replace("\\", "/")
        require(has_static_side_effect_import(main, "./"+shell_rel), "candidate left shell CSS is not imported")
        canonical_catalog = index["navigation"]["current_canonical_source"]
        require(git_blob(local(root, canonical_catalog["path"])) == canonical_catalog["git_blob"],
                "formal capability source drift: re-audit and regenerate the placement projection")
        result["canonical_capability_source"] = "PASS_PINNED_SOURCE_BLOB; NOT_RUNTIME_QUALIFICATION"
        nav = local(root, source["router"]).read_text(encoding="utf-8")
        actual = re.findall(r'^\s*page\("(\d\d)",\s*"([^"]+)",\s*"[^"]+",\s*"([^"]+)"',nav,re.M)
        require([{"id":"P"+n,"label":label,"space":space} for n,label,space in actual] == pages, "formal route identity changed")
        daily = nav.split("export const UI_DAILY_ENTRY_POINTS:", 1)[-1].split("];", 1)[0]
        require(re.findall(r'label:\s*"([^"]+)",\s*pageId:\s*"(\d\d)"', daily)
                == list(zip(primary[:-1], primary_ids[:-1])), "live daily entry order")
        personal = local(root, "frontend/src/spaces/PersonalAssetsSpace.tsx").read_text(encoding="utf-8")
        require(re.findall(r'key:"\w+",label:"([^"]+)",icon:', personal) == increment["secondary"],
                "live resource rail order")
        phone = local(root, "mobile/app.js").read_text(encoding="utf-8")
        require("['home','工作台','home'],['resources','我的资源','resources'],['learn','资料库','book'],['collect','收集','tray']" in phone,
                "live local phone entry order")
        # The old transport is no longer current runnable material. Historical Git object remains restorable.
        require(not (root / LEGACY_TAR).exists(), "old visual transport still present in current tree; verify archived bytes before retiring")
        if (root / ".git").exists():
            tracked = subprocess.run(["git", "-C", str(root), "ls-files", "--error-unmatch", "--", LEGACY_TAR],
                                     capture_output=True, check=False)
            require(tracked.returncode == 1 and not tracked.stdout.strip(),
                    "old visual transport still tracked (including sparse checkout); retire exact indexed path")
        result["formal_source_routing"] = "PASS"
    else:
        result["formal_source_routing"] = "NOT_CHECKED_REFERENCE_ONLY"
    if history:
        require(subprocess.run(["git","-C",str(root),"merge-base","--is-ancestor",BASE,"HEAD"],check=False).returncode==0,"missing exact historical ancestor")
        proc=subprocess.Popen(["git","-C",str(root),"show",f"{BASE}:{LEGACY_TAR}"],stdout=subprocess.PIPE)
        h=hashlib.file_digest(proc.stdout,"sha256").hexdigest()
        proc.stdout.close()
        require(proc.wait()==0 and h==retired["retire_before_switch"][0]["sha256"], "historical transport fingerprint")
        result["historical_tar_recovery"]="PASS_EXACT_GIT_BYTES"
    return result

if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference-only",action="store_true",help="check exact inputs and routing contract, not actual new production source")
    parser.add_argument("--history",action="store_true",help="also read historical transport from exact Git ancestor")
    args=parser.parse_args()
    try:
        print(json.dumps(verify(reference_only=args.reference_only, history=args.history), ensure_ascii=False))
    except (OSError, ValueError, KeyError, TypeError, struct.error) as error:
        sys.exit(f"UNVERIFIED: {error}")
