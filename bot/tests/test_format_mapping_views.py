from datetime import date, datetime, timezone
from pathlib import Path

import pytest
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.orm import Session

from bot.models import DraftEvent, MagicSet, Player, PlayerStats
from bot.scoring import group_label_for_format, supported_formats

REPO_ROOT = Path(__file__).resolve().parents[2]
CHECKED_VIEWS = ("public_player_format_breakdown", "public_cube_season_breakdown")
UNSCORED_FORMATS = (
    "MidWeekSealed", "MidWeekQuickDraft", "CompDraft", "DecathlonFinals", "OpenSealed_D2_Sealed2_Bo3",
    "EsportsQualifierDraft_D1", "CubeDraft",
)
FORMATS = (*supported_formats(), *UNSCORED_FORMATS)


def test_both_breakdown_views_group_every_format_the_way_scoring_buckets_does(views):
    python_labels = {fmt: group_label_for_format(fmt) for fmt in FORMATS}

    assert views["breakdown_labels"] == python_labels
    assert views["cube_labels"] == python_labels


def test_the_cube_breakdown_view_flags_opted_out_players_so_boards_skip_them(views):
    assert views["cube_opt_in"] == {"cube-opted-in": True, "cube-opted-out": False}


@pytest.fixture(scope="module")
def views(engine):
    with engine.begin() as conn:
        create_views(conn)
        conn.execute(text("TRUNCATE draft_events, player_stats, players, sets RESTART IDENTITY CASCADE"))
    with Session(engine, autoflush=False) as session:
        breakdown_labels = probe_breakdown_view(session)
        cube_labels, cube_opt_in = probe_cube_view(session)
    return {"breakdown_labels": breakdown_labels, "cube_labels": cube_labels, "cube_opt_in": cube_opt_in}


def create_views(conn):
    for role in ("anon", "authenticated"):
        conn.execute(text(f"DO $$ BEGIN CREATE ROLE {role} NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$"))
    migrations = {latest_migration_defining(view) for view in CHECKED_VIEWS}
    with Operations.context(MigrationContext.configure(conn)):
        for migration in migrations:
            migration.module.upgrade()


def latest_migration_defining(view):
    script = ScriptDirectory.from_config(Config(str(REPO_ROOT / "alembic.ini")))
    for revision in script.walk_revisions():
        source = Path(revision.path).read_text()
        if f"CREATE VIEW {view}" in source or f"CREATE OR REPLACE VIEW {view}" in source:
            return revision
    raise AssertionError(f"No migration creates {view}")


def probe_breakdown_view(session):
    magic_set = MagicSet(code="TST", name="Probe", start_date=date(2026, 1, 1))
    session.add(magic_set)
    session.flush()
    for fmt in FORMATS:
        player = add_player(session, f"format-{fmt}")
        session.add(PlayerStats(
            player_id=player.id, set_id=magic_set.id, format=fmt, expansion="TST", events=1, wins=3, losses=0,
            trophies=1, weighted_trophies=1,
        ))
    session.commit()
    rows = session.execute(text(
        "SELECT slug, format_label FROM public_player_format_breakdown WHERE set_code = 'TST'"
    )).all()
    labels_by_slug = dict(rows)
    return {fmt: labels_by_slug.get(f"format-{fmt}") for fmt in FORMATS}


def probe_cube_view(session):
    cube = MagicSet(code="CUBE", name="Cube", start_date=date(2020, 6, 12))
    session.add(cube)
    session.flush()
    probes = [(f"cube-{fmt}", fmt, True) for fmt in FORMATS]
    probes += [("cube-opted-in", "PremierDraft", True), ("cube-opted-out", "PremierDraft", False)]
    for slug, fmt, opted_in in probes:
        player = add_player(session, slug, opted_in)
        session.add(DraftEvent(
            id=slug, player_id=player.id, set_id=cube.id, seventeenlands_event_id=slug, format=fmt,
            expansion="Cube - Powered", wins=3, losses=0, is_trophy=True,
            started_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        ))
    session.commit()
    rows = session.execute(text(
        "SELECT slug, format_label, leaderboard_opt_in FROM public_cube_season_breakdown "
        "WHERE set_code = 'CUBE-POWERED'"
    )).mappings().all()
    labels_by_slug = {row["slug"]: row["format_label"] for row in rows}
    opt_in = {row["slug"]: row["leaderboard_opt_in"] for row in rows if row["slug"].startswith("cube-opted")}
    return {fmt: labels_by_slug.get(f"cube-{fmt}") for fmt in FORMATS}, opt_in


def add_player(session, slug, leaderboard_opt_in=True):
    player = Player(slug=slug, discord_id=slug, display_name=slug, leaderboard_opt_in=leaderboard_opt_in)
    session.add(player)
    session.flush()
    return player
