"""Authentication endpoints for MDCP.

NOTE: this module deliberately does NOT use ``from __future__ import
annotations``. slowapi's ``@limiter.limit`` wraps each endpoint with
``functools.wraps``, and with postponed (string) annotations FastAPI /
pydantic then tries to resolve names like ``LoginRequest`` in slowapi's
module globals and fails at import time. Real (eager) annotations avoid
that; every annotation here is importable at definition time.
"""

import logging
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

from ..config import settings
from ..security import (
    RATE_LIMIT_CHANGE_PASSWORD,
    RATE_LIMIT_FORGOT_PASSWORD,
    RATE_LIMIT_LOGIN,
    RATE_LIMIT_REFRESH,
    RATE_LIMIT_RESET_PASSWORD,
    clear_failed_logins,
    create_access_token,
    create_refresh_token,
    decode_token,
    get_client_ip,
    get_current_user,
    hash_password,
    is_login_locked_out,
    limiter,
    needs_rehash,
    record_failed_login,
    revoke_all_tokens_for_user,
    revoke_refresh_token,
    revoke_token_from_request,
    verify_password,
)
from ..services.email import send_password_reset_email, smtp_configured
from ..services.reset_tokens import consume_reset_token, issue_reset_token
from ..store import store

router = APIRouter(prefix="/auth", tags=["Auth"])

logger = logging.getLogger(__name__)


class LoginRequest(BaseModel):
    email: str
    password: str


class ForgotPasswordRequest(BaseModel):
    email: str


class ChangePasswordRequest(BaseModel):
    old_password: Optional[str] = None
    new_password: str = Field(..., min_length=8)


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str = Field(..., min_length=8)


class RefreshRequest(BaseModel):
    refresh_token: Optional[str] = None


def _public_user(user: dict[str, Any]) -> dict[str, Any]:
    st = store.get_student(user["id"])
    return {
        "id": user["id"],
        "name": user["name"],
        "email": user["email"],
        "role": user["role"],
        "dept": user["dept"],
        "must_change_password": user.get("must_change_password", False),
        "teamId": st["teamId"] if st else None,
    }


def _find_user(identifier: str) -> Optional[dict[str, Any]]:
    # Lookup order (PRD §7.1: "Student ID or registered email"):
    # 1. exact normalised email (the old behaviour);
    # 2. user id, case-insensitive (student IDs / roll numbers such as
    #    1RV23CS014 are user ids, as are MNT-/HOD-/ADM- ids);
    # 3. student record id (same value as the user id for students, but
    #    checked explicitly so a student record always resolves);
    # 4. full name, case-insensitive exact match — mentors and department
    #    heads sign in with their name as the username, and their initial
    #    password is that same name. A name shared by more than one
    #    account is ambiguous and resolves to nobody (invalid
    #    credentials); sign in with the email instead.
    # The old fuzzy alphanumeric-normalisation fallback (audit 3.12) is
    # still gone — these are exact identifier matches only, and password
    # verification is unchanged (no case-insensitive password check, no
    # extra fallbacks).
    ident = (identifier or "").strip()
    user = store.users_by_email.get(ident.lower())
    if user is not None:
        return user
    uid = ident.upper()
    user = store.users_by_id.get(uid)
    if user is not None:
        return user
    st = store.get_student(uid)
    if st is not None:
        return store.users_by_id.get(st["id"])
    named = [
        u
        for u in store.users_by_id.values()
        if (u.get("name") or "").strip().lower() == ident.lower()
    ]
    if len(named) == 1:
        return named[0]
    return None


@router.post("/login")
@limiter.limit(RATE_LIMIT_LOGIN)
def login(request: Request, payload: LoginRequest, response: Response) -> dict[str, Any]:
    client_ip = get_client_ip(request)
    email = payload.email.strip().lower()
    # Lockout is checked (and failures recorded) for any identifier,
    # known or not, so neither the 401 nor the 429 leaks whether the
    # email exists.
    if is_login_locked_out(client_ip, email):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Try again later.",
        )
    user = _find_user(payload.email)
    pw = payload.password.strip()
    # Single check only. The old fallbacks are removed (audit 3.12):
    # students no longer log in with an upper-cased password, and
    # mentors/HODs no longer log in with their own name as the password.
    # Accounts created with those predictable passwords must reset them
    # (must_change_password=True).
    # Legacy-hash upgrade: verify_password also verifies the weak
    # 1,000-iteration hashes the old importer seeded. A verified legacy
    # hash is re-hashed with current parameters immediately, before the
    # tokens are issued, so the weak hash survives at most this one
    # login. Wrong passwords and malformed hashes still fail above.
    ok = bool(user and user.get("password_hash") and verify_password(pw, user["password_hash"]))
    if not ok:
        record_failed_login(client_ip, email)
        # Failed logins are audit-logged (FR-AUTH-06 / FR-ADM-06): the
        # lockout counter alone leaves no trail. The actor is the
        # identifier as supplied; the password is never logged. Saved
        # explicitly — the persist middleware only saves on <400
        # responses, and this one is a 401.
        store.log_audit(email, "login_failed", "auth", f"Failed login attempt for {email}")
        store.save_to_db()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password")
    if needs_rehash(user["password_hash"]):
        user["password_hash"] = hash_password(pw)
        logger.info("upgraded legacy password hash for user %s on login", user["id"])
        store.log_audit(user["name"], "password_hash_upgraded", user["id"], "Legacy password hash upgraded to 100,000 iterations on login")
        store.save_to_db()
    if not user.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled")
    clear_failed_logins(client_ip, email)
    access = create_access_token(user)
    refresh = create_refresh_token(user)
    secure = settings.environment == "production"
    response.set_cookie("access_token", access, httponly=True, secure=secure, samesite="lax", max_age=settings.access_token_expire_minutes * 60)
    response.set_cookie("refresh_token", refresh, httponly=True, secure=secure, samesite="lax", max_age=settings.refresh_token_expire_days * 86400)
    store.log_audit(user["name"], "login", user["id"], f"Signed in ({user['role']})")
    return {"access_token": access, "refresh_token": refresh, "token_type": "bearer", "user": _public_user(user)}


@router.post("/refresh")
@limiter.limit(RATE_LIMIT_REFRESH)
def refresh_token(request: Request, response: Response, body: RefreshRequest = RefreshRequest()) -> dict[str, Any]:
    token = body.refresh_token or request.cookies.get("refresh_token")
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token missing")
    payload = decode_token(token)
    if not payload or payload.get("type") != "refresh" or payload.get("jti") in store.revoked_refresh_jtis:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")
    user = store.users_by_id.get(payload.get("sub", ""))
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    if not user.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled")

    store.revoked_refresh_jtis.add(payload["jti"])
    access = create_access_token(user)
    new_refresh = create_refresh_token(user)
    secure = settings.environment == "production"
    response.set_cookie("access_token", access, httponly=True, secure=secure, samesite="lax", max_age=settings.access_token_expire_minutes * 60)
    response.set_cookie("refresh_token", new_refresh, httponly=True, secure=secure, samesite="lax", max_age=settings.refresh_token_expire_days * 86400)
    return {"access_token": access, "refresh_token": new_refresh, "token_type": "bearer", "user": _public_user(user)}


@router.post("/logout")
def logout(request: Request, response: Response) -> dict[str, str]:
    # Revoke the access token presented on this request (Bearer header
    # or access_token cookie), the refresh token in the cookie, and —
    # since logout here means "end this user's sessions" — every other
    # token known to have been issued to that user in this process.
    # A stolen access token therefore stops working at logout instead
    # of living out its 8h lifetime (audit 3.7).
    user_id: Optional[str] = None
    revoke_token_from_request(request)
    token = request.cookies.get("refresh_token")
    if token:
        payload = decode_token(token)
        if payload and payload.get("jti"):
            revoke_refresh_token(payload["jti"])
            user_id = payload.get("sub")
    if not user_id:
        auth = request.headers.get("Authorization", "")
        raw = auth[7:].strip() if auth.startswith("Bearer ") else request.cookies.get("access_token")
        if raw:
            payload = decode_token(raw)
            if payload:
                user_id = payload.get("sub")
    if user_id:
        revoke_all_tokens_for_user(user_id)
    response.delete_cookie("access_token")
    response.delete_cookie("refresh_token")
    return {"message": "Logged out successfully"}


@router.get("/signin-help")
def signin_help() -> dict[str, Any]:
    """Public sign-in help: which identifier each role signs in with.

    No account data is returned — only the identifier formats. The
    common confusion this exists for: the admin account's login name
    is a plain login name, not necessarily an email address. Accounts
    created by the college CSV import use synthetic ``@college.edu.in``
    addresses, but an admin account set up directly (e.g. the
    production admin) may have a plain login name instead — if an
    email-style address does not work, try the plain login name you
    were given. (Per-account login names live in the Admin Users view.)
    """
    return {
        "student": "Your roll number / student ID (e.g. 1RV23CS014) or your registered email address.",
        "mentor": "Your registered email address, or your mentor ID (e.g. MNT-014).",
        "department_head": "Your registered email address, or your HOD ID (e.g. HOD-CSE).",
        "admin": "Your admin login name. This may be a plain login name rather than an email address — use the login name you were given, not a guessed email address.",
        "note": "Passwords are reset by an administrator: use Forgot password to record a reset request, or contact your administrator directly.",
    }


@router.post("/forgot-password")
@limiter.limit(RATE_LIMIT_FORGOT_PASSWORD)
def forgot_password(request: Request, payload: ForgotPasswordRequest) -> dict[str, str]:
    # Unknown identifiers are told so explicitly (404) instead of being
    # silently logged: the real failure mode in production was an admin
    # trying a guessed address (admin@college.edu.in) for an account
    # whose login name is a plain name ("admin") and getting no signal
    # about it. This deliberately trades the old anti-enumeration
    # generic reply for discoverability, per the 2026-12-09 decision;
    # the attempt is still audit-logged (action "password_reset_unknown")
    # so it does not pollute the pending-requests list, and login itself
    # still returns a generic 401.
    # - SMTP configured: issue a single-use, time-limited token and
    #   email a real reset link (services/reset_tokens.py,
    #   services/email.py). A send failure is logged + audit-logged but
    #   still returns the generic message, so a broken mail server never
    #   leaks whether the address exists; the pending request stays
    #   visible to admins.
    # - SMTP NOT configured: the honest behaviour — no email is claimed.
    #   The request is audit-logged (action "password_reset_requested")
    #   so admins can follow up from GET /api/v1/admin/password-reset-requests
    #   or the audit log, and reset the password from the admin users view.
    identifier = payload.email.strip()
    user = _find_user(identifier)
    if user is None:
        store.log_audit(
            identifier,
            "password_reset_unknown",
            "auth",
            f"Password reset requested for unknown identifier {identifier}",
        )
        store.save_to_db()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=(
                f"No account found for '{identifier}'. Check the spelling — "
                "students sign in with their roll number or registered email, "
                "and the admin signs in with their admin login name (which may "
                "not be an email address) — or contact your administrator."
            ),
        )
    email_sent = False
    if smtp_configured():
        token = issue_reset_token(store, user)
        try:
            send_password_reset_email(user["email"], token)
            email_sent = True
        except Exception as e:  # noqa: BLE001 — send failure must not 500 the request
            import logging

            logging.getLogger(__name__).warning("password-reset email failed for %s: %s", user["email"], e)
            store.log_audit(
                identifier,
                "password_reset_email_failed",
                "auth",
                f"Password reset email failed to send to {user['email']} ({type(e).__name__}); admin follow-up required",
            )
        store.log_audit(
            identifier,
            "password_reset_requested",
            "auth",
            (
                f"Password reset email sent to {user['email']} (single-use token, "
                f"{int(settings.password_reset_token_expire_minutes or 60)} min expiry)"
                if email_sent
                else "Password reset requested; email failed to send (see password_reset_email_failed); admin follow-up required"
            ),
        )
        return {"message": "If an account exists for that email, a password reset link has been sent."}
    store.log_audit(
        identifier,
        "password_reset_requested",
        "auth",
        "Password reset requested (no email provider configured; admin follow-up required)",
    )
    return {"message": "Password reset by email is not available yet. Please contact your administrator to reset your password."}


@router.post("/reset-password")
@limiter.limit(RATE_LIMIT_RESET_PASSWORD)
def reset_password(request: Request, payload: ResetPasswordRequest) -> dict[str, str]:
    """Complete an emailed password reset: ``{token, new_password}``.

    The token is single-use and time-limited (see
    services/reset_tokens.py); consuming it deletes it, so a replayed
    token fails. On success the password is set, the user no longer
    has to change it on next login, and every existing session is
    revoked — the caller must log in again with the new password.
    Invalid/expired/unknown tokens all return the same 400.
    """
    user = consume_reset_token(store, payload.token)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired reset token",
        )
    user["password_hash"] = hash_password(payload.new_password)
    user["must_change_password"] = False
    revoke_all_tokens_for_user(user["id"])
    store.log_audit(user["name"], "password_reset_completed", user["id"], "Password reset via emailed token")
    return {"message": "Password reset successfully. Please log in with your new password."}


@router.post("/change-password")
@limiter.limit(RATE_LIMIT_CHANGE_PASSWORD)
def change_password(
    request: Request,
    payload: ChangePasswordRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    # Old password is required except on a forced first login, where the
    # user has just authenticated with their temporary password and the
    # frontend's first-sign-in form only collects the new one. Omitting
    # old_password for a normal user previously skipped the check entirely.
    if current_user.get("must_change_password"):
        pass
    elif not payload.old_password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Old password is required")
    elif not verify_password(payload.old_password, current_user["password_hash"]):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Old password is incorrect")
    current_user["password_hash"] = hash_password(payload.new_password)
    current_user["must_change_password"] = False
    # Invalidate every existing session (audit 3.7): the access token
    # used for this call and all refresh tokens for the user. The caller
    # must log in again with the new password — the frontend should
    # redirect to the login screen after a successful password change
    # instead of assuming the old token still works.
    revoke_token_from_request(request)
    revoke_all_tokens_for_user(current_user["id"])
    store.log_audit(current_user["name"], "change_password", current_user["id"], "Password updated")
    return {"message": "Password updated successfully. Please log in again with your new password.", "user": _public_user(current_user)}


@router.get("/me")
def me(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return _public_user(current_user)
