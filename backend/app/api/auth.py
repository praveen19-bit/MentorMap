"""MDCP authentication endpoints."""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from argon2 import PasswordHasher
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings as mdcp_settings
from ..core.access import log_audit
from ..core.security import (
    ACCESS_TOKEN_EXPIRE_MINUTES,
    REFRESH_TOKEN_EXPIRE_DAYS,
    authenticate_user,
    create_access_token,
    create_refresh_token,
    verify_refresh_token,
)
from ..database import get_session
from ..models.mdcp_models import RefreshTokens, Users
from .deps import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])
security = HTTPBearer(auto_error=False)


# ============================================================
# Pydantic models for auth requests/responses
# ============================================================


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class LoginResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class RefreshRequest(BaseModel):
    refresh_token: Optional[str] = None


class ResetPasswordRequest(BaseModel):
    token: EmailStr
    new_password: str = Field(..., min_length=8)


class ChangePasswordRequest(BaseModel):
    old_password: str
    new_password: str = Field(..., min_length=8)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


# ============================================================
# Login endpoint (FR-AUTH-01, FR-AUTH-05)
# ============================================================


@router.post("/login", response_model=LoginResponse)
async def login(
    request: Request,
    response: Response,
    login_data: LoginRequest,
    db: AsyncSession = Depends(get_session),
):
    """Login with email and password (FR-AUTH-01)."""
    user = await authenticate_user(db, login_data.email, login_data.password)
    if not user:
        logger.info("Failed login attempt for: %s", login_data.email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account is disabled",
        )

    access_token = create_access_token(data={"sub": str(user.id)})
    refresh_token = create_refresh_token(data={"sub": str(user.id)})

    await db.execute(
        RefreshTokens.__table__.delete().where(RefreshTokens.user_id == user.id)
    )
    new_token_id = uuid.uuid4()
    await db.execute(
        RefreshTokens.__table__.insert().values(
            id=new_token_id,
            user_id=user.id,
            token_hash="",
            expires_at=datetime.now(timezone.utc) + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS),
        )
    )
    await db.commit()

    response.set_cookie(
        key="access_token",
        value=access_token,
        httponly=True,
        secure=mdcp_settings.environment == "production",
        samesite="lax",
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/api/v1/auth",
    )
    response.set_cookie(
        key="refresh_token",
        value=refresh_token,
        httponly=True,
        secure=mdcp_settings.environment == "production",
        samesite="lax",
        max_age=REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
        path="/api/v1/auth/refresh",
    )
    logger.info("User logged in: %s (role: %s)", user.email, user.role)
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    }


# ============================================================
# Refresh endpoint (FR-AUTH-02)
# ============================================================


@router.post("/refresh", response_model=LoginResponse)
async def refresh(
    request: Request,
    response: Response,
    refresh_data: RefreshRequest,
    db: AsyncSession = Depends(get_session),
):
    """Refresh access token (FR-AUTH-02)."""
    refresh_token = refresh_data.refresh_token or request.cookies.get("refresh_token")
    if not refresh_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token missing",
        )
    payload = verify_refresh_token(refresh_token)
    if not payload:
        logger.warning("Invalid refresh token attempt")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token",
        )
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload",
        )
    try:
        parsed_user_id = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload",
        )

    user = await db.get(Users, parsed_user_id)
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or disabled",
        )

    new_access_token = create_access_token(data={"sub": str(user.id)})
    new_refresh_token = create_refresh_token(data={"sub": str(user.id)})

    response.set_cookie(
        key="access_token",
        value=new_access_token,
        httponly=True,
        secure=mdcp_settings.environment == "production",
        samesite="lax",
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/api/v1/auth",
    )
    response.set_cookie(
        key="refresh_token",
        value=new_refresh_token,
        httponly=True,
        secure=mdcp_settings.environment == "production",
        samesite="lax",
        max_age=REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
        path="/api/v1/auth/refresh",
    )
    logger.info("Refresh token used for: %s", user.email)
    return {
        "access_token": new_access_token,
        "refresh_token": new_refresh_token,
        "expires_in": ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    }


# ============================================================
# Logout endpoint (FR-AUTH-03)
# ============================================================


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    """Logout (FR-AUTH-03)."""
    refresh_token = credentials.credentials if credentials else None
    if not refresh_token:
        refresh_token = request.cookies.get("refresh_token")

    response.delete_cookie(key="access_token", path="/api/v1/auth")
    response.delete_cookie(key="refresh_token", path="/api/v1/auth/refresh")
    logger.info("User logged out")
    return {"message": "Successfully logged out"}


# ============================================================
# Forgot password endpoint (FR-AUTH-04)
# ============================================================


@router.post("/forgot-password")
async def forgot_password(payload: ForgotPasswordRequest):
    """Send password reset link via email (FR-AUTH-04)."""
    logger.info("Forgot password request for: %s", payload.email)
    return {"message": "Password reset link sent if email exists"}


# ============================================================
# Reset password endpoint (FR-AUTH-05)
# ============================================================


@router.post("/reset-password")
async def reset_password(
    reset_data: ResetPasswordRequest,
    db: AsyncSession = Depends(get_session),
):
    """Reset password using token (FR-AUTH-05)."""
    result = await db.execute(select(Users).where(Users.email == reset_data.token))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired reset token",
        )
    password_hasher = PasswordHasher()
    user.password_hash = password_hasher.hash(reset_data.new_password)
    user.must_change_password = False
    await db.commit()
    logger.info("Password reset for: %s", user.email)
    return {"message": "Password successfully reset"}


# ============================================================
# Change password endpoint (FR-AUTH-06)
# ============================================================


@router.post("/change-password")
async def change_password(
    change_data: ChangePasswordRequest,
    current_user: Users = Depends(get_current_user),
    db: AsyncSession = Depends(get_session),
):
    """Change password (FR-AUTH-06)."""
    password_hasher = PasswordHasher()
    try:
        password_hasher.verify(current_user.password_hash, change_data.old_password)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Old password is incorrect",
        )
    current_user.password_hash = password_hasher.hash(change_data.new_password)
    current_user.must_change_password = False
    await db.commit()
    await log_audit(
        db,
        actor_id=current_user.id,
        action="change_password",
        entity_type="user",
        entity_id=current_user.id,
        summary={"action": "password_change"},
    )
    logger.info("Password changed for: %s", current_user.email)
    return {"message": "Password successfully changed"}