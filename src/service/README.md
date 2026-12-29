# Kuybi Service

The small edition: an API and a worker with everything Kuybi's base offers (settings,
database, cache, queues, outbox, idempotency, health, logs, metrics, tracing), no users of
its own, and no Kuybi features. People sign in to Kuybi; the service recognizes them by the
access token. `modules/notes` is an example to copy and then delete.

## Run it next to Kuybi

1. Turn on [shared sign-in](../../docs/adr/0013-shared-sign-in.md) in Kuybi:
   `npm run keys:generate`, then set `JWT_KEYS_FILE` and `JWT_ACTIVE_KEY` in `.env` to what
   it prints, and start Kuybi.
2. Create the database `kuybi_service` and copy `.env.service.example` to `.env.service`.
3. Start the service:

```bash
npm run service:migration:run
npm run start:service:dev          # API on port 4060
npm run start:service:worker:dev   # worker
```

Sign in to Kuybi and send the same token to the service:

```bash
curl localhost:4060/api/v1/notes -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"title":"Hello","body":"From a service"}'
```

## Where things are

| Path                   | What                                                   |
| ---------------------- | ------------------------------------------------------ |
| `auth/permissions.ts`  | What each of Kuybi's roles may do here                 |
| `modules/`             | Your features                                          |
| `app.module.ts`        | The API: add a feature's module to its list            |
| `worker.module.ts`     | The worker: add a feature's jobs module to its list    |
| `database/entities.ts` | Every table; then `npm run service:migration:generate` |
| `config/`              | Settings and their checks                              |

## Recognizing people

| On a route              | Checks                                  | Asks Kuybi |
| ----------------------- | --------------------------------------- | ---------- |
| `JwtAuthGuard`          | Who is asking                           | no         |
| `AbilityGuard`          | What their roles may do here            | no         |
| `@RequireLiveSession()` | That they have not signed out meanwhile | every time |

A sign-out, a deactivated account or a changed role is noticed only when the token expires,
after 10 minutes by default. Put `@RequireLiveSession()` on what cannot wait, such as a
payment. Those routes answer 503 while Kuybi is down; the others keep working.

Until the service has fetched Kuybi's keys once, it reports "not ready" and answers 503.

## Rules

Code here imports only `@core`, `@shared` and `@infrastructure`, and nothing outside this
folder imports it. ESLint checks both, and `npm run build:service` compiles the service
without the rest of Kuybi. The reasons are in
[ADR 0014](../../docs/adr/0014-two-editions.md).
