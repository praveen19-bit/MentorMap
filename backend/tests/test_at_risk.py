"""At-risk flagging (PRD §11.3, FR-PROG-07): the five conditions,
thresholds, and the computed atRisk/atRiskReasons surface."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

from app.store import store
from conftest import admin_headers

NOW = datetime.now(UTC)


def _iso_days_ago(days: float) -> str:
    return (NOW - timedelta(days=days)).isoformat()


def _fresh_team(team_id: str) -> dict:
    """A clean team with no tasks/tickets and a Submitted submission,
    so no at-risk condition fires until the test adds one."""
    team = {
        "id": team_id,
        "name": f"Risk-{team_id}",
        "dept": "CSE",
        "mentorId": "MNT-014",
        "problemId": "PS-01",
        "milestone": "Problem & Wireframes",
        "progress": 0,
        "status": "Active",
        "whatsapp": "",
        "github": "",
        "submission": {"githubUrl": "", "source": False, "apk": False, "aab": False,
                       "docs": False, "demo": False, "status": "Submitted", "feedback": ""},
    }
    store.teams.append(team)
    return team


def _add_task(team_id, task_id, due, status="In progress", history_at_days_ago=None):
    history = []
    if history_at_days_ago is not None:
        history = [{"text": "Progress updated", "at": _iso_days_ago(history_at_days_ago)}]
    task = {"id": task_id, "teamId": team_id, "title": task_id, "due": due,
            "status": status, "progress": 0, "assignees": [], "evidence": "",
            "comments": [], "history": history}
    store.tasks.append(task)
    return task


def _add_ticket(team_id, ticket_id, priority, status):
    tck = {"id": ticket_id, "teamId": team_id, "title": ticket_id, "category": "Test",
           "priority": priority, "status": status, "createdBy": "Tester",
           "assignedTo": "Prof. Vikramaditya Rao", "image": "", "desc": "",
           "timeline": []}
    store.tickets.append(tck)
    return tck


def _risk_for(client, team_id):
    resp = client.get("/api/v1/teams", params={"q": team_id, "page_size": 100},
                      headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    items = [t for t in resp.json()["items"] if t["id"] == team_id]
    assert len(items) == 1, resp.json()
    return items[0]["atRisk"], items[0]["atRiskReasons"]


def test_condition_overdue_task(client):
    _fresh_team("T-R1")
    _add_task("T-R1", "TSK-R1", due=(NOW - timedelta(days=1)).date().isoformat(),
              history_at_days_ago=0)
    risky, reasons = _risk_for(client, "T-R1")
    assert risky and any("Overdue" in r for r in reasons)
    # A future due date is not overdue; a Completed past-due task is not either.
    _fresh_team("T-R2")
    _add_task("T-R2", "TSK-R2", due=(NOW + timedelta(days=5)).date().isoformat(),
              history_at_days_ago=0)
    assert _risk_for(client, "T-R2")[0] is False
    _fresh_team("T-R3")
    _add_task("T-R3", "TSK-R3", due=(NOW - timedelta(days=3)).date().isoformat(),
              status="Completed", history_at_days_ago=0)
    assert _risk_for(client, "T-R3")[0] is False


def test_condition_no_progress_update(client):
    _fresh_team("T-R1")
    _add_task("T-R1", "TSK-R1", due=(NOW + timedelta(days=5)).date().isoformat(),
              history_at_days_ago=10)
    risky, reasons = _risk_for(client, "T-R1")
    assert risky and any("No progress update" in r for r in reasons)
    # A recent update clears it.
    _fresh_team("T-R2")
    _add_task("T-R2", "TSK-R2", due=(NOW + timedelta(days=5)).date().isoformat(),
              history_at_days_ago=0)
    assert _risk_for(client, "T-R2")[0] is False
    # A team with no tasks at all is skipped by this rule.
    _fresh_team("T-R3")
    assert _risk_for(client, "T-R3")[0] is False


def test_condition_unresolved_high_priority_ticket(client):
    _fresh_team("T-R1")
    _add_ticket("T-R1", "TCK-R1", priority="High", status="Open")
    risky, reasons = _risk_for(client, "T-R1")
    assert risky and any("high-priority" in r for r in reasons)
    _add_ticket("T-R1", "TCK-R2", priority="Critical", status="Escalated")
    assert _risk_for(client, "T-R1")[0] is True
    # Resolving the tickets clears it; Medium priority never triggers it.
    for tck in store.tickets:
        if tck["teamId"] == "T-R1":
            tck["status"] = "Resolved"
    assert _risk_for(client, "T-R1")[0] is False
    _fresh_team("T-R2")
    _add_ticket("T-R2", "TCK-R3", priority="Medium", status="Open")
    assert _risk_for(client, "T-R2")[0] is False


def test_condition_pending_review_stale(client):
    _fresh_team("T-R1")
    _add_task("T-R1", "TSK-R1", due=(NOW + timedelta(days=5)).date().isoformat(),
              status="Pending review", history_at_days_ago=10)
    risky, reasons = _risk_for(client, "T-R1")
    assert risky and any("awaiting review" in r for r in reasons)
    _fresh_team("T-R2")
    _add_task("T-R2", "TSK-R2", due=(NOW + timedelta(days=5)).date().isoformat(),
              status="Pending review", history_at_days_ago=0)
    assert _risk_for(client, "T-R2")[0] is False


def test_condition_incomplete_submission_stale(client):
    team = _fresh_team("T-R1")
    team["submission"]["status"] = "Missing"
    risky, reasons = _risk_for(client, "T-R1")
    assert risky and any("Submission 'Missing'" in r for r in reasons)
    # A recent submission update clears it; an old one does not.
    team["submission"]["updatedAt"] = _iso_days_ago(0)
    assert _risk_for(client, "T-R1")[0] is False
    team["submission"]["updatedAt"] = _iso_days_ago(10)
    assert _risk_for(client, "T-R1")[0] is True
    # Changes requested behaves the same; Submitted/Accepted never trigger it.
    team["submission"]["status"] = "Changes requested"
    assert _risk_for(client, "T-R1")[0] is True
    team["submission"]["status"] = "Submitted"
    assert _risk_for(client, "T-R1")[0] is False


def test_thresholds_come_from_config(client, monkeypatch):
    _fresh_team("T-R1")
    _add_task("T-R1", "TSK-R1", due=(NOW + timedelta(days=5)).date().isoformat(),
              history_at_days_ago=10)
    assert _risk_for(client, "T-R1")[0] is True  # default threshold 7d
    monkeypatch.setattr(
        "app.store.settings",
        SimpleNamespace(at_risk_no_update_days=30, at_risk_submission_deadline_days=30),
    )
    assert _risk_for(client, "T-R1")[0] is False  # 10 days < 30d threshold
    monkeypatch.setattr(
        "app.store.settings",
        SimpleNamespace(at_risk_no_update_days=1, at_risk_submission_deadline_days=1),
    )
    assert _risk_for(client, "T-R1")[0] is True


def test_at_risk_on_team_detail_and_overview(client):
    # Seeded data: T-104 (overdue task + High open ticket), T-108
    # (overdue + High escalated + Missing submission), T-305 (Missing
    # submission) are at risk; T-202 (no tasks, Accepted submission,
    # Low/Closed ticket) is not.
    detail = client.get("/api/v1/teams/T-104", headers=admin_headers(client)).json()
    assert detail["team"]["atRisk"] is True
    assert detail["team"]["atRiskReasons"]
    detail = client.get("/api/v1/teams/T-202", headers=admin_headers(client)).json()
    assert detail["team"]["atRisk"] is False
    assert detail["team"]["atRiskReasons"] == []

    overview = client.get("/api/v1/overview", headers=admin_headers(client)).json()
    at_risk = overview["at_risk_teams"]
    assert isinstance(at_risk, list)
    assert {t["teamId"] for t in at_risk} == {"T-104", "T-108", "T-305"}
    assert overview["at_risk_count"] == 3
    for entry in at_risk:
        assert entry["reasons"]


def test_at_risk_on_bootstrap_and_not_stored(client):
    resp = client.get("/api/v1/bootstrap", headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    teams = {t["id"]: t for t in resp.json()["teams"]}
    assert teams["T-104"]["atRisk"] is True
    assert teams["T-202"]["atRisk"] is False
    # Computed on read only: the stored team dict never gains the fields.
    assert "atRisk" not in store.get_team("T-104")
    assert "atRiskReasons" not in store.get_team("T-104")
    assert store.get_team("T-108")["status"] == "At risk"  # legacy stored string untouched
