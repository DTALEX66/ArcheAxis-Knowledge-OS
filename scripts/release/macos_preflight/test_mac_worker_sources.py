"""Focused source-payload staging contract; no Python worker/process execution."""
from pathlib import Path
import hashlib
import json
import subprocess
import tempfile
import unittest

import stage_mac_worker_sources as stager


class WorkerSourceStageTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.repo = self.root / "repo"
        self.repo.mkdir()
        self.git("init", "-q")
        self.git("config", "user.name", "test")
        self.git("config", "user.email", "test@example.invalid")
        self.out = self.root / "payload"
        self.write(stager.PREFIX + "transport/text_ndjson.py", b"transport\n")
        self.write(stager.PREFIX + "sample/route.py", b"worker source\n")
        self.write(stager.PREFIX + "machine/donor.mjs", b"// source\n")
        self.write(stager.PREFIX + "sample/__init__.py", b"")
        self.write(stager.PREFIX + "routes.json", json.dumps({
            "schema": "archeaxis.worker-routes/v1",
            "routes": {f"test_{n}": ["sample/route.py"] for n in range(18)}
        }).encode())
        for source in stager.DONORS:
            self.write(source, source.encode())
        self.commit()

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.repo), *args]).decode().strip()

    def write(self, rel, data):
        p = self.repo / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-qm", "fixture")
        self.sha = self.git("rev-parse", "HEAD")
        self.tree = self.git("rev-parse", "HEAD^{tree}")

    def stage(self):
        return stager.stage(self.repo, self.sha, self.tree, self.out)

    def refuses(self, reason):
        with self.assertRaisesRegex(ValueError, reason):
            self.stage()
        self.assertFalse(self.out.exists())

    def test_exact_mapping_and_empty_source(self):
        result = self.stage()
        self.assertEqual(result["status"], "SOURCE_PAYLOAD_STAGED_ONLY")
        self.assertEqual(result["route_count"], 18)
        self.assertEqual(result["member_count"], len(stager.DONORS) + 5)
        self.assertEqual(result["worker_execution"], "NOT_RUN")
        self.assertEqual(result["production_seal"], "NOT_EMITTED")
        self.assertEqual({p.name for p in self.out.iterdir()}, {"workers", "shared"})
        self.assertEqual((self.out / "workers/sample/__init__.py").read_bytes(), b"")
        for source, dest in stager.DONORS.items():
            self.assertEqual((self.out / dest).read_bytes(), source.encode())
            self.assertEqual(result["members"][dest]["git_blob"],
                             self.git("rev-parse", self.sha + ":" + source))
            self.assertEqual(result["members"][dest]["sha256"], hashlib.sha256(source.encode()).hexdigest())

    def test_untracked_and_dirty_not_staged(self):
        self.write(stager.PREFIX + "sample/route.py", b"modified working copy")
        self.write(stager.PREFIX + "untracked.py", b"untracked")
        self.stage()
        self.assertEqual((self.out / "workers/sample/route.py").read_bytes(), b"worker source\n")
        self.assertFalse((self.out / "workers/untracked.py").exists())

    def test_missing_donor_fails_before_output(self):
        (self.repo / stager.COURSE_DONORS[0]).unlink()
        self.commit()
        self.refuses("MISSING_DONOR")

    def test_wrong_tree_fails_before_output(self):
        self.tree = "0" * 40
        self.refuses("SOURCE_TREE_MISMATCH")

    def test_missing_route_fails_before_output(self):
        (self.repo / (stager.PREFIX + "sample/route.py")).unlink()
        self.commit()
        self.refuses("ROUTE_SOURCE_MISSING")

    def test_tracked_symlink_refused(self):
        (self.repo / (stager.PREFIX + "link.py")).symlink_to("sample/route.py")
        self.commit()
        self.refuses("NON_REGULAR_SOURCE")

    def test_non_source_payload_refused(self):
        self.write(stager.PREFIX + "model.onnx", b"not a source file")
        self.commit()
        self.refuses("NON_SOURCE_WORKER_MEMBER")

    def test_explicit_donor_destination_collision(self):
        self.write(stager.PREFIX + "document/pdf_support/app/__init__.py", b"collision")
        self.commit()
        self.refuses("DESTINATION_COLLISION")

    def test_mac_case_alias_collision(self):
        self.write(stager.PREFIX + "sample/ROUTE.py", b"collision")
        self.commit()
        self.refuses("DESTINATION_COLLISION")

    def test_existing_output_not_overwritten(self):
        self.out.mkdir()
        sentinel = self.out / "keep"
        sentinel.write_text("untouched")
        with self.assertRaisesRegex(ValueError, "OUTPUT_ALREADY_EXISTS"):
            self.stage()
        self.assertEqual(sentinel.read_text(), "untouched")


if __name__ == "__main__":
    unittest.main()
