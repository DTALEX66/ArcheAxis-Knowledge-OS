"""The active UI source may not drift back to a retired prototype."""
import json
from pathlib import Path
import shutil
import tempfile
import unittest

from scripts.maintenance.verify_ui_authority import ROOT, REGISTRY, verify


class SideglassAuthorityTest(unittest.TestCase):
    def test_current_reference_and_formal_paths(self):
        result = verify()
        self.assertEqual(result["reference_integrity"], "PASS")
        self.assertEqual(result["formal_source_routing"], "PASS")
        self.assertEqual(result["unique_discovery_entries"], 535)
        self.assertEqual(result["baseline_pages"], 22)
        self.assertEqual(result["pages"], 23)
        self.assertEqual(result["future_slots"], 26)
        self.assertEqual(result["runtime_or_visual_acceptance"], "NOT_ASSERTED")

    def test_execution_rejects_retired_overlay_extra_client_and_stale_entry(self):
        from unittest.mock import patch

        from scripts.maintenance.verify_ui_authority import verify_execution_scope

        control = json.loads((ROOT / "docs/current/AAOS-ACTIVE-EXECUTION.json").read_text(encoding="utf-8"))
        info = json.loads((ROOT / REGISTRY).read_text(encoding="utf-8"))
        verify_execution_scope(ROOT, control, info)
        retired = "execution_control.owner_ui_placement_20261229"
        with (
            patch.dict(control["owner_scope_current"], latest_execution_overlay=retired),
            self.assertRaisesRegex(ValueError, "current integration decision"),
        ):
            verify_execution_scope(ROOT, control, info)
        windows = control["native_window_policy"]["acceptance_viewports"]
        with (
            patch.dict(control["native_window_policy"], acceptance_viewports=[*windows, dict(windows[0])]),
            self.assertRaisesRegex(ValueError, "two registered desktop clients"),
        ):
            verify_execution_scope(ROOT, control, info)
        original = Path.read_text

        def extra_requirement(path, *args, **kwargs):
            text = original(path, *args, **kwargs)
            if path.name == "PROJECT_CURRENT.md":
                return text + "额外验收 " + str(windows[0]["width"] + 1) + "×800。"
            return text

        with (
            patch.object(Path, "read_text", extra_requirement),
            self.assertRaisesRegex(ValueError, "desktop scope in PROJECT_CURRENT"),
        ):
            verify_execution_scope(ROOT, control, info)

    def test_predecessor_is_rejected(self):
        info = json.loads((ROOT / REGISTRY).read_text(encoding="utf-8"))
        with tempfile.TemporaryDirectory() as folder:
            target_root = Path(folder)
            for name in [REGISTRY, "docs/current/AAOS-ACTIVE-EXECUTION.json", "config/product/UI_CONTRACT_V2.json"]:
                target = target_root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            info["supersession"] = "SUP-042"
            (target_root / REGISTRY).write_text(json.dumps(info), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "not current Sideglass authority"):
                verify(target_root, reference_only=True)

    def test_changed_reference_index_is_rejected(self):
        info = json.loads((ROOT / REGISTRY).read_text(encoding="utf-8"))
        control = json.loads((ROOT / "docs/current/AAOS-ACTIVE-EXECUTION.json").read_text(encoding="utf-8"))
        with tempfile.TemporaryDirectory() as folder:
            target_root = Path(folder)
            for name in [REGISTRY, "docs/current/AAOS-ACTIVE-EXECUTION.json", "config/product/UI_CONTRACT_V2.json",
                         *control["design_overlays"], info["source_index"]]:
                target = target_root / name
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / name, target)
            path = target_root / info["source_index"]
            path.write_bytes(path.read_bytes() + b" ")
            with self.assertRaisesRegex(ValueError, "visual index fingerprint"):
                verify(target_root, reference_only=True)


class FinalVisualIndexTest(unittest.TestCase):
    def test_owner_confirmed_reference_inventory_is_not_runtime(self):
        from scripts.maintenance.verify_ui_authority import verify
        result = verify(reference_only=True)["final_visual_reference"]
        self.assertEqual(result["reference_manifest_integrity"], "PASS")
        self.assertEqual(result["external_archive_identities"], 2)
        self.assertEqual(result["reference_image_descriptors"], 230)
        self.assertFalse(result["external_bytes_rechecked_here"])
        self.assertEqual(result["runtime_or_visual_acceptance"], "NOT_ASSERTED")

    def test_final_visual_inventory_rejects_missing_and_duplicate_rows(self):
        import hashlib
        from scripts.maintenance.verify_ui_authority import verify_final_visual_delivery
        info = json.loads((ROOT / REGISTRY).read_text(encoding="utf-8"))
        index = json.loads((ROOT / info["source_index"]).read_text(encoding="utf-8"))
        ref = index["final_design_delivery"]
        manifest = json.loads((ROOT / ref["path"]).read_text(encoding="utf-8"))
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            dest = root/ref["path"]
            dest.parent.mkdir(parents=True)
            for item in manifest["byte_identical_current_inputs"]:
                src=ROOT/item["path"]
                dst=root/item["path"];dst.parent.mkdir(parents=True,exist_ok=True)
                shutil.copyfile(src,dst)
            cases = []
            fewer = json.loads(json.dumps(manifest))
            fewer["images"].pop()
            cases.append((fewer, "230 distinct"))
            duplicate = json.loads(json.dumps(manifest))
            duplicate["images"][1] = duplicate["images"][0]
            cases.append((duplicate, "230 distinct"))
            private = json.loads(json.dumps(manifest))
            private["images"][0]["member"] = "libfile_fde3_private"
            cases.append((private,"private locator"))
            bad_name = json.loads(json.dumps(manifest))
            bad_name["images"][0]["member"] = "../outside.png"
            cases.append((bad_name,"invalid final visual descriptor"))
            expanded=json.loads(json.dumps(manifest))
            expanded["companion"]["settings"]["display_modes"].append("额外选项")
            cases.append((expanded,"companion three-option"))
            for obj, expected in cases:
                with self.subTest(expected=expected):
                    content=json.dumps(obj,ensure_ascii=False).encode("utf-8")
                    dest.write_bytes(content)
                    ref["bytes"]=len(content)
                    ref["sha256"]=hashlib.sha256(content).hexdigest()
                    with self.assertRaisesRegex(ValueError,expected):
                        verify_final_visual_delivery(root,index,info)
