"""Independent Mac packaging receipt verification; no signing or release authority."""
import argparse, hashlib, json, os, platform, re, shutil, stat, subprocess, sys, tempfile
from pathlib import Path

SCHEMA = "archeaxis.macos-final-packaging-receipt/v2"
PRODUCT = "com.archeaxis.workspace"
HEX = re.compile(r"^[0-9a-f]{64}$")
OID = re.compile(r"^[0-9a-f]{40}$")
TEAM = re.compile(r"^[A-Z0-9]{10}$")
TARGETS = {"aarch64-apple-darwin": "arm64", "x86_64-apple-darwin": "x86_64"}

class Refusal(ValueError):
    pass

def require(condition, code):
    if not condition:
        raise Refusal(code)

def trusted_system_tool(name):
    """Resolve only OS-default system tools, never the caller PATH or a stage.

    Keep the absolute-path trust boundary of the former fixed tool locations:
    both the selected path and its real target must be protected by root-owned
    directories, and the resolved executable must live in the OS default path.
    Retain the selected basename when invoking Apple tool wrappers.
    """
    if name not in {"openssl", "codesign", "lipo"}:
        raise OSError("SYSTEM_TOOL_NAME_REFUSED")
    if os.name != "posix":
        raise OSError("SYSTEM_TOOL_PATH_UNAVAILABLE")
    try:
        search_path = os.confstr("CS_PATH")
    except (AttributeError, OSError, ValueError):
        raise OSError("SYSTEM_TOOL_PATH_UNAVAILABLE") from None
    directories = [Path(entry) for entry in search_path.split(os.pathsep)] if search_path else []
    if not directories or any(not directory.is_absolute() for directory in directories):
        raise OSError("SYSTEM_TOOL_PATH_UNCONFIRMED")
    selected = shutil.which(name, path=search_path)
    if selected is None:
        raise FileNotFoundError("SYSTEM_TOOL_UNAVAILABLE")
    path = Path(selected)
    if not path.is_absolute():
        raise OSError("SYSTEM_TOOL_PATH_UNCONFIRMED")
    actual = path.resolve(strict=True)
    default_roots = {directory.resolve(strict=True) for directory in directories if directory.is_dir()}
    if actual.parent not in default_roots or not stat.S_ISREG(actual.stat().st_mode) or path.lstat().st_uid != 0:
        raise OSError("SYSTEM_TOOL_IDENTITY_UNCONFIRMED")
    for member in (actual, *actual.parents, *path.parents):
        info = member.stat()
        if info.st_uid != 0 or info.st_mode & (stat.S_IWGRP | stat.S_IWOTH):
            raise OSError("SYSTEM_TOOL_IDENTITY_UNCONFIRMED")
    return str(path)


def sha256_bytes(value):
    return hashlib.sha256(value).hexdigest()

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for part in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(part)
    return h.hexdigest()

def bounded_bytes(path, limit):
    require(path.is_file() and not path.is_symlink(), "INPUT_NOT_REGULAR")
    with path.open("rb") as stream:
        value = stream.read(limit + 1)
    require(0 < len(value) <= limit, "INPUT_SIZE_REFUSED")
    return value

def unique_object(pairs):
    out = {}
    for key, value in pairs:
        require(key not in out, "DUPLICATE_JSON_FIELD")
        out[key] = value
    return out

def decode(value):
    try:
        return json.loads(value, object_pairs_hook=unique_object)
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise Refusal("INVALID_JSON")

def valid_id(value, pattern):
    return isinstance(value, str) and pattern.fullmatch(value) is not None

def validate_receipt(data):
    fields = {"schema", "source_tree", "target", "bundle_identifier", "signing_team", "final_host_sha256", "runtime_manifest_sha256", "final_artifact_sha256"}
    require(type(data) is dict and set(data) == fields and data["schema"] == SCHEMA, "RECEIPT_SCHEMA")
    require(valid_id(data["source_tree"], OID), "SOURCE_TREE")
    require(isinstance(data["target"], str) and data["target"] in TARGETS and data["bundle_identifier"] == PRODUCT and valid_id(data["signing_team"], TEAM), "RECEIPT_PRODUCT_IDENTITY")
    require(all(valid_id(data[k], HEX) for k in ("final_host_sha256", "runtime_manifest_sha256", "final_artifact_sha256")), "RECEIPT_DIGEST")
    return data

def verify_detached(receipt, signature, public_key, approved_key_sha256):
    require(valid_id(approved_key_sha256, HEX), "APPROVED_KEY_IDENTITY_REQUIRED")
    snapshots = [bounded_bytes(p, 16384) for p in (receipt, signature, public_key)]
    receipt_bytes, _, pem = snapshots
    require(sha256_bytes(pem) == approved_key_sha256, "APPROVED_KEY_IDENTITY_MISMATCH")
    require(pem.startswith(b"-----BEGIN PUBLIC KEY-----") and b"PRIVATE KEY" not in pem, "PUBLIC_KEY_REQUIRED")
    # No reopening of external mutable inputs. Verify and return exactly the
    # signed snapshot. Only copied public key, detached signature and receipt
    # enter this temporary private directory.
    with tempfile.TemporaryDirectory(prefix="aaos-receipt-") as tmp:
        root = Path(tmp)
        paths = [root / "receipt", root / "signature", root / "public-key"]
        for path, value in zip(paths, snapshots):
            path.write_bytes(value)
        try:
            result = subprocess.run([trusted_system_tool("openssl"), "dgst", "-sha256", "-verify", str(paths[2]), "-signature", str(paths[1]), str(paths[0])], capture_output=True, timeout=30)
        except (OSError, subprocess.SubprocessError):
            raise Refusal("SIGNATURE_VERIFIER_UNAVAILABLE")
        require(result.returncode == 0, "DETACHED_SIGNATURE_UNCONFIRMED")
    return receipt_bytes

def exact_member(root, relative):
    require(root.is_absolute() and root.resolve(strict=True) == root, "BUNDLE_ROOT_UNCONFIRMED")
    path = root
    for name in relative.split("/"):
        path = path / name
        require(not path.is_symlink(), "REQUIRED_MEMBER_LINK")
    require(path.is_file() and path.stat().st_size > 0, "REQUIRED_MEMBER_UNAVAILABLE")
    return path

def verify_bundle_identity(bundle, expected_team):
    require(platform.system() == "Darwin", "MACOS_ACTUAL_VERIFICATION_UNAVAILABLE")
    verification = subprocess.run([trusted_system_tool("codesign"), "--verify", "--deep", "--strict", str(bundle)], capture_output=True, timeout=120)
    require(verification.returncode == 0, "BUNDLE_SIGNATURE_UNCONFIRMED")
    metadata = subprocess.run([trusted_system_tool("codesign"), "-dv", "--verbose=4", str(bundle)], capture_output=True, text=True, timeout=30)
    lines = metadata.stderr.splitlines()
    require(metadata.returncode == 0 and "TeamIdentifier=" + expected_team in lines and "Identifier=" + PRODUCT in lines, "BUNDLE_SIGNING_IDENTITY_UNCONFIRMED")

def verify_actual(bundle, artifact, receipt, signature, public_key, approved_key_sha256, expected_tree, expected_team, expected_target):
    require(platform.system() == "Darwin", "MACOS_ACTUAL_VERIFICATION_UNAVAILABLE")
    data = validate_receipt(decode(verify_detached(receipt, signature, public_key, approved_key_sha256)))
    require((data["source_tree"], data["signing_team"], data["target"]) == (expected_tree, expected_team, expected_target), "APPROVED_RELEASE_SCOPE_MISMATCH")
    require(bundle.suffix == ".app" and bundle.is_dir() and not bundle.is_symlink(), "BUNDLE_ROOT_UNCONFIRMED")
    verify_bundle_identity(bundle, expected_team)
    host = exact_member(bundle, "Contents/MacOS/ArcheAxis")
    manifest = exact_member(bundle, "Contents/Resources/backend-runtime-manifest.json")
    manifest_bytes = bounded_bytes(manifest, 16 * 1024 * 1024)
    runtime = decode(manifest_bytes)
    require(type(runtime) is dict and set(runtime) == {"schema", "files"} and runtime["schema"] == "archeaxis.macos-backend-runtime/v2" and type(runtime["files"]) is dict and bool(runtime["files"]), "RUNTIME_SEAL_V2_REQUIRED")
    require("MacOS/ArcheAxis" not in runtime["files"] and "Resources/backend-runtime-manifest.json" not in runtime["files"], "CIRCULAR_RUNTIME_SEAL")
    arches = subprocess.check_output([trusted_system_tool("lipo"), "-archs", str(host)], text=True, timeout=30).split()
    require(TARGETS[expected_target] in arches, "FINAL_HOST_ARCH_MISMATCH")
    require(artifact.is_file() and not artifact.is_symlink(), "FINAL_ARTIFACT_UNAVAILABLE")
    actual = (digest(host), sha256_bytes(manifest_bytes), digest(artifact))
    expected = tuple(data[k] for k in ("final_host_sha256", "runtime_manifest_sha256", "final_artifact_sha256"))
    require(actual == expected, "FINAL_ARTIFACT_RECEIPT_MISMATCH")
    verify_bundle_identity(bundle, expected_team)
    require(actual == (digest(host), digest(manifest), digest(artifact)), "FINAL_ARTIFACT_CHANGED_DURING_VERIFICATION")
    return {"status": "SIGNED_RECEIPT_IDENTITY_VERIFIED_ONLY", "source_tree": expected_tree, "target": expected_target, "release": "HOLD_SEPARATE_ARTIFACT_AND_NATIVE_VALIDATION_REQUIRED"}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    for field in ("bundle", "artifact", "receipt", "signature", "public-key"):
        p.add_argument("--" + field, type=Path, required=True)
    for field in ("approved-key-sha256", "expected-source-tree", "expected-team", "expected-target"):
        p.add_argument("--" + field, required=True)
    a = p.parse_args()
    try:
        result = verify_actual(a.bundle, a.artifact, a.receipt, a.signature, a.public_key, a.approved_key_sha256, a.expected_source_tree, a.expected_team, a.expected_target)
    except (Refusal, ValueError, OSError, subprocess.SubprocessError, TypeError) as e:
        print(json.dumps({"status": "HOLD", "reason": str(e) if isinstance(e, Refusal) else type(e).__name__}))
        return 2
    print(json.dumps(result))
    return 0

if __name__ == "__main__":
    sys.exit(main())
