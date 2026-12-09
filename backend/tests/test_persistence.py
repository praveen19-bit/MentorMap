"""Persistence tests (audit §1.1, §4.5, §4.13, P0-3/P0-9).

The re-seed bug: ``load_from_db()`` used to re-run the CSV import on every
restart (its "needs seed" check never matched), wiping tasks/tickets. The
gate is now "no saved row at all" — a reload must preserve everything.
"""
from __future__ import annotations

import app.store as store_module
from app.store import AUDIT_LOG_MAX_ENTRIES, store


def test_reload_does_not_wipe_tasks_or_tickets(fresh_datastore):
    """Seed a store, save it, reload it: tasks/tickets survive (audit §1.1)."""
    marker_task = {
        "id": "TSK-TEST",
        "teamId": "T-104",
        "title": "Marker task that must survive a restart",
        "due": "2026-12-31",
        "status": "In progress",
        "progress": 10,
        "assignees": ["1RV23CS014"],
        "evidence": "",
        "comments": [],
        "history": [],
    }
    marker_ticket = {
        "id": "TCK-TEST",
        "teamId": "T-104",
        "title": "Marker ticket that must survive a restart",
        "category": "Test",
        "priority": "Low",
        "status": "Open",
        "createdBy": "Test",
        "assignedTo": "Nobody",
        "image": "",
        "desc": "",
        "timeline": [],
    }
    store.tasks.insert(0, marker_task)
    store.tickets.insert(0, marker_ticket)
    admin_hash_before = store.users_by_id["ADM-001"]["password_hash"]
    store.save_to_db()

    reloaded = fresh_datastore()  # simulates an app restart
    assert reloaded.get_task("TSK-TEST") is not None
    assert reloaded.get_task("TSK-TEST")["title"].startswith("Marker task")
    assert reloaded.get_ticket("TCK-TEST") is not None
    # The demo seed's tasks/tickets survive too, and users are not reset.
    assert reloaded.get_task("TSK-401") is not None
    assert reloaded.get_ticket("TCK-211") is not None
    assert reloaded.users_by_id["ADM-001"]["password_hash"] == admin_hash_before

    # A second reload is stable as well.
    assert fresh_datastore().get_task("TSK-TEST") is not None


def test_audit_log_is_capped_at_500():
    for i in range(AUDIT_LOG_MAX_ENTRIES + 100):
        store.log_audit("Test", "test_action", "T-104", f"entry {i}")
    assert len(store.audit_logs) == AUDIT_LOG_MAX_ENTRIES
    assert store.audit_logs[0]["summary"] == f"entry {AUDIT_LOG_MAX_ENTRIES + 99}"
    assert all(e["summary"] != "entry 0" for e in store.audit_logs)


def test_save_partial_skips_unchanged_write(monkeypatch):
    """save_partial()/save_to_db() must not rewrite the blob when nothing
    changed (persistence optimisation; persist_mutations relies on it)."""
    store.save_to_db()  # make sure the current state is persisted first
    calls: list[int] = []
    monkeypatch.setattr(
        store_module, "save_state", lambda *args, **kwargs: calls.append(1)
    )
    assert store.save_partial() is False
    assert calls == []
    store.tasks.append(
        {
            "id": "TSK-CHANGED",
            "teamId": "T-104",
            "title": "changed",
            "due": "2026-12-31",
            "status": "In progress",
            "progress": 0,
            "assignees": [],
            "evidence": "",
            "comments": [],
            "history": [],
        }
    )
    assert store.save_partial() is True
    assert len(calls) == 1
    # And a second call with no further change skips again.
    assert store.save_partial() is False
    assert len(calls) == 1
