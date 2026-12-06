"""public_pod_draft_events.scores_points, and cube boards scored like the Leaderboard

The same pre-release cutoff public_pod_scoring applies, so the leaderboard's Pod Draft color filter and Top colors
trophies count exactly the pods behind the pod points. public_cube_season_breakdown maps formats with the current
scoring_buckets.json groups and exposes leaderboard_opt_in, so the site's cube boards drop opted-out players and count
the LCQ and OpenDraft formats the bot's cube boards already count.

Revision ID: p0dsc0r3pts1
Revises: p0d3l0r4t1ng
Create Date: 2026-12-06
"""
from typing import Sequence, Union

from alembic import op


revision: str = "p0dsc0r3pts1"
down_revision: Union[str, None] = "p0d3l0r4t1ng"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


_AVATAR_URL = (
    "CASE WHEN p.avatar_hash IS NOT NULL AND p.discord_id IS NOT NULL "
    "THEN 'https://cdn.discordapp.com/avatars/' || p.discord_id || '/' || p.avatar_hash || '.png?size=128' "
    "ELSE NULL END"
)

_SCORES_POINTS = """
    NOT EXISTS (
        SELECT 1 FROM sets s
        WHERE s.code = upper(ev.set_code)
          AND s.end_date IS NOT NULL
          AND ev.event_time < (s.start_date::timestamp AT TIME ZONE 'America/New_York')
    )"""


def _events_view() -> str:
    return rf"""
CREATE OR REPLACE VIEW public_pod_draft_events AS
WITH ev AS (
    SELECT
        pde.*,
        trim(both '-' from regexp_replace(lower(pde.name), '[^a-z0-9]+', '-', 'g')) AS raw_slug,
        COALESCE(NULLIF((regexp_match(pde.name, 'Table\s+(\d+)\s*$', 'i'))[1], '')::int, 1) AS tbl_index,
        (pde.event_time <= now() OR pde.finalized_at IS NOT NULL) AS executed
    FROM pod_draft_events pde
),
ranked AS (
    SELECT id,
        ROW_NUMBER() OVER (PARTITION BY set_code ORDER BY event_time, tbl_index, id) AS ordinal
    FROM ev
    WHERE executed AND kind IS DISTINCT FROM 'mock'
)
SELECT
    ev.id AS event_id,
    CASE
        WHEN COUNT(*) OVER (PARTITION BY ev.raw_slug) > 1
        THEN ev.raw_slug || '-' || left(ev.id, 8)
        ELSE ev.raw_slug
    END AS slug,
    ev.name,
    ev.set_code,
    ev.kind,
    ev.event_date,
    ev.event_time,
    ev.format_label,
    COALESCE(rounds.total_rounds, 0)::int AS total_rounds,
    champ.player_slug         AS champion_player_slug,
    champ.display_name        AS champion_display_name,
    champ.avatar_url          AS champion_avatar_url,
    champ.deck_colors         AS champion_deck_colors,
    champ.record              AS champion_record,
    counts.participant_count,
    (ev.finalized_at IS NOT NULL OR counts.all_placed) AS is_finalized,
    ev.closed_decklist        AS closed_decklist,
    ranked.ordinal,
    ev.tbl_index              AS table_index,
    (ev.pairing_mode = 'team') AS is_team_draft,
    {_SCORES_POINTS} AS scores_points
FROM ev
LEFT JOIN ranked ON ranked.id = ev.id
LEFT JOIN LATERAL (
    SELECT
        COALESCE(p.display_name, pdp.display_name) AS display_name,
        pdp.record,
        pdp.deck_colors,
        p.slug AS player_slug,
        {_AVATAR_URL} AS avatar_url
    FROM pod_draft_participants pdp
    LEFT JOIN players p ON p.id = pdp.player_id
    WHERE pdp.event_id = ev.id AND pdp.placement = 1
    ORDER BY pdp.display_name ASC
    LIMIT 1
) champ ON TRUE
LEFT JOIN LATERAL (
    SELECT
        COUNT(*)::int AS participant_count,
        COALESCE(BOOL_AND(pdp.placement IS NOT NULL), FALSE) AS all_placed
    FROM pod_draft_participants pdp
    WHERE pdp.event_id = ev.id
) counts ON TRUE
LEFT JOIN LATERAL (
    SELECT MAX(round)::int AS total_rounds
    FROM pod_draft_matches
    WHERE event_id = ev.id
) rounds ON TRUE
ORDER BY ev.event_time DESC NULLS LAST;
"""


_CUBE_FORMAT_LABEL_CASE = """CASE
    WHEN b.format IN (
        'PremierDraft', 'ContenderDraft', 'PremierDraftRemixArtifacts', 'ArenaDirect_Draft', 'DraftChallenge'
    ) THEN 'Premier'
    WHEN b.format IN (
        'TradDraft', 'OpenDraft_D1_Bo3', 'OpenDraft_D2_Bo3', 'OpenDraft_D2_Draft1_Bo3', 'OpenDraft_D2_Draft2_Bo3',
        'OpenDraft_D2_Draft2B_Bo3', 'PickTwoTradDraft', 'DecathlonTradDraft'
    ) THEN 'Trad'
    WHEN b.format IN (
        'Sealed', 'TradSealed', 'ArenaDirect_Sealed', 'QualifierPlayInSealed', 'QualifierPlayInTradSealed',
        'Qualifier_D1_Sealed', 'Qualifier_D2_Sealed', 'OpenSealed_D1_Bo1', 'OpenSealed_D1_Bo3', 'OpenSealed_D2_Bo3',
        'OpenSealed_D2_Sealed1_Bo3', 'FIAB_Sealed'
    ) THEN 'Sealed'
    WHEN b.format IN (
        'QuickDraft', 'PickTwoDraft', 'Omniscience_Draft', 'Emblem_QuickDraft', 'DecathlonQuickDraft'
    ) THEN 'Quick'
    WHEN b.format IN ('LimitedChampionshipQualifier_Draft1', 'OpenDraft_D1_Bo1') THEN 'LCQ Draft 1'
    WHEN b.format IN ('LimitedChampionshipQualifier_Draft2', 'OpenDraft_D2_Bo1') THEN 'LCQ Draft 2'
    ELSE NULL
END"""

_CUBE_AVATAR_URL = """CASE WHEN b.avatar_hash IS NOT NULL AND b.discord_id IS NOT NULL
    THEN 'https://cdn.discordapp.com/avatars/' || b.discord_id || '/' || b.avatar_hash || '.png?size=128'
    ELSE NULL
END"""

_CUBE_BINNED_COLUMNS = """
    id, player_id, format, expansion, wins, losses, is_trophy, colors, end_rank, started_at, finished_at,
    seventeenlands_event_id, slug, display_name, avatar_hash, discord_id, leaderboard_opt_in, kind, label, set_code"""

CUBE_BREAKDOWN_VIEW = f"""
    CREATE OR REPLACE VIEW public_cube_season_breakdown AS
    WITH cube_events AS NOT MATERIALIZED (
        SELECT
            de.id, de.player_id, de.format, de.expansion, de.wins, de.losses, de.is_trophy, de.colors, de.end_rank,
            de.started_at, de.finished_at, de.seventeenlands_event_id,
            p.slug, p.display_name, p.avatar_hash, p.discord_id, p.leaderboard_opt_in,
            UPPER(COALESCE(NULLIF(split_part(de.expansion, ' - ', 2), ''), 'ARENA')) AS variant
        FROM draft_events de
        JOIN players p ON p.id = de.player_id
        JOIN sets s ON s.id = de.set_id
        WHERE s.code = 'CUBE' AND p.active = true AND de.started_at IS NOT NULL
    ),
    season_rows AS (
        SELECT ce.*, 'season'::text AS kind, cs.set_code AS label, 'CUBE-' || cs.set_code AS set_code
        FROM cube_events ce
        JOIN cube_seasons cs
            ON cs.variant = ce.variant
           AND ce.started_at::date BETWEEN cs.start_date AND cs.end_date
    ),
    variant_rows AS (
        SELECT ce.*, 'variant'::text AS kind, ce.variant AS label, 'CUBE-' || ce.variant AS set_code
        FROM cube_events ce
    ),
    binned AS (
        SELECT {_CUBE_BINNED_COLUMNS} FROM season_rows
        UNION ALL
        SELECT {_CUBE_BINNED_COLUMNS} FROM variant_rows
    )
    SELECT
        b.set_code,
        b.slug,
        b.display_name,
        {_CUBE_AVATAR_URL} AS avatar_url,
        {_CUBE_FORMAT_LABEL_CASE} AS format_label,
        COUNT(*)::int AS events,
        SUM(b.wins)::int AS wins,
        SUM(b.losses)::int AS losses,
        SUM(CASE WHEN b.is_trophy THEN 1 ELSE 0 END)::int AS trophies,
        b.leaderboard_opt_in
    FROM binned b
    GROUP BY b.set_code, b.slug, b.display_name, {_CUBE_AVATAR_URL}, {_CUBE_FORMAT_LABEL_CASE}, b.leaderboard_opt_in
    HAVING ({_CUBE_FORMAT_LABEL_CASE}) IS NOT NULL;
"""


def upgrade() -> None:
    op.execute(_events_view())
    op.execute(CUBE_BREAKDOWN_VIEW)
    for view in ("public_pod_draft_events", "public_cube_season_breakdown"):
        for role in ("anon", "authenticated"):
            op.execute(f"GRANT SELECT ON {view} TO {role};")


def downgrade() -> None:
    pass
