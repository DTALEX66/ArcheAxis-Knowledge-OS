"""Supplemental 23-page visual evidence, not a replacement for the formal A0 gate.

Actual Chromium captures on the locked production frontend, using the explicit
SYNTHETIC Core/host fixtures already maintained by the project. No model, network
provider, real user data, native Windows, installation or release qualification.
Run after the canonical frontend build, with the repository's locked Playwright.
"""
from __future__ import annotations

import argparse
import hashlib
from importlib.metadata import version
import importlib.util
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SIZES = ((1280, 800), (1920, 1080))
THEMES = ("white", "black")
STYLES = ("sideglass", "classic-flat")


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def write_json(path: Path, value) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def page_registry(root: Path):
    rows = re.findall(r'page\("(\d\d)",\s*"([^"]+)"', (root / "frontend/src/presentation/uiPages.ts").read_text(encoding="utf-8"))
    if len(rows) != 23 or {page for page, _ in rows} != {f"{n:02}" for n in range(1, 24)}:
        raise ValueError("expected exactly 23 current registered pages")
    return sorted(rows)


def verify_identity(root: Path, a0, receipt_path: Path, expected_head: str):
    before = a0.source_revision()
    receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
    if (before["base_commit"] != expected_head or before["worktree_dirty"] or
        receipt.get("schema") != "archeaxis.frontend-build/v1" or
        receipt.get("mode") != "build" or receipt.get("exit_code") != 0 or
        receipt.get("source_consistent") is not True or
        receipt.get("source_commit") != expected_head or
        receipt.get("source_patch_sha256") != receipt.get("source_patch_sha256_after")):
        raise ValueError("canonical build receipt does not qualify the clean exact checkout")
    tree = subprocess.check_output(["git", "-C", str(root), "rev-parse", "HEAD^{tree}"], text=True).strip()
    if receipt.get("source_tree") != tree:
        raise ValueError("build tree differs from actual checkout")
    dist = Path(receipt["frontend_dist"]).resolve(strict=True)
    run = Path(receipt["run_root"]).resolve(strict=True)
    if not dist.is_dir() or not dist.is_relative_to(run) or not receipt_path.resolve().is_relative_to(run):
        raise ValueError("build outputs are not the same owned run")
    if not (dist / "index.html").is_file():
        raise ValueError("canonical frontend index absent")
    return before, receipt, dist


def synthetic_matrix_fixture(a0, stitch):
    # Reuse the repository's official A0 stateful document/learning sample and
    # official supplemental fixed research sample. Do not invent real services.
    plain = a0.host_bridge_stub(stateful_documents=True)
    with_research = stitch.synthetic_research(a0)
    if not with_research.startswith(plain):
        raise ValueError("repository fixture contract changed")
    base = a0.host_bridge_stub(stateful_documents=True, learning_focus_fixture=True) + with_research[len(plain):]
    # One original has legacy A0 short source_revision, whereas the P23 formal
    # resource contract pins the exact original SHA. Use the existing verified
    # bytes and SHA for the same synthetic original, not arbitrary invented IDs.
    supplement = r"""
(() => {
  const previous = window.__TAURI__.core.invoke;
  const original = __ORIGINAL__;
  const fixed = {...original, source_revision: original.sha256};
  const empty = {categories:[],formats:[],tags:[],statuses:[],ai_statuses:[]};
  const calls = [];
  window.__AAOS_VISUAL_MATRIX_LOG__ = calls;
  const pinKey = pin => JSON.stringify([pin.kind,pin.id,pin.revision]);
  const item = (pin,title,category,library,page,more={}) => ({
    pin,title,category,library,page,version:null,summary:"合成视觉验收样本",
    format:"document",tags:[],status:"saved",created_at:null,updated_at:null,
    source_id:null,source_revision:null,preview:"structure",ai_status:"not_granted",
    ai_scope:null,relations:[],detail:null,locator:null,current:true,
    permissions:{read:true,organize:false},favorite:false,collections:[],viewed_at:null,...more
  });
  async function sampleRows() {
    const request = {request:{operation:"documents_list",payload:{}}};
    const response = await previous("core_command",request);
    if(response?.status!==200 || !Array.isArray(response.body?.documents))throw Error("fixture document list unavailable");
    const sourcePin={kind:"source",id:fixed.source_id,revision:fixed.sha256};
    return [item(sourcePin,fixed.original_name,"original","materials","03",{
      format:"txt",status:"unparsed",preview:"original",source_id:fixed.source_id,
      source_revision:fixed.sha256,created_at:fixed.imported_at,updated_at:fixed.imported_at
    }), ...response.body.documents.map(doc => {
      const research = doc.document_id==="doc_stitch_research_probe";
      return item({kind:"document",id:doc.document_id,revision:doc.version+":"+doc.content_sha256},
        doc.title,research?"research":"note",research?"research":"materials",research?"05":"03",
        {version:doc.version,source_id:doc.source_id,source_revision:doc.source_revision});
    })];
  }
  const readScope=async()=>{
    const read=await previous("core_command",{request:{operation:"ui_state_read",payload:{}}});
    return {workspace_id:read.body.workspace_id,restore_epoch:read.body.restore_epoch};
  };
  const equalScope=(scope,body)=>scope.workspace_id===body.workspace_id&&scope.restore_epoch===body.restore_epoch;
  window.__TAURI__.core.invoke=async (command,request)=>{
    if(command!=="core_command")return previous(command,request);
    const operation=request?.request?.operation,payload=request?.request?.payload??{}, body=payload.body??{};
    let response, supplemental=false, unmodeled=false;
    try{
      if(operation==="source_get"){
        supplemental=true;response=payload.source_id===fixed.source_id?{status:200,body:fixed}:{status:404,body:{error:"SYNTHETIC_SOURCE_NOT_FOUND"}};
      }else if(operation==="sources_list"){
        supplemental=true;response={status:200,body:{sources:[fixed]}};
      }else if(operation==="personal_resources_query"||operation==="personal_resources_preview"){
        supplemental=true;
        const scope=await readScope();
        if(!equalScope(scope,body))response={status:409,body:{error:"SYNTHETIC_SCOPE_MISMATCH"}};
        else{
          const rows=await sampleRows(), envelope={schema:"archeaxis.personal-resources/v1",...scope,revision:0};
          if(operation==="personal_resources_preview"){
            const selected=rows.find(row=>pinKey(row.pin)===pinKey(body.pin??{}));
            response=selected?{status:200,body:{...envelope,item:selected,related:[]}}:{status:404,body:{error:"SYNTHETIC_PIN_UNAVAILABLE"}};
          }else{
            // Only the initial catalogue and explicit filter UI are modeled.
            // This tiny fixed sample is NOT a pagination/scalability gate.
            const filter=body.filter??{}, q=(filter.q??"").toLowerCase();
            const visible=(body.view??"all")==="all"?rows.filter(row=>
              (!filter.kind||row.pin.kind===filter.kind)&&(!filter.library||row.library===filter.library)&&
              (!filter.category||row.category===filter.category)&&(!filter.format||row.format===filter.format)&&
              (!filter.status||row.status===filter.status)&&(!filter.ai_status||row.ai_status===filter.ai_status)&&
              (!filter.tag||row.tags.includes(filter.tag))&&(!filter.source_id||
                row.source_id===filter.source_id&&row.source_revision===filter.source_revision)&&
              (!q||row.title.toLowerCase().includes(q))):[];
            if(body.cursor)response={status:409,body:{error:"SYNTHETIC_CURSOR_UNMODELED"}};
            else response={status:200,body:{...envelope,total:visible.length,items:visible,next_cursor:null,
              collections:[],views:[],facets:{...empty,categories:[...new Set(rows.map(row=>row.category))],
                formats:[...new Set(rows.map(row=>row.format))],statuses:[...new Set(rows.map(row=>row.status))],
                ai_statuses:["not_granted"]}}};
          }
        }
      }else if(operation==="teaching_list"){
        supplemental=true;response={status:200,body:{items:[],next_cursor:null}};
      }else if(operation==="personal_resources_organize"||operation==="document_create"||operation==="document_draft"){
        supplemental=true;response={status:503,body:{error:"SYNTHETIC_READ_ONLY_VISUAL_MATRIX"}};
      }else{
        response=await previous(command,request);
        unmodeled=response?.status===200&&response.body&&Object.keys(response.body).length===0;
      }
      calls.push({operation,status:response?.status??null,supplemental,unmodeled});
      return response;
    }catch(error){
      calls.push({operation,status:503,supplemental,unmodeled:true});
      return {status:503,body:{error:"SYNTHETIC_FIXTURE_UNMODELED"}};
    }
  };
})();
"""
    return base + supplement.replace("__ORIGINAL__", json.dumps(a0.A0_SOURCE, ensure_ascii=False))


def theme_and_style(page, a0, theme: str, style: str):
    a0.select_ui_theme(page, theme)
    if page.locator("html").get_attribute("data-aaos-surface-style") != style:
        a0.navigate_ui_page(page, "19")
        editor = page.get_by_role("region", name="界面风格与色调")
        button = editor.get_by_role("button", name="经典扁平" if style == "classic-flat" else "液态玻璃", exact=True)
        button.click()
        page.wait_for_function("style => document.documentElement.dataset.aaosSurfaceStyle === style", arg=style)
        editor.get_by_role("button", name="保存外观与色调", exact=True).click()
        editor.get_by_role("status").filter(has_text="风格、色调和高级外观已一起保存并读回核对（本机）。").wait_for()
    page.wait_for_function("v => document.documentElement.dataset.aaosTheme===v[0] && document.documentElement.dataset.aaosSurfaceStyle===v[1]", arg=[theme, style])


def close_utility(page):
    open_utility = page.locator("details.orbit-utilities[open] > summary")
    if open_utility.count() == 1 and open_utility.is_visible():
        open_utility.click()


def actual_scene(page, stitch):
    layout = page.evaluate(stitch.GEOMETRY)
    state = page.evaluate("""() => ({
      theme:document.documentElement.dataset.aaosTheme,
      style:document.documentElement.dataset.aaosSurfaceStyle,
      route:document.querySelector('[data-current-page-id]')?.dataset.currentPageId,
      hash:location.hash,
      viewport:[innerWidth,innerHeight],
      dpr:devicePixelRatio,
      visibleAlerts:[...document.querySelectorAll('[role="alert"]')].filter(n=>n.getClientRects().length).map(n=>n.innerText.trim().slice(0,180)),
      visibleTitles:[...document.querySelectorAll('h1,h2,h3')].filter(n=>n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden'&&n.getBoundingClientRect().width>2).map(n=>n.innerText.trim().slice(0,130)).filter(Boolean).slice(0,20),
      fixture:(window.__AAOS_VISUAL_MATRIX_LOG__??[]).splice(0)
    })""")
    # Supplemental read-only observation; this claims neither visual quality
    # nor that a CSS band matches the physical appearance of the captured PNG.
    try:
        state["optical_observation"] = page.evaluate("""() => {
          const visible = n => {
            if (!n.getClientRects().length || n.closest('[hidden]')) return false;
            const r=n.getBoundingClientRect(),s=getComputedStyle(n);
            return r.width>1 && r.height>1 && r.bottom>0 && r.right>0 &&
              r.x<innerWidth && r.y<innerHeight && s.visibility!=='hidden' && s.display!=='none';
          };
          const rounded=n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(v=>+v.toFixed(1))};
          const sprops=s=>({borderWidth:s.borderWidth,borderColor:s.borderColor,
            radius:s.borderRadius,boxShadow:s.boxShadow,backgroundColor:s.backgroundColor,
            backgroundImage:s.backgroundImage,opacity:s.opacity,backdropFilter:s.backdropFilter,
            display:s.display,content:s.content,padding:s.padding,maskComposite:s.maskComposite,
            maskImage:s.maskImage,pointerEvents:s.pointerEvents});
          const nodes=new Set(document.querySelectorAll('[data-optic],[data-business-glass-frame],[data-sideglass-stage-header],[data-workbench-pane],.sideglass-stage-body,.aaos-appearance-preview,.stitch-reader-spread,.stitch-reader-details'));
          for(const film of document.querySelectorAll('.optical-film,.appearance-sample-rim')){
            if(film.parentElement)nodes.add(film.parentElement);
          }
          const surfaces=[...nodes].filter(visible).map(n=>{
            const s=getComputedStyle(n),film=n.querySelector(':scope > .optical-film');
            const sample=n.querySelector(':scope > .appearance-sample-rim');
            const c=film?.querySelector(':scope > canvas');
            return {tag:n.tagName,cls:typeof n.className==='string'?n.className:'',
              aria:n.getAttribute('aria-label'),rect:rounded(n),optic:n.dataset.optic??null,
              rim:n.dataset.sideglassRim??null,frame:n.dataset.businessGlassFrame??null,
              hasOpticalFilm:!!film,canvas:c?{width:c.width,height:c.height,rect:rounded(c),
                opacity:getComputedStyle(c).opacity,filter:getComputedStyle(c).filter}:null,
              previewSample:sample?{width:sample.width,height:sample.height,rect:rounded(sample),
                opacity:getComputedStyle(sample).opacity,display:getComputedStyle(sample).display}:null,
              css:sprops(s),after:sprops(getComputedStyle(n,'::after')),
              before:sprops(getComputedStyle(n,'::before')),
              fineRimWidth:s.getPropertyValue('--sideglass-fine-rim-width').trim(),
              fineRimInset:s.getPropertyValue('--sideglass-fine-rim-inset').trim(),
              filmOpacity:film?getComputedStyle(film).opacity:null};
          });
          return {status:'OBSERVED',surfaces,
            reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,
            reducedTransparency:matchMedia('(prefers-reduced-transparency: reduce)').matches,
            forcedColors:matchMedia('(forced-colors: active)').matches};
        }""")
    except Exception as error:
        state["optical_observation"] = {"status":"UNKNOWN", "observation_error":str(error)[:500]}
    return state, layout


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--build-receipt", type=Path, required=True)
    parser.add_argument("--expected-head", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--preflight-only", action="store_true")
    args = parser.parse_args()
    root = args.root.resolve(strict=True)
    out = args.out.resolve()
    if out.exists():
        raise ValueError("fresh output directory required; no previous proof is overwritten")
    out.mkdir(parents=True, exist_ok=False)
    report = {
        "schema":"archeaxis.supplemental-visual-matrix/v1",
        "evidence":"ACTUAL_CHROMIUM_PRODUCTION_DIST_SYNTHETIC_CORE_HOST_FIXTURE",
        "visual_acceptance":"NOT_SCORED", "native_windows":"NOT_EXECUTED",
        "actual_core":"NOT_EXECUTED", "user_acceptance":"NOT_EXECUTED",
        "motion_acceptance":"NOT_EXECUTED_STATIC_REDUCED_MOTION",
        "expected_pages":23, "expected_capture_count":184, "cases":[], "errors":[], "context_browser_errors":[],
        "probe_sha256":sha(Path(__file__).read_bytes())
    }
    try:
        if version("playwright") != "1.61.0":
            raise RuntimeError("use the repository's locked Playwright 1.61.0 container")
        a0 = load("a0_browser_smoke", root/"scripts/a0_browser_smoke.py")
        stitch = load("owned_stitch_fixture", root/"scripts/probes/stitch_ui_browser.py")
        pages = page_registry(root)
        if tuple((w,h) for _,w,h,_ in a0.DESKTOP_MATRIX) != SIZES:
            raise ValueError("acceptance dimensions changed")
        before, build, dist = verify_identity(root, a0, args.build_receipt, args.expected_head)
        report["source_revision"] = before
        report["build_receipt"] = build
        report["index_sha256"] = sha((dist/"index.html").read_bytes())
        report["pages"] = pages
        stub = synthetic_matrix_fixture(a0, stitch)
        report["fixture_sha256"] = sha(stub.encode())
        if not re.fullmatch(r"http://127\.0\.0\.1:[0-9]{1,5}", a0.URL) or not 0 < int(a0.URL.rsplit(":",1)[1]) <= 65535:
            raise ValueError("expected the actual supported A0 loopback origin")
        # The existing fixture starts native WebCrypto hashing during init.
        # about:blank and unrelated frames have no legitimate Core bridge.
        guarded_stub = ("(() => {if (window.top !== window || location.origin !== "
            + json.dumps(a0.URL) + " || !window.isSecureContext || typeof globalThis.crypto?.subtle?.digest !== 'function') return;\n"
            + stub + "\n})();")
        report["fixture_init_guard_sha256"] = sha(guarded_stub.encode())
        report["native_digest_contexts"] = []
        if args.preflight_only:
            report["status"]="PREFLIGHT_ONLY_NO_IMAGES"; return 3
        with a0.serve_frontend(dist) as frontend, sync_playwright() as playwright:
            report["frontend"] = frontend
            browser = playwright.chromium.launch(headless=True)
            report["chromium"] = browser.version
            try:
                for viewport in a0.DESKTOP_MATRIX:
                    _,width,height,scale = viewport
                    for theme in THEMES:
                        for style in STYLES:
                            context = browser.new_context(**a0.viewport_options(viewport), reduced_motion="reduce", service_workers="block")
                            failures = []
                            try:
                                context.add_init_script(guarded_stub)
                                context.route("**/*", lambda route: a0.route_fixture_request(route, failures))
                                context.route_web_socket("**/*", lambda _socket: None)
                                def new_page():
                                    opened=context.new_page()
                                    opened.set_default_timeout(8000)
                                    opened.on("pageerror", lambda error: failures.append("pageerror:"+str(error)+(" | "+str(getattr(error,"stack") or "")[:900] if getattr(error,"stack",None) else "")))
                                    opened.on("console", lambda message: failures.append("console:"+message.text) if message.type=="error" else None)
                                    opened.goto(a0.URL,wait_until="networkidle")
                                    context_check = opened.evaluate("""async value => {
                                      const result={origin:location.origin,secure:window.isSecureContext,
                                        subtleDigest:typeof globalThis.crypto?.subtle?.digest,sha256:null};
                                      if(result.secure && result.subtleDigest==='function'){
                                        const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
                                        result.sha256=[...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
                                      }
                                      return result;
                                    }""", "AAOS-visual-native-digest")
                                    report["native_digest_contexts"].append({"viewport":[width,height],"theme":theme,"style":style,**context_check})
                                    if (context_check["origin"] != a0.URL or context_check["secure"] is not True or
                                        context_check["subtleDigest"] != "function" or
                                        context_check["sha256"] != sha(b"AAOS-visual-native-digest")):
                                        raise RuntimeError("actual supported loopback native WebCrypto did not pass")
                                    a0.pause_first_use_guide(opened)
                                    theme_and_style(opened,a0,theme,style)
                                    close_utility(opened)
                                    return opened
                                page = new_page()
                                needs_reset=False
                                for page_id,label in pages:
                                    case = {"page_id":page_id,"registered_label":label,"viewport":[width,height],"dpr":scale,
                                            "theme":theme,"style":style,"fixture":"synthetic; no real Core"}
                                    name = f"P{page_id}-{width}x{height}-{style}-{theme}.png"
                                    failed_from=len(failures)
                                    try:
                                        if needs_reset:
                                            page.close()
                                            page=new_page()
                                            needs_reset=False
                                        a0.navigate_ui_page(page,page_id)
                                        close_utility(page)
                                        page.wait_for_function("v => document.documentElement.dataset.aaosTheme===v[0] && document.documentElement.dataset.aaosSurfaceStyle===v[1]", arg=[theme,style])
                                        page.wait_for_load_state("networkidle")
                                        page.evaluate("async () => {await document.fonts.ready; await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));}")
                                        actual,geometry=actual_scene(page,stitch)
                                        if actual["route"]!=page_id or actual["viewport"]!=[width,height] or actual["dpr"]!=scale:
                                            raise RuntimeError("visible surface route or viewport differs")
                                        body=page.screenshot(path=str(out/name),full_page=False,animations="disabled")
                                        with Image.open(BytesIO(body)) as img:
                                            if img.size!=(width,height):
                                                raise RuntimeError("actual PNG dimensions differ")
                                        case.update(image={"file":name,"sha256":sha(body),"bytes":len(body),"width":width,"height":height},
                                                    route_observed=True,actual=actual,geometry=geometry,
                                                    fixture_limits=[x for x in actual["fixture"] if x["unmodeled"] or x["status"] not in (200,201)],
                                                    status="CAPTURED")
                                    except Exception as error:
                                        needs_reset=True
                                        case.update(status="ROUTE_OR_CAPTURE_FAILED",error=str(error)[:1200])
                                        # Preserve the first actual failed image, never rename it a PASS.
                                        try:
                                            fail_name=f"FAILED-{name}"
                                            data=page.screenshot(path=str(out/fail_name),full_page=False)
                                            case["failure_image"]={"file":fail_name,"sha256":sha(data),"bytes":len(data)}
                                        except Exception as screenshot_error:
                                            case["failure_screenshot_error"]=str(screenshot_error)[:400]
                                    case["browser_errors"]=failures[failed_from:]
                                    report["cases"].append(case)
                                    write_json(out/"matrix.json",report)
                            except Exception as error:
                                report["errors"].append({"viewport":[width,height],"theme":theme,"style":style,"error":str(error)[:1800]})
                            finally:
                                report["context_browser_errors"].append({"viewport":[width,height],"theme":theme,"style":style,"errors":failures})
                                context.close()
            finally:
                browser.close()
        report["source_after"]=a0.source_revision()
        report["source_consistent"]=report["source_after"]==before
        report["index_consistent"]=sha((dist/"index.html").read_bytes())==report["index_sha256"]
        expected={(p,w,h,s,t) for p,_ in pages for w,h in SIZES for s in STYLES for t in THEMES}
        actual={(c["page_id"],*c["viewport"],c["style"],c["theme"]) for c in report["cases"] if c["status"]=="CAPTURED"}
        report["captured_count"]=len(actual)
        report["missing"]=[list(x) for x in sorted(expected-actual)]
        report["fixture_limited_count"]=sum(bool(c.get("fixture_limits")) for c in report["cases"])
        report["browser_error_count"]=sum(len(c["errors"]) for c in report["context_browser_errors"])
        report["status"]=("CAPTURED_PENDING_INDEPENDENT_REVIEW" if not report["browser_error_count"] and not report["errors"] else "CAPTURED_WITH_BROWSER_REVIEW") if actual==expected and report["source_consistent"] and report["index_consistent"] else "INCOMPLETE"
        return 0 if report["status"]=="CAPTURED_PENDING_INDEPENDENT_REVIEW" else 3
    except Exception as error:
        report["status"]="BLOCKED"
        report["errors"].append(str(error))
        return 3
    finally:
        write_json(out/"matrix.json",report)


if __name__ == "__main__":
    raise SystemExit(main())
