"""Daily Sealed accepts votes for every closed pool

Revision ID: p4stv0te0001
Revises: n0s3lfv0te01
Create Date: 2026-12-21
"""
from typing import Sequence, Union

from alembic import op


revision: str = "p4stv0te0001"
down_revision: Union[str, None] = "n0s3lfv0te01"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ORIGINAL_BUILD_KEY = "original"
ANY_CLOSED_POOL = """
    IF NEW.day >= daily_sealed_today() THEN
        RAISE EXCEPTION 'Voting opens once the pool closes';
    END IF;"""
YESTERDAY_ONLY = """
    IF NEW.day <> daily_sealed_today() - 1 THEN
        RAISE EXCEPTION 'Voting is open only for yesterday''s pool';
    END IF;"""


def vote_check_sql(window_check: str) -> str:
    return f"""
CREATE OR REPLACE FUNCTION daily_sealed_check_vote() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN{window_check}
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


VOTE_CHECK_SQL = vote_check_sql(ANY_CLOSED_POOL)


def upgrade() -> None:
    op.execute(VOTE_CHECK_SQL)


def downgrade() -> None:
    op.execute(vote_check_sql(YESTERDAY_ONLY))
