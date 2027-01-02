"""AAOS private CPU-only CT2 wheel mechanical contract; not a release/legal PASS."""
import argparse, base64, csv, ctypes, hashlib, io, json, pathlib, platform, re, struct, sys, zipfile
from email.parser import BytesParser
VERSION = "4.8.1+aaoscpu1"
TAG = "cp312-cp312-win_amd64"
DIST = f"ctranslate2-{VERSION}.dist-info"
WHEEL_NAME = f"ctranslate2-{VERSION}-{TAG}.whl"
NATIVE = {"ctranslate2/ctranslate2.dll", "ctranslate2/_ext.cp312-win_amd64.pyd"}
NOTICE_PINS = {
  "CTranslate2/LICENSE": "54aa79d9fe3c09e67a16dcd95b9e88676405a6ec174efda31036983cf7672ecb",
  "oneDNN/LICENSE": "dd12452e1ae11e3282271aa5895d8175296b83e936a027209f9399d26a407d0f",
  "oneDNN/THIRD-PARTY-PROGRAMS": "9117585dfc6b5cd0fafc063312f28a86ec82eb97bf68316dcefcaaa7fc11428e",
  "spdlog/LICENSE": "a7241a379cb98d37788f82c2fc2e484c3ae85dae881fd3406f0637644850926f",
  "spdlog/fmt-LICENSE.txt": "61f3c61f5cd6b9d82639658cd3ea016783bc87000f9827edbc776ac8af51acf2",
  "cpu_features/LICENSE": "af272c1b4dd08dd61d43e001d3134119d03ca7a2b057a64f7355fdf27fbea3dd",
  "pybind11/LICENSE": "83965b843b98f670d3a85bd041ed4b372c8ec50d7b4a5995a83ac697ba675dcb"
}
CT2_CACHE = {
    "WITH_MKL":"OFF","WITH_DNNL":"ON","WITH_ACCELERATE":"OFF",
    "WITH_OPENBLAS":"OFF","WITH_RUY":"OFF","WITH_CUDA":"OFF","WITH_CUDNN":"OFF",
    "WITH_HIP":"OFF","CUDA_DYNAMIC_LOADING":"OFF","WITH_TENSOR_PARALLEL":"OFF",
    "WITH_FLASH_ATTN":"OFF","OPENMP_RUNTIME":"NONE","BUILD_SHARED_LIBS":"ON",
    "BUILD_CLI":"OFF","BUILD_TESTS":"OFF","ENABLE_CPU_DISPATCH":"ON",
}
DNNL_CACHE = {
    "DNNL_LIBRARY_TYPE":"STATIC","DNNL_CPU_RUNTIME":"SEQ","DNNL_GPU_RUNTIME":"NONE",
    "DNNL_ENABLE_PRIMITIVE":"ALL","DNNL_ENABLE_WORKLOAD":"INFERENCE","ONEDNN_BUILD_GRAPH":"OFF",
    "DNNL_BUILD_EXAMPLES":"OFF","DNNL_BUILD_TESTS":"OFF",
}
FORBIDDEN = re.compile(r"(?:cudnn|cublas|cudart|nvcuda|nvrtc|nvjitlink|nvml|cufft|curand|cusparse|cupti|cufile|cudadebugger|nccl|libiomp|libomp|libgomp|vcomp|mkl|tbb|sycl|amdhip|hipblas|rocblas|rocsolver|cutlass)",re.I)
APPROVED_RUNTIME = {"ctranslate2.dll","python312.dll","kernel32.dll","kernelbase.dll","ntdll.dll","ucrtbase.dll","msvcp140.dll","msvcp140_1.dll","msvcp140_2.dll","vcruntime140.dll","vcruntime140_1.dll","vcruntime140_threads.dll","concrt140.dll","advapi32.dll","bcrypt.dll","dbghelp.dll","ole32.dll","oleaut32.dll","psapi.dll","user32.dll","shlwapi.dll","ws2_32.dll","shell32.dll","crypt32.dll","version.dll","setupapi.dll","winmm.dll","normaliz.dll","secur32.dll"}
def require(ok,msg):
    if not ok: raise ValueError(msg)
def digest(b): return hashlib.sha256(b).hexdigest()
def record_hash(b): return "sha256="+base64.urlsafe_b64encode(hashlib.sha256(b).digest()).decode().rstrip("=")
def file_digest(p):
    h=hashlib.sha256()
    with p.open("rb") as f:
        for b in iter(lambda:f.read(1024*1024),b""):h.update(b)
    return h.hexdigest()
def cache_values(text):
    out={}
    for line in text.splitlines():
        m=re.match(r"^([^#/][^:]*):[^=]+=(.*)$",line)
        if m:
            require(m.group(1) not in out,"duplicate CMake cache entry")
            out[m.group(1)]=m.group(2)
    return out
def check_flags(values,expected):
    for k,v in expected.items():
        require(values.get(k)==v,f"unexpected or missing CMake cache flag {k}")
def verify_caches(ct2_text,dnnl_text,dnnl_prefix):
    c,d=cache_values(ct2_text),cache_values(dnnl_text)
    check_flags(c,CT2_CACHE);check_flags(d,DNNL_CACHE)
    root=pathlib.Path(dnnl_prefix).resolve(strict=True)
    for k in ("DNNL_INCLUDE_DIR","DNNL_LIBRARY"):
        v=c.get(k)
        require(bool(v),f"missing {k}")
        p=pathlib.Path(v).resolve(strict=True)
        require(p.is_relative_to(root),f"{k} not from reviewed oneDNN prefix")
    require(pathlib.Path(c["DNNL_INCLUDE_DIR"]).is_dir(),"bad oneDNN include dir")
    require(pathlib.Path(c["DNNL_LIBRARY"]).name.lower()=="dnnl.lib","unexpected oneDNN static library")
    return {"ct2":{k:c[k] for k in CT2_CACHE},"oneDNN":{k:d[k] for k in DNNL_CACHE}}
def pe_imports(data):
    """Read ordinary and delay-import DLL names from x64 PE tables, not code."""
    def u(off,n):
        require(0<=off and off+n<=len(data),"PE table out of bounds")
        return int.from_bytes(data[off:off+n],"little")
    require(len(data)>=64 and data[:2]==b"MZ","not PE")
    pe=u(0x3c,4)
    require(pe+24<=len(data) and data[pe:pe+4]==b"PE\0\0" and u(pe+4,2)==0x8664,"not x64 PE")
    nsec=u(pe+6,2);op=pe+24;osz=u(pe+20,2)
    require(1<=nsec<=96 and osz>=112 and op+osz<=len(data) and u(op,2)==0x20b,"bad PE32+ header")
    count=u(op+108,4);imbase=u(op+24,8);sections=[]
    for j in range(nsec):
        at=op+osz+40*j
        require(at+40<=len(data),"invalid section headers")
        vs,va,rs,raw=(u(at+k,4) for k in (8,12,16,20))
        require(raw+rs<=len(data),"section exceeds file")
        sections.append((va,vs,rs,raw))
    def locate(rva,n=1):
        for va,vs,rs,raw in sections:
            if va<=rva and rva-va+n<=rs:
                return raw+rva-va
        size_headers=u(op+60,4)
        if rva+n<=min(size_headers,len(data)):return rva
        raise ValueError("unmapped PE RVA")
    def name_at(rva):
        off=locate(rva)
        end=data.find(b"\0",off,min(off+256,len(data)))
        require(end>off,"invalid DLL name")
        raw=data[off:end]
        require(re.fullmatch(rb"[A-Za-z0-9_.+-]+\.dll",raw,re.I),"unexpected import name")
        return raw.decode("ascii").lower()
    result={}
    for index,label,stride in ((1,"imports",20),(13,"delay_imports",32)):
        result[label]=[]
        if count<=index:continue
        require(osz>=112+(index+1)*8,"invalid data directory count")
        rva=u(op+112+8*index,4);size=u(op+116+8*index,4)
        if rva==size==0:continue
        require(rva and size>=stride,"bad import directory")
        terminated=False
        for j in range(min(size//stride,1024)):
            off=locate(rva+j*stride,stride)
            row=data[off:off+stride]
            if not any(row):terminated=True;break
            if label=="imports":nrva=u(off+12,4)
            else:
                attrs=u(off,4);nrva=u(off+4,4)
                require(attrs&1,"non-RVA delay imports require separate review")
            result[label].append(name_at(nrva))
        require(terminated,"unterminated import table")
    return result
def validate_imports(names):
    unknown=[]
    for n in names:
        require(not FORBIDDEN.search(n),"prohibited native dependency: "+n)
        if n not in APPROVED_RUNTIME and not n.startswith(("api-ms-win-","ext-ms-win-")):unknown.append(n)
    require(not unknown,"unreviewed native import names: "+", ".join(sorted(set(unknown))))
def inspect_wheel(blob,donor,notice_pins=NOTICE_PINS):
    require(digest(blob)!="49f96e861b57301f0b76a082109bde2cac8204a6b4fedc870883008271e82251","original vendor wheel rejected")
    require(len(blob)<=100*1024*1024,"unexpected wheel size")
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        require(len(z.infolist())<=3000 and sum(x.file_size for x in z.infolist())<=300*1024*1024,"wheel resource bound exceeded")
        members={}
        for x in z.infolist():
            if x.is_dir():continue
            n=x.filename;p=pathlib.PurePosixPath(n)
            require(not p.is_absolute() and p.as_posix()==n and "\\" not in n and ":" not in n and ".." not in p.parts,"unsafe wheel path")
            require(n.casefold() not in members,"duplicate/case-colliding member")
            members[n.casefold()]=n
        files={n:z.read(n) for n in members.values()}
    meta=BytesParser().parsebytes(files[DIST+"/METADATA"])
    w=BytesParser().parsebytes(files[DIST+"/WHEEL"])
    require(meta["Name"]=="ctranslate2" and meta["Version"]==VERSION,"private wheel identity mismatch")
    require(w.get_all("Tag")==[TAG] and w["Root-Is-Purelib"]=="false","incorrect ABI tag")
    recpath=DIST+"/RECORD";rec={}
    for row in csv.reader(io.StringIO(files[recpath].decode("utf-8"))):
        require(len(row)==3 and row[0] not in rec,"invalid RECORD")
        rec[row[0]]=row[1:]
    require(set(rec)==set(files) and rec[recpath]==["",""],"RECORD inventory mismatch")
    for n,b in files.items():
        if n!=recpath:require(rec[n]==[record_hash(b),str(len(b))],"RECORD member mismatch")
    require({n for n in files if n.lower().endswith((".dll",".pyd",".exe",".lib",".so",".dylib"))}==NATIVE,"unexpected/missing native wheel member")
    require(files["ctranslate2/ctranslate2.dll"]==donor,"DLL differs from explicitly reviewed build donor")
    imports={}
    for n in sorted(NATIVE):
        imports[n]=pe_imports(files[n]);validate_imports(imports[n]["imports"]+imports[n]["delay_imports"])
    ext=imports["ctranslate2/_ext.cp312-win_amd64.pyd"]
    require("ctranslate2.dll" in ext["imports"]+ext["delay_imports"],"Python extension does not import the selected CT2 library")
    expected={DIST+"/licenses/"+name:h for name,h in notice_pins.items()}
    for n,h in expected.items():require(digest(files[n])==h,"missing/changed upstream notice")
    return {"wheel_sha256":digest(blob),"version":VERSION,"tag":TAG,"native":{n:digest(files[n]) for n in sorted(NATIVE)},"imports":imports,"notice_sha256":expected,"members":{n:{"bytes":len(b),"sha256":digest(b)} for n,b in files.items()}}
def loaded_paths():
    # Own isolated test interpreter only. No other process inspection.
    from ctypes import wintypes as w
    psapi=ctypes.WinDLL("psapi",use_last_error=True);kernel=ctypes.WinDLL("kernel32",use_last_error=True)
    kernel.GetCurrentProcess.restype=w.HANDLE
    psapi.EnumProcessModulesEx.argtypes=[w.HANDLE,ctypes.POINTER(w.HMODULE),w.DWORD,ctypes.POINTER(w.DWORD),w.DWORD]
    psapi.EnumProcessModulesEx.restype=w.BOOL
    psapi.GetModuleFileNameExW.argtypes=[w.HANDLE,w.HMODULE,w.LPWSTR,w.DWORD]
    psapi.GetModuleFileNameExW.restype=w.DWORD
    process=kernel.GetCurrentProcess()
    size=1024
    while True:
        require(size<=8192,"module count bound exceeded");handles=(w.HMODULE*size)();needed=w.DWORD()
        require(psapi.EnumProcessModulesEx(process,handles,ctypes.sizeof(handles),ctypes.byref(needed),3),"cannot list own modules")
        if needed.value<=ctypes.sizeof(handles):break
        size=needed.value//ctypes.sizeof(w.HMODULE)+8
    out=[]
    for h in handles[:needed.value//ctypes.sizeof(w.HMODULE)]:
        path=ctypes.create_unicode_buffer(32768)
        c=psapi.GetModuleFileNameExW(process,h,path,len(path))
        require(0<c<len(path),"cannot identify loaded module")
        out.append(pathlib.Path(path.value).resolve(strict=True))
    return out
def probe_installed(site,audit):
    require(sys.platform=="win32" and platform.machine().lower() in {"amd64","x86_64"} and sys.version_info[:2]==(3,12),"requires actual Windows x64 CPython 3.12")
    import importlib.util
    root=site.resolve(strict=True);spec=importlib.util.find_spec("ctranslate2")
    require(spec is not None and pathlib.Path(spec.origin).resolve().is_relative_to(root/"ctranslate2"),"CT2 resolved outside explicit site")
    import ctranslate2
    require(ctranslate2.__version__==VERSION,"wrong imported version")
    types=ctranslate2.get_supported_compute_types("cpu")
    require("int8" in types and "float32" in types,"CPU int8/float32 unavailable")
    require(ctranslate2.get_cuda_device_count()==0,"unexpected CUDA device")
    try:
        ctranslate2.get_supported_compute_types("cuda")
    except Exception as e:
        require("not compiled with CUDA support" in str(e),"CUDA rejection not verified")
    else:raise ValueError("CUDA unexpectedly supported")
    actual=loaded_paths()
    require(not [x for x in actual if FORBIDDEN.search(x.name)],"forbidden vendor module loaded in isolated interpreter")
    package_native={}
    for n,h in audit["native"].items():
        expected=(root/pathlib.PurePosixPath(n)).resolve(strict=True)
        matches=[p for p in actual if p.name.casefold()==expected.name.casefold()]
        require(matches==[expected] and file_digest(expected)==h,"wrong, absent or duplicate selected native module")
        package_native[n]=h
    return {"version":VERSION,"cpu_compute_types":sorted(types),"cuda_devices":0,"explicit_cuda_rejection":True,"loaded_native_hashes":package_native}
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--wheel",type=pathlib.Path,required=True);p.add_argument("--donor-dll",type=pathlib.Path,required=True)
    p.add_argument("--ct2-cache",type=pathlib.Path,required=True);p.add_argument("--dnnl-cache",type=pathlib.Path,required=True);p.add_argument("--dnnl-prefix",type=pathlib.Path,required=True)
    p.add_argument("--probe-installed",type=pathlib.Path)
    a=p.parse_args()
    try:
        require(a.wheel.name==WHEEL_NAME,"candidate filename mismatch")
        caches=verify_caches(a.ct2_cache.read_text(encoding="utf-8"),a.dnnl_cache.read_text(encoding="utf-8"),a.dnnl_prefix)
        audit=inspect_wheel(a.wheel.read_bytes(),a.donor_dll.read_bytes())
        installed=probe_installed(a.probe_installed,audit) if a.probe_installed else None
        print(json.dumps({"mechanics":"PASS_SELECTED","caches":caches,"wheel":audit,"installed":installed,"real_asr":"NOT_RUN","formal_release":"HOLD_SOURCE_CLOSURE_RIGHTS_AND_MEDIA_ACCEPTANCE"},indent=2));return 0
    except (OSError,ValueError,KeyError,TypeError,zipfile.BadZipFile) as e:
        print(json.dumps({"mechanics":"FAIL","formal_release":"HOLD","error":str(e)}));return 1
if __name__=="__main__":raise SystemExit(main())
