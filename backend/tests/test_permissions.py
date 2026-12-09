"""Unit tests for the permission helpers in ``app.security``:
``visible_team_ids`` / ``ensure_team_access`` — all four roles plus
edge cases. No HTTP; the routers that call these helpers are covered
end-to-end in test_scoping.py, test_hod_scoping.py, and
test_auth_rbac.py.
"""
from __future__ import annotations

import pytest
from app.security import ensure_team_access, visible_team_ids
from app.store import store
from fastapi import HTTPException


def _user(user_id):
    """A login user row. Only a few seed people have one (see
    scripts/seed_demo.py): students Aarav/Kavya, mentors MNT-014/
    MNT-022, the admin, and HOD-CSE. For everyone else the tests use a
    synthetic user dict — the helpers only read id/role/dept."""
    return store.users_by_id[user_id]


# Synthetic user dicts for seed people with no login account.
MENTOR_NO_TEAMS = {"id": "MNT-019", "role": "mentor", "dept": "CSE"}
IT_STUDENT = {"id": "1RV23IT019", "role": "student", "dept": "IT"}
UNASSIGNED_STUDENT = {"id": "1RV23AD011", "role": "student", "dept": "AIDS"}


def test_admin_sees_all_teams():
    assert visible_team_ids(_user("ADM-001")) == {"T-104", "T-108", "T-202", "T-305"}


def test_hod_sees_only_own_department_teams():
    assert visible_team_ids(_user("HOD-CSE")) == {"T-104", "T-108"}


def test_mentor_sees_only_own_teams():
    assert visible_team_ids(_user("MNT-014")) == {"T-104", "T-108"}
    assert visible_team_ids(_user("MNT-022")) == {"T-202"}
    # MNT-019 exists as a mentor row but mentors no seed team.
    assert visible_team_ids(MENTOR_NO_TEAMS) == set()


def test_student_sees_only_own_team():
    assert visible_team_ids(_user("1RV23CS014")) == {"T-104"}
    assert visible_team_ids(IT_STUDENT) == {"T-202"}


def test_student_without_a_team_sees_nothing():
    # 1RV23AD011 (Pranav Bhat) is unassigned in the seed.
    assert visible_team_ids(UNASSIGNED_STUDENT) == set()
    # A student id with no student row at all (e.g. a stale account).
    ghost = {"id": "1RV99XX000", "role": "student", "dept": "CSE"}
    assert visible_team_ids(ghost) == set()


def test_unknown_role_sees_nothing():
    assert visible_team_ids({"id": "X", "role": "superuser", "dept": "CSE"}) == set()
    assert visible_team_ids({"id": "X", "role": "", "dept": "CSE"}) == set()


def test_ensure_team_access_returns_team_for_allowed_roles():
    for user_id in ("ADM-001", "HOD-CSE", "MNT-014", "1RV23CS014"):
        team = ensure_team_access(_user(user_id), "T-104")
        assert team["id"] == "T-104"
        assert team["name"] == "NammaTransit"


def test_ensure_team_access_forbids_out_of_scope_team():
    # HOD-CSE on an IT team, mentor on another mentor's team, student
    # on another team's id — all 403.
    with pytest.raises(HTTPException) as exc:
        ensure_team_access(_user("HOD-CSE"), "T-202")
    assert exc.value.status_code == 403
    with pytest.raises(HTTPException) as exc:
        ensure_team_access(_user("MNT-014"), "T-202")
    assert exc.value.status_code == 403
    with pytest.raises(HTTPException) as exc:
        ensure_team_access(_user("1RV23CS014"), "T-108")
    assert exc.value.status_code == 403
    # Unassigned student cannot access any team.
    with pytest.raises(HTTPException) as exc:
        ensure_team_access(UNASSIGNED_STUDENT, "T-104")
    assert exc.value.status_code == 403


def test_ensure_team_access_unknown_team_is_404_not_403():
    # Unknown team ids 404 for every role — the 404 must not leak
    # whether the team exists to an out-of-scope caller either way,
    # so the check order (existence first) is pinned here.
    for user_id in ("ADM-001", "HOD-CSE", "MNT-014", "1RV23CS014"):
        with pytest.raises(HTTPException) as exc:
            ensure_team_access(_user(user_id), "T-999")
        assert exc.value.status_code == 404


def test_visible_team_ids_follows_live_team_table():
    # Adding a team for a mentor immediately widens their visibility.
    mentor = dict(MENTOR_NO_TEAMS)
    assert visible_team_ids(mentor) == set()
    store.teams.append({"id": "T-401", "name": "New", "dept": "CSE",
                        "mentorId": "MNT-019", "problemId": "PS-01"})
    assert visible_team_ids(mentor) == {"T-401"}
    # …and the HOD of that department sees it too.
    assert "T-401" in visible_team_ids(_user("HOD-CSE"))
    # Removing it narrows visibility again.
    store.teams.pop()
    assert visible_team_ids(mentor) == set()
