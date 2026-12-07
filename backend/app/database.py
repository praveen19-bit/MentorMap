"""MDCP database module."""
from __future__ import annotations

import logging
from collections.abc import AsyncGenerator

from urllib.parse import parse_qs, urlencode, urlparse, urlunparse

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from .config import settings
from .models.base import Base

logger = logging.getLogger(__name__)

engine: AsyncEngine | None = None
AsyncSessionLocal: async_sessionmaker[AsyncSession] | None = None


def _async_database_url(url: str) -> tuple[str, dict]:
    if url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
    elif url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+asyncpg://", 1)

    connect_args: dict = {}
    if url.startswith("postgresql+asyncpg://"):
        parsed = urlparse(url)
        qs = parse_qs(parsed.query)
        sslmode = qs.pop("sslmode", [None])[0]
        qs.pop("channel_binding", None)
        if sslmode and sslmode != "disable":
            connect_args["ssl"] = "require"
        new_query = urlencode(qs, doseq=True)
        url = urlunparse(parsed._replace(query=new_query))

    return url, connect_args


def init_db_engine() -> None:
    """Initialize the global async SQLAlchemy engine and session factory."""
    global engine, AsyncSessionLocal
    if engine is not None:
        return

    db_url, connect_args = _async_database_url(settings.database_url)
    kwargs: dict = {
        "echo": settings.environment == "development",
        "pool_pre_ping": True,
    }
    if connect_args:
        kwargs["connect_args"] = connect_args
    if not db_url.startswith("sqlite"):
        kwargs.update({"pool_size": 5, "max_overflow": 10, "pool_recycle": 3600})

    engine = create_async_engine(db_url, **kwargs)
    AsyncSessionLocal = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )


async def init_db() -> None:
    """Create database tables if they do not exist."""
    init_db_engine()
    if engine is None:
        return
    async with engine.begin() as conn:
        from .models import mdcp_models  # noqa: F401
        await conn.run_sync(Base.metadata.create_all)
        logger.info("Database tables created/verified")


async def get_session() -> AsyncGenerator[AsyncSession, None]:
    """Yield an async database session."""
    init_db_engine()
    if AsyncSessionLocal is None:
        raise RuntimeError("Database session factory is not initialized")
    async with AsyncSessionLocal() as session:
        yield session


get_db = get_session