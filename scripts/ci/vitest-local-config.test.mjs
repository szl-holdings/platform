import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Contract: every workspace package whose `test` script invokes vitest must
// pin the run to an explicit configuration. Without a pin, `vitest run` inside
// a package silently resolves the workspace-root vitest.config.ts, whose
// include globs cover only tests/**, lib/audit/**, lib/scene-export/**,
// lib/services/**, lib/shared-ui/**, and scripts/** — so any other package
// fails deterministically with "No test files found, exiting with code 1"
// (observed as PR #1201's red Unit job on 2026-12-26).
//
// A package satisfies the contract when its vitest invocation is one of:
//   - a local vitest.config.* file in the package directory, or
//   - an explicit `--config <path>`, `--root <dir>`, or `--passWithNoTests`
//     flag on the invocation, or
//   - an explicit test-file path argument (e.g. `vitest run src/a.test.ts`).
// This is intentionally fail-closed: if this contract cannot enumerate the
// workspace (parser drift), it must fail rather than silently pass.

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const VITEST_CONFIG_BASENAMES = [
  'vitest.config.ts',
  'vitest.config.mts',
  'vitest.config.cts',
  'vitest.config.js',
  'vitest.config.mjs',
  'vitest.config.cjs',
];
const VITEST_OVERRIDE_FLAGS = ['--config', '--root', '--passWithNoTests'];
const TEST_FILE_ARG_PATTERN = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

function workspacePackageDirs() {
  const yaml = readFileSync(path.join(repositoryRoot, 'pnpm-workspace.yaml'), 'utf8').replaceAll('\r\n', '\n');
  const include = [];
  const exclude = [];
  let inPackages = false;
  for (const rawLine of yaml.split('\n')) {
    const line = rawLine.trim();
    if (line === 'packages:') {
      inPackages = true;
      continue;
    }
    if (!inPackages) continue;
    if (line === '' || line.startsWith('#')) continue;
    if (!line.startsWith('- ')) {
      inPackages = false;
      continue;
    }
    const entry = line.slice(2).trim().replace(/^['"]|['"]$/g, '');
    if (entry.startsWith('!')) exclude.push(entry.slice(1));
    else include.push(entry);
  }

  const dirs = [];
  for (const entry of include) {
    const starIndex = entry.indexOf('/*');
    if (starIndex !== -1) {
      const baseDir = entry.slice(0, starIndex);
      const base = path.join(repositoryRoot, baseDir);
      if (!existsSync(base)) continue;
      for (const candidate of readdirSync(base, { withFileTypes: true })) {
        if (!candidate.isDirectory()) continue;
        const relative = `${baseDir}/${candidate.name}`;
        if (exclude.includes(relative)) continue;
        const full = path.join(repositoryRoot, relative);
        if (existsSync(path.join(full, 'package.json'))) dirs.push(full);
      }
    } else {
      if (exclude.includes(entry)) continue;
      const full = path.join(repositoryRoot, entry);
      if (existsSync(path.join(full, 'package.json'))) dirs.push(full);
    }
  }
  return dirs;
}

function vitestInvocationSegments(testScript) {
  return testScript
    .split('&&')
    .map((segment) => segment.trim().replace(/^(?:npx|pnpm\s+exec)\s+/, ''))
    .filter((segment) => segment === 'vitest' || segment.startsWith('vitest '));
}

function invocationHasExplicitOverride(segment) {
  const tokens = segment.split(/\s+/).slice(1);
  for (const token of tokens) {
    if (VITEST_OVERRIDE_FLAGS.some((flag) => token === flag || token.startsWith(`${flag}=`))) {
      return true;
    }
  }
  return tokens.some((token) => !token.startsWith('-') && TEST_FILE_ARG_PATTERN.test(token));
}

test('the compliance classifier recognizes the root-config fallback trap', () => {
  assert.equal(invocationHasExplicitOverride('vitest run'), false);
  assert.equal(invocationHasExplicitOverride('vitest'), false);
  assert.equal(invocationHasExplicitOverride('vitest run --passWithNoTests'), true);
  assert.equal(invocationHasExplicitOverride('vitest run --config vitest.config.ts'), true);
  assert.equal(invocationHasExplicitOverride('vitest run --config=packages/gateway/vitest.config.ts'), true);
  assert.equal(
    invocationHasExplicitOverride('vitest run --root ../.. lib/services/src/adapters/payload-validation.test.ts'),
    true,
  );
  assert.equal(invocationHasExplicitOverride('vitest run src/pages/A11oyAtelier.test.ts'), true);
  assert.equal(invocationHasExplicitOverride('vitest run src/pages/dashboard-evidence.test.tsx'), true);
  assert.deepEqual(vitestInvocationSegments('node --test a.test.mjs && vitest run --passWithNoTests'), [
    'vitest run --passWithNoTests',
  ]);
  assert.deepEqual(vitestInvocationSegments('node --test a.test.mjs'), []);
});

test('every workspace package with a vitest test script pins an explicit vitest configuration', () => {
  const dirs = workspacePackageDirs();

  // Fail closed: a broken workspace enumeration must never silently pass.
  assert.ok(dirs.length >= 80, `expected at least 80 workspace packages, enumerated ${dirs.length}`);
  const relativeDirs = dirs.map((dir) => path.relative(repositoryRoot, dir).replaceAll('\\', '/'));
  for (const known of ['lib/services', 'packages/aef-sdk', 'artifacts/a11oy']) {
    assert.ok(relativeDirs.includes(known), `workspace enumeration missed ${known}`);
  }

  const violations = [];
  let vitestPackages = 0;
  for (const dir of dirs) {
    const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const testScript = pkg.scripts && typeof pkg.scripts.test === 'string' ? pkg.scripts.test : null;
    if (testScript === null || !/\bvitest\b/.test(testScript)) continue;
    vitestPackages += 1;
    const hasLocalConfig = VITEST_CONFIG_BASENAMES.some((name) => existsSync(path.join(dir, name)));
    for (const segment of vitestInvocationSegments(testScript)) {
      if (invocationHasExplicitOverride(segment) || hasLocalConfig) continue;
      violations.push(
        `${path.relative(repositoryRoot, dir).replaceAll('\\', '/')}: test script "${segment}" would resolve the ` +
          'workspace-root vitest.config.ts whose include globs match no files in this package — ' +
          'add a local vitest.config.* or an explicit --config/--root/--passWithNoTests/file-path pin',
      );
    }
  }

  assert.ok(vitestPackages >= 80, `expected at least 80 vitest-bearing packages, inspected ${vitestPackages}`);
  assert.deepEqual(
    violations,
    [],
    `packages with unpinned vitest test scripts (the "No test files found" trap):\n${violations.join('\n')}`,
  );
});
