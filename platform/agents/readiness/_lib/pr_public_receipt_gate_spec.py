"""Offline tamper, source-identity and fail-closed readiness admission regressions."""
import base64
import datetime as dt
import hashlib
import importlib.util
import json
from pathlib import Path
import unittest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

ROOT = Path(__file__).resolve().parents[4]
SPEC = importlib.util.spec_from_file_location(
    "pr_public_receipt_gate", Path(__file__).with_name("pr_public_receipt_gate.py"))
gate = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(gate)
BASE = "a" * 40
NOW = dt.datetime(2026, 12, 2, 1, tzinfo=dt.timezone.utc)


class ReceiptAdmissionTest(unittest.TestCase):
    def setUp(self):
        self.signer = Ed25519PrivateKey.generate()
        self.public = self.signer.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)

    @staticmethod
    def payload(agent):
        if agent == "readiness-security":
            return {"inventory": {"status": "OBSERVED"}, "meta_verdict": "GREEN",
                    "overall_verdict": "GREEN", "repo_count": 1, "repos": [
                        {"repo": "szl-holdings/platform", "verdict": "GREEN",
                         "evidence_state": "GREEN", "missing_controls": [],
                         "head": {"default_branch": "main", "status": "OBSERVED", "head_sha": BASE}}
                    ]}
        return {"flagships": [
            {"flagship": name, "verdict": "GREEN", "endpoints": {"healthz": {"success_rate": 1.0}}}
            for name in sorted(gate.FLAGSHIPS)]}

    def body(self, agent="readiness-security", **overrides):
        body = {"schema": "szl.readiness.receipt/v1", "agent": agent,
                "emitted_at_utc": "2026-12-02T00:30:00Z", "payload": self.payload(agent)}
        body.update(overrides)
        return body

    def signed(self, body):
        data = json.dumps(body, sort_keys=True, separators=(",", ":")).encode()
        return {"signed": True, "payloadType": "application/vnd.szl.khipu+json",
                "payload": base64.b64encode(data).decode(),
                "payloadSha256": hashlib.sha256(data).hexdigest(),
                "publicKeyB64": base64.b64encode(self.public).decode(),
                "signatures": [{"alg": "ed25519",
                                "keyid": hashlib.sha256(self.public).hexdigest()[:16],
                                "sig": base64.b64encode(self.signer.sign(data)).decode()}]}

    def test_valid_signed_green_both_agents(self):
        for agent in gate.AGENTS:
            with self.subTest(agent=agent):
                body = gate.authenticate(self.signed(self.body(agent)), agent, self.public, NOW)
                gate.admit(agent, body, BASE)

    def test_rejects_unsigned_digest_wrong_signer_tamper_and_wrong_agent(self):
        valid = self.signed(self.body())
        for key, value in (
            ("signed", False),
            ("payloadSha256", "0" * 64),
            ("publicKeyB64", base64.b64encode(b"x" * 32).decode()),
        ):
            with self.subTest(key=key), self.assertRaises(gate.Hold):
                gate.authenticate({**valid, key: value}, "readiness-security", self.public, NOW)
        sig = {**valid["signatures"][0], "sig": base64.b64encode(b"Z" * 64).decode()}
        with self.assertRaises(gate.Hold):
            gate.authenticate({**valid, "signatures": [sig]}, "readiness-security", self.public, NOW)
        with self.assertRaises(gate.Hold):
            gate.authenticate(valid, "readiness-reliability", self.public, NOW)

    def test_rejects_expired_future_and_malformed_observations(self):
        for timestamp in ("2026-12-01T20:00:00Z", "2026-12-02T01:00:01Z", "bogus"):
            with self.subTest(timestamp=timestamp), self.assertRaises(gate.Hold):
                gate.authenticate(self.signed(self.body(emitted_at_utc=timestamp)),
                                  "readiness-security", self.public, NOW)

    def test_security_red_skipped_missing_source_and_incomplete_inventory(self):
        for case in ("red", "skipped", "missing", "wrong-sha", "incomplete", "bad-count"):
            payload = self.payload("readiness-security")
            row = payload["repos"][0]
            if case == "red": payload["meta_verdict"] = "RED"
            if case == "skipped": row["verdict"] = "SKIPPED"
            if case == "missing": row["missing_controls"] = ["cosign:MISSING_SIGNATURE"]
            if case == "wrong-sha": row["head"]["head_sha"] = "b" * 40
            if case == "incomplete": payload["inventory"] = {"status": "READ_FAILED"}
            if case == "bad-count": payload["repo_count"] = 2
            with self.subTest(case=case), self.assertRaises(gate.Hold):
                gate.admit("readiness-security", self.body(payload=payload), BASE)

    def test_reliability_red_skipped_missing_and_empty(self):
        for case in ("red", "skipped", "missing", "empty"):
            payload = self.payload("readiness-reliability")
            if case == "red": payload["flagships"][0]["verdict"] = "RED"
            if case == "skipped": payload["flagships"][0]["verdict"] = "SKIPPED"
            if case == "missing": payload["flagships"].pop()
            if case == "empty": payload["flagships"][0]["endpoints"] = {}
            with self.subTest(case=case), self.assertRaises(gate.Hold):
                gate.admit("readiness-reliability",
                           self.body("readiness-reliability", payload=payload), BASE)

    def test_incomplete_public_listing_never_becomes_success(self):
        for listing in ([], {}, [{"type": "directory", "path": "../escape"}], [None] * 1000):
            with self.assertRaises(gate.Hold):
                gate.latest_receipt_path("readiness-security", lambda _: listing)

    def test_latest_receipt_is_dated_and_content_addressed(self):
        day = "receipts/readiness-security/2026-12-02"
        new = day + "/2026-12-02T01-00-00Z-" + "f" * 64 + ".json"
        old = day + "/2026-12-02T00-00-00Z-" + "a" * 64 + ".json"
        def fetch(url):
            if "readiness-security?" in url:
                return [{"type": "directory", "path": day}]
            return [{"type": "file", "path": old}, {"type": "file", "path": new}]
        self.assertEqual(gate.latest_receipt_path("readiness-security", fetch), new)

    def test_github_pr_jobs_are_read_only_and_named_exactly(self):
        text = (ROOT / ".github/workflows/readiness-pr-admission.yml").read_text()
        self.assertIn("on:\n  pull_request:\n", text)
        self.assertIn("permissions:\n  contents: read\n", text)
        for job in ("Flagship health state-machine contract", "READINESS-RELIABILITY",
                    "READINESS-SECURITY"):
            self.assertEqual(text.count("    name: " + job + "\n"), 1)
        for prohibited in ("secrets.", "HF_TOKEN", "KHIPU_SIGNING_KEY_B64", "id-token: write",
                           "actions: write", "pull_request_target", "--mutate-issues"):
            self.assertNotIn(prohibited, text)
        self.assertIn("persist-credentials: false", text)
        old = (ROOT / ".github/workflows/warm-flagships.yml").read_text()
        self.assertNotIn("name: Flagship health state-machine contract", old)
        self.assertIn("pull_request:", old)
        self.assertIn("paths:", old)


if __name__ == "__main__":
    unittest.main(verbosity=2)
