# Kuybi Service

An API and a worker built on [Kuybi](https://github.com/moayyadfaris/Kuybi). People sign in
to Kuybi, and this service recognizes them by their access token. It has no users or
passwords of its own.

## Start

You need Node.js 24, Docker, and a running Kuybi with
[shared sign-in](https://github.com/moayyadfaris/Kuybi/blob/main/docs/adr/0013-shared-sign-in.md)
turned on.

```bash
npm ci
cp .env.example .env         # then set KUYBI_URL
docker compose up -d         # PostgreSQL and Redis
npm run migration:run
npm run start:dev            # API on port 4060, documentation at /api/docs
npm run start:worker:dev     # worker, in a second terminal
```

If Kuybi's containers run on the same computer, their ports are taken. Set `DB_PORT` and
`REDIS_PORT` in `.env` to free ones, for example 5433 and 6380.

Sign in to Kuybi and send the same token here:

```bash
curl localhost:4060/api/v1/notes -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"title":"Hello","body":"From a service"}'
```

Until the service has fetched Kuybi's public keys once, it answers 503 and
`/api/health/ready` says "not ready".

## Add your feature

`src/modules/notes` is an example. Copy it, then delete it.

| Path                       | What to do there                                   |
| -------------------------- | -------------------------------------------------- |
| `src/modules/<feature>/`   | The feature: controller, service, repository, jobs |
| `src/app.module.ts`        | Add the feature's module                           |
| `src/worker.module.ts`     | Add its jobs module, if it has one                 |
| `src/auth/permissions.ts`  | Say what each of Kuybi's roles may do              |
| `src/database/entities.ts` | Add its tables, then generate a migration          |
| `src/config/`              | Add its settings and their checks                  |

```bash
npm run migration:generate src/database/migrations/AddOrders
npm run migration:run
```

**Do not edit `src/core`, `src/shared` or `src/infrastructure`.** They are Kuybi's base, and
an update replaces them. Put your code outside them.

## Who may do what

| On a route              | Checks                                  | Asks Kuybi |
| ----------------------- | --------------------------------------- | ---------- |
| `JwtAuthGuard`          | Who is asking                           | no         |
| `AbilityGuard`          | What their roles may do here            | no         |
| `@RequireLiveSession()` | That they have not signed out meanwhile | every time |

After a sign-out or a role change in Kuybi, a token keeps working here until it expires, 10
minutes by default. Put `@RequireLiveSession()` on what cannot wait, such as a payment.

## Test

The tests create and drop their own database and need no Kuybi:

```bash
cp .env.test.example .env.test
npm test
```

## Take fixes from Kuybi

With this project committed, in a clone of Kuybi:

```bash
git pull && npm ci
npm run update:service -- ../kuybi-service
```

It updates the base files you have not edited, and lists the files, packages and migrations
that need you. Add `--preview` to change nothing yet. A file that both you and Kuybi changed is
listed until you add `--resolved <file>`. `kuybi.json` records which version you have.

## License

The base is Kuybi's, under the Apache License 2.0 (`licenses/kuybi`). Your own code is yours:
set `license` in `package.json` as you wish.
