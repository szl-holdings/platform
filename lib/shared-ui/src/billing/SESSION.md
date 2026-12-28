# Supplying account readback to a browser application

The Sentra, Counsel, Terra, Vessels and Carlota Jo pages render the shared
`BillingAccount`. One `BillingSessionProvider` around a single authenticated
account subtree supplies all of those pages. A missing session leaves readback
unavailable and sends no account request.

## Host contract

The host needs a trusted server-side identity exchange and a same-origin
`/api/billing/account` read proxy. Neither service is provisioned by this UI.
The host backend authenticates the user, resolves the authorized account and
performs the signed exchange with the billing Worker. The browser must never
receive assertion keys, assertions or upstream issuer credentials.

Import `createBillingSession` and `BillingSessionProvider` from
`@szl-holdings/shared-ui/billing`. Start with a null handle. After the host
has checked for a successful exchange for the still-current login, call
`createBillingSession(accountId, responseBody)` once outside React render.
Use the account ID from the authenticated host and the successful issued
session body with a token and an absolute Unix expiry in seconds. The
account ID is a consistency check on the Worker response. Discard the raw
body immediately. Keep only the returned handle in memory.

```tsx
<BillingSessionProvider value={handle}>
  <AccountRoutes />
</BillingSessionProvider>
```

Revoke the old handle with `handle?.revoke()` and set it to null before
switching accounts, unmounting the host or logging out. Abort pending exchanges
and discard results belonging to previous logins. A nested null provider blocks
inherited and direct credentials. A session also clears locally on expiry,
page hide, an app sign-out, a revocation event or a 401 response. Local
cleanup does not revoke a server session. The identity owner remains
responsible for server-side revocation.

Never persist the response, token or handle in logs, serialized state,
browser storage, URLs or a shared cache. Keep this provider out of server
rendering. Its account view cannot establish settlement or authorize access.
