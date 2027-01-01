"""Read-only, exact source guard for one independent diagnostic (no product writes)."""
import os
from pathlib import Path
import re
import subprocess
import json

BASE="b4a23aadcc89bbf4f40daded93282126e129010b"
TREE="e4ef71fe803ff430cb3cb9150a8bd3d00bce926a"
BRANCH="diagnostic/aaos-ios-pwa-e4ef71fe-origin-preflight-once"
REPOSITORY="DTALEX66/ArcheAxis-Knowledge-OS"
PREFIX="scripts/release/ios_pwa_preflight/"
ADDITIONS=tuple(sorted([".github/workflows/aaos-n11-ios-pwa-once.yml"]+[PREFIX+n for n in (
    "source_guard.py","generate_project.py","AAOSProbeApp.swift","AAOSInstalledWebUI.swift","run_once.py","test_source_support.py")]))
FILES={
"mobile/server.mjs":"b4f77c081309964db8377d3a189710a3b4661bd2",
"mobile/index.html":"a21f13836fe0fcb8e7846e76573c1dac21a64232",
"mobile/app.js":"c309be47cb274a6a3b1c0b7bb7db6a1434b0709f",
"mobile/app.css":"b75968614e739b309d7f3e49a084cda48369969e",
"mobile/app.webmanifest":"fbd0282442f8c52073ee90727e54c82796c69a9b",
"mobile/sw.js":"7db329ca78e43ef6a217e2f3a933eea72c8c8a7a",
"mobile/authority.mjs":"ad2b1b9604f606b752772637f82746e95ee27315",
"mobile/assets.manifest.json":"89cc10d88455f6dce1c9c81d2f97053fba71a263",
"mobile/exchange.js":"fbe30420a144808e90adef8a3abfeeced8b49cdc",
"mobile/brand-icon-192.png":"b9322cef06313f19c222e4ae8e75e6ecfa51b815",
"mobile/brand-icon-512.png":"ddf74054a9ba7305cbd686b91c34bc3a3f2d3023",
"mobile/fixture.py":"1bb62358a83807a8fe64fc80918dcd02fa870753",
"tests/golden_pdf_fixture.py":"45510fc0028e612687b36a9c1178564f2f7ac66a",
"mobile/package.json":"10bc1c556b7e5c62743b2c01f63e8c6ab3e54323",
"mobile/package-lock.json":"6e774a411a3774a82b30bcd51a2164ad20724bb1"
}
class Hold(RuntimeError): pass
def need(ok,code):
    if not ok: raise Hold(code)
def git(root,*args):
    env={**os.environ,"GIT_OPTIONAL_LOCKS":"0","GIT_NO_LAZY_FETCH":"1"}
    try:
        return subprocess.check_output(["git","-C",str(root),*args],env=env,stderr=subprocess.DEVNULL).decode().strip()
    except (OSError,subprocess.SubprocessError,UnicodeError) as e: raise Hold("SOURCE_GIT_READ") from e

def verify(root, expected_head, base,tree, files, additions):
    root=Path(root).resolve()
    need(re.fullmatch(r"[0-9a-f]{40}",expected_head or "") is not None,"SOURCE_HEAD_FORMAT")
    need(git(root,"rev-parse","HEAD")==expected_head,"SOURCE_HEAD")
    need(git(root,"rev-list","--parents","-n","1","HEAD")==expected_head+" "+base,"SOURCE_SINGLE_PARENT")
    need(git(root,"rev-parse",base+"^{tree}")==tree,"SOURCE_PRODUCT_TREE")
    diff=git(root,"diff","--name-status","--no-renames",base,"HEAD")
    need(diff.splitlines()==["A\t"+n for n in sorted(additions)],"SOURCE_EXACT_DIAGNOSTIC_ADDITIONS")
    need(not git(root,"status","--porcelain","--untracked-files=all"),"SOURCE_DIRTY")
    for path,blob in files.items():
        full=root/path
        need(full.is_file() and not full.is_symlink() and full.resolve().is_relative_to(root),"SOURCE_FILE_TYPE")
        need(git(root,"ls-tree",base,path).split()[:3]==["100644","blob",blob],"SOURCE_PARENT_BLOB")
        need(git(root,"ls-tree","HEAD",path).split()[:3]==["100644","blob",blob],"SOURCE_DIAGNOSTIC_BLOB")
        need(git(root,"hash-object","--no-filters",path)==blob,"SOURCE_PHYSICAL_BYTES")
    return {"head":expected_head,"parent":base,"product_tree":tree,"diagnostic_tree":git(root,"rev-parse","HEAD^{tree}"),"source_paths":len(files)}

def workflow(root):
    need(os.environ.get("GITHUB_ACTIONS")=="true","GITHUB_ACTIONS_REQUIRED")
    need(os.environ.get("GITHUB_REPOSITORY")==REPOSITORY,"GITHUB_REPOSITORY")
    need(os.environ.get("GITHUB_REF")=="refs/heads/"+BRANCH,"GITHUB_EXACT_BRANCH")
    need(os.environ.get("GITHUB_RUN_ATTEMPT")=="1","GITHUB_ONCE")
    need(os.environ.get("GITHUB_EVENT_NAME")=="push","GITHUB_CREATED_PUSH")
    try: event=json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
    except (KeyError,OSError,ValueError) as e: raise Hold("GITHUB_EVENT_INVALID") from e
    need(event.get("created") is True and event.get("deleted") is False and event.get("repository",{}).get("private") is False,"GITHUB_PUBLIC_CREATED_PUSH_ONLY")
    need(event.get("ref")=="refs/heads/"+BRANCH and event.get("after")==os.environ.get("GITHUB_SHA"),"GITHUB_EVENT_HEAD")
    return verify(root,os.environ.get("GITHUB_SHA"),BASE,TREE,FILES,ADDITIONS)

if __name__=="__main__":
    try: print(json.dumps(workflow(Path.cwd()),sort_keys=True))
    except Hold as e: raise SystemExit("AAOS_IOS_PWA|HOLD|"+str(e))
