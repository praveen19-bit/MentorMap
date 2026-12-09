# MentorMap

Backend (FastAPI) + single-page frontend for coordinating college mobile-app
projects: students in teams of four, mentors, department heads, and an admin.
The API lives under `/api/v1`; the frontend is served from `frontend/` by the
same service.

> **Production status (2026-12-09 audit):** not yet production-ready. The
> P0 security fixes landed so far are listed under
> [Breaking security fixes](#breaking-security-fixes) and
> [What is still missing](#what-is-still-missing). Do not put real users on
> it until the checklist there is closed.

## Local run

```bash
python -m venv /tmp/mm-venv        # or .venv — either is gitignored
source /tmp/mm-venv/bin/activate
pip install -r backend/requirements.txt
pip install pytest httpx            # test-only deps (see Tests)

cp backend/.env.example backend/.env   # then edit SECRET_KEY, see below
cd backend
uvicorn app.main:app --reload --port 8000
```

- API: http://localhost:8000/api/v1 — interactive docs at
  http://localhost:8000/docs (disabled in production).
- Health: http://localhost:8000/health → `{"status": "ok", ...}`.
- Frontend: http://localhost:8000/ (served from `frontend/dist/` when built,
  falling back to the legacy single-file `frontend/`).

Local dev works out of the box with SQLite (`sqlite:///./mentormap.db`,
created next to the backend on first start) and local disk uploads
(`backend/uploads/`, gitignored).

## Frontend build & deploy

The portal frontend is Vite + Tailwind CSS v4 + GSAP (vanilla JS, no
framework). Sources live in `frontend/src/` (`index.html`, `styles/main.css`,
`js/`); the entry is `frontend/src/js/main.js`.

```bash
cd frontend && npm install && npm run build
```

That produces the committed `frontend/dist/` (Vite output, `base: './'`).
FastAPI serves `frontend/dist/` when it contains `index.html` and falls
back to the legacy single-file `frontend/` otherwise (see the mount at the
bottom of `backend/app/main.py`).

Render needs no dashboard change: the service build is pip-only with no
Node step and `render.yaml` does not drive it, so the only deploy path is
the committed `dist/` — **always rebuild and commit `frontend/dist/` after
changing `frontend/src/`**, or production keeps serving the old build.

- Dev server (hot reload, not the FastAPI mount): `cd frontend && npm run dev`.
- `DEMO_MODE=false` in the repo copy (`frontend/src/js/api.js`), so the UI
  calls the real `/api/v1` backend; on network failure `api()` falls back
  to local demo data so the UI never blocks.

## Environment variables

Copy `backend/.env.example` to `backend/.env` for local dev. Variables are
also read from `.env.local` (used for a local Neon URL). Environment
variables take precedence over the `.env` file.

| Variable | Required | Notes |
|---|---|---|
| `SECRET_KEY` | **Yes in production** | At least 32 chars of random text, e.g. `python -c "import secrets; print(secrets.token_urlsafe(48))"`. The app **refuses to start in production** with the built-in default or a short key (`config.py`). Never commit a real key. |
| `DATABASE_URL` | Yes in production | Neon PostgreSQL URL, e.g. `postgresql://user:pass@host/db?sslmode=require`. Local default is SQLite (`sqlite:///./mentormap.db`). On Render's ephemeral disk SQLite data is lost on redeploy — see [Deploy](#deploy-on-render). |
| `CORS_ORIGINS` | Yes in production | Comma-separated explicit origins, e.g. `https://mentormap.onrender.com`. The app **refuses to start in production** with `*`. Local default in `.env.example` is `http://localhost:3000`. |
| `ENVIRONMENT` | — | `development` (default) or `production`. Production disables `/docs`, `/redoc`, `/openapi.json`, marks cookies `secure`, and enables the SECRET_KEY / CORS guards above. |
| `ADMIN_EMAIL`, `ADMIN_INITIAL_PASSWORD` | Only for a fresh production DB | First admin account created on first production start (see above). `ADMIN_INITIAL_PASSWORD` must be at least 12 chars. Never commit real values. |
| `UPLOAD_DIR` | — | Local upload folder, default `uploads`. |
| `S3_ENDPOINT_URL`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` | — | Leave empty for local disk; set all four for S3-compatible storage (Cloudflare R2 / Supabase). |
| `RATE_LIMIT_LOGIN`, `RATE_LIMIT_REFRESH`, `RATE_LIMIT_FORGOT_PASSWORD`, `RATE_LIMIT_CHANGE_PASSWORD` | — | slowapi limits, defaults `5/15minutes`, `30/minute`, `5/15minutes`, `5/15minutes`. |
| `RATE_LIMIT_UPLOAD_MAX`, `RATE_LIMIT_UPLOAD_WINDOW_S` | — | Upload limit, defaults `20` requests / `60` s. |

## Seed / demo data

**The demo seed is local-dev data only.** It is 10 fake students, 4 teams,
4 mentors, 1 admin (`admin@rvce.edu.in`), 1 HOD. The demo accounts use
per-role passwords defined in `store.reset()` for local development;
every demo account has `must_change_password=True`, so the password must
be changed on first login. **The demo seed never runs in production**
(see the gate below) — never use demo accounts or demo passwords with
real users.

### The exact seed gate (`store.load_from_db()`)

Seeding happens **only when the database has no saved state row at all**:

```python
saved = load_state()          # SELECT the single mdcp_state row
if saved is None:             # genuinely fresh database
    if college_projects.csv exists:
        import_college_csv.main(store)   # real college seed (see below)
    else:
        save_state(demo seed)            # 10-student demo dataset
else:
    apply(saved)              # restart: load saved state, never re-seed
```

That gate is the fix for audit §1.1: the old check looked for a user with
email `admin`, which the seed never has, so **every restart re-ran the CSV
import, which sets `tasks = []` / `tickets = []` and wiped all work**. A
restart now loads the saved row and preserves tasks, tickets, users, and
passwords (covered by `backend/tests/test_persistence.py`).

**Production gate:** on a fresh database the seed runs **only when
`ENVIRONMENT` is not `production`**. In production a fresh DB starts
empty — no demo seed, no CSV import — and the only account created is
the first admin, and only if `ADMIN_EMAIL` + `ADMIN_INITIAL_PASSWORD`
(Render secrets, at least 12 chars) are set; that admin must change the
password on first login. If they are unset, a fresh production DB has
no users at all: set the env vars and restart. Seed the real college
**before** the first production start — see
[How to seed a real college](#how-to-seed-a-real-college).

## How to seed a real college

1. Prepare a CSV with the headers in
   `backend/data/college_projects.sample.csv` (same columns as the real
   export; the sample has 10 fake rows). The export has **no email column**.
2. Place it at `backend/data/college_projects.csv` **locally only** — that
   file is gitignored and must never be committed (see [PII](#pii)).
3. With an empty database, run:
   ```bash
   cd backend
   python -m scripts.import_college_csv
   ```
   Or start the app once with the CSV in place and an empty DB; the seed
   gate above runs the import automatically.
4. The importer creates a login account for every student, mentor, HOD,
   and the admin. Because the CSV has no emails, login addresses are
   synthetic, built from the row plus the documented placeholder domain
   `college.edu.in` (`<reg-number>@college.edu.in` for students,
   `<mentor-slug>@college.edu.in` for mentors,
   `hod.<dept>@college.edu.in` for HODs, `admin@college.edu.in`).
   **Replace these with real college email addresses** via the admin
   user-management flow before real users rely on them.
5. Every imported user has `must_change_password=True` and a predictable
   temporary password (reg-number / name / dept code). **Force a password
   change on first login** — the login flow already honours
   `must_change_password`. Imported password hashes use PBKDF2-HMAC-SHA256
   with 100,000 iterations, matching `security.py` (the old importer used
   1,000 — audit §3.16, fixed).

## Deploy on Render

`render.yaml` defines one free web service:

- Build: `pip install -r backend/requirements.txt`
- Start: `cd backend && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- `healthCheckPath: /health` — Render calls `GET /health`.

Set the secrets in the Render dashboard (they are `sync: false` in
`render.yaml`, so Render prompts for the value and never stores it in git):

| Key | Value |
|---|---|
| `ENVIRONMENT` | `production` |
| `SECRET_KEY` | Long random value (`secrets.token_urlsafe(48)`) |
| `DATABASE_URL` | Neon PostgreSQL URL (provision a Neon database first) |
| `CORS_ORIGINS` | Explicit frontend origin, e.g. `https://mentormap.onrender.com` (update the placeholder value in `render.yaml` to your real domain) |

Without `DATABASE_URL` the app falls back to SQLite on Render's ephemeral
disk and **all data is lost on redeploy/restart**. Without `SECRET_KEY` the
app refuses to start in production.

## Breaking security fixes

### `POST /auth/reset-password` is gone

The old endpoint reset **any** account's password with no authentication,
no token, and no email verification (audit §3.1, critical). It has been
removed entirely: the route returns `404`/`405`.

**Instead:** an admin resets a user's password through the admin
user-management flow (create/deactivate users, issue a random temporary
password), and the user is forced to change it on first login via
`POST /auth/change-password` (`must_change_password=True`). There is still
no email delivery — `POST /auth/forgot-password` honestly says so instead
of claiming a reset link was sent. A token-based emailed reset is
[still missing](#what-is-still-missing).

### Other fixes already in the tree

- `SECRET_KEY` / `CORS_ORIGINS` fail closed in production (see env table).
- Login fallbacks removed: no upper-cased student password, no
  mentor/HOD name-as-password; `verify_password` rejects PBKDF2 hashes
  under 10,000 iterations.
- Login lockout (5 failed attempts / 15 min per IP+email) and slowapi rate
  limits on login/refresh/forgot/change-password, CSV import, and uploads.
- Access tokens are revocable: logout and password change revoke the
  caller's tokens (in-memory revocation; refresh-token revocation is
  persisted).
- Task/ticket state machines: `Completed` tasks and `Closed` tickets are
  terminal (reverting/escalating/resolving them returns `409`); reviews
  only apply from `Pending review`.
- Uploads are extension-checked (`.exe`/`.sh`/extensionless files return
  `400`); security headers (CSP, `X-Frame-Options: DENY`, nosniff, HSTS
  in prod) and GZip are enabled.

## Runbook

### Restart does not wipe data

Data lives in the single `mdcp_state` row (SQLite locally, Neon in prod).
A restart/redeploy loads that row (`load_from_db()` → `apply(saved)`) and
preserves tasks, tickets, users, and passwords. Verify after a deploy with
`GET /api/v1/tasks` as an admin, or run the persistence test:
`python -m pytest backend/tests/test_persistence.py -q`.

If data ever looks reset after a restart, check in order: (1) is
`DATABASE_URL` actually set in production (SQLite on Render is ephemeral);
(2) does the `mdcp_state` row exist; (3) was the database itself recreated.

### How to seed a real college

See [How to seed a real college](#how-to-seed-a-real-college). Never seed
from the real CSV in a shared/production shell without first confirming
the database is empty — on a non-empty database the importer is **not**
run automatically, and running it by hand overwrites the store
(`tasks`/`tickets` are reset by the import).

### How to rotate `SECRET_KEY`

1. Generate a new value: `python -c "import secrets; print(secrets.token_urlsafe(48))"`.
2. Set it in the Render dashboard (`SECRET_KEY`) or `backend/.env` locally.
3. Restart the service. **All existing access/refresh tokens stop
   validating immediately** (they were signed with the old key) — every
   user must log in again. There is no grace period or dual-key support.
4. Do not rotate while a CSV import or bulk operation is in flight.

### Logs

`main.py` logs one JSON line per request (timestamp, level, logger,
message, `request_id`, method, path, status, duration, client IP) via a
stdlib `logging` JSON formatter, plus per-request `X-Request-ID` headers.
There is no log aggregation: Render keeps recent service logs in the
dashboard; for anything beyond that, ship the logs somewhere durable.

## Persistence

The store is **one JSON blob**: `db.StateSnapshot` (`mdcp_state` table)
holds the entire workspace — users, students, teams, tasks, tickets,
audit logs — serialised into a single `TEXT` column. Every mutation
re-serialises and rewrites the whole row.

### What was optimised in this pass (and what was not)

- `db.py`: `init_db()` (`create_all`) is no longer called on every
  `load_state()`/`save_state()` call. Tables are created once, guarded by
  `ensure_db_initialized()` (idempotent, thread-safe), which is called at
  import time. **Coordinator note:** `main.py` should also call
  `ensure_db_initialized()` explicitly from a startup/lifespan handler so
  the guarantee does not depend on import order — `db.py` exposes it for
  exactly that; it is a cheap no-op after the first call.
- `db.py`: an index on `StateSnapshot.updated_at`
  (`ix_mdcp_state_updated_at`) was added for forward compatibility. On a
  single-row table it buys nothing measurable — it is documented here, not
  relied on.
- `store.py`: the audit log is capped at 500 entries (newest kept,
  `AUDIT_LOG_MAX_ENTRIES`); it used to grow the blob without bound
  (audit §4.13).
- `store.py`: `save_to_db()` now hashes the exported state (SHA-256 over
  canonical JSON) and skips the write when nothing changed, so the
  `persist_mutations` middleware no longer pays a full rewrite per
  mutation that changed nothing. `save_partial()` is the same behaviour
  with a return value (`True` if a write happened). A real mutation still
  always writes — the hash changes with it.

### Why there is no full migration to per-entity tables yet

A proper migration (SQLAlchemy models per entity, Alembic revisions,
indexes on `teamId`/`status`, paginated queries) is the right fix for
audit §4.5/P0-9, but it is deliberately **out of scope** for this pass:

- **Single JSON blob:** all reads/writes go through
  `store._export_state()` / `_apply_state()`; splitting it touches every
  router.
- **`/bootstrap` contract:** the frontend hydrates its whole workspace
  from one blob-shaped payload; per-entity tables change what that
  endpoint can promise about consistency.
- **Risk:** a wrong migration on the only copy of the data (no backups
  yet — see below) can corrupt or lose everything, with no rollback
  besides the previous blob row.

The proper migration, when it is scheduled: add Alembic, create one table
per entity (`users`, `students`, `teams`, `tasks`, `tickets`, …) with
foreign keys and indexes (`tasks.teamId`, `tickets.teamId`,
`tickets.status`, `users.email` unique), backfill from the blob in a
one-off migration script, keep the blob row as a rollback snapshot for one
release, then delete the blob path. Until then, the mitigations above
(cap, change-detection, once-only DDL) are the safe incremental steps.

## PII

`backend/data/college_projects.csv` (~1,132 rows of real student names,
reg-numbers, mentors, departments, and applications) was committed to the
repo. It has been **deleted from the working tree** and is gitignored
(`backend/data/college_projects.csv` in `.gitignore`); the only CSV in git
is the anonymised sample `backend/data/college_projects.sample.csv`
(10 rows, fake people — Ada Lovelace, `1RV24CS001`,
`ada@example.test`-style addresses — same column headers as the real
export). CI fails if the real CSV reappears.

**Not done — needs a separate decision:** the file is still in **git
history**. Purging it requires rewriting history (`git filter-repo` /
BFG) and a **force-push**, which has **not** been done and must not be
done without explicit approval, because it rewrites every clone. Any
credentials that were ever in the same history must be rotated as part of
that operation.

## Tests

```bash
pip install pytest httpx   # test-only; also needs slowapi (see below)
python -m pytest backend/tests -q
```

Tests live in `backend/tests/` (there is no `tests/` at the repo root).
`conftest.py` sets the test env vars before importing the app
(`SECRET_KEY=test-secret-at-least-32-chars-long`,
`DATABASE_URL=sqlite:////tmp/mentormap_test_<pid>.db`,
`CORS_ORIGINS=http://localhost:3000`, `ENVIRONMENT=development`) and resets
the global store + a throwaway SQLite file before every test — no network,
no Neon. It also raises the login/refresh rate limits for tests (the
suite logs in dozens of times from one TestClient IP; the production
`5/15minutes` login limit would 429 it).

Coverage (22 tests):

- auth: reset endpoint gone (404/405); login succeeds / wrong password
  401 / unknown email also 401; unauthenticated requests 401.
- RBAC: a student gets `403` on another team's task/ticket and sees only
  their own team's tasks in list responses.
- state machines: a `Completed` task cannot be reverted via progress
  update (`409`) or re-reviewed; a `Closed` ticket cannot be escalated or
  resolved (`409`).
- CSV importer: import creates a user row with `must_change_password=True`
  and a real (synthetic placeholder-domain) email, never the bare
  reg-number/name/dept code; importer hashes use 100,000 iterations.
- persistence: save → reload keeps tasks/tickets (re-seed regression
  test); audit log capped at 500; `save_partial()` skips unchanged writes.
- uploads: `.exe`/`.sh`/extensionless files rejected (`400`); `.pdf`
  accepted.

CI (`.github/workflows/ci.yml`, on push/PR, Python 3.12): installs
`backend/requirements.txt` + `pytest`/`httpx`/`ruff`, runs
`python -m compileall backend`, `ruff check backend/tests`, the PII guard,
then `pytest backend/tests -q`.

**Test dependencies the coordinator must add to `requirements.txt`:**
`pytest` and `httpx` (test-only). `slowapi` was also missing, but the
rate-limit workstream has since added `slowapi==0.1.9` to
`requirements.txt` itself — the app now imports from a clean install.

## Logging / monitoring — remaining work

Request logging exists (one JSON line per request, see
[Logs](#logs)), but there is **no structured application logging
framework** (structlog), **no Sentry / error tracking**, **no metrics**,
and **no uptime monitoring** beyond Render's `/health` check. Adding
those is separate work; nothing was invented in `db.py` for it — logging
belongs in `main.py`.

## What is still missing

- Token-based, emailed password reset (with single-use expiring tokens);
  `forgot-password` is an honest stub until then.
- Full per-entity persistence + Alembic migrations (see
  [Persistence](#persistence)); backups for Neon.
- No email/notifications provider; notifications are created in-app only.
- No admin UI/API to create mentor/HOD/admin users end-to-end (the store
  helper `ensure_user_account` exists; the endpoint is another
  workstream's), no delete/deactivate endpoints for most entities.
- No pagination/search on several list endpoints beyond what the
  state-machine workstream added for tasks/tickets/students.
- `render.yaml` is backend-only (frontend served via `StaticFiles`); no
  separate static site / CDN, no staging environment.
- Dependency updates / Dependabot / `pip-audit`; pinned deps are mid-2024.
