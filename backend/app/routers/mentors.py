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


@router.get("/mentors")
def list_mentors(
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    items = store.mentors
    if current_user["role"] == "department_head":
        items = [m for m in items if m["dept"] == current_user["dept"]]
    items = apply_search(items, q, ["id", "name", "email", "dept"])
    return paginate(items, page, page_size)


@router.get("/departments")
def list_departments(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"items": store.departments, "total": len(store.departments)}


@router.patch("/departments/{dept_id}/head")
def assign_department_head(
    dept_id: str,
    payload: AssignHeadRequest,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    dept = next((d for d in store.departments if d["id"] == dept_id), None)
    if not dept:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Department not found")
    dept["head"] = payload.head
    store.log_audit(current_user["name"], "assign_dept_head", dept_id, f"Assigned {payload.head} as {dept_id} head")
    return dept
