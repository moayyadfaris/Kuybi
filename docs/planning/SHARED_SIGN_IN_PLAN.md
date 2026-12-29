# Shared Sign-in Implementation Plan

**Goal:** Kuybi signs access tokens that other services can check without being able to
create them.

**Architecture:** A `TokenKeyring` in the base loads EC keys from a file. Kuybi signs with the
active key and publishes the public halves. `JwtStrategy` picks the key from the token's
header and keeps every check it makes today. Without a key file nothing changes.

**Spec:** [TWO_EDITIONS_DESIGN.md](TWO_EDITIONS_DESIGN.md), phase 1

## Global constraints

- No new packages.
- With no keys configured, existing tests pass unchanged.
- `HS256` is checked only against `JWT_SECRET`, `ES256` only against a configured key.
- Error messages and logs never contain key material.
- Default access token lifetime: 10 minutes, in `.env.example` too.

## Review focus

- A key file that is missing, malformed, or has duplicate ids: Kuybi refuses to start and
  names the file and the reason.
- An active key that is unknown or has no private half: same.
- A token signed with `HS256` using the public key as the secret: 401.
- A role that expired, or was turned off, is not in `roles`.
- Turning keys on while people are signed in: their tokens keep working.

## Tasks

### 1. Keyring

Create `src/core/auth/token-keyring.ts`; test `test/unit/core/auth/token-keyring.spec.ts`.

- `TokenKeyring.load(options: { file?: string; activeKey?: string }): TokenKeyring`
- `signingKey: { kid: string; privateKey: KeyObject } | null`
- `jwks(): { keys: PublicJwk[] }`
- `verificationKeyFor(token: string, secret: string): KeyObject | string`, which throws an
  error named `JsonWebTokenError` when no key fits

- [x] Tests for loading, refusing bad files, publishing and choosing a key
- [x] Implement; tests pass

### 2. Sign and verify

Modify `configuration.ts`, `validation.ts`, `access-token.service.ts`, `jwt.strategy.ts`,
`auth.module.ts`, `jwt-payload.ts`.

- Settings: `JWT_KEYS_FILE`, `JWT_ACTIVE_KEY`, `JWT_ISSUER` and `JWT_AUDIENCE` (both `kuybi`)
- Session tokens gain `roles`, `iss`, `aud`. The password-change token gains none of them, and
  is always signed with `JWT_SECRET`, so no service can accept it.

- [x] Integration tests in `test/integration/auth/shared-sign-in.integration.spec.ts`
- [x] Implement; tests pass

### 3. Endpoints

- `GET /.well-known/jwks.json`: public keys, no `/api` prefix, no envelope, cacheable for 5
  minutes, no rate limit; `{ "keys": [] }` without keys
- `GET /api/v1/auth/session/check`: 204 while the session is valid, otherwise 401; no rate
  limit, because all calls from a service share its address

- [x] Tests in the same file; implement; tests pass

### 4. Key command and documents

- `npm run keys:generate -- <file>` adds a key to the file (readable by its owner only) and
  prints its id and the next steps
- `keys/` ignored by Git and Docker; `.env.example`; ADR 0013; OpenAPI document

- [x] Test the command; run every suite and CI check
