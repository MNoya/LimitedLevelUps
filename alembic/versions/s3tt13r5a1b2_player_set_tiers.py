"""Player set tiers fed by Set of the Year ballots, and their public view

Revision ID: s3tt13r5a1b2
Revises: s0y2p0l1l2a6
Create Date: 2026-12-13
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql


revision: str = "s3tt13r5a1b2"
down_revision: Union[str, None] = "s0y2p0l1l2a6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TIER_SCORES = (10, 8, 6, 4, 2, 1)
DIDNT_PLAY_SCORE = 0
ALLOWED_SCORES_SQL = ", ".join(str(score) for score in (*TIER_SCORES, DIDNT_PLAY_SCORE))

BALLOT_MIRROR_SQL = """
CREATE OR REPLACE FUNCTION set_poll_ballot_to_set_tiers() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM set_tiers WHERE user_id = OLD.user_id AND set_code = OLD.set_code;
        RETURN OLD;
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.score IS NOT DISTINCT FROM OLD.score THEN
        RETURN NEW;
    END IF;
    INSERT INTO set_tiers (user_id, set_code, score, position)
    VALUES (
        NEW.user_id,
        NEW.set_code,
        NEW.score,
        (SELECT COALESCE(max(position) + 1, 0) FROM set_tiers WHERE user_id = NEW.user_id)
    )
    ON CONFLICT (user_id, set_code) DO UPDATE SET score = EXCLUDED.score, updated_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_poll_ballots_to_set_tiers ON set_poll_ballots;
CREATE TRIGGER set_poll_ballots_to_set_tiers AFTER INSERT OR UPDATE OR DELETE ON set_poll_ballots
FOR EACH ROW EXECUTE FUNCTION set_poll_ballot_to_set_tiers();
"""

BACKFILL_SQL = """
DO $$
DECLARE
    known_users text := CASE WHEN to_regclass('auth.users') IS NOT NULL
        THEN 'WHERE b.user_id IN (SELECT id FROM auth.users)' ELSE '' END;
BEGIN
    EXECUTE format($backfill$
        INSERT INTO set_tiers (user_id, set_code, score, position, updated_at)
        SELECT DISTINCT ON (b.user_id, b.set_code) b.user_id, b.set_code, b.score, b.position, b.updated_at
        FROM set_poll_ballots b
        %s
        ORDER BY b.user_id, b.set_code, b.year DESC
        ON CONFLICT (user_id, set_code) DO NOTHING
    $backfill$, known_users);
END $$;
"""

PUBLIC_VIEW_SQL = """
CREATE OR REPLACE VIEW public_player_set_tiers AS
SELECT p.slug, t.set_code, t.score, t.position
FROM set_tiers t
JOIN auth.identities i ON i.user_id = t.user_id AND i.provider = 'discord'
JOIN players p ON p.discord_id = i.provider_id AND p.active
"""


def upgrade() -> None:
    op.create_table(
        "set_tiers",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("set_code", sa.Text(), nullable=False),
        sa.Column("score", sa.SmallInteger(), nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("user_id", "set_code"),
        sa.CheckConstraint(f"score IN ({ALLOWED_SCORES_SQL})", name="set_tiers_score"),
    )
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.tables
                       WHERE table_schema = 'auth' AND table_name = 'users') THEN
                ALTER TABLE set_tiers
                    ADD CONSTRAINT set_tiers_user_id_fkey
                    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
            END IF;
        END $$;
    """)
    op.execute("ALTER TABLE set_tiers ENABLE ROW LEVEL SECURITY;")
    op.execute(BALLOT_MIRROR_SQL)
    op.execute(BACKFILL_SQL)
    op.execute(_owner_policies_sql())
    op.execute(_site_sql())


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS public_player_set_tiers;")
    op.execute("DROP TRIGGER IF EXISTS set_poll_ballots_to_set_tiers ON set_poll_ballots;")
    op.execute("DROP FUNCTION IF EXISTS set_poll_ballot_to_set_tiers();")
    op.drop_table("set_tiers")


def _owner_policies_sql() -> str:
    statements = []
    for action, clause in (
        ("select", "USING (auth.uid() = user_id)"),
        ("insert", "WITH CHECK (auth.uid() = user_id)"),
        ("update", "USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)"),
        ("delete", "USING (auth.uid() = user_id)"),
    ):
        statements.append(f'DROP POLICY IF EXISTS "set_tiers_{action}" ON set_tiers;')
        statements.append(f'CREATE POLICY "set_tiers_{action}" ON set_tiers FOR {action.upper()} {clause};')
    body = "\n                ".join(statements)
    return f"""
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'auth' AND p.proname = 'uid'
            ) THEN
                {body}
            END IF;
        END $$;
    """


def _site_sql() -> str:
    return f"""
        DO $$
        BEGIN
            IF to_regclass('auth.identities') IS NOT NULL THEN
                EXECUTE $view${PUBLIC_VIEW_SQL}$view$;
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
               AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                GRANT SELECT, INSERT, UPDATE, DELETE ON set_tiers TO authenticated;
                IF to_regclass('public_player_set_tiers') IS NOT NULL THEN
                    GRANT SELECT ON public_player_set_tiers TO anon, authenticated;
                END IF;
            END IF;
        END $$;
    """
