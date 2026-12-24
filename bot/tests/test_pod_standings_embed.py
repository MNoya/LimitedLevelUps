import pytest

from bot.services.pod_swiss import Standing
from bot.services.pod_tournament import (
    build_champion_embed,
    clean_caption,
    italicize_lines,
    normalize_player_name,
)


@pytest.mark.parametrize("raw, expected", [
    ("2-1 WGb splash", "WGb splash"),
    ("3:0, easy", "easy"),
    ("0-2-1 dropped after two", "dropped after two"),
    ("3-0 6-0 boomer jund", "6-0 boomer jund"),
    ("2-1 4 color stuff", "4 color stuff"),
])
def test_clean_caption_strips_only_the_leading_match_record(raw, expected):
    cleaned = clean_caption(raw)

    assert cleaned == expected


@pytest.mark.parametrize("caption, expected", [
    ("UR Spells\n- Very fun deck\n* Lost to soup", "_UR Spells_\n_• Very fun deck_\n_• Lost to soup_"),
    ("UR Spells\n1. Very fun deck\n2. Lost to soup", "_UR Spells_\n_1\\. Very fun deck_\n_2\\. Lost to soup_"),
    ("-1 land\n2.5 stars", "_-1 land_\n_2.5 stars_"),
])
def test_italicized_lines_never_start_a_discord_list(caption, expected):
    italicized = italicize_lines(caption)

    assert italicized == expected


def test_medals_hidden_while_champion_undecided():
    embed = build_champion_embed(
        _standings(), pending_count=1, champion_locked=False,
    )
    assert "Arcyl" in embed.description
    for medal in ("🥇", "🥈", "🥉"):
        assert medal not in embed.description


def test_champion_medal_shown_once_locked_even_with_matches_pending():
    embed = build_champion_embed(
        _standings(), pending_count=1, champion_locked=True,
    )
    assert "1. 🥇 Arcyl" in embed.description  # 3-0 champion is uncatchable, medal shows now
    assert "🥈" not in embed.description  # runner-up medals wait for all results
    assert "🥉" not in embed.description


def test_medals_shown_once_standings_final():
    embed = build_champion_embed(_standings(), pending_count=0)
    assert "1. 🥇 Arcyl" in embed.description
    assert "2. 🥈 Elfandor" in embed.description
    assert "3. 🥉 Bramblewick" in embed.description


def test_draft_log_link_points_at_in_site_reviewer_keyed_on_slug():
    key = normalize_player_name("Arcyl")
    embed = build_champion_embed(
        _standings(),
        event_name="SOS Early Pod Draft 4",
        displays={key: {"display_name": "Arcyl", "slug": "arcyl"}},
        event_has_log=True, )

    assert "/pods/sos-early-pod-draft-4/arcyl" in embed.description
    assert "magicprotools.com" not in embed.description


def test_draft_log_link_omitted_without_slug():
    key = normalize_player_name("Arcyl")
    embed = build_champion_embed(
        _standings(),
        event_name="SOS Early Pod Draft 4",
        displays={key: {"display_name": "Arcyl", "slug": None}},
        event_has_log=True, )

    assert "Draft Log" not in embed.description


def test_draft_log_link_omitted_without_event_log():
    key = normalize_player_name("Arcyl")
    embed = build_champion_embed(
        _standings(),
        event_name="SOS Early Pod Draft 4",
        displays={key: {"display_name": "Arcyl", "slug": "arcyl"}},
        event_has_log=False, )

    assert "Draft Log" not in embed.description


def _standing(rank: int, name: str, wins: int, losses: int) -> Standing:
    return Standing(
        rank=rank, player_id=f"p{rank}", player_name=name,
        wins=wins, losses=losses, omw_pct=0.5, gw_pct=0.5, ogw_pct=0.5,
    )


def _standings() -> list[Standing]:
    return [
        _standing(1, "Arcyl", 3, 0),
        _standing(2, "Elfandor", 2, 1),
        _standing(3, "Bramblewick", 2, 1),
    ]
