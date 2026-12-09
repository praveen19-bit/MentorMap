"""Team PATCH (FR-MEN-02, FR-DEP-03, FR-TEAM-02/03/08, FR-PRJ-03),
team-name uniqueness, explicit leaderId, and URL validation
(FR-TEAM-06/07)."""
from __future__ import annotations

from conftest import admin_headers, mentor_headers, student_headers

TEAM_4 = "T-104"  # 4 members, mentor MNT-014, problem PS-01
TEAM_2 = "T-108"  # 2 members, mentor MNT-014, problem PS-02
FREE_STUDENT = "1RV23AD011"  # unassigned
FREE_STUDENT_2 = "1RV23CS091"  # unassigned


def _members(client, team_id, headers):
    resp = client.get(f"/api/v1/teams/{team_id}", headers=headers)
    assert resp.status_code == 200, resp.text
    return {m["id"]: m for m in resp.json()["members"]}


def _audit_entries(client, action):
    logs = client.get("/api/v1/audit-logs", headers=admin_headers(client)).json()["items"]
    return [e for e in logs if e["action"] == action]


def _create_team(client, name, student_ids, **kw):
    body = {"name": name, "dept": "CSE", "mentorId": "MNT-014", "problemId": "PS-01",
            "student_ids": student_ids}
    body.update(kw)
    return client.post("/api/v1/teams", json=body, headers=admin_headers(client))


def test_create_team_rejects_duplicate_name(client):
    r = _create_team(client, "NammaTransit", [FREE_STUDENT])
    assert r.status_code == 409, r.text
    r = _create_team(client, "  nammatransit  ", [FREE_STUDENT])
    assert r.status_code == 409, r.text  # case/whitespace-insensitive


def test_create_team_no_fabricated_links_and_explicit_leader(client):
    r = _create_team(client, "FreshTeam", [FREE_STUDENT, FREE_STUDENT_2], leaderId=FREE_STUDENT_2)
    assert r.status_code == 201, r.text
    team = r.json()
    # No fabricated Demo/whatsapp or rvce-mdcp/github placeholder links.
    assert team["whatsapp"] == ""
    assert team["github"] == ""
    members = _members(client, team["id"], admin_headers(client))
    assert members[FREE_STUDENT_2]["roleInTeam"] == "Leader"
    assert members[FREE_STUDENT]["roleInTeam"] == "Member"


def test_create_team_default_leader_is_first_student(client):
    r = _create_team(client, "DefaultLeader", [FREE_STUDENT, FREE_STUDENT_2])
    assert r.status_code == 201, r.text
    members = _members(client, r.json()["id"], admin_headers(client))
    assert members[FREE_STUDENT]["roleInTeam"] == "Leader"
    assert members[FREE_STUDENT_2]["roleInTeam"] == "Member"


def test_create_team_leader_must_be_selected(client):
    r = _create_team(client, "BadLeader", [FREE_STUDENT], leaderId="1RV23CS014")
    assert r.status_code == 400, r.text


def test_patch_add_member_and_one_team_rule(client):
    h = admin_headers(client)
    r = client.patch(f"/api/v1/teams/{TEAM_2}", json={"addStudentIds": [FREE_STUDENT]}, headers=h)
    assert r.status_code == 200, r.text
    assert FREE_STUDENT in _members(client, TEAM_2, h)
    # A student already on another team cannot be added.
    r = client.patch(f"/api/v1/teams/{TEAM_2}", json={"addStudentIds": ["1RV23CS014"]}, headers=h)
    assert r.status_code == 400, r.text
    assert "already assigned" in r.json()["detail"]
    # Unknown student -> 404.
    r = client.patch(f"/api/v1/teams/{TEAM_2}", json={"addStudentIds": ["NOPE"]}, headers=h)
    assert r.status_code == 404


def test_patch_remove_member_and_leader_auto_promotion(client):
    h = admin_headers(client)
    # Remove the leader: first remaining member is promoted.
    r = client.patch(f"/api/v1/teams/{TEAM_4}", json={"removeStudentIds": ["1RV23CS014"]}, headers=h)
    assert r.status_code == 200, r.text
    members = _members(client, TEAM_4, h)
    assert "1RV23CS014" not in members
    leaders = [m for m in members.values() if m["roleInTeam"] == "Leader"]
    assert len(leaders) == 1 and leaders[0]["id"] == "1RV23CS029"
    # Removed student is unassigned again.
    st = client.get("/api/v1/students/1RV23CS014", headers=h)
    assert st.json()["teamId"] == ""
    # Cannot remove a non-member; cannot remove the last member.
    r = client.patch(f"/api/v1/teams/{TEAM_4}", json={"removeStudentIds": [FREE_STUDENT]}, headers=h)
    assert r.status_code == 400
    members_now = list(_members(client, TEAM_2, h))
    r = client.patch(f"/api/v1/teams/{TEAM_2}", json={"removeStudentIds": members_now}, headers=h)
    assert r.status_code == 400


def test_patch_max_four_and_oversize_exception(client):
    h = admin_headers(client)
    # T-104 already has 4 members: a 5th is rejected without the flag.
    r = client.patch(f"/api/v1/teams/{TEAM_4}", json={"addStudentIds": [FREE_STUDENT]}, headers=h)
    assert r.status_code == 400, r.text
    assert "cap" in r.json()["detail"]
    # With the admin-approved exception it succeeds and is audit-logged.
    r = client.patch(
        f"/api/v1/teams/{TEAM_4}",
        json={"addStudentIds": [FREE_STUDENT], "allowOverSize": True},
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert len(_members(client, TEAM_4, h)) == 5
    entries = _audit_entries(client, "update_team")
    assert entries and "OVERSIZE EXCEPTION" in entries[0]["summary"]
    assert "5 members exceeds cap of 4" in entries[0]["summary"]


def test_patch_leader_mentor_problem_changes(client):
    h = admin_headers(client)
    r = client.patch(
        f"/api/v1/teams/{TEAM_4}",
        json={"leaderId": "1RV23CS029", "mentorId": "MNT-019", "problemId": "PS-02"},
        headers=h,
    )
    assert r.status_code == 200, r.text
    members = _members(client, TEAM_4, h)
    assert members["1RV23CS029"]["roleInTeam"] == "Leader"
    assert members["1RV23CS014"]["roleInTeam"] == "Member"
    assert r.json()["mentorId"] == "MNT-019"
    assert r.json()["problemId"] == "PS-02"
    # Mentor workload counts follow the assignment.
    mentors = {m["id"]: m for m in client.get("/api/v1/mentors", headers=h).json()["items"]}
    assert mentors["MNT-014"]["assignedTeams"] == 1  # only T-108 left
    assert mentors["MNT-019"]["assignedTeams"] == 1  # now T-104
    # Audit log records the before/after summary.
    entries = _audit_entries(client, "update_team")
    assert entries and "leader: 1RV23CS014 -> 1RV23CS029" in entries[0]["summary"]
    assert "mentor: MNT-014 -> MNT-019" in entries[0]["summary"]
    assert "problem: PS-01 -> PS-02" in entries[0]["summary"]


def test_patch_leader_must_be_member_and_refs_must_exist(client):
    h = admin_headers(client)
    r = client.patch(f"/api/v1/teams/{TEAM_4}", json={"leaderId": FREE_STUDENT}, headers=h)
    assert r.status_code == 400
    r = client.patch(f"/api/v1/teams/{TEAM_4}", json={"mentorId": "MNT-999"}, headers=h)
    assert r.status_code == 404
    r = client.patch(f"/api/v1/teams/{TEAM_4}", json={"problemId": "PS-99"}, headers=h)
    assert r.status_code == 404
    r = client.patch("/api/v1/teams/T-999", json={"leaderId": "1RV23CS014"}, headers=h)
    assert r.status_code == 404


def test_patch_url_validation(client):
    h = admin_headers(client)
    bad = [
        {"whatsapp": "not-a-url"},
        {"whatsapp": "http://chat.whatsapp.com/AbCdEf"},
        {"whatsapp": "https://example.com/group"},
        {"whatsapp": "https://chat.whatsapp.com/"},
        {"github": "not-a-url"},
        {"github": "http://github.com/org/repo"},
        {"github": "https://gitlab.com/org/repo"},
        {"github": "https://github.com/"},
    ]
    for body in bad:
        r = client.patch(f"/api/v1/teams/{TEAM_4}", json=body, headers=h)
        assert r.status_code == 400, (body, r.text)
    # Real links are accepted and stored.
    r = client.patch(
        f"/api/v1/teams/{TEAM_4}",
        json={"whatsapp": "https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQr",
              "github": "https://github.com/nammatransit/app"},
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["whatsapp"] == "https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQr"
    assert r.json()["github"] == "https://github.com/nammatransit/app"
    # Clearing a link with an empty string is allowed.
    r = client.patch(f"/api/v1/teams/{TEAM_4}", json={"whatsapp": ""}, headers=h)
    assert r.status_code == 200 and r.json()["whatsapp"] == ""


def test_patch_admin_only(client):
    body = {"leaderId": "1RV23CS029"}
    assert client.patch(f"/api/v1/teams/{TEAM_4}", json=body, headers=mentor_headers(client)).status_code == 403
    assert client.patch(f"/api/v1/teams/{TEAM_4}", json=body, headers=student_headers(client)).status_code == 403
