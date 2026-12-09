"""Lightweight load test for the common read APIs (PRD §9).

Pure-stdlib + httpx (no locust dependency): N virtual users loop over
the hot read paths for a fixed duration and report per-endpoint
request counts, error counts, and p50/p95 latencies.

Usage (against a THROWAWAY local server only — never the live site,
never Neon):

    # 1. Start the app on a throwaway SQLite DB:
    cd backend
    DATABASE_URL=sqlite:////tmp/loadtest.db SECRET_KEY=test-secret-at-least-32-chars-long \\
      ENVIRONMENT=development \\
      ~/workspace/.venv-mm/bin/python -m uvicorn app.main:app --port 8123

    # 2. Run 20 virtual users for 60 s (the defaults):
    ~/workspace/.venv-mm/bin/python backend/load_test.py
    # or: --users 50 --duration 120 --base-url http://127.0.0.1:8123

The login uses the local-dev demo admin (admin@rvce.edu.in /
Admin@123); the throwaway server seeds the 10-student demo dataset on
first start, so the numbers below are for a tiny database — treat
them as a smoke-level baseline, not a production capacity claim
(see README "Load test").

Scaled runs (measured 2026-12-09 on this 1.5-CPU sandbox, server and
generator sharing the box, single-process uvicorn + SQLite): the
script was extended with the full hot read mix (tasks, tickets,
mentors, problems, overview) and explicit connection limits so it can
push past the default 100-connection httpx cap. See
``backend/LOAD_TEST_RESULTS.md`` for the measured table. The PRD §9
target is 1,000 concurrent users; the local runs below are the
closest this box gets — the bottleneck is the single uvicorn worker
and the shared CPU, not the endpoint logic.
"""
from __future__ import annotations

import argparse
import asyncio
import sys
import time
from collections import defaultdict

import httpx

DEFAULT_BASE_URL = "http://127.0.0.1:8123"
ADMIN_EMAIL = "admin@rvce.edu.in"
ADMIN_PASSWORD = "Admin@123"

# (name, method, path, needs_auth) — the hot read paths, extended
# 2026-12-09 toward the PRD §9 1,000-user target: the full read mix a
# signed-in user hits (bootstrap, directory lists, tasks, tickets,
# overview), not just the three lists the original script covered.
ROUTES = [
    ("health", "GET", "/health", False),
    ("public_stats", "GET", "/api/v1/public/stats", False),
    ("bootstrap", "GET", "/api/v1/bootstrap", True),
    ("teams", "GET", "/api/v1/teams", True),
    ("students", "GET", "/api/v1/students", True),
    ("tasks", "GET", "/api/v1/tasks", True),
    ("tickets", "GET", "/api/v1/tickets", True),
    ("mentors", "GET", "/api/v1/mentors", True),
    ("problems", "GET", "/api/v1/problems", True),
    ("overview", "GET", "/api/v1/overview", True),
]


def _percentile(samples: list[float], pct: float) -> float:
    if not samples:
        return float("nan")
    ordered = sorted(samples)
    rank = (len(ordered) - 1) * pct / 100
    lo, hi = int(rank), min(int(rank) + 1, len(ordered) - 1)
    frac = rank - lo
    return ordered[lo] * (1 - frac) + ordered[hi] * frac


async def _worker(
    worker_id: int,
    base_url: str,
    deadline: float,
    results: dict[str, list[float]],
    errors: dict[str, int],
    max_connections: int,
) -> None:
    # trust_env=False: the sandbox sets HTTP(S)_PROXY env vars whose
    # IPv6 no_proxy entries (e.g. "[::1]") httpx cannot parse as URL
    # patterns, and the target is a local throwaway server anyway.
    # Explicit connection limits: httpx defaults to 100 total
    # connections, which caps the run long before the server does when
    # --users goes past ~100.
    limits = httpx.Limits(max_connections=max_connections, max_keepalive_connections=max_connections)
    async with httpx.AsyncClient(
        base_url=base_url, timeout=10.0, trust_env=False, limits=limits
    ) as client:
        token = None
        # Login is rate-limited per IP by design (10/15min default), so
        # a burst of workers can 429; retry a few times. For a clean
        # run, start the throwaway server with
        # RATE_LIMIT_LOGIN=1000/15minutes instead (see README).
        for attempt in range(5):
            try:
                resp = await client.post(
                    "/api/v1/auth/login",
                    json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
                )
                resp.raise_for_status()
                token = resp.json()["access_token"]
                break
            except Exception as exc:  # noqa: BLE001 — retried below
                if attempt == 4:
                    errors[f"login:{type(exc).__name__}"] += 1
                await asyncio.sleep(2)
        if token is None:
            return
        headers = {"Authorization": f"Bearer {token}"}
        i = 0
        while time.monotonic() < deadline:
            name, method, path, needs_auth = ROUTES[i % len(ROUTES)]
            i += 1
            start = time.monotonic()
            try:
                resp = await client.request(
                    method, path, headers=headers if needs_auth else None
                )
                elapsed_ms = (time.monotonic() - start) * 1000
                if resp.status_code == 200:
                    results[name].append(elapsed_ms)
                else:
                    errors[f"{name}:{resp.status_code}"] += 1
            except Exception as exc:  # noqa: BLE001 — count, don't crash the run
                errors[f"{name}:{type(exc).__name__}"] += 1


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--users", type=int, default=20)
    parser.add_argument("--duration", type=int, default=60, help="seconds")
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    args = parser.parse_args()

    deadline = time.monotonic() + args.duration
    results: dict[str, list[float]] = defaultdict(list)
    errors: dict[str, int] = defaultdict(int)
    started = time.monotonic()
    await asyncio.gather(
        *(
            _worker(w, args.base_url, deadline, results, errors, max(100, args.users * 2))
            for w in range(args.users)
        )
    )
    elapsed = time.monotonic() - started

    total = sum(len(v) for v in results.values())
    all_samples = [s for v in results.values() for s in v]
    print(f"users={args.users} duration={args.duration}s base_url={args.base_url}")
    print(f"total successful requests: {total} in {elapsed:.1f}s "
          f"({total / elapsed:.1f} req/s)")
    print(f"{'endpoint':<14} {'n':>6} {'p50 ms':>9} {'p95 ms':>9} {'errors':>7}")
    for name, _, _, _ in ROUTES:
        samples = results[name]
        print(f"{name:<14} {len(samples):>6} "
              f"{_percentile(samples, 50):>9.1f} {_percentile(samples, 95):>9.1f} "
              f"{sum(v for k, v in errors.items() if k.startswith(name + ':')):>7}")
    print(f"{'OVERALL':<14} {total:>6} "
          f"{_percentile(all_samples, 50):>9.1f} {_percentile(all_samples, 95):>9.1f} "
          f"{sum(errors.values()):>7}")
    if errors:
        print("error breakdown:", dict(errors))
    return 0 if total and not errors else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
