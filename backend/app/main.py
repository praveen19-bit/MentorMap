"""FastAPI application entrypoint for Mobile Development Coordination Portal (MDCP)."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .config import settings
from .routers import admin, auth, mentors, problems, resources, students, submissions, tasks, teams, tickets
from .security import get_current_user, visible_team_ids
from .store import store

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Coordinates 1,000+ college students in teams of 4 with mentors, department heads, and admin.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def persist_mutations(request: Request, call_next):
    response = await call_next(request)
    if (
        request.method in ("POST", "PUT", "PATCH", "DELETE")
        and request.url.path.startswith(settings.api_prefix)
        and response.status_code < 400
    ):
        store.save_to_db()
    return response

for rtr in (
    auth.router,
    students.router,
    teams.router,
    mentors.router,
    problems.router,
    tasks.router,
    tickets.router,
    resources.router,
    submissions.router,
    admin.router,
):
    app.include_router(rtr, prefix=settings.api_prefix)


@app.get("/health", tags=["System"])
def health() -> dict[str, str]:
    return {"status": "ok", "app": "MDCP", "version": "1.0.0"}


@app.get(f"{settings.api_prefix}/bootstrap", tags=["System"])
def bootstrap(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Hydrate role-scoped workspace data for the authenticated user."""
    tids = visible_team_ids(current_user)
    role = current_user["role"]
    dept = current_user.get("dept")

    if role == "admin":
        students_list = store.students
        mentors_list = store.mentors
    elif role == "department_head":
        students_list = [s for s in store.students if s["dept"] == dept]
        mentors_list = [m for m in store.mentors if m["dept"] == dept]
    else:
        students_list = [s for s in store.students if s.get("teamId") in tids]
        mentors_list = store.mentors

    return {
        "students": students_list,
        "teams": [t for t in store.teams if t["id"] in tids],
        "tasks": [t for t in store.tasks if t["teamId"] in tids],
        "tickets": [t for t in store.tickets if t["teamId"] in tids],
        "mentors": mentors_list,
        "departments": store.departments,
        "problems": store.problems,
        "resources": store.resources,
        "announcements": store.announcements,
        "milestones": store.milestones,
        "settings": store.settings,
        "notifications": [n for n in store.notifications if n["userId"] in (current_user["id"], "all")],
        "auditLogs": store.audit_logs if role in ("admin", "department_head") else [],
    }


_frontend_dir = Path(__file__).resolve().parents[2] / "frontend"
if _frontend_dir.is_dir():
    app.mount("/", StaticFiles(directory=_frontend_dir, html=True), name="static")
