"""Protocol-shape tests only, no Mac runtime claim."""
import json, platform, struct, unittest
from unittest.mock import Mock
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
    def test_shutdown_observation_preserves_partial_failure(self):
        v = {"state":"EXIT_OBSERVATION","reason":"CORE_EXIT_OBSERVED","exit_code":0,
             "signal":None,"direct_child_reaped":True,"group_cleanup_result":-1,
             "native_ready":False,"graceful_qualified":False,"pid":12345,"private":"never-log"}
        session = object.__new__(s.Session)
        session.phase = "first"; session.session = "dummy"; session.journal = []
        session.stderr_bytes = 7; session.stderr_complete = True
        session.stderr_thread = Mock(); session.proc = Mock()
        session.proc.wait.return_value = 3
        session.request = Mock(return_value=(202,{"schema":"archeaxis.session-shutdown/v1",
                                                "session_id":"dummy","state":"draining"}))
        session.send, session.event = Mock(), Mock(return_value=v)
        with self.assertRaisesRegex(s.Refused,"SUPERVISOR_EXIT_OBSERVATION"):
            session.shutdown()
        self.assertEqual(session.journal[0]["stage"], "first_shutdown_ack")
        self.assertTrue(session.journal[0]["ack_valid"])
        record = session.journal[1]
        self.assertEqual(record["event"]["group_cleanup_result"], -1)
        self.assertEqual(record["supervisor_returncode_observed"], 3)
        self.assertFalse(record["event_valid"])
        self.assertNotIn("pid", record["event"])
        self.assertNotIn("private", record["event"])
        self.assertEqual(record["supervisor_stderr_bytes"], 7)

    def test_matching_observation_nonzero_supervisor_still_refused(self):
        v = {"state":"EXIT_OBSERVATION","reason":"CORE_EXIT_OBSERVED","exit_code":0,
             "signal":None,"direct_child_reaped":True,"group_cleanup_result":0,
             "native_ready":False,"graceful_qualified":False}
        session = object.__new__(s.Session)
        session.phase = "second"; session.session = "dummy"; session.journal = []
        session.stderr_bytes = 0; session.stderr_complete = True
        session.stderr_thread = Mock(); session.proc = Mock()
        session.proc.wait.return_value = 4
        session.request = Mock(return_value=(202,{"schema":"archeaxis.session-shutdown/v1",
                                                "session_id":"dummy","state":"draining"}))
        session.send, session.event = Mock(), Mock(return_value=v)
        with self.assertRaisesRegex(s.Refused, "^SUPERVISOR_EXIT$"):
            session.shutdown()
        self.assertEqual(session.journal[1]["stage"], "second_shutdown_observation")
        self.assertTrue(session.journal[1]["event_valid"])
        self.assertEqual(session.journal[1]["supervisor_returncode_observed"], 4)

    def test_valid_event_and_zero_supervisor_accepted(self):
        v = {"state":"EXIT_OBSERVATION","reason":"CORE_EXIT_OBSERVED","exit_code":0,
             "signal":None,"direct_child_reaped":True,"group_cleanup_result":1,
             "native_ready":False,"graceful_qualified":False}
        session = object.__new__(s.Session)
        session.phase="first"; session.session="dummy"; session.journal=[]
        session.stderr_bytes=0; session.stderr_complete=True
        session.stderr_thread=Mock(); session.proc=Mock()
        session.proc.wait.return_value=0
        session.request=Mock(return_value=(202,{"schema":"archeaxis.session-shutdown/v1",
                                                "session_id":"dummy","state":"draining"}))
        session.send, session.event = Mock(), Mock(return_value=v)
        session.shutdown()
        self.assertTrue(session.journal[1]["event_valid"])
        self.assertEqual(session.journal[1]["supervisor_returncode_observed"],0)

    def test_missing_event_stays_hold_and_records_returncode(self):
        session=object.__new__(s.Session)
        session.phase="second"; session.session="dummy"; session.journal=[]
        session.stderr_bytes=0; session.stderr_complete=True
        session.proc=Mock(); session.proc.poll.return_value=4
        session.request=Mock(return_value=(202,{"schema":"archeaxis.session-shutdown/v1",
                                                "session_id":"dummy","state":"draining"}))
        session.send=Mock()
        session.event=Mock(side_effect=s.Refused("SUPERVISOR_EVENT_EOF"))
        with self.assertRaisesRegex(s.Refused,"SUPERVISOR_EVENT_EOF"):
            session.shutdown()
        self.assertEqual(session.journal[1]["event_status"],"SUPERVISOR_EVENT_EOF")
        self.assertEqual(session.journal[1]["supervisor_returncode_observed"],4)
        self.assertFalse(session.journal[1]["event_valid"])

    def test_event_fields_only_allowlisted(self):
        v = s.safe_exit_fields({"state":"raw path text","reason":"unexpected private string","secret":"abc",
                                "exit_code":True,"signal":None,"group_cleanup_result":-1})
        self.assertEqual(v["state"],"UNKNOWN")
        self.assertEqual(v["reason"],"UNKNOWN")
        self.assertIsNone(v["exit_code"])
        self.assertNotIn("secret",v)
        self.assertEqual(v["group_cleanup_result"],-1)
        self.assertIn("signal",v["present_fields"])
        self.assertNotIn("direct_child_reaped",v["present_fields"])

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
