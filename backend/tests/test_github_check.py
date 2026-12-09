"""GitHub repo verification (POST /submissions/{team_id}/verify-github).

The public GitHub API is faked (no network): a 200 for an existing
public repo, 404 for a missing/private repo, 403 with an exhausted
rate limit, and a connection error for an unreachable GitHub.
"""
from __future__ import annotations

import httpx
import pytest
from app.store import store
from conftest import admin_headers, mentor_headers, student_headers


class FakeGitHubResponse:
    def __init__(self, status_code, payload=None, headers=None):
        self.status_code = status_code
        self._payload = payload or {}
        self.headers = headers or {}

    def json(self):
        return self._payload


@pytest.fixture()
def github(monkeypatch):
    """Fake httpx.get; ``github.set(...)`` controls the next reply."""
    state = {"response": None, "error": None, "calls": []}

    def fake_get(url, **kwargs):
        state["calls"].append(url)
        if state["error"] is not None:
            raise state["error"]
        return state["response"]

    def _set(status_code=200, payload=None, headers=None, error=None):
        state["response"] = FakeGitHubResponse(status_code, payload, headers)
        state["error"] = error

    monkeypatch.setattr("httpx.get", fake_get)
    _set.__self__ = state  # not used; keeps the helper simple
    return state, _set


def _set_github_url(team_id="T-104", url="https://github.com/rvce-mdcp/T-104-NammaTransit"):
    team = store.get_team(team_id)
    team["submission"]["githubUrl"] = url
    return team


def test_verify_public_repo_records_result(client, github):
    state, set_github = github
    set_github(200, {"full_name": "octocat/Hello-World", "default_branch": "main", "pushed_at": "2026-12-01T10:00:00Z"})
    _set_github_url(url="https://github.com/octocat/Hello-World")
    resp = client.post("/api/v1/submissions/T-104/verify-github", headers=student_headers(client), json={})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["verified"] is True
    assert body["exists"] is True
    assert body["default_branch"] == "main"
    assert body["last_push"] == "2026-12-01T10:00:00Z"
    assert body["full_name"] == "octocat/Hello-World"
    assert state["calls"] == ["https://api.github.com/repos/octocat/Hello-World"]
    # Recorded on the submission.
    team = store.get_team("T-104")
    assert team["submission"]["githubCheck"]["verified"] is True
    assert team["submission"]["githubCheck"]["checked_by"] == "1RV23CS014"
    assert team["submission"]["githubCheck"]["checked_at"]
    assert any(e["action"] == "verify_github" for e in store.audit_logs)


def test_verify_missing_or_private_repo(client, github):
    _, set_github = github
    set_github(404, {"message": "Not Found"})
    _set_github_url()
    resp = client.post("/api/v1/submissions/T-104/verify-github", headers=student_headers(client), json={})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["verified"] is False
    assert body["exists"] is False
    assert body["reason"] == "not_found_or_private"
    assert "private" in body["note"]
    assert store.get_team("T-104")["submission"]["githubCheck"]["reason"] == "not_found_or_private"


def test_verify_rate_limited_is_not_a_verdict(client, github):
    _, set_github = github
    set_github(403, {"message": "API rate limit exceeded"}, headers={"x-ratelimit-remaining": "0"})
    _set_github_url()
    resp = client.post("/api/v1/submissions/T-104/verify-github", headers=mentor_headers(client), json={})
    assert resp.status_code == 200, resp.text
    assert resp.json()["reason"] == "rate_limited"
    assert resp.json()["verified"] is False
    assert resp.json()["exists"] is None


def test_verify_github_unreachable(client, github):
    _, set_github = github
    set_github(error=httpx.ConnectError("dns failure", request=httpx.Request("GET", "https://api.github.com")))
    _set_github_url()
    resp = client.post("/api/v1/submissions/T-104/verify-github", headers=admin_headers(client), json={})
    assert resp.status_code == 200, resp.text
    assert resp.json()["reason"].startswith("unreachable")
    assert resp.json()["reachable"] is False


def test_verify_uses_override_url_and_rejects_bad_url(client, github):
    state, set_github = github
    set_github(200, {"full_name": "a/b", "default_branch": "main", "pushed_at": "2026-12-01T00:00:00Z"})
    resp = client.post(
        "/api/v1/submissions/T-104/verify-github",
        headers=student_headers(client),
        json={"githubUrl": "https://github.com/a/b.git"},
    )
    assert resp.status_code == 200, resp.text
    assert state["calls"] == ["https://api.github.com/repos/a/b"]
    resp = client.post(
        "/api/v1/submissions/T-104/verify-github",
        headers=student_headers(client),
        json={"githubUrl": "https://example.com/not-github"},
    )
    assert resp.status_code == 400


def test_verify_requires_recorded_url_and_team_access(client, github):
    _, set_github = github
    set_github(200, {})
    team = store.get_team("T-104")
    team["submission"]["githubUrl"] = ""
    resp = client.post("/api/v1/submissions/T-104/verify-github", headers=student_headers(client), json={})
    assert resp.status_code == 400
    assert "No GitHub URL" in resp.json()["detail"]
    # Another team's student cannot verify this team's submission.
    _set_github_url()
    resp = client.post("/api/v1/submissions/T-108/verify-github", headers=student_headers(client), json={})
    assert resp.status_code == 403
