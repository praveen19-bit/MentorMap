"""Task / ticket state-machine tests (audit §1.7, §1.11).

The guards under test landed with the state-machine workstream
(tasks.py/tickets.py): Completed is terminal for tasks, Closed is terminal
for tickets, and both transitions return 409.
"""
from __future__ import annotations

from conftest import admin_headers, mentor_headers, student_headers


def test_completed_task_cannot_be_reverted_via_progress(client):
    """A Completed task cannot be set back to 90% (audit §1.7)."""
    student = student_headers(client)
    mentor = mentor_headers(client)

    # TSK-401 is "In progress", assigned to the seed student. Drive it to
    # completion through the legal path first.
    resp = client.post(
        "/api/v1/tasks/TSK-401/progress", json={"progress": 100}, headers=student
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "Pending review"

    resp = client.post(
        "/api/v1/tasks/TSK-401/review",
        json={"decision": "approve"},
        headers=mentor,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "Completed"

    # The revert attempt must be rejected and the task must stay Completed.
    resp = client.post(
        "/api/v1/tasks/TSK-401/progress", json={"progress": 90}, headers=student
    )
    assert resp.status_code == 409, resp.text
    assert client.get("/api/v1/tasks/TSK-401", headers=student).json()["status"] == "Completed"


def test_completed_task_cannot_be_reviewed_again(client):
    student = student_headers(client)
    mentor = mentor_headers(client)
    client.post("/api/v1/tasks/TSK-401/progress", json={"progress": 100}, headers=student)
    client.post(
        "/api/v1/tasks/TSK-401/review", json={"decision": "approve"}, headers=mentor
    )
    resp = client.post(
        "/api/v1/tasks/TSK-401/review",
        json={"decision": "approve"},
        headers=mentor,
    )
    assert resp.status_code == 409, resp.text


def test_closed_ticket_cannot_be_escalated_or_resolved(client):
    """A Closed ticket cannot be escalated/resolved (audit §1.11)."""
    admin = admin_headers(client)
    # TCK-198 is Closed in the demo seed.
    assert client.get("/api/v1/tickets/TCK-198", headers=admin).json()["status"] == "Closed"

    resp = client.post("/api/v1/tickets/TCK-198/escalate", headers=admin)
    assert resp.status_code == 409, resp.text
    resp = client.post("/api/v1/tickets/TCK-198/resolve", headers=admin)
    assert resp.status_code == 409, resp.text
    assert client.get("/api/v1/tickets/TCK-198", headers=admin).json()["status"] == "Closed"


def test_open_ticket_can_still_be_escalated(client):
    """Positive control: the guard above is about Closed, not all tickets."""
    admin = admin_headers(client)
    resp = client.post("/api/v1/tickets/TCK-211/escalate", headers=admin)
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "Escalated"
