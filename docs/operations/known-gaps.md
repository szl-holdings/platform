# SZL Holdings â€” Known Gaps Register (Security & Operations)

### AEF-POSTGRES-ADMISSION-20261126 - source gate repaired

- Status: source-level repair applied in `apps/alloy-embedding-api`.
- Production retrieval admission now requires a PostgreSQL connection URL and rejects SQLite, PGlite, malformed URLs, and the in-memory store. Explicit `pgvector` configuration has the same URL requirement.
- Focused regression coverage was added to `apps/alloy-embedding-api/src/__tests__/readiness.test.ts`.
- Remaining boundary: this does not prove database reachability, migration state, durable evidence-ledger storage, receipt publication, deployment identity, or production traffic. Cloud validation remains required.

### AEF-ARTIFACT-IDENTITY-20261126 - readiness gate repaired

- Status: source-level repair applied in `apps/alloy-embedding-api`.
- Production embedding readiness now requires the live inference response to return the admitted immutable model revision, SHA-256 artifact-set digest, and qualified promotion state in its execution receipt.
- Remaining boundary: this validates the runtime response contract only. It does not independently fetch or hash model bytes, datasets, kernels, Space builds, deployment images, or external receipt publications.

### AEF-ARTIFACT-IDENTITY-20261126 - source gate repaired

- Status: source-level repair applied in `apps/alloy-embedding-api`.
- Production readiness now requires the live embedding response to return the admitted immutable model revision, SHA-256 artifact-set digest, and `QUALIFIED` promotion state.
- Remaining boundary: source validation does not prove that the deployed model bytes, dataset, Space build, or deployment image match those declared values. Cloud artifact readback remains required.


### AGENTIC-PROBE-20261111 — candidate endpoint-liveness correction

- Status: source candidate; deployment and inference readiness remain unverified.
- The Agentic-GPU backend adapter counted HTTP errors as live, followed redirects,
  accepted a model listing after explicit engine-health failure, and could change
  a router-fallback selection into local-serving posture without reselection.
- Candidate repair requires direct 2xx probes, limits the vLLM models fallback
  to missing/unsupported health routes (404/405), and keeps router fallback false
  until explicit reselection. Integration failures now fail the module self-test.
- Nine stdlib tests exercise real loopback HTTP, fallback posture and failure
  propagation; the Tests workflow runs them on Python 3.11 and 3.12.
- Remaining boundary: legacy LAN/no-key endpoint configuration, authenticated
  production transport, actual inference, and box deployment are not established
  by these liveness tests. Root TypeScript checks require the repository toolchain;
  the local attempt is blocked by pnpm 11.25.0 versus required 10.26.1.
- Proof: `audit/AGENTIC-PROBE-20261111.md`.

**Last updated:** 2026-11-06 (staging deploy request headers; provider acceptance still blocked)
**Owner:** Engineering / DevOps  
**Audience:** Enterprise architects, Series A technical advisors, incoming VP Engineering

This document is the canonical reference for known security, quality, and compliance gaps in the SZL Holdings platform. It consolidates findings from the internal risk register, the April 2026 hardening sprint, and the secrets remediation audit.

> **Freshness boundary for rev 36:** rev 36 adds only candidate local source
> boundaries recorded below; it does not re-observe any external
> state. It carries forward the four narrow, dated receipts scoped in rev 34:
> GitHub repository metadata, the Platform repository ruleset, the Hugging Face
> public-catalog snapshot, and bounded domain homepage transactions. Each
> receipt establishes only its recorded transaction at its
> `observed_at`/`observedAt` time. It does not make
> any wider repository, deployment, model, dataset, Space, DNS, certificate, or
> route state fresh. Unless a later section names one of those current receipts,
> dated external results below are **RETAINED HISTORY**, not present-tense
> status. Unobserved estate state remains **UNKNOWN / HOLD** under the
> [2026-10-05 prepublish audit](../../audit/SZL_ESTATE_PREPUBLISH_AUDIT_2026-10-05.md).

> **Current backend-topology boundary:** `artifacts/api-server` is a historical
> compatibility stub with only a narrow export and a typecheck script. Startable
> Express implementations currently present in source are
> `apps/alloy-runtime-api`, `apps/alloy-embedding-api`, and
> `apps/alloy-ingestion-orchestrator`; additional TypeScript and Python services
> exist under `services/*`, `workers/*`, and `apps/*`. Source presence does not
> establish deployment, provider, production authority, or customer-data use.
> Older dated entries below that name a large `artifacts/api-server` route tree
> describe their historical source state, not the current stub.

### HATUN-CHAIN-GATE-20261102 â€” candidate pre-execution integrity gate

The non-canonical Hatun MCP copy previously verified its in-memory Khipu chain
only after awaiting the backend and hard-coded `chain_verified=true` on every
new receipt. A corrupt pre-existing chain could therefore coexist with an
already executed backend side effect and a falsely positive receipt field. The
scoped candidate verifies before every backend call, declines with `T01`, closes
the unawaited coroutine, derives the receipt field from the actual pre-append
state, and binds that field into the receipt hash. Focused local regressions pass
3/3.

This is a source repair in the Platform repository's explicitly non-canonical
copy. It does not modify or verify the separate canonical `hatun-mcp` repository,
prove deployment, add durable persistence, provide an independent witness, or
resolve the package's missing declared MCP SDK dependency. Those boundaries
remain **UNKNOWN / HOLD**. See the
[scoped proof packet](../../audit/PLATFORM_HATUN_CHAIN_GATE_20261102.md).
### PLATFORM-EVIDENCE-20261101 â€” current bounded CI observations

At main `a465a0aa182f5eb88bdf3131372ca7a9b8199e87`,
[Security Audit 41357376251](https://github.com/szl-holdings/platform/actions/runs/41357376251)
passed all four component jobs and its blocking gate. Its generated report
records 0 Critical, 0 High, 16 Moderate and 1 Low finding. The license report
records 1,525 unique pairs and no blocking violations. The committed SBOM is
already byte-identical to this run's 1,806-component inventory. The refreshed
reports and security-posture dependency section retain this source/run boundary.

The wake-receipt job `125001090205` in
[warm-flagships 41357560888](https://github.com/szl-holdings/platform/actions/runs/41357560888)
returned HTTP 200 and passed the response contract. This supersedes the earlier
404 observation for that transaction only; it is not an independent durability,
signature, source/runtime identity, or whole-estate readiness attestation.

Staging remains BLOCKED: job `125000246618` in
[run 41357376270](https://github.com/szl-holdings/platform/actions/runs/41357376270)
passed configuration presence but received Replit HTTP 403. The cause of the
provider rejection remains unverified; the deployment owner must establish
the supported API and credential/target authorization before another attempt.

Fleet publication remains BLOCKED: the latest sampled security, reliability
and observability runs (`41356749350`, `41355447822`, `41353283038`) used
`4dadb116cbafc8dbde9ffc9df183db2205dc73ca`, received an empty
`KHIPU_SIGNING_KEY_B64`, and rejected unsigned receipts. Security's Hugging Face
identity/access/write preflight passed. The authorized fleet seed must be bound
through the approved secret manager, then signed publication and independent
readback must be verified. These sampled runs predate the receipt-artifact
retention repair merged as #988; they do not test that repair on current main.

See the [scoped proof packet](../../audit/PLATFORM_SECURITY_EVIDENCE_2026-11-01.md)
for artifact hashes and local validation limits. This entry refreshes only the
observations named above; other historical entries remain historical.
### AEF-EVALS-OFFLINE-20261102 â€” default real-vector download closed in source

The candidate AEF evaluation suite no longer loads the local CPU backend or
attempts an ONNX model fetch during the default package test command. Real-vector
evaluation requires literal `AEF_EVALS_REQUIRE_REAL=1`; an opted-in model error
fails the run instead of becoming a successful skip. A loader-injection
regression proves that missing, false-like, or padded values do not import the
backend. This is a source and test-runner boundary only. It does not qualify the
model artifacts, retrieval quality, provider availability, deployment, or GPU
runtime. Exact-head hosted checks and protected review remain separate gates.

### STRIPE-WEBHOOK-VERIFY-20261102 â€” candidate verifier fail-closed repair

`StripeAdapter.verifyWebhookPayload` previously returned `verified: true` for
any parseable JSON when the outbound Stripe API key or webhook secret was
absent. Candidate source now treats a missing or blank webhook secret and a
missing signature as verification failures. It authenticates the exact body
bytes before parsing an event, requires one canonical safe-integer timestamp
inside the existing five-minute window, rejects malformed digest encodings,
and preserves multiple `v1` signatures used during secret rotation. Webhook
verification remains independent of the outbound API key.

The focused security regressions reproduce the original fail-open behavior and
pass against the candidate; the services package suite and baseline/candidate
full-workspace typechecks also pass. This closes only the exported
adapter-level fail-open behavior. Current source has no direct caller, so it
does not establish an active billing route, Stripe provider transaction,
live-secret configuration, deployment, or end-to-end delivery.
`BIL-001`, `FLOW-002`, `TG-001`, and `TG-002` remain open. Hosted exact-head
checks and protected admission remain required. See the
[scoped proof](../../audit/STRIPE_WEBHOOK_VERIFY_FAIL_CLOSED_20261102.md).

### OBSERVABILITY-COUNTER-SAMPLES-20261102 — candidate exact sample evidence

The observability executor previously accepted required counter names anywhere
in a successful metrics response, including HELP comments, unrelated label
values and longer names. The candidate now requires complete exact-name
Prometheus text samples with finite nonnegative values, valid label syntax and
bounded integer timestamps. LF alone separates samples, preserving valid
Unicode label data and rejecting prose separated by other control characters.
Offline regressions reproduce the false positives
against the original source and pass against the candidate. This is a source
evidence repair; it does not establish runtime counter type, freshness or
monotonicity, trace propagation, configured flagship URLs, a fleet signing
binding or successful provider publication. Hosted exact-head checks and
protected admission remain required. See
[the scoped proof](../../audit/OBSERVABILITY_COUNTER_SAMPLES_20261102.md).

### READINESS-RETENTION-20261102 â€” candidate receipt-copy failure gate

An explicitly requested readiness receipt copy could fail to write while the
Actions process succeeded after a successful Hub publication. The scoped
candidate preserves the publication gate and also fails Actions when requested
local retention fails. Missing copy configuration remains optional; local runs
keep their warning behavior. Offline source regressions cover the demonstrated
write and close failures with bounded diagnostics. Hosted exact-head checks,
protected admission and actual artifact readback remain required. This does
not provision fleet signing or qualify publication, runtime or staging.
See the [scoped proof](../../audit/READINESS_RETENTION_20261102.md).

### READINESS-PUBLICATION-IDENTITY-20261102 â€” candidate same-second overwrite repair

The readiness publisher previously selected one timestamp-only filename per
agent, signed emission date and publication second. Distinct envelopes in that
second could replace the same remote object. The candidate appends SHA-256 of
the exact uploaded envelope bytes to the existing timestamp. Offline regression
tests reproduce the collision against the original source and preserve both
objects with the candidate; mixed legacy and suffixed filenames remain readable
by the dashboard and audit-rift consumers.

This is a local source qualification. Global deduplication, concurrent remote
commit behavior and provider readback are not established. Hosted checks,
independent review, protected admission, valid signing and provider bindings,
and live signed publication evidence remain required. Merged PR #996 separately addresses
requested local receipt retention; this candidate preserves that repair. No runtime
or staging readiness is implied. See the
[scoped proof](../../audit/READINESS_PUBLICATION_IDENTITY_20261102.md).

### KHIPU-OFFLINE-TICK-20261101 â€” candidate publication guard and offline continuity

The strict checkpoint publication guard from #991 rejects unsuccessful uploads,
but the default DAG tick uses an offline uploader and therefore stops before
verification and its tick receipt. This candidate retains the guard, exposes
an injectable uploader on KhipuDAG, and labels missing publication UNAVAILABLE
while continuing offline ticks. No successful checkpoint or checkpoint receipt
is recorded without a positive acknowledgement. Configured upload failures
remain errors. Local package tests pass; hosted checks and protected admission
remain required. Remote publication, signer provisioning and staging readiness
remain unverified. See the
[scoped proof](../../audit/KHIPU_OFFLINE_TICK_RECOVERY_20261101.md).

### CANONICAL-KEYS-20261101 â€” state-native own-key integrity candidate

MEASURED local regressions show that an own `__proto__` JSON key was omitted by
the ordinary-object normalization accumulator, so different request parameters
could share canonical bytes and receipt verification could ignore an added key.
The candidate uses a null-prototype accumulator. Four regression expectations
fail against original source; the patched state-native suite passes 50/50 and
scoped strict TypeScript compilation passes. Monorepo typecheck remains blocked
by missing workspace dependencies. Existing artifacts containing such keys need
reassessment under the corrected digest; no lossy compatibility fallback is
introduced. Protected review, hosted checks and any deployed verification remain
outstanding. See the [bounded proof packet](../../audit/STATE_NATIVE_CANONICAL_KEYS_20261101.md).

### AUDIT-FINDINGS-20261023 â€” candidate legacy audit parser repair

MEASURED pinned pnpm 10.26.1 output contains four High finding records grouped
under two advisories; the old parser counted only advisory entries. The candidate
counts contained findings while retaining strict High/Critical metadata checks,
all advisory/version/path detail, and the real High-denial verdict. The captured
fixture still blocks Zod and body-parser. Local focused regressions pass 4/4;
the full parser suite is 22 pass / 1 existing Windows symlink-permission failure.
Dependency remediation, independent review, and exact-head Linux CI remain
required. This source repair establishes no deployment or runtime readiness.
See the [scoped proof packet](../../audit/PNPM_AUDIT_FINDINGS_2026-10-23.md).

### DEPENDENCY-20261022 â€” Storybook and DOMPurify candidate security update

MEASURED candidate audit with pinned pnpm 10.26.1 removes the newly disclosed
Storybook 8.6.18 and DOMPurify 3.4.16 High/Critical findings by selecting upstream
8.6.19 and 3.4.17 respectively. The parsed result is Critical 0, High 0,
Moderate 11, Low 0; the unchanged severity policy admits the candidate while
retaining the Moderate findings. This is a point-in-time dependency result.

The exact Storybook reproducibility patch is rebased onto verified 8.6.19
package bytes, and the canonical lockfile/SBOM are regenerated. Local contract
execution records 54 passed, one Windows symlink-permission failure and one
platform skip; baseline and final local typecheck are BLOCKED by missing
workspace dependencies. Fresh exact-head hosted checks remain required.
No runtime, provider, fleet-signing, staging or publication readiness is implied.
See the [scoped proof packet](../../audit/DEPENDENCY_ADVISORIES_2026-10-22.md).

### DEPENDENCY-20261020 â€” retained prior observation

MEASURED candidate audit on 2026-10-21 with repository-pinned pnpm 10.26.1:
MCP SDK 1.32.0, Vite 8.1.6 and markdown-it 14.3.3 remove the newly disclosed
High findings from the previous main-branch dependency graph. The candidate
reports Critical 0, High 0, Moderate 3 and Low 0. Hono 4.13.9 and two
`sprintf-js` findings remain visible under the unchanged security policy.
No parser rule, mitigation, required check or threshold is relaxed.

Local MCP consumer typecheck, loopback adapter/Markdown checks, and A11oy
build/consumer tests passed. Windows symlink and process-launch restrictions
prevent a complete local security-suite/report-generator pass; exact-head
Linux CI remains required. These source checks establish no deployment,
runtime readiness or broader vulnerability-free claim. See the
[scoped proof packet](../../audit/DEPENDENCY_ADVISORIES_2026-10-21.md).

### STAGING-REQUEST-001 â€” provider acceptance and runtime remain BLOCKED

MEASURED historical observation: Platform staging run
[39090828464](https://github.com/szl-holdings/platform/actions/runs/39090828464)
at `fa7cbd0c0cc8b00a1dbf3272530eba45e4da0730` received HTTP 403 in job
`117567028677` on 2026-10-18 but reported success because its script exited zero.
This candidate fixes that source behavior: missing configuration, transport
failure, malformed responses and non-2xx statuses fail. The offline harness
executes actual Bash with mock responses. HTTP 2xx means request acceptance only;
the workflow summary keeps runtime readiness UNKNOWN.

The October 18 response body was not retained. The same request shape, measured
on 2026-11-06, is rejected with HTTP 403 `Expected X-Requested-With header`
before bearer evaluation. See
[STAGING-REQUEST-002](#staging-request-002--pre-auth-403-was-a-missing-request-header).
No credential or target change, denied-action retry, deployment, or runtime
verification was performed for the October repair. Provider acceptance and
runtime evidence are still required before any staging readiness claim. See the
[scoped proof packet](../../audit/STAGING_DEPLOY_FAIL_CLOSED_2026-10-18.md).

### A11OY-PUBLIC-CANDIDATE-001 â€” hosted promotion remains HOLD

Candidate source now admits only a static boundary home and one deterministic
security-workflow fixture. The public entry point no longer instantiates the
GraphQL or Omnia network providers, excluded client routes are absent from the
compiled bundle, and a build-time contract rejects same-origin API strings,
unsupported metrics, named competitor scoring, and the retired social card.
Every other client route renders a publication hold.

These controls establish only local source and build behavior. They do not
establish a protected merge, deployment, production operation, customer use,
live connectors, certification, performance, revenue, or durable signed proof.
Hosted promotion remains **HOLD** until the protected source revision is built
with its final preview base, bound to a per-file manifest, admitted by the
separate Python owner, and verified at the hosted preview without a network
request or any change to the live root and API routes.

### AEF-INGEST-001 â€” retry/idempotency remains a production hold

Candidate source now makes the local AEF smoke exercise one real
ingest â†’ hybrid-search â†’ eval chain. Per-document retrieval indexing attempts
best-effort compensating deletes for completed writes when a later write fails,
and a mixed batch returns HTTP 207 with ordered per-document results while
retaining successful writes.
These are local in-memory regression results, not a pgvector, deployment, crash
recovery, or production-runtime witness.

`POST /v1/ingest` still has no durable tenant-scoped reservation or completed-
request registry keyed by `requestId`, no payload-fingerprint conflict check,
and no transactional source-replacement rule. A client retry can therefore run
the workflow again, and repeated ingestion of one source can accumulate chunks
with newly generated IDs. The gateway's compensating deletes also cannot make
the separate orchestrator store atomic across an adapter failure or process
crash. Exactly-once and duplicate-safe ingestion remain **UNAVAILABLE / HOLD**
for production claims until a durable idempotency record, conflict semantics,
source replacement, and real-adapter crash/retry tests exist. A process-local
response cache is not an accepted substitute.

Candidate source now enforces that boundary: production workflow submission,
ingest, index, eval, and approval-resume routes return HTTP 503 with
`DURABLE_ORCHESTRATOR_STATE_REQUIRED`; standalone orchestrator readiness reports
`EVALUATION_HOLD`. Production hybrid retrieval also rejects the in-memory store,
and aggregate embedding-API readiness remains HTTP 503 while retrieval,
evidence-ledger, or stateful workflow admission is held. These controls prevent
silent production admission. They do **not** implement
the missing durable stores, transactional approval resolution, idempotency, or
crash recovery, so this gap remains open.

The AEF evidence ledger is likewise not a production authority. Its default
store is process-local and the optional JSONL adapter is mutable and not
hash-chained. Production embed, rerank, hybrid-search, and multimodal-embed
routes now return HTTP 503 with `EVIDENCE_LEDGER_DURABILITY_REQUIRED` before
inference or evidence-ID minting; `/readyz` exposes the ledger
`EVALUATION_HOLD`. This closes false admission only. Durable authenticated
storage, tamper evidence, atomic request completeness, retention enforcement,
and independent verification remain open.

### FRONTIER-RELEASE-001 â€” exact candidate identity and generated truth remain HOLD

The 2026-10-07 hardening work is an uncommitted multi-lane working tree based on
`150b166171cbd339acb287f7f5d37809c21774ee`. It has no immutable release source
or tree identity yet. A prior local checkpoint passed focused governance,
security, runtime, and package tests, but later edits make those totals
historical rather than final-candidate evidence.

The source-of-truth validator failed three drift checks at
`2026-10-07T11:35:16.688Z`: the registry records 45 API route source files while
the working tree measures 44, it records 315 API handler declarations while the
tree measures 332, and it records 245 environment variables while the tree
measures 246. The local
vulnerability report was refreshed at `2026-10-07T11:26:02.054Z`; the license
report at `2026-10-07T11:26:18.409Z` covers 1,726 unique package/version pairs;
and the current `security/sbom-latest.json` contains 1,989 components with
SHA-256 `4ddcac69665a80ef9e7ebd53606ceb76c48fbc55b7d72bd09fd9a3b38736f198`.
These are frozen-manifest, pnpm-only local candidate checkpoints; they do not
cover Python dependencies, and none is bound to an immutable release commit or
hosted conclusion. The Ovis evaluation graph now has a service-local `uv.lock`,
but the general worker image does not consume it; the inference and Lyte
services still lack resolved hashed locks. All three still lack complete Python
SBOM, vulnerability, license, and reproducible-image evidence. Do not hand-edit generated
counts or refresh timestamps. Freeze the remaining source candidate, revalidate
the lock-derived vulnerability report, license report, SBOM, API catalogue, and
truth registries, and regenerate any artifact whose inputs change. Then run the
complete typecheck/test/build/runtime suite and bind all receipts to the
resulting exact commit. Until then, release proof and public operational
promotion remain **HOLD**.

### PYWORKER-DELIVERY-001 â€” cross-worker delivery is not duplicate-safe

The Python claim boundary now has candidate bearer authentication, production
credential-to-tenant binding, header/body tenant consistency, stable HTTP error
semantics, and production rejection of the development embedding/reranking
heuristics. Those source improvements do not make the worker topology
production-ready.

`ClaimLoop` tracks active behavior only inside one process and has no durable,
shared `(tenantId, runId, stageId)` reservation or completed-result store. A
worker can accept and finish `POST /claim` while its response is lost; an engine
or proxy retry against another worker can execute the stage again. Candidate
source therefore sends the mutating request at most once and disables automatic
cross-upstream retry in the proxy sketches. Duplicate-safe retry and replay
remain **UNAVAILABLE / HOLD** until durable idempotency, payload-conflict rules,
result replay, crash/restart tests, and ambiguous-response tests exist.

`AutoscalingPolicy` currently produces recommendations only. No tracked
coordinator aggregates `/metrics`, invokes `evaluate()`, or changes replicas,
and the service exposes only its own worker view. Autoscaling and whole-fleet
status are **NOT IMPLEMENTED**, not deployment features. The worker's Ovis
evaluation graph is locked for CPU contract CI, while its tracked general image
still resolves ranged core dependencies and has no reproducible image receipt.
The inference and Lyte services remain range-based. Packaging and deployment
remain **HOLD**.

### LOCAL-STACK-001 â€” source remediated; image/runtime proof remains HOLD

Candidate source now limits `ops/local/docker-compose.yml` to four present
Dockerfiles (`alloy-runtime-api`, `vessels`, `terra`, and `carlota-jo`), uses
repository-root build contexts, and requires an API key plus tenant identity
without defaults for the runtime API. `docker compose --env-file .env -f
ops/local/docker-compose.yml config --quiet` passes when those two required
values are supplied. This closes the missing-Dockerfile/retired-package source
defect.

No exact-image build, container startup, health/readiness, dependency, or
cross-service transaction receipt is bound to the candidate. The stack also
does not include PostgreSQL and is not a whole-platform topology. Container and
release evidence therefore remain **UNOBSERVED / HOLD** until the exact
candidate images build and the bounded runtime checks pass.

---

## 2026-10-11 Migration Authority Boundary

The normal database migration command no longer seeds
`drizzle.__drizzle_migrations` from the current source-tree journal before
applying SQL. A read-only manual-migration preflight runs before either
migration set can apply; checksum drift blocks the command, and dry-run tracker
inspection does not create database objects. Migration status queries use the
schema-qualified trackers, report an absent tracker as an explicit state, and
propagate connection, permission, and query failures.

Production migration reconciliation remains on **HOLD**. Historical use of
`drizzle-kit push`, journal gaps and duplicate prefixes, separately tracked
manual SQL, and the unresolved simulation/evaluation schema history mean the
repository cannot prove a safe legacy baseline from source alone. The explicit
`migrate:backfill` recovery command is retained for an operator-verified
database and backup, but it is excluded from deploy and CI. Closing this hold
requires a fixed baseline decision, a complete inventory of live tracker and
schema state, and clean plus legacy-upgrade verification against disposable
PostgreSQL instances. No orphan migration or schema reconciliation is attempted
by this bounded patch.

---

### 2026-10-03 Series A candidate capture authority

At protected main `f2f8df6f89056e9104587674ccec0855dd5b177a`, the
candidate-owned Series A capture script could label locally generated metadata
`VERIFIED_GITHUB_RUNTIME` from caller-supplied `GITHUB_ACTIONS` and related
environment values. That label was not a trustworthy hosted-runtime witness.
The P1 successor branch makes candidate metadata unconditionally
`LOCAL_NON_AUTHORITATIVE` and inadmissible to the hosted gate. Its source and
focused local tests are recorded in
`audit/P1_SERIES_A_CAPTURE_AUTHORITY_PROOF_20261003.md`.

The first protected screenshot-controller dispatch for successor PR #884,
[run 37106028221](https://github.com/szl-holdings/platform/actions/runs/37106028221),
failed before artifact publication. A new controller repair and fresh
exact-head dispatch are required; no hosted capture is proved. PR #884's
initial CI also failed an inherited Atelier concurrent-initialization test
and inherited High-severity `node-forge`/`braces` vulnerability gates. Those
gates remain blocking. PR #690's controller repair has not retroactively
produced a capture for merged PR #668. No deployment, production, or customer
status is inferred from this source correction.


### 2026-10-02 operability source-evidence repair (draft)

The scoped readiness-operability repair distinguishes UNKNOWN/inaccessible
source observations from confirmed absence, binds all source reads to one
observed default-branch revision, and explicitly limits Docker evidence to
instruction presence (STRUCTURE_ONLY, build NOT_MEASURED). An incomplete row
has no complete score; even a complete source score leaves runtime readiness
NOT_ASSESSED. Offline regressions are part of the existing readiness discovery.

Remaining: valid Hub publication/signing bindings, verified flagship registry
access, substantive runbook/environment documentation, real image builds,
rollback execution and runtime qualification. The review follow-up independently paginates audit-rift resampling at the
reported immutable revision and observation bounds; legacy receipts without
these pins remain UNVERIFIED. The four October 2 readiness publication failures were
HTTP 401; this patch neither repairs nor suppresses that provider failure.
Protected admission and exact-head hosted checks remain required. Evidence
Steward and estate-auditor PRs are separate; no source files overlap them.

### 2026-10-15 readiness publisher source preparation

PR #904 prepares the observability job for an exact-dataset OIDC publisher and
retains verified fleet-signature admission. Missing grants, mixed token/OIDC
credentials, resource mismatches and provider failures remain unsuccessful;
source acceptance does not qualify the provider. The shared receipt publisher
now excludes raw exception text from public output and Actions annotations,
using fixed failure categories from a plain integer HTTP status when available.

The dataset Trusted Publisher binding and a successful signed receipt upload
have not been observed in this repair. They remain separate operational gates,
along with the existing signing configuration and flagship probe requirements.
No publisher dispatch, provider change or secret replacement is part of this
source repair. Proof:
[`SZL_READINESS_PR904_OIDC_PREPARATION_2026-10-15.md`](../../audit/SZL_READINESS_PR904_OIDC_PREPARATION_2026-10-15.md).

## Current Bounded Public Surface Registry â€” observed 2026-10-07

The generated public-surface manifest distinguishes source-tree product
inventory from route evidence. An initial bounded validator run on 2026-10-07
failed closed on seven differences from the expired 2026-08-11 registry. Review
of the exact external owners established intentional contracts for the two
A11oy.net trailing-slash documentation gateways, lowercase webmanifest identity,
same-origin Killinchu status and Command pages, and the changed Killinchu API
envelopes. The registry was updated from those reviewed sources rather than by
loosening response checks.

A subsequent full `surfaces:freshness` run passed all 29 approved targets and is
bound to `observed_at=2026-10-07T12:31:38.131Z`. A separate bounded Killinchu
read on 2026-10-11 pins its current build identity to main revision
`e3a3c4cf94d91b588e6708cca64239c98a8ec868` and a verified GitHub OIDC
attestation for the exact deployment manifest. That single-surface refresh does
not advance the registry-wide observation timestamp. Its readiness contract
positively requires the canonical ledger to be `EPHEMERAL`, `PROCESS_MEMORY`, and
`production_ready=false`; the separately labeled SQLite diagnostic store cannot
satisfy durability. Current whole-site DNS, TLS, headers, accessibility,
continuous availability, and functional behavior remain **UNKNOWN / HOLD**.
Public quantitative claims remain governed by the canonical metrics registry
and generated [`docs/platform-facts.md`](../platform-facts.md), not by historical
app directories, marketing copy, or route reachability alone.

This closes the seven known contract mismatches, not every web gap. `/lyte`,
`/aegis`, `/vessels`, `/terra`, `/counsel`, `/carlota-jo`, and `/pulse` remain
explicitly `UNAVAILABLE`; `/command/` is now a reachable, honestly `MIXED`,
modeled browser surface. The A11oy.net manifest, robots file, and sitemap remain
metadata rather than customer-facing product surfaces. A routed page is not an
uptime, customer, feature-completeness, or correctness claim; `LIVE`, `MIXED`,
and `DOCUMENTATION` are evidence modes, not production authority.

Repository source defines a `truth-drift` job that validates schema,
deterministic generated bytes, source ownership, expected status and redirect
behavior, bounded `robots.txt` and sitemap content, and HTTP observations when
the job can execute them. It accepts honest historical snapshot timestamps so
unrelated changes do not silently relabel them. The workflow source schedules
`pnpm surfaces:freshness` daily at `06:17 UTC` and exposes a manual
`require_surface_freshness` input. No current hosted surface-freshness run is
recorded by rev 34. An expired observation is remediated only by re-observing
every approved target, updating the registry evidence, regenerating the
deterministic artifacts, reviewing the diff, and rerunning the freshness gate.

The generated `artifacts/SOURCE_OF_TRUTH.json` timestamp follows the same
honest-snapshot rule. Pull requests and protected-main pushes still validate
its schema, labels, canonical metric set, future skew, deterministic local
metrics, allowlists, and claim drift, but they do not rewrite or expire an
otherwise honest historical snapshot merely because seven days elapsed. The
daily schedule and an explicit manual `require_truth_freshness` input run
`pnpm truth:freshness` as the separate age audit. Refreshing that timestamp
requires rerunning the canonical generator with its admitted local and remote
sources and reviewing the resulting evidence; changing only the timestamp is
not an accepted remediation.

### 2026-10-11 Ovis evaluation dependency and image boundary

The Ovis candidate remains `EVALUATION_HOLD`. Its manifest, Python optional
dependencies, and runtime source now agree on Accelerate `1.15.0`, Transformers
`5.19.0`, Torch `2.14.0`, and Qwen Omni Utils `0.0.9`; runtime health and loading
fail closed on version drift. A service-local `uv.lock` records the complete
cross-platform Python resolution and the manifest binds its SHA-256. Lock
resolution and static CPU-side contracts do not establish that the GPU
dependencies install or run on a supported CUDA host. The OSV vulnerability
audit remains unresolved because the current network policy blocks
`api.osv.dev`. GitHub dependency review and Trivy rejected the earlier
Transformers `5.3.0` lock for three HIGH advisories. The candidate now uses
`5.19.0`, which is outside every affected range in GitHub's reviewed
Transformers advisories observed on 2026-10-11. This bounded remediation is not
a claim that the complete Python graph is vulnerability-free.

The general Compose and Kubernetes worker examples explicitly disable Ovis.
Separate evaluation adapters require a renderer-validated digest-addressed
image, file-mounted internal key, read-only flattened model snapshot and asset
CAS, single-request execution, local-files-only operation, denied egress, and
a hard-coded `EVALUATION_HOLD`. The current identity verifies three weight
shards and `tokenizer.json`, while the complete supporting processor/config
inventory is not hash-bound. No GPU image recipe, owned image build, published
image digest, hardware execution receipt, or model qualification receipt is
admitted in this repository yet. Those remain release blockers; authenticated
health with status `cold` and the deployment adapters are configuration
contracts rather than evidence of a live or qualified model. Runtime receipts
identify this contract as `1.0.2` but do not carry an image or dependency-lock
digest. The canonical HOLD cannot be lifted by a receipt-digest environment
value; an authenticated receipt parser and verifier is not implemented.
Kubernetes currently treats the admitted `cold` response as Ready and defers
model warm-up to the first embed request; a qualified lane needs a distinct
loaded-readiness or controlled-prewarm gate.
The isolated container also requires verified UID/GID `1001` read/traverse
permissions on its host/PVC inputs. Its request limiter and model lock are
process-local, so the unpublished image must prove a single server process and
worker; multiple application workers would permit overlapping GPU execution.
The Kubernetes template uses `Recreate` to prevent rollout overlap, but the
image entrypoint still needs to prove one application process. Ovis credentials
are checked before JSON parsing and request bodies are capped at 10 MiB. The
supplied NetworkPolicy denies egress but does not choose a cluster-specific
ingress allowlist; operators must add one before admitting callers.
CPU contract CI checks the lock and worker suite, but it cannot establish
filesystem ownership, process topology, or GPU behavior.

### 2026-08-26 A11oy Series A route boundary

PR #668 merged the source-complete `/a11oy/start` journey normally on
2026-08-28. Its final branch head was
`6a79dcfd76c13cd2fb402015bcdbfa5223d602b5`, tree
`5dafa42faa20c11e13581d79c6de2c6f2fedde1e`. Protected squash commit
`6bde2b6f2e0a360f31a87c3e8228c141b062585e` is GitHub-verified and has the
same tree. The five branch commits had valid DCO trailers but were reported as
unsigned; the verified squash result does not retroactively relabel them.
Current protected main `bd1e62dea8b229f2e437b01488e76facb4c81b1c`
retains the merge as an ancestor as observed on 2026-09-04.

That protected head also contains the parsed High/Critical dependency-audit
repair from commit `d878d23fc3a6ec332f366bbbd7e9f5e00d9e8df5`
and the mirrored-asset lint repair from verified commit
`bd1e62dea8b229f2e437b01488e76facb4c81b1c`. The preceding full-suite run
failed Lint and Runtime Audit because each of the byte-identical Sentra and
Vessels hologram assets contained two block-local `var` declarations. The
protected repair makes those four existing hoists explicit and passes the
full local Oxlint, Biome, and environment-coverage contract. Fresh clean
hosted checks on an exact candidate head remain the promotion authority; a
local build from a partially linked dependency tree is not substituted for
that evidence.

The protected source keeps all six operational truth states visible, labels
the current scenarios DEMO or UNAVAILABLE, aliases `/a11oy/investor-demo` to
the same qualified surface, and places developer-verification and non-claim
boundaries on that surface. The local exact-source rail built and hashed 344
files, exercised all six tabs and keyboard behavior at five viewports, and
promoted digest-matched screenshots. The final PR rollup recorded 52 successful
checks and 3 expected skips, and all four review threads were resolved. These
facts establish protected source and local-build behavior only.

The separately dispatched exact-head screenshot run
<https://github.com/szl-holdings/platform/actions/runs/33013248530> failed before
capture because the isolated candidate identity could not execute pnpm through
the runner-private path. PR #690 later repaired the controller to expose and
invoke one candidate-readable pinned pnpm executable, and its controller checks
passed. That later controller proof does not retroactively create a hosted
capture receipt for PR #668. Hosted exact-head screenshot evidence therefore
remains UNAVAILABLE for that merged candidate.

Deployment, production health, customer use, and external-service parity remain
separate evidence states. No deployment or customer witness is attached to
this task, so those states remain UNAVAILABLE. The repository-wide strict
claims gate also continues to fail closed on the Vessels/AIS mock while
MARINETRAFFIC_API_KEY is absent; PR #668 does not relabel that
external-authority gap or introduce a credential to bypass it.

### 2026-08-30 A11oy Atelier Turn Capsule boundary

**2026-09-29 model migration:** The local source now defaults both Atelier
adapters to `grok-4.7`, preserves all four reasoning-effort levels, and accepts
only 4.7 or the explicit 4.6 rollback from environment and request overrides.
Grok 4.7 provider reasoning ciphertext is discarded; Turn Capsule v1 retains
bounded text history, not native encrypted-reasoning continuity. A successful
4.7 inference and committed capsule remain separate runtime gates. Grok Build
was updated to signed stable 1.0.44; its readback reports an authenticated account
and a saved 4.7 default. The 2026-09-29 bounded `grok-4.7` canary failed with
HTTP 402, usage balance exhausted. No direct xAI API key is configured. The
earlier HTTP 402 balance failure below remains historical evidence.

Turn Capsule v1 adds tenant/session-scoped idempotent replay, one active turn per
session, a hash-linked 24-hour capsule chain, an authenticated verification
route, and a staged-response/pending-recovery boundary. The default store remains
in-process and non-durable. When both continuity directory and key are configured,
the encrypted local adapter can preserve the capsule chain across a restart on
one host with one runtime process and the same key.

That local adapter is not a distributed database and has no distributed lock or
multi-host coordination. It does not establish production identity, deployment,
direct xAI Responses API operation, or an independent runtime witness. The
`EvidenceLedger` append remains process-local and non-durable; encrypted Turn
Capsules do not turn it into an external proof ledger. Shared-proxy listener,
A11oy, and API ports are now configurable for local collision avoidance, but a
configured route is not proof that either upstream is running.

On 2026-09-24, the local Grok Build CLI reported an authenticated account and
advertised `grok-4.6`, but a real browser turn and a direct CLI diagnostic both
failed with HTTP 402, â€œGrok Build usage balance exhausted.â€ The current machine
has no configured direct xAI API key. The local proxy/API health route is ready
and encrypted continuity is configured, but this run has no successful provider
response or committed Turn Capsule. Provider balance or another authorized
provider configuration is required for a new live inference witness. The API
now surfaces this known pre-response rejection without presenting it as success
or retaining a retry-blocking ambiguous reservation.

The browser now persists an unconfirmed turn's session ID and idempotency key
in tab-scoped storage before sending it, alongside a prompt-free request
fingerprint digest. A reload can reuse the same key only when the operator
re-enters the same prompt and settings within the 24-hour logical retention
window. Clearing or disabling tab storage loses that guarantee; the interface
warns when storage cannot be written. A new session is an explicit decision to
abandon the pending retry, not evidence that the provider did not bill it.
Direct xAI API HTTP 401/402/403/429 rejections are classified as known
pre-inference failures and release reservations; 5xx, transport failures,
redirects, and malformed responses retain ambiguous reservations. This is
tested with injected responses, not live direct-API proof.

The authenticated session-read route still inherits the runtime's global API
key and caller-supplied tenant header. The loopback solo-builder bridge is
within that boundary; production multi-tenant confidentiality requires an
identity-to-tenant binding before this route is publicly exposed. Protected
source merge also does not itself deploy Atelier: a separately witnessed
hosted build, identity configuration, and functional provider probe remain open.

**2026-10-07 local provider-completion candidate:** The xAI Responses adapter now
rejects non-completed/unbound responses before returning final text. Shared
vectors are replayed against the pinned SZL Python parser, including Unicode
whitespace and code-point-length cases. Injected route checks preserve ambiguous
reservations and prevent ledger/session writes or a second provider call after
an invalid response. The separate Anthropic adapter now preserves all supported
text/system blocks and makes nonfinal plain completions explicit. These are
MEASURED local mocked/AST checks, not live provider operation. Source publication,
exact-head hosted CI, complete Anthropic SDK typecheck, deployment, identity,
durability and independent runtime witness remain open; artifact status remains
Partial. Commands and scope are recorded in
`audit/ATELIER_PROVIDER_COMPLETION_REPAIR_20261007.md`.

### 2026-10-02 A11oy Workcell proof-coverage boundary

The deterministic Workcell replay now includes a conservative Proof Coverage
Inspector. It joins the Workcell to repository signal fixtures, its PCE
contract, and Proof Packet; compares action and trace identifiers; and checks
policy and approval references for resolution. Each obligation is reported as `SATISFIED`,
`MISMATCH`, or `UNAVAILABLE`; any unresolved obligation keeps the aggregate
`INCOMPLETE`. Local challenge controls demonstrate missing packet, changed
action, and missing approval-reference paths without changing repository data
or authorizing execution.

The inspector exposes current fixture gaps rather than closing them. For
`wc-001`, the referenced policy evaluation `pe-001` and approval record
`ar-001` have no corresponding registries, and `proof-001` covers signal
ingestion rather than the Workcell or ActionBrief and does not carry those
contract references. A stored hash-shaped string is not treated as a
signature-verification result. Durable persistence,
authenticated actor identity, external attestation, trust-policy verification,
and production execution remain outside the inspector's evidence boundary and
unverified. A11oy remains `Partial` in `docs/APP_STATUS.md`.

An adversarial successor review found that the first inspector revision could
select the first duplicate identifier and could report `COMPLETE` while only
comparing trace ID strings. The evaluator now requires unique signal, contract,
packet, trace, policy, and approval references; one coherent `ExecutionTrace`
record; consistent action and MirrorEval lineage; coherent PCE verification
fields; packet integrity fields; and a SHA-256-shaped terminal checksum. Empty,
duplicate, malformed, missing, or contradictory records fail closed as
`MISMATCH` or `UNAVAILABLE`. The browser contract checks every obligation and
challenge state rather than accepting an arbitrary count.

That hardening does not manufacture missing runtime evidence. The current
`wc-001` route intentionally supplies no trace, policy-evaluation, or approval
registry and remains `INCOMPLETE` at 8/17 obligations. Its malformed terminal
checksum remains `MISMATCH`. A future `COMPLETE` result would establish only
deterministic fixture-record coverage; it would not establish signature
verification, durable storage, authenticated authority, deployment, an external
side effect, or production execution.

### 2026-10-05 Kernel mutation authentication boundary

Local authentication commit `c65edd118dae25678b98307ee0f9f5bc85db7b7a`
closes the source-level unauthenticated mutation paths found in the vendorable
kernel module. Wake receipts require a dedicated Bearer secret, a strict 1 KiB
schema, Â±300-second clock skew, and atomic SQLite idempotency. Forced `tick`,
`start`, and `stop` calls require a separate header-only admin Bearer secret;
missing server configuration fails closed.

Truth-state successor `4e633b08464afd00f4228b962821bc3f66c361e0`
closes a separate truth-state defect: the unconnected kernel scaffolds no
longer claim that they observed, signed, embedded, replayed, or acted on named
substrates. All non-chain kernels report `did_work=false` and explicit
`UNAVAILABLE` adapter state; `chain` performs only local Codex hash-chain
verification.

Credential-separation successor `b0c6c6070caafef7a0e2aa4712a151e5a5d54e0c`
also rejects a configuration in which the accepted admin and wake token values
are equal: both mutation gates return `503`. The source accepts only 32â€“512
ASCII bytes without whitespace for either token; this is a syntax/length
boundary, not an entropy measurement.

Current local read-boundary successor
`99305772172270109f1023da6987a6ca32445847` additionally constrains Codex
reads to a page size of 1â€“100 and an offset of 0â€“10,000, and corrects the route
registration contract: callers must reserve the organ prefix. At this
successor, 14 controller tests and 22 dependency-free kernel tests pass (20
boundary/security plus two five-organ truthfulness tests). The Codex GET route
is still unauthenticated. Its public authorization, tenant isolation, and
response data-minimization policy remain open.

This is not a hosted closure. Deployment of the exact successor module
(SHA-256 `0b045cd3f61d1060d9aafc7340ffe00d6328f9a560cce285867ba85ae62d1c73`), matching secret
configuration on GitHub and the A11oy Space, client migration, and an
authorized deny/accept/replay/readback receipt remain unobserved. The staged
static secret should be replaced by repository/workflow-bound OIDC. Durable
request rate limiting, a storage quota, and a retention/compaction design that
preserves the hash chain remain open. SQLite survives a rebuild only when
`SZL_CODEX_DIR` is backed by a persistent mount, and the fallback signer
remains explicitly a placeholder rather than cryptographic verification. The
source-level evidence and exact claim boundary are retained in
[`audit/A11OY_KERNEL_MUTATION_HARDENING_PROOF_2026-10-05.md`](../../audit/A11OY_KERNEL_MUTATION_HARDENING_PROOF_2026-10-05.md).

### 2026-10-07 A11oy terminal source-launch boundary

The CLI package now includes `a11oy-atelier.ps1`, a repository-local Windows
source launcher for an already-installed workspace with PowerShell 7.3+ and
Node 24+. It does not depend on the generated `dist/atelier-cli.js` bin. This
addresses source-checkout launch ergonomics only: it does not register a global
command, edit Windows Terminal or PowerShell profiles, start the API, repair
provider balance/authentication, or establish successful inference. A11oy's
Partial status and all provider/deployment/security release gaps remain unchanged.
See `packages/a11oy-cli/README.md` and
`audit/A11OY_CLI_SOURCE_LAUNCHER_PROOF_20261007.md` for commands and scoped evidence.

### 2026-10-03 A11oy Atelier Proofweave compile-only boundary

The A11oy Atelier source now includes a deterministic Proofweave compiler,
runtime-API compile route behind the configured API-key guard, explicit
typed-claim CLI, health disclosure, and operator UI. Local development can run
without a configured key. An authenticated local browser flow instead uses the
explicit loopback shared-proxy bridge, which attaches a server-held key and a
fixed tenant only to Atelier requests. Tenant attribution remains
caller-declared rather than an authenticated human identity. The compiler
produces a hash-addressed `PATTERN -> CUT -> STITCH -> FITTING -> LABEL` plan
with evidence class `SIMULATED` and the separate lifecycle states `DEMO`,
`COMPILED_NOT_EXECUTED`, and `IN_PROCESS_NOT_STORED`.

The browser transport is local-development only. Production browser health,
inference, and compile actions fail closed as `BLOCKED`, with runtime evidence
`UNKNOWN`, because no authenticated server-side session/BFF currently exists.
Provider keys remain server-side; exposing an API key through a `VITE_*`
variable or browser request is not an accepted workaround. The loopback bridge
is a single-operator development transport, not production browser identity.

This closes the compile-contract and source-wiring gap only. The compiler does
not fetch declared sources, resolve or prove Git revisions, invoke a model,
execute tools or Workcells, start subagents, run its automated review, grant
human approval, or durably store the plan. The route requires an audit-metadata
append, but the backend is configuration-dependent, durable persistence is
`UNKNOWN`, and tenant attribution has evidence class `DECLARED`. A
syntactically valid 40-hex revision is an operator declaration, not proof that
the revision exists, is reachable from the named repository, or binds fetched
bytes.

Focused local tests and typechecks establish only behavior in the isolated
local harness. Exact-head hosted CI, protected merge, deployment, production
health, durable-ledger witness, and external provider behavior remain separate
evidence states and must not be inferred from a local pass or HTTP response.

---

## 2026-08-26 Lighthouse Gate Integrity Correction

The Lighthouse matrix previously used job-level `continue-on-error`, which could neutralize a
failed per-app accessibility assertion before the aggregate gate evaluated the matrix result. Its
dependency install also admitted the optional `onnxruntime-node` CUDA binary download even though
none of the audited static web artifacts requires ONNX or CUDA.

The workflow now removes job-level failure masking, skips only the optional ONNX binary download,
and treats every matrix result other than `success` as a failed aggregate gate. The failure message
keeps assertion failures distinct from install, build, serve, browser, and collection failures.
A dependency-free source contract test protects these invariants in the root test suite.

This closes the workflow-execution defect in KG019. It does not claim that Lighthouse is a required
branch-protection context: the repository ruleset must be inspected and changed separately before
that stronger enforcement claim can be made.

---

## 2026-07-29 Live Frontier Preflight

The dependency-free `pnpm frontier:preflight` command now measures five
external frontiers without exposing credential values: exact npm versions,
the configured Zenodo record, the three vertical deployment targets, local
Windows TPM readiness, and hosted Datadog/Langfuse/Arize proof inputs. The
strict `pnpm frontier:gate` variant exits non-zero while any frontier remains
blocked.

The first live run remained truthfully blocked. Both npm packages returned
404; the configured DOI still resolved to Ouroboros Thesis v21; Sentra had no
canonical public target; David Leads lacked `/version` and `/evidence`;
Killinchu returned HTML fallbacks for those conformance paths; both live
build-info endpoints reported `receipt_minted=false`; local TPM 2.0 readiness
and PCR-log parity were measured without a signed quote or authorized verifier
result; and no hosted Datadog, Langfuse, or Arize production proof was
retrieved. The command operationalizes repeatable measurement but does not
close or relabel any external evidence gap. The command, test, and live result
are recorded in
[`audit/frontier/FRONTIER_PREFLIGHT_PROOF_2026-07-29.md`](../../audit/frontier/FRONTIER_PREFLIGHT_PROOF_2026-07-29.md).

### 2026-07-30 hosted readback upgrade

The preflight no longer stops at credential-presence detection for hosted
observability. Schema `szl.frontier-preflight.v2` performs bounded, read-only
retrieval from Datadog span search, Langfuse Observations v2, and Arize AX
span search. Every provider must return one record containing the exact
`gen_ai.attestation.receipt.id`, `vcs.ref.head.revision`, and
`deployment.environment.name`. Responses are bounded to 64 KiB; redirects,
timeouts, malformed JSON, oversized responses, missing fields, split records,
and partial provider success fail closed.

The default-branch-only `HOSTED-OBSERVABILITY-PROOF` manual workflow retains
the JSON result as a 30-day artifact and fails unless all three readbacks pass.
The executable verifier closes the prior tooling gap; it does not close the
external evidence gap. No hosted credential or successful production readback
was present while this change was implemented, so current hosted proof remains
`UNAVAILABLE`. The configuration and evidence runbook is
[`hosted-proof-readback.md`](../observability/hosted-proof-readback.md).

### 2026-07-30 cross-repository conformance correction

The vertical conformance evaluator previously required the A11oy root and
target receipts to claim one Git SHA and verify under one public key. That
could validate a local fixture, but it could not truthfully establish a
cross-repository boundary between independently deployed A11oy and vertical
commits.

Manifest schema `szl.vertical-conformance.manifest.v2` now requires an exact
A11oy root commit, exact target commit, separately pinned A11oy and target
public keys, and separate SHA-256 fingerprints. Root-SHA substitution,
target-signer substitution, wrong-key evidence, replay, stale evidence,
tampering, and broken parent links fail closed. Manifest v1 remains supported
for existing shared-commit fixtures.

This closed the verifier-model defect; it did not make a live surface
conformant. The retained 2026-07-31 observation recorded missing A11oy root
evidence and `0/3 VERIFIED`. Current conformance remains **UNKNOWN** until exact
deployments provide all seven gates in a fresh authorized run.

### 2026-07-31 vertical runtime-contract advance

**RETAINED 2026-07-31:** Killinchu PR #301 was recorded as merged at signed main commit
`3af652dbc326e653e4c02c0a879d25188e8bdf6a`. Its governed Hugging Face
deployment completed source binding, byte and smoke-route attestation, GitHub
OIDC release attestation `38075818`, receipt publication, and restarted-runtime
verification. At that deployment, `/healthz`, `/version`, and `/evidence`
returned JSON 200, `/version.gitSha` equaled the exact main commit, and
`/api/build-info.receipt_minted` was `true`. That conformance run with the
exact deployment URL and SHA passed `runtime-endpoints` and `readme-status`
only, advancing Vessels from `1/7` to `2/7`.

Signed dependency-hardening PR #302 subsequently advanced Killinchu main to
`305d6aaf67b3d6edd3c4c065a5c8ac90006a1dba`. All `17/17` exact-main
workflows succeeded, governed deployment run
<https://github.com/szl-holdings/killinchu/actions/runs/30595522086>
completed, and the observed build reported that SHA with GitHub OIDC attestation
`38078930`. An exact-SHA conformance rerun still passes the same two gates and
remains `2/7`; the successor changed dependency evidence, not the runtime
contract result.

The Killinchu evidence endpoint intentionally publishes `receipts: []` and
`evidenceState: PARTIAL`. No cross-repository A11oy-to-Killinchu DSSE pair,
conformance denial receipt, OTel GenAI span set, separately pinned offline
trust roots, or candidate product manifest was observed. Vessels is therefore
a runtime **CANDIDATE**, not a conformant surface.

**RETAINED 2026-07-31:** David Leads PR #74 was recorded as merged at signed main commit
`e34044cbb2b565ea77421c4ec6dbef19a5d133dc`, with its full 126-test
operational-safety gate green. The exact-main Neon migration is waiting on the
protected `david-space-credential-rotation` environment, so the downstream
deployment had not run and the observed `/version` and `/evidence` paths were
404. No approval was bypassed or self-issued. The same retained observation
recorded no standalone Sentra repository or configured canonical deployment
and `0/3 VERIFIED` overall. Current state is **UNKNOWN**.

The immutable runtime-contract evidence is recorded in
[`VERTICAL_RUNTIME_CONTRACT_PROOF_2026-07-31.md`](../../audit/frontier/VERTICAL_RUNTIME_CONTRACT_PROOF_2026-07-31.md).
The append-only live-SHA correction is recorded in
[`VERTICAL_RUNTIME_CONTRACT_DRIFT_CORRECTION_2026-07-31.md`](../../audit/frontier/VERTICAL_RUNTIME_CONTRACT_DRIFT_CORRECTION_2026-07-31.md).

---

## 2026-07-28 D-SLSA Standalone Publication

The Apache-2.0 Decision-SLSA v1.4 reference implementation is now public at
<https://github.com/szl-holdings/evidence-doctrine>. Repository PR #1 merged
exact head `3ea40357f878a7326bc5c1a732b20ba3dd32f1ca` as
`b2fcdb5078127c3ac0bd063ed629a80d26827dca`. An unauthenticated request returned
the public README, and a clean standalone checkout passed 13 TypeScript tests,
13 Python tests, and TypeScript typecheck. A claim-boundary correction then
merged through repository PR #2 as current main commit
`71ab3b8a4538a106fe0a24146785456fcc8bbe1f`.

This publication closes only the standalone-source gap. It does not establish a
D-SLSA DOI, adoption, independent validation, D3 evidence, or D4 evidence. The
previously proposed concept DOI `10.5281/zenodo.19944926` resolves to Ouroboros
Thesis v21 record `10.5281/zenodo.20490218`; it is not a D-SLSA deposit. A new
Zenodo deposition and newly minted concept DOI remain required.

The original standalone-publication proof packet omitted mandatory
reproducibility and attribution fields. The append-only
[`D-SLSA proof correction`](../../audit/frontier/DSLSA_STANDALONE_PUBLICATION_PROOF_CORRECTION_2026-07-29.md)
records the commands and numeric exit codes, original and corrective patch
summaries, task and actor attribution, screenshot `N/A` disposition,
public-claim and security checks, proof level, timestamp, and residual
boundaries. The original packet remains unchanged.

---

## 2026-07-28 Post-Merge CI Policy Receipt

Platform PR #524 merged exact reviewed head
`9d74488d40e44a6ff88dab94aa2146f7f7388216` as protected main commit
`3daa582026778294a90f07474294de72d2063012`. The source-level
`@szl/mcp-governor` verification passed 36/36 focused tests, lint, package
typecheck, and build. The hosted Commitlint job subsequently failed because one
commit-body line exceeded the 100-character policy.

The failure is recorded rather than rewritten: no commit was amended, no
force-push occurred, and the code result is not represented as an all-green PR.
This forward-only receipt does not retroactively turn the failed check green.
Future commits must wrap body lines to 100 characters or fewer.

---

## 2026-07-25 Series A Truth Lock

The generated truth artifact now fails closed when a metric cannot be established
from a local manifest, a machine-readable test aggregate, or an authorized live
receipt. The remaining gaps are:

- **Product surfaces (historical lock state):** the 2026-07-25 lock measured `0` because no
  qualifying manifest existed. The 2026-08-01 public-surface registry supersedes that tooling gap;
  unavailable historical routes remain explicit and excluded rather than upgraded to live.
- **Per-test counts:** the verified workspace graph completed `109/109` test
  tasks, but no machine-readable `artifacts/test-results.json` aggregate exists,
  so unit/integration/e2e counts remain `UNAVAILABLE`.
- **Database tables, Lean sorry count, Lambda count, Hugging Face collections,
  and receipt-chain depth:** `UNAVAILABLE` pending an authoritative local source
  or authorized live receipt.
- **Repository consolidation:** the retained 2026-07-25 public inventory of
  `53` repositories is historical and superseded. A cursor-complete,
  authenticated metadata receipt observed 140 repositories on 2026-10-06,
  and a cursor-exhaustive read-only aggregate recheck on 2026-10-07 matched:
  128 public and 12 private, with 111 active and 29 archived across both
  visibilities. The sanitized receipt does not expose the active-public versus
  archived-public cross-tab, so that narrower breakdown remains **UNKNOWN**.
  The target of `9` remains an unapplied disposition decision; visibility,
  archival, deletion, and history changes require explicit founder approval
  and a tested restoration plan.
- **Hugging Face public catalog:** the repository-controlled snapshot at
  `audit/evidence/huggingface-public-catalog.snapshot.json` records
  `observedAt=2026-10-07T11:48:26.618Z`, its RFC Link pagination/completeness
  rule, one page per asset type, and exact IDs for 47 models, 37 datasets, and
  35 Spaces. For public-catalog counts it supersedes the retained
  2026-07-25 and 2026-09-29 inventory counts. Collections, private-asset
  completeness, first-class Kernel inventory, runtime behavior, publication
  authority, training rights, and readiness remain **UNKNOWN** or
  `UNAVAILABLE`; the snapshot is not evidence that any asset was exported or
  deployed.
- **Independent review:** current collaborator eligibility and reviewer
  availability were not observed and remain **UNKNOWN**. The authenticated
  Platform ruleset receipt records zero required approving reviews plus extra
  approval for unattributed changes; it does not establish staffing. Do not
  manufacture or self-approve a review. Preserve the observed required checks,
  signatures, squash-only history, conversation resolution, and exact-head
  verification, and change review requirements only from current staffing and
  ruleset evidence.
- **Standalone KHIPU receipt semantics:** `@szl/verify` can establish the exact
  DSSE payload type, JSON decoding, Ed25519 or ECDSA P-256 signature validity,
  and an externally pinned signer identity. It does not yet validate portable
  artifact or policy digests because no canonical KHIPU schema in this
  repository defines those fields. The surface conformance runner has a
  separate implemented `szl.khipu.receipt.v1` freshness and parent-link
  contract; those semantics are not generalized by field-name inference.

---

## Viewer Guide by Persona

### For Enterprise Architects
Architecture concerns â€” tenant isolation, auth hardening, encryption, network security.

| Gap ID | Description | Severity | Status |
|--------|-------------|----------|--------|
| KG001 | Cross-tenant vector/RAG retrieval isolation (alloyRetrieval singleton) | P0 | âœ… Resolved Apr-2026 |
| KG002 | Timing-unsafe internal token comparison | P0 | âœ… Resolved Apr-2026 |
| KG015 | No `tenant_id` column in `rag_knowledge_chunks` DB table | P0 | âœ… Resolved Apr-2026 |
| KG014 | `graph-rag.ts` retrieval not propagating tenant ID | P0 | âœ… Resolved Apr-2026 |
| T7 | `totalIndexed` in retrieval responses leaked cross-tenant corpus size | P0 | âœ… Resolved Apr-2026 |
| KG020b | Webhook delivery URL has no SSRF host validation | P1 | âœ… Resolved Apr-2026 |
| KG020c | No virus/malware scanning on object storage uploads | P2 | âœ… Enhanced Apr-2026 (tier-1 signatures + ClamAV-REST/Cloudmersive feature flag) |
| KG020d | No field-level encryption for PII columns | P2 | âœ… Wired Apr-2026 â€” `lib/encryption.ts` AES-256-GCM helper wired to `holdings_inquiries.name` + `.email` (encrypt on INSERT, decrypt on GET/response). Remaining columns + backfill migration = follow-up task #3757 |

**Architecture verdict:** All critical tenant isolation and auth P0 gaps are closed. Residual gaps (SSRF, virus scanning, PII encryption) are tracked and scoped with remediation owners.

---

### For Series A Technical Advisors / Investor Diligence
Risk exposure, compliance posture, diligence readiness.

| Gap ID | Description | Severity | Status |
|--------|-------------|----------|--------|
| KG002 | Timing-unsafe internal token comparison | P0 | âœ… Resolved |
| KG001, KG015 | Multi-tenant data isolation in RAG/AI layer | P0 | âœ… Resolved |
| KG003â€“KG008, KG016, KG017 | Unvalidated write routes / missing structured logging | P0 | âœ… Resolved |
| GAP-001 | Firebase & Google credentials require manual rotation | High | ðŸŸ¡ Runbook ready â€” rotation pending authorized operator. `docs/operations/GAP-001-credential-rotation.md` provides dry-run verification script + step-by-step rotation for all Firebase/Google credentials. |
| KG011 | No CodeQL SAST in CI pipeline | P1 | âœ… Resolved Apr-2026 |
| KG012 | No automated dependency vulnerability review in CI | P1 | âœ… Resolved Apr-2026 |
| KG010 | No automated E2E / integration test suite | P1 | âœ… Resolved Apr-2026 |
| GAP-002 | No CI/CD automated secret scanning | Med | âœ… Resolved Apr-2026 |
| GAP-003 | Android keystore not managed by EAS | Med | âœ… Resolved Apr-2026 |
| VD1 | No responsible disclosure policy / `security.txt` | P2 | âœ… Resolved Apr-2026 (`/.well-known/security.txt` published, RFC 9116 compliant) |
| KG025 | WCAG accessibility not systematically audited | P2 | âœ… Resolved Apr-2026 (`audit/A11OY_ACCESSIBILITY_AUDIT.md` â€” all 11 audited UI routes, F001â€“F007 findings). F007 skip nav implemented in `artifacts/szl-holdings/src/App.tsx` (WCAG 2.4.1 Level A). Lighthouse a11y gate enforced as CI hard-fail. Remaining F001â€“F006 remediations are sprint backlog items. |

**Diligence verdict:** All P0 security gaps identified in the pre-sprint audit are resolved. KG011 (CodeQL SAST), KG012 (dependency review), GAP-002 (secret scanning), and KG010 (E2E regression suite) are now resolved â€” CI security and quality gates are live. Remaining open items (P1â€“P2, High) are scoped, have remediation owners, and do not represent critical blockers for Series A close.

---

### For Incoming VP Engineering
Operational gaps, process health, test coverage, observability, team ownership.

| Gap ID | Description | Severity | Status |
|--------|-------------|----------|--------|
| KG009 | OpenTelemetry exporter not configured for production | P1 | âœ… Resolved Apr-2026 |
| KG010 | No automated E2E / integration test suite | P1 | âœ… Resolved Apr-2026 |
| KG011 | CodeQL SAST not configured in CI | P1 | âœ… Resolved Apr-2026 |
| KG012 | Dependency review not in CI | P1 | âœ… Resolved Apr-2026 |
| KG013 | No `CODEOWNERS` file | P1 | âœ… Resolved Apr-2026 |
| KG018 | 80+ env vars with no formal schema documentation | P2 | âš ï¸ Open â€” Sprint 4 |
| GAP-004 | No `.env.example` files for all artifacts | Low | âœ… Resolved Apr-2026 |
| KG019 | No Lighthouse CI performance regression guard | P2 | âœ… Resolved Apr-2026 (`.lighthouserc.json` + `lighthouse.yml` CI â€” six web artifacts in the current matrix). Accessibility threshold (â‰¥ 90) is a workflow hard error; performance/best-practices/SEO remain advisory warnings. The Lighthouse aggregate check is not currently a required branch-protection context. |
| KG023 | SLI/SLO definitions absent | P2 | âœ… Resolved Apr-2026 (`docs/operations/sli-slo.md` â€” all service tiers defined) |
| KG024 | Large vendor bundle sizes on all web apps (1â€“1.7 MB) | P2 | âœ… Resolved Apr-2026 (`artifacts/szl-holdings/vite.config.ts` â€” `manualChunks`: vendor-charts, vendor-motion, vendor-radix, vendor-tanstack, vendor-icons, vendor-react) |

**VP Engineering verdict:** Core security hardening is complete. CI security gates (KG011/KG012), code ownership (KG013), and E2E regression suite (KG010) are now resolved. Production observability is now wired: OTEL exporter (KG009), Sentry error tracking (KG028), and external uptime monitoring (KG027) are all resolved. SLI/SLO definitions (KG023), Lighthouse CI accessibility hard gate (KG019), WCAG accessibility baseline audit (KG025), bundle size code-splitting (KG024), and PostHog analytics instrumentation (KG030) are all resolved. Highest-priority operational work for the next sprint is: (1) deploy ClamAV REST container to activate tier-2 AV scanning (KG020c), (2) wire PII encryption to remaining DB columns / run backfill migration (KG020d follow-up task #3757), (3) execute Firebase/Google credential rotation per runbook (GAP-001).

---

## Full Gap Registry

### Decision-SLSA Draft Package (Open Evidence and Publication Boundaries)

| ID | Gap | Area | Resolution / Status |
|----|-----|------|---------------------|
| DSLSA-001 | The intended standalone public repository has not been created. | Publication | Resolved â€” `szl-holdings/evidence-doctrine` is public at exact main commit `71ab3b8a4538a106fe0a24146785456fcc8bbe1f`; unauthenticated README retrieval and clean-clone tests were verified. |
| DSLSA-002 | No D-SLSA Zenodo deposition or concept DOI exists. | Publication | Open â€” proposed concept DOI `10.5281/zenodo.19944926` resolves to unrelated Ouroboros Thesis v21 record `10.5281/zenodo.20490218`. D-SLSA requires a new authenticated deposition and newly minted concept DOI. |
| DSLSA-003 | No verified third-party transparency log, byte-identical replay, or offline-verification packet establishes D3 for an estate decision. | Decision evidence | Open â€” the evaluator records absent/unverified evidence and cannot infer D3. |
| DSLSA-004 | No verified hardware-attested execution establishes D4 for an estate decision. | Decision evidence | Partial â€” `@szl/mcp-governor` now implements a fail-closed, signed RATS Attestation Result admission boundary with action/capability nonce binding, freshness, replay defense, and pinned workload/measurement/policy reference values. Unit tests use synthetic keys and do not establish hardware evidence. D4 remains unavailable until an authorized run produces and preserves a real NRAS, SEV-SNP, TDX, or TPM-backed result. |
| DSLSA-005 | The merged standalone-publication proof packet omitted the required commands and exit codes, patch summary, task and actor attribution, screenshot disposition, claim and security checks, proof level, and timestamp. | Proof process | Resolved â€” the append-only 2026-07-29 correction records the missing fields and preserves the original immutable entry. |

### P0 â€” Critical / High (Resolved or Immediate Action)

| ID | Gap | Area | Resolution / Status |
|----|-----|------|---------------------|
| KG001 | `alloyRetrieval` singleton had no tenant partitioning | Security / Multi-tenancy | âœ… Resolved Apr-2026. `tenantId` field added to `RetrievalChunk`; all methods enforce tenant scope. |
| KG002 | Internal service tokens compared with `===` | Security / Auth | âœ… Resolved Apr-2026. Replaced with `crypto.timingSafeEqual`. |
| KG015 | `rag_knowledge_chunks` DB table had no `tenant_id` column | Security / Multi-tenancy | âœ… Resolved Apr-2026. Column + index added; strict SQL predicates enforced. |
| KG003â€“KG008 | Unvalidated write routes / leaked unstructured logs | Input / Observability | âœ… Resolved Apr-2026. Zod schemas + Pino logger applied across all routes. |
| KG014 | `graph-rag.ts` retrieval not propagating tenant ID | Security / Multi-tenancy | âœ… Resolved Apr-2026. `tenantId` threaded to all retrieval calls. |
| KG016â€“KG017 | Ad-hoc field checks and console logging in admin/lib | Input / Observability | âœ… Resolved Apr-2026. Zod and Pino applied. |
| REM-001 | Placeholder credential files in repo | Credentials | âœ… Resolved Apr-2026. Verified and template copies created. |
| REM-002 | `.gitignore` did not cover credential patterns | Credentials | âœ… Resolved Apr-2026. Hardened with comprehensive patterns. |
| REM-003 | No developer docs for secrets | Process | âœ… Resolved Apr-2026. `SECRETS_SETUP.md` created. |
| REM-004 | No security credential hygiene checklist | Process | âœ… Resolved Apr-2026. `SECURITY-CHECKLIST.md` created. |
| GAP-001 | Firebase & Google credentials require manual rotation | Credentials | ðŸŸ¡ Runbook ready Apr-2026 â€” `docs/operations/GAP-001-credential-rotation.md`: dry-run verification script + full step-by-step rotation procedure for all Firebase/Google credentials. Actual rotation to be executed by authorized operator before public launch. |

---

### P1 â€” High (open â€” targeted for Sprint 3)

| ID | Gap | Area | Impact | Mitigation Plan | Owner |
|----|-----|------|--------|-----------------|-------|
| KG009 | OTEL exporter not configured for prod | Observability | No prod tracing | âœ… Resolved Apr-2026. `artifacts/api-server/src/lib/observability.ts` created as canonical OTEL configuration module. `initializeOpenTelemetry()` wired in `index.ts` with OTLP, Azure Monitor, and New Relic exporter support. Set `OTEL_EXPORTER_OTLP_ENDPOINT` (or `AZURE_APP_INSIGHTS_CONNECTION_STRING` for Azure) in production secrets. `validateProductionObservability()` warns at startup if not configured. | Platform |
| KG010 | No automated E2E test suite | Quality | Regression risk | âœ… Resolved Apr-2026. Playwright suite built for flagship governed decision loop â€” 14 test suites covering all nine steps (Signal â†’ Outcome), navigation, and a full walk-through regression guard. CI matrix entry added for every PR. `tests/e2e/governed-decision-loop.spec.ts`. | Engineering |
| KG011 | CodeQL SAST not in CI | Security / CI | SAST coverage gap | âœ… Resolved Apr-2026. `.github/workflows/codeql.yml` scans JS/TS on every PR and weekly schedule. | DevOps |
| KG012 | Dependency review not in CI | Supply Chain | Vulnerable deps risk | âœ… Resolved Apr-2026. `.github/workflows/dependency-review.yml` blocks PRs introducing high/critical CVEs. | DevOps |
| KG013 | No `CODEOWNERS` file | Process | No review ownership | âœ… Resolved Apr-2026. `CODEOWNERS` created mapping all artifacts and route directories to owning teams. | Eng Lead |
| KG020b | Webhook URLs not SSRF validated | Security / SSRF | SSRF risk | âœ… Resolved Apr-2026. `lib/ssrf-guard.ts` enforces blocklist (RFC1918, loopback, link-local 169.254/16 incl. cloud metadata 169.254.169.254, IPv6 ULA/link-local), HTTPS-only scheme, and standard-port restriction. Wired into `webhookEndpointSchema` + `webhookEndpointUpdateSchema` (sync, registration time) and re-checked with DNS resolution in `attemptWebhookDelivery` (async, every delivery â€” defeats DNS rebinding). Optional explicit allowlist mode for enterprise tenants via `WEBHOOK_DELIVERY_ALLOWLIST` env var (comma-separated host suffixes). | Security Lead |
| KG026 | MFA not implemented | Security | Auth risk | **Formally Accepted â€” Apr-2026.** Native TOTP/WebAuthn MFA not implemented. Mitigation: Replit OIDC and Azure AD SSO enforce IdP-level MFA; customers requiring MFA must enforce it at their identity provider. Platform-native MFA (TOTP/WebAuthn) is scoped for enterprise tier launch and tracked on the roadmap. Risk accepted: all enterprise pilots to date require Azure AD SSO with MFA enforced at the tenant. | Security |
| KG027 | External uptime monitoring absent | Ops | Visibility gap | âœ… Resolved Apr-2026. Setup guide added to `OPERATIONS-RUNBOOK.md` Â§ Observability Runbook. Health endpoint `GET /api/health` is live and tested. Runbook documents: Betterstack/UptimeRobot/Datadog Synthetics configuration, 60-second poll interval, 2-consecutive-failure SEV1 threshold, and alert routing to on-call + status page webhook. Set `UPTIME_MONITOR_ID` in production env once monitor is provisioned. | Platform |
| KG028 | Sentry / error tracking not in prod | Observability | Debugging delay | âœ… Resolved Apr-2026. `artifacts/api-server/src/lib/sentry.ts` fully implements Sentry Node.js SDK with Express integration, PostgreSQL tracing, uncaught exception handling, and PII header scrubbing. `initServerSentry()` called at server startup in `index.ts`. Set `SENTRY_DSN` in production secrets to activate. Source maps configured via `sentry.ts` release tagging using `npm_package_version`. See OPERATIONS-RUNBOOK.md Â§ Observability Runbook for verification steps. | Platform |
| AF-001 | `adminGuard` uses `Buffer.equals()` not `crypto.timingSafeEqual` for internal token | Security / Auth | Theoretical timing attack on admin token | âœ… Resolved Apr-2026 (Task #2693). `middlewares/admin-guard.ts` now delegates to `verifyInternalHeader()` which calls `crypto.timingSafeEqual` on HMAC-SHA256 digests of both inputs (`lib/internal-tokens.ts:104-116`), eliminating both timing and length side-channels. Regression test: `__tests__/security-hardening.test.ts` Â§1. | Security Lead |
| AF-003 | `GET /vessels/fleets` routes return all tenants' fleet data without tenant scoping | Security / Multi-tenancy | Cross-tenant data visibility | âœ… Resolved Apr-2026 (Task #1048). All fleet/vessel/route/alert handlers in `routes/vessels.ts` now use `tenantScope()` + `fleetOrgWhere()`/`vesselOrgWhere()`/`getVesselInOrg()` to filter by `org_id`. | Engineering |
| AF-007 | `vessels.*` tables (`vessels_fleets`, `vessels`, positions, cargo, routes) missing `org_id` | Security / Multi-tenancy | DB-level cross-tenant vessel data access | âœ… Resolved Apr-2026 (Task #1048). Migration `lib/db/drizzle/0076_vessels_org_id.sql` adds `org_id` columns + indexes to `vessels_fleets`, `vessels`, and `vessels_alert_rules`; schema declarations in `lib/db/src/schema/vessels.ts`. | Engineering |
| KG030 | PostHog product analytics not yet wired | Analytics | No funnel or feature-adoption data | âœ… Resolved Apr-2026 â€” `artifacts/szl-holdings/src/lib/posthog-init.ts`: `posthog-js@^1.369.1` installed and initialized in `main.tsx`. PII scrubbing via `before_send` hook (removes email, phone, name, address, ip). Gated on `VITE_POSTHOG_KEY` env var â€” noop if key not set. Privacy-safe: `mask_all_text: true`, `mask_all_element_attributes: true`, `disable_session_recording: true`, `respect_dnt: true`. | Product |
| KG031 | Status page at `/status` not yet live | Support Ops | No customer self-service incident visibility | âœ… Resolved Apr-2026 â€” `public-status.ts` registered in API routes; `GET /api/status`, `/api/uptime-history`, incident endpoints live; 5-min health check scheduler + gap backfill active. | Platform |

---

### P2 â€” Medium / Low (open â€” Sprint 4 / roadmap)

| ID | Gap | Area | Impact | Notes |
|----|-----|------|--------|-------|
| GAP-002 | No CI/CD automated secret scanning | Security | Leaked keys risk | âœ… Resolved Apr-2026 â€” `gitleaks` v8.21 added as required CI gate; `.gitleaks.toml` config with allowlists; dual scan (gitleaks + custom pattern matcher) on every PR |
| GAP-003 | Android keystore not in EAS | Mobile Ops | SPOF risk | âœ… Resolved Apr-2026. `eas.json` sets `credentialsSource: "remote"` for production Android/iOS. Firebase credentials uploaded as EAS file secrets (`GOOGLE_SERVICES_JSON`, `GOOGLE_SERVICE_INFO_PLIST`) and read dynamically by `app.config.js`. Google Play service account key stored as EAS string secret (`GOOGLE_SERVICE_ACCOUNT_KEY_JSON`) â€” EAS Submit reads it automatically, no `serviceAccountKeyPath` in `eas.json`. `SECRETS_SETUP.md` rewritten to EAS-first workflow. No local credential files required for any build. |
| KG018 | 80+ env vars â€” no formal schema | Ops | Onboarding friction | âœ… Resolved Apr-2026 â€” ENVIRONMENT_VARIABLES.md created with full schema |
| KG020c | No virus scanning on uploads | Security | Malware risk | âœ… Enhanced Apr-2026 â€” Tier-1 YARA-style signature scanner (EICAR, PE/MZ, ELF, PowerShell, reverse shell) always active. Tier-2 feature flag: set `VIRUS_SCAN_PROVIDER=clamav-rest` (requires `CLAMAV_REST_URL`) or `cloudmersive` (requires `CLOUDMERSIVE_API_KEY`). Safety invariant: external AV failure falls back to signature result. Deploy ClamAV REST container to activate tier-2. |
| KG020d | No field-level encryption for PII | Privacy | Compliance risk | âœ… Wired Apr-2026 â€” `artifacts/api-server/src/lib/encryption.ts`: AES-256-GCM helper. Wired to `holdings_inquiries.name` and `holdings_inquiries.email` in `routes/holdings.ts`: encrypted on INSERT, decrypted on GET + POST response. Graceful degradation when `ENCRYPTION_KEY` is not set. Additional PII columns (carlota inquiries, pipeline contacts) are follow-up task #3757. |
| KG021 | No rate-limit on inquiries | DDoS | Abuse risk | âœ… Resolved Apr-2026 â€” `express-rate-limit` applied to `POST /holdings/inquiries` (10 req/hr per IP) |
| KG023 | SLI/SLO definitions absent | Reliability | No targets | âœ… Resolved Apr-2026 â€” `docs/operations/sli-slo.md` created with SLIs/SLOs for API, web, database, AI, auth, and integrations layers. Error budget methodology documented. |
| KG024 | Large vendor bundle sizes | Performance | Slow load | âœ… Resolved Apr-2026 â€” `artifacts/szl-holdings/vite.config.ts` has `build.rollupOptions.output.manualChunks` splitting: `vendor-charts` (recharts/d3), `vendor-motion` (framer-motion), `vendor-radix` (@radix-ui), `vendor-tanstack` (@tanstack), `vendor-icons` (lucide-react), `vendor-react` (react-dom/react) |
| VD1 | No `security.txt` | Compliance | No disclosure channel | âœ… Resolved Apr-2026 â€” Static file `artifacts/szl-holdings/public/.well-known/security.txt` published (RFC 9116 compliant). API server also serves it via `GET /.well-known/security.txt` in `routes/a2a.ts` (same pattern as `agent-card.json`). Contact: `security@szlholdings.com`. SECURITY.md updated with machine-readable link. |
| GAP-004 | No `.env.example` in all artifacts | Ops | Dev friction | âœ… Resolved Apr-2026 â€” `.env.example` expanded to 175 variables covering all documented env vars in `ENVIRONMENT_VARIABLES.md` |
| TD-001 | PRISM framework naming inconsistency | Tech Debt | Internal confusion | Pulse/Risk/Intel vs People/Revenue/Infra |
| TD-002 | Broken seed scripts (PRISM Counsel) | Tech Debt | Dev friction | Fix recovery table seed scripts |
| TD-003 | DEMO_GUIDE.md said "five primitives" throughout | Doc Accuracy | âœ… Resolved Apr-2026 | Corrected to six primitives (Event Fabric is the 6th) |
| TD-004 | TRUST_CENTER_INDEX.md cited HuggingFace/Qwen3-8B as AI model | Doc Accuracy | âœ… Resolved Apr-2026 (Phase 10â€“13) | TRUST_CENTER_INDEX.md Â§ Model Transparency corrected: HuggingFace/Qwen3-8B reference removed; multi-provider stack (OpenAI, Anthropic, Gemini) documented. See Phase 10â€“13 audit note and incident log entry for evidence. |
| TD-005 | SECURITY.md role list showed 6 of 11 platform roles | Doc Accuracy | âœ… Resolved Apr-2026 | Corrected to full 11-role hierarchy with reference to ACCESS-CONTROL-MATRIX.md |
| TD-006 | PRODUCT-SURFACES.md lists domain-specific mobile apps (aegis-mobile, vessels-mobile, terra-mobile, lyte-mobile, carlota-jo-mobile) that are not registered artifacts | Doc Accuracy | âœ… Resolved Apr-2026 â€” PRODUCT-SURFACES.md Â§ "Domain-Specific Mobile Apps" renamed to "Domain-Specific Mobile Apps â€” Roadmap (Not Yet Built)" with explicit status disclosure: each entry now annotated as "Roadmap â€” not yet built" with planned artifact path marked "(not registered)" and an earliest build window contingent on customer/design-partner demand. Live mobile coverage today is delivered through CORTEX (`artifacts/szl-holdings-mobile`). ARCHITECTURE.md system topology diagram updated to drop the unbuilt mobile clients. EXECUTIVE_LAUNCH_SUMMARY.md RT-010/TD-006 row marked complete. |
| TD-007 | Investor docs (investor-overview.md, platform-thesis.md, go-to-market.md, problem-opportunity.md, why-now.md, why-team.md) all said "five platform primitives" â€” Event Fabric was the 6th (added Apr-2026) | Doc Accuracy | âœ… Resolved Apr-2026 â€” All investor docs updated to "six primitives" with Event Fabric listed explicitly |
| TD-008 | Category naming inconsistent across docs â€” multiple variant terms used across investor-overview.md, platform-thesis.md, CATEGORY_POSITIONING.md, and positioning docs, creating confusion in investor conversations | Doc Accuracy | âœ… Resolved Apr-2026 â€” Canonical name is now "Governed Decision Infrastructure" across all docs: CATEGORY_POSITIONING.md v2.1, INVESTOR_NARRATIVE.md v3.0, MOAT_MAP.md v2.0, MARKET_POSITIONING.md, COMPANY_FACT_SHEET.md, and investor-overview.md. All variant terminology normalized. |
| TD-009 | investor-overview.md Evaluation Path referenced "five architectural abstractions" instead of six | Doc Accuracy | âœ… Resolved Apr-2026 â€” Updated |
| TD-010 | platform-thesis.md Defensibility section still said "Five platform primitives" and Event Fabric was absent from the primitives table | Doc Accuracy | âœ… Resolved Apr-2026 â€” Updated table and all count references |
| TD-011 | Human-readable and machine-readable source-of-truth registries had diverged; the validator measured a removed API layout and was POSIX-shell-dependent | Doc Accuracy / CI | âœ… Resolved Jul-2026 â€” registry v2.0.0 recomputes tracked-tree metrics cross-platform, cross-checks both Markdown tables, labels historical runtime values, defines Doctrine 749/14/163, and runs in `.github/workflows/source-of-truth.yml` |
| KG029 | Integration connector test stub in alloy-integrations | API / Quality | Minor UX gap | `routes/alloy-integrations.ts:345` returns hardcoded "Test not implemented for this integration type" for unsupported integrations â€” implement per-type test logic or document which types are testable |
| KG034 | IP addresses stored in raw form in audit logs and session records | Privacy / GDPR | âœ… Resolved Apr-2026 â€” SHA-256 hashing with configurable salt (`IP_HASH_SALT` env var) applied via `hashIp()` in `lib/audit/src/ip-hash.ts`. Hash is deterministic for correlation but not reversible. Applied to all audit log (`activityLogTable`, `alloyAuditLogTable`, `auditEventsTable`) and session storage paths. See `lib/audit/src/index.ts`, `lib/audit/src/enriched.ts`, `artifacts/api-server/src/lib/auth.ts`, `artifacts/api-server/src/middlewares/session-policy.ts`. |
| AF-010 | Sessions not invalidated on role change (up to 30-day exposure window) | Security / Auth | âœ… Resolved Apr-2026 â€” `revokeUserSessionsOnRoleChange()` exported from `artifacts/api-server/src/middlewares/session-policy.ts`. Automatically called on SCIM group member add/remove/replace operations. New `PUT /admin/users/:userId/roles` admin endpoint performs role replacement and revokes all active sessions with audit trail. |
| KG035 | `package.json` uses semver ranges (`^`) while `pnpm-lock.yaml` pins exact versions | Supply Chain | **Formally Accepted â€” Apr-2026.** `pnpm-lock.yaml` ensures all installs (CI, production) use exact pinned versions. The `^` ranges in `package.json` only affect fresh installs executed without the lockfile, which do not occur in CI or deployment (`pnpm install --frozen-lockfile` is enforced in all pipelines). Dependency vulnerability scanning is provided by the `dependency-review.yml` CI workflow (KG012, resolved). Risk accepted: no action required on `package.json` ranges. |
| KG032 | `lib/observability/src/collector.ts` seeds simulated data in constructor | Observability / Analytics | Domain app dashboards display synthetic data | Wire live API signals to replace `seedSimulatedData()` call (OBS-008) |
| KG033 | `OBSERVABILITY_ARCHITECTURE.md` covers decision-fabric surfaces only; no single doc covers production infra observability (OTEL config, logging pipeline, metrics, alerting) | Docs / Observability | Onboarding friction for new VP/Platform lead | Add Â§Production Infrastructure Observability section to OBSERVABILITY_ARCHITECTURE.md (OBS-006) |
| RD-001 | SOC 2 Type II / FedRAMP readiness | Compliance | Sales blocker | **SOC 2 Type II â€” Not started (corrected 2026-11-13).** SZL Holdings has no SOC 2 report and no auditor engagement. A Type II is planned; see [soc2-audit.md](../security/soc2-audit.md) and [SENTRA-01-soc2-type-2-plan.md](../trust/SENTRA-01-soc2-type-2-plan.md). FedRAMP remains a post-revenue roadmap item. |
| RD-002 | Horizontal scaling / Load testing | Infra | Scale risk | Validate Azure autoscale under load |

---

### Phase 4â€“5: Flow & Testing Gaps (added Apr-2026)

#### Flow Audit Gaps

| ID | Gap | Area | Severity | Status |
|----|-----|------|----------|--------|
| FLOW-001 | No new-user guided onboarding wizard â€” FIRST_10_MINUTES.md describes ideal state; actual UI has sparse empty states | Onboarding | P1 | âœ… Resolved Apr-2026. Hosted four-step onboarding wizard shipped at `/lyte/onboarding` (`artifacts/lyte-command-center/src/pages/onboarding.tsx`). Steps: org setup, one-click demo seed, first-view orientation, governed decision loop walkthrough. Empty-state banner on Lyte Overview deep-links new users into the wizard until completion is recorded in browser storage. RT-005 also closed (GETTING_STARTED.md updated to reference hosted wizard, no longer requires `pnpm seed:demo`). |
| FLOW-002 | Live billing integration not fully wired for all billing flows | Billing | P1 | âš ï¸ Open â€” Sprint 3 |
| FLOW-003 | No SLA enforcement automation in support intake flow | Support Ops | P2 | âš ï¸ Open â€” Sprint 4 |
| FLOW-004 | No escalation path for timed-out approvals | Approvals | P2 | âš ï¸ Open â€” Sprint 4 |

#### Test Quality Gaps

| ID | Gap | Area | Severity | Status |
|----|-----|------|----------|--------|
| TG-001 | No tests for billing event flows | Quality | P1 | âš ï¸ Open â€” Sprint 3 |
| TG-002 | No tests for webhook delivery | Quality | P1 | âš ï¸ Open â€” Sprint 3 |
| TG-003 | Admin-only route tests incomplete | Quality | P1 | âš ï¸ Open â€” Sprint 3 |
| TG-004 | Approval escalation not tested | Quality | P1 | âš ï¸ Open â€” Sprint 3 |
| TG-005 | Object storage tenant isolation not tested | Quality / Security | P2 | âš ï¸ Open â€” Sprint 4 |
| TG-006 | GraphQL resolver tenant scoping partial | Quality / Security | P2 | âš ï¸ Open â€” Sprint 4 |
| TG-007 | No automated E2E tests for mobile (Expo / CORTEX) | Quality | P2 | âš ï¸ Open â€” Sprint 4 |
| TG-008 | Systematic WCAG accessibility testing absent (KG025) | Quality / Compliance | P2 | âœ… Resolved Apr-2026 â€” `audit/A11OY_ACCESSIBILITY_AUDIT.md` covers all 11 audited UI routes; F001â€“F007 findings documented with WCAG criteria and remediation plan |

#### Test Fixes (resolved in Phase 4â€“5 audit)

| ID | Fix | Status |
|----|-----|--------|
| AF-T001 | `cortex-inca-smoke.test.ts` excluded from unit test config (requires live DB â€” belongs in integration only) | âœ… Fixed Apr-2026 |
| AF-T002 | `api-version.ts` error messages updated to match test contract â€” 4 previously failing tests now pass | âœ… Fixed Apr-2026 |

---

## Disposition Summary

| Severity | Total | Resolved | Open |
|----------|-------|----------|------|
| P0 â€” Critical / High | 11 | 10 | 1 |
| P1 â€” High | 14 | 6 | 8 |
| P2 â€” Medium / Low | 30 | 9 | 21 |
| Flow Audit Gaps (Phase 4â€“5) | 4 | 0 | 4 |
| Test Quality Gaps (Phase 4â€“5) | 8 | 2 | 6 |
| **Total** | **72** | **28** | **44** |

> **April 2026 Phase 0â€“1 audit note:** Full operational audit (Phases 0â€“1) completed. Deliverables produced: FULL_SYSTEM_INVENTORY.md, AUDIT_FINDINGS_REGISTER.md, OUT_OF_SCOPE_REGISTER.md, ENVIRONMENT_VARIABLES.md, updated .env.example. KG018 (env var schema) resolved by ENVIRONMENT_VARIABLES.md. GAP-004 (.env.example) resolved by comprehensive update. KG029 (alloy-integrations test stub) newly cataloged. TD-004 remains re-opened. No new P0/P1 security findings discovered. No hardcoded credentials found in source. All GitHub Actions workflows remain SHA-pinned. Net P2 change: +2 gaps added, +2 resolved. See LAUNCH_BLOCKERS.md for the full pre-launch blocker register.
>
> **April 2026 Phase 2â€“3 audit note:** Architecture, Auth & Tenancy hardening audit completed. Three new P1 gaps discovered: AF-001 (adminGuard timing-unsafe token compare), AF-003 (vessels fleet routes cross-tenant), AF-007 (vessels DB schema missing org_id). Seven additional P2 findings documented in AUDIT_FINDINGS_REGISTER.md. Net change: +3 P1 open gaps. Full findings in AUDIT_FINDINGS_REGISTER.md and CONTROL_PLANE_ARCHITECTURE.md.
>
> **April 2026 Phase 4â€“5 audit note:** Flow audit and quality pass completed. 4 new flow gaps and 8 test quality gaps documented. 2 test gaps resolved in this sprint (cortex-inca-smoke config fix, api-version error message fix). All lint warnings documented as baseline (4,519 warnings, 0 errors). Full findings in AUDIT_FINDINGS_REGISTER.md.
>
> **April 2026 Phase 6â€“9 audit note:** Observability, billing, support operations, and release safety audit completed. All 25 deliverable documents verified present and substantive. 2 new P1 gaps added: KG030 (PostHog not wired) and KG031 (status page not live). 2 new P2 gaps added: KG032 (observability collector uses simulated data) and KG033 (no unified production infra observability doc). 1 existing gap clarified: BIL-001 notes Stripe is test-mode only (cross-reference DATA-009). Release safety documentation (RELEASE_CHECKLIST.md, DEPLOYMENT-GUIDE.md, ENVIRONMENT_VALIDATION.md, ROLLBACK_PLAYBOOK.md, LAUNCH_DAY_RUNBOOK.md, GO_NO_GO_CHECKLIST.md) is all production-quality. CI pipeline is comprehensive with 14 workflows all SHA-pinned. No new P0 findings. Full findings in AUDIT_FINDINGS_REGISTER.md Â§Phase 6â€“9.
>
> **April 2026 Phase 10â€“13 audit note (FINAL):** Trust Center, diligence, docs, commercial/demo coherence, and 9-perspective adversarial red-team review completed. TD-004 fixed: TRUST_CENTER_INDEX.md model transparency corrected (HuggingFace/Qwen3-8B reference removed; multi-provider stack documented). 9 new actionable gaps added (RT-003, RT-005â€“RT-011, RT-017). 4 additional observations confirmed existing P1 gaps (no new P0/P1 security findings discovered). All commercial docs (DEMO_STRATEGY.md, EXECUTIVE_DEMO.md, OPERATOR_DEMO.md, TECHNICAL_DEMO.md, SALES_NARRATIVE.md, OBJECTION_HANDLING.md, CUSTOMER_SUCCESS_PLAYBOOK.md, GO_TO_MARKET_MOTION.md, PROOF_OF_VALUE_PLAYBOOK.md, DESIGN_PARTNER_PROGRAM.md) passed commercial coherence audit â€” no fabricated readiness claims found. Full red-team findings in AUDIT_FINDINGS_REGISTER.md Â§ Phase 10â€“13. Final executive summary with go/no-go recommendation in EXECUTIVE_LAUNCH_SUMMARY.md.
>
> **April 2026 Production Observability Sprint note:** Three P1 pre-deploy blockers resolved: KG009 (OTEL exporter), KG027 (external uptime monitoring), KG028 (Sentry error tracking). Deliverables: `artifacts/api-server/src/lib/observability.ts` (canonical OTEL configuration module with startup validation and status reporting), `OPERATIONS-RUNBOOK.md` Â§ 5.3 Production Observability Runbook (Sentry, OTEL, and uptime monitor setup + verification steps), `DEPLOYMENT-GUIDE.md` observability environment variables. P1 open count reduced from 11 â†’ 8. Net change: +3 P1 resolved.
>
> **April 2026 Phase 10â€“11 Category Leadership & Final Diligence audit note:** Seven stakeholder lens diligence review conducted (enterprise security architect, platform buyer, AI governance stakeholder, operator lead, Series A technical advisor, VP Engineering, category-savvy product strategist). Key findings and resolutions: (1) TD-007: "Five primitives" inconsistency in 6 investor docs â€” resolved, all updated to "six primitives" with Event Fabric listed. (2) TD-008: Category naming inconsistency â€” canonical name established as "Governed Decision Infrastructure" across CATEGORY_POSITIONING.md v2.1, INVESTOR_NARRATIVE.md v3.0, MOAT_MAP.md v2.0, and investor-overview.md. Historical references to "Infrastructure" and "Intelligence" remain in some docs as variant terminology. (3) TD-009, TD-010: Residual primitive count errors in platform-thesis.md and investor-overview.md evaluation path â€” resolved. (4) MOAT_MAP.md updated to v2.0. (5) INVESTOR_NARRATIVE.md updated to v3.0 with Forge, Decision Fabric, and OS category framing. (6) TECHNICAL_DILIGENCE_PACKET.md footer updated to reflect complete 13-phase audit. Net P2 change: +4 gaps added, all 4 resolved. No new P0/P1 findings.

---

## Related Documents

### Phase 0â€“1 Audit Deliverables (created Apr 2026)
- `FULL_SYSTEM_INVENTORY.md` â€” exhaustive catalog of all apps, packages, routes, schemas, integrations, scripts, CI, docs
- `AUDIT_FINDINGS_REGISTER.md` â€” all findings with ID, category, severity, location, impact, fix status, manual review needed, blocking status
- `OUT_OF_SCOPE_REGISTER.md` â€” all deferred/out-of-scope items with disposition guidance
- `ENVIRONMENT_VARIABLES.md` â€” complete env var reference (~150 documented vars) with required/optional status, defaults verified against source
- `.env.example` â€” updated developer template with 175 variables, one-to-one with ENVIRONMENT_VARIABLES.md

### Launch Readiness Documents (created Apr 2026)
- `LAUNCH_BLOCKERS.md` â€” authoritative list of items that block public launch
- `PUBLIC_LAUNCH_READINESS.md` â€” launch bar definitions across 10 dimensions
- `GO_NO_GO_CHECKLIST.md` â€” final launch decision checklist
- `OPERATIONAL_READINESS_SCORECARD.md` â€” red/yellow/green readiness scorecard
- `EXECUTIVE_LAUNCH_SUMMARY.md` â€” launch readiness summary for leadership and investors

### Security and Credential Documents
- `SECURITY-CHECKLIST.md` â€” full control inventory and credential hygiene
- `SECRETS_SETUP.md` â€” instructions for handling secrets and credentials

### Phase 4â€“5 QA Documents (created Apr 2026)
- `FLOW_AUDIT_MATRIX.md` â€” per-flow audit state across all user and admin flows
- `TEST_STRATEGY.md` â€” testing philosophy, coverage targets, and gap plan
- `SMOKE_TEST_PLAN.md` â€” minimum smoke suite for every deployment
- `REGRESSION_RISK_REGISTER.md` â€” high-risk logic requiring regression coverage
- `QA_SIGNOFF_CHECKLIST.md` â€” release gate checklist

### Phase 6â€“9 Ops, Billing & Release Documents (verified Apr 2026)

**Observability & Analytics:**
- `OBSERVABILITY_ARCHITECTURE.md` â€” decision-fabric observability surfaces
- `AI_RUNTIME_OBSERVABILITY.md` â€” AI telemetry and GenAI trace conventions
- `ANALYTICS-EVENTS.md` â€” canonical event taxonomy with funnel definitions
- `NORTH_STAR_METRICS.md` â€” governed decisions as the north star metric
- `EXECUTIVE_SCORECARD.md` â€” board-quality weekly/monthly scorecard framework
- `CUSTOMER_HEALTH_MODEL.md` â€” 5-signal composite health score (0â€“100) per tenant
- `LAUNCH_ANALYTICS_PLAN.md` â€” Day 0/1/7/30 measurement plan with benchmarks

**Billing & Commercial:**
- `BILLING_ARCHITECTURE.md` â€” Stripe integration, entitlement middleware, billing state
- `ENTITLEMENTS_MODEL.md` â€” plan tiers, feature gating, domain pack access model
- `PLAN_MATRIX.md` â€” quick-reference feature comparison across all tiers
- `PRICING_PACKAGING.md` â€” commercial pricing, packaging, and discount structure
- `REVENUE_MODEL.md` â€” ARR model, expansion vectors, and revenue forecasting
- `LAND_AND_EXPAND.md` â€” land/expand motion, expansion triggers, and playbook

**Support & Incident Operations:**
- `SUPPORT_OPERATIONS.md` â€” channels, tiers, SLAs, and staffing model
- `INCIDENT_COMMAND_PLAYBOOK.md` â€” IC role, phases, communications, review process
- `SEVERITY_MODEL.md` â€” P0â€“P3 classification with qualifying criteria and response targets
- `STATUSPAGE_PLAN.md` â€” status page architecture (planned) with Betterstack/Instatus guidance
- `CUSTOMER_ESCALATION_MATRIX.md` â€” who to contact, when, and how for each scenario
- `RUNBOOK_COMMON_FAILURES.md` â€” step-by-step recovery for known failure modes
- `SUPPORT_HANDOFF_GUIDE.md` â€” IC transfer and shift-handover procedures

**Release Safety:**
- `RELEASE_CHECKLIST.md` â€” comprehensive pre-release gate with staged rollout plan
- `DEPLOYMENT-GUIDE.md` â€” Replit + Azure deployment procedures with hard blockers
- `ENVIRONMENT_VALIDATION.md` â€” Stage 1 (devâ†’staging) and Stage 2 (stagingâ†’prod) gates
- `ROLLBACK_PLAYBOOK.md` â€” rollback criteria, procedures for Replit + Azure, DB rollback
- `LAUNCH_DAY_RUNBOOK.md` â€” T-48h, T-0, T+24h/72h launch operations
- `GO_NO_GO_CHECKLIST.md` â€” 7-section launch decision tool with binary pass/fail criteria

### Phase 10â€“13 Trust, Docs & Commercial Documents (verified/updated Apr 2026)
- `TRUST_CENTER_INDEX.md` â€” buyer-facing security, AI governance, and compliance hub (TD-004 corrected this sprint)
- `TECHNICAL_DILIGENCE_PACKET.md` â€” complete investor/advisor technical diligence packet
- `SHARED_RESPONSIBILITY_MODEL.md` â€” operational posture and shared responsibility model
- `PRIVACY_OVERVIEW.md` â€” GDPR/CCPA privacy framework overview
- `AI_GOVERNANCE.md` â€” buyer-facing AI governance posture
- `COMPANY_FACT_SHEET.md` â€” concise company overview for press/investors
- `SERIES_A_READINESS.md` â€” honest Series A readiness assessment
- `DOCS_HOME.md` â€” documentation home page
- `GETTING_STARTED.md` â€” developer and operator quick start
- `END_USER_GUIDE.md` â€” end-user operational guide
- `FAQ.md` â€” frequently asked questions
- `FEATURE_OVERVIEW.md` â€” complete feature surface overview
- `CONTRIBUTING.md` â€” developer contribution guide
- `DEMO_STRATEGY.md` â€” demo strategy for all three audiences
- `EXECUTIVE_DEMO.md` â€” investor/executive demo script
- `OPERATOR_DEMO.md` â€” operator audience demo script
- `TECHNICAL_DEMO.md` â€” technical partner demo script
- `DESIGN_PARTNER_PROGRAM.md` â€” design partner program terms and engagement model
- `PROOF_OF_VALUE_PLAYBOOK.md` â€” POV engagement methodology
- `GO_TO_MARKET_MOTION.md` â€” GTM motion documentation
- `SALES_NARRATIVE.md` â€” sales narrative and positioning
- `OBJECTION_HANDLING.md` â€” objection handling guide
- `CUSTOMER_SUCCESS_PLAYBOOK.md` â€” customer success methodology
- `EXECUTIVE_LAUNCH_SUMMARY.md` â€” **final go/no-go decision package** (all 13 executive outputs)

### Implementation References
- `lib/db/migrations/0001_add_tenant_id_to_rag_knowledge_chunks.sql` â€” DB migration for tenant isolation
- `artifacts/api-server/src/lib/validation.ts` â€” `validateBody` / `validateQuery` / `validateParams` helpers
- `lib/ai-engine/src/retrieval/alloy-retrieval.ts` â€” tenant-scoped retrieval implementation

### Audit Archive
- `docs/audit/series-a-full-audit.md` â€” authoritative series A full audit
- `docs/audit/series-a-gap-register.md` â€” detailed gap register with GAP-001 through GAP-015
- `docs/audit/series-a-out-of-scope-register.md` â€” series A out-of-scope register
- `docs/audit/mock-stub-placeholder-register.md` â€” complete mock/stub/placeholder inventory
- `docs/audit/omega-audit-findings.md` â€” Omega Phase 0 baseline findings

---

## Incident Log

- **2026-09-30 (P0 exact-source browser gap closed locally):** Source
  `683c13a1ec3ddfc0a347c103a242ae0c8a17ea46`, including protected base
  `402c9876c032a9bb532f0a3d1f997aa3254c7653`, passed the owned build, 155 browser
  states and 75 screenshots with zero failures. All source/image/receipt/manifest
  bindings were independently checked and retained. Earlier missing-browser,
  ENOSPC and timeout attempts remain failed historical observations. Protected
  admission/hosted CI and full operational readiness are not inferred. The latest
  independently deployed A11oy Python status still reports
  `BLOCKED/github_inventory_unavailable` despite signed persistent receipts.
  Lambda #57/#58 merged normally and its separate v0.2.0 model-mirror receipt
  was recovered; that is not first-class kernel or model-quality qualification.
  Complete proof: `audit/P0_SERIES_A_SOURCE_ALIGNMENT_20260929.md`.

- **2026-09-29 (P0 publication and operational boundary):** The complete signed
  implementation and September 25 proof were normally pushed to the existing
  task branch at `4d44542e967eb341b05418f8a0bc550b882bf1dc`; remote identity and
  GitHub signature verified. Fresh production build and scoped JS/TS/Python
  checks passed. Current browser qualification is blocked by missing Chromium
  and disk exhaustion; earlier screenshots are not relabeled. PR #601 remains
  closed, and the published head has no Actions runs in the branch/commit query.
  The documented lib/a11oy-fabric-py path is absent; actual Python checks cover
  readiness, substrate workers, Live-Wires and Wire-D. The independently served
  A11oy product still reports absent signer/unminted receipt; a11oy.net remains
  static. No provider or production gap is closed by branch publication.
  Exact commands, source mappings and limits:
  `audit/P0_SERIES_A_SOURCE_ALIGNMENT_20260929.md`.

- **2026-09-25 (P0 current-source completion):** The protected-base successor
  `c62cac56e4ea84ccff641e0cc119bfe67278e577` passed 75 source-bound captures and
  155 browser states after correcting capture's lazy-route readiness race.
  Fresh runtime 37/37, shared contracts 190/190, source/helper 23/23, browser
  layout 9/9 and four scoped typechecks passed. Evidence is local/non-authoritative;
  strict claims still lacks Vessels/AIS authority, and aggregate/hosted/provider/
  deployment gates remain open. See `audit/P0_SERIES_A_PRODUCT_UPGRADE_20260925.md`.

- **2026-09-24 (P0 product upgrade):** Source `6ca620d578c39a9b97a47259445782bf6b58f159`
  closes the scoped responsive clipping, mobile navigation and replay pause/resume
  gaps with 155 local interaction states and 75 source-bound screenshots. This is
  local fixture/product evidence, not production readiness. Vessels/AIS strict
  claims remains blocked without provider authority; aggregate typecheck is not
  qualified; exact-head hosted CI, protected promotion, provider publication and
  deployment remain separate. See `audit/P0_SERIES_A_PRODUCT_UPGRADE_20260924.md`.

- **2026-08-30 (A11oy Atelier Turn Capsule v1):** Source now defines idempotent reservation/replay, a tenant-scoped hash-linked capsule chain, verification, staged commit, pending recovery, an optional encrypted local adapter, explicit browser Resume/New session controls, and fail-closed production continuity. Restart continuity applies only when the absolute directory and 32-byte key are configured, the same key is retained, and one runtime process uses one host. Twenty-four hours is a logical maximum retrieval window; physical purge runs on startup, continuity operations, and a 15-minute service sweep, not while the host is off. The default store and `EvidenceLedger` remain non-durable. Distributed coordination, production identity, deployment, direct xAI API witness, and independent runtime witness remain open evidence states. Configurable shared-proxy ports avoid local listener conflicts but do not establish upstream availability.

- **2026-08-26 (A11oy Atelier local integration):** A11oy Atelier is locally wired through the governed runtime route, deterministic capability policy, xAI API/local Grok Build adapters, EvidenceLedger receipt append, tenant-scoped working memory, CLI, health surface, and A11oy UI. A live local Grok 4.6 witness and browser witness passed. Remaining gaps are production deployment witness, production identity binding, durable external ledger/session persistence, direct xAI API witness, and CI at the eventual remote exact head. Local health or inference evidence must not be reported as deployment.


- **2026-07-28 (PR #524 post-merge Commitlint policy failure):** Protected main
  contains the exact reviewed attestation hardening tree at
  `3daa582026778294a90f07474294de72d2063012`. Commitlint failed after merge on
  source commit `9d74488d40e44a6ff88dab94aa2146f7f7388216` because a body line exceeded
  100 characters. The code checks named in the receipt above passed, but #524
  is not an all-green PR. History was preserved; the policy failure is
  remediated forward through this signed audit record and compliant future
  commits.

- **2026-07-25 (FRONTIER V2 Wave 1 Truth Lock):** TD-011 resolved. Live
  tracked-tree inspection found material drift between `SOURCE_OF_TRUTH.md`,
  `audit/source-of-truth.json`, and the current runtime layout. The canonical
  registry was rebuilt at v2.0.0, Doctrine `749/14/163` was split into labelled
  metrics, ambiguous governance vocabulary was defined in `docs/GLOSSARY.md`,
  and dependency-free drift validation was added to CI. Runtime/database values
  not refreshed in this pass are retained only as historical snapshots.

- **2026-04-16 (Phase 4â€“5 Flow & Quality Audit):** Flow audit and quality pass completed. All major user/admin flows documented in FLOW_AUDIT_MATRIX.md. 4 new flow gaps (FLOW-001â€“004) and 8 test quality gaps (TG-001â€“008) added to register. 2 test defects fixed: cortex-inca-smoke excluded from unit config; api-version error messages corrected (4 failing tests now pass). Lint baseline documented: 4,519 warnings, 0 errors. Full findings in AUDIT_FINDINGS_REGISTER.md. New QA docs created: TEST_STRATEGY.md, SMOKE_TEST_PLAN.md, REGRESSION_RISK_REGISTER.md, QA_SIGNOFF_CHECKLIST.md.

- **2026-04-16 (Phase 6â€“9 Ops, Billing & Release Audit):** Observability, analytics, billing, support operations, incident response, and release safety audit completed. All 25 deliverable documents verified present and substantive. New gaps cataloged: KG030 (PostHog not wired), KG031 (status page not live), KG032 (observability collector seeds simulated data), KG033 (no unified prod infra observability doc). Billing documentation (BILLING_ARCHITECTURE.md, ENTITLEMENTS_MODEL.md, PLAN_MATRIX.md, PRICING_PACKAGING.md, REVENUE_MODEL.md, LAND_AND_EXPAND.md) verified complete and accurate. Support operations documentation (SUPPORT_OPERATIONS.md, INCIDENT_COMMAND_PLAYBOOK.md, SEVERITY_MODEL.md, STATUSPAGE_PLAN.md, CUSTOMER_ESCALATION_MATRIX.md, RUNBOOK_COMMON_FAILURES.md, SUPPORT_HANDOFF_GUIDE.md) verified production-quality. Release safety documentation (RELEASE_CHECKLIST.md, DEPLOYMENT-GUIDE.md, ENVIRONMENT_VALIDATION.md, ROLLBACK_PLAYBOOK.md, LAUNCH_DAY_RUNBOOK.md, GO_NO_GO_CHECKLIST.md) verified production-quality with real pass/fail criteria. CI pipeline verified: 14 workflows all SHA-pinned. No new P0 security findings. KNOWN-GAPS.md updated to rev 7.

- **2026-04-16 (Phase 0â€“1 Operational Audit):** Full exhaustive inventory and repo/secret hygiene audit completed. No hardcoded credentials found in source â€” all secrets use `process.env.*`. All 13 GitHub Actions workflows confirmed SHA-pinned. New deliverables created: FULL_SYSTEM_INVENTORY.md (complete platform catalog â€” 15 artifacts, 40 lib dirs, 18 packages, 225 route files, 13 CI workflows, scripted verification appendix), AUDIT_FINDINGS_REGISTER.md (51 findings with Impact and Manual Review Needed columns), OUT_OF_SCOPE_REGISTER.md (20 deferred items), ENVIRONMENT_VARIABLES.md (~150 vars documented with source-verified defaults), .env.example expanded to 175 vars. KG018 and GAP-004 resolved by new docs. KG029 (alloy-integrations test stub) newly cataloged. virusScan.ts confirmed as explicit stub (KG020c). SESSION_TTL_MS default corrected to 604800000 (7 days) per env-config.ts. KNOWN-GAPS.md updated (rev 6).

- **2026-04-16 (Phase 0 Launch Readiness):** Phase 0 launch readiness audit completed. All committed mobile credential files confirmed as placeholders â€” no active key material detected. Manual rotation of Firebase/Google credentials required as precautionary measure (GAP-001 / LB-001). TD-004 re-opened: TRUST_CENTER_INDEX.md model reference not corrected despite being marked resolved. Full audit findings documented in LAUNCH_BLOCKERS.md, PUBLIC_LAUNCH_READINESS.md, GO_NO_GO_CHECKLIST.md, OPERATIONAL_READINESS_SCORECARD.md, and EXECUTIVE_LAUNCH_SUMMARY.md.

- **2026-04-16 (Phase 2â€“3 Architecture/Auth/Tenancy):** Architecture, Auth & Tenancy hardening audit completed. Three new P1 gaps discovered: AF-001 (adminGuard timing-unsafe token compare), AF-003 (vessels fleet routes cross-tenant), AF-007 (vessels DB schema missing org_id). Seven additional P2 findings logged in AUDIT_FINDINGS_REGISTER.md. New documents created: DEPENDENCY_MAP.md, AUDIT_FINDINGS_REGISTER.md, CONTROL_PLANE_ARCHITECTURE.md.

- **2026-04-16 (Phase 10â€“13 Trust, Docs, Commercial, Red-Team â€” FINAL):** Final audit phases completed. Trust Center content reviewed and corrected: TD-004 resolved â€” TRUST_CENTER_INDEX.md model transparency updated from incorrect HuggingFace/Qwen3-8B reference to accurate multi-provider stack (OpenAI, Anthropic, Gemini). Self-serve documentation audit completed: 4 new doc gaps cataloged (RT-005 through RT-008). Commercial/demo coherence audit passed: all 10 commercial docs verified against live product capabilities â€” no fabricated readiness claims found. 9-perspective adversarial red-team review completed: no new P0 or P1 security findings discovered; 5 new P2 actionable gaps surfaced (RT-003, RT-009â€“RT-011, RT-017). Final cumulative audit totals: 106 total findings across all phases, 13 resolved, 93 open (includes INFO/PASS observations). EXECUTIVE_LAUNCH_SUMMARY.md updated with all 13 required executive outputs. KNOWN-GAPS.md rev 7 (final).

- **2026-04-17 (Phase 10â€“11 Category Leadership & Final Diligence):** Seven stakeholder lens diligence review completed. Category named canonically as "Governed Decision Infrastructure" â€” CATEGORY_POSITIONING.md updated to v2.1 with three new sections (why legacy observability is insufficient, why generic AI copilots are insufficient, why automation without proof/policy is insufficient). INVESTOR_NARRATIVE.md updated to v3.0 (Forge governed agent lifecycle, Decision Fabric, category OS framing). MOAT_MAP.md updated to v2.0. MARKET_POSITIONING.md updated to v2.0. COMPANY_FACT_SHEET.md updated. TECHNICAL_DILIGENCE_PACKET.md footer updated to reflect full 13-phase audit completion. 4 new P2 doc accuracy gaps catalogued (TD-007 through TD-010), all 4 resolved. Six investor docs corrected from "five primitives" to "six primitives" with Event Fabric explicitly listed. KNOWN-GAPS.md rev 8 (final category elevation pass).

- **2026-04-25 (A11OY Operationalization Sweep â€” Task #3489):** Full operationalization sweep completed. Gaps fully closed: VD1 (security.txt published RFC 9116 compliant at web + API origins, SECURITY.md updated), KG019 (Lighthouse CI confirmed; accessibility upgraded from warn to hard error gate), KG020c (virusScan.ts enhanced: tier-1 YARA-style signatures + tier-2 ClamAV-REST/Cloudmersive feature flag), KG023 (sli-slo.md confirmed), KG024 (manualChunks bundle splitting confirmed in szl-holdings vite.config), KG025 (A11OY_ACCESSIBILITY_AUDIT.md â€” all 11 audited UI routes), KG030 (posthog-init.ts confirmed: posthog-js installed with PII scrubbing), KG031 (public-status.ts registered). Gaps partially closed: KG020d (lib/encryption.ts helper â€” DB columns not yet wired; deferred to #3757). GAP-001 runbook ready (docs/operations/GAP-001-credential-rotation.md â€” actual rotation requires authorized operator). Four Pathfinder audit reports: Context Pack, Release Readiness Score (77.2/100), Screenshot Freshness (65/100), Public Claim Safety (82/100). Proof Packet: audit/A11OY_OPERATIONALIZATION_PROOF.md. Workflow status: 12/15 running; 3 platform-level port conflicts. KNOWN-GAPS.md updated to rev 12.

- **2026-04-17 (Diligence Security Gap Remediation Sprint):** Five pre-commercial security gaps from the diligence review resolved or formally accepted. (1) **MFA (KG026)** â€” Formally accepted. IdP-level MFA via Azure AD SSO is the enforced control; platform-native MFA scoped for enterprise tier. (2) **IP address storage (KG034)** â€” Resolved. `hashIp()` in `lib/audit/src/ip-hash.ts` applies SHA-256 with configurable salt before all audit and session IP storage. Raw IPs never reach the DB. (3) **Input validation (KG003â€“KG008)** â€” Confirmed resolved. All high-traffic write routes verified to have Zod `validateBody()` applied (already resolved in Apr-2026 hardening sprint). (4) **Session revocation on role change (AF-010)** â€” Resolved. `revokeUserSessionsOnRoleChange()` added to `session-policy.ts`; wired into SCIM group member operations and new `PUT /admin/users/:userId/roles` endpoint. (5) **Dependency pinning (KG035)** â€” Formally accepted. `pnpm-lock.yaml` provides exact pinning; `pnpm install --frozen-lockfile` used in all CI/deploy pipelines; dependency vulnerability scanning via KG012. KNOWN-GAPS.md rev 9.

---

## 2026-10-13 workflow security source reconciliation

Current main already has the stronger fail-closed CodeQL merge-ref and paginated alert validation gate. This candidate preserves it and corrects the post-deployment checkout to evaluate the event SHA as an Actions expression while disabling persisted checkout credentials. The existing release-security contract suite covers the checkout binding. See [the bounded proof packet](../../audit/SECURITY_WORKFLOW_REPAIR_2026-10-05.md).

Protected admission and successful hosted deployment/smoke evidence remain separate gates. This source repair does not claim production readiness or dismiss any advisory.

## 2026-10-13 screenshot diagnostic reconciliation

The retained October 3 P0 receipt is published in
`audit/P0_SERIES_A_EXECUTION_RECONCILIATION_20261003.md`; its failures and
screenshots retain their dated source identities. Candidate preparation now
names rejected source write-denial, pnpm execution/write-denial and pnpm
inventory assertions while preserving the current workspace isolation and
all fail-closed predicates. Fixed command doubles test diagnostics only.
The historical application register is preserved as superseded; hosted
capture, deployment and runtime qualification still require fresh evidence.


## 2026-10-14 public-surface observation refresh

The fresh bounded readback in `audit/PUBLIC_SURFACE_READBACK_2026-10-14.json`
supersedes the October 13 HTTP 403 observations for the 19 product-domain
entries. Twelve now return HTTP 200 and retain their reviewed mixed,
documentation or live route classifications; seven retired routes return
HTTP 404 and remain `UNAVAILABLE`. This closes the observed 403 route gap
only. It does not establish authenticated workflows, external effects,
storage durability or aggregate readiness.

`audit/PUBLIC_SURFACE_REFRESH_2026-10-14.md` records verification of the
immutable Killinchu publisher manifest, exact workflow/source attestation,
and current endpoint binding. The strict status, body and identity checks
remain enforced. Previous evidence and failures remain dated history.

## 2026-10-13 public-surface observation and verifier reconciliation

The fresh bounded readback in `audit/PUBLIC_SURFACE_READBACK_2026-10-13.json`
records all 29 approved surfaces and 31 HTTP hops at 18:04â€“18:05 UTC. From
that observation route, all 19 `a-11-oy.com` entries returned Cloudflare HTTP
403 with error 1010. Their registry state is `UNAVAILABLE`; their origin
runtime, authorization, and route existence could not be observed. This is
an observation-route limitation, not evidence of a global outage. The derived
zero customer-facing products is scoped to these observations. No access
control was bypassed to obtain a different verdict.

The six `a11oy.net` entries returned their expected static documentation or
metadata, with exact 301 canonicalization for `/chat` and `/code`. The
independent source witness identified Pages source
`2ed4a76edfb8925bf0611f00ee9d9e4943a026c0`. Same-session edge receipts still
show eight required response headers absent: CSP, HSTS, X-Content-Type-Options,
Referrer-Policy, Permissions-Policy, X-Frame-Options, COOP, and CORP. The
current domain receipt supersedes older TLS/DNSSEC/Pages claims only for the
checks it actually records; HTTP 200 and source identity do not close edge
header delivery or qualify a product runtime.

The four explicit Hugging Face runtime API URLs returned HTTP 200. A11oy
build-info self-reported source `3856bf185bb8436be3ce853630ca219fd2ab8767`;
Killinchu self-reported source `a6f6ce97afd09044df36b8ac610e3d42759e8462`,
manifest `72f1e751dd84994e30021d7366ba7bcc10b6b71f81b9dce29cbc4a2e5cd828f3`,
and attestation reference `55508160`. The GitHub source commit signatures
were verified; this refresh did not independently verify that attestation's
contents or the Hub repository content revision. Killinchu still declares
`EPHEMERAL`, `PROCESS_MEMORY`, and `production_ready: false`, with zero
recovery attempts/delay and backend provider persistence `UNKNOWN`. These
upstream endpoints do not qualify the separately blocked custom domain.

The reviewed verifier now parses HTML structurally, checks one exact explicit
head declaration/title/canonical URL, rejects ambiguous or duplicate metadata,
and uses the bounded duplicate-free JSON parser for the webmanifest. Existing
closed target admission, exact 301 redirects, timeouts, retries, and stronger
ephemeral-readiness checks remain enforced. Static declaration checks do not
establish rendered visibility, screenshots, authorization, or runtime health.

The new exact `parse5@8.0.1` dependency and `entities@8.1.0` transitive addition
preserve all previous lockfile data and the admitted dependency-security
overrides/patch. The official deterministic SBOM inventories 1,809 dependency components,
one verified local patch, and SHA-256
`4dac02d1bcac96f94d04e5841810ad4254e3279c9b177ee326530ce9da2e88f9`. This
inventory is not a vulnerability verdict; unchanged blocking security gates
still apply. The October 3 and October 7 packets remain in the original immutable PR #906
source history and are linked from the current proof; their frozen counts
are not introduced as current operational qualification.


## 2026-10-13 Atelier continuity race reconciliation

The reviewed source correction binds both reads around publication hard-link
cleanup to the same authenticated bytes, file identity and metadata, with at
most one fresh descriptor. Parse/authentication failure, disappearance, file
replacement, repeated metadata changes, or changed bytes fail closed.
Ordinary readers/startup retain all regular index/object temporary candidates
regardless of age because elapsed time does not prove the writer is dead.
The stronger existing final-object retention and exact-name first-start
marker authentication/wait controls remain intact. Stale marker candidates
continue to block initialization without deletion.

Abandoned temporary and unreferenced final objects require offline, exclusive-
access maintenance; this source does not implement safe automated cleanup or
cross-process lifecycle coordination. Per-process serialization and the local
filesystem lease do not establish a distributed database, production identity,
provider operation, customer continuity, or durable external-ledger writes.


## 2026-10-13 security claim and evidence reconciliation

The reachable security-agent page is a local design surface with unavailable
operational measurements. Cyber-resilience and compliance source corrections
remain behind the existing publication hold; the route allowlist is unchanged.
Four unsupported tool handlers are disabled and reject directly before any
database/provider operation. No scanner, delivery, certification, containment
or production control is established by those definitions.

The read-only readiness collector binds observed workflow source and successful
job/step evidence to the current default-branch head and freshness window. Its
Platform scan-step source identity is conservative and must be reviewed after
future edits. Metadata-only release signatures remain UNVERIFIED and cannot
produce GREEN. The receipt's own signature is a separate requirement.

Source/lock retirement checks do not replace native vulnerability scanning or
installed-consumer compatibility. Archived node-forge provenance/helper bytes
are historical and do not establish installed signing consumers. The repaired
bounded descriptor reader closes the leaf-file check/reopen boundary; it does
not confer arbitrary ancestor-directory authority.

Fresh browser captures must bind compiled bytes, source and route state. Native
E2E uses a localhost `/` base and supplemental source-presentation authority;
it does not qualify canonical isolated-controller admission, deployed `/a11oy/`
routes, actual security operations or customer evidence. Full hosted checks,
normal protected squash, provider publication and outside runtime witnesses are
separate gates. Earlier October receipts retain their original source and failures.
Proof: [`PLATFORM_SECURITY_RECONCILIATION_2026-10-13_PROOF.md`](../../audit/PLATFORM_SECURITY_RECONCILIATION_2026-10-13_PROOF.md).

Source-presentation follow-up: native run `38459759355` passed 41 A11oy browser
cases, including 25 fresh workflow/hold/viewport captures without retries. All
image, sidecar, source-tree, build and served-response bindings were checked;
the corrected mobile status labels stay readable. Original images and the
source-bound receipt are cataloged under the same proof packet. This closes the
fresh local-presentation evidence gap only. Publication holds, unavailable live
security controls, provider/signing admission and deployed-domain observations
retain the separate limitations above.

## 2026-10-17 replication origin-index boundary

The upstream `packages/khipu-lmdb` candidate adds a single-transaction mirror
append and origin index, bounded historical backfill, strict conflict rejection,
and local multi-process/reopen/transaction-abort regressions. Existing duplicate
wrappers remain historical records. This is a local receiver storage capability;
the A11oy and Killinchu consumers still require a governed source sync and route
integration before they use it. Their separate lookup/append path is not repaired
by an upstream library commit alone.

Automatic large-history reconciliation, durable sender cursors and pause state,
authenticated peer identity, hosted crash/restart qualification, and cross-host
recovery remain open. Outbound replication remains blocked pending those gates.
The local index assumes trusted database bytes; it does not authenticate arbitrary
on-disk edits. Proof: [replication origin-index packet](../../audit/REPLICATION_ORIGIN_INDEX_20261017.md).

### 2026-10-18 local sender outbox candidate

**MEASURED:** package-level LMDB tests now exercise a peer-bound durable cursor,
exact persisted pending bytes, and acknowledgement of only the matching pending
interval, with process-exit and corruption regressions. This closes a local
library storage gap only; it does not activate a sender or change any consumer.
The package's new `outbox.py` module also requires a governed exporter update
before single-file vendored consumers can call its APIs.

Authenticated transport, peer authority, durable pause state, hosted LMDB
snapshot admission, restart qualification, and cross-host recovery remain
**UNAVAILABLE**. Outbound runtime activation remains **BLOCKED** pending those
gates. Proof: [local outbox packet](../../audit/REPLICATION_DURABLE_OUTBOX_20261018.md).

### 2026-10-21 bounded HTTPS delivery candidate

The canonical package now supplies an explicit one-attempt HTTPS sender and an
authenticated bounded receiver with an atomic source cursor, wrapper and origin
index commit. The sender advances only on an exact batch ACK; source gaps/forks,
bad credentials, invalid TLS and invalid responses refuse delivery. The
[delivery proof packet](../../audit/REPLICATION_HTTPS_DELIVERY_20261021.md)
records actual local/VM tests separately from deployment.

A11oy and Killinchu's existing routes still export single-file receiver code and
use the earlier count-only response protocol. Their outbound runtime has no
configured peers, no durable outbox integration, and no lifecycle worker. A
governed package export, paired protocol integration, named peer/credential
configuration, state-store fencing, and hosted snapshot/restart qualification
remain required before production replication can be enabled. No production
peer, provider setting or live database is changed by this package candidate.

### 2026-10-23 Zod 4 source compatibility and security candidate

**MEASURED â€” PLATFORM-963-ZOD4-20261023:** the isolated PR #963 repair passes
51 focused schema/route tests with exact Zod 4.6.6 and 35 existing SDK bridge
tests with Agents 0.2.1. Explicit string record keys and complete denied defaults
preserve the earlier contracts. Original published dependency ranges admit all
selected Zod, body-parser and qs versions. The regenerated graph reports zero
high/critical audit findings; eleven moderate findings remain, and the raw audit
still exits nonzero. Full native exact-head CI, protected merge, deployment and
runtime qualification remain **BLOCKED** pending their own gates. See the
[source proof packet](../../audit/ZOD4_COMPATIBILITY_SECURITY_2026-10-23.md).


### 2026-10-23 â€” Eval Forge grading acceptance
The scoped grading candidate makes requested refusal a separate pass condition,
rejects invalid supplied normalized scores, and retains selected executor
fallback provenance in case results. See the
[local grading evidence packet](../../audit/EVAL_FORGE_GRADING_LOCAL_20261023.md)
for commands, original-source negative controls and SIMULATED test results.
This source change does not establish model quality or deployment readiness.
Required/advisory policy classification remains unresolved. Aggregate metrics
still consume raw citation accuracy and confidence independently of grader
validation; report-wide numeric validation remains a separate gap. Full
monorepo checks, declared dependency-lock qualification, provider inference,
deployed consumer readback and persistent report storage are not qualified by
the local grading tests. Historical status registers remain unchanged.

### 2026-10-25 native Zod follow-up candidate

**MEASURED â€” PLATFORM-963-ZOD4-FOLLOWUP-20261025:** focused local verification
closes the demonstrated nested-default, MCP readonly builder and governed-call
shape-access regressions. A factory isolates per-manifest sensitive-field
arrays. Native current-head CI and protected release remain **BLOCKED** pending
their own results. No provider/runtime capability is inferred. See the
[native follow-up proof](../../audit/ZOD4_NATIVE_FOLLOWUP_2026-10-25.md).

### 2026-11-01 flagship probe evidence retention candidate

Workcell `warm-evidence-recovery-20261101` preserves the collected health
report when GitHub issue reconciliation fails. The observed Lyte run
`41361708249` collected three HTTP 200 responses, then an issue-list connection
closed before the original controller wrote its report. Local regression tests
now retain the unchanged health classification and attempts, record the issue
lifecycle outcome as `UNKNOWN`, and fail the process without replaying writes.
Unexpected exceptions still propagate after report retention.

This closes a source-level evidence-loss gap only. It does not establish issue
mutation success, durable remote storage, current fleet availability or runtime
readiness. Protected CI, merge and deployed execution remain separate gates.
See [the bounded proof packet](../../audit/WARM_EVIDENCE_RECOVERY_20261101.md).

The 2026-11-02 follow-up also retains prior observations when a probe response
has a truncated body or HTTP protocol error, recording that attempt as UNKNOWN
with class-only diagnostics. Incident reconciliation now requires a complete,
bounded paginated read and rejects malformed pages, repeated records or
ambiguous matching incidents before any write. Local synthetic controller
regressions establish these source behaviors; current-head hosted checks,
protected admission and deployed verification remain outstanding.

### 2026-11-02 readiness authority preflight candidate

**MEASURED - READINESS-AUTHORITY-PREFLIGHT-20261102:** run `41381694418`
reached receipt emission with no usable fleet signing authority and correctly
refused an unsigned publication. The reliability workflow previously discovered
that condition only after its probe window. The candidate adds a local Ed25519
sign/verify preflight and runs the existing exact-dataset publisher preflight
before collection. Offline regressions cover absent, malformed, invalid-length,
unavailable-client, failed-signing and valid synthetic authority without
printing secret or exception text. The executor's signature verification and
real publication gate remain unchanged.

No signer, Hugging Face credential, Replit credential or provider setting was
available to this source repair. A valid run still requires the existing fleet
seed in the effective `KHIPU_SIGNING_KEY_B64` Actions secret and dataset-write
authority in `HF_TOKEN`. Staging run `41375292722` separately received HTTP 403
from Replit after both configured values were nonempty. That run discarded the
response body. The same request shape is the pre-auth header gate in
[STAGING-REQUEST-002](#staging-request-002--pre-auth-403-was-a-missing-request-header);
it does not by itself show that the configured bearer was evaluated.
Neither external blocker is closed by the candidate. See the
[source proof](../../audit/READINESS_AUTHORITY_PREFLIGHT_20261102.md) and
[authority runbook](../../audit/PLATFORM_EXTERNAL_AUTHORITY_BLOCKERS_20261102.md).

### 2026-11-03 readiness authority preflight in every lane

**MEASURED - READINESS-LANE-PREFLIGHT-20261103:** the seven other scheduled
readiness lanes still failed only in their collection step, reporting
`unsigned receipt; path (not created)` (for example READINESS-AUDIT-RIFT run
`41589711144`). The candidate runs the same signing preflight before collection
in audit-rift, compliance, docs, dr, observability, operability and security,
and adds the existing `HF_TOKEN` publisher preflight to the five of those lanes
that publish with `HF_TOKEN` and lacked it. Security already ran that check;
observability publishes through HF OIDC. A workflow-contract regression covers
step order and credential bindings in all seven lanes. Neither external blocker
above is closed by this change.

### STAGING-REQUEST-002 â€” pre-auth 403 was a missing request header

**MEASURED - STAGING-REQUEST-HEADERS-20261106:** push run
[42134629935](https://github.com/szl-holdings/platform/actions/runs/42134629935)
at `d3e5178743e139a547e6b79ec6beb52deda49e10` checked out that commit, passed
"Verify staging configuration" (both `REPLIT_STAGING_APP_ID` and
`REPLIT_STAGING_DEPLOY_TOKEN` were nonempty), and failed "Trigger staging
deployment" in the same second with `Replit staging API returned HTTP 403`.
The workflow discards the response body, so the Actions log does not contain
the 403 text. The `staging` environment has no protection rules. The push
trigger matched: the commit is outside `replit-sync/**`.

An unauthenticated POST of that same URL, with a nonexistent repl id and no
repository secret, returned HTTP 403 `Expected X-Requested-With header`.
Adding only `X-Requested-With: XMLHttpRequest` returned HTTP 403
`Expected referrer, referer, or origin header`. Adding `Origin: https://replit.com`
(or `Referer: https://replit.com/`) with a dummy bearer returned HTTP 401
`{"message":"repl-identity-token-invalid"}`, including an empty body. A foreign
Origin stayed HTTP 403 `Invalid referrer`. The route therefore exists, and the
Actions 403 was the provider's browser-contract gate, evaluated before identity.

The workflow now sends `X-Requested-With: XMLHttpRequest` and
`Origin: https://replit.com` on the same single bounded POST. Those headers do
not authenticate the call. The configured identity token's authority, deployment
acceptance, and runtime readiness remain **BLOCKED** until a hosted 2xx is
observed. No secret was read, printed, or changed. See the
[source proof](../../audit/STAGING_DEPLOY_REQUEST_HEADERS_2026-11-06.md).

### 2026-11-09 flagship evidence recovery reconciliation

Workcell `PLATFORM-994-CURRENT-MAIN-20261109` reconciles the owned warm-controller
candidate with main `bb206ef01765af2e6cf1628ced0634142ed61543` through a normal
feature merge. Current main's readiness authority preflights and staging header
repair remain intact; the earlier warm-controller source and proofs are retained.
Fresh offline controller, receipt-emission and workflow contracts pass in the
scoped checkout. Full monorepo validation remains unavailable because workspace
dependencies are absent. Current-head hosted admission, durable report retention,
complete cross-run incident coordination and deployed verification remain
separate closure conditions. See the
[reconciliation proof](../../audit/PLATFORM_994_CURRENT_MAIN_20261109.md).


### 2026-11-17 retained dashboard evidence states

**MEASURED — local UI contract only:** workcell `dashboard-evidence-states-20261116`
repairs seed-as-live fallbacks in the retained Now Board and Command Surface.
Each query now keeps its own API_DATA, EMPTY, LOADING, ERROR, STALE or UNAVAILABLE
state. Missing/null responses remain distinct from empty lists; zero remains zero.
Cached values are withheld on errors, refreshes and stale results. Fixtures require
explicit DEMO selection, and local demo choices cannot appear as real approvals.
Unsupported fixed proof/trust/health metrics and synthetic rate charts are removed.
Unknown signal severity remains unknown in both the row and selected detail.

The public candidate still excludes these modules. The candidate entry/allowlist,
backend, provider settings and a11oy gitlink are unchanged. The final source
`a4cc449fb59cd2b829830b8444d1c0ed76ba2f86` has four exact-source desktop/mobile captures
using controlled query responses and 33 focused state/render tests. The full
before/after main-patch typecheck passed 232 tasks; later bounded review corrections
are documented separately in the proof.

**BLOCKED remains:** live GraphQL integration, tenant/session authority, durable
persistence, independently governed approval, runtime receipt verification and
deployed operational evidence. Local UI tests are not evidence that those gaps
are closed. See the [corrected proof successor](../../audit/A11OY_DASHBOARD_EVIDENCE_STATES_20261117.md)
and its source-bound screenshot manifest. Existing historical evidence is retained.

#### 2026-11-17 CI correction successor

The retained-dashboard correction source is now
`3b3dfa63251f77552906ea7b7f7c46ab5c8cef64`. The actual lint chain and claims-drift
gate pass locally with their rules unchanged. Lint corrections consolidate a
test import and remove invalid tabindex attributes from the two labeled table
scroll regions. Normal Tab traversal and ArrowRight scrolling passed for both
regions in Chromium Headless Shell `148.0.7778.96` at 390 x 844. Other browsers
and assistive-technology behavior are unmeasured.

Four new source-bound images and matching sidecars preserve the earlier evidence
and identify the corrected source. See the
[current manifest](../../audit/dashboard-evidence-capture-3b3dfa63251f.json)
and [CI proof successor](../../audit/A11OY_DASHBOARD_EVIDENCE_STATES_20261117.md#ci-correction-and-current-proof-successor).
These local UI and keyboard checks do not close the live integration or admission
gaps above. Public-candidate exclusion and operational deployment BLOCKED remain.

### 2026-12-28 folded Sentra Space removed from flagship probes

Lane `warm-flagships-sentra` removes `sentra` from the warm-flagships roster
and from both workflow matrices. szl-holdings/a11oy records `SZLHOLDINGS/sentra`
as disposition FOLD with `governedKeep: false` and lists it in
`foldExecution.2026-11-15-batch2` (`static/shared/public-estate-contract.v1.json`).
`docs/series-a/hf-space-keep-list.yaml` keeps it out of the ten public keepers
and plans its capability under Killinchu `/defend` (MIGRATION_REQUIRED). The
probe opened incidents #1050, #1058, #1078, #1084 and #1173. Each closed only
after anonymous HTTP 200 returned. On #1050 the operator made the Space public
to clear the alert. A new controller test requires both matrices to equal the
roster exactly.

Open gaps. Each needs an owner decision or a follow-up change:

- **Live drift (MEASURED 2026-12-28T21:33:55Z and again at 21:55:03Z, Hub API
  read):** the Space was `private: false`, runtime `RUNNING`. This does not
  match its fold record. Once this change lands, warm-flagships opens no
  incident for it, so a public outage would go unpaged until it is folded
  again or kept on purpose.
- **Required PR admission still needs a GREEN sentra (source read; live target
  UNVERIFIED):** ruleset `wave1-main-status-checks` requires
  `READINESS-RELIABILITY` on `main`. That job runs
  `platform/agents/readiness/_lib/pr_public_receipt_gate.py`, whose `FLAGSHIPS`
  includes `sentra`. It holds admission unless every flagship is GREEN in a
  signed receipt no older than 180 minutes, and it holds on SKIPPED as well as
  RED. The hourly publisher takes sentra's base URL from `SENTRA_URL`
  (`platform/agents/readiness/_lib/khipu.py` `FLAGSHIPS`) and probes `/healthz`
  without credentials. Reading repository variables returned 403, so the target
  of `vars.SENTRA_URL` is UNVERIFIED. Signed public receipts are consistent
  with the HF Space: they report sentra RED (`/healthz` success rate 0.0) at
  2026-12-21T01:17:51Z and 10:13:28Z, while #1173 was open, and GREEN at
  19:11:30Z, after it closed.
  Those receipts were read on 2026-12-28 and their signatures checked against
  the pinned key. If the target is the Space, folding it again holds every
  platform PR, and that pressure pushes the Space back to public. This change
  leaves the gate as it is. Settle the dependency before the next fold.
- **Conflicting a11oy records:** `governance/owner-directives/2026-09-04-sentra.yaml`
  (FLAGSHIP_KEPT) and `governance/public-estate.v1.json` (`public: true`) are
  older than the 2026-11-15 fold record. They still disagree with it. So does
  open szl-holdings/a11oy#1764, "[HF estate] make every SZLHOLDINGS Space public
  and operational". The operator cited it on #1050 when making the Space public.
- **Other platform surfaces left unchanged:** `docs/slos/sentra.md` still
  declares a 99.5% availability SLO with the Space's `/healthz` as its source of
  truth. `CONTINUITY.md` lists sentra in its June 2026 organ table, and its
  2026-07-14 note calls sentra retired. These are outside this lane.
- **Not built:** no probe covers the planned Killinchu `/defend` route.
