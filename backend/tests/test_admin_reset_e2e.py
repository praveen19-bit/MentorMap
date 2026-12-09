"""Admin reset flow end-to-end via API (tests workstream, task 4b).

Full chain, beyond the existing ``test_admin_reset.py`` coverage
(which stops at temp-password login): admin resets a user -> the
temporary password logs in with ``must_change_password=True`` -> the
user changes their password -> the new password logs in,
``must_change_password`` is cleared, and the temporary password no
longer works. Also asserts the reset is audit-logged without leaking
the temporary password.
"""
from __future__ import annotations

from app.store import store
from tests.conftest import (
    STUDENT_EMAIL,
    STUDENT_PASSWORD,
    admin_headers,
)


def test_admin_reset_flow_end_to_end(client):
    headers = admin_headers(client)

    # 1. Admin resets the student's password.
    resp = client.post("/api/v1/admin/users/1RV23CS014/reset-password", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    temp = body["temporaryPassword"]
    # The initial password for a student is their roll number.
    assert temp == "1RV23CS014"
    assert body["must_change_password"] is True

    # 2. The temporary password logs in; the account is flagged.
    resp = client.post("/api/v1/auth/login", json={"email": STUDENT_EMAIL, "password": temp})
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["must_change_password"] is True
    temp_headers = {"Authorization": f"Bearer {resp.json()['access_token']}"}
    # The old password is dead from the moment of reset.
    assert client.post(
        "/api/v1/auth/login", json={"email": STUDENT_EMAIL, "password": STUDENT_PASSWORD}
    ).status_code == 401

    # 3. The user changes their password (forced first login: no old
    # password required) and the session is revoked, so they log in
    # again with the new password.
    resp = client.post(
        "/api/v1/auth/change-password",
        json={"new_password": "StudentNew@123"},
        headers=temp_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["must_change_password"] is False
    assert client.post(
        "/api/v1/auth/login", json={"email": STUDENT_EMAIL, "password": "StudentNew@123"}
    ).status_code == 200
    # And the temporary password no longer works.
    assert client.post(
        "/api/v1/auth/login", json={"email": STUDENT_EMAIL, "password": temp}
    ).status_code == 401

    # 4. The reset is audit-logged, and the temporary password never
    # appears in the audit log as a credential. (It equals the roll
    # number, so it legitimately appears as the audit entity — only the
    # summaries are checked here.)
    actions = [
        (e["action"], e["entity"])
        for e in client.get("/api/v1/audit-logs", headers=headers).json()["items"]
    ]
    assert ("reset_password", "1RV23CS014") in actions
    assert ("change_password", "1RV23CS014") in actions
    assert not any(temp in (e.get("summary") or "") for e in store.audit_logs)
