# receipt-digest — auditor-readable receipt renderer

A **read-only renderer** that turns one published readiness receipt (the
[SZLHOLDINGS/readiness-runs](https://huggingface.co/datasets/SZLHOLDINGS/readiness-runs)
family: DSSE-style envelope, payloadType `application/vnd.szl.khipu+json`,
body schema `szl.readiness.receipt/v1`) into a deterministic, human/auditor-
readable text digest showing **identity, subject, decision, timestamps and
verification references**.

Built per the EVOLVE US master plan (row 21, TOP-10 adoption 9): *render
machine-first receipts into verifiable human-readable digests* … *without
changing signed bytes*.

## What it does

```bash
python3 platform/agents/readiness/receipt-digest/renderer.py RECEIPT.json
```

prints a digest such as:

```
SZL readiness receipt digest (szl.readiness.receipt-digest/v1)
Read-only rendering of the envelope's own claims; this digest verifies nothing.

identity
  agent:          readiness-reliability
  receipt schema: szl.readiness.receipt/v1
  doctrine:       v11 (749/14/163)
timestamps
  emitted_at_utc: 2026-12-26T17:06:01Z
verification references (claims as recorded; UNVERIFIED here)
  payloadType:    application/vnd.szl.khipu+json
  payloadSha256:  <hex> (recomputed over payload bytes: match)
  signed:         true  [claim only]
  ...
subject and decision (as claimed by the receipt payload)
  flagship a11oy: RED — OPERATOR_AUTH_UNAVAILABLE (healthz 1.0, ...)
  ...
```

## Hard boundaries

- **Read-only.** Reads bytes, prints text. It never signs, re-signs, rewrites,
  uploads or mutates a receipt, and it changes no receipt format, no DSSE
  structure and no signature-verification path (`_lib/khipu.py` and the fleet
  verifiers are untouched by this tool).
- **No cryptographic verification — and none added.** Signature material is
  rendered strictly as the envelope's own claim and labelled UNVERIFIED.
  Verification belongs to `readiness-audit-rift` and the PR admission gate
  against the pinned fleet key (`_lib/fleet_signer.json`). Like
  `dashboard.html`, the renderer never promotes a claim into a proof.
- **Fail-closed.** A malformed receipt (bad base64, tampered payload digest,
  wrong schema, malformed timestamp, inconsistent signature claim, …) is
  refused with one bounded reason; no partial or fabricated digest is printed.
  The only integrity check performed is recomputing the payload SHA-256 and
  comparing it with the envelope's own `payloadSha256` claim — a mismatch
  means the bytes being rendered are not the bytes the envelope describes, so
  rendering fails closed.
- **Stdlib only, no network, no writes.** `base64`, `datetime`,
  `hashlib`, `json`, `sys` — nothing else. Deterministic output (no
  render timestamp), so digests are diffable and pinnable.

## Layout

```text
receipt-digest/
├── README.md          ← you are here
├── renderer.py        ← the renderer (CLI + render_digest API)
└── fixtures/          ← golden verification vectors + auditor fixtures
```

Regressions live in `_lib/test_receipt_digest.py` and run in the standard
offline fleet suite (`readiness-verifier-tests.yml`, Python 3.11/3.12,
stdlib-only first pass) — golden vectors, auditor content contract,
malformed-receipt fail-closed cases, no-verification and no-write proofs.

## Honest scope

- The renderer does not fetch receipts from the Hub and does not resolve the
  dataset directory; point it at receipt files (for example files downloaded
  from `SZLHOLDINGS/readiness-runs`) or call `render_digest(envelope)` from
  Python.
- Digests of real receipts are only as trustworthy as the receipts' own
  claims; an UNVERIFIED digest line is never evidence of a verified
  signature. Khipu sign-route work is out of scope (owned elsewhere).

Author: Yachay <yachay@szlholdings.dev> · Doctrine v11 (LOCKED) · 749/14/163
