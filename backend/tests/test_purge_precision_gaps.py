"""Purge precision (tests workstream, task 3 — gaps found, FIXED in
integration 2026-12-09).

These tests PROVED the purge deleted real rows in three cases (audit
entries matched on actor name, users matched on email domain, audit
entries matched on demo ids in entity/summary). The fix in
``app/demo_purge.py``: audit entries match only whole-entry
(actor, action, entity, summary) fingerprints of the three seed
entries, and users match only on id+name (the @rvce.edu.in domain
rule is gone). The xfail markers were removed when the fix landed;
these are now plain passing regression tests.

Gap 1 — audit entries matched on actor name: a real audit entry whose
actor happens to share a demo seed name (``Aarav Sharma`` etc.) is
deleted, even though it describes real activity.

Gap 2 — users matched on email domain: ANY user whose email ends in
``@rvce.edu.in`` is deleted, including a real college user who was
never part of the demo seed. (The demo seed uses the real college
domain, so this rule cannot distinguish demo from real.)

Gap 3 — audit entries matched on demo ids in entity/summary: a real
audit entry that merely mentions a demo task/ticket id (e.g. a real
comment on ``TSK-401`` after the id was reused) is deleted.
"""
from __future__ import annotations

from app.security import hash_password
from app.store import store
from tests.conftest import admin_headers


def test_purge_keeps_real_audit_entry_with_demo_actor_name(client):
    store.audit_logs.append(
        {"at": "2026-12-09 10:00", "actor": "Aarav Sharma", "action": "login", "entity": "1RV23CS014", "summary": "Real student signed in"}
    )
    resp = client.post("/api/v1/admin/purge-demo-data", headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    actors = [(e["actor"], e["action"]) for e in store.audit_logs]
    assert ("Aarav Sharma", "login") in actors, f"real audit entry deleted; remaining: {actors}"


def test_purge_keeps_real_user_with_demo_domain_email(client):
    real = {
        "id": "1RV26CS500",
        "name": "Real Fresher",
        "email": "real.fresher@rvce.edu.in",
        "role": "student",
        "dept": "CSE",
        "must_change_password": False,
        "is_active": True,
        "password_hash": hash_password("RealFresher@123"),
    }
    store.users_by_id[real["id"]] = real
    store.users_by_email[real["email"]] = real
    resp = client.post("/api/v1/admin/purge-demo-data", headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    assert "1RV26CS500" in store.users_by_id, "real @rvce.edu.in user was deleted by the purge"


def test_purge_keeps_real_audit_entry_mentioning_demo_task_id(client):
    store.audit_logs.append(
        {"at": "2026-12-09 10:00", "actor": "Real Admin", "action": "comment", "entity": "TSK-401", "summary": "Real mentor commented on TSK-401"}
    )
    resp = client.post("/api/v1/admin/purge-demo-data", headers=admin_headers(client))
    assert resp.status_code == 200, resp.text
    assert any(
        e["action"] == "comment" and e["entity"] == "TSK-401" for e in store.audit_logs
    ), f"real audit entry mentioning TSK-401 deleted; remaining: {store.audit_logs}"
