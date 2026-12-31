"""Verify exact one-run source identity without printing any environment secrets."""
import hashlib,json,pathlib,subprocess,os,tempfile
base="8d8ecf9939a98e87794ddfd5fcd400830f5403c9"
tree="26ec4a11f8d2077f5fcbca6e90702f8c1481801e"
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
print(json.dumps({"diagnostic_sha":git("rev-parse","HEAD"),"source_sha":base,"source_tree":tree,"product":"0.1.0 beta unreleased","scope":"isolated diagnostic, no release"}))
