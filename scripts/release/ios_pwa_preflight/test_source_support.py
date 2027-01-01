"""Linux-compatible isolated source/structure tests only, no Simulator or product data."""
import copy, contextlib, hashlib, io, json, os, re, subprocess, tempfile, unittest
from unittest.mock import patch
from pathlib import Path
import xml.etree.ElementTree as ET
from generate_project import generate, project_data, scheme_data, oid, APP, TEST, PROJECT
from source_guard import verify, Hold, FILES, ADDITIONS, BASE, TREE
from run_once import choose_runtime,choose_device_type,discover_web_app,FIXTURES,CACHE,APP_ID,Runner,command_stage,verify_mobile_lock,verify_installed_pdfjs,safe_server_contract_code,NPM_CI,PDFJS_VERSION,PDFJS_INTEGRITY,EXPECTED_MOBILE_BUILD

class TestStructure(unittest.TestCase):
    def test_project_object_graph(self):
        p=project_data(); o=p["objects"]
        self.assertEqual(len(o),25)
        self.assertEqual(o[p["rootObject"]]["targets"],[oid(22),oid(23)])
        self.assertEqual(o[oid(22)]["productType"],"com.apple.product-type.application")
        self.assertEqual(o[oid(23)]["productType"],"com.apple.product-type.bundle.ui-testing")
        self.assertEqual(o[oid(25)]["target"],oid(22))
        for k,v in o.items():
            self.assertRegex(k,r"^[0-9A-F]{24}$")
            for refkey in ("mainGroup","productRefGroup","buildConfigurationList","targetProxy","productReference","target","containerPortal","fileRef","remoteGlobalIDString"):
                if refkey in v:self.assertIn(v[refkey],o)
            for refkey in ("children","targets","files","dependencies","buildPhases","buildConfigurations"):
                for ref in v.get(refkey,[]):self.assertIn(ref,o)
        self.assertEqual(o[oid(17)]["buildSettings"]["TEST_TARGET_NAME"],APP)
    def test_actual_generation_and_shared_scheme(self):
        with tempfile.TemporaryDirectory() as d:
            p=generate(Path(d)/"fresh")
            text=(p/"project.pbxproj").read_text(encoding="utf-8")
            self.assertTrue(text.startswith("// !$*UTF8*$!\n{"))
            self.assertEqual(text.count('"isa" ='),25)
            # Structural parser handles strings/escaped tokens, parentheses and
            # braces; this is not an Xcode plist compiler.
            tokens=re.findall(r'"(?:\\.|[^"\\])*"|[{}()=;,]|-?\d+',text.split("\n",1)[1])
            pos=0
            def parse():
                nonlocal pos
                token=tokens[pos];pos+=1
                if token=="{":
                    out={}
                    while tokens[pos]!="}":
                        key=json.loads(tokens[pos]);pos+=1
                        self.assertEqual(tokens[pos],"=");pos+=1
                        out[key]=parse()
                        self.assertEqual(tokens[pos],";");pos+=1
                    pos+=1;return out
                if token=="(":
                    out=[]
                    while tokens[pos]!=")":
                        out.append(parse())
                        self.assertEqual(tokens[pos],",");pos+=1
                    pos+=1;return out
                return json.loads(token)
            restored=parse();self.assertEqual(pos,len(tokens));self.assertEqual(restored,project_data())
            x=ET.parse(p/"xcshareddata"/"xcschemes"/(PROJECT+".xcscheme"))
            refs=x.findall(".//TestableReference/BuildableReference")
            self.assertEqual(len(refs),1);self.assertEqual(refs[0].get("BlueprintIdentifier"),oid(23))
            self.assertEqual(x.find(".//TestableReference").get("parallelizable"),"NO")
            for name in ("AAOSProbeApp.swift","AAOSInstalledWebUI.swift"):
                self.assertEqual((p.parent/name).read_bytes(),(Path(__file__).parent/name).read_bytes())
            # No native webview fallback in the App carrier.
            self.assertNotIn("import WebKit",(p.parent/"AAOSProbeApp.swift").read_text())
    def test_runtime_exact(self):
        payload={"runtimes":[{"identifier":"com.apple.CoreSimulator.SimRuntime.iOS-26-5","version":"26.5","isAvailable":True}]}
        self.assertEqual(choose_runtime(payload),"com.apple.CoreSimulator.SimRuntime.iOS-26-5")
        with self.assertRaises(Hold):choose_runtime({"runtimes":[{**payload["runtimes"][0],"isAvailable":False}]})
        with self.assertRaises(Hold):choose_runtime({"runtimes":payload["runtimes"]*2})
        self.assertEqual(choose_device_type({"devicetypes":[{"name":"iPhone 17","identifier":"com.apple.CoreSimulator.SimDeviceType.iPhone-17"}]}),"com.apple.CoreSimulator.SimDeviceType.iPhone-17")
        with self.assertRaises(Hold):choose_device_type({"devicetypes":[]})
    def test_unique_observed_new_app_only(self):
        labels={"星环"}
        before={"com.apple.mobilesafari":{},"old.app":{"CFBundleDisplayName":"星环"}}
        valid={"CFBundleDisplayName":"星环","CFBundleIdentifier":"actual.web.app"}
        after={**before,"actual.web.app":valid,APP_ID:{"CFBundleDisplayName":"星环"}}
        self.assertEqual(discover_web_app(before,after,labels),"actual.web.app")
        cases=[before,{**before,"actual.web.app":{**valid,"CFBundleIdentifier":"mismatch"}},
               {**after,"ambiguous.web.app":{"CFBundleDisplayName":"星环"}},
               {**before,"actual.web.app":{"CFBundleDisplayName":"wrong"}}]
        for candidate in cases:
            with self.assertRaises(Hold):discover_web_app(before,candidate,labels)
    def test_official_command_labels_and_fail_closed(self):
        self.assertEqual(command_stage(["xcrun","simctl","list","-j","runtimes"]),"SIMCTL_LIST_RUNTIMES")
        self.assertEqual(command_stage(["xcrun","simctl","list","-j","devicetypes"]),"SIMCTL_LIST_DEVICE_TYPES")
        self.assertEqual(command_stage(["xcrun","simctl","openurl","secret-udid","http://127.0.0.1:4178/"]),"SIMCTL_OPENURL")
        self.assertEqual(command_stage(["xcodebuild","-project","/private/path","-list"]),"XCODE_PROJECT_LIST")
        with self.assertRaises(Hold):command_stage(["unknown","private"])
    def test_command_timeout_returncode_and_safe_output(self):
        runner=Runner(Path.cwd(),Path.cwd())
        args=["xcrun","simctl","list","-j","runtimes"]
        stream=io.StringIO()
        with contextlib.redirect_stdout(stream), patch("run_once.subprocess.run",side_effect=subprocess.TimeoutExpired(args,120)) as process:
            with self.assertRaisesRegex(Hold,"RUNNER_COMMAND_TIMEOUT_SIMCTL_LIST_RUNTIMES"):
                runner.command(args,120)
            self.assertEqual(process.call_args.kwargs["timeout"],120)
            self.assertEqual(process.call_count,1)
        rows=[json.loads(x.split(" ",1)[1]) for x in stream.getvalue().splitlines()]
        self.assertEqual([x["state"] for x in rows],["START","TIMEOUT"])
        self.assertTrue(all(x["command"]=="SIMCTL_LIST_RUNTIMES" and x["timeout_seconds"]==120 for x in rows))
        for result,expected,state in [
            (OSError(2,"private stderr secret"),"RUNNER_COMMAND_UNAVAILABLE_SIMCTL_LIST_RUNTIMES","UNAVAILABLE"),
            (subprocess.CompletedProcess(args,7,b"secret stdout",b"secret stderr"),"RUNNER_COMMAND_FAILED_SIMCTL_LIST_RUNTIMES","EXIT")]:
            stream=io.StringIO()
            settings={"side_effect":result} if isinstance(result,Exception) else {"return_value":result}
            with contextlib.redirect_stdout(stream),patch("run_once.subprocess.run",**settings) as process:
                with self.assertRaisesRegex(Hold,expected):runner.command(args,120)
            self.assertEqual(process.call_count,1)
            self.assertNotIn("secret",stream.getvalue())
            self.assertEqual(json.loads(stream.getvalue().splitlines()[-1].split(" ",1)[1])["state"],state)
        stream=io.StringIO()
        with contextlib.redirect_stdout(stream),patch("run_once.subprocess.run",return_value=subprocess.CompletedProcess(args,0,b"actual JSON",b"secret stderr")) as process:
            self.assertEqual(runner.command(args,120),b"actual JSON")
        self.assertNotIn("secret",stream.getvalue());self.assertNotIn("actual JSON",stream.getvalue())
    def test_runtime_and_device_enum_are_bounded_once_then_gate(self):
        source=(Path(__file__).parent/"run_once.py").read_text()
        self.assertEqual(source.count('self.sim("list","-j","runtimes",timeout=120)'),1)
        self.assertEqual(source.count('self.sim("list","-j","devicetypes",timeout=120)'),1)
        self.assertLess(source.index('runtime=choose_runtime'),source.index('self.sim("create"'))
        self.assertLess(source.index('type_id=choose_device_type'),source.index('self.sim("create"'))
    def test_exact_locked_production_restore_and_origin_order(self):
        self.assertEqual(command_stage(list(NPM_CI)),"NPM_CI_MOBILE_LOCKED")
        self.assertIn("--omit=dev",NPM_CI);self.assertIn("--omit=optional",NPM_CI)
        self.assertIn("--ignore-scripts",NPM_CI);self.assertIn("--fetch-retries=0",NPM_CI)
        self.assertIn("--registry=https://registry.npmjs.org/",NPM_CI)
        self.assertIn("--replace-registry-host=always",NPM_CI)
        self.assertEqual(EXPECTED_MOBILE_BUILD,"aaos-mobile-385680315d91be13")
        source=(Path(__file__).parent/"run_once.py").read_text()
        self.assertLess(source.index("self.prepare_origin()"),source.index('runtime=choose_runtime'))
        self.assertLess(source.index("self.command(list(NPM_CI)"),source.index('self.process=subprocess.Popen(["node","mobile/server.mjs"]'))
        self.assertLess(source.index('self.build=source_headers()'),source.index('self.sim("create"'))
    def test_lock_and_installed_pdfjs_gates(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);mobile=root/"mobile";mobile.mkdir()
            package={"dependencies":{"pdfjs-dist":PDFJS_VERSION}}
            lock={"lockfileVersion":3,"packages":{"":{"dependencies":package["dependencies"]},"node_modules/pdfjs-dist":{
                "version":PDFJS_VERSION,"integrity":PDFJS_INTEGRITY,"license":"Apache-2.0",
                "resolved":"https://registry.npmmirror.com/pdfjs-dist/-/pdfjs-dist-6.4.299.tgz",
                "optionalDependencies":{"@napi-rs/canvas":"^1.0.10"}}}}
            (mobile/"package.json").write_text(json.dumps(package));path=mobile/"package-lock.json";path.write_text(json.dumps(lock))
            self.assertEqual(verify_mobile_lock(root),mobile)
            changed=copy.deepcopy(lock);changed["packages"]["node_modules/pdfjs-dist"]["integrity"]="sha512-other"
            path.write_text(json.dumps(changed))
            with self.assertRaisesRegex(Hold,"MOBILE_PDFJS_LOCK_IDENTITY"):verify_mobile_lock(root)
            pdf=mobile/"node_modules"/"pdfjs-dist";(pdf/"legacy"/"build").mkdir(parents=True)
            (pdf/"package.json").write_text(json.dumps({"name":"pdfjs-dist","version":PDFJS_VERSION,"license":"Apache-2.0"}))
            for name in ("legacy/build/pdf.mjs","legacy/build/pdf.worker.mjs","LICENSE"):(pdf/name).write_text("synthetic, not real PDF.js")
            self.assertEqual(set(verify_installed_pdfjs(mobile)),{"legacy/build/pdf.mjs","legacy/build/pdf.worker.mjs","LICENSE"})
            (pdf/"legacy/build/pdf.mjs").unlink()
            with self.assertRaisesRegex(Hold,"MOBILE_PDFJS_REQUIRED_ASSET"):verify_installed_pdfjs(mobile)
    def test_safe_server_failure_category(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"server.log"
            p.write_text("MOBILE ASSETS UNVERIFIED [CODE_ASSET_UNREADABLE] secret file /private/path")
            self.assertEqual(safe_server_contract_code(p),"CODE_ASSET_UNREADABLE")
            p.write_text("private data only")
            self.assertIsNone(safe_server_contract_code(p))
    def test_frozen_source_inventory(self):
        self.assertEqual(len(FILES),15);self.assertEqual(len(ADDITIONS),7)
        self.assertEqual(len(CACHE),16);self.assertEqual(len(set(CACHE)),16)
        self.assertEqual(len(FIXTURES),2)
        self.assertNotIn("mobile/server.mjs",ADDITIONS)
        self.assertRegex(BASE,r"^[a-f0-9]{40}$");self.assertRegex(TREE,r"^[a-f0-9]{40}$")
    def test_local_synthetic_git_guards(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name)
            def git(*args):
                return subprocess.check_output(["git","-C",str(root),*args],stderr=subprocess.DEVNULL).decode().strip()
            git("init","--quiet");git("config","user.email","synthetic@example.invalid");git("config","user.name","synthetic")
            (root/"mobile").mkdir();p=root/"mobile"/"fixture.txt";p.write_text("frozen synthetic",encoding="utf-8")
            git("add",".");git("commit","-m","base");base=git("rev-parse","HEAD");tree=git("rev-parse","HEAD^{tree}")
            files={"mobile/fixture.txt":git("hash-object","mobile/fixture.txt")}
            (root/"diagnostic").mkdir();(root/"diagnostic"/"only.txt").write_text("addition")
            git("add",".");git("commit","-m","diagnostic");head=git("rev-parse","HEAD")
            add=("diagnostic/only.txt",)
            self.assertEqual(verify(root,head,base,tree,files,add)["parent"],base)
            for arguments in [(head,base,"0"*40,files,add),(head,"0"*40,tree,files,add),
                              ("0"*40,base,tree,files,add),(head,base,tree,{"mobile/fixture.txt":"0"*40},add),
                              (head,base,tree,files,("different",))]:
                with self.assertRaises(Hold):verify(root,*arguments)
            p.write_text("uncommitted different")
            with self.assertRaises(Hold):verify(root,head,base,tree,files,add)
            git("checkout","--","mobile/fixture.txt")
            self.assertEqual(verify(root,head,base,tree,files,add)["source_paths"],1)

if __name__=="__main__":unittest.main()
