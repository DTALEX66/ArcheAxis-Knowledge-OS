"""Start a local MCP stdio session for an existing AAOS workspace."""

from __future__ import annotations

import argparse
import importlib.util
from pathlib import Path
import sys

WORKSPACE_NAME = "archeaxis.sqlite"


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load {name}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-root", type=Path, required=True, help="directory of an existing archeaxis.sqlite workspace")
    parser.add_argument("--allow-task-receipts", action="store_true", help="enable submission of machine task receipts")
    args = parser.parse_args()

    script = Path(__file__).resolve()
    backend = script.parents[4]
    try:
        data_root = args.data_root.resolve(strict=True)
        workspace = data_root / WORKSPACE_NAME
        if not workspace.is_file() or workspace.resolve().parent != data_root or data_root.is_relative_to(backend):
            raise ValueError("Select an existing AAOS workspace outside the installed programs.")
        if not sys.flags.isolated or not (backend / "runtime/python.exe").samefile(sys.executable):
            raise ValueError("Use the installed AAOS Python interpreter.")
    except (OSError, ValueError):
        print("Select an existing AAOS workspace and use the installed AAOS Python interpreter.", file=sys.stderr)
        return 2

    try:
        service = _load("installed_mcp_service", script.with_name("archeaxis_mcp_server.py"))
        sdk = service._require_sdk()
        if sdk is None:
            return 3
        core = _load("installed_mcp_backend", backend / "start-backend.py")
        child, base, _, credentials = core.start(
            data_root, 0, backend_root=backend, workspace_name=WORKSPACE_NAME,
        )
    except Exception as error:
        print(f"Unable to start the installed MCP session ({type(error).__name__}). "
              "Close any other AAOS session using this workspace and check the installation.", file=sys.stderr)
        return 1

    result = 0
    try:
        service.serve_stdio(service.CoreHttpPort(base, credentials["machine"]), sdk,
                           read_only=not args.allow_task_receipts)
    except KeyboardInterrupt:
        result = 130
    except Exception as error:
        print(f"The MCP session ended with an error ({type(error).__name__}).", file=sys.stderr)
        result = 1
    finally:
        closed = core.close_session(child, base, credentials)
    if closed["shutdown"] != "graceful" or closed["exit_code"] != 0:
        print("The Core session did not confirm a graceful shutdown.", file=sys.stderr)
        return 1
    return result


if __name__ == "__main__":
    raise SystemExit(main())
