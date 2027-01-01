import importlib.util,json,os,pathlib,subprocess,sys,tempfile,unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parents[3]
spec=importlib.util.spec_from_file_location("dev_candidate",ROOT/"scripts/runtime/dev.py")
dev=importlib.util.module_from_spec(spec);spec.loader.exec_module(dev)

class FrameworkAlias(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=pathlib.Path(self.tmp.name).resolve()
        self.framework=self.root/"Python.framework/Versions/3.12"
        self.bin=self.framework/"bin";self.bin.mkdir(parents=True)
        self.target=self.bin/"python3.12";self.target.write_bytes(b"synthetic regular executable")
        self.target.chmod(0o755)
        self.alias=self.bin/"python";self.alias.symlink_to("python3")
        (self.bin/"python3").symlink_to("python3.12")
    def tearDown(self):self.tmp.cleanup()
    def target_path(self):return dev._framework_alias_target(self.alias,self.framework,"3.12")
    def test_known_chain_regular_same_inode(self):
        self.assertEqual(self.target_path(),self.target)
        self.assertTrue(os.path.samefile(self.alias,self.target))
    def test_original_node_guard_actual_reproduction(self):
        js="import {projectPython} from "+json.dumps((ROOT/"scripts/runtime/frontend_paths.mjs").as_uri())+"; console.log(projectPython(process.argv[1]));"
        def run(p):
            return subprocess.run(["node","--input-type=module","-e",js,str(self.root)],env={**os.environ,"ARCHEAXIS_PYTHON":str(p)},text=True,capture_output=True)
        refused=run(self.alias)
        self.assertNotEqual(refused.returncode,0);self.assertIn("linked frontend path rejected",refused.stderr)
        accepted=run(self.target_path())
        self.assertEqual(accepted.returncode,0,accepted.stderr);self.assertEqual(accepted.stdout.strip(),str(self.target))
    def test_outside_link_refused(self):
        self.alias.unlink();self.alias.symlink_to(self.root/"other")
        with self.assertRaisesRegex(ValueError,"escaped versioned root"):self.target_path()
    def test_unexpected_relative_link_refused(self):
        self.alias.unlink();self.alias.symlink_to("../other/../bin/python3.12")
        with self.assertRaisesRegex(ValueError,"unexpected framework Python link target"):self.target_path()
    def test_loop_refused(self):
        p=self.bin/"python3";p.unlink();p.symlink_to("python")
        with self.assertRaisesRegex(ValueError,"escaped or looped"):self.target_path()
    def test_venv_not_flattened(self):
        with patch.object(sys,"platform","darwin"),patch.object(sys,"prefix",str(self.root/"venv")),patch.object(sys,"base_prefix",str(self.framework)),patch.object(sys,"executable",str(self.alias)):
            self.assertEqual(dev.frontend_python_executable(),str(self.alias))
    def test_unrelated_os_not_rewritten(self):
        with patch.object(sys,"platform","linux"),patch.object(sys,"executable",str(self.alias)):
            self.assertEqual(dev.frontend_python_executable(),str(self.alias))
    def test_wrong_identity_refused(self):
        with patch.object(dev.subprocess,"check_output",return_value='{"version":[0]}'):
            with self.assertRaisesRegex(ValueError,"changed interpreter identity"):dev._framework_python_identity(self.target)
    @unittest.skipUnless(hasattr(os,"uname"),"POSIX identity probe only")
    def test_real_current_interpreter_reinvocation(self):
        # Real local non-Mac interpreter subprocess identity agreement only.
        # This does not prove the official Mac framework's actual layout.
        dev._framework_python_identity(pathlib.Path(sys.executable).resolve(strict=True))

if __name__=="__main__":unittest.main()
