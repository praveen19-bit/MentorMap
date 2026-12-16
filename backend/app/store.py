"""Persistent data store for MDCP backed by SQLAlchemy (SQLite locally, PostgreSQL in production).

The store keeps the whole workspace in memory and persists it into
per-entity tables via ``db.save_state`` / ``db.load_state`` (see
README "Persistence"). The old single-JSON-blob row (``mdcp_state``)
is read-only now: ``load_state`` auto-migrates it into the tables on
first read against an old database.
"""
from __future__ import annotations

import hashlib
import json
import os
import secrets
import threading
from datetime import date, datetime, timezone
from typing import Any, Iterable, Optional

from .config import settings
from .db import load_state, save_state

# Audit-log retention: the log lives in its own table now (see db.py),
# but it is still bounded — an unbounded log grows every persisted
# state. Cap at 5000 entries (newest kept) — raised from 500 for PRD
# FR-ADM-06 (admin actions must be retained, not silently dropped
# after a few hundred entries).
AUDIT_LOG_MAX_ENTRIES = 5000


def utc_now_iso() -> str:
    """Current UTC time as an ISO-8601 string (PRD §8: timestamps stored UTC)."""
    return datetime.now(timezone.utc).isoformat()


def history_entry(text: str, by: str | None = None) -> dict[str, Any]:
    """One timestamped history/timeline entry: ``{text, at, by?}``.

    Replaces the old plain-string entries (and the hardcoded ``"Just
    now"`` reviewer timestamps) — FR-PROG-05 / FR-TKT-02/08.
    """
    entry: dict[str, Any] = {"text": text, "at": utc_now_iso()}
    if by:
        entry["by"] = by
    return entry


def normalize_history_entry(entry: Any) -> dict[str, Any]:
    """Normalise one history/timeline entry to object form.

    Legacy plain-string entries (written before timestamped history
    existed) become ``{text, at: null}`` — never crash on read.
    """
    if isinstance(entry, str):
        return {"text": entry, "at": None}
    if isinstance(entry, dict):
        out: dict[str, Any] = {"text": str(entry.get("text", "")), "at": entry.get("at")}
        if entry.get("by") is not None:
            out["by"] = entry["by"]
        return out
    return {"text": str(entry), "at": None}


def normalize_history(entries: Any) -> list[dict[str, Any]]:
    """Normalise a history/timeline list to timestamped objects."""
    if not isinstance(entries, list):
        return []
    return [normalize_history_entry(e) for e in entries]


def _parse_iso(value: Any) -> datetime | None:
    """Parse an ISO-8601 timestamp (with or without ``Z``); None if unparseable."""
    if not isinstance(value, str) or not value.strip():
        return None
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = datetime.combine(parsed.date(), parsed.time(), tzinfo=timezone.utc)
    return parsed


def public_task(task: dict[str, Any]) -> dict[str, Any]:
    """Copy of a task safe to return from a getter: history normalised."""
    return {**task, "history": normalize_history(task.get("history", []))}


def public_ticket(ticket: dict[str, Any]) -> dict[str, Any]:
    """Copy of a ticket safe to return from a getter: timeline normalised."""
    return {**ticket, "timeline": normalize_history(ticket.get("timeline", []))}


# -- at-risk flagging (PRD §11.3, FR-PROG-07) ---------------------------------
# At-risk is COMPUTED on read, never stored: the old code only ever
# counted a stored team status string ("At risk") that nothing ever set.
# Thresholds come from config (settings.at_risk_no_update_days /
# settings.at_risk_submission_deadline_days, both default 7) and are read
# with getattr so this works before the config worker lands them.

_AT_RISK_OPEN_TICKET_STATUSES = ("Open", "In progress", "Escalated")
_AT_RISK_HIGH_PRIORITIES = ("high", "critical")


def compute_at_risk(
    team: dict[str, Any],
    store: DataStore,
    team_tasks: list[dict[str, Any]] | None = None,
    team_tickets: list[dict[str, Any]] | None = None,
) -> tuple[bool, list[str]]:
    """Evaluate the five PRD §11.3 at-risk conditions for one team.

    Returns ``(is_at_risk, reasons)``. ``reasons`` is a list of short
    human-readable strings (one per triggered condition, with detail).
    """
    team_id = team["id"]
    reasons: list[str] = []
    now = datetime.now(timezone.utc)
    no_update_days = int(getattr(settings, "at_risk_no_update_days", 7) or 7)
    submission_days = int(getattr(settings, "at_risk_submission_deadline_days", 7) or 7)

    if team_tasks is None:
        team_tasks = [t for t in store.tasks if t.get("teamId") == team_id]
    if team_tickets is None:
        team_tickets = [t for t in store.tickets if t.get("teamId") == team_id]

    # (a) Any overdue task: due date before today, not Completed.
    today = date.today()
    overdue = []
    for task in team_tasks:
        due_raw = str(task.get("due") or "").strip()
        try:
            due = date.fromisoformat(due_raw)
        except ValueError:
            continue
        if due < today and task.get("status") != "Completed":
            overdue.append(task["id"])
    if overdue:
        reasons.append(f"Overdue task(s): {', '.join(overdue)}")

    # (b) No progress update within the threshold. The latest
    # timestamped task-history entry is the last update; a team with
    # tasks but no timestamped update on record counts as stale.
    # Teams with no tasks at all are skipped.
    if team_tasks:
        latest: datetime | None = None
        for task in team_tasks:
            for entry in normalize_history(task.get("history", [])):
                at = _parse_iso(entry.get("at"))
                if at is not None and (latest is None or at > latest):
                    latest = at
        if latest is None:
            reasons.append("No timestamped progress update recorded")
        elif (now - latest).days >= no_update_days:
            reasons.append(
                f"No progress update in {(now - latest).days} days "
                f"(last {latest.date().isoformat()}, threshold {no_update_days}d)"
            )

    # (c) Unresolved High/Critical-priority ticket.
    high_open = [
        t["id"]
        for t in team_tickets
        if str(t.get("priority", "")).strip().lower() in _AT_RISK_HIGH_PRIORITIES
        and t.get("status") in _AT_RISK_OPEN_TICKET_STATUSES
    ]
    if high_open:
        reasons.append(f"Unresolved high-priority ticket(s): {', '.join(high_open)}")

    # (d) A task in "Pending review" older than the threshold. Age is
    # the task's latest timestamped history entry (the update that put
    # it into review); no timestamp means the wait cannot be shown to
    # be recent, so it counts as stale.
    stale_review = []
    for task in team_tasks:
        if task.get("status") != "Pending review":
            continue
        latest = None
        for entry in normalize_history(task.get("history", [])):
            at = _parse_iso(entry.get("at"))
            if at is not None and (latest is None or at > latest):
                latest = at
        if latest is None or (now - latest).days >= no_update_days:
            stale_review.append(task["id"])
    if stale_review:
        reasons.append(f"Task(s) awaiting review for over {no_update_days}d: {', '.join(stale_review)}")

    # (e) Incomplete submission (Missing / Changes requested) with no
    # submission update within the threshold. The submission dict may
    # carry "updatedAt"/"submittedAt" (added by the submissions work);
    # with no timestamp on record the submission counts as stale.
    submission = team.get("submission") or {}
    sub_status = str(submission.get("status") or "")
    if sub_status in ("Missing", "Changes requested"):
        updated = _parse_iso(submission.get("updatedAt")) or _parse_iso(submission.get("submittedAt"))
        if updated is None:
            reasons.append(f"Submission '{sub_status}' with no recorded update")
        elif (now - updated).days >= submission_days:
            reasons.append(
                f"Submission '{sub_status}' not updated in {(now - updated).days}d "
                f"(threshold {submission_days}d)"
            )

    return (len(reasons) > 0, reasons)


def annotate_at_risk(team: dict[str, Any]) -> dict[str, Any]:
    """Copy of a team dict with computed ``atRisk`` / ``atRiskReasons``.

    Uses the module-global store; the computed fields are attached on
    read only and are never persisted back into the stored team dict.
    """
    is_risk, reasons = compute_at_risk(team, store)
    return {**team, "atRisk": is_risk, "atRiskReasons": reasons}


def group_team_records(
    tasks: Iterable[dict[str, Any]],
    tickets: Iterable[dict[str, Any]],
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, list[dict[str, Any]]]]:
    """Group tasks and tickets by teamId once so batch operations stay O(N)."""
    tasks_by_team: dict[str, list[dict[str, Any]]] = {}
    for task in tasks:
        tid = task.get("teamId")
        if tid:
            tasks_by_team.setdefault(tid, []).append(task)
    tickets_by_team: dict[str, list[dict[str, Any]]] = {}
    for tck in tickets:
        tid = tck.get("teamId")
        if tid:
            tickets_by_team.setdefault(tid, []).append(tck)
    return tasks_by_team, tickets_by_team


def annotate_teams_at_risk(teams: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Batch-annotate many teams with computed ``atRisk`` / ``atRiskReasons`` in O(N)."""
    tasks_by_team, tickets_by_team = group_team_records(store.tasks, store.tickets)
    out: list[dict[str, Any]] = []
    for team in teams:
        tid = team["id"]
        is_risk, reasons = compute_at_risk(
            team,
            store,
            team_tasks=tasks_by_team.get(tid, []),
            team_tickets=tickets_by_team.get(tid, []),
        )
        out.append({**team, "atRisk": is_risk, "atRiskReasons": reasons})
    return out


def _seed_hash(password: str) -> str:
    salt = os.urandom(16).hex()
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000).hex()
    return f"{salt}${dk}"


def next_id(prefix: str, existing_ids: Iterable[str]) -> str:
    """Generate a unique ID: ``<prefix>-<counter>-<4 hex chars>``.

    The counter starts above the current collection size and the short
    random suffix makes collisions (e.g. after a reset, or two concurrent
    creates) near-impossible; the loop guarantees uniqueness against
    ``existing_ids``. Existing IDs are never changed.
    """
    existing = set(existing_ids)
    counter = len(existing) + 1
    while True:
        candidate = f"{prefix}-{counter}-{secrets.token_hex(2)}"
        if candidate not in existing:
            return candidate
        counter += 1


def paginate(items: list[dict[str, Any]], page: int = 1, page_size: int = 20) -> dict[str, Any]:
    """Slice ``items`` into the standard list shape.

    ``{items, total, page, page_size}`` — ``total`` is the filtered count
    before slicing, ``page_size`` is clamped to 1..100.
    """
    page = max(1, int(page or 1))
    page_size = min(100, max(1, int(page_size or 20)))
    total = len(items)
    start = (page - 1) * page_size
    return {"items": items[start : start + page_size], "total": total, "page": page, "page_size": page_size}


def apply_search(items: list[dict[str, Any]], q: str, fields: list[str]) -> list[dict[str, Any]]:
    """Case-insensitive substring search of ``q`` across ``fields``."""
    if not q or not q.strip():
        return items
    ql = q.strip().lower()
    return [it for it in items if ql in " ".join(str(it.get(f, "")) for f in fields).lower()]


class DataStore:
    """Thread-safe repository holding all MDCP entities and syncing to SQLAlchemy."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.reset(persist=False)
        self.load_from_db()

    def reset(self, persist: bool = True) -> None:
        # Hash of the last state written to the DB (see save_to_db); None
        # means "unknown — next save must write". Reset on every reset() so
        # a fresh in-memory seed is never mistaken for already-persisted.
        self._last_saved_hash: Optional[str] = None
        self._saved_section_hashes: dict[str, str] = {}
        self.settings: dict[str, Any] = {
            "allowedTypes": "jpg,jpeg,png,pdf,xlsx,csv,apk,aab",
            "maxUploadMb": 10,
            "teamSize": 4,
            "allowSelfReg": False,
        }
        self.milestones: list[dict[str, Any]] = [
            {"id": "M1", "name": "Problem & Wireframes", "weight": 15},
            {"id": "M2", "name": "Core UI & Navigation", "weight": 25},
            {"id": "M3", "name": "Backend & APIs", "weight": 30},
            {"id": "M4", "name": "Testing, APK & Demo", "weight": 30},
        ]
        # No demo data here. reset() starts from EMPTY collections
        # (only the settings + milestones defaults above survive). The
        # demo dataset used to live here and leaked into the production
        # Neon database on every old startup; it now lives in
        # backend/scripts/seed_demo.py and is loaded only for local dev /
        # tests — never in production (see load_from_db).
        self.departments: list[dict[str, Any]] = []
        self.mentors: list[dict[str, Any]] = []
        self.problems: list[dict[str, Any]] = []
        self.students: list[dict[str, Any]] = []
        self.teams: list[dict[str, Any]] = []
        self.tasks: list[dict[str, Any]] = []
        self.tickets: list[dict[str, Any]] = []
        self.resources: list[dict[str, Any]] = []
        self.announcements: list[dict[str, Any]] = []
        self.notifications: list[dict[str, Any]] = []
        self.audit_logs: list[dict[str, Any]] = []
        self.revoked_refresh_jtis: set[str] = set()
        self.import_batches: dict[str, list[dict[str, Any]]] = {}
        self.uploads: list[dict[str, Any]] = []
        # Password-reset tokens, keyed by SHA-256(token). Reset by
        # reset() like every other collection; see
        # services/reset_tokens.py.
        self.password_reset_tokens: dict[str, dict[str, Any]] = {}
        self.users_by_id: dict[str, dict[str, Any]] = {}
        self.users_by_email: dict[str, dict[str, Any]] = {}
        if persist:
            self.save_to_db()

    def _export_state(self) -> dict[str, Any]:
        return {
            "settings": self.settings,
            "milestones": self.milestones,
            "departments": self.departments,
            "mentors": self.mentors,
            "problems": self.problems,
            "students": self.students,
            "teams": self.teams,
            "tasks": self.tasks,
            "tickets": self.tickets,
            "resources": self.resources,
            "announcements": self.announcements,
            "notifications": self.notifications,
            "audit_logs": self.audit_logs,
            "revoked_refresh_jtis": sorted(self.revoked_refresh_jtis),
            "import_batches": self.import_batches,
            "uploads": self.uploads,
            "users": list(self.users_by_id.values()),
            # Single-use password-reset tokens, keyed by SHA-256 of the
            # token (the raw token is never stored). See
            # services/reset_tokens.py.
            "password_reset_tokens": self.password_reset_tokens,
        }

    def _apply_state(self, data: dict[str, Any]) -> None:
        for key in (
            "settings",
            "milestones",
            "departments",
            "mentors",
            "problems",
            "students",
            "teams",
            "tasks",
            "tickets",
            "resources",
            "announcements",
            "notifications",
            "audit_logs",
            "import_batches",
            "uploads",
            "password_reset_tokens",
        ):
            if key in data:
                setattr(self, key, data[key])
        if "revoked_refresh_jtis" in data:
            self.revoked_refresh_jtis = set(data["revoked_refresh_jtis"])
        if "users" in data:
            users = data["users"]
            self.users_by_id = {u["id"]: u for u in users}
            self.users_by_email = {u["email"]: u for u in users}

    def load_from_db(self) -> None:
        with self._lock:
            saved = load_state()  # per-entity tables; auto-migrates a
            # legacy mdcp_state blob on first read (db.load_state).
            # Seed ONLY on a genuinely fresh database (no saved state at all).
            # The old check looked for a user with email "admin", which
            # the demo seed never had, so a restart re-ran the CSV import
            # and wiped tasks/tickets (import sets tasks=[] / tickets=[])
            # and reset users/passwords.
            if saved is None:
                # Production gate (audit P0-1/P0-3): the demo seed and the
                # college CSV import NEVER run on a fresh production DB.
                # A fresh prod DB starts empty; the only account created
                # is the first admin, and only from ADMIN_EMAIL /
                # ADMIN_INITIAL_PASSWORD env vars (Render secrets).
                if settings.environment == "production":
                    self._init_empty_production()
                    return
                from pathlib import Path
                csv_path = Path(__file__).resolve().parents[1] / "data" / "college_projects.csv"
                if csv_path.is_file():
                    from scripts.import_college_csv import main as seed_csv
                    seed_csv(self)
                    return
                # No CSV in the repo any more: local dev / tests start
                # from the demo fixture (scripts/seed_demo.py). Production
                # never reaches this branch (see the gate above).
                from scripts.seed_demo import main as seed_demo
                seed_demo(self)
                return
            else:
                self._apply_state(saved)
                state = self._export_state()
                self._saved_section_hashes = self._compute_section_hashes(state)
                self._last_saved_hash = self._section_map_hash(self._saved_section_hashes)

    def _init_empty_production(self) -> None:
        """Initialise a fresh production database with NO demo data.

        All collections are emptied; settings/milestones keep their
        defaults. If ADMIN_EMAIL + ADMIN_INITIAL_PASSWORD are set, a
        single admin account is created with must_change_password=True.
        Otherwise the DB has no users — set the env vars and restart.
        The temporary password is never logged.
        """
        for key in (
            "departments", "mentors", "problems", "students", "teams",
            "tasks", "tickets", "resources", "announcements",
            "notifications", "audit_logs", "import_batches", "uploads",
        ):
            setattr(self, key, [])
        self.password_reset_tokens = {}
        self.users_by_id = {}
        self.users_by_email = {}
        self.revoked_refresh_jtis = set()
        email = (settings.admin_email or "").strip()
        password = settings.admin_initial_password or ""
        if email and password:
            if len(password) < 12:
                raise ValueError("ADMIN_INITIAL_PASSWORD must be at least 12 characters")
            user = {
                "id": "ADM-01",
                "name": "Administrator",
                "email": email,
                "role": "admin",
                "dept": "All",
                "must_change_password": True,
                "is_active": True,
                "current_password": password,
                "password_hash": _seed_hash(password),
            }
            self.users_by_id[user["id"]] = user
            self.users_by_email[user["email"]] = user
        save_state(self._export_state())
        state = self._export_state()
        self._saved_section_hashes = self._compute_section_hashes(state)
        self._last_saved_hash = self._section_map_hash(self._saved_section_hashes)

    @staticmethod
    def _compute_section_hashes(state: dict[str, Any]) -> dict[str, str]:
        return {
            key: hashlib.blake2b(
                json.dumps(val, sort_keys=True, ensure_ascii=False, default=str).encode("utf-8"),
                digest_size=16,
            ).hexdigest()
            for key, val in state.items()
        }

    @staticmethod
    def _section_map_hash(hashes: dict[str, str]) -> str:
        joined = "|".join(f"{k}:{hashes[k]}" for k in sorted(hashes))
        return hashlib.blake2b(joined.encode("utf-8"), digest_size=16).hexdigest()

    def _state_hash(self) -> str:
        """Deterministic hash of the exported state (for change detection)."""
        return self._section_map_hash(self._compute_section_hashes(self._export_state()))

    def save_to_db(self) -> None:
        """Persist only the changed per-entity tables, skipping no-op writes."""
        with self._lock:
            state = self._export_state()
            new_hashes = self._compute_section_hashes(state)
            if not self._saved_section_hashes or self._last_saved_hash is None:
                save_state(state)
                self._saved_section_hashes = new_hashes
                self._last_saved_hash = self._section_map_hash(new_hashes)
                return
            changed = {
                k for k, h in new_hashes.items() if h != self._saved_section_hashes.get(k)
            }
            if not changed:
                return
            db_tables = changed - {"password_reset_tokens"}
            if db_tables:
                save_state(state, only_tables=db_tables)
            self._saved_section_hashes = new_hashes
            self._last_saved_hash = self._section_map_hash(new_hashes)

    def save_partial(self) -> bool:
        """Alias for save_to_db() that reports whether a write happened.

        Returns True if the state changed and was written, False if the
        write was skipped because the state was unchanged. There is no
        true partial-row write — a "partial" save here means "write only
        if changed" (the whole state is still written as one
        transaction; see ``db.write_state``).
        """
        before = self._last_saved_hash
        self.save_to_db()
        return self._last_saved_hash != before

    def get_student(self, student_id: str) -> Optional[dict[str, Any]]:
        return next((s for s in self.students if s["id"] == student_id), None)

    def get_team(self, team_id: str) -> Optional[dict[str, Any]]:
        return next((t for t in self.teams if t["id"] == team_id), None)

    def get_task(self, task_id: str) -> Optional[dict[str, Any]]:
        return next((t for t in self.tasks if t["id"] == task_id), None)

    def get_ticket(self, ticket_id: str) -> Optional[dict[str, Any]]:
        return next((t for t in self.tickets if t["id"] == ticket_id), None)

    def log_audit(
        self,
        actor: str,
        action: str,
        entity: str,
        summary: str,
        dept: str | None = None,
    ) -> None:
        """Append an audit entry (newest first), capped at AUDIT_LOG_MAX_ENTRIES.

        ``dept`` records the actor's department when known (FR-ADM-06);
        when omitted it is looked up from the actor's user row, and stays
        ``None`` when the actor has no department on record.
        """
        if dept is None:
            user = self.find_user_by_name(actor)
            if user is not None and user.get("dept"):
                dept = user["dept"]
        self.audit_logs.insert(
            0,
            {
                "at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M"),
                "actor": actor,
                "action": action,
                "entity": entity,
                "summary": summary,
                "dept": dept,
            },
        )
        # Cap the log: newest entries are at index 0, so drop the oldest
        # tail beyond AUDIT_LOG_MAX_ENTRIES (audit §4.13 — unbounded log).
        del self.audit_logs[AUDIT_LOG_MAX_ENTRIES:]

    # -- helpers added 2026-12-09 (audit §1 / P0-7, P0-8, P1) -------------

    def find_user_by_email(self, email: str) -> Optional[dict[str, Any]]:
        """Case-insensitive lookup in users_by_email (keys are stored as-is)."""
        key = (email or "").strip().lower()
        for k, u in self.users_by_email.items():
            if k.strip().lower() == key:
                return u
        return None

    def find_user_by_name(self, name: str) -> Optional[dict[str, Any]]:
        for u in self.users_by_id.values():
            if u.get("name") == name:
                return u
        return None

    def ensure_user_account(
        self, user_id: str, name: str, email: str, role: str, dept: str = ""
    ) -> tuple[dict[str, Any], Optional[str]]:
        """Create a login account, or reuse the existing one for ``email``.

        Returns ``(user, temp_password)``. A newly created user gets its
        initial temporary password — the full name for students, mentors,
        and department heads, a random password (``secrets.token_urlsafe``)
        for admins — plus ``must_change_password=True`` and ``is_active=True``.
        If a user with that email already exists it is reused as-is and its
        password is NOT overwritten; ``temp_password`` is then ``None``.
        The caller must return the temp password ONLY in the admin-only
        response and must never log it. Callers that need an id/email
        mismatch to be an error (e.g. student creation) must check that
        before calling this.
        """
        email = (email or "").strip()
        existing = self.find_user_by_email(email)
        if existing is not None:
            return existing, None
        if role in ("student", "mentor", "department_head"):
            issued = (name or "").strip() or user_id
        else:
            issued = secrets.token_urlsafe(12)
        user = {
            "id": user_id,
            "name": name,
            "email": email,
            "role": role,
            "dept": dept or "",
            "must_change_password": True,
            "is_active": True,
            "current_password": issued,
            "password_hash": _seed_hash(issued),
        }
        self.users_by_id[user_id] = user
        self.users_by_email[email] = user
        return user, issued

    def change_user_email(self, user_id: str, new_email: str) -> Optional[dict[str, Any]]:
        """Move a user's email, keeping users_by_email in sync.

        Returns the user, or ``None`` if no user row exists for ``user_id``
        (legacy student without a login account — caller updates the
        student record only). Uniqueness must be checked by the caller
        before calling this (409 if the address belongs to another user).
        """
        user = self.users_by_id.get(user_id)
        if user is None:
            return None
        old_email = user.get("email", "")
        new_email = (new_email or "").strip()
        if old_email != new_email:
            self.users_by_email.pop(old_email, None)
            # Also drop any case-variant key pointing at this user.
            for k in [k for k, u in self.users_by_email.items() if u is user]:
                del self.users_by_email[k]
            user["email"] = new_email
            self.users_by_email[new_email] = user
        return user

    def add_notification(self, target: str | list[str], text: str) -> list[dict[str, Any]]:
        """Create unread notification(s).

        ``target`` is a user id, ``"all"`` (everyone — stored once with
        userId ``"all"``, matching the existing list-endpoint filter), or a
        role name (``"admin"`` / ``"mentor"`` / ``"department_head"`` /
        ``"student"`` — one notification per user with that role). A list
        of user ids creates one notification per id. All are ``unread=True``.
        """
        if isinstance(target, str):
            targets: list[str] = [target]
        else:
            targets = list(target)
        user_ids: list[str] = []
        for t in targets:
            if t == "all":
                user_ids.append("all")
            elif t in ("admin", "mentor", "department_head", "student"):
                user_ids.extend(u["id"] for u in self.users_by_id.values() if u.get("role") == t)
            else:
                user_ids.append(t)
        created: list[dict[str, Any]] = []
        for uid in user_ids:
            note = {
                "id": next_id("N", {n["id"] for n in self.notifications}),
                "userId": uid,
                "text": text,
                "time": "Just now",
                "unread": True,
            }
            self.notifications.insert(0, note)
            created.append(note)
        return created

    def compute_overdue(self, tasks: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Mark tasks Overdue in place, from ISO due dates (YYYY-MM-DD).

        A task is Overdue only if its due date parses as ISO, is before
        today (UTC), and its status is not ``Completed`` / ``Pending
        review``. A task still marked Overdue whose due date is today or
        later (and progress < 100) reverts to ``In progress``. Unparseable
        due strings (e.g. ``"Dec 9"``) are left untouched. No background
        job: callers invoke this on the list path (GET /tasks does).
        """
        today = date.today()
        for task in tasks:
            due_raw = str(task.get("due") or "").strip()
            try:
                due = date.fromisoformat(due_raw)
            except ValueError:
                continue
            status_now = task.get("status")
            if due < today and status_now not in ("Completed", "Pending review"):
                task["status"] = "Overdue"
            elif due >= today and status_now == "Overdue" and int(task.get("progress") or 0) < 100:
                task["status"] = "In progress"
        return tasks

    def recompute_team_progress(self, team_id: str) -> Optional[int]:
        """Set a team's progress from APPROVED milestone weights (FR-PROG-08, §8.3).

        ``progress = round(100 * sum(weights of approved milestones)
        / sum(all milestone weights))``, using the weights in
        ``store.milestones`` and the per-team review state in
        ``team["milestoneReviews"]`` (``{milestoneId: {status, by, at,
        comment}}``). A milestone counts only when its review status is
        ``"approved"``.

        Migration choice: tasks carry an optional ``milestoneId`` but
        task-level progress does NOT feed team progress any more — the
        old mean-of-task-progress calculation directly violated PRD §8.3
        ("no arbitrary manual %"). Tasks without a ``milestoneId`` (all
        pre-existing tasks) keep their per-task ``progress`` field for
        display, but contribute nothing to the team figure; a team with
        no approved milestones is 0% until a milestone is approved.
        """
        team = self.get_team(team_id)
        if team is None:
            return None
        total_weight = sum(int(m.get("weight") or 0) for m in self.milestones)
        if total_weight <= 0:
            return team.get("progress")
        reviews = team.get("milestoneReviews") or {}
        approved_weight = sum(
            int(m.get("weight") or 0)
            for m in self.milestones
            if (reviews.get(m["id"]) or {}).get("status") == "approved"
        )
        team["progress"] = round(100 * approved_weight / total_weight)
        return team["progress"]

    def recompute_mentor_assigned_teams(self, mentor_id: str) -> int | None:
        """Refresh a mentor's stored ``assignedTeams`` count from the teams table.

        The stored count used to go stale (it was only ever set by the
        CSV import); recompute it whenever a team's mentor changes.
        Returns the count, or ``None`` if no such mentor exists.
        """
        mentor = next((m for m in self.mentors if m["id"] == mentor_id), None)
        if mentor is None:
            return None
        mentor["assignedTeams"] = len([t for t in self.teams if t.get("mentorId") == mentor_id])
        return mentor["assignedTeams"]

    def recompute_mentor_open_tickets(self, mentor_ref: str) -> Optional[int]:
        """Refresh a mentor's ``openTickets`` count (best effort).

        ``mentor_ref`` is a mentor id or name; tickets store the assignee
        as a display name, so the count matches ``assignedTo`` against the
        mentor's name and counts statuses Open / In progress / Escalated.
        Returns the count, or ``None`` if no such mentor exists.
        """
        mentor = next(
            (m for m in self.mentors if m["id"] == mentor_ref or m.get("name") == mentor_ref),
            None,
        )
        if mentor is None:
            return None
        count = len(
            [
                t
                for t in self.tickets
                if t.get("assignedTo") == mentor.get("name")
                and t.get("status") in ("Open", "In progress", "Escalated")
            ]
        )
        mentor["openTickets"] = count
        return count


store = DataStore()

