"""Admin identity / discoverability (2026-12-09 follow-up).

Verified against production Neon (read-only): the sole admin is
ADM-001, name "Admin", login email literally "admin" — NOT
admin@college.edu.in. The earlier login failure was a wrong identifier,
not a weak hash (all 1,159 prod users have 100,000-iteration hashes).
No credentials are changed or invented here; these tests pin the
backend behaviour for that identity shape:
- login accepts the plain login name "admin";
- login with the guessed admin@college.edu.in fails (no such account);
- forgot-password says plainly when an identifier has no account;
- GET /auth/signin-help states the identifier format per role.
The Admin Users *page* wording is frontend work (flagged to the
frontend worker); the backend exposes the data + help text for it.
"""
from __future__ import annotations

from app.store import store
from conftest import ADMIN_PASSWORD


def _make_production_shaped_admin() -> None:
    """Reshape the demo admin into the production shape: login name
    literally "admin", name "Admin". Password unchanged (Admin@123)."""
    admin = store.users_by_id["ADM-001"]
    admin["name"] = "Admin"
    store.change_user_email("ADM-001", "admin")


def test_admin_logs_in_with_plain_login_name_admin(client):
    _make_production_shaped_admin()
    resp = client.post("/api/v1/auth/login", json={"email": "admin", "password": ADMIN_PASSWORD})
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["id"] == "ADM-001"
    assert resp.json()["user"]["email"] == "admin"


def test_guessed_admin_email_fails_because_no_such_account(client):
    _make_production_shaped_admin()
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@college.edu.in", "password": ADMIN_PASSWORD},
    )
    assert resp.status_code == 401, resp.text


def test_forgot_password_unknown_identifier_says_so(client):
    resp = client.post(
        "/api/v1/auth/forgot-password", json={"email": "admin@college.edu.in"}
    )
    assert resp.status_code == 404, resp.text
    assert "No account found" in resp.json()["detail"]
    assert "admin" in resp.json()["detail"]  # points at the login-name issue
    entry = next(e for e in store.audit_logs if e["action"] == "password_reset_unknown")
    assert entry["actor"] == "admin@college.edu.in"


def test_forgot_password_known_identifier_still_directs_to_admin(client):
    resp = client.post(
        "/api/v1/auth/forgot-password", json={"email": "aarav.sharma@rvce.edu.in"}
    )
    assert resp.status_code == 200, resp.text
    assert "not available yet" in resp.json()["message"]
    assert any(e["action"] == "password_reset_requested" for e in store.audit_logs)


def test_signin_help_states_identifier_formats(client):
    resp = client.get("/api/v1/auth/signin-help")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert "roll number" in body["student"]
    assert "login name" in body["admin"]
    assert "email address" in body["admin"]
