"""Ticket SLA + mentor workload analytics (GET /api/v1/admin/analytics/*).

SLA: tickets carry ``createdAt`` + timestamped timelines for tickets
created through the API; the demo seed's timeline entries are plain
strings with no timestamps, so those are reported as unmeasured.
The tests therefore create timestamped tickets and check the computed
hours against the configurable targets (24h first response, 72h
resolution by default).
"""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.store import store
from conftest import admin_headers, student_headers


def _iso(hours_ago: float) -> str:
    return (datetime.now(UTC) - timedelta(hours=hours_ago)).isoformat()


def _add_ticket(ticket_id, *, created_hours_ago, first_response_hours_ago=None, resolved_hours_ago=None,
                status="Open", assigned_to="Prof. Vikramaditya Rao", team_id="T-104"):
    timeline = [{"text": "Opened by Aarav Sharma", "at": _iso(created_hours_ago), "by": "1RV23CS014"}]
    if first_response_hours_ago is not None:
        timeline.append({"text": "Work started by Prof. Vikramaditya Rao", "at": _iso(first_response_hours_ago), "by": "MNT-014"})
    if resolved_hours_ago is not None:
        timeline.append({"text": "Marked Resolved by Prof. Vikramaditya Rao", "at": _iso(resolved_hours_ago), "by": "MNT-014"})
    store.tickets.append({
        "id": ticket_id, "teamId": team_id, "title": f"Ticket {ticket_id}",
        "category": "Other", "priority": "Medium", "status": status,
        "createdBy": "Aarav Sharma", "assignedTo": assigned_to, "image": "", "desc": "",
        "createdAt": _iso(created_hours_ago), "timeline": timeline,
    })


def test_sla_report_computes_hours(client):
    # Created 100h ago, first response 90h ago (10h), resolved 20h ago (80h):
    # within both targets (24h / 72h).
    _add_ticket("TCK-900", created_hours_ago=100, first_response_hours_ago=90, resolved_hours_ago=20, status="Resolved")
    # Created 100h ago, first response 50h ago (50h), still open: misses
    # the response target; no resolution time.
    _add_ticket("TCK-901", created_hours_ago=100, first_response_hours_ago=50, status="Open")
    resp = client.get("/api/v1/admin/analytics/sla", headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["targets"] == {"first_response_hours": 24, "resolution_hours": 72}
    by_id = {i["id"]: i for i in body["items"]}
    assert by_id["TCK-900"]["first_response_hours"] == 10.0
    assert by_id["TCK-900"]["resolution_hours"] == 80.0
    assert by_id["TCK-900"]["within_response_sla"] is True
    assert by_id["TCK-900"]["within_resolution_sla"] is False  # 80h > 72h
    assert by_id["TCK-901"]["first_response_hours"] == 50.0
    assert by_id["TCK-901"]["resolution_hours"] is None
    assert by_id["TCK-901"]["within_response_sla"] is False
    assert by_id["TCK-901"]["within_resolution_sla"] is None
    # The 4 demo seed tickets have no timestamps -> unmeasured.
    seed = [i for i in body["items"] if i["id"].startswith("TCK-")]
    assert all(i["first_response_hours"] is None for i in seed if i["id"] in ("TCK-211", "TCK-209", "TCK-204", "TCK-198"))
    summary = body["summary"]
    assert summary["total_tickets"] == 6
    assert summary["measured_response"] == 2
    assert summary["within_response_sla"] == 1
    assert summary["measured_resolution"] == 1
    assert summary["within_resolution_sla"] == 0
    assert summary["avg_first_response_hours"] == 30.0
    assert summary["avg_resolution_hours"] == 80.0


def test_sla_requires_admin(client):
    resp = client.get("/api/v1/admin/analytics/sla", headers=student_headers(client))
    assert resp.status_code == 403


def test_mentor_workload_from_seed_data(client):
    resp = client.get("/api/v1/admin/analytics/mentor-workload", headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == 4
    by_id = {m["id"]: m for m in body["items"]}
    # MNT-014 mentors T-104 + T-108, has 1 open ticket assigned
    # (TCK-211 Open; TCK-209 is Resolved), and 2 overdue tasks on
    # those teams (TSK-402, TSK-404).
    m14 = by_id["MNT-014"]
    assert m14["name"] == "Prof. Vikramaditya Rao"
    assert m14["teams"] == 2
    assert m14["teamIds"] == ["T-104", "T-108"]
    assert m14["open_tickets"] == 1
    assert m14["open_ticket_ids"] == ["TCK-211"]
    assert m14["overdue_tasks"] == 2
    assert m14["overdue_task_ids"] == ["TSK-402", "TSK-404"]
    # MNT-022 mentors T-202; TCK-198 is Closed, so no open tickets.
    m22 = by_id["MNT-022"]
    assert m22["teams"] == 1
    assert m22["open_tickets"] == 0
    assert m22["overdue_tasks"] == 0
    # Sorted busiest first.
    assert body["items"][0]["id"] == "MNT-014"


def test_mentor_workload_requires_admin(client):
    resp = client.get("/api/v1/admin/analytics/mentor-workload", headers=student_headers(client))
    assert resp.status_code == 403
