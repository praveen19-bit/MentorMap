"""Teams management endpoints with RBAC scoping and duplicate-member validation.

Team rules (PRD §8 / FR-TEAM):
- unique team name (409 on duplicate, case-insensitive);
- one active team per student; max 4 members (store.settings teamSize)
  unless an admin-approved oversize exception is recorded in the audit log;
- exactly one leader — explicit ``leaderId`` on create, first selected
  student by default; changeable via PATCH;
- mentor + problem statement assigned per team, changeable via PATCH;
- WhatsApp/GitHub links are NEVER fabricated: new teams start with
  empty links and a real link is recorded via PATCH, validated by
  ``services.validation`` (https + github.com / chat.whatsapp.com).
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from ..security import (
    ensure_team_access,
    get_current_user,
    require_role,
    visible_team_ids,
)
from ..services.validation import validate_github_url, validate_whatsapp_url
from ..store import (
    annotate_at_risk,
    annotate_teams_at_risk,
    apply_search,
    next_id,
    paginate,
    public_task,
    public_ticket,
    store,
)

router = APIRouter(prefix="/teams", tags=["Teams"])


class TeamCreate(BaseModel):
    name: str
    dept: str
    mentorId: str
    problemId: str
    student_ids: list[str] = Field(..., min_length=1, max_length=4)
    # Explicit leader; when omitted the first selected student leads.
    leaderId: str | None = None


class TeamPatch(BaseModel):
    addStudentIds: list[str] = Field(default_factory=list)
    removeStudentIds: list[str] = Field(default_factory=list)
    leaderId: str | None = None
    mentorId: str | None = None
    problemId: str | None = None
    whatsapp: str | None = None
    github: str | None = None
    # Authorised oversize exception (admin-only endpoint, so the caller
    # is always an admin): allows the team to exceed the size cap; the
    # exception is recorded in the audit log.
    allowOverSize: bool = False


def _team_size_cap() -> int:
    return int(store.settings.get("teamSize", 4) or 4)


def _members(team_id: str) -> list[dict[str, Any]]:
    return [s for s in store.students if s.get("teamId") == team_id]


def _leader_id(team_id: str) -> str | None:
    leader = next((s for s in _members(team_id) if s.get("roleInTeam") == "Leader"), None)
    return leader["id"] if leader else None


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
    return paginate(annotate_teams_at_risk(items), page, page_size)


@router.get("/{team_id}")
def get_team_detail(team_id: str, current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    team = ensure_team_access(current_user, team_id)
    members = _members(team_id)
    mentor = next((m for m in store.mentors if m["id"] == team["mentorId"]), None)
    problem = next((p for p in store.problems if p["id"] == team["problemId"]), None)
    tasks = [public_task(t) for t in store.tasks if t["teamId"] == team_id]
    tickets = [public_ticket(t) for t in store.tickets if t["teamId"] == team_id]
    return {
        "team": annotate_at_risk(team),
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
    # Team names are unique (FR-TEAM-01): case-insensitive, whitespace-trimmed.
    if any(t["name"].strip().lower() == payload.name.strip().lower() for t in store.teams):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A team named '{payload.name}' already exists",
        )
    if payload.leaderId is not None and payload.leaderId not in payload.student_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"leaderId {payload.leaderId} is not one of the selected students",
        )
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
    leader_id = payload.leaderId or payload.student_ids[0]
    team = {
        "id": tid,
        "name": payload.name,
        "dept": payload.dept,
        "mentorId": payload.mentorId,
        "problemId": payload.problemId,
        "milestone": "Problem & Wireframes",
        "progress": 0,
        "status": "Active",
        # No fabricated links (FR-TEAM-06/07): a real approved WhatsApp
        # group link / GitHub repo URL is recorded via PATCH /teams.
        "whatsapp": "",
        "github": "",
        "submission": {"githubUrl": "", "source": False, "apk": False, "aab": False, "docs": False, "demo": False, "status": "Missing", "feedback": ""},
    }
    store.teams.insert(0, team)
    for sid in payload.student_ids:
        st = store.get_student(sid)
        if st:
            st["teamId"] = tid
            st["roleInTeam"] = "Leader" if sid == leader_id else "Member"
    store.log_audit(current_user["name"], "create_team", tid, f"Created team {tid} ({payload.name}) with {len(payload.student_ids)} members")
    store.add_notification(payload.mentorId, f"New team assigned to you: {payload.name} ({tid})")
    for sid in payload.student_ids:
        store.add_notification(sid, f"You were added to team {payload.name} ({tid})")
    store.recompute_mentor_assigned_teams(payload.mentorId)
    return annotate_at_risk(team)


@router.patch("/{team_id}")
def patch_team(
    team_id: str,
    payload: TeamPatch,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    """Update team membership, leader, mentor, problem, or links (admin-only).

    Enforces: one active team per student; max team size unless an
    admin-approved oversize exception (``allowOverSize``) is given and
    audit-logged; leader must be a current member; mentor/problem must
    exist; WhatsApp/GitHub links must be valid URLs for their hosts.
    Every PATCH is audit-logged with a before/after summary.
    """
    team = store.get_team(team_id)
    if team is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found")

    before_leader = _leader_id(team_id)
    before_mentor = team.get("mentorId")
    before_problem = team.get("problemId")
    before_members = sorted(s["id"] for s in _members(team_id))

    # -- validate additions first (fail before mutating anything) ---------
    add_ids = list(dict.fromkeys(payload.addStudentIds or []))
    remove_ids = list(dict.fromkeys(payload.removeStudentIds or []))
    for sid in add_ids:
        st = store.get_student(sid)
        if not st:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Student {sid} not found")
        if st.get("teamId") and st["teamId"] != team_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Student {sid} is already assigned to team {st['teamId']}",
            )
    for sid in remove_ids:
        st = store.get_student(sid)
        if not st or st.get("teamId") != team_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Student {sid} is not a member of team {team_id}",
            )
    resulting_members = [m for m in before_members if m not in remove_ids] + [
        sid for sid in add_ids if sid not in before_members
    ]
    if not resulting_members:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A team must keep at least one member",
        )
    cap = _team_size_cap()
    oversize_exception = False
    if len(resulting_members) > cap:
        if not payload.allowOverSize:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Team size cap is {cap} members (requested {len(resulting_members)}); "
                "pass allowOverSize=true for an admin-approved exception",
            )
        oversize_exception = True
    if payload.leaderId is not None and payload.leaderId not in resulting_members:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"leaderId {payload.leaderId} is not a member of team {team_id}",
        )
    if payload.mentorId is not None and not any(m["id"] == payload.mentorId for m in store.mentors):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Mentor {payload.mentorId} not found")
    if payload.problemId is not None and not any(p["id"] == payload.problemId for p in store.problems):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Problem {payload.problemId} not found")
    if payload.whatsapp is not None and payload.whatsapp != "":
        try:
            validate_whatsapp_url(payload.whatsapp)
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="whatsapp must be a valid https://chat.whatsapp.com/... group link",
            )
    if payload.github is not None and payload.github != "":
        try:
            validate_github_url(payload.github)
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="github must be a valid https://github.com/<owner>/... repository URL",
            )

    # -- apply -------------------------------------------------------------
    for sid in add_ids:
        st = store.get_student(sid)
        if st and not st.get("teamId"):
            st["teamId"] = team_id
            st["roleInTeam"] = "Member"
            store.add_notification(sid, f"You were added to team {team.get('name')} ({team_id})")
    for sid in remove_ids:
        st = store.get_student(sid)
        if st:
            st["teamId"] = ""
            st["roleInTeam"] = "Unassigned"
    # Leader: explicit change wins; removing the leader auto-promotes
    # the first remaining member so the team always has exactly one.
    new_leader = payload.leaderId
    if new_leader is None and before_leader in remove_ids:
        new_leader = resulting_members[0]
    if new_leader is not None:
        for sid in resulting_members:
            st = store.get_student(sid)
            if st:
                st["roleInTeam"] = "Leader" if sid == new_leader else "Member"
    if payload.mentorId is not None:
        team["mentorId"] = payload.mentorId
    if payload.problemId is not None:
        team["problemId"] = payload.problemId
    if payload.whatsapp is not None:
        team["whatsapp"] = payload.whatsapp
    if payload.github is not None:
        team["github"] = payload.github

    after_members = sorted(s["id"] for s in _members(team_id))
    added = sorted(set(after_members) - set(before_members))
    removed = sorted(set(before_members) - set(after_members))
    after_leader = _leader_id(team_id)
    changes = []
    if added:
        changes.append(f"members +{','.join(added)}")
    if removed:
        changes.append(f"members -{','.join(removed)}")
    if after_leader != before_leader:
        changes.append(f"leader: {before_leader} -> {after_leader}")
    if team.get("mentorId") != before_mentor:
        changes.append(f"mentor: {before_mentor} -> {team.get('mentorId')}")
    if team.get("problemId") != before_problem:
        changes.append(f"problem: {before_problem} -> {team.get('problemId')}")
    if payload.whatsapp is not None:
        changes.append("whatsapp link updated")
    if payload.github is not None:
        changes.append("github link updated")
    if oversize_exception:
        changes.append(
            f"OVERSIZE EXCEPTION approved by {current_user['name']}: "
            f"{len(after_members)} members exceeds cap of {cap}"
        )
    store.log_audit(
        current_user["name"],
        "update_team",
        team_id,
        ("; ".join(changes) if changes else "No changes"),
    )
    # Mentor workload counts follow the mentor assignment.
    if team.get("mentorId") != before_mentor:
        store.recompute_mentor_assigned_teams(before_mentor)
        store.recompute_mentor_assigned_teams(team["mentorId"])
    return annotate_at_risk(team)
