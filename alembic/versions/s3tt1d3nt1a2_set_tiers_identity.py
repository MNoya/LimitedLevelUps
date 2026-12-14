"""Give public_player_set_tiers the player's name and avatar so any ranked list has a public page

Revision ID: s3tt1d3nt1a2
Revises: s3tt13r5a1b2
Create Date: 2026-12-14
"""

from typing import Sequence, Union

from alembic import op


revision: str = "s3tt1d3nt1a2"
down_revision: Union[str, None] = "s3tt13r5a1b2"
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

ORIGINAL_VIEW_SQL = """
CREATE VIEW public_player_set_tiers AS
SELECT p.slug, t.set_code, t.score, t.position
FROM set_tiers t
JOIN auth.identities i ON i.user_id = t.user_id AND i.provider = 'discord'
JOIN players p ON p.discord_id = i.provider_id AND p.active
"""


def upgrade() -> None:
    op.execute(_replace_view_sql(IDENTITY_VIEW_SQL, drop_first=False))


def downgrade() -> None:
    op.execute(_replace_view_sql(ORIGINAL_VIEW_SQL, drop_first=True))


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
