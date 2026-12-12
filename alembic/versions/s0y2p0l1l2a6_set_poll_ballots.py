"""Set of the Year ballots, poll windows and the public status and results views

Revision ID: s0y2p0l1l2a6
Revises: w9c4o5u6n7t8
Create Date: 2026-12-12
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql


revision: str = "s0y2p0l1l2a6"
down_revision: Union[str, None] = "w9c4o5u6n7t8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TIER_SCORES = {"s": 10, "a": 8, "b": 6, "c": 4, "d": 2, "f": 1}

SEED_2026_SQL = """
INSERT INTO set_poll_years (year, set_codes, opens_at, closes_at, min_voters)
VALUES (
    2026,
    ARRAY['ECL', 'TMT', 'SOS', 'MSH', 'HOB', 'FRA', 'TRK'],
    '2026-12-12 00:00:00'::timestamp AT TIME ZONE 'America/New_York',
    '2026-12-31 23:59:59'::timestamp AT TIME ZONE 'America/New_York',
    10
)
ON CONFLICT (year) DO NOTHING;
"""

BALLOT_CHECK_SQL = f"""
CREATE OR REPLACE FUNCTION set_poll_check_ballot() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    ballot set_poll_ballots := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    poll set_poll_years;
BEGIN
    SELECT * INTO poll FROM set_poll_years WHERE year = ballot.year;
    IF NOT FOUND OR now() < poll.opens_at OR now() > poll.closes_at THEN
        RAISE EXCEPTION 'Voting is closed for %', ballot.year;
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    IF NOT NEW.set_code = ANY (poll.set_codes) THEN
        RAISE EXCEPTION '% is not in the % poll', NEW.set_code, NEW.year;
    END IF;
    IF NEW.score NOT IN ({", ".join(str(score) for score in TIER_SCORES.values())}) THEN
        RAISE EXCEPTION '% is not a tier score', NEW.score;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_poll_ballots_window ON set_poll_ballots;
CREATE TRIGGER set_poll_ballots_window BEFORE INSERT OR UPDATE OR DELETE ON set_poll_ballots
FOR EACH ROW EXECUTE FUNCTION set_poll_check_ballot();
"""

STATUS_VIEW_SQL = """
CREATE OR REPLACE VIEW public_set_poll_status AS
SELECT y.year,
       count(DISTINCT b.user_id)::int AS voters,
       y.min_voters,
       y.opens_at,
       y.closes_at,
       count(DISTINCT b.user_id) >= y.min_voters AS unlocked
FROM set_poll_years y
LEFT JOIN set_poll_ballots b ON b.year = y.year
GROUP BY y.year;
"""

TIER_COUNT_COLUMNS = ",\n       ".join(
    f"count(*) FILTER (WHERE b.score = {score})::int AS tier_{label}" for label, score in TIER_SCORES.items()
)

RESULTS_VIEW_SQL = f"""
CREATE OR REPLACE VIEW public_set_poll_results AS
SELECT b.year,
       b.set_code,
       count(*)::int AS votes,
       round(avg(b.score), 2)::float8 AS average,
       {TIER_COUNT_COLUMNS}
FROM set_poll_ballots b
JOIN public_set_poll_status s ON s.year = b.year AND s.unlocked
GROUP BY b.year, b.set_code;
"""


def upgrade() -> None:
    op.create_table(
        "set_poll_years",
        sa.Column("year", sa.SmallInteger(), primary_key=True),
        sa.Column("set_codes", postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column("opens_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("closes_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("min_voters", sa.SmallInteger(), nullable=False),
    )
    op.create_table(
        "set_poll_ballots",
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "year", sa.SmallInteger(), sa.ForeignKey("set_poll_years.year", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("set_code", sa.Text(), nullable=False),
        sa.Column("score", sa.SmallInteger(), nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("user_id", "year", "set_code"),
    )
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.tables
                       WHERE table_schema = 'auth' AND table_name = 'users') THEN
                ALTER TABLE set_poll_ballots
                    ADD CONSTRAINT set_poll_ballots_user_id_fkey
                    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
            END IF;
        END $$;
    """)
    op.execute("ALTER TABLE set_poll_years ENABLE ROW LEVEL SECURITY;")
    op.execute("ALTER TABLE set_poll_ballots ENABLE ROW LEVEL SECURITY;")
    op.execute(SEED_2026_SQL)
    op.execute(BALLOT_CHECK_SQL)
    op.execute(STATUS_VIEW_SQL)
    op.execute(RESULTS_VIEW_SQL)
    op.execute(_owner_policies_sql())
    op.execute(_site_grants_sql())


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS public_set_poll_results;")
    op.execute("DROP VIEW IF EXISTS public_set_poll_status;")
    op.execute("DROP TRIGGER IF EXISTS set_poll_ballots_window ON set_poll_ballots;")
    op.execute("DROP FUNCTION IF EXISTS set_poll_check_ballot();")
    op.drop_table("set_poll_ballots")
    op.drop_table("set_poll_years")


def _owner_policies_sql() -> str:
    statements = []
    for action, clause in (
        ("select", "USING (auth.uid() = user_id)"),
        ("insert", "WITH CHECK (auth.uid() = user_id)"),
        ("update", "USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)"),
        ("delete", "USING (auth.uid() = user_id)"),
    ):
        statements.append(f'DROP POLICY IF EXISTS "set_poll_ballots_{action}" ON set_poll_ballots;')
        statements.append(
            f'CREATE POLICY "set_poll_ballots_{action}" ON set_poll_ballots FOR {action.upper()} {clause};'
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
                GRANT SELECT ON public_set_poll_status TO anon;
                GRANT SELECT ON public_set_poll_status TO authenticated;
                GRANT SELECT ON public_set_poll_results TO anon;
                GRANT SELECT ON public_set_poll_results TO authenticated;
                GRANT SELECT, INSERT, UPDATE, DELETE ON set_poll_ballots TO authenticated;
            END IF;
        END $$;
    """
