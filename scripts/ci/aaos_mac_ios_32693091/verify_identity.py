"""Verify exact one-run source identity without printing any environment secrets."""
import hashlib,json,pathlib,subprocess,os,tempfile
base="2575239990cdbd8532dc3d5d225494b71cb80b92"
tree="2188552a1c6b3b37adaf45654941a9e603f46f81"
p="scripts/ci/aaos_mac_ios_32693091/"
expected={".github/workflows/aaos-mac-ios-diagnostic-32693091.yml", *(p+n for n in ("fixture.mjs","safari_simulator.py","verify_identity.py","run_simulators.py","compile_host_only.py"))}
def git(*args):return subprocess.check_output(["git",*args],text=True).strip()
# The GitData API may assign different commit metadata while preserving the
# exact authorized production tree. Independently strip only these six
# diagnostic files in a private temporary index and verify the entire tree.
assert all(git("ls-files","--",name)==name for name in expected)
with tempfile.TemporaryDirectory() as tmp:
    e=dict(os.environ,GIT_INDEX_FILE=str(pathlib.Path(tmp)/"index"))
    subprocess.run(["git","read-tree","HEAD"],check=True,env=e)
    subprocess.run(["git","update-index","--force-remove","--",*sorted(expected)],check=True,env=e)
    actual=subprocess.check_output(["git","write-tree"],text=True,env=e).strip()
    assert actual==tree,(actual,tree)
assert git("status","--porcelain","--untracked-files=no")==""
m=json.loads(pathlib.Path("app/release-manifest.json").read_text())
assert m["product"]["version"]=="0.1.0"
assert m["release"]=={"status":"unreleased","channel":"beta","public":False}
assert m["dependency_lock"]["digest"]==hashlib.sha256(pathlib.Path("uv.lock").read_bytes()).hexdigest()
print(json.dumps({"diagnostic_sha":git("rev-parse","HEAD"),"source_base_sha":base,"source_tree":tree,"product":"0.1.0 beta unreleased","scope":"isolated diagnostic, no release"}))
