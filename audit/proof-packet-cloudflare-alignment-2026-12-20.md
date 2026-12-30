# Proof Packet — Cloudflare alignment receipt

Workcell: cloudflare-alignment-receipt-2026-12-20
Observed at: 2026-12-20T12:56:00Z

## Plan
Record the live Cloudflare deployment provenance, monetization state, and alignment-gate result without changing security or billing controls.

## Patch
Added and updated `outputs/cloudflare-hold-receipt-2026-12-20.json` on the audit branch. The receipt records Pages deployment `917d9d4a-2300-4e18-9d5a-28913dacb829`, source commit `318d4aef9fe163d8d18cfbe24bd2786b5bf8ab87`, and the remaining DRIFT/HOLD blockers.

## Test results
- Cloudflare Pages deployment readback: deploy status success
- Deployment source: immutable GitHub commit, clean working tree metadata
- Cloudflare monetization eligibility: approved
- Monetization Gateway: 3,448 prompts, $0 revenue, 0 settled activity
- Public inference Access policy: everyone/bypass still present
- Billing and account-token endpoints: 403 due missing scopes
- Hugging Face metadata: repository read succeeded, immutable revision evidence not returned by connected tool
- PyPI export: stale/partial local evidence, estate-wide signed provenance incomplete
- GitHub required status readback: required checks are failing or missing

## Screenshot
No UI surface was modified. Live Cloudflare dashboard was read through the connected Edge session and API readback.

## Verification notes
The evidence supports successful Pages provenance only. It does not support live billing, removal of the public bypass, or a fully operational production claim. No security, Access, DNS, WAF, secret, or billing setting was changed.
