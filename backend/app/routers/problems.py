"""Problem statement CRUD endpoints."""
from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from ..security import get_current_user, require_role
from ..store import apply_search, next_id, paginate, store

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


def _problem_sort_key(p: dict[str, Any]) -> tuple[int, str]:
    pid = str(p.get("id", ""))
    num = "".join(ch for ch in pid if ch.isdigit())
    return (int(num) if num else 999999, pid)


@router.get("")
def list_problems(
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    # FR-DEP-02: students/mentors see only problems of their own
    # department — where the record carries a dept. Problem statements
    # without a dept are program-wide and stay visible to everyone.
    items = sorted(store.problems, key=_problem_sort_key)
    if current_user["role"] in ("student", "mentor"):
        items = [p for p in items if not p.get("dept") or p["dept"] == current_user.get("dept")]
    items = apply_search(items, q, ["id", "title", "problem", "context", "target"])
    return paginate(items, page, page_size)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_problem(
    payload: ProblemPayload,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    pid = next_id("PS", {p["id"] for p in store.problems})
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
