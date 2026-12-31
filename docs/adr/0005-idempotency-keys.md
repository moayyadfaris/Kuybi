# 0005. Idempotency keys for retried unsafe requests

- **Status:** Accepted
- **Date:** 2026-10-18, changed 2026-12-31 (saved work)

## Context

Mobile and web clients retry requests on timeouts. For a `POST` that creates something
(an upload, a story) a retry after a lost response creates a duplicate. Uniqueness
constraints cannot help when the duplicate is legitimate data.

## Decision

- Endpoints marked `@Idempotent()` accept an `Idempotency-Key` header. The key is scoped
  per user and route; the request body's SHA-256 fingerprint is stored with it.
- The first request with a key claims it (a unique `(scope, key)` index decides races:
  exactly one concurrent request proceeds). Its response is stored for 24 hours and
  replayed to any retry with the same key and body (header `Idempotent-Replayed: true`).
  The same key with a different body answers 422; a retry while the first request is
  still running answers 409; a 5xx releases the key so the retry runs.
- An in-progress claim holds a **lease** of 60 seconds, renewed by an in-process
  heartbeat every 20 seconds. A retry may take over only an expired lease (the owner
  crashed). Staleness is computed on the database clock, and a `lockId` fencing token
  stops a resurrected original request from overwriting the new owner's result.
- The outcome is stored after the work has committed, so a failure in between used to make a
  retry do the work again. Therefore the handler saves its work through
  `IdempotentWork.once(name, work, load)`, which stores the id of the created row in the
  key's `work` column **in the work's own transaction**. A retry that takes the key over
  loads that row instead of creating another. A 5xx keeps a key that has saved work,
  without its lease, so the retry need not wait.
- Recording the work requires the `lockId`. An attempt that lost its key rolls back.
- Requests without the header behave as before.

## Consequences

- Safe retries for clients that send the header; the front end must generate and resend
  the key per logical operation.
- One extra database round trip per idempotent request; a table to prune (expired keys).

- After a failure, the retry's answer is built again: it shows the row as it is by then, and
  is 404 if the row was deleted meanwhile.
- After a crash, retries answer 409 until the lease ends, because a crashed request cannot
  be told from a slow one.
- Work outside the database (S3, another service) is not covered. Use the outbox, or the
  other system's own idempotency key.

Rejected: one transaction around the request (it would hold a connection during uploads),
storing the whole answer in the transaction (it is built after the commit), and a unique
request id in every table. See the [design](../planning/IDEMPOTENT_WORK_DESIGN.md).

## Enforcement

- Tests: `test/integration/idempotency/` (claim, replay, body mismatch, lease takeover,
  fencing) and the interceptor unit tests.
- `idempotent-routes.integration.spec.ts` fails each route after its commit and repeats the
  request. It reads the routes from the source, so a new `@Idempotent()` route that it does
  not cover fails the build.
- CORS allows the `Idempotency-Key` header (`configureApp`).
