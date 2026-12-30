# Access control

Who may do what in Kuybi: roles hold permissions, and a permission is a [CASL](https://casl.js.org)
rule. This page is for people working on the code. To manage roles through the API, read
[Users and roles](https://kuybi.dev/docs/guides/users-and-roles).

## The model

```mermaid
flowchart LR
  user[User] -- one --> primary[Primary role]
  user -- any number,<br/>each may expire --> extra[Extra roles]
  primary --> permissions
  extra --> permissions[Permissions<br/>action + subject + condition]
  permissions --> ability[Ability<br/>what this user may do]
```

| Term           | Meaning                                                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Action**     | `create`, `read`, `update`, `delete`, `publish`… The full list is in [`action.ts`](../../../src/core/authorization/action.ts) |
| **Subject**    | `Story`, `User`, `Content`… The full list is in [`subjects.enum.ts`](../../../src/modules/acl/types/subjects.enum.ts)         |
| **Condition**  | Which records the rule covers, for example `{ "userId": "${userId}" }`: your own                                              |
| **`inverted`** | The rule forbids instead of allows                                                                                            |

A role counts only while it is **live**: active, not deleted, and, for an extra role, assigned
actively and not expired. Every check goes through
[`liveRoles`](../../../src/modules/acl/entities/live-roles.ts), so an expired role grants nothing and
needs no cleanup.

## Default roles

`npm run db:seed:acl` creates them. It is safe to run again, and an upgrade needs it to add new
permissions.

| Role          | Priority | May do                                                                                                                         |
| ------------- | -------: | ------------------------------------------------------------------------------------------------------------------------------ |
| `super-admin` |      100 | Everything, without looking at permissions                                                                                     |
| `admin`       |       90 | Everything on users, content, files, sessions, countries and settings. Nothing on roles and permissions                        |
| `moderator`   |       70 | Read users. Change, publish and delete any story or content entry; change and delete any file                                  |
| `user`        |       50 | Create stories and files, and change or delete their own. Read published stories, public files, categories, tags and countries |
| `guest`       |       10 | Read published stories, public files, categories, tags and countries                                                           |

New accounts get `user`. The exact list is in
[`acl.seeder.ts`](../../../src/modules/acl/seeders/acl.seeder.ts). Some administration routes, such as
editing roles, permissions and other people's accounts, ask for `super-admin` itself
(`SuperAdminGuard`), so a permission alone does not open them.

**Priority** decides who may hand out roles: you can assign or remove only roles ranked below your own
highest one, only for people ranked below you, and never `super-admin` unless you are one.

## Protect a route

```ts
import { AbilityGuard, Action, CheckAbility, Subject } from '@modules/acl'
import { JwtAuthGuard } from '@core/auth'

@Controller('v1/stories')
@UseGuards(JwtAuthGuard, AbilityGuard)
export class StoriesController {
  @Patch(':id')
  @CheckAbility({ action: Action.Update, subject: Subject.Story })
  update(/* … */) {}
}
```

- With several rules in one `@CheckAbility`, **any one** of them is enough.
- A route behind `AbilityGuard` **without** `@CheckAbility` is refused. A forgotten decorator closes a
  route instead of opening it.
- What the guard refuses is recorded in the [audit log](../audit/README.md).

## Check the record too

The guard answers "may this user update _some_ story?". Whether they may update _this_ one is for
the service:

```ts
const ability = this.abilityFactory.createForUser(user)

if (!ability.can(Action.Update, asSubject(Subject.Story, story))) {
  throw new ForbiddenException()
}
```

> [!IMPORTANT]
> Always wrap the record in `asSubject`. A record from the cache is a plain object; CASL does not
> recognize its type and refuses every rule that has a condition.

For lists, `recordScope` turns the same rules into a database filter, so a list never shows what a
single read would refuse. [`StoryAccessPolicy`](../../../src/modules/stories/services/story-access.policy.ts)
is a complete example. It also answers 404, not 403, for a story the user may not read, because 403
would confirm that it exists.

## Endpoints

All of these need `super-admin`.

| Method and path                                       | What                                     |
| ----------------------------------------------------- | ---------------------------------------- |
| `GET` `POST` `/api/v1/roles`                          | List or create roles                     |
| `GET /api/v1/roles/active`                            | List active roles                        |
| `GET` `PUT` `DELETE` `/api/v1/roles/:id`              | Read, change or delete a role            |
| `GET` `POST` `DELETE` `/api/v1/roles/:id/permissions` | Read, add or remove a role's permissions |
| `GET` `POST` `/api/v1/permissions`                    | List (`?action=`, `?subject=`) or create |
| `GET` `PUT` `DELETE` `/api/v1/permissions/:id`        | Read, change or delete a permission      |

Roles are given to people under `/api/v1/users/:userId/roles`, which needs `assign` on `Role` and
follows the priority rule above.

A system role (the five above) cannot be deleted, renamed or left without permissions.

## Limits

- **No permissions per field.** The API refuses them. One already in the database grants nothing,
  and one that forbids forbids the whole record.
- `${userId}` is replaced only when it is the **whole value** of a **top-level** condition.
- Lists understand only conditions of the form `column: value`. A more complex rule gives no
  access in lists, although it works for single records.

## When access is refused and should not be

1. Is the role active, and is the assignment active and not expired?
2. After an upgrade, did `npm run db:seed:acl` run?
3. Does the condition match the record, for example its `userId`?
4. Does the code wrap the record in `asSubject`?
5. Does the route ask for `super-admin` itself?

Roles and permissions are cached for up to 15 minutes. Changes through the API clear the cache;
changes made directly in the database do not.

## Tests

```bash
npm run test:unit -- acl
npm run test:integration -- acl
npm run test:integration -- authorization-audit
```
