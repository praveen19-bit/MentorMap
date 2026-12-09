"""Tests for the demo-data purge (PR: purge-demo-data).

The demo seed used to live in ``store.reset()`` and leaked into the Neon
production database. The seed now lives in ``scripts/seed_demo.py``
(dev/tests only) and ``POST /api/v1/admin/purge-demo-data`` removes the
rows it left behind. The CSV import reuses ids like ``T-104`` and
``MNT-014`` for real rows, so the purge must only delete a row in the
shared collections when BOTH its id AND its name match the demo seed.
"""
from __future__ import annotations

from app.demo_purge import purge_demo_data
from app.main import app
from app.store import store
from fastapi.testclient import TestClient
from tests.conftest import admin_headers, student_headers

DEMO_NAMES = ("Aarav Sharma", "NammaTransit", "BeaconMark", "AnnapoornaZero", "LabVault")


def _add_real_lookalike_rows() -> None:
    """Real CSV-like rows that share ids with demo rows but differ in name.

    The purge must keep all of these: id-only matching would delete real
    college data.
    """
    store.teams.append(
        {
            "id": "T-104",
            "name": "Real App (Team 104)",
            "dept": "CS",
            "mentorId": "MNT-001",
            "problemId": "PS-104",
            "milestone": "Problem & Wireframes",
            "progress": 25,
            "status": "Active",
            "whatsapp": "",
            "github": "",
            "submission": {"status": "Missing"},
        }
    )
    store.students.append(
        {
            "id": "1RV23CS014",
            "name": "Real Student",
            "email": "1rv23cs014@college.edu.in",
            "phone": "",
            "dept": "CS",
            "year": 3,
            "section": "A",
            "teamId": "T-104",
            "roleInTeam": "Leader",
            "github": "real-student",
        }
    )
    store.mentors.append(
        {
            "id": "MNT-014",
            "name": "Real Mentor",
            "email": "real.mentor@college.edu.in",
            "dept": "CS",
            "assignedTeams": 1,
            "maxTeams": 25,
            "openTickets": 0,
        }
    )
    # Real rows in the id-only collections use next_id() ids, never the
    # demo ids RES-01 / ANN-01 / N1 — they must survive too.
    store.resources.append(
        {"id": "RES-9-a1b2", "title": "Real guide", "category": "Mobile SDK", "stage": "Backend & API", "url": "#", "by": "Real Mentor"}
    )
    store.announcements.append(
        {"id": "ANN-9-c3d4", "title": "Real notice", "body": "Real.", "audience": "All", "at": "Just now", "by": "Admin"}
    )
    store.notifications.append(
        {"id": "N-9-e5f6", "userId": "all", "text": "Real notification", "time": "Just now", "unread": True}
    )


def test_purge_removes_demo_rows_and_keeps_real_rows(client):
    _add_real_lookalike_rows()
    assert len(store.resources) == 5  # 4 demo + 1 real
    assert len(store.students) == 11  # 10 demo + 1 real

    resp = client.post("/api/v1/admin/purge-demo-data", headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    report = resp.json()

    # Demo-only collections: every demo row gone, real rows kept.
    assert report["deleted"]["resources"] == {"count": 4, "ids": ["RES-01", "RES-02", "RES-03", "RES-04"]}
    assert report["deleted"]["announcements"] == {"count": 2, "ids": ["ANN-01", "ANN-02"]}
    assert report["deleted"]["notifications"] == {"count": 3, "ids": ["N1", "N2", "N3"]}
    assert report["deleted"]["audit_logs"]["count"] == 4
    # 3 demo seed entries + the admin's own login entry, whose actor is
    # the demo admin's name (auth.login logs every sign-in).
    assert [r["id"] for r in store.resources] == ["RES-9-a1b2"]
    assert [a["id"] for a in store.announcements] == ["ANN-9-c3d4"]
    assert [n["id"] for n in store.notifications] == ["N-9-e5f6"]

    # Shared collections: demo rows gone only on id AND name match.
    assert report["deleted"]["students"]["count"] == 10
    assert report["deleted"]["teams"] == {"count": 4, "ids": ["T-104", "T-108", "T-202", "T-305"]}
    assert report["deleted"]["tasks"]["count"] == 4
    assert report["deleted"]["tickets"]["count"] == 4
    assert report["deleted"]["mentors"]["count"] == 4
    assert report["deleted"]["problems"]["count"] == 4
    assert report["deleted"]["users"]["count"] == 6  # all demo users, incl. the caller
    assert [s["name"] for s in store.students] == ["Real Student"]
    assert [(t["id"], t["name"]) for t in store.teams] == [("T-104", "Real App (Team 104)")]
    assert [(m["id"], m["name"]) for m in store.mentors] == [("MNT-014", "Real Mentor")]
    assert store.tasks == [] and store.tickets == [] and store.problems == []

    # Never touched.
    assert len(store.milestones) == 4
    assert store.settings["teamSize"] == 4
    assert len(store.departments) == 4
    assert all(name not in str(store._export_state()) for name in DEMO_NAMES)
    assert report["total_deleted"] == sum(v["count"] for v in report["deleted"].values())

    # The purge itself is audited (and the entry survives this run).
    assert store.audit_logs[0]["action"] == "purge_demo_data"


def test_purge_requires_admin(client):
    resp = client.post("/api/v1/admin/purge-demo-data", headers=student_headers(client))
    assert resp.status_code == 403
    # A fresh client: TestClient keeps the previous call's Authorization
    # header, so an unauthenticated call must use a new client.
    resp = TestClient(app).post("/api/v1/admin/purge-demo-data")
    assert resp.status_code == 401
    # Nothing was deleted by the rejected calls.
    assert len(store.resources) == 4
    assert len(store.students) == 10


def test_purge_is_idempotent():
    first = purge_demo_data(store, actor="Admin")
    assert first["total_deleted"] == 4 + 2 + 3 + 3 + 10 + 4 + 4 + 4 + 4 + 4 + 6
    second = purge_demo_data(store, actor="Admin")
    assert second["total_deleted"] == 0
    assert all(v["count"] == 0 for v in second["deleted"].values())


def test_reset_loads_no_demo_data():
    """Production reset/init must load no demo data (PR task 1).

    ``reset()`` starts from empty collections; the demo fixture is only
    loaded afterwards by ``load_from_db()`` in dev/test environments.
    """
    store.reset(persist=False)
    state = store._export_state()
    assert state["students"] == []
    assert state["teams"] == []
    assert state["tasks"] == []
    assert state["tickets"] == []
    assert state["resources"] == []
    assert state["announcements"] == []
    assert state["notifications"] == []
    assert state["audit_logs"] == []
    assert state["users"] == []
    assert all(name not in str(state) for name in DEMO_NAMES)
    assert "rvce.edu.in" not in str(state)
    # Defaults survive: milestones and settings.
    assert [m["id"] for m in state["milestones"]] == ["M1", "M2", "M3", "M4"]
    assert state["settings"]["teamSize"] == 4

    # The dev fixture still works when explicitly loaded (tests/local dev).
    from scripts.seed_demo import main as seed_demo

    seed_demo(store)
    assert any(s["name"] == "Aarav Sharma" for s in store.students)
    assert any(t["name"] == "NammaTransit" for t in store.teams)


def test_init_empty_production_loads_no_demo_data():
    """A fresh production DB starts empty (no demo data, no users)."""
    store._init_empty_production()
    state = store._export_state()
    assert state["students"] == [] and state["teams"] == [] and state["users"] == []
    assert state["resources"] == [] and state["announcements"] == []
    assert all(name not in str(state) for name in DEMO_NAMES)
    assert [m["id"] for m in state["milestones"]] == ["M1", "M2", "M3", "M4"]
