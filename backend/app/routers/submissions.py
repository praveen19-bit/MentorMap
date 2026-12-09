"""Submissions checklist and mentor review endpoints.

Submission state machine (audit 1.8 / 1.11):
    Missing / Submitted --(review)--> Accepted / Changes requested / Rejected
    Changes requested / Rejected --(student resubmits)--> Submitted
    Accepted is terminal: a resubmission must NOT reset it to Submitted
    (update returns 409), and it cannot be reviewed again.
    Mentor feedback is stored on the submission on review (feedback is no
    longer a dead end: SubmissionReview.feedback is persisted).

Evidence (FR-SUB-02/03/04, PRD fixes 2026-12-09): every update records
``submitted_at`` (UTC ISO), ``submitted_by`` (updater's user id) and a
``version`` (starts at 1, increments per update). The old ``demo``
boolean is never written any more — the demo evidence is a ``demoVideo``
https URL instead (old records still carrying ``demo`` keep the field;
it is simply ignored). ``githubUrl`` must be a real github.com https
URL; APK/AAB/docs are upload ids that must reference real upload
records. Department heads may review submissions for their own
department's teams (PRD §3.2).
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from ..security import ensure_team_access, get_current_user, require_role, visible_team_ids
from ..services.github_check import check_github_repo
from ..services.validation import validate_github_url, validate_https_url
from ..store import store

router = APIRouter(prefix="/submissions", tags=["Submissions"])


class SubmissionUpdate(BaseModel):
    githubUrl: str = ""
    source: bool = False
    apk: bool = False
    aab: bool = False
    docs: bool = False
    # Evidence fields (FR-SUB-03/04). The legacy ``demo`` boolean is
    # deliberately NOT in this model: it is never written on new
    # updates; old records keep the field for backwards compat.
    demoVideo: str = ""
    apkFileId: str = ""
    aabFileId: str = ""
    docsFileId: str = ""


class SubmissionReview(BaseModel):
    decision: Literal["accept", "changes_requested", "reject"]
    feedback: str = ""


def _validate_submission_payload(payload: SubmissionUpdate) -> None:
    """Validate the evidence fields; raises 400 on the first problem."""
    if payload.githubUrl:
        try:
            validate_github_url(payload.githubUrl)
        except ValueError as e:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    if payload.demoVideo:
        try:
            validate_https_url(payload.demoVideo, field="Demo video URL")
        except ValueError as e:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    for field in ("apkFileId", "aabFileId", "docsFileId"):
        file_id = getattr(payload, field)
        if file_id and not any(u["id"] == file_id for u in store.uploads):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Upload {file_id} does not exist ({field})",
            )


@router.get("")
def list_submissions(
    status_filter: str = Query("All", alias="status"),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    tids = visible_team_ids(current_user)
    items = [
        {"teamId": t["id"], "teamName": t["name"], "dept": t["dept"], **t["submission"]}
        for t in store.teams
        if t["id"] in tids
    ]
    if status_filter != "All":
        items = [i for i in items if i.get("status") == status_filter]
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
    _validate_submission_payload(payload)
    team["submission"].update(payload.model_dump())
    team["submission"]["status"] = "Submitted"
    team["submission"]["submitted_at"] = datetime.now(timezone.utc).isoformat()
    team["submission"]["submitted_by"] = current_user["id"]
    team["submission"]["version"] = int(team["submission"].get("version") or 0) + 1
    store.log_audit(current_user["name"], "submit_deliverable", team_id, "Updated submission checklist")
    return team["submission"]


class GithubVerifyRequest(BaseModel):
    # Optional override: when omitted the team's recorded submission
    # githubUrl is checked.
    githubUrl: str = ""


@router.post("/{team_id}/verify-github")
def verify_github(
    team_id: str,
    payload: GithubVerifyRequest = GithubVerifyRequest(),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Validate the team's submitted GitHub repo URL against the public
    GitHub API and record the check result on the submission.

    Any role with access to the team may trigger it (students check
    their own submission; mentors/HODs/admins check teams they can
    see). The check is live and unauthenticated (public repos only,
    5 s timeout); a private repo answers 404 and is recorded as
    ``not_found_or_private`` — it stays as a stored link with that
    note, never treated as a failed submission. Rate limits and
    network failures are recorded the same way, not raised. The
    result is stored as ``submission.githubCheck`` with ``checked_at``
    / ``checked_by``; re-checking overwrites it.
    """
    team = ensure_team_access(current_user, team_id)
    url = (payload.githubUrl or "").strip() or (team.get("submission") or {}).get("githubUrl", "")
    if not url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No GitHub URL recorded for this submission",
        )
    try:
        validate_github_url(url)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    result = check_github_repo(url)
    result["checked_by"] = current_user["id"]
    team["submission"]["githubCheck"] = result
    store.log_audit(
        current_user["name"],
        "verify_github",
        team_id,
        f"GitHub check for {url}: "
        + ("verified" if result.get("verified") else f"not verified ({result.get('reason')})"),
    )
    return result


@router.post("/{team_id}/review")
def review_submission(
    team_id: str,
    payload: SubmissionReview,
    current_user: dict[str, Any] = Depends(require_role("mentor", "admin", "department_head")),
) -> dict[str, Any]:
    # department_head is scoped by ensure_team_access to their own
    # department's teams (visible_team_ids), per PRD §3.2.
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
