"""Independent final mobile PWA evidence using the existing local/browser gates.

Not a narrow desktop window and not a physical device or sync acceptance. This
orchestrates the project's existing business and desktop-derived appearance checks;
it does not implement any mobile feature or alter the existing qualification gates.
"""
from __future__ import annotations

import argparse
import hashlib
from importlib.metadata import version
import json
import os
from pathlib import Path
import socket
import subprocess
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
BUSINESS_REQUIRED = (
    "home-empty-dark-320","home-empty-dark-390","home-empty-dark-430",
    "home-empty-light-320","home-empty-light-390","home-empty-light-430",
    "collect-dark-390","queue-originals-dark-390","queue-originals-dark-320",
    "search-typed-dark-320","search-typed-light-390",
    "pdf-page2-dark-390","pdf-page2-dark-320","pdf-page2-light-430",
    "srt-second-light-390","srt-second-light-320","srt-second-dark-430",
    "unpaired-offline-device-390","resources-list-320","resources-list-390","resources-list-430",
    "resources-grid-320","resources-grid-390","resources-grid-430",
    "resources-filter","resources-detail",
)
APPEARANCE_REQUIRED = tuple(
    f"AFTER-{style}-{mode}-{width}"
    for style in ("sideglass","classic-flat")
    for mode in ("white","black") for width in (320,390)
) + ("custom-colors-gradient-tone-390","local-image-tone-390",
     "extreme-custom-local-veil0-protected-390","offline-cold-flat-black-390",
     "offline-reader-flat-black-390","portable-flat-black-390","portable-glass-white-390")


def sha(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def file_sha(path: Path) -> str:
    digest=hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024*1024), b""):
            digest.update(block)
    return digest.hexdigest()


def write(path: Path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")


def source_snapshot(root: Path):
    head = subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD"],text=True).strip()
    tree = subprocess.check_output(["git","-C",str(root),"rev-parse","HEAD^{tree}"],text=True).strip()
    names = subprocess.check_output(["git","-C",str(root),"ls-files","-z","mobile","frontend/src","frontend/public","docs/current/AAOS-MOBILE-ASSET-CONTRACT.md"],text=True).split("\0")
    files={}
    for name in sorted(set(names)-{""}):
        path=root/name
        if path.is_symlink() or not path.is_file():
            raise ValueError("mobile authority source is not a regular file: "+name)
        files[name]=file_sha(path)
    return {"head":head,"tree":tree,"files":files}


def free_port():
    with socket.socket() as server:
        server.bind(("127.0.0.1",0))
        return server.getsockname()[1]


def run(root: Path, path: Path, command, env, timeout):
    with path.open("x",encoding="utf-8") as log:
        try:
            result=subprocess.run(command,cwd=root,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=timeout)
            return {"exit_code":result.returncode,"log":path.name}
        except subprocess.TimeoutExpired:
            return {"exit_code":124,"log":path.name,"error":"bounded mobile check timed out"}


def inspect(root: Path, folder: Path, key: str, expected_head: str, required):
    receipt_path=folder/"receipt.json"
    result={"required":list(required),"images":[],"missing":[],"gate":"NO_RECEIPT"}
    if not receipt_path.is_file():
        result["missing"]=list(required)
        return result
    raw=receipt_path.read_bytes()
    receipt=json.loads(raw)
    result["receipt_sha256"]=sha(raw)
    result["gate"]=receipt.get("status")
    result["scope"]=receipt.get("scope")
    result["errors"]=receipt.get("errors",[])
    result["external"]=receipt.get("external",[])
    result["http"]=receipt.get("http",[])
    result["visual_reds"]=receipt.get("visualReds",[])
    if key=="business":
        if receipt.get("source")!=expected_head:
            raise ValueError("mobile business receipt has different source")
        if receipt.get("sourceBytesAfter") is not None and receipt.get("sourceBytesAfter")!=receipt.get("sourceBytes"):
            raise ValueError("mobile served route bytes drifted")
    else:
        for name,digest in receipt.get("source",{}).get("candidate",{}).items():
            actual=root/"mobile"/name
            if not actual.is_file() or sha(actual.read_bytes())!=digest:
                raise ValueError("mobile appearance receipt source differs: "+name)
    reported={row.get("name"):row for row in receipt.get("shots",[]) if row.get("name")}
    # The existing business script directly takes these two actual screenshots
    # without the helper method appending them to its 'shots' list.
    direct={"resources-filter","resources-detail"} if key=="business" else set()
    allowed=set(reported)|direct|{"first-failure","failure"}
    observed=set()
    for file in sorted(folder.glob("*.png")):
        if file.stem not in allowed:
            # Synthetic background input images are not browser evidence.
            continue
        data=file.read_bytes()
        with Image.open(file) as im:
            wh=im.size
            im.verify()
        row=reported.get(file.stem,{})
        recorded=row.get("sha256")
        if recorded and recorded!=sha(data):
            raise ValueError("mobile screenshot digest differs: "+file.name)
        if file.stem in reported and row.get("width") is not None and int(row["width"])!=wh[0]:
            raise ValueError("mobile screenshot width does not equal live receipt")
        failure=file.stem in {"first-failure","failure"}
        if not failure:
            observed.add(file.stem)
        result["images"].append({
            "name":file.name,"sha256":sha(data),"bytes":len(data),"dimensions":list(wh),
            "kind":"failure" if failure else "actual_direct_script_screenshot" if file.stem in direct else "actual_browser_screenshot",
            "scope":"emulated mobile PWA; not desktop narrow view or physical device"
        })
    result["missing"]=sorted(set(required)-observed)
    result["unexpected_missing_receipt_images"]=sorted(set(reported)-observed)
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root",type=Path,default=ROOT)
    parser.add_argument("--expected-head",required=True)
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    root=args.root.resolve(strict=True)
    out=args.out.resolve()
    if out.exists():
        raise ValueError("fresh mobile evidence directory required")
    out.mkdir(parents=True,exist_ok=False)
    report={
        "schema":"archeaxis.supplemental-mobile-visual/v1","status":"BLOCKED",
        "scope":"EXISTING PWA/mobile actual Chromium emulation; local synthetic PDF/SRT/note/links and explicit file handoff",
        "physical_device":"NOT_EXECUTED","desktop_admission":"NOT_EXECUTED",
        "sync":"NOT_EXECUTED; no auto-sync capability",
        "real_core":"NOT_EXECUTED","visual_acceptance":"NOT_SCORED",
        "desktop_narrow_viewport":False,"preflights":[],"gates":{}
    }
    try:
        subprocess.run(["git","-C",str(root),"diff","--quiet","HEAD","--","mobile","frontend/src","frontend/public","docs/current/AAOS-MOBILE-ASSET-CONTRACT.md"],check=True)
        before=source_snapshot(root)
        report["source"]=before
        if before["head"]!=args.expected_head:
            raise ValueError("mobile checkout differs from final visual evidence checkout")
        if version("playwright")!="1.61.0":
            raise RuntimeError("use official preinstalled Chromium from the same pinned Playwright container")
        with sync_playwright() as playwright:
            binary=Path(playwright.chromium.executable_path).resolve(strict=True)
            if not binary.is_file():
                raise RuntimeError("preinstalled Chromium not found")
        report["chromium_binary_sha256"]=file_sha(binary)
        report["chromium_version"]=subprocess.check_output([str(binary),"--version"],text=True).strip()
        report["mobile_playwright_core"]=json.loads((root/"mobile/node_modules/playwright-core/package.json").read_text())["version"]
        if report["mobile_playwright_core"]!="1.56.1":
            raise RuntimeError("mobile lock changed; validate the declared adapter before continuing")
        env={**os.environ,"AAOS_CHROMIUM_PATH":str(binary),"AAOS_MOBILE_PYTHON":sys.executable}
        for key in ("AAOS_DESIGN_ROOT","AAOS_MOBILE_BASELINE_ROOT"):
            env.pop(key,None) # Never compare a different old source as latest or read another workspace
        for name,command in [
            ("desktop-projection",["node","mobile/project-desktop-appearance.mjs","--check"]),
            ("asset-manifest",["node","mobile/build-assets-manifest.mjs","--check"]),
            ("mobile-authority",["node","mobile/check-authority.mjs"])
        ]:
            result=run(root,out/(name+".log"),command,env,120)
            report["preflights"].append({"name":name,**result});write(out/"mobile-index.json",report)
        if any(x["exit_code"] for x in report["preflights"]):
            raise RuntimeError("mobile authority/projection failed closed; no mobile images are qualified")
        specs=(
            ("business","mobile/check-browser-only.mjs",BUSINESS_REQUIRED,"PASS_REAL_CHROMIUM_PWA_BROWSER_ONLY"),
            ("appearance","mobile/check-appearance-browser.mjs",APPEARANCE_REQUIRED,"PASS_REAL_SHARED_PC_APPEARANCE")
        )
        for key,script,required,expected in specs:
            folder=out/key
            port=free_port()
            scope={**env,"PORT":str(port),"AAOS_APPEARANCE_PORT":str(port),"AAOS_MOBILE_QA_OUT":str(folder)}
            executed=run(root,out/(key+".log"),["node",script],scope,600)
            result=inspect(root,folder,key,args.expected_head,required)
            result["run"]=executed
            result["expected_gate"]=expected
            result["qualified_capture"]=(executed["exit_code"]==0 and result["gate"]==expected and
                not result["missing"] and not result["unexpected_missing_receipt_images"] and
                not result["visual_reds"] and not result["external"] and not result["errors"] and not result["http"])
            report["gates"][key]=result;write(out/"mobile-index.json",report)
        report["source_after"]=source_snapshot(root)
        report["source_consistent"]=report["source_after"]==before
        report["image_count"]=sum(len(g["images"]) for g in report["gates"].values())
        report["status"]="CAPTURED_PENDING_INDEPENDENT_REVIEW" if report["source_consistent"] and len(report["gates"])==2 and all(g["qualified_capture"] for g in report["gates"].values()) else "INCOMPLETE_OR_REVIEW_REQUIRED"
        return 0 if report["status"]=="CAPTURED_PENDING_INDEPENDENT_REVIEW" else 3
    except Exception as error:
        report["error"]=str(error)
        return 3
    finally:
        write(out/"mobile-index.json",report)


if __name__=="__main__":
    raise SystemExit(main())
