# MDCP: project rules for the coding agent

## What we are building
Mobile Development Coordination Portal (MDCP): one web app for 1,000+ students in about 250 teams of four, with mentors, department heads and an admin/coordinator. Source of truth: `docs/PRD.pdf`. UI reference: `docs/design/mdcp-ui.html` (a clickable prototype with fake data).

Core principle from the PRD: every workflow persists through authenticated backend APIs, permissions are enforced on the server, and important changes leave a visible history.

## Locked decisions (do not change without asking me)
- Web only. No Flutter or Android client. Students use the same web app on phones (responsive, installable PWA).
- Four roles: student, mentor, department_head (separate role, scoped to its departments), admin.
- Accounts are created by admin (single form) or bulk CSV/XLSX import. Self-registration exists behind a setting `allow_self_registration`, default OFF. Ignore the Sign up button in the prototype.
- Team size is a setting, default 4. Exceptions beyond it need an admin override that is recorded.
- Mentor capacity is NOT a hard limit. Show workload instead.
- Notifications: in-app only for the MVP. No push. Email only for account setup and password reset.
- Progress model: common weighted milestones for all teams. Weights are configurable and must total 100.
- WhatsApp is a stored external group link only. Never read WhatsApp messages.
- GitHub is a stored, validated URL only. No GitHub API in the MVP.
- Department heads: read access to their departments. Flags `can_manage_students` and `can_manage_teams` on the department head record, default false, control the PRD "Optional" rows.
- Mentors: flag `can_manage_resources`, default false. Mentors cannot create tickets by default.

## Stack
- Frontend: React + TypeScript + Vite, Tailwind CSS, shadcn/ui, React Router, TanStack Query, TanStack Table, React Hook Form + Zod, Recharts, vite-plugin-pwa.
- Backend: Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic, argon2-cffi, PyJWT, slowapi, openpyxl, boto3 (S3-compatible storage), httpx.
- Database: PostgreSQL. Local development uses Docker Compose Postgres. Production uses Neon (free plan).
- Files: S3-compatible object storage behind a `StorageBackend` interface. Local dev implementation writes to a Docker volume; production implementation uses Neon Object Storage.
- Email: `EmailBackend` interface. Dev implementation prints to the console; production implementation uses Brevo.
- Tests: pytest, Vitest, Playwright, k6. CI: GitHub Actions.
- Hosting target: Cloudflare Pages (frontend), Render free web service (API), Neon (database).

## Repository layout
```
mdcp/
  AGENTS.md
  docs/            PRD.pdf, PLAN.md, API.md, ERD.md, design/mdcp-ui.html
  frontend/src/    app/ (routes, layouts, guards) features/ components/ lib/
  backend/app/     core/ models/ schemas/ routers/ main.py
  backend/migrations/  backend/tests/  backend/scripts/ (seed, backup)
  e2e/             Playwright
  docker-compose.yml  render.yaml  .env.example  .github/workflows/
```

## Roles and permissions (server-enforced; hiding buttons is not enough)
| Capability | Student | Mentor | Dept head | Admin |
|---|---|---|---|---|
| View own profile | yes | yes | yes | yes |
| View team | own | assigned | department | all |
| View students | no | assigned teams | department | all |
| Create/edit students | no | no | only if flag | yes |
| Create teams, allocate mentors | no | no | only if flag | yes |
| Submit progress updates | yes | yes | yes | yes |
| Review milestones | no | assigned teams | department | all |
| Create tickets | yes | no | no | yes |
| View tickets | own team | assigned teams | department | all |
| Manage resources | no | only if flag | only if flag | yes |
| View analytics | no | assigned teams | department | all |
Elevation (for example a department head who is also an admin) uses an explicit role assignment and an audit entry. Never grant global access silently.

## Data model (PostgreSQL; UUID primary keys; timestamps in UTC)
- users: email unique, password_hash, role, is_active, must_change_password, last_login_at.
- refresh_tokens: user_id, token_hash, expires_at, revoked_at.
- departments: name, code unique. department_heads: user_id, department_id, can_manage_students, can_manage_teams.
- students: user_id, student_code unique, name, phone, department_id, year, section.
- mentors: user_id, name, phone, designation, can_manage_resources. mentor_departments: mentor_id, department_id.
- teams: code unique (like T-001), name, department_id, status (not_started, active, at_risk, completed), problem_statement_id, github_url, whatsapp_url.
- team_members: team_id, student_id, role (leader, member), status (active, left), joined_at, left_at. Partial unique indexes: one ACTIVE team per student; one ACTIVE leader per team.
- mentor_assignments: team_id, mentor_id, assigned_at, unassigned_at (history; the current one has unassigned_at null; one current per team).
- problem_statements: title, context, problem, target_users, proposed_solution, expected_outcome, required_features, status (draft, published).
- milestones: name, position, weight (sum must equal 100). Seed: Analysis 10, Design 15, Setup 10, Development 30, Integration 15, Testing 10, Submission 10.
- tasks: team_id, milestone_id nullable, title, description, due_date, status (open, in_progress, submitted, done), created_by. task_assignees: task_id, student_id (one task can have several assignees).
- progress_updates (APPEND-ONLY): team_id, task_id nullable, milestone_id nullable, author_id, text, attachment_id nullable, created_at.
- milestone_reviews (APPEND-ONLY): team_id, milestone_id, reviewer_id, decision (approved, rejected, changes_requested), comment, created_at. The latest review decides the milestone state.
- tickets: code unique (TK-0001), team_id, created_by, category, priority (low, medium, high, critical), title, description, assignee_id, status (open, in_progress, escalated, resolved, closed), resolution_note. ticket_comments: ticket_id, author_id, body. ticket_events (APPEND-ONLY): ticket_id, actor_id, event_type, from_status, to_status, created_at.
- attachments: storage_key, file_name, mime_type, size_bytes, uploader_id, linked_type, linked_id. Files live in object storage, never in the database.
- resources: title, description, category, learning_stage, url nullable, attachment_id nullable, visibility, publisher_id, is_published.
- announcements: title, body, audience_type (all, role, department), audience_value, publisher_id, published_at.
- notifications: user_id, type, message, link, read_at, created_at.
- submissions: team_id, kind (repository, source, apk, aab, documentation, demo), url_or_attachment, version, status (missing, submitted, changes_requested, accepted, rejected), submitted_by, submitted_at. submission_reviews: submission_id, reviewer_id, decision, comment.
- audit_logs: actor_id, action, entity_type, entity_id, summary (JSON), created_at. Written for: logins failed, imports, role changes, team membership and mentor changes, milestone approvals, submission decisions, exports, setting changes.
- settings: key, value (team_size, max_upload_mb, allowed_file_types, allow_self_registration, overdue_days, at_risk_rules).

## Business rules
1. A student has at most one active team. A team has exactly one leader and at most `team_size` active members unless an admin override is recorded.
2. An active team needs one current mentor and a published problem statement before it can reach the Development milestone.
3. Progress % = sum of weights of milestones whose latest review is `approved`, divided by the total weight, times 100. Nobody can type a percentage.
4. Progress updates and ticket events are append-only. Corrections are new rows.
5. Ticket transitions, with who may do them:
   - Open to In Progress: mentor (or admin)
   - Open or In Progress to Escalated: mentor
   - In Progress to Resolved: mentor
   - Escalated to In Progress or Resolved: department head or admin
   - Resolved to Closed: the student who created it (confirming) or an authorized reviewer
   - Resolved to In Progress: the student (reopen)
   Anything else returns HTTP 409. Every change writes a ticket_event.
6. At-risk flag (a prompt for human review, never a judgement of a student): overdue critical tasks, no progress update within `overdue_days`, an unresolved high-priority ticket, or a missing required submission near the deadline.
7. Uploads: allowlist of file types, size limit from settings, content-type sniffing, private storage, short-lived signed download URLs. Deactivated users cannot sign in but their history stays.
8. GitHub URL must match `https://github.com/<owner>/<repo>`. Imports: validate columns, duplicate student codes and emails, invalid values, and return row-level errors; nothing is saved until the admin confirms.

## API
Base path `/api/v1`. JSON errors in one shape: `{"error": {"code": "...", "message": "...", "fields": {...}}}`. All lists paginated (`page`, `page_size`, max 100) and filterable. Groups (see PRD section 10.3): /auth (login, refresh, logout, forgot-password, reset-password, change-password), /me, /students (+/import/preview, /import/commit), /mentors, /departments, /teams (+/members, /mentor, /problem-statement), /problem-statements, /milestones, /tasks, /progress-updates, /milestone-reviews, /tickets (+/comments, /status), /attachments, /resources, /announcements, /notifications, /submissions (+/review), /reports (overview, departments, mentors) and /exports, /audit-logs, /settings, /health (no database access; used by uptime pings because the free API sleeps after idle).
FastAPI generates OpenAPI docs; keep `docs/API.md` in step.

## Screens (match docs/design/mdcp-ui.html: soft light theme, indigo gradient #3347e8, Plus Jakarta Sans, rounded cards, top pill navigation, bento dashboards, bottom navigation on phones)
- Student: login, home, my team, project brief, tasks and progress, resources, tickets (create with image, list, detail, confirm resolved), submissions, notifications, profile and password.
- Mentor: dashboard, my teams, team detail, student detail, task management (several assignees), progress review, ticket queue, resources (if flagged), submission review.
- Department head: overview, teams, mentors and workload, progress, escalated tickets, reports.
- Admin: overview KPIs, students (search, filters, import, edit, deactivate, export), mentors, departments, teams (create, members, leader, mentor, history), problem statements, progress monitoring, ticket administration, resources and announcements, submissions, reports and audit log, settings (team size, upload limits, milestone weights, self-registration).
Every list screen has loading, empty, error and success states, plus keyboard and screen-reader support (WCAG AA contrast, visible focus).

## Security baseline
HTTPS only in production. Argon2 password hashing. Access token 15 minutes; refresh token 7 days, rotated on use, stored hashed, httpOnly + Secure + SameSite=Lax cookie; refresh and logout require a custom header and an allowed Origin. Login rate limits and lockout, with failures audited. Users with `must_change_password` can only reach the change-password endpoint. Validate all input with Pydantic. Parameterised queries only (no string-built SQL). Escape CSV cells that start with = + - @ when exporting. No secrets in Git: everything comes from environment variables, with `.env.example` documenting them. Production data is never used in tests or demos.

## Free-tier constraints
Neon free: small storage and compute allowance, sleeps when idle. Render free API sleeps after about 15 idle minutes. So: keep queries indexed and paginated, avoid chatty polling, cap uploads (default 2 MB), return files by signed URL rather than streaming through the API, and make /health database-free. Check current free-plan limits before deployment.

## Testing and definition of done
A feature is done only when: validation and authorization are implemented; migration reviewed; unit and API tests pass; UI has all four states; docs updated; and the flow is demonstrated end to end. Required tests: permission matrix per role (including cross-role and cross-team requests that must be rejected), one-active-team rule, team size, leader uniqueness, progress calculation, ticket transitions, import validation, auth flows, append-only history, audit entries. Playwright covers one full scenario per role. k6 covers login, lists, search and reports at the agreed concurrency.

## Working rules for you, the agent
- Work on ONE phase at a time. When it is complete, run all tests, summarise what changed and what you could not verify, and STOP.
- Never invent requirements. If something is unclear or conflicts with this file, ask me.
- Small commits with clear messages. Do not commit secrets, real student data or build output.
- Prefer the simplest thing that meets the requirement. No microservices, no extra frameworks.
- Do not claim something works unless you ran it. Report failing tests honestly.