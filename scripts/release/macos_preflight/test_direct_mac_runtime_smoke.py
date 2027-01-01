"""Protocol-shape tests only, no Mac runtime claim."""
import json, platform, struct, unittest
from pathlib import Path
import direct_mac_runtime_smoke as s

class Contract(unittest.TestCase):
    def test_frame(self):
        data = {"launch_token": "a" * 64}
        raw = s.frame(data)
        self.assertEqual(struct.unpack(">I", raw[:4])[0], len(raw) - 4)
        self.assertEqual(json.loads(raw[4:]), data)
    def test_oversize(self):
        with self.assertRaisesRegex(s.Refused, "LAUNCH_FRAME_SIZE"):
            s.frame({"x": "y" * 65536})
    def test_exit(self):
        v = {"state":"EXIT_OBSERVATION","reason":"CORE_EXIT_OBSERVED","exit_code":0,
             "signal":None,"direct_child_reaped":True,"group_cleanup_result":1,
             "native_ready":False,"graceful_qualified":False}
        self.assertTrue(s.exit_valid(v))
        for key, value in (("reason","HOST_LEASE_LOST"),("direct_child_reaped",False),
                           ("exit_code",4),("signal",9),("group_cleanup_result",-1)):
            self.assertFalse(s.exit_valid({**v,key:value}))
    def test_loopback_only_before_io(self):
        for base in ("https://127.0.0.1:1","http://localhost:1","http://example.invalid:1",
                     "http://user@127.0.0.1:1"):
            with self.assertRaisesRegex(s.Refused, "LOOPBACK_ONLY"):
                s.call(base,"GET","/api/v1/test",None)
    def test_fixtures(self):
        text, canvas = s.fixtures()
        self.assertIn(text[2], text[1].decode())
        self.assertIn(canvas[2], json.loads(canvas[1])["nodes"][0]["text"])
    @unittest.skipIf(platform.system()=="Darwin","only non-Mac refusal")
    def test_non_mac_refuses(self):
        with self.assertRaisesRegex(s.Refused,"NATIVE_INTEL_CPYTHON312_REQUIRED"):
            s.run(*(Path("/nonexistent") for _ in range(4)))

if __name__ == "__main__":
    unittest.main()
