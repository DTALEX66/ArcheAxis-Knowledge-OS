#!/usr/bin/env python3
"""Synthetic direct supervisor CLI only. Not a real Core or readiness test."""
import argparse
import json
import pathlib
import subprocess
import tempfile

def require(ok, label):
    if not ok:
        raise RuntimeError(label)

def canonical_leaf(path):
    path = pathlib.Path(path)
    require(path.is_absolute() and path.resolve(strict=True) == path and path.is_file()
            and not path.is_symlink(), "EXACT_LEAF")
    return path

def run_case(guard, fixture, root, code):
    with tempfile.TemporaryDirectory(prefix="case-", dir=root) as scratch:
        parent = pathlib.Path(scratch).resolve(strict=True)
        data = parent / "com.archeaxis.workspace"
        init = subprocess.run([str(guard), "--prepare-data", str(data)], input=b"",
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, env={}, timeout=8)
        require(init.returncode == 0 and len(init.stdout) < 512
                and json.loads(init.stdout).get("state") == "NEW", "SYNTHETIC_OWNED_ROOT")
        # The fixture does not open the DB path or port the actual Supervisor passes.
        # These are synthetic fixed bytes, not a real launch document or token.
        body = ("EXIT%d\n" % code).encode("ascii")
        p = subprocess.Popen([str(guard), str(fixture), str(data), "4178"],
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                             stderr=subprocess.PIPE, env={})
        try:
            p.stdin.write(len(body).to_bytes(4, "big") + body)
            p.stdin.flush()
            # Keep our private lease open through actual process exit. No fake
            # ready request, no HTTP, no automatic graceful qualification.
            rc = p.wait(timeout=10)
            out = p.stdout.read(4097)
            err = p.stderr.read(4097)
            require(len(out) < 4097 and len(err) < 4097, "BOUNDED_OUTPUT")
            events = [json.loads(line) for line in out.splitlines()]
            require([e.get("state") for e in events] ==
                    ["SPAWNED_NOT_READY", "LAUNCH_STDIN_CLOSED_NOT_READY", "EXIT_OBSERVATION"],
                    "EXACT_EVENTS")
            event = events[-1]
            require(event.get("reason") == "CORE_EXIT_OBSERVED"
                    and type(event.get("exit_code")) is int and event["exit_code"] == code
                    and "signal" in event and event["signal"] is None
                    and type(event.get("group_cleanup_result")) is int
                    and event["group_cleanup_result"] == 0
                    and event.get("direct_child_reaped") is True
                    and event.get("native_ready") is False
                    and event.get("graceful_qualified") is False
                    and rc == (0 if code == 0 else 4), "STRICT_EXIT_OR_REFUSAL")
            print(json.dumps({"case": "synthetic_supervisor_cli", "fixture_exit": code,
                              "supervisor_rc": rc, "cleanup": event["group_cleanup_result"],
                              "direct_child_reaped": True, "native_ready": False,
                              "graceful_qualified": False, "real_core_runtime": "NOT_RUN"},
                             sort_keys=True), flush=True)
        finally:
            if p.stdin and not p.stdin.closed:
                try:
                    p.stdin.close()
                except BrokenPipeError:
                    pass
            # Only dispose our own direct supervisor on a failed fixture;
            # never signal any remembered PID, group or unrelated process.
            if p.poll() is None:
                try:
                    p.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    p.terminate()
                    try:
                        p.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        p.kill()
                        p.wait(timeout=3)
            if p.stdout:
                p.stdout.close()
            if p.stderr:
                p.stderr.close()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--supervisor", required=True)
    parser.add_argument("--fixture", required=True)
    parser.add_argument("--scratch", required=True)
    a = parser.parse_args()
    guard = canonical_leaf(a.supervisor)
    fixture = canonical_leaf(a.fixture)
    root = pathlib.Path(a.scratch).resolve(strict=True)
    require(fixture.name == "archeaxis-api"
            and fixture.parent.name == "MacOS"
            and fixture.parent.parent.name == "Contents"
            and fixture.parent.parent.parent.suffix == ".app"
            and root in guard.parents and root in fixture.parents, "OWNED_SYNTHETIC_PATHS")
    for code in (0, 7):
        run_case(guard, fixture, root, code)

if __name__ == "__main__":
    main()
