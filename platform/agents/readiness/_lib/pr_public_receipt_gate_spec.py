"""Offline tamper, source-identity and fail-closed readiness admission regressions."""
import base64
import datetime as dt
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock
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
        return self.signed_bytes(data)

    def signed_bytes(self, data):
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

    def _verify_uploaded_fixture(self, envelope, *, agent="readiness-security",
                                 raw=None, digest=None, day="2026-12-02", base_sha=BASE):
        # Producer's exact filename contract: digest serialized uploaded envelope
        # bytes (not canonical payload JSON or a reserialization after parsing).
        if raw is None:
            raw = json.dumps(envelope, indent=2).encode()
        if digest is None:
            digest = hashlib.sha256(raw).hexdigest()
        root = f"receipts/{agent}"
        dated = root + "/" + day
        path = dated + "/2026-12-02T00-30-01Z-" + digest + ".json"

        def fake_listing(url):
            if url == gate.API + root + "?recursive=false&limit=1000":
                return [{"type": "directory", "path": dated}]
            if url == gate.API + dated + "?recursive=false&limit=1000":
                return [{"type": "file", "path": path}]
            raise AssertionError("unexpected listing fetch")

        def fake_receipt(url):
            self.assertEqual(url, gate.RAW + path)
            return raw

        with tempfile.TemporaryDirectory() as temp:
            pin = Path(temp) / "pin.json"
            pin.write_text(json.dumps({
                "public_key_b64": base64.b64encode(self.public).decode(),
                "keyid": hashlib.sha256(self.public).hexdigest()[:16]}))
            with mock.patch.object(gate, "PIN", pin):
                return gate.verify(agent, base_sha, fetch=fake_listing,
                                   fetch_receipt_bytes=fake_receipt, now=NOW)

    def test_exact_uploaded_bytes_preserve_both_signed_green_agents(self):
        for agent in gate.AGENTS:
            with self.subTest(agent=agent):
                self.assertEqual(self._verify_uploaded_fixture(
                    self.signed(self.body(agent)), agent=agent),
                    "2026-12-02T00:30:00Z")

    def test_wrong_filename_for_otherwise_authentic_green_receipt_holds(self):
        # Previously authenticate/admit succeeded for this valid signed receipt;
        # changing only its content-addressed filename must now refuse.
        env = self.signed(self.body())
        admitted = gate.authenticate(env, "readiness-security", self.public, NOW)
        gate.admit("readiness-security", admitted, BASE)
        with self.assertRaisesRegex(gate.Hold, "filename digest mismatch"):
            self._verify_uploaded_fixture(env, digest="f" * 64)

    def test_reserialization_does_not_match_exact_uploaded_bytes(self):
        env = self.signed(self.body())
        original = json.dumps(env, indent=2).encode()
        equivalent = json.dumps(env, separators=(",", ":")).encode()
        self.assertEqual(json.loads(original), json.loads(equivalent))
        with self.assertRaisesRegex(gate.Hold, "filename digest mismatch"):
            self._verify_uploaded_fixture(env, raw=equivalent,
                                          digest=hashlib.sha256(original).hexdigest())

    def test_exact_digest_does_not_override_wrong_signer_or_stale_receipt(self):
        env = self.signed(self.body())
        tampered = {**env, "publicKeyB64": base64.b64encode(b"x" * 32).decode()}
        with self.assertRaisesRegex(gate.Hold, "identity or digest mismatch"):
            self._verify_uploaded_fixture(tampered)
        stale = self.signed(self.body(emitted_at_utc="2026-12-01T20:00:00Z"))
        with self.assertRaisesRegex(gate.Hold, "future or expired"):
            self._verify_uploaded_fixture(stale)

    def test_exact_digest_does_not_override_signed_date_base_or_red_inventory(self):
        with self.assertRaisesRegex(gate.Hold, "directory disagrees"):
            self._verify_uploaded_fixture(self.signed(self.body()), day="2026-12-01")
        with self.assertRaisesRegex(gate.Hold, "does not match protected PR base"):
            self._verify_uploaded_fixture(self.signed(self.body()), base_sha="b" * 40)
        payload = self.payload("readiness-security")
        payload["meta_verdict"] = "RED"
        with self.assertRaisesRegex(gate.Hold, "inventory not GREEN"):
            self._verify_uploaded_fixture(self.signed(self.body(payload=payload)))

    def test_raw_receipt_bytes_are_bounded_and_valid_json(self):
        for raw, reason in ((b"x" * (gate.MAX_PUBLIC_BYTES + 1), "oversized"),
                            (b"not-json", "invalid public receipt JSON")):
            with self.subTest(reason=reason), self.assertRaisesRegex(gate.Hold, reason):
                self._verify_uploaded_fixture(None, raw=raw)
        with self.assertRaisesRegex(gate.Hold, "invalid or oversized"):
            gate.fetch_bound_receipt(
                "receipts/readiness-security/2026-12-02/2026-12-02T00-30-01Z-" + "a" * 64 + ".json",
                lambda _: {"wrong_type": True})

    def test_malformed_signed_identities_have_explicit_holds(self):
        for agent, field, key in (("readiness-security", "repos", "repo"),
                                  ("readiness-reliability", "flagships", "flagship")):
            for value in (None, [], {}, "", "  "):
                payload = self.payload(agent)
                row = payload[field][0]
                if value is None:
                    del row[key]
                else:
                    row[key] = value
                env = self.signed(self.body(agent, payload=payload))
                with self.subTest(agent=agent, value=value), self.assertRaises(gate.Hold):
                    self._verify_uploaded_fixture(env, agent=agent)

    def test_non_platform_repos_require_distinct_named_identities(self):
        other = "szl-holdings/other"
        for names in ((None,), ("  ",), ("wrong/owner",), ("szl-holdings/",),
                      (other, other), (other, other.upper())):
            payload = self.payload("readiness-security")
            for name in names:
                payload["repos"].append({**payload["repos"][0], "repo": name})
            payload["repo_count"] = len(payload["repos"])
            with self.subTest(names=names), self.assertRaises(gate.Hold):
                self._verify_uploaded_fixture(self.signed(self.body(payload=payload)))

        payload = self.payload("readiness-security")
        payload["repos"].append({**payload["repos"][0], "repo": other})
        payload["repo_count"] = 2
        self.assertEqual(self._verify_uploaded_fixture(self.signed(self.body(payload=payload))),
                         "2026-12-02T00:30:00Z")

    @staticmethod
    def malformed_json(obj):
        text = json.dumps(obj)
        yield "UTF-16", text.encode("utf-16")
        yield "duplicate member", ('{"meta":{"a":1,"a":2},' + text[1:]).encode()
        for token in ("NaN", "Infinity", "-Infinity", "1e999"):
            yield token, ('{"number":' + token + ',' + text[1:]).encode()

    def test_receipt_and_signed_body_require_unambiguous_utf8_json(self):
        body = self.body()
        for target, obj in (("envelope", self.signed(body)), ("body", body)):
            for case, raw in self.malformed_json(obj):
                with self.subTest(target=target, case=case), self.assertRaises(gate.Hold):
                    if target == "envelope":
                        self._verify_uploaded_fixture(None, raw=raw)
                    else:
                        self._verify_uploaded_fixture(self.signed_bytes(raw))

    def test_invalid_path_never_calls_fetch(self):
        for path in ("../receipt", "receipts/unknown/2026-12-02/" + "a" * 64 + ".json",
                     "receipts/readiness-security/2026-12-02/../../file.json"):
            with self.subTest(path=path), self.assertRaises(gate.Hold):
                gate.fetch_bound_receipt(path, lambda _: self.fail("invalid path fetched"))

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
