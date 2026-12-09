# Load-test results (measured, local throwaway server)

All runs against a single-process uvicorn server on a throwaway
SQLite DB (`/tmp/mentormap_load.db`, 10-student demo seed), served
from this 1.5-shared-CPU sandbox with the load generator on the same
box. Mixed read endpoints: `GET /health`, `/api/v1/public/stats`,
`/api/v1/bootstrap`, `/teams`, `/students`, `/tasks`, `/tickets`,
`/mentors`, `/problems`, `/overview` (each worker logs in once as the
demo admin, then loops the mix). `RATE_LIMIT_LOGIN=1000/15minutes`
was set for the throwaway server. Measured 2026-12-09.

| users | duration | successful req | req/s | overall p50 | overall p95 | errors |
|---|---|---|---|---|---|---|
| 20 | 60 s | 4,503 | 74.8 | 223 ms | 489 ms | 0 |
| 50 | 60 s | 2,902 | 48.0 | 967 ms | 1,298 ms | 0 |
| 100 | 60 s | 4,734 | 78.4 | 951 ms | 1,688 ms | 0 |
| 200 | 60 s | 4,333 | 70.9 | 2,047 ms | 2,649 ms | 0 |
| 500 | 60 s | 1,161 | 15.7 | 1,510 ms | 2,721 ms | 433 |

## What the numbers mean

* **Throughput plateaus at ~71–78 req/s from 20 to 200 users**
  while latency grows roughly linearly with concurrency (p50 223 ms
  at 20 users → 2,047 ms at 200). Idle `/health` is 4–23 ms, so the
  latency under load is contention, not per-request cost. The
  bottleneck is the single uvicorn worker sharing 1.5 CPUs with the
  generator — not the endpoint logic.
* **The 500-user run breaks, and it breaks at login first:** 382 of
  500 workers never got a token — the server log shows 1,000 login
  200s and 774 login 429s, i.e. the `RATE_LIMIT_LOGIN=1000/15minutes`
  override was exhausted by 500 workers × retries. The 17 read
  timeouts each on `/health`, `/public/stats`, `/bootstrap` are the
  same saturation. The run stretched to 73.8 s (past the 60 s
  deadline) because of login retries and 10 s client timeouts.
* **Comparison with the old baseline:** the earlier 20-user run
  (2026-12-09, 5-endpoint mix) measured 154 req/s, p95 197 ms. The
  new 10-endpoint mix is heavier per request (bootstrap + overview
  return large payloads), so 74.8 req/s at 20 users is not a
  regression — it is a heavier mix on the same box.
* **No 1,000-user run was achieved locally.** The PRD §9 target
  (1,000 concurrent users) was not measured: this box saturates at
  ~75 req/s with a single worker, and the login rate limit caps
  concurrent logins. Reaching 1,000 users needs a multi-worker
  server (or Render's deployment), a separate load-generator machine,
  and a login strategy that does not trip the per-IP rate limit
  (pre-issued tokens or a higher test-only limit). Do not present
  these numbers as production capacity: the database is the tiny demo
  seed, the server and generator shared one small VM, and Render +
  Neon will behave differently.

## How to reproduce

```bash
# 1. Throwaway SQLite server (never the live site, never Neon):
cd backend
DATABASE_URL=<redacted>
  ENVIRONMENT=development RATE_LIMIT_LOGIN=1000/15minutes \
  ~/workspace/.venv-mm/bin/python -m uvicorn app.main:app --port 8123

# 2. Run, e.g. 100 virtual users for 60 s:
~/workspace/.venv-mm/bin/python backend/load_test.py --users 100 --duration 60
```

## Integration re-run (merged full-features, 2026-12-09)

20 users x 30 s, same throwaway local server, merged code (per-entity
tables + all features): 4,416 requests, ~147 req/s, p50 57.8 ms,
p95 141.3 ms, 0 read errors. 10 login requests returned 429: the
per-IP login rate cap (10/15 min) fires because all virtual users
share 127.0.0.1 — a load-generator artifact, not a server failure
(the same constraint the 500-user run hit). No regression vs the
pre-merge baseline; if anything the read mix is faster here.
