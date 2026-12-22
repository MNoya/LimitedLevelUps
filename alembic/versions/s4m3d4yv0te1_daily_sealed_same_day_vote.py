"""Daily Sealed votes open on today's pool once it has enough builds and stay open on every past pool

Revision ID: s4m3d4yv0te1
Revises: p4stv0te0001
Create Date: 2026-12-22
"""
from typing import Sequence, Union

from alembic import op


revision: str = "s4m3d4yv0te1"
down_revision: Union[str, None] = "p4stv0te0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ORIGINAL_BUILD_KEY = "original"
VOTE_OPEN_DELAY = "1 hour"
MIN_BUILDS_TO_OPEN = 5
TURNOVER = "08:00"
TURNOVER_TZ = "America/New_York"

VOTE_OPENS_AT_FUNCTION_SQL = f"""
CREATE OR REPLACE FUNCTION daily_sealed_vote_opens_at(pool_day date) RETURNS timestamptz
LANGUAGE sql STABLE
AS $$ SELECT ((pool_day + time '{TURNOVER}') AT TIME ZONE '{TURNOVER_TZ}') + interval '{VOTE_OPEN_DELAY}' $$;
"""

SAME_DAY_WINDOW = f"""
    IF NEW.day > daily_sealed_today() THEN
        RAISE EXCEPTION 'This pool has not opened';
    END IF;
    IF NEW.day = daily_sealed_today() THEN
        IF now() < daily_sealed_vote_opens_at(NEW.day) THEN
            RAISE EXCEPTION 'Voting opens {VOTE_OPEN_DELAY} after the pool';
        END IF;
        IF (SELECT count(*) FROM daily_sealed_builds b WHERE b.day = NEW.day) < {MIN_BUILDS_TO_OPEN} THEN
            RAISE EXCEPTION 'Voting opens once {MIN_BUILDS_TO_OPEN} builds are saved';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM daily_sealed_builds b WHERE b.day = NEW.day AND b.user_id = NEW.user_id) THEN
            RAISE EXCEPTION 'Save your own build to vote';
        END IF;
    END IF;"""

ANY_CLOSED_POOL = """
    IF NEW.day >= daily_sealed_today() THEN
        RAISE EXCEPTION 'Voting opens once the pool closes';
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


def best_builds_sql(closed_before: str) -> str:
    return f"""
CREATE OR REPLACE VIEW public_daily_sealed_best_builds AS
WITH candidates AS (
    SELECT b.user_id, b.day, b.colors, b.main, b.basics, b.updated_at,
           daily_sealed_build_key(b.user_id) AS build_key
    FROM daily_sealed_builds b
    UNION ALL
    SELECT NULL, p.day, p.colors, p.original_main, p.original_basics, '-infinity'::timestamptz,
           '{ORIGINAL_BUILD_KEY}'
    FROM daily_sealed_pools p
    WHERE cardinality(p.original_main) > 0
),
builds AS (
    SELECT c.user_id, c.day, c.colors, c.build_key,
           first_value(c.build_key) OVER (
               PARTITION BY c.day, ARRAY(SELECT card FROM unnest(c.main) AS card ORDER BY card), c.basics
               ORDER BY c.updated_at, c.build_key
           ) AS earliest_key
    FROM candidates c
),
tally AS (
    SELECT v.day, b.earliest_key AS build_key, count(*)::int AS votes, max(v.updated_at) AS settled_at
    FROM daily_sealed_votes v
    JOIN builds b ON b.day = v.day AND b.build_key = v.build_key
    WHERE v.day < {closed_before}
    GROUP BY v.day, b.earliest_key
)
SELECT DISTINCT ON (tally.day)
       tally.day,
       tally.build_key,
       tally.votes,
       b.colors,
       CASE WHEN b.build_key = '{ORIGINAL_BUILD_KEY}' THEN 'Original build' ELSE w.name END AS name
FROM tally
JOIN builds b ON b.day = tally.day AND b.build_key = tally.build_key
LEFT JOIN daily_sealed_builders w ON w.user_id = b.user_id
ORDER BY tally.day, tally.votes DESC, tally.settled_at, tally.build_key;
"""


VOTE_CHECK_SQL = vote_check_sql(SAME_DAY_WINDOW)
BEST_BUILDS_SQL = best_builds_sql("daily_sealed_today()")


def upgrade() -> None:
    op.execute(VOTE_OPENS_AT_FUNCTION_SQL)
    op.execute(VOTE_CHECK_SQL)
    op.execute(BEST_BUILDS_SQL)


def downgrade() -> None:
    op.execute(vote_check_sql(ANY_CLOSED_POOL))
    op.execute(best_builds_sql("daily_sealed_today() - 1"))
    op.execute("DROP FUNCTION IF EXISTS daily_sealed_vote_opens_at(date);")
