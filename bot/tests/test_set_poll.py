import importlib.util
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from bot.models import SetPollBallot, SetPollYear

MIGRATION = Path(__file__).resolve().parents[2] / "alembic/versions/s0y2p0l1l2a6_set_poll_ballots.py"
YEAR = 2026
SETS = ["ECL", "TMT", "SOS", "MSH", "HOB", "FRA", "TRK"]


@pytest.mark.parametrize("opened_days_ago, closes_in_days, allowed", [(1, 1, True), (2, -1, False), (-1, 2, False)])
def test_ballots_are_accepted_only_inside_the_window(poll_sql, session, opened_days_ago, closes_in_days, allowed):
    add_poll(session, opened_days_ago=opened_days_ago, closes_in_days=closes_in_days)

    def vote():
        session.add(SetPollBallot(user_id=uuid.uuid4(), year=YEAR, set_code="FRA", score=10))
        session.commit()

    if allowed:
        vote()
    else:
        with pytest.raises(DBAPIError):
            vote()


@pytest.mark.parametrize("set_code, score", [("ONE", 10), ("FRA", 7)])
def test_a_set_outside_the_poll_or_a_score_off_the_tiers_is_refused(poll_sql, session, set_code, score):
    add_poll(session)

    with pytest.raises(DBAPIError):
        session.add(SetPollBallot(user_id=uuid.uuid4(), year=YEAR, set_code=set_code, score=score))
        session.commit()


def test_results_stay_hidden_until_enough_players_have_placed_a_set(poll_sql, session):
    add_poll(session, min_voters=3)
    first, second = uuid.uuid4(), uuid.uuid4()
    add_ballot(session, first, {"FRA": 10, "SOS": 8})
    add_ballot(session, second, {"FRA": 8})

    hidden = results(session)
    add_ballot(session, uuid.uuid4(), {"FRA": 6})
    shown = results(session)

    assert hidden == {}
    assert shown == {"FRA": (3, 8.0, 1, 1, 1), "SOS": (1, 8.0, 0, 1, 0)}


@pytest.fixture
def poll_sql(engine):
    migration = load_migration()
    with engine.begin() as conn:
        for statement in (migration.BALLOT_CHECK_SQL, migration.STATUS_VIEW_SQL, migration.RESULTS_VIEW_SQL):
            conn.execute(text(statement))


def load_migration():
    spec = importlib.util.spec_from_file_location(MIGRATION.stem, MIGRATION)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    return migration


def add_poll(session, opened_days_ago=1, closes_in_days=1, min_voters=10):
    now = datetime.now(timezone.utc)
    session.add(SetPollYear(
        year=YEAR, set_codes=SETS, opens_at=now - timedelta(days=opened_days_ago),
        closes_at=now + timedelta(days=closes_in_days), min_voters=min_voters,
    ))
    session.commit()


def add_ballot(session, user_id, scores):
    for set_code, score in scores.items():
        session.add(SetPollBallot(user_id=user_id, year=YEAR, set_code=set_code, score=score))
    session.commit()


def results(session):
    rows = session.execute(text(
        "SELECT set_code, votes, average, tier_s, tier_a, tier_b FROM public_set_poll_results WHERE year = :year"
    ), {"year": YEAR})
    return {row.set_code: (row.votes, row.average, row.tier_s, row.tier_a, row.tier_b) for row in rows}
