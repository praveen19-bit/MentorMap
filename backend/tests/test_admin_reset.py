"""Admin password reset, user edit/role/delete (FR-AUTH-04/05, FR-MEN-01)."""
from __future__ import annotations

import pytest
from app.store import store
from conftest import (
    STUDENT_EMAIL,
    STUDENT_PASSWORD,
    admin_headers,
    mentor_headers,
    student_headers,
)
from fastapi import HTTPException


def _audit_actions(client, headers):
    resp = client.get("/api/v1/audit-logs", headers=headers)
    assert resp.status_code == 200, resp.text
    return [(e["action"], e["entity"]) for e in resp.json()["items"]]


def test_admin_can_reset_password_and_temp_password_logs_in(client):
    headers = admin_headers(client)
    resp = client.post("/api/v1/admin/users/1RV23CS014/reset-password", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    temp = body["temporaryPassword"]
    # The initial password for a student is their roll number.
    assert temp == "1RV23CS014"
    assert body["must_change_password"] is True
    # The temporary password works for login (by student id too) and the
    # account is flagged as must-change-password.
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "1RV23CS014", "password": temp},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["must_change_password"] is True
    # The old password no longer works.
    assert client.post(
        "/api/v1/auth/login",
        json={"email": STUDENT_EMAIL, "password": STUDENT_PASSWORD},
    ).status_code == 401
    # The reset is audit-logged (and the password itself is not in the log).
    actions = _audit_actions(client, headers)
    assert ("reset_password", "1RV23CS014") in actions
    # The temporary password equals the roll number, so it legitimately
    # appears as the audit entity — but never as a logged credential:
    # no audit summary contains it.
    assert not any(temp in (e.get("summary") or "") for e in store.audit_logs)


def test_reset_password_requires_admin_and_known_user(client):
    assert client.post(
        "/api/v1/admin/users/1RV23CS014/reset-password",
        headers=student_headers(client),
    ).status_code == 403
    assert client.post(
        "/api/v1/admin/users/NOPE/reset-password",
        headers=admin_headers(client),
    ).status_code == 404


def test_change_role_is_validated_and_audit_logged(client):
    headers = admin_headers(client)
    resp = client.patch(
        "/api/v1/admin/users/MNT-022/role",
        json={"role": "department_head"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["role"] == "department_head"
    assert store.users_by_id["MNT-022"]["role"] == "department_head"
    entry = next(e for e in store.audit_logs if e["action"] == "change_role")
    assert "mentor -> department_head" in entry["summary"]
    # Invalid role rejected; non-admin rejected.
    assert client.patch(
        "/api/v1/admin/users/MNT-022/role",
        json={"role": "superuser"},
        headers=headers,
    ).status_code == 422
    assert client.patch(
        "/api/v1/admin/users/MNT-022/role",
        json={"role": "admin"},
        headers=mentor_headers(client),
    ).status_code == 403


def test_patch_user_mirrors_mentor_and_student_records(client):
    headers = admin_headers(client)
    resp = client.patch(
        "/api/v1/admin/users/MNT-014",
        json={"name": "Prof. Vikram Rao", "dept": "IT"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["name"] == "Prof. Vikram Rao"
    mentor = next(m for m in store.mentors if m["id"] == "MNT-014")
    assert mentor["name"] == "Prof. Vikram Rao" and mentor["dept"] == "IT"
    entry = next(e for e in store.audit_logs if e["action"] == "update_user")
    assert "Prof. Vikramaditya Rao" in entry["summary"] and "Prof. Vikram Rao" in entry["summary"]
    # Student record mirrors too.
    resp = client.patch(
        "/api/v1/admin/users/1RV23CS014",
        json={"name": "Aarav S"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert store.get_student("1RV23CS014")["name"] == "Aarav S"
    # Email uniqueness is enforced (another user's address -> 409).
    resp = client.patch(
        "/api/v1/admin/users/MNT-014",
        json={"email": "siddharth.j@rvce.edu.in"},
        headers=headers,
    )
    assert resp.status_code == 409, resp.text


def test_delete_user_removes_linked_records_and_guards(client):
    headers = admin_headers(client)
    created = client.post(
        "/api/v1/admin/users",
        json={"name": "Temp Mentor", "email": "temp.mentor@rvce.edu.in", "role": "mentor", "dept": "CSE"},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    user_id = created.json()["id"]
    assert any(m["id"] == user_id for m in store.mentors)
    resp = client.delete(f"/api/v1/admin/users/{user_id}", headers=headers)
    assert resp.status_code == 200, resp.text
    assert user_id not in store.users_by_id
    assert not any(m["id"] == user_id for m in store.mentors)
    assert ("delete_user", user_id) in _audit_actions(client, headers)
    # Unknown user -> 404; deleting yourself -> 400.
    assert client.delete("/api/v1/admin/users/NOPE", headers=headers).status_code == 404
    resp = client.delete("/api/v1/admin/users/ADM-001", headers=headers)
    assert resp.status_code == 400, resp.text
    assert "own account" in resp.json()["detail"]


def test_delete_last_admin_guard(client):
    """The last-admin guard is defence-in-depth: through the API the
    caller is always an admin, so it is exercised by calling the
    endpoint function directly with a caller that is not the target."""
    from app.routers.admin import delete_admin_user

    with pytest.raises(HTTPException) as exc:
        delete_admin_user("ADM-001", current_user={"id": "ADM-999", "name": "Other", "role": "admin"})
    assert exc.value.status_code == 400
    assert "last remaining admin" in exc.value.detail
