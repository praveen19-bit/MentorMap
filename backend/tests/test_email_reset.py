"""Email password reset (SMTP) + pending reset requests (admin).

Two paths, both honest:
- SMTP NOT configured (default): forgot-password logs the request and
  tells the user to contact an admin; no token is issued, no email is
  claimed. POST /auth/reset-password still rejects unknown tokens.
- SMTP configured: forgot-password issues a single-use time-limited
  token and emails a real reset link; POST /auth/reset-password
  consumes it. The SMTP server is faked in-process (no network, no
  real provider) by monkeypatching ``smtplib.SMTP`` in
  ``app.services.email``.

Also covers GET /api/v1/admin/password-reset-requests: a request is
pending until the admin resets that user (or the user changes their
password), and unknown identifiers stay pending.
"""
from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import ClassVar

import pytest
from app.config import settings
from app.store import store
from conftest import STUDENT_EMAIL, admin_headers, login
from tests.conftest import STUDENT_PASSWORD

NEW_PASSWORD = "BrandNewPass123!"


class FakeSMTP:
    """In-process stand-in for smtplib.SMTP: records sent messages."""

    instances: ClassVar[list[FakeSMTP]] = []

    def __init__(self, host, port, timeout=None):
        self.host = host
        self.port = port
        self.sent: list[dict[str, str]] = []
        FakeSMTP.instances.append(self)

    def ehlo(self):
        return None

    def has_extn(self, name):
        return False

    def starttls(self):
        return None

    def login(self, user, password):
        self.user = user

    def send_message(self, msg):
        self.sent.append(
            {"from": msg["From"], "to": msg["To"], "subject": msg["Subject"], "body": msg.get_content()}
        )

    def quit(self):
        return None


@pytest.fixture()
def smtp(monkeypatch):
    """Configure SMTP against the fake server; returns the fake class."""
    FakeSMTP.instances.clear()
    monkeypatch.setattr(settings, "smtp_host", "localhost")
    monkeypatch.setattr(settings, "smtp_port", 1025)
    monkeypatch.setattr(settings, "smtp_user", "noreply@college.edu.in")
    monkeypatch.setattr(settings, "smtp_pass", "")
    monkeypatch.setattr(settings, "smtp_from", "noreply@college.edu.in")
    monkeypatch.setattr(settings, "app_url", "https://portal.example.test")
    monkeypatch.setattr("app.services.email.smtplib.SMTP", FakeSMTP)
    return FakeSMTP


def _sent_messages() -> list[dict[str, str]]:
    return [m for inst in FakeSMTP.instances for m in inst.sent]


def _extract_token(body: str) -> str:
    for line in body.splitlines():
        line = line.strip()
        if line.startswith("https://portal.example.test/reset-password?token="):
            return line.split("token=", 1)[1]
    raise AssertionError(f"no reset link in email body:\n{body}")


# --- SMTP not configured (default) -----------------------------------------

def test_forgot_password_without_smtp_is_honest(client):
    resp = client.post("/api/v1/auth/forgot-password", json={"email": STUDENT_EMAIL})
    assert resp.status_code == 200, resp.text
    assert "not available yet" in resp.json()["message"]
    assert "contact your administrator" in resp.json()["message"]
    # No token issued, nothing emailed.
    assert store.password_reset_tokens == {}
    assert FakeSMTP.instances == []
    # But the request IS recorded for admins.
    assert any(
        e["action"] == "password_reset_requested" and e["actor"] == STUDENT_EMAIL
        for e in store.audit_logs
    )


def test_forgot_password_unknown_email_says_not_found(client):
    # Follow-up (live Neon read 2026-12-09): unknown identifiers are
    # told plainly with a 404 — the admin signs in with the bare username
    # "admin", and users who try the wrong address need to know the
    # account was not found instead of waiting for an email that will
    # never come. Still audit-logged (action "password_reset_unknown",
    # so it does not pollute the pending-requests list); no token issued.
    # (Integration decision 2026-12-09: 404, not 200 — see
    # test_admin_identity.py, which asserts the same behaviour.)
    resp = client.post("/api/v1/auth/forgot-password", json={"email": "nobody@college.edu.in"})
    assert resp.status_code == 404
    assert "No account found" in resp.json()["detail"]
    assert "admin" in resp.json()["detail"]
    assert store.password_reset_tokens == {}
    assert any(
        e["action"] == "password_reset_unknown" and e["actor"] == "nobody@college.edu.in"
        for e in store.audit_logs
    )


def test_reset_password_rejects_unknown_token(client):
    resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": "no-such-token", "new_password": NEW_PASSWORD},
    )
    assert resp.status_code == 400
    assert "Invalid or expired" in resp.json()["detail"]


# --- SMTP configured ---------------------------------------------------------

def test_forgot_password_with_smtp_emails_real_link(client, smtp):
    resp = client.post("/api/v1/auth/forgot-password", json={"email": STUDENT_EMAIL})
    assert resp.status_code == 200, resp.text
    assert "reset link has been sent" in resp.json()["message"]
    assert len(store.password_reset_tokens) == 1
    # Exactly one email, to the student's real address, with a link.
    messages = _sent_messages()
    assert len(messages) == 1
    assert messages[0]["to"] == STUDENT_EMAIL
    assert "password reset" in messages[0]["subject"].lower()
    token = _extract_token(messages[0]["body"])
    assert token
    # Only the token HASH is stored — never the raw token.
    blob = str(store.password_reset_tokens)
    assert token not in blob
    return token


def test_reset_password_full_flow(client, smtp):
    token = test_forgot_password_with_smtp_emails_real_link(client, smtp)
    resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": token, "new_password": NEW_PASSWORD},
    )
    assert resp.status_code == 200, resp.text
    assert "reset successfully" in resp.json()["message"]
    # Token is single-use: replaying it fails.
    resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": token, "new_password": "AnotherPass123!"},
    )
    assert resp.status_code == 400
    # And the new password works for login.
    headers = login(client, STUDENT_EMAIL, NEW_PASSWORD)
    assert headers["Authorization"].startswith("Bearer ")


def test_reset_token_reissue_replaces_old_token(client, smtp):
    client.post("/api/v1/auth/forgot-password", json={"email": STUDENT_EMAIL})
    first_token = _extract_token(_sent_messages()[-1]["body"])
    client.post("/api/v1/auth/forgot-password", json={"email": STUDENT_EMAIL})
    assert len(store.password_reset_tokens) == 1  # at most one live token per user
    second_token = _extract_token(_sent_messages()[-1]["body"])
    assert second_token != first_token
    resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": first_token, "new_password": NEW_PASSWORD},
    )
    assert resp.status_code == 400  # revoked by the reissue
    resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": second_token, "new_password": NEW_PASSWORD},
    )
    assert resp.status_code == 200


def test_reset_token_expired_is_rejected(client, smtp, monkeypatch):
    monkeypatch.setattr(settings, "password_reset_token_expire_minutes", 0)
    client.post("/api/v1/auth/forgot-password", json={"email": STUDENT_EMAIL})
    token = _extract_token(_sent_messages()[-1]["body"])
    # Force the stored record past expiry (belt and braces: the 0-minute
    # expiry above already makes it expire immediately).
    for rec in store.password_reset_tokens.values():
        rec["expires_at"] = (datetime.now(UTC) - timedelta(minutes=1)).isoformat()
    resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": token, "new_password": NEW_PASSWORD},
    )
    assert resp.status_code == 400
    # Old password still works.
    login(client, STUDENT_EMAIL, STUDENT_PASSWORD)


def test_forgot_password_smtp_failure_stays_generic(client, smtp, monkeypatch):
    class BrokenSMTP(FakeSMTP):
        def send_message(self, msg):
            raise ConnectionError("mail server down")

    monkeypatch.setattr("app.services.email.smtplib.SMTP", BrokenSMTP)
    resp = client.post("/api/v1/auth/forgot-password", json={"email": STUDENT_EMAIL})
    # Still the generic message — a broken mail server must not leak
    # whether the address exists.
    assert resp.status_code == 200
    assert "reset link has been sent" in resp.json()["message"]
    # But the failure is audit-logged for admins to see.
    assert any(e["action"] == "password_reset_email_failed" for e in store.audit_logs)
    # And the request is still pending for admins (task 9).
    admin = admin_headers(client)
    pending = client.get("/api/v1/admin/password-reset-requests", headers=admin)
    assert pending.status_code == 200
    assert any(i["identifier"] == STUDENT_EMAIL for i in pending.json()["items"])


# --- Pending reset requests (admin) ------------------------------------------

def test_password_reset_requests_pending_then_resolved(client):
    admin = admin_headers(client)
    # No SMTP: the request is recorded and pending.
    client.post("/api/v1/auth/forgot-password", json={"email": STUDENT_EMAIL})
    # Unknown identifier gets a 404 and is audit-logged as
    # "password_reset_unknown" — it is NOT an actionable pending request
    # (there is no account to reset), so it must not appear in the
    # pending list; it stays visible in the audit log instead.
    ghost = client.post("/api/v1/auth/forgot-password", json={"email": "ghost@college.edu.in"})
    assert ghost.status_code == 404
    resp = client.get("/api/v1/admin/password-reset-requests", headers=admin)
    assert resp.status_code == 200, resp.text
    items = resp.json()["items"]
    assert resp.json()["total"] == 1
    by_id = {i["identifier"]: i for i in items}
    assert by_id[STUDENT_EMAIL]["user_id"] == "1RV23CS014"
    assert by_id[STUDENT_EMAIL]["status"] == "pending"
    assert "ghost@college.edu.in" not in by_id
    assert any(
        e["action"] == "password_reset_unknown" and e["actor"] == "ghost@college.edu.in"
        for e in store.audit_logs
    )

    # Admin resets the student's password -> request leaves the list.
    reset = client.post(
        "/api/v1/admin/users/1RV23CS014/reset-password", headers=admin
    )
    assert reset.status_code == 200, reset.text
    resp = client.get("/api/v1/admin/password-reset-requests", headers=admin)
    assert resp.json()["items"] == []

    # A repeat request reappears (latest request only, no duplicates).
    client.post("/api/v1/auth/forgot-password", json={"email": STUDENT_EMAIL})
    client.post("/api/v1/auth/forgot-password", json={"email": STUDENT_EMAIL})
    resp = client.get("/api/v1/admin/password-reset-requests", headers=admin)
    assert resp.json()["total"] == 1
    assert len([i for i in resp.json()["items"] if i["identifier"] == STUDENT_EMAIL]) == 1


def test_password_reset_requests_requires_admin(client):
    resp = client.get("/api/v1/admin/password-reset-requests", headers={"Authorization": "Bearer x"})
    assert resp.status_code in (401, 403)
    student = login(client, STUDENT_EMAIL, STUDENT_PASSWORD)
    resp = client.get("/api/v1/admin/password-reset-requests", headers=student)
    assert resp.status_code == 403


# --- Defensive: upgrade-on-login for legacy hashes -------------------------
# A live read of production (2026-12-09) showed NO weak hashes exist
# there (all 1,159 users on 100,000 iterations), so this is a defensive
# test only — it proves a stale 1,000-iteration hash would still let
# its owner in and be upgraded, not that any live login was broken.

def _legacy_hash(password: str, iterations: int = 1_000) -> str:
    import hashlib
    import os

    salt = os.urandom(16).hex()
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), iterations).hex()
    return f"{iterations}${salt}${dk}"


def test_legacy_hash_login_upgrades_on_success(client):
    user = store.users_by_id["1RV23CS014"]
    user["password_hash"] = _legacy_hash(STUDENT_PASSWORD, 1_000)
    user["must_change_password"] = False
    resp = client.post(
        "/api/v1/auth/login", json={"email": STUDENT_EMAIL, "password": STUDENT_PASSWORD}
    )
    assert resp.status_code == 200, resp.text
    # Upgraded to the current format (two-part salt$dk, 100,000 iters).
    assert user["password_hash"] != _legacy_hash(STUDENT_PASSWORD, 1_000)
    assert len(user["password_hash"].split("$")) == 2
    assert any(e["action"] == "password_hash_upgraded" for e in store.audit_logs)
    # Still logs in afterwards.
    login(client, STUDENT_EMAIL, STUDENT_PASSWORD)


def test_legacy_hash_wrong_password_still_fails(client):
    user = store.users_by_id["1RV23CS014"]
    user["password_hash"] = _legacy_hash(STUDENT_PASSWORD, 1_000)
    user["must_change_password"] = False
    resp = client.post(
        "/api/v1/auth/login", json={"email": STUDENT_EMAIL, "password": "WrongPass123!"}
    )
    assert resp.status_code == 401
    # Hash untouched — no upgrade without a verified password.
    assert user["password_hash"].startswith("1000$")
