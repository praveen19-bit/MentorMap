"""Real-time notifications: a lightweight server-sent events (SSE) stream.

``GET /api/v1/notifications/stream`` sends one ``snapshot`` event with
the caller's current unread notifications, then a ``: ping`` heartbeat
every 25 s to keep the connection (and any proxy) alive. Clients
reconnect on drop and get a fresh snapshot — there is no server-side
per-connection queue; the store is a single JSON blob, so a snapshot
on (re)connect is the honest shape. ``GET /api/v1/notifications``
(polling) remains the fallback and returns the same data.

Authentication: ``EventSource`` cannot set an ``Authorization``
header, so the access token is passed as a ``?token=`` query
parameter (the same JWT the login endpoint returns). The token is
validated exactly like a Bearer token and is never logged.
"""
from __future__ import annotations

import asyncio
import json
from typing import Any

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import StreamingResponse

from ..security import decode_token
from ..store import store

router = APIRouter(prefix="/notifications", tags=["Notifications"])

HEARTBEAT_SECONDS = 25


def _snapshot_payload(user: dict[str, Any]) -> dict[str, Any]:
    items = [n for n in store.notifications if n["userId"] in (user["id"], "all")]
    return {
        "type": "snapshot",
        "unread_count": len([n for n in items if n.get("unread")]),
        "notifications": items,
    }


@router.get("/stream")
async def notifications_stream(request: Request, token: str = "") -> StreamingResponse:
    payload = decode_token((token or "").strip())
    if not payload or payload.get("type") != "access":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or missing token")
    user = store.users_by_id.get(payload.get("sub", ""))
    if not user or not user.get("is_active", True):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or disabled")

    async def event_generator():
        yield f"data: {json.dumps(_snapshot_payload(user))}\n\n"
        while True:
            if await request.is_disconnected():
                break
            await asyncio.sleep(HEARTBEAT_SECONDS)
            yield ": ping\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
