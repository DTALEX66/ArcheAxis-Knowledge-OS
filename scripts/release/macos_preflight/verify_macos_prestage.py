"""Read-only, fail-closed verifier of an independently approved Mac pre-stage.

Does NOT generate the current circular production seal, sign, install, launch,
enable a provider or restore. Run with the expected plan from an independent
trusted build/release authority, not a plan generated from these same inputs.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import re
import subprocess
import sys

if __package__:
    from .verify_signed_packaging_receipt import trusted_system_tool
else:
    from verify_signed_packaging_receipt import trusted_system_tool

TRIPLES = {"aarch64-apple-darwin": "arm64", "x86_64-apple-darwin": "x86_64"}
FW = "Frameworks/Python.framework"
PYTHON = FW + "/Versions/3.12/bin/python3.12"
HEX = re.compile(r"^[0-9a-f]{64}$")
TEAM = re.compile(r"^[A-Z0-9]{10}$")
OID = re.compile(r"^[0-9a-f]{40}$")

class Refusal(ValueError):
    pass

def require(ok, code):
    if not ok:
        raise Refusal(code)

def sha_bytes(data):
    return hashlib.sha256(data).hexdigest()

def digest(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda:f.read(1024*1024), b""):
            h.update(b)
    return h.hexdigest()

def safe_relative(s):
    require(isinstance(s,str) and bool(s) and not any(c in s for c in ("\\",":","\0")), "INVALID_MEMBER_PATH")
    require(all(x not in ("",".","..") for x in s.split("/")) and all(ord(c)>=32 and ord(c)!=127 for c in s), "INVALID_MEMBER_PATH")
    require(not PurePosixPath(s).is_absolute(), "INVALID_MEMBER_PATH")
    return s

def canonical_root(path):
    require(path.is_absolute() and path.is_dir() and path.resolve(strict=True)==path, "ROOT_NOT_CANONICAL")
    return path

def regular(root, rel):
    safe_relative(rel)
    p=root
    for x in rel.split("/"):
        p=p/x
        require(not p.is_symlink(), "REQUIRED_MEMBER_SYMLINK")
    require(p.is_file() and p.stat().st_size>0, "REQUIRED_MEMBER_MISSING")
    return p

def native_paths(triple):
    require(triple in TRIPLES,"UNSUPPORTED_ARCH")
    return ["native/archeaxis-api-"+triple,"native/aaos-posix-supervisor-"+triple]

def scan(root, triple):
    allowed=["native","workers","shared","Frameworks"]
    require({p.name for p in root.iterdir()}==set(allowed),"STAGE_ROOT_UNEXPECTED_MEMBER")
    for top in allowed:
        path=root/top
        require(path.is_dir() and not path.is_symlink(),"STAGE_ROOT_LINK_OR_NON_DIRECTORY")
    natives=native_paths(triple)
    require({p.name for p in (root/"native").iterdir()}=={Path(x).name for x in natives},"NATIVE_UNEXPECTED_MEMBER")
    require({p.name for p in (root/"Frameworks").iterdir()}=={"Python.framework"},"FRAMEWORK_UNEXPECTED_MEMBER")
    for rel in natives+[PYTHON,"workers/routes.json","workers/transport/text_ndjson.py"]:
        regular(root,rel)
    fw=root/FW
    result={}
    # Do not follow any symlink directory. Valid framework-internal links are
    # explicitly recorded; links escaping the framework cannot be packaged.
    for top in allowed:
        for current,dirs,files in os.walk(root/top,followlinks=False):
            for name in sorted(dirs+files):
                p=Path(current)/name
                rel=safe_relative(p.relative_to(root).as_posix())
                if p.is_symlink():
                    require(rel.startswith(FW+"/"),"NON_FRAMEWORK_SYMLINK")
                    target=os.readlink(p)
                    require(not Path(target).is_absolute(),"FRAMEWORK_LINK_ABSOLUTE")
                    try:
                        resolved=p.resolve(strict=True)
                    except (OSError,RuntimeError):
                        raise Refusal("FRAMEWORK_LINK_BROKEN")
                    require(resolved.is_relative_to(fw),"FRAMEWORK_LINK_ESCAPE")
                    result[rel]={"kind":"symlink","target":target}
                elif p.is_file():
                    st=p.stat()
                    require(st.st_size<=512*1024*1024,"MEMBER_TOO_LARGE")
                    result[rel]={"kind":"file","bytes":st.st_size,"sha256":digest(p)}
                else:
                    require(p.is_dir(),"SPECIAL_MEMBER")
    require(result,"STAGE_EMPTY")
    return result

def read_plan(path):
    class Unique(dict):
        def __init__(self,pairs):
            super().__init__()
            for k,v in pairs:
                require(k not in self,"DUPLICATE_PLAN_FIELD")
                self[k]=v
    p=json.loads(path.read_text(encoding="utf8"),object_pairs_hook=Unique)
    require(set(p)=={"schema","source_commit","source_tree","target","framework_team","native_team","members"},"PLAN_FIELDS")
    require(p["schema"]=="archeaxis.macos-prestage-plan/v1","PLAN_SCHEMA")
    require(isinstance(p["source_commit"],str) and OID.fullmatch(p["source_commit"]) and isinstance(p["source_tree"],str) and OID.fullmatch(p["source_tree"]),"PLAN_SOURCE")
    require(p["target"] in TRIPLES,"UNSUPPORTED_ARCH")
    require(all(isinstance(p[k],str) and TEAM.fullmatch(p[k]) for k in ("framework_team","native_team")),"PLAN_TEAM")
    require(isinstance(p["members"],dict) and bool(p["members"]),"PLAN_MEMBERS")
    for name,identity in p["members"].items():
        safe_relative(name)
        require(isinstance(identity,dict),"PLAN_MEMBER_FIELDS")
        if identity.get("kind")=="file":
            require(set(identity)=={"kind","bytes","sha256"} and type(identity["bytes"]) is int and 0<=identity["bytes"]<=512*1024*1024 and isinstance(identity["sha256"],str) and HEX.fullmatch(identity["sha256"]),"PLAN_MEMBER_FIELDS")
        elif identity.get("kind")=="symlink":
            require(set(identity)=={"kind","target"} and name.startswith(FW+"/") and isinstance(identity["target"],str) and bool(identity["target"]) and not Path(identity["target"]).is_absolute(),"PLAN_MEMBER_FIELDS")
        else:
            raise Refusal("PLAN_MEMBER_FIELDS")
    return p

def verify_exact_inventory(actual, expected):
    require(actual.keys()==expected.keys(),"INVENTORY_PATH_MISMATCH")
    require(actual==expected,"INVENTORY_IDENTITY_MISMATCH")

def git(repo,*args):
    return subprocess.check_output(["git","-C",str(repo),*args],timeout=60)

def verify_source_routes(root, repo, plan):
    commit=plan["source_commit"]
    require(git(repo,"rev-parse",commit+"^{tree}").decode().strip()==plan["source_tree"],"SOURCE_TREE_MISMATCH")
    routes=regular(root,"workers/routes.json").read_bytes()
    require(routes==git(repo,"show",commit+":services/python-workers/routes.json"),"SOURCE_ROUTES_MISMATCH")
    rows=json.loads(routes)
    require(rows.get("schema")=="archeaxis.worker-routes/v1" and len(rows.get("routes",{}))==18,"ROUTES_SCHEMA")
    paths=["transport/text_ndjson.py"]
    for row in rows["routes"].values():
        require(isinstance(row,list) and len(row)==1,"ROUTE_CARDINALITY")
        paths.append(safe_relative(row[0]))
    for rel in paths:
        require(rel.endswith(".py"),"ROUTE_NOT_PYTHON")
        local=regular(root,"workers/"+rel)
        require(local.read_bytes()==git(repo,"show",commit+":services/python-workers/"+rel),"ROUTE_SOURCE_MISMATCH")
    return len(paths)-1

def native_identity(path, expected_arch, team):
    require(platform.system()=="Darwin","MACOS_NATIVE_VERIFICATION_UNAVAILABLE")
    out=subprocess.check_output([trusted_system_tool("lipo"),"-archs",str(path)],text=True,timeout=30).split()
    require(expected_arch in out,"MACHO_ARCH_MISMATCH")
    # A signed universal donor is acceptable if it genuinely includes the
    # requested architecture; this receipt does not qualify the other one.
    subprocess.run([trusted_system_tool("codesign"),"--verify","--strict",str(path)],check=True,timeout=60,capture_output=True)
    meta=subprocess.check_output([trusted_system_tool("codesign"),"-dv","--verbose=4",str(path)],stderr=subprocess.STDOUT,text=True,timeout=30)
    require(("TeamIdentifier="+team) in meta.splitlines(),"SIGNING_TEAM_MISMATCH")
    return out

def verify(root, repo, plan):
    require(platform.system()=="Darwin","MACOS_NATIVE_VERIFICATION_UNAVAILABLE")
    root=canonical_root(root)
    repo=canonical_root(repo)
    inv=scan(root,plan["target"])
    verify_exact_inventory(inv,plan["members"])
    route_count=verify_source_routes(root,repo,plan)
    expected_arch=TRIPLES[plan["target"]]
    framework=root/FW
    # Verify the whole official/approved framework, not just one executable.
    subprocess.run([trusted_system_tool("codesign"),"--verify","--deep","--strict",str(framework)],check=True,timeout=90,capture_output=True)
    arches={}
    for rel,team in [(p,plan["native_team"]) for p in native_paths(plan["target"])]+[(PYTHON,plan["framework_team"])]:
        arches[rel]=native_identity(regular(root,rel),expected_arch,team)
    verify_exact_inventory(scan(root,plan["target"]),inv)
    return {"schema":"archeaxis.macos-prestage-verification/v1","status":"PRESTAGE_VERIFIED_ONLY","member_count":len(inv),"route_count":route_count,"target":plan["target"],"architectures":arches,"source_commit":plan["source_commit"],"source_tree":plan["source_tree"],"inventory_sha256":sha_bytes(json.dumps(inv,sort_keys=True,separators=(",",":")).encode()),"production_seal":"HOLD_SELF_REFERENCE","signed_final_bundle":"NOT_RUN"}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--stage-root",type=Path,required=True)
    p.add_argument("--source-repo",type=Path,required=True)
    p.add_argument("--approved-plan",type=Path,required=True)
    args=p.parse_args()
    try:
        result=verify(args.stage_root,args.source_repo,read_plan(args.approved_plan))
    except (Refusal,ValueError,OSError,subprocess.SubprocessError,TypeError) as e:
        # Don't include subprocess stdout or external file contents in receipts.
        result={"schema":"archeaxis.macos-prestage-verification/v1","status":"HOLD","reason":str(e) if isinstance(e,Refusal) else type(e).__name__,"production_seal":"NOT_EMITTED"}
        print(json.dumps(result));return 2
    print(json.dumps(result));return 0

if __name__=="__main__":
    sys.exit(main())
