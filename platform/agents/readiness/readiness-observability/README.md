# READINESS-OBSERVABILITY

Records per-flagship trace observations and required metric samples.

| | |
|---|---|
| **Schedule** | `40 * * * *` — hourly |
| **Entry point** | `executor.py` |
| **Inputs** | Flagships + OTel collector URL. |
| **Emits** | Trace continuity matrix (does Wire D propagate end to end?). |
| **Pass criteria** | Trace observed at collector for every flagship + all required counters present. |
| **Receipt sink** | `SZLHOLDINGS/readiness-runs` → `receipts/readiness-observability/<date>/<ts>.json` |

## What it does
Sends a sample request to each flagship carrying a unique traceparent header, then curls the OTel collector `/recent` to confirm the trace landed; verifies /metrics endpoints expose the required counters.

Counter presence requires an exact required name in a complete Prometheus text
sample, a finite nonnegative value, well-formed labels and, when present, a
signed 64-bit integer timestamp. Ordinary and quoted metric names are
supported. HELP/TYPE comments, substrings, label values, malformed samples and
an unterminated final line cannot establish presence. Only LF separates
samples; Unicode separator characters inside quoted labels remain data.
This bounded check does
not establish counter type, freshness, monotonicity or operational readiness;
unsupported exposition forms remain unproven. Missing collector configuration
still leaves trace propagation unknown.

## Trace evidence

A configured collector must return a complete OTLP JSON export envelope
(`resourceSpans` only) at `GET /recent`. This is the accepted probe input,
not a claim that the deployed collector supports this readback. For the fresh
request ID, require exactly one server span named `GET /healthz` for v2 organs, `a11oy GET /healthz` for
A11oy or `killinchu GET /healthz` for Killinchu. Require the
expected resource `service.name`, request parent, a fresh child ID, and
timestamps within the observation window. Hosts need synchronized clocks.
Batches of unrelated traces are allowed. The narrow profile can reject
multi-span traces. An unsupported response cannot establish propagation.

Require HTTP 200 on the original health and collector requests. For Amaru,
Rosie and Sentra, additionally require `szl.organ.healthz/v2`, the matching
organ, status `ok`, true `trace_context` and `span_exported`, and a single
sampled traceparent with the exact exported child ID. Other flagships use
the request and span association without assuming that organ response schema.
Redirects, ambiguous JSON, truncated or oversized responses (more than
65,536 bytes), and mere ID mentions cannot pass. Unknown collector configuration
still gives `null`. With a collector configured, `false` means continuity
was not demonstrated, including failures of the endpoint or readback format.
Reject contradictory service, method, route or HTTP status attributes.
The metrics path still inspects complete samples in the first 65,536 bytes.
This sample cannot establish durable retention or fleet readiness.

## How it runs
- **Hourly** via `.github/workflows/readiness-observability.yml` (cron `40 * * * *`).
- **Manually**: `python platform/agents/readiness/readiness-observability/executor.py`
  (set the relevant `*_URL`, `OTEL_COLLECTOR_URL`, `HF_TOKEN`, and
  `KHIPU_SIGNING_KEY_B64` env vars first).

The GitHub Actions job is prepared for a dataset-scoped Hugging Face Trusted
Publisher with these exact inputs: `szl-holdings/platform` on `main`, workflow
filename `readiness-observability.yml` (source path
`.github/workflows/readiness-observability.yml`), resource
`datasets/SZLHOLDINGS/readiness-runs`. Source configuration does not establish
the provider binding. The scheduled job fails closed if the signing key, OIDC
grant or provider exchange is unavailable. Provider binding readback and a
successful signed upload remain required before calling this publisher
operational. Other readiness jobs still use their separate `HF_TOKEN` path.

## Output contract
Every run emits a single Khipu receipt (DSSE envelope) to stdout. A receipt
uploads to the runs dataset only when its fleet signature verifies and either
`HF_TOKEN` is set locally or an exact-target OIDC grant is available in the
GitHub Actions job. The receipt carries a
`payload` with the per-target verdicts and the Doctrine v11 stamp
(`749/14/163`).

## Honesty
This agent never fabricates a green. Missing inputs produce `SKIPPED` /
`NO-RECEIPT` / honest failure states, surfaced verbatim on the dashboard.

---
Doctrine v11 (LOCKED) · 749/14/163 · Author: Yachay <yachay@szlholdings.dev>
