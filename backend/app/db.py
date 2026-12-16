"""SQLAlchemy database layer supporting SQLite (local) and Neon PostgreSQL (production).

Per-entity tables (2026-12-09, ``ff-core``) replace the single JSON blob
that used to hold the whole workspace in one ``mdcp_state`` row:

- One table per collection: ``users``, ``students``, ``teams``, ``tasks``,
  ``tickets``, ``mentors``, ``problems``, ``departments``, ``resources``,
  ``announcements``, ``notifications``, ``audit_logs``, ``uploads``,
  ``settings``, ``milestones``, ``import_batches``,
  ``revoked_refresh_tokens`` — plus ``submissions`` (one row per team
  submission, derived from the ``submission`` dict embedded in each team)
  and the legacy ``mdcp_state`` / ``mdcp_state_backup`` tables below.
- Each row carries the full entity dict as JSON in a ``payload`` column
  (the API contract is dict-shaped, and entity fields evolve faster than
  a rigid column set) PLUS indexed scalar columns for the fields the app
  actually filters/joins on (``team_id``, ``status``, ``email``, ``role``,
  ...), so the tables are queryable without parsing JSON.
- The in-memory ``DataStore`` (``store.py``) is unchanged as the API's
  source of truth; ``save_state`` / ``load_state`` are now the
  serialisation boundary between that store and these tables. Every
  mutation still rewrites the affected tables (same cost profile as the
  old whole-blob rewrite); ``store.save_to_db`` still skips no-op writes
  via its state hash.

Legacy blob: ``StateSnapshot`` (``mdcp_state``) is now READ-ONLY. If a
database still has only the blob (pre-migration production), the first
``load_state()`` migrates it: the blob is copied to
``mdcp_state_backup`` first, then split into per-entity rows, and the
counts are verified (see ``migrate_legacy_blob``). ``save_state`` never
writes the blob any more. The Alembic revision
``0001_per_entity_tables`` does the same migration explicitly for
deploys; both paths keep the blob as a backup and never delete it.
"""
from __future__ import annotations

import json
import logging
import threading
from datetime import datetime, timezone
from typing import Any, Callable, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Index,
    Integer,
    String,
    Text,
    create_engine,
    delete,
    func,
    insert,
    select,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

from .config import settings

logger = logging.getLogger(__name__)


def _normalize_db_url(raw_url: str) -> str:
    url = raw_url.strip()
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://") and "+psycopg" not in url and "+psycopg2" not in url:
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


DATABASE_URL = _normalize_db_url(settings.database_url)
_is_sqlite = DATABASE_URL.startswith("sqlite")
_connect_args = {"check_same_thread": False} if _is_sqlite else {}
_engine_kwargs: dict[str, Any] = {
    "connect_args": _connect_args,
    "pool_pre_ping": True,
    "future": True,
}
if not _is_sqlite:
    _engine_kwargs.update({"pool_size": 5, "max_overflow": 10, "pool_recycle": 300})

engine = create_engine(DATABASE_URL, **_engine_kwargs)
SessionLocal = sessionmaker(
    bind=engine, autoflush=False, autocommit=False, expire_on_commit=False, future=True
)


class Base(DeclarativeBase):
    pass


# ---------------------------------------------------------------------------
# Legacy blob tables (read-only since the per-entity migration)
# ---------------------------------------------------------------------------


class StateSnapshot(Base):
    """The old single-row JSON blob (``mdcp_state``). Kept so existing
    databases can be migrated; ``save_state`` no longer writes it."""

    __tablename__ = "mdcp_state"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    __table_args__ = (Index("ix_mdcp_state_updated_at", "updated_at"),)


class StateBackup(Base):
    """Backup copy of a migrated blob (``mdcp_state_backup``).

    Written once, before the blob is split into per-entity rows, and
    never overwritten (a second migration attempt keeps the first
    backup). The original ``mdcp_state`` row is also left in place.
    """

    __tablename__ = "mdcp_state_backup"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)
    migrated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
    )


# ---------------------------------------------------------------------------
# Per-entity tables. ``payload`` is the full entity dict as JSON; the
# extra columns are indexed scalars extracted from it for querying.
# ---------------------------------------------------------------------------


class UserRow(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    email: Mapped[Optional[str]] = mapped_column(String(255), index=True)
    role: Mapped[Optional[str]] = mapped_column(String(64), index=True)
    dept: Mapped[Optional[str]] = mapped_column(String(128))
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class StudentRow(Base):
    __tablename__ = "students"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    email: Mapped[Optional[str]] = mapped_column(String(255), index=True)
    dept: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    team_id: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class TeamRow(Base):
    __tablename__ = "teams"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    mentor_id: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    dept: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    problem_id: Mapped[Optional[str]] = mapped_column(String(128))
    status: Mapped[Optional[str]] = mapped_column(String(64), index=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class TaskRow(Base):
    __tablename__ = "tasks"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    team_id: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    status: Mapped[Optional[str]] = mapped_column(String(64), index=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class TicketRow(Base):
    __tablename__ = "tickets"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    team_id: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    status: Mapped[Optional[str]] = mapped_column(String(64), index=True)
    priority: Mapped[Optional[str]] = mapped_column(String(64))
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class MentorRow(Base):
    __tablename__ = "mentors"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    email: Mapped[Optional[str]] = mapped_column(String(255), index=True)
    dept: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class ProblemRow(Base):
    __tablename__ = "problems"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    title: Mapped[Optional[str]] = mapped_column(String(255))
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class DepartmentRow(Base):
    __tablename__ = "departments"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    name: Mapped[Optional[str]] = mapped_column(String(255))
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class ResourceRow(Base):
    __tablename__ = "resources"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    category: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class AnnouncementRow(Base):
    __tablename__ = "announcements"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    audience: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class NotificationRow(Base):
    __tablename__ = "notifications"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    user_id: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    unread: Mapped[Optional[bool]] = mapped_column(Boolean)
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class AuditLogRow(Base):
    """Audit entries have no id in the state dict, so the row key is an
    auto-increment ``seq``; list order is preserved by ``seq``."""

    __tablename__ = "audit_logs"
    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    actor: Mapped[Optional[str]] = mapped_column(String(255), index=True)
    action: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    entity: Mapped[Optional[str]] = mapped_column(String(255))
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class UploadRow(Base):
    __tablename__ = "uploads"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    team_id: Mapped[Optional[str]] = mapped_column(String(128), index=True)
    uploaded_by: Mapped[Optional[str]] = mapped_column(String(128))
    filename: Mapped[Optional[str]] = mapped_column(String(255))
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class SettingsRow(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class MilestoneRow(Base):
    __tablename__ = "milestones"
    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    name: Mapped[Optional[str]] = mapped_column(String(255))
    weight: Mapped[Optional[int]] = mapped_column(Integer)
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class ImportBatchRow(Base):
    __tablename__ = "import_batches"
    batch_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class RevokedTokenRow(Base):
    __tablename__ = "revoked_refresh_tokens"
    jti: Mapped[str] = mapped_column(String(128), primary_key=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)


class SubmissionRow(Base):
    """Derived mirror of the ``submission`` dict embedded in each team
    (there is no top-level submissions collection in the state dict).
    Populated from ``team["submission"]`` on every save / migration;
    the teams table remains authoritative on load."""

    __tablename__ = "submissions"
    team_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    status: Mapped[Optional[str]] = mapped_column(String(64), index=True)
    github_url: Mapped[Optional[str]] = mapped_column(String(512))
    payload: Mapped[str] = mapped_column(Text, nullable=False)


# ---------------------------------------------------------------------------
# DDL (unchanged contract: create once, cheap no-op after the first call)
# ---------------------------------------------------------------------------

_init_lock = threading.Lock()
_db_initialized = False


def ensure_db_initialized() -> None:
    """Create tables if needed; safe to call repeatedly (cheap no-op after the first call)."""
    global _db_initialized
    if _db_initialized:
        return
    with _init_lock:
        if _db_initialized:
            return
        Base.metadata.create_all(bind=engine)
        _db_initialized = True


def init_db() -> None:
    """Backwards-compatible alias for ensure_db_initialized()."""
    ensure_db_initialized()


# Initialise once at import so load_state()/save_state() never need DDL.
ensure_db_initialized()


# ---------------------------------------------------------------------------
# State <-> tables mapping
# ---------------------------------------------------------------------------


def _dump(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False)


def _load(raw: str) -> Any:
    return json.loads(raw)


def _str(value: Any) -> Optional[str]:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _int(value: Any) -> Optional[int]:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


# state key -> (model, id attribute, id extractor, {column: extractor})
_LIST_SPECS: dict[str, tuple[Any, str, Callable[[dict[str, Any]], Optional[str]], dict[str, Callable[[dict[str, Any]], Any]]]] = {
    "users": (UserRow, "id", lambda d: _str(d.get("id")), {"email": lambda d: _str(d.get("email")), "role": lambda d: _str(d.get("role")), "dept": lambda d: _str(d.get("dept"))}),
    "students": (StudentRow, "id", lambda d: _str(d.get("id")), {"email": lambda d: _str(d.get("email")), "dept": lambda d: _str(d.get("dept")), "team_id": lambda d: _str(d.get("teamId"))}),
    "teams": (TeamRow, "id", lambda d: _str(d.get("id")), {"mentor_id": lambda d: _str(d.get("mentorId")), "dept": lambda d: _str(d.get("dept")), "problem_id": lambda d: _str(d.get("problemId")), "status": lambda d: _str(d.get("status"))}),
    "tasks": (TaskRow, "id", lambda d: _str(d.get("id")), {"team_id": lambda d: _str(d.get("teamId")), "status": lambda d: _str(d.get("status"))}),
    "tickets": (TicketRow, "id", lambda d: _str(d.get("id")), {"team_id": lambda d: _str(d.get("teamId")), "status": lambda d: _str(d.get("status")), "priority": lambda d: _str(d.get("priority"))}),
    "mentors": (MentorRow, "id", lambda d: _str(d.get("id")), {"email": lambda d: _str(d.get("email")), "dept": lambda d: _str(d.get("dept"))}),
    "problems": (ProblemRow, "id", lambda d: _str(d.get("id")), {"title": lambda d: _str(d.get("title"))}),
    "departments": (DepartmentRow, "id", lambda d: _str(d.get("id")), {"name": lambda d: _str(d.get("name"))}),
    "resources": (ResourceRow, "id", lambda d: _str(d.get("id")), {"category": lambda d: _str(d.get("category"))}),
    "announcements": (AnnouncementRow, "id", lambda d: _str(d.get("id")), {"audience": lambda d: _str(d.get("audience"))}),
    "notifications": (NotificationRow, "id", lambda d: _str(d.get("id")), {"user_id": lambda d: _str(d.get("userId")), "unread": lambda d: bool(d.get("unread")) if d.get("unread") is not None else None}),
    "uploads": (UploadRow, "id", lambda d: _str(d.get("id")), {"team_id": lambda d: _str(d.get("teamId")), "uploaded_by": lambda d: _str(d.get("uploaded_by")), "filename": lambda d: _str(d.get("filename"))}),
    "milestones": (MilestoneRow, "id", lambda d: _str(d.get("id")), {"name": lambda d: _str(d.get("name")), "weight": lambda d: _int(d.get("weight"))}),
}

#: Every model whose rows are fully replaced by ``write_state``.
_ALL_ROW_MODELS: tuple[Any, ...] = (
    UserRow,
    StudentRow,
    TeamRow,
    TaskRow,
    TicketRow,
    MentorRow,
    ProblemRow,
    DepartmentRow,
    ResourceRow,
    AnnouncementRow,
    NotificationRow,
    AuditLogRow,
    UploadRow,
    SettingsRow,
    MilestoneRow,
    ImportBatchRow,
    RevokedTokenRow,
    SubmissionRow,
)


def state_counts(state: dict[str, Any]) -> dict[str, int]:
    """Per-collection row counts for a state dict (migration verification)."""
    counts: dict[str, int] = {}
    for key in _LIST_SPECS:
        counts[key] = len(state.get(key) or [])
    counts["audit_logs"] = len(state.get("audit_logs") or [])
    counts["revoked_refresh_jtis"] = len(state.get("revoked_refresh_jtis") or [])
    counts["import_batches"] = len(state.get("import_batches") or {})
    counts["submissions"] = sum(
        1
        for t in (state.get("teams") or [])
        if isinstance(t.get("submission"), dict) and t.get("submission")
    )
    counts["settings"] = 1 if state.get("settings") else 0
    return counts


def write_state(
    session: Any,
    state: dict[str, Any],
    only_tables: Optional[set[str]] = None,
) -> None:
    """Replace per-entity table rows with ``state`` (in-session, no commit).

    Uses bulk ``insert(model)`` statements instead of row-by-row ORM
    ``session.add`` calls, and when ``only_tables`` is provided only deletes
    and rewrites the tables whose data actually changed.
    """
    target_all = only_tables is None
    targets = set(only_tables) if only_tables is not None else set()
    if not target_all and "teams" in targets:
        targets.add("submissions")

    def should_write(name: str) -> bool:
        return target_all or name in targets

    if target_all:
        for model in _ALL_ROW_MODELS:
            session.execute(delete(model))
    else:
        for key, (model, _id_attr, _id_fn, _extras) in _LIST_SPECS.items():
            if key in targets:
                session.execute(delete(model))
        if "settings" in targets:
            session.execute(delete(SettingsRow))
        if "audit_logs" in targets:
            session.execute(delete(AuditLogRow))
        if "revoked_refresh_jtis" in targets:
            session.execute(delete(RevokedTokenRow))
        if "import_batches" in targets:
            session.execute(delete(ImportBatchRow))
        if "submissions" in targets:
            session.execute(delete(SubmissionRow))

    if should_write("settings"):
        session.execute(
            insert(SettingsRow),
            [{"key": "default", "payload": _dump(state.get("settings") or {})}],
        )

    for key, (model, id_attr, id_fn, extras) in _LIST_SPECS.items():
        if not should_write(key):
            continue
        seen_ids: set[str] = set()
        rows: list[dict[str, Any]] = []
        for item in state.get(key) or []:
            if not isinstance(item, dict):
                continue
            item_id = id_fn(item)
            if item_id is None or item_id in seen_ids:
                continue
            seen_ids.add(item_id)
            row_kwargs: dict[str, Any] = {id_attr: item_id, "payload": _dump(item)}
            for col, fn in extras.items():
                row_kwargs[col] = fn(item)
            rows.append(row_kwargs)
        if rows:
            session.execute(insert(model), rows)

    if should_write("audit_logs"):
        audit_rows = [
            {
                "actor": _str(entry.get("actor")),
                "action": _str(entry.get("action")),
                "entity": _str(entry.get("entity")),
                "payload": _dump(entry),
            }
            for entry in (state.get("audit_logs") or [])
            if isinstance(entry, dict)
        ]
        if audit_rows:
            session.execute(insert(AuditLogRow), audit_rows)

    if should_write("revoked_refresh_jtis"):
        revoked_rows = [
            {"jti": str(jti), "payload": _dump(str(jti))}
            for jti in sorted(state.get("revoked_refresh_jtis") or [])
        ]
        if revoked_rows:
            session.execute(insert(RevokedTokenRow), revoked_rows)

    if should_write("import_batches"):
        batch_rows = [
            {"batch_id": str(batch_id), "payload": _dump(rows)}
            for batch_id, rows in (state.get("import_batches") or {}).items()
        ]
        if batch_rows:
            session.execute(insert(ImportBatchRow), batch_rows)

    if should_write("submissions"):
        seen_teams: set[str] = set()
        sub_rows: list[dict[str, Any]] = []
        for team in state.get("teams") or []:
            submission = team.get("submission") if isinstance(team, dict) else None
            if isinstance(submission, dict) and submission:
                team_id = str(team.get("id"))
                if team_id in seen_teams:
                    continue
                seen_teams.add(team_id)
                sub_rows.append(
                    {
                        "team_id": team_id,
                        "status": _str(submission.get("status")),
                        "github_url": _str(submission.get("githubUrl")),
                        "payload": _dump(submission),
                    }
                )
        if sub_rows:
            session.execute(insert(SubmissionRow), sub_rows)

    session.flush()


def _table_total(session: Any) -> int:
    total = 0
    for model in _ALL_ROW_MODELS:
        total += session.execute(select(func.count()).select_from(model)).scalar() or 0
    return total


def read_state(session: Any) -> Optional[dict[str, Any]]:
    """Rebuild the state dict from the per-entity tables.

    Returns ``None`` when the tables are completely empty (fresh DB —
    the caller then seeds, exactly as the old ``load_state`` returning
    ``None`` did). The teams table is authoritative for submissions.
    """
    if _table_total(session) == 0:
        return None
    state: dict[str, Any] = {}
    settings_row = session.get(SettingsRow, "default")
    state["settings"] = _load(settings_row.payload) if settings_row else {}
    for key, (model, _id_attr, _id_fn, _extras) in _LIST_SPECS.items():
        rows = session.execute(select(model)).scalars().all()
        state[key] = [_load(row.payload) for row in rows]
    audit_rows = session.execute(select(AuditLogRow).order_by(AuditLogRow.seq)).scalars().all()
    state["audit_logs"] = [_load(row.payload) for row in audit_rows]
    revoked_rows = session.execute(select(RevokedTokenRow)).scalars().all()
    state["revoked_refresh_jtis"] = sorted(row.jti for row in revoked_rows)
    batch_rows = session.execute(select(ImportBatchRow)).scalars().all()
    state["import_batches"] = {row.batch_id: _load(row.payload) for row in batch_rows}
    return state


def migrate_legacy_blob(session: Any, data: dict[str, Any], key: str = "default") -> dict[str, Any]:
    """Split a legacy blob ``data`` into the per-entity tables (in-session,
    no commit — the caller owns the transaction).

    The blob is first copied to ``mdcp_state_backup`` (kept if one
    already exists — the first backup wins) and the original
    ``mdcp_state`` row is left in place. Returns a verification report:
    per-collection counts before/after, whether they match, and any
    mismatches. Raises ``ValueError`` on a count mismatch so the caller
    can roll back instead of shipping a half-migrated store.
    """
    counts_before = state_counts(data)
    if session.get(StateBackup, key) is None:
        session.add(StateBackup(key=key, payload=_dump(data), migrated_at=datetime.now(timezone.utc)))
    write_state(session, data)
    after = read_state(session)
    counts_after = state_counts(after or {})
    mismatches = [
        f"{name}: blob={counts_before.get(name, 0)} tables={counts_after.get(name, 0)}"
        for name in sorted(set(counts_before) | set(counts_after))
        if counts_before.get(name, 0) != counts_after.get(name, 0)
    ]
    report = {
        "migrated": True,
        "source": "mdcp_state",
        "backup": "mdcp_state_backup",
        "counts_before": counts_before,
        "counts_after": counts_after,
        "matched": not mismatches,
        "mismatches": mismatches,
    }
    if mismatches:
        raise ValueError(f"legacy blob migration count mismatch: {'; '.join(mismatches)}")
    logger.info("migrated legacy mdcp_state blob to per-entity tables: %s", report)
    return report


def load_state(key: str = "default") -> Optional[dict[str, Any]]:
    """Load the workspace state from the per-entity tables.

    If the tables are empty but a legacy ``mdcp_state`` blob exists,
    migrate it first (backup + split + count verification) and return
    the migrated state. Returns ``None`` only for a genuinely fresh
    database (no tables, no blob) — the store then seeds.
    """
    with SessionLocal() as session:
        state = read_state(session)
        if state is not None:
            return state
        row = session.get(StateSnapshot, key)
        if row is None:
            return None
        data = _load(row.payload)
        migrate_legacy_blob(session, data, key=key)
        session.commit()
        return read_state(session)


def save_state(
    data: dict[str, Any],
    key: str = "default",
    only_tables: Optional[set[str]] = None,
) -> None:
    """Persist a state dict into the per-entity tables (one transaction).

    ``key`` is accepted for backwards compatibility with the old blob
    API and ignored — there is a single workspace, hence a single set
    of tables. The legacy blob is deliberately NOT updated here; it is
    a migration source / backup only (see module docstring).
    """
    with SessionLocal() as session:
        write_state(session, data, only_tables=only_tables)
        session.commit()
