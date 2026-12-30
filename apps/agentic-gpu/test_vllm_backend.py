"""Real loopback HTTP and daemon contracts; no GPU or external service."""
import json
import os
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

import daemon
import harvest_runner
import vllm_backend as backend


class LoopbackHTTP(unittest.TestCase):
    """A real loopback server whose responses each test sets; holds no tests."""

    @classmethod
    def setUpClass(cls):
        cls.responses = {}
        cls.requests = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                cls.requests.append(self.path)
                status, location, *rest = cls.responses.get(self.path, (404, None))
                body = rest[0] if rest else b""
                self.send_response(status)
                if location:
                    self.send_header("Location", location)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *_args):
                pass

        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.root = f"http://127.0.0.1:{cls.server.server_port}"
        cls.base = cls.root + "/v1"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def setUp(self):
        self.responses.clear()
        self.requests.clear()


class BackendContracts(LoopbackHTTP):
    def test_successful_health_and_models(self):
        self.responses.update({"/health": (200, None), "/v1/models": (200, None)})
        self.assertTrue(backend.probe_vllm_health(self.base))
        self.assertTrue(backend.probe_ollama(self.base))

    def test_errors_are_never_healthy(self):
        for status in (301, 302, 307, 308, 400, 401, 403, 404, 405, 429, 500, 503):
            with self.subTest(status=status):
                self.responses.update({path: (status, None)
                                       for path in ("/health", "/v1/models", "/v1")})
                self.assertFalse(backend.probe_vllm_health(self.base))
                self.assertFalse(backend.probe_ollama(self.base))

    def test_redirect_is_not_followed_to_a_successful_login_page(self):
        self.responses.update({"/health": (302, "/login"),
                               "/v1/models": (302, "/login"),
                               "/v1": (302, "/login"), "/login": (200, None)})
        self.assertFalse(backend.probe_vllm_health(self.base))
        self.assertFalse(backend.probe_ollama(self.base))
        self.assertNotIn("/login", self.requests)

    def test_unavailable_health_route_falls_back_to_models(self):
        for status in (404, 405):
            with self.subTest(status=status):
                self.responses.update({"/health": (status, None),
                                       "/v1/models": (200, None)})
                self.assertTrue(backend.probe_vllm_health(self.base))

    def test_unhealthy_engine_or_auth_failure_is_not_masked_by_models(self):
        for status in (401, 403, 429, 500, 503):
            with self.subTest(status=status):
                self.requests.clear()
                self.responses.update({"/health": (status, None),
                                       "/v1/models": (200, None)})
                self.assertFalse(backend.probe_vllm_health(self.base))
                self.assertNotIn("/v1/models", self.requests)

    def test_trailing_slash_preserves_server_root(self):
        self.responses["/health"] = (200, None)
        self.assertTrue(backend.probe_vllm_health(self.base + "/"))
        self.assertEqual(self.requests, ["/health"])

    def test_transport_failure_is_unavailable(self):
        with patch.object(backend.urllib.request, "build_opener", side_effect=OSError):
            self.assertIsNone(backend._http_get(self.base, 0.1))

    def test_router_fallback_remains_false_until_reselected(self):
        choice = backend.select_backend(vllm_probe=lambda: False,
                                        ollama_probe=lambda: False)
        with patch.object(backend, "_http_get", return_value=200) as network:
            kwargs = backend.daemon_kwargs(choice=choice)
            resident = daemon.ResidentDaemon(endpoint=kwargs["endpoint"],
                                             probe=kwargs["probe"])
            resident._update_posture()
            self.assertFalse(resident.serving_local)
            self.assertFalse(kwargs["_sovereign"])
            network.assert_not_called()

    def test_daemon_integration_failure_fails_selftest(self):
        with patch.object(daemon, "ResidentDaemon", side_effect=RuntimeError("broken wiring")):
            with self.assertRaisesRegex(RuntimeError, "broken wiring"):
                backend._selftest()


# Ollama's native /api/tags, as served by Ollama 0.40.11 on 2026-12-28: cloud
# models carry remote_host/remote_model, installed weights do not.
_LOCAL = {"name": "khipu-q4km-eval:latest", "model": "khipu-q4km-eval:latest",
          "details": {"format": "gguf"}}
_KIMI = {"name": "kimi-k3.1-pro:cloud", "model": "kimi-k3.1-pro:cloud",
         "remote_model": "kimi-k3.1-pro", "remote_host": "https://ollama.com"}
_NEMO = {"name": "nemotron-3.5-super:cloud", "model": "nemotron-3.5-super:cloud",
         "remote_model": "nemotron-3.5-super", "remote_host": "https://ollama.com"}


def _tags(*models):
    return (200, None, json.dumps({"models": list(models)}).encode())


class CloudModelSovereignty(LoopbackHTTP):
    """An answering Ollama is not proof the model runs on this machine."""

    def test_cloud_model_is_remote(self):
        self.responses["/api/tags"] = _tags(_LOCAL, _KIMI)
        self.assertEqual(backend.ollama_model_locality(self.base, "kimi-k3.1-pro:cloud"),
                         "remote:https://ollama.com")
        self.assertEqual(self.requests, ["/api/tags"])

    def test_installed_model_is_local(self):
        self.responses["/api/tags"] = _tags(_LOCAL, _KIMI)
        self.assertEqual(backend.ollama_model_locality(self.base, "khipu-q4km-eval:latest"),
                         "local")

    def test_untagged_name_matches_latest(self):
        self.responses["/api/tags"] = _tags(_LOCAL)
        self.assertEqual(backend.ollama_model_locality(self.base, "khipu-q4km-eval"), "local")

    def test_missing_model_is_absent(self):
        self.responses["/api/tags"] = _tags(_LOCAL)
        self.assertEqual(backend.ollama_model_locality(self.base, "qwen2.5-coder:32b"), "absent")

    def test_cloud_tag_is_remote_even_without_remote_host(self):
        self.responses["/api/tags"] = _tags({"name": "gpt-oss:120b-cloud"},
                                            {"name": "kimi-k3.1-pro:cloud"})
        for name in ("gpt-oss:120b-cloud", "kimi-k3.1-pro:cloud"):
            with self.subTest(name=name):
                self.assertTrue(backend.ollama_model_locality(self.base, name)
                                .startswith("remote:"))

    def test_uninstalled_cloud_model_is_absent(self):
        self.responses["/api/tags"] = _tags(_LOCAL)
        self.assertEqual(backend.ollama_model_locality(self.base, "kimi-k3.1-pro:cloud"), "absent")

    def test_any_remote_field_marks_the_model_remote(self):
        for entry in ({"name": "a:latest", "remote_host": ""},
                      {"name": "a:latest", "remote_model": ""},
                      {"name": "a:latest", "remote_model": "a"}):
            with self.subTest(entry=entry):
                self.responses["/api/tags"] = _tags(entry)
                self.assertTrue(backend.ollama_model_locality(self.base, "a").startswith("remote:"))

    def test_cloud_tag_is_remote_when_tags_are_unreadable(self):
        self.assertTrue(backend.ollama_model_locality(self.base, "kimi-k3.1-pro:cloud")
                        .startswith("remote:"))

    def test_unreadable_tags_are_unknown(self):
        cases = {"404": (404, None), "500": (500, None),
                 "redirect": (302, "/login"), "not json": (200, None, b"<html>"),
                 "wrong shape": (200, None, b'{"models": "x"}')}
        self.responses["/login"] = _tags(_LOCAL)
        for label, response in cases.items():
            with self.subTest(label):
                self.responses["/api/tags"] = response
                self.assertEqual(backend.ollama_model_locality(self.base, "khipu-q4km-eval"),
                                 "unknown")

    def _ollama_choice(self, model, *tags):
        self.responses["/v1/models"] = (200, None)
        self.responses["/api/tags"] = _tags(*tags)
        return backend.select_backend(environ={}, ollama_base=self.base, model=model)

    def test_cloud_model_on_answering_ollama_is_not_sovereign(self):
        choice = self._ollama_choice("kimi-k3.1-pro:cloud", _LOCAL, _KIMI, _NEMO)
        self.assertEqual(choice.backend, "ollama")
        self.assertEqual(choice.endpoint, self.base)
        self.assertFalse(choice.sovereign)
        self.assertEqual(choice.model_locality, "remote:https://ollama.com")
        self.assertIn("https://ollama.com", choice.note)
        self.assertIn("sovereign:false", choice.note)

    def test_missing_model_on_answering_ollama_is_not_sovereign(self):
        choice = self._ollama_choice("qwen2.5-coder:32b", _LOCAL)
        self.assertFalse(choice.sovereign)
        self.assertEqual(choice.model_locality, "absent")

    def test_installed_model_on_answering_ollama_is_sovereign(self):
        choice = self._ollama_choice("khipu-q4km-eval:latest", _LOCAL, _KIMI)
        self.assertTrue(choice.sovereign)
        self.assertEqual(choice.model_locality, "local")

    def test_injected_locality_needs_no_network(self):
        choice = backend.select_backend(environ={}, ollama_base=self.base,
                                        ollama_probe=lambda: True,
                                        ollama_locality=lambda: "remote:https://ollama.com",
                                        model="kimi-k3.1-pro:cloud")
        self.assertFalse(choice.sovereign)
        self.assertEqual(self.requests, [])

    def _daemon_posture(self, choice):
        kwargs = backend.daemon_kwargs(choice=choice)
        resident = daemon.ResidentDaemon(endpoint=kwargs["endpoint"], probe=kwargs["probe"])
        resident._update_posture()
        return resident

    def test_daemon_never_claims_sovereign_for_a_cloud_model(self):
        resident = self._daemon_posture(
            self._ollama_choice("kimi-k3.1-pro:cloud", _LOCAL, _KIMI))
        self.assertFalse(resident.serving_local)
        self.assertTrue(resident.posture.startswith("sovereign:false"))
        self.assertNotIn("not reachable", resident.posture)

    def test_daemon_rechecks_locality_each_step(self):
        resident = self._daemon_posture(self._ollama_choice("khipu-q4km-eval:latest", _LOCAL))
        self.assertTrue(resident.serving_local)
        for tags, local in (((_KIMI,), False), ((_LOCAL,), True), ((), False)):
            with self.subTest(tags=[t["name"] for t in tags]):
                self.responses["/api/tags"] = _tags(*tags)
                resident._update_posture()
                self.assertIs(resident.serving_local, local)

class HarvestHealthModelLocality(LoopbackHTTP):
    """GET /healthz must not print sovereign:true for cloud-offloaded models."""

    def _hint(self, tags=None, models=(200, None)):
        """`tags=None` leaves /api/tags unrouted (404); a list is served as JSON."""
        self.responses["/v1/models"] = models
        if tags is not None:
            self.responses["/api/tags"] = _tags(*tags)
        env = {k: v for k, v in os.environ.items()
               if k not in (backend.OLLAMA_ENDPOINT_ENV, backend.INSECURE_LAN_ENV)}
        env[backend.OLLAMA_ENDPOINT_ENV] = self.base
        with patch.dict(os.environ, env, clear=True):
            return harvest_runner.health()["sovereign_hint"]

    def test_only_cloud_models_is_not_sovereign(self):
        hint = self._hint([_KIMI, _NEMO])
        self.assertTrue(hint.startswith("sovereign:false"), hint)
        self.assertIn("kimi-k3.1-pro:cloud", hint)
        self.assertIn("https://ollama.com", hint)

    def test_local_and_cloud_models_is_mixed(self):
        hint = self._hint([_LOCAL, _KIMI])
        self.assertTrue(hint.startswith("sovereign:mixed"), hint)
        self.assertIn("khipu-q4km-eval:latest", hint)
        self.assertIn("kimi-k3.1-pro:cloud", hint)

    def test_only_local_models_is_sovereign(self):
        hint = self._hint([_LOCAL])
        self.assertTrue(hint.startswith("sovereign:true"), hint)
        self.assertIn("khipu-q4km-eval:latest", hint)

    def test_no_installed_models_is_not_sovereign(self):
        hint = self._hint([])
        self.assertTrue(hint.startswith("sovereign:false"), hint)

    def test_unreported_locality_is_unknown(self):
        hint = self._hint(None)
        self.assertTrue(hint.startswith("sovereign:unknown"), hint)
        self.assertIn("/v1/models answered", hint)

    def test_redirected_model_list_is_not_serving(self):
        self.responses["/login"] = (200, None)
        hint = self._hint([_LOCAL], models=(302, "/login"))
        self.assertTrue(hint.startswith("sovereign:false"), hint)
        self.assertIn("not reachable", hint)
        self.assertNotIn("/login", self.requests)

if __name__ == "__main__":
    unittest.main()
