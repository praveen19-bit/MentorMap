"""Outbound email via plain SMTP (stdlib ``smtplib`` only).

No email provider is bundled and no new dependency was added. Email is
sent only when the SMTP env vars are configured (``SMTP_HOST``,
``SMTP_PORT``, ``SMTP_USER``, ``SMTP_PASS``, ``SMTP_FROM`` — see
``config.py``); when ``SMTP_HOST`` is empty :func:`smtp_configured`
is False and callers must not claim an email was sent (the
forgot-password flow stays honest, reminders stay in-app only).

Sending is best-effort from the caller's point of view: :func:`send_email`
raises on failure and the caller decides what the user sees — the auth
router deliberately still returns its generic message so a failed send
never leaks whether the address exists; the failure is logged and
audit-logged instead (see ``routers/auth.py``).
"""
from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage
from typing import Any

from ..config import settings

logger = logging.getLogger(__name__)


def smtp_configured() -> bool:
    """True only when an SMTP host is configured (read at call time so
    tests can toggle it by monkeypatching ``settings``)."""
    return bool((settings.smtp_host or "").strip())


def send_email(to: str, subject: str, body: str) -> None:
    """Send one plain-text email via the configured SMTP server.

    Raises on any SMTP/connection error (callers log and audit-log).
    Port 465 uses implicit TLS (SMTP_SSL); other ports use STARTTLS
    when the server advertises it. Login happens only when
    ``SMTP_USER`` is set (open relays / local debugging servers need
    no credentials).
    """
    if not smtp_configured():
        raise RuntimeError("SMTP is not configured (SMTP_HOST is empty)")
    host = settings.smtp_host.strip()
    port = int(settings.smtp_port or 587)
    sender = (settings.smtp_from or settings.smtp_user or "").strip()
    if not sender:
        raise RuntimeError("SMTP_FROM (or SMTP_USER) must be set to send email")

    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)

    if port == 465:
        server: Any = smtplib.SMTP_SSL(host, port, timeout=10)
    else:
        server = smtplib.SMTP(host, port, timeout=10)
    try:
        server.ehlo()
        if port != 465 and server.has_extn("starttls"):
            server.starttls()
            server.ehlo()
        if settings.smtp_user:
            server.login(settings.smtp_user, settings.smtp_pass or "")
        server.send_message(msg)
    finally:
        try:
            server.quit()
        except Exception:
            pass


def password_reset_link(token: str) -> str:
    """Absolute reset link emailed to the user.

    The frontend must implement ``/reset-password?token=...`` and call
    ``POST /api/v1/auth/reset-password`` with ``{token, new_password}``.
    """
    base = (settings.app_url or "http://localhost:3000").rstrip("/")
    return f"{base}/reset-password?token={token}"


def send_password_reset_email(to: str, token: str) -> None:
    """Email the reset link for a just-issued token."""
    link = password_reset_link(token)
    body = (
        "You requested a password reset for your MDCP account.\n\n"
        f"Reset your password here (valid for "
        f"{int(settings.password_reset_token_expire_minutes or 60)} minutes, "
        "single use):\n"
        f"{link}\n\n"
        "If you did not request this, ignore this email — your password "
        "is unchanged.\n"
    )
    send_email(to, "MDCP password reset", body)
