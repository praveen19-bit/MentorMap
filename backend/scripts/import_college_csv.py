"""Import 1,132 students, 283 teams, 21 mentors, and 5 departments from college_projects.csv into Neon DB."""
from __future__ import annotations

import csv
import re
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from app.store import _seed_hash, store  # noqa: E402

CSV_PATH = BACKEND_DIR / "data" / "college_projects.csv"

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


def main() -> None:
    rows = list(csv.DictReader(CSV_PATH.open(encoding="utf-8")))
    assert len(rows) > 0, "CSV is empty"

    student_pw = _seed_hash("Student@123")
    mentor_pw = _seed_hash("Mentor@123")
    admin_pw = _seed_hash("Admin@123")
    hod_pw = _seed_hash("Hod@123")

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
                "email": stu_email,
                "role": "student",
                "dept": dept,
                "must_change_password": False,
                "is_active": True,
                "password_hash": student_pw,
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
                "email": m_obj["email"],
                "role": "mentor",
                "dept": primary_dept,
                "must_change_password": False,
                "is_active": True,
                "password_hash": mentor_pw,
            }
        )

    departments_list = [
        {
            "id": d,
            "name": DEPT_FULL_NAMES.get(d, d),
            "head": f"HOD {d}",
            "teams": len(dept_teams.get(d, set())),
            "students": dept_students.get(d, 0),
        }
        for d in ("IT", "CS", "BCA", "CT", "Cyber")
    ]

    for d in departments_list:
        users.append(
            {
                "id": f"HOD-{d['id'].upper()}",
                "name": d["head"],
                "email": f"hod.{d['id'].lower()}@college.edu.in",
                "role": "department_head",
                "dept": d["id"],
                "must_change_password": False,
                "is_active": True,
                "password_hash": hod_pw,
            }
        )

    # Admin + quick-demo aliases so existing login chips work seamlessly
    first_stu = students_list[0]
    first_mnt = mentors_list[0]
    users.extend(
        [
            {
                "id": "ADM-001",
                "name": "Portal Admin",
                "email": "admin@rvce.edu.in",
                "role": "admin",
                "dept": "All",
                "must_change_password": False,
                "is_active": True,
                "password_hash": admin_pw,
            },
            {
                "id": first_stu["id"],
                "name": first_stu["name"],
                "email": "aarav.sharma@rvce.edu.in",
                "role": "student",
                "dept": first_stu["dept"],
                "must_change_password": False,
                "is_active": True,
                "password_hash": student_pw,
            },
            {
                "id": first_mnt["id"],
                "name": first_mnt["name"],
                "email": "vikram.rao@rvce.edu.in",
                "role": "mentor",
                "dept": first_mnt["dept"],
                "must_change_password": False,
                "is_active": True,
                "password_hash": mentor_pw,
            },
            {
                "id": "HOD-IT",
                "name": "HOD IT",
                "email": "hod.cse@rvce.edu.in",
                "role": "department_head",
                "dept": "IT",
                "must_change_password": False,
                "is_active": True,
                "password_hash": hod_pw,
            },
        ]
    )

    teams_list = [teams_map[k] for k in sorted(teams_map.keys())]
    problems_list = [problems_map[k] for k in sorted(problems_map.keys())]

    store.departments = departments_list
    store.mentors = mentors_list
    store.students = students_list
    store.teams = teams_list
    store.problems = problems_list
    store.tasks = []
    store.tickets = []
    store.users_by_id = {u["id"]: u for u in users}
    store.users_by_email = {u["email"]: u for u in users}
    store.log_audit("System", "import_csv", "All", f"Imported {len(students_list)} students, {len(teams_list)} teams, {len(mentors_list)} mentors into Neon")
    store.save_to_db()

    print(
        f"IMPORTED TO NEON: {len(students_list)} students, {len(teams_list)} teams, "
        f"{len(mentors_list)} mentors, {len(departments_list)} departments, {len(problems_list)} problems"
    )


if __name__ == "__main__":
    main()
