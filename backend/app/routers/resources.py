"""Resources and announcements endpoints."""
from __future__ import annotations

from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from ..security import get_current_user, require_role
from ..store import apply_search, next_id, paginate, store

router = APIRouter(tags=["Resources & Announcements"])


class ResourceCreate(BaseModel):
    title: str
    category: str
    stage: str
    url: str = "#"
    status: Literal["draft", "published"] = "published"
    uploadId: str = ""


class ResourceUpdate(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None
    stage: Optional[str] = None
    url: Optional[str] = None
    status: Optional[Literal["draft", "published"]] = None
    uploadId: Optional[str] = None


class AnnouncementCreate(BaseModel):
    title: str
    body: str
    audience: str = "All"


#: "Role: X" audience values map to user roles.
_ROLE_AUDIENCES = {
    "student": "student",
    "mentor": "mentor",
    "department head": "department_head",
    "admin": "admin",
}


def _announcement_visible(ann: dict[str, Any], user: dict[str, Any]) -> bool:
    """Audience enforcement for GET /announcements (FR-RES-05).

    "All" → everyone; "Role: X" → only users with that role;
    "Department: X" → users whose dept is X. Admins see everything.
    Unknown audience values stay visible (fail-open for legacy rows).
    """
    if user.get("role") == "admin":
        return True
    audience = (ann.get("audience") or "All").strip()
    if audience == "All":
        return True
    if audience.startswith("Role:"):
        wanted = _ROLE_AUDIENCES.get(audience[len("Role:"):].strip().lower())
        return wanted is not None and user.get("role") == wanted
    if audience.startswith("Department:"):
        return user.get("dept") == audience[len("Department:"):].strip()
    return True


def _resource_visible(res: dict[str, Any], user: dict[str, Any]) -> bool:
    """Draft resources are visible only to admins and their creator;
    published resources (and legacy rows without a status, which
    default to published) are visible to everyone."""
    if res.get("status", "published") != "draft":
        return True
    if user.get("role") == "admin":
        return True
    return (
        res.get("created_by") == user.get("id")
        or res.get("by") == user.get("name")
    )


def _validate_upload_link(upload_id: str) -> None:
    """A resource's uploadId must reference a real upload record
    (FR-RES-02). Empty means "no linked file"."""
    if upload_id and not any(u["id"] == upload_id for u in store.uploads):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Upload {upload_id} does not exist",
        )


def _can_edit_resource(res: dict[str, Any], user: dict[str, Any]) -> bool:
    """Admins, or the mentor / department head who created the resource.

    HODs may create resources (FR-RES-01), so the creator — mentor or
    HOD — must be able to edit their own, including publishing a draft;
    otherwise a HOD-created draft could never leave draft state except
    by an admin.
    """
    if user.get("role") == "admin":
        return True
    if user.get("role") not in ("mentor", "department_head"):
        return False
    return (
        res.get("created_by") == user.get("id")
        or res.get("by") == user.get("name")
    )


@router.get("/resources")
def list_resources(
    category: str = "All",
    stage: str = "All",
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    items = [r for r in store.resources if _resource_visible(r, current_user)]
    if category != "All":
        items = [r for r in items if r["category"] == category]
    if stage != "All":
        items = [r for r in items if r["stage"] == stage]
    items = apply_search(items, q, ["id", "title", "category", "stage", "by"])
    return paginate(items, page, page_size)


@router.post("/resources", status_code=status.HTTP_201_CREATED)
def create_resource(
    payload: ResourceCreate,
    current_user: dict[str, Any] = Depends(require_role("mentor", "admin", "department_head")),
) -> dict[str, Any]:
    # FR-RES-01: department heads may create resources too ("if
    # authorized"). FR-RES-02: uploadId must reference a real upload.
    _validate_upload_link(payload.uploadId)
    rid = next_id("RES", {r["id"] for r in store.resources})
    obj = {
        "id": rid,
        **payload.model_dump(),
        "by": current_user["name"],
        "created_by": current_user["id"],
    }
    store.resources.insert(0, obj)
    store.log_audit(current_user["name"], "create_resource", rid, payload.title)
    return obj


@router.patch("/resources/{resource_id}")
def update_resource(
    resource_id: str,
    payload: ResourceUpdate,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    """Edit a resource (FR-RES-01): admin, or the mentor / HOD who created it."""
    res = next((r for r in store.resources if r["id"] == resource_id), None)
    if res is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")
    if not _can_edit_resource(res, current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only an admin or the creator can edit this resource")
    updates = payload.model_dump(exclude_none=True)
    if "uploadId" in updates:
        _validate_upload_link(updates["uploadId"])
    for k, v in updates.items():
        res[k] = v
    store.log_audit(current_user["name"], "update_resource", resource_id, f"Updated resource {res['title']}")
    return res


@router.delete("/resources/{resource_id}")
def delete_resource(
    resource_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    """Delete a resource (FR-RES-01): admin, or the mentor / HOD who created it."""
    res = next((r for r in store.resources if r["id"] == resource_id), None)
    if res is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found")
    if not _can_edit_resource(res, current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only an admin or the creator can delete this resource")
    store.resources = [r for r in store.resources if r["id"] != resource_id]
    store.log_audit(current_user["name"], "delete_resource", resource_id, f"Deleted resource {res['title']}")
    return {"message": f"Resource {resource_id} deleted"}


@router.get("/announcements")
def list_announcements(
    q: str = "",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    items = [a for a in store.announcements if _announcement_visible(a, current_user)]
    items = apply_search(items, q, ["id", "title", "body", "audience", "by"])
    return paginate(items, page, page_size)


@router.post("/announcements", status_code=status.HTTP_201_CREATED)
def create_announcement(
    payload: AnnouncementCreate,
    current_user: dict[str, Any] = Depends(require_role("admin", "department_head")),
) -> dict[str, Any]:
    aid = next_id("ANN", {a["id"] for a in store.announcements})
    obj = {"id": aid, **payload.model_dump(), "at": "Just now", "by": current_user["name"]}
    store.announcements.insert(0, obj)
    store.log_audit(current_user["name"], "create_announcement", aid, f"{payload.title} ({payload.audience})")
    store.add_notification("all", f"Announcement: {payload.title}")
    return obj
