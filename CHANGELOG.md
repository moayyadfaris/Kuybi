# Changelog

What changed for people who run Kuybi or build on it. Versions are Git tags. While the
version starts with `0.`, a new minor version (`0.2.0`) may need changes on your side; they
are listed under **Before you upgrade**.

## 0.5.0 - 2027-01-02

Rotating the log files no longer loses lines, `/metrics` can ask for a token, and post type fields can hold
tags.

**Before you upgrade**

- There are no migrations.
- A `radio`, `select` or `multiselect` field can no longer be created without `fieldOptions.choices`. If a
  script creates such fields and adds the choices later, send them at once. Fields you already have do not
  change.
- If you already have a `taxonomy` field with `fieldOptions.taxonomy` set to `tags`, it now takes numeric tag
  ids. Until now the option had no effect and the field took only UUIDs, which are refused when an entry
  saves that field again.
- Log archives have a longer name now: `server_<time>_<8 characters>.log`. If you follow a log file with
  `tail -f`, use `tail -F`, because rotation renames the file.
- `LOG_SHIPPER_FLUSH_ON_ROTATE` is gone; a value you still set is ignored. Every archive is sent once.

**Added**

- A `taxonomy` field can hold tags: set `fieldOptions.taxonomy` to `tags` and send their numeric ids. Without
  it the field holds categories, as before. In new or changed options, other values are refused.
- `METRICS_TOKEN`: when it is set, `/metrics` answers `401` unless the request sends it as a bearer token. In
  Prometheus, that is `authorization.credentials`. It is empty by default, so nothing changes for you.
  Projects made with `create:service` get it with `npm run update:service`.

**Fixed**

- A choice field without choices was accepted when `fieldOptions` was left out, and then no value was valid.
- Log rotation lost the lines written while it ran, and with several processes on one folder (PM2) it also
  archived lines twice. Every line is now kept once.
- Log shipping sent only one of two files rotated together, and sent the newest archive again at every check.
  Each archive is now sent once, and again only if sending it failed.

## 0.4.0 - 2027-01-01

Sign-in can wait until a person has confirmed their email. There is also an
[example shop](https://github.com/moayyadfaris/kuybi-example-shop) now: three applications that work
together, with tests that stop and kill parts of it.

**Before you upgrade**

- Nothing to do: there are no migrations, and the new setting is off.

**Added**

- `REQUIRE_VERIFIED_EMAIL=true` refuses sign-in until the person has opened the link in the email. It is
  off by default, so nothing changes for you. The answer is `403` with the code `AUTH_EMAIL_NOT_VERIFIED`,
  and only to someone who knows the password. Before you turn it on, check that emails arrive: people who
  are signed in without a verified email are signed out at their next token refresh, and need a link from
  `POST /api/v1/auth/resend-verification`. An account that an admin marked as verified can always sign in,
  and so can the admin that the seed script made.

**Fixed**

- The welcome email no longer lists things that verifying the email does not unlock.

## 0.3.1 - 2027-01-01

**Fixed**

- `/api/health/ready` and `/api/health/live` no longer count against the rate limit. A proxy that
  checked more often than `THROTTLE_LIMIT` allows got `429`, and could take every instance out. Until you
  update, keep the limit well above the number of checks per minute. Projects made with `create:service`
  get the fix with `npm run update:service`.

## 0.3.0 - 2027-01-01

Services can call each other. Until now, sign-in covered people only, so a scheduled job had no safe way
to call another service.

**Before you upgrade**

- Run the migrations: they add two tables, `service_accounts` and `service_secrets`.
- Run `npm run db:seed:acl` if you want to give the new permission, to manage `ServiceAccount`, to a role.
  Super admins need nothing.
- To use calls between services in a project you already created, run `npm run update:service` for it,
  and add `KUYBI_SERVICE_NAME` and `KUYBI_SERVICE_SECRET` to its settings. To be called, also give
  `servicePermissions` to `ServiceAuthModule.forRoot()` in `src/app.module.ts`. Without these steps the
  project works as before. The update names `idempotency-key.entity.ts` as a possible table change: only
  a comment changed, so it needs no migration.

**Added**

- Accounts for other services, at `/api/v1/service-accounts`. Each has up to two secrets, so that one
  can be replaced without downtime.
- `POST /oauth/token`: a service exchanges its secret for a token that names it and works at one other
  service for 10 minutes. It needs shared sign-in.
- Kuybi Service: `@ServiceRoute()` marks a route for other services, and `servicePermissions` says what
  each of them may do there. All other routes keep refusing services. Set `KUYBI_SERVICE_NAME` to the
  service's name in Kuybi; without it, every call from a service is refused.
- Kuybi Service: `ServiceCalls.fetch()` calls another service. It gets the token from Kuybi, keeps it in
  memory and renews it in time. It needs the new setting `KUYBI_SERVICE_SECRET`.
- The request log names the calling service as `callingService`.

## 0.2.0 - 2027-01-01

From a fresh clone to a running API and worker with three commands: `npm ci`, `npm run setup` and
`npm run dev`.

**Before you upgrade**

- There are no new migrations, and nothing changes in the API.
- If your `.env` still has the example's `SENTRY_RELEASE=kuybi-nest@0.1.0`, remove that line. Otherwise
  Sentry keeps showing that version.

**Added**

- `npm run setup` prepares a clone for development: `.env` with a secret of its own, the containers,
  tables, roles, countries and the first admin. It can run again at any time and keeps your `.env` and
  your data. It refuses a database that is not on your computer.
- `npm run doctor` says what is wrong with a clone and how to fix it: Node.js, packages, settings,
  servers, migrations and ports. It changes nothing.
- `npm run dev` runs the API and the worker in one terminal. Both start again when their code changes,
  and Ctrl+C stops both.
- `npm run db:seed:countries -- --keep` adds missing countries and leaves edited ones alone.

**Fixed**

- With the example mail settings, the API and the worker tried to sign in at Gmail at every start. Mail
  now counts as not set up until `SMTP_HOST` or its login is your own: a warning at startup says so, and
  an email fails with that reason.
- The example settings turned tracing on. Without Jaeger, stopping the worker took 8 seconds. Tracing is
  now off in `.env.example`; your own `.env` keeps its value.
- Sentry reports named version 0.1.0 for every release. The version now comes from
  `package.json`, unless you set `SENTRY_RELEASE`.

## 0.1.1 - 2026-12-31

Fixes for repeated requests, background jobs, the health check and service updates.

**Before you upgrade**

- Run the migrations before you start the new version: `idempotency_keys` gets a column.
- If you use Kuybi with S3 and never set `S3_BUCKET`, set it now. Otherwise `/api/health` no longer
  checks S3.
- In a project made by `create:service`: run `npm run update:service`, then create and run the
  migration it mentions.
- Your own `@Idempotent()` routes keep working as before. To protect them too, save their work through
  `IdempotentWork.once`: https://kuybi.dev/docs/guides/idempotency#use-it-on-your-endpoint

**Fixed**

- **A request repeated with the same `Idempotency-Key` could do its work twice.** This happened when
  the server failed after it had saved the work, for example while loading the new story for the
  answer. The repeat now finds the saved work. A repeated bulk upload stores only the files that are
  missing.
- Background jobs could start late, or delayed ones early, when the clocks of the application server and
  the database differed. The time a job is due now comes from the database clock only.
- `/api/health` answered 503 on a fresh install, because it checked S3 with the example keys. It now
  leaves S3 out until `S3_BUCKET` is set and the example keys are gone; a warning at startup says that
  uploads will fail.
- `npm run update:service` told you only once about a file that both you and Kuybi had changed, or about
  a package to update. It now does so at every update, until you make the change or add
  `--resolved <file or package>`. If you ran an update with an earlier version and are not sure that
  you added everything, compare the files it lists as edited with Kuybi's.

**Added**

- `npm run update:service -- ../orders --preview` shows what an update would do and changes nothing.

## 0.1.0 - 2026-12-30

The first tagged version. Documentation: https://kuybi.dev/docs

### What Kuybi includes

- Accounts, sessions, password reset, and roles with permissions down to single records
- Stories with versions, categories, tags and media, and your own content types
- A public read API, an audit log, email, and background jobs in a separate worker
- Health checks, metrics, traces and error reports
- A Docker image, database migrations and configuration that is checked at startup

### New in the days before this version

If you cloned Kuybi before 30 December 2026, these are new to you.

**Added**

- **Kuybi Service**, a smaller edition for microservices, with its own database.
  `npm run create:service -- orders` writes a separate project, and
  `npm run update:service -- ../orders` brings later fixes into it.
- **One sign-in for all services.** Kuybi can sign access tokens with a private key, and
  services check them with the public one. It is off until you set `JWT_KEYS_FILE` and
  `JWT_ACTIVE_KEY`.
- `npm run perf:load`, a load test in containers.

**Security**

- Scripts and event handlers are removed from story text when it is saved. The public API
  also cleans stories saved earlier.
- The session endpoints no longer return the hash of the refresh token, the device
  fingerprint or the session's metadata.
- Packages with known vulnerabilities are updated.

**Fixed**

- The first edit of a story no longer loses the original text.
- Saving, merging or rolling back a story version answers with the author's name instead of
  "Unknown User".

**Faster**

- Story lists choose a page before they load tags, categories and authors, and the public
  list keeps its total for 30 seconds. With 100,000 stories and one API process, the public
  list went from 94 to 610 requests per second in our load test.

### Before you upgrade

- You need Node.js 24.
- **Databases created before 18 October 2026 cannot be migrated.** That day one new
  migration replaced all earlier ones, and it expects an empty database. Do not run the
  migrations on an older database: create a new one and copy your data into it.
- After the migrations, run `npm run db:seed:acl` (in the image: `npm run db:seed:acl:prod`)
  to add new permissions.
- Clients that read the refresh token hash, fingerprint or metadata from the session
  endpoints no longer get them.
- Upgrade steps: https://kuybi.dev/docs/operations/upgrading
