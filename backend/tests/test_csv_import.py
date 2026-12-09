"""CSV-importer tests (audit §1.14, §3.3, §3.16).

These test ``backend/scripts/import_college_csv.py`` — the offline script
used to seed a real college — NOT the ``/students/import/*`` API, which
creates student rows only and no login accounts (audit §1.6, owned by
another workstream).

The real CSV has no email column, so the importer builds synthetic login
addresses from the reg-number / mentor name plus the documented placeholder
domain, and every imported user must require a password change.
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

from app.store import store

BACKEND_DIR = Path(__file__).resolve().parents[1]
IMPORTER_PATH = BACKEND_DIR / "scripts" / "import_college_csv.py"

CSV_HEADERS = (
    "Team Name,Mentor,Department,Name,Year,Reg Number,Application Name,"
    "Domain,Problem Description & Solution,Application Outcome / Use,Amount Paid"
)

# Fake people only — never real student data in tests.
FAKE_CSV = (
    CSV_HEADERS
    + "\n"
    + 'Team 1,Ada Lovelace,CS,Ada Lovelace,III,1RV24CS001,Utilitytrack,Senior Citizen Support,"Seniors miss bill due dates.","Shows due dates in a simple calendar.",PAID\n'
    + 'Team 1,Ada Lovelace,CS,Alan Turing,III,1RV24CS002,Utilitytrack,Senior Citizen Support,"Seniors miss bill due dates.","Shows due dates in a simple calendar.",PAID\n'
)


def _load_importer(tmp_path, monkeypatch):
    csv_path = tmp_path / "college_projects.csv"
    csv_path.write_text(FAKE_CSV, encoding="utf-8")
    spec = importlib.util.spec_from_file_location("import_college_csv", IMPORTER_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "CSV_PATH", csv_path)
    return module


def test_import_creates_user_with_must_change_password(tmp_path, monkeypatch):
    importer = _load_importer(tmp_path, monkeypatch)
    importer.main(store)

    user = store.users_by_email.get("1rv24cs001@college.edu.in")
    assert user is not None, "imported student must have a login account"
    assert user["role"] == "student"
    assert user["name"] == "Ada Lovelace"
    assert user["must_change_password"] is True
    # The login identity is the student record's email, never the bare
    # reg-number the old importer used (audit §1.14).
    assert "1rv24cs001" not in store.users_by_email
    assert store.get_student("1RV24CS001")["email"] == "1rv24cs001@college.edu.in"


def test_import_mentor_and_hod_get_real_record_emails(tmp_path, monkeypatch):
    importer = _load_importer(tmp_path, monkeypatch)
    importer.main(store)

    mentor = store.users_by_email.get("ada.lovelace@college.edu.in")
    assert mentor is not None, "mentor login email must match the mentor record"
    assert mentor["role"] == "mentor"
    assert mentor["must_change_password"] is True
    assert "ada lovelace" not in store.users_by_email  # not the bare name

    hod = store.users_by_email.get("hod.cs@college.edu.in")
    assert hod is not None, "HOD login email must be a real address, not a dept code"
    assert hod["role"] == "department_head"
    assert hod["must_change_password"] is True
    assert "cs" not in store.users_by_email


def test_import_hash_uses_100k_iterations(tmp_path, monkeypatch):
    """The importer hash must match security.py (100,000 iterations), not
    the old 1,000 (audit §3.16)."""
    importer = _load_importer(tmp_path, monkeypatch)
    hashed = importer._seed_hash("1RV24CS001")
    parts = hashed.split("$")
    assert len(parts) == 3, hashed
    assert int(parts[0]) == 100_000

    from app.security import verify_password

    assert verify_password("1RV24CS001", hashed) is True
    assert verify_password("wrong", hashed) is False
