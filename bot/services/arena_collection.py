import json
import re
import sqlite3
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

PLAYSET = 4
BASIC_LAND_RARITY = 1
RARITY_NAMES = {2: "common", 3: "uncommon", 4: "rare", 5: "mythic"}
COLOR_LETTERS = {"1": "W", "2": "U", "3": "B", "4": "R", "5": "G"}
SCRYFALL_SET_CODES = {"DAR": "DOM", "CONF": "CON"}


@dataclass(frozen=True)
class ArenaCard:
    set_code: str
    name: str
    collector_number: str
    rarity: str
    color: str


@dataclass(frozen=True)
class ArenaSnapshot:
    copies_by_grp_id: dict[int, int]
    packs_by_collation: dict[int, int]
    gold: int
    gems: int
    vault_progress: float
    wildcards: dict[str, int]
    mastery_track: str | None
    mastery_level: int | None
    arena_build: str


@dataclass(frozen=True)
class CollectionEntry:
    set_code: str
    card_name: str
    rarity: str
    color: str
    owned: int


def parse_snapshot(reader_output: str) -> ArenaSnapshot:
    reading = json.loads(reader_output)
    if not reading["cards"]:
        raise ValueError("Arena returned an empty collection")
    mastery = reading["mastery"] or {"track": None, "level": None}
    return ArenaSnapshot(
        copies_by_grp_id=dict(reading["cards"]),
        packs_by_collation=dict(reading["packs"]),
        gold=reading["gold"],
        gems=reading["gems"],
        vault_progress=round(reading["vault_progress"], 1),
        wildcards=reading["wildcards"],
        mastery_track=mastery["track"],
        mastery_level=mastery["level"],
        arena_build=reading["build"] or "unknown",
    )


def load_arena_cards(card_database: Path) -> dict[int, ArenaCard]:
    connection = sqlite3.connect(f"file:{card_database}?mode=ro", uri=True)
    try:
        names = dict(connection.execute("SELECT LocId, Loc FROM Localizations_enUS ORDER BY Formatted DESC"))
        printings = connection.execute(
            "SELECT GrpId, ExpansionCode, DigitalReleaseSet, TitleId, CollectorNumber, Rarity, Colors FROM Cards "
            "WHERE IsToken = 0 AND IsPrimaryCard = 1 AND IsRebalanced = 0 AND Rarity > ?",
            (BASIC_LAND_RARITY,),
        ).fetchall()
    finally:
        connection.close()
    cards = {}
    for grp_id, expansion, release_set, title_id, collector_number, rarity, colors in printings:
        cards[grp_id] = ArenaCard(
            set_code=scryfall_set_code(expansion, release_set),
            name=front_face_name(names[title_id]),
            collector_number=collector_number,
            rarity=RARITY_NAMES[rarity],
            color=color_group(colors),
        )
    return cards


def scryfall_set_code(expansion: str, release_set: str) -> str:
    alchemy = re.fullmatch(r"Y\d\d-(\w+)", release_set or "")
    if alchemy:
        return f"Y{alchemy.group(1)}"
    return SCRYFALL_SET_CODES.get(expansion, expansion)


def color_group(arena_colors: str) -> str:
    colors = [color for color in arena_colors.split(",") if color]
    if not colors:
        return "C"
    if len(colors) > 1:
        return "M"
    return COLOR_LETTERS[colors[0]]


def front_face_name(arena_name: str) -> str:
    return arena_name.split(" // ")[0].split(" /// ")[0].replace(" . . .", "...").strip()


def collection_entries(cards: dict[int, ArenaCard], copies_by_grp_id: dict[int, int]) -> list[CollectionEntry]:
    copies_by_name: Counter[str] = Counter()
    copies_in_set: Counter[tuple[str, str]] = Counter()
    printings: dict[tuple[str, str], ArenaCard] = {}
    for grp_id, card in cards.items():
        copies = copies_by_grp_id.get(grp_id, 0)
        copies_by_name[card.name] += copies
        copies_in_set[card.set_code, card.name] += copies
        printings.setdefault((card.set_code, card.name), card)

    entries = []
    for (set_code, name), card in printings.items():
        unlocked_in_set = copies_in_set[set_code, name] > 0
        owned = min(copies_by_name[name], PLAYSET) if unlocked_in_set else 0
        entries.append(CollectionEntry(set_code, name, card.rarity, card.color, owned))
    return entries


def set_progress(entries: list[CollectionEntry]) -> dict[str, dict[str, dict[str, dict[str, int]]]]:
    progress: dict[str, dict[str, dict[str, dict[str, int]]]] = {}
    for entry in entries:
        in_set = progress.setdefault(entry.set_code, {"rarities": {}, "colors": {}})
        for group, key in (("rarities", entry.rarity), ("colors", entry.color)):
            tally = in_set[group].setdefault(key, {"cards": 0, "held": 0, "copies": 0})
            tally["cards"] += 1
            tally["held"] += entry.owned > 0
            tally["copies"] += entry.owned
    return progress
