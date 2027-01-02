"""AAOS private PyAV backup candidate mechanics, NOT redistribution approval.
No build, download, install or mutation. Inspect a supplied wheel and original
FFmpeg donor binaries. Optional --probe-installed must run only from the
authorized isolated Windows test interpreter after the static audit.
"""
import argparse
import base64
import csv
import ctypes
from email.parser import BytesParser
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import platform
import shlex
import struct
import sys
import zipfile

VERSION = "18.0.0+aaoslgpl1"
TAG = "cp311-abi3-win_amd64"
DIST = f"av-{VERSION}.dist-info"
WHEEL_NAME = f"av-{VERSION}-{TAG}.whl"
VERSIONS = {
    "libavutil": (60, 26, 102), "libavcodec": (62, 28, 102),
    "libavformat": (62, 12, 102), "libavdevice": (62, 3, 102),
    "libavfilter": (11, 14, 102), "libswscale": (9, 5, 102),
    "libswresample": (6, 3, 102),
}
DLLS = {name[3:] + "-" + str(ver[0]) + ".dll" for name, ver in VERSIONS.items()}
REQUIRED_FLAGS = {
    "--disable-autodetect", "--disable-gpl", "--disable-nonfree",
    "--disable-version3", "--disable-libx264", "--disable-libx265",
    "--disable-static", "--enable-shared", "--disable-network", "--toolchain=msvc",
}
FORBIDDEN_FLAGS = {
    "--enable-gpl", "--enable-nonfree", "--enable-version3",
    "--enable-libx264", "--enable-libx265", "--enable-libfdk-aac",
}
LICENCE = "LGPL version 2.1 or later"
NOTICE_PINS = {
    "COPYING.LGPLv2.1": "246041b6ecf9bc32d718a62c57877c78b5eb397b6467e74ed7ae2626ab189c30",
    "LICENSE.md": "2e1d16c72fd74e12063776371da757322f8b77589386532f4fd8634bde7de1af",
}
OFFICIAL_WHEEL_SHA = "aaf4d354d2beaa6651e4f92e54409a578bde64f79c0beef9a30b388d06f7c629"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def pe_x64(data):
    if len(data) < 64 or data[:2] != b"MZ":
        return False
    offset = struct.unpack_from("<I", data, 0x3C)[0]
    return offset + 6 <= len(data) and data[offset:offset+6] == b"PE\0\0\x64\x86"


def hash_record(data):
    return "sha256=" + base64.urlsafe_b64encode(hashlib.sha256(data).digest()).decode().rstrip("=")


def verify_config(flags):
    require(REQUIRED_FLAGS <= set(flags), "missing required explicit configure flags")
    for flag in flags:
        option = flag.split("=", 1)[0]
        require(option not in FORBIDDEN_FLAGS and not option.startswith("--enable-lib"),
                "external codec/nonfree/GPL flag: " + option)
    require("--enable-static" not in flags and "--enable-autodetect" not in flags,
            "static or autodetection enabled")


def verify_meta(meta, av_version):
    require(av_version == VERSION, "wrong private av version")
    require(set(meta) == set(VERSIONS), "wrong loaded FFmpeg library set")
    for name, expected in VERSIONS.items():
        row = meta[name]
        require(tuple(row["version"]) == expected, name + " wrong FFmpeg version")
        require(row["license"] == LICENCE, name + " unexpected reported license")
        verify_config(shlex.split(row["configuration"]))


def inspect_wheel(blob, donors, *, notice_pins=NOTICE_PINS):
    """Checks mechanics only. donors maps expected DLL basename to bytes."""
    require(digest(blob) != OFFICIAL_WHEEL_SHA, "old official wheel rejected")
    require(set(donors) == DLLS, "donor must supply exactly seven pinned library basenames")
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        paths = {}
        for item in z.infolist():
            if item.is_dir():
                continue
            name = item.filename
            p = PurePosixPath(name)
            require(not p.is_absolute() and p.as_posix() == name and "\\" not in name
                    and ":" not in name and ".." not in p.parts, "unsafe wheel member")
            require(name.casefold() not in paths, "case-colliding wheel member")
            paths[name.casefold()] = name
        files = {name: z.read(name) for name in paths.values()}
    metadata = BytesParser().parsebytes(files[f"{DIST}/METADATA"])
    wheel = BytesParser().parsebytes(files[f"{DIST}/WHEEL"])
    require(metadata["Name"] == "av" and metadata["Version"] == VERSION,
            "wrong wheel metadata name/version")
    require(wheel.get_all("Tag") == [TAG], "wrong wheel ABI/platform tag")
    require(wheel["Root-Is-Purelib"] == "false", "not a native wheel")
    record_path = f"{DIST}/RECORD"
    rec = {}
    for row in csv.reader(io.StringIO(files[record_path].decode("utf-8"))):
        require(len(row) == 3 and row[0] not in rec, "bad or duplicate wheel RECORD row")
        rec[row[0]] = row[1:]
    require(set(rec) == set(files) and rec[record_path] == ["", ""], "RECORD inventory mismatch")
    for name, data in files.items():
        if name != record_path:
            require(rec[name] == [hash_record(data), str(len(data))], "RECORD mismatch: " + name)
    dlls = {name: data for name, data in files.items() if name.lower().endswith(".dll")}
    require(set(dlls) == {"av.libs/" + name for name in DLLS},
            "unknown, missing, renamed or stale DLL; inspect and review rather than bypass")
    for name, data in dlls.items():
        require(pe_x64(data) and data == donors[PurePosixPath(name).name],
                "DLL differs from explicit x64 build output: " + name)
    require(not any(name.lower().endswith((".exe", ".lib", ".so", ".dylib")) for name in files),
            "unexpected native executable or library member")
    pyds = [data for name, data in files.items() if name.lower().endswith(".pyd")]
    require(all(name.startswith("av/") for name in files if name.lower().endswith(".pyd"))
            and bool(pyds) and all(pe_x64(data) for data in pyds), "missing or non-x64 extensions")
    for name, expected in notice_pins.items():
        require(digest(files[f"{DIST}/licenses/ffmpeg/{name}"]) == expected,
                "FFmpeg upstream notice differs: " + name)
    return {
        "wheel_sha256": digest(blob),
        "version": VERSION,
        "tag": TAG,
        "dlls": {name: digest(data) for name, data in dlls.items()},
        "native_extension_count": len(pyds),
        "members": {name: {"bytes": len(data), "sha256": digest(data)}
                    for name, data in files.items()},
    }


def loaded_module_paths():
    # Query our own isolated test interpreter only; not other processes.
    from ctypes import wintypes as w
    psapi = ctypes.WinDLL("psapi", use_last_error=True)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.GetCurrentProcess.restype = w.HANDLE
    psapi.EnumProcessModulesEx.argtypes = [w.HANDLE, ctypes.POINTER(w.HMODULE), w.DWORD,
                                          ctypes.POINTER(w.DWORD), w.DWORD]
    psapi.EnumProcessModulesEx.restype = w.BOOL
    psapi.GetModuleFileNameExW.argtypes = [w.HANDLE, w.HMODULE, w.LPWSTR, w.DWORD]
    psapi.GetModuleFileNameExW.restype = w.DWORD
    process = kernel.GetCurrentProcess()
    size = 1024
    while True:
        handles = (w.HMODULE * size)()
        needed = w.DWORD()
        ok = psapi.EnumProcessModulesEx(process, handles, ctypes.sizeof(handles),
                                        ctypes.byref(needed), 3)
        require(bool(ok), "cannot inspect loaded modules")
        if needed.value <= ctypes.sizeof(handles):
            break
        size = needed.value // ctypes.sizeof(w.HMODULE) + 8
    result = []
    for handle in handles[:needed.value // ctypes.sizeof(w.HMODULE)]:
        path = ctypes.create_unicode_buffer(32768)
        chars = psapi.GetModuleFileNameExW(process, handle, path, len(path))
        require(0 < chars < len(path), "cannot resolve loaded module")
        result.append(Path(path.value))
    return result


def probe_installed(site, audit):
    require(sys.platform == "win32" and platform.machine().lower() in {"amd64", "x86_64"}
            and sys.version_info[:2] == (3, 12), "requires actual Windows x64 CPython 3.12")
    import av
    from av._core import library_meta
    verify_meta(library_meta, av.__version__)
    root = site.resolve(strict=True)
    require(Path(av.__file__).resolve().is_relative_to(root / "av"), "av loaded from outside selected site")
    module_paths = loaded_module_paths()
    selected = [p for p in module_paths if p.name.lower() in DLLS]
    require(len(selected) == len(DLLS) and {p.name.lower() for p in selected} == DLLS,
            "missing or duplicate loaded FFmpeg modules")
    for path in selected:
        expected_path = (root / "av.libs" / path.name).resolve(strict=True)
        require(path.resolve(strict=True) == expected_path, "external FFmpeg library: " + str(path))
        require(digest(path.read_bytes()) == audit["dlls"]["av.libs/" + path.name.lower()],
                "loaded DLL differs from candidate")
    return {"av_path": str(av.__file__), "ffmpeg_version_info": av.ffmpeg_version_info,
            "library_meta": library_meta, "loaded": [str(p) for p in selected]}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wheel", type=Path, required=True)
    parser.add_argument("--donor-dir", type=Path, required=True)
    parser.add_argument("--probe-installed", type=Path, metavar="ISOLATED_SITE_PACKAGES")
    args = parser.parse_args(argv)
    try:
        require(args.wheel.name == WHEEL_NAME, "wrong candidate wheel filename")
        donor = {p.name: p.read_bytes() for p in args.donor_dir.glob("*.dll")}
        audit = inspect_wheel(args.wheel.read_bytes(), donor)
        installed = probe_installed(args.probe_installed, audit) if args.probe_installed else None
        print(json.dumps({"mechanics": "PASS_SELECTED", "wheel": audit, "installed": installed,
            "formal_release": "HOLD_REVIEW_AND_MEDIA_ACCEPTANCE"}, indent=2))
        return 0  # means only these mechanical checks passed, NEVER a formal release result.
    except (OSError, ValueError, KeyError, TypeError, zipfile.BadZipFile) as error:
        print(json.dumps({"mechanics": "FAIL", "error": str(error), "formal_release": "HOLD"}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
