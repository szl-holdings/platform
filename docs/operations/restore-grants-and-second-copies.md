# Restore ownership/grants (#1126), off-account second copy, and edge-store exports

Status: **code landed for review; nothing new is enabled.** The two new workflows are inert unless a
repository variable is set to `'true'`, and neither variable is set. No destination, bucket, token or
workflow setting was changed. Secret **names** only; no secret values here.

Prepared December 3, 2026, evening (ET). Zero-spend constraint: everything below uses free tiers only
(Neon Free, Cloudflare free allowances, GitHub private repositories on the existing org plan).

## 1. Ownership and grants after a restore (#1126)

Backups stay `pg_dump --no-owner --no-acl` on purpose: the dump can then be restored by any role that can
create objects, without depending on which roles exist on the target at dump time. The missing ownership
and grants are put back by an explicit, idempotent post-restore step:

```
RESTORE_TARGET_URL=postgresql://platform_owner@<isolated host>/<restored db>
REAPPLY_GRANTS_CONFIRM=<hostname of RESTORE_TARGET_URL>
node lib/db/scripts/reapply-restore-grants.mjs [--dry-run] [--report out.json]
```

`restore-drill.mjs <manifest.json> --reapply-grants` runs the same step on its scratch database and adds the
check `ownership + grants re-applied and match the main model (#1126)`.

What the step does, in one transaction (commit only if the post-state fingerprint equals the Neon `main` model):

1. `GRANT USAGE, CREATE ON SCHEMA public TO platform_migrator` and `USAGE` on `public` to `platform_app`,
   `audit_ro`, `platform_backup` (the new owner needs CREATE on the schema to own objects in it).
2. `ALTER SCHEMA drizzle OWNER TO platform_migrator`.
3. Tables, partitioned tables, views, materialized views and **standalone** sequences in `public` + `drizzle`
   → owner `platform_migrator`. Serial/identity sequences are skipped: PostgreSQL refuses
   `ALTER SEQUENCE … OWNER` for them and they follow their table's owner. Extension-owned objects
   (pgcrypto, vector; owner `cloud_admin`) are never touched.
4. Enum/domain types → owner `platform_migrator`.
5. Grants: tables — `platform_app` SELECT/INSERT/UPDATE/DELETE, `audit_ro` SELECT; sequences —
   `platform_app` USAGE/SELECT/UPDATE, `audit_ro` SELECT.
6. Default privileges `FOR ROLE platform_migrator` (tables, sequences, functions, schemas) and
   `FOR ROLE platform_owner IN SCHEMA public` (tables, sequences), as on `main`.
7. Database-level grants on the restored database: CONNECT to `platform_migrator`, `platform_app`,
   `audit_ro`, `platform_backup`; CREATE, TEMPORARY to `platform_migrator`; CREATE, CONNECT, TEMPORARY to
   `neon_superuser` (only if that role exists). `pg_dump` never carries database ACLs.

PostgreSQL 16+ detail: `ALTER DEFAULT PRIVILEGES FOR ROLE platform_migrator` needs the SET option on that
role. `platform_owner` is an admin of `platform_migrator` but has `set_option = false`, so the script adds a
temporary membership `GRANT platform_migrator TO <current_user> WITH SET TRUE` and removes exactly that
grant (`… GRANTED BY <current_user>`) before commit. Role memberships are unchanged afterwards (verified).

### Drill evidence (December 3, 2026, ~8:20 PM ET)

- Source: the R2 object `platform/2026/12/03/platform-20261203T130837Z/…dump.age` (sha256 matched manifest).
- Target: fresh expiring Neon branch `grants-restore-drill-2026-12-03` (`br-bitter-hat-bdjrnt2k`, child of `main`).
- Restore drill with `--reapply-grants`: **PASS 12/12** (the 11 data checks + ownership/grants model match).
  1,063 tables, 148 drizzle + 63 manual migrations. Restore stage 90.0 s. Backup age at drill 12 h 13 min.
- Before the step: all tables/sequences/types and schema `drizzle` owned by `platform_owner`, default ACLs
  (no `platform_app` / `audit_ro` grants), database ACL default.
- After the step: fingerprint **identical** to the branch copy of the production database `platform`
  (same owner and ACL for every table, sequence, schema, type, default-privilege and database-ACL row).
  Effective checks equal on both: `platform_app` DML on 1,063/1,063 tables, `audit_ro` SELECT on 1,063/1,063,
  `audit_ro` INSERT 0, `platform_app` TRUNCATE 0, sequence USAGE for `platform_app` 897/897.
- Re-running the step is a no-op that still passes (idempotent).

## 2. Off-account second copy at $0 (Stephen picks the destination)

| Option | Free? | New signup? | Provider differs from R2? | Notes |
|---|---|---|---|---|
| GitHub Release assets in existing private repo `szl-holdings/alloyscape-estate-backup` | Yes (assets < 2 GiB each; no total/bandwidth cap stated) | No | Yes (GitHub vs Cloudflare) | Dump is ~4 MB. Needs a fine-grained token with Contents: write on that repo (`OFFSITE_GITHUB_TOKEN`). |
| Private HF dataset `SZLHOLDINGS/alloyscape-encrypted-estate-backup` | Yes | No, if it exists | Yes | Named in the estate-backup README, but the box HF login cannot see it (not found / no access). Unverified. |
| Backblaze B2 (first 10 GB free) | Yes | **Yes** | Yes | Excluded by the no-new-signup rule. |
| Storj | No longer free (paid minimum) | Yes | Yes | Excluded. |
| Stephen's laptop via Desktop Commander | Yes | No | Yes (physical) | Not durable (laptop off/disk), and only DC IN may write there. |

**Recommendation:** GitHub Release assets in `szl-holdings/alloyscape-estate-backup`.
**Runner-up:** the private HF dataset, if Stephen confirms it exists and grants access.

Implementation: `scripts/offsite-backup/offsite_copy.py` + `.github/workflows/db-backup-offsite.yml`
(daily 09:23 UTC = 04:23 ET, after the R2 backup). Gate: `vars.PLATFORM_BACKUP_OFFSITE_ENABLED == 'true'`
(not set). It never decrypts; it verifies the age header and the manifest sha256, refuses a non-private
destination, and uploads only `<name>.dump.age` + `<name>.manifest.json` to a monthly prerelease
`platform-db-offsite-YYYY-MM`. Dry run on December 3 (no upload): newest backup verified, destination
private, would upload 2 assets.

## 3. D1 / KV same-account exports (edge-store plan from #1132)

Implementation: `scripts/edge-store-backup/edge_store_export.py` + `.github/workflows/edge-store-backup.yml`
(daily 08:23 UTC = 03:23 ET). Gate: `vars.EDGE_STORE_BACKUP_ENABLED == 'true'` (not set).

- D1 `szl-asset-registry`: export REST API (polling) → SQL streamed into `age` in memory →
  `d1/szl-asset-registry/…`. The D1 export API can make that database briefly unavailable while it runs.
- KV `szl-outside-monitor-state`: list keys + bulk get → JSON lines `{key, value, metadata, expiration}`
  → `age` in memory → `kv/szl-outside-monitor-state/…`.
- Workers Analytics Engine datasets `x402_revenue` (revenue-tracker requests) and `szl_guard_events`
  (inference-guard payment decisions): SQL API, one JSON-lines file per complete UTC day, fetched in 6-hour
  chunks and checked against `count()` (a short chunk fails the run) → `age` in memory →
  `ae/<dataset>/YYYY/MM/DD/<dataset>-day-YYYYMMDD/`. Analytics Engine keeps rows for about three months and
  these datasets are the only record of those events, so they need a copy outside it. Each run re-exports the
  last `EDGE_AE_DAYS` (2) days under the same keys. Token: `CF_AE_READ_API_TOKEN` (Account Analytics Read only).
  Rows are stored as returned, including `_sample_interval`; `blob10` is the daily-HMAC client id, not an IP.
- Local test December 15 (upload disabled): x402_revenue 10,647 rows (Dec 13) and 15,873 rows (Dec 14);
  szl_guard_events 499 rows (Dec 13) and 0 rows (Dec 14). Decrypted and line counts matched the manifests.
- `szl-agents-studio-store` is refused by the script (data-sharing decision pending).
- Local test December 3 (upload disabled): KV export 1 key → 353-byte age ciphertext, decrypted and parsed
  back to 1 row. Nothing was written to R2.

## 4. Decisions left to Stephen

1. Off-account destination (recommendation above). Enabling needs `OFFSITE_GITHUB_TOKEN` and the variable.
2. Whether same-account prefixes in `szl-platform-db-backups` are acceptable for D1/KV (then set the variable
   and add `CF_EDGE_EXPORT_API_TOKEN`).
3. Project-scoped Neon API key for previews (Console only; see report).
