from datetime import datetime, timedelta, timezone

import pytest

from bot.commands.test_group import HALL_OF_FAME
from bot.models import PodDraftEvent, PodDraftParticipant
from bot.services import pod_log_colors
from bot.services.pod_log_colors import BuildCard, build_colors, fill_missing_deck_colors_sync


@pytest.mark.parametrize("cards, colors", [
    ({"U": 12, "B": 8, "R": 3}, "UBr"),
    ({"U": 11, "B": 8, "R": 4}, "UBR"),
    ({"U": 12, "B": 10, "BG hybrid": 1}, "UB"),
    ({"U": 12, "B": 3, "UB hybrid": 8}, "Ub"),
    ({"U": 12, "B": 10, "BG": 1}, "UBg"),
    ({"U": 42}, None),
])
def test_a_fourth_card_makes_a_base_color_and_a_hybrid_counts_once(cards, colors):
    build = _build(cards)

    assert build_colors(build, {"BG hybrid", "UB hybrid"}) == colors


@pytest.mark.parametrize("red_cards_picked_late, colors", [([True, True], "UB"), ([True, False], "UBr")])
def test_a_splash_of_only_late_picks_is_ignored(red_cards_picked_late, colors):
    red_cards = [BuildCard("Red", ("R",), False, late) for late in red_cards_picked_late]

    assert build_colors(_build({"U": 12, "B": 9}) + red_cards, set()) == colors


def test_only_seats_without_colors_are_filled(session, monkeypatch):
    monkeypatch.setattr(pod_log_colors, "_hybrid_card_names", lambda cards: set())
    now = datetime.now(timezone.utc)
    answered, missing = _finished_pod(session, now - timedelta(hours=5), _drafted_build(12, 11))

    filled = fill_missing_deck_colors_sync(now - timedelta(days=7), now - timedelta(hours=3))
    session.expire_all()

    assert filled == 1
    assert (answered.deck_colors, missing.deck_colors) == ("WU", "BR")


def _build(cards):
    build = []
    for kind, count in cards.items():
        build += [BuildCard(kind, tuple(kind.split()[0]), False, False)] * count
    return build


def _drafted_build(black_cards, red_cards):
    black = {"n": "Black", "c": ["B"], "type": "Creature"}
    red = {"n": "Red", "c": ["R"], "type": "Creature"}
    return [black] * black_cards + [red] * red_cards


def _finished_pod(session, finalized_at, build):
    deck = {"main": list(range(len(build))), "side": []}
    event = PodDraftEvent(
        event_date=finalized_at.date(), event_time=finalized_at, set_code="FRA", name="Pod", draftmancer_session="s1",
        discord_thread_id="t1", socket_status="closed", finalized_at=finalized_at,
        draft_log={
            "seats": HALL_OF_FAME[:2], "cards": build, "packs": [[]] * 6, "picks": [[[], [], []]] * 2,
            "decks": [deck, deck],
        },
    )
    session.add(event)
    session.flush()
    answered = PodDraftParticipant(event_id=event.id, display_name=HALL_OF_FAME[0], seat_index=0, deck_colors="WU")
    missing = PodDraftParticipant(event_id=event.id, display_name=HALL_OF_FAME[1], seat_index=1)
    session.add_all([answered, missing])
    session.commit()
    return answered, missing
