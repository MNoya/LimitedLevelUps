"""Signed-in player's own slug

Revision ID: w7m1y2p3l4a5
Revises: e5b2a7s1i3c9
Create Date: 2026-12-05
"""
from typing import Sequence, Union

from alembic import op


revision: str = "w7m1y2p3l4a5"
down_revision: Union[str, None] = "e5b2a7s1i3c9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM pg_proc pr
                JOIN pg_namespace ns ON ns.oid = pr.pronamespace
                WHERE ns.nspname = 'auth' AND pr.proname = 'uid'
            ) AND to_regclass('auth.identities') IS NOT NULL THEN
                EXECUTE $view$
                    CREATE OR REPLACE VIEW public_my_player AS
                    SELECT p.slug
                    FROM players p
                    WHERE p.active = true
                      AND p.discord_id = (
                          SELECT i.provider_id FROM auth.identities i
                          WHERE i.user_id = auth.uid() AND i.provider = 'discord'
                          LIMIT 1
                      )
                $view$;
                GRANT SELECT ON public_my_player TO anon, authenticated;
            END IF;
        END
        $$;
    """)


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS public_my_player;")
