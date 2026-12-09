"""Public (unauthenticated) endpoints.

Only aggregate counts are exposed here — never names, emails, IDs, or any
per-record data. The landing / sign-in page uses these counts instead of
hardcoded numbers. This endpoint is intentionally unauthenticated and
read-only.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from ..store import store

router = APIRouter(tags=["Public"])


@router.get("/public/stats")
def public_stats() -> dict[str, int]:
    """Aggregate portal counts for the public landing / sign-in page.

    Counts come from the live database-backed store, in the same style as
    the authenticated admin overview (``len(store.<collection>)``). No
    authentication, no per-record data, no PII.
    """
    return {
        "total_students": len(store.students),
        "total_teams": len(store.teams),
        "total_mentors": len(store.mentors),
        "total_departments": len(store.departments),
    }
