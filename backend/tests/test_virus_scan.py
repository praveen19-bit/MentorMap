"""ClamAV virus scanning (services/storage.py scan_upload).

Three paths:
- default (no CLAMAV_HOST, VIRUS_SCAN_ENABLED unset): no-op, uploads
  proceed with only the allow-list / magic-byte checks.
- CLAMAV_HOST set: TCP zINSTREAM scan against the daemon, FAIL CLOSED
  — a FOUND verdict, a connection failure, or a garbled reply rejects
  the upload. The daemon socket is faked (no real ClamAV needed).
- VIRUS_SCAN_ENABLED=true without CLAMAV_HOST: the legacy clamdscan
  subprocess path (unchanged, fail open) — covered only for the
  missing-binary branch, since clamdscan is not installed here.
"""
from __future__ import annotations

from typing import ClassVar

import pytest
from app.config import settings
from app.services.storage import InvalidUploadError, scan_upload
from conftest import admin_headers

PDF_BYTES = b"%PDF-1.4 fake"


class FakeClamdSocket:
    """Fake socket for the clamd INSTREAM protocol.

    ``reply`` is the single line the daemon returns (e.g.
    ``"stream: OK"`` or ``"stream: Eicar-Test-Signature FOUND"``).
    ``connect_error`` makes create_connection raise (daemon down).
    All bytes sent are recorded so tests can assert the INSTREAM
    framing (``zINSTREAM\\0``, length-prefixed chunks, zero terminator).
    """

    instances: ClassVar[list[FakeClamdSocket]] = []

    def __init__(self, reply: str = "stream: OK", connect_error: Exception | None = None):
        self.reply = reply
        self.connect_error = connect_error
        self.sent = bytearray()
        self.closed = False
        FakeClamdSocket.instances.append(self)

    def sendall(self, data: bytes):
        self.sent += data

    def recv(self, n: int) -> bytes:
        if not hasattr(self, "_replied"):
            self._replied = True
            return (self.reply + "\n").encode()
        return b""

    def close(self):
        self.closed = True


@pytest.fixture()
def clamd(monkeypatch):
    """Point scan_upload at a fake daemon; returns the socket factory."""
    FakeClamdSocket.instances.clear()
    monkeypatch.setattr(settings, "clamav_host", "127.0.0.1")
    monkeypatch.setattr(settings, "clamav_port", 3310)

    def _fake_create_connection(address, timeout=None):
        sock = FakeClamdSocket(reply=_fake_create_connection.reply)
        if _fake_create_connection.connect_error is not None:
            raise _fake_create_connection.connect_error
        return sock

    _fake_create_connection.reply = "stream: OK"
    _fake_create_connection.connect_error = None
    monkeypatch.setattr("socket.create_connection", _fake_create_connection)
    return _fake_create_connection


def test_scan_noop_by_default(client):
    # Default config: no-op, and the upload endpoint accepts the file.
    scan_upload(PDF_BYTES, "notes.pdf")
    resp = client.post(
        "/api/v1/uploads",
        files={"file": ("notes.pdf", PDF_BYTES, "application/pdf")},
        headers=admin_headers(client),
    )
    assert resp.status_code == 200, resp.text
    from pathlib import Path

    uploaded = Path(__file__).resolve().parents[1] / "uploads" / resp.json()["key"]
    if uploaded.exists():
        uploaded.unlink()


def test_clamd_clean_allows_upload(clamd, client):
    scan_upload(PDF_BYTES, "notes.pdf")
    sock = FakeClamdSocket.instances[0]
    # INSTREAM framing: command, length-prefixed chunk, zero terminator.
    assert sock.sent.startswith(b"zINSTREAM\0")
    assert sock.sent.endswith(b"\x00\x00\x00\x00")
    assert PDF_BYTES in bytes(sock.sent)
    assert sock.closed
    resp = client.post(
        "/api/v1/uploads",
        files={"file": ("notes.pdf", PDF_BYTES, "application/pdf")},
        headers=admin_headers(client),
    )
    assert resp.status_code == 200, resp.text
    from pathlib import Path

    uploaded = Path(__file__).resolve().parents[1] / "uploads" / resp.json()["key"]
    if uploaded.exists():
        uploaded.unlink()


def test_clamd_infected_rejects_upload(clamd):
    clamd.reply = "stream: Eicar-Test-Signature FOUND"
    with pytest.raises(InvalidUploadError, match="virus scan"):
        scan_upload(PDF_BYTES, "notes.pdf")


def test_clamd_infected_rejects_at_endpoint(clamd, client):
    clamd.reply = "stream: Eicar-Test-Signature FOUND"
    resp = client.post(
        "/api/v1/uploads",
        files={"file": ("notes.pdf", PDF_BYTES, "application/pdf")},
        headers=admin_headers(client),
    )
    assert resp.status_code == 400
    assert "virus scan" in resp.text.lower()


def test_clamd_unreachable_fails_closed(clamd):
    # Fail closed: a down daemon rejects the upload instead of letting
    # an unscanned file through.
    clamd.connect_error = ConnectionRefusedError("daemon down")
    with pytest.raises(InvalidUploadError, match="unavailable"):
        scan_upload(PDF_BYTES, "notes.pdf")


def test_clamd_garbled_reply_fails_closed(clamd):
    clamd.reply = "garbage that is not a clamd verdict"
    with pytest.raises(InvalidUploadError, match="failed"):
        scan_upload(PDF_BYTES, "notes.pdf")


def test_legacy_clamdscan_missing_binary_is_fail_open(monkeypatch):
    # VIRUS_SCAN_ENABLED=true, no CLAMAV_HOST, no clamdscan binary:
    # the legacy path logs a warning and allows the upload.
    monkeypatch.setattr(settings, "clamav_host", "")
    monkeypatch.setattr(settings, "virus_scan_enabled", True)
    monkeypatch.setattr("shutil.which", lambda name: None)
    scan_upload(PDF_BYTES, "notes.pdf")  # must not raise
