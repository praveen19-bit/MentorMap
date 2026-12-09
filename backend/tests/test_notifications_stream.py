"""Notifications SSE stream + Sentry init (monitoring).

The SSE endpoint sends one ``snapshot`` event with the caller's unread
notifications, then heartbeats. Starlette's TestClient cannot consume
an open-ended stream (its portal waits for the response to finish),
so these tests drive the endpoint function directly and read the first
chunk off the response's body iterator. The live behaviour was also
verified against a real uvicorn server (curl): the snapshot arrives
immediately. Sentry is a no-op when SENTRY_DSN is unset; init is
exercised directly with a monkeypatched settings value and a stubbed
sentry_sdk module.
"""
from __future__ import annotations

import asyncio
import json
import sys
import types

from app import monitoring
from app.config import settings
from app.routers.notifications import notifications_stream
from starlette.requests import Request
from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, STUDENT_EMAIL, STUDENT_PASSWORD


def _token_for(client, email, password) -> str:
    resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def _first_chunk(token: str) -> str:
    """Drive the SSE endpoint directly and return its first chunk."""
    scope = {
        "type": "http",
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": "/api/v1/notifications/stream",
        "headers": [],
        "query_string": b"",
    }
    request = Request(scope)
    response = asyncio.run(notifications_stream(request, token=token))
    assert response.media_type == "text/event-stream"
    try:
        chunk = asyncio.run(response.body_iterator.__anext__())
    finally:
        asyncio.run(response.body_iterator.aclose())
    return chunk


def test_stream_snapshot_for_student(client):
    token = _token_for(client, STUDENT_EMAIL, STUDENT_PASSWORD)
    chunk = _first_chunk(token)
    assert chunk.startswith("data: ")
    payload = json.loads(chunk[len("data: "):])
    assert payload["type"] == "snapshot"
    # The demo seed has 2 unread notifications for the student
    # (N1, N2 addressed to 1RV23CS014) + N3 for "all" (read).
    assert payload["unread_count"] == 2
    assert {n["id"] for n in payload["notifications"]} == {"N1", "N2", "N3"}


def test_stream_requires_valid_token(client):
    # 401s return before any stream starts, so a plain GET works.
    resp = client.get("/api/v1/notifications/stream")
    assert resp.status_code == 401
    resp = client.get("/api/v1/notifications/stream?token=junk")
    assert resp.status_code == 401
    # A refresh token is not an access token.
    login_resp = client.post(
        "/api/v1/auth/login", json={"email": STUDENT_EMAIL, "password": STUDENT_PASSWORD}
    )
    refresh = login_resp.json()["refresh_token"]
    resp = client.get(f"/api/v1/notifications/stream?token={refresh}")
    assert resp.status_code == 401


def test_stream_for_admin_sees_all_notifications(client):
    token = _token_for(client, ADMIN_EMAIL, ADMIN_PASSWORD)
    chunk = _first_chunk(token)
    payload = json.loads(chunk[len("data: "):])
    # Admin has no personal notifications; N3 ("all") is visible.
    assert {n["id"] for n in payload["notifications"]} == {"N3"}


def test_sentry_noop_when_dsn_unset(monkeypatch):
    monkeypatch.setattr(settings, "sentry_dsn", "")
    assert monitoring.init_sentry() is False


def test_sentry_init_when_dsn_set(monkeypatch):
    calls: dict = {}
    stub = types.ModuleType("sentry_sdk")
    stub.init = lambda **kwargs: calls.update(kwargs)
    monkeypatch.setitem(sys.modules, "sentry_sdk", stub)
    monkeypatch.setattr(settings, "sentry_dsn", "https://public@sentry.example.test/1")
    assert monitoring.init_sentry() is True
    assert calls["dsn"] == "https://public@sentry.example.test/1"


def test_sentry_missing_sdk_warns_but_starts(monkeypatch):
    monkeypatch.setattr(settings, "sentry_dsn", "https://public@sentry.example.test/1")
    monkeypatch.delitem(sys.modules, "sentry_sdk", raising=False)
    # sentry_sdk is genuinely installed in this venv; force the
    # ImportError path by blocking the import.
    import builtins

    real_import = builtins.__import__

    def fake_import(name, *args, **kwargs):
        if name == "sentry_sdk":
            raise ImportError("No module named 'sentry_sdk'")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", fake_import)
    assert monitoring.init_sentry() is False
