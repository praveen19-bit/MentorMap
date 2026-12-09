"""Submission lifecycle + announcement/resource integration paths NOT
already covered by test_submissions_evidence.py (evidence fields, URL
validation, upload links, HOD review scope, status filter) or
test_announcements_resources.py (audience filtering, resource CRUD,
draft visibility, patch/delete permissions).

Covered here: the full submit → review → resubmit loop (changes
requested and rejected), submission list scoping per role, HOD-created
announcements end-to-end, and HOD-created resource drafts + the
HOD-cannot-edit-a-mentor's-resource rule.
"""
from __future__ import annotations

from app.security import hash_password
from app.store import store
from conftest import admin_headers, login, mentor_headers, student_headers

HOD_EMAIL = "hod.cse@rvce.edu.in"
HOD_PASSWORD = "Hod@123"
IT_MENTOR_EMAIL = "siddharth.j@rvce.edu.in"
IT_MENTOR_PASSWORD = "Mentor@123"
T108_STUDENT_EMAIL = "karthik.r@rvce.edu.in"
STUDENT_PASSWORD = "Student@123"


def hod_headers(client):
    return login(client, HOD_EMAIL, HOD_PASSWORD)


def it_mentor_headers(client):
    return login(client, IT_MENTOR_EMAIL, IT_MENTOR_PASSWORD)


def t108_student_headers(client):
    # The seed only gives login accounts to two students (Aarav and
    # Kavya); Karthik (T-108) has a student row but no user row. Give
    # him one here, the way the CSV importer does for real students.
    if "1RV23CS072" not in store.users_by_id:
        user = {"id": "1RV23CS072", "name": "Karthik Reddy",
                "email": T108_STUDENT_EMAIL, "role": "student", "dept": "CSE",
                "must_change_password": False, "is_active": True,
                "password_hash": hash_password(STUDENT_PASSWORD)}
        store.users_by_id["1RV23CS072"] = user
        store.users_by_email[T108_STUDENT_EMAIL] = user
    return login(client, T108_STUDENT_EMAIL, STUDENT_PASSWORD)


def _submit(client, team_id, headers, **extra):
    payload = {"githubUrl": "https://github.com/rvce-mdcp/x", "source": True, "apk": True}
    payload.update(extra)
    return client.put(f"/api/v1/submissions/{team_id}", json=payload, headers=headers)


def _review(client, team_id, decision, headers, feedback=""):
    return client.post(f"/api/v1/submissions/{team_id}/review",
                       json={"decision": decision, "feedback": feedback}, headers=headers)


def test_full_submission_lifecycle_changes_requested_then_accept(client):
    """submit → changes_requested → resubmit → accept → terminal."""
    student = student_headers(client)  # T-104
    mentor = mentor_headers(client)    # MNT-014, owns T-104

    r = _submit(client, "T-104", student)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "Submitted"
    assert r.json()["version"] == 1

    r = _review(client, "T-104", "changes_requested", mentor, "Add the signed AAB")
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "Changes requested"
    assert r.json()["feedback"] == "Add the signed AAB"

    # Resubmission after changes-requested is allowed and re-opens review.
    r = _submit(client, "T-104", student, aab=True)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "Submitted"
    assert r.json()["version"] == 2
    assert r.json()["aab"] is True

    r = _review(client, "T-104", "accept", mentor, "All deliverables verified")
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "Accepted"

    # Accepted is terminal on both sides.
    assert _submit(client, "T-104", student).status_code == 409
    assert _review(client, "T-104", "accept", mentor).status_code == 409


def test_rejected_submission_can_be_resubmitted_and_accepted(client):
    """reject → resubmit → accept. Re-review of a Rejected submission
    without resubmission is a 409 (only Missing/Submitted are reviewable)."""
    student = t108_student_headers(client)  # T-108, seed status Missing
    hod = hod_headers(client)

    r = _submit(client, "T-108", student)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "Submitted"

    r = _review(client, "T-108", "reject", hod, "Wrong repo — this is last year's project")
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "Rejected"

    assert _review(client, "T-108", "accept", hod).status_code == 409
    r = _submit(client, "T-108", student,
                githubUrl="https://github.com/rvce-mdcp/T-108-BeaconMark")
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "Submitted"
    r = _review(client, "T-108", "accept", hod)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "Accepted"


def test_submission_list_scoping_per_role(client):
    # HOD sees only their own department's submissions.
    resp = client.get("/api/v1/submissions", headers=hod_headers(client))
    assert resp.status_code == 200, resp.text
    assert {i["teamId"] for i in resp.json()["items"]} == {"T-104", "T-108"}
    # A mentor sees only their own teams' submissions.
    resp = client.get("/api/v1/submissions", headers=it_mentor_headers(client))
    assert {i["teamId"] for i in resp.json()["items"]} == {"T-202"}
    # A student of T-108 sees only T-108 (not T-104).
    resp = client.get("/api/v1/submissions", headers=t108_student_headers(client))
    assert [i["teamId"] for i in resp.json()["items"]] == ["T-108"]
    # Students cannot submit for another team's submission.
    assert _submit(client, "T-108", student_headers(client)).status_code == 403


def test_hod_created_announcement_audience_end_to_end(client):
    hod = hod_headers(client)
    # HODs may create announcements (admin + department_head only).
    r = client.post("/api/v1/announcements",
                    json={"title": "CSE lab hours", "body": "Lab 3 open late",
                          "audience": "Department: CSE"}, headers=hod)
    assert r.status_code == 201, r.text
    r = client.post("/api/v1/announcements",
                    json={"title": "HODs only", "body": "x",
                          "audience": "Role: Department Head"}, headers=hod)
    assert r.status_code == 201, r.text

    def titles(headers):
        resp = client.get("/api/v1/announcements", headers=headers)
        assert resp.status_code == 200, resp.text
        return [a["title"] for a in resp.json()["items"]]

    # CSE student sees the dept announcement, not the HOD-only one.
    assert "CSE lab hours" in titles(student_headers(client))
    assert "HODs only" not in titles(student_headers(client))
    # IT mentor sees neither.
    assert "CSE lab hours" not in titles(it_mentor_headers(client))
    assert "HODs only" not in titles(it_mentor_headers(client))
    # The HOD sees both; the admin sees everything.
    assert {"CSE lab hours", "HODs only"} <= set(titles(hod))
    assert {"CSE lab hours", "HODs only"} <= set(titles(admin_headers(client)))

    # Mentors and students may not create announcements at all.
    for headers in (mentor_headers(client), student_headers(client)):
        assert client.post("/api/v1/announcements",
                           json={"title": "Nope", "body": "x", "audience": "All"},
                           headers=headers).status_code == 403


def test_hod_created_draft_resource_visibility(client):
    hod = hod_headers(client)
    r = client.post("/api/v1/resources",
                    json={"title": "HOD draft guide", "category": "X", "stage": "Y",
                          "status": "draft"}, headers=hod)
    assert r.status_code == 201, r.text
    rid = r.json()["id"]

    def visible(headers):
        resp = client.get("/api/v1/resources", headers=headers)
        assert resp.status_code == 200, resp.text
        return {x["id"] for x in resp.json()["items"]}

    # Creator (HOD) and admin see the draft; a same-department mentor
    # and a student do not — drafts are creator/admin only.
    assert rid in visible(hod)
    assert rid in visible(admin_headers(client))
    assert rid not in visible(mentor_headers(client))
    assert rid not in visible(student_headers(client))
    # Publishing makes it visible to everyone.
    assert client.patch(f"/api/v1/resources/{rid}", json={"status": "published"},
                        headers=hod).status_code == 200
    assert rid in visible(student_headers(client))


def test_hod_cannot_edit_a_mentors_resource(client):
    mentor = mentor_headers(client)
    r = client.post("/api/v1/resources",
                    json={"title": "Mentor guide", "category": "X", "stage": "Y"},
                    headers=mentor)
    assert r.status_code == 201, r.text
    rid = r.json()["id"]
    # Only admins and the creating mentor may edit; a HOD gets 403
    # even for a resource in their own department.
    assert client.patch(f"/api/v1/resources/{rid}", json={"title": "Hijacked"},
                        headers=hod_headers(client)).status_code == 403
    assert client.delete(f"/api/v1/resources/{rid}",
                         headers=hod_headers(client)).status_code == 403
    # The creator can still edit it.
    assert client.patch(f"/api/v1/resources/{rid}", json={"title": "Mentor guide v2"},
                        headers=mentor).status_code == 200
