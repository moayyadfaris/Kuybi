# 0015. Services get short tokens from Kuybi for one other service

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Shared sign-in (0013) covers people. A job in one service that must call another has no person, so
it has no token, and the called service cannot tell who is calling. The
[design](../planning/SERVICE_SIGN_IN_DESIGN.md) compares the options.

## Decision

- Kuybi keeps an account for each service, with up to two secrets of 256 random bits. It stores only
  their SHA-256 hashes and shows a secret once.
- The name of an account never changes and is never used again, not even after the account is
  deleted, because other services name it in their permissions.
- `POST /oauth/token` is the client credentials grant of OAuth 2.0 (RFC 6749). The caller names one
  service in `audience`. Path and answers are the standard's, without Kuybi's prefix, envelope or
  problem details.
- The token is signed with the published key and lives 10 minutes. It has `sub: service:<caller>`
  and `aud: kuybi:<called>`, and no session, role or email. Shared sign-in must be on.
- Kuybi does not say what a service may do. The called service decides that.
- In the called service only routes with `@ServiceRoute` accept these tokens, and those accept no
  people. `servicePermissions` lists what each caller may do; one that is not listed may do nothing.
  The caller is not put in `request.user`, which always means a person.
- These routes have no rate limit by address, because all calls of a service come from one.
- The calling service keeps the token in memory and renews it after half its life. Without Kuybi its
  calls go on for at least 4 minutes. It asks Kuybi at most every 5 seconds after a failure, follows no
  redirect, and refuses plain http outside development unless `KUYBI_ALLOW_HTTP` is set.
- Kuybi's own API refuses these tokens, because they have no session.
- Managing accounts needs the permission `manage ServiceAccount`. By default only super-admins have
  it, and the `admin` role is left out on purpose.
- Wrong secrets are counted by address and name, and by address. The secret is checked first, so a
  right one always works and nobody can lock a service out. The limit exists for the audit log:
  nobody guesses 256 random bits.

## Consequences

- A stopped service or removed secret gets no new tokens, but those that exist work for up to 10
  more minutes.
- Kuybi must be reachable for a new token.
- A token can be used again at the service it was made for, by that service or whoever takes it over.
- Whoever holds `manage ServiceAccount` can act as any service. Give it out like super-admin.

## Enforcement

`test/integration/service-accounts/service-accounts.integration.spec.ts` covers who may manage
accounts, the life of a secret, the token's contents, that Kuybi refuses it, and what is recorded.
`test/unit/core/service-auth/service-auth.spec.ts` covers the called service: every kind of wrong
token, permissions, and a service without a name. `service-calls.spec.ts` beside it covers
the calling service: one token for many calls, renewal, and Kuybi being down.

`npm run check:editions` (CI) runs Kuybi and three services as separate processes. A job of one calls
another, also after Kuybi has stopped, and the token is refused everywhere else.
