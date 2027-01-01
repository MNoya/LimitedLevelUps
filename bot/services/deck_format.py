from __future__ import annotations

import base64
import json
import logging
import re
from collections import Counter
from enum import StrEnum
from functools import lru_cache
from pathlib import Path

import requests

from bot.config import USER_AGENT, Settings
from bot.services.card_stats import BAKED_CARD_STATS_DIR, CardStatsKv
from bot.services.workers_ai import WORKERS_AI_ERRORS, ask_workers_ai, failure_reason, workers_ai_configured
from bot.sets import ALL_SETS, active_set_code, seed_for_code

log = logging.getLogger(__name__)

OLDER_SET_CARDS_FILE = Path(__file__).parents[1] / "data" / "older_set_cards.json"


class DeckFormat(StrEnum):
    LATEST = "latest"
    CUBE = "cube"
    OLDER = "older"


def guess_deck_format(image_url: str, settings: Settings) -> DeckFormat | None:
    if not workers_ai_configured(settings):
        return None
    try:
        names = _read_card_names(image_url, settings)
        latest_set = active_set_code()
        return format_of_cards(names, cards_by_known_set(latest_set, settings), _real_card_names(), latest_set)
    except WORKERS_AI_ERRORS as error:
        log.warning(f"build-nudge: format failed, {failure_reason(error)}")
        return None


def format_of_cards(
    names: list[str], sets_by_card: dict[str, set[str]], real_names: frozenset[str], latest_set: str,
) -> DeckFormat | None:
    min_cards_for_set = 3
    min_cards_for_cube = 5
    same_set_share = 0.7
    set_cards = 0
    real_cards = 0
    votes: Counter[str] = Counter()
    for name in names:
        normalized = normalize_card_name(name)
        sets = sets_by_card.get(normalized, set())
        votes.update(sets)
        if sets:
            set_cards += 1
        if sets or normalized in real_names:
            real_cards += 1
    top_set, top_votes = votes.most_common(1)[0] if votes else (None, 0)
    if set_cards >= min_cards_for_set and top_votes >= same_set_share * set_cards:
        return DeckFormat.LATEST if top_set == latest_set else DeckFormat.OLDER
    if real_cards >= min_cards_for_cube and top_votes < real_cards / 2:
        return DeckFormat.CUBE
    return None


def normalize_card_name(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", name.lower()).strip()


def _read_card_names(image_url: str, settings: Settings) -> list[str]:
    prompt = (
        "This is a screenshot of a Magic: The Gathering deck. List up to 12 card names you can read in it, "
        "one per line, exactly as printed. Skip basic lands. If you cannot read any, write NONE."
    )
    image = requests.get(image_url, timeout=20)
    image.raise_for_status()
    media_type = image.headers.get("Content-Type", "image/png")
    data_url = f"data:{media_type};base64,{base64.b64encode(image.content).decode()}"
    content = [{"type": "text", "text": prompt}, {"type": "image_url", "image_url": {"url": data_url}}]
    messages = [{"role": "user", "content": content}]
    model = "@cf/google/gemma-4-26b-a4b-it"
    text = ask_workers_ai(messages, settings, model=model, max_tokens=300, timeout_s=30)
    return [re.sub(r"^[\s\-*\d.]+", "", line) for line in text.splitlines() if line.strip()]


def cards_by_known_set(latest_set: str, settings: Settings) -> dict[str, set[str]]:
    cards_by_set = json.loads(OLDER_SET_CARDS_FILE.read_text())
    for path in BAKED_CARD_STATS_DIR.glob("*.json"):
        file = json.loads(path.read_text())
        cards_by_set[file["set"]] = file["cards"]
    kv = CardStatsKv.from_settings(settings)
    for set_code in _released_sets(latest_set):
        live = kv.read(set_code) if kv is not None and set_code not in cards_by_set else None
        if live is not None:
            cards_by_set[set_code] = live["cards"]
    sets_by_card: dict[str, set[str]] = {}
    for set_code, names in cards_by_set.items():
        for name in names:
            for face in {name, *name.split(" // ")}:
                sets_by_card.setdefault(normalize_card_name(face), set()).add(set_code)
    return sets_by_card


def _real_card_names() -> frozenset[str]:
    try:
        return _scryfall_card_names()
    except requests.RequestException as error:
        log.warning(f"build-nudge: Scryfall card names failed, {failure_reason(error)}")
        return frozenset()


@lru_cache(maxsize=1)
def _scryfall_card_names() -> frozenset[str]:
    response = requests.get(
        "https://api.scryfall.com/catalog/card-names",
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"}, timeout=20,
    )
    response.raise_for_status()
    names = set()
    for name in response.json()["data"]:
        for face in (name, *name.split(" // ")):
            names.add(normalize_card_name(face))
    return frozenset(names)


def _released_sets(latest_set: str) -> list[str]:
    latest_start = seed_for_code(latest_set).start_date
    return [seed.code for seed in ALL_SETS if seed.start_date <= latest_start]
