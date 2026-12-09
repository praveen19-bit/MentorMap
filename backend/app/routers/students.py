"""Student directory, profile, CSV import, and export endpoints.

CSV import columns (case-insensitive headers): id/ID, name/Name,
email/Email, dept/Dept (default CSE), year/Year (1-4, default 3),
section/Section (default A). The student email from the CSV row is used
as the login-account email (audit 1.14 — never the bare reg-number), and
the user name comes from the row. Newly created login accounts get a
random temporary password returned ONLY in the admin-only confirm
response; the admin must share it with the student out of band. It is
never logged.
"""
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


def _change_student_email(st: dict[str, Any], new_email: str) -> None:
    """Change a student's email, keeping the login account in sync.

    Raises 409 if the address belongs to another user. Updates
    ``users_by_email`` and the user record's email via the store; if the
    student has no login account yet, only the student record changes.
    """
    new_email = (new_email or "").strip()
    old_email = st.get("email", "")
    if not new_email or new_email == old_email:
        return
    owner = store.find_user_by_email(new_email)
    if owner is not None and owner.get("id") != st["id"]:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Email {new_email} is already registered to another user",
        )
    st["email"] = new_email
    store.change_user_email(st["id"], new_email)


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
def export_students(
    q: str = "",
    dept: str = "All",
    year: str = "All",
    include_phone: bool = False,
    current_user: dict[str, Any] = Depends(require_role("admin", "department_head")),
):
    """Student CSV export (FR-STU-06 / FR-ADM-05 / §11.4).

    Accepts the same filters as GET /students (``q``, ``dept``,
    ``year``) instead of always exporting everything, and is scoped to
    the HOD's department. Phone numbers are excluded by default (PII
    minimisation); ``include_phone=true`` works for admins only — HODs
    never receive phone numbers. Every export is audit-logged.
    """
    from ..routers.admin import _log_export, _phone_allowed

    items = store.students
    if current_user["role"] == "department_head":
        items = [s for s in items if s["dept"] == current_user["dept"]]
    if dept != "All":
        items = [s for s in items if s["dept"] == dept]
    if year != "All":
        items = [s for s in items if str(s["year"]) == year]
    if q.strip():
        ql = q.strip().lower()
        items = [s for s in items if ql in (s["id"] + s["name"] + s["email"]).lower()]
    phone_included = _phone_allowed(current_user, include_phone)
    header = ["ID", "Name", "Email"]
    if phone_included:
        header.append("Phone")
    header += ["Dept", "Year", "Section", "Team"]
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(header)
    for s in items:
        row = [s["id"], s["name"], s["email"]]
        if phone_included:
            row.append(s.get("phone", ""))
        row += [s["dept"], s["year"], s["section"], s["teamId"]]
        writer.writerow(row)
    buf.seek(0)
    _log_export(
        current_user,
        "students",
        f"q={q}, dept={dept}, year={year}",
        len(items),
        phone_included=phone_included,
    )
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
    updates = payload.model_dump(exclude_none=True)
    if "email" in updates:
        _change_student_email(st, updates.pop("email"))
    for k, v in updates.items():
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
    # A student email must not belong to a different user (P0-8 / 1.13).
    owner = store.find_user_by_email(payload.email)
    if owner is not None and owner.get("id") != payload.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Email {payload.email} is already registered to another user",
        )
    obj = {**payload.model_dump(), "teamId": "", "roleInTeam": "Unassigned", "github": ""}
    store.students.insert(0, obj)
    # Create the login account (reused, password untouched, if one exists).
    _, temp_password = store.ensure_user_account(
        payload.id, payload.name, payload.email, "student", payload.dept
    )
    store.log_audit(current_user["name"], "create_student", obj["id"], f"Added student {obj['name']}")
    # The temporary password is returned ONLY in this admin-only response.
    # The admin must share it with the student out of band; it is never logged.
    if temp_password is not None:
        return {**obj, "temporary_password": temp_password, "user_created": True}
    return {**obj, "user_created": False}


@router.patch("/{student_id}")
def update_student(
    student_id: str,
    payload: StudentUpdate,
    current_user: dict[str, Any] = Depends(require_role("admin")),
) -> dict[str, Any]:
    st = store.get_student(student_id)
    if not st:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found")
    updates = payload.model_dump(exclude_none=True)
    if "email" in updates:
        _change_student_email(st, updates.pop("email"))
    for k, v in updates.items():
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
        elif (owner := store.find_user_by_email(email)) is not None and owner.get("id") != sid:
            err = f"Email {email} already registered to another user"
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
    credentials: list[dict[str, Any]] = []
    for r in rows:
        if not r["error"] and not store.get_student(r["id"]):
            store.students.insert(0, {"id": r["id"], "name": r["name"], "email": r["email"], "phone": "", "dept": r["dept"], "year": r["year"], "section": r["section"], "teamId": "", "roleInTeam": "Unassigned", "github": ""})
            imported += 1
            # Login account keyed on the CSV row's real email (audit 1.14),
            # with the name from the row. Reuses an existing account for
            # that email without overwriting its password.
            _, temp_password = store.ensure_user_account(
                r["id"], r["name"], r["email"], "student", r["dept"]
            )
            if temp_password is not None:
                credentials.append(
                    {
                        "student_id": r["id"],
                        "name": r["name"],
                        "email": r["email"],
                        "temporary_password": temp_password,
                    }
                )
    store.log_audit(current_user["name"], "import_students", batch_id, f"Imported {imported} students from CSV")
    # Temporary passwords are returned ONLY in this admin-only response.
    # The admin must share each one with its student out of band; they are
    # never logged. Students whose email already had an account are not
    # listed here — their existing password is unchanged.
    return {"imported": imported, "credentials": credentials}
