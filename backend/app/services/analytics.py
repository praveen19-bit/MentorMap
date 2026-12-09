"""Admin analytics: ticket SLA and mentor workload.

Both reports are computed on read from the store — no extra storage.

Ticket SLA (``ticket_sla_report``): for each ticket, first-response
time is the gap between creation and the first timeline entry after
the opening one; resolution time is the gap between creation and the
first "Marked Resolved" / "Confirmed resolved" timeline entry.
Creation is ``createdAt`` when present, else the timestamp of the
first timeline entry. Tickets whose timeline carries no parseable
timestamps (legacy seed rows, plain-string entries) are reported
with ``null`` times and counted as ``unmeasured`` — never guessed.
Targets come from settings (env vars ``SLA_FIRST_RESPONSE_HOURS`` /
``SLA_RESOLUTION_HOURS``, defaults 24h / 72h).

Mentor workload (``mentor_workload_report``): per mentor, the teams
they mentor, their open tickets (``assignedTo`` == mentor name,
status Open / In progress / Escalated) and the overdue tasks on
their teams.
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

from ..config import settings
from ..store import _parse_iso, normalize_history

_OPEN_TICKET_STATUSES = ("Open", "In progress", "Escalated")


def _hours_between(start: datetime | None, end: datetime | None) -> float | None:
    if start is None or end is None:
        return None
    return round((end - start).total_seconds() / 3600, 2)


def ticket_sla_report(
    store: Any,
    first_response_hours: float | None = None,
    resolution_hours: float | None = None,
) -> dict[str, Any]:
    """Per-ticket SLA measurements plus a summary, vs the targets."""
    response_target = float(
        first_response_hours
        if first_response_hours is not None
        else getattr(settings, "sla_first_response_hours", 24)
    )
    resolution_target = float(
        resolution_hours
        if resolution_hours is not None
        else getattr(settings, "sla_resolution_hours", 72)
    )
    items: list[dict[str, Any]] = []
    for ticket in store.tickets:
        timeline = normalize_history(ticket.get("timeline", []))
        created = _parse_iso(ticket.get("createdAt"))
        if created is None and timeline:
            created = _parse_iso(timeline[0].get("at"))
        first_response_at = None
        resolved_at = None
        for entry in timeline[1:]:
            at = _parse_iso(entry.get("at"))
            if at is None:
                continue
            text = entry.get("text", "")
            if first_response_at is None:
                first_response_at = at
            if text.startswith("Marked Resolved") or text.startswith("Confirmed resolved"):
                resolved_at = at
                break
        response_h = _hours_between(created, first_response_at)
        resolution_h = _hours_between(created, resolved_at)
        items.append(
            {
                "id": ticket.get("id"),
                "teamId": ticket.get("teamId"),
                "title": ticket.get("title"),
                "status": ticket.get("status"),
                "priority": ticket.get("priority"),
                "created_at": created.isoformat() if created else None,
                "first_response_hours": response_h,
                "resolution_hours": resolution_h,
                "within_response_sla": None if response_h is None else response_h <= response_target,
                "within_resolution_sla": None if resolution_h is None else resolution_h <= resolution_target,
            }
        )
    measured_response = [i for i in items if i["first_response_hours"] is not None]
    measured_resolution = [i for i in items if i["resolution_hours"] is not None]
    return {
        "targets": {
            "first_response_hours": response_target,
            "resolution_hours": resolution_target,
        },
        "summary": {
            "total_tickets": len(items),
            "measured_response": len(measured_response),
            "within_response_sla": len([i for i in measured_response if i["within_response_sla"]]),
            "measured_resolution": len(measured_resolution),
            "within_resolution_sla": len([i for i in measured_resolution if i["within_resolution_sla"]]),
            "unmeasured": len(items) - len(measured_response),
            "avg_first_response_hours": (
                round(sum(i["first_response_hours"] for i in measured_response) / len(measured_response), 2)
                if measured_response
                else None
            ),
            "avg_resolution_hours": (
                round(sum(i["resolution_hours"] for i in measured_resolution) / len(measured_resolution), 2)
                if measured_resolution
                else None
            ),
        },
        "items": items,
    }


def mentor_workload_report(store: Any) -> dict[str, Any]:
    """Per-mentor open tickets, teams and overdue tasks."""
    items: list[dict[str, Any]] = []
    for mentor in store.mentors:
        mentor_id = mentor["id"]
        mentor_teams = [t for t in store.teams if t.get("mentorId") == mentor_id]
        team_ids = {t["id"] for t in mentor_teams}
        open_tickets = [
            t
            for t in store.tickets
            if t.get("assignedTo") == mentor.get("name") and t.get("status") in _OPEN_TICKET_STATUSES
        ]
        overdue_tasks = [
            t
            for t in store.tasks
            if t.get("teamId") in team_ids and t.get("status") == "Overdue"
        ]
        items.append(
            {
                "id": mentor_id,
                "name": mentor.get("name"),
                "dept": mentor.get("dept"),
                "teams": len(mentor_teams),
                "teamIds": sorted(team_ids),
                "open_tickets": len(open_tickets),
                "open_ticket_ids": [t["id"] for t in open_tickets],
                "overdue_tasks": len(overdue_tasks),
                "overdue_task_ids": [t["id"] for t in overdue_tasks],
                "max_teams": mentor.get("maxTeams"),
            }
        )
    items.sort(key=lambda i: (i["open_tickets"] + i["overdue_tasks"]), reverse=True)
    return {"items": items, "total": len(items)}
