# A repeated request never does the work twice

- **Status:** Accepted
- **Date:** 2026-12-31
- **Closes:** A14 in the [module audit](../audits/2026-10-21-module-audit.md)
- **Changes:** [ADR 0005](../adr/0005-idempotency-keys.md)

## Summary

A client that sends an `Idempotency-Key` may repeat a request without creating the same thing
twice. Today that promise has a gap: Kuybi saves the work first and notes "this key is done"
afterwards. If something fails between the two, the repeat does the work again.

The proposal: save a short note about the work **in the same transaction as the work**. Either
both are saved or neither is. A repeat finds the note, skips the work and only builds the answer
again.

## The problem, measured

Both cases were run against commit `498601d` with `POST /stories`. Each ended with **two**
stories from one key.

| Case                                                       | First answer | Repeat                                | Stories |
| ---------------------------------------------------------- | ------------ | ------------------------------------- | ------: |
| The story is saved, then loading it for the answer fails   | 500          | 201 at once, a second story           |       2 |
| The process stops before the outcome is stored (simulated) | none         | 409 for a minute, then a second story |       2 |

The first case is the more likely one. It needs no crash, only a short database problem at the
wrong moment, and a client is right to repeat a request after a 500.

A third case follows from the code and was not run. If a request stalls for more than 60 seconds
without its heartbeat, a repeat may take over its key. When the first request wakes up, nothing
stops it from saving its work too.

## Goals

- For every route marked `@Idempotent()`, one key leads to the work being saved at most once,
  whatever fails and whenever.
- The repeat gets a useful answer about the first request's work, not an error.
- The same code works in Kuybi and Kuybi Service.
- Requests without the header behave as today and cost nothing extra.

## Not goals

- **Calls to other systems.** A transaction cannot include S3, a payment provider or another
  service. Such work belongs in an outbox job, or needs that system's own idempotency key.
- **Remembering keys for more than 24 hours.**
- **Cleaning up S3 files without a row.** A crash after an upload can already leave one today.

## Options

| Option                                                | For                                 | Against                                                                                                           |
| ----------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1. One transaction around the whole request           | No change in the services           | Holds a database connection during S3 uploads and image processing; every repository would have to join it        |
| 2. Save the complete answer in the work's transaction | A repeat gets exactly the same text | The answer is built after the commit, with cached reads and links; all of it would have to move into transactions |
| 3. A unique "request id" column in every table        | Simple and very strong              | A column, an index and handling of the conflict for each table; does not fit a bulk upload                        |
| **4. Save a note about the work in its transaction**  | Small, the same for all routes      | A service must use a helper; the answer is built again after a failure                                            |

**Recommended: option 4.** The note is only the id of what was created. The service already knows
how to turn an id into an answer.

## How it works

The key's row gets one new column, `work`: a small JSON object, empty at first.

A service wraps its work in `once` and saves the note with the last write:

```ts
return this.idempotentWork.once<Story, number>(
  'story',
  async save => {
    // checks, tags, categories ...
    const storyId = await this.storyRepository.transaction(async manager => {
      const { id } = await manager.save(story)
      await save(manager, id)
      return id
    })
    return this.findOne(storyId, { bypassCache: true })
  },
  id => this.findOne(id, { bypassCache: true })
)
```

- **First request:** `once` runs the function. `save` writes `{"story": 42}` to the key's row in
  the same transaction.
- **Repeat after a failure:** `once` finds 42 and does not run the function at all, checks
  included. It runs the last argument instead, which loads story 42.
- **No key was sent:** `once` runs the function, and `save` does nothing.

`save` updates the row only while this request still holds the key. If another request has taken
over, it changes no row, throws, and the transaction rolls back. That closes the third case.

### What happens in each situation

| What fails                                | Work saved? | The repeat                                                 |
| ----------------------------------------- | ----------- | ---------------------------------------------------------- |
| Anything before the commit                | No          | Runs normally                                              |
| Building the answer, after the commit     | Yes         | Skips the work and answers 201, at once                    |
| The process stops after the commit        | Yes         | 409 until the lease ends (60 seconds), then skips the work |
| Storing the final outcome                 | Yes         | The same as when the process stops                         |
| The first request wakes up after a repeat | Once        | The first one rolls back and answers 409                   |

After a 5xx the key is deleted today. In future it is deleted only while `work` is empty.
Otherwise it stays, without its lease, so that a repeat can continue at once.

### Finding the key

`save` needs to know the current request's key. The interceptor keeps it in an
`AsyncLocalStorage`, as Kuybi already does for the request's logger, so that no service method
needs an extra parameter. Uploaded files are read before the interceptor runs, so reading them
cannot lose it.

## The routes

| Route                       | What changes                                                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `POST /stories`             | `once` around the checks and the existing transaction                                                       |
| `POST /content/:type`       | The same. The slug check stays inside, so that a repeat does not look for a new slug                        |
| `POST /attachments`         | The row is saved in a transaction with the note. S3 uploads stay outside it                                 |
| `POST /attachments/bulk`    | One note for each file (`file-0`, `file-1`, ...). A repeat uploads only the files that are missing          |
| `POST /attachments/uploads` | The note holds the attachment's id. A repeat after a failure gets a new upload link for the same attachment |
| `POST /notes` (Service)     | `once` around the existing transaction. It is also the example that new services copy                       |

Two repeats that differ slightly from the first answer, both acceptable:

- After a failure the answer shows the thing **as it is now**. If someone edited the story in that
  minute, the repeat shows the edit.
- If the thing was deleted in that minute, the repeat answers 404.

A normal repeat, where the first request finished, still returns the stored answer unchanged.

## Cost

- One extra `UPDATE` in the transaction of a request that sends a key. None without a key.
- One column, `jsonb NOT NULL DEFAULT '{}'`. PostgreSQL adds it without rewriting the table.
- The base has two sets of migrations, so there is one in Kuybi and one in Kuybi Service.
  Existing services get the entity from `update:service`, which tells them to add a migration.

**While updating a running system:** run the migration first, as always. Copies of the old version
ignore the column, so the gap stays open until the last old copy has stopped. Nothing gets worse.

## Tests

1. The two measured cases first, as failing tests, for each of the six routes: exactly one row,
   and the repeat answers with that row's id.
2. A request that lost its key to a repeat saves nothing.
3. A bulk upload that fails after two of three files: the repeat stores only the third.
4. A failure before the commit: the repeat runs and saves once.
5. No header: `once` runs each time, and no row is written to `idempotency_keys`.
6. A list of all routes with `@Idempotent()` is read from the code and compared with the list of
   tested routes. A new route without these tests fails CI.

## Work

| Step                                                       | Result                                                    |
| ---------------------------------------------------------- | --------------------------------------------------------- |
| 1. Column, both migrations, `once` and `save`, the release | Tests of the base pass. No route has changed              |
| 2. Notes, stories, content                                 | The measured cases give one row                           |
| 3. The three upload routes                                 | Also for a bulk upload that failed half-way               |
| 4. The test that finds every route, documents              | ADR 0005, changelog, and the website's "Known limit" text |

Each step is one commit and leaves `main` ready to release.

## Risks

- **A new route forgets `save`.** It then behaves as today, not worse. The test in point 6 finds it.
- **A service does work before `once`.** The checks inside `once` are skipped on a repeat, and code
  outside it runs again. The guide has to say: everything that writes goes inside.
- **The note and the work are in different transactions by mistake.** `save` takes the
  transaction's `manager`, so this needs a deliberate wrong argument. The tests would show it.

## Decision

After a crash, a repeat waits up to 60 seconds, because Kuybi cannot tell a crashed request from a
slow one. A shorter lease means less waiting, but a higher chance that a slow request loses its key
and is rolled back. **Decided on 31 December 2026: keep 60 seconds.** After a 500 there is no wait.
