"""Mac native-header and exact staging admission tests. No binary is executed."""
from __future__ import annotations

import copy
import hashlib
import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scripts.runtime import macos_arm64_resources as gate
from scripts.runtime import runtime_resources as common


def sha(data):
    return hashlib.sha256(data).hexdigest()


def header(*, cpu=gate.CPU_TYPE_ARM64, subtype=0, platform=gate.PLATFORM_MACOS,
           kind=gate.MH_EXECUTE, commands=None):
    # Explicitly header-only synthetic bytes: not a linked executable or native claim.
    commands = commands if commands is not None else [
        struct.pack("<6I", gate.LC_BUILD_VERSION, 24, platform, 0x000b0000, 0x000f0000, 0)
    ]
    blob = b"".join(commands)
    return struct.pack("<8I", gate.MH_MAGIC_64, cpu, subtype, kind, len(commands),
                       len(blob), 0, 0) + blob


class MacStage:
    def __init__(self, root):
        self.root = root
        self.members = {}
        for folder in gate.DIRECTORIES:
            (root / folder).mkdir()
        self.add(gate.CORE, header(), executable=True)
        self.add(gate.PYTHON, header(), executable=True)
        self.add("runtime/lib/python3.12/sample.so", header(kind=gate.MH_BUNDLE))
        self.add("runtime/bin/sample-helper", header(), executable=True)
        self.add("runtime/bin/sample-script", b"#!/bin/sh\n# inert test fixture: never launched\n", executable=True)
        self.add(gate.TRANSPORT, b"# synthetic transport member\n")
        self.add(gate.SCHEDULER, b"# synthetic scheduler member\n")
        self.authority = json.loads(gate.SOURCE_ROUTES.read_text())["routes"]
        self.routes = {"archive.inventory": self.authority["archive.inventory"],
                       "subtitles.structure": self.authority["subtitles.structure"]}
        for names in self.routes.values():
            for name in names:
                self.add("workers/" + name, b"# synthetic route member; not executed\n")
        self.profile = {"schema": "archeaxis.worker-profile/v1",
                        "python": gate.PYTHON, "script": gate.TRANSPORT, "staging": "data/worker-staging",
                        "routes": [{"capability": k, "script": "workers/" + v[0]} for k,v in self.routes.items()]}
        self.sync_routes()
        self.manifest = {"schema": "archeaxis.backend-runtime/v1", "target": gate.TARGET,
                         "files": self.members}
        self.seal()

    def add(self, relative, data, *, executable=False):
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        path.chmod(0o755 if executable else 0o644)
        self.members[relative] = {"bytes":len(data), "sha256":sha(data)}

    def sync_routes(self):
        self.add(gate.ROUTES, json.dumps({"schema":"archeaxis.worker-routes/v1",
                 "routes":self.routes}).encode())
        self.add(gate.PROFILE, json.dumps(self.profile).encode())

    def seal(self):
        raw = json.dumps(self.manifest).encode()
        (self.root / gate.MANIFEST).write_bytes(raw)
        self.pin = sha(raw)

    def check(self):
        self.seal()
        return gate.verify_macos_arm64_resources(self.root, self.pin)


@unittest.skipUnless(os.name == "posix", "Mac resource mode admission needs POSIX file-mode semantics")
class MacResources(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        # Use the canonical temp path; macOS /var and /tmp can themselves be aliases.
        self.root = Path(self.tmp.name).resolve()
        self.stage = MacStage(self.root)

    def tearDown(self):
        self.tmp.cleanup()

    def refuse(self, pattern):
        with self.assertRaisesRegex(ValueError, pattern):
            self.stage.check()

    def test_exact_admission_is_read_only_and_never_claims_native(self):
        before = {p.relative_to(self.root).as_posix(): (p.stat().st_size, sha(p.read_bytes()))
                  for p in self.root.rglob("*") if p.is_file()}
        receipt = gate.verify_macos_arm64_resources(self.root, self.stage.pin)
        after = {p.relative_to(self.root).as_posix(): (p.stat().st_size, sha(p.read_bytes()))
                 for p in self.root.rglob("*") if p.is_file()}
        self.assertEqual(before, after)
        self.assertEqual(receipt["status"], "INVENTORY_AND_NATIVE_HEADERS_MATCH")
        self.assertEqual(receipt["native_qualification"], "NOT_RUN")
        self.assertIs(receipt["packaging_authorized"], False)
        self.assertEqual(set(receipt["native_headers"]), {gate.CORE,gate.PYTHON,
                            "runtime/lib/python3.12/sample.so","runtime/bin/sample-helper"})
        self.assertEqual(receipt["declared_routes"],sorted(self.stage.routes))
        self.assertEqual(receipt["source_routes_not_declared"],sorted(set(self.stage.authority)-set(self.stage.routes)))

    def test_cli_exit_codes_and_unqualified_receipt(self):
        args=[sys.executable,"-B",str(Path(gate.__file__)),"--resource-root",str(self.root)]
        valid=subprocess.run(args+["--manifest-sha256",self.stage.pin],capture_output=True,text=True)
        self.assertEqual(valid.returncode,0,valid.stderr)
        self.assertEqual(json.loads(valid.stdout)["native_qualification"],"NOT_RUN")
        invalid=subprocess.run(args+["--manifest-sha256","0"*64],capture_output=True,text=True)
        self.assertEqual(invalid.returncode,2,invalid.stderr)
        self.assertEqual(json.loads(invalid.stdout)["status"],"REFUSED")

    def test_windows_manifest_cannot_be_mac(self):
        self.stage.manifest["target"]="x86_64-pc-windows-msvc"
        self.refuse("explicit macOS arm64")
        del self.stage.manifest["target"]
        self.refuse("explicit macOS arm64")

    def test_manifest_pin_and_duplicate_field(self):
        with self.assertRaisesRegex(ValueError,"differs from its pin"):
            gate.verify_macos_arm64_resources(self.root,"0"*64)
        raw=(self.root/gate.MANIFEST).read_bytes()
        raw=raw[:-1]+b',"target":"aarch64-apple-darwin"}'
        (self.root/gate.MANIFEST).write_bytes(raw)
        with self.assertRaisesRegex(ValueError,"Duplicate backend manifest"):
            gate.verify_macos_arm64_resources(self.root,sha(raw))

    def test_relative_root_refused(self):
        with self.assertRaisesRegex(ValueError,"root must be absolute"):
            gate.verify_macos_arm64_resources(Path("relative"),self.stage.pin)

    def test_windows_resource_and_optional_claim_refused(self):
        self.stage.add("runtime/dependency.dll",b"synthetic foreign file")
        self.refuse("Windows-specific")
        (self.root/"runtime/dependency.dll").unlink()
        self.stage.members.pop("runtime/dependency.dll")
        self.stage.manifest["openmaic_scene_build"]={"status":"INCLUDED","node_sha256":"a"*64}
        self.refuse("Windows-pinned optional")

    def test_native_x86_elf_and_pe_core_refused(self):
        for payload in (header(cpu=0x01000007), b"\x7fELF"+b"\x00"*100, b"MZ"+b"\x00"*100):
            with self.subTest(prefix=payload[:4]):
                self.stage.add(gate.CORE,payload,executable=True)
                self.refuse("thin baseline arm64")

    def test_native_ios_wrong_target_and_thin_layout(self):
        self.stage.add(gate.CORE,header(platform=2),executable=True)
        self.refuse("macOS platform")
        self.stage.add(gate.CORE,b"\xca\xfe\xba\xbe"+b"\x00"*100,executable=True)
        self.refuse("thin baseline arm64")
        self.stage.add(gate.CORE,header(subtype=2),executable=True)
        self.refuse("thin baseline arm64")

    def test_python_non_executable_or_wrong_filetype(self):
        self.stage.add(gate.PYTHON,header())
        self.refuse("execute bit")
        self.stage.add(gate.PYTHON,header(kind=gate.MH_DYLIB),executable=True)
        self.refuse("file type")

    def test_foreign_native_extension_and_helper_refused(self):
        ext="runtime/lib/python3.12/sample.so"
        self.stage.add(ext,header(kind=gate.MH_BUNDLE,cpu=0x01000007))
        self.refuse("thin baseline arm64")
        self.stage.add(ext,header(kind=gate.MH_BUNDLE))
        self.stage.add("runtime/bin/sample-helper",header(platform=7),executable=True)
        self.refuse("macOS platform")

    def test_missing_platform_duplicate_or_bad_commands(self):
        self.stage.add(gate.CORE,header(commands=[struct.pack("<2I",1,8)]),executable=True)
        self.refuse("macOS platform")
        cmd=struct.pack("<6I",gate.LC_BUILD_VERSION,24,1,0,0,0)
        self.stage.add(gate.CORE,header(commands=[cmd,cmd]),executable=True)
        self.refuse("macOS platform")
        self.stage.add(gate.CORE,header(commands=[struct.pack("<2I",1,4)]),executable=True)
        self.refuse("load-command size")
        self.stage.add(gate.CORE,header()[:20],executable=True)
        self.refuse("Truncated Mach-O")

    def test_worker_identity_and_scheduler_required(self):
        self.stage.profile["python"]="runtime/python.exe"
        self.stage.sync_routes()
        self.refuse("Invalid Mac worker")
        self.stage.profile["python"]=gate.PYTHON
        self.stage.profile["routes"][0]["script"]="workers/document/worker_pdf.py"
        self.stage.sync_routes()
        self.refuse("routes differ")
        self.stage.profile["routes"][0]["script"]="workers/"+self.stage.routes["archive.inventory"][0]
        self.stage.sync_routes()
        (self.root/gate.SCHEDULER).unlink()
        self.stage.members.pop(gate.SCHEDULER)
        self.refuse("worker input absent")

    def test_matched_but_unknown_worker_route_refused(self):
        self.stage.routes["unknown.synthetic"]=["transport/text_ndjson.py"]
        self.stage.profile["routes"].append({"capability":"unknown.synthetic","script":gate.TRANSPORT})
        self.stage.sync_routes()
        self.refuse("not bound to current source")

    def test_duplicate_route_and_profile_relative_staging(self):
        self.stage.profile["routes"].append(copy.deepcopy(self.stage.profile["routes"][0]))
        self.stage.sync_routes()
        self.refuse("Duplicate worker profile")
        self.stage.profile["routes"].pop()
        self.stage.profile["staging"]="../real-user-data"
        self.stage.sync_routes()
        self.refuse("Invalid Mac worker")

    def test_tampering_unmanifested_and_top_level_data_refused(self):
        (self.root/gate.TRANSPORT).write_bytes(b"changed")
        self.refuse("Member identity mismatch")
        self.stage.add(gate.TRANSPORT,b"# repaired synthetic member")
        (self.root/"workers/extra.txt").write_bytes(b"extra")
        self.refuse("Unmanifested or missing")
        (self.root/"workers/extra.txt").unlink()
        (self.root/"data").mkdir()
        self.refuse("top-level Mac resources")

    def test_case_alias_and_noncanonical_names_refused(self):
        self.stage.add("workers/Case.txt",b"one")
        # Use a declared alias rather than relying on a case-sensitive host FS.
        self.stage.members["workers/case.txt"]=self.stage.members["workers/Case.txt"]
        self.refuse("Mac resource alias")
        self.stage.members.pop("workers/case.txt")
        self.stage.add("workers/é.txt", b"normalized")
        self.stage.members["workers/e\u0301.txt"]=self.stage.members["workers/é.txt"]
        self.refuse("Mac resource alias")
        self.stage.members.pop("workers/e\u0301.txt")
        self.stage.members["workers/../private.txt"]={"bytes":0,"sha256":sha(b"")}
        self.refuse("noncanonical member path")

    def test_symlink_and_hardlink_refused(self):
        target=self.root/gate.TRANSPORT
        link=self.root/"workers/fixture-link.txt"
        try:
            link.symlink_to(target)
        except OSError as error:
            self.skipTest(str(error))
        self.stage.members["workers/fixture-link.txt"]=self.stage.members[gate.TRANSPORT]
        self.refuse("linked development path")
        link.unlink()
        os.link(target,link)
        self.refuse("independent regular file")

    def test_windows_verifier_does_not_accept_mac_names(self):
        with self.assertRaisesRegex(ValueError,"Invalid formal worker launch"):
            common.verify_worker_contract(self.root,self.stage.members)


class WindowsRouteRegression(unittest.TestCase):
    def test_existing_vc_cohort_and_profile_route_rules_remain(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp).resolve()
            (root/"workers").mkdir()
            routes={"schema":"archeaxis.worker-routes/v1","routes":{"pdf.extract":["document/worker_pdf.py"]}}
            profile={"schema":"archeaxis.worker-profile/v1","python":"runtime/python.exe",
                     "script":"workers/transport/text_ndjson.py","staging":"data/worker-staging",
                     "routes":[{"capability":"pdf.extract","script":"workers/document/worker_pdf.py"}]}
            def save():
                (root/"worker-profile.json").write_text(json.dumps(profile))
                (root/"workers/routes.json").write_text(json.dumps(routes))
            save()
            members={name:{"bytes":1,"sha256":"a"*64} for name in
                     ("runtime/python.exe","workers/transport/text_ndjson.py","core/archeaxis-api.exe",
                      "workers/routes.json","workers/document/worker_pdf.py")}
            for name in ("vcruntime140.dll","vcruntime140_1.dll"):
                for prefix in ("","core/","runtime/"):
                    members[prefix+name]={"bytes":1,"sha256":"b"*64}
            common.verify_worker_contract(root,members)
            members["runtime/vcruntime140.dll"]={"bytes":1,"sha256":"c"*64}
            with self.assertRaisesRegex(ValueError,"VC runtime copies differ"):
                common.verify_worker_contract(root,members)
            members["runtime/vcruntime140.dll"]={"bytes":1,"sha256":"b"*64}
            profile["routes"][0]["script"]="workers/document/wrong.py";save()
            with self.assertRaisesRegex(ValueError,"routes differ"):
                common.verify_worker_contract(root,members)


if __name__ == "__main__":
    unittest.main()
