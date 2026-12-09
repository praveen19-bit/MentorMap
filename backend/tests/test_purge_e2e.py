"""Purge end-to-end verification (tests workstream, task 3).

The full demo seed (``scripts/seed_demo.py``, loaded by the conftest
fixture) PLUS real lookalike rows in EVERY collection, then one call to
``POST /api/v1/admin/purge-demo-data``. Asserts, per collection, that
zero demo rows remain (checked in the store AND through the public API
endpoints) and that every real row — including same-id lookalikes —
survives. Also verifies the purged state persists across a reload
(a fresh ``DataStore`` loading the same throwaway DB).

Known precision behaviour of the purge (fixed during integration,
2026-12-09 — previously filed as xfail gaps, now passing tests in
``test_purge_precision_gaps.py``):

* Audit entries match only whole-entry fingerprints (actor, action,
  entity, summary) of the three seed entries, so the purge's own audit
  entry survives a repeat run and real entries by same-named actors
  are kept. A repeat purge is a true no-op (see
  ``test_purge_second_run_deletes_nothing``).
* Users match only on id+name; the old ``@rvce.edu.in`` domain rule is
  gone, so a real college user on that domain is kept.
"""
from __future__ import annotations

from app.demo_purge import (
    DEMO_ANNOUNCEMENT_IDS,
    DEMO_MENTORS,
    DEMO_NOTIFICATION_IDS,
    DEMO_PROBLEMS,
    DEMO_RESOURCE_IDS,
    DEMO_STUDENTS,
    DEMO_TASKS,
    DEMO_TEAMS,
    DEMO_TICKETS,
    DEMO_USERS,
    _is_demo_audit_entry,
)
from app.store import DataStore, store
from tests.conftest import admin_headers, login

DEMO_NAMES = ("Aarav Sharma", "NammaTransit", "BeaconMark", "AnnapoornaZero", "LabVault")


def _add_real_lookalike_rows() -> None:
    """Real rows that share demo ids but differ in name/title, plus real
    rows in the id-only collections. The purge must keep all of these."""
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
    store.tasks.append(
        {
            "id": "TSK-401",
            "teamId": "T-104",
            "title": "Real task with a reused demo id",
            "due": "2026-12-20",
            "status": "Pending",
            "progress": 0,
            "assignees": ["1RV23CS014"],
            "evidence": "",
            "comments": [],
            "history": [],
        }
    )
    store.tickets.append(
        {
            "id": "TCK-211",
            "teamId": "T-104",
            "title": "Real ticket with a reused demo id",
            "category": "API / Backend",
            "priority": "Low",
            "status": "Open",
            "createdBy": "Real Student",
            "assignedTo": "Real Mentor",
            "image": "",
            "desc": "Real.",
            "timeline": [],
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
    store.problems.append(
        {
            "id": "PS-01",
            "title": "Real problem with a reused demo id",
            "context": "Real.",
            "problem": "Real.",
            "target": "Real.",
            "solution": "Real.",
            "outcome": "Real.",
            "features": "Real.",
        }
    )
    # Same id AND same... no: same id, different name, non-demo email
    # domain. The user purge matches id+name OR the demo email domain,
    # so this row must survive on both rules.
    real_user = {
        "id": "1RV23CS014",
        "name": "Real Student",
        "email": "1rv23cs014@college.edu.in",
        "role": "student",
        "dept": "CS",
        "must_change_password": False,
        "is_active": True,
        "password_hash": "x$y",
    }
    store.users_by_id[real_user["id"]] = real_user
    store.users_by_email[real_user["email"]] = real_user
    # A real admin (non-demo email, non-demo name) with a real password.
    # The purge deletes the demo admin who calls it, invalidating their
    # token, so post-purge API checks must log in as this survivor.
    from app.security import hash_password

    real_admin = {
        "id": "ADM-REAL",
        "name": "Real Admin",
        "email": "real.admin@college.edu.in",
        "role": "admin",
        "dept": "All",
        "must_change_password": False,
        "is_active": True,
        "password_hash": hash_password("RealAdmin@123"),
    }
    store.users_by_id[real_admin["id"]] = real_admin
    store.users_by_email[real_admin["email"]] = real_admin
    store.resources.append(
        {"id": "RES-9-a1b2", "title": "Real guide", "category": "Mobile SDK", "stage": "Backend & API", "url": "#", "by": "Real Mentor"}
    )
    store.announcements.append(
        {"id": "ANN-9-c3d4", "title": "Real notice", "body": "Real.", "audience": "All", "at": "Just now", "by": "Admin"}
    )
    store.notifications.append(
        {"id": "N-9-e5f6", "userId": "all", "text": "Real notification", "time": "Just now", "unread": True}
    )
    store.audit_logs.append(
        {"at": "2026-12-09 10:00", "actor": "Real Admin", "action": "login", "entity": "ADM-REAL", "summary": "Signed in (admin)"}
    )


def _assert_no_demo_rows() -> None:
    """Zero demo rows in every collection, checked against the store."""
    assert [r["id"] for r in store.resources if r["id"] in DEMO_RESOURCE_IDS] == []
    assert [a["id"] for a in store.announcements if a["id"] in DEMO_ANNOUNCEMENT_IDS] == []
    assert [n["id"] for n in store.notifications if n["id"] in DEMO_NOTIFICATION_IDS] == []
    assert [s["id"] for s in store.students if DEMO_STUDENTS.get(s["id"]) == s["name"]] == []
    assert [t["id"] for t in store.teams if DEMO_TEAMS.get(t["id"]) == t["name"]] == []
    assert [t["id"] for t in store.tasks if DEMO_TASKS.get(t["id"]) == t["title"]] == []
    assert [t["id"] for t in store.tickets if DEMO_TICKETS.get(t["id"]) == t["title"]] == []
    assert [m["id"] for m in store.mentors if DEMO_MENTORS.get(m["id"]) == m["name"]] == []
    assert [p["id"] for p in store.problems if DEMO_PROBLEMS.get(p["id"]) == p["title"]] == []
    assert [u["id"] for u in store.users_by_id.values() if DEMO_USERS.get(u["id"]) == u["name"]] == []
    assert [u["id"] for u in store.users_by_id.values() if u["email"].endswith("@rvce.edu.in")] == []
    # Audit logs: no demo-seed entry remains (whole-entry fingerprints
    # only — the demo admin's own login entry and the purge's own entry
    # are real audit trails and survive).
    demo_logs = [e for e in store.audit_logs if _is_demo_audit_entry(e)]
    assert demo_logs == [], demo_logs
    assert all(name not in str(store._export_state()) for name in DEMO_NAMES)


def _assert_real_rows_survived() -> None:
    assert [(t["id"], t["name"]) for t in store.teams] == [("T-104", "Real App (Team 104)")]
    assert [(s["id"], s["name"]) for s in store.students] == [("1RV23CS014", "Real Student")]
    assert [(t["id"], t["title"]) for t in store.tasks] == [("TSK-401", "Real task with a reused demo id")]
    assert [(t["id"], t["title"]) for t in store.tickets] == [("TCK-211", "Real ticket with a reused demo id")]
    assert [(m["id"], m["name"]) for m in store.mentors] == [("MNT-014", "Real Mentor")]
    assert [(p["id"], p["title"]) for p in store.problems] == [("PS-01", "Real problem with a reused demo id")]
    assert [(u["id"], u["name"]) for u in store.users_by_id.values()] == [
        ("1RV23CS014", "Real Student"),
        ("ADM-REAL", "Real Admin"),
    ]
    assert [r["id"] for r in store.resources] == ["RES-9-a1b2"]
    assert [a["id"] for a in store.announcements] == ["ANN-9-c3d4"]
    assert [n["id"] for n in store.notifications] == ["N-9-e5f6"]
    assert [e["actor"] for e in store.audit_logs if e["action"] == "login"] == ["Dr. Rajeshwari Deshmukh", "Real Admin"]
    # Never touched by the purge.
    assert len(store.milestones) == 4
    assert store.settings["teamSize"] == 4
    assert len(store.departments) == 4


def test_purge_e2e_via_api_removes_all_demo_and_keeps_real(client):
    _add_real_lookalike_rows()
    assert len(store.students) == 11  # 10 demo + 1 real lookalike
    assert len(store.users_by_id) == 7  # 6 demo users + real admin; real lookalike reuses id 1RV23CS014

    headers = admin_headers(client)
    resp = client.post("/api/v1/admin/purge-demo-data", headers=headers)
    assert resp.status_code == 200, resp.text
    report = resp.json()

    # Demo-only collections: every demo row gone, real rows kept.
    assert report["deleted"]["resources"] == {"count": 4, "ids": ["RES-01", "RES-02", "RES-03", "RES-04"]}
    assert report["deleted"]["announcements"] == {"count": 2, "ids": ["ANN-01", "ANN-02"]}
    assert report["deleted"]["notifications"] == {"count": 3, "ids": ["N1", "N2", "N3"]}
    # Exactly the 3 demo seed audit entries. The admin's own login entry
    # (actor is the demo admin's name) survives: it is a real audit
    # trail, and only whole-entry fingerprints match now.
    assert report["deleted"]["audit_logs"]["count"] == 3
    assert report["deleted"]["students"]["count"] == 10
    assert report["deleted"]["teams"] == {"count": 4, "ids": ["T-104", "T-108", "T-202", "T-305"]}
    assert report["deleted"]["tasks"]["count"] == 4
    assert report["deleted"]["tickets"]["count"] == 4
    assert report["deleted"]["mentors"]["count"] == 4
    assert report["deleted"]["problems"]["count"] == 4
    assert report["deleted"]["users"]["count"] == 5  # 6 demo users minus 1RV23CS014, replaced above by the real lookalike
    assert report["total_deleted"] == sum(v["count"] for v in report["deleted"].values())

    _assert_no_demo_rows()
    _assert_real_rows_survived()

    # The purge deleted the demo admin who called it, so their token is
    # dead (get_current_user requires the user to still exist). Log in
    # as the surviving real admin for the API checks below.
    assert client.post(
        "/api/v1/auth/login",
        json={"email": "admin@rvce.edu.in", "password": "Admin@123"},
    ).status_code == 401  # demo admin is gone
    real_headers = login(client, "real.admin@college.edu.in", "RealAdmin@123")
    headers = real_headers

    # The same checks through the API: no demo row is reachable, and
    # every real lookalike row is.
    students = client.get("/api/v1/students", headers=headers).json()["items"]
    assert [(s["id"], s["name"]) for s in students] == [("1RV23CS014", "Real Student")]
    users = client.get("/api/v1/admin/users", headers=headers).json()
    assert [u["id"] for u in users["items"]] == ["1RV23CS014", "ADM-REAL"]
    teams = client.get("/api/v1/teams", headers=headers).json()["items"]
    assert [(t["id"], t["name"]) for t in teams] == [("T-104", "Real App (Team 104)")]
    tasks = client.get("/api/v1/tasks", headers=headers).json()["items"]
    assert [(t["id"], t["title"]) for t in tasks] == [("TSK-401", "Real task with a reused demo id")]
    tickets = client.get("/api/v1/tickets", headers=headers).json()["items"]
    assert [(t["id"], t["title"]) for t in tickets] == [("TCK-211", "Real ticket with a reused demo id")]
    mentors = client.get("/api/v1/mentors", headers=headers).json()["items"]
    assert [(m["id"], m["name"]) for m in mentors] == [("MNT-014", "Real Mentor")]
    problems = client.get("/api/v1/problems", headers=headers).json()["items"]
    assert [(p["id"], p["title"]) for p in problems] == [("PS-01", "Real problem with a reused demo id")]
    resources = client.get("/api/v1/resources", headers=headers).json()["items"]
    assert [r["id"] for r in resources] == ["RES-9-a1b2"]
    audit = client.get("/api/v1/audit-logs", headers=headers).json()["items"]
    # Newest first: the real admin's login, the failed login probe for
    # the deleted demo admin (login_failed is itself audit-logged),
    # the purge entry, the demo admin's own login entry (a real audit
    # trail — it survives now), and the manually-added "Real Admin"
    # login entry.
    assert [e["action"] for e in audit] == ["login", "login_failed", "purge_demo_data", "login", "login"]
    assert [e["actor"] for e in audit] == [
        "Real Admin",
        "admin@rvce.edu.in",
        "Dr. Rajeshwari Deshmukh",
        "Dr. Rajeshwari Deshmukh",
        "Real Admin",
    ]

    # The purged state persists: a fresh DataStore loading the same
    # throwaway DB still has zero demo rows and the real rows intact.
    reloaded = DataStore()
    reloaded.load_from_db()
    assert all(
        name not in str(reloaded._export_state()) for name in DEMO_NAMES
    )
    assert [(s["id"], s["name"]) for s in reloaded.students] == [("1RV23CS014", "Real Student")]
    assert [(t["id"], t["name"]) for t in reloaded.teams] == [("T-104", "Real App (Team 104)")]
    assert sorted(u["id"] for u in reloaded.users_by_id.values()) == ["1RV23CS014", "ADM-REAL"]
    assert len(reloaded.milestones) == 4


def test_purge_second_run_deletes_nothing(client):
    """Repeat purge via the API is a true no-op (idempotent).

    Audit entries match only whole-entry fingerprints now, so the first
    purge's own audit entry survives a second run — previously the
    actor-name rule deleted it because its actor is the demo admin's
    name. The demo admin is deleted by the first purge, so their token
    is dead for the second call; the second purge runs as a surviving
    real admin (created below).
    """
    _add_real_lookalike_rows()
    demo_headers = admin_headers(client)
    first = client.post("/api/v1/admin/purge-demo-data", headers=demo_headers)
    assert first.status_code == 200, first.text
    assert first.json()["total_deleted"] > 0
    # The first purge deletes exactly the 3 demo seed audit entries; the
    # demo admin's own login entry survives as a real audit trail.
    assert first.json()["deleted"]["audit_logs"]["count"] == 3

    real_headers = login(client, "real.admin@college.edu.in", "RealAdmin@123")
    second = client.post("/api/v1/admin/purge-demo-data", headers=real_headers)
    assert second.status_code == 200, second.text
    report = second.json()
    for name in ("resources", "announcements", "notifications", "students", "teams", "tasks", "tickets", "mentors", "problems", "users"):
        assert report["deleted"][name]["count"] == 0, (name, report["deleted"][name])
    # Nothing is deleted on the second run — including audit logs: the
    # first purge's own entry survives.
    assert report["deleted"]["audit_logs"]["count"] == 0
    assert report["total_deleted"] == 0
    # Remaining audit entries, newest first: the second purge's own
    # entry (actor "Real Admin"), the real admin's login, the FIRST
    # purge's own entry (actor is the demo admin's name — it survives
    # now), the demo admin's own login entry (a real audit trail), and
    # the manually-added "Real Admin" login entry from the lookalikes.
    assert [e["action"] for e in store.audit_logs] == ["purge_demo_data", "login", "purge_demo_data", "login", "login"]
    assert [e["actor"] for e in store.audit_logs] == ["Real Admin", "Real Admin", "Dr. Rajeshwari Deshmukh", "Dr. Rajeshwari Deshmukh", "Real Admin"]
    assert any(e["entity"] == "ADM-REAL" for e in store.audit_logs)
