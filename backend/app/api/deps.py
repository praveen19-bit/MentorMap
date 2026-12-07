"""MDCP API dependencies.

Dependency injection for database sessions, current user, role validation,
and other per-endpoint requirements.
"""
from __future__ import annotations

import uuid
from typing import Generator, Optional

from fastapi import Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_session, init_db
from ..core.security import decode_token, authenticate_user
from ..models.mdcp_models import Users


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_session),
) -> Users:
    """Get the current authenticated user from the access token cookie.
    
    Reads the access token from the httpOnly cookie, decodes it,
    and returns the corresponding user. Raises 401 if not authenticated.
    """
    # Try to get access token from cookie
    access_token = request.cookies.get("access_token")
    
    if not access_token:
        # Try Authorization header as fallback
        authorization = request.headers.get("Authorization", "")
        if authorization.startswith("Bearer "):
            access_token = authorization[7:]
    
    if not access_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated: no access token",
        )
    
    # Decode token
    payload = decode_token(access_token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token",
        )
    
    user_id: str = payload.get("sub")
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
            detail="Invalid user ID in token",
        )

    # Get user from database
    user = await db.get(Users, parsed_user_id)
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or disabled",
        )
    
    return user


async def get_optional_current_user(
    request: Request,
    db: AsyncSession = Depends(get_session),
) -> Optional[Users]:
    """Get current user if authenticated, otherwise return None.
    
    Used for endpoints that work for both authenticated and unauthenticated users.
    """
    try:
        return await get_current_user(request, db)
    except HTTPException:
        return None


# Role-based dependencies


def require_role(*allowed_roles: str):
    """Dependency factory that checks if the current user has one of the allowed roles.
    
    Usage: Depends(require_role("admin", "department_head"))
    """
    async def dependency(current_user: Users = Depends(get_current_user)):
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{current_user.role}' not authorized. Required: {', '.join(allowed_roles)}",
            )
        return current_user
    return dependency


def require_student_role():
    """Dependency to ensure current user is a student."""
    return require_role("student")


def require_mentor_role():
    """Dependency to ensure current user is a mentor."""
    return require_role("mentor")


def require_department_head_role():
    """Dependency to ensure current user is a department head."""
    return require_role("department_head")


def require_admin_role():
    """Dependency to ensure current user is an admin."""
    return require_role("admin")


# Team and student scoping dependencies


async def get_visible_team_ids_for_user(
    db: AsyncSession,
    user: Users,
) -> set:
    """Get team IDs visible to the given user based on their role."""
    from ..core.access import get_visible_team_ids
    return await get_visible_team_ids(db, user)


async def get_visible_student_ids_for_user(
    db: AsyncSession,
    user: Users,
) -> set:
    """Get student IDs visible to the given user based on their role."""
    from ..core.access import get_visible_student_ids
    return await get_visible_student_ids(db, user)


# Export commonly used dependencies
__all__ = [
    "get_current_user",
    "get_optional_current_user",
    "require_role",
    "require_student_role",
    "require_mentor_role",
    "require_department_head_role",
    "require_admin_role",
    "get_visible_team_ids_for_user",
    "get_visible_student_ids_for_user",
]