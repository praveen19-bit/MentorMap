"""Security, JWT, password hashing, and RBAC scoping helpers.

P0 hardening (audit 2026-12-09, section 3):
- ``verify_password`` rejects PBKDF2 hashes with < ``MIN_PBKDF2_ITERATIONS``
  iterations (the CSV importer used to seed 1,000-iteration hashes).
- Legacy-hash login upgrade (2026-12-09): a stored hash below the
  current parameters is no longer rejected outright. ``verify_password``
  verifies it (a wrong password still fails), and ``needs_rehash``
  tells the login flow to re-hash with current parameters immediately
  after a successful login (see ``routers/auth.py``). A weak hash can
  only be upgraded with the plaintext password, which is available
  exactly at login time; rejecting it outright locked the seeded admin
  out with no SMTP recovery path. Malformed hashes are still rejected.
- Access tokens carry a ``jti`` and can be revoked; refresh-token ``jti``s
  are tracked per user so logout / password change can revoke them all.
  NOTE: access-token revocation is in-memory only (see
  ``revoke_access_token``) — it does not survive a restart. Refresh
  revocation *is* persisted via ``store.revoked_refresh_jtis``. A DB-backed
  revocation table (``db.py``) is the follow-up; that file is owned by
  another workstream.
- Login lockout (5 failed attempts / 15 min per IP+email) and shared
  ``slowapi`` rate-limit configuration live here so every router imports
  the same limiter instance.
- Upload / settings allow-lists live here (``config.py`` is owned by
  another workstream): ``ALLOWED_UPLOAD_EXTENSIONS``,
  ``MAX_UPLOAD_MB_HARD_CAP``, ``validate_portal_settings``.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import os
import threading
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import jwt
from fastapi import Depends, HTTPException, Request, status
from slowapi import Limiter
from slowapi.util import get_remote_address

from .config import settings
from .store import store

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Password hashing
# ---------------------------------------------------------------------------

#: Historical minimum PBKDF2 iterations (audit §3.16). Retained as the
#: documented floor for stored hashes; ``hash_password`` always uses
#: ``_PBKDF2_ITERATIONS``. A live read of production (2026-12-09)
#: showed no hashes below 100,000 iterations exist there — the
#: upgrade-on-login path below is defensive only.
MIN_PBKDF2_ITERATIONS = 10_000
_PBKDF2_ITERATIONS = 100_000


def hash_password(password: str) -> str:
    """Hash a password with PBKDF2-HMAC-SHA256 and a random salt."""
    salt = os.urandom(16).hex()
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), _PBKDF2_ITERATIONS).hex()
    return f"{salt}${dk}"


def _parse_pbkdf2_hash(stored_hash: str) -> Optional[tuple[int, str, str]]:
    """Parse a stored PBKDF2 hash into ``(iterations, salt, expected_dk)``.

    Accepted formats (see ``hash_password`` / the old CSV importer):
    - ``"<salt>$<dk>"`` — 2 parts, implicitly ``_PBKDF2_ITERATIONS``.
    - ``"<iters>$<salt>$<dk>"`` — 3 parts, explicit iteration count.
    Anything else (empty, wrong part count, non-integer iterations,
    empty salt/dk) is malformed and returns ``None``.
    """
    if not stored_hash or not isinstance(stored_hash, str):
        return None
    parts = stored_hash.split("$")
    if len(parts) == 2:
        salt, expected = parts
        if not salt or not expected:
            return None
        return (_PBKDF2_ITERATIONS, salt, expected)
    if len(parts) == 3:
        try:
            iters = int(parts[0])
        except ValueError:
            return None
        _, salt, expected = parts
        if iters <= 0 or not salt or not expected:
            return None
        return (iters, salt, expected)
    return None


def needs_rehash(stored_hash: str) -> bool:
    """True if a stored hash verifies but was made with weaker-than-
    current parameters and should be upgraded on next successful login.

    True for any parseable hash whose iteration count is below
    ``_PBKDF2_ITERATIONS`` (including the old 1,000-iteration CSV-import
    hashes and anything between ``MIN_PBKDF2_ITERATIONS`` and the
    current 100,000). Malformed hashes return False — they are rejected
    outright by ``verify_password`` and must never be "upgraded".
    """
    parsed = _parse_pbkdf2_hash(stored_hash)
    if parsed is None:
        return False
    return parsed[0] < _PBKDF2_ITERATIONS


def verify_password(plain: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2-HMAC-SHA256 hash.

    Verifies the password against the hash's own iteration count,
    including legacy low-iteration hashes (e.g. the 1,000-iteration
    hashes seeded by the old CSV importer). A legacy hash that verifies
    is NOT silently accepted as-is: the login flow must call
    ``needs_rehash`` and re-hash immediately (see ``routers/auth.py``),
    so a weak hash survives at most one successful login. Wrong
    passwords and malformed hashes still return False. A hash below
    ``MIN_PBKDF2_ITERATIONS`` that verifies is logged at warning level
    so it is visible until the account next logs in and is upgraded.
    """
    parsed = _parse_pbkdf2_hash(stored_hash)
    if parsed is None:
        return False
    iters, salt, expected = parsed
    if iters < MIN_PBKDF2_ITERATIONS:
        logger.warning(
            "login with legacy password hash using only %d PBKDF2 "
            "iterations (minimum %d); hash will be upgraded on this login",
            iters,
            MIN_PBKDF2_ITERATIONS,
        )
    dk = hashlib.pbkdf2_hmac("sha256", plain.encode("utf-8"), salt.encode("utf-8"), iters).hex()
    return hmac.compare_digest(dk, expected)


# ---------------------------------------------------------------------------
# Rate limiting (slowapi) + login lockout
# ---------------------------------------------------------------------------

#: Shared limiter instance — import this from routers, never create a
#: second one (each Limiter has its own in-memory storage).
limiter = Limiter(key_func=get_remote_address)

# Limits are env-configurable; slowapi/limits syntax, e.g. "5/15minutes".
# Layering for /auth/login: slowapi is a coarse per-IP abuse cap (all
# attempts, success or failure); the precise rule — 5 *failed* attempts
# per 15 min per IP+email — is the lockout in auth.py (LOGIN_LOCKOUT_*).
# The slowapi cap is deliberately looser than the lockout so a
# legitimate user logging in from several devices is not blocked by it,
# while the lockout still fires first for a brute-force run.
RATE_LIMIT_LOGIN = os.getenv("RATE_LIMIT_LOGIN", "10/15minutes")
RATE_LIMIT_FORGOT_PASSWORD = os.getenv("RATE_LIMIT_FORGOT_PASSWORD", "5/hour")
RATE_LIMIT_RESET_PASSWORD = os.getenv("RATE_LIMIT_RESET_PASSWORD", "10/hour")
RATE_LIMIT_CHANGE_PASSWORD = os.getenv("RATE_LIMIT_CHANGE_PASSWORD", "10/hour")
RATE_LIMIT_REFRESH = os.getenv("RATE_LIMIT_REFRESH", "30/minute")
# Enforced in main.py for endpoints in routers this workstream may not
# edit (CSV import in students.py, uploads in admin.py). Values are
# (max_requests, window_seconds).
RATE_LIMIT_CSV_IMPORT_PREVIEW = (
    int(os.getenv("RATE_LIMIT_CSV_IMPORT_PREVIEW_MAX", "10")),
    int(os.getenv("RATE_LIMIT_CSV_IMPORT_PREVIEW_WINDOW_S", "60")),
)
RATE_LIMIT_CSV_IMPORT_CONFIRM = (
    int(os.getenv("RATE_LIMIT_CSV_IMPORT_CONFIRM_MAX", "5")),
    int(os.getenv("RATE_LIMIT_CSV_IMPORT_CONFIRM_WINDOW_S", "60")),
)
RATE_LIMIT_UPLOAD = (
    int(os.getenv("RATE_LIMIT_UPLOAD_MAX", "20")),
    int(os.getenv("RATE_LIMIT_UPLOAD_WINDOW_S", "60")),
)
RATE_LIMIT_PURGE_DEMO_DATA = (
    int(os.getenv("RATE_LIMIT_PURGE_DEMO_DATA_MAX", "5")),
    int(os.getenv("RATE_LIMIT_PURGE_DEMO_DATA_WINDOW_S", "60")),
)
# Bulk password reset (admin users): the admin pages through in batches
# of up to 100, so a full run over 1,132 students is ~12 calls. 30/min
# leaves room for that plus previews while still capping abuse.
RATE_LIMIT_BULK_RESET_PASSWORD = (
    int(os.getenv("RATE_LIMIT_BULK_RESET_PASSWORD_MAX", "30")),
    int(os.getenv("RATE_LIMIT_BULK_RESET_PASSWORD_WINDOW_S", "60")),
)

#: Login lockout: failed attempts per (client IP, normalised email).
LOGIN_LOCKOUT_MAX_ATTEMPTS = int(os.getenv("LOGIN_LOCKOUT_MAX_ATTEMPTS", "5"))
LOGIN_LOCKOUT_WINDOW_MINUTES = int(os.getenv("LOGIN_LOCKOUT_WINDOW_MINUTES", "15"))

_failed_logins: dict[str, deque[datetime]] = defaultdict(deque)
_failed_logins_lock = threading.Lock()


def get_client_ip(request: Request) -> str:
    """Best-effort client IP, honouring X-Forwarded-For behind Render."""
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _lockout_key(client_ip: str, email: str) -> str:
    return f"{client_ip}|{email.strip().lower()}"


def _prune_attempts(key: str, now: datetime) -> deque[datetime]:
    window_start = now - timedelta(minutes=LOGIN_LOCKOUT_WINDOW_MINUTES)
    attempts = _failed_logins[key]
    while attempts and attempts[0] < window_start:
        attempts.popleft()
    return attempts


def is_login_locked_out(client_ip: str, email: str) -> bool:
    """True once ``LOGIN_LOCKOUT_MAX_ATTEMPTS`` failures occurred in the window.

    Checked (and failures recorded) for *any* identifier, known or not,
    so the lockout itself does not leak whether the email exists.
    """
    now = datetime.now(timezone.utc)
    with _failed_logins_lock:
        return len(_prune_attempts(_lockout_key(client_ip, email), now)) >= LOGIN_LOCKOUT_MAX_ATTEMPTS


def record_failed_login(client_ip: str, email: str) -> None:
    now = datetime.now(timezone.utc)
    key = _lockout_key(client_ip, email)
    with _failed_logins_lock:
        attempts = _prune_attempts(key, now)
        attempts.append(now)


def clear_failed_logins(client_ip: str, email: str) -> None:
    with _failed_logins_lock:
        _failed_logins.pop(_lockout_key(client_ip, email), None)


# Generic in-memory sliding-window check, used by main.py for the
# CSV-import / upload paths whose routers this workstream may not edit.
_path_attempts: dict[str, deque[datetime]] = defaultdict(deque)
_path_attempts_lock = threading.Lock()


def check_path_rate_limit(key: str, max_requests: int, window_seconds: int) -> bool:
    """Sliding-window limiter. Returns True if the request is allowed."""
    now = datetime.now(timezone.utc)
    window_start = now - timedelta(seconds=window_seconds)
    with _path_attempts_lock:
        attempts = _path_attempts[key]
        while attempts and attempts[0] < window_start:
            attempts.popleft()
        if len(attempts) >= max_requests:
            return False
        attempts.append(now)
        return True


# ---------------------------------------------------------------------------
# Token creation / revocation
# ---------------------------------------------------------------------------

# In-memory revocation state. TODO (DB persistence): move both structures
# into a table in db.py (owned by another workstream) so revocation
# survives a restart/redeploy. Refresh-token revocation already survives
# restarts because it is persisted via store.revoked_refresh_jtis (which
# is serialised into the state blob); access-token revocation does not.
_revoked_access_jtis: set[str] = set()
_revoked_lock = threading.Lock()
# user_id -> jtis issued to that user, so logout / password change can
# revoke *all* of a user's tokens. Populated by create_*_token below.
_access_jtis_by_user: dict[str, set[str]] = defaultdict(set)
_refresh_jtis_by_user: dict[str, set[str]] = defaultdict(set)


def create_access_token(user: dict[str, Any]) -> str:
    now = datetime.now(timezone.utc)
    jti = str(uuid.uuid4())
    payload = {
        "sub": user["id"],
        "email": user["email"],
        "role": user["role"],
        "type": "access",
        "jti": jti,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_expire_minutes),
    }
    with _revoked_lock:
        _access_jtis_by_user[user["id"]].add(jti)
    return jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm)


def create_refresh_token(user: dict[str, Any]) -> str:
    now = datetime.now(timezone.utc)
    jti = str(uuid.uuid4())
    payload = {
        "sub": user["id"],
        "type": "refresh",
        "jti": jti,
        "iat": now,
        "exp": now + timedelta(days=settings.refresh_token_expire_days),
    }
    with _revoked_lock:
        _refresh_jtis_by_user[user["id"]].add(jti)
    return jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm)


def decode_token(token: str) -> Optional[dict[str, Any]]:
    try:
        return jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
    except jwt.PyJWTError:
        return None


def revoke_access_token(jti: str) -> None:
    """Revoke one access token by its ``jti`` (in-memory only; see note above)."""
    if jti:
        with _revoked_lock:
            _revoked_access_jtis.add(jti)


def is_revoked(jti: str) -> bool:
    """True if an access-token ``jti`` has been revoked."""
    return bool(jti) and jti in _revoked_access_jtis


# Backwards/forwards-compatible alias.
is_access_token_revoked = is_revoked


def revoke_refresh_token(jti: str) -> None:
    """Revoke one refresh token (persisted via ``store.revoked_refresh_jtis``)."""
    if jti:
        store.revoked_refresh_jtis.add(jti)


def revoke_all_tokens_for_user(user_id: str) -> None:
    """Revoke every known access + refresh token issued to ``user_id``.

    Only tokens issued since this process started are known (see the
    in-memory note above); refresh ``jti``s are added to
    ``store.revoked_refresh_jtis`` so that part survives restarts, and
    the next ``save_to_db`` persists it.
    """
    with _revoked_lock:
        access_jtis = set(_access_jtis_by_user.pop(user_id, set()))
        refresh_jtis = set(_refresh_jtis_by_user.pop(user_id, set()))
    _revoked_access_jtis.update(access_jtis)
    store.revoked_refresh_jtis.update(refresh_jtis)


def revoke_token_from_request(request: Request) -> Optional[str]:
    """Revoke the access token presented on ``request`` (if any).

    Returns the revoked ``jti``, or None if no (decodable) access token
    was presented. Used by logout / change-password.
    """
    token = None
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        token = auth[7:].strip()
    if not token:
        token = request.cookies.get("access_token")
    if not token:
        return None
    payload = decode_token(token)
    if not payload or payload.get("type") != "access":
        return None
    jti = payload.get("jti")
    if jti:
        revoke_access_token(jti)
    return jti


def get_current_user(request: Request) -> dict[str, Any]:
    token = None
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        token = auth[7:].strip()
    if not token:
        token = request.cookies.get("access_token")
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    payload = decode_token(token)
    if not payload or payload.get("type") != "access":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")
    if is_revoked(payload.get("jti", "")):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token has been revoked")

    user = store.users_by_id.get(payload.get("sub", ""))
    if not user or not user.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive")
    return user


def require_role(*allowed_roles: str):
    def _dep(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if current_user["role"] not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{current_user['role']}' is not authorized for this action",
            )
        return current_user

    return _dep


def visible_team_ids(user: dict[str, Any]) -> set[str]:
    role = user["role"]
    if role == "admin":
        return {t["id"] for t in store.teams}
    if role == "department_head":
        return {t["id"] for t in store.teams if t["dept"] == user.get("dept")}
    if role == "mentor":
        return {t["id"] for t in store.teams if t["mentorId"] == user["id"]}
    if role == "student":
        st = store.get_student(user["id"])
        return {st["teamId"]} if st and st.get("teamId") else set()
    return set()


def ensure_team_access(user: dict[str, Any], team_id: str) -> dict[str, Any]:
    team = store.get_team(team_id)
    if not team:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found")
    if team_id not in visible_team_ids(user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied to this team")
    return team


# ---------------------------------------------------------------------------
# Upload allow-list + settings mass-assignment guard
# ---------------------------------------------------------------------------

#: Canonical upload allow-list. Executable *code* types (exe, bat, sh,
#: js, html, ...) are deliberately absent. ``apk``/``aab`` stay because
#: they are the teams' actual deliverables (submissions require an APK),
#: but they are Android *packages*, not something the server ever
#: executes: they must be stored as opaque bytes and served only as
#: ``attachment`` with ``application/octet-stream`` (see
#: ``services.storage.safe_content_disposition``), never ``inline``,
#: and never from the app's own origin with a sniffable content type.
#: Virus scanning is an opt-in hook, not a bundled scanner:
#: ``services.storage.scan_upload`` shells to ``clamdscan`` when
#: ``settings.virus_scan_enabled`` is true; disabled by default (audit 3.9).
ALLOWED_UPLOAD_EXTENSIONS: frozenset[str] = frozenset(
    {"jpg", "jpeg", "png", "pdf", "xlsx", "csv", "apk", "aab"}
)

#: Hard cap on ``maxUploadMb`` that no admin settings update may exceed,
#: regardless of the Pydantic ``le=50`` on the admin endpoint. The default
#: portal setting is 10 MB; the cap keeps an admin from raising it to a
#: level that makes the in-memory upload path (audit 4.8) a DoS vector.
MAX_UPLOAD_MB_HARD_CAP = 10

#: Only these keys may be changed through the portal-settings endpoint.
ALLOWED_SETTINGS_FIELDS: frozenset[str] = frozenset({"allowedTypes", "maxUploadMb", "teamSize"})


def sanitise_allowed_types(raw: str) -> set[str]:
    """Normalise a comma-separated extension list to a clean set."""
    return {ext.strip().lower().lstrip(".") for ext in (raw or "").split(",") if ext.strip()}


def validate_portal_settings(allowed_types: str, max_upload_mb: int) -> tuple[set[str], int]:
    """Validate a portal-settings update (mass-assignment guard).

    Raises ``ValueError`` if ``allowed_types`` contains anything outside
    ``ALLOWED_UPLOAD_EXTENSIONS`` (in particular any executable type)
    or if ``max_upload_mb`` exceeds ``MAX_UPLOAD_MB_HARD_CAP``.
    Returns the (cleaned extension set, max_upload_mb). The coordinator
    must call this in ``admin.py: update_settings`` before
    ``store.settings.update(...)`` and map ``ValueError`` to a 400.
    """
    exts = sanitise_allowed_types(allowed_types)
    if not exts:
        raise ValueError("allowedTypes must list at least one file type")
    disallowed = sorted(exts - ALLOWED_UPLOAD_EXTENSIONS)
    if disallowed:
        raise ValueError(
            f"File types not allowed: {', '.join(disallowed)}. "
            f"Allowed: {', '.join(sorted(ALLOWED_UPLOAD_EXTENSIONS))}"
        )
    if max_upload_mb < 1 or max_upload_mb > MAX_UPLOAD_MB_HARD_CAP:
        raise ValueError(
            f"maxUploadMb must be between 1 and {MAX_UPLOAD_MB_HARD_CAP} MB "
            f"(hard cap; requested {max_upload_mb})"
        )
    return exts, max_upload_mb
