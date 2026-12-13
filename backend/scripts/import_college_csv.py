"""Import students, teams, mentors, and departments from college_projects.csv into the DB.

The CSV has NO email column (headers: Team Name, Mentor, Department, Name,
Year, Reg Number, Application Name, Domain, Problem Description & Solution,
Application Outcome / Use, Amount Paid). Login identities are therefore
synthetic addresses built from the row data plus PLACEHOLDER_EMAIL_DOMAIN
below — they must be replaced with the person's real college email before
real users rely on them (e.g. via the admin user-management flow). Every
user created here gets must_change_password=True because the initial
passwords are predictable temporary passwords, not user-chosen secrets.
"""
from __future__ import annotations

import csv
import hashlib
import os
import re
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

CSV_PATH = BACKEND_DIR / "data" / "college_projects.csv"

# Placeholder domain for synthetic login emails. The CSV carries no email
# column, so addresses are constructed as <reg-number>@college.edu.in
# (students), <mentor-slug>@college.edu.in (mentors) and
# hod.<dept>@college.edu.in (HODs). These are NOT real mailboxes.
PLACEHOLDER_EMAIL_DOMAIN = "college.edu.in"


def _seed_hash(password: str) -> str:
    salt = os.urandom(16).hex()
    iters = 100_000
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iters).hex()
    return f"{iters}${salt}${dk}"

DEPT_FULL_NAMES = {
    "IT": "Information Technology",
    "CS": "Computer Science",
    "BCA": "Bachelor of Computer Applications",
    "CT": "Computer Technology",
    "Cyber": "Cyber Security",
}


def _norm_mentor_key(raw: str) -> str:
    s = re.sub(r"[^a-z0-9]", "", raw.lower())
    return s


def _pretty_mentor(raw: str) -> str:
    s = re.sub(r"\s+", " ", raw.strip())
    s = re.sub(r"\.(?=[A-Za-z])", ". ", s)
    # Title-case words while preserving short initials like S. / K M
    parts = []
    for w in s.split():
        if w.lower() in ("dr.", "mr.", "mrs.", "ms."):
            parts.append(w.capitalize())
        elif len(w) <= 2 and w.replace(".", "").isalpha():
            parts.append(w.upper())
        else:
            parts.append(w.title())
    return " ".join(parts)


def _parse_year_section(raw: str) -> tuple[int, str]:
    s = raw.strip().upper()
    year = 1
    if s.startswith("III"):
        year = 3
    elif s.startswith("II"):
        year = 2
    elif s.startswith("I"):
        year = 1
    sec = "A"
    m = re.search(r"(?:^|[\s-])([ABC])\s*$", s)
    if m:
        sec = m.group(1)
    return year, sec


def _team_num(raw: str) -> int:
    m = re.search(r"(\d+)", raw)
    return int(m.group(1)) if m else 0


def _slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", ".", s.lower()).strip(".")


def main(target_store=None) -> None:
    if target_store is None:
        from app.store import store as target_store

    rows = list(csv.DictReader(CSV_PATH.open(encoding="utf-8")))
    assert len(rows) > 0, "CSV is empty"

    mentors_map: dict[str, dict] = {}
    mentor_dept_counts: dict[str, dict[str, int]] = {}
    mentor_teams_set: dict[str, set[str]] = {}

    teams_map: dict[str, dict] = {}
    problems_map: dict[str, dict] = {}
    students_list: list[dict] = []
    seen_reg: set[str] = set()
    users: list[dict] = []

    dept_students: dict[str, int] = {d: 0 for d in DEPT_FULL_NAMES}
    dept_teams: dict[str, set[str]] = {d: set() for d in DEPT_FULL_NAMES}

    for row in rows:
        tnum = _team_num(row["Team Name"])
        team_id = f"T-{tnum:03d}"
        prob_id = f"PS-{tnum:03d}"

        dept = row["Department"].strip()
        dept_students[dept] = dept_students.get(dept, 0) + 1
        dept_teams.setdefault(dept, set()).add(team_id)

        m_raw = row["Mentor"].strip()
        m_key = _norm_mentor_key(m_raw)
        if m_key not in mentors_map:
            m_idx = len(mentors_map) + 1
            m_name = _pretty_mentor(m_raw)
            mentors_map[m_key] = {
                "id": f"MNT-{m_idx:03d}",
                "name": m_name,
                "email": f"{_slug(m_name)}@college.edu.in",
                "dept": dept,
                "assignedTeams": 0,
                "maxTeams": 25,
                "openTickets": 0,
            }
            mentor_dept_counts[m_key] = {}
            mentor_teams_set[m_key] = set()
        mentor_dept_counts[m_key][dept] = mentor_dept_counts[m_key].get(dept, 0) + 1
        mentor_teams_set[m_key].add(team_id)
        mentor_id = mentors_map[m_key]["id"]

        reg = row["Reg Number"].strip()
        if not reg:
            reg = f"REG-{len(students_list)+1:04d}"
        stu_id = reg
        if stu_id in seen_reg:
            n = 2
            while f"{reg}-{n}" in seen_reg:
                n += 1
            stu_id = f"{reg}-{n}"
        seen_reg.add(stu_id)

        year, section = _parse_year_section(row["Year"])
        stu_name = row["Name"].strip()
        stu_email = f"{stu_id.lower()}@college.edu.in"

        is_leader = team_id not in teams_map
        students_list.append(
            {
                "id": stu_id,
                "name": stu_name,
                "email": stu_email,
                "phone": "",
                "dept": dept,
                "year": year,
                "section": section,
                "teamId": team_id,
                "roleInTeam": "Leader" if is_leader else "Member",
                "github": _slug(stu_name).replace(".", "-"),
            }
        )
        users.append(
            {
                "id": stu_id,
                "name": stu_name,
                # Same address as the student record: the CSV has no email
                # column, so this is the synthetic <reg-number>@<placeholder
                # domain> address (see module docstring), not the bare
                # reg-number the old code used as the login identity.
                "email": stu_email,
                "role": "student",
                "dept": dept,
                "must_change_password": True,
                "is_active": True,
                "current_password": stu_name,
                "password_hash": _seed_hash(stu_name),
            }
        )

        app_name = row["Application Name"].strip()
        domain = row["Domain"].strip()
        desc = row["Problem Description & Solution"].strip()
        outcome = row["Application Outcome / Use"].strip()

        if is_leader:
            teams_map[team_id] = {
                "id": team_id,
                "name": f"{app_name} (Team {tnum})" if app_name else f"Team {tnum}",
                "dept": dept,
                "mentorId": mentor_id,
                "problemId": prob_id,
                "milestone": "Problem & Wireframes",
                "progress": 25,
                "status": "Active",
                "whatsapp": "",
                "github": "",
                "submission": {
                    "githubUrl": "",
                    "source": False,
                    "apk": False,
                    "aab": False,
                    "docs": False,
                    "demo": False,
                    "status": "Missing",
                    "feedback": "",
                },
            }
            problems_map[prob_id] = {
                "id": prob_id,
                "title": f"{app_name} — {domain}" if domain else app_name,
                "context": f"Team {tnum} · {dept}",
                "problem": desc,
                "target": domain or "General Users",
                "solution": outcome,
                "outcome": outcome,
                "features": app_name,
            }

    # Finalize mentor primary dept & assigned team count
    mentors_list = []
    for m_key, m_obj in mentors_map.items():
        primary_dept = max(mentor_dept_counts[m_key].items(), key=lambda kv: kv[1])[0]
        cnt = len(mentor_teams_set[m_key])
        m_obj["dept"] = primary_dept
        m_obj["assignedTeams"] = cnt
        m_obj["maxTeams"] = max(15, cnt)
        mentors_list.append(m_obj)
        users.append(
            {
                "id": m_obj["id"],
                "name": m_obj["name"],
                # Same address as the mentor record (synthetic slug address),
                # not the bare lower-cased mentor name.
                "email": m_obj["email"],
                "role": "mentor",
                "dept": primary_dept,
                "must_change_password": True,
                "is_active": True,
                "current_password": m_obj["name"],
                "password_hash": _seed_hash(m_obj["name"]),
            }
        )

    departments_list = [
        {
            "id": d,
            "name": DEPT_FULL_NAMES.get(d, d),
            "head": d,
            "teams": len(dept_teams.get(d, set())),
            "students": dept_students.get(d, 0),
        }
        for d in ("IT", "CS", "BCA", "CT", "Cyber")
    ]

    for d in departments_list:
        users.append(
            {
                "id": f"HOD-{d['id'].upper()}",
                "name": d["id"],
                # No HOD email exists in the CSV; synthetic address on the
                # placeholder domain, not the bare dept code.
                "email": f"hod.{d['id'].lower()}@{PLACEHOLDER_EMAIL_DOMAIN}",
                "role": "department_head",
                "dept": d["id"],
                "must_change_password": True,
                "is_active": True,
                "current_password": d["id"],
                "password_hash": _seed_hash(d["id"]),
            }
        )

    users.append(
        {
            "id": "ADM-001",
            "name": "Admin",
            "email": f"admin@{PLACEHOLDER_EMAIL_DOMAIN}",
            "role": "admin",
            "dept": "All",
            "must_change_password": True,
            "is_active": True,
            "current_password": "admin@321",
            "password_hash": _seed_hash("admin@321"),
        }
    )

    teams_list = [teams_map[k] for k in sorted(teams_map.keys())]
    problems_list = [problems_map[k] for k in sorted(problems_map.keys())]

    target_store.departments = departments_list
    target_store.mentors = mentors_list
    target_store.students = students_list
    target_store.teams = teams_list
    target_store.problems = problems_list
    target_store.tasks = []
    target_store.tickets = []
    target_store.users_by_id = {u["id"]: u for u in users}
    target_store.users_by_email = {u["email"]: u for u in users}
    target_store.log_audit("System", "import_csv", "All", f"Imported {len(students_list)} students, {len(teams_list)} teams, {len(mentors_list)} mentors into Neon")
    target_store.save_to_db()

    print(
        f"IMPORTED TO NEON: {len(students_list)} students, {len(teams_list)} teams, "
        f"{len(mentors_list)} mentors, {len(departments_list)} departments, {len(problems_list)} problems"
    )


if __name__ == "__main__":
    main()
