"""Stage immutable official notice bytes (not OS-normalized checkout bytes)."""
import argparse,hashlib,pathlib,subprocess,zipfile
from verify_cpu_wheel import DIST,NOTICE_PINS,require
PINNED_PYBIND_WHEEL="33cdd02a6453380dd71cc70357ce388ad1ee8d32bd0e38fc22b273d050aa29b3"
CT2="0d8bcd362ac75ef860ef161d6f0efad0ae439ff0"
DNNL="64f6bcbcbab628e96f33a62c3e975f8535a7bde4"
SPDLOG="76fb40d95455f249bd70824ecfcae7a8f0930fa3"
CPU="8a494eb1e158ec2050e5f699a504fbc9b896a43b"
def facts(b):
 return f"sha256={hashlib.sha256(b).hexdigest()} bytes={len(b)} LF={b.count(bytes([10]))} CRLF={b.count(bytes([13,10]))}"
def git(root,*args):
 return subprocess.check_output(["git","-C",str(root),*args])
def raw_notice(root,commit,rel,blob,label):
 require(git(root,"rev-parse","HEAD").decode("ascii").strip()==commit,"notice source HEAD differs: "+label)
 require(git(root,"rev-parse",commit+":"+rel).decode("ascii").strip()==blob,"notice path blob differs: "+label)
 b=git(root,"cat-file","blob",blob)
 require(hashlib.sha1(b"blob "+str(len(b)).encode()+bytes([0])+b).hexdigest()==blob,"raw notice object differs: "+label)
 checked=(root/rel).read_bytes()
 lf=b.replace(bytes([13,10]),bytes([10])); crlf=lf.replace(bytes([10]),bytes([13,10]))
 print(f"Notice source {label} blob={blob} raw {facts(b)} checkout {facts(checked)}",flush=True)
 require(checked in (b,lf,crlf),"notice checkout differs beyond exact newline representation: "+label)
 return b
def read_notices(ct2,d,pybind_wheel):
 spd=ct2/"third_party/spdlog";cpu=ct2/"third_party/cpu_features"
 fmt=raw_notice(spd,SPDLOG,"include/spdlog/fmt/bundled/format.h","ee69651ca54fef5b30945992c36b5b291515a462","spdlog/fmt source")
 require(fmt.startswith(b"/*") and b"*/" in fmt,"fmt copyright header absent")
 pybind=pybind_wheel.read_bytes()
 require(hashlib.sha256(pybind).hexdigest()==PINNED_PYBIND_WHEEL,"pybind11 build wheel identity mismatch")
 with zipfile.ZipFile(pybind_wheel) as z:pybind_notice=z.read("pybind11-2.11.1.dist-info/LICENSE")
 m={
 "CTranslate2/LICENSE":raw_notice(ct2,CT2,"LICENSE","aaa6a320e1facba1a794fdfe084ded21ee350c9b","CTranslate2/LICENSE"),
 "oneDNN/LICENSE":raw_notice(d,DNNL,"LICENSE","eb8c6e17e3b462f8496a0379e65fe42a350f71b9","oneDNN/LICENSE"),
 "oneDNN/THIRD-PARTY-PROGRAMS":raw_notice(d,DNNL,"THIRD-PARTY-PROGRAMS","1b8bbccb398cb0c33a74801ce06774726d279393","oneDNN/THIRD-PARTY-PROGRAMS"),
 "spdlog/LICENSE":raw_notice(spd,SPDLOG,"LICENSE","12beadb27e7a9aefdd862374aea37ba94a70977e","spdlog/LICENSE"),
 "spdlog/fmt-LICENSE.txt":fmt[:fmt.index(b"*/")+2]+bytes([10]),
 "cpu_features/LICENSE":raw_notice(cpu,CPU,"LICENSE","a7043c6fdedacc991803384333201058ea1a8865","cpu_features/LICENSE"),
 "pybind11/LICENSE":pybind_notice,
 }
 require(set(m)==set(NOTICE_PINS),"notice coverage differs")
 for n,b in m.items():
  print(f"Notice manifest {n} expected_sha256={NOTICE_PINS[n]} raw {facts(b)}",flush=True)
  require(hashlib.sha256(b).hexdigest()==NOTICE_PINS[n],"upstream notice differs: "+n)
 return m
def main():
 p=argparse.ArgumentParser(description=__doc__)
 for n in ("ct2-source","dnnl-source","pybind-wheel"):
  p.add_argument("--"+n,type=pathlib.Path,required=True)
 mode=p.add_mutually_exclusive_group(required=True)
 mode.add_argument("--unpacked-wheel",type=pathlib.Path)
 mode.add_argument("--preflight-only",action="store_true")
 a=p.parse_args()
 ct2=a.ct2_source.resolve(strict=True);d=a.dnnl_source.resolve(strict=True)
 m=read_notices(ct2,d,a.pybind_wheel)
 if a.preflight_only:
  print("Pinned raw notice preflight 7/7 before native compilation.",flush=True)
  return
 root=a.unpacked_wheel.resolve(strict=True);dist=(root/DIST).resolve(strict=True)
 require(dist.parent==root and (root/"ctranslate2").is_dir() and (dist/"METADATA").is_file(),"not the exact unpacked private wheel")
 licenses=dist/"licenses"
 require(not licenses.is_symlink(),"redirected notice destination")
 for n,b in m.items():
  dest=licenses/pathlib.PurePosixPath(n)
  require(dest.resolve().is_relative_to(dist),"notice destination escaped unpacked wheel")
  require(not dest.exists(),"notice already exists; inspect instead of overwriting")
  dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(b)
  require(dest.read_bytes()==b,"notice staging readback differs: "+n)
 print("Pinned raw source notices staged: 7/7. Re-pack with wheel pack to regenerate RECORD.")
if __name__=="__main__":main()
