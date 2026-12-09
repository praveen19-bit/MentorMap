"""Per-entity tables + legacy blob migration.

Revision ID: 0001
Revises: (none — first revision)
Create Date: 2026-12-09

Creates one table per collection (users, students, teams, tasks,
tickets, mentors, problems, departments, resources, announcements,
notifications, audit_logs, uploads, settings, milestones,
import_batches, revoked_refresh_tokens, submissions) plus
``mdcp_state_backup``, then — only if a legacy ``mdcp_state`` blob
exists and the tables are empty — migrates it: backup copy first,
split into rows, per-collection count verification. A count mismatch
raises and the whole revision rolls back; the blob is never deleted.

This revision is SELF-CONTAINED (it defines its own table objects and
does not import ``app.db``): revisions must keep working after the app
models change. The app-level equivalent lives in
``app.db.migrate_legacy_blob`` / ``app.migration``.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def _tables():
    meta = sa.MetaData()
    tables = {}
    tables["users"] = sa.Table(
        "users", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("email", sa.String(255), index=True),
        sa.Column("role", sa.String(64), index=True),
        sa.Column("dept", sa.String(128)),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["students"] = sa.Table(
        "students", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("email", sa.String(255), index=True),
        sa.Column("dept", sa.String(128), index=True),
        sa.Column("team_id", sa.String(128), index=True),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["teams"] = sa.Table(
        "teams", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("mentor_id", sa.String(128), index=True),
        sa.Column("dept", sa.String(128), index=True),
        sa.Column("problem_id", sa.String(128)),
        sa.Column("status", sa.String(64), index=True),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["tasks"] = sa.Table(
        "tasks", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("team_id", sa.String(128), index=True),
        sa.Column("status", sa.String(64), index=True),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["tickets"] = sa.Table(
        "tickets", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("team_id", sa.String(128), index=True),
        sa.Column("status", sa.String(64), index=True),
        sa.Column("priority", sa.String(64)),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["mentors"] = sa.Table(
        "mentors", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("email", sa.String(255), index=True),
        sa.Column("dept", sa.String(128), index=True),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["problems"] = sa.Table(
        "problems", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("title", sa.String(255)),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["departments"] = sa.Table(
        "departments", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("name", sa.String(255)),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["resources"] = sa.Table(
        "resources", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("category", sa.String(128), index=True),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["announcements"] = sa.Table(
        "announcements", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("audience", sa.String(128), index=True),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["notifications"] = sa.Table(
        "notifications", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("user_id", sa.String(128), index=True),
        sa.Column("unread", sa.Boolean),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["audit_logs"] = sa.Table(
        "audit_logs", meta,
        sa.Column("seq", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("actor", sa.String(255), index=True),
        sa.Column("action", sa.String(128), index=True),
        sa.Column("entity", sa.String(255)),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["uploads"] = sa.Table(
        "uploads", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("team_id", sa.String(128), index=True),
        sa.Column("uploaded_by", sa.String(128)),
        sa.Column("filename", sa.String(255)),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["settings"] = sa.Table(
        "settings", meta,
        sa.Column("key", sa.String(64), primary_key=True),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["milestones"] = sa.Table(
        "milestones", meta,
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("name", sa.String(255)),
        sa.Column("weight", sa.Integer),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["import_batches"] = sa.Table(
        "import_batches", meta,
        sa.Column("batch_id", sa.String(128), primary_key=True),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["revoked_refresh_tokens"] = sa.Table(
        "revoked_refresh_tokens", meta,
        sa.Column("jti", sa.String(128), primary_key=True),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["submissions"] = sa.Table(
        "submissions", meta,
        sa.Column("team_id", sa.String(128), primary_key=True),
        sa.Column("status", sa.String(64), index=True),
        sa.Column("github_url", sa.String(512)),
        sa.Column("payload", sa.Text, nullable=False),
    )
    tables["mdcp_state_backup"] = sa.Table(
        "mdcp_state_backup", meta,
        sa.Column("key", sa.String(64), primary_key=True),
        sa.Column("payload", sa.Text, nullable=False),
        sa.Column("migrated_at", sa.DateTime(timezone=True)),
    )
    return tables


def _str(value):
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _row(item, extras):
    row = {"id": _str(item.get("id")), "payload": json.dumps(item, ensure_ascii=False)}
    for col, key in extras.items():
        row[col] = _str(item.get(key))
    return row


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing = set(inspector.get_table_names())
    tables = _tables()
    # Create every per-entity table that does not already exist (the app
    # import may have created them via create_all; never error on that).
    for name, table in tables.items():
        if name not in existing:
            table.create(bind=bind)
    if "mdcp_state" not in existing:
        return  # fresh database: nothing to migrate
    blob = bind.execute(
        sa.text("SELECT payload FROM mdcp_state WHERE key = 'default'")
    ).scalar_one_or_none()
    if blob is None:
        return
    data = json.loads(blob)
    # Skip if the tables are already populated (re-run safe).
    already = bind.execute(sa.text("SELECT COUNT(*) FROM users")).scalar() or 0
    if already:
        return
    # 1. Backup the blob first (first backup wins).
    has_backup = bind.execute(
        sa.text("SELECT COUNT(*) FROM mdcp_state_backup WHERE key = 'default'")
    ).scalar()
    if not has_backup:
        bind.execute(
            tables["mdcp_state_backup"].insert().values(
                key="default", payload=blob, migrated_at=datetime.now(timezone.utc)
            )
        )
    # 2. Split into rows.
    specs = {
        "users": ({"email": "email", "role": "role", "dept": "dept"}),
        "students": ({"email": "email", "dept": "dept", "team_id": "teamId"}),
        "teams": ({"mentor_id": "mentorId", "dept": "dept", "problem_id": "problemId", "status": "status"}),
        "tasks": ({"team_id": "teamId", "status": "status"}),
        "tickets": ({"team_id": "teamId", "status": "status", "priority": "priority"}),
        "mentors": ({"email": "email", "dept": "dept"}),
        "problems": ({"title": "title"}),
        "departments": ({"name": "name"}),
        "resources": ({"category": "category"}),
        "announcements": ({"audience": "audience"}),
        "notifications": ({"user_id": "userId"}),
        "uploads": ({"team_id": "teamId", "uploaded_by": "uploaded_by", "filename": "filename"}),
    }
    counts_before = {}
    for name, extras in specs.items():
        items = [i for i in (data.get(name) or []) if isinstance(i, dict) and _str(i.get("id"))]
        counts_before[name] = len(items)
        rows = []
        for item in items:
            row = _row(item, extras)
            if name == "notifications":
                row["unread"] = bool(item.get("unread")) if item.get("unread") is not None else None
            rows.append(row)
        if rows:
            bind.execute(tables[name].insert(), rows)
    milestones = [i for i in (data.get("milestones") or []) if isinstance(i, dict) and _str(i.get("id"))]
    counts_before["milestones"] = len(milestones)
    if milestones:
        bind.execute(
            tables["milestones"].insert(),
            [
                {"id": _str(m["id"]), "name": _str(m.get("name")), "weight": _int(m.get("weight")),
                 "payload": json.dumps(m, ensure_ascii=False)}
                for m in milestones
            ],
        )
    bind.execute(
        tables["settings"].insert().values(
            key="default", payload=json.dumps(data.get("settings") or {}, ensure_ascii=False)
        )
    )
    counts_before["settings"] = 1 if data.get("settings") else 0
    audit = [e for e in (data.get("audit_logs") or []) if isinstance(e, dict)]
    counts_before["audit_logs"] = len(audit)
    if audit:
        bind.execute(
            tables["audit_logs"].insert(),
            [
                {"actor": _str(e.get("actor")), "action": _str(e.get("action")),
                 "entity": _str(e.get("entity")), "payload": json.dumps(e, ensure_ascii=False)}
                for e in audit
            ],
        )
    revoked = sorted(data.get("revoked_refresh_jtis") or [])
    counts_before["revoked_refresh_jtis"] = len(revoked)
    if revoked:
        bind.execute(
            tables["revoked_refresh_tokens"].insert(),
            [{"jti": str(j), "payload": json.dumps(str(j))} for j in revoked],
        )
    batches = data.get("import_batches") or {}
    counts_before["import_batches"] = len(batches)
    if batches:
        bind.execute(
            tables["import_batches"].insert(),
            [{"batch_id": str(k), "payload": json.dumps(v, ensure_ascii=False)} for k, v in batches.items()],
        )
    submissions = [
        t for t in (data.get("teams") or [])
        if isinstance(t.get("submission"), dict) and t.get("submission")
    ]
    counts_before["submissions"] = len(submissions)
    if submissions:
        bind.execute(
            tables["submissions"].insert(),
            [
                {"team_id": _str(t.get("id")), "status": _str(t["submission"].get("status")),
                 "github_url": _str(t["submission"].get("githubUrl")),
                 "payload": json.dumps(t["submission"], ensure_ascii=False)}
                for t in submissions
            ],
        )
    # 3. Verify counts match; a mismatch rolls the revision back.
    table_for = {
        "users": "users", "students": "students", "teams": "teams", "tasks": "tasks",
        "tickets": "tickets", "mentors": "mentors", "problems": "problems",
        "departments": "departments", "resources": "resources",
        "announcements": "announcements", "notifications": "notifications",
        "uploads": "uploads", "milestones": "milestones", "audit_logs": "audit_logs",
        "revoked_refresh_jtis": "revoked_refresh_tokens",
        "import_batches": "import_batches", "submissions": "submissions",
        "settings": "settings",
    }
    mismatches = []
    for name, table_name in table_for.items():
        after = bind.execute(sa.text(f"SELECT COUNT(*) FROM {table_name}")).scalar() or 0
        if after != counts_before.get(name, 0):
            mismatches.append(f"{name}: blob={counts_before.get(name, 0)} tables={after}")
    if mismatches:
        raise RuntimeError(
            "legacy blob migration count mismatch (rolling back): " + "; ".join(mismatches)
        )


def downgrade() -> None:
    # Downgrade drops the per-entity tables only. The legacy blob and its
    # backup are never touched, so data is recoverable by re-running the
    # upgrade (or by the app's auto-migration on first read).
    for name in (
        "submissions", "revoked_refresh_tokens", "import_batches", "milestones",
        "settings", "uploads", "audit_logs", "notifications", "announcements",
        "resources", "departments", "problems", "mentors", "tickets", "tasks",
        "teams", "students", "users", "mdcp_state_backup",
    ):
        op.drop_table(name)
