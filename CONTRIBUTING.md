# Contributing to Kuybi

Thank you for helping. Bug reports, questions, documentation and code are all welcome.

**Found a weakness in security?** Do not open an issue. Report it privately, as
[SECURITY.md](./SECURITY.md) describes.

## Report a bug or suggest something

Open an [issue](https://github.com/moayyadfaris/Kuybi/issues). For a bug, include:

- the version or commit you run, and your Node.js version
- the request you sent, the answer you expected and the answer you got
- the log lines around it, **without** tokens, passwords or personal data

For a new feature or a larger change, open an issue before you write code, so that we can agree on the
direction first. Small fixes can go straight to a pull request.

## Set up

Fork the repository and follow the [quick start](./README.md#quick-start) with your fork. Then prepare
the test database once:

```bash
cp .env.test.example .env.test
docker compose exec postgres psql -U postgres -c 'CREATE DATABASE kuybi_test'
```

If `npm run setup` chose another port for PostgreSQL or Redis, set it in `.env.test` too.

`npm ci` also installs two Git hooks. The first formats the files you commit, the second checks the
commit message.

## Where things are

| Folder                | What belongs there                                        |
| --------------------- | --------------------------------------------------------- |
| `src/core/`           | The base of both editions: sign-in, cache, queues, health |
| `src/shared/`         | Small helpers without knowledge of a feature              |
| `src/infrastructure/` | Email and other outside systems                           |
| `src/modules/`        | Kuybi's features, one folder each                         |
| `src/service/`        | Kuybi Service, the small edition                          |

The base must not import from `src/modules/`: Kuybi Service is built without it. The reasons behind
the larger decisions are in the [decision records](./docs/adr/README.md); read the ones for the area
you change.

## Make the change

- **Keep it to one subject.** A fix and a clean-up are two pull requests.
- **Add a test that fails without your change.** [How to write one](./test/README.md#write-one).
- **Changed an entity?** Create the migration with
  `npm run migration:generate src/database/migrations/<Name>` and read what it wrote.
- **Changed an endpoint?** Run `npm run openapi:export` and commit `docs/api/openapi.json`.
- **New setting?** Add it to `.env.example` with a comment.
- **Someone who runs Kuybi will notice?** Add a line to [CHANGELOG.md](./CHANGELOG.md) under
  "Unreleased".
- **New dependency?** Explain in the pull request why it is needed. Choose a release that is at least
  two weeks old.

## Check it

```bash
npm run lint:check
npm run typecheck
npm run typecheck:fields
npm run check:module-graph
npm run test:unit
npm run build && npm run build:service
npm run test:integration          # deletes everything in the .env.test database
```

CI runs these on every pull request. It also checks coverage, the Docker image, known weaknesses in
dependencies, and that both editions work together.

## Commit and open the pull request

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), at most 100
characters in the first line:

```text
fix(stories): keep the author when an editor saves
```

Allowed types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`,
`revert`.

In the pull request, say what was wrong or missing, what you changed, and how you tested it.

## License

Kuybi uses the [Apache License 2.0](./LICENSE). As section 5 of the license says, what you contribute
is under the same license unless you state otherwise.
