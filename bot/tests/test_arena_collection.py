import pytest

from bot.services.arena_collection import (
    ArenaCard,
    CollectionEntry,
    collection_entries,
    front_face_name,
    parse_snapshot,
    scryfall_set_code,
    set_progress,
)


@pytest.mark.parametrize(
    "new_set_copies, old_set_copies, expected",
    [
        (0, 4, 0),
        (1, 4, 4),
        (1, 1, 2),
        (2, 0, 2),
        (0, 0, 0),
    ],
)
def test_first_copy_in_a_set_unlocks_the_copies_from_every_printing(new_set_copies, old_set_copies, expected):
    cards = {1: _shockland("TRK"), 2: _shockland("RNA")}

    entries = collection_entries(cards, {1: new_set_copies, 2: old_set_copies})

    owned_by_set = {entry.set_code: entry.owned for entry in entries}
    assert owned_by_set["TRK"] == expected


def test_progress_counts_cards_held_and_copies_per_rarity():
    entries = [
        CollectionEntry("TRK", "The Holodeck", "rare", "M", 3),
        CollectionEntry("TRK", "Breeding Pool", "rare", "M", 0),
        CollectionEntry("TRK", "The Duras Sisters", "uncommon", "B", 4),
    ]

    progress = set_progress(entries)

    assert progress == {
        "TRK": {
            "rarities": {
                "rare": {"cards": 2, "held": 1, "copies": 3},
                "uncommon": {"cards": 1, "held": 1, "copies": 4},
            },
            "colors": {
                "M": {"cards": 2, "held": 1, "copies": 3},
                "B": {"cards": 1, "held": 1, "copies": 4},
            },
        }
    }


@pytest.mark.parametrize(
    "expansion, release_set, expected",
    [("Y26", "Y26-FRA", "YFRA"), ("DAR", "", "DOM"), ("SPG", "SPG-FRA", "SPG"), ("TRK", "", "TRK")],
)
def test_arena_set_codes_become_scryfall_codes(expansion, release_set, expected):
    assert scryfall_set_code(expansion, release_set) == expected


@pytest.mark.parametrize(
    "arena_name, expected",
    [("Dusk /// Dawn", "Dusk"), ("All Good Things . . .", "All Good Things..."), ("Blood Crypt", "Blood Crypt")],
)
def test_arena_names_become_front_face_names(arena_name, expected):
    assert front_face_name(arena_name) == expected


def test_empty_collection_is_rejected_before_it_can_replace_the_saved_one():
    with pytest.raises(ValueError):
        parse_snapshot('{"cards": [], "packs": [], "wildcards": {}, "mastery": null, "build": null}')


def _shockland(set_code: str) -> ArenaCard:
    return ArenaCard(set_code=set_code, name="Blood Crypt", collector_number="1", rarity="rare", color="M")
