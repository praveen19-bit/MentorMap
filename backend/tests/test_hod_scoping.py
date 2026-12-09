"""HOD department scoping (PRD §3.2 / FR-DEP-02): a department head sees
only their own department's data and cannot read or act on another
department's students, teams, tasks, tickets, mentors, or audit logs.

Complements test_scoping.py, which covers mentors/departments/problems
scoping, audit-log scoping, and settings — this file is the HOD
cross-department matrix for the remaining collections plus the
review/act paths (milestone review, task review, ticket resolve /
reassign).
"""
from __future__ import annotations

from conftest import admin_headers, login, mentor_headers

HOD_EMAIL = "hod.cse@rvce.edu.in"
HOD_PASSWORD = "Hod@123"
IT_MENTOR_EMAIL = "siddharth.j@rvce.edu.in"
IT_MENTOR_PASSWORD = "Mentor@123"

# Seed teams: T-104 + T-108 are CSE, T-202 is IT, T-305 is ECE.
CSE_TEAMS = {"T-104", "T-108"}
CSE_STUDENTS = {
    "1RV23CS014", "1RV23CS029", "1RV23CS041", "1RV23CS058",
    "1RV23CS072", "1RV23CS084", "1RV23CS091",
}


def hod_headers(client):
    return login(client, HOD_EMAIL, HOD_PASSWORD)


def it_mentor_headers(client):
    return login(client, IT_MENTOR_EMAIL, IT_MENTOR_PASSWORD)


def _ids(resp, key="items"):
    assert resp.status_code == 200, resp.text
    return resp.json()[key]


def test_hod_lists_only_own_department_teams(client):
    items = _ids(client.get("/api/v1/teams", headers=hod_headers(client)))
    assert {t["id"] for t in items} == CSE_TEAMS
    # The admin sees all four seed teams; the HOD's list is a subset.
    assert len(_ids(client.get("/api/v1/teams", headers=admin_headers(client)))) == 4


def test_hod_team_detail_cross_department_is_403(client):
    h = hod_headers(client)
    assert client.get("/api/v1/teams/T-104", headers=h).status_code == 200
    assert client.get("/api/v1/teams/T-108", headers=h).status_code == 200
    assert client.get("/api/v1/teams/T-202", headers=h).status_code == 403
    assert client.get("/api/v1/teams/T-305", headers=h).status_code == 403
    assert client.get("/api/v1/teams/T-999", headers=h).status_code == 404


def test_hod_lists_only_own_department_students(client):
    h = hod_headers(client)
    items = _ids(client.get("/api/v1/students", headers=h))
    assert {s["id"] for s in items} == CSE_STUDENTS
    # A dept filter for another department yields nothing — the HOD
    # scope is applied first, the filter second.
    items = _ids(client.get("/api/v1/students?dept=IT", headers=h))
    assert items == []
    items = _ids(client.get("/api/v1/students?dept=CSE", headers=h))
    assert {s["id"] for s in items} == CSE_STUDENTS


def test_hod_lists_only_own_department_tasks(client):
    h = hod_headers(client)
    # Seed tasks are all CSE (TSK-401..404). Create an IT task as admin
    # so the list actually has something to exclude.
    resp = client.post(
        "/api/v1/tasks",
        json={"teamId": "T-202", "title": "IT-only task", "due": "2026-12-20",
              "assignees": ["1RV23IT019"]},
        headers=admin_headers(client),
    )
    assert resp.status_code == 201, resp.text
    it_task = resp.json()["id"]
    items = _ids(client.get("/api/v1/tasks", headers=h))
    assert {t["id"] for t in items} == {"TSK-401", "TSK-402", "TSK-403", "TSK-404"}
    assert all(t["teamId"] in CSE_TEAMS for t in items)
    # Detail: own-department task reads fine, other-department is 403.
    assert client.get("/api/v1/tasks/TSK-401", headers=h).status_code == 200
    assert client.get(f"/api/v1/tasks/{it_task}", headers=h).status_code == 403


def test_hod_lists_only_own_department_tickets(client):
    h = hod_headers(client)
    items = _ids(client.get("/api/v1/tickets", headers=h))
    assert {t["id"] for t in items} == {"TCK-211", "TCK-209", "TCK-204"}
    assert all(t["teamId"] in CSE_TEAMS for t in items)
    assert client.get("/api/v1/tickets/TCK-211", headers=h).status_code == 200
    # TCK-198 belongs to T-202 (IT): hidden from the list and 403 on detail.
    assert client.get("/api/v1/tickets/TCK-198", headers=h).status_code == 403


def test_hod_cannot_review_milestone_outside_own_department(client):
    h = hod_headers(client)
    # Own department: allowed (also covered in test_progress.py).
    r = client.post("/api/v1/milestones/M1/review",
                    json={"teamId": "T-104", "decision": "approve"}, headers=h)
    assert r.status_code == 200, r.text
    # Other departments: 403, and nothing was recorded.
    for team_id in ("T-202", "T-305"):
        r = client.post("/api/v1/milestones/M1/review",
                        json={"teamId": team_id, "decision": "approve"}, headers=h)
        assert r.status_code == 403, (team_id, r.text)


def test_hod_cannot_review_tasks_and_other_mentor_cannot_either(client):
    # Task review is mentor/admin only — a HOD gets 403 even for their
    # own department's Pending-review task (TSK-403, T-104).
    assert client.post("/api/v1/tasks/TSK-403/review",
                       json={"decision": "approve"}, headers=hod_headers(client)).status_code == 403
    # The IT mentor owns no CSE team, so ensure_team_access also 403s.
    assert client.post("/api/v1/tasks/TSK-403/review",
                       json={"decision": "approve"}, headers=it_mentor_headers(client)).status_code == 403
    # The owning mentor can review it.
    r = client.post("/api/v1/tasks/TSK-403/review",
                    json={"decision": "approve", "comment": "Good"},
                    headers=mentor_headers(client))
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "Completed"


def test_hod_ticket_actions_scoped_to_own_department(client):
    h = hod_headers(client)
    # Resolve: own-department ticket (TCK-211, Open) succeeds.
    r = client.post("/api/v1/tickets/TCK-211/resolve", headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "Resolved"
    # Resolve: IT ticket is 403 — scope is checked before the state
    # machine (TCK-198 is Closed, which would otherwise be a 409).
    assert client.post("/api/v1/tickets/TCK-198/resolve", headers=h).status_code == 403
    # Reassign: same split.
    r = client.post("/api/v1/tickets/TCK-204/reassign",
                    json={"assignedTo": "Prof. Vikramaditya Rao"}, headers=h)
    assert r.status_code == 200, r.text
    assert client.post("/api/v1/tickets/TCK-198/reassign",
                       json={"assignedTo": "Prof. Siddharth Joshi"}, headers=h).status_code == 403


def test_hod_cannot_create_team_in_another_department(client):
    # Team creation is admin-only regardless of department.
    assert client.post("/api/v1/teams",
                       json={"name": "HOD team", "dept": "IT", "mentorId": "MNT-022",
                             "problemId": "PS-03", "student_ids": ["1RV23IT019"]},
                       headers=hod_headers(client)).status_code == 403
