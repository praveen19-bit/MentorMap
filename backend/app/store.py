"""Persistent data store for MDCP backed by SQLAlchemy (SQLite locally, PostgreSQL in production)."""
from __future__ import annotations

import hashlib
import json
import os
import secrets
import threading
from datetime import date, datetime, timezone
from typing import Any, Iterable, Optional

from .config import settings
from .db import load_state, save_state

# Audit-log retention: the log lives inside the single JSON blob, so an
# unbounded log grows every persisted row. Cap at 500 entries (newest kept).
AUDIT_LOG_MAX_ENTRIES = 500


def _seed_hash(password: str) -> str:
    salt = os.urandom(16).hex()
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000).hex()
    return f"{salt}${dk}"


def next_id(prefix: str, existing_ids: Iterable[str]) -> str:
    """Generate a unique ID: ``<prefix>-<counter>-<4 hex chars>``.

    The counter starts above the current collection size and the short
    random suffix makes collisions (e.g. after a reset, or two concurrent
    creates) near-impossible; the loop guarantees uniqueness against
    ``existing_ids``. Existing IDs are never changed.
    """
    existing = set(existing_ids)
    counter = len(existing) + 1
    while True:
        candidate = f"{prefix}-{counter}-{secrets.token_hex(2)}"
        if candidate not in existing:
            return candidate
        counter += 1


def paginate(items: list[dict[str, Any]], page: int = 1, page_size: int = 20) -> dict[str, Any]:
    """Slice ``items`` into the standard list shape.

    ``{items, total, page, page_size}`` — ``total`` is the filtered count
    before slicing, ``page_size`` is clamped to 1..100.
    """
    page = max(1, int(page or 1))
    page_size = min(100, max(1, int(page_size or 20)))
    total = len(items)
    start = (page - 1) * page_size
    return {"items": items[start : start + page_size], "total": total, "page": page, "page_size": page_size}


def apply_search(items: list[dict[str, Any]], q: str, fields: list[str]) -> list[dict[str, Any]]:
    """Case-insensitive substring search of ``q`` across ``fields``."""
    if not q or not q.strip():
        return items
    ql = q.strip().lower()
    return [it for it in items if ql in " ".join(str(it.get(f, "")) for f in fields).lower()]


class DataStore:
    """Thread-safe repository holding all MDCP entities and syncing to SQLAlchemy."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.reset(persist=False)
        self.load_from_db()

    def reset(self, persist: bool = True) -> None:
        # Hash of the last state written to the DB (see save_to_db); None
        # means "unknown — next save must write". Reset on every reset() so
        # a fresh in-memory seed is never mistaken for already-persisted.
        self._last_saved_hash: Optional[str] = None
        self.settings: dict[str, Any] = {
            "allowedTypes": "jpg,jpeg,png,pdf,xlsx,csv,apk,aab",
            "maxUploadMb": 10,
            "teamSize": 4,
            "allowSelfReg": False,
        }
        self.milestones: list[dict[str, Any]] = [
            {"id": "M1", "name": "Problem & Wireframes", "weight": 15},
            {"id": "M2", "name": "Core UI & Navigation", "weight": 25},
            {"id": "M3", "name": "Backend & APIs", "weight": 30},
            {"id": "M4", "name": "Testing, APK & Demo", "weight": 30},
        ]
        self.departments: list[dict[str, Any]] = [
            {"id": "CSE", "name": "Computer Science & Engg", "head": "Dr. Meenakshi Sundaram", "teams": 96, "students": 384},
            {"id": "IT", "name": "Information Technology", "head": "Dr. Arvind Kulkarni", "teams": 64, "students": 256},
            {"id": "ECE", "name": "Electronics & Comm", "head": "Prof. S. Balasubramanian", "teams": 56, "students": 224},
            {"id": "AIDS", "name": "AI & Data Science", "head": "Dr. Nandini Deshpande", "teams": 40, "students": 160},
        ]
        self.mentors: list[dict[str, Any]] = [
            {"id": "MNT-014", "name": "Prof. Vikramaditya Rao", "email": "vikram.rao@rvce.edu.in", "dept": "CSE", "assignedTeams": 4, "maxTeams": 5, "openTickets": 3},
            {"id": "MNT-019", "name": "Dr. Kavitha Subramanian", "email": "kavitha.s@rvce.edu.in", "dept": "CSE", "assignedTeams": 5, "maxTeams": 5, "openTickets": 2},
            {"id": "MNT-022", "name": "Prof. Siddharth Joshi", "email": "siddharth.j@rvce.edu.in", "dept": "IT", "assignedTeams": 3, "maxTeams": 5, "openTickets": 1},
            {"id": "MNT-031", "name": "Dr. Priya Nair", "email": "priya.nair@rvce.edu.in", "dept": "ECE", "assignedTeams": 4, "maxTeams": 5, "openTickets": 4},
        ]
        self.problems: list[dict[str, Any]] = [
            {"id": "PS-01", "title": "CampusBus Live GPS Tracker", "context": "1,200 day-scholars rely on 18 college buses across Bengaluru routes with no live ETA.", "problem": "Students miss buses or wait 30+ mins without route delay visibility.", "target": "Day-scholar students & transport office", "solution": "Driver location ping app + student live map with geofenced stop alerts.", "outcome": "Reduce missed-bus incidents by 60% and support offline stop schedules.", "features": "Live map, Route alerts, Driver check-in, SOS button"},
            {"id": "PS-02", "title": "Smart Attendance via BLE Beacon", "context": "Manual roll calls waste 8-10 minutes per 50-minute lecture.", "problem": "Proxy attendance and slow paper/ERP entry.", "target": "Faculty & 1,000+ UG students", "solution": "Classroom BLE beacon + mobile verification within 15m radius.", "outcome": "Sub-30-second attendance capture with automated CSV export.", "features": "BLE scan, Anti-proxy device bind, Faculty override, Timetable sync"},
            {"id": "PS-03", "title": "Hostel Mess Feedback & Waste Tracker", "context": "4 hostels serve 900+ students daily with recurring menu mismatches.", "problem": "High plate waste and delayed grievance resolution.", "target": "Hostel residents & mess committee", "solution": "Daily meal rating, opt-out meal toggle, and kitchen waste dashboard.", "outcome": "25% reduction in food waste within one semester.", "features": "QR meal opt-out, Photo feedback, Weekly analytics, Push reminders"},
            {"id": "PS-04", "title": "Lab Equipment & Component Booking", "context": "ECE/CSE hardware labs lend Raspberry Pi, oscilloscopes, and sensors.", "problem": "Lost inventory and overlapping bookings before mini-project reviews.", "target": "Lab instructors & project teams", "solution": "Barcode checkout app with due-date reminders and damage logs.", "outcome": "Zero unreturned kits at semester end.", "features": "QR checkout, Inventory search, Penalty alerts, Admin approval"},
        ]
        self.students: list[dict[str, Any]] = [
            {"id": "1RV23CS014", "name": "Aarav Sharma", "email": "aarav.sharma@rvce.edu.in", "phone": "+91 98450 11223", "dept": "CSE", "year": 3, "section": "A", "teamId": "T-104", "roleInTeam": "Leader", "github": "aarav-sharma-dev"},
            {"id": "1RV23CS029", "name": "Diya Nair", "email": "diya.nair@rvce.edu.in", "phone": "+91 98450 22334", "dept": "CSE", "year": 3, "section": "A", "teamId": "T-104", "roleInTeam": "Member", "github": "diya-nair"},
            {"id": "1RV23CS041", "name": "Rohan Kulkarni", "email": "rohan.k@rvce.edu.in", "phone": "+91 98450 33445", "dept": "CSE", "year": 3, "section": "A", "teamId": "T-104", "roleInTeam": "Member", "github": "rohank-mobile"},
            {"id": "1RV23CS058", "name": "Ananya Iyer", "email": "ananya.iyer@rvce.edu.in", "phone": "+91 98450 44556", "dept": "CSE", "year": 3, "section": "A", "teamId": "T-104", "roleInTeam": "Member", "github": "ananyaiyer"},
            {"id": "1RV23CS072", "name": "Karthik Reddy", "email": "karthik.r@rvce.edu.in", "phone": "+91 98450 55667", "dept": "CSE", "year": 3, "section": "B", "teamId": "T-108", "roleInTeam": "Leader", "github": "karthik-r"},
            {"id": "1RV23CS084", "name": "Sneha Deshmukh", "email": "sneha.d@rvce.edu.in", "phone": "+91 98450 66778", "dept": "CSE", "year": 3, "section": "B", "teamId": "T-108", "roleInTeam": "Member", "github": "sneha-d"},
            {"id": "1RV23IT019", "name": "Vivaan Mehta", "email": "vivaan.m@rvce.edu.in", "phone": "+91 98450 77889", "dept": "IT", "year": 2, "section": "A", "teamId": "T-202", "roleInTeam": "Leader", "github": "vivaanm"},
            {"id": "1RV23EC033", "name": "Ishita Verma", "email": "ishita.v@rvce.edu.in", "phone": "+91 98450 88990", "dept": "ECE", "year": 3, "section": "C", "teamId": "T-305", "roleInTeam": "Leader", "github": "ishita-v"},
            {"id": "1RV23AD011", "name": "Pranav Bhat", "email": "pranav.b@rvce.edu.in", "phone": "+91 98450 99001", "dept": "AIDS", "year": 2, "section": "A", "teamId": "", "roleInTeam": "Unassigned", "github": "pranavbhat"},
            {"id": "1RV23CS091", "name": "Meera Krishnan", "email": "meera.k@rvce.edu.in", "phone": "+91 98450 10102", "dept": "CSE", "year": 3, "section": "B", "teamId": "", "roleInTeam": "Unassigned", "github": "meerak"},
        ]
        self.teams: list[dict[str, Any]] = [
            {"id": "T-104", "name": "NammaTransit", "dept": "CSE", "mentorId": "MNT-014", "problemId": "PS-01", "milestone": "Backend & APIs", "progress": 68, "status": "Active", "whatsapp": "https://chat.whatsapp.com/DemoNammaTransit", "github": "https://github.com/rvce-mdcp/T-104-NammaTransit", "submission": {"githubUrl": "https://github.com/rvce-mdcp/T-104-NammaTransit", "source": True, "apk": True, "aab": False, "docs": True, "demo": False, "status": "Submitted", "feedback": "APK builds cleanly on Android 14. Please upload signed AAB and 2-min demo video before Friday."}},
            {"id": "T-108", "name": "BeaconMark", "dept": "CSE", "mentorId": "MNT-014", "problemId": "PS-02", "milestone": "Core UI & Navigation", "progress": 42, "status": "At risk", "whatsapp": "https://chat.whatsapp.com/DemoBeaconMark", "github": "https://github.com/rvce-mdcp/T-108-BeaconMark", "submission": {"githubUrl": "https://github.com/rvce-mdcp/T-108-BeaconMark", "source": True, "apk": False, "aab": False, "docs": False, "demo": False, "status": "Missing", "feedback": "Awaiting initial APK build."}},
            {"id": "T-202", "name": "AnnapoornaZero", "dept": "IT", "mentorId": "MNT-022", "problemId": "PS-03", "milestone": "Testing, APK & Demo", "progress": 92, "status": "Active", "whatsapp": "https://chat.whatsapp.com/DemoAnnapoorna", "github": "https://github.com/rvce-mdcp/T-202-Annapoorna", "submission": {"githubUrl": "https://github.com/rvce-mdcp/T-202-Annapoorna", "source": True, "apk": True, "aab": True, "docs": True, "demo": True, "status": "Accepted", "feedback": "All deliverables verified. Ready for final jury."}},
            {"id": "T-305", "name": "LabVault", "dept": "ECE", "mentorId": "MNT-031", "problemId": "PS-04", "milestone": "Problem & Wireframes", "progress": 25, "status": "At risk", "whatsapp": "https://chat.whatsapp.com/DemoLabVault", "github": "https://github.com/rvce-mdcp/T-305-LabVault", "submission": {"githubUrl": "", "source": False, "apk": False, "aab": False, "docs": False, "demo": False, "status": "Missing", "feedback": ""}},
        ]
        self.tasks: list[dict[str, Any]] = [
            {"id": "TSK-401", "teamId": "T-104", "title": "Implement live WebSocket bus location stream", "due": "2026-12-09", "status": "In progress", "progress": 75, "assignees": ["1RV23CS014", "1RV23CS029"], "evidence": "ws_stream_test.png", "comments": [{"by": "Prof. Vikramaditya Rao", "at": "Yesterday, 4:15 PM", "text": "Good latency under 300ms. Add reconnect backoff."}], "history": ["Created by Prof. Vikramaditya Rao", "Progress updated to 75% by Aarav Sharma"]},
            {"id": "TSK-402", "teamId": "T-104", "title": "Offline GTFS stop cache with SQLite", "due": "2026-12-04", "status": "Overdue", "progress": 40, "assignees": ["1RV23CS041"], "evidence": "", "comments": [{"by": "Prof. Vikramaditya Rao", "at": "Dec 5, 10:00 AM", "text": "Please prioritize this before M3 review."}], "history": ["Created by Prof. Vikramaditya Rao", "Marked Overdue automatically"]},
            {"id": "TSK-403", "teamId": "T-104", "title": "Design commuter route alert UI cards", "due": "2026-12-02", "status": "Pending review", "progress": 100, "assignees": ["1RV23CS058"], "evidence": "route_alerts_figma.pdf", "comments": [], "history": ["Submitted for mentor review by Ananya Iyer"]},
            {"id": "TSK-404", "teamId": "T-108", "title": "BLE permission flow for Android 13/14", "due": "2026-12-03", "status": "Overdue", "progress": 30, "assignees": ["1RV23CS072", "1RV23CS084"], "evidence": "", "comments": [], "history": ["Created by Prof. Vikramaditya Rao"]},
        ]
        self.tickets: list[dict[str, Any]] = [
            {"id": "TCK-211", "teamId": "T-104", "title": "Google Maps API key quota exceeded on staging APK", "category": "API / Backend", "priority": "High", "status": "Open", "createdBy": "Aarav Sharma", "assignedTo": "Prof. Vikramaditya Rao", "image": "quota_error.png", "desc": "Staging APK returns 429 on Directions API during route simulation.", "timeline": ["Opened by Aarav Sharma · 2h ago", "Assigned to Prof. Vikramaditya Rao"]},
            {"id": "TCK-209", "teamId": "T-104", "title": "Firebase push notification token refresh failing", "category": "Mobile SDK", "priority": "Medium", "status": "Resolved", "createdBy": "Diya Nair", "assignedTo": "Prof. Vikramaditya Rao", "image": "", "desc": "FCM token returns null on cold start on Redmi Note 12.", "timeline": ["Opened by Diya Nair · 2d ago", "Mentor commented: Update google-services.json", "Marked Resolved by Prof. Vikramaditya Rao"]},
            {"id": "TCK-204", "teamId": "T-108", "title": "Need department BLE hardware beacons for testing", "category": "Hardware / Lab", "priority": "High", "status": "Escalated", "createdBy": "Karthik Reddy", "assignedTo": "Dr. Meenakshi Sundaram", "image": "", "desc": "Lab has 0 iBeacon kits available for CSE Block B.", "timeline": ["Opened by Karthik Reddy · 4d ago", "Escalated to HOD CSE by Prof. Vikramaditya Rao"]},
            {"id": "TCK-198", "teamId": "T-202", "title": "Release keystore signing guidance", "category": "Deployment", "priority": "Low", "status": "Closed", "createdBy": "Vivaan Mehta", "assignedTo": "Prof. Siddharth Joshi", "image": "", "desc": "Confirmed Play Console upload key steps.", "timeline": ["Opened · 6d ago", "Resolved · 5d ago", "Confirmed Closed by Vivaan Mehta"]},
        ]
        self.resources: list[dict[str, Any]] = [
            {"id": "RES-01", "title": "Android 14 Permissions & Background Location Guide", "category": "Mobile SDK", "stage": "Backend & API", "url": "https://developer.android.com/training/location", "by": "Prof. Vikramaditya Rao"},
            {"id": "RES-02", "title": "Clean Architecture for Mobile Apps (PDF)", "category": "Architecture", "stage": "Foundation", "url": "#", "by": "Dr. Rajeshwari Deshmukh"},
            {"id": "RES-03", "title": "Play Store AAB Signing & Release Checklist", "category": "Deployment", "stage": "Testing & Release", "url": "#", "by": "Prof. Siddharth Joshi"},
            {"id": "RES-04", "title": "REST + JWT Auth Integration Starter", "category": "API / Backend", "stage": "UI & State", "url": "#", "by": "Dr. Kavitha Subramanian"},
        ]
        self.announcements: list[dict[str, Any]] = [
            {"id": "ANN-01", "title": "Milestone 3 Review Schedule (CSE & IT)", "body": "M3 live demos will run Dec 12–14 in Seminar Hall 2. Ensure APK and GitHub repo are updated 24h prior.", "audience": "All", "at": "Today, 9:30 AM", "by": "Dr. Rajeshwari Deshmukh"},
            {"id": "ANN-02", "title": "New BLE Beacons Issued to CSE Lab 3", "body": "Teams working on proximity/attendance apps can collect 2 beacons from Lab 3.", "audience": "Department: CSE", "at": "Yesterday, 3:00 PM", "by": "Dr. Meenakshi Sundaram"},
        ]
        self.notifications: list[dict[str, Any]] = [
            {"id": "N1", "userId": "1RV23CS014", "text": "Prof. Vikramaditya Rao commented on TSK-401", "time": "18 min ago", "unread": True},
            {"id": "N2", "userId": "1RV23CS014", "text": "Ticket TCK-209 marked Resolved — please confirm", "time": "2 h ago", "unread": True},
            {"id": "N3", "userId": "all", "text": "Announcement: Milestone 3 Review Schedule posted", "time": "Today, 9:30 AM", "unread": False},
        ]
        self.audit_logs: list[dict[str, Any]] = [
            {"at": "2026-12-07 11:15", "actor": "Dr. Rajeshwari Deshmukh", "action": "update_weights", "entity": "Milestones", "summary": "Updated M1:15%, M2:25%, M3:30%, M4:30%"},
            {"at": "2026-12-07 10:40", "actor": "Prof. Vikramaditya Rao", "action": "escalate_ticket", "entity": "TCK-204", "summary": "Escalated hardware request to HOD CSE"},
            {"at": "2026-12-06 16:20", "actor": "Aarav Sharma", "action": "submit_deliverable", "entity": "T-104", "summary": "Uploaded staging APK & docs link"},
        ]
        self.revoked_refresh_jtis: set[str] = set()
        self.import_batches: dict[str, list[dict[str, Any]]] = {}
        self.uploads: list[dict[str, Any]] = []

        student_pw = _seed_hash("Student@123")
        mentor_pw = _seed_hash("Mentor@123")
        admin_pw = _seed_hash("Admin@123")
        hod_pw = _seed_hash("Hod@123")

        seed_users = [
            {"id": "1RV23CS014", "name": "Aarav Sharma", "email": "aarav.sharma@rvce.edu.in", "role": "student", "dept": "CSE", "must_change_password": True, "is_active": True, "password_hash": student_pw},
            {"id": "1RV23CS099", "name": "Kavya Menon", "email": "firstlogin.student@rvce.edu.in", "role": "student", "dept": "CSE", "must_change_password": True, "is_active": True, "password_hash": student_pw},
            {"id": "MNT-014", "name": "Prof. Vikramaditya Rao", "email": "vikram.rao@rvce.edu.in", "role": "mentor", "dept": "CSE", "must_change_password": True, "is_active": True, "password_hash": mentor_pw},
            {"id": "MNT-022", "name": "Prof. Siddharth Joshi", "email": "siddharth.j@rvce.edu.in", "role": "mentor", "dept": "IT", "must_change_password": True, "is_active": True, "password_hash": mentor_pw},
            {"id": "ADM-001", "name": "Dr. Rajeshwari Deshmukh", "email": "admin@rvce.edu.in", "role": "admin", "dept": "All", "must_change_password": True, "is_active": True, "password_hash": admin_pw},
            {"id": "HOD-CSE", "name": "Dr. Meenakshi Sundaram", "email": "hod.cse@rvce.edu.in", "role": "department_head", "dept": "CSE", "must_change_password": True, "is_active": True, "password_hash": hod_pw},
        ]
        self.users_by_id: dict[str, dict[str, Any]] = {u["id"]: u for u in seed_users}
        self.users_by_email: dict[str, dict[str, Any]] = {u["email"]: u for u in seed_users}
        if persist:
            self.save_to_db()

    def _export_state(self) -> dict[str, Any]:
        return {
            "settings": self.settings,
            "milestones": self.milestones,
            "departments": self.departments,
            "mentors": self.mentors,
            "problems": self.problems,
            "students": self.students,
            "teams": self.teams,
            "tasks": self.tasks,
            "tickets": self.tickets,
            "resources": self.resources,
            "announcements": self.announcements,
            "notifications": self.notifications,
            "audit_logs": self.audit_logs,
            "revoked_refresh_jtis": sorted(self.revoked_refresh_jtis),
            "import_batches": self.import_batches,
            "uploads": self.uploads,
            "users": list(self.users_by_id.values()),
        }

    def _apply_state(self, data: dict[str, Any]) -> None:
        for key in (
            "settings",
            "milestones",
            "departments",
            "mentors",
            "problems",
            "students",
            "teams",
            "tasks",
            "tickets",
            "resources",
            "announcements",
            "notifications",
            "audit_logs",
            "import_batches",
            "uploads",
        ):
            if key in data:
                setattr(self, key, data[key])
        if "revoked_refresh_jtis" in data:
            self.revoked_refresh_jtis = set(data["revoked_refresh_jtis"])
        if "users" in data:
            users = data["users"]
            self.users_by_id = {u["id"]: u for u in users}
            self.users_by_email = {u["email"]: u for u in users}

    def load_from_db(self) -> None:
        with self._lock:
            saved = load_state()
            # Seed ONLY on a genuinely fresh database (no saved row at all).
            # The old check looked for a user with email "admin", which the
            # demo seed never has (it uses admin@rvce.edu.in), so a restart
            # re-ran the CSV import and wiped tasks/tickets (import sets
            # tasks=[] / tickets=[]) and reset users/passwords.
            if saved is None:
                # Production gate (audit P0-1/P0-3): the demo seed and the
                # college CSV import NEVER run on a fresh production DB.
                # A fresh prod DB starts empty; the only account created
                # is the first admin, and only from ADMIN_EMAIL /
                # ADMIN_INITIAL_PASSWORD env vars (Render secrets).
                if settings.environment == "production":
                    self._init_empty_production()
                    return
                from pathlib import Path
                csv_path = Path(__file__).resolve().parents[1] / "data" / "college_projects.csv"
                if csv_path.is_file():
                    from scripts.import_college_csv import main as seed_csv
                    seed_csv(self)
                    return
                save_state(self._export_state())
                self._last_saved_hash = self._state_hash()
            else:
                self._apply_state(saved)
                self._last_saved_hash = self._state_hash()

    def _init_empty_production(self) -> None:
        """Initialise a fresh production database with NO demo data.

        All collections are emptied; settings/milestones keep their
        defaults. If ADMIN_EMAIL + ADMIN_INITIAL_PASSWORD are set, a
        single admin account is created with must_change_password=True.
        Otherwise the DB has no users — set the env vars and restart.
        The temporary password is never logged.
        """
        for key in (
            "departments", "mentors", "problems", "students", "teams",
            "tasks", "tickets", "resources", "announcements",
            "notifications", "audit_logs", "import_batches", "uploads",
        ):
            setattr(self, key, [])
        self.users_by_id = {}
        self.users_by_email = {}
        self.revoked_refresh_jtis = set()
        email = (settings.admin_email or "").strip()
        password = settings.admin_initial_password or ""
        if email and password:
            if len(password) < 12:
                raise ValueError("ADMIN_INITIAL_PASSWORD must be at least 12 characters")
            user = {
                "id": "ADM-01",
                "name": "Administrator",
                "email": email,
                "role": "admin",
                "dept": "All",
                "must_change_password": True,
                "is_active": True,
                "password_hash": _seed_hash(password),
            }
            self.users_by_id[user["id"]] = user
            self.users_by_email[user["email"]] = user
        save_state(self._export_state())
        self._last_saved_hash = self._state_hash()

    def _state_hash(self) -> str:
        """Deterministic hash of the exported state (for change detection)."""
        serialized = json.dumps(self._export_state(), sort_keys=True, ensure_ascii=False, default=str)
        return hashlib.sha256(serialized.encode("utf-8")).hexdigest()

    def save_to_db(self) -> None:
        """Persist the whole state, unless nothing changed since the last write.

        The store is still one JSON blob (see README "Persistence"), so a
        write re-serialises everything; skipping no-op writes (e.g. the
        persist_mutations middleware firing after a mutation that changed
        nothing) avoids a pointless DB round-trip per request. Safe with
        persist_mutations: a real mutation changes the hash, so it is
        written exactly as before.
        """
        with self._lock:
            state_hash = self._state_hash()
            if state_hash == self._last_saved_hash:
                return
            save_state(self._export_state())
            self._last_saved_hash = state_hash

    def save_partial(self) -> bool:
        """Alias for save_to_db() that reports whether a write happened.

        Returns True if the state changed and was written, False if the
        write was skipped because the state was unchanged. There is no
        true partial-row write while the store is a single JSON blob — a
        "partial" save here means "write only if changed".
        """
        before = self._last_saved_hash
        self.save_to_db()
        return self._last_saved_hash != before

    def get_student(self, student_id: str) -> Optional[dict[str, Any]]:
        return next((s for s in self.students if s["id"] == student_id), None)

    def get_team(self, team_id: str) -> Optional[dict[str, Any]]:
        return next((t for t in self.teams if t["id"] == team_id), None)

    def get_task(self, task_id: str) -> Optional[dict[str, Any]]:
        return next((t for t in self.tasks if t["id"] == task_id), None)

    def get_ticket(self, ticket_id: str) -> Optional[dict[str, Any]]:
        return next((t for t in self.tickets if t["id"] == ticket_id), None)

    def log_audit(self, actor: str, action: str, entity: str, summary: str) -> None:
        self.audit_logs.insert(
            0,
            {
                "at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M"),
                "actor": actor,
                "action": action,
                "entity": entity,
                "summary": summary,
            },
        )
        # Cap the log: newest entries are at index 0, so drop the oldest
        # tail beyond AUDIT_LOG_MAX_ENTRIES (audit §4.13 — unbounded log
        # inside the single JSON blob).
        del self.audit_logs[AUDIT_LOG_MAX_ENTRIES:]

    # -- helpers added 2026-12-09 (audit §1 / P0-7, P0-8, P1) -------------

    def find_user_by_email(self, email: str) -> Optional[dict[str, Any]]:
        """Case-insensitive lookup in users_by_email (keys are stored as-is)."""
        key = (email or "").strip().lower()
        for k, u in self.users_by_email.items():
            if k.strip().lower() == key:
                return u
        return None

    def find_user_by_name(self, name: str) -> Optional[dict[str, Any]]:
        for u in self.users_by_id.values():
            if u.get("name") == name:
                return u
        return None

    def ensure_user_account(
        self, user_id: str, name: str, email: str, role: str, dept: str = ""
    ) -> tuple[dict[str, Any], Optional[str]]:
        """Create a login account, or reuse the existing one for ``email``.

        Returns ``(user, temp_password)``. A newly created user gets a
        random temporary password (``secrets.token_urlsafe`` — never
        predictable), ``must_change_password=True`` and ``is_active=True``.
        If a user with that email already exists it is reused as-is and its
        password is NOT overwritten; ``temp_password`` is then ``None``.
        The caller must return the temp password ONLY in the admin-only
        response and must never log it. Callers that need an id/email
        mismatch to be an error (e.g. student creation) must check that
        before calling this.
        """
        email = (email or "").strip()
        existing = self.find_user_by_email(email)
        if existing is not None:
            return existing, None
        temp_password = secrets.token_urlsafe(12)
        user = {
            "id": user_id,
            "name": name,
            "email": email,
            "role": role,
            "dept": dept or "",
            "must_change_password": True,
            "is_active": True,
            "password_hash": _seed_hash(temp_password),
        }
        self.users_by_id[user_id] = user
        self.users_by_email[email] = user
        return user, temp_password

    def change_user_email(self, user_id: str, new_email: str) -> Optional[dict[str, Any]]:
        """Move a user's email, keeping users_by_email in sync.

        Returns the user, or ``None`` if no user row exists for ``user_id``
        (legacy student without a login account — caller updates the
        student record only). Uniqueness must be checked by the caller
        before calling this (409 if the address belongs to another user).
        """
        user = self.users_by_id.get(user_id)
        if user is None:
            return None
        old_email = user.get("email", "")
        new_email = (new_email or "").strip()
        if old_email != new_email:
            self.users_by_email.pop(old_email, None)
            # Also drop any case-variant key pointing at this user.
            for k in [k for k, u in self.users_by_email.items() if u is user]:
                del self.users_by_email[k]
            user["email"] = new_email
            self.users_by_email[new_email] = user
        return user

    def add_notification(self, target: str | list[str], text: str) -> list[dict[str, Any]]:
        """Create unread notification(s).

        ``target`` is a user id, ``"all"`` (everyone — stored once with
        userId ``"all"``, matching the existing list-endpoint filter), or a
        role name (``"admin"`` / ``"mentor"`` / ``"department_head"`` /
        ``"student"`` — one notification per user with that role). A list
        of user ids creates one notification per id. All are ``unread=True``.
        """
        if isinstance(target, str):
            targets: list[str] = [target]
        else:
            targets = list(target)
        user_ids: list[str] = []
        for t in targets:
            if t == "all":
                user_ids.append("all")
            elif t in ("admin", "mentor", "department_head", "student"):
                user_ids.extend(u["id"] for u in self.users_by_id.values() if u.get("role") == t)
            else:
                user_ids.append(t)
        created: list[dict[str, Any]] = []
        for uid in user_ids:
            note = {
                "id": next_id("N", {n["id"] for n in self.notifications}),
                "userId": uid,
                "text": text,
                "time": "Just now",
                "unread": True,
            }
            self.notifications.insert(0, note)
            created.append(note)
        return created

    def compute_overdue(self, tasks: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Mark tasks Overdue in place, from ISO due dates (YYYY-MM-DD).

        A task is Overdue only if its due date parses as ISO, is before
        today (UTC), and its status is not ``Completed`` / ``Pending
        review``. A task still marked Overdue whose due date is today or
        later (and progress < 100) reverts to ``In progress``. Unparseable
        due strings (e.g. ``"Dec 9"``) are left untouched. No background
        job: callers invoke this on the list path (GET /tasks does).
        """
        today = date.today()
        for task in tasks:
            due_raw = str(task.get("due") or "").strip()
            try:
                due = date.fromisoformat(due_raw)
            except ValueError:
                continue
            status_now = task.get("status")
            if due < today and status_now not in ("Completed", "Pending review"):
                task["status"] = "Overdue"
            elif due >= today and status_now == "Overdue" and int(task.get("progress") or 0) < 100:
                task["status"] = "In progress"
        return tasks

    def recompute_team_progress(self, team_id: str) -> Optional[int]:
        """Set a team's progress to the mean of its tasks' progress."""
        team = self.get_team(team_id)
        if team is None:
            return None
        team_tasks = [t for t in self.tasks if t.get("teamId") == team_id]
        if not team_tasks:
            return team.get("progress")
        team["progress"] = round(sum(int(t.get("progress") or 0) for t in team_tasks) / len(team_tasks))
        return team["progress"]

    def recompute_mentor_open_tickets(self, mentor_ref: str) -> Optional[int]:
        """Refresh a mentor's ``openTickets`` count (best effort).

        ``mentor_ref`` is a mentor id or name; tickets store the assignee
        as a display name, so the count matches ``assignedTo`` against the
        mentor's name and counts statuses Open / In progress / Escalated.
        Returns the count, or ``None`` if no such mentor exists.
        """
        mentor = next(
            (m for m in self.mentors if m["id"] == mentor_ref or m.get("name") == mentor_ref),
            None,
        )
        if mentor is None:
            return None
        count = len(
            [
                t
                for t in self.tickets
                if t.get("assignedTo") == mentor.get("name")
                and t.get("status") in ("Open", "In progress", "Escalated")
            ]
        )
        mentor["openTickets"] = count
        return count


store = DataStore()

