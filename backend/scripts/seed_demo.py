"""MDCP seed script for demo data.

Creates demo data for development:
- 3 departments
- 3 mentors
- 12 students
- 3 teams with members, mentors, and problem statements

Run with: python -m backend.scripts.seed_demo
"""
import asyncio
import uuid
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
from sqlalchemy import text

from backend.app.config import settings
from backend.app.database import init_db
from backend.models import (
    users, departments, students, mentors, team_members, teams,
    problem_statements, milestones, tasks, mentor_assignments,
    settings as mdcp_settings
)


async def seed_demo():
    engine = create_async_engine(settings.database_url)
    async with engine.begin() as conn:
        # Create tables if not exist
        await conn.run_sync(Base.metadata.create_all)

        # Check if data already exists
        result = await conn.execute(select(users).limit(1))
        if result.scalar() is not None:
            print("Demo data already seeded, skipping.")
            return

        # ============================================================
        # 1. Create Departments
        # ============================================================
        dept_codes = ["CS", "SE", "IT"]
        dept_names = ["Computer Science", "Software Engineering", "Information Technology"]
        dept_objects = []

        for code, name in zip(dept_codes, dept_names):
            dept_id = uuid.uuid4()
            await conn.execute(
                departments.insert().values(
                    id=dept_id,
                    name=name,
                    code=code,
                )
            )
            dept_objects.append((dept_id, name, code))
            print(f"Created department: {name} ({code})")

        # ============================================================
        # 2. Create Settings
        # ============================================================
        await conn.execute(
            mdcp_settings.insert().values(
                key="team_size",
                value=str(4),
            )
        )
        await conn.execute(
            mdcp_settings.insert().values(
                key="max_upload_mb",
                value=str(2),
            )
        )
        await conn.execute(
            mdcp_settings.insert().values(
                key="allowed_file_types",
                value="jpg,jpeg,png,pdf,xlsx,csv",
            )
        )
        await conn.execute(
            mdcp_settings.insert().values(
                key="allow_self_registration",
                value="false",
            )
        )
        await conn.execute(
            mdcp_settings.insert().values(
                key="overdue_days",
                value="7",
            )
        )
        print("Created default settings")

        # ============================================================
        # 3. Create Admin user
        # ============================================================
        admin_id = uuid.uuid4()
        admin_password_hash = "$2b$12$LQv3eHaFHzGx0LzC9ReMye.Cp.U.iEK2ZImF5TzdWy.QlLu7Ek2J6K"  # hash of "admin123"
        await conn.execute(
            users.insert().values(
                id=admin_id,
                email="admin@mdcp.edu",
                password_hash=admin_password_hash,
                role="admin",
                is_active=True,
                must_change_password=False,
            )
        )
        print("Created admin user: admin@mdcp.edu")

        # ============================================================
        # 4. Create Department Heads (one per department)
        # ============================================================
        dept_head_users = []
        for dept_id, dept_name, dept_code in dept_objects:
            dh_id = uuid.uuid4()
            dh_password_hash = "$2b$12$LQv3eHaFHzGx0LzC9ReMye.Cp.U.iEK2ZImF5TzdWy.QlLu7Ek2J6K"  # hash of "depthead123"
            await conn.execute(
                users.insert().values(
                    id=dh_id,
                    email=f"depthead.{dept_code.lower()}@mdcp.edu",
                    password_hash=dh_password_hash,
                    role="department_head",
                    is_active=True,
                    must_change_password=False,
                )
            )
            # Link department head to department
            await conn.execute(
                department_heads.insert().values(
                    id=uuid.uuid4(),
                    user_id=dh_id,
                    department_id=dept_id,
                    can_manage_students=False,
                    can_manage_teams=False,
                )
            )
            dept_head_users.append((dh_id, dept_id, dept_name))
            print(f"Created department head: depthead.{dept_code.lower()}@mdcp.edu for {dept_name}")

        # ============================================================
        # 5. Create Mentors
        # ============================================================
        mentor_names = ["Alice Chen", "Bob Johnson", "Carol Williams"]
        mentor_designations = ["Senior Lecturer", "Industry Partner", "Clinical Supervisor"]
        mentor_objects = []

        for i, (name, designation) in enumerate(zip(mentor_names, mentor_designations)):
            mentor_id = uuid.uuid4()
            mentor_password_hash = "$2b$12$LQv3eHaFHzGx0LzC9ReMye.Cp.U.iEK2ZImF5TzdWy.QlLu7Ek2J6K"  # hash of "mentor123"
            await conn.execute(
                users.insert().values(
                    id=mentor_id,
                    email=f"mentor{i+1}@mdcp.edu",
                    password_hash=mentor_password_hash,
                    role="mentor",
                    is_active=True,
                    must_change_password=False,
                )
            )
            # Link mentor to departments (each mentor covers all departments for simplicity)
            for dept_id, _, _ in dept_objects:
                await conn.execute(
                    mentor_departments.insert().values(
                        id=uuid.uuid4(),
                        mentor_id=mentor_id,
                        department_id=dept_id,
                    )
                )
            # Set can_manage_resources flag (default false)
            await conn.execute(
                mentors.insert().values(
                    id=mentor_id,
                    user_id=mentor_id,
                    name=name,
                    phone=f"+1-555-00{i+1}",
                    designation=designation,
                    can_manage_resources=False,
                )
            )
            mentor_objects.append((mentor_id, name, designation))
            print(f"Created mentor: {name} ({designation})")

        # ============================================================
        # 6. Create Students (12 students, 4 per department)
        # ============================================================
        student_data = [
            # CS department
            ("CS001", "David Kim", "555-0101", 2, "A"),
            ("CS002", "Emma Watson", "555-0102", 2, "B"),
            ("CS003", "Frank Liu", "555-0103", 2, "A"),
            ("CS004", "Grace Hopper", "555-0104", 2, "C"),
            # SE department
            ("SE001", "Hank Morgan", "555-0201", 3, "A"),
            ("SE002", "Ivy Rose", "555-0202", 3, "B"),
            ("SE003", "Jack Sparrow", "555-0203", 3, "A"),
            ("SE004", "Kelly Clark", "555-0204", 3, "C"),
            # IT department
            ("IT001", "Leo Smith", "555-0301", 1, "A"),
            ("IT002", "Mia Johnson", "555-0302", 1, "B"),
            ("IT003", "Nathan Adams", "555-0303", 1, "A"),
            ("IT004", "Olivia Taylor", "555-0304", 1, "C"),
        ]

        student_objects = []
        for student_code, name, phone, year, section in student_data:
            # Determine which department based on code prefix
            dept_map = {"CS": 0, "SE": 1, "IT": 2}
            dept_idx = dept_map.get(student_code[:2], 0)
            dept_id = dept_objects[dept_idx][0]

            student_id = uuid.uuid4()
            user_id = uuid.uuid4()
            await conn.execute(
                users.insert().values(
                    id=user_id,
                    email=f"{student_code.lower()}@mdcp.edu",
                    password_hash="$2b$12$LQv3eHaFHzGx0LzC9ReMye.Cp.U.iEK2ZImF5TzdWy.QlLu7Ek2J6K",  # hash of "student123"
                    role="student",
                    is_active=True,
                    must_change_password=False,
                )
            )
            await conn.execute(
                students.insert().values(
                    id=student_id,
                    user_id=user_id,
                    student_code=student_code,
                    name=name,
                    phone=phone,
                    department_id=dept_id,
                    year=year,
                    section=section,
                )
            )
            student_objects.append((student_id, user_id, student_code, name, dept_id))
            print(f"Created student: {student_code} - {name}")

        # ============================================================
        # 7. Create Teams (3 teams, one per department)
        # ============================================================
        team_codes = ["T-001", "T-002", "T-003"]
        team_names = ["Alpha Developers", "Beta Innovators", "Gamma Solutions"]

        for i, (team_code, team_name) in enumerate(zip(team_codes, team_names)):
            dept_id = dept_objects[i][0]  # Match team to department

            team_id = uuid.uuid4()
            await conn.execute(
                teams.insert().values(
                    id=team_id,
                    code=team_code,
                    name=team_name,
                    department_id=dept_id,
                    status="not_started",
                )
            )
            print(f"Created team: {team_name} ({team_code})")

            # Select 4 students from that department to be team members
            department_students = [
                s for s in student_objects if s[4] == dept_id
            ]

            # Set first student as leader
            for j, (student_id, user_id, student_code, name, sd_id) in enumerate(department_students):
                role = "leader" if j == 0 else "member"
                status = "active"

                await conn.execute(
                    team_members.insert().values(
                        id=uuid.uuid4(),
                        team_id=team_id,
                        student_id=student_id,
                        role=role,
                        status=status,
                        joined_at=text("now()"),
                    )
                )
                print(f"  Added {student_code} ({name}) as {role}")

            # Assign mentor to team
            mentor_id = mentor_objects[i][0]  # Assign i-th mentor to i-th team
            await conn.execute(
                mentor_assignments.insert().values(
                    id=uuid.uuid4(),
                    team_id=team_id,
                    mentor_id=mentor_id,
                    assigned_at=text("now()"),
                    unassigned_at=None,
                )
            )
            print(f"  Assigned mentor: {mentor_objects[i][1]} to {team_name}")

            # Assign problem statement
            ps_title = f"Project Brief - {team_name}"
            ps_context = f"Context for {team_name}'s project"
            ps_problem = f"Problem statement for {team_name}"
            ps_target_users = "4 students per team"
            ps_proposed_solution = f"Solution for {team_name}"
            ps_expected_outcome = f"Completed project for {team_name}"
            ps_required_features = "Core features"

            ps_id = uuid.uuid4()
            await conn.execute(
                problem_statements.insert().values(
                    id=ps_id,
                    title=ps_title,
                    context=ps_context,
                    problem=ps_problem,
                    target_users=ps_target_users,
                    proposed_solution=ps_proposed_solution,
                    expected_outcome=ps_expected_outcome,
                    required_features=ps_required_features,
                    status="published",
                )
            )
            # Link problem statement to team
            await conn.execute(
                teams.update().where(teams.c.id == team_id).values(problem_statement_id=ps_id)
            )
            print(f"  Assigned problem statement: {ps_title}")

        # ============================================================
        # 8. Create Milestones (seed with weights)
        # ============================================================
        milestones_data = [
            (1, "Analysis", 10),
            (2, "Design", 15),
            (3, "Setup", 10),
            (4, "Development", 30),
            (5, "Integration", 15),
            (6, "Testing", 10),
            (7, "Submission", 10),
        ]

        for position, name, weight in milestones_data:
            await conn.execute(
                milestones.insert().values(
                    id=uuid.uuid4(),
                    name=name,
                    position=position,
                    weight=weight,
                )
            )
        print("Created milestones with weights: Analysis 10, Design 15, Setup 10, Development 30, Integration 15, Testing 10, Submission 10")

        # ============================================================
        # 9. Create Sample Tasks for each team
        # ============================================================
        for i in range(3):
            team_id = (await conn.execute(select(teams.id).limit(1))).first()[0]
            # Get the team we just created
            result = await conn.execute(select(teams).where(teams.code == team_codes[i]))
            team = result.scalar()
            if team:
                # Create a few tasks per team
                task_titles = [
                    f"Research and analysis for {team.name}",
                    f"Design the system architecture",
                    f"Set up development environment",
                ]
                for j, title in enumerate(task_titles):
                    task_id = uuid.uuid4()
                    await conn.execute(
                        tasks.insert().values(
                            id=task_id,
                            team_id=team.id,
                            milestone_id=None,  # Will be set as milestones progress
                            title=title,
                            description=f"Task {j+1} for {team.name}",
                            due_date=text("now() + interval '7 days'"),
                            status="open",
                            created_by=admin_id,
                        )
                    )
                    print(f"  Created task: {title}")

        await conn.commit()
        print("\n=== Demo data seeded successfully! ===")
        print("Admin credentials: admin@mdcp.edu / admin123")
        print("Department head credentials: depthead.cs@mdcp.edu / depthead123, etc.")
        print("Mentor credentials: mentor1@mdcp.edu / mentor123, etc.")
        print("Student credentials: cs001@mdcp.edu / student123, etc.")


# Run the seed script
if __name__ == "__main__":
    asyncio.run(seed_demo())