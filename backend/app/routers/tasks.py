"""Tasks and progress review endpoints.

Task state machine (audit 1.7 / 1.11):
    In progress --(progress 100%)--> Pending review --(review)--> Completed
                                                          |--(review)--> Rejected
                                                          |--(review)--> Changes requested
    Changes requested / Rejected --(progress update)--> In progress / Pending review
    Overdue behaves like In progress for updates (see store.compute_overdue).
    Completed is terminal: progress updates and reviews on it are rejected.
    Reviews are only valid from Pending review.
"""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from ..security import ensure_team_access, get_current_user, require_role, visible_team_ids
from ..store import apply_search, next_id, paginate, store

router = APIRouter(prefix="/tasks", tags=["Tasks"])

# States a review decision may be applied from, and what it may produce.
TASK_REVIEW_FROM = ("Pending review",)
TASK_TERMINAL = ("Completed",)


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
def list_tasks(
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    tids = visible_team_ids(current_user)
    items = [t for t in store.tasks if t["teamId"] in tids]
    # Overdue is derived, not stored permanently: recompute on each list.
    store.compute_overdue(items)
    items = apply_search(items, q, ["id", "title", "teamId", "status"])
    return paginate(items, page, page_size)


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
    # ensure_team_access 404s when the team does not exist.
    ensure_team_access(current_user, payload.teamId)
    for sid in payload.assignees:
        st = store.get_student(sid)
        if not st:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Assignee student {sid} not found")
        if st.get("teamId") != payload.teamId:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Assignee {sid} does not belong to team {payload.teamId}",
            )
    tid = next_id("TSK", {t["id"] for t in store.tasks})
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
    for sid in payload.assignees:
        store.add_notification(sid, f"New task assigned: {payload.title} ({tid})")
    return task


@router.post("/{task_id}/progress")
def update_progress(
    task_id: str,
    payload: ProgressUpdate,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    task = store.get_task(task_id)
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    ensure_team_access(current_user, task["teamId"])
    # Only an assignee student, the team's mentor, or an admin may update.
    role = current_user["role"]
    if role == "student":
        if current_user["id"] not in task.get("assignees", []):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only an assignee of this task may update its progress",
            )
    elif role == "mentor":
        team = store.get_team(task["teamId"])
        if not team or team.get("mentorId") != current_user["id"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the team's mentor may update this task's progress",
            )
    elif role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only an assignee, the team's mentor, or an admin may update task progress",
        )
    if task["status"] in TASK_TERMINAL:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Task is Completed (terminal) and its progress cannot be changed",
        )
    if task["status"] == "Pending review":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Task is Pending review; wait for the mentor's review before updating progress",
        )
    # progress 0-100 is enforced by the Pydantic model (422 otherwise).
    task["progress"] = payload.progress
    if payload.evidence:
        task["evidence"] = payload.evidence
    task["status"] = "Pending review" if payload.progress >= 100 else "In progress"
    note_txt = f" ({payload.note})" if payload.note else ""
    task["history"].insert(0, f"Progress updated to {payload.progress}% by {current_user['name']}{note_txt}")
    store.log_audit(current_user["name"], "update_progress", task_id, f"Progress set to {payload.progress}%")
    store.recompute_team_progress(task["teamId"])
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
    if task["status"] in TASK_TERMINAL:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Task is {task['status']} (terminal) and cannot be reviewed again",
        )
    if task["status"] not in TASK_REVIEW_FROM:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only a task in Pending review can be reviewed (current status: {task['status']})",
        )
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
    for sid in task.get("assignees", []):
        store.add_notification(sid, f"Task {task_id} reviewed: {task['status']}")
    return task
