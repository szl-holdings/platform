"""receipt-digest renderer regressions: golden vectors and fail-closed cases.

The renderer is the EVOLVE US row-21 read-only receipt digest tool. These tests
pin, offline and stdlib-only:
- the golden verification vectors (fixture envelope -> exact digest text),
- the auditor content contract (identity, subject, decision, timestamps,
  verification references, explicit UNVERIFIED wording),
- fail-closed refusal of every malformed-receipt class with a bounded reason,
- that the renderer verifies no signature and writes no file.
"""
from __future__ import annotations

import base64
import hashlib
import importlib.util
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

DIGEST_DIR = Path(__file__).resolve().parent.parent / "receipt-digest"
FIXTURES = DIGEST_DIR / "fixtures"
SPEC = importlib.util.spec_from_file_location("readiness_receipt_digest_renderer", DIGEST_DIR / "renderer.py")
renderer = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(renderer)


def _canonical(obj) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()


def _envelope(body: dict) -> dict:
    body_bytes = _canonical(body)
    return {
        "payloadType": renderer.ENVELOPE_PAYLOAD_TYPE,
        "payload": base64.b64encode(body_bytes).decode(),
        "payloadSha256": hashlib.sha256(body_bytes).hexdigest(),
        "signatures": [],
        "signed": False,
    }


def _body(payload: dict | None = None, **overrides) -> dict:
    body = {
        "schema": renderer.RECEIPT_SCHEMA,
        "agent": "readiness-reliability",
        "doctrine": {"version": "v11", "numbers": "749/14/163"},
        "emitted_at_utc": "2026-12-26T17:06:01Z",
        "payload": payload if payload is not None else {"flagships": []},
    }
    body.update(overrides)
    return body


def _signed_envelope(body: dict) -> dict:
    envelope = _envelope(body)
    envelope["signatures"] = [{
        "keyid": "0123456789abcdef",
        "sig": base64.b64encode(b"synthetic-signature-bytes").decode(),
        "alg": "ed25519",
    }]
    envelope["signed"] = True
    envelope["publicKeyB64"] = base64.b64encode(b"synthetic-public-key-bytes").decode()
    return envelope


class GoldenVectorTests(unittest.TestCase):
    """The golden verification vectors: exact digest text for fixture receipts."""

    CASES = (
        "readiness_reliability_fixture",
        "readiness_security_hold_fixture",
    )

    def test_fixture_digests_match_the_golden_vectors(self) -> None:
        for name in self.CASES:
            with self.subTest(fixture=name):
                receipt = (FIXTURES / f"{name}.json").read_bytes()
                expected = (FIXTURES / f"{name}.expected.txt").read_text(encoding="utf-8")
                self.assertEqual(renderer.render_receipt_bytes(receipt), expected)

    def test_fixtures_are_honest_unsigned_envelopes(self) -> None:
        for name in self.CASES:
            with self.subTest(fixture=name):
                envelope = json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))
                self.assertIs(envelope["signed"], False)
                self.assertEqual(envelope["signatures"], [])
                self.assertEqual(envelope["payloadType"], renderer.ENVELOPE_PAYLOAD_TYPE)
                payload_bytes = base64.b64decode(envelope["payload"], validate=True)
                self.assertEqual(
                    hashlib.sha256(payload_bytes).hexdigest(), envelope["payloadSha256"])
                body = json.loads(payload_bytes)
                self.assertEqual(body["schema"], renderer.RECEIPT_SCHEMA)

    def test_digest_matches_itself_from_pretty_printed_bytes(self) -> None:
        """Formatting the envelope differently must not change the digest."""
        envelope = json.loads((FIXTURES / "readiness_reliability_fixture.json").read_text())
        expected = (FIXTURES / "readiness_reliability_fixture.expected.txt").read_text()
        reformatted = json.dumps(envelope, indent=4, sort_keys=True).encode()
        self.assertEqual(renderer.render_receipt_bytes(reformatted), expected)


class AuditorContentTests(unittest.TestCase):
    """The digest must carry identity, subject, decision, timestamps and
    verification references, and must never claim verification."""

    def setUp(self) -> None:
        receipt = (FIXTURES / "readiness_security_hold_fixture.json").read_bytes()
        self.digest = renderer.render_receipt_bytes(receipt)
        self.lines = self.digest.splitlines()

    def test_header_declares_read_only_and_unverified(self) -> None:
        self.assertIn("this digest verifies nothing", self.lines[1])
        self.assertIn("UNVERIFIED here", self.digest)

    def test_identity_section(self) -> None:
        self.assertIn("  agent:          readiness-security", self.lines)
        self.assertIn(f"  receipt schema: {renderer.RECEIPT_SCHEMA}", self.lines)
        self.assertIn("  doctrine:       v11 (749/14/163)", self.lines)

    def test_timestamps_section(self) -> None:
        self.assertIn("  emitted_at_utc: 2026-12-25T22:38:11Z", self.lines)

    def test_verification_references_section(self) -> None:
        self.assertIn(f"  payloadType:    {renderer.ENVELOPE_PAYLOAD_TYPE}", self.lines)
        self.assertIn("(recomputed over payload bytes: match)", self.digest)
        self.assertIn("(honest unsigned envelope)", self.digest)
        self.assertIn("fleet key pin:  platform/agents/readiness/_lib/fleet_signer.json",
                      self.digest)
        self.assertIn("readiness-audit-rift (peer verification)", self.digest)
        self.assertIn("the readiness-pr-admission gate", self.digest)

    def test_subject_and_decision_section(self) -> None:
        self.assertIn("  overall_verdict: AMBER", self.lines)
        self.assertIn("  meta_verdict: RED", self.lines)
        self.assertIn("  repos observed: 4 (AMBER 2, GREEN 2)", self.lines)
        self.assertIn("repo szl-holdings/platform: AMBER [evidence_state HOLD]", self.digest)
        self.assertIn("workflow:sbom:RUN_LIST_LIMIT_REACHED", self.digest)

    def test_no_line_is_oversized_or_controlled(self) -> None:
        for line in self.lines:
            self.assertLessEqual(len(line), 300)
            self.assertEqual(line, "".join(ch for ch in line if ch.isprintable()))


class SignedClaimTests(unittest.TestCase):
    def test_signed_envelope_renders_claims_as_claims(self) -> None:
        digest = renderer.render_digest(_signed_envelope(_body()))
        self.assertIn("signed:         true  [claim only]", digest)
        self.assertIn("signature:      alg=ed25519 keyid=0123456789abcdef  [claim only]", digest)
        self.assertIn("(claimed signer key; untrusted)", digest)
        self.assertIn("UNVERIFIED here", digest)
        self.assertIn("this digest verifies nothing", digest)

    def test_public_key_prefix_is_bounded(self) -> None:
        digest = renderer.render_digest(_signed_envelope(_body()))
        for line in digest.splitlines():
            if line.strip().startswith("publicKeyB64:"):
                self.assertLessEqual(len(line), 120)


class FailClosedTests(unittest.TestCase):
    """Every malformed-receipt class is refused with one bounded reason."""

    def assert_refused(self, envelope, reason: str) -> None:
        with self.subTest(reason=reason):
            error = renderer.digest_error(envelope)
            self.assertEqual(error, reason)
            with self.assertRaises(renderer.ReceiptDigestError) as raised:
                renderer.render_digest(envelope)
            self.assertEqual(str(raised.exception), reason)
            self.assertLessEqual(len(reason), 160)

    def test_envelope_shape_failures(self) -> None:
        self.assert_refused([], "receipt envelope is not a JSON object")
        self.assert_refused("text", "receipt envelope is not a JSON object")
        self.assert_refused({}, "missing payloadType")
        self.assert_refused(
            {"payloadType": "application/vnd.other+json"},
            "unsupported payloadType application/vnd.other+json")
        self.assert_refused(
            {"payloadType": renderer.ENVELOPE_PAYLOAD_TYPE}, "missing payload")
        self.assert_refused(
            {"payloadType": renderer.ENVELOPE_PAYLOAD_TYPE, "payload": 7},
            "missing payload")
        self.assert_refused(
            {"payloadType": renderer.ENVELOPE_PAYLOAD_TYPE, "payload": "!!!"},
            "payload is not valid base64")
        empty_payload = dict.fromkeys(
            ("payloadType",), renderer.ENVELOPE_PAYLOAD_TYPE)
        empty_payload["payload"] = base64.b64encode(b"").decode()
        self.assert_refused(empty_payload, "missing payload")

    def test_digest_claim_failures(self) -> None:
        good = _envelope(_body())
        no_claim = dict(good)
        no_claim.pop("payloadSha256")
        self.assert_refused(no_claim, "payloadSha256 claim is missing or malformed")
        tampered = dict(good)
        tampered["payloadSha256"] = "0" * 64
        self.assert_refused(
            tampered,
            "payload digest mismatch (envelope claim does not match payload bytes)")

    def test_body_failures(self) -> None:
        def with_payload_bytes(raw: bytes, **envelope_overrides) -> dict:
            envelope = {
                "payloadType": renderer.ENVELOPE_PAYLOAD_TYPE,
                "payload": base64.b64encode(raw).decode(),
                "payloadSha256": hashlib.sha256(raw).hexdigest(),
                "signatures": [],
                "signed": False,
            }
            envelope.update(envelope_overrides)
            return envelope

        self.assert_refused(with_payload_bytes(b"\xff\xfe{}"), "payload is not UTF-8")
        self.assert_refused(with_payload_bytes(b"not json"),
                            "payload is not canonical-decodable JSON")
        self.assert_refused(with_payload_bytes(b"[]"), "payload is not a JSON object")
        self.assert_refused(with_payload_bytes(b'{"schema":"other/v1"}'),
                            "unsupported receipt schema other/v1")
        self.assert_refused(with_payload_bytes(b'{"schema":"x"}'),
                            "unsupported receipt schema x")
        self.assert_refused(
            with_payload_bytes(_canonical({"schema": renderer.RECEIPT_SCHEMA})),
            "receipt agent is missing or malformed")
        self.assert_refused(
            with_payload_bytes(_canonical({
                "schema": renderer.RECEIPT_SCHEMA, "agent": "a\x01b",
                "emitted_at_utc": "2026-12-26T17:06:01Z"})),
            "receipt agent is missing or malformed")
        self.assert_refused(
            with_payload_bytes(_canonical({
                "schema": renderer.RECEIPT_SCHEMA, "agent": "readiness-reliability"})),
            "receipt timestamp is missing")
        self.assert_refused(
            with_payload_bytes(_canonical({
                "schema": renderer.RECEIPT_SCHEMA, "agent": "readiness-reliability",
                "emitted_at_utc": "2026-12-26 17:06:01"})),
            "receipt timestamp is malformed")
        self.assert_refused(
            with_payload_bytes(b'{"schema":"a","schema":"b"}'),
            "payload is not canonical-decodable JSON")
        self.assert_refused(
            with_payload_bytes(b'{"schema":NaN}'),
            "payload is not canonical-decodable JSON")

    def test_signature_claim_failures(self) -> None:
        signed = _signed_envelope(_body())
        signed["signatures"] = []
        self.assert_refused(signed, "signed claim has no single signature entry")
        bad_alg = _signed_envelope(_body())
        bad_alg["signatures"][0]["alg"] = "rsa-2048"
        self.assert_refused(bad_alg, "unsupported signature algorithm rsa-2048")
        no_sig = _signed_envelope(_body())
        no_sig["signatures"][0].pop("sig")
        self.assert_refused(no_sig, "signature value claim is missing")
        no_keyid = _signed_envelope(_body())
        no_keyid["signatures"][0].pop("keyid")
        self.assert_refused(no_keyid, "signature keyid claim is missing")
        no_public = _signed_envelope(_body())
        no_public.pop("publicKeyB64")
        self.assert_refused(no_public, "public key claim is missing")
        str_signed = _envelope(_body())
        str_signed["signed"] = "true"
        self.assert_refused(str_signed, "signed claim is not a boolean")
        inconsistent = _envelope(_body())
        inconsistent["signatures"] = [{"sig": "AAAA", "alg": "ed25519", "keyid": "x"}]
        self.assert_refused(
            inconsistent,
            "inconsistent signature claim (unsigned envelope carries signatures)")
        not_list = _envelope(_body())
        not_list["signatures"] = "none"
        self.assert_refused(not_list, "signatures claim is not a list")

    def test_file_level_failures(self) -> None:
        for raw, reason in ((b"\x00\xff\xfe", "receipt file is not UTF-8"),
                            (b"just text", "receipt file is not JSON"),
                            (b"[1, 2, 3]", "receipt envelope is not a JSON object")):
            with self.subTest(raw=raw):
                with self.assertRaises(renderer.ReceiptDigestError) as raised:
                    renderer.render_receipt_bytes(raw)
                self.assertEqual(str(raised.exception), reason)


class RendererSafetyTests(unittest.TestCase):
    def test_renderer_performs_no_cryptography(self) -> None:
        source = (DIGEST_DIR / "renderer.py").read_text(encoding="utf-8")
        for banned in ("nacl", "SigningKey", "VerifyKey", "cryptography", "openssl"):
            self.assertNotIn(banned, source)

    def test_rendering_is_deterministic(self) -> None:
        envelope = json.loads((FIXTURES / "readiness_reliability_fixture.json").read_text())
        self.assertEqual(renderer.render_digest(envelope), renderer.render_digest(envelope))

    def test_cli_writes_no_file(self) -> None:
        fixture = FIXTURES / "readiness_reliability_fixture.json"
        with tempfile.TemporaryDirectory() as workdir:
            target = Path(workdir) / "receipt.json"
            target.write_bytes(fixture.read_bytes())
            before = sorted(os.listdir(workdir))
            out = io.StringIO()
            with redirect_stdout(out):
                code = renderer.main([str(target)])
            self.assertEqual(code, 0)
            self.assertEqual(sorted(os.listdir(workdir)), before)
            expected = (FIXTURES / "readiness_reliability_fixture.expected.txt").read_text()
            self.assertEqual(out.getvalue(), expected)


class CommandLineTests(unittest.TestCase):
    def test_usage_and_help(self) -> None:
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(renderer.main([]), 2)
        self.assertIn("usage: renderer.py", out.getvalue())
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(renderer.main(["--help"]), 0)
        self.assertIn("read-only", out.getvalue())

    def test_missing_file_fails_with_bounded_error(self) -> None:
        err = io.StringIO()
        out = io.StringIO()
        with redirect_stderr(err), redirect_stdout(out):
            code = renderer.main(["/nonexistent/receipt.json"])
        self.assertEqual(code, 1)
        self.assertEqual(out.getvalue(), "")
        self.assertIn("cannot read receipt file", err.getvalue())
        self.assertLessEqual(len(err.getvalue()), 200)

    def test_malformed_file_is_refused_without_digest_output(self) -> None:
        with tempfile.TemporaryDirectory() as workdir:
            target = Path(workdir) / "bad.json"
            target.write_bytes(b"{}")
            out = io.StringIO()
            err = io.StringIO()
            with redirect_stdout(out), redirect_stderr(err):
                code = renderer.main([str(target)])
        self.assertEqual(code, 1)
        self.assertEqual(out.getvalue(), "")
        self.assertIn("refused: missing payloadType", err.getvalue())

    def test_batch_renders_valid_receipts_and_reports_failures(self) -> None:
        good = FIXTURES / "readiness_security_hold_fixture.json"
        with tempfile.TemporaryDirectory() as workdir:
            bad = Path(workdir) / "bad.json"
            bad.write_bytes(b"[]")
            out = io.StringIO()
            err = io.StringIO()
            with redirect_stdout(out), redirect_stderr(err):
                code = renderer.main([str(good), str(bad)])
        self.assertEqual(code, 1)
        expected = (FIXTURES / "readiness_security_hold_fixture.expected.txt").read_text()
        self.assertTrue(out.getvalue().startswith(expected))
        self.assertIn("refused: receipt envelope is not a JSON object", err.getvalue())


if __name__ == "__main__":
    unittest.main(verbosity=2)
