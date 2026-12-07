"""Support tickets lifecycle endpoints."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from ..security import ensure_team_access, get_current_user, require_role, visible_team_ids
from ..store import store

router = APIRouter(prefix="/tickets", tags=["Tickets"])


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


@router.get("")
def list_tickets(
    status_filter: str = "All",
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    tids = visible_team_ids(current_user)
    items = [t for t in store.tickets if t["teamId"] in tids]
    if status_filter != "All":
        items = [t for t in items if t["status"] == status_filter]
    return {"items": items, "total": len(items)}


@router.get("/{ticket_id}")
def get_ticket(ticket_id: str, current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    tck = store.get_ticket(ticket_id)
    if not tck:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ticket not found")
    ensure_team_access(current_user, tck["teamId"])
    return tck


@router.post("", status_code=status.HTTP_201_CREATED)
def create_ticket(
    payload: TicketCreate,
    current_user: dict[str, Any] = Depends(require_role("student")),
) -> dict[str, Any]:
    st = store.get_student(current_user["id"])
    team_id = payload.teamId or (st["teamId"] if st else "")
    team = ensure_team_access(current_user, team_id)
    mentor = next((m for m in store.mentors if m["id"] == team["mentorId"]), None)
    tid = f"TCK-{220 + len(store.tickets)}"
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
        "timeline": [f"Opened by {current_user['name']} · just now"],
    }
    store.tickets.insert(0, tck)
    store.log_audit(current_user["name"], "create_ticket", tid, payload.title)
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
    tck["timeline"].append(f"Comment by {current_user['name']}: {payload.text}")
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
    tck["status"] = "Escalated"
    tck["timeline"].append(f"Escalated by {current_user['name']}")
    store.log_audit(current_user["name"], "escalate_ticket", ticket_id, "Ticket escalated")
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
    tck["status"] = "Resolved"
    tck["timeline"].append(f"Marked Resolved by {current_user['name']}")
    store.log_audit(current_user["name"], "resolve_ticket", ticket_id, "Ticket resolved")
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
    tck["timeline"].append(f"Confirmed resolved & closed by {current_user['name']}")
    store.log_audit(current_user["name"], "close_ticket", ticket_id, "Confirmed resolved by student")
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
    tck["assignedTo"] = payload.assignedTo
    tck["timeline"].append(f"Reassigned to {payload.assignedTo} by {current_user['name']}")
    store.log_audit(current_user["name"], "reassign_ticket", ticket_id, f"Assigned to {payload.assignedTo}")
    return tck
