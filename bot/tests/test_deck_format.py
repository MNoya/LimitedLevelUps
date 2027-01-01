from __future__ import annotations

from types import SimpleNamespace

from bot.services.deck_format import DeckFormat, cards_by_known_set, format_of_cards, normalize_card_name

SETS_BY_CARD = {
    normalize_card_name("He's Dead, Jim"): {"TRK"},
    normalize_card_name("Plasma Cascade"): {"TRK"},
    normalize_card_name("Naked Time"): {"TRK", "VOW"},
    normalize_card_name("Tergrid's Shadow"): {"KHM"},
    normalize_card_name("Master Skald"): {"KHM"},
    normalize_card_name("Warhorn Blast"): {"KHM"},
    normalize_card_name("Oko, Thief of Crowns"): {"ELD"},
    normalize_card_name("Crabomination"): {"MH3"},
}
REAL_NAMES = frozenset({
    normalize_card_name(name) for name in ("Hullbreacher", "Mox Diamond", "Lingering Souls", "Containment Priest")
})


def test_cards_from_the_latest_set():
    names = ["He's Dead, Jim", "Plasma Cascade", "Naked Time", "Misread Name"]

    assert format_of_cards(names, SETS_BY_CARD, REAL_NAMES, latest_set="TRK") == DeckFormat.LATEST


def test_cards_from_an_older_set():
    names = ["Tergrid’s Shadow", "Master Skald", "Warhorn Blast"]

    assert format_of_cards(names, SETS_BY_CARD, REAL_NAMES, latest_set="TRK") == DeckFormat.OLDER


def test_cards_from_many_sets_are_a_cube():
    names = ["Oko, Thief of Crowns", "Crabomination", "Master Skald", "Plasma Cascade", "Warhorn Blast"]

    assert format_of_cards(names, SETS_BY_CARD, REAL_NAMES, latest_set="TRK") == DeckFormat.CUBE


def test_real_cards_outside_the_known_sets_are_a_cube():
    names = ["Hullbreacher", "Mox Diamond", "Lingering Souls", "Containment Priest", "Crabomination"]

    assert format_of_cards(names, SETS_BY_CARD, REAL_NAMES, latest_set="TRK") == DeckFormat.CUBE


def test_too_few_readable_cards_make_no_guess():
    names = ["Oko, Thief of Crowns", "Crabomination", "Misread Name", "Another Misread"]

    assert format_of_cards(names, SETS_BY_CARD, REAL_NAMES, latest_set="TRK") is None


def test_an_older_set_without_17lands_stats_is_not_a_cube():
    names = ["Mogis's Favor", "Omen of the Dead", "Mire Triton", "Warbriar Blessing", "Wolfwillow Haven"]
    without_live_stats = SimpleNamespace(
        cloudflare_account_id=None, cloudflare_kv_namespace_id=None, cloudflare_kv_token=None,
    )

    sets_by_card = cards_by_known_set("TRK", without_live_stats)

    assert format_of_cards(names, sets_by_card, REAL_NAMES, latest_set="TRK") == DeckFormat.OLDER
