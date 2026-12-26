# Incident-to-eval baseline battery (EVOLVE US adoption #2, plan row 7)

Production incidents become versioned regression cases. This battery converts
the estate's own December-2025 incident record into a fixed census of
deterministic eval cases, so the same failure signatures cannot silently
recurcur. It is the first PR of EVOLVE US TOP_10_ADOPTIONS #2
(receipt-to-eval baseline); every later eval-gated admission (for example the
a11oy canary admission stage) builds on it.

## Provenance

- `workorders\evolve-us-master-plan-20261226.md` (sha256
  `26e6de8af10cfa5536f2948b0c0f7de18dfd9bd140833431593e8782cbf12196`),
  Section 2 TOP_10_ADOPTIONS #2 -> Section 1 DEDUPED_DOMAIN_MAP row 7
  (incident/receipt-to-eval loop and CI quality gates).
- `workorders\leaders-study-a11oy-20261226.md` section 1: the three named
  Dec-25/26 incident candidates (UNREVIEWED_DOCKER_RUN cascade, parity
  publication-lag race, grype-suppression drift).
- The INCE-20261225-530-5xx incident record and its post-wake addendum
  (a11oy/amaru/rosie readiness RED cases).

All fixtures are **synthetic and sanitized**: counts, timings, statuses and
public repository refs from the incident record are kept as measured facts;
every token, credential, key id, device id and live endpoint is replaced with
a placeholder. The loader enforces this fail-closed (see Doctrine).

## Census (v1)

| case_id | incident | surface | checks |
| --- | --- | --- | --- |
| ince-20261225-a11oy-khipu-sign-dsse-regression | INCE-20261225-530-5XX.E2 | a11oy | 5 |
| ince-20261225-amaru-readiness-fast404 | INCE-20261225-530-5XX.E1 | amaru | 4 |
| ince-20261225-rosie-readiness-fast404 | INCE-20261225-530-5XX.E1 | rosie | 4 |
| ince-20261225-unreviewed-docker-run-cascade | INCE-20261225-UNREVIEWED-DOCKER-RUN | a11oy | 5 |
| ince-20261225-parity-publication-lag-race | INCE-20261225-PARITY-PUBLICATION-LAG | a11oy | 4 |
| ince-20261225-grype-suppression-drift | INCE-20261225-GRYPE-SUPPRESSION-DRIFT | a11oy | 6 |

## Case schema (`szl.incident.eval/v1`)

Each `evals/incidents/cases/*.json` file is one case:

- `schema` — must be `szl.incident.eval/v1`.
- `case_id` / `eval_id` — lowercase slug; equal at v1 (shared identifier).
- `incident_id`, `trace_id` — stable cross-system identifiers (`trace/<slug>`).
  Cases from the same incident share both (amaru and rosie share E1's).
- `surface` — one of `a11oy`, `amaru`, `rosie`, `platform`, `edge`.
- `sanitized: true` and `source_type: synthetic-sanitized` — required.
- `recorded_facts` — the sanitized measured facts of the incident.
- `advisory_thresholds` — recorded thresholds; advisory until baseline review.
- `regression_checks` — the deterministic census checks (see below).
- `provenance` — plan reference plus source notes.

## Four-pillar rubric

Every check carries exactly one pillar lens; the report scores each pillar
per case and battery-wide:

- **trajectory** — lifecycle attribution: incident boundaries detected in the
  recorded window, cascades attributed to one shared trace, race-vs-drift
  classification.
- **quality** — contract conformance: sanitized signatures classify exactly
  as recorded, with GREEN controls beside every RED signature.
- **security** — fail-closed integrity: blocked stays blocked, unverified is
  never verified, not-attempted is never success, suppressions expire, skips
  and error rows are counted, never hidden.
- **cost_latency** — fail-fast economics: bounded attempts, p99 signatures
  under the recorded bound, remediation cost (one re-run, one suite pass).

## Deterministic check kinds

`cascade-accounting`, `closure-by-version`, `contract-verdict`,
`dsse-envelope-shape`, `fail-fast-signature`, `parity-state`,
`readiness-probe-verdict`, `suppression-review-by`, `verdict-timeline`,
`wheel-run-registration` — implemented in
`scripts/incident-evals/baseline.ts`. Each check's `expect` must deep-equal
the grader's output; any mismatch is drift.

## Doctrine

- **Fail-closed.** Malformed JSON, schema violations, unknown check kinds,
  unsanitized content, duplicate ids — the battery aborts. Nothing is
  silently skipped, and no case is trusted before the sanitization scan.
- **No suppression.** Every failed check is listed in the report with its
  expected and actual result. Findings are never filtered or downgraded.
- **Non-enforcing.** Battery verdicts and thresholds are recorded as
  evidence. Per the plan's constraint note, thresholds stay non-enforcing
  until the baseline review ratifies them; this battery is not a required
  check.
- **Sanitization rules.** Private-key blocks, credential-shaped tokens,
  bearer values and UUID-shaped identifiers are banned outright; URLs are
  limited to `localhost` and `*.example.test`.

## Statistical power

The census itself is deterministic: every case is a fixed check on a fixed
fixture, so any regression is detected with certainty and sampling error is
zero. The report also carries a stochastic reference (one-sided one-sample
normal approximation, alpha = 0.05, power = 0.80) for future model-scored
batteries, and compares it against the observed readiness census (61-104
attempts per endpoint per recorded run) — see the rendered report.

## Run

```bash
node --test scripts/incident-evals/baseline.test.ts   # fail-closed contracts
node scripts/incident-evals/baseline.ts --format markdown
node scripts/incident-evals/baseline.ts --format json
```

## Wiring

`.github/workflows/incident-eval-baseline.yml` runs the contracts and
uploads the deterministic report artifact on every PR/push touching the
battery. It is report-only: it fails on pipeline integrity, never on battery
verdicts. The enforcement path (drift fails the run, thresholds gate) is a
separate review-gated PR after the baseline review.
