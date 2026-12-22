"""Daily Sealed refuses a vote for the voter's own build

Revision ID: n0s3lfv0te01
Revises: ar3nac0ll001
Create Date: 2026-12-19
"""
from typing import Sequence, Union

from alembic import op


revision: str = "n0s3lfv0te01"
down_revision: Union[str, None] = "ar3nac0ll001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ORIGINAL_BUILD_KEY = "original"


def vote_check_sql(refuse_own_build: bool) -> str:
    own_build_check = """
    IF NEW.build_key = daily_sealed_build_key(NEW.user_id) THEN
        RAISE EXCEPTION 'You cannot vote for your own build';
    END IF;""" if refuse_own_build else ""
    return f"""
CREATE OR REPLACE FUNCTION daily_sealed_check_vote() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF NEW.day <> daily_sealed_today() - 1 THEN
        RAISE EXCEPTION 'Voting is open only for yesterday''s pool';
    END IF;{own_build_check}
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


VOTE_CHECK_SQL = vote_check_sql(refuse_own_build=True)


def upgrade() -> None:
    op.execute(VOTE_CHECK_SQL)


def downgrade() -> None:
    op.execute(vote_check_sql(refuse_own_build=False))
