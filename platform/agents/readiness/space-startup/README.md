# space-startup — the six-Space truthful-startup contract

The EVOLVE US master plan (row 3 / TOP-10 adoption 6) calls for **truthful
readiness** on the six RUNNING product Spaces — `a11oy`, `sentra`,
`killinchu`, `amaru`, `rosie` and `khipu-hologram`: readiness only after
required assets load, bounded startup, and startup measurements that a failing
Space cannot hide. This module makes that contract explicit, offline and
testable — **without changing any fleet contract**: the readiness executors,
`_lib/khipu.py`, the flagship registry and every workflow are untouched
(this directory adds new files only).

## The contract

| rule | meaning |
|---|---|
| phases | `COLD_START` → `LOADING` → `READY`, or `FAILED_LOAD` |
| per-Space dependency state | every `/readyz` dependency is `LOADING`, `READY` or `FAILED` |
| truthful health | a health surface may claim ready **only** in phase `READY` (all dependencies `READY`); a ready claim during `LOADING`/`FAILED_LOAD` is a contract violation, never a green |
| bounded startup | `READY` after more than **60 seconds** is a `FAILED_LOAD` (startup failure after 60 seconds); the bound is inclusive at exactly 60.0s |
| timestamped logs | every log line carries a UTC `%Y-%m-%dT%H:%M:%SZ` timestamp; timestamps never move backwards and never precede `t0` |
| failure isolation | each Space and each scenario evaluates independently; one Space's failure never affects another's verdict |

## Fixtures

`fixtures/<space>.json` — one file per Space, each with the three row-3
scenarios (`cold_start`, `loading`, `failed_load`) as synthetic startup
measurement records: `t0_utc`, `startup_seconds`, dependency states, the
health claim, and a timestamped log timeline. Every file is marked
`"synthetic": true`; the dependency names are illustrative fixture
vocabulary, not observed live dependency inventories, and no fixture contains
a secret. `khipu-hologram` (a static Space) additionally exercises the
deadline-exceeded path with no `FAILED` dependency at all.

## Running

```bash
python3 platform/agents/readiness/space-startup/startup_contract.py \
  platform/agents/readiness/space-startup/fixtures/*.json
```

prints one line per scenario (`PASS`/`FAIL` + computed phase), exit 0 when
every record passes, 1 when any record fails or is refused (bounded reason on
stderr), 2 on usage error. Python API: `evaluate_startup(record)`,
`evaluate_fixture_bytes(data)`, `contract_error(record)`.

Regressions live in `_lib/test_space_startup.py` (roster and fleet-registry
pins, 60-second boundary cases, truthful-health violations, fail-closed
malformed handling, failure isolation, CLI behavior) and run in the standard
offline fleet suite (`readiness-verifier-tests.yml`, Python 3.11/3.12,
stdlib-only first pass).

## Honest scope

- Offline contract evaluation only: no probe, no network call, no cadence
  change, no deployment, no workflow change. Live startup measurement of the
  six Spaces stays with the existing observers (READINESS-RELIABILITY,
  warm-flagships); this contract is what their evidence should satisfy.
- The paid `/data` bucket is excluded (row-3 conflict resolution), no secret
  is read or stored, the a11oy SQLite surface is untouched, and the khipu
  sign route stays with its owning lane.

Author: Yachay <yachay@szlholdings.dev> · Doctrine v11 (LOCKED) · 749/14/163
