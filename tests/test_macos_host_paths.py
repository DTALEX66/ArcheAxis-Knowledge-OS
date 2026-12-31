"""Synthetic read-only macOS path plan tests, never executing fixture binaries."""
from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from scripts.runtime import macos_arm64_resources as gate
from scripts.runtime import macos_host_paths as host
from test_macos_arm64_resources import MacStage, sha


@unittest.skipUnless(os.name == "posix", "Requires POSIX path and link semantics")
class MacHostPaths(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.bundle = self.root / "AAOS.app"
        self.resource = self.bundle / "Contents" / "Resources"
        self.resource.mkdir(parents=True)
        self.data = self.root / "独立数据 Space"
        self.data.mkdir()
        self.stage = MacStage(self.resource)

    def plan(self, resource=None, data=None, pin=None):
        return host.plan_macos_host_paths(resource if resource is not None else self.resource,
                                          pin if pin is not None else self.stage.pin,
                                          data if data is not None else self.data)

    def refuse(self, pattern, **kwargs):
        with self.assertRaisesRegex(ValueError, pattern):
            self.plan(**kwargs)

    def inventory(self):
        return {p.relative_to(self.root).as_posix(): sha(p.read_bytes())
                for p in self.root.rglob("*") if p.is_file() and not p.is_symlink()}

    def test_real_contract_plan_no_write_or_token(self):
        before = self.inventory()
        plan = self.plan()
        self.assertEqual(before, self.inventory())
        self.assertEqual(list(self.data.iterdir()), [])
        self.assertEqual(plan["workspace_db"], str(self.data / host.DATABASE))
        self.assertEqual(plan["core_executable"], str(self.resource / gate.CORE))
        self.assertEqual(plan["working_directory"], str(self.data))
        self.assertEqual(plan["worker_profile"], str(self.resource / gate.PROFILE))
        self.assertEqual(plan["scheduler_worker"], str(self.resource / gate.SCHEDULER))
        self.assertEqual(plan["status"], "READ_ONLY_PATH_PLAN")
        self.assertEqual(plan["native_qualification"], "NOT_RUN")
        self.assertIs(plan["launch_authorized"], False)
        self.assertIs(plan["packaging_authorized"], False)
        self.assertFalse(any(k in json.dumps(plan) for k in ('launch_token', 'machine_token', 'session_id')))
        worker = plan["text_worker"]
        self.assertEqual(set(worker), {"root", "python", "script", "staging", "routes"})
        self.assertEqual(worker["root"], str(self.resource))
        self.assertEqual(worker["python"], gate.PYTHON)
        self.assertEqual(worker["script"], gate.TRANSPORT)
        self.assertEqual(worker["staging"], str(self.data / host.STAGING))
        self.assertEqual(worker["routes"], sorted(self.stage.profile["routes"], key=lambda r:r["capability"]))
        self.assertNotIn("text.extract", [r["capability"] for r in worker["routes"]])

    def test_existing_database_and_staging_not_modified(self):
        (self.data / host.DATABASE).write_bytes(b"synthetic, not actual database")
        (self.data / (host.DATABASE + '-wal')).write_bytes(b"synthetic sidecar")
        (self.data / host.STAGING).mkdir()
        before = self.inventory()
        self.plan()
        self.assertEqual(before, self.inventory())
        self.assertEqual(len(list(self.data.iterdir())), 3)

    def test_missing_data_root_not_created(self):
        absent = self.root / "absent"
        self.refuse("existing host data directory", data=absent)
        self.assertFalse(absent.exists())

    def test_relative_and_traversing_spelling_refused(self):
        for name in (Path("relative"), self.root / "missing" / ".." / self.data.name, Path("//remote/share"), Path("/")):
            with self.subTest(path=name): self.refuse("absolute local POSIX", data=name)
        self.refuse("absolute local POSIX", resource=Path("relative"))

    def test_resource_and_data_overlap_both_directions(self):
        for path in (self.resource, self.root, self.resource / "runtime"):
            with self.subTest(path=path): self.refuse("disjoint", data=path)

    def test_macos_case_unicode_equivalent_overlap(self):
        self.assertTrue(host.overlaps(Path("/Volume/Café/Resources"), Path("/volume/Cafe\u0301")))
        self.assertFalse(host.overlaps(Path("/Volume/AAOS"), Path("/Volume/AAOS-data")))
        # On a case-sensitive Linux or Mac test volume these still imply an
        # overlapping Mac candidate; refusal occurs before existence probing.
        alias = Path(str(self.resource).upper())
        self.refuse("disjoint", data=alias)

    def test_other_directory_inside_app_bundle_refused(self):
        sibling = self.bundle / "Contents" / "Data"
        sibling.mkdir()
        self.refuse("outside every app bundle", data=sibling)

    def test_data_root_link_refused(self):
        link = self.root / "redirect"
        link.symlink_to(self.data, target_is_directory=True)
        self.refuse("[Ll]inked", data=link)

    def test_data_ancestor_link_refused(self):
        target = self.root / "other"
        target.mkdir(); (target / "child").mkdir()
        alias = self.root / "alias"; alias.symlink_to(target, target_is_directory=True)
        self.refuse("[Ll]inked", data=alias / "child")

    def test_resource_root_link_refused(self):
        alias = self.root / "resource-link"; alias.symlink_to(self.resource, target_is_directory=True)
        self.refuse("[Ll]inked", resource=alias)

    def test_staging_link_refused(self):
        path = self.data / host.STAGING; path.symlink_to(self.resource, target_is_directory=True)
        self.refuse("[Ll]inked")

    def test_database_link_and_hardlink_refused(self):
        target = self.root / "synthetic-file"; target.write_bytes(b"inert")
        path = self.data / host.DATABASE; path.symlink_to(target)
        self.refuse("[Ll]inked")
        path.unlink(); os.link(target,path)
        self.refuse("independent regular file")

    def test_database_sidecar_link_refused(self):
        for suffix in host.DB_SIDECARS:
            with self.subTest(suffix=suffix):
                path = self.data / (host.DATABASE + suffix)
                path.symlink_to(self.resource / gate.PROFILE)
                self.refuse("[Ll]inked")
                path.unlink()

    def test_incompatible_existing_path_types_refused(self):
        (self.data / host.STAGING).write_bytes(b"not a directory")
        self.refuse("real directory")
        (self.data / host.STAGING).unlink()
        (self.data / host.DATABASE).mkdir()
        self.refuse("independent regular file")

    def test_wrong_pin_and_actual_changed_resource_fail_closed(self):
        self.refuse("differs from its pin", pin="0"*64)
        member = self.resource / gate.PROFILE
        member.write_bytes(member.read_bytes() + b" ")
        self.refuse("[Mm]ember|[Hh]ash|[Bb]yte|[Dd]iffers")

    def test_parsed_worker_json_remains_bound_to_admitted_member(self):
        original = gate.resources.verify_members
        def mutated_after_admission(root, members):
            result = original(root, members)
            profile = root / gate.PROFILE
            profile.write_bytes(profile.read_bytes() + b" ")
            return result
        with mock.patch.object(gate.resources, "verify_members", side_effect=mutated_after_admission):
            self.refuse("worker JSON differs from the pinned manifest member")


if __name__ == "__main__":
    unittest.main()
