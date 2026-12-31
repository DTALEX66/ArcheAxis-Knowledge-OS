"""A current Sideglass checkout must not run the retired Tide table-03 audit."""
import contextlib
import io
import unittest
from unittest.mock import patch

from scripts.maintenance.minimax_flash import audit_entries


class LegacyCitationGuardTest(unittest.TestCase):
    def test_current_tide_index_refuses_before_verification(self):
        with patch.object(audit_entries, "verify", side_effect=AssertionError("old verify called")):
            with self.assertRaisesRegex(ValueError, "Historical Tide-Liquid table 03 only"):
                audit_entries.tide_index(audit_entries.ROOT)

    def test_current_cli_refuses_before_source_or_table_reads(self):
        stderr = io.StringIO()
        with patch.object(audit_entries, "FileIndex", side_effect=AssertionError("source index called")),              patch.object(audit_entries, "read_table", side_effect=AssertionError("table read")),              contextlib.redirect_stderr(stderr):
            with self.assertRaises(SystemExit) as ex:
                audit_entries.main(["--root", str(audit_entries.ROOT), "--table", "never-read.csv",
                                    "--out", "never-write.json"])
        self.assertEqual(ex.exception.code, 2)
        self.assertIn("Historical Tide-Liquid table 03 only", stderr.getvalue())
        self.assertIn("c367 SUP-042", stderr.getvalue())


class StrictSourceRoutingTest(unittest.TestCase):
    def test_actual_static_side_effect_import_and_false_markers(self):
        from scripts.maintenance.verify_ui_authority import ROOT, has_static_side_effect_import
        source = "./styles/sideglass-authority.css"
        actual = (ROOT / "frontend/src/main.tsx").read_text(encoding="utf-8")
        self.assertTrue(has_static_side_effect_import(actual, source))
        self.assertTrue(has_static_side_effect_import("// leading comment\nimport './styles/sideglass-authority.css';\n", source))
        bad = [
            '// import "./styles/sideglass-authority.css";',
            '/*\nimport "./styles/sideglass-authority.css";\n*/',
            'const label = "import \\"./styles/sideglass-authority.css\\";";',
            'const label = `\nimport "./styles/sideglass-authority.css";\n`;',
            'const label = "./styles/sideglass-authority.css";',
            'import("./styles/sideglass-authority.css");',
            'if (false) {\nimport "./styles/sideglass-authority.css";\n}',
        ]
        for candidate in bad:
            with self.subTest(candidate=candidate):
                self.assertFalse(has_static_side_effect_import(candidate, source))

    def test_sparse_real_git_missing_registry_never_searches_legacy_tide(self):
        from pathlib import Path
        import tempfile
        from scripts.maintenance.minimax_flash.verify_batch_rows import Sources, TIDE
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            stale = root / TIDE / "example.js"
            stale.parent.mkdir(parents=True)
            stale.write_text("const old = 1;", encoding="utf-8")
            # No-git synthetic fixture keeps compatibility.
            self.assertEqual(Sources(root).locate(TIDE + "/example.js"), (TIDE + "/example.js", None))
            (root / ".git").mkdir()
            source = Sources(root)
            self.assertFalse(source.legacy_tide)
            self.assertEqual(source.locate(TIDE + "/example.js"), (None, "OUTSIDE_SCOPE"))
            self.assertNotIn("example.js", source._index_names())

    def test_actual_canonical_catalog_matches_pinned_projection(self):
        from scripts.maintenance.verify_ui_authority import ROOT, PLACEMENT, git_blob, read, verify
        self.assertEqual(read(ROOT / PLACEMENT)["canonical_source"]["git_blob"],
                         "9ebd8e1fedcb2e0aa19ab5776fbca292b9cb70cd")
        self.assertEqual(git_blob(ROOT / "frontend/src/spaces/capabilityTaskGroups.ts"),
                         "62afbf4a920a21e2feb31584b3b496b47bb5e8f9")
        self.assertTrue(verify()["canonical_capability_source"].startswith("PASS_PINNED_SOURCE_BLOB"))

    def test_learning_label_projection_cannot_hide_a_changed_capability(self):
        from scripts.maintenance import verify_ui_authority as source
        read = source.read
        def changed(path):
            value = read(path)
            if path == source.ROOT / source.PLACEMENT:
                value["entries"][0]["actualLeafExecutionQualified"] = True
            return value
        with patch.object(source, "read", side_effect=changed), self.assertRaisesRegex(
                ValueError, "unreviewed change outside"):
            source.verify(reference_only=True)
