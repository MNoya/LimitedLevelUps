"""Daily Sealed best-build votes, with the winner named and the original build votable

Revision ID: v8o1t2e3d4s5
Revises: pu7n7s0a1b2c
Create Date: 2026-12-06
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql


revision: str = "v8o1t2e3d4s5"
down_revision: Union[str, None] = "pu7n7s0a1b2c"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

BUILD_KEY_FUNCTION_SQL = """
CREATE OR REPLACE FUNCTION daily_sealed_build_key(uid uuid) RETURNS text
LANGUAGE sql IMMUTABLE
AS $$ SELECT left(encode(sha256(uid::text::bytea), 'hex'), 12) $$;
"""


ORIGINAL_BUILD_KEY = "original"

DISPLAY_NAME = """coalesce(
    nullif(u.raw_user_meta_data->'custom_claims'->>'global_name', ''),
    nullif(u.raw_user_meta_data->>'full_name', ''),
    nullif(u.raw_user_meta_data->>'user_name', '')
)"""

BUILDERS_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS daily_sealed_builders (
    user_id uuid PRIMARY KEY,
    name    text NOT NULL
);
ALTER TABLE daily_sealed_builders ENABLE ROW LEVEL SECURITY;
"""

BUILDERS_SYNC_SQL = f"""
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'auth') THEN
        INSERT INTO daily_sealed_builders (user_id, name)
        SELECT DISTINCT u.id, {DISPLAY_NAME}
        FROM daily_sealed_builds b
        JOIN auth.users u ON u.id = b.user_id
        WHERE {DISPLAY_NAME} IS NOT NULL
        ON CONFLICT (user_id) DO UPDATE SET name = EXCLUDED.name;

        CREATE OR REPLACE FUNCTION sync_daily_sealed_builder()
        RETURNS trigger
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = public, auth
        AS $fn$
        BEGIN
            INSERT INTO public.daily_sealed_builders (user_id, name)
            SELECT u.id, {DISPLAY_NAME}
            FROM auth.users u
            WHERE u.id = NEW.user_id AND {DISPLAY_NAME} IS NOT NULL
            ON CONFLICT (user_id) DO UPDATE SET name = EXCLUDED.name;
            RETURN NEW;
        END;
        $fn$;

        DROP TRIGGER IF EXISTS daily_sealed_builds_sync_builder ON daily_sealed_builds;
        CREATE TRIGGER daily_sealed_builds_sync_builder
            AFTER INSERT OR UPDATE ON daily_sealed_builds
            FOR EACH ROW EXECUTE FUNCTION sync_daily_sealed_builder();
    END IF;
END $$;
"""

VOTE_CHECK_SQL = f"""
CREATE OR REPLACE FUNCTION daily_sealed_check_vote() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF NEW.day <> daily_sealed_today() - 1 THEN
        RAISE EXCEPTION 'Voting is open only for yesterday''s pool';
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

DROP TRIGGER IF EXISTS daily_sealed_votes_window ON daily_sealed_votes;
CREATE TRIGGER daily_sealed_votes_window BEFORE INSERT OR UPDATE ON daily_sealed_votes
FOR EACH ROW EXECUTE FUNCTION daily_sealed_check_vote();
"""

BEST_BUILDS_SQL = f"""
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
    WHERE v.day < daily_sealed_today() - 1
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


def upgrade() -> None:
    op.create_table(
        "daily_sealed_votes",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "day", sa.Date(), sa.ForeignKey("daily_sealed_pools.day", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("build_key", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("user_id", "day"),
    )
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.tables
                       WHERE table_schema = 'auth' AND table_name = 'users') THEN
                ALTER TABLE daily_sealed_votes
                    ADD CONSTRAINT daily_sealed_votes_user_id_fkey
                    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
            END IF;
        END $$;
    """)
    op.execute("ALTER TABLE daily_sealed_votes ENABLE ROW LEVEL SECURITY;")
    op.execute(BUILD_KEY_FUNCTION_SQL)
    op.execute(BUILDERS_TABLE_SQL)
    op.execute(BUILDERS_SYNC_SQL)
    op.execute(VOTE_CHECK_SQL)
    op.execute(BEST_BUILDS_SQL)
    op.execute(_owner_policies_sql())
    op.execute(_site_grants_sql())


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS public_daily_sealed_best_builds;")
    op.execute("DROP TRIGGER IF EXISTS daily_sealed_votes_window ON daily_sealed_votes;")
    op.execute("DROP FUNCTION IF EXISTS daily_sealed_check_vote();")
    op.drop_table("daily_sealed_votes")
    op.execute("DROP TRIGGER IF EXISTS daily_sealed_builds_sync_builder ON daily_sealed_builds;")
    op.execute("DROP FUNCTION IF EXISTS sync_daily_sealed_builder();")
    op.execute("DROP TABLE IF EXISTS daily_sealed_builders;")
    op.execute("DROP FUNCTION IF EXISTS daily_sealed_build_key(uuid);")


def _owner_policies_sql() -> str:
    statements = []
    for action, clause in (
        ("select", "USING (auth.uid() = user_id)"),
        ("insert", "WITH CHECK (auth.uid() = user_id)"),
        ("update", "USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)"),
    ):
        statements.append(f'DROP POLICY IF EXISTS "daily_sealed_votes_{action}" ON daily_sealed_votes;')
        statements.append(
            f'CREATE POLICY "daily_sealed_votes_{action}" ON daily_sealed_votes FOR {action.upper()} {clause};'
        )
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


def _site_grants_sql() -> str:
    return """
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
               AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                GRANT SELECT ON public_daily_sealed_best_builds TO anon;
                GRANT SELECT ON public_daily_sealed_best_builds TO authenticated;
                GRANT SELECT, INSERT, UPDATE ON daily_sealed_votes TO authenticated;
            END IF;
        END $$;
    """
