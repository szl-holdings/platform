"""Method-aware reliability probe regressions; all network calls are mocked."""
from __future__ import annotations

import base64
import urllib.error
import importlib.util
import json
import os
import unittest
from pathlib import Path
from unittest.mock import ANY, patch

EXECUTOR = Path(__file__).resolve().parent.parent / "readiness-reliability" / "executor.py"
SPEC = importlib.util.spec_from_file_location("readiness_reliability_under_test", EXECUTOR)
reliability = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(reliability)

ENVELOPE = {
    "payloadType": "application/vnd.szl.khipu+json",
    "payload": base64.b64encode(b"{}").decode(),
    "signatures": [{"keyid": "fixture", "sig": base64.b64encode(b"synthetic-signature").decode()}],
}


class FakeResponse:
    def __init__(self, body: object = b"", status: int = 200) -> None:
        self.body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self, limit: int = -1) -> bytes:
        return self.body if limit < 0 else self.body[:limit]


class RequestContractTest(unittest.TestCase):
    def test_health_and_metrics_remain_get_without_body(self) -> None:
        requests = []

        def open_request(req, timeout):
            requests.append((req, timeout))
            return FakeResponse({"ok": True})

        with patch.object(reliability._OPENER, "open", side_effect=open_request):
            for path in ("healthz", "metrics"):
                ok, _, _ = reliability._request(f"https://example.test/{path}")
                self.assertTrue(ok)
        self.assertEqual([req.get_method() for req, _ in requests], ["GET", "GET"])
        self.assertTrue(all(req.data is None for req, _ in requests))

    def test_sign_posts_exact_bounded_body_and_verify_posts_returned_envelope(self) -> None:
        requests = []

        def open_request(req, timeout):
            requests.append(req)
            if req.full_url.endswith("/khipu/sign"):
                return FakeResponse({"envelope": ENVELOPE, "dsse": ENVELOPE})
            return FakeResponse({"verified": True})

        with patch.object(reliability._OPENER, "open", side_effect=open_request):
            result = reliability._probe_sign_verify("https://example.test", "fixture-token")
        self.assertTrue(result["khipu_sign"][0])
        self.assertTrue(result["khipu_verify"][0])
        self.assertEqual([req.get_method() for req in requests], ["POST", "POST"])
        self.assertEqual(requests[0].data, reliability.PROBE_BYTES)
        self.assertEqual(json.loads(requests[1].data), ENVELOPE)
        self.assertEqual(requests[0].get_header("Authorization"), "Bearer fixture-token")
        self.assertIsNone(requests[1].get_header("Authorization"))
        self.assertLess(len(reliability.PROBE_BYTES), 1024)

    def test_direct_and_matching_wrapped_envelopes_are_accepted(self) -> None:
        for body in (ENVELOPE, {"envelope": ENVELOPE}, {"dsse": ENVELOPE},
                     {"envelope": ENVELOPE, "dsse": ENVELOPE}):
            with self.subTest(body=body):
                raw = json.dumps(body).encode()
                self.assertEqual(reliability._extract_signed_envelope(raw), ENVELOPE)

    def test_ambiguous_malformed_unsigned_or_oversized_sign_response_fails_closed(self) -> None:
        other = {**ENVELOPE, "payload": base64.b64encode(b"different").decode()}
        bad = [
            b"not json",
            json.dumps({"envelope": ENVELOPE, "dsse": other}).encode(),
            json.dumps({**ENVELOPE, "payload": "***"}).encode(),
            json.dumps({**ENVELOPE, "signatures": []}).encode(),
            json.dumps({**ENVELOPE, "signatures": [{"sig": ""}]}).encode(),
        ]
        for raw in bad:
            with self.subTest(raw=raw):
                self.assertIsNone(reliability._extract_signed_envelope(raw))

        with patch.object(reliability._OPENER, "open",
                          return_value=FakeResponse(b"x" * (reliability.MAX_RESPONSE_BYTES + 1))):
            ok, _, raw = reliability._request("https://example.test/oversized")
        self.assertFalse(ok)
        self.assertIsNone(raw)

    def test_verify_requires_literal_boolean_true(self) -> None:
        for claim in (False, "true", 1, None):
            with self.subTest(claim=claim):
                responses = [FakeResponse({"envelope": ENVELOPE}), FakeResponse({"verified": claim})]
                with patch.object(reliability._OPENER, "open", side_effect=responses):
                    result = reliability._probe_sign_verify("https://example.test")
                self.assertTrue(result["khipu_sign"][0])
                self.assertFalse(result["khipu_verify"][0])

    def test_verify_is_not_attempted_after_failed_or_invalid_sign(self) -> None:
        for response in (FakeResponse({"error": "denied"}, status=401),
                         FakeResponse({"envelope": {"signatures": []}})):
            with self.subTest(status=response.status):
                calls = []

                def open_request(req, timeout):
                    calls.append(req)
                    return response

                with patch.object(reliability._OPENER, "open", side_effect=open_request):
                    result = reliability._probe_sign_verify("https://example.test", "secret")
                self.assertEqual(len(calls), 1)
                self.assertFalse(result["khipu_sign"][0])
                self.assertEqual(result["khipu_verify"], (False, None, False))
                self.assertNotIn("secret", repr(result))

    def test_network_error_is_a_bounded_failure(self) -> None:
        with patch.object(reliability._OPENER, "open", side_effect=OSError("private detail")):
            ok, latency, raw = reliability._request("https://example.test/healthz")
        self.assertFalse(ok)
        self.assertGreaterEqual(latency, 0.0)
        self.assertIsNone(raw)

    def test_redirect_handler_rejects_every_redirect(self) -> None:
        handler = reliability._NoRedirect()
        self.assertIsNone(handler.redirect_request(None, None, 302, "moved", {}, "https://evil.test/"))


class CredentialScopeTest(unittest.TestCase):
    def test_bearer_is_available_only_for_trusted_a11oy_origins(self) -> None:
        with patch.dict(os.environ, {"READINESS_OPERATOR_TOKEN": "fixture-token"}, clear=True):
            for base in ("https://a-11-oy.com", "https://szlholdings-a11oy.hf.space/path"):
                self.assertEqual(reliability._trusted_a11oy_token("a11oy", base), "fixture-token")
            for name, base in (
                ("sentra", "https://szlholdings-a11oy.hf.space"),
                ("a11oy", "https://evil.test"),
                ("a11oy", "http://a-11-oy.com"),
                ("a11oy", "https://user@a-11-oy.com"),
                ("a11oy", "https://a-11-oy.com:444"),
            ):
                with self.subTest(name=name, base=base):
                    self.assertIsNone(reliability._trusted_a11oy_token(name, base))

    def test_malformed_token_is_not_used(self) -> None:
        for token in ("", "with space", "line\nbreak", "\x7f"):
            with self.subTest(token=token), \
                    patch.dict(os.environ, {"READINESS_OPERATOR_TOKEN": token}, clear=True):
                self.assertIsNone(reliability._trusted_a11oy_token("a11oy", "https://a-11-oy.com"))


class SamplingTest(unittest.TestCase):
    def test_one_iteration_preserves_four_result_rows_and_fail_closed_verdict(self) -> None:
        get_samples = [(True, 10.0, b"ok"), (True, 20.0, b"metrics")]
        signed = {
            "khipu_sign": (True, 30.0, True),
            "khipu_verify": (False, 40.0, True),
        }
        with patch.object(reliability, "WINDOW_SECONDS", 1), \
                patch.object(reliability.time, "time", side_effect=[0.0, 0.0, 2.0]), \
                patch.object(reliability.time, "sleep"), \
                patch.object(reliability, "_request", side_effect=get_samples), \
                patch.object(reliability, "_probe_sign_verify", return_value=signed):
            result = reliability.probe_flagship("https://example.test", flagship="sentra")
        self.assertEqual(set(result), {"healthz", "khipu_sign", "khipu_verify", "metrics"})
        self.assertTrue(all(row["samples"] == 1 for row in result.values()))
        self.assertEqual(result["khipu_verify"]["success_rate"], 0.0)
        self.assertEqual(reliability.verdict(result), "RED")

    def test_unattempted_verify_has_null_latency_and_zero_success(self) -> None:
        get_samples = [(True, 10.0, b"ok"), (True, 20.0, b"metrics")]
        unsigned = {
            "khipu_sign": (False, 30.0, True),
            "khipu_verify": (False, None, False),
        }
        with patch.object(reliability, "WINDOW_SECONDS", 1), \
                patch.object(reliability.time, "time", side_effect=[0.0, 0.0, 2.0]), \
                patch.object(reliability.time, "sleep"), \
                patch.object(reliability, "_request", side_effect=get_samples), \
                patch.object(reliability, "_probe_sign_verify", return_value=unsigned):
            result = reliability.probe_flagship("https://example.test")
        self.assertEqual(result["khipu_verify"]["attempts"], 0)
        self.assertIsNone(result["khipu_verify"]["p99_ms"])
        self.assertEqual(result["khipu_verify"]["success_rate"], 0.0)


class MissingOperatorAuthorizationTests(unittest.TestCase):
    """Preserve RED evidence while avoiding unauthenticated A11oy signing calls."""

    @staticmethod
    def one_iteration(flagship, origin, token=None):
        env = {} if token is None else {"READINESS_OPERATOR_TOKEN": token}
        replies = [(True, 11.0, b"health"), (True, 22.0, b"metrics")]
        signed = {"khipu_sign": (True, 12.0, True),
                  "khipu_verify": (True, 13.0, True)}
        with patch.dict(os.environ, env, clear=True), \
                patch.object(reliability, "WINDOW_SECONDS", 1), \
                patch.object(reliability.time, "time", side_effect=[0.0, 0.0, 2.0]), \
                patch.object(reliability.time, "sleep"), \
                patch.object(reliability, "_request", side_effect=replies) as requests, \
                patch.object(reliability, "_probe_sign_verify", return_value=signed) as signer:
            result = reliability.probe_flagship(origin, flagship=flagship)
        return result, requests, signer

    def test_no_operator_token_never_attempts_a11oy_signing(self) -> None:
        result, requests, signer = self.one_iteration(
            "a11oy", "https://szlholdings-a11oy.hf.space")
        signer.assert_not_called()
        self.assertEqual(requests.call_count, 2)
        self.assertEqual(result["healthz"]["success_rate"], 1.0)
        self.assertEqual(result["metrics"]["success_rate"], 1.0)
        for label in ("khipu_sign", "khipu_verify"):
            self.assertEqual(result[label]["samples"], 1)
            self.assertEqual(result[label]["attempts"], 0)
            self.assertEqual(result[label]["success_rate"], 0.0)
            self.assertIsNone(result[label]["p99_ms"])
            self.assertEqual(result[label]["state"], "NOT_ATTEMPTED_AUTH_UNAVAILABLE")
        self.assertEqual(reliability.verdict(result), "RED")

    def test_invalid_credentials_and_untrusted_a11oy_origin_never_sign(self) -> None:
        for origin, token in (
            ("https://szlholdings-a11oy.hf.space", "bad token"),
            ("https://szlholdings-a11oy.hf.space", "bad" + chr(10) + "line"),
            ("https://evil.test", "fixture-token"),
            ("http://a-11-oy.com", "fixture-token"),
        ):
            with self.subTest(origin=origin, token_kind="invalid"):
                result, _, signer = self.one_iteration("a11oy", origin, token)
                signer.assert_not_called()
                self.assertEqual(result["khipu_sign"]["attempts"], 0)
                self.assertEqual(result["khipu_sign"]["state"], "NOT_ATTEMPTED_AUTH_UNAVAILABLE")
                self.assertEqual(reliability.verdict(result), "RED")

    def test_valid_allowed_a11oy_operator_still_signs_and_verifies(self) -> None:
        result, _, signer = self.one_iteration(
            "a11oy", "https://szlholdings-a11oy.hf.space", "fixture-token")
        signer.assert_called_once_with("https://szlholdings-a11oy.hf.space", "fixture-token", sign_failures=ANY)
        self.assertEqual(result["khipu_sign"]["attempts"], 1)
        self.assertEqual(result["khipu_verify"]["attempts"], 1)
        self.assertNotIn("state", result["khipu_sign"])
        self.assertEqual(reliability.verdict(result), "GREEN")

    def test_other_flagship_still_probes_signing_without_operator_token(self) -> None:
        result, _, signer = self.one_iteration(
            "sentra", "https://szlholdings-sentra.hf.space")
        signer.assert_called_once_with("https://szlholdings-sentra.hf.space", None, sign_failures=ANY)
        self.assertEqual(result["khipu_sign"]["attempts"], 1)
        self.assertEqual(result["khipu_verify"]["attempts"], 1)
        self.assertNotIn("state", result["khipu_sign"])

    def test_published_a11oy_receipt_reason_is_bounded_red(self) -> None:
        missing_sign = {
            "healthz": {"success_rate": 1.0, "p99_ms": 11.0},
            "khipu_sign": {"success_rate": 0.0, "p99_ms": None},
            "khipu_verify": {"success_rate": 0.0, "p99_ms": None},
            "metrics": {"success_rate": 1.0, "p99_ms": 12.0},
        }
        with patch.dict(os.environ, {}, clear=True), \
                patch.object(reliability.khipu, "FLAGSHIPS",
                             [{"name": "a11oy", "url_env": "A11OY_URL"}]), \
                patch.object(reliability.khipu, "flagship_url",
                             return_value="https://szlholdings-a11oy.hf.space"), \
                patch.object(reliability, "probe_flagship",
                             return_value=missing_sign), \
                patch.object(reliability.khipu, "emit") as emitted:
            self.assertEqual(reliability.main(), 0)
        row = emitted.call_args.args[1]["flagships"][0]
        self.assertEqual(row["verdict"], "RED")
        self.assertEqual(row["reason"], "OPERATOR_AUTH_UNAVAILABLE")
        self.assertEqual(row["endpoints"]["khipu_sign"]["success_rate"], 0.0)


class SigningDiagnosticsTest(unittest.TestCase):
    def test_counts_are_bounded_and_preserve_failed_samples(self):
        marker = "private-response-details"
        outcomes = [
            urllib.error.HTTPError("https://fixture.invalid", 429, marker, {}, None),
            FakeResponse(marker, 503), TimeoutError(marker),
            FakeResponse(b"X" * (reliability.MAX_RESPONSE_BYTES + 1)),
            FakeResponse({"error": marker}), FakeResponse(ENVELOPE),
        ]
        replies = []
        for outcome in outcomes:
            replies.extend([FakeResponse(), outcome])
            if outcome is outcomes[-1]:
                replies.append(FakeResponse({"verified": True}))
            replies.append(FakeResponse())
        with patch.object(reliability._OPENER, "open", side_effect=replies) as requests, \
                patch.object(reliability.time, "time", side_effect=[0] * 7 + [1000]), \
                patch.object(reliability.time, "sleep"), \
                patch.object(reliability, "WINDOW_SECONDS", 60):
            result = reliability.probe_flagship("https://fixture.invalid", "amaru")
        self.assertEqual(result["khipu_sign"]["failure_counts"], {
            "http_429": 1, "http_503": 1, "transport": 1, "oversize": 1, "invalid_envelope": 1,
        })
        self.assertNotIn(marker, json.dumps(result))
        self.assertEqual(requests.call_count, 19)
        self.assertEqual(result["khipu_sign"]["attempts"], 6)
        self.assertEqual(result["khipu_verify"]["samples"], 6)
        self.assertEqual(result["khipu_verify"]["attempts"], 1)
        self.assertEqual(result["khipu_sign"]["success_rate"], round(1 / 6, 5))
        self.assertEqual(reliability.verdict(result), "RED")

    def test_unknown_status_does_not_become_a_dynamic_key(self):
        counts = reliability.Counter()
        for status in (0, 601, True, "not-a-code", None):
            reliability._failure(counts, status)
        self.assertEqual(counts, {"transport": 5})


if __name__ == "__main__":
    unittest.main(verbosity=2)
