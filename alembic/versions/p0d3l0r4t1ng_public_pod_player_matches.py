"""Each reported pod match with both players resolved, for the site's Head to Head

Revision ID: p0d3l0r4t1ng
Revises: w7m1y2p3l4a5
Create Date: 2026-12-06
"""
from typing import Sequence, Union

from alembic import op


revision: str = "p0d3l0r4t1ng"
down_revision: Union[str, None] = "w7m1y2p3l4a5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(f"""
        CREATE OR REPLACE VIEW public_pod_player_matches AS
        WITH matches AS (
            SELECT
                pdm.event_id,
                pde.event_time,
                pdm.round,
                COALESCE(pdm.pairing_index, 0) AS pairing_index,
                {_normalized("pdm.player_a_name")} AS a_name,
                {_normalized("pdm.player_b_name")} AS b_name,
                {_normalized("pdm.winner_name")} AS winner
            FROM pod_draft_matches pdm
            JOIN pod_draft_events pde ON pde.id = pdm.event_id
            WHERE pde.kind <> 'mock'
              AND pdm.winner_name IS NOT NULL
              AND pdm.winner_name <> '(skipped)'
              AND pdm.player_a_name <> '(bye)'
              AND pdm.player_b_name <> '(bye)'
        ),
        sides AS (
            SELECT
                event_id, event_time, round, pairing_index,
                CASE WHEN winner = a_name THEN a_name ELSE b_name END AS winner_name,
                CASE WHEN winner = a_name THEN b_name ELSE a_name END AS loser_name
            FROM matches
            WHERE winner IN (a_name, b_name)
        ),
        participant_names AS (
            SELECT DISTINCT ON (named.event_id, named.name)
                named.event_id,
                named.name,
                p.slug,
                p.display_name,
                CASE WHEN p.avatar_hash IS NOT NULL AND p.discord_id IS NOT NULL
                     THEN 'https://cdn.discordapp.com/avatars/' || p.discord_id || '/' || p.avatar_hash
                          || '.png?size=128'
                END AS avatar_url
            FROM (
                SELECT pdp.event_id, pdp.player_id, {_normalized("pdp.draftmancer_name")} AS name, 0 AS preference
                FROM pod_draft_participants pdp
                WHERE pdp.player_id IS NOT NULL AND pdp.draftmancer_name IS NOT NULL
                UNION ALL
                SELECT pdp.event_id, pdp.player_id, {_normalized("pdp.display_name")} AS name, 1 AS preference
                FROM pod_draft_participants pdp
                WHERE pdp.player_id IS NOT NULL
            ) named
            JOIN players p ON p.id = named.player_id
            ORDER BY named.event_id, named.name, named.preference
        )
        SELECT
            s.event_id,
            s.event_time,
            s.round,
            s.pairing_index,
            s.winner_name,
            w.slug AS winner_slug,
            w.display_name AS winner_display_name,
            w.avatar_url AS winner_avatar_url,
            s.loser_name,
            l.slug AS loser_slug,
            l.display_name AS loser_display_name,
            l.avatar_url AS loser_avatar_url
        FROM sides s
        LEFT JOIN participant_names w ON w.event_id = s.event_id AND w.name = s.winner_name
        LEFT JOIN participant_names l ON l.event_id = s.event_id AND l.name = s.loser_name;
    """)
    op.execute("GRANT SELECT ON public_pod_player_matches TO anon;")
    op.execute("GRANT SELECT ON public_pod_player_matches TO authenticated;")


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS public_pod_player_matches;")


def _normalized(column: str) -> str:
    trailing_nickname = r"\s*\([^()]*\)\s*$|\s+$"
    arena_id = r"(#[0-9?]+|[_@][0-9]{5})$"
    lowered = f"lower(replace({column}, chr(92), ''))"
    return f"regexp_replace(regexp_replace({lowered}, '{trailing_nickname}', ''), '{arena_id}', '')"
