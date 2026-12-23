"""Actual linked runtime staging path boundary; only a tiny synthetic interpreter."""
import hashlib
import json
import subprocess
from pathlib import Path

import pytest

from scripts.release import runtime_growth as growth
from scripts.runtime import dev, storage_report
from desktop.scripts.stage_runtime import stage_runtime


def test_linked_runtime_stage_only_accepts_exact_reviewed_outer_destination(tmp_path, monkeypatch):
    for name in ("ARCHEAXIS_DEV_ROOT","ARCHEAXIS_RUN_ROOT","ARCHEAXIS_WORKTREE_ROOT",
                 "ARCHEAXIS_SOURCE_OWNER","ARCHEAXIS_STORAGE_OWNER"):
        monkeypatch.delenv(name,raising=False)
    repo=tmp_path/"repo";repo.mkdir()
    def git(*args):
        subprocess.run(["git","-C",str(repo),*args],check=True,capture_output=True)
    git("init","-q");git("config","user.email","fixture@example.invalid");git("config","user.name","fixture")
    pointer=repo/"docs/current/AAOS-ACTIVE-EXECUTION.json";pointer.parent.mkdir(parents=True)
    pointer.write_text("{}");(repo/".gitignore").write_text(".project-local/\n")
    git("add",".gitignore","docs/current/AAOS-ACTIVE-EXECUTION.json");git("commit","-qm","fixture")
    linked=repo/".project-local/worktrees/linked";linked.parent.mkdir(parents=True)
    git("worktree","add","--detach",str(linked))
    paths=dev.layout(linked,"runtime-stage");dev.prepare(paths,task="synthetic path boundary")
    baseline=repo/".project-local/runs/0123456789/checkpoint/artifacts/footprint.json"
    baseline.parent.mkdir(parents=True)
    raw=(json.dumps(storage_report.measure(repo),ensure_ascii=False,indent=2)+"\n").encode()
    baseline.write_bytes(raw)
    descriptor={"schema":growth.portable.CHECKPOINT_SCHEMA,"path":baseline.relative_to(repo).as_posix(),
        "bytes":len(raw),"sha256":hashlib.sha256(raw).hexdigest(),"report_schema":json.loads(raw)["schema"],
        "recorded_by":"fixture","measurement_scope":"synthetic owner"}
    pointer.write_text(json.dumps({"execution_control":{"owner_priority_20261030":{
        "operator_storage_checkpoint":descriptor}}}))
    monkeypatch.setattr(growth.portable,"REPO",linked)
    donor=tmp_path/"synthetic-python";donor.mkdir(); fake=donor/"python.exe";fake.write_bytes(b"NOT AN EXECUTABLE")
    monkeypatch.setattr(growth.sys,"base_prefix",str(donor))
    target=repo/".project-local/rt"; foreign=paths["artifacts"]/"unreviewed"
    with pytest.raises(RuntimeError,match="destination must stay"):
        stage_runtime(repository=linked,destination=target)
    assert not target.exists()
    context={"paths":paths,"purpose":"synthetic staging","sharing":"owner","retention_reason":"regression"}
    inputs={fake:growth.row(fake)}
    with growth.batch(target,inputs,123,context,unknown_output=True):
        target.mkdir(exist_ok=False)
        with pytest.raises(RuntimeError,match="destination must stay"):
            stage_runtime(repository=linked,destination=foreign)
        assert not foreign.exists()
        staged=stage_runtime(repository=linked,destination=target,_backend_in_place=True)
        assert staged==target/"runtime/python.exe"
        assert staged.read_bytes()==fake.read_bytes()
    assert (paths["artifacts"]/"portable-storage-receipt.json").is_file()
    assert staged.stat().st_nlink==1
