"""Support tickets lifecycle endpoints.

Ticket state machine (audit 1.11):
    Open --(start)--> In progress --(resolve)--> Resolved --(confirm)--> Closed
    Open / In progress --(escalate)--> Escalated --(start)--> In progress
    Escalated --(resolve)--> Resolved
    Resolved --(reopen)--> Open
    Closed is terminal: no escalate / resolve / reassign / reopen on it.
    Reassign requires assignedTo to be a real mentor / HOD / admin user.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from ..security import ensure_team_access, get_current_user, require_role, visible_team_ids
from ..store import apply_search, history_entry, next_id, paginate, public_ticket, store, utc_now_iso

router = APIRouter(prefix="/tickets", tags=["Tickets"])

TICKET_OPEN = ("Open", "In progress", "Escalated")
TICKET_TERMINAL = ("Closed",)


class TicketCreate(BaseModel):
    teamId: str = ""
    title: str
    category: str
    priority: str
    desc: str
    image: str = ""


class CommentPayload(BaseModel):
    text: str


class ReassignPayload(BaseModel):
    assignedTo: str


def _notify_user_by_name(name: str, text: str) -> None:
    user = store.find_user_by_name(name)
    if user:
        store.add_notification(user["id"], text)


def _check_transition(tck: dict[str, Any], allowed_from: tuple[str, ...], action: str) -> None:
    if tck["status"] in TICKET_TERMINAL:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Ticket is Closed (terminal) and cannot be {action}",
        )
    if tck["status"] not in allowed_from:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot {action} a ticket in status '{tck['status']}'; allowed from: {', '.join(allowed_from)}",
        )


@router.get("")
def list_tickets(
    status_filter: str = "All",
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    tids = visible_team_ids(current_user)
    items = [t for t in store.tickets if t["teamId"] in tids]
    if status_filter != "All":
        items = [t for t in items if t["status"] == status_filter]
    items = apply_search(items, q, ["id", "title", "category", "priority", "desc", "createdBy", "assignedTo"])
    return paginate([public_ticket(t) for t in items], page, page_size)


@router.get("/{ticket_id}")
def get_ticket(ticket_id: str, current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    tck = store.get_ticket(ticket_id)
    if not tck:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    ensure_team_access(current_user, tck["teamId"])
    return public_ticket(tck)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_ticket(
    payload: TicketCreate,
    current_user: dict[str, Any] = Depends(require_role("student")),
) -> dict[str, Any]:
    st = store.get_student(current_user["id"])
    team_id = payload.teamId or (st["teamId"] if st else "")
    team = ensure_team_access(current_user, team_id)
    mentor = next((m for m in store.mentors if m["id"] == team["mentorId"]), None)
    tid = next_id("TCK", {t["id"] for t in store.tickets})
    tck = {
        "id": tid,
        "teamId": team_id,
        "title": payload.title,
        "category": payload.category,
        "priority": payload.priority,
        "status": "Open",
        "createdBy": current_user["name"],
        "assignedTo": mentor["name"] if mentor else "Unassigned",
        "image": payload.image,
        "desc": payload.desc,
        "createdAt": utc_now_iso(),
        "timeline": [history_entry(f"Opened by {current_user['name']}", by=current_user["id"])],
    }
    store.tickets.insert(0, tck)
    store.log_audit(current_user["name"], "create_ticket", tid, payload.title)
    if mentor:
        store.add_notification(mentor["id"], f"New ticket {tid}: {payload.title}")
    return tck


@router.post("/{ticket_id}/comments")
def comment_ticket(
    ticket_id: str,
    payload: CommentPayload,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    tck = store.get_ticket(ticket_id)
    if not tck:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    ensure_team_access(current_user, tck["teamId"])
    tck["timeline"].append(history_entry(f"Comment by {current_user['name']}: {payload.text}", by=current_user["id"]))
    # FR-ADM-06: ticket comments are audit-logged (comment text truncated
    # in the summary; the full text stays on the ticket timeline).
    store.log_audit(
        current_user["name"],
        "comment_ticket",
        ticket_id,
        f"Comment by {current_user['name']}: {payload.text[:120]}",
    )
    return tck


@router.post("/{ticket_id}/start")
def start_ticket(
    ticket_id: str,
    current_user: dict[str, Any] = Depends(require_role("mentor", "admin")),
) -> dict[str, Any]:
    """Open / Escalated -> In progress (work has started)."""
    tck = store.get_ticket(ticket_id)
    if not tck:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    ensure_team_access(current_user, tck["teamId"])
    _check_transition(tck, ("Open", "Escalated"), "start progress on")
    tck["status"] = "In progress"
    tck["timeline"].append(history_entry(f"Work started by {current_user['name']}", by=current_user["id"]))
    store.log_audit(current_user["name"], "start_ticket", ticket_id, "Ticket moved to In progress")
    return tck


@router.post("/{ticket_id}/escalate")
def escalate_ticket(
    ticket_id: str,
    current_user: dict[str, Any] = Depends(require_role("mentor", "admin")),
) -> dict[str, Any]:
    tck = store.get_ticket(ticket_id)
    if not tck:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    ensure_team_access(current_user, tck["teamId"])
    _check_transition(tck, ("Open", "In progress"), "escalate")
    tck["status"] = "Escalated"
    tck["timeline"].append(history_entry(f"Escalated by {current_user['name']}", by=current_user["id"]))
    store.log_audit(current_user["name"], "escalate_ticket", ticket_id, "Ticket escalated")
    team = store.get_team(tck["teamId"])
    if team:
        hod_ids = [
            u["id"]
            for u in store.users_by_id.values()
            if u.get("role") == "department_head" and u.get("dept") == team.get("dept")
        ]
        if hod_ids:
            store.add_notification(hod_ids, f"Ticket {ticket_id} escalated ({team.get('dept', '')}): {tck['title']}")
    store.recompute_mentor_open_tickets(tck.get("assignedTo", ""))
    return tck


@router.post("/{ticket_id}/resolve")
def resolve_ticket(
    ticket_id: str,
    current_user: dict[str, Any] = Depends(require_role("mentor", "department_head", "admin")),
) -> dict[str, Any]:
    tck = store.get_ticket(ticket_id)
    if not tck:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    ensure_team_access(current_user, tck["teamId"])
    _check_transition(tck, TICKET_OPEN, "resolve")
    tck["status"] = "Resolved"
    tck["timeline"].append(history_entry(f"Marked Resolved by {current_user['name']}", by=current_user["id"]))
    store.log_audit(current_user["name"], "resolve_ticket", ticket_id, "Ticket resolved")
    _notify_user_by_name(tck.get("createdBy", ""), f"Ticket {ticket_id} marked Resolved — please confirm")
    store.recompute_mentor_open_tickets(tck.get("assignedTo", ""))
    return tck


@router.post("/{ticket_id}/confirm")
def confirm_resolved(
    ticket_id: str,
    current_user: dict[str, Any] = Depends(require_role("student")),
) -> dict[str, Any]:
    tck = store.get_ticket(ticket_id)
    if not tck:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    ensure_team_access(current_user, tck["teamId"])
    if tck["status"] != "Resolved":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only Resolved tickets can be confirmed")
    tck["status"] = "Closed"
    tck["timeline"].append(history_entry(f"Confirmed resolved & closed by {current_user['name']}", by=current_user["id"]))
    store.log_audit(current_user["name"], "close_ticket", ticket_id, "Confirmed resolved by student")
    _notify_user_by_name(tck.get("assignedTo", ""), f"Ticket {ticket_id} confirmed Closed by {current_user['name']}")
    store.recompute_mentor_open_tickets(tck.get("assignedTo", ""))
    return tck


@router.post("/{ticket_id}/reopen")
def reopen_ticket(
    ticket_id: str,
    current_user: dict[str, Any] = Depends(require_role("student", "mentor", "admin")),
) -> dict[str, Any]:
    """Resolved -> Open (the fix did not hold). Closed tickets cannot be reopened."""
    tck = store.get_ticket(ticket_id)
    if not tck:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    ensure_team_access(current_user, tck["teamId"])
    if tck["status"] in TICKET_TERMINAL:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ticket is Closed (terminal) and cannot be reopened",
        )
    if tck["status"] != "Resolved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only a Resolved ticket can be reopened (current status: {tck['status']})",
        )
    tck["status"] = "Open"
    tck["timeline"].append(history_entry(f"Reopened by {current_user['name']}", by=current_user["id"]))
    store.log_audit(current_user["name"], "reopen_ticket", ticket_id, "Ticket reopened")
    _notify_user_by_name(tck.get("assignedTo", ""), f"Ticket {ticket_id} reopened by {current_user['name']}")
    store.recompute_mentor_open_tickets(tck.get("assignedTo", ""))
    return tck


@router.post("/{ticket_id}/reassign")
def reassign_ticket(
    ticket_id: str,
    payload: ReassignPayload,
    current_user: dict[str, Any] = Depends(require_role("admin", "department_head")),
) -> dict[str, Any]:
    tck = store.get_ticket(ticket_id)
    if not tck:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    ensure_team_access(current_user, tck["teamId"])
    if tck["status"] in TICKET_TERMINAL:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ticket is Closed (terminal) and cannot be reassigned",
        )
    # assignedTo must be a real mentor / HOD / admin user, not free text.
    # Accept either the user id (e.g. "MNT-014") or the exact display name.
    ref = (payload.assignedTo or "").strip()
    target = store.users_by_id.get(ref) or store.find_user_by_name(ref)
    if target is None or target.get("role") not in ("mentor", "department_head", "admin"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="assignedTo must be an existing mentor, department head, or admin user (id or name)",
        )
    old_assignee = tck.get("assignedTo", "")
    tck["assignedTo"] = target["name"]
    tck["timeline"].append(history_entry(f"Reassigned to {target['name']} by {current_user['name']}", by=current_user["id"]))
    store.log_audit(current_user["name"], "reassign_ticket", ticket_id, f"Assigned to {target['name']}")
    store.add_notification(target["id"], f"Ticket {ticket_id} reassigned to you: {tck['title']}")
    store.recompute_mentor_open_tickets(old_assignee)
    store.recompute_mentor_open_tickets(target["name"])
    return tck
