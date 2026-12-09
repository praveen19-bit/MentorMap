"""One-off migration of the legacy ``mdcp_state`` JSON blob into the
per-entity tables (``app.db``), with a verification report.

Entry points:
- :func:`migrate_blob_to_tables` — used by the CLI
  (``scripts/migrate_to_tables.py``), by tests, and by any operator
  script. Opens its own session, migrates, verifies counts, commits.
- ``app.db.load_state`` — the app itself auto-migrates on first read
  against an old database, using the same code path.
- ``backend/alembic/versions/0001_per_entity_tables.py`` — the Alembic
  revision, self-contained (revisions must not depend on current app
  code), doing the same steps with plain SQL.

Safety: the blob is copied to ``mdcp_state_backup`` (DB) and, when a
``backup_path`` is given, to a JSON file, BEFORE any table is written.
The original ``mdcp_state`` row is never deleted. A count mismatch
raises and rolls back — no half-migrated store is ever committed.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Optional

from .db import SessionLocal, StateSnapshot, migrate_legacy_blob, read_state, state_counts

logger = logging.getLogger(__name__)


def migrate_blob_to_tables(
    backup_path: str | Path | None = None,
    session_factory: Any = None,
    key: str = "default",
) -> dict[str, Any]:
    """Migrate the legacy blob in ``mdcp_state`` to per-entity tables.

    Returns a verification report (see ``app.db.migrate_legacy_blob``).
    When there is no blob, or the tables are already populated, nothing
    is written and the report says so (``migrated: False`` with a
    ``reason``). When ``backup_path`` is given, the raw blob JSON is
    also written to that file before migrating.
    """
    factory = session_factory or SessionLocal
    with factory() as session:
        row = session.get(StateSnapshot, key)
        if row is None:
            return {
                "migrated": False,
                "reason": "no legacy mdcp_state blob found",
                "counts_before": {},
                "counts_after": state_counts(read_state(session) or {}),
                "matched": True,
                "mismatches": [],
            }
        existing = read_state(session)
        if existing is not None:
            return {
                "migrated": False,
                "reason": "per-entity tables are already populated; blob left untouched",
                "counts_before": state_counts(json.loads(row.payload)),
                "counts_after": state_counts(existing),
                "matched": True,
                "mismatches": [],
            }
        data = json.loads(row.payload)
        if backup_path is not None:
            path = Path(backup_path)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        report = migrate_legacy_blob(session, data, key=key)
        session.commit()
        report["backup_file"] = str(backup_path) if backup_path else None
        logger.info("blob migration report: %s", report)
        return report


def verify_state_against_tables(state: dict[str, Any], session_factory: Any = None) -> dict[str, Any]:
    """Compare an in-memory/exported state dict against the tables.

    Returns ``{matched, counts_expected, counts_actual, mismatches}``.
    Used by tests and by the migration CLI's ``--verify`` mode.
    """
    factory = session_factory or SessionLocal
    with factory() as session:
        actual = read_state(session)
    expected = state_counts(state)
    got = state_counts(actual or {})
    mismatches = [
        f"{name}: expected={expected.get(name, 0)} tables={got.get(name, 0)}"
        for name in sorted(set(expected) | set(got))
        if expected.get(name, 0) != got.get(name, 0)
    ]
    return {
        "matched": not mismatches,
        "counts_expected": expected,
        "counts_actual": got,
        "mismatches": mismatches,
    }
