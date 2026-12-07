"""MDCP security module.

Handles password hashing (argon2), JWT token creation and verification,
token rotation, and password change management.
"""
from __future__ import annotations

import json
import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import settings
from ..models.mdcp_models import Users, RefreshTokens
from ..core.access import log_audit

ACCESS_TOKEN_EXPIRE_MINUTES = settings.access_token_expire_minutes
REFRESH_TOKEN_EXPIRE_DAYS = settings.refresh_token_expire_days

# Module-level hasher instance
_hasher: Optional[PasswordHasher] = None


def get_hasher() -> PasswordHasher:
    """Get or create the PasswordHasher instance."""
    global _hasher
    if _hasher is None:
        _hasher = PasswordHasher()
    return _hasher


# ============================================================
# JWT token utilities
# ============================================================

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Create a JWT access token."""
    import jwt
    
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    
    if expires_delta:
        expire = now + expires_delta
    else:
        expire = now + timedelta(minutes=15)  # Default 15 minutes
    
    to_encode.update({"exp": expire, "iat": now, "jti": str(uuid.uuid4())})
    
    secret_key = settings.secret_key
    algorithm = settings.algorithm
    
    encoded_jwt = jwt.encode(to_encode, secret_key, algorithm=algorithm)
    return encoded_jwt


def create_refresh_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """Create a JWT refresh token."""
    import jwt
    
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    
    if expires_delta:
        expire = now + expires_delta
    else:
        expire = now + timedelta(days=7)  # Default 7 days
    
    to_encode.update({"exp": expire, "iat": now, "jti": str(uuid.uuid4()), "type": "refresh"})
    
    secret_key = settings.secret_key
    algorithm = settings.algorithm
    
    encoded_jwt = jwt.encode(to_encode, secret_key, algorithm=algorithm)
    return encoded_jwt


def decode_token(token: str) -> Optional[dict]:
    """Decode and verify a JWT token."""
    import jwt
    
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
        return payload
    except jwt.ExpiredSignatureError:
        return None
    except jwt.InvalidTokenError:
        return None


def verify_refresh_token(token: str) -> Optional[dict]:
    """Verify a refresh token specifically."""
    payload = decode_token(token)
    if payload and payload.get("type") == "refresh":
        return payload
    return None


# ============================================================
# User authentication
# ============================================================


async def authenticate_user(db: AsyncSession, email: str, password: str) -> Optional[Users]:
    """Authenticate a user by email and password."""
    from sqlalchemy import select
    
    result = await db.execute(select(Users).where(Users.email == email))
    user = result.scalar_one_or_none()
    
    if not user or not user.is_active:
        return None
    
    hasher = get_hasher()
    try:
        hasher.verify(user.password_hash, password)
        return user
    except VerifyMismatchError:
        return None


# ============================================================
# Password utilities
# ============================================================


async def hash_password(password: str) -> str:
    """Hash a password using argon2."""
    hasher = get_hasher()
    return hasher.hash(password)


async def verify_password_hash(hashed: str, plain: str) -> bool:
    """Verify a password against its hash."""
    hasher = get_hasher()
    try:
        hasher.verify(hashed, plain)
        return True
    except VerifyMismatchError:
        return False


# ============================================================
# Audit logging
# ============================================================


async def log_auth_failure(
    db: AsyncSession,
    email: str,
    reason: str,
    ip_address: Optional[str] = None,
    user_agent: Optional[str] = None,
):
    """Log authentication failure in audit_logs."""
    from ..models.mdcp_models import AuditLogs
    
    await db.execute(
        AuditLogs.__table__.insert().values(
            actor_id=None,  # Unknown actor
            action="login_failed",
            entity_type="user",
            entity_id=None,
            summary=json.dumps({
                "email": email,
                "reason": reason,
                "ip": ip_address,
                "user_agent": user_agent,
            }),
            created_at=datetime.now(timezone.utc),
        )
    )


async def log_auth_success(
    db: AsyncSession,
    user: Users,
    action: str = "login_success",
    ip_address: Optional[str] = None,
    user_agent: Optional[str] = None,
):
    """Log authentication success in audit_logs."""
    from ..models.mdcp_models import AuditLogs
    
    await db.execute(
        AuditLogs.__table__.insert().values(
            actor_id=user.id,
            action=action,
            entity_type="user",
            entity_id=user.id,
            summary=json.dumps({
                "email": user.email,
                "role": user.role,
                "ip": ip_address,
                "user_agent": user_agent,
            }),
            created_at=datetime.now(timezone.utc),
        )
    )