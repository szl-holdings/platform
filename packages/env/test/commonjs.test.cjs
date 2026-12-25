const assert = require("node:assert/strict");
const { test } = require("node:test");

test("CommonJS and ESM share the canonical schema and parsed state", async () => {
  const commonjs = require("@szl-holdings/env");
  const esm = await import("@szl-holdings/env");
  assert.strictEqual(commonjs.envSchema, esm.envSchema);
  try {
    const parsed = commonjs.parseEnv({ PORT: "4567" });
    assert.equal(parsed.PORT, 4567);
    assert.strictEqual(esm.getEnv(), parsed);
    assert.equal(commonjs.envSchema.safeParse({ PORT: "65536" }).success, false);
  } finally {
    commonjs.resetEnvCache();
  }
});
