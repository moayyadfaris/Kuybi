# Kuybi Service Implementation Plan

**Goal:** a second, small application in `src/service` that is built on the same base as
Kuybi and trusts Kuybi's sign-in.

**Architecture:** the base (`core`, `shared`, `infrastructure`) stops naming features. Each
edition gives it its settings, entities, queues and health checks. Checking Kuybi's tokens
lives in the base, so services receive fixes to it.

**Spec:** [TWO_EDITIONS_DESIGN.md](TWO_EDITIONS_DESIGN.md), phase 2

## Global constraints

- `docs/api/openapi.json` does not change.
- Without `APP_NAMESPACE`, Kuybi's Redis keys and queue names stay as they are.
- Jobs queued before an upgrade still run after it: queue and job names do not change.
- No new packages.
- `src/service` imports only the base; nothing outside it imports `src/service`.

## Decisions made while planning

- Account emails move to `users`, not `auth`: both modules send them, and `auth` depends on
  `users`.
- Both editions share the code that starts and stops a process, and the list of base modules.
- What happens in the service after a sign-out is checked with real processes
  (`npm run check:editions`): in one test process both applications would share passport's
  strategies.
- The test of migrations against entities now covers the base's tables too.
- `ENV_FILE` names the settings file, so that both editions can run from one clone.

## Review focus

- Kuybi's public keys cannot be fetched: refused with 503, not 401, and not ready.
- An unknown key id must not cause a request to Kuybi for each call.
- A token that is valid but has no session id: refused.
- Someone else's note: 404, not 403, so its existence is not revealed.
- Both applications on one Redis: jobs, cache, limits and locks stay apart.

## Tasks

1. [x] Queues, metrics, health checks and database options leave the base
2. [x] Settings and their validation split into base and Kuybi
3. [x] Account emails move to `users`
4. [x] Permission checking moves to the base
5. [x] Startup, shutdown and the module list move to the base
6. [x] Checking Kuybi's tokens: `src/core/service-auth`
7. [x] `src/service`: notes, migration, API and worker; `start:service:dev`
8. [x] Lint rules, CI, tests across both editions, ADR 0014
