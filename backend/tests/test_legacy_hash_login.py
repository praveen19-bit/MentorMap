"""Legacy-hash login upgrade (2026-12-09) — DEFENSIVE measure only.

The old CSV importer seeded PBKDF2 hashes with 1,000 iterations. A
read-only check of production Neon on 2026-12-09 REFUTED the lockout
theory for that database: all 1,159 users there have 100,000-iteration
hashes, so no weak-hash lockout exists in prod. This upgrade-on-login
is kept purely as cheap defence for any other old database that does
still hold a weak hash: a verified legacy hash logs in AND is re-hashed
with current parameters immediately; wrong passwords and malformed
hashes still fail.
"""
from __future__ import annotations

import hashlib
import os

from app.security import clear_failed_logins, needs_rehash, verify_password
from app.store import store
from conftest import ADMIN_EMAIL, ADMIN_PASSWORD

LEGACY_PASSWORD = "Admin@123"


def _legacy_hash(password: str, iterations: int = 1000) -> str:
    """A hash in the old importer's format: ``<iters>$<salt>$<dk>``."""
    salt = os.urandom(16).hex()
    dk = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations
    ).hex()
    return f"{iterations}${salt}${dk}"


def _set_admin_hash(new_hash: str) -> None:
    admin = store.users_by_id["ADM-001"]
    admin["password_hash"] = new_hash


def test_legacy_1000_iteration_admin_can_log_in_and_hash_is_upgraded(client):
    """The seeded admin with a 1,000-iteration hash logs in (200) and
    the stored hash is upgraded to current parameters afterwards."""
    _set_admin_hash(_legacy_hash(LEGACY_PASSWORD))
    assert needs_rehash(store.users_by_id["ADM-001"]["password_hash"]) is True

    resp = client.post(
        "/api/v1/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["id"] == "ADM-001"

    upgraded = store.users_by_id["ADM-001"]["password_hash"]
    assert upgraded != _legacy_hash(LEGACY_PASSWORD)  # value changed (new salt)
    assert needs_rehash(upgraded) is False
    assert verify_password(LEGACY_PASSWORD, upgraded) is True
    # The upgraded hash is persisted: a fresh store (simulated restart)
    # loads it and the admin can still log in.
    store.save_to_db()
    from app.store import DataStore

    reloaded = DataStore()
    assert needs_rehash(reloaded.users_by_id["ADM-001"]["password_hash"]) is False
    assert verify_password(LEGACY_PASSWORD, reloaded.users_by_id["ADM-001"]["password_hash"]) is True
    resp2 = client.post(
        "/api/v1/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
    )
    assert resp2.status_code == 200, resp2.text


def test_legacy_hash_wrong_password_still_401_and_hash_not_upgraded(client):
    original = _legacy_hash(LEGACY_PASSWORD)
    _set_admin_hash(original)
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": ADMIN_EMAIL, "password": "WrongPassword123"},
    )
    assert resp.status_code == 401, resp.text
    # No upgrade on a failed login: the stored hash is untouched.
    assert store.users_by_id["ADM-001"]["password_hash"] == original
    assert needs_rehash(original) is True


def test_malformed_hash_still_rejected(client):
    for bad_hash in ("", "not-a-hash", "1$2", "abc$salt$dk", "0$salt$dk", "1000$$dk", "1000$salt$"):
        _set_admin_hash(bad_hash)
        assert verify_password(LEGACY_PASSWORD, bad_hash) is False
        assert needs_rehash(bad_hash) is False
        resp = client.post(
            "/api/v1/auth/login",
            json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        )
        assert resp.status_code == 401, (bad_hash, resp.text)
        assert store.users_by_id["ADM-001"]["password_hash"] == bad_hash
        # The login lockout (5 failures / IP+email) would 429 the next
        # case in this loop; clear it so each malformed hash is judged
        # on its own. TestClient presents as "testclient".
        clear_failed_logins("testclient", ADMIN_EMAIL.lower())


def test_current_hash_needs_no_rehash_and_verifies():
    from app.security import hash_password

    current = hash_password("SomePassword123")
    assert needs_rehash(current) is False
    assert verify_password("SomePassword123", current) is True
    assert verify_password("wrong", current) is False
    # A 10,000-iteration hash verifies but is below current parameters.
    legacy_10k = _legacy_hash("SomePassword123", iterations=10_000)
    assert verify_password("SomePassword123", legacy_10k) is True
    assert needs_rehash(legacy_10k) is True
