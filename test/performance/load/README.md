# Load test

Runs Kuybi and Kuybi Service in containers with production settings and measures them with
one and with four copies of each API. It needs Docker, and publishes no ports.

```bash
npm run perf:load                                      # a first impression
npm run perf:load -- --rounds 3 --seconds 10 --out results.json
```

- **System:** each API copy and each worker gets one CPU, PostgreSQL four, Redis one
  (`compose.yml`).
- **Data:** 10,000 people, 100,000 stories and 100,000 notes (`seed.sql`, `seed-service.sql`).
- **Load:** 32 connections, each waiting for its answer before the next request, spread over
  all copies. The connections use different client addresses, so rate limits stay on.
- **Result:** the median round, with every round's rate next to it. "CPUs" shows what was
  full, which is what limits the rate.

`note-read-after-asking` compares two designs: a service that checks tokens itself, and one
that asks Kuybi about every request. The loader makes the call to Kuybi, so a real service
would do slightly worse.

The numbers depend on the machine. Compare them only with numbers from the same machine, and
close other programs first: the test refuses to start on a busy one.
