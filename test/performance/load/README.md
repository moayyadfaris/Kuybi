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

## Results

2026-12-30, commit `add074a` (the public list: `d4fb98d`), Docker on an Apple M4 Max laptop with other programs open;
`--rounds 3 --seconds 10`. No request failed.

| Request                                                 | 1 copy: per second |   p50 |    p95 | 4 copies: per second |   p50 |   p95 |
| ------------------------------------------------------- | -----------------: | ----: | -----: | -------------------: | ----: | ----: |
| Sign in                                                 |                  4 | 7.0 s |  8.6 s |                   17 | 1.9 s | 2.6 s |
| Kuybi: read your own profile                            |                350 | 78 ms | 189 ms |                  806 | 28 ms | 98 ms |
| Kuybi: check a session for a service                    |                682 | 38 ms | 117 ms |                1,481 | 14 ms | 52 ms |
| Kuybi: public list, 20 of 100,000 stories               |                610 | 41 ms | 116 ms |                1,965 | 13 ms | 33 ms |
| Service: read a note                                    |              4,429 |  5 ms |  19 ms |               12,464 |  2 ms |  4 ms |
| Service: the same, asking Kuybi about the session first |                641 | 41 ms | 119 ms |                1,419 | 19 ms | 46 ms |
| Service: create a note, which starts a job              |              1,909 | 13 ms |  34 ms |                3,500 |  6 ms | 23 ms |

What they mean is explained at https://kuybi.dev/docs/operations/performance.
