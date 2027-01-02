// scripts/incident-evals/baseline.ts
//
// Incident -> eval baseline battery (EVOLVE US master plan 2026-12-26,
// TOP_10_ADOPTIONS #2 -> DEDUPED_DOMAIN_MAP row 7).
//
// Converts the estate's sanitized December-2025 incident record into a
// versioned regression battery: every case is a fixed census check scored
// on the four-pillar rubric (trajectory, quality, security, cost/latency)
// with shared incident/trace/eval identifiers.
//
// Doctrine (the plan's row-7 constraint note):
// - fail-closed: malformed, unsanitized or unknown fixtures abort the run;
//   nothing is silently skipped
// - no suppression: every failed check is reported with its expected and
//   actual result, never filtered
// - no-echo diagnostics: validator rejections never echo the rejected
//   material back into logs; they report the rule plus a length and a
//   sha-256 digest of the rejected value (adjudication F3). The fixture
//   author reads the fixture itself for the content.
// - non-enforcing: battery verdicts are recorded as evidence; thresholds
//   stay advisory until the baseline review ratifies them
//
// Zero-dependency (node: builtins only). Node >= 24 (TS type stripping).

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const BATTERY_ID = 'incident-eval-baseline';
export const BATTERY_VERSION = 'v1';
export const CASE_SCHEMA = 'szl.incident.eval/v1';

export const FOUR_PILLARS = ['trajectory', 'quality', 'security', 'cost_latency'] as const;
export type Pillar = (typeof FOUR_PILLARS)[number];

export const SURFACES = ['a11oy', 'amaru', 'rosie', 'platform', 'edge'] as const;
export type Surface = (typeof SURFACES)[number];

export const CHECK_KINDS = [
  'cascade-accounting',
  'closure-by-version',
  'contract-verdict',
  'dsse-envelope-shape',
  'fail-fast-signature',
  'parity-state',
  'readiness-probe-verdict',
  'suppression-review-by',
  'verdict-timeline',
  'wheel-run-registration',
] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

export interface RegressionCheck {
  check_id: string;
  kind: CheckKind;
  pillar: Pillar;
  description: string;
  input: Record<string, unknown>;
  expect: Record<string, unknown>;
}

export interface IncidentCase {
  schema: string;
  case_id: string;
  eval_id: string;
  incident_id: string;
  trace_id: string;
  surface: Surface;
  recorded_date: string;
  sanitized: boolean;
  source_type: string;
  title: string;
  summary: string;
  incident_class: string;
  recorded_facts: Record<string, unknown>;
  advisory_thresholds: Record<string, unknown>;
  regression_checks: RegressionCheck[];
  provenance: { plan: string; sources: string[] };
}

export interface LoadedCase {
  file: string;
  rawDigest: string;
  caseData: IncidentCase;
}

export interface Battery {
  cases: LoadedCase[];
  contentHash: string;
}

export interface CheckResult {
  check_id: string;
  kind: CheckKind;
  pillar: Pillar;
  pass: boolean;
  expected: unknown;
  actual: unknown;
}

export interface PillarScore {
  passed: number;
  total: number;
}

export interface CaseResult {
  case_id: string;
  incident_id: string;
  trace_id: string;
  eval_id: string;
  surface: Surface;
  recorded_date: string;
  title: string;
  verdict: 'as-recorded' | 'drift';
  checks_passed: number;
  checks_total: number;
  pillars: Record<Pillar, PillarScore>;
  checks: CheckResult[];
  advisory_thresholds: Record<string, unknown>;
}

export interface DriftFinding {
  case_id: string;
  check_id: string;
  kind: CheckKind;
  pillar: Pillar;
  expected: unknown;
  actual: unknown;
}

export interface PowerRow {
  baseline_pass_rate: number;
  detectable_pass_rate: number;
  required_n: number;
}

export interface PowerReport {
  census: { deterministic: true; statement: string };
  stochastic_reference: { method: string; z_alpha: number; z_beta: number; rows: PowerRow[] };
  observed_census: { per_run_attempts_min: number; per_run_attempts_max: number; statement: string };
}

export interface BatteryResult {
  battery: {
    battery_id: string;
    battery_version: string;
    schema: string;
    case_count: number;
    check_count: number;
    content_hash: string;
    enforcing: false;
  };
  cases: CaseResult[];
  pillars: Record<Pillar, PillarScore>;
  checks_passed: number;
  checks_total: number;
  drift: DriftFinding[];
  power: PowerReport;
}

export const DEFAULT_CASES_DIR = fileURLToPath(new URL('../../evals/incidents/cases', import.meta.url));

const CENSUS_STATEMENT =
  'deterministic - every case is a fixed check on a fixed fixture, so any ' +
  'regression is detected with certainty and sampling error is zero.';
const STOCHASTIC_METHOD =
  'one-sided one-sample normal approximation for a proportion, ' +
  'alpha = 0.05, power = 0.80.';
const OBSERVED_CENSUS_STATEMENT =
  'the recorded readiness receipts carry 61-104 attempts per endpoint per ' +
  'run - below the n = 1231 needed to detect a 0.995 -> 0.99 drop at the ' +
  'recorded thresholds, which is why thresholds stay non-enforcing until ' +
  'the baseline review.';

const BANNED_PATTERNS: { id: string; pattern: RegExp; message: string }[] = [
  {
    id: 'private-key-block',
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    message: 'private-key material is banned in fixtures',
  },
  {
    id: 'token-prefix',
    pattern:
      /\b(?:sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|hf_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/,
    message: 'credential-shaped tokens are banned in fixtures',
  },
  {
    id: 'bearer-value',
    pattern: /Bearer\s+[A-Za-z0-9._~+/=-]{16,}/,
    message: 'bearer credential values are banned in fixtures',
  },
  {
    id: 'uuid-shaped',
    pattern:
      /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/,
    message:
      'UUID-shaped identifiers are banned in fixtures (device/resource ids are sanitized out)',
  },
];

const ALLOWED_URL =
  /^https?:\/\/(?:localhost(?::\d+)?(?:\/|$)|[a-z0-9.-]+\.example\.test(?::\d+)?(?:\/|$))/;
const ANY_URL = /https?:\/\/[^\s'"<>)]+/g;

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('[incident-eval] ' + label + ' must be an object');
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('[incident-eval] ' + label + ' must be a non-empty string');
  }
  return value;
}

function asNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('[incident-eval] ' + label + ' must be a finite number');
  }
  return value;
}

function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error('[incident-eval] ' + label + ' must be an array');
  }
  return value;
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * F3 (adjudicated): a bounded, content-free digest of a rejected value.
 * Diagnostics may name the field and the broken rule, but never echo the
 * rejected material itself into logs.
 */
export function rejectedDigest(value: string): string {
  return (
    'value withheld (len=' +
    value.length +
    ', sha256=' +
    createHash('sha256').update(value).digest('hex').slice(0, 12) +
    ')'
  );
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  const aKeys = Object.keys(a).sort();
  const bKeys = Object.keys(b).sort();
  if (aKeys.length !== bKeys.length) {
    return false;
  }
  for (let index = 0; index < aKeys.length; index += 1) {
    if (aKeys[index] !== bKeys[index]) {
      return false;
    }
  }
  for (const key of aKeys) {
    if (!deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) {
      return false;
    }
  }
  return true;
}

/**
 * Fail-closed case validation: schema, identifiers, sanitization. A case
 * that fails any rule aborts the battery - it is never silently skipped.
 */
export function validateCase(value: unknown, file: string, rawText: string): IncidentCase {
  const fail = (message: string): never => {
    throw new Error('[incident-eval] ' + file + ': ' + message);
  };
  const label = (field: string): string => file + ': ' + field;
  // F2 (adjudicated): a raw-text scan alone is escapable - JSON escapes
  // such as \/ or \u00XX hide banned material from a raw regex. The same
  // policy therefore also scans the canonical re-serialization of the
  // parsed value, where every escape is resolved to its true character.
  // Both surfaces fail closed; neither ever echoes the rejected material.
  const scanSanitization = (text: string, surface: 'raw' | 'canonical'): void => {
    for (const banned of BANNED_PATTERNS) {
      if (banned.pattern.test(text)) {
        fail(
          'sanitization violation (' + banned.id + ') [surface=' + surface + ']: ' +
            banned.message,
        );
      }
    }
    const urls = text.match(ANY_URL);
    if (urls !== null) {
      for (const url of urls) {
        if (!ALLOWED_URL.test(url)) {
          fail(
            'sanitization violation (url-policy) [surface=' + surface +
              ']: only localhost and *.example.test URLs are allowed in fixtures; rejected ' +
              rejectedDigest(url),
          );
        }
      }
    }
  };
  scanSanitization(rawText, 'raw');
  scanSanitization(JSON.stringify(value), 'canonical');
  const caseRecord = asRecord(value, file + ': case');
  if (caseRecord.schema !== CASE_SCHEMA) {
    fail('schema must be ' + CASE_SCHEMA);
  }
  const caseId = asString(caseRecord.case_id, label('case_id'));
  if (!/^[a-z0-9][a-z0-9-]*$/.test(caseId)) {
    fail('case_id must be a lowercase slug; rejected ' + rejectedDigest(caseId));
  }
  if (caseRecord.eval_id !== caseId) {
    fail('eval_id must equal case_id at schema v1 (shared identifier contract)');
  }
  const incidentId = asString(caseRecord.incident_id, label('incident_id'));
  if (!/^[A-Z0-9][A-Z0-9._-]*$/.test(incidentId)) {
    fail('incident_id must be an uppercase identifier; rejected ' + rejectedDigest(incidentId));
  }
  const traceId = asString(caseRecord.trace_id, label('trace_id'));
  if (!/^trace\/[a-z0-9][a-z0-9./-]*$/.test(traceId)) {
    fail('trace_id must look like trace/<slug>; rejected ' + rejectedDigest(traceId));
  }
  const surface = asString(caseRecord.surface, label('surface'));
  if (!(SURFACES as readonly string[]).includes(surface)) {
    fail('surface must be one of ' + SURFACES.join(', ') + '; rejected ' + rejectedDigest(surface));
  }
  const recordedDate = asString(caseRecord.recorded_date, label('recorded_date'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(recordedDate)) {
    fail('recorded_date must be YYYY-MM-DD; rejected ' + rejectedDigest(recordedDate));
  }
  if (caseRecord.sanitized !== true) {
    fail('sanitized must be true');
  }
  if (caseRecord.source_type !== 'synthetic-sanitized') {
    fail('source_type must be synthetic-sanitized');
  }
  asString(caseRecord.title, label('title'));
  asString(caseRecord.summary, label('summary'));
  asString(caseRecord.incident_class, label('incident_class'));
  asRecord(caseRecord.recorded_facts, label('recorded_facts'));
  asRecord(caseRecord.advisory_thresholds, label('advisory_thresholds'));
  if (!Array.isArray(caseRecord.regression_checks) || caseRecord.regression_checks.length === 0) {
    fail('regression_checks must be a non-empty array');
  }
  const seenCheckIds = new Set<string>();
  for (const entry of caseRecord.regression_checks) {
    const check = asRecord(entry, file + ': regression_check');
    const checkId = asString(check.check_id, file + ': check_id');
    if (seenCheckIds.has(checkId)) {
      fail('duplicate check_id; rejected ' + rejectedDigest(checkId));
    }
    seenCheckIds.add(checkId);
    const kind = asString(check.kind, file + ': ' + checkId + ' kind');
    if (!(CHECK_KINDS as readonly string[]).includes(kind)) {
      fail('unknown check kind; rejected ' + rejectedDigest(kind));
    }
    const pillar = asString(check.pillar, file + ': ' + checkId + ' pillar');
    if (!(FOUR_PILLARS as readonly string[]).includes(pillar)) {
      fail('unknown pillar; rejected ' + rejectedDigest(pillar));
    }
    asString(check.description, file + ': ' + checkId + ' description');
    asRecord(check.input, file + ': ' + checkId + ' input');
    asRecord(check.expect, file + ': ' + checkId + ' expect');
  }
  const provenance = asRecord(caseRecord.provenance, label('provenance'));
  asString(provenance.plan, label('provenance.plan'));
  if (
    !Array.isArray(provenance.sources) ||
    provenance.sources.length === 0 ||
    provenance.sources.some((source) => typeof source !== 'string' || source.length === 0)
  ) {
    fail('provenance.sources must be a non-empty array of non-empty strings');
  }
  return caseRecord as IncidentCase;
}

function compareVersions(a: string, b: string): number {
  const versionPattern = /^\d+(\.\d+)*$/;
  if (!versionPattern.test(a) || !versionPattern.test(b)) {
    throw new Error(
      '[incident-eval] versions must be dot-separated integers; left ' +
        rejectedDigest(a) +
        ', right ' +
        rejectedDigest(b),
    );
  }
  const aParts = a.split('.').map((part) => Number.parseInt(part, 10));
  const bParts = b.split('.').map((part) => Number.parseInt(part, 10));
  const length = Math.max(aParts.length, bParts.length);
  for (let index = 0; index < length; index += 1) {
    const aValue = aParts[index] ?? 0;
    const bValue = bParts[index] ?? 0;
    if (aValue !== bValue) {
      return aValue < bValue ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Deterministic graders. Each returns the classified result for a
 * sanitized incident signature; input shapes are validated fail-closed.
 */
export function runCheck(kind: CheckKind, input: unknown): Record<string, unknown> {
  const i = asRecord(input, 'check input (' + kind + ')');
  switch (kind) {
    case 'dsse-envelope-shape': {
      const receipt = asRecord(i.receipt, 'dsse-envelope-shape.receipt');
      if (receipt.error === 'signer-key-not-loaded') {
        return { verdict: 'RED', reason: 'signer-key-not-loaded', verify_attempts: 0 };
      }
      const payloadType = asOptionalString(receipt.payloadType);
      const payload = asOptionalString(receipt.payload);
      const signatures = Array.isArray(receipt.signatures) ? receipt.signatures : [];
      const hasSignature = signatures.some((entry) => {
        if (typeof entry !== 'object' || entry === null) {
          return false;
        }
        return asOptionalString((entry as Record<string, unknown>).sig) !== undefined;
      });
      if (payloadType !== undefined && payload !== undefined && hasSignature) {
        return { verdict: 'GREEN', reason: 'valid-envelope', verify_attempts: 1 };
      }
      if (
        receipt.status === 'SIGNED' &&
        asOptionalString(receipt.payload_digest) !== undefined &&
        asOptionalString(receipt.signature_b64) !== undefined
      ) {
        return { verdict: 'RED', reason: 'flat-receipt', verify_attempts: 0 };
      }
      return { verdict: 'RED', reason: 'missing-envelope-fields', verify_attempts: 0 };
    }
    case 'readiness-probe-verdict': {
      const status = asNumber(i.endpoint_status, 'readiness-probe-verdict.endpoint_status');
      const p99Ms = asNumber(i.p99_ms, 'readiness-probe-verdict.p99_ms');
      const successRate = asNumber(i.success_rate, 'readiness-probe-verdict.success_rate');
      const attempts = asNumber(i.attempts, 'readiness-probe-verdict.attempts');
      const threshold = asRecord(i.threshold, 'readiness-probe-verdict.threshold');
      const p99Max = asNumber(threshold.p99_max_ms, 'readiness-probe-verdict.threshold.p99_max_ms');
      const successMin = asNumber(
        threshold.success_min,
        'readiness-probe-verdict.threshold.success_min',
      );
      if (attempts === 0) {
        return { verdict: 'RED', reason: 'no-attempts' };
      }
      const healthy = status >= 200 && status < 300 && successRate >= successMin && p99Ms <= p99Max;
      if (healthy) {
        return { verdict: 'GREEN', reason: 'ok' };
      }
      return { verdict: 'RED', reason: p99Ms <= p99Max ? 'fast-fail' : 'slow-fail' };
    }
    case 'wheel-run-registration': {
      const runs = asArray(i.runs, 'wheel-run-registration.runs');
      if (runs.length === 0) {
        throw new Error('[incident-eval] wheel-run-registration.runs must not be empty');
      }
      const unreviewedRunIds: string[] = [];
      for (const entry of runs) {
        const run = asRecord(entry, 'wheel-run-registration.run');
        const runId = asString(run.run_id, 'wheel-run-registration.run_id');
        if (typeof run.reviewed_registration !== 'string' || run.reviewed_registration.length === 0) {
          unreviewedRunIds.push(runId);
        }
      }
      if (unreviewedRunIds.length > 0) {
        return {
          verdict: 'RED',
          reason: 'UNREVIEWED_DOCKER_RUN',
          unreviewed_run_ids: unreviewedRunIds,
        };
      }
      return { verdict: 'GREEN', reason: 'all-registered', unreviewed_run_ids: [] };
    }
    case 'cascade-accounting': {
      const contracts = asArray(i.contracts, 'cascade-accounting.contracts');
      if (contracts.length === 0) {
        throw new Error('[incident-eval] cascade-accounting.contracts must not be empty');
      }
      let totalErrorRows = 0;
      const traceIds = new Set<string>();
      for (const entry of contracts) {
        const contract = asRecord(entry, 'cascade-accounting.contract');
        totalErrorRows += asNumber(contract.error_rows, 'cascade-accounting.error_rows');
        traceIds.add(asString(contract.trace_id, 'cascade-accounting.trace_id'));
      }
      const rootCauses = traceIds.size;
      const unified = rootCauses === 1;
      const attributable = unified ? [...traceIds][0] : '';
      return {
        total_error_rows: totalErrorRows,
        root_causes: rootCauses,
        unified: unified,
        attributable_trace_id: attributable,
      };
    }
    case 'parity-state': {
      const mainHead = asString(i.main_head_sha, 'parity-state.main_head_sha');
      const hfRevision = asString(i.hf_revision, 'parity-state.hf_revision');
      const publication = asString(i.publication, 'parity-state.publication');
      if (publication !== 'ok' && publication !== 'blocked-deploy-window') {
        throw new Error(
          '[incident-eval] parity-state.publication must be ok or blocked-deploy-window; ' +
            'rejected ' +
            rejectedDigest(publication),
        );
      }
      const drifted = asArray(i.drifted_modules, 'parity-state.drifted_modules');
      for (const entry of drifted) {
        asString(entry, 'parity-state.drifted_modules entry');
      }
      if (publication === 'blocked-deploy-window') {
        return {
          classification: 'publication-blocked',
          action:
            'fail-closed: publication stays blocked until an agreed maintenance window; provider writes = 0',
        };
      }
      if (drifted.length > 0) {
        return {
          classification: 'estate-drift',
          action:
            'human must pick the source of truth for each one-sided module before parity can pass',
        };
      }
      if (hfRevision !== mainHead) {
        return {
          classification: 'publication-lag-race',
          action: 'transient race: re-run parity once hf-sync publishes the lagging revision',
        };
      }
      return { classification: 'in-sync', action: 'none' };
    }
    case 'suppression-review-by': {
      const asOf = asString(i.as_of, 'suppression-review-by.as_of');
      const entries = asArray(i.entries, 'suppression-review-by.entries');
      if (entries.length === 0) {
        throw new Error('[incident-eval] suppression-review-by.entries must not be empty');
      }
      const lapsedIds: string[] = [];
      const openEndedIds: string[] = [];
      const activeIds: string[] = [];
      for (const entry of entries) {
        const record = asRecord(entry, 'suppression-review-by.entry');
        const id = asString(record.id, 'suppression-review-by.id');
        const reviewBy = record.review_by;
        if (typeof reviewBy !== 'string' || reviewBy.length === 0) {
          openEndedIds.push(id);
        } else if (reviewBy < asOf) {
          lapsedIds.push(id);
        } else {
          activeIds.push(id);
        }
      }
      const verdict = lapsedIds.length > 0 || openEndedIds.length > 0 ? 'RED' : 'GREEN';
      return { verdict: verdict, lapsed_ids: lapsedIds, open_ended_ids: openEndedIds, active_ids: activeIds };
    }
    case 'closure-by-version': {
      const installed = asString(i.installed_version, 'closure-by-version.installed_version');
      const fixedIn = asString(i.fixed_in_version, 'closure-by-version.fixed_in_version');
      const suppressions = asNumber(i.suppression_entries, 'closure-by-version.suppression_entries');
      const cleared = compareVersions(installed, fixedIn) >= 0;
      const closure = !cleared ? 'none' : suppressions === 0 ? 'by-version' : 'by-suppression';
      return { advisory_cleared: cleared, closure: closure, findings: cleared ? 0 : 1 };
    }
    case 'verdict-timeline': {
      const samples = asArray(i.samples, 'verdict-timeline.samples');
      if (samples.length < 2) {
        throw new Error('[incident-eval] verdict-timeline.samples needs at least two samples');
      }
      const window = asRecord(i.window, 'verdict-timeline.window');
      const after = asString(window.after, 'verdict-timeline.window.after');
      const upTo = asString(window.up_to, 'verdict-timeline.window.up_to');
      let lastGreenTs: string | null = null;
      let firstRedTs: string | null = null;
      let previousTs = '';
      for (const entry of samples) {
        const sample = asRecord(entry, 'verdict-timeline.sample');
        const ts = asString(sample.ts, 'verdict-timeline.sample.ts');
        if (previousTs !== '' && !(previousTs < ts)) {
          throw new Error('[incident-eval] verdict-timeline samples must be strictly chronological');
        }
        previousTs = ts;
        const verdict = asString(sample.verdict, 'verdict-timeline.sample.verdict');
        if (verdict !== 'GREEN' && verdict !== 'RED') {
          throw new Error(
            '[incident-eval] verdict-timeline sample verdict must be GREEN or RED; ' +
              'rejected ' +
              rejectedDigest(verdict),
          );
        }
        if (verdict === 'GREEN' && firstRedTs === null) {
          lastGreenTs = ts;
        }
        if (verdict === 'RED' && firstRedTs === null && lastGreenTs !== null) {
          firstRedTs = ts;
        }
      }
      const transition = lastGreenTs !== null && firstRedTs !== null ? 'GREEN->RED' : 'none';
      const insideWindow = firstRedTs !== null && firstRedTs > after && firstRedTs <= upTo;
      return { transition: transition, first_red_ts: firstRedTs ?? '', inside_window: insideWindow };
    }
    case 'fail-fast-signature': {
      const attempts = asNumber(i.attempts, 'fail-fast-signature.attempts');
      const successRate = asNumber(i.success_rate, 'fail-fast-signature.success_rate');
      const p99Ms = asNumber(i.p99_ms, 'fail-fast-signature.p99_ms');
      const p99Bound = asNumber(i.p99_bound_ms, 'fail-fast-signature.p99_bound_ms');
      const attemptsBound = asNumber(i.attempts_bound, 'fail-fast-signature.attempts_bound');
      return {
        verdict: successRate >= 1 ? 'GREEN' : 'RED',
        fail_fast: p99Ms <= p99Bound,
        bounded_attempts: attempts <= attemptsBound,
      };
    }
    case 'contract-verdict': {
      const passed = asNumber(i.passed, 'contract-verdict.passed');
      const failed = asNumber(i.failed, 'contract-verdict.failed');
      const skipped = asNumber(i.skipped, 'contract-verdict.skipped');
      return { verdict: failed > 0 ? 'RED' : 'GREEN', passed: passed, failed: failed, skipped: skipped };
    }
  }
}

/**
 * Loads the battery fail-closed: unreadable directories, malformed JSON,
 * schema violations and sanitization violations abort the whole load.
 * No case is silently skipped.
 */
export function loadBattery(casesDir: string): Battery {
  let entries: string[];
  try {
    entries = readdirSync(casesDir);
  } catch {
    throw new Error('[incident-eval] cases directory not found or unreadable: ' + casesDir);
  }
  const files = entries.filter((entry) => entry.endsWith('.json')).sort();
  if (files.length === 0) {
    throw new Error('[incident-eval] no case files found in ' + casesDir);
  }
  const loaded: LoadedCase[] = [];
  const seenCaseIds = new Set<string>();
  for (const file of files) {
    const raw = readFileSync(join(casesDir, file), 'utf8');
    const rawDigest = createHash('sha256').update(raw).digest('hex');
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // F3 (adjudicated): the parser error echoes a raw-text snippet of
      // unvalidated material; report the failure without it instead.
      throw new Error(
        '[incident-eval] ' + file + ': malformed JSON (parse rejected, detail withheld; ' +
          'inspect the fixture; raw sha256=' +
          rawDigest.slice(0, 12) +
          ')',
      );
    }
    const caseData = validateCase(parsed, file, raw);
    if (seenCaseIds.has(caseData.case_id)) {
      throw new Error('[incident-eval] duplicate case_id across battery: ' + caseData.case_id);
    }
    seenCaseIds.add(caseData.case_id);
    loaded.push({ file: file, rawDigest: rawDigest, caseData: caseData });
  }
  return { cases: loaded, contentHash: computeContentHash(loaded) };
}

export function computeContentHash(cases: LoadedCase[]): string {
  const hasher = createHash('sha256');
  const sorted = [...cases].sort((a, b) =>
    a.caseData.case_id < b.caseData.case_id ? -1 : a.caseData.case_id > b.caseData.case_id ? 1 : 0,
  );
  for (const loaded of sorted) {
    hasher.update(loaded.caseData.case_id);
    hasher.update('\n');
    hasher.update(loaded.rawDigest);
    hasher.update('\n');
  }
  return hasher.digest('hex');
}

function emptyPillarMap(): Record<Pillar, PillarScore> {
  return {
    trajectory: { passed: 0, total: 0 },
    quality: { passed: 0, total: 0 },
    security: { passed: 0, total: 0 },
    cost_latency: { passed: 0, total: 0 },
  };
}

export function runBattery(battery: Battery): BatteryResult {
  const pillarTotals = emptyPillarMap();
  const caseResults: CaseResult[] = [];
  const drift: DriftFinding[] = [];
  let checksPassed = 0;
  let checksTotal = 0;
  for (const loaded of battery.cases) {
    const caseData = loaded.caseData;
    const perCasePillars = emptyPillarMap();
    const checkResults: CheckResult[] = [];
    let casePassed = 0;
    for (const check of caseData.regression_checks) {
      const actual = runCheck(check.kind, check.input);
      const pass = deepEqual(actual, check.expect);
      checkResults.push({
        check_id: check.check_id,
        kind: check.kind,
        pillar: check.pillar,
        pass: pass,
        expected: check.expect,
        actual: actual,
      });
      perCasePillars[check.pillar].total += 1;
      pillarTotals[check.pillar].total += 1;
      if (pass) {
        perCasePillars[check.pillar].passed += 1;
        pillarTotals[check.pillar].passed += 1;
        casePassed += 1;
        checksPassed += 1;
      } else {
        drift.push({
          case_id: caseData.case_id,
          check_id: check.check_id,
          kind: check.kind,
          pillar: check.pillar,
          expected: check.expect,
          actual: actual,
        });
      }
      checksTotal += 1;
    }
    caseResults.push({
      case_id: caseData.case_id,
      incident_id: caseData.incident_id,
      trace_id: caseData.trace_id,
      eval_id: caseData.eval_id,
      surface: caseData.surface,
      recorded_date: caseData.recorded_date,
      title: caseData.title,
      verdict: casePassed === caseData.regression_checks.length ? 'as-recorded' : 'drift',
      checks_passed: casePassed,
      checks_total: caseData.regression_checks.length,
      pillars: perCasePillars,
      checks: checkResults,
      advisory_thresholds: caseData.advisory_thresholds,
    });
  }
  return {
    battery: {
      battery_id: BATTERY_ID,
      battery_version: BATTERY_VERSION,
      schema: CASE_SCHEMA,
      case_count: battery.cases.length,
      check_count: checksTotal,
      content_hash: battery.contentHash,
      enforcing: false,
    },
    cases: caseResults,
    pillars: pillarTotals,
    checks_passed: checksPassed,
    checks_total: checksTotal,
    drift: drift,
    power: powerReport(),
  };
}

const Z_ALPHA = 1.6449;
const Z_BETA = 0.8416;

export function requiredSampleSize(
  baselinePassRate: number,
  detectablePassRate: number,
): number {
  const delta = baselinePassRate - detectablePassRate;
  if (delta <= 0) {
    throw new Error('[incident-eval] detectable rate must be below the baseline rate');
  }
  const zSum = Z_ALPHA + Z_BETA;
  return Math.ceil((zSum * zSum * baselinePassRate * (1 - baselinePassRate)) / (delta * delta));
}

export function powerReport(): PowerReport {
  const pairs: [number, number][] = [
    [0.995, 0.98],
    [0.995, 0.985],
    [0.995, 0.99],
  ];
  return {
    census: { deterministic: true, statement: CENSUS_STATEMENT },
    stochastic_reference: {
      method: STOCHASTIC_METHOD,
      z_alpha: Z_ALPHA,
      z_beta: Z_BETA,
      rows: pairs.map((pair) => ({
        baseline_pass_rate: pair[0],
        detectable_pass_rate: pair[1],
        required_n: requiredSampleSize(pair[0], pair[1]),
      })),
    },
    observed_census: {
      per_run_attempts_min: 61,
      per_run_attempts_max: 104,
      statement: OBSERVED_CENSUS_STATEMENT,
    },
  };
}

export function renderJsonBattery(result: BatteryResult): string {
  return JSON.stringify(result, null, 2) + '\n';
}

export function renderMarkdownBattery(result: BatteryResult): string {
  const lines: string[] = [];
  lines.push('Incident-to-eval baseline (non-blocking)');
  lines.push('battery: ' + BATTERY_ID + '/' + BATTERY_VERSION);
  lines.push('schema: ' + CASE_SCHEMA);
  lines.push('cases: ' + String(result.battery.case_count));
  lines.push(
    'checks: ' + result.checks_total + ' (' + result.checks_passed + ' as-recorded, ' +
      result.drift.length + ' drift)',
  );
  lines.push('content_hash: ' + result.battery.content_hash);
  lines.push('enforcing: false (thresholds are advisory until the baseline review)');
  lines.push('');
  lines.push('## Per-case census');
  lines.push('');
  lines.push(
    '| Case | Incident | Trace | Verdict | Checks | Trajectory | Quality | Security | Cost/latency |',
  );
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const caseResult of result.cases) {
    const pillars = caseResult.pillars;
    lines.push(
      '| ' + caseResult.case_id + ' | ' + caseResult.incident_id + ' | ' + caseResult.trace_id +
        ' | ' + caseResult.verdict + ' | ' + caseResult.checks_passed + '/' + caseResult.checks_total +
        ' | ' + pillars.trajectory.passed + '/' + pillars.trajectory.total +
        ' | ' + pillars.quality.passed + '/' + pillars.quality.total +
        ' | ' + pillars.security.passed + '/' + pillars.security.total +
        ' | ' + pillars.cost_latency.passed + '/' + pillars.cost_latency.total + ' |',
    );
  }
  lines.push('');
  lines.push('## Pillar totals');
  lines.push('');
  lines.push('| Pillar | Passed | Total |');
  lines.push('| --- | --- | --- |');
  for (const pillar of FOUR_PILLARS) {
    const totals = result.pillars[pillar];
    lines.push('| ' + pillar + ' | ' + totals.passed + ' | ' + totals.total + ' |');
  }
  lines.push('');
  lines.push('## No-suppression ledger');
  lines.push('');
  lines.push(
    'drift findings: ' + result.drift.length +
      ' (every failed check is listed with expected vs actual - findings are never filtered)',
  );
  if (result.drift.length > 0) {
    lines.push('');
    lines.push('| Case | Check | Pillar | Kind | Expected | Actual |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const finding of result.drift) {
      lines.push(
        '| ' + finding.case_id + ' | ' + finding.check_id + ' | ' + finding.pillar + ' | ' +
          finding.kind + ' | ' + JSON.stringify(finding.expected) + ' | ' +
          JSON.stringify(finding.actual) + ' |',
      );
    }
  }
  lines.push('');
  lines.push('## Statistical power report');
  lines.push('');
  lines.push('census: ' + result.power.census.statement);
  lines.push('stochastic reference: ' + result.power.stochastic_reference.method);
  lines.push('');
  lines.push('| Baseline pass rate | Detectable pass rate | Required n per battery run |');
  lines.push('| --- | --- | --- |');
  for (const row of result.power.stochastic_reference.rows) {
    lines.push('| ' + row.baseline_pass_rate + ' | ' + row.detectable_pass_rate + ' | ' + row.required_n + ' |');
  }
  lines.push('');
  lines.push('observed census: ' + result.power.observed_census.statement);
  lines.push('');
  lines.push('## Advisory thresholds (recorded, non-enforcing)');
  lines.push('');
  lines.push('| Case | Thresholds |');
  lines.push('| --- | --- |');
  for (const caseResult of result.cases) {
    const entries = Object.entries(caseResult.advisory_thresholds);
    const rendered =
      entries.length === 0
        ? '-'
        : entries.map((entry) => entry[0] + ': ' + JSON.stringify(entry[1])).join(', ');
    lines.push('| ' + caseResult.case_id + ' | ' + rendered + ' |');
  }
  lines.push('');
  lines.push('## Enforcement path');
  lines.push('');
  lines.push(
    'Thresholds stay non-enforcing until the baseline review ratifies them ' +
      '(EVOLVE US row 7). After review, a separate review-gated PR can wire ' +
      'drift findings to fail the run; until then this battery is evidence, not a gate.',
  );
  lines.push('');
  return lines.join('\n');
}

function requireValue(args: string[], index: number, flag: string): string {
  const value = args[index];
  if (value === undefined) {
    throw new Error('[incident-eval] ' + flag + ' requires a value');
  }
  return value;
}

function main(): number {
  const args = process.argv.slice(2);
  let casesDir = DEFAULT_CASES_DIR;
  let format = 'markdown';
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--cases') {
      casesDir = requireValue(args, (index += 1), arg);
    } else if (arg === '--format') {
      const value = requireValue(args, (index += 1), arg);
      if (value !== 'markdown' && value !== 'json') {
        throw new Error('[incident-eval] --format must be markdown or json: ' + value);
      }
      format = value;
    } else {
      throw new Error('[incident-eval] unknown argument: ' + arg);
    }
  }
  if (!isAbsolute(casesDir)) {
    casesDir = resolve(casesDir);
  }
  const battery = loadBattery(casesDir);
  const result = runBattery(battery);
  const rendered = format === 'json' ? renderJsonBattery(result) : renderMarkdownBattery(result);
  process.stdout.write(rendered);
  return 0;
}

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  try {
    process.exitCode = main();
  } catch (error) {
    process.stderr.write(
      '[incident-eval] ' + (error instanceof Error ? error.message : String(error)) + '\n',
    );
    process.exitCode = 1;
  }
}
