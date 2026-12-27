"""Six-Space startup contract regressions (EVOLVE US row 3 / adoption 6).

Offline, stdlib-only tests pinning the truthful-startup contract for the six
RUNNING product Spaces: the roster, the 60-second bound, the phase model,
truthful health, timestamped monotonic logs, per-Space failure isolation,
fail-closed malformed handling, and that no fleet contract changes.
"""
from __future__ import annotations

import importlib.util
import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import khipu  # noqa: E402  (fleet registry: must remain untouched)

STARTUP_DIR = Path(__file__).resolve().parent.parent / "space-startup"
FIXTURES = STARTUP_DIR / "fixtures"
SPEC = importlib.util.spec_from_file_location(
    "readiness_space_startup_contract", STARTUP_DIR / "startup_contract.py")
contract = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(contract)


def record(**overrides) -> dict:
    base = {
        "schema": contract.FIXTURE_SCHEMA,
        "space": "sentra",
        "scenario": "cold_start",
        "synthetic": True,
        "t0_utc": "2026-12-26T18:00:00Z",
        "startup_seconds": 30.0,
        "dependencies": {"governed_model": "READY", "route_config": "READY"},
        "health": {"claims_ready": True},
        "logs": [
            {"ts": "2026-12-26T18:00:00Z", "event": "container_start"},
            {"ts": "2026-12-26T18:00:02Z", "event": "required_assets_load_begin"},
            {"ts": "2026-12-26T18:00:30Z", "event": "readyz_all_ready"},
        ],
        "expected_phase": contract.PHASE_READY,
    }
    base.update(overrides)
    return base


class SixSpaceRosterTests(unittest.TestCase):
    def test_the_row_three_roster_is_exactly_the_six_running_product_spaces(self) -> None:
        self.assertEqual(
            contract.SIX_SPACES,
            ("a11oy", "sentra", "killinchu", "amaru", "rosie", "khipu-hologram"))

    def test_the_fleet_registry_is_unchanged_and_covered(self) -> None:
        self.assertEqual([fl["name"] for fl in khipu.FLAGSHIPS],
                         ["a11oy", "amaru", "sentra", "killinchu", "rosie"])
        self.assertTrue(set(fl["name"] for fl in khipu.FLAGSHIPS)
                        <= set(contract.SIX_SPACES))

    def test_startup_deadline_is_sixty_seconds(self) -> None:
        self.assertEqual(contract.STARTUP_DEADLINE_SECONDS, 60.0)


class FixtureSuiteTests(unittest.TestCase):
    def test_every_space_fixture_exists_and_passes_all_three_scenarios(self) -> None:
        for space in contract.SIX_SPACES:
            path = FIXTURES / f"{space}.json"
            self.assertTrue(path.is_file(), f"missing fixture: {path}")
            results = contract.evaluate_fixture_bytes(path.read_bytes())
            self.assertEqual([r["scenario"] for r in results],
                             ["cold_start", "loading", "failed_load"])
            self.assertEqual([r["phase"] for r in results],
                             [contract.PHASE_READY, contract.PHASE_LOADING,
                              contract.PHASE_FAILED_LOAD])
            self.assertTrue(all(r["verdict"] == contract.VERDICT_PASS for r in results))

    def test_khipu_hologram_failed_load_covers_the_deadline_alone(self) -> None:
        results = contract.evaluate_fixture_bytes(
            (FIXTURES / "khipu-hologram.json").read_bytes())
        failed = [r for r in results if r["scenario"] == "failed_load"][0]
        self.assertEqual(failed["phase"], contract.PHASE_FAILED_LOAD)
        document = json.loads((FIXTURES / "khipu-hologram.json").read_text())
        states = document["scenarios"][2]["dependencies"]
        self.assertTrue(states)
        self.assertNotIn("FAILED", states.values())

    def test_fixtures_are_synthetic_and_secret_free(self) -> None:
        for space in contract.SIX_SPACES:
            text = (FIXTURES / f"{space}.json").read_text(encoding="utf-8")
            self.assertIn('"synthetic": true', text)
            for banned in ("token", "secret", "password", "authorization", "credential"):
                self.assertNotIn(banned, text.lower(), f"{banned} in {space} fixture")


class ContractRuleTests(unittest.TestCase):
    def test_ready_at_exactly_the_deadline_passes(self) -> None:
        self.assertEqual(contract.evaluate_startup(record(startup_seconds=60.0))["phase"],
                         contract.PHASE_READY)

    def test_bound_exceeded_without_failure_is_failed_load(self) -> None:
        result = contract.evaluate_startup(record(
            startup_seconds=60.1,
            health={"claims_ready": False},
            expected_phase=contract.PHASE_FAILED_LOAD))
        self.assertEqual(result["phase"], contract.PHASE_FAILED_LOAD)
        self.assertEqual(result["verdict"], contract.VERDICT_PASS)

    def test_failed_dependency_is_failed_load_even_within_bound(self) -> None:
        result = contract.evaluate_startup(record(
            scenario="failed_load",
            startup_seconds=12.0,
            dependencies={"governed_model": "FAILED", "route_config": "READY"},
            health={"claims_ready": False},
            expected_phase=contract.PHASE_FAILED_LOAD))
        self.assertEqual(result["phase"], contract.PHASE_FAILED_LOAD)

    def test_ready_claim_while_loading_is_a_violation(self) -> None:
        result = contract.evaluate_startup(record(
            scenario="loading",
            dependencies={"governed_model": "LOADING", "route_config": "READY"},
            health={"claims_ready": True},
            expected_phase=contract.PHASE_LOADING))
        self.assertEqual(result["verdict"], contract.VERDICT_FAIL)
        self.assertIn("truthful_health", result["reason"])

    def test_ready_claim_while_failed_is_a_violation(self) -> None:
        result = contract.evaluate_startup(record(
            dependencies={"governed_model": "FAILED", "route_config": "READY"},
            health={"claims_ready": True},
            expected_phase=contract.PHASE_FAILED_LOAD))
        self.assertEqual(result["verdict"], contract.VERDICT_FAIL)
        self.assertIn("truthful_health", result["reason"])

    def test_health_may_lag_readiness(self) -> None:
        result = contract.evaluate_startup(record(health={"claims_ready": False}))
        self.assertEqual(result["verdict"], contract.VERDICT_PASS)
        self.assertIn("health may lag readiness", " ".join(result["checks"]))

    def test_expected_phase_mismatch_fails_the_record(self) -> None:
        result = contract.evaluate_startup(record(expected_phase=contract.PHASE_LOADING))
        self.assertEqual(result["verdict"], contract.VERDICT_FAIL)
        self.assertIn("expected_phase", result["reason"])


class FailClosedTests(unittest.TestCase):
    def assert_refused(self, value, reason: str) -> None:
        with self.subTest(reason=reason):
            self.assertEqual(contract.contract_error(value), reason)
            with self.assertRaises(contract.StartupContractError) as raised:
                contract.evaluate_startup(value)
            self.assertEqual(str(raised.exception), reason)
            self.assertLessEqual(len(reason), 160)

    def test_record_level_failures(self) -> None:
        self.assert_refused([], "fixture record is not a JSON object")
        self.assert_refused(record(schema="other/v9"), "fixture schema mismatch")
        self.assert_refused(record(space="terra"), "unknown space in fixture")
        self.assert_refused(record(scenario="warm_restart"), "unknown scenario in fixture")
        self.assert_refused(record(synthetic=False),
                            "fixture is not marked synthetic")
        self.assert_refused(record(t0_utc="2026-12-26 18:00:00"),
                            "fixture t0_utc timestamp is missing or malformed")
        self.assert_refused(record(startup_seconds=-1),
                            "fixture startup_seconds is missing or not a non-negative number")
        self.assert_refused(record(startup_seconds=True),
                            "fixture startup_seconds is missing or not a non-negative number")
        self.assert_refused(record(dependencies={}),
                            "fixture dependencies are missing")
        self.assert_refused(record(dependencies={"governed_model": "PENDING"}),
                            "fixture dependency state is not LOADING/READY/FAILED")
        self.assert_refused(record(health={}),
                            "fixture health claims_ready is missing or not a boolean")
        self.assert_refused(record(logs=[]), "fixture logs are missing")
        self.assert_refused(record(logs=[{"event": "container_start"}]),
                            "fixture log line timestamp is missing or malformed")
        self.assert_refused(
            record(logs=[
                {"ts": "2026-12-26T18:00:05Z", "event": "second"},
                {"ts": "2026-12-26T18:00:02Z", "event": "first"},
            ]),
            "fixture log timestamps move backwards")
        self.assert_refused(
            record(logs=[{"ts": "2026-12-25T17:59:59Z", "event": "before_t0"}]),
            "fixture log timestamps move backwards")

    def test_nonfinite_startup_seconds_are_refused(self) -> None:
        for value in (float("nan"), float("inf"), float("-inf")):
            with self.subTest(value=value):
                self.assert_refused(record(startup_seconds=value),
                                    "fixture startup_seconds must be finite")
        # Even valid JSON can overflow to infinity when decoded as a float.
        sample = record(startup_seconds="overflow")
        raw = json.dumps({"synthetic": True, "scenarios": [sample]}).encode()
        with self.assertRaisesRegex(contract.StartupContractError, "must be finite"):
            contract.evaluate_fixture_bytes(raw.replace(b'"overflow"', b"1e999"))

    def test_file_level_failures(self) -> None:
        for raw, reason in ((b"\xff\xfe{}", "fixture file is not UTF-8"),
                            (b"not json", "fixture file is not JSON"),
                            (b"[1]", "fixture file is not a JSON object")):
            with self.subTest(raw=raw):
                with self.assertRaises(contract.StartupContractError) as raised:
                    contract.evaluate_fixture_bytes(raw)
                self.assertEqual(str(raised.exception), reason)
        with self.assertRaises(contract.StartupContractError) as raised:
            contract.evaluate_fixture_bytes(b'{"synthetic": true}')
        self.assertEqual(str(raised.exception), "fixture file carries no scenarios")
        with self.assertRaises(contract.StartupContractError) as raised:
            contract.evaluate_fixture_bytes(b'{"scenarios": [{}]}')
        self.assertEqual(str(raised.exception), "fixture file is not marked synthetic")


class FailureIsolationTests(unittest.TestCase):
    def test_one_failing_space_does_not_fail_the_others(self) -> None:
        good = {space: contract.evaluate_fixture_bytes(
            (FIXTURES / f"{space}.json").read_bytes())
            for space in contract.SIX_SPACES}
        self.assertTrue(all(r["verdict"] == contract.VERDICT_PASS
                            for results in good.values() for r in results))
        tampered = json.loads((FIXTURES / "a11oy.json").read_text())
        tampered["scenarios"][1]["health"] = {"claims_ready": True}
        with tempfile.TemporaryDirectory() as workdir:
            path = Path(workdir) / "a11oy.json"
            path.write_text(json.dumps(tampered), encoding="utf-8")
            results = contract.evaluate_fixture_bytes(path.read_bytes())
        self.assertEqual(results[1]["verdict"], contract.VERDICT_FAIL)
        self.assertEqual(results[0]["verdict"], contract.VERDICT_PASS)
        self.assertEqual(results[2]["verdict"], contract.VERDICT_PASS)


class CommandLineTests(unittest.TestCase):
    def test_all_fixtures_pass_with_exit_zero(self) -> None:
        out = io.StringIO()
        with redirect_stdout(out):
            code = contract.main([str(FIXTURES / f"{space}.json")
                                  for space in contract.SIX_SPACES])
        self.assertEqual(code, 0)
        self.assertEqual(out.getvalue().count("PASS"), 18)
        self.assertNotIn(": FAIL", out.getvalue())

    def test_failing_fixture_exits_one_and_reports_the_reason(self) -> None:
        tampered = json.loads((FIXTURES / "rosie.json").read_text())
        tampered["scenarios"][0]["health"] = {"claims_ready": False}
        tampered["scenarios"][0]["expected_phase"] = contract.PHASE_LOADING
        with tempfile.TemporaryDirectory() as workdir:
            path = Path(workdir) / "rosie.json"
            path.write_text(json.dumps(tampered), encoding="utf-8")
            out, err = io.StringIO(), io.StringIO()
            with redirect_stdout(out), redirect_stderr(err):
                code = contract.main([str(path)])
        self.assertEqual(code, 1)
        self.assertIn("rosie cold_start: FAIL", out.getvalue())
        self.assertIn("expected_phase", err.getvalue())

    def test_missing_file_and_usage(self) -> None:
        err, out = io.StringIO(), io.StringIO()
        with redirect_stderr(err), redirect_stdout(out):
            self.assertEqual(contract.main(["/nonexistent.json"]), 1)
        self.assertIn("cannot read fixture file", err.getvalue())
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(contract.main([]), 2)
        self.assertIn("usage:", out.getvalue())
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(contract.main(["--help"]), 0)

    def test_cli_writes_no_file(self) -> None:
        with tempfile.TemporaryDirectory() as workdir:
            fixture = Path(workdir) / "sentra.json"
            fixture.write_bytes((FIXTURES / "sentra.json").read_bytes())
            before = sorted(p.name for p in Path(workdir).iterdir())
            with redirect_stdout(io.StringIO()):
                code = contract.main([str(fixture)])
            self.assertEqual(code, 0)
            self.assertEqual(sorted(p.name for p in Path(workdir).iterdir()), before)


if __name__ == "__main__":
    unittest.main(verbosity=2)
