# Authenticated billing reads

Use the dedicated Node 24 listener in `billing-read-http.ts` for the five product pages. Mount only `POST /api/billing/read-session` and `GET /api/billing/account` on the product origin. Preserve the original Host and Origin. The existing authentication service must provide the login and `/api/csrf-token` bootstrap routes. Keep the listener on loopback behind a TLS terminator. Do not forward checkout, portal, payment or webhook routes to it.

## Server configuration

Supply configuration to the server process only. Keep cookies, account mappings, assertions, bearer headers and response bodies out of logs, builds and browser storage. Provision each product origin independently.

| Variable | Required value |
| --- | --- |
| `SZL_BILLING_READ_PORT` | Available loopback TCP port between 1024 and 65535 |
| `SZL_APP_ORIGIN` | Exact public HTTPS origin, without a trailing slash. Loopback HTTP with an explicit port is reserved for development. |
| `SZL_AUTH_ORIGIN` | Fixed HTTPS origin serving the trusted platform `GET /api/auth/user` contract |
| `SZL_BILLING_ORIGIN` | Fixed HTTPS origin of the approved billing Worker |
| `SZL_BILLING_BINDINGS_JSON` | Protected JSON array of approved bindings with string fields `userId`, `email` and `accountId`. Use a unique decimal platform user ID, exact lowercase email and existing Worker account ID. |
| `BILLING_IDENTITY_ASSERTION_KEY` | Issuer key matching the Worker, supplied by the secret manager |
| `SZL_BILLING_READ_TICKET_KEY` | Separate high-entropy key shared only by this origin's read replicas. Use at least 32 random bytes encoded as base64url. |

The platform identity provider must enforce session revocation, account status and established ownership of the signed-in identity. Its response must conform to `AuthUserEnvelope` in `lib/api-spec/openapi.yaml`. A null user is unauthenticated. A valid platform identity without a matching approved binding is denied. Never derive these bindings from browser input, demo profiles, matching email alone or checkout return parameters. Update or revoke bindings across all replicas when access changes. Restart the listener to pick up configuration changes.

## Request flow

1. The product submits a same-origin POST with an empty body, the `__Host-sid` login cookie, `X-SZL-Billing-Read: 1`, and a matching `csrf_token` cookie and `X-CSRF-Token` header. The server forwards only the login cookie to the configured identity service.
2. A matching binding permits a single-use, 60-second signed assertion to `POST /billing/session`. This operation writes a nonce and an account session in the Worker database. It has no payment instructions. Do not probe production with this POST. The signer includes a stable pseudonymous subject derived from the verified user ID. The paired Worker requires migration 0007 and an approved BILLING_SESSION_LIMIT_PER_MINUTE shared across products. A denied exchange returns 429 with a delay of 1 to 60 seconds. Retry is manual. All origins must use a consistent user namespace and issuer key. Install the additive migration and update issuers before requiring the new claim. Withdraw session issuance if staging checks fail.
3. The server returns a short-lived sealed read ticket, account ID and expiration in epoch seconds. The ticket lasts up to 120 seconds and is bound to the verified identity, login cookie, billing account and origins. The browser holds it in memory. It cannot use the ticket directly at the Worker.
4. A same-origin GET carries the same login cookie, ticket as a bearer, and `X-SZL-Expected-Account`. Only an optional single `checkout_attempt_id` is accepted. The server rechecks login and binding before forwarding the underlying credential exclusively to `GET /billing/account`. It limits the response to display fields. A missing or stale snapshot cannot establish payment, entitlement or settlement.

A 429 from either the login check or billing account read returns a generic error and a bounded `Retry-After` delay. Only decimal seconds from 1 through 60 are accepted. Other values or a missing header yield 60 seconds. The five pages remove any previous snapshot, stop checkout polling and require manual retry after the delay. A visible page can reuse a valid read ticket. Expiry or a suspended tab requires a new manual session exchange after the same delay.

Missing configuration returns 503. Login failures return 401, origin or binding denials return 403, and malformed selectors return 400. Responses prohibit caching. The handler uses a seven-second upstream deadline. The HTTP listener provides a separate deadline for unresponsive dependencies.

## Verification and rollback

Run `pnpm typecheck` and `pnpm test` from `packages/billing-client`. Tests inject synthetic auth and billing responses through `createBillingReadHandler(config)` using `fetchImpl`. They do not establish live issuer trust, route configuration, provider settlement or account entitlements.

For rollback, withdraw both dedicated route mappings and restore the previous unavailable billing view. Rotating the independent read-ticket key across replicas invalidates outstanding read tickets. Existing Worker account sessions have their own expiration and revocation lifecycle.

## Routing and rollback

After provisioning the approved environment, run `pnpm --filter @szl-holdings/billing-client start:read` with Node 24. The server listens on IPv4 loopback only. The shared Vite proxy accepts the dedicated port via `SZL_BILLING_READ_PORT`. It forwards the two read paths, preserves the original host and excludes local tenant or API key injection. When configured, the shared proxy rejects other billing paths. Use a dedicated product origin if other billing operations are needed elsewhere. The shared proxy does not host the production website.

At a production TLS terminator, route the two exact paths to the local read listener and preserve the original Host, Origin, same-origin cookies, anti-forgery headers and read authorization. Keep other billing paths outside the listener. Never cache these responses. Verify login, sign-out, account change, denial and revocation with an approved test account first. If any check fails, withdraw the two read routes and roll back the listener and frontend together. Restore the last reviewed configuration and invalidate issued sessions under the billing owner's policy. Do not restore a stale client snapshot.
