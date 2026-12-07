"""Resources and announcements endpoints."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel

from ..security import get_current_user, require_role
from ..store import store

router = APIRouter(tags=["Resources & Announcements"])


class ResourceCreate(BaseModel):
    title: str
    category: str
    stage: str
    url: str = "#"


class AnnouncementCreate(BaseModel):
    title: str
    body: str
    audience: str = "All"


@router.get("/resources")
def list_resources(
    category: str = "All",
    stage: str = "All",
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    items = store.resources
    if category != "All":
        items = [r for r in items if r["category"] == category]
    if stage != "All":
        items = [r for r in items if r["stage"] == stage]
    return {"items": items, "total": len(items)}


@router.post("/resources", status_code=status.HTTP_201_CREATED)
def create_resource(
    payload: ResourceCreate,
    current_user: dict[str, Any] = Depends(require_role("mentor", "admin")),
) -> dict[str, Any]:
    rid = f"RES-{len(store.resources) + 1:02d}"
    obj = {"id": rid, **payload.model_dump(), "by": current_user["name"]}
    store.resources.insert(0, obj)
    store.log_audit(current_user["name"], "create_resource", rid, payload.title)
    return obj


@router.get("/announcements")
def list_announcements(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"items": store.announcements, "total": len(store.announcements)}


@router.post("/announcements", status_code=status.HTTP_201_CREATED)
def create_announcement(
    payload: AnnouncementCreate,
    current_user: dict[str, Any] = Depends(require_role("admin", "department_head")),
) -> dict[str, Any]:
    aid = f"ANN-{len(store.announcements) + 1:02d}"
    obj = {"id": aid, **payload.model_dump(), "at": "Just now", "by": current_user["name"]}
    store.announcements.insert(0, obj)
    store.log_audit(current_user["name"], "create_announcement", aid, f"{payload.title} ({payload.audience})")
    return obj
