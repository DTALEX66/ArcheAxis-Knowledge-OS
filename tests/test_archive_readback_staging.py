"""Source-level tests for explicit historical readbacks; no network or asset bytes."""
import hashlib
import tempfile
import unittest
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import patch

from scripts.maintenance import prepare_archive_readbacks as readbacks


class TestArchiveReadbackStaging(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.raw = b"synthetic archival document, not a recovered original\n"
        self.descriptor = {
            **readbacks.TRUTH_SNAPSHOT,
            "bytes": len(self.raw),
            "sha256": hashlib.sha256(self.raw).hexdigest(),
        }
        blob = hashlib.sha1(b"blob " + str(len(self.raw)).encode() + b"\0" + self.raw).hexdigest()
        changes = patch.multiple(readbacks, TRUTH_SNAPSHOT=self.descriptor, TRUTH_BLOB=blob,
                                 TRUTH_CACHE=".project-local/cache/archive-readbacks/" + blob + ".md")
        changes.start()
        self.addCleanup(changes.stop)

    def test_truth_prefers_existing_exact_archive(self):
        target = self.root / self.descriptor["archive_path"]
        target.parent.mkdir(parents=True)
        target.write_bytes(self.raw)
        self.assertEqual(readbacks.read_truth_navigation_snapshot(self.root, self.descriptor), self.raw)
        target.write_bytes(b"tampered")
        with self.assertRaisesRegex(ValueError, "fixed public original"):
            readbacks.read_truth_navigation_snapshot(self.root, self.descriptor)

    def test_truth_real_git_blob_or_exact_cache(self):
        with patch.object(readbacks, "_git", return_value=CompletedProcess([], 0, self.raw, b"")):
            self.assertEqual(readbacks.read_truth_navigation_snapshot(self.root, self.descriptor), self.raw)
        with patch.object(readbacks, "_git", return_value=CompletedProcess([], 1, b"", b"")):
            with self.assertRaisesRegex(FileNotFoundError, "unavailable"):
                readbacks.read_truth_navigation_snapshot(self.root, self.descriptor)
            self.assertEqual(readbacks._write_once(self.root, readbacks.TRUTH_CACHE, self.raw), "created")
            self.assertEqual(readbacks.read_truth_navigation_snapshot(self.root, self.descriptor), self.raw)
            self.assertEqual(readbacks._write_once(self.root, readbacks.TRUTH_CACHE, self.raw), "already exact")
            with self.assertRaisesRegex(ValueError, "not overwritten"):
                readbacks._write_once(self.root, readbacks.TRUTH_CACHE, b"other")
            (self.root / readbacks.TRUTH_CACHE).write_bytes(b"tampered")
            with self.assertRaisesRegex(ValueError, "fixed public original"):
                readbacks.read_truth_navigation_snapshot(self.root, self.descriptor)

    def test_changed_descriptor_cannot_use_fallback(self):
        with patch.object(readbacks, "_git", return_value=CompletedProcess([], 0, self.raw, b"")):
            with self.assertRaisesRegex(ValueError, "manifest identity"):
                readbacks.read_truth_navigation_snapshot(self.root, {**self.descriptor, "baseline_commit": "other"})

    def test_cache_rejects_redirecting_symlink(self):
        work = self.root / "work"
        other = self.root / "other"
        work.mkdir()
        other.mkdir()
        try:
            (work / ".project-local").symlink_to(other, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("symlinks unavailable in this fixture environment")
        with self.assertRaisesRegex(ValueError, "symlink"):
            readbacks._write_once(work, readbacks.TREE_CACHE, b"not metadata")
        self.assertFalse(list(other.iterdir()))

    def test_metadata_requires_exact_export(self):
        with self.assertRaisesRegex(ValueError, "verified source"):
            readbacks.verify_tree_payload(b"{}", {}, b"{}")


if __name__ == "__main__":
    unittest.main()
