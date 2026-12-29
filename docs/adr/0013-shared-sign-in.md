# 0013. Other services check access tokens with a published key

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Services built next to Kuybi must recognize its users without a second sign-in. Access
tokens are signed with `JWT_SECRET`, so a service able to check one could also create one,
for any user. Asking Kuybi about every request would make each service as slow, and as
unavailable, as Kuybi.

## Decision

- Kuybi can sign access tokens with a private key (ES256) and publishes the public halves at
  `GET /.well-known/jwks.json`. Services hold only public keys.
- It is off until configured. `JWT_KEYS_FILE` holds the keys Kuybi accepts and publishes;
  `JWT_ACTIVE_KEY` names the one that signs. A file or key that cannot be used stops the
  startup.
- A token is checked with `JWT_SECRET` if its header says `HS256`, and with the published key
  its header names if it says `ES256`. Nothing else is accepted.
- Session tokens carry `roles` (every role in force), `iss` and `aud`. A service must check
  the signature, `iss`, `aud`, `exp` and that `sid` is present.
- The temporary password-change token is always signed with `JWT_SECRET` and carries no
  `aud`, so no service accepts it.
- Kuybi still checks the session, the user and the roles in the database on every request.
  `GET /api/v1/auth/session/check` offers the same check to services, for sensitive actions.

To turn it on or rotate a key without signing anyone out: `npm run keys:generate`, deploy
the file everywhere, wait 10 minutes, then set `JWT_ACTIVE_KEY`. Remove an old key once its
last tokens have expired.

## Consequences

- A leaked service cannot create tokens. A leaked key file can: treat it as a secret.
- Services learn about a sign-out, a deactivated account or a role change only when the
  token expires, up to 10 minutes later by default. A longer `JWT_ACCESS_EXPIRES_IN` makes
  this longer.
- Role names become a contract with every service.
- The two service-facing endpoints have no rate limit, because all calls from a service
  share its address. Limit them at the proxy if they are reachable from outside.
- `JWT_SECRET` is still required.

## Enforcement

`test/integration/auth/shared-sign-in.integration.spec.ts` checks tokens as another service
would, and that forged ones are refused. `test/unit/core/auth/token-keyring.spec.ts` covers
unusable key files and the choice of key.
