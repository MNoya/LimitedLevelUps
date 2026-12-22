import pytest

from bot.services.pod_review_stats import pod_review_stats


def test_colors_count_each_deck_and_late_cards_rank_by_win_rate():
    cards = [_card(f"Card {index}", "W" if index % 2 else "U") for index in range(36)]
    packs = [list(range(start, start + 6)) for start in range(0, 36, 6)]
    log = {
        "seats": ["Finkel", "LSV"], "cards": cards, "packs": packs,
        "picks": [[[0] * 6 for _pack in range(3)] for _seat in range(2)],
        "decks": [{"main": [0, 2, 4]}, {"main": [1, 3, 0]}],
    }
    win_rates = {"Card 0": 0.70, "Card 4": 0.55, "Card 5": 0.60}

    stats = pod_review_stats(log, win_rates)

    assert stats.colors_by_seat == {"Finkel": "U", "LSV": "WU"}
    assert stats.first_pick_by_seat == {"Finkel": "Card 0", "LSV": "Card 6"}
    assert [late.card.name for late in stats.late_cards] == ["Card 5", "Card 4"]
    assert [(passed.seat, passed.taken) for passed in stats.late_cards[1].passes] == [
        ("Finkel", "Card 0"), ("LSV", "Card 1"), ("Finkel", "Card 2"), ("LSV", "Card 3"),
    ]


@pytest.mark.parametrize("win_rates, expected", [
    ({"Card 0": 0.70, "Card 1": 0.60, "Card 6": 0.54, "Card 8": 0.54}, {"Card 0", "Card 6"}),
    ({"Card 0": 0.60, "Card 1": 0.53, "Card 6": 0.53, "Card 8": 0.54}, {"Card 6"}),
    ({"Card 0": 0.50, "Card 1": 0.51, "Card 12": 0.65, "Card 13": 0.65}, {"Card 0"}),
])
def test_a_close_call_is_a_random_first_pick_among_two_bombs_and_close_strong_pairs(win_rates, expected):
    weak_cards = {f"Weak {index}": 0.50 for index in range(9)}
    cards = [_card(f"Card {index}", "W") for index in range(36)]
    packs = [list(range(start, start + 6)) for start in range(0, 36, 6)]
    log = {
        "seats": ["Finkel", "LSV"], "cards": cards, "packs": packs, "decks": [],
        "picks": [[[0] * 6 for _pack in range(3)] for _seat in range(2)],
    }

    calls = [pod_review_stats(log | {"sid": f"pod-{index}"}, win_rates | weak_cards).close_call for index in range(20)]

    assert {call.taken.name for call in calls} == expected


def _card(name, color):
    return {"n": name, "c": [color], "type": "Creature", "s": "fra"}
