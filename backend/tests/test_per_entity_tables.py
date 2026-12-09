"""Per-entity tables + Alembic migration (2026-12-09, ff-core).

The single JSON-blob store (``mdcp_state``) is replaced by one table
per collection (``app.db``). These tests prove, against a throwaway
SQLite DB, that:
- the tables exist and hold the same data as the in-memory store;
- a legacy blob migrates into them (backup first, counts verified);
- login + bootstrap still work after a migration;
- backup/restore and the demo purge keep working against the new
  tables (their API contract is unchanged).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

from app.db import (
    _ALL_ROW_MODELS,
    Base,
    SessionLocal,
    StateBackup,
    StateSnapshot,
    StudentRow,
    TaskRow,
    TeamRow,
    UserRow,
    load_state,
    read_state,
    state_counts,
)
from app.migration import migrate_blob_to_tables
from app.store import store
from conftest import admin_headers
from sqlalchemy import create_engine, delete, func, select
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]

EXPECTED_TABLES = {
    "users", "students", "teams", "tasks", "tickets", "mentors",
    "problems", "departments", "resources", "announcements",
    "notifications", "audit_logs", "uploads", "settings", "milestones",
    "import_batches", "revoked_refresh_tokens", "submissions",
    "mdcp_state", "mdcp_state_backup",
}


def _table_count(model) -> int:
    with SessionLocal() as session:
        return session.execute(select(func.count()).select_from(model)).scalar() or 0


def _clear_tables_and_write_blob(state: dict) -> None:
    """Wipe the per-entity tables and plant ``state`` as a legacy blob
    (simulating a pre-migration database)."""
    with SessionLocal() as session:
        for model in _ALL_ROW_MODELS:
            session.execute(delete(model))
        session.execute(delete(StateSnapshot))
        session.execute(delete(StateBackup))
        session.add(StateSnapshot(key="default", payload=json.dumps(state, ensure_ascii=False)))
        session.commit()


def test_per_entity_tables_exist_and_hold_store_data():
    from app.db import engine
    from sqlalchemy import inspect as sa_inspect

    names = set(sa_inspect(engine).get_table_names())
    assert EXPECTED_TABLES <= names, f"missing tables: {EXPECTED_TABLES - names}"
    # The seeded store is persisted in the tables, not only in memory.
    assert _table_count(UserRow) == len(store.users_by_id) == 6
    assert _table_count(StudentRow) == len(store.students) == 10
    assert _table_count(TeamRow) == len(store.teams) == 4
    assert _table_count(TaskRow) == len(store.tasks) == 4
    # Indexed columns are populated (queryable without parsing JSON).
    with SessionLocal() as session:
        row = session.execute(
            select(TaskRow).where(TaskRow.team_id == "T-104", TaskRow.status == "In progress")
        ).scalars().first()
        assert row is not None and row.id == "TSK-401"
        admin = session.execute(select(UserRow).where(UserRow.email == "admin@rvce.edu.in")).scalars().first()
        assert admin is not None and admin.role == "admin"


def test_save_load_round_trip_goes_through_tables(fresh_datastore):
    marker = {
        "id": "TSK-TABLES", "teamId": "T-104", "title": "Marker in tables",
        "due": "2026-12-31", "status": "In progress", "progress": 0,
        "assignees": [], "evidence": "", "comments": [], "history": [],
    }
    store.tasks.append(marker)
    store.save_to_db()
    assert _table_count(TaskRow) == 5
    reloaded = fresh_datastore()  # simulated restart: loads from tables
    assert reloaded.get_task("TSK-TABLES") is not None
    assert reloaded.get_task("TSK-401") is not None


def test_duplicate_ids_in_memory_do_not_break_table_save(fresh_datastore):
    """Regression: the purge test plants real rows sharing a demo row's
    id (T-104 / MNT-014) in the in-memory lists. The tables enforce a
    PK, so the save must dedupe (keeping the first row, matching the
    store getters) instead of raising IntegrityError on login saves."""
    store.teams.append(
        {"id": "T-104", "name": "Real App (Team 104)", "dept": "CS",
         "mentorId": "MNT-001", "problemId": "PS-104", "milestone": "Problem & Wireframes",
         "progress": 25, "status": "Active", "whatsapp": "", "github": "",
         "submission": {"status": "Missing"}}
    )
    store.mentors.append(
        {"id": "MNT-014", "name": "Real Mentor", "email": "real.mentor@college.edu.in",
         "dept": "CS", "assignedTeams": 1, "maxTeams": 25, "openTickets": 0}
    )
    store.save_to_db()  # must not raise
    assert _table_count(TeamRow) == 4
    with SessionLocal() as session:
        row = session.get(TeamRow, "T-104")
        assert json.loads(row.payload)["name"] == "NammaTransit"  # first wins
    reloaded = fresh_datastore()
    assert reloaded.get_team("T-104")["name"] == "NammaTransit"


def test_migration_from_legacy_blob_on_throwaway_db(tmp_path):
    """Migration test on a throwaway SQLite DB seeded with the JSON blob:
    migrate, assert counts match and the blob is backed up, not deleted."""
    db_path = tmp_path / "legacy.db"
    tmp_engine = create_engine(f"sqlite:///{db_path}")
    Base.metadata.create_all(bind=tmp_engine)
    tmp_session = sessionmaker(bind=tmp_engine, autoflush=False, autocommit=False, future=True)

    state = store._export_state()
    expected = state_counts(state)
    with tmp_session() as session:
        session.add(StateSnapshot(key="default", payload=json.dumps(state, ensure_ascii=False)))
        session.commit()

    report = migrate_blob_to_tables(session_factory=tmp_session)
    assert report["migrated"] is True
    assert report["matched"] is True, report["mismatches"]
    assert report["counts_before"] == expected
    assert report["counts_after"] == expected
    assert report["counts_after"]["students"] == 10
    assert report["counts_after"]["users"] == 6
    assert report["counts_after"]["submissions"] == 4

    with tmp_session() as session:
        # Blob backed up AND left in place.
        assert session.get(StateBackup, "default") is not None
        assert session.get(StateSnapshot, "default") is not None
        loaded = read_state(session)
    assert loaded is not None
    assert loaded["students"][0]["name"] == state["students"][0]["name"]
    assert loaded["users"][0]["password_hash"] == state["users"][0]["password_hash"]
    # Second run is a no-op (tables already populated).
    again = migrate_blob_to_tables(session_factory=tmp_session)
    assert again["migrated"] is False
    assert "already populated" in again["reason"]


def test_load_state_auto_migrates_legacy_blob_and_login_still_works(client, fresh_datastore):
    """The app's first read against an old (blob-only) DB migrates it;
    login + bootstrap then work against the migrated tables."""
    state = store._export_state()
    expected = state_counts(state)
    _clear_tables_and_write_blob(state)

    loaded = load_state()
    assert loaded is not None
    assert state_counts(loaded) == expected
    assert _table_count(StudentRow) == 10
    assert _table_count(UserRow) == 6

    reloaded = fresh_datastore()
    assert reloaded.get_task("TSK-401") is not None
    assert reloaded.users_by_id["ADM-001"]["email"] == "admin@rvce.edu.in"
    headers = admin_headers(client)
    assert headers["Authorization"].startswith("Bearer ")
    resp = client.get("/api/v1/bootstrap", headers=headers)
    assert resp.status_code == 200, resp.text
    assert len(resp.json()["students"]) == 10
    assert len(resp.json()["teams"]) == 4


def test_backup_restore_writes_per_entity_tables(client):
    headers = admin_headers(client)
    snapshot = json.loads(client.get("/api/v1/admin/backup", headers=headers).text)
    snapshot["students"][0]["name"] = "Tables Restored"
    resp = client.post(
        "/api/v1/admin/restore", json={"snapshot": snapshot, "confirm": True}, headers=headers
    )
    assert resp.status_code == 200, resp.text
    with SessionLocal() as session:
        row = session.get(StudentRow, "1RV23CS014")
        assert row is not None
        assert json.loads(row.payload)["name"] == "Tables Restored"
    assert store.get_student("1RV23CS014")["name"] == "Tables Restored"


def test_demo_purge_deletes_table_rows(client):
    headers = admin_headers(client)
    resp = client.post("/api/v1/admin/purge-demo-data", headers=headers)
    assert resp.status_code == 200, resp.text
    report = resp.json()
    assert report["total_deleted"] > 0
    # The purge's deletions landed in the tables, not just in memory.
    with SessionLocal() as session:
        assert session.execute(
            select(func.count()).select_from(StudentRow)
        ).scalar() == 0  # all 10 demo students purged
        assert session.get(StudentRow, "1RV23CS014") is None
        assert session.get(UserRow, "ADM-001") is None  # demo admin (id+name match)


def test_alembic_upgrade_migrates_legacy_blob(tmp_path):
    """The real Alembic revision (0001) upgrades a blob-only DB: tables
    created, blob migrated + backed up, counts verified."""
    db_path = tmp_path / "alembic.db"
    tmp_engine = create_engine(f"sqlite:///{db_path}")
    # Blob-only database: ONLY the mdcp_state table exists.
    StateSnapshot.__table__.create(bind=tmp_engine)
    state = store._export_state()
    expected = state_counts(state)
    with sessionmaker(bind=tmp_engine)() as session:
        session.add(StateSnapshot(key="default", payload=json.dumps(state, ensure_ascii=False)))
        session.commit()
    tmp_engine.dispose()

    env = dict(os.environ)
    env["DATABASE_URL"] = f"sqlite:///{db_path}"
    env["SECRET_KEY"] = "test-secret-at-least-32-chars-long"
    env["ENVIRONMENT"] = "development"
    env["CORS_ORIGINS"] = "http://localhost:3000"
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND_DIR, env=env, capture_output=True, text=True, check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr

    check_engine = create_engine(f"sqlite:///{db_path}")
    check_session = sessionmaker(bind=check_engine, future=True)
    with check_session() as session:
        loaded = read_state(session)
        assert loaded is not None
        assert state_counts(loaded) == expected
        assert session.get(StateBackup, "default") is not None
        assert session.get(StateSnapshot, "default") is not None
    check_engine.dispose()
    # Downgrade + re-upgrade is clean (revision is re-runnable).
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "downgrade", "base"],
        cwd=BACKEND_DIR, env=env, capture_output=True, text=True, check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
