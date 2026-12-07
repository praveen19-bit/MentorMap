"""Problem statement CRUD endpoints."""
from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from ..security import get_current_user, require_role
from ..store import store

router = APIRouter(prefix="/problems", tags=["Problem Statements"])


class ProblemPayload(BaseModel):
    title: str
    context: str = ""
    problem: str
    target: str = ""
    solution: str = ""
    outcome: str = ""
    features: str = ""


class ProblemUpdate(BaseModel):
    title: Optional[str] = None
    context: Optional[str] = None
    problem: Optional[str] = None
    target: Optional[str] = None
    solution: Optional[str] = None
    outcome: Optional[str] = None
    features: Optional[str] = None


@router.get("")
def list_problems(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"items": store.problems, "total": len(store.problems)}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_problem(
    payload: ProblemPayload,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    pid = f"PS-{len(store.problems) + 1:02d}"
    obj = {"id": pid, **payload.model_dump()}
    store.problems.insert(0, obj)
    store.log_audit(current_user["name"], "create_problem", pid, f"Created problem {payload.title}")
    return obj


@router.patch("/{problem_id}")
def update_problem(
    problem_id: str,
    payload: ProblemUpdate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    ps = next((p for p in store.problems if p["id"] == problem_id), None)
    if not ps:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Problem statement not found")
    for k, v in payload.model_dump(exclude_none=True).items():
        ps[k] = v
    store.log_audit(current_user["name"], "update_problem", problem_id, f"Updated problem {ps['title']}")
    return ps
