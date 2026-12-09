"""Tasks and progress review endpoints.

Task state machine (audit 1.7 / 1.11):
    In progress --(progress 100%)--> Pending review --(review)--> Completed
                                                          |--(review)--> Rejected
                                                          |--(review)--> Changes requested
    Changes requested / Rejected --(progress update)--> In progress / Pending review
    Overdue behaves like In progress for updates (see store.compute_overdue).
    Completed is terminal: progress updates and reviews on it are rejected.
    Reviews are only valid from Pending review.

Milestone-weighted progress (FR-PROG-08, §8.3): tasks may link to a
milestone via ``milestoneId``. Team progress is NOT the mean of task
progress any more — it is computed from approved milestone weights in
``store.recompute_team_progress`` (see store.py). Tasks without a
``milestoneId`` keep their per-task ``progress`` for display only.

History/timestamps (FR-PROG-05): task ``history`` entries and reviewer
``comments`` are timestamped objects ``{text, at, by?}`` with real UTC
``at`` values. Legacy plain-string history entries are normalised to
``{text, at: null}`` on read (``store.normalize_history``), never
crashed on. History stays append-only.
"""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from ..security import (
    ensure_team_access,
    get_current_user,
    require_role,
    visible_team_ids,
)
from ..store import (
    annotate_at_risk,
    apply_search,
    history_entry,
    next_id,
    paginate,
    public_task,
    store,
    utc_now_iso,
)

router = APIRouter(prefix="/tasks", tags=["Tasks"])

# Milestone review lives under /milestones (not /tasks), so it gets its
# own router, registered in main.py alongside this one.
milestones_router = APIRouter(prefix="/milestones", tags=["Milestones"])

# States a review decision may be applied from, and what it may produce.
TASK_REVIEW_FROM = ("Pending review",)
TASK_TERMINAL = ("Completed",)


class TaskCreate(BaseModel):
    teamId: str
    title: str
    due: str
    assignees: list[str] = Field(default_factory=list)
    # Optional link to a milestone (store.milestones id, e.g. "M1").
    # Existing tasks keep milestoneId null; the link only matters for
    # milestone review workflow, never for team-progress math (which
    # uses approved milestone weights, not task progress).
    milestoneId: str | None = None


class ProgressUpdate(BaseModel):
    # Either (or both) may be supplied. ``progress`` is display-only
    # (FR-PROG-08: it never feeds team progress, which is milestone
    # weighted). ``status`` lets a student move a task to "In progress"
    # or submit it for review ("Pending review").
    progress: int | None = Field(default=None, ge=0, le=100)
    status: str | None = None
    note: str = ""
    evidence: str = ""


class TaskReview(BaseModel):
    decision: Literal["approve", "request_changes", "reject"]
    comment: str = ""


class MilestoneReview(BaseModel):
    teamId: str
    decision: Literal["approve", "reject", "request_changes"]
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
    return paginate([public_task(t) for t in items], page, page_size)


@router.get("/{task_id}")
def get_task(task_id: str, current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    task = store.get_task(task_id)
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    ensure_team_access(current_user, task["teamId"])
    return public_task(task)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreate,
    current_user: dict[str, Any] = Depends(require_role("mentor", "admin")),
) -> dict[str, Any]:
    # ensure_team_access 404s when the team does not exist.
    ensure_team_access(current_user, payload.teamId)
    if payload.milestoneId is not None and not any(
        m["id"] == payload.milestoneId for m in store.milestones
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Milestone {payload.milestoneId} not found",
        )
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
        "milestoneId": payload.milestoneId,
        "createdAt": utc_now_iso(),
        "assignees": payload.assignees,
        "evidence": "",
        "comments": [],
        "history": [history_entry(f"Created by {current_user['name']}", by=current_user["id"])],
    }
    store.tasks.insert(0, task)
    store.log_audit(current_user["name"], "create_task", tid, f"Assigned to {len(payload.assignees)} student(s)")
    for sid in payload.assignees:
        store.add_notification(sid, f"New task assigned: {payload.title} ({tid})")
    return public_task(task)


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
    # A status update ("In progress" / "Pending review") is the primary
    # student action now; an explicit progress value is display-only
    # (FR-PROG-08 — it never feeds milestone-weighted team progress).
    if payload.status is not None:
        if payload.status not in ("In progress", "Pending review"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="status must be 'In progress' or 'Pending review'",
            )
        task["status"] = payload.status
    elif payload.progress is not None:
        task["status"] = "Pending review" if payload.progress >= 100 else "In progress"
    if payload.progress is not None:
        task["progress"] = payload.progress
    if payload.evidence:
        task["evidence"] = payload.evidence
    note_txt = f" ({payload.note})" if payload.note else ""
    status_txt = f"Status set to {task['status']}" if payload.status is not None else ""
    progress_txt = f"Progress updated to {payload.progress}%" if payload.progress is not None else ""
    change_txt = " — ".join(t for t in (status_txt, progress_txt) if t) or "Progress update"
    task["history"].insert(
        0,
        history_entry(
            f"{change_txt} by {current_user['name']}{note_txt}",
            by=current_user["id"],
        ),
    )
    store.log_audit(current_user["name"], "update_progress", task_id, change_txt)
    store.recompute_team_progress(task["teamId"])
    return public_task(task)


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
        # Same shape as before ({by: name, at, text}) but with a real
        # UTC timestamp instead of the hardcoded "Just now".
        task["comments"].append(
            {"by": current_user["name"], "at": utc_now_iso(), "text": payload.comment}
        )
    task["history"].insert(
        0, history_entry(f"Reviewed ({task['status']}) by {current_user['name']}", by=current_user["id"])
    )
    store.log_audit(current_user["name"], "review_task", task_id, f"Decision: {task['status']}")
    for sid in task.get("assignees", []):
        store.add_notification(sid, f"Task {task_id} reviewed: {task['status']}")
    return public_task(task)


# -- milestone review (FR-PROG-04) -------------------------------------------
# POST /api/v1/milestones/{milestone_id}/review — approve / reject /
# request-changes a milestone for one team. Review state lives on the
# team dict (team["milestoneReviews"][milestoneId] = {status, by, at,
# comment}) and drives milestone-weighted team progress via
# store.recompute_team_progress. Re-review overwrites the previous
# decision (no terminal state — a milestone can be re-approved after
# changes). Roles: the team's mentor (own teams only), the department
# head of the team's department, or an admin — enforced by
# ensure_team_access on top of require_role.


@milestones_router.post("/{milestone_id}/review")
def review_milestone(
    milestone_id: str,
    payload: MilestoneReview,
    current_user: dict[str, Any] = Depends(require_role("mentor", "department_head", "admin")),
) -> dict[str, Any]:
    milestone = next((m for m in store.milestones if m["id"] == milestone_id), None)
    if milestone is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Milestone {milestone_id} not found")
    team = ensure_team_access(current_user, payload.teamId)
    status_map = {
        "approve": "approved",
        "reject": "rejected",
        "request_changes": "changes_requested",
    }
    review_status = status_map[payload.decision]
    reviews = team.setdefault("milestoneReviews", {})
    reviews[milestone_id] = {
        "status": review_status,
        "by": current_user["id"],
        "at": utc_now_iso(),
        "comment": payload.comment,
    }
    store.log_audit(
        current_user["name"],
        "review_milestone",
        payload.teamId,
        f"Milestone {milestone_id} {review_status} for team {payload.teamId}"
        + (f" — {payload.comment}" if payload.comment else ""),
    )
    new_progress = store.recompute_team_progress(payload.teamId)
    # Return the full updated team (annotated with atRisk) plus the
    # review summary, so clients can swap in the new team record.
    return {
        **annotate_at_risk(team),
        "review": reviews[milestone_id],
        "progress": new_progress,
    }
