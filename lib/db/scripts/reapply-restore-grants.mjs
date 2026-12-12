#!/usr/bin/env node
/**
 * reapply-restore-grants.mjs — post-restore step that restores the Platform
 * ownership + grants model after a `pg_restore --no-owner --no-acl` (issue #1126).
 *
 * Backups are taken with `--no-owner --no-acl`, so a restored database has every
 * object owned by the restoring role and none of the application grants. This
 * script re-applies the model that Neon `main` uses (captured read-only
 * 2026-12-03):
 *   - tables / partitioned tables / sequences / views in public + drizzle -> owner platform_migrator
 *   - enum / domain types in public + drizzle                          -> owner platform_migrator
 *   - schema drizzle                                                   -> owner platform_migrator, USAGE to platform_app, audit_ro
 *   - table grants:    platform_app SELECT/INSERT/UPDATE/DELETE, audit_ro SELECT
 *   - sequence grants: platform_app USAGE/SELECT/UPDATE,          audit_ro SELECT
 *   - default privileges FOR ROLE platform_migrator (tables, sequences, functions, schemas)
 *   - default privileges FOR ROLE platform_owner IN SCHEMA public (tables, sequences)
 * Extension-owned objects (pgcrypto, vector) are never touched.
 *
 *   RESTORE_TARGET_URL=postgresql://.../<restored db>   (owner-capable role, e.g. platform_owner)
 *   REAPPLY_GRANTS_CONFIRM=<hostname of RESTORE_TARGET_URL>
 *   node lib/db/scripts/reapply-restore-grants.mjs [--dry-run] [--report out.json]
 *
 * --dry-run runs everything in one transaction and rolls it back. Exit 0 only if
 * the post-state fingerprint matches the expected model below.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { libpqEnv } from './backup-encrypted.mjs';

export const MODEL = Object.freeze({
  owner: 'platform_migrator',
  app: 'platform_app',
  audit: 'audit_ro',
  breakGlass: 'platform_owner',
  schemas: ['public', 'drizzle'],
});

/** Expected fingerprint of the Neon main model (kind | schema | owner | acl, optional 5th element = expected aggregate count). */
export const EXPECTED_FINGERPRINT = [
  [
    'default_acl:S',
    '(all)',
    'platform_migrator',
    '{platform_migrator=rwU/platform_migrator,platform_app=rwU/platform_migrator,audit_ro=r/platform_migrator}',
  ],
  [
    'default_acl:S',
    'public',
    'platform_owner',
    '{platform_migrator=rU/platform_owner,platform_app=rU/platform_owner}',
  ],
  [
    'default_acl:f',
    '(all)',
    'platform_migrator',
    '{=X/platform_migrator,platform_migrator=X/platform_migrator,platform_app=X/platform_migrator}',
  ],
  [
    'default_acl:n',
    '(all)',
    'platform_migrator',
    '{platform_migrator=UC/platform_migrator,platform_app=U/platform_migrator,audit_ro=U/platform_migrator}',
  ],
  [
    'default_acl:r',
    '(all)',
    'platform_migrator',
    '{platform_migrator=arwdDxtm/platform_migrator,platform_app=arwd/platform_migrator,audit_ro=r/platform_migrator}',
  ],
  [
    'default_acl:r',
    'public',
    'platform_owner',
    '{platform_migrator=arwd/platform_owner,platform_app=arwd/platform_owner,audit_ro=r/platform_owner,platform_backup=r/platform_owner}',
  ],
  [
    'relation:S',
    '*',
    'platform_migrator',
    '{platform_migrator=rwU/platform_migrator,platform_app=rwU/platform_migrator,audit_ro=r/platform_migrator}',
  ],
  [
    'relation:r',
    '*',
    'platform_migrator',
    '{platform_migrator=arwdDxtm/platform_migrator,platform_app=arwd/platform_migrator,audit_ro=r/platform_migrator}',
  ],
  [
    'schema',
    'drizzle',
    'platform_migrator',
    '{platform_migrator=UC/platform_migrator,platform_app=U/platform_migrator,audit_ro=U/platform_migrator}',
  ],
  ['type', 'public', 'platform_migrator', '(default)'],
  [
    'database',
    '(database)',
    'platform_owner',
    '{=Tc/platform_owner,platform_owner=CTc/platform_owner,neon_superuser=CTc/platform_owner,platform_migrator=CTc/platform_owner,platform_app=c/platform_owner,audit_ro=c/platform_owner,platform_backup=c/platform_owner}',
  ],
];

/** ACL entry order inside {...} is not meaningful; sort it so comparisons ignore grant order. */
export function canonicalAcl(acl) {
  if (typeof acl !== 'string' || !acl.startsWith('{') || !acl.endsWith('}')) return acl;
  return `{${acl.slice(1, -1).split(',').sort().join(',')}}`;
}

export const FINGERPRINT_SQL = `
with ext_objs as (select classid, objid from pg_depend where deptype = 'e'),
rels as (
  select 'relation:'||c.relkind::text as kind, n.nspname::text as schema, pg_get_userbyid(c.relowner) as owner,
         coalesce(c.relacl::text,'(default)') as acl
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('public','drizzle') and c.relkind in ('r','p','S','v','m')
    and not exists (select 1 from ext_objs e where e.classid='pg_class'::regclass and e.objid=c.oid)
),
types as (
  select 'type' as kind, n.nspname::text as schema, pg_get_userbyid(t.typowner) as owner, coalesce(t.typacl::text,'(default)') as acl
  from pg_type t join pg_namespace n on n.oid=t.typnamespace
  where n.nspname in ('public','drizzle') and t.typtype in ('e','d')
    and not exists (select 1 from ext_objs e where e.classid='pg_type'::regclass and e.objid=t.oid)
),
funcs as (
  select 'function' as kind, n.nspname::text as schema, pg_get_userbyid(p.proowner) as owner, coalesce(p.proacl::text,'(default)') as acl
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','drizzle')
    and not exists (select 1 from ext_objs e where e.classid='pg_proc'::regclass and e.objid=p.oid)
),
schemas as (
  select 'schema' as kind, n.nspname::text as schema, pg_get_userbyid(n.nspowner) as owner, coalesce(n.nspacl::text,'(default)') as acl
  from pg_namespace n where n.nspname in ('public','drizzle')
),
dbacl as (
  select 'database' as kind, '(database)' as schema, pg_get_userbyid(d.datdba) as owner,
         coalesce(d.datacl::text,'(default)') as acl
  from pg_database d where d.datname = current_database()
),
defacl as (
  select 'default_acl:'||d.defaclobjtype::text as kind, coalesce(n.nspname::text,'(all)') as schema, pg_get_userbyid(d.defaclrole) as owner, d.defaclacl::text as acl
  from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace
  where pg_get_userbyid(d.defaclrole) in ('platform_owner','platform_migrator')
)
select kind, schema, owner, acl, count(*)::int as n from (
  select * from rels union all select * from types union all select * from funcs union all select * from schemas union all select * from defacl union all select * from dbacl
) x group by 1,2,3,4 order by 1,2,3,4`;

export function requiredConfirm(url, confirm) {
  const pq = libpqEnv(url);
  if (pq.PGHOSTADDR || pq.PGSERVICE)
    throw new Error('refusing: RESTORE_TARGET_URL must not use hostaddr or service');
  const host = pq.PGHOST;
  if (!host || host.includes(',')) throw new Error('RESTORE_TARGET_URL must name exactly one host');
  if (confirm !== host)
    throw new Error(
      `refusing: set REAPPLY_GRANTS_CONFIRM to the hostname of RESTORE_TARGET_URL (${host})`,
    );
  return host;
}

/** Build the idempotent SQL statements (identifiers are fixed role names from MODEL). */
export function buildStatements(m = MODEL) {
  const q = (id) => pg.escapeIdentifier(id);
  const schemaList = m.schemas.map((s) => `'${s.replace(/'/g, "''")}'`).join(',');
  const stmts = [];
  // schema privileges so the new owner can own objects in public (as on main)
  stmts.push(`grant usage, create on schema public to ${q(m.owner)}`);
  stmts.push(`grant usage on schema public to ${q(m.app)}, ${q(m.audit)}, platform_backup`);
  // drizzle schema owner (before objects, so the owner can create there)
  stmts.push(`do $reapply$
begin
  if exists (select 1 from pg_namespace where nspname = 'drizzle' and pg_get_userbyid(nspowner) <> '${m.owner}') then
    execute format('alter schema drizzle owner to %I', '${m.owner}');
  end if;
end
$reapply$`);
  // database-level grants on the restored database (as on main; pg_dump never carries them)
  stmts.push(`do $reapply$
declare db text := quote_ident(current_database());
begin
  execute format('grant connect on database %s to %I, %I, %I, platform_backup', db, '${m.owner}', '${m.app}', '${m.audit}');
  execute format('grant create, temporary on database %s to %I', db, '${m.owner}');
  if exists (select 1 from pg_roles where rolname = 'neon_superuser') then
    execute format('grant create, connect, temporary on database %s to neon_superuser', db);
  end if;
end
$reapply$`);
  // relations
  stmts.push(`do $reapply$
declare r record;
begin
  for r in
    select n.nspname, c.relname, c.relkind
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname in (${schemaList}) and c.relkind in ('r','p','S','v','m')
      and pg_get_userbyid(c.relowner) <> '${m.owner}'
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.classid = 'pg_class'::regclass and d.deptype = 'e')
      -- serial/identity sequences follow their table's owner; ALTER SEQUENCE ... OWNER is refused for them
      and not (c.relkind = 'S' and exists (select 1 from pg_depend d where d.objid = c.oid and d.classid = 'pg_class'::regclass and d.deptype in ('a','i')))
  order by case when c.relkind = 'S' then 1 else 0 end
  loop
    execute format('alter %s %I.%I owner to %I',
      case r.relkind when 'S' then 'sequence' when 'v' then 'view' when 'm' then 'materialized view' else 'table' end,
      r.nspname, r.relname, '${m.owner}');
  end loop;
end
$reapply$`);
  // enum + domain types
  stmts.push(`do $reapply$
declare r record;
begin
  for r in
    select n.nspname, t.typname
    from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname in (${schemaList}) and t.typtype in ('e','d')
      and pg_get_userbyid(t.typowner) <> '${m.owner}'
      and not exists (select 1 from pg_depend d where d.objid = t.oid and d.classid = 'pg_type'::regclass and d.deptype = 'e')
  loop
    execute format('alter type %I.%I owner to %I', r.nspname, r.typname, '${m.owner}');
  end loop;
end
$reapply$`);
  for (const s of m.schemas) {
    stmts.push(`grant usage on schema ${q(s)} to ${q(m.app)}, ${q(m.audit)}`);
    stmts.push(
      `grant select, insert, update, delete on all tables in schema ${q(s)} to ${q(m.app)}`,
    );
    stmts.push(`grant select on all tables in schema ${q(s)} to ${q(m.audit)}`);
    stmts.push(`grant usage, select, update on all sequences in schema ${q(s)} to ${q(m.app)}`);
    stmts.push(`grant select on all sequences in schema ${q(s)} to ${q(m.audit)}`);
  }
  // default privileges for future objects created by the migrator
  stmts.push(
    `alter default privileges for role ${q(m.owner)} grant select, insert, update, delete on tables to ${q(m.app)}`,
  );
  stmts.push(
    `alter default privileges for role ${q(m.owner)} grant usage, select, update on sequences to ${q(m.app)}`,
  );
  stmts.push(
    `alter default privileges for role ${q(m.owner)} grant execute on functions to ${q(m.app)}`,
  );
  stmts.push(
    `alter default privileges for role ${q(m.owner)} grant select on tables to ${q(m.audit)}`,
  );
  stmts.push(
    `alter default privileges for role ${q(m.owner)} grant select on sequences to ${q(m.audit)}`,
  );
  stmts.push(
    `alter default privileges for role ${q(m.owner)} grant usage on schemas to ${q(m.app)}, ${q(m.audit)}`,
  );
  // default privileges for objects created by the break-glass owner in public (as on main)
  stmts.push(
    `alter default privileges for role ${q(m.breakGlass)} in schema public grant select, insert, update, delete on tables to ${q(m.owner)}, ${q(m.app)}`,
  );
  stmts.push(
    `alter default privileges for role ${q(m.breakGlass)} in schema public grant select on tables to ${q(m.audit)}, platform_backup`,
  );
  stmts.push(
    `alter default privileges for role ${q(m.breakGlass)} in schema public grant select, usage on sequences to ${q(m.owner)}, ${q(m.app)}`,
  );
  return stmts;
}

export async function fingerprint(client) {
  return (await client.query(FINGERPRINT_SQL)).rows;
}

/** Compare a fingerprint with EXPECTED_FINGERPRINT. Relation rows are matched regardless of schema. */
export function compareFingerprint(rows, expected = EXPECTED_FINGERPRINT) {
  const norm = (kind, schema) => (kind.startsWith('relation:') ? '*' : schema);
  const have = new Map();
  for (const r of rows) {
    const k = [r.kind, norm(r.kind, r.schema), r.owner, canonicalAcl(r.acl)].join('|');
    have.set(k, (have.get(k) ?? 0) + Number(r.n));
  }
  const missing = [];
  const countMismatch = [];
  for (const e of expected) {
    const k = [e[0], e[1], e[2], canonicalAcl(e[3])].join('|');
    if (!have.has(k)) missing.push(k);
    else if (e.length > 4 && have.get(k) !== Number(e[4]))
      countMismatch.push(`${k} (expected ${e[4]}, observed ${have.get(k)})`);
    have.delete(k);
  }
  // public schema row is informational (owner pg_database_owner); ignore leftovers there only
  const unexpected = [...have.keys()].filter((k) => !k.startsWith('schema|public|'));
  return {
    ok: missing.length === 0 && unexpected.length === 0 && countMismatch.length === 0,
    missing,
    unexpected,
    countMismatch,
  };
}

/**
 * Re-apply the model on one restored database. Pass either `env` (RESTORE_TARGET_URL +
 * REAPPLY_GRANTS_CONFIRM) or an explicit `targetUrl` + `confirm` (used by restore-drill.mjs).
 */
export async function reapply({
  env = process.env,
  targetUrl,
  confirm,
  dryRun = false,
  log = () => {},
} = {}) {
  const url = targetUrl ?? env.RESTORE_TARGET_URL;
  if (!url) throw new Error('missing required env: RESTORE_TARGET_URL');
  requiredConfirm(url, confirm ?? env.REAPPLY_GRANTS_CONFIRM);
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const db = (await c.query('select current_database() as d, current_user as u')).rows[0];
    const roles = (
      await c.query(`select rolname from pg_roles where rolname = any($1)`, [
        [MODEL.owner, MODEL.app, MODEL.audit, MODEL.breakGlass, 'platform_backup'],
      ])
    ).rows.map((r) => r.rolname);
    const missingRoles = [
      MODEL.owner,
      MODEL.app,
      MODEL.audit,
      MODEL.breakGlass,
      'platform_backup',
    ].filter((r) => !roles.includes(r));
    if (missingRoles.length)
      throw new Error(
        `missing roles (create them first, see restore order D2): ${missingRoles.join(', ')}`,
      );
    const before = await fingerprint(c);
    await c.query('begin');
    try {
      // PG16+: ALTER DEFAULT PRIVILEGES FOR ROLE x needs the SET option on x. platform_owner is an
      // admin of platform_migrator but has no SET option, so add a temporary membership granted by
      // itself and remove exactly that grant afterwards (memberships are cluster-wide). Role GRANT
      // is transactional, so a disconnect aborts it; we still roll back explicitly on error so a
      // failed REVOKE cannot leave the session in an open transaction. INHERIT FALSE keeps the
      // operating role from inheriting migrator privileges for the rest of this transaction
      // (the existing cloud_admin membership is already INHERIT false).
      const setOpt = (
        await c.query(
          `select coalesce(bool_or(a.set_option), false) as s from pg_auth_members a
        join pg_roles r on r.oid = a.roleid join pg_roles m on m.oid = a.member
        where r.rolname = $1 and m.rolname = current_user`,
          [MODEL.owner],
        )
      ).rows[0].s;
      // A GRANT ... WITH SET TRUE by a grantor that already granted this membership UPDATES that
      // pg_auth_members row, and a later REVOKE ... GRANTED BY that grantor DELETES it wholesale.
      // Snapshot any pre-existing row we granted so we restore its options instead of revoking.
      const priorMembership = (
        await c.query(
          `select a.set_option, a.inherit_option from pg_auth_members a
        join pg_roles r on r.oid = a.roleid join pg_roles m on m.oid = a.member
        where r.rolname = $1 and m.rolname = current_user and a.grantor = current_user`,
          [MODEL.owner],
        )
      ).rows[0];
      const needTempSet = db.u !== MODEL.owner && !setOpt;
      if (needTempSet) {
        if (priorMembership) {
          // Existing membership granted by us: flip only set_option and restore it before commit.
          await c.query(
            `grant ${pg.escapeIdentifier(MODEL.owner)} to ${pg.escapeIdentifier(db.u)} with set true`,
          );
          log(
            '[reapply] temporary SET option added on the existing membership (options restored before commit)',
          );
        } else {
          await c.query(
            `grant ${pg.escapeIdentifier(MODEL.owner)} to ${pg.escapeIdentifier(db.u)} with inherit false, set true`,
          );
          log('[reapply] temporary SET membership added (removed before commit)');
        }
      }
      for (const s of buildStatements()) await c.query(s);
      if (needTempSet) {
        if (priorMembership) {
          await c.query(
            `grant ${pg.escapeIdentifier(MODEL.owner)} to ${pg.escapeIdentifier(db.u)} with set ${priorMembership.set_option ? 'true' : 'false'}, inherit ${priorMembership.inherit_option ? 'true' : 'false'}`,
          );
          log('[reapply] pre-existing membership options restored (membership preserved)');
        } else {
          await c.query(
            `revoke ${pg.escapeIdentifier(MODEL.owner)} from ${pg.escapeIdentifier(db.u)} granted by ${pg.escapeIdentifier(db.u)} restrict`,
          );
          log('[reapply] temporary SET membership removed');
        }
      }
      const after = await fingerprint(c);
      const cmp = compareFingerprint(after);
      if (dryRun) {
        await c.query('rollback');
        log('[reapply] dry run: rolled back');
      } else if (cmp.ok) {
        await c.query('commit');
        log('[reapply] committed');
      } else {
        await c.query('rollback');
        log('[reapply] post-state does not match the model: rolled back');
      }
      return {
        ok: cmp.ok,
        dry_run: dryRun,
        database: db.d,
        user: db.u,
        before,
        after,
        comparison: cmp,
      };
    } catch (err) {
      try {
        await c.query('rollback');
      } catch (_) {
        /* already closed or never begun */
      }
      throw err;
    }
  } finally {
    await c.end();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const reportIdx = args.indexOf('--report');
  reapply({ dryRun: args.includes('--dry-run'), log: console.log })
    .then((r) => {
      if (reportIdx >= 0) fs.writeFileSync(args[reportIdx + 1], `${JSON.stringify(r, null, 2)}\n`);
      const c = r.comparison;
      console.log(
        `[reapply] ${r.ok ? 'PASS' : 'FAIL'} model match${c.missing.length ? ` — missing: ${c.missing.join('; ')}` : ''}${c.unexpected.length ? ` — unexpected: ${c.unexpected.join('; ')}` : ''}`,
      );
      process.exitCode = r.ok ? 0 : 1;
    })
    .catch((e) => {
      console.error(`[reapply] FAILED: ${e.message}`);
      process.exitCode = 1;
    });
}
