"""Submissions checklist and mentor review endpoints."""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from ..security import ensure_team_access, get_current_user, require_role, visible_team_ids
from ..store import store

router = APIRouter(prefix="/submissions", tags=["Submissions"])


class SubmissionUpdate(BaseModel):
    githubUrl: str = ""
    source: bool = False
    apk: bool = False
    aab: bool = False
    docs: bool = False
    demo: bool = False


class SubmissionReview(BaseModel):
    decision: Literal["accept", "changes_requested", "reject"]
    feedback: str = ""


@router.get("")
def list_submissions(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    tids = visible_team_ids(current_user)
    items = [{"teamId": t["id"], "teamName": t["name"], **t["submission"]} for t in store.teams if t["id"] in tids]
    return {"items": items, "total": len(items)}


@router.put("/{team_id}")
def update_submission(
    team_id: str,
    payload: SubmissionUpdate,
    current_user: dict[str, Any] = Depends(require_role("student")),
) -> dict[str, Any]:
    team = ensure_team_access(current_user, team_id)
    team["submission"].update(payload.model_dump())
    team["submission"]["status"] = "Submitted"
    store.log_audit(current_user["name"], "submit_deliverable", team_id, "Updated submission checklist")
    return team["submission"]


@router.post("/{team_id}/review")
def review_submission(
    team_id: str,
    payload: SubmissionReview,
    current_user: dict[str, Any] = Depends(require_role("mentor", "admin")),
) -> dict[str, Any]:
    team = ensure_team_access(current_user, team_id)
    status_map = {
        "accept": "Accepted",
        "changes_requested": "Changes requested",
        "reject": "Rejected",
    }
    team["submission"]["status"] = status_map[payload.decision]
    if payload.feedback:
        team["submission"]["feedback"] = payload.feedback
    store.log_audit(current_user["name"], "review_submission", team_id, f"Submission {team['submission']['status']}")
    return team["submission"]
