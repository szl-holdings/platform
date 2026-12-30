# Cloudflare edge stores (D1, KV, other R2 buckets): backup plan

Status: **PLAN (docs only).** Nothing in this document is enabled, scheduled or provisioned. It does not
choose an off-account or second-copy destination (that is **Stephen's call**), does not change any bucket,
binding, token or workflow, and contains no secrets (secret **names** only).

Prepared: December 3, 2026, evening (ET), by Qullqa (SZL Database Engineer), from the A13 restore-from-zero
inventory and a restore drill of the R2 Neon backup object (below). Reviewed by Kimi Pro (`kimi-k3.1-pro:cloud`
through Ollama on the BETTERWITHAGE laptop); its corrections are folded in: scheduled-run wording, restore-stage vs
end-to-end RTO, RPO samples vs policy, D1 Time Travel unverified (a 404 is not proof it is unavailable), and the
agents-studio data-sharing gate.

## 1. Where things stand

| Store | Backup today | Notes |
|---|---|---|
| Neon `szl-platform` (Postgres) | **Yes**: daily age-encrypted `pg_dump` to private R2 `szl-platform-db-backups` (`db-backup.yml`, `PLATFORM_BACKUP_ENABLED=true`) | R2 object `platform/2026/12/03/platform-20261203T130837Z/…dump.age` restore-drilled Dec 3, ~7:03 PM ET: PASS 11/11 (see §2) |
| D1 `szl-asset-registry` (`a6a4e23d-…`) | None evidenced | 13 tables; schema in git `szl-holdings/szl-asset-registry` `registry_db/migrations/0001–0004` |
| D1 `szl-agents-studio-store` (`27edfa50-…`) | None evidenced | 14 tables; schema in git `szl-holdings/agents-studio` `hosted/edge/`; holds owner-tagged conversations and receipts |
| D1 `szl-billing` | Not provisioned | Declared with a placeholder id only |
| KV `szl-outside-monitor-state` (`e6dc4856-…`) | None evidenced | Key inventory not listed (avoid exposure) |
| Analytics Engine `x402_revenue`, `szl_guard_events` | Daily per-day export (`ae/…`), see restore-grants-and-second-copies.md §3 | ~3-month retention in Analytics Engine; only record of guard payment decisions |
| R2 `szl-release-artifacts` | None | 1 object (`README.md`, 809 B) |
| R2 `szl-model-artifacts`, `szl-mesh-artifacts` | None | Empty |
| Queues `szl-mesh-dispatch`, `szl-mesh-kill` | n/a | In-flight messages are not a durable store |

All of these live in **one Cloudflare account**, the same account as the Neon backup bucket. A same-account
copy protects against accidental deletion or a bad migration; it does not protect against loss of the account.

## 2. Evidence from the R2 restore drill (Dec 3, 2026, ~7:03 PM ET)

- Source: the R2 object itself, fetched with the bucket-scoped read credential; decrypted with the box age identity.
- Target: a fresh expiring Neon branch (child of `main`), reached through the WebSocket/443 relay. Branch deleted after the drill.
- Result: **PASS 11/11**. 1,063 tables, 148 drizzle migrations, 63 manual migrations, equal to Neon `main` and to repo `main` `ed29bd93`.
- Restore-stage time (create scratch DB, decrypt, `pg_restore`): 85.2 s. R2 download about 5 s more. This is **not**
  end-to-end RTO: branch creation, role/grant re-apply, validation, app reconfiguration and cutover are extra.
- Backup age at drill (RPO sample): 10 h 56 min. The scheduled 2:23 AM ET run had not yet produced a second object,
  and no scheduled run has succeeded yet (the only success is a manual dispatch). No recurring RPO is claimed.
- **Roles/grants are not in the dump** (`--no-owner --no-acl`, platform#1126): after restore all 1,063 tables were owned by
  `platform_owner` (main: `platform_migrator`), and `platform_app` INSERT / `audit_ro` SELECT were missing (main: present).
  A real restore needs a role/grant re-apply step (see §5).

## 3. Proposed backup design per store

Proposed prefixes below (`d1/…`, `kv/…`, `r2/…`) are inside the existing bucket `szl-platform-db-backups` and are
proposals only. Using them must not change bucket access, visibility or the existing `platform/` objects; if the current
writer cannot write new prefixes without an access change, stop. Off-account destinations are Stephen's call.

Common rules: encrypt client-side with `age` to the existing public recipient (`vars.PLATFORM_BACKUP_AGE_RECIPIENT`)
before anything is written to storage; write a manifest with sha256, byte size, object/key/table counts and export time;
upload data first and the manifest last (a manifest means the export is complete); never write plaintext to disk where the
tool can stream (`export | age -r …`).

### 3.1 D1 `szl-asset-registry`
- Export: `wrangler d1 export szl-asset-registry --remote --output <file>.sql` (read-only on the database), or the D1 export REST API.
- Encryption: stream the SQL into `age`.
- Candidate same-account location: prefix `d1/szl-asset-registry/` (proposal only; confirm with Stephen before enabling).
- Cadence: daily, offset from the Neon backup (07:23 UTC). Retention: proposal 30 daily copies, owner decides.
- Restore: create a new D1, `wrangler d1 execute <new> --remote --file <decrypted>.sql`; never import over the live database.
- Drill: restore into a throwaway D1, compare table/view counts (13 tables + 2 views) and per-table row counts with the manifest, delete the throwaway D1.
- D1 Time Travel (in-place point-in-time restore inside Cloudflare) is a rollback aid, not a backup. The inventory got a 404 from
  one API path; that does not show Time Travel is unavailable. Treat it as **unverified** until checked with the supported Wrangler/API path.

### 3.2 D1 `szl-agents-studio-store`
- Same mechanism as 3.1.
- **Data-sharing flag:** this store holds owner-tagged conversations and receipts. Exporting it out of Cloudflare, even
  encrypted into another bucket, needs Stephen's data-sharing approval first. Until then only the schema (git) is recoverable.
- Drill target must be an isolated throwaway D1 inside the approved scope.

### 3.3 KV `szl-outside-monitor-state`
- Export: list keys (paginated) and bulk-read values through the KV REST API; write a JSON lines file `{key, value, metadata, expiration}`.
- Encryption: `age` as above.
- Cadence: daily if the state matters for restore; otherwise weekly. Retention: owner decides.
- Restore: bulk-write into a **new** namespace, then re-bind the Worker. KV is eventually consistent; verify counts after propagation.

### 3.4 Other R2 buckets (`szl-release-artifacts`, `szl-model-artifacts`, `szl-mesh-artifacts`)
- Today they are empty or README-only, so there is little data to protect; the value is recording their configuration
  (name, location hint, lifecycle rules, CORS) so they can be recreated.
- If they gain content: server-side copy (`CopyObject`) into a separate prefix, or bucket replication if available on the plan.
  Copying within the same account is not a second copy against account loss.
- Restore: recreate bucket, copy objects back, verify object count and ETags/sha256.

## 4. What can be done now (additive, same-account, reversible)
- This plan document and the status correction in `platform-db-rebuild-backup-restore.md`.
- Later, behind an off-by-default repository variable (same pattern as `PLATFORM_BACKUP_ENABLED`): a read-only export
  script for D1 `szl-asset-registry` and KV, writing age-encrypted output. Not added in this PR.

## 5. Role/grant re-apply after a Neon restore (from §2)
After `pg_restore` of a `--no-owner --no-acl` dump into a new branch/database, before any app uses it:
1. Make `platform_migrator` the owner of restored tables, sequences, views and functions in `public` and `drizzle`.
2. Re-apply grants: DML on tables and usage on sequences to `platform_app`; SELECT to `audit_ro`; read-all to `platform_backup`.
3. Re-apply `ALTER DEFAULT PRIVILEGES` for future objects created by `platform_migrator`.
4. Verify with `has_table_privilege` checks and compare owners against the source.
Exact SQL must be reviewed before use on anything but a throwaway branch.

## 6. Decisions left to Stephen
1. Off-account / second-copy destination for every store (B10).
2. Whether same-account prefixes in `szl-platform-db-backups` are acceptable for D1/KV exports.
3. Data-sharing approval for exporting `szl-agents-studio-store`.
4. Moving the age identity off the box into his offline store.
5. Policy RPO/RTO targets.
