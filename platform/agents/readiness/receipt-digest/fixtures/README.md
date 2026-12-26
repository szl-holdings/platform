# receipt-digest fixtures

Synthetic, offline, deterministic fixtures for the renderer's golden
verification vectors and auditor content tests. **No fixture here is a real
receipt, none was ever published, and none carries a signature** — every
envelope is honestly `signed: false` with an empty `signatures` list,
exactly like a local `khipu.emit()` run without `KHIPU_SIGNING_KEY_B64`.

| file | what it pins |
|---|---|
| `readiness_reliability_fixture.json` + `.expected.txt` | a readiness-reliability receipt shaped like the live hourly family (window, pass criteria, per-flagship verdicts incl. `OPERATOR_AUTH_UNAVAILABLE` and `HF_SPACE_AUTH_UNAVAILABLE` reasons) and its exact golden digest |
| `readiness_security_hold_fixture.json` + `.expected.txt` | a readiness-security receipt modeled on the real published HOLD evidence at `receipts/readiness-security/2026-12-25/2026-12-25T22-38-11Z-bfd591a6472c02e063729f044bedb6d9ed30a8f16e4dd5a56ec8767494a956f2.json` (AMBER overall, RED fleet meta, `RUN_LIST_LIMIT_REACHED` missing controls, HOLD evidence states) — values are a small synthetic subset, never the live dataset bytes |

Both fixtures are regenerated deterministically by the values committed here;
`payloadSha256` is the real SHA-256 of each fixture's canonical payload
bytes, so the renderer's integrity check exercises the same path as on live
receipts. Signature-claim rendering is covered by inline synthetic envelopes
in `_lib/test_receipt_digest.py` (also never signed, never published).
