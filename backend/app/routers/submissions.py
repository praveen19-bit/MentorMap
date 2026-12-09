"""Submissions checklist and mentor review endpoints.

Submission state machine (audit 1.8 / 1.11):
    Missing / Submitted --(review)--> Accepted / Changes requested / Rejected
    Changes requested / Rejected --(student resubmits)--> Submitted
    Accepted is terminal: a resubmission must NOT reset it to Submitted
    (update returns 409), and it cannot be reviewed again.
    Mentor feedback is stored on the submission on review (feedback is no
    longer a dead end: SubmissionReview.feedback is persisted).
"""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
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
    if team["submission"].get("status") == "Accepted":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Submission is Accepted (terminal) and cannot be resubmitted; contact your mentor for a new revision",
        )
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
    current_status = team["submission"].get("status")
    if current_status == "Accepted":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Submission is Accepted (terminal) and cannot be reviewed again",
        )
    if current_status not in ("Missing", "Submitted"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only a Missing or Submitted submission can be reviewed (current status: {current_status})",
        )
    status_map = {
        "accept": "Accepted",
        "changes_requested": "Changes requested",
        "reject": "Rejected",
    }
    team["submission"]["status"] = status_map[payload.decision]
    # Feedback is stored on the submission (and kept if the reviewer sends none).
    if payload.feedback:
        team["submission"]["feedback"] = payload.feedback
    store.log_audit(
        current_user["name"],
        "review_submission",
        team_id,
        f"Submission {team['submission']['status']}" + (f" — feedback: {payload.feedback}" if payload.feedback else ""),
    )
    return team["submission"]
