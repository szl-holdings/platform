# Audit — Zero-Gap Track 1

> **Authority boundary (2026-10-07):** “Zero-Gap” is the historical track name,
> not a claim that the present estate has no gaps. Current publication decisions
> are governed by
> [`SZL_ESTATE_PREPUBLISH_AUDIT_2026-10-05.md`](./SZL_ESTATE_PREPUBLISH_AUDIT_2026-10-05.md).
> The quick-reference registry below is usable as current-tree evidence only
> when `node scripts/audit/validate-source-of-truth.js` passes; while it reports
> drift, the mismatched metrics are **HOLD**, not estimates.

**Completed:** 2026-04-21  
**Track:** Zero-Gap Track 1 — Audit, Truth Map & Root Cleanup

> **Why this lives at the repo root (not under `docs/audit/`)**
>
> This directory is a frozen, machine-consumable artifact of the Zero-Gap audit pass — not narrative documentation. It is referenced by name from automation in `scripts/audit/`, `scripts/public-mirror/`, and CI scorecards (e.g. `ops/market/market-readiness-scorecard.md`, `audit/inventory/*.json`, `audit/source-of-truth.json`, `audit/verify.sh`). Moving it would break those references and invalidate the historical "as of 2026-04-21" snapshot.
>
> `docs/audit/` is the home for the **Series A GitHub Rehaul** narrative audit (April 2026). The two are intentionally separate: `audit/` = data + scripts produced by the audit, `docs/audit/` = curated reports for investors and contributors.

This directory contains all artifacts produced by the Zero-Gap Track 1 audit. Downstream tracks (Design System v2, Backend Hardening, Database, Infra/CI) should consume these documents as their baseline.

The current governance counter is documented separately in
[`docs/OVERCLAIM_LEDGER.md`](../docs/OVERCLAIM_LEDGER.md). Its machine-readable
ledger and evidence manifest are explicitly labeled **MEASURED / SNAPSHOT /
non-exhaustive**. The single observed correction interval is not labeled as a
mean.

---

## Documents Produced by This Track

| Document | Purpose | Key Output |
|---------|---------|-----------|
| [`workspace-inventory.md`](./workspace-inventory.md) | Complete workspace walk — all artifacts, packages, libs, apps, services, workers, routes, schemas, CI, env vars | Ground-truth list of everything that exists |
| [`runtime-matrix.md`](./runtime-matrix.md) | Per-artifact and per-service operational status (Boots / Partial / Unverified / Mock-only / Archived) | Tells you what actually runs |
| [`auth-surface.md`](./auth-surface.md) | Auth providers, per-artifact posture, RBAC model, sign-in paths, known auth gaps | Auth surface as-is |
| [`database-surface.md`](./database-surface.md) | Schema files, table count, migration inventory, external data sources, seeding | DB surface as-is |
| [`deployment-surface.md`](./deployment-surface.md) | Environments, CI/CD pipelines, IaC, deployment readiness per artifact | Deployment state |
| [`public-claims-reconciliation.md`](./public-claims-reconciliation.md) | Diff of every numeric claim across all public docs vs. verified reality | What was wrong, what was corrected |
| [`source-of-truth.json`](./source-of-truth.json) | Machine-readable canonical counts with the exact command used to compute each | Single source of truth — use this for downstream automation |
| [`FRONTIER_TRUTH_DRIFT_PROOF.md`](./FRONTIER_TRUTH_DRIFT_PROOF.md) | Frontier truth-drift proof packet | Incremental claim scanning layered onto the canonical truth gate |
| [`root-cleanup-report.md`](./root-cleanup-report.md) | What was deleted, archived, or relocated from the root directory, and why | Root hygiene record |
| [`FRONTIER_F1_PROOF.md`](./FRONTIER_F1_PROOF.md) | Frontier F1 regulatory evidence proof packet | EU AI Act mapping, receipt v2, Article 12 export, and ISO gap verification |
| [`FRONTIER_F2_1_PROOF.md`](./FRONTIER_F2_1_PROOF.md) | Frontier F2.1 interoperability proof packet | OpenTelemetry GenAI and MCP boundary verification with explicit claim limits |
| [`frontier/DSLSA_STANDALONE_PUBLICATION_PROOF_CORRECTION_2026-07-29.md`](./frontier/DSLSA_STANDALONE_PUBLICATION_PROOF_CORRECTION_2026-07-29.md) | Append-only D-SLSA publication proof correction | Reproducible commands, numeric exit codes, attribution, patch scope, and unchanged DOI/D3/D4 boundaries |
| [`FRONTIER_CONFORMANCE_PROOF.md`](./FRONTIER_CONFORMANCE_PROOF.md) | Frontier vertical conformance proof packet | Seven-gate reference fixture and honest 0/3 live-target result |
| [`exact-head-screenshot-evidence-hardening-2026-08-20.md`](./exact-head-screenshot-evidence-hardening-2026-08-20.md) | Exact-head screenshot evidence hardening proof packet | PR/branch/checkout binding, fail-closed capture, isolated artifacts, and regression evidence |
| [`A11OY_WORKCELL_PROOF_COVERAGE_HARDENING_PROOF_2026-10-05.md`](./A11OY_WORKCELL_PROOF_COVERAGE_HARDENING_PROOF_2026-10-05.md) | Hardened Workcell proof-coverage successor packet | 17-obligation fail-closed evaluator and exact-source five-width browser evidence |
| [`A11OY_KERNEL_MUTATION_HARDENING_PROOF_2026-10-05.md`](./A11OY_KERNEL_MUTATION_HARDENING_PROOF_2026-10-05.md) | Kernel mutation authentication hardening proof packet | Fail-closed Bearer gates, bounded wake receipts, atomic idempotency, and explicit hosted-state limits |
| [`SZL_ESTATE_PREPUBLISH_AUDIT_2026-10-05.md`](./SZL_ESTATE_PREPUBLISH_AUDIT_2026-10-05.md) | GitHub, Hugging Face, domain, and stack prepublication audit | Separates bounded current observations, retained/local evidence, unknowns, and promotion gates |
| [`A11OY_FRONTIER_RELEASE_HARDENING_PROOF_2026-10-06.md`](./A11OY_FRONTIER_RELEASE_HARDENING_PROOF_2026-10-06.md) | Frontier candidate proof packet | Records current validation evidence and explicit exact-head, generated-truth, Python delivery, hosted-check, cloud-publication, and deployment holds |
| [`MIGRATION_AUTHORITY_HARDENING_PROOF_2026-10-11.md`](./MIGRATION_AUTHORITY_HARDENING_PROOF_2026-10-11.md) | Migration authority hardening proof packet | Read-only preflight, fail-closed checksum drift, qualified tracker status, tests, and preserved production HOLD |
| [`OVIS_EVALUATION_HARDENING_INTEGRATION_PROOF_20261011.md`](./OVIS_EVALUATION_HARDENING_INTEGRATION_PROOF_20261011.md) | Integrated Ovis evaluation hardening proof | Locked evaluation contract, isolated deployment adapters, exact merged-tree checks, and preserved qualification HOLD |
| [`OVIS_EVALUATION_SECURITY_REFRESH_20261011.md`](./OVIS_EVALUATION_SECURITY_REFRESH_20261011.md) | Ovis dependency security refresh proof | CI-triggered Transformers advisory response, refreshed lock identity, compatibility checks, and residual audit boundary |

---

## Canonical Current-Tree Numbers (Quick Reference)

> Updated 2026-10-07 against the staged frontier candidate.
> Source:
> `audit/source-of-truth.json` v2.1.9. Historical runtime/database snapshots
> remain in the JSON but are not current public claims.

The package directory counts below were refreshed from the tracked branch tree
on 2026-10-07 when `packages/braces-safe` was added; other counts retain their
separately recorded measurement dates.

| Metric | Verified Count | Source |
|--------|---------------|--------|
| Registered artifacts | 6 | Tracked artifact manifests |
| Artifact directories | 8 | Tracked top-level `artifacts/` children; includes the unregistered, asset-only `szl-holdings` directory |
| Registered product verticals | 5 | Registered domain artifacts; A11oy is separate |
| Domain packages (`packages/`) | 164 | Tracked top-level package directories, including `vertical-runtime` |
| Shared library packages (`lib/`) | 53 | Tracked top-level library directories |
| Total packages (`packages/` + `lib/`) | 217 | 164 + 53 |
| Apps (`apps/`) | 12 | Tracked top-level `apps/` children, including `vertical-cells` |
| Services (`services/`) | 11 | Tracked top-level `services/` children |
| Workers (`workers/`) | 6 | `ls workers/ \| wc -l` |
| DB schema files | 197 | Tracked `lib/db/src/schema/**/*.ts` files |
| DB `pgTable` call sites | 1,067 | Static source call sites; not provisioned-table count |
| DB migrations (SQL files) | 149 | Tracked `lib/db/drizzle/*.sql` files |
| API route source files | 44 | Non-test files with detected Express route declarations across current runtime roots |
| API handler declarations | 334 | Static non-test method declarations on `app`, `router`, and named Express Router receivers |
| CI workflows | 54 | Permanent workflows including exact-head screenshot evidence, hosted observability proof, public npm release paths, the frontier receipt-chain gate, and locked Ovis CPU contracts; excludes the retired DCO compatibility workflow |
| CI workflows | 58 | Permanent workflows including exact-head screenshot evidence, hosted observability proof, public npm release paths, the frontier receipt-chain gate, locked Ovis CPU contracts, and the promotion-gate receipt workflow; excludes the retired DCO compatibility workflow |
| Environment variables (in `.env.example`) | 247 | Lines matching `^[A-Z_]+=` |

---

## Corrections Applied

| Document | Fix |
|---------|-----|
| `SOURCE_OF_TRUTH.md` | Replaced stale April/May metrics with reproducible current-tree, locked-kernel, observed-external, and historical status classes |
| `audit/source-of-truth.json` | Registry v2.0.0: 6 registered artifacts, 5 registered product verticals, current package/DB/API/CI/env counts, labelled Doctrine 749/14/163 definitions |
| `docs/GLOSSARY.md` | Separated holographic state, product vertical, runtime organ, and policy gate module |
| `.github/workflows/source-of-truth.yml` | Added a required drift-detection execution path for canonical files and counted tree roots |
| `docs/platform-facts.md` | Active artifacts 2→14; packages 77→82; total packages 118→123; schema files 163→165; API route groups 14→12 |
| `replit.md` | "15 active applications" → "14 registered artifacts" with complete non-duplicate list |
| `README.md` | Repository map: added `apps/`, `services/`, `workers/` entries |
| `docs/investor/investor-overview.md` | Artifacts 15→14; domain packs list corrected; DB tables/schema/packages figures updated |
| `.gitignore` | Added patterns for archived build scripts and social/media dirs |
| `.replitignore` | Added `archive/` subdirs to exclude from deploy image |

## Validation

Run `node scripts/audit/validate-source-of-truth.js` from the workspace root.
The validator is dependency-free and cross-platform. It recomputes current-tree
metrics from Git's tracked-file index, checks the two Markdown representations,
verifies the locked Doctrine contract, and enforces the canonical vocabulary.
Exit 0 means all checks pass; exit 1 means drift was detected.

---

## Pre-existing Audit Artifacts (Not This Track)

The `audit/` directory also contains older reports from prior audit passes:

| Directory / File | Origin |
|-----------------|--------|
| `audit/ai/` | Prior AI audit |
| `audit/artifacts/` | Prior artifact audit |
| `audit/auth/` | Prior auth audit |
| `audit/code/` | Dead-code, redundancy, dependency cleanup reports |
| `audit/db/` | Prior DB audit |
| `audit/design/` | Prior design audit |
| `audit/docs/` | Prior docs audit |
| `audit/github/` | Prior GitHub audit |
| `audit/inventory/` | Series-A reset inventory (7 JSON files + stack.md) |
| `audit/investor/` | Phase D public-readiness scorecard |
| `audit/media/` | Prior media audit |
| `audit/operations/` | Prior operations audit |
| `audit/security/` | Prior security audit |
| `audit/tasks/` | Prior task audit |
| `audit/tests/` | Build results, debug fixes, static verification |
| `audit/phase-a-report.md` | Phase A audit report |
| `audit/phase-b-report.md` | Phase B audit report |
| `audit/phase-d-report.md` | Phase D audit report |

---

## For Downstream Tracks

- **Track 2 (Design System):** Use `runtime-matrix.md` to know which artifacts are active and need the design system applied.
- **Track 3 (Backend/Auth):** Use `auth-surface.md` and `database-surface.md`. Pay attention to the migration branching issue flagged in `database-surface.md`.
- **Track 4 (DB/Migrations):** Use `database-surface.md` as the baseline. Run `pnpm metrics:generate` after any schema changes to keep `docs/platform-facts.md` current.
- **Track 5 (Infra/CI):** Use `deployment-surface.md`. Note the stale `prism-counsel-ci.yml` workflow flagged there.
