# create:service and update:service Implementation Plan

**Goal:** one command writes a separate project for a new service; another brings later
fixes of the base into it.

**Spec:** [TWO_EDITIONS_DESIGN.md](TWO_EDITIONS_DESIGN.md), phase 3

## Decisions made while planning

- The generator copies files that Kuybi itself runs: `src/service`, `test/service` and the
  repository's own configuration. Only the README and the CI workflow are templates.
- The example's tests use a stand-in for Kuybi, so a generated project tests itself without
  Kuybi. They replace `two-editions.integration.spec.ts`; `check:editions` covers the real
  pair.
- `package-lock.json` keeps the versions that Kuybi is tested with.
- `--out` defaults to a folder next to Kuybi, and `--port` sets the port.
- A base file edited in the service is reported once for each change in Kuybi, with the
  command that shows the change. It is never overwritten.
- `update:service` refuses to go back to an older Kuybi, unless given `--force`.

## Review focus

- A name that is unsafe as a database name, package name or Redis prefix: refused.
- A folder that holds anything: refused, and nothing in it is changed.
- A base file that the service deleted, or added itself: never overwritten silently.
- A file whose only difference is its line endings: not an edit.
- A path in `kuybi.json` that points outside the base: refused.

## Tasks

1. [x] The example's tests run without Kuybi
2. [x] `create:service`
3. [x] `update:service`
4. [x] CI creates, installs, checks and tests a project; documentation
