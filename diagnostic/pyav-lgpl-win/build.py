"""One disposable public standard Windows runner. No release, no wheel upload."""
from __future__ import annotations
import hashlib, importlib.util, json, os, platform, re, shutil, subprocess, sys, urllib.request, zipfile
from pathlib import Path
from typing import Iterable

RECIPE = Path(__file__).resolve().parent
FF_COMMIT = "38b88335f99e76ed89ff3c93f877fdefce736c13"
AV_COMMIT = "54a4395bb4cdd9cdd53ff6216c50b69f6475c13d"
GOLDEN_COMMIT = "626776401464ca5b835be2fc54f0e153399df468"
GOLDEN_REPO = "https://raw.githubusercontent.com/DTALEX66/ArcheAxis-Knowledge-OS/" + GOLDEN_COMMIT
OFFICIAL_TOOLS = {
    "make-4.4.1-3-x86_64.pkg.tar.zst": "af0bdba17f06fe037f0194069adaa31a8fe45f1a11381501896aea1fae37bd5d",
    "nasm-3.02-1-x86_64.pkg.tar.zst": "1ab3d9d7f86f57a66cc506799648527b9215c3eb1b7bd404d886d59b503a05b7",
}
NOTICES = {
    "COPYING.LGPLv2.1": "246041b6ecf9bc32d718a62c57877c78b5eb397b6467e74ed7ae2626ab189c30",
    "LICENSE.md": "2e1d16c72fd74e12063776371da757322f8b77589386532f4fd8634bde7de1af",
}
WHEEL = "av-18.0.0+aaoslgpl1-cp311-abi3-win_amd64.whl"
DLLS = {"avcodec-62.dll", "avformat-62.dll", "avdevice-62.dll", "avutil-60.dll",
        "avfilter-11.dll", "swscale-9.dll", "swresample-6.dll"}
FF_LIBS = ("avcodec", "avformat", "avdevice", "avutil", "avfilter", "swscale", "swresample")

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def sha(path: Path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def git_blob(path: Path):
    b = path.read_bytes()
    return hashlib.sha1(f"blob {len(b)}\0".encode() + b).hexdigest()

def run(args, *, cwd=None, env=None, capture=False, to=None):
    a = [str(x) for x in args]
    print("RUN", subprocess.list2cmdline(a), flush=True)
    if to is not None:
        with to.open("wb") as f:
            subprocess.run(a, cwd=cwd, env=env, check=True, stdout=f)
        return None
    p = subprocess.run(a, cwd=cwd, env=env, check=True,
                       stdout=subprocess.PIPE if capture else None,
                       encoding="utf-8" if capture else None, errors="replace" if capture else None)
    return p.stdout.strip() if capture else None

def download(url: str, to: Path, expected: str | None, limit: int):
    require(url.startswith("https://"), "HTTPS source required")
    require(not to.exists(), "download target must be fresh")
    with urllib.request.urlopen(url, timeout=90) as response:
        require(response.geturl().startswith("https://"), "non-HTTPS redirect refused")
        b = response.read(limit+1)
    require(0 < len(b) <= limit, "unexpected file bytes: " + to.name)
    actual = hashlib.sha256(b).hexdigest()
    if expected is not None:
        require(actual == expected, "official pinned bytes mismatch: " + to.name)
    to.write_bytes(b)
    print("SOURCE", to.name, len(b), actual, flush=True)

def exact_repo(root: Path, remote: str, commit: str):
    root.mkdir()
    run(["git", "init", "--quiet", root])
    run(["git", "-C", root, "config", "core.autocrlf", "false"])
    run(["git", "-C", root, "remote", "add", "origin", remote])
    run(["git", "-C", root, "fetch", "--depth=1", "--no-tags", "origin", commit])
    run(["git", "-C", root, "checkout", "--detach", "FETCH_HEAD"])
    require(run(["git", "-C", root, "rev-parse", "HEAD"], capture=True) == commit, "wrong source commit")
    require(run(["git", "-C", root, "status", "--porcelain"], capture=True) == "", "dirty initial source")
    print("GIT_TREE", root.name, run(["git", "-C", root, "rev-parse", "HEAD^{tree}"], capture=True))

def developer_env() -> dict:
    vswhere = Path(os.environ["ProgramFiles(x86)"]) / "Microsoft Visual Studio/Installer/vswhere.exe"
    require(vswhere.is_file(), "Official VS2022 runner component vswhere absent")
    vs = run([vswhere, "-latest", "-version", "[17.0,18.0)", "-products", "*", "-requires",
              "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath"], capture=True)
    require(bool(vs), "No official VS2022 x64 compiler installation")
    dev = Path(vs) / "Common7/Tools/VsDevCmd.bat"
    require(dev.is_file(), "VsDevCmd missing")
    # Capture the process-local MSVC environment, never display arbitrary runner environment/secrets.
    result = subprocess.run(f'call "{dev}" -no_logo -arch=x64 -host_arch=x64 >nul && set',
                            shell=True, check=True, stdout=subprocess.PIPE, text=True, errors="replace")
    env = os.environ.copy()
    names = {"path","include","lib","libpath","vctoolsinstalldir","vcinstalldir","vsinstalldir","visualstudioversion",
             "windowssdkdir","windowssdkversion","windowssdkbinpath","windowssdklibversion","universalcrtsdkdir","ucrtversion",
             "vscmd_arg_tgt_arch","vscmd_arg_host_arch","vscmd_ver","frameworkdir","frameworkversion","framework40version"}
    for line in result.stdout.splitlines():
        if "=" not in line or line.startswith("="):
            continue
        k, v = line.split("=", 1)
        if k.casefold() in names and v.strip():
            env[k.upper()] = v
    require(env.get("VSCMD_ARG_TGT_ARCH", "").lower() == "x64", "not x64 VS environment")
    # Isolate the actual Microsoft compiler/linker; explicitly prefer this
    # path, not the conflicting MSYS file-link command or a MinGW compiler.
    vs_bin = Path(env["VCTOOLSINSTALLDIR"]) / "bin/Hostx64/x64"
    require((vs_bin/"cl.exe").is_file() and (vs_bin/"link.exe").is_file(), "actual x64 cl/link missing")
    env["AAOS_VS_BIN"] = str(vs_bin)
    for f in ("cl.exe","link.exe","dumpbin.exe"):
        tool = vs_bin / f
        require(tool.is_file(), "missing " + f)
        print("MSVC_TOOL", f, sha(tool))
    print("MSVC_ROOT", Path(vs).name, "VS", env.get("VISUALSTUDIOVERSION"), "SDK", env.get("WINDOWSSDKVERSION"),
          "VCTools", Path(env["VCTOOLSINSTALLDIR"].rstrip("\\/")).name, flush=True)
    return env

def msys_setup(root: Path, env: dict):
    msys = Path("C:/msys64/usr/bin")
    bash = msys / "bash.exe"
    require(all((msys/f).is_file() for f in ("bash.exe","pacman.exe","pacman-key","gpg.exe","bsdtar.exe","msys-2.0.dll")),
            "official hosted MSYS2 base missing; no install or alternate keys")
    env["MSYSTEM"] = "MSYS"
    env["MSYS2_PATH_TYPE"] = "inherit"
    env["PATH"] = env["AAOS_VS_BIN"] + os.pathsep + str(msys) + os.pathsep + env["PATH"]
    env["AAOS_TOOL_ROOT"] = str(root)
    # These exact detached signatures were retrieved in the first authorized
    # runner. An unchanged SHA is not proof of authenticity: the official
    # native pacman/libalpm TrustedOnly verification is mandatory before extraction.
    sig_pins = {
        "make-4.4.1-3-x86_64.pkg.tar.zst": "7f53c96aeb1a29d9917e2b00e9f709fbdc5b0458e6535e88b1fed69365191265",
        "nasm-3.02-1-x86_64.pkg.tar.zst": "945695a7d715c5c01519493be751cd36a22fb993a5a7069bff0a2a5a83ff7dc9",
    }
    pkgs = root/"tool-packages"
    pkgs.mkdir()
    for name, pin in OFFICIAL_TOOLS.items():
        url = "https://repo.msys2.org/msys/x86_64/" + name
        download(url, pkgs/name, pin, 2_000_000)
        download(url+".sig", pkgs/(name+".sig"), sig_pins[name], 32_768)
        require((pkgs/(name+".sig")).stat().st_size==566,"unexpected signature bytes")
    # The earlier real run proved this isolated official init/populate works.
    # The hosted pacman 6.1.0 wrapper has an upstream initialization/guard
    # mismatch; never change any lock/permission flag. The supported native
    # -U --print path loads and verifies local package signatures before it
    # prints its transaction plan. With Required TrustedOnly, no repository
    # configuration, and print-mode's refusal of IMPORT_KEY it does not install,
    # update or retrieve unknown keys. Actual debug trust evidence is mandatory.
    setup = r'''
set -euo pipefail
r=$(/usr/bin/cygpath -u "$AAOS_TOOL_ROOT")
p="$r/tool-packages"
keyring="$r/msys2-job-keyring"
bin="$r/verified-build-tools"
test ! -e "$keyring" && test ! -e "$bin"
/usr/bin/pacman -Q msys2-keyring gnupg bsdtar msys2-runtime libintl
/usr/bin/pacman -T libintl sh
for f in /usr/share/pacman/keyrings/msys2.gpg /usr/share/pacman/keyrings/msys2-trusted /usr/share/pacman/keyrings/msys2-revoked; do
  test -f "$f"
  /usr/bin/pacman -Qo "$f"
  /usr/bin/sha256sum "$f"
done
test -s /usr/share/pacman/keyrings/msys2.gpg && test -s /usr/share/pacman/keyrings/msys2-trusted
test "$(command -v gpg.exe)" = /usr/bin/gpg.exe
export GNUPGHOME="$keyring"
/usr/bin/pacman-key --gpgdir "$keyring" --init
/usr/bin/pacman-key --gpgdir "$keyring" --populate msys2
# Local database metadata only, from the official base. No global pacman
# database, repository config, cache, log, keyring or installed tools changed.
export LC_ALL=C
host_db=$(/usr/bin/pacman-conf DBPath)/local
host_db=$(/usr/bin/realpath "$host_db")
test "$host_db" = /var/lib/pacman/local && test -d "$host_db"
test -z "$(/usr/bin/find "$host_db" ! -type f ! -type d -print -quit)"
metadata_bytes=$(/usr/bin/du -sb "$host_db" | /usr/bin/cut -f1)
test "$metadata_bytes" -gt 0 && test "$metadata_bytes" -le 134217728
echo "READ_ONLY_INSTALLED_DB_METADATA_BYTES $metadata_bytes"
db="$r/native-pacman-db"
cache="$r/native-pacman-cache"
config="$r/signature-required.conf"
log="$r/native-pacman.log"
test ! -e "$db" && test ! -e "$cache" && test ! -e "$config" && test ! -e "$log"
mkdir "$db" "$cache"
/usr/bin/cp -R "$host_db" "$db/local"
cat > "$config" <<'PACMAN_CONF'
[options]
Architecture = x86_64
SigLevel = Required TrustedOnly
LocalFileSigLevel = Required TrustedOnly
RemoteFileSigLevel = Required TrustedOnly
PACMAN_CONF
# No repository sections: package manager reads only the supplied local archive
# and exact adjacent .sig. Printed transactions cannot commit, and native
# cb_question in print mode rejects IMPORT_KEY. Do not manually invoke GPG.
/usr/bin/pacman --config "$config" --dbpath "$db" --cachedir "$cache" --logfile "$log" --gpgdir "$keyring" -T libintl sh
for row in 'make|4.4.1-3|make-4.4.1-3-x86_64.pkg.tar.zst' 'nasm|3.02-1|nasm-3.02-1-x86_64.pkg.tar.zst'; do
  IFS='|' read -r name ver file <<< "$row"
  f="$p/$file"
  test -f "$f.sig"
  plan="$r/$name-native-plan.txt"
  trace="$r/$name-native-signature.log"
  if ! /usr/bin/pacman --config "$config" --dbpath "$db" --cachedir "$cache" --logfile "$log" --gpgdir "$keyring" --debug -U --print --print-format '%n|%v' "$f" > "$plan" 2> "$trace"; then
    echo "Native local signature/plan transaction failed: $file" >&2
    /usr/bin/tail -n 100 "$trace" >&2
    exit 1
  fi
  if ! { test "$(cat "$plan")" = "$name|$ver" &&
      /usr/bin/grep -Fq 'sig data: <from .sig>' "$trace" &&
      /usr/bin/grep -Fq '1 signatures returned' "$trace" &&
      /usr/bin/grep -Eq 'status: Success[[:space:]]*$' "$trace" &&
      /usr/bin/grep -Eq 'validity: (full|ultimate); reason: Success[[:space:]]*$' "$trace" &&
      /usr/bin/grep -Fq 'signature is fully trusted' "$trace"; }; then
    echo "Expected exact package plan and full-trust evidence not present: $file" >&2
    cat "$plan" >&2
    /usr/bin/tail -n 100 "$trace" >&2
    exit 1
  fi
  if /usr/bin/grep -Eq 'summary: (red|key revoked|key expired|sig expired|key missing)|disabled 1|signature is not valid|signature is unknown trust|signature is marginal trust|signature should never be trusted' "$trace"; then
    echo "Unexpected signature status: $file" >&2
    /usr/bin/tail -n 100 "$trace" >&2
    exit 1
  fi
  /usr/bin/grep -E 'sig data:|signatures returned|fingerprint:|status: Success|validity: (full|ultimate); reason: Success|signature is fully trusted' "$trace"
  echo "MSYS2_NATIVE_TRUSTED_SIGNATURE_VERIFIED $name|$ver"
done
# Official packages are archives; select the two advertised executables only.
# Do not install them or modify C:/msys64, pacman DB or host PATH. Dependencies
# above remain provided by the existing official image.
mkdir "$bin"
/usr/bin/bsdtar -xOf "$p"/make-4.4.1-3-x86_64.pkg.tar.zst usr/bin/make.exe > "$bin/make.exe"
/usr/bin/bsdtar -xOf "$p"/nasm-3.02-1-x86_64.pkg.tar.zst usr/bin/nasm.exe > "$bin/nasm.exe"
test -s "$bin/make.exe" && test -s "$bin/nasm.exe"
/usr/bin/sha256sum "$bin/make.exe" "$bin/nasm.exe"
"$bin/make.exe" --version
"$bin/nasm.exe" -v
'''
    run([bash,"--noprofile","--norc","-c",setup], env=env, cwd=root)
    tool_bin=root/"verified-build-tools"
    require({p.name for p in tool_bin.iterdir()}=={"make.exe","nasm.exe"},"unexpected tool output")
    env["AAOS_VERIFIED_TOOL_BIN"]=str(tool_bin)
    env["PATH"]=env["AAOS_VS_BIN"]+os.pathsep+str(tool_bin)+os.pathsep+str(msys)+os.pathsep+env["PATH"]
    print("BUILD_TOOL_HASHES", {str(p.name):sha(p) for p in (msys/"bash.exe",msys/"pacman.exe",msys/"gpg.exe",msys/"bsdtar.exe",tool_bin/"make.exe",tool_bin/"nasm.exe")})
    return bash

def verify_msvc_import_header(path: Path, expected_dll: str):
    """Check native COFF short import records, not a mere .lib filename."""
    import struct
    data = path.read_bytes()
    require(data[:8] == b"!<arch>\n", "not a COFF archive: " + path.name)
    offset, short_count = 8, 0
    while offset < len(data):
        header = data[offset:offset+60]
        require(len(header) == 60 and header[58:60] == b"\x60\n", "bad COFF archive header")
        name = header[:16].strip()
        size_text = header[48:58].strip()
        require(size_text.isdigit(), "invalid COFF member size")
        size = int(size_text)
        start = offset + 60
        end = start + size
        require(end <= len(data), "truncated COFF archive member")
        member = data[start:end]
        offset = end + (size & 1)
        if size & 1:
            require(data[end:offset] == b"\n", "invalid COFF archive padding")
        if name in (b"/", b"//"):  # linker index and long-name table
            continue
        require(len(member) >= 20, "truncated COFF object")
        if member[:4] != b"\0\0\xff\xff":
            require(struct.unpack_from("<H", member)[0] == 0x8664,
                    "non-x64 COFF descriptor/object")
            continue
        sig1, sig2, version, machine, timestamp, payload_size, ordinal, types = struct.unpack_from(
            "<HHHHIIHH", member)
        require(version == 0 and machine == 0x8664 and payload_size == len(member)-20,
                "invalid or non-x64 short import object")
        require(types >> 5 == 0 and (types & 3) < 3, "invalid import header flags")
        parts = member[20:].split(b"\0")
        require(len(parts) >= 3 and parts[-1] == b"" and all(parts[:-1]),
                "invalid import object name strings")
        require(parts[1].lower() == expected_dll.encode("ascii"), "wrong import DLL name/version")
        short_count += 1
    require(offset == len(data) and short_count > 0, "no verified MSVC short import members")
    return short_count


def verify_x64_dll_header(path: Path):
    """Check the actual named donor PE image before using its import archive."""
    import struct
    with path.open("rb") as f:
        dos = f.read(64)
        require(len(dos) == 64 and dos[:2] == b"MZ", "not a PE DLL")
        offset = struct.unpack_from("<I", dos, 60)[0]
        require(64 <= offset <= path.stat().st_size-26, "bad PE header offset")
        f.seek(offset)
        header = f.read(26)
    require(header[:4] == b"PE\0\0" and struct.unpack_from("<H", header, 4)[0] == 0x8664
            and struct.unpack_from("<H", header, 22)[0] & 0x2000
            and struct.unpack_from("<H", header, 24)[0] == 0x20b,
            "donor is not an x64 PE32+ DLL")


def stage_msvc_import_libraries(build: Path, prefix: Path, env: dict):
    """MSVC FFmpeg n8.1.2 installs import libs into SHLIBDIR (bin).

    PyAV setup.py searches prefix/lib. Admit exactly seven byte-identical
    fresh-build import libraries, then copy only those files into lib. Keep
    the versioned DLL donor and all original source/license checks unchanged.
    """
    import stat

    def ordinary(path: Path, directory=False):
        value = path.lstat()
        require(not stat.S_ISLNK(value.st_mode) and not getattr(value, "st_file_attributes", 0) & 0x400
                and (stat.S_ISDIR(value.st_mode) if directory else
                     stat.S_ISREG(value.st_mode) and value.st_size > 0),
                "not an ordinary build path: " + path.name)

    bin_dir, lib_dir = prefix/"bin", prefix/"lib"
    for directory in (build, prefix, bin_dir, lib_dir):
        ordinary(directory, True)
    names = {name+".lib" for name in FF_LIBS}
    require({p.name.lower() for p in bin_dir.iterdir() if p.suffix.lower()==".lib"} == names,
            "unexpected installed MSVC import library inventory")
    require(not any(p.suffix.lower()==".lib" for p in lib_dir.iterdir()),
            "refuse preexisting import library in fresh prefix/lib")
    require({p.name.lower() for p in bin_dir.iterdir() if p.suffix.lower()==".dll"} == DLLS,
            "unexpected donor DLL inventory")
    dumpbin = Path(env["AAOS_VS_BIN"])/"dumpbin.exe"
    ordinary(dumpbin)
    planned = []
    for name in FF_LIBS:
        expected = [dll for dll in DLLS if dll.startswith(name+"-")]
        require(len(expected)==1, "unbound FFmpeg DLL version")
        dll_name = expected[0]
        src, built, dst, dll = bin_dir/(name+".lib"), build/("lib"+name)/(name+".lib"), lib_dir/(name+".lib"), bin_dir/dll_name
        ordinary(built.parent, True)
        for path in (src, built, dll):
            ordinary(path)
        require(not os.path.lexists(dst), "refuse existing import library destination")
        digest = sha(src)
        require(src.stat().st_size == built.stat().st_size and digest == sha(built),
                "installed import library does not match build: " + name)
        count = verify_msvc_import_header(src, dll_name)
        verify_x64_dll_header(dll)
        # Existing verified native Microsoft tool: inspect actual object file and donor PE.
        headers = run([dumpbin, "/HEADERS", src], env=env, capture=True)
        dll_headers = run([dumpbin, "/HEADERS", dll], env=env, capture=True)
        require(dll_name in headers.lower() and "8664" in headers and "8664" in dll_headers,
                "native dumpbin could not corroborate import/DLL identity")
        planned.append((src, dst, {
            "name": name+".lib", "expected_dll": dll_name,
            "build_import_sha256": digest, "installed_import_sha256": digest,
            "import_bytes": src.stat().st_size, "short_import_members": count,
            "dll_sha256": sha(dll), "dll_bytes": dll.stat().st_size,
            "dumpbin_import_headers_sha256": hashlib.sha256(headers.encode("utf-8")).hexdigest(),
            "dumpbin_dll_headers_sha256": hashlib.sha256(dll_headers.encode("utf-8")).hexdigest(),
        }))
    # Validate all seven before touching the fresh PyAV link-search directory.
    for src, dst, row in planned:
        with src.open("rb") as inp, dst.open("xb") as out:
            shutil.copyfileobj(inp, out)
        ordinary(dst)
        require(dst.stat().st_size == row["import_bytes"] and sha(dst) == row["installed_import_sha256"]
                and sha(src) == row["installed_import_sha256"], "staged import library byte mismatch")
        row["staged_import_sha256"] = sha(dst)
    require({p.name.lower() for p in lib_dir.iterdir() if p.suffix.lower()==".lib"} == names,
            "unexpected staged import library inventory")
    return [row for _, _, row in planned]


def ffmpeg_build(root, source, prefix, env, bash):
    build = root/"ffmpeg-build"
    env.update(AAOS_FF_SRC=str(source), AAOS_FF_BUILD=str(build), AAOS_FF_PREFIX=str(prefix))
    script = r'''
set -euo pipefail
vs=$(/usr/bin/cygpath -u "$AAOS_VS_BIN")
tools=$(/usr/bin/cygpath -u "$AAOS_VERIFIED_TOOL_BIN")
export PATH="$vs:$tools:/usr/bin:$PATH"
test "$(command -v cl.exe)" = "$vs/cl.exe"
test "$(command -v link.exe)" = "$vs/link.exe"
test "$(command -v make.exe)" = "$tools/make.exe"
test "$(command -v nasm.exe)" = "$tools/nasm.exe"
ff=$(/usr/bin/cygpath -u "$AAOS_FF_SRC")
build=$(/usr/bin/cygpath -u "$AAOS_FF_BUILD")
prefix=$(/usr/bin/cygpath -u "$AAOS_FF_PREFIX")
test ! -e "$build" && test ! -e "$prefix"
mkdir "$build"
cd "$build"
"$ff/configure" --toolchain=msvc --arch=x86_64 --target-os=win64 --prefix="$prefix" \
  --disable-autodetect --disable-gpl --disable-nonfree --disable-version3 \
  --disable-libx264 --disable-libx265 --disable-static --enable-shared \
  --disable-network --disable-doc --disable-ffplay
make -j4
make install
"$prefix/bin/ffmpeg.exe" -version
"$prefix/bin/ffmpeg.exe" -buildconf
"$prefix/bin/ffmpeg.exe" -L
'''
    run([bash,"--noprofile","--norc","-c",script], cwd=root, env=env)
    cfgs=[build/"config.h",build/"config_components.h"]
    combined="\n".join(x.read_text(encoding="utf-8",errors="replace") for x in cfgs)
    for flag in ("GPL","NONFREE","VERSION3","LIBX264","LIBX265","LIBFDK_AAC","NETWORK"):
        require(re.search(r"^#define CONFIG_"+flag+r" 0\s*$",combined,re.M), "invalid configure macro: "+flag)
    print("CONFIG_SHA", {x.name:sha(x) for x in cfgs})
    require({x.name.lower() for x in (prefix/"bin").glob("*.dll")} == DLLS, "unexpected donor DLL inventory")
    imports=stage_msvc_import_libraries(build,prefix,env)
    print("MSVC_IMPORT_LIBRARY_STAGE", json.dumps(imports,ensure_ascii=True),flush=True)
    print("DONOR_DLL_SHA", {x.name:sha(x) for x in (prefix/"bin").glob("*.dll")})

def pe_inventory(wheel: Path, python: Path, root: Path, env: dict):
    # This read-only worker executes only already hash-installed pefile.
    snippet=r'''
import json, os, sys, zipfile, pathlib, pefile
p=pathlib.Path(sys.argv[1]); sysdir=pathlib.Path(os.environ["SystemRoot"])/"System32"
dlls={n.lower() for n in sys.argv[2:]}
rows=[]; unknown=[]
with zipfile.ZipFile(p) as z:
 for name in z.namelist():
  if not name.lower().endswith((".dll",".pyd")): continue
  pe=pefile.PE(data=z.read(name),fast_load=True)
  pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_IMPORT"],pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_DELAY_IMPORT"]])
  deps={x.dll.decode("ascii").lower() for group in ("DIRECTORY_ENTRY_IMPORT","DIRECTORY_ENTRY_DELAY_IMPORT") for x in getattr(pe,group,[])}
  for dep in deps:
   if (dep in dlls or dep in ("python3.dll",) or dep.startswith(("api-ms-win-","ext-ms-win-")) or (sysdir/dep).is_file()): continue
   unknown.append([name,dep])
  rows.append({"file":name,"regular":[x.dll.decode("ascii") for x in getattr(pe,"DIRECTORY_ENTRY_IMPORT",[])],"delayed":[x.dll.decode("ascii") for x in getattr(pe,"DIRECTORY_ENTRY_DELAY_IMPORT",[])]})
print(json.dumps({"pe_count":len(rows),"unknown":unknown,"imports":rows},ensure_ascii=True))
if unknown or not rows: raise SystemExit(1)
'''
    out=root/"pe-inventory.json"
    run([python,"-I","-B","-c",snippet,wheel,*sorted(DLLS)],env=env,to=out)
    result=json.loads(out.read_text(encoding="utf-8"))
    print("PHYSICAL_PE_IMPORTS", json.dumps(result,ensure_ascii=True), flush=True)
    return result

def main():
    require(sys.platform=="win32" and sys.version_info[:3]==(3,12,10) and
            platform.machine().lower() in {"amd64","x86_64"}, "Requires official CPython 3.12.10 x64")
    root=Path(sys.argv[1]).resolve()
    require(len(sys.argv)==2 and not root.exists() and " " not in str(root), "Expected fresh no-space runner root")
    root.mkdir()
    require(shutil.disk_usage(root).free >= 8*1024**3, "Need at least 8 GiB free temporary disk")
    require(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("RUNNER_OS")=="Windows",
            "Only the authorized disposable Windows GitHub-hosted job")
    require(os.environ.get("GITHUB_RUN_ATTEMPT")=="1", "One attempt only")
    require(os.environ.get("GITHUB_REPOSITORY")=="DTALEX66/ArcheAxis-Knowledge-OS", "Wrong repository")
    print("RUNNER", os.environ.get("ImageOS"), os.environ.get("ImageVersion"), platform.platform(), sys.version,
          "free bytes",shutil.disk_usage(root).free)
    os.environ["GIT_TERMINAL_PROMPT"]="0"
    os.environ["PIP_NO_CACHE_DIR"]="1"
    os.environ["PYTHONNOUSERSITE"]="1"
    ff_src=root/"ff-src"; av_src=root/"av-src"; ff_prefix=root/"ff-prefix"
    exact_repo(ff_src,"https://github.com/FFmpeg/FFmpeg.git",FF_COMMIT)
    exact_repo(av_src,"https://github.com/PyAV-Org/PyAV.git",AV_COMMIT)
    require(git_blob(ff_src/"configure")=="17596942749abe569c7d42f8abc1b48ce88cb148","wrong configure")
    require(git_blob(ff_src/"ffbuild/library.mak")=="91daa9c25f68cd8790c96d3f72ad3e4f610ce42d","wrong library install recipe")
    require(git_blob(av_src/"setup.py")=="2cd23d5a81f52cc17cc4666ae05dd81c17e72c23","wrong setup.py")
    for n,h in NOTICES.items(): require(sha(ff_src/n)==h,"notice hash mismatch "+n)
    env=developer_env()
    bash=msys_setup(root,env)
    build_venv=root/"build-venv"; test_venv=root/"test-venv"; wheelhouse=root/"wheelhouse"
    wheelhouse.mkdir()
    req=RECIPE/"requirements-build-win-cp312.txt"
    run([sys.executable,"-I","-m","venv",build_venv])
    bp=build_venv/"Scripts/python.exe"
    run([bp,"-I","-m","pip","download","--no-deps","--only-binary=:all:","--require-hashes",
         "--index-url","https://pypi.org/simple","--dest",wheelhouse,"-r",req])
    run([bp,"-I","-m","pip","install","--no-index","--no-deps","--require-hashes","--find-links",wheelhouse,"-r",req])
    run([bp,"-I","-m","pip","check"])
    print("BUILD_WHEELS", {p.name:sha(p) for p in wheelhouse.glob("*.whl")})
    ffmpeg_build(root,ff_src,ff_prefix,env,bash)
    run(["git","-C",av_src,"apply","--check",RECIPE/"private-version.patch"])
    run(["git","-C",av_src,"apply",RECIPE/"private-version.patch"])
    require(run(["git","-C",av_src,"diff","--name-only"],capture=True)=="av/about.py","patch is not version-only")
    run(["git","-C",av_src,"diff","--check"])
    env["DISTUTILS_USE_SDK"]="1"
    env["MSSdk"]="1"
    run([bp,"-I","setup.py","bdist_wheel","--ffmpeg-dir="+str(ff_prefix)],cwd=av_src,env=env)
    raw=av_src/"dist"/WHEEL
    require(raw.is_file(),"expected true stable ABI wheel missing")
    # Repair with no system media tools on PATH. Explicit donor only.
    win=Path(os.environ["SystemRoot"])
    isolated=dict(os.environ, PATH=os.pathsep.join([str(build_venv/"Scripts"),str(Path(sys.executable).parent),str(win/"System32"),str(win)]))
    repaired=root/"repaired"; unpacked=root/"unpacked"; final=root/"final"
    repaired.mkdir();unpacked.mkdir();final.mkdir()
    run([bp,"-I","-m","delvewheel","show","--add-path",ff_prefix/"bin",raw],env=isolated)
    run([bp,"-I","-m","delvewheel","repair","--no-mangle-all","--add-path",ff_prefix/"bin","-w",repaired,raw],env=isolated)
    repair=repaired/WHEEL
    require(repair.is_file(),"delvewheel output exact name missing")
    run([bp,"-I","-m","wheel","unpack","--dest",unpacked,repair],env=isolated)
    folder=unpacked/"av-18.0.0+aaoslgpl1"
    require(folder.is_dir(),"unpacked exact private wheel path missing")
    notices=folder/"av-18.0.0+aaoslgpl1.dist-info/licenses/ffmpeg"
    notices.mkdir(parents=True,exist_ok=False)
    for n in NOTICES: shutil.copyfile(ff_src/n,notices/n)
    run([bp,"-I","-m","wheel","pack","--dest-dir",final,folder],env=isolated)
    candidate=final/WHEEL
    require(candidate.is_file(),"final wheel missing")
    check=RECIPE/"verify_pyav_lgpl_backup.py"
    static=root/"mechanics.json"
    run([bp,"-I","-B",check,"--wheel",candidate,"--donor-dir",ff_prefix/"bin"],env=isolated,to=static)
    audit=json.loads(static.read_text("utf-8"))
    require(audit["mechanics"]=="PASS_SELECTED" and audit["wheel"]["wheel_sha256"]==sha(candidate),"static checker mismatch")
    print("MECHANICS",json.dumps({"wheel_sha256":sha(candidate),"wheel_bytes":candidate.stat().st_size,
          "dlls":audit["wheel"]["dlls"],"native_extension_count":audit["wheel"]["native_extension_count"],
          "all_record_members":len(audit["wheel"]["members"]),"notices":NOTICES}))
    pe=pe_inventory(candidate,bp,root,isolated)
    run([sys.executable,"-I","-m","venv",test_venv])
    tp=test_venv/"Scripts/python.exe"
    isolated["PATH"]=os.pathsep.join([str(test_venv/"Scripts"),str(Path(sys.executable).parent),str(win/"System32"),str(win)])
    pinned=root/"candidate.txt"
    pinned.write_text("av==18.0.0+aaoslgpl1 --hash=sha256:"+sha(candidate)+"\n",encoding="ascii")
    run([tp,"-I","-m","pip","install","--no-index","--no-deps","--require-hashes","--find-links",final,"-r",pinned],env=isolated)
    run([tp,"-I","-m","pip","check"],env=isolated)
    installed=root/"installed.json"
    run([tp,"-I","-B",check,"--wheel",candidate,"--donor-dir",ff_prefix/"bin",
         "--probe-installed",test_venv/"Lib/site-packages"],env=isolated,to=installed)
    actual=json.loads(installed.read_text("utf-8"))
    require(actual["mechanics"]=="PASS_SELECTED" and actual["installed"] is not None,"installed mechanical proof failed")
    print("INSTALLED",json.dumps(actual["installed"],ensure_ascii=True))
    # The exact AAOS media decoder uses AudioFrame.to_ndarray(); NumPy is a
    # test-only runtime dependency, not a PyAV wheel member or distribution approval.
    # Exact AAOS golden commit uv.lock (blob 36245fce...) CPython3.12 Windows
    # and official PyPI attestation agree on this filename, size and hash.
    numpy_name="numpy-2.5.1-cp312-cp312-win_amd64.whl"
    numpy_pin="f7d60026c0bdb1380e83bfa7a0419c4577ee4b9a08880afcb6dadeb74c649fa2"
    numpy_url="https://files.pythonhosted.org/packages/65/66/53f31807a48a750f9d748da273bc3fcedd12b27ff1f3e373bfec55ef2dc0/"+numpy_name
    runtime=root/"runtime-smoke-deps";runtime.mkdir()
    download(numpy_url,runtime/numpy_name,numpy_pin,13_000_000)
    require((runtime/numpy_name).stat().st_size==12_430_966,"exact NumPy bytes mismatch")
    numpy_req=root/"numpy-smoke.txt"
    numpy_req.write_text("numpy==2.5.1 --hash=sha256:"+numpy_pin+"\n",encoding="ascii")
    run([tp,"-I","-m","pip","install","--no-index","--no-deps","--require-hashes","--find-links",runtime,"-r",numpy_req],env=isolated)
    run([tp,"-I","-m","pip","check"],env=isolated)
    run([tp,"-I","-B","-c","import numpy; assert numpy.__version__ == '2.5.1'; print('SMOKE_ONLY_NUMPY',numpy.__version__)"],env=isolated)
    # Public project-authored synthetic corpus only; never personal files or models.
    fixtures=root/"synthetic";fixtures.mkdir()
    for name,pin in (("golden-audio-anchor.wav","9f0297fb94b378d742772caede9bf5302813775c80ebb1bcead0fee4ec30e9bd"),
                     ("golden-video-anchor.mp4","7ec5d082608cb4fc190b67ca245b8d1d9d1c8d036b9291bd16b89b55abcf2ddb")):
        download(GOLDEN_REPO+"/tests/fixtures/golden/"+name,fixtures/name,pin,10_000_000)
    decoder=fixtures/"media_decode.py"
    download(GOLDEN_REPO+"/services/python-workers/media/media_decode.py",decoder,None,100_000)
    require(git_blob(decoder)=="ce3861861c4be9bcdfe2895af10ef64101837821","wrong actual AAOS media source")
    smoke=root/"smoke.json"
    run([tp,"-I","-B",RECIPE/"media_smoke.py",fixtures],env=isolated,to=smoke)
    verified=json.loads(smoke.read_text("utf-8"))
    require(verified["status"]=="PASS_SELECTED_CODEC_SMOKE","media smoke failed")
    print("MEDIA_SMOKE",json.dumps(verified,ensure_ascii=True))
    summary={"status":"WINDOWS_LGPL_SOURCE_AND_SELECTED_CODEC_PASS","formal_release":"HOLD",
             "wheel_bytes":candidate.stat().st_size,"wheel_sha256":sha(candidate),
             "no_distribution":True,"pe_count":pe["pe_count"],"smoke":verified,
             "not_run":["full format matrix (MP3/M4A/FLAC/OGG/OPUS/MOV/WebM)","AAOS Pillow JPEG worker","real ASR","license/patent/CRT redistribution","Windows installer","formal lock integration"]}
    print("FINAL_RECEIPT",json.dumps(summary,ensure_ascii=True),flush=True)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"],"a",encoding="utf-8") as f:
            f.write("### Native LGPL-only PyAV selected qualification — no distribution\n\n```json\n"+json.dumps(summary,indent=2)+"\n```\n")
    # Deliberately no upload-artifact and no release. The runner destroys binaries.
if __name__=="__main__":
    main()
