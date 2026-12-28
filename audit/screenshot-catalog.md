# Screenshot Catalog — SZL Holdings Platform
**Updated — 2026-10-11 (Workcell A11OY-STATIC-CANDIDATE-20261011)**
**Updated — 2026-10-03 (Workcell A11OY-ATELIER-PROOFWEAVE-20261003)**
**Track 6 — 2026-04-21**
**Updated — 2026-10-05 (A11oy Workcell proof-coverage hardening)**
**Updated — 2026-07-31 (Workcell VERTICAL-RUNTIME-CONTRACTS-2026-07-31)**
**Updated — 2026-04-22 (Task #3103, README screenshot block refresh)**
**Status:** Historical Track 6 disposition plus append-only later evidence.

The original April table is not a current exhaustive inventory. Later proof
sections were appended as the evidence set grew; their exact-source receipts
and per-image entries are authoritative for those runs. As of 2026-10-05,
`docs/assets/screenshots/current/` contains 392 files (390 tracked at the
captured base plus the two new hardened PNGs in this documentation successor).

---

## Summary

### 2026-10-11 A11oy static candidate boundary

- filenames:
  - `a11oy-candidate-home-2026-10-11.png`
  - `a11oy-candidate-security-agents-2026-10-11.png`
- routes:
  - `http://127.0.0.1:4111/preview/platform-a11oy/`
  - `http://127.0.0.1:4111/preview/platform-a11oy/security-agents`
- surfaces: A11oy candidate home and deterministic security-agent fixture
- capture_date: `2026-10-11T07:24:35.482Z` and `2026-10-11T07:24:42.226Z`
- captured_by: Codex / PixelProof
- capture_environment: `local-exact-head`, Linux, Node `v24.19.0`, Playwright `1.60.0` / Chromium `151.0.7922.173`
- source_revision: `1d4654f0feb3d23850ef20cbba31faf8bea5db1b`
- workflow_run_or_command: `BASE_PATH=/preview/platform-a11oy/ corepack pnpm --filter @workspace/a11oy build; BASE_PATH=/preview/platform-a11oy/ corepack pnpm --dir artifacts/a11oy exec vite preview --config vite.config.ts --host 127.0.0.1 --port 4111 --strictPort; node scripts/qa/capture-a11oy-candidate-evidence.mjs <route> /tmp/<evidence-file>; copy the digest-verified PNG and normalized sidecar path into docs/assets/screenshots/current/`
- viewport: `1440 x 900`, full-page artifacts `1440 x 1088` and `1440 x 1109`
- artifact_sha256:
  - candidate home: `ee78b026bc2791e1e080a89e7099e2a5a1810315447d8f2ce953c450c558e27c`
  - security-agent fixture: `33142a17c2be1b91c150fd026e573018077e240f49f8bcb47ed734dbe9c2e800`
- workcell_id: `A11OY-STATIC-CANDIDATE-20261011`
- proof_level: `4`
- status: candidate home `current`; security-agent fixture `superseded` by the source-bound 2026-10-13 security-boundary entries below
- notes: Both captures are **MEASURED** local candidate evidence. Their metadata records only the requested document and declared same-origin fingerprinted assets, with zero foreign or undeclared same-origin requests. The visible content identifies itself as a candidate demo and deterministic fixture. Visual review confirmed the revised sidebar label is legible and neither full-page capture clips content. These captures do not establish deployment, production readiness, customer use, certification, model execution, external attestation, or durable signed proof.
- sidecars:
  - [`a11oy-candidate-home-2026-10-11.metadata.json`](../docs/assets/screenshots/current/a11oy-candidate-home-2026-10-11.metadata.json)
  - [`a11oy-candidate-security-agents-2026-10-11.metadata.json`](../docs/assets/screenshots/current/a11oy-candidate-security-agents-2026-10-11.metadata.json)
- proof_packet: [`A11OY_STATIC_CANDIDATE_PROOF_20261011.md`](A11OY_STATIC_CANDIDATE_PROOF_20261011.md)

### 2026-10-03 A11oy Atelier / Proofweave compile-only surface

- filenames:
  - `a11oy-atelier-proofweave-2026-10-03-1440x1164.png`
  - `a11oy-atelier-proofweave-2026-10-03-390x900.png`
- route: `http://127.0.0.1:4110/a11oy/atelier`
- surface: A11oy Atelier Proofweave compile-only workbench
- captured_at: `2026-10-03T11:28:05.872Z` and `2026-10-03T11:28:07.979Z`
- captured_by: Codex / PixelProof
- capture_environment: `local-exact-head`, Windows NT 10.0.26200.0, Node `v24.19.0`, Playwright `1.60.0` / Chromium `148.0.7778.96`
- source_revision: `5341c52477317680991adf958b635d33f3a876b8`
- workflow_run_or_command: `corepack pnpm --dir artifacts/a11oy build; corepack pnpm --dir artifacts/a11oy exec vite preview --host 127.0.0.1 --port 4110 --strictPort; SOURCE_REVISION=5341c52477317680991adf958b635d33f3a876b8 SCREENSHOT_PLAN=.verification/a11oy-atelier-proofweave-capture-plan.json SCREENSHOT_BASE_URL=http://127.0.0.1:4110 SCREENSHOT_OUTPUT_DIR=.verification/a11oy-atelier-proofweave-screenshot-proof-5341c52 CAPTURE_ENVIRONMENT=local-exact-head CAPTURED_BY="Codex / PixelProof" node scripts/qa/capture-screenshot-proof.mjs`
- viewports: `1440 x 1164` -> full-page artifact `1440 x 1706`; `390 x 900` -> full-page artifact `390 x 2650`
- artifact_sha256:
  - desktop: `b222810bcaad94df4f994143d59d8017047f38ffc5498b5cc7a3ea02f7873e75`
  - mobile: `c6431c9c9864643e8dd478f8305245011e889eb60daf0f6c94bf8e6e73839237`
- workcell_id: `A11OY-ATELIER-PROOFWEAVE-20261003`
- proof_level: `4`
- status: `current`
- notes: The local UI and its layout checks are **MEASURED** at the recorded source revision. The images show the five compile stages, the fail-closed production-browser boundary, and the separate Atelier continuity and provider controls. Proofweave plan output is **SIMULATED**, `COMPILED_NOT_EXECUTED`, and `IN_PROCESS_NOT_STORED`. Production browser actions remain **BLOCKED**. Provider/compiler runtime, durable ledger persistence, deployment, protected CI, publication, and independent witness remain **UNKNOWN**. These images do not establish provider inference, plan execution, or human approval.
- sidecar: [`a11oy-atelier-proofweave-2026-10-03.screenshot.json`](a11oy-atelier-proofweave-2026-10-03.screenshot.json)
- proof_packet: [`A11OY_ATELIER_PROOFWEAVE_PROOF_20261003.md`](A11OY_ATELIER_PROOFWEAVE_PROOF_20261003.md)

### 2026-09-29 A11oy Atelier / Grok 4.7

- filename: `a11oy-atelier-2026-09-29.jpg`
- route: `http://127.0.0.1:19090/a11oy/atelier`
- surface: A11oy Atelier operator workbench
- capture_date: `2026-09-29T21:15:57Z`
- captured_by: Codex / PixelProof
- capture_environment: `local-exact-head`, Windows, Node `v24.19.0`, installed Microsoft Edge
- source_revision: `c09107164fcddaededcdff76bd744702f0b93da0`
- workflow_run_or_command: `node node_modules/@playwright/test/cli.js screenshot --browser chromium --channel msedge --viewport-size '1440,1100' --color-scheme dark --wait-for-selector '[aria-label="Provider health"]' --wait-for-timeout 2000 --full-page 'http://127.0.0.1:19090/a11oy/atelier' 'docs/assets/screenshots/current/a11oy-atelier-2026-09-29.jpg'`
- viewport: `1440 x 1100`; full-page artifact `1440 x 1195`
- artifact_sha256: `9b532dbdb9fe1890a8a245b5b4631984f6bf86d401dffefe365d8d3cd6e6d1e7`
- workcell_id: `ATELIER-GROK47-2026-09-29`
- proof_level: `4`
- status: `current`
- notes: Live configured-provider and encrypted-local-continuity state. The image shows the 4.7 labels, pending-retry privacy copy, composer, reasoning control, and capability denials. It does not show a successful provider answer. The bounded live 4.7 probe returned HTTP 402. Source-bound launch metadata and the screenshot sidecar accompany the proof packet. An unrelated `pnpm-workspace.yaml` line-ending-only working-tree change was preserved and excluded from this patch; application source matched the recorded revision.
- sidecar: [`a11oy-atelier-2026-09-29.screenshot.json`](a11oy-atelier-2026-09-29.screenshot.json)
- proof_packet: [`A11OY_ATELIER_GROK47_PROOF_2026-09-29.md`](A11OY_ATELIER_GROK47_PROOF_2026-09-29.md)

| Location | File Count | Disposition |
|----------|-----------|-------------|
| `docs/assets/screenshots/current/` | 7 in the April README subset; 392 total as of 2026-10-05 | **HISTORICAL SUBSET + LATER APPENDS** — the seven-file count describes only Task #3103. Later exact-source evidence sections account for subsequent additions; this row is not a complete current-file ledger. See Section 0 below. |
| `screenshots/approved/` | 3 committed (13 catalogued) | **KEPT** — 3 post-DB authenticated-surface captures from 2026-04-22 (Task #2890) are the only files currently committed to this directory. The 10 entries dated 2026-04-21 in Section 1 below were captured live from dev servers but were never committed to the repository; they are documented for reference only. See "Repository state" note in Section 1. |
| `screenshots/archive/` | 280 | **ARCHIVED** — legacy/pre-redesign/iteration/superseded |
| `demo-assets/screenshots/` | 9 | **KEPT in place** — actively linked from LinkedIn carousel |
| `docs/screenshots/` | 19 | **KEPT in place** — actively linked from docs/ |
| `artifacts/*/public/` | N/A | **KEPT in place** — static OpenGraph and product assets embedded in artifacts |

---

## 2026-07-31 runtime-contract release-proof disposition

| Workcell | Surface | Evidence | Screenshot disposition | Reason | Proof packet |
|----------|---------|----------|------------------------|--------|--------------|
| `VERTICAL-RUNTIME-CONTRACTS-2026-07-31` | Killinchu `/healthz`, `/version`, `/evidence`, and `/api/build-info` | Exact-SHA JSON readback, governed deployment run, and GitHub OIDC attestation | **N/A — no screenshot counts as proof** | The released change is a machine-readable runtime contract; no UI surface changed. A screenshot would weaken rather than improve exact JSON/SHA evidence. | [`VERTICAL_RUNTIME_CONTRACT_PROOF_2026-07-31.md`](frontier/VERTICAL_RUNTIME_CONTRACT_PROOF_2026-07-31.md) |

This is a full catalog disposition, not a screenshot waiver for a modified UI.
Any later UI surface associated with this release requires a fresh live capture
under the normal screenshot doctrine.

---

## Section 0: `docs/assets/screenshots/current/` — README Screenshot Block (Task #3103)

Refreshed 2026-04-22 to align filenames and visuals with the new in-app codenames referenced in `README.md` (KORA, SEXTANT, DOMAINE, TENAX, FORGE Command Portal). Files were renamed from product slugs to codenames; new captures were taken from the running dev servers so the surface chrome matches the README captions.

| Filename | Caption (README) | Source artifact | Codename in chrome | Capture date | Notes |
|----------|------------------|-----------------|--------------------|--------------|-------|
| `szl-holdings-dashboard.jpg` | SZL Holdings Dashboard | `artifacts/szl-holdings` `/` | SZL · FORGE · KORA · PARAGON · SEXTANT · DOMAINE · IMPERIUM (ecosystem ribbon) | 2026-04-22 | Refreshed. |
| `kora-praxis-command.jpg` | KORA — PRAXIS Command | `artifacts/lyte-command-center` `/` | `KORA-PROOF · LIVE` chip; `KORA DECISION INTELLIGENCE` rail; `KORA` row labels | 2026-04-22 | Renamed from `lyte-prism-command.jpg`. New capture shows KORA-branded chrome and live KPI tiles. |
| `sextant-fleet-command.jpg` | SEXTANT — Fleet Command | `artifacts/vessels` `/` | Vessels marketing landing with live fleet ribbon (SEXTANT-class capture; codename rollout to chrome in progress) | 2026-04-22 | Renamed from `vessels-fleet-command.jpg`. |
| `domaine-deal-pipeline.jpg` | DOMAINE — Deal Pipeline | `artifacts/terra` `/` | `DOMAINE PROPERTY INTELLIGENCE` lockup in nav | 2026-04-22 | Renamed from `terra-deal-pipeline.jpg`. |
| `carlota-jo-client-portal.jpg` | Carlota Jo — Client Portal | `artifacts/carlota-jo` `/` | `Carlota Jo · PREMIUM SERVICE BRAND` (codename: Carlota Jo, no rebrand) | 2026-04-22 | Refreshed. |
| `forge-command-portal-executive.jpg` | FORGE Command Portal — Executive View | `artifacts/command` `/` | FORGE Command Portal (executive view) | 2026-04-21 | Renamed from `command-portal-executive.jpg`. Re-capture deferred — `artifacts/command: web` workflow currently fails to bind its port; previous live capture retained until workflow is fixed. |
| `tenax-soc-command.jpg` | TENAX — SOC Command | `artifacts/sentra` `/` | `TENAX Cyber Resilience` chip; `TENAX Cyber Resilience Command · Powered by FORGE` lockup | 2026-04-22 | Renamed from `sentra-soc-command.jpg`. |

**Slug-to-codename mapping (canonical):**

| Artifact slug | In-app codename |
|---------------|-----------------|
| `lyte-command-center` | KORA (PRAXIS Command) |
| `vessels` | SEXTANT |
| `terra` | DOMAINE |
| `sentra` | TENAX |
| `command` | FORGE Command Portal |
| `szl-holdings` | SZL Holdings (parent) |
| `carlota-jo` | Carlota Jo (no rebrand) |

**Disposition actions executed 2026-04-21:**
- Created `screenshots/archive/` with mirror of original directory structure.
- Moved 280 legacy files (all of `screenshots/` root, all named subdirs, all of `launch-shots/`) into `screenshots/archive/`.
- Only `screenshots/approved/` (10 files) and `screenshots/README.md` remain active at root.

---

## Disposition Criteria

| Criterion | Action |
|-----------|--------|
| Post-redesign, live surface, captured 2026-04-21 | KEEP in `approved/` |
| Actively linked from docs/, demo-assets/ | KEEP in place |
| Pre-redesign (Design System v1 or earlier) | ARCHIVE |
| Archived/renamed product (Firestorm, Alloy, Prism Counsel, CORTEX, Stephen Lutar site) | ARCHIVE |
| Design iteration / variant shot | ARCHIVE |
| Duplicate or near-duplicate (multiple `-fresh`, `-clean` variants) | ARCHIVE |
| Unrelated personal site | ARCHIVE |
| Test artifact | ARCHIVE |

---

## Section 1: `screenshots/approved/` — 13 Verified Captures (KEPT)

All 10 original captures taken live from running dev servers, 2026-04-21. 3 new authenticated-surface captures added 2026-04-22 after Task #2890 provisioned `DATABASE_URL` and seeded the demo data set (6 organizations, 7 users, 205 lyte_signals, 5 vessels, 13 ports, 8 terra_properties). Post-redesign Design System v2.

**Repository state (2026-04-22):** Only the 3 captures dated `2026-04-22` are committed to `screenshots/approved/`. The 10 captures dated `2026-04-21` listed below were captured live from the running dev servers and verified at the time but were not committed to the repository (the directory was empty before Task #2890). They are documented here for traceability and can be re-captured deterministically by restarting the relevant workflows and running the surface-capture flow described in `audit/task-2890-evidence.md`.

| Filename | Surface | URL | Environment | Data State | Notes |
|----------|---------|-----|-------------|------------|-------|
| `szl-holdings-home-2026-04-21.jpg` | SZL Holdings — Home | `/` | dev | Public | Hero, nav, product grid. Design System v2. |
| `szl-holdings-ecosystem-2026-04-21.jpg` | SZL Holdings — Ecosystem | `/ecosystem` | dev | Public | Full product ecosystem page. |
| `szl-holdings-trust-2026-04-21.jpg` | SZL Holdings — Trust | `/trust` | dev | Public | Trust center, compliance, Proof Chain overview. |
| `sentra-home-2026-04-21.jpg` | Sentra — Cyber Resilience | `/` | dev | Public | Public landing renders (unauthenticated). Dashboard requires auth + DATABASE_URL. Screenshot shows public landing / sign-in surface. |
| `vessels-home-2026-04-21.jpg` | Vessels — Maritime Intelligence | `/` | dev | Public | Public landing renders (unauthenticated). Dashboard requires auth + DATABASE_URL. Screenshot shows public landing / sign-in surface. |
| `counsel-home-2026-04-21.jpg` | Counsel — Legal Matter Command | `/` | dev | Public | Public landing renders (unauthenticated). Dashboard requires auth + DATABASE_URL. Screenshot shows public landing / sign-in surface. |
| `terra-home-2026-04-21.jpg` | Terra — Real Estate Intelligence | `/` | dev | Public | Public landing renders (unauthenticated). Dashboard requires auth + DATABASE_URL. Screenshot shows public landing / sign-in surface. |
| `carlota-jo-home-2026-04-21.jpg` | Carlota Jo Consulting | `/` | dev | Public | Full public marketing homepage. No auth required. Fully visible without DATABASE_URL. |
| `pulse-home-2026-04-21.jpg` | Pulse — AI Executive Briefing | `/` | dev | Public | Public landing renders (unauthenticated). Dashboard requires auth + DATABASE_URL. Screenshot shows public landing / sign-in surface. |
| `aegis-home-2026-04-21.jpg` | Aegis — Investor Pitch Deck | `/` | dev | Public | Full pitch deck slide view. |
| `lyte-command-center-2026-04-22.jpg` | Lyte — Decision Intelligence (authenticated) | `/lyte/` | dev | **Seeded** — 205 lyte_signals, KORA decision intelligence summary, Vantex Acquisition risk cluster | First authenticated-surface capture after Task #2890 DB provisioning. Shows live KPIs, signal feed, decision backlog populated from seed. |
| `vessels-2026-04-22.jpg` | Vessels — Maritime Intelligence (authenticated landing + live fleet) | `/vessels/` | dev | **Seeded** — 5 vessels, 13 ports, vessel events; "LIVE FLEET — 214 VESSELS TRACKED" widget rendering | First post-DB capture. Hero plus live fleet table with MV Horizon Singapore→Rotterdam. |
| `terra-2026-04-22.jpg` | Terra — Real Estate Intelligence | `/terra/` | dev | **Seeded** — 8 demo terra_properties (CA/NY/IL/FL/MA/CO trophy assets) | First post-DB capture. Domaine landing with property intelligence positioning. Property dashboard reachable behind auth. |

---

## Section 2: `screenshots/archive/` — 280 Archived Files

All files in `screenshots/archive/` are retained for historical reference. None are referenced in any active public document after Track 6.

### 2a: `archive/launch-shots/` — 7 files
Prior curated launch set. Superseded by `screenshots/approved/`.

| Filename | Surface | Disposition | Reason |
|----------|---------|-------------|--------|
| `01-szl-home.jpg` | SZL Holdings Home | ARCHIVED | Pre-v2 design generation |
| `02-pulse.jpg` | Pulse | ARCHIVED | Pre-v2 design generation |
| `03-aegis.jpg` | Aegis (prior positioning) | ARCHIVED | Aegis was defense SOC at time of capture; now investor pitch deck |
| `04-vessels.jpg` | Vessels | ARCHIVED | Pre-v2 design generation |
| `05-terra.jpg` | Terra | ARCHIVED | Pre-v2 design generation |
| `06-carlota-jo.jpg` | Carlota Jo | ARCHIVED | Pre-v2 design generation |
| `07-command.jpg` | Command | ARCHIVED | Pre-v2; Command currently failed (startup timeout) |

### 2b: `archive/root/` — 156 files
Unorganized dump from prior development iterations. Mixed products, design variants, and duplicates.

#### Aegis/Firestorm — archived defense product
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `aegis-command-clean.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `aegis-command-home-fresh.jpg` | ARCHIVED | Archived Firestorm/SOC product — design variant |
| `aegis-command-home.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `aegis-command.jpg` | ARCHIVED | Archived Firestorm/SOC product — was removed from README in Track 6 |
| `aegis-defense.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `aegis-demo-dashboard.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `aegis-enterprise-demo.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `aegis-executive-board.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `aegis-firestorm.jpg` | ARCHIVED | Firestorm — superseded product name |
| `aegis-hero-clean.jpg` | ARCHIVED | Design variant — pre-redesign |
| `aegis-hero-fresh.jpg` | ARCHIVED | Design variant — pre-redesign |
| `aegis-hero.jpg` | ARCHIVED | Pre-redesign |
| `aegis-incidents.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `aegis-marketing.jpg` | ARCHIVED | Pre-v2 marketing screenshot |
| `aegis-pricing-clean.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `aegis-quipu-command.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `aegis-soc-dashboard.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `aegis-soc.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `aegis-threat-intel.jpg` | ARCHIVED | Archived Firestorm/SOC product |
| `firestorm-aegis.jpg` | ARCHIVED | Firestorm — superseded product name |
| `02-aegis-firestorm.jpg` | ARCHIVED | Numbered series; archived Firestorm product |
| `06-aegis-firestorm.jpg` | ARCHIVED | Numbered series; duplicate/variant |
| `gh-aegis-landing.jpg` | ARCHIVED | GitHub/PR preview screenshot — not product screenshot |

#### Alloy Platform — archived product name
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `alloy-connectors.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-dag.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-decisions.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-execution-history.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-governance.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-home.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-operator-control.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-platform.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-public-page.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-signals.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-skills.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-workflows.jpg` | ARCHIVED | Alloy — archived product name |
| `02-alloy-platform.jpg` | ARCHIVED | Numbered series; archived Alloy product |
| `03-alloy-full-page.jpg` | ARCHIVED | Numbered series; archived Alloy product |
| `11-alloy-evolution-radar.jpg` | ARCHIVED | Numbered series; archived Alloy product |

#### Carlota Jo — pre-redesign
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `carlota-jo-dashboard-clean.jpg` | ARCHIVED | Pre-redesign design variant |
| `carlota-jo-dashboard.jpg` | ARCHIVED | Pre-redesign |
| `carlota-jo-hero-clean.jpg` | ARCHIVED | Design variant — pre-v2 |
| `carlota-jo-hero-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `carlota-jo-hero.jpg` | ARCHIVED | Pre-redesign |
| `carlota-jo.jpg` | ARCHIVED | Pre-redesign |
| `carlota-jo-mobile.jpg` | ARCHIVED | Pre-redesign mobile |
| `carlota-jo-services-clean.jpg` | ARCHIVED | Design variant — pre-v2 |
| `carlota-jo-services.jpg` | ARCHIVED | Pre-redesign |
| `carlota-jo-who-we-serve-clean.jpg` | ARCHIVED | Design variant — pre-v2 |
| `carlota-jo-who-we-serve-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `carlota-jo-who-we-serve.jpg` | ARCHIVED | Pre-redesign |
| `07-carlota-jo.jpg` | ARCHIVED | Numbered series; pre-redesign |
| `09-carlota-jo.jpg` | ARCHIVED | Numbered series; duplicate/variant |
| `gh-carlota-landing.jpg` | ARCHIVED | GitHub/PR preview screenshot |

#### GitHub/PR previews
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `gh-investor-dashboard.jpg` | ARCHIVED | GitHub/PR preview screenshot — not product screenshot |
| `gh-lyte-landing.jpg` | ARCHIVED | GitHub/PR preview screenshot |
| `gh-prism-landing.jpg` | ARCHIVED | GitHub/PR preview; Prism = old product name |
| `gh-stephen-landing.jpg` | ARCHIVED | GitHub/PR preview; personal site |
| `gh-szl-landing.jpg` | ARCHIVED | GitHub/PR preview screenshot |
| `gh-terra-landing.jpg` | ARCHIVED | GitHub/PR preview screenshot |
| `gh-vessels-landing.jpg` | ARCHIVED | GitHub/PR preview screenshot |

#### Investor dashboard
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `investor-dashboard-full.jpg` | ARCHIVED | Pre-v2 investor portal |
| `investor-dashboard-hero.jpg` | ARCHIVED | Pre-v2 investor portal |
| `investor-dashboard.jpg` | ARCHIVED | Pre-v2 investor portal |
| `investor-final.jpg` | ARCHIVED | Pre-v2 investor portal |
| `investor-hero.jpg` | ARCHIVED | Pre-v2 investor portal |

#### Lyte — pre-redesign
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `lyte-blocker-board.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-board-clean.jpg` | ARCHIVED | Design variant — pre-v2 |
| `lyte-board-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `lyte-board-mode.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-capabilities.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-command-center.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-dashboard.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-demo-dashboard.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-demo-live.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-exec-command.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-exec-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `lyte-hero-clean.jpg` | ARCHIVED | Design variant — pre-v2 |
| `lyte-hero.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-overview.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-platform.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-signals.jpg` | ARCHIVED | Pre-redesign Lyte |
| `04-lyte-command-center.jpg` | ARCHIVED | Numbered series; pre-redesign |

#### Nerve center
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `nerve-center.jpg` | ARCHIVED | Archived product concept; not in current artifact lineup |

#### Prism Counsel — archived product name
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `prism-counsel-capabilities.jpg` | ARCHIVED | Prism Counsel — product renamed to Counsel |
| `prism-counsel-dashboard.jpg` | ARCHIVED | Prism Counsel — product renamed to Counsel |
| `prism-counsel-demo-clean.jpg` | ARCHIVED | Design variant; product renamed |
| `prism-counsel-demo-interior.jpg` | ARCHIVED | Prism Counsel — product renamed |
| `prism-counsel-demo.jpg` | ARCHIVED | Prism Counsel — product renamed |
| `prism-counsel-full-demo.jpg` | ARCHIVED | Prism Counsel — product renamed |
| `prism-counsel-hero.jpg` | ARCHIVED | Prism Counsel — product renamed |
| `prism-counsel.jpg` | ARCHIVED | Prism Counsel — product renamed |
| `prism-counsel-marketing.jpg` | ARCHIVED | Prism Counsel — product renamed |
| `prism-counsel-use-cases.jpg` | ARCHIVED | Prism Counsel — product renamed |
| `08-prism-counsel.jpg` | ARCHIVED | Numbered series; product renamed |

#### SZL Holdings — pre-redesign
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `szl-holdings-command.jpg` | ARCHIVED | Pre-redesign |
| `szl-holdings-dashboard.jpg` | ARCHIVED | Pre-redesign |
| `szl-holdings-ecosystem-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `szl-holdings-ecosystem.jpg` | ARCHIVED | Pre-redesign |
| `szl-holdings-founder.jpg` | ARCHIVED | Pre-redesign |
| `szl-holdings-hero-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `szl-holdings-hero.jpg` | ARCHIVED | Pre-redesign |
| `szl-holdings.jpg` | ARCHIVED | Pre-redesign |
| `szl-holdings-platform.jpg` | ARCHIVED | Pre-redesign |
| `01-szl-holdings-dashboard.jpg` | ARCHIVED | Numbered series; pre-redesign |
| `01-szl-holdings-home.jpg` | ARCHIVED | Numbered series; pre-redesign |
| `13-szl-founder.jpg` | ARCHIVED | Numbered series; pre-redesign |
| `szl-portfolio-linkedin.pdf` | ARCHIVED | PDF — not a screenshot; LinkedIn carousel export |

#### Stephen Lutar personal site
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `stephen-case-studies.jpg` | ARCHIVED | Personal site — not part of SZL Holdings platform |
| `stephen-hero-clean.jpg` | ARCHIVED | Design variant; personal site |
| `stephen-hero-fresh.jpg` | ARCHIVED | Design variant; personal site |
| `stephen-hero.jpg` | ARCHIVED | Personal site |
| `stephen-lutar.jpg` | ARCHIVED | Personal site |
| `stephen-mobile.jpg` | ARCHIVED | Personal site |
| `stephen-now.jpg` | ARCHIVED | Personal site |
| `stephen-site-fresh.jpg` | ARCHIVED | Design variant; personal site |
| `stephen-site.jpg` | ARCHIVED | Personal site |
| `stephen-work-clean.jpg` | ARCHIVED | Design variant; personal site |
| `stephen-work.jpg` | ARCHIVED | Personal site |
| `06-stephen-site.jpg` | ARCHIVED | Numbered series; personal site |
| `10-stephen-lutar.jpg` | ARCHIVED | Numbered series; personal site |
| `12-stephen-investor.jpg` | ARCHIVED | Numbered series; personal site with investor nav |
| `stephen-home-with-investor-nav.jpg` | ARCHIVED | Personal site with investor navigation overlay |

#### Terra — pre-redesign
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `terra-alloy-intelligence.jpg` | ARCHIVED | Pre-redesign; references old Alloy product |
| `terra-app-dashboard.jpg` | ARCHIVED | Pre-redesign Terra |
| `terra-dashboard.jpg` | ARCHIVED | Pre-redesign Terra |
| `terra-doctrine.jpg` | ARCHIVED | Pre-redesign Terra |
| `terra-hero.jpg` | ARCHIVED | Pre-redesign Terra |
| `terra.jpg` | ARCHIVED | Pre-redesign Terra |
| `terra-mobile.jpg` | ARCHIVED | Pre-redesign Terra mobile |
| `terra-pipeline.jpg` | ARCHIVED | Pre-redesign Terra |
| `terra-platform.jpg` | ARCHIVED | Pre-redesign Terra |
| `terra-realestate.jpg` | ARCHIVED | Pre-redesign Terra |
| `04-terra-real-estate.jpg` | ARCHIVED | Numbered series; pre-redesign |
| `07-terra-real-estate.jpg` | ARCHIVED | Numbered series; duplicate/variant |

#### Vessels — pre-redesign
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `vessels-capabilities.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-command.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-command-mode.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-dashboard-clean.jpg` | ARCHIVED | Design variant — pre-v2 |
| `vessels-dashboard.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-demo-interior.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-fleet-clean.jpg` | ARCHIVED | Design variant — pre-v2 |
| `vessels-fleet-command.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-fleet.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-fleet-map.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-hero-clean.jpg` | ARCHIVED | Design variant — pre-v2 |
| `vessels-hero.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-maritime.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-marketing-home.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-mobile.jpg` | ARCHIVED | Pre-redesign Vessels mobile |
| `vessels-platform.jpg` | ARCHIVED | Pre-redesign Vessels |
| `vessels-use-cases.jpg` | ARCHIVED | Pre-redesign Vessels |
| `03-vessels-maritime.jpg` | ARCHIVED | Numbered series; pre-redesign |
| `05-vessels-maritime.jpg` | ARCHIVED | Numbered series; duplicate/variant |

#### Miscellaneous
| Filename | Disposition | Reason |
|----------|-------------|--------|
| `05-command-portal.jpg` | ARCHIVED | Numbered series; pre-v2 Command portal |
| `test-root-access.jpg` | ARCHIVED | Test artifact — no product value |

---

### 2c: `archive/aegis/` — 11 image files + 2 README files
Aegis SOC/defense command center screenshots. This product surface (Firestorm/SOC) is archived. Aegis is now the investor pitch deck artifact.

| Filename | Disposition | Reason |
|----------|-------------|--------|
| `01-soc-dashboard.jpg` | ARCHIVED | Firestorm SOC — archived product surface |
| `02b-aegis-marketing.jpg` | ARCHIVED | Firestorm marketing — archived |
| `02-enterprise-demo.jpg` | ARCHIVED | Firestorm enterprise demo — archived |
| `02-soc-command.jpg` | ARCHIVED | Firestorm SOC — archived |
| `02-soc-dashboard.jpg` | ARCHIVED | Firestorm SOC — duplicate of 01 |
| `03-convergence.jpg` | ARCHIVED | Firestorm — archived |
| `03-incidents.jpg` | ARCHIVED | Firestorm incidents — archived |
| `04-architecture.jpg` | ARCHIVED | Firestorm architecture — archived |
| `04-mitre-attack.jpg` | ARCHIVED | MITRE ATT&CK view — archived |
| `05-citadel-war-room.jpg` | ARCHIVED | Firestorm Citadel — archived |
| `05-pricing.jpg` | ARCHIVED | Firestorm pricing — archived |
| `README.md` | ARCHIVED | Index for archived set |
| `README.txt` | ARCHIVED | Index for archived set |

---

### 2d: `archive/alloy-platform/` — 12 files
Alloy was a prior product name. Now internal. No current public-facing artifact.

| Filename | Disposition | Reason |
|----------|-------------|--------|
| `alloy-analytics.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-command-home.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-connectors.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-decisions.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-governance.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-operator-control.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-operators.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-public-page.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-signals.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-skills.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-workflows.jpg` | ARCHIVED | Alloy — archived product name |
| `alloy-workspace.jpg` | ARCHIVED | Alloy — archived product name |

---

### 2e: `archive/carlota-jo/` — 5 image files + 2 README files
Pre-redesign Carlota Jo screenshots. Superseded by `approved/carlota-jo-home-2026-04-21.jpg`.

| Filename | Disposition | Reason |
|----------|-------------|--------|
| `01-carlota-jo-home.jpg` | ARCHIVED | Pre-redesign |
| `02-services.jpg` | ARCHIVED | Pre-redesign |
| `03-approach.jpg` | ARCHIVED | Pre-redesign |
| `04-who-we-serve.jpg` | ARCHIVED | Pre-redesign |
| `05-advisory-intel.jpg` | ARCHIVED | Pre-redesign |
| `README.md` | ARCHIVED | Index for archived set |
| `README.txt` | ARCHIVED | Index for archived set |

---

### 2f: `archive/command/` — 5 image files + 1 README file
Pre-v2 Command portal screenshots. Command artifact currently failed (startup timeout).

| Filename | Disposition | Reason |
|----------|-------------|--------|
| `01-unified-command-home.jpg` | ARCHIVED | Pre-v2 design |
| `02-strategy-dashboard.jpg` | ARCHIVED | Pre-v2 design |
| `03-executive-briefing.jpg` | ARCHIVED | Pre-v2 design |
| `04-operations-center.jpg` | ARCHIVED | Pre-v2 design |
| `05-blocker-board.jpg` | ARCHIVED | Pre-v2 design |
| `README.md` | ARCHIVED | Index for archived set |

---

### 2g: `archive/cortex-mobile/` — 6 image files + 1 README file
CORTEX mobile — deferred product. Not in current artifact lineup as a deployed product.

| Filename | Disposition | Reason |
|----------|-------------|--------|
| `advisory.jpg` | ARCHIVED | Deferred mobile product |
| `defense-aegis.jpg` | ARCHIVED | Deferred mobile product; references archived Aegis SOC |
| `fleet.jpg` | ARCHIVED | Deferred mobile product |
| `home-dashboard.jpg` | ARCHIVED | Deferred mobile product |
| `operations.jpg` | ARCHIVED | Deferred mobile product |
| `portfolio.jpg` | ARCHIVED | Deferred mobile product |
| `README.md` | ARCHIVED | Index for archived set |

---

### 2h: `archive/lyte/` — 5 image files + 2 README files
Pre-redesign Lyte Command Center screenshots. Lyte artifact exists but is not started.

| Filename | Disposition | Reason |
|----------|-------------|--------|
| `01-home-dashboard.jpg` | ARCHIVED | Pre-redesign |
| `02-platform-pulse.jpg` | ARCHIVED | Pre-redesign |
| `03-blocker-board.jpg` | ARCHIVED | Pre-redesign |
| `04-performance-intelligence.jpg` | ARCHIVED | Pre-redesign |
| `05-executive-briefing.jpg` | ARCHIVED | Pre-redesign |
| `README.md` | ARCHIVED | Index for archived set |
| `README.txt` | ARCHIVED | Index for archived set |

---

### 2i: `archive/mobile-apps/` — 7 files
Pre-redesign mobile app screenshots (mixed products).

| Filename | Disposition | Reason |
|----------|-------------|--------|
| `aegis-mobile-home.jpg` | ARCHIVED | Archived Aegis SOC mobile; pre-redesign |
| `carlota-jo-mobile-home.jpg` | ARCHIVED | Pre-redesign mobile |
| `stephen-mobile-home.jpg` | ARCHIVED | Personal site mobile; not SZL Holdings product |
| `terra-mobile-home.jpg` | ARCHIVED | Pre-redesign Terra mobile |
| `terra-mobile-map.jpg` | ARCHIVED | Pre-redesign Terra mobile |
| `vessels-mobile-fleet.jpg` | ARCHIVED | Pre-redesign Vessels mobile |
| `vessels-mobile-home.jpg` | ARCHIVED | Pre-redesign Vessels mobile |

---

### 2j: `archive/szl-holdings/` — 7 image files + 1 README file
Pre-v2 SZL Holdings dashboard screenshots.

| Filename | Disposition | Reason |
|----------|-------------|--------|
| `01-home-dashboard.jpg` | ARCHIVED | Pre-v2 design generation |
| `02-platform-overview.jpg` | ARCHIVED | Pre-v2 design generation |
| `02-portfolio-dashboard.jpg` | ARCHIVED | Pre-v2 design generation |
| `03-app-ecosystem.jpg` | ARCHIVED | Pre-v2 design generation |
| `03-forge.jpg` | ARCHIVED | Pre-v2; references Forge — archived concept |
| `04-solutions-aegis.jpg` | ARCHIVED | Pre-v2; Aegis now investor pitch deck |
| `05-solutions-vessels.jpg` | ARCHIVED | Pre-v2 design generation |
| `README.md` | ARCHIVED | Index for archived set |

---

### 2k: `archive/terra/` — 5 image files + 2 README files
Pre-redesign Terra screenshots. Superseded by `approved/terra-home-2026-04-21.jpg`.

| Filename | Disposition | Reason |
|----------|-------------|--------|
| `01-terra-home.jpg` | ARCHIVED | Pre-redesign |
| `02-property-dashboard.jpg` | ARCHIVED | Pre-redesign |
| `03-deal-flow.jpg` | ARCHIVED | Pre-redesign |
| `04-market-analytics.jpg` | ARCHIVED | Pre-redesign |
| `05-distress-engine.jpg` | ARCHIVED | Pre-redesign |
| `README.md` | ARCHIVED | Index for archived set |
| `README.txt` | ARCHIVED | Index for archived set |

---

### 2l: `archive/vessels/` — 7 image files + 2 README files
Pre-redesign Vessels screenshots. Superseded by `approved/vessels-home-2026-04-21.jpg`.

| Filename | Disposition | Reason |
|----------|-------------|--------|
| `01-vessels-home.jpg` | ARCHIVED | Pre-redesign |
| `02-fleet-dashboard.jpg` | ARCHIVED | Pre-redesign |
| `03-fleet-map.jpg` | ARCHIVED | Pre-redesign |
| `04-voyage-economics.jpg` | ARCHIVED | Pre-redesign |
| `05-exceptions-center.jpg` | ARCHIVED | Pre-redesign |
| `06-compliance.jpg` | ARCHIVED | Pre-redesign |
| `06-port-intelligence.jpg` | ARCHIVED | Pre-redesign; duplicate number |
| `README.md` | ARCHIVED | Index for archived set |
| `README.txt` | ARCHIVED | Index for archived set |

---

### 2m: `archive/web-apps/` — 33 files
Design iteration screenshots. Mixed products, variants from iterative dev sessions.

| Filename | Disposition | Reason |
|----------|-------------|--------|
| `aegis-command-fresh.jpg` | ARCHIVED | Archived Firestorm/SOC; design variant |
| `aegis-firestorm-hero.jpg` | ARCHIVED | Archived Firestorm product |
| `aegis-hero.jpg` | ARCHIVED | Pre-redesign |
| `aegis-home-fresh.jpg` | ARCHIVED | Design variant |
| `aegis-soc-dashboard.jpg` | ARCHIVED | Archived SOC product |
| `aegis-soc-fresh.jpg` | ARCHIVED | Archived SOC product; design variant |
| `carlota-jo-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `carlota-jo-hero.jpg` | ARCHIVED | Pre-redesign |
| `carlota-jo-operator.jpg` | ARCHIVED | Pre-redesign |
| `command-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `lyte-alloy-actions.jpg` | ARCHIVED | Pre-redesign; references archived Alloy |
| `lyte-command-center-hero.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-executive-command.jpg` | ARCHIVED | Pre-redesign Lyte |
| `lyte-hero.jpg` | ARCHIVED | Pre-redesign Lyte |
| `prism-counsel-demo.jpg` | ARCHIVED | Prism Counsel — product renamed to Counsel |
| `prism-counsel-hero.jpg` | ARCHIVED | Prism Counsel — product renamed to Counsel |
| `stephen-hero.jpg` | ARCHIVED | Personal site — not SZL Holdings product |
| `stephen-lutar-hero.jpg` | ARCHIVED | Personal site — not SZL Holdings product |
| `szl-holdings-dashboard-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `szl-holdings-demo-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `szl-holdings-ecosystem-fresh-new.jpg` | ARCHIVED | Design variant — pre-v2 |
| `szl-holdings-hero.jpg` | ARCHIVED | Pre-redesign |
| `szl-holdings-platform-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `terra-dashboard-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `terra-dashboard.jpg` | ARCHIVED | Pre-redesign |
| `terra-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `terra-hero.jpg` | ARCHIVED | Pre-redesign |
| `terra-pipeline.jpg` | ARCHIVED | Pre-redesign |
| `vessels-fleet-command-fresh.jpg` | ARCHIVED | Design variant — pre-v2 |
| `vessels-fleet-command.jpg` | ARCHIVED | Pre-redesign |
| `vessels-fleet.jpg` | ARCHIVED | Pre-redesign |
| `vessels-hero.jpg` | ARCHIVED | Pre-redesign |
| `vessels.jpg` | ARCHIVED | Pre-redesign |

---

## Section 3: `demo-assets/screenshots/` — 9 Files (KEPT in place)

Actively linked from `demo-assets/linkedin-carousel.md` and `demo-assets/generate-carousel.mjs`. These are the hero images used in the LinkedIn carousel deck.

| Filename | Surface | Disposition | Notes |
|----------|---------|-------------|-------|
| `carlota-jo-hero.jpg` | Carlota Jo | KEPT in place | LinkedIn carousel asset |
| `command-hero.jpg` | Command | KEPT in place | LinkedIn carousel asset |
| `firestorm-hero.jpg` | Firestorm/Aegis | KEPT in place | LinkedIn carousel asset — note product rename |
| `lyte-hero.jpg` | Lyte | KEPT in place | LinkedIn carousel asset |
| `prism-counsel-hero.jpg` | Prism Counsel/Counsel | KEPT in place | LinkedIn carousel asset — note product rename |
| `stephen-site-hero.jpg` | Stephen Lutar site | KEPT in place | LinkedIn carousel asset |
| `szl-holdings-hero.jpg` | SZL Holdings | KEPT in place | LinkedIn carousel asset |
| `terra-hero.jpg` | Terra | KEPT in place | LinkedIn carousel asset |
| `vessels-hero.jpg` | Vessels | KEPT in place | LinkedIn carousel asset |

**Note:** Some LinkedIn carousel assets reference archived product names (Firestorm, Prism Counsel). They are kept as-is since they are historical marketing materials, not product documentation.

---

## Section 4: `docs/screenshots/` — 19 Files (KEPT in place)

Actively linked from documentation in `docs/`. These support the trust, platform, and solution documentation pages.

| Filename | Surface | Disposition | Notes |
|----------|---------|-------------|-------|
| `admin/szl-holdings-admin-command-center.jpg` | SZL Holdings admin | KEPT in place | Docs reference |
| `admin/szl-holdings-admin.jpg` | SZL Holdings admin | KEPT in place | Docs reference |
| `mobile/cortex-mobile-home.jpg` | CORTEX mobile | KEPT in place | Docs reference; mobile product deferred |
| `platform/szl-holdings-architecture.jpg` | Architecture | KEPT in place | Docs reference |
| `platform/szl-holdings-company.jpg` | Company overview | KEPT in place | Docs reference |
| `platform/szl-holdings-home.jpg` | SZL Holdings home | KEPT in place | Docs reference |
| `platform/szl-holdings-platform.jpg` | Platform overview | KEPT in place | Docs reference |
| `platform/szl-holdings-solutions.jpg` | Solutions | KEPT in place | Docs reference |
| `platform/szl-holdings-trust-ai.jpg` | Trust — AI | KEPT in place | Docs reference |
| `platform/szl-holdings-trust-approvals.jpg` | Trust — Approvals | KEPT in place | Docs reference |
| `platform/szl-holdings-trust-architecture.jpg` | Trust — Architecture | KEPT in place | Docs reference |
| `platform/szl-holdings-trust.jpg` | Trust overview | KEPT in place | Docs reference |
| `platform/szl-holdings-trust-operations.jpg` | Trust — Operations | KEPT in place | Docs reference |
| `platform/szl-holdings-trust-security.jpg` | Trust — Security | KEPT in place | Docs reference |
| `solutions/carlota-jo.jpg` | Carlota Jo | KEPT in place | Docs reference |
| `solutions/sentra-cyber-resilience.jpg` | Sentra | KEPT in place | Docs reference |
| `solutions/szl-holdings-solutions.jpg` | Solutions page | KEPT in place | Docs reference |
| `solutions/terra-real-estate.jpg` | Terra | KEPT in place | Docs reference |
| `solutions/vessels-maritime-intelligence.jpg` | Vessels | KEPT in place | Docs reference |

**Note:** `docs/screenshots/manifest.md` provides the manifest for this directory. File is retained.

---

## README Asset Alignment

The README Screens section references images under `assets/readme/products/`. This catalog audited the references as shipped after Track 6 edits:

| README Reference | File Exists? | As-Shipped Status |
|-----------------|-------------|-------------------|
| `szl-holdings-dashboard.jpg` | ✅ | Active in README — represents SZL Holdings |
| `sentra-cyber-resilience.jpg` | ✅ | Active in README — represents Sentra |
| `counsel-legal-command.jpg` | ✅ | Active in README — represents Counsel |
| `aegis-command.jpg` | ✅ (file on disk) | **REMOVED from README in Track 6.** Was pointing to archived Firestorm/defense surface, not the current investor pitch deck. File remains on disk but is no longer referenced in any public doc. |
| `vessels-maritime.jpg` | ✅ | Active in README — represents Vessels |
| `terra-real-estate.jpg` | ✅ | Active in README — represents Terra |
| `command-portal.jpg` | ✅ | Active in README — represents Command Portal |
| `cortex-mobile.jpg` | ✅ | Active in README — CORTEX mobile deferred; this is a design/mock asset |

**Current state:** README Screens section contains 7 images (aegis-command.jpg removed). The embedded images (`assets/readme/products/`) are pre-v2 design generation assets. The README note explicitly labels them as such and directs readers to `screenshots/approved/` for verified current captures. Replacement with `screenshots/approved/` assets is tracked as follow-up task #2895.

---

## Artifact-Local Image Assets

Artifact `public/` and `dist/public/` directories contain static assets embedded in the artifact builds. These are not screenshots — they are OpenGraph images and in-product assets. They are KEPT in place as part of the build artifacts.

| Location | Count | Type | Status |
|----------|-------|------|--------|
| `artifacts/*/public/opengraph.jpg` | 11 | OpenGraph social card | KEPT — embedded in artifact build |
| `artifacts/szl-holdings/public/og/og-*.jpg` | 13 | Per-page OpenGraph cards | KEPT — embedded in artifact build |
| `artifacts/szl-holdings/public/prism-counsel/screenshot-*.jpg` | 6 | In-product screenshots | KEPT — embedded in artifact build |
| `artifacts/lyte-command-center/public/images/exec-bg.png` | 1 | Background image | KEPT — embedded in artifact build |
| `artifacts/szl-holdings-mobile/assets/images/*.png` | 3 | App icons | KEPT — embedded in artifact build |

---

*Catalog generated: 2026-04-21. All numeric claims verifiable by `find screenshots/ -type f | wc -l`.*

---

## SDA canonical verifier repair — 2026-07-22

| Filename | Route | Surface | Capture date | Captured by | Workcell | Proof level | Status | Notes |
|----------|-------|---------|--------------|-------------|----------|-------------|--------|-------|
| `docs/assets/screenshots/current/sda-canonical-verifier-2026-07-22.png` | `http://127.0.0.1:8765/proof-harness.html` | SDA ask-the-fabric receipt verifier | 2026-07-22 | CodexSmith | `SDA-CANONICAL-VERIFIER-20260722` | 4 | current | Live browser capture of the patched widget calling the canonical a11oy endpoint. The sample is explicitly unsigned and the returned `INCONCLUSIVE`, `UNSIGNED-LOCAL`, and `UNAVAILABLE` states are visibly non-green. Temporary proof harness removed after capture. |

---

## Series A W1 truth-lock UI evidence — 2026-07-26

| Filename | Route | Surface | Capture date | Captured by | Workcell | Proof level | Status | Notes |
|----------|-------|---------|--------------|-------------|----------|-------------|--------|-------|
| `docs/assets/screenshots/current/a11oy-sdk-2026-07-26.jpg` | `http://127.0.0.1:4110/a11oy/sdk` | A11oy developer platform | 2026-07-26 | Codex | `SERIES-A-W1-TRUTH-LOCK-20260726` | DEMONSTRATION/REPORTED | current | Live local-app capture at the patched route. The `WARN` status, product-exploration subtitle, and `SEEDED DEMONSTRATION · NOT LIVE EVIDENCE` banner are visible above the seeded KPI and SDK registries. Route is recorded here because browser chrome is not included. |
| `docs/assets/screenshots/current/a11oy-code-2026-07-26.jpg` | `http://127.0.0.1:4110/a11oy/a11oy-code` | A11oy Code governed-session terminal | 2026-07-26 | Codex | `SERIES-A-W1-TRUTH-LOCK-20260726` | DEMONSTRATION/REPORTED | current | Live local-app capture scrolled to the modified terminal. `SCRIPTED DEMONSTRATION — NOT LIVE EVIDENCE` is visible; the marketing hero was rejected as proof. Route is recorded here because browser chrome is not included. |

---

## PR #668 Series A product-view evidence — 2026-08-26

The following five entries share this required capture identity:

- **route:** /a11oy/start
- **surface:** A11oy Series A product view
- **captured_by:** Codex
- **capture_environment:** LOCAL_NON_AUTHORITATIVE exact-source rail
- **source_revision:** 4ca56d79a229a7207883475e368967c24c061df4
- **source_tree:** cb311e5c9fb1caf8e1ccfcc9d5fea0b203ca92b6
- **source_ref:** codex/series-a-product-current-main-v4
- **capture_command:** node scripts/qa/capture-series-a-proof.mjs
- **capture_inputs:** repository, SHA, tree, ref, /a11oy/start route, and a new
  proof output directory were supplied explicitly; PLAYWRIGHT_BASE_URL was not
  accepted
- **workcell_id:** P0-SERIES-A-PRODUCT-WIRING-20260811
- **proof_level:** 4
- **status:** current local source proof; hosted exact-head authority pending
- **metadata_sidecar:**
  [a11oy-series-a-capture-metadata-2026-08-26.json.txt](../docs/assets/screenshots/current/a11oy-series-a-capture-metadata-2026-08-26.json.txt),
  SHA-256
  EB5B78ECDCD1D8D952DA75D4BDADC61B8A48B7CC7427F13FF5AB7DA300327399
- **build_manifest_sha256:**
  806485B29F378B1AAA38F3AF2984AB65C74A677F9CAE1282F6B7D52756B2ACD5
- **entry_document_sha256:**
  6510BCBEC50E14BAF4AAF73DC52DECA5F3CFEF8ADE65B6008744C50935F6E26B

| Filename | Capture time | Viewport | Artifact SHA-256 | Notes |
|---|---|---|---|---|
| docs/assets/screenshots/current/a11oy-series-a-320-2026-08-26.png | 2026-08-26T20:39:02.479Z | 320x900 CSS px; full page 320x9155 | EEE8ED83F6E01A56EF1774EBF2C4426B9763C24A28008636511CB890FF967DCC | PASS; exact served build, six states/tabs, keyboard and ARIA checks, no overflow or undeclared network. |
| docs/assets/screenshots/current/a11oy-series-a-390-2026-08-26.png | 2026-08-26T20:39:05.086Z | 390x900 CSS px; full page 390x8356 | C0EEEB0AE3FF7067D48D50B1038CD75EBD75709FD0289998F456C2BEB87FA6DE | PASS; exact served build, six states/tabs, keyboard and ARIA checks, no overflow or undeclared network. |
| docs/assets/screenshots/current/a11oy-series-a-768-2026-08-26.png | 2026-08-26T20:39:08.761Z | 768x1024 CSS px; full page 768x5205 | 61A210B5C27A8CC666CD5FF1699CAE346BE8D8F5473921695C6065CA34FDB181 | PASS; exact served build, six states/tabs, keyboard and ARIA checks, no overflow or undeclared network. |
| docs/assets/screenshots/current/a11oy-series-a-1366-2026-08-26.png | 2026-08-26T20:39:17.398Z | 1366x900 CSS px; full page 1366x4620 | 431C37C0D8518D05A3F63D58F0BE1756F2CE66633C9CAC83831E7F265FDE3444 | PASS; exact served build, six states/tabs, keyboard and ARIA checks, no overflow or undeclared network. |
| docs/assets/screenshots/current/a11oy-series-a-1728-2026-08-26.png | 2026-08-26T20:39:20.103Z | 1728x1000 CSS px; full page 1728x4665 | D679D023CC298E4442EEB9A272B51B8C0D4C1220D9206547B752FF4278F59008 | PASS; exact served build, six states/tabs, keyboard and ARIA checks, no overflow or undeclared network. |

The rail built 344 files into a fresh temporary directory, served an immutable
in-memory snapshot from an owned ephemeral loopback listener, verified the
entry-document digest and response identity, blocked foreign HTTP/WebSocket
connections and service workers, and removed the owned temporary build. All
five promoted PNG digests match the generated proof bytes.

All five full-page captures were decoded and visually inspected. No responsive
layout defect, horizontal clipping, overlap, error surface, or truth-label
regression was observed. This local evidence proves exact source and local
build behavior only. It does not prove hosted execution, deployment,
production runtime, customer use, or external-service parity. Final PR-head
byte equivalence and hosted checks remain separate promotion requirements.

---

## PR #691 A11oy Model Router lexicon evidence — 2026-08-31

Required capture identity:

- route: /a11oy/model-router
- surface: A11oy Model Router governed recipe lexicon
- captured_by: GitHub Actions + Playwright
- capture_environment: GitHub-hosted ubuntu-24.04 exact-source build
- source_revision: 9e66b0eebb52d4e183e2b9248fec1aa74caf8611
- source_tree: 51fa6d934538233b1ad83ec336ff59498b6b1a50
- source_ref: chore/a11oy-gacm-signed-688
- source_pr: #691
- capture_workflow: https://github.com/szl-holdings/platform/actions/runs/33357789150
- workflow_definition_ref: ops/model-router-proof-691-20260831
- workflow_definition_sha: 926390e0efc0a7bfd1cb7b14ea8919e03e8dfeb4
- viewport: 1440x900 CSS px at device scale factor 1
- workcell_id: PLATFORM-PR-688-MODEL-ROUTER-PROOF
- proof_level: 4
- status: current exact-source UI evidence
- metadata_sidecar: docs/assets/screenshots/current/a11oy-model-router-capture-metadata-2026-08-31.json.txt
- metadata_sha256: 08c659642f0461dc75b57f419d82a2df8b1fe24abcf3de3b00dd00add0b13ca5

| Filename | Capture time | Viewport | Artifact SHA-256 | Notes |
|---|---|---|---|---|
| docs/assets/screenshots/current/a11oy-model-router-2026-08-31.jpg | 2026-08-31T04:39:40.844Z | 1440x900 CSS px | 3646d432fb1ca1a5176c2b4e6d52fbd2e2ef063247fc09e4eb0264ef510abfd0 | PASS; live exact-source build; changed label visible; superseded label absent; no horizontal overflow, browser errors, or undeclared network. |

The same-origin /api/a11oy/* endpoints returned deterministic ok:false JSON, so this capture proves the changed lexicon surface and does not claim live provider data. Expected Google font hosts were replaced with empty deterministic responses. Deployment and production behavior remain outside this proof boundary.

---

## PR #696 A11oy Convergence lexicon evidence — 2026-08-31

Required capture identity:

- route: /a11oy/convergence
- surface: A11oy Convergence vLLM ecosystem absorption lexicon
- captured_by: GitHub Actions + Playwright
- capture_environment: GitHub-hosted ubuntu-24.04 exact-source build
- source_revision: bbd62c7896cbd3a3ee8a9dfac7abed0fabb7d212
- source_tree: 2fd713227df61d4b402d045a2ccd76fdf463146f
- source_ref: chore/a11oy-gacm-dual-proof-20260831
- source_pr: #696
- capture_workflow: https://github.com/szl-holdings/platform/actions/runs/33359744252
- workflow_definition_ref: ops/convergence-proof-final-20260831
- workflow_definition_sha: a4fab59624be84bb80e46b699f332e8fd51428d3
- viewport: 1440x900 CSS px at device scale factor 1
- workcell_id: PLATFORM-GACM-CONVERGENCE-PROOF-FINAL
- proof_level: 4
- status: current exact-source UI evidence
- metadata_sidecar: docs/assets/screenshots/current/a11oy-convergence-capture-metadata-2026-08-31.json.txt
- metadata_sha256: e2b1049e7a052c3b7a7f18ae89b066ce334ae3fba45145f88f858cb16075faa3

| Filename | Capture time | Viewport | Artifact SHA-256 | Notes |
|---|---|---|---|---|
| docs/assets/screenshots/current/a11oy-convergence-2026-08-31.jpg | 2026-08-31T05:14:42.684Z | 1440x900 CSS px | 43fbc7a2fab9f6be0aafc1bf337ed9680628aff2661e4c19bccd9b8de8823504 | PASS; live exact-source build; changed label visible; superseded label absent; no horizontal overflow, browser errors, or undeclared network. |

The same-origin /api/a11oy/* endpoints returned deterministic ok:false JSON, so this capture proves the convergence lexicon surface and does not claim live provider data. Expected Google font hosts were replaced with empty deterministic responses. Deployment and production behavior remain outside this proof boundary.

## P0 Series A product upgrade — 2026-09-24 final local matrix

- Workcell: `P0-SERIES-A-PRODUCT-WIRING-20260811`.
- Repository/ref: `szl-holdings/platform`, `codex/p0-platform-work-20260811`.
- Source commit: `6ca620d578c39a9b97a47259445782bf6b58f159`.
- Source tree: `12c6248a9ec6f0efa3d4f3556ba99d8b24cbbb7f`.
- Captured by Codex desktop agent for Stephen Lutar, from an owned exact-source production build.
- Capture interval: 2026-09-24T13:26:21.723Z through 2026-09-24T13:30:39.082Z; Playwright 1.60.0 / Chromium 148.0.7778.96.
- VERIFIED: 75 images, zero reported failures; 155 interaction states PASS.
- Authority: **LOCAL_NON_AUTHORITATIVE**. Not hosted promotion, deployment or production proof.
- Command: `node scripts/qa/capture-series-a-product-matrix-proof.mjs`; exact environment in [proof packet](P0_SERIES_A_PRODUCT_UPGRADE_20260924.md).
- Served manifest: 348 files / 16,659,010 bytes; SHA-256 `2fbedb670deb85927761784c89f2dea4669750ce6094def131070f9e00712bbc`, unchanged pre/post capture.
- Per-image route, viewport, capture time, geometry/network findings and SHA-256: [complete metadata](../docs/assets/screenshots/current/a11oy-product-matrix-2026-09-24-metadata.json.txt), SHA-256 `ced4ba27026da9ead7cf96a8a05bf678bc0d45529327ee963fb1c55e07ff636f`.
- [Source-bound receipt](../docs/assets/screenshots/current/a11oy-product-matrix-2026-09-24-source-bound-metadata.json.txt), SHA-256 `76150bbcda8f57a79cf20d9362a68354e2746884a83148d774f208bb566478ba`.
- [Interaction receipt](../docs/assets/screenshots/current/a11oy-product-matrix-2026-09-24-interactions.json.txt), SHA-256 `5ab1584cb791bc751bad5440a1f424a8afb9016f7d4d7f0bb7a19f1b0318fcdd`.
- Sidecars preserve original JSON bytes; original names are metadata.json, source-bound-metadata.json and interactions.json respectively. The retained suffix prevents formatting-hook mutation.
- All PNG, receipt, manifest and nine tracked-input digests were independently recomputed. Earlier 8f3f and 022f packets are not this final evidence; evidence-only successors retain the recorded capture source.

| Route | Retained captures (CSS pixels) |
| --- | --- |
| /a11oy/start | [320x900](../docs/assets/screenshots/current/a11oy-start-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-start-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-start-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-start-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-start-2026-09-24-1728x1000.png) |
| /a11oy/product-journey | [320x900](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-24-1728x1000.png) |
| /a11oy/series-a | [320x900](../docs/assets/screenshots/current/a11oy-series-a-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-series-a-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-series-a-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-series-a-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-series-a-2026-09-24-1728x1000.png) |
| /a11oy/investor-demo | [320x900](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-24-1728x1000.png) |
| /a11oy/workcells | [320x900](../docs/assets/screenshots/current/a11oy-workcells-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcells-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcells-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcells-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcells-2026-09-24-1728x1000.png) |
| /a11oy/workcells/wc-001 | [320x900](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-24-1728x1000.png) |
| /a11oy/workcells/wc-001/replay | [320x900](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-24-1728x1000.png) |
| /a11oy/replay | [320x900](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-24-1728x1000.png) |
| /a11oy/demo | [320x900](../docs/assets/screenshots/current/a11oy-demo-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-demo-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-demo-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-demo-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-demo-2026-09-24-1728x1000.png) |
| /a11oy/architecture | [320x900](../docs/assets/screenshots/current/a11oy-architecture-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-architecture-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-architecture-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-architecture-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-architecture-2026-09-24-1728x1000.png) |
| /a11oy/fabric | [320x900](../docs/assets/screenshots/current/a11oy-fabric-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-fabric-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-fabric-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-fabric-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-fabric-2026-09-24-1728x1000.png) |
| /a11oy/governance | [320x900](../docs/assets/screenshots/current/a11oy-governance-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-governance-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-governance-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-governance-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-governance-2026-09-24-1728x1000.png) |
| /a11oy/proof | [320x900](../docs/assets/screenshots/current/a11oy-proof-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-proof-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-proof-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-proof-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-proof-2026-09-24-1728x1000.png) |
| /a11oy/resources | [320x900](../docs/assets/screenshots/current/a11oy-resources-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-resources-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-resources-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-resources-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-resources-2026-09-24-1728x1000.png) |
| /a11oy/trust | [320x900](../docs/assets/screenshots/current/a11oy-trust-2026-09-24-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-trust-2026-09-24-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-trust-2026-09-24-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-trust-2026-09-24-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-trust-2026-09-24-1728x1000.png) |

## P0 Series A product upgrade — 2026-09-25 current-source completion

- Source `c62cac56e4ea84ccff641e0cc119bfe67278e577`; tree `6d85c83195d3dd529df9e03a6360bc232cec60b7`; protected base `9e58f052a7fba212bc74dcc4fd92adc412ffa865`.
- Repository/ref: `szl-holdings/platform` / `codex/p0-platform-work-20260811`; Workcell `P0-SERIES-A-PRODUCT-WIRING-20260811`.
- Captured by Codex desktop agent for Stephen Lutar, local exact-source owned Vite build; Playwright 1.60.0 / Chromium 148.0.7778.96.
- Interval 2026-09-25T12:37:36.111Z through 2026-09-25T12:40:33.97Z. VERIFIED: 75 captures, zero failures; 155 interaction states PASS; wrapper exit 0.
- Authority **LOCAL_NON_AUTHORITATIVE**, not hosted promotion/deployment. [Full proof and reproduction](P0_SERIES_A_PRODUCT_UPGRADE_20260925.md).
- [Per-image route, viewport, timestamp and SHA-256 metadata](../docs/assets/screenshots/current/a11oy-product-matrix-2026-09-25-metadata.json.txt), SHA-256 `8ec68be5a681b07856f2e2c1c4e62b717ff70edb11e8829c803ee8ba799fbca8`.
- [Source-bound receipt](../docs/assets/screenshots/current/a11oy-product-matrix-2026-09-25-source-bound-metadata.json.txt), SHA-256 `39fa48e245f3e234f189c2b8d5c547e088a555f1f97a21e4d8358589cf8d3534`.
- [155-state interaction receipt](../docs/assets/screenshots/current/a11oy-product-matrix-2026-09-25-interactions.json.txt), SHA-256 `5ab1584cb791bc751bad5440a1f424a8afb9016f7d4d7f0bb7a19f1b0318fcdd`.
- Original JSON names map respectively to metadata.json, source-bound-metadata.json and interactions.json; retained bytes are unchanged. Nine source-input hashes, 75 PNGs, receipts and manifest independently verified.
- Served assets: 348 files / 16659010 bytes; stable manifest `2fbedb670deb85927761784c89f2dea4669750ce6094def131070f9e00712bbc`.
- Seventy PNGs match their September 24 counterparts exactly; five Fabric PNGs differ and current narrow/wide visual inspection plus all-width geometry passed. Earlier failed 560ecf capture is not promoted.

| Route | Retained captures (CSS pixels) |
| --- | --- |
| /a11oy/start | [320x900](../docs/assets/screenshots/current/a11oy-start-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-start-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-start-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-start-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-start-2026-09-25-1728x1000.png) |
| /a11oy/product-journey | [320x900](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-25-1728x1000.png) |
| /a11oy/series-a | [320x900](../docs/assets/screenshots/current/a11oy-series-a-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-series-a-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-series-a-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-series-a-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-series-a-2026-09-25-1728x1000.png) |
| /a11oy/investor-demo | [320x900](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-25-1728x1000.png) |
| /a11oy/workcells | [320x900](../docs/assets/screenshots/current/a11oy-workcells-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcells-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcells-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcells-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcells-2026-09-25-1728x1000.png) |
| /a11oy/workcells/wc-001 | [320x900](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-25-1728x1000.png) |
| /a11oy/workcells/wc-001/replay | [320x900](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-25-1728x1000.png) |
| /a11oy/replay | [320x900](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-25-1728x1000.png) |
| /a11oy/demo | [320x900](../docs/assets/screenshots/current/a11oy-demo-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-demo-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-demo-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-demo-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-demo-2026-09-25-1728x1000.png) |
| /a11oy/architecture | [320x900](../docs/assets/screenshots/current/a11oy-architecture-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-architecture-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-architecture-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-architecture-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-architecture-2026-09-25-1728x1000.png) |
| /a11oy/fabric | [320x900](../docs/assets/screenshots/current/a11oy-fabric-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-fabric-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-fabric-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-fabric-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-fabric-2026-09-25-1728x1000.png) |
| /a11oy/governance | [320x900](../docs/assets/screenshots/current/a11oy-governance-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-governance-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-governance-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-governance-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-governance-2026-09-25-1728x1000.png) |
| /a11oy/proof | [320x900](../docs/assets/screenshots/current/a11oy-proof-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-proof-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-proof-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-proof-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-proof-2026-09-25-1728x1000.png) |
| /a11oy/resources | [320x900](../docs/assets/screenshots/current/a11oy-resources-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-resources-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-resources-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-resources-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-resources-2026-09-25-1728x1000.png) |
| /a11oy/trust | [320x900](../docs/assets/screenshots/current/a11oy-trust-2026-09-25-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-trust-2026-09-25-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-trust-2026-09-25-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-trust-2026-09-25-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-trust-2026-09-25-1728x1000.png) |


## P0 Series A product upgrade — 2026-09-30 current protected-base proof

- Source `683c13a1ec3ddfc0a347c103a242ae0c8a17ea46`; tree `3b9f17aa297a54135305fab779f78fd5ddf80af0`; integrated protected base `402c9876c032a9bb532f0a3d1f997aa3254c7653`.
- Repository/ref: `szl-holdings/platform` / `codex/p0-platform-work-20260811`; Workcell `P0-SERIES-A-PRODUCT-WIRING-20260811`.
- Captured by Codex desktop agent for Stephen Lutar, local owned exact-source Vite build; Playwright 1.60.0 / Chromium 148.0.7778.96.
- Screenshot interval 2026-09-30T03:56:39.878Z–04:00:05.482Z. Wrapper exit 0 at 04:00:10.2819447Z: **75 captures, zero failures, 155 interaction states PASS**.
- Authority **LOCAL_NON_AUTHORITATIVE**, not hosted promotion/deployment. [Full proof, commands and release boundaries](P0_SERIES_A_SOURCE_ALIGNMENT_20260929.md).
- [Complete per-image metadata](../docs/assets/screenshots/current/a11oy-product-matrix-2026-09-30-metadata.json.txt), SHA-256 `9dcf8a60f8d745789c7ca325992b523a2e5c0d93125b755a4454cbd794aa6115`.
- [Source-bound receipt](../docs/assets/screenshots/current/a11oy-product-matrix-2026-09-30-source-bound-metadata.json.txt), SHA-256 `625f984fbbfc535cc86a397b088266330cb0746e7d5e7369bf2a569ff842d5c5`.
- [Interaction receipt](../docs/assets/screenshots/current/a11oy-product-matrix-2026-09-30-interactions.json.txt), SHA-256 `5ab1584cb791bc751bad5440a1f424a8afb9016f7d4d7f0bb7a19f1b0318fcdd`.
- Original JSON bytes retained with formatter-safe suffixes. All 75 PNGs, nine source inputs, receipt bindings and retained asset-manifest digest independently verified; all 78 copied files rehashed without overwriting earlier evidence.
- Served assets: 348 files / 16,686,055 bytes; recorded pre/post and independently recomputed manifest digest `6bd646fff443ae07a6ad551632a9b76611d8df3bae8c3926b0d366f68aec12a0`.
- Seventy PNGs match September 25 exactly. Only five Fabric captures differ; fresh Fabric 320/1366, Product Journey 320 and Workcells 1366 were visually reviewed. All widths pass geometry/text gates; tall-image downsampling is not a claim that every glyph was separately read.

| Route | Retained captures (CSS pixels) |
| --- | --- |
| /a11oy/start | [320x900](../docs/assets/screenshots/current/a11oy-start-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-start-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-start-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-start-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-start-2026-09-30-1728x1000.png) |
| /a11oy/product-journey | [320x900](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-product-journey-2026-09-30-1728x1000.png) |
| /a11oy/series-a | [320x900](../docs/assets/screenshots/current/a11oy-series-a-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-series-a-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-series-a-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-series-a-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-series-a-2026-09-30-1728x1000.png) |
| /a11oy/investor-demo | [320x900](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-investor-demo-2026-09-30-1728x1000.png) |
| /a11oy/workcells | [320x900](../docs/assets/screenshots/current/a11oy-workcells-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcells-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcells-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcells-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcells-2026-09-30-1728x1000.png) |
| /a11oy/workcells/wc-001 | [320x900](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcell-detail-2026-09-30-1728x1000.png) |
| /a11oy/workcells/wc-001/replay | [320x900](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcell-replay-detail-2026-09-30-1728x1000.png) |
| /a11oy/replay | [320x900](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-workcell-replay-2026-09-30-1728x1000.png) |
| /a11oy/demo | [320x900](../docs/assets/screenshots/current/a11oy-demo-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-demo-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-demo-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-demo-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-demo-2026-09-30-1728x1000.png) |
| /a11oy/architecture | [320x900](../docs/assets/screenshots/current/a11oy-architecture-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-architecture-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-architecture-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-architecture-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-architecture-2026-09-30-1728x1000.png) |
| /a11oy/fabric | [320x900](../docs/assets/screenshots/current/a11oy-fabric-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-fabric-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-fabric-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-fabric-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-fabric-2026-09-30-1728x1000.png) |
| /a11oy/governance | [320x900](../docs/assets/screenshots/current/a11oy-governance-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-governance-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-governance-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-governance-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-governance-2026-09-30-1728x1000.png) |
| /a11oy/proof | [320x900](../docs/assets/screenshots/current/a11oy-proof-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-proof-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-proof-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-proof-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-proof-2026-09-30-1728x1000.png) |
| /a11oy/resources | [320x900](../docs/assets/screenshots/current/a11oy-resources-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-resources-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-resources-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-resources-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-resources-2026-09-30-1728x1000.png) |
| /a11oy/trust | [320x900](../docs/assets/screenshots/current/a11oy-trust-2026-09-30-320x900.png) · [390x900](../docs/assets/screenshots/current/a11oy-trust-2026-09-30-390x900.png) · [768x1024](../docs/assets/screenshots/current/a11oy-trust-2026-09-30-768x1024.png) · [1366x900](../docs/assets/screenshots/current/a11oy-trust-2026-09-30-1366x900.png) · [1728x1000](../docs/assets/screenshots/current/a11oy-trust-2026-09-30-1728x1000.png) |

## SZL readiness matrix — 2026-10-02

| Field | Value |
| --- | --- |
| Filename | [szl-readiness-matrix-2026-10-02.jpg](../docs/assets/screenshots/current/szl-readiness-matrix-2026-10-02.jpg) |
| Route / surface | `http://127.0.0.1:19873/dashboard.html` / SZL Production-Readiness Matrix |
| Capture date / agent | `2026-10-02T22:10:24.326488+00:00` / Codex readiness-contract agent |
| Environment / source | `local-exact-head` / `453c7f8b018322a1b599bd5eddfdc274e50515b3` |
| Workflow run or command | Local `python -m http.server 19873 --bind 127.0.0.1` and `python -c $szlCaptureScript`; full script in [metadata sidecar](../docs/assets/screenshots/current/szl-readiness-matrix-2026-10-02.metadata.md) |
| Viewport / SHA-256 | `1366x900` / `5a98f8286ba994d4c99350be3d3d53f168a08f8e00210d3ec69f71bd8c32af1f` |
| Workcell / proof / status | `SZL-READINESS-20261002` / Level 3 local UI source proof / `current` |
| Boundary | Real public Hub receipts rendered as `UNVERIFIED`; not a provider-write, deployment, or runtime-readiness proof. |

## SZL readiness matrix — 2026-10-15 local unsigned-claim witness

| Field | Value |
| --- | --- |
| Filename | [szl-readiness-matrix-2026-10-15.png](../docs/assets/screenshots/current/szl-readiness-matrix-2026-10-15.png) |
| Route / surface | `http://127.0.0.1:35885/dashboard.html` / SZL Production-Readiness Matrix |
| Capture date / agent | `2026-10-15T11:46:37.375806+00:00` / Codex PixelProof role |
| Environment / source | `local-exact-head` / `d70282985d7b4358cf405fbedc74628bb9475bbf` |
| Command | Python Playwright helper reproduced in the [metadata sidecar](../docs/assets/screenshots/current/szl-readiness-matrix-2026-10-15.metadata.md) |
| Viewport / SHA-256 | `1366x900` / `008e14f510d177410892146dcc25aa922b0e063aa00ea50cbce780faab9ae98e` |
| Workcell / proof / status | `SZL-ORG-PR-20261015` / Level 3 local UI source proof / `current` |
| Boundary | `SIMULATED_LOCAL_RENDERED_UI`: eight locally supplied unsigned claims stay UNVERIFIED; zero external traffic; no provider, signature, deployment or runtime-readiness proof. |

## A11oy Workcell Proof Coverage Inspector — 2026-10-02 superseded exact-source local proof

The two captures below are **LOCAL_NON_AUTHORITATIVE** evidence from source
`677c9ab3ed6ce8d1d839c264a49f9a61f3646c74` (tree
`73efe371333fd5162f9eca9d5fdd38198c313871`). They prove the local build and
responsive fixture interface; they do not prove hosted deployment, external
execution, durable storage, cryptographic verification, or production readiness.
The 12-obligation evaluator represented here was later found to fail open for
duplicate identifiers and unresolved trace evidence. Keep these bytes only as
historical evidence; use the 2026-10-05 hardened section below for current
evaluator claims.

### Desktop capture

- `filename`: [a11oy-workcell-proof-coverage-desktop-2026-10-02.jpg](../docs/assets/screenshots/current/a11oy-workcell-proof-coverage-desktop-2026-10-02.jpg)
- `route`: `/a11oy/workcells/wc-001/replay`
- `surface`: A11oy Workcell Proof Coverage Inspector — desktop
- `capture_date`: `2026-10-02T23:44:36.357Z`
- `captured_by`: Codex / PixelProof
- `capture_environment`: `local-exact-head`
- `source_revision`: `677c9ab3ed6ce8d1d839c264a49f9a61f3646c74`
- `workflow_run_or_command`: `node /tmp/capture-a11oy-workcell-proof-coverage.mjs`
- `viewport`: `1366x900`
- `artifact_sha256`: `4b867ba9ecbf1952d2147ef6de6349be57c2237ac78ab2f6602cc31363cb1f4a`
- `workcell_id`: `A11OY-WORKCELL-PROOF-COVERAGE-20261002`
- `proof_level`: `4`
- `status`: `superseded`
- `notes`: Stable loaded DEMO fixture with the inspector heading, aggregate incomplete result, challenge controls, and obligation results visible. Direct JPEG capture; no edit, crop, overlay, or synthetic image. [Metadata sidecar](a11oy-workcell-proof-coverage-desktop-2026-10-02.screenshot.json) · [capture script snapshot](a11oy-workcell-proof-coverage-capture-2026-10-02.mjs.txt) · [Proof Packet](A11OY_WORKCELL_PROOF_COVERAGE_PROOF_2026-10-02.md).

### Mobile capture

- `filename`: [a11oy-workcell-proof-coverage-mobile-2026-10-02.jpg](../docs/assets/screenshots/current/a11oy-workcell-proof-coverage-mobile-2026-10-02.jpg)
- `route`: `/a11oy/workcells/wc-001/replay`
- `surface`: A11oy Workcell Proof Coverage Inspector — mobile
- `capture_date`: `2026-10-02T23:44:38.361Z`
- `captured_by`: Codex / PixelProof
- `capture_environment`: `local-exact-head`
- `source_revision`: `677c9ab3ed6ce8d1d839c264a49f9a61f3646c74`
- `workflow_run_or_command`: `node /tmp/capture-a11oy-workcell-proof-coverage.mjs`
- `viewport`: `390x900`
- `artifact_sha256`: `99a0aca18856155e1769f955329f10b13233c5491e60be300b380f57f67a5082`
- `workcell_id`: `A11OY-WORKCELL-PROOF-COVERAGE-20261002`
- `proof_level`: `4`
- `status`: `superseded`
- `notes`: Stable loaded narrow DEMO fixture with the inspector heading, aggregate incomplete result, and all three challenge controls visible without horizontal overflow. Direct JPEG capture; no edit, crop, overlay, or synthetic image. [Metadata sidecar](a11oy-workcell-proof-coverage-mobile-2026-10-02.screenshot.json) · [capture script snapshot](a11oy-workcell-proof-coverage-capture-2026-10-02.mjs.txt) · [Proof Packet](A11OY_WORKCELL_PROOF_COVERAGE_PROOF_2026-10-02.md).

## A11oy Workcell Proof Coverage hardening — 2026-10-05 exact-source local proof

These selected captures come from a clean, source-bound build of revision
`b758bcfbc177236876c524e27cb2e765c87e00d7` (tree
`ec9eb4859a3d4d97eb11f062a8cc3b52c42b0461`). The complete local matrix
finished **VERIFIED** with 75 captures, zero failures, and 180/180 interaction
states passing across five viewport widths. The retained source-bound receipt
has SHA-256
`c2d86053fa04854731dc23bc641efacae575db483830afa4195aede9cab3bf35`;
the retained interaction receipt has SHA-256
`1c6248f3fd5dc347ddcb6e79b342d1a26dc95758d60e989e038c0675f2a6a752`.

- [Source-bound receipt](a11oy-workcell-proof-coverage-hardened-source-bound-metadata-2026-10-05.json.txt) — exact retained bytes; served-asset manifest SHA-256 `de43cc7533f856653fc4bb9de54843973465e9c418b6803e424d15cc1ea7d500`, 348 assets / 16,669,400 bytes.
- [Interaction receipt](a11oy-workcell-proof-coverage-hardened-interactions-2026-10-05.json.txt) — exact retained bytes; source identity **VERIFIED**, proof-coverage baseline honestly **INCOMPLETE** at 8/17 obligations.
- `route`: `/a11oy/workcells/wc-001/replay`
- `authority`: **LOCAL_NON_AUTHORITATIVE**

### Hardened desktop capture

- `filename`: [a11oy-workcell-proof-coverage-hardened-desktop-2026-10-05.png](../docs/assets/screenshots/current/a11oy-workcell-proof-coverage-hardened-desktop-2026-10-05.png)
- `route`: `/a11oy/workcells/wc-001/replay`
- `surface`: A11oy Workcell Proof Coverage Inspector
- `capture_date`: `2026-10-06`
- `captured_at`: `2026-10-06T03:28:11.162Z`
- `captured_by`: `Codex-PixelProof`
- `capture_environment`: `local-exact-head`
- `source_revision`: `b758bcfbc177236876c524e27cb2e765c87e00d7`
- `workflow_run_or_command`: `SOURCE_REVISION=b758bcfbc177236876c524e27cb2e765c87e00d7 SOURCE_TREE_SHA=ec9eb4859a3d4d97eb11f062a8cc3b52c42b0461 SOURCE_REF=work SOURCE_REPOSITORY=szl-holdings/platform CAPTURE_ENVIRONMENT=local-exact-head RUN_IDENTITY=codex-cloud-local-b758bcfbc-source-bound-capture CAPTURED_BY=Codex-PixelProof PLAYWRIGHT_CHROMIUM_PATH=/usr/bin/chromium node scripts/qa/capture-series-a-product-matrix-proof.mjs`
- `viewport`: `1366x900`
- `artifact_sha256`: `33886e8549c9f58e3b727f6f9cf370d23b215e4771c496ee27ad0a5c408d869a`
- `metadata_sidecar`: [a11oy-workcell-proof-coverage-hardened-desktop-2026-10-05.screenshot.json](a11oy-workcell-proof-coverage-hardened-desktop-2026-10-05.screenshot.json), SHA-256 `36d46e710893e6ab855ebff5012f65c81d60e56786a5eb00748fa6e6e0fd12c6`
- `workcell_id`: `A11OY-WORKCELL-PROOF-COVERAGE-20261002`
- `proof_level`: `4`
- `status`: `current`
- `notes`: Stable loaded DEMO fixture at the honest `INCOMPLETE` 8/17 baseline. Direct browser PNG from the source-bound run; no edit, crop, overlay, compositing, or synthetic generation. The filename follows the client date; `captured_at` preserves UTC.

### Hardened mobile capture

- `filename`: [a11oy-workcell-proof-coverage-hardened-mobile-2026-10-05.png](../docs/assets/screenshots/current/a11oy-workcell-proof-coverage-hardened-mobile-2026-10-05.png)
- `route`: `/a11oy/workcells/wc-001/replay`
- `surface`: A11oy Workcell Proof Coverage Inspector
- `capture_date`: `2026-10-06`
- `captured_at`: `2026-10-06T03:28:06.069Z`
- `captured_by`: `Codex-PixelProof`
- `capture_environment`: `local-exact-head`
- `source_revision`: `b758bcfbc177236876c524e27cb2e765c87e00d7`
- `workflow_run_or_command`: `SOURCE_REVISION=b758bcfbc177236876c524e27cb2e765c87e00d7 SOURCE_TREE_SHA=ec9eb4859a3d4d97eb11f062a8cc3b52c42b0461 SOURCE_REF=work SOURCE_REPOSITORY=szl-holdings/platform CAPTURE_ENVIRONMENT=local-exact-head RUN_IDENTITY=codex-cloud-local-b758bcfbc-source-bound-capture CAPTURED_BY=Codex-PixelProof PLAYWRIGHT_CHROMIUM_PATH=/usr/bin/chromium node scripts/qa/capture-series-a-product-matrix-proof.mjs`
- `viewport`: `390x900`
- `artifact_sha256`: `a462d2ed21900c0ad2751578782982448e2af6b0c13a67f5fa1ca35420b5b245`
- `metadata_sidecar`: [a11oy-workcell-proof-coverage-hardened-mobile-2026-10-05.screenshot.json](a11oy-workcell-proof-coverage-hardened-mobile-2026-10-05.screenshot.json), SHA-256 `e41a762181bc7eda58f9bd4062b9fe4154b1562ccd23a4e4883556a26db619a2`
- `workcell_id`: `A11OY-WORKCELL-PROOF-COVERAGE-20261002`
- `proof_level`: `4`
- `status`: `current`
- `notes`: Stable loaded narrow DEMO fixture at the honest `INCOMPLETE` 8/17 baseline with no horizontal overflow. Direct browser PNG from the source-bound run; no edit, crop, overlay, compositing, or synthetic generation. The filename follows the client date; `captured_at` preserves UTC.

This evidence binds local presentation and deterministic browser interactions
to the recorded source, tree, and served bytes. It does not prove hosted
deployment, external execution, durable storage, operator identity,
cryptographic signature verification, external attestation, or production
readiness. The `2026-10-05` catalog date follows the client timezone; the
timestamps above preserve the actual UTC capture instants.

## Carlota Jo PR #892 substrate workflow panel — 2026-10-05

These historical captures show the running Carlota Jo UI in GitHub Actions Chromium with intercepted synthetic workflow responses. They qualify rendered result states and repeated Run reset only. They do not establish provider inference, live backend execution, runtime persistence, human approval, cryptographic evidence signatures, or estate production readiness. A11oy remains an active prototype and investor demo.

The original PNG bytes and source sidecars are retained unchanged. The `.png` extension preserves the actual captured format. All eight captures came from [E2E workflow run 37309171751](https://github.com/szl-holdings/platform/actions/runs/37309171751), artifact `11345077223`, at the exact source revision recorded below. GitHub's synthetic PR test merge `42e97fbc92447555cd700389006d0986e613e885` has tree `f329da317191745a95e7ae8498f2541bb634c161`, identical to candidate `a8a5fd7322854e7f9b18b635ccc0453ca3f71f92`. That generated test merge is capture provenance only; it is not an authored commit signature, DCO attestation, approval, or merge to protected main. Sidecars retain `candidateTree: null` from the shallow checkout; tree equality was subsequently verified through GitHub Git objects. The 2026-10-06 review repair changes the panel, parser and browser spec. These captures retain their original identity and bytes but are superseded for current-source qualification; fresh affected-state captures are recorded in the 2026-10-06 review section below.

### cancelled

- filename: [`carlota-jo-substrate-cancelled-2026-10-05.png`](../docs/assets/screenshots/current/carlota-jo-substrate-cancelled-2026-10-05.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-05T12:24:51.834Z`
- captured_by: GitHub Actions / Codex Carlota panel qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `42e97fbc92447555cd700389006d0986e613e885`
- workflow_run_or_command: [`37309171751`](https://github.com/szl-holdings/platform/actions/runs/37309171751), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `bf3f336588c0916bbb885ab3736f98d31235158956c3fd8ce94d1e87f296dd3d`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: Synthetic cancelled result remains CANCELLED.
- sidecar: [`carlota-jo-substrate-cancelled-2026-10-05.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-cancelled-2026-10-05.screenshot.json)

### dry-run-pending

- filename: [`carlota-jo-substrate-dry-run-pending-2026-10-05.png`](../docs/assets/screenshots/current/carlota-jo-substrate-dry-run-pending-2026-10-05.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-05T12:24:47.710Z`
- captured_by: GitHub Actions / Codex Carlota panel qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `42e97fbc92447555cd700389006d0986e613e885`
- workflow_run_or_command: [`37309171751`](https://github.com/szl-holdings/platform/actions/runs/37309171751), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `381a81d0babb8e73eded1e7ce4068fb57e1c2210a97a0763a8ed9faebe199fac`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: Engine-shaped low-confidence dry-run remains DEMO / PENDING APPROVAL with human review required; no claim that an explicit ApprovalGate was reached.
- sidecar: [`carlota-jo-substrate-dry-run-pending-2026-10-05.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-dry-run-pending-2026-10-05.screenshot.json)

### failed

- filename: [`carlota-jo-substrate-failed-2026-10-05.png`](../docs/assets/screenshots/current/carlota-jo-substrate-failed-2026-10-05.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-05T12:24:50.456Z`
- captured_by: GitHub Actions / Codex Carlota panel qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `42e97fbc92447555cd700389006d0986e613e885`
- workflow_run_or_command: [`37309171751`](https://github.com/szl-holdings/platform/actions/runs/37309171751), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `e029bc516d388d0fe700b2f37294f5a202cd89053ba1d0291ccbb21d62cd2d58`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: HTTP 200 carrying a failed run is shown as FAILED with the supplied run error.
- sidecar: [`carlota-jo-substrate-failed-2026-10-05.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-failed-2026-10-05.screenshot.json)

### live-completed

- filename: [`carlota-jo-substrate-live-completed-2026-10-05.png`](../docs/assets/screenshots/current/carlota-jo-substrate-live-completed-2026-10-05.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-05T12:24:49.114Z`
- captured_by: GitHub Actions / Codex Carlota panel qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `42e97fbc92447555cd700389006d0986e613e885`
- workflow_run_or_command: [`37309171751`](https://github.com/szl-holdings/platform/actions/runs/37309171751), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `d10dafaf270f5e7ae651c2195138d2cbd2d0edc05367b4b1b6c88463c75d82d0`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: Synthetic live-mode completed response is shown as COMPLETED; absent confidence remains Not reported and no SLA or signature claim is displayed. The fixture mode does not prove live execution.
- sidecar: [`carlota-jo-substrate-live-completed-2026-10-05.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-live-completed-2026-10-05.screenshot.json)

### mode-mismatch

- filename: [`carlota-jo-substrate-mode-mismatch-2026-10-05.png`](../docs/assets/screenshots/current/carlota-jo-substrate-mode-mismatch-2026-10-05.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-05T12:24:54.586Z`
- captured_by: GitHub Actions / Codex Carlota panel qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `42e97fbc92447555cd700389006d0986e613e885`
- workflow_run_or_command: [`37309171751`](https://github.com/szl-holdings/platform/actions/runs/37309171751), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `f9458788e6dd5c136cd28b81302e59004df845cac40579b3a526e2667e1e16ab`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: Returned mode inconsistent with the request is shown as UNKNOWN and cannot prove completion.
- sidecar: [`carlota-jo-substrate-mode-mismatch-2026-10-05.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-mode-mismatch-2026-10-05.screenshot.json)

### repeated-dry-run

- filename: [`carlota-jo-substrate-repeated-dry-run-2026-10-05.png`](../docs/assets/screenshots/current/carlota-jo-substrate-repeated-dry-run-2026-10-05.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-05T12:24:55.910Z`
- captured_by: GitHub Actions / Codex Carlota panel qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `42e97fbc92447555cd700389006d0986e613e885`
- workflow_run_or_command: [`37309171751`](https://github.com/szl-holdings/platform/actions/runs/37309171751), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `96f582b83aaa38c2ed6151ae8bea2c520d6200cee55852701e076cb63c80d670`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: First synthetic response in repeated Run scenario is DEMO / DRY-RUN COMPLETE.
- sidecar: [`carlota-jo-substrate-repeated-dry-run-2026-10-05.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-repeated-dry-run-2026-10-05.screenshot.json)

### repeated-live

- filename: [`carlota-jo-substrate-repeated-live-2026-10-05.png`](../docs/assets/screenshots/current/carlota-jo-substrate-repeated-live-2026-10-05.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-05T12:24:56.124Z`
- captured_by: GitHub Actions / Codex Carlota panel qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `42e97fbc92447555cd700389006d0986e613e885`
- workflow_run_or_command: [`37309171751`](https://github.com/szl-holdings/platform/actions/runs/37309171751), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `6ac07ed2aa21479de65ec3b27a69ac83ae6456452aaaf713ac3427fe0334c5bb`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: Second synthetic response replaces the first result, shows its live mode and missing confidence, and removes the prior dry-run result.
- sidecar: [`carlota-jo-substrate-repeated-live-2026-10-05.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-repeated-live-2026-10-05.screenshot.json)

### unrecognised

- filename: [`carlota-jo-substrate-unrecognised-2026-10-05.png`](../docs/assets/screenshots/current/carlota-jo-substrate-unrecognised-2026-10-05.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-05T12:24:53.220Z`
- captured_by: GitHub Actions / Codex Carlota panel qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `42e97fbc92447555cd700389006d0986e613e885`
- workflow_run_or_command: [`37309171751`](https://github.com/szl-holdings/platform/actions/runs/37309171751), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `435fd0e1c5c89dbe80e844a2ff0de77ce80e9695f46cc02530a92333325d878e`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: Unrecognised returned status is shown as UNKNOWN.
- sidecar: [`carlota-jo-substrate-unrecognised-2026-10-05.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-unrecognised-2026-10-05.screenshot.json)


## Carlota Jo PR #892 review regressions — 2026-10-06

Historical captures of the running application qualified only the two repaired result-presentation defects: controls for an observed running workflow and untraceable completion responses. Responses are intercepted fixtures; external and other API requests are blocked. All five new browser regressions and all 40 Carlota Chromium cases passed in [E2E workflow 37396696339](https://github.com/szl-holdings/platform/actions/runs/37396696339), artifact `11383655229` (ZIP SHA-256 `8b6ecf83a6a6bcc21710d53b4092e00a2d76a81b61269175f14573fd8756ae5b`). This evidence does not establish live backend/provider execution, human approval, evidence signatures, persistence, deployment or estate production readiness.

Capture checkout `b05227630f061298aa547341db914d16e16095c9` is GitHub's generated PR test merge, with tree `82d1ffb570422deeb46d365b69c6909a3ad74d87`, equal to candidate `8bbc1cb65d14f8f188aff2ba211d3a48002de62d`. Exact source/tree equality and three input-source hashes were verified separately; original sidecars preserve their shallow-checkout `candidateTree: null` values. The generated merge is capture provenance only, not authored signing, DCO or approval. Original PNG and sidecar bytes are retained unchanged. The later identity-less-running repair changes the parser and browser-spec bytes. These four records are superseded for current-source qualification; their original PNG and sidecar bytes remain unchanged.

### missing-identity-dry-run

- filename: [`carlota-jo-substrate-review-missing-identity-dry-run-2026-10-06.png`](../docs/assets/screenshots/current/carlota-jo-substrate-review-missing-identity-dry-run-2026-10-06.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-06T00:58:55.128Z`
- captured_by: GitHub Actions / Codex Carlota review qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `b05227630f061298aa547341db914d16e16095c9`
- workflow_run_or_command: [`37396696339`](https://github.com/szl-holdings/platform/actions/runs/37396696339), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `389661d69038c54ef66e7b1d3bd6e885311abb462c49ff4b57e47b1643e93293`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: A dry-run-complete/dry-run fixture with missing runId remains STATE UNVERIFIED; no demo completion badge is rendered.
- sidecar: [`carlota-jo-substrate-review-missing-identity-dry-run-2026-10-06.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-review-missing-identity-dry-run-2026-10-06.screenshot.json)

### missing-identity-live

- filename: [`carlota-jo-substrate-review-missing-identity-live-2026-10-06.png`](../docs/assets/screenshots/current/carlota-jo-substrate-review-missing-identity-live-2026-10-06.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-06T00:58:57.362Z`
- captured_by: GitHub Actions / Codex Carlota review qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `b05227630f061298aa547341db914d16e16095c9`
- workflow_run_or_command: [`37396696339`](https://github.com/szl-holdings/platform/actions/runs/37396696339), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `c716ac44e9f9e0189661c5f94a198f09486cf762ae30429e92259962e0532b61`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: A completed/live fixture with whitespace-only runId remains STATE UNVERIFIED; no completion badge is rendered.
- sidecar: [`carlota-jo-substrate-review-missing-identity-live-2026-10-06.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-review-missing-identity-live-2026-10-06.screenshot.json)

### running-dry-run

- filename: [`carlota-jo-substrate-review-running-dry-run-2026-10-06.png`](../docs/assets/screenshots/current/carlota-jo-substrate-review-running-dry-run-2026-10-06.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-06T00:58:53.993Z`
- captured_by: GitHub Actions / Codex Carlota review qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `b05227630f061298aa547341db914d16e16095c9`
- workflow_run_or_command: [`37396696339`](https://github.com/szl-holdings/platform/actions/runs/37396696339), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `32e7678d501c7666607bee3afce60605053e3601bc8d3ed1befae2ecc0b54a09`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: Returned dry-run running fixture keeps Run and mode disabled. Repeated native clicks produced only one intercepted submission. Dry-run mode is visible in selector and source footer.
- sidecar: [`carlota-jo-substrate-review-running-dry-run-2026-10-06.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-review-running-dry-run-2026-10-06.screenshot.json)

### running-live

- filename: [`carlota-jo-substrate-review-running-live-2026-10-06.png`](../docs/assets/screenshots/current/carlota-jo-substrate-review-running-live-2026-10-06.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-06T00:58:56.279Z`
- captured_by: GitHub Actions / Codex Carlota review qualification
- capture_environment: `github-actions`, hosted Chromium, intercepted synthetic workflow response; `HOSTED_SYNTHETIC_UI`
- source_revision: `b05227630f061298aa547341db914d16e16095c9`
- workflow_run_or_command: [`37396696339`](https://github.com/szl-holdings/platform/actions/runs/37396696339), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `45d80a869d1ff0740ab8a93ea1625775765276bf7aec3a125ec8c0e3220e6a99`
- workcell_id: `CARLOTA-SUBSTRATE-TRUTH-20261005` / PR [#892](https://github.com/szl-holdings/platform/pull/892)
- proof_level: `3` (synthetic UI result presentation only)
- status: `superseded`
- notes: Returned live-mode running fixture keeps Run and mode disabled. Repeated native clicks produced only one intercepted submission.
- sidecar: [`carlota-jo-substrate-review-running-live-2026-10-06.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-review-running-live-2026-10-06.screenshot.json)


## Carlota Jo protected review rollup #930 — 2026-10-13

Fresh captures of the running Carlota Jo application in GitHub Actions Chromium qualify synthetic UI presentation only. All 45 Carlota browser tests passed in [workflow run 38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), job 115456148103. Artifact 11837082436 has verified ZIP SHA-256 `6de6fd4ffac3cacd08f65ab0eb975a9e114b3fa96dc082b064600d959f3408e0`. All fourteen PNGs were visually inspected, and every screenshot and source-file hash was recomputed. No image or sidecar bytes were edited.

The capture revision `18d0547f60ac2f38f112b5504dac6a486ad046e5` is GitHub's synthetic test merge of protected main `fb4dd6d4a072f4e940daf76225211e14031082fd` and candidate `bdc428c862b618ac4eea04d331f7705d0d541cec`. GitHub Git objects independently establish that both capture and candidate have tree `9672fc7f45eea8dc55a59ea709afde8f644e1553`. Original sidecars retain `candidateTree: null` and `matchesCandidateTree: null` from the shallow checkout; the independent equality check does not alter that observation. The evidence-retention commit changes only this catalog and copied evidence files, retaining the captured UI, parser, browser spec, dependency and build-source bytes.

Requests use intercepted local synthetic responses; other API and external requests are blocked. The fixtures named live describe a requested mode and do not establish actual execution. This evidence does not establish provider inference, durable storage, human approval, authorization, signatures, a deployment, a product-domain response, or production readiness. The October 5/6 records above remain dated history and superseded.

### cancelled

- filename: [`carlota-jo-substrate-cancelled-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-cancelled-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:07:16.414Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `3af74dd6816054a0a4804463b5110656ebdd9f0f1ef73ed1b82231e0482fcc79`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `cancelled` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-cancelled-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-cancelled-2026-10-13.screenshot.json)

### dry-run-pending

- filename: [`carlota-jo-substrate-dry-run-pending-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-dry-run-pending-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:07:12.702Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `6faf6f2b6cb9115451a5dd225cc1958fdc48731f4a4292ae04c66c9ab48f003a`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `dry-run-pending` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-dry-run-pending-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-dry-run-pending-2026-10-13.screenshot.json)

### failed

- filename: [`carlota-jo-substrate-failed-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-failed-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:07:15.182Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `1a2394515eda7b4a8905d373a3d6e42af767ce4a21a971830f0775892f5e33e5`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `failed` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-failed-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-failed-2026-10-13.screenshot.json)

### live-completed

- filename: [`carlota-jo-substrate-live-completed-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-live-completed-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:07:13.933Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `d10dafaf270f5e7ae651c2195138d2cbd2d0edc05367b4b1b6c88463c75d82d0`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `live-completed` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-live-completed-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-live-completed-2026-10-13.screenshot.json)

### missing-identity-dry-run

- filename: [`carlota-jo-substrate-missing-identity-dry-run-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-missing-identity-dry-run-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:06:59.612Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `8253349dd9e49fc9a85f8a6b11f5cd440d08241c975831938496db9b38aa1bdf`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `missing-identity-dry-run` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-missing-identity-dry-run-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-missing-identity-dry-run-2026-10-13.screenshot.json)

### missing-identity-live

- filename: [`carlota-jo-substrate-missing-identity-live-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-missing-identity-live-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:07:04.415Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `a12050460d81716b77af9392176737d875244c06147d1c553f8c3818df3745e8`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `missing-identity-live` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-missing-identity-live-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-missing-identity-live-2026-10-13.screenshot.json)

### mode-mismatch

- filename: [`carlota-jo-substrate-mode-mismatch-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-mode-mismatch-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:07:18.815Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `65cc22913461f6f0f71a4be8c98a2fd33a7628a58f285a3d85ff5a26db5497d4`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `mode-mismatch` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-mode-mismatch-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-mode-mismatch-2026-10-13.screenshot.json)

### repeated-dry-run

- filename: [`carlota-jo-substrate-repeated-dry-run-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-repeated-dry-run-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:07:20.035Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `67c758513e916547ef8a0811e1069701fcc076762dde9e19f72bc5210a74dabe`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `repeated-dry-run` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-repeated-dry-run-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-repeated-dry-run-2026-10-13.screenshot.json)

### repeated-live

- filename: [`carlota-jo-substrate-repeated-live-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-repeated-live-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:07:20.262Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `6ac07ed2aa21479de65ec3b27a69ac83ae6456452aaaf713ac3427fe0334c5bb`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `repeated-live` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-repeated-live-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-repeated-live-2026-10-13.screenshot.json)

### running-dry-run

- filename: [`carlota-jo-substrate-running-dry-run-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-running-dry-run-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:06:55.427Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `986e7a9c8cfda9d8a682a9a488127d36c7d3d1a97903bc439f1db4d5d25d04ea`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `running-dry-run` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-running-dry-run-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-running-dry-run-2026-10-13.screenshot.json)

### running-live

- filename: [`carlota-jo-substrate-running-live-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-running-live-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:07:00.896Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `9e7e5003783c0c029ab8c3455ce98697ae29f45cd80d6733d729e38ec30bc04e`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `running-live` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-running-live-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-running-live-2026-10-13.screenshot.json)

### running-missing-identity-dry-run

- filename: [`carlota-jo-substrate-running-missing-identity-dry-run-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-running-missing-identity-dry-run-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:06:57.630Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `ddb3b1af17d0a995dce54aa134825282c4a8a91ced738a549da8e5d8275303fe`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `running-missing-identity-dry-run` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-running-missing-identity-dry-run-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-running-missing-identity-dry-run-2026-10-13.screenshot.json)

### running-missing-identity-live

- filename: [`carlota-jo-substrate-running-missing-identity-live-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-running-missing-identity-live-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:07:03.183Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `de68068b09d24489540b042e2a3f4ae5fb4b8013999527da88fb70d780933246`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `running-missing-identity-live` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-running-missing-identity-live-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-running-missing-identity-live-2026-10-13.screenshot.json)

### unrecognised

- filename: [`carlota-jo-substrate-unrecognised-2026-10-13.png`](../docs/assets/screenshots/current/carlota-jo-substrate-unrecognised-2026-10-13.png)
- route: `/governed-cockpit` (local CI build, `http://localhost:3004`)
- surface: Carlota Jo governed cockpit / White-Glove Task Routing panel
- capture_date: `2026-10-13T18:07:17.633Z`
- captured_by: GitHub Actions / Codex review
- capture_environment: `github-actions`, hosted Chromium; `HOSTED_SYNTHETIC_UI`
- source_revision: `18d0547f60ac2f38f112b5504dac6a486ad046e5`
- workflow_run_or_command: [38443601035](https://github.com/szl-holdings/platform/actions/runs/38443601035), `pnpm exec playwright test tests/e2e/carlota-jo.spec.ts --project=chromium --reporter=list`
- viewport: `1280 x 720`; panel locator capture
- artifact_sha256: `ab9e91a939a340a9c24259a6b114573094a48d3ae2c7fff6aebd3e97d354c5cf`
- workcell_id: `PLATFORM-REVIEW-930-20261013` / PR [#930](https://github.com/szl-holdings/platform/pull/930)
- proof_level: `3` (synthetic UI result presentation only)
- status: `current`
- notes: Bound synthetic `unrecognised` presentation; corresponding assertions passed. No live execution or production qualification.
- sidecar: [`carlota-jo-substrate-unrecognised-2026-10-13.screenshot.json`](../docs/assets/screenshots/current/carlota-jo-substrate-unrecognised-2026-10-13.screenshot.json)

## 2026-10-13 security claim boundaries — PR #882

Every row below is an unedited live PNG with its original byte-bound sidecar. Shared metadata applies to each row:

- captured_by: GitHub Actions / Codex and independent visual peer
- capture_environment: `github-actions`, hosted Chromium, supplemental localhost source-presentation evidence
- source_revision: `b7395c21efe499ed0045e7a11c49490bea0a062f`
- source_tree: `d8ffd29ba0128fcd8092fbdfbb8eed038ac241e7`, independently equal to candidate `405dc195373746ea856d423ef475f4dd88c8cff3`
- workflow_run_or_command: [38459759355](https://github.com/szl-holdings/platform/actions/runs/38459759355), `pnpm exec playwright test tests/e2e/a11oy.spec.ts tests/e2e/a11oy-cyber-boundaries.spec.ts --project=chromium --reporter=list`
- artifact: `11844483448`, ZIP SHA-256 `001870a335137dcbd7187a0e6476ade90fe73b0c3fa9a911561111f598bf1131`
- workcell_id: `WC-PLATFORM-SECURITY-20261013` / PR [#882](https://github.com/szl-holdings/platform/pull/882)
- proof_level: `4` for source-presentation and claim-boundary evidence only; no release or deployed-runtime qualification
- status: `current`
- notes: Three modeled workflow selections and both preserved publication holds across five viewports. All 25 cases passed without retries, page/console errors or unexpected requests. Every served response matched the witnessed build; status labels remain unbroken and pages do not overflow horizontally. Native E2E uses `/`, not the deployed `/a11oy/` base. Dormant legacy page implementations are not claimed rendered. Original October source observations remain historical. The canonical screenshot controller is unchanged and is not claimed to admit these supplemental captures.
- receipt: [A11OY_SECURITY_BROWSER_RECEIPT_2026-10-13.json](A11OY_SECURITY_BROWSER_RECEIPT_2026-10-13.json)

| Filename / sidecar | Route and surface | Viewport | Capture date (UTC) | PNG SHA-256 |
| --- | --- | --- | --- | --- |
| [a11oy-boundary-cyber-resilience-hold-portrait-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-cyber-resilience-hold-portrait-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-cyber-resilience-hold-portrait-2026-10-13.screenshot.json) | `/cyber-resilience` — Preserved publication hold | 768 × 1024 (portrait) | `2026-10-13T20:06:13.590Z` | `8cc6c54a435ac8a249423d117aacead992c0c462963663aeafca52352d6fd5ad` |
| [a11oy-boundary-cyber-resilience-hold-full-hd-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-cyber-resilience-hold-full-hd-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-cyber-resilience-hold-full-hd-2026-10-13.screenshot.json) | `/cyber-resilience` — Preserved publication hold | 1920 × 1080 (full-hd) | `2026-10-13T20:06:15.547Z` | `3a1ab6c279d199cde8e94bdf65e6fe4ba955625b68312717ed50154baa543511` |
| [a11oy-boundary-cyber-resilience-hold-phone-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-cyber-resilience-hold-phone-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-cyber-resilience-hold-phone-2026-10-13.screenshot.json) | `/cyber-resilience` — Preserved publication hold | 390 × 844 (phone) | `2026-10-13T20:06:12.647Z` | `cb7978246d84432732e26e3adc6d37f20e239abab302b542dd480b408ecfdefc` |
| [a11oy-boundary-cyber-resilience-hold-desktop-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-cyber-resilience-hold-desktop-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-cyber-resilience-hold-desktop-2026-10-13.screenshot.json) | `/cyber-resilience` — Preserved publication hold | 1440 × 1100 (desktop) | `2026-10-13T20:06:14.555Z` | `a6c9db46533194966cb14cf3e4d1624fab93bb4ba66170428c4ba4b574c7c7fe` |
| [a11oy-boundary-cyber-resilience-hold-ultrawide-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-cyber-resilience-hold-ultrawide-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-cyber-resilience-hold-ultrawide-2026-10-13.screenshot.json) | `/cyber-resilience` — Preserved publication hold | 2560 × 1440 (ultrawide) | `2026-10-13T20:06:16.594Z` | `0185e27d3aff5d08215016d926d6db1b631aba4479f81b8740cb825766817245` |
| [a11oy-boundary-security-compliance-hold-desktop-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-security-compliance-hold-desktop-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-security-compliance-hold-desktop-2026-10-13.screenshot.json) | `/security-compliance` — Preserved publication hold | 1440 × 1100 (desktop) | `2026-10-13T20:06:19.503Z` | `99bc50744dffefce2e9cc30da6d5366cc803cdfc67590d9f6418fa53bbb1036f` |
| [a11oy-boundary-security-compliance-hold-full-hd-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-security-compliance-hold-full-hd-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-security-compliance-hold-full-hd-2026-10-13.screenshot.json) | `/security-compliance` — Preserved publication hold | 1920 × 1080 (full-hd) | `2026-10-13T20:06:20.514Z` | `f7fcae1887e383ef72c8951eeda56c43d9d6ef8cce0e2660ee3332bff2934cf5` |
| [a11oy-boundary-security-compliance-hold-portrait-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-security-compliance-hold-portrait-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-security-compliance-hold-portrait-2026-10-13.screenshot.json) | `/security-compliance` — Preserved publication hold | 768 × 1024 (portrait) | `2026-10-13T20:06:18.522Z` | `1c4a03de64ece68d88ae1ace6ff9b684da654844f169fbd9378fa1070373ac5d` |
| [a11oy-boundary-security-compliance-hold-phone-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-security-compliance-hold-phone-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-security-compliance-hold-phone-2026-10-13.screenshot.json) | `/security-compliance` — Preserved publication hold | 390 × 844 (phone) | `2026-10-13T20:06:17.581Z` | `4ed577d0e3334de786e985539a52990854f4a6ff455cace4db2a4327353577a2` |
| [a11oy-boundary-security-compliance-hold-ultrawide-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-security-compliance-hold-ultrawide-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-security-compliance-hold-ultrawide-2026-10-13.screenshot.json) | `/security-compliance` — Preserved publication hold | 2560 × 1440 (ultrawide) | `2026-10-13T20:06:21.555Z` | `2d7f7126d49008880b37b268039422137ffbcfd2d0e2b2a616f94a156e22c908` |
| [a11oy-boundary-workflow-1-phone-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-1-phone-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-1-phone-2026-10-13.screenshot.json) | `/security-agents` — Alert Triage Agent | 390 × 844 (phone) | `2026-10-13T20:05:55.832Z` | `9b450b5d9eab79b63190aa87a33d95bc885dc6c682968fb541fe08b05df8ae71` |
| [a11oy-boundary-workflow-1-desktop-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-1-desktop-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-1-desktop-2026-10-13.screenshot.json) | `/security-agents` — Alert Triage Agent | 1440 × 1100 (desktop) | `2026-10-13T20:05:58.081Z` | `79b09b167026ed33ef8f3292018ebbb0febeb80e3f2415c708551f25313db1b8` |
| [a11oy-boundary-workflow-3-portrait-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-3-portrait-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-3-portrait-2026-10-13.screenshot.json) | `/security-agents` — Threat Analysis Agent | 768 × 1024 (portrait) | `2026-10-13T20:06:08.225Z` | `387e1bcbd655c6e62c2872df63da4fab537fbdd7884efcecd83a42f77b1c926c` |
| [a11oy-boundary-workflow-1-portrait-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-1-portrait-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-1-portrait-2026-10-13.screenshot.json) | `/security-agents` — Alert Triage Agent | 768 × 1024 (portrait) | `2026-10-13T20:05:56.960Z` | `731cf4c852da9b0314a9c57c8d8e11a1c902038077bea07892b965376c17450d` |
| [a11oy-boundary-workflow-3-full-hd-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-3-full-hd-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-3-full-hd-2026-10-13.screenshot.json) | `/security-agents` — Threat Analysis Agent | 1920 × 1080 (full-hd) | `2026-10-13T20:06:10.422Z` | `b425bfe2eac9a4e85e70e77779461f5a51728ce7af9ac96de0988dfff2bfdc11` |
| [a11oy-boundary-workflow-2-full-hd-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-2-full-hd-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-2-full-hd-2026-10-13.screenshot.json) | `/security-agents` — Detection Engineering Agent | 1920 × 1080 (full-hd) | `2026-10-13T20:06:04.863Z` | `10d1fdbaac945399d54d0e63df214c8049c886407b27769404020ccb0861e5d4` |
| [a11oy-boundary-workflow-1-ultrawide-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-1-ultrawide-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-1-ultrawide-2026-10-13.screenshot.json) | `/security-agents` — Alert Triage Agent | 2560 × 1440 (ultrawide) | `2026-10-13T20:06:00.430Z` | `0c1620706ea034b4f89cff415e3d564a9a63595042c409806c89f2f94c003628` |
| [a11oy-boundary-workflow-2-ultrawide-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-2-ultrawide-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-2-ultrawide-2026-10-13.screenshot.json) | `/security-agents` — Detection Engineering Agent | 2560 × 1440 (ultrawide) | `2026-10-13T20:06:06.036Z` | `a01051c53c65f0c965fc52a0889d1a832c11926208f703da65840e4f7fb70567` |
| [a11oy-boundary-workflow-2-phone-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-2-phone-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-2-phone-2026-10-13.screenshot.json) | `/security-agents` — Detection Engineering Agent | 390 × 844 (phone) | `2026-10-13T20:06:01.562Z` | `986a9a583811dc83f0bf9ad0111b95bc09e0294794a52b62c1b929747833d39f` |
| [a11oy-boundary-workflow-3-desktop-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-3-desktop-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-3-desktop-2026-10-13.screenshot.json) | `/security-agents` — Threat Analysis Agent | 1440 × 1100 (desktop) | `2026-10-13T20:06:09.294Z` | `8dee2678b94ba7b85a9f7023c66837709f829e393bc4e2f950d5d2b2c7bf2ef7` |
| [a11oy-boundary-workflow-2-desktop-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-2-desktop-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-2-desktop-2026-10-13.screenshot.json) | `/security-agents` — Detection Engineering Agent | 1440 × 1100 (desktop) | `2026-10-13T20:06:03.716Z` | `85470a0b571f9fc95a0e2c1926c56bbb90665bee18bb790cf7d53b4e0454b7e4` |
| [a11oy-boundary-workflow-3-phone-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-3-phone-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-3-phone-2026-10-13.screenshot.json) | `/security-agents` — Threat Analysis Agent | 390 × 844 (phone) | `2026-10-13T20:06:07.158Z` | `17a4100056746ae47fe08d0fab60ccca6f41fd024f59f495abcb35944e687c80` |
| [a11oy-boundary-workflow-3-ultrawide-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-3-ultrawide-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-3-ultrawide-2026-10-13.screenshot.json) | `/security-agents` — Threat Analysis Agent | 2560 × 1440 (ultrawide) | `2026-10-13T20:06:11.629Z` | `60d30f61c7869a5988697b7e6dbcd68a8985c06c1ed77ea7b89c75c6f75afce5` |
| [a11oy-boundary-workflow-2-portrait-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-2-portrait-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-2-portrait-2026-10-13.screenshot.json) | `/security-agents` — Detection Engineering Agent | 768 × 1024 (portrait) | `2026-10-13T20:06:02.623Z` | `4c66c6e74cf1f36a7776236b7c12d3e4127da5d8a745f06ba60503e00a2aaacf` |
| [a11oy-boundary-workflow-1-full-hd-2026-10-13.png](../docs/assets/screenshots/current/a11oy-boundary-workflow-1-full-hd-2026-10-13.png) · [sidecar](../docs/assets/screenshots/current/a11oy-boundary-workflow-1-full-hd-2026-10-13.screenshot.json) | `/security-agents` — Alert Triage Agent | 1920 × 1080 (full-hd) | `2026-10-13T20:05:59.229Z` | `2d87b92f7c03a1c8a7edc118c81a2f6dea26e9c9dba4f24f3699db6b13d6a752` |


## 2026-11-17 retained dashboard evidence-state correction

This append-only entry is the corrected successor for the retained Now Board and Command Surface modules. Earlier images and catalog entries remain intact. This local UI contract evidence does not expand the public candidate or establish live backend/deployment proof.

- source_revision: `a4cc449fb59cd2b829830b8444d1c0ed76ba2f86`
- capture_environment: `local-exact-head`, Windows, Node `v24.19.0`, Playwright `1.60.0`, Chromium Headless Shell `148.0.7778.96`
- workflow_run_or_command: `pnpm --filter @workspace/a11oy test:dashboard-evidence:browser --capture`
- captured_by: `live_verification`
- workcell_id: `dashboard-evidence-states-20261116`
- proof_level: `UI_CONTRACT_TEST_ONLY`
- status: `current` for this retained-source contract
- proof_packet: [A11OY_DASHBOARD_EVIDENCE_STATES_20261117.md](A11OY_DASHBOARD_EVIDENCE_STATES_20261117.md)
- manifest: [dashboard-evidence-capture-20261116.json](dashboard-evidence-capture-20261116.json)
- notes: Actual pages/provider/hooks with Playwright-controlled loopback query responses. The harness visibly labels controlled fixtures and deployment BLOCKED. Independent query states, zero/empty values, local-only explicit DEMO choices and mobile bounds were checked. All four final captures were visually reviewed. No live backend, authority, provider execution, publication, durable receipt or operational-readiness claim follows from these images.

- **a11oy-now-evidence-empty-2026-11-17.png**
  - route: `http://127.0.0.1:4137/__dashboard-review?page=now&scenario=empty`
  - surface/scenario: Now Board / empty
  - capture_date: `2026-11-17T00:27:27.449Z`
  - viewport: `1440 × 1000` (full-page PNG)
  - artifact_sha256: `cec0a4988dc6c26ac880a978983b95cfb8a3db5d3a1ee46883963cce2b20a6ce`
  - sidecar: [a11oy-now-evidence-empty-2026-11-17.json](../docs/assets/screenshots/current/a11oy-now-evidence-empty-2026-11-17.json)

- **a11oy-now-evidence-mixed-2026-11-17.png**
  - route: `http://127.0.0.1:4137/__dashboard-review?page=now&scenario=mixed`
  - surface/scenario: Now Board / mixed
  - capture_date: `2026-11-17T00:27:27.999Z`
  - viewport: `390 × 844` (full-page PNG)
  - artifact_sha256: `2fc563a9addd595aa93348f609218e57cfae3257fd91cd0d3ad34f89c1d0e9d9`
  - sidecar: [a11oy-now-evidence-mixed-2026-11-17.json](../docs/assets/screenshots/current/a11oy-now-evidence-mixed-2026-11-17.json)

- **a11oy-command-evidence-mixed-2026-11-17.png**
  - route: `http://127.0.0.1:4137/__dashboard-review?page=command&scenario=mixed`
  - surface/scenario: Command Surface / mixed
  - capture_date: `2026-11-17T00:27:28.537Z`
  - viewport: `1440 × 1000` (full-page PNG)
  - artifact_sha256: `bf948f5fbb1e3870c2ffcf2da0c8fcf9a688265c6cd0021e59930d4e937aab6a`
  - sidecar: [a11oy-command-evidence-mixed-2026-11-17.json](../docs/assets/screenshots/current/a11oy-command-evidence-mixed-2026-11-17.json)

- **a11oy-command-evidence-demo-2026-11-17.png**
  - route: `http://127.0.0.1:4137/__dashboard-review?page=command&scenario=demo`
  - surface/scenario: Command Surface / demo
  - capture_date: `2026-11-17T00:27:29.195Z`
  - viewport: `390 × 844` (full-page PNG)
  - artifact_sha256: `1bedcc40e783946e365b37281a5363f428eafb072b38cc36b4169a7f06611aab`
  - sidecar: [a11oy-command-evidence-demo-2026-11-17.json](../docs/assets/screenshots/current/a11oy-command-evidence-demo-2026-11-17.json)

### 2026-11-17 dashboard CI correction successor

Source revision: `3b3dfa63251f77552906ea7b7f7c46ab5c8cef64`. These are retained review modules with controlled loopback query fixtures; public-candidate exclusion and deployment BLOCKED remain. Earlier a4cc images, sidecars and manifest are retained unchanged.

Command: `pnpm --filter @workspace/a11oy test:dashboard-evidence:browser --capture`
Browser: Chromium Headless Shell `148.0.7778.96`.
Manifest: [dashboard-evidence-capture-3b3dfa63251f.json](dashboard-evidence-capture-3b3dfa63251f.json).
Proof: [dashboard evidence states](A11OY_DASHBOARD_EVIDENCE_STATES_20261117.md#ci-correction-and-current-proof-successor).

Normal Tab traversal reached both labeled mobile scroll regions, and ArrowRight scrolled each. These keyboard checks use no programmatic focus and are scoped to this browser.

- **a11oy-now-evidence-empty-2026-11-17-3b3dfa63251f.png**
  - route: `http://127.0.0.1:4137/__dashboard-review?page=now&scenario=empty`
  - source_revision: `3b3dfa63251f77552906ea7b7f7c46ab5c8cef64`
  - capture_date: `2026-11-17T00:49:53.157Z`
  - viewport: `1440 x 1000` (full-page PNG)
  - artifact_sha256: `cec0a4988dc6c26ac880a978983b95cfb8a3db5d3a1ee46883963cce2b20a6ce`
  - sidecar: [a11oy-now-evidence-empty-2026-11-17-3b3dfa63251f.json](../docs/assets/screenshots/current/a11oy-now-evidence-empty-2026-11-17-3b3dfa63251f.json)

- **a11oy-now-evidence-mixed-2026-11-17-3b3dfa63251f.png**
  - route: `http://127.0.0.1:4137/__dashboard-review?page=now&scenario=mixed`
  - source_revision: `3b3dfa63251f77552906ea7b7f7c46ab5c8cef64`
  - capture_date: `2026-11-17T00:49:53.666Z`
  - viewport: `390 x 844` (full-page PNG)
  - artifact_sha256: `2fc563a9addd595aa93348f609218e57cfae3257fd91cd0d3ad34f89c1d0e9d9`
  - sidecar: [a11oy-now-evidence-mixed-2026-11-17-3b3dfa63251f.json](../docs/assets/screenshots/current/a11oy-now-evidence-mixed-2026-11-17-3b3dfa63251f.json)

- **a11oy-command-evidence-mixed-2026-11-17-3b3dfa63251f.png**
  - route: `http://127.0.0.1:4137/__dashboard-review?page=command&scenario=mixed`
  - source_revision: `3b3dfa63251f77552906ea7b7f7c46ab5c8cef64`
  - capture_date: `2026-11-17T00:49:54.165Z`
  - viewport: `1440 x 1000` (full-page PNG)
  - artifact_sha256: `c5026583282f1347cd9cbda4f1b43288db16d4135161f567db9319880ab16fc0`
  - sidecar: [a11oy-command-evidence-mixed-2026-11-17-3b3dfa63251f.json](../docs/assets/screenshots/current/a11oy-command-evidence-mixed-2026-11-17-3b3dfa63251f.json)

- **a11oy-command-evidence-demo-2026-11-17-3b3dfa63251f.png**
  - route: `http://127.0.0.1:4137/__dashboard-review?page=command&scenario=demo`
  - source_revision: `3b3dfa63251f77552906ea7b7f7c46ab5c8cef64`
  - capture_date: `2026-11-17T00:49:54.971Z`
  - viewport: `390 x 844` (full-page PNG)
  - artifact_sha256: `1bedcc40e783946e365b37281a5363f428eafb072b38cc36b4169a7f06611aab`
  - sidecar: [a11oy-command-evidence-demo-2026-11-17-3b3dfa63251f.json](../docs/assets/screenshots/current/a11oy-command-evidence-demo-2026-11-17-3b3dfa63251f.json)


## Billing session rejection and recovery • 2026-12-28

Workcell stack-I1qg7yDs · Captured by Codex at `fea0f5e25aa7cff8337408a1644bf5ffd758297d`.

Isolated Linux remote, Node 24.24.0, Chrome 154.0.8037.92, Playwright 1.66.1, esbuild 0.28.1. Live mounted shared React components in a test frame. Intercepted HTTP fixtures and minimal shell CSS. The first account read receives HTTP 401. A user retry starts a fresh session and reads an empty snapshot. Each viewport observed two exchanges, two reads and zero page errors. No live billing or checkout. This verifies the shared client behavior only. Product shell appearance and authenticated staging remain separate.

[Capture metadata](../docs/assets/screenshots/current/billing-session-2026-12-28.json) · [Reproduction script](billing-session-capture-2026-12-28.cjs). From the repository root of the source revision, supply Playwright and esbuild through NODE_PATH and use Chrome at /usr/bin/google-chrome. Run `node - ../bill-proof-v50pg3t8 < audit/billing-session-capture-2026-12-28.cjs` with the script from this evidence commit and a fresh destination.

| Image | Route | Viewport | Captured UTC | SHA-256 |
|---|---|---|---|---|
| [billing-recovered-1280-2026-12-28.png](../docs/assets/screenshots/current/billing-recovered-1280-2026-12-28.png) | `https://fixture.test/billing` | 1280 × 830 | 2026-12-28T02:20:17.904Z | `08c357ae5757e7f6f96fd73fc57692bd373b3a88c4c9be404f118b89e1281a33` |
| [billing-recovered-390-2026-12-28.png](../docs/assets/screenshots/current/billing-recovered-390-2026-12-28.png) | `https://fixture.test/billing` | 390 × 830 | 2026-12-28T02:20:17.639Z | `af4beddc93a7152ca668445038b072e73bc1541258cff222c3ac3b8c116a18e7` |
| [billing-rejected-1280-2026-12-28.png](../docs/assets/screenshots/current/billing-rejected-1280-2026-12-28.png) | `https://fixture.test/billing` | 1280 × 830 | 2026-12-28T02:20:17.834Z | `c534738633367dc6a6bbb84c85dbded447b8af60d120651e7c26e847bec76c25` |
| [billing-rejected-390-2026-12-28.png](../docs/assets/screenshots/current/billing-rejected-390-2026-12-28.png) | `https://fixture.test/billing` | 390 × 830 | 2026-12-28T02:20:17.562Z | `10718b2fbfab49a462e6148e69622ab9e9d5ea7afdb379765eddaaf5732fb6b0` |
