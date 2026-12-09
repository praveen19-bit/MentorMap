"""Submissions as evidence (FR-SUB-02/03/04)."""
from __future__ import annotations

from conftest import admin_headers, login, mentor_headers, student_headers

HOD_EMAIL = "hod.cse@rvce.edu.in"
HOD_PASSWORD = "Hod@123"
IT_MENTOR_EMAIL = "siddharth.j@rvce.edu.in"
IT_MENTOR_PASSWORD = "Mentor@123"


def hod_headers(client):
    return login(client, HOD_EMAIL, HOD_PASSWORD)


def it_mentor_headers(client):
    return login(client, IT_MENTOR_EMAIL, IT_MENTOR_PASSWORD)


def _update(client, team_id, payload, headers):
    return client.put(f"/api/v1/submissions/{team_id}", json=payload, headers=headers)


def test_submission_update_records_evidence_fields(client):
    headers = student_headers(client)
    resp = _update(client, "T-104", {
        "githubUrl": "https://github.com/rvce-mdcp/T-104-NammaTransit",
        "source": True, "apk": True, "aab": False, "docs": True,
        "demoVideo": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    }, headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["status"] == "Submitted"
    assert body["submitted_at"]  # UTC ISO timestamp
    assert body["submitted_at"].endswith("+00:00")
    assert body["submitted_by"] == "1RV23CS014"
    assert body["version"] == 1
    assert body["demoVideo"] == "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
    # A second update increments the version and refreshes the timestamp.
    resp = _update(client, "T-104", {
        "githubUrl": "https://github.com/rvce-mdcp/T-104-NammaTransit",
        "source": True, "apk": True, "aab": True, "docs": True,
        "demoVideo": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    }, headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["version"] == 2


def test_legacy_demo_boolean_is_never_written(client):
    # The seed record carries demo=False; sending demo=true must NOT
    # change it — demo evidence is the demoVideo URL now.
    resp = _update(client, "T-104", {
        "githubUrl": "https://github.com/rvce-mdcp/T-104-NammaTransit",
        "demo": True,
    }, student_headers(client))
    assert resp.status_code == 200, resp.text
    assert resp.json()["demo"] is False


def test_submission_url_validation(client):
    headers = student_headers(client)
    for bad_url in ("not-a-url", "http://github.com/a/b", "https://example.com/a/b", "https://github.com/onlyone"):
        resp = _update(client, "T-104", {"githubUrl": bad_url}, headers)
        assert resp.status_code == 400, (bad_url, resp.text)
    for bad_video in ("not-a-url", "http://youtube.com/watch?v=x"):
        resp = _update(client, "T-104", {"demoVideo": bad_video}, headers)
        assert resp.status_code == 400, (bad_video, resp.text)
    # Empty URLs are allowed (nothing submitted yet).
    resp = _update(client, "T-104", {"githubUrl": "", "demoVideo": ""}, headers)
    assert resp.status_code == 200, resp.text


def test_submission_file_links_must_reference_real_uploads(client):
    headers = student_headers(client)
    resp = _update(client, "T-104", {"apkFileId": "does-not-exist"}, headers)
    assert resp.status_code == 400, resp.text
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
    upload = client.post("/api/v1/uploads", files={"file": ("apk.png", png, "image/png")},
                         data={"teamId": "T-104"}, headers=headers)
    assert upload.status_code == 200, upload.text
    upload_id = upload.json()["id"]
    resp = _update(client, "T-104", {"apkFileId": upload_id, "aabFileId": upload_id, "docsFileId": upload_id}, headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["apkFileId"] == upload_id


def test_hod_can_review_own_department_only(client):
    # T-104 is CSE: the CSE HOD may review it; the IT mentor may not
    # (wrong department), and a student may not review at all.
    resp = client.post("/api/v1/submissions/T-104/review",
                       json={"decision": "accept", "feedback": "Good work"},
                       headers=hod_headers(client))
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "Accepted"
    assert resp.json()["feedback"] == "Good work"
    # T-202 is IT: the CSE HOD is out of scope (403), the IT mentor is in scope.
    assert client.post("/api/v1/submissions/T-202/review",
                       json={"decision": "accept"},
                       headers=hod_headers(client)).status_code == 403
    assert client.post("/api/v1/submissions/T-104/review",
                       json={"decision": "accept"},
                       headers=student_headers(client)).status_code == 403
    # Accepted is terminal: resubmission and re-review both 409.
    assert _update(client, "T-104", {"githubUrl": "https://github.com/a/b"},
                   student_headers(client)).status_code == 409
    assert client.post("/api/v1/submissions/T-104/review",
                       json={"decision": "accept"},
                       headers=mentor_headers(client)).status_code == 409


def test_submissions_status_filter(client):
    headers = admin_headers(client)
    resp = client.get("/api/v1/submissions?status=Accepted", headers=headers)
    assert resp.status_code == 200, resp.text
    items = resp.json()["items"]
    assert len(items) == 1 and items[0]["teamId"] == "T-202"
    resp = client.get("/api/v1/submissions?status=Missing", headers=headers)
    assert {i["teamId"] for i in resp.json()["items"]} == {"T-108", "T-305"}
    resp = client.get("/api/v1/submissions", headers=headers)
    assert resp.json()["total"] == 4
    # Students see only their own team's submission.
    resp = client.get("/api/v1/submissions", headers=student_headers(client))
    assert [i["teamId"] for i in resp.json()["items"]] == ["T-104"]
