"""Persistent data store for MDCP backed by SQLAlchemy (SQLite locally, PostgreSQL in production)."""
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

# Audit-log retention: the log lives inside the single JSON blob, so an
# unbounded log grows every persisted row. Cap at 500 entries (newest kept).
AUDIT_LOG_MAX_ENTRIES = 500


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
            saved = load_state()
            # Seed ONLY on a genuinely fresh database (no saved row at all).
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
                self._last_saved_hash = self._state_hash()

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
                "password_hash": _seed_hash(password),
            }
            self.users_by_id[user["id"]] = user
            self.users_by_email[user["email"]] = user
        save_state(self._export_state())
        self._last_saved_hash = self._state_hash()

    def _state_hash(self) -> str:
        """Deterministic hash of the exported state (for change detection)."""
        serialized = json.dumps(self._export_state(), sort_keys=True, ensure_ascii=False, default=str)
        return hashlib.sha256(serialized.encode("utf-8")).hexdigest()

    def save_to_db(self) -> None:
        """Persist the whole state, unless nothing changed since the last write.

        The store is still one JSON blob (see README "Persistence"), so a
        write re-serialises everything; skipping no-op writes (e.g. the
        persist_mutations middleware firing after a mutation that changed
        nothing) avoids a pointless DB round-trip per request. Safe with
        persist_mutations: a real mutation changes the hash, so it is
        written exactly as before.
        """
        with self._lock:
            state_hash = self._state_hash()
            if state_hash == self._last_saved_hash:
                return
            save_state(self._export_state())
            self._last_saved_hash = state_hash

    def save_partial(self) -> bool:
        """Alias for save_to_db() that reports whether a write happened.

        Returns True if the state changed and was written, False if the
        write was skipped because the state was unchanged. There is no
        true partial-row write while the store is a single JSON blob — a
        "partial" save here means "write only if changed".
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

    def log_audit(self, actor: str, action: str, entity: str, summary: str) -> None:
        self.audit_logs.insert(
            0,
            {
                "at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M"),
                "actor": actor,
                "action": action,
                "entity": entity,
                "summary": summary,
            },
        )
        # Cap the log: newest entries are at index 0, so drop the oldest
        # tail beyond AUDIT_LOG_MAX_ENTRIES (audit §4.13 — unbounded log
        # inside the single JSON blob).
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

        Returns ``(user, temp_password)``. A newly created user gets a
        random temporary password (``secrets.token_urlsafe`` — never
        predictable), ``must_change_password=True`` and ``is_active=True``.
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
        temp_password = secrets.token_urlsafe(12)
        user = {
            "id": user_id,
            "name": name,
            "email": email,
            "role": role,
            "dept": dept or "",
            "must_change_password": True,
            "is_active": True,
            "password_hash": _seed_hash(temp_password),
        }
        self.users_by_id[user_id] = user
        self.users_by_email[email] = user
        return user, temp_password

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
        """Set a team's progress to the mean of its tasks' progress."""
        team = self.get_team(team_id)
        if team is None:
            return None
        team_tasks = [t for t in self.tasks if t.get("teamId") == team_id]
        if not team_tasks:
            return team.get("progress")
        team["progress"] = round(sum(int(t.get("progress") or 0) for t in team_tasks) / len(team_tasks))
        return team["progress"]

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

