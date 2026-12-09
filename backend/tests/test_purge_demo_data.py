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
    assert report["deleted"]["audit_logs"]["count"] == 3
    # Exactly the 3 demo seed entries. The admin's own login entry
    # survives now: it is a real audit trail, and actor-name matching
    # (the old rule) deleted it only because the demo admin's name
    # happened to be a seed actor.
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


# --- Task 1 (ff-backend): full fingerprint scan after purge --------------

# Every demo fingerprint the seed can leave: names, emails, ids, handles,
# demo links. Departments are deliberately excluded from the scan — the
# purge never touches them, so the demo department heads
# ("Dr. Meenakshi Sundaram", "Dr. Arvind Kulkarni", ...) remain there
# until the CSV import replaces the departments (see demo_purge.py).
DEMO_FINGERPRINTS = [
    "Aarav Sharma", "Diya Nair", "Rohan Kulkarni", "Ananya Iyer",
    "Karthik Reddy", "Sneha Deshmukh", "Vivaan Mehta", "Ishita Verma",
    "Pranav Bhat", "Meera Krishnan", "Kavya Menon",
    "Prof. Vikramaditya Rao", "Dr. Kavitha Subramanian",
    "Prof. Siddharth Joshi", "Dr. Priya Nair", "Dr. Rajeshwari Deshmukh",
    "NammaTransit", "BeaconMark", "AnnapoornaZero", "LabVault",
    "CampusBus Live GPS Tracker", "Smart Attendance via BLE Beacon",
    "Hostel Mess Feedback & Waste Tracker", "Lab Equipment & Component Booking",
    "Implement live WebSocket bus location stream",
    "Offline GTFS stop cache with SQLite",
    "Design commuter route alert UI cards",
    "BLE permission flow for Android 13/14",
    "Google Maps API key quota exceeded on staging APK",
    "Firebase push notification token refresh failing",
    "Need department BLE hardware beacons for testing",
    "Release keystore signing guidance",
    "rvce.edu.in", "rvce-mdcp", "DemoNammaTransit", "DemoBeaconMark",
    "DemoAnnapoorna", "DemoLabVault",
    # Id-only demo collections (real rows never reuse these ids).
    "RES-01", "RES-02", "RES-03", "RES-04", "ANN-01", "ANN-02",
    # Shared-collection ids NOT reused by the lookalike rows below
    # (T-104 / TSK-401 / TCK-211 / PS-01 / MNT-014 / 1RV23CS014 are
    # reused by real lookalikes, so they legitimately remain — the
    # per-collection counts + survivor assertions above cover them).
    "TSK-402", "TSK-403", "TSK-404",
    "TCK-209", "TCK-204", "TCK-198",
    "PS-02", "PS-03", "PS-04",
    "MNT-019", "MNT-022", "MNT-031",
    "T-108", "T-202", "T-305", "ADM-001", "HOD-CSE",
    "1RV23CS029", "1RV23CS041", "1RV23CS058",
    "1RV23CS072", "1RV23CS084", "1RV23IT019", "1RV23EC033", "1RV23AD011", "1RV23CS091",
    "1RV23CS099",
]


def _add_lookalikes_everywhere() -> None:
    """Real rows sharing demo ids but differing in name/title/email.

    The purge must keep all of these — including in the collections the
    original test did not cover (tasks, tickets, problems, users). A
    lookalike user replaces the demo user row for that id (users are
    keyed by id), exactly as the CSV import would.
    """
    store.tasks.append(
        {"id": "TSK-401", "teamId": "T-104", "title": "Real task 401", "due": "2027-01-01",
         "status": "In progress", "progress": 10, "assignees": [], "evidence": "",
         "comments": [], "history": []}
    )
    store.tickets.append(
        {"id": "TCK-211", "teamId": "T-104", "title": "Real ticket 211", "category": "Other",
         "priority": "Low", "status": "Open", "createdBy": "Real Student",
         "assignedTo": "Real Mentor", "image": "", "desc": "", "timeline": []}
    )
    store.problems.append(
        {"id": "PS-01", "title": "Real problem PS-01", "context": "", "problem": "",
         "target": "", "solution": "", "outcome": "", "features": ""}
    )
    real_user = {
        "id": "1RV23CS014", "name": "Real Student", "email": "1rv23cs014@college.edu.in",
        "role": "student", "dept": "CSE", "must_change_password": False,
        "is_active": True, "password_hash": "x",
    }
    store.users_by_id["1RV23CS014"] = real_user
    store.users_by_email.pop("aarav.sharma@rvce.edu.in", None)
    store.users_by_email["1rv23cs014@college.edu.in"] = real_user


def test_purge_removes_every_demo_fingerprint_and_keeps_lookalikes():
    """Seeded demo DB -> purge -> zero demo rows in every collection.

    Row-by-row comparison of demo_purge.py against scripts/seed_demo.py:
    every seeded row is covered (10 students, 4 teams, 4 tasks,
    4 tickets, 4 mentors, 4 problems, 6 users, 4 resources,
    2 announcements, 3 notifications, 3 audit entries). The only
    demo fingerprint left anywhere is in departments, which the purge
    never touches by design.
    """
    _add_real_lookalike_rows()
    _add_lookalikes_everywhere()
    report = purge_demo_data(store, actor="Admin")

    assert report["deleted"]["students"]["count"] == 10
    assert report["deleted"]["teams"]["count"] == 4
    assert report["deleted"]["tasks"]["count"] == 4
    assert report["deleted"]["tickets"]["count"] == 4
    assert report["deleted"]["mentors"]["count"] == 4
    assert report["deleted"]["problems"]["count"] == 4
    # 6 demo users minus the overwritten 1RV23CS014 lookalike = 5.
    assert report["deleted"]["users"]["count"] == 5
    assert report["deleted"]["resources"]["count"] == 4
    assert report["deleted"]["announcements"]["count"] == 2
    assert report["deleted"]["notifications"]["count"] == 3
    assert report["deleted"]["audit_logs"]["count"] == 3

    # No demo fingerprint survives outside departments.
    state = store._export_state()
    state.pop("departments")
    state.pop("milestones")
    state.pop("settings")
    blob = str(state)
    leftovers = [fp for fp in DEMO_FINGERPRINTS if fp in blob]
    assert leftovers == [], leftovers

    # Every lookalike survived.
    assert [s["name"] for s in store.students] == ["Real Student"]
    assert [(t["id"], t["name"]) for t in store.teams] == [("T-104", "Real App (Team 104)")]
    assert [(t["id"], t["title"]) for t in store.tasks] == [("TSK-401", "Real task 401")]
    assert [(t["id"], t["title"]) for t in store.tickets] == [("TCK-211", "Real ticket 211")]
    assert [(m["id"], m["name"]) for m in store.mentors] == [("MNT-014", "Real Mentor")]
    assert [(p["id"], p["title"]) for p in store.problems] == [("PS-01", "Real problem PS-01")]
    assert store.users_by_id["1RV23CS014"]["name"] == "Real Student"
    assert "1rv23cs014@college.edu.in" in store.users_by_email
    assert [r["id"] for r in store.resources] == ["RES-9-a1b2"]
    assert [a["id"] for a in store.announcements] == ["ANN-9-c3d4"]
    assert [n["id"] for n in store.notifications] == ["N-9-e5f6"]

    # Departments untouched (demo heads remain there by design).
    assert len(store.departments) == 4
    assert store.departments[0]["head"] == "Dr. Meenakshi Sundaram"
    # Milestones / settings untouched.
    assert len(store.milestones) == 4
    assert store.settings["teamSize"] == 4
