"""Run-scoped frontend and Tauri builds; no installation or publication."""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

if __package__:
    from . import dev, runtime_resources
    from .build_timing import BuildTimings
else:
    import dev
    import runtime_resources
    from build_timing import BuildTimings

ROOT = Path(__file__).absolute().parents[2]
RUNTIME_ENV = ("ARCHEAXIS_FRONTEND_RUNTIME_ROOT", "ARCHEAXIS_FRONTEND_RUNTIME_MANIFEST_SHA256",
               "ARCHEAXIS_FRONTEND_CORE_BUILD_RECEIPT")


def runtime_overlay(paths: dict[str, Path], env: dict[str, str]) -> dict:
    """Reconstruct the only admitted physical-stage overlay, including in hooks.

    The environment identifies inputs, not an authorization token. Reopen the
    pinned manifest and qualified Core before accepting the resource mapping.
    Full member verification belongs to the parent before and after compilation.
    """
    overlay = dev.tauri_overlay(paths)
    if not any(name in env for name in RUNTIME_ENV):
        return overlay
    if not all(env.get(name) for name in RUNTIME_ENV):
        raise ValueError("incomplete physical runtime binding")
    staged = runtime_resources.checked(Path(env[RUNTIME_ENV[0]]))
    stage_run = staged.parent.parent
    if (staged.parent.name != "artifacts" or stage_run.parent != paths["run"].parent
            or stage_run != dev.layout(paths["root"], stage_run.name)["run"] or not staged.is_dir()):
        raise ValueError("physical runtime must be a direct artifact of this worktree's canonical run")
    pin = env[RUNTIME_ENV[1]]
    if not runtime_resources.SHA.fullmatch(pin):
        raise ValueError("invalid runtime manifest SHA-256")
    manifest_path = runtime_resources.regular(staged / "backend-runtime-manifest.json")
    if (manifest_path.stat().st_size > runtime_resources.MAX_OPENMAIC_MANIFEST_BYTES
            or runtime_resources.digest(manifest_path) != pin):
        raise ValueError("physical runtime manifest differs from its pin")
    manifest = runtime_resources.parse_backend_manifest(manifest_path.read_bytes())
    core_input = dev.read_core_build(Path(env[RUNTIME_ENV[2]]), paths, env)
    core = dev.build_file_identity(runtime_resources.regular(staged / "core/archeaxis-api.exe"))
    if (manifest.get("schema") != "archeaxis.backend-runtime/v1"
            or not isinstance(manifest.get("files"), dict)
            or manifest["files"].get("core/archeaxis-api.exe") != {key: core[key] for key in ("bytes", "sha256")}
            or any(core[key] != core_input[key] for key in ("bytes", "sha256"))):
        raise ValueError("physical runtime Core differs from its manifest or qualified build")
    base = json.loads(dev.safe_path(paths["root"] / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
    old = base.get("bundle", {}).get("resources")
    if (not isinstance(old, dict) or len(old) != len(runtime_resources.RESOURCES)
            or set(old.values()) != runtime_resources.RESOURCES):
        raise ValueError("formal resource map changed; update the adapter explicitly")
    mapped = {}
    for name in sorted(runtime_resources.RESOURCES):
        member = runtime_resources.checked(staged / name)
        if name in {"core", "runtime", "workers", "shared"}:
            if not member.is_dir():
                raise ValueError("physical runtime directory is missing")
        else:
            runtime_resources.regular(member)
        mapped[str(member)] = name
    # CLI 2.12.3 uses JSON Merge Patch: omitted map entries survive, null removes
    # them. Keep beforeBuildCommand and every unrelated base setting intact.
    overlay["bundle"] = {"resources": {**dict.fromkeys(old), **mapped}}
    return overlay


def validate_overlay(paths: dict[str, Path], env: dict[str, str]) -> None:
    overlay = json.loads(dev.safe_path(paths["tauri_config"]).read_text(encoding="utf-8"))
    if overlay != runtime_overlay(paths, env):
        raise ValueError("frontend overlay mismatch")


def msvc_environment(env: dict[str, str], paths: dict[str, Path], node: str | None = None) -> dict[str, str]:
    """Initialize the declared compiler for this child; read only tool search variables."""
    if os.name != "nt" or not env.get("ARCHEAXIS_MSVC_VCVARS"):
        return env
    vcvars = dev.safe_path(Path(env["ARCHEAXIS_MSVC_VCVARS"]))
    if any(char in str(vcvars) for char in '\n\r"%'):
        raise ValueError("invalid declared MSVC path")
    batch = paths["tmp"] / "frontend-msvc.cmd"
    # Keep the command file ASCII; Windows passes this path through its Unicode
    # environment block, including checkout paths containing Chinese characters.
    batch.write_text('@echo off\ncall "%ARCHEAXIS_MSVC_INIT_SCRIPT%" >nul 2>&1\nif errorlevel 1 exit /b 1\nset PATH\nset INCLUDE\nset LIB\nset LIBPATH\nexit /b 0\n', encoding="ascii")
    # cmd.exe loses executable lookup with an oversized inherited PATH. In particular,
    # vcvars can return 0 while its suppressed `reg query` fails to discover the SDK.
    windows_root = next((value for key, value in env.items()
                         if key.casefold() in {"systemroot", "windir"}), None)
    if not windows_root:
        raise ValueError("Windows root is missing from the declared environment")
    windows = dev.safe_path(Path(windows_root))
    search = [windows / "System32", windows]
    if env.get("ARCHEAXIS_RUST_TOOLCHAINS"):
        search.append(dev.safe_path(Path(env["ARCHEAXIS_RUST_TOOLCHAINS"])) / "cargo/bin")
    if node:
        executable = dev.safe_path(Path(node))
        if not executable.is_file():
            raise ValueError("declared Node executable is missing")
        search.append(executable.parent)
    git = shutil.which("git", path=next((v for k, v in env.items() if k.casefold() == "path"), ""))
    if not git:
        raise ValueError("Git executable is missing from the build environment")
    search.append(dev.safe_path(Path(git)).parent)
    child = {k: v for k, v in env.items() if k.casefold() != "path"}
    child["ARCHEAXIS_MSVC_INIT_SCRIPT"] = str(vcvars)
    child["PATH"] = os.pathsep.join(dict.fromkeys(str(dev.safe_path(p)) for p in search))
    result = subprocess.run([str(windows / "System32/cmd.exe"),
                             "/d", "/c", str(batch)], env=child, capture_output=True,
                            text=True, encoding="utf-8", errors="replace", cwd=vcvars.parent)
    if result.returncode:
        raise ValueError("declared MSVC initialization failed")
    values = dict(child)
    for line in result.stdout.splitlines():
        name, separator, value = line.partition("=")
        if separator and name.casefold() in {"path", "include", "lib", "libpath"}:
            # Windows environment keys are case-insensitive; eliminate duplicate spellings.
            values = {k: v for k, v in values.items() if k.casefold() != name.casefold()}
            values[name.upper()] = value
    for variable, filenames in (("LIB", ("kernel32.lib", "ucrt.lib")),
                                ("INCLUDE", ("Windows.h", "corecrt.h"))):
        directories = [dev.safe_path(Path(p)) for p in values.get(variable, "").split(os.pathsep) if p]
        for filename in filenames:
            candidates = [dev.safe_path(p / filename) for p in directories]
            if not any(p.is_file() and (variable != "LIB" or p.parent.name.casefold() == "x64") for p in candidates):
                raise ValueError(f"declared MSVC initialization lacks SDK {filename}")
    if len(values.get("PATH", "")) >= 8191:
        raise ValueError("declared MSVC child PATH exceeds cmd.exe lookup limit")
    return values


def validate_inherited(root: Path) -> None:
    """An inherited router must belong to this checkout, before allocating anything."""
    if os.environ.get("ARCHEAXIS_WORKTREE_ROOT"):
        if dev.safe_path(Path(os.environ["ARCHEAXIS_WORKTREE_ROOT"])) != root:
            raise ValueError("foreign inherited worktree root")
    if os.environ.get("ARCHEAXIS_RUN_ROOT"):
        run = dev.safe_path(Path(os.environ["ARCHEAXIS_RUN_ROOT"]))
        paths = dev.layout(root, run.name)
        for variable, key in (("ARCHEAXIS_RUN_ROOT", "run"), ("ARCHEAXIS_BUILD_ROOT", "build"),
                              ("ARCHEAXIS_FRONTEND_DIST", "frontend_dist"), ("ARCHEAXIS_TAURI_CONFIG", "tauri_config")):
            if os.environ.get(variable) and dev.safe_path(Path(os.environ[variable])) != paths[key]:
                raise ValueError(f"foreign inherited {variable}")
    elif any(os.environ.get(name) for name in ("ARCHEAXIS_FRONTEND_DIST", "ARCHEAXIS_TAURI_CONFIG", "ARCHEAXIS_BUILD_ROOT")):
        raise ValueError("inherited build paths require a canonical run")


def tauri_commands(node, cli, arguments, overlay, separate_bundle):
    split = arguments.index("--") if "--" in arguments else len(arguments)
    normal = [node, str(cli), *arguments[:split], "--config", str(overlay), *arguments[split:]]
    if not separate_bundle:
        return [("tauri-with-bundle", normal)]
    if split != len(arguments):
        raise ValueError("separate bundle timing cannot forward raw Cargo arguments")
    shared = []
    bundles = None
    index = 1
    while index < len(arguments):
        flag = arguments[index]
        if flag in {"--config", "--target", "--features", "--bundles"}:
            if index + 1 >= len(arguments) or arguments[index + 1].startswith("-"):
                raise ValueError("missing Tauri option value")
            if flag == "--bundles":
                bundles = arguments[index + 1]
            else:
                shared.extend(arguments[index:index + 2])
            index += 2
        elif flag in {"--debug", "--ci", "--no-sign", "--verbose"}:
            shared.append(flag)
            index += 1
        else:
            raise ValueError(f"unsupported option for separate bundle timing: {flag}")
    if bundles != "nsis":
        raise ValueError("separate bundle timing requires explicit nsis target")
    shared += ["--config", str(overlay)]
    return [("tauri-compile-with-frontend-hook", [node, str(cli), "build", *shared, "--no-bundle"]),
            ("nsis-bundle", [node, str(cli), "bundle", *shared, "--bundles", bundles])]


def build(root: Path, node: str, mode: str, arguments: list[str], receipt: Path | None = None, separate_bundle: bool = False,
          core_build_receipt: Path | None = None, runtime_root: Path | None = None,
          runtime_manifest_sha256: str | None = None) -> int:
    root = dev.safe_path(root)
    validate_inherited(root)
    nested = os.environ.get("ARCHEAXIS_FRONTEND_BUILD_CONTEXT")
    physical_runtime = runtime_root is not None or runtime_manifest_sha256 is not None
    if physical_runtime and (runtime_root is None or not runtime_manifest_sha256 or core_build_receipt is None
                             or nested or mode != "tauri" or separate_bundle
                             or arguments != ["build", "--no-bundle", "--", "--offline", "--locked"]):
        raise ValueError("physical runtime requires paired root/pin and the qualified canonical release command")
    if not nested and any(name in os.environ for name in RUNTIME_ENV):
        raise ValueError("physical runtime binding requires explicit parent build arguments")
    if nested:
        if mode != "build" or nested != os.environ.get("ARCHEAXIS_RUN_ROOT"):
            raise ValueError("invalid nested frontend build context")
        paths = dev.layout(root, Path(nested).name)
        validate_overlay(paths, dict(os.environ))
        env = dict(os.environ)
    else:
        if mode == "build" and os.environ.get("TAURI_CONFIG"):
            raise ValueError("Use npm run tauri -- build: a raw Tauri hook cannot route its parent configuration")
        paths = dev.layout(root)
        env = dict(os.environ)
        inherited_cargo = env.get("CARGO_TARGET_DIR")
        if inherited_cargo:
            cargo = dev.safe_path(Path(inherited_cargo))
            if cargo not in {paths["cargo_build"], paths["tauri_build"], paths["dev"] / "build" / "tauri"}:
                raise ValueError("foreign inherited CARGO_TARGET_DIR")
        env.update(dev.prepare(paths))
        if inherited_cargo:
            env["CARGO_TARGET_DIR"] = str(cargo)
        if mode == "tauri" and (not inherited_cargo or cargo == paths["cargo_build"]):
            env["CARGO_TARGET_DIR"] = str(paths["tauri_build"])
    env["ARCHEAXIS_FRONTEND_BUILD_CONTEXT"] = str(paths["run"])
    destination = dev.safe_path(receipt) if receipt else paths["artifacts"] / "frontend-build.json"
    destination.relative_to(paths["dev"] / "runs")
    if any(part.casefold().startswith(".env") or part.casefold() in {".codex", ".hermes", ".dsh", ".zcode", "private-agent-state"}
           for part in destination.parts):
        raise ValueError("protected frontend receipt path")
    if destination.exists():
        raise ValueError("frontend receipt already exists")
    if mode == "build":
        commands = [("frontend-typecheck", [node, str(root / "frontend/node_modules/typescript/bin/tsc"), "--noEmit"]),
                    ("frontend-vite", [node, str(root / "frontend/node_modules/vite/bin/vite.js"), "build", "--base", "./", *arguments])]
        if any(arg == "--outDir" or arg.startswith("--outDir=") for arg in arguments):
            raise ValueError("frontend output is owned by the run router")
    else:
        if not arguments or arguments[0] != "build":
            raise ValueError("npm run tauri supports build only")
        cli = root / "frontend/node_modules/@tauri-apps/cli/tauri.js"
        commands = tauri_commands(node, cli, arguments, paths["tauri_config"], separate_bundle)
        env["TAURI_CONFIG"] = paths["tauri_config"].read_text(encoding="utf-8")
    code = 1
    after = None
    qualification = {}
    timings = BuildTimings(paths["artifacts"], env)
    try:
        if core_build_receipt is not None:
            if (mode != "tauri" or separate_bundle
                    or arguments != ["build", "--no-bundle", "--", "--offline", "--locked"]
                    or dev.safe_path(Path(env["CARGO_TARGET_DIR"])) != paths["tauri_build"]):
                raise ValueError("portable qualification requires the canonical offline locked native release command")
            core_input = dev.read_core_build(core_build_receipt, paths, env)
            staged = dev.safe_path(runtime_root) if physical_runtime else root / ".project-local/rt"
            if physical_runtime:
                env.update(dict(zip(RUNTIME_ENV, (str(staged), runtime_manifest_sha256,
                                                  str(dev.safe_path(core_build_receipt))))))
                overlay = runtime_overlay(paths, env)
                runtime_resources.verify_runtime_resources(staged, runtime_resources.RESOURCES)
                runtime_resources.verify_fixed_webview2(staged)
                paths["tauri_config"].write_text(json.dumps(overlay) + "\n", encoding="utf-8")
                env["TAURI_CONFIG"] = paths["tauri_config"].read_text(encoding="utf-8")
            staged_core = dev.build_file_identity(staged / "core/archeaxis-api.exe")
            if any(staged_core[key] != core_input[key] for key in ("bytes", "sha256")):
                raise ValueError("staged Core differs from qualified Core build")
            staged_manifest = dev.build_file_identity(staged / "backend-runtime-manifest.json")
            core_receipt_identity = dev.build_file_identity(core_build_receipt)
        if mode == "tauri":
            env = msvc_environment(env, paths, node)
        for name, command in commands:
            with timings.stage(name) as stage:
                code = subprocess.call(command, cwd=root if mode == "tauri" else root / "frontend", env=env)
                stage["exit_code"] = code
            if code:
                break
        _, after = dev.worktree_identity(root)
        if after != env["ARCHEAXIS_SOURCE_PATCH_SHA256"]:
            code = 2
            raise ValueError("frontend source changed during build; receipt cannot qualify one tree")
        if code == 0 and not dev.safe_path(paths["frontend_dist"] / "index.html").is_file():
            code = 2
            raise ValueError("frontend command returned success without this run's index.html")
        if code == 0 and core_build_receipt is not None:
            host = paths["tauri_build"] / "release/ArcheAxis.exe"
            actual_core = dev.build_file_identity(host.parent / "core/archeaxis-api.exe")
            actual_manifest = dev.build_file_identity(host.parent / "backend-runtime-manifest.json")
            if (dev.read_core_build(core_build_receipt, paths, env) != core_input
                    or dev.build_file_identity(core_build_receipt) != core_receipt_identity
                    or dev.build_file_identity(staged / "core/archeaxis-api.exe") != staged_core
                    or dev.build_file_identity(staged / "backend-runtime-manifest.json") != staged_manifest
                    or any(actual_core[key] != core_input[key] for key in ("bytes", "sha256"))
                    or actual_manifest["sha256"] != staged_manifest["sha256"]):
                raise ValueError("runtime input changed or stale Tauri resources were copied")
            if physical_runtime:
                validate_overlay(paths, env)
                runtime_resources.verify_runtime_resources(staged, runtime_resources.RESOURCES)
            configured_resources = set(json.loads((root / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))["bundle"]["resources"].values())
            # Tauri may retain old resource files in its build cache. Matching the
            # Core/manifest pair does not establish every copied member or closure.
            # Use the assembler's exact read-only verifier before issuing PASS.
            runtime_resources.verify_runtime_resources(host.parent, configured_resources)
            webview_runtime = runtime_resources.verify_fixed_webview2(host.parent)
            runtime_resources.regular(host, cargo_host=True)
            qualification = {
                "status": "PASS", "host": str(host), "core": actual_core["path"],
                "portable_build_arguments": arguments,
                "host_sha256": dev.build_file_identity(host)["sha256"],
                "webview_runtime": webview_runtime,
                "core_sha256": actual_core["sha256"],
                "backend_manifest_sha256": actual_manifest["sha256"],
                "core_build_receipt": core_receipt_identity,
                "build_timings": dev.build_file_identity(timings.path),
                **({"runtime_input": {"root": str(staged), "manifest": staged_manifest,
                                       "resource_mapping": "PINNED_PHYSICAL_STAGE"}} if physical_runtime else {}),
            }
            _, after = dev.worktree_identity(root)
            if after != env["ARCHEAXIS_SOURCE_PATCH_SHA256"] or dev.git(root, "rev-parse", "HEAD") != env["ARCHEAXIS_SOURCE_COMMIT"]:
                raise ValueError("source changed during output qualification")
        return code
    except BaseException:
        qualification = {}
        if code == 0:
            code = 2
        raise
    finally:
        # The beforeBuild hook leaves the receipt to its parent Tauri invocation.
        if not nested:
            destination.parent.mkdir(parents=True, exist_ok=True)
            with destination.open("x", encoding="utf-8", newline="\n") as output:
                json.dump({"schema": "archeaxis.frontend-build/v1", "mode": mode, "exit_code": code,
                           "worktree_root": str(root), "run_root": str(paths["run"]),
                           "frontend_dist": str(paths["frontend_dist"]), "tauri_config": str(paths["tauri_config"]),
                           "source_commit": env["ARCHEAXIS_SOURCE_COMMIT"],
                           "source_tree": env["ARCHEAXIS_SOURCE_TREE"],
                           "source_patch_sha256": env["ARCHEAXIS_SOURCE_PATCH_SHA256"],
                           "source_patch_sha256_after": after,
                           "source_consistent": None if after is None else after == env["ARCHEAXIS_SOURCE_PATCH_SHA256"],
                           **qualification}, output, indent=2)
                output.write("\n")
            print(f"[frontend] receipt={destination}; dist={paths['frontend_dist']}", flush=True)
            try:
                dev.settle_run(
                    paths, exit_code=code,
                    source_consistent=(after is not None and after == env["ARCHEAXIS_SOURCE_PATCH_SHA256"]),
                    record={"status": "LOCAL_PASS" if code == 0 else "FAIL"})
            except (OSError, ValueError, KeyError, TimeoutError) as lifecycle_error:
                print(f"[frontend] lifecycle finalization failed: {lifecycle_error}", file=sys.stderr)


def main() -> int:
    dev.configure_console_streams()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--node", required=True)
    parser.add_argument("mode", choices=("build", "tauri", "verify"))
    parser.add_argument("--receipt", type=Path)
    parser.add_argument("--separate-bundle", action="store_true")
    parser.add_argument("--core-build-receipt", type=Path,
                        help="dev.py --qualify-core-build execution.json; use tauri -- build --no-bundle -- --offline --locked")
    parser.add_argument("--runtime-root", type=Path,
                        help="physical runtime staged in this worktree's canonical run/artifacts")
    parser.add_argument("--runtime-manifest-sha256", help="pinned backend-runtime-manifest.json SHA-256; requires --runtime-root")
    args, arguments = parser.parse_known_args()
    if arguments[:1] == ["--"]:
        arguments = arguments[1:]
    try:
        if args.mode == "verify":
            if args.runtime_root is not None or args.runtime_manifest_sha256 is not None or args.core_build_receipt is not None:
                raise ValueError("verify consumes only its inherited canonical build binding")
            for name in ("ARCHEAXIS_WORKTREE_ROOT", "ARCHEAXIS_RUN_ROOT", "ARCHEAXIS_FRONTEND_DIST", "ARCHEAXIS_TAURI_CONFIG"):
                if not os.environ.get(name):
                    raise ValueError(f"missing canonical frontend environment: {name}")
            validate_inherited(dev.safe_path(ROOT))
            validate_overlay(dev.layout(ROOT, Path(os.environ["ARCHEAXIS_RUN_ROOT"]).name), dict(os.environ))
            return 0
        return build(ROOT, args.node, args.mode, arguments, args.receipt, args.separate_bundle, args.core_build_receipt,
                     args.runtime_root, args.runtime_manifest_sha256)
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        print(f"[frontend] {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
