"""Auth + RBAC tests (audit P0-1, §3.1, §1.15/§3.15)."""
from __future__ import annotations

from conftest import (
    ADMIN_EMAIL,
    OTHER_TEAM_TASK,
    OTHER_TEAM_TICKET,
    STUDENT_EMAIL,
    STUDENT_PASSWORD,
    admin_headers,
    mentor_headers,
    student_headers,
)


def test_reset_password_endpoint_requires_token(client):
    """The old POST /auth/reset-password (unauthenticated reset of any
    account, audit §3.1) is gone: the endpoint now takes a single-use
    emailed token, not an email. Resetting a known account with no
    token — or with a fabricated one — must fail, and the password
    must be unchanged."""
    resp = client.post(
        "/api/v1/auth/reset-password",
        json={"email": ADMIN_EMAIL, "new_password": "pwned"},
    )
    assert resp.status_code in (400, 422), resp.status_code
    resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": "fabricated-token", "new_password": "pwned1234"},
    )
    assert resp.status_code == 400
    assert "Invalid or expired" in resp.json()["detail"]
    # The admin can still log in with the original password.
    from conftest import ADMIN_PASSWORD, login

    login(client, ADMIN_EMAIL, ADMIN_PASSWORD)


def test_login_succeeds_with_seed_user(client):
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": STUDENT_EMAIL, "password": STUDENT_PASSWORD},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["access_token"]
    assert body["user"]["email"] == STUDENT_EMAIL
    assert body["user"]["role"] == "student"
    assert body["user"]["teamId"] == "T-104"


def test_login_fails_with_wrong_password(client):
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": STUDENT_EMAIL, "password": "WrongPassword123"},
    )
    assert resp.status_code == 401


def test_login_fails_for_unknown_email_with_same_status(client):
    """Unknown email returns the same 401 as a wrong password (no user
    enumeration via distinct statuses)."""
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@rvce.edu.in", "password": "Whatever123"},
    )
    assert resp.status_code == 401


def test_health_endpoint(client):
    assert client.get("/health").status_code == 200


def test_student_cannot_access_another_teams_task(client):
    headers = student_headers(client)
    # Own team's task is fine (positive control).
    assert client.get("/api/v1/tasks/TSK-401", headers=headers).status_code == 200
    # Another team's task is forbidden, not merely hidden.
    resp = client.get(f"/api/v1/tasks/{OTHER_TEAM_TASK}", headers=headers)
    assert resp.status_code == 403, resp.text


def test_student_cannot_access_another_teams_ticket(client):
    headers = student_headers(client)
    assert client.get("/api/v1/tickets/TCK-211", headers=headers).status_code == 200
    resp = client.get(f"/api/v1/tickets/{OTHER_TEAM_TICKET}", headers=headers)
    assert resp.status_code == 403, resp.text


def test_student_task_list_contains_only_own_team(client):
    headers = student_headers(client)
    resp = client.get("/api/v1/tasks", headers=headers)
    assert resp.status_code == 200, resp.text
    items = resp.json()["items"]
    assert items, "seed student should see their own team's tasks"
    assert all(t["teamId"] == "T-104" for t in items)


def test_unauthenticated_requests_are_rejected(client):
    assert client.get("/api/v1/tasks").status_code == 401
    assert client.get("/api/v1/auth/me").status_code == 401


def test_admin_and_mentor_logins_work(client):
    assert admin_headers(client)["Authorization"].startswith("Bearer ")
    assert mentor_headers(client)["Authorization"].startswith("Bearer ")
