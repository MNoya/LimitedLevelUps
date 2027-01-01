import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from bot.commands.test_group import HALL_OF_FAME
from bot.models import Player, PodDraftEvent, PodDraftParticipant
from bot.services import pod_log_colors, pod_tournament
from bot.services.pod_log_colors import BuildCard, fill_missing_deck_colors, read_build
from bot.services.pod_tournament import maybe_post_championship, settle_deck_colors


@pytest.mark.parametrize("cards, colors", [
    ({"U": 12, "B": 8, "R": 3}, "UBr"),
    ({"U": 11, "B": 8, "R": 4}, "UBR"),
    ({"U": 12, "B": 10, "BG hybrid": 1}, "UB"),
    ({"U": 12, "B": 3, "UB hybrid": 8}, "Ub"),
    ({"U": 12, "B": 10, "BG": 1}, "UBg"),
])
def test_a_fourth_card_makes_a_base_color_and_a_hybrid_counts_once(cards, colors):
    build = _build(cards)

    assert read_build(build, {"BG hybrid", "UB hybrid"}).colors == colors


def test_an_unfinished_deck_gives_no_colors():
    assert read_build(_build({"U": 42}), set()) is None


@pytest.mark.parametrize("cards, is_solid", [
    ({"U": 12, "B": 11}, True),
    ({"U": 12, "B": 9, "R": 2}, True),
    ({"U": 12, "B": 8, "R": 3}, True),
    ({"G": 14, "B": 5, "U": 2, "R": 1}, True),
    ({"U": 20, "B": 3}, False),
    ({"U": 14, "B": 4, "R": 4}, False),
    ({"U": 10, "B": 8, "R": 5}, False),
    ({"U": 14, "B": 13}, False),
])
def test_a_build_is_solid_when_its_other_colors_settle_a_close_one(cards, is_solid):
    assert read_build(_build(cards), set()).is_solid == is_solid


@pytest.mark.parametrize("red_cards_picked_late, colors", [([True, True], "UB"), ([True, False], "UBr")])
def test_a_splash_of_only_late_picks_is_ignored(red_cards_picked_late, colors):
    red_cards = [BuildCard("Red", ("R",), False, late) for late in red_cards_picked_late]

    assert read_build(_build({"U": 12, "B": 9}) + red_cards, set()).colors == colors


def test_only_seats_without_colors_are_filled(session, monkeypatch):
    monkeypatch.setattr(pod_log_colors, "_hybrid_card_names", lambda cards: set())
    answered, missing = _finished_pod(session, _drafted_build(12, 11))

    filled = asyncio.run(fill_missing_deck_colors(missing.event_id))
    session.expire_all()

    assert filled == 1
    assert (answered.deck_colors, missing.deck_colors) == ("WU", "BR")


@pytest.mark.parametrize("red_cards, closed_decklist, colors, asked", [
    (11, False, "BR", []),
    (3, False, None, [HALL_OF_FAME[1]]),
    (11, True, None, [HALL_OF_FAME[1]]),
])
def test_only_players_without_a_solid_build_are_asked_for_colors(
    session, monkeypatch, red_cards, closed_decklist, colors, asked,
):
    monkeypatch.setattr(pod_log_colors, "_hybrid_card_names", lambda cards: set())
    _answered, missing = _finished_pod(session, _drafted_build(23 - red_cards, red_cards), closed_decklist)
    asked_players = []

    async def open_dm(bot, discord_id):
        asked_players.append(discord_id)

    monkeypatch.setattr(pod_tournament, "fetch_dm_user", open_dm)
    manager = SimpleNamespace(event_id=missing.event_id, bot=None, deck_colors_settled=False)

    asyncio.run(settle_deck_colors(manager))
    session.expire_all()

    assert missing.deck_colors == colors
    assert asked_players == asked


@pytest.mark.parametrize("wait_is_over, colors", [(True, "BR"), (False, None)])
def test_colors_are_filled_for_the_podium_only_when_the_wait_is_over(session, monkeypatch, wait_is_over, colors):
    monkeypatch.setattr(pod_log_colors, "_hybrid_card_names", lambda cards: set())
    _answered, missing = _finished_pod(session, _drafted_build(12, 11))
    colors_on_the_trophy_card = []

    async def post_trophy_card(manager, *, force):
        session.expire_all()
        colors_on_the_trophy_card.append(missing.deck_colors)

    monkeypatch.setattr(pod_tournament, "maybe_post_trophy_hype", post_trophy_card)
    manager = SimpleNamespace(event_id=missing.event_id, pairing_mode="swiss", champion_announced=True)

    asyncio.run(maybe_post_championship(manager, force=wait_is_over))

    assert colors_on_the_trophy_card == [colors]


def _build(cards):
    build = []
    for kind, count in cards.items():
        build += [BuildCard(kind, tuple(kind.split()[0]), False, False)] * count
    return build


def _drafted_build(black_cards, red_cards):
    black = {"n": "Black", "c": ["B"], "type": "Creature"}
    red = {"n": "Red", "c": ["R"], "type": "Creature"}
    return [black] * black_cards + [red] * red_cards


def _finished_pod(session, build, closed_decklist=False):
    finalized_at = datetime.now(timezone.utc)
    deck = {"main": list(range(len(build))), "side": []}
    event = PodDraftEvent(
        event_date=finalized_at.date(), event_time=finalized_at, set_code="FRA", name="Pod", draftmancer_session="s1",
        discord_thread_id="t1", socket_status="closed", finalized_at=finalized_at, closed_decklist=closed_decklist,
        draft_log={
            "seats": HALL_OF_FAME[:2], "cards": build, "packs": [[]] * 6, "picks": [[[], [], []]] * 2,
            "decks": [deck, deck],
        },
    )
    session.add(event)
    session.flush()
    answered, missing = (
        PodDraftParticipant(event_id=event.id, display_name=name, seat_index=seat, player=_player(name))
        for seat, name in enumerate(HALL_OF_FAME[:2])
    )
    answered.deck_colors = "WU"
    session.add_all([answered, missing])
    session.commit()
    return answered, missing


def _player(name):
    return Player(slug=name.lower().replace(" ", "-"), discord_id=name, display_name=name)
