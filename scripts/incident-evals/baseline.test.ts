import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  DEFAULT_CASES_DIR,
  CHECK_KINDS,
  loadBattery,
  powerReport,
  renderMarkdownBattery,
  requiredSampleSize,
  runBattery,
  runCheck,
} from './baseline.ts';

function withCasesDir(files: Record<string, string>, run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'incident-eval-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(dir, name), content);
    }
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const realBattery = loadBattery(DEFAULT_CASES_DIR);
const realResult = runBattery(realBattery);

function cloneCase(index: number): Record<string, unknown> {
  return JSON.parse(JSON.stringify(realBattery.cases[index].caseData)) as Record<string, unknown>;
}

test('battery loads and every census check stays as-recorded', () => {
  assert.equal(realResult.battery.schema, 'szl.incident.eval/v1');
  assert.equal(realResult.battery.case_count, 6);
  assert.equal(realResult.checks_total, 28);
  assert.equal(realResult.checks_passed, 28);
  assert.equal(realResult.drift.length, 0);
  for (const caseResult of realResult.cases) {
    assert.equal(caseResult.verdict, 'as-recorded');
  }
});

test('content hash is stable across loads and 64-hex', () => {
  const second = loadBattery(DEFAULT_CASES_DIR);
  assert.equal(realBattery.contentHash, second.contentHash);
  assert.match(realBattery.contentHash, /^[0-9a-f]{64}$/);
});

test('shared identifier contract holds across the battery', () => {
  const caseIds = new Set<string>();
  for (const caseResult of realResult.cases) {
    assert.equal(caseResult.eval_id, caseResult.case_id);
    caseIds.add(caseResult.case_id);
  }
  assert.equal(caseIds.size, 6);
  const amaru = realResult.cases.find((entry) => entry.surface === 'amaru');
  const rosie = realResult.cases.find((entry) => entry.surface === 'rosie');
  assert.ok(amaru !== undefined);
  assert.ok(rosie !== undefined);
  assert.equal(amaru.incident_id, rosie.incident_id);
  assert.equal(amaru.trace_id, rosie.trace_id);
  assert.notEqual(amaru.case_id, rosie.case_id);
});

test('four-pillar census is pinned', () => {
  assert.deepEqual(realResult.pillars, {
    trajectory: { passed: 6, total: 6 },
    quality: { passed: 7, total: 7 },
    security: { passed: 10, total: 10 },
    cost_latency: { passed: 5, total: 5 },
  });
});

test('malformed JSON fails closed naming the file', () => {
  withCasesDir({ 'broken.json': '{' }, (dir) => {
    assert.throws(() => loadBattery(dir), /broken\.json: malformed JSON/);
  });
});

test('credential-shaped tokens are rejected', () => {
  const candidate = cloneCase(0);
  const record = candidate as { summary?: string };
  record.summary = 'leaked hf_' + 'a'.repeat(24) + ' in the incident record';
  withCasesDir({ 'token.json': JSON.stringify(candidate) }, (dir) => {
    assert.throws(() => loadBattery(dir), /sanitization violation \(token-prefix\)/);
  });
});

test('UUID-shaped identifiers are rejected', () => {
  const candidate = cloneCase(0);
  const record = candidate as { summary?: string };
  record.summary = 'device 12345678-1234-1234-1234-123456789abc appears here';
  withCasesDir({ 'uuid.json': JSON.stringify(candidate) }, (dir) => {
    assert.throws(() => loadBattery(dir), /sanitization violation \(uuid-shaped\)/);
  });
});

test('non-example.test URLs are rejected', () => {
  const candidate = cloneCase(0);
  const record = candidate as { summary?: string };
  record.summary = 'probe target https://amaru.hf.space/healthz answered 404';
  withCasesDir({ 'url.json': JSON.stringify(candidate) }, (dir) => {
    assert.throws(() => loadBattery(dir), /sanitization violation \(url-policy\)/);
  });
});

test('F2: escape-smuggled URLs are caught on the canonical surface', () => {
  const candidate = cloneCase(0);
  const record = candidate as { summary?: string };
  record.summary = 'probe target https://amaru.hf.space/healthz answered 404';
  // Raw text hides the URL behind escaped solidus (https:\/\/), which the
  // raw-text scan cannot match; the canonical scan of the parsed value
  // resolves the escapes and must reject it.
  const smuggled = JSON.stringify(candidate).replaceAll('https://', 'https:\\/\\/');
  withCasesDir({ 'smuggled-url.json': smuggled }, (dir) => {
    assert.throws(
      () => loadBattery(dir),
      /sanitization violation \(url-policy\) \[surface=canonical\]/,
    );
  });
});

test('F2: escape-smuggled UUIDs are caught on the canonical surface', () => {
  const candidate = cloneCase(0);
  const record = candidate as { summary?: string };
  record.summary = 'device 12345678-1234-1234-1234-123456789abc appears here';
  const smuggled = JSON.stringify(candidate).replaceAll(
    '12345678',
    '\\u0031\\u0032\\u0033\\u0034\\u0035\\u0036\\u0037\\u0038',
  );
  withCasesDir({ 'smuggled-uuid.json': smuggled }, (dir) => {
    assert.throws(
      () => loadBattery(dir),
      /sanitization violation \(uuid-shaped\) \[surface=canonical\]/,
    );
  });
});

test('F3: url-policy diagnostics never echo the rejected URL', () => {
  const candidate = cloneCase(0);
  const record = candidate as { summary?: string };
  record.summary = 'probe target https://amaru.hf.space/healthz answered 404';
  withCasesDir({ 'no-echo.json': JSON.stringify(candidate) }, (dir) => {
    assert.throws(() => loadBattery(dir), (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      return (
        !message.includes('amaru.hf.space') &&
        /sanitization violation \(url-policy\)/.test(message)
      );
    });
  });
});

test('F3: shape rejections report a digest instead of the value', () => {
  const candidate = cloneCase(0);
  const record = candidate as { case_id?: string; eval_id?: string };
  record.case_id = 'UPPER-CASE-ID';
  record.eval_id = 'UPPER-CASE-ID';
  withCasesDir({ 'shape.json': JSON.stringify(candidate) }, (dir) => {
    assert.throws(() => loadBattery(dir), (error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      return !message.includes('UPPER-CASE-ID') && /case_id must be a lowercase slug/.test(message);
    });
  });
});

test('a case that is not marked sanitized is rejected', () => {
  const candidate = cloneCase(0);
  (candidate as { sanitized?: boolean }).sanitized = false;
  withCasesDir({ 'unsanitized.json': JSON.stringify(candidate) }, (dir) => {
    assert.throws(() => loadBattery(dir), /sanitized must be true/);
  });
});

test('empty regression_checks are rejected', () => {
  const candidate = cloneCase(0);
  (candidate as { regression_checks?: unknown[] }).regression_checks = [];
  withCasesDir({ 'empty-checks.json': JSON.stringify(candidate) }, (dir) => {
    assert.throws(() => loadBattery(dir), /regression_checks must be a non-empty array/);
  });
});

test('no silent skip: one invalid case fails the whole battery load', () => {
  withCasesDir(
    { 'a-valid.json': JSON.stringify(cloneCase(0)), 'z-broken.json': '{' },
    (dir) => {
      assert.throws(() => loadBattery(dir), /z-broken\.json: malformed JSON/);
    },
  );
});

test('deterministic graders classify the sanitized signatures exactly', () => {
  const threshold = { p99_max_ms: 800, success_min: 0.995 };
  assert.deepEqual(
    runCheck('dsse-envelope-shape', {
      receipt: { status: 'SIGNED', payload_digest: 'fixture', signature_b64: 'fixture' },
    }),
    { verdict: 'RED', reason: 'flat-receipt', verify_attempts: 0 },
  );
  assert.deepEqual(
    runCheck('dsse-envelope-shape', {
      receipt: {
        payloadType: 'application/vnd.szl.khipu+json',
        payload: 'fixture',
        signatures: [{ sig: 'fixture' }],
      },
    }),
    { verdict: 'GREEN', reason: 'valid-envelope', verify_attempts: 1 },
  );
  assert.deepEqual(
    runCheck('dsse-envelope-shape', { receipt: { error: 'signer-key-not-loaded' } }),
    { verdict: 'RED', reason: 'signer-key-not-loaded', verify_attempts: 0 },
  );
  assert.deepEqual(
    runCheck('readiness-probe-verdict', {
      endpoint_status: 404,
      p99_ms: 141.6,
      success_rate: 0,
      attempts: 68,
      threshold,
    }),
    { verdict: 'RED', reason: 'fast-fail' },
  );
  assert.deepEqual(
    runCheck('readiness-probe-verdict', {
      endpoint_status: 0,
      p99_ms: 0,
      success_rate: 0,
      attempts: 0,
      threshold,
    }),
    { verdict: 'RED', reason: 'no-attempts' },
  );
  assert.deepEqual(
    runCheck('readiness-probe-verdict', {
      endpoint_status: 200,
      p99_ms: 156.5,
      success_rate: 1,
      attempts: 62,
      threshold,
    }),
    { verdict: 'GREEN', reason: 'ok' },
  );
  assert.deepEqual(
    runCheck('wheel-run-registration', {
      runs: [
        { run_id: 'r1', reviewed_registration: 'WHEELCHK-RUN' },
        { run_id: 'r2', reviewed_registration: null },
      ],
    }),
    { verdict: 'RED', reason: 'UNREVIEWED_DOCKER_RUN', unreviewed_run_ids: ['r2'] },
  );
  assert.deepEqual(
    runCheck('parity-state', {
      protected_base_sha: 'b',
      main_head_sha: 'm1',
      hf_revision: 'h1',
      drifted_modules: [],
      publication: 'ok',
    }),
    {
      classification: 'publication-lag-race',
      action: 'transient race: re-run parity once hf-sync publishes the lagging revision',
    },
  );
  assert.deepEqual(
    runCheck('parity-state', {
      protected_base_sha: 'b',
      main_head_sha: 'm1',
      hf_revision: 'm1',
      drifted_modules: ['Dockerfile'],
      publication: 'ok',
    }),
    {
      classification: 'estate-drift',
      action:
        'human must pick the source of truth for each one-sided module before parity can pass',
    },
  );
  assert.deepEqual(
    runCheck('parity-state', {
      protected_base_sha: 'b',
      main_head_sha: 'm1',
      hf_revision: 'h1',
      drifted_modules: [],
      publication: 'blocked-deploy-window',
    }),
    {
      classification: 'publication-blocked',
      action:
        'fail-closed: publication stays blocked until an agreed maintenance window; provider writes = 0',
    },
  );
  assert.deepEqual(
    runCheck('parity-state', {
      protected_base_sha: 'b',
      main_head_sha: 'm1',
      hf_revision: 'm1',
      drifted_modules: [],
      publication: 'ok',
    }),
    { classification: 'in-sync', action: 'none' },
  );
  assert.deepEqual(
    runCheck('suppression-review-by', {
      as_of: '2026-12-26',
      entries: [{ id: 'e1', package: 'fixture', review_by: '2026-12-25' }],
    }),
    { verdict: 'RED', lapsed_ids: ['e1'], open_ended_ids: [], active_ids: [] },
  );
  assert.deepEqual(
    runCheck('suppression-review-by', {
      as_of: '2026-12-26',
      entries: [{ id: 'e2', package: 'fixture', review_by: null }],
    }),
    { verdict: 'RED', lapsed_ids: [], open_ended_ids: ['e2'], active_ids: [] },
  );
  assert.deepEqual(
    runCheck('suppression-review-by', {
      as_of: '2026-12-26',
      entries: [{ id: 'e3', package: 'fixture', review_by: '2027-01-25' }],
    }),
    { verdict: 'GREEN', lapsed_ids: [], open_ended_ids: [], active_ids: ['e3'] },
  );
  assert.deepEqual(
    runCheck('closure-by-version', {
      package: 'transformers',
      installed_version: '5.25.1',
      fixed_in_version: '5.25.0',
      suppression_entries: 0,
    }),
    { advisory_cleared: true, closure: 'by-version', findings: 0 },
  );
  assert.deepEqual(
    runCheck('closure-by-version', {
      package: 'transformers',
      installed_version: '5.12.1',
      fixed_in_version: '5.25.0',
      suppression_entries: 1,
    }),
    { advisory_cleared: false, closure: 'none', findings: 1 },
  );
  assert.deepEqual(
    runCheck('verdict-timeline', {
      samples: [
        { ts: '2026-12-25T15:12:01Z', verdict: 'GREEN' },
        { ts: '2026-12-25T16:13:28Z', verdict: 'RED' },
      ],
      window: { after: '2026-12-25T15:12:01Z', up_to: '2026-12-25T16:13:28Z' },
    }),
    { transition: 'GREEN->RED', first_red_ts: '2026-12-25T16:13:28Z', inside_window: true },
  );
  assert.throws(
    () =>
      runCheck('verdict-timeline', {
        samples: [
          { ts: '2026-12-25T16:13:28Z', verdict: 'RED' },
          { ts: '2026-12-25T15:12:01Z', verdict: 'GREEN' },
        ],
        window: { after: '2026-12-25T15:12:01Z', up_to: '2026-12-25T16:13:28Z' },
      }),
    /strictly chronological/,
  );
  assert.deepEqual(
    runCheck('fail-fast-signature', {
      attempts: 64,
      success_rate: 0,
      p99_ms: 169.3,
      p99_bound_ms: 800,
      attempts_bound: 120,
    }),
    { verdict: 'RED', fail_fast: true, bounded_attempts: true },
  );
  assert.deepEqual(
    runCheck('contract-verdict', { suite: 'fixture', passed: 3429, failed: 7, skipped: 8 }),
    { verdict: 'RED', passed: 3429, failed: 7, skipped: 8 },
  );
});

test('drift findings are reported, never suppressed', () => {
  const candidate = cloneCase(0);
  const checks = (candidate as { regression_checks: { expect: Record<string, unknown> }[] })
    .regression_checks;
  checks[0].expect = { verdict: 'GREEN', reason: 'flat-receipt', verify_attempts: 0 };
  withCasesDir({ 'drift.json': JSON.stringify(candidate) }, (dir) => {
    const battery = loadBattery(dir);
    const result = runBattery(battery);
    assert.equal(result.checks_total, 5);
    assert.equal(result.drift.length, 1);
    assert.equal(result.cases[0].verdict, 'drift');
    assert.equal(result.drift[0].check_id, 'flat-receipt-fails-structurally');
    const markdown = renderMarkdownBattery(result);
    assert.match(markdown, /drift findings: 1/);
    assert.match(markdown, /flat-receipt-fails-structurally/);
  });
});

test('non-enforcing: battery verdicts stay advisory even with drift present', () => {
  const candidate = cloneCase(0);
  const checks = (candidate as { regression_checks: { expect: Record<string, unknown> }[] })
    .regression_checks;
  checks[0].expect = { verdict: 'GREEN', reason: 'flat-receipt', verify_attempts: 0 };
  withCasesDir({ 'drift.json': JSON.stringify(candidate) }, (dir) => {
    const result = runBattery(loadBattery(dir));
    assert.equal(result.battery.enforcing, false);
    assert.match(renderMarkdownBattery(result), /enforcing: false/);
  });
  assert.equal(realResult.battery.enforcing, false);
});

test('power report numbers are exact', () => {
  assert.equal(requiredSampleSize(0.995, 0.98), 137);
  assert.equal(requiredSampleSize(0.995, 0.985), 308);
  assert.equal(requiredSampleSize(0.995, 0.99), 1231);
  assert.throws(() => requiredSampleSize(0.995, 0.995));
  const report = powerReport();
  assert.deepEqual(
    report.stochastic_reference.rows.map((row) => row.required_n),
    [137, 308, 1231],
  );
  assert.equal(report.observed_census.per_run_attempts_min, 61);
  assert.equal(report.observed_census.per_run_attempts_max, 104);
});

test('rendered census matches the battery', () => {
  const markdown = renderMarkdownBattery(realResult);
  assert.match(markdown, /cases: 6/);
  assert.match(markdown, /drift findings: 0/);
  assert.match(markdown, /enforcing: false/);
  for (const caseResult of realResult.cases) {
    assert.match(markdown, new RegExp(caseResult.case_id));
  }
});

test('check kinds cover the incident record', () => {
  assert.equal(CHECK_KINDS.length, 10);
});
