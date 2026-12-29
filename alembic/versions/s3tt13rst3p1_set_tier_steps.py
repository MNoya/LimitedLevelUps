"""Save the optional + or - of a set inside its tier

Revision ID: s3tt13rst3p1
Revises: s3tr4nk1ng01
Create Date: 2026-12-29
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "s3tt13rst3p1"
down_revision: Union[str, None] = "s3tr4nk1ng01"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

IDENTITY_VIEW_SQL = """
CREATE OR REPLACE VIEW public_player_set_tiers AS
SELECT p.slug, t.set_code, t.score, t.position, p.display_name,
    CASE WHEN p.avatar_hash IS NOT NULL
        THEN 'https://cdn.discordapp.com/avatars/' || p.discord_id || '/' || p.avatar_hash || '.png?size=128'
    END AS avatar_url
FROM set_tiers t
JOIN auth.identities i ON i.user_id = t.user_id AND i.provider = 'discord'
JOIN players p ON p.discord_id = i.provider_id AND p.active
"""

STEP_VIEW_SQL = IDENTITY_VIEW_SQL.replace("END AS avatar_url", "END AS avatar_url, t.step")


def upgrade() -> None:
    op.add_column("set_tiers", sa.Column("step", sa.SmallInteger(), nullable=True))
    op.create_check_constraint("set_tiers_step", "set_tiers", "step IN (1, 0, -1)")
    op.execute(_replace_view_sql(STEP_VIEW_SQL, drop_first=False))


def downgrade() -> None:
    op.execute(_replace_view_sql(IDENTITY_VIEW_SQL, drop_first=True))
    op.drop_constraint("set_tiers_step", "set_tiers")
    op.drop_column("set_tiers", "step")


def _replace_view_sql(view_sql: str, drop_first: bool) -> str:
    drop = "DROP VIEW IF EXISTS public_player_set_tiers;" if drop_first else ""
    return f"""
        DO $$
        BEGIN
            IF to_regclass('auth.identities') IS NOT NULL THEN
                {drop}
                EXECUTE $view${view_sql}$view$;
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
                   AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                    GRANT SELECT ON public_player_set_tiers TO anon, authenticated;
                END IF;
            END IF;
        END $$;
    """
