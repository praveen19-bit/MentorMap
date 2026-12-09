"""Pure unit tests for the milestone-weighted progress calculation
(FR-PROG-08 / PRD §8.3) — direct calls to
``store.recompute_team_progress`` with synthetic milestone weights, no
HTTP. test_progress.py covers the same formula end-to-end through the
milestone-review endpoint; this file pins the calculation itself,
including rounding, edge cases, and custom weight sets.
"""
from __future__ import annotations

from app.store import store

TEAM = "T-104"  # seeded progress 68


def _approve(team_id, *milestone_ids, status="approved"):
    team = store.get_team(team_id)
    reviews = team.setdefault("milestoneReviews", {})
    for mid in milestone_ids:
        reviews[mid] = {"status": status, "by": "MNT-014", "at": "2026-12-09", "comment": ""}


def test_no_approved_milestones_is_zero():
    assert store.recompute_team_progress(TEAM) == 0
    assert store.get_team(TEAM)["progress"] == 0


def test_seed_weights_partial_approval():
    # Seed weights: M1=15, M2=25, M3=30, M4=30 (total 100).
    _approve(TEAM, "M1")
    assert store.recompute_team_progress(TEAM) == 15
    _approve(TEAM, "M2")
    assert store.recompute_team_progress(TEAM) == 40
    _approve(TEAM, "M3", "M4")
    assert store.recompute_team_progress(TEAM) == 100


def test_only_approved_counts():
    _approve(TEAM, "M1")
    _approve(TEAM, "M2", status="rejected")
    _approve(TEAM, "M3", status="changes_requested")
    _approve(TEAM, "M4", status="pending")
    assert store.recompute_team_progress(TEAM) == 15


def test_re_review_changes_progress_both_ways():
    _approve(TEAM, "M1", "M2")
    assert store.recompute_team_progress(TEAM) == 40
    _approve(TEAM, "M1", status="rejected")
    assert store.recompute_team_progress(TEAM) == 25
    _approve(TEAM, "M1")
    assert store.recompute_team_progress(TEAM) == 40


def test_synthetic_weights_and_rounding():
    store.milestones = [
        {"id": "X1", "name": "One", "weight": 1},
        {"id": "X2", "name": "Two", "weight": 3},
    ]
    _approve(TEAM, "X1")
    assert store.recompute_team_progress(TEAM) == 25  # 100 * 1/4
    store.milestones = [
        {"id": "Y1", "name": "One", "weight": 1},
        {"id": "Y2", "name": "Two", "weight": 2},
    ]
    _approve(TEAM, "Y1")
    assert store.recompute_team_progress(TEAM) == 33  # round(100/3)
    _approve(TEAM, "Y2")
    assert store.recompute_team_progress(TEAM) == 100


def test_unknown_team_returns_none():
    assert store.recompute_team_progress("T-999") is None


def test_zero_total_weight_leaves_progress_untouched():
    store.milestones = []
    team = store.get_team(TEAM)
    assert team["progress"] == 68  # seeded value
    assert store.recompute_team_progress(TEAM) == 68
    assert team["progress"] == 68
    store.milestones = [
        {"id": "Z1", "name": "Zero", "weight": 0},
        {"id": "Z2", "name": "Also zero", "weight": 0},
    ]
    assert store.recompute_team_progress(TEAM) == 68


def test_reviews_for_unknown_milestones_are_ignored():
    _approve(TEAM, "M9")  # no such milestone
    assert store.recompute_team_progress(TEAM) == 0
    _approve(TEAM, "M1", "M9")
    assert store.recompute_team_progress(TEAM) == 15


def test_missing_milestone_reviews_key_is_zero():
    team = store.get_team(TEAM)
    team.pop("milestoneReviews", None)
    assert store.recompute_team_progress(TEAM) == 0


def test_each_team_computed_independently():
    _approve("T-104", "M1", "M2")
    _approve("T-202", "M4")
    assert store.recompute_team_progress("T-104") == 40
    assert store.recompute_team_progress("T-202") == 30
    assert store.recompute_team_progress("T-108") == 0
