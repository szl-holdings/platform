"""Contract for the readiness fleet's writes to SZLHOLDINGS/readiness-runs.

Stdlib only; huggingface_hub is replaced by an in-memory fake, so nothing here
touches the network or the Hub.

- An unsigned or invalid receipt is never uploaded. A receipt that does not
  reach the dataset fails inside GitHub Actions (anti-fake-green); a local run
  without credentials only warns.
- All eight agent workflows share the per-asset lock
  hf-write/dataset/SZLHOLDINGS/readiness-runs (HF plan D3), pin the hub client
  (plan D6), and start at least 10 minutes apart (GitHub cancels a pending run
  only when a third run joins the group).

Every readiness workflow runs this suite before its agent, so a scheduled run
with a broken contract fails before it publishes anything.
"""
from __future__ import annotations

import contextlib
import base64
import hashlib
import hmac
import io
import itertools
import json
import os
import re
import sys
import tempfile
import types
import unittest
import unittest.mock
from pathlib import Path

LIB = Path(__file__).resolve().parent
READINESS = LIB.parent
ROOT = READINESS.parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"
LOCK = "hf-write/dataset/SZLHOLDINGS/readiness-runs"
HUB_PIN = "huggingface_hub==2.0.0"
MIN_GAP_MINUTES = 10

sys.path.insert(0, str(LIB))
import khipu  # noqa: E402


class _FakeHfApi:
    uploads: list[dict] = []
    init_tokens: list[str | bool | None] = []
    error: Exception | None = None

    def __init__(self, token: str | bool | None) -> None:
        self.token = token
        _FakeHfApi.init_tokens.append(token)

    def upload_file(self, **kwargs) -> None:
        if _FakeHfApi.error is not None:
            raise _FakeHfApi.error
        _FakeHfApi.uploads.append(kwargs)


class _FakeOidc:
    calls: list[dict] = []
    token: object = "synthetic-oidc-grant"
    error: Exception | None = None

    @staticmethod
    def login(**kwargs):
        _FakeOidc.calls.append(kwargs)
        if _FakeOidc.error is not None:
            raise _FakeOidc.error
        return {"access_token": _FakeOidc.token}


def _fake_oidc() -> types.ModuleType:
    module = types.ModuleType("huggingface_hub._oidc")
    module.oidc_login = _FakeOidc.login
    return module


def _fake_hub() -> types.ModuleType:
    module = types.ModuleType("huggingface_hub")
    module.__path__ = []
    module.HfApi = _FakeHfApi
    return module


class _FakeVerifyKey:
    """Offline signing double; this suite tests gates, not Ed25519 itself."""

    def __init__(self, key: bytes) -> None:
        if len(key) != 32:
            raise ValueError("invalid public key length")
        self.key = key

    def __bytes__(self) -> bytes:
        return self.key

    def verify(self, message: bytes, signature: bytes) -> bytes:
        expected = hmac.new(self.key, message, hashlib.sha512).digest()
        if not hmac.compare_digest(expected, signature):
            raise ValueError("invalid signature")
        return message


class _FakeSigningKey:
    def __init__(self, seed: bytes) -> None:
        if len(seed) != 32:
            raise ValueError("invalid signing seed length")
        self.verify_key = _FakeVerifyKey(hashlib.sha256(seed).digest())

    def sign(self, message: bytes) -> types.SimpleNamespace:
        signature = hmac.new(bytes(self.verify_key), message, hashlib.sha512).digest()
        return types.SimpleNamespace(signature=signature)


def _fake_nacl() -> tuple[types.ModuleType, types.ModuleType]:
    parent = types.ModuleType("nacl")
    parent.__path__ = []
    signing = types.ModuleType("nacl.signing")
    signing.SigningKey = _FakeSigningKey
    signing.VerifyKey = _FakeVerifyKey
    parent.signing = signing
    return parent, signing


class EmitFailsClosedTest(unittest.TestCase):
    def setUp(self) -> None:
        _FakeHfApi.uploads = []
        _FakeHfApi.init_tokens = []
        _FakeHfApi.error = None
        _FakeOidc.calls = []
        _FakeOidc.token = "synthetic-oidc-grant"
        _FakeOidc.error = None
        nacl, signing = _fake_nacl()
        patcher = unittest.mock.patch.dict(sys.modules, {
            "huggingface_hub": _fake_hub(), "huggingface_hub._oidc": _fake_oidc(),
            "nacl": nacl, "nacl.signing": signing,
        })
        patcher.start()
        self.addCleanup(patcher.stop)
        # Existing cases pin the key their own random seed derives; the pin cases override it.
        pin = unittest.mock.patch.object(
            khipu, "_pinned_fleet_public_key",
            side_effect=lambda: hashlib.sha256(base64.b64decode(
                os.environ["KHIPU_SIGNING_KEY_B64"], validate=True)).digest())
        pin.start()
        self.addCleanup(pin.stop)

    def _signed_env(self) -> dict:
        return {
            "GITHUB_ACTIONS": "true",
            "HF_TOKEN": "test-token",
            "KHIPU_SIGNING_KEY_B64": base64.b64encode(os.urandom(32)).decode(),
        }

    def _oidc_env(self) -> dict:
        env = self._signed_env()
        del env["HF_TOKEN"]
        env.update({
            "HF_OIDC_RESOURCE": "datasets/SZLHOLDINGS/readiness-runs",
            "ACTIONS_ID_TOKEN_REQUEST_URL": "https://example.invalid/oidc",
            "ACTIONS_ID_TOKEN_REQUEST_TOKEN": base64.b64encode(os.urandom(24)).decode(),
        })
        return env

    def _emit(self, env: dict) -> tuple[str, dict | None, int | None]:
        out = io.StringIO()
        with unittest.mock.patch.dict(os.environ, env, clear=True), contextlib.redirect_stdout(out):
            try:
                result = khipu.emit("readiness-test", {"ok": True})
                return out.getvalue(), result, None
            except SystemExit as exc:
                return out.getvalue(), None, exc.code

    def test_published_receipt_passes_and_lands_under_the_agent_path(self) -> None:
        text, result, code = self._emit(self._signed_env())
        self.assertIsNone(code)
        self.assertTrue(result["receipt"]["signed"])
        self.assertTrue(result["publish"]["published"])
        (upload,) = _FakeHfApi.uploads
        self.assertEqual(upload["repo_id"], "SZLHOLDINGS/readiness-runs")
        self.assertEqual(upload["repo_type"], "dataset")
        self.assertRegex(
            upload["path_in_repo"],
            r"^receipts/readiness-test/\d{4}-\d{2}-\d{2}/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z-[0-9a-f]{64}\.json$",
        )
        self.assertNotIn("::error", text)

    def test_rejected_publish_fails_the_run_after_printing_the_receipt(self) -> None:
        _FakeHfApi.error = RuntimeError("Bad request")
        text, _result, code = self._emit(self._signed_env())
        self.assertEqual(code, 1)
        self.assertIn('"published": false', text)
        self.assertIn("::error title=readiness publish failed::readiness-test receipt", text)
        self.assertIn('"reason": "publisher unavailable"', text)
        self.assertNotIn("Bad request", text)
        self.assertNotIn("RuntimeError", text)
        self.assertLess(text.index('"receipt"'), text.index("::error"))

    def test_provider_error_text_cannot_leak_or_add_workflow_commands(self) -> None:
        for credential in ("token", "oidc"):
            with self.subTest(credential=credential):
                env = self._signed_env() if credential == "token" else self._oidc_env()
                marker = "synthetic-credential-" + os.urandom(16).hex()
                env["HF_TOKEN" if credential == "token" else "ACTIONS_ID_TOKEN_REQUEST_TOKEN"] = marker
                _FakeHfApi.error = RuntimeError(marker + "\n::notice title=synthetic::injected")
                text, _result, code = self._emit(env)
                self.assertEqual(code, 1)
                result, _end = json.JSONDecoder().raw_decode(text)
                self.assertFalse(result["publish"]["published"])
                self.assertEqual(result["publish"]["reason"], "publisher unavailable")
                self.assertNotIn(marker, text)
                self.assertNotIn("::notice", text)
                commands = [line for line in text.splitlines() if line.startswith("::")]
                self.assertEqual(len(commands), 1)
                self.assertTrue(commands[0].startswith("::error title=readiness publish failed::"))
                self.assertEqual(_FakeHfApi.uploads, [])

    def test_client_initialization_error_is_bounded_without_oidc_fallback(self) -> None:
        with unittest.mock.patch(
            "huggingface_hub.HfApi", side_effect=RuntimeError("synthetic client credential failure")
        ) as client:
            text, _result, code = self._emit(self._oidc_env())
        self.assertEqual(code, 1)
        self.assertIn('"reason": "publisher unavailable"', text)
        self.assertNotIn("synthetic client credential failure", text)
        client.assert_called_once_with(token="synthetic-oidc-grant")
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_http_status_classification_is_bounded(self) -> None:
        cases = [
            (401, "publisher authorization unavailable"),
            (403, "publisher authorization unavailable"),
            (404, "publisher destination unavailable"),
            (429, "publisher rate limited"),
            (500, "publisher service unavailable"),
            (599, "publisher service unavailable"),
            (400, "publisher request rejected"),
            (422, "publisher request rejected"),
            (200, "publisher unavailable"),
            (302, "publisher unavailable"),
            (600, "publisher unavailable"),
            (None, "publisher unavailable"),
            ("401", "publisher unavailable"),
            (True, "publisher unavailable"),
        ]
        for status, expected in cases:
            with self.subTest(status=status):
                error = RuntimeError("synthetic provider response must stay private")
                error.response = types.SimpleNamespace(status_code=status)
                _FakeHfApi.error = error
                text, _result, code = self._emit(self._signed_env())
                self.assertEqual(code, 1)
                result, _end = json.JSONDecoder().raw_decode(text)
                self.assertEqual(result["publish"]["reason"], expected)
                self.assertNotIn(str(error), text)
                self.assertEqual(_FakeHfApi.uploads, [])

    def test_unusable_error_metadata_is_never_rendered(self) -> None:
        class UnrenderableError(Exception):
            def __str__(self):
                raise AssertionError("exception text must not be inspected")

        class InaccessibleResponseError(UnrenderableError):
            @property
            def response(self):
                raise RuntimeError("synthetic private response access failure")

        class InaccessibleStatus:
            @property
            def status_code(self):
                raise RuntimeError("synthetic private status access failure")

        class UnsafeInteger(int):
            def __eq__(self, other):
                raise AssertionError("status subclasses must not be compared")

        errors = [InaccessibleResponseError(), UnrenderableError(), UnrenderableError()]
        errors[1].response = InaccessibleStatus()
        errors[2].response = types.SimpleNamespace(status_code=UnsafeInteger(401))
        for index, error in enumerate(errors):
            with self.subTest(index=index):
                _FakeHfApi.error = error
                text, _result, code = self._emit(self._signed_env())
                self.assertEqual(code, 1)
                self.assertIn('"reason": "publisher unavailable"', text)
                self.assertNotIn("synthetic private", text)
                self.assertEqual(_FakeHfApi.uploads, [])

    def test_missing_token_fails_the_run_in_actions(self) -> None:
        env = self._signed_env()
        del env["HF_TOKEN"]
        text, _result, code = self._emit(env)
        self.assertEqual(code, 1)
        self.assertIn("no HF_TOKEN or OIDC grant", text)
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_exact_dataset_oidc_publishes_verified_signed_receipt(self) -> None:
        text, result, code = self._emit(self._oidc_env())
        self.assertIsNone(code)
        self.assertTrue(result["receipt"]["signed"])
        self.assertTrue(result["publish"]["published"])
        self.assertEqual(_FakeHfApi.init_tokens, ["synthetic-oidc-grant"])
        self.assertEqual(_FakeOidc.calls, [{
            "resource": "datasets/SZLHOLDINGS/readiness-runs", "provider": "github",
        }])
        self.assertEqual(len(_FakeHfApi.uploads), 1)
        self.assertNotIn("::error", text)

    def test_oidc_resource_mismatch_fails_before_hub_api(self) -> None:
        env = self._oidc_env()
        env["HF_OIDC_RESOURCE"] = "datasets/SZLHOLDINGS/another-dataset"
        text, _result, code = self._emit(env)
        self.assertEqual(code, 1)
        self.assertIn("OIDC dataset mismatch", text)
        self.assertIn('"path": "(not created)"', text)
        self.assertEqual(_FakeHfApi.init_tokens, [])

    def test_oidc_cannot_fall_back_to_hf_token(self) -> None:
        env = self._oidc_env()
        env["HF_TOKEN"] = "test-token"
        text, _result, code = self._emit(env)
        self.assertEqual(code, 1)
        self.assertIn("ambiguous HF_TOKEN and OIDC credentials", text)
        self.assertEqual(_FakeHfApi.init_tokens, [])

    def test_oidc_publish_failure_fails_without_token_fallback(self) -> None:
        _FakeHfApi.error = RuntimeError("synthetic Hub denial")
        text, _result, code = self._emit(self._oidc_env())
        self.assertEqual(code, 1)
        self.assertIn('"reason": "publisher unavailable"', text)
        self.assertNotIn("synthetic Hub denial", text)
        self.assertEqual(_FakeHfApi.init_tokens, ["synthetic-oidc-grant"])
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_invalid_oidc_exchange_token_cannot_construct_hub_client(self) -> None:
        class TokenSubclass(str):
            pass

        for token in ("", None, False, 1, [], " ", "grant\n", "grant\x00", "grant\x7f", TokenSubclass("grant")):
            with self.subTest(token_type=type(token).__name__):
                _FakeOidc.token = token
                text, _result, code = self._emit(self._oidc_env())
                self.assertEqual(code, 1)
                self.assertIn("OIDC access token unavailable", text)
                self.assertEqual(_FakeHfApi.init_tokens, [])
                self.assertEqual(_FakeHfApi.uploads, [])

    def test_oidc_exchange_failure_cannot_construct_hub_client(self) -> None:
        _FakeOidc.error = RuntimeError("synthetic exchange denial")
        text, _result, code = self._emit(self._oidc_env())
        self.assertEqual(code, 1)
        self.assertIn('"reason": "publisher unavailable"', text)
        self.assertNotIn("synthetic exchange denial", text)
        self.assertEqual(_FakeHfApi.init_tokens, [])
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_missing_oidc_request_grant_fails_before_hub_api(self) -> None:
        for missing in ("ACTIONS_ID_TOKEN_REQUEST_URL", "ACTIONS_ID_TOKEN_REQUEST_TOKEN", "GITHUB_ACTIONS"):
            with self.subTest(missing=missing):
                env = self._oidc_env()
                del env[missing]
                text, result, code = self._emit(env)
                self.assertEqual(code, None if missing == "GITHUB_ACTIONS" else 1)
                if result is not None:
                    self.assertFalse(result["publish"]["published"])
                self.assertIn("OIDC request grant unavailable", text)
                self.assertEqual(_FakeHfApi.init_tokens, [])

    def test_oidc_unsigned_receipt_cannot_invoke_hub_api(self) -> None:
        env = self._oidc_env()
        del env["KHIPU_SIGNING_KEY_B64"]
        text, _result, code = self._emit(env)
        self.assertEqual(code, 1)
        self.assertIn("unsigned receipt", text)
        self.assertEqual(_FakeHfApi.init_tokens, [])
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_missing_signing_key_fails_actions_without_upload(self) -> None:
        text, _result, code = self._emit({"GITHUB_ACTIONS": "true", "HF_TOKEN": "test-token"})
        self.assertEqual(code, 1)
        self.assertIn('"signed": false', text)
        self.assertIn('"published": false', text)
        self.assertIn("unsigned receipt", text)
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_receipt_file_is_opt_in_and_excludes_the_signing_seed(self) -> None:
        env = self._signed_env()
        seed = env["KHIPU_SIGNING_KEY_B64"]
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            text, result, code = self._emit(env)
            self.assertIsNone(code)
            self.assertTrue(result["receipt"]["signed"])
            self.assertEqual(list(folder.iterdir()), [])
            target = folder / "receipt.json"
            env["READINESS_RECEIPT_PATH"] = str(target)
            text, result, code = self._emit(env)
            self.assertIsNone(code)
            body = target.read_text(encoding="utf-8")
            self.assertEqual(body, text)
            self.assertNotIn(seed, body)
            self.assertNotIn("KHIPU_SIGNING_KEY_B64", body)

    def test_unsigned_receipt_is_retained_before_the_publish_gate(self) -> None:
        env = {"GITHUB_ACTIONS": "true", "HF_TOKEN": "test-token"}
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "receipt.json"
            env["READINESS_RECEIPT_PATH"] = str(target)
            text, _result, code = self._emit(env)
            self.assertEqual(code, 1)
            body = target.read_text(encoding="utf-8")
            self.assertTrue(text.startswith(body))
            self.assertIn('"signed": false', body)
            self.assertIn('"reason": "unsigned receipt"', body)
            self.assertNotIn("::error", body)
            self.assertIn("::error title=readiness publish failed::", text)
            self.assertEqual(_FakeHfApi.uploads, [])

    def test_receipt_write_error_still_fails_the_publish_gate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            missing = Path(directory) / "missing" / "receipt.json"
            env = {
                "GITHUB_ACTIONS": "true",
                "HF_TOKEN": "test-token",
                "READINESS_RECEIPT_PATH": str(missing),
            }
            err = io.StringIO()
            with contextlib.redirect_stderr(err):
                text, _result, code = self._emit(env)
            self.assertEqual(code, 1)
            self.assertIn("unsigned receipt", text)
            self.assertIn("readiness receipt file was not retained", err.getvalue())
            self.assertNotIn(str(missing), err.getvalue())
            self.assertFalse(missing.exists())

    def test_requested_receipt_write_error_fails_after_successful_publication(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            missing = Path(directory) / "missing" / "receipt.json"
            env = self._signed_env()
            env["READINESS_RECEIPT_PATH"] = str(missing)
            err = io.StringIO()
            with contextlib.redirect_stderr(err):
                text, result, code = self._emit(env)
            self.assertEqual(code, 1)
            self.assertIsNone(result)
            receipt = json.loads(text)
            self.assertTrue(receipt["receipt"]["signed"])
            self.assertTrue(receipt["publish"]["published"])
            self.assertEqual(len(_FakeHfApi.uploads), 1)
            self.assertFalse(missing.exists())
            self.assertEqual(err.getvalue(), "readiness receipt file was not retained\n")
            self.assertNotIn(str(missing), text + err.getvalue())

    def test_receipt_close_error_fails_without_exposing_exception_text(self) -> None:
        env = self._signed_env()
        env["READINESS_RECEIPT_PATH"] = "receipt.json"
        marker = "synthetic-private-detail-" + os.urandom(16).hex()
        err = io.StringIO()
        handle = unittest.mock.MagicMock()
        handle.__exit__.side_effect = OSError(marker + "\n::notice::injected")
        with unittest.mock.patch.object(khipu.os, "open", return_value=123), \
                unittest.mock.patch.object(khipu.os, "fdopen", return_value=handle), \
                contextlib.redirect_stderr(err):
            text, _result, code = self._emit(env)
        self.assertEqual(code, 1)
        self.assertTrue(json.loads(text)["publish"]["published"])
        self.assertEqual(len(_FakeHfApi.uploads), 1)
        handle.__enter__.return_value.write.assert_called_once_with(text)
        self.assertEqual(err.getvalue(), "readiness receipt file was not retained\n")
        self.assertNotIn(marker, text + err.getvalue())
        self.assertNotIn("::notice", text + err.getvalue())

    def test_requested_receipt_write_error_only_warns_outside_actions(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            env = self._signed_env()
            del env["GITHUB_ACTIONS"]
            env["READINESS_RECEIPT_PATH"] = str(Path(directory) / "missing" / "receipt.json")
            err = io.StringIO()
            with contextlib.redirect_stderr(err):
                _text, result, code = self._emit(env)
            self.assertIsNone(code)
            self.assertTrue(result["publish"]["published"])
            self.assertEqual(len(_FakeHfApi.uploads), 1)
            self.assertEqual(err.getvalue(), "readiness receipt file was not retained\n")

    def test_invalid_signing_key_fails_actions_without_upload(self) -> None:
        env = self._signed_env()
        env["KHIPU_SIGNING_KEY_B64"] = "invalid-base64!"
        text, _result, code = self._emit(env)
        self.assertEqual(code, 1)
        self.assertIn('"signed": false', text)
        self.assertIn('"signError": "signing unavailable or invalid key"', text)
        self.assertNotIn("invalid-base64!", text)
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_tampered_signed_receipt_cannot_upload(self) -> None:
        with unittest.mock.patch.dict(os.environ, self._signed_env(), clear=True):
            receipt = khipu.sign_khipu_receipt("readiness-test", {"ok": True})
            receipt["payloadSha256"] = "0" * 64
            result = khipu.publish_to_hf("readiness-test", receipt)
        self.assertFalse(result["published"])
        self.assertEqual(result["reason"], "payload digest mismatch")
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_signed_flag_without_signature_cannot_upload(self) -> None:
        with unittest.mock.patch.dict(os.environ, self._signed_env(), clear=True):
            receipt = khipu.sign_khipu_receipt("readiness-test", {"ok": True})
            receipt["signatures"] = []
            result = khipu.publish_to_hf("readiness-test", receipt)
        self.assertFalse(result["published"])
        self.assertEqual(result["reason"], "expected one Ed25519 signature")
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_foreign_self_signed_receipt_cannot_upload(self) -> None:
        foreign_env = self._signed_env()
        with unittest.mock.patch.dict(os.environ, foreign_env, clear=True):
            receipt = khipu.sign_khipu_receipt("readiness-test", {"ok": True})
        fleet_env = self._signed_env()
        with unittest.mock.patch.dict(os.environ, fleet_env, clear=True):
            result = khipu.publish_to_hf("readiness-test", receipt)
        self.assertTrue(receipt["signed"])
        self.assertFalse(result["published"])
        self.assertEqual(result["reason"], "signer does not match configured fleet key")
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_missing_fleet_key_rejects_claimed_signed_receipt(self) -> None:
        signed_env = self._signed_env()
        with unittest.mock.patch.dict(os.environ, signed_env, clear=True):
            receipt = khipu.sign_khipu_receipt("readiness-test", {"ok": True})
        with unittest.mock.patch.dict(os.environ, {"HF_TOKEN": "test-token"}, clear=True):
            result = khipu.publish_to_hf("readiness-test", receipt)
        self.assertFalse(result["published"])
        self.assertEqual(result["reason"], "no KHIPU_SIGNING_KEY_B64")
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_missing_pinned_fleet_key_rejects_signed_receipt(self) -> None:
        with unittest.mock.patch.dict(os.environ, self._signed_env(), clear=True), \
                unittest.mock.patch.object(khipu, "_pinned_fleet_public_key", return_value=None):
            receipt = khipu.sign_khipu_receipt("readiness-test", {"ok": True})
            result = khipu.publish_to_hf("readiness-test", receipt)
        self.assertTrue(receipt["signed"])
        self.assertFalse(result["published"])
        self.assertEqual(result["reason"], "no pinned fleet public key")
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_secret_that_does_not_derive_the_pinned_key_cannot_upload(self) -> None:
        with unittest.mock.patch.dict(os.environ, self._signed_env(), clear=True), \
                unittest.mock.patch.object(khipu, "_pinned_fleet_public_key", return_value=b"\x01" * 32):
            receipt = khipu.sign_khipu_receipt("readiness-test", {"ok": True})
            result = khipu.publish_to_hf("readiness-test", receipt)
        self.assertTrue(receipt["signed"])
        self.assertFalse(result["published"])
        self.assertEqual(result["reason"], "configured signer does not match pinned fleet key")
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_local_run_without_token_only_warns(self) -> None:
        text, result, code = self._emit({})
        self.assertIsNone(code)
        self.assertFalse(result["receipt"]["signed"])
        self.assertFalse(result["publish"]["published"])
        self.assertIn("WARNING: readiness-test receipt not published", text)
        self.assertEqual(_FakeHfApi.uploads, [])

    def test_unuploaded_dr_dump_fails_the_run_in_actions(self) -> None:
        out = io.StringIO()
        with unittest.mock.patch.dict(os.environ, {"GITHUB_ACTIONS": "true"}, clear=True), \
                contextlib.redirect_stdout(out):
            with self.assertRaises(SystemExit) as caught:
                khipu.require_published(
                    [{"uploaded": True}, {"uploaded": False, "reason": "HTTPError: 400"}],
                    what="DR dump",
                )
        self.assertEqual(caught.exception.code, 1)
        self.assertIn("DR dump not published", out.getvalue())
        with unittest.mock.patch.dict(os.environ, {"GITHUB_ACTIONS": "true"}, clear=True):
            khipu.require_published([{"uploaded": True}, {"published": True}], what="x")


class FleetSignerPinTest(unittest.TestCase):
    # The committed pin is the reviewed fleet key; anything malformed fails closed.

    def test_committed_pin_is_a_wellformed_ed25519_key(self) -> None:
        with open(khipu.FLEET_SIGNER_PIN, encoding="utf-8") as fh:
            doc = json.load(fh)
        key = base64.b64decode(doc["public_key_b64"], validate=True)
        self.assertEqual(doc["alg"], "ed25519")
        self.assertEqual(len(key), 32)
        self.assertEqual(doc["keyid"], hashlib.sha256(key).hexdigest()[:16])
        self.assertEqual(khipu._pinned_fleet_public_key(), key)

    def test_missing_or_malformed_pin_fails_closed(self) -> None:
        key = b"\x02" * 32
        good = base64.b64encode(key).decode()
        keyid = hashlib.sha256(key).hexdigest()[:16]
        cases = [
            None, "", "[]", "{}",
            json.dumps({"alg": "rsa", "public_key_b64": good, "keyid": keyid}),
            json.dumps({"alg": "ed25519", "public_key_b64": "not base64!", "keyid": keyid}),
            json.dumps({"alg": "ed25519", "public_key_b64": base64.b64encode(key[:31]).decode(),
                        "keyid": hashlib.sha256(key[:31]).hexdigest()[:16]}),
            json.dumps({"alg": "ed25519", "public_key_b64": good, "keyid": "0" * 16}),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "fleet_signer.json")
            for content in cases:
                with self.subTest(content=content):
                    if os.path.exists(path):
                        os.remove(path)
                    if content is not None:
                        with open(path, "w", encoding="utf-8") as fh:
                            fh.write(content)
                    with unittest.mock.patch.object(khipu, "FLEET_SIGNER_PIN", path):
                        self.assertIsNone(khipu._pinned_fleet_public_key())
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(json.dumps({"alg": "ed25519", "public_key_b64": good, "keyid": keyid}))
            with unittest.mock.patch.object(khipu, "FLEET_SIGNER_PIN", path):
                self.assertEqual(khipu._pinned_fleet_public_key(), key)


def _agents() -> list[str]:
    return sorted(
        path.name for path in READINESS.iterdir()
        if path.is_dir() and path.name.startswith("readiness-")
    )


def _slots(cron: str) -> list[int]:
    minute, hour, dom, month, dow = cron.split()
    assert (dom, month, dow) == ("*", "*", "*"), cron
    hours = range(24) if hour == "*" else [int(hour)]
    return [h * 60 + int(minute) for h in hours]


class FleetWorkflowContractTest(unittest.TestCase):
    def setUp(self) -> None:
        self.agents = _agents()
        self.assertEqual(len(self.agents), 8)
        self.text = {
            agent: (WORKFLOWS / f"{agent}.yml").read_text(encoding="utf-8")
            for agent in self.agents
        }

    # Reliability and security also run an offline PR contract. Schedule and
    # workflow_dispatch must still take the shared publish lock and must not
    # cancel in-progress publishers. pull_request must use a separate group.
    PR_CONTRACT_AGENTS = frozenset({"readiness-reliability", "readiness-security"})

    def test_every_agent_holds_the_shared_per_asset_lock(self) -> None:
        pr_lock = (
            r"(?m)^concurrency:\n"
            r"  group: \$\{\{ github\.event_name == 'pull_request' && "
            r"format\('readiness-pr/\{0\}/\{1\}', github\.workflow, "
            r"github\.event\.pull_request\.number\) \|\| '"
            + re.escape(LOCK)
            + r"' \}\}\n"
            r"  cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$"
        )
        for agent, text in self.text.items():
            with self.subTest(agent=agent):
                if agent in self.PR_CONTRACT_AGENTS:
                    self.assertRegex(text, pr_lock)
                    self.assertIn("if: github.event_name != 'pull_request'", text)
                    self.assertIn("if: always() && github.event_name != 'pull_request'", text)
                    continue
                self.assertRegex(
                    text,
                    rf"(?m)^concurrency:\n  group: {re.escape(LOCK)}\n  cancel-in-progress: false$",
                )
                self.assertNotIn("event_name", text)

    def test_every_agent_runs_this_contract_before_its_agent(self) -> None:
        for agent, text in self.text.items():
            with self.subTest(agent=agent):
                contract = text.find("-m unittest discover -s platform/agents/readiness/_lib")
                executor = text.find(f"platform/agents/readiness/{agent}/executor.py")
                self.assertGreater(contract, 0)
                self.assertGreater(executor, contract)

    def test_every_agent_pins_the_hub_client(self) -> None:
        for agent, text in self.text.items():
            with self.subTest(agent=agent):
                installs = [line for line in text.splitlines() if "pip install" in line]
                self.assertEqual(len(installs), 1)
                self.assertRegex(installs[0], rf"(?<![\w-]){re.escape(HUB_PIN)}(?![\w.])")

    def test_observability_oidc_pilot_is_exact_target_and_tokenless(self) -> None:
        workflow = self.text["readiness-observability"]
        self.assertIn("id-token: write", workflow)
        self.assertIn("HF_OIDC_RESOURCE: datasets/SZLHOLDINGS/readiness-runs", workflow)
        self.assertNotIn("HF_TOKEN:", workflow)

    def test_schedules_never_share_a_ten_minute_window(self) -> None:
        slots = []
        for agent, text in self.text.items():
            crons = re.findall(r'(?m)^\s+- cron: "([^"]+)"', text)
            self.assertEqual(len(crons), 1, agent)
            slots.extend((slot, agent) for slot in _slots(crons[0]))
        for (a, agent_a), (b, agent_b) in itertools.combinations(sorted(slots), 2):
            gap = min(abs(a - b), 1440 - abs(a - b))
            if agent_a != agent_b:
                self.assertGreaterEqual(gap, MIN_GAP_MINUTES, (agent_a, a, agent_b, b))

    def test_named_lanes_retain_the_public_receipt(self) -> None:
        retained = {
            "readiness-dr",
            "readiness-security",
            "readiness-compliance",
            "readiness-reliability",
            "readiness-observability",
            "readiness-operability",
        }
        for agent, text in self.text.items():
            with self.subTest(agent=agent):
                if agent not in retained:
                    self.assertNotIn("READINESS_RECEIPT_PATH", text)
                    self.assertNotIn("actions/upload-artifact", text)
                    continue
                executor = text.find(f"platform/agents/readiness/{agent}/executor.py")
                path_at = text.find(
                    "READINESS_RECEIPT_PATH: ${{ github.workspace }}/readiness-receipt.json"
                )
                upload = text.find(
                    "uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2"
                )
                self.assertGreaterEqual(path_at, 0)
                self.assertLess(path_at, executor)
                self.assertLess(executor, upload)
                if agent == "readiness-dr":
                    self.assertNotIn("actions: write", text)
                else:
                    self.assertIn("actions: write", text)
                self.assertIn("if: always()", text)
                self.assertIn("if-no-files-found: warn", text)
                self.assertIn("retention-days: 14", text)
                self.assertIn(f"name: {agent}-receipt", text)
                retain = text.split("      - name: Retain readiness receipt", 1)[1]
                self.assertNotIn("HF_TOKEN", retain)
                self.assertNotIn("secrets.", retain)
                self.assertNotIn("KHIPU", retain)

    def test_audit_rift_runs_after_every_daily_agent(self) -> None:
        daily = {}
        for agent, text in self.text.items():
            (cron,) = re.findall(r'(?m)^\s+- cron: "([^"]+)"', text)
            if cron.split()[1] != "*":
                daily[agent] = _slots(cron)[0]
        audit = daily.pop("readiness-audit-rift")
        self.assertTrue(daily)
        self.assertGreater(audit, max(daily.values()))


if __name__ == "__main__":
    unittest.main(verbosity=2)
