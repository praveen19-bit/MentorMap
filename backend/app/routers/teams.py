"""Teams management endpoints with RBAC scoping and duplicate-member validation."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from ..security import ensure_team_access, get_current_user, require_role, visible_team_ids
from ..store import apply_search, next_id, paginate, store

router = APIRouter(prefix="/teams", tags=["Teams"])


class TeamCreate(BaseModel):
    name: str
    dept: str
    mentorId: str
    problemId: str
    student_ids: list[str] = Field(..., min_length=1, max_length=4)


@router.get("")
def list_teams(
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    tids = visible_team_ids(current_user)
    items = [t for t in store.teams if t["id"] in tids]
    items = apply_search(items, q, ["id", "name", "dept", "status", "milestone"])
    return paginate(items, page, page_size)


@router.get("/{team_id}")
def get_team_detail(team_id: str, current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    team = ensure_team_access(current_user, team_id)
    members = [s for s in store.students if s.get("teamId") == team_id]
    mentor = next((m for m in store.mentors if m["id"] == team["mentorId"]), None)
    problem = next((p for p in store.problems if p["id"] == team["problemId"]), None)
    tasks = [t for t in store.tasks if t["teamId"] == team_id]
    tickets = [t for t in store.tickets if t["teamId"] == team_id]
    return {
        "team": team,
        "members": members,
        "mentor": mentor,
        "problem": problem,
        "tasks": tasks,
        "tickets": tickets,
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_team(
    payload: TeamCreate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    if len(set(payload.student_ids)) != len(payload.student_ids):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Duplicate student IDs in selection")
    # Validate the referenced mentor, problem statement, and department.
    if not any(m["id"] == payload.mentorId for m in store.mentors):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Mentor {payload.mentorId} not found")
    if not any(p["id"] == payload.problemId for p in store.problems):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Problem {payload.problemId} not found")
    if not any(d["id"] == payload.dept for d in store.departments):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Department {payload.dept} not found")
    for sid in payload.student_ids:
        st = store.get_student(sid)
        if not st:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Student {sid} not found")
        if st.get("teamId"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Duplicate member error: Student {sid} is already assigned to team {st['teamId']}",
            )

    tid = next_id("T", {t["id"] for t in store.teams})
    team = {
        "id": tid,
        "name": payload.name,
        "dept": payload.dept,
        "mentorId": payload.mentorId,
        "problemId": payload.problemId,
        "milestone": "Problem & Wireframes",
        "progress": 0,
        "status": "Active",
        "whatsapp": f"https://chat.whatsapp.com/Demo{tid}",
        "github": f"https://github.com/rvce-mdcp/{tid}-{payload.name.replace(' ', '')}",
        "submission": {"githubUrl": "", "source": False, "apk": False, "aab": False, "docs": False, "demo": False, "status": "Missing", "feedback": ""},
    }
    store.teams.insert(0, team)
    for idx, sid in enumerate(payload.student_ids):
        st = store.get_student(sid)
        if st:
            st["teamId"] = tid
            st["roleInTeam"] = "Leader" if idx == 0 else "Member"
    store.log_audit(current_user["name"], "create_team", tid, f"Created team {tid} ({payload.name}) with {len(payload.student_ids)} members")
    store.add_notification(payload.mentorId, f"New team assigned to you: {payload.name} ({tid})")
    for sid in payload.student_ids:
        store.add_notification(sid, f"You were added to team {payload.name} ({tid})")
    return team
