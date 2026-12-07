"""Student directory, profile, CSV import, and export endpoints."""
from __future__ import annotations

import csv
import io
import uuid
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from ..security import get_current_user, require_role, visible_team_ids
from ..store import store

router = APIRouter(prefix="/students", tags=["Students"])


class StudentCreate(BaseModel):
    id: str
    name: str
    email: str
    phone: str = ""
    dept: str
    year: int = Field(..., ge=1, le=4)
    section: str = "A"


class StudentUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    dept: Optional[str] = None
    year: Optional[int] = Field(default=None, ge=1, le=4)
    section: Optional[str] = None
    github: Optional[str] = None


class ProfileUpdate(BaseModel):
    phone: Optional[str] = None
    email: Optional[str] = None
    github: Optional[str] = None


@router.get("")
def list_students(
    q: str = "",
    dept: str = "All",
    year: str = "All",
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    role = current_user["role"]
    items = store.students
    if role == "department_head":
        items = [s for s in items if s["dept"] == current_user["dept"]]
    elif role in ("mentor", "student"):
        tids = visible_team_ids(current_user)
        items = [s for s in items if s.get("teamId") in tids]

    if dept != "All":
        items = [s for s in items if s["dept"] == dept]
    if year != "All":
        items = [s for s in items if str(s["year"]) == year]
    if q.strip():
        ql = q.strip().lower()
        items = [s for s in items if ql in (s["id"] + s["name"] + s["email"]).lower()]

    total = len(items)
    start = (page - 1) * page_size
    return {"items": items[start : start + page_size], "total": total, "page": page, "page_size": page_size}


@router.get("/export")
def export_students(current_user: dict[str, Any] = Depends(require_role("admin", "department_head"))):
    items = store.students
    if current_user["role"] == "department_head":
        items = [s for s in items if s["dept"] == current_user["dept"]]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["ID", "Name", "Email", "Phone", "Dept", "Year", "Section", "Team"])
    for s in items:
        writer.writerow([s["id"], s["name"], s["email"], s["phone"], s["dept"], s["year"], s["section"], s["teamId"]])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=mdcp-students.csv"},
    )


@router.patch("/me/profile")
def update_own_profile(
    payload: ProfileUpdate,
    current_user: dict[str, Any] = Depends(require_role("student")),
) -> dict[str, Any]:
    st = store.get_student(current_user["id"])
    if not st:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student profile not found")
    for k, v in payload.model_dump(exclude_none=True).items():
        st[k] = v
    store.log_audit(current_user["name"], "update_profile", st["id"], "Updated contact details")
    return st


@router.get("/{student_id}")
def get_student(student_id: str, current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    st = store.get_student(student_id)
    if not st:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found")
    if current_user["role"] == "department_head" and st["dept"] != current_user["dept"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Outside department scope")
    if current_user["role"] in ("mentor", "student") and st.get("teamId") not in visible_team_ids(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Outside team scope")
    return st


@router.post("", status_code=status.HTTP_201_CREATED)
def create_student(
    payload: StudentCreate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    if store.get_student(payload.id):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Student {payload.id} already exists")
    obj = {**payload.model_dump(), "teamId": "", "roleInTeam": "Unassigned", "github": ""}
    store.students.insert(0, obj)
    store.log_audit(current_user["name"], "create_student", obj["id"], f"Added student {obj['name']}")
    return obj


@router.patch("/{student_id}")
def update_student(
    student_id: str,
    payload: StudentUpdate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    st = store.get_student(student_id)
    if not st:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found")
    for k, v in payload.model_dump(exclude_none=True).items():
        st[k] = v
    store.log_audit(current_user["name"], "update_student", student_id, f"Updated student {st['name']}")
    return st


@router.post("/import/preview")
async def preview_csv_import(
    file: UploadFile = File(...),
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    raw = (await file.read()).decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(raw))
    rows: list[dict[str, Any]] = []
    valid_count = 0
    error_count = 0
    for idx, r in enumerate(reader, start=1):
        sid = (r.get("id") or r.get("ID") or "").strip()
        name = (r.get("name") or r.get("Name") or "").strip()
        email = (r.get("email") or r.get("Email") or "").strip()
        dept = (r.get("dept") or r.get("Dept") or "CSE").strip()
        year_raw = (r.get("year") or r.get("Year") or "3").strip()
        err = None
        if not sid or not name or not email:
            err = "Missing id, name, or email"
        elif store.get_student(sid):
            err = f"Duplicate ID {sid}"
        elif not year_raw.isdigit() or not (1 <= int(year_raw) <= 4):
            err = "Invalid year (1-4)"
        if err:
            error_count += 1
        else:
            valid_count += 1
        rows.append({"row": idx, "id": sid, "name": name, "email": email, "dept": dept, "year": int(year_raw) if year_raw.isdigit() else 3, "section": (r.get("section") or "A").strip(), "error": err})

    batch_id = str(uuid.uuid4())
    store.import_batches[batch_id] = rows
    return {"batch_id": batch_id, "valid_count": valid_count, "error_count": error_count, "rows": rows}


@router.post("/import/confirm/{batch_id}")
def confirm_csv_import(
    batch_id: str,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    rows = store.import_batches.pop(batch_id, None)
    if rows is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Import batch not found or already applied")
    imported = 0
    for r in rows:
        if not r["error"] and not store.get_student(r["id"]):
            store.students.insert(0, {"id": r["id"], "name": r["name"], "email": r["email"], "phone": "", "dept": r["dept"], "year": r["year"], "section": r["section"], "teamId": "", "roleInTeam": "Unassigned", "github": ""})
            imported += 1
    store.log_audit(current_user["name"], "import_students", batch_id, f"Imported {imported} students from CSV")
    return {"imported": imported}
