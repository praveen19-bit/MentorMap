"""Login lockout + rate-limit behaviour (PRD §11 / audit 3.x).

The production rule is 5 failed logins per 15 min per IP+email, then
429; a successful login clears the counter. conftest.py raises the
coarse slowapi login cap for the suite (1000/15min per IP), so the
429s asserted here come from the lockout in ``app.security``, not
from slowapi.

The in-memory lockout table is process-global and keyed by
``IP|email``, so every end-to-end case uses its own email address and
clears its key afterwards — otherwise a lockout in one test would 429
a later test that logs in as the same user.
"""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.security import (
    LOGIN_LOCKOUT_MAX_ATTEMPTS,
    _failed_logins,
    _lockout_key,
    clear_failed_logins,
    is_login_locked_out,
    record_failed_login,
)
from conftest import STUDENT_EMAIL, STUDENT_PASSWORD

IP = "203.0.113.7"  # TEST-NET-3; the helpers take the IP explicitly.
PROBE_EMAIL = "firstlogin.student@rvce.edu.in"  # seed account 1RV23CS099
PROBE_PASSWORD = "Student@123"


def _fail(client, email, password="Wrong123"):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password})


def _clear(email):
    # TestClient's IP is "testclient"; clear that key too.
    clear_failed_logins("testclient", email)
    clear_failed_logins(IP, email)


# --- helper-level -----------------------------------------------------------


def test_lockout_helpers_threshold_and_clear():
    email = "helper.probe@rvce.edu.in"
    assert not is_login_locked_out(IP, email)
    for _ in range(LOGIN_LOCKOUT_MAX_ATTEMPTS - 1):
        record_failed_login(IP, email)
        assert not is_login_locked_out(IP, email)
    record_failed_login(IP, email)
    assert is_login_locked_out(IP, email)
    clear_failed_logins(IP, email)
    assert not is_login_locked_out(IP, email)


def test_lockout_key_is_per_ip_and_email():
    email_a, email_b = "a@rvce.edu.in", "b@rvce.edu.in"
    other_ip = "198.51.100.9"
    for _ in range(LOGIN_LOCKOUT_MAX_ATTEMPTS):
        record_failed_login(IP, email_a)
    assert is_login_locked_out(IP, email_a)
    # Same email from a different IP is not locked…
    assert not is_login_locked_out(other_ip, email_a)
    # …and a different email from the same IP is not locked.
    assert not is_login_locked_out(IP, email_b)
    clear_failed_logins(IP, email_a)


def test_lockout_key_normalises_email_case_and_whitespace():
    # Five failures recorded under mixed-case / padded variants all
    # land on the same normalised key.
    for variant in ("Mixed.Case@RVCE.edu.in", "  mixed.case@rvce.edu.in",
                    "MIXED.CASE@RVCE.EDU.IN", "mixed.case@rvce.edu.in ",
                    "Mixed.Case@Rvce.Edu.In"):
        record_failed_login(IP, variant)
    assert is_login_locked_out(IP, "mixed.case@rvce.edu.in")
    clear_failed_logins(IP, "MIXED.CASE@rvce.edu.in")
    assert not is_login_locked_out(IP, "mixed.case@rvce.edu.in")


def test_stale_attempts_outside_the_window_do_not_lock_out():
    email = "stale.probe@rvce.edu.in"
    old = datetime.now(UTC) - timedelta(minutes=16)
    _failed_logins[_lockout_key(IP, email)].extend([old] * LOGIN_LOCKOUT_MAX_ATTEMPTS)
    # All five attempts are older than the 15-minute window: pruned.
    assert not is_login_locked_out(IP, email)
    # One fresh failure after pruning leaves exactly one attempt.
    record_failed_login(IP, email)
    assert not is_login_locked_out(IP, email)
    clear_failed_logins(IP, email)


# --- end-to-end (one real lockout case + the clear-on-success case) --------


def test_five_failed_logins_trigger_429(client):
    # Distinct address: test_auth_rbac.py already banks one failure
    # for nobody@rvce.edu.in, and the lockout table is process-global.
    email = "lockout.probe2@rvce.edu.in"  # unknown account: 401s, then 429
    _clear(email)
    try:
        for i in range(LOGIN_LOCKOUT_MAX_ATTEMPTS):
            assert _fail(client, email).status_code == 401, i
        resp = _fail(client, email)
        assert resp.status_code == 429, resp.text
        assert "Too many failed login attempts" in resp.json()["detail"]
        # The 429 does not leak whether the account exists: a known
        # account's 6th failure looks identical (see next test's probe).
    finally:
        _clear(email)


def test_locked_out_account_stays_locked_even_with_right_password(client):
    _clear(PROBE_EMAIL)
    try:
        for _ in range(LOGIN_LOCKOUT_MAX_ATTEMPTS):
            assert _fail(client, PROBE_EMAIL).status_code == 401
        # Correct password while locked out is still a 429.
        resp = client.post("/api/v1/auth/login",
                           json={"email": PROBE_EMAIL, "password": PROBE_PASSWORD})
        assert resp.status_code == 429, resp.text
    finally:
        _clear(PROBE_EMAIL)
    # After the clear (what the window expiry does in production),
    # the same credentials log in again.
    resp = client.post("/api/v1/auth/login",
                       json={"email": PROBE_EMAIL, "password": PROBE_PASSWORD})
    assert resp.status_code == 200, resp.text


def test_successful_login_clears_the_failure_counter(client):
    _clear(PROBE_EMAIL)
    try:
        # Four failures, then a success: the counter resets.
        for _ in range(LOGIN_LOCKOUT_MAX_ATTEMPTS - 1):
            assert _fail(client, PROBE_EMAIL).status_code == 401
        resp = client.post("/api/v1/auth/login",
                           json={"email": PROBE_EMAIL, "password": PROBE_PASSWORD})
        assert resp.status_code == 200, resp.text
        # Five more failures after the reset are still just 401s — the
        # lockout only fires on the *next* attempt once five are banked…
        for _ in range(LOGIN_LOCKOUT_MAX_ATTEMPTS):
            assert _fail(client, PROBE_EMAIL).status_code == 401
        # …and only then does the account lock.
        assert _fail(client, PROBE_EMAIL).status_code == 429
    finally:
        _clear(PROBE_EMAIL)


def test_unauthenticated_reset_password_is_rejected(client):
    # The old unauthenticated reset (audit §3.1) is gone: the endpoint
    # now takes a single-use emailed token, not an email. A reset
    # attempt with no token must fail, and the account must still log
    # in with its real password afterwards.
    resp = client.post("/api/v1/auth/reset-password",
                       json={"email": STUDENT_EMAIL, "new_password": "Hacked123!"})
    assert resp.status_code in (400, 422), resp.status_code
    resp = client.post("/api/v1/auth/reset-password",
                       json={"token": "no-such-token", "new_password": "Hacked123!"})
    assert resp.status_code == 400, resp.status_code
    resp = client.post("/api/v1/auth/login",
                       json={"email": STUDENT_EMAIL, "password": STUDENT_PASSWORD})
    assert resp.status_code == 200, resp.text
