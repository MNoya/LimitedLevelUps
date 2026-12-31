from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime

import requests
from sqlalchemy import select, update

from bot.config import USER_AGENT
from bot.database import SessionLocal
from bot.mana_cost import MANA_COLORS, is_monocolor_castable_hybrid
from bot.models import PodDraftEvent, PodDraftParticipant
from bot.scripts.draftmancer_log import walk


@dataclass(frozen=True)
class BuildCard:
    name: str
    colors: tuple[str, ...]
    is_land: bool
    is_late_pick: bool


def fill_missing_deck_colors_sync(finalized_after: datetime, finalized_before: datetime) -> int:
    """Set colors from the draft log's saved build for seats that have none, and say how many were set"""
    builds = _builds_without_colors(finalized_after, finalized_before)
    hybrids = _hybrid_card_names(card for build in builds.values() for card in build)
    seats_by_colors = defaultdict(list)
    for participant_id, build in builds.items():
        colors = build_colors(build, hybrids)
        if colors is not None:
            seats_by_colors[colors].append(participant_id)
    filled = 0
    with SessionLocal() as session:
        for colors, participant_ids in seats_by_colors.items():
            result = session.execute(
                update(PodDraftParticipant)
                .where(PodDraftParticipant.id.in_(participant_ids), PodDraftParticipant.deck_colors.is_(None))
                .values(deck_colors=colors)
            )
            filled += result.rowcount
        session.commit()
    return filled


def build_colors(build: list[BuildCard], hybrids: set[str]) -> str | None:
    """Base colors in uppercase, then splashes in lowercase. None when the build is not a finished deck"""
    fewest_spells, most_spells = 21, 28
    spells = [card for card in build if not card.is_land]
    if not fewest_spells <= len(spells) <= most_spells:
        return None
    counts = Counter()
    for card in spells:
        if card.name not in hybrids:
            counts.update(card.colors)
    hybrid_counts = Counter()
    for card in spells:
        if card.name in hybrids:
            hybrid_counts[_most_played(card.colors, counts)] += 1
    chosen_colors = set()
    for card in spells:
        if not card.is_late_pick:
            chosen_colors.update(card.colors)
    return _base_and_splash(counts + hybrid_counts, chosen_colors)


def _builds_without_colors(finalized_after: datetime, finalized_before: datetime) -> dict[str, list[BuildCard]]:
    builds = {}
    with SessionLocal() as session:
        rows = session.execute(
            select(PodDraftParticipant.id, PodDraftParticipant.seat_index, PodDraftEvent.draft_log)
            .join(PodDraftEvent, PodDraftEvent.id == PodDraftParticipant.event_id)
            .where(
                PodDraftParticipant.deck_colors.is_(None),
                PodDraftParticipant.seat_index.is_not(None),
                PodDraftEvent.draft_log.is_not(None),
                PodDraftEvent.finalized_at.between(finalized_after, finalized_before),
            )
        )
        for participant_id, seat, draft_log in rows:
            if seat < len(draft_log.get("decks") or []):
                builds[participant_id] = _saved_build(draft_log, seat)
    return builds


def _saved_build(draft_log: dict, seat: int) -> list[BuildCard]:
    late_picks = _late_picks(draft_log, seat)
    build = []
    for index in draft_log["decks"][seat].get("main") or []:
        card = draft_log["cards"][index]
        build.append(BuildCard(
            name=card["n"], colors=tuple(card.get("c") or []), is_land="Land" in (card.get("type") or ""),
            is_late_pick=index in late_picks,
        ))
    return build


def _late_picks(draft_log: dict, seat: int) -> set[int]:
    """The last cards of each pack, which players often leave in the main deck without playing them"""
    last_cards_of_a_pack = 3
    late_picks = set()
    for view in walk(draft_log):
        if view.seat == seat and len(view.booster) <= last_cards_of_a_pack:
            late_picks.update(view.taken)
    return late_picks


def _hybrid_card_names(cards: Iterable[BuildCard]) -> set[str]:
    names = sorted({card.name for card in cards if len(card.colors) > 1})
    most_names_per_request = 75
    hybrids = set()
    for start in range(0, len(names), most_names_per_request):
        batch = names[start:start + most_names_per_request]
        response = requests.post(
            "https://api.scryfall.com/cards/collection",
            json={"identifiers": [{"name": _front_face(name)} for name in batch]},
            headers={"user-agent": USER_AGENT, "accept": "application/json"}, timeout=15,
        )
        response.raise_for_status()
        hybrid_fronts = {_front_face(card["name"]) for card in response.json()["data"] if _has_hybrid_front(card)}
        hybrids.update(name for name in batch if _front_face(name) in hybrid_fronts)
    return hybrids


def _has_hybrid_front(card: dict) -> bool:
    front = (card.get("card_faces") or [card])[0]
    return is_monocolor_castable_hybrid(card.get("mana_cost") or front.get("mana_cost") or "")


def _front_face(name: str) -> str:
    return name.split("//")[0].strip()


def _most_played(colors: tuple[str, ...], counts: Counter) -> str:
    best = colors[0]
    for color in colors:
        if counts[color] > counts[best]:
            best = color
    return best


def _base_and_splash(counts: Counter, chosen_colors: set[str]) -> str | None:
    most_cards_in_a_splash = 3
    base = ""
    splash = ""
    for color in MANA_COLORS:
        if counts[color] > most_cards_in_a_splash:
            base += color
        elif counts[color] > 0 and color in chosen_colors:
            splash += color.lower()
    return base + splash or None
