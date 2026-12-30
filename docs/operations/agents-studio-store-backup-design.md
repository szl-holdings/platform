# D1 `szl-agents-studio-store`: backup design (proposal, nothing enabled)

Excluded from `edge-store-backup.yml` because it holds owner-tagged conversations. Measured 2026-12-16 from the
schema only (no row contents were read): 14 tables, 164 KB. Personal content lives in `conversations.title`,
`messages.content`, `runs.prompt` and `runs.output`. The tables `owner_*_admissions` hold per-owner counters, and
`erasure_receipts` shows the product makes erasure commitments.

## Findings

- The exclusion is only a line in `edge_store_export.py`. The token `CF_EDGE_EXPORT_API_TOKEN` has account-wide D1 read/write, so
  it could already export this database. The control is the script allow-list, so the allow-list change is the decision to review.
- The runner would see plaintext in memory only (same as the Postgres dump). Nothing is logged, and only age ciphertext is stored.
- **Erasure:** a backup keeps data that a user later erases. Backups must therefore be short-lived and the policy must say so.

## Recommended design

1. **Separate recipient.** Encrypt this store to its own age recipient whose private key is held offline by Stephen and is not
   the platform backup key, so a leak of the platform key does not expose conversations. Keep it off the repo variable
   `PLATFORM_BACKUP_AGE_RECIPIENT`; use a new variable `STUDIO_STORE_BACKUP_AGE_RECIPIENT`.
2. **Separate prefix and retention.** `d1/szl-agents-studio-store/`, expiry 30 days, not copied to the offsite repo, so erasure aged out within 30 days.
3. **Separate switch.** `vars.STUDIO_STORE_BACKUP_ENABLED == 'true'`, off by default, plus a step that fails if the manifest or
   job summary would contain a row count per owner (counts and sizes only).
4. **Drill before enabling:** restore into a throwaway D1 or an in-memory SQLite, compare table counts only, delete it.
5. **D1 export locks the database briefly** (Cloudflare documents this): run off-peak and only after the owner confirms the
   product tolerates a short pause.
6. Document the erasure caveat in the privacy notice owned by the product owner.

## Decisions needed from Stephen

- Back up this store at all (yes/no), and the 30-day retention.
- Who holds the offline private key for the studio-store recipient.
- Whether the product owner accepts the erasure caveat.

No conversation data was read, exported or uploaded while writing this.
