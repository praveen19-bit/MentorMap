"""Excel (.xlsx) import in the student import flow.

An .xlsx workbook is parsed server-side (first sheet, first row =
headers) and validated with exactly the same rules as CSV. CSV
behaviour is unchanged (the existing CSV tests still cover it — here
only the .xlsx path and the shared validation are exercised).
"""
from __future__ import annotations

import io

import openpyxl
from app.store import store
from conftest import admin_headers, student_headers


def _xlsx_bytes(rows: list[list]) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _preview(client, payload: bytes, filename: str):
    return client.post(
        "/api/v1/students/import/preview",
        files={"file": (filename, payload, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=admin_headers(client),
    )


def test_xlsx_preview_validates_like_csv(client):
    payload = _xlsx_bytes([
        ["id", "name", "email", "dept", "year", "section"],
        ["1RV24CS101", "Ada Lovelace", "ada@example.test", "CSE", 3, "A"],
        ["1RV24CS102", "Alan Turing", "alan@example.test", "CSE", 2, "B"],
        ["1RV24CS103", "", "missing-name@example.test", "CSE", 3, "A"],  # missing name
        ["1RV23CS014", "Duplicate", "dupe@example.test", "CSE", 3, "A"],  # duplicate id
        ["1RV24CS104", "Bad Year", "badyear@example.test", "CSE", 9, "A"],  # bad year
    ])
    resp = _preview(client, payload, "students.xlsx")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["valid_count"] == 2
    assert body["error_count"] == 3
    by_id = {r["id"]: r for r in body["rows"]}
    assert by_id["1RV24CS101"]["error"] is None
    assert by_id["1RV24CS101"]["year"] == 3
    assert by_id["1RV24CS102"]["section"] == "B"
    assert by_id["1RV24CS103"]["error"] == "Missing id, name, or email"
    assert by_id["1RV23CS014"]["error"] == "Duplicate ID 1RV23CS014"
    assert by_id["1RV24CS104"]["error"] == "Invalid year (1-4)"
    return body["batch_id"]


def test_xlsx_confirm_imports(client):
    batch_id = test_xlsx_preview_validates_like_csv(client)
    resp = client.post(
        f"/api/v1/students/import/confirm/{batch_id}", headers=admin_headers(client)
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["imported"] == 2
    assert store.get_student("1RV24CS101")["name"] == "Ada Lovelace"
    assert store.get_student("1RV24CS102")["dept"] == "CSE"
    assert store.get_student("1RV24CS103") is None
    # Login accounts were created with the row emails.
    assert store.find_user_by_email("ada@example.test") is not None
    assert store.find_user_by_email("alan@example.test") is not None
    # Temporary passwords returned only in the admin-only response.
    assert len(resp.json()["credentials"]) == 2


def test_xlsx_case_insensitive_headers_and_defaults(client):
    payload = _xlsx_bytes([
        ["ID", "Name", "Email"],
        ["1RV24CS201", "Grace Hopper", "grace@example.test"],
    ])
    resp = _preview(client, payload, "students.xlsx")
    assert resp.status_code == 200, resp.text
    row = resp.json()["rows"][0]
    assert row["error"] is None
    assert row["dept"] == "CSE"  # default
    assert row["year"] == 3  # default
    assert row["section"] == "A"  # default


def test_xlsx_misnamed_csv_still_parses_by_content(client):
    # Content sniffing wins over the filename: an .xlsx uploaded as .csv
    # still parses as a workbook.
    payload = _xlsx_bytes([
        ["id", "name", "email"],
        ["1RV24CS301", "Sniffed User", "sniffed@example.test"],
    ])
    resp = _preview(client, payload, "students.csv")
    assert resp.status_code == 200, resp.text
    assert resp.json()["valid_count"] == 1


def test_corrupt_xlsx_rejected(client):
    resp = _preview(client, b"not a workbook at all", "students.xlsx")
    assert resp.status_code == 400, resp.text
    assert "xlsx" in resp.text.lower()


def test_csv_preview_still_works(client):
    csv_payload = (
        b"id,name,email,dept,year,section\n"
        b"1RV24CS401,CSV User,csvuser@example.test,CSE,3,A\n"
    )
    resp = client.post(
        "/api/v1/students/import/preview",
        files={"file": ("students.csv", csv_payload, "text/csv")},
        headers=admin_headers(client),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["valid_count"] == 1


def test_import_preview_requires_admin(client):
    payload = _xlsx_bytes([["id", "name", "email"], ["1RV24CS501", "X", "x@example.test"]])
    resp = client.post(
        "/api/v1/students/import/preview",
        files={"file": ("students.xlsx", payload, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        headers=student_headers(client),
    )
    assert resp.status_code == 403
