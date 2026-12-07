"""MDCP database module."""
from __future__ import annotations

import logging
from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from .config import settings
from .models.base import Base

logger = logging.getLogger(__name__)

engine: AsyncEngine | None = None
AsyncSessionLocal: async_sessionmaker[AsyncSession] | None = None


def _async_database_url(url: str) -> str:
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+asyncpg://", 1)
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+asyncpg://", 1)
    return url


def init_db_engine() -> None:
    """Initialize the global async SQLAlchemy engine and session factory."""
    global engine, AsyncSessionLocal
    if engine is not None:
        return

    db_url = _async_database_url(settings.database_url)
    kwargs: dict = {
        "echo": settings.environment == "development",
        "pool_pre_ping": True,
    }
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