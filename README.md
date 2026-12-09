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
| `RATE_LIMIT_LOGIN`, `RATE_LIMIT_REFRESH`, `RATE_LIMIT_FORGOT_PASSWORD`, `RATE_LIMIT_RESET_PASSWORD`, `RATE_LIMIT_CHANGE_PASSWORD` | — | slowapi limits, defaults `5/15minutes`, `30/minute`, `5/15minutes`, `10/hour`, `5/15minutes`. |
| `RATE_LIMIT_UPLOAD_MAX`, `RATE_LIMIT_UPLOAD_WINDOW_S` | — | Upload limit, defaults `20` requests / `60` s. |
| `VIRUS_SCAN_ENABLED` | — | `false` (default). Set `true` to scan uploads with ClamAV — see [Virus scanning](#virus-scanning). |
| `CLAMAV_HOST`, `CLAMAV_PORT`, `CLAMAV_TIMEOUT_SECONDS` | — | ClamAV daemon over TCP (`zINSTREAM`). When `CLAMAV_HOST` is set, uploads are scanned against the daemon and the scan **fails closed**; defaults port `3310`, timeout `30` s. Takes precedence over `VIRUS_SCAN_ENABLED` / `clamdscan`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | — | Outbound email for password-reset links and reminder digests. When `SMTP_HOST` is empty (default) no email is ever sent: forgot-password stays honest and reminders are in-app only. Port `465` uses implicit TLS, other ports use STARTTLS when offered. |
| `APP_URL` | — | Public base URL of the frontend, used to build the emailed password-reset link (`{APP_URL}/reset-password?token=...`). Default `http://localhost:3000`. |
| `PASSWORD_RESET_TOKEN_EXPIRE_MINUTES` | — | Single-use password-reset token lifetime, default `60` minutes. |
| `AT_RISK_NO_UPDATE_DAYS`, `AT_RISK_SUBMISSION_DEADLINE_DAYS` | — | At-risk / reminder thresholds, both default `7` days. |
| `SLA_FIRST_RESPONSE_HOURS`, `SLA_RESOLUTION_HOURS` | — | Ticket SLA targets for `GET /admin/analytics/sla`, defaults `24` / `72` hours. |
| `SENTRY_DSN` | — | Optional Sentry error tracking (see [Logging / monitoring](#logging--monitoring--remaining-work)). No-op when empty; `sentry-sdk` is an optional dependency. |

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
   **Do not assume the production admin uses that synthetic address:**
   the live admin account (ADM-001) logs in with the plain login name
   `admin`, not `admin@college.edu.in` — that guessed address was the
   cause of an earlier admin lockout report (verified 2026-12-09: the
   account exists, its hash is strong, the identifier was wrong).
   `GET /api/v1/auth/signin-help` states the identifier format per
   role, and `POST /api/v1/auth/forgot-password` returns 404 "No
   account found" for an unknown identifier instead of silently
   logging it.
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

### `POST /auth/reset-password` is now token-based (was: removed)

The old endpoint reset **any** account's password with no authentication,
no token, and no email verification (audit §3.1, critical). It was
removed entirely, then reintroduced as a token-based flow:

**Instead:** an admin resets a user's password through the admin
user-management flow (create/deactivate users, issue a random temporary
password), and the user is forced to change it on first login via
`POST /auth/change-password` (`must_change_password=true`).

- `POST /auth/forgot-password` (`{email}`): when SMTP is configured
  (`SMTP_HOST` etc.), it issues a single-use, time-limited token
  (default 60 min, only the SHA-256 hash is stored) and emails a real
  reset link (`{APP_URL}/reset-password?token=...`). When SMTP is not
  configured it honestly says email is unavailable and directs the
  user to an admin — no email is claimed. Unknown identifiers get a
  404 "No account found" (so a wrong login name is visible instead of
  silently logged), with a reminder that the admin signs in with the
  username `admin`; the request is audit-logged either way, and pending
  requests are listed at `GET /api/v1/admin/password-reset-requests`.
- `POST /auth/reset-password` (`{token, new_password}`): consumes the
  token (single use — replay fails), sets the password, clears
  `must_change_password`, and revokes all of the user's sessions.
  Invalid/expired/unknown tokens all return the same 400.
- An admin can still reset a user's password directly through
  `POST /admin/users/{id}/reset-password` (random temporary password,
  forced change on next login).

**Defensive only:** login upgrades a legacy low-iteration password
hash (e.g. the old importer's 1,000-iteration hashes) to the current
100,000-iteration standard when the password verifies. A live read of
the production database (2026-12-09) showed no such hashes exist there
(all 1,159 users on 100,000 iterations), so this is not the fix for any
live login problem — the admin's login is the bare username `admin`
(`ADM-001`), which was the actual cause of the earlier "admin can't
sign in" report (the wrong email had been tried).

### Other fixes already in the tree

- `SECRET_KEY` / `CORS_ORIGINS` fail closed in production (see env table).
- Login fallbacks removed: no upper-cased student password, no
  mentor/HOD name-as-password. Legacy low-iteration PBKDF2 hashes
  (the old CSV importer seeded 1,000-iteration hashes) verify on login
  and are immediately re-hashed with current parameters
  (`security.needs_rehash`, login flow in `routers/auth.py`); wrong
  passwords and malformed hashes are still rejected.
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

The store is persisted in **per-entity tables** (`backend/app/db.py`):
one table per collection — `users`, `students`, `teams`, `tasks`,
`tickets`, `mentors`, `problems`, `departments`, `resources`,
`announcements`, `notifications`, `audit_logs`, `uploads`, `settings`,
`milestones`, `import_batches`, `revoked_refresh_tokens` — plus a
`submissions` table derived from each team's embedded submission.
Each row carries the full entity dict as JSON in a `payload` column
(the API contract is dict-shaped) plus indexed scalar columns for the
fields the app filters on (`team_id`, `status`, `email`, `role`, …),
so the tables are queryable without parsing JSON.

The in-memory `DataStore` (`store.py`) is unchanged as the API's source
of truth, and the API contract is unchanged: all reads/writes still go
through `store._export_state()` / `_apply_state()`, and
`db.save_state()` / `db.load_state()` are the serialisation boundary
between the store and the tables. Every mutation still rewrites the
affected tables as one transaction (same cost profile as the old
whole-blob rewrite); `store.save_to_db()` still skips no-op writes via
its state hash.

### Legacy JSON blob (migration source only)

Before this change the whole workspace lived in one `mdcp_state` row
(`db.StateSnapshot`). That blob is now **read-only**: `save_state`
never writes it. An existing database migrates in either of two ways,
both of which back the blob up first (copy to `mdcp_state_backup`,
never deleted, first backup wins) and verify per-collection counts
match before committing — a mismatch aborts and rolls back:

1. **Automatic:** the first `load_state()` on an old database migrates
   the blob into the tables and returns the migrated state.
2. **Explicit / auditable:** `alembic upgrade head` (revision `0001`,
   `backend/alembic/`, self-contained — see its docstring) or
   `python -m scripts.migrate_to_tables [--backup blob.json] [--dry-run]`
   from `backend/` with `DATABASE_URL` set.

### What was optimised in this pass (and what was not)

- `db.py`: `init_db()` (`create_all`) is no longer called on every
  `load_state()`/`save_state()` call. Tables are created once, guarded by
  `ensure_db_initialized()` (idempotent, thread-safe), which is called at
  import time. **Coordinator note:** `main.py` should also call
  `ensure_db_initialized()` explicitly from a startup/lifespan handler so
  the guarantee does not depend on import order — `db.py` exposes it for
  exactly that; it is a cheap no-op after the first call.
- `store.py`: the audit log is capped at 5000 entries (newest kept,
  `AUDIT_LOG_MAX_ENTRIES`); it used to grow the blob without bound
  (audit §4.13).
- `store.py`: `save_to_db()` now hashes the exported state (SHA-256 over
  canonical JSON) and skips the write when nothing changed, so the
  `persist_mutations` middleware no longer pays a full rewrite per
  mutation that changed nothing. `save_partial()` is the same behaviour
  with a return value (`True` if a write happened). A real mutation still
  always writes — the hash changes with it.

Deliberately NOT done in this pass: the routers still read/write the
in-memory store rather than issuing per-entity ORM queries (the tables
are the persistence layer; swapping the read path is a separate,
higher-risk change), there are no SQL foreign keys between tables
(entity dicts are schemaless JSON, so FKs would be cosmetic), and
`users.email` is indexed but not a DB-level unique constraint (the
store enforces uniqueness in `ensure_user_account` /
`change_user_email`). The backup/restore endpoints and the demo-purge
endpoint are unchanged in contract and now operate against the new
tables via the store (verified by `test_backup_restore.py`,
`test_purge_demo_data.py`, `test_per_entity_tables.py`).

## Backup & restore

Backups exist since the PRD backend-admin pass (2026-12-09). The
per-entity table migration (see [Persistence](#persistence)) is done;
backups remain the safety net for bulk imports and production changes.

### Download a backup (admin only)

`GET /api/v1/admin/backup` returns a full JSON snapshot of the workspace
(the store's own export format) as a dated download
(`mdcp-backup-YYYY-MM-DD.json`). Every download is audit-logged
(action `export_backup`). With `curl`:

```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  https://mentormap-f7ad.onrender.com/api/v1/admin/backup \
  -o mdcp-backup-$(date +%F).json
```

### Restore a backup (admin only)

Two ways, both replacing the whole store state (there is no undo
besides restoring an earlier backup — **download a fresh backup
first**):

1. **API:** `POST /api/v1/admin/restore` with
   `{"snapshot": <the backup JSON object>, "confirm": true}`. The
   snapshot must carry at least `students` / `teams` / `users` /
   `settings` / `milestones` and `confirm` must be `true`, otherwise
   400 and nothing changes. The restore is audit-logged with
   per-collection counts.
2. **CLI:** `backend/scripts/restore_backup.py` — takes the backup file
   path, reads `DATABASE_URL` from the environment, and restores via the
   app's own `app.db.load_state` / `save_state` (the per-entity tables
   the app reads). `--dry-run` reports per-collection counts
   (current → snapshot) without writing; a real restore needs
   `--confirm`. Restart the backend afterwards so its in-memory store
   picks up the restored state.

### How often

- **Before every bulk import and every production change** (merge,
  settings change, demo-data purge).
- **Weekly at minimum** while the program is running; daily during
  admission / review weeks. Keep at least one copy off Render (the
  backup file itself is the off-site copy — store it in Drive / the
  department share, not on the Render host).
- **Neon:** enable point-in-time recovery / scheduled backups in the
  Neon dashboard as well — the JSON backup above is the app-level
  safety net, not a substitute for database-level backups.

### What a backup does NOT cover

The snapshot covers the database tables only. **Upload files are not in
it:** files stored on the local disk (`backend/uploads`) live on
Render's ephemeral filesystem and are lost on redeploy/restart unless
S3 is configured (`S3_BUCKET` / `S3_ACCESS_KEY_ID` /
`S3_SECRET_ACCESS_KEY`, optionally `S3_ENDPOINT_URL`) or a paid
Render disk is attached (see the commented-out `disks:` block in
`render.yaml`). If uploads matter, use S3 — a database backup alone
will not bring the files back.

## Virus scanning

Uploads are checked against an extension allow-list and magic bytes,
but **no virus scanner is bundled**. `services/storage.py` provides
an opt-in hook, `scan_upload()`, with two backends:

- **`CLAMAV_HOST` set (preferred):** the bytes are streamed to the
  ClamAV daemon over TCP (`zINSTREAM`, default port `3310`) and the
  scan **fails closed** — a `FOUND` verdict, a connection failure, a
  timeout, or a garbled reply rejects the upload. An operator who
  configures a scanner expects every upload to be scanned; silently
  admitting unscanned files during an outage would defeat the point.
  Run a daemon reachable from the app (`apt install clamav-daemon`,
  or a `clamav/clamav` container) and set `CLAMAV_HOST`.
- **`VIRUS_SCAN_ENABLED=true` without `CLAMAV_HOST` (legacy):** shells
  out to `clamdscan`. Exit 0 = clean; exit 1 = virus found, upload
  rejected; any other exit code (scanner error) or a scan timeout is
  logged and the upload is allowed — the scanner is optional
  infrastructure, so a broken scanner must not take uploads down
  (fail open, loudly). Enabled but `clamdscan` missing: logged as a
  warning, upload proceeds.
- **Neither set (default):** documented no-op — the upload proceeds
  with only the allow-list / magic-byte checks.

The TCP path is tested with a mocked ClamAV socket
(`backend/tests/test_virus_scan.py`); ClamAV is not installed in the
dev environment, so the scan path itself is untested end-to-end
against a real daemon.

## Reminders, analytics, GitHub checks, Excel import, notifications stream

- **Reminders** — `GET /api/v1/admin/reminders` lists pending
  reminders computed live from the at-risk conditions (PRD §11.3, same
  `AT_RISK_NO_UPDATE_DAYS` / `AT_RISK_SUBMISSION_DEADLINE_DAYS`
  thresholds as the dashboard flags; nothing is stored).
  `POST /api/v1/admin/reminders/send` creates one in-app notification
  per reminder for the team's mentor, and — only when SMTP is
  configured — one digest email per mentor. Admin-only.
- **Ticket SLA** — `GET /api/v1/admin/analytics/sla` reports
  per-ticket first-response and resolution hours vs the configurable
  targets (`SLA_FIRST_RESPONSE_HOURS` / `SLA_RESOLUTION_HOURS`,
  defaults 24h / 72h), with a summary. Tickets whose timelines carry
  no parseable timestamps are reported with null times and counted as
  unmeasured, never guessed.
- **Mentor workload** — `GET /api/v1/admin/analytics/mentor-workload`
  reports per mentor: teams mentored, open tickets assigned, overdue
  tasks on their teams. Sorted busiest first. Admin-only.
- **GitHub checks** — `POST /api/v1/submissions/{team_id}/verify-github`
  validates the team's submitted GitHub repo URL against the public
  GitHub API (no token, 5 s timeout) and records the result as
  `submission.githubCheck` (verified, default branch, last push). A
  404 means "not found or private" — private repos stay as stored
  links with that note. Rate limits and network failures are recorded,
  not raised. Any role with access to the team may trigger it.
- **Excel import** — `POST /api/v1/students/import/preview` accepts
  `.xlsx` as well as `.csv`: the first sheet is parsed server-side
  (first row = headers) and validated with exactly the same rules as
  CSV; confirm works unchanged. A misnamed `.xlsx` is detected by
  content sniffing.
- **Notifications stream** — `GET /api/v1/notifications/stream?token=<access-token>`
  is a lightweight SSE endpoint: one `snapshot` event with the
  caller's unread notifications, then a `: ping` heartbeat every 25 s;
  clients reconnect on drop for a fresh snapshot. The token is passed
  as a query parameter because `EventSource` cannot set an
  `Authorization` header. `GET /api/v1/notifications` (polling) remains
  the fallback and returns the same data.

## Load test

`backend/load_test.py` (stdlib + `httpx`, no locust) exercises the
common read APIs — `GET /health`, `GET /api/v1/public/stats`, login +
`GET /api/v1/bootstrap`, `GET /api/v1/teams`, `GET /api/v1/students`,
`GET /api/v1/tasks`, `GET /api/v1/tickets`, `GET /api/v1/mentors`,
`GET /api/v1/problems`, `GET /api/v1/overview` — with a configurable
number of virtual users and reports per-endpoint p50/p95 latencies.
Explicit httpx connection limits let it push past ~100 users (the
default 100-connection cap used to bind the run first).

```bash
# 1. Throwaway SQLite server (never the live site, never Neon):
cd backend
DATABASE_URL=sqlite:////tmp/loadtest.db SECRET_KEY=test-secret-at-least-32-chars-long \
  ENVIRONMENT=development RATE_LIMIT_LOGIN=1000/15minutes \
  ~/workspace/.venv-mm/bin/python -m uvicorn app.main:app --port 8123

# 2. 20 virtual users for 60 s (the defaults):
~/workspace/.venv-mm/bin/python backend/load_test.py
# --users 50 --duration 120 --base-url http://127.0.0.1:8123
```

The `RATE_LIMIT_LOGIN` override is needed for the throwaway run
because all workers log in from one IP and the production login limit
(10/15min per IP) would 429 them; the script also retries login a few
times. `trust_env=False` is set on the client because the sandbox
proxy env vars break httpx's URL parsing for localhost targets.

Measured 2026-12-09, 20 virtual users × 60 s against a throwaway
SQLite server (demo seed: 10 students, 4 teams) on this 1.5-CPU
sandbox:

| endpoint | n | p50 (ms) | p95 (ms) | errors |
|---|---|---|---|---|
| `GET /health` | 1859 | 107.5 | 185.1 | 0 |
| `GET /api/v1/public/stats` | 1854 | 107.1 | 185.0 | 0 |
| `GET /api/v1/bootstrap` | 1847 | 123.1 | 202.2 | 0 |
| `GET /api/v1/teams` | 1846 | 121.0 | 201.5 | 0 |
| `GET /api/v1/students` | 1841 | 119.7 | 200.1 | 0 |
| **overall** | **9247** | **116.5** | **197.4** | **0** |

9,247 successful requests in 60.1 s (154 req/s), zero errors. An
earlier run on the same box measured overall p95 118.3 ms, so treat
these as a smoke-level baseline with wide run-to-run variance, not a
production capacity claim: the database is the tiny demo seed, the
server and the load generator shared one small VM, and Render + Neon
will behave differently.

Scaled runs measured 2026-12-09 with the extended 10-endpoint mix
(full table in `backend/LOAD_TEST_RESULTS.md`): throughput plateaus
at ~71–78 req/s from 20 to 200 users while p50 latency grows from
223 ms (20 users) to 2,047 ms (200 users) — the single uvicorn worker
on this 1.5-CPU cell is saturated. The 500-user run breaks at login:
382 of 500 workers never got a token (1,000 login 200s vs 774 login
429s — the test-only `RATE_LIMIT_LOGIN=1000/15minutes` was
exhausted), plus 51 read timeouts. No 1,000-user (PRD §9) run has
been achieved locally; reaching it needs a multi-worker server, a
separate load-generator machine, and a login strategy that does not
trip the per-IP rate limit.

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

### Purging the CSV from git history (exact commands — DO NOT RUN without approval)

The file's historical path is `backend/data/college_projects.csv`.
Run these from a scratch directory, never inside a working checkout,
and only after the force-push is explicitly approved:

```bash
# 1. Install git-filter-repo (once):  pip install git-filter-repo
#    (BFG alternative: download bfg.jar from
#    https://rtyley.github.io/bfg-repo-cleaner/ — step 2 then becomes
#    java -jar bfg.jar --delete-files college_projects.csv mentormap-mirror.git)
# 2. Fresh mirror clone of the repo:
git clone --mirror https://github.com/praveen19-bit/MentorMap.git mentormap-mirror.git
cd mentormap-mirror.git
# 3. Remove the file from every commit in every branch/tag:
git filter-repo --invert-paths --path backend/data/college_projects.csv --force
# 4. Expire reflogs and repack so the purged blobs are really gone:
git reflog expire --expire=now --all && git gc --prune=now --aggressive
# 5. Force-push all rewritten refs (rewrites every clone):
git push --force --all
git push --force --tags
# 6. Everyone discards their old clone and re-clones; delete the
#    mirror clone afterwards. Verify with:
#    git log --all --oneline -- backend/data/college_projects.csv
#    (must print nothing) and confirm the file is absent from
#    https://github.com/praveen19-bit/MentorMap history.
```

Also confirm no other PII file is in history first
(`git log --all --name-only --pretty=format: | sort -u | grep -i -E 'csv|xlsx|dump|backup'`).
The production Neon database already had its demo rows purged
separately (2026-12-09, via a snapshot-backed direct delete) — that
does not remove the CSV from git history.

## Privacy & retention

### What PII is stored

Student and staff records hold names, registration numbers / user IDs,
email addresses, phone numbers (students), department / year / section,
GitHub handles, team and ticket history, uploaded files, and audit-log
entries (actor name + action + timestamp). Passwords are stored only as
PBKDF2-HMAC-SHA256 hashes, never in plaintext.

### Minimisation

- **Exports exclude phone numbers by default** (PRD §11.4). All
  server-side CSV exports (`/students/export`,
  `/admin/export/mentors|tickets|submissions`) omit phone columns
  unless the caller passes `include_phone=true`, which works for
  **admins only** — department heads never receive phone numbers, even
  on request. Every export is audit-logged, and the log entry says
  explicitly when phone numbers were included.
- Role scoping (students see only their department's mentors, HODs see
  only their department's audit entries, settings are admin-only) keeps
  each role from pulling data outside its remit.
- Do not put phone numbers or other PII in ticket titles, resource
  titles, or announcement bodies — those are visible to whole roles.

### Retention

- Keep student records only while the student is enrolled and for one
  academic year after they leave, then delete them (below). Mentor/HOD
  records: delete when the person leaves the program.
- The audit log is capped (see `store.AUDIT_LOG_MAX_ENTRIES`) — old
  entries age out automatically; export it first if a longer history is
  needed for a dispute.
- **Backups contain PII.** A backup file is a full copy of the
  workspace: store it where only admins can read it, and delete old
  backup files when the data they hold has been deleted from the live
  system.

### How to request deletion

A student or staff member asks an admin (in person or by email — there
is no self-service deletion form). The admin deletes the record with
`DELETE /api/v1/admin/users/{id}` (admin-only). Guards: an admin cannot
delete their own account, and the last remaining active admin cannot be
deleted. Deletion removes the login account plus the linked
student/mentor record, revokes the user's sessions, and is
audit-logged. Team, ticket, and task history the person contributed to
is retained as program records (names stay in timelines/audit entries)
— full erasure of those mentions, if ever required, is a manual
database edit, not something the endpoint does.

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

Coverage (210 tests):

- auth: reset without a valid token fails (400); login succeeds /
  wrong password 401 / unknown email also 401; unauthenticated
  requests 401; legacy low-iteration hashes upgrade on login
  (defensive only — production has none).
- RBAC: a student gets `403` on another team's task/ticket and sees only
  their own team's tasks in list responses.
- HOD scoping: a department head lists only their own department's
  teams/students/tasks/tickets, gets `403` on cross-department detail
  and review/act paths (milestone review, task review, ticket resolve
  / reassign), and cannot create teams.
- permission helpers (unit): `visible_team_ids` / `ensure_team_access`
  for all four roles plus edge cases — unassigned student, mentor with
  no teams, unknown role, unknown team (404, not 403), live updates
  when a team is added/removed.
- state machines: a `Completed` task cannot be reverted via progress
  update (`409`) or re-reviewed; a `Closed` ticket cannot be escalated or
  resolved (`409`).
- CSV importer: import creates a user row with `must_change_password=True`
  and a real (synthetic placeholder-domain) email, never the bare
  reg-number/name/dept code; importer hashes use 100,000 iterations.
- persistence: save → reload keeps tasks/tickets (re-seed regression
  test); audit log capped at 5000; `save_partial()` skips unchanged writes.
- uploads: `.exe`/`.sh`/extensionless files rejected (`400`); `.pdf`
  accepted.
- milestone-weighted progress: milestone review approve/reject/
  request-changes recomputes team progress from weights; unlinked
  tasks never move team progress; role enforcement (student/wrong
  mentor 403, own-dept HOD + admin allowed); timestamped task history
  and ticket timelines, legacy string entries normalised on read.
  Pure unit tests pin the calculation itself (`recompute_team_progress`
  with synthetic weights: partial approval, rounding, zero total
  weight, unknown milestones, per-team independence).
- team PATCH: member add/remove, one-team rule, max-4 + admin oversize
  exception (audit-logged), leader/mentor/problem changes, name
  uniqueness (409), WhatsApp/GitHub URL validation, no fabricated
  links on create.
- submissions lifecycle: submit → changes-requested → resubmit →
  accept (terminal); reject → resubmit → accept; re-review of a
  Rejected submission without resubmission is `409`; list scoping per
  role (HOD / mentor / student).
- announcements/resources: HOD-created announcements with
  department/role audiences end-to-end; HOD-created draft resources
  (creator + admin only, publishable by the creator); a HOD cannot
  edit or delete another creator's resource.
- admin reset flow end-to-end: admin reset -> temp password logs in
  with `must_change_password` -> change password -> new password logs
  in, temp password dead, reset + change audit-logged without leaking
  the temp password (`test_admin_reset_e2e.py`).
- purge end-to-end (`test_purge_e2e.py`): full demo seed + real
  lookalike rows in every collection, one `POST
  /api/v1/admin/purge-demo-data` leaves zero demo rows in all 11
  collections (checked in the store, through the API, and after a
  reload from the DB) while every real row — including same-id
  lookalikes — survives. A repeat purge deletes nothing except the
  first purge's own audit entry (its actor is the demo admin's name).
- purge precision gaps (`test_purge_precision_gaps.py`, xfail):
  the purge also deletes a real audit entry whose actor shares a demo
  name, any user with an `@rvce.edu.in` email, and a real audit entry
  that merely mentions a demo task/ticket id.
- legacy-hash login (`test_legacy_hash_login.py`, INTENTIONALLY
  FAILING): a 1,000-iteration PBKDF2 hash cannot log in. Defensive
  test only — a live Neon read on 2026-12-09 verified all 1,159
  production users have 100,000-iteration hashes, so this is not a
  production bug; the earlier admin login failure was the wrong
  email (prod admin logs in as literally `admin`).
- API role journeys (`test_role_journeys_api.py`): student login ->
  bootstrap -> create ticket; mentor login -> approve a pending task;
  HOD login -> department-scoped overview; admin login -> overview ->
  reset a password. Browser versions in `frontend/e2e/`.
- at-risk: each of the five §11.3 conditions, configurable thresholds,
  `atRisk`/`atRiskReasons` on `GET /teams`, team detail, bootstrap,
  and `at_risk_teams` on `GET /overview`.
- rate limits / lockout: 5 failed logins per 15 min per IP+email → 429
  (helpers unit-tested, plus end-to-end cases); the lockout is per
  IP+email, normalises email case/whitespace, ignores attempts older
  than the window, and a successful login clears the counter; a
  locked-out account stays locked even with the right password until
  the window clears; unauthenticated reset-password without a token
  is rejected (400).
- demo purge: seeded demo DB → purge → zero demo rows in every
  collection (full fingerprint scan), real lookalike rows with reused
  ids survive; milestones/settings/departments never touched.
- email password reset: SMTP fake-server tests for both paths (no
  SMTP = honest message + audit log, no token; SMTP = real link
  emailed, single-use token, expiry, reissue revokes, send failure
  stays generic); pending reset requests listed for admins until
  resolved; unknown identifiers are told plainly.
- virus scan: mocked ClamAV socket — clean allows, FOUND rejects,
  unreachable/garbled replies fail closed; legacy clamdscan-missing
  path stays fail-open; default is a no-op.
- reminders: computed from the at-risk conditions on seeded data;
  send creates mentor notifications, emails digests only when SMTP is
  configured; admin-only.
- GitHub checks: mocked GitHub API — public repo verified (branch +
  last push recorded), 404 = not found or private, rate limit and
  unreachable recorded, not raised; team-access enforced.
- analytics: SLA hours computed from timestamped timelines vs
  configurable targets, seed tickets unmeasured; mentor workload from
  seeded data (teams, open tickets, overdue tasks).
- Excel import: generated `.xlsx` previews/validates/confirms exactly
  like CSV (including defaults, duplicates, bad years); CSV unchanged.
- notifications stream + Sentry: SSE snapshot read off the endpoint's
  body iterator (TestClient cannot consume an open stream; live
  behaviour verified against uvicorn with curl); Sentry init is a
  no-op without a DSN and warns when the SDK is missing.

UI smoke test (`frontend/smoke.mjs`, `npm run smoke`): builds the
frontend, serves `dist/` on localhost, and asserts the page loads
(200, app shell, bundle referenced) and the built JS contains the key
view strings (sign-in, admin users, clean-up demo data, backup &
restore) and none of the banned strings (removed demo state-switcher,
`DEMO_MODE`, fabricated demo links). It does **not** run the UI in a
browser — the browser tests are Playwright (`frontend/e2e/`,
`npm run test:e2e`): landing/sign-in smoke plus one end-to-end
journey per role (student, mentor, HOD, admin) against the real
backend on a throwaway DB. API-level versions of the same journeys
live in `backend/tests/test_role_journeys_api.py` so they also run
under pytest.

**Still missing:**

- Sustained-load and write-heavy runs (see `backend/LOAD_TEST_RESULTS.md`).
- Large-file import live check: the 1,132-row college CSV import is
  covered only by the small sample import test; a full-size import
  against a throwaway DB has not been run.
- ClamAV scan path end-to-end (the scanner is not installed in dev;
  see [Virus scanning](#virus-scanning)).
- Sustained / write-heavy load beyond the read-API baseline in
  [Load test](#load-test).

CI (`.github/workflows/ci.yml`, on push/PR, Python 3.12): installs
`backend/requirements.txt` + `pytest`/`httpx`/`ruff`, runs
`python -m compileall backend`, `ruff check backend/tests`, the PII guard,
then `pytest backend/tests -q`.

**Test dependencies the coordinator must add to `requirements.txt`:**
`pytest` and `httpx` (test-only). `slowapi` was also missing, but the
rate-limit workstream has since added `slowapi==0.1.9` to
`requirements.txt` itself — the app now imports from a clean install.

## Milestone-weighted progress

Team progress is calculated from **approved milestone weights**, not
from task progress (PRD §8.3 / FR-PROG-08):

```
progress = round(100 * sum(weights of approved milestones) / sum(all milestone weights))
```

Weights come from `store.milestones` (M1–M4: 15/25/30/30 by default,
editable via `PUT /milestones`). A milestone counts only once it has
been reviewed for that team via
`POST /api/v1/milestones/{milestone_id}/review`
(`{teamId, decision: "approve" | "reject" | "request_changes", comment}`).
Reviewers: the team's mentor (own teams only), the department head of
the team's department, or an admin. Review state is stored per team in
`team["milestoneReviews"][milestoneId] = {status, by, at, comment}`
(`status`: `approved` / `rejected` / `changes_requested` / `pending`);
every review is audit-logged and recomputes the team's progress.

**Migration choice:** tasks may link to a milestone via an optional
`milestoneId` (nullable; all pre-existing tasks keep `milestoneId:
null`), but task-level `progress` no longer feeds team progress at
all — the old mean-of-task-progress calculation directly violated
§8.3 ("no arbitrary manual %"). Tasks without a `milestoneId` keep
their per-task `progress` field for display, but contribute nothing
to the team figure; a team with no approved milestones is 0% until a
milestone is approved. Task review (`POST /tasks/{id}/review`) is
unchanged and still works per task.

**At-risk flagging (PRD §11.3 / FR-PROG-07)** is computed on read,
never stored: `GET /teams`, `GET /teams/{id}`, `/bootstrap`, and
`GET /overview` attach `atRisk: bool` + `atRiskReasons: string[]`
(`/overview` returns `at_risk_teams` as a list of `{teamId, reasons}`
plus `at_risk_count`). A team is at risk when any of these hold:

1. an overdue task (due date before today, not Completed);
2. no progress update within the threshold — the latest timestamped
   task-history entry is older than the threshold (teams with no
   tasks are skipped);
3. an unresolved High/Critical-priority ticket (Open / In progress /
   Escalated);
4. a task in "Pending review" older than the threshold;
5. an incomplete submission (Missing / Changes requested) with no
   submission update within the threshold.

Thresholds come from config: `at_risk_no_update_days` (default 7)
and `at_risk_submission_deadline_days` (default 7), read with
`getattr` fallbacks so the code works with or without them set.

**Links (FR-TEAM-06/07):** teams are created with empty `whatsapp`
and `github` links — the old fabricated `Demo…` / `rvce-mdcp/…`
placeholders are gone. Real links are recorded via
`PATCH /api/v1/teams/{id}` and validated by the shared helpers in
`backend/app/services/validation.py` (`validate_github_url`,
`validate_whatsapp_url`: https scheme + `github.com` /
`chat.whatsapp.com` host required). The submissions router imports
the same helpers for submission URLs.

## Logging / monitoring — remaining work

Request logging exists (one JSON line per request, see
[Logs](#logs)). **Sentry error tracking is now wired in
(`app/monitoring.py`):** set `SENTRY_DSN` and install `sentry-sdk`
(it is an optional dependency in `requirements.txt`) and uncaught
exceptions are reported; with no DSN set (the default) it is a no-op
and the app starts exactly as before. There is still **no structured
application logging framework** (structlog), **no metrics**, and **no
uptime monitoring** beyond Render's `/health` check.

## What is still missing

- Dependency updates / Dependabot / `pip-audit`; pinned deps are mid-2024.
- `render.yaml` is backend-only (frontend served via `StaticFiles`); no
  separate static site / CDN, no staging environment.
- No pagination/search on several list endpoints beyond what the
  state-machine workstream added for tasks/tickets/students.

Done in the full-features pass (2026-12-09, branch `full-features`):
per-entity persistence + Alembic migrations (see
[Persistence](#persistence)); Admin Users UI in the frontend, with
sign-in help (`GET /api/v1/auth/signin-help`) and an Admin Users page
note making clear the admin signs in with the username `admin`, not an
email; Playwright UI tests + E2E role journeys; SMTP email password
reset; ClamAV wiring; in-app reminders; GitHub repo verification;
ticket SLA + mentor workload reports; `.xlsx` import; SSE live refresh
+ optional Sentry; purge precision fix (whole-entry fingerprints).
