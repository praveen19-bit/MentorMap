"""Authentication endpoints for MDCP."""
from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

from ..config import settings
from ..security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    get_current_user,
    hash_password,
    verify_password,
)
from ..store import store

router = APIRouter(prefix="/auth", tags=["Auth"])


class LoginRequest(BaseModel):
    email: str
    password: str


class ForgotPasswordRequest(BaseModel):
    email: str


class ResetPasswordRequest(BaseModel):
    email: str
    new_password: str = Field(..., min_length=8)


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
    key = identifier.strip().lower()
    user = store.users_by_email.get(key)
    if user:
        return user
    norm = "".join(ch for ch in key if ch.isalnum())
    for k, u in store.users_by_email.items():
        if "".join(ch for ch in k if ch.isalnum()) == norm:
            return u
    return None


@router.post("/login")
def login(payload: LoginRequest, response: Response) -> dict[str, Any]:
    user = _find_user(payload.email)
    pw = payload.password.strip()
    ok = bool(user and verify_password(pw, user["password_hash"]))
    if not ok and user and user["role"] == "student":
        ok = verify_password(pw.upper(), user["password_hash"])
    if not ok and user and user["role"] in ("mentor", "department_head"):
        ok = verify_password(user["name"], user["password_hash"]) and pw.lower() == user["name"].lower()
    if not ok:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password")
    if not user.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is disabled")

    access = create_access_token(user)
    refresh = create_refresh_token(user)
    secure = settings.environment == "production"
    response.set_cookie("access_token", access, httponly=True, secure=secure, samesite="lax", max_age=settings.access_token_expire_minutes * 60)
    response.set_cookie("refresh_token", refresh, httponly=True, secure=secure, samesite="lax", max_age=settings.refresh_token_expire_days * 86400)
    store.log_audit(user["name"], "login", user["id"], f"Signed in ({user['role']})")
    return {"access_token": access, "refresh_token": refresh, "token_type": "bearer", "user": _public_user(user)}


@router.post("/refresh")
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

    store.revoked_refresh_jtis.add(payload["jti"])
    access = create_access_token(user)
    new_refresh = create_refresh_token(user)
    secure = settings.environment == "production"
    response.set_cookie("access_token", access, httponly=True, secure=secure, samesite="lax", max_age=settings.access_token_expire_minutes * 60)
    response.set_cookie("refresh_token", new_refresh, httponly=True, secure=secure, samesite="lax", max_age=settings.refresh_token_expire_days * 86400)
    return {"access_token": access, "refresh_token": new_refresh, "token_type": "bearer", "user": _public_user(user)}


@router.post("/logout")
def logout(request: Request, response: Response) -> dict[str, str]:
    token = request.cookies.get("refresh_token")
    if token:
        payload = decode_token(token)
        if payload and payload.get("jti"):
            store.revoked_refresh_jtis.add(payload["jti"])
    response.delete_cookie("access_token")
    response.delete_cookie("refresh_token")
    return {"message": "Logged out successfully"}


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest) -> dict[str, str]:
    return {"message": f"If {payload.email} is registered, a reset link has been sent."}


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest) -> dict[str, str]:
    user = store.users_by_email.get(payload.email.strip().lower())
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    user["password_hash"] = hash_password(payload.new_password)
    user["must_change_password"] = False
    store.log_audit(user["name"], "reset_password", user["id"], "Password reset completed")
    return {"message": "Password reset successfully"}


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    if not current_user.get("must_change_password") and payload.old_password:
        if not verify_password(payload.old_password, current_user["password_hash"]):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Old password is incorrect")
    current_user["password_hash"] = hash_password(payload.new_password)
    current_user["must_change_password"] = False
    store.log_audit(current_user["name"], "change_password", current_user["id"], "Password updated")
    return {"message": "Password updated successfully", "user": _public_user(current_user)}


@router.get("/me")
def me(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return _public_user(current_user)
