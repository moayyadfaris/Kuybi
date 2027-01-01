# Kuybi backend roadmap

31 December 2026 · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · Website backlog: `../kuybi.dev/TODO.md`

**Direction.** Start with one modular application. When a feature needs its own data, release cycle or owner, move it into a service. A single application must stay easy to run.

**How to use this file.** Milestones are in working order; finish one before starting the next. Version names are proposals. Check an item off with its test, commit or release. Before adding something, look for it in the code and the [decision records](docs/adr/README.md).

## v0.1.1 · Nothing gets lost

Fixes only. Someone on v0.1.0 should be able to upgrade without reading more than the changelog.

- [x] **Service updates keep reporting open work.** A file changed on both sides, or a package to update, is listed until it is done or marked with `--resolved`. `--preview` changes nothing. (`c08e276`)
- [x] **A repeated request never does the work twice (A14).** See [ADR 0005](docs/adr/0005-idempotency-keys.md) and the test of all idempotent routes.
- [x] **Automatic fresh-install test in CI.** `npm run check:fresh-install` runs the README's quick start on a fresh clone, up to the first published story. `/api/health` answers 200 without S3, and 503 with S3 set up but failing.
- [x] **Jobs start on time when clocks differ.** The time a job is due comes from the database clock, not the server's.
- [x] **Release.** [Version 0.1.1](https://github.com/moayyadfaris/Kuybi/releases/tag/v0.1.1), 31 December 2026. The website describes it.

## v0.2.0 · The first ten minutes

- [x] **One setup command.** `npm run setup` creates `.env` without overwriting an existing one, starts the containers, waits for them, then migrates and seeds in order. Safe to run twice; `npm run check:setup` tests it in CI.
- [x] **`doctor`.** `npm run doctor` checks the Node.js version, Docker, ports, database, Redis, pending migrations, and whether S3 and SMTP are set up. Every failure says what to do.
- [x] **One command for the API and the worker** in development, with readable logs for each: `npm run dev`.
- [x] Test both commands with a port in use, an interrupted run, existing data and an edited `.env`.
- [x] **Release.** [Version 0.2.0](https://github.com/moayyadfaris/Kuybi/releases/tag/v0.2.0), 1 January 2027. The website describes it.

Plain npm scripts, next to `create:service` and `update:service`. A published `kuybi` or `create-kuybi-app` package is another thing to release and support: decide after people have used these.

## v0.3.0 · Services that call each other

- [x] **Service-to-service sign-in.** A job in one service can call another with a token of its own, limited to that service and to the permissions it gets there. CI checks it with separate processes. See [decision record 0015](docs/adr/0015-service-sign-in.md).
- [x] An older service can be updated. A project made with 0.2.0 was updated, built and checked with the others.
- [x] **Release.** [Version 0.3.0](https://github.com/moayyadfaris/Kuybi/releases/tag/v0.3.0), 1 January 2027. The website describes it.
- [x] **Fix.** [Version 0.3.1](https://github.com/moayyadfaris/Kuybi/releases/tag/v0.3.1), 1 January 2027: a proxy's health checks no longer use up the rate limit. The example found it.

## v0.4.0 · Services that work together

The [design](docs/planning/EXAMPLE_SHOP_DESIGN.md) is built: the [example shop](https://github.com/moayyadfaris/kuybi-example-shop) 1.0.0 is public, with a [walkthrough](https://kuybi.dev/docs/guides/example-shop).

- [x] **A small example, in its own repository.** Kuybi, Products and Orders, each with its own database. Show one sign-in, permissions per service, a call from one service to another, and a trace across all of them. Explain when a module would have been enough.
- [x] Test the example: repeated requests, one service down, one service replaced alone. One order stays one order.
- [x] Give the website a tested walkthrough, linked to a fixed version of the example.
- [x] **Release.** [Version 0.4.0](https://github.com/moayyadfaris/Kuybi/releases/tag/v0.4.0), 1 January 2027. It also adds `REQUIRE_VERIFIED_EMAIL`, off by default. The website describes it.

Payments and Notifications follow only if this example leaves something important unexplained.

## Decisions for the owner

Small once decided. Background and recommendations are in [next steps](docs/planning/NEXT_STEPS.md), written on 22 October 2026: check that each still applies first.

- [ ] `/metrics` needs no password. Require a token, or keep relying on the proxy?
- [ ] The public API's rate limit counts a server-rendered website as one visitor. Let that server through with a secret header?
- [ ] Animated GIFs keep only their first frame. Keep the animation, or document it?
- [ ] Log rotation runs in every process. Rotate in one, or leave it to the platform?

## Small fixes, any time

- [ ] `taxonomy` fields cannot hold tags.
- [ ] A choice field can be created without choices.
- [ ] `docs/queues/INDEX.md` links to a file that moved to `src/core/queues`.
- [ ] Answer GitHub issues 1 and 3.

## Performance, when there is a question to answer

The results are in the [performance guide](https://kuybi.dev/docs/operations/performance) and are not repeated here. They come from one laptop.

- [ ] How many workers does a given write rate need? In the test with four copies, one worker needed 28 more seconds to catch up.
- [ ] Does memory stay flat over many hours?
- [ ] What happens, and for how long, when Redis or PostgreSQL disappears under load? Are any jobs done twice?
- [ ] Repeat the full test on a server, on a tagged version.

## Later, when a real user asks

Each of these is large, or has to be supported for years. Write down who needs it and why before designing.

- **Multi-tenancy.** Touches every query, cache, job, file and audit record.
- **Typed SDK**, generated from OpenAPI.
- **Outgoing webhooks**, with signatures, retries and a delivery history.
- **Events between services.** Today they stay inside one application. Needs a broker, versioned messages and protection against duplicates.
- **A module generator.**
- **Feature flags, an admin interface, plugins.**

## v1.0.0 · When it is ready

- [ ] A written promise about what may change in the API, in created services and between versions.
- [ ] Upgrade, backup, restore and rollback rehearsed for both editions.
- [ ] At least one project not run by the author uses it in production.
- [ ] Limits measured on servers and published.

Kubernetes stays optional, and running one application stays documented.

## Done

- [x] v0.1.0, 30 December 2026: two editions, shared sign-in, `create:service`, `update:service`, load tests. See the [changelog](CHANGELOG.md).
- [x] CI creates a service outside the repository, builds and tests it, and checks one sign-in across both editions.
- [x] After v0.1.0: healthy fresh install without S3 (`ed4fb6a`), contributing guide (`c69cca6`), private security reports (`a004b03`).
