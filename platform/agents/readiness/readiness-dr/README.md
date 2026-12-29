# READINESS-DR

Checks flagship NDJSON dumps with a local SQLite round-trip.

| | |
|---|---|
| **Schedule** | `10 5 * * *` - daily (UTC) |
| **Entry point** | `executor.py` |
| **Inputs** | Flagships. |
| **Emits** | Backup-and-restore proof receipts. |
| **Pass criteria** | Every registered target supplies valid data and passes both local restore and private archive readback. |
| **Receipt sink** | `SZLHOLDINGS/readiness-runs` → `receipts/readiness-dr/<date>/<ts>-<sha256>.json` |

## What it does
Fetches each configured flagship's `/unay/dump` response and validates UTF-8
NDJSON. Each nonblank line must contain a JSON object with a nonempty string
`key` and a `value` field. Null values are allowed. Malformed JSON, duplicate
record keys, duplicate JSON fields, and non-finite numbers fail the check.
One invalid line rejects the whole response.

The check loads valid key/value records into fresh in-memory SQLite and reads
back every row, comparing the keys and canonical JSON values with the supplied
records. The proof includes `restore_target: "in-memory SQLite"` and
`verified_rows`. Additional record metadata is outside this integrity check.

Only valid dumps go to the fixed private dataset
`SZLHOLDINGS/readiness-dr-archives`. The job checks its identity and privacy
before writing. The existing workflow identity needs write and read access.
A fresh download of the upload commit must match byte for byte and pass the
same SQLite check. Public receipts report the revision, digest, size, path,
and row counts. They omit source keys, values, endpoints and provider errors.
The independent auditor checks the pinned private bytes and row count. Old
public receipts still use the legacy read path.

## How it runs
- **Daily** via `.github/workflows/readiness-dr.yml` (cron `10 5 * * *`).
- **Manually**: `python platform/agents/readiness/readiness-dr/executor.py`
  (set the relevant `*_URL`, `OTEL_COLLECTOR_URL`, `HF_TOKEN`, and
  `KHIPU_SIGNING_KEY_B64` env vars first).

## Output contract
The executor emits an aggregate `meta_verdict`, a `verified_backups` count
and individual `flagships`. A missing URL or HTTP 404 gives a target
`SKIPPED`. Other request errors, malformed or empty data, restore failure
and missing or unverified uploads give `RED`. A successful local restore
remains visible even when archival fails. The executor emits the receipt
before returning failure for empty, duplicate, partial or failed coverage.
Actions also requires signing and publication. The workflow retains the
public receipt for 14 days when available.

A successful rehearsal covers only supplied key/value data. Source completeness,
freshness, application recovery, LMDB restores, Neon restores and recovery
time and point objectives require separate evidence.

Run the offline regression suite with:

```bash
python -B -S -m unittest discover -s platform/agents/readiness/_lib -p test_dr.py -v
```

---
Doctrine v11 (LOCKED) · 749/14/163 · Author: Yachay <yachay@szlholdings.dev>
