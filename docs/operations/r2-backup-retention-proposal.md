# R2 backup retention: proposal (not applied)

Bucket `szl-platform-db-backups` currently has only the default "abort incomplete multipart uploads after 7 days"
rule, so nothing ever expires. Measured 2026-12-16: 16 Postgres dumps (about 4 MB each), the D1 and KV exports
(tiny), and, once #1163 merges, two Analytics Engine day files per run (about 19 MB per day together).

## Proposal (Stephen's call; every rule in the JSON file is `enabled: false`)

| Prefix | Keep | Why |
|---|---|---|
| `platform/` | 90 days | Daily dumps; 90 restore points is far beyond the 6 h Neon history window. About 0.4 GB. |
| `d1/`, `kv/` | 90 days | Daily; tiny. |
| `ae/` | 400 days | Analytics Engine keeps rows about 3 months; this is the only long-term payment evidence. About 7.6 GB at today's volume, which stays under the R2 free tier (10 GB-month) with the rest of the bucket. Shorter loses evidence, longer crosses the free tier. |

Do not expire anything until: (1) the new age key has an offline copy held by Stephen, (2) the offsite copy exists, and
(3) the dry-run below has been reviewed. Expiry is irreversible.

## How to apply (only on Stephen's named yes)

1. Dry run: list objects older than the cutoff per prefix and review the count and the oldest and newest keys
   (the recovered old-key dumps from 2026-12-03 to 2026-12-15 will fall out of the 90-day window on 2027-03-03).
2. Flip the `enabled` flags to true in a copy of `r2-backup-retention.proposed.json`.
3. `PUT /accounts/<id>/r2/buckets/szl-platform-db-backups/lifecycle` with `{ "rules": [...] }`. This **replaces** all rules.
4. Read the rules back and record them in the operations receipt.

Re-evaluate if daily Analytics Engine volume doubles (then 400 days would exceed 10 GB).
