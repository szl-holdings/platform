# READINESS-RELIABILITY

Probes flagship liveness, latency, and signed-receipt success.

| | |
|---|---|
| **Schedule** | `0 * * * *` (hourly, UTC) |
| **Entry point** | `executor.py` |
| **Inputs** | List of flagships + their SLO docs. |
| **Emits** | Signed Khipu receipt with a GREEN/AMBER/RED verdict per flagship. |
| **Pass criteria** | >= 99.5% success on /healthz, structurally signed /khipu/sign responses, and independent /khipu/verify; /healthz and /khipu/sign p99 < 800 ms. |
| **Receipt sink** | `SZLHOLDINGS/readiness-runs` → `receipts/readiness-reliability/<date>/<ts>.json` |

## What it does
GET /healthz and /metrics, then perform a bounded diagnostic POST /khipu/sign -> POST /khipu/verify round trip on each flagship for a 60s window. A signing sample succeeds only when it returns a structurally signed DSSE envelope, and verification succeeds only when the independent verifier returns the literal boolean `true`.

## How it runs
- **Hourly** via `.github/workflows/readiness-reliability.yml` (cron `0 * * * *`).
- **Manually**: `python platform/agents/readiness/readiness-reliability/executor.py`
  (set the relevant `*_URL`, `HF_TOKEN`, and
  `KHIPU_SIGNING_KEY_B64` env vars first). A11oy's protected signing probe also
  requires `READINESS_OPERATOR_TOKEN`. It is sent only to the allowlisted A11oy
  HTTPS origins and never to the verifier or another flagship.

## Output contract
Every run emits a single Khipu receipt (DSSE envelope) to stdout and, when
`HF_TOKEN` is set, uploads it to the runs dataset. The receipt carries a
`payload` with the per-target verdicts and the Doctrine v11 stamp
(`749/14/163`).

When signing attempts fail, `endpoints.khipu_sign.failure_counts` records
aggregate counts by HTTP status (`http_100` through `http_599`), `transport`
(no usable status), `oversize` or `invalid_envelope` (a bounded 2xx response
without an acceptable envelope). It omits response bodies, exception text,
headers and request identifiers. The field is absent when no attempted
signing request failed. An unavailable authorization still produces the
separate no-attempt state. These labels describe observations and do not
diagnose the underlying cause. The sample denominators, independent
verification and pass criteria are unchanged.

When signing timings exist, `endpoints.khipu_sign.latency_counts` reports
how many measured attempts took under 800 ms, 800 to under 1500 ms, or
at least 1500 ms. It includes failed attempts with timings and counts
nonfinite or negative durations separately as `invalid`. No timing means
the field is absent. The counters use unrounded timings, so a duration
just below a boundary can display at the boundary after rounding.
The existing p99 calculation and release thresholds remain unchanged.
The counters cannot identify the cause of a slow response.

## Honesty
This agent never fabricates a green. Missing inputs produce `SKIPPED` /
`NO-RECEIPT` / honest failure states, surfaced verbatim on the dashboard. The
signing and verification POSTs are bounded diagnostics. Signing may mint an
in-memory response. Neither probe may append a ledger entry or mutate durable
provider state. Flagships without that contract remain blocked.
Scheduled runs with missing or malformed signer or publisher authority now stop before the probe window with a bounded workflow annotation.

---
Doctrine v11 (LOCKED) -+ 749/14/163 -+ Author: Yachay <yachay@szlholdings.dev>
