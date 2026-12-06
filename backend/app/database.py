"""MDCP database module.
from __future__ import annotations
import asyncio
import logging
from contextlib import asynccontextmanager
from sqlalchemy import inspect as sa_inspect, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine
from sqlalchemy.orm import sessionmaker
from ..app.config import settings
logger = logging.getLogger(__name__)
engine = None
AsyncSessionLocal = None
def init_db_engine():
    global engine, AsyncSessionLocal
    if engine is None:
        engine = create_async_engine(settings.database_url, echo=settings.environment == "development", pool_size=5, max_pool_size=10, pool_pre_ping=True, pool_recycle=3600)
        AsyncSessionLocal = sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
async def init_db():
    init_db_engine()
    if engine is None:
        return
    async with engine.begin() as conn:
        from ..app.models.mdcp_models import Users, RefreshTokens, Departments, DepartmentHeads, Students, Mentors, ProblemStatements, Milestones, Teams, TeamMembers, TaskAssignees, MilestoneReviews, Tickets, TicketComments, TicketEvents, Attachments, Resources, Announcements, Notifications, Submissions, AuditLogs, Settings
        await conn.run_sync(Base.metadata.create_all)
        logger.info("Database tables created/verified")
from .models.mdcp_models import Base