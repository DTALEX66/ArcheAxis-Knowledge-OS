import base64
import csv
import hashlib
import io
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import assemble_macos_runtime as a

INTEL="x86_64-apple-darwin"
ARM="aarch64-apple-darwin"
HEX="a"*64

def member(n=3):
    return {"kind":"file","bytes":n,"sha256":HEX}

def inventory():
    return {**{p:member() for p in a.pre.native_paths(INTEL)},
        a.pre.PYTHON:member(), "workers/routes.json":member(),
        "workers/transport/text_ndjson.py":member(), "workers/empty.py":member(0),
        "shared/helper.py":member(),
        a.pre.FW+"/Versions/Current":{"kind":"symlink","target":"3.12"}}

def make_wheel(root, name="demo-1.0-py3-none-any.whl", tag="py3-none-any",
               declared=None, metadata_name="demo"):
    p=root/name
    meta=("Metadata-Version: 2.1\nName: "+metadata_name+"\nVersion: 1.0\n").encode()
    wheel=("Wheel-Version: 1.0\nTag: "+(declared or tag)+"\n").encode()
    with zipfile.ZipFile(p,"w") as archive:
        archive.writestr("demo-1.0.dist-info/METADATA",meta)
        archive.writestr("demo-1.0.dist-info/WHEEL",wheel)
        archive.writestr("demo.py",b"demo=1\n")
    lock={"package":[{"name":"demo","version":"1.0","source":{"registry":"https://pypi.org/simple"},
          "wheels":[{"url":"https://files.pythonhosted.org/packages/"+name,
          "hash":"sha256:"+a.pre.digest(p),"size":p.stat().st_size}]}]}
    return p,lock,meta,wheel

def source_commit(root, files):
    root.mkdir()
    env={**os.environ,"GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":os.devnull,
        "GIT_AUTHOR_NAME":"Synthetic","GIT_AUTHOR_EMAIL":"synthetic@example.invalid",
        "GIT_COMMITTER_NAME":"Synthetic","GIT_COMMITTER_EMAIL":"synthetic@example.invalid"}
    def git(*args):
        return subprocess.check_output(["git","-C",str(root),*args],env=env,
                                       stderr=subprocess.STDOUT).decode().strip()
    git("init","-q")
    for name,payload in files.items():
        p=root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(payload)
    git("add","--all");git("-c","commit.gpgsign=false","commit","-qm","synthetic exact source")
    return {"source_commit":git("rev-parse","HEAD"),"source_tree":git("rev-parse","HEAD^{tree}")}

class ManifestTests(unittest.TestCase):
    def test_exact_v2_manifest_and_framework_link_not_a_file(self):
        raw,links=a.manifest_from_inventory(inventory(),INTEL)
        d=json.loads(raw);self.assertEqual(set(d),{"schema","files"})
        self.assertEqual(d["schema"],a.SCHEMA)
        self.assertIn("MacOS/archeaxis-api",d["files"])
        self.assertIn("MacOS/aaos-posix-supervisor",d["files"])
        self.assertIn("Resources/workers/empty.py",d["files"])
        self.assertIn("Resources/shared/helper.py",d["files"])
        self.assertNotIn("MacOS/ArcheAxis",d["files"])
        self.assertNotIn("Resources/backend-runtime-manifest.json",d["files"])
        self.assertEqual(links,1);self.assertEqual(len(d["files"]),len(inventory())-1)
        self.assertEqual(raw,a.manifest_from_inventory(dict(reversed(list(inventory().items()))),INTEL)[0])
    def test_wrong_target_native_names_refused(self):
        with self.assertRaisesRegex(a.Refusal,"V2_REQUIRED_RUNTIME_MEMBER_MISSING"):
            a.manifest_from_inventory(inventory(),ARM)
    def test_missing_python_refused(self):
        i=inventory();i.pop(a.pre.PYTHON)
        with self.assertRaisesRegex(a.Refusal,"V2_REQUIRED_RUNTIME_MEMBER_MISSING"):
            a.manifest_from_inventory(i,INTEL)
    def test_non_framework_link_refused(self):
        i=inventory();i["workers/fake.py"]={"kind":"symlink","target":"a.py"}
        with self.assertRaisesRegex(a.Refusal,"NON_FRAMEWORK_SYMLINK"):
            a.manifest_from_inventory(i,INTEL)
    def test_extra_stage_member_refused(self):
        i=inventory();i["MacOS/ArcheAxis"]=member()
        with self.assertRaisesRegex(a.Refusal,"V2_UNEXPECTED_STAGE_PATH"):
            a.manifest_from_inventory(i,INTEL)
    def test_bad_sha_refused(self):
        i=inventory();i["shared/helper.py"]["sha256"]="fake"
        with self.assertRaisesRegex(a.Refusal,"V2_MEMBER_IDENTITY"):
            a.manifest_from_inventory(i,INTEL)
    def test_macho_header_and_java_magic(self):
        self.assertTrue(a.has_macho_header(bytes.fromhex("cffaedfe00000000")))
        self.assertTrue(a.has_macho_header(bytes.fromhex("cafebabe00000001")))
        self.assertFalse(a.has_macho_header(bytes.fromhex("cafebabe0000003d")))
        self.assertFalse(a.has_macho_header(b"\x7fELF1234"))
    def test_framework_wrong_native_format_refused_without_signing(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();p=root/a.pre.FW/"bad.so"
            p.parent.mkdir(parents=True);p.write_bytes(b"\x7fELF1234")
            with self.assertRaisesRegex(a.Refusal,"FRAMEWORK_NATIVE_FORMAT_MISMATCH"):
                a.verify_all_framework_native(root,{p.relative_to(root).as_posix():member()},
                    {"target":INTEL,"framework_team":"ABCDEFGHIJ"})
    @unittest.skipUnless(platform.system()!="Darwin","Linux refusal test")
    def test_non_darwin_producer_cannot_emit_output(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();out=root/"rt-macos"
            with self.assertRaisesRegex(a.Refusal,"MACOS_NATIVE_VERIFICATION_UNAVAILABLE"):
                a.assemble(root,root,{},root,"13.0",root/"uv",HEX,out)
            self.assertFalse(out.exists())

class WheelTests(unittest.TestCase):
    def test_actual_pure_wheel_archive_and_lock(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();_,lock,meta,wheel=make_wheel(root)
            x=a.locked_wheels(root,lock,{"demo":"1.0"},INTEL,"13.0")
            self.assertEqual(x["demo"],("1.0","demo-1.0.dist-info",meta,wheel))
    def test_wrong_arch_actual_wheel_refused(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();_,lock,_,_=make_wheel(root,
                "demo-1.0-cp312-cp312-macosx_11_0_arm64.whl","cp312-cp312-macosx_11_0_arm64")
            with self.assertRaisesRegex(a.Refusal,"WHEEL_TARGET_ABI_MISMATCH"):
                a.locked_wheels(root,lock,{"demo":"1.0"},INTEL,"13.0")
    def test_unpinned_wheel_refused_even_if_compatible(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();_,lock,_,_=make_wheel(root);lock["package"][0]["wheels"]=[]
            with self.assertRaisesRegex(a.Refusal,"WHEEL_NOT_IN_EXACT_LOCK"):
                a.locked_wheels(root,lock,{"demo":"1.0"},INTEL,"13.0")
    def test_wheel_hash_refusal(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();_,lock,_,_=make_wheel(root)
            lock["package"][0]["wheels"][0]["hash"]="sha256:"+HEX
            with self.assertRaisesRegex(a.Refusal,"WHEEL_LOCK_HASH_MISMATCH"):
                a.locked_wheels(root,lock,{"demo":"1.0"},INTEL,"13.0")
    def test_missing_required_cryptography_cannot_be_skipped(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();_,lock,_,_=make_wheel(root)
            with self.assertRaisesRegex(a.Refusal,"LOCKED_WHEEL_CLOSURE_MISSING"):
                a.locked_wheels(root,lock,{"demo":"1.0","cryptography":"49.0.0"},INTEL,"13.0")
    def test_mismatched_wheel_metadata_tag_refused(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();_,lock,_,_=make_wheel(root,declared="cp312-cp312-macosx_11_0_arm64")
            with self.assertRaisesRegex(a.Refusal,"WHEEL_METADATA_TAG_MISMATCH"):
                a.locked_wheels(root,lock,{"demo":"1.0"},INTEL,"13.0")
    def test_mismatched_wheel_metadata_name_refused(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();_,lock,_,_=make_wheel(root,metadata_name="wrong")
            with self.assertRaisesRegex(a.Refusal,"WHEEL_METADATA_IDENTITY"):
                a.locked_wheels(root,lock,{"demo":"1.0"},INTEL,"13.0")
    def production_graph(self):
        def pkg(name, version="1.0", dependencies=None):
            return {"kind":"package","name":name,"version":version,
                    "dependencies":dependencies if dependencies is not None else []}
        def dep(key, marker=None):
            return {"id":key, **({"marker":marker} if marker is not None else {})}
        root = pkg("archeaxis-workspace", dependencies=[
            dep("normal"), dep("standard"), dep("intel", "platform_machine == 'x86_64'"),
            dep("arm", "platform_machine == 'arm64' and sys_platform == 'darwin'"),
            dep("linux", "sys_platform == 'linux'")])
        root["optional_dependencies"]=[{"name":"dev","id":"dev"}]
        nodes={"root":root,"normal":pkg("Demo_Package"),"base":pkg("server"),
               "feature":pkg("websockets"),"intel":pkg("intel"),"arm":pkg("arm"),
               "linux":pkg("linux"),"pytest":pkg("pytest"),"speech":pkg("sherpa-onnx")}
        nodes["standard"]={"kind":{"extra":"standard"},"dependencies":[
            dep("base"),dep("feature","extra == 'standard'"),dep("normal")]}
        nodes["dev"]={"kind":{"extra":"dev"},"dependencies":[dep("root"),dep("pytest")]}
        nodes["asr"]={"kind":{"extra":"asr-sensevoice"},"dependencies":[dep("root"),dep("speech")]}
        return {"roots":[{"id":x} for x in ("root","dev","asr")],"resolution":nodes}

    def test_production_base_excludes_root_extras_and_preserves_required_extra(self):
        graph=self.production_graph()
        common={"demo-package":"1.0","server":"1.0","websockets":"1.0"}
        self.assertEqual(a.locked_package_selection(graph,"archeaxis-workspace",INTEL),
                         {**common,"intel":"1.0"})
        self.assertEqual(a.locked_package_selection(graph,"archeaxis-workspace",ARM),
                         {**common,"arm":"1.0"})

    def test_production_graph_requires_exact_base_root(self):
        graph=self.production_graph()
        graph["roots"]=[{"id":"dev"}]
        with self.assertRaisesRegex(a.Refusal,"UV_FROZEN_PRODUCTION_ROOT_INVALID"):
            a.locked_package_selection(graph,"archeaxis-workspace",INTEL)
        graph["roots"]=[{"id":"root"},{"id":"root"}]
        with self.assertRaisesRegex(a.Refusal,"UV_FROZEN_PRODUCTION_ROOT_INVALID"):
            a.locked_package_selection(graph,"archeaxis-workspace",INTEL)

    def test_reachable_dependency_cannot_vanish(self):
        graph=self.production_graph()
        del graph["resolution"]["feature"]
        with self.assertRaisesRegex(a.Refusal,"UV_FROZEN_GRAPH_DEPENDENCY_MISSING"):
            a.locked_package_selection(graph,"archeaxis-workspace",INTEL)

    def test_target_marker_does_not_infer_kernel_version_from_linux(self):
        graph=self.production_graph()
        graph["resolution"]["root"]["dependencies"].append(
            {"id":"normal","marker":"platform_release >= '23.0'"})
        with self.assertRaisesRegex(a.Refusal,"UV_FROZEN_GRAPH_MARKER_UNSUPPORTED"):
            a.locked_package_selection(graph,"archeaxis-workspace",ARM)

    def test_reachable_version_conflict_is_refused(self):
        graph=self.production_graph()
        graph["resolution"]["root"]["dependencies"].append({"id":"conflict"})
        graph["resolution"]["conflict"]={"kind":"package","name":"Demo_Package",
                                          "version":"2.0","dependencies":[]}
        with self.assertRaisesRegex(a.Refusal,"UV_FROZEN_GRAPH_AMBIGUOUS"):
            a.locked_package_selection(graph,"archeaxis-workspace",INTEL)

    def test_actual_installed_metadata_and_record(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();wh=root/"wheels";wh.mkdir()
            _,lock,meta,wheel=make_wheel(wh)
            ids=a.locked_wheels(wh,lock,{"demo":"1.0"},INTEL,"13.0")
            stage=root/"stage";site=stage/a.SITE;info=site/"demo-1.0.dist-info"
            info.mkdir(parents=True)
            files={"demo-1.0.dist-info/METADATA":meta,"demo-1.0.dist-info/WHEEL":wheel,
                   "demo.py":b"demo=1\n"}
            rows=[]
            for name,content in files.items():
                (site/name).write_bytes(content)
                digest=base64.urlsafe_b64encode(hashlib.sha256(content).digest()).rstrip(b"=").decode()
                rows.append((name,"sha256="+digest,str(len(content))))
            stream=io.StringIO();csv.writer(stream).writerows(rows+[("demo-1.0.dist-info/RECORD","","")])
            (info/"RECORD").write_text(stream.getvalue())
            a.verify_installed(stage,ids)
            (site/"demo.py").write_bytes(b"demo=2\n")
            with self.assertRaisesRegex(a.Refusal,"INSTALLED_RECORD_HASH"):
                a.verify_installed(stage,ids)
    def test_missing_installed_distribution_refused(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();(root/a.SITE).mkdir(parents=True)
            with self.assertRaisesRegex(a.Refusal,"INSTALLED_DISTRIBUTION_CLOSURE"):
                a.verify_installed(root,{"demo":("1.0","demo-1.0.dist-info",b"a",b"b")})

class SourceTests(unittest.TestCase):
    def test_real_git_worker_closure_includes_empty_file_and_donor(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();repo=root/"repo"
            source={"services/python-workers/document/worker.py":b"def worker(): pass\n",
                    "services/python-workers/__init__.py":b"","shared/helper.py":b"x=1\n"}
            plan=source_commit(repo,source)
            stage=root/"stage";stage.mkdir()
            for name,body in source.items():
                relative="workers/"+name.removeprefix("services/python-workers/") if name.startswith(
                    "services/python-workers/") else name
                p=stage/relative;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(body)
            with patch.object(a,"DONORS",{"shared/helper.py":"shared/helper.py"}):
                self.assertEqual(a.verify_worker_closure(stage,repo,plan),3)
                (stage/"workers/document/worker.py").write_bytes(b"wrong")
                with self.assertRaisesRegex(a.Refusal,"WORKER_SOURCE_IDENTITY"):
                    a.verify_worker_closure(stage,repo,plan)

    @unittest.skipUnless(shutil.which("uv"), "actual offline uv not installed")
    def test_actual_offline_uv_target_markers(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t).resolve();repo=root/"repo"
            project=b"""[project]
name = "synthetic-root"
version = "1.0.0"
requires-python = ">=3.12"
dependencies = ["demo==1.0", "armonly==2.0; sys_platform == 'darwin' and platform_machine == 'arm64'"]
"""
            lock=b"""version = 1
revision = 3
requires-python = ">=3.12"

[[package]]
name = "synthetic-root"
version = "1.0.0"
source = { virtual = "." }
dependencies = [{ name = "demo" }, { name = "armonly", marker = "sys_platform == 'darwin' and platform_machine == 'arm64'" }]

[package.metadata]
requires-dist = [{ name = "demo", specifier = "==1.0" }, { name = "armonly", marker = "sys_platform == 'darwin' and platform_machine == 'arm64'", specifier = "==2.0" }]

[[package]]
name = "demo"
version = "1.0"
source = { registry = "https://pypi.org/simple" }

[[package]]
name = "armonly"
version = "2.0"
source = { registry = "https://pypi.org/simple" }
"""
            plan=source_commit(repo,{"pyproject.toml":project,"uv.lock":lock})
            uv=Path(shutil.which("uv")).resolve()
            for target,wanted in [(INTEL,{"demo":"1.0"}),(ARM,{"demo":"1.0","armonly":"2.0"})]:
                result,_,digest=a.uv_resolution(repo,plan["source_commit"],target,
                                               uv,a.pre.digest(uv),root)
                self.assertEqual(result,wanted);self.assertEqual(digest,a.sha(lock))

if __name__=="__main__":
    unittest.main(verbosity=2)
