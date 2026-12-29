# SZL Production-Readiness Agent Fleet

Eight self-contained readiness agents that continuously prove the SZL governed-AI
mesh is production-ready — and a ninth role, the **verifier of verifiers**, that
re-checks the other eight so no agent can fake a green.

Doctrine **v11 (LOCKED): 749 / 14 / 163** (declarations / unique axioms / tracked
sorries). Author: **Yachay <yachay@szlholdings.dev>**.

> Built per the Production-Readiness Process research report. **Additive only** —
> these agents are read-only against flagships and repos; they never mutate them.

## The fleet

| # | Agent | Cadence | Emits |
|---|-------|---------|-------|
| 1 | [`readiness-reliability`](./readiness-reliability/) | hourly | GREEN/AMBER/RED per flagship (healthz, khipu/sign, p99) |
| 2 | [`readiness-security`](./readiness-security/) | hourly | per-repo control verdict + missing-controls list |
| 3 | [`readiness-observability`](./readiness-observability/) | hourly | Wire D trace-continuity matrix |
| 4 | [`readiness-operability`](./readiness-operability/) | daily | per-flagship operability score (0..4) |
| 5 | [`readiness-compliance`](./readiness-compliance/) | daily | NIST AI RMF + EU AI Act Art. 12 matrix |
| 6 | [`readiness-docs`](./readiness-docs/) | daily | per-repo docs completeness score (0..7) |
| 7 | [`readiness-dr`](./readiness-dr/) | daily | backup-and-restore proof receipts |
| 8 | [`readiness-audit-rift`](./readiness-audit-rift/) | daily (last) | meta-audit: flags any over-claiming agent |

### Schedule (UTC)
- **Hourly**: reliability `0 * * * *`, security `20 * * * *`, observability `40 * * * *`.
- **Daily**: operability `30 3`, compliance `10 4`, docs `30 4`, dr `10 5`.
- **Daily, after the others** (`10 6`): audit-rift — so it always sees fresh peer receipts.
- All eight share one per-asset lock, `hf-write/dataset/SZLHOLDINGS/readiness-runs`.
  A single writer publishes at a time. The [GitHub Actions queue](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
  holds up to 100 pending runs. Overflow still cancels work. Keep schedules at
  least 10 minutes apart and check receipt freshness after delays. Offline PR
  checks queue separately per workflow and PR, including superseded commits.

## Layout
```
platform/agents/readiness/
├── README.md                 ← you are here
├── dashboard.html            ← green/amber/red matrix (reads readiness-runs)
├── _lib/khipu.py             ← shared: registry, Khipu signing, HF publish
├── readiness-<name>/
│   ├── prompt.md             ← the agent's task prompt
│   ├── executor.py           ← Python entry point (wraps the invocation)
│   └── README.md             ← what it does / when it runs / what it emits
└── (workflows live at .github/workflows/<name>.yml)
```
Each agent's GitHub Actions workflow is shipped at
`.github/workflows/readiness-<name>.yml` (one cron-scheduled job per agent).

## Receipts
Every run emits a **Khipu receipt** — a DSSE-style envelope over a canonical JSON
payload, Ed25519-signed with the fleet key (`KHIPU_SIGNING_KEY_B64`). Receipts are
appended to the runs dataset:

```
SZLHOLDINGS/readiness-runs
  receipts/<agent>/<UTC-date>/<UTC-timestamp>-<envelope-sha256>.json
SZLHOLDINGS/readiness-dr-archives (private)
  dr-dumps/<flagship>/<ts>.ndjson      (validated NDJSON only)
```

The digest suffix is SHA-256 of the exact envelope bytes uploaded to the Hub.
Distinct envelopes published in the same second select distinct filenames;
identical bytes in that second reuse the same filename. This does not provide
global deduplication, transactional append, or a provider readback guarantee.
The directory still uses the signed emission date, while the filename timestamp
uses publication time. The dashboard and audit-rift readers accept both legacy
timestamp-only names and suffixed names. They retain lexical timestamp selection;
ordering among receipts sharing a timestamp is not a causal ordering guarantee.

Offline filename and reader regressions live in
[`_lib/test_publication_identity.py`](./_lib/test_publication_identity.py) and
[`_lib/test_dashboard.mjs`](./_lib/test_dashboard.mjs). Qualification evidence and
remaining operational gates are recorded in the
[publication identity proof packet](../../../audit/READINESS_PUBLICATION_IDENTITY_20261102.md).

If the signing key is absent or invalid, the envelope is honestly marked
`signed:false` and is **not uploaded**. A receipt signed by a different key is
also rejected against the configured fleet signing key — never a fabricated signature (Doctrine
v11 LOCKED 749/14/163 §2 anti-fake-green). Publication has a separate
credential gate: seven jobs still require `HF_TOKEN`, while observability is
prepared for an exact-target OIDC Trusted Publisher. If its credential is
absent or rejected, `published:false` is recorded. Inside GitHub Actions either signing or
publication failure fails the run (`khipu.require_published`); a successful
run proves transport of a verified signed receipt, not that every runtime
probe passed. A local run without credentials remains unsigned/unpublished and
prints a warning.

Every scheduled readiness workflow performs read-only authority checks before
its probe window: a fixed local Ed25519 sign/verify challenge using the effective
`KHIPU_SIGNING_KEY_B64`, followed, in lanes that publish with `HF_TOKEN`, by the
existing exact-dataset `HF_TOKEN` preflight. Observability publishes through HF
OIDC and runs only the signing check. These checks fail early with bounded
categories and expose no secret, signature, provider body, or exception text.
They do not replace the executor's receipt verification, real upload, or
fail-closed publication gate.

Provider failures expose only a fixed publication category derived, when
available, from a plain integer HTTP status. Exception messages, class names,
response bodies and headers are excluded from receipt output and workflow
annotations. A bounded failure still records `published:false` and fails the
GitHub Actions job; it does not establish which stored credential or provider
binding needs repair.

The OIDC path calls the pinned Hub client's OIDC-only exchange and accepts only
a nonempty plain-string access token without whitespace or control characters.
It passes that token explicitly to the uploader. Generic credential discovery
is not used, including when the exchange response is malformed; CI exercises
this boundary against the pinned SDK as well as offline doubles.

## Dashboard
`dashboard.html` is a static, read-only viewer. It lists the latest receipt for
each agent from `SZLHOLDINGS/readiness-runs`. Because no trusted public signer
key is pinned in the browser, it marks fetched verdicts and signing claims
`UNVERIFIED` even if the receipt asserts GREEN and `signed:true`. The audit-rift
agent separately verifies peer receipts against its configured fleet key.
Open the dashboard directly, or host it on the docs site. No build step or
browser secret is needed; it only reads public dataset files.

## Running locally
```bash
pip install huggingface_hub pynacl
export HF_TOKEN=...                  # to publish receipts
export KHIPU_SIGNING_KEY_B64=...     # 32-byte ed25519 seed, base64 (to sign)
export A11OY_URL=... AMARU_URL=... SENTRA_URL=... KILLINCHU_URL=... ROSIE_URL=...
export OTEL_COLLECTOR_URL=...        # for observability
python platform/agents/readiness/readiness-reliability/executor.py
```
With no env set, each agent still runs and emits an honest `SKIPPED` /
unsigned, unpublished receipt — useful for local dry-runs, not a passing
GitHub Actions readiness result.

## Required GitHub configuration
- **Secrets**: `KHIPU_SIGNING_KEY_B64` for signing; `HF_TOKEN` for the seven
  readiness jobs that have not migrated to OIDC.
- **Observability publisher**: a dataset-scoped Hugging Face Trusted Publisher
  for `szl-holdings/platform` on `main`, workflow filename
  `readiness-observability.yml`, resource
  `datasets/SZLHOLDINGS/readiness-runs`. Confirm the provider-side binding
  before relying on the source configuration.
- **Variables**: `A11OY_URL`, `AMARU_URL`, `SENTRA_URL`, `KILLINCHU_URL`,
  `ROSIE_URL`, `OTEL_COLLECTOR_URL`.

## Honesty contract
1. **NO FABRICATION** — missing inputs → `SKIPPED`/`NO-RECEIPT`, not green.
2. **ADDITIVE / read-only** — agents never write to flagships or other repos.
3. **Independently audited** — agent 8 re-derives a sample of every claim.
4. **Doctrine v11 verbatim** — 749/14/163, stamped into every receipt.

---
Author: **Yachay <yachay@szlholdings.dev>** · Doctrine v11 (LOCKED) · 749/14/163

## Source PR readiness admission is not deployment admission

The read-only workflow readiness-pr-admission.yml verifies a fresh signed
public receipt for security and reliability, plus the complete offline flagship
controller contract. It never receives production secrets, signs or publishes
a receipt, opens issues, or performs deployment.

The receipt verifier compares Ed25519 bytes and canonical digests to the
pinned fleet public key in _lib/fleet_signer.json; allows at most 180 minutes
of age; rejects future, RED, skipped, incomplete and unavailable evidence.
Security admission also binds Platform protected main to the PR base SHA.
The scheduled producers and their independent signing/publication requirements
remain unchanged. No source check alone proves runtime deployment or release
readiness. Synthetic negative controls live in pr_public_receipt_gate_spec.py.
