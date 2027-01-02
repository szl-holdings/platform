"""Method-aware reliability probe regressions; all network calls are mocked."""
from __future__ import annotations

import base64
import importlib.util
import json
import os
import unittest
from pathlib import Path
from unittest.mock import patch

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

    def test_hf_space_bearer_authenticates_both_sign_and_verify_posts(self) -> None:
        requests = []

        def open_request(req, timeout):
            requests.append(req)
            if req.full_url.endswith("/khipu/sign"):
                return FakeResponse({"envelope": ENVELOPE})
            return FakeResponse({"verified": True})

        with patch.object(reliability._OPENER, "open", side_effect=open_request):
            result = reliability._probe_sign_verify(
                "https://example.test", None, hf_bearer="hf-fixture-token")
        self.assertTrue(result["khipu_sign"][0])
        self.assertTrue(result["khipu_verify"][0])
        self.assertEqual([req.get_header("Authorization") for req in requests],
                         ["Bearer hf-fixture-token", "Bearer hf-fixture-token"])

    def test_operator_token_wins_over_hf_space_bearer_on_sign_only(self) -> None:
        requests = []

        def open_request(req, timeout):
            requests.append(req)
            if req.full_url.endswith("/khipu/sign"):
                return FakeResponse({"envelope": ENVELOPE})
            return FakeResponse({"verified": True})

        with patch.object(reliability._OPENER, "open", side_effect=open_request):
            reliability._probe_sign_verify(
                "https://example.test", "op-fixture-token", hf_bearer="hf-fixture-token")
        self.assertEqual(requests[0].get_header("Authorization"), "Bearer op-fixture-token")
        self.assertEqual(requests[1].get_header("Authorization"), "Bearer hf-fixture-token")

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


class HfSpaceBearerTests(unittest.TestCase):
    """The amaru/rosie Protected-Space bearer: bound, validated, fail-closed."""

    def test_bearer_is_available_only_for_allowlisted_protected_origins(self) -> None:
        with patch.dict(os.environ, {"HF_TOKEN": "hf-fixture-token"}, clear=True):
            self.assertEqual(
                reliability._hf_space_bearer("amaru", "https://szlholdings-amaru.hf.space"),
                "hf-fixture-token")
            self.assertEqual(
                reliability._hf_space_bearer("rosie", "https://szlholdings-rosie.hf.space/path"),
                "hf-fixture-token")
            for name, base in (
                ("amaru", "https://szlholdings-rosie.hf.space"),
                ("rosie", "https://szlholdings-amaru.hf.space"),
                ("sentra", "https://szlholdings-amaru.hf.space"),
                ("a11oy", "https://szlholdings-amaru.hf.space"),
                ("amaru", "https://evil.test"),
                ("amaru", "http://szlholdings-amaru.hf.space"),
                ("amaru", "https://user@szlholdings-amaru.hf.space"),
                ("amaru", "https://szlholdings-amaru.hf.space:444"),
            ):
                with self.subTest(name=name, base=base):
                    self.assertIsNone(reliability._hf_space_bearer(name, base))

    def test_malformed_hf_token_is_not_used(self) -> None:
        for token in ("", "with space", "line\nbreak", "\x7f"):
            with self.subTest(token=token), \
                    patch.dict(os.environ, {"HF_TOKEN": token}, clear=True):
                self.assertIsNone(
                    reliability._hf_space_bearer("amaru", "https://szlholdings-amaru.hf.space"))

    def test_amaru_probe_authenticates_all_four_endpoints_with_the_bearer(self) -> None:
        requests = []

        def open_request(req, timeout):
            requests.append(req)
            if req.full_url.endswith("/khipu/sign"):
                return FakeResponse({"envelope": ENVELOPE})
            if req.full_url.endswith("/khipu/verify"):
                return FakeResponse({"verified": True})
            return FakeResponse({"ok": True})

        with patch.dict(os.environ, {"HF_TOKEN": "hf-secret-fixture"}, clear=True), \
                patch.object(reliability, "WINDOW_SECONDS", 1), \
                patch.object(reliability.time, "time", side_effect=[0.0, 0.0, 2.0]), \
                patch.object(reliability.time, "sleep"), \
                patch.object(reliability._OPENER, "open", side_effect=open_request):
            result = reliability.probe_flagship(
                "https://szlholdings-amaru.hf.space", flagship="amaru")
        self.assertEqual([req.get_method() for req in requests], ["GET", "POST", "POST", "GET"])
        self.assertEqual([req.get_header("Authorization") for req in requests],
                         ["Bearer hf-secret-fixture"] * 4)
        for name in ("healthz", "khipu_sign", "khipu_verify", "metrics"):
            self.assertEqual(result[name]["success_rate"], 1.0)
        self.assertEqual(reliability.verdict(result), "GREEN")
        self.assertNotIn("hf-secret-fixture", json.dumps(result))

    def test_amaru_without_bearer_fails_closed_on_gate_404s(self) -> None:
        with patch.dict(os.environ, {}, clear=True), \
                patch.object(reliability, "WINDOW_SECONDS", 1), \
                patch.object(reliability.time, "time", side_effect=[0.0, 0.0, 2.0]), \
                patch.object(reliability.time, "sleep"), \
                patch.object(reliability._OPENER, "open",
                             return_value=FakeResponse({"error": "not found"}, status=404)):
            result = reliability.probe_flagship(
                "https://szlholdings-amaru.hf.space", flagship="amaru")
        for name in ("healthz", "khipu_sign", "khipu_verify", "metrics"):
            self.assertEqual(result[name]["success_rate"], 0.0)
        self.assertEqual(reliability.verdict(result), "RED")

    def test_missing_bearer_is_passed_as_none_and_not_suppressed(self) -> None:
        signed = {"khipu_sign": (False, 30.0, True), "khipu_verify": (False, None, False)}
        with patch.dict(os.environ, {}, clear=True), \
                patch.object(reliability, "WINDOW_SECONDS", 1), \
                patch.object(reliability.time, "time", side_effect=[0.0, 0.0, 2.0]), \
                patch.object(reliability.time, "sleep"), \
                patch.object(reliability, "_request",
                             side_effect=[(False, 10.0, None), (False, 20.0, None)]) as reqs, \
                patch.object(reliability, "_probe_sign_verify", return_value=signed) as signer:
            reliability.probe_flagship("https://szlholdings-amaru.hf.space", flagship="amaru")
        signer.assert_called_once_with("https://szlholdings-amaru.hf.space", None, hf_bearer=None)
        self.assertEqual(reqs.call_count, 2)

    def test_published_receipt_reasons_hf_space_auth_when_bearer_unavailable(self) -> None:
        all_red = {
            "healthz": {"success_rate": 0.0, "p99_ms": None},
            "khipu_sign": {"success_rate": 0.0, "p99_ms": None},
            "khipu_verify": {"success_rate": 0.0, "p99_ms": None},
            "metrics": {"success_rate": 0.0, "p99_ms": None},
        }
        for env, origin, reason in (
            ({}, "https://szlholdings-amaru.hf.space", "HF_SPACE_AUTH_UNAVAILABLE"),
            ({"HF_TOKEN": "hf-fixture-token"}, "https://evil-proxy.test",
             "HF_SPACE_AUTH_UNAVAILABLE"),
            ({"HF_TOKEN": "hf-fixture-token"}, "https://szlholdings-amaru.hf.space", None),
        ):
            with self.subTest(reason=reason, origin=origin), \
                    patch.dict(os.environ, env, clear=True), \
                    patch.object(reliability.khipu, "FLAGSHIPS",
                                 [{"name": "amaru", "url_env": "AMARU_URL"}]), \
                    patch.object(reliability.khipu, "flagship_url", return_value=origin), \
                    patch.object(reliability, "probe_flagship", return_value=all_red), \
                    patch.object(reliability.khipu, "emit") as emitted:
                self.assertEqual(reliability.main(), 0)
            row = emitted.call_args.args[1]["flagships"][0]
            self.assertEqual(row["verdict"], "RED")
            if reason is None:
                self.assertNotIn("reason", row)
            else:
                self.assertEqual(row["reason"], reason)

    def test_unavailable_bearer_forces_red_even_when_measurements_are_green(self) -> None:
        # Adjudicated finding 1: the RED verdict must be FORCED by the
        # unavailable bearer — a configuration hold with zero probe
        # attempts — never derived from endpoint measurements. Patch the
        # probe to all-GREEN and assert the hold still wins.
        all_green = {
            "healthz": {"success_rate": 1.0, "p99_ms": 10.0, "samples": 4, "attempts": 4},
            "khipu_sign": {"success_rate": 1.0, "p99_ms": 20.0, "samples": 4, "attempts": 4},
            "khipu_verify": {"success_rate": 1.0, "p99_ms": 30.0, "samples": 4, "attempts": 4},
            "metrics": {"success_rate": 1.0, "p99_ms": 40.0, "samples": 4, "attempts": 4},
        }
        with patch.dict(os.environ, {}, clear=True), \
                patch.object(reliability.khipu, "FLAGSHIPS",
                             [{"name": "amaru", "url_env": "AMARU_URL"}]), \
                patch.object(reliability.khipu, "flagship_url",
                             return_value="https://szlholdings-amaru.hf.space"), \
                patch.object(reliability, "probe_flagship", return_value=all_green) as probed, \
                patch.object(reliability.khipu, "emit") as emitted:
            self.assertEqual(reliability.main(), 0)
        # Zero authenticated attempts: the probe never executes.
        probed.assert_not_called()
        row = emitted.call_args.args[1]["flagships"][0]
        self.assertEqual(row["verdict"], "RED")
        self.assertEqual(row["reason"], "HF_SPACE_AUTH_UNAVAILABLE")
        for name in ("healthz", "khipu_sign", "khipu_verify", "metrics"):
            self.assertEqual(row["endpoints"][name]["samples"], 0)
            self.assertEqual(row["endpoints"][name]["attempts"], 0)
            self.assertEqual(row["endpoints"][name]["state"], "NOT_ATTEMPTED_AUTH_UNAVAILABLE")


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
        signer.assert_called_once_with("https://szlholdings-a11oy.hf.space", "fixture-token",
                                        hf_bearer=None)
        self.assertEqual(result["khipu_sign"]["attempts"], 1)
        self.assertEqual(result["khipu_verify"]["attempts"], 1)
        self.assertNotIn("state", result["khipu_sign"])
        self.assertEqual(reliability.verdict(result), "GREEN")

    def test_other_flagship_still_probes_signing_without_operator_token(self) -> None:
        result, _, signer = self.one_iteration(
            "sentra", "https://szlholdings-sentra.hf.space")
        signer.assert_called_once_with("https://szlholdings-sentra.hf.space", None,
                                        hf_bearer=None)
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


if __name__ == "__main__":
    unittest.main(verbosity=2)
