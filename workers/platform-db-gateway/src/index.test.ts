import assert from "node:assert/strict";
import { test } from "node:test";
import { CLIENT_OPTIONS, connectionStringFrom, DatabaseConfigError } from "./db.ts";
import { authorise, handle } from "./index.ts";

const TOKEN = "tttttttttttttttttttttttttttttttttttttttt";
const bearer = (tok: string = TOKEN) => ({ headers: { authorization: `Bearer ${tok}` } });

function fakeFactory(rows: Record<string, unknown>[], seen: { cs?: string; opts?: unknown; ended?: boolean }) {
  return ((cs: string, opts: unknown) => {
    seen.cs = cs; seen.opts = opts;
    const sql = (async () => rows) as unknown as Record<string, unknown>;
    sql.end = async () => { seen.ended = true; };
    return sql;
  }) as never;
}

test("missing or non-postgres Hyperdrive binding fails closed (503), no fallback", async () => {
  assert.throws(() => connectionStringFrom({}), DatabaseConfigError);
  assert.throws(() => connectionStringFrom({ HYPERDRIVE: { connectionString: "sqlite:///x" } }), DatabaseConfigError);
  const res = await handle(new Request("https://gw/db/health", bearer()), { GATEWAY_TOKEN: TOKEN });
  assert.equal(res.status, 503);
});

test("db health goes through the Hyperdrive connection string with Hyperdrive-safe options", async () => {
  const seen: { cs?: string; opts?: Record<string, unknown>; ended?: boolean } = {};
  const env = { GATEWAY_TOKEN: TOKEN, HYPERDRIVE: { connectionString: "postgresql://app:x@hyperdrive.local:5432/platform" } };
  const res = await handle(new Request("https://gw/db/health", bearer()), env, undefined,
    fakeFactory([{ server_version: "18.7", read_only: "off", db_now: "2026-11-27T00:00:00Z" }], seen));
  assert.equal(res.status, 200);
  const body = await res.json() as Record<string, unknown>;
  assert.equal(body.via, "hyperdrive");
  assert.equal(seen.cs, env.HYPERDRIVE.connectionString);
  assert.deepEqual(seen.opts, { ...CLIENT_OPTIONS });
  assert.equal((seen.opts as Record<string, unknown>).prepare, true);
  assert.equal(seen.ended, true);
});

test("driver errors are not echoed to callers", async () => {
  const env = { GATEWAY_TOKEN: TOKEN, HYPERDRIVE: { connectionString: "postgresql://app:x@secret-host.example/platform" } };
  const factory = (() => { const s = (async () => { throw new Error("connect ECONNREFUSED secret-host.example"); }) as unknown as Record<string, unknown>; s.end = async () => {}; return s; }) as never;
  const res = await handle(new Request("https://gw/db/health", bearer()), env, undefined, factory);
  assert.equal(res.status, 502);
  assert.ok(!(await res.text()).includes("secret-host"));
});

test("only GET, unknown paths 404", async () => {
  assert.equal((await handle(new Request("https://gw/db/health", { method: "POST", ...bearer() }), { GATEWAY_TOKEN: TOKEN })).status, 405);
  assert.equal((await handle(new Request("https://gw/x"), { GATEWAY_TOKEN: TOKEN })).status, 404);
});

function neverTouchedFactory(seen: { called?: boolean }) {
  return (() => { seen.called = true; throw new Error("database must not be reached"); }) as never;
}

test("/db/* fails closed with 503 when no GATEWAY_TOKEN (or a short one) is configured, and never reaches the database", async () => {
  for (const env of [{}, { GATEWAY_TOKEN: "" }, { GATEWAY_TOKEN: "short" }]) {
    const seen: { called?: boolean } = {};
    const res = await handle(new Request("https://gw/db/health", bearer("short")), { ...env, HYPERDRIVE: { connectionString: "postgresql://a:b@h/p" } }, undefined, neverTouchedFactory(seen));
    assert.equal(res.status, 503);
    assert.equal(seen.called, undefined);
  }
});

test("/db/* answers 401 without a valid bearer token and never reaches the database", async () => {
  const env = { GATEWAY_TOKEN: TOKEN, HYPERDRIVE: { connectionString: "postgresql://a:b@h/p" } };
  const cases: RequestInit[] = [{}, bearer("x".repeat(40)), bearer(TOKEN + "x"), { headers: { authorization: TOKEN } }, { headers: { authorization: `Basic ${TOKEN}` } }];
  for (const init of cases) {
    const seen: { called?: boolean } = {};
    const res = await handle(new Request("https://gw/db/health", init), env, undefined, neverTouchedFactory(seen));
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("www-authenticate"), "Bearer");
    assert.equal(seen.called, undefined);
  }
  assert.equal((await handle(new Request("https://gw/db/other"), env)).status, 401);
});

test("/healthz stays open and touches nothing", async () => {
  const res = await handle(new Request("https://gw/healthz"), {});
  assert.equal(res.status, 200);
});

test("authorise returns null only for the exact token", async () => {
  assert.equal(await authorise(new Request("https://gw/db/x", bearer()), { GATEWAY_TOKEN: TOKEN }), null);
  assert.notEqual(await authorise(new Request("https://gw/db/x", bearer("z".repeat(40))), { GATEWAY_TOKEN: TOKEN }), null);
});
