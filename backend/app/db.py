"""SQLAlchemy database layer supporting SQLite (local) and Neon PostgreSQL (production)."""
from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import DateTime, Index, String, Text, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

from .config import settings


def _normalize_db_url(raw_url: str) -> str:
    url = raw_url.strip()
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://") and "+psycopg" not in url and "+psycopg2" not in url:
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


DATABASE_URL = _normalize_db_url(settings.database_url)
_connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}

engine = create_engine(
    DATABASE_URL,
    connect_args=_connect_args,
    pool_pre_ping=True,
    future=True,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)


class Base(DeclarativeBase):
    pass


class StateSnapshot(Base):
    __tablename__ = "mdcp_state"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    payload: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    # Single-row table (one row per key, normally just "default"), so this
    # index is near-useless today and exists only for forward compatibility
    # (e.g. per-key snapshots / pruning by age). The real fix for query
    # performance is per-entity tables + Alembic — see README "Persistence".
    __table_args__ = (Index("ix_mdcp_state_updated_at", "updated_at"),)


# DDL is run once, not on every load/save. Previously load_state() and
# save_state() each called init_db() (create_all) on every call, so every
# mutation paid for a DDL round-trip. create_all() itself is idempotent, but
# calling it per request is wasteful and hides real schema errors.
# Call ensure_db_initialized() once at app startup instead — e.g. from a
# FastAPI lifespan/startup handler in main.py (main.py is owned by another
# workstream; see README). It is also called once at import time below so
# importing this module is enough to guarantee the table exists, and the
# guard below makes repeated calls a cheap no-op.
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


def load_state(key: str = "default") -> Optional[dict[str, Any]]:
    with SessionLocal() as db:
        row = db.get(StateSnapshot, key)
        if row is None:
            return None
        return json.loads(row.payload)


def save_state(data: dict[str, Any], key: str = "default") -> None:
    serialized = json.dumps(data, ensure_ascii=False)
    with SessionLocal() as db:
        row = db.get(StateSnapshot, key)
        if row is None:
            row = StateSnapshot(key=key, payload=serialized, updated_at=datetime.now(timezone.utc))
            db.add(row)
        else:
            row.payload = serialized
            row.updated_at = datetime.now(timezone.utc)
        db.commit()
