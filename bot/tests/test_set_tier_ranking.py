import importlib.util
import uuid
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from bot.models import SetTier

MIGRATION = Path(__file__).resolve().parents[2] / "alembic/versions/s3tr4nk1ng01_set_tier_ranking.py"


def test_the_ranking_averages_ratings_and_leaves_out_didnt_play(ranking_sql, session):
    add_tiers(session, {"FIN": 10, "SPM": 1})
    add_tiers(session, {"FIN": 8, "SPM": 0})

    rows = session.execute(text(
        "SELECT set_code, votes, average, tier_s, tier_a, tier_f FROM public_set_tier_ranking ORDER BY set_code"
    )).all()

    assert [tuple(row) for row in rows] == [("FIN", 2, 9.0, 1, 1, 0), ("SPM", 1, 1.0, 0, 0, 1)]


@pytest.mark.parametrize("code, allowed", [("CHAOS", True), ("2X2", True), ("AB", False), ("TOOLONG", False)])
def test_custom_codes_hold_three_to_five_letters_or_numbers(session, code, allowed):
    if allowed:
        add_tiers(session, {code: 10})
    else:
        with pytest.raises(DBAPIError):
            add_tiers(session, {code: 10})


@pytest.fixture
def ranking_sql(engine):
    spec = importlib.util.spec_from_file_location(MIGRATION.stem, MIGRATION)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    with engine.begin() as conn:
        conn.execute(text(migration.RANKING_VIEW_SQL))


def add_tiers(session, scores: dict[str, int]) -> None:
    user_id = uuid.uuid4()
    for position, (code, score) in enumerate(scores.items()):
        session.add(SetTier(user_id=user_id, set_code=code, score=score, position=position))
    session.commit()
