#!/usr/bin/env python3
"""Restore a MentorMap backup snapshot into the database.

Usage::

    DATABASE_URL=postgresql+psycopg://... python -m scripts.restore_backup backup.json --confirm
    DATABASE_URL=sqlite:///./mentormap.db python -m scripts.restore_backup backup.json --dry-run

The backup file is the JSON downloaded from ``GET /api/v1/admin/backup``
(or produced by ``store._export_state()``). The restore uses the app's
own load/save functions (``app.db.load_state`` / ``app.db.save_state``),
so the snapshot lands in exactly the same per-entity tables the app
reads — no hand-rolled SQL.

``--dry-run`` only reports what would change (per-collection row
counts, current -> snapshot) and writes nothing. A real restore
requires ``--confirm``; there is no undo besides restoring an earlier
backup, so download a fresh backup first (see README "Backup &
restore"). The running backend keeps its in-memory copy until it is
restarted — restart it after restoring.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

#: Collections a valid snapshot must carry (same check as POST /admin/restore).
REQUIRED: dict[str, type] = {
    "students": list,
    "teams": list,
    "users": list,
    "settings": dict,
    "milestones": list,
}


def _counts(state: dict) -> dict[str, int]:
    return {k: len(v) for k, v in state.items() if isinstance(v, (list, dict))}


def _validate(snapshot: object) -> dict:
    if not isinstance(snapshot, dict):
        raise TypeError("Backup file must contain a JSON object (state dict)")
    missing = [k for k in REQUIRED if k not in snapshot]
    if missing:
        raise ValueError(f"Snapshot is missing required collections: {', '.join(missing)}")
    wrong = [k for k, t in REQUIRED.items() if not isinstance(snapshot[k], t)]
    if wrong:
        raise TypeError(f"Snapshot collections have the wrong type: {', '.join(wrong)}")
    return snapshot


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Restore a MentorMap backup snapshot.")
    parser.add_argument("backup", help="Path to the backup JSON file")
    parser.add_argument("--dry-run", action="store_true", help="Report what would change without writing")
    parser.add_argument("--confirm", action="store_true", help="Required to actually write the restore")
    args = parser.parse_args(argv)

    if not os.environ.get("DATABASE_URL"):
        print("error: DATABASE_URL is not set in the environment", file=sys.stderr)
        print("  e.g. DATABASE_URL=postgresql+psycopg://user:pass@host/db python -m scripts.restore_backup backup.json --dry-run", file=sys.stderr)
        return 2

    backup_path = Path(args.backup)
    if not backup_path.is_file():
        print(f"error: backup file not found: {backup_path}", file=sys.stderr)
        return 2
    try:
        snapshot = _validate(json.loads(backup_path.read_text(encoding="utf-8")))
    except (ValueError, TypeError, json.JSONDecodeError) as e:
        print(f"error: invalid backup file: {e}", file=sys.stderr)
        return 2

    # Imported here, after the DATABASE_URL check: app.db builds its
    # engine from the environment at import time.
    from app.db import load_state, save_state

    current = load_state() or {}
    current_counts = _counts(current)
    new_counts = _counts(snapshot)
    print(f"Backup file: {backup_path} ({len(new_counts)} collections)")
    print("What would change (current -> snapshot):")
    for key in sorted(set(current_counts) | set(new_counts)):
        old = current_counts.get(key, 0)
        new = new_counts.get(key, 0)
        mark = " <- differs" if old != new else ""
        print(f"  {key}: {old} -> {new}{mark}")

    if args.dry_run:
        print("Dry run: nothing was written.")
        return 0
    if not args.confirm:
        print("Refusing to restore without --confirm (no undo besides an earlier backup).")
        print("Re-run with --confirm to write, or --dry-run to preview only.")
        return 2
    save_state(snapshot)
    print("Restored backup into the database.")
    print("Restart the backend so its in-memory store picks up the restored state.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
