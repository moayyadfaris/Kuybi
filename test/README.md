# Tests

| Kind            | Where                                                    | Needs                | Command                    |
| --------------- | -------------------------------------------------------- | -------------------- | -------------------------- |
| **Unit**        | [`unit/`](./unit)                                        | Nothing              | `npm run test:unit`        |
| **Integration** | [`integration/`](./integration), [`service/`](./service) | PostgreSQL and Redis | `npm run test:integration` |
| **Load**        | [`performance/load/`](./performance/load/README.md)      | Docker               | `npm run perf:load`        |

Most of Kuybi's behaviour is tested over HTTP, with the real database, the real permissions and the
same request pipeline as in production. Use a unit test for logic that needs none of those.

## Run the integration tests

> [!CAUTION]
> They **delete everything** in the database named in `.env.test` and clear Redis keys. Never point
> them at data you want to keep.

Once:

```bash
cp .env.test.example .env.test                                          # the defaults fit the next lines
docker compose up -d
docker compose exec postgres psql -U postgres -c 'CREATE DATABASE kuybi_test'
```

Then:

```bash
npm run test:integration                                 # all of them
npm run test:integration -- story-ownership              # files whose path contains this
npm run test:integration -- acl -t 'disabled'            # and tests whose name contains this
npm run test:integration:watch
```

Every run deletes the schema and builds it again from the migrations, then stops if the result
differs from the entities. So a forgotten migration fails here and not in production.

One database serves one run at a time: a second run stops at once and says so. To run two, give one
its own database, with `TEST_DB_NAME=other_db npm run test:integration`.

## Write one

`createHttpTestApp` starts the application with the modules you name, and `signUp` gives you a person
with a role, already signed in:

```ts
import { Story, StoryStatus } from '@modules/stories/entities/story.entity'
import { StoriesModule } from '@modules/stories/stories.module'

import { StoryFactory } from '../../factories/story.factory'
import { Actor, createHttpTestApp, HttpTestApp } from '../../helpers/http-test-app'

describe('Drafts', () => {
  let test: HttpTestApp
  let author: Actor
  let reader: Actor

  beforeAll(async () => {
    test = await createHttpTestApp([StoriesModule], {
      resetTables: ['stories', 'sessions', 'user_roles', 'users']
    })
    author = await test.signUp('author@example.com', 'user')
    reader = await test.signUp('reader@example.com', 'user')
  })

  afterAll(() => test.close())

  it('are hidden from other people', async () => {
    const draft = await test.dataSource.getRepository(Story).save(
      StoryFactory.create({
        userId: author.user.id,
        createdBy: author.user.id,
        status: StoryStatus.DRAFT
      }) as Story
    )

    await test.http().get(`/api/v1/stories/${draft.id}`).set(author.auth).expect(200)
    await test.http().get(`/api/v1/stories/${draft.id}`).set(reader.auth).expect(404)
  })
})
```

Save it as `integration/<area>/<name>.integration.spec.ts`; the ending is how the runner finds it.

- **Test as an ordinary person.** `super-admin` skips the permission rules, so a test that signs in as
  one proves nothing about them.
- **Test the refusal too**, not only the success.
- **Answers are wrapped:** what a route returns is in `response.body.data`.
- **Do not rely on your own `.env`.** CI has only the variables in `.env.test.example`.

| Helper                                                               | For                                                     |
| -------------------------------------------------------------------- | ------------------------------------------------------- |
| [`http-test-app.ts`](./helpers/http-test-app.ts)                     | The application over HTTP, with people and roles        |
| [`reset-database.ts`](./helpers/reset-database.ts)                   | Empty tables; says who is blocking instead of hanging   |
| [`role-seeder.ts`](./helpers/role-seeder.ts)                         | Roles, with or without the production permissions       |
| [`in-memory-cache.service.ts`](./helpers/in-memory-cache.service.ts) | A cache that returns plain objects, as Redis does       |
| [`test-redis.ts`](./helpers/test-redis.ts)                           | A real Redis, for tests of the cache, queues and limits |
| [`fake-storage.ts`](./helpers/fake-storage.ts)                       | File storage without S3                                 |
| [`factories/`](./factories)                                          | People and stories with sensible values                 |

## Coverage

```bash
npm run test:unit:cov
npm run test:integration:cov
npm run coverage:check        # both together, against the floor
```

The floor is in [`check-coverage.js`](../scripts/check-coverage.js). Raise it when coverage grows;
never lower it to make a change pass.

## When something goes wrong

| What you see                           | What to do                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| `database "kuybi_test" does not exist` | Create it, as shown above                                                             |
| Another run is using the database      | Wait for it, or give this run its own `TEST_DB_NAME`                                  |
| Migrations and entities disagree       | `npm run migration:generate src/database/migrations/<Name>`, and read what it wrote   |
| `TRUNCATE blocked`                     | The message lists the open transactions: an earlier test did not wait for its request |
| Passes for you and fails in CI         | It probably reads a value from your `.env`                                            |
