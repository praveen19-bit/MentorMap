"""Announcement audience filtering + resources CRUD (FR-RES-01/02/05)."""
from __future__ import annotations

from app.store import store
from conftest import admin_headers, login, mentor_headers, student_headers

HOD_EMAIL = "hod.cse@rvce.edu.in"
HOD_PASSWORD = "Hod@123"
IT_MENTOR_EMAIL = "siddharth.j@rvce.edu.in"
IT_MENTOR_PASSWORD = "Mentor@123"


def hod_headers(client):
    return login(client, HOD_EMAIL, HOD_PASSWORD)


def it_mentor_headers(client):
    return login(client, IT_MENTOR_EMAIL, IT_MENTOR_PASSWORD)


def _titles(client, headers):
    resp = client.get("/api/v1/announcements", headers=headers)
    assert resp.status_code == 200, resp.text
    return [a["title"] for a in resp.json()["items"]]


def test_announcement_audience_filtering(client):
    admin = admin_headers(client)
    # Seed: ANN-01 "All", ANN-02 "Department: CSE".
    student_titles = _titles(client, student_headers(client))
    assert "Milestone 3 Review Schedule (CSE & IT)" in student_titles
    assert "New BLE Beacons Issued to CSE Lab 3" in student_titles
    it_titles = _titles(client, it_mentor_headers(client))
    assert "Milestone 3 Review Schedule (CSE & IT)" in it_titles
    assert "New BLE Beacons Issued to CSE Lab 3" not in it_titles
    # Role-targeted announcements.
    client.post("/api/v1/announcements",
                json={"title": "Mentors only", "body": "x", "audience": "Role: Mentor"}, headers=admin)
    client.post("/api/v1/announcements",
                json={"title": "Students only", "body": "x", "audience": "Role: Student"}, headers=admin)
    client.post("/api/v1/announcements",
                json={"title": "IT dept only", "body": "x", "audience": "Department: IT"}, headers=admin)
    assert "Mentors only" in _titles(client, mentor_headers(client))
    assert "Mentors only" not in _titles(client, student_headers(client))
    assert "Students only" in _titles(client, student_headers(client))
    assert "Students only" not in _titles(client, mentor_headers(client))
    assert "IT dept only" in _titles(client, it_mentor_headers(client))
    assert "IT dept only" not in _titles(client, student_headers(client))
    # Admins see everything.
    assert {"Mentors only", "Students only", "IT dept only"} <= set(_titles(client, admin))


def _upload_png(client, headers):
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
    resp = client.post(
        "/api/v1/uploads",
        files={"file": ("shot.png", png, "image/png")},
        data={"teamId": "T-104"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["id"]


def test_resource_create_validates_upload_link_and_hod_can_create(client):
    admin = admin_headers(client)
    # Bogus upload link -> 400.
    resp = client.post("/api/v1/resources",
                       json={"title": "Bad link", "category": "X", "stage": "Y", "uploadId": "nope"},
                       headers=admin)
    assert resp.status_code == 400, resp.text
    # Real upload link -> 201.
    upload_id = _upload_png(client, admin)
    resp = client.post("/api/v1/resources",
                       json={"title": "Linked", "category": "Mobile SDK", "stage": "UI & State",
                             "url": "https://example.com", "uploadId": upload_id},
                       headers=admin)
    assert resp.status_code == 201, resp.text
    assert resp.json()["uploadId"] == upload_id
    assert resp.json()["status"] == "published"
    # Department heads can create resources too.
    resp = client.post("/api/v1/resources",
                       json={"title": "HOD resource", "category": "X", "stage": "Y"},
                       headers=hod_headers(client))
    assert resp.status_code == 201, resp.text
    # Students still cannot.
    assert client.post("/api/v1/resources",
                       json={"title": "Nope", "category": "X", "stage": "Y"},
                       headers=student_headers(client)).status_code == 403


def test_resource_status_draft_hidden_from_students(client):
    mentor = mentor_headers(client)
    resp = client.post("/api/v1/resources",
                       json={"title": "Draft guide", "category": "X", "stage": "Y", "status": "draft"},
                       headers=mentor)
    assert resp.status_code == 201, resp.text
    rid = resp.json()["id"]
    student_items = client.get("/api/v1/resources", headers=student_headers(client)).json()["items"]
    assert all(r["id"] != rid for r in student_items)
    # Creator and admin can see it; another mentor cannot.
    assert any(r["id"] == rid for r in client.get("/api/v1/resources", headers=mentor).json()["items"])
    assert any(r["id"] == rid for r in client.get("/api/v1/resources", headers=admin_headers(client)).json()["items"])
    assert all(r["id"] != rid for r in client.get("/api/v1/resources", headers=it_mentor_headers(client)).json()["items"])
    # Publishing makes it visible to students.
    assert client.patch(f"/api/v1/resources/{rid}", json={"status": "published"}, headers=mentor).status_code == 200
    assert any(r["id"] == rid for r in client.get("/api/v1/resources", headers=student_headers(client)).json()["items"])


def test_resource_patch_delete_permissions(client):
    mentor = mentor_headers(client)
    resp = client.post("/api/v1/resources",
                       json={"title": "Mine", "category": "X", "stage": "Y"},
                       headers=mentor)
    rid = resp.json()["id"]
    # Another mentor cannot edit or delete it.
    assert client.patch(f"/api/v1/resources/{rid}", json={"title": "Hijacked"},
                        headers=it_mentor_headers(client)).status_code == 403
    assert client.delete(f"/api/v1/resources/{rid}",
                         headers=it_mentor_headers(client)).status_code == 403
    # Creator can edit (incl. bad upload link -> 400) and admin can too.
    assert client.patch(f"/api/v1/resources/{rid}", json={"uploadId": "nope"},
                        headers=mentor).status_code == 400
    resp = client.patch(f"/api/v1/resources/{rid}",
                        json={"title": "Mine v2", "category": "Mobile SDK"},
                        headers=mentor)
    assert resp.status_code == 200, resp.text
    assert resp.json()["title"] == "Mine v2"
    assert any(e["action"] == "update_resource" for e in store.audit_logs)
    # Admin deletes it; second delete -> 404.
    assert client.delete(f"/api/v1/resources/{rid}", headers=admin_headers(client)).status_code == 200
    assert any(e["action"] == "delete_resource" for e in store.audit_logs)
    assert client.delete(f"/api/v1/resources/{rid}", headers=admin_headers(client)).status_code == 404
    assert client.patch("/api/v1/resources/NOPE", json={"title": "x"},
                        headers=admin_headers(client)).status_code == 404
