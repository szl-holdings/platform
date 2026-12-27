#!/usr/bin/env python3
"""
SZL space-startup: the truthful-startup contract for the six RUNNING product
Spaces, with offline measurement fixtures.

EVOLVE US master plan row 3 / TOP-10 adoption 6: the six flagship product
Spaces (a11oy, sentra, killinchu, amaru, rosie, khipu-hologram) report
readiness only after their required assets load, with a bounded startup:

- phase model: COLD_START -> LOADING -> READY, or FAILED_LOAD;
- per-Space dependency state (/readyz): every dependency is LOADING, READY or
  FAILED;
- truthful health: a health surface may claim ready ONLY in phase READY (all
  dependencies READY); a ready claim during LOADING or FAILED_LOAD is a
  contract violation — never a green;
- bounded startup: READY after more than 60 seconds is a FAILED_LOAD
  ("startup failure after 60 seconds");
- timestamped logs: every log line carries a UTC ISO-8601 timestamp, and log
  timestamps never move backwards.

This module is an offline contract evaluator. It performs no network call, no
probe, no deployment and no cadence change; it changes no fleet contract (the
readiness executors, khipu.FLAGSHIPS and every workflow are untouched). It
only makes the per-Space startup contract explicit and testable so a startup
failure is isolated to the one Space that failed.

Fixtures in ./fixtures/ are SYNTHETIC (each file says "synthetic": true);
they pin the contract, not live measurements.

Doctrine v11 (LOCKED): 749 declarations / 14 unique axioms / 163 tracked sorries.
"""
from __future__ import annotations

import datetime as _dt
import json
import math
import sys
from typing import Any

FIXTURE_SCHEMA = "szl.space-startup.fixture/v1"
LOG_TIMESTAMP_FORMAT = "%Y-%m-%dT%H:%M:%SZ"
STARTUP_DEADLINE_SECONDS = 60.0
PHASE_COLD_START = "COLD_START"
PHASE_LOADING = "LOADING"
PHASE_READY = "READY"
PHASE_FAILED_LOAD = "FAILED_LOAD"
SCENARIOS = ("cold_start", "loading", "failed_load")
DEPENDENCY_STATES = ("LOADING", "READY", "FAILED")
VERDICT_PASS = "PASS"
VERDICT_FAIL = "FAIL"

# The six RUNNING product Spaces (EVOLVE US row 3). This roster is the
# contract fixture set; it intentionally does not replace or extend the
# reliability executor's khipu.FLAGSHIPS fleet registry.
SIX_SPACES = (
    "a11oy",
    "sentra",
    "killinchu",
    "amaru",
    "rosie",
    "khipu-hologram",
)


class StartupContractError(ValueError):
    """A startup fixture cannot be evaluated. The message is bounded."""


def _clean(value: Any, limit: int = 160) -> str:
    text = "" if value is None else str(value)
    text = "".join(char if char.isprintable() else "?" for char in text)
    return text if len(text) <= limit else text[: limit - 3] + "..."


def _parse_ts(value: Any) -> _dt.datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return _dt.datetime.strptime(value, LOG_TIMESTAMP_FORMAT)
    except ValueError:
        return None


def contract_error(record: Any) -> str | None:
    """Return a bounded reason when a fixture record cannot be evaluated."""
    if not isinstance(record, dict):
        return "fixture record is not a JSON object"
    if record.get("schema") != FIXTURE_SCHEMA:
        return _clean("fixture schema mismatch", 80)
    if record.get("space") not in SIX_SPACES:
        return _clean("unknown space in fixture", 80)
    if record.get("scenario") not in SCENARIOS:
        return _clean("unknown scenario in fixture", 80)
    if record.get("synthetic") is not True:
        return "fixture is not marked synthetic"
    t0 = _parse_ts(record.get("t0_utc"))
    if t0 is None:
        return "fixture t0_utc timestamp is missing or malformed"
    seconds = record.get("startup_seconds")
    if isinstance(seconds, float) and not math.isfinite(seconds):
        return "fixture startup_seconds must be finite"
    if not isinstance(seconds, (int, float)) or isinstance(seconds, bool) or seconds < 0:
        return "fixture startup_seconds is missing or not a non-negative number"
    dependencies = record.get("dependencies")
    if not isinstance(dependencies, dict) or not dependencies:
        return "fixture dependencies are missing"
    for name, state in dependencies.items():
        if not isinstance(name, str) or not name or not name.isprintable():
            return "fixture dependency name is malformed"
        if state not in DEPENDENCY_STATES:
            return _clean("fixture dependency state is not LOADING/READY/FAILED", 100)
    health = record.get("health")
    if not isinstance(health, dict) or not isinstance(health.get("claims_ready"), bool):
        return "fixture health claims_ready is missing or not a boolean"
    logs = record.get("logs")
    if not isinstance(logs, list) or not logs:
        return "fixture logs are missing"
    previous = t0
    for line in logs:
        if not isinstance(line, dict) or not isinstance(line.get("event"), str) \
                or not line["event"]:
            return "fixture log line is malformed"
        stamp = _parse_ts(line.get("ts"))
        if stamp is None:
            return "fixture log line timestamp is missing or malformed"
        if stamp < previous:
            return "fixture log timestamps move backwards"
        previous = stamp
    return None


def _phase(record: dict) -> str:
    dependencies = record["dependencies"]
    if any(state == "FAILED" for state in dependencies.values()):
        return PHASE_FAILED_LOAD
    if record["startup_seconds"] > STARTUP_DEADLINE_SECONDS:
        return PHASE_FAILED_LOAD
    if all(state == "READY" for state in dependencies.values()):
        return PHASE_READY
    return PHASE_LOADING


def evaluate_startup(record: Any) -> dict:
    """Evaluate one synthetic startup fixture against the contract.

    Returns a per-Space, per-scenario result. The verdict is FAIL for any
    contract violation; a FAIL never affects another Space's result.
    """
    reason = contract_error(record)
    if reason is not None:
        raise StartupContractError(reason)
    space = record["space"]
    scenario = record["scenario"]
    phase = _phase(record)
    dependencies = record["dependencies"]
    checks: list[str] = []
    verdict = VERDICT_PASS

    def violation(check: str) -> None:
        nonlocal verdict
        verdict = VERDICT_FAIL
        checks.append(f"{check}: VIOLATION")

    checks.append(f"known_space: ok ({space})")
    checks.append(f"known_scenario: ok ({scenario})")
    checks.append(f"timestamped_logs: ok ({len(record['logs'])} lines, monotonic, UTC)")
    if record["startup_seconds"] <= STARTUP_DEADLINE_SECONDS:
        checks.append(f"bounded_startup: ok ({record['startup_seconds']}s <= "
                      f"{STARTUP_DEADLINE_SECONDS}s)")
    else:
        checks.append(f"bounded_startup: exceeded ({record['startup_seconds']}s > "
                      f"{STARTUP_DEADLINE_SECONDS}s)")
    if record["health"]["claims_ready"]:
        if phase == PHASE_READY:
            checks.append("truthful_health: ok (ready claim in phase READY)")
        else:
            violation(f"truthful_health: ready claim in phase {phase}")
    elif phase == PHASE_READY:
        checks.append("truthful_health: ok (no ready claim; health may lag readiness)")
    else:
        checks.append(f"truthful_health: ok (no ready claim in phase {phase})")
    failed = sorted(name for name, state in dependencies.items() if state == "FAILED")
    if phase == PHASE_FAILED_LOAD and failed:
        checks.append(f"failure_isolation: ok (isolated to {', '.join(failed)})")
    elif phase == PHASE_FAILED_LOAD:
        checks.append(f"failure_isolation: ok (isolated to {space}: startup bound exceeded)")
    else:
        checks.append(f"failure_isolation: ok (no failure in phase {phase})")
    expected = record.get("expected_phase")
    if expected is not None and expected != phase:
        violation(f"expected_phase: fixture expects {expected} but contract computes {phase}")
    else:
        checks.append(f"expected_phase: ok ({phase})")
    result = {
        "schema": "szl.space-startup.evaluation/v1",
        "space": space,
        "scenario": scenario,
        "phase": phase,
        "verdict": verdict,
        "checks": checks,
    }
    if verdict == VERDICT_FAIL:
        result["reason"] = "contract violation: " + "; ".join(
            check for check in checks if check.endswith(": VIOLATION"))
    return result


def evaluate_fixture_bytes(data: bytes) -> list[dict]:
    """Parse one fixture file (one Space, many scenarios) and evaluate each."""
    try:
        document = json.loads(data.decode("utf-8"))
    except UnicodeDecodeError:
        raise StartupContractError("fixture file is not UTF-8") from None
    except (ValueError, TypeError):
        raise StartupContractError("fixture file is not JSON") from None
    if not isinstance(document, dict):
        raise StartupContractError("fixture file is not a JSON object")
    if document.get("synthetic") is not True:
        raise StartupContractError("fixture file is not marked synthetic")
    scenarios = document.get("scenarios")
    if not isinstance(scenarios, list) or not scenarios:
        raise StartupContractError("fixture file carries no scenarios")
    results = []
    for record in scenarios:
        merged = {key: value for key, value in document.items()
                  if key not in ("scenarios",)}
        merged.update(record if isinstance(record, dict) else {})
        results.append(evaluate_startup(merged))
    return results


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in ("-h", "--help"):
        print("usage: startup_contract.py FIXTURE.json [FIXTURE.json ...]")
        print("Evaluate six-Space startup contract fixtures (offline, read-only).")
        return 0 if args else 2
    failures = 0
    for path in args:
        try:
            with open(path, "rb") as handle:
                data = handle.read(8 * 1024 * 1024)
        except OSError:
            print(f"space-startup: cannot read fixture file: {_clean(path)}",
                  file=sys.stderr)
            failures += 1
            continue
        try:
            results = evaluate_fixture_bytes(data)
        except StartupContractError as error:
            print(f"space-startup: refused: {error}", file=sys.stderr)
            failures += 1
            continue
        for result in results:
            mark = "PASS" if result["verdict"] == VERDICT_PASS else "FAIL"
            print(f"{result['space']} {result['scenario']}: {mark} (phase {result['phase']})")
            if result["verdict"] != VERDICT_PASS:
                print(f"  reason: {result['reason']}", file=sys.stderr)
                failures += 1
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
