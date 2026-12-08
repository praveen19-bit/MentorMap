"""SQLAlchemy database layer supporting SQLite (local) and Neon PostgreSQL (production)."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import DateTime, String, Text, create_engine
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


def init_db() -> None:
    Base.metadata.create_all(bind=engine)


def load_state(key: str = "default") -> Optional[dict[str, Any]]:
    init_db()
    with SessionLocal() as db:
        row = db.get(StateSnapshot, key)
        if row is None:
            return None
        return json.loads(row.payload)


def save_state(data: dict[str, Any], key: str = "default") -> None:
    init_db()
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
