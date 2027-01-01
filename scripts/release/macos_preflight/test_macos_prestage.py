import tempfile,unittest
from pathlib import Path
import verify_macos_prestage as v

class Prestage(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name).resolve()
        self.target="aarch64-apple-darwin"
        for p in ["workers/routes.json","workers/transport/text_ndjson.py","shared/helper.py",v.PYTHON]+v.native_paths(self.target):
            f=self.root/p;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(b"synthetic bytes")
    def tearDown(self):
        self.tmp.cleanup()
    def test_exact_inventory_and_drift(self):
        original=v.scan(self.root,self.target)
        v.verify_exact_inventory(original,original.copy())
        (self.root/"shared/helper.py").write_bytes(b"changed")
        with self.assertRaisesRegex(v.Refusal,"INVENTORY_IDENTITY_MISMATCH"):
            v.verify_exact_inventory(v.scan(self.root,self.target),original)
    def test_extra_member(self):
        original=v.scan(self.root,self.target)
        (self.root/"workers/extra.py").write_bytes(b"not approved")
        with self.assertRaisesRegex(v.Refusal,"INVENTORY_PATH_MISMATCH"):
            v.verify_exact_inventory(v.scan(self.root,self.target),original)
    def test_internal_framework_link(self):
        link=self.root/v.FW/"Versions/Current";link.symlink_to("3.12")
        self.assertEqual(v.scan(self.root,self.target)[v.FW+"/Versions/Current"],{"kind":"symlink","target":"3.12"})
    def test_framework_escape(self):
        (self.root/v.FW/"escape").symlink_to("../../shared/helper.py")
        with self.assertRaisesRegex(v.Refusal,"FRAMEWORK_LINK_ESCAPE"):
            v.scan(self.root,self.target)
    def test_required_python_link_refused(self):
        p=self.root/v.PYTHON;p.unlink();p.symlink_to("other")
        with self.assertRaisesRegex(v.Refusal,"REQUIRED_MEMBER_SYMLINK"):
            v.scan(self.root,self.target)
    def test_nonframework_link(self):
        (self.root/"workers/link").symlink_to("routes.json")
        with self.assertRaisesRegex(v.Refusal,"NON_FRAMEWORK_SYMLINK"):
            v.scan(self.root,self.target)
    def test_unsupported_host_fails_closed(self):
        if v.platform.system()=="Darwin":self.skipTest("Linux-only negative case")
        with self.assertRaisesRegex(v.Refusal,"MACOS_NATIVE_VERIFICATION_UNAVAILABLE"):
            v.verify(self.root,self.root,{})
    def test_shared_root_link_refused(self):
        helper=self.root/"shared/helper.py";helper.unlink();helper.parent.rmdir()
        (self.root/"shared").symlink_to("workers")
        with self.assertRaisesRegex(v.Refusal,"STAGE_ROOT_LINK_OR_NON_DIRECTORY"):
            v.scan(self.root,self.target)
    def test_production_seal_not_accepted(self):
        (self.root/"backend-runtime-manifest.json").write_bytes(b"fake")
        with self.assertRaisesRegex(v.Refusal,"STAGE_ROOT_UNEXPECTED_MEMBER"):
            v.scan(self.root,self.target)

if __name__=="__main__":unittest.main()
