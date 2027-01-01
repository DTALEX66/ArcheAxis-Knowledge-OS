"""Existing plan capacity view: real synthetic Git owner, no actual reclaim."""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from scripts.runtime import dev, project_storage


class CapacityReview(unittest.TestCase):
    def test_existing_plan_keeps_identity_and_joins_only_scoped_run_capacity(self):
        with tempfile.TemporaryDirectory(prefix="aaos-capacity-fixture-") as directory:
            repo = Path(directory) / "repo"
            repo.mkdir()
            env = dict(os.environ)
            for name in ("ARCHEAXIS_DEV_ROOT", "ARCHEAXIS_RUN_ROOT",
                         "ARCHEAXIS_WORKTREE_ROOT", "ARCHEAXIS_SOURCE_OWNER",
                         "ARCHEAXIS_STORAGE_OWNER", "GIT_DIR", "GIT_INDEX_FILE",
                         "GIT_WORK_TREE", "GIT_ALTERNATE_OBJECT_DIRECTORIES"):
                env.pop(name, None)
            with patch.dict(os.environ, env, clear=True):
                def git(*args):
                    return subprocess.check_output(["git", "-C", str(repo), *args],
                                                   stderr=subprocess.STDOUT)
                git("init", "-q")
                git("config", "user.email", "fixture@example.invalid")
                git("config", "user.name", "Capacity fixture")
                (repo / ".gitignore").write_text(".project-local/\n", encoding="utf-8")
                git("add", ".gitignore")
                git("commit", "-qm", "fixture")
                ordinary = dev.layout(repo, "ordinary")
                dev.prepare(ordinary)
                (ordinary["tmp"] / "scratch.txt").write_bytes(b"x" * 17)
                proof = ordinary["artifacts"] / "proof.txt"
                proof.write_bytes(b"keep unique receipt")
                dev.settle_run(ordinary, exit_code=0, source_consistent=True)

                formal = dev.layout(repo, "formal")
                dev.prepare(formal)
                (formal["tmp"] / "scratch.txt").write_bytes(b"formal scratch")
                manifest = formal["artifacts"] / "candidate-manifest.json"
                manifest.write_bytes(b"formal evidence")
                dev.settle_run(formal, exit_code=0, source_consistent=True)

                unknown = ordinary["run"].parent / "old-unknown"
                unknown.mkdir()
                old = unknown / "legacy.txt"
                old.write_bytes(b"legacy evidence")
                ordinary_plan = project_storage.build_plan(repo, grace_seconds=0)
                view = project_storage.build_plan(repo, grace_seconds=0, include_capacity=True)
                self.assertNotIn("capacity_review", ordinary_plan)
                self.assertEqual(view["plan_id"], ordinary_plan["plan_id"])
                self.assertEqual(view["candidates"], ordinary_plan["candidates"])
                self.assertFalse(view["deletion_authorized"])
                review = view["capacity_review"]
                self.assertFalse(review["deletion_authorized"])
                rows = {row["key"]: row for row in review["rows"]}
                known = rows[dev.run_key(ordinary)]
                self.assertEqual(known["review_state"], "SCRATCH_REVIEW_ONLY")
                self.assertGreaterEqual(known["scratch_review_bytes"], 17)
                self.assertGreater(known["other_readable_bytes"], 0)
                held = rows[dev.run_key(formal)]
                self.assertEqual(held["reason"], "formal_or_rollback_evidence")
                self.assertEqual(held["scratch_review_bytes"], 0)
                legacy = rows[f"runs/{ordinary['run'].parent.name}/old-unknown"]
                self.assertEqual(legacy["review_state"], "UNCLASSIFIED_PRESERVE")
                self.assertEqual(legacy["scratch_review_bytes"], 0)
                self.assertEqual(proof.read_bytes(), b"keep unique receipt")
                self.assertEqual(manifest.read_bytes(), b"formal evidence")
                self.assertEqual(old.read_bytes(), b"legacy evidence")

                command = [sys.executable, "-B", str(Path(project_storage.__file__)),
                           "plan", "--repo", str(repo), "--grace-seconds", "0",
                           "--with-capacity", "--json"]
                import json
                result = subprocess.run(command, capture_output=True, text=True,
                                        encoding="utf-8", env={**env,"PYTHONIOENCODING":"utf-8"},
                                        timeout=30)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout)["capacity_review"]["deletion_authorized"], False)


if __name__ == "__main__":
    unittest.main()
