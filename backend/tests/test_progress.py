"""Milestone-weighted progress (FR-PROG-08), milestone review (FR-PROG-04),
and timestamped task history / ticket timelines (FR-PROG-05, FR-TKT-02/08)."""
from __future__ import annotations

from datetime import datetime

from app.store import store
from conftest import (
    admin_headers,
    login,
    mentor_headers,
    student_headers,
)

TEAM = "T-104"  # mentor MNT-014, dept CSE; seeded progress 68 (mean-based)
OTHER_TEAM = "T-202"  # mentor MNT-022


def hod_headers(client):
    return login(client, "hod.cse@rvce.edu.in", "Hod@123")


def _team_progress(client, headers):
    resp = client.get(f"/api/v1/teams/{TEAM}", headers=headers)
    assert resp.status_code == 200, resp.text
    return resp.json()["team"]["progress"]


def test_milestone_review_approve_recomputes_weighted_progress(client):
    h = mentor_headers(client)
    # Milestone weights: M1=15, M2=25, M3=30, M4=30 (sum 100).
    r = client.post(
        "/api/v1/milestones/M1/review",
        json={"teamId": TEAM, "decision": "approve", "comment": "Wireframes look good"},
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["review"]["status"] == "approved"
    assert r.json()["progress"] == 15
    assert _team_progress(client, h) == 15

    r = client.post(
        "/api/v1/milestones/M2/review",
        json={"teamId": TEAM, "decision": "approve"},
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["progress"] == 40  # 15 + 25
    assert _team_progress(client, h) == 40


def test_milestone_review_reject_and_request_changes_add_no_weight(client):
    h = mentor_headers(client)
    client.post("/api/v1/milestones/M1/review", json={"teamId": TEAM, "decision": "approve"}, headers=h)
    r = client.post("/api/v1/milestones/M3/review", json={"teamId": TEAM, "decision": "reject"}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["review"]["status"] == "rejected"
    assert r.json()["progress"] == 15
    r = client.post(
        "/api/v1/milestones/M4/review",
        json={"teamId": TEAM, "decision": "request_changes", "comment": "Redo the demo"},
        headers=h,
    )
    assert r.json()["review"]["status"] == "changes_requested"
    assert r.json()["progress"] == 15
    assert _team_progress(client, h) == 15


def test_milestone_review_re_review_overwrites_and_recomputes(client):
    h = mentor_headers(client)
    client.post("/api/v1/milestones/M1/review", json={"teamId": TEAM, "decision": "approve"}, headers=h)
    assert _team_progress(client, h) == 15
    # Rejecting a previously approved milestone removes its weight.
    r = client.post("/api/v1/milestones/M1/review", json={"teamId": TEAM, "decision": "reject"}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["progress"] == 0
    # And re-approving restores it.
    r = client.post("/api/v1/milestones/M1/review", json={"teamId": TEAM, "decision": "approve"}, headers=h)
    assert r.json()["progress"] == 15


def test_milestone_review_role_enforcement(client):
    body = {"teamId": TEAM, "decision": "approve"}
    # Students may not review milestones.
    assert client.post("/api/v1/milestones/M1/review", json=body, headers=student_headers(client)).status_code == 403
    # A mentor who does not own the team may not review it.
    other_mentor = login(client, "siddharth.j@rvce.edu.in", "Mentor@123")  # MNT-022, owns T-202
    assert client.post("/api/v1/milestones/M1/review", json=body, headers=other_mentor).status_code == 403
    # The department head of the team's own department may review.
    r = client.post("/api/v1/milestones/M1/review", json=body, headers=hod_headers(client))
    assert r.status_code == 200, r.text
    assert r.json()["review"]["by"] == "HOD-CSE"
    # Admin may review any team.
    r = client.post("/api/v1/milestones/M2/review", json=body, headers=admin_headers(client))
    assert r.status_code == 200, r.text
    assert r.json()["progress"] == 40


def test_milestone_review_not_found(client):
    h = admin_headers(client)
    assert client.post("/api/v1/milestones/M9/review", json={"teamId": TEAM, "decision": "approve"}, headers=h).status_code == 404
    assert client.post("/api/v1/milestones/M1/review", json={"teamId": "T-999", "decision": "approve"}, headers=h).status_code == 404
    assert client.post("/api/v1/milestones/M1/review", json={"teamId": TEAM, "decision": "approve"}, headers=h).status_code == 200


def test_milestone_review_is_audit_logged(client):
    h = mentor_headers(client)
    client.post(
        "/api/v1/milestones/M2/review",
        json={"teamId": TEAM, "decision": "approve", "comment": "Core UI done"},
        headers=h,
    )
    logs = client.get("/api/v1/audit-logs", headers=admin_headers(client)).json()["items"]
    entry = next((e for e in logs if e["action"] == "review_milestone"), None)
    assert entry is not None
    assert entry["entity"] == TEAM
    assert "M2 approved" in entry["summary"]
    assert entry["dept"] == "CSE"  # actor's department is recorded


def test_task_create_with_milestone_id(client):
    h = mentor_headers(client)
    r = client.post(
        "/api/v1/tasks",
        json={"teamId": TEAM, "title": "Wireframe polish", "due": "2026-12-20",
              "assignees": ["1RV23CS014"], "milestoneId": "M1"},
        headers=h,
    )
    assert r.status_code == 201, r.text
    task = r.json()
    assert task["milestoneId"] == "M1"
    assert task["createdAt"]
    datetime.fromisoformat(task["createdAt"])
    # Unknown milestone -> 404; omitted -> null.
    r = client.post(
        "/api/v1/tasks",
        json={"teamId": TEAM, "title": "Bad milestone", "due": "2026-12-20", "milestoneId": "M9"},
        headers=h,
    )
    assert r.status_code == 404
    r = client.post(
        "/api/v1/tasks",
        json={"teamId": TEAM, "title": "No milestone", "due": "2026-12-20"},
        headers=h,
    )
    assert r.status_code == 201, r.text
    assert r.json()["milestoneId"] is None


def test_tasks_without_milestone_do_not_move_team_progress(client):
    """Per-task progress is display-only: a 100% task with no milestone
    link must not raise team progress (old mean-of-tasks behaviour)."""
    h = mentor_headers(client)
    assert _team_progress(client, h) == 68  # seeded value, untouched until a recompute
    r = client.post(
        "/api/v1/tasks",
        json={"teamId": TEAM, "title": "Unlinked work", "due": "2026-12-20",
              "assignees": ["1RV23CS014"]},
        headers=h,
    )
    task_id = r.json()["id"]
    # Student assignee pushes it to 100% (Pending review).
    r = client.post(
        f"/api/v1/tasks/{task_id}/progress",
        json={"progress": 100, "note": "done"},
        headers=student_headers(client),
    )
    assert r.status_code == 200, r.text
    assert r.json()["progress"] == 100
    # Team progress is milestone-weighted: no approved milestones -> 0.
    assert _team_progress(client, h) == 0


def test_task_history_entries_are_timestamped_objects(client):
    h = mentor_headers(client)
    r = client.post(
        "/api/v1/tasks",
        json={"teamId": TEAM, "title": "History check", "due": "2026-12-20",
              "assignees": ["1RV23CS014"]},
        headers=h,
    )
    task = r.json()
    assert task["history"][0]["text"].startswith("Created by")
    assert task["history"][0]["at"]
    assert task["history"][0]["at"] != "Just now"
    datetime.fromisoformat(task["history"][0]["at"])

    # Progress update appends a timestamped entry.
    r = client.post(
        f"/api/v1/tasks/{task['id']}/progress",
        json={"progress": 50, "note": "halfway"},
        headers=student_headers(client),
    )
    assert r.json()["history"][0]["text"].startswith("Progress updated to 50%")
    datetime.fromisoformat(r.json()["history"][0]["at"])


def test_task_review_comment_has_real_timestamp(client):
    h = mentor_headers(client)
    r = client.post(
        "/api/v1/tasks",
        json={"teamId": TEAM, "title": "Review me", "due": "2026-12-20",
              "assignees": ["1RV23CS014"]},
        headers=h,
    )
    task_id = r.json()["id"]
    client.post(f"/api/v1/tasks/{task_id}/progress", json={"progress": 100}, headers=student_headers(client))
    r = client.post(
        f"/api/v1/tasks/{task_id}/review",
        json={"decision": "approve", "comment": "Ship it"},
        headers=h,
    )
    assert r.status_code == 200, r.text
    comment = r.json()["comments"][0]
    assert comment["text"] == "Ship it"
    assert comment["at"] != "Just now"
    datetime.fromisoformat(comment["at"])
    assert r.json()["status"] == "Completed"


def test_legacy_string_history_normalised_on_read(client):
    task = store.get_task("TSK-401")
    task["history"] = ["Created by Prof. Vikramaditya Rao", "Progress updated to 75% by Aarav Sharma"]
    r = client.get("/api/v1/tasks/TSK-401", headers=mentor_headers(client))
    assert r.status_code == 200, r.text
    assert r.json()["history"] == [
        {"text": "Created by Prof. Vikramaditya Rao", "at": None},
        {"text": "Progress updated to 75% by Aarav Sharma", "at": None},
    ]


def test_ticket_created_at_and_timestamped_timeline(client):
    r = client.post(
        "/api/v1/tickets",
        json={"title": "New bug", "category": "API / Backend", "priority": "Low", "desc": "d"},
        headers=student_headers(client),
    )
    assert r.status_code == 201, r.text
    tck = r.json()
    assert tck["createdAt"]
    datetime.fromisoformat(tck["createdAt"])
    assert tck["timeline"][0]["text"].startswith("Opened by")
    datetime.fromisoformat(tck["timeline"][0]["at"])
    # Legacy string timeline entries are normalised on read.
    tck_row = store.get_ticket("TCK-211")
    assert isinstance(tck_row["timeline"][0], str)
    r = client.get("/api/v1/tickets/TCK-211", headers=mentor_headers(client))
    assert r.json()["timeline"][0] == {"text": "Opened by Aarav Sharma · 2h ago", "at": None}
