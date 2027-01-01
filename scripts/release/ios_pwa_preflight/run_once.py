"""One bounded standard hosted macOS iOS Simulator run; no actual runner action until invoked on approved branch."""
from __future__ import annotations
from pathlib import Path
import hashlib, http.server, json, os, plistlib, re, socket, subprocess, sys, tempfile, threading, time, urllib.request
from generate_project import generate, APP_ID, TEST_ID, PROJECT, TEST
from source_guard import workflow, Hold, need

PORT=4178
FIXTURE_PORT=4179
CACHE=("/", "/app.css", "/app.js", "/exchange.js", "/app.webmanifest", "/brand-icon.png",
 "/brand-icon-192.png", "/brand-icon-512.png", "/brand-glass.png", "/arch.webp", "/leaf.webp",
 "/city.webp", "/wave.webp", "/pdf.mjs", "/pdf.worker.mjs", "/NOTICE.txt")
FIXTURES={
 "AAOS-iOS-page2.pdf":("潮汐观测手册.pdf",1297,"6be401e8cbddfde51740248d201847d36bdbc0ed5131b200155d5d476a51f168"),
 "AAOS-iOS-cue2.srt":("月球引力与潮汐.srt",180,"7f04fd06afa9cf58513a136eea85c77574ab97f287d1ba268661023ef5de41fc"),
}
PASS_PREFIX="AAOS_IOS_PWA|PASS|"
STOP_PREFIX="AAOS_IOS_PWA|HOLD|"
PDFJS_VERSION="6.4.299"
PDFJS_INTEGRITY="sha512-AVl138zALtfaAPvADulE0PZThbYzCBS79nL4pOSL/6Sm/4AH5A21BD9VHt97OlCuzJuCpmeZtAtkinisF4Vb1g=="
EXPECTED_MOBILE_BUILD="aaos-mobile-385680315d91be13"  # same frozen common source verified on Android
NPM_CI=("npm","ci","--prefix","mobile","--omit=dev","--omit=optional","--ignore-scripts","--no-audit","--no-fund",
 "--registry=https://registry.npmjs.org/","--replace-registry-host=always","--fetch-retries=0","--fetch-timeout=60000","--package-lock=true")
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**k): return None
OPENER=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
def get(port,path,timeout=3):
    req=urllib.request.Request(f"http://127.0.0.1:{port}"+path,method="GET")
    with OPENER.open(req,timeout=timeout) as response:return response.status,response.headers,response.read()
def port_unavailable(port):
    with socket.socket() as con:
        con.settimeout(1);return con.connect_ex(("127.0.0.1",port))!=0
def wait_for(predicate,seconds=30):
    until=time.monotonic()+seconds
    while time.monotonic()<until:
        if predicate():return True
        time.sleep(.3)
    return bool(predicate())
def source_headers():
    build=None
    for path in CACHE+("/sw.js",):
        status,headers,body=get(PORT,path,timeout=10)
        this=headers.get("X-AAOS-Mobile-Build")
        need(status==200 and len(body)>0 and re.fullmatch(r"aaos-mobile-[a-f0-9]{16}",this or ""),"SOURCE_HTTP_BUILD_HEADER")
        if build is None: build=this
        need(this==build,"SOURCE_HTTP_WRONG_BUILD")
        if path=="/sw.js":need(("const version='"+build+"'").encode() in body,"SOURCE_DYNAMIC_SW_VERSION")
    need(build==EXPECTED_MOBILE_BUILD,"SOURCE_HTTP_BUILD_NOT_EXACT_COMMON")
    return build

def verify_mobile_lock(root):
    mobile=Path(root)/"mobile"
    package=json.loads((mobile/"package.json").read_text())
    lock=json.loads((mobile/"package-lock.json").read_text())
    row=lock.get("packages",{}).get("node_modules/pdfjs-dist",{})
    need(package.get("dependencies")=={"pdfjs-dist":PDFJS_VERSION},"MOBILE_PACKAGE_DEPENDENCY")
    need(lock.get("lockfileVersion")==3 and lock.get("packages",{}).get("",{}).get("dependencies")==package["dependencies"],"MOBILE_PACKAGE_LOCK_ROOT")
    need(row.get("version")==PDFJS_VERSION and row.get("integrity")==PDFJS_INTEGRITY and row.get("license")=="Apache-2.0",
         "MOBILE_PDFJS_LOCK_IDENTITY")
    need(row.get("resolved")=="https://registry.npmmirror.com/pdfjs-dist/-/pdfjs-dist-6.4.299.tgz","MOBILE_PDFJS_LOCK_ORIGIN")
    need(set(row.get("optionalDependencies",{}))=={"@napi-rs/canvas"},"MOBILE_PDFJS_OPTIONAL_CLOSURE")
    return mobile

def verify_installed_pdfjs(mobile):
    root=(mobile/"node_modules"/"pdfjs-dist")
    need(root.is_dir() and not root.is_symlink() and root.resolve().is_relative_to(mobile.resolve()),"MOBILE_PDFJS_INSTALL_ROOT")
    package=root/"package.json"
    need(package.is_file() and not package.is_symlink(),"MOBILE_PDFJS_INSTALLED_METADATA")
    data=json.loads(package.read_text())
    need(data.get("name")=="pdfjs-dist" and data.get("version")==PDFJS_VERSION and data.get("license")=="Apache-2.0","MOBILE_PDFJS_INSTALLED_IDENTITY")
    evidence={}
    for name in ("legacy/build/pdf.mjs","legacy/build/pdf.worker.mjs","LICENSE"):
        path=root/name
        need(path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(root.resolve()),"MOBILE_PDFJS_REQUIRED_ASSET")
        data=path.read_bytes()
        need(len(data)>0,"MOBILE_PDFJS_EMPTY_ASSET")
        evidence[name]={"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest()}
    return evidence

def safe_server_contract_code(path):
    # A public fixed AssetContractError category only; never print raw log text.
    try:
        with path.open("rb") as stream: data=stream.read(32768).decode("utf-8",errors="replace")
    except OSError:return None
    match=re.search(r"MOBILE ASSETS UNVERIFIED \[([A-Z][A-Z0-9_]{2,63})\]",data)
    return match.group(1) if match else None

class FixtureHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self,fmt,*args):pass
    def do_GET(self):
        if self.headers.get("Host") not in (f"127.0.0.1:{FIXTURE_PORT}",f"localhost:{FIXTURE_PORT}"):
            self.send_error(404);return
        if self.path=="/":
            data=("<!doctype html><html><meta name='viewport' content='width=device-width'><h1>AAOS synthetic fixture files</h1>"
                "<p><a download href='/AAOS-iOS-page2.pdf'>Download PDF fixture</a></p>"
                "<p><a download href='/AAOS-iOS-cue2.srt'>Download SRT fixture</a></p></html>").encode()
            mime="text/html; charset=utf-8";name=None
        else:
            key=self.path.removeprefix("/")
            if key not in self.server.fixture_files:
                self.send_error(404);return
            name=key;data=self.server.fixture_files[key];mime="application/octet-stream"
        self.send_response(200);self.send_header("Content-Type",mime)
        self.send_header("Cache-Control","no-store");self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Content-Length",str(len(data)))
        if name:self.send_header("Content-Disposition",f'attachment; filename="{name}"')
        self.end_headers();self.wfile.write(data);self.wfile.flush()
        if name:self.server.requested.add(name)
def make_fixtures(root,tmp):
    dest=tmp/"fixtures"
    subprocess.run([sys.executable,str(root/"mobile/fixture.py"),str(dest)],cwd=root,check=True,timeout=20)
    files={}
    for new,(old,n,digest) in FIXTURES.items():
        b=(dest/old).read_bytes()
        need(len(b)==n and hashlib.sha256(b).hexdigest()==digest,"SYNTHETIC_FIXTURE_IDENTITY")
        files[new]=b
    return files
def choose_runtime(payload):
    rows=[r for r in payload.get("runtimes",[]) if r.get("identifier")=="com.apple.CoreSimulator.SimRuntime.iOS-26-5" and r.get("version")=="26.5" and r.get("isAvailable") is True]
    need(len(rows)==1,"RUNNER_IOS_26_5_RUNTIME_UNAVAILABLE")
    return rows[0]["identifier"]
def choose_device_type(payload):
    rows=[r for r in payload.get("devicetypes",[]) if r.get("name")=="iPhone 17" and r.get("identifier")=="com.apple.CoreSimulator.SimDeviceType.iPhone-17"]
    need(len(rows)==1,"RUNNER_IPHONE17_UNAVAILABLE")
    return rows[0]["identifier"]
def discover_web_app(before,after,labels):
    """Only official observed app metadata can bind a new application proxy."""
    need(isinstance(before,dict) and isinstance(after,dict),"HOME_METADATA_NOT_AVAILABLE")
    forbidden={"com.apple.mobilesafari","com.apple.springboard","com.apple.DocumentsApp",APP_ID,TEST_ID}
    matched=[]
    for key,record in after.items():
        if key in before or key in forbidden or not isinstance(record,dict):continue
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]{2,255}",key):continue
        bundle=record.get("CFBundleIdentifier",key)
        if bundle!=key:continue
        if labels.intersection([str(record.get("CFBundleDisplayName","")),str(record.get("CFBundleName",""))]):
            matched.append(key)
    need(len(matched)==1,"STANDALONE_PROXY_NOT_OBSERVED")
    return matched[0]

def command_stage(args):
    """Map only this harness's fixed official commands to safe evidence labels."""
    key=tuple(args)
    if key==("uname","-m"):return "UNAME_MACHINE"
    if key==("xcodebuild","-version"):return "XCODE_VERSION"
    if key==("node","--version"):return "NODE_VERSION"
    if key==("npm","--version"):return "NPM_VERSION"
    if key==NPM_CI:return "NPM_CI_MOBILE_LOCKED"
    if key[:3]==("xcrun","simctl","list") and key[3:4]==("-j",):
        labels={"runtimes":"SIMCTL_LIST_RUNTIMES","devicetypes":"SIMCTL_LIST_DEVICE_TYPES","devices":"SIMCTL_LIST_DEVICES"}
        if len(key)==5 and key[4] in labels:return labels[key[4]]
    if key[:2]==("xcrun","simctl") and len(key)>=3:
        labels={"create":"SIMCTL_CREATE","boot":"SIMCTL_BOOT","bootstatus":"SIMCTL_BOOTSTATUS","openurl":"SIMCTL_OPENURL",
                "listapps":"SIMCTL_LISTAPPS","shutdown":"SIMCTL_SHUTDOWN"}
        if key[2] in labels:return labels[key[2]]
    if key[:2]==("plutil","-lint"):return "PLUTIL_LINT"
    if key[:2]==("plutil","-convert"):return "PLUTIL_CONVERT"
    if key[:2]==("xcodebuild","-project") and key[-1:]==("-list",):return "XCODE_PROJECT_LIST"
    raise Hold("UNRECOGNIZED_DIAGNOSTIC_COMMAND")

class Runner:
    def __init__(self,root,tmp):
        self.root=Path(root);self.tmp=Path(tmp);self.deadline=time.monotonic()+36*60
        self.env={**os.environ,"DEVELOPER_DIR":"/Applications/Xcode_26.6.app/Contents/Developer",
                  "PYTHONDONTWRITEBYTECODE":"1"}
        self.env.pop("AAOS_DESIGN_ROOT",None)
        # No account secrets are needed by the simulator, source server or harness.
        for key in ("GH_TOKEN","GITHUB_TOKEN","ACTIONS_RUNTIME_TOKEN","ACTIONS_ID_TOKEN_REQUEST_TOKEN","ACTIONS_ID_TOKEN_REQUEST_URL"):
            self.env.pop(key,None)
        self.status={};self.udid=None;self.project=None;self.process=None;self.server=None;self.thread=None
        self.installed_id=None; self.build=None
    def note(self,name,state,why=None):
        self.status[name]={"status":state,**({"reason":why} if why else {})}
        print("AAOS_IOS_PWA_STAGE "+json.dumps({"stage":name,**self.status[name]},ensure_ascii=False),flush=True)
    def timeout(self,requested):
        rest=self.deadline-time.monotonic();need(rest>5,"JOB_BUDGET")
        return max(1,min(requested,int(rest)))
    def command(self,args,timeout=45,*,capture=True,env=None):
        # Only the known executable/subcommand category is recorded; never args,
        # paths, UDIDs, raw stdout/stderr, environment values or credentials.
        label=command_stage(args)
        limit=self.timeout(timeout)
        start=time.monotonic()
        def event(state,**fields):
            print("AAOS_IOS_PWA_COMMAND "+json.dumps({"command":label,"state":state,
                "timeout_seconds":limit,"elapsed_seconds":round(time.monotonic()-start,3),**fields},sort_keys=True),flush=True)
        event("START")
        try:
            r=subprocess.run(args,cwd=self.root,env=env or self.env,stdout=subprocess.PIPE if capture else subprocess.DEVNULL,
                     stderr=subprocess.PIPE,timeout=limit,check=False)
        except subprocess.TimeoutExpired as e:
            event("TIMEOUT")
            raise Hold("RUNNER_COMMAND_TIMEOUT_"+label) from e
        except OSError as e:
            event("UNAVAILABLE",errno=e.errno)
            raise Hold("RUNNER_COMMAND_UNAVAILABLE_"+label) from e
        event("EXIT",returncode=r.returncode)
        need(r.returncode==0,"RUNNER_COMMAND_FAILED_"+label)
        return r.stdout if capture else b""
    def sim(self,*args,timeout=45):return self.command(["xcrun","simctl",*args],timeout)
    def device_state(self,wanted):
        data=json.loads(self.sim("list","-j","devices"))
        entries=[x for pool in data["devices"].values() for x in pool if x.get("udid")==self.udid]
        need(len(entries)==1 and entries[0]["state"]==wanted,"SIMULATOR_STATE_UNCONFIRMED")
    def boot(self):
        self.sim("boot",self.udid,timeout=90)
        self.sim("bootstatus",self.udid,"-b",timeout=210)
        self.device_state("Booted")
    def prepare_origin(self):
        # Fresh checkout has no ignored PDF.js assets after checkout. Install
        # only the already authorized production lock on the public registry;
        # npm ci enforces lock SRI, and never changes tracked package/lock.
        mobile=verify_mobile_lock(self.root)
        modules=mobile/"node_modules"
        need(not modules.exists() and not modules.is_symlink(),"MOBILE_NODE_MODULES_NOT_FRESH")
        node=self.command(["node","--version"]).decode().strip()
        npm=self.command(["npm","--version"]).decode().strip()
        need(re.fullmatch(r"v24\.[0-9]+\.[0-9]+",node) is not None,"NODE24_INCOMPATIBLE")
        need(re.fullmatch(r"11\.[0-9]+\.[0-9]+",npm) is not None,"NPM11_INCOMPATIBLE")
        self.note("LOCKED_NPM_TOOLCHAIN","PASS",node+" npm "+npm)
        env={**self.env,"npm_config_cache":str(self.tmp/"npm-cache"),"npm_config_userconfig":str(self.tmp/"empty-npmrc")}
        for key in ("NODE_AUTH_TOKEN","NPM_TOKEN","NPM_CONFIG_TOKEN"):env.pop(key,None)
        self.command(list(NPM_CI),timeout=180,env=env)
        assets=verify_installed_pdfjs(mobile)
        print("AAOS_IOS_PWA_DEPENDENCY "+json.dumps({"package":"pdfjs-dist","version":PDFJS_VERSION,
            "npm_lock_sri":PDFJS_INTEGRITY,"assets":assets},sort_keys=True),flush=True)
        self.note("LOCKED_MOBILE_DEPENDENCY","PASS","npm_ci_production_lock_pdfjs")
        need(port_unavailable(PORT) and port_unavailable(FIXTURE_PORT),"LOOPBACK_PORT_OCCUPIED")
        env={**self.env,"PORT":str(PORT)}
        logpath=self.tmp/"mobile-server.log"
        self.log=logpath.open("wb")
        self.process=subprocess.Popen(["node","mobile/server.mjs"],cwd=self.root,env=env,stdout=self.log,stderr=subprocess.STDOUT)
        deadline=time.monotonic()+30
        while True:
            rc=self.process.poll()
            if rc is not None:
                code=safe_server_contract_code(logpath)
                print("AAOS_IOS_PWA_SERVER "+json.dumps({"state":"EARLY_EXIT","returncode":rc,
                    "contract_code":code},sort_keys=True),flush=True)
                raise Hold("PRODUCT_SERVER_EARLY_EXIT")
            try:
                if get(PORT,"/")[0]==200:break
            except OSError:pass
            if time.monotonic()>=deadline:
                print('AAOS_IOS_PWA_SERVER {"state":"HOST_LOOPBACK_TIMEOUT","returncode":null}',flush=True)
                raise Hold("PRODUCT_SERVER_HOST_LOOPBACK_TIMEOUT")
            time.sleep(.3)
        self.build=source_headers();self.note("SOURCE_LOOPBACK","PASS",self.build)
        self.server=http.server.HTTPServer(("127.0.0.1",FIXTURE_PORT),FixtureHandler)
        self.server.fixture_files=make_fixtures(self.root,self.tmp)
        self.server.requested=set()
        self.thread=threading.Thread(target=self.server.serve_forever,name="synthetic-fixture-loopback",daemon=True);self.thread.start()
    def prepare(self):
        need(sys.platform=="darwin" and self.command(["uname","-m"]).strip()==b"arm64","RUNNER_NOT_MAC_ARM64")
        need(Path(self.env["DEVELOPER_DIR"]).is_dir(),"RUNNER_XCODE_26_6_UNAVAILABLE")
        xcode=self.command(["xcodebuild","-version"]).decode().strip()
        need(xcode.startswith("Xcode 26.6\n"),"RUNNER_XCODE_VERSION")
        print(xcode,flush=True)
        self.prepare_origin()
        # Cold CoreSimulator service startup on a hosted image may delay
        # the first official query. One bounded call only; no retry/download.
        runtime=choose_runtime(json.loads(self.sim("list","-j","runtimes",timeout=120)))
        self.note("SIMULATOR_RUNTIME_ENUM","PASS","exact_available_iOS26.5")
        type_id=choose_device_type(json.loads(self.sim("list","-j","devicetypes",timeout=120)))
        self.note("SIMULATOR_DEVICE_TYPE_ENUM","PASS","exact_iPhone17_type")
        udid=self.sim("create","AAOS-ephemeral-iOS-PWA-QA",type_id,runtime).decode().strip()
        need(re.fullmatch(r"[0-9A-Fa-f-]{36}",udid) is not None,"SIMULATOR_CREATED_ID")
        self.udid=udid
        self.boot();self.note("SIMULATOR_BOOT","PASS","actual_iPhone17_iOS26.5")
        self.project=generate(self.tmp/"xcode-probe")
        self.command(["plutil","-lint",str(self.project/"project.pbxproj")],20)
        self.command(["xcodebuild","-project",str(self.project),"-list"],45)
        self.xcode("build-for-testing","build",timeout=360)
        self.note("SIMULATOR_QA_BUILD","PASS","actual_xcodebuild")
    def xcode(self,action,label,extra=(),timeout=180,environment=None,expected=()):
        base=["xcodebuild","-project",str(self.project),"-scheme",PROJECT,"-configuration","Debug",
          "-sdk","iphonesimulator","-destination","platform=iOS Simulator,id="+self.udid,
          "-destination-timeout","30","-derivedDataPath",str(self.tmp/"DerivedData"),
          "-parallel-testing-enabled","NO","-maximum-concurrent-test-simulator-destinations","1"]
        if action=="test-without-building":base+=["-resultBundlePath",str(self.tmp/(label+".xcresult"))]
        log=self.tmp/(label+".log")
        try:
            with log.open("wb") as out:
                run=subprocess.Popen(base+[action,*extra],cwd=self.tmp,env=environment or self.env,stdout=out,stderr=subprocess.STDOUT,start_new_session=True)
                try:run.wait(timeout=self.timeout(timeout))
                except subprocess.TimeoutExpired:
                    # Kill only the group started by this run, never unrelated processes.
                    os.killpg(run.pid,15)
                    try:run.wait(timeout=8)
                    except subprocess.TimeoutExpired:os.killpg(run.pid,9);run.wait()
                    raise Hold("XCODE_STAGE_TIMEOUT")
            lines=log.read_text(encoding="utf-8",errors="replace").splitlines()
            observed=set()
            for line in lines:
                for token in re.findall(r"AAOS_IOS_PWA\|(?:PASS|HOLD)\|[A-Z0-9_]+",line):
                    print(token,flush=True)
                    if token.startswith(PASS_PREFIX):observed.add(token[len(PASS_PREFIX):])
            if run.returncode!=0:
                # Do not dump full xcode environment/output to public logs.
                for line in [s[:250] for s in lines if ("error:" in s or "failed" in s) and "AAOS" in s][-8:]:print(line,flush=True)
                raise Hold("XCODE_STAGE_FAILED")
            need(set(expected)<=observed,"XCODE_MILESTONES_NOT_OBSERVED")
        except OSError as e:raise Hold("XCODE_STAGE_UNAVAILABLE") from e
    def test(self,method,label,expected,timeout=160,*,installed=False,required=True):
        env={**self.env}
        if installed:
            need(self.installed_id is not None,"STANDALONE_PROXY_NOT_OBSERVED")
            env["TEST_RUNNER_AAOS_PWA_BUNDLE_ID"]=self.installed_id
        try:
            self.xcode("test-without-building",label,["-only-testing:"+TEST+"/AAOSInstalledWebUI/"+method],timeout=timeout,environment=env,expected=expected)
        except Hold as e:
            self.note(label,"HOLD",str(e))
            if required:raise
            return False
        self.note(label,"PASS");return True
    def listapps(self,label):
        raw=self.sim("listapps",self.udid)
        try:
            value=plistlib.loads(raw)
        except (plistlib.InvalidFileException,ValueError):
            path=self.tmp/(label+".plist");path.write_bytes(raw)
            value=json.loads(self.command(["plutil","-convert","json","-o","-",str(path)]))
        need(isinstance(value,dict),"HOME_METADATA_NOT_AVAILABLE")
        return value
    def stop_origins(self):
        if self.process:
            self.process.terminate()
            try:self.process.wait(timeout=8)
            except subprocess.TimeoutExpired:self.process.kill();self.process.wait(timeout=5)
            self.process=None
            self.log.close()
        if self.server:
            self.server.shutdown();self.server.server_close();self.server=None
            if self.thread:self.thread.join(timeout=3)
        need(wait_for(lambda:port_unavailable(PORT) and port_unavailable(FIXTURE_PORT),10),"ORIGIN_STILL_REACHABLE")
        self.note("ORIGIN_UNAVAILABLE","PASS","own_loopback_servers_stopped")
    def execute(self):
        self.prepare()
        self.sim("openurl",self.udid,f"http://127.0.0.1:{FIXTURE_PORT}/")
        fixture_ui=self.test("testPrepareFixtureDownloads","FIXTURE_DOWNLOAD_ATTEMPT",["FIXTURE_DOWNLOAD_UI_REQUESTS"],timeout=110,required=False)
        if self.server.requested!=set(FIXTURES):
            fixture_ui=False;self.note("FIXTURE_HTTP","HOLD","both_download_routes_not_observed")
        else:self.note("FIXTURE_HTTP","PASS","actual_synthetic_bytes_served")
        initial=self.listapps("apps-before")
        self.sim("openurl",self.udid,f"http://127.0.0.1:{PORT}/")
        self.test("testSafariInstall","SAFARI_INSTALL",["SAFARI_BROWSER_REAL_SURFACE","SAFARI_ACTIVE_CACHE","SAFARI_NOTE_SAVED","WEB_APP_MODE_SELECTED","HOME_ICON_OBSERVED","HOME_ICON_TAPPED"],timeout=220)
        after=self.listapps("apps-after")
        labels={"星环","星环知识系统 · 手机伴侣 · V0.1 BETA"}
        self.installed_id=discover_web_app(initial,after,labels)
        self.note("STANDALONE_PROXY","PASS","unique_new_public_simctl_identity")
        self.test("testStandalonePrime","STANDALONE_PRIME",["STANDALONE_ACTUAL_CONTEXT","STANDALONE_ACTIVE_CACHE","STANDALONE_NOTE_SAVED"],timeout=170,installed=True)
        files_ok=False
        if fixture_ui:
            files_ok=self.test("testStandaloneFilesPrime","STANDALONE_FILES_PRIME",["STANDALONE_NATIVE_FILE_PICKER_AND_SAVE","STANDALONE_PDF_PAGE2_MARK","STANDALONE_SRT_CUE2_MARK"],timeout=240,installed=True,required=False)
        else:self.note("STANDALONE_FILES_PRIME","NOT_RUN","synthetic_download_preflight_unconfirmed")
        self.stop_origins()
        self.sim("shutdown",self.udid,timeout=80);self.device_state("Shutdown")
        self.boot()
        need(port_unavailable(PORT) and port_unavailable(FIXTURE_PORT),"ORIGIN_REAPPEARED_DURING_REBOOT")
        self.note("SAME_UDID_OFFLINE_COLD_BOOT","PASS","same_simulator_not_erased")
        self.test("testColdNoteReadback","COLD_NOTE",["COLD_STANDALONE_REAL_SURFACE","COLD_STANDALONE_ACTIVE_CACHE","COLD_STANDALONE_NOTE_READBACK"],installed=True,timeout=150)
        if files_ok:
            self.test("testColdFilesReadback","COLD_FILES",["COLD_SRT_CUE2_ANNOTATION_READBACK","COLD_PDF_PAGE2_ANNOTATION_READBACK","COLD_MARK_NOT_OVERWRITTEN"],installed=True,timeout=230)
        else:
            self.note("COLD_FILES","NOT_RUN","native_file_prime_not_verified")
            raise Hold("PARTIAL_NOTE_ONLY_NO_NATIVE_FILE_READBACK")
    def cleanup(self):
        # Only the owned two server processes and fresh unique simulator. No local
        # project source or unrelated devices are touched.
        if self.process:
            self.process.terminate()
            try:self.process.wait(timeout=8)
            except subprocess.TimeoutExpired:self.process.kill();self.process.wait(timeout=5)
            if hasattr(self,"log"):self.log.close()
        if self.server:
            if self.thread and self.thread.is_alive(): self.server.shutdown()
            self.server.server_close()
            if self.thread:self.thread.join(timeout=3)
        if self.udid:
            for command in ("shutdown","delete"):
                try:subprocess.run(["xcrun","simctl",command,self.udid],env=self.env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=20)
                except (OSError,subprocess.TimeoutExpired):pass

def main():
    root=Path.cwd().resolve()
    # Guard before any Simulator, server, network or file generation.
    source=workflow(root)
    result="HOLD";reason="UNOBSERVED";runner=None
    with tempfile.TemporaryDirectory(prefix="aaos-ios-pwa-qa-",dir=os.environ.get("RUNNER_TEMP") or None) as d:
        runner=Runner(root,Path(d))
        try:
            runner.execute()
            # Source guard also re-runs independently as an always workflow step.
            need(workflow(root)==source,"SOURCE_CHANGED_DURING_RUN")
            result="PASS_SIMULATOR_PWA_LOCAL_NOTE_PDF_SRT_COLD_READBACK";reason=None
        except Hold as e:reason=str(e)
        except (OSError,ValueError,KeyError,subprocess.SubprocessError) as e:reason="RUNNER_OBSERVATION_UNAVAILABLE_"+type(e).__name__
        finally:runner.cleanup()
        # Public logs contain only synthetic evidence. No screenshots/xcresult uploaded;
        # physical Apple hardware, app signing, V1/V2 and Core integration not qualified.
        print(json.dumps({"schema":"archeaxis.ios-simulator-pwa-once/v1","status":result,"reason":reason,
         "source":source,"build":runner.build,"stages":runner.status,"physical_device":"NOT_RUN",
         "desktop_host":"NOT_RUN","signed_app":"NOT_RUN","fixed_v1v2":"NOT_RUN","core_integration":"INHERITED_NOT_RERUN",
         "artifact_upload":"NOT_REQUESTED"},ensure_ascii=False,sort_keys=True),flush=True)
    return 0 if result.startswith("PASS_") else 2

if __name__=="__main__":
    try:raise SystemExit(main())
    except Hold as e:print("AAOS_IOS_PWA|HOLD|"+str(e));raise SystemExit(2)
