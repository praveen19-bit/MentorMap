"""Admin, Department Head, Milestone weights, Reports, Audit logs, Settings, Notifications, and Uploads."""
from __future__ import annotations

import csv
import io
import uuid
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from ..security import get_current_user, require_role, validate_portal_settings, visible_team_ids
from ..services import storage
from ..services.storage import (
    InvalidUploadError,
    UploadTooLargeError,
    download_headers,
    ensure_upload_access,
    read_and_validate_upload,
)
from ..store import apply_search, next_id, paginate, store

router = APIRouter(tags=["Admin & Operations"])


class MilestoneItem(BaseModel):
    id: str
    name: str
    weight: int = Field(..., ge=1, le=100)


class MilestoneWeightsUpdate(BaseModel):
    milestones: list[MilestoneItem]


class PortalSettingsUpdate(BaseModel):
    allowedTypes: str
    maxUploadMb: int = Field(..., ge=1, le=10)
    teamSize: int = Field(..., ge=1, le=10)


class AdminUserCreate(BaseModel):
    """Create a login account. ``id`` is optional except for students,
    whose id is their registration number (e.g. 1RV23CS014)."""

    name: str
    email: str
    role: Literal["mentor", "department_head", "admin", "student"]
    dept: str = ""
    id: Optional[str] = None


def _public_admin_user(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
        "role": user["role"],
        "dept": user.get("dept", ""),
        "must_change_password": user.get("must_change_password", False),
        "is_active": user.get("is_active", True),
    }


@router.get("/overview")
def portal_overview(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    tids = visible_team_ids(current_user)
    teams = [t for t in store.teams if t["id"] in tids]
    tickets = [t for t in store.tickets if t["teamId"] in tids]
    tasks = [t for t in store.tasks if t["teamId"] in tids]
    return {
        # Real counts, not the hardcoded 1024/256 the old code returned
        # for admins (audit 1.3). Admins see the whole portal; other
        # roles see only their visible teams.
        "total_students": len(store.students) if current_user["role"] == "admin" else len([s for s in store.students if s.get("teamId") in tids]),
        "total_teams": len(teams),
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


@router.post("/admin/purge-demo-data")
def purge_demo_data_endpoint(current_user: dict[str, Any] = Depends(require_role("admin"))) -> dict[str, Any]:
    """One-off cleanup of the demo seed rows that leaked into the live
    database (see app/demo_purge.py). Admin-only and rate-limited in
    main.py like the other admin writes (5/min). Idempotent: a second
    call deletes nothing. Returns a per-collection report of what was
    deleted. Milestones, settings and departments are never touched."""
    from ..demo_purge import purge_demo_data

    return purge_demo_data(store, actor=current_user["name"])


@router.get("/settings")
def get_settings(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return store.settings


@router.put("/settings")
def update_settings(
    payload: PortalSettingsUpdate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    # Mass-assignment guard (audit 3.13): reject executable extensions
    # and maxUploadMb above the hard cap before anything is stored.
    try:
        validate_portal_settings(payload.allowedTypes, payload.maxUploadMb)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    store.settings.update(payload.model_dump())
    store.log_audit(current_user["name"], "update_settings", "Portal", f"Max upload {payload.maxUploadMb} MB, team size {payload.teamSize}")
    return store.settings


@router.get("/admin/users")
def list_admin_users(
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    items = [_public_admin_user(u) for u in store.users_by_id.values()]
    items = apply_search(items, q, ["id", "name", "email", "role", "dept"])
    return paginate(items, page, page_size)


@router.post("/admin/users", status_code=status.HTTP_201_CREATED)
def create_admin_user(
    payload: AdminUserCreate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    """Create a mentor / HOD / admin / student login account (P0-8).

    The account gets a random temporary password with
    ``must_change_password=True``. The password is returned ONLY in this
    admin-only response — the admin must share it with the user out of
    band; it is never logged. No user is created for a duplicate email
    (409). A mentor is also mirrored into the mentors directory so they
    can be assigned to teams; a student account alone does not create a
    student record — use POST /students for that.
    """
    email = payload.email.strip()
    if store.find_user_by_email(email) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Email {email} is already registered to another user",
        )
    if payload.role == "student" and not (payload.id or "").strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Student accounts require an id (registration number)",
        )
    if payload.id:
        user_id = payload.id.strip()
        if user_id in store.users_by_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"User {user_id} already exists",
            )
    else:
        prefix = {"mentor": "MNT", "department_head": "HOD", "admin": "ADM"}[payload.role]
        user_id = next_id(prefix, set(store.users_by_id))
    user, temp_password = store.ensure_user_account(
        user_id, payload.name, email, payload.role, payload.dept
    )
    if payload.role == "mentor" and not any(m["id"] == user_id for m in store.mentors):
        store.mentors.append(
            {
                "id": user_id,
                "name": payload.name,
                "email": email,
                "dept": payload.dept,
                "assignedTeams": 0,
                "maxTeams": 5,
                "openTickets": 0,
            }
        )
    store.log_audit(current_user["name"], "create_user", user_id, f"Created {payload.role} account for {payload.name}")
    return {**_public_admin_user(user), "temporary_password": temp_password, "user_created": True}


@router.patch("/admin/users/{user_id}/deactivate")
def deactivate_admin_user(
    user_id: str,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    """Set is_active=False. Deactivated users fail login (auth.login
    returns 403) and every authenticated call (security.get_current_user
    returns 401 for inactive users)."""
    user = store.users_by_id.get(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    user["is_active"] = False
    store.log_audit(current_user["name"], "deactivate_user", user_id, f"Deactivated {user['name']}")
    return _public_admin_user(user)


@router.patch("/admin/users/{user_id}/activate")
def activate_admin_user(
    user_id: str,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    user = store.users_by_id.get(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    user["is_active"] = True
    store.log_audit(current_user["name"], "activate_user", user_id, f"Reactivated {user['name']}")
    return _public_admin_user(user)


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


@router.get("/uploads")
def list_uploads(
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """List uploads the caller may see (frontend Uploads page).

    Admins see everything; mentors/HODs see uploads from their teams;
    students see uploads from their own team or uploaded by themselves.
    """
    role = current_user["role"]
    if role == "admin":
        items = list(store.uploads)
    else:
        tids = visible_team_ids(current_user)
        items = [
            u for u in store.uploads
            if u.get("teamId") in tids or u.get("uploaded_by") == current_user["id"]
        ]
    items = apply_search(items, q, ["filename", "uploaded_by", "teamId"])
    return paginate(items, page, page_size)


@router.delete("/uploads/{file_id}")
def delete_upload(
    file_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    """Delete an upload record (and its stored bytes, best effort).

    Allowed for admins, the uploader, and the mentor of the upload's team.
    """
    rec = next((u for u in store.uploads if u["id"] == file_id), None)
    if not rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")
    if current_user["role"] != "admin":
        ensure_upload_access(current_user, rec, teams=store.teams, students=store.students)
        if rec.get("uploaded_by") != current_user["id"] and current_user["role"] not in ("mentor", "department_head"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed to delete this file")
    store.uploads = [u for u in store.uploads if u["id"] != file_id]
    try:
        from ..services.storage import _LOCAL_UPLOAD_DIR
        if rec.get("storage") != "s3" and rec.get("key"):
            target = _LOCAL_UPLOAD_DIR / rec["key"]
            if target.is_file():
                target.unlink()
    except Exception:
        pass  # record is gone; a stray blob is harmless and retried never
    return {"message": "Upload deleted"}


@router.post("/uploads")
async def upload_file(
    file: UploadFile = File(...),
    teamId: str = Form(""),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    # Extension allow-list from portal settings, then magic-byte
    # validation + a streaming size check (audit 3.9 / P0-6). The file
    # is never fully buffered before the size limit is enforced.
    allowed = {ext.strip().lower() for ext in store.settings["allowedTypes"].split(",") if ext.strip()}
    ext = (file.filename or "").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File type '.{ext}' is not allowed. Allowed: {', '.join(sorted(allowed))}",
        )
    max_bytes = store.settings["maxUploadMb"] * 1024 * 1024
    try:
        data, _detected = await read_and_validate_upload(file, max_bytes)
    except UploadTooLargeError:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds {store.settings['maxUploadMb']} MB limit",
        )
    except InvalidUploadError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    file_id = str(uuid.uuid4())
    meta = storage.save_file(
        file_id=file_id,
        filename=file.filename or "upload.bin",
        content_type=file.content_type or "application/octet-stream",
        data=data,
    )
    rec = {
        "id": file_id,
        "filename": file.filename or "upload.bin",
        "size_bytes": len(data),
        "uploaded_by": current_user["id"],
        "teamId": (teamId or "").strip(),
        "url": f"/api/v1/uploads/{file_id}",
        **meta,
    }
    store.uploads.append(rec)
    return rec


@router.get("/uploads/{file_id}")
def download_file(
    file_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> Response:
    rec = next((u for u in store.uploads if u["id"] == file_id), None)
    if not rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")
    # Authorisation (audit 3.10): uploader, team member, team mentor,
    # dept HOD, or admin only — a bare UUID is not enough.
    ensure_upload_access(current_user, rec, teams=store.teams, students=store.students)
    try:
        data = storage.read_file(rec)
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file not found")
    # Always served as an attachment with a sanitised filename (audit
    # 3.9): never inline, never the raw client-supplied filename.
    headers = download_headers(rec["filename"], rec.get("content_type"))
    return Response(content=data, media_type=headers["Content-Type"], headers=headers)

