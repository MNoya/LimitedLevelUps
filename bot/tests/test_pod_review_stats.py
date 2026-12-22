import pytest

from bot.services.pod_review_stats import pod_review_stats


def test_stats_read_each_deck_and_first_pick():
    log = _draft_log() | {"decks": [{"main": [0, 2, 4]}, {"main": [1, 3, 0]}]}

    stats = pod_review_stats(log, {})

    assert stats.colors_by_seat == {"Finkel": "U", "LSV": "WU"}
    assert stats.first_pick_by_seat == {"Finkel": "Card 0", "LSV": "Card 6"}


def test_late_cards_are_the_furthest_slide_of_each_pack_round():
    weak_cards = {f"Weak {index}": 0.50 for index in range(9)}
    win_rates = weak_cards | {"Card 3": 0.60, "Card 4": 0.58, "Card 5": 0.51, "Card 12": 0.70, "Card 14": 0.62}

    stats = pod_review_stats(_draft_log(), win_rates)

    late = [(card.card.name, card.rank_in_pack, card.pack, card.pick) for card in stats.late_cards]
    assert late == [("Card 3", 1, 1, 4), ("Card 14", 2, 2, 3)]
    assert [(passed.seat, passed.taken) for passed in stats.late_cards[0].passes] == [
        ("Finkel", "Card 0"), ("LSV", "Card 1"), ("Finkel", "Card 2"),
    ]


@pytest.mark.parametrize("win_rates, expected", [
    ({"Card 0": 0.70, "Card 1": 0.60, "Card 6": 0.54, "Card 8": 0.54}, {"Card 0", "Card 6"}),
    ({"Card 0": 0.60, "Card 1": 0.53, "Card 6": 0.53, "Card 8": 0.54}, {"Card 6"}),
    ({"Card 0": 0.50, "Card 1": 0.51, "Card 12": 0.65, "Card 13": 0.65}, {"Card 0"}),
])
def test_a_close_call_is_a_random_first_pick_among_two_bombs_and_close_strong_pairs(win_rates, expected):
    weak_cards = {f"Weak {index}": 0.50 for index in range(9)}
    log = _draft_log()

    calls = [pod_review_stats(log | {"sid": f"pod-{index}"}, win_rates | weak_cards).close_call for index in range(20)]

    assert {call.taken.name for call in calls} == expected


def _draft_log():
    return {
        "seats": ["Finkel", "LSV"],
        "cards": [_card(f"Card {index}", "W" if index % 2 else "U") for index in range(36)],
        "packs": [list(range(start, start + 6)) for start in range(0, 36, 6)],
        "picks": [[[0] * 6 for _pack in range(3)] for _seat in range(2)],
        "decks": [],
    }


def _card(name, color):
    return {"n": name, "c": [color], "type": "Creature", "s": "fra"}
