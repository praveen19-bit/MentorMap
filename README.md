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
| `VIRUS_SCAN_ENABLED` | — | `false` (default). Set `true` to scan uploads with ClamAV — see [Virus scanning](#virus-scanning). |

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

## Backup & restore

Backups exist since the PRD backend-admin pass (2026-12-09). The one
remaining architectural item is the per-entity SQLAlchemy migration
above — backups do not replace it; they are the safety net that makes
attempting it survivable.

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
   app's own `app.db.load_state` / `save_state` (same single-row blob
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

The snapshot covers the database blob only. **Upload files are not in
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
an opt-in hook, `scan_upload()`, that shells out to `clamdscan` when
`VIRUS_SCAN_ENABLED=true` (default `false`):

- Disabled (default): documented no-op — the upload proceeds with
  only the allow-list / magic-byte checks.
- Enabled and `clamdscan` available: bytes are written to a temp file
  and scanned. Exit 0 = clean; exit 1 = virus found, upload rejected;
  any other exit code (scanner error) or a scan timeout is logged and
  the upload is allowed — the scanner is optional infrastructure, so
  a broken scanner must not take uploads down (fail open, loudly).
- Enabled but `clamdscan` missing: logged as a warning, upload
  proceeds.

To enable: install ClamAV on the host (`apt install clamav-daemon`,
or the `clamdscan` binary on the Render host) and set
`VIRUS_SCAN_ENABLED=true`. No scanner is bundled with this repo and
no new dependency was added. ClamAV is not installed in the dev
environment, so the scan path itself is untested end-to-end — the
hook's no-op default and fail-open behaviour are what the suite
covers.

## Load test

`backend/load_test.py` (stdlib + `httpx`, no locust) exercises the
common read APIs — `GET /health`, `GET /api/v1/public/stats`, login +
`GET /api/v1/bootstrap`, `GET /api/v1/teams`, `GET /api/v1/students` —
with a configurable number of virtual users and reports per-endpoint
p50/p95 latencies.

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
will behave differently. No sustained-load, write-heavy, or
1,000-user (PRD §9) run has been done yet.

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

Coverage (135 tests):

- auth: reset endpoint gone (404/405); login succeeds / wrong password
  401 / unknown email also 401; unauthenticated requests 401.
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
- at-risk: each of the five §11.3 conditions, configurable thresholds,
  `atRisk`/`atRiskReasons` on `GET /teams`, team detail, bootstrap,
  and `at_risk_teams` on `GET /overview`.
- rate limits / lockout: 5 failed logins per 15 min per IP+email → 429
  (helpers unit-tested, plus end-to-end cases); the lockout is per
  IP+email, normalises email case/whitespace, ignores attempts older
  than the window, and a successful login clears the counter; a
  locked-out account stays locked even with the right password until
  the window clears; unauthenticated reset-password is rejected
  (404/405).

UI smoke test (`frontend/smoke.mjs`, `npm run smoke`): builds the
frontend, serves `dist/` on localhost, and asserts the page loads
(200, app shell, bundle referenced) and the built JS contains the key
view strings (sign-in, admin users, clean-up demo data, backup &
restore) and none of the banned strings (removed demo state-switcher,
`DEMO_MODE`, fabricated demo links). It does **not** run the UI in a
browser — see "still missing" below.

**Still missing:**

- Browser-based UI tests (Playwright or similar): no test renders a
  page, clicks sign-in, or exercises a role journey in a real browser.
  The smoke test above is a build + string check, not a UI test.
- End-to-end role journeys: a scripted student → mentor → HOD → admin
  flow across the live API (submit, review, escalate, export) is not
  automated.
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
[Logs](#logs)), but there is **no structured application logging
framework** (structlog), **no Sentry / error tracking**, **no metrics**,
and **no uptime monitoring** beyond Render's `/health` check. Adding
those is separate work; nothing was invented in `db.py` for it — logging
belongs in `main.py`.

## What is still missing

- Token-based, emailed password reset (with single-use expiring tokens);
  `forgot-password` is an honest stub until then — but admin password
  reset (`POST /admin/users/{id}/reset-password`) and forgot-password
  request logging now exist.
- Full per-entity persistence + Alembic migrations (see
  [Persistence](#persistence)). Backups now exist (see
  [Backup & restore](#backup--restore)); enable PITR/scheduled backups
  in the Neon dashboard as well.
- No email/notifications provider; notifications are created in-app only.
- Admin user management endpoints exist API-only (create/edit/role/
  activate/deactivate/reset-password/delete); there is still no admin
  Users UI in the frontend.
- No pagination/search on several list endpoints beyond what the
  state-machine workstream added for tasks/tickets/students.
- `render.yaml` is backend-only (frontend served via `StaticFiles`); no
  separate static site / CDN, no staging environment.
- Dependency updates / Dependabot / `pip-audit`; pinned deps are mid-2024.
