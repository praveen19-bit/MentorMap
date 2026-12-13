"""Single-use, time-limited password-reset tokens.

Tokens are random (``secrets.token_urlsafe``) and only their SHA-256
hash is stored, in ``store.password_reset_tokens`` (persisted inside
the single JSON blob like everything else). A token is consumed by
deleting its record, so it can never be reused; expired tokens are
deleted on sight. The raw token is returned to the caller exactly
once (to be emailed) and is never logged.
"""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from ..config import settings
from ..store import utc_now_iso


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def issue_reset_token(store: Any, user: dict[str, Any]) -> str:
    """Create a reset token for ``user`` and store its hash.

    Any previous outstanding token for the same user is revoked, so
    there is at most one live token per user. Returns the raw token.
    """
    user_id = user["id"]
    for key, rec in list(store.password_reset_tokens.items()):
        if rec.get("user_id") == user_id:
            del store.password_reset_tokens[key]
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(
        minutes=int(settings.password_reset_token_expire_minutes or 60)
    )
    store.password_reset_tokens[_hash_token(token)] = {
        "user_id": user_id,
        "email": user.get("email", ""),
        "created_at": utc_now_iso(),
        "expires_at": expires_at.isoformat(),
    }
    return token


def consume_reset_token(store: Any, token: str) -> Optional[dict[str, Any]]:
    """Validate ``token`` and consume it (single use).

    Returns the user dict on success, or ``None`` when the token is
    unknown, expired, or the user no longer exists. Expired records
    are deleted.
    """
    key = _hash_token((token or "").strip())
    rec = store.password_reset_tokens.get(key)
    if rec is None:
        return None
    del store.password_reset_tokens[key]
    try:
        expires_at = datetime.fromisoformat(rec.get("expires_at", ""))
    except ValueError:
        return None
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) > expires_at:
        return None
    return store.users_by_id.get(rec.get("user_id"))
