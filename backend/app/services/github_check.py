"""Public GitHub repository check (no token needed for public repos).

``check_github_repo`` validates a submitted ``github.com`` URL against
the public GitHub REST API (``GET /repos/{owner}/{repo}``) with
``httpx`` and a short timeout, and records what it found on the
submission record (see ``routers/submissions.py``).

Outcomes, all returned as data — this function never raises for a
repo that simply does not check out:
- ``verified=True``: the repo exists and is public (default branch and
  last push recorded).
- ``exists=False, reason="not_found_or_private"``: GitHub answers 404,
  which covers both a repo that does not exist and a private repo —
  the two are indistinguishable without a token, so private repos
  stay as stored links with a note that they could not be verified.
- ``reason="rate_limited"``: GitHub's unauthenticated rate limit
  (60 req/hour per IP) is exhausted — the check is retried later,
  never treated as a verdict on the repo.
- ``reachable=False, reason="unreachable"``: network/DNS failure or
  timeout — again not a verdict on the repo.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import httpx

from .validation import validate_github_url

GITHUB_API_TIMEOUT_SECONDS = 5.0
_USER_AGENT = "MDCP/1.0 (https://github.com/praveen19-bit/MentorMap)"


def parse_github_repo_url(url: str) -> tuple[str, str]:
    """Return ``(owner, repo)`` for a valid github.com repo URL.

    Raises ``ValueError`` (from :func:`validate_github_url`) for a
    malformed URL; strips a trailing ``.git`` and ignores any path
    beyond ``owner/repo``.
    """
    clean = validate_github_url(url)
    parts = [p for p in clean.split("github.com/", 1)[1].split("/") if p]
    repo = parts[1]
    if repo.endswith(".git"):
        repo = repo[:-4]
    return parts[0], repo


def check_github_repo(url: str) -> dict[str, Any]:
    """Check ``url`` against the public GitHub API. Never raises for
    API/network outcomes — those are reported in the result dict."""
    checked_at = datetime.now(timezone.utc).isoformat()
    try:
        owner, repo = parse_github_repo_url(url)
    except ValueError as e:
        return {
            "url": url,
            "verified": False,
            "reachable": False,
            "exists": False,
            "reason": f"invalid_url: {e}",
            "checked_at": checked_at,
        }
    api_url = f"https://api.github.com/repos/{owner}/{repo}"
    try:
        resp = httpx.get(
            api_url,
            headers={
                "Accept": "application/vnd.github+json",
                "User-Agent": _USER_AGENT,
            },
            timeout=GITHUB_API_TIMEOUT_SECONDS,
        )
    except httpx.RequestError as e:
        return {
            "url": url,
            "owner": owner,
            "repo": repo,
            "verified": False,
            "reachable": False,
            "exists": None,
            "reason": f"unreachable: {type(e).__name__}",
            "checked_at": checked_at,
        }
    if resp.status_code == 200:
        data = resp.json()
        return {
            "url": url,
            "owner": owner,
            "repo": repo,
            "verified": True,
            "reachable": True,
            "exists": True,
            "default_branch": data.get("default_branch"),
            "last_push": data.get("pushed_at"),
            "full_name": data.get("full_name"),
            "reason": "ok",
            "checked_at": checked_at,
        }
    if resp.status_code == 404:
        return {
            "url": url,
            "owner": owner,
            "repo": repo,
            "verified": False,
            "reachable": True,
            "exists": False,
            "reason": "not_found_or_private",
            "note": "GitHub returned 404: the repo does not exist or is private and cannot be verified without access.",
            "checked_at": checked_at,
        }
    if resp.status_code in (403, 429):
        remaining = resp.headers.get("x-ratelimit-remaining")
        rate_limited = resp.status_code == 429 or remaining == "0"
        return {
            "url": url,
            "owner": owner,
            "repo": repo,
            "verified": False,
            "reachable": True,
            "exists": None,
            "reason": "rate_limited" if rate_limited else "forbidden",
            "note": "GitHub rate limit reached (unauthenticated: 60 req/hour); retry later.",
            "checked_at": checked_at,
        }
    return {
        "url": url,
        "owner": owner,
        "repo": repo,
        "verified": False,
        "reachable": True,
        "exists": None,
        "reason": f"github_http_{resp.status_code}",
        "checked_at": checked_at,
    }
