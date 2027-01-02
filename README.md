<div align="center">

# 🦊 Kuybi

**The NestJS backend you would build yourself, if you had the time.**

Accounts, permissions, content, files, jobs and an audit log, already working together.<br>
Run it as one application, or as the sign-in for a group of microservices.

[![CI](https://github.com/moayyadfaris/Kuybi/actions/workflows/ci.yml/badge.svg)](https://github.com/moayyadfaris/Kuybi/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/moayyadfaris/Kuybi?color=E0234E)](https://github.com/moayyadfaris/Kuybi/releases)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-339933)](https://nodejs.org/)
[![NestJS 12](https://img.shields.io/badge/NestJS-12-E0234E)](https://nestjs.com/)
[![TypeScript 6](https://img.shields.io/badge/TypeScript-6-3178C6)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue)](./LICENSE)

[**Documentation**](https://kuybi.dev/docs) ·
[Quick start](#quick-start) ·
[Microservices](#from-one-backend-to-many-services) ·
[Performance](#performance) ·
[Changelog](./CHANGELOG.md)

</div>

---

Most backends start with the same months of work: sign-in, roles, uploads, emails, retries,
logs. Kuybi is that work, finished and tested, in a codebase you own. Clone it, run it, and add
your own modules next to the ones that are there.

```mermaid
flowchart LR
  apps([Web and mobile apps]) --> api[Kuybi API<br/>one or more copies]
  services([Your services]) -- sign-in --> api
  api --> pg[(PostgreSQL<br/>data and saved jobs)]
  api --> redis[(Redis<br/>cache and queues)]
  api --> s3[(S3<br/>files)]
  pg --> worker[Kuybi worker<br/>one or more copies]
  redis --> worker
  worker --> mail([Email])
  worker --> images([Thumbnails])
```

## Why Kuybi

- **Access ends when you end it.** Every token belongs to a session in the database. Sign
  someone out or reset their password, and Kuybi refuses their next request.
- **Permissions reach single records.** "Edit your own stories" is a rule, not an `if`. Lists
  are filtered by the same rules, so a hidden draft never shows up in a page of results.
- **Jobs follow your data.** Emails and image processing are saved in the same transaction as the
  change that causes them. If the change fails there is no job, and if Redis is down the job is kept
  and tried again.
- **Retries are safe.** Send an `Idempotency-Key` when you create something, and a repeated
  request returns the first result instead of a second copy.
- **It refuses to start when it is not safe.** In production, a missing or weak secret stops the
  start with a clear message.

## Quick start

You need [Node.js 24](https://nodejs.org/) and [Docker](https://www.docker.com/).

```bash
git clone https://github.com/moayyadfaris/Kuybi.git && cd Kuybi
npm ci
npm run setup                   # .env, PostgreSQL and Redis in Docker, tables, the first admin
npm run dev                     # the API on http://localhost:4040, and the worker
```

`setup` can run again at any time: it keeps your `.env` and your data. The first time, it picks other
ports for PostgreSQL and Redis if the usual ones are taken. When something does not work,
`npm run doctor` says what is wrong and how to fix it.

<details>
<summary>The same, step by step</summary>

```bash
cp .env.example .env            # the defaults work with the containers below
docker compose up -d            # PostgreSQL 16 and Redis 7

npm run migration:run
npm run db:seed:acl             # roles and permissions; must run before the users
npm run db:seed:countries
npm run db:seed:users           # the first admin

npm run start:dev               # the API
npm run start:worker:dev        # the worker, in a second terminal
```

If port 5432 or 6379 is taken, set `DB_PORT` or `REDIS_PORT` in `.env` before you start the
containers. With your own PostgreSQL and Redis, set `DB_*` and `REDIS_*` in `.env` and leave out the
containers, or run `npm run setup -- --no-docker`.

</details>

In a second terminal, publish a story and read it back without signing in (this uses [`jq`](https://jqlang.org/)):

```bash
TOKEN=$(curl -s localhost:4040/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@kuybi.dev","password":"Admin@123"}' | jq -r .data.accessToken)

curl -s localhost:4040/api/v1/stories \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"title":"Hello, Kuybi","details":"<p>My first story</p>",
       "type":"STORY","status":"PUBLISHED","priority":"NORMAL"}'

curl -s localhost:4040/api/web/v1/stories | jq '.data.data[0].title'     # "Hello, Kuybi"
```

> [!WARNING]
> `admin@kuybi.dev` / `Admin@123` is public knowledge. Change it before anyone else can reach
> your server.

| Also useful                            | What                                              |
| -------------------------------------- | ------------------------------------------------- |
| `npm run start:dashboard`              | A view of the job queues on http://localhost:4050 |
| http://localhost:4040/api/docs         | Every endpoint, ready to try (off in production)  |
| http://localhost:4040/api/health/ready | Whether the API can serve requests                |

File uploads need an S3 bucket (`S3_*` in `.env`), and email needs a mail server (`SMTP_*`). Everything
else works without them.

## What is included

| Area                | What you get                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Accounts**        | Registration, email verification, password reset and rules, account lockout, sessions per device                    |
| **Permissions**     | Five ready roles and your own, rules with conditions, roles that expire                                             |
| **Content types**   | Define types and fields through the API: 28 field types, validated on every write                                   |
| **Stories**         | Articles with a review workflow, categories, tags, media and version history                                        |
| **Files**           | Uploads straight to S3 or through the API, checked by content and not by name, with thumbnails and no EXIF data     |
| **Public API**      | A read-only, rate-limited API for your website that returns only chosen fields                                      |
| **Audit log**       | Who did what, including refused attempts, with search                                                               |
| **Background jobs** | BullMQ in a separate worker, failed jobs kept for inspection, a dashboard                                           |
| **Operations**      | Structured logs, OpenTelemetry traces, Prometheus metrics and alert rules, Sentry, health checks, graceful shutdown |

**Not included:** a user interface. Kuybi is only the backend.

## From one backend to many services

This repository holds two applications built on the same foundations.

| I want to build                      | Use               | Do this                                                                     |
| ------------------------------------ | ----------------- | --------------------------------------------------------------------------- |
| One backend, with or without content | **Kuybi**         | Follow the [quick start](#quick-start)                                      |
| A microservice                       | **Kuybi Service** | Clone this repository, then `npm ci` and `npm run create:service -- orders` |
| Several services with one sign-in    | Both              | Run one Kuybi, and create a project for each service                        |

`create:service` writes a separate project next to your clone, with its own database, worker,
tests, Dockerfile and CI, and none of Kuybi's features. When Kuybi's foundations improve,
`npm run update:service -- ../orders` brings the changes in and leaves the files you edited to
you.

People sign in once, and every service recognizes them:

```mermaid
sequenceDiagram
  actor Person
  participant Kuybi
  participant Orders as Orders service
  Person->>Kuybi: Sign in
  Kuybi-->>Person: Token, signed with a private key
  Orders->>Kuybi: Get the public keys (then kept)
  Person->>Orders: Request with the token
  Orders->>Orders: Check the token itself
  Orders-->>Person: Answer
```

A service checks tokens without calling Kuybi, so Kuybi is neither its speed limit nor its single
point of failure. The price: a service notices a sign-out only when the token expires, after 10
minutes by default. Mark the routes that cannot wait with `@RequireLiveSession()`, and those ask
Kuybi every time.

A job has no person behind it, so a service can also call another as itself. Kuybi gives it a token for
that one service, and the called service decides what the caller may do.

Read [how to build a service](./src/service/README.md), or why it works this way:
[shared sign-in](./docs/adr/0013-shared-sign-in.md), [two editions](./docs/adr/0014-two-editions.md),
[calls between services](./docs/adr/0015-service-sign-in.md).

## Performance

Requests per second, measured in containers with one CPU for each API copy, 100,000 stories and
100,000 notes. No request failed.

| Request                                           | 1 copy | 4 copies |
| ------------------------------------------------- | -----: | -------: |
| Kuybi: public list, 20 of 100,000 stories         |    610 |    1,965 |
| Kuybi: read your own profile                      |    350 |      806 |
| Service: read a note, checking the token itself   |  4,429 |   12,464 |
| Service: the same, asking Kuybi about the session |    641 |    1,419 |
| Service: create a note, which starts a job        |  1,909 |    3,500 |

These come from a laptop, so use them to compare requests with each other, not to size servers.
[All results, response times and limits](https://kuybi.dev/docs/operations/performance) are
published, including sign-in, which is slow on purpose. Run it yourself with `npm run perf:load`.

## How the quality is kept

Rules that nobody checks fade. These run on every push to `main` and every pull request:

| Promise                       | What checks it                                                                                             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| It works                      | More than 1,100 tests, about half of them against a real PostgreSQL and Redis                              |
| Modules stay separate         | ESLint refuses an import into another module's internals; `check:module-graph` refuses circles             |
| The database matches the code | Tests build it from the real migrations, and stop if they differ from the entities                         |
| The API reference is true     | The committed [OpenAPI document](./docs/api/openapi.json) must match the code                              |
| `create:service` really works | CI creates a project, builds and tests it, signs in to it through Kuybi, and lets services call each other |
| Dependencies are safe to ship | `npm audit` fails on known high-severity problems                                                          |

The reasons behind the larger choices, and what each one costs, are in
[15 decision records](./docs/adr/README.md).

## Find your way in the code

```
src/
├── modules/          features: auth, users, acl, stories, post-types, attachments,
│                     categories, tags, countries, audit, service-accounts, web
├── core/             framework: authorization, cache, events, queues, outbox, logging, …
├── infrastructure/   external services (email)
├── shared/           plain utilities, no framework state
├── database/         tables, migrations, seeds
├── config/           settings and their checks
└── service/          Kuybi Service, the small edition
```

A module's `index.ts` is its front door, and everything else in it is private. Imports go down this
list, never up; to react to something above, listen to an
[event](https://kuybi.dev/docs/concepts/events). To add your own, follow
[Add a feature](https://kuybi.dev/docs/guides/add-a-feature).

| Command                                                   | What it does                                                                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm run test:unit`                                       | Unit tests; they need nothing running                                                                  |
| `npm run test:integration`                                | Integration tests; see [how to run them](./test/README.md). **They erase the database in `.env.test`** |
| `npm run lint:check` and `npm run typecheck`              | The checks CI runs first                                                                               |
| `npm run migration:generate src/database/migrations/AddX` | Writes a migration from the change you made to an entity                                               |

## Run it in production

Every setting is an environment variable, explained in [`.env.example`](./.env.example). Kuybi
will not start in production without a database password and a `JWT_SECRET` of at least 32
characters (`openssl rand -base64 48`).

```bash
docker build -t kuybi .

# before each new version
docker run --env-file .env.production kuybi npm run migration:run:prod
docker run --env-file .env.production kuybi npm run db:seed:acl:prod      # adds new permissions

docker run --env-file .env.production -p 4040:4040 kuybi                  # API
docker run --env-file .env.production kuybi node dist/worker.js           # worker
```

The image runs without root rights and finishes open requests before it stops. Set
`METRICS_TOKEN`, or keep `/metrics` on your internal network: without the setting, anyone who
reaches it can read it.

- **Deploy:** [deployment guide](https://kuybi.dev/docs/operations/deployment) ·
  [PM2](./docs/deployment/PM2_GUIDE.md)
- **Watch:** [observability](https://kuybi.dev/docs/operations/observability) ·
  [alert rules](./docs/observability/alerts) · a local Grafana with
  `docker compose -f docker-compose.observability.yml up -d`; for traces, also set
  `OBSERVABILITY_TRACING_ENABLED=true` in `.env`
- **Upgrade:** read the [changelog](./CHANGELOG.md), then follow the
  [upgrade steps](https://kuybi.dev/docs/operations/upgrading). While the version starts with
  `0.`, a new minor version may need changes on your side

## Security

Passwords are hashed with bcrypt and never loaded by default. Uploads are judged by their content.
Rich text is reduced to safe tags before it is stored; every other text is stored as it was sent, so
escape it where you show it. [What is applied, and what is not](./docs/features/security/VALIDATION.md),
is written down.

**Found a weakness?** Please [report it privately](https://github.com/moayyadfaris/Kuybi/security/advisories/new)
instead of opening a public issue. [SECURITY.md](./SECURITY.md) says what to include.

## Help and contributing

Questions, bugs and ideas are welcome in [GitHub Issues](https://github.com/moayyadfaris/Kuybi/issues).
To change the code, start with [CONTRIBUTING.md](./CONTRIBUTING.md).

Kuybi is made by [Moayyad Faris](https://moayyadfaris.com) and licensed under the
[Apache License 2.0](./LICENSE); see [NOTICE](./NOTICE) for attribution.

<div align="center">
<br>
<sub>Named after the nine-tailed fox. One backend, many tails. 🦊</sub>
</div>
