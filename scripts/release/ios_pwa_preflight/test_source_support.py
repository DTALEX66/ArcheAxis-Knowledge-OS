"""Linux-compatible isolated source/structure tests only, no Simulator or product data."""
import copy, hashlib, json, os, re, subprocess, tempfile, unittest
from pathlib import Path
import xml.etree.ElementTree as ET
from generate_project import generate, project_data, scheme_data, oid, APP, TEST, PROJECT
from source_guard import verify, Hold, FILES, ADDITIONS, BASE, TREE
from run_once import choose_runtime,choose_device_type,discover_web_app,FIXTURES,CACHE,APP_ID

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
    def test_frozen_source_inventory(self):
        self.assertEqual(len(FILES),13);self.assertEqual(len(ADDITIONS),7)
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
