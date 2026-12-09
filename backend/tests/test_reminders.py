"""In-app reminders (GET/POST /api/v1/admin/reminders).

Reminders are computed from the at-risk conditions: the demo seed has
two at-risk teams (T-104 has an overdue task + a stale submission,
T-108 has an overdue task + an unresolved high-priority ticket), so
the seeded DB already produces reminders. Email is sent only when
SMTP is configured — reused from the email-reset fake SMTP.
"""
from __future__ import annotations

from app.store import store
from conftest import admin_headers, student_headers
from tests.test_email_reset import FakeSMTP, smtp  # noqa: F401  (fixture reuse)


def test_reminders_list_from_seed_data(client):
    resp = client.get("/api/v1/admin/reminders", headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["thresholds"] == {"no_update_days": 7, "submission_deadline_days": 7}
    assert body["email_configured"] is False
    kinds = {(r["teamId"], r["kind"]) for r in body["items"]}
    # T-104: overdue task + high-priority ticket + a task awaiting
    # review (TSK-403, no timestamp); T-108: overdue task +
    # high-priority ticket + a "Missing" submission with no update.
    assert ("T-104", "overdue_task") in kinds
    assert ("T-108", "overdue_task") in kinds
    assert ("T-108", "open_ticket") in kinds
    assert ("T-104", "pending_review") in kinds
    assert ("T-108", "missing_submission") in kinds
    # Every reminder names the team's mentor (the person it is for).
    for r in body["items"]:
        assert r["teamName"]
        assert r["message"]
        if r["teamId"] in ("T-104", "T-108"):
            assert r["mentorId"] == "MNT-014"
            assert r["mentorName"] == "Prof. Vikramaditya Rao"


def test_reminders_empty_when_nothing_at_risk(client):
    store.tasks = []
    store.tickets = []
    for team in store.teams:
        team["submission"] = {"status": "Accepted"}
    resp = client.get("/api/v1/admin/reminders", headers=admin_headers(client))
    assert resp.status_code == 200
    assert resp.json() == {
        "items": [],
        "total": 0,
        "thresholds": {"no_update_days": 7, "submission_deadline_days": 7},
        "email_configured": False,
    }


def test_reminders_require_admin(client):
    resp = client.get("/api/v1/admin/reminders", headers=student_headers(client))
    assert resp.status_code == 403
    resp = client.post("/api/v1/admin/reminders/send", headers=student_headers(client))
    assert resp.status_code == 403


def test_send_reminders_creates_notifications_without_smtp(client):
    resp = client.post("/api/v1/admin/reminders/send", headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["email_configured"] is False
    assert body["emails_sent"] == 0
    assert body["reminders"] == body["notifications_created"] > 0
    assert body["skipped_no_mentor"] == 0
    # In-app notifications went to the mentors (MNT-014 for T-104/T-108,
    # MNT-031 for T-305 LabVault).
    notes = [n for n in store.notifications if n["text"].startswith("Reminder")]
    assert len(notes) == body["notifications_created"]
    assert {n["userId"] for n in notes} == {"MNT-014", "MNT-031"}
    assert all("Reminder" in n["text"] for n in notes)
    assert any(e["action"] == "send_reminders" for e in store.audit_logs)


def test_send_reminders_emails_mentors_when_smtp_configured(client, smtp):  # noqa: F811
    resp = client.post("/api/v1/admin/reminders/send", headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["email_configured"] is True
    # One digest email per mentor with reminders (MNT-014 for
    # T-104/T-108, MNT-031 for T-305).
    messages = [m for inst in FakeSMTP.instances for m in inst.sent]
    assert len(messages) == 2
    by_to = {m["to"]: m for m in messages}
    assert "T-104" in by_to["vikram.rao@rvce.edu.in"]["body"]
    assert "T-108" in by_to["vikram.rao@rvce.edu.in"]["body"]
    assert "T-305" in by_to["priya.nair@rvce.edu.in"]["body"]
    assert body["emails_sent"] == 2
