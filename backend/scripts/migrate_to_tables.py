#!/usr/bin/env python3
"""Migrate the legacy ``mdcp_state`` JSON blob to per-entity tables.

Usage::

    DATABASE_URL=<redacted>
    DATABASE_URL=<redacted>  # also writes the raw blob to that file first
    DATABASE_URL=<redacted>  # report only, writes nothing

The migration backs the blob up into the ``mdcp_state_backup`` table
(and to ``--backup`` when given), splits it into the per-entity tables,
and verifies per-collection counts match before committing. A mismatch
aborts with a non-zero exit and writes nothing. The original blob row
is never deleted. Safe to re-run: if the tables are already populated
it reports that and exits 0 without touching anything.

Note: a running backend auto-migrates on its first read after deploy
(``app.db.load_state``), so this script is for explicit / auditable
migrations and for dry runs — not a deploy prerequisite.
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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Migrate the legacy mdcp_state blob to per-entity tables.")
    parser.add_argument("--backup", help="Also write the raw blob JSON to this file before migrating")
    parser.add_argument("--dry-run", action="store_true", help="Report what would migrate without writing")
    args = parser.parse_args(argv)

    if not os.environ.get("DATABASE_URL"):
        print("error: DATABASE_URL is not set in the environment", file=sys.stderr)
        print("  e.g. DATABASE_URL=<redacted>", file=sys.stderr)
        return 2

    from app.db import SessionLocal, StateSnapshot, read_state, state_counts
    from app.migration import migrate_blob_to_tables

    with SessionLocal() as session:
        row = session.get(StateSnapshot, "default")
        if row is None:
            print("No legacy mdcp_state blob found — nothing to migrate.")
            return 0
        data = json.loads(row.payload)
        existing = read_state(session)
    print("Legacy blob counts:")
    for name, count in sorted(state_counts(data).items()):
        print(f"  {name}: {count}")
    if existing is not None:
        print("Per-entity tables are already populated — nothing to migrate.")
        return 0
    if args.dry_run:
        print("Dry run: nothing was written.")
        return 0
    try:
        report = migrate_blob_to_tables(backup_path=args.backup)
    except ValueError as exc:
        print(f"error: migration aborted, nothing committed: {exc}", file=sys.stderr)
        return 1
    print("Migration complete. Verification:")
    for name in sorted(report["counts_after"]):
        before = report["counts_before"].get(name, 0)
        after = report["counts_after"].get(name, 0)
        mark = "" if before == after else "  <- MISMATCH"
        print(f"  {name}: {before} -> {after}{mark}")
    print(f"Matched: {report['matched']}. Blob backed up to mdcp_state_backup"
          + (f" and {report.get('backup_file')}" if report.get("backup_file") else "")
          + ". Original mdcp_state row left in place.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
