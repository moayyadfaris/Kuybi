# 0014. Two editions on one base, in one repository

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Kuybi is used as one backend with all its features ([0001](0001-modular-monolith-shared-schema.md)),
and as the center of several services. A service needs the same foundations (settings,
database, queues, outbox, health, logs) but none of the features. A copy with the features
deleted would drift from Kuybi, and a separate package would need its own releases.

## Decision

- One repository holds two applications: **Kuybi** (`src/main.ts`, `src/modules`) and
  **Kuybi Service** (`src/service`), a small API and worker with one example feature.
- Both are built on the **base**: `src/shared`, `src/core` and `src/infrastructure`. The base
  names no feature. An edition or a module hands it what it needs: modules, settings,
  entities, health checks, counters, email templates, permissions.
- Kuybi Service imports only the base, and nothing imports Kuybi Service.
- A service has its own database, holding the base tables (`outbox_messages`,
  `idempotency_keys`) and its own. It stores Kuybi's user ids without a foreign key.
- A service trusts Kuybi's sign-in ([0013](0013-shared-sign-in.md)) through
  `src/core/service-auth`. What a role may do in a service is written in that service's code;
  Kuybi decides only who has the role. An unlisted role may do nothing.
- `npm run create:service` writes a separate project from the base and `src/service`. The
  project keeps the base in its own folders and records their checksums in `kuybi.json`, so
  `npm run update:service` can replace the files that were not edited there.
- `APP_NAMESPACE` keeps the cache, rate limits and queues of applications apart when they
  share a Redis server. Kuybi keeps its old names while it is not set.

## Consequences

- A fix in the base reaches both editions. A change to the base must suit both.
- The base tables are created by two sets of migrations: a change to a base entity needs a
  migration in each edition.
- Services know a user's id, email and roles from the token, nothing else. Anything more
  has to be asked from Kuybi.
- A service that edits its copy of the base has to merge later changes to those files by hand.
  `update:service` lists such a file until someone marks it as resolved.
- Kuybi's build also contains Kuybi Service (`dist/service`). It is not started from there
  unless asked to.

## Enforcement

- ESLint `import-x/no-restricted-paths`: the base cannot import an edition, and neither
  edition can import the other.
- `npm run build:service` compiles Kuybi Service with only the files it imports.
- `npm run check:editions` (CI) runs both built editions with their workers and one sign-in.
- `test/service/notes.integration.spec.ts` fails if the service's migrations do not match its
  entities.
- CI creates a project outside the repository, runs its own checks and tests, and runs it
  next to Kuybi.
