import hashlib
import importlib.util
import itertools
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from bot.models import DailySealedBuild, DailySealedPool, DailySealedVote
from bot.services.daily_sealed_post import best_build
from bot.tasks.daily_sealed_post import load_post_summaries

MIGRATIONS = Path(__file__).resolve().parents[2] / "alembic/versions"
DISTINCT_CARDS = itertools.count()


@pytest.mark.parametrize("days_ago, allowed", [(1, True), (0, False), (2, False)])
def test_votes_are_open_only_for_yesterday_s_pool(vote_sql, session, days_ago, allowed):
    day = sql_today(session) - timedelta(days=days_ago)
    builder = add_build(session, day)

    def cast():
        session.add(DailySealedVote(user_id=builder, day=day, build_key=build_key(builder)))
        session.commit()

    if allowed:
        cast()
    else:
        with pytest.raises(DBAPIError):
            cast()


def test_a_vote_for_a_key_with_no_build_that_day_is_refused(vote_sql, session):
    yesterday = sql_today(session) - timedelta(days=1)
    voter = add_build(session, yesterday)
    elsewhere = add_build(session, yesterday - timedelta(days=1))

    with pytest.raises(DBAPIError):
        session.add(DailySealedVote(user_id=voter, day=yesterday, build_key=build_key(elsewhere)))
        session.commit()


def test_the_most_voted_build_wins_and_a_tie_goes_to_the_build_that_reached_it_first(vote_sql, session):
    day = sql_today(session) - timedelta(days=2)
    first, second, third = (add_build(session, day, colors) for colors in ("WU", "BR", "RG"))
    session.execute(text("ALTER TABLE daily_sealed_votes DISABLE TRIGGER daily_sealed_votes_window"))
    start = datetime(2026, 12, 1, 14, tzinfo=timezone.utc)
    add_vote(session, day, second, start)
    add_vote(session, day, first, start + timedelta(minutes=1))
    add_vote(session, day, second, start + timedelta(minutes=2))
    add_vote(session, day, first, start + timedelta(minutes=3))
    add_vote(session, day, third, start + timedelta(minutes=4))
    session.commit()

    winner = best_build(session, day)

    assert (winner.votes, winner.colors) == (2, "BR")


def test_votes_for_an_identical_40_count_for_the_build_saved_first(vote_sql, session):
    day = sql_today(session) - timedelta(days=2)
    saved = datetime(2026, 12, 1, 12, tzinfo=timezone.utc)
    lands = {"W": 9, "U": 8}
    original = add_build(session, day, "WU", main=[3, 1, 2], basics=lands, saved_at=saved)
    copy = add_build(session, day, "WU", main=[1, 2, 3], basics=lands, saved_at=saved + timedelta(hours=1))
    other_lands = add_build(session, day, "WU", main=[1, 2, 3], basics={"W": 8, "U": 9}, saved_at=saved)
    session.execute(text("ALTER TABLE daily_sealed_votes DISABLE TRIGGER daily_sealed_votes_window"))
    start = datetime(2026, 12, 1, 14, tzinfo=timezone.utc)
    for minute, builder in enumerate((copy, copy, original, other_lands, other_lands)):
        add_vote(session, day, builder, start + timedelta(minutes=minute))
    session.commit()

    winner = best_build(session, day)

    assert (winner.votes, winner.colors) == (3, "WU")
    assert session.execute(
        text("SELECT build_key FROM public_daily_sealed_best_builds WHERE day = :day"), {"day": day},
    ).scalar_one() == build_key(original)


def test_the_original_build_can_be_voted_and_collects_its_copies_votes(vote_sql, session):
    yesterday = sql_today(session) - timedelta(days=1)
    voter = add_build(session, yesterday)
    session.get(DailySealedPool, yesterday).original_main = [4, 5, 6]
    session.add(DailySealedVote(user_id=voter, day=yesterday, build_key="original"))
    session.commit()

    closed = yesterday - timedelta(days=1)
    lands = {"W": 9, "U": 8}
    copy = add_build(session, closed, "WU", main=[6, 5, 4], basics=lands)
    pool = session.get(DailySealedPool, closed)
    pool.original_main, pool.original_basics, pool.colors = [4, 5, 6], lands, "WU"
    rival = add_build(session, closed, "BR")
    session.execute(text("ALTER TABLE daily_sealed_votes DISABLE TRIGGER daily_sealed_votes_window"))
    start = datetime(2026, 12, 1, 14, tzinfo=timezone.utc)
    for minute, key in enumerate((build_key(copy), build_key(rival), "original")):
        at = start + timedelta(minutes=minute)
        session.add(DailySealedVote(user_id=uuid.uuid4(), day=closed, build_key=key, updated_at=at))
    session.commit()

    winner = best_build(session, closed)

    assert (winner.votes, winner.colors, winner.name) == (2, "WU", "Original build")


def test_the_morning_post_shows_no_winner_when_the_vote_that_just_closed_had_none(vote_sql, session):
    today = sql_today(session)
    older = today - timedelta(days=5)
    session.execute(text("ALTER TABLE daily_sealed_votes DISABLE TRIGGER daily_sealed_votes_window"))
    add_vote(session, older, add_build(session, older), datetime(2026, 12, 1, 14, tzinfo=timezone.utc))
    add_build(session, today - timedelta(days=2))
    session.commit()

    _, _, winner = load_post_summaries(today)

    assert winner is None


def test_no_winner_shows_while_voting_is_open(vote_sql, session):
    yesterday = sql_today(session) - timedelta(days=1)
    builder = add_build(session, yesterday)
    session.add(DailySealedVote(user_id=add_build(session, yesterday), day=yesterday, build_key=build_key(builder)))
    session.commit()

    winner = best_build(session, yesterday)

    assert winner is None


@pytest.fixture
def vote_sql(engine):
    builds = load_migration("d4i1y5e4l3d1_daily_sealed")
    votes = load_migration("v8o1t2e3d4s5_daily_sealed_votes")
    with engine.begin() as conn:
        for statement in (
            builds.TODAY_FUNCTION_SQL,
            votes.BUILD_KEY_FUNCTION_SQL,
            votes.VOTE_CHECK_SQL,
            votes.BEST_BUILDS_SQL,
        ):
            conn.execute(text(statement))
    yield
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE daily_sealed_votes ENABLE TRIGGER daily_sealed_votes_window"))


def load_migration(name):
    spec = importlib.util.spec_from_file_location(name, MIGRATIONS / f"{name}.py")
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    return migration


def sql_today(session):
    return session.execute(text("SELECT daily_sealed_today()")).scalar_one()


def add_build(session, day, colors="WU", main=None, basics=None, saved_at=None):
    if session.get(DailySealedPool, day) is None:
        session.add(DailySealedPool(
            day=day, set_code="TRK", draft_event_id=f"event-{day}", player_id="player", format="Sealed", cards=[],
            wins=3, losses=3,
        ))
        session.flush()
    user_id = uuid.uuid4()
    cards = main if main is not None else [next(DISTINCT_CARDS)]
    session.add(DailySealedBuild(
        user_id=user_id, day=day, main=cards, basics=basics or {}, colors=colors,
        **({"updated_at": saved_at} if saved_at else {}),
    ))
    session.flush()
    return user_id


def add_vote(session, day, builder, at):
    session.add(DailySealedVote(user_id=uuid.uuid4(), day=day, build_key=build_key(builder), updated_at=at))


def build_key(user_id):
    return hashlib.sha256(str(user_id).encode()).hexdigest()[:12]
