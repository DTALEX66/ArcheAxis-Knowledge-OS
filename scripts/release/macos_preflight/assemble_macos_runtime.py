"""Assemble a Mac runtime from independently approved, already signed inputs.

No download, install, source build, signing, Host build, app packaging, launch or
release. A real Darwin verification is mandatory before a v2 manifest is
emitted. Supply an exact source Git repository; an approved pre-stage plan
created by independent release authority; a complete, already prepared signed
framework with the production lock installed; and the exact locked wheel
archives. The output must not exist. See --help for the separate minimum macOS
deployment target and approved uv executable identity.

The result is a runtime-only staging directory compatible with
tauri.macos.conf.json and a manifest SHA pin for a subsequent genuine Host
build. It is NOT a signed final application, release or installer receipt.
"""
from __future__ import annotations

import argparse
import base64
import csv
from email.parser import BytesParser
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
from urllib.parse import urlsplit
import zipfile

if __package__:
    from . import verify_macos_prestage as pre
else:
    import verify_macos_prestage as pre

SCHEMA = "archeaxis.macos-backend-runtime/v2"
RECEIPT = "archeaxis.macos-runtime-assembly/v1"
MANIFEST = "backend-runtime-manifest.json"
SITE = pre.FW + "/Versions/3.12/lib/python3.12/site-packages"
PYTHON_VERSION = "3.12.10"
MACHO = {bytes.fromhex(x) for x in (
    "feedface", "feedfacf", "cefaedfe", "cffaedfe",
    "cafebabe", "bebafeca", "cafebabf", "bfbafeca")}
# The same explicit repository-owned donor mapping as the existing staged
# worker payload/Windows source contract; no models, tools or extra plugins.
PDF = ("app/__init__.py", "app/ingestion/__init__.py",
       "app/ingestion/pdf_geometry_contract.py",
       "app/ingestion/pdfium_plumber_adapter.py", "app/ingestion/pdf_ocr_projection.py")
COURSE = ("app/contracts/courseware_v1.py", "app/contracts/general_learning_v1.py",
          "shared/approved_paths.py", "shared/obsidian_projection.py",
          "app/adapters/courseware_lesson.py")
ANKI = ("shared/compat/__init__.py", "shared/compat/anki_package.py",
        "shared/compat/import_session.py")
DONORS = {**{s: "workers/document/pdf_support/" + s for s in PDF},
          **{s: "workers/course/donors/" + s for s in COURSE},
          **{s: s for s in ANKI},
          "shared/learning_scheduler.py": "shared/learning_scheduler.py",
          "shared/safe_http.py": "shared/safe_http.py",
          "shared-contracts/adapters/llm/litellm_adapter.py": "shared/llm_adapter.py"}

class Refusal(ValueError):
    pass

def require(ok, code):
    if not ok:
        raise Refusal(code)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def canonical_directory(path):
    return pre.canonical_root(Path(path))

def regular_file(root, relative):
    pre.safe_relative(relative)
    path = root
    for part in relative.split("/"):
        path /= part
        require(not path.is_symlink(), "MEMBER_LINK_REFUSED")
    require(path.is_file() and path.resolve(strict=True) == path, "MEMBER_MISSING")
    return path

def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args],
        env={**os.environ, "GIT_NO_LAZY_FETCH":"1", "GIT_OPTIONAL_LOCKS":"0"},
        stderr=subprocess.DEVNULL, timeout=60)

def source_bytes(repo, commit, path):
    return git(repo, "show", commit + ":" + path)

def verify_worker_closure(root, repo, plan):
    commit = plan["source_commit"]
    require(git(repo, "rev-parse", commit + "^{tree}").decode().strip()
            == plan["source_tree"], "SOURCE_TREE_MISMATCH")
    expected = dict(DONORS)
    rows = git(repo, "ls-tree", "-r", "-z", commit, "--", "services/python-workers/")
    for row in rows.split(b"\0"):
        if not row:
            continue
        meta, name = row.split(b"\t", 1)
        mode, kind, _ = meta.decode().split()
        path = name.decode("utf-8")
        require(mode in ("100644", "100755") and kind == "blob"
                and path.startswith("services/python-workers/"), "SOURCE_MEMBER_TYPE")
        dest = "workers/" + path.removeprefix("services/python-workers/")
        require(path not in expected and dest not in expected.values(), "SOURCE_ROUTE_COLLISION")
        expected[path] = dest
    require(len(expected) > len(DONORS), "WORKER_SOURCE_EMPTY")
    require(len(set(expected.values())) == len(expected), "SOURCE_ROUTE_COLLISION")
    for source, relative in sorted(expected.items()):
        path = regular_file(root, relative)
        require(path.stat().st_size <= 512*1024*1024
                and path.read_bytes() == source_bytes(repo, commit, source),
                "WORKER_SOURCE_IDENTITY")
    return len(expected)

def packaging_modules():
    try:
        from packaging.tags import mac_platforms, cpython_tags, compatible_tags
        from packaging.utils import canonicalize_name, parse_wheel_filename
    except ImportError as exc:
        raise Refusal("BUILD_PACKAGING_LIBRARY_REQUIRED") from exc
    return mac_platforms, cpython_tags, compatible_tags, canonicalize_name, parse_wheel_filename

def minimum_version(value):
    require(isinstance(value, str) and re.fullmatch(r"\d{1,2}\.\d{1,2}", value),
            "MACOS_MINIMUM_VERSION_REQUIRED")
    major, minor = map(int, value.split("."))
    require((major, minor) >= (10, 13), "MACOS_MINIMUM_UNSUPPORTED")
    return major, minor

def target_tags(target, minimum):
    require(target in pre.TRIPLES, "UNSUPPORTED_ARCH")
    mac_platforms, cpython_tags, compatible_tags, _, _ = packaging_modules()
    version=minimum_version(minimum)
    require(pre.TRIPLES[target]!="arm64" or version>=(11,0), "MACOS_MINIMUM_UNSUPPORTED")
    platforms = list(mac_platforms(version=version, arch=pre.TRIPLES[target]))
    require(platforms, "MACOS_TARGET_TAGS_MISSING")
    return set(cpython_tags(python_version=(3,12), abis=["cp312"], platforms=platforms)) | set(
        compatible_tags(python_version=(3,12), interpreter="cp312", platforms=platforms))

def target_marker_environment(target):
    require(target in pre.TRIPLES, "UNSUPPORTED_ARCH")
    return {"implementation_name": "cpython", "implementation_version": PYTHON_VERSION,
            "os_name": "posix", "platform_machine": pre.TRIPLES[target],
            "platform_python_implementation": "CPython", "platform_release": "",
            "platform_system": "Darwin", "platform_version": "",
            "python_full_version": PYTHON_VERSION, "python_version": "3.12",
            "sys_platform": "darwin", "extra": ""}

def locked_package_selection(graph, project_name, target):
    """Walk only the base production root, not uv's whole JSON resolution."""
    from packaging.markers import Marker
    _, _, _, normalize, _ = packaging_modules()
    require(isinstance(graph, dict) and isinstance(graph.get("resolution"), dict)
            and isinstance(graph.get("roots"), list), "UV_FROZEN_GRAPH_INVALID")
    nodes = graph["resolution"]
    roots = []
    for entry in graph["roots"]:
        require(isinstance(entry, dict) and isinstance(entry.get("id"), str)
                and entry["id"] in nodes and isinstance(nodes[entry["id"]], dict),
                "UV_FROZEN_GRAPH_INVALID")
        node = nodes[entry["id"]]
        if node.get("kind") == "package" and isinstance(node.get("name"), str):
            if normalize(node["name"]) == normalize(project_name):
                roots.append(entry["id"])
    require(len(roots) == 1, "UV_FROZEN_PRODUCTION_ROOT_INVALID")
    base = roots[0]
    environment = target_marker_environment(target)
    selected, seen, pending = {}, set(), [base]
    while pending:
        node_id = pending.pop()
        if node_id in seen:
            continue
        seen.add(node_id)
        node = nodes.get(node_id)
        require(isinstance(node, dict), "UV_FROZEN_GRAPH_DEPENDENCY_MISSING")
        kind = node.get("kind")
        extra = ""
        if kind == "package":
            require(isinstance(node.get("name"), str) and isinstance(node.get("version"), str),
                    "UV_FROZEN_GRAPH_INVALID")
            name, version = normalize(node["name"]), node["version"]
            if name == normalize(project_name):
                require(node_id == base, "UV_FROZEN_PRODUCTION_ROOT_INVALID")
            else:
                require(name not in selected or selected[name] == version,
                        "UV_FROZEN_GRAPH_AMBIGUOUS")
                selected[name] = version
        else:
            # An explicitly referenced dependency extra (e.g. uvicorn[standard])
            # is a graph node. Root extras and optional_dependencies are not roots
            # or edges of the base production package.
            require(isinstance(kind, dict) and set(kind) == {"extra"}
                    and isinstance(kind["extra"], str) and bool(kind["extra"]),
                    "UV_FROZEN_GRAPH_NODE_KIND")
            extra = kind["extra"]
        dependencies = node.get("dependencies")
        require(isinstance(dependencies, list), "UV_FROZEN_GRAPH_INVALID")
        for dep in dependencies:
            require(isinstance(dep, dict) and isinstance(dep.get("id"), str),
                    "UV_FROZEN_GRAPH_INVALID")
            marker = dep.get("marker")
            if marker is not None:
                require(isinstance(marker, str) and bool(marker), "UV_FROZEN_GRAPH_MARKER_INVALID")
                # The chosen architecture and Python are exact, but Darwin kernel
                # release/version are not an input. Never use Linux host values
                # or silently guess a different Mac deployment version.
                require(not re.search(r"\b(platform_release|platform_version)\b", marker),
                        "UV_FROZEN_GRAPH_MARKER_UNSUPPORTED")
                try:
                    applies = Marker(marker).evaluate({**environment, "extra": extra})
                except (ValueError, TypeError, KeyError):
                    raise Refusal("UV_FROZEN_GRAPH_MARKER_INVALID") from None
                if not applies:
                    continue
            require(dep["id"] in nodes, "UV_FROZEN_GRAPH_DEPENDENCY_MISSING")
            pending.append(dep["id"])
    require(selected, "UV_FROZEN_GRAPH_EMPTY")
    return selected

def uv_resolution(repo, commit, target, uv, uv_digest, temp_parent):
    uv = Path(uv)
    require(uv.is_absolute() and uv.is_file() and uv.resolve(strict=True) == uv
            and not uv.is_symlink() and pre.HEX.fullmatch(uv_digest or "")
            and pre.digest(uv) == uv_digest, "APPROVED_UV_EXECUTABLE_REQUIRED")
    project = source_bytes(repo, commit, "pyproject.toml")
    lock = source_bytes(repo, commit, "uv.lock")
    project_doc = tomllib.loads(project.decode("utf-8"))
    doc = tomllib.loads(lock.decode("utf-8"))
    with tempfile.TemporaryDirectory(prefix="mac-lock-", dir=temp_parent) as tmp:
        scratch = Path(tmp)
        (scratch/"pyproject.toml").write_bytes(project)
        (scratch/"uv.lock").write_bytes(lock)
        # Existing uv tree source filter used by the Windows packaging script.
        command = [str(uv), "--no-config", "tree", "--frozen", "--offline",
                   "--no-python-downloads", "--no-default-groups", "--python-platform",
                   target, "--python-version", PYTHON_VERSION, "--format", "json"]
        # Do not allow caller UV_* settings, tokens or index overrides.
        env = {k:v for k,v in os.environ.items() if not k.startswith("UV_")
               and k not in {"GITHUB_TOKEN","GH_TOKEN","PIP_INDEX_URL","PIP_EXTRA_INDEX_URL"}}
        env.update(UV_OFFLINE="1", UV_NO_PYTHON_DOWNLOADS="1",
                   UV_CACHE_DIR=str(scratch/"uv-cache"))
        raw = subprocess.check_output(command, cwd=scratch, env=env,
                                      stderr=subprocess.DEVNULL, timeout=90)
        require((scratch/"uv.lock").read_bytes()==lock
                and (scratch/"pyproject.toml").read_bytes()==project, "LOCK_SOURCE_MUTATED")
    require(pre.digest(uv)==uv_digest, "APPROVED_UV_EXECUTABLE_CHANGED")
    return locked_package_selection(json.loads(raw), project_doc["project"]["name"], target), doc, sha(lock)

def wheel_identity(path, lock, required, tags):
    _, _, _, normalize, parse = packaging_modules()
    require(path.is_file() and not path.is_symlink() and path.name.endswith(".whl"),
            "WHEEL_INPUT_TYPE")
    name, version, _, wheel_tags = parse(path.name)
    name = normalize(name)
    from packaging.version import Version
    require(name in required and Version(required[name])==version, "WHEEL_NOT_IN_REQUIRED_GRAPH")
    version = required[name]
    require(bool(tags.intersection(wheel_tags)), "WHEEL_TARGET_ABI_MISMATCH")
    matches = []
    for package in lock.get("package", []):
        if normalize(package["name"]) != name or package["version"] != version:
            continue
        if package.get("source",{}).get("registry") not in (
                "https://pypi.org/simple", "https://pypi.org/simple/"):
            continue
        for wheel in package.get("wheels", []):
            if PurePosixPath(urlsplit(wheel["url"]).path).name == path.name:
                matches.append(wheel)
    unique={(x.get("url"),x.get("hash"),x.get("size")) for x in matches}
    require(len(unique)==1, "WHEEL_NOT_IN_EXACT_LOCK")
    row = matches[0]
    require(row.get("size")==path.stat().st_size
            and row.get("hash")=="sha256:"+pre.digest(path), "WHEEL_LOCK_HASH_MISMATCH")
    with zipfile.ZipFile(path) as archive:
        infos = archive.infolist()
        require(len(infos)==len({x.filename for x in infos}), "WHEEL_DUPLICATE_ENTRY")
        dirs = {str(PurePosixPath(x.filename).parent) for x in infos
                if x.filename.endswith(".dist-info/METADATA")}
        require(len(dirs)==1, "WHEEL_METADATA_IDENTITY")
        folder = dirs.pop()
        def read_member(name_):
            entry = archive.getinfo(folder+"/"+name_)
            require(0 < entry.file_size <= 2*1024*1024, "WHEEL_METADATA_SIZE")
            return archive.read(entry)
        meta, wheel_meta = read_member("METADATA"), read_member("WHEEL")
    parsed=BytesParser().parsebytes(meta)
    require(normalize(parsed.get("Name", ""))==name and Version(parsed.get("Version", ""))==Version(version),
            "WHEEL_METADATA_IDENTITY")
    from packaging.tags import parse_tag
    declared=set().union(*(parse_tag(t) for t in BytesParser().parsebytes(wheel_meta).get_all("Tag", [])))
    require(declared==set(wheel_tags), "WHEEL_METADATA_TAG_MISMATCH")
    return name, (version, folder, meta, wheel_meta)

def locked_wheels(wheelhouse, lock, required, target, minimum):
    wheelhouse = canonical_directory(wheelhouse)
    tags = target_tags(target, minimum)
    identities = {}
    for path in sorted(wheelhouse.iterdir()):
        name, identity = wheel_identity(path, lock, required, tags)
        require(name not in identities, "DUPLICATE_WHEEL_FOR_DISTRIBUTION")
        identities[name] = identity
    require(set(identities)==set(required), "LOCKED_WHEEL_CLOSURE_MISSING")
    return identities

def verify_record(info, site, framework):
    """The independently approved stage pins bytes; RECORD also checks installed paths."""
    record=info/"RECORD"
    require(record.stat().st_size<=16*1024*1024, "INSTALLED_RECORD_SIZE")
    rows = csv.reader(io.StringIO(record.read_text(encoding="utf-8")))
    seen = set()
    for row in rows:
        require(len(row)==3 and row[0] not in seen, "INSTALLED_RECORD_INVALID")
        seen.add(row[0])
        require(row[0] and "\\" not in row[0] and "\0" not in row[0]
                and not PurePosixPath(row[0]).is_absolute(), "INSTALLED_RECORD_PATH")
        p = site / row[0]
        resolved = p.resolve(strict=True)
        require(resolved.is_relative_to(framework) and resolved.is_file()
                and resolved==Path(os.path.abspath(p)), "INSTALLED_RECORD_ESCAPE_OR_LINK")
        if row[2]:
            require(row[2].isdigit() and int(row[2])==resolved.stat().st_size,
                    "INSTALLED_RECORD_SIZE")
        if row[1]:
            alg, separator, value = row[1].partition("=")
            require(separator=="=" and alg in ("sha256","sha384","sha512"),
                    "INSTALLED_RECORD_HASH_TYPE")
            h = hashlib.new(alg)
            with resolved.open("rb") as f:
                for block in iter(lambda:f.read(1024*1024), b""):
                    h.update(block)
            require(base64.urlsafe_b64encode(h.digest()).rstrip(b"=").decode()==value,
                    "INSTALLED_RECORD_HASH")
    require(seen, "INSTALLED_RECORD_EMPTY")

def verify_installed(root, identities):
    site = root / SITE
    framework = root / pre.FW
    require(site.is_dir() and site.resolve(strict=True)==site, "PYTHON_SITE_PACKAGES_MISSING")
    actual = {p.name:p for p in site.glob("*.dist-info")}
    require(set(actual)=={x[1] for x in identities.values()}, "INSTALLED_DISTRIBUTION_CLOSURE")
    for _, (_, folder, metadata, wheel_meta) in sorted(identities.items()):
        d = actual[folder]
        require(d.is_dir() and not d.is_symlink(), "INSTALLED_DISTRIBUTION_TYPE")
        for name, content in (("METADATA",metadata),("WHEEL",wheel_meta)):
            file = regular_file(root, (d/name).relative_to(root).as_posix())
            require(file.read_bytes()==content, "INSTALLED_WHEEL_METADATA_MISMATCH")
        regular_file(root, (d/"RECORD").relative_to(root).as_posix())
        verify_record(d,site,framework)

def manifest_from_inventory(inventory, target):
    native = dict(zip(pre.native_paths(target),(
        "MacOS/archeaxis-api","MacOS/aaos-posix-supervisor")))
    required = {*native, pre.PYTHON, "workers/routes.json","workers/transport/text_ndjson.py"}
    require(required.issubset(inventory) and all(inventory[p]["kind"]=="file" for p in required),
            "V2_REQUIRED_RUNTIME_MEMBER_MISSING")
    files = {}
    links = 0
    for p, identity in sorted(inventory.items()):
        pre.safe_relative(p)
        if identity["kind"]=="symlink":
            # The existing v2 Host treats sealed members as exact regular files.
            # Framework links are instead bound by the independent approved
            # inventory and strict codesign before and after the copy.
            require(p.startswith(pre.FW+"/"), "NON_FRAMEWORK_SYMLINK")
            links+=1
            continue
        require(identity["kind"]=="file", "V2_MEMBER_TYPE")
        if p in native:
            rel=native[p]
        elif p.startswith(pre.FW+"/"):
            rel=p
        elif p.startswith(("workers/","shared/")):
            rel="Resources/"+p
        else:
            raise Refusal("V2_UNEXPECTED_STAGE_PATH")
        require(rel not in files and type(identity["bytes"]) is int
                and 0<=identity["bytes"]<=512*1024*1024
                and isinstance(identity["sha256"],str) and pre.HEX.fullmatch(identity["sha256"]),
                "V2_MEMBER_IDENTITY")
        files[rel]={"bytes":identity["bytes"],"sha256":identity["sha256"]}
    require(files and len(files)+links==len(inventory), "V2_INVENTORY_CLOSURE")
    return (json.dumps({"schema":SCHEMA,"files":files},sort_keys=True,separators=(",",":"),
                       ensure_ascii=False)+"\n").encode("utf-8"), links

def has_macho_header(prefix):
    if len(prefix)<8 or prefix[:4] not in MACHO:
        return False
    if prefix[:4] in {bytes.fromhex(x) for x in ("cafebabe","bebafeca","cafebabf","bfbafeca")}:
        # Java class files share CAFEBABE; reject impossible fat arch counts.
        order="big" if prefix[:4] in (bytes.fromhex("cafebabe"),bytes.fromhex("cafebabf")) else "little"
        return 1 <= int.from_bytes(prefix[4:8],order) <= 32
    return True

def verify_all_framework_native(root, inventory, plan):
    count=0
    for p, identity in inventory.items():
        if identity["kind"]!="file" or not p.startswith(pre.FW+"/"):
            continue
        path=regular_file(root,p)
        with path.open("rb") as f:
            magic=f.read(8)
        macho=has_macho_header(magic)
        if path.suffix.lower() in (".so",".dylib",".bundle",".dll",".pyd",".exe"):
            require(macho,"FRAMEWORK_NATIVE_FORMAT_MISMATCH")
        if macho:
            pre.native_identity(path,pre.TRIPLES[plan["target"]],plan["framework_team"])
            count+=1
    require(count>0,"FRAMEWORK_MACHO_MISSING")
    return count

def verify_framework_python(root, target):
    # Execute only the already strictly signature-verified interpreter itself,
    # isolated from site/user imports. The lock marker calculation must use
    # the actual target native CPython version, not just its path spelling.
    python=pre.regular(root,pre.PYTHON)
    raw=subprocess.check_output([str(python),"-I","-B","-S","-c",
        "import platform,sys; print(platform.machine(),platform.python_version(),sys.implementation.name)"],
        env={"PATH":"/usr/bin:/bin"},stderr=subprocess.DEVNULL,timeout=30).decode().strip()
    require(raw==pre.TRIPLES[target]+" "+PYTHON_VERSION+" cpython",
            "PYTHON_FRAMEWORK_TARGET_OR_VERSION_MISMATCH")

def assemble(stage, repo, plan, wheelhouse, minimum, uv, uv_digest, output):
    # There is intentionally no non-Darwin, fake signature or inspection-only
    # switch capable of writing a production v2 seal.
    require(platform.system()=="Darwin","MACOS_NATIVE_VERIFICATION_UNAVAILABLE")
    require(plan["target"] in pre.TRIPLES and platform.machine()==pre.TRIPLES[plan["target"]],
            "MACOS_RUNTIME_TARGET_RUNNER_MISMATCH")
    minimum_version(minimum)
    stage,repo,wheelhouse=map(canonical_directory,(stage,repo,wheelhouse))
    output=Path(output)
    require(output.is_absolute() and output.parent.resolve(strict=True)==output.parent
            and not os.path.lexists(output), "OUTPUT_MUST_BE_NEW_CANONICAL_PATH")
    require(not output.is_relative_to(stage) and not output.is_relative_to(wheelhouse)
            and not stage.is_relative_to(output), "OUTPUT_INPUT_TREE_COLLISION")
    if output.is_relative_to(repo):
        require(output==repo/".project-local"/"rt-macos","OUTPUT_SOURCE_TREE_REFUSED")
    # Existing verifier's own Git reads are also prohibited from lazy fetch.
    previous=os.environ.get("GIT_NO_LAZY_FETCH")
    os.environ["GIT_NO_LAZY_FETCH"]="1"
    try:
        pre.verify(stage,repo,plan)
        verify_framework_python(stage,plan["target"])
        worker_count=verify_worker_closure(stage,repo,plan)
        required,lock,lock_sha=uv_resolution(repo,plan["source_commit"],plan["target"],
                                             uv,uv_digest,output.parent)
        identities=locked_wheels(wheelhouse,lock,required,plan["target"],minimum)
        verify_installed(stage,identities)
        with tempfile.TemporaryDirectory(prefix=".mac-runtime-assembly-",dir=output.parent) as tmp:
            copied=Path(tmp)/"stage"
            shutil.copytree(stage,copied,symlinks=True,copy_function=shutil.copy2)
            # Genuine signatures, exact approved inventory, routes and real
            # architecture are checked again after copying; bytes may not drift.
            pre.verify(copied,repo,plan)
            inventory=pre.scan(copied,plan["target"])
            pre.verify_exact_inventory(inventory,plan["members"])
            native_count=verify_all_framework_native(copied,inventory,plan)
            seal,links=manifest_from_inventory(inventory,plan["target"])
            manifest=copied/MANIFEST
            with manifest.open("xb") as f:
                f.write(seal)
            require(manifest.read_bytes()==seal and not os.path.lexists(output),"OUTPUT_IDENTITY")
            os.rename(copied,output)
            require((output/MANIFEST).read_bytes()==seal,"OUTPUT_MANIFEST_IDENTITY")
    finally:
        if previous is None:
            os.environ.pop("GIT_NO_LAZY_FETCH",None)
        else:
            os.environ["GIT_NO_LAZY_FETCH"]=previous
    return {"schema":RECEIPT,"status":"RUNTIME_STAGED_V2_PIN_ONLY",
            "source_commit":plan["source_commit"],"source_tree":plan["source_tree"],
            "target":plan["target"],"uv_lock_sha256":lock_sha,
            "locked_wheel_count":len(identities),"worker_source_count":worker_count,
            "native_framework_count":native_count,"framework_links_preserved":links,
            "runtime_manifest_sha256":sha(seal),
            "host_build":"NOT_RUN","signed_final_bundle":"NOT_RUN","install_business":"NOT_RUN"}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name in ("stage-root","source-repo","approved-plan","wheelhouse","uv-executable","output-root"):
        p.add_argument("--"+name,type=Path,required=True)
    p.add_argument("--uv-sha256",required=True,
                   help="Independent approved SHA256 of the exact installed official uv executable")
    p.add_argument("--minimum-macos",required=True,help="Approved minimum deployment version, e.g. 13.0")
    a=p.parse_args()
    try:
        plan=pre.read_plan(a.approved_plan)
        result=assemble(a.stage_root,a.source_repo,plan,a.wheelhouse,a.minimum_macos,
                        a.uv_executable,a.uv_sha256,a.output_root)
    except (Refusal,pre.Refusal,ValueError,KeyError,TypeError,OSError,
            subprocess.SubprocessError,zipfile.BadZipFile) as exc:
        print(json.dumps({"schema":RECEIPT,"status":"HOLD",
              "reason":str(exc) if isinstance(exc,(Refusal,pre.Refusal)) else type(exc).__name__,
              "host_build":"NOT_RUN","signed_final_bundle":"NOT_RUN"}))
        return 2
    print(json.dumps(result,sort_keys=True));return 0

if __name__=="__main__":
    sys.exit(main())
