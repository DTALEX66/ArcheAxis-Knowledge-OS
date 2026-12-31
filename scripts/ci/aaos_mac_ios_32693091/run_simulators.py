"""One explicit attempt per available iPhone/iPad on runner; no runtime downloads/settings changes."""
import json,pathlib,subprocess,sys
repo=pathlib.Path.cwd()
out=pathlib.Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
h=pathlib.Path(__file__).parent
pdf=repo/"frontend/node_modules/pdfjs-dist"
results={}
try:
    d=json.loads(subprocess.check_output(["xcrun","simctl","list","devices","available","-j"],text=True,timeout=45))
    devices=[(r,x) for r,rows in d["devices"].items() if "iOS" in r for x in rows if x.get("isAvailable",True)]
except Exception as e:
    results["preflight"]={"status":"HOLD","error_type":type(e).__name__};devices=[]
for target in ("iPhone","iPad"):
    choices=sorted([(r,x) for r,x in devices if x["name"].startswith(target)],key=lambda t:(t[1]["state"]=="Booted",t[0],t[1]["name"],t[1]["udid"]),reverse=True)
    result=out/(target+"-receipt.json")
    if not choices:
        results[target]={"status":"HOLD","reason":"no available simulator"};continue
    r,x=choices[0];udid=x["udid"]
    try:
        rc=subprocess.run([sys.executable,str(h/"safari_simulator.py"),"--repo",str(repo),"--pdf-dir",str(pdf),"--udid",udid,"--out",str(result)],timeout=10*60,check=False).returncode
        evidence=json.loads(result.read_text()) if result.is_file() else {}
        status=evidence.get("status","HOLD")
        results[target]={"status":status if rc==0 and status=="SIMULATOR_SAFARI_ORIGIN_UNAVAILABLE_TARGET_PASS" else "HOLD","runtime":r,"name":x["name"],"exit":rc}
    except Exception as e:
        results[target]={"status":"HOLD","error_type":type(e).__name__}
    finally:
        if x["state"]=="Shutdown":
            subprocess.run(["xcrun","simctl","shutdown",udid],timeout=30,check=False)
(out/"summary.json").write_text(json.dumps(results,indent=2)+"\n")
print(json.dumps(results))
raise SystemExit(0 if all(results.get(t,{}).get("status")=="SIMULATOR_SAFARI_ORIGIN_UNAVAILABLE_TARGET_PASS" for t in ("iPhone","iPad")) else 1)
