"""Admin, Department Head, Milestone weights, Reports, Audit logs, Settings, Notifications, and Uploads."""
from __future__ import annotations

import csv
import io
import uuid
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..security import get_current_user, require_role, visible_team_ids
from ..store import store

router = APIRouter(tags=["Admin & Operations"])


class MilestoneItem(BaseModel):
    id: str
    name: str
    weight: int = Field(..., ge=1, le=100)


class MilestoneWeightsUpdate(BaseModel):
    milestones: list[MilestoneItem]


class PortalSettingsUpdate(BaseModel):
    allowedTypes: str
    maxUploadMb: int = Field(..., ge=1, le=50)
    teamSize: int = Field(..., ge=1, le=10)


@router.get("/overview")
def portal_overview(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    tids = visible_team_ids(current_user)
    teams = [t for t in store.teams if t["id"] in tids]
    tickets = [t for t in store.tickets if t["teamId"] in tids]
    tasks = [t for t in store.tasks if t["teamId"] in tids]
    return {
        "total_students": 1024 if current_user["role"] == "admin" else len([s for s in store.students if s.get("teamId") in tids]),
        "total_teams": 256 if current_user["role"] == "admin" else len(teams),
        "at_risk_teams": len([t for t in teams if t["status"] == "At risk"]),
        "overdue_tasks": len([t for t in tasks if t["status"] == "Overdue"]),
        "open_tickets": len([t for t in tickets if t["status"] in ("Open", "In progress", "Escalated")]),
        "escalated_tickets": len([t for t in tickets if t["status"] == "Escalated"]),
    }


@router.get("/milestones")
def get_milestones(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"items": store.milestones}


@router.put("/milestones")
def update_milestones(
    payload: MilestoneWeightsUpdate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    total = sum(m.weight for m in payload.milestones)
    if total != 100:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Milestone weights must sum to 100% (got {total}%)")
    store.milestones = [m.model_dump() for m in payload.milestones]
    store.log_audit(current_user["name"], "update_weights", "Milestones", ", ".join(f"{m.id}:{m.weight}%" for m in payload.milestones))
    return {"items": store.milestones}


@router.get("/reports/teams/export")
def export_teams_csv(current_user: dict[str, Any] = Depends(require_role("admin", "department_head"))):
    tids = visible_team_ids(current_user)
    teams = [t for t in store.teams if t["id"] in tids]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["ID", "Name", "Dept", "Milestone", "Progress", "Status"])
    for t in teams:
        writer.writerow([t["id"], t["name"], t["dept"], t["milestone"], f"{t['progress']}%", t["status"]])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=mdcp-teams.csv"},
    )


@router.get("/audit-logs")
def list_audit_logs(current_user: dict[str, Any] = Depends(require_role("admin", "department_head"))) -> dict[str, Any]:
    return {"items": store.audit_logs, "total": len(store.audit_logs)}


@router.get("/settings")
def get_settings(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return store.settings


@router.put("/settings")
def update_settings(
    payload: PortalSettingsUpdate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    store.settings.update(payload.model_dump())
    store.log_audit(current_user["name"], "update_settings", "Portal", f"Max upload {payload.maxUploadMb} MB, team size {payload.teamSize}")
    return store.settings


@router.get("/notifications")
def list_notifications(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    items = [n for n in store.notifications if n["userId"] in (current_user["id"], "all")]
    return {"items": items, "total": len(items)}


@router.post("/notifications/read-all")
def mark_notifications_read(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, str]:
    for n in store.notifications:
        if n["userId"] in (current_user["id"], "all"):
            n["unread"] = False
    return {"message": "All notifications marked read"}


@router.post("/uploads")
async def upload_file(
    file: UploadFile = File(...),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    allowed = {ext.strip().lower() for ext in store.settings["allowedTypes"].split(",") if ext.strip()}
    ext = (file.filename or "").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File type '.{ext}' is not allowed. Allowed: {', '.join(sorted(allowed))}",
        )
    data = await file.read()
    max_bytes = store.settings["maxUploadMb"] * 1024 * 1024
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds {store.settings['maxUploadMb']} MB limit",
        )
    rec = {"id": str(uuid.uuid4()), "filename": file.filename, "size_bytes": len(data), "uploaded_by": current_user["id"]}
    store.uploads.append(rec)
    return rec
