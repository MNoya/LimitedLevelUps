"""Daily Sealed running vote count on the public pools view

Revision ID: w9c4o5u6n7t8
Revises: v8o1t2e3d4s5
Create Date: 2026-12-11
"""
from typing import Sequence, Union

from alembic import op


revision: str = "w9c4o5u6n7t8"
down_revision: Union[str, None] = "v8o1t2e3d4s5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

POOLS_VIEW_COLUMNS = """
       p.day,
       p.set_code,
       row_number() OVER (PARTITION BY p.set_code ORDER BY p.day)::int AS pool_number,
       p.format,
       p.cards,
       p.original_main,
       p.colors,
       p.wins,
       p.losses,
       (SELECT count(*) FROM daily_sealed_builds b WHERE b.day = p.day)::int AS build_count,
       p.original_basics"""

VOTE_COUNT_COLUMN = """,
       (SELECT count(*) FROM daily_sealed_votes v WHERE v.day = p.day)::int AS vote_count"""

POOLS_VIEW_SOURCE = """
FROM daily_sealed_pools p
WHERE p.day <= daily_sealed_today();
"""

SITE_GRANTS_SQL = """
    DO $$
    BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
           AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            GRANT SELECT ON public_daily_sealed_pools TO anon;
            GRANT SELECT ON public_daily_sealed_pools TO authenticated;
        END IF;
    END $$;
"""


def upgrade() -> None:
    columns = f"{POOLS_VIEW_COLUMNS}{VOTE_COUNT_COLUMN}"
    op.execute(f"CREATE OR REPLACE VIEW public_daily_sealed_pools AS SELECT{columns}{POOLS_VIEW_SOURCE}")


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS public_daily_sealed_pools;")
    op.execute(f"CREATE VIEW public_daily_sealed_pools AS SELECT{POOLS_VIEW_COLUMNS}{POOLS_VIEW_SOURCE}")
    op.execute(SITE_GRANTS_SQL)
