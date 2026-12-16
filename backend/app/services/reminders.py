"""In-app reminders, derived from the at-risk conditions (PRD §11.3).

Reminders are COMPUTED on read from :func:`store.compute_at_risk` —
never stored — so they always reflect the current state. Each at-risk
reason for a team becomes one reminder, plus one per overdue task is
already covered by the at-risk "Overdue task(s)" reason, so no
duplicate is emitted for it.

Thresholds are the same at-risk settings (env vars
``AT_RISK_NO_UPDATE_DAYS`` / ``AT_RISK_SUBMISSION_DEADLINE_DAYS``,
both default 7 — see ``config.py``); there is no separate reminder
threshold to drift out of sync with the at-risk flags the dashboard
already shows.

``kind`` is derived from the reason text so the frontend can group and
filter: ``overdue_task``, ``missing_update``, ``open_ticket``,
``pending_review``, ``missing_submission``.
"""
from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from typing import Any

from ..config import settings
from ..store import compute_at_risk, group_team_records

_KIND_PREFIXES = (
    ("Overdue task", "overdue_task"),
    ("No progress update", "missing_update"),
    ("No timestamped progress update", "missing_update"),
    ("Unresolved high-priority ticket", "open_ticket"),
    ("Task(s) awaiting review", "pending_review"),
    ("Submission", "missing_submission"),
)


def _kind_for_reason(reason: str) -> str:
    for prefix, kind in _KIND_PREFIXES:
        if reason.startswith(prefix):
            return kind
    return "at_risk"


def build_reminders(store: Any) -> list[dict[str, Any]]:
    """All pending reminders, newest-risk first (teams in store order).

    Each reminder carries the team's mentor (the person the reminder
    is for) so the send path can notify/email them. Reminders for
    teams with no mentor are still listed (``mentorId`` None) — an
    admin can see them and assign a mentor.
    """
    now = datetime.now(timezone.utc).isoformat()
    reminders: list[dict[str, Any]] = []
    mentors_by_id = {m["id"]: m for m in store.mentors}
    tasks_by_team, tickets_by_team = group_team_records(store.tasks, store.tickets)
    for team in store.teams:
        tid = team["id"]
        at_risk, reasons = compute_at_risk(
            team,
            store,
            team_tasks=tasks_by_team.get(tid, []),
            team_tickets=tickets_by_team.get(tid, []),
        )
        if not at_risk:
            continue
        mentor = mentors_by_id.get(team.get("mentorId") or "")
        for reason in reasons:
            kind = _kind_for_reason(reason)
            rid = hashlib.sha256(f"{team['id']}|{kind}|{reason}".encode()).hexdigest()[:12]
            reminders.append(
                {
                    "id": f"rem-{rid}",
                    "kind": kind,
                    "teamId": team["id"],
                    "teamName": team.get("name", ""),
                    "dept": team.get("dept", ""),
                    "mentorId": team.get("mentorId") or None,
                    "mentorName": (mentor or {}).get("name"),
                    "mentorEmail": (mentor or {}).get("email"),
                    "message": reason,
                    "generated_at": now,
                }
            )
    return reminders


def reminder_thresholds() -> dict[str, int]:
    """The thresholds reminders are computed from (env-configurable)."""
    return {
        "no_update_days": int(getattr(settings, "at_risk_no_update_days", 7) or 7),
        "submission_deadline_days": int(
            getattr(settings, "at_risk_submission_deadline_days", 7) or 7
        ),
    }
