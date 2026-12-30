# PROMOTION-GATE — exact-SHA promotion receipt and rollback gate

Implements the promotion receipt required by
[szl-holdings/platform#1175](https://github.com/szl-holdings/platform/issues/1175).
One deterministic, signed artifact binds, for one exact protected-main head:

* the source commit SHA, head tree, and dependency lock hashes;
* the exact CI workflow/run IDs and conclusions observed at that head;
* the Hugging Face runtime Space revision and the manifest hash at that exact
  source commit;
* live liveness, build-identity, and storage probes, recorded verbatim;
* the rollback target and its read-only verification;
* the generated-at timestamp and a freshness expiry;
* the owner-approval state, which this gate records but can never grant.

## Claim ladder (built by `_lib/promotion_gate.py`, fail-closed)

| Claim | Meaning | Requires |
|---|---|---|
| `UNPROVEN` | no trustworthy evidence assembled | default floor |
| `SOURCE_GREEN_ONLY` | CI green at the exact head; **not** runtime-ready | required-workflow runs, all success, at the exact head |
| `RUNTIME_READY_CANDIDATE` | source-green + runtime revision + manifest + all three live probes + verified rollback target | everything above, observed |
| `PROMOTED` | production authorization | additionally a **separately verified offline owner decision** — never minted by this gate |

Liveness is never readiness: no rung is derived from HTTP liveness alone, and
the endpoint's own `production_ready` / `scope` fields are recorded verbatim,
never upgraded. A claim above its evidence fails verification
(`CLAIM_STATUS_EXCEEDS_EVIDENCE`), as does any tampered field
(`RECEIPT_DIGEST_MISMATCH`), an expired window (`RECEIPT_STALE`), or a
missing field (`build_receipt` raises; nothing is silently omitted).

## Read-only and authority boundaries

* **No deployment, no restart, no redeploy.** The rollback check verifies the
  target only by read-only revision resolution (GitHub commit readback and a
  verifiable prior receipt); the actual cutover remains an owner-operated
  action.
* **No signing key is created, rotated, or replaced here.** The receipt is
  signed with the existing fleet key (`KHIPU_SIGNING_KEY_B64`) through the
  shared Khipu machinery; without it the envelope is honestly `signed:false`
  and is not published. Promotion authorization requires the offline owner
  decision, which this executor never holds, signs, or forges — if that
  approval is missing, the claim stops at `RUNTIME_READY_CANDIDATE` and the
  owner action is to attach the separately verified decision.
* **No mutation of Spaces, models, datasets, secrets, rulesets, or branches.**
  The only Hub write is this gate's own signed receipt appended to
  `SZLHOLDINGS/readiness-runs` (`receipts/promotion-gate/…`).

## Running

```bash
python -B -m unittest discover -s platform/agents/readiness/_lib -p 'test_promotion_gate.py' -v
# full receipt (Actions): requires GH_TOKEN, HF_TOKEN, KHIPU_SIGNING_KEY_B64,
# PROMOTION_REQUIRED_WORKFLOWS, PROMOTION_HF_SPACE, PROMOTION_PROBE_URL and,
# for the first receipt, PROMOTION_ROLLBACK_TARGET (40-hex).
python platform/agents/promotion-gate/executor.py
```

Without credentials the executor fails closed with an honest reason instead
of minting an under-evidenced receipt.
