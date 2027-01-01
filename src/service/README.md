# Kuybi Service

The small edition: an API and a worker with everything Kuybi's base offers (settings,
database, cache, queues, outbox, idempotency, health, logs, metrics, tracing), no users of
its own, and no Kuybi features. People sign in to Kuybi; the service recognizes them by the
access token. `modules/notes` is an example to copy and then delete.

## Make a project of your own from it

```bash
npm ci
npm run create:service -- orders                                # writes ../orders
npm run create:service -- orders --out ~/work/orders --port 4061
```

The new project has its own packages, tests, Dockerfile, CI workflow and Git history, and
its own README with the next steps. Its name is also the name of its database, cache and
queues, so give every service a different one.

It is a copy, so it does not follow Kuybi by itself. To bring later fixes of the base into
it, commit your work there and run this in an up-to-date Kuybi:

```bash
git pull && npm ci
npm run update:service -- ../orders
```

This replaces base files that you have not edited. It lists the ones you have, together with
changed packages and tables, and leaves those to you. Nothing is committed for you. Add
`--preview` to see the list without changing anything.

A file that both you and Kuybi changed is listed at every update, with the command that shows
Kuybi's changes. Add them by hand, say so, and commit both together:

```bash
npm run update:service -- ../orders --resolved src/core/cache/cache.module.ts
```

The same works with the name of a package, if you want to keep your own version of it.

### If your service is a copy of Kuybi with modules removed

Such a copy cannot be updated with this command. Move one service at a time:

1. Update the Kuybi that holds the users, and turn on
   [shared sign-in](../../docs/adr/0013-shared-sign-in.md). Services that ask it about each
   token keep working.
2. Create a project for the service, and move its modules, tables and permissions into it.
   Rows that pointed to its own `users` table must hold the ids of the users in Kuybi.
3. To keep its database, try this on a copy of it first. The project's first migration
   creates `outbox_messages`, `idempotency_keys` and `notes`: remove the example, and remove
   from the migration what the database already has. Then `npm run migration:generate` shows
   what still differs. Read what it wrote before you run it.
4. Use `@RequireLiveSession()` only on routes that cannot wait for a token to expire, and
   remove `JWT_SECRET` from the service.

## Try it inside this repository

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
| `auth/permissions.ts`  | What Kuybi's roles and other services may do here      |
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

## Calls from other services

A job in another service has no person, so it calls with a token of its own. Three things let
it in:

1. Both services have an account in Kuybi (`/api/v1/service-accounts`, for super-admins). Set
   `KUYBI_SERVICE_NAME` here to this service's name.
2. The route says that it is for services, and what it needs:

   ```ts
   @Post('refunds')
   @ServiceRoute({ action: Action.Create, subject: Subject.Refund })
   create(@CallingService() caller: string, @Body() refund: CreateRefundDto) {}
   ```

3. `servicePermissions` in `auth/permissions.ts` allows it. A service that is not listed may
   do nothing:

   ```ts
   export const servicePermissions: ServicePermissions<Subject> = {
     orders: [{ action: Action.Create, subject: Subject.Refund }]
   }
   ```

Such a route refuses people, and every other route refuses services. Do not put
`JwtAuthGuard` on it too, or nobody gets in. It has no rate limit. `@GetUser()` is empty there;
the request log names the caller as `callingService`. If the call is about a person, send
their id in the body: the called service then trusts the caller for it.

## Calling other services

Create a secret for this service in Kuybi, and set `KUYBI_SERVICE_NAME` and
`KUYBI_SERVICE_SECRET`. Add `ServiceCallsModule` to the `imports` of the feature's module (the jobs
module, if a job makes the call). Then use `ServiceCalls` like the normal `fetch`, with the other
service's name in Kuybi first:

```ts
constructor(private readonly services: ServiceCalls) {}

const response = await this.services.fetch('billing', `${billingUrl}/api/v1/refunds`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Idempotency-Key': refundId },
  body: JSON.stringify(refund)
})
if (!response.ok) throw new Error(`Billing answered ${response.status}`)
```

It gets a token from Kuybi that works only at that service, for 10 minutes
([ADR 0015](../../docs/adr/0015-service-sign-in.md)). The token is kept in memory and
renewed in time. If Kuybi is down, calls go on for at least 4 minutes, and then fail with 503. A job
that throws runs up to 3 times within seconds; set its `attempts` and `backoff` to outlast longer
outages. An `Idempotency-Key` makes that safe, if the called route has
`@Idempotent()`.

A call waits 10 seconds for an answer, unless you pass a `signal`. It never follows a redirect.
Outside development it needs `https`, or `KUYBI_ALLOW_HTTP=true` on a private network.

## Rules

Code here imports only `@core`, `@shared` and `@infrastructure`, and nothing outside this
folder imports it. ESLint checks both, and `npm run build:service` compiles the service
without the rest of Kuybi. The reasons are in
[ADR 0014](../../docs/adr/0014-two-editions.md).
