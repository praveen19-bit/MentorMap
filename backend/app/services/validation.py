"""Shared URL validators (PRD §8: GitHub URLs validated as URLs).

Single canonical API used by the teams router (PATCH /teams whatsapp/github)
and the submissions router (submission githubUrl / demoVideo) so the rules
stay identical:

    from ..services.validation import (
        validate_github_url, validate_whatsapp_url, validate_https_url,
    )

All validators return the (stripped) URL unchanged on success and raise
:class:`ValueError` with a human-readable message on invalid input, so
routers map the error to HTTP 400.

Rules: https scheme + a real host are required. A GitHub URL must be
under github.com with at least an owner/repo path; a WhatsApp group URL
must be under chat.whatsapp.com (or wa.me) with a non-empty invite path.
Anything else (http, wrong host, bare string, empty) is rejected.
The old auto-generated placeholders (``https://github.com/rvce-mdcp/…``
and ``https://chat.whatsapp.com/Demo…``) are no longer fabricated at
team creation — teams start with empty links until a real one is
recorded — but a syntactically valid URL that happens to look like one
is still a valid URL; fabrication is prevented at creation, not by
pattern-matching user input.
"""
from __future__ import annotations

from urllib.parse import urlparse


def validate_https_url(url: str, *, field: str = "URL") -> str:
    """Require a non-empty ``https://`` URL with a host."""
    url = (url or "").strip()
    if not url:
        raise ValueError(f"{field} must not be empty")
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.netloc:
        raise ValueError(f"{field} must be a valid https URL")
    return url


def validate_github_url(url: str, *, field: str = "GitHub URL") -> str:
    """Require an ``https://github.com/<owner>/<repo>[...]`` URL."""
    url = validate_https_url(url, field=field)
    parsed = urlparse(url)
    if parsed.netloc.lower() not in ("github.com", "www.github.com"):
        raise ValueError(f"{field} must be a github.com URL")
    parts = [p for p in parsed.path.split("/") if p]
    if len(parts) < 2:
        raise ValueError(f"{field} must point to a repository (github.com/<owner>/<repo>)")
    return url


def validate_whatsapp_url(url: str, *, field: str = "WhatsApp URL") -> str:
    """Require an ``https://chat.whatsapp.com/...`` (or ``wa.me``) invite link."""
    url = validate_https_url(url, field=field)
    parsed = urlparse(url)
    if parsed.netloc.lower() not in ("chat.whatsapp.com", "wa.me", "www.wa.me"):
        raise ValueError(f"{field} must be a WhatsApp group invite link (chat.whatsapp.com/...)")
    if not parsed.path.strip("/"):
        raise ValueError(f"{field} must include the invite code")
    return url
