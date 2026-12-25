import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

// Production-only installs consume the compiled deployment and omit TypeScript.
// Workspace installs prepare the artifact used by both ESM and CommonJS.
if (process.env.npm_config_production !== "true") {
  const require = createRequire(import.meta.url);
  execFileSync(process.execPath, [require.resolve("typescript/bin/tsc"), "--build"], {
    stdio: "inherit",
  });
}
