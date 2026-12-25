// Drizzle Kit loads its TypeScript configuration through require(). A filtered
// workspace install can run migrations before the ESM build has been emitted.
const { existsSync } = require("node:fs");
const { join } = require("node:path");

module.exports = existsSync(join(__dirname, "dist/index.js"))
  ? require("./dist/index.js")
  : require("./src/index.ts");
