"""Backup download + restore (PRD §9 Reliability)."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

from app.store import store
from conftest import TEST_DB_PATH, admin_headers, student_headers

BACKEND_DIR = Path(__file__).resolve().parents[1]


def test_backup_download_is_admin_only_and_well_formed(client):
    assert client.get("/api/v1/admin/backup", headers=student_headers(client)).status_code == 403
    headers = admin_headers(client)
    resp = client.get("/api/v1/admin/backup", headers=headers)
    assert resp.status_code == 200, resp.text
    assert "attachment" in resp.headers["content-disposition"]
    assert resp.headers["content-disposition"].endswith('.json"')
    assert "mdcp-backup-" in resp.headers["content-disposition"]
    snapshot = json.loads(resp.text)
    for key in ("students", "teams", "users", "settings", "milestones"):
        assert key in snapshot, f"backup missing {key}"
    assert len(snapshot["students"]) == 10
    assert any(e["action"] == "export_backup" for e in store.audit_logs)


def test_restore_validation_rejects_bad_snapshots(client):
    headers = admin_headers(client)
    good = json.loads(client.get("/api/v1/admin/backup", headers=headers).text)
    # confirm must be true
    assert client.post("/api/v1/admin/restore", json={"snapshot": good, "confirm": False}, headers=headers).status_code == 400
    assert client.post("/api/v1/admin/restore", json={"snapshot": good}, headers=headers).status_code == 400
    # missing collections
    bad = {k: v for k, v in good.items() if k != "teams"}
    assert client.post("/api/v1/admin/restore", json={"snapshot": bad, "confirm": True}, headers=headers).status_code == 400
    # wrong types
    bad = dict(good)
    bad["students"] = {"not": "a list"}
    assert client.post("/api/v1/admin/restore", json={"snapshot": bad, "confirm": True}, headers=headers).status_code == 400
    # non-admin cannot restore
    assert client.post(
        "/api/v1/admin/restore", json={"snapshot": good, "confirm": True},
        headers=student_headers(client),
    ).status_code == 403


def test_restore_round_trip_changes_state_and_audits(client):
    headers = admin_headers(client)
    snapshot = json.loads(client.get("/api/v1/admin/backup", headers=headers).text)
    snapshot["students"][0]["name"] = "Restored Name"
    resp = client.post(
        "/api/v1/admin/restore", json={"snapshot": snapshot, "confirm": True}, headers=headers
    )
    assert resp.status_code == 200, resp.text
    counts = resp.json()["restored"]
    assert counts["students"] == 10 and counts["teams"] == 4
    assert store.students[0]["name"] == "Restored Name"
    assert store.get_student("1RV23CS014")["name"] == "Restored Name"
    entry = next(e for e in store.audit_logs if e["action"] == "restore_backup")
    assert "students=10" in entry["summary"]


def test_restore_cli_dry_run_and_confirm(tmp_path):
    """The CLI restores via app.db load/save; --dry-run writes nothing,
    --confirm writes the snapshot into the test DB."""
    snapshot = store._export_state()
    snapshot["students"][0]["name"] = "CLI Restored"
    backup_file = tmp_path / "backup.json"
    backup_file.write_text(json.dumps(snapshot), encoding="utf-8")
    env = dict(os.environ)
    env["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH}"
    env["SECRET_KEY"] = "test-secret-at-least-32-chars-long"
    env["ENVIRONMENT"] = "development"
    cmd = [sys.executable, "-m", "scripts.restore_backup", str(backup_file)]
    dry = subprocess.run(cmd + ["--dry-run"], cwd=BACKEND_DIR, env=env, capture_output=True, text=True, check=False)
    assert dry.returncode == 0, dry.stderr
    assert "students: 10 -> 10" in dry.stdout
    assert "Dry run: nothing was written." in dry.stdout
    # Dry run really wrote nothing.
    from app.db import load_state

    assert load_state()["students"][0]["name"] != "CLI Restored"
    # Without --confirm a real restore refuses.
    refused = subprocess.run(cmd, cwd=BACKEND_DIR, env=env, capture_output=True, text=True, check=False)
    assert refused.returncode == 2
    assert load_state()["students"][0]["name"] != "CLI Restored"
    # With --confirm it writes.
    done = subprocess.run(cmd + ["--confirm"], cwd=BACKEND_DIR, env=env, capture_output=True, text=True, check=False)
    assert done.returncode == 0, done.stderr
    assert load_state()["students"][0]["name"] == "CLI Restored"
