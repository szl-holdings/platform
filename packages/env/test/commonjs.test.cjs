const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");

test("CommonJS consumers share the canonical environment schema and parsed values", async () => {
  const commonjs = require("@szl-holdings/env");
  const canonical = existsSync(join(__dirname, "../dist/index.js"))
    ? await import("@szl-holdings/env")
    : await import("../src/index.ts");

  assert.strictEqual(commonjs.envSchema, canonical.envSchema);
  try {
    const parsed = commonjs.parseEnv({ PORT: "4567" });
    assert.equal(parsed.PORT, 4567);
    assert.strictEqual(canonical.getEnv(), parsed);
    assert.equal(commonjs.envSchema.safeParse({ PORT: "65536" }).success, false);
  } finally {
    commonjs.resetEnvCache();
  }
});
