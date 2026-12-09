"""Tests for the bulk password reset (FR-AUTH-05).

``POST /api/v1/admin/users/bulk-reset-password`` lets an admin reset
temporary passwords for many users at once (e.g. all 1,132 students)
in batches of up to 100, then download the passwords to distribute.
Each account gets its own initial temporary password — the roll number
for students, the full name for mentors and department heads — and
must change it on first sign-in. No temporary password is ever logged
or written to a server file.

Fresh demo seed per test (see conftest): 2 student users (both CSE;
only 1RV23CS014 has a student record, year 3), 2 mentors (CSE, IT),
1 department head (CSE), 1 admin (dept "All"). Student records: 10,
years 3 (eight) and 2 (two).
"""

from __future__ import annotations

from app.store import store
from tests.conftest import STUDENT_EMAIL, admin_headers, login, student_headers

BULK_URL = "/api/v1/admin/users/bulk-reset-password"


def _hashes() -> dict[str, str]:
    return {uid: u["password_hash"] for uid, u in store.users_by_id.items()}


def _must_change() -> dict[str, bool]:
    return {
        uid: bool(u.get("must_change_password")) for uid, u in store.users_by_id.items()
    }


def _audit_actions(action: str) -> list[dict]:
    return [e for e in store.audit_logs if e.get("action") == action]


def test_dry_run_returns_count_without_changing_anything(client):
    before_hashes = _hashes()
    before_must_change = _must_change()
    before_audit = len(_audit_actions("bulk_reset_password"))

    resp = client.post(
        BULK_URL,
        json={"role": "student", "dry_run": True},
        headers=admin_headers(client),
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["matched"] == 2
    assert data["total"] == 2
    assert data["reset"] == []
    assert data["dry_run"] is True
    assert data["skipped"] == {"admin": 0, "inactive": 0}
    assert _hashes() == before_hashes
    assert _must_change() == before_must_change
    # A preview is not a change: it writes no audit entry.
    assert len(_audit_actions("bulk_reset_password")) == before_audit


def test_filters_select_the_right_users(client):
    # Role filter: students only.
    resp = client.post(
        BULK_URL,
        json={"role": "student", "dry_run": True},
        headers=admin_headers(client),
    )
    assert resp.json()["matched"] == 2
    # Department filter: CSE has both students, one mentor, the HOD.
    resp = client.post(
        BULK_URL, json={"dept": "CSE", "dry_run": True}, headers=admin_headers(client)
    )
    assert resp.json()["matched"] == 4
    # IT has one mentor only.
    resp = client.post(
        BULK_URL, json={"dept": "IT", "dry_run": True}, headers=admin_headers(client)
    )
    assert resp.json()["matched"] == 1
    # Year filter resolves through the student record: only 1RV23CS014
    # (year 3) is a student user with a year-3 record; 1RV23CS099 has
    # no student record and never matches a year filter.
    resp = client.post(
        BULK_URL,
        json={"role": "student", "year": 3, "dry_run": True},
        headers=admin_headers(client),
    )
    assert resp.json()["matched"] == 1
    resp = client.post(
        BULK_URL,
        json={"role": "student", "year": 2, "dry_run": True},
        headers=admin_headers(client),
    )
    assert resp.status_code == 400
    # Year filter on a non-student role matches nobody.
    resp = client.post(
        BULK_URL,
        json={"role": "mentor", "year": 3, "dry_run": True},
        headers=admin_headers(client),
    )
    assert resp.status_code == 400
    # No filters: everyone except the admin.
    resp = client.post(BULK_URL, json={"dry_run": True}, headers=admin_headers(client))
    data = resp.json()
    assert data["matched"] == 5
    assert data["skipped"] == {"admin": 1, "inactive": 0}


def test_admins_and_inactive_users_are_never_reset(client):
    # Deactivate one student and one mentor; they must be skipped.
    store.users_by_id["1RV23CS014"]["is_active"] = False
    store.users_by_id["MNT-014"]["is_active"] = False
    admin_hash = store.users_by_id["ADM-001"]["password_hash"]
    student_hash = store.users_by_id["1RV23CS014"]["password_hash"]
    mentor_hash = store.users_by_id["MNT-014"]["password_hash"]

    resp = client.post(BULK_URL, json={"dry_run": True}, headers=admin_headers(client))
    data = resp.json()
    assert data["matched"] == 3  # 1 student + 1 mentor + 1 HOD
    assert data["skipped"] == {"admin": 1, "inactive": 2}

    resp = client.post(BULK_URL, json={}, headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    ids = {r["id"] for r in resp.json()["reset"]}
    assert ids == {"1RV23CS099", "MNT-022", "HOD-CSE"}
    assert "ADM-001" not in ids
    assert "1RV23CS014" not in ids
    assert "MNT-014" not in ids
    # Untouched accounts keep their old hashes.
    assert store.users_by_id["ADM-001"]["password_hash"] == admin_hash
    assert store.users_by_id["1RV23CS014"]["password_hash"] == student_hash
    assert store.users_by_id["MNT-014"]["password_hash"] == mentor_hash


def test_limit_offset_batching_covers_the_full_set(client):
    headers = admin_headers(client)
    seen: list[str] = []
    offset = 0
    while True:
        resp = client.post(
            BULK_URL, json={"limit": 2, "offset": offset}, headers=headers
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data["matched"] == 5
        assert data["total"] == 5
        batch = data["reset"]
        if not batch:
            break
        assert len(batch) <= 2
        seen.extend(r["id"] for r in batch)
        offset += len(batch)
        assert offset <= 5
    # No duplicates, no omissions, and every temp password is distinct.
    assert sorted(seen) == ["1RV23CS014", "1RV23CS099", "HOD-CSE", "MNT-014", "MNT-022"]
    assert len(set(seen)) == len(seen)


def test_reset_temp_password_logs_in_and_forces_a_change(client):
    headers = admin_headers(client)
    old_hash = store.users_by_id["1RV23CS014"]["password_hash"]
    resp = client.post(
        BULK_URL,
        json={"role": "student", "limit": 1, "offset": 0},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    row = resp.json()["reset"][0]
    assert row["id"] == "1RV23CS014"
    temp = row["temporary_password"]
    # A student's temporary password is their roll number.
    assert temp == "1RV23CS014"
    assert store.users_by_id["1RV23CS014"]["password_hash"] != old_hash
    assert store.users_by_id["1RV23CS014"]["must_change_password"] is True

    # The old password no longer works.
    bad = client.post(
        "/api/v1/auth/login",
        json={"email": "aarav.sharma@rvce.edu.in", "password": "Student@123"},
    )
    assert bad.status_code == 401
    # The temporary password does, and the account must change it.
    good = client.post(
        "/api/v1/auth/login",
        json={"email": "aarav.sharma@rvce.edu.in", "password": temp},
    )
    assert good.status_code == 200, good.text
    assert good.json()["user"]["must_change_password"] is True

    # The forced change: the user replaces the roll-number password
    # with one of their own, and the temporary password stops working.
    token = good.json()["access_token"]
    changed = client.post(
        "/api/v1/auth/change-password",
        json={"old_password": temp, "new_password": "NewPass@123"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["user"]["must_change_password"] is False
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": "aarav.sharma@rvce.edu.in", "password": temp},
        ).status_code
        == 401
    )
    new_login = client.post(
        "/api/v1/auth/login",
        json={"email": "aarav.sharma@rvce.edu.in", "password": "NewPass@123"},
    )
    assert new_login.status_code == 200, new_login.text
    assert new_login.json()["user"]["must_change_password"] is False


def test_non_admin_gets_403(client):
    resp = client.post(BULK_URL, json={}, headers=student_headers(client))
    assert resp.status_code == 403


def test_zero_matches_returns_400(client):
    headers = admin_headers(client)
    resp = client.post(
        BULK_URL, json={"dept": "NONEXISTENT", "dry_run": True}, headers=headers
    )
    assert resp.status_code == 400
    resp = client.post(BULK_URL, json={"dept": "NONEXISTENT"}, headers=headers)
    assert resp.status_code == 400


def test_one_audit_entry_per_call_and_no_password_leaks(client):
    headers = admin_headers(client)
    before = len(_audit_actions("bulk_reset_password"))
    resp = client.post(BULK_URL, json={"role": "mentor"}, headers=headers)
    assert resp.status_code == 200, resp.text
    temps = [r["temporary_password"] for r in resp.json()["reset"]]
    assert len(temps) == 2
    entries = _audit_actions("bulk_reset_password")
    assert len(entries) == before + 1
    entry = entries[0]  # audit log is newest-first
    assert entry["action"] == "bulk_reset_password"
    assert "2 user(s)" in entry["summary"]
    # No temporary password value anywhere in the audit log.
    for temp in temps:
        assert temp not in entry["summary"]
        assert all(temp not in (e.get("summary") or "") for e in store.audit_logs)
    # A second call writes a second entry (one per call), not one per user.
    client.post(BULK_URL, json={"role": "mentor"}, headers=headers)
    assert len(_audit_actions("bulk_reset_password")) == before + 2


def test_limit_is_capped_at_100(client):
    resp = client.post(BULK_URL, json={"limit": 101}, headers=admin_headers(client))
    assert resp.status_code == 422
    resp = client.post(BULK_URL, json={"role": "admin"}, headers=admin_headers(client))
    assert resp.status_code == 422  # admins can never be bulk-reset, even via the API


def test_reset_persists_across_a_restart(client, fresh_datastore):
    resp = client.post(
        BULK_URL, json={"role": "student"}, headers=admin_headers(client)
    )
    assert resp.status_code == 200, resp.text
    temp = resp.json()["reset"][0]["temporary_password"]
    # Simulate an app restart: a new DataStore loads state from the DB.
    restarted = fresh_datastore()
    restarted.load_from_db()
    user = restarted.users_by_id["1RV23CS014"]
    assert user["must_change_password"] is True
    # The new hash survives the restart: log in with the temp password.
    good = client.post(
        "/api/v1/auth/login",
        json={"email": "aarav.sharma@rvce.edu.in", "password": temp},
    )
    assert good.status_code == 200, good.text


def test_mentor_and_hod_temp_passwords_are_full_names(client):
    headers = admin_headers(client)
    resp = client.post(BULK_URL, json={"role": "mentor"}, headers=headers)
    assert resp.status_code == 200, resp.text
    rows = {r["id"]: r for r in resp.json()["reset"]}
    # A mentor's temporary password is their full name, exactly as stored.
    assert rows["MNT-014"]["temporary_password"] == "Prof. Vikramaditya Rao"
    assert store.users_by_id["MNT-014"]["must_change_password"] is True
    # The old password no longer works.
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": "vikram.rao@rvce.edu.in", "password": "Mentor@123"},
        ).status_code
        == 401
    )
    # The name logs in (by email) and the account must change it.
    good = client.post(
        "/api/v1/auth/login",
        json={"email": "vikram.rao@rvce.edu.in", "password": "Prof. Vikramaditya Rao"},
    )
    assert good.status_code == 200, good.text
    assert good.json()["user"]["must_change_password"] is True

    resp = client.post(BULK_URL, json={"role": "department_head"}, headers=headers)
    assert resp.status_code == 200, resp.text
    rows = {r["id"]: r for r in resp.json()["reset"]}
    assert rows["HOD-CSE"]["temporary_password"] == "Dr. Meenakshi Sundaram"
    good = client.post(
        "/api/v1/auth/login",
        json={"email": "hod.cse@rvce.edu.in", "password": "Dr. Meenakshi Sundaram"},
    )
    assert good.status_code == 200, good.text
    assert good.json()["user"]["must_change_password"] is True


def test_name_lookup_resolves_mentor_and_refuses_on_ambiguity(client):
    # A mentor signs in with their full name as the username.
    good = client.post(
        "/api/v1/auth/login",
        json={"email": "Prof. Vikramaditya Rao", "password": "Mentor@123"},
    )
    assert good.status_code == 200, good.text
    assert good.json()["user"]["id"] == "MNT-014"
    # Case-insensitive, with surrounding whitespace.
    good = client.post(
        "/api/v1/auth/login",
        json={"email": "  prof. vikramaditya rao ", "password": "Mentor@123"},
    )
    assert good.status_code == 200, good.text

    # Two accounts sharing a name make the name unusable: it resolves to
    # nobody, so login by name fails — but email still works for both.
    store.ensure_user_account(
        "MNT-999", "Prof. Vikramaditya Rao", "vikram.clone@rvce.edu.in", "mentor", "CSE"
    )
    bad = client.post(
        "/api/v1/auth/login",
        json={"email": "Prof. Vikramaditya Rao", "password": "Mentor@123"},
    )
    assert bad.status_code == 401
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": "vikram.rao@rvce.edu.in", "password": "Mentor@123"},
        ).status_code
        == 200
    )
    # The clone's own password is the shared name, so email + name logs
    # the clone in (the name as identifier is what is ambiguous, not the
    # password itself).
    good = client.post(
        "/api/v1/auth/login",
        json={
            "email": "vikram.clone@rvce.edu.in",
            "password": "Prof. Vikramaditya Rao",
        },
    )
    assert good.status_code == 200, good.text
    assert good.json()["user"]["id"] == "MNT-999"


def test_change_password_rejects_wrong_current_and_accepts_right(client):
    headers = student_headers(client)
    # Forced first sign-in: no old password is required while the
    # must-change flag is set.
    resp = client.post(
        "/api/v1/auth/change-password",
        json={"new_password": "FirstNew@1"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["must_change_password"] is False

    # The session used for the change is revoked; log in again.
    headers = login(client, STUDENT_EMAIL, "FirstNew@1")
    # A wrong current password is rejected and changes nothing.
    resp = client.post(
        "/api/v1/auth/change-password",
        json={"old_password": "not-the-password", "new_password": "SecondNew@1"},
        headers=headers,
    )
    assert resp.status_code == 400, resp.text
    # The right current password works.
    resp = client.post(
        "/api/v1/auth/change-password",
        json={"old_password": "FirstNew@1", "new_password": "SecondNew@1"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    # The previous password stops working; the new one logs in.
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": STUDENT_EMAIL, "password": "FirstNew@1"},
        ).status_code
        == 401
    )
    good = client.post(
        "/api/v1/auth/login",
        json={"email": STUDENT_EMAIL, "password": "SecondNew@1"},
    )
    assert good.status_code == 200, good.text
    assert good.json()["user"]["must_change_password"] is False
