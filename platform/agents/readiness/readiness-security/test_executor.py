"""Fail-closed contracts for the read-only security readiness collector."""

from __future__ import annotations

import base64
import importlib.util
import json
import pathlib
import re
import subprocess
import unittest
from datetime import datetime, timezone
from unittest.mock import patch


MODULE_PATH = pathlib.Path(__file__).with_name("executor.py")
SPEC = importlib.util.spec_from_file_location("readiness_security_executor", MODULE_PATH)
assert SPEC and SPEC.loader
security = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(security)

REPO = "szl-holdings/example"
PLATFORM = "szl-holdings/platform"
HEAD = "a" * 40
OLD = "b" * 40
NOW = datetime(2026, 10, 3, 0, 0, tzinfo=timezone.utc)
PLATFORM_WORKFLOW = (MODULE_PATH.parents[4] / ".github" / "workflows" / "security.yml").read_text(
    encoding="utf-8")
WORKFLOW_FILES = [
    {"name": "sbom.yml", "type": "file"},
    {"name": "trivy.yml", "type": "file"},
    {"name": "secret-scan.yml", "type": "file"},
]


def run(file: str, sha: str = HEAD, conclusion: str = "success", run_id: int = 1) -> dict:
    return {
        "path": f".github/workflows/{file}",
        "head_branch": "main",
        "head_sha": sha,
        "status": "completed",
        "conclusion": conclusion,
        "id": run_id,
        "created_at": f"2026-10-02T{run_id:02d}:00:00Z",
    }


def github_reads(runs: list[dict], repo: str = REPO,
                 workflow_files: list[dict] = WORKFLOW_FILES) -> dict[str, tuple[int, str]]:
    return {
        f"repos/{repo}/contents/.github/workflows?ref={HEAD}": (0, json.dumps(workflow_files)),
        f"repos/{repo}/actions/runs?branch=main&head_sha={HEAD}&per_page=100":
            (0, json.dumps({"total_count": len(runs), "workflow_runs": runs})),
    }


def platform_reads(workflow_content: str = PLATFORM_WORKFLOW, *,
                   workflow_conclusion: str = "success", job_conclusion: str = "success",
                   step_conclusion: str = "success") -> dict[str, tuple[int, str]]:
    files = [*WORKFLOW_FILES, {"name": "security.yml", "type": "file"}]
    runs = [run("sbom.yml", run_id=1), run("trivy.yml", run_id=2),
            run("security.yml", conclusion=workflow_conclusion, run_id=3)]
    responses = github_reads(runs, PLATFORM, files)
    responses[f"repos/{PLATFORM}/contents/.github/workflows/security.yml?ref={HEAD}"] = (
        0, json.dumps({"type": "file", "encoding": "base64", "content":
                       base64.b64encode(workflow_content.encode()).decode()}))
    responses[f"repos/{PLATFORM}/actions/runs/3/jobs?per_page=100"] = (0, json.dumps({
        "total_count": 1, "jobs": [{"id": 300, "name": security.PLATFORM_SECRET_JOB,
                                    "status": "completed", "conclusion": job_conclusion,
                                    "steps": [{"name": security.PLATFORM_SECRET_STEP,
                                               "status": "completed", "conclusion": step_conclusion}]}],
    }))
    return responses


def fake_gh(responses: dict[str, tuple[int, str]]):
    return lambda endpoint: responses.get(endpoint, (1, "gh: server error (HTTP 500)"))


class SecurityReadinessTest(unittest.TestCase):
    def setUp(self) -> None:
        clock = patch.object(security, "_utcnow", return_value=NOW)
        clock.start()
        self.addCleanup(clock.stop)

    def test_inventory_failure_does_not_fall_back_to_static_repos(self) -> None:
        failed = subprocess.CompletedProcess(args=[], returncode=1, stdout="", stderr="denied")
        with patch.object(security.subprocess, "run", return_value=failed):
            result = security.list_repos()
        self.assertEqual(result, {"status": "READ_FAILED", "repos": []})

    def test_empty_or_malformed_inventory_is_unavailable(self) -> None:
        for raw in ("[]", "not-json", '[{"nameWithOwner":"other/repo"}]'):
            with self.subTest(raw=raw), patch.object(
                security.subprocess, "run",
                return_value=subprocess.CompletedProcess(args=[], returncode=0, stdout=raw, stderr=""),
            ):
                self.assertEqual(security.list_repos()["status"], "EMPTY_OR_INVALID")

    def test_inventory_requires_unique_repository_identities_before_archive_filter(self) -> None:
        active = {"nameWithOwner": REPO, "isArchived": False}
        for name, archived in ((REPO, False), (REPO.upper(), False),
                               ("szl-holdings/EXAMPLE", True), ("szl-holdings/", False),
                               ("szl-holdings/example team", False), ("szl-holdings/K", False)):
            rows = [active, {"nameWithOwner": name, "isArchived": archived}]
            result = subprocess.CompletedProcess([], 0, json.dumps(rows), "")
            with self.subTest(name=name, archived=archived), patch.object(
                security.subprocess, "run", return_value=result,
            ):
                self.assertEqual(security.list_repos(), {"status": "EMPTY_OR_INVALID", "repos": []})

    def test_valid_inventory_preserves_repository_spelling_and_archive_status(self) -> None:
        current = "szl-holdings/Example_2.0"
        rows = [{"nameWithOwner": current}, {"nameWithOwner": REPO, "isArchived": True}]
        result = subprocess.CompletedProcess([], 0, json.dumps(rows), "")
        with patch.object(security.subprocess, "run", return_value=result):
            self.assertEqual(security.list_repos(), {
                "status": "OBSERVED", "repos": [current], "archived": [REPO],
            })

    def _head_scan(self, responses, *, count=1, elapsed=0):
        repos = [f"szl-holdings/sample-{i}" for i in range(count)]
        with (
            patch.object(security, "list_repos", return_value={"status": "OBSERVED", "repos": repos}),
            patch.object(security, "gh", side_effect=responses) as api,
            patch.object(security, "workflow_status", return_value=self._workflows("SUCCESS")) as runs,
            patch.object(security, "security_md", return_value={"status": "OBSERVED", "has_contact": True}),
            patch.object(security, "cosign_latest", return_value={"status": "VERIFIED", "verified": True}),
            patch.object(security.time, "monotonic", side_effect=[0, elapsed] + [elapsed] * 10),
            patch.object(security.khipu, "emit", return_value={"receipt": {"signed": True}}) as emit,
        ):
            self.assertEqual(security.main(), 0)
        return emit.call_args.args[1], api.call_count, runs.call_count

    def test_transient_initial_read_restarts_identity_once_before_workflows(self):
        repo = (0, json.dumps({"default_branch": "main"}))
        head = (0, json.dumps({"commit": {"sha": HEAD}}))
        for reason in ("GH_READ_TIMEOUT", "gh: private detail (HTTP 500)", "HTTP 502", "HTTP 503", "HTTP 504"):
            with self.subTest(reason=reason):
                data, calls, runs = self._head_scan([(1, reason), repo, head])
                self.assertEqual((calls, runs, data["overall_verdict"]), (3, 1, "GREEN"))
                self.assertEqual(data["repos"][0]["head_retry"]["stage"], "repository")
                self.assertNotIn("private detail", json.dumps(data))
        data, calls, runs = self._head_scan([repo, (1, "HTTP 503"), repo, head])
        self.assertEqual((calls, runs, data["overall_verdict"]), (4, 1, "GREEN"))
        self.assertEqual(data["repos"][0]["head_retry"],
                         {"stage": "branch", "initial": "HTTP_503", "status": "OBSERVED"})

    def test_denied_ambiguous_or_invalid_head_does_not_retry(self):
        for response in ((1, "HTTP 403"), (1, "HTTP 401"), (1, "HTTP 404"), (1, "HTTP 429"),
                         (1, "HTTP 503 and HTTP 403"), (1, "private detail"), (0, "bad json")):
            with self.subTest(response=response):
                data, calls, runs = self._head_scan([response])
                self.assertEqual((calls, runs, data["overall_verdict"]), (1, 0, "HOLD"))
                self.assertNotIn("head_retry", data["repos"][0])
                self.assertNotIn("private detail", json.dumps(data))

    def test_transient_head_retry_stops_at_branch_change_budget_or_deadline(self):
        transient = (1, "HTTP 502")
        listing = [(0, json.dumps({"default_branch": name})) for name in ("main", "another")]
        data, calls, runs = self._head_scan([listing[0], transient, listing[1],
                                             (0, json.dumps({"commit": {"sha": OLD}}))])
        self.assertEqual((calls, runs, data["overall_verdict"]), (4, 0, "HOLD"))
        self.assertEqual(data["repos"][0]["head"]["status"], "DEFAULT_BRANCH_CHANGED")
        data, calls, runs = self._head_scan([transient] * 5, count=3)
        self.assertEqual((calls, runs, data["overall_verdict"]), (5, 0, "HOLD"))
        self.assertNotIn("head_retry", data["repos"][-1])
        data, calls, runs = self._head_scan([transient], elapsed=23 * 60)
        self.assertEqual((calls, runs, data["overall_verdict"]), (1, 0, "HOLD"))

    def test_head_timeout_has_a_fixed_code_and_never_includes_the_command(self):
        with patch.object(security.subprocess, "run", side_effect=subprocess.TimeoutExpired("private", 30)):
            self.assertEqual(security.repo_head(REPO), {"status": "READ_FAILED", "reason": "TIMEOUT"})

    def test_default_branch_and_exact_head_are_observed(self) -> None:
        responses = {
            f"repos/{REPO}": (0, json.dumps({"default_branch": "main"})),
            f"repos/{REPO}/branches/main": (0, json.dumps({"commit": {"sha": HEAD}})),
        }
        with patch.object(security, "gh", side_effect=fake_gh(responses)):
            self.assertEqual(security.repo_head(REPO), {
                "status": "OBSERVED", "default_branch": "main", "head_sha": HEAD,
            })
        with patch.object(security, "gh", side_effect=fake_gh({})):
            self.assertEqual(security.repo_head(REPO)["status"], "READ_FAILED")

    def test_workflow_directory_and_run_read_failures_cannot_pass(self) -> None:
        with patch.object(security, "gh", side_effect=fake_gh({})):
            observed = security.workflow_status(REPO, "main", HEAD)
        self.assertEqual(observed["listing_status"], "READ_FAILED")
        self.assertTrue(all(value is None for value in observed["present"].values()))

        responses = github_reads([])
        responses[f"repos/{REPO}/actions/runs?branch=main&head_sha={HEAD}&per_page=100"] = (1, "HTTP 500")
        with patch.object(security, "gh", side_effect=fake_gh(responses)):
            observed = security.workflow_status(REPO, "main", HEAD)
        self.assertEqual(observed["runs_status"], "READ_FAILED")
        self.assertTrue(all(value is None for value in observed["recent_success"].values()))

    def test_old_head_success_does_not_satisfy_current_head(self) -> None:
        responses = github_reads([run(file, OLD, run_id=i) for i, file in enumerate(
                                  ("sbom.yml", "trivy.yml", "secret-scan.yml"), 1)])
        with patch.object(security, "gh", side_effect=fake_gh(responses)):
            observed = security.workflow_status(REPO, "main", HEAD)
        self.assertTrue(all(control["status"] == "WRONG_HEAD_RUN"
                            for control in observed["controls"].values()))
        self.assertTrue(all(value is None for value in observed["recent_success"].values()))

    def test_current_head_failure_beats_an_older_success(self) -> None:
        responses = github_reads([
            run("sbom.yml", HEAD, "failure", 5),
            run("sbom.yml", HEAD, "success", 2),
            run("trivy.yml", HEAD, "success", 3),
            run("secret-scan.yml", HEAD, "success", 4),
        ])
        with patch.object(security, "gh", side_effect=fake_gh(responses)):
            observed = security.workflow_status(REPO, "main", HEAD)
        self.assertEqual(observed["controls"]["sbom"]["status"], "RUN_NOT_SUCCESS")
        self.assertFalse(observed["recent_success"]["sbom"])
        self.assertTrue(observed["recent_success"]["trivy"])

    def test_exact_head_success_must_be_within_30_days(self) -> None:
        stale = run("sbom.yml")
        stale["created_at"] = "2026-09-02T00:00:00Z"
        boundary = run("trivy.yml", run_id=2)
        boundary["created_at"] = "2026-09-03T00:00:00Z"
        with patch.object(security, "gh", side_effect=fake_gh(github_reads([stale, boundary]))):
            observed = security.workflow_status(REPO, "main", HEAD)
        self.assertEqual(observed["controls"]["sbom"]["status"], "STALE_RUN")
        self.assertIsNone(observed["recent_success"]["sbom"])
        self.assertEqual(observed["controls"]["trivy"]["status"], "SUCCESS")
        self.assertTrue(observed["recent_success"]["trivy"])
        head = {"status": "OBSERVED"}
        policy = {"status": "OBSERVED", "has_contact": True, "mentions_stale_doctrine": False}
        verdict, reasons = security.repo_verdict(head, observed, policy,
                                                  {"status": "VERIFIED", "verified": True})
        self.assertEqual(verdict, "AMBER")
        self.assertIn("workflow:sbom:STALE_RUN", reasons)

    def test_invalid_or_future_run_timestamp_holds(self) -> None:
        for timestamp in (None, "2026-10-02T05:00:00", "2026-10-03T00:06:00Z",
                          "2026-13-02T05:00:00Z", "9999-12-31T23:59:59-23:59"):
            with self.subTest(timestamp=timestamp):
                latest = run("sbom.yml", run_id=5)
                latest["created_at"] = timestamp
                with patch.object(security, "gh", side_effect=fake_gh(github_reads([
                    latest, run("sbom.yml", run_id=2)
                ]))):
                    observed = security.workflow_status(REPO, "main", HEAD)
                self.assertEqual(observed["controls"]["sbom"]["status"],
                                 "INVALID_RUN_TIMESTAMP")
                self.assertIsNone(observed["recent_success"]["sbom"])

    def test_in_progress_exact_head_run_is_hold(self) -> None:
        pending = run("sbom.yml")
        pending["status"] = "in_progress"
        pending["conclusion"] = None
        with patch.object(security, "gh", side_effect=fake_gh(github_reads([pending]))):
            observed = security.workflow_status(REPO, "main", HEAD)
        self.assertEqual(observed["controls"]["sbom"]["status"], "RUN_IN_PROGRESS")
        self.assertIsNone(observed["recent_success"]["sbom"])

    def test_no_run_at_head_has_explicit_status(self) -> None:
        responses = github_reads([])
        with patch.object(security, "gh", side_effect=fake_gh(responses)):
            observed = security.workflow_status(REPO, "main", HEAD)
        self.assertEqual(observed["controls"]["sbom"]["status"], "NO_CURRENT_HEAD_RUN")

    def test_platform_security_workflow_binds_gitleaks_job_and_scan_step(self) -> None:
        with patch.object(security, "gh", side_effect=fake_gh(platform_reads(
            workflow_conclusion="failure"))):
            observed = security.workflow_status(PLATFORM, "main", HEAD)
        control = observed["controls"]["gitleaks"]
        self.assertTrue(observed["present"]["gitleaks"])
        self.assertEqual(control["status"], "SUCCESS")
        self.assertEqual(control["workflow_files"], ["security.yml"])
        self.assertEqual(control["run_head_sha"], HEAD)
        self.assertEqual(control["run_id"], 3)
        self.assertEqual(control["run_conclusion"], "failure")
        self.assertEqual(control["job_ids"], [300])
        self.assertEqual(control["scan_step"], security.PLATFORM_SECRET_STEP)
        self.assertTrue(observed["recent_success"]["gitleaks"])

    def test_platform_security_workflow_content_failure_cannot_use_secret_named_file(self) -> None:
        responses = platform_reads("jobs:\n  secret-scan:\n    name: Secret Scan (Gitleaks)\n")
        with patch.object(security, "gh", side_effect=fake_gh(responses)):
            observed = security.workflow_status(PLATFORM, "main", HEAD)
        self.assertEqual(observed["controls"]["gitleaks"]["status"], "MISSING_WORKFLOW")
        self.assertFalse(observed["present"]["gitleaks"])
        self.assertIsNone(observed["recent_success"]["gitleaks"])

    def test_platform_security_workflow_rejects_continue_on_error(self) -> None:
        content = PLATFORM_WORKFLOW.replace(
            "  secret-scan:\n", "  secret-scan:\n    continue-on-error: true\n", 1)
        with patch.object(security, "gh", side_effect=fake_gh(platform_reads(content))):
            observed = security.workflow_status(PLATFORM, "main", HEAD)
        self.assertEqual(observed["controls"]["gitleaks"]["status"], "MISSING_WORKFLOW")

    def test_platform_current_scan_step_accepts_crlf_and_unchanged_external_steps(self) -> None:
        for content in (
            PLATFORM_WORKFLOW.replace("\n", "\r\n"),
            PLATFORM_WORKFLOW.replace("name: Install Gitleaks", "name: Reviewed scanner installation", 1),
        ):
            with self.subTest(content=content[:40]), patch.object(
                security, "gh", side_effect=fake_gh(platform_reads(content))
            ):
                observed = security.workflow_status(PLATFORM, "main", HEAD)
                self.assertEqual(observed["controls"]["gitleaks"]["status"], "SUCCESS")

    def test_platform_scan_step_source_changes_require_review(self) -> None:
        mutations = (
            ("scan_args=(detect --source .", "scan_args=(version --source ."),
            ("--redact --exit-code 1", "--redact --exit-code 0"),
            ('gitleaks "${scan_args[@]}" || scan_status=$?', 'echo "scanner skipped"'),
            ('gitleaks "${scan_args[@]}" || scan_status=$?', '# gitleaks "${scan_args[@]}" || scan_status=$?'),
            ('gitleaks "${scan_args[@]}" || scan_status=$?', 'echo \'gitleaks "${scan_args[@]}" || scan_status=$?\''),
            ('gitleaks "${scan_args[@]}" || scan_status=$?', 'gitleaks "${scan_args[@]}" || true'),
            ('exit "$scan_status"', 'exit 0'),
            ('exit "$scan_status"', '# exit "$scan_status"'),
            ('exit "$scan_status"', 'scan_status=0\n          exit "$scan_status"'),
            ("          scan_status=0\n", ""),
            ('PR_BASE_SHA: ${{ github.event.pull_request.base.sha }}', 'PR_BASE_SHA: HEAD'),
            ("      - name: Run Gitleaks — detect committed secrets\n",
             "      - name: Run Gitleaks — detect committed secrets\n        if: false\n"),
            ("        run: |\n          set -euo pipefail\n          node --test scripts/ci/report-gitleaks-findings",
             "        run: |\n          exit 0\n          node --test scripts/ci/report-gitleaks-findings"),
        )
        for before, after in mutations:
            self.assertIn(before, PLATFORM_WORKFLOW)
            content = PLATFORM_WORKFLOW.replace(before, after, 1)
            with self.subTest(change=after), patch.object(
                security, "gh", side_effect=fake_gh(platform_reads(content))
            ) as provider:
                observed = security.workflow_status(PLATFORM, "main", HEAD)
                self.assertEqual(observed["controls"]["gitleaks"]["status"], "MISSING_WORKFLOW")
                self.assertFalse(observed["present"]["gitleaks"])
                self.assertNotIn(f"repos/{PLATFORM}/actions/runs/3/jobs?per_page=100",
                                 [call.args[0] for call in provider.call_args_list])

    def test_platform_repeated_or_renamed_scan_steps_cannot_pass(self) -> None:
        marker = "      - name: Run Gitleaks — detect committed secrets"
        for content in (
            PLATFORM_WORKFLOW.replace(marker, "      - name: Unreviewed scan", 1),
            PLATFORM_WORKFLOW.replace(marker, marker + "\n        run: echo duplicate\n" + marker, 1),
            PLATFORM_WORKFLOW.replace("  secret-scan:\n", "  unrelated-job:\n", 1),
        ):
            with self.subTest(content=content[:40]), patch.object(
                security, "gh", side_effect=fake_gh(platform_reads(content))
            ):
                observed = security.workflow_status(PLATFORM, "main", HEAD)
                self.assertEqual(observed["controls"]["gitleaks"]["status"], "MISSING_WORKFLOW")

    def test_platform_duplicate_jobs_sections_or_secret_job_keys_cannot_pass(self) -> None:
        self.assertIn("  lockfile-integrity:\n", PLATFORM_WORKFLOW)
        for content in (
            PLATFORM_WORKFLOW + "\njobs:\n  alternate:\n    steps: []\n",
            PLATFORM_WORKFLOW.replace("  lockfile-integrity:\n",
                "  secret-scan:\n    name: Alternate\n    steps: []\n\n  lockfile-integrity:\n", 1),
        ):
            with self.subTest(content=content[-60:]), patch.object(
                security, "gh", side_effect=fake_gh(platform_reads(content))
            ) as provider:
                observed = security.workflow_status(PLATFORM, "main", HEAD)
                self.assertEqual(observed["controls"]["gitleaks"]["status"], "MISSING_WORKFLOW")
                self.assertNotIn(f"repos/{PLATFORM}/actions/runs/3/jobs?per_page=100",
                                 [call.args[0] for call in provider.call_args_list])

    def test_platform_security_workflow_unreadable_content_holds(self) -> None:
        responses = platform_reads()
        responses[f"repos/{PLATFORM}/contents/.github/workflows/security.yml?ref={HEAD}"] = (1, "HTTP 500")
        with patch.object(security, "gh", side_effect=fake_gh(responses)):
            observed = security.workflow_status(PLATFORM, "main", HEAD)
        self.assertEqual(observed["controls"]["gitleaks"]["status"], "READ_FAILED")
        self.assertIsNone(observed["present"]["gitleaks"])

    def test_platform_security_workflow_requires_successful_scan_step(self) -> None:
        for job_result, step_result in (("failure", "success"), ("success", "skipped")):
            with self.subTest(job=job_result, step=step_result), patch.object(
                security, "gh", side_effect=fake_gh(platform_reads(
                    workflow_conclusion="failure", job_conclusion=job_result,
                    step_conclusion=step_result))
            ):
                observed = security.workflow_status(PLATFORM, "main", HEAD)
                self.assertEqual(observed["controls"]["gitleaks"]["status"], "JOB_NOT_SUCCESS")
                self.assertFalse(observed["recent_success"]["gitleaks"])
                verdict, reasons = security.repo_verdict(
                    {"status": "OBSERVED"}, observed,
                    {"status": "OBSERVED", "has_contact": True},
                    {"status": "UNVERIFIED", "verified": None})
                self.assertEqual(verdict, "RED")
                self.assertIn("workflow:gitleaks:JOB_NOT_SUCCESS", reasons)

    def test_platform_security_workflow_job_read_failure_holds(self) -> None:
        responses = platform_reads()
        responses[f"repos/{PLATFORM}/actions/runs/3/jobs?per_page=100"] = (1, "HTTP 500")
        with patch.object(security, "gh", side_effect=fake_gh(responses)):
            observed = security.workflow_status(PLATFORM, "main", HEAD)
        self.assertEqual(observed["controls"]["gitleaks"]["status"], "READ_FAILED")
        self.assertIsNone(observed["recent_success"]["gitleaks"])

    def test_platform_security_workflow_success_without_gitleaks_job_is_red(self) -> None:
        responses = platform_reads()
        responses[f"repos/{PLATFORM}/actions/runs/3/jobs?per_page=100"] = (0, json.dumps({
            "total_count": 1, "jobs": [{"id": 300, "name": "Dependency Vulnerability Scan",
                                        "status": "completed", "conclusion": "success", "steps": []}],
        }))
        with patch.object(security, "gh", side_effect=fake_gh(responses)):
            observed = security.workflow_status(PLATFORM, "main", HEAD)
        self.assertEqual(observed["controls"]["gitleaks"]["status"], "MISSING_JOB")
        verdict, reasons = security.repo_verdict(
            {"status": "OBSERVED"}, observed,
            {"status": "OBSERVED", "has_contact": True},
            {"status": "UNVERIFIED", "verified": None})
        self.assertEqual(verdict, "RED")
        self.assertIn("workflow:gitleaks:MISSING_JOB", reasons)

    def test_platform_security_workflow_wrong_head_cannot_use_successful_job(self) -> None:
        responses = platform_reads()
        runs_endpoint = f"repos/{PLATFORM}/actions/runs?branch=main&head_sha={HEAD}&per_page=100"
        responses[runs_endpoint] = (0, json.dumps({"total_count": 3, "workflow_runs": [
            run("sbom.yml", run_id=1), run("trivy.yml", run_id=2),
            run("security.yml", OLD, run_id=3)]}))
        with patch.object(security, "gh", side_effect=fake_gh(responses)) as provider:
            observed = security.workflow_status(PLATFORM, "main", HEAD)
        self.assertEqual(observed["controls"]["gitleaks"]["status"], "WRONG_HEAD_RUN")
        self.assertNotIn(f"repos/{PLATFORM}/actions/runs/3/jobs?per_page=100",
                         [call.args[0] for call in provider.call_args_list])

    def test_platform_security_workflow_stale_run_cannot_use_successful_job(self) -> None:
        responses = platform_reads(workflow_conclusion="failure")
        runs_endpoint = f"repos/{PLATFORM}/actions/runs?branch=main&head_sha={HEAD}&per_page=100"
        stale = run("security.yml", conclusion="failure", run_id=3)
        stale["created_at"] = "2026-09-02T00:00:00Z"
        responses[runs_endpoint] = (0, json.dumps({"total_count": 3, "workflow_runs": [
            run("sbom.yml", run_id=1), run("trivy.yml", run_id=2), stale]}))
        with patch.object(security, "gh", side_effect=fake_gh(responses)) as provider:
            observed = security.workflow_status(PLATFORM, "main", HEAD)
        self.assertEqual(observed["controls"]["gitleaks"]["status"], "STALE_RUN")
        self.assertNotIn(f"repos/{PLATFORM}/actions/runs/3/jobs?per_page=100",
                         [call.args[0] for call in provider.call_args_list])

    def test_security_policy_requires_readable_contact_at_head(self) -> None:
        endpoint = f"repos/{REPO}/contents/SECURITY.md?ref={HEAD}"
        def response(content: str) -> str:
            return json.dumps({"type": "file", "encoding": "base64",
                               "content": base64.b64encode(content.encode()).decode()})
        with patch.object(security, "gh", side_effect=fake_gh({endpoint: (0, response("Security policy"))})):
            self.assertFalse(security.security_md(REPO, HEAD)["has_contact"])
        with patch.object(security, "gh", side_effect=fake_gh({endpoint: (0, response("Email security@example.com"))})):
            self.assertTrue(security.security_md(REPO, HEAD)["has_contact"])
        with patch.object(security, "gh", side_effect=fake_gh({endpoint: (1, "HTTP 500")})):
            self.assertEqual(security.security_md(REPO, HEAD)["status"], "READ_FAILED")
        with patch.object(security, "gh", side_effect=fake_gh({
            endpoint: (0, json.dumps({"type": "file", "encoding": "base64", "content": None}))
        })):
            self.assertEqual(security.security_md(REPO, HEAD)["status"], "INVALID_RESPONSE")

    def test_all_stale_doctrine_markers_are_rejected(self) -> None:
        endpoint = f"repos/{REPO}/contents/SECURITY.md?ref={HEAD}"
        for marker in security.khipu.STALE_DOCTRINE_MARKERS:
            with self.subTest(marker=marker):
                content = f"Contact security@example.com; Doctrine {marker}"
                encoded = base64.b64encode(content.encode()).decode()
                response = json.dumps({"type": "file", "encoding": "base64",
                                       "content": encoded})
                with patch.object(security, "gh", side_effect=fake_gh({endpoint: (0, response)})):
                    observed = security.security_md(REPO, HEAD)
                self.assertTrue(observed["mentions_stale_doctrine"])

    def release_response(self, assets: list[dict]) -> str:
        return json.dumps({"tag_name": "v1", "assets": assets})

    def test_cosign_verifies_downloaded_triple_only_on_cosign_success(self) -> None:
        assets = [{"name": "release-manifest.json", "id": 10},
                  {"name": "release-manifest.json.sig", "id": 11},
                  {"name": "release-manifest.json.crt", "id": 12}]
        with patch.object(security, "gh",
                          return_value=(0, self.release_response(assets))),                 patch.object(security, "_download_asset", return_value=True) as fetch,                 patch.object(security, "_cosign_verify_blob", return_value=0) as verify:
            observed = security.cosign_latest(REPO)
        self.assertEqual(observed["status"], "VERIFIED")
        self.assertIs(observed["verified"], True)
        self.assertEqual(observed["signed_blob"], "release-manifest.json")
        self.assertEqual(len(fetch.call_args_list), 3)
        self.assertEqual(verify.call_args.args[0], REPO)

    def test_cosign_identity_regexp_pins_this_repo_workflows_only(self) -> None:
        pattern = security._cosign_identity_regexp(REPO)
        good = f"https://github.com/{REPO}/.github/workflows/release.yml"
        self.assertIsNotNone(re.fullmatch(pattern, good + "@refs/heads/main"))
        self.assertIsNotNone(re.fullmatch(pattern, good + "@refs/tags/v1"))
        self.assertIsNone(re.fullmatch(pattern, good + "@refs/heads/dev"))
        self.assertIsNone(re.fullmatch(pattern, good + "@refs/pull/1/merge"))
        other = "https://github.com/szl-holdings/other/.github/workflows/x.yml@refs/heads/main"
        self.assertIsNone(re.fullmatch(pattern, other))
        outside = f"https://github.com/{REPO}/scripts/release.yml@refs/heads/main"
        self.assertIsNone(re.fullmatch(pattern, outside))

    def test_cosign_signature_invalid_is_red(self) -> None:
        assets = [{"name": "blob.bin", "id": 1}, {"name": "blob.bin.sig", "id": 2},
                  {"name": "blob.bin.crt", "id": 3}]
        with patch.object(security, "gh",
                          return_value=(0, self.release_response(assets))),                 patch.object(security, "_download_asset", return_value=True),                 patch.object(security, "_cosign_verify_blob", return_value=1):
            observed = security.cosign_latest(REPO)
        self.assertEqual(observed["status"], "SIGNATURE_INVALID")
        self.assertIs(observed["verified"], False)
        verdict, reasons = security.repo_verdict(
            {"status": "OBSERVED"}, {"controls": {}},
            {"status": "OBSERVED", "has_contact": True}, observed)
        self.assertEqual(verdict, "RED")
        self.assertIn("cosign:SIGNATURE_INVALID", reasons)

    def test_cosign_unavailable_or_download_failure_is_hold_not_green(self) -> None:
        assets = [{"name": "blob.bin", "id": 1}, {"name": "blob.bin.sig", "id": 2},
                  {"name": "blob.bin.pem", "id": 3}]
        with patch.object(security, "gh",
                          return_value=(0, self.release_response(assets))),                 patch.object(security, "_download_asset", return_value=True),                 patch.object(security, "_cosign_verify_blob", return_value=None):
            observed = security.cosign_latest(REPO)
        self.assertEqual(observed["status"], "COSIGN_UNAVAILABLE")
        self.assertIsNone(observed["verified"])
        with patch.object(security, "gh",
                          return_value=(0, self.release_response(assets))),                 patch.object(security, "_download_asset", return_value=False):
            observed = security.cosign_latest(REPO)
        self.assertEqual(observed["status"], "DOWNLOAD_FAILED")
        self.assertIsNone(observed["verified"])

    def test_cosign_incomplete_asset_triples_are_red(self) -> None:
        for assets, status in (
            ([{"name": "blob.bin", "id": 1}], "MISSING_SIGNATURE"),
            ([{"name": "blob.bin", "id": 1}, {"name": "blob.bin.sig", "id": 2}],
             "MISSING_CERTIFICATE"),
            ([{"name": "blob.bin.sig", "id": 2}, {"name": "blob.bin.crt", "id": 3}],
             "MISSING_BLOB"),
        ):
            with self.subTest(status=status), patch.object(
                    security, "gh", return_value=(0, self.release_response(assets))):
                observed = security.cosign_latest(REPO)
            self.assertEqual(observed["status"], status)
            self.assertIsNone(observed["verified"])

    def test_archived_repos_are_excluded_and_reported(self) -> None:
        rows = json.dumps([
            {"nameWithOwner": "szl-holdings/active", "isArchived": False},
            {"nameWithOwner": "szl-holdings/frozen", "isArchived": True},
            {"nameWithOwner": "szl-holdings/legacy"},
        ])
        ok = subprocess.CompletedProcess(args=[], returncode=0, stdout=rows, stderr="")
        with patch.object(security.subprocess, "run", return_value=ok):
            result = security.list_repos()
        self.assertEqual(result["status"], "OBSERVED")
        self.assertEqual(result["repos"], ["szl-holdings/active", "szl-holdings/legacy"])
        self.assertEqual(result["archived"], ["szl-holdings/frozen"])

    def test_inventory_of_only_archived_repos_is_unavailable(self) -> None:
        rows = json.dumps([{"nameWithOwner": "szl-holdings/frozen", "isArchived": True}])
        ok = subprocess.CompletedProcess(args=[], returncode=0, stdout=rows, stderr="")
        with patch.object(security.subprocess, "run", return_value=ok):
            self.assertEqual(security.list_repos()["status"], "EMPTY_OR_INVALID")

    def test_archived_exclusion_is_recorded_in_receipt_payload(self) -> None:
        listed = {"status": "OBSERVED", "repos": [], "archived": ["szl-holdings/frozen"]}
        with patch.object(security, "list_repos", return_value=listed),                 patch.object(security.khipu, "emit",
                             return_value={"receipt": {"signed": True}}) as emit:
            self.assertEqual(security.main(), 0)
        payload = emit.call_args.args[1]
        self.assertEqual(payload["archived_excluded"], ["szl-holdings/frozen"])
        self.assertEqual(payload["inventory"], {"status": "OBSERVED"})

    def test_green_requires_every_bound_control_and_verified_release(self) -> None:
        workflows = {
            "controls": {ctrl: {"status": "SUCCESS"} for ctrl in security.REQUIRED_WORKFLOWS},
        }
        head = {"status": "OBSERVED", "default_branch": "main", "head_sha": HEAD}
        policy = {"status": "OBSERVED", "present": True, "has_contact": True,
                  "mentions_stale_doctrine": False}
        verified = {"status": "VERIFIED", "verified": True}
        self.assertEqual(security.repo_verdict(head, workflows, policy, verified), ("GREEN", []))
        verdict, reasons = security.repo_verdict(head, workflows, policy,
                                                 {"status": "UNVERIFIED", "verified": None})
        self.assertEqual(verdict, "AMBER")
        self.assertIn("cosign:UNVERIFIED", reasons)
        policy["has_contact"] = False
        verdict, reasons = security.repo_verdict(head, workflows, policy, verified)
        self.assertEqual(verdict, "RED")
        self.assertIn("SECURITY.md:NO_CONTACT", reasons)

    def _observe(self, first, second, *, heads=None, count=1, inventory="OBSERVED"):
        head = {"status": "OBSERVED", "default_branch": "main", "head_sha": HEAD}
        repos = [f"szl-holdings/example-{n}" for n in range(count)]
        policy = {"status": "OBSERVED", "has_contact": True}
        signature = {"status": "VERIFIED", "verified": True}
        with (
            patch.object(security, "list_repos", return_value={"status": inventory, "repos": repos}),
            patch.object(security, "repo_head", return_value=head, side_effect=heads) as read_head,
            patch.object(security, "workflow_status", side_effect=[first] * count + [second] * count) as runs,
            patch.object(security, "security_md", return_value=policy),
            patch.object(security, "cosign_latest", return_value=signature),
            patch.object(security.khipu, "emit", return_value={"receipt": {"signed": True}}) as emit,
        ):
            self.assertEqual(security.main(), 0)
        emit.assert_called_once()
        return emit.call_args.args[1], runs.call_count, read_head.call_count

    @staticmethod
    def _workflows(state, run_id=42):
        controls = {key: {"status": "SUCCESS", "run_id": i + 1}
                    for i, key in enumerate(security.REQUIRED_WORKFLOWS)}
        controls["sbom"] = {"status": state, "run_id": run_id}
        return {"controls": controls}

    @staticmethod
    def _first_listing(runs):
        with patch.object(security, "gh", side_effect=fake_gh(github_reads(runs))):
            return security.workflow_status(REPO, "main", HEAD)

    def test_empty_head_list_needs_complete_success_on_unchanged_head(self):
        first = self._first_listing([])
        runs = [run(f["name"], run_id=i) for i, f in enumerate(WORKFLOW_FILES, 1)]
        complete = self._first_listing(runs)
        data, calls, reads = self._observe(first, complete)
        self.assertEqual((calls, reads, data["overall_verdict"]), (2, 3, "GREEN"))
        row = data["repos"][0]
        self.assertEqual(row["workflows"], complete)
        self.assertEqual(row["workflow_recheck"]["status"], "CONFIRMED")
        self.assertCountEqual(row["workflow_recheck"]["initial"],
                              [f"workflow:{name}:NO_CURRENT_HEAD_RUN" for name in security.REQUIRED_WORKFLOWS])
        head = {"status": "OBSERVED", "default_branch": "main", "head_sha": HEAD}
        data, _, _ = self._observe(first, complete, heads=[head, head, dict(head, head_sha=OLD)])
        self.assertEqual(data["overall_verdict"], "HOLD")

    def test_first_listing_does_not_substitute_for_incomplete_or_failed_evidence(self):
        runs = [run(f["name"], run_id=i) for i, f in enumerate(WORKFLOW_FILES, 1)]
        first = self._first_listing([])
        for observed, expected in (([], "HOLD"), (runs[:2], "HOLD"),
                                   ([dict(r, head_sha=OLD) for r in runs], "HOLD"),
                                   ([dict(runs[0], conclusion="failure"), *runs[1:]], "RED")):
            with self.subTest(observed=observed):
                data, calls, _ = self._observe(first, self._first_listing(observed))
                self.assertEqual((calls, data["overall_verdict"]), (2, expected))
        for override in ({"run_id": None}, {"run_head_sha": OLD}, {"workflow_files": ["other.yml"]}):
            fresh = self._first_listing(runs)
            fresh["controls"]["sbom"].update(override)
            data, _, _ = self._observe(first, fresh)
            self.assertEqual(data["overall_verdict"], "HOLD")
            self.assertEqual(data["repos"][0]["workflow_recheck"]["status"], "FIRST_RUNS_UNCONFIRMED")

    def test_late_first_run_needs_a_complete_independent_observation(self):
        runs = [run(f["name"], run_id=i) for i, f in enumerate(WORKFLOW_FILES, 1)]
        first = self._first_listing([runs[0], runs[2]])
        for observed, expected in ((runs, "GREEN"), ([runs[1]], "HOLD"),
                                   ([runs[0], runs[2]], "HOLD"),
                                   ([runs[0], dict(runs[1], head_sha=OLD), runs[2]], "HOLD"),
                                   ([runs[0], dict(runs[1], conclusion="failure"), runs[2]], "RED"),
                                   ([dict(runs[0], id=9), *runs[1:]], "HOLD")):
            with self.subTest(observed=observed):
                data, calls, _ = self._observe(first, self._first_listing(observed))
                self.assertEqual((calls, data["overall_verdict"]), (2, expected))
                audit = data["repos"][0]["workflow_recheck"]
                self.assertEqual(audit["initial"], ["workflow:trivy:NO_CURRENT_HEAD_RUN"])
        head = {"status": "OBSERVED", "default_branch": "main", "head_sha": HEAD}
        data, _, _ = self._observe(first, self._first_listing(runs),
                                   heads=[head, head, dict(head, head_sha=OLD)])
        self.assertEqual(data["overall_verdict"], "HOLD")

    def test_missing_and_running_controls_need_one_complete_stable_observation(self):
        runs = [run(f["name"], run_id=i) for i, f in enumerate(WORKFLOW_FILES, 1)]
        pending = dict(runs[0], status="in_progress", conclusion=None)
        first = self._first_listing([pending, runs[1]])
        for observed, expected in (
            (runs, "GREEN"),
            ([pending, *runs[1:]], "HOLD"),
            ([runs[2]], "HOLD"),
            ([dict(runs[0], id=9), *runs[1:]], "HOLD"),
            ([runs[0], dict(runs[1], id=9), runs[2]], "HOLD"),
            ([dict(runs[0], head_sha=OLD), *runs[1:]], "HOLD"),
            ([dict(runs[0], conclusion="failure"), *runs[1:]], "RED"),
        ):
            with self.subTest(expected=expected, ids=[r['id'] for r in observed]):
                data, calls, reads = self._observe(first, self._first_listing(observed))
                self.assertEqual((calls, data["overall_verdict"]), (2, expected))
                row = data["repos"][0]
                self.assertCountEqual(row["workflow_recheck"]["initial"], [
                    "workflow:sbom:RUN_IN_PROGRESS", "workflow:gitleaks:NO_CURRENT_HEAD_RUN"])
                if expected == "GREEN":
                    self.assertEqual(reads, 3)
                    self.assertEqual(row["workflow_recheck"]["status"], "CONFIRMED")

    def test_mixed_listing_rejects_movement_and_unbound_pending_runs(self):
        runs = [run(f["name"], run_id=i) for i, f in enumerate(WORKFLOW_FILES, 1)]
        pending = [dict(r, status="in_progress", conclusion=None) for r in runs[:2]]
        complete = self._first_listing(runs)
        head = {"status": "OBSERVED", "default_branch": "main", "head_sha": HEAD}
        data, calls, _ = self._observe(self._first_listing(pending), complete,
                                       heads=[head, head, dict(head, head_sha=OLD)])
        self.assertEqual((calls, data["overall_verdict"]), (2, "HOLD"))
        for invalid in ({"run_id": None}, {"run_id": 0}, {"run_id": True},
                        {"run_head_sha": OLD}, {"status": "STALE_RUN"}):
            with self.subTest(invalid=invalid):
                first = self._first_listing(pending)
                first["controls"]["sbom"].update(invalid)
                data, calls, _ = self._observe(first, complete)
                self.assertEqual((calls, data["overall_verdict"]), (1, "HOLD"))
                self.assertNotIn("workflow_recheck", data["repos"][0])

    def test_partial_first_listing_must_pin_every_previously_seen_run(self):
        runs = [run(f["name"], run_id=i) for i, f in enumerate(WORKFLOW_FILES, 1)]
        full = self._first_listing(runs)
        first = self._first_listing(runs[:1])
        data, calls, _ = self._observe(first, full)
        self.assertEqual((calls, data["overall_verdict"]), (2, "GREEN"))
        for invalid in ({"run_id": None}, {"run_id": True}, {"run_id": 0},
                        {"run_head_sha": OLD}, {"status": "STALE_RUN"}):
            first = self._first_listing(runs[:1])
            first["controls"]["sbom"].update(invalid)
            data, calls, _ = self._observe(first, full)
            self.assertEqual((calls, data["overall_verdict"]), (1, "HOLD"))

    def test_first_listing_requires_unambiguous_discovery_and_no_other_hold(self):
        first = self._first_listing([])
        for initial in (dict(first, listing_status="READ_FAILED"),
                        dict(first, runs_status="READ_FAILED"), dict(first, present={})):
            data, calls, _ = self._observe(initial, self._workflows("SUCCESS"))
            self.assertEqual((calls, data["overall_verdict"]), (1, "HOLD"))
        row = {"verdict": "AMBER", "workflows": first, "missing_controls": [
            *(f"workflow:{k}:NO_CURRENT_HEAD_RUN" for k in security.REQUIRED_WORKFLOWS),
            "cosign:READ_FAILED"]}
        with patch.object(security, "repo_head") as read_head:
            security._recheck_unsettled([row], float("inf"))
            read_head.assert_not_called()

    def test_unsettled_controls_require_complete_stable_second_observation(self):
        for first in (self._workflows("RUN_IN_PROGRESS"),
                      security._unavailable_workflows("RUN_LIST_CHANGED")):
            with self.subTest(first=first):
                data, calls, reads = self._observe(first, self._workflows("SUCCESS"))
                self.assertEqual((calls, reads), (2, 3))
                self.assertEqual(data["overall_verdict"], "GREEN")
                row = data["repos"][0]
                self.assertEqual(row["missing_controls"], [])
                self.assertTrue(row["workflow_recheck"]["initial"])
                self.assertEqual(row["workflow_recheck"]["status"], "CONFIRMED")

    def test_unsettled_never_promotes_a_moved_head_or_disappearing_run(self):
        head = {"status": "OBSERVED", "default_branch": "main", "head_sha": HEAD}
        changed = dict(head, head_sha=OLD)
        for heads, run_id, expected in (([head, changed], 42, 1), ([head, head, changed], 42, 2),
                                        ([head, head, head], 41, 2), ([head, head, head], 43, 2)):
            with self.subTest(heads=heads, run_id=run_id):
                data, calls, _ = self._observe(self._workflows("RUN_IN_PROGRESS"),
                                               self._workflows("SUCCESS", run_id), heads=heads)
                self.assertEqual(calls, expected)
                self.assertEqual(data["overall_verdict"], "HOLD")
                self.assertEqual(data["repos"][0]["workflows"]["controls"]["sbom"]["run_id"], 42)

    def test_unsettled_second_failure_is_red_and_another_pending_result_stays_held(self):
        for status, verdict in (("RUN_NOT_SUCCESS", "RED"), ("RUN_IN_PROGRESS", "HOLD"),
                                ("RUN_LIST_CHANGED", "HOLD"), ("READ_FAILED", "HOLD")):
            with self.subTest(status=status):
                data, calls, _ = self._observe(self._workflows("RUN_IN_PROGRESS"), self._workflows(status))
                self.assertEqual((calls, data["overall_verdict"]), (2, verdict))

    def test_no_retry_of_terminal_or_unrelated_conditions(self):
        for state, verdict in (("RUN_NOT_SUCCESS", "RED"), ("INVALID_RUN_TIMESTAMP", "HOLD"),
                               ("STALE_RUN", "HOLD"), ("RUN_LIST_DUPLICATE", "HOLD"),
                               ("NO_CURRENT_HEAD_RUN", "HOLD"), ("SUCCESS", "GREEN")):
            with self.subTest(state=state):
                data, calls, _ = self._observe(self._workflows(state), self._workflows("SUCCESS"))
                self.assertEqual((calls, data["overall_verdict"]), (1, verdict))
                self.assertNotIn("workflow_recheck", data["repos"][0])
        data, calls, _ = self._observe(self._workflows("RUN_IN_PROGRESS"),
                                       self._workflows("SUCCESS"), inventory="INVALID_RESPONSE")
        self.assertEqual((calls, data["overall_verdict"]), (1, "HOLD"))

    def test_unsettled_budget_preserves_remaining_holds(self):
        pending = self._workflows("RUN_IN_PROGRESS")
        data, calls, _ = self._observe(pending, self._workflows("SUCCESS"), count=7)
        self.assertEqual((calls, data["overall_verdict"]), (13, "HOLD"))
        self.assertNotIn("workflow_recheck", data["repos"][-1])

    def test_unsettled_recheck_never_starts_after_deadline_or_rate_limit(self):
        row = {"verdict": "AMBER", "missing_controls": ["workflow:sbom:RUN_IN_PROGRESS"]}
        for limited, deadline in ((True, 12), (False, 10)):
            with (
                self.subTest(limited=limited),
                patch.object(security, "_RATE_LIMITED", limited),
                patch.object(security.time, "monotonic", return_value=10),
                patch.object(security, "repo_head") as read_head,
            ):
                security._recheck_unsettled([row], deadline)
                read_head.assert_not_called()
                self.assertNotIn("workflow_recheck", row)

    def test_inventory_failure_emits_a_hold_receipt(self) -> None:
        with patch.object(security, "list_repos", return_value={"status": "READ_FAILED", "repos": []}), \
                patch.object(security.khipu, "emit", return_value={"receipt": {"signed": True}}) as emit:
            self.assertEqual(security.main(), 0)
        payload = emit.call_args.args[1]
        self.assertEqual(payload["meta_verdict"], "AMBER")
        self.assertEqual(payload["overall_verdict"], "HOLD")
        self.assertEqual(payload["inventory"]["status"], "READ_FAILED")
        self.assertEqual(payload["repo_count"], 0)

    def test_rate_limit_stops_remaining_github_reads_and_marks_hold(self) -> None:
        denied = subprocess.CompletedProcess(args=[], returncode=1, stdout="",
                                            stderr="gh: API rate limit exceeded (HTTP 403)")
        with patch.object(security, "list_repos", return_value={
            "status": "OBSERVED", "repos": [REPO, "szl-holdings/second"]
        }), patch.object(security.subprocess, "run", return_value=denied) as provider, \
                patch.object(security.khipu, "emit", return_value={"receipt": {"signed": True}}) as emit:
            self.assertEqual(security.main(), 0)
        provider.assert_called_once()
        payload = emit.call_args.args[1]
        self.assertEqual(payload["overall_verdict"], "HOLD")
        self.assertEqual(payload["repos"][0]["head"]["status"], "RATE_LIMITED")
        self.assertEqual(payload["repos"][1]["head"]["status"], "NOT_ATTEMPTED_RATE_LIMIT")
        self.assertEqual(payload["repos"][1]["verdict"], "AMBER")

    def test_actions_fails_after_emitting_unsigned_receipt(self) -> None:
        with patch.dict(security.os.environ, {"GITHUB_ACTIONS": "true"}), \
                patch.object(security, "list_repos", return_value={"status": "READ_FAILED", "repos": []}), \
                patch.object(security.khipu, "emit", return_value={"receipt": {"signed": False}}) as emit:
            self.assertEqual(security.main(), 1)
        emit.assert_called_once()


if __name__ == "__main__":
    unittest.main()
