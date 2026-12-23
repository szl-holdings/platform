"""Offline promotion-gate contract tests; no network, no credentials, no writes.

Covers the szl-holdings/platform#1175 gates: exact binding, fail-closed
absence, replay determinism, tamper rejection, freshness staleness, the
source-green vs runtime-ready separation, and the rollback-target contract.
"""
from __future__ import annotations

import importlib.util
import json
import os
import unittest
from pathlib import Path

_LIB = Path(__file__).resolve().parent
_SPEC = importlib.util.spec_from_file_location("promotion_gate", _LIB / "promotion_gate.py")
pg = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(pg)

SOURCE = "a" * 40
TREE = "b" * 40
PREVIOUS = "c" * 40
GENERATED = "2026-12-23T12:00:00Z"
EXPIRY_OK = 24 * 3600
NOW_FRESH = "2026-12-24T00:00:00Z"
NOW_STALE = "2026-12-25T00:00:00Z"

LOCK = {"pnpm-lock.yaml": "d" * 64}

CI_OK = [
    {"workflow": "ci", "run_id": 11, "conclusion": "success", "head_sha": SOURCE},
    {"workflow": "Tests", "run_id": 12, "conclusion": "success", "head_sha": SOURCE},
]

RUNTIME_OK = {
    "state": "OBSERVED",
    "provider": "huggingface",
    "repo_id": "SZLHOLDINGS/a11oy",
    "revision": "e" * 40,
    "served_revision": "e" * 40,
    "manifest_path": "docs/huggingface-ecosystem-manifest.json",
    "manifest_sha256": "f" * 64,
    "manifest_observed_at": "2026-12-23T11:00:00Z",
}

PROBES_OK = {
    "state": "OBSERVED",
    "entries": [
        {"kind": "liveness", "name": "a11oy-livez", "url": "https://example.test/api/livez",
         "observed_at": "2026-12-23T11:30:00Z", "response_sha256": "1" * 64,
         "status": "PROCESS_ALIVE", "production_ready": False,
         "scope": "process liveness only; no dependency readiness asserted",
         "endpoint_claim": "LIVENESS_ONLY"},
        {"kind": "build_identity", "name": "a11oy-build-info", "url": "https://example.test/api/build-info",
         "observed_at": "2026-12-23T11:30:00Z", "response_sha256": "2" * 64,
         "status": "OBSERVED", "production_ready": None, "scope": None,
         "endpoint_claim": "BUILD_IDENTITY"},
        {"kind": "storage", "name": "a11oy-storage", "url": "https://example.test/api/a11oy/v1/storage/status",
         "observed_at": "2026-12-23T11:30:00Z", "response_sha256": "3" * 64,
         "status": "OBSERVED", "production_ready": None, "scope": None,
         "endpoint_claim": "STORAGE_STATUS"},
    ],
}

ROLLBACK_OK = {
    "state": "VERIFIED",
    "target_source_commit": PREVIOUS,
    "verified_at": "2026-12-23T11:40:00Z",
    "method": "read-only revision resolution of the prior promotion receipt",
}

APPROVAL_REQUIRED = {"state": "REQUIRED"}


def build(**overrides):
    args = {
        "subject": {"repository": "szl-holdings/platform", "source_commit": SOURCE,
                    "source_tree": TREE, "dependency_locks": dict(LOCK)},
        "ci": [dict(e) for e in CI_OK],
        "runtime": dict(RUNTIME_OK),
        "probes": {"state": "OBSERVED", "entries": [dict(e) for e in PROBES_OK["entries"]]},
        "rollback": dict(ROLLBACK_OK),
        "owner_approval": dict(APPROVAL_REQUIRED),
        "generated_at": GENERATED,
        "freshness_seconds": EXPIRY_OK,
    }
    args.update(overrides)
    return pg.build_receipt(**args)


class BuildLadderTest(unittest.TestCase):
    def test_full_evidence_builds_runtime_ready_candidate(self) -> None:
        receipt = build()
        self.assertEqual(receipt["claim_status"], "RUNTIME_READY_CANDIDATE")
        self.assertEqual(receipt["subject"]["source_commit"], SOURCE)

    def test_missing_runtime_keeps_source_green_only(self) -> None:
        receipt = build(runtime={"state": "SKIPPED"})
        self.assertEqual(receipt["claim_status"], "SOURCE_GREEN_ONLY")

    def test_missing_probe_kind_stays_source_green_only(self) -> None:
        probes = {"state": "OBSERVED", "entries": [e for e in PROBES_OK["entries"] if e["kind"] != "storage"]}
        receipt = build(probes=probes)
        self.assertEqual(receipt["claim_status"], "SOURCE_GREEN_ONLY")

    def test_unverified_rollback_stays_source_green_only(self) -> None:
        receipt = build(rollback={"state": "NONE_DECLARED", "target_source_commit": None})
        self.assertEqual(receipt["claim_status"], "SOURCE_GREEN_ONLY")

    def test_promoted_requires_granted_owner_approval(self) -> None:
        receipt = build(owner_approval={"state": "GRANTED",
                                        "decision_digest": "4" * 64,
                                        "record": "offline-verified owner decision"})
        self.assertEqual(receipt["claim_status"], "PROMOTED")

    def test_liveness_alone_is_never_readiness(self) -> None:
        probes = {"state": "OBSERVED", "entries": [PROBES_OK["entries"][0]]}
        receipt = build(probes=probes)
        self.assertEqual(receipt["claim_status"], "SOURCE_GREEN_ONLY")


class FailClosedTest(unittest.TestCase):
    def expect_error(self, make) -> str:
        with self.assertRaises(pg.PromotionGateError) as caught:
            make()
        return str(caught.exception)

    def test_absent_or_malformed_fields_fail_closed(self) -> None:
        subject = {"repository": "szl-holdings/platform", "source_commit": SOURCE,
                   "source_tree": TREE, "dependency_locks": dict(LOCK)}
        cases = [
            ("SUBJECT_SOURCE_COMMIT_INVALID", {"subject": {**subject, "source_commit": "nothex"}},
             {}),
            ("SUBJECT_SOURCE_COMMIT_INVALID", {"subject": {**subject, "source_commit": None}}, {}),
            ("SUBJECT_SOURCE_TREE_INVALID", {"subject": {**subject, "source_tree": "z" * 41}}, {}),
            ("DEPENDENCY_LOCKS_REQUIRED", {"subject": {**subject, "dependency_locks": {}}}, {}),
            ("DEPENDENCY_LOCK_DIGEST_INVALID",
             {"subject": {**subject, "dependency_locks": {"pnpm-lock.yaml": "short"}}}, {}),
            ("DEPENDENCY_LOCK_NAME_INVALID",
             {"subject": {**subject, "dependency_locks": {"../escape": "d" * 64}}}, {}),
            ("CI_EVIDENCE_REQUIRED", {}, {"ci": []}),
            ("CI_CONCLUSION_NOT_SUCCESS",
             {}, {"ci": [{"workflow": "ci", "run_id": 1, "conclusion": "failure", "head_sha": SOURCE}]}),
            ("CI_HEAD_SHA_NOT_SUBJECT",
             {}, {"ci": [{"workflow": "ci", "run_id": 1, "conclusion": "success", "head_sha": TREE}]}),
            ("CI_DUPLICATE_RUN",
             {}, {"ci": [CI_OK[0], dict(CI_OK[0])]}),
            ("RUNTIME_REVISION_INVALID", {"runtime": {**RUNTIME_OK, "revision": "xyz"}}, {}),
            ("RUNTIME_MANIFEST_DIGEST_INVALID", {"runtime": {**RUNTIME_OK, "manifest_sha256": "f" * 63}}, {}),
            ("RUNTIME_MANIFEST_OBSERVED_AFTER_GENERATED_AT",
             {"runtime": {**RUNTIME_OK, "manifest_observed_at": "2026-12-23T13:00:00Z"}}, {}),
            ("PROBES_ENTRIES_REQUIRED", {"probes": {"state": "OBSERVED", "entries": []}}, {}),
            ("PROBE_URL_NOT_HTTPS",
             {"probes": {"state": "OBSERVED", "entries": [{**PROBES_OK["entries"][0], "url": "http://x"}]}}, {}),
            ("PROBE_RESPONSE_DIGEST_INVALID",
             {"probes": {"state": "OBSERVED", "entries": [{**PROBES_OK["entries"][0], "response_sha256": "1" * 63}]}}, {}),
            ("PROBE_DUPLICATE_KIND",
             {"probes": {"state": "OBSERVED", "entries": PROBES_OK["entries"]
                         + [{**PROBES_OK["entries"][0], "name": "a11oy-livez-2"}]}}, {}),
            ("ROLLBACK_TARGET_IS_SUBJECT", {"rollback": {**ROLLBACK_OK, "target_source_commit": SOURCE}}, {}),
            ("ROLLBACK_TARGET_INVALID", {"rollback": {**ROLLBACK_OK, "target_source_commit": "xyz"}}, {}),
            ("ROLLBACK_VERIFIED_AFTER_GENERATED_AT",
             {"rollback": {**ROLLBACK_OK, "verified_at": "2026-12-23T13:00:00Z"}}, {}),
            ("ROLLBACK_TARGET_WITHOUT_VERIFICATION",
             {"rollback": {"state": "UNAVAILABLE", "target_source_commit": PREVIOUS}}, {}),
            ("OWNER_APPROVAL_STATE_INVALID", {"owner_approval": {"state": "MAYBE"}}, {}),
            ("FRESHNESS_SECONDS_OUT_OF_RANGE", {"freshness_seconds": 1}, {}),
            ("FRESHNESS_SECONDS_OUT_OF_RANGE", {"freshness_seconds": 8 * 24 * 3600}, {}),
        ]
        for expected_code, overrides, replaces in cases:
            with self.subTest(expected_code):
                if replaces:
                    code = self.expect_error(lambda: build(**replaces))
                else:
                    code = self.expect_error(lambda: build(**overrides))
                self.assertEqual(code, expected_code)

    def test_owner_approval_without_rollback_evidence_fails(self) -> None:
        code = self.expect_error(lambda: build(
            owner_approval={"state": "GRANTED"},
            rollback={"state": "NONE_DECLARED", "target_source_commit": None}))
        self.assertEqual(code, "OWNER_APPROVAL_WITHOUT_RUNTIME_EVIDENCE")

    def test_generated_at_must_be_rfc3339_utc(self) -> None:
        code = self.expect_error(lambda: build(generated_at="2026-12-23 12:00:00"))
        self.assertEqual(code, "generated_at_NOT_RFC3339_UTC")


class ReplayAndTamperTest(unittest.TestCase):
    def test_replay_is_byte_identical(self) -> None:
        first = build()
        second = build()
        self.assertEqual(first["receipt_sha256"], second["receipt_sha256"])
        self.assertEqual(pg.canonical_bytes(first), pg.canonical_bytes(second))

    def test_replay_detects_input_drift(self) -> None:
        first = build()
        changed_ci = [dict(CI_OK[0]), {**CI_OK[1], "run_id": 99}]
        second = build(ci=changed_ci)
        self.assertNotEqual(first["receipt_sha256"], second["receipt_sha256"])

    def _verify(self, receipt):
        return pg.verify_receipt(receipt, now=NOW_FRESH)

    def test_fresh_receipt_verifies(self) -> None:
        result = self._verify(build())
        self.assertEqual(result["decision"], "VALID")
        self.assertEqual(result["claim_status"], "RUNTIME_READY_CANDIDATE")

    def test_stale_receipt_is_rejected(self) -> None:
        with self.assertRaises(pg.PromotionGateError) as caught:
            pg.verify_receipt(build(), now=NOW_STALE)
        self.assertEqual(str(caught.exception), "RECEIPT_STALE")

    def test_every_required_field_tamper_is_rejected(self) -> None:
        base = build()
        def without(receipt, *path):
            clone = json.loads(json.dumps(receipt))
            node = clone
            for key in path[:-1]:
                node = node[key]
            del node[path[-1]]
            return clone
        def with_value(receipt, path, value):
            clone = json.loads(json.dumps(receipt))
            node = clone
            for key in path[:-1]:
                node = node[key]
            node[path[-1]] = value
            return clone
        mutations = [
            with_value(base, ["schema"], "szl.promotion-receipt/v2"),
            with_value(base, ["receipt_sha256"], "0" * 64),
            with_value(base, ["claim_status"], "PROMOTED"),
            with_value(base, ["subject", "source_commit"], "9" * 40),
            with_value(base, ["freshness_expiry"], "2026-12-26T00:00:00Z"),
            with_value(base, ["ci", 0, "conclusion"], "failure"),
            with_value(base, ["ci", 0, "run_id"], 424242),
            with_value(base, ["runtime", "revision"], "e" * 39 + "1"),
            with_value(base, ["runtime", "manifest_sha256"], "a" * 64),
            with_value(base, ["probes", "entries", 0, "response_sha256"], "9" * 64),
            with_value(base, ["probes", "entries", 0, "production_ready"], True),
            with_value(base, ["rollback", "target_source_commit"], "9" * 40),
            with_value(base, ["owner_approval", "state"], "GRANTED"),
            without(base, "subject"),
            without(base, "ci"),
            without(base, "runtime"),
            without(base, "probes"),
            without(base, "rollback"),
            without(base, "owner_approval"),
            without(base, "generated_at"),
            without(base, "freshness_expiry"),
            without(base, "claim_status"),
        ]
        for index, mutated in enumerate(mutations):
            with self.subTest(index=index):
                with self.assertRaises(pg.PromotionGateError):
                    self._verify(mutated)

    def test_forged_claim_above_evidence_is_rejected(self) -> None:
        # A forged receipt may recompute the digest, so the ladder is rebuilt
        # from evidence: a PROMOTED claim without a granted owner approval is
        # an unauthorized readiness inference and fails closed even when the
        # digest was recomputed over the forged bytes.
        receipt = build()
        del receipt["receipt_sha256"]
        receipt["claim_status"] = "PROMOTED"
        receipt["receipt_sha256"] = pg.sha256_bytes(pg.canonical_bytes(receipt))
        with self.assertRaises(pg.PromotionGateError) as caught:
            pg.verify_receipt(receipt, now=NOW_FRESH)
        self.assertEqual(str(caught.exception), "CLAIM_STATUS_EXCEEDS_EVIDENCE")

    def test_expected_subject_mismatch_is_rejected(self) -> None:
        with self.assertRaises(pg.PromotionGateError) as caught:
            pg.verify_receipt(build(), now=NOW_FRESH,
                              expected_subject={"source_commit": "9" * 40})
        self.assertEqual(str(caught.exception), "RECEIPT_SUBJECT_MISMATCH")


class RollbackTargetTest(unittest.TestCase):
    def test_rollback_target_is_returned_only_when_verified(self) -> None:
        self.assertEqual(pg.rollback_target_of(build()), PREVIOUS)
        receipt = build(rollback={"state": "NONE_DECLARED", "target_source_commit": None})
        self.assertIsNone(pg.rollback_target_of(receipt))


class RequiredCiCompletenessTest(unittest.TestCase):
    """Source-green requires the complete required workflow set."""

    def test_unobserved_not_subset_of_required_is_rejected(self) -> None:
        with self.assertRaises(pg.PromotionGateError) as caught:
            build(subject={"repository": "szl-holdings/platform", "source_commit": SOURCE,
                           "source_tree": TREE, "dependency_locks": dict(LOCK),
                           "required_ci": {"required": ["ci"], "unobserved": ["Tests"]}})
        self.assertEqual(str(caught.exception), "REQUIRED_CI_UNOBSERVED_NOT_SUBSET")

    def test_incomplete_required_ci_degrades_to_unproven_even_with_runtime(self) -> None:
        receipt = build(subject={"repository": "szl-holdings/platform", "source_commit": SOURCE,
                                 "source_tree": TREE, "dependency_locks": dict(LOCK),
                                 "required_ci": {"required": ["ci", "Tests"], "unobserved": ["Tests"]}})
        self.assertEqual(receipt["claim_status"], "UNPROVEN")
        result = pg.verify_receipt(receipt, now=NOW_FRESH)
        self.assertEqual(result["claim_status"], "UNPROVEN")

    def test_complete_required_ci_builds_runtime_ready_candidate(self) -> None:
        receipt = build(subject={"repository": "szl-holdings/platform", "source_commit": SOURCE,
                                 "source_tree": TREE, "dependency_locks": dict(LOCK),
                                 "required_ci": {"required": ["ci", "Tests"], "unobserved": []}})
        self.assertEqual(receipt["claim_status"], "RUNTIME_READY_CANDIDATE")


class ExecutorTest(unittest.TestCase):
    """Offline executor contract; network and Hub writes are mocked."""

    @classmethod
    def setUpClass(cls) -> None:
        import importlib.util as ilu
        executor_path = _LIB.parent.parent / "promotion-gate" / "executor.py"
        spec = ilu.spec_from_file_location("promotion_gate_executor", executor_path)
        cls.exec = ilu.module_from_spec(spec)
        spec.loader.exec_module(cls.exec)

    def _run(self, http_responses, env, emitted):
        import tempfile
        import unittest.mock as mock
        def fake_http_get(url, token=None, timeout=20.0):
            for fragment, payload in http_responses.items():
                if fragment in url:
                    return payload
            return None
        with tempfile.TemporaryDirectory() as tmp:
            with open(os.path.join(tmp, "pnpm-lock.yaml"), "wb") as handle:
                handle.write(b"lockfileVersion: '9.0'\n")
            cwd = os.getcwd()
            os.chdir(tmp)
            try:
                with mock.patch.dict(os.environ, env, clear=False), \
                        mock.patch.object(self.exec, "http_get", fake_http_get), \
                        mock.patch.object(self.exec.khipu, "emit",
                                          lambda agent, payload: emitted.append((agent, payload))):
                    code = self.exec.main()
            finally:
                os.chdir(cwd)
        return code

    def test_without_checkout_identity_it_fails_closed(self) -> None:
        emitted: list = []
        code = self._run({}, {}, emitted)
        self.assertEqual(code, 1)
        self.assertEqual(emitted, [])

    def _full_env(self):
        return {
            "GITHUB_REPOSITORY": "szl-holdings/platform",
            "GITHUB_SHA": SOURCE,
            "PROMOTION_REQUIRED_WORKFLOWS": "ci,Tests",
            "PROMOTION_HF_SPACE": "SZLHOLDINGS/a11oy",
            "PROMOTION_PROBE_URL": "https://a11oy.test",
            "PROMOTION_ROLLBACK_TARGET": PREVIOUS,
        }

    def _full_responses(self):
        manifest = json.dumps({"observedAt": "2026-12-23T11:00:00Z", "counts": {}}).encode()
        space = json.dumps({"id": "SZLHOLDINGS/a11oy", "sha": "e" * 40,
                            "runtime": {"stage": "RUNNING", "sha": "e" * 40}}).encode()
        return {
            f"/commits/{SOURCE}": json.dumps({"sha": SOURCE, "commit": {"tree": {"sha": TREE}}}).encode(),
            "/actions/workflows/ci/runs": json.dumps({"workflow_runs": [
                {"id": 11, "conclusion": "success", "head_sha": SOURCE, "run_number": 3}]}).encode(),
            "/actions/workflows/Tests/runs": json.dumps({"workflow_runs": [
                {"id": 12, "conclusion": "success", "head_sha": SOURCE, "run_number": 7}]}).encode(),
            "huggingface.co/api/spaces": space,
            f"/{SOURCE}/docs/huggingface-ecosystem-manifest.json": manifest,
            "/api/livez": json.dumps({"status": "PROCESS_ALIVE", "production_ready": False,
                                      "scope": "process liveness only"}).encode(),
            "/api/build-info": json.dumps({"build": {"state": "OBSERVED", "revision": SOURCE},
                                           "receipt_minted": False}).encode(),
            "/api/a11oy/v1/storage/status": json.dumps({"status": "OBSERVED"}).encode(),
            f"/commits/{PREVIOUS}": json.dumps({"sha": PREVIOUS, "commit": {"tree": {"sha": TREE}}}).encode(),
        }

    def test_full_offline_evidence_builds_runtime_ready_candidate(self) -> None:
        emitted: list = []
        code = self._run(self._full_responses(), self._full_env(), emitted)
        self.assertEqual(code, 0)
        self.assertEqual(len(emitted), 1)
        agent, payload = emitted[0]
        self.assertEqual(agent, "promotion-gate")
        receipt = payload["receipt"]
        self.assertEqual(receipt["claim_status"], "RUNTIME_READY_CANDIDATE")
        self.assertEqual(receipt["subject"]["source_commit"], SOURCE)
        self.assertEqual(receipt["rollback"]["target_source_commit"], PREVIOUS)
        liveness = next(e for e in receipt["probes"]["entries"] if e["kind"] == "liveness")
        self.assertIs(liveness["production_ready"], False)
        self.assertNotEqual(receipt["claim_status"], "PROMOTED")

    def test_missing_required_workflow_is_honest_unproven(self) -> None:
        emitted: list = []
        responses = self._full_responses()
        del responses["/actions/workflows/Tests/runs"]
        code = self._run(responses, self._full_env(), emitted)
        self.assertEqual(code, 0)
        receipt = emitted[0][1]["receipt"]
        self.assertEqual(receipt["claim_status"], "UNPROVEN")
        self.assertIn("Tests", emitted[0][1]["ci_required_but_unobserved"])

    def test_rollback_target_that_does_not_resolve_is_unavailable(self) -> None:
        emitted: list = []
        responses = self._full_responses()
        del responses[f"/commits/{PREVIOUS}"]
        code = self._run(responses, self._full_env(), emitted)
        self.assertEqual(code, 0)
        receipt = emitted[0][1]["receipt"]
        self.assertEqual(receipt["claim_status"], "SOURCE_GREEN_ONLY")
        self.assertEqual(receipt["rollback"]["state"], "UNAVAILABLE")

    def test_failed_ci_run_is_never_a_success_entry(self) -> None:
        emitted: list = []
        responses = self._full_responses()
        responses["/actions/workflows/ci/runs"] = json.dumps({"workflow_runs": [
            {"id": 11, "conclusion": "failure", "head_sha": SOURCE, "run_number": 3}]}).encode()
        code = self._run(responses, self._full_env(), emitted)
        self.assertEqual(code, 0)
        receipt = emitted[0][1]["receipt"]
        self.assertEqual(receipt["claim_status"], "UNPROVEN")
        # The failed workflow is never recorded as a success entry.
        self.assertTrue(all(entry["workflow"] != "ci" for entry in receipt["ci"]))
        self.assertIn("ci", receipt["subject"]["required_ci"]["unobserved"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
