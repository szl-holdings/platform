# AEF Evidence Ledger

## Current status: production candidate on PR #1138

The Postgres-backed `@workspace/aef-evidence-ledger` implementation is the
production candidate. It uses an append-only table, transaction-scoped advisory
locking, canonical payload digests, previous-entry hashes, bounded cache
hydration, append-path eviction, batch cardinality limits, and a bounded startup
verification limit. Production admission stays in `EVALUATION_HOLD` until the
Postgres migration is present and the live probe succeeds. Development retains
the process-local store.

Rows covered by an independently hashed archive manifest remain in the durable
ledger but stop consuming the active total and tenant budgets while their
retention deadline is live. Capacity exhaustion returns a retryable HTTP 429
after the archive checkpoint is consumed, which keeps ordinary tenant traffic
from turning a ledger quota into an unhandled server error.

The migration grants only SELECT and INSERT to the role supplied through the
`aef.evidence_runtime_role` session setting. If the setting is absent, it grants
the role that applies the migration. The runtime role cannot update, delete, or
truncate ledger rows. Migration `0004_aef_evidence_ledger_archive.sql` adds an
operator-owned archive manifest with independent bundle digests and retention
deadlines. Readiness requires both the ledger and archive manifest tables.

## What exists today

Development and test requests write one `EvidenceEntry` per returned item or
hit. The schema in `packages/aef-evidence-ledger/src/types.ts` records request,
tenant, profile, source/chunk, scores, policy outcome, model/runtime identity,
and timestamps when those fields are available. The records are useful for
contract tests and local inspection only.

Current release holds include:

- the PR is open and unmerged;
- the forward-only archive manifest migration still needs to be applied to the production Neon branch;
- the live Neon connector needs reauthentication for a fresh post-ledger snapshot;
- ledger growth is bounded by total and per-tenant budgets and must be archived before a higher budget is approved or replenished;
- settlement and production payment receipts remain disabled;
- a fresh post-ledger restore readback is pending the Neon connector session.

## Production acceptance contract

A future production ledger must be configured through an explicit backend and
pass a live readiness probe. Promotion requires evidence for all of the
following:

1. Durable, tenant-scoped storage survives process and host restart.
2. Each admitted request is recorded atomically, including denials and
   zero-result outcomes, with a payload fingerprint and stable request ID.
3. Entries are append-only and tamper-evident through a hash chain or an
   equivalent independently verifiable integrity mechanism.
4. Writer identity, authorization, ordering, and concurrency behavior are
   defined and tested.
5. Retention, legal hold, deletion, export, backup, restore, and corruption
   handling are implemented and witnessed. Ledger budgets must be monitored and
   an independently verified archive must be produced before a budget is raised.
6. Readiness verifies the same backend used by request execution; a configured
   path or hash-shaped field alone is not sufficient.

Until that contract is implemented, local evidence IDs must never be described
as immutable, non-repudiable, complete, or suitable for legal/audit production.

## Relationship to the proof chain

The intended evidence ledger is one input to SZL's broader proof-chain design.
The current local recorder does not establish that proof chain and must not be
used as authority for downstream governance claims.
