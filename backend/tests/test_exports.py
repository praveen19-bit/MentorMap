"""Server-side CSV exports + PII minimisation (FR-ADM-05, §11.4)."""
from __future__ import annotations

import csv
import io

from app.store import store
from conftest import admin_headers, login, student_headers

HOD_EMAIL = "hod.cse@rvce.edu.in"
HOD_PASSWORD = "Hod@123"


def hod_headers(client):
    return login(client, HOD_EMAIL, HOD_PASSWORD)


def _rows(client, path, headers):
    resp = client.get(path, headers=headers)
    assert resp.status_code == 200, resp.text
    assert "text/csv" in resp.headers["content-type"]
    assert "attachment" in resp.headers["content-disposition"]
    reader = csv.DictReader(io.StringIO(resp.text))
    return reader.fieldnames, list(reader)


def _export_audit_entries():
    return [e for e in store.audit_logs if e["action"] == "export"]


def test_mentors_export_scoped_and_audited(client):
    header, rows = _rows(client, "/api/v1/admin/export/mentors", admin_headers(client))
    assert header == ["ID", "Name", "Email", "Dept", "Assigned Teams", "Max Teams", "Open Tickets"]
    assert len(rows) == 4
    header, rows = _rows(client, "/api/v1/admin/export/mentors", hod_headers(client))
    assert len(rows) == 2
    assert {r["Dept"] for r in rows} == {"CSE"}
    assert client.get("/api/v1/admin/export/mentors", headers=student_headers(client)).status_code == 403
    entries = _export_audit_entries()
    assert entries and entries[0]["entity"] == "mentors"
    assert any("4 rows" in e["summary"] for e in entries)


def test_tickets_export_filters_and_scoping(client):
    _, rows = _rows(client, "/api/v1/admin/export/tickets?status=Open", admin_headers(client))
    assert len(rows) == 1 and rows[0]["ID"] == "TCK-211"
    _, rows = _rows(client, "/api/v1/admin/export/tickets?dept=IT", admin_headers(client))
    assert len(rows) == 1 and rows[0]["ID"] == "TCK-198"
    # HOD CSE sees only CSE tickets; asking for IT yields nothing.
    _, rows = _rows(client, "/api/v1/admin/export/tickets", hod_headers(client))
    assert {r["ID"] for r in rows} == {"TCK-211", "TCK-209", "TCK-204"}
    _, rows = _rows(client, "/api/v1/admin/export/tickets?dept=IT", hod_headers(client))
    assert rows == []
    assert any(e["entity"] == "tickets" for e in _export_audit_entries())


def test_submissions_export_filters(client):
    _, rows = _rows(client, "/api/v1/admin/export/submissions?status=Accepted", admin_headers(client))
    assert len(rows) == 1 and rows[0]["Team ID"] == "T-202"
    _, rows = _rows(client, "/api/v1/admin/export/submissions?dept=CSE", admin_headers(client))
    assert {r["Team ID"] for r in rows} == {"T-104", "T-108"}
    _, rows = _rows(client, "/api/v1/admin/export/submissions", hod_headers(client))
    assert {r["Team ID"] for r in rows} == {"T-104", "T-108"}
    assert any(e["entity"] == "submissions" for e in _export_audit_entries())


def test_student_export_filters_and_phone_rules(client):
    # Filters mirror GET /students.
    _, rows = _rows(client, "/api/v1/students/export?dept=IT", admin_headers(client))
    assert len(rows) == 1 and rows[0]["ID"] == "1RV23IT019"
    _, rows = _rows(client, "/api/v1/students/export?year=2", admin_headers(client))
    assert {r["ID"] for r in rows} == {"1RV23IT019", "1RV23AD011"}
    _, rows = _rows(client, "/api/v1/students/export?q=aarav", admin_headers(client))
    assert len(rows) == 1 and rows[0]["ID"] == "1RV23CS014"
    # Phone excluded by default, even for admins.
    header, rows = _rows(client, "/api/v1/students/export", admin_headers(client))
    assert "Phone" not in header
    assert len(rows) == 10
    # include_phone=true works for admins only; HODs never get phone.
    header, rows = _rows(client, "/api/v1/students/export?include_phone=true", admin_headers(client))
    assert "Phone" in header
    assert rows[0]["Phone"].startswith("+91")
    entry = next(e for e in _export_audit_entries() if e["entity"] == "students")
    assert "phone numbers included" in entry["summary"]
    header, rows = _rows(client, "/api/v1/students/export?include_phone=true", hod_headers(client))
    assert "Phone" not in header
    assert len(rows) == 7  # HOD CSE sees only CSE students
    # Students cannot export at all.
    assert client.get("/api/v1/students/export", headers=student_headers(client)).status_code == 403
