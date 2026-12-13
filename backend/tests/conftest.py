"""Pytest fixtures for MentorMap backend tests.

Test env vars MUST be set before ``app`` is imported: ``config.settings``
and the SQLAlchemy engine in ``app.db`` are created at import time from the
environment. The test database is a throwaway SQLite file under /tmp (never
Neon, never the real ``mentormap.db``), and every test starts from a fresh
demo seed so tests are hermetic and order-independent.
"""
from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

# --- test environment (set BEFORE importing the app) -----------------------
_TEST_DB_FILE = Path(tempfile.gettempdir()) / f"mentormap_test_{os.getpid()}.db"
os.environ["SECRET_KEY"] = "test-secret-at-least-32-chars-long"
os.environ["DATABASE_URL"] = f"sqlite:///{_TEST_DB_FILE.as_posix()}"
os.environ["CORS_ORIGINS"] = "http://localhost:3000"
os.environ["ENVIRONMENT"] = "development"
# The suite logs in dozens of times from one TestClient IP; the production
# login/refresh limits (5 logins / 15 min per IP) would 429 the suite, so
# raise them for tests only. These env vars are read by security.py at
# import time, hence set here before importing the app.
os.environ["RATE_LIMIT_LOGIN"] = "1000/15minutes"
os.environ["RATE_LIMIT_REFRESH"] = "1000/minute"
os.environ["RATE_LIMIT_FORGOT_PASSWORD"] = "1000/15minutes"
os.environ["RATE_LIMIT_RESET_PASSWORD"] = "1000/15minutes"
os.environ["RATE_LIMIT_CHANGE_PASSWORD"] = "1000/15minutes"
os.environ["RATE_LIMIT_UPLOAD_MAX"] = "1000"
# The purge endpoint is rate-limited to 5/min in production; the
# suite calls it in several tests from one TestClient IP, so raise it
# for tests only (no test asserts the 5/min purge limit itself).
os.environ["RATE_LIMIT_PURGE_DEMO_DATA_MAX"] = "1000"
# Same for the bulk password reset (30/min in production; the suite
# pages through several batches from one TestClient IP).
os.environ["RATE_LIMIT_BULK_RESET_PASSWORD_MAX"] = "1000"

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

TEST_DB_PATH = _TEST_DB_FILE

import pytest
from app.db import Base, engine
from app.main import app
from app.store import DataStore, store
from fastapi.testclient import TestClient

# Demo-seed accounts (scripts/seed_demo.py; passwords are the documented
# demo passwords, local-dev only).
STUDENT_EMAIL = "aarav.sharma@rvce.edu.in"
STUDENT_PASSWORD = "Student@123"
STUDENT_TEAM = "T-104"
OTHER_TEAM_TASK = "TSK-404"  # belongs to T-108, not the student's team
OTHER_TEAM_TICKET = "TCK-204"  # belongs to T-108
MENTOR_EMAIL = "vikram.rao@rvce.edu.in"
MENTOR_PASSWORD = "Mentor@123"
ADMIN_EMAIL = "admin@rvce.edu.in"
ADMIN_PASSWORD = "Admin@123"


def login(client: TestClient, email: str, password: str) -> dict[str, str]:
    """Log in and return ``{"Authorization": "Bearer ..."}`` headers."""
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def student_headers(client: TestClient) -> dict[str, str]:
    return login(client, STUDENT_EMAIL, STUDENT_PASSWORD)


def mentor_headers(client: TestClient) -> dict[str, str]:
    return login(client, MENTOR_EMAIL, MENTOR_PASSWORD)


def admin_headers(client: TestClient) -> dict[str, str]:
    return login(client, ADMIN_EMAIL, ADMIN_PASSWORD)


@pytest.fixture(autouse=True)
def fresh_state():
    """Reset the global store and test DB before every test.

    The SQLAlchemy engine pools SQLite connections, so dispose it before
    touching the database — otherwise a pooled connection to a dropped
    table would silently serve stale state. The table is dropped and
    recreated (not the file deleted: ``db.ensure_db_initialized()`` runs
    DDL once per process, so the file must keep existing with its table).
    """
    engine.dispose()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    store.reset(persist=False)
    # No saved row (and no real college CSV in the repo any more), so this
    # seeds the 10-student demo dataset and persists it to the test DB.
    store.load_from_db()
    yield
    engine.dispose()
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()


@pytest.fixture()
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture()
def fresh_datastore() -> type[DataStore]:
    """The DataStore class, for tests that construct a second instance to
    simulate an app restart (a new DataStore loads state from the DB)."""
    return DataStore
