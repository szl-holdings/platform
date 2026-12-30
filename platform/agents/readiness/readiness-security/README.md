# READINESS-SECURITY

Read-only GitHub security evidence for public `szl-holdings/*` repositories.
The agent emits one Khipu receipt; it does not modify the observed repositories.

| | |
|---|---|
| **Schedule** | `20 * * * *` UTC in `.github/workflows/readiness-security.yml` |
| **Entry point** | `executor.py` |
| **Inputs** | Live public-repository inventory and GitHub API reads |
| **Receipt sink** | `SZLHOLDINGS/readiness-runs` → `receipts/readiness-security/<UTC-date>/<UTC-timestamp>.json` |

## Evidence checks

1. `gh repo list` enumerates public repositories. A failed, empty, malformed,
   duplicate, or limit-sized inventory is `HOLD`; the static `PUBLIC_REPOS` list
   is never substituted.
2. For each repo, the agent reads its default branch and exact 40-character
   head SHA. It reads workflow files at that SHA and checks SBOM, Trivy, and
   Gitleaks/secret workflow files. For `szl-holdings/platform`, the Gitleaks
   control is the `secret-scan` job inside `security.yml`: the collector reads
   that file at the observed head, requires the exact reviewed named scan-step
   source without `continue-on-error`, then requires both the job and
   scan step to report success in the matching workflow run. A missing or
   unreadable file, job, step, or jobs API response cannot pass. Other repos
   retain filename-based discovery for a delimited `gitleaks`, `secret-scan`,
   `secrets-scan`, `secret_scanning`, or equivalent scan token. Generic secret
   health, configuration, rotation and reader workflow names are not scanner
   evidence. In particular, `.github/workflows/secret-health.yml` in
   `szl-holdings/.github` audits required Actions secret names, not committed
   secrets. Filename discovery outside Platform remains a heuristic and does
   not establish scanner source or step execution. The most recent matching run
   must have the same branch and SHA and `status=completed`. For the Platform
   Gitleaks control, a successful job and scan step can pass even when an
   unrelated job makes the whole `security.yml` run fail; the overall run
   conclusion remains in the receipt. The other workflow controls require
   `conclusion=success`. The matching run must have a timezone-aware
   `created_at` within the previous 30 days (inclusive). Missing, malformed,
   or more than five minutes future
   timestamps yield `INVALID_RUN_TIMESTAMP`/`HOLD`; an older success yields
   `STALE_RUN`/`HOLD`. A current run still in progress yields
   `RUN_IN_PROGRESS`/`HOLD`; a failed required workflow or Gitleaks job yields
   `RED`.
   Any invalid timestamp on a matching current-head run holds that control,
   even if an older success is present. The GitHub run query filters by both
   branch and observed head SHA, then reads pages of 100. The Platform jobs
   query also follows pages. Collection requires stable nonnegative integer
   `total_count`, unique positive integer IDs, and complete pages. Read errors,
   rate limits, malformed pages, duplicate IDs, changing counts and short
   incomplete pages discard partial results and leave required evidence `HOLD`.
   A count reaching 1,000 on the whole head-bound run query continues
   collection as disjoint single-day `created` windows from the head commit's
   own day (a head-bound run cannot predate its commit) to the observation
   day, bounded by a window budget; each window is held to the same
   page/count/ID checks and the union is `OBSERVED` only when every window
   is complete and no ID repeats across the disjoint windows. A day window
   at the ceiling, a budget exhaustion, a commit-read failure or count drift
   keeps `RUN_LIST_LIMIT_REACHED`/fail-closed `HOLD`. The Platform jobs
   query keeps its single-query ceiling: `JOB_LIST_LIMIT_REACHED` remains
   honest HOLD; the filtered Actions API ceiling must not be confused with
   a complete result. Count/ID checks detect common page drift,
   but do not create an atomic API snapshot or prove that no run changed after
   observation. No previous-head success is substituted for missing evidence.
   The admitted step identity is recorded in `PLATFORM_SCANNER_STEP_SHA256`
   from protected source `aaa5417bd9a1fe755a5eaaa4e45bb29c8940370c`.
   It includes the environment bindings, `scan_args` beginning with `detect`
   and `--exit-code 1`, the invocation and nonzero-status capture, and final
   status propagation. Line endings and trailing separator whitespace are
   normalized; other step edits require review. This bounded source identity
   check does not parse arbitrary YAML or shell, execute a scanner, or replace
   the exact-head job and scan-step result checks.
3. `SECURITY.md` is read at the same SHA. It needs an email contact or direct
   private-advisory URL and must not carry a stale Doctrine version marker.
   This check does not validate a policy review date.
4. The latest release is verified cryptographically. The executor downloads a
   signed blob, its `.sig` signature and its `.crt`/`.pem` certificate from the
   release assets and runs keyless `cosign verify-blob`, pinned to this
   repository's own GitHub Actions OIDC identity (workflow on main or a tag).
   `cosign.status=VERIFIED` with `verified=true` is emitted only when cosign
   exits zero; any other outcome (SIGNATURE_INVALID, DOWNLOAD_FAILED,
   COSIGN_UNAVAILABLE, or an incomplete asset triple) is fail-closed and cannot
   satisfy GREEN. Asset presence alone is never verification.

A GitHub 403 rate-limit response or HTTP 429 trips a circuit. The remaining
repositories are marked `NOT_ATTEMPTED_RATE_LIMIT` without more GitHub calls.

## Initial source reads

A CLI timeout or a single HTTP 500, 502, 503 or 504 on the initial source
lookup permits one fresh repository and branch lookup. The collector has
a shared budget of two such retries. They must start before minute 23 and
before any evidence for that repository is collected. An observed default
branch change keeps the row on hold. The optional `head_retry` record
contains only the failed stage, a fixed reason and the new status.

Permission failures, throttles, malformed responses, ambiguous errors and
the source checks around a workflow recheck are ineligible. Raw provider
errors stay out of the receipt.

## One follow-up observation during collection

At the end of a complete inventory, revisit up to six AMBER rows. Eligible
rows have only `RUN_IN_PROGRESS` or `RUN_LIST_CHANGED` reasons. One other
case is a complete workflow discovery and run listing where at least one
required control reports `NO_CURRENT_HEAD_RUN` and every other control
has a successful or in-progress run bound to this head. For example, one
job can be running before a sibling appears in the listing. An in-progress
job must keep its original run ID and finish successfully. The second observation
must independently contain every successful control with the same workflow
files, positive run IDs and an unchanged head. Previously observed IDs must match.
A partial second observation stays on hold. No runs are started by this collector.

Never retry a failed control, a malformed page, an invalid timestamp or
an unavailable inventory. No follow-up starts after a rate limit, 60 seconds
of follow-up work or minute 23 of collection. An in-flight provider call can
still run up to its own timeout. There is no sleep or second publication.

Read the default branch and head again before and after a full, independent
workflow observation. A changed head or a different previously observed run
ID cannot replace a hold with a pass. A newly observed failure is RED.
The optional `workflow_recheck` field retains initial reason codes and
the follow-up outcome. Rows outside the budget keep their first result.
All first-pass policy, release, signature and inventory requirements still
apply. This is a bounded observation, not an atomic estate snapshot.

## Verdict and receipt contract

The receipt payload has `inventory.status`, `archived_excluded`,
`repo_count`, `repos[]`, `meta_verdict`, and `overall_verdict`. Archived
public repositories are excluded from `repos[]` (GitHub cannot run Actions
there) and listed under `archived_excluded`. Each repo contains the observed `head`,
`workflows` (including per-control statuses and matched run IDs),
`security_md`, `cosign`, `missing_controls`, `verdict`, and `evidence_state`.

| `overall_verdict` | Meaning |
|---|---|
| `RED` | An observed required control is missing or failing, such as a missing workflow, failed exact-head run, missing SECURITY contact, or missing release signature asset. |
| `HOLD` | Required evidence is unavailable or unverified, including GitHub read failure, rate limit, absent current-head run, no release, or unverified cosign. |
| `GREEN` | Every listed control has affirmative evidence at the observed head and release signatures are cryptographically verified with `cosign verify-blob` against the repository's GitHub Actions identity. |

For the existing dashboard, `meta_verdict` and per-repo `verdict` encode `HOLD`
as `AMBER`; `overall_verdict` and per-repo `evidence_state` retain the literal
`HOLD`. `missing_controls` carries exact reason codes such as
`workflow:sbom:WRONG_HEAD_RUN`, `SECURITY.md:NO_CONTACT`, and
`cosign:SIGNATURE_INVALID`. A successful run of this agent means collection and
receipt publication completed; it does not mean the estate is GREEN.

`khipu.emit` prints a DSSE-style envelope with the Doctrine v11 `749/14/163`
stamp. It signs only when a valid `KHIPU_SIGNING_KEY_B64` is available. A local
run without the key or `HF_TOKEN` can print an honestly unsigned and unpublished
receipt. In GitHub Actions, failed Hub publication or an unsigned emitted
receipt exits nonzero. A signed, published `RED` or `HOLD` observation can exit
zero so its negative evidence remains available in the receipt dataset.

Run locally with `python platform/agents/readiness/readiness-security/executor.py`.
Run the focused contract tests with
`python -B -m unittest discover -s platform/agents/readiness/readiness-security -p 'test_*.py'`.

---
Doctrine v11 (LOCKED) · 749/14/163 · Author: Yachay <yachay@szlholdings.dev>
