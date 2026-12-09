"""Upload-validation tests (audit §3.9 — extension allow-list)."""
from __future__ import annotations

from pathlib import Path

from conftest import admin_headers

BACKEND_DIR = Path(__file__).resolve().parents[1]


def test_upload_rejects_disallowed_extension(client):
    headers = admin_headers(client)
    for filename in ("evil.exe", "script.sh", "payload.bat", "noextension"):
        resp = client.post(
            "/api/v1/uploads",
            files={"file": (filename, b"fake-bytes", "application/octet-stream")},
            headers=headers,
        )
        assert resp.status_code == 400, (filename, resp.status_code, resp.text)
        assert "not allowed" in resp.text.lower()


def test_upload_accepts_allowed_extension(client):
    headers = admin_headers(client)
    resp = client.post(
        "/api/v1/uploads",
        files={"file": ("notes.pdf", b"%PDF-1.4 fake", "application/pdf")},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    key = resp.json()["key"]
    # Clean up the file the positive control wrote to backend/uploads/.
    uploaded = BACKEND_DIR / "uploads" / key
    if uploaded.exists():
        uploaded.unlink()
