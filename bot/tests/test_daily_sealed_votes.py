import hashlib
import importlib.util
import itertools
import uuid
from types import SimpleNamespace
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from bot.models import DailySealedBuild, DailySealedPool, DailySealedVote
from bot.services.daily_sealed_post import best_build, build_deck, top_gih_build
from bot.tasks.daily_sealed_post import button_urls

MIGRATIONS = Path(__file__).resolve().parents[2] / "alembic/versions"
DISTINCT_CARDS = itertools.count()


@pytest.mark.parametrize("days_ago, allowed", [(0, True), (1, True), (5, True), (-1, False)])
def test_votes_are_open_for_today_s_pool_and_every_past_pool(vote_sql, session, days_ago, allowed):
    open_vote_window(session)
    day = sql_today(session) - timedelta(days=days_ago)
    voter, builder = fill_pool(session, day)

    def cast():
        session.add(DailySealedVote(user_id=voter, day=day, build_key=build_key(builder)))
        session.commit()

    if allowed:
        cast()
    else:
        with pytest.raises(DBAPIError):
            cast()


def test_a_vote_before_the_window_opens_is_refused(vote_sql, session):
    session.execute(text(
        "CREATE OR REPLACE FUNCTION daily_sealed_vote_opens_at(pool_day date) RETURNS timestamptz "
        "LANGUAGE sql AS $$ SELECT 'infinity'::timestamptz $$"
    ))
    today = sql_today(session)
    voter, builder = fill_pool(session, today)

    with pytest.raises(DBAPIError):
        session.add(DailySealedVote(user_id=voter, day=today, build_key=build_key(builder)))
        session.commit()


def test_a_vote_before_the_pool_has_enough_builds_is_refused(vote_sql, session):
    open_vote_window(session)
    today = sql_today(session)
    voter, builder = fill_pool(session, today, builds=same_day_vote().MIN_BUILDS_TO_OPEN - 1)

    with pytest.raises(DBAPIError):
        session.add(DailySealedVote(user_id=voter, day=today, build_key=build_key(builder)))
        session.commit()


def test_a_past_pool_takes_votes_from_players_who_did_not_build_it(vote_sql, session):
    yesterday = sql_today(session) - timedelta(days=1)
    builder = add_build(session, yesterday)

    session.add(DailySealedVote(user_id=uuid.uuid4(), day=yesterday, build_key=build_key(builder)))
    session.commit()


def test_today_s_pool_takes_votes_from_players_who_did_not_build_it(vote_sql, session):
    open_vote_window(session)
    today = sql_today(session)
    _, builder = fill_pool(session, today)

    session.add(DailySealedVote(user_id=uuid.uuid4(), day=today, build_key=build_key(builder)))
    session.commit()


def test_a_vote_for_your_own_build_is_refused(vote_sql, session):
    open_vote_window(session)
    today = sql_today(session)
    builder, _ = fill_pool(session, today)

    with pytest.raises(DBAPIError):
        session.add(DailySealedVote(user_id=builder, day=today, build_key=build_key(builder)))
        session.commit()


def test_a_vote_for_a_key_with_no_build_that_day_is_refused(vote_sql, session):
    open_vote_window(session)
    today = sql_today(session)
    voter, _ = fill_pool(session, today)
    elsewhere = add_build(session, today - timedelta(days=1))

    with pytest.raises(DBAPIError):
        session.add(DailySealedVote(user_id=voter, day=today, build_key=build_key(elsewhere)))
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
    open_vote_window(session)
    today = sql_today(session)
    voter, _ = fill_pool(session, today)
    session.get(DailySealedPool, today).original_main = [4, 5, 6]
    session.add(DailySealedVote(user_id=voter, day=today, build_key="original"))
    session.commit()

    closed = today - timedelta(days=1)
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


def test_a_pool_with_no_votes_shows_the_build_with_the_highest_average_gih_win_rate(vote_sql, session):
    yesterday = sql_today(session) - timedelta(days=1)
    strong = add_build(session, yesterday, "WU", main=[0, 1, 2])
    add_build(session, yesterday, "BR", main=[3, 4])
    session.get(DailySealedPool, yesterday).cards = [
        {"name": "Ace", "types": ["Creature"]},
        {"name": "King", "types": ["Instant"]},
        {"name": "Plains", "types": ["Basic Land"]},
        {"name": "Two", "types": ["Creature"]},
        {"name": "Three", "types": ["Sorcery"]},
    ]
    session.commit()
    rates = {"Ace": 0.60, "King": 0.58, "Plains": 0.10, "Two": 0.62, "Three": 0.50}

    top = top_gih_build(session, yesterday, rates)

    assert (top.build_key, top.by_gih) == (build_key(strong), True)


def test_no_winner_shows_while_voting_is_open(vote_sql, session):
    open_vote_window(session)
    today = sql_today(session)
    voter, builder = fill_pool(session, today)
    session.add(DailySealedVote(user_id=voter, day=today, build_key=build_key(builder)))
    session.commit()

    winner = best_build(session, today)

    assert winner is None


def test_the_winning_build_s_deck_is_its_builder_s_cards_and_basics(vote_sql, session):
    day = sql_today(session) - timedelta(days=2)
    winner = add_build(session, day, "WU", main=[1, 0], basics={"W": 9, "U": 8})
    add_build(session, day, "BR", main=[2])
    pool = session.get(DailySealedPool, day)
    pool.cards = [{"name": "Alpha"}, {"name": "Beta"}, {"name": "Gamma"}]
    session.execute(text("ALTER TABLE daily_sealed_votes DISABLE TRIGGER daily_sealed_votes_window"))
    add_vote(session, day, winner, datetime(2026, 12, 1, 14, tzinfo=timezone.utc))
    session.commit()

    deck = build_deck(session, day, best_build(session, day).build_key)

    assert ([card["name"] for card in deck.cards], deck.basics) == (["Beta", "Alpha"], {"W": 9, "U": 8})


def test_a_vote_post_counts_as_posted_by_the_link_on_its_button():
    button = SimpleNamespace(url="https://site/daily-sealed/2026-12-22#vote", children=None)
    row = SimpleNamespace(url=None, children=[button])

    urls = button_urls([SimpleNamespace(url=None, children=[row])])

    assert urls == ["https://site/daily-sealed/2026-12-22#vote"]


@pytest.fixture
def vote_sql(engine):
    builds = load_migration("d4i1y5e4l3d1_daily_sealed")
    votes = load_migration("v8o1t2e3d4s5_daily_sealed_votes")
    no_self_vote = load_migration("n0s3lfv0te01_daily_sealed_no_self_vote")
    same_day = same_day_vote()
    without_build = load_migration("n0bu1ldv0te1_daily_sealed_vote_without_build")
    with engine.begin() as conn:
        for statement in (
            builds.TODAY_FUNCTION_SQL,
            votes.BUILD_KEY_FUNCTION_SQL,
            votes.VOTE_CHECK_SQL,
            no_self_vote.VOTE_CHECK_SQL,
            same_day.VOTE_OPENS_AT_FUNCTION_SQL,
            same_day.VOTE_CHECK_SQL,
            without_build.VOTE_CHECK_SQL,
            votes.BEST_BUILDS_SQL,
            same_day.BEST_BUILDS_SQL,
        ):
            conn.execute(text(statement))
    yield
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE daily_sealed_votes ENABLE TRIGGER daily_sealed_votes_window"))
        conn.execute(text(same_day.VOTE_OPENS_AT_FUNCTION_SQL))


def same_day_vote():
    return load_migration("s4m3d4yv0te1_daily_sealed_same_day_vote")


def open_vote_window(session):
    session.execute(text(
        "CREATE OR REPLACE FUNCTION daily_sealed_vote_opens_at(pool_day date) RETURNS timestamptz "
        "LANGUAGE sql AS $$ SELECT '-infinity'::timestamptz $$"
    ))


def fill_pool(session, day, builds=None):
    count = builds if builds is not None else same_day_vote().MIN_BUILDS_TO_OPEN
    builders = [add_build(session, day) for _ in range(count)]
    return builders[0], builders[-1]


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
