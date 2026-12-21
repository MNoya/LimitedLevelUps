"""Record the Arena collection sync, its sign-in key and whether the Mastery Pass is unlocked

Revision ID: ar3nac0ll001
Revises: s3tt1d3nt1a2
Create Date: 2026-12-19
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "ar3nac0ll001"
down_revision: Union[str, None] = "s3tt1d3nt1a2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "tracker_set_economy", sa.Column("pass_unlocked", sa.Boolean(), nullable=False, server_default=sa.false())
    )
    op.execute("""
        DO $$
        DECLARE
            user_ref text := 'uuid PRIMARY KEY';
        BEGIN
            IF to_regclass('auth.users') IS NOT NULL THEN
                user_ref := 'uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE';
            END IF;

            EXECUTE format('
                CREATE TABLE tracker_collection_syncs (
                    user_id     %s,
                    synced_at   timestamptz NOT NULL DEFAULT now(),
                    cards_owned integer     NOT NULL,
                    gold        integer     NOT NULL,
                    gems        integer     NOT NULL,
                    vault_progress double precision NOT NULL,
                    wildcards   jsonb       NOT NULL,
                    arena_build text        NOT NULL,
                    sets        jsonb       NOT NULL
                )', user_ref);
            EXECUTE format('
                CREATE TABLE tracker_sync_keys (
                    user_id      %s,
                    key_hash     text        NOT NULL UNIQUE,
                    created_at   timestamptz NOT NULL DEFAULT now(),
                    last_used_at timestamptz
                )', user_ref);

            ALTER TABLE tracker_sync_keys ENABLE ROW LEVEL SECURITY;

            ALTER TABLE tracker_collection_syncs ENABLE ROW LEVEL SECURITY;
            IF to_regprocedure('auth.uid()') IS NOT NULL THEN
                CREATE POLICY tracker_collection_syncs_select ON tracker_collection_syncs
                    FOR SELECT USING (auth.uid() = user_id);
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                GRANT SELECT ON tracker_collection_syncs TO authenticated;
            END IF;
        END $$;
    """)


def downgrade() -> None:
    op.execute("DROP TABLE tracker_sync_keys;")
    op.execute("DROP TABLE tracker_collection_syncs;")
    op.drop_column("tracker_set_economy", "pass_unlocked")
