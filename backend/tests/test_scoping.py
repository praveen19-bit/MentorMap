"""Scoping leaks + login by student ID (FR-MEN-03, FR-DEP-02, FR-AUTH-03/06)."""
from __future__ import annotations

from app.store import store
from conftest import (
    STUDENT_EMAIL,
    STUDENT_PASSWORD,
    admin_headers,
    login,
    mentor_headers,
    student_headers,
)

HOD_EMAIL = "hod.cse@rvce.edu.in"
HOD_PASSWORD = "Hod@123"
IT_MENTOR_EMAIL = "siddharth.j@rvce.edu.in"
IT_MENTOR_PASSWORD = "Mentor@123"


def hod_headers(client):
    return login(client, HOD_EMAIL, HOD_PASSWORD)


def it_mentor_headers(client):
    return login(client, IT_MENTOR_EMAIL, IT_MENTOR_PASSWORD)


def test_mentors_scoped_to_own_department(client):
    resp = client.get("/api/v1/mentors", headers=student_headers(client))
    assert resp.status_code == 200, resp.text
    assert {m["id"] for m in resp.json()["items"]} == {"MNT-014", "MNT-019"}
    resp = client.get("/api/v1/mentors", headers=it_mentor_headers(client))
    assert {m["id"] for m in resp.json()["items"]} == {"MNT-022"}
    resp = client.get("/api/v1/mentors", headers=hod_headers(client))
    assert {m["id"] for m in resp.json()["items"]} == {"MNT-014", "MNT-019"}
    resp = client.get("/api/v1/mentors", headers=admin_headers(client))
    assert len(resp.json()["items"]) == 4


def test_departments_and_problems_scoped_for_students_and_mentors(client):
    resp = client.get("/api/v1/departments", headers=student_headers(client))
    assert [d["id"] for d in resp.json()["items"]] == ["CSE"]
    resp = client.get("/api/v1/departments", headers=it_mentor_headers(client))
    assert [d["id"] for d in resp.json()["items"]] == ["IT"]
    assert len(client.get("/api/v1/departments", headers=admin_headers(client)).json()["items"]) == 4
    # Seed problems carry no dept, so they stay visible to everyone;
    # a dept-tagged problem is hidden from other departments.
    store.problems.append({"id": "PS-99", "title": "IT only", "dept": "IT",
                           "context": "", "problem": "x", "target": "", "solution": "",
                           "outcome": "", "features": ""})
    resp = client.get("/api/v1/problems", headers=student_headers(client))
    assert "PS-99" not in [p["id"] for p in resp.json()["items"]]
    resp = client.get("/api/v1/problems", headers=it_mentor_headers(client))
    assert "PS-99" in [p["id"] for p in resp.json()["items"]]


def test_audit_logs_hod_scoping_and_pagination(client):
    admin = admin_headers(client)
    # Seed audit entries carry no dept: visible to admins only. Login
    # entries are dept-tagged from the actor's user row, so the HOD sees
    # their own login entry (dept CSE) but not the seed entries.
    # (3 seed entries + the HOD login that just happened.)
    resp = client.get("/api/v1/audit-logs", headers=hod_headers(client))
    assert resp.status_code == 200, resp.text
    assert [e["action"] for e in resp.json()["items"]] == ["login"]
    resp = client.get("/api/v1/audit-logs", headers=admin)
    assert len(resp.json()["items"]) == 5
    assert resp.json()["page_size"] == 50  # default page size
    # Entries carrying a dept are visible to that department's HOD only.
    store.audit_logs.insert(0, {"at": "2026-12-09 10:00", "actor": "X", "action": "test_cse",
                                "entity": "x", "summary": "y", "dept": "CSE"})
    store.audit_logs.insert(0, {"at": "2026-12-09 10:00", "actor": "X", "action": "test_it",
                                "entity": "x", "summary": "y", "dept": "IT"})
    resp = client.get("/api/v1/audit-logs", headers=hod_headers(client))
    # Newest first: the fresh HOD login, then test_cse, then the earlier
    # HOD login; test_it (dept IT) and the admin login (dept All) hidden.
    assert [e["action"] for e in resp.json()["items"]] == ["login", "test_cse", "login"]
    # Pagination: page_size is honoured; above the 100 max FastAPI
    # rejects the request (422) before the handler runs.
    # (Total is 8: 3 seed + 3 logins + 2 inserted dept entries.)
    resp = client.get("/api/v1/audit-logs?page=1&page_size=2", headers=admin)
    assert len(resp.json()["items"]) == 2 and resp.json()["total"] == 8
    resp = client.get("/api/v1/audit-logs?page_size=100", headers=admin)
    assert resp.json()["page_size"] == 100
    assert client.get("/api/v1/audit-logs?page_size=500", headers=admin).status_code == 422
    # Students cannot list audit logs at all.
    assert client.get("/api/v1/audit-logs", headers=student_headers(client)).status_code == 403


def test_settings_admin_only(client):
    assert client.get("/api/v1/settings", headers=student_headers(client)).status_code == 403
    assert client.get("/api/v1/settings", headers=mentor_headers(client)).status_code == 403
    assert client.get("/api/v1/settings", headers=hod_headers(client)).status_code == 403
    assert client.get("/api/v1/settings", headers=admin_headers(client)).status_code == 200


def test_login_by_student_id_and_mentor_id(client):
    # Student ID / roll number (upper- or lower-case) logs in.
    for identifier in ("1RV23CS014", "1rv23cs014"):
        resp = client.post("/api/v1/auth/login", json={"email": identifier, "password": STUDENT_PASSWORD})
        assert resp.status_code == 200, (identifier, resp.text)
        assert resp.json()["user"]["id"] == "1RV23CS014"
    # Mentor/HOD ids work too.
    resp = client.post("/api/v1/auth/login", json={"email": "MNT-014", "password": "Mentor@123"})
    assert resp.status_code == 200, resp.text
    # Wrong password for an id, and unknown ids, are plain 401s.
    assert client.post("/api/v1/auth/login",
                       json={"email": "1RV23CS014", "password": "Wrong123"}).status_code == 401
    assert client.post("/api/v1/auth/login",
                       json={"email": "1RV99XX000", "password": "Whatever123"}).status_code == 401
    # Email login is unchanged.
    resp = client.post("/api/v1/auth/login", json={"email": STUDENT_EMAIL, "password": STUDENT_PASSWORD})
    assert resp.status_code == 200


def test_failed_logins_and_forgot_password_are_audit_logged(client):
    assert client.post("/api/v1/auth/login",
                       json={"email": "1RV23CS014", "password": "Wrong123"}).status_code == 401
    entry = next(e for e in store.audit_logs if e["action"] == "login_failed")
    assert entry["actor"] == "1rv23cs014"  # identifier as supplied, normalised
    assert "Wrong123" not in str(store.audit_logs)
    resp = client.post("/api/v1/auth/forgot-password", json={"email": "aarav.sharma@rvce.edu.in"})
    assert resp.status_code == 200, resp.text
    assert "not available yet" in resp.json()["message"]
    entry = next(e for e in store.audit_logs if e["action"] == "password_reset_requested")
    assert entry["actor"] == "aarav.sharma@rvce.edu.in"


def test_create_department_and_validated_head_assignment(client):
    headers = admin_headers(client)
    resp = client.post("/api/v1/departments",
                       json={"id": "ME", "name": "Mechanical Engg"}, headers=headers)
    assert resp.status_code == 201, resp.text
    assert resp.json()["id"] == "ME"
    # Duplicate id -> 409.
    assert client.post("/api/v1/departments",
                       json={"id": "ME", "name": "Again"}, headers=headers).status_code == 409
    # Head must be an existing department_head user id.
    assert client.patch("/api/v1/departments/ME/head", json={"head": "Dr. Nobody"},
                        headers=headers).status_code == 404
    assert client.patch("/api/v1/departments/ME/head", json={"head": "MNT-014"},
                        headers=headers).status_code == 400  # a mentor, not a HOD
    resp = client.patch("/api/v1/departments/ME/head", json={"head": "HOD-CSE"}, headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["head"] == "Dr. Meenakshi Sundaram"
    assert any(e["action"] == "assign_dept_head" for e in store.audit_logs)
    assert client.patch("/api/v1/departments/ME/head", json={"head": "HOD-CSE"},
                        headers=student_headers(client)).status_code == 403
