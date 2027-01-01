import json, os, subprocess, tempfile, unittest
from unittest.mock import patch
from pathlib import Path
import verify_signed_packaging_receipt as v

class Receipt(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory()
        root=Path(cls.tmp.name)
        private=root/"ephemeral-test-only.pem"
        cls.public=root/"public.pem"
        cls.receipt=root/"receipt.json"
        cls.signature=root/"signature.bin"
        cls.data={"schema":v.SCHEMA,"source_tree":"1"*40,"target":"aarch64-apple-darwin","bundle_identifier":v.PRODUCT,"signing_team":"ABCDEFGHIJ","final_host_sha256":"2"*64,"runtime_manifest_sha256":"3"*64,"final_artifact_sha256":"4"*64}
        cls.original=json.dumps(cls.data).encode()
        cls.receipt.write_bytes(cls.original)
        openssl = v.trusted_system_tool("openssl")
        subprocess.run([openssl,"genpkey","-algorithm","RSA","-pkeyopt","rsa_keygen_bits:2048","-out",str(private)],check=True,capture_output=True)
        subprocess.run([openssl,"pkey","-in",str(private),"-pubout","-out",str(cls.public)],check=True,capture_output=True)
        subprocess.run([openssl,"dgst","-sha256","-sign",str(private),"-out",str(cls.signature),str(cls.receipt)],check=True,capture_output=True)
        private.unlink()
        cls.pin=v.digest(cls.public)
    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()
    def setUp(self):
        self.receipt.write_bytes(self.original)
    def check(self,pin=None):
        return v.verify_detached(self.receipt,self.signature,self.public,pin or self.pin)
    def test_positive_and_immutable_snapshot(self):
        verified=self.check();self.receipt.write_text("{}")
        self.assertEqual(v.validate_receipt(v.decode(verified)),self.data)
    def test_host_tampering(self):
        self.receipt.write_text(json.dumps({**self.data,"final_host_sha256":"5"*64}))
        with self.assertRaisesRegex(v.Refusal,"DETACHED_SIGNATURE_UNCONFIRMED"):self.check()
    def test_manifest_tampering(self):
        self.receipt.write_text(json.dumps({**self.data,"runtime_manifest_sha256":"6"*64}))
        with self.assertRaisesRegex(v.Refusal,"DETACHED_SIGNATURE_UNCONFIRMED"):self.check()
    def test_wrong_key_pin(self):
        with self.assertRaisesRegex(v.Refusal,"APPROVED_KEY_IDENTITY_MISMATCH"):self.check("0"*64)
    def test_legacy_schema(self):
        with self.assertRaisesRegex(v.Refusal,"RECEIPT_SCHEMA"):v.validate_receipt({**self.data,"schema":"archeaxis.macos-final-packaging-receipt/v1"})
    def test_duplicate_key(self):
        with self.assertRaisesRegex(v.Refusal,"DUPLICATE_JSON_FIELD"):v.decode(b'{"schema":"one","schema":"two"}')
    def test_system_tool_ignores_ambient_path(self):
        expected = v.trusted_system_tool("openssl")
        with patch.dict(os.environ, {"PATH": str(Path(self.tmp.name))}):
            self.assertEqual(v.trusted_system_tool("openssl"), expected)

    def test_missing_system_tool_refuses_receipt(self):
        with patch.object(v.shutil, "which", return_value=None):
            with self.assertRaisesRegex(FileNotFoundError, "SYSTEM_TOOL_UNAVAILABLE"):
                v.trusted_system_tool("openssl")
            with self.assertRaisesRegex(v.Refusal, "SIGNATURE_VERIFIER_UNAVAILABLE"):
                self.check()

    def test_system_tool_rejects_unapproved_paths(self):
        with self.assertRaisesRegex(OSError, "SYSTEM_TOOL_NAME_REFUSED"):
            v.trusted_system_tool("not-an-approved-tool")
        with patch.object(v.os, "confstr", return_value="."):
            with self.assertRaisesRegex(OSError, "SYSTEM_TOOL_PATH_UNCONFIRMED"):
                v.trusted_system_tool("openssl")
        directory = Path(self.tmp.name) / "untrusted-tools"
        directory.mkdir(exist_ok=True)
        candidate = directory / "openssl"
        candidate.write_text("not an executable", encoding="utf-8")
        directory.chmod(0o777)
        try:
            with patch.object(v.os, "confstr", return_value=str(directory)), patch.object(v.shutil, "which", return_value=str(candidate)):
                with self.assertRaisesRegex(OSError, "SYSTEM_TOOL_IDENTITY_UNCONFIRMED"):
                    v.trusted_system_tool("openssl")
        finally:
            directory.chmod(0o700)

    def test_nonmac_actual_refusal(self):
        if v.platform.system()=="Darwin":self.skipTest("Linux-only")
        with self.assertRaisesRegex(v.Refusal,"MACOS_ACTUAL_VERIFICATION_UNAVAILABLE"):v.verify_actual(*([None]*9))

if __name__=="__main__":unittest.main()
