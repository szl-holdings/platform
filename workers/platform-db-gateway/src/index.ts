/**
 * platform-db-gateway — Worker entry. Read-only health surface for now; app
 * routes add their own queries through `withDb`. Reached only via a service
 * binding (no workers.dev, no routes), so it never exposes data publicly.
 *
 * Defense in depth: every /db/* route also requires `Authorization: Bearer
 * <GATEWAY_TOKEN>` (a Worker secret). It fails closed: with no GATEWAY_TOKEN
 * configured the /db/* routes answer 503 and never reach the database. Only
 * /healthz (no data, no database) is open. Service-binding callers must send
 * the token, so a new internal route cannot ship unauthenticated.
 */
import { DatabaseConfigError, type DbEnv, type SqlFactory, withDb } from "./db.ts";

export interface Env extends DbEnv {
  SZL_ENV?: string;
  /** Worker secret (wrangler secret put GATEWAY_TOKEN); never a var, never in git. */
  GATEWAY_TOKEN?: string;
}

const MIN_TOKEN_LENGTH = 32;

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

/** Constant-time comparison of SHA-256 digests, so length and content do not leak through timing. */
async function tokenMatches(presented: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(presented), digest(expected)]);
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** null = authorised; otherwise the refusing Response. Fails closed. */
export async function authorise(request: Request, env: Env): Promise<Response | null> {
  const expected = env.GATEWAY_TOKEN;
  if (!expected || expected.length < MIN_TOKEN_LENGTH) {
    return Response.json({ ok: false, error: "gateway authentication is not configured" }, { status: 503 });
  }
  const header = request.headers.get("authorization") ?? "";
  const m = /^Bearer (\S+)$/.exec(header);
  if (!m || !(await tokenMatches(m[1], expected))) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers: { "www-authenticate": "Bearer" } });
  }
  return null;
}

interface Ctx { waitUntil(p: Promise<unknown>): void }

export async function handle(request: Request, env: Env, ctx?: Ctx, factory?: SqlFactory): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== "GET") return new Response("method not allowed", { status: 405 });
  if (url.pathname === "/healthz") return Response.json({ ok: true });
  if (url.pathname === "/db" || url.pathname.startsWith("/db/")) {
    const refused = await authorise(request, env);
    if (refused) return refused;
  }
  if (url.pathname === "/db/health") {
    try {
      const row = await withDb(env, async (sql) => {
        const [r] = await sql`select current_setting('server_version') as server_version,
          current_setting('transaction_read_only') as read_only, now() as db_now`;
        return r;
      }, { factory, waitUntil: ctx ? (p) => ctx.waitUntil(p) : undefined });
      return Response.json({ ok: true, via: "hyperdrive", server_version: row.server_version, read_only: row.read_only, db_now: row.db_now });
    } catch (err) {
      const status = err instanceof DatabaseConfigError ? 503 : 502;
      // never echo driver errors: they can include host names
      return Response.json({ ok: false, error: err instanceof DatabaseConfigError ? err.message : "database unavailable" }, { status });
    }
  }
  return new Response("not found", { status: 404 });
}

export default {
  fetch: (request: Request, env: Env, ctx: Ctx) => handle(request, env, ctx),
};
