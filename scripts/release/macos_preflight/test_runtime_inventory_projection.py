"""Synthetic projection tests. No native signing, runtime build or seal."""
import copy
import json
import platform
import tempfile
import unittest
from pathlib import Path

import plan_runtime_inventory as projection
import verify_macos_prestage as prestage


class RuntimeInventoryProjection(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()
        self.target = "x86_64-apple-darwin"
        self.routes = (
            Path(__file__).resolve().parents[3] / "services/python-workers/routes.json"
        ).read_bytes()
        rows = json.loads(self.routes)["routes"]
        for rel in (
            prestage.native_paths(self.target)
            + [prestage.PYTHON, "workers/transport/text_ndjson.py", "shared/learning_scheduler.py"]
            + ["workers/" + value[0] for value in rows.values()]
        ):
            path = self.root / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"synthetic bytes")
        (self.root / "workers/routes.json").write_bytes(self.routes)
        # Real framework aliases are separately checked by the existing scanner;
        # the mapping must never turn them into regular Host digest members.
        (self.root / prestage.FW / "Versions/Current").symlink_to("3.12")
        self.plan = {
            "schema": "archeaxis.macos-prestage-plan/v1",
            "source_commit": "1" * 40,
            "source_tree": "2" * 40,
            "target": self.target,
            "framework_team": "A" * 10,
            "native_team": "B" * 10,
            "members": prestage.scan(self.root, self.target),
        }

    def tearDown(self):
        self.tmp.cleanup()

    def test_actual_route_shape_and_exact_layout_projection(self):
        result = projection._project_plan(self.plan, self.routes)
        self.assertEqual(result["status"], "UNVERIFIED_PROJECTION_ONLY")
        self.assertEqual(result["mapping"]["route_count"], 18)
        rows = {r["stage_path"]: r for r in result["mapping"]["regular_members"]}
        self.assertEqual(
            rows["native/archeaxis-api-" + self.target]["proposed_contents_path"],
            "MacOS/archeaxis-api",
        )
        self.assertEqual(
            rows["native/aaos-posix-supervisor-" + self.target]["proposed_contents_path"],
            "MacOS/aaos-posix-supervisor",
        )
        self.assertEqual(rows[prestage.PYTHON]["proposed_contents_path"], prestage.PYTHON)
        self.assertEqual(
            rows["workers/routes.json"]["proposed_contents_path"], "Resources/workers/routes.json"
        )
        self.assertEqual(
            rows["shared/learning_scheduler.py"]["proposed_contents_path"],
            "Resources/shared/learning_scheduler.py",
        )
        alias = prestage.FW + "/Versions/Current"
        self.assertNotIn(alias, rows)
        self.assertEqual(
            result["mapping"]["framework_aliases_not_regular_members"],
            [{"stage_path": alias, "proposed_contents_path": alias, "target": "3.12"}],
        )
        self.assertFalse(result["runtime_manifest_emitted"])
        self.assertFalse(result["runtime_manifest_pin_emitted"])
        self.assertNotIn("files", result)
        self.assertEqual(result, projection._project_plan(self.plan, self.routes))

    def test_arm_target_maps_only_exact_target_members(self):
        plan = copy.deepcopy(self.plan)
        target = "aarch64-apple-darwin"
        for old, new in zip(prestage.native_paths(self.target), prestage.native_paths(target)):
            plan["members"][new] = plan["members"].pop(old)
        plan["target"] = target
        rows = projection._project_plan(plan, self.routes)["mapping"]["regular_members"]
        self.assertIn(
            "MacOS/aaos-posix-supervisor", {r["proposed_contents_path"] for r in rows}
        )
        with self.assertRaisesRegex(prestage.Refusal, "PROJECTION_REQUIRED_REGULAR_MEMBER"):
            projection._project_plan({**self.plan, "target": target}, self.routes)

    def test_route_bytes_cannot_change(self):
        with self.assertRaisesRegex(prestage.Refusal, "PROJECTION_ROUTES_IDENTITY"):
            projection._project_plan(self.plan, self.routes + b" ")

    def test_wrong_route_count_even_with_matching_route_file_digest(self):
        plan = copy.deepcopy(self.plan)
        data = json.loads(self.routes)
        del data["routes"][next(iter(data["routes"]))]
        altered = json.dumps(data).encode()
        plan["members"]["workers/routes.json"] = {
            "kind": "file",
            "bytes": len(altered),
            "sha256": prestage.sha_bytes(altered),
        }
        with self.assertRaisesRegex(prestage.Refusal, "PROJECTION_ROUTES_SCHEMA"):
            projection._project_plan(plan, altered)

    def test_route_member_missing_and_required_python_symlink_refused(self):
        plan = copy.deepcopy(self.plan)
        first = next(iter(json.loads(self.routes)["routes"].values()))[0]
        del plan["members"]["workers/" + first]
        with self.assertRaisesRegex(prestage.Refusal, "PROJECTION_REQUIRED_REGULAR_MEMBER"):
            projection._project_plan(plan, self.routes)
        plan = copy.deepcopy(self.plan)
        plan["members"][prestage.PYTHON] = {"kind": "symlink", "target": "python3"}
        with self.assertRaisesRegex(prestage.Refusal, "PROJECTION_REQUIRED_REGULAR_MEMBER"):
            projection._project_plan(plan, self.routes)

    def test_unexpected_native_member_and_seal_refused(self):
        for name in ["native/unapproved", "backend-runtime-manifest.json", "MacOS/ArcheAxis"]:
            plan = copy.deepcopy(self.plan)
            plan["members"][name] = next(iter(self.plan["members"].values()))
            with self.assertRaisesRegex(prestage.Refusal, "PROJECTION_UNEXPECTED_STAGE_MEMBER"):
                projection._project_plan(plan, self.routes)

    def test_nonframework_link_refused(self):
        plan = copy.deepcopy(self.plan)
        plan["members"]["shared/link.py"] = {"kind": "symlink", "target": "learning_scheduler.py"}
        with self.assertRaisesRegex(
            prestage.Refusal, "PROJECTION_NONFRAMEWORK_OR_REQUIRED_LINK"
        ):
            projection._project_plan(plan, self.routes)

    def test_receipt_must_bind_current_approved_inventory_and_source(self):
        # This is a pure negative contract test, not native signature evidence.
        with self.assertRaisesRegex(prestage.Refusal, "PROJECTION_NATIVE_RECEIPT_MISMATCH"):
            projection._check_native_receipt(self.plan, {"status": "PRESTAGE_VERIFIED_ONLY"})

    def test_real_cli_gate_refuses_non_darwin_without_any_seal(self):
        if platform.system() == "Darwin":
            self.skipTest("Linux-only negative case")
        plan = self.root.parent / (self.root.name + "-plan.json")
        try:
            plan.write_text(json.dumps(self.plan), encoding="utf-8")
            with self.assertRaisesRegex(prestage.Refusal, "MACOS_NATIVE_VERIFICATION_UNAVAILABLE"):
                projection.verify_projection(self.root, self.root, plan)
            self.assertFalse((self.root / "backend-runtime-manifest.json").exists())
        finally:
            plan.unlink(missing_ok=True)


if __name__ == "__main__":
    unittest.main()
