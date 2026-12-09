"""Mentors and departments endpoints."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from ..security import get_current_user, require_role
from ..store import apply_search, paginate, store

router = APIRouter(tags=["Mentors & Departments"])


class AssignHeadRequest(BaseModel):
    head: str


class DepartmentCreate(BaseModel):
    id: str
    name: str
    head: str = ""


def _resolve_head_user(value: str) -> dict[str, Any] | None:
    """Resolve a department-head reference to a department_head user.

    Callers pass either a user id (the API convention) or a display name
    (the frontend's head selects send names). Either must match an
    existing user with role ``department_head``; anything else is not a
    valid head assignment (FR-DEP-01).
    """
    value = (value or "").strip()
    if not value:
        return None
    user = store.users_by_id.get(value)
    if user is not None and user.get("role") == "department_head":
        return user
    matches = [
        u for u in store.users_by_id.values()
        if u.get("role") == "department_head" and u.get("name") == value
    ]
    return matches[0] if matches else None


@router.get("/mentors")
def list_mentors(
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    # FR-MEN-03 scoping: students and mentors see only mentors of their
    # own department; HODs their own department; admins see all.
    items = store.mentors
    if current_user["role"] in ("student", "mentor", "department_head"):
        items = [m for m in items if m["dept"] == current_user.get("dept")]
    items = apply_search(items, q, ["id", "name", "email", "dept"])
    return paginate(items, page, page_size)


@router.get("/departments")
def list_departments(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    # FR-DEP-02: students/mentors see only their own department (a
    # department record's id IS its department); admin/HOD behaviour
    # is unchanged (HODs see all — their scope is enforced on the
    # data inside each department, not on the directory itself).
    items = store.departments
    if current_user["role"] in ("student", "mentor"):
        items = [d for d in items if d["id"] == current_user.get("dept") or d.get("dept") == current_user.get("dept")]
    return {"items": items, "total": len(items)}


@router.post("/departments", status_code=status.HTTP_201_CREATED)
def create_department(
    payload: DepartmentCreate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    """Create a department (FR-DEP-01). The id must be unique (409).
    Departments previously only ever came from the seed/CSV import."""
    dept_id = payload.id.strip()
    if not dept_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Department id is required")
    if any(d["id"] == dept_id for d in store.departments):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Department {dept_id} already exists",
        )
    head_user = _resolve_head_user(payload.head) if payload.head else None
    if payload.head and head_user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"No department_head user matches head {payload.head!r}",
        )
    dept = {
        "id": dept_id,
        "name": payload.name,
        "head": head_user["name"] if head_user else "",
        "head_user_id": head_user["id"] if head_user else "",
        "teams": 0,
        "students": 0,
    }
    store.departments.append(dept)
    store.log_audit(current_user["name"], "create_department", dept_id, f"Created department {payload.name}")
    return dept


@router.patch("/departments/{dept_id}/head")
def assign_department_head(
    dept_id: str,
    payload: AssignHeadRequest,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    dept = next((d for d in store.departments if d["id"] == dept_id), None)
    if not dept:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Department not found")
    # FR-DEP-01: the head must be an existing user with the
    # department_head role — no more free-text names. The caller passes
    # the user's id or display name (the frontend sends names); the
    # department stores the display name (as the seed data does) plus
    # the user id for traceability. An existing user with the wrong
    # role is a 400; no matching user at all is a 404.
    raw = payload.head.strip()
    by_id = store.users_by_id.get(raw)
    if by_id is not None and by_id.get("role") != "department_head":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"User {by_id['id']} is a {by_id.get('role')}, not a department_head",
        )
    head_user = _resolve_head_user(raw)
    if head_user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No department_head user matches {raw!r}",
        )
    dept["head"] = head_user["name"]
    dept["head_user_id"] = head_user["id"]
    store.log_audit(current_user["name"], "assign_dept_head", dept_id, f"Assigned {head_user['name']} as {dept_id} head")
    return dept
