/**
 * Isolate process.env for database tool tests.
 *
 * migrationDatabaseUrl() prefers DATABASE_URL_DIRECT over DATABASE_URL. Tests
 * that spread process.env and only override DATABASE_URL can therefore aim
 * backup/audit/rebuild at a developer or CI direct URL instead of the scratch
 * fixture. Always build tool env through this helper.
 */
export function isolatedDbEnv(overrides = {}, base = process.env) {
  const env = { ...base };
  // Drop ambient URLs first, then apply explicit overrides (which may set them).
  delete env.DATABASE_URL;
  delete env.DATABASE_URL_DIRECT;
  Object.assign(env, overrides);
  return env;
}
