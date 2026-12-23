"""Cross-process formal runtime storage serialization; no real runtime build."""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

from scripts.release import tauri_portable_candidate as portable
from scripts.runtime import dev, storage_report

ROOT = Path(__file__).resolve().parents[1]


def _wait(path: Path, seconds=12):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if path.exists():
            return True
        time.sleep(.03)
    return path.exists()


@pytest.mark.parametrize('first_completes', [True, False])
def test_shared_runtime_pre_and_post_serialized_between_real_linked_processes(tmp_path, monkeypatch, first_completes):
    for name in ("ARCHEAXIS_DEV_ROOT","ARCHEAXIS_RUN_ROOT","ARCHEAXIS_WORKTREE_ROOT",
                 "ARCHEAXIS_SOURCE_OWNER","ARCHEAXIS_STORAGE_OWNER"):
        monkeypatch.delenv(name, raising=False)
    repo = tmp_path / "fixture-repo"
    repo.mkdir()
    def git(*args):
        return subprocess.run(["git","-C",str(repo),*args], check=True,
                              capture_output=True)
    git("init","-q")
    git("config","user.email","fixture@example.invalid")
    git("config","user.name","Storage fixture")
    pointer=repo/"docs/current/AAOS-ACTIVE-EXECUTION.json"
    pointer.parent.mkdir(parents=True)
    pointer.write_text("{}")
    (repo/".gitignore").write_text(".project-local/\n")
    git("add",".gitignore","docs/current/AAOS-ACTIVE-EXECUTION.json")
    git("commit","-qm","synthetic fixture")
    linked = []
    for name in ("one","two"):
        path = repo/".project-local/worktrees"/name
        path.parent.mkdir(parents=True,exist_ok=True)
        git("worktree","add","--detach",str(path))
        paths=dev.layout(path,name)
        dev.prepare(paths,task="synthetic runtime lock fixture")
        linked.append((path,paths))
    baseline=repo/".project-local/runs/0123456789/checkpoint/artifacts/storage.json"
    baseline.parent.mkdir(parents=True)
    raw=(json.dumps(storage_report.measure(repo),ensure_ascii=False,indent=2)+"\n").encode()
    baseline.write_bytes(raw)
    descriptor={"schema":portable.CHECKPOINT_SCHEMA,
        "path":baseline.relative_to(repo).as_posix(),"bytes":len(raw),
        "sha256":hashlib.sha256(raw).hexdigest(),"report_schema":json.loads(raw)["schema"],
        "recorded_by":"synthetic fixture","measurement_scope":"synthetic owner"}
    pointer.write_text(json.dumps({"execution_control":{"owner_priority_20261030":{
        "operator_storage_checkpoint":descriptor}}}))
    # The production producer code and real storage pre/post are used in two
    # independent Python processes, each with a different real linked worktree.
    script = r"""
import sys,time
from pathlib import Path
from scripts.release import runtime_growth as growth
source=Path(sys.argv[1]); mode=sys.argv[2]; release=Path(sys.argv[3]); complete=sys.argv[4]=="True"
growth.portable.REPO=source
paths=growth.portable.dev.layout(source,mode)
art=paths["artifacts"]; target=paths["storage_owner"]/".project-local/rt"
context={"paths":paths,"purpose":"synthetic runtime lock","sharing":"shared project runtime",
         "retention_reason":"isolated regression"}
(art/"attempt").touch()
try:
    with growth.batch(target,{},123,context,unknown_output=True):
        # Nested producer must use the outer review without reacquiring the lock.
        with growth.batch(target,{},1,context):
            (art/"nested").touch()
        (art/"entered").touch()
        if mode=="one":
            end=time.monotonic()+12
            while not release.exists():
                if time.monotonic()>end: raise RuntimeError("fixture handshake timeout")
                time.sleep(.03)
            if not complete:
                raise RuntimeError("intentional synthetic producer failure")
            target.mkdir(exist_ok=False)
            (target/"synthetic.txt").write_text("NOT A RUNTIME")
except ValueError as error:
    if "refusing to overwrite an existing runtime root" not in str(error): raise
    (art/"refused").write_text(str(error))
except RuntimeError as error:
    if str(error)!="intentional synthetic producer failure": raise
    (art/"failed").write_text(str(error))
else:
    (art/"completed").touch()
"""
    release=linked[0][1]["artifacts"]/"release"
    one_art=linked[0][1]["artifacts"];two_art=linked[1][1]["artifacts"]
    children=[]
    try:
        for idx,(path,paths) in enumerate(linked):
            proc=subprocess.Popen([sys.executable,"-B","-c",script,str(path),path.name,str(release),str(first_completes)],
                                  cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
            children.append(proc)
            assert _wait(paths["artifacts"]/"attempt"),"child never attempted"
            if idx==0:
                assert _wait(one_art/"entered"),"first real pre failed"
        pre_interleaved=_wait(two_art/"portable-storage-pre.json",1.8)
        release.touch()
        results=[child.communicate(timeout=30) for child in children]
        assert [child.returncode for child in children]==[0,0],results
        assert not pre_interleaved,"second worktree measured shared runtime before first post"
        assert (one_art/"portable-storage-pre.json").is_file()
        assert (one_art/"portable-storage-post.json").is_file()
        assert (one_art/"nested").is_file()
        receipt=json.loads((one_art/"portable-storage-receipt.json").read_text())
        if first_completes:
            assert receipt["copy_outcome"]=="PRODUCER_COMPLETED"
            assert (two_art/"refused").is_file()
            assert not (two_art/"portable-storage-pre.json").exists()
            assert (repo/".project-local/rt/synthetic.txt").read_text()=="NOT A RUNTIME"
        else:
            assert receipt["original_error"]["message"]=="intentional synthetic producer failure"
            assert (one_art/"failed").is_file()
            assert (two_art/"completed").is_file()
            assert (two_art/"nested").is_file()
            assert (two_art/"portable-storage-pre.json").is_file()
            assert (two_art/"portable-storage-post.json").is_file()
            assert not (repo/".project-local/rt").exists()
    finally:
        release.touch(exist_ok=True)
        for child in children:
            if child.poll() is None:
                child.wait(timeout=30)
