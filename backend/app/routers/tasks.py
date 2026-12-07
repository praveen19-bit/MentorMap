"""Tasks and progress review endpoints."""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from ..security import ensure_team_access, get_current_user, require_role, visible_team_ids
from ..store import store

router = APIRouter(prefix="/tasks", tags=["Tasks"])


class TaskCreate(BaseModel):
    teamId: str
    title: str
    due: str
    assignees: list[str] = Field(default_factory=list)


class ProgressUpdate(BaseModel):
    progress: int = Field(..., ge=0, le=100)
    note: str = ""
    evidence: str = ""


class TaskReview(BaseModel):
    decision: Literal["approve", "request_changes", "reject"]
    comment: str = ""


@router.get("")
def list_tasks(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    tids = visible_team_ids(current_user)
    items = [t for t in store.tasks if t["teamId"] in tids]
    return {"items": items, "total": len(items)}


@router.get("/{task_id}")
def get_task(task_id: str, current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    task = store.get_task(task_id)
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    ensure_team_access(current_user, task["teamId"])
    return task


@router.post("", status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreate,
    current_user: dict[str, Any] = Depends(require_role("mentor", "admin")),
) -> dict[str, Any]:
    ensure_team_access(current_user, payload.teamId)
    tid = f"TSK-{410 + len(store.tasks)}"
    task = {
        "id": tid,
        "teamId": payload.teamId,
        "title": payload.title,
        "due": payload.due,
        "status": "In progress",
        "progress": 0,
        "assignees": payload.assignees,
        "evidence": "",
        "comments": [],
        "history": [f"Created by {current_user['name']}"],
    }
    store.tasks.insert(0, task)
    store.log_audit(current_user["name"], "create_task", tid, f"Assigned to {len(payload.assignees)} student(s)")
    return task


@router.post("/{task_id}/progress")
def update_progress(
    task_id: str,
    payload: ProgressUpdate,
    current_user: dict[str, Any] = Depends(require_role("student")),
) -> dict[str, Any]:
    task = store.get_task(task_id)
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    ensure_team_access(current_user, task["teamId"])
    task["progress"] = payload.progress
    if payload.evidence:
        task["evidence"] = payload.evidence
    task["status"] = "Pending review" if payload.progress >= 100 else "In progress"
    note_txt = f" ({payload.note})" if payload.note else ""
    task["history"].insert(0, f"Progress updated to {payload.progress}% by {current_user['name']}{note_txt}")
    store.log_audit(current_user["name"], "update_progress", task_id, f"Progress set to {payload.progress}%")
    return task


@router.post("/{task_id}/review")
def review_task(
    task_id: str,
    payload: TaskReview,
    current_user: dict[str, Any] = Depends(require_role("mentor", "admin")),
) -> dict[str, Any]:
    task = store.get_task(task_id)
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    ensure_team_access(current_user, task["teamId"])
    status_map = {
        "approve": "Completed",
        "request_changes": "Changes requested",
        "reject": "Rejected",
    }
    task["status"] = status_map[payload.decision]
    if payload.comment:
        task["comments"].append({"by": current_user["name"], "at": "Just now", "text": payload.comment})
    task["history"].insert(0, f"Reviewed ({task['status']}) by {current_user['name']}")
    store.log_audit(current_user["name"], "review_task", task_id, f"Decision: {task['status']}")
    return task
