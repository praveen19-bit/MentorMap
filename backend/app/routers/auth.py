"""Authentication endpoints for MDCP.

NOTE: this module deliberately does NOT use ``from __future__ import
annotations``. slowapi's ``@limiter.limit`` wraps each endpoint with
``functools.wraps``, and with postponed (string) annotations FastAPI /
pydantic then tries to resolve names like ``LoginRequest`` in slowapi's
module globals and fails at import time. Real (eager) annotations avoid
that; every annotation here is importable at definition time.
"""

from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

from ..config import settings
from ..security import (
    RATE_LIMIT_CHANGE_PASSWORD,
    RATE_LIMIT_FORGOT_PASSWORD,
    RATE_LIMIT_LOGIN,
    RATE_LIMIT_REFRESH,
    clear_failed_logins,
    create_access_token,
    create_refresh_token,
    decode_token,
    get_client_ip,
    get_current_user,
    hash_password,
    is_login_locked_out,
    limiter,
    record_failed_login,
    revoke_all_tokens_for_user,
    revoke_refresh_token,
    revoke_token_from_request,
    verify_password,
)
from ..store import store

router = APIRouter(prefix="/auth", tags=["Auth"])


class LoginRequest(BaseModel):
    email: str
    password: str


class ForgotPasswordRequest(BaseModel):
    email: str


class ChangePasswordRequest(BaseModel):
    old_password: Optional[str] = None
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
    #    checked explicitly so a student record always resolves).
    # The old fuzzy alphanumeric-normalisation fallback (audit 3.12) is
    # still gone — these are exact identifier matches only, and password
    # verification is unchanged (no name-based or predictable-password
    # fallbacks).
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
    # (must_change_password=True); verify_password also rejects the
    # weak 1,000-iteration hashes the old importer seeded.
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


@router.post("/forgot-password")
@limiter.limit(RATE_LIMIT_FORGOT_PASSWORD)
def forgot_password(request: Request, payload: ForgotPasswordRequest) -> dict[str, str]:
    # P0 interim: no email provider is configured, so do NOT claim a reset
    # link was sent. The honest behaviour until a token-based email flow
    # lands is to direct the user to an admin. Returning a generic message
    # (no 404 for unknown emails) also avoids user enumeration.
    # The request IS recorded (FR-AUTH-04/05): admins can see reset
    # requests in the audit log (GET /audit-logs, action
    # "password_reset_requested") and reset the password from the admin
    # users view. The actor is the identifier as supplied.
    identifier = payload.email.strip()
    store.log_audit(
        identifier,
        "password_reset_requested",
        "auth",
        "Password reset requested (no email provider configured; admin follow-up required)",
    )
    return {"message": "Password reset by email is not available yet. Please contact your administrator to reset your password."}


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
