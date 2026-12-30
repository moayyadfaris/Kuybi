# Story categories

A story can be in many categories, and a category can hold many stories. For the wider picture, read
[Stories](https://kuybi.dev/docs/guides/stories).

## Endpoints

Every route needs a signed-in user. Visitors read categories through the
[public API](https://kuybi.dev/docs/guides/public-api).

| Method and path                         | What                                             | Needs               | Answer               |
| --------------------------------------- | ------------------------------------------------ | ------------------- | -------------------- |
| `POST /api/v1/stories`                  | Create a story, with `categoryIds` if you like   | `create` on `Story` | 201, the story       |
| `PATCH /api/v1/stories/:id`             | A `categoryIds` list **replaces** the categories | `update` this story | 200, the story       |
| `POST /api/v1/stories/:id/categories`   | Add categories and keep the others               | `update` this story | 201, the whole story |
| `DELETE /api/v1/stories/:id/categories` | Remove the categories you name                   | `update` this story | 200, the whole story |
| `GET /api/v1/stories/:id/categories`    | List them                                        | `read` this story   | 200, the categories  |

```bash
curl -X POST localhost:4040/api/v1/stories/1/categories \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"categoryIds":["550e8400-e29b-41d4-a716-446655440000"]}'
```

`GET /api/v1/stories` also accepts `categoryIds`, and returns stories that are in any of them.

## Rules

- Adding and removing take 1 to 20 ids (UUID v4) at a time.
- To remove the last category, use `DELETE`. An empty `categoryIds` in `PATCH` changes nothing.
- Adding a category that the story already has does nothing.
- Two requests at the same moment both count: each one adds or removes only its own rows.

| Answer | When                                                                                   |
| ------ | -------------------------------------------------------------------------------------- |
| 400    | A category does not exist or is deleted, or the list is invalid                        |
| 401    | Nobody is signed in                                                                    |
| 403    | You may read the story but not change it                                               |
| 404    | The story does not exist, **or you may not read it**: 403 would confirm that it exists |

## In the code

| What                | Where                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Adding and removing | [`story-relationship.service.ts`](../../../src/modules/stories/services/story-relationship.service.ts), shared with tags and attachments |
| Who may do it       | [`story-access.policy.ts`](../../../src/modules/stories/services/story-access.policy.ts)                                                 |
| Table               | `story_categories`: `storyId` and `categoryId`, together the primary key                                                                 |
| Tests               | [`story-relationships.integration.spec.ts`](../../../test/integration/stories/story-relationships.integration.spec.ts)                   |

Deleting a category for good, or a story, also deletes its rows here. Categories are part of a
story's [version history](https://kuybi.dev/docs/guides/stories).

**Related:** [story relationships](../stories/story-relationships.md) ·
[access control](../acl/README.md)
