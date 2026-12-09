"""One-off cleanup of the demo seed rows that leaked into production Neon.

Background: ``app.store.DataStore.reset()`` used to load a full demo dataset
(Aarav Sharma, NammaTransit, ...) on every startup, and the old startup
path saved that seed into Neon merged with the college CSV import. The CSV
import replaces departments / mentors / students / teams / problems /
tasks / tickets / users, but it does NOT touch resources, announcements,
notifications or audit logs — so the demo rows in those collections are
still in the live database and the (now demo-free) frontend faithfully
renders them. The seed itself is gone from the app now (see
``scripts/seed_demo.py`` — dev/tests only); this module removes the rows
it left behind.

Safety rules (the CSV import reuses ids like ``T-104`` and ``MNT-001`` for
real rows, so id-only matching would delete real college data):
- resources / announcements / notifications: matched by id ONLY, because
  real rows in these collections get ``next_id()`` ids (``RES-5-ab12``,
  ``ANN-5-ab12``, ``N-5-ab12``) and the CSV import never writes here, so
  ``RES-01..04`` / ``ANN-01/02`` / ``N1-N3`` can only be demo rows.
- students / teams / tasks / tickets / mentors / problems / users:
  deleted ONLY when BOTH id AND name/title match the demo seed exactly.
  (An earlier version also deleted any user on the ``@rvce.edu.in``
  domain; that rule is gone — the demo seed uses the real college
  domain, so it cannot distinguish demo from real, and every demo user
  is already covered by the id+name rule.)
- audit_logs: deleted ONLY when the whole entry matches one of the three
  seed entries exactly (actor, action, entity AND summary). Actor-name
  or id-substring matching is gone: it deleted real audit trails (a
  sign-in by a same-named real user, a comment merely mentioning a
  reused demo task id) and even the purge's own entry on a repeat run.
- NEVER touched: milestones, settings, departments, uploads,
  import_batches, revoked tokens.

The fingerprints below mirror ``scripts/seed_demo.py`` by design: the
purge must keep working after the seed is gone from the app.
"""
from __future__ import annotations

from typing import Any

# Id-only collections (see module docstring for why id-only is safe here).
DEMO_RESOURCE_IDS = {"RES-01", "RES-02", "RES-03", "RES-04"}
DEMO_ANNOUNCEMENT_IDS = {"ANN-01", "ANN-02"}
DEMO_NOTIFICATION_IDS = {"N1", "N2", "N3"}

# Id AND name/title must match exactly for these collections.
DEMO_STUDENTS = {
    "1RV23CS014": "Aarav Sharma",
    "1RV23CS029": "Diya Nair",
    "1RV23CS041": "Rohan Kulkarni",
    "1RV23CS058": "Ananya Iyer",
    "1RV23CS072": "Karthik Reddy",
    "1RV23CS084": "Sneha Deshmukh",
    "1RV23IT019": "Vivaan Mehta",
    "1RV23EC033": "Ishita Verma",
    "1RV23AD011": "Pranav Bhat",
    "1RV23CS091": "Meera Krishnan",
}
DEMO_TEAMS = {
    "T-104": "NammaTransit",
    "T-108": "BeaconMark",
    "T-202": "AnnapoornaZero",
    "T-305": "LabVault",
}
DEMO_TASKS = {
    "TSK-401": "Implement live WebSocket bus location stream",
    "TSK-402": "Offline GTFS stop cache with SQLite",
    "TSK-403": "Design commuter route alert UI cards",
    "TSK-404": "BLE permission flow for Android 13/14",
}
DEMO_TICKETS = {
    "TCK-211": "Google Maps API key quota exceeded on staging APK",
    "TCK-209": "Firebase push notification token refresh failing",
    "TCK-204": "Need department BLE hardware beacons for testing",
    "TCK-198": "Release keystore signing guidance",
}
DEMO_MENTORS = {
    "MNT-014": "Prof. Vikramaditya Rao",
    "MNT-019": "Dr. Kavitha Subramanian",
    "MNT-022": "Prof. Siddharth Joshi",
    "MNT-031": "Dr. Priya Nair",
}
DEMO_PROBLEMS = {
    "PS-01": "CampusBus Live GPS Tracker",
    "PS-02": "Smart Attendance via BLE Beacon",
    "PS-03": "Hostel Mess Feedback & Waste Tracker",
    "PS-04": "Lab Equipment & Component Booking",
}
DEMO_USERS = {
    "1RV23CS014": "Aarav Sharma",
    "1RV23CS099": "Kavya Menon",
    "MNT-014": "Prof. Vikramaditya Rao",
    "MNT-022": "Prof. Siddharth Joshi",
    "ADM-001": "Dr. Rajeshwari Deshmukh",
    "HOD-CSE": "Dr. Meenakshi Sundaram",
}
# The three audit-log entries the demo seed writes (scripts/seed_demo.py),
# as exact (actor, action, entity, summary) fingerprints. Only an entry
# matching one of these whole tuples is a demo entry: matching on actor
# name alone deleted real audit trails (a sign-in by a same-named real
# user), matching on a demo id in entity/summary deleted real entries
# merely mentioning a reused id, and the purge's own entry (actor = the
# calling admin's name) was deleted by a repeat run. A real entry would
# have to reproduce a seed entry verbatim to be caught.
DEMO_AUDIT_ENTRIES = {
    ("Dr. Rajeshwari Deshmukh", "update_weights", "Milestones", "Updated M1:15%, M2:25%, M3:30%, M4:30%"),
    ("Prof. Vikramaditya Rao", "escalate_ticket", "TCK-204", "Escalated hardware request to HOD CSE"),
    ("Aarav Sharma", "submit_deliverable", "T-104", "Uploaded staging APK & docs link"),
}

# Collections the purge reports on, in order.
_PURGE_COLLECTIONS = (
    "resources",
    "announcements",
    "notifications",
    "audit_logs",
    "students",
    "teams",
    "tasks",
    "tickets",
    "mentors",
    "problems",
    "users",
)


def _is_demo_audit_entry(entry: dict[str, Any]) -> bool:
    return (
        entry.get("actor"),
        entry.get("action"),
        entry.get("entity"),
        entry.get("summary"),
    ) in DEMO_AUDIT_ENTRIES


def purge_demo_data(store: Any, actor: str = "System") -> dict[str, Any]:
    """Delete exactly the known demo-seed rows from ``store`` and save.

    Idempotent: a second run deletes nothing. Returns a per-collection
    report ``{"deleted": {collection: {"count": n, "ids": [...]}},
    "total_deleted": n}``. Milestones, settings and departments are
    never touched. The purge itself is recorded as one audit-log entry
    (added after the demo entries are removed, so it is not itself
    purged in this run).
    """
    deleted: dict[str, dict[str, Any]] = {}

    def _drop(collection: str, items: list[dict[str, Any]], keep) -> list[dict[str, Any]]:
        kept, removed = [], []
        for item in items:
            (kept if keep(item) else removed).append(item)
        deleted[collection] = {
            "count": len(removed),
            "ids": [str(item.get("id", item.get("entity", "?"))) for item in removed],
        }
        return kept

    store.resources = _drop("resources", store.resources, lambda r: r.get("id") not in DEMO_RESOURCE_IDS)
    store.announcements = _drop(
        "announcements", store.announcements, lambda a: a.get("id") not in DEMO_ANNOUNCEMENT_IDS
    )
    store.notifications = _drop(
        "notifications", store.notifications, lambda n: n.get("id") not in DEMO_NOTIFICATION_IDS
    )
    kept_logs, removed_logs = [], []
    for entry in store.audit_logs:
        (kept_logs if not _is_demo_audit_entry(entry) else removed_logs).append(entry)
    store.audit_logs = kept_logs
    deleted["audit_logs"] = {
        "count": len(removed_logs),
        "ids": [f"{e.get('actor', '?')} · {e.get('action', '?')} · {e.get('entity', '?')}" for e in removed_logs],
    }
    store.students = _drop(
        "students", store.students, lambda s: DEMO_STUDENTS.get(s.get("id")) != s.get("name")
    )
    store.teams = _drop("teams", store.teams, lambda t: DEMO_TEAMS.get(t.get("id")) != t.get("name"))
    store.tasks = _drop("tasks", store.tasks, lambda t: DEMO_TASKS.get(t.get("id")) != t.get("title"))
    store.tickets = _drop(
        "tickets", store.tickets, lambda t: DEMO_TICKETS.get(t.get("id")) != t.get("title")
    )
    store.mentors = _drop(
        "mentors", store.mentors, lambda m: DEMO_MENTORS.get(m.get("id")) != m.get("name")
    )
    store.problems = _drop(
        "problems", store.problems, lambda p: DEMO_PROBLEMS.get(p.get("id")) != p.get("title")
    )

    # Users: id AND name must match the demo seed exactly. (No email-domain
    # rule: the demo seed uses the real college domain, so a domain rule
    # cannot distinguish demo from real — and every demo user is already
    # covered by the id+name rule.)
    removed_users = [
        u for u in store.users_by_id.values() if DEMO_USERS.get(u.get("id")) == u.get("name")
    ]
    removed_user_ids = {u["id"] for u in removed_users}
    store.users_by_id = {uid: u for uid, u in store.users_by_id.items() if uid not in removed_user_ids}
    store.users_by_email = {
        email: u for email, u in store.users_by_email.items() if u.get("id") not in removed_user_ids
    }
    deleted["users"] = {"count": len(removed_users), "ids": sorted(removed_user_ids)}

    total = sum(info["count"] for info in deleted.values())
    # Report collections in a stable order, including zero counts.
    report = {"deleted": {name: deleted[name] for name in _PURGE_COLLECTIONS}, "total_deleted": total}
    store.log_audit(actor, "purge_demo_data", "All", f"Purged {total} demo-seed rows from the store")
    store.save_to_db()
    return report
