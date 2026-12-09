"""Alembic environment for MentorMap (MDCP).

The database URL comes from ``app.config.settings`` (``DATABASE_URL`` env
var / ``.env.local``), so Alembic and the app never disagree about which
database to migrate. ``target_metadata`` is ``app.db.Base.metadata``
(the per-entity tables), so ``alembic revision --autogenerate`` sees
model changes.

NOTE: importing ``app.db`` runs ``create_all`` once (see ``db.py``) —
the 0001 revision therefore guards every ``create_table`` with an
inspector check, so an upgrade is a no-op for tables that already
exist and the revision's data migration still runs.
"""
from __future__ import annotations

import sys
from logging.config import fileConfig
from pathlib import Path

from sqlalchemy import engine_from_config, pool

from alembic import context

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

from app.config import settings  # noqa: E402
from app.db import Base, _normalize_db_url  # noqa: E402

config.set_main_option("sqlalchemy.url", _normalize_db_url(settings.database_url))
target_metadata = Base.metadata


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
