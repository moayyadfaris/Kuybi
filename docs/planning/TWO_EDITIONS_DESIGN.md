# Two editions in one repository

- **Status:** Proposed
- **Date:** 2026-12-29
- **Replaces:** the options in [SHARED_CODEBASE_STRATEGY.md](../SHARED_CODEBASE_STRATEGY.md),
  once accepted

## Summary

One repository will offer two editions built on the same base:

- **Kuybi**, today's application: accounts, permissions, content, media and audit. It is
  also where people sign in.
- **Kuybi Service**, a small starting point for one microservice. It has no users or
  passwords. It trusts the sign-in done by Kuybi.

People sign in once and every service recognizes them.

## Why

Kuybi is used in two ways: as one backend that carries a lot of traffic, and as the base
of several services. The second way does not work well today:

- Each copy brings stories, categories, tags, countries and post types that a service such
  as "orders" does not need.
- Each copy has its own users. Someone signed in to one service is unknown to the others.
- Fixes reach the copies by comparing and pasting files.

### What is already true

- `src/core`, `src/shared` and `src/infrastructure` (about 8,000 of 41,600 lines) import no
  feature module, and lint enforces it. This is the base.
- We removed stories, categories, tags, countries, post types and web from a copy. The only
  compile errors were in the four files that register modules or seeders.
- `JwtAuthGuard` is in the base and does not know how a token is checked. A service can
  supply its own check.

## Goals

1. Someone can choose an edition in a minute, from the README.
2. One sign-in works in Kuybi and in every service.
3. A service cannot create a sign-in token.
4. A fix to the base is made once, and existing services can take it with one command.
5. Someone who needs only Kuybi sees no new setup or settings.

### Not in this design

- An npm package of the base. The layout leaves room for it later.
- Calls between services without a user, such as from a scheduled job.
- A message broker. Services are not told when a user is changed or deleted.
- Moving Kuybi's own modules (stories, media and so on) into separate services.

## Choosing an edition

The README and the quick start will open with this table:

| I want to build                      | Use                 | Do this                                         |
| ------------------------------------ | ------------------- | ----------------------------------------------- |
| One backend, with or without content | Kuybi               | Clone the repository and follow the quick start |
| A microservice                       | Kuybi Service       | Clone it, then `npm run create:service`         |
| Several services with one sign-in    | Kuybi, plus Service | Run one Kuybi, and create a project per service |

There is no edition setting and no edition branch. A clone always contains both, and the
command you run decides which one you get.

### Kuybi

```bash
git clone https://github.com/moayyadfaris/Kuybi.git
cd Kuybi
```

The rest of the quick start is unchanged. `src/service` is in the clone but not in the
running application. You can leave it or delete it.

### Kuybi Service

```bash
git clone https://github.com/moayyadfaris/Kuybi.git
cd Kuybi
npm ci
npm run create:service -- orders --out ../orders
```

This writes a separate project. It contains the base and one example feature, and nothing
from `src/modules`:

```
orders/
├── src/
│   ├── core/ shared/ infrastructure/   the base, copied unchanged
│   ├── auth/permissions.ts             what each role may do here
│   ├── modules/notes/                  the example feature; replace it with yours
│   ├── database/                       entity list and the first migration
│   ├── app.module.ts, main.ts          the API
│   └── worker.module.ts, worker.ts     the worker
├── test/                               helpers, and a test of the example
├── .env.example                        ready for this service
├── docker-compose.yml, Dockerfile
├── package.json                        only the packages it uses
└── kuybi.json                          the Kuybi commit it came from, and file checksums
```

Then, in `orders`: copy `.env.example` to `.env`, start the containers, run the migration
and start it, as with Kuybi. It has its own Git history and can be deployed on its own.

The command refuses a folder that is not empty. The name sets the package name, database
name, cache namespace, queue prefix and log name, so two services do not collide.

### Trying both without creating a project

```bash
npm run start:dev           # Kuybi on 4040
npm run start:service:dev   # the service on 4060
```

### Alternatives considered

| Option                                | Why not                                                                                            |
| ------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `EDITION=service` in `.env`           | Ships unused code, packages and tables, and one wrong value changes what a server exposes          |
| A `service` branch                    | Every fix must be merged twice, and the branches drift                                             |
| A second repository                   | Same, and the owner wants one repository                                                           |
| npm workspaces (`apps/`, `packages/`) | Moves almost every file now, for a benefit that arrives only with an npm package. Can be done then |
| An npm package now                    | Each change to the base would have to stay compatible, which is too early at 0.1.0                 |

## Layout

```
src/
├── core/ shared/ infrastructure/   the base
├── modules/                        Kuybi's features
├── app.module.ts, main.ts, ...     Kuybi
└── service/                        Kuybi Service
    ├── auth/  modules/notes/  database/
    ├── app.module.ts, main.ts
    └── worker.module.ts, worker.ts
```

`src/service` is a real application that CI builds, runs and tests. The generator copies
it, so the template cannot rot. Its files import each other through `@service/*`. That
alias means `src/service/*` here and `src/*` in a generated project, so no import has to be
rewritten.

New lint rules: `src/service` may import only the base, and nothing outside it may import
`src/service`.

### What must leave the base first

The base imports no feature, but it still names some. Each moves to the edition or module
that owns it:

| In the base today                                                             | Change                                                         |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `stories`, `attachments`, `auth`, `audit` settings in `configuration.ts`      | Split into base settings and Kuybi settings                    |
| Feature queues in `QueueName` and `queues.module.ts`                          | Base keeps email and dead-letter; modules register their own   |
| `stories_created_total` and login counters in `MetricsService`                | Move to `stories` and `auth`                                   |
| The S3 check in `/api/health`                                                 | Added by Kuybi, not by the base                                |
| Account email templates                                                       | Move to `auth`; the base keeps sending and rendering           |
| Permission checks (`AbilityGuard`, `@CheckAbility`, actions) in `modules/acl` | Checking moves to the base; stored roles stay in `acl`         |
| `app.setup.ts`, and startup and shutdown code in `main.ts` and `worker.ts`    | Move to the base, so both editions start and stop the same way |
| `postgres-options.ts` imports Kuybi's entity list                             | Takes the list as an argument                                  |

These changes must not alter Kuybi's API: `docs/api/openapi.json` stays identical.

### Sharing one Redis

Queue names have no prefix today, and rate-limit counters use one fixed prefix. Two
applications on the same Redis database would run each other's jobs and share limits. Both
get a prefix from a new setting, `APP_NAMESPACE`. For Kuybi the default keeps today's key
names, so an upgrade loses no queued job.

## One sign-in

### Flow

1. A person signs in to Kuybi, as today.
2. Kuybi signs the access token with a private key.
3. It publishes the matching public key at `GET /.well-known/jwks.json`.
4. The client sends the token to any service.
5. The service checks it with the public key, without calling Kuybi or its database.

Refreshing and signing out stay in Kuybi.

Today tokens are signed with one shared secret (`JWT_SECRET`). Any service able to check
such a token could also create one, for any user. With a key pair, services hold only the
public half.

### The token

Signed with ES256. The packages Kuybi already uses support it, so nothing is added.

| Claim          | Content                                | New |
| -------------- | -------------------------------------- | --- |
| `sub`, `email` | The person                             |     |
| `role`         | Main role, kept for existing clients   |     |
| `roles`        | Names of all roles active at that time | Yes |
| `sid`, `cv`    | Session and credentials version        |     |
| `iss`, `aud`   | Who issued it, and for which system    | Yes |
| `exp`          | 10 minutes by default                  |     |

A service accepts a token only if the signature, `iss`, `aud`, `exp` and `sid` are all
valid. The temporary token for a forced password change gets no `aud` and has no `sid`, so
services refuse it.

Only ES256 is accepted for a published key. Otherwise an attacker could sign a token with
the old method, using the public key as the secret.

### Turning it on

Shared sign-in is off until keys are configured, so a single Kuybi keeps working with
`JWT_SECRET`. Two settings control it:

- `JWT_KEYS_FILE`: the keys Kuybi accepts, and publishes the public half of
- `JWT_ACTIVE_KEY`: the key it signs with; empty means `JWT_SECRET`, as today

Turn it on in two deployments: first add the keys everywhere, then set the active key. In
between, every instance already accepts the new tokens, so nobody is signed out. Rotate a
key the same way, and remove the old one after the token lifetime. `npm run keys:generate`
creates a key.

### Permissions in a service

Kuybi decides **who has a role**. Each service decides **what that role may do there**, in
code:

```ts
export const permissions = {
  user: [
    { action: Action.Create, subject: 'Note' },
    { action: Action.Read, subject: 'Note', conditions: { userId: '${userId}' } }
  ],
  admin: [{ action: Action.Manage, subject: 'Note' }]
}
```

Controllers use the same `@CheckAbility` as in Kuybi. `super-admin` may do everything, as
in Kuybi. A role the service does not list may do nothing.

This way a service adds its own rules without a change to Kuybi. The cost is that role
names become a contract: renaming one in Kuybi removes its access in the services.

### Delay after a sign-out

Kuybi checks the session on every request, so there a sign-out, suspension or role change
works at once. A service learns of it when the token expires: **up to 10 minutes later**.
The owner accepted this on 2026-12-29. `.env.example` sets the lifetime to one hour and will
change to 10 minutes.

For sensitive actions, `@RequireLiveSession()` asks Kuybi whether the session is still
valid, through a new endpoint, `GET /api/v1/auth/session/check`. If Kuybi does not answer,
the action is refused with `503`.

### When Kuybi is down

Services keep accepting tokens, because they hold the public keys in memory. Nobody can
sign in or refresh, so access ends as tokens expire. A service that starts while Kuybi is
down has no keys: it reports "not ready" and retries. For an unknown key id, a service
fetches the keys again at most once a minute.

### User data in a service

Tables store the user's id without a foreign key. A service that needs a name asks Kuybi
with the caller's token, or the client combines the two. When a user is deleted, the
service's rows stay. Each service must decide how to handle that.

## Updating a service

```bash
cd Kuybi && git pull
npm run update:service -- ../orders
```

`kuybi.json` holds a checksum of each base file. The command replaces files that were not
edited, lists those that were, and does not touch them. It also reports changed packages
and base migrations to add. It changes nothing if the project has uncommitted work.

So the rule for a service is: do not edit the base folders; add code outside them.

## Running under load

The design already allows several copies of each process: sessions are in PostgreSQL,
rate limits and queues in Redis, and outbox rows are claimed so that two workers do not take
the same one. We have not published measurements, so the site will not claim numbers yet.

Phase 4 measures sign-in, one authenticated read, one public cached read and one write with a
job, with one and with several API copies. We publish the scripts, hardware, data size,
commit, latencies and error rate. Kuybi reads the user and session from the database on
every authenticated request, so that is the first limit to look for.

## Phases

Each phase can be released alone.

**1. Shared sign-in.** Keys, the public key endpoint, the new claims and the session check.

- A token signed before the switch still works after it.
- Tests refuse: a wrong key, wrong `aud`, expired token, password-change token, and a token
  signed with the public key as a secret.
- With no keys configured, every existing test passes unchanged.

**2. Kuybi Service in the repository.** Clean the base, then add `src/service`.

- CI starts both editions, signs in once, and uses that token in both.
- The service's database contains only the outbox, idempotency and example tables.
- Two applications on one Redis do not run each other's jobs.
- Kuybi's OpenAPI document is identical.

**3. `create:service` and `update:service`.**

- On every push, CI creates a project outside the repository, installs, lints, builds,
  migrates and tests it.
- An update keeps an edited file and reports it.

**4. Proof and documentation.** Load tests, a guide to building microservices, the edition
table on the site, and the GitHub description. Until then we describe Kuybi as a modular
backend that can run as several instances.

Phases 1 and 2 each add a decision record: 0013 for shared sign-in, 0014 for the two
editions. 0014 extends [0001](../adr/0001-modular-monolith-shared-schema.md): Kuybi itself
stays a modular monolith.

## Risks

| Risk                                    | Answer                                                                                            |
| --------------------------------------- | ------------------------------------------------------------------------------------------------- |
| The private key leaks                   | Anyone could sign in as anyone. Keep it out of Git and images; remove it from the file and rotate |
| Cleaning the base breaks Kuybi          | Small steps, full test suites, identical OpenAPI document                                         |
| Kuybi becomes a single point of failure | Run several copies. Services keep working for the token lifetime                                  |
| Teams edit the base and cannot update   | `update:service` shows which files; the guide explains where code belongs                         |
| CI takes longer                         | The service jobs run in parallel with today's                                                     |

## Choices to check in review

Made here, not yet discussed:

1. The names: "Kuybi Service", `create:service`, `update:service`.
2. Roles come from Kuybi, and permissions are written in each service's code.
3. Audit and uploads stay in Kuybi for now, because their tables refer to users.
4. All services share one `aud`. A token for one service therefore works in all of them.
5. `super-admin` may do everything in every service.
