"""One explicit alternative-runtime attempt per model; no downloads or retries."""
import argparse,json,pathlib,subprocess,sys
p=argparse.ArgumentParser()
p.add_argument("out")
p.add_argument("--runtime",default="com.apple.CoreSimulator.SimRuntime.iOS-26-2")
p.add_argument("--target",choices=("both","iPhone","iPad"),default="both")
a=p.parse_args()
repo=pathlib.Path.cwd()
out=pathlib.Path(a.out);out.mkdir(parents=True,exist_ok=True)
h=pathlib.Path(__file__).parent
pdf=repo/"frontend/node_modules/pdfjs-dist"
targets=("iPhone","iPad") if a.target=="both" else (a.target,)
models={"iPhone":"iPhone Air","iPad":"iPad mini (A17 Pro)"}
PASS="SIMULATOR_SAFARI_ORIGIN_UNAVAILABLE_TARGET_PASS"
results={t:{"status":"NOT_RUN"} for t in targets}
def persist():
    tmp=out/"summary.json.tmp"
    tmp.write_text(json.dumps(results,indent=2)+"\n")
    tmp.replace(out/"summary.json")
def bounded_tail(e):
    v=getattr(e,"stdout",None) or getattr(e,"output",None) or ""
    if isinstance(v,bytes):v=v.decode(errors="replace")
    return str(v)[-2000:]
persist()
try:
    d=json.loads(subprocess.check_output(["xcrun","simctl","list","devices","available","-j"],stderr=subprocess.STDOUT,text=True,timeout=180))
    devices=[x for x in d["devices"].get(a.runtime,[]) if x.get("isAvailable",True)]
    results["preflight"]={"status":"READY_FOR_EXPLICIT_SELECTION","runtime":a.runtime,"available_models":[x["name"] for x in devices]}
except Exception as e:
    results["preflight"]={"status":"HOLD","error_type":type(e).__name__,"output_tail":bounded_tail(e)}
    devices=[]
persist()
stop_reason=None
for target in targets:
    if stop_reason:
        results[target]={"status":"HOLD","reason":"runner isolation not established: "+stop_reason};persist();continue
    choices=[x for x in devices if x["name"]==models[target] and x["state"]=="Shutdown"]
    result=out/(target+"-receipt.json")
    if len(choices)!=1:
        results[target]={"status":"HOLD","reason":"one exact available shutdown simulator required; no fallback","runtime":a.runtime,"model":models[target]};persist();continue
    x=choices[0];udid=x["udid"]
    results[target]={"status":"STARTED","runtime":a.runtime,"name":x["name"],"udid":udid};persist()
    evidence={}
    try:
        if result.exists():raise RuntimeError("receipt already exists: use a fresh output directory")
        rc=subprocess.run([sys.executable,str(h/"safari_simulator.py"),"--repo",str(repo),"--pdf-dir",str(pdf),"--udid",udid,"--out",str(result)],timeout=15*60,check=False).returncode
        evidence=json.loads(result.read_text()) if result.is_file() else {}
        status=evidence.get("status","HOLD")
        results[target].update(status=status if rc==0 and status==PASS else "HOLD",exit=rc,phase=evidence.get("phase","UNKNOWN"),error_type=evidence.get("error_type"),boot_completed=evidence.get("boot_completed",False))
    except Exception as e:
        results[target].update(status="HOLD",error_type=type(e).__name__)
    finally:
        persist() # preserve original result before slow CoreSimulator cleanup
        try:
            cleanup=subprocess.run(["xcrun","simctl","shutdown",udid],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=60,check=False)
            # Only proceed when this exact device is independently confirmed Shutdown.
            state=json.loads(subprocess.check_output(["xcrun","simctl","list","devices","available","-j"],stderr=subprocess.STDOUT,text=True,timeout=180))
            matches=[v["state"] for values in state["devices"].values() for v in values if v.get("udid")==udid]
            results[target]["cleanup"]={"exit":cleanup.returncode,"states":matches,"output_tail":cleanup.stdout[-2000:]}
            if matches!=["Shutdown"]:stop_reason="shutdown state not confirmed"
        except Exception as e:
            results[target]["cleanup"]={"status":"HOLD","error_type":type(e).__name__,"output_tail":bounded_tail(e)}
            stop_reason=type(e).__name__
        if stop_reason:
            results[target]["status"]="HOLD"
            results[target]["cleanup"]["reason"]=stop_reason
        # Failed boot on a healthy-cleaned runner is still an infrastructure HOLD:
        # do not consume another device attempt after that primary prerequisite fails.
        if not evidence.get("boot_completed",False):
            stop_reason=stop_reason or "previous simulator did not complete boot"
        persist()
print(json.dumps(results))
raise SystemExit(0 if all(results.get(t,{}).get("status")==PASS for t in targets) else 1)
