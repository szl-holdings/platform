# Audit-rift public diagnostic containment

| Proof field | Record |
|---|---|
| workcell_id | READINESS-AUDIT-RIFT-DIAGNOSTICS-20261228 |
| agent / recorded_by | Codex implementation agent; independent review pending |
| recorded_at | 2026-12-28 |
| base source | `szl-holdings/platform@aeab2645dd54c7e6ab03206f38596f36eba994de` |
| objective | Keep exception text out of audit-rift public findings without changing readiness admission. |
| proof_level | Level 2 local source evidence; full workspace qualification and hosted admission pending. |
| screenshot_refs | Not applicable: no UI surface or route changes. |

## Plan recorded before the patch

Read the repository operating doctrine and its prerequisite documentation,
inspect the two exception handlers, add offline regression controls, prove
that those controls fail the original executor, replace the two public values,
and rerun the relevant reader/publisher tests. Append the gap record and
document the diagnostic contract. No signing algorithm, authority, provider,
workflow or deployment change was planned.

The full root AGENTS.md was read. The parent audit checked the complete tree
for applicable nested instructions. PR #1224's paginated changed-file list
contains only the reliability executor, test and README; it does not overlap
this patch. APP_STATUS is marked HISTORICAL / SUPERSEDED and is unchanged.

## Patch and verification notes

`latest_peer_receipt()` now returns `receipt retrieval or decoding failed`
after an exception, which `audit_peer()` carries as the existing FETCH-ERROR
detail. The independent recheck exception handler now records
`independent claim recheck failed` under the existing resample_error field.
Neither handler renders the exception object or its class name.

The runtime diff contains only these two handler changes. Existing status,
signature, claim comparison, AMBER aggregation, emission and publication
logic remains byte-for-byte outside those handlers. The artifact README
describes the new public reason contract. No private diagnostic log was added.

Six new test methods exercise mocked Hub client/list/download/local-read
failures, malformed JSON/base64/UTF-8, all seven peer recheck paths, exception
objects that cannot safely be rendered, valid/latest and absent receipt
selection, and the AMBER payload passed to the emitter. Synthetic private-text
canaries are used; external I/O and emission are mocked. Tests clear the
environment and reject socket connections. Existing positive recheck and
signature-admission controls remain in place.

## Test results

All commands ran in isolated, commit-pinned source mirrors, not a full clone.
The mirrored test modules were `test_audit_rift.py`, `test_khipu_publish.py`
and `test_publication_identity.py`; the eight unchanged workflow files and
peer executor files were fetched to satisfy their source-contract fixtures.
This is a scoped fleet check, not complete repository or fleet coverage.

| Check | Exit | Observed result |
|---|---:|---|
| Baseline `python -B -m unittest discover -s platform/agents/readiness/_lib -p test_audit_rift.py -v` | 0 | 57 audit-rift test cases: 47 passed, 10 skipped. |
| Final new diagnostic tests against unchanged executor, same command with `-k PublicDiagnosticTest` | 1 | 6 methods; 15 failing assertions/subcases reproduce the original failure. Valid receipt selection control passes. |
| Candidate audit-rift command | 0 | 63 audit-rift test cases: 53 passed, 10 skipped. |
| Baseline scoped `python -B -m unittest discover -s platform/agents/readiness/_lib -p 'test_*.py' -v` | 0 | 106 selected readiness test cases: 96 passed, 10 skipped. |
| Candidate scoped discovery | 0 | 112 selected readiness test cases: 102 passed, 10 skipped. |
| Baseline and candidate `pnpm typecheck` | 1 each | Engine guard: expected pnpm 10.26.1; available 11.25.0. Typechecking did not run. Node is v24.24.0. |

Before the seven peer executor fixtures were fetched, scoped discovery in both
mirrors had seven matching workflow-contract failures because only one peer
directory was present. Fetching those unchanged pinned source files resolved
the fixture incompleteness; no test or workflow was weakened.

The ten skipped cases are existing real Ed25519 verification tests: PyNaCl is
not installed in this interpreter. Publisher tests use their existing explicit
signing doubles and do not establish cryptographic or production authority.
No real signing key, provider credential, network probe, inference, publication,
or deployment was used. The pnpm engine guard was not bypassed; full workspace
typecheck and exact-head hosted checks remain required before admission.

## Public claim, security and remaining gates

The additive known-gaps entry is READINESS-AUDIT-RIFT-DIAGNOSTICS-20261228.
This evidence qualifies only local behavior of the two diagnostic handlers.
It does not establish successful live collection, source freshness, verified
fleet signing, dataset publication, deployment or production readiness.

Public claim check: no platform status upgrade or unqualified customer,
integration, compliance or production claim is introduced. Security check:
only synthetic canaries are added; no credentials, environment contents or
private keys are recorded. Existing authority and publication gates remain
unchanged. Route smoke and screenshot capture are not applicable to this
Python diagnostic change.

## Scoped result clarification for PR #1225

Workcell: `READINESS-AUDIT-RIFT-DIAGNOSTICS-SCOPE-20261228`.
The four aggregate result cells now identify the audit-rift or selected
readiness suite explicitly. They preserve the original executed, passed and
skipped counts, commands and source limits. These observations are local
subsystem evidence, not repository-wide `platform_tests` measurements.
The original unmerged candidate is retained at
`bf0063e4a23d169299c8a172250d8fa173bd53c7`; no historical main-ledger entry is
replaced. The truth scanner, allowlist, canonical metrics, signed-receipt gate
and runtime implementation are unchanged. Full workspace qualification and
authentic GREEN protected-base security evidence remain required.
