"""API-level role journeys (tests workstream, task 1 — executable
fallback for the Playwright browser journeys in frontend/e2e/).

The browser journeys drive the same flows through the real UI; these
tests drive the same flows through the API so they run in any
environment (including this sandbox's pytest run) and pin the
server-side behaviour the UI depends on. Each journey: log in as the
role -> open the role's key page -> perform the role's key action.

* student: login -> bootstrap (home data) -> create a support ticket
  on their own team.
* mentor: login -> bootstrap -> review (approve) a task on a team they
  mentor.
* department head: login -> bootstrap -> department overview (teams in
  their department).
* admin: login -> overview -> list users -> reset a student's password
  (full reset flow is covered in test_admin_reset_e2e.py; here it is
  the admin journey's key action).
"""
from __future__ import annotations

from tests.conftest import (
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    MENTOR_EMAIL,
    MENTOR_PASSWORD,
    STUDENT_EMAIL,
    STUDENT_PASSWORD,
)

HOD_EMAIL = "hod.cse@rvce.edu.in"
HOD_PASSWORD = "Hod@123"


def _login(client, email: str, password: str) -> tuple[dict[str, str], dict]:
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, body["user"]


def _bootstrap(client, headers):
    resp = client.get("/api/v1/bootstrap", headers=headers)
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_student_journey_login_home_create_ticket(client):
    headers, user = _login(client, STUDENT_EMAIL, STUDENT_PASSWORD)
    assert user["role"] == "student"
    assert user["teamId"] == "T-104"
    data = _bootstrap(client, headers)
    assert any(t["id"] == "T-104" for t in data["teams"])
    assert any(t["id"] == "TSK-401" for t in data["tasks"])

    # Key action: open a support ticket on their own team.
    resp = client.post(
        "/api/v1/tickets",
        json={
            "teamId": "T-104",
            "title": "E2E test ticket: emulator will not start",
            "category": "Mobile SDK",
            "priority": "Medium",
            "desc": "Created by the API role-journey test.",
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    ticket = resp.json()
    assert ticket["status"] == "Open"
    assert ticket["createdBy"] == "Aarav Sharma"
    # The ticket is visible to the student afterwards.
    mine = client.get("/api/v1/tickets", headers=headers).json()["items"]
    assert any(t["id"] == ticket["id"] for t in mine)


def test_mentor_journey_login_dashboard_review_task(client):
    headers, user = _login(client, MENTOR_EMAIL, MENTOR_PASSWORD)
    assert user["role"] == "mentor"
    data = _bootstrap(client, headers)
    assert any(t["id"] == "T-104" for t in data["teams"])  # teams they mentor
    assert any(t["id"] == "TSK-403" for t in data["tasks"])  # pending review

    # Key action: approve the task that is pending review.
    resp = client.post(
        "/api/v1/tasks/TSK-403/review",
        json={"decision": "approve", "comment": "UI cards look good."},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "Completed"
    # The review is recorded in the task history.
    task = client.get("/api/v1/tasks/TSK-403", headers=headers).json()
    assert any("Reviewed (Completed)" in str(h.get("text", "")) for h in task.get("history", []))


def test_hod_journey_login_dept_overview(client):
    headers, user = _login(client, HOD_EMAIL, HOD_PASSWORD)
    assert user["role"] == "department_head"
    assert user["dept"] == "CSE"
    data = _bootstrap(client, headers)
    assert all(t["dept"] == "CSE" for t in data["teams"])
    assert {t["id"] for t in data["teams"]} == {"T-104", "T-108"}

    # Key page: department overview — CSE teams and their tickets.
    resp = client.get("/api/v1/overview", headers=headers)
    assert resp.status_code == 200, resp.text
    overview = resp.json()
    assert overview["total_teams"] == 2
    assert overview["escalated_tickets"] == 1
    teams = client.get("/api/v1/teams", headers=headers).json()["items"]
    assert teams and all(t["dept"] == "CSE" for t in teams)
    # HOD sees the escalated ticket from their department.
    tickets = client.get("/api/v1/tickets", headers=headers).json()["items"]
    assert any(t["id"] == "TCK-204" and t["status"] == "Escalated" for t in tickets)


def test_admin_journey_login_overview_reset_password(client):
    headers, user = _login(client, ADMIN_EMAIL, ADMIN_PASSWORD)
    assert user["role"] == "admin"
    data = _bootstrap(client, headers)
    assert len(data["students"]) == 10
    assert len(data["teams"]) == 4

    # Key page: portal overview with real counts.
    resp = client.get("/api/v1/overview", headers=headers)
    assert resp.status_code == 200, resp.text
    overview = resp.json()
    assert overview["total_students"] == 10
    assert overview["total_teams"] == 4

    # Key action: reset a student's password (temp password must log
    # in — the full chain is asserted in test_admin_reset_e2e.py).
    resp = client.post("/api/v1/admin/users/1RV23CS014/reset-password", headers=headers)
    assert resp.status_code == 200, resp.text
    temp = resp.json()["temporaryPassword"]
    # The initial password for a student is their roll number.
    assert temp == "1RV23CS014"
    resp = client.post("/api/v1/auth/login", json={"email": STUDENT_EMAIL, "password": temp})
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["must_change_password"] is True
