# DR coverage proof for DR-01a219d0

Captured by Codex on an authenticated cloud host from a clean checkout at
e8abfd5851b31b6ec7e7a1ee49198cccfeb49d41. Playwright Chromium 141.0.7390.37 opened
http://127.0.0.1:39803/dashboard.html at 2026-12-29T01:27:49.434304+00:00 in a 1440 by 990 viewport at scale 1.
The server served only the checked-out dashboard over loopback. It stopped
after capture. All eight rows used live public Hub data. Browser signature
claims remain unverified. The December 28 DR receipt reports five skips.

Screenshot SHA-256 is 080b9e5cde85ebb2412fd0784c6b647d1c404dbedda9c5a19778b3ae72f372e6.

## Reproduction

Serve the checked-out platform/agents/readiness/dashboard.html over loopback.
Open the page with Chromium, wait for all eight agent rows, confirm the DR
row reports counts, then capture a full-page PNG. New receipts can change
the counts. No service secrets or fixture injection are required.

## Scope and test results

The executor validates supplied records, requires matching bytes and a second
SQLite restore at the private archive commit, and emits a receipt on coverage
failure. The independent audit checks a sample. A separate recovery drill is
required for the Platform database. No public dump write or production migration
was performed during these checks.

| Cloud command | Exit | Result |
| --- | --- | --- |
| python3 -B -S -m unittest discover -s platform/agents/readiness/_lib -p 'test_*.py' | 0 | 291 tests, 14 optional dependency skips |
| python -B -m unittest discover -s platform/agents/readiness/_lib -p 'test_*.py' | 0 | Python 3.12 with PyNaCl, all 291 passed |
| node --test platform/agents/readiness/_lib/test_dashboard.mjs | 0 | 7 passed on Node 24 |
| git diff --check | 0 | No whitespace errors |
| pnpm typecheck | 1 | Both baseline and candidate lack Turbo in the isolated checkout. Output matched byte for byte. |

No application route changed. The screenshot records the display only.
Provider identity, recovery objectives, archive access and production
authorization require independent verification.
