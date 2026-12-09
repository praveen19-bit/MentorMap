"""Tests for the public (unauthenticated) stats endpoint.

GET /api/v1/public/stats serves aggregate counts for the landing /
sign-in page. It must work without any auth token, return exactly the
four integer count keys, and reflect the live seeded store.
"""
from __future__ import annotations

from app.store import store
from fastapi.testclient import TestClient

EXPECTED_KEYS = {"total_students", "total_teams", "total_mentors", "total_departments"}


def test_public_stats_no_auth(client: TestClient):
    resp = client.get("/api/v1/public/stats")
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert set(data.keys()) == EXPECTED_KEYS
    assert all(isinstance(v, int) for v in data.values())


def test_public_stats_matches_seeded_store(client: TestClient):
    resp = client.get("/api/v1/public/stats")
    assert resp.status_code == 200, resp.text
    assert resp.json() == {
        "total_students": len(store.students),
        "total_teams": len(store.teams),
        "total_mentors": len(store.mentors),
        "total_departments": len(store.departments),
    }


def test_public_stats_reflects_store_changes(client: TestClient):
    """Counts track the live store, not hardcoded numbers."""
    before = client.get("/api/v1/public/stats").json()
    store.students.append(
        {"id": "1RV23CS999", "name": "Test Student", "dept": "CSE", "teamId": ""}
    )
    after = client.get("/api/v1/public/stats").json()
    assert after["total_students"] == before["total_students"] + 1
    assert after["total_teams"] == before["total_teams"]
    assert after["total_mentors"] == before["total_mentors"]
    assert after["total_departments"] == before["total_departments"]
    store.students.pop()
