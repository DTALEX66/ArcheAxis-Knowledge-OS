"""Mac direct native smoke, NOT the trusted Tauri Host/app/installer.

The only .app path shape is a temporary supervisor-layout fixture. It contains
real rebuilt Core/Supervisor and exact workers/shared source; no Host binary,
Info.plist, bundled interpreter, runtime seal, signing or user data. Run on
native Intel Mac with an external runner CPython 3.12. No model/network use other
than authenticated private loopback IPC.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import platform
import queue
import re
import secrets
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from stage_mac_worker_sources import stage

SCHEMA = "archeaxis.mac-direct-runtime-smoke/v1"
COMMIT = "2575239990cdbd8532dc3d5d225494b71cb80b92"
TREE = "2188552a1c6b3b37adaf45654941a9e603f46f81"


class Refused(ValueError):
    pass


def require(ok, code):
    if not ok:
        raise Refused(code)


def valid_id(v):
    return isinstance(v, str) and bool(re.fullmatch(r"[0-9a-f]{32}", v))


def valid_epoch(v):
    return v == "initial" or valid_id(v)


def identity(path):
    with path.open("rb") as f:
        return {"bytes": path.stat().st_size, "sha256": hashlib.file_digest(f, "sha256").hexdigest()}


def frame(value):
    data = json.dumps(value, separators=(",", ":")).encode()
    require(0 < len(data) <= 65536, "LAUNCH_FRAME_SIZE")
    return struct.pack(">I", len(data)) + data


def exit_valid(v):
    return (isinstance(v, dict) and v.get("state") == "EXIT_OBSERVATION"
            and v.get("reason") == "CORE_EXIT_OBSERVED"
            and type(v.get("exit_code")) is int and v["exit_code"] == 0
            and "signal" in v and v["signal"] is None and v.get("direct_child_reaped") is True
            and type(v.get("group_cleanup_result")) is int and v["group_cleanup_result"] >= 0
            and v.get("native_ready") is False and v.get("graceful_qualified") is False)


def safe_exit_fields(v):
    # The supervisor protocol has a closed state/reason vocabulary. Never copy
    # arbitrary strings, paths, child PID, credentials or raw stderr into logs.
    states = {"EXIT_OBSERVATION", "SPAWNED_NOT_READY",
              "LAUNCH_STDIN_CLOSED_NOT_READY", "REFUSED"}
    reasons = {"CORE_EXIT_OBSERVED", "CHILD_IDENTITY_UNCONFIRMED", "LAUNCH_INPUT_FAILED",
               "LAUNCH_INPUT_TIMEOUT", "HOST_LEASE_LOST", "CONTROL_INVALID",
               "EXIT_DEADLINE_EXPIRED", "HOST_READINESS_NOT_OBSERVED"}
    result = {"present_fields": [key for key in ("state", "reason", "exit_code", "signal",
                                                "group_cleanup_result", "direct_child_reaped",
                                                "native_ready", "graceful_qualified") if key in v]}
    for key, allowed in (("state", states), ("reason", reasons)):
        x = v.get(key)
        result[key] = x if isinstance(x, str) and x in allowed else "UNKNOWN"
    for key in ("exit_code", "signal", "group_cleanup_result"):
        x = v.get(key)
        result[key] = x if type(x) is int and -(2**31) <= x < 2**31 else None
    for key in ("direct_child_reaped", "native_ready", "graceful_qualified"):
        x = v.get(key)
        result[key] = x if type(x) is bool else None
    return result


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def call(base, method, path, token, body=None, timeout=5, extra_headers=None):
    url = urllib.parse.urlsplit(base)
    require(url.scheme == "http" and url.hostname == "127.0.0.1" and url.port
            and url.username is None and url.password is None and not (url.path or url.query or url.fragment)
            and path.startswith("/api/v1/"), "LOOPBACK_ONLY")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    headers = {"Content-Type": "application/json", **(extra_headers or {})}
    if token is not None:
        headers["X-ArcheAxis-Launch-Token"] = token
    req = urllib.request.Request(base + path, method=method, headers=headers,
                                 data=None if body is None else json.dumps(body).encode())
    limit = 2 * 1024 * 1024
    try:
        with opener.open(req, timeout=min(timeout, 5)) as r:
            status, data = r.status, r.read(limit + 1)
    except urllib.error.HTTPError as e:
        with e:
            status, data = e.code, e.read(limit + 1)
    except (urllib.error.URLError, OSError):
        return 0, None
    require(len(data) <= limit, "CORE_RESPONSE_LIMIT")
    try:
        return status, json.loads(data)
    except (ValueError, UnicodeError):
        return status, data.decode(errors="replace")


def guardian(guard, mode, data, body=b""):
    p = subprocess.run([str(guard), mode, str(data)], input=body, env={},
                       stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=10)
    require(p.returncode == 0 and len(p.stdout) <= 512, "GUARDIAN_DATA_COMMAND")
    v = json.loads(p.stdout)
    require(isinstance(v, dict), "GUARDIAN_DATA_RESPONSE")
    return v


def prepare(guard, data):
    v = guardian(guard, "--prepare-data", data)
    require(valid_id(v.get("device_id")), "DEVICE_IDENTITY")
    require((v.get("state") == "NEW" and valid_id(v.get("bootstrap_nonce"))) or
            (v.get("state") == "BOUND" and valid_id(v.get("workspace_id"))
             and valid_epoch(v.get("restore_epoch"))), "GUARDIAN_DATA_STATE")
    return v


class Session:
    def __init__(self, guard, core, data, workers, py, admission, journal, phase):
        self.journal, self.phase = journal, phase
        self.token = secrets.token_hex(32)
        machine, self.session = secrets.token_hex(32), secrets.token_hex(16)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        self.base = f"http://127.0.0.1:{port}"
        self.events = queue.Queue()
        self.proc = subprocess.Popen([str(guard), str(core), str(data), str(port)], env={},
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.stderr_bytes = 0
        self.stderr_complete = False
        self.stderr_thread = threading.Thread(target=self._drain_stderr, daemon=True)
        self.stderr_thread.start()
        try:
            threading.Thread(target=self._read, daemon=True).start()
            # Only text transport and Canvas are declared in this diagnostic.
            doc = {"launch_token": self.token, "machine_token": machine, "session_id": self.session,
                   "actor": "human", "protocol": "archeaxis.desktop-launch/v2",
                   "text_worker": {"python": str(py), "script": str(workers / "transport/text_ndjson.py"),
                                   "staging": str(data / "worker-staging"),
                                   "routes": [{"capability": "canvas.structure",
                                               "script": str(workers / "document/worker_canvas.py")}]}}
            self.send(frame(doc))
            deadline = time.monotonic() + 25
            spawned = self.event(deadline)
            require(spawned.get("state") == "SPAWNED_NOT_READY" and type(spawned.get("pid")) is int,
                    "SUPERVISOR_SPAWN")
            require(self.event(deadline).get("state") == "LAUNCH_STDIN_CLOSED_NOT_READY",
                    "SUPERVISOR_LAUNCH")
            while time.monotonic() < deadline and self.proc.poll() is None:
                status, v = self.request("GET", "/api/v1/system/version", timeout=.5)
                if status == 200 and isinstance(v, dict) and v.get("runtime") == "archeaxis-api":
                    require(type(v.get("schema_version")) is int, "CORE_VERSION")
                    break
                time.sleep(.05)
            else:
                raise Refused("CORE_READY_TIMEOUT")
            self.workspace = self.workspace_id()
            self.device = admission["device_id"]
            if admission["state"] == "NEW":
                body = ("\n".join((self.device, admission["bootstrap_nonce"], *self.workspace)) + "\n").encode()
                require(guardian(guard, "--bind-data", data, body) == {"state": "BOUND"}, "GUARDIAN_BIND")
            else:
                require(self.workspace == (admission["workspace_id"], admission["restore_epoch"]),
                        "WORKSPACE_CHANGED")
            self.send(b"R")
            require(self.proc.poll() is None, "CORE_EXITED")
        except BaseException:
            self.close()
            raise

    def _drain_stderr(self):
        # Count only direct supervisor stderr, never its bytes. The supervisor
        # itself deliberately suppresses Core stderr; that remains unavailable.
        try:
            while raw := self.proc.stderr.read(4096):
                self.stderr_bytes += len(raw)
            self.stderr_complete = True
        except OSError:
            pass

    def _read(self):
        try:
            while raw := self.proc.stdout.readline(4097):
                if len(raw) > 4096:
                    break
                self.events.put(json.loads(raw))
        except (OSError, ValueError):
            pass
        finally:
            self.events.put(None)

    def event(self, deadline):
        try:
            value = self.events.get(timeout=max(.01, deadline - time.monotonic()))
        except queue.Empty:
            raise Refused("SUPERVISOR_EVENT_TIMEOUT")
        require(isinstance(value, dict), "SUPERVISOR_EVENT_EOF")
        return value

    def send(self, value):
        self.proc.stdin.write(value)
        self.proc.stdin.flush()

    def request(self, method, path, body=None, timeout=5):
        return call(self.base, method, path, self.token, body, timeout=timeout)

    def workspace_id(self):
        status, v = self.request("GET", "/api/v1/workspace/ui-state")
        require(status == 200 and isinstance(v, dict) and valid_id(v.get("workspace_id"))
                and valid_epoch(v.get("restore_epoch")), "CORE_WORKSPACE_ID")
        return v["workspace_id"], v["restore_epoch"]

    def shutdown(self):
        status, ack = self.request("POST", "/api/v1/system/shutdown", {"session_id": self.session})
        ack_valid = (status == 202 and isinstance(ack, dict)
                     and ack.get("schema") == "archeaxis.session-shutdown/v1"
                     and ack.get("session_id") == self.session and ack.get("state") == "draining")
        self.journal.append({"stage": self.phase + "_shutdown_ack", "http_status": status,
                             "ack_valid": ack_valid})
        require(ack_valid, "SHUTDOWN_ACK")
        try:
            self.send(b"S")
        except BrokenPipeError:
            pass  # exact exit observation and zero child exit remain mandatory
        deadline = time.monotonic() + 12
        try:
            event = self.event(deadline)
        except Refused as error:
            self.journal.append({"stage": self.phase + "_shutdown_observation",
                                 "event_status": str(error), "event_valid": False,
                                 "supervisor_returncode_observed": self.proc.poll(),
                                 "supervisor_stderr_bytes": self.stderr_bytes,
                                 "supervisor_stderr_complete": self.stderr_complete})
            raise
        rc = None
        try:
            rc = self.proc.wait(timeout=max(.1, deadline-time.monotonic()))
        except subprocess.TimeoutExpired:
            pass
        self.stderr_thread.join(timeout=.2)
        self.journal.append({"stage": self.phase + "_shutdown_observation",
                             "event": safe_exit_fields(event), "event_valid": exit_valid(event),
                             "supervisor_returncode_observed": rc,
                             "supervisor_stderr_bytes": self.stderr_bytes,
                             "supervisor_stderr_complete": self.stderr_complete})
        # These are exactly the original acceptance conditions. No forced exit,
        # missing evidence, nonzero exit, or partial cleanup can be a pass.
        require(exit_valid(event), "SUPERVISOR_EXIT_OBSERVATION")
        require(rc == 0, "SUPERVISOR_EXIT")

    def close(self):
        # Close only the private owned lease. The supervisor owns Core/group cleanup.
        try:
            self.proc.stdin.close()
        except OSError:
            pass
        try:
            self.proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            # If abnormal cleanup fails, terminate only our direct child, not
            # arbitrary PIDs or process groups. This path cannot claim success.
            self.proc.terminate()
            try:
                self.proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait(timeout=3)
        finally:
            self.proc.stdout.close()
            self.stderr_thread.join(timeout=.2)
            self.proc.stderr.close()


def fixtures():
    a, b = "fixturetextstellar741", "fixturecanvasorbital852"
    canvas = {"nodes": [{"id": "synthetic-text", "type": "text", "text": b,
                         "x": 0, "y": 0, "width": 200, "height": 100}], "edges": []}
    return (("smoke.txt", (a + "\n").encode(), a),
            ("smoke.canvas", json.dumps(canvas).encode(), b))


def worker_readback(session, job, marker):
    status, value = session.request("GET", "/api/v1/jobs/" + urllib.parse.quote(job, safe="") + "/outputs/text")
    require(status == 200 and marker in json.dumps(value), "WORKER_OUTPUT_READBACK")


def verify_stage(resources, receipt):
    members = list(resources.rglob("*"))
    require(all(not p.is_symlink() and (p.is_file() or p.is_dir()) for p in members), "WORKER_SOURCE_LINK_OR_SPECIAL")
    actual = {p.relative_to(resources).as_posix() for p in members if p.is_file()}
    require(actual == set(receipt["members"]), "WORKER_SOURCE_PATH_DRIFT")
    for rel, v in receipt["members"].items():
        p = resources / rel
        require(not p.is_symlink() and identity(p) == {k:v[k] for k in ("bytes", "sha256")},
                "WORKER_SOURCE_BYTE_DRIFT")


def run(repo, core, supervisor, scratch, journal=None):
    if journal is None:
        journal = []
    require(platform.system() == "Darwin" and platform.machine() == "x86_64"
            and sys.version_info[:2] == (3,12), "NATIVE_INTEL_CPYTHON312_REQUIRED")
    py = Path(sys.executable).resolve(strict=True)
    for p in (core, supervisor, py):
        require(p.is_absolute() and p.resolve(strict=True) == p and p.is_file()
                and p.stat().st_size > 0 and p.stat().st_mode & 0o100, "NATIVE_INPUT")
    require(scratch.is_dir() and scratch.resolve(strict=True) == scratch, "SCRATCH_ROOT")
    with tempfile.TemporaryDirectory(prefix="aaos-mac-direct-", dir=scratch) as tmp:
        root = Path(tmp).resolve(strict=True)
        contents = root / "DirectRuntimeFixture.app" / "Contents"
        macos = contents / "MacOS"
        macos.mkdir(parents=True)
        inp = {"core": identity(core), "supervisor": identity(supervisor)}
        c, g = macos / "archeaxis-api", macos / "aaos-posix-supervisor"
        shutil.copy2(core, c); shutil.copy2(supervisor, g)
        require(identity(c) == inp["core"] and identity(g) == inp["supervisor"], "NATIVE_COPY")
        resources = contents / "Resources"
        staged = stage(repo, COMMIT, TREE, resources)
        verify_stage(resources, staged)
        spec = importlib.util.spec_from_file_location("aaos_exact_core_client", repo / "shared/core_client.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        data = root / "com.archeaxis.workspace"
        admission = prepare(g, data)
        require(admission["state"] == "NEW", "COLD_DATA_ROOT")
        journal.append({"stage": "source_payload", "members": staged["member_count"],
                        "routes": staged["route_count"], "status": "PASS"})
        first = Session(g, c, data, resources / "workers", py, admission, journal, "first")
        journal.append({"stage": "first_cold_boot_and_binding", "status": "PASS"})
        result_rows, jobs = [], []
        try:
            require(call(first.base, "GET", "/api/v1/workspace/ui-state", None)[0] not in (0, 200),
                    "UNAUTHENTICATED_CORE_REFUSAL")
            journal.append({"stage": "unauthenticated_core_refusal", "status": "PASS"})
            for name, payload, marker in fixtures():
                r = module.run_conversion_journey(call, first.base, first.token, name, payload, marker)
                require(r.get("ok") is True and r.get("transform_count", 0) > 0, "CONVERSION_" + name)
                worker_readback(first, r["job_id"], marker)
                jobs.append((r["job_id"], marker))
                result_rows.append({"fixture": name, "conversion": "PASS", "output_match": True})
                journal.append({"stage": "first_worker_conversion_and_output",
                                "fixture": name, "status": "PASS"})
            expected_workspace, device = first.workspace, first.device
            require(first.workspace_id() == expected_workspace, "WORKSPACE_CHANGED")
            first.shutdown()
            journal.append({"stage": "first_clean_shutdown", "status": "PASS"})
        finally:
            first.close()
        reread = prepare(g, data)
        require(reread["state"] == "BOUND" and reread["device_id"] == device
                and (reread["workspace_id"], reread["restore_epoch"]) == expected_workspace, "GUARDIAN_READBACK")
        journal.append({"stage": "guardian_binding_readback", "status": "PASS"})
        second = Session(g, c, data, resources / "workers", py, reread, journal, "second")
        try:
            require(second.workspace == expected_workspace, "CORE_RESTART_IDENTITY")
            journal.append({"stage": "second_boot_same_workspace", "status": "PASS"})
            for job, marker in jobs:
                worker_readback(second, job, marker)
            journal.append({"stage": "restart_worker_output_readback", "count": len(jobs), "status": "PASS"})
            second.shutdown()
            journal.append({"stage": "second_clean_shutdown", "status": "PASS"})
        finally:
            second.close()
        verify_stage(resources, staged)
        require(identity(c) == inp["core"] and identity(g) == inp["supervisor"], "NATIVE_COPY_DRIFT")
        return {"schema": SCHEMA, "status": "DIRECT_NATIVE_CORE_SUPERVISOR_WORKER_SMOKE_ONLY",
                "target": "x86_64-apple-darwin", "source_commit": COMMIT, "source_tree": TREE,
                "runner_python": platform.python_version(), "native_inputs": inp,
                "source_members": staged["member_count"], "source_routes": staged["route_count"],
                "fixtures": result_rows, "cold_boot": "PASS", "private_ipc": "PASS",
                "workspace_binding_restart_readback": "PASS", "two_clean_shutdowns": "PASS",
                "source_payload_consistency": "PASS", "journal": journal, "host": "NOT_RUN",
                "python_framework": "NOT_STAGED", "runtime_seal": "NOT_EMITTED",
                "signed_app_install_business": "NOT_RUN"}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("repo", "core", "supervisor", "scratch"):
        p.add_argument("--" + name, type=Path, required=True)
    a = p.parse_args()
    journal = []
    try:
        r = run(a.repo, a.core, a.supervisor, a.scratch, journal)
    except Exception as exc:
        print(json.dumps({"schema": SCHEMA, "status": "HOLD",
                          "reason": str(exc) if type(exc) is Refused else type(exc).__name__,
                          "journal": journal, "host": "NOT_RUN", "runtime_seal": "NOT_EMITTED"}))
        return 2
    print(json.dumps(r, sort_keys=True)); return 0


if __name__ == "__main__":
    sys.exit(main())
