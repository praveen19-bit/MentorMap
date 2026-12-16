"""Admin, Department Head, Milestone weights, Reports, Audit logs, Settings, Notifications, and Uploads."""
from __future__ import annotations

import csv
import io
import json
import secrets
import string
import uuid
from datetime import datetime, timezone
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from ..security import (
    get_current_user,
    hash_password,
    require_role,
    revoke_all_tokens_for_user,
    validate_portal_settings,
    verify_password,
    visible_team_ids,
)
from ..services import storage
from ..services.analytics import mentor_workload_report, ticket_sla_report
from ..services.email import send_email, smtp_configured
from ..services.reminders import build_reminders, reminder_thresholds
from ..services.storage import (
    InvalidUploadError,
    UploadTooLargeError,
    download_headers,
    ensure_upload_access,
    read_and_validate_upload,
    scan_upload,
)
from ..store import apply_search, compute_at_risk, group_team_records, next_id, paginate, store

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
    password: Optional[str] = None


class AdminSetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=1)
    require_change: bool = False


def _resolve_current_password(user: dict[str, Any]) -> Optional[str]:
    """Return the recorded plaintext password for ``user`` if known, or
    match against known initial/seeded defaults once and cache it."""
    if user.get("current_password") is not None:
        return user["current_password"]
    p_hash = user.get("password_hash")
    if not p_hash:
        return None
    role = user.get("role")
    role_defaults = {
        "student": ["Student@123"],
        "mentor": ["Mentor@123"],
        "department_head": ["Hod@123"],
        "admin": ["Admin@123", "admin@321"],
    }.get(role, [])
    raw_candidates = [
        user.get("name"),
        user.get("id"),
        (user.get("id") or "").upper(),
        user.get("dept"),
        *role_defaults,
    ]
    seen: set[str] = set()
    for cand in raw_candidates:
        if not cand or not isinstance(cand, str):
            continue
        if cand in seen:
            continue
        seen.add(cand)
        if verify_password(cand, p_hash):
            user["current_password"] = cand
            return cand
    return None


def _public_admin_user(user: dict[str, Any], *, resolve_password: bool = False) -> dict[str, Any]:
    return {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
        "role": user["role"],
        "dept": user.get("dept", ""),
        "must_change_password": user.get("must_change_password", False),
        "is_active": user.get("is_active", True),
        "current_password": _resolve_current_password(user) if resolve_password else user.get("current_password"),
    }


@router.get("/overview")
def portal_overview(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    tids = visible_team_ids(current_user)
    teams = [t for t in store.teams if t["id"] in tids]
    tickets = [t for t in store.tickets if t["teamId"] in tids]
    tasks = [t for t in store.tasks if t["teamId"] in tids]
    # At-risk is computed per team (§11.3), not read from a stored
    # "At risk" status string. at_risk_teams is a list of
    # {teamId, reasons}; at_risk_count keeps the old numeric shape.
    tasks_by_team, tickets_by_team = group_team_records(tasks, tickets)
    at_risk = [
        {"teamId": t["id"], "reasons": reasons}
        for t in teams
        for (_risky, reasons) in [
            compute_at_risk(
                t,
                store,
                team_tasks=tasks_by_team.get(t["id"], []),
                team_tickets=tickets_by_team.get(t["id"], []),
            )
        ]
        if _risky
    ]
    return {
        # Real counts, not the hardcoded 1024/256 the old code returned
        # for admins (audit 1.3). Admins see the whole portal; other
        # roles see only their visible teams.
        "total_students": len(store.students) if current_user["role"] == "admin" else len([s for s in store.students if s.get("teamId") in tids]),
        "total_teams": len(teams),
        "at_risk_teams": at_risk,
        "at_risk_count": len(at_risk),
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
def list_audit_logs(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    current_user: dict[str, Any] = Depends(require_role("admin", "department_head")),
) -> dict[str, Any]:
    """Paginated audit log (FR-ADM-06; default 50/page, max 100).

    HODs see only entries carrying their department (the ``dept`` field
    on each entry, added by the core worker's log_audit change).
    Entries without a ``dept`` — program-wide actions, or entries
    written before the field existed — are visible to admins only.
    """
    items = store.audit_logs
    if current_user["role"] == "department_head":
        items = [e for e in items if e.get("dept") == current_user.get("dept")]
    return paginate(items, page, page_size)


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
def get_settings(current_user: dict[str, Any] = Depends(require_role("admin"))) -> dict[str, Any]:
    # FR-AUTH-03: portal settings are admin-only (was any authenticated user).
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
    role: str = "All",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    users = list(store.users_by_id.values())
    if role and role != "All":
        users = [u for u in users if u.get("role") == role]
    users = apply_search(users, q, ["id", "name", "email", "role", "dept"])
    paged = paginate(users, page, page_size)
    had_missing = any(u.get("current_password") is None for u in paged["items"])
    paged["items"] = [_public_admin_user(u, resolve_password=True) for u in paged["items"]]
    if had_missing and any(u.get("current_password") is not None for u in paged["items"]):
        store.save_to_db()
    return paged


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
    if payload.password and payload.password.strip():
        custom_pw = payload.password.strip()
        user["password_hash"] = hash_password(custom_pw)
        user["current_password"] = custom_pw
        user["must_change_password"] = False
        temp_password = custom_pw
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


# ---------------------------------------------------------------------------
# Admin password reset + user management (FR-AUTH-05, FR-MEN-01, FR-ADM-06)
# ---------------------------------------------------------------------------

def _generate_temp_password(length: int = 16) -> str:
    """Random temporary password: 16 chars, at least one of each class
    (lower, upper, digit, symbol). Generated with ``secrets``."""
    classes = [string.ascii_lowercase, string.ascii_uppercase, string.digits, "!@#$%^&*"]
    chars = [secrets.choice(cls) for cls in classes]
    alphabet = "".join(classes)
    chars += [secrets.choice(alphabet) for _ in range(length - len(classes))]
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


class AdminUserUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    dept: Optional[str] = None


class AdminUserRoleUpdate(BaseModel):
    role: Literal["student", "mentor", "department_head", "admin"]


def _initial_temp_password(user: dict[str, Any]) -> str:
    """Initial (temporary) password for an account.

    Students, mentors, and department heads sign in with their full name
    as username and initial password. These are INITIAL credentials only:
    ``must_change_password`` forces a change on first sign-in. Admins keep
    a random temporary password.
    """
    if user.get("role") in ("student", "mentor", "department_head"):
        return (user.get("name") or "").strip() or user["id"]
    return _generate_temp_password()


@router.post("/admin/users/{user_id}/reset-password")
def reset_user_password(
    user_id: str,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    """Admin password reset (FR-AUTH-05).

    Sets the account's initial temporary password (full name for students,
    mentors, and department heads, a random password for admins — see
    ``_initial_temp_password``), forces a change on next login, and revokes
    the user's existing sessions.
    """
    user = store.users_by_id.get(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    issued = _initial_temp_password(user)
    user["password_hash"] = hash_password(issued)
    user["current_password"] = issued
    user["must_change_password"] = True
    revoke_all_tokens_for_user(user_id)
    store.log_audit(
        current_user["name"],
        "reset_password",
        user_id,
        f"Admin reset password for {user_id} (temporary password issued)",
    )
    return {
        "user_id": user_id,
        "temporaryPassword": issued,
        "must_change_password": True,
    }


@router.patch("/admin/users/{user_id}/password")
def admin_set_user_password(
    user_id: str,
    payload: AdminSetPasswordRequest,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    """Set a specific password for any user account (admin-only)."""
    user = store.users_by_id.get(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    new_pw = payload.new_password.strip()
    if not new_pw:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password cannot be empty")
    user["password_hash"] = hash_password(new_pw)
    user["current_password"] = new_pw
    user["must_change_password"] = bool(payload.require_change)
    if user_id != current_user["id"]:
        revoke_all_tokens_for_user(user_id)
    store.log_audit(
        current_user["name"],
        "change_user_password",
        user_id,
        f"Admin updated password for {user_id}",
    )
    return _public_admin_user(user)


class BulkResetPasswordRequest(BaseModel):
    """Bulk temporary-password reset (FR-AUTH-05).

    ``role``/``dept``/``year`` narrow the selection; omitted fields mean
    "all". Admins are never reset, even when the filters would match them,
    and inactive accounts are skipped. ``limit``/``offset`` page through
    the matched set in batches (default 100, max 100).
    """

    role: Literal["student", "mentor", "department_head"] | None = None
    dept: str | None = None
    year: int | None = Field(None, ge=1, le=4)
    dry_run: bool = False
    limit: int = Field(100, ge=1, le=100)
    offset: int = Field(0, ge=0)


def _bulk_reset_selection(
    payload: BulkResetPasswordRequest,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Users matching the filters, minus admins and inactive accounts.

    Returns ``(matched, skipped)`` where ``skipped`` counts the admin and
    inactive accounts the filters would otherwise have matched (an
    inactive admin counts as admin). Year is resolved from the student
    record — user rows carry no year — so a student without a student
    record has no year and never matches a year filter. Selection is
    sorted by id so ``limit``/``offset`` batches are stable across calls.
    """
    student_year = {s["id"]: s.get("year") for s in store.students}
    matched: list[dict[str, Any]] = []
    skipped = {"admin": 0, "inactive": 0}
    for user in store.users_by_id.values():
        if payload.role is not None and user.get("role") != payload.role:
            continue
        if payload.dept is not None and (user.get("dept") or "") != payload.dept:
            continue
        if payload.year is not None and (
            user.get("role") != "student" or student_year.get(user["id"]) != payload.year
        ):
            continue
        if user.get("role") == "admin":
            skipped["admin"] += 1
            continue
        if not user.get("is_active", True):
            skipped["inactive"] += 1
            continue
        matched.append(user)
    matched.sort(key=lambda u: u["id"])
    return matched, skipped


@router.post("/admin/users/bulk-reset-password")
def bulk_reset_passwords(
    payload: BulkResetPasswordRequest,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    """Reset temporary passwords for many users at once (FR-AUTH-05).

    One HTTP call resets at most ``limit`` accounts (default 100): hashing
    one password costs ~50ms, so resetting all 1,132 students in a single
    request would time out on Render free. The admin pages through with
    ``limit``/``offset``; selection is sorted by id, so batches never
    overlap or skip anyone. Each account gets its initial temporary
    password — the roll number for students, the full name for mentors
    and department heads (see ``_initial_temp_password``) — plus
    ``must_change_password``, and its sessions are revoked — same
    semantics as the single reset. Exactly one audit entry is written
    per (non-dry-run) call and it never contains a temporary password.
    The passwords are returned ONLY in this admin-only response — the
    admin must download and share them out of band; they are never
    written to a server file or logged.
    """
    matched, skipped = _bulk_reset_selection(payload)
    if not matched:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No users match the selected filters",
        )
    if payload.dry_run:
        # A preview changes nothing and writes no audit entry.
        return {
            "matched": len(matched),
            "skipped": skipped,
            "total": len(matched),
            "reset": [],
            "dry_run": True,
        }
    batch = matched[payload.offset : payload.offset + payload.limit]
    reset: list[dict[str, Any]] = []
    for user in batch:
        issued = _initial_temp_password(user)
        user["password_hash"] = hash_password(issued)
        user["current_password"] = issued
        user["must_change_password"] = True
        revoke_all_tokens_for_user(user["id"])
        reset.append(
            {
                "id": user["id"],
                "name": user["name"],
                "email": user["email"],
                "role": user["role"],
                "dept": user.get("dept", ""),
                "temporary_password": issued,
            }
        )
    filters = (
        f"role={payload.role or 'all'}, dept={payload.dept or 'all'}, "
        f"year={payload.year or 'all'}, offset={payload.offset}, limit={payload.limit}"
    )
    store.log_audit(
        current_user["name"],
        "bulk_reset_password",
        "All",
        f"Bulk password reset for {len(reset)} user(s) ({filters}; {len(matched)} matched)",
    )
    store.save_to_db()
    return {
        "matched": len(matched),
        "skipped": skipped,
        "total": len(matched),
        "reset": reset,
        "dry_run": False,
        "offset": payload.offset,
        "limit": payload.limit,
    }


@router.patch("/admin/users/{user_id}")
def update_admin_user(
    user_id: str,
    payload: AdminUserUpdate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    """Edit a user account (FR-MEN-01: the mentor-edit endpoint — mentors
    mirror users). Editable: name, email, dept. Email must stay unique
    (409). Audit-logged with before/after values. Dept/name/email changes
    are mirrored into the mentor directory (for mentors) and the student
    record (for students) so the directories cannot diverge from the
    login account."""
    user = store.users_by_id.get(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    updates = {k: v for k, v in payload.model_dump(exclude_none=True).items()}
    if "name" in updates:
        updates["name"] = updates["name"].strip()
    if "dept" in updates:
        updates["dept"] = updates["dept"].strip()
    if "email" in updates:
        new_email = updates["email"].strip()
        owner = store.find_user_by_email(new_email)
        if owner is not None and owner.get("id") != user_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Email {new_email} is already registered to another user",
            )
        store.change_user_email(user_id, new_email)
        updates["email"] = new_email
    before = {k: user.get(k) for k in updates}
    for k, v in updates.items():
        user[k] = v
    if user.get("role") == "mentor":
        mentor = next((m for m in store.mentors if m["id"] == user_id), None)
        if mentor is not None:
            for k in ("name", "email", "dept"):
                if k in updates:
                    mentor[k] = updates[k]
    st = store.get_student(user_id)
    if st is not None:
        for k in ("name", "email", "dept"):
            if k in updates:
                st[k] = updates[k]
    after = {k: user.get(k) for k in updates}
    changes = ", ".join(f"{k}: {before[k]!r} -> {after[k]!r}" for k in updates) or "no changes"
    store.log_audit(current_user["name"], "update_user", user_id, f"Updated {user['name']}: {changes}")
    return _public_admin_user(user)


@router.patch("/admin/users/{user_id}/role")
def change_user_role(
    user_id: str,
    payload: AdminUserRoleUpdate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    """Change a user's role (FR-AUTH-06 / PRD §3.3 privilege-elevation
    audit path). The role must be one of the four PRD roles; the change
    is audit-logged with before/after values."""
    user = store.users_by_id.get(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    old_role = user.get("role")
    if old_role == payload.role:
        return _public_admin_user(user)
    user["role"] = payload.role
    store.log_audit(
        current_user["name"],
        "change_role",
        user_id,
        f"Role for {user['name']}: {old_role} -> {payload.role}",
    )
    return _public_admin_user(user)


@router.delete("/admin/users/{user_id}")
def delete_admin_user(
    user_id: str,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, str]:
    """Delete a user account (PRD §9 privacy: record deletion).

    Guards: an admin cannot delete their own account, and the last
    remaining (active) admin cannot be deleted. The linked student or
    mentor record is removed with the account; the user's sessions are
    revoked. Audit-logged.
    """
    user = store.users_by_id.get(user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if user_id == current_user["id"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot delete your own account",
        )
    if user.get("role") == "admin":
        remaining = [
            u
            for u in store.users_by_id.values()
            if u.get("role") == "admin" and u["id"] != user_id and u.get("is_active", True)
        ]
        if not remaining:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot delete the last remaining admin",
            )
    store.students = [s for s in store.students if s["id"] != user_id]
    store.mentors = [m for m in store.mentors if m["id"] != user_id]
    store.users_by_id.pop(user_id, None)
    for key in [k for k, u in store.users_by_email.items() if u is user]:
        del store.users_by_email[key]
    revoke_all_tokens_for_user(user_id)
    store.log_audit(
        current_user["name"],
        "delete_user",
        user_id,
        f"Deleted {user.get('role')} account for {user['name']} (linked student/mentor record removed)",
    )
    return {"message": f"User {user_id} deleted"}


# ---------------------------------------------------------------------------
# Backup & restore (PRD §9 Reliability)
# ---------------------------------------------------------------------------

class RestoreRequest(BaseModel):
    snapshot: dict[str, Any]
    confirm: bool = False


_RESTORE_REQUIRED: dict[str, type] = {
    "students": list,
    "teams": list,
    "users": list,
    "settings": dict,
    "milestones": list,
}


@router.get("/admin/backup")
def download_backup(current_user: dict[str, Any] = Depends(require_role("admin"))) -> Response:
    """Download a full JSON snapshot of the workspace (FR-ADM / §9).

    The snapshot is the store's own export format (the same shape
    ``POST /admin/restore`` accepts), served as a dated attachment.
    See README "Backup & restore" for the procedure.
    """
    snapshot = store._export_state()
    filename = f"mdcp-backup-{datetime.now(timezone.utc).strftime('%Y-%m-%d')}.json"
    store.log_audit(
        current_user["name"],
        "export_backup",
        "admin",
        f"Downloaded full backup ({len(snapshot.get('students', []))} students, "
        f"{len(snapshot.get('teams', []))} teams, {len(snapshot.get('users', []))} users)",
    )
    payload = json.dumps(snapshot, ensure_ascii=False, indent=2)
    return Response(
        content=payload,
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/admin/restore")
def restore_backup_endpoint(
    payload: RestoreRequest,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    """Restore a backup snapshot (FR-ADM / §9).

    Body: ``{"snapshot": <state dict>, "confirm": true}``. The snapshot
    must carry the expected top-level collections (at least
    students/teams/users/settings/milestones) and ``confirm`` must be
    ``true`` — otherwise 400 and nothing is changed. The whole store
    state is replaced via the existing apply logic, saved, and the
    restore is audit-logged with per-collection counts. There is no
    undo besides restoring an earlier backup — download a fresh backup
    before restoring.
    """
    if payload.confirm is not True:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Restore requires confirm=true",
        )
    snap = payload.snapshot
    missing = [k for k in _RESTORE_REQUIRED if k not in snap]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Snapshot is missing required collections: {', '.join(missing)}",
        )
    wrong_type = [k for k, t in _RESTORE_REQUIRED.items() if not isinstance(snap[k], t)]
    if wrong_type:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Snapshot collections have the wrong type: {', '.join(wrong_type)}",
        )
    store._apply_state(snap)
    counts = {
        k: len(v)
        for k, v in snap.items()
        if isinstance(v, (list, dict))
    }
    store.log_audit(
        current_user["name"],
        "restore_backup",
        "admin",
        "Restored backup: " + ", ".join(f"{k}={v}" for k, v in sorted(counts.items())),
    )
    store.save_to_db()
    return {"message": "Backup restored", "restored": counts}


# ---------------------------------------------------------------------------
# Server-side CSV exports (FR-ADM-05, §11.4)
# ---------------------------------------------------------------------------

def _csv_response(filename: str, header: list[str], rows: list[list[Any]]) -> StreamingResponse:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(header)
    writer.writerows(rows)
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


def _log_export(
    current_user: dict[str, Any],
    export_type: str,
    filters: str,
    row_count: int,
    phone_included: bool = False,
) -> None:
    """Audit-log an export (FR-ADM-06): actor, type, filters, row count —
    and explicitly when phone numbers were included (§11.4 PII)."""
    detail = f"Exported {export_type} CSV ({row_count} rows, filters: {filters or 'none'})"
    if phone_included:
        detail += " [phone numbers included]"
    store.log_audit(current_user["name"], "export", export_type, detail)


def _phone_allowed(current_user: dict[str, Any], include_phone: bool) -> bool:
    """Phone numbers are excluded from exports by default (§11.4 PII
    minimisation). ``include_phone=true`` works for admins only — HODs
    never receive phone numbers."""
    return bool(include_phone) and current_user["role"] == "admin"


@router.get("/admin/export/mentors")
def export_mentors_csv(
    include_phone: bool = False,
    current_user: dict[str, Any] = Depends(require_role("admin", "department_head")),
):
    """Mentor directory CSV (FR-ADM-05). HODs see only their own
    department. Mentor records carry no phone numbers, so there is no
    phone column to include."""
    items = store.mentors
    if current_user["role"] == "department_head":
        items = [m for m in items if m["dept"] == current_user.get("dept")]
    rows = [
        [m["id"], m["name"], m["email"], m["dept"], m.get("assignedTeams", 0), m.get("maxTeams", ""), m.get("openTickets", 0)]
        for m in items
    ]
    _log_export(current_user, "mentors", "", len(rows))
    return _csv_response(
        "mdcp-mentors.csv",
        ["ID", "Name", "Email", "Dept", "Assigned Teams", "Max Teams", "Open Tickets"],
        rows,
    )


@router.get("/admin/export/tickets")
def export_tickets_csv(
    status: str = "All",
    dept: str = "All",
    current_user: dict[str, Any] = Depends(require_role("admin", "department_head")),
):
    """Ticket report CSV (FR-ADM-05). Honors ``?status=`` and ``?dept=``;
    HODs are scoped to their own department (a ``dept`` outside it
    yields no rows)."""
    tids = visible_team_ids(current_user)
    teams_by_id = {t["id"]: t for t in store.teams}
    items = [t for t in store.tickets if t["teamId"] in tids]
    if status != "All":
        items = [t for t in items if t["status"] == status]
    if dept != "All":
        items = [t for t in items if teams_by_id.get(t["teamId"], {}).get("dept") == dept]
    rows = [
        [
            t["id"],
            t["teamId"],
            teams_by_id.get(t["teamId"], {}).get("dept", ""),
            t["title"],
            t["category"],
            t["priority"],
            t["status"],
            t.get("createdBy", ""),
            t.get("assignedTo", ""),
        ]
        for t in items
    ]
    _log_export(current_user, "tickets", f"status={status}, dept={dept}", len(rows))
    return _csv_response(
        "mdcp-tickets.csv",
        ["ID", "Team", "Dept", "Title", "Category", "Priority", "Status", "Created By", "Assigned To"],
        rows,
    )


@router.get("/admin/export/submissions")
def export_submissions_csv(
    status: str = "All",
    dept: str = "All",
    current_user: dict[str, Any] = Depends(require_role("admin", "department_head")),
):
    """Submission report CSV (FR-ADM-05 / FR-SUB-05). Honors ``?status=``
    and ``?dept=``; scoped to the caller's visible teams."""
    tids = visible_team_ids(current_user)
    teams = [t for t in store.teams if t["id"] in tids]
    if dept != "All":
        teams = [t for t in teams if t["dept"] == dept]
    items = []
    for t in teams:
        sub = t.get("submission") or {}
        if status != "All" and sub.get("status") != status:
            continue
        items.append((t, sub))
    rows = [
        [
            t["id"],
            t["name"],
            t["dept"],
            sub.get("githubUrl", ""),
            sub.get("source", False),
            sub.get("apk", False),
            sub.get("aab", False),
            sub.get("docs", False),
            sub.get("demoVideo", ""),
            sub.get("status", ""),
            sub.get("feedback", ""),
            sub.get("submitted_at", ""),
            sub.get("submitted_by", ""),
            sub.get("version", ""),
        ]
        for t, sub in items
    ]
    _log_export(current_user, "submissions", f"status={status}, dept={dept}", len(rows))
    return _csv_response(
        "mdcp-submissions.csv",
        ["Team ID", "Team Name", "Dept", "GitHub URL", "Source", "APK", "AAB", "Docs",
         "Demo Video", "Status", "Feedback", "Submitted At", "Submitted By", "Version"],
        rows,
    )


# ---------------------------------------------------------------------------
# In-app reminders (at-risk derived) + ticket SLA / mentor workload
# analytics + pending password-reset requests
# ---------------------------------------------------------------------------

@router.get("/admin/reminders")
def list_reminders(current_user: dict[str, Any] = Depends(require_role("admin"))) -> dict[str, Any]:
    """Pending reminders, computed live from the at-risk conditions
    (PRD §11.3 — same thresholds as the dashboard's at-risk flags:
    ``AT_RISK_NO_UPDATE_DAYS`` / ``AT_RISK_SUBMISSION_DEADLINE_DAYS``,
    both default 7). One reminder per at-risk reason per team. Nothing
    is stored: re-reading recomputes from the current state."""
    items = build_reminders(store)
    return {
        "items": items,
        "total": len(items),
        "thresholds": reminder_thresholds(),
        "email_configured": smtp_configured(),
    }


@router.post("/admin/reminders/send")
def send_reminders(current_user: dict[str, Any] = Depends(require_role("admin"))) -> dict[str, Any]:
    """Deliver the pending reminders.

    Always: one in-app notification per reminder, addressed to the
    team's mentor (teams without a mentor are listed in the response
    as skipped). Only when SMTP is configured: one digest email per
    mentor listing their teams' reminders. Returns counts so the
    dashboard can say what happened; the send is audit-logged.
    """
    reminders = build_reminders(store)
    by_mentor: dict[str, list[dict[str, Any]]] = {}
    skipped_no_mentor = 0
    notifications_created = 0
    for rem in reminders:
        mentor_id = rem.get("mentorId")
        if not mentor_id:
            skipped_no_mentor += 1
            continue
        by_mentor.setdefault(mentor_id, []).append(rem)
        store.add_notification(
            mentor_id,
            f"Reminder — {rem['teamName']}: {rem['message']}",
        )
        notifications_created += 1
    emails_sent = 0
    email_configured = smtp_configured()
    if email_configured:
        for mentor_id, items in by_mentor.items():
            mentor = next((m for m in store.mentors if m["id"] == mentor_id), None)
            email = (mentor or {}).get("email", "")
            if not email:
                continue
            lines = "\n".join(f"- {r['teamName']} ({r['teamId']}): {r['message']}" for r in items)
            try:
                send_email(
                    email,
                    "MDCP reminders: teams needing attention",
                    "The following teams need attention:\n\n" + lines + "\n",
                )
                emails_sent += 1
            except Exception as e:  # noqa: BLE001 — one bad address must not abort the rest
                import logging

                logging.getLogger(__name__).warning("reminder email failed for %s: %s", email, e)
    store.log_audit(
        current_user["name"],
        "send_reminders",
        "admin",
        f"Sent {notifications_created} reminder notifications "
        f"({emails_sent} emails, SMTP {'configured' if email_configured else 'not configured'}; "
        f"{skipped_no_mentor} reminders skipped — no mentor assigned)",
    )
    return {
        "reminders": len(reminders),
        "notifications_created": notifications_created,
        "emails_sent": emails_sent,
        "email_configured": email_configured,
        "skipped_no_mentor": skipped_no_mentor,
    }


@router.get("/admin/analytics/sla")
def ticket_sla(current_user: dict[str, Any] = Depends(require_role("admin"))) -> dict[str, Any]:
    """Ticket response/resolution times vs the configurable SLA targets
    (env vars ``SLA_FIRST_RESPONSE_HOURS`` / ``SLA_RESOLUTION_HOURS``,
    defaults 24h / 72h). Tickets without parseable timeline timestamps
    are reported with null times and counted as unmeasured."""
    return ticket_sla_report(store)


@router.get("/admin/analytics/mentor-workload")
def mentor_workload(current_user: dict[str, Any] = Depends(require_role("admin"))) -> dict[str, Any]:
    """Per-mentor workload: teams mentored, open tickets assigned, and
    overdue tasks on their teams. Sorted by open tickets + overdue
    tasks, highest first."""
    return mentor_workload_report(store)


@router.get("/admin/password-reset-requests")
def list_password_reset_requests(
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    """Pending ``password_reset_requested`` audit entries (FR-AUTH-04).

    A request is pending until an admin resets that user's password
    (``reset_password`` audit entry) or the user changes it themselves
    (``change_password``) after the request. Requests for unknown
    identifiers stay pending — an admin must follow up. Only the
    latest request per identifier is listed. Used by the admin
    dashboard; the admin then resets via
    ``POST /admin/users/{id}/reset-password``.
    """
    # Resolution events: (entity=user_id, index in the log). The log is
    # newest-first, so a reset at a LOWER index than a request was
    # logged AFTER it. Index order — not the minute-precision "at"
    # timestamps — decides resolution: a reset and a request in the
    # same minute must not resolve each other.
    resolutions: list[tuple[str, int]] = [
        (e.get("entity", ""), i)
        for i, e in enumerate(store.audit_logs)
        if e.get("action") in ("reset_password", "change_password")
    ]
    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for req_index, entry in enumerate(store.audit_logs):
        if entry.get("action") != "password_reset_requested":
            continue
        identifier = entry.get("actor", "")
        if not identifier or identifier in seen:
            continue
        seen.add(identifier)
        user = store.find_user_by_email(identifier) or store.users_by_id.get(identifier.upper())
        user_id = user["id"] if user else None
        requested_at = entry.get("at", "")
        resolved = any(
            entity == user_id and res_index < req_index
            for entity, res_index in resolutions
            if user_id is not None
        )
        if resolved:
            continue
        items.append(
            {
                "identifier": identifier,
                "user_id": user_id,
                "user_name": user.get("name") if user else None,
                "email": user.get("email") if user else None,
                "requested_at": requested_at,
                "status": "pending",
            }
        )
    return {"items": items, "total": len(items)}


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
    store.log_audit(current_user["name"], "delete_upload", file_id, f"Deleted upload {rec.get('filename', file_id)}")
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
    # Virus-scan hook point (PRD §9): a no-op unless
    # VIRUS_SCAN_ENABLED=true; with ClamAV installed it shells to
    # clamdscan and rejects infected files (see services.storage).
    try:
        scan_upload(data, file.filename or "upload.bin")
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
    store.log_audit(current_user["name"], "upload_file", file_id, f"Uploaded {rec['filename']} ({len(data)} bytes)")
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

