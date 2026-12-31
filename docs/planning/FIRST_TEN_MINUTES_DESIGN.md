# The first ten minutes: setup, doctor and dev

- **Status:** Accepted
- **Date:** 2026-12-31
- **For:** v0.2.0 in the [roadmap](../../TODO.md)

## Summary

Three npm scripts for someone who has just cloned Kuybi:

| Command          | What it does                                                               |
| ---------------- | -------------------------------------------------------------------------- |
| `npm run setup`  | Prepares everything up to a database with an admin. Safe to run again.     |
| `npm run doctor` | Says what is wrong on this computer and how to fix it. Changes nothing.    |
| `npm run dev`    | Runs the API and the worker in one terminal. Both reload when code changes |

The quick start becomes `npm ci`, `npm run setup`, `npm run dev`. Every step can still be done by
hand, and the README keeps showing how.

## What happens today

Measured on `1618865`, on one laptop, with a fresh clone and its own containers.

The seven commands work, and are not slow: containers 6 s, migrations 3 s, three seeds 4 to 5 s
each. Speed is not the problem. These are:

| Situation                                                     | What happens                                                                                                                                                 |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Another server already listens on `127.0.0.1` at Redis's port | Docker starts without an error. `127.0.0.1` reaches the other server and `localhost` reaches the container. With PostgreSQL, you could migrate the wrong one |
| `db:seed:countries` runs again                                | It overwrites countries you edited (from the code)                                                                                                           |
| `db:seed:users` runs again after the admin's email changed    | It creates a second admin with the well-known password (from the code)                                                                                       |
| The worker starts with the example mail settings              | It tries to sign in at Gmail as `your-email@gmail.com`, and logs an error                                                                                    |
| The worker stops while no Jaeger is running                   | It takes 8 s. With tracing off it stops at once. The example settings turn tracing on                                                                        |
| Code of the worker changes                                    | Nothing: `start:worker:dev` does not reload                                                                                                                  |

## Goals

- From a clone to a running API and worker with three commands, and nothing to edit.
- `setup` can be interrupted anywhere and run again. It never overwrites `.env` or data.
- `setup` never touches a database that is not local.
- Every failure names the problem and the next thing to type.

## Not goals

- A published `kuybi` or `create-kuybi-app` package.
- Installing Node.js or Docker, or changing anything outside the clone and its containers.
- Production. Deployments keep using the migration and seed commands for the build.
- Projects made by `create:service`. They need no seeds, so there is less to save. If these
  scripts prove useful, `dev` can follow.

## Options

**A. Node scripts that call today's commands (recommended).** `setup` runs the same npm scripts
that the README lists, after checking whether each is needed. What it does is easy to read and to
repeat by hand. Each seed starts the application anew, so a full run takes about 25 s.

**B. One program inside the application.** It would start the application once and save about 8 s.
But it cannot run before `.env` and the containers exist, so a script around it is needed anyway,
and the seeding order would exist twice.

**C. Everything in Docker Compose, the API included.** One command and no Node.js needed. But
reloading and debugging through a mounted folder is slower on macOS and Windows, and people clone
Kuybi to change it.

## `npm run setup`

It prints one line per step: done, already done, or failed with what to do.

1. **Check** the Node.js version against `.nvmrc`, and that Docker is running.
2. **Create `.env`** from `.env.example` with a random `JWT_SECRET`. An existing `.env` is never
   changed.
3. **Refuse anything that is not local.** It stops unless `NODE_ENV` is `development` or `test` and
   `DB_HOST` and `REDIS_HOST` are this computer. It checks the values the application would use, so
   variables of the shell count too.
4. **Check the ports** of PostgreSQL and Redis, unless this clone's containers already hold them.
   If one is taken and `.env` was created in this run, it writes the next free port there and says
   so. With an existing `.env` it stops and names the variable to change.
5. **Start the containers** with `docker compose up -d --wait`.
6. **Migrate.** This applies only what is pending.
7. **Seed** in this order:
   - Roles and permissions, every time. This adds what is missing and keeps the rest.
   - Countries, with a new option that adds missing ones and leaves existing ones alone.
     `npm run db:seed:countries` itself keeps its behaviour.
   - The admin, only when there are no users at all.
8. **Finish** with the next command, the address of the API, and the admin's email. It shows the
   password only when it is the documented local one, with the warning to change it.

`npm run setup -- --no-docker` skips the ports and the containers, for people who run PostgreSQL and
Redis themselves.

After an interruption, the next run repeats these checks and continues. There is no file that
remembers progress, because it could be wrong.

## `npm run doctor`

Read-only. It runs every check it can, instead of stopping at the first failure, and exits with 1
when something must be fixed. It never prints a secret.

| Check                                                | If not                                               |
| ---------------------------------------------------- | ---------------------------------------------------- |
| Node.js is the version in `.nvmrc`                   | Must fix: `nvm use`                                  |
| Packages are installed and match `package-lock.json` | Must fix: `npm ci`                                   |
| `.env` exists, and the application accepts it        | Must fix: `npm run setup`, or the setting by name    |
| Docker is running                                    | Must fix if the containers are used                  |
| PostgreSQL and Redis answer                          | Must fix: start them, or correct the port            |
| The server that answers is this clone's container    | Warning: names the port that something else is using |
| No migration is pending                              | Must fix: `npm run migration:run`                    |
| Roles and an admin exist                             | Must fix: `npm run setup`                            |
| The API's port is free, or Kuybi is the one using it | Must fix: stop the other program, or `APP_PORT`      |
| S3 is set up                                         | Note: uploads fail until it is                       |
| Mail is set up                                       | Note: no email is sent until it is                   |

To tell whether the right server answers, it compares PostgreSQL's system identifier and Redis's run
id, once through the port and once inside the container.

The first checks use Node.js alone, so they work before `npm ci`.

## `npm run dev`

It starts `nest start --watch` and the worker under Node.js's own `--watch`. Tried on Kuybi's
worker: it stops cleanly and starts again after a file changes. No new package is needed.

- Each line starts with `api` or `worker`, in its own colour.
- Ctrl+C stops both and waits for them. If one ends by itself, the other is stopped too, and the
  command fails.
- `start:dev` and `start:worker:dev` stay as they are.

## Three fixes that belong here

- **Mail:** while the example login is in `.env`, mail counts as not set up, as S3 already does. The
  worker does not contact Gmail, and says at the start that no email will be sent. Emails fail as
  they do now, with a clear reason.
- **Tracing:** off in `.env.example`, with a line on how to turn it on together with Jaeger. This
  changes nothing for an existing `.env`.
- **The version in Sentry reports** is still 0.1.0, in `.env.example` and as the default in the code.
  The default will come from `package.json`, and the example becomes a comment, so that a release
  cannot make it wrong again.

## Tests

- **Unit:** creating `.env` once, choosing a port, refusing remote hosts and `production`, and what
  `doctor` says for each result.
- **On a fresh clone, in CI:** `check:fresh-install` runs the README's steps by hand as today, and in
  a second copy with `setup` and `dev`, up to the first published story and a job done by the worker.
- **The cases named in the roadmap:**
  - a port in use, with a new and with an existing `.env`;
  - `setup` stopped between migrating and seeding, then run again;
  - a second run after a country, a role and the admin's email were changed: all are kept;
  - an edited `.env`: not one byte changes.
- **`doctor`:** right after `setup` it finds nothing to fix. With the database stopped, or a pending
  migration, it names exactly that.

## Order of work

Each step can be merged by itself.

1. The three fixes.
2. `setup`, with the option for countries.
3. `doctor`.
4. `dev`.
5. The README, the check on a fresh clone and the changelog. The website follows with the release.
