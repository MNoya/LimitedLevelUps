"""Rank sets by the average of every Set Tier List and accept custom set codes of 3 to 5 characters

Revision ID: s3tr4nk1ng01
Revises: s4m3d4yv0te1
Create Date: 2026-12-23
"""

from typing import Sequence, Union

from alembic import op


revision: str = "s3tr4nk1ng01"
down_revision: Union[str, None] = "s4m3d4yv0te1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

CODE_CONSTRAINT = "set_tiers_code"
CODE_RULE = "set_code ~ '^[A-Z0-9]{3,5}$'"

RANKING_VIEW_SQL = """
CREATE OR REPLACE VIEW public_set_tier_ranking AS
SELECT set_code,
       count(*)::int AS votes,
       round(avg(score), 2)::double precision AS average,
       (count(*) FILTER (WHERE score = 10))::int AS tier_s,
       (count(*) FILTER (WHERE score = 8))::int AS tier_a,
       (count(*) FILTER (WHERE score = 6))::int AS tier_b,
       (count(*) FILTER (WHERE score = 4))::int AS tier_c,
       (count(*) FILTER (WHERE score = 2))::int AS tier_d,
       (count(*) FILTER (WHERE score = 1))::int AS tier_f
FROM set_tiers
WHERE score > 0
GROUP BY set_code
"""

GRANT_SQL = """
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
       AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT SELECT ON public_set_tier_ranking TO anon, authenticated;
    END IF;
END $$;
"""


def upgrade() -> None:
    op.create_check_constraint(CODE_CONSTRAINT, "set_tiers", CODE_RULE, postgresql_not_valid=True)
    op.execute(RANKING_VIEW_SQL)
    op.execute(GRANT_SQL)


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS public_set_tier_ranking;")
    op.drop_constraint(CODE_CONSTRAINT, "set_tiers", type_="check")
