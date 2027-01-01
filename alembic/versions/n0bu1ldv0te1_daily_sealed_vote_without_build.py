"""Daily Sealed accepts votes on today's pool from players without a build of their own

Revision ID: n0bu1ldv0te1
Revises: s3tt13rst3p1
Create Date: 2027-01-01
"""
from typing import Sequence, Union

from alembic import op


revision: str = "n0bu1ldv0te1"
down_revision: Union[str, None] = "s3tt13rst3p1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ORIGINAL_BUILD_KEY = "original"
VOTE_OPEN_DELAY = "1 hour"
MIN_BUILDS_TO_OPEN = 5


def vote_check_sql(needs_own_build: bool) -> str:
    own_build_check = """
        IF NOT EXISTS (SELECT 1 FROM daily_sealed_builds b WHERE b.day = NEW.day AND b.user_id = NEW.user_id) THEN
            RAISE EXCEPTION 'Save your own build to vote';
        END IF;""" if needs_own_build else ""
    return f"""
CREATE OR REPLACE FUNCTION daily_sealed_check_vote() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF NEW.day > daily_sealed_today() THEN
        RAISE EXCEPTION 'This pool has not opened';
    END IF;
    IF NEW.day = daily_sealed_today() THEN
        IF now() < daily_sealed_vote_opens_at(NEW.day) THEN
            RAISE EXCEPTION 'Voting opens {VOTE_OPEN_DELAY} after the pool';
        END IF;
        IF (SELECT count(*) FROM daily_sealed_builds b WHERE b.day = NEW.day) < {MIN_BUILDS_TO_OPEN} THEN
            RAISE EXCEPTION 'Voting opens once {MIN_BUILDS_TO_OPEN} builds are saved';
        END IF;{own_build_check}
    END IF;
    IF NEW.build_key = daily_sealed_build_key(NEW.user_id) THEN
        RAISE EXCEPTION 'You cannot vote for your own build';
    END IF;
    IF NEW.build_key = '{ORIGINAL_BUILD_KEY}' THEN
        IF NOT EXISTS (
            SELECT 1 FROM daily_sealed_pools p WHERE p.day = NEW.day AND cardinality(p.original_main) > 0
        ) THEN
            RAISE EXCEPTION 'This pool has no original build';
        END IF;
    ELSE
        IF NOT EXISTS (
            SELECT 1 FROM daily_sealed_builds b
            WHERE b.day = NEW.day AND daily_sealed_build_key(b.user_id) = NEW.build_key
        ) THEN
            RAISE EXCEPTION 'No build with that key on this day';
        END IF;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;
"""


VOTE_CHECK_SQL = vote_check_sql(needs_own_build=False)


def upgrade() -> None:
    op.execute(VOTE_CHECK_SQL)


def downgrade() -> None:
    op.execute(vote_check_sql(needs_own_build=True))
