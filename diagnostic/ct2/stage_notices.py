"""Copy only pinned upstream notice bytes into one unpacked private wheel."""
import argparse,hashlib,pathlib,zipfile
from verify_cpu_wheel import DIST,NOTICE_PINS,require
PINNED_PYBIND_WHEEL="33cdd02a6453380dd71cc70357ce388ad1ee8d32bd0e38fc22b273d050aa29b3"
def main():
 p=argparse.ArgumentParser(description=__doc__)
 for n in ("ct2-source","dnnl-source","pybind-wheel","unpacked-wheel"):
  p.add_argument("--"+n,type=pathlib.Path,required=True)
 a=p.parse_args();ct2=a.ct2_source.resolve(strict=True);d=a.dnnl_source.resolve(strict=True)
 root=a.unpacked_wheel.resolve(strict=True);dist=(root/DIST).resolve(strict=True)
 require(dist.parent==root and (root/"ctranslate2").is_dir() and (dist/"METADATA").is_file(),"not the exact unpacked private wheel")
 fmt=(ct2/"third_party/spdlog/include/spdlog/fmt/bundled/format.h").read_bytes()
 git_blob=hashlib.sha1(b"blob "+str(len(fmt)).encode()+b"\0"+fmt).hexdigest()
 require(git_blob=="ee69651ca54fef5b30945992c36b5b291515a462","fmt source differs")
 require(fmt.startswith(b"/*") and b"*/" in fmt,"fmt copyright header absent")
 pybind=a.pybind_wheel.read_bytes()
 require(hashlib.sha256(pybind).hexdigest()==PINNED_PYBIND_WHEEL,"pybind11 build wheel identity mismatch")
 with zipfile.ZipFile(a.pybind_wheel) as z:pybind_notice=z.read("pybind11-2.11.1.dist-info/LICENSE")
 m={
 "CTranslate2/LICENSE":(ct2/"LICENSE").read_bytes(),
 "oneDNN/LICENSE":(d/"LICENSE").read_bytes(),
 "oneDNN/THIRD-PARTY-PROGRAMS":(d/"THIRD-PARTY-PROGRAMS").read_bytes(),
 "spdlog/LICENSE":(ct2/"third_party/spdlog/LICENSE").read_bytes(),
 "spdlog/fmt-LICENSE.txt":fmt[:fmt.index(b"*/")+2]+b"\n",
 "cpu_features/LICENSE":(ct2/"third_party/cpu_features/LICENSE").read_bytes(),
 "pybind11/LICENSE":pybind_notice,
 }
 for n,b in m.items():require(hashlib.sha256(b).hexdigest()==NOTICE_PINS[n],"upstream notice differs: "+n)
 licenses=dist/"licenses"
 require(not licenses.is_symlink(),"redirected notice destination")
 for n,b in m.items():
  dest=licenses/pathlib.PurePosixPath(n)
  require(dest.resolve().is_relative_to(dist),"notice destination escaped unpacked wheel")
  require(not dest.exists(),"notice already exists; inspect instead of overwriting")
  dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(b)
 print("Pinned source notices staged: 7/7. Re-pack with wheel pack to regenerate RECORD.")
if __name__=="__main__":main()
