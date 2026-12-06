"""MDCP SQLAlchemy models.

Database schema following AGENTS.md and ERD.md specifications.
PostgreSQL-compatible, UUID primary keys, timestamps in UTC.
"""from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    UUID,
    Boolean,
    Column,
    DateTime,
    Integer,
    String,
    Text,
    Table,
    UniqueConstraint,
    CheckConstraint,
)
from sqlalchemy.sql import functions as sql_functions

from .base import Base


# ============================================================
# Association tables (many-to-many relationships)
# ============================================================

# mentor_departments: links mentors to departments
mentor_departments = Table(
    "mentor_departments",
    Base.metadata,
    Column("id", UUID(as_uuid=True), primary_key=True, default=uuid.uuid4),
    Column("mentor_id", UUID(as_uuid=True), nullable=False),
    Column("department_id", UUID(as_uuid=True), nullable=False),
    Column("created_at", DateTime(timezone=True), default=datetime.now(timezone.utc)),
    UniqueConstraint("mentor_id", "department_id", name="uq_mentor_dept"),
)

# team_members: links teams and students
team_members = Table(
    "team_members",
    Base.metadata,
    Column("id", UUID(as_uuid=True), primary_key=True, default=uuid.uuid4),
    Column("team_id", UUID(as_uuid=True), nullable=False),
    Column("student_id", UUID(as_uuid=True), nullable=False),
    Column("role", String(20), nullable=False, default="member"),
    Column("status", String(20), nullable=False, default="active"),
    Column("joined_at", DateTime(timezone=True), default=datetime.now(timezone.utc)),
    Column("left_at", DateTime(timezone=True)),
    UniqueConstraint("team_id", "student_id", name="uq_team_student"),
    CheckConstraint("role IN ('leader', 'member')", name="chk_team_member_role"),
    CheckConstraint("status IN ('active', 'left')", name="chk_team_member_status"),
)

# task_assignees: links tasks and students (one task can have several assignees)
task_assignees = Table(
    "task_assignees",
    Base.metadata,
    Column("id", UUID(as_uuid=True), primary_key=True, default=uuid.uuid4),
    Column("task_id", UUID(as_uuid=True), nullable=False),
    Column("student_id", UUID(as_uuid=True), nullable=False),
    Column("assigned_at", DateTime(timezone=True), default=datetime.now(timezone.utc)),
    UniqueConstraint("task_id", "student_id", name="uq_task_assignee"),
)

# ============================================================
# Core models
# ============================================================


class Users(Base):
    """User account model."""
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(50), nullable=False)
    is_active = Column(Boolean, default=True)
    must_change_password = Column(Boolean, default=False)
    last_login_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))
    updated_at = Column(
        DateTime(timezone=True),
        default=datetime.now(timezone.utc),
        onupdate=datetime.now(timezone.utc),
    )


class RefreshTokens(Base):
    """Refresh token model with rotation."""
    __tablename__ = "refresh_tokens"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), nullable=False)
    token_hash = Column(String(255), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))


class Departments(Base):
    """Department model."""
    __tablename__ = "departments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(255), nullable=False, unique=True)
    code = Column(String(50), nullable=False, unique=True)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))
    updated_at = Column(
        DateTime(timezone=True),
        default=datetime.now(timezone.utc),
        onupdate=datetime.now(timezone.utc),
    )


class DepartmentHeads(Base):
    """Department head linking users to departments."""
    __tablename__ = "department_heads"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), nullable=False)
    department_id = Column(UUID(as_uuid=True), nullable=False)
    can_manage_students = Column(Boolean, default=False)
    can_manage_teams = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("user_id", "department_id", name="uq_user_dept"),
    )


class Students(Base):
    """Student model."""
    __tablename__ = "students"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), nullable=False)
    student_code = Column(String(50), unique=True, nullable=False)
    name = Column(String(255), nullable=False)
    phone = Column(String(50))
    department_id = Column(UUID(as_uuid=True), nullable=True)
    year = Column(Integer, nullable=False)
    section = Column(String(10))
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))
    updated_at = Column(
        DateTime(timezone=True),
        default=datetime.now(timezone.utc),
        onupdate=datetime.now(timezone.utc),
    )

    __table_args__ = (
        CheckConstraint("year > 0 AND year <= 6", name="chk_student_year"),
    )


class Mentors(Base):
    """Mentor model."""
    __tablename__ = "mentors"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), nullable=False)
    name = Column(String(255), nullable=False)
    phone = Column(String(50))
    designation = Column(String(255))
    can_manage_resources = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))
    updated_at = Column(
        DateTime(timezone=True),
        default=datetime.now(timezone.utc),
        onupdate=datetime.now(timezone.utc),
    )


class ProblemStatements(Base):
    """Problem statements model."""
    __tablename__ = "problem_statements"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title = Column(String(500), nullable=False)
    context = Column(Text)
    problem = Column(Text, nullable=False)
    target_users = Column(String(100), nullable=False)
    proposed_solution = Column(Text)
    expected_outcome = Column(Text, nullable=False)
    required_features = Column(Text)
    status = Column(String(20), default="draft")
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))
    updated_at = Column(
        DateTime(timezone=True),
        default=datetime.now(timezone.utc),
        onupdate=datetime.now(timezone.utc),
    )

    __table_args__ = (
        CheckConstraint(
            "status IN ('draft', 'published')", name="chk_ps_status"
        ),
    )


class Milestones(Base):
    """Milestones model with weighted progress."""
    __tablename__ = "milestones"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(100), nullable=False)
    position = Column(Integer, nullable=False)
    weight = Column(Integer, nullable=False)

    __table_args__ = (
        CheckConstraint("weight > 0 AND weight <= 100", name="chk_milestone_weight"),
        CheckConstraint("position > 0", name="chk_milestone_position"),
    )


class Teams(Base):
    """Teams model."""
    __tablename__ = "teams"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code = Column(String(20), unique=True, nullable=False)  # e.g., T-001
    name = Column(String(255), nullable=False)
    department_id = Column(UUID(as_uuid=True), nullable=True)
    status = Column(
        String(20),
        nullable=False,
        default="not_started",
    )
    problem_statement_id = Column(UUID(as_uuid=True), nullable=True)
    github_url = Column(
        String(500),
        CheckConstraint(
            "github_url ~ '^https://github.com/[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+$'",
            name="chk_github_url",
        ),
        nullable=True,
    )
    whatsapp_url = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))
    updated_at = Column(
        DateTime(timezone=True),
        default=datetime.now(timezone.utc),
        onupdate=datetime.now(timezone.utc),
    )

    __table_args__ = (
        CheckConstraint(
            "status IN ('not_started', 'active', 'at_risk', 'completed')",
            name="chk_team_status",
        ),
    )


class Milestones(Base):
    """Milestones model with weighted progress."""
    __tablename__ = "milestones"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name = Column(String(100), nullable=False)
    position = Column(Integer, nullable=False)
    weight = Column(Integer, nullable=False)

    __table_args__ = (
        CheckConstraint(
            "weight > 0 AND weight <= 100", name="chk_milestone_weight"
        ),
        CheckConstraint("position > 0", name="chk_milestone_position"),
    )


class MilestoneReviews(Base):
    """Milestone reviews - APPEND-ONLY table."""
    __tablename__ = "milestone_reviews"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    team_id = Column(UUID(as_uuid=True), nullable=False)
    milestone_id = Column(UUID(as_uuid=True), nullable=False)
    reviewer_id = Column(UUID(as_uuid=True), nullable=False)
    decision = Column(
        String(30),
        nullable=False,
    )
    comment = Column(Text)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint(
            "decision IN ('approved', 'rejected', 'changes_requested')",
            name="chk_milestone_review_decision",
        ),
    )


class Tickets(Base):
    """Tickets model."""
    __tablename__ = "tickets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code = Column(String(20), unique=True, nullable=False)  # e.g., TK-0001
    team_id = Column(UUID(as_uuid=True), nullable=True)
    created_by = Column(UUID(as_uuid=True), nullable=False)
    category = Column(String(50), nullable=False)
    priority = Column(
        String(20),
        nullable=False,
    )
    title = Column(String(500), nullable=False)
    description = Column(Text)
    assignee_id = Column(UUID(as_uuid=True), nullable=True)
    status = Column(
        String(20),
        nullable=False,
        default="open",
    )
    resolution_note = Column(Text)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint(
            "priority IN ('low', 'medium', 'high', 'critical')",
            name="chk_ticket_priority",
        ),
        CheckConstraint(
            "status IN ('open', 'in_progress', 'escalated', 'resolved', 'closed')",
            name="chk_ticket_status",
        ),
    )


class TicketComments(Base):
    """Ticket comments - append-only."""
    __tablename__ = "ticket_comments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_id = Column(UUID(as_uuid=True), nullable=False)
    author_id = Column(UUID(as_uuid=True), nullable=False)
    body = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))


class TicketEvents(Base):
    """Ticket events - APPEND-ONLY table."""
    __tablename__ = "ticket_events"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_id = Column(UUID(as_uuid=True), nullable=False)
    actor_id = Column(UUID(as_uuid=True), nullable=False)
    event_type = Column(String(50), nullable=False)
    from_status = Column(String(20))
    to_status = Column(String(20), nullable=False)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint(
            "event_type IN (
                'status_change',
                'assign',
                'unassign',
                'escalate',
                'resolve',
                'close',
                'reopen'
            )",
            name="chk_event_type",
        ),
    )


class Attachments(Base):
    """Attachments - files in object storage."""
    __tablename__ = "attachments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    storage_key = Column(String(500), nullable=False)  # S3 key or path
    file_name = Column(String(255), nullable=False)
    mime_type = Column(String(100), nullable=False)
    size_bytes = Column(Integer, nullable=False, default=0)
    uploader_id = Column(UUID(as_uuid=True), nullable=True)
    linked_type = Column(String(50), nullable=False)  # e.g., 'ticket', 'submission'
    linked_id = Column(UUID(as_uuid=True), nullable=False)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint("size_bytes > 0", name="chk_attachment_size"),
    )


class Resources(Base):
    """Resources model."""
    __tablename__ = "resources"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title = Column(String(500), nullable=False)
    description = Column(Text)
    category = Column(String(100), nullable=False)
    learning_stage = Column(String(50), nullable=False)
    url = Column(String(500), nullable=True)  # nullable - external link
    attachment_id = Column(UUID(as_uuid=True), nullable=True)
    visibility = Column(
        String(50),
        default="department",
    )
    publisher_id = Column(UUID(as_uuid=True), nullable=False)
    is_published = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))
    updated_at = Column(
        DateTime(timezone=True),
        default=datetime.now(timezone.utc),
        onupdate=datetime.now(timezone.utc),
    )

    __table_args__ = (
        CheckConstraint(
            "visibility IN ('all', 'role', 'department')",
            name="chk_resource_visibility",
        ),
    )


class Announcements(Base):
    """Announcements model."""
    __tablename__ = "announcements"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title = Column(String(500), nullable=False)
    body = Column(Text, nullable=False)
    audience_type = Column(
        String(50),
        nullable=False,
    )
    audience_value = Column(String(255), nullable=True)  # role name or dept code
    publisher_id = Column(UUID(as_uuid=True), nullable=False)
    published_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint(
            "audience_type IN ('all', 'role', 'department')",
            name="chk_ann_audience_type",
        ),
    )


class Notifications(Base):
    """Notifications model."""
    __tablename__ = "notifications"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), nullable=False)
    type = Column(String(50), nullable=False)  # e.g., 'new_ticket', 'milestone_reviewed'
    message = Column(Text, nullable=False)
    link = Column(String(500), nullable=True)  # URL to related resource
    read_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))


class Submissions(Base):
    """Submissions model."""
    __tablename__ = "submissions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    team_id = Column(UUID(as_uuid=True), nullable=False)
    kind = Column(
        String(50),
        nullable=False,
    )  # repository, source, apk, aab, documentation, demo
    url_or_attachment = Column(String(500), nullable=False)
    version = Column(String(50), nullable=True)
    status = Column(
        String(20),
        default="missing",
    )
    submitted_by = Column(UUID(as_uuid=True), nullable=False)
    submitted_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))

    __table_args__ = (
        CheckConstraint(
            "kind IN ('repository', 'source', 'apk', 'aab', 'documentation', 'demo')",
            name="chk_submission_kind",
        ),
        CheckConstraint(
            "status IN ('missing', 'submitted', 'changes_requested', 'accepted', 'rejected')",
            name="chk_submission_status",
        ),
    )


class AuditLogs(Base):
    """Audit logs - written for important changes."""
    __tablename__ = "audit_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    actor_id = Column(UUID(as_uuid=True), nullable=True)
    action = Column(String(100), nullable=False)
    entity_type = Column(String(50), nullable=False)
    entity_id = Column(UUID(as_uuid=True), nullable=True)
    summary = Column(Text, nullable=False)  # JSON summary
    created_at = Column(DateTime(timezone=True), default=datetime.now(timezone.utc))


class Settings(Base):
    """Settings key-value store."""
    __tablename__ = "settings"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    key = Column(String(50), unique=True, nullable=False)
    value = Column(Text, nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        default=datetime.now(timezone.utc),
        onupdate=datetime.now(timezone.utc),
    )